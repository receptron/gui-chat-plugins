// `ik "foot" { pole … lock … key … fk … }`: two bones turned so that a third
// is where the script says. First the solution itself (`solveLimb`): lengths
// kept, the end where it is asked, the middle joint on the pole's side, and
// numbers where there is no solution. Then what a script makes of it, each
// read from the posed model between the keys as well as at them: a foot on
// the ground and on things that move, its turn, the limb's own lines before
// and after, limbs that wait for limbs, what cannot be reached, what is
// refused, seeks in any order, a GLB played back, the robot's walk with no
// trigonometry in it, and the keeper who climbs the stairs.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  ShapeScriptLimitError,
} from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import { describeSkeletons } from "../src/shapescript/skeleton";
import { limbOf, MAX_IK_SOLVES, solveLimb } from "../src/shapescript/ik";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";
import { samples } from "../src/core/samples";
import { TOOL_DEFINITION } from "../src/core/definition";
import { at } from "../src/shapescript/at";

const vector = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A script's model, read and then released. */
function build<T>(
  script: string,
  read: (root: THREE.Group, warnings: string[]) => T,
): T {
  const root = astToThreeJS(parseShapeScript(script));
  try {
    root.updateMatrixWorld(true);
    return read(root, sceneInfoOf(root).warnings);
  } finally {
    disposeObject3D(root);
  }
}

const refused = (script: string, why: RegExp) =>
  assert.throws(() => build(script, () => undefined), why);

const named = (root: THREE.Object3D, name: string): THREE.Object3D => {
  const found = root.getObjectByName(name);
  assert.ok(found, `no ${name}`);
  return found;
};
const placeOf = (root: THREE.Object3D, name: string): THREE.Vector3 =>
  named(root, name).getWorldPosition(vector(0, 0, 0));

/** Every matrix of the model as at `time`. */
function poseAt(root: THREE.Object3D, time: number): number[] {
  poseModel(root, time);
  const numbers: number[] = [];
  root.traverse((object) => numbers.push(...object.matrixWorld.elements));
  return numbers;
}

/** The same numbers each run: a small generator of the test's own. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
}

/** Times between two, that no key is at. */
const within = (from: number, to: number, count = 97): number[] =>
  Array.from(
    { length: count },
    (_, index) => from + ((to - from) * (index + 0.317)) / count,
  );

/** A leg of two bones a unit long each and a foot, hung from hips 1.8 up that
 *  move by `hips`, with the lines of an `ik`. */
const LEG = (
  ik: string,
  {
    hips = "position 0 1.8 0",
    own = "",
    beside = "",
    thigh = "",
    shin = "",
  } = {},
) =>
  `skeleton {
    bone "hips" {
        ${hips}
        bone "thigh" {
            ${thigh}
            bone "shin" {
                position 0 -1 0
                ${shin}
                bone "foot" {
                    position 0 -1 0
                    ${own}
                    cube { name "toe" position 0.2 0 0 size 0.4 0.1 0.2 }
                }
            }
        }
    }
    ${beside}
    ik "foot" {
        ${ik}
    }
}`.replace(
    /\{ name "toe" position 0\.2 0 0 size 0\.4 0\.1 0\.2 \}/,
    `{
                        name "toe"
                        position 0.2 0 0
                        size 0.4 0.1 0.2
                    }`,
  );

/** How far the knee is to the side `way` of the line from hip to ankle. */
function kneeBend(
  root: THREE.Object3D,
  way: THREE.Vector3,
  [upper, lower, end]: readonly [string, string, string] = [
    "thigh",
    "shin",
    "foot",
  ],
): number {
  const hip = placeOf(root, upper);
  const ankle = placeOf(root, end).sub(hip);
  const knee = placeOf(root, lower).sub(hip);
  const off = knee.addScaledVector(ankle, -knee.dot(ankle) / ankle.lengthSq());
  return off.dot(way);
}

