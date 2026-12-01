import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { AccountApi } from '../src/accounts/api.ts';
import { MqttFeed } from '../src/sources/mqtt.ts';
import { ConnectionSetupError, secureUrl } from '../src/sources/connection.ts';
import { topics } from '../src/core/contract.ts';
import { ViewerEngine } from '../src/core/viewer.ts';
import { observeFeed } from '../src/sources/observe.ts';

const deviceId = 'device-001';
const topic = topics(deviceId);
const config = () => ({ url: 'wss://broker.example.test/mqtt', deviceId, clientId: 'viewer-test' });
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
class Client extends EventEmitter {
  ended = false;
  subscribe(topics, options, callback) { this.subscription = { topics, options, callback }; }
  accept() { this.subscription.callback(null, this.subscription.topics.map(topic => ({ topic, qos: 1 }))); }
  end() { this.ended = true; }
}
function setup(t, provider = config, onEvent = () => {}) {
  const clients = [];
  const events = [];
  const feed = new MqttFeed(deviceId, provider, (url, options) => {
    const client = new Client();
    client.url = url;
    client.options = options;
    clients.push(client);
    return client;
  });
  t.after(() => feed.stop());
  feed.start(event => { events.push(event); onEvent(event); });
  return { feed, clients, events };
}

test('MQTT waits for both topic grants and preserves retained flags', async t => {
  const { clients, events } = setup(t);
  await flush();
  const client = clients[0];
  assert.equal(client.options.protocolVersion, 5);
  assert.equal(client.options.rejectUnauthorized, true);
  assert.equal(client.options.reconnectPeriod, 0);
  client.emit('connect');
  client.emit('message', topic.telemetry, Buffer.from('{}'), { retain: false });
  assert.deepEqual(events.map(event => event.state), ['connecting']);
  assert.deepEqual(client.subscription.topics, [topic.telemetry, topic.status]);
  assert.equal(client.subscription.options.rap, true);
  client.accept();
  client.emit('message', topic.telemetry, Buffer.from('{}'), { retain: true });
  assert.equal(events.at(-2).state, 'connected');
  assert.equal(events.at(-1).retained, true);
  client.emit('message', 'unrelated', Buffer.from('{}'), { retain: false });
  client.emit('message', topic.telemetry, Buffer.alloc(16_385), { retain: false });
  assert.equal(events.filter(event => event.type === 'packet').length, 1);
});

test('partial or denied subscription grants fail closed', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { clients, events } = setup(t);
  await flush();
  const client = clients[0];
  client.emit('connect');
  client.subscription.callback(null, [{ topic: topic.telemetry, qos: 1 }, { topic: topic.status, qos: 128 }]);
  assert.equal(events.at(-1).state, 'error');
  assert.equal(client.ended, true);
  client.emit('close');
  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(clients.length, 1);
  assert.equal(events.at(-1).state, 'error');
});

test('stop ignores old SUBACK callbacks and pending authorizations', async t => {
  const { feed, clients, events } = setup(t);
  await flush();
  clients[0].emit('connect');
  const callback = clients[0].subscription.callback;
  feed.stop();
  const count = events.length;
  callback(null, Object.values(topic).map(topic => ({ topic, qos: 1 })));
  assert.equal(events.length, count);
  let resolve;
  const pending = setup(t, () => new Promise(done => { resolve = done; }));
  pending.feed.stop();
  resolve(config());
  await flush();
  assert.equal(pending.clients.length, 0);
});

test('network loss reauthorizes; stopping cancels reconnection', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let authorizations = 0;
  const { feed, clients, events } = setup(t, () => { authorizations++; return config(); });
  await flush();
  clients[0].emit('connect');
  clients[0].accept();
  clients[0].emit('close');
  assert.equal(events.at(-1).state, 'disconnected');
  t.mock.timers.tick(2000);
  await flush();
  assert.equal(authorizations, 2);
  clients[1].emit('close');
  feed.stop();
  t.mock.timers.tick(2000);
  assert.equal(authorizations, 2);
});

test('keepalive error followed by close retries once with fresh authorization and no cached live heading', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const engine = new ViewerEngine(deviceId);
  const clock = { wallMs: Date.now(), monoMs: 0 };
  let authorizations = 0;
  const { clients, events } = setup(t, () => ({
    ...config(), password: 'lease-' + ++authorizations,
  }), event => engine.ingest(event, clock));
  await flush();
  const first = clients[0];
  first.emit('connect');
  first.accept();
  const payload = Buffer.from(JSON.stringify({
    schema_version: 1, device_id: deviceId, session_id: '11111111-1111-4111-8111-111111111111',
    seq: 0, measured_at: new Date(clock.wallMs).toISOString(), heading_deg: 45,
    heading_reference: 'magnetic', source: 'usb_gateway', status: 'ok',
  }));
  first.emit('message', topic.telemetry, payload, { retain: false });
  assert.equal(engine.snapshot(clock).state, 'LIVE');
  const lateClose = first.listeners('close')[0];
  first.emit('error', new Error('Keepalive timeout'));
  first.emit('close');
  assert.equal(first.ended, true);
  assert.equal(engine.snapshot(clock).heading, null);
  assert.equal(events.at(-1).state, 'disconnected');

  t.mock.timers.tick(1999);
  await flush();
  assert.equal(authorizations, 1);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(authorizations, 2);
  assert.equal(clients[1].options.password, 'lease-2');
  lateClose();
  assert.equal(events.at(-1).state, 'connecting');
  clients[1].emit('connect');
  clients[1].accept();
  assert.equal(engine.snapshot(clock).state, 'WAITING');
  t.mock.timers.tick(30_000);
  await flush();
  assert.equal(authorizations, 2);
});

