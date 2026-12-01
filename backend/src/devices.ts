import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { ACCOUNT_LOGIN, normalizeLogin } from './auth/sessions.js';
import { queueRevocations } from './broker/jobs.js';
import { transaction } from './db/pool.js';
import { HttpError } from './httpError.js';

// Keep device IDs compatible with the heading/v1 telemetry topics.
export const DEVICE_ID_PATTERN = '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$';
export const UUID_PATTERN = '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$';
export const THE_GUY_DEVICE_ID = 'demo-001';

type Device = { id: string; name: string; role: 'owner' | 'viewer' };
type Share = { id: string; viewerId: string };
type ViewerState = { username: string; blocked: boolean; cleanupPending: boolean };

export class DeviceStore {
  constructor(private readonly db: Pool) {}

  async provision(deviceId: string, displayName: string, ownerId: string): Promise<void> {
    const name = displayName.trim();
    if (!new RegExp(DEVICE_ID_PATTERN).test(deviceId) || !name || name.length > 80 ||
        !new RegExp(UUID_PATTERN).test(ownerId)) {
      throw new HttpError(400, 'Enter a valid device ID, display name, and owner account ID.');
    }

    await transaction(this.db, async client => {
      await this.requireUser(client, ownerId, 'Owner account not found.');
      const { rowCount } = await client.query(
        `INSERT INTO devices (id, name, owner_id) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name
         WHERE devices.owner_id = EXCLUDED.owner_id`,
        [deviceId, name, ownerId],
      );
      if (rowCount !== 1) throw new HttpError(409, 'This device already has a different owner.');
    });
  }

  async listVisible(accountId: string): Promise<Device[]> {
    const { rows } = await this.db.query<Device>(
      `SELECT devices.id, devices.name,
              CASE WHEN devices.owner_id = $1 THEN 'owner' ELSE 'viewer' END AS role
       FROM devices
       LEFT JOIN device_shares
         ON device_shares.device_id = devices.id AND device_shares.viewer_id = $1
         AND device_shares.revoked_at IS NULL
       LEFT JOIN device_viewer_blocks AS block ON block.device_id = devices.id AND block.viewer_id = $1
       WHERE devices.owner_id = $1
          OR (devices.id = $2 AND block.viewer_id IS NULL)
          OR (devices.id <> $2 AND device_shares.id IS NOT NULL)
       ORDER BY devices.id`,
      [accountId, THE_GUY_DEVICE_ID],
    );
    return rows;
  }

  async listShares(deviceId: string, accountId: string): Promise<Share[]> {
    return transaction(this.db, async client => {
      await this.requireOwner(client, deviceId, accountId);
      const { rows } = await client.query<Share>(
        `SELECT id, viewer_id AS "viewerId"
         FROM device_shares WHERE device_id = $1 AND revoked_at IS NULL ORDER BY created_at, id`,
        [deviceId],
      );
      return rows;
    });
  }

  async grantShare(deviceId: string, accountId: string, viewerId: string): Promise<void> {
    await transaction(this.db, async client => {
      await this.requireShareOwner(client, deviceId, accountId);
      if (viewerId.toLowerCase() === accountId) throw new HttpError(400, 'You already own this device.');
      await this.requireUser(client, viewerId, 'Viewer account not found.');
      await client.query(
        `INSERT INTO device_shares (id, device_id, viewer_id) VALUES ($1, $2, $3)
         ON CONFLICT (device_id, viewer_id) WHERE revoked_at IS NULL DO NOTHING`,
        [randomUUID(), deviceId, viewerId],
      );
    });
  }

  async removeShare(deviceId: string, accountId: string, shareId: string): Promise<void> {
    await transaction(this.db, async client => {
      await this.requireShareOwner(client, deviceId, accountId);
      const { rowCount } = await client.query(
        'UPDATE device_shares SET revoked_at = COALESCE(revoked_at, now()) WHERE device_id = $1 AND id = $2',
        [deviceId, shareId],
      );
      if (rowCount !== 1) throw new HttpError(404, 'Share not found for this device.');
      await queueRevocations(client, { shareId });
    });
  }

