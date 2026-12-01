import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { connect } from 'mqtt';
import { buildApp } from '../../dist/app.js';
import { AccountSessions } from '../../dist/auth/sessions.js';
import { loadManagedMqttConfig } from '../../dist/broker/config.js';
import { DynsecBroker } from '../../dist/broker/dynsec.js';
import { Revocations } from '../../dist/broker/jobs.js';
import { ManagedLeases } from '../../dist/broker/leases.js';
import { migrateDatabase } from '../../dist/db/migrations.js';
import { createPool } from '../../dist/db/pool.js';
import { DeviceStore } from '../../dist/devices.js';
import { isolatedDatabase } from '../helpers/database.mjs';

const exec = promisify(execFile);
const testContainer = process.env.TEST_MQTT_RESTART_CONTAINER;

async function testDocker() {
  const context = process.env.TEST_MQTT_DOCKER_CONTEXT;
  const args = context ? ['--context', context] : [];
  const run = (...command) => exec('docker', [...args, ...command], { timeout: 15_000 });
  const labels = await run('inspect', '--format', '{{json .Config.Labels}}', testContainer);
  assert.equal(JSON.parse(labels.stdout)?.['wditgf.lease-test'], 'true', 'use a disposable broker test container');
  return run;
}

async function setup(t, { lifetimeSeconds = 90, wrapBroker = broker => broker, isolated = false } = {}) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const mqtt = await loadManagedMqttConfig();
  assert.ok(mqtt?.management.ca, 'Set the MQTT endpoints, management secret file, and test CA');

  const database = isolated ? await isolatedDatabase() : null;
  const pool = database?.pool ?? createPool(process.env.TEST_DATABASE_URL);
  const broker = new DynsecBroker(mqtt.management);
  const appBroker = wrapBroker(broker);
  const sessions = new AccountSessions(pool, 300);
  const devices = new DeviceStore(pool);
  const revocations = new Revocations(pool, appBroker);
  const leases = new ManagedLeases(pool, appBroker, { ...mqtt, lifetimeSeconds });
  const app = buildApp({ checkReady: async () => {}, sessions, devices, revocations, leases });
  t.after(async () => {
    await app.close();
    if (database) await database.close();
    else await pool.end();
  });
  await migrateDatabase(pool);

  async function account() {
    const login = 'broker-test-' + randomUUID();
    const password = 'disposable broker test account';
    const user = await sessions.register(login, password);
    return { ...user, ...await sessions.login(login, password) };
  }

  function request(user, method, url, payload) {
    const headers = user ? { authorization: 'Bearer ' + user.accessToken } : {};
    return app.inject({ method, url, payload, headers });
  }

  async function provision(owner, deviceId = 'tracker-' + randomUUID()) {
    await devices.provision(deviceId, 'Broker test tracker', owner.id);
    return '/v1/devices/' + deviceId;
  }

  async function share(owner, viewer, device) {
    const url = device + '/shares';
    assert.equal((await request(owner, 'POST', url, { viewerId: viewer.id, role: 'viewer' })).statusCode, 204);
    const { shares } = (await request(owner, 'GET', url)).json();
    return url + '/' + shares.find(share => share.viewerId === viewer.id).id;
  }

  async function grant(user, device, path = 'mqtt-session') {
    const response = await request(user, 'POST', device + '/' + path, {});
    assert.equal(response.statusCode, 200, response.statusCode === 200 ? undefined : response.body);
    assert.equal(response.headers['cache-control'], 'no-store');
    return response.json();
  }

  function independentClient(grant, extra = {}) {
    const client = connect(grant.url, {
      clientId: grant.clientId,
      username: grant.username,
      password: grant.password,
      ca: mqtt.management.ca,
      rejectUnauthorized: true,
      protocolVersion: 5,
      reconnectPeriod: 0,
      connectTimeout: 4_000,
      clean: true,
      ...extra,
    });
    client.on('error', () => {});
    t.after(() => client.end(true));
    return client;
  }

  async function open(grant, extra) {
    const client = independentClient(grant, extra);
    await once(client, 'connect', { signal: AbortSignal.timeout(4_500) });
    return client;
  }

  async function refused(grant, extra) {
    const client = independentClient(grant, extra);
    await assert.rejects(once(client, 'connect', { signal: AbortSignal.timeout(4_500) }),
      error => [134, 135].includes(error.code));
  }

  return { pool, broker, sessions, app, account, provision, share, grant, request, independentClient, open, refused };
}

