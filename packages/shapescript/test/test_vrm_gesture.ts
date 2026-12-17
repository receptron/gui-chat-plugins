// `vrm "name" { gesture … }`: acts laid over a VRM's motion.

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

const build = (lines: string): THREE.Group => {
  const model = astToThreeJS(parseShapeScript(`vrm "a.vrm" {\n${lines}\n}`), {
    vrm: library,
  });
  made.push(model);
  return model;
};
const bone = (model: THREE.Object3D, name: string): THREE.Object3D => {
  const found = (model.children[0] as THREE.Object3D).getObjectByName(name);
  assert.ok(found, name);
  return found;
};
const place = (model: THREE.Object3D, name: string, time: number) => {
  poseModel(model, time);
  return bone(model, name).getWorldPosition(new THREE.Vector3());
};
const turn = (model: THREE.Object3D, name: string, time: number) => {
  poseModel(model, time);
  return bone(model, name).quaternion.clone();
};
const same = (a: THREE.Quaternion, b: THREE.Quaternion, what: string) =>
  assert.ok(a.angleTo(b) < 1e-3, `${what}: ${a.angleTo(b)}`);
const near = (a: THREE.Vector3, b: THREE.Vector3) =>
  assert.ok(a.distanceTo(b) < 1e-3, `${a.toArray()} is not ${b.toArray()}`);

describe("vrm gesture", () => {
  before(async () => {
    library = await loadVrmLibrary({
      "a.vrm": syntheticVrm(),
      "walk.vrma": syntheticVrma(),
    });
  });
  after(() => {
    made.forEach(disposeObject3D);
    library.dispose();
  });

  it("raises the asked arm to wave, elbow bent and wrist moving", () => {
    for (const [side, s] of [
      ["right", -1],
      ["left", 1],
    ] as const) {
      const model = build(`gesture wave ${side} start 0 duration 2`);
      const shoulder = place(model, `${side}UpperArm`, 1);
      const elbow = place(model, `${side}LowerArm`, 1);
      const hand = place(model, `${side}Hand`, 1);
      assert.ok((elbow.x - shoulder.x) * s > 0.15, "elbow out to its side");
      assert.ok(elbow.y < shoulder.y, "elbow below the shoulder");
      assert.ok(hand.y > elbow.y + 0.15, "hand up");
      const bend = elbow.clone().sub(shoulder).angleTo(hand.clone().sub(elbow));
      assert.ok(bend > 1 && bend < 2.3, `elbow bend ${bend}`);
      const xs = [0.5, 0.65, 0.8, 0.95, 1.1].map(
        (t) => place(model, `${side}Hand`, t).x,
      );
      assert.ok(Math.max(...xs) - Math.min(...xs) > 0.05, "waves");
      const wrist = turn(model, `${side}Hand`, 0.6);
      assert.ok(wrist.angleTo(turn(model, `${side}Hand`, 0.9)) > 0.1, "wrist");
    }
  });

  it("points forward with a nearly straight arm", () => {
    const model = build("gesture point left start 1 duration 1");
    const shoulder = place(model, "leftUpperArm", 1.5);
    const hand = place(model, "leftHand", 1.5);
    assert.ok(hand.z - shoulder.z > 0.4);
    assert.ok(Math.abs(hand.y - shoulder.y) < 0.1);
    near(place(model, "leftHand", 0.5), place(model, "leftHand", 2));
  });

  it("keeps a zero-blend gesture inside its window even on a sparse track", () => {
    const model = build(`gesture point left start 1 duration 1 blend 0
      gesture nod start 3 duration 1`);
    const rest = place(model, "leftHand", 0);
    near(place(model, "leftHand", 0.999), rest);
    assert.ok(place(model, "leftHand", 1.25).distanceTo(rest) > 0.3);
    near(place(model, "leftHand", 2.001), rest);
  });

  it("nods down and shakes from side to side", () => {
    const face = (model: THREE.Object3D, time: number) => {
      poseModel(model, time);
      return new THREE.Vector3(0, 0, 1).applyQuaternion(
        bone(model, "head").getWorldQuaternion(new THREE.Quaternion()),
      );
    };
    const nod = build("gesture nod start 0 duration 1 blend 0");
    assert.ok(face(nod, 0.25).y < -0.2);
    const shake = build("gesture shake start 0 duration 1 blend 0");
    assert.ok(face(shake, 0.125).x > 0.3);
    assert.ok(face(shake, 0.375).x < -0.3);
  });

  it("changes only its bones, over the motion's speed and repeat", () => {
    const moved = `motion "walk.vrma" speed 2 repeat 3`;
    const plain = build(moved);
    const acted = build(`${moved}\n gesture wave right start 0.5 duration 1`);
    assert.equal(animationOf(acted)?.duration, animationOf(plain)?.duration);
    for (const time of [0, 0.3, 0.5, 1, 1.5, 2.2, 3]) {
      near(place(acted, "hips", time), place(plain, "hips", time));
      for (const name of ["spine", "leftUpperArm", "leftUpperLeg"])
        same(turn(acted, name, time), turn(plain, name, time), name);
      if (time <= 0.5 || time >= 1.5)
        same(
          turn(acted, "rightUpperArm", time),
          turn(plain, "rightUpperArm", time),
          `outside ${time}`,
        );
    }
    const raised = turn(acted, "rightUpperArm", 1);
    assert.ok(raised.angleTo(turn(plain, "rightUpperArm", 1)) > 0.3);
  });

  it("blends in and out without a jump", () => {
    const model = build("gesture point right start 0 duration 2 blend 0.5");
    let last = turn(model, "rightUpperArm", 0);
    for (let t = 1 / 60; t <= 2; t += 1 / 60) {
      const next = turn(model, "rightUpperArm", t);
      assert.ok(next.angleTo(last) < 0.15, `jump at ${t}`);
      last = next;
    }
  });

  it("keys any humanoid bone, combined with other gestures", () => {
    const model = build(`gesture nod start 2 duration 1
      gesture bone "spine" start 0 duration 2 blend 0 {
        key 0 orientation 0
        key 1 orientation 0 0.25 0
      }`);
    assert.equal(animationOf(model)?.duration, 3);
    const quarter = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -Math.PI / 4,
    );
    same(turn(model, "spine", 1), quarter, "key");
    same(turn(model, "spine", 1.5), quarter, "held");
    same(turn(model, "spine", 2.5), new THREE.Quaternion(), "after");
    assert.ok(turn(model, "head", 2.25).angleTo(new THREE.Quaternion()) > 0.2);
  });

  it("refuses what it cannot do", () => {
    const keyed = (bone: string, key: string) =>
      `gesture bone "${bone}" start 0 duration 1 {\n ${key}\n }`;
    for (const [lines, why] of [
      ["gesture wave start 0 duration 1", /left.*right/],
      ["gesture jump start 0 duration 1", /wave/],
      ["gesture nod duration 1", /start/],
      ["gesture nod start 0 duration 0", /duration/],
      ["gesture nod start 0 duration 1 blend 1", /blend/],
      [keyed("tail", "key 0 orientation 0"), /tail/],
      [keyed("head", "key 2 orientation 0"), /duration/],
      [keyed("head", "key 0 orientation 3"), /half-turns/],
    ] as const)
      assert.throws(() => build(lines), why, lines);
  });
});
