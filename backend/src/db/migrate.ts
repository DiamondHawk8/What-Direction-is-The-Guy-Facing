import { loadConfig } from '../config.js';
import { migrateDatabase } from './migrations.js';
import { createPool } from './pool.js';

try {
  const config = await loadConfig();
  const pool = createPool(config.databaseUrl);
  try {
    await migrateDatabase(pool);
    console.log('Database migrations are up to date.');
  } finally {
    await pool.end();
  }
} catch {
  console.error('Migration failed. Check the database connection, permissions, and applied migration history.');
  process.exitCode = 1;
}
