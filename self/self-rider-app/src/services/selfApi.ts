export interface EmergencyContactDto {
  id?: string;
  name: string;
  phone: string;
  relationship: string;
  priority: number;
}

export interface RiderMedicalProfileDto {
  riderId?: string;
  fullName: string;
  phone: string;
  bloodGroup: string;
  allergies: string;
  medicalConditions: string;
  emergencyNotes: string;
  vehicleType: 'TWO_WHEELER' | 'FOUR_WHEELER';
  vehiclePlate: string;
  helmetBluetoothMac?: string | null;
  consentAutoDispatch: boolean;
  emergencyContacts: EmergencyContactDto[];
}

export interface CrashCandidateStatusDto {
  candidateId: string;
  riderId: string;
  triggerType: string;
  status: string;
  crashScore: number;
  location: { lat: number; lng: number };
  ivrCallSid: string | null;
  ivrOutcome: string | null;
  roadSafetyIncidentId: string | null;
  deviceStatus: string;
  createdAt: string;
  dispatchedAt: string | null;
}

const API_BASE =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SELF_API_URL ??
  'http://localhost:3001';

const RIDER_ID_STORAGE_KEY = 'resqnet_self_rider_id';
const RIDER_TOKEN_STORAGE_KEY = 'resqnet_self_rider_jwt';

export function getStoredRiderId(): string | null {
  try {
    return localStorage.getItem(RIDER_ID_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredRiderId(riderId: string): void {
  try {
    localStorage.setItem(RIDER_ID_STORAGE_KEY, riderId);
  } catch {
    // Ignore
  }
}

export function getStoredRiderToken(): string | null {
  try {
    return localStorage.getItem(RIDER_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredRiderToken(token: string): void {
  try {
    localStorage.setItem(RIDER_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore
  }
}

async function jsonRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredRiderToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`API ${res.status}: ${errText || res.statusText}`);
  }
  return (await res.json()) as T;
}

export async function upsertMedicalProfile(
  profile: RiderMedicalProfileDto
): Promise<RiderMedicalProfileDto & { riderId: string }> {
  if (!getStoredRiderToken()) {
    const reg = await jsonRequest<{ riderId: string; accessToken: string }>(
      '/api/v1/self/auth/register',
      {
        method: 'POST',
        body: JSON.stringify({ fullName: profile.fullName, phone: profile.phone }),
      }
    );
    setStoredRiderId(reg.riderId);
    setStoredRiderToken(reg.accessToken);
  }

  const saved = await jsonRequest<RiderMedicalProfileDto & { riderId: string }>(
    '/api/v1/self/profile',
    {
      method: 'PUT',
      body: JSON.stringify(profile),
    }
  );
  setStoredRiderId(saved.riderId);
  return saved;
}

export async function getMedicalProfile(
  riderId: string
): Promise<RiderMedicalProfileDto & { riderId: string }> {
  return jsonRequest(`/api/v1/self/profile/${riderId}`);
}

export async function startRideSession(payload: {
  riderId: string;
  latitude: number;
  longitude: number;
  speedKmh: number;
  batteryPct: number;
}): Promise<{ rideSessionId: string; status: string }> {
  return jsonRequest('/api/v1/self/rides/start', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function sendRideHeartbeat(
  rideSessionId: string,
  payload: {
    latitude: number;
    longitude: number;
    speedKmh: number;
    batteryPct: number;
  }
): Promise<{ status: string }> {
  return jsonRequest(`/api/v1/self/rides/${rideSessionId}/heartbeat`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function endRideSession(rideSessionId: string): Promise<{ status: string }> {
  return jsonRequest(`/api/v1/self/rides/${rideSessionId}/end`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function reportCrashCandidate(payload: {
  riderId: string;
  rideSessionId?: string | null;
  triggerType: 'LAST_GASP' | 'CONFIRMED_IMPACT';
  location: { lat: number; lng: number; accuracyM?: number };
  crashScore: number;
  telemetrySummary?: Record<string, unknown>;
}): Promise<{ candidateId: string; status: string }> {
  return jsonRequest('/api/v1/self/crash-candidates', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getCrashCandidate(candidateId: string): Promise<CrashCandidateStatusDto> {
  return jsonRequest(`/api/v1/self/crash-candidates/${candidateId}`);
}

export async function cancelCrashCandidateApi(
  candidateId: string,
  reason: string
): Promise<{ cancelled: boolean; status: string }> {
  return jsonRequest(`/api/v1/self/crash-candidates/${candidateId}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function ensureDemoRiderSession(): Promise<{ riderId: string; token: string }> {
  const existingId = getStoredRiderId();
  const existingToken = getStoredRiderToken();
  if (existingId && existingToken) {
    return { riderId: existingId, token: existingToken };
  }

  const rand = Math.floor(100000 + Math.random() * 899999);
  const demoPhone = `+919900${rand}`;
  const reg = await jsonRequest<{ riderId: string; accessToken: string }>(
    '/api/v1/self/auth/register',
    {
      method: 'POST',
      body: JSON.stringify({ fullName: 'Demo Rider', phone: demoPhone }),
    }
  );
  setStoredRiderId(reg.riderId);
  setStoredRiderToken(reg.accessToken);

  await jsonRequest('/api/v1/self/profile', {
    method: 'PUT',
    body: JSON.stringify({
      fullName: 'Demo Rider',
      phone: demoPhone,
      bloodGroup: 'O+',
      allergies: 'None known',
      medicalConditions: 'None known',
      emergencyNotes: 'Demo cockpit session',
      vehicleType: 'TWO_WHEELER',
      vehiclePlate: 'KA-01-XY-9090',
      consentAutoDispatch: true,
      emergencyContacts: [
        { name: 'Emergency Kin', phone: '+919900445566', relationship: 'Family', priority: 1 },
      ],
    }),
  });

  return { riderId: reg.riderId, token: reg.accessToken };
}

export async function simulateIvrAction(
  candidateId: string,
  payload: { digits?: string; callStatus?: 'unreachable' | 'no-answer' }
): Promise<{ action: string }> {
  return jsonRequest('/api/v1/self/dev/simulate-ivr', {
    method: 'POST',
    body: JSON.stringify({ candidateId, ...payload }),
  });
}

export async function triggerOfflineSmsReplay(body: string): Promise<{
  candidateId: string;
  triggerType: string;
  status: string;
}> {
  return jsonRequest('/api/v1/self/dev/simulate-sms-beacon', {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
}
