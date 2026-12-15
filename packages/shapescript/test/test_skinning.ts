// `skinned { … }` in a `skeleton`: one mesh bent over bones. What must hold:
// the shape at rest is the shape that was written, whatever was cut in it;
// weights are of a place and not of a triangle, so a closed mesh stays closed;
// a bend keeps its volume as well as README says; a pose is of its time
// alone; a report, an STL, a still file and a file that plays have the bent
// vertices; and no skin ever follows another's bones.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { strFromU8, unzipSync } from "three/addons/libs/fflate.module.js";
import { TOOL_DEFINITION } from "../src/core/definition";
import { samples } from "../src/core/samples";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  ShapeScriptLimitError,
} from "../src/shapescript/toThreeJS";
import {
  animationOf,
  poseModel,
  samplePoseClip,
} from "../src/shapescript/pose";
import {
  fitBlends,
  MAX_SKIN_PAINTS,
  MAX_SKIN_WORK,
  posedGeometry,
  refineSkin,
  skinBox,
  skinsOf,
  type SkinJoint,
} from "../src/shapescript/skin";
import { describeSkeletons } from "../src/shapescript/skeleton";
import { shapeReportOf } from "../src/shapescript/report";
import { disposeObject3D } from "../src/shapescript/dispose";
import { sceneToGlb, shapeScriptToGlb } from "../src/export/glb";
import { sceneToStl, shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToUsdz } from "../src/export/usdz";
import { MAX_USDZ_JOINT_SAMPLES } from "../src/export/usdzSkin";
import { createModelDisplay } from "../src/display/instancing";
import { motionReach } from "../src/display/playback";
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

const skinOf = (root: THREE.Object3D, index = 0): THREE.SkinnedMesh =>
  at(skinsOf(root), index);

/** The same numbers each run: a small generator of the test's own. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
}

/** Six times the signed volume a mesh encloses, over six. */
function volumeOf(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute("position");
  const corner = (k: number): THREE.Vector3 =>
    new THREE.Vector3().fromBufferAttribute(
      position,
      geometry.index ? geometry.index.getX(k) : k,
    );
  const corners = geometry.index?.count ?? position.count;
  let volume = 0;
  for (let k = 0; k < corners; k += 3)
    volume += corner(k).dot(corner(k + 1).cross(corner(k + 2)));
  return volume / 6;
}

/** Edges that do not meet exactly one other the other way round, vertices
 *  being one where their places are the same to a hundred-thousandth: three's
 *  own round shapes meet themselves no nearer than a rounding. */
