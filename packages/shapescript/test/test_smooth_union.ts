// `smoothUnion { blend b; ball x y z radius r; capsule … }`: balls and
// capsules joined into one body with a fillet where they meet. The grid
// first (what is known of it before anything is measured), the function the
// body is the negative side of, and the mesh on its own: closed by its own
// indices, facing out, on the function's surface, with the volume its parts
// have. Then the block in a script: what it takes, what it refuses and why,
// and that a boolean and every export read it as a solid. Then the sample, a
// teddy bear, with its ears moved. Last `smoothDifference`,
// `smoothIntersection` and `shell`, which are the same function turned over.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  DEFAULT_SMOOTH_RESOLUTION,
  MAX_SMOOTH_INTERSECTION_PARTS,
  MAX_SMOOTH_PARTS,
  MAX_SMOOTH_RESOLUTION,
  MAX_SMOOTH_WORK,
  MIN_SMOOTH_RESOLUTION,
  SmoothUnionOverflow,
  smoothAxisGap,
  smoothResolutionWithin,
  smoothUnionDistance,
  smoothUnionGeometry,
  smoothUnionGrid,
  type SmoothHow,
  type SmoothPart,
  type SmoothVector,
} from "../src/shapescript/smoothUnion";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  ShapeScriptLimitError,
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
  type CsgEngine,
} from "../src/shapescript/toThreeJS";
import { loadManifold } from "../src/shapescript/manifoldModule";
import { shapeReportOf } from "../src/shapescript/report";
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

/** The mesh of `parts` at a blend and a resolution. */
const meshOf = (
  parts: readonly SmoothPart[],
  blend: number,
  resolution: number,
): THREE.BufferGeometry =>
  smoothUnionGeometry(parts, blend, smoothUnionGrid(parts, blend, resolution));

const pointOf = (geometry: THREE.BufferGeometry, i: number): THREE.Vector3 =>
  new THREE.Vector3().fromBufferAttribute(geometry.getAttribute("position"), i);

/** A mesh's triangles, as the three vertices each names (a boolean's answer
 *  may have no index: its vertices are then three to a triangle, in order). */
function trianglesOf(geometry: THREE.BufferGeometry): number[][] {
  const index = geometry.index;
  const corners = index?.count ?? geometry.getAttribute("position").count;
  const triangles: number[][] = [];
  for (let i = 0; i < corners; i += 3)
    triangles.push(
      [i, i + 1, i + 2].map((corner) => (index ? index.getX(corner) : corner)),
    );
  return triangles;
}

/** What a mesh is as a surface, read from its indices alone (no vertex is
 *  taken for another because it is at the same place):
 *  - `open`: edges not shared by exactly two triangles that run opposite
 *    ways along them, and triangles that name a vertex twice. 0 for a
 *    closed surface that faces one way throughout.
 *  - `bodies`: the pieces no edge joins.
 *  - `euler`: vertices − edges + triangles, 2 a body with no hole through it.
 *  - `unused`: vertices no triangle names. */
