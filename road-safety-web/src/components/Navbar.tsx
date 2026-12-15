import { Link, useNavigate } from 'react-router-dom';
import { LogOut, ShieldAlert, Siren } from 'lucide-react';
import { getHomePathForRole, useAuth } from '../lib/auth-context';

const ROLE_LABELS: Record<string, { label: string; badgeClass: string }> = {
  BYSTANDER: {
    label: 'Common Citizen',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  AMBULANCE: {
    label: 'Ambulance Unit',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  PROFESSIONAL: {
    label: 'Medical Practitioner',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  ADMIN: {
    label: 'Ops Control',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
};

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const roleMeta = user ? ROLE_LABELS[user.role] : null;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link
          to={user ? getHomePathForRole(user) : '/'}
          className="flex items-center gap-2.5 group"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-600 text-white shadow-sm group-hover:bg-rose-500 transition-colors">
            <Siren className="h-5 w-5" />
          </div>
          <div>
            <span className="text-base font-bold tracking-tight text-slate-900">
              ResQNet
            </span>
            <p className="text-[11px] font-medium text-slate-500 leading-none">
              Emergency Care Network
            </p>
          </div>
        </Link>

        <div className="flex items-center gap-3">
          {!user ? (
            <>
              <Link
                to="/login"
                className="rounded-lg px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 transition-colors"
              >
                Get Started
              </Link>
            </>
          ) : (
            <>
              <div className="hidden sm:flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-800">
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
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
    <div className="mx-auto max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-lg font-bold text-slate-900">
        Access Restricted (RBAC)
      </h2>
      <p className="mt-2 text-sm text-slate-600">
        This workspace is restricted to <strong>{expectedRoleLabel}</strong>{' '}
        accounts. Direct URL navigation to unauthorized portals is blocked.
      </p>
      <button
        type="button"
        onClick={() => navigate(getHomePathForRole(user), { replace: true })}
        className="mt-5 inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
      >
        Return to My Workspace
      </button>
    </div>
  );
}
