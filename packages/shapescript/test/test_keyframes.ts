// `animate { key t … }`: a group placed by its keys at their times, and the
// one evaluator that stands a model at a time (`pose.ts`). The time first:
// its bounds. Then what a pose is between keys, how a block carries the ones
// inside it, that a time gives the same pose however it is reached, and that
// a model is built standing at time 0, where every export reads it. Last,
// what is refused and why, what a script without the block keeps, and the
// lamp sample.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import {
  animationOf,
  clampPoseTime,
  poseModel,
  seekPose,
} from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { sceneToStl } from "../src/export/stl";
import { sceneToGlb } from "../src/export/glb";
import { samples } from "../src/core/samples";
import { TOOL_DEFINITION } from "../src/core/definition";
import { at } from "../src/shapescript/at";

/** A script's model, read and then released. */
function build<T>(
  script: string,
  read: (root: THREE.Group, warnings: string[]) => T,
  options: ConversionOptions = {},
): T {
  const root = astToThreeJS(parseShapeScript(script), options);
  try {
    root.updateMatrixWorld(true);
    return read(root, sceneInfoOf(root).warnings);
  } finally {
    disposeObject3D(root);
  }
}

const refused = (script: string, why: RegExp) =>
  assert.throws(() => build(script, () => undefined), why);

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
}

/** Where each mesh stands in the model at `time`: its world matrix. */
function poseAt(root: THREE.Object3D, time: number): number[][] {
  poseModel(root, time);
  return meshesOf(root).map((mesh) => [...mesh.matrixWorld.elements]);
}

/** Where the middle of mesh `index` is at `time`. */
function middleAt(root: THREE.Object3D, time: number, index = 0): number[] {
  poseModel(root, time);
  return new THREE.Vector3()
    .setFromMatrixPosition(at(meshesOf(root), index).matrixWorld)
    .toArray();
}

function near(actual: number[], expected: number[], tolerance = 1e-12): void {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) =>
    assert.ok(
      Math.abs(value - at(expected, index)) <= tolerance,
      `${actual.join(" ")} is not ${expected.join(" ")}`,
    ),
  );
}

/** A cube that slides along x: at 0 until 1 second, at 4 from 3 seconds. */
const SLIDER = `animate {
    key 1 position 0 0 0
    key 3 position 4 0 0
    cube
}`;

/** An arm of two parts: the lower turns about the origin, and carries the
 *  upper, which turns about the lower's far end. Each part's cube is one
 *  along its own y from its joint. */
const ARM = `animate {
    key 0 orientation 0
    key 2 orientation 0.5
    cube { position 0 1 0 }
    translate 0 2 0
    animate {
        key 0 orientation 0
        key 2 orientation 0.5
        cube { position 0 1 0 }
    }
}`;

describe("the time of a pose", () => {
  it("is kept within 0 and the duration", () => {
    assert.equal(clampPoseTime(4, -1), 0);
    assert.equal(clampPoseTime(4, 0), 0);
    assert.equal(clampPoseTime(4, 2.5), 2.5);
    assert.equal(clampPoseTime(4, 4), 4);
    assert.equal(clampPoseTime(4, 9), 4);
    assert.equal(clampPoseTime(4, Infinity), 4);
    assert.equal(clampPoseTime(4, -Infinity), 0);
    assert.equal(clampPoseTime(4, Number.NaN), 0);
    assert.ok(Object.is(clampPoseTime(4, -0), 0));
  });

  it("ends at the model's latest key", () =>
    build(
      `${SLIDER}
animate {
    key 0 size 1
    key 7.5 size 2
    sphere
}`,
      (root) => {
        const animation = animationOf(root);
        assert.equal(animation?.duration, 7.5);
        assert.equal(animation?.tracks.length, 2);
      },
    ));

  it("answers the time it used, and stands the model there", () =>
    build(SLIDER, (root) => {
      assert.equal(seekPose(root, -5), 0);
      assert.equal(seekPose(root, 2), 2);
      assert.equal(seekPose(root, 99), 3);
      assert.equal(seekPose(root, Number.NaN), 0);
      assert.deepEqual(poseAt(root, -5), poseAt(root, 0));
      assert.deepEqual(poseAt(root, 99), poseAt(root, 3));
      assert.deepEqual(poseAt(root, Number.NaN), poseAt(root, 0));
    }));

  it("holds the first key before it and the last after it", () =>
    build(
      `${SLIDER}
animate {
    key 0 size 1
    key 10 size 2
    sphere
}`,
      (root) => {
        near(middleAt(root, 0), [0, 0, 0]);
        near(middleAt(root, 1), [0, 0, 0]);
        near(middleAt(root, 3), [4, 0, 0]);
        near(middleAt(root, 10), [4, 0, 0]);
      },
    ));
});

