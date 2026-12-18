import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

const StartRideSchema = z.object({
  riderId: z.string().uuid().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speedKmh: z.number().min(0).max(350).default(0),
  batteryPct: z.number().int().min(0).max(100).default(100),
});

const HeartbeatSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speedKmh: z.number().min(0).max(350),
  batteryPct: z.number().int().min(0).max(100).default(100),
});

export function registerRideRoutes(
  app: FastifyInstance,
  pool: Pool,
  authenticateRider: preHandlerHookHandler
): void {
  app.post(
    '/api/v1/self/rides/start',
    { preHandler: [authenticateRider] },
    async (request, reply) => {
      const parsed = StartRideSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      }

      const authRiderId = request.rider!.userId;
      const { riderId, latitude, longitude, speedKmh, batteryPct } = parsed.data;
      if (riderId && riderId !== authRiderId) {
        return reply.status(403).send({ error: 'FORBIDDEN', message: 'Cannot start ride for another rider' });
      }

      const riderExists = await pool.query(
        `SELECT 1 FROM rider_medical_profiles WHERE rider_id = $1`,
        [authRiderId]
      );
      if (riderExists.rowCount === 0) {
        return reply.status(404).send({ error: 'RIDER_PROFILE_NOT_FOUND' });
      }

      const inserted = await pool.query<{
        id: string;
        status: string;
        started_at: string;
      }>(
        `INSERT INTO ride_sessions (
           rider_id, status, last_lat, last_lng, last_speed_kmh, last_battery_pct, last_heartbeat_at
         )
         VALUES ($1, 'ACTIVE', $2, $3, $4, $5, NOW())
         RETURNING id, status, started_at`,
        [authRiderId, latitude, longitude, speedKmh, batteryPct]
      );

      const row = inserted.rows[0];
      return reply.status(201).send({
        rideSessionId: row.id,
        riderId: authRiderId,
        status: row.status,
        startedAt: row.started_at,
      });
    }
  );

  app.put<{ Params: { id: string } }>(
    '/api/v1/self/rides/:id/heartbeat',
    { preHandler: [authenticateRider] },
    async (request, reply) => {
      const idCheck = z.string().uuid().safeParse(request.params.id);
      if (!idCheck.success) {
        return reply.status(400).send({ error: 'INVALID_RIDE_ID' });
      }
      const parsed = HeartbeatSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      }

      const authRiderId = request.rider!.userId;
      const { latitude, longitude, speedKmh, batteryPct } = parsed.data;
      const updated = await pool.query<{
        id: string;
        rider_id: string;
        status: string;
        last_heartbeat_at: string;
      }>(
        `UPDATE ride_sessions
         SET last_lat = $2,
             last_lng = $3,
             last_speed_kmh = $4,
             last_battery_pct = $5,
             last_heartbeat_at = NOW()
         WHERE id = $1
           AND rider_id = $6
           AND status = 'ACTIVE'
         RETURNING id, rider_id, status, last_heartbeat_at`,
        [idCheck.data, latitude, longitude, speedKmh, batteryPct, authRiderId]
      );

      if (updated.rowCount === 0) {
        const ownerCheck = await pool.query<{ rider_id: string; status: string }>(
          `SELECT rider_id, status FROM ride_sessions WHERE id = $1`,
          [idCheck.data]
        );
        if ((ownerCheck.rowCount ?? 0) > 0 && ownerCheck.rows[0].rider_id !== authRiderId) {
          return reply.status(403).send({ error: 'FORBIDDEN', message: 'Cannot update another rider session' });
        }
        return reply.status(404).send({ error: 'ACTIVE_RIDE_NOT_FOUND' });
      }

      return reply.status(200).send({
        rideSessionId: updated.rows[0].id,
        status: updated.rows[0].status,
        lastHeartbeatAt: updated.rows[0].last_heartbeat_at,
      });
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/self/rides/:id/end',
    { preHandler: [authenticateRider] },
    async (request, reply) => {
      const idCheck = z.string().uuid().safeParse(request.params.id);
      if (!idCheck.success) {
        return reply.status(400).send({ error: 'INVALID_RIDE_ID' });
      }

      const authRiderId = request.rider!.userId;
      const updated = await pool.query<{
        id: string;
        status: string;
        ended_at: string;
      }>(
        `UPDATE ride_sessions
         SET status = 'ENDED',
             ended_at = NOW()
         WHERE id = $1
           AND rider_id = $2
           AND status IN ('ACTIVE', 'CRASH_SUSPECTED')
         RETURNING id, status, ended_at`,
        [idCheck.data, authRiderId]
      );

      if (updated.rowCount === 0) {
        const ownerCheck = await pool.query<{ rider_id: string }>(
          `SELECT rider_id FROM ride_sessions WHERE id = $1`,
          [idCheck.data]
        );
        if ((ownerCheck.rowCount ?? 0) > 0 && ownerCheck.rows[0].rider_id !== authRiderId) {
          return reply.status(403).send({ error: 'FORBIDDEN', message: 'Cannot end another rider session' });
        }
        return reply.status(404).send({ error: 'RIDE_NOT_FOUND' });
      }

      return reply.status(200).send({
        rideSessionId: updated.rows[0].id,
        status: updated.rows[0].status,
        endedAt: updated.rows[0].ended_at,
      });
    }
  );
}
