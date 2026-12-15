// `sway "hair 1" { … }`: a line of bones swung by the skeleton's motion and by
// gravity, worked out once as the model is built and kept as turns. Each is
// read from the posed model: a strand hangs under gravity and lags behind
// what carries it, keeps its lengths and its limit, stays out of its balls
// and capsules, loops without a seam, is the same pose at a time in any order
// of seeks and in any build, bends a skin, hangs from a bone an `ik` turns
// and from a dancing rig's head, plays in a GLB and a USDZ; then its limits,
// what is refused, the README, the guide and the sample.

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
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";
import { samples } from "../src/core/samples";
import { TOOL_DEFINITION } from "../src/core/definition";
import { MAX_SWAY_COLLIDERS, MAX_SWAY_KEYS } from "../src/shapescript/sway";
import { at } from "../src/shapescript/at";

const vector = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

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
  named(root, name).getWorldPosition(vector());

/** Every matrix of the model as at `time`. */
function poseAt(root: THREE.Object3D, time: number): number[] {
  poseModel(root, time);
  const numbers: number[] = [];
  root.traverse((object) => numbers.push(...object.matrixWorld.elements));
  return numbers;
}

/** Times between two, that no key is at. */
const within = (from: number, to: number, count = 97): number[] =>
  Array.from(
    { length: count },
    (_, index) =>
      from + ((to - from) * (index + 0.5 + Math.SQRT1_2 / 7)) / count,
  ).filter((time) => time < to);

const JOINTS = ["s1", "s2", "s3", "s4"];

/** A hand that goes left and right, and a strand of four bones below it,
 *  each 0.2 long. */
const STRAND = (
  lines = "",
  {
    move = "motion position 0.6 * sin(pi * time) 0 0",
    around = "",
    toward = "0 -0.2 0",
  } = {},
) => `
skeleton {
    ${move ? "duration 2" : ""}
    bone "hand" {
        position 0 2 0
        ${move}
        sphere { size 0.2 }
        bone "s1" {
            position ${toward}
            bone "s2" {
                position ${toward}
                bone "s3" {
                    position ${toward}
                    bone "s4" {
                        position ${toward}
                        sphere { size 0.05 }
                    }
                }
            }
        }
    }
    ${around}
    sway "s1" {
${lines}
    }
}`;

