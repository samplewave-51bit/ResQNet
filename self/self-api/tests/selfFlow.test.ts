import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSelfApp, type SelfAppContext } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { computeWebhookSignature } from '../src/plugins/webhookAuth.js';
import { signRiderJwt } from '../src/plugins/auth.js';
import { MockTelephonyProvider } from '../src/modules/telephony/telephonyProvider.js';
import { runDeadManSweep } from '../src/modules/rides/deadManWorker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://roadsafety:roadsafety_test_password@localhost:5433/roadsafety_test';
const TEST_REDIS_URL = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';
const TEST_JWT_SECRET = 'test-self-rider-jwt-secret-min-32-chars-ok';
const TEST_WEBHOOK_SECRET = 'test-self-webhook-hmac-secret-min-32-ok';

interface CapturedDispatch {
  url: string;
  idempotencyKey: string | null;
  body: {
    location: { latitude: number; longitude: number };
    severityEstimate: string;
    bystanderPhoneTemp?: string;
    optionalDetails?: {
      notes?: string;
      landmarkDescription?: string;
      victimsUnconscious?: boolean;
      sensitiveMedicalProfile?: {
        riderName: string;
        bloodGroup: string;
        allergies: string;
        medicalConditions: string;
        vehicleType: string;
        vehiclePlate: string;
      };
    };
  };
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function signWebhookHeaders(rawBody: string, eventId?: string) {
  const ts = Math.floor(Date.now() / 1000).toString();
  const sig = computeWebhookSignature(TEST_WEBHOOK_SECRET, ts, rawBody);
  return {
    'content-type': 'application/json',
    'x-webhook-timestamp': ts,
    'x-webhook-signature': sig,
    ...(eventId ? { 'x-webhook-event-id': eventId } : {}),
  };
}

describe('self-api end-to-end crash escalation & Dead-Man Switch', () => {
  let ctx: SelfAppContext;
  let mockTelephony: MockTelephonyProvider;
  const capturedDispatches: CapturedDispatch[] = [];

  const mockBridgeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const rawBody = typeof init?.body === 'string' ? init.body : '{}';
    const headers = new Headers(init?.headers);
    capturedDispatches.push({
      url,
      idempotencyKey: headers.get('x-idempotency-key'),
      body: JSON.parse(rawBody),
    });

    return new Response(
      JSON.stringify({
        incidentId: crypto.randomUUID(),
        status: 'ALERTING',
        gridId: '8861892e3ffffff',
        bystanderToken: 'mock-bystander-jwt',
        reportedAt: new Date().toISOString(),
        alertedAmbulanceCount: 2,
        alertedProfessionalCount: 1,
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } }
    );
  };

  beforeAll(async () => {
    mockTelephony = new MockTelephonyProvider();
    const env = loadEnv({
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DB_URL,
      REDIS_URL: TEST_REDIS_URL,
      ROAD_SAFETY_API_URL: 'http://127.0.0.1:3000',
      PUBLIC_BASE_URL: 'http://127.0.0.1:3001',
      RIDER_JWT_SECRET: TEST_JWT_SECRET,
      WEBHOOK_SIGNING_SECRET: TEST_WEBHOOK_SECRET,
      IVR_DELAY_MS: '180',
      DISPATCH_DELAY_MS: '500',
      DISPATCH_RETRY_DELAY_MS: '150',
      DEADMAN_TIMEOUT_MS: '1000',
    });

    ctx = await buildSelfApp({
      env,
      telephony: mockTelephony,
      fetchImpl: mockBridgeFetch,
      startWorkers: true,
    });

    const m1 = await fs.readFile(
      path.resolve(__dirname, '../migrations/001_self_schema.sql'),
      'utf8'
    );
    const m2 = await fs.readFile(
      path.resolve(__dirname, '../migrations/002_concurrency_and_hardening.sql'),
      'utf8'
    );
    await ctx.pool.query(m1);
    await ctx.pool.query(m2);
    await ctx.queue.obliterate({ force: true }).catch(() => undefined);
  });

  beforeEach(async () => {
    capturedDispatches.length = 0;
    mockTelephony.reset();
    await ctx.pool.query(
      'TRUNCATE processed_webhook_events, crash_candidates, ride_sessions, emergency_contacts, rider_medical_profiles CASCADE'
    );
  });

  afterAll(async () => {
    if (ctx) {
      await ctx.closeAll();
    }
  });

  async function seedRider() {
    const reg = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/self/auth/register',
      payload: { fullName: 'Arjun Verma', phone: '+919900112233' },
    });
    expect(reg.statusCode).toBe(201);
    const { riderId, accessToken } = reg.json() as { riderId: string; accessToken: string };

