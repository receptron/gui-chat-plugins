// `tube { point x y z radius r … }`: a round tube through points in space,
// with a radius of its own at each: a branch, a cable, a horn.
//
// The tube is a chain of straight pieces, one between each two stations (the
// points as written, or the samples of a curve through them: `smoothTube`).
// Three things make it a solid that looks right:
//
// - **A mitre at every bend.** The ring at a station where the tube turns
//   lies in the plane that halves the turn, and is the oval both pieces cut
//   that plane in: `radius` wide across the bend and `radius / cos(turn / 2)`
//   along it. The pieces on either side are then as thick as their stations
//   say right up to the joint, and neither pokes through the other.
// - **A transported frame.** Each ring starts from the same place on its
//   piece as the ring before it: the first piece's frame is carried along the
//   tube, turned at each bend by that bend only (the least rotation that takes
//   one piece's direction to the next). No up vector is consulted along the
//   way, so the rings do not twist where the tube passes the vertical, and
//   nothing flips.
// - **Ends.** A flat cap at each end, square to its piece; or, where the end's
//   radius is 0, a point.
//
// What it cannot draw is refused before anything is built (`tubeProblem`): two
// stations at one place, a turn so sharp the tube doubles back, and a bend
// too tight for the tube's thickness, where the mitres at the two ends of a
// piece would meet.
//
// Nothing here knows the script: lengths are the caller's units and stations
// are counted from 0.

import * as THREE from "three";
import { at } from "./at";

export type TubeVector = [number, number, number];

/** A place the tube passes through, and its radius there. */
export interface TubePoint {
  position: TubeVector;
  radius: number;
}

/** A station of the tube that is drawn: a written point, or a sample of the
 *  curve after one. */
export interface TubeStation extends TubePoint {
  /** The written point this station is (`exact`), or comes after. */
  source: number;
  exact: boolean;
}

/** The fewest and the most sides a tube's ring is drawn with. */
export const MIN_TUBE_SIDES = 3;
export const MAX_TUBE_SIDES = 64;
/** The most points a tube is written with. */
export const MAX_TUBE_POINTS = 1024;
/** The most pieces a `smooth` tube draws between two written points. */
export const MAX_TUBE_STEPS = 32;
/** The sharpest turn a tube takes at one station, in half-turns (135°). Past
 *  it the tube is doubling back, and the mitre's oval is more than 2.6 times
 *  as long as the tube is wide. */
export const MAX_TUBE_TURN = 0.75;
/** A joint that turns by more than this (30°), in direction or in taper,
 *  keeps a crease; a gentler one is shaded smooth. As a bevelled outline's
 *  corner is. */
export const TUBE_CREASE = Math.PI / 6;

/** Why a tube cannot be drawn. Stations are counted from 0. */
export type TubeProblem =
  /** Station `at` is where the one before it is. */
  | { kind: "coincident"; at: number }
  /** The tube turns by `turn` half-turns at station `at`, over
   *  `MAX_TUBE_TURN`. */
  | { kind: "reversal"; at: number; turn: number }
  /** The piece from station `from` to the next is `length` long, and the
   *  mitres at its two ends need `needed` of it at the radius `radius`. */
  | {
      kind: "tight";
      from: number;
      radius: number;
      needed: number;
      length: number;
    };

const vector = (point: TubePoint): THREE.Vector3 =>
  new THREE.Vector3(...point.position);

/** How close two stations may be before they are one place: positions are
 *  stored as 32-bit floats, which is what tells them apart in the mesh. */
function sameplace(a: THREE.Vector3, b: THREE.Vector3): boolean {
  const reach = Math.max(1, ...a.toArray().map(Math.abs));
  return a.distanceTo(b) <= reach * 1e-6;
}

/** The index of the first point that is where the one before it is. */
export function coincidentPoint(
  points: readonly TubePoint[],
): number | undefined {
  for (let i = 1; i < points.length; i++)
    if (sameplace(vector(at(points, i - 1)), vector(at(points, i)))) return i;
  return undefined;
}

/** The angle the tube turns by at each station, in radians: 0 at both ends. */
function turnsOf(directions: readonly THREE.Vector3[]): number[] {
  const turns = [0];
  for (let k = 1; k < directions.length; k++) {
    const before = at(directions, k - 1);
    const after = at(directions, k);
    turns.push(
      Math.atan2(before.clone().cross(after).length(), before.dot(after)),
    );
  }
  turns.push(0);
  return turns;
}

