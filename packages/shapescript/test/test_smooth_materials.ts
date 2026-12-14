// A material of a part's own in `smoothUnion`, `smoothDifference` and
// `smoothIntersection`: `ball x y z radius r color 0 0 1`. The mesh first:
// that it is the mesh drawn without materials, vertex for vertex and
// triangle for triangle, still closed by its own indices, with each triangle
// given to the part nearest it. Then the block in a script: what a part's
// line takes, which parts share a material, and that a script with no such
// line is drawn exactly as before. Then a boolean, every export, and the
// textures and shaders a part's material has, which go when the model does.
// Last the sample, a penguin.

import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  smoothUnionDistance,
  smoothUnionGeometry,
  smoothUnionGrid,
  type SmoothHow,
  type SmoothPart,
  type SmoothVector,
} from "../src/shapescript/smoothUnion";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  MAX_SMOOTH_MATERIALS,
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { loadManifold } from "../src/shapescript/manifoldModule";
import { noiseOf } from "../src/shapescript/noise";
import { setTextureAssets } from "../src/shapescript/textures";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToPrintableStl } from "../src/export/printable";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";
import { executePresentShapeScript, samples } from "../src/core/index";
import { at } from "../src/shapescript/at";

const ball = (x: number, y: number, z: number, radius: number): SmoothPart => ({
  kind: "ball",
  centre: [x, y, z],
  radius,
});
const capsule = (
  from: SmoothVector,
  to: SmoothVector,
  radius: number,
): SmoothPart => ({ kind: "capsule", from, to, radius });

/** The mesh of `parts`, with a slot for each part or with none. */
const meshOf = (
  parts: readonly SmoothPart[],
  blend: number,
  resolution: number,
  how: SmoothHow,
  slots?: readonly number[],
): THREE.BufferGeometry =>
  smoothUnionGeometry(
    parts,
    blend,
    smoothUnionGrid(parts, blend, resolution, how),
    Infinity,
    slots,
  );

const bytesOf = (
  geometry: THREE.BufferGeometry,
  name: string,
): THREE.TypedArray => geometry.getAttribute(name).array;

/** A mesh's triangles, each as the vertices it names from the least on, in
 *  its own order round: the same triangle wherever it is in the index. */
function trianglesOf(geometry: THREE.BufferGeometry): string[] {
  const index = geometry.index;
  assert.ok(index, "the mesh is indexed");
  const triangles: string[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((corner) => index.getX(i + corner));
    const first = corners.indexOf(Math.min(...corners));
    triangles.push(
      [0, 1, 2].map((turn) => at(corners, (first + turn) % 3)).join(" "),
    );
  }
  return triangles;
}

/** The edges of a mesh that are not shared by exactly two triangles running
 *  opposite ways along them, read from its indices alone: 0 for a closed
 *  surface that faces one way throughout. */
