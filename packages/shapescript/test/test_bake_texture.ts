import { it } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import { verifyBake } from "../src/cli/verifyBake";
import { texturedUsdz } from "../src/export/texturedUsdz";
import { sceneToTexturedGlb } from "../src/export/glb";
import { runBake } from "../src/cli/bake-glb";
import { bakeTexture } from "../src/export/bakeTexture";
import { srgb } from "../src/cli/materialImage";

const shader = "vec3 shade(vec3 p, vec3 n, vec3 base) { return n*.5+.5; }";
it("packs overlapping faces into distinct islands with padding and preserves the input", () => {
  const cube = new T.BoxGeometry();
  const { map, geometry, repacked } = bakeTexture(
    cube,
    64,
    new T.Vector3(1, 1, 1),
    shader,
    [1, 1, 1],
    [],
  );
  assert.ok(repacked);
  assert.ok(map.image.data);
  assert.equal(cube.getAttribute("uv").count, 24);
  const uv = geometry.getAttribute("uv"),
    n = geometry.getAttribute("normal");
  assert.equal(uv.count, 36);
  for (let i = 0; i < uv.count; i++) {
    const x = Math.floor(uv.getX(i) * 64),
      y = Math.floor(uv.getY(i) * 64);
    for (let c = 0; c < 3; c++)
      assert.equal(
        map.image.data[4 * (x + 64 * y) + c],
        Math.round(srgb(n.getComponent(i, c) * 0.5 + 0.5)),
      );
  }
});
it("samples scaled local positions between vertices", () => {
  const plane = new T.PlaneGeometry();
  const { map, repacked } = bakeTexture(
    plane,
    64,
    new T.Vector3(2, 1, 1),
    "vec3 shade(vec3 p, vec3 n, vec3 base) {return vec3(p.x*p.x);}",
    [1, 1, 1],
    [],
  );
  assert.equal(repacked, false);
  assert.ok(map.image.data);
  for (const x of [0, 24, 32, 63])
    assert.equal(
      map.image.data[4 * (x + 64 * 32)],
      Math.round(srgb(((x + 0.5) / 32 - 1) ** 2)),
    );
});
it("stores identical PNGs in binary glTF and USDZ and keeps exports exclusive", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bake-map-"));
  try {
    await writeFile(
      join(dir, "a.shape"),
      'sphere {\n detail 16\n glsl "' + shader + '"\n}',
    );
    const run = (out: string, res = "128") =>
      runBake(["a.shape", out, "--texture", res], dir);
    await assert.rejects(run("a.glb", "2048"), /Usage/);
    const stats = JSON.parse(await run("a.glb"));
    assert.equal(stats.outputVertices, stats.vertices);
    assert.equal(stats.repacked, 0);
    await assert.rejects(run("a.glb"), /EEXIST/);
    assert.equal(stats.verifiedMaps, 1);
    assert.equal(JSON.parse(await run("a.usdz")).verifiedMaps, 1);
    const data = await readFile(join(dir, "a.glb"));
    const end = 20 + data.readUInt32LE(12);
    const doc = JSON.parse(data.toString("utf8", 20, end));
    const entry = doc.bufferViews[doc.images[0].bufferView];
    const start = end + 8 + (entry.byteOffset ?? 0);
    const files = unzipSync(await readFile(join(dir, "a.usdz")));
    const name = Object.keys(files).find((n) => n.endsWith(".png"));
    assert.ok(name && files[name]);
    assert.deepEqual(
      Buffer.from(files[name]),
      data.subarray(start, start + entry.byteLength),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("creates missing UVs only if the atlas has room for padded triangles", () => {
  const pack = (segments: number) =>
    bakeTexture(
      new T.PlaneGeometry(1, 1, segments, segments).deleteAttribute("uv"),
      64,
      new T.Vector3(1, 1, 1),
      shader,
      [1, 1, 1],
      [],
    );
  assert.equal(pack(1).geometry.getAttribute("uv").count, 6);
  assert.throws(() => pack(8), /larger --texture/);
});

it("rejects changed texels, UVs and disconnected maps before saving a bake", async () => {
  const rgb = new Uint8Array([255, 0, 0, 255]);
  const map = new T.DataTexture(rgb, 1, 1);
  map.colorSpace = T.SRGBColorSpace;
  const plane = new T.PlaneGeometry();
  const root = new T.Group().add(
    new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial()),
    new T.Mesh(plane, new T.MeshStandardMaterial({ map })),
  );
  for (const usd of [false, true]) {
    const bytes = usd
      ? await texturedUsdz(root)
      : await sceneToTexturedGlb(root);
    assert.equal(await verifyBake(root, bytes, usd), 1);
    rgb[0] = 128;
    await assert.rejects(verifyBake(root, bytes, usd), /PNG pixels/);
    rgb[0] = 255;
    const uv = plane.getAttribute("uv");
    uv.setX(0, 0.5);
    await assert.rejects(verifyBake(root, bytes, usd), /UV coordinates/);
    uv.setX(0, 0);
    // Both the GLB JSON and the stored USDZ layer are uncompressed.
    const damaged = Buffer.from(bytes);
    const at = damaged.indexOf(usd ? "inputs:st.connect" : "baseColorTexture");
    assert.ok(at > 0);
    damaged[at] = 88;
    await assert.rejects(verifyBake(root, damaged, usd), /binding/);
  }
});

import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";
for (const [ext, write] of [
  ["glb", shapeScriptToGlb],
  ["usdz", shapeScriptToUsdz],
] as const) {
  it(
    "standard " + ext + " export bakes GLSL colour only on request",
    async () => {
      const source = 'cube {\n glsl "' + shader + '"\n}';
      const hasPng = (bytes: Uint8Array) =>
        ext === "glb"
          ? Buffer.from(bytes).includes("image/png")
          : Object.keys(unzipSync(bytes)).some((k) => k.endsWith(".png"));
      assert.equal(hasPng(await write(source)), false);
      assert.equal(hasPng(await write(source, { bakeTextureSize: 64 })), true);
      await assert.rejects(
        write(source, { bakeTextureSize: 65 as 64 }),
        /Invalid bakeTextureSize/,
      );
      await assert.rejects(
        write(source, { bakeTextureSize: 64, animation: true }),
        /static/,
      );
      await assert.rejects(
        write(source, { bakeTextureSize: 64, time: 0 }),
        /static/,
      );
      await assert.rejects(
        write("cube", { bakeTextureSize: 64 }),
        /at least one/,
      );
    },
  );
}

import { canBakeColour } from "../src/export/bakePlan";
import { withBakedColours } from "../src/export/bake";
import { buildScene } from "../src/cli/check";
import { disposeObject3D } from "../src/shapescript/dispose";

it("checks menu eligibility before allocating textures and restores the scene on failure", async () => {
  const cube = 'cube {\n glsl "' + shader + '"\n}\n';
  const root = buildScene(cube.repeat(5));
  try {
    const meshes: T.Mesh[] = [];
    root.traverse((o) => {
      if (o instanceof T.Mesh) meshes.push(o);
    });
    const originals = meshes.map((m) => [m.material, m.geometry]);
    assert.equal(canBakeColour(root, 1024), false);
    assert.equal(canBakeColour(root, 512), true);
    await assert.rejects(
      withBakedColours(root, 64, async () => {
        throw Error("writer failed");
      }),
      /writer failed/,
    );
    meshes.forEach((m, i) => {
      assert.equal(m.material, originals[i]?.[0]);
      assert.equal(m.geometry, originals[i]?.[1]);
    });
  } finally {
    disposeObject3D(root);
  }
});
