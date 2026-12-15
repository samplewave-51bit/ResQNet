import { useState } from 'react';
import { Activity, Ambulance, Siren } from 'lucide-react';
import { BystanderView } from './components/BystanderView';
import { OpsDashboardView } from './components/OpsDashboardView';
import { ResponderView } from './components/ResponderView';

type Tab = 'bystander' | 'responder' | 'ops';

export function App() {
  const [tab, setTab] = useState<Tab>('bystander');

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <Siren className="h-6 w-6 text-red-500" />
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-white">
                ResQNet
              </h1>
              <p className="text-xs text-slate-400">
                Emergency Care that Saves Crash Victims
              </p>
            </div>
          </div>

          <nav className="flex gap-2" aria-label="Primary mode selector">
            <button
              type="button"
              onClick={() => setTab('bystander')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold ${
                tab === 'bystander'
                  ? 'bg-red-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Siren className="h-4 w-4" />
              Bystander SOS
            </button>
            <button
              type="button"
              onClick={() => setTab('responder')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold ${
                tab === 'responder'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Ambulance className="h-4 w-4" />
              Responder
            </button>
            <button
              type="button"
              onClick={() => setTab('ops')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold ${
                tab === 'ops'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Activity className="h-4 w-4" />
              Ops Grid
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6">
        {tab === 'bystander' && <BystanderView />}
        {tab === 'responder' && <ResponderView />}
        {tab === 'ops' && <OpsDashboardView />}
      </main>
    </div>
  );
}

export default App;