describe("a pose between keys", () => {
  it("is the share of the way from one key to the next", () =>
    build(SLIDER, (root) => {
      near(middleAt(root, 1.5), [1, 0, 0]);
      near(middleAt(root, 2), [2, 0, 0]);
      near(middleAt(root, 2.75), [3.5, 0, 0]);
    }));

  it("is a key's own numbers at its time, exactly", () =>
    build(
      `animate {
    key 0 position 0.1 0.2 0.3
    key 0.7 position 0.3 0.1 0.7
    key 1.9 position -0.7 1.3 0.9
    cube
}`,
      (root) => {
        const group = at(root.children, 0);
        const position = new Float64Array(3);
        for (const [time, expected] of [
          [0, [0.1, 0.2, 0.3]],
          [0.7, [0.3, 0.1, 0.7]],
          [1.9, [-0.7, 1.3, 0.9]],
        ] as const) {
          seekPose(root, time);
          group.position.toArray(position);
          assert.deepEqual([...position], expected);
        }
      },
    ));

  it("turns by the angle between its keys, as an `orientation` line would", () => {
    const turned = (angle: number) =>
      build(
        `group {\n orientation ${angle}\n cube { position 0 1 0 }\n}`,
        (root) => [...at(meshesOf(root), 0).matrixWorld.elements],
      );
    build(
      `animate {
    key 0 orientation 0
    key 4 orientation 1
    cube { position 0 1 0 }
}`,
      (root) => {
        near(at(poseAt(root, 1), 0), turned(0.25));
        near(at(poseAt(root, 2), 0), turned(0.5));
        near(at(poseAt(root, 3), 0), turned(0.75));
        // A quarter turn (roll is clockwise about z): +y goes to +x.
        near(middleAt(root, 2), [1, 0, 0]);
      },
    );
  });

  it("turns more than once round when its keys say so", () =>
    build(
      `animate {
    key 0 orientation 0
    key 4 orientation 4
    cube { position 0 1 0 }
}`,
      (root) => {
        // Two whole turns in 4 seconds: a quarter turn every half second.
        near(middleAt(root, 0.5), [1, 0, 0]);
        near(middleAt(root, 1), [0, -1, 0]);
        near(middleAt(root, 2.5), [1, 0, 0]);
      },
    ));

  it("eases out of a key and into the next with `ease smooth`", () =>
    build(
      `animate {
    ease smooth
    key 0 position 0 0 0
    key 4 position 8 0 0
    cube
}`,
      (root) => {
        near(middleAt(root, 0), [0, 0, 0]);
        // smoothstep: 3s² − 2s³ at a quarter, a half and three quarters.
        near(middleAt(root, 1), [8 * (5 / 32), 0, 0]);
        near(middleAt(root, 2), [4, 0, 0]);
        near(middleAt(root, 3), [8 * (27 / 32), 0, 0]);
        near(middleAt(root, 4), [8, 0, 0]);
      },
    ));

  it("holds each key until the next with `ease hold`", () =>
    build(
      `animate {
    ease hold
    key 0 position 0 0 0
    key 2 position 5 0 0
    key 4 position 9 0 0
    cube
}`,
      (root) => {
        near(middleAt(root, 1.999), [0, 0, 0]);
        near(middleAt(root, 2), [5, 0, 0]);
        near(middleAt(root, 3.5), [5, 0, 0]);
        near(middleAt(root, 4), [9, 0, 0]);
      },
    ));

  it("keys each of position, orientation and size on its own times", () =>
    build(
      `animate {
    key 0 position 0 0 0 size 1
    key 2 orientation 0
    key 4 position 4 0 0 orientation 1 size 3 1 1
    cube { position 0 1 0 }
}`,
      (root) => {
        const group = at(root.children, 0);
        seekPose(root, 2);
        near(group.position.toArray(), [2, 0, 0]);
        near(group.scale.toArray(), [2, 1, 1]);
        // The orientation's first key is at 2: held until then.
        near(group.quaternion.toArray(), [0, 0, 0, 1]);
        seekPose(root, 3);
        near(group.position.toArray(), [3, 0, 0]);
        near(group.scale.toArray(), [2.5, 1, 1]);
        near(
          group.quaternion.toArray(),
          [0, 0, -Math.SQRT1_2, Math.SQRT1_2],
          1e-15,
        );
      },
    ));

  it("stays where its own lines put it in what it has no keys of", () =>
    build(
      `animate {
    position 0 3 0
    size 2
    key 0 orientation 0
    key 2 orientation 0.5
    cube { position 0 1 0 }
}`,
      (root) => {
        near(middleAt(root, 0), [0, 5, 0]);
        near(middleAt(root, 2), [2, 3, 0]);
      },
    ));
});

