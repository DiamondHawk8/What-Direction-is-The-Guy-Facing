import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountApi, AccountApiError } from '../src/accounts/api.ts';
import { topics } from '../src/core/contract.ts';

const deviceId = 'device-001';
const grant = (patch = {}) => ({
  deviceId, url: 'wss://broker.example.test/mqtt', clientId: 'account-viewer-1',
  username: 'test-viewer', password: 'test-broker-password',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  topics: Object.values(topics(deviceId)), ...patch,
});
const response = value => new Response(JSON.stringify(value), { status: 200 });
const user = { id: '11111111-1111-4111-8111-111111111111', login: 'the-guy' };
const authReply = (patch = {}) => ({
  accessToken: 'A'.repeat(43), expiresAt: new Date(Date.now() + 60_000).toISOString(), user, ...patch,
});

test('register and login create an authenticated client for identity and logout', async () => {
  const requests = [];
  const api = new AccountApi('https://api.example.test/api/', null, async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith('/register') || url.endsWith('/me')) return response(user);
    if (url.endsWith('/login')) return response(authReply());
    return new Response(null, { status: 204 });
  });
  const password = 'a disposable password';
  assert.deepEqual(await api.register(user.login, password), user);
  const session = await api.login(user.login, password);
  assert.deepEqual(session.user, user);
  assert.ok(session.expiresAt > Date.now());
  assert.deepEqual(await session.api.identity(), user);
  await session.api.logout();

  const [register, login, identity, logout] = requests;
  for (const request of [register, login]) {
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(request.options.body), { login: user.login, password });
  }
  assert.equal(identity.url, 'https://api.example.test/api/v1/me');
  assert.equal(identity.options.headers.Authorization, 'Bearer ' + authReply().accessToken);
  assert.equal(logout.url, 'https://api.example.test/api/v1/auth/logout');
  assert.equal(logout.options.method, 'POST');
  assert.equal(logout.options.headers.Authorization, identity.options.headers.Authorization);
});

test('sign-in rejects unsafe account replies and reports bad credentials without reading error bodies', async () => {
  for (const patch of [
    { accessToken: 'bad token' },
    { expiresAt: new Date(Date.now() - 1000).toISOString() },
    { user: { ...user, id: '../account' } },
  ]) {
    const api = new AccountApi('https://api.example.test', null, async () => response(authReply(patch)));
    await assert.rejects(api.login(user.login, 'password'), /invalid/);
  }
  const api = new AccountApi('https://api.example.test', null, async () =>
    new Response('arbitrary server error', { status: 401 }));
  await assert.rejects(api.login(user.login, 'incorrect password'), { message: 'Invalid login or password.' });
});

test('account requests send a bearer token only to the configured HTTPS API', async () => {
  const requests = [];
  const api = new AccountApi('https://api.example.test/base', 'test-account-token', async (url, options) => {
    requests.push({ url, options });
    return response({ devices: [{ id: deviceId, name: 'My device', role: 'owner' }] });
  });
  assert.equal((await api.devices())[0].role, 'owner');
  assert.equal(requests[0].url, 'https://api.example.test/base/v1/devices');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer test-account-token');
  assert.equal(requests[0].options.redirect, 'error');
  assert.equal(requests[0].options.cache, 'no-store');
  assert.throws(() => new AccountApi('http://api.example.test', 'test-token'));
});

test('broker grants must be short-lived and match the requested device and exact topics', async () => {
  for (const patch of [
    { deviceId: 'other-device' },
    { topics: ['heading/#', topics(deviceId).status] },
    { topics: [topics(deviceId).telemetry] },
    { url: 'ws://broker.example.test' },
    { expiresAt: new Date(Date.now() - 1000).toISOString() },
    { expiresAt: new Date(Date.now() + 16 * 60_000).toISOString() },
  ]) {
    const api = new AccountApi('https://api.example.test', 'test-token', async () => response(grant(patch)));
    await assert.rejects(api.mqttSession(deviceId, new AbortController().signal));
  }
  const api = new AccountApi('https://api.example.test', 'test-token', async () => response(grant()));
  const accepted = await api.mqttSession(deviceId, new AbortController().signal);
  assert.equal(accepted.deviceId, deviceId);
  assert.equal(accepted.password, 'test-broker-password');
});

