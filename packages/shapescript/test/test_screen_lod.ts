import assert from "node:assert/strict";
import { it } from "node:test";
import * as T from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { animationOf } from "../src/shapescript/pose";
import { createModelDisplay, setLodViewport } from "../src/display/instancing";

const lod = `lod {
 near pixels 100 { sphere }
 medium pixels 40 { cube }
 far { cone }
}`;
const build = (s: string) => astToThreeJS(parseShapeScript(s));
it("selects pixels at the root for both lens types and preserves distance syntax", () => {
  const root = build(lod).children[0];
  assert.ok(root instanceof T.LOD);
  const eye = new T.PerspectiveCamera(90, 1);
  eye.position.z = 10;
  eye.updateMatrixWorld();
  root.updateMatrixWorld();
  for (const [height, index] of [
    [3000, 0],
    [1200, 1],
    [300, 2],
    [3000, 0],
  ] as const) {
    setLodViewport(eye, height);
    root.update(eye);
    assert.equal(root.getCurrentLevel(), index);
    assert.equal(root.children.filter((c) => c.visible).length, 1);
  }
  const ortho = new T.OrthographicCamera(-5, 5, 5, -5);
  setLodViewport(ortho, 500);
  root.update(ortho);
  assert.equal(root.getCurrentLevel(), 1);
  root.scale.setScalar(3);
  root.updateMatrixWorld();
  root.update(ortho);
  assert.equal(root.getCurrentLevel(), 0);
  for (const bad of ["pixels 120", "pixels 0", "40", "pixels 100"])
    assert.throws(() => build(lod.replace("pixels 40", bad)), /lod/);
  assert.doesNotThrow(() =>
    build(lod.replace("pixels 100", "10").replace("pixels 40", "20")),
  );
});

it("compacts each projected level and keeps original seed and picking on arbitrary seeks", () => {
  const source = build(`export define Crop material {
 vertex {
  maxOffset .2
  glsl "vec3 deform(vec3 p, vec3 root, vec3 n, vec4 params, float time, float seed) {return vec3(seed*p.y,0.0,0.0);}"
 }
 scatter {
  density 4
  seed 17
  ${lod}
 }
}
cube {
 size 4 .01 4
 material Crop
}`);
  assert.equal(animationOf(source), undefined);
  const display = createModelDisplay(source);
  const group = display.object;
  assert.ok(group instanceof T.LOD);
  const camera = new T.PerspectiveCamera(90, 1);
  setLodViewport(camera, 1000);
  const observe = (z: number) => {
    camera.position.z = z;
    camera.updateMatrixWorld();
    group.update(camera);
    const seen = new Set<T.Object3D>();
    const counts: number[] = [];
    for (const batch of group.children) {
      if (!(batch instanceof T.InstancedMesh)) continue;
      counts.push(batch.count);
      const attribute = batch.geometry.getAttribute("groveSeed");
      for (let i = 0; i < batch.count; i++) {
        let original = display.sourceOf(batch, i);
        assert.ok(original instanceof T.Mesh);
        const seed = attribute.getX(i);
        assert.ok(seed >= 0 && seed < 1);
        while (original && !(original instanceof T.LOD))
          original = original.parent;
        assert.ok(original);
        assert.ok(!seen.has(original));
        seen.add(original);
        const p = original.position;
        const hash =
          Math.sin(p.x * 12.9898 + p.y * 78.233 + p.z * 37.719) * 43758.5453;
        assert.equal(seed, Math.fround(hash - Math.floor(hash)));
      }
    }
    assert.equal(seen.size, 64);
    return counts;
  };
  try {
    assert.deepEqual(observe(2), [64, 0, 0]);
    // Another viewer may have selected a different level on the same source.
    const other = createModelDisplay(source);
    try {
      assert.ok(other.object instanceof T.LOD);
      camera.position.z = 30;
      camera.updateMatrixWorld();
      other.object.update(camera);
      assert.deepEqual(observe(30), [0, 0, 64]);
    } finally {
      other.dispose();
    }
    const transition = observe(5);
    assert.ok(transition.filter((n) => n > 0).length === 2);
    assert.deepEqual(observe(30), [0, 0, 64]);
    assert.deepEqual(observe(5), transition);
    assert.deepEqual(observe(2), [64, 0, 0]);
  } finally {
    display.dispose();
  }
});