describe("two bones and a place", () => {
  it("reach it, keep their lengths, and bend to the pole's side", () => {
    const random = sequence(5);
    const any = (size: number) =>
      vector(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(
        size,
      );
    for (let round = 0; round < 2000; round++) {
      const first = any(3);
      const second = any(3);
      const pole = any(2).normalize();
      const [a, b] = [first.length(), second.length()];
      const far = Math.abs(a - b) + (a + b - Math.abs(a - b)) * random();
      const place = any(1).setLength(far);
      const limb = limbOf(first, second, pole);
      const turns = solveLimb(limb, place);
      const middle = first.clone().applyQuaternion(turns.first);
      const end = second.clone().applyQuaternion(turns.second).add(middle);
      assert.ok(end.distanceTo(place) < 1e-7 * (a + b), `round ${round}`);
      assert.ok(Math.abs(turns.first.length() - 1) < 1e-9);
      if (turns.along) continue;
      const toward = place.clone().normalize();
      const off = middle.addScaledVector(toward, -middle.dot(toward));
      const across = pole.clone().addScaledVector(toward, -pole.dot(toward));
      assert.ok(off.length() < 1e-5 || off.angleTo(across) < 1e-4);
    }
  });

  it("are not turned at all where they rest, straight", () => {
    const down = vector(0, -1, 0);
    const limb = limbOf(down, down.clone(), vector(1, 0, 0));
    const { first, second, beyond } = solveLimb(limb, vector(0, -2, 0));
    assert.ok(first.angleTo(new THREE.Quaternion()) < 1e-7);
    assert.ok(second.angleTo(new THREE.Quaternion()) < 1e-7);
    assert.equal(beyond, 0);
  });

  it("have an answer with finite numbers where there is none", () => {
    const down = vector(0, -1, 0);
    const numbers = (turns: ReturnType<typeof solveLimb>) =>
      [turns.first, turns.second, turns.end, turns.side].flatMap((each) =>
        each.toArray(),
      );
    for (const second of [down, vector(0, -0.5, 0), vector(0, 1, 0)])
      for (const pole of [vector(1, 0, 0), vector(0, -1, 0), vector(0, 1, 0)])
        for (const place of [
          vector(0, 0, 0),
          vector(0, 1e-300, 0),
          vector(0, -1e-12, 0),
          vector(0, -2, 0),
          vector(0, -500, 0),
          vector(0, 3, 0),
          vector(1e-9, -1, 0),
        ])
          for (const before of [undefined, vector(0, 1, 0), vector(0, 0, 1)]) {
            const turns = solveLimb(limbOf(down, second, pole), place, before);
            assert.ok(numbers(turns).every(Number.isFinite));
            assert.ok(Math.abs(turns.first.length() - 1) < 1e-9);
            assert.ok(Math.abs(turns.second.length() - 1) < 1e-9);
          }
    const limb = limbOf(down, down.clone(), vector(1, 0, 0));
    assert.equal(solveLimb(limb, vector(0, -2.5, 0)).beyond, 0.5);
    // Straight at what it cannot reach.
    assert.ok(
      solveLimb(limb, vector(5, 0, 0)).end.distanceTo(vector(2, 0, 0)) < 1e-9,
    );
    const uneven = limbOf(down, vector(0, -0.25, 0), vector(1, 0, 0));
    assert.equal(solveLimb(uneven, vector(0, -0.5, 0)).beyond, -0.25);
  });

  it("keep the side they bent to where the pole says nothing", () => {
    const down = vector(0, -1, 0);
    const limb = limbOf(down, down.clone(), vector(1, 0, 0));
    const before = solveLimb(limb, vector(1, 0.2, 0));
    const along = solveLimb(limb, vector(1, 0, 0), before.side);
    assert.equal(before.along, false);
    assert.equal(along.along, true);
    assert.ok(along.side.angleTo(before.side) < 0.25);
  });
});

describe("a locked foot", () => {
  it("stays on the ground while the hips move, level, knee forward", () =>
    build(
      LEG("pole 1 0 0\nlock 0 2 position 0.1 0.2 0", {
        hips: "duration 2\nmotion position 0.5 * sin(3 * time) 1.7 + 0.2 * cos(7 * time) 0.2 * time orientation 0.05 * sin(5 * time) 0.1 * time",
      }),
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const rest = new THREE.Quaternion();
        for (const time of within(0, 2, 480)) {
          poseModel(root, time);
          const foot = named(root, "foot");
          const off = placeOf(root, "foot").distanceTo(vector(0.1, 0.2, 0));
          assert.ok(off < 3e-4, `${off} off at ${time}`);
          assert.ok(
            foot.getWorldQuaternion(new THREE.Quaternion()).angleTo(rest) <
              2e-3,
          );
          assert.ok(kneeBend(root, vector(1, 0, 0)) > 0.1);
          for (const [from, to] of [
            ["thigh", "shin"],
            ["shin", "foot"],
          ] as const)
            assert.ok(
              Math.abs(placeOf(root, from).distanceTo(placeOf(root, to)) - 1) <
                1e-9,
            );
        }
        const [ik] = sceneInfoOf(root).skeletons?.[0]?.iks ?? [];
        assert.ok(ik && ik.slip < 2.1e-4 && ik.keys > 100);
      },
    ));

  it("bends to its pole, whichever way that is, in the axes of the hips", () => {
    for (const [pole, way] of [
      ["1 0 0", vector(1, 0, 0)],
      ["-1 0 0", vector(-1, 0, 0)],
      ["0 0 1", vector(0, 0, 1)],
      ["1 0 1", vector(Math.SQRT1_2, 0, Math.SQRT1_2)],
      ["3 -5 0", vector(1, 0, 0)],
    ] as const)
      build(LEG(`pole ${pole}\nlock 0 1 position 0 0.2 0`), (root) => {
        poseModel(root, 0.5);
        const bend = kneeBend(root, way);
        assert.ok(Math.abs(bend - Math.sqrt(1 - 0.8 ** 2)) < 1e-6, pole);
      });
    // Hips turned a quarter: their +x is the world's +z, or its other way.
    build(
      LEG("pole 1 0 0\nlock 0 1 position 0 0.2 0", {
        hips: "position 0 1.8 0\norientation 0 0.5",
      }),
      (root) => {
        const ahead = vector(1, 0, 0).applyQuaternion(
          named(root, "hips").getWorldQuaternion(new THREE.Quaternion()),
        );
        assert.ok(Math.abs(ahead.x) < 1e-9);
        assert.ok(kneeBend(root, ahead) > 0.59);
      },
    );
  });

  it("goes with what it is locked on, its turn too", () => {
    const beside = `bone "wheel" {
        position 0.3 0 0
        duration 3
        motion position 0.2 * sin(time) 0.1 * time 0 orientation 0.1 * sin(2 * time) time / 10
        group {
            position 0 0.1 0
            orientation 0.05
            bone "pedal" {
                position 0.1 0 0
                key 0 orientation 0
                key 3 orientation -0.2
            }
        }
    }`;
    build(
      LEG(
        'pole 1 0 0\nlock 0 3 on "pedal" position 0.05 0.1 0.02 orientation 0.1 0.05',
        { beside },
      ),
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const there = () =>
          named(root, "pedal")
            .matrixWorld.clone()
            .invert()
            .multiply(named(root, "foot").matrixWorld);
        poseModel(root, 0);
        const first = there();
        const at0 = new THREE.Vector3().setFromMatrixPosition(first);
        assert.ok(at0.distanceTo(vector(0.05, 0.1, 0.02)) < 1e-9);
        const toe = vector(0.4, 0, 0);
        let moved = 0;
        const from = placeOf(root, "foot");
        for (const time of within(0, 3, 400)) {
          poseModel(root, time);
          const slip = toe
            .clone()
            .applyMatrix4(there())
            .distanceTo(toe.clone().applyMatrix4(first));
          assert.ok(slip < 5e-4, `${slip} at ${time}`);
          moved = Math.max(moved, placeOf(root, "foot").distanceTo(from));
        }
        assert.ok(moved > 0.2);
      },
    );
  });

  it("is held where its own lines have it, with no position said", () => {
    const own = {
      thigh: "duration 2\nmotion orientation -0.1 - 0.1 * time",
      shin: "duration 2\nmotion orientation 0.2 + 0.05 * time",
      own: "duration 2\nmotion orientation 0.03 * time",
      hips: "duration 2\nmotion position 0.2 * time 1.8 0",
    };
    const stood = build(
      LEG("pole 1 0 0\nfk 0 2\nkey 3 position 0 0 0", own),
      (root) => {
        poseModel(root, 0.5);
        return named(root, "foot").matrixWorld.clone();
      },
    );
    build(LEG("pole 1 0 0\nfk 0 0.2\nlock 0.5 1.5\nfk 1.8 2", own), (root) => {
      for (const time of within(0.5, 1.5)) {
        poseModel(root, time);
        named(root, "foot").matrixWorld.elements.forEach((value, slot) =>
          assert.ok(Math.abs(value - at(stood.elements, slot)) < 1e-3),
        );
      }
    });
  });

  it("rests turned and bent, in groups, and in a scaled skeleton", () =>
    build(
      `skeleton {
    size 2
    position 0 0 5
    bone "shoulder" {
        position 0 1 0
        orientation 0 0.2
        group {
            position 0.1 0 0
            orientation 0.1
            bone "upper" {
                orientation 0.4 0.1
                group {
                    orientation 0 0 0.2
                    bone "lower" {
                        position 0.1 -0.7 0
                        orientation -0.3
                        bone "hand" {
                            position 0 -0.5 0.1
                            orientation 0 0.3
                            cube
                        }
                    }
                }
            }
        }
    }
    ik "hand" {
        pole 0 -1 0.2
        lock 0 1 position 0.6 1.2 -0.3 orientation 0.25
    }
}`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        poseModel(root, 0.5);
        const place = vector(0.6, 1.2, -0.3).multiplyScalar(2);
        assert.ok(
          placeOf(root, "hand").distanceTo(place.add(vector(0, 0, 5))) < 1e-7,
        );
        assert.ok(
          kneeBend(root, vector(0, -1, 0), ["upper", "lower", "hand"]) > 0,
        );
      },
    ));
});

