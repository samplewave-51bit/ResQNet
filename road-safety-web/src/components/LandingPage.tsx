import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  Activity,
  Ambulance,
  ArrowRight,
  Clock,
  ShieldCheck,
  Siren,
  Stethoscope,
} from 'lucide-react';
import { api } from '../lib/api';
import { getHomePathForRole, useAuth } from '../lib/auth-context';

export function LandingPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<{
    monitoredGrids: number;
    availableResponders: number;
    totalResponders: number;
  } | null>(null);

  useEffect(() => {
    void api
      .getPublicStats()
      .then(setStats)
      .catch(() => {});
  }, []);

  if (user) {
    return <Navigate to={getHomePathForRole(user)} replace />;
  }

  return (
    <div className="space-y-16 py-6">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-white via-rose-50/40 to-sky-50/50 p-8 sm:p-12 shadow-sm">
        <div className="max-w-3xl space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1 text-xs font-semibold text-rose-700">
            <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
            Pan-India Golden Hour Response Network
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 leading-[1.12]">
            Emergency care that reaches crash victims in{' '}
            <span className="text-rose-600">minutes, not hours.</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
            ResQNet connects bystanders, verified ambulances, and nearby medical
            practitioners in real time using H3 hexagonal grid readiness and
            one-tap dispatch.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              to="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-6 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-rose-500 transition-colors"
            >
              Sign In / Google Login
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/register"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 text-sm font-bold text-slate-800 hover:bg-slate-50 transition-colors"
            >
              Create Account
            </Link>
          </div>

          {stats && (
            <div className="grid grid-cols-3 gap-4 pt-6 border-t border-slate-200/80 max-w-lg">
              <div>
                <p className="text-2xl font-extrabold text-slate-900">
                  {stats.monitoredGrids}
                </p>
                <p className="text-xs font-medium text-slate-500">
                  H3 Hotspots Monitored
                </p>
              </div>
              <div>
                <p className="text-2xl font-extrabold text-emerald-600">
                  {stats.availableResponders}
                </p>
                <p className="text-xs font-medium text-slate-500">
                  Units Ready Now
                </p>
              </div>
              <div>
                <p className="text-2xl font-extrabold text-sky-600">&lt; 2s</p>
                <p className="text-xs font-medium text-slate-500">
                  SOS Dispatch Time
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Role Pillars */}
      <section className="space-y-6">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-2xl font-bold text-slate-900">
            Built for every person in the rescue chain
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Role-based workspaces ensure fast, focused action without clutter.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <Siren className="h-5 w-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Common Citizen</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Trigger 1-tap SOS with live GPS, capture camera photos/videos or
              attach from local storage/Drive, and track your incoming rescue
              team live.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Ambulance className="h-5 w-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Ambulance Unit</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Manage availability, receive instant crash alerts with exact
              distance &amp; ETA, claim incidents atomically, and review full
              assignment history.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Stethoscope className="h-5 w-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">
              Medical Practitioner
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Verified Primary Doctors, Physicians, Nurses, and Surgeons receive
              nearby crash alerts, accept or ignore cases, and access full
              bystander media.
            </p>
          </div>
        </div>
      </section>

      {/* Trust Strip */}
      <section className="grid gap-4 sm:grid-cols-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <Clock className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-slate-900">
              Expanding-Ring Dispatch
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              H3 resolution-8 rings prevent grid-boundary dead zones.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-slate-900">
              Strict Privacy &amp; RBAC
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Bystander phone &amp; media are shared only with assigned units.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Activity className="h-5 w-5 text-sky-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-slate-900">
              Min-2 Grid Readiness
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Operations monitors hotspots to keep at least 2 ambulances ready.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
