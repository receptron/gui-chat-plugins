// `skeleton { bone "hips" { … } attach "hips" { … } }`: named joints, one in
// another, that turn from where they rest. A bone is a track of the model's
// one animation, so the first thing here is that a skeleton IS the groups and
// `animate`s that say the same, to the last digits a matrix keeps. Then names
// and who holds what, rests, `attach`, limbs from a `define`, what a skeleton
// gives its bones, what is refused and how, what a script from before keeps,
// the tools, both viewers' bounds and instances, a GLB played back, and the
// walking robot sample, whose feet must stay on the road.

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
import {
  animationOf,
  MAX_POSE_FORMULA_READS,
  poseModel,
  samplePoseClip,
} from "../src/shapescript/pose";
import {
  describeSkeletons,
  MAX_SKELETON_BONES,
  type ScriptSkeleton,
} from "../src/shapescript/skeleton";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";
import { createModelDisplay } from "../src/display/instancing";
import { motionBounds } from "../src/display/playback";
import { presentShapeScript } from "../src/core/plugin";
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

const only = (root: THREE.Object3D): ScriptSkeleton => {
  const skeletons = sceneInfoOf(root).skeletons ?? [];
  assert.equal(skeletons.length, 1);
  return at(skeletons, 0);
};

const placeOf = (root: THREE.Object3D, name: string): THREE.Vector3 => {
  const found = root.getObjectByName(name);
  assert.ok(found, `no ${name}`);
  return found.getWorldPosition(new THREE.Vector3());
};

/** Where every mesh of the model is at `time`, in the order met. */
function meshesAt(root: THREE.Object3D, time: number): number[][] {
  poseModel(root, time);
  const matrices: number[][] = [];
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh)
      matrices.push([...object.matrixWorld.elements]);
  });
  return matrices;
}

/** Every matrix of the model as at `time`. */
function poseAt(root: THREE.Object3D, time: number): number[][] {
  poseModel(root, time);
  const matrices: number[][] = [];
  root.traverse((object) => matrices.push([...object.matrixWorld.elements]));
  return matrices;
}

function near(
  seen: readonly (readonly number[])[],
  wanted: readonly (readonly number[])[],
  by = 1e-12,
): void {
  assert.equal(seen.length, wanted.length);
  seen.forEach((matrix, index) =>
    matrix.forEach((value, slot) =>
      assert.ok(
        Math.abs(value - at(at(wanted, index), slot)) < by,
        `mesh ${index}, slot ${slot}: ${value}, not ${at(at(wanted, index), slot)}`,
      ),
    ),
  );
}

