// `rig humanoid { … }`: a skeleton ready made, with a body and a clip. What
// must hold: every kind stands at its height at any proportions; a clip's
// planted feet stay where they were put down, in every cycle, on a line or
// round a circle, whatever the proportions and the kind; `repeat`, `speed`,
// `duration` and `stride` do what they say; what the script adds is carried by
// the bones it names; a pose is of its time alone; a file that plays has the
// motion; what is wrong is said with its line; and a script from before that
// says `rig` itself means what it meant.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { TOOL_DEFINITION } from "../src/core/definition";
import { samples } from "../src/core/samples";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import {
  bakeClip,
  MAX_CLIP_REPEATS,
  MAX_CLIP_SECONDS,
  RIG_CLIPS,
  RIG_HEIGHTS,
  RIG_KINDS,
  rigLayout,
  rigLegRests,
  type RigClipAsked,
  type RigProportions,
} from "../src/shapescript/rig";
import {
  describeSkeletons,
  type ScriptSkeleton,
} from "../src/shapescript/skeleton";
import { shapeReportOf } from "../src/shapescript/report";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToUsdz } from "../src/export/usdz";
import { strFromU8, unzipSync } from "three/addons/libs/fflate.module.js";
import { at } from "../src/shapescript/at";
import type { RigKind } from "../src/shapescript/types";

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

const skeletonOf = (root: THREE.Object3D, index = 0): ScriptSkeleton =>
  at(sceneInfoOf(root).skeletons ?? [], index);

const PLAIN: RigProportions = {
  head: 1,
  neck: 1,
  body: 1,
  legs: 1,
  arms: 1,
  width: 1,
  ears: 1,
  tail: 1,
  wings: 1,
  hairLength: 1,
};

/** Where a bone's joint is in its skeleton's space, as the model is posed. */
function jointIn(skeleton: ScriptSkeleton, name: string): THREE.Vector3 {
  const bone = skeleton.bones.find((each) => each.name === name);
  assert.ok(bone, name);
  skeleton.object.updateWorldMatrix(true, true);
  const inverse = skeleton.object.matrixWorld.clone().invert();
  return bone.object
    .getWorldPosition(new THREE.Vector3())
    .applyMatrix4(inverse);
}

/** A rig's lines as a script, and the same worked out here, to know when and
 *  where each foot is meant to be down. */
function walker(
  kind: RigKind,
  clip: RigClipAsked,
  proportions: Partial<RigProportions> = {},
  height = RIG_HEIGHTS[kind],
): { script: string; baked: ReturnType<typeof bakeClip> } {
  const lines = Object.entries(proportions).map(
    ([name, value]) => `${name} ${value}`,
  );
  const options = (["repeat", "speed", "duration", "stride", "around"] as const)
    .filter((name) => clip[name] !== undefined)
    .map((name) => `${name} ${clip[name]}`);
  const script = `rig ${kind} {
height ${height}
${lines.join("\n")}
clip ${clip.name} ${options.join(" ")}
}`;
  const layout = rigLayout(kind, { ...PLAIN, ...proportions }, height);
  return {
    script,
    baked: bakeClip(layout, clip, (why) => new Error(why)),
  };
}

/** The furthest any foot of a model strays while it is down, in every cycle,
 *  from where the rig said it would be: read off the model at times of its
 *  own, not at the keys. */
function worstSlip(
  kind: RigKind,
  clip: RigClipAsked,
  proportions: Partial<RigProportions> = {},
  height?: number,
): number {
  const { script, baked } = walker(kind, clip, proportions, height);
  const { repeat, duration, distance, around } = baked.clip;
  const period = duration / repeat;
  const cycle = distance / repeat;
  return build(script, (root, warnings) => {
    assert.deepEqual(warnings, []);
    const skeleton = skeletonOf(root);
    let worst = 0;
    for (const [foot, spans] of baked.spans)
      for (const { from, to, position } of spans) {
        if (to === undefined) continue;
        for (let n = 0; n < repeat; n++)
          for (let k = 0; k <= 6; k++) {
            const time = n * period + from + ((to - from) * k) / 6;
            poseModel(root, time);
            const meant = new THREE.Vector3(...position);
            if (around === undefined) meant.x += n * cycle;
            else
              meant.applyAxisAngle(
                new THREE.Vector3(0, 1, 0),
                (n * cycle) / around,
              );
            worst = Math.max(worst, jointIn(skeleton, foot).distanceTo(meant));
          }
      }
    return worst;
  });
}

