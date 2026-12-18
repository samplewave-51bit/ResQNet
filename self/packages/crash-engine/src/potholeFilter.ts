import type { SensorSample } from './types.js';

const FREE_FALL_THRESHOLD_G = 0.35;
const FREE_FALL_MIN_MS = 120;
const FREE_FALL_MAX_MS = 450;

/**
 * Detects pre-impact weightlessness (120-450ms of |a| < 0.35G), the hallmark
 * of a phone slipping out of a pocket or handlebar mount before hitting ground.
 */
export function detectFreeFall(preWindow: SensorSample[]): boolean {
  if (preWindow.length < 2) return false;

  let streakStartTs: number | null = null;
  let longestFreeFallMs = 0;

  for (let i = 0; i < preWindow.length; i++) {
    const sample = preWindow[i];
    if (sample.rawMagG < FREE_FALL_THRESHOLD_G) {
      if (streakStartTs === null) {
        streakStartTs = sample.ts;
      }
      const duration = sample.ts - streakStartTs;
      if (duration > longestFreeFallMs) {
        longestFreeFallMs = duration;
      }
    } else {
      streakStartTs = null;
    }
  }

  return longestFreeFallMs >= FREE_FALL_MIN_MS && longestFreeFallMs <= FREE_FALL_MAX_MS + 150;
}

/**
 * Detects periodic pedestrian gait (1.4 - 2.4 Hz cyclic acceleration pulses
 * with low walking speed 2-8 km/h) in the post-impact window.
 */
export function detectWalkingCadence(postWindow: SensorSample[]): boolean {
  if (postWindow.length < 15) return false;
  const durationSec = (postWindow[postWindow.length - 1].ts - postWindow[0].ts) / 1000;
  if (durationSec < 2.5) return false;

  let peaks = 0;
  for (let i = 1; i < postWindow.length - 1; i++) {
    const prev = postWindow[i - 1].rawMagG;
    const curr = postWindow[i].rawMagG;
    const next = postWindow[i + 1].rawMagG;
    if (curr > prev && curr >= next && curr >= 1.25 && curr <= 3.2) {
      peaks++;
    }
  }

  const peakFreqHz = peaks / durationSec;
  const avgSpeed =
    postWindow.reduce((acc, s) => acc + s.speedKmh, 0) / postWindow.length;

  return peakFreqHz >= 1.3 && peakFreqHz <= 2.6 && avgSpeed >= 2.0 && avgSpeed <= 8.5;
}

/**
 * Returns a rejection reason if post-impact telemetry proves a pothole,
 * continued riding, screen unlock by conscious rider, or normal walking.
 */
export function checkPostImpactFalsePositive(
  postWindow: SensorSample[],
  postImpactSpeedKmh: number,
  screenUnlockedAfterImpact: boolean
): string | null {
  if (screenUnlockedAfterImpact) {
    return 'SCREEN_UNLOCKED_BY_USER';
  }

  if (postWindow.length === 0) {
    return null;
  }

  // Sustained speed or speed recovery > 12 km/h after impact window
  const tailSamples = postWindow.slice(Math.floor(postWindow.length / 2));
  const tailMaxSpeed = tailSamples.reduce((m, s) => Math.max(m, s.speedKmh), 0);
  if (postImpactSpeedKmh > 12 || tailMaxSpeed > 15) {
    return 'MOTION_RESUMED_POTHOLE_OR_MOUNT_DROP';
  }

  if (detectWalkingCadence(postWindow)) {
    return 'WALKING_CADENCE_DETECTED';
  }

  return null;
}
