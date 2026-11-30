import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDatabase, migrateDatabase, readMigrations } from '../../dist/db/migrations.js';
import { createPool } from '../../dist/db/pool.js';

test('database migrations apply once and leave the schema ready', async t => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const pool = createPool(process.env.TEST_DATABASE_URL);
  t.after(() => pool.end());

  // Concurrent invocations use one database lock and leave one record per migration.
  await Promise.all([migrateDatabase(pool), migrateDatabase(pool)]);
  const migrations = await readMigrations();
  await checkDatabase(pool, migrations);
  const { rows } = await pool.query('SELECT count(*)::int AS count FROM schema_migrations');
  assert.equal(rows[0].count, migrations.length);
  await assert.rejects(checkDatabase(pool, []), /migrations/);
});
