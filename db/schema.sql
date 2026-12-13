CREATE TABLE IF NOT EXISTS boardgame_state (
  id integer PRIMARY KEY CHECK (id = 1),
  records jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0)
);

INSERT INTO boardgame_state (id, records)
VALUES (1, '{"staff":[],"shifts":[]}'::jsonb)
ON CONFLICT (id) DO NOTHING;
