import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { promisify } from 'node:util';
import { buildApp } from '../../dist/app.js';
import { AccountSessions } from '../../dist/auth/sessions.js';
import { migrateDatabase } from '../../dist/db/migrations.js';
import { createPool } from '../../dist/db/pool.js';
import { DeviceStore } from '../../dist/devices.js';

const run = promisify(execFile);

async function setup(t) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const pool = createPool(process.env.TEST_DATABASE_URL);
  const sessions = new AccountSessions(pool, 300);
  const devices = new DeviceStore(pool);
  const app = buildApp({ checkReady: async () => {}, sessions, devices });
  t.after(async () => {
    await app.close();
    await pool.end();
  });
  await migrateDatabase(pool);

  async function account() {
    const login = 'test-' + randomUUID();
    const password = 'a disposable test password';
    const user = await sessions.register(login, password);
    const { accessToken } = await sessions.login(login, password);
    return { ...user, headers: { authorization: 'Bearer ' + accessToken } };
  }

  function request(user, method, url, payload) {
    return app.inject({ method, url, payload, headers: user?.headers });
  }

  return { account, devices, request };
}

test('operator provisioning keeps one owner and cannot be called through the device API', async t => {
  const { account, request } = await setup(t);
  const owner = await account();
  const outsider = await account();
  const deviceId = 'tracker-' + randomUUID();

  function provision(accountId) {
    return run(process.execPath, ['dist/cli/provision-device.js', deviceId, 'Test tracker', accountId], {
      env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL, DATABASE_URL_FILE: '' },
    });
  }

  await assert.rejects(provision(randomUUID()), /Owner account not found/);
  await provision(owner.id);
  await provision(owner.id);
  await assert.rejects(provision(outsider.id), /already has a different owner/);

  const listed = await request(owner, 'GET', '/v1/devices');
  assert.equal(listed.statusCode, 200);
  assert.deepEqual(listed.json(), { devices: [{ id: deviceId, name: 'Test tracker', role: 'owner' }] });
  assert.deepEqual((await request(outsider, 'GET', '/v1/devices')).json(), { devices: [] });
  assert.equal((await request(null, 'GET', '/v1/devices')).statusCode, 401);
  assert.equal((await request(outsider, 'POST', '/v1/devices', { id: deviceId })).statusCode, 404);
});

test('only owners can share a device and removal is scoped to the requested device', async t => {
  const { account, devices, request } = await setup(t);
  const owner = await account();
  const viewer = await account();
  const outsider = await account();
  const deviceId = 'tracker-' + randomUUID();
  const otherDeviceId = 'tracker-' + randomUUID();
  await devices.provision(deviceId, 'Shared tracker', owner.id);
  await devices.provision(otherDeviceId, 'Private tracker', owner.id);
  const shares = `/v1/devices/${deviceId}/shares`;
  const grant = { viewerId: viewer.id, role: 'viewer' };

  assert.deepEqual((await request(viewer, 'GET', '/v1/devices')).json(), { devices: [] });
  assert.equal((await request(owner, 'POST', shares, { ...grant, role: 'owner' })).statusCode, 400);
  assert.equal((await request(owner, 'POST', shares, { ...grant, viewerId: owner.id })).statusCode, 400);
  assert.equal((await request(owner, 'POST', shares, { ...grant, viewerId: randomUUID() })).statusCode, 404);
  assert.equal((await request(outsider, 'POST', shares, grant)).statusCode, 403);

  const grants = await Promise.all([request(owner, 'POST', shares, grant), request(owner, 'POST', shares, grant)]);
  assert.deepEqual(grants.map(response => response.statusCode), [204, 204]);
  assert.deepEqual((await request(viewer, 'GET', '/v1/devices')).json(), {
    devices: [{ id: deviceId, name: 'Shared tracker', role: 'viewer' }],
  });
  assert.deepEqual((await request(outsider, 'GET', '/v1/devices')).json(), { devices: [] });
  const list = await request(owner, 'GET', shares);
  assert.equal(list.statusCode, 200);
  const entries = list.json().shares;
  assert.equal(entries.length, 1);
  assert.equal(entries[0].viewerId, viewer.id);

  const sharePath = shares + '/' + entries[0].id;
  assert.equal((await request(viewer, 'GET', shares)).statusCode, 403);
  assert.equal((await request(viewer, 'POST', shares, { ...grant, viewerId: outsider.id })).statusCode, 403);
  assert.equal((await request(viewer, 'DELETE', sharePath)).statusCode, 403);
  assert.equal((await request(owner, 'DELETE', `/v1/devices/${otherDeviceId}/shares/${entries[0].id}`)).statusCode, 404);
  assert.equal((await request(owner, 'GET', shares)).json().shares.length, 1);

  assert.equal((await request(owner, 'DELETE', sharePath)).statusCode, 204);
  assert.deepEqual((await request(viewer, 'GET', '/v1/devices')).json(), { devices: [] });
  assert.deepEqual((await request(owner, 'GET', shares)).json(), { shares: [] });
  assert.equal((await request(owner, 'GET', '/v1/devices')).json().devices.length, 2);
});
