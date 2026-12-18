import {
  CRASH_SCENARIOS,
  RideStateMachine,
  evaluateImpactWindow,
  type CrashEvaluation,
  type CrashScenario,
  type RideStateSnapshot,
  type SensorSample,
} from '@resqnet/crash-engine';

export type TelemetrySourceMode = 'LIVE' | 'SIMULATION';

export interface DeviceContextSnapshot {
  batteryPct: number;
  charging: boolean;
  wakeLockActive: boolean;
  online: boolean;
  liveMotionPermitted: boolean;
}

export interface SensorAdapterCallbacks {
  onSample: (sample: SensorSample, rideState: RideStateSnapshot, context: DeviceContextSnapshot) => void;
  onCrashEvaluation: (evaluation: CrashEvaluation, trigger: 'LAST_GASP' | 'CONFIRMED_IMPACT') => void;
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

/**
 * Unified sensor adapter handling live browser/Capacitor sensors (DeviceMotion + Geolocation
 * + Screen Wake Lock) as well as deterministic scenario replay simulation.
 */
export class SensorAdapter {
  private readonly fsm = new RideStateMachine();
  private mode: TelemetrySourceMode = 'SIMULATION';
  private preBuffer: SensorSample[] = [];
  private postBuffer: SensorSample[] = [];
  private collectingPost = false;
  private postTimer: number | null = null;
  private geoWatchId: number | null = null;
  private motionHandler: ((ev: DeviceMotionEvent) => void) | null = null;
  private wakeLock: WakeLockSentinelLike | null = null;
  private simTimers: number[] = [];

  private latestGps = {
    lat: 12.9716,
    lng: 77.5946,
    speedKmh: 0,
    accuracyM: 8,
  };

  private deviceCtx: DeviceContextSnapshot = {
    batteryPct: 86,
    charging: false,
    wakeLockActive: false,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    liveMotionPermitted: false,
  };

  constructor(private readonly callbacks: SensorAdapterCallbacks) {
    if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
      const navWithBattery = navigator as Navigator & {
        getBattery?: () => Promise<BatteryManagerLike>;
      };
      navWithBattery.getBattery?.().then((bat) => {
        this.deviceCtx.batteryPct = Math.round(bat.level * 100);
        this.deviceCtx.charging = bat.charging;
      }).catch(() => undefined);
    }
  }

  getState(): RideStateSnapshot {
    return this.fsm.getSnapshot();
  }

  getContext(): DeviceContextSnapshot {
    return { ...this.deviceCtx };
  }

  async requestWakeLock(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      return false;
    }
    try {
      const navWake = navigator as Navigator & {
        wakeLock: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      this.wakeLock = await navWake.wakeLock.request('screen');
      this.deviceCtx.wakeLockActive = true;
      return true;
    } catch {
      this.deviceCtx.wakeLockActive = false;
      return false;
    }
  }

