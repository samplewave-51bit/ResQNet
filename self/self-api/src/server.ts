import { buildSelfApp } from './app.js';

async function start() {
  const ctx = await buildSelfApp({ startWorkers: true });

  const shutdown = async (signal: string) => {
    ctx.app.log.info({ signal }, 'Shutting down self-api gracefully');
    try {
      await ctx.closeAll();
      process.exit(0);
    } catch (err) {
      ctx.app.log.error({ err }, 'Graceful shutdown failed');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await ctx.app.listen({ port: ctx.env.PORT, host: '0.0.0.0' });
}

start().catch((err) => {
  console.error('Failed to start self-api:', err);
  process.exit(1);
});