describe("between places", () => {
  it("goes from one to the next without a jump, and rises between locks", () =>
    build(
      LEG(
        "pole 1 0 0\nlift 0.3\nlock 0 0.5 position -0.3 0.1 0\nlock 1 1.5 position 0.3 0.1 0\nkey 2 position 0 0.4 0\nkey 2.5 position 0 0.2 0",
      ),
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const foot = (time: number) => {
          poseModel(root, time);
          return placeOf(root, "foot");
        };
        assert.ok(Math.abs(foot(0.75).y - 0.4) < 2e-3);
        assert.ok(Math.abs(foot(0.75).x) < 2e-3);
        assert.ok(foot(2).distanceTo(vector(0, 0.4, 0)) < 1e-6);
        let before = foot(0);
        for (let frame = 1; frame <= 1000; frame++) {
          const here = foot(frame / 400);
          assert.ok(here.distanceTo(before) < 0.02, `jumps at ${frame / 400}`);
          assert.ok(here.y > 0.0999);
          before = here;
        }
      },
    ));

  it("lands on a thing that moves where it then is", () =>
    build(
      LEG(
        'pole 1 0 0\nlock 0 0.5 position 0 0.1 0\nlock 1 2 on "cart" position 0 0.1 0',
        {
          beside:
            'bone "cart" {\nkey 0 position 1 0 0\nkey 2 position -0.4 0 0\ncube\n}',
        },
      ),
      (root) => {
        for (const time of [1, 1.5, 2]) {
          poseModel(root, time);
          const cart = placeOf(root, "cart");
          assert.ok(
            placeOf(root, "foot").distanceTo(cart.add(vector(0, 0.1, 0))) <
              3e-4,
          );
        }
      },
    ));

  it("is its own lines' while `fk`, and turns over to them evenly", () => {
    const own = {
      thigh: "duration 4\nmotion orientation -0.1 * sin(2 * time)",
      shin: "ease smooth\nkey 0 orientation 0.1\nkey 4 orientation 0.4",
      own: "key 0 orientation 0\nkey 4 orientation 0.1 0.1",
    };
    const free = LEG("", own).replace(/ik "foot" \{\s*\}/, "");
    const held = LEG(
      "pole 1 0 0\nfk 0 1\nlock 2 2.5 position 0.2 0.3 0\nfk 3 4",
      own,
    );
    build(free, (wanted) =>
      build(held, (root, warnings) => {
        assert.deepEqual(warnings, []);
        for (const time of [0, ...within(0, 1), ...within(3, 4), 4]) {
          const here = poseAt(root, time);
          poseAt(wanted, time).forEach((value, slot) =>
            assert.ok(Math.abs(value - at(here, slot)) < 2e-4, `at ${time}`),
          );
        }
        poseModel(root, 2.2);
        assert.ok(placeOf(root, "foot").distanceTo(vector(0.2, 0.3, 0)) < 1e-6);
        let before = poseAt(root, 0);
        for (let frame = 1; frame <= 1600; frame++) {
          const here = poseAt(root, frame / 400);
          here.forEach((value, slot) =>
            assert.ok(Math.abs(value - at(before, slot)) < 0.03),
          );
          before = here;
        }
      }),
    );
  });

  it("is solved after the limb it holds on to, however they are written", () => {
    const arms = (iks: string) => `skeleton {
    for side in -1 to 1 step 2 {
        bone "upper " side {
            position 0 1 side
            bone "lower " side {
                position 0 -1 0
                bone "hand " side {
                    position 0 -1 0
                    cube
                }
            }
        }
    }
    ${iks}
}`;
    const leads =
      'ik "hand 1" {\npole 1 0 0\nease linear\nkey 0 position 0.5 0 0.5\nkey 1 position 0.8 0.6 0.3\n}';
    const follows =
      'ik "hand -1" {\npole 1 0 0\nlock 0 1 on "hand 1" position 0 0.1 -0.2\n}';
    for (const iks of [`${leads}\n${follows}`, `${follows}\n${leads}`])
      build(arms(iks), (root, warnings) => {
        assert.deepEqual(warnings, []);
        assert.deepEqual(
          sceneInfoOf(root).skeletons?.[0]?.iks?.map(({ end }) => end),
          iks.startsWith(leads) ? [5, 2] : [2, 5],
        );
        for (const time of within(0, 1, 50)) {
          poseModel(root, time);
          const held = named(root, "hand 1").localToWorld(vector(0, 0.1, -0.2));
          assert.ok(placeOf(root, "hand -1").distanceTo(held) < 3e-4);
        }
      });
    refused(
      arms(
        `${leads.replace("position 0.5", 'on "hand -1" position 0.5')}\n${follows}`,
      ),
      /`ik "hand 1"` \(line 14\) waits for another `ik` that waits for it/,
    );
  });
});

