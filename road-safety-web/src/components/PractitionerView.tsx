import { useCallback, useEffect, useState } from 'react';
import type {
  AcceptIncidentResponse,
  IncidentDetailResponse,
  IncidentStatus,
  WsServerEvent,
} from '@samplewave-51bit/dispatch-core';
import {
  AlertOctagon,
  BellRing,
  Check,
  Clock,
  FileCheck2,
  History,
  Navigation,
  Phone,
  Stethoscope,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  api,
  ApiRequestError,
  type ExtendedResponderProfile,
  type MedicalSpecialty,
  type ResponderHistoryResponse,
} from '../lib/api';
import { playEmergencyAlertChime } from '../lib/audio';
import { useAuth } from '../lib/auth-context';
import { useToast } from '../lib/toast-context';
import { DispatchWsClient } from '../lib/ws';
import { MapView } from './MapView';

const ACTIVE_PRACTITIONER_KEY = 'resqnet_practitioner_active_claim';

type IncidentAlertEvent = Extract<WsServerEvent, { type: 'incident.alert' }>;
type SubTab = 'cases' | 'active' | 'history' | 'license';

const SPECIALTY_LABELS: Record<MedicalSpecialty, string> = {
  PRIMARY_DOCTOR: 'Primary Doctor',
  PHYSICIAN: 'Physician',
  NURSE: 'Nurse',
  SURGEON: 'Surgeon',
};

