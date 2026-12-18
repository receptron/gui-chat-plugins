// `vrm "name" { motion "walk.vrma" }`: a VRM Animation on a VRM's humanoid bones.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { MAX_VRM_MOTION_SECONDS } from "../src/shapescript/vrm";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { loadVrmLibrary, type LoadedVrmLibrary } from "../src/vrm/index";
import { syntheticVrm } from "./syntheticVrm";
import { syntheticVrma, type SyntheticVrmaOptions } from "./syntheticVrma";

let library: LoadedVrmLibrary;
const made: THREE.Object3D[] = [];

const build = (script: string): THREE.Group => {
  const model = astToThreeJS(parseShapeScript(script), { vrm: library });
  made.push(model);
  return model;
};
const move = (options = ""): THREE.Group =>
  build(`vrm "a.vrm" {\n motion "walk.vrma" ${options}\n}`);
const lengthOf = (model: THREE.Object3D): number =>
  animationOf(model)?.duration ?? 0;

function placeAt(
  model: THREE.Object3D,
  bone: string,
  time: number,
): THREE.Vector3 {
  poseModel(model, time);
  const found = (model.children[0] as THREE.Object3D).getObjectByName(bone);
  assert.ok(found, bone);
  return found.getWorldPosition(new THREE.Vector3());
}

const near = (
  actual: THREE.Vector3,
  expected: [number, number, number],
  what: string,
) =>
  assert.ok(
    actual.distanceTo(new THREE.Vector3(...expected)) <= 1e-3,
    `${what}: ${actual.toArray()} is not ${expected}`,
  );

const load = (options?: SyntheticVrmaOptions) =>
  loadVrmLibrary({ "walk.vrma": syntheticVrma(options) });