describe("what a limb cannot do", () => {
  it("is held out straight to what is out of reach, and says when", () =>
    build(
      LEG("pole 1 0 0\nlock 0 2 position 0 0 0", {
        hips: "key 0 position 0 1.8 0\nkey 1 position 0 2.5 0\nkey 2 position 0 1.8 0",
      }),
      (root, warnings) => {
        assert.equal(warnings.length, 1);
        assert.match(
          at(warnings, 0),
          /^`ik "foot"` \(line 2\d\) is out of reach between 0\.\d+ s and 1\.\d+ s: at 1 s its place is 2\.5 .*2 long together.*0\.5 short/,
        );
        poseModel(root, 1);
        assert.ok(placeOf(root, "foot").distanceTo(vector(0, 0.5, 0)) < 1e-9);
        for (const time of [0, 2]) {
          poseModel(root, time);
          assert.ok(placeOf(root, "foot").length() < 1e-9);
        }
        for (const time of within(0, 2))
          assert.ok(poseAt(root, time).every(Number.isFinite));
      },
    ));

  it("folds to what is too near, and stands at its own first joint", () => {
    build(
      LEG("pole 1 0 0\nlock 0 1 position 0 1.7 0").replace(
        "position 0 -1 0\n                    \n",
        "position 0 -0.5 0\n",
      ),
      (root, warnings) => {
        assert.match(at(warnings, 0), /nearer than it can fold.*0\.4 too near/);
        assert.ok(poseAt(root, 0.5).every(Number.isFinite));
      },
    );
    build(LEG("pole 1 0 0\nlock 0 1 position 0 1.8 0"), (root, warnings) => {
      assert.deepEqual(warnings, []);
      assert.ok(poseAt(root, 0.5).every(Number.isFinite));
      assert.ok(placeOf(root, "foot").distanceTo(vector(0, 1.8, 0)) < 1e-6);
    });
  });

  it("says where its pole points along it, and stays whole", () =>
    build(
      LEG(
        "pole 1 0 0\nease linear\nkey 0 position 1 1 0\nkey 1 position 1 2.6 0",
      ),
      (root, warnings) => {
        assert.equal(warnings.length, 1);
        assert.match(at(warnings, 0), /has its limb in line with its `pole`/);
        for (const time of within(0, 1)) {
          assert.ok(poseAt(root, time).every(Number.isFinite));
          assert.ok(Math.abs(placeOf(root, "foot").x - 1) < 0.3);
        }
      },
    ));

  it("follows a body that jumps, but for the moment of the jump", () =>
    build(
      LEG("pole 1 0 0\nlock 0 2 position 0 0.2 0", {
        hips: "ease hold\nkey 0 position 0 1.8 0\nkey 1 position 0.4 1.6 0\nkey 2 position 0 1.8 0",
      }),
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        for (const time of [...within(0, 0.998), ...within(1, 1.998)]) {
          poseModel(root, time);
          assert.ok(placeOf(root, "foot").distanceTo(vector(0, 0.2, 0)) < 1e-6);
        }
      },
    ));

  it("warns where what carries the skeleton carries its ground", () => {
    const walk = LEG("pole 1 0 0\nlock 0 1 position 0 0.2 0");
    const carried = (script: string) =>
      build(
        `animate {\nkey 0 position 0\nkey 1 position 1\n${script}\n}`,
        (_root, warnings) => warnings,
      );
    const warnings = carried(walk);
    assert.equal(warnings.length, 1);
    assert.match(at(warnings, 0), /locks to the ground of its `skeleton`/);
    assert.deepEqual(
      carried(walk.replace("lock 0 1", 'lock 0 1 on "hips"')).filter((each) =>
        each.includes("ground"),
      ),
      [],
    );
  });

  it("stands at time 0 in a boolean, and is solved for it", () =>
    build(
      `union {\n${LEG("pole 1 0 0\nlock 0 1 position 0.5 0.5 0")}\n}`,
      (root, warnings) => {
        assert.equal(animationOf(root), undefined);
        assert.equal(warnings.length, 1);
        const box = new THREE.Box3().setFromObject(root);
        assert.ok(box.max.x > 0.89 && box.min.x > 0.49);
      },
    ));
});