function openEdges(geometry: THREE.BufferGeometry): number {
  const count = geometry.getAttribute("position").count;
  const edges = new Map<number, number>();
  for (const triangle of trianglesOf(geometry)) {
    const corners = triangle.split(" ").map(Number);
    corners.forEach((from, i) => {
      const key = from * count + at(corners, (i + 1) % 3);
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
  }
  let open = 0;
  for (const [key, times] of edges) {
    const back = (key % count) * count + Math.floor(key / count);
    if (times !== 1 || edges.get(back) !== 1) open++;
  }
  return open;
}

/** Each part's distance at a place, as the function reads it: turned over
 *  for every part of an intersection and the first of a difference. */
const turnedDistances = (
  parts: readonly SmoothPart[],
  how: SmoothHow,
  place: SmoothVector,
): number[] =>
  parts.map(
    (part, i) =>
      (how.operation === "intersection" ||
      (how.operation === "difference" && i === 0)
        ? -1
        : 1) * smoothUnionDistance([part], 0, place),
  );

/** Each triangle of a mesh with groups: its slot and its middle. */
function slotted(
  geometry: THREE.BufferGeometry,
): { slot: number; middle: SmoothVector }[] {
  const index = geometry.index;
  assert.ok(index, "the mesh is indexed");
  const position = geometry.getAttribute("position");
  const drawn = geometry.userData.slots as number[];
  return geometry.groups.flatMap((group) => {
    const triangles: { slot: number; middle: SmoothVector }[] = [];
    for (let i = group.start; i < group.start + group.count; i += 3) {
      const middle = new THREE.Vector3();
      for (const corner of [0, 1, 2])
        middle.add(
          new THREE.Vector3().fromBufferAttribute(
            position,
            index.getX(i + corner),
          ),
        );
      triangles.push({
        slot: at(drawn, group.materialIndex ?? -1),
        middle: middle.multiplyScalar(1 / 3).toArray(),
      });
    }
    return triangles;
  });
}

const DIFFERENCE: SmoothHow = { operation: "difference" };
const INTERSECTION: SmoothHow = { operation: "intersection" };

/** Bodies of every kind, each part with a slot of its own. */
const BODIES: [string, SmoothPart[], number, SmoothHow][] = [
  [
    "a union",
    [
      ball(0, 0, 0, 1),
      ball(1.2, 0, 0, 0.6),
      capsule([0, 0, 0], [0, 1.6, 0.3], 0.35),
    ],
    0.3,
    {},
  ],
  ["a creased union", [ball(0, 0, 0, 1), ball(1.2, 0, 0, 0.6)], 0, {}],
  [
    "a hollow union",
    [ball(0, 0, 0, 1), ball(1.2, 0, 0, 0.6)],
    0.3,
    { shell: 0.15 },
  ],
  [
    "a difference",
    [ball(0, 0, 0, 1), ball(0, 1, 0, 1), ball(1, 0, 0, 0.5)],
    0.1,
    DIFFERENCE,
  ],
  [
    "a hollow difference",
    [ball(0, 0, 0, 1), ball(0, 1, 0, 1)],
    0.1,
    { operation: "difference", shell: 0.1 },
  ],
  [
    "an intersection",
    [ball(0, 0, 0, 1), ball(1, 0, 0, 1), ball(0.5, 0.6, 0, 1)],
    0.1,
    INTERSECTION,
  ],
];

describe("the mesh of a body in more than one material", () => {
  it("is the mesh drawn without them: every vertex, normal and triangle", () => {
    for (const [name, parts, blend, how] of BODIES) {
      const plain = meshOf(parts, blend, 40, how);
      const drawn = meshOf(
        parts,
        blend,
        40,
        how,
        parts.map((_, i) => i),
      );
      for (const attribute of ["position", "normal", "uv"])
        assert.deepEqual(
          bytesOf(drawn, attribute),
          bytesOf(plain, attribute),
          `${name}: ${attribute}`,
        );
      // The same triangles, in another order.
      assert.notDeepEqual(drawn.index?.array, plain.index?.array, name);
      assert.deepEqual(
        trianglesOf(drawn).sort(),
        trianglesOf(plain).sort(),
        name,
      );
      assert.equal(drawn.userData.hollow, plain.userData.hollow, name);
      plain.dispose();
      drawn.dispose();
    }
  });

  it("is closed by its own indices, no vertex doubled where two materials meet", () => {
    for (const [name, parts, blend, how] of BODIES) {
      const drawn = meshOf(
        parts,
        blend,
        40,
        how,
        parts.map((_, i) => i),
      );
      assert.equal(openEdges(drawn), 0, name);
      drawn.dispose();
    }
  });

  it("has a group for each slot with a triangle, in the slots' order, over every triangle", () => {
    for (const [name, parts, blend, how] of BODIES) {
      // Slots that are not the parts' own numbers: 7, 3, 5.
      const slots = parts.map((_, i) => at([7, 3, 5], i));
      const drawn = meshOf(parts, blend, 40, how, slots);
      assert.deepEqual(
        drawn.userData.slots,
        [...slots].sort((a, b) => a - b),
        name,
      );
      let start = 0;
      drawn.groups.forEach((group, i) => {
        assert.equal(group.start, start, name);
        assert.equal(group.materialIndex, i, name);
        assert.ok(group.count > 0 && group.count % 3 === 0, name);
        start += group.count;
      });
      assert.equal(start, drawn.index?.count, name);
      drawn.dispose();
    }
  });

  it("gives each triangle to the part nearest its middle, as the function reads the parts", () => {
    for (const [name, parts, blend, how] of BODIES) {
      const grid = smoothUnionGrid(parts, blend, 40, how);
      const drawn = smoothUnionGeometry(
        parts,
        blend,
        grid,
        Infinity,
        parts.map((_, i) => i),
      );
      let boundary = 0;
      for (const { slot, middle } of slotted(drawn)) {
        const distances = turnedDistances(parts, how, middle);
        const nearest = Math.min(...distances);
        assert.equal(at(distances, slot), nearest, name);
        // Where another part is within a cell, the triangle is on the line.
        if (distances.filter((d) => d - nearest < grid.cell).length > 1)
          boundary++;
      }
      assert.ok(boundary > 20, `${name}: ${boundary} on a boundary`);
      drawn.dispose();
    }
  });

  it("gives the wall of a cut to the cut, and each face of an intersection to its own part", () => {
    // A bowl: the ball's outside is the ball's, the hollow the cut's.
    const bowl = meshOf(
      [ball(0, 0, 0, 1), ball(0, 1, 0, 1)],
      0,
      40,
      DIFFERENCE,
      [0, 1],
    );
    for (const { slot, middle } of slotted(bowl)) {
      const onBall = Math.abs(Math.hypot(...middle) - 1);
      const onCut = Math.abs(
        Math.hypot(middle[0], middle[1] - 1, middle[2]) - 1,
      );
      assert.equal(slot, onCut < onBall ? 1 : 0);
    }
    bowl.dispose();
    // A lens: the face that bulges to +X is the ball's at the origin.
    const lens = meshOf(
      [ball(0, 0, 0, 1), ball(1, 0, 0, 1)],
      0,
      40,
      INTERSECTION,
      [0, 1],
    );
    for (const { slot, middle } of slotted(lens))
      if (Math.abs(middle[0] - 0.5) > 0.05)
        assert.equal(slot, middle[0] > 0.5 ? 0 : 1);
    lens.dispose();
  });

  it("stays within a cell of the nearest part among many, measuring only the parts at hand", () => {
    let state = 1;
    const next = (): number =>
      (state = (state * 16807) % 2147483647) / 2147483647;
    const parts = Array.from({ length: 120 }, () =>
      ball(next() * 4, next() * 4, next() * 4, 0.2 + next() * 0.3),
    );
    const slots = parts.map((_, i) => i % 5);
    const grid = smoothUnionGrid(parts, 0.2, 64);
    const drawn = smoothUnionGeometry(parts, 0.2, grid, Infinity, slots);
    assert.equal(openEdges(drawn), 0);
    const triangles = slotted(drawn);
    let other = 0;
    for (const { slot, middle } of triangles) {
      const distances = turnedDistances(parts, {}, middle);
      const nearest = Math.min(...distances);
      const own = Math.min(
        ...distances.filter((_, i) => at(slots, i) === slot),
      );
      if (own > nearest) other++;
      assert.ok(
        own - nearest < grid.cell / 2,
        `${(own - nearest) / grid.cell}`,
      );
    }
    // A triangle whose nearest part is at none of its corners: a few.
    assert.ok(other < triangles.length / 1000, `${other}`);
    drawn.dispose();
  });

  it("is the same whatever the order of the parts, and gives two as near to the first written", () => {
    const parts = [
      ball(0, 0, 0, 1),
      ball(1.2, 0, 0, 0.6),
      capsule([0, 0, 0], [0, 1.6, 0.3], 0.35),
    ];
    const order = [2, 0, 1];
    const drawn = meshOf(parts, 0.3, 40, {}, [0, 1, 2]);
    const again = meshOf(parts, 0.3, 40, {}, [0, 1, 2]);
    const turned = meshOf(
      order.map((i) => at(parts, i)),
      0.3,
      40,
      {},
      order,
    );
    assert.deepEqual(again.index?.array, drawn.index?.array);
    assert.deepEqual(again.groups, drawn.groups);
    assert.deepEqual(turned.groups, drawn.groups);
    assert.deepEqual(trianglesOfGroups(turned), trianglesOfGroups(drawn));
    for (const each of [drawn, again, turned]) each.dispose();

    // One ball written twice: as near everywhere, and the first's.
    for (const slots of [
      [0, 1],
      [1, 0],
    ]) {
      const twice = meshOf(
        [ball(0, 0, 0, 1), ball(0, 0, 0, 1)],
        0.2,
        16,
        {},
        slots,
      );
      assert.deepEqual(twice.userData.slots, [at(slots, 0)]);
      twice.dispose();
    }
  });

  it("mirrors with its parts", () => {
    // A part on each side, alike: as many triangles of the one as of the
    // other (to the few the cells' own diagonals turn, which do not mirror),
    // and none of either across the middle.
    const drawn = meshOf(
      [ball(0, 0, 0, 1), ball(1.2, 0.2, 0.1, 0.6), ball(-1.2, 0.2, 0.1, 0.6)],
      0.3,
      32,
      {},
      [0, 1, 2],
    );
    const [, right, left] = drawn.groups;
    assert.ok(right && left && right.count > 300);
    assert.ok(
      Math.abs(left.count - right.count) < right.count / 100,
      `${left.count} and ${right.count}`,
    );
    for (const { slot, middle } of slotted(drawn))
      if (slot > 0) assert.equal(slot, middle[0] > 0 ? 1 : 2);
    drawn.dispose();
  });

  it("with one slot drawn has no group, and the index it has without slots", () => {
    const parts = [
      ball(0, 0, 0, 1),
      ball(0, 0.2, 0, 0.5),
      ball(1.2, 0, 0, 0.6),
    ];
    const plain = meshOf(parts, 0.3, 32, {});
    // Every part of one slot, and a slot of a part that is inside another.
    for (const [slots, drawn] of [
      [[4, 4, 4], [4]],
      [[0, 1, 0], [0]],
    ] as const) {
      const geometry = meshOf(parts, 0.3, 32, {}, slots);
      assert.deepEqual(geometry.userData.slots, drawn);
      assert.deepEqual(geometry.groups, []);
      assert.deepEqual(geometry.index?.array, plain.index?.array);
      geometry.dispose();
    }
    assert.equal("slots" in plain.userData, false);
    assert.deepEqual(plain.groups, []);
    plain.dispose();
  });

  it("is empty, with no group, where nothing is drawn", () => {
    const nothing = meshOf(
      [ball(0, 0, 0, 1), ball(0, 0, 0, 2)],
      0,
      16,
      DIFFERENCE,
      [0, 1],
    );
    assert.equal(nothing.getAttribute("position").count, 0);
    assert.deepEqual(nothing.groups, []);
    assert.deepEqual(nothing.userData.slots, []);
    nothing.dispose();
  });
});

/** The triangles of each of a mesh's groups, in any order within one. */
function trianglesOfGroups(geometry: THREE.BufferGeometry): string[][] {
  const triangles = trianglesOf(geometry);
  return geometry.groups.map((group) =>
    triangles.slice(group.start / 3, (group.start + group.count) / 3).sort(),
  );
}

// ---------------------------------------------------------------------------
// In a script.

function build<T>(
  script: string,
  check: (meshes: THREE.Mesh[], warnings: string[]) => T,
  options: ConversionOptions = {},
): T {
  const group = astToThreeJS(parseShapeScript(script), options);
  try {
    group.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    group.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
    });
    return check(meshes, sceneInfoOf(group).warnings);
  } finally {
    disposeObject3D(group);
  }
}
const materialsOf = (mesh: THREE.Mesh): THREE.MeshStandardMaterial[] =>
  [mesh.material].flat() as THREE.MeshStandardMaterial[];
