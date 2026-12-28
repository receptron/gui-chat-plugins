import { it } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { USDLoader } from "three/examples/jsm/loaders/USDLoader.js";
import { bakeGlb, bakeUsdz } from "../scripts/bake-glb";
import { loadGlb } from "../src/shapescript/glb";
import { disposeObject3D } from "../src/shapescript/dispose";

const script = `export define Fade shader {
 color .4 .2 .1
 params .1 0 0 0
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
   return base + vec3(params.x*p.x,.1*n.y,0.);
 }"
}
for s in (1 2) {
 cube {
  position s*4 0 0
  size s 1 1
  material Fade
 }
}
cube { color .1 .2 .3 }`;

it("bakes scale-aware linear RGB through the engine GLB writer and reader", async () => {
  const { bytes, baked, meshes } = await bakeGlb(script);
  assert.equal(baked, 2);
  assert.equal(meshes, 3);
  const model = await loadGlb(bytes, false);
  try {
    const spans: number[] = [];
    model.traverse((o) => {
      if (!(o instanceof T.Mesh) || !o.material.vertexColors) return;
      const color = o.geometry.getAttribute("color"),
        normal = o.geometry.getAttribute("normal");
      assert.ok(o.material.color.equals(new T.Color(1, 1, 1)));
      let lo = 1,
        hi = 0;
      for (let i = 0; i < color.count; i++) {
        lo = Math.min(lo, color.getX(i));
        hi = Math.max(hi, color.getX(i));
        assert.ok(
          Math.abs(color.getY(i) - (0.2 + 0.1 * normal.getY(i))) < 1e-5,
        );
        assert.ok(Math.abs(color.getZ(i) - 0.1) < 1e-5);
      }
      spans.push(Math.round((hi - lo) * 100));
    });
    assert.deepEqual(
      spans.sort((a, b) => a - b),
      [10, 20],
    );
  } finally {
    disposeObject3D(model);
  }
});
it("refuses animation, height, transparency and no-op exports", async () => {
  await assert.rejects(
    bakeGlb(script.replace("params.x*p.x", "time")),
    /static vec3/,
  );
  await assert.rejects(
    bakeGlb(
      'cube { glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { return vec4(base, p.x); }" }',
    ),
    /static vec3/,
  );
  await assert.rejects(
    bakeGlb(script.replace("color .4 .2 .1", "color .4 .2 .1\n opacity .8")),
    /opaque/,
  );
  await assert.rejects(bakeGlb("cube {}"), /at least one/);
});

it("reopens static USDZ with coloured faces, shared shader and plain object intact", async () => {
  const result = await bakeUsdz(script);
  const root = new USDLoader().parse(result.bytes.buffer);
  try {
    let triangles = 0;
    const colors = new Set<string>();
    root.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      triangles +=
        (o.geometry.index?.count ?? o.geometry.getAttribute("position").count) /
        3;
      colors.add(
        o.material.color
          .toArray()
          .map((x: number) => x.toFixed(2))
          .join(","),
      );
    });
    assert.equal(triangles, 36);
    assert.ok(colors.has("0.10,0.20,0.30"));
    assert.ok(colors.has("0.30,0.20,0.10"));
    assert.ok(colors.has("0.50,0.20,0.10"));
  } finally {
    disposeObject3D(root);
  }
});

it("bounds the number of exported USDZ material groups for a smooth gradient", async () => {
  const gradient = `sphere {
 detail 24
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { return n*.5+.5; }"
 }`;
  const result = await bakeUsdz(gradient);
  assert.ok("chunks" in result && result.chunks > 1 && result.chunks <= 64);
});

it("bake resolves paths from the command directory and never replaces an export", async () => {
  const { runBake } = await import("../src/cli/bake-glb");
  const { mkdtemp, writeFile, rm, stat } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "bake-"));
  try {
    await writeFile(join(dir, "scene.shape"), script);
    for (const out of ["scene.glb", "scene.usdz"]) {
      const args = ["scene.shape", out];
      const result = JSON.parse(await runBake(args, dir));
      assert.equal(result.bytes, (await stat(join(dir, out))).size);
      await assert.rejects(runBake(args, dir), { code: "EEXIST" });
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
