// The hair of an `animeHead` that says `illustrated`: drawn from its front
// picture, by shapes that have the picture's hair on them, and none of the
// generic hair (no fringe of locks over the picture's own bangs).
//
//  - `illustratedCap`: one smooth scalp cap swept from the crown down to the
//    fringe, a little off the head, with the head's own texture coordinates
//    (the column round the head from its back, the height from chin to crown)
//    so the picture's hair is on it where the picture has it, from every side
//    and in every viewer that reads a glTF. Its edge turns in to the scalp, so
//    it is closed and needs no camera. Over the forehead above the eyes it
//    sinks just inside the head (`capBurial`), so the fringe seen there is the
//    one drawn on the face.
//  - `templeLocks`: a long curved lock each side from the temple, tapering to
//    a point a little below the chin, its end turned in toward the neck, in
//    front of the ear.
//  - `illustratedTail`: broad, smooth clumps gathered at the tie, each
//    tapering to a point.
//
// And `illustratedHead`: the head they sit on, as centred elliptical sections
// (a forward offset, a half width and a depth at each height) so its profile
// is smooth from the chin to the neck, with the eyes' sockets and the mouth's
// corners shaped, and a user's own profile followed near the middle only.
//
// All in head units (chin 0, crown 1, the face toward +x, the character's
// right toward +z); the caller moves them to the head's bone. `scalp` is the
// head's surface a `lift` off it, at a height and an angle from +x toward +z.

import * as THREE from "three";
import {
  TAU,
  clamp,
  curve,
  frames,
  merged,
  mix,
  ramp,
  smooth,
  sweep,
  type RGB,
  type V3,
} from "./animeMesh";
import { at } from "./at";
import type { HeadFit } from "./animeFit";
import type { AnimeHeadSpec } from "./animeHead";

export type Scalp = (y: number, angle: number, lift: number) => V3;

/** What the hair is fitted to: the eyes (never covered) and the ears (where
 *  there are some, never covered). */
export interface HairPlan {
  eyeY: number;
  eyeSize: number;
  /** How far each eye is from the middle (head units, before width). */
  eyeX?: number;
  ears?: { y: number; size: number; point: number };
}

/** How the cap sits: its lift off the scalp at the crown and at its edge, and
 *  where its edge is (heights, chin 0 to crown 1) at the middle of the fringe
 *  above the eyes' line, at the temples and at the back. */
export const CAP = {
  crownLift: 0.04,
  edgeLift: 0.02,
  /** The fringe's edge above the eyes' own height, at its middle. */
  fringe: 0.06,
  /** The temple's edge, from the eyes' own height. */
  temple: -0.01,
  back: 0.16,
  /** The angle from the face's middle where the temple is. */
  templeAngle: 1.15,
} as const;

/** Where the cap goes into the head above the eyes: how far inside it ends
 *  up (`depth`); the height above the eyes' own, for eyes of size 1, under
 *  which it is all the way in (`above`: the hair's picture is painted plain up
 *  to .095); the height it takes to get there (`ease`); and the angle it takes
 *  to come out again toward the temple (`fade`). */
export const CAP_BURIAL = {
  depth: 0.01,
  above: 0.115,
  ease: 0.07,
  fade: 0.27,
} as const;

/** How much of the way into the head the cap is (0 as it sits, 1 inside it)
 *  at a height and an angle from the face's middle. Over the forehead, a cap
 *  off the head would hide the drawn brows and fringe behind a flat shelf of
 *  hair, with the plain paint over the eyes' place on it. */
export function capBurial(y: number, angle: number, plan: HairPlan): number {
  const k = Math.max(1, plan.eyeSize);
  // As far round as the plain paint over an eye reaches.
  const reach = Math.asin(
    Math.min(0.999, ((plan.eyeX ?? 0.155) + 0.17 * k) / 0.39),
  );
  // (`ramp` eases at both its ends.)
  const front = 1 - ramp(Math.abs(angle), reach, reach + CAP_BURIAL.fade);
  const from = plan.eyeY + CAP_BURIAL.above * k;
  return front * (1 - ramp(y, from, from + CAP_BURIAL.ease));
}

