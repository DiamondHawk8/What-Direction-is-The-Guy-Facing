import { loadConfig } from '../config.js';
import { createPool } from '../db/pool.js';
import { DeviceStore } from '../devices.js';
import { HttpError } from '../httpError.js';

const [deviceId, displayName, ownerId, ...extra] = process.argv.slice(2);

if (!deviceId || !displayName || !ownerId || extra.length > 0) {
  console.error('Usage: npm run db:provision-device -- DEVICE_ID "DISPLAY NAME" OWNER_ACCOUNT_ID');
  process.exitCode = 1;
} else {
  try {
    const config = await loadConfig();
    const pool = createPool(config.databaseUrl);
    try {
      await new DeviceStore(pool).provision(deviceId, displayName, ownerId);
      console.log('Device provisioning complete.');
    } finally {
      await pool.end();
    }
  } catch (error) {
    console.error(error instanceof HttpError ? error.message : 'Provisioning failed. Check database access and migrations.');
    process.exitCode = 1;
  }
}