/** The same numbers each run: a small generator of the test's own. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
}

const ARM = `skeleton {
    position 1 2 3
    orientation 0.1 0.2
    bone "upper" {
        position 0 1 0
        orientation 0.25
        ease smooth
        key 0 orientation 0
        key 2 orientation 0.5 0.1
        cube
        bone "lower" {
            position 0 -1 0
            duration 2
            motion position 0 time / 4 0 orientation sin(time) / 4
            sphere
            bone "hand" {
                position 0 -1 0.5
                orientation 0 0.5
                cone
            }
        }
    }
}`;

describe("a skeleton", () => {
  it("stands and moves as the groups and animates that say the same", () => {
    const nested = `translate 1 2 3
rotate 0.1 0.2
translate 0 1 0
rotate 0.25
animate {
    ease smooth
    key 0 orientation 0
    key 2 orientation 0.5 0.1
    cube
    translate 0 -1 0
    animate {
        duration 2
        motion position 0 time / 4 0 orientation sin(time) / 4
        sphere
        translate 0 -1 0.5
        rotate 0 0.5
        cone
    }
}`;
    const times = [0, 0.37, 1, 1.9, 2];
    const wanted = build(nested, (root) =>
      times.map((time) => meshesAt(root, time)),
    );
    build(ARM, (root, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(animationOf(root)?.duration, 2);
      assert.equal(animationOf(root)?.tracks.length, 2);
      times.forEach((time, index) =>
        near(meshesAt(root, time), at(wanted, index)),
      );
    });
  });

  it("says its bones, what holds which, and where each rests", () =>
    build(ARM, (root) => {
      const { line, bones, object } = only(root);
      assert.equal(line, 1);
      assert.deepEqual(
        bones.map(({ name, line: on, parent, moves }) => [
          name,
          on,
          parent,
          moves,
        ]),
        [
          ["upper", 4, undefined, true],
          ["lower", 11, 0, true],
          ["hand", 16, 1, false],
        ],
      );
      for (const bone of bones) {
        assert.equal(root.getObjectByName(bone.name), bone.object);
        const parent =
          bone.parent === undefined ? object : at(bones, bone.parent).object;
        assert.equal(bone.object.parent, parent);
      }
      const rest = new THREE.Vector3().setFromMatrixPosition(at(bones, 1).rest);
      assert.deepEqual(rest.toArray(), [0, -1, 0]);
    }));

  it("turns a bone from its rest: no turn is the rest itself", () =>
    build(
      `skeleton {
    bone "a" {
        orientation 0.5
        key 0 orientation 0
        key 1 orientation 0.5
        cube { position 0 1 0 }
    }
}`,
      (root) => {
        const tip = (time: number) => {
          const matrix = at(meshesAt(root, time), 0);
          return [at(matrix, 12), at(matrix, 13)].map(
            (each) => Math.round(each * 1e9) / 1e9 + 0,
          );
        };
        // A quarter turn clockwise at rest, and another by the key.
        assert.deepEqual(tip(0), [1, 0]);
        assert.deepEqual(tip(1), [0, -1]);
      },
    ));

  it("takes its duration, steps and ease to the bones that name none", () =>
    build(
      `define long 3
skeleton {
    duration long
    steps 30
    ease hold
    bone "a" {
        define long 99
        motion orientation time / 10
        cube
    }
    bone "b" {
        duration 1
        steps 7
        motion orientation time / 10
        cube
    }
    bone "c" {
        key 0 orientation 0
        key 2 orientation 1
        cube
    }
    bone "d" {
        ease linear
        key 0 orientation 0
        key 2 orientation 1
        cube
    }
    bone "still" { cube }
}`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const tracks = animationOf(root)?.tracks ?? [];
        assert.deepEqual(
          tracks.map(({ target, ease, orientation }) => [
            target.name,
            ease,
            orientation?.times.length,
            orientation?.times.at(-1),
          ]),
          [
            ["a", "linear", 31, 3],
            ["b", "linear", 8, 1],
            ["c", "hold", 2, 2],
            ["d", "linear", 2, 2],
          ],
        );
      },
    ));

  it("may be scaled, skewed and mirrored as a whole", () => {
    const inner = (open: string) => `${open}
    bone "a" {
        position 1 0 0
        key 0 orientation 0
        key 1 orientation 0.5
        cube { position 1 0 0 }
    }
}`;
    const plain = build(inner("skeleton {"), (root) => meshesAt(root, 0.7));
    for (const size of ["2", "2 1 0.5"]) {
      const frame = new THREE.Matrix4().makeScale(
        ...((size === "2" ? [2, 2, 2] : [2, 1, 0.5]) as [
          number,
          number,
          number,
        ]),
      );
      build(inner(`skeleton {\n    size ${size}`), (root) =>
        near(
          meshesAt(root, 0.7),
          plain.map((each) => [
            ...new THREE.Matrix4().fromArray(each).premultiply(frame).elements,
          ]),
        ),
      );
    }
    build(`scale -1 1 1\n${inner("skeleton {")}`, (root) =>
      near(
        meshesAt(root, 0.7),
        plain.map((each) => [
          ...new THREE.Matrix4()
            .fromArray(each)
            .premultiply(new THREE.Matrix4().makeScale(-1, 1, 1)).elements,
        ]),
      ),
    );
  });

  it("is carried by an animate, and may carry one and another skeleton", () =>
    build(
      `animate {
    key 0 position 0
    key 1 position 10
    skeleton {
        bone "horse" {
            position 0 1 0
            animate {
                key 0 orientation 0
                key 1 orientation 1
                cube
            }
            skeleton {
                position 0 1 0
                bone "horse" {
                    position 0 1 0
                    sphere
                }
            }
        }
    }
}`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(sceneInfoOf(root).skeletons?.length, 2);
        const last = at(meshesAt(root, 1), 1);
        assert.deepEqual(last.slice(12, 15), [10, 3, 0]);
      },
    ));
});

describe("attach", () => {
  it("gives a bone shapes, written before it or after, about its joint", () =>
    build(
      `skeleton {
    translate 5 5 5
    attach "hand" {
        color 1 0 0
        sphere {
            name "ring"
            position 0 0 1
        }
    }
    translate -5 -5 -5
    bone "arm" {
        position 0 2 0
        key 0 orientation 0
        key 1 orientation 1
        cube
        bone "hand" { position 0 1 0 }
    }
    attach "hand" {
        cone { name "stick" }
    }
}`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const ring = root.getObjectByName("ring") as THREE.Mesh;
        const { color } = ring.material as THREE.MeshStandardMaterial;
        assert.equal(color.r > 0.9 && color.g < 0.1, true);
        poseModel(root, 0);
        assert.deepEqual(placeOf(root, "ring").toArray(), [0, 3, 1]);
        poseModel(root, 1);
        assert.ok(
          placeOf(root, "ring").distanceTo(new THREE.Vector3(0, 1, 1)) < 1e-9,
        );
        assert.ok(
          placeOf(root, "stick").distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-9,
        );
      },
    ));

  it("names the bones there are when it names none of them", () =>
    refused(
      'skeleton {\nbone "a" { cube }\nbone "b" { cube }\nattach "c" { cube }\n}',
      /`attach "c"` \(line 4\) names no bone of its `skeleton`, which has "a", "b"/,
    ));

  it("may hold something that moves by itself", () =>
    build(
      'skeleton {\nbone "a" { position 0 1 0 }\nattach "a" {\nanimate {\nkey 0 orientation 0\nkey 1 orientation 1\ncube\n}\n}\n}',
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(animationOf(root)?.tracks.length, 1);
        assert.deepEqual(at(meshesAt(root, 1), 0).slice(12, 15), [0, 1, 0]);
      },
    ));
});

describe("a limb from a define", () => {
  const LIMBS = `define limb {
    option called "left"
    option side 1
    bone "thigh " called {
        position side 0 0
        key 0 orientation 0
        key 1 orientation side * 0.5
        cube
        bone "shin " called {
            position 0 -1 0
            sphere
        }
    }
}
define robot {
    skeleton {
        bone "hips" {
            position 0 2 0
            limb
            limb {
                called "right"
                side -1
            }
            for i in 1 to 2 {
                group {
                    bone "spike " i { position 0 i 0 }
                }
            }
        }
    }
}
robot
robot { position 10 0 0 }`;

  it("makes both sides, and a whole figure many times", () =>
    build(LIMBS, (root) => {
      const skeletons = sceneInfoOf(root).skeletons ?? [];
      assert.equal(skeletons.length, 2);
      for (const { bones } of skeletons)
        assert.deepEqual(
          bones.map(({ name, parent }) => `${name}<${parent ?? "-"}`),
          [
            "hips<-",
            "thigh left<0",
            "shin left<1",
            "thigh right<0",
            "shin right<3",
            "spike 1<0",
            "spike 2<0",
          ],
        );
      poseModel(root, 1);
      const shins = skeletons.map(({ bones }) =>
        at(bones, 4).object.getWorldPosition(new THREE.Vector3()),
      );
      // The right leg turned a quarter anticlockwise: its foot toward +x.
      assert.ok(at(shins, 0).distanceTo(new THREE.Vector3(0, 2, 0)) < 1e-9);
      assert.ok(at(shins, 1).distanceTo(new THREE.Vector3(10, 2, 0)) < 1e-9);
    }));

  it("is described as a tree", () =>
    build(LIMBS, (root) => {
      const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
      assert.equal(
        said.split("\n")[0],
        "Skeleton (line 16): 7 bones, 2 with motion: hips (thigh left (shin left), thigh right (shin right), spike 1, spike 2).",
      );
      const many = Array.from({ length: 6 }, () =>
        at(sceneInfoOf(root).skeletons ?? [], 0),
      );
      assert.match(describeSkeletons(many), /And 2 more skeletons\.$/);
    }));
});

describe("what is refused", () => {
  const inBone = (line: string) => `skeleton {\nbone "a" {\n${line}\n}\n}`;

  it("a bone with no name, a block out of place, and a name used twice", () => {
    refused("skeleton {\nbone {\ncube\n}\n}", /line 2.*needs the bone's name/);
    refused('skeleton {\nbone "a"\n}', /line 2.*needs the bone's name/);
    refused('skeleton {\nbone "" { cube }\n}', /line 2\) has an empty name/);
    refused(
      'bone "a" { cube }',
      /`bone "a"` \(line 1\) is of a `skeleton \{ … \}` block/,
    );
    refused('attach "a" { cube }', /`attach "a"` \(line 1\) is of a `skeleton/);
    refused(
      'skeleton {\nbone "a" {\nbone "a" { cube }\n}\n}',
      /`bone "a"` \(line 3\) has the name of another \(line 2\)/,
    );
    refused("skeleton { cube }", /`skeleton` \(line 1\) has no `bone`/);
  });

  it("a size, and a scale around a bone", () => {
    for (const line of [
      "size 2",
      "key 0 size 2",
      "duration 1\nmotion size 1 + time",
    ])
      refused(inBone(line), /`bone "a"` \(line 2\) has a `size`/);
    refused(
      'skeleton {\nscale 2\nbone "a" { cube }\n}',
      /is scaled or mirrored by what is around it/,
    );
  });

  it("a bone in a block that makes one shape, and in an attach or animate", () => {
    for (const block of ["union", "mirror", "hull"])
      refused(
        `skeleton {\nbone "a" { cube }\n${block} {\nbone "b" { cube }\n}\n}`,
        /`bone "b"` \(line 4\) is inside something that makes one shape/,
      );
    refused(
      'define limb(x) {\nbone "b" { cube }\n}\nskeleton {\nbone "a" { cube }\nlimb(1)\n}',
      /`bone "b"` \(line 2\)/,
    );
    refused(
      'skeleton {\nbone "a" { cube }\nattach "a" {\nbone "b" { cube }\n}\n}',
      /`bone "b"` \(line 4\) is inside an `attach`/,
    );
    refused(
      'skeleton {\nanimate {\nkey 0 orientation 0\nbone "b" { cube }\n}\n}',
      /`bone "b"` \(line 4\) is inside an `animate` of its `skeleton`/,
    );
    refused(
      inBone("physics {\nduration 1\nball\n}"),
      /is inside an `animate` or a `bone`/,
    );
  });

  it("lines that move nothing, or the wrong thing", () => {
    refused(inBone("ease smooth"), /has an `ease` and no `key`/);
    refused(inBone("duration 2"), /has a `duration` and no `motion`/);
    refused(
      inBone("motion orientation time"),
      /has `motion` lines and no `duration`/,
    );
    refused(
      'skeleton {\nkey 0 orientation 0\nbone "a" { cube }\n}',
      /line 2.*A `skeleton` has no `key` of its own/,
    );
    refused(
      "skeleton {\nduration 1\nduration 2\n}",
      /`skeleton` takes one `duration`/,
    );
    refused(inBone("ease slow"), /A `bone`'s `ease` names how/);
    build('skeleton {\nduration 2\nbone "a" { cube }\n}', (_root, warnings) => {
      assert.equal(warnings.length, 1);
      assert.match(at(warnings, 0), /has a `duration` that no bone takes/);
    });
  });

  it("more bones, objects or formula readings than there may be", () => {
    const bones = (count: number) =>
      `skeleton {\nfor i in 1 to ${count} {\nbone "b" i { position i 0 0 }\n}\n}`;
    build(bones(MAX_SKELETON_BONES), (root) =>
      assert.equal(only(root).bones.length, MAX_SKELETON_BONES),
    );
    refused(bones(MAX_SKELETON_BONES + 1), /256 bones at most/);
    assert.throws(
      () => astToThreeJS(parseShapeScript(bones(20)), { maxNodes: 20 }),
      ShapeScriptLimitError,
    );
    const steps = 1000;
    const most = Math.floor(MAX_POSE_FORMULA_READS / (2 * steps + 1));
    refused(
      `skeleton {\nduration 1\nsteps ${steps}\nfor i in 0 to ${most} {\nbone "b" i { motion orientation time }\n}\n}`,
      /bone "b32"` \(line 5\) is more than is read/,
    );
  });

  it("one warning, not one a bone, where a skeleton is made one shape of", () =>
    build(`union {\n${ARM}\n}`, (root, warnings) => {
      assert.equal(animationOf(root), undefined);
      assert.equal(sceneInfoOf(root).skeletons, undefined);
      assert.equal(warnings.length, 1);
      assert.match(at(warnings, 0), /^`skeleton` \(line 2\) does not move/);
    }));
});

describe("a script from before", () => {
  it("keeps its own skeleton, bone and attach", () => {
    build(
      `define bone {
    option size2 1
    sphere { size size2 }
}
define skeleton {
    bone
    bone { size2 3 }
}
define attach(x) { cube { size x } }
skeleton
skeleton { position 1 0 0 }
attach(2)
attach 3`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshesAt(root, 0).length, 6);
        assert.equal(sceneInfoOf(root).skeletons, undefined);
      },
    );
    build(
      "define bone 0.5\ndefine attach bone * 2\ncube { size bone attach 1 }",
      (root) => assert.equal(meshesAt(root, 0).length, 1),
    );
  });
});

describe("what reads a skeleton", () => {
  it("stands the same at a time however it was reached", () => {
    const random = sequence(11);
    const times = Array.from({ length: 200 }, () => random() * 2.4 - 0.2);
    const sought = build(ARM, (root) =>
      times.map((time) => poseAt(root, time)),
    );
    build(ARM, (root) => {
      for (let frame = 0; frame <= 120; frame++) poseModel(root, frame / 60);
      for (const index of [...times.keys()].reverse())
        assert.deepEqual(poseAt(root, at(times, index)), at(sought, index));
    });
  });

  it("is told to the agent, with the line of a mistake", async () => {
    const shown = await presentShapeScript({} as never, {
      title: "Arm",
      script: ARM,
      time: 1,
    });
    assert.match(
      shown.message ?? "",
      /Skeleton \(line 1\): 3 bones, 2 with motion: upper \(lower \(hand\)\)\./,
    );
    const wrong = await presentShapeScript({} as never, {
      title: "Arm",
      script: ARM.replace('"hand"', '"lower"'),
    });
    assert.match(wrong.message ?? "", /line 16\) has the name of another/);
    const { description } = TOOL_DEFINITION.parameters.properties.script;
    const [, example = ""] =
      /\n- skeleton [^]*?\n( {2}define run 2\n[^]*?)\n- physics /.exec(
        description,
      ) ?? [];
    build(example, (root, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(only(root).bones.length, 6);
      assert.equal(animationOf(root)?.duration, 2);
    });
  });

  it("is as the README says", () => {
    const readme = readFileSync(
      join(import.meta.dirname, "../README.md"),
      "utf8",
    );
    const section = readme.split("### Characters:")[1] ?? "";
    const [, example = ""] = /```\n([^]*?)```/.exec(section) ?? [];
    build(example, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
      assert.ok(section.includes(`\`${said}\``), said);
    });
  });

  it("is drawn and framed over its whole motion by both viewers", () =>
    build(
      `skeleton {
    bone "a" {
        key 0 orientation 0
        key 1 orientation 0.5
        for i in 1 to 4 {
            cube { position 0 i 0 }
        }
    }
    bone "b" {
        position 0 0 5
        for i in 1 to 4 {
            cube { position i 0 0 }
        }
    }
}`,
      (root) => {
        const bounds = motionBounds(root);
        assert.ok(bounds && bounds.max.x > 4.4 && bounds.max.y > 4.4);
        const display = createModelDisplay(root);
        // The still bone's cubes are one run; the moving one's are not in it.
        assert.equal(display.stats.batches, 1);
        assert.equal(display.stats.instances, 4);
        display.dispose();
      },
    ));

  it("plays in a GLB by its bones' names, as it plays here", async () => {
    const bytes = await shapeScriptToGlb(ARM, { animation: true });
    const { scene, animations } = await new GLTFLoader().parseAsync(
      bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes).buffer,
      "",
    );
    const mixer = new THREE.AnimationMixer(scene);
    const action = mixer.clipAction(at(animations, 0));
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    build(ARM, (root) => {
      assert.equal(samplePoseClip(root)?.tracks.length, 2);
      for (const time of [0, 0.5, 1, 1.63, 2]) {
        poseModel(root, time);
        mixer.setTime(time);
        scene.updateMatrixWorld(true);
        for (const name of ["upper", "lower", "hand"]) {
          const off = placeOf(scene, name).distanceTo(placeOf(root, name));
          assert.ok(off < 1e-3, `${name} is ${off} off at ${time}`);
        }
      }
    });
    let samplesWritten = 0;
    await shapeScriptToUsdz(ARM, {
      animation: true,
      onClip: (clip) => {
        samplesWritten = clip?.samples ?? 0;
      },
    });
    assert.ok(samplesWritten > 100);
  });
});

describe("the walking robot", () => {
  const args = samples.find(({ name }) => name === "Skeleton")?.args as
    { title: string; script: string } | undefined;
  assert.ok(args);
  const { script } = args;
  const WORLD = 1.5;
  const centre = new THREE.Vector3(0, -WORLD, 0);

  it("is built without a warning, of bones that all have their place", () =>
    build(script, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const { bones } = only(root);
      assert.equal(bones.length, 18);
      assert.equal(bones.filter(({ moves }) => moves).length, 18);
      assert.equal(animationOf(root)?.duration, 8);
      assert.equal(animationOf(root)?.tracks.length, 19);
    }));

  it("ends where it began", () =>
    build(script, (root) => near(meshesAt(root, 8), meshesAt(root, 0), 1e-6)));

  it("swings each arm, and its shoulder, with the other side's leg", () =>
    build(script, (root) => {
      const ahead = (part: string) =>
        placeOf(root, `${part} left`).x - placeOf(root, `${part} right`).x;
      for (const [time, forward] of [
        [0, 1],
        [0.5, -1],
      ] as const) {
        poseModel(root, time);
        assert.ok(ahead("foot") * forward > 0.3);
        assert.ok(ahead("hand") * forward < -0.2);
        assert.ok(ahead("upper arm") * forward < 0);
      }
    }));

  it("keeps the foot it stands on still on the road, and no foot under it", () =>
    build(script, (root) => {
      const world = root.getObjectByName("world");
      assert.ok(world);
      let slip = 0;
      let under = 0;
      let both = 0;
      const before: Record<string, THREE.Vector3 | undefined> = {};
      for (let frame = 0; frame <= 480; frame++) {
        const time = frame / 60;
        poseModel(root, time);
        let down = 0;
        ["left", "right"].forEach((side, index) => {
          const name = `foot ${side}`;
          const foot = root.getObjectByName(name);
          assert.ok(foot);
          const p = (time + index / 2) % 1;
          // The sole, from its heel to its toe.
          for (let along = -0.14; along < 0.27; along += 0.02) {
            const sole = foot.localToWorld(new THREE.Vector3(along, -0.13, 0));
            const high = sole.distanceTo(centre.clone().setZ(sole.z));
            under = Math.max(under, WORLD - high);
          }
          if (p > 0.001 && p < 0.599) {
            down += 1;
            // Where the ankle and the toe are on the world that turns.
            const there = world.worldToLocal(
              foot.localToWorld(new THREE.Vector3(0.2, -0.13, 0)),
            );
            const landed = (before[name] ??= there);
            slip = Math.max(slip, there.distanceTo(landed));
          } else before[name] = undefined;
        });
        assert.ok(down >= 1, `no foot is down at ${time}`);
        if (down === 2) both += 1;
      }
      assert.ok(both > 60, "a walk has both feet down at each step");
      // (Between two readings of a formula a joint goes evenly: under a
      // thousandth of a unit at the foot, of a robot 2.6 units tall.)
      assert.ok(slip < 1e-3, `a planted foot strays ${slip} from its place`);
      assert.ok(under < 1e-3, `a foot is ${under} under the road`);
    }));

  it("is told in one line and costs a seek of its bones alone", () =>
    build(script, (root) => {
      const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
      assert.match(said, /: 18 bones, 18 with motion: hips \(thigh left \(/);
      const geometries = new Set<string>();
      root.traverse((object) => {
        const { geometry } = object as Partial<THREE.Mesh>;
        if (geometry) geometries.add(geometry.uuid);
      });
      const count = geometries.size;
      poseModel(root, 3);
      root.traverse((object) => {
        const { geometry } = object as Partial<THREE.Mesh>;
        if (geometry) assert.ok(geometries.has(geometry.uuid));
      });
      assert.equal(geometries.size, count);
    }));
});
