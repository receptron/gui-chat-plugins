// `smoothUnion { blend b; ball x y z radius r; capsule … }`: balls and capsules
// joined into one body, with a fillet where they meet in place of a crease:
// a head and its ears, a body and its limbs.
//
// The parts are not meshes that are joined. Each is a distance (how far a
// place is from its surface, negative inside), the body is where one function
// of those distances is negative, and a mesh is drawn of that body:
//
// - **The function** (`smoothUnionDistance`). With `d` each part's distance
//   and `b` the blend: the nearest `d` where no part is nearer than `b`, and
//   `b − √Σ max(b − d, 0)²` elsewhere. Away from every other part by `b` or
//   more it is a part's own distance, so the surface there is that part's,
//   exactly; where two surfaces come within `b` of each other it is a fillet
//   (of radius `b` where they meet square). It is one sum over the parts, so
//   the order they are written in changes nothing, and a model with a
//   symmetry keeps it. A blend of 0 is the nearest distance: a plain union.
// - **The mesh** (`smoothUnionGeometry`). Marching Cubes over a grid of cubic
//   cells, with the table three.js ships (Bourke's, which settles a face two
//   cells share the same way from both sides, so the cells' triangles meet
//   edge to edge). One vertex for each grid edge the surface crosses, shared
//   by every triangle round it: an indexed mesh, closed because the grid's
//   outermost points are all outside the body (see `smoothUnionGrid`), with
//   the function's own gradient as the normal at each vertex.
// - **The bounds** (`smoothUnionGrid`). How large the grid is and how many
//   distances are measured over it are known from the parts' boxes before a
//   single one is measured, so what is too much is refused first. The grid is
//   walked a layer at a time and two layers are held, so memory is the grid's
//   cross-section and the mesh, and the mesh stops at the vertices it may have.
//
// - **The other bodies** (`SmoothHow`). An intersection is the same function
//   with every distance turned over, and turned back: `√Σ max(b + d, 0)² − b`,
//   what every part holds, less a fillet in its creases. A difference is the
//   intersection of its first part and the outsides of the rest. A shell is
//   the body less the same body made of parts `shell` smaller (and of cuts
//   `shell` larger): the function only rises with a distance, and a distance
//   changes by no more than a step, so every place within `shell` of the
//   hollow is in the body. The wall is nowhere thinner than `shell`.
// - **The materials** (`smoothUnionGeometry`'s `slots`). A part may have a
//   material slot of its own. The mesh is the same mesh, vertex for vertex:
//   each triangle is given the slot of the part whose surface it is, the one
//   nearest (as the function reads it) at the triangle's middle, and the
//   triangles are put in the order of their slots, one group a slot. No
//   vertex is added, moved or doubled, so the body is as closed as it was,
//   and the line between two materials runs along the triangles' edges,
//   within a cell of where the two parts are equally near.
//
// Nothing here knows the script: lengths are the caller's units and parts are
// counted from 0.

import * as THREE from "three";
import { triTable } from "three/examples/jsm/objects/MarchingCubes.js";

export type SmoothVector = [number, number, number];

/** A ball, or a capsule: every place within `radius` of a point, or of the
 *  straight line from one point to another. */
export type SmoothPart =
  | { kind: "ball"; centre: SmoothVector; radius: number }
  | { kind: "capsule"; from: SmoothVector; to: SmoothVector; radius: number };

/** Which body the parts make, and how thick its wall is when it is hollow
 *  (0, or none, is solid). Of a difference the first part is the body and the
 *  rest are cut from it. */
export type SmoothOperation = "union" | "difference" | "intersection";
export interface SmoothHow {
  operation?: SmoothOperation;
  shell?: number;
}

/** The cells along the longest side of the parts' box: the fewest, the most,
 *  and how many when a block names none. */
export const MIN_SMOOTH_RESOLUTION = 4;
export const MAX_SMOOTH_RESOLUTION = 256;
export const DEFAULT_SMOOTH_RESOLUTION = 48;
/** The most parts a block is written with. A part's cost is otherwise one
 *  pass over its own box (`MAX_SMOOTH_WORK` bounds them all), so this bounds
 *  only what is held for each: measured, 4096 sparse parts in about 0.3 s. */
