// `bend { … }`, `twist { … }` and `taper { … }`: the shapes a block builds,
// deformed along one of the block's axes.
//
// The three are one thing done three ways. Each takes a mesh in the block's
// space and a span along an axis, the lowest place the block's shapes reach
// on it to the highest, and moves every vertex by a rule that depends on how
// far along the span it is:
//
// - **twist** turns each cross-section about the axis, by nothing at the low
//   end and by the whole angle at the high end.
// - **taper** scales each cross-section about the axis, by 1 at the low end
//   and by the factor at the high end.
// - **bend** curls the axis into an arc of the angle, toward one side. The
//   low end stays where it is, and the line the axis itself was keeps its
//   length: what is inside the bend is squeezed along it, what is outside
//   stretched.
//
// What they share is here once:
//
// - **Slicing** (`sliceGeometry`, `deformCuts`). A cube has no vertices
//   between its ends, so moving its vertices would only shear it. The mesh
//   is cut first by planes across the axis, evenly from the low end to the
//   high end (and a twist's by planes along it too: `deformCuts` says why).
//   A cut edge gets the same new vertex from both triangles that share it,
//   whichever comes first and whichever way each runs along it, so a closed
//   mesh stays closed.
// - **Normals** (`deformGeometry`). A vertex keeps the normal it had, carried
//   through the deformation (by the inverse transpose of its derivative
//   there) and not recomputed from the new triangles. A face that was flat is
//   then shaded as the curve it became, and an edge that was sharp stays
//   sharp: a cube's faces bend smoothly and still meet in creases.
//
// Nothing here knows the script: lengths are the caller's units, angles are
// radians and axes are 0, 1 and 2 for x, y and z.

import * as THREE from "three";
import { at } from "./at";

export type DeformKind = "bend" | "twist" | "taper";
export type DeformAxis = 0 | 1 | 2;

/** The most cuts-plus-one a block's span is divided in. */
export const MAX_DEFORM_SEGMENTS = 256;
/** The most parts a `twist`'s shapes are cut in across its axis, each way. */
export const MAX_TWIST_ACROSS = 16;
/** The most a `bend` turns, in half-turns: a whole circle, its ends met. */
export const MAX_BEND_ANGLE = 2;
/** The most a `twist` turns, in half-turns. */
export const MAX_TWIST_ANGLE = 64;
/** The least of a cross-section a bend may leave on its inside, as a share
 *  of its width before: at 0 the inside is a line, and the faces there have
 *  no area. */
const MIN_BEND_SQUEEZE = 1e-6;

export interface Deformation {
  kind: DeformKind;
  /** The axis the shape is deformed along. */
  axis: DeformAxis;
  /** `bend`: the axis the high end curls toward, and which way along it. */
  toward: DeformAxis;
  towardSign: 1 | -1;
  /** `bend` and `twist`: the whole angle, in radians, signed. `taper`: the
   *  factor the high end is scaled by. */
  amount: number;
  /** The span along `axis`: where the deformation starts, and where it has
   *  come to the whole of `amount`. `high` is above `low`. */
  low: number;
  high: number;
}

export interface DeformBounds {
  min: [number, number, number];
  max: [number, number, number];
}

/** The box round every vertex of `geometries`; nothing when they have none. */
export function deformBounds(
  geometries: readonly THREE.BufferGeometry[],
): DeformBounds | undefined {
  const min: DeformBounds["min"] = [Infinity, Infinity, Infinity];
  const max: DeformBounds["max"] = [-Infinity, -Infinity, -Infinity];
  let any = false;
  for (const geometry of geometries) {
    const position = geometry.getAttribute("position");
    if (!position) continue;
    for (let i = 0; i < position.count; i++) {
      any = true;
      for (let k = 0; k < 3; k++) {
        const value = position.getComponent(i, k);
        if (value < min[k as DeformAxis]) min[k as DeformAxis] = value;
        if (value > max[k as DeformAxis]) max[k as DeformAxis] = value;
      }
    }
  }
  return any ? { min, max } : undefined;
}