function openEdges(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute("position");
  const ids = new Map<string, number>();
  const idOf = (v: number): number => {
    // (Adding 0 makes -0 the 0 it is.)
    const key = [position.getX(v), position.getY(v), position.getZ(v)]
      .map((each) => Math.round(each * 1e5) + 0)
      .join(",");
    const id = ids.get(key) ?? ids.size;
    ids.set(key, id);
    return id;
  };
  const edges = new Map<string, number>();
  const corners = geometry.index?.count ?? position.count;
  const vertex = (k: number): number =>
    idOf(geometry.index ? geometry.index.getX(k) : k);
  for (let k = 0; k < corners; k += 3) {
    const face = [vertex(k), vertex(k + 1), vertex(k + 2)];
    if (new Set(face).size < 3) continue;
    for (let side = 0; side < 3; side++) {
      const [a, b] = [at(face, side), at(face, (side + 1) % 3)];
      const key = a < b ? `${a}/${b}` : `${b}/${a}`;
      edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  }
  return [...edges.values()].filter((count) => count !== 0).length;
}

/** An arm of one mesh, bent at its elbow by `turn` half-turns over a second. */
const arm = (
  turn: string,
  shape = `cylinder {
            position 0 1 0
            size 0.4 2 0.4
        }`,
  lines = "",
): string => `skeleton {
    bone "upper" {
        bone "lower" {
            position 0 1 0
            key 0 orientation 0
            key 1 orientation ${turn}
        }
    }
    skinned {
        ${lines}
        ${shape}
    }
}`;

describe("a skinned mesh", () => {
  it("is the shape that was written while its bones rest", () => {
    for (const shape of [
      "cylinder { position 0 1 0 size 0.4 2 0.4 }".replace(" size", "\nsize"),
      "cube {\nposition 0 1 0\nsize 0.4 2 0.4\n}",
      "tube {\npoint 0 0 0 radius 0.2\npoint 0 2 0 radius 0.1\n}",
    ]) {
      const plain = build(shape, (root) => {
        const report = shapeReportOf(root);
        return { size: report.size, volume: 0 };
      });
      build(arm("0.5", shape), (root, warnings) => {
        assert.deepEqual(warnings, []);
        const skin = skinOf(root);
        const size = shapeReportOf(root).size ?? [0, 0, 0];
        size.forEach((value, axis) =>
          assert.ok(Math.abs(value - at(plain.size ?? [], axis)) < 1e-6),
        );
        assert.equal(openEdges(posedGeometry(skin)), 0, shape);
        const { added } = at(
          at(sceneInfoOf(root).skeletons ?? [], 0).skins ?? [],
          0,
        );
        assert.ok(added > 0, "a straight shape is cut where it bends");
      });
    }
  });

  it("follows the bone before its joint, and the one after, rigidly beyond the bend", () =>
    build(arm("0.5", undefined, "blend 0.25"), (root) => {
      const skin = skinOf(root);
      const rest = skin.geometry.getAttribute("position");
      poseModel(root, 1);
      const bone = root.getObjectByName("lower");
      assert.ok(bone);
      const turned = new THREE.Vector3();
      const own = new THREE.Vector3();
      let [below, above] = [0, 0];
      for (let v = 0; v < rest.count; v++) {
        own.fromBufferAttribute(rest, v);
        skin.getVertexPosition(v, turned);
        if (own.y < 0.749) {
          below++;
          assert.ok(turned.distanceTo(own) < 1e-6);
        } else if (own.y > 1.251) {
          above++;
          own.y -= 1;
          bone.localToWorld(own);
          assert.ok(turned.distanceTo(own) < 1e-6);
        }
      }
      assert.ok(below > 0 && above > 0);
    }));

  it("has four weights a vertex that add up to one, the same in one place", () =>
    build(arm("0.5", "cube {\nposition 0 1 0\nsize 0.4 2 0.4\n}"), (root) => {
      const { geometry } = skinOf(root);
      const position = geometry.getAttribute("position");
      const index = geometry.getAttribute("skinIndex");
      const weight = geometry.getAttribute("skinWeight");
      const seen = new Map<string, string>();
      for (let v = 0; v < position.count; v++) {
        const four = [0, 1, 2, 3].map((k) => weight.getComponent(v, k));
        assert.ok(four.every((each) => each >= 0 && each <= 1));
        assert.ok(
          Math.abs(four.reduce((sum, each) => sum + each, 0) - 1) < 2e-7,
        );
        const place = [0, 1, 2].map((k) => position.getComponent(v, k) + 0);
        const said = JSON.stringify([
          four,
          [0, 1, 2, 3].map((k) => index.getComponent(v, k)),
        ]);
        const before = seen.get(place.join());
        assert.ok(before === undefined || before === said);
        seen.set(place.join(), said);
      }
      assert.ok(seen.size < position.count, "a cube has corners that repeat");
    }));

  it("stays closed however it bends and twists", () => {
    for (const turn of ["0.5", "-0.9", "0 0.5", "0.3 0.4 0.2"])
      for (const shape of [
        undefined,
        "cube {\nposition 0 1 0\nsize 0.4 2 0.4\n}",
        "smoothUnion {\nblend 0.2\ncapsule 0 0 0 0 2 0 radius 0.2\nball 0.2 1 0 radius 0.25\n}",
      ])
        build(arm(turn, shape), (root) => {
          poseModel(root, 0.8);
          assert.equal(openEdges(posedGeometry(skinOf(root))), 0);
        });
  });
});

/** A round arm bent at one joint, with the half joint and without: the share
 *  of its volume at rest it has then, and how thin it is at its thinnest, as
 *  a share of its radius, at the joint's own ring. */
function bent(
  quaternion: THREE.Quaternion,
  halves: boolean,
): { volume: number; ring: number; normals: number } {
  const radius = 0.2;
  const cylinder = new THREE.CylinderGeometry(radius, radius, 2, 48, 1);
  cylinder.translate(0, 1, 0);
  const place = (y: number) => new THREE.Vector3(0, y, 0);
  const joints: SkinJoint[] = [
    { place: place(0), segments: [[place(0), place(1)]], most: 0.5 },
    {
      parent: 0,
      place: place(1),
      segments: [[place(1), place(1.5)]],
      most: 0.5,
    },
  ];
  fitBlends(joints, [cylinder], () => undefined);
  assert.ok(Math.abs((at(joints, 1).blend ?? 0) - radius) < 1e-3);
  const geometry = refineSkin(
    cylinder,
    joints,
    [],
    () => undefined,
    () => undefined,
    halves,
  );
  const bones = [0, 1, 2, 3].map(() => new THREE.Object3D());
  at(bones, 1).position.set(0, 1, 0);
  at(bones, 3).position.set(0, 1, 0);
  const inverses = [0, -1, 0, -1].map((y) =>
    new THREE.Matrix4().makeTranslation(0, y, 0),
  );
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.bind(
    new THREE.Skeleton(bones as THREE.Bone[], inverses),
    new THREE.Matrix4(),
  );
  at(bones, 1).quaternion.copy(quaternion);
  at(bones, 3).quaternion.slerp(quaternion, 0.5);
  for (const bone of bones) bone.updateMatrixWorld(true);
  const posed = posedGeometry(mesh);
  const places = posed.getAttribute("position");
  const rest = geometry.getAttribute("position");
  let ring = Infinity;
  for (let v = 0; v < rest.count; v++)
    if (
      Math.abs(rest.getY(v) - 1) < 1e-6 &&
      Math.hypot(rest.getX(v), rest.getZ(v)) > radius * 0.9999
    )
      ring = Math.min(
        ring,
        new THREE.Vector3()
          .fromBufferAttribute(places, v)
          .distanceTo(place(1)) / radius,
      );
  // How far the normals are from the faces', over the side of it.
  const normal = posed.getAttribute("normal");
  const index = posed.index;
  assert.ok(index);
  let [turn, area] = [0, 0];
  for (let k = 0; k < index.count; k += 3) {
    const [a, b, c] = [0, 1, 2].map((m) => index.getX(k + m)) as [
      number,
      number,
      number,
    ];
    const [p, q, r] = [a, b, c].map((v) =>
      new THREE.Vector3().fromBufferAttribute(places, v),
    ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const face = q.sub(p).cross(r.sub(p));
    const size = face.length();
    if (size < 1e-9) continue;
    const mean = new THREE.Vector3();
    for (const v of [a, b, c])
      mean.add(new THREE.Vector3().fromBufferAttribute(normal, v));
    assert.ok(mean.length() > 0.5);
    turn += mean.angleTo(face) * size;
    area += size;
  }
  return {
    volume: volumeOf(posed) / volumeOf(geometry),
    ring,
    normals: THREE.MathUtils.radToDeg(turn / area),
  };
}

describe("the volume of a bend", () => {
  const roll = (turns: number) =>
    new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, 1),
      turns * Math.PI,
    );
  const twist = (turns: number) =>
    new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      turns * Math.PI,
    );

  it("is kept at the joint itself by the half joint, where two bones alone lose it", () => {
    // Two bones alone: the cosine of half the turn.
    assert.ok(Math.abs(bent(twist(0.5), false).ring - Math.SQRT1_2) < 1e-3);
    assert.ok(bent(twist(0.999), false).ring < 0.01);
    for (const turn of [twist(0.5), twist(0.999), roll(0.5), roll(0.75)])
      assert.ok(Math.abs(bent(turn, true).ring - 1) < 1e-3);
  });

  it("is what README says of a whole arm, and better than without", () => {
    for (const [turn, least] of [
      [roll(0.25), 0.99],
      [roll(0.5), 0.97],
      [roll(0.75), 0.93],
      [twist(0.5), 0.97],
      [twist(0.999), 0.89],
    ] as const) {
      const [kept, without] = [bent(turn, true), bent(turn, false)];
      assert.ok(
        kept.volume >= least && kept.volume <= 1.01,
        `${kept.volume}, not ${least}`,
      );
      assert.ok(Math.abs(1 - kept.volume) <= Math.abs(1 - without.volume));
    }
  });

  it("turns its normals with it", () => {
    for (const turn of [roll(0.25), roll(0.5), twist(0.5)])
      assert.ok(bent(turn, true).normals < 6, String(bent(turn, true).normals));
  });
});

