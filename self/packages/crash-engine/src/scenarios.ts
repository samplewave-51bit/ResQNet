import type { CrashScenario, SensorSample } from './types.js';

const BASE_LAT = 12.9716;
const BASE_LNG = 77.5946;
const START_TS = 1_750_000_000_000;

function makeSample(
  offsetMs: number,
  overrides: Partial<SensorSample> = {}
): SensorSample {
  return {
    ts: START_TS + offsetMs,
    ax: 0.05,
    ay: 0.05,
    az: 1.0,
    rawMagG: 1.0,
    gx: 0.05,
    gy: 0.04,
    gz: 0.02,
    speedKmh: 0,
    lat: BASE_LAT,
    lng: BASE_LNG,
    accuracyM: 6,
    ...overrides,
  };
}

function buildWindow(
  startMs: number,
  count: number,
  stepMs: number,
  builder: (idx: number, offsetMs: number) => Partial<SensorSample>
): SensorSample[] {
  const out: SensorSample[] = [];
  for (let i = 0; i < count; i++) {
    const offsetMs = startMs + i * stepMs;
    out.push(makeSample(offsetMs, builder(i, offsetMs)));
  }
  return out;
}

export const CRASH_SCENARIOS: CrashScenario[] = [
  {
    id: 'real_two_wheeler_crash_60',
    name: 'Real Two-Wheeler Crash (60 km/h -> 0 km/h)',
    description: '9.5G frontal divider impact, 7.2 rad/s bike lay-down tumble, sustained immobility.',
    expectedDecision: 'CONFIRMED_CRASH',
    screenUnlockedAfterImpact: false,
    preWindow: buildWindow(0, 25, 200, (i) => {
      if (i === 24) {
        return { ax: 8.8, ay: 3.1, az: 1.8, rawMagG: 9.5, gx: 6.4, gy: 3.3, speedKmh: 58 };
      }
      return { ax: 0.1, ay: 0.05, az: 1.0, rawMagG: 1.02, speedKmh: 60 };
    }),
    postWindow: buildWindow(5000, 30, 200, (i) => {
      if (i < 2) {
        return { ax: 2.1, ay: 1.4, az: 0.4, rawMagG: 2.5, gx: 5.1, gy: 2.2, speedKmh: 8 };
      }
      // Bike and rider lying horizontal, zero movement
      return { ax: 0.98, ay: 0.02, az: 0.04, rawMagG: 1.0, gx: 0.01, gy: 0.01, speedKmh: 0 };
    }),
  },
  {
    id: 'phone_shatter_last_gasp_16g',
    name: 'Severe Impact + Rail Clip (Last-Gasp T+0.1s)',
    description: '16G saturated impact at 75 km/h right before device destruction (empty postWindow).',
    expectedDecision: 'LAST_GASP_PREALERT',
    screenUnlockedAfterImpact: false,
    preWindow: buildWindow(0, 20, 200, (i) => {
      if (i === 19) {
        return {
          ax: 14.5,
          ay: 6.2,
          az: 3.1,
          rawMagG: 16.0,
          railClipped: true,
          gx: 8.2,
          speedKmh: 75,
        };
      }
      return { speedKmh: 75, rawMagG: 1.05 };
    }),
    postWindow: [],
  },
  {
    id: 'bengaluru_pothole_50',
    name: 'Deep Bengaluru Pothole at 50 km/h',
    description: 'Sharp 5.5G Z-axis jolt (<80ms) while rider keeps moving at 48 km/h.',
    expectedDecision: 'IGNORE',
    screenUnlockedAfterImpact: false,
    preWindow: buildWindow(0, 20, 200, (i) => {
      if (i === 19) {
        return { ax: 0.4, ay: 0.3, az: 5.4, rawMagG: 5.5, speedKmh: 50 };
      }
      return { speedKmh: 50, rawMagG: 1.08 };
    }),
    postWindow: buildWindow(4000, 25, 200, () => ({
      ax: 0.12,
      ay: 0.08,
      az: 1.05,
      rawMagG: 1.06,
      speedKmh: 47,
    })),
  },
  {
    id: 'phone_drop_standing',
    name: 'Phone Dropped on Tiles While Standing',
    description: '0.15G free-fall for 300ms followed by 11G tile spike at 0 km/h.',
    expectedDecision: 'IGNORE',
    screenUnlockedAfterImpact: false,
    preWindow: buildWindow(0, 20, 100, (i) => {
      if (i >= 15 && i <= 18) {
        return { ax: 0.05, ay: 0.05, az: 0.1, rawMagG: 0.15, speedKmh: 0 };
      }
      if (i === 19) {
        return { ax: 4.0, ay: 3.5, az: 9.6, rawMagG: 11.0, gx: 5.5, speedKmh: 0 };
      }
      return { speedKmh: 0, rawMagG: 1.0 };
    }),
    postWindow: buildWindow(2000, 25, 200, () => ({
      ax: 0.02,
      ay: 0.01,
      az: 1.0,
      rawMagG: 1.0,
      speedKmh: 0,
    })),
  },
  {
    id: 'phone_drop_handlebar_mount_45',
    name: 'Phone Slips Off Handlebar Mount at 45 km/h',
    description: 'Free-fall + impact spike while rider pulls over or vehicle continues moving.',
    expectedDecision: 'IGNORE',
    screenUnlockedAfterImpact: false,
    preWindow: buildWindow(0, 20, 100, (i) => {
      if (i >= 15 && i <= 18) {
        return { rawMagG: 0.18, speedKmh: 45 };
      }
      if (i === 19) {
        return { ax: 3.5, ay: 2.2, az: 7.4, rawMagG: 8.5, gx: 6.0, speedKmh: 44 };
      }
      return { speedKmh: 45, rawMagG: 1.04 };
    }),
    postWindow: buildWindow(2000, 25, 200, () => ({
      speedKmh: 28,
      rawMagG: 1.01,
    })),
  },
  {
    id: 'hard_braking_traffic',
    name: 'Hard Emergency Braking in Traffic (50 -> 0 km/h)',
    description: 'Aggressive 1.8G deceleration with zero collision spike and zero tumble.',
    expectedDecision: 'IGNORE',
    screenUnlockedAfterImpact: false,
    preWindow: buildWindow(0, 20, 200, (i) => {
      const speedKmh = i < 12 ? 50 : Math.max(5, 50 - (i - 12) * 6);
      return { ax: -0.9, ay: 0.1, az: 1.0, rawMagG: 1.8, speedKmh };
    }),
    postWindow: buildWindow(4000, 25, 200, () => ({
      ax: 0.02,
      ay: 0.02,
      az: 1.0,
      rawMagG: 1.0,
      speedKmh: 0,
    })),
  },
  {
    id: 'walking_with_phone',
    name: 'Brisk Walking / Jogging With Phone in Pocket',
    description: 'Periodic 1.8 Hz footstep cadence around 5 km/h with one pocket bump.',
    expectedDecision: 'IGNORE',
    screenUnlockedAfterImpact: false,
    preWindow: buildWindow(0, 20, 200, (i) => ({
      rawMagG: i === 19 ? 4.2 : i % 2 === 0 ? 1.8 : 0.9,
      ax: i === 19 ? 3.8 : 0.4,
      speedKmh: 5,
    })),
    postWindow: buildWindow(4000, 25, 200, (i) => ({
      // 1.7-2.0 Hz rhythmic steps every ~500ms (2-3 samples at 200ms)
      rawMagG: i % 3 === 1 ? 1.75 : 0.92,
      speedKmh: 5,
    })),
  },
];
