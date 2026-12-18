// `dance { … }` in a `rig`: moves one after another on the beat of the
// script's `jingle`. What must hold: every move begins on its beat, counted
// from the jingle's own first beat at its tempo; a foot that is down stays
// where it came down, also while one move blends into the next and between
// clips; no bone jumps where moves meet; a dance that ends where it began
// loops without a seam; an overlay turns only the bones it names; a pose is of
// its time alone; a file that plays has the motion; what is wrong is said with
// its line; and a script from before that says `dance` means what it meant.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { TOOL_DEFINITION } from "../src/core/definition";
import { samples } from "../src/core/samples";
import { MAX_DANCE_SECONDS } from "../src/shapescript/dance";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import {
  describeSkeletons,
  type ScriptSkeleton,
} from "../src/shapescript/skeleton";
import { shapeReportOf } from "../src/shapescript/report";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToGlb } from "../src/export/glb";
import { at } from "../src/shapescript/at";
import type { RigKind } from "../src/shapescript/types";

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

/** Every bone's joint, in the model's space, at a time. */
function joints(root: THREE.Group, time: number): THREE.Vector3[] {
  poseModel(root, time);
  root.updateMatrixWorld(true);
  return (sceneInfoOf(root).skeletons ?? []).flatMap(({ bones }) =>
    bones.map(({ object }) => object.getWorldPosition(new THREE.Vector3())),
  );
}

const rig = (kind: RigKind, dance: string, more = ""): string =>
  `rig ${kind} {\n${more}\ndance {\n${dance}\n}\n}`;

/** The furthest a foot strays while it is locked, read off the model between
 *  the lock's ends, and the locks. */
function planted(
  root: THREE.Group,
  index = 0,
): { slip: number; locks: { from: number; to: number }[] } {
  const skeleton = skeletonOf(root, index);
  let slip = 0;
  const all: { from: number; to: number }[] = [];
  for (const ik of skeleton.iks ?? []) {
    const name = at(skeleton.bones, ik.end).name;
    for (const { from, to } of ik.locks) {
      all.push({ from, to });
      poseModel(root, from);
      const first = jointIn(skeleton, name);
      for (let k = 1; k <= 8; k++) {
        poseModel(root, from + ((to - from) * k) / 8);
        const here = jointIn(skeleton, name);
        slip = Math.max(slip, here.distanceTo(first));
      }
    }
  }
  return { slip, locks: all };
}

/** The most any joint moves between two moments 1/240 s apart. */
function largestStep(root: THREE.Group, from: number, to: number): number {
  let before = joints(root, from);
  let most = 0;
  for (let time = from + 1 / 240; time <= to + 1e-9; time += 1 / 240) {
    const now = joints(root, time);
    now.forEach((place, n) => {
      most = Math.max(most, place.distanceTo(at(before, n)));
    });
    before = now;
  }
  return most;
}

const ALL_MOVES = `tap beats 4
step beats 4 with wave right
heel beats 4
kick beats 4 with nod
sidestep beats 4 left
sidestep beats 4 right with clap
spin beats 4 left
hold beats 4 with jazz`;

