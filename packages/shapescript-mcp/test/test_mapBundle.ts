import assert from "node:assert/strict";
import { it } from "node:test";
import { packMaps, unpackMaps, readMapIndex } from "../src/mapBundle";

const pixel = { width: 1, height: 1, data: new Uint8Array([1, 2, 3, 255]) };
it("round trips many named maps from an offset view", () => {
  const assets = Object.fromEntries(
    Array.from({ length: 300 }, (_, i) => [
      "slot-" + i + ".png",
      { ...pixel, data: new Uint8Array([i, 1, 2, 3]) },
    ]),
  );
  const packed = packMaps(assets),
    buffer = new Uint8Array(packed.length + 4);
  buffer.set(packed, 2);
  assert.deepEqual({ ...unpackMaps(buffer.subarray(2, -2)) }, assets);
});
it("checks map names, dimensions, decoded budgets and exact boundaries", () => {
  assert.throws(() => packMaps({ "../a": pixel }));
  assert.throws(() => packMaps({ a: { ...pixel, width: 2 } }));
  const big = {
    width: 2048,
    height: 2048,
    data: new Uint8Array(2048 * 2048 * 4),
  };
  assert.throws(() => packMaps({ a: big, b: big, c: pixel }), /32 MiB/);
  const bytes = packMaps({ a: pixel, b: pixel });
  for (let i = 0; i < bytes.length; i++)
    assert.throws(() => unpackMaps(bytes.subarray(0, i)));
  assert.throws(() => unpackMaps(new Uint8Array([...bytes, 0])));
  for (const [at, v] of [
    [0, 0],
    [4, 255],
    [8, 65],
    [9, 9],
    [13, 47],
    [23, 97],
  ] as const) {
    const bad = bytes.slice();
    bad[at] = v;
    assert.throws(() => unpackMaps(bad));
  }
});

it("checks the shared map index before any PNG fetch and accepts 128 MiB exactly", () => {
  const entries = Array.from({ length: 16 }, (_, i) => ({
    name: i + ".png",
    width: 2048,
    height: 1024,
    checksum: 0xffffffff,
  }));
  const read = (maps: unknown, version = 2) =>
    readMapIndex(new TextEncoder().encode(JSON.stringify({ version, maps })));
  assert.deepEqual(read(entries), entries);
  assert.equal(readMapIndex(packMaps({ one: pixel })), undefined);
  assert.throws(
    () =>
      read([...entries, { name: "extra", width: 1, height: 1, checksum: 0 }]),
    /128 MiB/,
  );
  assert.throws(() => read(entries, 3));
  assert.throws(() => read([entries[0], entries[0]]));
  for (const invalid of [
    { name: "../a" },
    { height: -1 },
    { width: 0.5 },
    { height: 2048 },
    { checksum: 4294967296 },
    { checksum: null },
  ]) {
    assert.throws(() => read([{ ...entries[0], ...invalid }]));
  }
});

it("publishes even small part maps separately and copies just a pinned child by path", async () => {
  const { mapKey, storageKey, sharedViewMap } =
    await import("../src/sharedMap");
  const { loadMaps, publishMaps } = await import("../src/partMaps");
  const files = new Map<string, Uint8Array>();
  const copies: string[] = [];
  const store: import("../src/upload").TextureStore = {
    origin: "https://example.com",
    allow: async () => true,
    save: async () => assert.fail(),
    read: async () => assert.fail(),
    convert: async () => assert.fail(),
    shared: async () => assert.fail("no PNG read while linking and sharing"),
    async publish(key, data) {
      files.set(key, data);
    },
    async copyPublished(from, to) {
      copies.push(from, to);
    },
  };
  const key = "permanent/" + "a".repeat(32) + ".maps";
  const entries = await publishMaps(
    store,
    key,
    { "near.png": pixel, "far.png": pixel },
    true,
  );
  assert.ok(entries);
  assert.deepEqual([...files.keys()], [key + "/0.png", key + "/1.png", key]);
  const manifest = files.get(key);
  assert.ok(manifest);
  assert.deepEqual(readMapIndex(manifest), entries);
  const child = mapKey(key, entries, "far.png");
  assert.equal(storageKey(child), key + "/1.png");
  assert.throws(() => mapKey(key, entries, "absent.png"));
  const id = "abcdefghij";
  const url = store.origin + "/api/textures/" + id + "/" + key + "/1.png";
  assert.equal(sharedViewMap(store.origin, id, child).url, url);
  const { assets, urls } = await loadMaps(
    { textureStore: store },
    new Map([["part-1.png", { key: child, id }]]),
  );
  assert.equal(urls["part-1.png"], url);
  const destination = "permanent/" + "b".repeat(32) + ".maps";
  await publishMaps(store, destination, assets);
  assert.deepEqual(copies, [key + "/1.png", destination + "/0.png"]);
});