const hexOf = (mesh: THREE.Mesh): string[] =>
  materialsOf(mesh).map((material) => material.color.getHexString());
const refused = (script: string, why: RegExp) =>
  assert.throws(() => build(script, () => undefined), why);
const blockOf = (name: string, ...lines: string[]) =>
  `${name} {\n ${lines.join("\n ")}\n}`;
const inset = (script: string) => script.replace(/\n/g, "\n ");

const TWO = blockOf(
  "smoothUnion",
  "blend 0.3",
  "resolution 32",
  "color 1 0 0",
  "ball 0 0 0 radius 1",
  "ball 1.2 0 0 radius 0.6 color 0 0 1",
);
const TWO_PARTS = [ball(0, 0, 0, 1), ball(1.2, 0, 0, 0.6)];
const PLAIN = TWO.replace(" color 0 0 1", "");

describe("a part's own material in a script", () => {
  it("is drawn on the part, on the mesh the block draws without it", () => {
    const plain = build(PLAIN, (meshes) => {
      const { geometry, material } = at(meshes, 0);
      assert.ok(!Array.isArray(material));
      assert.deepEqual(geometry.groups, []);
      return {
        position: [...bytesOf(geometry, "position")],
        index: [...(geometry.index?.array ?? [])],
      };
    });
    // As it was before a part could have a material: the mesh itself.
    const raw = meshOf(TWO_PARTS, 0.3, 32, {});
    assert.deepEqual(plain.position, [...bytesOf(raw, "position")]);
    assert.deepEqual(plain.index, [...(raw.index?.array ?? [])]);

    build(TWO, (meshes, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(meshes.length, 1);
      const mesh = at(meshes, 0);
      assert.deepEqual(hexOf(mesh), ["ff0000", "0000ff"]);
      assert.deepEqual([...bytesOf(mesh.geometry, "position")], plain.position);
      assert.equal(openEdges(mesh.geometry), 0);
      const slots = meshOf(TWO_PARTS, 0.3, 32, {}, [0, 1]);
      assert.deepEqual(mesh.geometry.groups, slots.groups);
      assert.deepEqual(mesh.geometry.index?.array, slots.index?.array);
      // Nothing of the drawing is left on what an export writes.
      assert.equal("slots" in mesh.geometry.userData, false);
      slots.dispose();
    });
    raw.dispose();
  });

  it("is each material option that is a keyword, once, over the block's own", () => {
    build(
      `define gold material {\n color 0.9 0.7 0.2\n metallicity 1\n roughness 0.3\n}\n${blockOf(
        "smoothUnion",
        "blend 0.2",
        "resolution 24",
        "color 1 0 0",
        "roughness 0.6",
        "radius 0.5",
        "ball 0 0 0",
        "ball 1 0 0 material gold",
        "ball 2 0 0 radius 0.4 color 0 1 0 roughness 0.2 metallicity 0.5",
        "ball 3 0 0 opacity 0.5 glow 0 0 1",
        "capsule 4 0 0 5 0 0 color #00f",
      )}`,
      (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        const materials = materialsOf(at(meshes, 0));
        assert.deepEqual(hexOf(at(meshes, 0)), [
          "ff0000",
          "f3da7c",
          "00ff00",
          "ff0000",
          "0000ff",
        ]);
        assert.deepEqual(
          materials.map((material) => material.roughness),
          [0.6, 0.3, 0.2, 0.6, 0.6],
        );
        assert.deepEqual(
          materials.map((material) => material.metalness),
          [0, 1, 0.5, 0, 0],
        );
        assert.deepEqual(
          materials.map((material) => material.opacity),
          [1, 1, 1, 0.5, 1],
        );
        assert.equal(at(materials, 3).transparent, true);
        assert.equal(at(materials, 3).emissive.getHexString(), "0000ff");
      },
    );
  });

  it("is one material for the parts that have the same, and none of its own where it is the block's", () => {
    // A loop's parts, two colours between them, and the block's own.
    build(
      blockOf(
        "smoothUnion",
        "blend 0.1",
        "resolution 24",
        "color 1 0 0",
        "radius 0.4",
        "for i in 0 to 5 {\n  ball i * 0.5 0 0 color i % 2 0 1\n }",
        "ball 3 0 0 color 1 0 0",
        "ball 3.5 0 0",
      ),
      (meshes) => {
        const mesh = at(meshes, 0);
        assert.deepEqual(hexOf(mesh), ["ff0000", "0000ff", "ff00ff"]);
        assert.equal(mesh.geometry.groups.length, 3);
      },
    );
    // Every line with the block's own material: one material, no group, and
    // the index of the block without them.
    const index = build(PLAIN, (meshes) => [
      ...(at(meshes, 0).geometry.index?.array ?? []),
    ]);
    build(TWO.replace("color 0 0 1", "color 1 0 0"), (meshes) => {
      const mesh = at(meshes, 0);
      assert.ok(!Array.isArray(mesh.material));
      assert.deepEqual(hexOf(mesh), ["ff0000"]);
      assert.deepEqual(mesh.geometry.groups, []);
      assert.deepEqual([...(mesh.geometry.index?.array ?? [])], index);
    });
    // A part inside another has no surface: its material is not made.
    build(
      blockOf(
        "smoothUnion",
        "blend 0.1",
        "resolution 24",
        "ball 0 0 0 radius 1 color 0 1 0",
        "ball 0 0 0 radius 0.3 color 0 0 1",
      ),
      (meshes) => {
        const mesh = at(meshes, 0);
        assert.ok(!Array.isArray(mesh.material));
        assert.deepEqual(hexOf(mesh), ["00ff00"]);
        assert.deepEqual(mesh.geometry.groups, []);
      },
    );
  });

  it("is the cut's on the wall of a smoothDifference, and each part's on a smoothIntersection", () => {
    build(
      blockOf(
        "smoothDifference",
        "blend 0.1",
        "resolution 32",
        "color 1 0 0",
        "ball 0 0 0 radius 1",
        "ball 0 1 0 radius 1 color 1 1 1",
      ),
      (meshes) => {
        const mesh = at(meshes, 0);
        assert.deepEqual(hexOf(mesh), ["ff0000", "ffffff"]);
        assert.equal(openEdges(mesh.geometry), 0);
        // The outside is larger than the hollow.
        const [outside, hollow] = mesh.geometry.groups;
        assert.ok(outside && hollow && outside.count > hollow.count);
      },
    );
    build(
      blockOf(
        "smoothIntersection",
        "blend 0.1",
        "resolution 32",
        "ball 0 0 0 radius 1 color 1 0 0",
        "ball 1 0 0 radius 1 color 0 0 1",
        "shell 0.1",
      ),
      (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        const mesh = at(meshes, 0);
        assert.deepEqual(hexOf(mesh), ["ff0000", "0000ff"]);
        assert.equal(openEdges(mesh.geometry), 0);
        // Alike on both sides: as many triangles of each.
        const [one, other] = mesh.geometry.groups;
        assert.equal(one?.count, other?.count);
      },
    );
  });

  it("is placed and sized with the block, and again by a block of the script's own", () => {
    build(
      `define body {\n ${inset(TWO)}\n}\nbody {\n position 0 5 0\n size 2\n}\nbody`,
      (meshes) => {
        assert.equal(meshes.length, 2);
        for (const mesh of meshes)
          assert.deepEqual(hexOf(mesh), ["ff0000", "0000ff"]);
        const box = new THREE.Box3().setFromObject(at(meshes, 0));
        assert.ok(Math.abs(box.min.y - 3) < 0.01 && box.max.x > 3.5);
      },
    );
    // Kept as a value it is one colour, the first's, as a boolean's result
    // of two colours is: a value has a colour and no materials.
    for (const value of [
      TWO,
      "difference {\n cube {\n  color 1 0 0\n }\n sphere {\n  size 1.2\n  color 0 0 1\n }\n}",
    ])
      build(`define body ${value}\nbody`, (meshes) => {
        const mesh = at(meshes, 0);
        assert.ok(!Array.isArray(mesh.material));
        const color = mesh.geometry.getAttribute("color");
        for (let i = 0; i < color.count; i += 97)
          assert.deepEqual(
            [color.getX(i), color.getY(i), color.getZ(i)],
            [1, 0, 0],
          );
      });
  });

  it("reads the block's material once, and a part's where its line is", () => {
    // The block's `color rnd …` draws three numbers, with or without a
    // part's own material: the cube after it is where it was.
    const after = (script: string) =>
      build(
        `seed 7\n${script}\ncube {\n position rnd 0 0\n}`,
        (meshes) =>
          at(meshes, meshes.length - 1).getWorldPosition(new THREE.Vector3()).x,
      );
    const block = (part: string) =>
      blockOf(
        "smoothUnion",
        "blend 0.2",
        "resolution 16",
        "color rnd rnd rnd",
        "ball 0 0 0 radius 1",
        `ball 1 0 0 radius 1${part}`,
      );
    assert.equal(after(block(" color 0 0 1")), after(block("")));
    assert.notEqual(after(block(" color rnd 0 1")), after(block("")));
  });

  it("refuses an option twice on a line, what is not a material, and more materials than it draws", () => {
    refused(
      blockOf(
        "smoothUnion",
        "blend 0",
        "ball 0 0 0 radius 1 color 1 0 0 color 0 0 1",
      ),
      /A `smoothUnion`'s `ball` takes one `color`/,
    );
    refused(
      blockOf(
        "smoothDifference",
        "blend 0",
        "capsule 0 0 0 1 0 0 radius 1 material a material b",
      ),
      /A `smoothDifference`'s `capsule` takes one `material`/,
    );
    for (const line of [
      "ball 0 0 0 radius 1 size 2",
      "ball 0 0 0 radius 1 color 1 0 0 position 1 0 0",
    ])
      assert.throws(() =>
        parseShapeScript(blockOf("smoothUnion", "blend 0", line)),
      );
    const many = (count: number) =>
      blockOf(
        "smoothUnion",
        "blend 0",
        "resolution 32",
        `for i in 1 to ${count} {\n  ball i * 0.5 0 0 radius 0.6 color i / 100 0 0\n }`,
      );
    build(many(MAX_SMOOTH_MATERIALS - 1), (meshes) =>
      assert.equal(hexOf(at(meshes, 0)).length, MAX_SMOOTH_MATERIALS - 1),
    );
    refused(
      many(MAX_SMOOTH_MATERIALS),
      /^Error: `smoothUnion` \(line 1\) has more than 32 materials, the most a smooth union is drawn in: part 32 \(line 5, a `ball`\) is one more — give parts the same material, or draw it as several blocks$/,
    );
  });

  it("leaves a script's own `color` and `material` values alone", () => {
    build(
      `define tint (0 0 1)\ndefine paint material {\n color 0 1 0\n}\n${blockOf(
        "smoothUnion",
        "blend 0.1",
        "resolution 16",
        "radius 0.5",
        "ball 0 0 0",
        "ball 0.8 0 0 color tint",
        "ball 1.6 0 0 material paint",
      )}`,
      (meshes) =>
        assert.deepEqual(hexOf(at(meshes, 0)), ["e7e7e7", "0000ff", "00ff00"]),
    );
  });
});

