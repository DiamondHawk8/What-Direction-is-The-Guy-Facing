import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import test from 'node:test';
import { desktopRequestHandler } from '../scripts/desktop-server.mjs';
import { DESKTOP_ACCOUNT_PATH, DESKTOP_ORIGIN, desktopAccountFetch } from '../src/accounts/desktop.ts';

const remoteApi = 'https://api.example.test/tracker/';

async function accountRequest(handler, path, { method = 'GET', headers = {}, body } = {}) {
  const request = Readable.from(body ? [Buffer.from(body)] : []);
  request.headers = { host: new URL(DESKTOP_ORIGIN).host, ...headers };
  request.url = DESKTOP_ACCOUNT_PATH + path;
  request.method = method;
  const response = new EventEmitter();
  response.writeHead = (status, headers) => { Object.assign(response, { status, headers }); };
  response.end = data => { response.body = data.toString(); };
  await handler(request, response);
  return response;
}

test('the desktop client relays only its configured HTTPS API from the loopback origin', async () => {
  const fetch = desktopAccountFetch(remoteApi, DESKTOP_ORIGIN, async (url, init) => {
    assert.equal(url, DESKTOP_ORIGIN + DESKTOP_ACCOUNT_PATH + 'v1/devices');
    assert.deepEqual(init.headers, { Authorization: 'Bearer sample' });
    return Response.json({ devices: [] });
  });
  const response = await fetch(remoteApi + 'v1/devices', { headers: { Authorization: 'Bearer sample' } });
  assert.deepEqual(await response.json(), { devices: [] });
  assert.throws(() => desktopAccountFetch(remoteApi, 'https://example.test', globalThis.fetch), /local address/);
  assert.throws(() => fetch('https://other.example.test/v1/devices'), /configured HTTPS/);
});

test('the relay preserves account requests and responses and omits unrelated headers', async () => {
  const handler = await desktopRequestHandler(new URL('../', import.meta.url), remoteApi, async (url, options) => {
    assert.equal(url.href, remoteApi + 'v1/devices/demo-001/viewers/another-viewer');
    assert.equal(options.method, 'PUT');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(options.headers, {
      Accept: 'application/json', Authorization: 'Bearer sample', 'Content-Type': 'application/json',
    });
    assert.equal(options.body.toString(), '{"blocked":true}');
    return Response.json({ username: 'another-viewer', blocked: true, cleanupPending: false });
  });
  const result = await accountRequest(handler, 'v1/devices/demo-001/viewers/another-viewer', {
    method: 'PUT', body: '{"blocked":true}',
    headers: { origin: DESKTOP_ORIGIN, authorization: 'Bearer sample', cookie: 'unrelated', 'sec-fetch-site': 'same-origin' },
  });
  assert.equal(result.status, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(JSON.parse(result.body).blocked, true);
});

test('wrong-origin requests and unknown account routes never reach the NAS', async () => {
  let forwarded = 0;
  const handler = await desktopRequestHandler(new URL('../', import.meta.url), remoteApi, async () => {
    forwarded++;
  });
  assert.equal((await accountRequest(handler, 'v1/devices', { headers: { origin: 'https://example.test' } })).status, 403);
  assert.equal((await accountRequest(handler, 'v1/devices', { headers: { host: 'example.test' } })).status, 403);
  assert.equal((await accountRequest(handler, 'v1/devices/demo-001/publisher-session', { method: 'POST' })).status, 404);
  assert.equal((await accountRequest(handler, 'v1/auth/login', {
    method: 'POST', headers: { 'content-length': '20000' },
  })).status, 413);
  assert.equal(forwarded, 0);
});
