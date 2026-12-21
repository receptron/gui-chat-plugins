// `animate { duration d; motion position … }`: a block moved by formulas of
// `time`. The converter reads each at even steps into the keys a `key` line
// makes, so the first thing here is that such a block IS a block of keys, to
// the bit, and everything that reads a pose reads it as one. Then what
// `time` is and where, that a formula is a function of its time alone, the
// limits known before one is read (steps, a model's reads) and the accuracy
// said afterwards, what is refused, what a script from before keeps, and the
// steam engine sample: its joints hold, and it is the 404 keys it replaces.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  ShapeScriptLimitError,
} from "../src/shapescript/toThreeJS";
import {
  animationOf,
  MAX_POSE_FORMULA_READS,
  MAX_POSE_KEYS,
  POSE_FORMULA_ACCURACY,
  POSE_FORMULA_RATE,
  poseFormulaSteps,
  poseModel,
  samplePoseClip,
  type PoseTrack,
} from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToGlb } from "../src/export/glb";
import { samples } from "../src/core/samples";
import { TOOL_DEFINITION } from "../src/core/definition";
import { at } from "../src/shapescript/at";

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

/** An `animate` of one cube with these lines. */
const block = (...lines: string[]): string =>
  `animate {\n${lines.join("\n")}\ncube\n}`;

const tracksOf = (root: THREE.Object3D): readonly PoseTrack[] =>
  animationOf(root)?.tracks ?? [];

/** Every matrix of the model as at `time`. */
function poseAt(root: THREE.Object3D, time: number): number[][] {
  poseModel(root, time);
  const matrices: number[][] = [];
  root.traverse((object) => matrices.push([...object.matrixWorld.elements]));
  return matrices;
}