describe("the beat of a dance", () => {
  it("is the jingle's: its tempo, its first beat, and moves begin on beats", () =>
    build(
      `jingle {
tempo 150
start 0.6
marimba "C4 E4 G4 C5"
}
${rig("robot", "step beats 4\ntap bars 1\nspin bars 2 right")}`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const dance = skeletonOf(root).rig?.dance;
        assert.ok(dance);
        const beat = 60 / 150;
        assert.equal(dance.tempo, 150);
        assert.equal(dance.start, 0.6);
        assert.equal(dance.beats, 16);
        assert.deepEqual(
          dance.moves.map(({ name, at: when }) => [name, when]),
          [
            ["step", 0.6],
            ["tap", 0.6 + 4 * beat],
            ["spin", 0.6 + 8 * beat],
          ],
        );
        assert.ok(Math.abs(dance.duration - (0.6 + 16 * beat)) < 1e-12);
        // The music goes round with the dance.
        const score = sceneInfoOf(root).jingle;
        assert.ok(score);
        assert.ok(Math.abs(score.length.seconds - dance.duration) < 1e-12);
        assert.ok(
          Math.abs((animationOf(root)?.duration ?? 0) - dance.duration) < 1e-12,
        );
        // A marching foot lands on the beat: every lock of the step begins on
        // one, as the note that is played there.
        const notes = score.tracks.flatMap(({ notes: each }) =>
          each.map((note) => note.at.seconds),
        );
        const { locks } = planted(root);
        const landings = locks
          .map(({ from }) => from)
          .filter((from) => from > 0.6 + 1e-9 && from < 0.6 + 4 * beat + 1e-9);
        assert.ok(landings.length >= 4, `${landings}`);
        for (const from of landings) {
          const beats = (from - 0.6) / beat;
          assert.ok(Math.abs(beats - Math.round(beats)) < 1e-9, `${from}`);
        }
        for (const note of notes) {
          const beats = (note - 0.6) / beat;
          assert.ok(Math.abs(beats - Math.round(beats)) < 1e-9);
        }
      },
    ));

  it("is 120 a minute, 4 a bar, with no jingle, or its own `tempo` and `meter`", () => {
    build(rig("humanoid", "hold bars 2"), (root, warnings) => {
      assert.deepEqual(warnings, []);
      const dance = skeletonOf(root).rig?.dance;
      assert.equal(dance?.tempo, 120);
      assert.equal(dance?.beats, 8);
      assert.ok(Math.abs((dance?.duration ?? 0) - 4) < 1e-12);
    });
    build(
      rig("humanoid", "tempo 90\nmeter 3\nblend 1\nhold bars 2"),
      (root) => {
        const dance = skeletonOf(root).rig?.dance;
        assert.equal(dance?.tempo, 90);
        assert.equal(dance?.beats, 6);
        assert.ok(Math.abs((dance?.duration ?? 0) - 4) < 1e-12);
      },
    );
    // Its own tempo against the music's is said.
    build(
      `jingle {\ntempo 100\nmarimba "C4:4"\n}\n${rig("robot", "tempo 120\nhold beats 8")}`,
      (_root, warnings) =>
        assert.match(
          at(warnings, 0),
          /dances at 120 beats a minute and its `jingle` plays at 100/,
        ),
    );
  });
});

describe("feet in a dance", () => {
  it("stay where they come down in every move, and as one move blends into the next", () => {
    for (const kind of ["humanoid", "chibi", "robot"] as const)
      build(rig(kind, ALL_MOVES), (root, warnings) => {
        assert.deepEqual(warnings, []);
        const height = skeletonOf(root).rig?.height ?? 1;
        const { slip, locks } = planted(root);
        assert.ok(slip < height / 1000, `${kind}: ${slip}`);
        // Some lock holds across the line between two moves.
        const beat = 0.5;
        const lines = [4, 8, 12, 16, 20, 24, 28].map((n) => n * beat);
        assert.ok(
          lines.some((line) =>
            locks.some(
              ({ from, to }) => from < line - 0.05 && to > line + 0.05,
            ),
          ),
          kind,
        );
        for (const { slip: own } of skeletonOf(root).iks ?? [])
          assert.ok(own < 1e-3, `${kind} ${own}`);
      });
  });

  it("are held for a four-legged kind and a bird, in the moves they have", () => {
    for (const [kind, moves] of [
      [
        "quadruped",
        "step beats 4 with nod\nsidestep beats 4 left\nsidestep beats 4 right\nspin beats 4\nhold beats 4",
      ],
      [
        "bird",
        "tap beats 4\nstep beats 4\nsidestep beats 4 right\nsidestep beats 4 left\nspin beats 4 right\nkick beats 4",
      ],
    ] as const)
      build(rig(kind, moves), (root, warnings) => {
        assert.deepEqual(warnings, []);
        const height = skeletonOf(root).rig?.height ?? 1;
        const { slip } = planted(root);
        assert.ok(slip < height / 1000, `${kind}: ${slip}`);
      });
  });

  it("step from one clip to another, and from a clip to a move", () =>
    build(
      rig(
        "humanoid",
        "walk beats 4\nrun beats 4\njump beats 4\nhold beats 4\nwalk beats 4 stride 0.6",
      ),
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const { slip } = planted(root);
        assert.ok(slip < 1.8 / 1000, `${slip}`);
        // A run from a walk goes on from where the walk got to.
        const dance = skeletonOf(root).rig?.dance;
        assert.ok(dance && dance.drift > 1);
        assert.ok(largestStep(root, 1.6, 2.4) < 0.05);
      },
    ));
});

