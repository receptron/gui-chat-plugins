import { it } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { bakeGlb } from "../scripts/bake-glb";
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