describe("a rig's layout", () => {
  it("stands at its height, its legs solvable as they rest, at any proportions", () => {
    const random = (() => {
      let state = 5;
      return () => {
        state = (state * 1664525 + 1013904223) % 2 ** 32;
        return state / 2 ** 32;
      };
    })();
    for (const kind of RIG_KINDS)
      for (let trial = 0; trial < 12; trial++) {
        const proportions = Object.fromEntries(
          Object.keys(PLAIN).map((name) => [name, 0.4 + 2.1 * random()]),
        ) as RigProportions;
        const height = 0.1 + 5 * random();
        const layout = rigLayout(kind, proportions, height);
        assert.ok(rigLegRests(layout), `${kind} ${trial}`);
        for (const { at: place } of layout.bones)
          assert.ok(place.every(Number.isFinite));
        // Every joint is under its height, and the feet over the ground.
        // (Long arms on short legs may hang lower, as a gorilla's, and a long
        // tail on a small head may stand higher, as a cat's.)
        const ys = layout.bones
          .filter(({ name }) => !name.startsWith("tail"))
          .map(({ at: place }) => place[1]);
        assert.ok(Math.max(...ys) < height, kind);
        for (const { foot } of layout.legs) {
          const place = layout.bones.find(({ name }) => name === foot)?.at;
          assert.ok(place && place[1] >= 0, `${kind} ${foot}`);
        }
      }
  });

  it("names its bones as the README says", () =>
    build("rig quadruped {\n}", (root) => {
      const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
      assert.match(
        said,
        /^Rig \(line 1\): quadruped, 1 high, 21 bones: hips, spine, chest, neck, head; thigh, shin, foot \(front left, front right, back left, back right\); tail \(1, 2, 3, 4\)\. No clip: it stands\.$/,
      );
    }));

  it("is drawn at its height, standing on the ground, with nothing to warn of", () => {
    for (const kind of RIG_KINDS)
      for (const height of [0.5, RIG_HEIGHTS[kind], 3])
        build(`rig ${kind} {\nheight ${height}\n}`, (root, warnings) => {
          assert.deepEqual(warnings, []);
          const box = new THREE.Box3().setFromObject(root, true);
          // (Hair, ears and an aerial stand a little over the crown.)
          assert.ok(
            box.max.y > height * 0.9 && box.max.y < height * 1.12,
            `${kind}: ${box.max.y} for ${height}`,
          );
          assert.ok(
            Math.abs(box.min.y) < height * 0.02,
            `${kind} ${box.min.y}`,
          );
        });
  });
});