describe("a strand", () => {
  it("hangs under gravity, and droops as far as its stiffness lets it", () => {
    const tipOf = (stiffness: number): THREE.Vector3 =>
      build(
        STRAND(`stiffness ${stiffness}\ndamping 6`, {
          move: "",
          toward: "0.2 0 0",
        }),
        (root, warnings) => {
          assert.deepEqual(warnings, []);
          // A skeleton that does not move: one pose, as it comes to hang.
          assert.equal(animationOf(root)?.duration, 0);
          return placeOf(root, "s4");
        },
      );
    const limp = tipOf(1);
    const firm = tipOf(400);
    const rigid = tipOf(10000);
    assert.ok(limp.y < 1.55, `${limp.y}`);
    assert.ok(firm.y < 2 && firm.y > limp.y);
    assert.ok(rigid.y > 1.99 && rigid.x > 0.59, `${rigid.toArray()}`);
  });

  it("swings with a slow shake and against a quick one, as a pendulum does", () => {
    // Slower than it swings by itself: further out than the hand, the same way.
    build(STRAND(), (root, warnings) => {
      assert.deepEqual(warnings, []);
      poseModel(root, 0.5);
      assert.ok(placeOf(root, "s4").x > placeOf(root, "hand").x + 0.1);
      poseModel(root, 1.5);
      assert.ok(placeOf(root, "s4").x < placeOf(root, "hand").x - 0.1);
    });
    // Quicker: the tip is left behind, on the other side.
    build(
      STRAND("", { move: "motion position 0.1 * sin(4 * pi * time) 0 0" }),
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        poseModel(root, 0.125);
        assert.ok(placeOf(root, "s4").x < placeOf(root, "hand").x - 0.05);
        poseModel(root, 0.375);
        assert.ok(placeOf(root, "s4").x > placeOf(root, "hand").x + 0.05);
      },
    );
  });

  it("keeps its lengths, and its turns within its limit", () => {
    const limit = 0.2;
    build(
      STRAND(`limit ${limit}\nstiffness 5\ndamping 1`, {
        move: "motion position 1.5 * sin(pi * time) 0 0",
      }),
      (root) => {
        const { sways = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
        let most = 0;
        for (const time of within(0, 2, 200)) {
          poseModel(root, time);
          const joints = ["hand", ...JOINTS].map((name) => placeOf(root, name));
          for (let j = 1; j < 4; j++)
            assert.ok(
              Math.abs(at(joints, j + 1).distanceTo(at(joints, j)) - 0.2) <
                1e-9,
            );
          for (const name of JOINTS.slice(0, 3)) {
            const { quaternion } = named(root, name);
            most = Math.max(most, 2 * Math.acos(Math.min(1, quaternion.w)));
          }
        }
        // (Between two keys a turn is the even way from one to the next.)
        assert.ok(most <= limit * Math.PI + 1e-6, `${most}`);
        assert.ok(most > limit * Math.PI * 0.95, `${most}`);
        assert.ok(at(sways, 0).swing <= limit * Math.PI + 1e-9);
      },
    );
  });

  it("stays out of the balls and capsules it collides with", () => {
    const BALL = "0.25 -0.45 0";
    const script = STRAND(
      `stiffness 2\ndamping 2\ncollide "hand" radius 0.15 position ${BALL}\ncollide "post" radius 0.05 to 0 1 0`,
      {
        around: 'bone "post" { position -0.3 1.1 -0.1 }',
      },
    );
    build(script, (root, warnings) => {
      assert.deepEqual(warnings, []);
      let nearest = Infinity;
      for (const time of [0, ...within(0, 2, 300)]) {
        poseModel(root, time);
        const ball = named(root, "hand").localToWorld(
          vector(...(BALL.split(" ").map(Number) as [number, number, number])),
        );
        for (const name of JOINTS.slice(1))
          nearest = Math.min(nearest, placeOf(root, name).distanceTo(ball));
      }
      // Keys are kept out; between two the strand goes a little way in.
      assert.ok(nearest > 0.14, `${nearest}`);
    });
    // Without the ball, it hangs through where the ball would be.
    build(STRAND("stiffness 2\ndamping 2"), (root) => {
      let nearest = Infinity;
      for (const time of within(0, 2, 300)) {
        poseModel(root, time);
        const ball = named(root, "hand").localToWorld(vector(0.25, -0.45, 0));
        for (const name of JOINTS.slice(1))
          nearest = Math.min(nearest, placeOf(root, name).distanceTo(ball));
      }
      assert.ok(nearest < 0.1, `${nearest}`);
    });
  });

  it("loops with no seam, warmed up until it comes back where it began", () =>
    build(STRAND("stiffness 20\ndamping 1"), (root) => {
      const { sways = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
      const sway = at(sways, 0);
      assert.ok(sway.settled);
      assert.ok(sway.warmup >= 2, `${sway.warmup}`);
      assert.ok(sway.seam < 1e-3, `${sway.seam}`);
      const first = poseAt(root, 0);
      poseAt(root, 2).forEach((value, slot) =>
        assert.ok(Math.abs(value - at(first, slot)) < 1e-9),
      );
      // And no jump at the loop: the last step is as small as any.
      const step = (from: number, to: number): number => {
        poseModel(root, from);
        const before = placeOf(root, "s4");
        poseModel(root, to);
        return placeOf(root, "s4").distanceTo(before);
      };
      const seam = step(2 - 1 / 60, 2) + step(0, 1 / 60);
      const middle = step(1 - 1 / 60, 1) + step(1, 1 + 1 / 60);
      assert.ok(seam < middle * 1.5 + 1e-4, `${seam} ${middle}`);
    }));

  it("loops with no jump even when it never settles, and says so", () =>
    build(STRAND("stiffness 20\ndamping 0"), (root, warnings) => {
      const { sways = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
      const sway = at(sways, 0);
      assert.equal(sway.settled, false);
      assert.ok(sway.seam > 1e-3, `${sway.seam}`);
      assert.equal(warnings.length, 1);
      assert.match(
        at(warnings, 0),
        /`sway "s1"` \(line \d+\) still swings differently from one loop of the motion to the next after 30 warm-up loops: its tip was [\d.]+ from where it began/,
      );
      const first = poseAt(root, 0);
      poseAt(root, 2).forEach((value, slot) =>
        assert.ok(Math.abs(value - at(first, slot)) < 1e-9),
      );
      // No key's step is much more than the steps about it: what was left
      // is spread over the loop, not put in its last step.
      const tip = (time: number): THREE.Vector3 => {
        poseModel(root, time);
        return placeOf(root, "s4");
      };
      const places = Array.from({ length: 121 }, (_, key) => tip(key / 60));
      const bend = (key: number): number =>
        at(places, key + 1)
          .clone()
          .add(at(places, key - 1))
          .addScaledVector(at(places, key), -2)
          .length();
      const last = bend(119);
      const before = Math.max(
        ...Array.from({ length: 20 }, (_, n) => bend(99 + n)),
      );
      assert.ok(last < before * 3, `${last} ${before}`);
    }));

  it("is the same pose at a time in any order of seeks, and in any build", () => {
    const script = STRAND('collide "hand" radius 0.1 position 0 -0.4 0.05');
    const keys = (root: THREE.Group): number[] =>
      (animationOf(root)?.tracks ?? []).flatMap((track) => [
        ...(track.turn?.times ?? []),
        ...(track.turn?.values ?? []),
      ]);
    const once = build(script, keys);
    build(script, (root) => {
      assert.deepEqual(keys(root), once);
      const times = within(0, 2, 60);
      const inOrder = times.map((time) => poseAt(root, time));
      // A fixed shuffle of them, and back.
      const shuffled = times
        .map((time, index) => ({ time, index, key: (index * 37) % 61 }))
        .sort((a, b) => a.key - b.key);
      for (const { time, index } of shuffled)
        assert.deepEqual(poseAt(root, time), inOrder[index]);
    });
  });

  it("is said in the skeleton's sentence", () =>
    build(STRAND('collide "hand" radius 0.1'), (root) => {
      const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
      assert.match(
        said,
        /Sway: "s1" to "s4" \(3 turned, 1 collider\), up to \d+° from rest, settled in \d warm-up loops?\./,
      );
      const { sways = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
      assert.deepEqual(at(sways, 0).bones, [1, 2, 3, 4]);
      assert.equal(at(sways, 0).keys, 61);
    }));
});

describe("with the rest of a skeleton", () => {
  it("bends a skin, which follows its bones", () => {
    const script = STRAND("stiffness 10", {
      around: `skinned {
    bones "s1" "s2" "s3" "s4"
    tube {
        point 0 1.8 0 radius 0.04
        point 0 1.6 0 radius 0.04
        point 0 1.4 0 radius 0.04
        point 0 1.2 0 radius 0.04
    }
}`,
    });
    build(script, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const { skins = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
      const mesh = at(at(skins, 0).meshes, 0);
      assert.ok(mesh instanceof THREE.SkinnedMesh);
      for (const time of [0.3, 1.2]) {
        poseModel(root, time);
        root.updateMatrixWorld(true);
        // The vertex nearest the strand's third joint at rest is near it now.
        const rest = mesh.geometry.getAttribute("position");
        let best = 0;
        let bestDistance = Infinity;
        for (let v = 0; v < rest.count; v++) {
          const distance = vector(
            rest.getX(v),
            rest.getY(v),
            rest.getZ(v),
          ).distanceTo(vector(0, 1.4, 0));
          if (distance < bestDistance) [best, bestDistance] = [v, distance];
        }
        const bent = mesh
          .getVertexPosition(best, vector())
          .applyMatrix4(mesh.matrixWorld);
        const joint = placeOf(root, "s3");
        assert.ok(bent.distanceTo(joint) < 0.06, `${bent.distanceTo(joint)}`);
        assert.ok(
          joint.distanceTo(vector(placeOf(root, "hand").x, 1.4, 0)) > 0.01,
        );
      }
    });
  });

  it("hangs from a bone an ik turns", () => {
    const script = `
skeleton {
    bone "shoulder" {
        position 0 2 0
        bone "arm" {
            position 0.5 0 0
            bone "hand" {
                position 0.5 0 0
                bone "r1" {
                    position 0 -0.15 0
                    bone "r2" {
                        position 0 -0.15 0
                        bone "r3" { position 0 -0.15 0 }
                    }
                }
            }
        }
    }
    ik "hand" {
        pole 0 1 0
        key 0 position 0.8 2 0
        key 1 position 0.4 1.5 0
        key 2 position 0.8 2 0
    }
    sway "r1" { collide "arm" radius 0.05 to "hand" }
}`;
    build(script, (root, warnings) => {
      assert.deepEqual(warnings, []);
      for (const time of within(0, 2, 20)) {
        poseModel(root, time);
        const hand = placeOf(root, "hand");
        assert.ok(Math.abs(placeOf(root, "r1").distanceTo(hand) - 0.15) < 1e-9);
      }
      poseModel(root, 1);
      assert.ok(placeOf(root, "hand").distanceTo(vector(0.4, 1.5, 0)) < 1e-6);
    });
  });

  it("hangs from a dancing rig's head, by bones in an attach", () => {
    const script = `
rig humanoid {
    dance {
        tempo 120
        step bars 1
        spin bars 1 left turns 2
    }
    attach "head" {
        bone "tail 1" {
            position -0.1 0.25 0
            bone "tail 2" {
                position -0.08 -0.05 0
                bone "tail 3" { position 0 -0.1 0 }
            }
        }
    }
    sway "tail 1" { collide "head" radius 0.1 position 0 0.17 0 }
}`;
    build(script, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const [skeleton] = sceneInfoOf(root).skeletons ?? [];
      assert.ok(skeleton);
      const { bones, skins = [], sways = [] } = skeleton;
      const index = bones.findIndex(({ name }) => name === "tail 1");
      assert.equal(at(bones, at(bones, index).parent ?? -1).name, "head");
      // The rig's own body follows the rig's bones alone.
      assert.ok(at(skins, 0).bones.every((bone) => bone < index));
      assert.equal(at(sways, 0).bones.length, 3);
      // Spinning, the tail is flung out from the head.
      const out = (time: number): number => {
        poseModel(root, time);
        const head = named(root, "head");
        const tip = head.worldToLocal(placeOf(root, "tail 3"));
        return Math.hypot(tip.x, tip.z);
      };
      assert.ok(out(3) > out(0.25) + 0.02, `${out(3)} ${out(0.25)}`);
    });
  });

  it("plays in a GLB as here, and in a USDZ", async () => {
    const script = STRAND("stiffness 15");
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
      let moved = 0;
      for (const time of [0, ...within(0, 2, 40), 2]) {
        poseModel(root, time);
        mixer.setTime(time);
        scene.updateMatrixWorld(true);
        const off = placeOf(scene, "s4").distanceTo(placeOf(root, "s4"));
        assert.ok(off < 2e-3, `${off} at ${time}`);
        moved = Math.max(
          moved,
          placeOf(root, "s4").x - placeOf(root, "hand").x,
        );
      }
      assert.ok(moved > 0.05);
    });
    let written = 0;
    await shapeScriptToUsdz(script, {
      animation: true,
      onClip: (clip) => {
        written = clip?.samples ?? 0;
      },
    });
    assert.ok(written > 60);
  });

  it("leaves a model without one as it was", () =>
    build(STRAND().replace(/sway "s1" \{\s*\}/, ""), (root) => {
      assert.equal(sceneInfoOf(root).skeletons?.[0]?.sways, undefined);
      poseModel(root, 0.5);
      assert.ok(
        placeOf(root, "s4").distanceTo(
          placeOf(root, "hand").add(vector(0, -0.8, 0)),
        ) < 1e-9,
      );
    }));
});

