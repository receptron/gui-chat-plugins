// `loopBlend` of a VRM's `motion`: each repeat cross-faded into the next.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { loadVrmLibrary, type LoadedVrmLibrary } from "../src/vrm/index";
import { syntheticVrm } from "./syntheticVrm";
import { syntheticVrma } from "./syntheticVrma";

let library: LoadedVrmLibrary;
const made: THREE.Object3D[] = [];

const move = (options = "", more = ""): THREE.Group => {
  const script = `vrm "a.vrm" {\n motion "walk.vrma" ${options}\n ${more}\n}`;
  const model = astToThreeJS(parseShapeScript(script), { vrm: library });
  made.push(model);
  return model;
};
const lengthOf = (model: THREE.Object3D): number =>
  animationOf(model)?.duration ?? 0;

function boneAt(
  model: THREE.Object3D,
  name: string,
  time: number,
): THREE.Object3D {
  poseModel(model, time);
  const found = (model.children[0] as THREE.Object3D).getObjectByName(name);
  assert.ok(found, name);
  return found;
}
const hipsAt = (model: THREE.Object3D, time: number): THREE.Vector3 =>
  boneAt(model, "hips", time).getWorldPosition(new THREE.Vector3());
const spineAt = (model: THREE.Object3D, time: number): THREE.Quaternion =>
  boneAt(model, "spine", time).quaternion.clone();

const close = (actual: number, expected: number, what: string, by = 1e-3) =>
  assert.ok(
    Math.abs(actual - expected) <= by,
    `${what}: ${actual} is not ${expected}`,
  );

// The clip: 2 s, the hips 1 forward (at this model's height) at a steady
// rate and up and down, the spine a quarter turn.
describe("vrm motion loopBlend", () => {
  before(async () => {
    library = await loadVrmLibrary({
      "a.vrm": syntheticVrm(),
      "walk.vrma": syntheticVrma(),
      "short.vrma": syntheticVrma({
        edit(json) {
          delete json.extensions.VRMC_vrm_animation.humanoid.humanBones
            .leftUpperArm;
        },
      }),
    });
  });
  after(() => {
    made.forEach(disposeObject3D);
    library.dispose();
  });

  it("crossfades subsequent clips at their speeds without a root jump", () => {
    const model = move(
      "",
      'then "walk.vrma" blend 0.4 speed 2\nthen "walk.vrma" blend 0.3',
    );
    close(lengthOf(model), 4.3, "sequence");
    for (const t of [1.6, 2, 2.3, 2.6]) {
      assert.ok(
        hipsAt(model, t - 0.001).distanceTo(hipsAt(model, t + 0.001)) < 0.01,
      );
      assert.ok(
        spineAt(model, t - 0.001).angleTo(spineAt(model, t + 0.001)) < 0.025,
      );
    }
    assert.throws(() => move("", 'then "walk.vrma" blend 1.1'), /half/);
  });

  it("fills missing arm tracks through clip changes", () => {
    const model = move(
      "",
      'then "short.vrma" blend 0.4\nthen "walk.vrma" blend 0.4',
    );
    for (const t of [1, 2, 2.8, 3.6, 4.9]) {
      const q = boneAt(model, "leftUpperArm", t).quaternion;
      close(q.length(), 1, "unit quaternion");
      if (t === 2.8)
        close(
          q.angleTo(new THREE.Quaternion(0, 0, -Math.SQRT1_2, Math.SQRT1_2)),
          0,
          "relaxed",
        );
    }
  });

  it("shortens the whole by each overlap, at its speed", () => {
    close(lengthOf(move("repeat 3 loopBlend 0.5")), 5, "three", 1e-9);
    close(lengthOf(move("repeat 3 loopBlend 0.5 speed 2")), 2, "fast", 1e-9);
    close(lengthOf(move("repeat 2 loopBlend 1")), 3, "half", 1e-9);
  });

  it("is the motion as it was at 0", () => {
    const keys = (model: THREE.Object3D) =>
      (animationOf(model)?.tracks ?? []).map(({ turn, position }) => [
        turn,
        position,
      ]);
    assert.deepEqual(
      keys(move("repeat 2 loopBlend 0")),
      keys(move("repeat 2")),
    );
  });

  it("goes on at the same speed, with no jump, stop or rise", () => {
    for (const speed of [1, 2]) {
      const overlap = 0.5 / speed;
      const model = move(`repeat 3 loopBlend ${overlap} speed ${speed}`);
      const duration = lengthOf(model);
      const step = 1 / 60;
      let last = hipsAt(model, 0);
      let turned = spineAt(model, 0);
      for (let key = 1; key * step <= duration; key++) {
        const hips = hipsAt(model, key * step);
        close(hips.z - last.z, 0.5 * speed * step, `z at ${key}`, 1e-4);
        assert.ok(Math.abs(hips.y - last.y) < 0.008 * speed, `y at ${key}`);
        const spine = spineAt(model, key * step);
        assert.ok(spine.angleTo(turned) < 0.1 * speed, `spine at ${key}`);
        last = hips;
        turned = spine;
      }
      close(hipsAt(model, duration).y, 0.8, "height at the end");
      close(hipsAt(model, duration).z, 0.5 * speed * duration, "travel");
    }
  });

  it("cross-fades the turns and the hips half way", () => {
    const once = move();
    const twice = move("repeat 2 loopBlend 0.5");
    // Half way through the overlap: 1.75 s of the first, 0.25 s of the next.
    const expected = spineAt(once, 1.75).slerp(spineAt(once, 0.25), 0.5);
    close(spineAt(twice, 1.75).angleTo(expected), 0, "spine");
    close(
      hipsAt(twice, 1.75).y,
      (hipsAt(once, 1.75).y + hipsAt(once, 0.25).y) / 2,
      "height",
    );
  });

  it("gives gestures and layers the actual duration", () => {
    const options = "repeat 2 loopBlend 0.5";
    const nod = "gesture nod start 2.5 duration 1";
    assert.equal(lengthOf(move(options, nod)), 3.5);
    const layer = (start: number) =>
      `layer "walk.vrma" upper start ${start} duration 1`;
    assert.equal(lengthOf(move(options, layer(2.5))), 3.5);
    assert.throws(() => move(options, layer(3)), /3\.5 seconds/);
  });

  it("refuses what is out of range", () => {
    assert.throws(() => move("repeat 2 loopBlend -0.1"), /loopBlend/);
    assert.throws(() => move("repeat 2 loopBlend 1.1"), /half the cycle/);
    assert.throws(
      () => move("repeat 2 speed 2 loopBlend 0.6"),
      /half the cycle/,
    );
    assert.throws(() => move("loopBlend 0.5"), /`repeat` above 1/);
    assert.throws(
      () => move("repeat 2 loopBlend 0.1 loopBlend 0.1"),
      /one `loopBlend`/,
    );
    // The limit is on what plays: 70 x 2 s less 69 x 1 s is under 300.
    assert.equal(lengthOf(move("repeat 70 loopBlend 1")), 71);
    // 100 x 4 s (half pace) less 99 x 0.5 s is 350.5 s.
    assert.throws(
      () => move("speed 0.5 repeat 100 loopBlend 0.5"),
      /the most is 300/,
    );
  });
});
