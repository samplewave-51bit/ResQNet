import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import type { Pool } from 'pg';
import type { FastifyBaseLogger } from 'fastify';
import type { TelephonyProvider } from '../telephony/telephonyProvider.js';
import { dispatchCrashToRoadSafetyApi } from './roadSafetyBridge.js';

export const SELF_ESCALATION_QUEUE = 'self-crash-escalation';

export interface RegisterCandidateParams {
  pool: Pool;
  queue: Queue<CrashJobData>;
  riderId: string;
  rideSessionId?: string | null;
  triggerType: 'LAST_GASP' | 'CONFIRMED_IMPACT' | 'DEAD_MAN_SWITCH' | 'OFFLINE_SMS';
  location: { lat: number; lng: number; accuracyM?: number };
  crashScore: number;
  telemetrySummary?: Record<string, unknown>;
  ivrDelayMs: number;
  dispatchDelayMs: number;
  dispatchRetryDelayMs?: number;
}

export interface CrashJobData {
  candidateId: string;
  stage: 'IVR_CHECKIN' | 'AUTO_DISPATCH';
}

export interface EscalationDeps {
  pool: Pool;
  queue: Queue<CrashJobData>;
  telephony: TelephonyProvider;
  roadSafetyApiUrl: string;
  publicBaseUrl: string;
  webhookSigningSecret: string;
  nodeEnv: 'development' | 'test' | 'production';
  ivrDelayMs: number;
  dispatchDelayMs: number;
  dispatchRetryDelayMs: number;
  deadmanTimeoutMs: number;
  fetchImpl?: typeof fetch;
  logger?: FastifyBaseLogger;
}

function ivrJobId(candidateId: string): string {
  return `ivr-${candidateId}`;
}

function dispatchJobId(candidateId: string): string {
  return `dispatch-${candidateId}`;
}

/**
 * Registers or atomically merges telemetry into an already-active crash candidate
 * for the same rider, preserving the original escalation deadline and BullMQ jobs.
 */
export async function registerCrashCandidate(params: RegisterCandidateParams): Promise<{
  candidateId: string;
  status: string;
  deadlineAt: string;
  merged: boolean;
}> {
  const riderCheck = await params.pool.query<{ rider_id: string }>(
    `SELECT rider_id FROM rider_medical_profiles WHERE rider_id = $1`,
    [params.riderId]
  );
  if (riderCheck.rowCount === 0) {
    throw new Error('RIDER_PROFILE_NOT_FOUND');
  }

  const deadlineAt = new Date(Date.now() + params.dispatchDelayMs);
  const telemetryJson = JSON.stringify({
    ...(params.telemetrySummary ?? {}),
    accuracyM: params.location.accuracyM ?? null,
    lastSignalTrigger: params.triggerType,
  });

  const res = await params.pool.query<{
    id: string;
    status: string;
    deadline_at: Date;
    inserted: boolean;
  }>(
    `INSERT INTO crash_candidates (
       rider_id, ride_session_id, trigger_type, status, crash_score,
       location, lat, lng, telemetry_summary, device_status, deadline_at
     )
     VALUES (
       $1, $2, $3, 'VERIFYING', $4,
       ST_SetSRID(ST_MakePoint($6, $5), 4326)::geography, $5, $6, $7::jsonb, 'ONLINE', $8::timestamptz
     )
     ON CONFLICT (rider_id)
       WHERE status IN ('VERIFYING', 'IVR_CALLED', 'SILENT_CONTACT_ALERTED', 'DISPATCHING')
     DO UPDATE SET
       crash_score = GREATEST(crash_candidates.crash_score, EXCLUDED.crash_score),
       trigger_type = CASE
         WHEN EXCLUDED.trigger_type = 'CONFIRMED_IMPACT' THEN 'CONFIRMED_IMPACT'
         ELSE crash_candidates.trigger_type
       END,
       telemetry_summary = COALESCE(crash_candidates.telemetry_summary, '{}'::jsonb) || EXCLUDED.telemetry_summary,
       updated_at = NOW()
     RETURNING id, status, deadline_at, (xmax = 0) AS inserted`,
    [
      params.riderId,
      params.rideSessionId ?? null,
      params.triggerType,
      Math.round(params.crashScore),
      params.location.lat,
      params.location.lng,
      telemetryJson,
      deadlineAt.toISOString(),
    ]
  );

  const row = res.rows[0];
  const candidateId = row.id;

  if (params.rideSessionId) {
    await params.pool.query(
      `UPDATE ride_sessions SET status = 'CRASH_SUSPECTED' WHERE id = $1 AND status = 'ACTIVE'`,
      [params.rideSessionId]
    );
  }

  if (row.inserted) {
    const retryDelay = params.dispatchRetryDelayMs ?? 2000;

    await params.queue.add(
      'ivr-checkin',
      { candidateId, stage: 'IVR_CHECKIN' },
      {
        jobId: ivrJobId(candidateId),
        delay: params.ivrDelayMs,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000, jitter: 0.2 },
        removeOnComplete: { age: 3600 },
        removeOnFail: false,
      }
    );

    await params.queue.add(
      'auto-dispatch',
      { candidateId, stage: 'AUTO_DISPATCH' },
      {
        jobId: dispatchJobId(candidateId),
        delay: params.dispatchDelayMs,
        attempts: 8,
        backoff: { type: 'exponential', delay: retryDelay, jitter: 0.3 },
        removeOnComplete: { age: 3600 },
        removeOnFail: false,
      }
    );
  }

  return {
    candidateId,
    status: row.status,
    deadlineAt: row.deadline_at.toISOString(),
    merged: !row.inserted,
  };
}

