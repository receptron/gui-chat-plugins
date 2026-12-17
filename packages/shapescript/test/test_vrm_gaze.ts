// `vrm "name" { gaze … }`: eyes, neck and head turned towards a target.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { loadVrmLibrary, type LoadedVrmLibrary } from "../src/vrm/index";
import { VRM_BONE_KEY, type VrmLibrary } from "../src/shapescript/vrm";
import {
  VRM_GAZE_EYE_LIMIT,
  VRM_GAZE_HEAD_LIMIT,
  vrmGazeEffect,
  vrmGazeRig,
} from "../src/shapescript/vrmGaze";
import { syntheticVrm } from "./syntheticVrm";

let loaded: LoadedVrmLibrary;
let library: VrmLibrary;
const made: THREE.Object3D[] = [];

/** The synthetic model, with the neck and eyes it does not have. */
const withEyes = (): VrmLibrary => ({
  names: loaded.names,
  create(name) {
    const model = loaded.create(name);
    const bones = new Map<string, THREE.Object3D>();
    model.traverse((object) => {
      const bone: unknown = object.userData[VRM_BONE_KEY];
      if (typeof bone === "string") bones.set(bone, object);
    });
    const add = (
      bone: string,
      parent: THREE.Object3D,
      x: number,
      y: number,
    ) => {
      const node = new THREE.Group();
      node.position.set(x, y, 0);
      node.userData[VRM_BONE_KEY] = bone;
      parent.add(node);
      return node;
    };
    const head = bones.get("head") as THREE.Object3D;
    const neck = add("neck", bones.get("spine") as THREE.Object3D, 0, 0.3);
    neck.add(head);
    head.position.set(0, 0.1, 0);
    add("leftEye", head, 0.04, 0.05);
    add("rightEye", head, -0.04, 0.05);
    return model;
  },
});

const build = (script: string, vrm = library): THREE.Group => {
  const model = astToThreeJS(parseShapeScript(script), { vrm });
  made.push(model);
  return model;
};
const gazing = (line: string, rest = ""): THREE.Group =>
  build(`${rest}\nvrm "a.vrm" {\n${line}\n}`);
const bone = (model: THREE.Object3D, name: string): THREE.Object3D => {
  let found: THREE.Object3D | undefined;
  model.traverse((object) => {
    if (object.userData[VRM_BONE_KEY] === name) found ??= object;
  });
  assert.ok(found, name);
  return found;
};
const forward = (object: THREE.Object3D): THREE.Vector3 =>
  new THREE.Vector3(0, 0, 1).applyQuaternion(
    object.getWorldQuaternion(new THREE.Quaternion()),
  );
/** Yaw and pitch of where a bone faces, in the world. */
const facing = (model: THREE.Object3D, name: string): [number, number] => {
  const to = forward(bone(model, name));
  return [Math.atan2(to.x, to.z), Math.asin(to.y)];
};
const eyeError = (model: THREE.Object3D, target: THREE.Vector3): number => {
  const eye = bone(model, "leftEye");
  return forward(eye).angleTo(
    target.clone().sub(eye.getWorldPosition(new THREE.Vector3())),
  );
};
const turns = (model: THREE.Object3D, time: number): number[] => {
  poseModel(model, time);
  return ["neck", "head", "leftEye", "rightEye"].flatMap((name) =>
    bone(model, name).quaternion.toArray(),
  );
};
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
const ORB = carried("-1 1.5 2", "1 1.5 2");

