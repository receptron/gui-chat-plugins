-- The Avatar Library: VRM avatars people keep and share. A row is one version
-- of an avatar; the file itself is in a private R2 bucket under
-- avatars/<id>/<version>/<sha256>.vrm. A withdrawn version keeps its row, so
-- that its number is never used again for something else.
CREATE TABLE avatars (
  id         TEXT NOT NULL,              -- 16 hex letters drawn at random; the same for every version
  version    TEXT NOT NULL,              -- "0.14.0"
  major      INTEGER NOT NULL,           -- the version's numbers, to put versions in order
  minor      INTEGER NOT NULL,
  patch      INTEGER NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id),
  name       TEXT NOT NULL,
  sha256     TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('private', 'unlisted', 'public')),
  license    TEXT NOT NULL CHECK (license IN ('CC0-1.0', 'CC-BY-4.0', 'private')),
  ready      INTEGER NOT NULL DEFAULT 0, -- 0: its file is still being stored
  withdrawn  INTEGER NOT NULL DEFAULT 0, -- 1: taken back by its owner
  created_at TEXT NOT NULL,
  PRIMARY KEY (id, version)
);
CREATE INDEX avatars_user ON avatars (user_id, created_at);
CREATE INDEX avatars_listed ON avatars (visibility, created_at);
