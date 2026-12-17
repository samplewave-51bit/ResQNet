import { useCallback, useEffect, useState } from 'react';
import type {
  AcceptIncidentResponse,
  IncidentDetailResponse,
  IncidentStatus,
  OperationalStatus,
  WsServerEvent,
} from '@samplewave-51bit/dispatch-core';
import {
  Ambulance,
  BellRing,
  Check,
  Clock,
  History,
  MapPin,
  Navigation,
  Phone,
  Sliders,
} from 'lucide-react';
import {
  api,
  ApiRequestError,
  type ExtendedResponderProfile,
  type ResponderHistoryResponse,
} from '../lib/api';
import { playEmergencyAlertChime } from '../lib/audio';
import { useAuth } from '../lib/auth-context';
import { useToast } from '../lib/toast-context';
import { DispatchWsClient } from '../lib/ws';
import { MapView } from './MapView';

const ACTIVE_CLAIM_KEY = 'resqnet_ambulance_active_claim';

type IncidentAlertEvent = Extract<WsServerEvent, { type: 'incident.alert' }>;
type SubTab = 'dispatch' | 'status' | 'history';

const MANUAL_STATUSES: OperationalStatus[] = [
  'AVAILABLE',
  'RETURNING',
  'ON_BREAK',
  'MAINTENANCE',
  'OFFLINE',
];

const PROGRESSION_STEPS: Array<{ status: IncidentStatus; label: string }> = [
  { status: 'EN_ROUTE', label: 'En Route to Scene' },
  { status: 'ARRIVED_ON_SCENE', label: 'Arrived On Scene' },
  { status: 'TRANSPORTING', label: 'Transporting Victim' },
  { status: 'RESOLVED', label: 'Mark Resolved' },
];