    const resp = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/self/profile',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        fullName: 'Arjun Verma',
        phone: '+919900112233',
        bloodGroup: 'O+',
        allergies: 'Penicillin',
        medicalConditions: 'Asthma',
        vehicleType: 'TWO_WHEELER',
        vehiclePlate: 'KA-01-XY-9090',
        emergencyContacts: [
          {
            name: 'Priya Verma',
            phone: '+919900445566',
            relationship: 'Sister',
            priority: 1,
          },
        ],
      },
    });
    expect(resp.statusCode).toBe(200);
    return { riderId, token: accessToken };
  }

  it('Path A: rider cancels in-app before 15s/45s timers -> zero IVR calls and zero dispatch', async () => {
    const { riderId, token } = await seedRider();

    const candResp = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/self/crash-candidates',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        riderId,
        triggerType: 'CONFIRMED_IMPACT',
        location: { lat: 12.9716, lng: 77.5946 },
        crashScore: 88,
      },
    });
    expect(candResp.statusCode).toBe(201);
    const { candidateId } = candResp.json() as { candidateId: string };

    const cancelResp = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/self/crash-candidates/${candidateId}/cancel`,
      headers: { authorization: `Bearer ${token}` },
      payload: { reason: 'Rider slid OK slider' },
    });
    expect(cancelResp.statusCode).toBe(200);
    expect(cancelResp.json().cancelled).toBe(true);
    expect(cancelResp.json().status).toBe('CANCELLED_BY_RIDER');

    await waitMs(700);

    expect(mockTelephony.calls.length).toBe(0);
    expect(capturedDispatches.length).toBe(0);
  });

  it('Path A2: rider confirms safe on signed IVR webhook -> cancels and prevents auto-dispatch', async () => {
    const { riderId, token } = await seedRider();

    const candResp = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/self/crash-candidates',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        riderId,
        triggerType: 'LAST_GASP',
        location: { lat: 12.9716, lng: 77.5946 },
        crashScore: 76,
      },
    });
    const { candidateId } = candResp.json() as { candidateId: string };

    await waitMs(320);
    expect(mockTelephony.calls.length).toBe(1);

    const payloadStr = JSON.stringify({ candidateId, digits: '1' });
    const webhookResp = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/self/telephony/ivr-webhook',
      headers: signWebhookHeaders(payloadStr, `evt-${candidateId}`),
      payload: payloadStr,
    });
    expect(webhookResp.statusCode).toBe(200);
    expect(webhookResp.json().action).toBe('CANCELLED');

    await waitMs(450);
    expect(capturedDispatches.length).toBe(0);

    const getResp = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/self/crash-candidates/${candidateId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(getResp.json().status).toBe('CANCELLED_BY_IVR');
  });

  it('Path B: phone shatters after Last-Gasp & IVR is UNREACHABLE -> auto-dispatches with isolated Medical ID', async () => {
    const { riderId, token } = await seedRider();
    mockTelephony.setNextCallOutcome('UNREACHABLE');

    const candResp = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/self/crash-candidates',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        riderId,
        triggerType: 'LAST_GASP',
        location: { lat: 12.9352, lng: 77.6245, accuracyM: 8 },
        crashScore: 92,
      },
    });
    const { candidateId } = candResp.json() as { candidateId: string };

    await waitMs(800);

    expect(mockTelephony.calls.length).toBe(1);
    expect(capturedDispatches.length).toBe(1);
    const dispatch = capturedDispatches[0];
    expect(dispatch.url).toBe('http://127.0.0.1:3000/api/v1/incidents');
    expect(dispatch.idempotencyKey).toBe(`self-candidate:${candidateId}`);
    expect(dispatch.body.severityEstimate).toBe('CRITICAL');
    expect(dispatch.body.optionalDetails?.notes).not.toContain('Arjun Verma');
    expect(dispatch.body.optionalDetails?.notes).not.toContain('O+');
    expect(dispatch.body.optionalDetails?.sensitiveMedicalProfile?.bloodGroup).toBe('O+');
    expect(dispatch.body.optionalDetails?.sensitiveMedicalProfile?.allergies).toBe('Penicillin');
    expect(dispatch.body.optionalDetails?.sensitiveMedicalProfile?.vehiclePlate).toBe('KA-01-XY-9090');
    expect(mockTelephony.smsMessages.length).toBe(1);

    const statusResp = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/self/crash-candidates/${candidateId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(statusResp.json().status).toBe('DISPATCHED');
    expect(statusResp.json().deviceStatus).toBe('SIGNAL_LOST_POST_IMPACT');
  });

  it('Path C: Dead-Man Switch suppresses inside tunnel deadzone, alerts contacts outside, dispatches on 1-tap confirm', async () => {
    const { riderId, token } = await seedRider();

    const tunnelRide = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/self/rides/start',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        riderId,
        latitude: 12.958,
        longitude: 77.666,
        speedKmh: 62,
        batteryPct: 80,
      },
    });
    const tunnelRideId = tunnelRide.json().rideSessionId as string;
    await ctx.pool.query(
      `UPDATE ride_sessions SET last_heartbeat_at = NOW() - INTERVAL '30 seconds' WHERE id = $1`,
      [tunnelRideId]
    );

    const tunnelSweep = await runDeadManSweep({
      pool: ctx.pool,
      telephony: mockTelephony,
      publicBaseUrl: 'http://127.0.0.1:3001',
      staleMs: 18_000,
      minSpeedKmh: 40,
      minBatteryPct: 10,
    });
    expect(tunnelSweep.suppressedInTunnelCount).toBe(1);
    expect(tunnelSweep.alertedCandidates.length).toBe(0);
    expect(capturedDispatches.length).toBe(0);

    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/self/rides/${tunnelRideId}/end`,
      headers: { authorization: `Bearer ${token}` },
    });

    const highwayRide = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/self/rides/start',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        riderId,
        latitude: 12.9121,
        longitude: 77.6446,
        speedKmh: 68,
        batteryPct: 75,
      },
    });
    const highwayRideId = highwayRide.json().rideSessionId as string;
    await ctx.pool.query(
      `UPDATE ride_sessions SET last_heartbeat_at = NOW() - INTERVAL '30 seconds' WHERE id = $1`,
      [highwayRideId]
    );

    const highwaySweep = await runDeadManSweep({
      pool: ctx.pool,
      telephony: mockTelephony,
      publicBaseUrl: 'http://127.0.0.1:3001',
      staleMs: 18_000,
      minSpeedKmh: 40,
      minBatteryPct: 10,
    });
    expect(highwaySweep.alertedCandidates.length).toBe(1);
    expect(capturedDispatches.length).toBe(0);
    expect(mockTelephony.calls.length).toBe(1);
    expect(mockTelephony.smsMessages.length).toBe(1);

    const { candidateId, confirmToken } = highwaySweep.alertedCandidates[0];
    const confirmResp = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/self/crash-candidates/${candidateId}/confirm-dispatch?token=${confirmToken}`,
    });
    expect(confirmResp.statusCode).toBe(200);
    expect(confirmResp.json().dispatched).toBe(true);
    expect(capturedDispatches.length).toBe(1);
  });

  it('Offline SMS crash beacon verifies HMAC signature and dispatches via BullMQ pipeline', async () => {
    const { riderId } = await seedRider();

    const payloadStr = JSON.stringify({
      fromPhone: '+919900112233',
      body: `RESQNET1|${riderId}|12.9716,77.5946|11.4|90|65`,
    });

    const smsResp = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/self/sms-fallback/inbound',
      headers: signWebhookHeaders(payloadStr, `sms-${riderId}`),
      payload: payloadStr,
    });
    expect(smsResp.statusCode).toBe(201);
    expect(smsResp.json().triggerType).toBe('OFFLINE_SMS');

    await waitMs(800);
    expect(capturedDispatches.length).toBe(1);
  });

  it('Rejects cross-tenant IDOR access with 403 and unauthenticated access with 401', async () => {
    const { riderId } = await seedRider();
    const attackerToken = signRiderJwt(crypto.randomUUID(), TEST_JWT_SECRET);

    const unauth = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/self/profile/${riderId}`,
    });
    expect(unauth.statusCode).toBe(401);

    const idor = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/self/profile/${riderId}`,
      headers: { authorization: `Bearer ${attackerToken}` },
    });
    expect(idor.statusCode).toBe(403);
  });

  it('Dev simulation proxy endpoints authenticate Rider JWT and sign webhooks server-side', async () => {
    const { riderId, token } = await seedRider();

    const smsProxy = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/self/dev/simulate-sms-beacon',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        body: `RESQNET1|${riderId}|12.9716,77.5946|10.2|90|62`,
      },
    });
    expect(smsProxy.statusCode).toBe(201);
    const candidateId = smsProxy.json().candidateId as string;

    const ivrProxy = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/self/dev/simulate-ivr',
      headers: { authorization: `Bearer ${token}` },
      payload: { candidateId, digits: '1' },
    });
    expect(ivrProxy.statusCode).toBe(200);
    expect(ivrProxy.json().action).toBe('CANCELLED');
  });
});
