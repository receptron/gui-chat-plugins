import { it } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  astToThreeJS,
  parseShapeScript,
  bakeImpostorBundle,
  applyImpostorBundle,
} from "../src/core/index";

const block = `impostor {
 pixels 110
 resolution 24
 views 4
 cube {color .28 .76 .38}
}`;
const build = (source = block) => astToThreeJS(parseShapeScript(source));
function maps(root: T.Object3D) {
  const found = new Set<T.DataTexture>();
  root.traverse((node) => {
    if (node instanceof T.Mesh && node.material.userData.impostor) {
      found.add(node.material.impostorColor);
      found.add(node.material.impostorNormalDepth);
    }
  });
  return [...found];
}
it("round trips raw, shared atlas planes before any shader compiles", () => {
  const source = `scatter {
 count 8
 seed 27
 surface { cube { size 4 .01 4 } }
 ${block}
 }`;
  const scene = build(source),
    cached = build(source.replace("pixels 110", "pixels 210"));
  assert.equal(maps(scene).length, 2);
  const bytes = bakeImpostorBundle(scene);
  assert.equal(bytes.length, 16 + 12 + 8 * 96 * 96);
  const original = maps(scene).map((t) => t.image.data);
  assert.ok(original.every((a) => a?.some(Boolean)));
  const textures = maps(cached);
  assert.ok(textures.every((t) => !t.image.data));
  const padded = new Uint8Array(bytes.length + 8);
  padded.set(bytes, 4);
  applyImpostorBundle(cached, padded.subarray(4, 4 + bytes.length));
  padded.fill(0);
  assert.deepEqual(
    textures.map((t) => t.image.data),
    original,
  );
  const map = () => textures[0]?.image.data;
  const first = map();
  assert.ok(first);
  cached.traverse((node) => {
    if (node instanceof T.Mesh && node.material.userData.impostor)
      node.material.onBeforeCompile(
        { uniforms: {}, vertexShader: "", fragmentShader: "" },
        {},
      );
  });
  assert.equal(map(), first);
  assert.deepEqual(bakeImpostorBundle(cached), bytes);
});
it("rejects mismatched source geometry, materials and grids before uploading any plane", () => {
  const source = block + "\n" + block;
  const bytes = bakeImpostorBundle(build(source));
  for (const changed of [
    block.replace(".76", ".74"),
    block.replace("cube", "sphere"),
    block
      .replace("views 4", "views 3")
      .replace("resolution 24", "resolution 32"),
  ]) {
    const root = build(block + "\n" + changed);
    assert.equal(maps(root).length, 4);
    assert.throws(() => applyImpostorBundle(root, bytes), /does not match/);
    assert.ok(maps(root).every((t) => !t.image.data));
  }
});
it("refuses empty scenes, truncated, extended, corrupted and unrecognised bundles", () => {
  assert.throws(() => bakeImpostorBundle(build("cube")), /No enabled/);
  const bytes = bakeImpostorBundle(build());
  const root = build();
  for (const bad of [
    bytes.slice(0, -1),
    new Uint8Array(bytes.length + 1),
    bytes.slice().fill(0, 0, 8),
    bytes.slice().fill(255, 8, 12),
    bytes.slice().fill(255, -50),
  ])
    assert.throws(
      () => applyImpostorBundle(root, bad),
      /Invalid or incompatible/,
    );
  assert.ok(maps(root).every((t) => !t.image.data));
});

it("installs embedded pixels lazily, falling back on stale or corrupted caches", async () => {
  const { deflateRawSync } = await import("node:zlib");
  const { impostorSources } = await import("../src/shapescript/impostor");
  const { prepareImpostorCache } =
    await import("../src/shapescript/impostorCache");
  const cache = bakeImpostorBundle(build());
  const packed = deflateRawSync(cache).toString("base64");
  for (const [payload, edit] of [
    [packed, false],
    [packed, true],
    ["AAAA", false],
  ] as const) {
    const prototype = edit ? block.replace(".28", ".31") : block;
    const root = build(
      prototype.replace("impostor {", 'impostor {\n atlas "' + payload + '"'),
    );
    let baked = 0,
      loads = 0;
    root.traverse((n) => {
      if (!(n instanceof T.Mesh)) return;
      const entry = impostorSources.get(n.material);
      if (!entry) return;
      assert.ok(entry.embedded);
      assert.equal(entry.ready(), false);
      entry.onBake = () => baked++;
    });
    await prepareImpostorCache(root, {
      load: async () => {
        loads++;
        return [];
      },
      save: async () => {},
    });
    assert.equal(loads, 0);
    assert.deepEqual(
      bakeImpostorBundle(root),
      edit ? bakeImpostorBundle(build(prototype)) : cache,
    );
    assert.equal(baked, edit || payload !== packed ? 1 : 0);
  }
  assert.throws(
    () => build(block.replace("impostor {", 'impostor {\n atlas "####"')),
    /atlas/,
  );
});

it("keeps a model named atlas usable inside impostor", () => {
  build("define atlas { cube {} }\nimpostor {\n atlas {}\n}");
});