describe("where moves meet", () => {
  it("blends every bone, where a dance without a blend jumps", () => {
    const step = (blend: string) =>
      build(
        rig(
          "robot",
          `${blend}\nkick beats 2\nspin beats 2 left with jazz\nheel beats 2`,
        ),
        (root) => largestStep(root, 0.8, 1.2),
      );
    const smooth = step("");
    const sharp = step("blend 0");
    assert.ok(smooth < 0.03, `${smooth}`);
    assert.ok(sharp > 2 * smooth, `${sharp} against ${smooth}`);
  });

  it("goes round without a seam when it ends where it began", () =>
    build(rig("robot", ALL_MOVES), (root) => {
      const dance = skeletonOf(root).rig?.dance;
      assert.ok(dance);
      assert.ok(dance.drift < 1e-9 && Math.abs(dance.turned) < 1e-9);
      const start = joints(root, 0);
      const end = joints(root, dance.duration);
      start.forEach((place, n) =>
        assert.ok(place.distanceTo(at(end, n)) < 1e-6, `${n}`),
      );
      // Nor anything sudden just before the end or just after the start.
      assert.ok(largestStep(root, 0, 0.1) < 0.03);
      assert.ok(largestStep(root, dance.duration - 0.1, dance.duration) < 0.03);
    }));

  it("says how far a dance ends from where it began, which jumps as it loops", () =>
    build(
      rig("robot", "sidestep beats 4 left\nspin beats 2 turns 0.5"),
      (root) => {
        const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
        assert.match(
          said,
          /it ends 0\.\d+ from where it began, turned -?180°, and jumps back as it loops/,
        );
      },
    ));
});

describe("an overlay", () => {
  it("turns the bones it names, and leaves the rest as the move has them", () => {
    const turns = (gesture: string) =>
      build(rig("humanoid", `step beats 4 ${gesture}`), (root) => {
        poseModel(root, 1.2);
        return new Map(
          skeletonOf(root).bones.map(({ name, object }) => [
            name,
            object.quaternion.clone(),
          ]),
        );
      });
    const plain = turns("");
    for (const [gesture, own] of [
      ["with wave right", ["upper arm right", "forearm right", "hand right"]],
      [
        "with clap",
        [
          "upper arm left",
          "forearm left",
          "hand left",
          "upper arm right",
          "forearm right",
          "hand right",
        ],
      ],
      ["with nod", ["head", "neck"]],
      ["with cheek", ["upper arm right", "forearm right", "hand right"]],
      [
        "with hips",
        [
          "upper arm left",
          "forearm left",
          "hand left",
          "upper arm right",
          "forearm right",
          "hand right",
        ],
      ],
    ] as const) {
      const turned = turns(gesture);
      for (const [name, turn] of plain) {
        const other = turned.get(name);
        assert.ok(other);
        const moved = turn.angleTo(other) > 1e-6;
        assert.equal(
          moved,
          (own as readonly string[]).includes(name),
          `${gesture}: ${name}`,
        );
      }
    }
  });

  it("puts the hands on the hips, up in a V, or by the cheek, on every two-legged kind with arms", () => {
    for (const kind of ["humanoid", "anime", "chibi", "robot"] as const) {
      const at = (gesture: string, time = 1) =>
        build(rig(kind, `hold beats 4 ${gesture}`), (root) => {
          poseModel(root, time);
          const skeleton = skeletonOf(root);
          const place = (name: string) => jointIn(skeleton, name);
          return {
            hips: place("hips"),
            chest: place("chest"),
            head: place("head"),
            hand: { left: place("hand left"), right: place("hand right") },
            elbow: {
              left: place("forearm left"),
              right: place("forearm right"),
            },
          };
        });
      const tall = (p: ReturnType<typeof at>) => p.head.y - p.hips.y;
      // Hands on the hips: each hand down by the hips, its elbow out past it.
      const hips = at("with hips");
      for (const side of ["left", "right"] as const) {
        const hand = hips.hand[side];
        const elbow = hips.elbow[side];
        assert.ok(
          Math.abs(hand.y - hips.hips.y) < 0.35 * tall(hips),
          `${kind} hips: ${side} hand ${hand.y} by the hips ${hips.hips.y}`,
        );
        assert.ok(
          Math.abs(elbow.z) > Math.abs(hand.z),
          `${kind} hips: ${side} elbow out past the hand`,
        );
      }
      // A cheer: both hands over the head.
      const cheer = at("with cheer");
      for (const side of ["left", "right"] as const)
        assert.ok(
          cheer.hand[side].y > cheer.head.y,
          `${kind} cheer: ${side} hand over the head`,
        );
      // By the cheek: the right hand up about the head and near it, the left
      // as the move has it, down; `left` takes the other.
      const plain = at("");
      for (const [side, other] of [
        ["right", "left"],
        ["left", "right"],
      ] as const) {
        const cheek = at(`with cheek ${side}`);
        const hand = cheek.hand[side];
        assert.ok(
          hand.y > cheek.chest.y && hand.y < cheek.head.y + 0.5 * tall(cheek),
          `${kind} cheek: ${side} hand by the head`,
        );
        assert.ok(
          hand.distanceTo(cheek.head) <
            0.75 * plain.hand[side].distanceTo(plain.head),
          `${kind} cheek: ${side} hand nearer the face than a hanging one`,
        );
        assert.ok(
          cheek.hand[other].y < cheek.chest.y,
          `${kind} cheek: ${other} hand stays down`,
        );
      }
    }
  });

  it("refuses the new arm overlays on a kind without arms", () => {
    for (const gesture of ["hips", "cheer", "cheek"])
      refused(rig("quadruped", `hold beats 4 with ${gesture}`), /needs arms/);
  });
});

