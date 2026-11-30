import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { queueRevocations } from './broker/jobs.js';
import { transaction } from './db/pool.js';
import { HttpError } from './httpError.js';

// Keep device IDs compatible with the heading/v1 telemetry topics.
export const DEVICE_ID_PATTERN = '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$';
export const UUID_PATTERN = '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$';

type Device = { id: string; name: string; role: 'owner' | 'viewer' };
type Share = { id: string; viewerId: string };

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
       WHERE devices.owner_id = $1 OR device_shares.id IS NOT NULL
       ORDER BY devices.id`,
      [accountId],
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
      await this.requireOwner(client, deviceId, accountId);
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
      await this.requireOwner(client, deviceId, accountId);
      const { rowCount } = await client.query(
        'UPDATE device_shares SET revoked_at = COALESCE(revoked_at, now()) WHERE device_id = $1 AND id = $2',
        [deviceId, shareId],
      );
      if (rowCount !== 1) throw new HttpError(404, 'Share not found for this device.');
      await queueRevocations(client, { shareId });
    });
  }

  private async requireOwner(client: PoolClient, deviceId: string, accountId: string): Promise<void> {
    // Serialize permission changes and lease issuance on the device row.
    const { rowCount } = await client.query(
      'SELECT id FROM devices WHERE id = $1 AND owner_id = $2 FOR UPDATE',
      [deviceId, accountId],
    );
    if (rowCount !== 1) throw new HttpError(403, 'Only the device owner can manage sharing.');
  }

  private async requireUser(client: PoolClient, accountId: string, message: string): Promise<void> {
    const { rowCount } = await client.query('SELECT id FROM users WHERE id = $1', [accountId]);
    if (rowCount !== 1) throw new HttpError(404, message);
  }
}