/** The same numbers each run: a small generator of the test's own. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
}

describe("a motion is read into keys", () => {
  it("at 60 steps a second, each the formula at its time", () =>
    build(
      block("duration 2", "motion position cos(time) time * time 0"),
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(animationOf(root)?.duration, 2);
        const [track] = tracksOf(root);
        assert.equal(track?.ease, "linear");
        assert.equal(track?.orientation, undefined);
        assert.equal(track?.size, undefined);
        const { times, values } = track?.position ?? { times: [], values: [] };
        assert.equal(times.length, 2 * POSE_FORMULA_RATE + 1);
        times.forEach((time, step) => {
          assert.equal(time, step === 120 ? 2 : (2 * step) / 120);
          assert.deepEqual(values.slice(step * 3, step * 3 + 3), [
            Math.cos(time),
            time * time,
            0,
          ]);
        });
      },
    ));

  it("is the block the same keys make, to the bit", () => {
    const steps = 37;
    const formula = (time: string): string =>
      `position sin(3 * ${time}) 0 ${time} / 2 orientation ${time} / 5 0.1 size 1 + ${time}`;
    const keys = Array.from({ length: steps + 1 }, (_, step) => {
      const time = String(step === steps ? 3 : (3 * step) / steps);
      return `key ${time} ${formula(time)}`;
    });
    const written = build(block(...keys), (root) =>
      [0, 0.4, 1.7, 2.99, 3].map((time) => poseAt(root, time)),
    );
    const read = build(
      block("duration 3", `steps ${steps}`, `motion ${formula("time")}`),
      (root) => [0, 0.4, 1.7, 2.99, 3].map((time) => poseAt(root, time)),
    );
    assert.deepEqual(read, written);
  });

  it("takes its channels on one line or on lines of their own", () => {
    const one = build(
      block("duration 1", "motion position time 0 0 size 1 + time"),
      (root) => poseAt(root, 0.3),
    );
    const two = build(
      block("duration 1", "motion size 1 + time", "motion position time"),
      (root) => poseAt(root, 0.3),
    );
    assert.deepEqual(two, one);
  });

  it("reads `steps` parts, and no more keys than a block holds", () => {
    const keys = (...lines: string[]): number | undefined =>
      build(
        block(...lines, "motion size 1 + time"),
        (root) => at(tracksOf(root), 0).size?.times.length,
      );
    assert.equal(keys("duration 4", "steps 8"), 9);
    assert.equal(keys("duration 0.001"), 2);
    assert.equal(keys("duration 600"), MAX_POSE_KEYS);
    assert.equal(poseFormulaSteps(600), MAX_POSE_KEYS - 1);
    assert.equal(keys("duration 600", `steps ${MAX_POSE_KEYS - 1}`), 1024);
  });

  it("holds its end after its duration, beside a longer block", () =>
    build(
      `${block("duration 1", "motion position time")}\n${block("key 0 size 1", "key 5 size 2")}`,
      (root) => {
        assert.equal(animationOf(root)?.duration, 5);
        poseModel(root, 3);
        assert.equal(at(tracksOf(root), 0).target.position.x, 1);
      },
    ));

  it("is carried by the block around it, and stands in its frame", () =>
    build(
      `translate 0 5 0\nanimate {\nduration 2\nmotion orientation time / 4\ntranslate 1 0 0\n${block("duration 2", "motion position 0 time 0")}\n}`,
      (root) => {
        poseModel(root, 2);
        // A quarter turn (clockwise) takes the inner block's (1, 2) to (2, -1).
        const inner = at(tracksOf(root), 0).target;
        const place = inner.getWorldPosition(new THREE.Vector3()).toArray();
        [2, 4, 0].forEach((each, axis) =>
          assert.ok(Math.abs(at(place, axis) - each) < 1e-12, `${place}`),
        );
      },
    ));
});

describe("`time` in a motion", () => {
  it("is the block's on its line, and the script's own elsewhere", () =>
    build(
      `define time 3\n${block("duration time", "motion position time * 2", "position 0 0 0", "size time").replace("position 0 0 0\n", "")}\ncube { size time }`,
      (root) => {
        assert.equal(animationOf(root)?.duration, 3);
        poseModel(root, 1);
        const { target } = at(tracksOf(root), 0);
        assert.equal(target.position.x, 2);
        assert.deepEqual(target.scale.toArray(), [3, 3, 3]);
      },
    ));

  it("reaches the script's values and functions", () =>
    build(
      `define reach 2\ndefine swing(t) { reach * sin(pi * t) }\n${block("duration 1", "motion position swing(time) reach 0")}`,
      (root) => {
        poseModel(root, 0.5);
        assert.deepEqual(
          at(tracksOf(root), 0).target.position.toArray(),
          [2, 2, 0],
        );
      },
    ));

  it("is not a value outside the line", () =>
    refused(
      block("duration 2", "motion position time", "sphere { size time }"),
      /time/,
    ));
});

describe("a formula is a function of its time alone", () => {
  it("draws nothing from the script's random numbers", () => {
    const after = (script: string) =>
      build(`seed 5\n${script}\ncube { position rnd rnd rnd }`, (root) => {
        const meshes: THREE.Object3D[] = [];
        root.traverse((each) => {
          if ((each as THREE.Mesh).isMesh) meshes.push(each);
        });
        return at(meshes, meshes.length - 1).position.toArray();
      });
    assert.deepEqual(
      after(block("duration 2", "motion position rnd time rnd")),
      after("cube"),
    );
  });

  it("reads its own `rnd` the same at every time", () =>
    build(block("duration 1", "steps 4", "motion position rnd"), (root) => {
      const values = at(tracksOf(root), 0).position?.values ?? [];
      assert.ok(at(values, 0) > 0 && at(values, 0) < 1);
      for (let step = 1; step <= 4; step++)
        assert.equal(at(values, step * 3), at(values, 0));
    }));

  it("builds the same keys each time", () => {
    const keys = () =>
      build(
        block("duration 2", "motion position sin(7 * time) cos(time)"),
        (root) => [...(at(tracksOf(root), 0).position?.values ?? [])],
      );
    assert.deepEqual(keys(), keys());
  });
});

describe("the work and the accuracy of a motion", () => {
  /** A quarter of a circle of radius 1, in `steps` parts. */
  const arc = (steps: number): string =>
    block(
      "duration 1",
      `steps ${steps}`,
      "motion position cos(pi * time / 2) sin(pi * time / 2) 0",
    );

  it("says how far the even move is from the formula, past the limit", () => {
    build(arc(2), (_, warnings) => {
      assert.equal(warnings.length, 1);
      // Halfway along a chord of an eighth of a turn: 1 − cos(π / 8), which
      // is 0.0761 of radius 1; each of x and y is off by less.
      const off = Math.cos(Math.PI / 8) * (1 - Math.cos(Math.PI / 8));
      assert.ok(off > POSE_FORMULA_ACCURACY);
      assert.match(
        at(warnings, 0),
        new RegExp(
          `^\`animate\` \\(line 1\\) goes evenly between the 3 times its \`motion\` of \`position\` was read at, and halfway between two of them that is ${String(Number(off.toPrecision(6)))} from its formula, which takes it 1 in all — more \`steps\` \\(2 now, 1023 at most\\) bring it nearer`,
        ),
      );
    });
  });

  it("says nothing within it, and nothing of a formula that is even", () => {
    build(arc(16), (_, warnings) => assert.deepEqual(warnings, []));
    build(
      block("duration 9", "steps 1", "motion position 3 * time orientation 2"),
      (_, warnings) => assert.deepEqual(warnings, []),
    );
  });

  it("ignores roundoff in a constant motion sampled at 160 steps", () => {
    for (const scale of [1, 1000]) {
      build(
        block(
          "duration 10",
          "steps 160",
          `motion position ${scale} * (sin(time) * sin(time) + cos(time) * cos(time))`,
        ),
        (_, warnings) => assert.deepEqual(warnings, []),
      );
    }
  });

  it("still reports a tiny jump alongside a large constant coordinate", () => {
    build(
      block(
        "duration 2",
        "steps 160",
        "motion position 1000000000 (0.00000001 * floor(time)) 0",
      ),
      (_, warnings) => assert.match(at(warnings, 0), /a jump/),
    );
  });

  it("says a jump is drawn as a move over one step", () =>
    build(block("duration 2", "motion position floor(time)"), (_, warnings) =>
      assert.match(at(warnings, 0), /that is 0\.5 from its formula/),
    ));

  it("refuses more steps than a block holds keys, before reading", () => {
    refused(
      block("duration 1", "steps 1024", "motion position 1 / 0"),
      /needs `steps` to be a whole number from 1 to 1023, the even parts of its `duration` its formulas are read in, not 1024/,
    );
    refused(block("duration 1", "steps 2.5", "motion size 2"), /not 2\.5/);
    refused(block("duration 1", "steps 0", "motion size 2"), /not 0/);
  });

  it("counts a model's reads, and refuses past the most before reading", () => {
    const full = block(
      "duration 1",
      "steps 1023",
      "motion position time orientation time size 1 + time",
    );
    const each = 3 * (2 * 1023 + 1);
    const fit = Math.floor(MAX_POSE_FORMULA_READS / each);
    build(Array(fit).fill(full).join("\n"), (root) =>
      assert.equal(tracksOf(root).length, fit),
    );
    const left = MAX_POSE_FORMULA_READS - fit * each;
    assert.throws(
      () =>
        build(
          `${Array(fit).fill(full).join("\n")}\n${block("duration 1", "steps 1023", "motion position 1 / 0 orientation 1 / 0 size 1 / 0")}`,
          () => undefined,
        ),
      (error: Error) =>
        error instanceof ShapeScriptLimitError &&
        error.message ===
          `\`animate\` (line ${fit * 6 + 1}) is more than is read: its \`motion\` formulas at 1023 steps are read ${each} times, and ${left} of a model's ${MAX_POSE_FORMULA_READS} are left — lower \`steps\``,
    );
  });
});

