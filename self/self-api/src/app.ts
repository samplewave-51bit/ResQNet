import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { Queue, type Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { loadEnv, type SelfEnv } from './config/env.js';
import { createPool } from './db/pool.js';
import { createAuthenticateRider } from './plugins/auth.js';
import { createVerifyWebhookSignature } from './plugins/webhookAuth.js';
import { registerProfileRoutes } from './modules/profile/profileRoutes.js';
import { registerRideRoutes } from './modules/rides/rideRoutes.js';
import { registerCrashRoutes } from './modules/crash/crashRoutes.js';
import {
  SELF_ESCALATION_QUEUE,
  createEscalationWorker,
  type CrashJobData,
  type EscalationDeps,
} from './modules/crash/escalationService.js';
import {
  MockTelephonyProvider,
  TwilioExotelProvider,
  type TelephonyProvider,
} from './modules/telephony/telephonyProvider.js';
import { runDeadManSweep } from './modules/rides/deadManWorker.js';

export interface BuildSelfAppOptions {
  env?: SelfEnv;
  pool?: Pool;
  redis?: Redis;
  telephony?: TelephonyProvider;
  fetchImpl?: typeof fetch;
  startWorkers?: boolean;
}

export interface SelfAppContext {
  app: FastifyInstance;
  env: SelfEnv;
  pool: Pool;
  redis: Redis;
  queue: Queue<CrashJobData>;
  worker: Worker<CrashJobData> | null;
  telephony: TelephonyProvider;
  sweepTimer: NodeJS.Timeout | null;
  closeAll: () => Promise<void>;
}

export async function buildSelfApp(options: BuildSelfAppOptions = {}): Promise<SelfAppContext> {
  const env = options.env ?? loadEnv();
  const app = Fastify({
    logger: env.NODE_ENV === 'test' ? false : true,
  });

  // Preserve exact wire bytes on JSON requests for constant-time HMAC-SHA256 webhook verification
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString('utf8');
    req.rawBody = raw;
    if (raw.trim().length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  const pool = options.pool ?? createPool(env.DATABASE_URL, app.log);
  const ownsPool = !options.pool;

  const redis =
    options.redis ??
    new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    });
  const ownsRedis = !options.redis;

  const telephony: TelephonyProvider =
    options.telephony ??
    (env.TELEPHONY_PROVIDER === 'mock'
      ? new MockTelephonyProvider()
      : new TwilioExotelProvider({
          provider: env.TELEPHONY_PROVIDER,
          accountSid: env.TWILIO_ACCOUNT_SID,
          authToken: env.TWILIO_AUTH_TOKEN,
          fromNumber: env.TWILIO_FROM_NUMBER,
        }));

  const allowedOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
  await app.register(cors, {
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
    credentials: true,
  });
  await app.register(helmet, { contentSecurityPolicy: false });

  const deadmanTimeoutMs =
    env.DEAD_MAN_STALE_SECONDS !== undefined
      ? env.DEAD_MAN_STALE_SECONDS * 1000
      : env.DEADMAN_TIMEOUT_MS;

  const connection = { url: env.REDIS_URL, maxRetriesPerRequest: null };
  const queue = new Queue<CrashJobData>(SELF_ESCALATION_QUEUE, { connection });

  const escalationDeps: EscalationDeps = {
    pool,
    queue,
    telephony,
    roadSafetyApiUrl: env.ROAD_SAFETY_API_URL,
    publicBaseUrl: env.PUBLIC_BASE_URL,
    webhookSigningSecret: env.WEBHOOK_SIGNING_SECRET,
    nodeEnv: env.NODE_ENV,
    ivrDelayMs: env.IVR_DELAY_MS,
    dispatchDelayMs: env.DISPATCH_DELAY_MS,
    dispatchRetryDelayMs: env.DISPATCH_RETRY_DELAY_MS,
    deadmanTimeoutMs,
    fetchImpl: options.fetchImpl,
    logger: app.log,
  };

  let worker: Worker<CrashJobData> | null = null;
  let sweepTimer: NodeJS.Timeout | null = null;

  if (options.startWorkers !== false) {
    worker = createEscalationWorker(connection, escalationDeps);
    sweepTimer = setInterval(() => {
      void runDeadManSweep({
        pool,
        telephony,
        publicBaseUrl: env.PUBLIC_BASE_URL,
        staleMs: deadmanTimeoutMs,
        minSpeedKmh: env.DEAD_MAN_MIN_SPEED_KMH,
        minBatteryPct: env.DEAD_MAN_MIN_BATTERY_PCT,
        logger: app.log,
      }).catch((err) => {
        app.log.error({ err }, 'Dead-Man sweep error');
      });
    }, env.DEAD_MAN_SWEEP_INTERVAL_MS);
  }

  app.get('/health', async () => ({ status: 'ok', service: 'self-api' }));

  app.get('/ready', async (_req, reply) => {
    try {
      await pool.query('SELECT 1');
      const pong = await redis.ping();
      if (pong !== 'PONG') {
        return reply.status(503).send({ status: 'not_ready', redis: pong });
      }
      return reply.status(200).send({ status: 'ready', postgres: 'ok', redis: 'ok' });
    } catch (err) {
      return reply.status(503).send({
        status: 'not_ready',
        error: err instanceof Error ? err.message : 'dependency check failed',
      });
    }
  });

  const authenticateRider = createAuthenticateRider(env.RIDER_JWT_SECRET);
  const verifyWebhookSignature = createVerifyWebhookSignature(env.WEBHOOK_SIGNING_SECRET);

  registerProfileRoutes(app, pool, authenticateRider, env.RIDER_JWT_SECRET);
  registerRideRoutes(app, pool, authenticateRider);
  registerCrashRoutes(app, escalationDeps, authenticateRider, verifyWebhookSignature);

  const closeAll = async () => {
    if (sweepTimer) {
      clearInterval(sweepTimer);
      sweepTimer = null;
    }
    if (worker) {
      await worker.close();
    }
    await queue.close();
    await app.close();
    if (ownsRedis) {
      await redis.quit().catch(() => undefined);
    }
    if (ownsPool) {
      await pool.end();
    }
  };

  return {
    app,
    env,
    pool,
    redis,
    queue,
    worker,
    telephony,
    sweepTimer,
    closeAll,
  };
}