describe("a clip", () => {
  it("keeps every planted foot still, of every kind and clip", () => {
    for (const kind of RIG_KINDS)
      for (const name of RIG_CLIPS) {
        const slip = worstSlip(kind, { name, repeat: 2 });
        assert.ok(slip < 1e-3 * RIG_HEIGHTS[kind], `${kind} ${name}: ${slip}`);
      }
  });

  it("is the same walk on three two-legged kinds, at proportions of their own", () => {
    for (const [kind, proportions] of [
      ["humanoid", { legs: 1.3, body: 0.8 }],
      ["chibi", { head: 1.4, legs: 0.7 }],
      ["robot", { legs: 0.6, width: 1.5, arms: 1.4 }],
      ["humanoid", { legs: 0.5, body: 2 }],
    ] as const) {
      const slip = worstSlip(kind, { name: "walk", repeat: 3 }, proportions);
      assert.ok(slip < 1e-3, `${kind}: ${slip}`);
    }
  });

  it("walks a quadruped on four legs, one after another, and round a circle", () => {
    const { baked } = walker("quadruped", { name: "walk" });
    assert.equal(baked.spans.size, 4);
    const locks = [...baked.spans.values()].map((spans) =>
      JSON.stringify(
        spans
          .filter(({ to }) => to !== undefined)
          .map(({ from, to }) => [from.toFixed(4), to?.toFixed(4)]),
      ),
    );
    assert.equal(new Set(locks).size, 4);
    assert.ok(
      worstSlip("quadruped", { name: "walk", around: 2 }, { legs: 0.7 }) < 1e-3,
    );
    assert.ok(worstSlip("bird", { name: "run", around: 1.5 }) < 1e-3);
  });

  it("goes round a whole circle about where the rig stands, and closes it", () =>
    build("rig quadruped {\nclip walk around 2\n}", (root) => {
      const skeleton = skeletonOf(root);
      const clip = skeleton.rig?.clip;
      assert.ok(clip);
      assert.ok(Math.abs(clip.distance - 4 * Math.PI) < 1e-9);
      const hips = (time: number): THREE.Vector3 => {
        poseModel(root, time);
        return jointIn(skeleton, "hips");
      };
      const start = hips(0);
      assert.ok(Math.abs(Math.hypot(start.x, start.z) - 2) < 0.05);
      assert.ok(start.distanceTo(hips(clip.duration)) < 1e-6);
      const half = hips(clip.duration / 2);
      assert.ok(half.distanceTo(start.clone().negate().setY(half.y)) < 0.1);
    }));

  it("takes `repeat`, `speed`, `duration` and `stride` as said", () => {
    const of = (line: string) =>
      build(`rig humanoid {\nclip ${line}\n}`, (root) => {
        const clip = skeletonOf(root).rig?.clip;
        assert.ok(clip);
        assert.equal(animationOf(root)?.duration, clip.duration);
        return clip;
      });
    const one = of("walk");
    const four = of("walk repeat 4");
    assert.equal(four.repeat, 4);
    assert.ok(Math.abs(four.duration - 4 * one.duration) < 1e-9);
    assert.ok(Math.abs(four.distance - 4 * one.distance) < 1e-9);
    const quick = of("walk repeat 4 speed 2");
    assert.ok(Math.abs(quick.duration - 2 * one.duration) < 1e-9);
    assert.equal(quick.distance, four.distance);
    const timed = of("walk repeat 3 duration 6");
    assert.ok(Math.abs(timed.duration - 6) < 1e-9);
    const long = of("walk stride 1.3");
    assert.ok(Math.abs(long.distance - 1.3 * one.distance) < 1e-9);
    // On the spot: a stride of nothing goes nowhere and still steps.
    assert.equal(of("run stride 0").distance, 0);
    assert.ok(
      worstSlip("humanoid", { name: "run", stride: 0, repeat: 2 }) < 1e-3,
    );
  });

  it("goes on from where a cycle ends, with no jump in any bone", () =>
    build("rig chibi {\nclip walk repeat 3\n}", (root) => {
      const skeleton = skeletonOf(root);
      const period = (skeleton.rig?.clip?.duration ?? 0) / 3;
      const pose = (time: number) => {
        poseModel(root, time);
        return skeleton.bones.map(({ name }) => jointIn(skeleton, name));
      };
      const step = 1e-3;
      for (const time of [period, 2 * period]) {
        const [before, after] = [pose(time - step), pose(time + step)];
        before.forEach((place, index) =>
          assert.ok(place.distanceTo(at(after, index)) < 0.01, `${time}`),
        );
      }
    }));

  it("is of its time alone, in whatever order it is reached", () =>
    build("rig bird {\nclip jump repeat 2\n}", (root) => {
      const skeleton = skeletonOf(root);
      const read = (time: number): number[] => {
        poseModel(root, time);
        return skeleton.bones.flatMap(({ name }) =>
          jointIn(skeleton, name).toArray(),
        );
      };
      const times = [0, 0.2, 0.55, 1.1, 1.6, 1.9];
      const first = times.map(read);
      for (const index of [3, 0, 5, 1, 4, 2, 2, 0])
        assert.deepEqual(read(at(times, index)), at(first, index));
    }));

  it("is the same every time it is built", () => {
    const keys = () =>
      build("rig robot {\nclip run repeat 2\n}", (root) =>
        JSON.stringify(animationOf(root)?.tracks, (key, value: unknown) =>
          key === "target" ? undefined : value,
        ),
      );
    assert.equal(keys(), keys());
  });
});

