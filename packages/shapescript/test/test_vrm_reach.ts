// `vrm "name" { reach … }`: an arm brought to a target.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { loadVrmLibrary, type LoadedVrmLibrary } from "../src/vrm/index";
import { VRM_BONE_KEY } from "../src/shapescript/vrm";
import { syntheticVrm } from "./syntheticVrm";

let loaded: LoadedVrmLibrary;
const made: THREE.Object3D[] = [];

const build = (script: string): THREE.Group => {
  const model = astToThreeJS(parseShapeScript(script), { vrm: loaded });
  made.push(model);
  return model;
};
const reaching = (lines: string, rest = ""): THREE.Group =>
  build(`${rest}\nvrm "a.vrm" {\n${lines}\n}`);
const bone = (model: THREE.Object3D, name: string): THREE.Object3D => {
  let found: THREE.Object3D | undefined;
  model.traverse((object) => {
    if (object.userData[VRM_BONE_KEY] === name) found ??= object;
  });
  assert.ok(found, name);
  return found;
};
const where = (model: THREE.Object3D, name: string): THREE.Vector3 =>
  bone(model, name).getWorldPosition(new THREE.Vector3());
const ARM = ["UpperArm", "LowerArm", "Hand"];
/** The local turns of the left arm's three bones, then the right's. */
const turns = (model: THREE.Object3D, time: number): number[] => {
  poseModel(model, time);
  return ["left", "right"].flatMap((side) =>
    ARM.flatMap((part) => bone(model, `${side}${part}`).quaternion.toArray()),
  );
};
const lengths = (model: THREE.Object3D, side: string): number[] => {
  const [a, b, c] = ARM.map((part) => where(model, `${side}${part}`)) as [
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
  ];
  return [a.distanceTo(b), b.distanceTo(c)];
};
const near = (a: THREE.Vector3, b: THREE.Vector3): void =>
  assert.ok(a.distanceTo(b) < 1e-3, `${a.toArray()} not ${b.toArray()}`);
const warningsOf = (model: THREE.Group): string =>
  sceneInfoOf(model).warnings.join("\n");

/** A sphere named `orb` carried from one place to another. */
const carried = (from: string, to: string): string => `animate {
  key 0 position ${from}
  key 4 position ${to}
  sphere {
    name "orb"
    size 0.1
  }
}`;

