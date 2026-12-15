import { useEffect, useState } from 'react';
import {
  BENGALURU_DEFAULT_CENTER,
  type Coordinates,
  type IncidentDetailResponse,
  type SeverityEstimate,
} from '@samplewave-51bit/dispatch-core';
import { AlertTriangle, CheckCircle2, MapPin, Phone, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { DispatchWsClient } from '../lib/ws';
import { MapView } from './MapView';

const STORAGE_KEY = 'resqnet_active_bystander_incident';

interface ActiveBystanderIncident {
  incidentId: string;
  bystanderToken: string;
  gridId: string;
  alertedAmbulanceCount: number;
}

export function BystanderView() {
  const [coords, setCoords] = useState<Coordinates>({
    latitude: 12.9176,
    longitude: 77.6238,
    accuracyMeters: 15,
  });
  const [gpsStatus, setGpsStatus] = useState<string>('Using Silk Board default (or click map / Use GPS)');
  const [phone, setPhone] = useState('+919876543210');
  const [consentShare, setConsentShare] = useState(true);
  const [severity, setSeverity] = useState<SeverityEstimate>('HIGH');
  const [sendingSos, setSendingSos] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeIncident, setActiveIncident] = useState<ActiveBystanderIncident | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? (JSON.parse(saved) as ActiveBystanderIncident) : null;
    } catch {
      return null;
    }
  });

  const [detail, setDetail] = useState<IncidentDetailResponse | null>(null);
  const [responderLoc, setResponderLoc] = useState<Coordinates | null>(null);
  const [chips, setChips] = useState({
    victimsTrapped: false,
    victimsUnconscious: false,
    fireOrFuelLeak: false,
    roadBlocked: false,
    vehicleCount: 2,
    landmarkDescription: '',
  });
  const [chipsSaved, setChipsSaved] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const requestGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Browser GPS unavailable; tap map to set pin');
      return;
    }
    setGpsStatus('Acquiring GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: Math.round(pos.coords.accuracy),
        });
        setGpsStatus(`GPS locked (±${Math.round(pos.coords.accuracy)}m)`);
      },
      () => {
        setGpsStatus('GPS denied/unavailable — tap map to drop pin');
      },
      { enableHighAccuracy: true, timeout: 4000 },
    );
  };

  useEffect(() => {
    if (!activeIncident) return;
    let mounted = true;

    const loadDetail = async () => {
      try {
        const d = await api.getIncident(activeIncident.incidentId, {
          bystanderToken: activeIncident.bystanderToken,
        });
        if (mounted) {
          setDetail(d);
          if (d.assignedResponders[0]?.currentLocation) {
            setResponderLoc(d.assignedResponders[0].currentLocation);
          }
        }
      } catch {
        // ignore transient errors
      }
    };

    void loadDetail();

    const ws = new DispatchWsClient(
      undefined,
      (event) => {
        if (
          event.type === 'incident.updated' &&
          event.incidentId === activeIncident.incidentId
        ) {
          void loadDetail();
        } else if (
          event.type === 'responder.location' &&
          event.incidentId === activeIncident.incidentId
        ) {
          setResponderLoc(event.location);
        }
      },
      (client) => {
        client.send({
          type: 'subscribe.incident',
          incidentId: activeIncident.incidentId,
        });
      },
    );
    ws.connect();

    return () => {
      mounted = false;
      ws.close();
    };
  }, [activeIncident]);

  const handleSos = async () => {
    setError(null);
    setSendingSos(true);
    try {
      const res = await api.createIncident({
        location: coords,
        reportedAtClient: new Date().toISOString(),
        severityEstimate: severity,
        bystanderPhoneTemp: phone.trim() || undefined,
        consentContactShare: consentShare,
      });
      const payload = {
        incidentId: res.incidentId,
        bystanderToken: res.bystanderToken,
        gridId: res.gridId,
        alertedAmbulanceCount: res.alertedAmbulanceCount,
      };
      setActiveIncident(payload);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send SOS');
    } finally {
      setSendingSos(false);
    }
  };

  const handleSaveDetails = async () => {
    if (!activeIncident) return;
    setChipsSaved(false);
    try {
      await api.patchIncident(
        activeIncident.incidentId,
        {
          severityEstimate: severity,
          optionalDetails: {
            ...chips,
            landmarkDescription: chips.landmarkDescription || undefined,
          },
        },
        activeIncident.bystanderToken,
      );
      setChipsSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update details');
    }
  };

  const handleMediaSelect = async (file: File | undefined) => {
    if (!file || !activeIncident) return;
    const isVideo = file.type.startsWith('video/');
    const mediaType = isVideo ? 'VIDEO' : 'IMAGE';
    const mimeType = file.type as
      | 'video/mp4'
      | 'video/webm'
      | 'video/quicktime'
      | 'image/jpeg'
      | 'image/png'
      | 'image/webp';

    setUploadStatus(`Uploading ${file.name} in background...`);
    try {
      const presigned = await api.presignMedia(
        activeIncident.incidentId,
        { mediaType, mimeType, sizeBytes: file.size || 1024 },
        activeIncident.bystanderToken,
      );
      await api.uploadToPresignedUrl(presigned.uploadUrl, file, 3);
      await api.confirmMedia(
        activeIncident.incidentId,
        presigned.mediaId,
        'UPLOADED',
        activeIncident.bystanderToken,
      );
      setUploadStatus(`Uploaded ${file.name}`);
    } catch {
      setUploadStatus('Upload failed after retries — dispatch remains active');
    }
  };

  const resetSos = () => {
    localStorage.removeItem(STORAGE_KEY);
    setActiveIncident(null);
    setDetail(null);
    setResponderLoc(null);
    setUploadStatus(null);
    setChipsSaved(false);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-red-900/60 bg-slate-900/90 p-5 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <AlertTriangle className="h-6 w-6 text-red-500" />
              1-Tap Emergency SOS (No Login Required)
            </h2>
            <p className="text-sm text-slate-300 mt-1">
              Alerts nearest ambulances and first responders in under 2 seconds.
            </p>
          </div>
          <button
            type="button"
            onClick={requestGps}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-700 border border-slate-600"
          >
            <MapPin className="h-4 w-4 text-red-400" />
            Use My GPS
          </button>
        </div>

        <p className="mt-2 text-xs text-slate-400" role="status">
          Location: {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)} — {gpsStatus}
        </p>

        <div className="mt-4">
          <MapView
            center={BENGALURU_DEFAULT_CENTER}
            incidentLocation={coords}
            responderLocation={responderLoc}
            onPickLocation={activeIncident ? undefined : setCoords}
          />
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-red-700 bg-red-950/60 px-4 py-2 text-sm text-red-200"
          >
            {error}
          </div>
        )}

        {!activeIncident ? (
          <div className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-slate-300">Bystander Phone (Optional)</span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                  placeholder="+919876543210"
                />
              </label>
              <label className="block text-sm">
                <span className="text-slate-300">Estimated Severity</span>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as SeverityEstimate)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                  <option value="UNKNOWN">UNKNOWN</option>
                </select>
              </label>
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={consentShare}
                onChange={(e) => setConsentShare(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600"
              />
              Share my phone & exact location only with the accepted responder
            </label>

            <button
              type="button"
              onClick={handleSos}
              disabled={sendingSos}
              className="w-full rounded-xl bg-red-600 px-6 py-4 text-lg font-extrabold tracking-wide text-white shadow-lg hover:bg-red-500 focus:outline-none focus:ring-4 focus:ring-red-400 disabled:opacity-60"
            >
              {sendingSos ? 'DISPATCHING EMERGENCY ALERT...' : 'SEND EMERGENCY SOS NOW'}
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-5 border-t border-slate-800 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-950/50 border border-emerald-700/60 p-4">
              <div>
                <p className="text-sm font-semibold text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5" />
                  SOS Live — Status: {detail?.status ?? 'ALERTING'}
                </p>
                <p className="text-xs text-slate-300 mt-1">
                  Incident ID: {activeIncident.incidentId} • Grid: {activeIncident.gridId} •{' '}
                  {activeIncident.alertedAmbulanceCount} ambulance(s) alerted
                </p>
              </div>
              <button
                type="button"
                onClick={resetSos}
                className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
              >
                New SOS
              </button>
            </div>

            {detail && detail.assignedResponders.length > 0 && (
              <div className="rounded-xl border border-blue-800 bg-blue-950/40 p-4">
                <h3 className="text-sm font-bold text-blue-200">
                  Assigned Responder En Route
                </h3>
                {detail.assignedResponders.map((r) => (
                  <div key={r.responderId} className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div>
                      <p className="font-semibold text-white">{r.name}</p>
                      <p className="text-xs text-slate-300">
                        {r.assignmentRole} • {r.operationalStatus}
                        {r.vehicleNumber ? ` • ${r.vehicleNumber}` : ''}
                      </p>
                    </div>
                    <a
                      href={`tel:${r.phone}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      {r.phone}
                    </a>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-200">
                Optional Quick Details (Non-Blocking)
              </h3>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['victimsTrapped', 'Victims Trapped'],
                    ['victimsUnconscious', 'Unconscious Victim'],
                    ['fireOrFuelLeak', 'Fire / Fuel Leak'],
                    ['roadBlocked', 'Road Blocked'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setChips((prev) => ({ ...prev, [key]: !prev[key] }))}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold border ${
                      chips[key]
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-slate-900 text-slate-300 border-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-3">
                <input
                  type="text"
                  value={chips.landmarkDescription}
                  onChange={(e) =>
                    setChips((prev) => ({ ...prev, landmarkDescription: e.target.value }))
                  }
                  placeholder="Landmark notes (e.g., Silk Board flyover)"
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
                <button
                  type="button"
                  onClick={handleSaveDetails}
                  className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 border border-slate-600"
                >
                  {chipsSaved ? 'Saved' : 'Update Details'}
                </button>
              </div>

              <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 border border-slate-600">
                  <Upload className="h-4 w-4" />
                  Attach Photo / Video (Async Retry)
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                    className="hidden"
                    onChange={(e) => void handleMediaSelect(e.target.files?.[0])}
                  />
                </label>
                {uploadStatus && (
                  <span className="text-xs text-slate-300">{uploadStatus}</span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
