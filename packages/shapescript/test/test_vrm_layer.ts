// `vrm "name" { layer … }`: another clip over the upper body of a motion.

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
const asked: string[] = [];

const build = (lines: string): THREE.Group => {
  const model = astToThreeJS(parseShapeScript(`vrm "a.vrm" {\n${lines}\n}`), {
    vrm: {
      names: library.names,
      create: (name) => library.create(name),
      motionNames: library.motionNames,
      motion: (name) => {
        asked.push(name);
        return library.motion(name);
      },
    },
  });
  made.push(model);
  return model;
};
const bone = (model: THREE.Object3D, name: string): THREE.Object3D => {
  const found = (model.children[0] as THREE.Object3D).getObjectByName(name);
  assert.ok(found, name);
  return found;
};
const turn = (model: THREE.Object3D, name: string, time: number) => {
  poseModel(model, time);
  return bone(model, name).quaternion.clone();
};
const same = (a: THREE.Quaternion, b: THREE.Quaternion, what: string) =>
  assert.ok(a.angleTo(b) < 1e-3, `${what}: ${a.angleTo(b)}`);
const rest = new THREE.Quaternion();
/** What `talk.vrma` (the synthetic clip) has the spine at, `time` into it: a
 *  turn about +Y, a quarter in 2 s. Its left upper arm turns about +Z. */
const spineAt = (time: number) =>
  new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    (Math.PI / 4) * time,
  );

/** A base that holds still in its upper body: no spine and no arm, and twice
 *  as long. */
const still = (): Uint8Array =>
  syntheticVrma({
    end: 4,
    edit: (json) => {
      const bones = json.extensions.VRMC_vrm_animation.humanoid.humanBones;
      delete bones.spine;
      delete bones.leftUpperArm;
    },
  });
const BASE = 'motion "still.vrma"';
const layer = (options: string) => `${BASE}\n layer "talk.vrma" ${options}`;

describe("vrm layer", () => {
  before(async () => {
    library = await loadVrmLibrary({
      "a.vrm": syntheticVrm(),
      "still.vrma": still(),
      "talk.vrma": syntheticVrma(),
    });
  });
  after(() => {
    made.forEach(disposeObject3D);
    library.dispose();
  });

  it("lays the clip over the upper body, sampled at its speed and held", () => {
    const model = build(layer("upper start 1 duration 2.5 blend 0 speed 2"));
    same(turn(model, "spine", 0.99), rest, "before");
    same(turn(model, "spine", 1.5), spineAt(1), "speed");
    same(turn(model, "spine", 3), spineAt(2), "held");
    same(turn(model, "spine", 3.6), rest, "after");
    // (The model's file has the left arm hanging: not the identity.)
    const hanging = turn(build(BASE), "leftUpperArm", 2);
    assert.ok(turn(model, "leftUpperArm", 2).angleTo(hanging) > 1);
    assert.equal(animationOf(model)?.duration, 4);
    assert.ok(asked.includes("talk.vrma"));
  });

  it("leaves the hips, the legs and the travel to the motion", () => {
    const base = 'motion "talk.vrma" plant 1';
    const plain = build(base);
    const over = build(`${base}\n layer "still.vrma" upper start 0 duration 2`);
    for (const time of [0, 0.7, 1.3, 2]) {
      for (const name of ["hips", "leftUpperLeg", "leftLowerLeg", "leftFoot"])
        same(turn(over, name, time), turn(plain, name, time), name);
      poseModel(plain, time);
      poseModel(over, time);
      const at = (model: THREE.Object3D) =>
        bone(model, "hips").getWorldPosition(new THREE.Vector3());
      assert.ok(at(plain).distanceTo(at(over)) < 1e-6);
    }
  });

  it("takes only the mask's bones", () => {
    const hanging = turn(build(BASE), "leftUpperArm", 1);
    for (const [mask, spine, arm] of [
      ["upper", true, true],
      ["arms", false, true],
      ["leftArm", false, true],
      ["rightArm", false, false],
      ["head", false, false],
    ] as const) {
      const model = build(layer(`${mask} start 0 duration 2 blend 0`));
      assert.equal(turn(model, "spine", 1).angleTo(rest) > 0.1, spine, mask);
      assert.equal(
        turn(model, "leftUpperArm", 1).angleTo(hanging) > 0.1,
        arm,
        mask,
      );
    }
  });

  it("weighs, blends smoothly and seeks the same either way", () => {
    const half = build(layer("upper start 0 duration 2 blend 0 weight 0.5"));
    same(turn(half, "spine", 1), rest.clone().slerp(spineAt(1), 0.5), "weight");
    const model = build(layer("upper start 0.5 duration 2 blend 0.5"));
    let last = turn(model, "spine", 0);
    for (let time = 0; time <= 4; time += 1 / 60) {
      const next = turn(model, "spine", time);
      assert.ok(next.angleTo(last) < 0.08, `jump at ${time}`);
      last = next;
    }
    const first = turn(model, "spine", 0.7);
    turn(model, "spine", 3);
    assert.deepEqual(turn(model, "spine", 0.7).toArray(), first.toArray());
  });

  it("adds a layer's turn from rest to what is under it", () => {
    const model = build(
      'motion "talk.vrma"\n layer "talk.vrma" upper start 0 duration 2 blend 0 mode add',
    );
    same(turn(model, "spine", 1), spineAt(2), "added");
  });

  it("goes under a gesture", () => {
    const model = build(
      `${layer("upper start 0 duration 2 blend 0")}
       gesture bone "spine" start 0 duration 2 blend 0 {
         key 0 orientation 0
       }`,
    );
    same(turn(model, "spine", 1), rest, "gesture on top");
  });

  it("refuses what it cannot do", () => {
    for (const [lines, why] of [
      ['layer "talk.vrma" upper start 0 duration 1', /needs a `motion`/],
      [layer("legs start 0 duration 1"), /upper/],
      [layer("upper duration 1"), /start/],
      [layer("upper start 3.5 duration 1"), /end by/],
      [layer("upper start 0 duration 0"), /duration/],
      [layer("upper start 0 duration 1 blend 0.6"), /blend/],
      [layer("upper start 0 duration 1 weight 2"), /weight/],
      [layer("upper start 0 duration 1 speed 0"), /speed/],
      [layer("upper start 0 duration 1 mode mix"), /override/],
      [`${BASE}\n layer "no.vrma" upper start 0 duration 1`, /supplied/],
      [`${BASE} layer "talk.vrma" upper start 0 duration 1`, /own/],
    ] as const)
      assert.throws(() => build(lines), why, lines);
  });
});