describe("what a script adds to a rig", () => {
  it("carries an `attach` on the bone it names, and its own colour and material", () =>
    build(
      `rig humanoid {
    color 0.9 0.1 0.1
    clip walk
    attach "hand right" {
        cube {
            name "lantern"
            position 0 -0.1 0
            size 0.1
        }
    }
}`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const skeleton = skeletonOf(root);
        const lantern = root.getObjectByName("lantern");
        assert.ok(lantern);
        for (const time of [0, 0.3, 0.7]) {
          poseModel(root, time);
          root.updateMatrixWorld(true);
          const hand = skeleton.bones.find(({ name }) => name === "hand right");
          assert.ok(hand);
          const local = lantern
            .getWorldPosition(new THREE.Vector3())
            .applyMatrix4(hand.object.matrixWorld.clone().invert());
          assert.ok(local.distanceTo(new THREE.Vector3(0, -0.1, 0)) < 1e-6);
        }
        let red = false;
        root.traverse((object) => {
          const { material } = object as THREE.Mesh;
          if (
            material instanceof THREE.MeshStandardMaterial &&
            material.color.r > 0.85 &&
            material.color.g < 0.15
          )
            red = true;
        });
        assert.ok(red);
      },
    ));

  it("leaves out its own shapes with `bare`, all of them or a bone's", () => {
    const triangles = (lines: string) =>
      build(
        `rig humanoid {\n${lines}\n}`,
        (root) => shapeReportOf(root).triangles,
      );
    const all = triangles("");
    const headless = triangles('bare "head"');
    assert.ok(headless > 0 && headless < all);
    assert.equal(
      build(
        'rig humanoid {\nbare\nattach "head" {\ncube\n}\n}',
        (root) => shapeReportOf(root).triangles,
      ),
      12,
    );
  });

  it("stands where it is put, turned and sized", () =>
    build(
      "rig quadruped {\nposition 3 0 -2\norientation 0 0.5 0\nsize 2\n}",
      (root) => {
        const box = new THREE.Box3().setFromObject(root, true);
        assert.ok(Math.abs(box.max.y - 2) < 0.25, `${box.max.y}`);
        const centre = box.getCenter(new THREE.Vector3());
        assert.ok(Math.hypot(centre.x - 3, centre.z + 2) < 0.6);
      },
    ));

  it("holds a hand with an `ik` of the script's own, beside the rig's feet", () =>
    build(
      `rig humanoid {
    clip walk stride 0
    ik "hand right" {
        pole -1 0 0
        lock 0 1 position 0.25 1.1 0.3
    }
}`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const skeleton = skeletonOf(root);
        assert.equal(skeleton.iks?.length, 3);
        for (const time of [0, 0.5, 1]) {
          poseModel(root, time);
          assert.ok(
            jointIn(skeleton, "hand right").distanceTo(
              new THREE.Vector3(0.25, 1.1, 0.3),
            ) < 1e-3,
          );
        }
        assert.match(
          describeSkeletons(sceneInfoOf(root).skeletons ?? []),
          /IK: foot right? by|hand right by upper arm right and forearm right/,
        );
      },
    ));

  it("may be many, each with its own bones and clip", () =>
    build(
      `for n in 1 to 3 {
    rig chibi {
        position n * 2 0 0
        height 0.8 + n / 5
        clip run repeat n
    }
}`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const all = sceneInfoOf(root).skeletons ?? [];
        assert.equal(all.length, 3);
        assert.deepEqual(
          all.map(({ rig }) => rig?.clip?.repeat),
          [1, 2, 3],
        );
      },
    ));
});

describe("a file of a rig", () => {
  const SCRIPT = "rig quadruped {\nclip walk repeat 2\n}";

  it("is a GLB that plays as the model does", async () => {
    const { scene, animations } = await new GLTFLoader().parseAsync(
      (await shapeScriptToGlb(SCRIPT, { animation: true }))
        .buffer as ArrayBuffer,
      "",
    );
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(at(animations, 0)).play();
    build(SCRIPT, (root) => {
      for (const time of [0, 0.4, 1.3]) {
        poseModel(root, time);
        root.updateMatrixWorld(true);
        mixer.setTime(time);
        scene.updateMatrixWorld(true);
        const foot = skeletonOf(root).bones.find(
          ({ name }) => name === "foot front left",
        );
        const read = scene.getObjectByName(
          THREE.PropertyBinding.sanitizeNodeName("foot front left"),
        );
        assert.ok(foot && read);
        assert.ok(
          read
            .getWorldPosition(new THREE.Vector3())
            .distanceTo(foot.object.getWorldPosition(new THREE.Vector3())) <
            2e-3,
          `${time}`,
        );
      }
    });
  });

  it("is a USDZ with a skeleton that plays", async () => {
    const files = unzipSync(
      await shapeScriptToUsdz(SCRIPT, { animation: true }),
    );
    const text = strFromU8(at([files["model.usda"] as Uint8Array], 0));
    assert.match(text, /def SkelRoot "Scene"/);
    assert.match(text, /rotations\.timeSamples/);
  });

  it("is an STL of the pose at its time", async () => {
    const [rest, moved] = await Promise.all([
      shapeScriptToStl(SCRIPT),
      shapeScriptToStl(SCRIPT, { time: 0.9 }),
    ]);
    assert.ok(rest.byteLength > 84);
    assert.notDeepEqual(rest, moved);
  });
});

