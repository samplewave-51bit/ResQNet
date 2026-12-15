import { useEffect, useState } from 'react';
import {
  BENGALURU_DEFAULT_CENTER,
  type GridCoverageResponse,
} from '@samplewave-51bit/dispatch-core';
import { Activity, AlertOctagon, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { DispatchWsClient } from '../lib/ws';
import { MapView } from './MapView';

export function OpsDashboardView() {
  const [phone, setPhone] = useState('+919900000001');
  const [password, setPassword] = useState('Password123!');
  const [token, setToken] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<GridCoverageResponse | null>(null);
  const [liveAlert, setLiveAlert] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCoverage = async (authToken: string) => {
    setError(null);
    try {
      const res = await api.getGridCoverage(authToken);
      setCoverage(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load coverage');
    }
  };

  const handleLogin = async () => {
    setError(null);
    try {
      const res = await api.login(phone, password);
      setToken(res.accessToken);
      await loadCoverage(res.accessToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin login failed');
    }
  };

  useEffect(() => {
    if (!token) return;
    const ws = new DispatchWsClient(
      token,
      (event) => {
        if (event.type === 'grid.understaffed') {
          setLiveAlert(
            `Understaffed grid ${event.gridId}: ${event.availableAmbulances}/${event.minRequired} AVAILABLE`,
          );
          void loadCoverage(token);
        }
      },
      (client) => {
        client.send({ type: 'subscribe.ops' });
      },
    );
    ws.connect();
    return () => ws.close();
  }, [token]);

  if (!token) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 max-w-lg mx-auto space-y-4">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Activity className="h-6 w-6 text-emerald-400" />
          Ops Grid Readiness Dashboard (Admin)
        </h2>
        <p className="text-xs text-slate-400">
          Demo admin: <code>+919900000001</code> / <code>Password123!</code>
        </p>
        {error && (
          <div role="alert" className="rounded-lg bg-red-950/70 border border-red-700 p-3 text-sm text-red-200">
            {error}
          </div>
        )}
        <input
          type="text"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          aria-label="Admin phone"
          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-label="Admin password"
          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
        />
        <button
          type="button"
          onClick={() => void handleLogin()}
          className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500"
        >
          Open Ops Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div>
          <h2 className="text-lg font-bold text-white">
            Bengaluru H3 Grid Readiness (Min 2 AVAILABLE / Grid)
          </h2>
          <p className="text-xs text-slate-400">
            Understaffed grids: {coverage?.totalUnderstaffedGrids ?? 0} of{' '}
            {coverage?.grids.length ?? 0}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadCoverage(token)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {liveAlert && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-700 bg-red-950/50 p-3 text-sm text-red-200">
          <AlertOctagon className="h-5 w-5 text-red-400 shrink-0" />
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

          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Corridor / Grid</th>
                  <th className="px-4 py-3">Risk</th>
                  <th className="px-4 py-3">Available</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Breakdown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {coverage.grids.map((g) => (
                  <tr key={g.gridId}>
                    <td className="px-4 py-3 font-medium text-white">
                      {g.name ?? g.gridId}
                      <div className="text-xs text-slate-500">{g.gridId}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{g.riskLevel}</td>
                    <td className="px-4 py-3 font-bold text-white">
                      {g.availableAmbulances} / {g.minAmbulances}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          g.isUnderstaffed
                            ? 'bg-red-950 text-red-300 border border-red-700'
                            : 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                        }`}
                      >
                        {g.isUnderstaffed
                          ? `UNDERSTAFFED (-${g.deficit})`
                          : 'READY'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400">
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
    </div>
  );
}