describe("vrm gaze", () => {
  before(async () => {
    loaded = await loadVrmLibrary({ "a.vrm": syntheticVrm() });
    library = withEyes();
  });
  after(() => {
    made.forEach(disposeObject3D);
    loaded.dispose();
  });

  it("follows a moving named target, in world coordinates", () => {
    const model = build(
      `${ORB}\nvrm "a.vrm" { position 0.3 0 0\ngaze target "orb" duration 4 }`,
    );
    const orb = model.getObjectByName("orb") as THREE.Object3D;
    const yaws = [0.5, 2, 3.5].map((time) => {
      poseModel(model, time);
      const at = orb.getWorldPosition(new THREE.Vector3());
      assert.ok(eyeError(model, at) < 0.05, `${eyeError(model, at)}`);
      return facing(model, "head")[0];
    }) as [number, number, number];
    assert.ok(yaws[0] < yaws[1] && yaws[1] < yaws[2], `${yaws}`);
  });

  it("looks at a point through the model's own placement", () => {
    const model = gazing(
      `position 1 0 0\norientation 0 -0.5 0\ngaze target 3 1.5 0.5 duration 2`,
    );
    poseModel(model, 1);
    const error = eyeError(model, new THREE.Vector3(3, 1.5, 0.5));
    assert.ok(error < 0.05, `${error}`);
  });

  it("looks at the authored camera, also at time 0", () => {
    const model = gazing(
      "gaze camera duration 2 blend 0",
      "camera { position 1 1.5 2 }",
    );
    assert.ok(eyeError(model, new THREE.Vector3(1, 1.5, 2)) < 0.05);
    assert.match(
      warningsOf(gazing("gaze camera duration 2")),
      /no `camera` with a `position`/,
    );
  });

  it("keeps within reach", () => {
    const model = gazing("gaze target 5 9 0.2 duration 2");
    poseModel(model, 1);
    const [yaw, pitch] = facing(model, "head");
    assert.ok(yaw > 0 && yaw <= VRM_GAZE_HEAD_LIMIT[0] + 1e-6);
    assert.ok(pitch > 0 && pitch <= VRM_GAZE_HEAD_LIMIT[1] + 1e-6);
    const eye = bone(model, "leftEye").quaternion;
    assert.ok(
      eye.angleTo(new THREE.Quaternion()) <=
        Math.hypot(...VRM_GAZE_EYE_LIMIT) + 1e-6,
    );
  });

  it("does not flip for a target passing behind", () => {
    const model = build(
      `${carried("-0.05 1.5 -2", "0.05 1.5 -2")}
      vrm "a.vrm" { gaze target "orb" duration 4 blend 0 }`,
    );
    for (let time = 0; time <= 4; time += 0.1) {
      poseModel(model, time);
      assert.ok(Math.abs(facing(model, "head")[0]) < 0.01, `${time}`);
    }
  });

  it("blends in and out, with a weight, and defines the timeline", () => {
    const model = gazing("gaze target 2 1.5 2 start 1 duration 2 blend 0.5");
    assert.equal(animationOf(model)?.duration, 3);
    const yaw = (time: number) => {
      poseModel(model, time);
      return facing(model, "head")[0];
    };
    assert.equal(yaw(0.5), 0);
    assert.ok(yaw(1.25) > 0 && yaw(1.25) < yaw(2));
    assert.ok(Math.abs(yaw(3)) < 1e-9);
    const half = gazing("gaze target 2 1.5 2 duration 2 weight 0.5");
    poseModel(half, 1);
    assert.ok(Math.abs(facing(half, "head")[0] - yaw(2) / 2) < 0.03);
  });

  it("adds to a gesture, and gives the same pose however it is reached", () => {
    const script = `${ORB}\nvrm "a.vrm" {
      gesture nod start 0 duration 4
      gaze target "orb" duration 4
    }`;
    const model = build(script);
    const first = turns(model, 1.3);
    for (const time of [3.7, 0, 2.2, 4, 0.4]) turns(model, time);
    assert.deepEqual(turns(model, 1.3), first);
    assert.deepEqual(turns(build(script), 1.3), first);
    const still = build(`${ORB}\nvrm "a.vrm" { gaze target "orb" duration 4 }`);
    assert.notDeepEqual(turns(still, 1.3), first);
  });

  it("steers from where the head and eyes already face", () => {
    const up = new THREE.Vector3(0, 1, 0);
    const radians = THREE.MathUtils.degToRad;
    /** A model with bones already turned by `yaws`, looking `at` a yaw. */
    const looked = (yaws: Record<string, number>, at: number) => {
      const model = library.create("a.vrm") as THREE.Object3D;
      made.push(model);
      const rig = vrmGazeRig(model);
      for (const [name, yaw] of Object.entries(yaws))
        rig.own.get(bone(model, name))?.setFromAxisAngle(up, radians(yaw));
      model.updateMatrixWorld(true);
      const head = bone(model, "head").getWorldPosition(new THREE.Vector3());
      const target = new THREE.Vector3(0, 0, 100)
        .applyAxisAngle(up, radians(at))
        .setY(head.y + 0.05);
      const timing = { start: 0, duration: 2, blend: 0, weight: 1 };
      const look = (_: number, into: THREE.Vector3) => !!into.copy(target);
      vrmGazeEffect(model, [{ rig, timing, look }], []).seek(
        1,
        timing.duration,
      );
      return { model, target };
    };
    for (const [at, expected] of [
      [40, 40],
      [0, 12],
      [-20, -2],
      [180, 40],
    ] as const) {
      const yaw = facing(looked({ head: 40 }, at).model, "head")[0];
      assert.ok(Math.abs(yaw - radians(expected)) < 0.01, `${at}: ${yaw}`);
    }
    const eyes = looked({ leftEye: 10, rightEye: 10 }, 0);
    assert.ok(eyeError(eyes.model, eyes.target) < 0.01);
  });

  it("does not drift when two models look at each other", () => {
    const model = build(`vrm "a.vrm" { name "a"\nposition -0.5 0 0
        gaze target "b" duration 2 }
      vrm "a.vrm" { name "b"\nposition 0.5 0 1
        gaze target "a" duration 2 }`);
    const first = turns(model, 1);
    turns(model, 0.3);
    turns(model, 1.7);
    assert.deepEqual(turns(model, 1), first);
  });

  it("warns of bones a model lacks, and of a target not there", () => {
    const bare = build('vrm "a.vrm" { gaze target 1 1 1 duration 1 }', loaded);
    assert.match(warningsOf(bare), /neck, leftEye, rightEye/);
    assert.match(
      warningsOf(gazing('gaze target "nothing" duration 1')),
      /not in the model/,
    );
  });

  it("refuses invalid lines", () => {
    for (const [line, why] of [
      ["gaze camera", /needs a `duration`/],
      ["gaze duration 2", /`target` or the `camera`/],
      ["gaze target 1 2 duration 2", /missing a number/],
      ["gaze camera duration 0", /0\.1 or more/],
      ["gaze camera start -1 duration 1", /`start`/],
      ["gaze camera duration 1 blend 0.6", /`blend`/],
      ["gaze camera duration 1 weight 2", /`weight`/],
      ["gaze camera duration 200", /end by/],
      ["gaze camera duration 1\ngaze camera duration 1", /one `gaze`/],
    ] as const)
      assert.throws(() => gazing(line), why, line);
  });
});
