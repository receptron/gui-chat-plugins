// `parametric { … point x y z }`: a surface drawn from a formula of two
// parameters, `u` and `v`. Not upstream's: an extension of this package.
//
// This file is the surface on its own, from the grid of points the formula
// gave: what joins (a `wrap`ped parameter's seam, an edge that is one point),
// the triangles, a normal at each vertex and its uv. The formula is the
// script's, evaluated by the converter (`convertParametric`), which also
// checks every number and counts the work before a point is asked for.
//
// The grid is `(segments u + 1) × (segments v + 1)` points, row by row along
// v, each row along u. A vertex is written for each, so a seam has two (one
// place, two uv), as a sphere's has.

import * as THREE from "three";
import { at } from "./at";
import { noiseValueAt, type Noise } from "./noise";

/** Segments along a parameter when the block names none. */
export const DEFAULT_PARAMETRIC_SEGMENTS = 32;
/** The most segments along one parameter. */
export const MAX_PARAMETRIC_SEGMENTS = 1024;
/** The most points a block's formula is asked for: each is the script's
 *  expressions evaluated once. */
export const MAX_PARAMETRIC_SAMPLES = 250_000;

export interface ParametricGrid {
  /** Segments along u and along v: whole numbers, 1 or more. */
  segments: readonly [number, number];
  /** Whether u, and v, come back to where they started. */
  wrap: readonly [boolean, boolean];
}

/** What a grid takes, from its numbers alone: the points the formula is
 *  asked for, the vertices written (one a point) and the most triangles. */
export function parametricSize(segments: readonly [number, number]): {
  samples: number;
  vertices: number;
  triangles: number;
} {
  const [su, sv] = segments;
  const samples = (su + 1) * (sv + 1);
  return { samples, vertices: samples, triangles: 2 * su * sv };
}

export type ParametricProblem =
  /** A wrapped parameter whose end is not where its start is: at `index`
   *  along the other parameter, `gap` apart. */
  | { kind: "seam"; along: "u" | "v"; index: number; gap: number }
  /** No triangle with any area: every point at one place, or along a line. */
  | { kind: "flat" };

export interface ParametricSurface {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: number[];
  /** Whether it has no open edge: every parameter wraps or ends in a point
   *  at both ends. Then its faces face out. */
  closed: boolean;
}

type Vector = [number, number, number];

const minus = (a: Vector, b: Vector): Vector => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vector, b: Vector): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lengthOf = (a: Vector): number => Math.hypot(a[0], a[1], a[2]);

/** The steps before and after `i` of `most`, round a wrap or up to an end. */
const beside = (i: number, most: number, wraps: boolean): [number, number] =>
  wraps
    ? [(i + most - 1) % most, (i + 1) % most]
    : [Math.max(i - 1, 0), Math.min(i + 1, most)];

/** The surface of a grid of points (`points`, three numbers each, finite).
 *
 *  - A wrapped parameter's last points are its first: checked to be at the
 *    same places (within a millionth of the surface's size), then made the
 *    very same numbers, so the seam is closed exactly.
 *  - An edge whose points are all at one place (a sphere's pole) is made
 *    one point: its triangles with no area are left out, and its vertices
 *    share one normal.
 *  - A normal is square to the surface's two directions at its vertex, each
 *    measured from the point before to the point after, across a seam; at a
 *    pole, where one of them is nothing, it is the sum of the faces round
 *    the pole, each weighed by its area.
 *  - The front is the side `du × dv` points to. A closed surface is turned
 *    faces out whichever way it was written. */