/** The planes that divide `low … high` in `segments` equal parts: where
 *  they cross the axis, lowest first. Each is a value a vertex can hold
 *  exactly (positions are 32-bit), so a vertex made on a plane compares as on
 *  it ever after. */
export function sliceCuts(
  low: number,
  high: number,
  segments: number,
): number[] {
  const cuts: number[] = [];
  let last = low;
  for (let i = 1; i < segments; i++) {
    const cut = Math.fround(low + ((high - low) * i) / segments);
    if (cut > last && cut < high) {
      cuts.push(cut);
      last = cut;
    }
  }
  return cuts;
}

/** The planes a deformation's shapes are cut by before they are moved, one
 *  set an axis, in the order they are cut.
 *
 *  Along the deformation's own axis, `segments` equal parts of the span.
 *  That is all a `bend` or a `taper` needs: each takes a flat face that lies
 *  along the axis to a surface that rolls flat again, which strips across
 *  the axis follow exactly.
 *
 *  A `twist` does not. It takes such a face to a surface like a propeller's
 *  blade, and a strip of it from side to side is four corners that are not in
 *  one plane: drawn as two triangles it is folded along its diagonal, by a
 *  share of the face's whole width. So a twist is cut across the axis too,
 *  along each of the other two, in parts as long as the ones along the axis:
 *  never more of them than those, nor than `MAX_TWIST_ACROSS` (the finer the
 *  parts along the axis, the less each strip is folded).
 *
 *  `snap` is how near a plane a vertex counts as on it (`sliceGeometry`): a
 *  millionth of the shapes' reach on that axis, and no less than what a
 *  32-bit position that far from the origin can tell apart. */
export function deformCuts(
  kind: DeformKind | "lattice",
  axis: DeformAxis,
  bounds: DeformBounds,
  segments: number,
): DeformCut[] {
  const cut = (on: DeformAxis, parts: number): DeformCut => {
    const low = bounds.min[on];
    const high = bounds.max[on];
    return {
      axis: on,
      cuts: sliceCuts(low, high, parts),
      snap: Math.max(
        (high - low) * 1e-6,
        Math.max(Math.abs(low), Math.abs(high)) * 2 ** -21,
      ),
    };
  };
  // A lattice moves points along every axis: it is cut as finely along each.
  if (kind === "lattice")
    return ([0, 1, 2] as DeformAxis[]).map((each) => cut(each, segments));
  const along = cut(axis, segments);
  if (kind !== "twist") return [along];
  const parts = along.cuts.length + 1;
  const part = (bounds.max[axis] - bounds.min[axis]) / parts;
  const across = [(axis + 1) % 3, (axis + 2) % 3] as DeformAxis[];
  return [
    along,
    ...across.map((other) =>
      cut(
        other,
        Math.min(
          parts,
          MAX_TWIST_ACROSS,
          Math.ceil((bounds.max[other] - bounds.min[other]) / part),
        ),
      ),
    ),
  ];
}

/** One set of planes across an axis: where they cross it, lowest first. */
export interface DeformCut {
  axis: DeformAxis;
  cuts: number[];
  snap: number;
}

/** The first of `cuts` above `value`, as an index: `cuts.length` if none. */
function firstCutAbove(cuts: readonly number[], value: number): number {
  let from = 0;
  let to = cuts.length;
  while (from < to) {
    const middle = (from + to) >> 1;
    if (at(cuts, middle) <= value) from = middle + 1;
    else to = middle;
  }
  return from;
}

/** The corners of a geometry's triangles, in order: through its index, or
 *  its vertices as they come. */
function cornersOf(geometry: THREE.BufferGeometry): {
  count: number;
  vertex: (corner: number) => number;
} {
  const { index } = geometry;
  const position = geometry.getAttribute("position");
  return index
    ? { count: index.count, vertex: (corner) => index.getX(corner) }
    : { count: position?.count ?? 0, vertex: (corner) => corner };
}

/** The most triangles `sliceGeometry` makes of `geometry`, without making
 *  any: one for each triangle, and two more for each plane that passes
 *  between its corners. */
