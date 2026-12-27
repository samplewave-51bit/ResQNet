# ResQNet — Emergency Road Safety Dispatch Platform

> **"Emergency Care that Saves Crash Victims"** — A full-stack emergency response platform designed to minimize the time between a road accident occurring and an ambulance or trained emergency responder reaching the scene.

---

## Project Structure

| Directory | Role | Tech Stack |
| :--- | :--- | :--- |
| [`road-safety-dispatch-core/`](./road-safety-dispatch-core) | Shared Zod REST/WebSocket contracts, H3 resolution-8 grid readiness, expanding-ring responder allocation & state machines (`@samplewave-51bit/dispatch-core@0.1.2`) | TypeScript, Zod, `h3-js`, Vitest |
| [`road-safety-api/`](./road-safety-api) | Modular Fastify backend API, atomic `SELECT ... FOR UPDATE` dispatch, WebSocket gateway, private S3/MinIO media pipeline, BullMQ escalations & stale-heartbeat worker | Node.js 20+, Fastify 5, TypeScript, PostgreSQL/PostGIS, Redis, MinIO/S3 |
| [`road-safety-web/`](./road-safety-web) | Responsive PWA for Bystander 1-tap SOS, Responder live navigation console, and Operations H3 Grid Dashboard | React 19, TypeScript, Vite, Tailwind CSS, Leaflet, OSRM |
| [`road-safety-optimization/`](./road-safety-optimization) | ML ETA prediction, crash severity triage, and MILP proactive ambulance repositioning benchmarks | Python, scikit-learn, SciPy (`milp`), pytest |

Module guides:
- [`road-safety-dispatch-core/README.md`](./road-safety-dispatch-core/README.md)
- [`road-safety-api/README.md`](./road-safety-api/README.md)
- [`road-safety-web/README.md`](./road-safety-web/README.md)
- [`road-safety-optimization/README.md`](./road-safety-optimization/README.md)

---

## Key Capabilities

- **Zero-Login Sub-2-Second SOS (`POST /api/v1/incidents`):** Bystanders trigger an emergency alert immediately using browser GPS (with Wi-Fi/network fallback and manual map-pin adjustment) without creating an account. An incident-scoped `bystanderToken` enables live tracking, non-blocking async media/detail updates (`PATCH /api/v1/incidents/:id`), and safe SOS cancellation (`POST /api/v1/incidents/:id/status`).
- **Expanding H3 Ring Dispatch (`Wave 0 → Wave 1 → Wave 2`):** Uses Uber H3 resolution-8 hexagonal cells to alert nearby verified ambulances and trained professionals across grid boundaries, with grid-depletion-aware scoring (`>= 2` `AVAILABLE` ambulances per hotspot).
- **Double-Lock Atomic Acceptance (`POST /api/v1/incidents/:id/accept`):** Combines PostgreSQL row locking (`SELECT ... FOR UPDATE`) with a partial unique index (`uniq_active_primary_ambulance`) so concurrent ambulance claims result in exactly `1 × 200 OK` and `N × 409 CONFLICT_ALREADY_CLAIMED`.
- **Live Road-Following Tracking & Auto-Arrival:** Displays OSRM driving routes on the live map, streams real-time responder GPS updates over WebSockets, syncs incident version & victim hazard details automatically, and transitions to `ARRIVED_ON_SCENE` upon reaching the incident pin.
- **Zero-Leak Privacy & Private Media:** Masks exact coordinates (`getApproximateLocation`) and bystander contact details from broadcast alerts; reveals them only to the creator, admin, or actively assigned responder(s) via `canViewSensitiveIncidentDetails()`, with short-lived pre-signed S3/MinIO URLs.

---

## Prerequisites

- **Node.js `>= 20.0.0`** and **npm**
- **Docker Desktop** *(for PostgreSQL + PostGIS, Redis, and MinIO in full-stack mode)*
- **Python 3.10+** *(optional — only if running the `road-safety-optimization` ML/MILP benchmarks)*

> **Quick Preview Option:** If you want to evaluate the UI immediately without running Docker or the backend, `road-safety-web` includes a full in-browser MSW mock mode (`VITE_USE_MOCK_API=true` in `road-safety-web/.env`).

---

## Quick Start (Full Stack — Recommended)

### 1. Build `road-safety-dispatch-core`
```bash
cd road-safety-dispatch-core
npm install
npm run build
```

### 2. Start Infrastructure (`PostGIS`, `MinIO`, `Redis`)
```bash
cd ../road-safety-api
cp .env.example .env
docker compose up -d
```
*(Wait a few seconds for `roadsafety-postgres` to report `healthy`.)*

### 3. Install API Dependencies, Migrate & Seed Database
```bash
npm install
npm run migrate
npm run seed
```

### 4. Start the Backend API (`http://localhost:3000`)
```bash
npm run dev
```
Verify readiness at `http://localhost:3000/ready` (returns `200` with `database`, `redis`, and `storage` all `"connected"`).

### 5. Configure & Start the Frontend (`http://localhost:5173`)
Open a **second terminal**:
```bash
cd road-safety-web
cp .env.example .env
```
In `road-safety-web/.env`, set `VITE_USE_MOCK_API=false` to connect to the live backend (or leave `true` for standalone mock mode), then run:
```bash
npm install
npm run dev
```

---

## Walkthrough (End-to-End Flow)