export const MAX_SMOOTH_PARTS = 4096;
/** The most parts of a `smoothIntersection`, which measures every two of
 *  them against each other (`smoothAxisGap`) before its grid: 1024 is about
 *  half a million pairs, 0.3 s on a laptop, and 4096 would be 8.4 million,
 *  5 s. */
export const MAX_SMOOTH_INTERSECTION_PARTS = 1024;
/** The most work one block may ask for: see `SmoothGrid.work`. Under a second
 *  on a laptop (measured: 143 million in 0.96 s) and a few on a Worker,
 *  inside the conversion's own clock (`DEFAULT_MAX_DURATION_MS`). A grid has
 *  fewer points than its work, so this bounds its size too. */
export const MAX_SMOOTH_WORK = 100_000_000;
/** How near an end of a grid edge a vertex may be, as a part of the edge.
 *  A surface that passes through a grid point would put the vertices of
 *  every edge at that point in one place, and a triangle between them would
 *  have no area: kept this far off, no two vertices coincide. */
const EDGE_MARGIN = 0.01;
/** A triangle of the table's, its corners in the order that turns it over. */
const TURNED = [0, 2, 1] as const;

/** The grid a block is drawn on. */
export interface SmoothGrid {
  /** The side of a cell. */
  cell: number;
  /** The grid's first point. */
  origin: SmoothVector;
  /** The cells along X, Y and Z. */
  cells: SmoothVector;
  /** The grid's points. */
  points: number;
  /** What drawing it costs, in steps: one for each of the grid's points, and
   *  one for each part at each point near enough for that part to matter
   *  there (a distance measured). */
  work: number;
  /** The parts' own box, with no room for the blend: of a difference its
   *  first part's, of an intersection the box every part's box shares. */
  box: { min: SmoothVector; max: SmoothVector };
  /** The body the grid was made for. */
  how: SmoothHow;
}

const AXES = [0, 1, 2] as const;

/** The two ends of a part's axis: of a ball, its centre twice. */
function endsOf(part: SmoothPart): [SmoothVector, SmoothVector] {
  return part.kind === "ball"
    ? [part.centre, part.centre]
    : [part.from, part.to];
}

/** The box round one part. */
function boxOf(part: SmoothPart): { min: SmoothVector; max: SmoothVector } {
  const [from, to] = endsOf(part);
  return {
    min: AXES.map(
      (a) => Math.min(from[a], to[a]) - part.radius,
    ) as SmoothVector,
    max: AXES.map(
      (a) => Math.max(from[a], to[a]) + part.radius,
    ) as SmoothVector,
  };
}

/** 1 for a part whose distance the function reads as it is, −1 for one it
 *  reads turned over: every part of an intersection, and the first of a
 *  difference. The result is turned back (`signOf`). */
const turnOf = (
  operation: SmoothOperation | undefined,
  part: number,
): number =>
  operation === "intersection" || (operation === "difference" && part === 0)
    ? -1
    : 1;
const signOf = ({ operation = "union" }: SmoothHow): number =>
  operation === "union" ? 1 : -1;

/** The grid's points part `index` is measured at, as the first and the last
 *  along each axis: those within the blend and a cell of the part's box (and
 *  of a cut, the shell its hollow grows it by), and one more for rounding. A
 *  part's distance at any other point is more than the blend and a cell,
 *  where it changes neither the surface nor a vertex. A part read turned
 *  over matters everywhere outside it, and is measured at every point. */
function reachOf(
  part: SmoothPart,
  index: number,
  blend: number,
  grid: Pick<SmoothGrid, "cell" | "origin" | "cells" | "how">,
): [number, number][] {
  if (turnOf(grid.how.operation, index) < 0)
    return AXES.map((a) => [0, grid.cells[a]]);
  const box = boxOf(part);
  const reach =
    blend + grid.cell + (signOf(grid.how) < 0 ? (grid.how.shell ?? 0) : 0);
  return AXES.map((a) => [
    Math.max(0, Math.floor((box.min[a] - reach - grid.origin[a]) / grid.cell)),
    Math.min(
      grid.cells[a],
      Math.ceil((box.max[a] + reach - grid.origin[a]) / grid.cell),
    ),
  ]);
}

