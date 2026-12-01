import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { AccountSessions } from '../../dist/auth/sessions.js';
import { checkDatabase, migrateDatabase, readMigrations } from '../../dist/db/migrations.js';
import { createPool } from '../../dist/db/pool.js';
import { DeviceStore } from '../../dist/devices.js';
import { isolatedDatabase } from '../helpers/database.mjs';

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

test('migration converts removed demo shares to blocks and preserves regranted and unrelated shares', async t => {
  const database = await isolatedDatabase();
  t.after(() => database.close());
  const { pool } = database;
  await pool.query(`CREATE TABLE schema_migrations (
    name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  for (const migration of (await readMigrations()).filter(migration => migration.name < '004')) {
    await pool.query(migration.sql);
    await pool.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [migration.name, migration.checksum]);
  }

  const sessions = new AccountSessions(pool, 300);
  const devices = new DeviceStore(pool);
  const password = 'disposable migration test password';
  const owner = await sessions.register('owner', password);
  const removed = await sessions.register('removed-viewer', password);
  const regranted = await sessions.register('regranted-viewer', password);
  await devices.provision('demo-001', 'The Guy', owner.id);
  await devices.provision('private-tracker', 'Private tracker', owner.id);

  async function share(deviceId, viewerId, removed) {
    const id = randomUUID();
    await pool.query('INSERT INTO device_shares (id, device_id, viewer_id, revoked_at) VALUES ($1, $2, $3, $4)',
      [id, deviceId, viewerId, removed ? new Date() : null]);
    return id;
  }

  async function oldLease(user, shareId, state) {
    const { accessToken } = await sessions.login(user.login, password);
    const session = await sessions.authenticate('Bearer ' + accessToken);
    const id = randomUUID();
    await pool.query(`INSERT INTO mqtt_leases (id, account_session_id, device_id, share_id, purpose, username,
      client_id, expires_at, state) VALUES ($1, $2, 'demo-001', $3, 'view', $1::uuid::text, $1::uuid::text,
      clock_timestamp() + interval '1 minute', $4)`, [id, session.id, shareId, state]);
    return id;
  }

  const removedLease = await oldLease(removed, await share('demo-001', removed.id, true), 'active');
  const oldRegrantedLease = await oldLease(regranted, await share('demo-001', regranted.id, true), 'revoked');
  await pool.query('INSERT INTO broker_jobs (lease_id) VALUES ($1)', [oldRegrantedLease]);
  const regrantedShare = await share('demo-001', regranted.id, false);
  const activeLease = await oldLease(regranted, regrantedShare, 'active');
  const privateShare = await share('private-tracker', removed.id, false);
  await share('private-tracker', regranted.id, true);

  await migrateDatabase(pool);

  assert.deepEqual(await devices.listViewers('demo-001', owner.id), [
    { username: regranted.login, blocked: false, cleanupPending: true },
    { username: removed.login, blocked: true, cleanupPending: true },
  ]);
  assert.deepEqual((await devices.listVisible(removed.id)).map(device => device.id), ['private-tracker']);
  assert.deepEqual((await devices.listVisible(regranted.id)).map(device => device.id), ['demo-001']);
  assert.deepEqual(await devices.listShares('demo-001', owner.id), [{ id: regrantedShare, viewerId: regranted.id }]);
  assert.deepEqual(await devices.listShares('private-tracker', owner.id), [{ id: privateShare, viewerId: removed.id }]);
  assert.equal((await pool.query('SELECT state FROM mqtt_leases WHERE id = $1', [activeLease])).rows[0].state, 'active');
  for (const id of [removedLease, oldRegrantedLease]) {
    const { rows: [lease] } = await pool.query(`SELECT lease.state, job.viewer_block FROM mqtt_leases AS lease
      JOIN broker_jobs AS job ON job.lease_id = lease.id WHERE lease.id = $1`, [id]);
    assert.deepEqual(lease, { state: 'revoked', viewer_block: true });
  }
});
