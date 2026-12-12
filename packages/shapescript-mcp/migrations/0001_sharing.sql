-- Sharing a model (src/site/): who signed in with X, the assistants signed in
-- for them, and the models they shared. Applied with
-- `wrangler d1 migrations apply`; the tests run this file as it is in SQLite.
-- Nothing here is a secret as it is kept: a session, a code and a token are
-- kept as their SHA-256.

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

-- A model somebody shared, under CC BY 4.0. Its address is
-- /shapes/<their handle now>/<id>.
CREATE TABLE shapes (
  id         TEXT PRIMARY KEY,           -- 10 letters drawn at random
  user_id    TEXT NOT NULL REFERENCES users(id),
  title      TEXT NOT NULL,
  title_key  TEXT NOT NULL,              -- the title as two are compared
  script     TEXT NOT NULL,
  card       BLOB,                       -- the picture its address shows where it is posted (a PNG), drawn when it was shared; in the same row, so the two are always of one model
  listed     INTEGER NOT NULL DEFAULT 1, -- 0: its maker took it off their page; its address still opens
  hidden     INTEGER NOT NULL DEFAULT 0, -- 1: taken down by whoever runs the site
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX shapes_user ON shapes (user_id, updated_at);

-- A model the present tool showed somebody signed in, kept two days so that
-- sharing it does not send it again.
CREATE TABLE drafts (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  title      TEXT NOT NULL,
  script     TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX drafts_expires ON drafts (expires_at);

-- Somebody saying a shared model should not be here.
CREATE TABLE reports (
  id         TEXT PRIMARY KEY,
  shape_id   TEXT NOT NULL,
  reason     TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX reports_shape ON reports (shape_id);

-- How many times something was done in a day, where there is a most.
CREATE TABLE counts (
  key TEXT PRIMARY KEY, -- what, the day, and by whom
  day TEXT NOT NULL,
  n   INTEGER NOT NULL
);
