import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { UserRole } from '@samplewave-51bit/dispatch-core';
import type { SessionAuthResponse, SessionUser } from './api';

const SESSION_KEY = 'resqnet_tab_session';

export function getHomePathForRole(user: SessionUser | null): string {
  if (!user) return '/';
  if (user.needsRoleSelection) return '/onboarding';
  switch (user.role) {
    case 'BYSTANDER':
      return '/citizen';
    case 'AMBULANCE':
      return '/ambulance';
    case 'PROFESSIONAL':
      return '/practitioner';
    case 'ADMIN':
      return '/ops';
  }
}

interface AuthContextValue {
  token: string | null;
  user: SessionUser | null;
  setSession: (auth: SessionAuthResponse) => void;
  logout: () => void;
  hasRole: (allowed: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSessionState] = useState<{
    token: string;
    refreshToken?: string;
    user: SessionUser;
  } | null>(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw
        ? (JSON.parse(raw) as { token: string; refreshToken?: string; user: SessionUser })
        : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const onUpdated = () => {
      try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        setSessionState(
          raw
            ? (JSON.parse(raw) as { token: string; refreshToken?: string; user: SessionUser })
            : null,
        );
      } catch {
        setSessionState(null);
      }
    };
    const onExpired = () => {
      sessionStorage.removeItem(SESSION_KEY);
      setSessionState(null);
    };
    window.addEventListener('resqnet:session-updated', onUpdated);
    window.addEventListener('resqnet:session-expired', onExpired);
    return () => {
      window.removeEventListener('resqnet:session-updated', onUpdated);
      window.removeEventListener('resqnet:session-expired', onExpired);
    };
  }, []);

  const setSession = (auth: SessionAuthResponse) => {
    const next = {
      token: auth.accessToken,
      refreshToken: auth.refreshToken,
      user: auth.user,
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    setSessionState(next);
  };

  const logout = () => {
    sessionStorage.removeItem(SESSION_KEY);
    setSessionState(null);
  };

  const hasRole = (allowed: UserRole[]) =>
    Boolean(session?.user && !session.user.needsRoleSelection && allowed.includes(session.user.role));

  return (
    <AuthContext.Provider
      value={{
        token: session?.token ?? null,
        user: session?.user ?? null,
        setSession,
        logout,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
