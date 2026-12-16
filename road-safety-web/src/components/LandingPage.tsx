import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  Activity,
  Ambulance,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Layers,
  Lock,
  MapPin,
  Radio,
  ShieldCheck,
  Siren,
  Stethoscope,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { getHomePathForRole, useAuth } from '../lib/auth-context';

const SIMULATION_STEPS = [
  {
    step: 1,
    badge: '0.4s • Citizen SOS',
    title: 'Crash Reported at Silk Board (ORR)',
    detail: 'GPS locked (±10m), H3 Cell 8861892513fffff resolved. Zero login wall.',
    eta: 'Dispatching...',
  },
  {
    step: 2,
    badge: '1.1s • Expanding Ring',
    title: 'Wave 0 Alert Broadcast',
    detail: '2 nearest AVAILABLE ambulances + 1 trauma surgeon alerted via WebSocket.',
    eta: 'Awaiting Claim',
  },
  {
    step: 3,
    badge: '3.8s • Atomic Lock',
    title: 'KA-01-EM-1081 Claimed Dispatch',
    detail: 'Concurrent unit receives 409 Conflict; exact GPS & media unlocked.',
    eta: 'ETA 4 min (1.8 km)',
  },
  {
    step: 4,
    badge: '5.2s • Continuum Care',
    title: 'Dr. Ananya Rao Joined Response',
    detail: 'First-aid practitioner en route alongside primary ambulance.',
    eta: 'Live Tracking Active',
  },
] as const;

const WORKFLOW_STEPS = [
  {
    num: '01',
    title: 'Zero-Install Browser SOS',
    desc: 'Bystander taps SOS in any mobile/desktop browser. Exact GPS + contact share in < 2s; camera photos/videos upload asynchronously.',
    icon: MapPin,
    accent: 'text-rose-600 bg-rose-50 dark:text-rose-400 dark:bg-rose-950/60',
  },
  {
    num: '02',
    title: 'H3 Expanding-Ring Alert',
    desc: 'Wave 0 alerts verified units in the crash hexagon + 6 neighbors simultaneously, escalating to Wave 1/2 after 15s if unclaimed.',
    icon: Layers,
    accent: 'text-amber-600 bg-amber-50 dark:text-amber-400 dark:bg-amber-950/60',
  },
  {
    num: '03',
    title: 'Atomic Ambulance + Doctor Lock',
    desc: 'First ambulance claims atomically (others get 409). Nearby verified doctors/nurses accept in parallel for immediate first aid.',
    icon: Lock,
    accent: 'text-sky-600 bg-sky-50 dark:text-sky-400 dark:bg-sky-950/60',
  },
  {
    num: '04',
    title: 'Live Tracking & Handover',
    desc: 'Bystander tracks incoming units live on map; responders receive turn-by-turn directions, hazard chips, and scene media.',
    icon: Activity,
    accent: 'text-emerald-600 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-950/60',
  },
] as const;

