export interface BridgeDispatchInput {
  roadSafetyApiUrl: string;
  candidateId: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  crashScore: number;
  deviceStatus: string;
  triggerType: string;
  rider: {
    riderId: string;
    fullName: string;
    phone: string;
    bloodGroup: string;
    allergies: string;
    medicalConditions: string;
    emergencyNotes: string;
    vehicleType: string;
    vehiclePlate: string;
  };
  fetchImpl?: typeof fetch;
}

export interface BridgeDispatchResult {
  incidentId: string;
  status: string;
  gridId: string;
  bystanderToken: string;
  reportedAt: string;
  alertedAmbulanceCount: number;
  alertedProfessionalCount: number;
}

function mapSeverity(score: number): 'CRITICAL' | 'HIGH' | 'MEDIUM' {
  if (score >= 85) return 'CRITICAL';
  if (score >= 65) return 'HIGH';
  return 'MEDIUM';
}

function buildPublicTriageNote(input: BridgeDispatchInput): string {
  return `Auto-detected crash | Trigger: ${input.triggerType} | Score: ${input.crashScore} | Device: ${input.deviceStatus}`.slice(
    0,
    1000
  );
}

/**
 * Bridges a confirmed self-detected crash into road-safety-api's
 * POST /api/v1/incidents endpoint with:
 *  - Deterministic X-Idempotency-Key for crash-safe exactly-once delivery
 *  - Non-PII operational triage summary in optionalDetails.notes
 *  - Sensitive personal/medical data isolated in optionalDetails.sensitiveMedicalProfile
 */
export async function dispatchCrashToRoadSafetyApi(
  input: BridgeDispatchInput
): Promise<BridgeDispatchResult> {
  const fetchFn = input.fetchImpl ?? fetch;
  const endpoint = `${input.roadSafetyApiUrl.replace(/\/+$/, '')}/api/v1/incidents`;

  const payload = {
    location: {
      latitude: input.latitude,
      longitude: input.longitude,
      ...(typeof input.accuracyMeters === 'number'
        ? { accuracyMeters: input.accuracyMeters }
        : {}),
    },
    reportedAtClient: new Date().toISOString(),
    severityEstimate: mapSeverity(input.crashScore),
    bystanderPhoneTemp: input.rider.phone,
    consentContactShare: true,
    optionalDetails: {
      vehicleCount: 1,
      injuredCountEstimate: 1,
      victimsUnconscious: input.deviceStatus.includes('SIGNAL_LOST') ? true : undefined,
      landmarkDescription: `Self-activated crash beacon (${input.candidateId.slice(0, 8)})`.slice(
        0,
        300
      ),
      notes: buildPublicTriageNote(input),
      sensitiveMedicalProfile: {
        riderName: input.rider.fullName,
        bloodGroup: input.rider.bloodGroup,
        allergies: input.rider.allergies,
        medicalConditions: input.rider.medicalConditions,
        vehicleType: input.rider.vehicleType,
        vehiclePlate: input.rider.vehiclePlate || 'N/A',
      },
    },
  };

  const resp = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Idempotency-Key': `self-candidate:${input.candidateId}`,
    },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(
      `road-safety-api dispatch failed (${resp.status}): ${errText || resp.statusText}`
    );
  }

  return (await resp.json()) as BridgeDispatchResult;
}