test('permission errors are explicit and do not echo arbitrary server messages', async () => {
  for (const status of [401, 403]) {
    const api = new AccountApi('https://api.example.test', 'test-token', async () =>
      new Response('secret-from-server', { status }));
    await assert.rejects(api.devices(), error => {
      assert.ok(error instanceof AccountApiError);
      assert.equal(error.status, status);
      assert.doesNotMatch(error.message, /secret-from-server/);
      return true;
    });
  }
});

test('invalid device permissions and duplicate devices are rejected', async () => {
  const device = { id: deviceId, name: 'Device', role: 'viewer' };
  for (const devices of [[{ ...device, role: 'admin' }], [device, device], [{ ...device, id: '../bad' }]]) {
    const api = new AccountApi('https://api.example.test', 'test-token', async () => response({ devices }));
    await assert.rejects(api.devices());
  }
});

test('the authorized demo tracker is shown as The Guy and other device names are preserved', async () => {
  const devices = [
    { id: 'demo-001', name: 'Old demo name', role: 'viewer' },
    { id: deviceId, name: 'Private tracker', role: 'owner' },
  ];
  const api = new AccountApi('https://api.example.test', 'test-token', async () => response({ devices }));
  assert.deepEqual(await api.devices(), [{ ...devices[0], name: 'The Guy' }, devices[1]]);
});

test('viewer controls use a normalized username and surface pending broker cleanup', async () => {
  const viewer = { username: 'a.viewer', blocked: true, cleanupPending: true };
  const api = new AccountApi('https://api.example.test', 'test-token', async (url, options) => {
    if (options.method === 'GET') {
      assert.equal(url, 'https://api.example.test/v1/devices/demo-001/viewers');
      return response({ viewers: [viewer] });
    }
    assert.equal(url, 'https://api.example.test/v1/devices/demo-001/viewers/a.viewer');
    assert.equal(options.method, 'PUT');
    assert.deepEqual(JSON.parse(options.body), { blocked: false });
    return Response.json({ ...viewer, blocked: false }, { status: 202 });
  });
  assert.deepEqual(await api.viewers('demo-001'), [viewer]);
  assert.deepEqual(await api.setViewerBlocked('demo-001', ' A.Viewer ', false), { ...viewer, blocked: false });
  await assert.rejects(api.setViewerBlocked('demo-001', '../a.viewer', true), /valid viewer username/);
});

test('sharing operations use device-specific endpoints and cannot traverse paths', async () => {
  const requests = [];
  const api = new AccountApi('https://api.example.test', 'test-token', async (url, options) => {
    requests.push({ url, options });
    return new Response(null, { status: 204 });
  });
  await api.addShare(deviceId, 'viewer-002');
  assert.deepEqual(JSON.parse(requests[0].options.body), { viewerId: 'viewer-002', role: 'viewer' });
  assert.equal(requests[0].options.method, 'POST');
  await api.removeShare(deviceId, 'share-001');
  assert.equal(requests[1].options.method, 'DELETE');
  assert.equal(requests[1].url, 'https://api.example.test/v1/devices/device-001/shares/share-001');
  await assert.rejects(api.removeShare(deviceId, '..'));
  assert.equal(requests.length, 2);
});

test('account requests stop on caller cancellation and timeouts', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const api = new AccountApi('https://api.example.test', 'test-token', async (_url, options) =>
    new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted')))));
  const controller = new AbortController();
  const cancelled = assert.rejects(api.devices(controller.signal));
  controller.abort();
  await cancelled;
  const timedOut = assert.rejects(api.devices());
  t.mock.timers.tick(10_000);
  await timedOut;
});