/** The grid for `parts` at a `resolution`: cubic cells, `resolution` of them
 *  along the longest side of the parts' own box, so the size of a cell does
 *  not depend on the blend. The grid is that box, with room on every side
 *  for what the blend adds and one cell more, about the box's centre.
 *
 *  The room is `blend × (1 − 1/√n)` for `n` parts: the function is negative
 *  only where `Σ max(blend − d, 0)² > blend²`, and outside the box by more
 *  than that every one of the `n` terms is too small for it. So the grid's
 *  outermost points are outside the body by a cell, and the mesh closes
 *  inside the grid.
 *
 *  A difference is inside its first part and an intersection inside every
 *  part, blend or none, so their box is the first part's, or the box every
 *  part's box shares (there is one where every two parts overlap: see
 *  `smoothAxisGap`), with no room.
 *
 *  Nothing is measured here: the answer is arithmetic on the parts' boxes. */
export function smoothUnionGrid(
  parts: readonly SmoothPart[],
  blend: number,
  resolution: number,
  how: SmoothHow = {},
): SmoothGrid {
  const { operation = "union" } = how;
  const [least, most, start] =
    operation === "intersection"
      ? [Math.max, Math.min, -Infinity]
      : [Math.min, Math.max, Infinity];
  const min: SmoothVector = [start, start, start];
  const max: SmoothVector = [-start, -start, -start];
  for (const part of operation === "difference" ? parts.slice(0, 1) : parts) {
    const box = boxOf(part);
    for (const a of AXES) {
      min[a] = least(min[a], box.min[a]);
      max[a] = most(max[a], box.max[a]);
    }
  }
  const longest = Math.max(...AXES.map((a) => max[a] - min[a]));
  const cell = longest / resolution;
  const room =
    operation === "union"
      ? blend * (1 - 1 / Math.sqrt(Math.max(1, parts.length)))
      : 0;
  const cells = AXES.map(
    (a) => Math.ceil((max[a] - min[a] + 2 * room) / cell - 1e-9) + 2,
  ) as SmoothVector;
  const origin = AXES.map(
    (a) => (min[a] + max[a]) / 2 - (cells[a] * cell) / 2,
  ) as SmoothVector;
  const points = (cells[0] + 1) * (cells[1] + 1) * (cells[2] + 1);
  let work = points;
  parts.forEach((part, i) => {
    work += reachOf(part, i, blend, { cell, origin, cells, how }).reduce(
      (count, [first, last]) => count * Math.max(0, last - first + 1),
      1,
    );
  });
  return { cell, origin, cells, points, work, box: { min, max }, how };
}

/** How far apart the axes of two parts are at their nearest: a ball's is its
 *  centre. Less the two radii, it is the gap between them; where that is
 *  below 0 they overlap by as much, and what both hold is that thick. */
export function smoothAxisGap(one: SmoothPart, other: SmoothPart): number {
  const [p, pEnd] = endsOf(one);
  const [q, qEnd] = endsOf(other);
  const dot = (u: SmoothVector, v: SmoothVector) =>
    u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const clamp = (t: number) => Math.min(1, Math.max(0, t));
  const u = AXES.map((a) => pEnd[a] - p[a]) as SmoothVector;
  const v = AXES.map((a) => qEnd[a] - q[a]) as SmoothVector;
  const between = AXES.map((a) => p[a] - q[a]) as SmoothVector;
  const [uu, vv, uv] = [dot(u, u), dot(v, v), dot(u, v)];
  const [ub, vb] = [dot(u, between), dot(v, between)];
  const across = uu * vv - uv * uv;
  // How far along each axis its nearest place to the other is, from 0 to 1:
  // of two lines first (of two side by side, from an end), then held to the
  // other's ends, and the first's nearest to that.
  let s = uu > 0 && across > 0 ? clamp((uv * vb - ub * vv) / across) : 0;
  const t = vv > 0 ? clamp((uv * s + vb) / vv) : 0;
  s = uu > 0 ? clamp((uv * t - ub) / uu) : 0;
  return Math.hypot(...AXES.map((a) => between[a] + u[a] * s - v[a] * t));
}

/** The finest resolution, up to `most`, whose grid is within `work`; or
 *  undefined when not even the coarsest is. */
