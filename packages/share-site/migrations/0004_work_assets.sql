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
