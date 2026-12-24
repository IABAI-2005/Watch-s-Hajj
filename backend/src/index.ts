import { loadConfig } from './config.ts';
import { openDatabase, applySchema } from './db/client.ts';
import { bootstrapDatabase } from './db/bootstrap.ts';
import { buildApp } from './server.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(config.dbPath);
  applySchema(db);

  // Auto-seed empty DB or atomically upgrade existing Feature 001 DB via versioned marker
  bootstrapDatabase(db, config.fieldEncKey);

  const instance = await buildApp(config, {
    db,
    startClockInterval: true
  });

  await instance.app.listen({ port: config.port, host: config.host });
  console.log(`Smart Pilgrim Watch Phase 1 server running at http://${config.host}:${config.port}`);

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await instance.close();
      db.close();
    } catch (err) {
      console.error('Error during graceful shutdown:', err);
      process.exitCode = 1;
    }
  };
  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