export function smoothResolutionWithin(
  parts: readonly SmoothPart[],
  blend: number,
  most: number,
  work = MAX_SMOOTH_WORK,
  how: SmoothHow = {},
): number | undefined {
  const fits = (resolution: number) =>
    smoothUnionGrid(parts, blend, resolution, how).work <= work;
  if (!fits(MIN_SMOOTH_RESOLUTION)) return undefined;
  let low = MIN_SMOOTH_RESOLUTION;
  let high = Math.max(low, most);
  // More cells is more work, so the finest that fits is found by halving.
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** A part as the numbers its distance is measured with: the two ends of its
 *  axis, its radius, and one over the square of the axis's length (0 for a
 *  ball, and for a capsule whose ends are one place). */
const PACKED = 8;
function pack(parts: readonly SmoothPart[]): Float64Array {
  const packed = new Float64Array(parts.length * PACKED);
  parts.forEach((part, i) => {
    const [from, to] = endsOf(part);
    const squared = Math.hypot(...AXES.map((a) => to[a] - from[a])) ** 2;
    packed.set(
      [...from, ...to, part.radius, squared > 0 ? 1 / squared : 0],
      i * PACKED,
    );
  });
  return packed;
}

/** The function the body is the negative side of, at one place: every part
 *  measured, none left out. `smoothUnionGeometry` draws the same function,
 *  measuring each part only where it matters. */
export function smoothUnionDistance(
  parts: readonly SmoothPart[],
  blend: number,
  [x, y, z]: SmoothVector,
  how: SmoothHow = {},
): number {
  const sign = signOf(how);
  const turned = parts.map((part, i) => {
    const [from, to] = endsOf(part);
    const [ax, ay, az] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const [px, py, pz] = [x - from[0], y - from[1], z - from[2]];
    const squared = ax * ax + ay * ay + az * az;
    // How far along the axis the nearest place on it is, from 0 to 1.
    const t =
      squared > 0
        ? Math.min(1, Math.max(0, (px * ax + py * ay + pz * az) / squared))
        : 0;
    return (
      turnOf(how.operation, i) *
      (Math.hypot(px - ax * t, py - ay * t, pz - az * t) - part.radius)
    );
  });
  /** The body of the parts, each `shift` further off. */
  const body = (shift: number): number => {
    let nearest = Infinity;
    let sum = 0;
    for (const each of turned) {
      const distance = each + shift;
      nearest = Math.min(nearest, distance);
      if (distance < blend) sum += (blend - distance) ** 2;
    }
    return (
      sign * (blend > 0 && nearest < blend ? blend - Math.sqrt(sum) : nearest)
    );
  };
  const shell = how.shell ?? 0;
  return shell > 0 ? Math.max(body(0), -body(sign * shell)) : body(0);
}

/** The mesh ran past the vertices it may have, `layer` layers into a grid of
 *  `layers`. */
export class SmoothUnionOverflow extends Error {
  constructor(
    readonly vertices: number,
    readonly layer: number,
    readonly layers: number,
  ) {
    super(`A smooth union's mesh exceeds ${vertices} vertices`);
    this.name = "SmoothUnionOverflow";
  }
}

/** One layer of the grid: the function at each point, its gradient there,
 *  the part nearest it (when materials are told apart; -1 for none), and the
 *  vertex on the edge that leaves each point along X and along Y (-1 where
 *  the surface does not cross it). */
interface Layer {
  value: Float64Array;
  gradient: Float32Array;
  owner: Int32Array;
  alongX: Int32Array;
  alongY: Int32Array;
}

/** The surface of the body `parts` make at `blend`, drawn on `grid`: one
 *  closed, indexed mesh whose triangles face out, with a normal at each
 *  vertex. Throws a `SmoothUnionOverflow` rather than make more than
 *  `maxVertices` vertices. Empty (no vertex, no triangle) when no grid point
 *  is inside the body: every part is thinner than a cell, or the parts of a
 *  difference or an intersection leave nothing. `userData.hollow` is how
 *  many of the grid's points are in a shell's hollow.
 *
 *  `slots` is the material slot of each part, for a body of more than one
 *  material. The vertices are the ones drawn without it. Each triangle takes
 *  the slot of the part nearest its middle, as the function reads the parts
 *  (so a cut's wall is the cut's, and each face of an intersection its own
 *  part's); of two as near, the part written first. Only the parts nearest
 *  the triangle's own corners are measured for it, so telling the materials
 *  apart is at most two distances a vertex and four a triangle. The
 *  triangles are then in the order of their slots, a group for each slot
 *  that has any, and `userData.slots` lists those slots in order: a group's
 *  `materialIndex` counts along that list. With one slot drawn there is no
 *  group, and the index is as it is without `slots`. */
