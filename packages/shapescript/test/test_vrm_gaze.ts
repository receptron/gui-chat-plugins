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
const withEyes = (source: VrmLibrary = loaded): VrmLibrary => ({
  names: source.names,
  create(name) {
    const model = source.create(name);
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

  it("lets eyes lead the head and restores that pose when seeking back", () => {
    const model = gazing("gaze target 2 1.5 2 duration 2 blend 0 lag 0.15");
    poseModel(model, 0.22);
    assert.equal(facing(model, "spine")[0], 0);
    poseModel(model, 0.6);
    assert.ok(facing(model, "spine")[0] > 0.01);
    assert.ok(facing(model, "head")[0] > 0.1);
    poseModel(model, 0.1);
    assert.equal(facing(model, "head")[0], 0);
    assert.ok(facing(model, "leftEye")[0] > 0.05);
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
      ["gaze camera duration 301", /end by/],
      ["gaze camera duration 1\ngaze camera duration 1", /one `gaze`/],
    ] as const)
      assert.throws(() => gazing(line), why, line);
  });
});

/** What each expression moves the one morph by, to tell them apart. */
const MORPHS = {
  happy: 0.5,
  lookLeft: 0.4,
  lookRight: 0.3,
  lookUp: 0.2,
  lookDown: 0.1,
};

function lookingVrm(
  type: "bone" | "expression",
  names: readonly string[] = Object.keys(MORPHS),
): Uint8Array {
  const rangeMap = { inputMaxValue: 90, outputScale: 1 };
  return syntheticVrm({
    edit: (json) => {
      // (The body's node is the last.)
      const node = (json as unknown as { nodes: unknown[] }).nodes.length - 1;
      json.extensions.VRMC_vrm.lookAt = {
        type,
        offsetFromHeadBone: [0, 0.06, 0],
        rangeMapHorizontalInner: rangeMap,
        rangeMapHorizontalOuter: rangeMap,
        rangeMapVerticalDown: rangeMap,
        rangeMapVerticalUp: rangeMap,
      };
      json.extensions.VRMC_vrm.expressions = {
        preset: Object.fromEntries(
          Object.entries(MORPHS)
            .filter(([name]) => names.includes(name))
            .map(([name, weight]) => [
              name,
              { morphTargetBinds: [{ node, index: 0, weight }] },
            ]),
        ),
      };
    },
  });
}

describe("vrm gaze by expressions", () => {
  const libraries: LoadedVrmLibrary[] = [];
  const models: THREE.Object3D[] = [];
  let painted: LoadedVrmLibrary;

  const load = async (bytes: Uint8Array) => {
    const each = await loadVrmLibrary({ "a.vrm": bytes });
    libraries.push(each);
    return each;
  };
  const scene = (script: string, vrm: VrmLibrary = painted): THREE.Group => {
    const model = astToThreeJS(parseShapeScript(script), { vrm });
    models.push(model);
    return model;
  };
  const looking = (line: string, vrm?: VrmLibrary) =>
    scene(`vrm "a.vrm" {\n${line}\n}`, vrm);
  const morph = (model: THREE.Object3D, time: number): number => {
    poseModel(model, time);
    let found: number | undefined;
    model.traverse((object) => {
      found ??= (object as THREE.Mesh).morphTargetInfluences?.[0];
    });
    return found ?? Number.NaN;
  };
  const near = (actual: number, expected: number) =>
    assert.ok(Math.abs(actual - expected) < 1e-3, `${actual} != ${expected}`);
  /** A point `degrees` above the level of the eyes, far ahead. */
  const above = (degrees: number) =>
    `0 ${1.46 + 100 * Math.tan(THREE.MathUtils.degToRad(degrees))} 100`;
  // The head takes 0.7 of the way, and the eyes the rest, of 90 degrees.
  const LEFT = (MORPHS.lookLeft * 13.5) / 90;
  const RIGHT = (MORPHS.lookRight * 13.5) / 90;

  before(async () => {
    painted = await load(lookingVrm("expression"));
  });
  after(() => {
    models.forEach(disposeObject3D);
    libraries.forEach((each) => each.dispose());
  });

  it("shows the look on the side of the target", () => {
    for (const [target, expected] of [
      ["2 1.46 2", LEFT],
      ["-2 1.46 2", RIGHT],
      [above(20), (MORPHS.lookUp * 6) / 90],
      [above(-20), (MORPHS.lookDown * 6) / 90],
    ] as const)
      near(
        morph(looking(`gaze target ${target} duration 2 blend 0`), 1),
        expected,
      );
  });

  it("leaves nothing of an earlier time after a seek or a reset", () => {
    const model = looking("gaze target 2 1.46 2 start 1 duration 2 blend 0.5");
    for (const [time, expected] of [
      [2, LEFT],
      [0.5, 0],
      [2, LEFT],
      [3, 0],
      [2, LEFT],
      [0, 0],
    ] as const)
      near(morph(model, time), expected);
  });

  it("changes sides with a target that crosses over", () => {
    const model = scene(`${carried("2 1.46 2", "-2 1.46 2")}
      vrm "a.vrm" { gaze target "orb" duration 4 blend 0 }`);
    near(morph(model, 0), LEFT);
    near(morph(model, 4), RIGHT);
    near(morph(model, 0), LEFT);
  });

  it("keeps the face beside the look", () => {
    const model = looking(
      "face { blink none\nkey 0 expression happy }\ngaze target 2 1.46 2 duration 2 blend 0",
    );
    near(morph(model, 1), MORPHS.happy + LEFT);
  });

  it("leaves eye bones alone", () => {
    const model = looking("gaze target 2 1.46 2 duration 2", withEyes(painted));
    poseModel(model, 1);
    for (const name of ["leftEye", "rightEye"])
      assert.ok(
        bone(model, name).quaternion.equals(new THREE.Quaternion()),
        name,
      );
    assert.ok(morph(model, 1) > 0);
  });

  it("turns eye bones for a bone model, or without look expressions", async () => {
    for (const bytes of [
      lookingVrm("bone"),
      lookingVrm("expression", ["happy"]),
    ]) {
      const model = looking(
        "gaze target 2 1.46 2 duration 2",
        withEyes(await load(bytes)),
      );
      poseModel(model, 1);
      assert.ok(facing(model, "leftEye")[0] > facing(model, "head")[0]);
      // (The file's own weight: no expression was written.)
      near(morph(model, 1), 0.25);
    }
  });

  it("warns of the look expressions a model lacks", async () => {
    const some = await load(lookingVrm("expression", ["lookLeft"]));
    assert.match(
      warningsOf(looking("gaze target 2 1.46 2 duration 2", some)),
      /lookRight, lookUp, lookDown/,
    );
  });
});