describe("a skin's pose", () => {
  const FIGURE = `skeleton {
    duration 2
    bone "root" {
        motion position 0 sin(time * pi) / 4 0
        bone "mid" {
            position 0 1 0
            motion orientation sin(time * pi) / 3 time / 4
            bone "tip" {
                position 0 1 0
                motion orientation 0 0 sin(time * pi) / 3
            }
        }
    }
    skinned {
        tube {
            point 0 0 0 radius 0.3
            point 0 3 0 radius 0.1
        }
    }
}`;

  it("is of its time alone, in whatever order it is reached", () =>
    build(FIGURE, (root) => {
      const skin = skinOf(root);
      const read = (time: number): Float32Array => {
        poseModel(root, time);
        return posedGeometry(skin).getAttribute("position")
          .array as Float32Array;
      };
      const times = [0, 0.3, 0.71, 1, 1.5, 2];
      const first = times.map((time) => read(time).slice());
      const random = sequence(7);
      for (let i = 0; i < 60; i++) {
        const index = Math.floor(random() * times.length);
        assert.deepEqual(read(at(times, index)), at(first, index));
      }
    }));

  it("is what three.js itself bends it to, and inside the box it is said to be in", () =>
    build(FIGURE, (root) => {
      const skin = skinOf(root);
      const point = new THREE.Vector3();
      for (const time of [0, 0.5, 1.2]) {
        poseModel(root, time);
        const places = posedGeometry(skin).getAttribute("position");
        const box = skinBox(skin, new THREE.Box3()).expandByScalar(1e-6);
        for (let v = 0; v < places.count; v += 7) {
          skin.getVertexPosition(v, point);
          assert.ok(
            point.distanceTo(
              new THREE.Vector3().fromBufferAttribute(places, v),
            ) < 1e-6,
          );
          assert.ok(box.containsPoint(point.applyMatrix4(skin.matrixWorld)));
        }
      }
    }));

  it("is measured as it stands by the report, the bounds and the viewers' tree", () =>
    build(
      `${FIGURE}\ncube { position 4 0 0 }\ncube { position 6 0 0 }`,
      (root) => {
        const exact = (time: number): THREE.Box3 => {
          poseModel(root, time);
          return new THREE.Box3().setFromObject(root);
        };
        const start = exact(0);
        const later = exact(0.5);
        assert.ok(Math.abs(start.max.y - later.max.y) > 0.1);
        assert.deepEqual(exact(0), start);
        const reach = motionReach(root, 0);
        assert.ok(reach?.room.containsBox(later));
        // Two cubes are drawn as one run, so the skin is drawn by a stand-in.
        const display = createModelDisplay(root);
        assert.notEqual(display.object, root);
        const drawn = skinOf(display.object);
        poseModel(root, 0.5);
        display.sync();
        const box = new THREE.Box3().setFromObject(drawn);
        const wanted = new THREE.Box3().setFromObject(skinOf(root));
        assert.ok(box.max.distanceTo(wanted.max) < 1e-6);
        assert.ok(box.min.distanceTo(wanted.min) < 1e-6);
        display.dispose();
      },
    ));

  it("bends with an `ik`, whose half joints go half as far", () =>
    build(
      `skeleton {
    bone "hips" {
        position 0 2 0
        key 0 position 0 0 0
        key 1 position 0 -0.5 0
        bone "thigh" {
            bone "shin" {
                position 0.01 -1 0
                bone "foot" {
                    position -0.01 -1 0
                }
            }
        }
    }
    ik "foot" {
        pole 1 0 0
        lock 0 1 position 0 0 0
    }
    skinned {
        bones "thigh" "shin"
        tube {
            point 0 2 0 radius 0.2
            point 0.01 1 0 radius 0.15
            point 0 0 0 radius 0.1
        }
    }
}`,
      (root) => {
        poseModel(root, 1);
        const turn = (name: string): number => {
          const object = root.getObjectByName(name);
          assert.ok(object);
          return 2 * Math.acos(Math.min(1, Math.abs(object.quaternion.w)));
        };
        assert.ok(turn("shin") > 0.5);
        assert.ok(Math.abs(turn("shin (half)") - turn("shin") / 2) < 1e-9);
        // The sole is where the foot is held.
        const box = new THREE.Box3().setFromObject(skinOf(root));
        assert.ok(Math.abs(box.min.y) < 0.08, String(box.min.y));
      },
    ));
});