describe("a body of several materials in a boolean", () => {
  for (const engine of ["three-bvh-csg", "manifold"] as const)
    it(`is cut as a solid by ${engine}, each part keeping its material`, async () => {
      if (engine === "manifold") await loadManifold();
      build(
        `difference {\n ${inset(TWO)}\n cube {\n  position 0 -2 0\n  size 4\n  color 0 1 0\n }\n}`,
        (meshes, warnings) => {
          assert.deepEqual(warnings, []);
          assert.equal(meshes.length, 1);
          const mesh = at(meshes, 0);
          assert.deepEqual(hexOf(mesh), ["ff0000", "0000ff", "00ff00"]);
          assert.deepEqual(
            mesh.geometry.groups.map((group) => group.materialIndex),
            [0, 1, 2],
          );
          const box = new THREE.Box3().setFromObject(mesh);
          const size = box.getSize(new THREE.Vector3()).toArray();
          [2.8, 1, 2].forEach((side, a) =>
            assert.ok(Math.abs(at(size, a) - side) < 0.01, `${size}`),
          );
          // The upper half of each ball: of the red, about as many
          // triangles as of the blue by their areas.
          const [red, blue] = mesh.geometry.groups;
          assert.ok(red && blue && red.count > blue.count);
        },
        { csgEngine: engine },
      );
    });
});

