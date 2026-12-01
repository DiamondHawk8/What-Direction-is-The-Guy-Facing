import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../../dist/app.js';
import { AccountSessions } from '../../dist/auth/sessions.js';
import { Revocations } from '../../dist/broker/jobs.js';
import { ManagedLeases } from '../../dist/broker/leases.js';
import { migrateDatabase } from '../../dist/db/migrations.js';
import { DeviceStore } from '../../dist/devices.js';
import { isolatedDatabase } from '../helpers/database.mjs';

const password = 'disposable viewer test password';
const deviceId = 'demo-001';
const device = '/v1/devices/' + deviceId;
const viewerLease = device + '/mqtt-session';
const viewers = device + '/viewers';

async function setup(t) {
  const database = await isolatedDatabase();
  const { pool } = database;
  const identities = new Set();
  let brokerAvailable = true;
  const broker = {
    async createIdentity({ username }) { identities.add(username); },
    async removeIdentity(username) {
      if (!brokerAvailable) throw new Error('Test broker is unavailable');
      identities.delete(username);
    },
  };
  const devices = new DeviceStore(pool);
  let app;
  let revocations;
  t.after(async () => {
    await app?.close();
    await database.close();
  });
  async function startApi() {
    await app?.close();
    const sessions = new AccountSessions(pool, 300);
    revocations = new Revocations(pool, broker);
    const leases = new ManagedLeases(pool, broker, {
      viewerUrl: 'wss://broker.example.test/mqtt',
      publisherUrl: 'mqtts://broker.example.test',
      lifetimeSeconds: 90,
    });
    app = buildApp({ checkReady: async () => {}, sessions, devices, revocations, leases });
  }
  await migrateDatabase(pool);
  await startApi();

  function request(user, method, url, payload) {
    const headers = user ? { authorization: 'Bearer ' + user.accessToken } : {};
    return app.inject({ method, url, payload, headers });
  }

  async function login(login) {
    const result = await request(null, 'POST', '/v1/auth/login', { login, password });
    assert.equal(result.statusCode, 200);
    return result.json();
  }

  async function register(username) {
    const registration = await request(null, 'POST', '/v1/auth/register', { login: username, password });
    assert.equal(registration.statusCode, 201);
    return login(username);
  }

  async function list(user) {
    const result = await request(user, 'GET', '/v1/devices');
    assert.equal(result.statusCode, 200);
    return result.json().devices;
  }

  async function grant(user, path = viewerLease) {
    const result = await request(user, 'POST', path, {});
    assert.equal(result.statusCode, 200);
    return result.json();
  }

  return {
    pool, devices, identities, login, register, list, grant, request, startApi,
    brokerDown() { brokerAvailable = false; },
    async retryBrokerJobs() {
      brokerAvailable = true;
      await pool.query('UPDATE broker_jobs SET next_attempt_at = clock_timestamp() WHERE finished_at IS NULL');
      await revocations.reconcile();
    },
  };
}

test('only The Guy grants automatic viewer access, regardless of device and account creation order', async t => {
  const { devices, login, register, list, grant, request } = await setup(t);
  const owner = await register('owner');
  const existing = await register('early-viewer');
  assert.deepEqual(await list(existing), []);
  await devices.provision(deviceId, 'Existing tracker name', owner.user.id);
  await devices.provision('second-tracker', 'Private tracker', owner.user.id);
  const newcomer = await register('new-viewer');

  for (const viewer of [await login(existing.user.login), newcomer]) {
    assert.deepEqual(await list(viewer), [{ id: deviceId, name: 'Existing tracker name', role: 'viewer' }]);
    assert.equal((await grant(viewer)).deviceId, deviceId);
    assert.equal((await request(viewer, 'POST', device + '/publisher-session', {})).statusCode, 403);
    assert.equal((await request(viewer, 'POST', '/v1/devices/second-tracker/mqtt-session', {})).statusCode, 403);
    assert.equal((await request(viewer, 'GET', viewers)).statusCode, 403);
    assert.equal((await request(viewer, 'PUT', viewers + '/owner', { blocked: true })).statusCode, 403);
  }
  assert.equal((await request(null, 'GET', '/v1/devices')).statusCode, 401);
  assert.equal((await request(null, 'POST', viewerLease, {})).statusCode, 401);
  assert.equal((await request(owner, 'PUT', viewers + '/OWNER', { blocked: true })).statusCode, 400);
  assert.equal((await request(owner, 'PUT', viewers + '/no-such-viewer', { blocked: true })).statusCode, 404);
  assert.equal((await request(owner, 'PUT', '/v1/devices/second-tracker/viewers/new-viewer', { blocked: true })).statusCode, 404);
  assert.equal((await request(owner, 'POST', device + '/shares', { viewerId: newcomer.user.id, role: 'viewer' })).statusCode, 409);
  assert.equal((await grant(owner, device + '/publisher-session')).deviceId, deviceId);
});