async function subscribe(client, topic) {
  const [grant] = await client.subscribeAsync(topic, { qos: 1 });
  assert.equal(grant.qos, 1);
}

async function subscriptionDenied(client, filter) {
  await assert.rejects(client.subscribeAsync(filter, { qos: 1 }), error => error.packet?.granted?.[0] === 135);
}

async function publishDenied(client, topic) {
  await assert.rejects(client.publishAsync(topic, 'denied', { qos: 1 }), error => error.code === 135);
}

async function deliver(publisher, viewers, topic, payload, retain = false) {
  const received = viewers.map(async viewer => {
    const [receivedTopic, body] = await once(viewer, 'message', { signal: AbortSignal.timeout(2_000) });
    assert.equal(receivedTopic, topic);
    assert.equal(body.toString(), payload);
  });
  await Promise.all([publisher.publishAsync(topic, payload, { qos: 1, retain }), ...received]);
}

function disconnect(client, timeout = 6_000) {
  return once(client, 'close', { signal: AbortSignal.timeout(timeout) });
}

async function openAfterRestart(open, lease) {
  const deadline = Date.now() + 5_000;
  for (;;) {
    try {
      return await open(lease);
    } catch (error) {
      if (error.code !== 'ECONNREFUSED' || Date.now() >= deadline) throw error;
      await delay(100);
    }
  }
}

test('device leases enforce exact viewer and publisher policy over WSS and MQTT/TLS', async t => {
  const { account, provision, share, grant, request, independentClient, open, refused } = await setup(t);
  const owner = await account();
  const viewer = await account();
  const outsider = await account();
  const device = await provision(owner);
  const secondDevice = await provision(outsider);
  await share(owner, viewer, device);

  for (const [user, endpoint, expected] of [
    [null, 'mqtt-session', 401],
    [outsider, 'mqtt-session', 403],
    [outsider, 'publisher-session', 403],
    [viewer, 'publisher-session', 403],
  ]) {
    assert.equal((await request(user, 'POST', device + '/' + endpoint, {})).statusCode, expected);
  }
  assert.equal((await request(owner, 'POST', device + '/mqtt-session', { purpose: 'publish' })).statusCode, 400);

  const publisherGrant = await grant(owner, device, 'publisher-session');
  const viewerGrant = await grant(viewer, device);
  const topicPrefix = 'heading/v1/devices/' + viewerGrant.deviceId;
  assert.deepEqual(viewerGrant.topics, [topicPrefix + '/telemetry', topicPrefix + '/status']);
  assert.deepEqual(publisherGrant.topics, viewerGrant.topics);
  const [telemetry, status] = viewerGrant.topics;
  const otherGrant = await grant(outsider, secondDevice);
  const [otherTelemetry] = otherGrant.topics;
  const allowedViewer = await open(viewerGrant);
  const otherViewer = await open(otherGrant);
  const publisher = await open(publisherGrant, {
    will: { topic: status, payload: 'offline', retain: true, qos: 1 },
  });
  await refused(viewerGrant, { clientId: 'wrong-' + randomUUID() });
  const untrusted = independentClient(viewerGrant, { ca: [] });
  await assert.rejects(once(untrusted, 'connect', { signal: AbortSignal.timeout(4_500) }),
    error => ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'SELF_SIGNED_CERT_IN_CHAIN']
      .includes(error.code));
  assert.ok(allowedViewer.connected);

  await subscribe(allowedViewer, telemetry);
  await subscribe(allowedViewer, status);
  await subscribe(otherViewer, otherTelemetry);
  const unexpectedMessages = [];
  otherViewer.on('message', topic => unexpectedMessages.push(topic));

  await subscriptionDenied(otherViewer, telemetry);
  await subscriptionDenied(allowedViewer, otherTelemetry);
  await subscriptionDenied(allowedViewer, telemetry.replace(/telemetry$/, '+'));
  await subscriptionDenied(allowedViewer, 'heading/v1/#');
  await subscriptionDenied(allowedViewer, '$share/team/' + telemetry);
  await subscriptionDenied(allowedViewer, '$CONTROL/dynamic-security/v1/response');
  await subscriptionDenied(publisher, telemetry);
  await publishDenied(allowedViewer, telemetry);
  await publishDenied(allowedViewer, '$CONTROL/dynamic-security/v1');
  await publishDenied(publisher, otherTelemetry);
  await publishDenied(publisher, '$CONTROL/wditgf/lease-guard/v1');

  await deliver(publisher, [allowedViewer], telemetry, 'sample-1');
  await deliver(publisher, [allowedViewer], status, 'online', true);
  const will = once(allowedViewer, 'message', { signal: AbortSignal.timeout(2_000) });
  publisher.stream.destroy();
  const [willTopic, willPayload] = await will;
  assert.equal(willTopic, status);
  assert.equal(willPayload.toString(), 'offline');
  assert.deepEqual(unexpectedMessages, []);

  const renewal = await grant(viewer, device);
  assert.notEqual(renewal.username, viewerGrant.username);
  assert.notEqual(renewal.clientId, viewerGrant.clientId);
  assert.ok(renewal.password !== viewerGrant.password);

  const legacyProtocolViewer = await open(renewal, { protocolVersion: 4 });
  await subscribe(legacyProtocolViewer, telemetry);
  const renewedPublisher = await open(await grant(owner, device, 'publisher-session'));
  await deliver(renewedPublisher, [allowedViewer, legacyProtocolViewer], telemetry, 'sample-2');
});

