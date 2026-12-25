// A limb that stands still is solved once (IK-STILL.md). What must hold: a
// time that asks exactly what the time before it asked is not solved again
// and is not counted; the keys made are the ones made without that, at the
// same times, and hold the foot as well; a limb that moves is solved at every
// time as before; no more is ever solved than is left, with a step halved or
// not, and what would not fit is refused before anything is solved; and a
// build tells the count that was solved (`usage.ikSolves`).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { poseModel, type PoseTrack } from "../src/shapescript/pose";
import {
  MAX_IK_SOLVES,
  solveIk,
  type IkBone,
  type IkResult,
  type IkTask,
} from "../src/shapescript/ik";
import { disposeObject3D } from "../src/shapescript/dispose";

const vector = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const moved = (x: number, y: number, z: number) =>
  new THREE.Matrix4().makeTranslation(x, y, z);

/** Where the foot is locked, for all of these. */
const PLACE = vector(0.1, 0.2, 0);

/** Hips 1.8 up, and under them a thigh and a shin a unit long each, and a
 *  foot. `hips` is `time x y z` a key: none for hips that keep their rest. */
function leg(hips: number[][] = [], turn?: THREE.Quaternion): IkBone[] {
  const still = !turn && hips.length === 0;
  const track: PoseTrack = {
    target: new THREE.Object3D(),
    ease: "linear",
    rest: {
      position: vector(0, 1.8, 0),
      quaternion: new THREE.Quaternion(),
      scale: vector(1, 1, 1),
    },
    ...(hips.length > 0
      ? {
          position: {
            times: hips.map(([time]) => time as number),
            values: hips.flatMap(([, ...place]) => place),
          },
        }
      : {}),
    // The same turn at every key: between two of them a player turns from
    // the one to the other, and rounds.
    ...(turn
      ? {
          turn: {
            times: [0, 2.5, 5, 7.5, 10],
            values: Array.from({ length: 5 }, () => turn.toArray()).flat(),
          },
        }
      : {}),
  };
  const none = new THREE.Matrix4();
  return [
    { lead: none, rest: moved(0, 1.8, 0), ...(still ? {} : { track }) },
    { parent: 0, lead: none, rest: none },
    { parent: 1, lead: none, rest: moved(0, -1, 0) },
    { parent: 2, lead: none, rest: moved(0, -1, 0) },
  ];
}

const locked = (until: number): IkTask => ({
  upper: 1,
  lower: 2,
  end: 3,
  pole: vector(1, 0, 0),
  lift: 0,
  ease: "smooth",
  spans: [{ kind: "lock", from: 0, to: until, position: PLACE.clone() }],
});

class TooMany extends Error {
  constructor(readonly needed: number) {
    super(`${needed}`);
  }
}

/** Solve, with how many times the build's clock was looked at. */
function solved(
  bones: IkBone[],
  task: IkTask,
  left = MAX_IK_SOLVES,
): IkResult & { looks: number } {
  let looks = 0;
  const result = solveIk(
    bones,
    task,
    left,
    (needed) => new TooMany(needed),
    () => {
      looks += 1;
    },
  );
  return { ...result, looks };
}

/** What `solveIk` refuses with, of so many left. */
function refusedOf(bones: IkBone[], task: IkTask, left: number): TooMany {
  let looks = 0;
  try {
    solveIk(
      bones,
      task,
      left,
      (needed) => new TooMany(needed),
      () => {
        looks += 1;
      },
    );
  } catch (error) {
    assert.ok(error instanceof TooMany, String(error));
    return error;
  }
  return assert.fail(`solved with ${left} left, after ${looks} looks`);
}

/** How far the foot is from its place at each key, the hips at `hipsAt`. */
function slips(
  { times, upper, lower }: IkResult,
  hipsAt: (time: number) => THREE.Vector3,
  turn = new THREE.Quaternion(),
): number[] {
  return times.map((time, index) => {
    const thigh = turn
      .clone()
      .multiply(new THREE.Quaternion().fromArray(upper, index * 4));
    const shin = thigh
      .clone()
      .multiply(new THREE.Quaternion().fromArray(lower, index * 4));
    return hipsAt(time)
      .add(vector(0, -1, 0).applyQuaternion(thigh))
      .add(vector(0, -1, 0).applyQuaternion(shin))
      .distanceTo(PLACE);
  });
}

const key = (values: number[], index: number): number[] =>
  values.slice(index * 4, index * 4 + 4);

