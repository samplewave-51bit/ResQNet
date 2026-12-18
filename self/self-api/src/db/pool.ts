import { Pool } from 'pg';
import type { FastifyBaseLogger } from 'fastify';

export function createPool(databaseUrl: string, logger?: FastifyBaseLogger): Pool {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    idle_in_transaction_session_timeout: 5_000,
  });

  pool.on('error', (err) => {
    if (logger) {
      logger.error({ err }, 'Unexpected idle PostgreSQL client error');
    } else {
      console.error('Unexpected idle PostgreSQL client error:', err);
    }
  });

  return pool;
}