export function AmbulanceView() {
  const { token } = useAuth();
  const { pushToast } = useToast();
  const [subTab, setSubTab] = useState<SubTab>('dispatch');
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [profile, setProfile] = useState<ExtendedResponderProfile | null>(null);
  const [alerts, setAlerts] = useState<IncidentAlertEvent[]>([]);
  const [activeClaim, setActiveClaim] = useState<AcceptIncidentResponse | null>(
    () => {
      try {
        const saved = sessionStorage.getItem(ACTIVE_CLAIM_KEY);
        if (!saved) return null;
        const parsed = JSON.parse(saved) as AcceptIncidentResponse;
        if (
          parsed.incidentStatus === 'RESOLVED' ||
          parsed.incidentStatus === 'CANCELLED' ||
          parsed.incidentStatus === 'FALSE_ALARM'
        ) {
          sessionStorage.removeItem(ACTIVE_CLAIM_KEY);
          return null;
        }
        return parsed;
      } catch {
        return null;
      }
    },
  );
  const [activeDetail, setActiveDetail] = useState<IncidentDetailResponse | null>(null);
  const [history, setHistory] = useState<ResponderHistoryResponse | null>(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    if (!token) return;
    try {
      const [me, openAlerts, hist] = await Promise.all([
        api.getMyResponderProfile(token),
        api.getMyAlerts(token),
        api.getMyHistory(token),
      ]);
      setProfile(me);
      setAlerts(openAlerts.alerts);
      setHistory(hist);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ambulance data');
    }
  }, [token]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    if (!token || !activeClaim) return;
    void api
      .getIncident(activeClaim.incidentId, { bearer: token })
      .then((d) => {
        if (
          d.status === 'RESOLVED' ||
          d.status === 'CANCELLED' ||
          d.status === 'FALSE_ALARM'
        ) {
          sessionStorage.removeItem(ACTIVE_CLAIM_KEY);
          setActiveClaim(null);
          setActiveDetail(null);
          void refreshData();
          return;
        }
        setActiveDetail(d);
      })
      .catch((err) => {
        if (err instanceof ApiRequestError && err.status === 404) {
          sessionStorage.removeItem(ACTIVE_CLAIM_KEY);
          setActiveClaim(null);
          setActiveDetail(null);
        }
      });
  }, [token, activeClaim, refreshData]);

  useEffect(() => {
    if (!token) return;
    const ws = new DispatchWsClient(
      token,
      (event) => {
        if (event.type === 'incident.alert') {
          playEmergencyAlertChime();
          pushToast({
            kind: 'warning',
            title: `Emergency Alert (${event.severityEstimate})`,
            detail: `${event.distanceMeters}m away • ETA ~${Math.max(1, Math.round(event.estimatedEtaSeconds / 60))} min`,
          });
          setAlerts((prev) =>
            prev.some((a) => a.incidentId === event.incidentId)
              ? prev
              : [event, ...prev],
          );
          setNotice(null);
        } else if (event.type === 'incident.claimed') {
          setAlerts((prev) =>
            prev.filter((a) => a.incidentId !== event.incidentId),
          );
          pushToast({
            kind: 'info',
            title: 'Incident Claimed',
            detail: 'Another ambulance took charge of this incident.',
          });
          setNotice('Another ambulance took charge of an incoming incident.');
        } else if (
          event.type === 'incident.updated' &&
          activeClaim?.incidentId === event.incidentId
        ) {
          if (
            event.status === 'RESOLVED' ||
            event.status === 'CANCELLED' ||
            event.status === 'FALSE_ALARM'
          ) {
            sessionStorage.removeItem(ACTIVE_CLAIM_KEY);
            setActiveClaim(null);
            setActiveDetail(null);
            void refreshData();
            pushToast({
              kind: 'success',
              title: `Case ${event.status}`,
              detail: 'Moved to Assignment History.',
            });
            return;
          }
          pushToast({
            kind: 'info',
            title: 'Scene Details Updated',
            detail: 'Bystander uploaded new info or media.',
          });
          setActiveClaim((prev) => {
            const next = prev ? { ...prev, incidentStatus: event.status } : prev;
            if (next) sessionStorage.setItem(ACTIVE_CLAIM_KEY, JSON.stringify(next));
            return next;
          });
          void api
            .getIncident(event.incidentId, { bearer: token })
            .then(setActiveDetail)
            .catch(() => {});
        }
      },
      (client) => {
        client.send({ type: 'subscribe.responder' });
        if (activeClaim) {
          client.send({
            type: 'subscribe.incident',
            incidentId: activeClaim.incidentId,
          });
        }
      },
    );
    ws.connect();

    const heartbeat = setInterval(() => {
      const loc = profile?.currentLocation ?? {
        latitude: 12.9176,
        longitude: 77.6238,
      };
      void api.updateResponderLocation(token, loc).catch(() => {});
    }, 12_000);

    return () => {
      clearInterval(heartbeat);
      ws.close();
    };
  }, [token, activeClaim, profile?.currentLocation]);

  const handleAccept = async (incidentId: string) => {
    if (!token || acceptingId) return;
    setAcceptingId(incidentId);
    setError(null);
    setNotice(null);
    try {
      const claim = await api.acceptIncident(incidentId, token);
      setActiveClaim(claim);
      sessionStorage.setItem(ACTIVE_CLAIM_KEY, JSON.stringify(claim));
      setAlerts((prev) => prev.filter((a) => a.incidentId !== incidentId));
      pushToast({
        kind: 'success',
        title: 'Dispatch Claimed',
        detail: 'Exact crash location & bystander contact unlocked.',
      });
      await refreshData();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        setAlerts((prev) => prev.filter((a) => a.incidentId !== incidentId));
        setNotice('Another ambulance took charge of this incident (409 Conflict).');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to accept incident');
      }
    } finally {
      setAcceptingId(null);
    }
  };

  const handleStatusChange = async (next: OperationalStatus) => {
    if (!token) return;
    setError(null);
    try {
      const res = await api.updateResponderStatus(token, next);
      setProfile((prev) =>
        prev ? { ...prev, operationalStatus: res.operationalStatus } : prev,
      );
      setNotice(`Status updated to ${res.operationalStatus}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    }
  };

  const handleProgress = async (nextStatus: IncidentStatus) => {
    if (!token || !activeClaim) return;
    setError(null);
    try {
      const res = await api.updateIncidentStatus(
        activeClaim.incidentId,
        nextStatus,
        token,
      );
      setActiveClaim((prev) => {
        const updated = prev ? { ...prev, incidentStatus: res.status } : prev;
        if (updated) sessionStorage.setItem(ACTIVE_CLAIM_KEY, JSON.stringify(updated));
        return updated;
      });
      if (res.status === 'RESOLVED') {
        sessionStorage.removeItem(ACTIVE_CLAIM_KEY);
        setActiveClaim(null);
        setActiveDetail(null);
        setNotice('Case resolved — ambulance status automatically set to RETURNING.');
      }
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update incident status');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Summary Card */}
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
            <Ambulance className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
              {profile?.name ?? 'Ambulance Console'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Vehicle: {profile?.vehicleNumber ?? 'Unassigned'} • Grid:{' '}
              {profile?.currentGridId ?? 'Syncing...'} • Assigned Total:{' '}
              <strong>{history?.totalAssigned ?? 0}</strong>
            </p>
          </div>
        </div>
        <span className="rounded-full border border-sky-200 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 px-3.5 py-1 text-xs font-bold text-sky-800">
          {profile?.operationalStatus ?? 'AVAILABLE'}
        </span>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {(
          [
            ['dispatch', `Live Alerts & Dispatch (${alerts.length})`, BellRing],
            ['status', 'Availability & Status', Sliders],
            ['history', `Assignment History (${history?.totalAssigned ?? 0})`, History],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              subTab === id
                ? 'bg-sky-600 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-800'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* Tab 1: Dispatch & Alerts */}
      {subTab === 'dispatch' && (
        <div className="space-y-5">
          {activeClaim && (
            <div className="rounded-2xl border border-sky-200 bg-white dark:border-sky-800 dark:bg-slate-900 p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="rounded-full bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 px-2.5 py-0.5 text-xs font-bold text-sky-800">
                    ACTIVE DISPATCH • {activeClaim.incidentStatus}
                  </span>
                  <h2 className="mt-2 text-lg font-extrabold text-slate-900 dark:text-white">
                    Incident {activeClaim.incidentId.slice(0, 8)}
                  </h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${activeClaim.incidentLocation.latitude},${activeClaim.incidentLocation.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 dark:border-sky-700 dark:bg-sky-950/60 px-4 py-2 text-xs font-bold text-sky-800 dark:text-sky-200 hover:bg-sky-100"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    Directions
                  </a>
                  {(activeDetail?.bystanderContact?.phone ?? activeClaim.bystanderPhone) && (
                    <a
                      href={`tel:${activeDetail?.bystanderContact?.phone ?? activeClaim.bystanderPhone}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      Call Bystander ({activeDetail?.bystanderContact?.phone ?? activeClaim.bystanderPhone})
                    </a>
                  )}
                </div>
              </div>

              <MapView
                incidentLocation={activeClaim.incidentLocation}
                responderLocation={profile?.currentLocation}
                heightClassName="h-60"
              />

              {activeDetail?.optionalDetails && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 dark:bg-slate-950 dark:border-slate-800 p-3.5 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                  <p className="font-bold text-slate-900 dark:text-white">Bystander Scene Info:</p>
                  <p>
                    Trapped: {activeDetail.optionalDetails.victimsTrapped ? 'Yes' : 'No'} •
                    Unconscious: {activeDetail.optionalDetails.victimsUnconscious ? 'Yes' : 'No'} •
                    Fire/Leak: {activeDetail.optionalDetails.fireOrFuelLeak ? 'Yes' : 'No'}
                  </p>
                  {activeDetail.optionalDetails.landmarkDescription && (
                    <p>Notes: {activeDetail.optionalDetails.landmarkDescription}</p>
                  )}
                </div>
              )}

              {activeDetail && activeDetail.media.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Uploaded Scene Media ({activeDetail.media.length})
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {activeDetail.media.map((m) =>
                      m.signedReadUrl ? (
                        <a
                          key={m.id}
                          href={m.signedReadUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline"
                        >
                          View {m.mediaType} ({m.mimeType})
                        </a>
                      ) : null,
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-2">
                {PROGRESSION_STEPS.map((step, idx) => {
                  const statusOrder: IncidentStatus[] = [
                    'DISPATCHED',
                    'EN_ROUTE',
                    'ARRIVED_ON_SCENE',
                    'TRANSPORTING',
                    'RESOLVED',
                  ];
                  const curIdx = statusOrder.indexOf(activeClaim.incidentStatus);
                  const isNext = idx === curIdx;
                  const isDone = idx < curIdx;
                  return (
                    <button
                      key={step.status}
                      type="button"
                      disabled={isDone}
                      onClick={() => void handleProgress(step.status)}
                      className={`rounded-xl px-4 py-2.5 text-xs font-bold transition-colors ${
                        isNext
                          ? 'bg-sky-600 text-white hover:bg-sky-500 shadow-xs'
                          : isDone
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                            : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700'
                      }`}
                    >
                      {isDone ? `✓ ${step.label}` : step.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!activeClaim && alerts.length === 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No active crash alerts in your ring right now. Keep status{' '}
              <strong>AVAILABLE</strong> to receive instant alerts.
            </div>
          )}

          {!activeClaim &&
            alerts.map((a) => (
              <div
                key={a.incidentId}
                className="rounded-2xl border-2 border-rose-300 bg-white dark:border-rose-700 dark:bg-slate-900 p-5 shadow-sm space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-extrabold">
                    <BellRing className="h-5 w-5 text-rose-600 animate-bounce" />
                    EMERGENCY ALERT • {a.severityEstimate}
                  </div>
                  <span className="rounded-full bg-rose-50 border border-rose-200 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-300 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                    Wave {a.wave}
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-3 text-xs">
                  <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 dark:bg-slate-950 dark:border-slate-800">
                    <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Navigation className="h-3.5 w-3.5 text-sky-600" /> Distance
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                      {a.distanceMeters >= 1000
                        ? `${(a.distanceMeters / 1000).toFixed(2)} km`
                        : `${a.distanceMeters} m`}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 dark:bg-slate-950 dark:border-slate-800">
                    <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-emerald-600" /> Est. Travel Time
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                      ~{Math.max(1, Math.round(a.estimatedEtaSeconds / 60))} min (
                      {a.estimatedEtaSeconds}s)
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 dark:bg-slate-950 dark:border-slate-800">
                    <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-rose-600" /> Approximate Zone
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                      {a.approximateLocation.latitude.toFixed(4)},{' '}
                      {a.approximateLocation.longitude.toFixed(4)}
                    </p>
                  </div>
                </div>

                <div className="flex gap-3">
                  <button
                    type="button"
                    disabled={acceptingId === a.incidentId}
                    onClick={() => void handleAccept(a.incidentId)}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
                  >
                    <Check className="h-4 w-4" />
                    {acceptingId === a.incidentId
                      ? 'Claiming Dispatch...'
                      : 'Accept & Claim Dispatch'}
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Tab 2: Status */}
      {subTab === 'status' && (
        <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-6 shadow-xs space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Set Operational Availability
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Only <strong>AVAILABLE</strong> units count toward the minimum-2-per-grid target and receive live dispatch alerts.
          </p>
          <div className="flex flex-wrap gap-2.5">
            {MANUAL_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                disabled={Boolean(activeClaim)}
                onClick={() => void handleStatusChange(st)}
                className={`rounded-xl px-4 py-2.5 text-xs font-bold border transition-colors disabled:opacity-50 ${
                  profile?.operationalStatus === st
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100 dark:bg-slate-950 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: History */}
      {subTab === 'history' && (
        <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Assigned Accident History
            </h2>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {history?.totalResolved ?? 0} resolved / {history?.totalAssigned ?? 0} total
            </span>
          </div>

          {!history || history.items.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">No assignments recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {history.items.map((item) => {
                const isOpen = expandedHistoryId === item.assignmentId;
                return (
                  <div key={item.assignmentId} className="py-3.5 space-y-2.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">
                          Incident {item.incidentId.slice(0, 8)} • {item.severityEstimate}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {item.location.latitude.toFixed(4)},{' '}
                          {item.location.longitude.toFixed(4)} •{' '}
                          {new Date(item.acceptedAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-slate-100 border border-slate-200 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200 px-3 py-0.5 text-xs font-bold text-slate-700">
                          {item.incidentStatus}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedHistoryId(isOpen ? null : item.assignmentId)
                          }
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {isOpen ? 'Hide Details' : 'View Details'}
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 p-3.5 text-xs text-slate-700 dark:text-slate-300 space-y-1.5">
                        <p>
                          <strong>Grid:</strong> {item.gridId} •{' '}
                          <strong>Coordinates:</strong> {item.location.latitude.toFixed(5)},{' '}
                          {item.location.longitude.toFixed(5)}
                        </p>
                        <p>
                          <strong>Timeline:</strong> Reported{' '}
                          {new Date(item.reportedAt).toLocaleTimeString()} • Accepted{' '}
                          {new Date(item.acceptedAt).toLocaleTimeString()}
                          {item.arrivedAt
                            ? ` • Arrived ${new Date(item.arrivedAt).toLocaleTimeString()}`
                            : ''}
                          {item.resolvedAt
                            ? ` • Resolved ${new Date(item.resolvedAt).toLocaleTimeString()}`
                            : ''}
                        </p>
                        {item.optionalDetails && (
                          <p>
                            <strong>Scene Details:</strong>{' '}
                            {item.optionalDetails.landmarkDescription || 'No notes'} •{' '}
                            Trapped: {item.optionalDetails.victimsTrapped ? 'Yes' : 'No'} •{' '}
                            Unconscious: {item.optionalDetails.victimsUnconscious ? 'Yes' : 'No'} •{' '}
                            Fire/Leak: {item.optionalDetails.fireOrFuelLeak ? 'Yes' : 'No'}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
