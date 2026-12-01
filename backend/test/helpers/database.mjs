import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool } from '../../dist/db/pool.js';

export async function isolatedDatabase() {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  const admin = createPool(process.env.TEST_DATABASE_URL);
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
  } catch (error) {
    await admin.end();
    throw error;
  }

  const url = new URL(process.env.TEST_DATABASE_URL);
  url.searchParams.set('options', '-csearch_path=' + schema);
  const pool = createPool(url.toString());
  return {
    pool,
    async close() {
      try {
        await pool.end();
        await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      } finally {
        await admin.end();
      }
    },
  };
}