function piecesOf(stations: readonly TubePoint[]): {
  directions: THREE.Vector3[];
  lengths: number[];
} {
  const directions: THREE.Vector3[] = [];
  const lengths: number[] = [];
  for (let k = 0; k + 1 < stations.length; k++) {
    const piece = vector(at(stations, k + 1)).sub(vector(at(stations, k)));
    const length = piece.length();
    lengths.push(length);
    directions.push(piece.divideScalar(length));
  }
  return { directions, lengths };
}

/** What stops these stations from being a tube, if anything: the first of
 *  two at one place, else the first turn over `MAX_TUBE_TURN`, else the first
 *  piece too short for its mitres.
 *
 *  The last is what keeps the surface from passing through itself at a bend.
 *  A mitre at a turn of `a` reaches `radius x tan(a / 2)` along the tube on
 *  either side of its station. On a piece between two stations, the thicker
 *  end's radius times the two ends' tangents has to be less than the piece's
 *  length: then the piece lies wholly between its two mitre planes, and so
 *  on its own side of each from its neighbour. For a curve sampled finely
 *  this is the plain rule that the tube's radius is less than the bend's.
 *
 *  A tube that comes back and passes through an earlier part of itself is
 *  not looked for. */
export function tubeProblem(
  stations: readonly TubePoint[],
): TubeProblem | undefined {
  const coincident = coincidentPoint(stations);
  if (coincident !== undefined) return { kind: "coincident", at: coincident };
  const { directions, lengths } = piecesOf(stations);
  const turns = turnsOf(directions);
  for (let i = 1; i + 1 < stations.length; i++) {
    const turn = at(turns, i) / Math.PI;
    if (turn > MAX_TUBE_TURN + 1e-9) return { kind: "reversal", at: i, turn };
  }
  for (let k = 0; k < lengths.length; k++) {
    const radius = Math.max(at(stations, k).radius, at(stations, k + 1).radius);
    const needed =
      radius * (Math.tan(at(turns, k) / 2) + Math.tan(at(turns, k + 1) / 2));
    const length = at(lengths, k);
    if (needed > length * (1 - 1e-6))
      return { kind: "tight", from: k, radius, needed, length };
  }
  return undefined;
}

/** How many stations a tube of `points` written points is drawn with, at
 *  `steps` pieces between each two. */
export const tubeStationCount = (points: number, steps: number): number =>
  (points - 1) * steps + 1;

/** The most vertices `tubeGeometry` makes of `stations` stations: two rings
 *  at each (a crease), and a cap of a ring and a centre at each end. */
export const tubeVertexBound = (stations: number, sides: number): number =>
  2 * stations * sides + 2 * (sides + 1);

/** The slope of the radius at each point, by the curve's own parameter, such
 *  that the radius between two points stays between theirs (Fritsch and
 *  Carlson's monotone cubic): a smooth swell or taper that never dips below
 *  the thinner end, so never through zero. */
function radiusSlopes(
  radii: readonly number[],
  knots: readonly number[],
): number[] {
  const count = radii.length;
  const spans = Array.from(
    { length: count - 1 },
    (_, i) => at(knots, i + 1) - at(knots, i),
  );
  const rises = spans.map(
    (span, i) => (at(radii, i + 1) - at(radii, i)) / span,
  );
  return radii.map((_, i) => {
    if (i === 0) return at(rises, 0);
    if (i === count - 1) return at(rises, count - 2);
    const before = at(rises, i - 1);
    const after = at(rises, i);
    if (before * after <= 0) return 0;
    const first = 2 * at(spans, i) + at(spans, i - 1);
    const second = at(spans, i) + 2 * at(spans, i - 1);
    return (first + second) / (first / before + second / after);
  });
}

/** The stations of a smooth tube through `points`: `steps` pieces between
 *  each two, on a curve that passes through every point (a centripetal
 *  Catmull-Rom spline, which does not loop or overshoot between points
 *  unevenly spaced), with the radius eased from each point's to the next's.
 *  No two points may be at one place (`coincidentPoint`). */
