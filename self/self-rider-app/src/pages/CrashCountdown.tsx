import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { MessageSquareWarning, PhoneCall, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import type { CrashEvaluation } from '@resqnet/crash-engine';
import {
  cancelCrashCandidateApi,
  ensureDemoRiderSession,
  getCrashCandidate,
  getStoredRiderId,
  simulateIvrAction,
  triggerOfflineSmsReplay,
  type CrashCandidateStatusDto,
} from '../services/selfApi';
import { buildSmsFallbackHref, formatOfflineSmsBeacon } from '../sw/smsFallback';

interface LocationState {
  evaluation?: CrashEvaluation;
  candidateId?: string | null;
  lat?: number;
  lng?: number;
  offlineQueued?: boolean;
}

export function CrashCountdown() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const state = (location.state as LocationState | null) ?? {};
  const candidateId = searchParams.get('candidateId') ?? state.candidateId ?? null;

  const [secondsLeft, setSecondsLeft] = useState(45);
  const [sliderValue, setSliderValue] = useState(0);
  const [sirenOn, setSirenOn] = useState(false);
  const [remoteStatus, setRemoteStatus] = useState<CrashCandidateStatusDto | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string>(
    'Server 45s clock active. Ambulance dispatches automatically if uncancelled.'
  );
  const audioCtxRef = useRef<AudioContext | null>(null);

  const riderId = getStoredRiderId() ?? '00000000-0000-0000-0000-000000000000';
  const lat = state.lat ?? 12.9716;
  const lng = state.lng ?? 77.5946;
  const peakG = state.evaluation?.peakG ?? 9.5;
  const score = state.evaluation?.score ?? 90;
  const speed = state.evaluation?.preImpactSpeedKmh ?? 60;

  const smsPayload = formatOfflineSmsBeacon({
    riderId,
    lat,
    lng,
    peakG,
    crashScore: score,
    speedKmh: speed,
  });

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!candidateId) return;
    const poller = window.setInterval(() => {
      void getCrashCandidate(candidateId)
        .then((res) => {
          setRemoteStatus(res);
          if (res.status === 'DISPATCHED') {
            setSecondsLeft(0);
            setFeedbackMsg(
              `AMBULANCE DISPATCHED (Incident ${res.roadSafetyIncidentId?.slice(0, 8)})`
            );
          } else if (res.status.startsWith('CANCELLED')) {
            setFeedbackMsg(`Cancelled (${res.status})`);
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(poller);
  }, [candidateId]);

  useEffect(() => {
    if (!sirenOn) {
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
      return;
    }

    const AudioCtx = window.AudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();

    let high = true;
    const freqToggle = window.setInterval(() => {
      high = !high;
      osc.frequency.setValueAtTime(high ? 880 : 640, ctx.currentTime);
    }, 450);

    return () => {
      clearInterval(freqToggle);
      osc.stop();
      void ctx.close().catch(() => undefined);
    };
  }, [sirenOn]);

  async function handleConfirmCancel() {
    setSirenOn(false);
    if (candidateId) {
      try {
        await cancelCrashCandidateApi(candidateId, 'Rider slid I AM OK in cockpit');
      } catch {
        // Ignore if already offline/resolved
      }
    }
    navigate('/');
  }

  function handleSliderChange(val: number) {
    setSliderValue(val);
    if (val >= 95) {
      void handleConfirmCancel();
    }
  }

  async function handleTestSmsGateway() {
    try {
      const session = await ensureDemoRiderSession();
      const signedSmsPayload = formatOfflineSmsBeacon({
        riderId: session.riderId,
        lat,
        lng,
        peakG,
        crashScore: score,
        speedKmh: speed,
      });
      const resp = await triggerOfflineSmsReplay(signedSmsPayload);
      setFeedbackMsg(
        `Offline SMS beacon queued (${resp.status})! Candidate: ${resp.candidateId}`
      );
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'SMS gateway call failed');
    }
  }

  async function handleDevIvrSim(payload: { digits?: string; callStatus?: 'unreachable' | 'no-answer' }) {
    if (!candidateId) {
      setFeedbackMsg('No server candidateId active yet.');
      return;
    }
    try {
      const res = await simulateIvrAction(candidateId, payload);
      setFeedbackMsg(`IVR simulator response: ${res.action}`);
      if (payload.digits === '1') {
        setSirenOn(false);
        navigate('/');
      }
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'IVR simulator failed');
    }
  }

  const stageLabel =
    remoteStatus?.status === 'DISPATCHED'
      ? 'AMBULANCE DISPATCHED'
      : secondsLeft <= 0
        ? 'DISPATCHING AMBULANCE...'
        : secondsLeft <= 30
          ? 'T+15s IVR VOICE CALL IN PROGRESS'
          : 'T+0s LAST-GASP REGISTERED';

  return (
    <div className="countdown-screen pulse">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="state-pill state-alerting">{stageLabel}</span>
        <button type="button" className="btn" onClick={() => setSirenOn((v) => !v)}>
          {sirenOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
          {sirenOn ? 'Mute Siren' : 'Play Siren'}
        </button>
      </div>

      <div style={{ textAlign: 'center', margin: '12px 0' }}>
        <div style={{ fontSize: 13, letterSpacing: '0.1em', color: '#fecaca', fontWeight: 700 }}>
          CRASH DETECTED · SCORE {score}/100 · {peakG}G
        </div>
        <div style={{ fontSize: 92, fontWeight: 900, lineHeight: 1, margin: '10px 0' }}>
          {secondsLeft}s
        </div>
        <p style={{ color: '#fee2e2', fontSize: 14, margin: 0 }}>{feedbackMsg}</p>
      </div>

      <div className="card" style={{ background: 'rgba(17, 24, 33, 0.9)' }}>
        <div className="card-title">
          <span>Server Escalation State</span>
          <PhoneCall size={15} />
        </div>
        <div style={{ fontSize: 13, color: '#e2e8f0', lineHeight: 1.6 }}>
          <div>
            Candidate ID: <code>{candidateId ?? 'LOCAL_OFFLINE'}</code>
          </div>
          <div>
            Status: <strong>{remoteStatus?.status ?? 'VERIFYING'}</strong> · Device:{' '}
            <strong>{remoteStatus?.deviceStatus ?? (state.offlineQueued ? 'OFFLINE' : 'ONLINE')}</strong>
          </div>
          <div>
            IVR Outcome: <strong>{remoteStatus?.ivrOutcome ?? 'Pending T+15s check-in'}</strong>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="slider-cancel-track">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 13,
              fontWeight: 800,
              marginBottom: 8,
              color: '#6ee7b7',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={16} /> SLIDE RIGHT TO CANCEL — I&apos;M OK
            </span>
            <span>{sliderValue}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={sliderValue}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            className="slider-cancel-input"
            aria-label="Slide to confirm you are OK and cancel dispatch"
          />
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <a
            href={buildSmsFallbackHref({
              riderId,
              lat,
              lng,
              peakG,
              crashScore: score,
              speedKmh: speed,
            })}
            className="btn btn-block"
            style={{ textDecoration: 'none' }}
          >
            <MessageSquareWarning size={16} /> Open SMS Fallback
          </a>
          <button type="button" className="btn btn-block" onClick={() => void handleTestSmsGateway()}>
            Send SMS Beacon (Dev)
          </button>
        </div>

        {candidateId && (
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="btn btn-block"
              onClick={() => void handleDevIvrSim({ digits: '1' })}
            >
              IVR: Press 1 Safe (Dev)
            </button>
            <button
              type="button"
              className="btn btn-block"
              onClick={() => void handleDevIvrSim({ callStatus: 'unreachable' })}
            >
              IVR: Unreachable (Dev)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
