import { Navigate } from 'react-router-dom';
import type { UserRole } from '@samplewave-51bit/dispatch-core';
import type { ReactNode } from 'react';
import { useAuth } from '../lib/auth-context';
import { AccessDeniedCard } from './Navbar';

const ROLE_NAMES: Record<UserRole, string> = {
  BYSTANDER: 'Common Citizen',
  AMBULANCE: 'Ambulance Unit',
  PROFESSIONAL: 'Medical Practitioner',
  ADMIN: 'Operations Control',
};

export function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles: UserRole[];
  children: ReactNode;
}) {
  const { user } = useAuth();

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.needsRoleSelection) {
    return <Navigate to="/onboarding" replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    const label = allowedRoles.map((r) => ROLE_NAMES[r]).join(' or ');
    return <AccessDeniedCard expectedRoleLabel={label} />;
  }

  return <>{children}</>;
}
