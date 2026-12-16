import { useEffect, useRef, useState } from 'react';
import {
  BENGALURU_DEFAULT_CENTER,
  type Coordinates,
  type IncidentDetailResponse,
  type SeverityEstimate,
} from '@samplewave-51bit/dispatch-core';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  MapPin,
  Phone,
  X,
} from 'lucide-react';
import { api, ApiRequestError } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { useToast } from '../lib/toast-context';
import { DispatchWsClient } from '../lib/ws';
import { MapView } from './MapView';

const STORAGE_KEY = 'resqnet_active_bystander_incident';
const PENDING_PATCH_KEY = 'resqnet_pending_patch';

const SOS_STAGES = [
  { key: 'ALERTING', label: 'SOS Alerting' },
  { key: 'DISPATCHED', label: 'Unit Dispatched' },
  { key: 'EN_ROUTE', label: 'En Route / On Scene' },
  { key: 'RESOLVED', label: 'Resolved' },
] as const;

function getStageIndex(status?: string): number {
  if (!status || status === 'REPORTED' || status === 'ALERTING') return 0;
  if (status === 'DISPATCHED') return 1;
  if (
    status === 'EN_ROUTE' ||
    status === 'ARRIVED_ON_SCENE' ||
    status === 'TRANSPORTING'
  ) {
    return 2;
  }
  return 3;
}

interface ActiveBystanderIncident {
  incidentId: string;
  bystanderToken: string;
  gridId: string;
  alertedAmbulanceCount: number;
  alertedProfessionalCount: number;
}