test('block survives logout and API restart, and restore waits for pending broker revocations', async t => {
  const { pool, devices, identities, login, register, list, grant, request, startApi, brokerDown, retryBrokerJobs } = await setup(t);
  const owner = await register('owner');
  await devices.provision(deviceId, 'The Guy', owner.user.id);
  await devices.provision('second-tracker', 'Private tracker', owner.user.id);
  const viewer = await register('blocked-viewer');
  const otherViewer = await register('other-viewer');
  const privateDevice = '/v1/devices/second-tracker';
  assert.equal((await request(owner, 'POST', privateDevice + '/shares', { viewerId: viewer.user.id, role: 'viewer' })).statusCode, 204);

  const first = await grant(viewer);
  const second = await grant(await login(viewer.user.login));
  const other = await grant(otherViewer);
  const privateLease = await grant(viewer, privateDevice + '/mqtt-session');
  const accessPath = viewers + '/BLOCKED-VIEWER';
  brokerDown();
  const blocked = await request(owner, 'PUT', accessPath, { blocked: true });
  assert.equal(blocked.statusCode, 202);
  assert.deepEqual(blocked.json(), { username: viewer.user.login, blocked: true, cleanupPending: true });
  assert.deepEqual(await list(viewer), [{ id: 'second-tracker', name: 'Private tracker', role: 'viewer' }]);
  assert.equal((await request(viewer, 'POST', viewerLease, {})).statusCode, 403);

  const logoutSession = await login(viewer.user.login);
  assert.equal((await request(logoutSession, 'POST', '/v1/auth/logout')).statusCode, 204);
  await startApi();
  const signedInAgain = await login(viewer.user.login);
  assert.deepEqual((await list(signedInAgain)).map(device => device.id), ['second-tracker']);
  assert.equal((await request(signedInAgain, 'POST', viewerLease, {})).statusCode, 403);
  assert.deepEqual((await request(owner, 'GET', viewers)).json(), { viewers: [blocked.json()] });

  const restored = await request(owner, 'PUT', accessPath, { blocked: false });
  assert.equal(restored.statusCode, 202);
  assert.deepEqual(restored.json(), { username: viewer.user.login, blocked: false, cleanupPending: true });
  assert.deepEqual((await list(signedInAgain)).map(device => device.id), [deviceId, 'second-tracker']);
  assert.equal((await request(signedInAgain, 'POST', viewerLease, {})).statusCode, 503);
  const { rows: [pending] } = await pool.query(`SELECT count(*)::int AS count FROM broker_jobs WHERE viewer_block
    AND finished_at IS NULL AND attempts > 0 AND next_attempt_at > clock_timestamp()`);
  assert.ok(pending.count > 0);

  await retryBrokerJobs();
  assert.deepEqual((await request(owner, 'GET', viewers)).json(), { viewers: [] });
  const fresh = await grant(signedInAgain);
  assert.notEqual(fresh.username, first.username);
  assert.ok(identities.has(fresh.username));
  assert.ok(!identities.has(first.username));
  assert.ok(!identities.has(second.username));
  assert.ok(identities.has(other.username));
  assert.ok(identities.has(privateLease.username));
});
