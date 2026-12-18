import crypto from 'node:crypto';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { computeWebhookSignature } from '../../plugins/webhookAuth.js';
import {
  cancelCrashCandidate,
  dispatchCandidateToRoadSafety,
  registerCrashCandidate,
  type EscalationDeps,
} from './escalationService.js';

// Note: client-supplied delaysMs is explicitly ignored/stripped; timers come strictly from server env.
const CreateCrashCandidateSchema = z.object({
  riderId: z.string().uuid().optional(),
  rideSessionId: z.string().uuid().optional().nullable(),
  triggerType: z.enum(['LAST_GASP', 'CONFIRMED_IMPACT']).default('LAST_GASP'),
  location: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracyM: z.number().positive().optional(),
  }),
  crashScore: z.number().int().min(0).max(100),
  telemetrySummary: z.record(z.unknown()).optional(),
});

const CancelCandidateSchema = z.object({
  reason: z.string().trim().min(1).max(300).default('Rider confirmed safe'),
  autoMotionResumed: z.boolean().optional(),
});

const IvrWebhookSchema = z.object({
  candidateId: z.string().uuid(),
  callSid: z.string().optional(),
  digits: z.string().optional(),
  speechResult: z.string().optional(),
  callStatus: z.enum(['ringing', 'in-progress', 'completed', 'no-answer', 'busy', 'unreachable']).optional(),
});

const SmsInboundSchema = z.object({
  fromPhone: z.string().trim().min(7).max(32).optional(),
  body: z.string().trim().min(10).max(500),
});

/**
 * Parses compact offline SMS crash beacon format:
 * RESQNET1|<riderId>|<lat>,<lng>|<peakG>|<score>|<speedKmh>
 */
export function parseOfflineSmsBeacon(body: string): {
  riderId: string;
  lat: number;
  lng: number;
  peakG: number;
  crashScore: number;
  speedKmh: number;
} | null {
  const parts = body.trim().split('|');
  if (parts.length < 6 || parts[0] !== 'RESQNET1') return null;
  const riderId = parts[1];
  if (!z.string().uuid().safeParse(riderId).success) return null;

  const [latStr, lngStr] = parts[2].split(',');
  const lat = Number(latStr);
  const lng = Number(lngStr);
  const peakG = Number(parts[3]);
  const crashScore = Number(parts[4]);
  const speedKmh = Number(parts[5]);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    !Number.isFinite(crashScore)
  ) {
    return null;
  }

  return {
    riderId,
    lat,
    lng,
    peakG: Number.isFinite(peakG) ? peakG : 0,
    crashScore: Math.max(0, Math.min(100, Math.round(crashScore))),
    speedKmh: Number.isFinite(speedKmh) ? speedKmh : 0,
  };
}

