import crypto from 'node:crypto';
import type { Pool } from 'pg';
import type { FastifyBaseLogger } from 'fastify';
import type { TelephonyProvider } from '../telephony/telephonyProvider.js';

const DEADMAN_LOCK_KEY = 42002;

export interface DeadManSweepResult {
  acquiredLock: boolean;
  checkedCount: number;
  suppressedInTunnelCount: number;
  alertedCandidates: Array<{
    candidateId: string;
    rideSessionId: string;
    riderId: string;
    confirmToken: string;
  }>;
}

export interface DeadManDeps {
  pool: Pool;
  telephony: TelephonyProvider;
  publicBaseUrl: string;
  staleMs: number;
  minSpeedKmh: number;
  minBatteryPct: number;
  logger?: FastifyBaseLogger;
}

/**
 * Sweeps active high-speed rides whose telemetry abruptly disappeared.
 * Guarded by a session-bound PostgreSQL advisory lock so concurrent replicas
 * never double-trigger candidates or duplicate IVR/SMS alerts.
 */
export async function runDeadManSweep(deps: DeadManDeps): Promise<DeadManSweepResult> {
  const lockClient = await deps.pool.connect();
  let lockAcquired = false;

  try {
    const lockRes = await lockClient.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [DEADMAN_LOCK_KEY]
    );
    lockAcquired = lockRes.rows[0]?.locked === true;

    if (!lockAcquired) {
      return {
        acquiredLock: false,
        checkedCount: 0,
        suppressedInTunnelCount: 0,
        alertedCandidates: [],
      };
    }

    const staleRes = await deps.pool.query<{
      ride_session_id: string;
      rider_id: string;
      last_lat: number;
      last_lng: number;
      last_speed_kmh: number;
      last_battery_pct: number;
      full_name: string;
      phone: string;
      vehicle_plate: string;
      in_tunnel: boolean;
    }>(
      `SELECT
         rs.id AS ride_session_id,
         rs.rider_id,
         rs.last_lat,
         rs.last_lng,
         rs.last_speed_kmh,
         rs.last_battery_pct,
         r.full_name,
         r.phone,
         r.vehicle_plate,
         EXISTS (
           SELECT 1 FROM tunnel_deadzones tz
           WHERE ST_Intersects(
             tz.boundary,
             ST_SetSRID(ST_MakePoint(rs.last_lng, rs.last_lat), 4326)::geography
           )
         ) AS in_tunnel
       FROM ride_sessions rs
       JOIN rider_medical_profiles r ON r.rider_id = rs.rider_id
       WHERE rs.status = 'ACTIVE'
         AND rs.last_speed_kmh > $1
         AND rs.last_battery_pct > $2
         AND rs.last_heartbeat_at < NOW() - ($3::text || ' milliseconds')::interval
         AND NOT EXISTS (
           SELECT 1 FROM crash_candidates cc
           WHERE (cc.ride_session_id = rs.id OR cc.rider_id = rs.rider_id)
             AND cc.status IN ('VERIFYING', 'IVR_CALLED', 'SILENT_CONTACT_ALERTED', 'DISPATCHING', 'DISPATCHED')
         )`,
      [deps.minSpeedKmh, deps.minBatteryPct, String(deps.staleMs)]
    );

    let suppressedInTunnelCount = 0;
    const alertedCandidates: DeadManSweepResult['alertedCandidates'] = [];

    for (const row of staleRes.rows) {
      if (row.in_tunnel) {
        suppressedInTunnelCount++;
        deps.logger?.info(
          { rideSessionId: row.ride_session_id },
          'Dead-man trigger suppressed inside mapped tunnel deadzone'
        );
        continue;
      }

      const confirmToken = crypto.randomBytes(16).toString('hex');

      const txClient = await deps.pool.connect();
      let candidateId: string | null = null;
      try {
        await txClient.query('BEGIN');

        const lockRide = await txClient.query<{ id: string }>(
          `UPDATE ride_sessions
           SET status = 'SIGNAL_LOST'
           WHERE id = $1 AND status = 'ACTIVE'
           RETURNING id`,
          [row.ride_session_id]
        );

        if (lockRide.rowCount === 0) {
          await txClient.query('ROLLBACK');
          continue;
        }

        const candInsert = await txClient.query<{ id: string }>(
          `INSERT INTO crash_candidates (
             rider_id, ride_session_id, trigger_type, status, crash_score,
             location, lat, lng, telemetry_summary, confirm_token, device_status
           )
           VALUES (
             $1, $2, 'DEAD_MAN_SWITCH', 'SILENT_CONTACT_ALERTED', 75,
             ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography, $3, $4, $5::jsonb, $6, 'SIGNAL_LOST_HIGH_SPEED'
           )
           ON CONFLICT (rider_id)
             WHERE status IN ('VERIFYING', 'IVR_CALLED', 'SILENT_CONTACT_ALERTED', 'DISPATCHING')
           DO NOTHING
           RETURNING id`,
          [
            row.rider_id,
            row.ride_session_id,
            row.last_lat,
            row.last_lng,
            JSON.stringify({
              lastSpeedKmh: row.last_speed_kmh,
              lastBatteryPct: row.last_battery_pct,
            }),
            confirmToken,
          ]
        );

        if (candInsert.rowCount === 0) {
          await txClient.query('ROLLBACK');
          continue;
        }

        candidateId = candInsert.rows[0].id;
        await txClient.query('COMMIT');
      } catch (err) {
        await txClient.query('ROLLBACK');
        throw err;
      } finally {
        txClient.release();
      }

      if (!candidateId) continue;

      const ivr = await deps.telephony.placeCrashCheckInCall({
        toPhone: row.phone,
        riderName: row.full_name,
        candidateId,
        webhookUrl: `${deps.publicBaseUrl.replace(/\/+$/, '')}/api/v1/self/telephony/ivr-webhook`,
      });

      await deps.pool.query(
        `UPDATE crash_candidates
         SET ivr_call_sid = $2, ivr_outcome = $3, updated_at = NOW()
         WHERE id = $1`,
        [candidateId, ivr.callSid, ivr.providerStatus]
      );

      const confirmUrl = `${deps.publicBaseUrl.replace(/\/+$/, '')}/api/v1/self/crash-candidates/${candidateId}/confirm-dispatch?token=${confirmToken}`;

      const contacts = await deps.pool.query<{ phone: string }>(
        `SELECT phone FROM emergency_contacts WHERE rider_id = $1 ORDER BY priority ASC`,
        [row.rider_id]
      );

      for (const c of contacts.rows) {
        await deps.telephony.sendEmergencySms({
          toPhone: c.phone,
          message: `RESQNET SIGNAL LOST ALERT: ${row.full_name} (${row.vehicle_plate || 'Vehicle'}) went offline at ${row.last_speed_kmh.toFixed(0)} km/h. Last pin: https://maps.google.com/?q=${row.last_lat},${row.last_lng}. Tap to confirm & dispatch ambulance: ${confirmUrl}`,
        });
      }

      alertedCandidates.push({
        candidateId,
        rideSessionId: row.ride_session_id,
        riderId: row.rider_id,
        confirmToken,
      });
    }

    return {
      acquiredLock: true,
      checkedCount: staleRes.rowCount ?? 0,
      suppressedInTunnelCount,
      alertedCandidates,
    };
  } finally {
    if (lockAcquired) {
      await lockClient.query('SELECT pg_advisory_unlock($1)', [DEADMAN_LOCK_KEY]).catch(() => undefined);
    }
    lockClient.release();
  }
}