export function smoothTube(
  points: readonly TubePoint[],
  steps: number,
): TubeStation[] {
  const count = points.length;
  const places = points.map(vector);
  // A point beyond each end, as far out as the end's neighbour is in, so the
  // curve leaves and arrives straight.
  const before = at(places, 0).clone().multiplyScalar(2).sub(at(places, 1));
  const after = at(places, count - 1)
    .clone()
    .multiplyScalar(2)
    .sub(at(places, count - 2));
  const control = [before, ...places, after];
  // Centripetal: a knot interval is the square root of the points' distance.
  const knots = [0];
  for (let i = 1; i < control.length; i++)
    knots.push(
      at(knots, i - 1) +
        Math.sqrt(at(control, i).distanceTo(at(control, i - 1))),
    );
  const radii = points.map((point) => point.radius);
  const slopes = radiusSlopes(radii, knots.slice(1, count + 1));

  const blend = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    from: number,
    to: number,
    t: number,
  ): THREE.Vector3 =>
    a
      .clone()
      .multiplyScalar((to - t) / (to - from))
      .addScaledVector(b, (t - from) / (to - from));

  const stations: TubeStation[] = [];
  for (let span = 0; span + 1 < count; span++) {
    const p0 = at(control, span);
    const p1 = at(control, span + 1);
    const p2 = at(control, span + 2);
    const p3 = at(control, span + 3);
    const t0 = at(knots, span);
    const t1 = at(knots, span + 1);
    const t2 = at(knots, span + 2);
    const t3 = at(knots, span + 3);
    const width = t2 - t1;
    const r1 = at(radii, span);
    const r2 = at(radii, span + 1);
    const m1 = at(slopes, span) * width;
    const m2 = at(slopes, span + 1) * width;
    for (let step = 0; step < steps; step++) {
      if (step === 0) {
        stations.push({ ...at(points, span), source: span, exact: true });
        continue;
      }
      const u = step / steps;
      const t = t1 + u * width;
      const a1 = blend(p0, p1, t0, t1, t);
      const a2 = blend(p1, p2, t1, t2, t);
      const a3 = blend(p2, p3, t2, t3, t);
      const b1 = blend(a1, a2, t0, t2, t);
      const b2 = blend(a2, a3, t1, t3, t);
      const place = blend(b1, b2, t1, t2, t);
      const eased =
        (2 * u ** 3 - 3 * u ** 2 + 1) * r1 +
        (u ** 3 - 2 * u ** 2 + u) * m1 +
        (-2 * u ** 3 + 3 * u ** 2) * r2 +
        (u ** 3 - u ** 2) * m2;
      stations.push({
        position: place.toArray(),
        // Between the two ends' radii, whatever the rounding did.
        radius: Math.min(Math.max(eased, Math.min(r1, r2)), Math.max(r1, r2)),
        source: span,
        exact: false,
      });
    }
  }
  stations.push({ ...at(points, count - 1), source: count - 1, exact: true });
  return stations;
}

/** Where the first ring starts: square to the tube's first direction, toward
 *  the axis that direction leans on least (X before Y before Z when they
 *  tie). A choice made once, from the first piece alone: every later ring
 *  follows from it by transport. */
function firstNormal(direction: THREE.Vector3): THREE.Vector3 {
  const lean = direction.toArray().map(Math.abs);
  const axis = lean.indexOf(Math.min(...lean));
  const reference = new THREE.Vector3().setComponent(axis, 1);
  return reference
    .addScaledVector(direction, -reference.dot(direction))
    .normalize();
}

/** The tube through `stations` as one closed surface, its triangles facing
 *  out, with `sides` sides round. The stations have to pass `tubeProblem`,
 *  and their radii be above 0 but for the first and the last, which may be
 *  0 for a pointed end (not both, of a tube of two stations).
 *
 *  It is closed by position: a cap's rim, a crease and a pointed end hold
 *  several vertices at one place, each with the normal of its own side, as a
 *  cube's corner does. The side between two stations is `2 x sides`
 *  triangles (`sides` where it runs to a point) and a cap is `sides`. */
