-- One site for everything made with these assistants: what was a table of
-- 3D models becomes a table of works, each of a kind, so that a maker's page
-- shows all of theirs. Every model shared so far is kept, with its id (and
-- so its address) as it was.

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
INSERT INTO works (id, user_id, kind, title, title_key, script, card, listed, hidden, created_at, updated_at)
  SELECT id, user_id, 'shape', title, title_key, script, card, listed, hidden, created_at, updated_at FROM shapes;
DROP TABLE shapes;
CREATE INDEX works_user ON works (user_id, updated_at);

-- A draft is of a kind too.
CREATE TABLE drafts_of_kinds (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  script     TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
INSERT INTO drafts_of_kinds (id, user_id, kind, title, script, expires_at)
  SELECT id, user_id, 'shape', title, script, expires_at FROM drafts;
DROP TABLE drafts;
ALTER TABLE drafts_of_kinds RENAME TO drafts;
CREATE INDEX drafts_expires ON drafts (expires_at);

-- A report is of a work.
CREATE TABLE reports_of_works (
  id         TEXT PRIMARY KEY,
  work_id    TEXT NOT NULL,
  reason     TEXT NOT NULL,
  created_at TEXT NOT NULL
);
INSERT INTO reports_of_works (id, work_id, reason, created_at)
  SELECT id, shape_id, reason, created_at FROM reports;
DROP TABLE reports;
ALTER TABLE reports_of_works RENAME TO reports;
CREATE INDEX reports_work ON reports (work_id);

-- A site has more than one MCP server now, and a token is for one of them:
-- which one is kept from the moment it is asked. (A request waits ten
-- minutes at most: the ones waiting now are asked again.)
DROP TABLE oauth_requests;
CREATE TABLE oauth_requests (
  id             TEXT PRIMARY KEY,
  client_id      TEXT NOT NULL,
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  state          TEXT,
  resource       TEXT NOT NULL, -- the MCP server the token is asked for
  expires_at     INTEGER NOT NULL
);
