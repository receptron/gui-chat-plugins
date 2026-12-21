-- A superseded work image may still belong to a pinned part version.
CREATE INDEX part_texture ON part_versions(json_extract(data,'$.textureKey'));