describe("vrm motion", () => {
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

  it("lists motions apart from models", () => {
    assert.deepEqual(library.names, ["a.vrm"]);
    assert.deepEqual(library.motionNames, ["walk.vrma"]);
    assert.equal(library.motion("walk.vrma").duration, 2);
  });

  it("carries the hips, scaled to the model's height", () => {
    const model = move();
    assert.equal(lengthOf(model), 2);
    near(placeAt(model, "hips", 0), [0, 0.8, 0], "start");
    near(placeAt(model, "hips", 1), [0, 1, 0.5], "the top of the jump");
    near(placeAt(model, "hips", 2), [0, 0.8, 1], "end");
    // The model's legs go with it, at their own length.
    near(placeAt(model, "leftFoot", 2), [0.1, 0.05, 1], "foot");
  });

  it("turns the bones from the T pose, in the model's space", () => {
    const model = move();
    // A quarter about +Y takes the shoulder from +X to -Z of the body.
    near(placeAt(model, "leftUpperArm", 2), [0, 1.25, 0.8], "shoulder");
    // The file hangs this arm; a quarter about +Z of the T pose raises what
    // hangs to +X, which the spine's turn then takes to -Z.
    near(placeAt(model, "leftHand", 2), [0, 1.25, 0.3], "hand");
    near(placeAt(model, "leftHand", 0), [0.2, 0.75, 0], "at rest");
  });

  it("plays at its speed and over again, going on from where it was", () => {
    const fast = move("speed 2");
    assert.equal(lengthOf(fast), 1);
    near(placeAt(fast, "hips", 0.5), [0, 1, 0.5], "half way");
    const twice = move("repeat 2");
    assert.equal(lengthOf(twice), 4);
    near(placeAt(twice, "hips", 3), [0, 1, 1.5], "the second jump");
    near(placeAt(twice, "hips", 4), [0, 0.8, 2], "end");
  });

  it("reads on the 60 Hz grid, whatever a float32 end time adds", async () => {
    const usual = library;
    try {
      for (const [end, repeat, steps] of [
        [0, 1, 0],
        [0.8, 1, 48], // float32: 0.800000011920929
        [0.8, 3, 144],
        [0.7, 1, 42], // float32: a little under
        [0.81, 1, 49], // off the grid: a last short step
        [1e-4, 1, 1],
        [1e-4, 3, 1],
      ] as const) {
        // (A motion of no length has one key.)
        const vrma = syntheticVrma(
          end
            ? { end }
            : { edit: (json) => json.accessors.forEach((a) => (a.count = 1)) },
        );
        library = await loadVrmLibrary({
          "a.vrm": syntheticVrm(),
          "walk.vrma": vrma,
        });
        try {
          const model = move(`repeat ${repeat}`);
          const duration = Math.fround(end) * repeat;
          const expected = Array.from({ length: steps }, (_, key) => key / 60);
          expected.push(duration);
          const tracks = animationOf(model)?.tracks ?? [];
          assert.ok(tracks.length > 0);
          for (const track of tracks)
            assert.deepEqual(track.turn?.times, expected, `${end} x${repeat}`);
          assert.equal(lengthOf(model), duration);
          const travel = end ? repeat : 0;
          near(
            placeAt(model, "hips", duration),
            [0, 0.8, travel],
            "final pose",
          );
        } finally {
          library.dispose();
        }
      }
    } finally {
      library = usual;
    }
  });

  it("is placed and sized with the model, travel and all", () => {
    const model = build(
      `vrm "a.vrm" {\n position 1 0 0\n size 2\n motion "walk.vrma"\n}`,
    );
    near(placeAt(model, "hips", 2), [1, 1.6, 2], "end");
  });

  it("reads step and cubic keys", async () => {
    for (const [interpolation, height] of [
      ["STEP", 1.6],
      ["CUBICSPLINE", 1.8],
    ] as const) {
      const other = await load({ interpolation });
      const { hips } = other.motion("walk.vrma").sample(0.5);
      assert.ok(Math.abs(hips.y - height) < 1e-4, `${interpolation} ${hips.y}`);
    }
  });

  it("refuses a motion beside a dance, or two of them", () => {
    const dance = "dance {\n step beats 4\n }";
    for (const inside of [
      `motion "walk.vrma"\n ${dance}`,
      `${dance}\n motion "walk.vrma"`,
      `motion "walk.vrma"\n motion "walk.vrma"`,
    ])
      assert.throws(
        () => build(`vrm "a.vrm" {\n ${inside}\n}`),
        /one `motion` or one `dance`/,
      );
  });

  it("refuses what it was not given, and what is out of range", () => {
    assert.throws(
      () => build(`vrm "a.vrm" {\n motion "run.vrma"\n}`),
      /no VRM Animation of that name.*walk\.vrma/,
    );
    assert.throws(() => move("speed 0"), /speed/);
    assert.throws(() => move("speed 100"), /speed/);
    assert.throws(() => move("repeat 1.5"), /repeat/);
    assert.throws(() => move("repeat 0"), /repeat/);
    assert.throws(() => move("speed 0.1 repeat 100"), /the most is 300/);
    // The walk is 2 s: 75 times at half the pace is exactly the most.
    assert.equal(MAX_VRM_MOTION_SECONDS, 300);
    assert.equal(lengthOf(move("speed 0.5 repeat 75")), MAX_VRM_MOTION_SECONDS);
    assert.throws(() => move("speed 0.5 repeat 76"), /the most is 300/);
    assert.throws(() => move("speed 1 speed 2"), /one `speed`/);
  });

  it("refuses files it should not read", async () => {
    const refused = async (
      edit: NonNullable<SyntheticVrmaOptions["edit"]>,
      why: RegExp,
    ) => assert.rejects(load({ edit }), why);
    await refused((json) => {
      (json.buffers[0] as { uri?: string }).uri = "https://example.com/a.bin";
    }, /outside itself/);
    await refused((json) => {
      json.extensions.VRMC_vrm_animation.specVersion = "2.0";
    }, /not a VRM Animation 1\.0/);
    await refused((json) => {
      json.extensionsRequired = ["EXT_meshopt_compression"];
    }, /extension/);
    await refused((json) => {
      delete json.extensions.VRMC_vrm_animation.humanoid.humanBones.hips;
    }, /no `hips`/);
    await refused((json) => {
      (json.accessors[0] as { count: number }).count = 4;
    }, /past its buffer|do not go forward|do not match/);
    await refused((json) => {
      (json.accessors[0] as { count: number }).count = 1e9;
    }, /more than 100000 keys/);
    await refused((json) => {
      (json.nodes[3] as { children?: number[] }).children = [0];
    }, /not a tree/);
    await assert.rejects(
      loadVrmLibrary({ "walk.vrma": syntheticVrma() }, { maxMotionBytes: 100 }),
      /too large/,
    );
    await assert.rejects(
      loadVrmLibrary({ "walk.vrma": syntheticVrm() }),
      /not a VRM Animation/,
    );
  });
});