export function slicedTriangleBound(
  geometry: THREE.BufferGeometry,
  axis: DeformAxis,
  cuts: readonly number[],
): number {
  const position = geometry.getAttribute("position");
  if (!position) return 0;
  const { count, vertex } = cornersOf(geometry);
  let triangles = 0;
  for (let corner = 0; corner + 2 < count; corner += 3) {
    const a = position.getComponent(vertex(corner), axis);
    const b = position.getComponent(vertex(corner + 1), axis);
    const c = position.getComponent(vertex(corner + 2), axis);
    const low = Math.min(a, b, c);
    const high = Math.max(a, b, c);
    let crossing = 0;
    for (
      let i = firstCutAbove(cuts, low);
      i < cuts.length && at(cuts, i) < high;
      i++
    )
      crossing++;
    triangles += 1 + 2 * crossing;
  }
  return triangles;
}

/** One corner of a triangle being cut: every attribute's values, one after
 *  another, the position first. */
type Corner = Float32Array;

/** Whether `a` comes before `b`, by position: the order an edge's two ends
 *  are taken in, so that the edge is cut alike from either side. */
function comesFirst(a: Corner, b: Corner): boolean {
  for (let k = 0; k < 3; k++) {
    const difference = at(a, k) - at(b, k);
    if (difference !== 0) return difference < 0;
  }
  return true;
}

/** `geometry` cut by the planes `cuts` across `axis`: the same surface, with
 *  no triangle reaching across a plane. Every attribute is carried to the new
 *  vertices (a normal as a unit vector), and the material groups are kept.
 *  The answer has no index, and is new even where nothing was cut.
 *
 *  A vertex within `snap` of a plane is on it: the plane makes no new vertex
 *  beside it, and a triangle may reach that far across. Without this, a
 *  plane through a round primitive's seam, whose two ends three.js writes a
 *  rounding apart, passes between vertices meant to be one, and cuts a
 *  sliver with no area off one side of the seam and not the other. */