export function PractitionerView() {
  const { token } = useAuth();
  const { pushToast } = useToast();
  const [subTab, setSubTab] = useState<SubTab>('cases');
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [profile, setProfile] = useState<ExtendedResponderProfile | null>(null);
  const [alerts, setAlerts] = useState<IncidentAlertEvent[]>([]);
  const [ignoredIds, setIgnoredIds] = useState<Set<string>>(new Set());
  const [activeClaim, setActiveClaim] = useState<AcceptIncidentResponse | null>(
    () => {
      try {
        const saved = sessionStorage.getItem(ACTIVE_PRACTITIONER_KEY);
        if (!saved) return null;
        const parsed = JSON.parse(saved) as AcceptIncidentResponse;
        if (
          parsed.incidentStatus === 'RESOLVED' ||
          parsed.incidentStatus === 'CANCELLED' ||
          parsed.incidentStatus === 'FALSE_ALARM'
        ) {
          sessionStorage.removeItem(ACTIVE_PRACTITIONER_KEY);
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

  const [specialty, setSpecialty] = useState<MedicalSpecialty>('PRIMARY_DOCTOR');
  const [licenseId, setLicenseId] = useState('');
  const [licenseDocName, setLicenseDocName] = useState('');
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
      if (me.medicalSpecialty) setSpecialty(me.medicalSpecialty);
      if (me.licenseOrCertId) setLicenseId(me.licenseOrCertId);
      if (me.licenseDocumentName) setLicenseDocName(me.licenseDocumentName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile');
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
          sessionStorage.removeItem(ACTIVE_PRACTITIONER_KEY);
          setActiveClaim(null);
          setActiveDetail(null);
          void refreshData();
          return;
        }
        setActiveDetail(d);
      })
      .catch((err) => {
        if (err instanceof ApiRequestError && err.status === 404) {
          sessionStorage.removeItem(ACTIVE_PRACTITIONER_KEY);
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
            title: `Nearby Accident (${event.severityEstimate})`,
            detail: `${event.distanceMeters}m away • ETA ~${Math.max(1, Math.round(event.estimatedEtaSeconds / 60))} min`,
          });
          setAlerts((prev) =>
            prev.some((a) => a.incidentId === event.incidentId)
              ? prev
              : [event, ...prev],
          );
        } else if (
          event.type === 'incident.updated' &&
          activeClaim?.incidentId === event.incidentId
        ) {
          if (
            event.status === 'RESOLVED' ||
            event.status === 'CANCELLED' ||
            event.status === 'FALSE_ALARM'
          ) {
            sessionStorage.removeItem(ACTIVE_PRACTITIONER_KEY);
            setActiveClaim(null);
            setActiveDetail(null);
            void refreshData();
            pushToast({
              kind: 'success',
              title: `Case ${event.status}`,
              detail: 'Moved to Response History.',
            });
            return;
          }
          pushToast({
            kind: 'info',
            title: 'Case Updated',
            detail: 'New bystander details or media available.',
          });
          setActiveClaim((prev) => {
            const next = prev ? { ...prev, incidentStatus: event.status } : prev;
            if (next) sessionStorage.setItem(ACTIVE_PRACTITIONER_KEY, JSON.stringify(next));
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
    return () => ws.close();
  }, [token, activeClaim]);

  const handleAccept = async (incidentId: string) => {
    if (!token || acceptingId) return;
    setAcceptingId(incidentId);
    setError(null);
    setNotice(null);
    try {
      const claim = await api.acceptIncident(incidentId, token);
      setActiveClaim(claim);
      sessionStorage.setItem(ACTIVE_PRACTITIONER_KEY, JSON.stringify(claim));
      setAlerts((prev) => prev.filter((a) => a.incidentId !== incidentId));
      setSubTab('active');
      await refreshData();
      pushToast({
        kind: 'success',
        title: 'Case Accepted',
        detail: 'Full bystander details & media unlocked.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept case');
    } finally {
      setAcceptingId(null);
    }
  };

  const handleIgnore = (incidentId: string) => {
    setIgnoredIds((prev) => new Set([...prev, incidentId]));
    setNotice('Case ignored.');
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
        if (updated) sessionStorage.setItem(ACTIVE_PRACTITIONER_KEY, JSON.stringify(updated));
        return updated;
      });
      if (res.status === 'RESOLVED') {
        sessionStorage.removeItem(ACTIVE_PRACTITIONER_KEY);
        setActiveClaim(null);
        setActiveDetail(null);
        setSubTab('cases');
        setNotice('Case marked resolved.');
        await refreshData();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const handleUpdateLicense = async () => {
    if (!token) return;
    setError(null);
    setNotice(null);
    try {
      const res = await api.updatePractitionerLicense(token, {
        medicalSpecialty: specialty,
        licenseOrCertId: licenseId.trim(),
        licenseDocumentName: licenseDocName || 'medical-license.pdf',
      });
      await refreshData();
      if (res.licenseReviewStatus === 'VERIFIED') {
        setNotice('License verified! You are cleared for live emergency alerts.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'License update failed');
    }
  };

  const visibleAlerts = alerts.filter((a) => !ignoredIds.has(a.incidentId));

  return (
    <div className="space-y-6">
      {/* Continuum Header */}
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <Stethoscope className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
              {profile?.name ?? 'Medical Practitioner Continuum'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Role:{' '}
              <strong>
                {profile?.medicalSpecialty
                  ? SPECIALTY_LABELS[profile.medicalSpecialty]
                  : 'Select Specialty'}
              </strong>{' '}
              • License: {profile?.licenseOrCertId ?? 'Pending'}
            </p>
          </div>
        </div>
        <span
          className={`rounded-full border px-3.5 py-1 text-xs font-bold ${
            profile?.licenseReviewStatus === 'REJECTED'
              ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
          }`}
        >
          License: {profile?.licenseReviewStatus ?? 'VERIFIED'}
        </span>
      </div>

      {/* License Rejection / Role Change Alert */}
      {profile?.licenseReviewStatus === 'REJECTED' && (
        <div
          role="alert"
          className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <AlertOctagon className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-rose-900">
                License Verification Failed — Role Update Required
              </p>
              <p className="text-xs text-rose-700 mt-0.5">
                {profile.licenseRejectionReason ??
                  'Your uploaded license did not match your selected medical role. Please change your role or upload a valid license.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSubTab('license')}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500"
          >
            Update Role &amp; License
          </button>
        </div>
      )}

      {/* Continuum Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {(
          [
            ['cases', `Nearby Cases (${visibleAlerts.length})`, BellRing],
            ['active', 'Active Response', Stethoscope],
            ['history', `Case History (${history?.totalAssigned ?? 0})`, History],
            ['license', 'Role & License Verification', FileCheck2],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              subTab === id
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-800'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* Tab 1: Nearby Cases */}
      {subTab === 'cases' && (
        <div className="space-y-4">
          {visibleAlerts.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No nearby accident alerts right now. New incidents reported by bystanders appear here immediately.
            </div>
          ) : (
            visibleAlerts.map((a) => (
              <div
                key={a.incidentId}
                className="rounded-2xl border border-emerald-300 bg-white dark:border-emerald-800 dark:bg-slate-900 p-5 shadow-sm space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-emerald-800 dark:text-emerald-400">
                    <BellRing className="h-5 w-5 text-emerald-600" />
                    NEARBY ACCIDENT CASE • {a.severityEstimate}
                  </div>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Grid {a.gridId}
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 dark:bg-slate-950 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Navigation className="h-3.5 w-3.5 text-emerald-600" /> Distance
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                      {a.distanceMeters} m
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 dark:bg-slate-950 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-sky-600" /> Estimated Arrival
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                      ~{Math.max(1, Math.round(a.estimatedEtaSeconds / 60))} min
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={
                      profile?.licenseReviewStatus === 'REJECTED' ||
                      acceptingId === a.incidentId
                    }
                    onClick={() => void handleAccept(a.incidentId)}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" />
                    {acceptingId === a.incidentId ? 'Accepting...' : 'Accept & Respond'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleIgnore(a.incidentId)}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <XCircle className="h-4 w-4" />
                    Ignore
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 2: Active Response */}
      {subTab === 'active' && (
        <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-6 shadow-xs space-y-4">
          {!activeClaim ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              You have no active case. Accept a nearby case from the Nearby Cases tab.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    Active Medical Response — {activeClaim.incidentId.slice(0, 8)}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Status: <strong>{activeClaim.incidentStatus}</strong>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${activeClaim.incidentLocation.latitude},${activeClaim.incidentLocation.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/60 px-4 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    Directions
                  </a>
                  {(activeDetail?.bystanderContact?.phone ?? activeClaim.bystanderPhone) && (
                    <a
                      href={`tel:${activeDetail?.bystanderContact?.phone ?? activeClaim.bystanderPhone}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white"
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
                  <p className="font-bold text-slate-900 dark:text-white">Complete Bystander Input:</p>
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
                <div className="flex flex-wrap gap-2">
                  {activeDetail.media.map((m) =>
                    m.signedReadUrl ? (
                      <a
                        key={m.id}
                        href={m.signedReadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                      >
                        Open {m.mediaType} ({m.mimeType})
                      </a>
                    ) : null,
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-2">
                {(
                  [
                    ['EN_ROUTE', 'En Route'],
                    ['ARRIVED_ON_SCENE', 'Arrived On Scene'],
                    ['RESOLVED', 'Complete & Resolve'],
                  ] as const
                ).map(([st, label]) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => void handleProgress(st)}
                    className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab 3: Case History */}
      {subTab === 'history' && (
        <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Practitioner Case History
            </h2>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {history?.totalResolved ?? 0} resolved / {history?.totalAssigned ?? 0} total
            </span>
          </div>

          {!history || history.items.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">No past cases recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {history.items.map((item) => {
                const isOpen = expandedHistoryId === item.assignmentId;
                return (
                  <div key={item.assignmentId} className="py-3.5 space-y-2.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">
                          Case {item.incidentId.slice(0, 8)} • {item.severityEstimate}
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

      {/* Tab 4: License & Role */}
      {subTab === 'license' && (
        <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-6 shadow-xs space-y-4 max-w-xl">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Medical Practitioner Role &amp; License Verification
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Select your exact clinical role and upload your license. (Tip: enter{' '}
            <code>INVALID-123</code> as License ID to test mismatch rejection.)
          </p>

          <label className="block text-sm">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Clinical Role</span>
            <select
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value as MedicalSpecialty)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="PRIMARY_DOCTOR">Primary Doctor</option>
              <option value="PHYSICIAN">Physician</option>
              <option value="NURSE">Nurse</option>
              <option value="SURGEON">Surgeon</option>
            </select>
          </label>

          <label className="block text-sm">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Medical License / Reg. ID</span>
            <input
              type="text"
              value={licenseId}
              onChange={(e) => setLicenseId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-emerald-400 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300 px-4 py-3 text-xs font-semibold text-emerald-800">
            <Upload className="h-4 w-4" />
            {licenseDocName ? `Document: ${licenseDocName}` : 'Upload License Document (PDF/Image)'}
            <input
              type="file"
              accept=".pdf,image/*"
              className="hidden"
              onChange={(e) => setLicenseDocName(e.target.files?.[0]?.name ?? '')}
            />
          </label>

          <button
            type="button"
            onClick={() => void handleUpdateLicense()}
            className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-500"
          >
            Submit Role &amp; License
          </button>
        </div>
      )}
    </div>
  );
}