/** The JSON of a GLB. */
const glbJson = (
  bytes: Uint8Array,
): {
  meshes: {
    primitives: {
      attributes: Record<string, number>;
      indices: number;
      material: number;
    }[];
  }[];
  materials: { pbrMetallicRoughness: { baseColorFactor: number[] } }[];
  accessors: { count: number }[];
  images?: unknown[];
} => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))),
  );
};

describe("a body of several materials in the exports", () => {
  const raw = meshOf(TWO_PARTS, 0.3, 32, {}, [0, 1]);
  const triangles = (raw.index?.count ?? 0) / 3;
  const vertices = raw.getAttribute("position").count;
  const groups = raw.groups.map((group) => group.count);
  raw.dispose();

  it("prints as the one closed body it is without them", async () => {
    const [drawn, plain] = [
      await shapeScriptToPrintableStl(TWO, { unitScale: 10 }),
      await shapeScriptToPrintableStl(PLAIN, { unitScale: 10 }),
    ];
    assert.equal(drawn.report.parts, 1);
    assert.equal(drawn.report.bodies, 1);
    assert.equal(drawn.report.genus, 0);
    assert.equal(drawn.report.nonManifoldEdges, 0);
    assert.deepEqual(drawn.report.warnings, []);
    assert.deepEqual(drawn.report.skipped, []);
    assert.equal(drawn.report.triangles, triangles);
    assert.equal(drawn.report.volumeMm3, plain.report.volumeMm3);
    assert.deepEqual(drawn.report.sizeMm, plain.report.sizeMm);
    // A hollow one too, and a cut one.
    for (const [script, cavities] of [
      [TWO.replace("blend 0.3", "blend 0.3\n shell 0.2"), 1],
      [
        blockOf(
          "smoothDifference",
          "blend 0.1",
          "resolution 32",
          "ball 0 0 0 radius 1",
          "ball 0 1 0 radius 1 color 1 1 1",
        ),
        0,
      ],
    ] as const) {
      const { report } = await shapeScriptToPrintableStl(script);
      assert.equal(report.bodies, 1, script);
      assert.equal(report.cavities, cavities, script);
      assert.equal(report.nonManifoldEdges, 0, script);
      assert.deepEqual(report.warnings, [], script);
    }
  });

  it("is written to STL whole, and to GLB as one mesh that shares its vertices between its materials", async () => {
    const stl = await shapeScriptToStl(TWO);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), triangles);
    assert.equal(stl.byteLength, 84 + triangles * 50);

    const json = glbJson(await shapeScriptToGlb(TWO));
    assert.equal(json.meshes.length, 1);
    const { primitives } = at(json.meshes, 0);
    assert.equal(primitives.length, 2);
    assert.deepEqual(
      primitives.map(
        (primitive) =>
          at(json.materials, primitive.material).pbrMetallicRoughness
            .baseColorFactor,
      ),
      [
        [1, 0, 0, 1],
        [0, 0, 1, 1],
      ],
    );
    // One set of vertices, and each material's own triangles of them.
    assert.equal(new Set(primitives.map((p) => p.attributes.POSITION)).size, 1);
    assert.equal(
      at(json.accessors, at(primitives, 0).attributes.POSITION ?? -1).count,
      vertices,
    );
    assert.deepEqual(
      primitives.map(
        (primitive) => at(json.accessors, primitive.indices).count,
      ),
      groups,
    );
  });

  it("is written to USDZ as one mesh with a material for each part's", async () => {
    const text = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);
    const drawn = text(await shapeScriptToUsdz(TWO));
    const plain = text(await shapeScriptToUsdz(PLAIN));
    const count = (usd: string, what: RegExp) => (usd.match(what) ?? []).length;
    assert.equal(drawn.slice(0, 2), "PK");
    assert.equal(count(drawn, /def Mesh /g), count(plain, /def Mesh /g));
    assert.equal(count(plain, /def Material /g), 1);
    assert.equal(count(drawn, /def Material /g), 2);
  });
});