describe("a limb that stands still", () => {
  it("is solved once, and has the keys it had", () => {
    const stood = solved(leg(), locked(10));
    assert.equal(stood.solves, 1);
    // Every time, and the middle of every step while the lock holds.
    assert.equal(stood.reused, 2 * (stood.times.length - 1));
    assert.equal(stood.times.length, 601);
    assert.equal(stood.times[stood.times.length - 1], 10);
    for (const part of [stood.upper, stood.lower, stood.end]) {
      assert.equal(part.length, stood.times.length * 4);
      for (let index = 1; index < stood.times.length; index++)
        assert.deepEqual(key(part, index), key(part, 0));
    }
    assert.ok(stood.slip < 1e-12, `${stood.slip}`);
    for (const off of slips(stood, () => vector(0, 1.8, 0)))
      assert.ok(off < 1e-12, `${off}`);
    // The build's clock is looked at as often as before: at every time.
    assert.equal(stood.looks, stood.solves + stood.reused);
  });

  it("is solved at every time where it moves, as before", () => {
    const walked = solved(
      leg([
        [0, 0, 1.8, 0],
        [10, 0.5, 1.8, 0],
      ]),
      locked(10),
    );
    assert.equal(walked.reused, 0);
    assert.ok(walked.solves >= 2 * walked.times.length - 1);
    assert.ok(walked.times.length >= 601);
    assert.equal(walked.looks, walked.solves);
    const hips = (time: number) => vector(0.05 * time, 1.8, 0);
    for (const off of slips(walked, hips)) assert.ok(off < 1e-9, `${off}`);
  });

  it("is solved once while it stands, and at every time once it walks", () => {
    const stood = solved(leg(), locked(10));
    const walked = solved(
      leg([
        [0, 0, 1.8, 0],
        [10, 0.5, 1.8, 0],
      ]),
      locked(10),
    );
    // Two keys with the same numbers, and then away.
    const both = solved(
      leg([
        [0, 0, 1.8, 0],
        [5, 0, 1.8, 0],
        [10, 0.5, 1.8, 0],
      ]),
      locked(10),
    );
    assert.ok(both.solves > stood.solves);
    assert.ok(both.solves <= walked.solves * 0.6, `${both.solves}`);
    assert.ok(both.reused >= 600, `${both.reused}`);
    assert.equal(both.looks, both.solves + both.reused);
    const hips = (time: number) =>
      vector(time <= 5 ? 0 : 0.1 * (time - 5), 1.8, 0);
    for (const off of slips(both, hips)) assert.ok(off < 1e-9, `${off}`);
    // While it stands its keys are the first one, number for number.
    both.times.forEach((time, index) => {
      if (time <= 5)
        assert.deepEqual(key(both.upper, index), key(both.upper, 0));
    });
  });

  it("is still between equal keys of a turn, which a player rounds", () => {
    // (A turn with no 0 in it, of length 1 only as near as numbers are.)
    const turn = new THREE.Quaternion(0.3, -0.2, 0.1, 0.9).normalize();
    const turned = solved(leg([], turn), locked(10));
    assert.equal(turned.solves, 1);
    assert.equal(turned.reused, 2 * (turned.times.length - 1));
    for (const off of slips(turned, () => vector(0, 1.8, 0), turn))
      assert.ok(off < 1e-9, `${off}`);
  });

  it("is solved again where the numbers differ by anything at all", () => {
    const nudged = solved(
      leg([
        [0, 0, 1.8, 0],
        [5, 0, 1.8, 0],
        [10, 0, 1.8 + 2 ** -50, 0],
      ]),
      locked(10),
    );
    // (No tolerance: a hair's move over the second half is a move.)
    assert.ok(nudged.solves > 1, `${nudged.solves}`);
    assert.ok(nudged.reused >= 600, `${nudged.reused}`);
  });
});

