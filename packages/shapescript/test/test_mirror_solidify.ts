// `mirror { … }` and `solidify { … }`: the shapes a block builds, reflected
// in one of its planes, or given thickness where they are open surfaces.
// The geometry first, on its own (a reflection that leaves a mesh facing
// out; a mesh read as a surface, and what stops it being one; the solid made
// of it, as thick everywhere as asked); then the blocks in a script: what
// they take, what they refuse and why, how they nest with one another and
// with the deformations, and that a boolean and every export read the
// result as a solid.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { mirrorGeometry } from "../src/shapescript/mirror";
import {
  MAX_SOLIDIFY_MITER,
  solidifiedTriangleCount,
  solidifyDirections,
  solidifyGeometry,
  surfaceOf,
  weldTolerance,
} from "../src/shapescript/solidify";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { loadManifold } from "../src/shapescript/manifoldModule";
import { shapeReportOf } from "../src/shapescript/report";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToPrintableStl } from "../src/export/printable";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";
import { at } from "../src/shapescript/at";

type Triple = [number, number, number];

/** A geometry's triangles as index triples of its vertices welded by
 *  position, to `places` decimals, and the welded points. */
function welded(
  geometry: THREE.BufferGeometry,
  places = 5,
): { triangles: Triple[]; points: THREE.Vector3[] } {
  const position = geometry.getAttribute("position");
  const ids = new Map<string, number>();
  const points: THREE.Vector3[] = [];
  const idOf = (i: number): number => {
    const point = new THREE.Vector3().fromBufferAttribute(position, i);
    const key = point
      .toArray()
      .map((each) => (each + 0).toFixed(places))
      .join(",")
      .replace(/-(0\.0+)(?=,|$)/g, "$1");
    let id = ids.get(key);
    if (id === undefined) {
      id = points.length;
      ids.set(key, id);
      points.push(point);
    }
    return id;
  };
  const index = geometry.index;
  const corners = index?.count ?? position.count;
  const triangles: Triple[] = [];
  for (let i = 0; i < corners; i += 3)
    triangles.push(
      [0, 1, 2].map((j) => idOf(index ? index.getX(i + j) : i + j)) as Triple,
    );
  return { triangles, points };
}

/** Edges that are not shared by exactly two triangles running opposite
 *  ways, and triangles with two corners at one place: 0 for a closed,
 *  consistently wound surface. */
