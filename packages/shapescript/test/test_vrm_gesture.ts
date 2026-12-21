// `vrm "name" { gesture … }`: acts laid over a VRM's motion.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { loadVrmLibrary, type LoadedVrmLibrary } from "../src/vrm/index";
import { seatVrm } from "../src/shapescript/vrmSeat";
import { syntheticVrm } from "./syntheticVrm";
import { syntheticVrma } from "./syntheticVrma";

import { keepSpeechTiming, speechCue } from "../src/shapescript/speechTiming";
import { yomiPlanKey } from "../src/shapescript/yomiPlan";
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

  it("seats a talking model with ankles planted", () => {
    const base = build("");
    const seated = build(
      "seat 0.4\nidle natural duration 5\ngesture nod start 1 duration 1",
    );
    for (const side of ["left", "right"]) {
      const foot = side + "Foot";
      const a = place(seated, foot, 2);
      assert.ok(Math.abs(a.y - place(base, foot, 0).y) < 1e-5);
      assert.ok(a.z > 0.25);
      near(a, place(seated, foot, 1.5));
    }
    assert.throws(
      () => build("seat 0.4\nmotion " + JSON.stringify("walk.vrma")),
      /seat/,
    );
  });
  it("folds tagged skirt geometry on the seated copy only", () => {
    const model = build("");
    const hips = bone(model, "hips");
    assert.ok(hips instanceof THREE.Bone);
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [0, 0.61, 0.16, 0.1, 0.8, 0.13, -0.1, 0.8, 0.13],
        3,
      ),
    );
    g.setAttribute(
      "skinIndex",
      new THREE.Uint16BufferAttribute(new Array(12).fill(0), 4),
    );
    g.setAttribute(
      "skinWeight",
      new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
    );
    const skirt = new THREE.SkinnedMesh(g);
    model.add(skirt);
    skirt.bind(new THREE.Skeleton([hips]));
    g.userData.seatedSkirt = true;
    const plain = build("");
    seatVrm(model, 0.43);
    assert.notEqual(skirt.geometry, g);
    assert.ok(skirt.geometry.getAttribute("position").getZ(0) > 0.24);
    assert.ok(Math.abs(g.getAttribute("position").getZ(0) - 0.16) < 1e-6);
    assert.ok(place(plain, "hips", 0).y > 0.7);
    g.dispose();
  });
  it("returns a wave to the lap, including after a backward seek", () => {
    const still = build("seat 0.4");
    const talk = build(
      "seat 0.4\ngesture wave left start 1 duration 2\ngesture nod start 4 duration 1",
    );
    for (const side of ["left", "right"]) {
      const wrist = side + "Hand";
      const hand = place(still, wrist, 0);
      const thigh = place(still, side + "UpperLeg", 0);
      const knee = place(still, side + "LowerLeg", 0);
      assert.ok(hand.z > thigh.z && hand.z < knee.z && hand.y > thigh.y);
      // In the fixture the hand extends along the signed local X axis.
      const fingers = new THREE.Vector3(side === "left" ? 1 : -1, 0, 0);
      fingers.transformDirection(bone(still, wrist).matrixWorld);
      assert.ok(fingers.z > 0.85 && fingers.y < -0.25);
      near(place(talk, wrist, 4), hand);
      if (side === "left")
        assert.ok(place(talk, wrist, 2).distanceTo(hand) > 0.2);
      else near(place(talk, wrist, 2), hand);
      near(place(talk, wrist, 0), hand);
    }
  });
  it("claps twice per second with the wrists close at contact", () => {
    const model = build("gesture clap start 0 duration 2");
    const gap = (t: number) =>
      place(model, "leftHand", t).distanceTo(place(model, "rightHand", t));
    assert.ok(gap(0.75) < 0.08, String(gap(0.75)));
    assert.ok(gap(1) > 0.2);
  });

  it("relaxes both arms, adds breathing and can be scrubbed", () => {
    const idle = build("idle natural duration 6 intensity 0.6");
    for (const side of ["left", "right"]) {
      assert.ok(
        place(idle, side + "UpperArm", 1).y - place(idle, side + "Hand", 1).y >
          0.35,
      );
    }
    const at = turn(idle, "spine", 1);
    assert.ok(at.angleTo(turn(idle, "spine", 3)) > 0.01);
    same(at, turn(idle, "spine", 1), "seek");
    for (const kind of [
      "present left",
      "chest right",
      "think left",
      "explain right",
      "beckon left",
      "open",
      "shrug",
      "surprise",
      "bow",
    ]) {
      const model = build(
        "idle natural duration 4 intensity 0.6\ngesture " +
          kind +
          " start 1 duration 2 weight 0.7",
      );
      const boneName =
        kind === "bow"
          ? "spine"
          : kind.endsWith("right")
            ? "rightUpperArm"
            : "leftUpperArm";
      assert.ok(
        turn(model, boneName, 2).angleTo(turn(idle, boneName, 2)) > 0.05,
        kind,
      );
      same(turn(model, boneName, 3.5), turn(idle, boneName, 3.5), kind);
    }
  });

  it("anchors a pose to the speaker's synthesized words even after seeking", () => {
    const ys = "ja /<a:0>a<t:あ> i<t:い>/";
    const bytes = new Uint8Array(32000);
    keepSpeechTiming(bytes, [
      { text: "あ", start: 0.3, end: 0.6 },
      { text: "い", start: 1.25, end: 1.6 },
    ]);
    const script = `dialogue {
      line "A" at 1 "あい" yomi "${ys}"
    }
    vrm "a.vrm" {
      name "A"
      gesture nod on "い" offset -0.25 duration 0.5
      gaze target 1 1 2 on "あ" duration 0.3
      reach left target 0.3 1 0.4 on "い" duration 0.5
    }`;
    const model = astToThreeJS(parseShapeScript(script), {
      vrm: library,
      yomiAudio: new Map([[yomiPlanKey({ version: 2, ys }), bytes]]),
    });
    made.push(model);
    const rest = turn(model, "head", 0);
    assert.ok(turn(model, "head", 2.25).angleTo(rest) > 0.1);
    same(turn(model, "head", 1.95), rest, "before");
    assert.equal(
      speechCue(
        [
          { text: "あい", start: 0, end: 2 },
          { text: "あい", start: 4, end: 6, audio: bytes },
        ],
        "い",
        2,
      ),
      5.25,
    );
    assert.throws(() => build('gesture nod on "missing"'), /speech cue/);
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

import { secondaryRigs } from "../src/shapescript/vrm";
import { secondaryTracks } from "../src/shapescript/secondary";
it("bakes springs deterministically and restores the bind rotation", () => {
  const model = new THREE.Group(),
    bone = new THREE.Bone();
  model.add(bone);
  secondaryRigs.set(model, () => ({
    bones: [bone],
    start() {},
    step(dt) {
      bone.rotation.z += dt;
    },
    dispose() {},
  }));
  const bake = () => secondaryTracks(model, [], 1, 0.5)[0]?.turn;
  const result = bake();
  assert.equal(result?.times.length, 31);
  assert.ok(Math.abs((result?.values.at(-2) ?? NaN) - Math.sin(0.25)) < 1e-6);
  assert.ok(Math.abs(bone.rotation.z) < 1e-12);
  assert.deepEqual(result, bake());
});
