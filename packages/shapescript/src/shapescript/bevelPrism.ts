// `bevel { radius r … extrude { … } }`: a straight extrusion of a convex
// outline whose two rims are rounded, inside the extrusion it was given.
//
// The rims are the edges where the two flat ends meet the side walls: both
// ends, all the way round, or with `rim +z` or `rim -z` the one end, the
// other keeping its sharp rim. The side edges (the outline's own corners, running
// the length of the extrusion) are not rounded: they are the outline's, and an
// outline with round corners (`roundrect`, curve points) has them round.
//
// Seen from the side of any wall the rounding is a quarter circle: at the
// angle `a` from the wall (0) to the flat end (a quarter turn), the solid's
// section is the outline inset by `radius * (1 - cos a)`, at a height of
// `radius * sin a` above where the wall ends. An inset of a convex polygon
// moves each side inward and keeps each corner on its bisector, so each strip
// of the rounding is exactly a quarter of a cylinder along its side of the
// outline, and the strips of two sides meet in a mitre along the corner.

import * as THREE from "three";

type Point = readonly [number, number];

/** The sine of a turn below which three points of an outline are in a line,
 *  and the one in the middle is dropped. (Outlines read back from a mesh are
 *  Float32.) */
const STRAIGHT = 1e-5;

/** How near its limit a radius may be and still be read as on it. */
const RADIUS_SLACK = 1e-9;

/** The turn of an outline's corner, in radians, up to which the rounding is
 *  shaded smooth across it: the corners of a curve drawn in 12 steps a turn
 *  or more. A sharper corner keeps its crease. */
export const SMOOTH_CORNER = Math.PI / 6 + 1e-6;

/** Why an outline cannot be rounded: it encloses nothing, it turns inward
 *  somewhere, or it crosses itself. */
export type OutlineProblem = "degenerate" | "concave" | "crossing";

/** An outline ready to be inset: counter-clockwise, no point twice and none
 *  in the middle of a straight side, every corner turning left. */
export interface ConvexOutline {
  points: Point[];
  /** Per side `i` (from point `i` to the next): its length. */
  lengths: number[];
  /** Per side `i`: the unit normal pointing out of the outline. */
  normals: Point[];
  /** Per point `i`: the angle the outline turns by there, in radians. */
  turns: number[];
  /** Per point `i`: the tangent of half that angle. */
  halfTurnTangents: number[];
}

const pointAt = (points: readonly Point[], i: number): Point => {
  const count = points.length;
  return points[((i % count) + count) % count] ?? [0, 0];
};

/** The sine and cosine of the turn from `a`→`b` to `b`→`c`. */
function turnAt(a: Point, b: Point, c: Point): [number, number] {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const vx = c[0] - b[0];
  const vy = c[1] - b[1];
  const scale = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  return [(ux * vy - uy * vx) / scale, (ux * vx + uy * vy) / scale];
}

/** `points` with none twice running (the closing point included) and none in
 *  the middle of a straight side, counter-clockwise. Nothing when that leaves
 *  no area. */
function tidyRing(points: readonly Point[]): Point[] | undefined {
  let extent = 0;
  for (const [x, y] of points)
    extent = Math.max(extent, Math.abs(x), Math.abs(y));
  const same = (a: Point, b: Point) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) <= extent * 1e-9;

  let ring: Point[] = [];
  for (const point of points) {
    const last = ring[ring.length - 1];
    if (!last || !same(last, point)) ring.push(point);
  }
  while (ring.length > 1 && same(pointAt(ring, 0), pointAt(ring, -1)))
    ring.pop();
  if (ring.length < 3) return undefined;

  let area = 0;
  ring.forEach(([x, y], i) => {
    const [nextX, nextY] = pointAt(ring, i + 1);
    area += x * nextY - nextX * y;
  });
  if (!(Math.abs(area) > extent * extent * 1e-12)) return undefined;
  if (area < 0) ring.reverse();

  // Each point is judged against the points still standing, until none goes.
  for (let dropped = true; dropped;) {
    dropped = false;
    for (let i = 0; i < ring.length && ring.length > 3; i++) {
      const [sine, cosine] = turnAt(
        pointAt(ring, i - 1),
        pointAt(ring, i),
        pointAt(ring, i + 1),
      );
      if (Math.abs(sine) <= STRAIGHT && cosine > 0) {
        ring = ring.filter((_, index) => index !== i);
        dropped = true;
        i--;
      }
    }
  }
  return ring.length < 3 ? undefined : ring;
}

/** `points` (a closed outline, its closing point given or not, wound either
 *  way) as a convex outline, or why it is not one. */