describe("a block inside another", () => {
  it("is carried by it, and turns about its own joint", () =>
    build(ARM, (root) => {
      // Straight up at 0: the lower part's cube at 1, the upper's at 3.
      near(middleAt(root, 0, 0), [0, 1, 0]);
      near(middleAt(root, 0, 1), [0, 3, 0]);
      // At 2 the lower lies along +x, and the upper, a quarter turn on from
      // it, hangs down from its end.
      near(middleAt(root, 2, 0), [1, 0, 0]);
      near(middleAt(root, 2, 1), [2, -1, 0]);
      // Half way: each an eighth of a turn, the upper on top of the lower's.
      const s = Math.SQRT1_2;
      near(middleAt(root, 1, 0), [s, s, 0]);
      near(middleAt(root, 1, 1), [2 * s + 1, 2 * s, 0]);
    }));

  it("keeps the frame it was written in, which no key changes", () =>
    build(
      `translate 5 0 0
rotate 0.5
scale 2
animate {
    key 0 position 0 0 0
    key 1 position 1 0 0
    cube
}`,
      (root) => {
        // Its own +x is the model's -y after the quarter turn, twice as long.
        near(middleAt(root, 0), [5, 0, 0]);
        near(middleAt(root, 0.5), [5, -1, 0]);
        near(middleAt(root, 1), [5, -2, 0]);
        assert.deepEqual(at(root.children, 0).scale.toArray(), [2, 2, 2]);
      },
    ));

  // (A review of #81.) A turn inside a frame scaled more one way than another
  // is a shear, which a position, a rotation and a scale cannot hold: the
  // pose was read back as those three, and the cube's first column at 0.5 was
  // [1.155, -1.061], another shape. The frame stands on a group of its own.
  it("keeps a frame scaled more one way than another, turned inside it", () =>
    build(
      `scale 2 1 1
animate {
    key 0 orientation 0
    key 1 orientation 0.5
    cube
}`,
      (root) => {
        const s = Math.SQRT1_2;
        // The frame's scale after the block's eighth of a turn (clockwise).
        near(
          at(poseAt(root, 0.5), 0),
          [2 * s, -s, 0, 0, 2 * s, s, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
          1e-15,
        );
        near(
          at(poseAt(root, 0), 0),
          [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        );
        near(
          at(poseAt(root, 1), 0),
          [0, -1, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
          1e-15,
        );
        // The frame is a group of its own, its matrix as written and never
        // recomputed; the keyed group inside holds the pose alone.
        const stand = at(root.children, 0);
        const keyed = at(stand.children, 0);
        assert.equal(stand.matrixAutoUpdate, false);
        assert.deepEqual(
          [...stand.matrix.elements],
          [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        );
        assert.equal(animationOf(root)?.tracks[0]?.target, keyed);
        assert.equal(animationOf(root)?.tracks[0]?.frame, undefined);
        assert.deepEqual(keyed.scale.toArray(), [1, 1, 1]);
      },
    ));

  it("keeps a skewed frame, and one mirrored, at every time", () => {
    const frames = [
      "rotate 0.1 0.2 0.3\nscale 1 3 0.5\nrotate 0.25\ntranslate 1 2 3",
      "translate 4 0 0\nscale -1 1 1",
      "scale 2 1 1",
    ];
    for (const frame of frames) {
      // The same placement as a matrix: the frame's, then the pose's.
      const expected = (time: number): number[] =>
        build(`${frame}\ncube`, (still) => {
          const framed =
            frame === frames[0]
              ? new THREE.Matrix4()
                  .makeRotationFromQuaternion(
                    new THREE.Quaternion().setFromEuler(
                      new THREE.Euler(
                        -0.3 * Math.PI,
                        -0.2 * Math.PI,
                        -0.1 * Math.PI,
                        "ZYX",
                      ),
                    ),
                  )
                  .multiply(new THREE.Matrix4().makeScale(1, 3, 0.5))
                  .multiply(new THREE.Matrix4().makeRotationZ(-0.25 * Math.PI))
                  .multiply(new THREE.Matrix4().makeTranslation(1, 2, 3))
              : at(meshesOf(still), 0).matrixWorld.clone();
          const share = time / 2;
          const pose = new THREE.Matrix4().compose(
            new THREE.Vector3(share, 2 * share, 0),
            new THREE.Quaternion().setFromEuler(
              new THREE.Euler(
                -0.7 * share * Math.PI,
                -0.4 * share * Math.PI,
                -0.3 * share * Math.PI,
                "ZYX",
              ),
            ),
            new THREE.Vector3(1 + share, 1, 1 + 2 * share),
          );
          return [...framed.multiply(pose).elements];
        });
      build(
        `${frame}
animate {
    key 0 position 0 0 0 orientation 0 size 1
    key 2 position 1 2 0 orientation 0.3 0.4 0.7 size 2 1 3
    cube
}`,
        (root) => {
          for (const time of [0, 0.5, 1.3, 2])
            near(at(poseAt(root, time), 0), expected(time), 1e-12);
        },
      );
    }
  });

  it("carries a block inside a frame that is kept apart", () =>
    build(
      `scale 2 1 1
animate {
    key 0 orientation 0
    key 1 orientation 0.5
    translate 0 2 0
    scale 1 3 1
    animate {
        key 0 orientation 0
        key 1 orientation 0.5
        cube { position 0 1 0 }
    }
}`,
      (root) => {
        near(middleAt(root, 0), [0, 5, 0]);
        // The inner quarter turn puts its cube at 1 0 0 of its own frame,
        // which is 1 2 0 of the outer block; the outer quarter turn makes
        // that 2 -1 0, and the outer frame doubles x.
        near(middleAt(root, 1), [4, -1, 0], 1e-14);
        assert.equal(animationOf(root)?.tracks.length, 2);
      },
    ));

  it("writes a frame kept apart to every export, as it stands", async () => {
    const root = astToThreeJS(
      parseShapeScript(`scale 2 1 1
animate {
    key 0 orientation 0
    key 1 orientation 0.5
    cube
}`),
    );
    try {
      const nodes = async (): Promise<{ matrix?: number[] }[]> => {
        const glb = await sceneToGlb(root);
        const length = new DataView(glb.buffer, glb.byteOffset).getUint32(
          12,
          true,
        );
        const json = new TextDecoder().decode(glb.subarray(20, 20 + length));
        return (JSON.parse(json) as { nodes: { matrix?: number[] }[] }).nodes;
      };
      const framed = (found: { matrix?: number[] }[]): number[][] =>
        found
          .map((node) => node.matrix)
          .filter((matrix): matrix is number[] => matrix?.[0] === 2);
      assert.equal(framed(await nodes()).length, 1);
      seekPose(root, 0.5);
      assert.deepEqual(framed(await nodes()), [
        [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      ]);
      // The STL is of the sheared cube: a square on its corner, twice as
      // wide as tall.
      const stl = await sceneToStl(root);
      const view = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
      const bounds = new THREE.Box3();
      for (let triangle = 0; triangle < view.getUint32(80, true); triangle++)
        for (let corner = 0; corner < 3; corner++) {
          const from = 84 + triangle * 50 + 12 + corner * 12;
          bounds.expandByPoint(
            new THREE.Vector3(
              view.getFloat32(from, true),
              view.getFloat32(from + 4, true),
              view.getFloat32(from + 8, true),
            ),
          );
        }
      const s = Math.SQRT1_2;
      near(
        [...bounds.min.toArray(), ...bounds.max.toArray()],
        [-2 * s, -s, -0.5, 2 * s, s, 0.5],
        1e-6,
      );
    } finally {
      disposeObject3D(root);
    }
  });

  it("copies a frame kept apart as it stands, in a `scatter`", () =>
    build(
      `scatter {
    count 3
    surface { cube { size 10 0.1 10 } }
    scale 2 1 1
    animate {
        key 0 orientation 0.25
        key 1 orientation 0.5
        cube
    }
}`,
      (root) => {
        const s = Math.SQRT1_2;
        const meshes = meshesOf(root);
        assert.equal(meshes.length, 3);
        for (const mesh of meshes) {
          // Each copy's own placement is a move (no `size`, no `turn`, and
          // not aligned), so its shape is the frame's and the first key's.
          const shape = [...mesh.matrixWorld.elements];
          near(shape.slice(0, 2), [2 * s, -s], 1e-12);
          near(shape.slice(4, 6), [2 * s, s], 1e-12);
        }
      },
    ));

  it("moves each call of a block of the script's own", () =>
    build(
      `define wag {
    animate {
        key 0 orientation 0
        key 1 orientation 0.5
        cube { position 0 1 0 }
    }
}
wag
wag { position 10 0 0 }
for i in 1 to 2 {
    animate {
        key 0 position 0 i 0
        key 3 position 0 (i * 10) 0
        sphere
    }
}`,
      (root) => {
        assert.equal(animationOf(root)?.tracks.length, 4);
        assert.equal(animationOf(root)?.duration, 3);
        near(middleAt(root, 1, 0), [1, 0, 0]);
        near(middleAt(root, 1, 1), [11, 0, 0]);
        near(middleAt(root, 3, 2), [0, 10, 0]);
        near(middleAt(root, 3, 3), [0, 20, 0]);
      },
    ));
});

describe("seeking", () => {
  /** Times in an order with no pattern, the same every run. */
  const scattered = (count: number, duration: number): number[] => {
    let state = 12345;
    return Array.from({ length: count }, () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return (state / 2 ** 32) * (duration + 1) - 0.5;
    });
  };
  const SWING = `animate {
    ease smooth
    key 0 orientation -0.1 0 0.05 position 0 0 0
    key 0.9 orientation 0.2
    key 1.7 orientation -0.3 0.4 size 1.5
    key 3.1 orientation 0.1 position 0 2 1
    key 4 orientation -0.1 0 0.05 size 1 2 1
    cube { position 0 1 0 }
    translate 0 2 0
    rotate 0.1 0.2 0.3
    animate {
        key 0.5 orientation 0.3
        key 2.5 orientation -0.6 0.2
        key 3.9 position 1 1 1
        cone { position 0 1 0 }
    }
}`;

  it("gives a time the same pose however it is reached", () => {
    const times = scattered(200, 4);
    // Each time on a model that has seen no other.
    const fresh = times.map((time) =>
      build(SWING, (root) => poseAt(root, time)),
    );
    build(SWING, (root) => {
      // Then on one model: in that order, backwards, and each twice running.
      times.forEach((time, index) =>
        assert.deepEqual(poseAt(root, time), at(fresh, index)),
      );
      [...times.keys()].reverse().forEach((index) => {
        assert.deepEqual(poseAt(root, at(times, index)), at(fresh, index));
        assert.deepEqual(poseAt(root, at(times, index)), at(fresh, index));
      });
    });
  });

  it("plays forward to the poses it seeks to", () =>
    build(SWING, (root) => {
      const frames = Array.from({ length: 241 }, (_, frame) => frame / 60);
      const played = frames.map((time) => poseAt(root, time));
      for (const index of [240, 0, 133, 17, 239, 60])
        assert.deepEqual(poseAt(root, at(frames, index)), at(played, index));
    }));

  it("writes the keyed groups' placements and nothing else", () =>
    build(ARM, (root) => {
      const meshes = meshesOf(root);
      const local = () => meshes.map((mesh) => [...mesh.matrix.elements]);
      const geometry = () =>
        meshes.map((mesh) => [...mesh.geometry.getAttribute("position").array]);
      const before = [local(), geometry()];
      poseModel(root, 1.3);
      assert.deepEqual([local(), geometry()], before);
      assert.equal(meshesOf(root).length, meshes.length);
    }));
});

describe("the model as built", () => {
  it("stands at time 0", () =>
    build(ARM, (root) => {
      const built = meshesOf(root).map((mesh) => [
        ...mesh.matrixWorld.elements,
      ]);
      poseModel(root, 1.2);
      assert.notDeepEqual(
        meshesOf(root).map((mesh) => [...mesh.matrixWorld.elements]),
        built,
      );
      assert.deepEqual(poseAt(root, 0), built);
    }));

  it("is the model of the same script with a `group` at the first keys", () => {
    const keyed = `translate 1 2 3
rotate 0.2
animate {
    key 0 position 0.5 0 0 orientation 0.1 0.2 0.3 size 1 2 1
    key 5 position 9 9 9 orientation 1 size 3
    cube { position 0 1 0 }
    cylinder
}`;
    const fixed = `translate 1 2 3
rotate 0.2
group {
    translate 0.5 0 0
    rotate 0.1 0.2 0.3
    scale 1 2 1
    cube { position 0 1 0 }
    cylinder
}`;
    const still = build(fixed, (root) =>
      meshesOf(root).map((mesh) => [...mesh.matrixWorld.elements]),
    );
    build(keyed, (root) =>
      poseAt(root, 0).forEach((matrix, index) =>
        near(matrix, at(still, index), 1e-12),
      ),
    );
  });

  it("is what an export reads, and a posed model is too", async () => {
    const root = astToThreeJS(parseShapeScript(ARM));
    try {
      const box = async () => {
        const stl = await sceneToStl(root);
        const view = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
        const count = view.getUint32(80, true);
        const bounds = new THREE.Box3();
        for (let triangle = 0; triangle < count; triangle++)
          for (let corner = 0; corner < 3; corner++) {
            const from = 84 + triangle * 50 + 12 + corner * 12;
            bounds.expandByPoint(
              new THREE.Vector3(
                view.getFloat32(from, true),
                view.getFloat32(from + 4, true),
                view.getFloat32(from + 8, true),
              ),
            );
          }
        return [...bounds.min.toArray(), ...bounds.max.toArray()];
      };
      // Straight up as built; at 2 the lower arm lies along +x and the upper
      // hangs from its end.
      near(await box(), [-0.5, 0.5, -0.5, 0.5, 3.5, 0.5], 1e-6);
      seekPose(root, 2);
      near(await box(), [0.5, -1.5, -0.5, 2.5, 0.5, 0.5], 1e-6);
      seekPose(root, 0);
      near(await box(), [-0.5, 0.5, -0.5, 0.5, 3.5, 0.5], 1e-6);
    } finally {
      disposeObject3D(root);
    }
  });

  it("writes a GLB of the pose, and no keys", async () => {
    const root = astToThreeJS(parseShapeScript(ARM));
    try {
      const json = async (): Promise<string> => {
        const glb = await sceneToGlb(root);
        const length = new DataView(glb.buffer, glb.byteOffset).getUint32(
          12,
          true,
        );
        return new TextDecoder().decode(glb.subarray(20, 20 + length));
      };
      const built = await json();
      assert.doesNotMatch(built, /animations|orientation|"key/);
      seekPose(root, 2);
      const posed = await json();
      assert.doesNotMatch(posed, /animations|orientation|"key/);
      assert.notEqual(posed, built);
      seekPose(root, 0);
      assert.equal(await json(), built);
    } finally {
      disposeObject3D(root);
    }
  });

  it("is read at time 0 by a block that makes a shape of it, which is said", () =>
    build(
      `difference {
    cube { size 4 }
    animate {
        key 0 position 0 0 0
        key 1 position 9 0 0
        sphere { size 2 }
    }
}`,
      (root, warnings) => {
        assert.equal(animationOf(root), undefined);
        assert.equal(meshesOf(root).length, 1);
        assert.match(
          at(warnings, 0),
          /`animate` \(line 3\) does not move: .* stands there as at time 0/,
        );
        // The ball was cut out of the cube's middle, where time 0 has it.
        const box = new THREE.Box3().setFromObject(root);
        near(box.min.toArray(), [-2, -2, -2], 1e-6);
      },
    ));
});

describe("what is refused", () => {
  const block = (...lines: string[]) =>
    `animate {\n${lines.join("\n")}\ncube\n}`;

  it("says what a key needs", () => {
    refused(block(), /`animate` \(line 1\) has no `key` line/);
    refused(block("key"), /`key` needs its time/);
    refused(block("key 1"), /needs what the block is at its time/);
    refused(block("key 1 position"), /`position` needs its numbers/);
    refused(
      block("key 1 position 1 position 2"),
      /A `key` takes one `position`/,
    );
    refused(
      block("key 1 position 1 2 3 4"),
      /`position` of its `key` on line 2 as one to three numbers/,
    );
    refused(
      block("key 1 orientation 0.5 0 1 0"),
      /one to three numbers \(roll yaw pitch, in half-turns\)/,
    );
    refused(block('key 1 position "up"'), /as one to three numbers/);
    refused(block("key 1 size 0"), /`size` of its `key` on line 2 above 0/);
    refused(block("key 1 size 1 -1 1"), /above 0, not 1 -1 1/);
  });

  it("says what a time must be", () => {
    refused(block("key -1 position 1"), /at a time of 0 or more, not -1/);
    refused(block("key 1 / 0 position 1"), /at a time of 0 or more/);
    refused(
      block("key 2 position 1", "key 2 position 3"),
      /keys in order of time.*line 3 is at 2, after one at 2/,
    );
    refused(
      block("key 2 position 1", "key 1 orientation 0.5"),
      /keys in order of time/,
    );
  });

  it("says what else is wrong", () => {
    refused(block("ease"), /`ease` names how it moves between keys/);
    refused(
      block("ease bouncy", "key 0 size 1"),
      /`ease linear`, `ease smooth`/,
    );
    refused(block("ease hold", "ease hold"), /`animate` takes one `ease`/);
    // (`step` is upstream's word, of a range.)
    refused(block("ease step"), /`ease smooth` or `ease hold`/);
    refused(
      block("position 1 0 0", "key 0 position 0"),
      /has a `position` line and keys of `position`/,
    );
    refused(
      block("size 0", "key 0 position 0"),
      /`size` of its `size` line above 0/,
    );
    refused(
      `animate {\n${Array.from({ length: 1025 }, (_, i) => `key ${i} size 1`).join("\n")}\n}`,
      /has 1025 keys, and the most is 1024/,
    );
  });

  it("counts each block against the model's objects", () =>
    assert.throws(
      () =>
        build(
          `for i in 1 to 5 {\n animate {\n key 0 size 1\n }\n}`,
          () => undefined,
          { maxNodes: 4 },
        ),
      /more than 4 objects/,
    ));

  it("counts the group a frame is kept apart on", () => {
    const blocks = (frame: string) =>
      `${frame}\nfor i in 1 to 2 {\n animate {\n key 0 size 1\n }\n}`;
    const within = { maxNodes: 3 };
    // A frame of one scale is in the block's own group: two objects.
    build(blocks("scale 2"), () => undefined, within);
    assert.throws(
      () => build(blocks("scale 2 1 1"), () => undefined, within),
      /more than 3 objects/,
    );
    build(blocks("scale 2 1 1"), () => undefined, { maxNodes: 4 });
  });

  // (A review of #81.) A key past what a 32-bit float holds is a number to
  // the script and Infinity to a renderer and to every file.
  it("refuses a key, or a line, past what a model's numbers hold", () => {
    refused(
      block("key 0 position 0", "key 1 position 1e39 0 0"),
      /`position` of its `key` on line 3 within what a model's numbers hold.*not 1e\+39 0 0/,
    );
    refused(
      block("key 0 orientation 0 -4e38"),
      /`orientation` of its `key` on line 2 within what a model's numbers hold/,
    );
    refused(
      block("key 0 size 1 1 1e300"),
      /`size` of its `key` on line 2 within what a model's numbers hold/,
    );
    refused(
      block("position 0 5e38 0", "key 0 size 1"),
      /`position` of its `position` line within what a model's numbers hold/,
    );
    refused(
      block("size 1e39", "key 0 position 0"),
      /`size` of its `size` line within what a model's numbers hold/,
    );
    // The most a 32-bit float holds is a key still.
    build(block("key 0 position 3.4e38 -3.4e38 0"), (root) =>
      assert.ok(
        new Float32Array(at(root.children, 0).position.toArray()).every(
          Number.isFinite,
        ),
      ),
    );
  });
});

describe("a script without the block", () => {
  it("has no animation, and a seek leaves it alone", () =>
    build("cube\nsphere { position 2 0 0 }", (root) => {
      assert.equal(animationOf(root), undefined);
      const before = meshesOf(root).map((mesh) => [
        ...mesh.matrixWorld.elements,
      ]);
      assert.equal(seekPose(root, 3), 0);
      assert.equal(poseModel(root, 3), 0);
      assert.deepEqual(
        meshesOf(root).map((mesh) => [...mesh.matrixWorld.elements]),
        before,
      );
    }));

  it("keeps the names: none is a keyword", () =>
    build(
      `define key 2
define ease 0.5
define linear 1
define smooth 3
define hold 4
define animate {
    cube { size key ease linear }
}
animate
animate { position smooth hold 0 }`,
      (root) => {
        assert.equal(animationOf(root), undefined);
        const size = new THREE.Box3()
          .setFromObject(at(meshesOf(root), 0))
          .getSize(new THREE.Vector3());
        near(size.toArray(), [2, 0.5, 1], 1e-6);
        near(middleAt(root, 0, 1), [3, 4, 0]);
      },
    ));

  it("reads its own values inside a block", () =>
    build(
      `define key 2
define reach (1 2 3)
animate {
    key 0 position reach
    key key position (reach * 2)
    cube
}`,
      (root) => {
        assert.equal(animationOf(root)?.duration, 2);
        near(middleAt(root, 1), [1.5, 3, 4.5]);
      },
    ));

  it("draws nothing from the script's random numbers", () => {
    const after = (script: string) =>
      build(`seed 5\n${script}\ncube { position rnd rnd rnd }`, (root) =>
        at(meshesOf(root), meshesOf(root).length - 1).position.toArray(),
      );
    assert.deepEqual(after(SLIDER), after("cube"));
  });
});

describe("the lamp sample", () => {
  const script = (
    samples.find((sample) => sample.name === "Keyframes")?.args as {
      script: string;
    }
  ).script;
  const named = (root: THREE.Object3D, name: string): THREE.Vector3 => {
    const found = root.getObjectByName(name);
    assert.ok(found, `no ${name}`);
    return found.getWorldPosition(new THREE.Vector3());
  };

  it("swings three joints, each carried by the one before", () =>
    build(script, (root, warnings) => {
      assert.deepEqual(warnings, []);
      const animation = animationOf(root);
      assert.equal(animation?.tracks.length, 3);
      assert.equal(animation?.duration, 4);
      const base = named(root, "base");
      const [elbow, head] = [named(root, "elbow"), named(root, "bulb")];
      poseModel(root, 2);
      // The base stays; the elbow swings across it; the bulb goes further.
      near(named(root, "base").toArray(), base.toArray());
      const elbowMoved = named(root, "elbow").distanceTo(elbow);
      const headMoved = named(root, "bulb").distanceTo(head);
      assert.ok(elbowMoved > 0.2, `the elbow moved ${elbowMoved}`);
      assert.ok(headMoved > elbowMoved, `the bulb moved ${headMoved}`);
      // The arms keep their lengths: the joints are rigid.
      poseModel(root, 0);
      const reach = named(root, "elbow").distanceTo(named(root, "shoulder"));
      for (const time of [0.7, 1.9, 3.3]) {
        poseModel(root, time);
        near(
          [named(root, "elbow").distanceTo(named(root, "shoulder"))],
          [reach],
          1e-9,
        );
      }
    }));

  it("never dips under the desk, and ends as it began", () =>
    build(script, (root) => {
      const start = poseAt(root, 0);
      for (let frame = 0; frame <= 96; frame++) {
        poseModel(root, frame / 24);
        const box = new THREE.Box3().setFromObject(root);
        // (A turned ball's box is a little larger than the ball.)
        assert.ok(box.min.y > -0.01, `under the desk at ${frame / 24}`);
        assert.ok(box.max.y < 2.5, `off the top at ${frame / 24}`);
      }
      assert.deepEqual(poseAt(root, 4), start);
    }));

  it("is described to the model that writes scripts", () => {
    const described = TOOL_DEFINITION.parameters.properties.script.description;
    assert.match(described, /animate \{/);
    assert.match(described, /key 0 orientation/);
  });
});
