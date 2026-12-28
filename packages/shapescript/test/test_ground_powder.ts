import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { snowfield } from "../src/shapescript/snowfield";
import type { SceneField } from "../src/shapescript/types";

const stamp = { time: 1, x: 0, z: 0, radius: 0.26, strength: 1 };
function field(style: string, powder = 0) {
  const events: (typeof stamp)[] = [];
  const { object, effect } = snowfield(
    [{ name: "size" }] as SceneField[],
    () => [2, 2],
    { style, events, recovery: 0, powder },
  );
  assert.ok(effect);
  const grains = object.getObjectByName("powder");
  return { grains, events, seek: (t: number) => effect.seek(t, 5) };
}
it("powder is opt-in and only applies to loose ground", () => {
  assert.equal(field("snow").grains, undefined);
  assert.equal(field("grass", 1).grains, undefined);
  assert.equal(field("rice", 1).grains, undefined);
});
for (const style of ["snow", "sand", "mud"]) {
  it(
    style +
      " debris follows the same arcs when seeking and disappears after landing",
    () => {
      const { grains, events, seek } = field(style, 1);
      assert.ok(grains instanceof THREE.InstancedMesh);
      assert.equal(grains.count, 0);
      events.push(stamp);
      seek(1.1);
      assert.ok(grains.count > 0);
      const snapshot = () =>
        grains.instanceMatrix.array.slice(0, 16 * grains.count);
      const flying = snapshot();
      assert.ok(flying.every(Number.isFinite));
      assert.ok(Number(flying[13]) > 0);
      seek(1.14);
      assert.notDeepEqual(snapshot(), flying);
      seek(1.9);
      assert.equal(grains.count, 0);
      seek(0);
      assert.equal(grains.count, 0);
      seek(1.1);
      assert.deepEqual(snapshot(), flying);
      events.push(...Array(50).fill(stamp));
      seek(1.1);
      assert.ok(grains.count <= grains.instanceMatrix.count);
    },
  );
}
