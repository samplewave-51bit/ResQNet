import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FlaskConical, Play, Send } from 'lucide-react';
import {
  CRASH_SCENARIOS,
  evaluateImpactWindow,
  type CrashEvaluation,
  type CrashScenario,
} from '@resqnet/crash-engine';
import { ensureDemoRiderSession, reportCrashCandidate } from '../services/selfApi';

export function SensorLab() {
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState(CRASH_SCENARIOS[0].id);
  const [evaluation, setEvaluation] = useState<CrashEvaluation | null>(() =>
    evaluateImpactWindow(
      CRASH_SCENARIOS[0].preWindow,
      CRASH_SCENARIOS[0].postWindow,
      CRASH_SCENARIOS[0].screenUnlockedAfterImpact
    )
  );
  const [apiStatus, setApiStatus] = useState<string>('');

  const selectedScenario: CrashScenario =
    CRASH_SCENARIOS.find((s) => s.id === selectedId) ?? CRASH_SCENARIOS[0];

  function handleEvaluate(scenario: CrashScenario) {
    setSelectedId(scenario.id);
    const res = evaluateImpactWindow(
      scenario.preWindow,
      scenario.postWindow,
      scenario.screenUnlockedAfterImpact
    );
    setEvaluation(res);
    setApiStatus('');
  }

  async function handleFireToApi() {
    if (!evaluation) return;
    try {
      const session = await ensureDemoRiderSession();
      const created = await reportCrashCandidate({
        riderId: session.riderId,
        triggerType:
          evaluation.decision === 'LAST_GASP_PREALERT' ? 'LAST_GASP' : 'CONFIRMED_IMPACT',
        location: { lat: 12.9716, lng: 77.5946, accuracyM: 6 },
        crashScore: Math.max(65, evaluation.score),
        telemetrySummary: { scenarioId: selectedScenario.id, peakG: evaluation.peakG },
      });
      navigate(`/countdown?candidateId=${created.candidateId}`, {
        state: { evaluation, candidateId: created.candidateId, lat: 12.9716, lng: 77.5946 },
      });
    } catch (err) {
      setApiStatus(err instanceof Error ? err.message : 'Failed to report crash candidate');
    }
  }

  return (
    <div className="page-body">
      <div className="card">
        <div className="card-title">
          <span>Sensor Fusion Benchmark Scenarios (7 Traps &amp; Crashes)</span>
          <FlaskConical size={16} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {CRASH_SCENARIOS.map((s) => {
            const active = s.id === selectedScenario.id;
            return (
              <button
                key={s.id}
                type="button"
                className={`btn btn-block ${active ? 'btn-primary' : ''}`}
                style={{ justifyContent: 'space-between', textAlign: 'left' }}
                onClick={() => handleEvaluate(s)}
              >
                <span>{s.name}</span>
                <span style={{ fontSize: 11, opacity: 0.85 }}>{s.expectedDecision}</span>
              </button>
            );
          })}
        </div>
      </div>

      {evaluation && (
        <div className="card">
          <div className="card-title">
            <span>5-Stage Fusion Verdict</span>
            <span
              className={`state-pill ${
                evaluation.decision === 'IGNORE' ? 'state-armed' : 'state-alerting'
              }`}
            >
              {evaluation.decision}
            </span>
          </div>

          <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-muted)' }}>
            {selectedScenario.description}
          </p>

          <div className="hud-grid">
            <div className="metric-tile">
              <div className="metric-label">Confidence Score</div>
              <div className="metric-value">{evaluation.score} / 100</div>
              <div className="metric-sub">Reason: {evaluation.reason}</div>
            </div>
            <div className="metric-tile">
              <div className="metric-label">Peak / Delta-v</div>
              <div className="metric-value">{evaluation.peakG}G</div>
              <div className="metric-sub">
                {evaluation.preImpactSpeedKmh} -&gt; {evaluation.postImpactSpeedKmh} km/h
              </div>
            </div>
          </div>

          <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-muted)' }}>
            Breakdown: Impact {evaluation.breakdown.impactPts} + Decel{' '}
            {evaluation.breakdown.decelPts} + Tumble {evaluation.breakdown.tumblePts} + Immobile{' '}
            {evaluation.breakdown.immobilePts} + Baro {evaluation.breakdown.baroPts} - DropPenalty{' '}
            {evaluation.breakdown.dropPenalty}
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
            <button
              type="button"
              className="btn btn-block"
              onClick={() => handleEvaluate(selectedScenario)}
            >
              <Play size={15} /> Re-Evaluate
            </button>
            <button
              type="button"
              className="btn btn-danger btn-block"
              onClick={() => void handleFireToApi()}
            >
              <Send size={15} /> Trigger 45s Server Cascade
            </button>
          </div>

          {apiStatus && (
            <div style={{ marginTop: 10, fontSize: 13, color: 'var(--accent-amber)' }}>
              {apiStatus}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
