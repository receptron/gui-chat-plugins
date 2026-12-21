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
