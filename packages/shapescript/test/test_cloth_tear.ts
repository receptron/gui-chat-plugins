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
it("burn removes triangles along a seeded tear, cools, and rewinds", () => {
  const scene = astToThreeJS(
    parseShapeScript(`cloth {
 size 3 2
 speed 0
 tear 1 3 .75
 burn .35
 seed 12
 duration 6
}`),
  );
  const mesh = scene.children[0];
  assert.ok(mesh instanceof THREE.Mesh);
  const g = mesh.geometry;
  const index = g.index.array.slice();
  function at(t: number) {
    seekPose(scene, t);
    return {
      count: g.drawRange.count,
      colors: g.getAttribute("color").array.slice() as Float32Array,
    };
  }
  const start = at(0),
    mid = at(2),
    end = at(3);
  assert.equal(start.count, index.length);
  assert.ok(start.count > mid.count && mid.count > end.count && end.count > 0);
  assert.equal(end.count % 3, 0);
  assert.ok(
    index
      .slice(0, mid.count)
      .some((i: number) => (mid.colors[3 * i] as number) > 1),
  );
  assert.ok(end.colors.every((x) => x <= 1));
  assert.deepEqual(at(6), end);
  assert.deepEqual(at(2), mid);
  assert.deepEqual(at(1), start);
  assert.deepEqual(g.index.array, index);
});
it("requires a bounded burn width and a tear", () => {
  for (const args of ["-1", "0", ".51"])
    assert.throws(() => banner("1 3 .8\n burn " + args), /cloth burn/);
  assert.throws(
    () => astToThreeJS(parseShapeScript("cloth { burn .3 }")),
    /cloth burn/,
  );
});
