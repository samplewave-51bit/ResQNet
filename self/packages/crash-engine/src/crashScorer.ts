import { checkPostImpactFalsePositive, detectFreeFall } from './potholeFilter.js';
import type { CrashEvaluation, ScoreBreakdown, SensorSample } from './types.js';

function linearMagG(s: SensorSample): number {
  return Math.sqrt(s.ax * s.ax + s.ay * s.ay + s.az * s.az);
}

function angularMagRadSec(s: SensorSample): number {
  const gx = s.gx ?? 0;
  const gy = s.gy ?? 0;
  const gz = s.gz ?? 0;
  return Math.sqrt(gx * gx + gy * gy + gz * gz);
}

function computePeakG(samples: SensorSample[]): { peakG: number; railClipped: boolean } {
  let peakG = 0;
  let railClipped = false;
  for (const s of samples) {
    const mag = Math.max(s.rawMagG, linearMagG(s));
    if (mag > peakG) peakG = mag;
    if (s.railClipped) railClipped = true;
  }
  return { peakG: Number(peakG.toFixed(2)), railClipped };
}

function computePreImpactSpeed(preWindow: SensorSample[]): number {
  if (preWindow.length === 0) return 0;
  // Take max/mean of earlier pre-impact samples before braking tail
  const headCount = Math.max(1, Math.floor(preWindow.length * 0.7));
  let maxSpeed = 0;
  for (let i = 0; i < headCount; i++) {
    if (preWindow[i].speedKmh > maxSpeed) {
      maxSpeed = preWindow[i].speedKmh;
    }
  }
  return Number(maxSpeed.toFixed(2));
}

function computePostImpactSpeed(postWindow: SensorSample[]): number {
  if (postWindow.length === 0) return 0;
  // Average over the settling tail (last 50% of postWindow)
  const start = Math.floor(postWindow.length / 2);
  const slice = postWindow.slice(start);
  const sum = slice.reduce((acc, s) => acc + s.speedKmh, 0);
  return Number((sum / slice.length).toFixed(2));
}

function computeStdDevMagG(samples: SensorSample[]): number {
  if (samples.length < 2) return 99;
  const vals = samples.map((s) => s.rawMagG);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const variance = vals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / vals.length;
  return Math.sqrt(variance);
}

