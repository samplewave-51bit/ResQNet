# ResQNet — Emergency Care that Saves Crash Victims

ResQNet is a real-time emergency road-accident response platform that connects **bystanders (common citizens)**, **verified ambulances**, **nearby medical practitioners**, and **operations control** using H3 hexagonal grid readiness and expanding-ring dispatch.

---

## Architecture

ResQNet is organized into three modules inside this repository:

```text
ResQNet/
├── road-safety-dispatch-core/   # Shared Zod contracts, WS schemas, H3 grid math, allocation engine, state machines
├── road-safety-api/             # Fastify + TypeScript REST & WebSocket server (PostgreSQL/PostGIS or In-Memory)
└── road-safety-web/             # React 19 + TypeScript + Vite + Tailwind + Leaflet PWA
```

### How It Works
1. **Landing & Auth (`/`, `/login`, `/register`, `/onboarding`):**
   - Opens to a light-mode landing page with live readiness stats.
   - Supports **Google Account Sign-In** (followed by role onboarding: Common Citizen, Ambulance, or Medical Practitioner) as well as standard username/password login & registration.
   - Enforces strong passwords (8+ chars, letters, numbers, special character), unique username/phone/email checks, and strict **RBAC URL route guards** so users cannot navigate by URL to unauthorized portals.
2. **Common Citizen (`/citizen`):**
   - Captures contact phone, live GPS location (with interactive map-pin fallback), and instant 1-tap SOS (`< 2s`).
   - Supports live camera photo capture, device file upload, and Google Drive link attachment without blocking dispatch, plus live responder tracking.
3. **Ambulance Console (`/ambulance`):**
   - Separate tabs for **Live Alerts & Dispatch**, **Availability & Status**, and **Assignment History**.
   - Shows real-time alerts with distance, estimated travel time, and approximate zone.
   - Atomic claim (`POST /api/v1/incidents/:id/accept`) guarantees only **one** ambulance claims an incident (`200 OK`); competing ambulances receive `409 Conflict` and a live `incident.claimed` notification.
   - Automatically transitions operational status (`DISPATCHED` -> `EN_ROUTE_TO_SCENE` -> `ON_SCENE` -> `TRANSPORTING` -> `RETURNING`) and records assignment history.
4. **Medical Practitioner Continuum (`/practitioner`):**
   - Separate tabs for **Nearby Cases**, **Active Response**, and **Role & License Verification** (`Primary Doctor`, `Physician`, `Nurse`, `Surgeon`).
   - Supports license upload and mismatch rejection alerts prompting role/license updates.
   - Receives immediate nearby accident alerts with **Accept & Respond** or **Ignore**, unlocking full bystander info and uploaded media upon acceptance.
5. **Operations Control (`/ops`):**
   - Monitors H3 resolution-8 hexagonal zones (seeded with Bengaluru corridors, designed for pan-India scale) to enforce at least **2 `AVAILABLE` ambulances per grid**, with live `grid.understaffed` alerts.

---

## Prerequisites

- **Node.js** `>= 20.0.0` (tested on Node 20, 22, and 24)
- **npm** `>= 10`
- *(Optional)* **Docker & Docker Compose** if you want PostgreSQL + PostGIS + MinIO + Redis instead of the built-in in-memory store.

---

## Quick Start (Local Device — No Docker Required)

`road-safety-api` includes a built-in transactional in-memory store and local signed media endpoints when `DATABASE_URL` and `S3_ENDPOINT` are unset, so you can run the full stack immediately.

### 1. Install Dependencies & Build Shared Core
```bash
cd road-safety-dispatch-core
npm install
npm run build
cd ..
```

### 2. Start the Backend (`http://localhost:4000`)
```bash
cd road-safety-api
npm install
npm run dev
```

### 3. Start the Frontend (`http://localhost:5173`)
Open a second terminal:
```bash
cd road-safety-web
npm install
npm run dev
```

Open **`http://localhost:5173/`** in your browser. Vite automatically proxies `/api` and `/ws` to `http://127.0.0.1:4000`.

---

## Optional: Production Mode with Docker (PostgreSQL + PostGIS + MinIO)

```bash
cd road-safety-api
cp .env.example .env
# Uncomment DATABASE_URL and S3_* variables in .env
docker compose up -d
npm run seed
npm run dev
```

---

## Commands Reference

### `road-safety-dispatch-core`
| Command | Description |
| :--- | :--- |
| `npm run typecheck` | Type-check shared contracts & domain logic |
| `npm test` | Run Vitest unit & pan-India scale tests |
| `npm run build` | Compile TypeScript to `dist/` |