test('transient failures back off to 30 seconds and reset only after subscriptions succeed', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let authorizations = 0;
  const { feed, clients } = setup(t, () => { authorizations++; return config(); });
  await flush();
  for (const delay of [2000, 4000, 8000, 16_000, 30_000, 30_000]) {
    const previousAttempts = authorizations;
    const client = clients.at(-1);
    client.emit('error', Object.assign(new Error('Connection reset'), { code: 'ECONNRESET' }));
    client.emit('close');
    t.mock.timers.tick(delay - 1);
    await flush();
    assert.equal(authorizations, previousAttempts);
    t.mock.timers.tick(1);
    await flush();
    assert.equal(authorizations, previousAttempts + 1);
  }
  const recovered = clients.at(-1);
  recovered.emit('connect');
  recovered.accept();
  recovered.emit('error', new Error('Keepalive timeout'));
  t.mock.timers.tick(2000);
  await flush();
  assert.equal(authorizations, 8);
  clients.at(-1).emit('close');
  feed.stop();
  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(authorizations, 8);
});

test('permission, TLS, and configuration errors stay closed after a subsequent close event', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const error of [
    Object.assign(new Error('Keepalive timeout'), { code: 135 }),
    Object.assign(new Error('Bad credentials'), { code: 134 }),
    Object.assign(new Error('Banned'), { code: 138 }),
    Object.assign(new Error('TLS failure'), { code: 'CERT_HAS_EXPIRED' }),
    new ConnectionSetupError('Invalid connection configuration.'),
  ]) {
    const { clients, events } = setup(t);
    await flush();
    clients[0].emit('error', error);
    clients[0].emit('close');
    t.mock.timers.tick(60_000);
    await flush();
    assert.equal(clients.length, 1);
    assert.equal(clients[0].ended, true);
    assert.equal(events.at(-1).state, 'error');
  }
});

test('CONNACK timeouts and temporary broker refusals retry before a connection is established', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const error of [
    new Error('connack timeout'),
    Object.assign(new Error('Server unavailable'), { code: 136 }),
    Object.assign(new Error('Server busy'), { code: 137 }),
  ]) {
    const { feed, clients } = setup(t);
    await flush();
    clients[0].emit('error', error);
    clients[0].emit('close');
    t.mock.timers.tick(2000);
    await flush();
    assert.equal(clients.length, 2);
    feed.stop();
  }
});

test('opaque WebSocket failures retry only after successful MQTT authentication', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const unauthenticated = setup(t);
  await flush();
  unauthenticated.clients[0].emit('error', new Error('WebSocket error'));
  unauthenticated.clients[0].emit('close');
  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(unauthenticated.clients.length, 1);
  assert.equal(unauthenticated.events.at(-1).state, 'error');

  const authenticated = setup(t);
  await flush();
  authenticated.clients[0].emit('connect');
  authenticated.clients[0].emit('error', new Error('WebSocket error'));
  t.mock.timers.tick(2000);
  await flush();
  assert.equal(authenticated.clients.length, 2);
});

test('broker DISCONNECT permission failures stay closed; shutdowns reauthorize', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const denied = setup(t);
  await flush();
  denied.clients[0].emit('connect');
  denied.clients[0].accept();
  denied.clients[0].emit('disconnect', { reasonCode: 135 });
  denied.clients[0].emit('close');
  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(denied.clients.length, 1);
  assert.equal(denied.events.at(-1).state, 'error');

  const shutdown = setup(t);
  await flush();
  shutdown.clients[0].emit('disconnect', { reasonCode: 139 });
  shutdown.clients[0].emit('close');
  t.mock.timers.tick(2000);
  await flush();
  assert.equal(shutdown.clients.length, 2);
});

test('a denied authorization refresh after a transient error stops all further retries', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let attempts = 0;
  const { clients, events } = setup(t, () => {
    if (++attempts > 1) throw new ConnectionSetupError('Access revoked.');
    return config();
  });
  await flush();
  clients[0].emit('error', new Error('Keepalive timeout'));
  clients[0].emit('close');
  t.mock.timers.tick(2000);
  await flush();
  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(attempts, 2);
  assert.equal(clients.length, 1);
  assert.equal(events.at(-1).state, 'error');
});

test('expired leases reauthorize and permission errors open no socket', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-11-25T12:00:00Z') });
  let attempts = 0;
  const { clients, events } = setup(t, () => {
    if (++attempts > 1) throw new ConnectionSetupError('Access revoked.');
    return { ...config(), expiresAt: Date.now() + 1000 };
  });
  await flush();
  clients[0].emit('connect');
  clients[0].accept();
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(clients[0].ended, true);
  assert.equal(clients.length, 1);
  assert.equal(events.at(-1).state, 'error');
});