describe("what a motion refuses", () => {
  it("a block with no duration, or a duration that is not one", () => {
    refused(
      block("motion position time"),
      /^Error: `animate` \(line 1\) has `motion` lines and no `duration` — say how many seconds its formulas run \(`duration 4`\)$/,
    );
    for (const duration of ["0", "-2", "1 / 0", "1e39"])
      refused(
        block(`duration ${duration}`, "motion position time"),
        /needs its `duration` to be a number of seconds above 0, not/,
      );
    refused(
      block("duration pow(10, -322)", "steps 1023", "motion position time"),
      /too short to read in 1023 steps/,
    );
  });

  it("keys or an ease beside it, and a line of the same thing", () => {
    refused(
      block("duration 2", "key 0 size 1", "motion position time"),
      /has `motion` lines and `key` lines — one or the other moves a block/,
    );
    refused(
      block("duration 2", "ease smooth", "motion position time"),
      /has an `ease` and `motion` lines/,
    );
    refused(
      block("duration 2", "position 1 0 0", "motion position time"),
      /has a `position` line and a `motion` of `position` — the `motion` says where it is/,
    );
    build(
      block("duration 2", "position 1 0 0", "motion size 1 + time"),
      (root) => assert.equal(at(tracksOf(root), 0).target.position.x, 1),
    );
  });

  it("a duration or steps with no motion", () => {
    refused(
      block("duration 2", "key 0 size 1"),
      /has a `duration` and no `motion` line for it/,
    );
    refused(
      block("steps 20", "key 0 size 1"),
      /has a `steps` and no `motion` line for it/,
    );
  });

  it("a number that is not one, with its line and its time", () => {
    refused(
      block("duration 2", "steps 4", "motion position 1 / (time - 1)"),
      /needs the `position` of its `motion` on line 4 at time = 1 as one to three numbers/,
    );
    refused(
      block("duration 2", "steps 4", "motion size 1 - time"),
      /needs the `size` of its `motion` on line 4 at time = 1 above 0, not 0 0 0/,
    );
    refused(
      block("duration 2", "motion position 1 2 3 4"),
      /as one to three numbers/,
    );
    refused(
      block("duration 2", "motion position pow(10, 39 * time)"),
      /within what a model's numbers hold/,
    );
  });

  it("a line written twice, or with nothing on it", () => {
    refused(
      block("duration 2", "motion position time", "motion position 1"),
      /`animate` takes one `motion` of `position`/,
    );
    refused(
      block("duration 2", "motion position time position 1"),
      /A `motion` takes one `position`/,
    );
    refused(
      block("duration 2", "motion time"),
      /An `animate`'s `motion` needs what the block is at `time`/,
    );
    refused(
      block("duration 2", "motion position"),
      /A `motion`'s `position` needs its numbers/,
    );
    refused(
      block("duration 2", "duration 3", "motion size 2"),
      /`animate` takes one `duration`/,
    );
  });
});

