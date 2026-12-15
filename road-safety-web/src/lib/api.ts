import type {
  AcceptIncidentResponse,
  AuthResponse,
  CreateIncidentRequest,
  CreateIncidentResponse,
  GridCoverageResponse,
  IncidentDetailResponse,
  IncidentStatus,
  OperationalStatus,
  PatchIncidentRequest,
  PresignMediaRequest,
  PresignMediaResponse,
  ResponderSummary,
} from '@samplewave-51bit/dispatch-core';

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

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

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
  createIncident(payload: CreateIncidentRequest) {
    return requestJson<CreateIncidentResponse>('/api/v1/incidents', {
      method: 'POST',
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
          headers: { 'Content-Type': file.type },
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

  login(phoneOrEmail: string, password: string) {
    return requestJson<AuthResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ phoneOrEmail, password }),
    });
  },

  getMyResponderProfile(token: string) {
    return requestJson<ResponderSummary>('/api/v1/responders/me', {
      headers: { Authorization: `Bearer ${token}` },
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

  getGridCoverage(token: string) {
    return requestJson<GridCoverageResponse>('/api/v1/grids/coverage', {
      headers: { Authorization: `Bearer ${token}` },
    });
  },
};
