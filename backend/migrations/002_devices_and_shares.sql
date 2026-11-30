CREATE TABLE devices (
    id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$'),
    name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    owner_id uuid NOT NULL REFERENCES users(id)
);

CREATE INDEX devices_owner_idx ON devices (owner_id);

CREATE TABLE device_shares (
    id uuid PRIMARY KEY,
    device_id text NOT NULL REFERENCES devices(id),
    viewer_id uuid NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (device_id, viewer_id)
);

CREATE INDEX device_shares_viewer_idx ON device_shares (viewer_id, device_id);