/** The temple locks: how wide each is where it is widest, the angle of its
 *  root, and the height of its tip, below the chin (head units). */
export const TEMPLE_LOCK = { width: 0.1, angle: 1.2, tip: -0.095 } as const;

/** The height of the cap's lower edge at an angle from the face's middle
 *  (0 the front, π the back; the cap is the same either side). */
export function capEdge(angle: number, plan: HairPlan): number {
  const a = Math.abs(angle);
  const centre = plan.eyeY + CAP.fringe;
  const temple = plan.eyeY + CAP.temple;
  let edge =
    a <= CAP.templeAngle
      ? mix(centre, temple, smooth(a / CAP.templeAngle))
      : mix(
          temple,
          CAP.back,
          smooth((a - CAP.templeAngle) / (Math.PI - CAP.templeAngle)),
        );
  // The eyes' own rows are never under it, over the width the eyes reach.
  // (Over the opening and its lashes, and the rim's own turn in under it.)
  const k = Math.max(1, plan.eyeSize);
  const eyeTop = plan.eyeY + 0.065 * k + 0.014;
  const reach = Math.asin(
    Math.min(0.999, ((plan.eyeX ?? 0.155) + 0.2 * k) / 0.39),
  );
  // (Not between the eyes, where the fringe is free to be as it is.)
  const over = ramp(a, 0.08, 0.2) * (1 - ramp(a, reach - 0.15, reach + 0.1));
  edge = Math.max(edge, mix(-1, eyeTop, over));
  // Nor the ear, where there is one: the edge goes over its top.
  if (plan.ears) {
    const top =
      plan.ears.y + 0.1 * plan.ears.size * (1 + plan.ears.point) + 0.03;
    const weight = ramp(a, 1.25, 1.4) * (1 - ramp(a, 1.95, 2.15));
    edge = mix(edge, Math.max(edge, top), weight);
  }
  return edge;
}

/** The cap: from the crown to `capEdge` at each angle, then three rows that
 *  turn the edge in to the scalp; above the eyes it is sunk into the head
 *  (`capBurial`). Its texture coordinates are the head's:
 *  `u` the angle round from the back, `v` the height of the scalp point it is
 *  over, so what it shows is the head's picture at that place. */