describe("what is refused", () => {
  it("lines that say nothing, or not in order", () => {
    const lines = (ik: string, why: RegExp) => refused(LEG(ik), why);
    lines("lock 0 1 position 0 0 0", /`ik "foot"` \(line 22\) needs a `pole`/);
    lines("pole 0 0 0\nlock 0 1", /points some way/);
    lines("pole 1 0 0", /places nothing/);
    lines("pole 1 0 0\nfk 0 1", /places nothing/);
    lines("pole 1 0 0\npole 1 0 0", /line 24.*takes one `pole`/);
    lines("pole", /`pole` needs the way/);
    lines("pole 1 0 0\nlift 1 2\nlock 0 1", /`lift` needs how high/);
    lines("pole 1 0 0\nlift -1\nlock 0 1", /`lift` to be a number of 0 or/);
    lines("ease hold", /`ease smooth` or `ease linear`/);
    lines("pole 1 0 0\nlock 0", /the time it begins and the time it ends/);
    lines("pole 1 0 0\nlock 1 1", /to end after it begins, not from 1 to 1/);
    lines("pole 1 0 0\nlock -1 1", /a number of 0 or more, not -1/);
    lines("pole 1 0 0\nkey 1", /`key` needs its `position`/);
    lines("pole 1 0 0\nlock 0 1 on", /`on` needs the name of a bone/);
    lines(
      "pole 1 0 0\nlock 0 1\nlock 1 2",
      /in order of time.*line 25 begins at 1, and the `lock` on line 24 ends at 1/,
    );
    lines("pole 1 0 0\ncube", /Unexpected `cube` in an `ik`/);
    lines(
      "for i in 1 to 2 {\nlift 1\n}",
      /Unexpected `lift` in an `ik`'s loop/,
    );
    lines(
      "pole 1 0 0\nlock 0 1 position 1 2 3 4",
      /`position` of its `lock` on line 24 as one to three numbers/,
    );
    refused(
      'ik "a" {\npole 1 0 0\nlock 0 1\n}',
      /`ik "a"` \(line 1\) is of a `skeleton/,
    );
    refused("skeleton {\nik {\n}\n}", /An `ik` needs the bone's name/);
  });

  it("bones that are no limb, and places that hang from it", () => {
    const said = LEG("pole 1 0 0\nlock 0 1 position 0 0.2 0");
    const other = (from: string, to: string, why: RegExp) =>
      refused(said.replace(from, to), why);
    other('ik "foot"', 'ik "fot"', /names no bone .*"hips", "thigh", "shin"/);
    other('ik "foot"', 'ik "thigh"', /needs two bones above the one it names/);
    other(
      "lock 0 1",
      'lock 0 1 on "moon"',
      /puts its `lock` on line 24 on "moon", no bone/,
    );
    other(
      "lock 0 1",
      'lock 0 1 on "shin"',
      /has a place on a bone that "shin" carries/,
    );
    refused(
      said.replace(/\}$/, 'ik "foot" {\npole 1 0 0\nlock 0 1\n}\n}'),
      /turns "thigh", and so does `ik "foot"` \(line 22\)/,
    );
    refused(
      LEG("pole 1 0 0\nlock 0 1", {
        shin: "key 0 position 0\nkey 1 position 1",
      }),
      /turns "shin", whose own lines move its `position`/,
    );
    refused(
      said.replace("position 0 -1 0", "position 0"),
      /the joint of "shin" away from the joint of "thigh"/,
    );
  });

  it("more than a model's limbs are solved, before any is", () => {
    const from = performance.now();
    // (Hips that move: a leg that stands still is solved once, and forty of
    // them are within it — `test_ik_still.ts`.)
    const hips = "key 0 position 0 1.8 0\nkey 100 position 0.4 1.8 0";
    assert.throws(
      () =>
        build(
          `for i in 1 to 40 {\n${LEG("pole 1 0 0\nlock 0 100 position 0 0.2 0", { hips })}\n}`,
          () => undefined,
        ),
      (error: unknown) =>
        error instanceof ShapeScriptLimitError &&
        error.message.includes(`of a model's ${MAX_IK_SOLVES} are left`),
    );
    assert.ok(performance.now() - from < 10_000);
    refused(
      LEG("pole 1 0 0\nfor i in 0 to 2000 {\nkey i / 100 position 0 0.2 0\n}"),
      /more than 1024 `lock`, `key` and `fk` lines/,
    );
  });

  it("nothing of a script that has an `ik` of its own", () => {
    build(
      "define ik {\noption wide 1\ncube { size wide }\n}\nik\nik { wide 2 }",
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(root.children.length, 2);
      },
    );
    build("define ik 2\ndefine lock 3\ncube { size ik lock 1 }", (root) =>
      assert.equal(root.children.length, 1),
    );
  });
});