test('share revocation disconnects every lease for that share while live delivery continues', async t => {
  const { account, provision, share, grant, request, open, refused } = await setup(t);
  const owner = await account();
  const viewer = await account();
  const other = await account();
  const device = await provision(owner);
  const revocationUrl = await share(owner, viewer, device);
  await share(owner, other, device);
  const firstGrant = await grant(viewer, device);
  const secondGrant = await grant(viewer, device);
  const first = await open(firstGrant);
  const second = await open(secondGrant);
  const control = await open(await grant(other, device));
  const publisher = await open(await grant(owner, device, 'publisher-session'));
  const [telemetry, status] = firstGrant.topics;
  await Promise.all([first, second, control].map(client => subscribe(client, telemetry)));
  await deliver(publisher, [first, second, control], telemetry, 'sample-10');
  await publisher.publishAsync(status, 'retained', { qos: 1, retain: true });

  const [response] = await Promise.all([
    request(owner, 'DELETE', revocationUrl),
    disconnect(first),
    disconnect(second),
  ]);
  assert.equal(response.statusCode, 204);
  await refused(firstGrant);
  await refused(secondGrant);
  assert.equal((await request(viewer, 'POST', device + '/mqtt-session', {})).statusCode, 403);
  assert.equal((await request(owner, 'DELETE', revocationUrl)).statusCode, 204);
  assert.deepEqual((await request(viewer, 'GET', '/v1/devices')).json(), { devices: [] });
  await deliver(publisher, [control], telemetry, 'sample-11');
});

test('blocking a username on The Guy disconnects all its sessions and restore issues a new lease', async t => {
  const { account, sessions, provision, grant, request, open, refused } = await setup(t, { isolated: true });
  const owner = await account();
  const viewer = await account();
  const device = await provision(owner, 'demo-001');
  const otherViewer = await account();
  const secondSession = await sessions.login(viewer.login, 'disposable broker test account');
  const firstGrant = await grant(viewer, device);
  const secondGrant = await grant(secondSession, device);
  const first = await open(firstGrant);
  const second = await open(secondGrant);
  const control = await open(await grant(otherViewer, device));
  const publisher = await open(await grant(owner, device, 'publisher-session'));
  const [telemetry] = firstGrant.topics;
  assert.equal(telemetry, 'heading/v1/devices/demo-001/telemetry');
  await Promise.all([first, second, control].map(client => subscribe(client, telemetry)));
  assert.equal((await request(viewer, 'POST', device + '/publisher-session', {})).statusCode, 403);
  await publishDenied(first, telemetry);
  await deliver(publisher, [first, second, control], telemetry, 'before block');

  const accessPath = device + '/viewers/' + viewer.login.toUpperCase();
  const [blocked] = await Promise.all([
    request(owner, 'PUT', accessPath, { blocked: true }),
    disconnect(first),
    disconnect(second),
  ]);
  assert.equal(blocked.statusCode, 200);
  assert.deepEqual(blocked.json(), { username: viewer.login, blocked: true, cleanupPending: false });
  await deliver(publisher, [control], telemetry, 'while blocked');
  await refused(firstGrant);
  await refused(secondGrant);
  const signedInAgain = await sessions.login(viewer.login, 'disposable broker test account');
  assert.deepEqual((await request(signedInAgain, 'GET', '/v1/devices')).json(), { devices: [] });
  assert.equal((await request(signedInAgain, 'POST', device + '/mqtt-session', {})).statusCode, 403);

  const restored = await request(owner, 'PUT', accessPath, { blocked: false });
  assert.equal(restored.statusCode, 200);
  assert.deepEqual(restored.json(), { username: viewer.login, blocked: false, cleanupPending: false });
  const freshGrant = await grant(signedInAgain, device);
  assert.notEqual(freshGrant.username, firstGrant.username);
  const reconnected = await open(freshGrant);
  await subscribe(reconnected, telemetry);
  await deliver(publisher, [reconnected, control], telemetry, 'after restore');
});