/** A picture of one colour. */
const flat = (width: number, height: number) => {
  const data = new Uint8Array(width * height * 4).fill(255);
  return { width, height, data };
};

describe("the textures and shaders of a part's material", () => {
  afterEach(() => setTextureAssets(null));

  const FUR = `define fur material {\n color 0.6 0.4 0.2\n noise color 0.3 0.2 0.1 scale 0.4 bump 0.5\n}\ndefine oak material {\n color 0.7 0.5 0.3\n grain y\n}\n${blockOf(
    "smoothUnion",
    "blend 0.2",
    "resolution 24",
    "radius 0.6",
    "ball 0 0 0",
    'ball 1 0 0 texture "skin"',
    "ball 2 0 0 material fur",
    "ball 3 0 0 material oak",
    'ball 4 0 0 texture "skin"',
  )}`;
  const model = (options: ConversionOptions = {}) =>
    astToThreeJS(parseShapeScript(FUR), {
      textures: { skin: flat(4, 2) },
      ...options,
    });
  const only = (group: THREE.Group): THREE.Mesh => {
    const meshes: THREE.Mesh[] = [];
    group.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
    });
    assert.equal(meshes.length, 1);
    return at(meshes, 0);
  };

  it("are each on its own part: a picture, a noise and a grain on one closed body", () => {
    const group = model();
    const mesh = only(group);
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    assert.deepEqual(sceneInfoOf(group).textures, ["skin"]);
    assert.equal(openEdges(mesh.geometry), 0);
    const [plain, skin, fur, oak, ...more] = materialsOf(mesh);
    // The two parts of one picture share a material.
    assert.deepEqual(more, []);
    assert.ok(plain && skin && fur && oak);
    assert.equal(plain.map, null);
    assert.equal(noiseOf(plain), undefined);
    // The picture is projected: a smooth body has normals and no layout.
    assert.ok(skin.map?.isTexture);
    assert.ok(noiseOf(fur));
    assert.equal(noiseOf(skin), undefined);
    assert.equal(noiseOf(oak), undefined);
    // Each has a program of its own: the plain one's is three.js's.
    const keys = [plain, skin, fur, oak].map((material) =>
      material.customProgramCacheKey(),
    );
    assert.equal(new Set(keys).size, 4, keys.join(" | "));
    // What was asked of the conversion is not left on the materials.
    for (const material of materialsOf(mesh))
      for (const value of Object.values(material.userData))
        assert.ok(typeof value !== "string", JSON.stringify(material.userData));
    disposeObject3D(group);
  });

  it("go when the model does: every material, and every texture once", () => {
    const group = model();
    const mesh = only(group);
    const textures = new Set<THREE.Texture>();
    for (const material of materialsOf(mesh))
      for (const value of Object.values(material))
        if ((value as THREE.Texture | null)?.isTexture)
          textures.add(value as THREE.Texture);
    // The picture, and what the grain is drawn from.
    assert.ok(textures.size >= 2, `${textures.size} textures`);
    const released = new Map<object, number>();
    const count = (
      target: THREE.Material | THREE.Texture | THREE.BufferGeometry,
    ) =>
      target.addEventListener("dispose", () =>
        released.set(target, (released.get(target) ?? 0) + 1),
      );
    for (const each of [...materialsOf(mesh), ...textures, mesh.geometry])
      count(each as THREE.Material);
    disposeObject3D(group);
    assert.equal(released.size, 4 + textures.size + 1);
    assert.deepEqual([...new Set(released.values())], [1]);
  });

  it("are not made where nothing is to be drawn, and not left when the block is refused", () => {
    const undrawn = model({ drawTextures: false });
    const mesh = only(undrawn);
    assert.equal(materialsOf(mesh).length, 4);
    for (const material of materialsOf(mesh)) assert.equal(material.map, null);
    assert.deepEqual(sceneInfoOf(undrawn).textures, ["skin"]);
    disposeObject3D(undrawn);

    // A name the host has no picture for is reported, and the colour drawn.
    const missing = astToThreeJS(parseShapeScript(FUR));
    assert.match(
      at(sceneInfoOf(missing).warnings, 0),
      /^texture "skin" was not supplied by the host/,
    );
    assert.equal(sceneInfoOf(missing).warnings.length, 1);
    // The part has the block's material then: three materials, not four.
    assert.equal(materialsOf(only(missing)).length, 3);
    disposeObject3D(missing);

    // Over the vertex budget: the geometry and every material are let go.
    assert.throws(
      () => astToThreeJS(parseShapeScript(FUR), { maxVertices: 50 }),
      /exceeds 50 vertices/,
    );
  });
});