const sample = samples.find(({ name }) => name === "IK")?.args as {
  title: string;
  script: string;
};

describe("what reads an ik", () => {
  it("stands the same at a time however it was reached, and each build", () => {
    const random = sequence(3);
    const times = Array.from({ length: 60 }, () => random() * 11.5 - 0.3);
    const sought = build(sample.script, (root) =>
      times.map((time) => poseAt(root, time)),
    );
    build(sample.script, (root) => {
      for (const index of [...times.keys()].reverse())
        assert.deepEqual(poseAt(root, at(times, index)), at(sought, index));
    });
  });

  it("plays in a GLB as here, locked feet and all, and in a USDZ", async () => {
    const script = LEG(
      'pole 1 0 0\nlift 0.2\nlock 0 0.6 position 0 0.1 0\nlock 1 2 on "cart" position 0 0.1 0',
      {
        hips: "duration 2\nmotion position 0.3 * time 1.7 + 0.1 * sin(6 * time) 0",
        beside:
          'bone "cart" {\nkey 1 position 0.6 0 0\nkey 2 position 0.9 0.2 0\n}',
      },
    );
    const bytes = await shapeScriptToGlb(script, { animation: true });
    const { scene, animations } = await new GLTFLoader().parseAsync(
      bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes).buffer,
      "",
    );
    const mixer = new THREE.AnimationMixer(scene);
    const action = mixer.clipAction(at(animations, 0));
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    build(script, (root) => {
      for (const time of [0, ...within(0, 2, 60), 2]) {
        poseModel(root, time);
        mixer.setTime(time);
        scene.updateMatrixWorld(true);
        for (const name of ["shin", "foot"]) {
          const off = placeOf(scene, name).distanceTo(placeOf(root, name));
          assert.ok(off < 1.5e-3, `${name} is ${off} off at ${time}`);
        }
        if (time < 0.6)
          assert.ok(
            placeOf(scene, "foot").distanceTo(vector(0, 0.1, 0)) < 1e-3,
          );
      }
    });
    let written = 0;
    await shapeScriptToUsdz(script, {
      animation: true,
      onClip: (clip) => {
        written = clip?.samples ?? 0;
      },
    });
    assert.ok(written > 300);
  });

  it("is as the README and the guide say", () => {
    const readme = readFileSync(
      join(import.meta.dirname, "../README.md"),
      "utf8",
    );
    const section = readme.split("### Feet that stay put")[1] ?? "";
    const [, example = ""] = /```\n([^]*?)```/.exec(section) ?? [];
    build(example, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
      assert.ok(section.includes(`\`${said}\``), said);
    });
    const { description } = TOOL_DEFINITION.parameters.properties.script;
    const [, guide = ""] =
      /\n- ik [^]*?\n( {2}define foothold[^]*?)\n- skinned /.exec(
        description,
      ) ?? [];
    build(guide, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const { iks = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
      assert.deepEqual(
        iks.map(({ locks }) => locks.length),
        [3, 4],
      );
      for (const time of within(0, 3.5)) {
        poseModel(root, time);
        for (const side of ["left", "right"])
          assert.ok(
            kneeBend(root, vector(1, 0, 0), [
              `thigh ${side}`,
              `shin ${side}`,
              `foot ${side}`,
            ]) > 0,
          );
      }
    });
  });
});