describe("a dance's pose", () => {
  it("is of its time alone, in whatever order it is reached, and the same every build", () => {
    const script = rig("chibi", ALL_MOVES);
    const times = Array.from({ length: 60 }, (_, n) => (n * 7.31) % 16);
    const read = (order: number[]) =>
      build(script, (root) =>
        order.map((time) => joints(root, time).map((place) => place.toArray())),
      );
    const forward = read(times);
    const shuffled = [...times.keys()].sort(
      (a, b) => ((a * 37) % 11) - ((b * 37) % 11),
    );
    const back = read(shuffled.map((n) => at(times, n)));
    shuffled.forEach((n, index) =>
      assert.deepEqual(at(back, index), at(forward, n)),
    );
  });

  it("plays in a GLB as the model does", async () => {
    const script = rig("robot", "tap beats 2\nspin beats 2");
    const { scene, animations } = await new GLTFLoader().parseAsync(
      (await shapeScriptToGlb(script, { animation: true }))
        .buffer as ArrayBuffer,
      "",
    );
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(at(animations, 0)).play();
    build(script, (root) => {
      for (const time of [0.3, 1.1, 1.7]) {
        poseModel(root, time);
        root.updateMatrixWorld(true);
        mixer.setTime(time);
        scene.updateMatrixWorld(true);
        for (const name of ["foot left", "hand right"]) {
          const bone = skeletonOf(root).bones.find(
            (each) => each.name === name,
          );
          const read = scene.getObjectByName(
            THREE.PropertyBinding.sanitizeNodeName(name),
          );
          assert.ok(bone && read);
          assert.ok(
            read
              .getWorldPosition(new THREE.Vector3())
              .distanceTo(bone.object.getWorldPosition(new THREE.Vector3())) <
              3e-3,
            `${name} ${time}`,
          );
        }
      }
    });
  });
});

