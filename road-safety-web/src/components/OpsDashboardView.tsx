import { useCallback, useEffect, useState } from 'react';
import {
  BENGALURU_DEFAULT_CENTER,
  type GridCoverageResponse,
} from '@samplewave-51bit/dispatch-core';
import { Activity, AlertOctagon, Check, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { api, type LicenseReviewStatus, type MedicalSpecialty } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { DispatchWsClient } from '../lib/ws';
import { MapView } from './MapView';

interface OpsPractitioner {
  userId: string;
  name: string;
  phone: string;
  medicalSpecialty: MedicalSpecialty | null;
  licenseOrCertId: string;
  licenseDocumentName: string | null;
  licenseReviewStatus: LicenseReviewStatus;
  licenseRejectionReason: string | null;
}

export function OpsDashboardView() {
  const { token } = useAuth();
  const [coverage, setCoverage] = useState<GridCoverageResponse | null>(null);
  const [practitioners, setPractitioners] = useState<OpsPractitioner[]>([]);
  const [liveAlert, setLiveAlert] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCoverage = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      const [cov, pracRes] = await Promise.all([
        api.getGridCoverage(token),
        api.getOpsPractitioners(token).catch(() => ({ practitioners: [] })),
      ]);
      setCoverage(cov);
      setPractitioners(pracRes.practitioners ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load grid coverage');
    }
  }, [token]);

  useEffect(() => {
    void loadCoverage();
  }, [loadCoverage]);

  useEffect(() => {
    if (!token) return;
    const ws = new DispatchWsClient(
      token,
      (event) => {
        if (event.type === 'grid.understaffed') {
          setLiveAlert(
            `Understaffed grid ${event.gridId}: ${event.availableAmbulances}/${event.minRequired} AVAILABLE`,
          );
          void loadCoverage();
        }
      },
      (client) => {
        client.send({ type: 'subscribe.ops' });
      },
    );
    ws.connect();
    return () => ws.close();
  }, [token, loadCoverage]);

  const handleReview = async (userId: string, approved: boolean) => {
    if (!token) return;
    try {
      await api.reviewPractitionerLicense(
        token,
        userId,
        approved,
        approved
          ? undefined
          : 'License did not match selected clinical role. Please update your role or re-upload.',
      );
      await loadCoverage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update license review');
    }
  };

  const totalAvailable =
    coverage?.grids.reduce((sum, g) => sum + g.availableAmbulances, 0) ?? 0;
  const readyGrids =
    coverage?.grids.filter((g) => !g.isUnderstaffed).length ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
            <Activity className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Operations Grid Readiness (Min 2 AVAILABLE / Grid)
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Understaffed grids: <strong>{coverage?.totalUnderstaffedGrids ?? 0}</strong> of{' '}
              {coverage?.grids.length ?? 0}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadCoverage()}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* KPI Summary Cards */}
      {coverage && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-4 shadow-xs">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Ready Corridors
            </p>
            <p className="mt-1 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {readyGrids} / {coverage.grids.length}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-4 shadow-xs">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Understaffed Alerts
            </p>
            <p className="mt-1 text-2xl font-extrabold text-rose-600 dark:text-rose-400">
              {coverage.totalUnderstaffedGrids}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-4 shadow-xs">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Available Ambulances in Zones
            </p>
            <p className="mt-1 text-2xl font-extrabold text-sky-600 dark:text-sky-400">
              {totalAvailable}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {liveAlert && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 px-4 py-3 text-sm font-medium text-rose-800"
        >
          <AlertOctagon className="h-5 w-5 text-rose-600 shrink-0" />
          {liveAlert}
        </div>
      )}

      {coverage && (
        <>
          <MapView
            center={BENGALURU_DEFAULT_CENTER}
            grids={coverage.grids}
            heightClassName="h-80"
          />

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 shadow-xs">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950 text-xs uppercase text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Corridor / Grid</th>
                  <th className="px-4 py-3">Risk</th>
                  <th className="px-4 py-3">Available</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Breakdown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {coverage.grids.map((g) => (
                  <tr key={g.gridId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {g.name ?? g.gridId}
                      <div className="text-xs font-normal text-slate-400">
                        {g.gridId}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{g.riskLevel}</td>
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                      {g.availableAmbulances} / {g.minAmbulances}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                          g.isUnderstaffed
                            ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                        }`}
                      >
                        {g.isUnderstaffed
                          ? `UNDERSTAFFED (-${g.deficit})`
                          : 'READY'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      DISPATCHED: {g.statusBreakdown.DISPATCHED} • BREAK:{' '}
                      {g.statusBreakdown.ON_BREAK} • MAINT:{' '}
                      {g.statusBreakdown.MAINTENANCE}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Practitioner License Verification Panel */}
      {practitioners.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Medical Practitioner License Verification
            </h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {practitioners.map((p) => (
              <div
                key={p.userId}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">
                    {p.name} •{' '}
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {p.medicalSpecialty ?? 'UNSPECIFIED'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    License: {p.licenseOrCertId} • Status:{' '}
                    <strong>{p.licenseReviewStatus}</strong>
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleReview(p.userId, true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReview(p.userId, false)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