export function sliceGeometry(
  geometry: THREE.BufferGeometry,
  axis: DeformAxis,
  cuts: readonly number[],
  snap = 0,
): THREE.BufferGeometry {
  const position = geometry.getAttribute("position");
  const sliced = new THREE.BufferGeometry();
  if (!position) return sliced;

  // The attributes as one record a corner: the position first, as
  // `comesFirst` and the cut read it.
  const names = [
    "position",
    ...Object.keys(geometry.attributes).filter((name) => name !== "position"),
  ];
  const sources = names.map((name) => geometry.getAttribute(name));
  const offsets: number[] = [];
  let stride = 0;
  for (const source of sources) {
    offsets.push(stride);
    stride += source.itemSize;
  }
  const normalAt = names.indexOf("normal");
  const normalOffset = normalAt < 0 ? -1 : at(offsets, normalAt);

  const { count, vertex } = cornersOf(geometry);
  const read = (corner: number): Corner => {
    const record = new Float32Array(stride);
    const i = vertex(corner);
    sources.forEach((source, s) => {
      for (let k = 0; k < source.itemSize; k++)
        record[at(offsets, s) + k] = source.getComponent(i, k);
    });
    return record;
  };

  const out = new Float32Array(
    slicedTriangleBound(geometry, axis, cuts) * 3 * stride,
  );
  let written = 0;
  const emit = (polygon: readonly Corner[]): void => {
    for (let i = 1; i + 1 < polygon.length; i++)
      for (const corner of [
        at(polygon, 0),
        at(polygon, i),
        at(polygon, i + 1),
      ]) {
        out.set(corner, written);
        written += stride;
      }
  };

  /** Where the edge from `a` to `b` crosses the plane at `cut`. */
  const crossing = (a: Corner, b: Corner, cut: number): Corner => {
    const [from, to] = comesFirst(a, b) ? [a, b] : [b, a];
    const share = (cut - at(from, axis)) / (at(to, axis) - at(from, axis));
    const made = new Float32Array(stride);
    for (let k = 0; k < stride; k++)
      made[k] = at(from, k) + (at(to, k) - at(from, k)) * share;
    made[axis] = cut;
    if (normalOffset >= 0) {
      const length = Math.hypot(
        at(made, normalOffset),
        at(made, normalOffset + 1),
        at(made, normalOffset + 2),
      );
      if (length > 0)
        for (let k = 0; k < 3; k++)
          made[normalOffset + k] = at(made, normalOffset + k) / length;
    }
    return made;
  };

  const sliceTriangle = (corner: number): void => {
    let polygon: Corner[] = [read(corner), read(corner + 1), read(corner + 2)];
    const heights = polygon.map((each) => at(each, axis));
    const top = Math.max(...heights);
    for (
      let i = firstCutAbove(cuts, Math.min(...heights));
      i < cuts.length && at(cuts, i) < top;
      i++
    ) {
      const cut = at(cuts, i);
      /** Which side of the plane a corner is on: 0 for on it. */
      const sideOf = (corner: Corner): number => {
        const side = at(corner, axis) - cut;
        return Math.abs(side) <= snap ? 0 : side;
      };
      const sides = polygon.map(sideOf);
      // Nothing under the plane: it cuts nothing off. Nothing over it:
      // nor do the planes above.
      if (!sides.some((side) => side < 0)) continue;
      if (!sides.some((side) => side > 0)) break;
      const below: Corner[] = [];
      const above: Corner[] = [];
      polygon.forEach((current, c) => {
        const next = at(polygon, (c + 1) % polygon.length);
        const side = at(sides, c);
        if (side <= 0) below.push(current);
        if (side >= 0) above.push(current);
        if (side * at(sides, (c + 1) % polygon.length) < 0) {
          const made = crossing(current, next, cut);
          below.push(made);
          above.push(made);
        }
      });
      emit(below);
      polygon = above;
    }
    emit(polygon);
  };

  const ranges =
    geometry.groups.length > 0
      ? geometry.groups
      : [{ start: 0, count, materialIndex: undefined }];
  for (const range of ranges) {
    const start = written / stride;
    const end = Math.min(count, range.start + range.count);
    for (let corner = range.start; corner + 2 < end; corner += 3)
      sliceTriangle(corner);
    if (range.materialIndex !== undefined)
      sliced.addGroup(start, written / stride - start, range.materialIndex);
  }

  const vertices = written / stride;
  sources.forEach((source, s) => {
    const values = new Float32Array(vertices * source.itemSize);
    for (let i = 0; i < vertices; i++)
      for (let k = 0; k < source.itemSize; k++)
        values[i * source.itemSize + k] = at(
          out,
          i * stride + at(offsets, s) + k,
        );
    sliced.setAttribute(
      at(names, s),
      new THREE.Float32BufferAttribute(values, source.itemSize),
    );
  });
  return sliced;
}

/** `sin(x) / x`, which is 1 at 0. */
function sinc(x: number): number {
  return Math.abs(x) < 1e-4 ? 1 - (x * x) / 6 : Math.sin(x) / x;
}

/** Where a `bend` cannot be drawn: it curls tighter than the shape is wide,
 *  so the shape's inside edge would reach the middle of the arc, or pass it
 *  and come out turned inside out. `radius` is the arc's, and `reach` how
 *  far the shape extends toward the arc's middle. */
export function bendProblem(
  deformation: Deformation,
  bounds: DeformBounds,
): { radius: number; reach: number } | undefined {
  const { amount, low, high, toward, towardSign } = deformation;
  if (amount === 0) return undefined;
  const curvature = amount / (high - low);
  const ends = [bounds.min[toward], bounds.max[toward]].map(
    (value) => value * towardSign,
  );
  // How far the shape reaches on the side the bend curls to.
  const reach = Math.max(...ends.map((value) => value * Math.sign(curvature)));
  return 1 - Math.abs(curvature) * reach > MIN_BEND_SQUEEZE
    ? undefined
    : { radius: 1 / Math.abs(curvature), reach };
}

/** A rule that moves a point: `point` and `normal` (length-3 arrays, read
 *  and written) in place. */
export type DeformMove = (
  point: Float32Array | number[],
  normal?: Float32Array | number[],
) => void;