1. **Activate a Responder:**
   - Open `http://localhost:5173/responder` and sign in as **`amb1@roadsafety.local`** / **`Responder@123!`** (or click **Demo Ambulance 01 (Seeded)**).
   - Switch status to **`AVAILABLE`** (keep the tab open so the 12s heartbeat stays active).
2. **Trigger a Bystander SOS (Zero Login):**
   - In a second browser tab, open `http://localhost:5173/`.
   - Adjust the map pin or use **Auto-Detect GPS**, then click **Trigger SOS**.
   - Optionally add victim/hazard details (trapped victims, unconscious, fire/fuel leak, notes) or upload media — these sync to the responder without blocking dispatch.
3. **Accept & Live Route Tracking:**
   - Switch back to `/responder` — an urgent alert modal appears. Click **Accept**.
   - Click **Mark EN ROUTE** and watch the ambulance follow the road route on both the Responder and Bystander maps.
   - Upon reaching the pin, it automatically marks **ARRIVED_ON_SCENE**; you can then progress through **TRANSPORTING** → **RESOLVED**.
4. **Operations & Grid Readiness Dashboard:**
   - Open `http://localhost:5173/ops` and sign in as **`admin@roadsafety.local`** / **`Admin@RoadSafety123!`**.
   - Inspect live H3 resolution-8 grid readiness (`< 2` `AVAILABLE` ambulance alerts), responder verification controls, and the ML/MILP Model Optimization tab.

---

## Service Addresses & Credentials

### Local Service & App URLs
| Surface / Endpoint | URL | Purpose |
| :--- | :--- | :--- |
| Web App — Bystander SOS | `http://localhost:5173/` | 1-tap SOS, live tracking, async media & details |
| Web App — Responder Console | `http://localhost:5173/responder` | Responder sign-in, alerts, status & route tracking |
| Web App — Ops & Grid Dashboard | `http://localhost:5173/ops` | Admin sign-in, H3 grid readiness & ML insights |
| Web App — Design System | `http://localhost:5173/design-system` | UI component kit preview |
| Backend API Base | `http://localhost:3000/api/v1` | Fastify REST API |
| Backend WebSocket | `ws://localhost:3000/ws` | Real-time alerts, location & grid events |
| API Swagger Docs | `http://localhost:3000/docs` | Interactive OpenAPI documentation |
| API Readiness / Health | `http://localhost:3000/ready` | Checks Postgres, Redis, and MinIO connectivity |
| API Metrics | `http://localhost:3000/metrics` | Prometheus metrics endpoint |

### Live API Seeded Accounts (`road-safety-api/scripts/seed.ts`)
| Role | Name | Email | Phone | Password |
| :--- | :--- | :--- | :--- | :--- |
| `ADMIN` | Operations Admin | `admin@roadsafety.local` | `+919900000001` | `Admin@RoadSafety123!` |
| `AMBULANCE` | Demo Ambulance 01 | `amb1@roadsafety.local` | `+919900000002` | `Responder@123!` |
| `PROFESSIONAL` | Demo First Responder 01 | `pro1@roadsafety.local` | `+919900000003` | `Responder@123!` |

### Frontend Mock Mode Accounts (`VITE_USE_MOCK_API=true`)
| Role | Label | Phone | Password |
| :--- | :--- | :--- | :--- |
| `ADMIN` | Operations Admin | `+919900000001` | `Admin@RoadSafety123!` |
| `ADMIN` | Ops Commander (Bengaluru) | `+919800009999` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1081 (Silk Board) | `+919800001081` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1082 (Silk Board) | `+919800001082` | `demo-password` |
| `PROFESSIONAL` | Dr. Meera Nair (Trauma Pro) | `+919800003301` | `demo-password` |

*(Additional mock ambulances `+919800001083` through `+919800001090` also use `demo-password`.)*

### Local Docker Infrastructure (`road-safety-api/docker-compose.yml`)
| Service | Address | Username / Access Key | Password / Secret Key | Database / Bucket |
| :--- | :--- | :--- | :--- | :--- |
| PostgreSQL + PostGIS (dev) | `postgresql://localhost:5432/roadsafety` | `roadsafety` | `roadsafety_dev_password` | `roadsafety` |
| PostgreSQL + PostGIS (test) | `postgresql://localhost:5433/roadsafety_test` | `roadsafety` | `roadsafety_test_password` | `roadsafety_test` |
| MinIO S3 API | `http://localhost:9000` | `minioadmin` | `minioadmin_dev_password` | `incident-media` |
| MinIO Web Console | `http://localhost:9001` | `minioadmin` | `minioadmin_dev_password` | — |
| Redis | `redis://localhost:6379` | *(none)* | *(none)* | — |

---

## Verification & Test Suites

```bash
# 1. Shared Domain & Contracts (24 unit tests)
cd road-safety-dispatch-core
npm run typecheck && npm test && npm run build

# 2. Backend API Integration, Concurrency & RBAC (20 tests — requires Docker test DB on 5433)
cd ../road-safety-api
npm run typecheck && npm test && npm run build

# 3. Frontend Component & Flow Tests (7 tests)
cd ../road-safety-web
npm run typecheck && npm test && npm run build
```

For Python ML/MILP optimization benchmarks (`road-safety-optimization/`), see [`road-safety-optimization/README.md`](./road-safety-optimization/README.md).