describe("how a skin follows its bones", () => {
  const weightAt = (
    root: THREE.Object3D,
    name: string,
    place: [number, number, number],
  ): number => {
    const { geometry, skeleton } = skinOf(root);
    const position = geometry.getAttribute("position");
    const point = new THREE.Vector3();
    const wanted = new THREE.Vector3(...place);
    let best = 0;
    let least = Infinity;
    for (let v = 0; v < position.count; v++) {
      const far = point.fromBufferAttribute(position, v).distanceTo(wanted);
      if (far < least) [least, best] = [far, v];
    }
    let weight = 0;
    for (let k = 0; k < 4; k++)
      if (
        at(
          skeleton.bones,
          geometry.getAttribute("skinIndex").getComponent(best, k),
        ).name === name
      )
        weight += geometry.getAttribute("skinWeight").getComponent(best, k);
    return weight;
  };

  it("takes a `blend` for every joint and one for one, 0 for a hard fold", () => {
    const bends = (lines: string): number[] =>
      build(arm("0.5", undefined, lines), (root) =>
        (at(sceneInfoOf(root).skeletons ?? [], 0).skins ?? []).flatMap((skin) =>
          skin.bends.map(({ blend }) => blend),
        ),
      );
    assert.ok(Math.abs(at(bends(""), 0) - 0.2) < 0.01, "the arm's own radius");
    assert.deepEqual(bends("blend 0.3"), [0.3]);
    assert.deepEqual(bends('blend "low" "er" 0.1\n        blend 0.3'), [0.1]);
    build(arm("0.5", undefined, "blend 0"), (root) => {
      assert.equal(skinOf(root).skeleton.bones.length, 2);
      const weights = skinOf(root).geometry.getAttribute("skinWeight");
      for (let v = 0; v < weights.count; v++) assert.equal(weights.getX(v), 1);
    });
  });

  it("takes a `weight` for what is in a ball, less toward its edge", () => {
    const line = (amount: string) =>
      `weight "upper" position 0.2 1.8 0 radius 0.3${amount}`;
    build(arm("0.5", undefined, ""), (root) =>
      assert.equal(weightAt(root, "upper", [0.2, 2, 0]), 0),
    );
    build(arm("0.5", undefined, line("")), (root) => {
      const top = weightAt(root, "upper", [0.2, 2, 0]);
      assert.ok(top > 0.5 && top < 1, String(top));
      assert.equal(weightAt(root, "upper", [-0.2, 2, 0]), 0);
    });
    build(arm("0.5", undefined, line(" amount 0.5")), (root) => {
      const top = weightAt(root, "upper", [0.2, 2, 0]);
      assert.ok(top > 0.25 && top <= 0.5, String(top));
    });
  });

  it("follows only the `bones` it names, and those between them", () => {
    const chain = (lines: string) => `skeleton {
    bone "a" {
        key 0 orientation 0
        key 1 orientation 0.1
        bone "b" {
            position 0 1 0
            key 0 orientation 0
            key 1 orientation 0.1
            bone "c" {
                position 0 1 0
                key 0 orientation 0
                key 1 orientation 0.1
            }
        }
    }
    bone "far" {
        position 0.3 1.5 0
        key 0 orientation 0
        key 1 orientation 0.5
    }
    skinned {
        ${lines}
        cylinder {
            position 0 1.5 0
            size 0.4 3 0.4
        }
    }
}`;
    const names = (lines: string): string[] =>
      build(chain(lines), (root) =>
        skinOf(root).skeleton.bones.map(({ name }) => name),
      );
    assert.ok(names("").includes("far"));
    assert.deepEqual(names('bones "a" "c"'), [
      "a",
      "b",
      "c",
      "b (half)",
      "c (half)",
    ]);
    const said = build(chain('bones "a" "b"'), (root) =>
      describeSkeletons(sceneInfoOf(root).skeletons ?? []),
    );
    assert.match(
      said,
      /Skinned: line 21, \d+ vertices \(\d+ added to bend\), bends at b \(blend 0\.2\)\./,
    );
  });

  it("may have its lines from a loop, and stand before its bones", () =>
    build(
      `skeleton {
    skinned {
        for i in 1 to 3 {
            blend "link " i 0.05 * i
        }
        cylinder {
            position 0 2 0
            size 0.2 4 0.2
        }
    }
    bone "link 0" {
        bone "link 1" {
            position 0 1 0
            key 0 orientation 0
            key 1 orientation 0.2
            bone "link 2" {
                position 0 1 0
                key 0 orientation 0
                key 1 orientation 0.2
                bone "link 3" {
                    position 0 1 0
                    key 0 orientation 0
                    key 1 orientation 0.2
                }
            }
        }
    }
}`,
      (root, warnings) => {
        assert.deepEqual(warnings, []);
        const { bends } = at(
          at(sceneInfoOf(root).skeletons ?? [], 0).skins ?? [],
          0,
        );
        assert.deepEqual(
          bends.map(({ blend }) => Number(blend.toFixed(6))),
          [0.05, 0.1, 0.15],
        );
      },
    ));
});