export function smoothUnionGeometry(
  parts: readonly SmoothPart[],
  blend: number,
  grid: SmoothGrid,
  maxVertices = Infinity,
  slots?: readonly number[],
): THREE.BufferGeometry {
  const [nx, ny, nz] = grid.cells;
  const [ox, oy, oz] = grid.origin;
  const cell = grid.cell;
  const stride = nx + 1;
  const layerSize = stride * (ny + 1);
  const packed = pack(parts);
  const reaches = parts.map((part, i) => reachOf(part, i, blend, grid));
  const sign = signOf(grid.how);
  // A shell's hollow is the same body with every distance moved by `shift`.
  const shift = sign * (grid.how.shell ?? 0);
  const shelled = shift !== 0;
  let hollow = 0;

  const tracked = slots !== undefined;
  const slotOf = (part: number): number => slots?.[part] ?? 0;
  /** Part `p`'s distance at a place, as the function reads it. */
  const turnedDistance = (p: number, x: number, y: number, z: number) => {
    const base = p * PACKED;
    const ax = packed[base] as number;
    const ay = packed[base + 1] as number;
    const az = packed[base + 2] as number;
    const bx = (packed[base + 3] as number) - ax;
    const by = (packed[base + 4] as number) - ay;
    const bz = (packed[base + 5] as number) - az;
    const [px, py, pz] = [x - ax, y - ay, z - az];
    const along = (px * bx + py * by + pz * bz) * (packed[base + 7] as number);
    const t = along < 0 ? 0 : along > 1 ? 1 : along;
    return (
      turnOf(grid.how.operation, p) *
      (Math.hypot(px - bx * t, py - by * t, pz - bz * t) -
        (packed[base + 6] as number))
    );
  };
  /** The nearer of two parts at a place: of two as near, the first written
   *  (-1 is no part). */
  const nearer = (
    one: number,
    other: number,
    x: number,
    y: number,
    z: number,
  ): number => {
    if (other < 0 || other === one) return one;
    if (one < 0) return other;
    const a = turnedDistance(one, x, y, z);
    const b = turnedDistance(other, x, y, z);
    return b < a || (b === a && other < one) ? other : one;
  };

  const newLayer = (): Layer => ({
    value: new Float64Array(layerSize),
    gradient: new Float32Array(layerSize * 3),
    owner: new Int32Array(tracked ? layerSize : 0),
    alongX: new Int32Array(layerSize),
    alongY: new Int32Array(layerSize),
  });
  let lower = newLayer();
  let upper = newLayer();
  const alongZ = new Int32Array(layerSize);
  // Of the parts nearer than the blend, at each point of the layer being
  // measured: the sum of `(blend − d)²`, and of `(blend − d) × ∇d`.
  const sum = new Float64Array(layerSize);
  const pull = new Float64Array(layerSize * 3);
  // The same two sums for a shell's hollow.
  const sumIn = new Float64Array(shelled ? layerSize : 0);
  const pullIn = new Float64Array(shelled ? layerSize * 3 : 0);

  /** Measure layer `k` into `layer`. */
  const measure = (k: number, layer: Layer): void => {
    const { value, gradient, owner } = layer;
    value.fill(Infinity);
    gradient.fill(0);
    owner.fill(-1);
    sum.fill(0);
    pull.fill(0);
    sumIn.fill(0);
    pullIn.fill(0);
    const z = oz + k * cell;
    for (let p = 0; p < parts.length; p++) {
      const [[i0, i1], [j0, j1], [k0, k1]] = reaches[p] as [
        [number, number],
        [number, number],
        [number, number],
      ];
      if (k < k0 || k > k1) continue;
      const turn = turnOf(grid.how.operation, p);
      const base = p * PACKED;
      const ax = packed[base] as number;
      const ay = packed[base + 1] as number;
      const az = packed[base + 2] as number;
      const bx = (packed[base + 3] as number) - ax;
      const by = (packed[base + 4] as number) - ay;
      const bz = (packed[base + 5] as number) - az;
      const radius = packed[base + 6] as number;
      const inverse = packed[base + 7] as number;
      const pz = z - az;
      for (let j = j0; j <= j1; j++) {
        const py = oy + j * cell - ay;
        const partial = py * by + pz * bz;
        for (let i = i0; i <= i1; i++) {
          const px = ox + i * cell - ax;
          let t = (px * bx + partial) * inverse;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = px - bx * t;
          const qy = py - by * t;
          const qz = pz - bz * t;
          const length = Math.sqrt(qx * qx + qy * qy + qz * qz);
          const distance = turn * (length - radius);
          const unit = length > 0 ? turn / length : 0;
          const n = j * stride + i;
          if (distance < (value[n] as number)) {
            value[n] = distance;
            gradient[n * 3] = qx * unit;
            gradient[n * 3 + 1] = qy * unit;
            gradient[n * 3 + 2] = qz * unit;
            if (tracked) owner[n] = p;
          }
          if (distance < blend) {
            const weight = (blend - distance) * unit;
            sum[n] = (sum[n] as number) + (blend - distance) ** 2;
            pull[n * 3] = (pull[n * 3] as number) + qx * weight;
            pull[n * 3 + 1] = (pull[n * 3 + 1] as number) + qy * weight;
            pull[n * 3 + 2] = (pull[n * 3 + 2] as number) + qz * weight;
          }
          if (shelled && distance + shift < blend) {
            const within = blend - distance - shift;
            const weight = within * unit;
            sumIn[n] = (sumIn[n] as number) + within ** 2;
            pullIn[n * 3] = (pullIn[n * 3] as number) + qx * weight;
            pullIn[n * 3 + 1] = (pullIn[n * 3 + 1] as number) + qy * weight;
            pullIn[n * 3 + 2] = (pullIn[n * 3 + 2] as number) + qz * weight;
          }
        }
      }
    }
    const edgeLayer = k === 0 || k === nz;
    for (let j = 0, n = 0; j <= ny; j++) {
      const edgeRow = edgeLayer || j === 0 || j === ny;
      for (let i = 0; i <= nx; i++, n++) {
        const nearest = value[n] as number;
        if (nearest === Infinity) {
          // No part within a cell and the blend: outside, and on no edge the
          // surface crosses, so how far outside is never read.
          value[n] = cell;
        } else {
          // The hollow's own function and gradient, read before the body's
          // replace what both are made from.
          let wall = -Infinity;
          let inward: number[] = [];
          if (shelled) {
            const blended = blend > 0 && nearest + shift < blend;
            const reach = blended ? Math.sqrt(sumIn[n] as number) : 1;
            const from = blended ? pullIn : gradient;
            wall = -sign * (blended ? blend - reach : nearest + shift);
            inward = [0, 1, 2].map(
              (a) => (-sign * (from[n * 3 + a] as number)) / reach,
            );
          }
          if (blend > 0 && nearest < blend) {
            const reach = Math.sqrt(sum[n] as number);
            value[n] = blend - reach;
            gradient[n * 3] = (pull[n * 3] as number) / reach;
            gradient[n * 3 + 1] = (pull[n * 3 + 1] as number) / reach;
            gradient[n * 3 + 2] = (pull[n * 3 + 2] as number) / reach;
          }
          if (sign < 0) {
            value[n] = -(value[n] as number);
            for (let a = 0; a < 3; a++)
              gradient[n * 3 + a] = -(gradient[n * 3 + a] as number);
          }
          // A shell is where the body is and its hollow is not.
          if (wall > (value[n] as number)) {
            // On the hollow's own surface is in the wall: a hollow that is
            // one point of the grid, at a part's very middle, is none.
            value[n] = wall === 0 ? -Number.MIN_VALUE : wall;
            gradient.set(inward, n * 3);
            if (wall > 0) hollow++;
          }
        }
        // The grid's outermost points are outside by construction
        // (`smoothUnionGrid`). Held to it, so that no rounding anywhere can
        // leave the mesh open at the grid's edge.
        if ((edgeRow || i === 0 || i === nx) && !((value[n] as number) > 0))
          value[n] = cell;
      }
    }
  };

  let positions = new Float32Array(3 * 4096);
  let normals = new Float32Array(3 * 4096);
  let vertices = 0;
  // The part each vertex is on, when materials are told apart.
  let owners = new Int32Array(tracked ? 4096 : 0);
  let indices = new Uint32Array(3 * 8192);
  let corners = 0;
  let layerNow = 0;

  /** A vertex on the edge from a point of layer `a` to one of layer `b`
   *  (`na` and `nb` in each), which starts at `(x, y, z)` and runs one cell
   *  along `axis`: where the function, taken as straight between the two
   *  points, is 0. */
  const vertex = (
    a: Layer,
    na: number,
    b: Layer,
    nb: number,
    x: number,
    y: number,
    z: number,
    axis: 0 | 1 | 2,
  ): number => {
    if (vertices >= maxVertices)
      throw new SmoothUnionOverflow(maxVertices, layerNow, nz);
    if (vertices * 3 === positions.length) {
      const grown = new Float32Array(positions.length * 2);
      grown.set(positions);
      positions = grown;
      const grownNormals = new Float32Array(normals.length * 2);
      grownNormals.set(normals);
      normals = grownNormals;
      if (tracked) {
        const grownOwners = new Int32Array(owners.length * 2);
        grownOwners.set(owners);
        owners = grownOwners;
      }
    }
    const va = a.value[na] as number;
    const vb = b.value[nb] as number;
    const t = Math.min(1 - EDGE_MARGIN, Math.max(EDGE_MARGIN, va / (va - vb)));
    const at = vertices * 3;
    positions[at] = x + (axis === 0 ? t * cell : 0);
    positions[at + 1] = y + (axis === 1 ? t * cell : 0);
    positions[at + 2] = z + (axis === 2 ? t * cell : 0);
    const ga = a.gradient;
    const gb = b.gradient;
    const gx = (ga[na * 3] as number) * (1 - t) + (gb[nb * 3] as number) * t;
    const gy =
      (ga[na * 3 + 1] as number) * (1 - t) + (gb[nb * 3 + 1] as number) * t;
    const gz =
      (ga[na * 3 + 2] as number) * (1 - t) + (gb[nb * 3 + 2] as number) * t;
    const length = Math.sqrt(gx * gx + gy * gy + gz * gz);
    if (length > 1e-9) {
      normals[at] = gx / length;
      normals[at + 1] = gy / length;
      normals[at + 2] = gz / length;
    } else {
      // The gradients cancel (the saddle between two parts): out along the
      // edge, from its inside end to its outside one.
      normals[at + axis] = va < 0 ? 1 : -1;
    }
    if (tracked)
      owners[vertices] = nearer(
        a.owner[na] as number,
        b.owner[nb] as number,
        positions[at] as number,
        positions[at + 1] as number,
        positions[at + 2] as number,
      );
    return vertices++;
  };

  /** The vertices on the edges that lie in layer `k`. */
  const cross = (k: number, layer: Layer): void => {
    const { value, alongX, alongY } = layer;
    const z = oz + k * cell;
    for (let j = 0, n = 0; j <= ny; j++) {
      const y = oy + j * cell;
      for (let i = 0; i <= nx; i++, n++) {
        const inside = (value[n] as number) < 0;
        alongX[n] =
          i < nx && inside !== (value[n + 1] as number) < 0
            ? vertex(layer, n, layer, n + 1, ox + i * cell, y, z, 0)
            : -1;
        alongY[n] =
          j < ny && inside !== (value[n + stride] as number) < 0
            ? vertex(layer, n, layer, n + stride, ox + i * cell, y, z, 1)
            : -1;
      }
    }
  };

  measure(0, lower);
  cross(0, lower);
  for (let k = 0; k < nz; k++) {
    layerNow = k;
    measure(k + 1, upper);
    cross(k + 1, upper);
    const z = oz + k * cell;
    const low = lower.value;
    const high = upper.value;
    for (let j = 0, n = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++, n++)
        alongZ[n] =
          (low[n] as number) < 0 !== (high[n] as number) < 0
            ? vertex(lower, n, upper, n, ox + i * cell, oy + j * cell, z, 2)
            : -1;

    // A cell's corners and edges are numbered as three.js's table numbers
    // them: corners 0 to 3 round the lower face from this point (+X, +Y,
    // −X), 4 to 7 above them; edges 0 to 3 round the lower face, 4 to 7
    // round the upper, 8 to 11 the uprights.
    const edges = [
      [lower.alongX, 0],
      [lower.alongY, 1],
      [lower.alongX, stride],
      [lower.alongY, 0],
      [upper.alongX, 0],
      [upper.alongY, 1],
      [upper.alongX, stride],
      [upper.alongY, 0],
      [alongZ, 0],
      [alongZ, 1],
      [alongZ, stride + 1],
      [alongZ, stride],
    ] as const;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const n = j * stride + i;
        const corner =
          ((low[n] as number) < 0 ? 1 : 0) |
          ((low[n + 1] as number) < 0 ? 2 : 0) |
          ((low[n + stride + 1] as number) < 0 ? 4 : 0) |
          ((low[n + stride] as number) < 0 ? 8 : 0) |
          ((high[n] as number) < 0 ? 16 : 0) |
          ((high[n + 1] as number) < 0 ? 32 : 0) |
          ((high[n + stride + 1] as number) < 0 ? 64 : 0) |
          ((high[n + stride] as number) < 0 ? 128 : 0);
        if (corner === 0 || corner === 255) continue;
        for (let row = corner * 16; triTable[row] !== -1; row += 3) {
          if (corners + 3 > indices.length) {
            const grown = new Uint32Array(indices.length * 2);
            grown.set(indices);
            indices = grown;
          }
          // As the table writes a triangle it faces the cell's marked
          // corners. Marked here are the corners inside the body, so each
          // triangle is written the other way round, to face out.
          for (const c of TURNED) {
            const [edge, offset] = edges[triTable[row + c] as number] as [
              Int32Array,
              number,
            ];
            indices[corners++] = edge[n + offset] as number;
          }
        }
      }
    [lower, upper] = [upper, lower];
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(positions.slice(0, vertices * 3), 3),
  );
  geometry.setAttribute(
    "normal",
    new THREE.BufferAttribute(normals.slice(0, vertices * 3), 3),
  );
  // CSG reads UVs even from an untextured shape.
  geometry.setAttribute(
    "uv",
    new THREE.BufferAttribute(new Float32Array(vertices * 2), 2),
  );
  let index = indices.slice(0, corners);
  if (slots !== undefined) {
    // Each triangle's slot, and how many triangles each slot has.
    const triangles = corners / 3;
    const slotAt = new Int32Array(triangles);
    const counts = new Map<number, number>();
    for (let t = 0; t < triangles; t++) {
      const a = owners[index[t * 3] as number] as number;
      const b = owners[index[t * 3 + 1] as number] as number;
      const c = owners[index[t * 3 + 2] as number] as number;
      let slot = slotOf(a);
      if (slotOf(b) !== slot || slotOf(c) !== slot) {
        const middle = AXES.map(
          (axis) =>
            ((positions[(index[t * 3] as number) * 3 + axis] as number) +
              (positions[(index[t * 3 + 1] as number) * 3 + axis] as number) +
              (positions[(index[t * 3 + 2] as number) * 3 + axis] as number)) /
            3,
        ) as SmoothVector;
        slot = slotOf(nearer(nearer(a, b, ...middle), c, ...middle));
      }
      slotAt[t] = slot;
      counts.set(slot, (counts.get(slot) ?? 0) + 1);
    }
    const drawn = [...counts.keys()].sort((one, other) => one - other);
    geometry.userData.slots = drawn;
    if (drawn.length > 1) {
      // The triangles in the order of their slots, and as they were within
      // one: where each slot's begin, then each triangle to its place.
      const next = new Map<number, number>();
      let start = 0;
      drawn.forEach((slot, material) => {
        const count = (counts.get(slot) ?? 0) * 3;
        geometry.addGroup(start, count, material);
        next.set(slot, start);
        start += count;
      });
      const sorted = new Uint32Array(corners);
      for (let t = 0; t < triangles; t++) {
        const to = next.get(slotAt[t] as number) as number;
        sorted.set(index.subarray(t * 3, t * 3 + 3), to);
        next.set(slotAt[t] as number, to + 3);
      }
      index = sorted;
    }
  }
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.userData.hollow = hollow;
  return geometry;
}
