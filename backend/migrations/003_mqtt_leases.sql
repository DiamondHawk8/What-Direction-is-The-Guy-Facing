ALTER TABLE device_shares ADD COLUMN revoked_at timestamptz;
ALTER TABLE device_shares DROP CONSTRAINT device_shares_device_id_viewer_id_key;
CREATE UNIQUE INDEX device_shares_active_pair ON device_shares (device_id, viewer_id) WHERE revoked_at IS NULL;

CREATE TABLE mqtt_leases (
    id uuid PRIMARY KEY,
    account_session_id uuid NOT NULL REFERENCES account_sessions(id),
    device_id text NOT NULL REFERENCES devices(id),
    share_id uuid REFERENCES device_shares(id),
    purpose text NOT NULL CHECK (purpose IN ('view', 'publish')),
    username text NOT NULL UNIQUE,
    client_id text NOT NULL UNIQUE,
    issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL CHECK (expires_at > issued_at),
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'active', 'revoked')),
    revoked_at timestamptz
);

CREATE INDEX mqtt_leases_session_idx ON mqtt_leases (account_session_id);
CREATE INDEX mqtt_leases_share_idx ON mqtt_leases (share_id) WHERE share_id IS NOT NULL;
CREATE INDEX mqtt_leases_expiry_idx ON mqtt_leases (expires_at) WHERE state <> 'revoked';

CREATE TABLE broker_jobs (
    lease_id uuid PRIMARY KEY REFERENCES mqtt_leases(id),
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    finished_at timestamptz,
    last_error text
);

CREATE INDEX broker_jobs_pending_idx ON broker_jobs (next_attempt_at) WHERE finished_at IS NULL;
