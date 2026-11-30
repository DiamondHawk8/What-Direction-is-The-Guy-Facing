import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import type { Pool } from 'pg';
import { transaction } from './pool.js';

const migrationDirectory = new URL('../../migrations/', import.meta.url);
const migrationLock = '549031001';

export async function readMigrations() {
  const filenames = (await readdir(migrationDirectory)).filter(name => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
  if (filenames.length === 0) throw new Error('No database migrations found.');
  return Promise.all(filenames.map(async name => {
    const sql = await readFile(new URL(name, migrationDirectory), 'utf8');
    const checksum = createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex');
    return { name, checksum, sql };
  }));
}

type Migration = Awaited<ReturnType<typeof readMigrations>>[number];

export async function migrateDatabase(pool: Pool): Promise<void> {
  const migrations = await readMigrations();
  await transaction(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [migrationLock]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const { rows } = await client.query<{ name: string; checksum: string }>(
      'SELECT name, checksum FROM schema_migrations ORDER BY name',
    );
    if (!rows.every((row, index) => row.name === migrations[index]?.name && row.checksum === migrations[index]?.checksum)) {
      throw new Error('Applied migrations do not match this release.');
    }
    for (const migration of migrations.slice(rows.length)) {
      await client.query(migration.sql);
      await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [migration.name, migration.checksum]);
    }
  });
}

export async function checkDatabase(pool: Pool, migrations: Migration[]): Promise<void> {
  const { rows } = await pool.query<{ name: string; checksum: string }>(
    'SELECT name, checksum FROM schema_migrations ORDER BY name',
  );
  if (rows.length !== migrations.length || !rows.every((row, index) =>
    row.name === migrations[index].name && row.checksum === migrations[index].checksum
  )) {
    throw new Error('Apply the database migrations before serving requests.');
  }
}
