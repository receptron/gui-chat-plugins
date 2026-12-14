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

/** The cells along the longest side of the parts' box: the fewest, the most,
 *  and how many when a block names none. */
export const MIN_SMOOTH_RESOLUTION = 4;
export const MAX_SMOOTH_RESOLUTION = 256;
export const DEFAULT_SMOOTH_RESOLUTION = 48;
/** The most parts a block is written with. */
export const MAX_SMOOTH_PARTS = 1024;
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
  /** The parts' own box, with no room for the blend. */
  box: { min: SmoothVector; max: SmoothVector };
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

/** The grid's points a part is measured at, as the first and the last along
 *  each axis: those within the blend and a cell of the part's box, and one
 *  more for rounding. A part's distance at any other point is more than the
 *  blend and a cell, where it changes neither the surface nor a vertex. */
function reachOf(
  part: SmoothPart,
  blend: number,
  grid: Pick<SmoothGrid, "cell" | "origin" | "cells">,
): [number, number][] {
  const box = boxOf(part);
  const reach = blend + grid.cell;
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
 *  Nothing is measured here: the answer is arithmetic on the parts' boxes. */
export function smoothUnionGrid(
  parts: readonly SmoothPart[],
  blend: number,
  resolution: number,
): SmoothGrid {
  const min: SmoothVector = [Infinity, Infinity, Infinity];
  const max: SmoothVector = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    const box = boxOf(part);
    for (const a of AXES) {
      min[a] = Math.min(min[a], box.min[a]);
      max[a] = Math.max(max[a], box.max[a]);
    }
  }
  const longest = Math.max(...AXES.map((a) => max[a] - min[a]));
  const cell = longest / resolution;
  const room = blend * (1 - 1 / Math.sqrt(Math.max(1, parts.length)));
  const cells = AXES.map(
    (a) => Math.ceil((max[a] - min[a] + 2 * room) / cell - 1e-9) + 2,
  ) as SmoothVector;
  const origin = AXES.map(
    (a) => (min[a] + max[a]) / 2 - (cells[a] * cell) / 2,
  ) as SmoothVector;
  const points = (cells[0] + 1) * (cells[1] + 1) * (cells[2] + 1);
  let work = points;
  for (const part of parts)
    work += reachOf(part, blend, { cell, origin, cells }).reduce(
      (count, [first, last]) => count * Math.max(0, last - first + 1),
      1,
    );
  return { cell, origin, cells, points, work, box: { min, max } };
}

/** The finest resolution, up to `most`, whose grid is within `work`; or
 *  undefined when not even the coarsest is. */
export function smoothResolutionWithin(
  parts: readonly SmoothPart[],
  blend: number,
  most: number,
  work = MAX_SMOOTH_WORK,
): number | undefined {
  const fits = (resolution: number) =>
    smoothUnionGrid(parts, blend, resolution).work <= work;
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
): number {
  let nearest = Infinity;
  let sum = 0;
  for (const part of parts) {
    const [from, to] = endsOf(part);
    const [ax, ay, az] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const [px, py, pz] = [x - from[0], y - from[1], z - from[2]];
    const squared = ax * ax + ay * ay + az * az;
    // How far along the axis the nearest place on it is, from 0 to 1.
    const t =
      squared > 0
        ? Math.min(1, Math.max(0, (px * ax + py * ay + pz * az) / squared))
        : 0;
    const distance =
      Math.hypot(px - ax * t, py - ay * t, pz - az * t) - part.radius;
    nearest = Math.min(nearest, distance);
    if (distance < blend) sum += (blend - distance) ** 2;
  }
  return blend > 0 && nearest < blend ? blend - Math.sqrt(sum) : nearest;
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
 *  and the vertex on the edge that leaves each point along X and along Y
 *  (-1 where the surface does not cross it). */
interface Layer {
  value: Float64Array;
  gradient: Float32Array;
  alongX: Int32Array;
  alongY: Int32Array;
}

/** The surface of the body `parts` make at `blend`, drawn on `grid`: one
 *  closed, indexed mesh whose triangles face out, with a normal at each
 *  vertex. Throws a `SmoothUnionOverflow` rather than make more than
 *  `maxVertices` vertices. Empty (no vertex, no triangle) when no grid point
 *  is inside the body: every part is thinner than a cell. */
export function smoothUnionGeometry(
  parts: readonly SmoothPart[],
  blend: number,
  grid: SmoothGrid,
  maxVertices = Infinity,
): THREE.BufferGeometry {
  const [nx, ny, nz] = grid.cells;
  const [ox, oy, oz] = grid.origin;
  const cell = grid.cell;
  const stride = nx + 1;
  const layerSize = stride * (ny + 1);
  const packed = pack(parts);
  const reaches = parts.map((part) => reachOf(part, blend, grid));

  const newLayer = (): Layer => ({
    value: new Float64Array(layerSize),
    gradient: new Float32Array(layerSize * 3),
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

  /** Measure layer `k` into `layer`. */
  const measure = (k: number, layer: Layer): void => {
    const { value, gradient } = layer;
    value.fill(Infinity);
    gradient.fill(0);
    sum.fill(0);
    pull.fill(0);
    const z = oz + k * cell;
    for (let p = 0; p < parts.length; p++) {
      const [[i0, i1], [j0, j1], [k0, k1]] = reaches[p] as [
        [number, number],
        [number, number],
        [number, number],
      ];
      if (k < k0 || k > k1) continue;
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
          const distance = length - radius;
          const unit = length > 0 ? 1 / length : 0;
          const n = j * stride + i;
          if (distance < (value[n] as number)) {
            value[n] = distance;
            gradient[n * 3] = qx * unit;
            gradient[n * 3 + 1] = qy * unit;
            gradient[n * 3 + 2] = qz * unit;
          }
          if (distance < blend) {
            const weight = (blend - distance) * unit;
            sum[n] = (sum[n] as number) + (blend - distance) ** 2;
            pull[n * 3] = (pull[n * 3] as number) + qx * weight;
            pull[n * 3 + 1] = (pull[n * 3 + 1] as number) + qy * weight;
            pull[n * 3 + 2] = (pull[n * 3 + 2] as number) + qz * weight;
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
        } else if (blend > 0 && nearest < blend) {
          const reach = Math.sqrt(sum[n] as number);
          value[n] = blend - reach;
          gradient[n * 3] = (pull[n * 3] as number) / reach;
          gradient[n * 3 + 1] = (pull[n * 3 + 1] as number) / reach;
          gradient[n * 3 + 2] = (pull[n * 3 + 2] as number) / reach;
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
  geometry.setIndex(new THREE.BufferAttribute(indices.slice(0, corners), 1));
  return geometry;
}
