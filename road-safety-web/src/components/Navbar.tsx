import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Moon, ShieldAlert, Siren, Sun, Wifi, WifiOff } from 'lucide-react';
import { getHomePathForRole, useAuth } from '../lib/auth-context';
import { useTheme } from '../lib/theme-context';

const ROLE_LABELS: Record<string, { label: string; badgeClass: string }> = {
  BYSTANDER: {
    label: 'Common Citizen',
    badgeClass:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  },
  AMBULANCE: {
    label: 'Ambulance Unit',
    badgeClass:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  },
  PROFESSIONAL: {
    label: 'Medical Practitioner',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  },
  ADMIN: {
    label: 'Ops Control',
    badgeClass:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
  },
};

export function Navbar() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onUp = () => setOnline(true);
    const onDown = () => setOnline(false);
    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
    };
  }, []);

  const roleMeta = user ? ROLE_LABELS[user.role] : null;

  return (
    <header className="sticky top-0 z-[1100] border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 transition-colors">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link
          to={user ? getHomePathForRole(user) : '/'}
          className="flex items-center gap-2.5 group"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-600 text-white shadow-sm group-hover:bg-rose-500 transition-colors">
            <Siren className="h-5 w-5" />
          </div>
          <div>
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
              ResQNet
            </span>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-none">
              Emergency Care Network
            </p>
          </div>
        </Link>

        <div className="flex items-center gap-2.5">
          <span
            className={`hidden md:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              online
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
            }`}
          >
            {online ? (
              <Wifi className="h-3 w-3" />
            ) : (
              <WifiOff className="h-3 w-3" />
            )}
            {online ? 'Live Network' : 'Offline Mode'}
          </span>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-slate-600" />
            )}
          </button>

          {!user ? (
            <>
              <Link
                to="/sos"
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-bold text-white shadow-sm hover:bg-rose-500 transition-colors"
              >
                <Siren className="h-4 w-4" />
                <span className="hidden sm:inline">Emergency SOS</span>
                <span className="sm:hidden">SOS</span>
              </Link>
              <Link
                to="/login"
                className="rounded-lg px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className="hidden sm:inline-flex rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 transition-colors"
              >
                Get Started
              </Link>
            </>
          ) : (
            <>
              <div className="hidden sm:flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {user.name}
                </span>
                {roleMeta && (
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${roleMeta.badgeClass}`}
                  >
                    {user.needsRoleSelection ? 'Setup Required' : roleMeta.label}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  logout();
                  navigate('/');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function AccessDeniedCard({
  expectedRoleLabel,
}: {
  expectedRoleLabel: string;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm dark:border-rose-900 dark:bg-slate-900">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950 dark:text-rose-400">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
        Access Restricted (RBAC)
      </h2>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        This workspace is restricted to <strong>{expectedRoleLabel}</strong>{' '}
        accounts. Direct URL navigation to unauthorized portals is blocked.
      </p>
      <button
        type="button"
        onClick={() => navigate(getHomePathForRole(user), { replace: true })}
        className="mt-5 inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-rose-600 dark:hover:bg-rose-500"
      >
        Return to My Workspace
      </button>
    </div>
  );
}