export function illustratedCap(
  scalp: Scalp,
  plan: HairPlan,
): THREE.BufferGeometry {
  const cols = 96;
  const rows = 40;
  const turn = [0.012, 0.006, 0.002] as const;
  const across = cols + 1;
  const total = rows + 1 + turn.length;
  const position: number[] = [];
  const uv: number[] = [];
  for (let r = 0; r < total; r++)
    for (let c = 0; c <= cols; c++) {
      const angle = Math.PI + (c / cols) * TAU;
      const round = wrap(angle);
      const edge = capEdge(round, plan);
      let y: number;
      let lift: number;
      if (r <= rows) {
        const s = r / rows;
        y = mix(0.995, edge, s ** 1.12);
        lift = mix(CAP.crownLift, CAP.edgeLift, s ** 1.5);
      } else {
        const k = r - rows;
        y = edge - k * 0.004;
        lift = turn[k - 1] as number;
      }
      lift = mix(lift, -CAP_BURIAL.depth, capBurial(y, round, plan));
      position.push(...scalp(y, angle, lift));
      uv.push(c / cols, clamp(y, 0, 1));
    }
  // The crown's row is one point (the cap closes there, with no hole).
  for (let axis = 0; axis < 3; axis++) {
    let sum = 0;
    for (let c = 0; c < cols; c++) sum += position[c * 3 + axis] as number;
    for (let c = 0; c <= cols; c++) position[c * 3 + axis] = sum / cols;
  }
  const index: number[] = [];
  for (let r = 0; r + 1 < total; r++)
    for (let c = 0; c < cols; c++) {
      const a = r * across + c;
      const b = a + 1;
      const d = a + across;
      const e = d + 1;
      index.push(a, d, b, b, d, e);
    }
  // Faces outward: away from the head's middle.
  let outward = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]].map(
      (k) =>
        new THREE.Vector3(
          position[(k as number) * 3],
          position[(k as number) * 3 + 1],
          position[(k as number) * 3 + 2],
        ),
    ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const middle = a.clone().add(b).add(c).divideScalar(3);
    middle.y -= 0.5;
    outward += Math.sign(normal.dot(middle));
  }
  if (outward < 0)
    for (let i = 0; i < index.length; i += 3) {
      const keep = index[i + 1] as number;
      index[i + 1] = index[i + 2] as number;
      index[i + 2] = keep;
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** An angle (from +x toward +z) as one from -π to π. */
function wrap(angle: number): number {
  return ((((angle + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
}

/** The share of a picture's column an angle is: the head's own `u`. */
export function columnOf(angle: number): number {
  return ((((angle - Math.PI) / TAU) % 1) + 1) % 1;
}

/** The lock at a temple, one each side: from under the cap's edge, falling
 *  gently down in front of the ear, beside the cheek at about the same
 *  distance out (not following the jaw in toward the chin), to a little
 *  below the chin. Broad side out, a point at its end. Its
 *  texture coordinates run down the picture's hair at its root's angle (so
 *  the side picture's hair is on it), from the hair near the crown to the
 *  hair at the fringe's height: never the face or an eye. `side` is -1 or 1
 *  (the character's left or right). */
export function templeLock(scalp: Scalp, side: -1 | 1): THREE.BufferGeometry {
  const a = TEMPLE_LOCK.angle * side;
  const root = scalp(0.6, a * 0.96, 0.042);
  const cheek = scalp(0.38, a * 0.97, 0.04);
  const { width } = TEMPLE_LOCK;
  // Straight down beside the cheek: the depth is the cheek's own.
  const w = Math.abs(cheek[2]);
  const points: V3[] = [
    root,
    cheek,
    [0.85 * cheek[0], 0.245, side * w * 0.98],
    [0.8 * cheek[0], 0.1, side * w * 0.91],
    [0.86 * cheek[0], 0.0, side * w * 0.83],
    [cheek[0] * 1.08, TEMPLE_LOCK.tip, side * w * 0.68],
  ];
  const rootAt = 0.2;
  const taper = (t: number): number =>
    t < rootAt
      ? 0.5 + 0.5 * smooth(t / rootAt)
      : (1 - smooth((t - rootAt) / (1 - rootAt))) ** 0.58;
  const geometry = sweep(
    points,
    (t, angle) => {
      const half = width * 0.5 * taper(t);
      const h = 0.035 * 0.5 * Math.max(0.2, taper(t));
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      return 1 / Math.sqrt((c / h) ** 2 + (s / Math.max(half, 1e-4)) ** 2);
    },
    {
      rows: 28,
      cols: 14,
      up: [Math.cos(a * 0.9), 0, Math.sin(a * 0.9)],
      round: [0.6, 0],
    },
  );
  // The picture's hair down a stripe at the lock's root angle.
  const u = columnOf(a);
  const position = geometry.getAttribute("position");
  const uv: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    uv.push(u, clamp(mix(0.86, 0.58, (0.6 - y) / 0.7), 0.58, 0.86));
  }
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

/** How many clumps an illustrated tail has: few and broad. */
export const ILLUSTRATED_TAIL_CLUMPS = 5;

/** How far down the tail (0 the tie, 1 the end) it is full: from here the
 *  clumps taper to their tips. */
export const TAIL_FULL = 0.72;

/** A clump's width at `u` down the tail, as a share of its fullest: gathered
 *  at the tie, full to `TAIL_FULL`, then tapering to a point. */
export function tailWidth(u: number): number {
  if (u < 0.12) return 0.55 + (0.45 * u) / 0.12;
  if (u < TAIL_FULL) return 1 - 0.06 * ((u - 0.12) / (TAIL_FULL - 0.12)) ** 2;
  return 0.94 * (1 - ((u - TAIL_FULL) / (1 - TAIL_FULL)) ** 1.5) ** 0.85;
}

/** sRGB shares (0 to 1) as the linear ones the engine's vertex and material
 *  colours are in. A picture's own colours stay as they are: they are sRGB,
 *  which a texture is read as. */
export function toLinear(colour: RGB): RGB {
  const one = (c: number): number => {
    const s = Math.min(1, Math.max(0, c));
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [one(colour[0]), one(colour[1]), one(colour[2])];
}

/** An illustrated tail: broad smooth clumps gathered at the tie, fanning a
 *  little round the line of the tail's bones and falling with it, each a flat
 *  lens that tapers to a point of its own length, the ends flicked a little
 *  out and in turn. Each is laid in the line's own frame, so none folds
 *  where the line turns. Vertex colours are shares of the part's colour: the
 *  hair darker toward the tie, and a shade apart from clump to clump so each
 *  reads. In the skeleton's space. */
export function illustratedTail(
  line: readonly V3[],
  unit: number,
): THREE.BufferGeometry {
  const first = new THREE.Vector3(...(line[0] as V3));
  const second = new THREE.Vector3(...(line[1] as V3));
  // From a little inside the tie, so no clump's root shows past it.
  const into = first
    .clone()
    .addScaledVector(second.clone().sub(first).normalize(), -0.06 * unit);
  const middle = new THREE.CatmullRomCurve3(
    [into, ...line.map((p) => new THREE.Vector3(...p))],
    false,
    "centripetal",
  );
  const samples = 64;
  const spine = middle.getSpacedPoints(samples - 1);
  const frame = frames(spine, [0, 1, 0]);
  const parts: THREE.BufferGeometry[] = [];
  const count = ILLUSTRATED_TAIL_CLUMPS;
  for (let k = 0; k < count; k++) {
    const phase = (k / count) * TAU + 0.35;
    const reach = [0.86, 1, 0.92, 0.98, 0.82][k % 5] as number;
    const flick = [0.9, -0.8, 0.55, -1, 0.7][k % 5] as number;
    const glint = k % 2 === 0 ? 1 : 0.6;
    const shade = [1, 0.94, 1.02, 0.9, 0.97][k % 5] as number;
    const pts: V3[] = [];
    const n = 18;
    let outward: V3 = [0, 1, 0];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * reach;
      const u = i / n;
      const index = Math.min(samples - 1, Math.round(t * (samples - 1)));
      const p = middle.getPointAt(t);
      const { normal, binormal } = at(frame, index);
      // Gathered at the tie, full below it, closing in toward the end.
      const bulge = Math.sin(Math.PI * Math.min(1, t / 0.95)) ** 0.7;
      // (The tips part from u = TAIL_FULL on, each its own way, and all curl
      // the same way, so the ends read as separate curved tips.)
      const tipRamp = smooth(ramp(u, TAIL_FULL - 0.04, 1));
      const r =
        unit * (0.012 + 0.075 * bulge * (1 - 0.2 * t) + 0.09 * flick * tipRamp);
      const out = normal
        .clone()
        .multiplyScalar(Math.cos(phase))
        .addScaledVector(binormal, Math.sin(phase));
      if (i === 0) outward = [out.x, out.y, out.z];
      const curl = unit * 0.06 * tipRamp * tipRamp;
      pts.push([
        p.x + out.x * r + binormal.x * curl,
        p.y + out.y * r + binormal.y * curl,
        p.z + out.z * r + binormal.z * curl,
      ]);
    }
    parts.push(
      sweep(
        pts,
        (u, angle) => {
          // Broad and flat across the tail, thin out of it, a point at its
          // end.
          const w = unit * 0.125 * tailWidth(u);
          const h = w * 0.34;
          const c = Math.abs(Math.cos(angle)) / Math.max(h, 1e-5);
          const s = Math.abs(Math.sin(angle)) / Math.max(w, 1e-5);
          return (c ** 2 + s ** 2) ** -0.5;
        },
        {
          rows: 40,
          cols: 14,
          up: outward,
          round: [0.6, 0],
          color: (u, angle): RGB => {
            // Darker, and warmer, at the tie and under the clump; a painted
            // glint across the lit side a third of the way down.
            const lit = 0.5 + 0.5 * Math.cos(angle);
            const dark = Math.min(
              1,
              0.8 * (1 - lit) + 0.7 * (1 - ramp(u, 0, 0.3)),
            );
            const k2 =
              shade * (0.8 + 0.2 * ramp(u, 0, 0.3)) * (0.86 + 0.14 * lit);
            const g =
              0.3 *
              glint *
              Math.exp(-(((u - 0.36) / 0.05) ** 2)) *
              ramp(Math.cos(angle), 0.2, 0.8);
            return [
              k2 * (1 - 0.05 * dark) + g,
              k2 * (1 - 0.18 * dark) + g * 0.92,
              k2 * (1 - 0.5 * dark) + g * 0.7,
            ];
          },
        },
      ),
    );
  }
  return merged(parts);
}

// ── The illustrated head ───────────────────────────────────────────────────

/** The head's sections, from the chin: [height, half width, depth (the radius
 *  front and back of its centre), how far forward its centre is]. */
export const HEAD_SECTIONS: readonly (readonly [
  number,
  number,
  number,
  number,
])[] = [
  [0, 0.002, 0.003, 0.322],
  [0.009, 0.034, 0.073, 0.268],
  [0.034, 0.085, 0.152, 0.195],
  [0.068, 0.14, 0.209, 0.15],
  [0.104, 0.2, 0.248, 0.118],
  [0.132, 0.228, 0.268, 0.104],
  [0.175, 0.254, 0.313, 0.07],
  [0.21, 0.274, 0.333, 0.056],
  [0.254, 0.296, 0.355, 0.036],
  [0.3, 0.32, 0.37, 0.014],
  [0.34, 0.36, 0.378, -0.008],
  [0.385, 0.378, 0.386, -0.011],
  [0.5, 0.403, 0.408, 0.011],
  [0.68, 0.386, 0.358, 0],
  [0.866, 0.29, 0.268, -0.014],
  // (Two more between, on the crown's own dome, so it rounds off instead of
  // running to a point.)
  [0.95, 0.21, 0.194, -0.018],
  [0.99, 0.1, 0.092, -0.021],
  [1, 0, 0, -0.022],
];

export const sectionHalf = curve(
  HEAD_SECTIONS.map((s): [number, number] => [s[0], s[1]]),
);
const sectionDepth = curve(
  HEAD_SECTIONS.map((s): [number, number] => [s[0], s[2]]),
);
const sectionCentre = curve(
  HEAD_SECTIONS.map((s): [number, number] => [s[0], s[3]]),
);

/** The heights of a head's rows: more about the chin and the crown, where it
 *  turns fastest. */
export function baseRows(count: number): number[] {
  const ys: number[] = [];
  for (let r = 0; r < count; r++) {
    const t = r / (count - 1);
    ys.push(0.004 + 0.99 * (t - Math.sin(TAU * t) / (TAU * 1.15)));
  }
  return ys;
}

/** Where a custom profile fades out into the default dome (heights). */
export const PROFILE_FADE = [0.85, 0.97] as const;

/** The orbit's sunken surface, across the face at the eyes' height: how far
 *  forward it is at `d` across from the eye's middle (default units). */
export const orbitFront = (d: number): number => 0.27 - 0.61 * d - 0.7 * d * d;
/** How far back the mouth's corners fall at `z` across (default units). */
export const mouthFall = (z: number): number => (9 * z * z) / (1 + 38 * z * z);
/** The most the orbit may be sunk below the head's own surface. */
const ORBIT_DEPTH = 0.07;

export interface IllustratedHead {
  at(y: number, angle: number): V3;
  rows: number[];
  chin: V3;
  crown: V3;
}

/** A fit that changes the head: none for a fallback, or for no fit. */
const fitted = (spec: AnimeHeadSpec): HeadFit | undefined =>
  spec.fit && spec.fit.source !== "fallback" ? spec.fit : undefined;

/** Whether a head's mesh is the illustrated one: its pictures are drawn, or
 *  it was fitted to them (or told its `contour`) and keeps that shape where
 *  they are not. */
export const hasIllustratedShape = (spec: AnimeHeadSpec): boolean =>
  (spec.illustrated === true && spec.front !== undefined) ||
  fitted(spec) !== undefined;

/** How far above its highest point, in height, a fit fades into the default
 *  head. */
export const FIT_FADE = 0.2;

/** Where an inferred head is broadest, above the rows its picture was read
 *  on. */
export const BROADEST = 0.62;
/** The crown over the broadest place: [height, share of its width]. */
const CROWN: readonly [number, number][] = [
  [BROADEST, 1],
  [0.68, 0.975],
  [0.866, 0.73],
  [0.95, 0.53],
  [0.99, 0.25],
  [1, 0],
];
/** How steeply the width may go on rising above the last row read: gently,
 *  whatever that row's own slope was. */
const TEMPLE_SLOPE = [0.1, 0.25] as const;
const GRID = 200;

/** The half width of a head inferred from its picture: one smooth curve from
 *  the chin to the crown, made of the rows' own widths and nothing of the
 *  default head's. Below them it closes to a chin as the lowest rows run;
 *  above them it goes on at the temples' slope, levelling off at `BROADEST`,
 *  and rounds over the crown. */
export function inferredHalf(
  points: readonly (readonly [number, number])[],
): (y: number) => number {
  const [y0, h0] = at(points, 0);
  const [yn, hn] = at(points, points.length - 1);
  const rows = (y: number): number => {
    let i = 0;
    while (i + 2 < points.length && y > at(points, i + 1)[0]) i++;
    const [a, b] = [at(points, i), at(points, i + 1)];
    return mix(a[1], b[1], (y - a[0]) / (b[0] - a[0]));
  };
  const lower = Math.min(yn, y0 + 0.075);
  const chin = clamp(
    (((rows(lower) - h0) / (lower - y0)) * y0) / h0,
    0.45,
    0.9,
  );
  const from = Math.max(y0, yn - 0.09);
  const slope = clamp(
    (hn - rows(from)) / (yn - from),
    TEMPLE_SLOPE[0],
    TEMPLE_SLOPE[1],
  );
  const reach = BROADEST - yn;
  const broadest = hn + slope * reach * 0.85;
  const crown = curve(CROWN);
  const raw = (y: number): number => {
    if (y < y0) return h0 * (y / y0) ** chin;
    if (y <= yn) return rows(y);
    if (y >= BROADEST) return broadest * crown(y);
    const t = (y - yn) / reach;
    return (
      hn +
      (broadest - hn) * t * t * (3 - 2 * t) +
      slope * reach * t * (1 - t) * (1 - t)
    );
  };
  // The joins rounded off; the chin's point and the crown's stay.
  let table = Array.from({ length: GRID + 1 }, (_, i) => raw(i / GRID));
  for (let pass = 0; pass < 12; pass++)
    table = table.map((v, i) =>
      i < 8 || i > GRID - 8
        ? v
        : (at(table, i - 2) + at(table, i) + at(table, i + 2)) / 3,
    );
  return (y) => {
    const k = clamp(y, 0, 1) * GRID;
    const i = Math.min(GRID - 1, Math.floor(k));
    return Math.max(0.002, mix(at(table, i), at(table, i + 1), k - i));
  };
}

/** A head's half width at each height (before `chin`): the default sections'
 *  times `width`. One inferred from its picture has its own curve
 *  (`inferredHalf`); a `contour`'s is followed between its heights and faded
 *  back into the default above and below them. */
export function halfWidthOf(spec: AnimeHeadSpec): (y: number) => number {
  const base = (y: number): number => sectionHalf(y) * spec.width;
  const fit = fitted(spec);
  if (!fit) return base;
  const { points } = fit;
  if (fit.source === "inferred") return inferredHalf(points);
  const [first, last] = [at(points, 0), at(points, points.length - 1)];
  const ratio = ([y, half]: readonly [number, number]): number =>
    base(y) > 0.02 ? half / base(y) : 1;
  const inside = curve(points);
  return (y) => {
    if (y >= first[0] && y <= last[0]) return inside(y);
    const below = y < first[0];
    const weight = below
      ? smooth(ramp(y, 0, first[0]))
      : 1 - smooth(ramp(y, last[0], last[0] + FIT_FADE));
    return base(y) * (1 + (ratio(below ? first : last) - 1) * weight);
  };
}

/** How much wider (or, down to 0.8, narrower) than the default a fitted
 *  head's side is, for what hangs beside it. */
export function cheekSpread(spec: AnimeHeadSpec): number {
  if (!fitted(spec)) return 1;
  const half = halfWidthOf(spec);
  return Math.max(
    0.8,
    ...[0.2, 0.3, 0.4, 0.5].map((y) => half(y) / (sectionHalf(y) * spec.width)),
  );
}

/** The most a fitted head's sections move forward or back to the profile. */
export const DEPTH_SHIFT = 0.06;

/** How far forward a fitted head's section moves at each height so its cheek
 *  follows its `profile`: the profile's distance from the default front, with
 *  what is narrow in it (a nose, lips) left out, which the middle of the face
 *  follows by itself. None without a fit and a profile. */
export function depthShiftOf(spec: AnimeHeadSpec): (y: number) => number {
  if (!fitted(spec) || !spec.profile) return () => 0;
  const profile = curve(spec.profile);
  const step = 0.01;
  const residual = Array.from({ length: 101 }, (_, i) => {
    const y = i * step;
    return (profile(y) - sectionCentre(y) - sectionDepth(y)) * spec.depth;
  });
  const near = (list: number[], i: number, reach: number): number[] =>
    list.slice(Math.max(0, i - reach), i + reach + 1);
  // A median drops a spike narrower than half its window; then smoothed.
  const broad = residual.map((_, i) => {
    const sorted = near(residual, i, 6).sort((a, b) => a - b);
    return at(sorted, sorted.length >> 1);
  });
  return curve(
    broad.map((_, i): [number, number] => {
      const window = near(broad, i, 4);
      const mean = window.reduce((sum, v) => sum + v, 0) / window.length;
      const y = i * step;
      const weight = ramp(y, 0.02, 0.08) * (1 - ramp(y, 0.4, 0.62));
      return [y, clamp(0.6 * mean, -DEPTH_SHIFT, DEPTH_SHIFT) * weight];
    }),
  );
}

/** The head of an illustrated `animeHead`. A point at a height and an angle
 *  (from +x toward +z) is on an ellipse about the section's centre; the user's
 *  `profile` is followed at the middle only (a gaussian across the face, about
 *  .075 wide at the nose and .13 at the lips), so the cheeks are not drawn
 *  into the nose; the eyes' orbits are sunk, and the mouth's corners fall away
 *  so the smile's picture is seen from the side. */
export function illustratedHead(spec: AnimeHeadSpec): IllustratedHead {
  const { width, depth, chin, nose, mouth, eyes } = spec;
  const profile = spec.profile ? curve(spec.profile) : undefined;
  const k = Math.max(1, eyes.size);
  const halfWidth = halfWidthOf(spec);
  const depthShift = depthShiftOf(spec);
  const at = (y: number, angle: number): V3 => {
    const low = (1 - smooth(clamp(y / 0.45, 0, 1))) ** 1.2;
    const half = halfWidth(y) * (1 - (chin > 0 ? 0.38 : 0.22) * chin * low);
    // Half to the centre and half to the radius: the front moves by the
    // whole shift and the back not at all.
    const shift = depthShift(y) / 2;
    const radius = sectionDepth(y) * depth * (1 + 0.06 * chin * low) + shift;
    const centre = sectionCentre(y) * depth + shift;
    const c = Math.cos(angle);
    const z = half * Math.sin(angle);
    const front = centre + radius;
    let x = centre + radius * c;
    const forward = Math.max(0, c);
    // The ends of the head stay as they are.
    const ends = ramp(y, 0.012, 0.05) * (1 - ramp(y, 0.95, 0.99));
    // A custom profile gives way to the head's own dome above PROFILE_FADE, so
    // a drawn forehead that runs high does not pull the crown to a point.
    const dome = 1 - smooth(ramp(y, PROFILE_FADE[0], PROFILE_FADE[1]));
    if (profile) {
      const sigma =
        y < mouth.y
          ? 0.13
          : y < nose.y
            ? mix(0.13, 0.075, smooth((y - mouth.y) / (nose.y - mouth.y)))
            : mix(0.075, 0.2, smooth((y - nose.y) / 0.2));
      const gap = profile(y) * depth - front;
      x +=
        gap * Math.exp(-((z / (sigma * width)) ** 2)) * forward * ends * dome;
    } else {
      // No profile said: a small nose and lips, as the head has them.
      x +=
        0.016 *
          nose.size *
          Math.exp(-(((y - nose.y) / (0.045 * nose.length)) ** 2)) *
          Math.exp(-((z / (0.028 * width)) ** 2)) *
          forward +
        (mouth.lips > 0
          ? 0.014 *
            mouth.lips *
            Math.exp(-(((y - (mouth.y - 0.01)) / 0.034) ** 2)) *
            Math.exp(
              -((z / (0.085 * mouth.spread * mouth.width * width)) ** 2),
            ) *
            forward
          : 0);
    }
    // The orbits: sunk below the head's surface, across from the bridge to the
    // temple, fading off the face's side.
    const sunk = Math.exp(-(((y - eyes.y) / (0.1 * k)) ** 2));
    if (sunk > 1e-3) {
      const target = orbitFront(Math.abs(z) / width - eyes.x) * depth;
      const across =
        ramp(Math.abs(z), 0.02 * width, 0.09 * width) *
        (1 -
          ramp(
            Math.abs(z),
            (eyes.x + 0.2 * k) * width,
            (eyes.x + 0.3 * k) * width,
          ));
      x -=
        sunk *
        across *
        smooth(forward / 0.3) *
        Math.min(ORBIT_DEPTH * depth, Math.max(0, x - target));
    }
    // The mouth's corners fall back, fading out by the cheek: only what the
    // ellipse has not already let fall.
    const fall = Math.exp(-(((y - (mouth.y - 0.025)) / 0.055) ** 2));
    if (fall > 1e-3) {
      const zn = z / (width * Math.max(0.3, mouth.spread));
      const want = mouthFall(zn) * depth;
      const have = Math.max(0, front - x);
      x -=
        fall *
        (1 - ramp(Math.abs(zn), 0.2, 0.34)) *
        smooth(forward / 0.3) *
        ends *
        Math.max(0, want - have);
    }
    return [x, y, z];
  };
  // More rows where the face turns: the chin, the nose, the lips, the eyes.
  const extra: number[] = [];
  for (let i = 0; i <= 5; i++) extra.push(0.004 + i * 0.02);
  for (let i = -3; i <= 3; i++) extra.push(nose.y + i * 0.02);
  for (let i = -4; i <= 4; i++) extra.push(mouth.y + i * 0.0175);
  for (let i = -4; i <= 4; i++) extra.push(eyes.y + i * 0.025 * k);
  // The base rows all stay; a feature's row is added where none is near.
  const rows = baseRows(72);
  for (const y of extra.sort((a, b) => a - b))
    if (y > 0.003 && y < 0.995 && rows.every((r) => Math.abs(r - y) > 0.006))
      rows.push(y);
  rows.sort((a, b) => a - b);
  return {
    at,
    rows,
    chin: [sectionCentre(0) * depth, 0, 0],
    crown: [sectionCentre(1) * depth, 1, 0],
  };
}
