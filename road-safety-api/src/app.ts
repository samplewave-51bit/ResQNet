import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { Pool } from 'pg';
import { loadConfig, type AppConfig } from './config.js';
import { createMediaSigner } from './media.js';
import { registerAssistantRoutes } from './routes/assistant.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerGridRoutes } from './routes/grids.js';
import { registerIncidentRoutes } from './routes/incidents.js';
import { registerResponderRoutes } from './routes/responders.js';
import { MemoryDispatchStore } from './store/memory-store.js';
import { PgDispatchStore } from './store/pg-store.js';
import type { DispatchStore } from './store/types.js';
import { startStaleHeartbeatWorker } from './workers/stale-heartbeat.js';
import { WsHub } from './ws.js';

export interface AppContext {
  app: FastifyInstance;
  store: DispatchStore;
  wsHub: WsHub;
  config: AppConfig;
}

export async function buildApp(
  options: {
    configOverrides?: Partial<AppConfig>;
    store?: DispatchStore;
    enableBackgroundWorker?: boolean;
  } = {},
): Promise<AppContext> {
  const config = loadConfig(options.configOverrides);
  const app = Fastify({ logger: false });

  await app.register(cors, {
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
    credentials: true,
  });

  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
  });

  await app.register(websocket);

  let pool: Pool | null = null;
  const store: DispatchStore =
    options.store ??
    (config.databaseUrl
      ? (() => {
          pool = new Pool({ connectionString: config.databaseUrl });
          return new PgDispatchStore(pool);
        })()
      : new MemoryDispatchStore(true));

  const wsHub = new WsHub();
  const mediaSigner = createMediaSigner(config);

  app.get('/health', async () => ({
    status: 'ok',
    storeMode: config.databaseUrl ? 'postgres' : 'memory',
  }));

  app.get('/ws', { websocket: true }, (socket, request) => {
    const query = request.query as { token?: string };
    const meta = wsHub.addClient(socket, query?.token, config.jwtSecret);

    socket.on('message', (data: Buffer | string) => {
      void wsHub.handleClientMessage(meta, data.toString(), store);
    });

    socket.on('close', () => {
      wsHub.removeClient(meta);
    });
  });

  registerAssistantRoutes(app, { store, config });
  registerAuthRoutes(app, { store, config });
  registerIncidentRoutes(app, { store, config, wsHub, mediaSigner });
  registerResponderRoutes(app, { store, config, wsHub });
  registerGridRoutes(app, { store, config });

  let workerTimer: NodeJS.Timeout | null = null;
  if (options.enableBackgroundWorker !== false) {
    workerTimer = startStaleHeartbeatWorker({
      store,
      wsHub,
      intervalMs: config.staleHeartbeatCheckIntervalMs,
      thresholdMs: config.staleHeartbeatThresholdMs,
    });
  }

  app.addHook('onClose', async () => {
    if (workerTimer) clearInterval(workerTimer);
    if (pool) await pool.end();
  });

  return { app, store, wsHub, config };
}
