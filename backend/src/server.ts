import { buildApp } from './app.js';
import { AccountSessions } from './auth/sessions.js';
import { loadManagedMqttConfig } from './broker/config.js';
import { DynsecBroker } from './broker/dynsec.js';
import { Revocations } from './broker/jobs.js';
import { ManagedLeases } from './broker/leases.js';
import { loadConfig } from './config.js';
import { checkDatabase, readMigrations } from './db/migrations.js';
import { createPool } from './db/pool.js';
import { DeviceStore } from './devices.js';

try {
  const [config, mqtt, migrations] = await Promise.all([loadConfig(), loadManagedMqttConfig(), readMigrations()]);
  const pool = createPool(config.databaseUrl);
  const broker = mqtt && new DynsecBroker(mqtt.management);
  const revocations = new Revocations(pool, broker);
  const app = buildApp({
    checkReady: () => checkDatabase(pool, migrations),
    close: async () => {
      await revocations.stop();
      await pool.end();
    },
    log: true,
    sessions: new AccountSessions(pool, config.sessionSeconds),
    devices: new DeviceStore(pool),
    revocations,
    leases: mqtt && broker && new ManagedLeases(pool, broker, mqtt),
  });
  try {
    await app.listen({ host: config.host, port: config.port });
    if (broker) revocations.start(() => app.log.warn('Broker reconciliation could not run.'));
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