function openEdges(geometry: THREE.BufferGeometry, places?: number): number {
  const edges = new Map<string, number>();
  let open = 0;
  for (const triangle of welded(geometry, places).triangles) {
    if (new Set(triangle).size < 3) open++;
    triangle.forEach((from, i) => {
      const key = `${from}>${at(triangle, (i + 1) % 3)}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
  }
  for (const [key, count] of edges) {
    const [from, to] = key.split(">");
    if (count !== 1 || edges.get(`${to}>${from}`) !== 1) open++;
  }
  return open;
}

/** The volume a surface encloses; positive when its triangles face out. */
function volumeOf(geometry: THREE.BufferGeometry): number {
  const { triangles, points } = welded(geometry);
  let volume = 0;
  for (const [a, b, c] of triangles)
    volume += at(points, a).dot(at(points, b).clone().cross(at(points, c))) / 6;
  return volume;
}

const triangleCount = (geometry: THREE.BufferGeometry): number =>
  (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;

function boxOf(geometry: THREE.BufferGeometry): THREE.Box3 {
  geometry.computeBoundingBox();
  return geometry.boundingBox ?? new THREE.Box3();
}

const near = (
  actual: readonly number[],
  expected: readonly number[],
  tolerance = 1e-5,
) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) =>
    assert.ok(
      Math.abs(value - at(expected, i)) <= tolerance,
      `${actual.join(", ")} is not ${expected.join(", ")}`,
    ),
  );
};

const boxNear = (
  world: THREE.BufferGeometry,
  min: number[],
  max: number[],
  tolerance = 1e-5,
) => {
  near(boxOf(world).min.toArray(), min, tolerance);
  near(boxOf(world).max.toArray(), max, tolerance);
};

/** Triangles whose own facing disagrees with a normal at one of their
 *  corners, and normals that are not unit vectors. */
function wrongNormals(geometry: THREE.BufferGeometry): number {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.getAttribute("position");
  const normal = flat.getAttribute("normal");
  let wrong = 0;
  for (let i = 0; i + 2 < position.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((j) =>
      new THREE.Vector3().fromBufferAttribute(position, i + j),
    ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const facing = b.clone().sub(a).cross(c.clone().sub(a));
    for (let j = 0; j < 3; j++) {
      const n = new THREE.Vector3().fromBufferAttribute(normal, i + j);
      if (Math.abs(n.length() - 1) > 1e-4 || n.dot(facing) <= 0) wrong++;
    }
  }
  return wrong;
}

function defined<T>(value: T | null | undefined): T {
  assert.ok(value !== null && value !== undefined);
  return value;
}

/** A geometry of loose triangles through `points`, three a triangle. */
function trianglesOf(...points: Triple[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(points.flat(), 3),
  );
  geometry.computeVertexNormals();
  return geometry;
}

/** A square in the xy plane, facing +z: two triangles. */
const squareOf = (side = 2): THREE.BufferGeometry =>
  trianglesOf(
    [0, 0, 0],
    [side, 0, 0],
    [side, side, 0],
    [0, 0, 0],
    [side, side, 0],
    [0, side, 0],
  );

/** A unit cube without the face its `open` group draws (2 is the top). */
function openBox(open = 2): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const index = defined(box.index);
  const kept: number[] = [];
  for (const group of box.groups)
    if (group.materialIndex !== open)
      for (let i = group.start; i < group.start + group.count; i++)
        kept.push(index.getX(i));
  box.setIndex(kept);
  box.clearGroups();
  return box;
}

/** A geometry made a solid, as the block makes it. */
function solidified(
  geometry: THREE.BufferGeometry,
  thickness: number,
  offset = 0,
): THREE.BufferGeometry {
  const surface = surfaceOf(geometry);
  assert.equal(surface.problems, undefined);
  const front = (thickness * (1 + offset)) / 2;
  const made = solidifyGeometry(geometry, surface, front, thickness - front);
  assert.equal(triangleCount(made), solidifiedTriangleCount(surface));
  return made;
}

describe("mirrorGeometry", () => {
  it("reflects positions and normals, and turns the triangles to face out", () => {
    for (const source of [
      new THREE.BoxGeometry(1, 2, 3).translate(2, 0, 0),
      new THREE.BoxGeometry(1, 2, 3).translate(2, 0, 0).toNonIndexed(),
      new THREE.CylinderGeometry(0.5, 0.2, 2, 12).translate(1, 1, 1),
    ]) {
      const volume = volumeOf(source);
      assert.ok(volume > 0);
      for (const axis of [0, 1, 2] as const) {
        const mirrored = source.clone();
        mirrorGeometry(mirrored, axis);
        const before = boxOf(source);
        const after = boxOf(mirrored);
        for (let k = 0; k < 3; k++) {
          const [low, high] =
            k === axis
              ? [-before.max.getComponent(k), -before.min.getComponent(k)]
              : [before.min.getComponent(k), before.max.getComponent(k)];
          near(
            [after.min.getComponent(k), after.max.getComponent(k)],
            [low, high],
          );
        }
        assert.equal(openEdges(mirrored), 0);
        // Facing out: the volume is as it was, and not its negative.
        near([volumeOf(mirrored)], [volume], 1e-5);
        assert.equal(wrongNormals(mirrored), 0);
      }
    }
  });

  it("keeps every other attribute on its vertex, and the groups", () => {
    const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const count = box.getAttribute("position").count;
    // Each vertex's own place, written beside it as a colour.
    box.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(
        Array.from(box.getAttribute("position").array),
        3,
      ),
    );
    box.addGroup(0, 18, 0);
    box.addGroup(18, count - 18, 1);
    const mirrored = box.clone();
    mirrorGeometry(mirrored, 0);
    const position = mirrored.getAttribute("position");
    const color = mirrored.getAttribute("color");
    for (let i = 0; i < count; i++)
      near(
        [color.getX(i), color.getY(i), color.getZ(i)],
        [-position.getX(i), position.getY(i), position.getZ(i)],
      );
    assert.deepEqual(mirrored.groups, box.groups);
    assert.deepEqual(
      Array.from(mirrored.getAttribute("uv").array).sort(),
      Array.from(box.getAttribute("uv").array).sort(),
    );
  });

  it("leaves a vertex on the plane at 0, and twice is as it was", () => {
    const square = squareOf();
    const mirrored = square.clone();
    mirrorGeometry(mirrored, 0);
    const position = mirrored.getAttribute("position");
    for (let i = 0; i < position.count; i++)
      assert.ok(!Object.is(position.getX(i), -0));
    mirrorGeometry(mirrored, 0);
    assert.deepEqual(
      Array.from(mirrored.getAttribute("position").array),
      Array.from(square.getAttribute("position").array),
    );
    assert.deepEqual(
      Array.from(mirrored.getAttribute("normal").array),
      Array.from(square.getAttribute("normal").array),
    );
  });
});

describe("surfaceOf", () => {
  it("reads a square as one open part with four open edges", () => {
    const surface = surfaceOf(squareOf());
    assert.equal(surface.problems, undefined);
    assert.equal(surface.points.length / 3, 4);
    assert.equal(surface.sources.length, 2);
    assert.deepEqual(
      [surface.openParts, surface.closedParts, surface.openEdges],
      [1, 0, 4],
    );
    assert.equal(surface.openTriangles, 2);
    // The diagonal is the one edge both triangles use.
    assert.equal(
      surface.boundary.reduce((sum, each) => sum + each, 0),
      4,
    );
  });

  it("reads a closed shape as closed, its creases and seams joined", () => {
    for (const closed of [
      new THREE.BoxGeometry(1, 2, 3),
      new THREE.SphereGeometry(1, 16, 8),
      new THREE.CylinderGeometry(1, 0, 2, 16),
      new THREE.TorusGeometry(2, 0.5, 8, 16),
    ]) {
      const surface = surfaceOf(closed);
      assert.equal(surface.problems, undefined);
      assert.deepEqual(
        [surface.openParts, surface.closedParts, surface.openEdges],
        [0, 1, 0],
      );
    }
    // Far from the origin and small, where a 32-bit position is coarse.
    const far = new THREE.SphereGeometry(0.01, 16, 8).translate(500, -300, 80);
    assert.equal(surfaceOf(far).closedParts, 1);
    assert.equal(surfaceOf(far).openEdges, 0);
  });

  it("joins a round wall's seam: an open cylinder is one part with two rims", () => {
    const wall = new THREE.CylinderGeometry(1, 1, 2, 32, 1, true);
    const surface = surfaceOf(wall);
    assert.equal(surface.problems, undefined);
    assert.equal(surface.points.length / 3, 64);
    assert.deepEqual([surface.openParts, surface.openEdges], [1, 64]);
    // Not joined at all, it is 33 columns of vertices and a slit.
    assert.equal(surfaceOf(wall, 0).openEdges, 66);
  });

  it("reads a surface drawn both ways once, the way it was drawn first", () => {
    const front = squareOf();
    const both = trianglesOf(
      [0, 0, 0],
      [2, 0, 0],
      [2, 2, 0],
      [0, 0, 0],
      [2, 2, 0],
      [0, 2, 0],
      // The same two, the other way round.
      [0, 0, 0],
      [2, 2, 0],
      [2, 0, 0],
      [0, 0, 0],
      [0, 2, 0],
      [2, 2, 0],
    );
    const surface = surfaceOf(both);
    assert.equal(surface.problems, undefined);
    assert.equal(surface.doubled, 2);
    assert.deepEqual(Array.from(surface.sources), [0, 3]);
    assert.deepEqual(
      Array.from(surface.triangles),
      Array.from(surfaceOf(front).triangles),
    );
  });

  it("reads a surface drawn both ways once though its two faces are cut differently", () => {
    // A strip of two squares, each face with its own diagonals: no
    // triangle of one face is a triangle of the other.
    const both = trianglesOf(
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
      [1, 0, 0],
      [2, 0, 0],
      [2, 1, 0],
      [1, 0, 0],
      [2, 1, 0],
      [1, 1, 0],
      // The other face, on the other diagonals.
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
      [1, 0, 0],
      [1, 1, 0],
      [2, 0, 0],
      [2, 0, 0],
      [1, 1, 0],
      [2, 1, 0],
    );
    const surface = surfaceOf(both);
    assert.equal(surface.problems, undefined);
    assert.equal(surface.doubled, 4);
    assert.deepEqual(Array.from(surface.sources), [0, 3, 6, 9]);
    assert.deepEqual([surface.openParts, surface.openEdges], [1, 6]);
    const slab = solidified(both, 0.2);
    assert.equal(openEdges(slab), 0);
    near([volumeOf(slab)], [2 * 0.2]);
    // Two surfaces that cross on an edge are not one drawn both ways.
    const crossed = trianglesOf(
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, 0],
      [0, -1, 0],
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
      [1, 0, 0],
      [0, 0, 0],
      [0, 0, -1],
    );
    assert.equal(surfaceOf(crossed).doubled, 0);
    assert.equal(surfaceOf(crossed).problems?.branching, 1);
  });

  it("tells open parts from closed ones in one mesh", () => {
    const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const square = squareOf().translate(5, 0, 0);
    const far = squareOf().translate(-9, 0, 0);
    const position = [box, square, far].flatMap((each) =>
      Array.from(each.getAttribute("position").array),
    );
    const mixed = new THREE.BufferGeometry();
    mixed.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(position, 3),
    );
    const surface = surfaceOf(mixed);
    assert.deepEqual([surface.openParts, surface.closedParts], [2, 1]);
    assert.equal(surface.openTriangles, 4);
    assert.equal(surface.openEdges, 8);
    assert.deepEqual(Array.from(surface.open), [
      ...Array<number>(12).fill(0),
      1,
      1,
      1,
      1,
    ]);
  });

  it("leaves out a triangle with two corners at one place", () => {
    const surface = surfaceOf(
      trianglesOf(
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [1, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
      ),
    );
    assert.equal(surface.collapsed, 1);
    assert.equal(surface.sources.length, 1);
    assert.equal(surface.problems, undefined);
  });

  it("finds an edge three faces share", () => {
    const surface = surfaceOf(
      trianglesOf(
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [1, 0, 0],
        [0, 0, 0],
        [0, -1, 0],
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
      ),
    );
    assert.deepEqual(surface.problems, {
      branching: 1,
      flipped: 0,
      pinched: 0,
    });
  });

  it("finds two faces that run the same way along their edge", () => {
    const surface = surfaceOf(
      trianglesOf(
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 0],
        [1, 0, 0],
        [0, -1, 0],
      ),
    );
    assert.deepEqual(surface.problems, {
      branching: 0,
      flipped: 1,
      pinched: 0,
    });
  });

  it("finds parts that meet at a point alone", () => {
    const surface = surfaceOf(
      trianglesOf(
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 0],
        [-1, 0, 0],
        [0, -1, 0],
      ),
    );
    assert.deepEqual(surface.problems, {
      branching: 0,
      flipped: 0,
      pinched: 1,
    });
    // Two cones point to point: closed fans, and pinched all the same.
    const up = new THREE.ConeGeometry(1, 1, 8, 1, true).translate(0, -0.5, 0);
    const down = up.clone().rotateX(Math.PI);
    const position = [up, down].flatMap((each) =>
      Array.from(each.toNonIndexed().getAttribute("position").array),
    );
    const cones = new THREE.BufferGeometry();
    cones.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(position, 3),
    );
    assert.equal(surfaceOf(cones).problems?.pinched, 1);
  });

  it("joins vertices a rounding apart, and no further", () => {
    const square = squareOf(1);
    const tolerance = weldTolerance(square);
    assert.ok(tolerance >= 1e-6 && tolerance < 2e-6, String(tolerance));
    const position = square.getAttribute("position");
    // The second triangle's first corner, moved off the first's.
    position.setXYZ(3, tolerance * 0.9, -tolerance * 0.9, 0);
    assert.equal(surfaceOf(square).points.length / 3, 4);
    position.setXYZ(3, tolerance * 3, 0, 0);
    assert.equal(surfaceOf(square).points.length / 3, 5);
  });
});

describe("solidifyGeometry", () => {
  it("makes a square a box: its front, its back and four walls", () => {
    for (const [offset, low, high] of [
      [0, -0.1, 0.1],
      [1, 0, 0.2],
      [-1, -0.2, 0],
      [0.5, -0.05, 0.15],
    ] as const) {
      const box = solidified(squareOf(), 0.2, offset);
      assert.equal(triangleCount(box), 12);
      assert.equal(openEdges(box), 0);
      boxNear(box, [0, 0, low], [2, 2, high]);
      near([volumeOf(box)], [0.8]);
      assert.equal(wrongNormals(box), 0);
    }
  });

  it("keeps the thickness across a crease: a wall's corner is a mitre", () => {
    // Two squares at a right angle along x = 2: an L seen from above.
    const wall = trianglesOf(
      [0, 0, 0],
      [2, 0, 0],
      [2, 0, 1],
      [0, 0, 0],
      [2, 0, 1],
      [0, 0, 1],
      [2, 0, 0],
      [2, 2, 0],
      [2, 2, 1],
      [2, 0, 0],
      [2, 2, 1],
      [2, 0, 1],
    );
    const directions = solidifyDirections(surfaceOf(wall));
    const lengths = new Set<string>();
    for (let i = 0; i < directions.length; i += 3)
      lengths.add(
        Math.hypot(
          at(directions, i),
          at(directions, i + 1),
          at(directions, i + 2),
        ).toFixed(6),
      );
    assert.deepEqual([...lengths].sort(), ["1.000000", "1.414214"]);
    const solid = solidified(wall, 0.2);
    assert.equal(openEdges(solid), 0);
    // The corner reaches out by the thickness on both sides of it.
    boxNear(solid, [0, -0.1, 0], [2.1, 2, 1]);
    // The line's length times the thickness times the height.
    near([Math.abs(volumeOf(solid))], [4 * 0.2 * 1]);
    assert.equal(wrongNormals(solid), 0);
  });

  it("meets three planes at a corner: an open box's walls are as thick everywhere", () => {
    const out = solidified(openBox(), 0.1, 1);
    assert.equal(openEdges(out), 0);
    // Out by the thickness on five sides, and level with the rim on top.
    boxNear(out, [-0.6, -0.6, -0.6], [0.6, 0.5, 0.6]);
    near([volumeOf(out)], [1.2 * 1.2 * 1.1 - 1]);
    assert.equal(wrongNormals(out), 0);
    const inside = solidified(openBox(), 0.1, -1);
    boxNear(inside, [-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]);
    near([volumeOf(inside)], [1 - 0.8 * 0.8 * 0.9]);
    const both = solidified(openBox(), 0.1);
    near([volumeOf(both)], [1.1 * 1.1 * 1.05 - 0.9 * 0.9 * 0.95]);
  });

  it("moves a corner of three slanted faces by the thickness from each of them", () => {
    // Three faces round the origin, none square to another.
    const rays: Triple[] = [
      [1, 0, 0],
      [0, 1, 0],
      [0.2, 0.3, 1],
    ];
    const [a, b, c] = rays as [Triple, Triple, Triple];
    const o: Triple = [0, 0, 0];
    const corner = trianglesOf(o, b, a, o, c, b, o, a, c);
    const surface = surfaceOf(corner);
    assert.equal(surface.problems, undefined);
    const directions = solidifyDirections(surface);
    const move = new THREE.Vector3(
      at(directions, 0),
      at(directions, 1),
      at(directions, 2),
    );
    for (const [p, q] of [
      [b, a],
      [c, b],
      [a, c],
    ] as const) {
      const normal = new THREE.Vector3(...p)
        .cross(new THREE.Vector3(...q))
        .normalize();
      // To a 32-bit position's rounding of 0.2 and 0.3.
      near([move.dot(normal)], [1], 1e-6);
    }
    assert.equal(openEdges(solidified(corner, 0.1)), 0);
  });

  it("thickens a round wall evenly: an open cylinder is a ring between two prisms", () => {
    const sides = 32;
    const wall = new THREE.CylinderGeometry(1, 1, 2, sides, 1, true);
    const ring = solidified(wall, 0.2);
    assert.equal(openEdges(ring), 0);
    assert.equal(triangleCount(ring), 4 * sides + 4 * sides);
    // A prism of `sides` flat faces, each `middle` from the axis; the
    // faces moved 0.1 in and out.
    const middle = Math.cos(Math.PI / sides);
    const area = (apothem: number) =>
      sides * apothem * apothem * Math.tan(Math.PI / sides);
    near(
      [volumeOf(ring)],
      [2 * (area(middle + 0.1) - area(middle - 0.1))],
      1e-4,
    );
    assert.equal(wrongNormals(ring), 0);
  });

  it("moves a vertex of a sharp fold no further than the most", () => {
    // Two faces folded back to 10 degrees apart.
    const lean = Math.tan((5 * Math.PI) / 180);
    const fold = trianglesOf(
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, lean],
      [0, 1, 0],
      [0, 0, 0],
      [1, 0, -lean],
    );
    const directions = solidifyDirections(surfaceOf(fold));
    const lengths: number[] = [];
    for (let i = 0; i < directions.length; i += 3)
      lengths.push(
        Math.hypot(
          at(directions, i),
          at(directions, i + 1),
          at(directions, i + 2),
        ),
      );
    near(
      lengths.sort((a, b) => a - b),
      [1, 1, MAX_SOLIDIFY_MITER, MAX_SOLIDIFY_MITER],
    );
    assert.equal(openEdges(solidified(fold, 0.01)), 0);
  });

  it("carries every attribute, and keeps the groups", () => {
    const square = squareOf();
    // Each vertex's own place as its colour, and a uv.
    square.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(
        Array.from(square.getAttribute("position").array),
        3,
      ),
    );
    square.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2),
    );
    square.addGroup(0, 3, 0);
    square.addGroup(3, 3, 1);
    const box = solidified(square, 0.2);
    assert.deepEqual(Object.keys(box.attributes).sort(), [
      "color",
      "normal",
      "position",
      "uv",
    ]);
    const position = box.getAttribute("position");
    const color = box.getAttribute("color");
    const uv = box.getAttribute("uv");
    for (let i = 0; i < position.count; i++) {
      near(
        [color.getX(i), color.getY(i), color.getZ(i)],
        [position.getX(i), position.getY(i), 0],
      );
      near(
        [uv.getX(i), uv.getY(i)],
        [position.getX(i) / 2, position.getY(i) / 2],
      );
    }
    // Each triangle's front, back and two walls, in its own group.
    assert.deepEqual(box.groups, [
      { start: 0, count: 18, materialIndex: 0 },
      { start: 18, count: 18, materialIndex: 1 },
    ]);
  });

  it("shades the front as the surface was, the back its opposite, a wall flat", () => {
    const wall = new THREE.CylinderGeometry(1, 1, 2, 16, 1, true);
    const ring = solidified(wall, 0.2);
    const position = ring.getAttribute("position");
    const normal = ring.getAttribute("normal");
    let radial = 0;
    let level = 0;
    for (let i = 0; i < position.count; i++) {
      const at0 = new THREE.Vector3().fromBufferAttribute(position, i);
      const n = new THREE.Vector3().fromBufferAttribute(normal, i);
      near([n.length()], [1], 1e-5);
      if (Math.abs(n.y) > 0.99) level++;
      else {
        // Smooth, as the cylinder's own: straight out from the axis, or in.
        const out = new THREE.Vector3(at0.x, 0, at0.z).normalize();
        near([Math.abs(n.dot(out))], [1], 1e-5);
        radial++;
      }
    }
    assert.equal(level, 16 * 2 * 2 * 3);
    assert.equal(radial, 16 * 2 * 2 * 3);
  });

  it("copies a closed part as it is, beside an open one it thickens", () => {
    const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const square = squareOf().translate(5, 0, 0);
    const mixed = new THREE.BufferGeometry();
    for (const name of ["position", "normal"])
      mixed.setAttribute(
        name,
        new THREE.Float32BufferAttribute(
          [box, square].flatMap((each) =>
            Array.from(each.getAttribute(name).array),
          ),
          3,
        ),
      );
    const solid = solidified(mixed, 0.2);
    assert.equal(triangleCount(solid), 12 + 12);
    assert.equal(openEdges(solid), 0);
    near([volumeOf(solid)], [1 + 0.8]);
    assert.deepEqual(
      Array.from(solid.getAttribute("position").array.slice(0, 108)),
      Array.from(box.getAttribute("position").array),
    );
  });

  it("thickens a surface drawn both ways once", () => {
    const front = squareOf();
    const back = squareOf();
    // The same triangles, the other way round.
    const position = back.getAttribute("position");
    for (const first of [0, 3]) {
      const b = new THREE.Vector3().fromBufferAttribute(position, first + 1);
      const c = new THREE.Vector3().fromBufferAttribute(position, first + 2);
      position.setXYZ(first + 1, c.x, c.y, c.z);
      position.setXYZ(first + 2, b.x, b.y, b.z);
    }
    const both = new THREE.BufferGeometry();
    both.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [front, back].flatMap((each) =>
          Array.from(each.getAttribute("position").array),
        ),
        3,
      ),
    );
    both.computeVertexNormals();
    const box = solidified(both, 0.2);
    assert.equal(triangleCount(box), 12);
    assert.equal(openEdges(box), 0);
    near([volumeOf(box)], [0.8]);
  });
});

/** The script's meshes, with world matrices resolved, and what the
 *  conversion said. */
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

const worldOf = (mesh: THREE.Mesh): THREE.BufferGeometry =>
  mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);

/** The one mesh a script draws, in world space. */
function solid<T>(script: string, check: (world: THREE.BufferGeometry) => T) {
  return build(script, (meshes, warnings) => {
    assert.equal(meshes.length, 1);
    assert.deepEqual(warnings, []);
    const world = worldOf(at(meshes, 0));
    try {
      return check(world);
    } finally {
      world.dispose();
    }
  });
}

const refused = (
  script: string,
  why: RegExp,
  options: ConversionOptions = {},
) => assert.throws(() => build(script, () => undefined, options), why);

/** `name { <lines> }`, one statement a line; a nested block's lines are
 *  indented under it. */
const block = (name: string, ...lines: string[]) =>
  `${name} {\n ${lines.join("\n").replace(/\n/g, "\n ")}\n}`;

/** A cube beside the plane across x, a half apart from it. */
const CUBE = block("cube", "position 1 0 0");
/** A square of 2 in the xy plane, filled: an open surface of two faces. */
const SQUARE = block(
  "fill",
  block(
    "path",
    "point 0 0",
    "point 2 0",
    "point 2 2",
    "point 0 2",
    "point 0 0",
  ),
);
/** An open path, extruded to a wall 1 high: an L of two lengths of 2. */
const WALL = block(
  "extrude",
  block("path", "point 0 0", "point 2 0", "point 2 2"),
);

describe("mirror in a script", () => {
  it("draws its shapes and their reflection in the plane across x", () => {
    build(block("mirror", CUBE), (meshes, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(meshes.length, 2);
      const [original, reflection] = meshes.map(worldOf);
      boxNear(defined(original), [0.5, -0.5, -0.5], [1.5, 0.5, 0.5]);
      boxNear(defined(reflection), [-1.5, -0.5, -0.5], [-0.5, 0.5, 0.5]);
      for (const mesh of meshes) {
        const world = worldOf(mesh);
        assert.equal(openEdges(world), 0);
        near([volumeOf(world)], [1]);
        assert.equal(wrongNormals(world), 0);
        // An ordinary mesh under an ordinary matrix: nothing is mirrored
        // by the transform.
        assert.ok(mesh.matrixWorld.determinant() > 0);
      }
    });
  });

  it("mirrors in the plane across another axis", () => {
    for (const [axis, min, max] of [
      ["x", [-1.5, 1.5, 2.5], [-0.5, 2.5, 3.5]],
      ["y", [0.5, -2.5, 2.5], [1.5, -1.5, 3.5]],
      ["z", [0.5, 1.5, -3.5], [1.5, 2.5, -2.5]],
    ] as const)
      build(
        block("mirror", `axis ${axis}`, block("cube", "position 1 2 3")),
        (meshes) => {
          assert.equal(meshes.length, 2);
          boxNear(worldOf(at(meshes, 0)), [0.5, 1.5, 2.5], [1.5, 2.5, 3.5]);
          boxNear(worldOf(at(meshes, 1)), [...min], [...max]);
        },
      );
  });

  it("draws the reflection alone with `replace`", () => {
    solid(block("mirror", "replace", CUBE), (world) => {
      boxNear(world, [-1.5, -0.5, -0.5], [-0.5, 0.5, 0.5]);
      near([volumeOf(world)], [1]);
      assert.equal(wrongNormals(world), 0);
    });
    // A shape that is not its own reflection: what `scale -1 1 1` draws,
    // vertex for vertex.
    const WEDGE = block(
      "extrude",
      "position 1 0 0",
      block("path", "point 0 0", "point 2 0", "point 0 1", "point 0 0"),
    );
    const points = (script: string) =>
      solid(script, (world) =>
        welded(world)
          .points.map((point) =>
            point
              .toArray()
              .map((each) => (each + 0).toFixed(4))
              .join(","),
          )
          .sort(),
      );
    assert.deepEqual(
      points(block("mirror", "replace", WEDGE)),
      points(block("group", "scale -1 1 1", WEDGE)),
    );
    solid(block("mirror", "replace", WEDGE), (world) => {
      assert.ok(volumeOf(world) > 0);
      assert.equal(wrongNormals(world), 0);
    });
  });

  it("carries a round shape's normals and a creased one's", () => {
    build(
      block(
        "mirror",
        "axis z",
        block("cylinder", "position 0 0 2", "orientation 0.2 0.1 0"),
        block("sphere", "position 2 0 2"),
        block("cone", "position -2 0 2"),
      ),
      (meshes) => {
        assert.equal(meshes.length, 6);
        for (const mesh of meshes) {
          const world = worldOf(mesh);
          assert.equal(wrongNormals(world), 0);
          assert.equal(openEdges(world, 4), 0);
          assert.ok(volumeOf(world) > 0);
        }
      },
    );
  });

  it("mirrors what its block builds, each shape keeping its material and name", () => {
    build(
      block(
        "mirror",
        "color 1 0 0",
        block("cube", "position 1 0 0", 'name "block"'),
        "translate 0 2 0",
        block("sphere", "position 1 0 0", "color 0 0 1", "opacity 0.5"),
        block("for i in 1 to 2", block("cone", "position (i * 2) 4 0")),
      ),
      (meshes) => {
        assert.equal(meshes.length, 8);
        assert.deepEqual(
          meshes.map((mesh) => mesh.name),
          ["block", "block", "", "", "", "", "", ""],
        );
        const colors = meshes.map((mesh) =>
          (mesh.material as THREE.MeshStandardMaterial).color.getHexString(),
        );
        assert.deepEqual(colors.slice(0, 4), [
          "ff0000",
          "ff0000",
          "0000ff",
          "0000ff",
        ]);
        const glass = at(meshes, 3).material as THREE.MeshStandardMaterial;
        assert.equal(glass.opacity, 0.5);
        assert.equal(glass.transparent, true);
        // A shape and its reflection do not share a material.
        assert.notEqual(at(meshes, 0).material, at(meshes, 1).material);
        near(
          boxOf(worldOf(at(meshes, 7)))
            .getCenter(new THREE.Vector3())
            .toArray(),
          [-4, 6, 0],
        );
      },
    );
  });

  it("is placed by the transforms round it, and by its own position, orientation and size", () => {
    build(
      `translate 0 10 0\n${block("mirror", "position 5 0 0", "size 2", CUBE)}`,
      (meshes) => {
        boxNear(worldOf(at(meshes, 0)), [6, 9, -1], [8, 11, 1]);
        boxNear(worldOf(at(meshes, 1)), [2, 9, -1], [4, 11, 1]);
      },
    );
    // The plane is the block's own: turned with it.
    build(block("mirror", "orientation 0 0.5 0", CUBE), (meshes) => {
      const centers = meshes.map((mesh) =>
        boxOf(worldOf(mesh)).getCenter(new THREE.Vector3()),
      );
      near([Math.abs(at(centers, 0).z), Math.abs(at(centers, 1).z)], [1, 1]);
      near([at(centers, 0).z + at(centers, 1).z], [0]);
      near([at(centers, 0).x, at(centers, 1).x], [0, 0]);
    });
  });

  it("is a value like any shape, and overlapping halves are still two shapes", () => {
    build(
      `define pair ${block("mirror", block("cube", "position 0.25 0 0"))}\npair\ntranslate 0 3 0\npair`,
      (meshes) => {
        // A value is one mesh, as a group's is: the two halves together.
        assert.equal(meshes.length, 2);
        boxNear(worldOf(at(meshes, 0)), [-0.75, -0.5, -0.5], [0.75, 0.5, 0.5]);
        boxNear(worldOf(at(meshes, 1)), [-0.75, 2.5, -0.5], [0.75, 3.5, 0.5]);
        for (const mesh of meshes) near([volumeOf(worldOf(mesh))], [2]);
      },
    );
    // Drawn where it is written, the halves are two shapes, each closed.
    build(block("mirror", block("cube", "position 0.25 0 0")), (meshes) => {
      assert.equal(meshes.length, 2);
      boxNear(worldOf(at(meshes, 0)), [-0.25, -0.5, -0.5], [0.75, 0.5, 0.5]);
      boxNear(worldOf(at(meshes, 1)), [-0.75, -0.5, -0.5], [0.25, 0.5, 0.5]);
      for (const mesh of meshes) assert.equal(openEdges(worldOf(mesh)), 0);
    });
    build(
      `define pair() {\n ${block("mirror", CUBE).replace(/\n/g, "\n ")}\n}\npair()`,
      // A function's result is a value too.
      (meshes) => {
        assert.equal(meshes.length, 1);
        boxNear(worldOf(at(meshes, 0)), [-1.5, -0.5, -0.5], [1.5, 0.5, 0.5]);
      },
    );
  });

  it("mirrors an open surface too, facing as its reflection faces", () => {
    build(
      block("mirror", "axis z", block("group", "position 0 0 1", SQUARE)),
      (meshes) => {
        assert.equal(meshes.length, 2);
        const facing = meshes.map((mesh) => {
          const world = worldOf(mesh);
          assert.equal(wrongNormals(world), 0);
          return new THREE.Vector3().fromBufferAttribute(
            world.getAttribute("normal"),
            0,
          ).z;
        });
        near([at(facing, 0) + at(facing, 1)], [0]);
        near([Math.abs(at(facing, 0))], [1]);
      },
    );
  });
});

describe("solidify in a script", () => {
  it("makes a fill a slab, half the thickness each way", () => {
    solid(block("solidify", "thickness 0.2", SQUARE), (world) => {
      assert.equal(triangleCount(world), 12);
      assert.equal(openEdges(world), 0);
      boxNear(world, [0, 0, -0.1], [2, 2, 0.1]);
      near([volumeOf(world)], [0.8]);
      assert.equal(wrongNormals(world), 0);
    });
  });

  it("puts the thickness in front of the faces, or behind, by `offset`", () => {
    // The way the fill itself faces.
    const facing = solid(
      SQUARE,
      (world) =>
        new THREE.Vector3().fromBufferAttribute(world.getAttribute("normal"), 0)
          .z,
    );
    near([Math.abs(facing)], [1]);
    for (const offset of [1, -1, 0.5]) {
      const front = (0.2 * (1 + offset)) / 2;
      const [low, high] = [front - 0.2, front]
        .map((each) => each * facing)
        .sort((a, b) => a - b) as [number, number];
      solid(
        block("solidify", "thickness 0.2", `offset ${offset}`, SQUARE),
        (world) => {
          boxNear(world, [0, 0, low], [2, 2, high]);
          near([volumeOf(world)], [0.8]);
        },
      );
    }
  });

  it("makes an open path's wall a solid, as thick at its corner as along it", () => {
    solid(block("solidify", "thickness 0.2", WALL), (world) => {
      // The wall is drawn both ways, and thickened once: 4 faces, their
      // backs, and 6 open edges.
      assert.equal(triangleCount(world), 4 + 4 + 12);
      assert.equal(openEdges(world), 0);
      boxNear(world, [0, -0.1, -0.5], [2.1, 2, 0.5]);
      near([volumeOf(world)], [4 * 0.2 * 1]);
      assert.equal(wrongNormals(world), 0);
    });
  });

  it("thickens whatever open surface its block builds", () => {
    const cases: [string, number][] = [
      ["circle", 0.1 * 16 * Math.sin(Math.PI / 16) * 0.25],
      ["square", 0.1],
      [
        block("fill", block("circle", "size 2")),
        0.1 * 16 * Math.sin(Math.PI / 16),
      ],
    ];
    for (const [shape, volume] of cases)
      solid(block("solidify", "thickness 0.1", shape), (world) => {
        assert.equal(openEdges(world), 0);
        near([volumeOf(world)], [volume], 1e-4);
        assert.equal(wrongNormals(world), 0);
      });
    // A lathe of an open profile: a funnel, with a hole through it.
    solid(
      block(
        "solidify",
        "thickness 0.1",
        block(
          "lathe",
          block("path", "point 0.5 0", "point 0.5 1", "point 0.3 1.5"),
        ),
      ),
      (world) => {
        assert.equal(openEdges(world, 4), 0);
        assert.ok(volumeOf(world) > 0.4 && volumeOf(world) < 0.5);
        assert.equal(wrongNormals(world), 0);
      },
    );
    // A cone of a profile that starts on the axis: its apex is one vertex.
    solid(
      block(
        "solidify",
        "thickness 0.05",
        block("lathe", block("path", "point 0 1", "point 0.5 0")),
      ),
      (world) => {
        assert.equal(openEdges(world, 4), 0);
        assert.ok(volumeOf(world) > 0);
      },
    );
    // A mesh of faces that do not close: a box with no lid.
    const face = (...points: string[]) =>
      block("polygon", ...points.map((point) => `point ${point}`));
    solid(
      block(
        "solidify",
        "thickness 0.1",
        "offset -1",
        block(
          "mesh",
          face("0 0 0", "0 0 1", "1 0 1", "1 0 0"),
          face("0 0 0", "1 0 0", "1 1 0", "0 1 0"),
          face("0 0 1", "0 1 1", "1 1 1", "1 0 1"),
          face("0 0 0", "0 1 0", "0 1 1", "0 0 1"),
          face("1 0 0", "1 0 1", "1 1 1", "1 1 0"),
        ),
      ),
      (world) => {
        assert.equal(openEdges(world), 0);
        // Whichever way the faces were written, all the thickness is on
        // one side of them: inside the box, or outside it.
        const volume = Math.abs(volumeOf(world));
        const inside = 1 - 0.8 * 0.8 * 0.9;
        const outside = 1.2 * 1.2 * 1.1 - 1;
        assert.ok(
          Math.abs(volume - inside) < 1e-4 || Math.abs(volume - outside) < 1e-4,
          String(volume),
        );
      },
    );
  });

  it("thickens each shape on its own, keeping its material and name", () => {
    build(
      block(
        "solidify",
        "thickness 0.2",
        "color 1 0 0",
        block("circle", 'name "disc"'),
        block("group", "position 3 0 0", "color 0 1 0", SQUARE),
      ),
      (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshes.length, 2);
        assert.deepEqual(
          meshes.map((mesh) => mesh.name),
          ["disc", ""],
        );
        assert.deepEqual(
          meshes.map((mesh) =>
            (mesh.material as THREE.MeshStandardMaterial).color.getHexString(),
          ),
          ["ff0000", "00ff00"],
        );
        for (const mesh of meshes) assert.equal(openEdges(worldOf(mesh)), 0);
        boxNear(worldOf(at(meshes, 1)), [3, 0, -0.1], [5, 2, 0.1]);
      },
    );
  });

  it("measures the thickness in the block's own units", () => {
    // A scale inside the block sizes the surface and not the thickness.
    solid(
      block("solidify", "thickness 0.2", block("group", "scale 3", SQUARE)),
      (world) => boxNear(world, [0, 0, -0.1], [6, 6, 0.1]),
    );
    // The block's own size, and a scale outside, size both.
    solid(block("solidify", "thickness 0.2", "size 3", SQUARE), (world) =>
      boxNear(world, [0, 0, -0.3], [6, 6, 0.3]),
    );
    solid(
      `scale 2\ntranslate 0 0 5\n${block("solidify", "thickness 0.2", "position 1 0 0", SQUARE)}`,
      (world) => boxNear(world, [2, 0, 9.8], [6, 4, 10.2]),
    );
  });

  it("leaves a closed shape as it was, and says so", () => {
    build(
      block("solidify", "thickness 0.1", "sphere", "circle"),
      (meshes, warnings) => {
        assert.equal(meshes.length, 2);
        assert.deepEqual(warnings, [
          "`solidify` (line 1) left shape 1 of its 2 as it was: it is a closed solid already, with no open edge to thicken from",
        ]);
        boxNear(worldOf(at(meshes, 0)), [-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]);
        assert.equal(openEdges(worldOf(at(meshes, 1))), 0);
      },
    );
    build(
      block(
        "solidify",
        "thickness 0.1",
        block("cube", 'name "crate"'),
        "circle",
        "sphere",
      ),
      (meshes, warnings) => {
        assert.equal(meshes.length, 3);
        assert.deepEqual(warnings, [
          "`solidify` (line 1) left 2 of its 3 shapes as they were: they are closed solids already, with no open edge to thicken from",
        ]);
      },
    );
    build(
      block(
        "solidify",
        "thickness 0.1",
        block("cube", 'name "crate"'),
        "circle",
      ),
      (_, warnings) =>
        assert.match(at(warnings, 0), /left `crate` as it was: it is a closed/),
    );
  });

  it("is a value like any shape", () => {
    build(
      `define tile ${block("solidify", "thickness 0.2", SQUARE)}\ntile\n${block("tile", "position 0 0 3")}`,
      (meshes) => {
        assert.equal(meshes.length, 2);
        boxNear(worldOf(at(meshes, 1)), [0, 0, 2.9], [2, 2, 3.1]);
      },
    );
  });
});

describe("mirror and solidify with one another and with the deformations", () => {
  it("does the inner first, either way round", () => {
    const HALF = block(
      "extrude",
      block("path", "point 0 0", "point 1 0", "point 1 1"),
    );
    // Thickened, then mirrored: two solids, face to face on the plane.
    build(
      block("mirror", block("solidify", "thickness 0.1", "offset 1", HALF)),
      (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshes.length, 2);
        const volumes = meshes.map((mesh) => {
          const world = worldOf(mesh);
          assert.equal(openEdges(world), 0);
          assert.equal(wrongNormals(world), 0);
          return volumeOf(world);
        });
        near(
          [at(volumes, 0), at(volumes, 1)],
          [at(volumes, 0), at(volumes, 0)],
        );
        assert.ok(at(volumes, 0) > 0);
        near(
          [
            boxOf(worldOf(at(meshes, 0))).min.x,
            boxOf(worldOf(at(meshes, 1))).max.x,
          ],
          [0, 0],
        );
      },
    );
    // Mirrored, then thickened: the two walls, each a solid of the same
    // size, on opposite sides of the plane.
    build(
      block("solidify", "thickness 0.1", block("mirror", HALF)),
      (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshes.length, 2);
        const worlds = meshes.map(worldOf);
        for (const world of worlds) {
          assert.equal(openEdges(world), 0);
          near([volumeOf(world)], [2 * 0.1 * 1]);
        }
        near(
          [boxOf(at(worlds, 0)).max.x, boxOf(at(worlds, 1)).min.x],
          [1.05, -1.05],
        );
      },
    );
  });

  it("a deformation takes a solidified surface, and a solidify a deformed one", () => {
    const STRIP = block(
      "extrude",
      "size 1 1 0.5",
      block("path", "point 0 0", "point 0 3"),
    );
    const bentAfter = solid(
      block(
        "bend",
        "angle 0.5",
        "segments 16",
        block("solidify", "thickness 0.1", STRIP),
      ),
      (world) => {
        assert.equal(openEdges(world), 0);
        assert.equal(wrongNormals(world), 0);
        return volumeOf(world);
      },
    );
    // What the strip held, to the arc's drawing in 16 straight parts.
    assert.ok(Math.abs(bentAfter - 0.15) < 0.15 * 0.01, String(bentAfter));
    const bentBefore = solid(
      block(
        "solidify",
        "thickness 0.1",
        block("bend", "angle 0.5", "segments 16", STRIP),
      ),
      (world) => {
        assert.equal(openEdges(world), 0);
        assert.equal(wrongNormals(world), 0);
        return volumeOf(world);
      },
    );
    assert.ok(Math.abs(bentBefore - 0.15) < 0.15 * 0.01, String(bentBefore));
    // A twisted, tapered, mirrored post.
    build(
      block(
        "mirror",
        block(
          "twist",
          "angle 0.5",
          block(
            "taper",
            "factor 0.5",
            block("cube", "position 1 1 0", "size 0.5 2 0.5"),
          ),
        ),
      ),
      (meshes) => {
        assert.equal(meshes.length, 2);
        for (const mesh of meshes) {
          assert.equal(openEdges(worldOf(mesh)), 0);
          assert.ok(volumeOf(worldOf(mesh)) > 0);
        }
      },
    );
    // A deformation of both halves as one.
    build(
      block(
        "taper",
        "factor 0.5",
        block("mirror", block("cube", "position 1 0.5 0")),
      ),
      (meshes) => {
        assert.equal(meshes.length, 2);
        boxNear(worldOf(at(meshes, 0)), [0.25, 0, -0.5], [1.5, 1, 0.5]);
        boxNear(worldOf(at(meshes, 1)), [-1.5, 0, -0.5], [-0.25, 1, 0.5]);
      },
    );
  });

  it("a bevel and a tube are shapes to mirror as any other", () => {
    build(
      block(
        "mirror",
        block("bevel", "radius 0.1", block("cube", "position 1 0 0")),
        block("tube", "point 0.5 1 0 radius 0.1", "point 1.5 2 0 radius 0.2"),
      ),
      (meshes) => {
        assert.equal(meshes.length, 4);
        for (const mesh of meshes) {
          assert.equal(openEdges(worldOf(mesh), 4), 0);
          assert.ok(volumeOf(worldOf(mesh)) > 0);
          assert.equal(wrongNormals(worldOf(mesh)), 0);
        }
      },
    );
  });
});

describe("what mirror and solidify refuse", () => {
  it("a solidify without a thickness, or with one that cannot be", () => {
    refused(
      block("solidify", SQUARE),
      /^Error: `solidify` \(line 1\) needs a `thickness` \(a line such as `thickness 0\.1`: how thick the surfaces are made\)$/,
    );
    for (const thickness of ["0", "-0.1", "(1 / 0)"])
      refused(
        block("solidify", `thickness ${thickness}`, SQUARE),
        /`solidify` \(line 1\) needs a `thickness` above 0, not /,
      );
    refused(
      `cube\n${block("solidify", "thickness 0.1", "offset 1.5", SQUARE)}`,
      /`solidify` \(line 2\) needs an `offset` from -1 \(all behind the faces\) to 1 \(all in front of them\), not 1\.5/,
    );
  });

  it("a block that builds nothing, or a line", () => {
    refused(
      block("mirror", "axis y"),
      /`mirror` \(line 1\) has nothing to mirror — put the shapes inside its block/,
    );
    refused(
      block("solidify", "thickness 0.1"),
      /`solidify` \(line 1\) has nothing to thicken — put the surfaces inside its block/,
    );
    const LINE = block("path", "point 0 0", "point 1 0");
    refused(
      block("mirror", LINE),
      /`mirror` \(line 1\) mirrors shapes with faces, and its block drew a line \(a bare `path`\) — `fill` or `extrude` it first/,
    );
    refused(
      block("solidify", "thickness 0.1", LINE),
      /`solidify` \(line 1\) thickens surfaces, and its block drew a line \(a bare `path`\), which has none — `fill` it, or `extrude` it into a wall, first/,
    );
  });

  it("a solidify of nothing but closed solids", () => {
    refused(
      block("solidify", "thickness 0.1", "sphere", "cube"),
      /`solidify` \(line 1\) has no open surface to thicken: every shape in its block is a closed solid already — give it a `fill`, an `extrude` of an open path or an open `mesh`, or, for a hollow shell, take a smaller copy out of the solid with `difference`/,
    );
  });

  it("a surface with no one front and back, saying what was found", () => {
    const face = (...points: string[]) =>
      block("polygon", ...points.map((point) => `point ${point}`));
    // Three faces on one edge.
    refused(
      block(
        "solidify",
        "thickness 0.1",
        block(
          "mesh",
          face("0 0 0", "1 0 0", "0 1 0"),
          face("1 0 0", "0 0 0", "0 -1 0"),
          face("0 0 0", "1 0 0", "0 0 1"),
        ),
      ),
      /`solidify` \(line 1\) cannot thicken its shape: 1 edge of it is shared by three or more faces, so it has no one front and back there — build the surfaces that meet there as separate shapes, or leave out the faces that overlap/,
    );
    // Two faces written opposite ways round.
    refused(
      block(
        "solidify",
        "thickness 0.1",
        "circle",
        block(
          "mesh",
          face("0 0 0", "1 0 0", "0 1 0"),
          face("0 0 0", "1 0 0", "0 -1 0"),
        ),
      ),
      /`solidify` \(line 1\) cannot thicken shape 2 of its 2: its faces do not all face one way \(at 1 edge the two faces that meet run opposite ways round\), so it has no one front — write every `polygon`'s points the same way round/,
    );
    // Two faces that touch at a corner.
    refused(
      block(
        "solidify",
        "thickness 0.1",
        "circle",
        block(
          "mesh",
          face("0 0 0", "1 0 0", "0 1 0"),
          face("0 0 0", "-1 0 0", "0 -1 0"),
        ),
      ),
      /`solidify` \(line 1\) cannot thicken shape 2 of its 2: at 1 point parts of it meet at the point alone, and their walls would cross there — build them as separate shapes, or let them share an edge/,
    );
  });

  it("more vertices than the budget, before it makes them", () => {
    refused(
      block("solidify", "thickness 0.1", "circle"),
      /^ShapeScriptLimitError: `solidify` \(line 1\) exceeds 300 vertices: its surfaces with a back and walls take 384 — lower the `detail` of the shapes$/,
      { maxVertices: 300 },
    );
    build(
      block("solidify", "thickness 0.1", "circle"),
      (meshes) => assert.equal(meshes.length, 1),
      { maxVertices: 500 },
    );
    refused(
      block("mirror", CUBE),
      /^ShapeScriptLimitError: `mirror` \(line 1\) exceeds 60 vertices: its shapes and their reflections take 48 — lower the `detail` of the shapes, or mirror fewer of them$/,
      { maxVertices: 60 },
    );
    refused(
      block("mirror", "replace", CUBE),
      /`mirror` \(line 1\) exceeds 40 vertices: its shapes take 24 — lower the `detail` of the shapes$/,
      { maxVertices: 40 },
    );
    // What the block built is not counted once it is replaced.
    build(block("mirror", CUBE), (meshes) => assert.equal(meshes.length, 2), {
      maxVertices: 72,
    });
  });

  it("an option twice, another block's option, and an axis that is not one", () => {
    const parse = (script: string) => () => parseShapeScript(script);
    assert.throws(
      parse(block("mirror", "replace", "replace", CUBE)),
      /`mirror` takes one `replace`/,
    );
    assert.throws(
      parse(block("mirror", "axis x", "axis y", CUBE)),
      /`mirror` takes one `axis`/,
    );
    assert.throws(
      parse(block("solidify", "thickness 1", "thickness 2", SQUARE)),
      /`solidify` takes one `thickness`/,
    );
    assert.throws(
      parse(block("mirror", "thickness 1", CUBE)),
      /`mirror` has no `thickness` — it takes `axis`, `replace`, `position`, `orientation`, `size` and the shapes it mirrors/,
    );
    assert.throws(
      parse(block("solidify", "axis x", SQUARE)),
      /`solidify` has no `axis` — it takes `thickness`, `offset`, `position`, `orientation`, `size` and the shapes it thickens/,
    );
    assert.throws(
      parse(block("bend", "angle 1", "offset 1", CUBE)),
      /`bend` has no `offset` — it takes `angle`, `axis`, `toward`, `segments`, `position`, `orientation`, `size` and the shapes it deforms/,
    );
    assert.throws(
      parse(block("mirror", "axis w", CUBE)),
      /`mirror` needs `axis` to name an axis — `axis x`, `axis y` or `axis z`/,
    );
    assert.throws(parse(block("mirror", "replace 1", CUBE)));
  });
});

describe("what mirror and solidify leave alone", () => {
  it("a script's own `mirror` and `solidify`, whatever they name", () => {
    build(
      `define mirror 2\ndefine solidify ${block("cube", "size 3")}\ncube { size mirror }\nsolidify`,
      (meshes) => {
        assert.equal(meshes.length, 2);
        boxNear(worldOf(at(meshes, 0)), [-1, -1, -1], [1, 1, 1]);
        boxNear(worldOf(at(meshes, 1)), [-1.5, -1.5, -1.5], [1.5, 1.5, 1.5]);
      },
    );
    build(
      `${block("define mirror", block("sphere", "size 4"))}\n${block("mirror", "position 1 0 0")}`,
      (meshes) => {
        assert.equal(meshes.length, 1);
        boxNear(worldOf(at(meshes, 0)), [-1, -2, -2], [3, 2, 2], 1e-4);
      },
    );
  });

  it("the option words outside its blocks, and a script's own inside them", () => {
    build(
      `define thickness 0.4\ndefine offset 1\ndefine replace 3\ndefine axis 2\n${block("cube", "size thickness offset replace", "position axis 0 0")}`,
      (meshes) =>
        boxNear(worldOf(at(meshes, 0)), [1.8, -0.5, -1.5], [2.2, 0.5, 1.5]),
    );
    // Inside the block the word begins the option, and a value follows.
    solid(
      `define thickness 0.4\n${block("solidify", "thickness thickness", SQUARE)}`,
      (world) => boxNear(world, [0, 0, -0.2], [2, 2, 0.2]),
    );
    // `x` after `axis` is a name: a script's own `x` does not change it.
    build(`define x 5\n${block("mirror", "axis x", CUBE)}`, (meshes) =>
      boxNear(worldOf(at(meshes, 1)), [-1.5, -0.5, -0.5], [-0.5, 0.5, 0.5]),
    );
  });

  it("the script's random sequence", () => {
    const after = (script: string) =>
      build(
        `seed 7\n${script}\ncube { position rnd 0 0 }`,
        (meshes) => boxOf(worldOf(at(meshes, meshes.length - 1))).min.x,
      );
    assert.equal(after(block("mirror", CUBE)), after(CUBE));
    assert.equal(
      after(block("solidify", "thickness 0.1", SQUARE)),
      after(SQUARE),
    );
  });
});

describe("a mirrored or a solidified shape in a boolean", () => {
  for (const engine of ["three-bvh-csg", "manifold"] as const) {
    it(`a solidified surface is cut as a solid by ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      const hole = 16 * Math.sin(Math.PI / 16) * 0.25 * 0.25;
      build(
        block(
          "difference",
          block("solidify", "thickness 0.2", SQUARE),
          block(
            "cylinder",
            "position 1 1 0",
            "orientation 0 0 0.5",
            "size 0.5 2 0.5",
          ),
        ),
        (meshes) => {
          assert.equal(meshes.length, 1);
          const world = worldOf(at(meshes, 0));
          boxNear(world, [0, 0, -0.1], [2, 2, 0.1]);
          near([volumeOf(world)], [0.8 - hole * 0.2], 1e-4);
        },
        { csgEngine: engine },
      );
      // And cuts as one: a slot through a cube.
      build(
        block(
          "difference",
          block("cube", "position 1 1 0", "size 1"),
          block("solidify", "thickness 0.2", SQUARE),
        ),
        (meshes) => {
          assert.equal(meshes.length, 1);
          near([volumeOf(worldOf(at(meshes, 0)))], [1 - 0.2], 1e-4);
        },
        { csgEngine: engine },
      );
    });

    it(`a shape and its reflection are joined and cut by ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      // Halves that meet on the plane, as one solid with a slot through.
      build(
        block(
          "difference",
          block("union", block("mirror", block("cube", "position 0.5 0 0"))),
          block("cube", "size 0.5 0.5 3"),
        ),
        (meshes) => {
          assert.equal(meshes.length, 1);
          const world = worldOf(at(meshes, 0));
          boxNear(world, [-1, -0.5, -0.5], [1, 0.5, 0.5]);
          near([volumeOf(world)], [2 - 0.25], 1e-4);
        },
        { csgEngine: engine },
      );
      // A boolean's result, mirrored.
      build(
        block(
          "mirror",
          block(
            "difference",
            block("cube", "position 1 0 0"),
            block("sphere", "position 1.5 0.5 0.5", "size 0.8"),
          ),
        ),
        (meshes) => {
          assert.equal(meshes.length, 2);
          const volumes = meshes.map((mesh) => volumeOf(worldOf(mesh)));
          assert.ok(at(volumes, 0) > 0.9 && at(volumes, 0) < 1);
          near([at(volumes, 1)], [at(volumes, 0)], 1e-6);
          boxNear(worldOf(at(meshes, 1)), [-1.5, -0.5, -0.5], [-0.5, 0.5, 0.5]);
        },
        { csgEngine: engine },
      );
    });
  }
});

describe("a mirrored or a solidified shape in the exports", () => {
  it("a solidified surface prints as one closed body", async () => {
    const slab = await shapeScriptToPrintableStl(
      block("solidify", "thickness 0.2", SQUARE),
      { unitScale: 10 },
    );
    assert.equal(slab.report.parts, 1);
    assert.equal(slab.report.bodies, 1);
    assert.equal(slab.report.genus, 0);
    assert.equal(slab.report.nonManifoldEdges, 0);
    assert.deepEqual(slab.report.warnings, []);
    assert.deepEqual(slab.report.skipped, []);
    near(
      [...slab.report.sizeMm].sort((a, b) => a - b),
      [2, 20, 20],
      1e-4,
    );
    near([slab.report.volumeMm3], [800], 1e-2);
    assert.equal(new DataView(slab.stl.buffer).getUint32(80, true), 12);

    // Without the block the fill is left out, as not a solid.
    const flat = await shapeScriptToPrintableStl(`cube\n${SQUARE}`);
    assert.equal(flat.report.skipped.length, 1);
  });

  it("prints closed whatever is thickened, mirrored and nested", async () => {
    const funnel = block(
      "lathe",
      block("path", "point 0.5 0", "point 0.5 1", "point 0.3 1.5"),
    );
    const cases: [string, { bodies: number; genus: number }][] = [
      [block("solidify", "thickness 0.2", WALL), { bodies: 1, genus: 0 }],
      [block("solidify", "thickness 0.1", "circle"), { bodies: 1, genus: 0 }],
      [block("solidify", "thickness 0.1", funnel), { bodies: 1, genus: 1 }],
      [
        block("solidify", "thickness 0.05", block("fill", 'text "A"')),
        { bodies: 1, genus: 1 },
      ],
      // Halves that meet on the plane fuse into one body.
      [
        block("mirror", block("cube", "position 0.5 0 0")),
        { bodies: 1, genus: 0 },
      ],
      [
        block("mirror", "axis y", block("sphere", "position 0 0.4 0")),
        { bodies: 1, genus: 0 },
      ],
      [block("mirror", CUBE), { bodies: 2, genus: -1 }],
      [
        block("mirror", "replace", block("cone", "position 1 0 0")),
        { bodies: 1, genus: 0 },
      ],
      [
        block(
          "mirror",
          block(
            "solidify",
            "thickness 0.1",
            "offset 1",
            block(
              "extrude",
              block("path", "point 0 0", "point 1 0", "point 1 1"),
            ),
          ),
        ),
        { bodies: 1, genus: 0 },
      ],
      [
        block(
          "bend",
          "angle 0.5",
          block(
            "solidify",
            "thickness 0.1",
            block(
              "extrude",
              "size 1 1 0.5",
              block("path", "point 0 0", "point 0 3"),
            ),
          ),
        ),
        { bodies: 1, genus: 0 },
      ],
      [
        `scale -1 1 1\n${block("solidify", "thickness 0.1", "offset 1", WALL)}`,
        { bodies: 1, genus: 0 },
      ],
      [
        block("solidify", "thickness 0.1", "scale 1 -1 1", WALL),
        { bodies: 1, genus: 0 },
      ],
    ];
    for (const [script, expected] of cases) {
      const { report } = await shapeScriptToPrintableStl(script);
      assert.deepEqual(report.skipped, [], script);
      assert.equal(report.nonManifoldEdges, 0, script);
      assert.equal(report.bodies, expected.bodies, script);
      assert.equal(report.genus, expected.genus, script);
      assert.ok(report.volumeMm3 > 0, script);
    }
  });

  it("is written to STL, GLB and USDZ, and reported", async () => {
    const SLAB = block("solidify", "thickness 0.2", SQUARE);
    const stl = await shapeScriptToStl(SLAB);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), 12);
    assert.equal(stl.byteLength, 84 + 12 * 50);

    const PAIR = block("mirror", CUBE);
    const pair = await shapeScriptToStl(PAIR);
    assert.equal(new DataView(pair.buffer).getUint32(80, true), 24);

    const glb = await shapeScriptToGlb(PAIR);
    const view = new DataView(glb.buffer);
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))),
    ) as {
      meshes: { primitives: { attributes: Record<string, number> }[] }[];
      accessors: { count: number; min?: number[]; max?: number[] }[];
    };
    assert.equal(json.meshes.length, 2);
    const bounds = json.meshes.map((mesh) => {
      const attributes = at(mesh.primitives, 0).attributes;
      assert.ok(attributes.NORMAL !== undefined, "normals are written");
      return at(json.accessors, attributes.POSITION ?? -1);
    });
    near(defined(at(bounds, 0).min), [0.5, -0.5, -0.5]);
    near(defined(at(bounds, 1).max), [-0.5, 0.5, 0.5]);

    const usdz = await shapeScriptToUsdz(SLAB);
    assert.ok(usdz.byteLength > 1000);
    assert.equal(new TextDecoder().decode(usdz.subarray(0, 2)), "PK");

    build(SLAB, (meshes) => {
      const report = shapeReportOf(at(meshes, 0));
      assert.equal(report.triangles, 12);
      assert.deepEqual(report.warnings, []);
      near(defined(report.size), [2, 2, 0.2]);
    });
  });
});