export function LandingPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<{
    monitoredGrids: number;
    availableResponders: number;
    totalResponders: number;
  } | null>(null);
  const [simIndex, setSimIndex] = useState(0);

  useEffect(() => {
    void api
      .getPublicStats()
      .then(setStats)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setSimIndex((prev) => (prev + 1) % SIMULATION_STEPS.length);
    }, 3200);
    return () => clearInterval(timer);
  }, []);

  if (user) {
    return <Navigate to={getHomePathForRole(user)} replace />;
  }

  const activeSim = SIMULATION_STEPS[simIndex]!;

  return (
    <div className="space-y-16 py-6">
      {/* Hero + Interactive Live Dispatch Simulator */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-white via-slate-50 to-sky-50/60 p-7 sm:p-12 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1 text-xs font-semibold text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
              <span className="h-2 w-2 rounded-full bg-rose-500 animate-ping" />
              Real-Time Emergency Dispatch &amp; Community First-Aid Platform
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.1]">
              Saving crash victims in the{' '}
              <span className="text-rose-600 dark:text-rose-400">
                first 5 minutes.
              </span>
            </h1>

            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              ResQNet bridges the Golden Hour gap by uniting zero-install
              bystander SOS, H3 hexagonal ambulance readiness, and nearby
              verified doctors, nurses, and surgeons on one real-time network.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-6 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-rose-500 transition-colors"
              >
                Sign In / Google Login
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 text-sm font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                Register as Citizen or Responder
              </Link>
            </div>

            {stats && (
              <div className="grid grid-cols-3 gap-4 pt-5 border-t border-slate-200/80 dark:border-slate-800 max-w-lg">
                <div>
                  <p className="text-2xl font-extrabold text-slate-900 dark:text-white">
                    {stats.monitoredGrids}
                  </p>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    H3 Hotspots Live
                  </p>
                </div>
                <div>
                  <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                    {stats.availableResponders}
                  </p>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Units Ready Now
                  </p>
                </div>
                <div>
                  <p className="text-2xl font-extrabold text-sky-600 dark:text-sky-400">
                    &lt; 2s
                  </p>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    SOS Dispatch SLA
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Interactive Live Dispatch Simulator */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-md dark:border-slate-700 dark:bg-slate-950/90 space-y-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                  <Radio className="h-4 w-4 text-rose-500 animate-pulse" />
                  Live Dispatch Simulation
                </span>
                <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {activeSim.eta}
                </span>
              </div>

              <div className="relative flex h-32 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                <div className="absolute h-16 w-16 rounded-full border-2 border-rose-400/50 animate-radar" />
                <div
                  className="absolute h-24 w-24 rounded-full border border-sky-400/40 animate-radar"
                  style={{ animationDelay: '0.7s' }}
                />
                <div className="relative z-10 flex flex-col items-center gap-1">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-600 text-white shadow-md">
                    <Zap className="h-5 w-5" />
                  </div>
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    {activeSim.badge}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {activeSim.title}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {activeSim.detail}
                </p>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {SIMULATION_STEPS.map((s, idx) => (
                  <button
                    key={s.step}
                    type="button"
                    onClick={() => setSimIndex(idx)}
                    className={`rounded-lg py-1.5 text-[11px] font-bold transition-colors ${
                      idx === simIndex
                        ? 'bg-slate-900 text-white dark:bg-rose-600'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                    }`}
                  >
                    Step {s.step}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How ResQNet Works (4-Step Operational Flow) */}
      <section className="space-y-6">
        <div className="text-center max-w-2xl mx-auto">
          <span className="text-xs font-bold uppercase tracking-widest text-rose-600 dark:text-rose-400">
            End-to-End Architecture
          </span>
          <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            How ResQNet Coordinates Every Second
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Designed around proven emergency-response principles: instant
            geolocation, non-blocking scene media, and parallel medical alerting.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {WORKFLOW_STEPS.map((w) => {
            const Icon = w.icon;
            return (
              <div
                key={w.num}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3 hover:-translate-y-0.5 transition-transform"
              >
                <div className="flex items-center justify-between">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl ${w.accent}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="text-xs font-extrabold text-slate-300 dark:text-slate-700">
                    {w.num}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {w.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {w.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Role Pillars */}
      <section className="space-y-6">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
            Dedicated Workspaces for Every Role
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Strict RBAC isolation ensures fast, distraction-free action under pressure.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-3 hover:-translate-y-0.5 transition-transform">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <Siren className="h-5 w-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Common Citizen
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Trigger 1-tap SOS with live GPS, capture camera photos/videos or
              attach from device/Drive, and track your incoming rescue team live.
            </p>
            <div className="pt-2 flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
              <Camera className="h-3.5 w-3.5" /> Non-blocking scene media + 108/112 dial
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-3 hover:-translate-y-0.5 transition-transform">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
              <Ambulance className="h-5 w-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Ambulance Unit
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Manage availability, receive instant crash alerts with exact
              distance &amp; ETA, claim incidents atomically, and review full
              assignment history.
            </p>
            <div className="pt-2 flex items-center gap-2 text-xs font-semibold text-sky-600 dark:text-sky-400">
              <Clock className="h-3.5 w-3.5" /> Auto status sync + turn-by-turn directions
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-3 hover:-translate-y-0.5 transition-transform">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <Stethoscope className="h-5 w-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Medical Practitioner
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Verified Primary Doctors, Physicians, Nurses, and Surgeons receive
              nearby crash alerts, accept or ignore cases, and access full
              bystander media.
            </p>
            <div className="pt-2 flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" /> Role &amp; license verification workflow
            </div>
          </div>
        </div>
      </section>

      {/* Golden Hour Impact Comparison */}
      <section className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Why ResQNet Beats a Phone Call Alone
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Built for high-density Indian corridors with zero manual call-center bottlenecks.
            </p>
          </div>
          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300">
            5x Faster Dispatch
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950/60 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Traditional 108 Voice Relay
            </p>
            <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
              <li>• 4–8 min spent explaining landmarks &amp; highway exits</li>
              <li>• Sequential dispatcher phone calls to ambulance drivers</li>
              <li>• No nearby doctor/nurse alerted for first-5-minute care</li>
              <li>• No visual scene intelligence before ambulance arrival</li>
            </ul>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 dark:border-emerald-800 dark:bg-emerald-950/30 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              ResQNet Automated Grid Dispatch
            </p>
            <ul className="space-y-1.5 text-xs text-slate-800 dark:text-slate-200 font-medium">
              <li>• &lt; 2s 1-tap SOS with exact GPS &amp; H3 cell resolution</li>
              <li>• Simultaneous Wave 0 broadcast + atomic single-unit lock</li>
              <li>• Nearby verified doctors/nurses alerted for immediate first aid</li>
              <li>• Live min-2 ambulance readiness per hotspot corridor</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Trust & Reliability Strip */}
      <section className="grid gap-4 sm:grid-cols-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <Clock className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Expanding-Ring Dispatch
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              H3 resolution-8 rings eliminate grid-boundary dead zones.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Google OIDC &amp; RBAC
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Cryptographic Google vouching and strict route isolation.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Lock className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Zero Double-Dispatch
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Atomic locking ensures exactly one ambulance claims each case.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Min-2 Grid Readiness
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Operations monitors hotspots to keep 2+ ambulances ready.
            </p>
          </div>
        </div>
      </section>

      {/* Enterprise Footer */}
      <footer className="rounded-3xl bg-slate-900 text-slate-300 dark:bg-slate-950 dark:border dark:border-slate-800 px-8 py-12 shadow-sm">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-4">
            <div className="inline-flex items-center gap-2.5 rounded-xl bg-white px-3.5 py-2 text-slate-900 shadow-xs">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-600 text-white">
                <Siren className="h-4 w-4" />
              </div>
              <div>
                <span className="text-sm font-extrabold tracking-tight text-slate-900">
                  ResQNet
                </span>
                <span className="block text-[10px] font-bold text-rose-600 leading-none">
                  Instant Help
                </span>
              </div>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed max-w-xs">
              Real-time emergency road-accident response platform — connecting
              crash victims with ambulances and verified medical practitioners
              in the Golden Hour.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <a
                href="https://github.com/samplewave-51bit/ResQNet"
                target="_blank"
                rel="noreferrer"
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors"
              >
                GitHub
              </a>
              <Link
                to="/login"
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors"
              >
                Portal
              </Link>
            </div>
          </div>

          <div className="lg:col-span-8 grid gap-8 sm:grid-cols-3 text-xs">
            <div className="space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Solutions
              </p>
              <ul className="space-y-2 text-slate-300">
                <li><Link to="/login" className="hover:text-white transition-colors">1-Tap Citizen SOS</Link></li>
                <li><Link to="/login" className="hover:text-white transition-colors">Wave 0–2 Grid Dispatch</Link></li>
                <li><Link to="/login" className="hover:text-white transition-colors">Atomic Ambulance Lock</Link></li>
                <li><Link to="/login" className="hover:text-white transition-colors">Practitioner Continuum</Link></li>
                <li><Link to="/login" className="hover:text-white transition-colors">H3 Grid Readiness</Link></li>
                <li><Link to="/login" className="hover:text-white transition-colors">Scene Media &amp; Drive</Link></li>
              </ul>
            </div>

            <div className="space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Sectors
              </p>
              <ul className="space-y-2 text-slate-300">
                <li><Link to="/register" className="hover:text-white transition-colors">Ambulance &amp; EMS</Link></li>
                <li><Link to="/register" className="hover:text-white transition-colors">Trauma Doctors &amp; Nurses</Link></li>
                <li><Link to="/login" className="hover:text-white transition-colors">Highway &amp; Corridor Ops</Link></li>
                <li><Link to="/register" className="hover:text-white transition-colors">Community First-Aiders</Link></li>
              </ul>
            </div>

            <div className="space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Platform
              </p>
              <ul className="space-y-2 text-slate-300">
                <li><Link to="/login" className="hover:text-white transition-colors">Sign In / Google OIDC</Link></li>
                <li><Link to="/register" className="hover:text-white transition-colors">Create Account</Link></li>
                <li><a href="tel:108" className="hover:text-white transition-colors">108 Ambulance Helpline</a></li>
                <li><a href="tel:112" className="hover:text-white transition-colors">112 National Emergency</a></li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4 text-[11px] text-slate-400">
          <p>&copy; 2026 ResQNet Platform. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-5">
            <span>Privacy Masking</span>
            <span>RBAC Protected</span>
            <span>WCAG Accessible</span>
            <span className="rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-slate-200 font-medium">
              India (Pan-India H3)
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