export function convexOutline(
  points: readonly Point[],
): ConvexOutline | OutlineProblem {
  if (!points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)))
    return "degenerate";
  const ring = tidyRing(points);
  if (!ring) return "degenerate";

  const lengths: number[] = [];
  const normals: Point[] = [];
  const turns: number[] = [];
  const halfTurnTangents: number[] = [];
  let turned = 0;
  for (let i = 0; i < ring.length; i++) {
    const here = pointAt(ring, i);
    const next = pointAt(ring, i + 1);
    const length = Math.hypot(next[0] - here[0], next[1] - here[1]);
    lengths.push(length);
    normals.push([(next[1] - here[1]) / length, -(next[0] - here[0]) / length]);
    const [sine, cosine] = turnAt(pointAt(ring, i - 1), here, next);
    // A turn to the right is a dent, and one straight back a spike.
    if (!(sine > STRAIGHT)) return "concave";
    const angle = Math.atan2(sine, cosine);
    turns.push(angle);
    halfTurnTangents.push(Math.tan(angle / 2));
    turned += angle;
  }
  // Every corner turns left and yet it goes round more than once: a star
  // drawn through its own middle.
  if (Math.abs(turned - 2 * Math.PI) > 1e-3) return "crossing";
  return { points: ring, lengths, normals, turns, halfTurnTangents };
}

/** The inset at which the first side of `outline` has no length left. The
 *  rounding's radius has to be less: at it, an end has lost a side. */
export function outlineCollapse(outline: ConvexOutline): number {
  const { lengths, halfTurnTangents } = outline;
  let least = Infinity;
  lengths.forEach((length, i) => {
    const closing =
      (halfTurnTangents[i] ?? 0) +
      (halfTurnTangents[(i + 1) % lengths.length] ?? 0);
    least = Math.min(least, length / closing);
  });
  return least;
}

/** Whether `radius` leaves each end of the extrusion its outline, every side
 *  still there: less than `outlineCollapse`. */
export function rimRadiusFitsOutline(
  radius: number,
  outline: ConvexOutline,
): boolean {
  return radius < outlineCollapse(outline) * (1 - RADIUS_SLACK);
}

/** Which rims are rounded: both, or the one at the extrusion's +Z or -Z
 *  end. */
export type RoundedRims = "both" | "+z" | "-z";

/** The largest radius an extrusion `depth` long takes: half of it when both
 *  rims are rounded, where their rounding meets, and all of it when one is,
 *  where the rounding reaches the other end. Either way no straight wall is
 *  left. */
export function maxRimRadiusForDepth(
  depth: number,
  rims: RoundedRims = "both",
): number {
  return rims === "both" ? Math.abs(depth) / 2 : Math.abs(depth);
}

/** Whether `radius` fits an extrusion `depth` long. */
export function rimRadiusFitsDepth(
  radius: number,
  depth: number,
  rims: RoundedRims = "both",
): boolean {
  return radius <= maxRimRadiusForDepth(depth, rims) * (1 + RADIUS_SLACK);
}

/** The most vertices `roundedPrismGeometry` makes for an outline of `sides`
 *  sides (every corner sharp, and so written twice). */
export function roundedPrismVertexBound(
  sides: number,
  segments: number,
): number {
  return 4 * sides * (segments + 1);
}

/** `outline` extruded along Z, `depth` long and centred on Z = 0, with the
 *  rim of both ends (or of the one end `rims` names) rounded to `radius`, a
 *  quarter turn drawn in `segments` steps (1 is a chamfer). Indexed, with normals and (empty) UVs. Its bounding
 *  box is the extrusion's: the rounding takes material away and adds none.
 *
 *  The caller has checked the arguments (`rimRadiusFitsOutline`,
 *  `rimRadiusFitsDepth`, `segments` a whole number from 1). A radius of half
 *  the depth leaves no straight wall: the two rims' rounding then begins on
 *  one ring of vertices. With one rim rounded that is a radius of the whole
 *  depth, and the rounding begins on the other end's ring.
 *
 *  An end whose rim is not rounded meets the walls in a crease, as a cube's
 *  faces do: the end has a vertex of its own at each of the outline's points,
 *  at the place of the wall's.
 *
 *  The surface is closed. Vertices at one place are one vertex, except along
 *  an outline's sharp corner (one turning more than `SMOOTH_CORNER`), where
 *  each of the two sides has its own vertex at that place, for its own
 *  normal, as a cube's edge has. The two are one position written twice, so
 *  welded by position, exactly, every edge has its two triangles. There are
 *  `4 * sides * (segments + 1) - 4` triangles with both rims rounded and
 *  `2 * sides * (segments + 2) - 4` with one (two a side less with no
 *  wall). */
