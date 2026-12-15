import { buildApp } from './app.js';

async function main() {
  const { app, config } = await buildApp();
  await app.listen({ port: config.port, host: config.host });
  console.log(
    `road-safety-api listening on http://${config.host}:${config.port} (${config.databaseUrl ? 'postgres' : 'in-memory'} mode)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
