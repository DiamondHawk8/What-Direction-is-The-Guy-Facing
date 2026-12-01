import { randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { AccountSession } from '../auth/sessions.js';
import { transaction } from '../db/pool.js';
import { THE_GUY_DEVICE_ID } from '../devices.js';
import { HttpError } from '../httpError.js';
import { hasPendingRevocations, queueRevocations } from './jobs.js';
import { deviceTopics } from './policy.js';
import type { Broker, LeasePurpose } from './policy.js';

type LeaseOptions = { viewerUrl: string; publisherUrl: string; lifetimeSeconds: number };
type Authorization = { shareId: string | null; expiresAt: Date };

export class ManagedLeases {
  constructor(
    private readonly db: Pool,
    private readonly broker: Broker,
    private readonly options: LeaseOptions,
  ) {}

  private async authorize(
    client: PoolClient, session: AccountSession, deviceId: string, purpose: LeasePurpose,
  ): Promise<Authorization> {
    // Logout locks the same session. Access changes and provisioning lock the same device.
    const { rows: [currentSession] } = await client.query<{ expires_at: Date }>(
      `SELECT expires_at FROM account_sessions
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > clock_timestamp()
       FOR UPDATE`,
      [session.id, session.user.id],
    );
    if (!currentSession) throw new HttpError(401, 'Sign in to continue.');

    const { rows: [device] } = await client.query<{ owner_id: string }>(
      'SELECT owner_id FROM devices WHERE id = $1 FOR UPDATE',
      [deviceId],
    );
    if (!device) throw new HttpError(403, 'You do not have access to this device.');
    if (device.owner_id === session.user.id) {
      return { shareId: null, expiresAt: currentSession.expires_at };
    }
    if (purpose === 'publish') throw new HttpError(403, 'Only the device owner can publish.');

    if (deviceId === THE_GUY_DEVICE_ID) {
      const viewerId = session.user.id;
      const { rowCount: blocked } = await client.query(
        'SELECT 1 FROM device_viewer_blocks WHERE device_id = $1 AND viewer_id = $2',
        [deviceId, viewerId],
      );
      if (blocked) throw new HttpError(403, 'You do not have access to this device.');
      if (await hasPendingRevocations(client, { deviceId, viewerId })) {
        throw new HttpError(503, 'Broker revocation is pending. Retry shortly.');
      }
      return { shareId: null, expiresAt: currentSession.expires_at };
    }

    const { rows: [share] } = await client.query<{ id: string }>(
      'SELECT id FROM device_shares WHERE device_id = $1 AND viewer_id = $2 AND revoked_at IS NULL',
      [deviceId, session.user.id],
    );
    if (!share) throw new HttpError(403, 'You do not have access to this device.');
    const { rowCount: pendingRemoval } = await client.query(
      `SELECT 1 FROM device_shares AS share
       JOIN mqtt_leases AS lease ON lease.share_id = share.id
       JOIN broker_jobs AS job ON job.lease_id = lease.id
       WHERE share.device_id = $1 AND share.viewer_id = $2 AND share.revoked_at IS NOT NULL
         AND job.finished_at IS NULL LIMIT 1`,
      [deviceId, session.user.id],
    );
    if (pendingRemoval) throw new HttpError(503, 'Broker revocation is pending. Retry shortly.');

    return { shareId: share.id, expiresAt: currentSession.expires_at };
  }

  async issue(session: AccountSession, deviceId: string, purpose: LeasePurpose) {
    const leaseId = randomUUID();
    const clientId = 'wditgf-' + leaseId;
    const password = randomBytes(32).toString('base64url');

    // Record the identity before touching the broker so a crashed process leaves work to reconcile.
    const reservation = await transaction(this.db, async client => {
      const { shareId, expiresAt: sessionExpiry } = await this.authorize(client, session, deviceId, purpose);
      const { rows: [{ now }] } = await client.query<{ now: Date }>('SELECT clock_timestamp() AS now');
      const expiresAtSeconds = Math.floor(
        Math.min(sessionExpiry.getTime(), now.getTime() + this.options.lifetimeSeconds * 1_000) / 1_000,
      );
      if (expiresAtSeconds * 1_000 <= now.getTime() + 5_000) {
        throw new HttpError(401, 'Your account session is expiring. Sign in again.');
      }
      const expiresAt = new Date(expiresAtSeconds * 1_000);
      const username = 'wditgf-lease-' + expiresAtSeconds + '-' + leaseId.replaceAll('-', '');
      await client.query(
        `INSERT INTO mqtt_leases (id, account_session_id, device_id, share_id, purpose, username, client_id, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [leaseId, session.id, deviceId, shareId, purpose, username, clientId, expiresAt],
      );
      return { shareId, username, expiresAt };
    });

    try {
      await transaction(this.db, async client => {
        const permission = await this.authorize(client, session, deviceId, purpose);
        if (permission.shareId !== reservation.shareId) throw new HttpError(403, 'Device access changed.');
        const { rowCount } = await client.query(
          `SELECT id FROM mqtt_leases WHERE id = $1 AND state = 'pending'
             AND expires_at > clock_timestamp() FOR UPDATE`,
          [leaseId],
        );
        if (!rowCount) throw new HttpError(503, 'The credential request expired. Try again.');
        try {
          await this.broker.createIdentity({ deviceId, purpose, username: reservation.username, clientId, password });
        } catch {
          throw new HttpError(503, 'The broker could not issue credentials. Retry shortly.');
        }
        const activated = await client.query(
          `UPDATE mqtt_leases SET state = 'active'
           WHERE id = $1 AND expires_at > clock_timestamp()`,
          [leaseId],
        );
        if (!activated.rowCount) throw new HttpError(503, 'The credential request expired. Try again.');
      });
    } catch (error) {
      await transaction(this.db, client => queueRevocations(client, { leaseId }));
      throw error;
    }

    return {
      deviceId,
      url: purpose === 'view' ? this.options.viewerUrl : this.options.publisherUrl,
      clientId,
      username: reservation.username,
      password,
      expiresAt: reservation.expiresAt.toISOString(),
      topics: deviceTopics(deviceId),
    };
  }
}
