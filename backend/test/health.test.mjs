import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../dist/app.js';
import { loadConfig } from '../dist/config.js';

test('readiness tracks database availability without exposing connection errors', async t => {
  let available = false;
  const app = buildApp({
    checkReady: async () => {
      if (!available) throw new Error('postgresql://name:secret@host/db');
    },
  });
  t.after(() => app.close());

  const live = await app.inject('/health/live');
  assert.equal(live.statusCode, 200);
  const unavailable = await app.inject('/health/ready');
  assert.equal(unavailable.statusCode, 503);
  assert.deepEqual(unavailable.json(), { status: 'unavailable' });

  available = true;
  const ready = await app.inject('/health/ready');
  assert.deepEqual(ready.json(), { status: 'ready' });
});

test('configuration rejects invalid ports and invalid database URLs without echoing the URL', async () => {
  await assert.rejects(loadConfig({ API_PORT: '0' }), /valid API_PORT/);
  await assert.rejects(loadConfig({ DATABASE_URL: 'https://name:secret@host/db' }), error => {
    assert.match(error.message, /PostgreSQL/);
    assert.doesNotMatch(error.message, /secret/);
    return true;
  });
  const config = await loadConfig({ DATABASE_URL: 'postgresql://localhost/tracker' });
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, 3000);
});