test('an account grant opens the selected device feed and a denied refresh closes it', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-11-25T12:00:00Z') });
  let requests = 0;
  const api = new AccountApi('https://account.example.test', 'account-access-token', async (url, options) => {
    assert.equal(url, 'https://account.example.test/v1/devices/device-001/mqtt-session');
    assert.equal(options.headers.Authorization, 'Bearer account-access-token');
    if (++requests > 1) return new Response(null, { status: 403 });
    return Response.json({
      ...config(),
      username: 'leased-viewer',
      password: 'leased-password',
      expiresAt: new Date(Date.now() + 1000).toISOString(),
      topics: Object.values(topic),
    });
  });
  const { clients, events } = setup(t, signal => api.mqttSession(deviceId, signal));
  await new Promise(resolve => setImmediate(resolve));

  const client = clients[0];
  assert.equal(client.options.username, 'leased-viewer');
  assert.equal(client.options.password, 'leased-password');
  client.emit('connect');
  client.accept();
  assert.equal(events.at(-1).state, 'connected');

  t.mock.timers.tick(1000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 2);
  assert.equal(client.ended, true);
  assert.equal(clients.length, 1);
  assert.equal(events.at(-1).state, 'error');
});

test('a restored viewer waits for broker cleanup and connects only with fresh authorization', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let attempts = 0;
  const api = new AccountApi('https://account.example.test', 'account-access-token', async () => {
    if (++attempts === 1) return new Response(null, { status: 503 });
    return Response.json({
      ...config(),
      username: 'restored-viewer',
      password: 'fresh-lease-password',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      topics: Object.values(topic),
    });
  });
  const { clients, events } = setup(t, signal => api.mqttSession(deviceId, signal));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(clients.length, 0);
  assert.equal(events.at(-1).state, 'disconnected');
  assert.match(events.at(-1).detail, /Waiting for broker authorization/);

  t.mock.timers.tick(2000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(attempts, 2);
  assert.equal(clients.length, 1);
  assert.equal(clients[0].options.username, 'restored-viewer');
  clients[0].emit('connect');
  clients[0].accept();
  assert.equal(events.at(-1).state, 'connected');
});

test('subscription timeouts retry while unknown socket errors remain sanitized and terminal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = setup(t);
  await flush();
  first.clients[0].emit('connect');
  t.mock.timers.tick(10_000);
  assert.equal(first.events.at(-1).state, 'disconnected');
  t.mock.timers.tick(2000);
  await flush();
  assert.equal(first.clients.length, 2);
  first.feed.stop();
  const second = setup(t);
  await flush();
  second.clients[0].emit('error', new Error('password=secret-marker'));
  assert.doesNotMatch(JSON.stringify(second.events), /secret-marker/);
  assert.equal(second.clients[0].ended, true);
});

test('MQTT feeds preserve engine freshness, retained rejection, and disconnect invalidation', async t => {
  const engine = new ViewerEngine(deviceId);
  const { clients, feed } = setup(t);
  let now = Date.now();
  feed.start(event => engine.ingest(event, { wallMs: now, monoMs: now }));
  await flush();
  const client = clients.at(-1);
  client.emit('connect');
  client.accept();
  const payload = Buffer.from(JSON.stringify({
    schema_version: 1, device_id: deviceId, session_id: '11111111-1111-4111-8111-111111111111',
    seq: 0, measured_at: new Date(now).toISOString(), heading_deg: 45,
    heading_reference: 'magnetic', source: 'usb_gateway', status: 'ok',
  }));
  client.emit('message', topic.telemetry, payload, { retain: true });
  assert.equal(engine.snapshot({ wallMs: now, monoMs: now }).state, 'WAITING');
  client.emit('message', topic.telemetry, payload, { retain: false });
  assert.equal(engine.snapshot({ wallMs: now, monoMs: now }).state, 'LIVE');
  now += 3000;
  assert.equal(engine.snapshot({ wallMs: now, monoMs: now }).state, 'STALE');
  client.emit('close');
  assert.equal(engine.snapshot({ wallMs: now, monoMs: now }).heading, null);
});

test('foreground observer ignores callbacks from a previous run', () => {
  const callbacks = [];
  const events = [];
  const feed = { start: sink => callbacks.push(sink), stop: () => callbacks.at(-1)('during stop') };
  const stop = observeFeed(feed, event => events.push(event));
  stop();
  observeFeed(feed, event => events.push(event));
  callbacks[0]('late old event');
  callbacks[1]('fresh event');
  assert.deepEqual(events, ['fresh event']);
});

test('connection URLs require TLS and separate credentials', () => {
  for (const url of ['ws://host/mqtt', 'wss://user:pass@host/mqtt', 'wss://host/mqtt?token=secret', 'wss://host/#secret']) {
    assert.throws(() => secureUrl(url, 'wss:'), ConnectionSetupError);
  }
  assert.equal(secureUrl(' wss://host/mqtt ', 'wss:'), 'wss://host/mqtt');
});
