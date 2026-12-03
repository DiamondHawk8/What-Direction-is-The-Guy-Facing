import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { AccountApiError, THE_GUY_DEVICE_ID } from '../src/accounts/api.ts';
import { SIMULATOR_ID, SourceSession } from '../src/accounts/session.ts';
import { topics } from '../src/core/contract.ts';
import { ViewerEngine } from '../src/core/viewer.ts';
import { SimulatorFeed } from '../src/sources/simulator.ts';

const tracker = { id: 'the-guy-001', name: 'The Guy', role: 'viewer' };
const otherTracker = { id: 'other-device', name: 'Spare tracker', role: 'owner' };
const theGuy = { id: THE_GUY_DEVICE_ID, name: 'The Guy', role: 'viewer' };
const user = { id: '11111111-1111-4111-8111-111111111111', login: 'viewer' };
const clock = () => ({ wallMs: Date.now(), monoMs: performance.now() });
const flush = () => new Promise(resolve => setImmediate(resolve));

class TestClient extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.ended = false;
  }

  subscribe(requestedTopics, _options, callback) {
    callback(null, requestedTopics.map(topic => ({ topic, qos: 1 })));
  }

  end() {
    this.ended = true;
  }
}

function setup(t, overrides = {}) {
  let grants = 0;
  const clients = [];
  const api = {
    devices: async () => [tracker, otherTracker],
    mqttSession: async deviceId => ({
      deviceId,
      url: 'wss://broker.example.test/mqtt',
      clientId: 'lease-' + ++grants,
      username: 'leased-viewer',
      password: 'test-broker-password',
      expiresAt: Date.now() + 10_000,
    }),
    logout: async () => {},
  };
  const entry = {
    login: async login => ({ api, user: { ...user, login }, expiresAt: Date.now() + 60_000 }),
    ...overrides,
  };
  const simulator = new SimulatorFeed(SIMULATOR_ID, randomUUID);
  const session = new SourceSession(entry, simulator, (_url, options) => {
    const client = new TestClient(options);
    clients.push(client);
    return client;
  });
  t.after(() => session.dispose());

  const signIn = (login = user.login) => session.authenticate(login, 'test password', 'sign-in');
  function observe(deviceId) {
    const engine = new ViewerEngine(deviceId);
    session.getSnapshot().active.feed.start(event => engine.ingest(event, clock()));
    return () => engine.snapshot(clock());
  }

  return { api, clients, session, signIn, observe };
}

test('cold launch has no active feed and the simulator works without an API', t => {
  const simulator = new SimulatorFeed(SIMULATOR_ID, randomUUID);
  const session = new SourceSession(null, simulator, () => assert.fail('simulator uses no sockets'));
  t.after(() => session.dispose());
  assert.equal(session.getSnapshot().active, null);
  assert.equal(session.getSnapshot().account, null);
  assert.equal(session.connectDevice(tracker.id), false);

  session.useSimulator();
  const engine = new ViewerEngine(SIMULATOR_ID);
  session.getSnapshot().active.feed.start(event => engine.ingest(event, clock()));
  const live = engine.snapshot(clock());
  assert.equal(live.state, 'LIVE');
  assert.equal(live.sample.source, 'simulator');
  session.disconnect();
  assert.equal(session.getSnapshot().active, null);
});

test('sign-in autoconnects to the sole authorized The Guy once and waits for telemetry', async t => {
  const { api, session, signIn, clients, observe } = setup(t);
  const devices = Promise.withResolvers();
  api.devices = () => devices.promise;
  const signedIn = signIn();
  await flush();
  assert.equal(session.getSnapshot().active, null);
  devices.resolve([theGuy]);
  await signedIn;
  const active = session.getSnapshot().active;
  assert.equal(active.deviceId, THE_GUY_DEVICE_ID);
  const view = observe(THE_GUY_DEVICE_ID);
  await flush();
  clients[0].emit('connect');
  assert.equal(view().state, 'WAITING');

  await session.refreshDevices();
  assert.equal(session.getSnapshot().active, active);
  session.disconnect();
  await session.refreshDevices();
  assert.equal(session.getSnapshot().active, null);
  assert.equal(clients[0].ended, true);
  assert.equal(clients.length, 1);
  assert.equal(session.connectDevice(THE_GUY_DEVICE_ID), true);
});

test('multiple devices or an initially empty list require a deliberate choice', async t => {
  const { api, session, signIn } = setup(t);
  api.devices = async () => [theGuy, otherTracker];
  await signIn();
  assert.equal(session.getSnapshot().active, null);
  api.devices = async () => [theGuy];
  await session.refreshDevices();
  assert.equal(session.getSnapshot().active, null);

  await session.signOut();
  api.devices = async () => [];
  await signIn();
  assert.deepEqual(session.getSnapshot().account.devices, []);
  api.devices = async () => [theGuy];
  await session.refreshDevices();
  assert.equal(session.getSnapshot().active, null);
});

test('disconnect cancels the sign-in autoconnect while the device list is loading', async t => {
  const { api, session, signIn } = setup(t);
  const pending = Promise.withResolvers();
  api.devices = () => pending.promise;
  const signedIn = signIn();
  await flush();
  session.disconnect();
  pending.resolve([theGuy]);
  await signedIn;
  assert.equal(session.getSnapshot().active, null);
});