test('logout revokes MQTT leases for its account session only', async t => {
  const { account, sessions, provision, grant, request, open, refused } = await setup(t);
  const owner = await account();
  const secondSession = await sessions.login(owner.login, 'disposable broker test account');
  const device = await provision(owner);
  const publisherGrant = await grant(owner, device, 'publisher-session');
  const viewerGrant = await grant(secondSession, device);
  const publisher = await open(publisherGrant);
  const viewer = await open(viewerGrant);

  const [response] = await Promise.all([request(owner, 'POST', '/v1/auth/logout'), disconnect(publisher)]);
  assert.equal(response.statusCode, 204);
  await refused(publisherGrant);
  assert.equal((await request(owner, 'POST', device + '/publisher-session', {})).statusCode, 401);
  assert.equal((await request(secondSession, 'GET', '/v1/me')).statusCode, 200);
  const newPublisher = await open(await grant(secondSession, device, 'publisher-session'));
  const [telemetry] = viewerGrant.topics;
  await subscribe(viewer, telemetry);
  await deliver(newPublisher, [viewer], telemetry, 'sample-20');
});

test('a failed removal remains retryable across API and worker restarts', async t => {
  let removalAvailable = false;
  const { pool, broker, app, account, provision, share, grant, request, open, refused } = await setup(t, {
    wrapBroker: real => ({
      createIdentity: identity => real.createIdentity(identity),
      async removeIdentity(username) {
        if (!removalAvailable) throw new Error('Test removal outage');
        await real.removeIdentity(username);
      },
    }),
  });
  const owner = await account();
  const viewer = await account();
  const device = await provision(owner);
  const revokeUrl = await share(owner, viewer, device);
  const lease = await grant(viewer, device);
  const client = await open(lease);
  assert.equal((await request(owner, 'DELETE', revokeUrl)).statusCode, 503);
  assert.equal((await request(viewer, 'POST', device + '/mqtt-session', {})).statusCode, 403);
  const newShare = await share(owner, viewer, device);
  assert.notEqual(newShare, revokeUrl);
  assert.equal((await request(viewer, 'POST', device + '/mqtt-session', {})).statusCode, 503);

  await app.close();
  const job = await pool.query(
    `SELECT job.attempts, job.finished_at, job.last_error
     FROM broker_jobs AS job JOIN mqtt_leases AS lease ON lease.id = job.lease_id WHERE lease.username = $1`,
    [lease.username],
  );
  assert.deepEqual(job.rows, [{ attempts: 1, finished_at: null, last_error: 'Broker removal could not be confirmed.' }]);
  removalAvailable = true;
  await delay(1_050);
  await Promise.all([disconnect(client), new Revocations(pool, broker).reconcile()]);
  await refused(lease);
});

