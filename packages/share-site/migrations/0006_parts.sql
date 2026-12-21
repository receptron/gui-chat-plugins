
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