describe("skins beside one another", () => {
  const WORM = `define worm {
    option turn 0.5
    skeleton {
        bone "tail" {
            bone "head" {
                position 0 1 0
                key 0 orientation 0
                key 1 orientation turn
            }
        }
        skinned {
            cylinder {
                position 0 1 0
                size 0.4 2 0.4
            }
        }
    }
}
`;

  it("each follow their own bones, at their own place", () => {
    const alone = build(`${WORM}worm { turn 0.25 }`, (root) => {
      poseModel(root, 1);
      return posedGeometry(skinOf(root)).getAttribute("position").array;
    });
    build(
      `${WORM}worm { turn 0.25 }\ntranslate 3 0 0\nscale 2\nworm { turn -0.5 }`,
      (root) => {
        const [first, second] = [skinOf(root, 0), skinOf(root, 1)];
        assert.notEqual(first.skeleton, second.skeleton);
        for (const bone of first.skeleton.bones)
          assert.ok(!second.skeleton.bones.includes(bone));
        poseModel(root, 1);
        assert.deepEqual(
          posedGeometry(first).getAttribute("position").array,
          alone,
        );
        // Turned the other way, twice the size, and three along.
        const box = new THREE.Box3().setFromObject(second);
        assert.ok(box.min.x < 3 - 1.9 || box.max.x > 3 + 1.9);
        assert.ok(new THREE.Box3().setFromObject(first).max.x < 1.5);
      },
    );
  });

  it("have files of their own: an export neither moves the model nor borrows its bones", async () => {
    const root = astToThreeJS(
      parseShapeScript(`${WORM}worm\nworm { position 3 0 0 }`),
    );
    try {
      poseModel(root, 0.4);
      const skin = skinOf(root);
      const before = posedGeometry(skin).getAttribute("position").array;
      const clip = samplePoseClip(root);
      assert.ok(clip);
      await Promise.all([
        sceneToGlb(root, { clip }),
        sceneToGlb(root),
        sceneToStl(root),
      ]);
      root.updateMatrixWorld(true);
      assert.equal(skinOf(root), skin);
      assert.deepEqual(
        posedGeometry(skin).getAttribute("position").array,
        before,
      );
      assert.ok(skin.geometry.hasAttribute("skinWeight"));
    } finally {
      disposeObject3D(root);
    }
  });
});

/** The triangles of a binary STL, nine numbers each. */
function stlTriangles(file: Uint8Array): number[][] {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  return Array.from({ length: view.getUint32(80, true) }, (_, face) =>
    Array.from({ length: 9 }, (__, k) =>
      view.getFloat32(84 + face * 50 + 12 + k * 4, true),
    ),
  );
}

const boxOfStl = (file: Uint8Array): THREE.Box3 => {
  const box = new THREE.Box3();
  for (const face of stlTriangles(file))
    for (let k = 0; k < 9; k += 3)
      box.expandByPoint(
        new THREE.Vector3(at(face, k), at(face, k + 1), at(face, k + 2)),
      );
  return box;
};

const loadGlb = (file: Uint8Array<ArrayBuffer>) =>
  new GLTFLoader().parseAsync(file.buffer, "");

const ARM = arm("0.5");