function surfaceOf(geometry: THREE.BufferGeometry): {
  open: number;
  bodies: number;
  euler: number;
  unused: number;
} {
  const count = geometry.getAttribute("position").count;
  const triangles = trianglesOf(geometry);
  const edges = new Map<number, number>();
  const group = Array.from({ length: count }, (_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (at(group, root) !== root) root = at(group, root);
    while (at(group, i) !== root) [group[i], i] = [root, at(group, i)];
    return root;
  };
  const used = new Set<number>();
  let open = 0;
  for (const triangle of triangles) {
    if (new Set(triangle).size < 3) open++;
    triangle.forEach((from, i) => {
      const to = at(triangle, (i + 1) % 3);
      const key = from * count + to;
      edges.set(key, (edges.get(key) ?? 0) + 1);
      group[find(from)] = find(to);
      used.add(from);
    });
  }
  for (const [key, times] of edges) {
    const from = Math.floor(key / count);
    const to = key % count;
    if (times !== 1 || edges.get(to * count + from) !== 1) open++;
  }
  return {
    open,
    bodies: new Set([...used].map(find)).size,
    euler: used.size - edges.size / 2 + triangles.length,
    unused: count - used.size,
  };
}

/** The volume a surface encloses; positive when its triangles face out. */
function volumeOf(geometry: THREE.BufferGeometry): number {
  let volume = 0;
  for (const [a, b, c] of trianglesOf(geometry) as [number, number, number][])
    volume +=
      pointOf(geometry, a).dot(
        pointOf(geometry, b).cross(pointOf(geometry, c)),
      ) / 6;
  return volume;
}

/** The least area of a mesh's triangles. */
function leastArea(geometry: THREE.BufferGeometry): number {
  let least = Infinity;
  for (const [a, b, c] of trianglesOf(geometry) as [number, number, number][]) {
    const origin = pointOf(geometry, a);
    least = Math.min(
      least,
      pointOf(geometry, b)
        .sub(origin)
        .cross(pointOf(geometry, c).sub(origin))
        .length() / 2,
    );
  }
  return least;
}

/** How many of a mesh's vertices are at a place another is at. */
function coincident(geometry: THREE.BufferGeometry): number {
  const count = geometry.getAttribute("position").count;
  const places = new Set<string>();
  for (let i = 0; i < count; i++)
    places.add(pointOf(geometry, i).toArray().join(","));
  return count - places.size;
}

/** The widest angle, in degrees, the surface turns by along one edge of the
 *  mesh: between the normals at the edge's two ends, of the edges whose
 *  middle `where` accepts. A crease is a wide turn however fine the grid; a
 *  fillet's turn is the edge's length over the fillet's radius. (The
 *  triangles' own faces say less: Marching Cubes draws slivers, which face
 *  any way.) */
function sharpestFold(
  geometry: THREE.BufferGeometry,
  where: (middle: THREE.Vector3) => boolean = () => true,
): number {
  const normals = geometry.getAttribute("normal");
  const normalAt = (i: number): THREE.Vector3 =>
    new THREE.Vector3().fromBufferAttribute(normals, i);
  let sharpest = 0;
  for (const triangle of trianglesOf(geometry))
    triangle.forEach((from, i) => {
      const to = at(triangle, (i + 1) % 3);
      if (to < from) return;
      const middle = pointOf(geometry, from)
        .add(pointOf(geometry, to))
        .multiplyScalar(0.5);
      if (where(middle))
        sharpest = Math.max(
          sharpest,
          THREE.MathUtils.radToDeg(normalAt(from).angleTo(normalAt(to))),
        );
    });
  return sharpest;
}

/** How far the farthest vertex is from the surface of the function, in
 *  cells of the grid. */
function offSurface(
  geometry: THREE.BufferGeometry,
  parts: readonly SmoothPart[],
  blend: number,
  cell: number,
): number {
  let worst = 0;
  const count = geometry.getAttribute("position").count;
  for (let i = 0; i < count; i++)
    worst = Math.max(
      worst,
      Math.abs(
        smoothUnionDistance(parts, blend, pointOf(geometry, i).toArray()),
      ),
    );
  return worst / cell;
}

function boxOf(geometry: THREE.BufferGeometry): THREE.Box3 {
  geometry.computeBoundingBox();
  return geometry.boundingBox ?? new THREE.Box3();
}
const sizeOf = (geometry: THREE.BufferGeometry): number[] =>
  boxOf(geometry).getSize(new THREE.Vector3()).toArray();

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

const BALL_VOLUME = (4 / 3) * Math.PI;
/** The volume of a capsule `length` long between its ends. */
const capsuleVolume = (length: number, radius: number): number =>
  Math.PI * radius ** 2 * length + BALL_VOLUME * radius ** 3;
/** The volume two balls of radius 1 cover, their centres `apart`. */
const twoBalls = (apart: number): number =>
  2 * BALL_VOLUME - (Math.PI * (2 - apart) ** 2 * (apart + 4)) / 12;

/** Parts at random: balls and capsules in a box 4 across. The same every
 *  time. */
function scatter(count: number): SmoothPart[] {
  let state = 1;
  const next = (): number =>
    (state = (state * 16807) % 2147483647) / 2147483647;
  const place = (): SmoothVector => [next() * 4, next() * 4, next() * 4];
  return Array.from({ length: count }, (_, i) =>
    i % 2
      ? { kind: "ball", centre: place(), radius: 0.2 + next() * 0.3 }
      : capsule(place(), place(), 0.15 + next() * 0.1),
  );
}

/** A bear, as the sample's is built. */
const BEAR: SmoothPart[] = [
  capsule([0, 0.62, 0], [0, 0.92, 0], 0.66),
  ball(0, 1.8, 0.04, 0.56),
  ball(0, 1.68, 0.5, 0.24),
  ...[-1, 1].flatMap((side) => [
    ball(side * 0.42, 2.28, 0, 0.2),
    capsule([side * 0.58, 1.25, 0.1], [side * 0.98, 0.72, 0.42], 0.19),
    capsule([side * 0.38, 0.32, 0.3], [side * 0.55, 0.26, 0.95], 0.25),
  ]),
];

describe("smoothUnionGrid", () => {
  it("has `resolution` cubic cells along the longest side of the parts' box", () => {
    const parts = [ball(0, 0, 0, 1), capsule([0, 0, 0], [3, 0, 0], 0.5)];
    const grid = smoothUnionGrid(parts, 0, 40);
    near(grid.box.min, [-1, -1, -1]);
    near(grid.box.max, [3.5, 1, 1]);
    near([grid.cell], [4.5 / 40]);
    // The box in cells, rounded up, and one cell more on every side.
    assert.deepEqual(grid.cells, [42, 20, 20]);
    assert.equal(grid.points, 43 * 21 * 21);
    // About the box's centre.
    near(
      grid.origin.map(
        (start, a) => start + (at(grid.cells, a) * grid.cell) / 2,
      ),
      [1.25, 0, 0],
    );
  });

  it("keeps the cell whatever the blend, and makes room for it", () => {
    const parts = [ball(0, 0, 0, 1), ball(1.5, 0, 0, 1)];
    const plain = smoothUnionGrid(parts, 0, 35);
    for (const blend of [0.1, 0.5, 2]) {
      const grid = smoothUnionGrid(parts, blend, 35);
      assert.equal(grid.cell, plain.cell);
      const room = blend * (1 - Math.SQRT1_2);
      for (const a of [0, 1, 2]) {
        const side = at(grid.box.max, a) - at(grid.box.min, a) + 2 * room;
        assert.equal(at(grid.cells, a), Math.ceil(side / grid.cell - 1e-9) + 2);
      }
    }
    // One part has nothing to blend with: no room is made.
    assert.deepEqual(
      smoothUnionGrid([ball(0, 0, 0, 1)], 5, 10).cells,
      [12, 12, 12],
    );
  });

  it("has its outermost points outside the body, by nearly a cell or more", () => {
    for (const [parts, blend] of [
      [scatter(40), 0.6],
      [scatter(40), 0],
      // As many parts at one place as the room allows for: the most a blend
      // swells a body.
      [Array.from({ length: 9 }, () => ball(0, 0, 0, 0.5)), 2],
      [BEAR, 0.16],
    ] as const) {
      const grid = smoothUnionGrid(parts, blend, 12);
      const [nx, ny, nz] = grid.cells;
      let least = Infinity;
      for (let k = 0; k <= nz; k++)
        for (let j = 0; j <= ny; j++)
          for (let i = 0; i <= nx; i++) {
            if (i % nx && j % ny && k % nz) continue;
            least = Math.min(
              least,
              smoothUnionDistance(
                parts,
                blend,
                [i, j, k].map(
                  (n, a) => at(grid.origin, a) + n * grid.cell,
                ) as SmoothVector,
              ),
            );
          }
      assert.ok(least > grid.cell * 0.99, `${least} of ${grid.cell}`);
    }
  });

  it("counts its work before anything is measured", () => {
    // One ball: its distance at every point within a cell of its box, which
    // is the whole grid.
    const one = smoothUnionGrid([ball(0, 0, 0, 1)], 0, 20);
    assert.equal(one.points, 23 ** 3);
    assert.equal(one.work, 2 * 23 ** 3);
    // A small ball far from a large one is measured near itself alone.
    const two = smoothUnionGrid([ball(0, 0, 0, 1), ball(8, 0, 0, 0.25)], 0, 40);
    assert.ok(two.work < two.points * 1.5, `${two.work} of ${two.points}`);
    // More blend reaches further, and a finer grid has more points.
    const parts = scatter(20);
    const work = (blend: number, resolution: number) =>
      smoothUnionGrid(parts, blend, resolution).work;
    assert.ok(work(0.5, 32) > work(0.1, 32));
    assert.ok(work(0.1, 64) > 4 * work(0.1, 32));
    assert.ok(
      work(0.1, 32) <=
        (parts.length + 1) * smoothUnionGrid(parts, 0.1, 32).points,
    );
  });

  it("finds the finest resolution within a bound", () => {
    const parts = scatter(20);
    const bound = 2_000_000;
    const finest = smoothResolutionWithin(parts, 0.1, 256, bound);
    assert.ok(finest !== undefined && finest > 32 && finest < 256);
    assert.ok(smoothUnionGrid(parts, 0.1, finest).work <= bound);
    assert.ok(smoothUnionGrid(parts, 0.1, finest + 1).work > bound);
    // Never finer than asked, and nothing where the coarsest is too much.
    assert.equal(smoothResolutionWithin(parts, 0.1, 16, bound), 16);
    assert.equal(smoothResolutionWithin(parts, 0.1, 256, 100), undefined);
    // The package's own bound takes a ball at the finest resolution.
    assert.equal(
      smoothResolutionWithin([ball(0, 0, 0, 1)], 0, MAX_SMOOTH_RESOLUTION),
      MAX_SMOOTH_RESOLUTION,
    );
  });
});

describe("smoothUnionDistance", () => {
  it("is a part's own distance where no other part is within the blend", () => {
    const parts = [ball(0, 0, 0, 1), capsule([4, 0, 0], [4, 2, 0], 0.5)];
    for (const blend of [0, 0.3, 1]) {
      near([smoothUnionDistance(parts, blend, [-2, 0, 0])], [1]);
      near([smoothUnionDistance(parts, blend, [0, 0.5, 0])], [-0.5]);
      near([smoothUnionDistance(parts, blend, [5.5, 1, 0])], [1]);
      // Past an end of the capsule: from the end, not from its line.
      near([smoothUnionDistance(parts, blend, [4, 4, 0])], [1.5]);
      near([smoothUnionDistance(parts, blend, [7, 6, 0])], [4.5]);
    }
  });

  it("is the nearest distance at a blend of 0: a plain union", () => {
    const parts = scatter(12);
    for (const place of scatter(30).map((part) =>
      part.kind === "ball" ? part.centre : part.from,
    )) {
      const each = parts.map((part) => smoothUnionDistance([part], 0, place));
      assert.equal(smoothUnionDistance(parts, 0, place), Math.min(...each));
    }
  });

  it("fillets two surfaces that meet square with an arc of the blend's radius", () => {
    // Two long capsules crossing at a right angle are, near the crossing and
    // in the plane across both, two walls: x = 1 and y = 1.
    const parts = [
      capsule([0, -50, 0], [0, 50, 0], 1),
      capsule([-50, 0, 0], [50, 0, 0], 1),
    ];
    const blend = 0.4;
    for (const turn of [0.1, 0.5, 1, 1.4]) {
      // On the arc of radius `blend` about (1 + blend, 1 + blend).
      const x = 1 + blend - blend * Math.cos(turn);
      const y = 1 + blend - blend * Math.sin(turn);
      near([smoothUnionDistance(parts, blend, [x, y, 0])], [0], 1e-12);
    }
    // And is the walls themselves from where the arc meets them.
    near([smoothUnionDistance(parts, blend, [1, 1.4, 0])], [0], 1e-12);
    near([smoothUnionDistance(parts, blend, [1, 3, 0])], [0], 1e-12);
  });

  it("does not depend on the order of the parts", () => {
    const parts = scatter(16);
    const turned = [...parts].reverse();
    for (const place of scatter(30).map((part) =>
      part.kind === "ball" ? part.centre : part.from,
    ))
      near(
        [smoothUnionDistance(turned, 0.5, place)],
        [smoothUnionDistance(parts, 0.5, place)],
        1e-12,
      );
  });

  it("joins two balls across a gap of up to 2 − √2 of the blend", () => {
    // Halfway across a gap `g` each ball is `g / 2` away, so the function is
    // `b − √2 (b − g / 2)` there: 0 at `g = (2 − √2) b`.
    const bodies = (gap: number): number => {
      const geometry = meshOf(
        [ball(0, 0, 0, 1), ball(2 + gap, 0, 0, 1)],
        1,
        40,
      );
      try {
        const surface = surfaceOf(geometry);
        assert.equal(surface.open, 0);
        return surface.bodies;
      } finally {
        geometry.dispose();
      }
    };
    assert.equal(bodies(0.5), 1);
    assert.equal(bodies(0.7), 2);
  });
});

describe("smoothUnionGeometry", () => {
  it("draws a ball as one closed surface, indexed, facing out", () => {
    for (const resolution of [4, 5, 8, 16, 33, 64]) {
      const geometry = meshOf([ball(0, 0, 0, 1)], 0, resolution);
      assert.ok(geometry.index, "the mesh is indexed");
      const surface = surfaceOf(geometry);
      assert.deepEqual(
        surface,
        { open: 0, bodies: 1, euler: 2, unused: 0 },
        `at ${resolution}`,
      );
      assert.ok(volumeOf(geometry) > 0);
      // Every vertex is between two triangles' worth of others: one vertex
      // for an edge of the grid, never one for each triangle.
      assert.equal(
        geometry.getAttribute("position").count,
        (geometry.index?.count ?? 0) / 6 + 2,
      );
      geometry.dispose();
    }
  });

  it("has the volume of its part, nearer as the grid is finer", () => {
    const error = (resolution: number): number => {
      const geometry = meshOf([ball(0.1, -0.2, 0.3, 1)], 0, resolution);
      const volume = volumeOf(geometry);
      geometry.dispose();
      // A vertex is where the distance, taken as straight along an edge of
      // the grid, is 0: inside the ball, never outside it.
      assert.ok(volume < BALL_VOLUME, `${volume} at ${resolution}`);
      return (BALL_VOLUME - volume) / BALL_VOLUME;
    };
    const errors = [16, 32, 64].map(error);
    assert.ok(at(errors, 0) < 0.012, `${errors}`);
    assert.ok(at(errors, 2) < 0.0008, `${errors}`);
    // Twice as fine is about four times as near.
    assert.ok(at(errors, 0) / at(errors, 1) > 3, `${errors}`);
    assert.ok(at(errors, 1) / at(errors, 2) > 3, `${errors}`);

    const pill = meshOf([capsule([-1, 0, 0], [1, 0.5, 0.25], 0.4)], 0, 64);
    const exact = capsuleVolume(Math.hypot(2, 0.5, 0.25), 0.4);
    assert.ok(Math.abs(volumeOf(pill) - exact) < exact * 0.01);
    near(sizeOf(pill), [2.8, 1.3, 1.05], 0.01);
    pill.dispose();
  });

  it("puts every vertex on the function's surface, to a small part of a cell", () => {
    // A ball's distance is nearly straight along an edge of the grid; where
    // parts blend it bends, and the vertex is further off.
    for (const [parts, blend, resolution, most] of [
      [[ball(0, 0, 0, 1)], 0, 24, 0.02],
      [BEAR, 0.16, 48, 0.15],
      [BEAR, 0.4, 32, 0.15],
      [scatter(30), 0.2, 48, 0.15],
    ] as const) {
      const grid = smoothUnionGrid(parts, blend, resolution);
      const geometry = smoothUnionGeometry(parts, blend, grid);
      assert.equal(surfaceOf(geometry).open, 0);
      const off = offSurface(geometry, parts, blend, grid.cell);
      assert.ok(off < most, `${off} of a cell`);
      geometry.dispose();
    }
  });

  it("has unit normals along the function's gradient, out of every triangle", () => {
    const sphere = meshOf([ball(0.2, 0, 0, 1)], 0, 24);
    const normal = sphere.getAttribute("normal");
    for (let i = 0; i < normal.count; i++) {
      const drawn = new THREE.Vector3().fromBufferAttribute(normal, i);
      near([drawn.length()], [1], 1e-6);
      const exact = pointOf(sphere, i).sub(new THREE.Vector3(0.2, 0, 0));
      assert.ok(drawn.angleTo(exact) < 0.01, `${drawn.angleTo(exact)}`);
    }
    sphere.dispose();

    const bear = meshOf(BEAR, 0.16, 48);
    const normals = bear.getAttribute("normal");
    for (const triangle of trianglesOf(bear) as [number, number, number][]) {
      const [a, b, c] = triangle.map((i) => pointOf(bear, i)) as [
        THREE.Vector3,
        THREE.Vector3,
        THREE.Vector3,
      ];
      const facing = b.sub(a).cross(c.sub(a));
      for (const i of triangle)
        assert.ok(
          new THREE.Vector3().fromBufferAttribute(normals, i).dot(facing) > 0,
        );
    }
    bear.dispose();
  });

  it("keeps its vertices apart where the surface passes through points of the grid", () => {
    // A ball of radius 5 about the origin on a grid whose points are the
    // whole numbers, or the halves: its surface passes through (5, 0, 0) and
    // through (3, 4, 0) and the like, each with two or three of its
    // neighbours inside. The distance there is 0 to the last bit, and every
    // edge from such a point to the inside would put its vertex on it.
    for (const resolution of [10, 20, 40]) {
      const parts = [ball(0, 0, 0, 5)];
      const grid = smoothUnionGrid(parts, 0, resolution);
      assert.equal(at(grid.origin, 0), -5 - grid.cell);
      assert.equal(smoothUnionDistance(parts, 0, [3, 4, 0]), 0);
      assert.equal(smoothUnionDistance(parts, 0, [0, -4, 3]), 0);
      const geometry = smoothUnionGeometry(parts, 0, grid);
      assert.equal(surfaceOf(geometry).open, 0);
      assert.equal(coincident(geometry), 0);
      assert.ok(leastArea(geometry) > grid.cell ** 2 * 1e-5);
      geometry.dispose();
    }
  });

  it("closes whatever the parts: many, overlapping, thin, and at any blend", () => {
    const parts = scatter(60);
    for (const [blend, resolution] of [
      [0, 40],
      [0.05, 40],
      [0.3, 40],
      [1.5, 24],
      [0.3, 7],
    ] as const) {
      const geometry = meshOf(parts, blend, resolution);
      const surface = surfaceOf(geometry);
      assert.equal(surface.open, 0, `blend ${blend} at ${resolution}`);
      assert.equal(surface.unused, 0);
      assert.equal(coincident(geometry), 0);
      assert.ok(volumeOf(geometry) > 0);
      geometry.dispose();
    }
  });

  it("swells with the blend and is the plain union without one", () => {
    const parts = [ball(0, 0, 0, 1), ball(1.2, 0, 0, 1)];
    const volumes = [0, 0.1, 0.3, 0.6].map((blend) => {
      const geometry = meshOf(parts, blend, 64);
      const volume = volumeOf(geometry);
      geometry.dispose();
      return volume;
    });
    const exact = twoBalls(1.2);
    assert.ok(Math.abs(at(volumes, 0) - exact) < exact * 0.002, `${volumes}`);
    volumes.forEach((volume, i) =>
      assert.ok(i === 0 || volume > at(volumes, i - 1), `${volumes}`),
    );
    // And no blend fills in more than the fillet's own room.
    assert.ok(at(volumes, 3) < exact * 1.1, `${volumes}`);
  });

  it("folds at the join without a blend and not with one", () => {
    const parts = [ball(0, 0, 0, 1), ball(1.2, 0, 0, 1)];
    const crease = meshOf(parts, 0, 48);
    const fillet = meshOf(parts, 0.4, 48);
    assert.ok(sharpestFold(crease) > 50, `${sharpestFold(crease)}`);
    assert.ok(sharpestFold(fillet) < 20, `${sharpestFold(fillet)}`);
    crease.dispose();
    fillet.dispose();
  });

  it("draws the same body whatever order its parts are in, and a mirrored one mirrored", () => {
    const parts = scatter(16);
    const drawn = meshOf(parts, 0.3, 32);
    const turned = meshOf([...parts].reverse(), 0.3, 32);
    assert.equal(
      turned.getAttribute("position").count,
      drawn.getAttribute("position").count,
    );
    near([volumeOf(turned)], [volumeOf(drawn)], 1e-6);
    drawn.dispose();
    turned.dispose();

    const bear = meshOf(BEAR, 0.16, 48);
    const box = boxOf(bear);
    near([box.min.x], [-box.max.x], 1e-6);
    const flipped = meshOf(
      BEAR.map((part) =>
        part.kind === "ball"
          ? ball(-part.centre[0], part.centre[1], part.centre[2], part.radius)
          : capsule(
              [-part.from[0], part.from[1], part.from[2]],
              [-part.to[0], part.to[1], part.to[2]],
              part.radius,
            ),
      ),
      0.16,
      48,
    );
    near([volumeOf(flipped)], [volumeOf(bear)], 1e-6);
    bear.dispose();
    flipped.dispose();
  });

  it("stops at the vertices it may have", () => {
    const parts = [ball(0, 0, 0, 1)];
    const grid = smoothUnionGrid(parts, 0, 32);
    const whole = smoothUnionGeometry(parts, 0, grid);
    const count = whole.getAttribute("position").count;
    whole.dispose();
    const exact = smoothUnionGeometry(parts, 0, grid, count);
    assert.equal(exact.getAttribute("position").count, count);
    exact.dispose();
    assert.throws(
      () => smoothUnionGeometry(parts, 0, grid, count - 1),
      (error: unknown) =>
        error instanceof SmoothUnionOverflow &&
        error.vertices === count - 1 &&
        error.layers === at(grid.cells, 2) &&
        error.layer < error.layers,
    );
    assert.throws(
      () => smoothUnionGeometry(parts, 0, grid, 0),
      SmoothUnionOverflow,
    );
  });

  it("is empty where every part is thinner than the grid can hold", () => {
    const parts = [ball(0.013, 0.021, 0.017, 1), ball(40.5, 0.3, 0.2, 0.01)];
    const lost = meshOf([at(parts, 1), ball(0.3, 40.2, 0.1, 0.01)], 0, 16);
    assert.equal(lost.getAttribute("position").count, 0);
    assert.equal(lost.index?.count, 0);
    lost.dispose();
    // And a part that is, beside one that is not, is left out alone.
    const kept = meshOf(parts, 0, 64);
    assert.deepEqual(surfaceOf(kept), {
      open: 0,
      bodies: 1,
      euler: 2,
      unused: 0,
    });
    kept.dispose();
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

/** The one mesh a script draws, in world space. */
function solid<T>(
  script: string,
  check: (world: THREE.BufferGeometry) => T,
  engine?: CsgEngine,
) {
  return build(
    script,
    (meshes) => {
      assert.equal(meshes.length, 1);
      const mesh = at(meshes, 0);
      const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      try {
        return check(world);
      } finally {
        world.dispose();
      }
    },
    engine ? { csgEngine: engine } : {},
  );
}

const refused = (script: string, why: RegExp) =>
  assert.throws(() => build(script, () => undefined), why);

/** `smoothUnion { <lines> }`, one statement a line. */
const union = (...lines: string[]) => `smoothUnion {\n ${lines.join("\n ")}\n}`;
/** A block's lines, set one step in: for inside another block. */
const inset = (script: string) => script.replace(/\n/g, "\n ");

const ONE = union("blend 0", "ball 0 0 0 radius 1");
const PAIR = union(
  "blend 0.3",
  "resolution 32",
  "ball 0 0 0 radius 1",
  "ball 1.2 0 0 radius 0.6",
);
const count = (geometry: THREE.BufferGeometry): number =>
  geometry.getAttribute("position").count;

describe("smoothUnion in a script", () => {
  it("draws its parts as one closed body", () => {
    solid(ONE, (world) => {
      assert.deepEqual(surfaceOf(world), {
        open: 0,
        bodies: 1,
        euler: 2,
        unused: 0,
      });
      near(sizeOf(world), [2, 2, 2], 1e-3);
      assert.ok(Math.abs(volumeOf(world) - BALL_VOLUME) < BALL_VOLUME * 0.002);
    });
    solid(
      union(
        "blend 0.2",
        "ball 0 0 0 radius 1",
        "capsule 0 0 0 0 2 0 radius 0.4",
        "capsule -1.5 0.5 0 1.5 0.5 0 radius 0.3",
      ),
      (world) => {
        assert.deepEqual(surfaceOf(world), {
          open: 0,
          bodies: 1,
          euler: 2,
          unused: 0,
        });
        near(
          [...boxOf(world).min.toArray(), ...boxOf(world).max.toArray()],
          [-1.8, -1, -1, 1.8, 2.4, 1],
          0.01,
        );
      },
    );
  });

  it("is drawn at 48 cells, or at the `resolution` it names", () => {
    assert.equal(DEFAULT_SMOOTH_RESOLUTION, 48);
    const drawn = (script: string) => solid(script, count);
    const at48 = meshOf([ball(0, 0, 0, 1)], 0, 48);
    const at20 = meshOf([ball(0, 0, 0, 1)], 0, 20);
    assert.equal(drawn(ONE), count(at48));
    assert.equal(
      drawn(union("blend 0", "resolution 20", "ball 0 0 0 radius 1")),
      count(at20),
    );
    // `detail` is not the resolution.
    assert.equal(drawn(`detail 8\n${ONE}`), count(at48));
    at48.dispose();
    at20.dispose();
  });

  it("changes the fillet with `blend` and the grid with `resolution`, each alone", () => {
    const parts = [ball(0, 0, 0, 1), ball(1.2, 0, 0, 0.6)];
    const drawn = (blend: number, resolution: number) =>
      solid(
        union(
          `blend ${blend}`,
          `resolution ${resolution}`,
          "ball 0 0 0 radius 1",
          "ball 1.2 0 0 radius 0.6",
        ),
        (world) => ({
          volume: volumeOf(world),
          off: offSurface(world, parts, blend, 2.8 / resolution),
          count: count(world),
        }),
      );
    // The same blend on a finer grid is the same body, drawn finer.
    const coarse = drawn(0.3, 24);
    const fine = drawn(0.3, 72);
    assert.ok(coarse.off < 0.08 && fine.off < 0.08);
    assert.ok(fine.count > 8 * coarse.count);
    assert.ok(Math.abs(fine.volume - coarse.volume) < fine.volume * 0.01);
    // The same grid with more blend is a fuller body on the same cells.
    const fuller = drawn(0.6, 24);
    assert.ok(fuller.off < 0.08);
    assert.ok(fuller.volume > coarse.volume * 1.01);
  });

  it("takes the block's `radius` for the parts that name none", () => {
    solid(
      union(
        "blend 0",
        "radius 0.25",
        "ball 0 0 0",
        "capsule 2 0 0 2 1 0",
        "ball 4 0 0 radius 0.5",
      ),
      (world) => {
        assert.equal(surfaceOf(world).bodies, 3);
        near(sizeOf(world), [4.75, 1.75, 1], 0.02);
      },
    );
  });

  it("reads one to three coordinates, vectors, and what a loop makes", () => {
    solid(
      union("blend 0", "radius 0.5", "ball 2", "ball 0 3", "ball 0 0 4"),
      (world) => near(sizeOf(world), [3, 4, 5], 0.01),
    );
    solid(
      `define a (1 2 3)\ndefine b (1 4 3)\n${union("blend 0", "radius 0.5", "capsule a b", "ball a")}`,
      (world) => {
        near(boxOf(world).min.toArray(), [0.5, 1.5, 2.5], 0.01);
        near(boxOf(world).max.toArray(), [1.5, 4.5, 3.5], 0.01);
      },
    );
    solid(
      union(
        "blend 0.2",
        "define step 0.5",
        "for i in 0 to 4 {",
        " ball i * step 0 0 radius 0.4 - i / 20",
        " for j in 1 to 2 {",
        "  capsule i * step 0 0 i * step j / 2 0 radius 0.1",
        " }",
        "}",
      ),
      (world) => {
        assert.equal(surfaceOf(world).open, 0);
        assert.equal(surfaceOf(world).bodies, 1);
        // The blend swells the thin end by a little.
        near([boxOf(world).max.y], [1.1], 0.03);
        near([boxOf(world).min.x, boxOf(world).max.x], [-0.4, 2.2], 0.03);
      },
    );
  });

  it("is placed, sized, coloured and named as a shape is", () => {
    build(
      union(
        "blend 0",
        "position 1 2 3",
        "orientation 0 0 0.5",
        "size 2 1 1",
        "color 1 0 0",
        "roughness 0.25",
        'name "blob"',
        "capsule 0 0 0 0 1 0 radius 0.5",
      ),
      (meshes) => {
        const mesh = at(meshes, 0);
        assert.equal(mesh.name, "blob");
        const material = mesh.material as THREE.MeshStandardMaterial;
        assert.deepEqual(material.color.toArray(), [1, 0, 0]);
        assert.equal(material.roughness, 0.25);
        const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        // Twice as wide, and turned a quarter about X: its length runs to -Z.
        near(sizeOf(world), [2, 1, 2], 0.01);
        near(
          boxOf(world).getCenter(new THREE.Vector3()).toArray(),
          [1, 2, 2.5],
          0.01,
        );
        world.dispose();
      },
    );
    // Under the block's transform and the scope's material.
    solid(`translate 5 0 0\nscale 2\n${ONE}`, (world) => {
      near(sizeOf(world), [4, 4, 4], 0.01);
      near([boxOf(world).min.x], [3], 0.01);
    });
    build(`color 0 0 1\n${ONE}`, (meshes) =>
      assert.deepEqual(
        (at(meshes, 0).material as THREE.MeshStandardMaterial).color.toArray(),
        [0, 0, 1],
      ),
    );
  });

  it("is a value like any shape", () => {
    build(`define blob ${PAIR}\nblob\nblob {\n position 0 5 0\n}`, (meshes) => {
      assert.equal(meshes.length, 2);
      near([at(meshes, 1).getWorldPosition(new THREE.Vector3()).y], [5]);
    });
  });

  it("warns and draws at the finest, over the finest resolution", () => {
    build(
      union("blend 0", "resolution 300", "ball 0 0 0 radius 1"),
      (meshes, warnings) => {
        const finest = meshOf([ball(0, 0, 0, 1)], 0, MAX_SMOOTH_RESOLUTION);
        assert.equal(count(at(meshes, 0).geometry), count(finest));
        finest.dispose();
        assert.deepEqual(warnings, [
          "`smoothUnion` (line 1) was drawn at a resolution of 256, the finest a smooth union has, not the 300 it asked for",
        ]);
      },
    );
  });

  it("warns of a part thinner than a cell, and says the resolution that draws it", () => {
    build(
      union(
        "blend 0.1",
        "resolution 20",
        "ball 0 0 0 radius 1",
        "capsule 0 0 0 2 0 0 radius 0.05",
        "ball 0 1 0 radius 0.02",
      ),
      (meshes, warnings) => {
        assert.equal(surfaceOf(at(meshes, 0).geometry).open, 0);
        assert.deepEqual(warnings, [
          "`smoothUnion` (line 1) has 2 parts thinner than its grid draws: part 3 (line 6, a `ball`) has a radius of 0.02, less than a cell (0.1525), and may be missing or in pieces — raise `resolution` to 153 or more, or make it thicker",
        ]);
      },
    );
    build(
      union(
        "blend 0",
        "resolution 8",
        "ball 0 0 0 radius 1",
        "ball 0 1 0 radius 0.001",
      ),
      (_, warnings) =>
        assert.deepEqual(warnings, [
          "`smoothUnion` (line 1) has a part thinner than its grid draws: part 2 (line 5, a `ball`) has a radius of 0.001, less than a cell (0.250125), and may be missing or in pieces — make it thicker (a `resolution` of 2001 would draw it, and the finest is 256)",
        ]),
    );
    // At the resolution it says, there is nothing to say.
    build(
      union(
        "blend 0.1",
        "resolution 153",
        "ball 0 0 0 radius 1",
        "capsule 0 0 0 2 0 0 radius 0.05",
        "ball 0 1 0 radius 0.02",
      ),
      (_, warnings) => assert.deepEqual(warnings, []),
    );
  });
});

describe("what smoothUnion refuses", () => {
  it("no `blend`, or one below 0", () => {
    refused(
      union("ball 0 0 0 radius 1"),
      /`smoothUnion` \(line 1\) needs a `blend` line: how near two of its parts' surfaces come before a fillet joins them — `blend 0\.2`, or `blend 0` for a plain union/,
    );
    refused(
      union("blend -0.1", "ball 0 0 0 radius 1"),
      /`smoothUnion` \(line 1\) needs `blend` to be 0 or more, not -0\.1/,
    );
  });

  it("a `resolution` that is not a whole number in range", () => {
    for (const resolution of ["3", "10.5", "0", "-8"])
      refused(
        union("blend 0", `resolution ${resolution}`, "ball 0 0 0 radius 1"),
        new RegExp(
          `\`smoothUnion\` \\(line 1\\) needs \`resolution\` to be a whole number from ${MIN_SMOOTH_RESOLUTION} to ${MAX_SMOOTH_RESOLUTION}, not ${resolution}`,
        ),
      );
  });

  it("no parts", () => {
    refused(
      union("blend 0.1"),
      /`smoothUnion` \(line 1\) needs at least one `ball` or `capsule` line, and its block has none/,
    );
    refused(
      union("blend 0.1", "for i in 1 to 0 {", " ball i radius 1", "}"),
      /needs at least one `ball` or `capsule` line/,
    );
  });

  it("a part with no radius, or with one that cannot be", () => {
    refused(
      union("blend 0", "ball 0 0 0 radius 1", "ball 1 0 0"),
      /`smoothUnion` \(line 1\) has no radius for part 2 \(line 4, a `ball`\) — write `radius r` at the end of its line, or give the block a `radius` line for the parts that name none/,
    );
    refused(
      union("blend 0", "capsule 0 0 0 1 0 0 radius 0"),
      /`smoothUnion` \(line 1\) has a `radius` of 0 at part 1 \(line 3, a `capsule`\) — a radius is more than 0/,
    );
    refused(
      union("blend 0", "radius -1", "ball 0 0 0"),
      /has a `radius` of -1 at part 1 \(line 4, a `ball`\) — a radius is more than 0/,
    );
  });

  it("a place that is not the numbers its part takes", () => {
    refused(
      union("blend 0", 'ball "a" 0 0 radius 1'),
      /`smoothUnion` \(line 1\) needs up to three finite numbers for the centre of part 1 \(line 3, a `ball`\) — `ball x y z radius r`/,
    );
    refused(
      `define a (1 2 3 4)\n${union("blend 0", "ball a radius 1")}`,
      /needs up to three finite numbers for the centre of part 1 \(line 4, a `ball`\)/,
    );
    refused(
      union("blend 0", "capsule 0 0 0 1 0 radius 1"),
      /`smoothUnion` \(line 1\) needs six finite numbers \(or two vectors\) for the two ends of part 1 \(line 3, a `capsule`\), and has 5 — `capsule x y z x y z radius r`/,
    );
    refused(
      `define a (1 2 3)\n${union("blend 0", "capsule a radius 1")}`,
      /for the two ends of part 1 \(line 4, a `capsule`\), and has 3/,
    );
  });

  it("a body too far from its block's origin for its vertices", () => {
    refused(
      union("blend 0", "ball 1000 0 0 radius 1"),
      /`smoothUnion` \(line 1\) is 2 across and reaches 1001 from its block's origin, too far for its vertices to be told apart — write its parts about the origin and place the block with `position`/,
    );
    solid(
      union("blend 0", "position 1000 0 0", "ball 0 0 0 radius 1"),
      (world) => near([boxOf(world).max.x], [1001], 0.01),
    );
  });

  it("more than it measures, with the resolution that is not", () => {
    // Balls along a diagonal, and a blend that reaches from each of them to
    // all of the grid.
    const far = union(
      "blend 12",
      "resolution 256",
      "radius 0.5",
      "for i in 0 to 11 {",
      " ball i i i",
      "}",
      "ball 0 11 0",
      "ball 11 0 11",
    );
    let fits = 0;
    assert.throws(
      () => build(far, () => undefined),
      (error: unknown) => {
        assert.ok(error instanceof ShapeScriptLimitError);
        const said =
          /^`smoothUnion` \(line 1\) is more than a smooth union measures: 14 parts at `resolution` 256 are a grid of \d+ × \d+ × \d+ points and (\d+) steps of work, and the most is 100000000 — lower `resolution` to (\d+) or less$/.exec(
            error.message,
          );
        assert.ok(said, error.message);
        assert.ok(Number(said[1]) > MAX_SMOOTH_WORK);
        fits = Number(said[2]);
        return true;
      },
    );
    // What it says fits does, and one more does not.
    assert.ok(fits > 32 && fits < 256, `${fits}`);
    const again = (resolution: number) =>
      far.replace("resolution 256", `resolution ${resolution}`);
    solid(again(fits), (world) => assert.equal(surfaceOf(world).open, 0));
    refused(again(fits + 1), /is more than a smooth union measures/);
    // A blend the grid cannot make room for at any resolution.
    refused(
      union(
        "blend 4000",
        "resolution 256",
        "ball 0 0 0 radius 1",
        "ball 1 0 0 radius 1",
      ),
      /is more than a smooth union measures: 2 parts at `resolution` 256 are a grid of \d+ × \d+ × \d+ points and \d+ steps of work, and the most is 100000000 — lower `blend` \(4000\), which the grid makes room for on every side/,
    );
  });

  it("more vertices than the budget has left, and more parts than it takes", () => {
    assert.throws(
      () => build(PAIR, () => undefined, { maxVertices: 1000 }),
      (error: unknown) =>
        error instanceof ShapeScriptLimitError &&
        /^`smoothUnion` \(line 1\) exceeds 1000 vertices: at `resolution` 32 its surface took the 1000 that were left in \d+ of its grid's \d+ layers — lower `resolution` to about \d+$/.test(
          error.message,
        ),
    );
    // What was drawn before it is counted.
    assert.throws(
      () =>
        build(`cube\n${PAIR}`, () => undefined, {
          maxVertices: 24,
        }),
      /exceeds 24 vertices: at `resolution` 32 its surface took the 0 that were left in \d+ of its grid's \d+ layers — draw fewer shapes before it, or lower their `detail`/,
    );
    build(PAIR, (meshes) => assert.ok(count(at(meshes, 0).geometry) > 1000), {
      maxVertices: 5000,
    });
    refused(
      union(
        "blend 0",
        "radius 0.4",
        `for i in 0 to ${MAX_SMOOTH_PARTS} {`,
        " ball i",
        "}",
      ),
      /`smoothUnion` \(line 1\) has more than 4096 parts, the most a smooth union takes — draw it as several, joined by a `union`/,
    );
  });

  describe("the most parts a block takes, exactly", () => {
    /** 64 × 64 balls a unit apart on a plane, and `extra` lines more:
     *  sparse, so each part is measured only in its own few cells. */
    const plane = (extra: string[] = []) =>
      [
        "smoothUnion {",
        " blend 0.2",
        " resolution 160",
        " for i in 0 to 63 {",
        "  for j in 0 to 63 {",
        "   ball i 0 j radius 0.45",
        "  }",
        " }",
        ...extra,
        "}",
      ].join("\n");

    it("are 4096 for a union, and the grid's work is bounded as before", () => {
      assert.equal(MAX_SMOOTH_PARTS, 4096);
      build(plane(), (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshes.length, 1);
        assert.ok(count(at(meshes, 0).geometry) > 50_000);
      });
      solid(plane(), (world) => assert.equal(surfaceOf(world).open, 0));
      // Counted from the parts' boxes: 4096 sparse parts are far inside the
      // work bound…
      const balls = Array.from({ length: 64 * 64 }, (_, k) =>
        ball(k % 64, 0, Math.floor(k / 64), 0.45),
      );
      const work = smoothUnionGrid(balls, 0.2, 160).work;
      assert.ok(work < MAX_SMOOTH_WORK / 50, `${work}`);
      // …and 4096 heaped together are refused by it, saying what fits.
      refused(
        union(
          "blend 2",
          "resolution 256",
          "radius 1",
          `for i in 1 to ${MAX_SMOOTH_PARTS} {`,
          " ball rnd * 8 rnd * 8 rnd * 8",
          "}",
        ),
        /^ShapeScriptLimitError: `smoothUnion` \(line 1\) is more than a smooth union measures: 4096 parts at `resolution` 256 are a grid of \d+ × \d+ × \d+ points and \d+ steps of work, and the most is 100000000 — lower `resolution` to \d+ or less$/,
      );
      // One more is refused, before anything is measured.
      refused(
        plane(["ball 70 0 0 radius 0.45"]),
        /^Error: `smoothUnion` \(line 1\) has more than 4096 parts, the most a smooth union takes — draw it as several, joined by a `union`$/,
      );
    });

    it("are 4096 for a difference: its first part and 4095 cuts", () => {
      const cuts = (count: number) =>
        [
          "smoothDifference {",
          " blend 0.05",
          " resolution 256",
          " capsule 0 0 0 64 0 0 radius 2",
          ` for i in 1 to ${count} {`,
          "  ball i / 64 2 0 radius 0.4",
          " }",
          "}",
        ].join("\n");
      build(cuts(MAX_SMOOTH_PARTS - 1), (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshes.length, 1);
      });
      // Not "joined by a union": a union of two differences fills one's
      // cuts back in with the other's body.
      refused(
        cuts(MAX_SMOOTH_PARTS),
        /^Error: `smoothDifference` \(line 1\) has more than 4096 parts, the most a smooth difference takes — use fewer cuts, or cut in batches: this block with at most 4095 cuts first in a `difference`, then the other cuts after it as a `smoothUnion` \(their rims are not rounded by this block's `blend`\)$/,
      );
    });

    it("a difference cut in batches, as its refusal says, takes every cut", () => {
      const BAR = "capsule 0 0 0 8 0 0 radius 1";
      const FIRST = ["ball 1 1 0 radius 0.6", "ball 2.5 1 0 radius 0.6"];
      const OTHERS = ["ball 5 1 0 radius 0.6", "ball 6.5 1 0 radius 0.6"];
      const block = (cuts: string[]) =>
        [
          "smoothDifference {",
          " blend 0.05",
          " resolution 96",
          ` ${BAR}`,
          ...cuts.map((cut) => ` ${cut}`),
          "}",
        ].join("\n");
      const volume = (script: string) => solid(script, volumeOf);
      const all = volume(block([...FIRST, ...OTHERS]));
      const first = volume(block(FIRST));
      const batched = volume(
        [
          "difference {",
          ` ${inset(block(FIRST))}`,
          " smoothUnion {",
          "  blend 0.05",
          "  resolution 64",
          ...OTHERS.map((cut) => `  ${cut}`),
          " }",
          "}",
        ].join("\n"),
      );
      // The second batch is cut too, to within the blend and the grids…
      assert.ok(first - batched > (first - all) * 0.4, `${batched} ${first}`);
      assert.ok(Math.abs(batched - all) < all * 0.01, `${batched} ${all}`);
      // …where a union of two differences would leave the bar whole.
      const unioned = volume(
        [
          "union {",
          ` ${inset(block(FIRST))}`,
          ` ${inset(block(OTHERS))}`,
          "}",
        ].join("\n"),
      );
      assert.ok(unioned > first * 0.99, `${unioned} ${first}`);
    });

    it("are 1024 for an intersection, which measures every two against each other", () => {
      assert.equal(MAX_SMOOTH_INTERSECTION_PARTS, 1024);
      const lens = (count: number) =>
        [
          "smoothIntersection {",
          " blend 0.1",
          " resolution 16",
          " radius 2",
          ` for i in 1 to ${count} {`,
          "  ball sin(i) * 0.3 cos(i) * 0.3 0",
          " }",
          "}",
        ].join("\n");
      build(lens(MAX_SMOOTH_INTERSECTION_PARTS), (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshes.length, 1);
      });
      refused(
        lens(MAX_SMOOTH_INTERSECTION_PARTS + 1),
        /^Error: `smoothIntersection` \(line 1\) has more than 1024 parts, the most a smooth intersection takes \(it measures every two of them against each other\) — draw it as several, joined by an `intersection`$/,
      );
    });

    it("draw a practical sparse body of more than 1024: a mat of beads", () => {
      // 48 × 48 beads a unit apart, 2304 parts: refused before. Each bead
      // (radius 0.6) overlaps its neighbours, so the mat is one body; one
      // mesh with no open edge would not say so on its own (beads of radius
      // 0.35 would be 2304 closed bodies in the one mesh).
      const mat = (radius: number) =>
        [
          "smoothUnion {",
          " blend 0.15",
          " resolution 192",
          " for i in 0 to 47 {",
          "  for j in 0 to 47 {",
          `   ball i 0 j radius ${radius}`,
          "  }",
          " }",
          "}",
        ].join("\n");
      build(mat(0.6), (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshes.length, 1);
      });
      solid(mat(0.6), (world) => {
        const surface = surfaceOf(world);
        assert.equal(surface.open, 0);
        assert.equal(surface.bodies, 1);
      });
      solid(mat(0.35), (world) => {
        const surface = surfaceOf(world);
        assert.equal(surface.open, 0);
        assert.equal(surface.bodies, 48 * 48);
      });
    });
  });

  it("a body with no part its grid can draw", () => {
    refused(
      union(
        "blend 0",
        "resolution 16",
        "ball 0.3 0.2 0.1 radius 0.01",
        "ball 40.2 0.3 0.1 radius 0.01",
      ),
      /`smoothUnion` \(line 1\) has no part its grid can draw: every one is thinner than a cell \(2\.495\d*\) and none holds a point of the grid — make it thicker \(a `resolution` of 3992 would draw it, and the finest is 256\)/,
    );
  });

  it("anything in its block that is not a part or an option", () => {
    const parse = (script: string, why: RegExp) =>
      assert.throws(() => parseShapeScript(script), why);
    parse(
      union("blend 0", "sphere"),
      /Unexpected `sphere` in a `smoothUnion` — it takes `ball x y z radius r` and `capsule x y z x y z radius r` lines, `for` loops of them, `blend`, `resolution`, `shell`, `radius` and a shape's own options/,
    );
    parse(
      union("blend 0", "for i in 1 to 2 {", " blend 1", "}"),
      /Unexpected `blend` in a `smoothUnion`'s loop — it holds `ball` and `capsule` lines, `define`s and further loops/,
    );
    parse(
      union("blend 0", "blend 1", "ball 0 0 0 radius 1"),
      /`smoothUnion` takes one `blend`/,
    );
    parse(
      union("blend 0", "resolution 8", "resolution 9"),
      /`smoothUnion` takes one `resolution`/,
    );
    parse(union("blend", "ball 0 0 0 radius 1"), /`blend` needs a length/);
    parse(union("blend 0", "resolution"), /`resolution` needs a whole number/);
    parse(
      union("blend 0", "ball radius 1"),
      /A `smoothUnion`'s `ball` needs a centre — `ball x y z radius r`/,
    );
    parse(
      union("blend 0", "capsule"),
      /A `smoothUnion`'s `capsule` needs its two ends — `capsule x y z x y z radius r`/,
    );
    parse(
      union("blend 0", "ball 0 0 0 1 radius 1"),
      /Unexpected `1` after a statement/,
    );
  });
});

describe("what smoothUnion leaves alone", () => {
  it("a script's own `smoothUnion`, whatever it names", () => {
    build("define smoothUnion 3\ncube {\n size smoothUnion\n}", (meshes) =>
      near(sizeOf(at(meshes, 0).geometry), [3, 3, 3]),
    );
    build(
      "define smoothUnion {\n sphere\n}\nsmoothUnion {\n size 2\n}",
      (meshes) => near(sizeOf(at(meshes, 0).geometry), [1, 1, 1], 1e-3),
    );
    build(
      "define smoothUnion(width) {\n cube {\n  size width\n }\n}\nsmoothUnion(2)",
      (meshes) => near(sizeOf(at(meshes, 0).geometry), [2, 2, 2]),
    );
  });

  it("the words it reads inside its block, outside it and as values in it", () => {
    build(
      "define blend 0.25\ndefine resolution 2\ndefine ball 5\ndefine capsule 7\ncube {\n size blend resolution ball\n}\ncube {\n size capsule\n}",
      (meshes) => {
        near(sizeOf(at(meshes, 0).geometry), [0.25, 2, 5]);
        near(sizeOf(at(meshes, 1).geometry), [7, 7, 7]);
      },
    );
    solid(
      `define blend 0.25\ndefine radius 0.5\n${union("blend blend", "ball 0 0 0 radius radius", "ball 0 2 0 radius radius * 2")}`,
      (world) => near(sizeOf(world), [2, 3.5, 2], 0.01),
    );
  });

  it("the script's random sequence, but for what its own lines draw", () => {
    const after = (script: string) =>
      build(
        `seed 7\n${script}\ncube {\n position rnd 0 0\n}`,
        (meshes) =>
          at(meshes, meshes.length - 1).getWorldPosition(new THREE.Vector3()).x,
      );
    assert.equal(
      after(union("blend 0.2", "ball rnd 0 0 radius 1", "ball 1 1 0 radius 1")),
      after("define first rnd"),
    );
  });
});

describe("a smoothUnion in a boolean", () => {
  const BLOB = inset(
    union(
      "blend 0.3",
      "resolution 32",
      "color 1 0 0",
      "ball 0 0 0 radius 1",
      "ball 0 1.2 0 radius 0.6",
    ),
  );
  const whole = (): number => {
    const geometry = meshOf([ball(0, 0, 0, 1), ball(0, 1.2, 0, 0.6)], 0.3, 32);
    const volume = volumeOf(geometry);
    geometry.dispose();
    return volume;
  };

  for (const engine of ["three-bvh-csg", "manifold"] as const) {
    it(`is cut, drilled and joined as a solid by ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      // Halved by a plane of its own symmetry.
      solid(
        `difference {\n ${BLOB}\n cube {\n  position 2 0 0\n  size 4\n }\n}`,
        (world) => {
          near(sizeOf(world), [1, 2.8, 2], 0.01);
          const volume = volumeOf(world);
          assert.ok(
            Math.abs(volume - whole() / 2) < whole() * 0.005,
            `${volume} of ${whole()}`,
          );
        },
        engine,
      );
      // Drilled through, along its axis.
      solid(
        `difference {\n ${BLOB}\n cylinder {\n  size 0.5 6\n }\n}`,
        (world) => {
          const hole = Math.PI * 0.25 ** 2 * 2.8;
          const volume = volumeOf(world);
          assert.ok(
            volume > whole() - hole && volume < whole() - hole * 0.9,
            `${volume} of ${whole()}`,
          );
        },
        engine,
      );
      // Joined with a box it stands half in.
      solid(
        `union {\n ${BLOB}\n cube {\n  position 0 -1 0\n  size 3 1 3\n }\n}`,
        (world) => {
          near(sizeOf(world), [3, 3.3, 3], 0.01);
          const volume = volumeOf(world);
          assert.ok(volume > 9 + whole() * 0.6 && volume < 9 + whole() * 0.9);
        },
        engine,
      );
      // What a box and the body share is the body's part in the box.
      solid(
        `intersection {\n ${BLOB}\n cube {\n  position 0 -2 0\n  size 4\n }\n}`,
        (world) => {
          near(sizeOf(world), [2, 1, 2], 0.01);
          const half = BALL_VOLUME / 2;
          assert.ok(Math.abs(volumeOf(world) - half) < half * 0.01);
        },
        engine,
      );
    });
  }
});

describe("a smoothUnion in the exports", () => {
  it("prints as one closed body", async () => {
    const { report, stl } = await shapeScriptToPrintableStl(PAIR, {
      unitScale: 10,
    });
    assert.equal(report.parts, 1);
    assert.equal(report.bodies, 1);
    assert.equal(report.genus, 0);
    assert.equal(report.nonManifoldEdges, 0);
    assert.deepEqual(report.warnings, []);
    assert.deepEqual(report.skipped, []);
    near([...report.sizeMm], [28, 20, 20], 0.1);
    const drawn = meshOf([ball(0, 0, 0, 1), ball(1.2, 0, 0, 0.6)], 0.3, 32);
    const exact = volumeOf(drawn) * 1000;
    assert.ok(Math.abs(report.volumeMm3 - exact) < exact * 1e-4);
    assert.equal(
      new DataView(stl.buffer).getUint32(80, true),
      (drawn.index?.count ?? 0) / 3,
    );
    drawn.dispose();
  });

  it("prints closed whatever it is: creased, through grid points, a ring, mirrored, drilled", async () => {
    for (const [script, genus] of [
      [ONE, 0],
      [union("blend 0", "resolution 8", "ball 0 0 0 radius 1"), 0],
      [
        union(
          "blend 0",
          "resolution 40",
          "ball 0 0 0 radius 1",
          "ball 1.2 0 0 radius 1",
        ),
        0,
      ],
      // Capsules end to end round a square: a body with a hole through it.
      [
        union(
          "blend 0.15",
          "radius 0.3",
          "capsule -1 0 -1 1 0 -1",
          "capsule 1 0 -1 1 0 1",
          "capsule 1 0 1 -1 0 1",
          "capsule -1 0 1 -1 0 -1",
        ),
        1,
      ],
      // Mirrored: the exports turn its triangles back out.
      [`scale -1 1 1\n${PAIR}`, 0],
      [
        `difference {\n ${inset(PAIR)}\n cylinder {\n  orientation 0 0 0.5\n  size 0.4 6\n }\n}`,
        1,
      ],
    ] as const) {
      const { report } = await shapeScriptToPrintableStl(script);
      assert.equal(report.bodies, 1, script);
      assert.equal(report.genus, genus, script);
      assert.equal(report.nonManifoldEdges, 0, script);
      assert.deepEqual(report.warnings, [], script);
    }
  });

  it("is written to STL, GLB and USDZ, and reported", async () => {
    const drawn = meshOf([ball(0, 0, 0, 1), ball(1.2, 0, 0, 0.6)], 0.3, 32);
    const triangles = (drawn.index?.count ?? 0) / 3;
    const vertices = count(drawn);
    drawn.dispose();

    const stl = await shapeScriptToStl(PAIR);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), triangles);
    assert.equal(stl.byteLength, 84 + triangles * 50);

    const glb = await shapeScriptToGlb(PAIR);
    const view = new DataView(glb.buffer);
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))),
    ) as {
      meshes: {
        primitives: { attributes: Record<string, number>; indices: number }[];
      }[];
      accessors: { count: number; min?: number[]; max?: number[] }[];
    };
    assert.equal(json.meshes.length, 1);
    const primitive = at(at(json.meshes, 0).primitives, 0);
    const position = at(json.accessors, primitive.attributes.POSITION ?? -1);
    // Indexed as it was drawn: a vertex once, however many triangles use it.
    assert.equal(position.count, vertices);
    assert.equal(at(json.accessors, primitive.indices).count, triangles * 3);
    near(position.min ?? [], [-1, -1, -1], 0.01);
    near(position.max ?? [], [1.8, 1, 1], 0.01);
    assert.ok(primitive.attributes.NORMAL !== undefined, "normals are written");

    const usdz = await shapeScriptToUsdz(PAIR);
    assert.ok(usdz.byteLength > 1000);
    assert.equal(new TextDecoder().decode(usdz.subarray(0, 2)), "PK");

    build(PAIR, (meshes) => {
      const report = shapeReportOf(at(meshes, 0));
      assert.equal(report.triangles, triangles);
      assert.deepEqual(report.warnings, []);
      near(report.size ?? [], [2.8, 2, 2], 0.01);
    });
  });
});

describe("the teddy bear", () => {
  const SAMPLE = (
    samples.find((sample) => sample.name === "Smooth Union")?.args as {
      script: string;
    }
  ).script;
  /** The sample with its ears elsewhere, or another size. */
  const bear = (ears: { side?: number; height?: number; size?: number }) =>
    SAMPLE.replace("define earSide 0.42", `define earSide ${ears.side ?? 0.42}`)
      .replace(
        "define earHeight 2.28",
        `define earHeight ${ears.height ?? 2.28}`,
      )
      .replace("define earSize 0.2", `define earSize ${ears.size ?? 0.2}`);
  /** The fur: the sample's first mesh, in world space. */
  const fur = <T>(script: string, check: (fur: THREE.BufferGeometry) => T) =>
    build(
      script,
      (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshes.length, 8);
        return check(at(meshes, 0).geometry);
      },
      { drawTextures: false },
    );
  /** Within reach of where an ear of this size, here, meets the head. */
  const byAnEar =
    (side: number, height: number, size: number) =>
    (place: THREE.Vector3): boolean =>
      Math.hypot(Math.abs(place.x) - side, place.y - height, place.z) <
      size + 0.3;

  it("is a sample the tool takes, with nothing to report", async () => {
    assert.equal(bear({}), SAMPLE);
    assert.notEqual(bear({ side: 0.5, height: 2.2, size: 0.3 }), SAMPLE);
    const result = await executePresentShapeScript(
      {} as never,
      { title: "Teddy Bear", script: SAMPLE } as never,
    );
    assert.ok(!("error" in result && result.error), JSON.stringify(result));
  });

  it("is one closed body with no hole through it, the same on both sides", () => {
    fur(SAMPLE, (geometry) => {
      assert.deepEqual(surfaceOf(geometry), {
        open: 0,
        bodies: 1,
        euler: 2,
        unused: 0,
      });
      assert.equal(coincident(geometry), 0);
      const box = boxOf(geometry);
      near([box.min.x], [-box.max.x], 1e-6);
      near([box.max.y], [2.48], 0.01);
      // Drawn at the resolution it names, inside a few tens of thousands of
      // triangles.
      const triangles = (geometry.index?.count ?? 0) / 3;
      assert.ok(triangles > 15_000 && triangles < 40_000, `${triangles}`);
    });
  });

  it("joins its ears to its head without a fold, which a plain union has", () => {
    const ears = byAnEar(0.42, 2.28, 0.2);
    const smooth = fur(SAMPLE, (geometry) => sharpestFold(geometry, ears));
    const plain = fur(SAMPLE.replace("blend 0.16", "blend 0"), (geometry) =>
      sharpestFold(geometry, ears),
    );
    assert.ok(smooth < 25, `${smooth}`);
    assert.ok(plain > 45, `${plain}`);
  });

  it("keeps its ears joined, smoothly, wherever they are moved and whatever their size", () => {
    const original = fur(SAMPLE, (geometry) => ({
      volume: volumeOf(geometry),
      low: volumeBelow(geometry),
    }));
    for (const ears of [
      { side: 0.3 },
      { side: 0.55, height: 2.1 },
      { height: 2.4 },
      { side: 0.2, height: 2.36 },
      { size: 0.12 },
      { size: 0.32 },
      { side: 0.6, height: 2.0, size: 0.28 },
      { side: 0.36, height: 2.34, size: 0.15 },
    ]) {
      const { side = 0.42, height = 2.28, size = 0.2 } = ears;
      const said = JSON.stringify(ears);
      fur(bear(ears), (geometry) => {
        // Still one body: closed, no ear loose, no hole where one joins.
        assert.deepEqual(
          surfaceOf(geometry),
          { open: 0, bodies: 1, euler: 2, unused: 0 },
          said,
        );
        const box = boxOf(geometry);
        near([box.min.x], [-box.max.x], 1e-6);
        // The ears are where they were put: the body reaches their tops.
        assert.ok(box.max.y >= Math.max(2.36, height + size) - 0.02, said);
        // No fold where they meet the head, where a plain union has one.
        const fold = sharpestFold(geometry, byAnEar(side, height, size));
        assert.ok(fold < 40, `${fold} with ${said}`);
        const plain = fur(
          bear(ears).replace("blend 0.16", "blend 0"),
          (creased) => sharpestFold(creased, byAnEar(side, height, size)),
        );
        assert.ok(plain > 70 && plain > 2 * fold, `${plain} with ${said}`);
        // And nothing else has changed: below the neck it is the bear it
        // was, though drawn on a grid that moved with the ears.
        const low = volumeBelow(geometry);
        assert.ok(
          Math.abs(low - original.low) < original.low * 0.002,
          `${low} of ${original.low} with ${said}`,
        );
        const volume = volumeOf(geometry);
        assert.ok(
          Math.abs(volume - original.volume) < original.volume * 0.1,
          `${volume} of ${original.volume} with ${said}`,
        );
      });
    }
  });

  it("lets an ear go where it no longer reaches the head", () => {
    fur(bear({ height: 3.4 }), (geometry) => {
      const surface = surfaceOf(geometry);
      assert.equal(surface.open, 0);
      assert.equal(surface.bodies, 3);
    });
  });

  it("prints whole: fur, eyes, nose and pads as one body", async () => {
    for (const script of [
      SAMPLE,
      bear({ side: 0.55, height: 2.1, size: 0.26 }),
    ]) {
      const { report } = await shapeScriptToPrintableStl(script);
      assert.equal(report.parts, 8);
      assert.equal(report.bodies, 1);
      assert.equal(report.genus, 0);
      assert.equal(report.nonManifoldEdges, 0);
      assert.deepEqual(report.warnings, []);
      assert.deepEqual(report.skipped, []);
    }
  });
});

/** The volume of the part of a closed surface below y = 1.2 (a bear's neck),
 *  as the sum over its triangles of the prism each stands on, cut at that
 *  height. Triangles that cross the height are counted by their part below,
 *  taken as their area below over their whole area: exact for those wholly
 *  on one side, and near enough for the ring that crosses. */
function volumeBelow(geometry: THREE.BufferGeometry, height = 1.2): number {
  let volume = 0;
  for (const triangle of trianglesOf(geometry) as [number, number, number][]) {
    const [a, b, c] = triangle.map((i) => pointOf(geometry, i)) as [
      THREE.Vector3,
      THREE.Vector3,
      THREE.Vector3,
    ];
    const below = [a, b, c].filter((point) => point.y < height).length;
    if (below === 0) continue;
    // The triangle's area as seen from below (negative where it faces up),
    // and the signed volume between it and the plane at `height`.
    const area = ((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) / 2;
    const depth = height - (a.y + b.y + c.y) / 3;
    volume += area * depth * (below / 3);
  }
  return volume;
}

// `smoothDifference`, `smoothIntersection` and `shell`: the function, the
// grid and the mesh, then the blocks in a script, in print and as a sample.

/** A ball, a ball that overlaps it and a capsule through both: parts that
 *  share a place, and that leave some of the first. */
const TRIO: SmoothPart[] = [
  ball(0, 0, 0, 1),
  ball(0.7, 0.2, 0, 0.8),
  capsule([-0.2, 0.3, -1], [0.4, 0.2, 1], 0.6),
];
const DIFFERENCE: SmoothHow = { operation: "difference" };
const INTERSECTION: SmoothHow = { operation: "intersection" };
/** Every body but the plain union, solid and hollow. */
const HOWS: SmoothHow[] = [
  DIFFERENCE,
  INTERSECTION,
  { shell: 0.12 },
  { ...DIFFERENCE, shell: 0.12 },
  { ...INTERSECTION, shell: 0.12 },
];
const shaped = (
  parts: readonly SmoothPart[],
  blend: number,
  resolution: number,
  how: SmoothHow,
): THREE.BufferGeometry =>
  smoothUnionGeometry(
    parts,
    blend,
    smoothUnionGrid(parts, blend, resolution, how),
  );

/** Places at random in a box 3 across about the origin. The same every
 *  time. */
function places(count: number): SmoothVector[] {
  let state = 7;
  const next = (): number =>
    (state = (state * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: count }, () => [
    next() * 3 - 1.5,
    next() * 3 - 1.5,
    next() * 3 - 1.5,
  ]);
}

/** Each of the trio's own distances at a place, read as a difference or an
 *  intersection reads it: the cuts of a difference from their insides. */
const readAs = (
  operation: "difference" | "intersection",
  place: SmoothVector,
): number[] =>
  TRIO.map(
    (part, i) =>
      (operation === "difference" && i > 0 ? -1 : 1) *
      smoothUnionDistance([part], 0, place),
  );

describe("the function of a difference, an intersection and a shell", () => {
  it("is the plain body at a blend of 0, and wherever one surface at most is within the blend", () => {
    let blended = 0;
    for (const place of places(3000))
      for (const operation of ["difference", "intersection"] as const) {
        const each = readAs(operation, place);
        const plain = Math.max(...each);
        const how = { operation };
        near([smoothUnionDistance(TRIO, 0, place, how)], [plain], 1e-12);
        const drawn = smoothUnionDistance(TRIO, 0.2, place, how);
        if (each.filter((distance) => distance > -0.2).length < 2)
          near([drawn], [plain], 1e-12);
        else {
          // A blend only takes away: the body is inside the plain one.
          assert.ok(drawn > plain);
          near(
            [drawn],
            [Math.hypot(...each.map((d) => Math.max(0.2 + d, 0))) - 0.2],
            1e-12,
          );
          blended++;
        }
      }
    assert.ok(blended > 500, `${blended}`);
  });

  it("does not depend on the order of the parts, but for a difference's first", () => {
    const [first, second, third] = TRIO as [SmoothPart, SmoothPart, SmoothPart];
    for (const place of places(300)) {
      near(
        [smoothUnionDistance([first, third, second], 0.3, place, DIFFERENCE)],
        [smoothUnionDistance(TRIO, 0.3, place, DIFFERENCE)],
        1e-12,
      );
      near(
        [smoothUnionDistance([third, first, second], 0.3, place, INTERSECTION)],
        [smoothUnionDistance(TRIO, 0.3, place, INTERSECTION)],
        1e-12,
      );
    }
    assert.notEqual(
      smoothUnionDistance([second, first, third], 0.3, [0, 0, 0], DIFFERENCE),
      smoothUnionDistance(TRIO, 0.3, [0, 0, 0], DIFFERENCE),
    );
  });

  it("of a shell is the body less a hollow, and the wall is no thinner than the shell", () => {
    // A ball alone: the wall is the shell, exactly.
    for (const [x, y, z] of places(200)) {
      const far = Math.hypot(x, y, z);
      near(
        [
          smoothUnionDistance([ball(0, 0, 0, 1)], 0.3, [x, y, z], {
            shell: 0.25,
          }),
        ],
        [Math.max(far - 1, 0.75 - far)],
        1e-12,
      );
    }
    const directions = places(12).map(([x, y, z]) => {
      const length = Math.hypot(x, y, z);
      return [x / length, y / length, z / length] as SmoothVector;
    });
    for (const how of [{}, DIFFERENCE, INTERSECTION] as SmoothHow[]) {
      let hollow = 0;
      for (const place of places(4000)) {
        const body = smoothUnionDistance(TRIO, 0.2, place, how);
        const wall = smoothUnionDistance(TRIO, 0.2, place, {
          ...how,
          shell: 0.12,
        });
        // Outside, the shell is the body: its outer surface does not move.
        if (body >= 0) assert.equal(wall, body);
        if (!(wall > 0 && body < 0)) continue;
        hollow++;
        // In the hollow: everywhere within the shell of here is the body.
        for (const [dx, dy, dz] of directions) {
          const [x, y, z] = place;
          const within: SmoothVector = [
            x + dx * 0.1199,
            y + dy * 0.1199,
            z + dz * 0.1199,
          ];
          assert.ok(smoothUnionDistance(TRIO, 0.2, within, how) < 0);
        }
      }
      assert.ok(hollow > 5, `${how.operation}: ${hollow}`);
    }
  });

  it("measures how far apart two parts' axes are", () => {
    const along = capsule([-1, 0, 0], [1, 0, 0], 1);
    assert.equal(smoothAxisGap(ball(0, 0, 0, 1), ball(3, 4, 0, 2)), 5);
    near([smoothAxisGap(ball(0, 2, 0, 1), along)], [2]);
    near([smoothAxisGap(along, ball(3, 0, 0, 1))], [2]);
    // Two that cross, two side by side, and two end to end.
    near([smoothAxisGap(along, capsule([0, -1, 0.5], [0, 1, 0.5], 1))], [0.5]);
    near([smoothAxisGap(along, capsule([-3, 2, 0], [5, 2, 0], 1))], [2]);
    near([smoothAxisGap(along, capsule([2, 0, 0], [4, 0, 0], 1))], [1]);
    // Any two: no two places on them are nearer, and some two are as near.
    const parts = scatter(24);
    const steps = Array.from({ length: 81 }, (_, i) => i / 80);
    const on = (part: SmoothPart, t: number): THREE.Vector3 =>
      part.kind === "ball"
        ? new THREE.Vector3(...part.centre)
        : new THREE.Vector3(...part.from).lerp(
            new THREE.Vector3(...part.to),
            t,
          );
    for (const one of parts)
      for (const other of parts) {
        let nearest = Infinity;
        for (const s of steps)
          for (const t of steps)
            nearest = Math.min(nearest, on(one, s).distanceTo(on(other, t)));
        const gap = smoothAxisGap(one, other);
        assert.ok(gap <= nearest + 1e-9, `${gap} over ${nearest}`);
        assert.ok(gap > nearest - 0.08, `${gap} under ${nearest}`);
      }
  });
});

describe("the grid of a difference and an intersection", () => {
  const parts = [ball(0, 0, 0, 1), ball(1, 0, 0, 1), ball(0.5, 3, 0, 2.5)];

  it("is the first part's box, or the box every part shares, with no room for a blend", () => {
    const cut = smoothUnionGrid(parts, 0.5, 10, DIFFERENCE);
    assert.deepEqual(cut.box, { min: [-1, -1, -1], max: [1, 1, 1] });
    near([cut.cell], [0.2]);
    assert.deepEqual(cut.cells, [12, 12, 12]);
    const shared = smoothUnionGrid(parts, 0.5, 10, INTERSECTION);
    assert.deepEqual(shared.box, { min: [0, 0.5, -1], max: [1, 1, 1] });
    near([shared.cell], [0.2]);
    assert.deepEqual(shared.cells, [7, 5, 12]);
    // A shell changes neither: the outer surface is the body's.
    assert.deepEqual(
      smoothUnionGrid(parts, 0.5, 10, { ...DIFFERENCE, shell: 0.3 }).cells,
      cut.cells,
    );
  });

  it("has its outermost points outside the body, by a cell", () => {
    for (const how of HOWS.filter((each) => each.operation)) {
      const grid = smoothUnionGrid(TRIO, 0.3, 9, how);
      const [nx, ny, nz] = grid.cells;
      let least = Infinity;
      for (let i = 0; i <= nx; i++)
        for (let j = 0; j <= ny; j++)
          for (let k = 0; k <= nz; k++) {
            if (i % nx && j % ny && k % nz) continue;
            const place = [i, j, k].map(
              (n, a) => at(grid.origin, a) + n * grid.cell,
            ) as SmoothVector;
            least = Math.min(least, smoothUnionDistance(TRIO, 0.3, place, how));
          }
      assert.ok(least > grid.cell * 0.999, `${least} of ${grid.cell}`);
    }
  });

  it("counts a part read turned over at every point, and a cut where it reaches", () => {
    const shared = smoothUnionGrid(parts, 0.1, 20, INTERSECTION);
    assert.equal(shared.work, shared.points * 4);
    const pair = [ball(0, 0, 0, 1), ball(1, 0, 0, 0.2)];
    const cut = smoothUnionGrid(pair, 0.1, 20, DIFFERENCE);
    assert.ok(cut.work > cut.points * 2);
    assert.ok(cut.work < cut.points * 2.2, `${cut.work} of ${cut.points}`);
    // A shell's hollow grows a cut, and it is measured that much further.
    const hollow = smoothUnionGrid(pair, 0.1, 20, {
      ...DIFFERENCE,
      shell: 0.3,
    });
    assert.ok(hollow.work > cut.work);
    assert.equal(
      smoothResolutionWithin(pair, 0.1, 256, cut.work, DIFFERENCE),
      20,
    );
  });
});

describe("the mesh of a difference, an intersection and a shell", () => {
  it("closes, indexed, with no vertex on another, whatever the body", () => {
    for (const how of HOWS)
      for (const [blend, resolution] of [
        [0, 28],
        [0.2, 28],
        [0.2, 9],
        [0.6, 16],
      ] as const) {
        const geometry = shaped(TRIO, blend, resolution, how);
        const said = `${JSON.stringify(how)} blend ${blend} at ${resolution}`;
        assert.ok(geometry.index, said);
        const surface = surfaceOf(geometry);
        assert.equal(surface.open, 0, said);
        assert.equal(surface.unused, 0, said);
        assert.equal(coincident(geometry), 0, said);
        if (count(geometry) > 0) {
          assert.ok(volumeOf(geometry) > 0, said);
          assert.ok(leastArea(geometry) > 0, said);
        }
        geometry.dispose();
      }
  });

  it("puts every vertex on the function's surface, and faces every triangle out", () => {
    for (const how of HOWS) {
      const grid = smoothUnionGrid(TRIO, 0.2, 40, how);
      const geometry = smoothUnionGeometry(TRIO, 0.2, grid);
      const normals = geometry.getAttribute("normal");
      let worst = 0;
      for (let i = 0; i < normals.count; i++)
        worst = Math.max(
          worst,
          Math.abs(
            smoothUnionDistance(TRIO, 0.2, pointOf(geometry, i).toArray(), how),
          ),
        );
      assert.ok(worst < grid.cell * 0.2, `${worst / grid.cell} of a cell`);
      for (const triangle of trianglesOf(geometry)) {
        const [a, b, c] = triangle.map((i) => pointOf(geometry, i)) as [
          THREE.Vector3,
          THREE.Vector3,
          THREE.Vector3,
        ];
        const facing = b.sub(a).cross(c.sub(a));
        for (const i of triangle)
          assert.ok(
            new THREE.Vector3().fromBufferAttribute(normals, i).dot(facing) > 0,
            JSON.stringify(how),
          );
      }
      geometry.dispose();
    }
  });

  it("has the volume its parts leave, less what a blend rounds off", () => {
    const pair = [ball(0, 0, 0, 1), ball(1, 0, 0, 1)];
    const lens = 2 * BALL_VOLUME - twoBalls(1);
    for (const [how, exact] of [
      [DIFFERENCE, BALL_VOLUME - lens],
      [INTERSECTION, lens],
    ] as const) {
      const [plain, rounded] = [0, 0.2].map((blend) => {
        const geometry = shaped(pair, blend, 64, how);
        assert.deepEqual(surfaceOf(geometry), {
          open: 0,
          bodies: 1,
          euler: 2,
          unused: 0,
        });
        const volume = volumeOf(geometry);
        geometry.dispose();
        return volume;
      }) as [number, number];
      assert.ok(Math.abs(plain - exact) < exact * 0.01, `${plain} of ${exact}`);
      assert.ok(rounded < plain * 0.99 && rounded > plain * 0.8, `${rounded}`);
    }
  });

  it("draws a shell as a body round a hollow, and says how much of the grid is hollow", () => {
    const whole = shaped([ball(0, 0, 0, 1)], 0, 48, {});
    const hollow = shaped([ball(0, 0, 0, 1)], 0, 48, { shell: 0.25 });
    // Two closed surfaces, the inner one facing in: its volume is taken off.
    assert.deepEqual(surfaceOf(hollow), {
      open: 0,
      bodies: 2,
      euler: 4,
      unused: 0,
    });
    const exact = BALL_VOLUME * (1 - 0.75 ** 3);
    assert.ok(Math.abs(volumeOf(hollow) - exact) < exact * 0.01);
    near(sizeOf(hollow), sizeOf(whole), 1e-6);
    assert.ok(hollow.userData.hollow > 20_000, `${hollow.userData.hollow}`);
    assert.equal(whole.userData.hollow, 0);
    // A shell as thick as the part leaves the part.
    const thick = shaped([ball(0, 0, 0, 1)], 0, 48, { shell: 1 });
    assert.equal(thick.userData.hollow, 0);
    assert.equal(count(thick), count(whole));
    for (const geometry of [whole, hollow, thick]) geometry.dispose();
  });

  it("is the union's own mesh where nothing asks for another", () => {
    const plain = meshOf(BEAR, 0.16, 32);
    const asked = shaped(BEAR, 0.16, 32, { operation: "union", shell: 0 });
    assert.deepEqual(
      asked.getAttribute("position").array,
      plain.getAttribute("position").array,
    );
    assert.deepEqual(asked.index?.array, plain.index?.array);
    plain.dispose();
    asked.dispose();
  });

  it("is empty where nothing is left, or nothing a grid point is in", () => {
    for (const [parts, how] of [
      [[ball(0, 0, 0, 1), ball(0, 0, 0, 2)], DIFFERENCE],
      [[ball(0, 0, 0, 1), ball(1.99, 0, 0, 1)], INTERSECTION],
    ] as const) {
      const geometry = shaped(parts, 0, 8, how);
      assert.equal(count(geometry), 0);
      assert.equal(geometry.index?.count, 0);
      geometry.dispose();
    }
  });
});

/** `<name> { <lines> }`, one statement a line. */
const blockOf = (name: string, ...lines: string[]) =>
  `${name} {\n ${lines.join("\n ")}\n}`;
const BOWL = blockOf(
  "smoothDifference",
  "blend 0.1",
  "resolution 40",
  "ball 0 0 0 radius 1",
  "ball 0 1 0 radius 1",
);
const LENS = blockOf(
  "smoothIntersection",
  "blend 0.1",
  "resolution 40",
  "ball 0 0 0 radius 1",
  "ball 1 0 0 radius 1",
);
const HOLLOW = blockOf(
  "smoothUnion",
  "blend 0.3",
  "shell 0.2",
  "resolution 40",
  "ball 0 0 0 radius 1",
  "ball 1.2 0 0 radius 0.6",
);
const HOLLOW_PARTS = [ball(0, 0, 0, 1), ball(1.2, 0, 0, 0.6)];
const warningsOf = (script: string): string[] =>
  build(script, (_, warnings) => warnings);

describe("smoothDifference, smoothIntersection and shell in a script", () => {
  it("draw the first part less the rest, what every part holds, and a hollow body", () => {
    for (const [script, parts, blend, how, size] of [
      [
        BOWL,
        [ball(0, 0, 0, 1), ball(0, 1, 0, 1)],
        0.1,
        DIFFERENCE,
        [2, 1.5, 2],
      ],
      [
        LENS,
        [ball(0, 0, 0, 1), ball(1, 0, 0, 1)],
        0.1,
        INTERSECTION,
        [1, 1.73, 1.73],
      ],
      [HOLLOW, HOLLOW_PARTS, 0.3, { shell: 0.2 }, [2.8, 2, 2]],
    ] as const) {
      assert.deepEqual(warningsOf(script), [], script);
      solid(script, (world) => {
        const drawn = shaped(parts, blend, 40, how);
        assert.equal(count(world), count(drawn));
        near([volumeOf(world)], [volumeOf(drawn)], 1e-6);
        drawn.dispose();
        assert.equal(surfaceOf(world).open, 0);
        // A blend rounds a rim and an edge off, by less than itself.
        sizeOf(world).forEach((side, a) =>
          assert.ok(
            side < at(size, a) + 0.01 && side > at(size, a) - 0.1,
            `${side} of ${at(size, a)}`,
          ),
        );
      });
    }
  });

  it("take what a smoothUnion takes: a radius of the block's, loops, a place", () => {
    solid(
      blockOf(
        "smoothDifference",
        "blend 0.05",
        "radius 1",
        "position 5 0 0",
        "ball 0 0 0",
        "for side in (-1 1) {",
        " capsule side 0 -2 side 0 2 radius 0.4",
        "}",
      ),
      (world) => {
        assert.equal(surfaceOf(world).open, 0);
        const box = boxOf(world);
        near([box.min.y, box.max.y], [-1, 1], 0.01);
        // A groove down each side takes the ball's widest: it is narrower,
        // by the same on both sides.
        const wide = box.max.x - box.min.x;
        assert.ok(wide < 1.9 && wide > 1.7, `${wide}`);
        near([(box.min.x + box.max.x) / 2], [5], 0.01);
      },
    );
  });

  it("warn of a wall thinner than a cell, and say the resolution that draws it", () => {
    const shell = (resolution: number) =>
      blockOf(
        "smoothUnion",
        "blend 0",
        `resolution ${resolution}`,
        "shell 0.05",
        "ball 0 0 0 radius 1",
      );
    assert.deepEqual(warningsOf(shell(10)), [
      "`smoothUnion` (line 1) has a wall thinner than its grid draws: its `shell` is 0.05 thick, less than a cell (0.2), and may be holed or missing — raise `resolution` to 40 or more, or make it thicker",
    ]);
    assert.deepEqual(warningsOf(shell(40)), []);
    // What a cut leaves behind it, and under the surface where it is inside.
    const cut = (...cutters: string[]) =>
      warningsOf(
        blockOf(
          "smoothDifference",
          "blend 0",
          "resolution 10",
          "ball 0 0 0 radius 1",
          ...cutters,
        ),
      );
    assert.deepEqual(cut("ball 0 0.1 0 radius 0.95"), [
      "`smoothDifference` (line 1) has a wall thinner than its grid draws: what part 2 (line 5, a `ball`) leaves of part 1 (line 4, a `ball`) is 0.15 thick, less than a cell (0.2), and may be holed or missing — raise `resolution` to 14 or more, or make it thicker",
    ]);
    assert.match(
      at(cut("ball 0 0 0 radius 0.5", "ball 0.4 0 0 radius 0.5"), 0),
      /what part 3 \(line 6, a `ball`\) leaves of part 1 \(line 4, a `ball`\) is 0\.1 thick, less than a cell \(0\.2\)/,
    );
    assert.deepEqual(cut("ball 0 0 0 radius 0.5", "ball 2 0 0 radius 1.5"), []);
    // What two parts of an intersection share.
    const shared = warningsOf(
      blockOf(
        "smoothIntersection",
        "blend 0",
        "resolution 4",
        "ball 0 0 0 radius 1",
        "ball 1.1 1.1 0 radius 1",
      ),
    );
    assert.equal(shared.length, 1);
    assert.match(
      at(shared, 0),
      /^`smoothIntersection` \(line 1\) has a wall thinner than its grid draws: what part 1 \(line 4, a `ball`\) and part 2 \(line 5, a `ball`\) share is 0\.444\d* thick, less than a cell \(0\.5\), and may be holed or missing — raise `resolution` to 5 or more, or make it thicker$/,
    );
  });

  it("say that a shell as thick as its body leaves it solid", () => {
    build(
      blockOf("smoothUnion", "blend 0", "shell 1.5", "ball 0 0 0 radius 1"),
      (meshes, warnings) => {
        assert.deepEqual(surfaceOf(at(meshes, 0).geometry), {
          open: 0,
          bodies: 1,
          euler: 2,
          unused: 0,
        });
        assert.deepEqual(warnings, [
          "`smoothUnion` (line 1) is solid: its `shell` (1.5) leaves no hollow its grid can draw (a cell is 0.0416667) — lower `shell`, or take the line out",
        ]);
      },
    );
    assert.deepEqual(
      warningsOf(
        blockOf("smoothUnion", "blend 0", "shell 0", "ball 0 0 0 radius 1"),
      ),
      [],
    );
  });

  it("refuse what leaves nothing, with what to change", () => {
    refused(
      blockOf("smoothDifference", "ball 0 0 0 radius 1"),
      /`smoothDifference` \(line 1\) needs a `blend` line: .* or `blend 0` for a plain difference/,
    );
    refused(
      blockOf(
        "smoothIntersection",
        "blend 0",
        "shell -1",
        "ball 0 0 0 radius 1",
      ),
      /`smoothIntersection` \(line 1\) needs `shell` to be 0 or more, not -1 — it is how thick the wall of the hollow body is, and 0 is solid/,
    );
    refused(
      blockOf(
        "smoothIntersection",
        "blend 0.1",
        "ball 0 0 0 radius 1",
        "ball 2.5 0 0 radius 1",
      ),
      /`smoothIntersection` \(line 1\) has nothing to draw: part 1 \(line 3, a `ball`\) and part 2 \(line 4, a `ball`\) are 0\.5 apart, and an intersection is what every part holds — move them together, or join them with `smoothUnion`/,
    );
    refused(
      blockOf(
        "smoothDifference",
        "blend 0",
        "ball 0 0 0 radius 1",
        "ball 0 0 0 radius 2",
      ),
      /`smoothDifference` \(line 1\) has nothing its grid can draw: the parts after part 1 \(line 3, a `ball`\) cut all of it away, or what is left is thinner than a cell \(0\.0416667\) — raise `resolution` or move the parts/,
    );
    refused(
      blockOf(
        "smoothIntersection",
        "blend 0.5",
        "resolution 8",
        "ball 0 0 0 radius 1",
        "ball 1.8 0 0 radius 1",
      ),
      /`smoothIntersection` \(line 1\) has nothing its grid can draw: its parts share no place, or what is left is thinner than a cell \(0\.25\), and a `blend` \(0\.5\) takes more — lower it, raise `resolution`, or move the parts/,
    );
    refused(
      blockOf("smoothDifference", "blend 0", "resolution 2.5", "ball 0 0 0"),
      /`smoothDifference` \(line 1\) needs `resolution` to be a whole number/,
    );
  });

  it("read their own names in what the parser refuses, and leave a script's own alone", () => {
    const parse = (script: string, why: RegExp) =>
      assert.throws(() => parseShapeScript(script), why);
    parse(
      blockOf("smoothDifference", "blend 0", "sphere"),
      /Unexpected `sphere` in a `smoothDifference` — it takes/,
    );
    parse(
      blockOf("smoothIntersection", "shell 0.1", "shell 0.2"),
      /`smoothIntersection` takes one `shell`/,
    );
    parse(blockOf("smoothUnion", "shell"), /`shell` needs a thickness/);
    parse(
      blockOf("smoothDifference", "blend 0", "capsule"),
      /A `smoothDifference`'s `capsule` needs its two ends/,
    );
    build(
      "define smoothDifference 3\ndefine shell 2\ncube {\n size smoothDifference shell 1\n}",
      (meshes) => near(sizeOf(at(meshes, 0).geometry), [3, 2, 1]),
    );
    build(
      "define smoothIntersection {\n sphere\n}\nsmoothIntersection {\n size 2\n}",
      (meshes) => near(sizeOf(at(meshes, 0).geometry), [1, 1, 1], 1e-3),
    );
  });

  it("are cut as solids by both engines, a hollow one into a cup", async () => {
    await loadManifold();
    for (const engine of ["three-bvh-csg", "manifold"] as const)
      solid(
        `difference {\n ${inset(HOLLOW)}\n cube {\n  position 0 2 0\n  size 4\n }\n}`,
        (world) => {
          near(sizeOf(world), [2.8, 1, 2], 0.01);
          const whole = shaped(HOLLOW_PARTS, 0.3, 40, { shell: 0.2 });
          const half = volumeOf(whole) / 2;
          whole.dispose();
          assert.ok(Math.abs(volumeOf(world) - half) < half * 0.01);
        },
        engine,
      );
  });

  it("print closed: a bowl, a lens, and a body with one sealed hollow", async () => {
    for (const [script, cavities] of [
      [BOWL, 0],
      [LENS, 0],
      [BOWL.replace("blend 0.1", "blend 0"), 0],
      [LENS.replace("blend 0.1", "blend 0"), 0],
      [HOLLOW, 1],
      [BOWL.replace("blend 0.1", "blend 0.1\n shell 0.1"), 1],
      [`scale -1 1 1\n${HOLLOW}`, 1],
    ] as const) {
      const { report } = await shapeScriptToPrintableStl(script);
      assert.equal(report.bodies, 1, script);
      assert.equal(report.cavities, cavities, script);
      // No hole through any; the kernel counts a sealed hollow as one less.
      assert.equal(report.genus + cavities, 0, script);
      assert.deepEqual(report.warnings, [], script);
      assert.equal(report.nonManifoldEdges, 0, script);
      assert.deepEqual(report.skipped, [], script);
    }
    const { report } = await shapeScriptToPrintableStl(HOLLOW, {
      unitScale: 10,
    });
    const drawn = shaped(HOLLOW_PARTS, 0.3, 40, { shell: 0.2 });
    const exact = volumeOf(drawn) * 1000;
    assert.ok(Math.abs(report.volumeMm3 - exact) < exact * 1e-4);
    assert.equal(report.triangles, (drawn.index?.count ?? 0) / 3);
    drawn.dispose();
  });
});

describe("the bowl, the pebble and the shell", () => {
  const SAMPLE = (
    samples.find((sample) => sample.name === "Smooth Difference")?.args as {
      script: string;
    }
  ).script;

  it("is a sample the tool takes, with nothing to report", async () => {
    const result = await executePresentShapeScript(
      {} as never,
      { title: "Bowl, Pebble and Shell", script: SAMPLE } as never,
    );
    assert.ok(!("error" in result && result.error), JSON.stringify(result));
    build(SAMPLE, (meshes, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(meshes.length, 3);
      for (const mesh of meshes.slice(0, 2))
        assert.deepEqual(surfaceOf(mesh.geometry), {
          open: 0,
          bodies: 1,
          euler: 2,
          unused: 0,
        });
    });
  });

  it("prints as three bodies, the cut one open to its hollow", async () => {
    const { report } = await shapeScriptToPrintableStl(SAMPLE);
    assert.equal(report.bodies, 3);
    assert.equal(report.cavities, 0);
    assert.equal(report.nonManifoldEdges, 0);
    assert.deepEqual(report.skipped, []);
  });
});