describe("what a `dance` is refused", () => {
  it("says which line is wrong, and what would do", () => {
    refused(
      rig("robot", "moonwalk beats 4"),
      /A `dance` has a move a line.*not `moonwalk`/,
    );
    refused(
      rig("robot", "tap beats 4 with juggle"),
      /`with` is one of wave, jazz, clap, point, hips, cheer, cheek, nod, not `juggle`/,
    );
    refused(
      "rig robot {\nclip walk\ndance {\nhold\n}\n}",
      /has a `clip` \(line 2\) and a `dance`/,
    );
    refused(rig("robot", "sidestep beats 3"), /`sidestep` of 3 beats.*in 2s/);
    refused(
      rig("robot", "spin beats 2 turns 2"),
      /the most is 0.5 a beat: give it 4 beats/,
    );
    refused(rig("quadruped", "tap beats 4"), /which is for two legs/);
    refused(
      rig("quadruped", "hold beats 4 with wave"),
      /needs arms, and a quadruped has none/,
    );
    refused(rig("robot", "tap beats 4 bars 1"), /`beats` and `bars`/);
    refused(
      rig("robot", "hold beats 4 left"),
      /a `left` or `right`, which only/,
    );
    refused(rig("robot", "tap beats 2.5"), /a whole number/);
    // 120 beats a minute: 600 beats are the 300 s that are the most.
    assert.equal(MAX_DANCE_SECONDS, 300);
    build(
      rig("robot", "step beats 200\nstep beats 200\nstep beats 200"),
      (root) =>
        assert.ok(
          Math.abs((animationOf(root)?.duration ?? 0) - MAX_DANCE_SECONDS) <
            1e-6,
        ),
    );
    refused(
      rig("robot", "step beats 200\nstep beats 200\nhold beats 201"),
      /the most is 300 s/,
    );
    refused(rig("robot", "walk beats 3"), /a cycle of it is 2/);
    refused(rig("robot", ""), /a `dance` with no moves/);
    refused(
      `${rig("robot", "hold beats 4")}\njingle {\ntempo 90\nmarimba "C4"\n}`,
      /comes after `rig` \(line 1\), which dances to its beat: write the `jingle` above/,
    );
  });
});

describe("what is written of dances", () => {
  it("is as the README and the guide say", () => {
    const readme = readFileSync(
      join(import.meta.dirname, "../README.md"),
      "utf8",
    );
    const section = readme.split("### Dancing to the music: `dance`")[1] ?? "";
    const [, example = ""] = /```\n([^]*?)```/.exec(section) ?? [];
    build(example, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
      assert.ok(section.includes(`\`${said}\``), said);
    });
    const { description } = TOOL_DEFINITION.parameters.properties.script;
    const [, guide = ""] =
      /\n- dance [^]*?\n( {2}jingle \{[^]*?\n {2}rig robot \{[^]*?\n {2}\})\n/.exec(
        description,
      ) ?? [];
    assert.ok(guide.includes("dance {"), guide);
    build(guide, (root, warnings) => {
      assert.deepEqual(warnings, []);
      assert.ok(skeletonOf(root).rig?.dance);
    });
  });

  it("has the sample's three cats tap-dance to its tune, every foot still and on the beat", () =>
    build(
      String(samples.find(({ name }) => name === "Dance")?.args.script),
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const all = sceneInfoOf(root).skeletons ?? [];
        assert.equal(all.length, 3);
        const score = sceneInfoOf(root).jingle;
        assert.ok(score);
        all.forEach(({ rig: each, iks }, index) => {
          const dance = each?.dance;
          assert.ok(dance);
          assert.equal(dance.tempo, score.tempo);
          assert.ok(Math.abs(dance.duration - score.length.seconds) < 1e-9);
          assert.ok(dance.drift < 1e-9 && Math.abs(dance.turned) < 1e-9);
          for (const { slip } of iks ?? []) assert.ok(slip < 1e-3, `${slip}`);
          assert.ok(planted(root, index).slip < 1e-3);
        });
        const names = new Set(
          all.flatMap(
            ({ rig: each }) => each?.dance?.moves.map(({ name }) => name) ?? [],
          ),
        );
        for (const move of ["tap", "sidestep", "spin"])
          assert.ok(names.has(move as never), move);
      },
    ));
});

describe("a script from before", () => {
  it("keeps its own `dance`, `step` and `left`", () => {
    const size = (script: string) =>
      build(script, (root) => shapeReportOf(root).size);
    assert.deepEqual(
      size("define dance {\ncube { size 2 }\n}\ndance { position 1 0 0 }"),
      [2, 2, 2],
    );
    assert.deepEqual(
      size("define left 3\ndefine tap 1\ncube { size left tap 1 }"),
      [3, 1, 1],
    );
    // A rig without a dance is what it was.
    build("rig robot {\nclip walk repeat 2\n}", (root) => {
      assert.equal(skeletonOf(root).rig?.dance, undefined);
      assert.equal(skeletonOf(root).rig?.clip?.repeat, 2);
    });
  });
});
