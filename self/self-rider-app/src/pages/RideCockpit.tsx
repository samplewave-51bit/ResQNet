import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  BatteryCharging,
  Navigation,
  Play,
  Radio,
  ShieldAlert,
  Square,
  Zap,
} from 'lucide-react';
import {
  CRASH_SCENARIOS,
  type CrashEvaluation,
  type RideStateSnapshot,
  type SensorSample,
} from '@resqnet/crash-engine';
import {
  SensorAdapter,
  type DeviceContextSnapshot,
  type TelemetrySourceMode,
} from '../sensors/sensorAdapter';
import {
  endRideSession,
  ensureDemoRiderSession,
  getStoredRiderId,
  reportCrashCandidate,
  sendRideHeartbeat,
  startRideSession,
} from '../services/selfApi';
import { queueOfflineBeacon } from '../sw/smsFallback';

export function RideCockpit() {
  const navigate = useNavigate();
  const adapterRef = useRef<SensorAdapter | null>(null);
  const rideSessionIdRef = useRef<string | null>(null);
  const lastHbSentRef = useRef<number>(0);

  const [mode, setMode] = useState<TelemetrySourceMode>('SIMULATION');
  const [rideState, setRideState] = useState<RideStateSnapshot>({
    state: 'STANDBY',
    manualOverride: false,
    armedSinceTs: null,
    highSpeedSinceTs: null,
    lowSpeedSinceTs: null,
    recommendedHz: 1,
  });
  const [latestSample, setLatestSample] = useState<SensorSample | null>(null);
  const [deviceCtx, setDeviceCtx] = useState<DeviceContextSnapshot>({
    batteryPct: 86,
    charging: false,
    wakeLockActive: false,
    online: true,
    liveMotionPermitted: false,
  });
  const [lastEval, setLastEval] = useState<CrashEvaluation | null>(null);
  const [rideSessionId, setRideSessionId] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string>(
    'Auto-arms above 20 km/h for 10s, or tap Start Ride.'
  );

  useEffect(() => {
    const adapter = new SensorAdapter({
      onSample: (sample, snap, ctx) => {
        setLatestSample(sample);
        setRideState(snap);
        setDeviceCtx(ctx);

        const now = Date.now();
        if (rideSessionIdRef.current && now - lastHbSentRef.current >= 4000) {
          lastHbSentRef.current = now;
          void sendRideHeartbeat(rideSessionIdRef.current, {
            latitude: sample.lat,
            longitude: sample.lng,
            speedKmh: sample.speedKmh,
            batteryPct: ctx.batteryPct,
          }).catch(() => undefined);
        }
      },
      onCrashEvaluation: (evaluation, trigger) => {
        setLastEval(evaluation);
        if (
          evaluation.decision === 'LAST_GASP_PREALERT' ||
          evaluation.decision === 'CONFIRMED_CRASH'
        ) {
          void handleCandidateTrigger(evaluation, trigger);
        } else {
          setStatusNote(`Filtered out (${evaluation.reason}) — score ${evaluation.score}/100`);
        }
      },
    });

    adapterRef.current = adapter;
    return () => {
      adapter.stop();
    };
  }, []);

  async function handleCandidateTrigger(
    evaluation: CrashEvaluation,
    trigger: 'LAST_GASP' | 'CONFIRMED_IMPACT'
  ) {
    const lat = latestSample?.lat ?? 12.9716;
    const lng = latestSample?.lng ?? 77.5946;
    let riderId = getStoredRiderId();

    try {
      if (!riderId) {
        const session = await ensureDemoRiderSession();
        riderId = session.riderId;
      }
      const created = await reportCrashCandidate({
        riderId,
        rideSessionId: rideSessionIdRef.current,
        triggerType: trigger,
        location: { lat, lng, accuracyM: latestSample?.accuracyM ?? 8 },
        crashScore: evaluation.score,
        telemetrySummary: {
          peakG: evaluation.peakG,
          preImpactSpeedKmh: evaluation.preImpactSpeedKmh,
          postImpactSpeedKmh: evaluation.postImpactSpeedKmh,
        },
      });
      navigate(`/countdown?candidateId=${created.candidateId}`, {
        state: {
          evaluation,
          candidateId: created.candidateId,
          lat,
          lng,
        },
      });
    } catch {
      queueOfflineBeacon({
        riderId: riderId ?? '00000000-0000-0000-0000-000000000000',
        lat,
        lng,
        peakG: evaluation.peakG,
        crashScore: evaluation.score,
        speedKmh: evaluation.preImpactSpeedKmh,
      });
      navigate('/countdown', {
        state: {
          evaluation,
          candidateId: null,
          lat,
          lng,
          offlineQueued: true,
        },
      });
    }
  }

  async function handleToggleRide() {
    const adapter = adapterRef.current;
    if (!adapter) return;

    if (rideState.state === 'STANDBY') {
      const snap = adapter.startManualRide();
      setRideState(snap);

      if (mode === 'LIVE') {
        await adapter.startLiveMode();
      }

      try {
        const session = await ensureDemoRiderSession();
        const started = await startRideSession({
          riderId: session.riderId,
          latitude: latestSample?.lat ?? 12.9716,
          longitude: latestSample?.lng ?? 77.5946,
          speedKmh: latestSample?.speedKmh ?? 0,
          batteryPct: deviceCtx.batteryPct,
        });
        rideSessionIdRef.current = started.rideSessionId;
        setRideSessionId(started.rideSessionId);
        setStatusNote(`Armed & streaming ride heartbeats (${started.rideSessionId.slice(0, 8)})`);
      } catch {
        setStatusNote('Armed locally (self-api offline; offline SMS fallback ready)');
      }
    } else {
      adapter.stop();
      const snap = adapter.stopManualRide();
      setRideState(snap);
      if (rideSessionIdRef.current) {
        const idToEnd = rideSessionIdRef.current;
        rideSessionIdRef.current = null;
        setRideSessionId(null);
        void endRideSession(idToEnd).catch(() => undefined);
      }
      setStatusNote('Ride stopped — sensors back in 1 Hz STANDBY.');
    }
  }

  function handleQuickCrashDemo() {
    setMode('SIMULATION');
    setStatusNote('Replaying 60 km/h two-wheeler crash scenario...');
    adapterRef.current?.replayScenario(CRASH_SCENARIOS[0].id, 3);
  }

  const stateClass =
    rideState.state === 'CRASH_ALERTING'
      ? 'state-pill state-alerting'
      : rideState.state === 'ARMED' || rideState.state === 'CANDIDATE_WINDOW'
        ? 'state-pill state-armed'
        : 'state-pill state-standby';

  return (
    <div className="page-body">
      <div className="card">
        <div className="card-title">
          <span>Ride Guardian Status</span>
          <span className={stateClass}>
            <Radio size={13} />
            {rideState.state}
          </span>
        </div>

        <div className="hud-grid">
          <div className="metric-tile">
            <div className="metric-label">Vehicle Speed</div>
            <div className="metric-value">
              {(latestSample?.speedKmh ?? 0).toFixed(0)}{' '}
              <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>km/h</span>
            </div>
            <div className="metric-sub">GNSS 1 Hz</div>
          </div>

          <div className="metric-tile">
            <div className="metric-label">Peak Accel</div>
            <div className="metric-value">
              {(latestSample?.rawMagG ?? 1.0).toFixed(2)}{' '}
              <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>G</span>
            </div>
            <div className="metric-sub">Sampling @ {rideState.recommendedHz} Hz</div>
          </div>

          <div className="metric-tile">
            <div className="metric-label">Device Battery</div>
            <div className="metric-value" style={{ fontSize: 22 }}>
              <BatteryCharging size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              {deviceCtx.batteryPct}%
            </div>
            <div className="metric-sub">
              {deviceCtx.wakeLockActive ? 'WakeLock ON' : 'WakeLock OFF'}
            </div>
          </div>

          <div className="metric-tile">
            <div className="metric-label">Sensor Source</div>
            <div className="metric-value" style={{ fontSize: 20 }}>
              <Activity size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              {mode}
            </div>
            <div className="metric-sub">
              {rideSessionId ? `Session ${rideSessionId.slice(0, 8)}` : 'Local buffer'}
            </div>
          </div>
        </div>

        <p style={{ margin: '14px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
          {statusNote}
        </p>
      </div>

      <div className="card">
        <div className="card-title">
          <span>Cockpit Controls</span>
        </div>

        <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
          <button
            type="button"
            className={`btn btn-block ${mode === 'SIMULATION' ? 'btn-primary' : ''}`}
            onClick={() => setMode('SIMULATION')}
          >
            <Zap size={16} /> Replay Mode
          </button>
          <button
            type="button"
            className={`btn btn-block ${mode === 'LIVE' ? 'btn-primary' : ''}`}
            onClick={() => setMode('LIVE')}
          >
            <Navigation size={16} /> Live Phone Sensors
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button
            type="button"
            className={`btn btn-block ${rideState.state === 'STANDBY' ? 'btn-emerald' : 'btn-danger'}`}
            onClick={() => void handleToggleRide()}
          >
            {rideState.state === 'STANDBY' ? (
              <>
                <Play size={18} /> Start Ride Protection
              </>
            ) : (
              <>
                <Square size={18} /> End Ride
              </>
            )}
          </button>

          <button type="button" className="btn btn-block" onClick={handleQuickCrashDemo}>
            <ShieldAlert size={18} color="#f87171" /> Simulate Two-Wheeler Crash -&gt; 45s Cascade
          </button>
        </div>
      </div>

      {lastEval && (
        <div className="card">
          <div className="card-title">
            <span>Last Fusion Evaluation</span>
            <span>{lastEval.decision}</span>
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            Score: <strong style={{ color: 'var(--text-primary)' }}>{lastEval.score}/100</strong> ·
            Peak: <strong>{lastEval.peakG}G</strong> · Reason: <code>{lastEval.reason}</code>
          </div>
        </div>
      )}
    </div>
  );
}
