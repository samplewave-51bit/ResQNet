import type {
  AcceptIncidentResponse,
  CreateIncidentRequest,
  CreateIncidentResponse,
  GridCoverageResponse,
  IncidentDetailResponse,
  IncidentStatus,
  OperationalStatus,
  PatchIncidentRequest,
  PresignMediaRequest,
  PresignMediaResponse,
  RegisterRequest,
  UserRole,
  WsServerEvent,
} from '@samplewave-51bit/dispatch-core';

export type MedicalSpecialty =
  | 'PRIMARY_DOCTOR'
  | 'PHYSICIAN'
  | 'NURSE'
  | 'SURGEON';

export type LicenseReviewStatus =
  | 'UNSUBMITTED'
  | 'PENDING'
  | 'VERIFIED'
  | 'REJECTED';

export interface SessionUser {
  id: string;
  username?: string;
  role: UserRole;
  name: string;
  phone: string;
  email?: string | null;
  isVerified: boolean;
  needsRoleSelection?: boolean;
}

export interface SessionAuthResponse {
  accessToken: string;
  refreshToken: string;
  user: SessionUser;
}

export interface ExtendedResponderProfile {
  userId: string;
  name: string;
  responderType: 'AMBULANCE' | 'PROFESSIONAL';
  vehicleNumber: string | null;
  licenseOrCertId: string;
  medicalSpecialty: MedicalSpecialty | null;
  licenseDocumentName: string | null;
  licenseReviewStatus: LicenseReviewStatus;
  licenseRejectionReason: string | null;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'SUSPENDED';
  operationalStatus: OperationalStatus;
  currentLocation: { latitude: number; longitude: number } | null;
  currentGridId: string | null;
  lastSeenAt: string;
}

export interface ResponderHistoryResponse {
  totalAssigned: number;
  totalResolved: number;
  items: Array<{
    assignmentId: string;
    incidentId: string;
    gridId: string;
    location: { latitude: number; longitude: number };
    incidentStatus: IncidentStatus;
    assignmentStatus: 'ACTIVE' | 'CANCELLED' | 'COMPLETED';
    severityEstimate: string;
    optionalDetails?: {
      vehicleCount?: number;
      victimsTrapped?: boolean;
      victimsUnconscious?: boolean;
      fireOrFuelLeak?: boolean;
      roadBlocked?: boolean;
      landmarkDescription?: string;
    } | null;
    reportedAt: string;
    dispatchedAt: string | null;
    arrivedAt: string | null;
    acceptedAt: string;
    resolvedAt: string | null;
  }>;
}

export interface CitizenHistoryItem {
  id: string;
  status: IncidentStatus;
  gridId: string;
  location: { latitude: number; longitude: number };
  severityEstimate: string;
  optionalDetails?: {
    vehicleCount?: number;
    victimsTrapped?: boolean;
    victimsUnconscious?: boolean;
    fireOrFuelLeak?: boolean;
    roadBlocked?: boolean;
    landmarkDescription?: string;
  } | null;
  assignedResponders: Array<{
    name: string;
    assignmentRole: string;
    vehicleNumber?: string;
  }>;
  reportedAt: string;
  dispatchedAt: string | null;
  arrivedAt: string | null;
  resolvedAt: string | null;
}

const API_BASE = import.meta.env.VITE_API_URL ?? '';

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const SESSION_KEY = 'resqnet_tab_session';
let inflightRefresh: Promise<string | null> | null = null;

async function tryRefreshAccessToken(): Promise<string | null> {
  if (inflightRefresh) return inflightRefresh;
  inflightRefresh = (async () => {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        token: string;
        refreshToken?: string;
        user: SessionUser;
      };
      if (!parsed.refreshToken) return null;

      const res = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: parsed.refreshToken }),
      });
      if (!res.ok) return null;

      const refreshed = (await res.json()) as { accessToken?: string; refreshToken?: string };
      if (!refreshed.accessToken) return null;

      const updated = {
        ...parsed,
        token: refreshed.accessToken,
        refreshToken: refreshed.refreshToken ?? parsed.refreshToken,
      };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(updated));
      window.dispatchEvent(new Event('resqnet:session-updated'));
      return refreshed.accessToken;
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };

  let res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (
    res.status === 401 &&
    !path.startsWith('/api/v1/auth/') &&
    headers.Authorization?.startsWith('Bearer ')
  ) {
    const newAccessToken = await tryRefreshAccessToken();
    if (newAccessToken) {
      res = await fetch(`${API_BASE}${path}`, {
        ...init,
        headers: {
          ...headers,
          Authorization: `Bearer ${newAccessToken}`,
        },
      });
    } else {
      window.dispatchEvent(new Event('resqnet:session-expired'));
    }
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  };

  if (!res.ok) {
    throw new ApiRequestError(
      res.status,
      data.error?.code ?? 'INTERNAL_ERROR',
      data.error?.message ?? `Request failed (${res.status})`,
    );
  }

  return data as T;
}