test('a concurrent share removal cannot leave an issued credential valid after enforcement', async t => {
  const brokerCreated = Promise.withResolvers();
  const finishCreation = Promise.withResolvers();
  const { account, provision, share, request, refused } = await setup(t, {
    wrapBroker: real => ({
      async createIdentity(identity) {
        await real.createIdentity(identity);
        brokerCreated.resolve();
        await finishCreation.promise;
      },
      removeIdentity: username => real.removeIdentity(username),
    }),
  });
  const owner = await account();
  const viewer = await account();
  const device = await provision(owner);
  const revokeUrl = await share(owner, viewer, device);
  const issuance = request(viewer, 'POST', device + '/mqtt-session', {});
  const first = await Promise.race([brokerCreated.promise, issuance]);
  assert.equal(first, undefined, first?.statusCode === 200 ? undefined : first?.body);
  const removal = request(owner, 'DELETE', revokeUrl);
  // The issue transaction has created the identity and still owns the device lock.
  await delay(50);
  finishCreation.resolve();
  const [issued, removed] = await Promise.all([issuance, removal]);
  assert.equal(issued.statusCode, 200);
  assert.equal(removed.statusCode, 204);
  await refused(issued.json());
  assert.equal((await request(viewer, 'POST', device + '/mqtt-session', {})).statusCode, 403);
});

test('an interrupted issuance reservation is cleaned up by a fresh worker', async t => {
  const { pool, broker, app, account, provision, grant, open, refused } = await setup(t);
  const owner = await account();
  const device = await provision(owner);
  const lease = await grant(owner, device);
  const client = await open(lease);
  // Reproduce the durable state left after a crash between broker creation and activation.
  await pool.query(`
    UPDATE mqtt_leases SET state = 'pending', issued_at = clock_timestamp() - interval '31 seconds'
    WHERE username = $1
  `, [lease.username]);
  await app.close();
  await Promise.all([disconnect(client), new Revocations(pool, broker).reconcile()]);
  await refused(lease);
});

test('broker cuts off expiry with the API closed and refuses reuse after restart', async t => {
  const { pool, broker, app, account, provision, grant, open, refused } = await setup(t);
  const owner = await account();
  const device = await provision(owner);
  const controlAccount = await account();
  const control = await grant(controlAccount, await provision(controlAccount));

  // Leave the account valid for less time than the configured MQTT lifetime.
  const expiry = await pool.query(
    `UPDATE account_sessions SET expires_at = clock_timestamp() + interval '8 seconds'
     WHERE user_id = $1 RETURNING expires_at`,
    [owner.id],
  );
  const lease = await grant(owner, device);
  const expiresAt = Date.parse(lease.expiresAt);
  assert.ok(expiresAt <= expiry.rows[0].expires_at.getTime());
  const client = await open(lease);
  await subscribe(client, lease.topics[0]);
  await app.close();

  await disconnect(client, 13_000);
  assert.ok(Date.now() >= expiresAt - 500);
  assert.ok(Date.now() < expiresAt + 3_000);
  await refused(lease);
  assert.equal((await pool.query('SELECT state FROM mqtt_leases WHERE username = $1', [lease.username])).rows[0].state,
    'active', 'the worker did not enforce expiry');

  if (testContainer) {
    const docker = await testDocker();
    // A separate valid lease proves the restart preserved and loaded Dynamic Security state.
    await docker('restart', '--time', '2', testContainer);
    await openAfterRestart(open, control);
    await refused(lease);
  }

  await new Revocations(pool, broker).reconcile();
  assert.equal((await pool.query('SELECT state FROM mqtt_leases WHERE username = $1', [lease.username])).rows[0].state,
    'revoked');
});

test('revocation waits for writable broker state and survives a restart', { skip: !testContainer }, async t => {
  const docker = await testDocker();
  const { account, provision, share, grant, request, open, refused } = await setup(t);
  const owner = await account();
  const viewer = await account();
  const device = await provision(owner);
  const revokeUrl = await share(owner, viewer, device);
  const lease = await grant(viewer, device);
  const control = await grant(owner, device);
  const client = await open(lease);

  const pendingFile = '/mosquitto/data/dynamic-security.json.new';
  const changeBlocker = command => docker('exec', testContainer, command, pendingFile);
  await changeBlocker('mkdir');
  try {
    const [pending] = await Promise.all([request(owner, 'DELETE', revokeUrl), disconnect(client, 8_000)]);
    assert.equal(pending.statusCode, 503);
    await refused(lease);
  } finally {
    await changeBlocker('rmdir');
  }

  assert.equal((await request(owner, 'DELETE', revokeUrl)).statusCode, 204);
  await docker('restart', '--time', '2', testContainer);
  await openAfterRestart(open, control);
  await refused(lease);
});
