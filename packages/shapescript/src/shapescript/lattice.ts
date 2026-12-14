// `lattice { … }`: the shapes a block builds, deformed by moving the control
// points of a box round them (free-form deformation).
//
// The box is the shapes' own bounds, divided in `divisions` parts an axis,
// with a control point at every corner of every part. A point of a shape is
// where it was plus the control points' offsets, each weighed by the product
// of three Bernstein polynomials of the point's place in the box, one an
// axis (a Bézier volume). So:
//
// - with no control point moved, nothing moves; with all moved alike,
//   everything moves by that much (the weights sum to 1);
// - a control point pulls the shape toward where it went, most near itself
//   and smoothly less farther off, and nothing on the box's opposite face;
// - a point of the shape stays within the box the moved control points span.
//
// The rule is one `deformGeometry` applies (`deform.ts`), as a bend's is: it
// moves a point and carries the normal by the inverse transpose of the
// rule's derivative there. Where that derivative turns space inside out (a
// control point moved past its neighbours), the surface is folded through
// itself: `folds` counts the vertices it happened at.
//
// Nothing here knows the script: lengths are the caller's units and control
// points are numbered from 0.

import { at, triangleOf } from "./at";
import type { DeformBounds, DeformMove } from "./deform";

/** The most parts a lattice's box is divided in along an axis: 9 control
 *  points, and polynomials of degree 8. */
export const MAX_LATTICE_DIVISIONS = 8;
/** The most weights a `lattice` works out: one a vertex for each control
 *  point that moved. */
export const MAX_LATTICE_WORK = 100_000_000;
/** The least of a volume a lattice may leave, as a share of what it was:
 *  at 0 and under, the surface is folded through itself. */
const MIN_LATTICE_VOLUME = 1e-6;

type Triple = [number, number, number];

export interface LatticeMove {
  /** The control point, from 0 along each axis. */
  index: Triple;
  /** How far it moves. */
  offset: Triple;
}

export interface Lattice {
  /** The box the control points stand on, with some size along every axis. */
  bounds: DeformBounds;
  /** The parts the box is divided in along each axis. */
  divisions: Triple;
  /** The control points that moved. */
  moves: readonly LatticeMove[];
}

/** The Bernstein polynomials of `degree` at `t`, into `out[0 … degree]`. */
function bernstein(degree: number, t: number, out: Float64Array): void {
  out[0] = 1;
  for (let j = 1; j <= degree; j++) {
    let saved = 0;
    for (let i = 0; i < j; i++) {
      const value = at(out, i);
      out[i] = saved + (1 - t) * value;
      saved = t * value;
    }
    out[j] = saved;
  }
}

/** The rule a lattice moves a point by (`move`, as `deformer`'s answer), and
 *  how many of the points it has moved since were folded through. */
export function latticeDeformer(lattice: Lattice): {
  move: DeformMove;
  folds: () => number;
} {
  const { bounds, divisions, moves } = lattice;
  // An axis's polynomials at a point, and their derivatives along the axis.
  const value = divisions.map((n) => new Float64Array(n + 1));
  const slope = divisions.map((n) => new Float64Array(n + 1));
  const [valueX, valueY, valueZ] = triangleOf(value);
  const [slopeX, slopeY, slopeZ] = triangleOf(slope);
  const lower = new Float64Array(MAX_LATTICE_DIVISIONS + 1);
  let folded = 0;

  const move: DeformMove = (point, normal) => {
    for (let axis = 0; axis < 3; axis++) {
      const n = at(divisions, axis);
      const low = at(bounds.min, axis);
      const size = at(bounds.max, axis) - low;
      const t = Math.min(1, Math.max(0, (at(point, axis) - low) / size));
      const values = at(value, axis);
      const slopes = at(slope, axis);
      bernstein(n, t, values);
      bernstein(n - 1, t, lower);
      for (let i = 0; i <= n; i++)
        slopes[i] =
          (n * ((i > 0 ? at(lower, i - 1) : 0) - (i < n ? at(lower, i) : 0))) /
          size;
    }
    // The derivative of where the point goes, a row an output: 1 0 0, 0 1 0,
    // 0 0 1 where nothing moves.
    const j = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const moved = [0, 0, 0];
    for (const { index, offset } of moves) {
      const [a, b, c] = index;
      const [x, y, z] = [at(valueX, a), at(valueY, b), at(valueZ, c)];
      const weight = x * y * z;
      const gradient = [
        at(slopeX, a) * y * z,
        x * at(slopeY, b) * z,
        x * y * at(slopeZ, c),
      ];
      for (let row = 0; row < 3; row++) {
        moved[row] = at(moved, row) + weight * at(offset, row);
        for (let column = 0; column < 3; column++)
          j[row * 3 + column] =
            at(j, row * 3 + column) + at(offset, row) * at(gradient, column);
      }
    }
    for (let k = 0; k < 3; k++) point[k] = at(point, k) + at(moved, k);

    // The inverse transpose, times the determinant: each row the cross
    // product of the other two.
    const [j0, j1, j2] = triangleOf(j);
    const [j3, j4, j5] = triangleOf(j.slice(3));
    const [j6, j7, j8] = triangleOf(j.slice(6));
    const cofactor = [
      j4 * j8 - j5 * j7,
      j5 * j6 - j3 * j8,
      j3 * j7 - j4 * j6,
      j2 * j7 - j1 * j8,
      j0 * j8 - j2 * j6,
      j1 * j6 - j0 * j7,
      j1 * j5 - j2 * j4,
      j2 * j3 - j0 * j5,
      j0 * j4 - j1 * j3,
    ];
    const volume =
      j0 * at(cofactor, 0) + j1 * at(cofactor, 1) + j2 * at(cofactor, 2);
    if (!(volume > MIN_LATTICE_VOLUME)) {
      folded++;
      return;
    }
    if (!normal) return;
    const [nx, ny, nz] = [at(normal, 0), at(normal, 1), at(normal, 2)];
    for (let row = 0; row < 3; row++)
      normal[row] =
        at(cofactor, row * 3) * nx +
        at(cofactor, row * 3 + 1) * ny +
        at(cofactor, row * 3 + 2) * nz;
  };
  return { move, folds: () => folded };
}