describe("the robot's walk, with no trigonometry in its legs", () => {
  // The legs of "Brass Robot on a Small World": the same lengths, stride and
  // turning world, with a bone of the world for each footprint.
  const WALK = `define strides 8
define world 1.5
define ankle 0.13
define limb 0.56
define print {
    option called "left"
    option start 0
    for i in 0 to strides {
        bone "print " called " " i {
            orientation 2 * (i - start + 0.3) / strides
            cube {
                position 0 world 0
                size 0.1
            }
        }
    }
}
define leg {
    option called "left"
    option side 1
    option start 0
    bone "thigh " called {
        position 0 0 side * 0.17
        bone "shin " called {
            position 0 -limb 0
            bone "foot " called {
                position 0 -limb 0
                cube { size 0.1 }
            }
        }
    }
}
skeleton {
    duration strides
    bone "hips" {
        position 0 1.1 0
        leg
        leg {
            called "right"
            side -1
            start 0.5
        }
    }
    bone "world" {
        position 0 -world 0
        motion orientation -2 * time / strides
        print
        print {
            called "right"
            start 0.5
        }
    }
    ik "foot left" {
        pole 1 0 0
        lift 0.15
        for i in 0 to strides - 1 {
            lock i i + 0.6 on "print left " i position 0 world + ankle 0.17
        }
        key strides on "print left " strides position 0 world + ankle 0.17
    }
    ik "foot right" {
        pole 1 0 0
        lift 0.15
        lock 0 0.1 on "print right 0" position 0 world + ankle -0.17
        for i in 1 to strides {
            lock i - 0.5 min(i + 0.1 strides) on "print right " i position 0 world + ankle -0.17
        }
    }
}`;

  it("keeps each planted foot within 0.001 of its place on the world", () =>
    build(WALK, (root, warnings) => {
      assert.deepEqual(warnings, []);
      assert.doesNotMatch(WALK, /\b(sin|cos|tan|acos|asin|atan|sqrt)\b/);
      let slip = 0;
      for (const [side, start] of [
        ["left", 0],
        ["right", 0.5],
      ] as const)
        for (let stride = 0; stride < 7; stride++) {
          const from = stride + start;
          const toe = () =>
            named(root, "world").worldToLocal(
              named(root, `foot ${side}`).localToWorld(vector(0.2, -0.13, 0)),
            );
          poseModel(root, from);
          const landed = toe();
          for (const time of within(from, from + 0.6, 60)) {
            poseModel(root, time);
            slip = Math.max(slip, toe().distanceTo(landed));
            assert.ok(
              kneeBend(root, vector(1, 0, 0), [
                `thigh ${side}`,
                `shin ${side}`,
                `foot ${side}`,
              ]) > 0,
            );
          }
        }
      assert.ok(slip < 1e-3, `strays ${slip}`);
    }));
});

