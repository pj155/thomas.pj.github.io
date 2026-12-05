-- Wedding MVP schema (Postgres 13+; gen_random_uuid() is built in).
-- Feeds are read with keyset pagination on (created_at, id), never OFFSET, so
-- new inserts during a burst cannot cause duplicates or gaps between pages:
--   WHERE (created_at, id) < ($cursor_ts, $cursor_id) ORDER BY created_at DESC, id DESC LIMIT $n

CREATE TABLE IF NOT EXISTS messages (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Client-generated id: makes retried POSTs from the offline queue idempotent.
  client_id   uuid        UNIQUE,
  guest_name  text        NOT NULL CHECK (char_length(guest_name) BETWEEN 1 AND 60),
  guest_token uuid        NOT NULL,
  content     text        NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 1000),
  is_pinned   boolean     NOT NULL DEFAULT false,
  -- Admin moderation: hidden messages drop out of the public feed.
  is_hidden   boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS messages_created_at_idx
  ON messages (created_at DESC, id DESC) WHERE NOT is_hidden;
CREATE INDEX IF NOT EXISTS messages_pinned_idx
  ON messages (created_at DESC, id DESC) WHERE is_pinned AND NOT is_hidden;

CREATE TABLE IF NOT EXISTS photos (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    uuid        UNIQUE,
  guest_name   text        NOT NULL CHECK (char_length(guest_name) BETWEEN 1 AND 60),
  guest_token  uuid        NOT NULL,
  -- Matches config/wedding.config.ts event ids; NULL = not tied to an event.
  event_id     text        CHECK (event_id IN ('madhuram-veppu', 'mothiram-maattal', 'holy-matrimony', 'reception-feast')),
  -- https CDN URLs in production; /api/media/ paths for the local dev storage driver.
  thumb_url    text        NOT NULL CHECK (thumb_url ~ '^(https://|/api/media/)'),
  original_url text        NOT NULL CHECK (original_url ~ '^(https://|/api/media/)'),
  caption      text        CHECK (char_length(caption) <= 280),
  is_hidden    boolean     NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Public gallery reads only visible rows; partial indexes keep them small.
CREATE INDEX IF NOT EXISTS photos_created_at_idx
  ON photos (created_at DESC, id DESC) WHERE NOT is_hidden;
CREATE INDEX IF NOT EXISTS photos_event_id_idx
  ON photos (event_id, created_at DESC, id DESC) WHERE NOT is_hidden;
CREATE INDEX IF NOT EXISTS photos_guest_token_idx
  ON photos (guest_token, created_at DESC, id DESC);

-- Admin lists include hidden rows, which the partial indexes above leave out.
CREATE INDEX IF NOT EXISTS messages_admin_idx ON messages (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS photos_admin_idx ON photos (created_at DESC, id DESC);

-- Values the app manages itself, e.g. which version of this file has been applied.
CREATE TABLE IF NOT EXISTS app_settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);

-- Shared rate-limit counters: every server instance sees the same count
-- (used where an in-memory, per-instance limit is not enough, e.g. admin login).
CREATE TABLE IF NOT EXISTS rate_limits (
  key          text        NOT NULL,
  window_start timestamptz NOT NULL,
  count        integer     NOT NULL,
  PRIMARY KEY (key, window_start)
);