function computeOrientationShiftDeg(preWindow: SensorSample[], postWindow: SensorSample[]): number {
  if (preWindow.length === 0 || postWindow.length === 0) return 0;
  const preRef = preWindow[0];
  const postRef = postWindow[postWindow.length - 1];
  const dot = preRef.ax * postRef.ax + preRef.ay * postRef.ay + preRef.az * postRef.az;
  const magA = Math.sqrt(preRef.ax ** 2 + preRef.ay ** 2 + preRef.az ** 2);
  const magB = Math.sqrt(postRef.ax ** 2 + postRef.ay ** 2 + postRef.az ** 2);
  if (magA < 0.05 || magB < 0.05) return 0;
  const cos = Math.max(-1, Math.min(1, dot / (magA * magB)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Evaluates a rolling pre-impact + post-impact window using the 5-stage
 * sensor-fusion pipeline.
 *
 * - If `postWindow` is empty (T+0.1s impact moment), checks whether to fire
 *   an immediate `LAST_GASP_PREALERT` packet before potential phone destruction.
 * - Otherwise scores impact impulse, speed drop, tumble/orientation lock,
 *   post-impact immobility, optional barometer spike, and standing-drop penalty.
 */
export function evaluateImpactWindow(
  preWindow: SensorSample[],
  postWindow: SensorSample[],
  screenUnlockedAfterImpact: boolean
): CrashEvaluation {
  const allSamples = [...preWindow, ...postWindow.slice(0, 3)];
  const { peakG, railClipped } = computePeakG(allSamples);
  const preImpactSpeedKmh = computePreImpactSpeed(preWindow);
  const postImpactSpeedKmh = computePostImpactSpeed(postWindow);
  const freeFallDetected = detectFreeFall(preWindow);

  const emptyBreakdown: ScoreBreakdown = {
    impactPts: 0,
    decelPts: 0,
    tumblePts: 0,
    immobilePts: 0,
    baroPts: 0,
    dropPenalty: 0,
  };

  if (screenUnlockedAfterImpact) {
    return {
      decision: 'IGNORE',
      score: 0,
      reason: 'SCREEN_UNLOCKED_BY_USER',
      peakG,
      preImpactSpeedKmh,
      postImpactSpeedKmh,
      freeFallDetected,
      breakdown: emptyBreakdown,
    };
  }

  // Immediate T+0.1s Last-Gasp path before 6-second confirmation window completes
  if (postWindow.length === 0) {
    if ((peakG >= 6.5 || railClipped) && preImpactSpeedKmh >= 25 && !freeFallDetected) {
      return {
        decision: 'LAST_GASP_PREALERT',
        score: 70,
        reason: 'SEVERE_IMPACT_AT_SPEED_LAST_GASP',
        peakG,
        preImpactSpeedKmh,
        postImpactSpeedKmh: 0,
        freeFallDetected,
        breakdown: {
          ...emptyBreakdown,
          impactPts: 35,
          decelPts: 30,
          tumblePts: 5,
        },
      };
    }

    return {
      decision: 'IGNORE',
      score: 0,
      reason: 'INSUFFICIENT_IMMEDIATE_EVIDENCE',
      peakG,
      preImpactSpeedKmh,
      postImpactSpeedKmh: 0,
      freeFallDetected,
      breakdown: emptyBreakdown,
    };
  }

  const falsePositiveReason = checkPostImpactFalsePositive(
    postWindow,
    postImpactSpeedKmh,
    screenUnlockedAfterImpact
  );
  if (falsePositiveReason) {
    return {
      decision: 'IGNORE',
      score: 0,
      reason: falsePositiveReason,
      peakG,
      preImpactSpeedKmh,
      postImpactSpeedKmh,
      freeFallDetected,
      breakdown: emptyBreakdown,
    };
  }

  // 1. Impact Impulse (0-35 pts)
  let impactPts = 0;
  if (peakG >= 7.0 || railClipped) {
    impactPts = 35;
  } else if (peakG >= 4.0) {
    impactPts = 20;
  }

  // 2. Severe Deceleration (0-30 pts)
  let decelPts = 0;
  const speedDrop = preImpactSpeedKmh - postImpactSpeedKmh;
  if (preImpactSpeedKmh >= 25 && postImpactSpeedKmh < 5) {
    decelPts = 30;
  } else if (speedDrop > 25) {
    decelPts = 20;
  }

  // 3. Tumble / Orientation Lock (0-20 pts)
  let tumblePts = 0;
  const maxGyro = [...preWindow, ...postWindow].reduce(
    (m, s) => Math.max(m, angularMagRadSec(s)),
    0
  );
  const orientationShiftDeg = computeOrientationShiftDeg(preWindow, postWindow);
  if (maxGyro > 4.5 || orientationShiftDeg >= 55) {
    tumblePts = 20;
  }

  // 4. Post-Impact Immobility (0-15 pts)
  let immobilePts = 0;
  const postDurationMs = postWindow[postWindow.length - 1].ts - postWindow[0].ts;
  const settlingWindow = postWindow.slice(Math.floor(postWindow.length * 0.25));
  const stdDev = computeStdDevMagG(settlingWindow);
  if (postDurationMs >= 3_500 && stdDev < 0.15) {
    immobilePts = 15;
  }

  // 5. Optional Barometer Airbag Spike (0-15 pts)
  let baroPts = 0;
  const pressures = allSamples
    .map((s) => s.pressureHpa)
    .filter((p): p is number => typeof p === 'number');
  if (pressures.length >= 2) {
    const minP = Math.min(...pressures);
    const maxP = Math.max(...pressures);
    if (maxP - minP > 6) {
      baroPts = 15;
    }
  }

  // 6. Standing phone drop penalty
  const dropPenalty = preImpactSpeedKmh < 15 && freeFallDetected ? 40 : 0;

  const rawScore = impactPts + decelPts + tumblePts + immobilePts + baroPts - dropPenalty;
  const score = Math.max(0, Math.min(100, rawScore));

  const breakdown: ScoreBreakdown = {
    impactPts,
    decelPts,
    tumblePts,
    immobilePts,
    baroPts,
    dropPenalty,
  };

  if (score >= 65) {
    return {
      decision: 'CONFIRMED_CRASH',
      score,
      reason: railClipped ? 'RAIL_CLIPPED_IMPACT_CONFIRMED' : 'MULTI_SIGNAL_CRASH_CONFIRMED',
      peakG,
      preImpactSpeedKmh,
      postImpactSpeedKmh,
      freeFallDetected,
      breakdown,
    };
  }

  return {
    decision: 'IGNORE',
    score,
    reason: 'SCORE_BELOW_THRESHOLD',
    peakG,
    preImpactSpeedKmh,
    postImpactSpeedKmh,
    freeFallDetected,
    breakdown,
  };
}