  async listViewers(deviceId: string, ownerId: string): Promise<ViewerState[]> {
    return transaction(this.db, async client => {
      await this.requireViewerOwner(client, deviceId, ownerId);
      return this.viewerStates(client, deviceId, null);
    });
  }

  async setViewerBlocked(deviceId: string, ownerId: string, rawUsername: string, blocked: boolean): Promise<string> {
    const username = normalizeLogin(rawUsername);
    if (!ACCOUNT_LOGIN.test(username)) throw new HttpError(400, 'Enter a valid username.');

    return transaction(this.db, async client => {
      await this.requireViewerOwner(client, deviceId, ownerId);
      const { rows: [viewer] } = await client.query<{ id: string }>('SELECT id FROM users WHERE login = $1', [username]);
      if (!viewer) throw new HttpError(404, 'No account with that username.');
      if (viewer.id === ownerId) throw new HttpError(400, 'The owner keeps access to this device.');

      if (blocked) {
        await client.query(
          'INSERT INTO device_viewer_blocks (device_id, viewer_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [deviceId, viewer.id],
        );
        await queueRevocations(client, { deviceId, viewerId: viewer.id });
      } else {
        await client.query('DELETE FROM device_viewer_blocks WHERE device_id = $1 AND viewer_id = $2', [deviceId, viewer.id]);
      }
      return viewer.id;
    });
  }

  async viewerStatus(deviceId: string, viewerId: string): Promise<ViewerState> {
    const [viewer] = await this.viewerStates(this.db, deviceId, viewerId);
    if (!viewer) throw new HttpError(404, 'Viewer account not found.');
    return viewer;
  }

  private async viewerStates(db: Pool | PoolClient, deviceId: string, viewerId: string | null): Promise<ViewerState[]> {
    const { rows } = await db.query<ViewerState>(
      `SELECT users.login AS username, block.viewer_id IS NOT NULL AS blocked,
              pending.user_id IS NOT NULL AS "cleanupPending"
       FROM users
       LEFT JOIN device_viewer_blocks AS block ON block.viewer_id = users.id AND block.device_id = $1
       LEFT JOIN (
         SELECT DISTINCT session.user_id FROM broker_jobs AS job
         JOIN mqtt_leases AS lease ON lease.id = job.lease_id
         JOIN account_sessions AS session ON session.id = lease.account_session_id
         WHERE lease.device_id = $1 AND lease.purpose = 'view' AND job.viewer_block AND job.finished_at IS NULL
       ) AS pending ON pending.user_id = users.id
       WHERE users.id = $2 OR ($2 IS NULL AND (block.viewer_id IS NOT NULL OR pending.user_id IS NOT NULL))
       ORDER BY users.login`,
      [deviceId, viewerId],
    );
    return rows;
  }

  private async requireViewerOwner(client: PoolClient, deviceId: string, ownerId: string): Promise<void> {
    if (deviceId !== THE_GUY_DEVICE_ID) throw new HttpError(404, 'This tracker uses sharing.');
    await this.requireOwner(client, deviceId, ownerId);
  }

  private async requireShareOwner(client: PoolClient, deviceId: string, ownerId: string): Promise<void> {
    await this.requireOwner(client, deviceId, ownerId);
    if (deviceId === THE_GUY_DEVICE_ID) throw new HttpError(409, 'Use Manage viewers for The Guy.');
  }

  private async requireOwner(client: PoolClient, deviceId: string, accountId: string): Promise<void> {
    // Serialize permission changes and lease issuance on the device row.
    const { rowCount } = await client.query(
      'SELECT id FROM devices WHERE id = $1 AND owner_id = $2 FOR UPDATE',
      [deviceId, accountId],
    );
    if (rowCount !== 1) throw new HttpError(403, 'Only the device owner can manage access.');
  }

  private async requireUser(client: PoolClient, accountId: string, message: string): Promise<void> {
    const { rowCount } = await client.query('SELECT id FROM users WHERE id = $1', [accountId]);
    if (rowCount !== 1) throw new HttpError(404, message);
  }
}
