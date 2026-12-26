import { it } from "node:test";
import assert from "node:assert/strict";
import { database } from "../scripts/sqlite";
import { partsCatalog, PARTS_API } from "../src/partsApi";
import { crc32 } from "../src/png";
import { encodePng } from "../src/render";
import type { TextureStore } from "../src/upload";

it("offers a pinned texture link with no storage reads and still sends inline PNGs to older clients", async () => {
  const db = database();
  const id = "AbCd123456";
  const pixels = new Uint8Array([12, 23, 34, 255]);
  const checksum = crc32(pixels);
  const token = "a".repeat(32);
  const key = `permanent/${token}-1-1-${checksum}.png`;
  const part = {
    path: "alice/tower",
    version: 1,
    name: "Tower",
    textureKey: key,
    block: '{ cube { texture "texture.png" } }',
  };
  db.raw.exec(
    "INSERT INTO users(id,handle,handle_lower,display_name,created_at,updated_at) VALUES('u','Alice','alice','Alice','','')",
  );
  db.raw
    .prepare(
      "INSERT INTO works(id,user_id,kind,title,title_key,script,created_at,updated_at,part) VALUES(?,'u','shape','Tower','tower','Tower','','',?)",
    )
    .run(id, JSON.stringify(part));
  const png = await encodePng(pixels, 1, 1, 4);
  let reads = 0;
  const origin = "https://example.test";
  const unexpected = async () => {
    throw Error("unexpected write");
  };
  const textureStore: TextureStore = {
    origin,
    allow: unexpected,
    publish: unexpected,
    save: unexpected,
    convert: unexpected,
    read: unexpected,
    shared: async (k) => {
      reads++;
      assert.equal(k, key);
      return png;
    },
  };
  const fetchPart = (headers?: Record<string, string>) =>
    partsCatalog(
      new Request(
        origin + PARTS_API + "?ref=alice/tower@1.0",
        headers ? { headers } : {},
      ),
      { db, textureStore },
    );
  const link = { "X-Mulmo-Texture": "link" };
  const linked = await fetchPart(link);
  assert.equal(linked.status, 200);
  const body = await linked.json();
  assert.equal(body.texture, undefined);
  assert.deepEqual(body.textureLink, {
    url:
      "/api/textures/" +
      Buffer.from(id).toString("hex") +
      "000000000000?token=" +
      token,
    width: 1,
    height: 1,
    checksum,
  });
  assert.equal(reads, 0);
  const legacy = await (await fetchPart()).json();
  assert.equal(
    legacy.texture,
    "data:image/png;base64," + Buffer.from(png).toString("base64"),
  );
  assert.equal(legacy.textureLink, undefined);
  assert.equal(reads, 1);
  db.raw.exec("UPDATE works SET hidden=1");
  assert.equal((await fetchPart(link)).status, 404);
  assert.equal(reads, 1);
});