export const api = {
  getPublicStats() {
    return requestJson<{
      monitoredGrids: number;
      availableResponders: number;
      totalResponders: number;
    }>('/api/v1/public/stats');
  },

  login(phoneOrEmail: string, password: string) {
    return requestJson<SessionAuthResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ phoneOrEmail, password }),
    });
  },

  register(payload: RegisterRequest & { username: string }) {
    return requestJson<SessionAuthResponse>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  googleAuth(idToken: string) {
    return requestJson<SessionAuthResponse>('/api/v1/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    });
  },

  completeOnboarding(
    token: string,
    payload: {
      role: 'BYSTANDER' | 'AMBULANCE' | 'PROFESSIONAL';
      phone?: string;
      vehicleNumber?: string;
      licenseOrCertId?: string;
      medicalSpecialty?: MedicalSpecialty;
      licenseDocumentName?: string;
    },
  ) {
    return requestJson<SessionAuthResponse>('/api/v1/auth/onboarding', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  },

  createIncident(payload: CreateIncidentRequest, bearer?: string) {
    const headers: Record<string, string> = {};
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    return requestJson<CreateIncidentResponse>('/api/v1/incidents', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  },

  patchIncident(id: string, payload: PatchIncidentRequest, bystanderToken: string) {
    return requestJson<{ incidentId: string; version: number }>(
      `/api/v1/incidents/${id}`,
      {
        method: 'PATCH',
        headers: { 'x-bystander-token': bystanderToken },
        body: JSON.stringify(payload),
      },
    );
  },

  getIncident(id: string, auth: { bearer?: string; bystanderToken?: string }) {
    const headers: Record<string, string> = {};
    if (auth.bearer) headers.Authorization = `Bearer ${auth.bearer}`;
    if (auth.bystanderToken) headers['x-bystander-token'] = auth.bystanderToken;
    return requestJson<IncidentDetailResponse>(`/api/v1/incidents/${id}`, {
      headers,
    });
  },

  presignMedia(
    id: string,
    payload: PresignMediaRequest,
    bystanderToken: string,
  ) {
    return requestJson<PresignMediaResponse>(
      `/api/v1/incidents/${id}/media/presign`,
      {
        method: 'POST',
        headers: { 'x-bystander-token': bystanderToken },
        body: JSON.stringify(payload),
      },
    );
  },

  async uploadToPresignedUrl(
    uploadUrl: string,
    file: File,
    maxRetries = 3,
  ): Promise<void> {
    let attempt = 0;
    while (attempt < maxRetries) {
      attempt += 1;
      try {
        const res = await fetch(uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        });
        if (res.ok) return;
      } catch {
        // Retry on transient 3G/network drop
      }
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, attempt * 1000));
      }
    }
    throw new Error('Media upload failed after retries');
  },

  confirmMedia(
    id: string,
    mediaId: string,
    uploadStatus: 'UPLOADED' | 'FAILED',
    bystanderToken: string,
  ) {
    return requestJson<{ mediaId: string; uploadStatus: string }>(
      `/api/v1/incidents/${id}/media/confirm`,
      {
        method: 'POST',
        headers: { 'x-bystander-token': bystanderToken },
        body: JSON.stringify({ mediaId, uploadStatus }),
      },
    );
  },

  getMyResponderProfile(token: string) {
    return requestJson<ExtendedResponderProfile>('/api/v1/responders/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  getMyAlerts(token: string) {
    return requestJson<{
      alerts: Array<Extract<WsServerEvent, { type: 'incident.alert' }>>;
    }>('/api/v1/responders/me/alerts', {
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  getMyHistory(token: string) {
    return requestJson<ResponderHistoryResponse>('/api/v1/responders/me/history', {
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  updatePractitionerLicense(
    token: string,
    payload: {
      medicalSpecialty: MedicalSpecialty;
      licenseOrCertId: string;
      licenseDocumentName: string;
    },
  ) {
    return requestJson<{
      medicalSpecialty: MedicalSpecialty;
      licenseOrCertId: string;
      licenseDocumentName: string;
      licenseReviewStatus: LicenseReviewStatus;
      licenseRejectionReason: string | null;
    }>('/api/v1/responders/me/license', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  },

  updateResponderStatus(token: string, operationalStatus: OperationalStatus) {
    return requestJson<{ operationalStatus: OperationalStatus }>(
      '/api/v1/responders/me/status',
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ operationalStatus }),
      },
    );
  },

  updateResponderLocation(
    token: string,
    location: { latitude: number; longitude: number },
  ) {
    return requestJson<{ currentGridId: string; lastSeenAt: string }>(
      '/api/v1/responders/me/location',
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ location }),
      },
    );
  },

  acceptIncident(incidentId: string, token: string) {
    return requestJson<AcceptIncidentResponse>(
      `/api/v1/incidents/${incidentId}/accept`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      },
    );
  },

  updateIncidentStatus(
    incidentId: string,
    status: IncidentStatus,
    token: string,
  ) {
    return requestJson<{ incidentId: string; status: IncidentStatus; version: number }>(
      `/api/v1/incidents/${incidentId}/status`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status }),
      },
    );
  },

  getMyIncidentHistory(token: string) {
    return requestJson<{ items: CitizenHistoryItem[] }>(
      '/api/v1/incidents/my-history',
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
  },

  getGridCoverage(token: string) {
    return requestJson<GridCoverageResponse>('/api/v1/grids/coverage', {
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  getOpsPractitioners(token: string) {
    return requestJson<{
      practitioners: Array<{
        userId: string;
        name: string;
        phone: string;
        medicalSpecialty: MedicalSpecialty | null;
        licenseOrCertId: string;
        licenseDocumentName: string | null;
        licenseReviewStatus: LicenseReviewStatus;
        licenseRejectionReason: string | null;
      }>;
    }>('/api/v1/ops/practitioners', {
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  reviewPractitionerLicense(
    token: string,
    userId: string,
    approved: boolean,
    reason?: string,
  ) {
    return requestJson<{
      userId: string;
      licenseReviewStatus: LicenseReviewStatus;
    }>(`/api/v1/responders/${userId}/review-license`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ approved, reason }),
    });
  },

  askAssistant(message: string, token?: string | null) {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    return requestJson<{ reply: string; inScope: boolean }>(
      '/api/v1/assistant/chat',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ message }),
      },
    );
  },
};