export async function clearCandidateJobs(
  queue: Queue<CrashJobData>,
  candidateId: string
): Promise<void> {
  const [j1, j2] = await Promise.all([
    queue.getJob(ivrJobId(candidateId)),
    queue.getJob(dispatchJobId(candidateId)),
  ]);
  await Promise.all([
    j1 ? j1.remove().catch(() => undefined) : Promise.resolve(),
    j2 ? j2.remove().catch(() => undefined) : Promise.resolve(),
  ]);
}

export async function cancelCrashCandidate(
  pool: Pool,
  queue: Queue<CrashJobData>,
  candidateId: string,
  reason: string,
  nextStatus: 'CANCELLED_BY_RIDER' | 'CANCELLED_BY_IVR' | 'CANCELLED_MOTION_RESUMED' = 'CANCELLED_BY_RIDER'
): Promise<{ cancelled: boolean; status: string }> {
  const updated = await pool.query<{ status: string; ride_session_id: string | null }>(
    `UPDATE crash_candidates
     SET status = $2,
         cancel_reason = $3,
         updated_at = NOW()
     WHERE id = $1
       AND status IN ('VERIFYING', 'IVR_CALLED', 'SILENT_CONTACT_ALERTED')
     RETURNING status, ride_session_id`,
    [candidateId, nextStatus, reason]
  );

  await clearCandidateJobs(queue, candidateId);

  if (updated.rowCount === 0) {
    const existing = await pool.query<{ status: string }>(
      `SELECT status FROM crash_candidates WHERE id = $1`,
      [candidateId]
    );
    return {
      cancelled: false,
      status: existing.rows[0]?.status ?? 'NOT_FOUND',
    };
  }

  if (updated.rows[0].ride_session_id) {
    await pool.query(
      `UPDATE ride_sessions
       SET status = 'ACTIVE'
       WHERE id = $1 AND status = 'CRASH_SUSPECTED'`,
      [updated.rows[0].ride_session_id]
    );
  }

  return { cancelled: true, status: updated.rows[0].status };
}

/**
 * Atomically claims dispatch rights via PostgreSQL ('DISPATCHING' lease + stale recovery),
 * sends an idempotent HTTP bridge request to road-safety-api, and cleanly reverts state on
 * transient failure so BullMQ exponential backoff retries recover without duplicates or drops.
 */
