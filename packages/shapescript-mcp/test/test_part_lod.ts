import { it } from "node:test";
import assert from "node:assert/strict";
import { database } from "../scripts/sqlite";
import { partsCatalog, PARTS_API } from "../src/partsApi";
import {
  preparePart,
  partManifest,
  resolveParts,
  draftPartMaps,
} from "../src/parts";
import {
  parseShapeScript,
  astToThreeJS,
  disposeObject3D,
} from "@gui-chat-plugin/shapescript";

const name = "Tower";
const source = `export define Tower {
  lod {
    near 12 {
     // ignore mismatched braces }}}
     cube {
       position 2 0 0
       size 2
       texture "texture.png"
     }
    }
    medium 40 { /* { /* }}} */ } */ cube { color red } }
    far {}
  }
}
Tower`;
it("serves versioned LOD slices, linking only needed pixels without object storage reads", async () => {
  const db = database();
  const id = "AbCd123456";
  const part = await preparePart(db, "alice", undefined, source, { name });
  assert.ok(part.lod);
  assert.equal(partManifest("alice/tower@1.0", part, id), undefined);
  part.textureKey = "permanent/" + "a".repeat(32) + "-20-10-99.png";
  db.raw.exec(
    "INSERT INTO users(id,handle,handle_lower,display_name,created_at,updated_at) VALUES('u','Alice','alice','Alice','','')",
  );
  db.raw
    .prepare(
      "INSERT INTO works(id,user_id,kind,title,title_key,script,created_at,updated_at,part) VALUES(?,'u','shape','Tower','tower','Tower','','',?)",
    )
    .run(id, JSON.stringify(part));
  const get = (path: string) =>
    partsCatalog(new Request("https://example.org" + path), { db });
  const url = PARTS_API + "?ref=alice/tower@1.0&asset=";
  const response = await get(url + "manifest");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  const manifest = partManifest("alice/tower@1.0", part, id);
  assert.ok(manifest);
  assert.deepEqual(await response.json(), manifest);
  assert.deepEqual(manifest.bounds, [-0.5, -1, -1, 3, 1, 1]);
  assert.deepEqual(
    manifest.levels.map((l) => l.until),
    [12, 40, undefined],
  );
  assert.deepEqual(
    manifest.levels.map((l) => l.textureLink?.width),
    [20, undefined, undefined],
  );
  for (const [index, l] of manifest.levels.entries()) {
    const response = await get(l.script);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    const text = await response.text();
    assert.equal(parseShapeScript(text)[0]?.type, "group");
    assert.equal(text.includes("texture.png"), index === 0);
    assert.equal(text.includes("color red"), index === 1);
  }
  for (const suffix of [
    "level",
    "level&level=-1",
    "level&level=0&level=1",
    "manifest&level=0",
    "level&level=1.5",
  ]) {
    assert.equal((await get(url + suffix)).status, 400);
  }
  const header = 'import "alice/tower@1.0" as Landmark\n';
  const scene =
    header +
    `background .4 .5 .6
  light { color 1 1 1 1 }
  camera { position 0 0 20 }
  postprocess { tone aces }
  Landmark`;
  const { script, stream } = await resolveParts(db, scene);
  assert.ok(stream);
  assert.deepEqual(stream.tiles, [manifest]);
  assert.doesNotMatch(stream.script, /texture.png/);
  const proxy = astToThreeJS(parseShapeScript(stream.script));
  assert.ok(proxy.getObjectByName("__mulmoTileProxy"));
  disposeObject3D(proxy);
  const origin = "https://example.org";
  assert.deepEqual(await draftPartMaps(db, origin, scene, script), {
    script: stream.script,
    stream: { ...stream, origin },
  });
  const ordinary = await draftPartMaps(db, origin, scene, script + "\n");
  assert.ok(ordinary && "partMaps" in ordinary);
  assert.equal(
    ordinary.partMaps["texture.png"],
    origin + manifest.levels[0]?.textureLink?.url,
  );
  for (const use of [
    "",
    "Landmark\nLandmark",
    "Landmark { position 3 0 0 }",
    "cube\nLandmark",
    "group { Landmark }",
    "color red\nLandmark",
  ]) {
    assert.equal((await resolveParts(db, header + use)).stream, undefined);
  }
  assert.equal(
    (await resolveParts(db, scene, new Set(["texture.png"]))).stream,
    undefined,
  );
  db.raw.exec("UPDATE works SET listed=0");
  assert.equal((await get(url + "manifest")).status, 404);
  assert.equal((await get(url + "level&level=0")).status, 404);
});
it("falls back to a full import for nonliteral thresholds, ordinary parts and caller state", async () => {
  const db = database();
  for (const s of [
    source.replace("near 12", "near 6 + 6"),
    source.replace("lod {", "option thing 2\n lod {"),
    "export define Tower { cube }",
  ]) {
    assert.equal(
      (await preparePart(db, "alice", undefined, s, { name })).lod,
      undefined,
    );
  }
});
