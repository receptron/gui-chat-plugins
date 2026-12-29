import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { seekPose } from "../src/shapescript/pose";

function banner(tear = "1 3 .75", seed = 12) {
  const scene = astToThreeJS(
    parseShapeScript(`cloth {
 size 3 2
 speed 0
 tear ${tear}
 seed ${seed}
 duration 6
}`),
  );
  const mesh = scene.children[0];
  assert.ok(mesh instanceof THREE.Mesh);
  const p = mesh.geometry.getAttribute("position");
  return (time: number) => {
    seekPose(scene, time);
    return p.array.slice() as Float32Array;
  };
}
it("opens two independent edges on scene time and closes exactly on rewind", () => {
  const at = banner();
  const initial = at(1),
    half = at(2),
    full = at(3);
  const gap = (a: Float32Array, i: number) =>
    (a[(24 * 65 + i) * 3 + 1] as number) - (a[(49 * 65 + i) * 3 + 1] as number);
  for (let col = 0; col < 65; col++) {
    assert.equal(gap(initial, col), 0);
    assert.equal(gap(half, col) > 0, col > 40);
    assert.equal(gap(full, col) > 0, col > 16);
  }
  assert.deepEqual(at(1), initial);
  assert.deepEqual(at(6), full);
  assert.deepEqual(banner()(3), full);
  assert.notDeepEqual(banner(undefined, 21)(3), full);
});
it("rejects invalid tear timing and depth", () => {
  for (const args of ["-1 3 .5", "1 1 .1", "1 7 .5", "1 2 0", "1 3 1.5"])
    assert.throws(() => banner(args), /cloth tear/);
});
