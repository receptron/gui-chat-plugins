// `vrm "name" { dance { … } }`: a rig's dance on a VRM's humanoid bones.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { motionBounds } from "../src/display/playback";
import { loadVrmLibrary, type LoadedVrmLibrary } from "../src/vrm/index";
import { syntheticVrm } from "./syntheticVrm";

let library: LoadedVrmLibrary;
const made: THREE.Object3D[] = [];

const build = (script: string): THREE.Group => {
  const model = astToThreeJS(parseShapeScript(script), { vrm: library });
  made.push(model);
  return model;
};
const dance = (moves: string, lines = ""): THREE.Group =>
  build(`vrm "a.vrm" {\n ${lines}\n dance {\n ${moves}\n }\n}`);

/** Where a bone of the `index`th model is at `time`. */
function placeAt(
  model: THREE.Object3D,
  bone: string,
  time: number,
  index = 0,
): THREE.Vector3 {
  poseModel(model, time);
  const found = (model.children[index] as THREE.Object3D).getObjectByName(bone);
  assert.ok(found, bone);
  return found.getWorldPosition(new THREE.Vector3());
}

const near = (
  actual: THREE.Vector3,
  expected: THREE.Vector3,
  within: number,
  what: string,
) =>
  assert.ok(
    actual.distanceTo(expected) <= within,
    `${what}: ${actual.toArray()} is not ${expected.toArray()}`,
  );

/** The synthetic model's feet and hips as its file has them. */
const LEFT_FOOT = new THREE.Vector3(0.1, 0.05, 0);
const RIGHT_FOOT = new THREE.Vector3(-0.1, 0.05, 0);
const HIPS = new THREE.Vector3(0, 0.8, 0);