describe("vrm reach", () => {
  before(async () => {
    loaded = await loadVrmLibrary({ "a.vrm": syntheticVrm() });
  });
  after(() => {
    made.forEach(disposeObject3D);
    loaded.dispose();
  });

  it("brings both wrists to points, without stretching", () => {
    const rest = reaching("");
    rest.updateMatrixWorld(true);
    const model = reaching(`reach left target 0.3 1.1 0.3 duration 2
      reach right target -0.3 1.4 0.25 duration 2`);
    poseModel(model, 1);
    near(where(model, "leftHand"), new THREE.Vector3(0.3, 1.1, 0.3));
    near(where(model, "rightHand"), new THREE.Vector3(-0.3, 1.4, 0.25));
    for (const side of ["left", "right"]) {
      const before = lengths(rest, side);
      lengths(model, side).forEach((length, i) =>
        assert.ok(Math.abs(length - (before[i] as number)) < 1e-6),
      );
    }
  });

  it("keeps the elbow down and out", () => {
    const model = reaching(`reach left target 0.2 1.25 0.35 duration 2
      reach right target -0.2 1.25 0.35 duration 2`);
    poseModel(model, 1);
    for (const [side, out] of [
      ["left", 1],
      ["right", -1],
    ] as const) {
      const elbow = where(model, `${side}LowerArm`);
      assert.ok(elbow.y < 1.2, `${elbow.y}`);
      assert.ok(elbow.x * out > 0.2, `${elbow.x}`);
    }
  });

  it("follows a moving target from a rotated and scaled character", () => {
    for (const size of ["1.5 1.5 1.5", "1.2 1.6 1"]) {
      const model = build(`${carried("1.4 1.7 0.1", "1.45 1.85 0.2")}
        vrm "a.vrm" { position 1 0 0\norientation 0 -0.25 0\nsize ${size}
          reach left target "orb" duration 4 blend 0 }`);
      const orb = model.getObjectByName("orb") as THREE.Object3D;
      for (const time of [0, 1, 2.5, 4]) {
        poseModel(model, time);
        near(
          where(model, "leftHand"),
          orb.getWorldPosition(new THREE.Vector3()),
        );
      }
    }
  });

  it("stays finite and smooth for targets far, near and passing through", () => {
    for (const [from, to] of [
      ["9 1.25 0", "9 3 2"],
      ["0.2 1.25 -0.6", "0.2 1.25 0.6"],
      ["0.2 1.25 0", "0.2 1.25 0"],
      ["0.8 1.25 -0.3", "-0.8 1.6 -0.3"],
      ["0.2 2 0.01", "0.2 0.4 -0.01"],
    ] as const) {
      const model = build(`${carried(from, to)}
        vrm "a.vrm" { reach left target "orb" duration 4 blend 0 }`);
      let last: THREE.Vector3 | undefined;
      for (let step = 0; step <= 2000; step++) {
        const values = turns(model, step / 500);
        assert.ok(values.every(Number.isFinite));
        const wrist = where(model, "leftHand");
        if (last) {
          const moved = wrist.distanceTo(last);
          assert.ok(moved < 0.03, `${from} at ${step / 500}: ${moved}`);
        }
        last = wrist;
      }
    }
  });

  it("blends in and out, and turns only the two bones of its arm", () => {
    const line = "reach left target 0.4 1.1 0.3 start 1 duration 2 blend 0.5";
    const model = reaching(line);
    const rest = turns(reaching(""), 0);
    assert.equal(animationOf(model)?.duration, 3);
    assert.deepEqual(turns(model, 0.5), rest);
    const full = turns(model, 2);
    assert.notDeepEqual(full.slice(0, 8), rest.slice(0, 8));
    // The hand's own turn, and the other arm.
    assert.deepEqual(full.slice(8), rest.slice(8));
    assert.notDeepEqual(turns(model, 1.25), full);
    assert.deepEqual(turns(model, 3), rest);
    assert.deepEqual(turns(reaching(`${line} weight 0`), 2), rest);
  });

  it("goes over a gesture, and does not drift however a time is reached", () => {
    const script = `${carried("0.4 1 0.3", "0.4 1.6 0.3")}
      vrm "a.vrm" { name "a"
        gesture wave right start 0 duration 4
        reach left target "orb" duration 4 weight 0.5
        gaze target "orb" duration 4
      }
      vrm "a.vrm" { position 0 0 1
        reach right target "a" duration 4 }`;
    const model = build(script);
    const all = (scene: THREE.Object3D, time: number) => {
      poseModel(scene, time);
      const values: number[] = [];
      scene.traverse((object) => values.push(...object.quaternion.toArray()));
      return values;
    };
    const first = all(model, 1.3);
    for (const time of [3.7, 0, 2.2, 1.3, 4, 0.4]) all(model, time);
    assert.deepEqual(all(model, 1.3), first);
    assert.deepEqual(all(model, 1.3), first);
    assert.deepEqual(all(build(script), 1.3), first);
    // The gesture goes on in the other arm.
    const waving = reaching("gesture wave right start 0 duration 4");
    assert.deepEqual(turns(model, 1.3).slice(12), turns(waving, 1.3).slice(12));
  });

  it("reads a named part of a gazing head the same however a time is reached", () => {
    // The synthetic model, with an eye on its head to reach for.
    const library = {
      names: loaded.names,
      create(name: string) {
        const model = loaded.create(name);
        const eye = new THREE.Group();
        eye.name = "eye";
        eye.position.set(0.05, 0.05, 0.15);
        eye.userData[VRM_BONE_KEY] = "leftEye";
        bone(model, "head").add(eye);
        return model;
      },
    };
    const script = `vrm "a.vrm" { name "a"
        position 0.3 0 0.4
        orientation 0 0.8 0
        gaze target 3 3 0 duration 4 blend 0
      }
      vrm "a.vrm" { name "b"
        reach left target "a/eye" duration 4 blend 0 }`;
    const scene = () => {
      const model = astToThreeJS(parseShapeScript(script), { vrm: library });
      made.push(model);
      return model;
    };
    const hand = (model: THREE.Object3D, time: number) => {
      poseModel(model, time);
      const reacher = model.getObjectByName("b") as THREE.Object3D;
      return where(reacher, "leftHand");
    };
    const model = scene();
    const first = hand(model, 1);
    for (const time of [1, 3, 0, 1]) {
      near(hand(model, time), first);
      near(hand(scene(), time), first);
    }
  });

  it("stays smooth at a part weight", () => {
    for (const weight of [0.25, 0.5, 0.75]) {
      const model = build(`${carried("0.8 1.25 -0.3", "-0.8 1.6 -0.3")}
        vrm "a.vrm" { reach left target "orb" duration 4 blend 0 weight ${weight} }`);
      let last: THREE.Vector3 | undefined;
      for (let step = 0; step <= 2000; step++) {
        poseModel(model, step / 500);
        const wrist = where(model, "leftHand");
        if (last) assert.ok(wrist.distanceTo(last) < 0.03, `${step / 500}`);
        last = wrist;
      }
    }
  });

  it("warns of a target it cannot use", () => {
    assert.match(
      warningsOf(reaching('reach left target "nothing" duration 1')),
      /not in the model/,
    );
    assert.match(
      warningsOf(reaching('name "me"\nreach left target "me" duration 1')),
      /part of the model that reaches/,
    );
  });

  it("refuses invalid lines", () => {
    for (const [line, why] of [
      ["reach target 1 1 1 duration 1", /`left` or the `right`/],
      ["reach left camera duration 1", /goes to a `target`/],
      ["reach left target 1 2 duration 2", /missing a number/],
      ["reach left target 1 1 1", /needs a `duration`/],
      ["reach left target 1 1 1 duration 0", /0\.1 or more/],
      ["reach left target 1 1 1 duration 1 blend 0.6", /`blend`/],
      ["reach left target 1 1 1 duration 1 weight 2", /`weight`/],
      ["reach left target 1 1 1 duration 200", /end by/],
      [
        "reach left target 1 1 1 duration 1\nreach left target 1 1 1 duration 1",
        /one `reach left`/,
      ],
    ] as const)
      assert.throws(() => reaching(line), why, line);
  });
});
