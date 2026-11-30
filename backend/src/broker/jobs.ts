import type { Pool, PoolClient } from 'pg';
import { transaction } from '../db/pool.js';
import { HttpError } from '../httpError.js';
import type { Broker } from './policy.js';

type LeaseScope = { leaseId: string } | { shareId: string } | { sessionId: string };

function leaseFilter(scope: LeaseScope): [column: string, value: string] {
  if ('shareId' in scope) return ['share_id', scope.shareId];
  if ('sessionId' in scope) return ['account_session_id', scope.sessionId];
  return ['id', scope.leaseId];
}

export async function queueRevocations(client: PoolClient, scope: LeaseScope): Promise<void> {
  const [column, value] = leaseFilter(scope);
  await client.query(
    `WITH revoked AS (
       UPDATE mqtt_leases SET state = 'revoked', revoked_at = clock_timestamp()
       WHERE ${column} = $1 AND state <> 'revoked'
       RETURNING id
     )
     INSERT INTO broker_jobs (lease_id) SELECT id FROM revoked
     ON CONFLICT (lease_id) DO NOTHING`,
    [value],
  );
}

export class Revocations {
  private timer?: ReturnType<typeof setInterval>;
  private currentScan?: Promise<void>;

  constructor(private readonly db: Pool, private readonly broker?: Broker) {}

  private async runNextJob(scope?: LeaseScope): Promise<boolean> {
    return transaction(this.db, async client => {
      const [column, value] = scope ? leaseFilter(scope) : [];
      const filter = scope ? `lease.${column} = $1` : 'job.next_attempt_at <= clock_timestamp()';
      const { rows } = await client.query<{ lease_id: string; username: string }>(
        `SELECT job.lease_id, lease.username
         FROM broker_jobs AS job JOIN mqtt_leases AS lease ON lease.id = job.lease_id
         WHERE job.finished_at IS NULL AND ${filter}
         ORDER BY job.next_attempt_at, job.lease_id
         LIMIT 1 FOR UPDATE OF job SKIP LOCKED`,
        scope ? [value] : [],
      );
      const job = rows[0];
      if (!job) return false;

      try {
        if (!this.broker) throw new Error('Broker management is unavailable.');
        await this.broker.removeIdentity(job.username);
      } catch {
        await client.query(
          `UPDATE broker_jobs SET attempts = attempts + 1,
                  next_attempt_at = clock_timestamp() + make_interval(secs => LEAST(60, power(2, LEAST(attempts, 6)))),
                  last_error = 'Broker removal could not be confirmed.'
           WHERE lease_id = $1`,
          [job.lease_id],
        );
        return false;
      }
      await client.query(
        `UPDATE broker_jobs SET attempts = attempts + 1, finished_at = clock_timestamp(), last_error = NULL
         WHERE lease_id = $1`,
        [job.lease_id],
      );
      return true;
    });
  }

  async enforce(scope: LeaseScope): Promise<void> {
    const [column, value] = leaseFilter(scope);
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline && await this.runNextJob(scope)) {
      // Keep this request bounded. The worker handles larger sets and transient failures.
    }
    const { rowCount } = await this.db.query(
      `SELECT 1 FROM broker_jobs AS job JOIN mqtt_leases AS lease ON lease.id = job.lease_id
       WHERE lease.${column} = $1 AND job.finished_at IS NULL LIMIT 1`,
      [value],
    );
    if (rowCount) throw new HttpError(503, 'Broker revocation is pending. Retry shortly.');
  }

  async reconcile(): Promise<void> {
    await this.db.query(`
      WITH abandoned AS (
        SELECT id FROM mqtt_leases
        WHERE state <> 'revoked' AND (
          expires_at <= clock_timestamp() OR
          (state = 'pending' AND issued_at <= clock_timestamp() - interval '30 seconds')
        )
        LIMIT 100 FOR UPDATE SKIP LOCKED
      ), revoked AS (
        UPDATE mqtt_leases SET state = 'revoked', revoked_at = clock_timestamp()
        WHERE id IN (SELECT id FROM abandoned)
        RETURNING id
      )
      INSERT INTO broker_jobs (lease_id) SELECT id FROM revoked
      ON CONFLICT (lease_id) DO NOTHING
    `);
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline && await this.runNextJob()) {
      // Give the API pool a chance to serve foreground requests between scans.
    }
  }

  start(onError: () => void): void {
    const scan = () => {
      if (this.currentScan) return;
      this.currentScan = this.reconcile().catch(onError).finally(() => { this.currentScan = undefined; });
    };
    scan();
    this.timer = setInterval(scan, 1_000);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    await this.currentScan;
  }
}
