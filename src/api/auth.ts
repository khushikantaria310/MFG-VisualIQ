import { createContext, useContext } from 'react';

import { useResource } from '@/api/assets';

export type UserRole = 'admin' | 'plant_admin' | 'technician' | 'approver';

export interface CurrentUser {
  id: number;
  org_id: number;
  plant_id: number | null;
  email: string;
  full_name: string;
  role: UserRole;
}

export interface SessionState {
  data?: CurrentUser;
  error?: Error;
  retry: () => void;
  signedIn?: (user: CurrentUser) => void;
}

export function canManage(user?: CurrentUser) {
  return user?.role === 'admin' || (user?.role === 'plant_admin' && user.plant_id !== null);
}

export interface RoleWorkspace {
  title: string;
  roleLabel: string;
  description: string;
  path: string;
  cta: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  plant_admin: 'Plant Admin',
  technician: 'Technician',
  approver: 'Approver',
};

export const ROLE_WORKSPACES: Record<UserRole, RoleWorkspace> = {
  admin: {
    title: 'Organization admin workspace',
    roleLabel: 'Admin',
    description:
      'Review organization-wide demo setup, module readiness, integrations, and safety boundaries. Work-order access is read-only.',
    path: '/assets',
    cta: 'Open Asset Explorer',
  },
  plant_admin: {
    title: 'Plant operations workspace',
    roleLabel: 'Plant Admin',
    description:
      'Manage plant-scoped assets, knowledge documents, Studio intake, and maintenance drafts in your assigned plant.',
    path: '/assets',
    cta: 'Open Asset Explorer',
  },
  technician: {
    title: 'Technician workspace',
    roleLabel: 'Technician',
    description:
      'Open the Maintenance Center to claim eligible work orders, record repair notes, and submit evidence for QA.',
    path: '/maintenance',
    cta: 'Open Maintenance Center',
  },
  approver: {
    title: 'Approver workspace',
    roleLabel: 'Approver',
    description:
      'Review pending work orders, record approval decisions, place work on hold, and close completed work after QA.',
    path: '/maintenance?status=PENDING_APPROVAL',
    cta: 'Open pending approvals',
  },
};

export function isCurrentUser(value: unknown): value is CurrentUser {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const user = value as Record<string, unknown>;
  const validRole =
    user.role === 'admin' ||
    user.role === 'plant_admin' ||
    user.role === 'technician' ||
    user.role === 'approver';
  return (
    Number.isInteger(user.id) &&
    Number.isInteger(user.org_id) &&
    (user.plant_id === null || Number.isInteger(user.plant_id)) &&
    typeof user.email === 'string' &&
    typeof user.full_name === 'string' &&
    validRole
  );
}

export const SessionContext = createContext<SessionState | null>(null);

export function useSession() {
  return useContext(SessionContext);
}

export function useCurrentUser() {
  const shared = useContext(SessionContext);
  const own = useResource<CurrentUser>(shared ? null : 'auth/me');
  if (!shared) return own;
  return shared;
}