export function tubeGeometry(
  stations: readonly TubePoint[],
  sides: number,
): THREE.BufferGeometry {
  const count = stations.length;
  const centres = stations.map(vector);
  const radii = stations.map((station) => station.radius);
  const { directions, lengths } = piecesOf(stations);
  const turns = turnsOf(directions);

  // The transported frame: each piece's `normal` and `binormal`, square to
  // its direction, and the first's turned by each bend in turn.
  const normals: THREE.Vector3[] = [firstNormal(at(directions, 0))];
  const turn = new THREE.Quaternion();
  for (let k = 1; k < directions.length; k++) {
    const direction = at(directions, k);
    turn.setFromUnitVectors(at(directions, k - 1), direction);
    const carried = at(normals, k - 1)
      .clone()
      .applyQuaternion(turn);
    // Square again, so rounding does not gather along a long tube.
    normals.push(
      carried.addScaledVector(direction, -carried.dot(direction)).normalize(),
    );
  }
  const binormals = directions.map((direction, k) =>
    direction.clone().cross(at(normals, k)),
  );
  const circle = Array.from({ length: sides }, (_, j) => {
    const angle = (j / sides) * Math.PI * 2;
    return [Math.cos(angle), Math.sin(angle)] as const;
  });
  /** The unit vector out from piece `k`'s axis toward side `j`. */
  const spoke = (k: number, j: number): THREE.Vector3 => {
    const [cos, sin] = at(circle, j);
    return at(normals, k)
      .clone()
      .multiplyScalar(cos)
      .addScaledVector(at(binormals, k), sin);
  };
  /** How fast piece `k` widens along its length. */
  const slopes = lengths.map(
    (length, k) => (at(radii, k + 1) - at(radii, k)) / length,
  );
  /** The surface's normal on piece `k` at side `j`: a cone's. */
  const facing = (k: number, j: number): THREE.Vector3 =>
    spoke(k, j).addScaledVector(at(directions, k), -at(slopes, k)).normalize();

  const positions: number[] = [];
  const shading: number[] = [];
  const indices: number[] = [];
  const vertex = (place: THREE.Vector3, normal: THREE.Vector3): number => {
    positions.push(place.x, place.y, place.z);
    shading.push(normal.x, normal.y, normal.z);
    return positions.length / 3 - 1;
  };

  /** Station `i`'s ring: a circle at an end, and at a bend the oval where
   *  the piece before it meets the plane that halves the turn. */
  const ringPlaces = (i: number): THREE.Vector3[] => {
    const centre = at(centres, i);
    const radius = at(radii, i);
    const k = Math.min(Math.max(i - 1, 0), directions.length - 1);
    if (i === 0 || i === count - 1)
      return circle.map((_, j) =>
        centre.clone().addScaledVector(spoke(k, j), radius),
      );
    const arriving = at(directions, i - 1);
    const halving = arriving.clone().add(at(directions, i)).normalize();
    const along = arriving.dot(halving);
    return circle.map((_, j) => {
      const out = spoke(i - 1, j);
      out.addScaledVector(arriving, -out.dot(halving) / along);
      return centre.clone().addScaledVector(out, radius);
    });
  };

  // For each station, the ring the piece before it ends on and the ring the
  // piece after it starts from: one ring where the joint is smooth, two at
  // the same places where it keeps a crease.
  const ends: number[] = [];
  const starts: number[] = [];
  for (let i = 0; i < count; i++) {
    const places = ringPlaces(i);
    const ring = (normalOf: (j: number) => THREE.Vector3): number => {
      const first = positions.length / 3;
      places.forEach((place, j) => vertex(place, normalOf(j)));
      return first;
    };
    if (i === 0) {
      ends.push(-1);
      starts.push(ring((j) => facing(0, j)));
    } else if (i === count - 1) {
      ends.push(ring((j) => facing(i - 1, j)));
      starts.push(-1);
    } else {
      const taper = Math.abs(
        Math.atan(at(slopes, i)) - Math.atan(at(slopes, i - 1)),
      );
      if (at(turns, i) > TUBE_CREASE || taper > TUBE_CREASE) {
        ends.push(ring((j) => facing(i - 1, j)));
        starts.push(ring((j) => facing(i, j)));
      } else {
        const shared = ring((j) =>
          facing(i - 1, j)
            .add(facing(i, j))
            .normalize(),
        );
        ends.push(shared);
        starts.push(shared);
      }
    }
  }

  // The sides. A ring of no radius is a point: the triangle with two corners
  // on it has no area and is left out.
  for (let k = 0; k + 1 < count; k++) {
    const near = at(starts, k);
    const far = at(ends, k + 1);
    for (let j = 0; j < sides; j++) {
      const next = (j + 1) % sides;
      if (at(radii, k) > 0) indices.push(near + j, near + next, far + j);
      if (at(radii, k + 1) > 0) indices.push(near + next, far + next, far + j);
    }
  }

  // The caps: flat, facing back along the first piece and on along the last.
  const cap = (i: number, k: number, forward: boolean): void => {
    if (at(radii, i) === 0) return;
    const facingOut = at(directions, k)
      .clone()
      .multiplyScalar(forward ? 1 : -1);
    const centre = vertex(at(centres, i), facingOut);
    const rim = positions.length / 3;
    for (const place of ringPlaces(i)) vertex(place, facingOut);
    for (let j = 0; j < sides; j++) {
      const next = (j + 1) % sides;
      if (forward) indices.push(centre, rim + j, rim + next);
      else indices.push(centre, rim + next, rim + j);
    }
  };
  cap(0, 0, false);
  cap(count - 1, directions.length - 1, true);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(shading, 3));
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
