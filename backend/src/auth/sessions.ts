import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { queueRevocations } from '../broker/jobs.js';
import { transaction } from '../db/pool.js';
import { HttpError } from '../httpError.js';
import { hashPassword, verifyPassword } from './passwords.js';

export type Account = { id: string; login: string };
export type AccountSession = { id: string; user: Account; expiresAt: Date };

export const ACCOUNT_LOGIN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

export function normalizeLogin(value: string): string {
  return value.trim().toLowerCase();
}

function tokenHash(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

export class AccountSessions {
  constructor(private readonly db: Pool, private readonly lifetimeSeconds: number) {}

  async register(rawLogin: string, password: string): Promise<Account> {
    const login = normalizeLogin(rawLogin);
    if (!ACCOUNT_LOGIN.test(login)) {
      throw new HttpError(400, 'Use 3 to 64 letters, digits, dots, underscores, or hyphens for your login.');
    }

    const passwordHash = await hashPassword(password);
    const { rows } = await this.db.query<Account>(
      `INSERT INTO users (id, login, password_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (login) DO NOTHING
       RETURNING id, login`,
      [randomUUID(), login, passwordHash],
    );
    if (!rows[0]) throw new HttpError(409, 'That login is already in use.');
    return rows[0];
  }

  async login(rawLogin: string, password: string) {
    const { rows } = await this.db.query<Account & { password_hash: string }>(
      'SELECT id, login, password_hash FROM users WHERE login = $1',
      [normalizeLogin(rawLogin)],
    );
    const user = rows[0];
    const verified = await verifyPassword(password, user?.password_hash);
    if (!user || !verified) throw new HttpError(401, 'Invalid login or password.');

    const accessToken = randomBytes(32).toString('base64url');
    const result = await this.db.query<{ expires_at: Date }>(
      `INSERT INTO account_sessions (id, user_id, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + ($4::int * interval '1 second'))
       RETURNING expires_at`,
      [randomUUID(), user.id, tokenHash(accessToken), this.lifetimeSeconds],
    );
    return {
      accessToken,
      expiresAt: result.rows[0].expires_at.toISOString(),
      user: { id: user.id, login: user.login },
    };
  }

  async authenticate(authorization?: string, operation: 'authenticate' | 'logout' = 'authenticate'): Promise<AccountSession> {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? '')?.[1];
    if (!token) throw new HttpError(401, 'Sign in to continue.');
    const { rows } = await this.db.query<{ id: string; user_id: string; login: string; expires_at: Date }>(
      `SELECT sessions.id, sessions.user_id, users.login, sessions.expires_at
       FROM account_sessions AS sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = $1 AND sessions.expires_at > now()
         AND (sessions.revoked_at IS NULL OR $2::boolean)`,
      [tokenHash(token), operation === 'logout'],
    );
    const row = rows[0];
    if (!row) throw new HttpError(401, 'Sign in to continue.');
    return { id: row.id, user: { id: row.user_id, login: row.login }, expiresAt: row.expires_at };
  }

  async logout(session: AccountSession): Promise<void> {
    await transaction(this.db, async client => {
      await client.query(
        'UPDATE account_sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL',
        [session.id],
      );
      await queueRevocations(client, { sessionId: session.id });
    });
  }
}