/** The rule a deformation moves a point by. */
export function deformer(deformation: Deformation): DeformMove {
  const { kind, axis, amount, low, high } = deformation;
  const length = high - low;
  // With the axis, a right-handed set: a turn about the axis takes `u`
  // toward `v`.
  const u = ((axis + 1) % 3) as DeformAxis;
  const v = ((axis + 2) % 3) as DeformAxis;

  if (kind === "twist") {
    // As `rotate` turns: a positive angle is clockwise seen from the axis's
    // far end, which is a negative turn by the right-hand rule.
    const rate = -amount / length;
    return (point, normal) => {
      const angle = rate * (at(point, axis) - low);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const pu = at(point, u);
      const pv = at(point, v);
      point[u] = pu * cos - pv * sin;
      point[v] = pu * sin + pv * cos;
      if (!normal) return;
      const nu = at(normal, u);
      const nv = at(normal, v);
      normal[axis] = at(normal, axis) - rate * (pu * nv - pv * nu);
      normal[u] = nu * cos - nv * sin;
      normal[v] = nu * sin + nv * cos;
    };
  }

  if (kind === "taper") {
    const rate = (amount - 1) / length;
    return (point, normal) => {
      const scale = 1 + rate * (at(point, axis) - low);
      const pu = at(point, u);
      const pv = at(point, v);
      point[u] = pu * scale;
      point[v] = pv * scale;
      if (!normal) return;
      const nu = at(normal, u);
      const nv = at(normal, v);
      normal[axis] = at(normal, axis) - (rate * (pu * nu + pv * nv)) / scale;
      normal[u] = nu / scale;
      normal[v] = nv / scale;
    };
  }

  const { toward, towardSign } = deformation;
  const curvature = amount / length;
  return (point, normal) => {
    const along = at(point, axis) - low;
    const across = at(point, toward) * towardSign;
    const angle = curvature * along;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // `(1 - cos) / curvature` and `sin / curvature`, written so that a
    // slight bend loses nothing and no bend at all is no change.
    point[toward] =
      towardSign *
      (across * cos + along * Math.sin(angle / 2) * sinc(angle / 2));
    point[axis] = low + along * sinc(angle) - across * sin;
    if (!normal) return;
    // What is left of the cross-section's width along the arc here.
    const squeeze = 1 - curvature * across;
    const nt = at(normal, toward) * towardSign;
    const na = at(normal, axis) / squeeze;
    normal[toward] = towardSign * (cos * nt + sin * na);
    normal[axis] = cos * na - sin * nt;
  };
}

/** Move every vertex of `geometry` by `deformation` (or by a rule of
 *  another kind, such as a lattice's), and carry its normal with it. In
 *  place. Whether every vertex came out somewhere finite. */
export function deformGeometry(
  geometry: THREE.BufferGeometry,
  deformation: Deformation | DeformMove,
): boolean {
  const position = geometry.getAttribute("position");
  if (!position) return true;
  const normals = geometry.getAttribute("normal");
  const move =
    typeof deformation === "function" ? deformation : deformer(deformation);
  const point = [0, 0, 0];
  const normal = [0, 0, 0];
  let finite = true;
  for (let i = 0; i < position.count; i++) {
    for (let k = 0; k < 3; k++) {
      point[k] = position.getComponent(i, k);
      if (normals) normal[k] = normals.getComponent(i, k);
    }
    move(point, normals ? normal : undefined);
    const [x = 0, y = 0, z = 0] = point;
    position.setXYZ(i, x, y, z);
    // As it is kept: a position is 32 bits, and overflows long before the
    // arithmetic here does.
    if (!Number.isFinite(Math.fround(x) + Math.fround(y) + Math.fround(z)))
      finite = false;
    if (normals) {
      const [nx = 0, ny = 0, nz = 0] = normal;
      const length = Math.hypot(nx, ny, nz);
      if (length > 0 && Number.isFinite(length))
        normals.setXYZ(i, nx / length, ny / length, nz / length);
    }
  }
  position.needsUpdate = true;
  if (normals) normals.needsUpdate = true;
  geometry.boundingBox = null;
  geometry.boundingSphere = null;
  return finite;
}