test('an expired broker lease reconnects with distinct credentials for the selected device', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const { session, clients, signIn, observe } = setup(t);
  await signIn();
  assert.deepEqual(session.getSnapshot().account.devices, [tracker, otherTracker]);
  assert.equal(session.connectDevice('unassigned'), false);
  assert.equal(session.connectDevice(tracker.id), true);
  const snapshot = observe(tracker.id);
  await flush();
  clients[0].emit('connect');
  assert.equal(snapshot().state, 'WAITING');

  t.mock.timers.tick(10_000);
  await flush();
  assert.equal(clients[0].ended, true);
  assert.equal(clients[1].options.clientId, 'lease-2');
  assert.equal(snapshot().heading, null);
});

test('broker revocation hides the heading, removes the device, and keeps the account signed in', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const { api, session, signIn, observe, clients } = setup(t);
  await signIn();
  session.connectDevice(tracker.id);
  const scope = session.getSnapshot().scope;
  const snapshot = observe(tracker.id);
  await flush();
  const client = clients[0];
  client.emit('connect');
  client.emit('message', topics(tracker.id).telemetry, Buffer.from(JSON.stringify({
    schema_version: 1,
    device_id: tracker.id,
    session_id: randomUUID(),
    seq: 1,
    measured_at: new Date().toISOString(),
    heading_deg: 45,
    heading_reference: 'magnetic',
    source: 'usb_gateway',
    status: 'ok',
  })), { retain: false });
  assert.equal(snapshot().heading, 45);

  api.devices = async () => [otherTracker];
  api.mqttSession = async () => { throw new AccountApiError(403, 'Denied'); };
  client.emit('disconnect', { reasonCode: 152 });
  assert.equal(client.ended, true);
  assert.equal(snapshot().heading, null);
  t.mock.timers.tick(2000);
  await flush();

  assert.equal(session.getSnapshot().active, null);
  assert.equal(session.getSnapshot().scope, scope + 1);
  assert.deepEqual(session.getSnapshot().account.devices, [otherTracker]);
  assert.match(session.getSnapshot().error, /no longer have access/);
  assert.equal(clients.length, 1);
});

test('refreshing the list removes a selected device even before MQTT reports the revocation', async t => {
  const { api, session, signIn, observe, clients } = setup(t);
  await signIn();
  session.connectDevice(tracker.id);
  observe(tracker.id);
  await flush();
  api.devices = async () => [otherTracker];
  await session.refreshDevices();

  assert.equal(clients[0].ended, true);
  assert.equal(session.getSnapshot().active, null);
  assert.deepEqual(session.getSnapshot().account.devices, [otherTracker]);
});

test('an unauthorized lease clears the account and closes the selected source', async t => {
  const { api, session, signIn, observe, clients } = setup(t);
  await signIn();
  api.mqttSession = async () => { throw new AccountApiError(401, 'Expired'); };
  session.connectDevice(tracker.id);
  observe(tracker.id);
  await flush();

  assert.equal(session.getSnapshot().active, null);
  assert.equal(session.getSnapshot().account, null);
  assert.match(session.getSnapshot().error, /Sign in again/);
  assert.equal(clients.length, 0);
});

test('sign-out cancels unfinished device requests and leaves a local simulator running', async t => {
  const { api, session, signIn, observe } = setup(t);
  await signIn();
  session.useSimulator();
  const snapshot = observe(SIMULATOR_ID);
  const pending = Promise.withResolvers();
  let deviceSignal;
  api.devices = signal => {
    deviceSignal = signal;
    return pending.promise;
  };
  let loggedOut = false;
  api.logout = async () => { loggedOut = true; };

  const refresh = session.refreshDevices();
  const signOut = session.signOut();
  assert.equal(deviceSignal.aborted, true);
  assert.equal(session.getSnapshot().account, null);
  assert.equal(snapshot().state, 'LIVE');
  pending.resolve([tracker]);
  await Promise.all([signOut, refresh]);
  assert.equal(loggedOut, true);
  assert.equal(session.getSnapshot().account, null);
  assert.equal(session.getSnapshot().active.feed.kind, 'simulation');
});

test('account expiry clears the session without changing the simulator selection', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const { session, signIn } = setup(t);
  session.useSimulator();
  await signIn();
  const { active, scope } = session.getSnapshot();

  t.mock.timers.tick(60_000);
  assert.equal(session.getSnapshot().account, null);
  assert.equal(session.getSnapshot().active, active);
  assert.equal(session.getSnapshot().scope, scope + 1);
  assert.match(session.getSnapshot().error, /Sign in again/);
});

test('a lease response from an older account cannot clear the new session', async t => {
  const { api, session, signIn, observe, clients } = setup(t);
  await signIn();
  const pending = Promise.withResolvers();
  let grantSignal;
  api.mqttSession = (_device, signal) => {
    grantSignal = signal;
    return pending.promise;
  };
  session.connectDevice(tracker.id);
  observe(tracker.id);
  await session.signOut();
  assert.equal(grantSignal.aborted, true);
  await signIn('other-viewer');
  pending.reject(new AccountApiError(401, 'Expired'));
  await flush();
  assert.equal(session.getSnapshot().account.user.login, 'other-viewer');
  assert.equal(clients.length, 0);
});
