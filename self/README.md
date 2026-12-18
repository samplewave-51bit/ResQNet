# ResQNet Self — Automated Crash Detection & Server-Orchestrated Dispatch

The `self/` module extends ResQNet from bystander-reported accidents to **automated, rider-activated crash detection and dispatch**, engineered for Indian road conditions (potholes, speed-breakers, highway tunnels, and cheap Android MEMS sensors) and bridged directly into `road-safety-api` (`POST /api/v1/incidents`).

## Directory Structure

```text
self/
├── packages/crash-engine/    # Pure TypeScript 5-stage sensor fusion & state machine
├── self-api/                 # Fastify + PostGIS + BullMQ 45s countdown & telephony server (port 3001)
├── self-rider-app/           # React + Vite + Capacitor UI + Kotlin Android Foreground Service
├── docker-compose.self.yml   # Local compose overlay for running self-api alongside main stack
└── README.md
```

---

## 5-Stage Sensor Fusion Pipeline (`@resqnet/crash-engine`)

Single-threshold triggers (`gForce > 4G`) fail on Indian potholes and dropped phones. `evaluateImpactWindow()` combines:

1. **Auto-Arming (`RideStateMachine`)**: Stays in 1 Hz `STANDBY` until speed >= 20 km/h for 10 consecutive seconds (or manual ride start). Stepping up to 100 Hz only while riding eliminates standing/home phone-drop alerts.
2. **Free-Fall Drop Filter (`detectFreeFall`)**: Detects pre-impact weightlessness (`|a| < 0.35G` for 120–450ms), separating phone drops from collisions.
3. **Pothole & Walking Rejector (`potholeFilter.ts`)**: Opens a post-impact confirmation window and immediately aborts if speed resumes (`> 12 km/h`), walking gait cadence (`1.3–2.6 Hz` at `2–8.5 km/h`) appears, or the rider unlocks the screen.
4. **Weighted Confidence Score (0–100, dispatch threshold >= 65)**:
   - Impact Impulse (`0–35` pts): `>= 4.0G` (+20), `>= 7.0G` or hardware rail clip (+35)
   - Severe Deceleration (`0–30` pts): `v_pre >= 25 km/h` -> `< 5 km/h` (+30); drop `> 25 km/h` (+20)
   - Tumble / Orientation Lock (`0–20` pts): gyro `> 4.5 rad/s` or `>= 55°` orientation shift (+20)
   - Post-Impact Immobility (`0–15` pts): low acceleration variance (`stddev < 0.15G`) post-impact (+15)
   - Barometer Bonus (`0–15` pts): pressure spike `> 6 hPa` (cabin airbag deployment) (+15)
   - Standing Drop Penalty (`-40` pts): low pre-speed + free-fall signature
5. **Last-Gasp Packet (`LAST_GASP_PREALERT`)**: If `peakG >= 6.5G` (or rail-clipped) at `v_pre >= 25 km/h` without preceding free-fall, fires immediately at T+0.1s before device destruction.

---

## 45-Second Server-Owned Escalation & Dead-Man's Switch (`self-api`)

Timers **never** live exclusively on the rider's phone. Once a `LAST_GASP` or `CONFIRMED_IMPACT` packet reaches `self-api`:

| Time / Event | Path A (Phone Survives) | Path B (Phone Shatters at T+0.15s) | Path C (Instant-Death / Dead-Man's Switch) |
| :--- | :--- | :--- | :--- |
| **T + 0.1s** | BullMQ schedules T+15s IVR & T+45s auto-dispatch | `LAST_GASP` arrives; server owns the 45s clock | Active ride (`> 40 km/h`, `> 10%` battery) loses heartbeats outside `tunnel_deadzones` |
| **T + 15s** | Rider cancels via app slider (`POST /cancel`) OR IVR (`Digits=1` / `"OK"`) | IVR voice call returns `UNREACHABLE` -> marks `SIGNAL_LOST_POST_IMPACT` | IVR check-in call placed + Emergency Contacts texted with last GPS pin & 1-tap `confirm-dispatch` URL |
| **T + 45s** | Cancelled cleanly; zero ambulance false alarm | Auto-dispatches to `road-safety-api` (`POST /api/v1/incidents`) pre-loaded with Blood Group, Allergies, Vehicle Plate | Dispatches only if Emergency Contact confirms via 1-tap URL (`confirm-dispatch`) — prevents tunnel false dispatches |

### Offline SMS Fallback Beacon

When cellular data drops, `self-rider-app` formats a compact SMS payload:

```text
RESQNET1|<riderId>|<lat>,<lng>|<peakG>|<crashScore>|<speedKmh>
```

Inbound SMS webhooks hit `POST /api/v1/self/sms-fallback/inbound` and immediately dispatch an ambulance with `deviceStatus: OFFLINE_SMS_BEACON`.

---

## Android Permissions & Capacitor Native Bridge

The browser PWA mode includes live `DeviceMotionEvent`, `Geolocation`, `Screen Wake Lock`, and deterministic simulation replay. For locked-screen pocket detection on physical Android devices, pair Capacitor with `self-rider-app/android-bridge/CrashMonitorService.kt` and declare:

- `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_LOCATION`
- `HIGH_SAMPLING_RATE_SENSORS` (required for 100 Hz telemetry on Android 12–15)
- `ACCESS_FINE_LOCATION` and `ACCESS_BACKGROUND_LOCATION`
- `ACTIVITY_RECOGNITION`

---

## Running Locally Alongside `road-safety-api` & `road-safety-web`

### 1. Start Infrastructure (Postgres/PostGIS + Redis) & `road-safety-api`

From `road-safety-api/`:

```bash
docker compose up -d postgres postgres-test redis minio minio-init
npm run migrate && npm run seed
npm run dev   # Runs on http://localhost:3000
```

### 2. Build `@resqnet/crash-engine`

```bash
cd self/packages/crash-engine
npm install
npm run typecheck && npm run build && npm test
```

### 3. Migrate & Start `self-api` (Port 3001)

```bash
cd self/self-api
cp .env.example .env
npm install
npm run migrate
npm run dev   # Runs on http://localhost:3001
```

### 4. Start `self-rider-app` (Port 5174)

```bash
cd self/self-rider-app
npm install
npm run dev   # Runs on http://localhost:5174
```

### Running Tests

```bash
# 1. Pure sensor-fusion unit suite (10 cases across 7 scenarios + FSM)
cd self/packages/crash-engine && npm test

# 2. Full end-to-end Postgres/PostGIS + Redis + BullMQ integration suite (Paths A, A2, B, C + Tunnel + SMS)
cd self/self-api
DATABASE_URL=postgresql://roadsafety:roadsafety_test_password@localhost:5433/roadsafety_test \
REDIS_URL=redis://127.0.0.1:6379 \
npm run migrate && npm test
```
