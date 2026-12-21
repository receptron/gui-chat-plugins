-- What a site around MCP servers keeps (@gui-chat-plugin/mcp-site): who
-- signed in with X, the assistants signed in for them, what they shared, and
-- what is counted by the day. A site makes these tables in its migrations; D1 and SQLite both take this file as it is. Nothing here is a
-- secret as it is kept: a session, a code and a token are kept as their
-- SHA-256.

-- Somebody who signed in. Theirs is whatever is kept under `id`, never under
-- the handle: a handle changes.
CREATE TABLE users (
  id           TEXT PRIMARY KEY,     -- 16 letters drawn at random
  handle       TEXT NOT NULL,        -- their X username as X writes it, as of their last sign-in
  handle_lower TEXT NOT NULL UNIQUE, -- the handle as it is looked up
  display_name TEXT NOT NULL,
  avatar_url   TEXT,
  blocked      INTEGER NOT NULL DEFAULT 0, -- 1: set aside by whoever runs the site
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

-- Which account elsewhere a user is. X today; another provider is another
-- row, with no change to the tables.
CREATE TABLE identities (
  provider            TEXT NOT NULL, -- 'x'
  provider_sub        TEXT NOT NULL, -- X's own number for the account: it never changes
  provider_created_at TEXT,
  user_id             TEXT NOT NULL REFERENCES users(id),
  created_at          TEXT NOT NULL,
  PRIMARY KEY (provider, provider_sub)
);

-- A browser that is signed in. The cookie holds a token; only its hash is kept.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL, -- seconds since 1970
  created_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

-- An assistant's host that registered itself (RFC 7591). It holds no secret:
-- what it proves is PKCE's.
CREATE TABLE oauth_clients (
  client_id     TEXT PRIMARY KEY,
  client_name   TEXT,
  redirect_uris TEXT NOT NULL, -- JSON array of the addresses a code may be sent to, each matched exactly
  created_at    TEXT NOT NULL
);

-- What a host asked for, while somebody signs in and says yes or no: ten minutes.
CREATE TABLE oauth_requests (
  id             TEXT PRIMARY KEY,
  client_id      TEXT NOT NULL,
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  state          TEXT,
  resource       TEXT NOT NULL, -- the MCP server the token is asked for
  expires_at     INTEGER NOT NULL
);

-- A code, given once and good for five minutes.
CREATE TABLE oauth_codes (
  code_hash      TEXT PRIMARY KEY,
  client_id      TEXT NOT NULL,
  user_id        TEXT NOT NULL REFERENCES users(id),
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  resource       TEXT NOT NULL, -- the MCP server it is for, as the site was reached
  expires_at     INTEGER NOT NULL
);

-- What the host then sends with each call: thirty days.
CREATE TABLE oauth_tokens (
  token_hash TEXT PRIMARY KEY,
  client_id  TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id),
  resource   TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX oauth_tokens_user ON oauth_tokens (user_id);

-- Something somebody shared: a 3D model, a jingle. Its kind says how its
-- source is read and shown; the rest is the same for every kind.
CREATE TABLE works (
  id         TEXT PRIMARY KEY,           -- 10 letters drawn at random
  user_id    TEXT NOT NULL REFERENCES users(id),
  kind       TEXT NOT NULL,              -- 'shape', …: the site's kinds
  title      TEXT NOT NULL,
  title_key  TEXT NOT NULL,              -- the title as two are compared
  script     TEXT NOT NULL,              -- its source, as its kind reads it
  card       BLOB,                       -- the picture its address shows where it is posted (a PNG), drawn when it was shared; in the same row, so the two are always of one work
  listed     INTEGER NOT NULL DEFAULT 1, -- 0: its maker took it off their page; its address still opens
  hidden     INTEGER NOT NULL DEFAULT 0, -- 1: taken down by whoever runs the site
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX works_user ON works (user_id, updated_at);

-- What a tool showed somebody signed in, kept two days so that sharing it
-- does not send it again.
CREATE TABLE drafts (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  script     TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX drafts_expires ON drafts (expires_at);

-- What somebody said is wrong with a work, for whoever runs the site.
CREATE TABLE reports (
  id         TEXT PRIMARY KEY,
  work_id    TEXT NOT NULL,
  reason     TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX reports_work ON reports (work_id);

-- How many times something was done in a day, where there is a most.
CREATE TABLE counts (
  key TEXT PRIMARY KEY, -- what, the day, and by whom
  day TEXT NOT NULL,
  n   INTEGER NOT NULL
);
ALTER TABLE works ADD COLUMN asset_key TEXT;
CREATE TABLE work_assets (
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  asset_key TEXT NOT NULL,
  part INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (work_id, part)
);
CREATE TRIGGER replace_work_asset AFTER UPDATE OF asset_key ON works
BEGIN
  DELETE FROM work_assets WHERE work_id = OLD.id;
END;
-- Register each upload before writing R2. A committed work claims its key
-- atomically. Unclaimed uploads and retired versions are swept by cron.
CREATE TABLE texture_gc (
  asset_key TEXT PRIMARY KEY CHECK (asset_key GLOB 'permanent/*'),
  delete_after INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX texture_gc_due ON texture_gc(delete_after);
CREATE UNIQUE INDEX work_texture ON works(asset_key) WHERE asset_key GLOB 'permanent/*';
CREATE TRIGGER claim_texture AFTER INSERT ON works WHEN NEW.asset_key GLOB 'permanent/*'
BEGIN
  DELETE FROM texture_gc WHERE asset_key = NEW.asset_key;
END;
CREATE TRIGGER exchange_texture AFTER UPDATE OF asset_key ON works WHEN OLD.asset_key IS NOT NEW.asset_key
BEGIN
  DELETE FROM texture_gc WHERE asset_key = NEW.asset_key;
  INSERT INTO texture_gc(asset_key) SELECT OLD.asset_key WHERE OLD.asset_key GLOB 'permanent/*';
END;
CREATE TRIGGER retire_texture AFTER DELETE ON works WHEN OLD.asset_key GLOB 'permanent/*'
BEGIN
  INSERT INTO texture_gc(asset_key) VALUES (OLD.asset_key);
END;

-- A reusable part is an optional publication of a single definition. The
-- version and the work commit together, including on concurrent updates.
ALTER TABLE works ADD COLUMN part TEXT;
CREATE TABLE part_versions (
  path TEXT NOT NULL COLLATE NOCASE,
  version INTEGER NOT NULL,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  PRIMARY KEY(path,version)
);
CREATE INDEX part_work ON part_versions(work_id);
-- Retain only the highest number after deletion, never a deleted source.
CREATE TABLE part_numbers (path TEXT PRIMARY KEY COLLATE NOCASE, version INTEGER NOT NULL);
CREATE TRIGGER number_part BEFORE INSERT ON part_versions
BEGIN
  SELECT CASE WHEN NEW.version<>COALESCE((SELECT version FROM part_numbers WHERE path=NEW.path),0)+1
    OR EXISTS (SELECT 1 FROM part_versions WHERE path=NEW.path AND work_id<>NEW.work_id)
    THEN RAISE(ABORT,'Part version conflict') END;
  INSERT INTO part_numbers VALUES(NEW.path,NEW.version)
    ON CONFLICT(path) DO UPDATE SET version=excluded.version;
END;
CREATE TRIGGER part_created AFTER INSERT ON works WHEN NEW.part IS NOT NULL
BEGIN
  INSERT INTO part_versions VALUES(json_extract(NEW.part,'$.path'),json_extract(NEW.part,'$.version'),NEW.id,NEW.part);
END;
CREATE TRIGGER part_updated AFTER UPDATE OF part ON works WHEN NEW.part IS NOT NULL
BEGIN
  INSERT INTO part_versions VALUES(json_extract(NEW.part,'$.path'),json_extract(NEW.part,'$.version'),NEW.id,NEW.part);
END;

-- Original MCP input when the runnable snapshot differs.
ALTER TABLE works ADD COLUMN source TEXT;
ALTER TABLE drafts ADD COLUMN source TEXT;
-- A superseded work image may still belong to a pinned part version.
CREATE INDEX part_texture ON part_versions(json_extract(data,'$.textureKey'));
