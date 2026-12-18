export interface SensorSample {
  /** Timestamp in epoch milliseconds */
  ts: number;
  /** Linear acceleration X axis in G */
  ax: number;
  /** Linear acceleration Y axis in G */
  ay: number;
  /** Linear acceleration Z axis in G */
  az: number;
  /** Total acceleration magnitude in G (rest ~ 1.0G, free-fall < 0.35G) */
  rawMagG: number;
  /** Optional gyroscope angular rate X in rad/s */
  gx?: number;
  /** Optional gyroscope angular rate Y in rad/s */
  gy?: number;
  /** Optional gyroscope angular rate Z in rad/s */
  gz?: number;
  /** Vehicle / GNSS speed in km/h */
  speedKmh: number;
  lat: number;
  lng: number;
  accuracyM: number;
  /** Optional barometer reading in hPa */
  pressureHpa?: number;
  /** True if MEMS sensor saturated at hardware rail (±8G or ±16G) */
  railClipped?: boolean;
}

export type CrashDecision = 'IGNORE' | 'LAST_GASP_PREALERT' | 'CONFIRMED_CRASH';

export interface ScoreBreakdown {
  impactPts: number;
  decelPts: number;
  tumblePts: number;
  immobilePts: number;
  baroPts: number;
  dropPenalty: number;
}

export interface CrashEvaluation {
  decision: CrashDecision;
  score: number;
  reason: string;
  peakG: number;
  preImpactSpeedKmh: number;
  postImpactSpeedKmh: number;
  freeFallDetected: boolean;
  breakdown: ScoreBreakdown;
}

export type RideState = 'STANDBY' | 'ARMED' | 'CANDIDATE_WINDOW' | 'CRASH_ALERTING';

export interface RideStateSnapshot {
  state: RideState;
  manualOverride: boolean;
  armedSinceTs: number | null;
  highSpeedSinceTs: number | null;
  lowSpeedSinceTs: number | null;
  recommendedHz: number;
}

export interface CrashScenario {
  id: string;
  name: string;
  description: string;
  expectedDecision: CrashDecision;
  screenUnlockedAfterImpact: boolean;
  preWindow: SensorSample[];
  postWindow: SensorSample[];
}