export function roundedPrismGeometry(
  outline: ConvexOutline,
  depth: number,
  radius: number,
  segments: number,
  rims: RoundedRims = "both",
): THREE.BufferGeometry {
  const { points, normals: sideNormals, turns, halfTurnTangents } = outline;
  const count = points.length;
  const half = Math.abs(depth) / 2;
  const isRounded = (end: 1 | -1): boolean =>
    rims === "both" || (rims === "+z") === (end === 1);
  // Whether any of the depth is straight wall, and where the wall ends
  // toward each end: at the end itself where its rim is sharp, and where the
  // rounding begins where it is not. With no wall the two are one height.
  const straight =
    2 * half - (rims === "both" ? 2 : 1) * radius > 2 * half * RADIUS_SLACK;
  const wallEnd = (end: 1 | -1): number => {
    if (!isRounded(end)) return end * half;
    if (straight) return end * (half - radius);
    return rims === "both" ? 0 : -end * half;
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const ids = new Map<string, number>();

  /** The vertex of outline point `corner` at step `step` of the rounding
   *  (0 on the wall, `segments` on the flat end) of the end at `end` (1 for
   *  +Z, -1 for -Z), as side `side` shades it. An end with a sharp rim has
   *  the two: 0, where the wall ends, and `segments`, the flat end's own. */
  const vertex = (
    end: 1 | -1,
    step: number,
    corner: number,
    side: number,
  ): number => {
    const flat = step === segments;
    const angle = (step / segments) * (Math.PI / 2);
    const cosine = flat ? 0 : Math.cos(angle);
    const sine = flat ? 1 : Math.sin(angle);
    // The flat end has one normal, and so one vertex a point.
    const shared = flat || (turns[corner] ?? 0) <= SMOOTH_CORNER;
    // With no wall, the wall's two ends are one ring.
    const ring = !straight && step === 0 ? 0 : end;
    const key = `${ring}:${step}:${corner}:${shared ? "" : side}`;
    const known = ids.get(key);
    if (known !== undefined) return known;

    const before = pointAt(sideNormals, corner - 1);
    const after = pointAt(sideNormals, corner);
    const bisector: Point = [before[0] + after[0], before[1] + after[1]];
    // The corner stays on its bisector as the outline is inset:
    // 1 / (1 + cos turn) is (1 + tan²(turn / 2)) / 2.
    const inset = isRounded(end) ? radius * (1 - cosine) : 0;
    const reach = (inset * (1 + (halfTurnTangents[corner] ?? 0) ** 2)) / 2;
    const [x, y] = pointAt(points, corner);
    let outward = pointAt(sideNormals, side);
    if (shared) {
      const length = Math.hypot(bisector[0], bisector[1]);
      outward = [bisector[0] / length, bisector[1] / length];
    }
    const id = positions.length / 3;
    ids.set(key, id);
    positions.push(
      x - reach * bisector[0],
      y - reach * bisector[1],
      flat ? end * half : wallEnd(end) + end * radius * sine,
    );
    // (`+ 0` so that no component is -0.)
    normals.push(outward[0] * cosine + 0, outward[1] * cosine + 0, end * sine);
    return id;
  };

  const indices: number[] = [];
  for (let side = 0; side < count; side++) {
    const next = (side + 1) % count;
    // The wall, where there is one.
    if (straight) {
      const a = vertex(-1, 0, side, side);
      const b = vertex(-1, 0, next, side);
      const c = vertex(1, 0, next, side);
      const d = vertex(1, 0, side, side);
      indices.push(a, b, c, a, c, d);
    }
    // The rounding of each rounded rim along this side.
    for (let step = 0; step < segments; step++) {
      if (isRounded(1)) {
        const a = vertex(1, step, side, side);
        const b = vertex(1, step, next, side);
        const c = vertex(1, step + 1, next, side);
        const d = vertex(1, step + 1, side, side);
        indices.push(a, b, c, a, c, d);
      }
      if (isRounded(-1)) {
        const e = vertex(-1, step, side, side);
        const f = vertex(-1, step, next, side);
        const g = vertex(-1, step + 1, next, side);
        const h = vertex(-1, step + 1, side, side);
        indices.push(e, g, f, e, h, g);
      }
    }
  }
  // The flat ends, each a fan (the outline is convex).
  for (let corner = 1; corner + 1 < count; corner++) {
    indices.push(
      vertex(1, segments, 0, 0),
      vertex(1, segments, corner, 0),
      vertex(1, segments, corner + 1, 0),
      vertex(-1, segments, 0, 0),
      vertex(-1, segments, corner + 1, 0),
      vertex(-1, segments, corner, 0),
    );
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  // CSG reads UVs even from an untextured shape.
  geometry.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      new Float32Array((positions.length / 3) * 2),
      2,
    ),
  );
  geometry.setIndex(indices);
  return geometry;
}
