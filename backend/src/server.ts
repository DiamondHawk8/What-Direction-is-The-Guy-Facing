import { buildApp } from './app.js';
import { AccountSessions } from './auth/sessions.js';
import { loadConfig } from './config.js';
import { checkDatabase, readMigrations } from './db/migrations.js';
import { createPool } from './db/pool.js';
import { DeviceStore } from './devices.js';

try {
  const config = await loadConfig();
  const migrations = await readMigrations();
  const pool = createPool(config.databaseUrl);
  const app = buildApp({
    checkReady: () => checkDatabase(pool, migrations),
    close: () => pool.end(),
    log: true,
    sessions: new AccountSessions(pool, config.sessionSeconds),
    devices: new DeviceStore(pool),
  });
  try {
    await app.listen({ host: config.host, port: config.port });
    const shutdown = () => void app.close().catch(() => { process.exitCode = 1; });
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch {
    await app.close();
    throw new Error('Listen failed');
  }
} catch {
  console.error('API startup failed. Check backend configuration and listener availability.');
  process.exitCode = 1;
}