describe("vrm dance", () => {
  before(async () => {
    library = await loadVrmLibrary({ "a.vrm": syntheticVrm() });
  });
  after(() => {
    made.forEach(disposeObject3D);
    library.dispose();
  });

  it("leaves a vrm with no dance still, as its file has it", () => {
    const model = build(`vrm "a.vrm"`);
    assert.equal(animationOf(model), undefined);
    near(
      placeAt(model, "leftHand", 0),
      new THREE.Vector3(0.2, 0.75, 0),
      1e-4,
      "the posed arm",
    );
  });

  it("keeps the jingle's beat, or its own tempo", () => {
    const length = (model: THREE.Object3D) => animationOf(model)?.duration ?? 0;
    const music = `jingle {\n tempo 100\n musicbox "C5:4"\n }\n`;
    const played = build(
      `${music}vrm "a.vrm" {\n dance {\n step beats 8\n }\n}`,
    );
    assert.ok(Math.abs(length(played) - 4.8) < 1e-9);
    assert.ok(sceneInfoOf(played).jingle);
    assert.ok(Math.abs(length(dance("tempo 160\n step beats 8")) - 3) < 1e-9);
    assert.ok(Math.abs(length(dance("step beats 8")) - 4) < 1e-9);
    assert.throws(
      () => build(`vrm "a.vrm" {\n dance {\n step beats 8\n }\n}\n${music}`),
      /above the rigs/,
    );
  });

  it("lowers both arms from a T pose, or from the file's pose, once", () => {
    // The file has its left arm hanging and its right arm out.
    const model = dance("hold beats 4");
    const along = (side: "left" | "right") =>
      placeAt(model, `${side}Hand`, 1)
        .sub(placeAt(model, `${side}UpperArm`, 1))
        .normalize();
    const left = along("left");
    const right = along("right");
    for (const arm of [left, right])
      assert.ok(arm.y < -0.7 && arm.y > -0.99, `hangs: ${arm.toArray()}`);
    assert.ok(left.x > 0.1 && right.x < -0.1, "each out to its own side");
    near(left, right.setX(-right.x), 0.01, "the two alike");
  });

  it("faces +z: a heel goes ahead on the dancer's own right", () => {
    const model = dance("heel beats 2 right");
    // Halfway through the first beat the right heel is out (120 a minute).
    const foot = placeAt(model, "rightFoot", 0.25);
    assert.ok(foot.z > 0.15, `ahead: ${foot.toArray()}`);
    assert.ok(foot.x < RIGHT_FOOT.x - 0.02, `right: ${foot.toArray()}`);
    near(placeAt(model, "leftFoot", 0.25), LEFT_FOOT, 0.005, "standing foot");
  });

  it("keeps planted feet down while the hips move", () => {
    const model = dance("hold beats 4");
    const hips = [0, 0.25, 0.5].map((time) => placeAt(model, "hips", time));
    assert.ok(hips.every((place) => place.y < HIPS.y - 0.01));
    assert.ok(Math.abs((hips[0]?.y ?? 0) - (hips[1]?.y ?? 0)) > 0.005);
    for (let time = 0; time <= 2; time += 0.1) {
      near(placeAt(model, "leftFoot", time), LEFT_FOOT, 0.005, `at ${time}`);
      near(placeAt(model, "rightFoot", time), RIGHT_FOOT, 0.005, `at ${time}`);
    }
  });

  it("travels to the dancer's right and back without drift", () => {
    const model = dance("sidestep beats 4 right\n sidestep beats 4 left");
    const middle = placeAt(model, "hips", 2);
    assert.ok(middle.x < -0.2, `right is -x: ${middle.toArray()}`);
    for (const bone of ["hips", "leftFoot", "rightFoot"])
      near(
        placeAt(model, bone, 4),
        placeAt(model, bone, 0),
        0.01,
        `${bone} ends where it began`,
      );
  });

  it("turns right round, its feet coming back to their own sides", () => {
    const model = dance("spin beats 4");
    near(placeAt(model, "leftFoot", 2), LEFT_FOOT, 0.01, "left");
    near(placeAt(model, "rightFoot", 2), RIGHT_FOOT, 0.01, "right");
    // Half way round, each stands where the other did: the model's own
    // stance, wider than the rig's, has turned with it.
    const half = dance("spin beats 4 turns 0.5");
    near(placeAt(half, "leftFoot", 2), RIGHT_FOOT, 0.01, "left, turned");
    near(placeAt(half, "rightFoot", 2), LEFT_FOOT, 0.01, "right, turned");
  });

  it("seeks to the same pose in any order", () => {
    const model = dance("tap beats 4\n kick beats 4 with wave right");
    const bones = ["head", "leftHand", "rightHand", "leftFoot", "rightFoot"];
    const read = (time: number) =>
      bones.flatMap((bone) => placeAt(model, bone, time).toArray());
    const first = read(1.3);
    read(3.7);
    read(0);
    assert.deepEqual(read(1.3), first);
  });

  it("is each instance's own, placed as it is written", () => {
    const model = build(`vrm "a.vrm" {
  position 2 0 0
  orientation 0 1 0
  dance {
    sidestep beats 4 right
  }
}
vrm "a.vrm"
vrm "a.vrm" {
  dance {
    hold beats 4
  }
}`);
    // Turned right round: its own right is now +x.
    assert.ok(placeAt(model, "hips", 2, 0).x > 2.2);
    near(placeAt(model, "leftFoot", 2, 1), LEFT_FOOT, 1e-4, "the still one");
    near(placeAt(model, "leftFoot", 2, 2), LEFT_FOOT, 0.005, "the other");
  });

  it("is framed over its motion, drawn wherever it goes, and followed", () => {
    const model = build(`camera {
  position 0 1 5
  target "lead"
}
vrm "a.vrm" {
  name "lead"
  dance {
    sidestep beats 8 right
  }
}`);
    const room = motionBounds(model);
    assert.ok(room && room.min.x < -0.9, `${room?.min.x}`);
    model.traverse((object) => {
      if ((object as THREE.SkinnedMesh).isSkinnedMesh)
        assert.equal(object.frustumCulled, false);
    });
    const look = sceneInfoOf(model).camera?.look;
    assert.ok((look?.y ?? 0) > 0.6, "the camera looks at the hips");
  });

  it("refuses what it cannot dance, naming the vrm", () => {
    assert.throws(() => dance(""), /`vrm "a\.vrm"`.*no moves/);
    assert.throws(
      () => dance("step beats 200\nstep beats 200\nhold beats 201"),
      /the most is 300 s/,
    );
    assert.throws(
      () => parseShapeScript(`vrm "a.vrm" { dance { hold }\n dance { hold } }`),
      /one `dance`/,
    );
    assert.throws(
      () => parseShapeScript(`vrm "a.vrm" {\n clip walk\n }`),
      /dance/,
    );
  });
});
