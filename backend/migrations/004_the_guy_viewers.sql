CREATE TABLE device_viewer_blocks (
    device_id text NOT NULL REFERENCES devices(id) CHECK (device_id = 'demo-001'),
    viewer_id uuid NOT NULL REFERENCES users(id),
    PRIMARY KEY (device_id, viewer_id)
);

ALTER TABLE broker_jobs ADD COLUMN viewer_block boolean NOT NULL DEFAULT false;

CREATE INDEX mqtt_leases_device_view_idx ON mqtt_leases (device_id, account_session_id)
    WHERE purpose = 'view';

-- A revoked share remains a denial unless the account has an active share today.
INSERT INTO device_viewer_blocks (device_id, viewer_id)
SELECT DISTINCT share.device_id, share.viewer_id
FROM device_shares AS share JOIN devices AS device ON device.id = share.device_id
WHERE share.device_id = 'demo-001' AND share.revoked_at IS NOT NULL AND share.viewer_id <> device.owner_id
  AND NOT EXISTS (
      SELECT 1 FROM device_shares AS active
      WHERE active.device_id = share.device_id AND active.viewer_id = share.viewer_id AND active.revoked_at IS NULL
  );

WITH revoked AS (
    UPDATE mqtt_leases AS lease SET state = 'revoked', revoked_at = clock_timestamp()
    FROM account_sessions AS session, device_viewer_blocks AS block
    WHERE lease.account_session_id = session.id AND lease.device_id = block.device_id
      AND session.user_id = block.viewer_id AND lease.purpose = 'view' AND lease.state <> 'revoked'
    RETURNING lease.id
)
INSERT INTO broker_jobs (lease_id, viewer_block) SELECT id, true FROM revoked
ON CONFLICT (lease_id) DO NOTHING;

-- Preserve pending removals from the earlier sharing policy, including regranted viewers.
UPDATE broker_jobs AS job SET viewer_block = true
FROM mqtt_leases AS lease
JOIN account_sessions AS session ON session.id = lease.account_session_id
WHERE job.lease_id = lease.id AND job.finished_at IS NULL AND lease.device_id = 'demo-001'
  AND lease.purpose = 'view'
  AND (
      EXISTS (SELECT 1 FROM device_shares AS share WHERE share.id = lease.share_id AND share.revoked_at IS NOT NULL)
      OR EXISTS (
          SELECT 1 FROM device_viewer_blocks AS block WHERE block.device_id = lease.device_id AND block.viewer_id = session.user_id
      )
  );