### `road-safety-api`
| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Fastify API + WebSocket server with watch mode (`:4000`) |
| `npm run typecheck` | Type-check backend source |
| `npm test` | Run integration, RBAC, and concurrency race tests |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run compiled production server |
| `npm run seed` | Seed Bengaluru grids & demo users into PostgreSQL |

### `road-safety-web`
| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite dev server (`:5173`) |
| `npm run typecheck` | Type-check React frontend |
| `npm test` | Run Vitest + React Testing Library UI & RBAC tests |
| `npm run build` | Type-check and build production bundle to `dist/` |
| `npm run preview` | Preview production build locally |

---

## Pre-Defined Test Credentials

All accounts below are pre-seeded in the backend for immediate testing on `/login`:

| Role | Username | Password | Workspace Route | Seeded Location |
| :--- | :--- | :--- | :--- | :--- |
| **Common Citizen** | `citizen` | `Citizen@2026!` | `/citizen` | — |
| **Ambulance 1** | `ambulance1` | `Amb1@Rescue26` | `/ambulance` | Silk Board Junction, Bengaluru (`12.9176, 77.6238`) |
| **Ambulance 2** | `ambulance2` | `Amb2@Rescue26` | `/ambulance` | Silk Board Junction, Bengaluru |
| **Ambulance 3** | `ambulance3` | `Amb3@Rescue26` | `/ambulance` | Hebbal Flyover, Bengaluru (`13.0358, 77.5970`) |
| **Medical Practitioner (Surgeon)** | `doctor` | `Doctor@Care26!` | `/practitioner` | Marathahalli Bridge, Bengaluru (`12.9591, 77.6974`) |
| **Ops Control (Admin)** | `admin` | `OpsAdmin#2026!` | `/ops` | — |

### Multi-Tab Live Testing Guide
Because sessions are isolated per browser tab (`sessionStorage`), you can test live real-time dispatch across 3 tabs simultaneously:
1. **Tab 1:** Sign in as `citizen` -> `/citizen`.
2. **Tab 2:** Sign in as `ambulance1` -> `/ambulance` (and optionally **Tab 4** as `ambulance2` to test `409 Conflict` / `incident.claimed`).
3. **Tab 3:** Sign in as `doctor` -> `/practitioner`.
4. Trigger **SEND EMERGENCY SOS NOW** in Tab 1 -> Tabs 2 and 3 immediately receive the live alert with distance, ETA, and severity; accepting in Tab 2 updates Tab 1 live and notifies Tab 4 if open.
5. *(To test Medical Practitioner license rejection: go to `/practitioner` -> **Role & License Verification** and submit License ID `INVALID-123`.)*

---

## Core API & WebSocket Endpoints

- **Auth:** `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/google`, `POST /api/v1/auth/onboarding`, `POST /api/v1/auth/refresh`
- **Incidents:** `POST /api/v1/incidents`, `PATCH /api/v1/incidents/:id`, `GET /api/v1/incidents/:id`, `POST /api/v1/incidents/:id/accept`, `POST /api/v1/incidents/:id/status`
- **Media:** `POST /api/v1/incidents/:id/media/presign`, `POST /api/v1/incidents/:id/media/confirm`
- **Responders & Practitioners:** `GET /api/v1/responders/me`, `GET /api/v1/responders/me/alerts`, `GET /api/v1/responders/me/history`, `PUT /api/v1/responders/me/location`, `PUT /api/v1/responders/me/status`, `PUT /api/v1/responders/me/license`
- **Grids & Public Stats:** `GET /api/v1/grids/coverage`, `GET /api/v1/public/stats`
- **WebSocket (`/ws`):** `subscribe.incident`, `subscribe.responder`, `subscribe.ops`, `responder.heartbeat` -> broadcasts `incident.alert`, `incident.claimed`, `incident.updated`, `responder.location`, `grid.understaffed`

---

## Sustainability & Revenue Model (Free for Citizens)

ResQNet never charges crash victims, bystanders, or volunteer first-aiders:
1. **B2G Corridor SaaS:** Per-corridor / district subscription for NHAI, State `108` EMS, and Smart City Traffic Control to monitor H3 min-2 ambulance readiness and blackspot SLAs.
2. **Private Trauma Hospital Triage:** Monthly SaaS for pre-arrival ER intelligence (incoming ETA, severity, hazard chips, and scene media).
3. **Motor Insurance & Fleet CSR:** Insurers and logistics fleets sponsor high-risk highway grids and integrate SOS dispatch APIs.