describe("a script from before motion lines", () => {
  it("keeps a block, a function and a shape of the names", () =>
    build(
      `define motion {\ncube\n}\ndefine steps(n) { n * 2 }\ndefine duration sphere\nanimate {\nkey 0 size steps(1)\nkey steps(1) size 1\nmotion\nmotion { }\nduration\n}`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(animationOf(root)?.duration, 2);
        let meshes = 0;
        root.traverse((each) => {
          if ((each as THREE.Mesh).isMesh) meshes += 1;
        });
        assert.equal(meshes, 3);
      },
    ));

  it("keeps a function of the name called without brackets", () =>
    build(
      "define motion(n) {\ncube { size n }\n}\nanimate {\nkey 0 size 1\nkey 1 size 2\nmotion 2\n}",
      (root) => {
        assert.equal(animationOf(root)?.duration, 1);
        const box = new THREE.Box3().setFromObject(root);
        assert.deepEqual(box.getSize(new THREE.Vector3()).toArray(), [2, 2, 2]);
      },
    ));

  it("names a number `duration`, and gives it to the line", () =>
    build(
      `define duration 3\ndefine steps 6\n${block("duration duration", "steps steps", "motion position time")}`,
      (root) => {
        assert.equal(animationOf(root)?.duration, 3);
        assert.equal(at(tracksOf(root), 0).position?.times.length, 7);
      },
    ));

  it("has no motion in a tree of keys", () => {
    const [node] = parseShapeScript(block("key 0 size 1", "key 1 size 2"));
    assert.equal((node as { motion?: unknown }).motion, undefined);
    assert.equal((node as { duration?: unknown }).duration, undefined);
  });
});