describe("what a sway may not be", () => {
  it("is refused with its line", () => {
    const cases: [string, RegExp][] = [
      ['sway "s1" { }', /`sway "s1"` \(line 1\) is of a `skeleton/],
      [
        STRAND().replace('sway "s1"', 'sway "nope"'),
        /names no bone of its `skeleton`, which has "hand", "s1"/,
      ],
      [STRAND().replace('sway "s1"', 'sway "s4"'), /needs a bone below "s4"/],
      [
        STRAND().replace(
          'bone "s4" {',
          'bone "s5" { position 0.1 0 0 }\nbone "s4" {',
        ),
        /"s3" holds "s5" and "s4" — a `sway` is one line of bones/,
      ],
      [
        STRAND().replace('bone "s2" {', 'bone "s2" {\nkey 1 orientation 0.1'),
        /swings "s2", which its own `key` or `motion` lines/,
      ],
      [
        STRAND().replace('sway "s1" {', 'sway "s3" { }\nsway "s1" {'),
        /swings "s3", and so does `sway "s3"`/,
      ],
      [
        STRAND('collide "s2" radius 0.1'),
        /collides with "s2", which it swings itself/,
      ],
      [
        STRAND('collide "hand" radius 0'),
        /`radius` of its `collide` on line \d+ above 0/,
      ],
      [
        STRAND("mass 0"),
        /needs its `mass` \(line \d+\) from 0.01 to 100, not 0/,
      ],
      [
        STRAND("limit 1"),
        /needs its `limit` \(line \d+\) from 0.01 to 0.95, not 1/,
      ],
      [STRAND("stiffness 1\nstiffness 2"), /`sway` takes one `stiffness`/],
      [
        STRAND("gravity 1 2"),
        /`gravity` is one number, how much downward, or three/,
      ],
      [
        STRAND('collide "hand" position 0 1 0'),
        /A `collide` needs its `radius`/,
      ],
      [STRAND("pole 1 0 0"), /Unexpected `pole` in a `sway`/],
      [
        STRAND('collide "hand" radius 0.1 to "nowhere"'),
        /to "nowhere", which is no bone/,
      ],
      [
        `skeleton {
    attach "late" { bone "early" { } }
    bone "late" { }
}`,
        /`bone "early"` \(line 2\) is inside an `attach` of a bone not yet written/,
      ],
    ];
    for (const [script, why] of cases) refused(script, why);
  });

  it("is held to its limits", () => {
    const many = Array.from(
      { length: MAX_SWAY_COLLIDERS + 1 },
      (_, n) => `collide "hand" radius 0.01 position ${n} 0 0`,
    ).join("\n");
    assert.throws(
      () => build(STRAND(many), () => undefined),
      (error) =>
        error instanceof ShapeScriptLimitError &&
        /more than 32 `collide` lines/.test(error.message),
    );
    // A long line in a long motion, with many colliders: more work than is
    // done for a model.
    const strand = `define strand {
    option n 1
    bone "b" n {
        position 0 -0.01 0
        if n < 120 {
            strand { n n + 1 }
        }
    }
}
skeleton {
    duration 30
    bone "root" {
        motion position sin(time) 2 0
        strand
    }
    sway "b1" {
        for i in 1 to 32 {
            collide "root" radius 0.01 position i 0 0
        }
    }
}`;
    assert.throws(
      () => build(strand, () => undefined),
      (error) =>
        error instanceof ShapeScriptLimitError &&
        /the sways of its `skeleton` take \d+ steps over the model's motion of 30 s/.test(
          error.message,
        ),
    );
    // A long motion's keys stay within what a track holds.
    build(
      STRAND("", { move: "motion position sin(time) 0 0" }).replace(
        "duration 2",
        "duration 40",
      ),
      (root) => {
        const { sways = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
        assert.equal(at(sways, 0).keys, MAX_SWAY_KEYS);
      },
    );
  });

  it("keeps the names of a script's own", () =>
    build(
      `define sway(t) { t * 2 }
define collide 3
cube { size sway(collide) }`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const box = new THREE.Box3().setFromObject(root);
        assert.ok(Math.abs(box.max.x - 3) < 1e-9);
      },
    ));
});

describe("as it is written about", () => {
  it("is as the README and the guide say", () => {
    const readme = readFileSync(
      join(import.meta.dirname, "../README.md"),
      "utf8",
    );
    const section = readme.split("### Hair and skirts that swing")[1] ?? "";
    const [, example = ""] = /```\n([^]*?)```/.exec(section) ?? [];
    build(example, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
      assert.ok(section.includes(`\`${said}\``), said);
    });
    const { description } = TOOL_DEFINITION.parameters.properties.script;
    const [, guide = ""] =
      /\n- sway [^]*?\n( {2}rig humanoid \{[^]*?\n {2}\})\n/.exec(
        description,
      ) ?? [];
    build(guide, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const { sways = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
      assert.ok(sways.length >= 2);
      assert.ok(sways.every(({ settled }) => settled));
    });
  });

  it("is danced in the sample, to its music, without a warning", () => {
    const sample = samples.find(({ name }) => name === "Sway")?.args as {
      script: string;
    };
    build(sample.script, (root, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(animationOf(root)?.duration, 16);
      const { sways = [] } = at(sceneInfoOf(root).skeletons ?? [], 0);
      assert.equal(sways.length, 13);
      assert.ok(sways.every(({ settled }) => settled));
      // Spinning, the skirt's hem flares out; standing, it hangs.
      const hem = (time: number): number => {
        poseModel(root, time);
        const hips = named(root, "hips");
        let most = 0;
        for (let i = 1; i <= 12; i++) {
          const place = hips.worldToLocal(placeOf(root, `skirt ${i} hem`));
          most = Math.max(most, Math.hypot(place.x, place.z));
        }
        return most;
      };
      assert.ok(hem(7.25) > hem(1) + 0.05, `${hem(7.25)} ${hem(1)}`);
      // The ponytail swings out from the head in a spin.
      const tail = (time: number): number => {
        poseModel(root, time);
        const head = named(root, "head");
        const tip = head.worldToLocal(placeOf(root, "pony tip"));
        return Math.hypot(tip.x, tip.z);
      };
      assert.ok(tail(6.75) > tail(0) + 0.05, `${tail(6.75)} ${tail(0)}`);
    });
  });

  it("is written whole into an animated GLB and USDZ", async () => {
    const { script } = samples.find(({ name }) => name === "Sway")?.args as {
      script: string;
    };
    let samplesWritten = 0;
    const glb = await shapeScriptToGlb(script, {
      animation: true,
      onClip: (clip) => {
        samplesWritten = clip?.samples ?? 0;
      },
    });
    assert.ok(samplesWritten > 0 && glb.byteLength > 0);
    let usdz = 0;
    await shapeScriptToUsdz(script, {
      animation: true,
      onClip: (clip) => {
        usdz = clip?.samples ?? 0;
      },
    });
    assert.equal(usdz, samplesWritten);
  });
});