describe("the lighthouse keeper", () => {
  const ANKLE = 0.12;
  const legs = ["left", "right"].map(
    (side) => [`thigh ${side}`, `shin ${side}`, `foot ${side}`] as const,
  );

  it("is built without a warning, and ends where it began", () =>
    build(sample.script, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const { duration } = animationOf(root) ?? { duration: 0 };
      assert.ok(duration > 10 && duration < 12);
      const { iks = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
      assert.deepEqual(
        iks.map(({ locks }) => locks.length),
        [6, 7, 1],
      );
      const first = poseAt(root, 0);
      poseAt(root, duration).forEach((value, slot) =>
        assert.ok(Math.abs(value - at(first, slot)) < 1e-6),
      );
    }));

  it("stands still on every tread, and on the lift as it goes", () =>
    build(sample.script, (root) => {
      const { bones, iks = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
      const inverse = root.matrixWorld.clone().invert();
      const treads = new Set<number>();
      for (const { end, locks } of iks.slice(0, 2))
        for (const { from, to, on } of locks) {
          /** The toe and the heel, on the ground or on what it stands on. */
          const sole = () =>
            [0.2, -0.1].map((along) =>
              at(bones, end)
                .object.localToWorld(vector(along, -ANKLE, 0))
                .applyMatrix4(
                  on === undefined
                    ? inverse
                    : at(bones, on).object.matrixWorld.clone().invert(),
                ),
            );
          poseModel(root, from);
          const landed = sole();
          const [toe, heel] = landed as [THREE.Vector3, THREE.Vector3];
          // Level, and on top of a tread or of the footboard.
          assert.ok(Math.abs(toe.y - heel.y) < 1e-6);
          const tread = toe.y / 0.21;
          assert.ok(Math.abs(tread - Math.round(tread)) < 1e-5);
          if (on === undefined) treads.add(Math.round(tread));
          else assert.equal(at(bones, on).name, "lift");
          for (const time of within(from, to, 200)) {
            poseModel(root, time);
            sole().forEach((here, index) => {
              const off = here.distanceTo(at(landed, index));
              assert.ok(off < 1e-3, `slides ${off} at ${time}`);
            });
          }
        }
      assert.deepEqual(
        [...treads].sort((a, b) => a - b),
        [1, 2, 3, 4, 5, 6, 7, 8, 9],
      );
    }));

  it("bends its knees forward, always, and its elbow back", () =>
    build(sample.script, (root) => {
      const hips = named(root, "hips");
      for (let frame = 0; frame <= 1085; frame++) {
        poseModel(root, frame / 100);
        const ahead = vector(1, 0, 0).transformDirection(hips.matrixWorld);
        for (const leg of legs) {
          const bend = kneeBend(root, ahead, leg);
          assert.ok(bend > 0.02, `${leg[1]} ${bend} at ${frame / 100}`);
        }
      }
      poseModel(root, 8);
      const chest = vector(-1, 0, 0).transformDirection(
        named(root, "chest").matrixWorld,
      );
      assert.ok(
        kneeBend(root, chest, [
          "upper arm right",
          "forearm right",
          "hand right",
        ]) > 0,
      );
    }));

  it("lifts its boots over the treads, and one at a time", () =>
    build(sample.script, (root) => {
      const { bones, iks = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
      const { object } = at(sceneInfoOf(root).skeletons ?? [], 0);
      for (let frame = 0; frame <= 1085; frame++) {
        const time = frame / 100;
        poseModel(root, time);
        const down = iks
          .slice(0, 2)
          .filter(({ locks }) =>
            locks.some(({ from, to }) => time >= from && time <= to),
          ).length;
        assert.ok(down >= 1, `no foot is down at ${time}`);
        for (const { end } of iks.slice(0, 2))
          for (const along of [-0.09, 0, 0.1, 0.21])
            for (const aside of [-0.09, 0.09]) {
              const sole = object.worldToLocal(
                at(bones, end).object.localToWorld(
                  vector(along, -ANKLE, aside),
                ),
              );
              for (let n = 1; n <= 9; n++) {
                // In the tread's own axes, where it is a wedge.
                const here = sole
                  .clone()
                  .applyAxisAngle(vector(0, 1, 0), -n * 0.3);
                if (here.z > 0 && Math.abs(here.x) < here.z * 0.107)
                  assert.ok(
                    here.y > n * 0.21 - 2e-3 || here.y < n * 0.21 - 0.07,
                    `a boot is in tread ${n} at ${time}`,
                  );
              }
            }
      }
    }));
});