export async function dispatchCandidateToRoadSafety(
  deps: EscalationDeps,
  candidateId: string,
  overrideDeviceStatus?: string
): Promise<{
  dispatched: boolean;
  idempotent?: boolean;
  conflict?: boolean;
  incidentId?: string;
  bystanderToken?: string;
  deviceStatus?: string;
}> {
  // Recover any stale DISPATCHING claim orphaned by a mid-HTTP process kill (> 15s)
  await deps.pool.query(
    `UPDATE crash_candidates
     SET status = COALESCE(previous_status, 'IVR_CALLED'),
         dispatch_claimed_at = NULL,
         updated_at = NOW()
     WHERE id = $1
       AND status = 'DISPATCHING'
       AND dispatch_claimed_at < NOW() - INTERVAL '15 seconds'`,
    [candidateId]
  );

  const claimed = await deps.pool.query<{
    id: string;
    rider_id: string;
    ride_session_id: string | null;
    trigger_type: string;
    previous_status: string | null;
    crash_score: number;
    lat: number;
    lng: number;
    telemetry_summary: { accuracyM?: number; lastSignalTrigger?: string } | null;
    device_status: string;
    ivr_outcome: string | null;
    created_at: Date;
  }>(
    `UPDATE crash_candidates
     SET previous_status = status,
         status = 'DISPATCHING',
         dispatch_claimed_at = NOW(),
         updated_at = NOW()
     WHERE id = $1
       AND status IN ('VERIFYING', 'IVR_CALLED', 'SILENT_CONTACT_ALERTED')
     RETURNING id, rider_id, ride_session_id, trigger_type, previous_status,
               crash_score, lat, lng, telemetry_summary, device_status,
               ivr_outcome, created_at`,
    [candidateId]
  );

  if (claimed.rowCount === 0) {
    const existing = await deps.pool.query<{
      status: string;
      road_safety_incident_id: string | null;
      bystander_token: string | null;
      device_status: string;
    }>(
      `SELECT status, road_safety_incident_id, bystander_token, device_status
       FROM crash_candidates
       WHERE id = $1`,
      [candidateId]
    );

    if (existing.rowCount === 0) {
      throw new Error('CANDIDATE_NOT_FOUND');
    }

    const row = existing.rows[0];
    if (row.status === 'DISPATCHED') {
      return {
        dispatched: true,
        idempotent: true,
        incidentId: row.road_safety_incident_id ?? undefined,
        bystanderToken: row.bystander_token ?? undefined,
        deviceStatus: row.device_status,
      };
    }
    if (row.status === 'DISPATCHING') {
      return { dispatched: false, conflict: true };
    }
    return { dispatched: false };
  }

  const cand = claimed.rows[0];

  try {
    const riderRes = await deps.pool.query<{
      rider_id: string;
      full_name: string;
      phone: string;
      blood_group: string;
      allergies: string;
      medical_conditions: string;
      emergency_notes: string;
      vehicle_type: string;
      vehicle_plate: string;
    }>(
      `SELECT rider_id, full_name, phone, blood_group, allergies,
              medical_conditions, emergency_notes, vehicle_type, vehicle_plate
       FROM rider_medical_profiles
       WHERE rider_id = $1`,
      [cand.rider_id]
    );

    if (riderRes.rowCount === 0) {
      throw new Error('RIDER_PROFILE_NOT_FOUND');
    }

    let silentSignalLost =
      cand.ivr_outcome === 'UNREACHABLE' ||
      cand.ivr_outcome === 'NO_ANSWER' ||
      (cand.trigger_type === 'LAST_GASP' && cand.telemetry_summary?.lastSignalTrigger === 'LAST_GASP');

    if (!silentSignalLost && cand.ride_session_id) {
      const rideRes = await deps.pool.query<{ last_heartbeat_at: Date }>(
        `SELECT last_heartbeat_at FROM ride_sessions WHERE id = $1`,
        [cand.ride_session_id]
      );
      if (rideRes.rowCount && rideRes.rows[0]) {
        const hbMs = new Date(rideRes.rows[0].last_heartbeat_at).getTime();
        if (hbMs <= cand.created_at.getTime() || Date.now() - hbMs >= deps.deadmanTimeoutMs) {
          silentSignalLost = true;
        }
      }
    }

    const resolvedDeviceStatus =
      overrideDeviceStatus ?? (silentSignalLost ? 'SIGNAL_LOST_POST_IMPACT' : cand.device_status);

    const r = riderRes.rows[0];
    const bridgeResp = await dispatchCrashToRoadSafetyApi({
      roadSafetyApiUrl: deps.roadSafetyApiUrl,
      candidateId: cand.id,
      latitude: cand.lat,
      longitude: cand.lng,
      accuracyMeters: cand.telemetry_summary?.accuracyM,
      crashScore: cand.crash_score,
      deviceStatus: resolvedDeviceStatus,
      triggerType: cand.trigger_type,
      rider: {
        riderId: r.rider_id,
        fullName: r.full_name,
        phone: r.phone,
        bloodGroup: r.blood_group,
        allergies: r.allergies,
        medicalConditions: r.medical_conditions,
        emergencyNotes: r.emergency_notes,
        vehicleType: r.vehicle_type,
        vehiclePlate: r.vehicle_plate,
      },
      fetchImpl: deps.fetchImpl,
    });

    await deps.pool.query(
      `UPDATE crash_candidates
       SET status = 'DISPATCHED',
           device_status = $2,
           road_safety_incident_id = $3,
           bystander_token = $4,
           dispatch_claimed_at = NULL,
           dispatched_at = NOW(),
           updated_at = NOW()
       WHERE id = $1 AND status = 'DISPATCHING'`,
      [cand.id, resolvedDeviceStatus, bridgeResp.incidentId, bridgeResp.bystanderToken]
    );

    const contactsRes = await deps.pool.query<{ name: string; phone: string }>(
      `SELECT name, phone FROM emergency_contacts WHERE rider_id = $1 ORDER BY priority ASC`,
      [cand.rider_id]
    );

    for (const contact of contactsRes.rows) {
      await deps.telephony
        .sendEmergencySms({
          toPhone: contact.phone,
          message: `RESQNET EMERGENCY: ${r.full_name} (${r.vehicle_plate || r.vehicle_type}) crash detected & ambulance dispatched. Location: https://maps.google.com/?q=${cand.lat},${cand.lng} Incident: ${bridgeResp.incidentId}`,
        })
        .catch((err) => {
          deps.logger?.error({ err, candidateId: cand.id }, 'Failed sending emergency SMS alert');
        });
    }

    return {
      dispatched: true,
      incidentId: bridgeResp.incidentId,
      bystanderToken: bridgeResp.bystanderToken,
      deviceStatus: resolvedDeviceStatus,
    };
  } catch (err) {
    await deps.pool
      .query(
        `UPDATE crash_candidates
         SET status = COALESCE(previous_status, 'IVR_CALLED'),
             dispatch_claimed_at = NULL,
             updated_at = NOW()
         WHERE id = $1 AND status = 'DISPATCHING'`,
        [cand.id]
      )
      .catch(() => undefined);
    throw err;
  }
}

