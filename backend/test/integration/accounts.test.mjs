import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../../dist/app.js';
import { AccountSessions } from '../../dist/auth/sessions.js';
import { migrateDatabase } from '../../dist/db/migrations.js';
import { createPool } from '../../dist/db/pool.js';

async function setup(t) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const pool = createPool(process.env.TEST_DATABASE_URL);
  const sessions = new AccountSessions(pool, 300);
  const app = buildApp({ checkReady: async () => {}, sessions });
  t.after(async () => {
    await app.close();
    await pool.end();
  });
  await migrateDatabase(pool);

  const sendCredentials = (action, payload) => app.inject({
    method: 'POST', url: `/v1/auth/${action}`, payload,
  });
  const identify = token => app.inject({ url: '/v1/me', headers: { authorization: `Bearer ${token}` } });
  return { app, pool, sendCredentials, identify };
}

test('accounts normalize logins, hash credentials, and revoke only the signing-out session', async t => {
  const { app, pool, sendCredentials, identify } = await setup(t);
  const login = `owner-${randomUUID()}`;
  const password = 'a disposable test password';
  const registered = await sendCredentials('register', { login: ` ${login.toUpperCase()} `, password });
  assert.equal(registered.statusCode, 201);
  const user = registered.json();
  assert.equal(user.login, login);
  assert.deepEqual(Object.keys(user).sort(), ['id', 'login']);

  const duplicate = await sendCredentials('register', { login, password });
  assert.equal(duplicate.statusCode, 409);
  const invalid = await sendCredentials('login', { login, password: 'wrong password' });
  const missing = await sendCredentials('login', { login: 'missing-' + randomUUID(), password });
  assert.equal(invalid.statusCode, 401);
  assert.equal(missing.statusCode, 401);
  assert.deepEqual(invalid.json(), missing.json());

  const credentials = { login, password };
  const first = await sendCredentials('login', credentials);
  assert.equal(first.statusCode, 200);
  assert.equal(first.headers['cache-control'], 'no-store');
  const firstSession = first.json();
  assert.deepEqual(firstSession.user, user);
  assert.ok(Date.parse(firstSession.expiresAt) > Date.now());
  const secondSession = (await sendCredentials('login', credentials)).json();
  assert.notEqual(firstSession.accessToken, secondSession.accessToken);

  const { rows } = await pool.query(`
    SELECT users.password_hash, account_sessions.token_hash
    FROM users JOIN account_sessions ON account_sessions.user_id = users.id
    WHERE users.id = $1
  `, [user.id]);
  assert.equal(rows.length, 2);
  assert.match(rows[0].password_hash, /^argon2id-v1\$/);
  assert.ok(rows.some(row => row.token_hash.equals(createHash('sha256').update(firstSession.accessToken).digest())));
  assert.deepEqual((await identify(firstSession.accessToken)).json(), user);
  assert.equal((await app.inject('/v1/me')).statusCode, 401);

  const logout = await app.inject({
    method: 'POST', url: '/v1/auth/logout', headers: { authorization: `Bearer ${firstSession.accessToken}` },
  });
  assert.equal(logout.statusCode, 204);
  assert.equal((await identify(firstSession.accessToken)).statusCode, 401);
  assert.equal((await identify(secondSession.accessToken)).statusCode, 200);

  await pool.query(`
    UPDATE account_sessions SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
    WHERE user_id = $1 AND revoked_at IS NULL
  `, [user.id]);
  assert.equal((await identify(secondSession.accessToken)).statusCode, 401);
});

test('registration rejects extra fields and login limits failed attempts', async t => {
  const { sendCredentials } = await setup(t);
  const payload = { login: `tester-${randomUUID()}`, password: 'a disposable test password' };
  assert.equal((await sendCredentials('register', { ...payload, role: 'admin' })).statusCode, 400);

  for (let attempt = 0; attempt < 8; attempt++) {
    assert.equal((await sendCredentials('login', payload)).statusCode, 401);
  }
  const blocked = await sendCredentials('login', payload);
  assert.equal(blocked.statusCode, 429);
  assert.ok(blocked.headers['retry-after']);
});
