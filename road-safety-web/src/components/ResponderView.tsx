import { useEffect, useState } from 'react';
import type {
  AcceptIncidentResponse,
  IncidentStatus,
  OperationalStatus,
  ResponderSummary,
  WsServerEvent,
} from '@samplewave-51bit/dispatch-core';
import { BellRing, Check, LogOut, ShieldCheck } from 'lucide-react';
import { api, ApiRequestError } from '../lib/api';
import { DispatchWsClient } from '../lib/ws';

type IncidentAlertEvent = Extract<WsServerEvent, { type: 'incident.alert' }>;

const MANUAL_STATUSES: OperationalStatus[] = [
  'AVAILABLE',
  'RETURNING',
  'ON_BREAK',
  'MAINTENANCE',
  'OFFLINE',
];

const PROGRESSION_STEPS: Array<{ status: IncidentStatus; label: string }> = [
  { status: 'EN_ROUTE', label: 'Start En Route' },
  { status: 'ARRIVED_ON_SCENE', label: 'Arrived On Scene' },
  { status: 'TRANSPORTING', label: 'Transporting Victim' },
  { status: 'RESOLVED', label: 'Mark Resolved' },
];

export function ResponderView() {
  const [phone, setPhone] = useState('+919900000101');
  const [password, setPassword] = useState('Password123!');
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<ResponderSummary | null>(null);
  const [alert, setAlert] = useState<IncidentAlertEvent | null>(null);
  const [activeClaim, setActiveClaim] = useState<AcceptIncidentResponse | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (loginPhone = phone) => {
    setError(null);
    setFeedback(null);
    try {
      const res = await api.login(loginPhone, password);
      setToken(res.accessToken);
      const me = await api.getMyResponderProfile(res.accessToken);
      setProfile(me);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    }
  };

  useEffect(() => {
    if (!token) return;
    let mounted = true;

    const ws = new DispatchWsClient(
      token,
      (event) => {
        if (!mounted) return;
        if (event.type === 'incident.alert') {
          setAlert(event);
          setFeedback(null);
        } else if (
          event.type === 'incident.claimed' &&
          alert?.incidentId === event.incidentId
        ) {
          setAlert(null);
          setFeedback('Incident was claimed by another unit.');
        } else if (
          event.type === 'incident.updated' &&
          activeClaim?.incidentId === event.incidentId
        ) {
          setActiveClaim((prev) =>
            prev ? { ...prev, incidentStatus: event.status } : prev,
          );
        }
      },
      (client) => {
        client.send({ type: 'subscribe.responder' });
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
      mounted = false;
      clearInterval(heartbeat);
      ws.close();
    };
  }, [token, alert?.incidentId, activeClaim?.incidentId, profile?.currentLocation]);

  const handleStatusChange = async (next: OperationalStatus) => {
    if (!token) return;
    setError(null);
    try {
      const res = await api.updateResponderStatus(token, next);
      setProfile((prev) =>
        prev ? { ...prev, operationalStatus: res.operationalStatus } : prev,
      );
      setFeedback(`Operational status updated to ${res.operationalStatus}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    }
  };

  const handleAccept = async () => {
    if (!token || !alert) return;
    setError(null);
    try {
      const claim = await api.acceptIncident(alert.incidentId, token);
      setActiveClaim(claim);
      setAlert(null);
      setProfile((prev) =>
        prev ? { ...prev, operationalStatus: claim.responderStatus } : prev,
      );
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        setAlert(null);
        setFeedback('Incident already claimed by another unit (409 Conflict).');
      } else {
        setError(err instanceof Error ? err.message : 'Accept failed');
      }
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
      setActiveClaim((prev) =>
        prev ? { ...prev, incidentStatus: res.status } : prev,
      );
      const me = await api.getMyResponderProfile(token);
      setProfile(me);
      if (res.status === 'RESOLVED') {
        setFeedback('Incident resolved — unit returned to RETURNING status.');
        setActiveClaim(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Progression failed');
    }
  };

  if (!token || !profile) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 max-w-lg mx-auto space-y-4">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-blue-400" />
          Responder Console Login
        </h2>
        <p className="text-xs text-slate-400">
          Demo units: <code>+919900000101</code> (Silk Board Amb 1),{' '}
          <code>+919900000102</code> (Silk Board Amb 2),{' '}
          <code>+919900000201</code> (Dr. Ananya), password{' '}
          <code>Password123!</code>
        </p>

        {error && (
          <div role="alert" className="rounded-lg bg-red-950/70 border border-red-700 p-3 text-sm text-red-200">
            {error}
          </div>
        )}

        <label className="block text-sm">
          <span className="text-slate-300">Phone</span>
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          />
        </label>
        <label className="block text-sm">
          <span className="text-slate-300">Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          />
        </label>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleLogin()}
            className="flex-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setPhone('+919900000102');
              void handleLogin('+919900000102');
            }}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Quick Login Amb 2
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white">{profile.name}</h2>
          <p className="text-xs text-slate-400">
            {profile.responderType} • {profile.vehicleNumber ?? 'First Responder'} •{' '}
            Grid: {profile.currentGridId ?? 'Unassigned'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-blue-950 border border-blue-700 px-3 py-1 text-xs font-bold text-blue-200">
            {profile.operationalStatus}
          </span>
          <button
            type="button"
            onClick={() => {
              setToken(null);
              setProfile(null);
              setActiveClaim(null);
              setAlert(null);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Logout
          </button>
        </div>
      </div>

      {feedback && (
        <div role="status" className="rounded-xl border border-amber-700 bg-amber-950/40 p-3 text-sm text-amber-200">
          {feedback}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-red-700 bg-red-950/60 p-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {!activeClaim && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-200">
            Operational Status (Manual Idle Control)
          </h3>
          <div className="flex flex-wrap gap-2">
            {MANUAL_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => void handleStatusChange(st)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold border ${
                  profile.operationalStatus === st
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      )}

      {alert && (
        <div
          role="dialog"
          aria-label="Incoming emergency alert"
          className="rounded-2xl border-2 border-red-500 bg-red-950/60 p-5 space-y-4 animate-pulse"
        >
          <div className="flex items-center gap-2 text-red-200 font-extrabold text-lg">
            <BellRing className="h-6 w-6 text-red-400" />
            INCOMING CRASH ALERT — {alert.severityEstimate}
          </div>
          <p className="text-sm text-slate-200">
            Wave {alert.wave} • Distance: {alert.distanceMeters}m • ETA: ~
            {alert.estimatedEtaSeconds}s • Grid: {alert.gridId}
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => void handleAccept()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-500"
            >
              <Check className="h-4 w-4" />
              ACCEPT & DISPATCH
            </button>
            <button
              type="button"
              onClick={() => setAlert(null)}
              className="rounded-xl border border-slate-600 px-4 py-3 text-sm text-slate-300 hover:bg-slate-800"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {activeClaim && (
        <div className="rounded-2xl border border-blue-800 bg-slate-900 p-5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-white">
              Active Incident: {activeClaim.incidentId}
            </h3>
            <p className="text-sm text-slate-300 mt-1">
              Status: <strong>{activeClaim.incidentStatus}</strong> • Exact GPS:{' '}
              {activeClaim.incidentLocation.latitude.toFixed(5)},{' '}
              {activeClaim.incidentLocation.longitude.toFixed(5)}
              {activeClaim.bystanderPhone
                ? ` • Bystander: ${activeClaim.bystanderPhone}`
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {PROGRESSION_STEPS.map((step) => (
              <button
                key={step.status}
                type="button"
                onClick={() => void handleProgress(step.status)}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500"
              >
                {step.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
