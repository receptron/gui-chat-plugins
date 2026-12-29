import assert from "node:assert/strict";
import { it } from "node:test";
import {
  textureResponse,
  textureStore,
  type TextureBindings,
} from "../src/textureStore";

it("separates owner access and the view capability and expires both after a day", async () => {
  const png = new Uint8Array([1, 2, 3]);
  const uploaded = new Date();
  let metadata: Record<string, string> = {};
  let path = "";
  const bindings: TextureBindings = {
    SHARE_ORIGIN: "https://share.mulmocast.com",
    TEXTURE_LIMIT: { limit: async ({ key }) => ({ success: key === "alice" }) },
    TEXTURES: {
      list: async () => ({ objects: [], truncated: false }),
      async delete() {},
      async put(key, bytes, opts) {
        assert.deepEqual(bytes, png);
        path = key;
        metadata = opts.customMetadata;
      },
      async head(key) {
        return key === path
          ? { uploaded, customMetadata: metadata, size: png.length }
          : null;
      },
      async get(key) {
        return key === path
          ? {
              uploaded,
              customMetadata: metadata,
              size: png.length,
              body: new Blob([png]).stream(),
              arrayBuffer: async () => png.buffer,
            }
          : null;
      },
    },
    IMAGES: {
      info: async () => ({ format: "image/jpeg", width: 1774, height: 887 }),
      input: () => ({
        output: async (opts) => {
          assert.equal(opts.format, "image/png");
          return { response: () => new Response(png) };
        },
      }),
    },
  };
  const store = textureStore(bindings);
  assert.ok(await store.allow("alice"));
  assert.ok(!(await store.allow("bob")));
  assert.deepEqual(await store.convert(png), png);
  bindings.IMAGES.info = async () => ({
    format: "image/webp",
    width: 2000,
    height: 2000,
  });
  await assert.rejects(store.convert(png), /million/);
  const id = await store.save("alice", png);
  assert.equal(path, "draft/" + id);
  assert.equal(await store.read("bob", id), null);
  const entry = await store.read("alice", id);
  assert.ok(entry);
  const get = (url: string) => textureResponse(new Request(url), bindings);
  assert.equal((await get(entry.url.split("?")[0] ?? "")).status, 404);
  assert.equal(
    (await get(entry.url.replace(/token=.*/, "token=" + id))).status,
    404,
  );
  const res = await get(entry.url);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.equal(res.headers.get("content-length"), "3");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), png);
  uploaded.setTime(Date.now() - 86400000);
  assert.equal((await get(entry.url)).status, 404);
  assert.equal(await store.read("alice", id), null);

  uploaded.setTime(Date.now());
  const model = await store.save("alice", png, "glb");
  const privateModel = await store.read("alice", model);
  assert.ok(privateModel);
  assert.equal(await store.read("bob", model), null);
  const response = await get(privateModel.url);
  assert.equal(response.headers.get("content-type"), "model/gltf-binary");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), png);
  const zip = await store.save("alice", png, "zip");
  const terrain = await store.read("alice", zip);
  assert.ok(terrain);
  assert.equal(
    (await get(terrain.url)).headers.get("content-type"),
    "application/zip",
  );
  const take = await store.save("alice", png, "physics");
  assert.equal(await store.read("bob", take), null);
  const replay = await store.read("alice", take);
  assert.ok(replay);
  const motion = await get(replay.url);
  assert.equal(motion.headers.get("content-type"), "application/json");
  assert.deepEqual(new Uint8Array(await motion.arrayBuffer()), png);
  uploaded.setTime(Date.now() - 86400000);
  assert.equal((await get(replay.url)).status, 404);
});

it("streams a pinned public PNG into a new work without buffering it", async () => {
  const from = "permanent/" + "a".repeat(32) + "-1-1-123.png";
  const parent = "permanent/" + "b".repeat(32);
  const child = parent + ".maps/0.png";
  const copy = parent + "-1-1-123.png";
  const writes: string[] = [];
  const reads: string[] = [];
  let stream: ReadableStream<Uint8Array>;
  const store = textureStore({
    SHARE_ORIGIN: "https://share.mulmocast.com",
    TEXTURE_LIMIT: { limit: async () => ({ success: true }) },
    IMAGES: {
      info: async () => {
        throw Error();
      },
      input() {
        throw Error();
      },
    },
    TEXTURES: {
      list: async () => ({ objects: [], truncated: false }),
      async delete() {},
      async head() {
        return null;
      },
      async get(key) {
        reads.push(key);
        if (key !== from && key !== child) return null;
        stream = new Blob(["encoded image"]).stream();
        return {
          uploaded: new Date(),
          size: 13,
          body: stream,
          arrayBuffer: async () => assert.fail("buffered a published file"),
        };
      },
      async put(key, body, options) {
        assert.equal(body, stream);
        assert.deepEqual(options.customMetadata, {});
        writes.push(key);
      },
    },
  });
  const transfer = store.copyPublished;
  assert.ok(transfer);
  await transfer(from, child);
  await transfer(from, copy);
  await transfer(child, copy);
  await assert.rejects(transfer(copy, child), /unavailable/);
  for (const path of [
    "draft/" + "a".repeat(32),
    parent + ".zip",
    parent + ".physics",
    parent + ".maps/../1.png",
    parent + ".maps/00.png",
  ]) {
    await assert.rejects(transfer(path, copy), /Invalid/);
    await assert.rejects(transfer(from, path), /Invalid/);
  }
  assert.deepEqual(reads, [from, from, child, copy]);
  assert.deepEqual(writes, [child, copy, copy]);
});
