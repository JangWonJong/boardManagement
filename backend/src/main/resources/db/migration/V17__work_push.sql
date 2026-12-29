CREATE TABLE work_push_devices (
    endpoint varchar(1800) PRIMARY KEY,
    username varchar(64) NOT NULL REFERENCES accounts(username) ON DELETE CASCADE,
    password_version integer NOT NULL,
    p256dh varchar(87) NOT NULL,
    auth varchar(22) NOT NULL,
    subscribed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX work_push_by_user ON work_push_devices(username);