describe("a file of a skinned model", () => {
  const wanted = (time: number): THREE.Box3 =>
    build(ARM, (root) => {
      poseModel(root, time);
      return new THREE.Box3().setFromObject(root, true);
    });
  const near = (seen: THREE.Box3, expected: THREE.Box3, by = 1e-5): void => {
    assert.ok(
      seen.min.distanceTo(expected.min) < by &&
        seen.max.distanceTo(expected.max) < by,
      `${JSON.stringify(seen)}, not ${JSON.stringify(expected)}`,
    );
  };

  it("is an STL of the bent mesh", async () => {
    near(boxOfStl(await shapeScriptToStl(ARM, { time: 1 })), wanted(1));
    near(boxOfStl(await shapeScriptToStl(ARM)), wanted(0));
  });

  it("is a still GLB of the bent mesh, with no skin", async () => {
    const { scene } = await loadGlb(await shapeScriptToGlb(ARM, { time: 1 }));
    assert.equal(skinsOf(scene).length, 0);
    scene.updateMatrixWorld(true);
    near(new THREE.Box3().setFromObject(scene, true), wanted(1));
  });

  it("is a GLB with a skin that plays as the model does", async () => {
    const { scene, animations } = await loadGlb(
      await shapeScriptToGlb(ARM, { animation: true }),
    );
    assert.equal(skinsOf(scene).length, 1);
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(at(animations, 0)).play();
    for (const time of [0, 0.25, 0.6, 0.99]) {
      mixer.setTime(time);
      scene.updateMatrixWorld(true);
      near(new THREE.Box3().setFromObject(scene, true), wanted(time), 1e-3);
    }
  });

  it("is a USDZ with a skeleton that plays, and a still one without", async () => {
    const files = unzipSync(await shapeScriptToUsdz(ARM, { animation: true }));
    const text = strFromU8(at([files["model.usda"] as Uint8Array], 0));
    for (const said of [
      'def SkelRoot "Scene"',
      'def Skeleton "Skeleton"',
      'def SkelAnimation "Motion"',
      "rel skel:skeleton = <../Skeleton>",
      "elementSize = 4",
      "quatf[] rotations.timeSamples",
    ])
      assert.ok(text.includes(said), said);
    const still = unzipSync(await shapeScriptToUsdz(ARM, { time: 1 }));
    assert.ok(
      !strFromU8(at([still["model.usda"] as Uint8Array], 0)).includes("Skel"),
    );
  });

  it("has the bent vertices where USD's own rules put them", async () => {
    // A figure away from the origin, turned and sized, over a child bone that
    // moves as well as turns.
    const script = `translate 2 0.5 0
rotate 0 0.2
scale 1.5
${ARM.replace("key 1 orientation 0.5", "key 1 position 0.1 0.2 0 orientation 0.3 0.2 0.1")}`;
    const files = unzipSync(
      await shapeScriptToUsdz(script, { animation: true }),
    );
    const text = strFromU8(at([files["model.usda"] as Uint8Array], 0));
    const read = <T>(from: string, after: RegExp): T[] => {
      const found = after.exec(from);
      assert.ok(found, String(after));
      return JSON.parse(
        `[${at(found, 1).replaceAll("(", "[").replaceAll(")", "]").replace(/,\s*$/, "")}]`,
      ) as T[];
    };
    const joints = read<string>(text, /def Skeleton[^]*?joints = \[(.*?)\]\n/);
    const binds = read<number[][]>(text, /bindTransforms = \[(.*?)\]\n/);
    const frame = (block: RegExp, code: number): number[][] => {
      const found = block.exec(text);
      assert.ok(found);
      return read<number[]>(
        at(found, 1),
        new RegExp(`(?:^|\\n)${code}: \\[(.*?)\\],`),
      );
    };
    const indices = read<number>(text, /jointIndices = \[(.*?)\]/);
    const weights = read<number>(text, /jointWeights = \[(.*?)\]/);
    const matrix = (rows: number[][]) =>
      // (USD writes a matrix's rows; three keeps its columns, the transpose.)
      new THREE.Matrix4().fromArray(rows.flat());
    const root = astToThreeJS(parseShapeScript(script));
    try {
      const skin = skinOf(root);
      const rest = skin.geometry.getAttribute("position");
      assert.equal(indices.length, rest.count * 4);
      assert.equal(weights.length, rest.count * 4);
      for (const [time, code] of [
        [0, 0],
        [1, 60],
      ] as const) {
        poseModel(root, time);
        const moved = frame(/translations\.timeSamples = \{([^]*?)\n\}/, code);
        const turned = frame(/rotations\.timeSamples = \{([^]*?)\n\}/, code);
        const sized = frame(/scales\.timeSamples = \{([^]*?)\n\}/, code);
        const placed: THREE.Matrix4[] = [];
        joints.forEach((joint, k) => {
          const [w = 1, x = 0, y = 0, z = 0] = at(turned, k);
          const local = new THREE.Matrix4().compose(
            new THREE.Vector3().fromArray(at(moved, k)),
            new THREE.Quaternion(x, y, z, w),
            new THREE.Vector3().fromArray(at(sized, k)),
          );
          const parent = joints.indexOf(joint.slice(0, joint.lastIndexOf("/")));
          placed.push(
            joint.includes("/")
              ? at(placed, parent).clone().multiply(local)
              : local,
          );
        });
        const skinning = placed.map((each, k) =>
          each.clone().multiply(matrix(at(binds, k)).invert()),
        );
        const places = posedGeometry(skin).getAttribute("position");
        for (let v = 0; v < rest.count; v++) {
          const sum = new THREE.Vector3();
          for (let k = v * 4; k < v * 4 + 4; k++)
            sum.addScaledVector(
              new THREE.Vector3()
                .fromBufferAttribute(rest, v)
                .applyMatrix4(at(skinning, at(indices, k))),
              at(weights, k),
            );
          assert.ok(
            sum.distanceTo(new THREE.Vector3().fromBufferAttribute(places, v)) <
              1e-5,
          );
        }
      }
    } finally {
      disposeObject3D(root);
    }
  });

  it("is read as at time 0 by a boolean or a `scatter` around it", () => {
    const bentFrom = ARM.replace(
      "key 0 orientation 0",
      "key 0 orientation 0.5",
    ).replace("key 1 orientation 0.5", "key 1 orientation 0");
    const straight = build(bentFrom, (root) => {
      poseModel(root, 0);
      return new THREE.Box3().setFromObject(root, true);
    });
    build(`union {\n${bentFrom}\n}`, (root, warnings) => {
      assert.equal(skinsOf(root).length, 0);
      near(new THREE.Box3().setFromObject(root, true), straight, 1e-4);
      assert.ok(warnings.some((each) => each.includes("does not move")));
    });
  });
});