export function BystanderView() {
  const { token, user } = useAuth();
  const { pushToast } = useToast();
  const [coords, setCoords] = useState<Coordinates>({
    latitude: 12.9176,
    longitude: 77.6238,
    accuracyMeters: 15,
  });
  const [gpsStatus, setGpsStatus] = useState<string>(
    'Default Silk Board pin (click map or tap Use Live GPS)',
  );
  const [phone, setPhone] = useState(user?.phone ?? '+919876543210');
  const [consentShare, setConsentShare] = useState(true);
  const [severity, setSeverity] = useState<SeverityEstimate>('HIGH');
  const [sendingSos, setSendingSos] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeIncident, setActiveIncident] = useState<ActiveBystanderIncident | null>(
    () => {
      try {
        const saved = sessionStorage.getItem(STORAGE_KEY);
        return saved ? (JSON.parse(saved) as ActiveBystanderIncident) : null;
      } catch {
        return null;
      }
    },
  );

  const [detail, setDetail] = useState<IncidentDetailResponse | null>(null);
  const [responderLoc, setResponderLoc] = useState<Coordinates | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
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
  const [driveLink, setDriveLink] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const requestGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Browser GPS unavailable — tap map to set pin');
      return;
    }
    setGpsStatus('Acquiring live GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: Math.round(pos.coords.accuracy),
        });
        setGpsStatus(`Live GPS locked (±${Math.round(pos.coords.accuracy)}m)`);
      },
      () => {
        setGpsStatus('GPS permission denied — tap map to drop pin');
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
        // ignore transient polling errors
      }
    };

    void loadDetail();

    const ws = new DispatchWsClient(
      token ?? undefined,
      (event) => {
        if (
          event.type === 'incident.updated' &&
          event.incidentId === activeIncident.incidentId
        ) {
          pushToast({
            kind: 'info',
            title: `Rescue Update: ${event.status}`,
            detail: 'Live status updated from emergency dispatch.',
          });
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
        void loadDetail();
      },
    );
    ws.connect();

    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);

    return () => {
      mounted = false;
      clearInterval(timer);
      ws.close();
    };
  }, [activeIncident, token, pushToast]);

  const handleSos = async () => {
    setError(null);
    setSendingSos(true);
    try {
      const res = await api.createIncident(
        {
          location: coords,
          reportedAtClient: new Date().toISOString(),
          severityEstimate: severity,
          bystanderPhoneTemp: phone.trim() || undefined,
          consentContactShare: consentShare,
        },
        token ?? undefined,
      );
      const payload: ActiveBystanderIncident = {
        incidentId: res.incidentId,
        bystanderToken: res.bystanderToken,
        gridId: res.gridId,
        alertedAmbulanceCount: res.alertedAmbulanceCount,
        alertedProfessionalCount: res.alertedProfessionalCount,
      };
      setActiveIncident(payload);
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send SOS');
    } finally {
      setSendingSos(false);
    }
  };

  const handleSaveDetails = async () => {
    if (!activeIncident) return;
    setChipsSaved(false);
    const extraNote = driveLink.trim()
      ? `${chips.landmarkDescription ? `${chips.landmarkDescription} | ` : ''}Drive: ${driveLink.trim()}`
      : chips.landmarkDescription || undefined;

    const payload = {
      severityEstimate: severity,
      optionalDetails: {
        ...chips,
        landmarkDescription: extraNote,
      },
    };

    try {
      await api.patchIncident(
        activeIncident.incidentId,
        payload,
        activeIncident.bystanderToken,
      );
      sessionStorage.removeItem(PENDING_PATCH_KEY);
      setChipsSaved(true);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status === 404) {
          sessionStorage.removeItem(STORAGE_KEY);
          sessionStorage.removeItem(PENDING_PATCH_KEY);
          setActiveIncident(null);
          setDetail(null);
          setError('Previous SOS session expired after server restart. Ready for a new SOS.');
        } else {
          setError(err.message);
        }
        return;
      }
      sessionStorage.setItem(
        PENDING_PATCH_KEY,
        JSON.stringify({
          incidentId: activeIncident.incidentId,
          bystanderToken: activeIncident.bystanderToken,
          payload,
        }),
      );
      setError('Offline/weak connection — details queued and will auto-sync when online.');
    }
  };

  useEffect(() => {
    const flushQueue = async () => {
      try {
        const raw = sessionStorage.getItem(PENDING_PATCH_KEY);
        if (!raw) return;
        const queued = JSON.parse(raw) as {
          incidentId: string;
          bystanderToken: string;
          payload: Parameters<typeof api.patchIncident>[1];
        };
        await api.patchIncident(
          queued.incidentId,
          queued.payload,
          queued.bystanderToken,
        );
        sessionStorage.removeItem(PENDING_PATCH_KEY);
        setChipsSaved(true);
        setError(null);
      } catch {
        // remain queued
      }
    };

    window.addEventListener('online', flushQueue);
    return () => window.removeEventListener('online', flushQueue);
  }, []);

  const uploadFile = async (file: File) => {
    if (!activeIncident) return;
    const isVideo = file.type.startsWith('video/');
    const mediaType = isVideo ? 'VIDEO' : 'IMAGE';
    const mimeType = (file.type || 'image/jpeg') as
      | 'video/mp4'
      | 'video/webm'
      | 'video/quicktime'
      | 'image/jpeg'
      | 'image/png'
      | 'image/webp';

    setUploadStatus(`Uploading ${file.name}...`);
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
      setUploadStatus(`Uploaded ${file.name} (shared with assigned responders)`);
    } catch {
      setUploadStatus('Upload failed after retries — emergency dispatch stays active');
    }
  };

  const openCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Live camera not available in this browser; use Capture / File Upload below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 50);
    } catch {
      setError('Camera permission denied. You can still attach photos/videos from storage.');
    }
  };

  const closeCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  const capturePhotoFromStream = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          const file = new File([blob], `crash-photo-${Date.now()}.jpg`, {
            type: 'image/jpeg',
          });
          void uploadFile(file);
        }
        closeCamera();
      },
      'image/jpeg',
      0.85,
    );
  };

  const resetSos = () => {
    sessionStorage.removeItem(STORAGE_KEY);
    setActiveIncident(null);
    setDetail(null);
    setResponderLoc(null);
    setUploadStatus(null);
    setChipsSaved(false);
    setDriveLink('');
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-300 px-3 py-1 text-xs font-bold text-rose-700 border border-rose-200">
              <AlertTriangle className="h-3.5 w-3.5" />
              Citizen Emergency SOS
            </span>
            <h1 className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
              Report an Accident &amp; Dispatch Help
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Only your contact number &amp; live location are required to dispatch nearby ambulances and doctors.
            </p>
          </div>
          <button
            type="button"
            onClick={requestGps}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <MapPin className="h-4 w-4 text-rose-600 dark:text-rose-400" />
            Use Live GPS
          </button>
        </div>

        <p className="text-xs font-medium text-slate-500" role="status">
          Pin: {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)} — {gpsStatus}
        </p>

        <MapView
          center={BENGALURU_DEFAULT_CENTER}
          incidentLocation={coords}
          responderLocation={responderLoc}
          onPickLocation={activeIncident ? undefined : setCoords}
          heightClassName="h-72"
        />

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        {!activeIncident ? (
          <div className="space-y-4 pt-2">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Your Contact Phone</span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  placeholder="+919876543210"
                />
              </label>
              <label className="block text-sm">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Estimated Severity</span>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as SeverityEstimate)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                  <option value="UNKNOWN">UNKNOWN</option>
                </select>
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={consentShare}
                onChange={(e) => setConsentShare(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-rose-600"
              />
              Share my phone &amp; exact location only with the accepted ambulance / medical practitioner
            </label>

            <button
              type="button"
              onClick={() => void handleSos()}
              disabled={sendingSos}
              className="w-full rounded-2xl bg-rose-600 px-6 py-4 text-base font-extrabold tracking-wide text-white shadow-sm hover:bg-rose-500 focus:outline-none focus:ring-4 focus:ring-rose-200 disabled:opacity-60 transition-colors"
            >
              {sendingSos ? 'DISPATCHING EMERGENCY ALERT...' : 'SEND EMERGENCY SOS NOW'}
            </button>
          </div>
        ) : (
          <div className="space-y-5 border-t border-slate-200 dark:border-slate-800 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/40 p-4">
              <div>
                <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  SOS Live — Status: {detail?.status ?? 'ALERTING'}
                </p>
                <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
                  Incident {activeIncident.incidentId.slice(0, 8)} • Grid {activeIncident.gridId} •{' '}
                  {activeIncident.alertedAmbulanceCount} ambulance(s) &amp;{' '}
                  {activeIncident.alertedProfessionalCount} practitioner(s) alerted •{' '}
                  Elapsed {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:
                  {String(elapsedSec % 60).padStart(2, '0')}
                </p>
              </div>
              <button
                type="button"
                onClick={resetSos}
                className="rounded-xl border border-emerald-300 bg-white px-3.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-slate-800"
              >
                Report Another
              </button>
            </div>

            {/* 4-Stage Visual Progress Stepper */}
            <div className="grid grid-cols-4 gap-2">
              {SOS_STAGES.map((stage, idx) => {
                const currentIdx = getStageIndex(detail?.status);
                const done = idx <= currentIdx;
                return (
                  <div
                    key={stage.key}
                    className={`rounded-xl border px-3 py-2 text-center text-[11px] font-bold transition-colors ${
                      done
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-500'
                    }`}
                  >
                    {idx + 1}. {stage.label}
                  </div>
                );
              })}
            </div>

            {detail && detail.assignedResponders.length > 0 && (
              <div className="rounded-2xl border border-sky-200 bg-sky-50/60 dark:border-sky-800 dark:bg-sky-950/30 p-4 space-y-3">
                <h2 className="text-sm font-bold text-sky-900 dark:text-sky-200">
                  Assigned Rescue Team En Route
                </h2>
                {detail.assignedResponders.map((r) => (
                  <div
                    key={r.responderId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-100 bg-white dark:border-sky-900 dark:bg-slate-900 p-3 text-sm"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{r.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {r.assignmentRole} • {r.operationalStatus}
                        {r.vehicleNumber ? ` • ${r.vehicleNumber}` : ''}
                      </p>
                    </div>
                    <a
                      href={`tel:${r.phone}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      {r.phone}
                    </a>
                  </div>
                ))}
              </div>
            )}

            {/* Media & Optional Details */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60 p-5 space-y-4">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Attach Scene Photos / Videos &amp; Hazard Info (Non-Blocking)
              </h2>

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
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-colors ${
                      chips[key]
                        ? 'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={chips.landmarkDescription}
                  onChange={(e) =>
                    setChips((prev) => ({ ...prev, landmarkDescription: e.target.value }))
                  }
                  placeholder="Landmark notes (e.g., Silk Board flyover)"
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                  <HardDrive className="h-4 w-4 text-slate-400 shrink-0" />
                  <input
                    type="url"
                    value={driveLink}
                    onChange={(e) => setDriveLink(e.target.value)}
                    placeholder="Google Drive link (optional)"
                    className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void openCamera()}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Camera className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                  Open Camera
                </button>

                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                  <FolderOpen className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  Upload from Device / Drive
                  <input
                    type="file"
                    accept="image/*,video/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadFile(f);
                    }}
                  />
                </label>

                <button
                  type="button"
                  onClick={() => void handleSaveDetails()}
                  className="ml-auto rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-rose-600 dark:hover:bg-rose-500"
                >
                  {chipsSaved ? 'Details Updated' : 'Save Details'}
                </button>
              </div>

              {uploadStatus && (
                <p className="text-xs font-semibold text-sky-700 dark:text-sky-400">{uploadStatus}</p>
              )}

              {cameraOpen && (
                <div className="rounded-xl border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900 p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Live Camera Capture</span>
                    <button
                      type="button"
                      onClick={closeCamera}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    className="w-full max-h-56 rounded-lg bg-slate-900 object-cover"
                  />
                  <button
                    type="button"
                    onClick={capturePhotoFromStream}
                    className="w-full rounded-xl bg-rose-600 py-2 text-xs font-bold text-white hover:bg-rose-500"
                  >
                    Capture &amp; Upload Photo
                  </button>
                </div>
              )}
            </div>

            {/* Emergency Quick-Dial & Waiting First-Aid Guide */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-4 space-y-2.5">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Direct Emergency Helplines
                </p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href="tel:108"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-300"
                  >
                    <Phone className="h-3.5 w-3.5" /> 108 Ambulance
                  </a>
                  <a
                    href="tel:112"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 border border-sky-200 px-3 py-1.5 text-xs font-bold text-sky-700 dark:bg-sky-950/60 dark:border-sky-800 dark:text-sky-300"
                  >
                    <Phone className="h-3.5 w-3.5" /> 112 National SOS
                  </a>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-4 space-y-1.5">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  While Waiting for Rescue
                </p>
                <ul className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                  <li>• Keep traffic clear &amp; turn on vehicle hazard lights.</li>
                  <li>• Do not move neck/spine unless fire or fuel leak exists.</li>
                  <li>• Apply firm cloth pressure to control heavy bleeding.</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
