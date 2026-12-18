import { describe, expect, it } from 'vitest';
import {
  CRASH_SCENARIOS,
  RideStateMachine,
  evaluateImpactWindow,
} from '../src/index.js';

describe('crash-engine 5-stage fusion pipeline', () => {
  it.each(CRASH_SCENARIOS)(
    'classifies scenario "$name" as $expectedDecision',
    (scenario) => {
      const result = evaluateImpactWindow(
        scenario.preWindow,
        scenario.postWindow,
        scenario.screenUnlockedAfterImpact
      );
      expect(result.decision).toBe(scenario.expectedDecision);
    }
  );

  it('auto-cancels when rider unlocks phone screen after a severe spike', () => {
    const crash = CRASH_SCENARIOS[0];
    const result = evaluateImpactWindow(crash.preWindow, crash.postWindow, true);
    expect(result.decision).toBe('IGNORE');
    expect(result.reason).toBe('SCREEN_UNLOCKED_BY_USER');
  });

  it('adds barometer bonus (+15) for car airbag pressure spike', () => {
    const crash = CRASH_SCENARIOS[0];
    const preWithBaro = crash.preWindow.map((s, idx) => ({
      ...s,
      pressureHpa: idx === crash.preWindow.length - 1 ? 1021 : 1012,
    }));
    const result = evaluateImpactWindow(preWithBaro, crash.postWindow, false);
    expect(result.decision).toBe('CONFIRMED_CRASH');
    expect(result.breakdown.baroPts).toBe(15);
  });

  it('arms RideStateMachine after >= 20 km/h for 10s and disarms after 3 min idle', () => {
    const fsm = new RideStateMachine();
    const t0 = 1_750_000_000_000;

    expect(fsm.getSnapshot().state).toBe('STANDBY');
    expect(fsm.getSnapshot().recommendedHz).toBe(1);

    // 5s at 25 km/h -> still STANDBY
    fsm.ingestSample({ ts: t0, speedKmh: 25 });
    expect(fsm.ingestSample({ ts: t0 + 5_000, speedKmh: 25 }).state).toBe('STANDBY');

    // 10s at 25 km/h -> ARMED at 100 Hz
    const armed = fsm.ingestSample({ ts: t0 + 10_500, speedKmh: 26 });
    expect(armed.state).toBe('ARMED');
    expect(armed.recommendedHz).toBe(100);

    // 3+ min stopped -> STANDBY
    fsm.ingestSample({ ts: t0 + 11_000, speedKmh: 0 });
    const disarmed = fsm.ingestSample({ ts: t0 + 195_000, speedKmh: 0 });
    expect(disarmed.state).toBe('STANDBY');
  });
});