  async requestMotionPermission(): Promise<boolean> {
    const devMotion = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof devMotion?.requestPermission === 'function') {
      const res = await devMotion.requestPermission();
      this.deviceCtx.liveMotionPermitted = res === 'granted';
      return this.deviceCtx.liveMotionPermitted;
    }
    this.deviceCtx.liveMotionPermitted = true;
    return true;
  }

  startManualRide(): RideStateSnapshot {
    return this.fsm.startRideManual(Date.now());
  }

  stopManualRide(): RideStateSnapshot {
    return this.fsm.stopRideManual();
  }

  async startLiveMode(): Promise<void> {
    this.stop();
    this.mode = 'LIVE';
    await this.requestWakeLock();
    await this.requestMotionPermission();

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      this.geoWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          this.latestGps = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            speedKmh: Math.max(0, (pos.coords.speed ?? 0) * 3.6),
            accuracyM: pos.coords.accuracy || 10,
          };
        },
        () => undefined,
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 5000 }
      );
    }

    this.motionHandler = (ev: DeviceMotionEvent) => {
      const acc = ev.acceleration ?? ev.accelerationIncludingGravity;
      const ax = (acc?.x ?? 0) / 9.80665;
      const ay = (acc?.y ?? 0) / 9.80665;
      const az = (acc?.z ?? 9.80665) / 9.80665;
      const rawMagG = Math.sqrt(ax * ax + ay * ay + az * az);

      const sample: SensorSample = {
        ts: Date.now(),
        ax,
        ay,
        az,
        rawMagG,
        gx: ((ev.rotationRate?.alpha ?? 0) * Math.PI) / 180,
        gy: ((ev.rotationRate?.beta ?? 0) * Math.PI) / 180,
        gz: ((ev.rotationRate?.gamma ?? 0) * Math.PI) / 180,
        speedKmh: this.latestGps.speedKmh,
        lat: this.latestGps.lat,
        lng: this.latestGps.lng,
        accuracyM: this.latestGps.accuracyM,
      };
      this.ingestSample(sample);
    };

    window.addEventListener('devicemotion', this.motionHandler);
  }

  replayScenario(scenarioId: string, speedMultiplier = 1): CrashScenario | null {
    const scenario = CRASH_SCENARIOS.find((s) => s.id === scenarioId);
    if (!scenario) return null;

    this.stop();
    this.mode = 'SIMULATION';
    this.fsm.startRideManual(Date.now());

    const combined = [...scenario.preWindow, ...scenario.postWindow];
    const stepDelayMs = Math.max(25, Math.round(90 / speedMultiplier));

    combined.forEach((sample, idx) => {
      const timerId = window.setTimeout(() => {
        const snap = this.fsm.ingestSample(sample);
        this.callbacks.onSample(sample, snap, this.getContext());

        // Evaluate T+0.1s Last-Gasp right at the boundary of preWindow
        if (idx === scenario.preWindow.length - 1) {
          const lastGasp = evaluateImpactWindow(scenario.preWindow, [], false);
          if (lastGasp.decision === 'LAST_GASP_PREALERT') {
            this.callbacks.onCrashEvaluation(lastGasp, 'LAST_GASP');
          }
        }

        // Full fusion check at end of postWindow
        if (idx === combined.length - 1 && scenario.postWindow.length > 0) {
          const fullEval = evaluateImpactWindow(
            scenario.preWindow,
            scenario.postWindow,
            scenario.screenUnlockedAfterImpact
          );
          if (fullEval.decision === 'CONFIRMED_CRASH') {
            this.fsm.enterAlerting();
            this.callbacks.onCrashEvaluation(fullEval, 'CONFIRMED_IMPACT');
          } else {
            this.callbacks.onCrashEvaluation(fullEval, 'CONFIRMED_IMPACT');
          }
        }
      }, idx * stepDelayMs);

      this.simTimers.push(timerId);
    });

    return scenario;
  }

  private ingestSample(sample: SensorSample): void {
    const snap = this.fsm.ingestSample(sample);
    this.callbacks.onSample(sample, snap, this.getContext());

    if (this.collectingPost) {
      this.postBuffer.push(sample);
      return;
    }

    this.preBuffer.push(sample);
    if (this.preBuffer.length > 150) {
      this.preBuffer.shift();
    }

    if (snap.state === 'ARMED' && sample.rawMagG >= 4.0) {
      this.fsm.enterCandidateWindow();
      const immediate = evaluateImpactWindow(this.preBuffer, [], false);
      if (immediate.decision === 'LAST_GASP_PREALERT') {
        this.callbacks.onCrashEvaluation(immediate, 'LAST_GASP');
      }
      this.collectingPost = true;
      this.postBuffer = [];
      this.postTimer = window.setTimeout(() => {
        const finalEval = evaluateImpactWindow(this.preBuffer, this.postBuffer, false);
        this.collectingPost = false;
        if (finalEval.decision === 'CONFIRMED_CRASH') {
          this.fsm.enterAlerting();
        } else {
          this.fsm.cancelToArmedOrStandby(Date.now());
        }
        this.callbacks.onCrashEvaluation(finalEval, 'CONFIRMED_IMPACT');
      }, 6000);
    }
  }

  stop(): void {
    for (const id of this.simTimers) {
      clearTimeout(id);
    }
    this.simTimers = [];
    if (this.postTimer !== null) {
      clearTimeout(this.postTimer);
      this.postTimer = null;
    }
    if (this.geoWatchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.geoWatchId);
      this.geoWatchId = null;
    }
    if (this.motionHandler) {
      window.removeEventListener('devicemotion', this.motionHandler);
      this.motionHandler = null;
    }
    if (this.wakeLock && !this.wakeLock.released) {
      void this.wakeLock.release().catch(() => undefined);
      this.wakeLock = null;
      this.deviceCtx.wakeLockActive = false;
    }
  }

  getMode(): TelemetrySourceMode {
    return this.mode;
  }
}