describe("what a `rig` is refused", () => {
  it("says which line is wrong, and what would do", () => {
    refused(
      "rig dragon {\n}",
      /`rig` is one of these kinds: humanoid, chibi, robot, quadruped, bird.*not `dragon`/,
    );
    refused(
      "rig humanoid {\nwings 2\n}",
      /`rig` \(line 1\) is a humanoid, which has no `wings`/,
    );
    refused("rig bird {\nlegs 3\n}", /needs its `legs` from 0.4 to 2.5, not 3/);
    refused("rig robot {\nclip walk\nclip run\n}", /plays one `clip`/);
    refused(
      "rig robot {\nclip fly\n}",
      /A `clip` is one of these: walk, run, jump, not `fly`/,
    );
    refused(
      "rig robot {\nclip walk speed 2 duration 3\n}",
      /a `speed` and a `duration`/,
    );
    refused(
      "rig robot {\nclip walk repeat 1.5\n}",
      /`repeat` to be a whole number/,
    );
    refused(
      `rig robot {\nclip walk repeat ${MAX_CLIP_REPEATS + 1}\n}`,
      /`repeat` from 1 to 64/,
    );
    // The longest a clip runs: exactly the limit is allowed, a little more not.
    assert.equal(MAX_CLIP_SECONDS, 300);
    build(
      `rig robot {\nclip walk repeat 16 duration ${MAX_CLIP_SECONDS}\n}`,
      (root) => assert.ok(animationOf(root)),
    );
    refused(
      `rig robot {\nclip walk repeat 16 duration ${MAX_CLIP_SECONDS + 0.01}\n}`,
      /the most is 300 s/,
    );
    refused("rig quadruped {\nclip walk around 0.2\n}", /a circle too small/);
    refused(
      'rig humanoid {\nbare "tail"\n}',
      /has no bone "tail" to leave `bare` \(line 2\)/,
    );
    refused('rig humanoid {\nattach "tail" {\ncube\n}\n}', /"hips", "spine"/);
    refused(
      "skeleton {\nrig humanoid {\n}\n}",
      /is inside a `skeleton` or another `rig`/,
    );
    refused("rig {\n}", /`rig humanoid \{`/);
  });
});

describe("what is written of rigs", () => {
  it("is as the README and the guide say", () => {
    const readme = readFileSync(
      join(import.meta.dirname, "../README.md"),
      "utf8",
    );
    const section = readme.split("### Ready-made characters: `rig`")[1] ?? "";
    const [, example = ""] = /```\n([^]*?)```/.exec(section) ?? [];
    build(example, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
      assert.ok(section.includes(`\`${said}\``), said);
    });
    const { description } = TOOL_DEFINITION.parameters.properties.script;
    const [, guide = ""] =
      /\n- rig [^]*?\n( {2}rig quadruped \{[^]*?)\n- (?:rig anime|skeleton) /.exec(
        description,
      ) ?? [];
    build(guide, (root, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(skeletonOf(root).rig?.clip?.name, "walk");
    });
  });

  it("has the sample walk round its tree with every paw still", () =>
    build(
      String(samples.find(({ name }) => name === "Rigs")?.args.script),
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const all = sceneInfoOf(root).skeletons ?? [];
        assert.deepEqual(
          all.map(({ rig }) => rig?.kind),
          ["quadruped", "quadruped", "bird"],
        );
        for (const { rig, iks } of all) {
          assert.ok(Math.abs((rig?.clip?.duration ?? 0) - 14) < 1e-9);
          for (const { slip } of iks ?? []) assert.ok(slip < 1e-3, `${slip}`);
        }
      },
    ));
});

describe("a script from before", () => {
  it("keeps its own `rig`, `clip` and `bare`", () => {
    const size = (script: string) =>
      build(script, (root) => shapeReportOf(root).size);
    assert.deepEqual(
      size("define rig {\ncube { size 2 }\n}\nrig { position 1 0 0 }"),
      [2, 2, 2],
    );
    assert.deepEqual(
      size("define rig 3\ndefine clip 1\ncube { size rig clip 1 }"),
      [3, 1, 1],
    );
    assert.deepEqual(
      size('define bare 2\nskeleton {\nbone "a" {\ncube { size bare }\n}\n}'),
      [2, 2, 2],
    );
  });
});