describe("what a `skinned` is refused, or warned of", () => {
  const within = (lines: string) => `skeleton {
    bone "a" {
        bone "b" {
            position 0 1 0
            key 0 orientation 0
            key 1 orientation 0.5
        }
    }
    ${lines}
}`;
  const CUBE = "cube { size 0.4 2 0.4 }";

  it("says where it goes, and what may be in it", () => {
    refused("skinned {\ncube\n}", /`skinned` \(line 1\) is of a `skeleton/);
    refused(
      'skeleton {\nbone "a" {\nskinned {\ncube\n}\n}\n}',
      /`skinned` \(line 3\) is inside a `bone`/,
    );
    refused(within('skinned {\nbone "c" {\n}\n}'), /inside a `skinned`/);
    refused(within("skinned {\n}"), /has nothing to bend/);
    refused(
      within("skinned {\npath {\npoint 0 0\npoint 1 1\n}\n}"),
      /drew a line/,
    );
    refused(within(`union {\nskinned {\n${CUBE}\n}\n}`), /one shape/);
  });

  it("says which line is wrong", () => {
    const line = (text: string) => within(`skinned {\n${text}\n${CUBE}\n}`);
    refused(
      line('bones "x"'),
      /line 10\) names no bone .* "x", which has "a", "b"/,
    );
    refused(line('blend "x" 1'), /`blend` \(line 10\) names no bone/);
    refused(line("blend -1"), /line 10\) needs its length to be a number of 0/);
    refused(line("blend"), /./);
    refused(line('weight "b" radius 1'), /line 10.*needs the bone's name/);
    refused(
      line('weight "b" position 0 0 0 radius 0'),
      /needs a `radius` above 0/,
    );
    refused(
      line('weight "b" position 0 0 0 radius 1 amount 2'),
      /`amount` from 0 to 1/,
    );
    refused(
      line('bones "b"\nweight "a" position 0 0 0 radius 1'),
      /not among the `skinned`'s `bones`/,
    );
    refused(
      within(`skinned {\nunion {\nblend 1\n${CUBE}\n}\n}`),
      /`blend` \(line 11\) is inside a block that makes a shape/,
    );
  });

  it("warns of a skin that cannot bend, or bends too far", () => {
    const warned = (script: string, why: RegExp) =>
      build(script, (_, warnings) =>
        assert.ok(
          warnings.some((each) => why.test(each)),
          warnings.join("\n"),
        ),
      );
    warned(
      `skeleton {\nbone "a" {\n}\nskinned {\n${CUBE}\n}\n}`,
      /does not bend: none of the bones/,
    );
    warned(
      within("skinned {\ncube {\nposition 0 -2 0\nsize 0.2\n}\n}"),
      /bends at no joint/,
    );
    warned(arm("0 1.2"), /more than a half-turn at "lower"/);
    warned(arm("0.5", undefined, 'blend "upper" 1'), /says nothing here/);
  });

  it("counts its work before it is done", () => {
    const many = `skinned {
        for i in 0 to 60 {
            sphere {
                detail 128
                position 0 i / 30 0
            }
        }
    }`;
    const bones = `for i in 1 to 60 {
        bone "x" i {
            position i 0 0
        }
    }
    ${many}`;
    assert.throws(
      () => build(within(bones), () => undefined),
      (error: unknown) =>
        error instanceof ShapeScriptLimitError &&
        error.message.includes(String(MAX_SKIN_WORK)),
    );
    const paints = `for i in 0 to ${MAX_SKIN_PAINTS} {
            weight "b" position 0 0 0 radius 1
        }`;
    refused(
      within(`skinned {\n${paints}\n${CUBE}\n}`),
      /more than 256 `weight` lines/,
    );
    assert.throws(() => {
      const root = astToThreeJS(parseShapeScript(arm("0.5")), {
        maxVertices: 220,
      });
      disposeObject3D(root);
    }, /exceeds 220 vertices: its shapes take \d+ or more cut where they bend/);
    assert.ok(MAX_USDZ_JOINT_SAMPLES > 65_536);
  });
});

describe("the elephant", () => {
  const script = String(
    samples.find(({ name }) => name === "Skinning")?.args.script,
  );

  it("is one closed mesh, with its feet on the drum and nothing to warn of", () =>
    build(script, (root, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(skinsOf(root).length, 1);
      const skin = skinOf(root);
      const foot = root.getObjectByName("foot back left");
      assert.ok(foot);
      for (const time of [0, 1.1, 2.1, 4, 5.9, 8]) {
        poseModel(root, time);
        const posed = posedGeometry(skin);
        assert.equal(openEdges(posed), 0);
        // The sole, a hair under the drum's top at 0 (its height is 2).
        const box = new THREE.Box3();
        const near = foot.getWorldPosition(new THREE.Vector3());
        const places = posed.getAttribute("position");
        const point = new THREE.Vector3();
        for (let v = 0; v < places.count; v++) {
          point.fromBufferAttribute(places, v).applyMatrix4(skin.matrixWorld);
          if (point.distanceTo(near) < 0.16) box.expandByPoint(point);
        }
        assert.ok(Math.abs(box.min.y) < 0.03, `${box.min.y} at ${time}`);
      }
    }));

  it("bends every vertex in its GLB as it does here", async () => {
    const { scene, animations } = await loadGlb(
      await shapeScriptToGlb(script, { animation: true }),
    );
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(at(animations, 0)).play();
    const root = astToThreeJS(parseShapeScript(script));
    try {
      const places = (from: THREE.Object3D): THREE.Vector3[] =>
        skinsOf(from).flatMap((skin) => {
          const position = posedGeometry(skin).getAttribute("position");
          return Array.from({ length: position.count }, (_, v) =>
            new THREE.Vector3()
              .fromBufferAttribute(position, v)
              .applyMatrix4(skin.matrixWorld),
          );
        });
      for (const time of [0.5, 2.1, 4, 6.3]) {
        mixer.setTime(time);
        scene.updateMatrixWorld(true);
        poseModel(root, time);
        // (A material each in a GLB: the same corners, in another order.)
        const [read, own] = [places(scene), places(root)];
        const cells = new Set(
          own.map(({ x, y, z }) =>
            [x, y, z].map((each) => Math.round(each * 200)).join(),
          ),
        );
        let lost = 0;
        for (const { x, y, z } of read) {
          const found = [-1, 0, 1].some((i) =>
            [-1, 0, 1].some((j) =>
              [-1, 0, 1].some((k) =>
                cells.has(
                  [
                    Math.round(x * 200) + i,
                    Math.round(y * 200) + j,
                    Math.round(z * 200) + k,
                  ].join(),
                ),
              ),
            ),
          );
          if (!found) lost++;
        }
        assert.ok(read.length >= own.length * 0.9);
        assert.equal(lost, 0, `at ${time}`);
      }
    } finally {
      disposeObject3D(root);
    }
  });
});

describe("what is written of skins", () => {
  it("is as the README and the guide say", () => {
    const readme = readFileSync(
      join(import.meta.dirname, "../README.md"),
      "utf8",
    );
    const section = readme.split("### One mesh over many bones")[1] ?? "";
    const [, example = ""] = /```\n([^]*?)```/.exec(section) ?? [];
    build(example, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const said = describeSkeletons(sceneInfoOf(root).skeletons ?? []);
      assert.ok(section.includes(`\`${said}\``), said);
    });
    const { description } = TOOL_DEFINITION.parameters.properties.script;
    const [, guide = ""] =
      /\n- skinned [^]*?\n( {2}skeleton \{[^]*?)\n- physics /.exec(
        description,
      ) ?? [];
    build(guide, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const { bends } = at(
        at(sceneInfoOf(root).skeletons ?? [], 0).skins ?? [],
        0,
      );
      assert.equal(bends.length, 2);
      assert.equal(openEdges(posedGeometry(skinOf(root))), 0);
    });
  });
});

describe("a script from before", () => {
  it("keeps its own `skinned`, `bones`, `blend` and `weight`", () => {
    const size = (script: string) =>
      build(script, (root) => shapeReportOf(root).size);
    assert.deepEqual(
      size("define skinned {\ncube { size 2 }\n}\nskinned { position 1 0 0 }"),
      [2, 2, 2],
    );
    assert.deepEqual(
      size("define weight 3\ndefine bones 1\ncube { size weight bones 1 }"),
      [3, 1, 1],
    );
  });

  it("has no half joints and no skinned mesh without a `skinned`", () =>
    build(
      'skeleton {\nbone "a" {\nkey 0 orientation 0\nkey 1 orientation 1\ncube\n}\n}',
      (root) => {
        assert.equal(skinsOf(root).length, 0);
        assert.equal(animationOf(root)?.tracks.length, 1);
        assert.equal(at(sceneInfoOf(root).skeletons ?? [], 0).skins, undefined);
      },
    ));
});