export function createEscalationWorker(
  connection: ConnectionOptions,
  deps: EscalationDeps
): Worker<CrashJobData> {
  return new Worker<CrashJobData>(
    SELF_ESCALATION_QUEUE,
    async (job) => {
      const { candidateId, stage } = job.data;

      if (stage === 'IVR_CHECKIN') {
        const res = await deps.pool.query<{
          id: string;
          status: string;
          rider_id: string;
          full_name: string;
          phone: string;
        }>(
          `SELECT c.id, c.status, c.rider_id, r.full_name, r.phone
           FROM crash_candidates c
           JOIN rider_medical_profiles r ON r.rider_id = c.rider_id
           WHERE c.id = $1`,
          [candidateId]
        );

        if (res.rowCount === 0) return;
        const row = res.rows[0];
        if (row.status !== 'VERIFYING') return;

        const call = await deps.telephony.placeCrashCheckInCall({
          toPhone: row.phone,
          riderName: row.full_name,
          candidateId: row.id,
          webhookUrl: `${deps.publicBaseUrl.replace(/\/+$/, '')}/api/v1/self/telephony/ivr-webhook`,
        });

        if (call.providerStatus === 'CANCELLED_BY_RIDER') {
          await cancelCrashCandidate(
            deps.pool,
            deps.queue,
            candidateId,
            'Cancelled via IVR check-in',
            'CANCELLED_BY_IVR'
          );
          return;
        }

        const nextDeviceStatus =
          call.providerStatus === 'UNREACHABLE' || call.providerStatus === 'NO_ANSWER'
            ? 'SIGNAL_LOST_POST_IMPACT'
            : 'ONLINE';

        await deps.pool.query(
          `UPDATE crash_candidates
           SET status = 'IVR_CALLED',
               ivr_call_sid = $2,
               ivr_outcome = $3,
               device_status = $4,
               updated_at = NOW()
           WHERE id = $1 AND status = 'VERIFYING'`,
          [candidateId, call.callSid, call.providerStatus, nextDeviceStatus]
        );
        return;
      }

      if (stage === 'AUTO_DISPATCH') {
        await dispatchCandidateToRoadSafety(deps, candidateId);
      }
    },
    {
      connection,
      concurrency: 5,
      stalledInterval: 5_000,
      maxStalledCount: 3,
    }
  );
}