export function parametricSurface(
  points: Float64Array,
  grid: ParametricGrid,
): ParametricSurface | { problem: ParametricProblem } {
  const [su, sv] = grid.segments;
  const [wrapU, wrapV] = grid.wrap;
  const columns = su + 1;
  const rows = sv + 1;
  const count = columns * rows;
  const p = Float64Array.from(points.subarray(0, count * 3));
  const id = (i: number, j: number): number => j * columns + i;
  const point = (k: number): Vector => [
    at(p, k * 3),
    at(p, k * 3 + 1),
    at(p, k * 3 + 2),
  ];
  const distance = (a: number, b: number): number =>
    lengthOf(minus(point(a), point(b)));
  const copy = (from: number, to: number): void => {
    p.copyWithin(to * 3, from * 3, from * 3 + 3);
  };

  const low: Vector = [Infinity, Infinity, Infinity];
  const high: Vector = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < count; k++)
    point(k).forEach((each, axis) => {
      low[axis] = Math.min(at(low, axis), each);
      high[axis] = Math.max(at(high, axis), each);
    });
  const tolerance = 1e-6 * lengthOf(minus(high, low));

  // Seams: the end of a wrapped parameter is its start.
  if (wrapU)
    for (let j = 0; j < rows; j++) {
      const gap = distance(id(su, j), id(0, j));
      if (gap > tolerance)
        return { problem: { kind: "seam", along: "u", index: j, gap } };
      copy(id(0, j), id(su, j));
    }
  if (wrapV)
    for (let i = 0; i < columns; i++) {
      const gap = distance(id(i, sv), id(i, 0));
      if (gap > tolerance)
        return { problem: { kind: "seam", along: "v", index: i, gap } };
      copy(id(i, 0), id(i, sv));
    }

  // Which vertex's faces a vertex shares: its own, those across a seam, or
  // those of an edge that is one point.
  const shared = Int32Array.from({ length: count }, (_, k) => k);
  const find = (k: number): number => {
    let root = k;
    while (at(shared, root) !== root) root = at(shared, root);
    shared[k] = root;
    return root;
  };
  const join = (a: number, b: number): void => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) shared[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  if (wrapU) for (let j = 0; j < rows; j++) join(id(0, j), id(su, j));
  if (wrapV) for (let i = 0; i < columns; i++) join(id(i, 0), id(i, sv));

  /** Whether an edge's points are all where its first is; then they are
   *  made that point. */
  const pole = new Uint8Array(count);
  const collapse = (edge: number[]): boolean => {
    const first = at(edge, 0);
    if (!edge.every((k) => distance(k, first) <= tolerance)) return false;
    for (const k of edge) {
      copy(first, k);
      join(first, k);
      pole[k] = 1;
    }
    return true;
  };
  const row = (j: number): number[] =>
    Array.from({ length: columns }, (_, i) => id(i, j));
  const column = (i: number): number[] =>
    Array.from({ length: rows }, (_, j) => id(i, j));
  // (Both ends of each are looked at: one alone is a pole too.)
  const endsU = [collapse(column(0)), collapse(column(su))];
  const endsV = [collapse(row(0)), collapse(row(sv))];
  const closed =
    (wrapU || endsU.every(Boolean)) && (wrapV || endsV.every(Boolean));

  // Triangles, and the faces' normals summed at the vertices they share.
  const sums = new Float64Array(count * 3);
  let indices: number[] = [];
  let area = 0;
  let volume = 0;
  const triangle = (ids: readonly [number, number, number]): void => {
    const [a, b, c] = ids.map(point) as [Vector, Vector, Vector];
    const facing = cross(minus(b, a), minus(c, a));
    // No area between two corners at one place: a pole's sliver.
    if (lengthOf(minus(b, a)) === 0 || lengthOf(minus(c, b)) === 0) return;
    if (lengthOf(minus(a, c)) === 0) return;
    area += lengthOf(facing) / 2;
    // Measured from the surface's low corner, so a surface far from the
    // origin loses nothing.
    volume += dot(minus(a, low), facing) / 6;
    for (const k of ids) {
      const root = find(k) * 3;
      facing.forEach((each, axis) => {
        sums[root + axis] = at(sums, root + axis) + each;
      });
    }
    indices.push(...ids);
  };
  for (let j = 0; j < sv; j++)
    for (let i = 0; i < su; i++) {
      triangle([id(i, j), id(i + 1, j), id(i + 1, j + 1)]);
      triangle([id(i, j), id(i + 1, j + 1), id(i, j + 1)]);
    }
  if (!(area > tolerance * tolerance)) return { problem: { kind: "flat" } };

  const inside = closed && volume < 0;
  if (inside) {
    const turned: number[] = [];
    for (let t = 0; t < indices.length; t += 3)
      turned.push(at(indices, t), at(indices, t + 2), at(indices, t + 1));
    indices = turned;
  }
  const sign = inside ? -1 : 1;

  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const k = id(i, j);
      const [left, right] = beside(i, su, wrapU);
      const [below, above] = beside(j, sv, wrapV);
      const alongU = minus(point(id(right, j)), point(id(left, j)));
      const alongV = minus(point(id(i, above)), point(id(i, below)));
      let normal = cross(alongU, alongV);
      if (
        at(pole, k) === 1 ||
        lengthOf(normal) <= 1e-9 * lengthOf(alongU) * lengthOf(alongV)
      ) {
        const root = find(k) * 3;
        normal = [at(sums, root), at(sums, root + 1), at(sums, root + 2)];
      }
      // A vertex of no face with any area has no normal of its own.
      if (!(lengthOf(normal) > 0)) normal = [0, 1, 0];
      const scale = sign / lengthOf(normal);
      normals.set(
        normal.map((each) => each * scale),
        k * 3,
      );
      uvs.set([i / su, j / sv], k * 2);
    }
  return { positions: Float32Array.from(p), normals, uvs, indices, closed };
}

/** `displace h [scale s] [seed n]`: how far a surface is raised, and by
 *  which noise (a `noise` line's `scale` and `seed`). */
export interface ParametricDisplacement extends Pick<Noise, "scale" | "seed"> {
  height: number;
}

/** A surface's grid of points, each moved along the surface's normal there
 *  by `height` times the noise at the point (`noiseValueAt`: 0 to 1, the
 *  same bits on every machine): a plane becomes hills, a ball a rock.
 *
 *  The noise is read where the point is and nowhere else, so the two sides
 *  of a seam and the points of a pole, which are at one place with one
 *  normal, are moved alike and stay joined, and a part of a larger grid has
 *  the hills that part of the whole has. The result is points for
 *  `parametricSurface`, which gives the hills normals of their own. The work
 *  is the grid's points, a fixed number of steps each. */
export function displacedPoints(
  surface: Pick<ParametricSurface, "positions" | "normals">,
  { height, scale, seed }: ParametricDisplacement,
): Float64Array {
  const { positions, normals } = surface;
  const points = new Float64Array(positions.length);
  for (let k = 0; k < positions.length; k += 3) {
    const point: Vector = [
      at(positions, k),
      at(positions, k + 1),
      at(positions, k + 2),
    ];
    const raised = height * noiseValueAt({ scale, seed }, point);
    for (let axis = 0; axis < 3; axis++)
      points[k + axis] = at(point, axis) + raised * at(normals, k + axis);
  }
  return points;
}

/** A surface as an indexed geometry, with normals and uv. */
export function parametricGeometry(
  surface: ParametricSurface,
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(surface.positions, 3),
  );
  geometry.setAttribute(
    "normal",
    new THREE.BufferAttribute(surface.normals, 3),
  );
  geometry.setAttribute("uv", new THREE.BufferAttribute(surface.uvs, 2));
  geometry.setIndex(surface.indices);
  return geometry;
}