export function registerCrashRoutes(
  app: FastifyInstance,
  deps: EscalationDeps,
  authenticateRider: preHandlerHookHandler,
  verifyWebhookSignature: preHandlerHookHandler
): void {
  app.post(
    '/api/v1/self/crash-candidates',
    { preHandler: [authenticateRider] },
    async (request, reply) => {
      const parsed = CreateCrashCandidateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      }

      const authRiderId = request.rider!.userId;
      const input = parsed.data;
      if (input.riderId && input.riderId !== authRiderId) {
        return reply.status(403).send({ error: 'FORBIDDEN', message: 'Cannot report crash for another rider' });
      }

      if (input.rideSessionId) {
        const rideCheck = await deps.pool.query<{ rider_id: string }>(
          `SELECT rider_id FROM ride_sessions WHERE id = $1`,
          [input.rideSessionId]
        );
        if (rideCheck.rowCount === 0) {
          return reply.status(404).send({ error: 'RIDE_NOT_FOUND' });
        }
        if (rideCheck.rows[0].rider_id !== authRiderId) {
          return reply.status(403).send({ error: 'FORBIDDEN', message: 'Cannot link another rider session' });
        }
      }

      try {
        const created = await registerCrashCandidate({
          pool: deps.pool,
          queue: deps.queue,
          riderId: authRiderId,
          rideSessionId: input.rideSessionId ?? null,
          triggerType: input.triggerType,
          location: input.location,
          crashScore: input.crashScore,
          telemetrySummary: input.telemetrySummary,
          ivrDelayMs: deps.ivrDelayMs,
          dispatchDelayMs: deps.dispatchDelayMs,
          dispatchRetryDelayMs: deps.dispatchRetryDelayMs,
        });

        return reply.status(created.merged ? 200 : 201).send(created);
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'RIDER_PROFILE_NOT_FOUND') {
          return reply.status(404).send({ error: 'RIDER_PROFILE_NOT_FOUND' });
        }
        throw err;
      }
    }
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/self/crash-candidates/:id',
    { preHandler: [authenticateRider] },
    async (request, reply) => {
      const idCheck = z.string().uuid().safeParse(request.params.id);
      if (!idCheck.success) {
        return reply.status(400).send({ error: 'INVALID_CANDIDATE_ID' });
      }

      const res = await deps.pool.query<{
        id: string;
        rider_id: string;
        ride_session_id: string | null;
        trigger_type: string;
        status: string;
        crash_score: number;
        lat: number;
        lng: number;
        cancel_reason: string | null;
        ivr_call_sid: string | null;
        ivr_outcome: string | null;
        road_safety_incident_id: string | null;
        device_status: string;
        deadline_at: string;
        created_at: string;
        dispatched_at: string | null;
      }>(
        `SELECT id, rider_id, ride_session_id, trigger_type, status, crash_score,
                lat, lng, cancel_reason, ivr_call_sid, ivr_outcome,
                road_safety_incident_id, device_status, deadline_at, created_at, dispatched_at
         FROM crash_candidates
         WHERE id = $1`,
        [idCheck.data]
      );

      if (res.rowCount === 0) {
        return reply.status(404).send({ error: 'CANDIDATE_NOT_FOUND' });
      }

      const row = res.rows[0];
      if (row.rider_id !== request.rider!.userId) {
        return reply.status(403).send({ error: 'FORBIDDEN', message: 'Cannot access another rider candidate' });
      }

      return reply.status(200).send({
        candidateId: row.id,
        riderId: row.rider_id,
        rideSessionId: row.ride_session_id,
        triggerType: row.trigger_type,
        status: row.status,
        crashScore: row.crash_score,
        location: { lat: row.lat, lng: row.lng },
        cancelReason: row.cancel_reason,
        ivrCallSid: row.ivr_call_sid,
        ivrOutcome: row.ivr_outcome,
        roadSafetyIncidentId: row.road_safety_incident_id,
        deviceStatus: row.device_status,
        deadlineAt: row.deadline_at,
        createdAt: row.created_at,
        dispatchedAt: row.dispatched_at,
      });
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/self/crash-candidates/:id/cancel',
    { preHandler: [authenticateRider] },
    async (request, reply) => {
      const idCheck = z.string().uuid().safeParse(request.params.id);
      if (!idCheck.success) {
        return reply.status(400).send({ error: 'INVALID_CANDIDATE_ID' });
      }
      const parsed = CancelCandidateSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      }

      const ownerCheck = await deps.pool.query<{ rider_id: string }>(
        `SELECT rider_id FROM crash_candidates WHERE id = $1`,
        [idCheck.data]
      );
      if (ownerCheck.rowCount === 0) {
        return reply.status(404).send({ error: 'CANDIDATE_NOT_FOUND' });
      }
      if (ownerCheck.rows[0].rider_id !== request.rider!.userId) {
        return reply.status(403).send({ error: 'FORBIDDEN', message: 'Cannot cancel another rider crash candidate' });
      }

      const nextStatus = parsed.data.autoMotionResumed
        ? 'CANCELLED_MOTION_RESUMED'
        : 'CANCELLED_BY_RIDER';

      const result = await cancelCrashCandidate(
        deps.pool,
        deps.queue,
        idCheck.data,
        parsed.data.reason,
        nextStatus
      );

      return reply.status(200).send(result);
    }
  );

  // One-tap confirmation endpoint for Emergency Contacts (authenticated via cryptographic confirm_token)
  app.post<{
    Params: { id: string };
    Querystring: { token?: string };
    Body: { token?: string } | undefined;
  }>('/api/v1/self/crash-candidates/:id/confirm-dispatch', async (request, reply) => {
    const idCheck = z.string().uuid().safeParse(request.params.id);
    if (!idCheck.success) {
      return reply.status(400).send({ error: 'INVALID_CANDIDATE_ID' });
    }

    const token = request.query?.token ?? request.body?.token;
    if (!token) {
      return reply.status(401).send({ error: 'CONFIRM_TOKEN_REQUIRED' });
    }

    const candCheck = await deps.pool.query<{ confirm_token: string | null }>(
      `SELECT confirm_token FROM crash_candidates WHERE id = $1`,
      [idCheck.data]
    );
    if (candCheck.rowCount === 0) {
      return reply.status(404).send({ error: 'CANDIDATE_NOT_FOUND' });
    }
    const storedToken = candCheck.rows[0].confirm_token;
    if (!storedToken || storedToken.length !== token.length) {
      return reply.status(403).send({ error: 'INVALID_CONFIRM_TOKEN' });
    }
    if (!crypto.timingSafeEqual(Buffer.from(storedToken), Buffer.from(token))) {
      return reply.status(403).send({ error: 'INVALID_CONFIRM_TOKEN' });
    }

    const dispatched = await dispatchCandidateToRoadSafety(
      deps,
      idCheck.data,
      'CONTACT_CONFIRMED_SIGNAL_LOST'
    );
    return reply.status(200).send(dispatched);
  });

  app.post(
    '/api/v1/self/telephony/ivr-webhook',
    { preHandler: [verifyWebhookSignature] },
    async (request, reply) => {
      const parsed = IvrWebhookSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      }

      const { candidateId, callSid, digits, speechResult, callStatus } = parsed.data;
      const headerEventId = request.headers['x-webhook-event-id'];
      const eventKey =
        typeof headerEventId === 'string' && headerEventId.trim().length > 0
          ? `ivr:${headerEventId.trim()}`
          : `ivr:${candidateId}:${callSid ?? ''}:${digits ?? ''}:${speechResult ?? ''}:${callStatus ?? ''}`;

      const claimEvent = await deps.pool.query<{ response_json: Record<string, unknown> }>(
        `INSERT INTO processed_webhook_events (event_key, endpoint)
         VALUES ($1, 'ivr-webhook')
         ON CONFLICT (event_key) DO NOTHING
         RETURNING response_json`,
        [eventKey]
      );

      if (claimEvent.rowCount === 0) {
        const prev = await deps.pool.query<{ response_json: Record<string, unknown> }>(
          `SELECT response_json FROM processed_webhook_events WHERE event_key = $1`,
          [eventKey]
        );
        return reply.status(200).send({
          duplicate: true,
          ...(prev.rows[0]?.response_json ?? { action: 'NOOP', candidateId }),
        });
      }

      const isSafeConfirmation =
        digits === '1' ||
        (typeof speechResult === 'string' && /\b(ok|okay|safe|fine)\b/i.test(speechResult));

      let responseBody: Record<string, unknown>;
      if (isSafeConfirmation) {
        const result = await cancelCrashCandidate(
          deps.pool,
          deps.queue,
          candidateId,
          `IVR confirmation (${digits ? `DTMF ${digits}` : speechResult})`,
          'CANCELLED_BY_IVR'
        );
        responseBody = { action: 'CANCELLED', ...result };
      } else if (callStatus === 'no-answer' || callStatus === 'busy' || callStatus === 'unreachable') {
        await deps.pool.query(
          `UPDATE crash_candidates
           SET ivr_outcome = $2,
               device_status = 'SIGNAL_LOST_POST_IMPACT',
               updated_at = NOW()
           WHERE id = $1`,
          [candidateId, callStatus.toUpperCase()]
        );
        responseBody = { action: 'MARKED_UNREACHABLE', candidateId };
      } else {
        responseBody = { action: 'NOOP', candidateId };
      }

      await deps.pool.query(
        `UPDATE processed_webhook_events SET response_json = $2::jsonb WHERE event_key = $1`,
        [eventKey, JSON.stringify(responseBody)]
      );

      return reply.status(200).send(responseBody);
    }
  );

  app.post(
    '/api/v1/self/sms-fallback/inbound',
    { preHandler: [verifyWebhookSignature] },
    async (request, reply) => {
      const parsed = SmsInboundSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
      }

      const beacon = parseOfflineSmsBeacon(parsed.data.body);
      if (!beacon) {
        return reply.status(400).send({ error: 'INVALID_SMS_BEACON_FORMAT' });
      }

      const headerEventId = request.headers['x-webhook-event-id'];
      const bodyHash = crypto.createHash('sha256').update(parsed.data.body).digest('hex');
      const eventKey =
        typeof headerEventId === 'string' && headerEventId.trim().length > 0
          ? `sms:${headerEventId.trim()}`
          : `sms:${bodyHash}`;

      const claimEvent = await deps.pool.query<{ response_json: Record<string, unknown> }>(
        `INSERT INTO processed_webhook_events (event_key, endpoint)
         VALUES ($1, 'sms-fallback')
         ON CONFLICT (event_key) DO NOTHING
         RETURNING response_json`,
        [eventKey]
      );

      if (claimEvent.rowCount === 0) {
        const prev = await deps.pool.query<{ response_json: Record<string, unknown> }>(
          `SELECT response_json FROM processed_webhook_events WHERE event_key = $1`,
          [eventKey]
        );
        return reply.status(200).send({
          duplicate: true,
          ...(prev.rows[0]?.response_json ?? {}),
        });
      }

      try {
        const created = await registerCrashCandidate({
          pool: deps.pool,
          queue: deps.queue,
          riderId: beacon.riderId,
          triggerType: 'OFFLINE_SMS',
          location: { lat: beacon.lat, lng: beacon.lng },
          crashScore: beacon.crashScore,
          telemetrySummary: {
            peakG: beacon.peakG,
            speedKmh: beacon.speedKmh,
            fromPhone: parsed.data.fromPhone ?? null,
            source: 'OFFLINE_SMS',
          },
          ivrDelayMs: deps.ivrDelayMs,
          dispatchDelayMs: deps.dispatchDelayMs,
          dispatchRetryDelayMs: deps.dispatchRetryDelayMs,
        });

        const responseBody = {
          candidateId: created.candidateId,
          triggerType: 'OFFLINE_SMS',
          status: created.status,
          deadlineAt: created.deadlineAt,
          merged: created.merged,
        };

        await deps.pool.query(
          `UPDATE processed_webhook_events SET response_json = $2::jsonb WHERE event_key = $1`,
          [eventKey, JSON.stringify(responseBody)]
        );

        return reply.status(created.merged ? 200 : 201).send(responseBody);
      } catch (err: unknown) {
        await deps.pool
          .query(`DELETE FROM processed_webhook_events WHERE event_key = $1`, [eventKey])
          .catch(() => undefined);

        if (err instanceof Error && err.message === 'RIDER_PROFILE_NOT_FOUND') {
          return reply.status(404).send({ error: 'RIDER_PROFILE_NOT_FOUND' });
        }
        throw err;
      }
    }
  );

  // Non-production developer simulator proxy routes (authenticated by Rider JWT):
  // Signs webhook payloads server-side with WEBHOOK_SIGNING_SECRET so no secret ever ships to frontend bundles.
  if (deps.nodeEnv !== 'production') {
    app.post(
      '/api/v1/self/dev/simulate-ivr',
      { preHandler: [authenticateRider] },
      async (request, reply) => {
        const parsed = IvrWebhookSchema.safeParse(request.body);
        if (!parsed.success) {
          return reply.status(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
        }

        const ownerCheck = await deps.pool.query<{ rider_id: string }>(
          `SELECT rider_id FROM crash_candidates WHERE id = $1`,
          [parsed.data.candidateId]
        );
        if (ownerCheck.rowCount === 0) {
          return reply.status(404).send({ error: 'CANDIDATE_NOT_FOUND' });
        }
        if (ownerCheck.rows[0].rider_id !== request.rider!.userId) {
          return reply.status(403).send({ error: 'FORBIDDEN' });
        }

        const rawBody = JSON.stringify(parsed.data);
        const ts = Math.floor(Date.now() / 1000).toString();
        const sig = computeWebhookSignature(deps.webhookSigningSecret, ts, rawBody);

        const injected = await app.inject({
          method: 'POST',
          url: '/api/v1/self/telephony/ivr-webhook',
          headers: {
            'content-type': 'application/json',
            'x-webhook-timestamp': ts,
            'x-webhook-signature': sig,
          },
          payload: rawBody,
        });

        return reply.status(injected.statusCode).send(injected.json());
      }
    );

    app.post(
      '/api/v1/self/dev/simulate-sms-beacon',
      { preHandler: [authenticateRider] },
      async (request, reply) => {
        const parsed = SmsInboundSchema.safeParse(request.body);
        if (!parsed.success) {
          return reply.status(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
        }

        const beacon = parseOfflineSmsBeacon(parsed.data.body);
        if (!beacon) {
          return reply.status(400).send({ error: 'INVALID_SMS_BEACON_FORMAT' });
        }
        if (beacon.riderId !== request.rider!.userId) {
          return reply.status(403).send({ error: 'FORBIDDEN' });
        }

        const rawBody = JSON.stringify(parsed.data);
        const ts = Math.floor(Date.now() / 1000).toString();
        const sig = computeWebhookSignature(deps.webhookSigningSecret, ts, rawBody);

        const injected = await app.inject({
          method: 'POST',
          url: '/api/v1/self/sms-fallback/inbound',
          headers: {
            'content-type': 'application/json',
            'x-webhook-timestamp': ts,
            'x-webhook-signature': sig,
          },
          payload: rawBody,
        });

        return reply.status(injected.statusCode).send(injected.json());
      }
    );
  }
}