describe("the steam engine sample", () => {
  const script = (
    samples.find((sample) => sample.name === "Motion Formulas")?.args as {
      script: string;
    }
  ).script;
  const THROW = 0.56;
  const ROD = 2.35;
  /** The crank's angle at a time: a turn every 2 seconds. */
  const angle = (time: number): number => Math.PI * time;
  /** Where the rod's far end is along the bed, by the closed form. */
  const slide = (time: number): number =>
    THROW * Math.cos(angle(time)) +
    Math.sqrt(ROD ** 2 - (THROW * Math.sin(angle(time))) ** 2);

  /** The joints of the engine as it stands: the crank's pin and the rod's
   *  near end on it, the rod's far end and the crosshead it drives. */
  function joints(
    root: THREE.Object3D,
  ): Record<"pin" | "nearEnd" | "farEnd" | "crosshead", THREE.Vector3> {
    const [crank, rod, piston] = tracksOf(root).map((track) => track.target);
    assert.ok(crank && rod && piston);
    return {
      pin: crank.localToWorld(new THREE.Vector3(THROW, 0, 0)),
      nearEnd: rod.getWorldPosition(new THREE.Vector3()),
      farEnd: rod.localToWorld(new THREE.Vector3(ROD, 0, 0)),
      crosshead: piston.getWorldPosition(new THREE.Vector3()),
    };
  }

  it("is four blocks of formulas, two turns in four seconds", () =>
    build(script, (root, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(animationOf(root)?.duration, 4);
      assert.deepEqual(
        tracksOf(root).map((track) => [
          track.position?.times.length,
          track.orientation?.times.length,
          track.size?.times.length,
        ]),
        [
          [undefined, 241, undefined],
          [241, 241, undefined],
          [241, undefined, undefined],
          [undefined, 241, undefined],
        ],
      );
      assert.equal(script.match(/^\s*key /gm), null);
      assert.equal(script.match(/^\s*motion /gm)?.length, 4);
      // The piston's stroke is twice the crank's radius, and it is back
      // where it began after each turn.
      const along = (time: number): number => {
        poseModel(root, time);
        return joints(root).crosshead.x;
      };
      assert.ok(Math.abs(along(0) - (ROD + THROW)) < 1e-12);
      assert.ok(Math.abs(along(1) - (ROD - THROW)) < 1e-12);
      assert.ok(Math.abs(along(0) - along(1) - 2 * THROW) < 1e-12);
      assert.ok(Math.abs(along(2) - along(0)) < 1e-12);
      const start = poseAt(root, 0);
      poseAt(root, 4).forEach((matrix, index) =>
        matrix.forEach((each, slot) =>
          assert.ok(Math.abs(each - at(at(start, index), slot)) < 1e-12),
        ),
      );
    }));

  it("keeps its joints together at any time", () =>
    build(script, (root) => {
      const random = sequence(11);
      const worst = { pin: 0, rod: 0, form: 0, line: 0 };
      for (let seek = 0; seek < 2000; seek++) {
        const time = random() * 4;
        poseModel(root, time);
        const { pin, nearEnd, farEnd, crosshead } = joints(root);
        worst.pin = Math.max(worst.pin, pin.distanceTo(nearEnd));
        worst.rod = Math.max(worst.rod, farEnd.distanceTo(crosshead));
        worst.form = Math.max(worst.form, Math.abs(crosshead.x - slide(time)));
        worst.line = Math.max(
          worst.line,
          Math.abs(crosshead.y),
          Math.abs(crosshead.z),
        );
      }
      // Between two steps the crank's pin goes round its arc and the rod's
      // near end along the chord: 0.56 × (1 − cos 1.5°), 0.00019, at most.
      // The rod, 2.35 long, ends nearer still to the crosshead.
      assert.ok(worst.pin < 2e-4, `the pin is ${worst.pin} off`);
      assert.ok(worst.pin > 1.5e-4, `the pin is only ${worst.pin} off`);
      assert.ok(worst.rod < 1e-4, `the rod's end is ${worst.rod} off`);
      // And the crosshead is within 0.00025 of where the closed form has
      // it, of a stroke of 1.12.
      assert.ok(worst.form < 2.5e-4, `the crosshead is ${worst.form} off`);
      assert.equal(worst.line, 0);
      // And at a step's own time, as near as the numbers are.
      for (const time of [0, 0.25, 1.5, 3.95, 4]) {
        poseModel(root, time);
        const { pin, nearEnd, farEnd, crosshead } = joints(root);
        assert.ok(pin.distanceTo(nearEnd) < 1e-12);
        assert.ok(farEnd.distanceTo(crosshead) < 1e-12);
      }
    }));

  /** The parts of this name, and the box each fills as the model stands. */
  function parts(
    root: THREE.Object3D,
    name: string,
  ): { mesh: THREE.Mesh; box: THREE.Box3 }[] {
    const found: { mesh: THREE.Mesh; box: THREE.Box3 }[] = [];
    root.updateMatrixWorld(true);
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object.name !== name) return;
      found.push({ mesh: object, box: new THREE.Box3().setFromObject(object) });
    });
    return found;
  }

  /** The two ends of a part that is long in its own y, upper first as it
   *  was written. */
  function ends(mesh: THREE.Mesh): [THREE.Vector3, THREE.Vector3] {
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    assert.ok(box);
    return [
      mesh.localToWorld(new THREE.Vector3(0, box.max.y, 0)),
      mesh.localToWorld(new THREE.Vector3(0, box.min.y, 0)),
    ];
  }

  it("hangs each governor ball from the spindle by its arm", () =>
    build(script, (root) => {
      // Found in Chrome: each arm was rolled by +side × its lean, and a
      // positive roll is clockwise, so it leaned away from its ball, which
      // hung in the air beside it.
      for (const time of [0, 0.3, 1.25, 2.6]) {
        poseModel(root, time);
        const [spindle] = parts(root, "spindle");
        const arms = parts(root, "governor arm");
        const balls = parts(root, "governor ball");
        assert.ok(spindle);
        assert.equal(arms.length, 2);
        assert.equal(balls.length, 2);
        const axis = spindle.box.getCenter(new THREE.Vector3());
        const outOf = (point: THREE.Vector3): number =>
          Math.hypot(point.x - axis.x, point.z - axis.z);
        arms.forEach(({ mesh }, index) => {
          const [top, foot] = ends(mesh);
          const ball = at(balls, index).box;
          const centre = ball.getCenter(new THREE.Vector3());
          // Its top is in the spindle, on its axis and below its tip.
          assert.ok(outOf(top) < 1e-9, `an arm's top is ${outOf(top)} out`);
          assert.ok(top.y < spindle.box.max.y && top.y > spindle.box.min.y);
          // Its foot is at the centre of its ball, lower and further out.
          const off = foot.distanceTo(centre);
          assert.ok(off < 1e-9, `an arm's foot is ${off} from its ball`);
          assert.ok(foot.y < top.y - 0.3);
          assert.ok(
            Math.abs(outOf(foot) - 0.5 * Math.sin(0.2 * Math.PI)) < 1e-9,
          );
          // And the ball is clear of the cylinder under it.
          const [cylinder] = parts(root, "cylinder");
          assert.ok(cylinder && ball.min.y > cylinder.box.max.y + 0.2);
        });
        // One each side of the spindle.
        const [one, other] = balls.map(({ box }) =>
          box.getCenter(new THREE.Vector3()).sub(axis),
        );
        assert.ok(one && other && one.x * other.x + one.z * other.z < -0.08);
      }
    }));

  it("keeps its sliding parts in touch and its swinging ones clear", () =>
    build(script, (root) => {
      const worst = { piston: Infinity, rod: Infinity };
      for (let step = 0; step <= 400; step++) {
        poseModel(root, (4 * step) / 400);
        const [cylinder] = parts(root, "cylinder");
        const [piston] = parts(root, "piston");
        const [crosshead] = parts(root, "crosshead");
        const [rod] = parts(root, "connecting rod");
        const guides = parts(root, "guide");
        assert.ok(cylinder && piston && crosshead && rod);
        assert.equal(guides.length, 2);
        // The piston stays between the cylinder's ends and inside its bore.
        worst.piston = Math.min(
          worst.piston,
          piston.box.min.x - cylinder.box.min.x,
          cylinder.box.max.x - piston.box.max.x,
        );
        assert.ok(piston.box.max.y < cylinder.box.max.y);
        // The crosshead rides both guides, face to face, within their length.
        const inner = Math.min(
          ...guides.map(({ box }) =>
            Math.min(Math.abs(box.min.y), Math.abs(box.max.y)),
          ),
        );
        // (a part's corners are 32-bit numbers: the faces agree that far)
        assert.ok(
          Math.abs(crosshead.box.max.y - inner) < 1e-6,
          `the crosshead reaches ${crosshead.box.max.y}, the guides ${inner}`,
        );
        assert.ok(Math.abs(crosshead.box.min.y + inner) < 1e-6);
        for (const { box } of guides) {
          assert.ok(crosshead.box.min.x >= box.min.x);
          assert.ok(crosshead.box.max.x <= box.max.x);
        }
        // And the rod swings between the guides without touching them.
        rod.mesh.geometry.computeBoundingBox();
        const own = rod.mesh.geometry.boundingBox;
        assert.ok(own);
        const from = at(guides, 0).box.min.x;
        for (let along = 0; along <= 200; along++) {
          for (const edge of [own.min.y, own.max.y]) {
            const point = rod.mesh.localToWorld(
              new THREE.Vector3(
                own.min.x + ((own.max.x - own.min.x) * along) / 200,
                edge,
                0,
              ),
            );
            if (point.x < from) continue;
            worst.rod = Math.min(worst.rod, inner - Math.abs(point.y));
          }
        }
      }
      assert.ok(worst.piston > 0.1, `the piston comes within ${worst.piston}`);
      assert.ok(worst.rod > 0.02, `the rod comes within ${worst.rod}`);
    }));

  it("stands the same at a time however it was reached", () => {
    const random = sequence(3);
    const times = Array.from({ length: 200 }, () => random() * 4.4 - 0.2);
    const sought = build(script, (root) =>
      times.map((time) => poseAt(root, time)),
    );
    times.forEach((time, index) => {
      if (index % 20 !== 0) return;
      build(script, (root) =>
        assert.deepEqual(poseAt(root, time), at(sought, index)),
      );
    });
    build(script, (root) => {
      for (let frame = 0; frame <= 240; frame++) poseModel(root, frame / 60);
      [...times.keys()]
        .reverse()
        .forEach((index) =>
          assert.deepEqual(poseAt(root, at(times, index)), at(sought, index)),
        );
    });
  });

  it("is what 404 keys said, written at 25 a second", () => {
    const steps = 100;
    const keys = (line: (time: number) => string): string =>
      Array.from({ length: steps + 1 }, (_, step) => {
        const time = (4 * step) / steps;
        return `    key ${time} ${line(time)}`;
      }).join("\n");
    const lean = (time: number): number =>
      Math.asin((-THROW * Math.sin(angle(time))) / ROD) / Math.PI;
    const by: Record<string, (time: number) => string> = {
      "motion orientation 2 * time / period": (time) => `orientation ${time}`,
      "motion position pinX(time) pinY(time) 0 orientation asin(pinY(time) / rod) / pi":
        (time) =>
          `position ${THROW * Math.cos(angle(time))} ${-THROW * Math.sin(angle(time))} 0 orientation ${lean(time)}`,
      "motion position slide(time) 0 0": (time) =>
        `position ${slide(time)} 0 0`,
      "motion orientation 0 4 * time / period": (time) =>
        `orientation 0 ${2 * time}`,
    };
    let keyed = script;
    for (const [formula, line] of Object.entries(by)) {
      const written = `    duration run\n    ${formula}\n`;
      assert.ok(keyed.includes(written), `no ${formula}`);
      keyed = keyed.replace(written, `${keys(line)}\n`);
    }
    assert.equal(keyed.match(/^\s*key /gm)?.length, 404);
    assert.equal(keyed.match(/^\s*(motion|duration) /gm), null);

    const random = sequence(29);
    const times = Array.from({ length: 300 }, () => random() * 4);
    const formulas = build(script, (root) =>
      times.map((time) => {
        poseModel(root, time);
        return Object.values(joints(root)).flatMap((each) => each.toArray());
      }),
    );
    build(keyed, (root, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(tracksOf(root).length, 4);
      let apart = 0;
      let gap = 0;
      times.forEach((time, index) => {
        poseModel(root, time);
        const now = joints(root);
        gap = Math.max(gap, now.farEnd.distanceTo(now.crosshead));
        Object.values(now)
          .flatMap((each) => each.toArray())
          .forEach((each, slot) => {
            apart = Math.max(
              apart,
              Math.abs(each - at(at(formulas, index), slot)),
            );
          });
      });
      // The same motion: the two differ by what 25 keys a second leave
      // between them, which is also how far the keyed rod leaves its pin.
      assert.ok(apart < 2e-3, `the keyed engine is ${apart} from the formulas`);
      assert.ok(gap > 1e-4 && gap < 2e-3, `the keyed rod's end is ${gap} off`);
    });
  });

  it("plays in a file as any block of keys does", async () => {
    build(script, (root) => {
      const before = poseAt(root, 1.3);
      const clip = samplePoseClip(root);
      assert.equal(clip?.duration, 4);
      assert.equal(clip?.tracks.length, 4);
      const root2 = root;
      root2.updateMatrixWorld(true);
      const after: number[][] = [];
      root2.traverse((each) => after.push([...each.matrixWorld.elements]));
      assert.deepEqual(after, before);
    });
    let samplesWritten = 0;
    const glb = await shapeScriptToGlb(script, {
      animation: true,
      onClip: (clip) => {
        samplesWritten = clip?.samples ?? 0;
      },
    });
    assert.ok(samplesWritten >= 4 * 241, `${samplesWritten} samples`);
    const json = JSON.parse(
      new TextDecoder().decode(
        new Uint8Array(glb).subarray(
          20,
          20 + new DataView(new Uint8Array(glb).buffer).getUint32(12, true),
        ),
      ),
    ) as { animations?: { channels: unknown[] }[] };
    assert.equal(json.animations?.length, 1);
    assert.equal(json.animations?.[0]?.channels.length, 5);
  });

  it("is described to the model that writes scripts", () => {
    const described = TOOL_DEFINITION.parameters.properties.script.description;
    assert.match(described, /duration D \(seconds, required\)/);
    assert.match(described, /motion position 2 \* cos\(pi \* time \/ 2\)/);
  });
});
