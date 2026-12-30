import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { seekPose } from "../src/shapescript/pose";
import { swellAt } from "../src/shapescript/sea";

function sheet(extra: string) {
  const root = astToThreeJS(
    parseShapeScript(`surface {
 size 8 8
 speed .75
 amplitude .62
 seed 27
 ${extra}
}`),
  );
  const mesh = root.children[0];
  assert.ok(mesh instanceof THREE.Mesh);
  const p = mesh.geometry.getAttribute("position");
  return {
    mesh,
    p,
    at(t: number) {
      seekPose(root, t);
      return p.array.slice();
    },
  };
}
it("keeps the legacy spectrum when breakers have no strength", () => {
  assert.deepEqual(sheet("").at(0.7), sheet("breakers 4 .2 0").at(0.7));
});
it("rolls down +Z with bounded displacement and agrees with immersion probes", () => {
  const scene = sheet("breakers 4 0 1");
  const a = scene.at(1.3);
  const probe = swellAt.get(scene.mesh);
  assert.ok(probe);
  const { p } = scene;
  for (let i = 0; i < p.count; i += 65) {
    assert.ok(Math.abs(p.getY(i)) <= 0.621);
    assert.ok(Math.abs(p.getY(i) - p.getY(i + 30)) < 1e-6);
    if (i > 0) assert.ok(p.getZ(i) > p.getZ(i - 65));
    if (i > 0 && i + 65 < p.count) {
      const height: number | undefined = probe(
        p.getX(i + 30),
        p.getZ(i + 30),
        1.3,
      );
      assert.ok(height !== undefined && Math.abs(height - p.getY(i)) < 0.0001);
    }
  }
  assert.notDeepEqual(a, scene.at(2.4));
  assert.deepEqual(a, scene.at(1.3));
  assert.notDeepEqual(a, sheet("breakers 4 .5 1").at(1.3));
});
it("rejects invalid or undersampled waves", () => {
  for (const args of ["1 1", "0 0 1", "4 0 1.1", ".25 0 .8", "4 0 -1"])
    assert.throws(() => sheet("breakers " + args), /breakers/);
});