describe("the penguin", () => {
  const SAMPLE = (
    samples.find((sample) => sample.name === "Smooth Materials")?.args as {
      script: string;
    }
  ).script;

  it("is a sample the tool takes, with nothing to report", async () => {
    const result = await executePresentShapeScript(
      {} as never,
      { title: "Penguin", script: SAMPLE } as never,
    );
    assert.ok(!("error" in result && result.error), JSON.stringify(result));
    build(SAMPLE, (_, warnings) => assert.deepEqual(warnings, []));
  });

  it("is one closed body in three materials, the same on both sides, and a bowl in two", () => {
    build(SAMPLE, (meshes) => {
      const [penguin, bowl] = meshes.filter((mesh) =>
        Array.isArray(mesh.material),
      );
      assert.ok(penguin && bowl);
      assert.equal(materialsOf(penguin).length, 3);
      assert.equal(materialsOf(bowl).length, 2);
      for (const mesh of [penguin, bowl])
        assert.equal(openEdges(mesh.geometry), 0);
      // Each material has as much of the left as of the right.
      const position = penguin.geometry.getAttribute("position");
      const index = penguin.geometry.index;
      assert.ok(index);
      for (const group of penguin.geometry.groups) {
        let left = 0;
        for (let i = group.start; i < group.start + group.count; i += 3) {
          const x =
            position.getX(index.getX(i)) +
            position.getX(index.getX(i + 1)) +
            position.getX(index.getX(i + 2));
          if (x < 0) left++;
        }
        assert.ok(
          Math.abs(left - group.count / 6) <= group.count / 300,
          `${left} of ${group.count / 3}`,
        );
      }
    });
  });

  it("prints whole, and is written with its materials", async () => {
    const { report } = await shapeScriptToPrintableStl(SAMPLE);
    assert.equal(report.nonManifoldEdges, 0);
    assert.deepEqual(report.skipped, []);
    const json = glbJson(await shapeScriptToGlb(SAMPLE));
    assert.ok(
      json.meshes.some((mesh) => mesh.primitives.length === 3),
      "the penguin is one mesh of three materials",
    );
  });
});