describe("what is left of a model's solutions", () => {
  const walking = () =>
    leg([
      [0, 0, 1.8, 0],
      [10, 0.5, 1.8, 0],
    ]);

  it("is all a standing limb needs: one, and with none it is refused", () => {
    assert.equal(solved(leg(), locked(10), 1).solves, 1);
    assert.equal(refusedOf(leg(), locked(10), 0).needed, 1);
  });

  it("is never passed by a limb that moves, and it says what it needs", () => {
    const free = solved(walking(), locked(10));
    const { needed } = refusedOf(walking(), locked(10), 10);
    assert.ok(needed > 10 && needed <= free.solves, `${needed}`);
    assert.equal(refusedOf(walking(), locked(10), needed - 1).needed, needed);
    const tight = solved(walking(), locked(10), needed);
    assert.ok(tight.solves <= needed, `${tight.solves}`);
    assert.equal(tight.times.length >= 601, true);
  });

  it("is never passed where steps are halved", () => {
    // Hips that swing far between few keys: steps that stray, and are halved.
    const swung = () =>
      leg([
        [0, -0.6, 1.5, 0],
        [0.5, 0.6, 1.2, 0.3],
        [1, -0.6, 1.5, 0],
      ]);
    const free = solved(swung(), locked(1));
    const { needed } = refusedOf(swung(), locked(1), 3);
    assert.ok(free.solves >= needed);
    for (const left of [needed, needed + 1, needed + 5, needed + 40]) {
      const within = solved(swung(), locked(1), left);
      assert.ok(within.solves <= left, `${within.solves} of ${left}`);
      assert.ok(within.times.length <= free.times.length);
    }
  });

  it("is not the most one `ik` is looked at: that is refused as it was", () => {
    // More times than a model's solutions, every one of them the same.
    const count = MAX_IK_SOLVES / 2 + 8;
    const many = leg(
      Array.from({ length: count }, (_, index) => [index / 1000, 0, 1.8, 0]),
    );
    const { needed } = refusedOf(many, locked(count / 1000), MAX_IK_SOLVES);
    assert.ok(needed > MAX_IK_SOLVES, `${needed}`);
  });
});

/** A script's leg: `hips` in the place of the hips' own `position`. */
const LEG = (hips = "position 0 1.8 0", seconds = 100) => `skeleton {
    bone "hips" {
        ${hips}
        bone "thigh" {
            bone "shin" {
                position 0 -1 0
                bone "foot" {
                    position 0 -1 0
                    cube {
                        name "toe"
                        position 0.2 0 0
                        size 0.4 0.1 0.2
                    }
                }
            }
        }
    }
    ik "foot" {
        pole 1 0 0
        lock 0 ${seconds} position 0 0.2 0
    }
}`;

function build<T>(script: string, read: (root: THREE.Group) => T): T {
  const root = astToThreeJS(parseShapeScript(script));
  try {
    root.updateMatrixWorld(true);
    return read(root);
  } finally {
    disposeObject3D(root);
  }
}

const usedBy = (script: string): number =>
  build(script, (root) => sceneInfoOf(root).usage?.ikSolves.used ?? -1);

describe("a build with figures that stand", () => {
  const WALK = "key 0 position 0 1.8 0\nkey 100 position 0.4 1.8 0";

  it("tells how many times it solved: one a leg that stands", () => {
    build(LEG(), (root) => {
      const info = sceneInfoOf(root);
      assert.deepEqual(info.warnings, []);
      assert.deepEqual(info.usage?.ikSolves, {
        used: 1,
        limit: MAX_IK_SOLVES,
      });
      // The keys it had, over all of its time.
      const [ik] = info.skeletons?.[0]?.iks ?? [];
      assert.ok(ik && ik.keys > 1000 && ik.slip < 1e-12);
      const foot = root.getObjectByName("foot");
      assert.ok(foot);
      for (const time of [0, 0.013, 31.7, 99.99, 100]) {
        poseModel(root, time);
        const at = foot.getWorldPosition(vector(0, 0, 0));
        assert.ok(at.distanceTo(vector(0, 0.2, 0)) < 1e-9);
      }
    });
  });

  it("solves a leg that walks at every time, and half of one that waits", () => {
    const walked = usedBy(LEG(WALK));
    assert.ok(walked >= 2047, `${walked}`);
    const waited = usedBy(
      LEG(
        "key 0 position 0 1.8 0\nkey 50 position 0 1.8 0\nkey 100 position 0.4 1.8 0",
      ),
    );
    assert.ok(waited > walked * 0.25 && waited < walked * 0.75, `${waited}`);
  });

  it("has room for forty that stand a long while, and not for nine that walk", () => {
    assert.equal(usedBy(`for i in 1 to 40 {\n${LEG()}\n}`), 40);
    assert.throws(
      () => usedBy(`for i in 1 to 9 {\n${LEG(WALK)}\n}`),
      /of a model's 16384 are left/,
    );
    assert.ok(usedBy(`for i in 1 to 2 {\n${LEG(WALK)}\n}`) >= 2 * 2047);
  });

  it("solves a `rig` that only stands not at all, and a `hold` as it bobs", () => {
    // (No clip and no dance: no foot is held, and nothing is solved.)
    assert.equal(usedBy("rig anime {\n}"), 0);
    // A `hold` gives at the knees on every beat: its hips move at every key,
    // and it is solved at every one.
    const held = usedBy("rig anime {\ndance {\nhold bars 2\n}\n}");
    assert.ok(held > 100 && held <= MAX_IK_SOLVES, `${held}`);
  });
});
