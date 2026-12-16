// `hair shoulder` in an `animeHead`: a smooth lob to just past the shoulders.
// One continuous sculpted sheet round the back and sides, three tapered locks a
// side lying over it, and a thicker lock a side falling in front of the ear,
// framing the cheek. All begin under the scalp cap, are widest about the ears,
// curve into points at their ends, and leave the eyes and mouth clear. Their vertex colours are shares of the part's colour: exactly 1 where
// they meet the cap, their cel shadows and highlight growing down the length.
//
// In head units (chin 0, crown 1, the face toward +x, the character's right
// toward +z), as the rest of the hair is.

import * as THREE from "three";
import {
  TAU,
  clamp,
  curve,
  merged,
  mix,
  ramp,
  smooth,
  sweep,
  type RGB,
  type V3,
} from "./animeMesh";
import type { Scalp } from "./animeIllustrated";

export interface ShoulderPlan {
  /** `hairLength`: 1 ends a little past the shoulders. */
  length: number;
  /** The head's own `width` and `depth`. */
  width: number;
  depth: number;
  /** How far off the scalp the hair comes out from under the cap. */
  lift: number;
}

/** Where the hair ends at `hairLength` 1. */
export const SHOULDER_END = -0.28;
/** The angle from the face's middle where the back sheet begins. */
const FRONT_EDGE = 1.36;
/** The height the hair begins at (under the cap). */
const ROOT = 0.8;
/** About the height the sheet and the upper locks begin to leave the cap. */
const EMERGE = 0.6;
/** The height they take, below that, to ease all the way out. */
const EASE_OUT = 0.3;

/** `EMERGE` at an angle: a little higher and lower round the head, so that no
 *  level edge shows. */
const emergeAt = (angle: number): number =>
  EMERGE + 0.04 * Math.sin(angle * 5 + 1);

/** How much the hair is still held under the cap: 1 above `emergeAt`, easing
 *  to 0 below it. */
const tuckedAt = (y: number, angle: number): number => {
  const from = emergeAt(angle);
  return ramp(y, from - EASE_OUT, from);
};

/** How far out the hair is, to the side and to the back, by height. */
const SIDE_REACH = curve([
  [-1.3, 0.47],
  [-0.3, 0.445],
  [-0.12, 0.465],
  [0.08, 0.455],
  [0.28, 0.47],
  [0.43, 0.48],
  [0.6, 0.45],
  [0.8, 0.4],
]);
const BACK_REACH = curve([
  [-1.3, 0.48],
  [-0.3, 0.46],
  [-0.12, 0.49],
  [0.08, 0.475],
  [0.28, 0.485],
  [0.43, 0.475],
  [0.6, 0.45],
  [0.8, 0.4],
]);

/** The hair's outer surface at a height and an angle from the face's middle:
 *  just under the cap at the top, easing out into the cut's own shape. */
function surface(
  scalp: Scalp,
  plan: ShoulderPlan,
  y: number,
  angle: number,
): V3 {
  const out = shape(scalp, plan, y, angle);
  const tucked = tuckedAt(y, angle);
  if (tucked <= 0) return out;
  // (`lift` is the cap's clearance: well within it is under the cap.)
  const under = scalp(clamp(y, 0, 1), angle, plan.lift - 0.034);
  return [mix(out[0], under[0], tucked), y, mix(out[2], under[2], tucked)];
}

/** The cut's own shape, apart from the cap: on the scalp high up, hanging
 *  free below. */
function shape(scalp: Scalp, plan: ShoulderPlan, y: number, angle: number): V3 {
  const c = Math.cos(angle);
  const free: V3 = [
    c * (c < 0 ? BACK_REACH(y) : 0.45) * plan.depth,
    y,
    Math.sin(angle) * SIDE_REACH(y) * plan.width,
  ];
  // Eased over a long way, so no ridge shows where the hair leaves the head.
  const held = smooth(ramp(y, 0.26, 0.82));
  if (held <= 0) return free;
  const lift = mix(plan.lift, 0.008, smooth(ramp(y, 0.5, 0.8)));
  const on = scalp(clamp(y, 0, 1), angle, lift);
  return [mix(free[0], on[0], held), y, mix(free[2], on[2], held)];
}

/** `p` moved toward (or, below 0, away from) the head's axis. */
const inward = (p: V3, angle: number, by: number): V3 => [
  p[0] - Math.cos(angle) * by,
  p[1],
  p[2] - Math.sin(angle) * by,
];

/** The colour at a height, `across` the piece (0 to 1); `under` is the side
 *  toward the head. Warm shadows, as the tails'. */
function tone(y: number, angle: number, across: number, under: number): RGB {
  const flow = across * TAU + 0.5 * Math.sin(y * 5 + across * 4);
  const groove = ramp(Math.sin(flow * 3.5), 0.45, 0.65);
  // Finer lines between the broad folds, to tell the strands apart.
  const strand = ramp(Math.sin(flow * 9 + 1.7), 0.72, 0.94);
  const at = 0.3 + 0.025 * Math.sin(across * TAU * 3);
  const glint =
    0.75 *
    Math.exp(-(((y - at) / 0.024) ** 2)) *
    ramp(Math.sin(flow * 2 + 1), -0.2, 0.5) *
    (1 - under);
  const shown = shownAt(y, angle);
  return warm(
    shown * Math.min(1, 0.8 * groove + 0.5 * strand + 0.65 * under),
    shown * glint,
  );
}

/** How much of the shading shows at a height: nothing of it where the hair
 *  leaves the cap, growing all the way down to the jaw. */
const shownAt = (y: number, angle: number): number =>
  1 - ramp(y, 0.05, emergeAt(angle) - 0.07);

/** A warm cel tone: `shade` darkens (0 to 1), `glint` lifts. */
function warm(shade: number, glint: number): RGB {
  const k = 1 - 0.3 * shade;
  const dark = Math.min(1, 2.2 * shade);
  return [
    k * (1 - 0.05 * dark) + glint,
    k * (1 - 0.18 * dark) + glint * 0.92,
    k * (1 - 0.45 * dark) + glint * 0.7,
  ];
}

/** The back and sides in one closed sheet, thin at its front edges and its
 *  ends. */
function sheet(
  scalp: Scalp,
  plan: ShoulderPlan,
  end: number,
): THREE.BufferGeometry {
  const rows = 64;
  const cols = 112;
  const across = cols + 1;
  const layer = (rows + 1) * across;
  const position: number[] = [];
  const color: number[] = [];
  for (const under of [0, 1])
    for (let r = 0; r <= rows; r++)
      for (let c = 0; c <= cols; c++) {
        const s = r / rows;
        const t = c / cols;
        const angle = mix(FRONT_EDGE, TAU - FRONT_EDGE, t);
        // 0 at the middle of the back, 1 at either front edge.
        const side = Math.abs(2 * t - 1);
        // Soft points, level in the middle (no spike at the nape), and the
        // front corners swept up into the last of them.
        const low =
          end -
          0.038 * Math.sin(side * Math.PI * 2.5) ** 4 +
          0.2 * ramp(side, 0.62, 1) ** 1.6;
        const y = mix(ROOT, low, s);
        // Out a little, then curled in.
        const curl =
          (0.075 + 0.05 * ramp(side, 0.7, 1)) * smooth(ramp(s, 0.8, 1)) -
          0.022 * Math.sin(ramp(s, 0.64, 0.92) * Math.PI);
        const thick =
          0.004 +
          0.03 *
            (1 - ramp(s, 0.82, 1)) *
            (1 - ramp(side, 0.82, 1)) *
            (1 - ramp(y, 0.45, 0.62));
        const p = inward(
          surface(scalp, plan, y, angle),
          angle,
          curl + under * thick,
        );
        position.push(...p);
        color.push(...tone(y, angle, t, under));
      }
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number): void => {
    index.push(a, c, b, b, c, d);
  };
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const a = r * across + c;
      quad(a, a + 1, a + across, a + across + 1);
      const i = a + layer;
      quad(i + 1, i, i + across + 1, i + across);
    }
  // The rim: top, bottom and the two front edges.
  for (let c = 0; c < cols; c++) {
    quad(c + 1, c, c + 1 + layer, c + layer);
    const b = rows * across + c;
    quad(b, b + 1, b + layer, b + 1 + layer);
  }
  for (let r = 0; r < rows; r++) {
    const a = r * across;
    quad(a, a + across, a + layer, a + across + layer);
    const b = a + cols;
    quad(b + across, b, b + across + layer, b + layer);
  }
  // Faces outward: a closed surface encloses a positive volume.
  let volume = 0;
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  const u = new THREE.Vector3();
  for (let i = 0; i < index.length; i += 3) {
    v.fromArray(position, (index[i] as number) * 3);
    w.fromArray(position, (index[i + 1] as number) * 3);
    u.fromArray(position, (index[i + 2] as number) * 3);
    volume += v.dot(w.cross(u));
  }
  if (volume < 0)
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
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The locks a side: the angle each hangs at, how wide it is, and how far
 *  above (or, below 0, under) the sheet's end it comes to its point. */
export const SHOULDER_LOCKS = [
  { angle: 1.5, width: 0.17, rise: 0.02 },
  { angle: 1.9, width: 0.21, rise: 0.04 },
  { angle: 2.55, width: 0.22, rise: -0.025 },
] as const;

/** A flat tapered lock lying over the sheet. */
function lock(
  scalp: Scalp,
  plan: ShoulderPlan,
  end: number,
  side: -1 | 1,
  { angle, width, rise }: (typeof SHOULDER_LOCKS)[number],
): THREE.BufferGeometry {
  const tip = end + rise;
  const a = angle * side;
  const points: V3[] = [0, 0.14, 0.28, 0.43, 0.58, 0.73, 0.87, 1].map((s) => {
    const y = mix(ROOT - 0.02, tip, s);
    // It flows a little back as it falls, and its end turns in.
    const own = a + side * 0.12 * Math.sin(s * Math.PI);
    // Under the cap it lies sunk by its own thickness, then over the sheet.
    const out = mix(0.014, -0.014, tuckedAt(y, own));
    const flick = s > 0.8 && s < 0.95 ? 0.012 : 0;
    const curl = 0.08 * ramp(s, 0.86, 1);
    return inward(surface(scalp, plan, y, own), own, curl - out - flick);
  });
  // Fine at its top, so no stump shows where it comes out.
  const taper = (t: number): number =>
    t < 0.45
      ? 0.08 + 0.92 * smooth(t / 0.45)
      : (1 - ((t - 0.45) / 0.55) ** 1.7) ** 0.8;
  return sweep(
    points,
    (t, around) => {
      const half = width * 0.5 * plan.width * taper(t);
      const thick = 0.017 * Math.max(0.15, taper(t));
      return (
        1 /
        Math.hypot(
          Math.cos(around) / thick,
          Math.sin(around) / Math.max(half, 1e-4),
        )
      );
    },
    {
      rows: 48,
      cols: 16,
      up: [Math.cos(a), 0, Math.sin(a)],
      round: [0.6, 0],
      color: (t, around) =>
        tone(
          mix(ROOT - 0.02, tip, t),
          a,
          0.5 + 0.16 * Math.sin(around) + angle * 0.1,
          Math.max(0, -Math.cos(around)),
        ),
    },
  );
}

/** The lock that frames each cheek, in front of the ear: its path as
 *  [height, forward, out to the side] from under the cap to its point, and its
 *  half depth and half width where it is fullest (head units). */
export const FACE_LOCK = {
  path: [
    [0.88, 0.0, 0.21],
    [0.76, 0.03, 0.29],
    [0.62, 0.085, 0.35],
    [0.48, 0.106, 0.38],
    [0.35, 0.112, 0.392],
    [0.18, 0.116, 0.391],
    [0.07, 0.13, 0.367],
    [-0.02, 0.16, 0.32],
    [-0.1, 0.19, 0.228],
  ] as readonly V3[],
  forward: 0.09,
  lateral: 0.069,
} as const;

/** The face-framing lock: elliptical in section, narrow at both ends, with
 *  long bands of shadow down it and a thin shine by the eyes. `hairLength`
 *  moves its lower part, its point the most. */
function faceLock(plan: ShoulderPlan, side: -1 | 1): THREE.BufferGeometry {
  const top = 0.48;
  const tip = (FACE_LOCK.path[FACE_LOCK.path.length - 1] as V3)[0];
  const points = FACE_LOCK.path.map(([y, forward, out]): V3 => {
    const low = clamp((top - y) / (top - tip), 0, 1);
    return [
      forward * plan.depth,
      y - 0.22 * (plan.length - 1) * low,
      side * out * plan.width,
    ];
  });
  const taper = (t: number): number =>
    t < 0.34
      ? 0.34 + 0.66 * smooth(t / 0.34)
      : t < 0.56
        ? 1
        : Math.max(0, 1 - ((t - 0.56) / 0.44) ** 1.7) ** 0.85;
  const forward = FACE_LOCK.forward * plan.depth;
  const lateral = FACE_LOCK.lateral * plan.width;
  return sweep(
    points,
    (t, around) =>
      Math.max(0.01, taper(t)) /
      Math.hypot(Math.cos(around) / forward, Math.sin(around) / lateral),
    {
      rows: 64,
      cols: 32,
      up: [1, 0, 0],
      round: [0.6, 0],
      color: (t, around) => {
        // (The path's points are near enough evenly spaced in `t`.)
        const i = t * (points.length - 1);
        const k = Math.min(points.length - 2, Math.floor(i));
        const y = mix((points[k] as V3)[1], (points[k + 1] as V3)[1], i - k);
        const flow = around + 0.35 * Math.sin(t * 7 + side);
        const groove = ramp(Math.sin(flow * 4), 0.35, 0.75);
        // Darker toward the cheek.
        const under = Math.max(0, -side * Math.sin(around));
        const glint =
          0.6 *
          Math.exp(-(((y - 0.4 - 0.012 * Math.sin(flow * 3)) / 0.016) ** 2)) *
          Math.max(0, Math.cos(around));
        return warm(
          shownAt(y, side * FRONT_EDGE) *
            Math.min(1, 0.75 * groove + 0.45 * under),
          glint,
        );
      },
    },
  );
}

/** The whole cut: the sheet and the locks. */
export function shoulderHair(
  scalp: Scalp,
  plan: ShoulderPlan,
): THREE.BufferGeometry {
  // No higher than the chin, and no farther down than the back allows.
  const end = clamp(0.3 - (0.3 - SHOULDER_END) * plan.length, -0.6, 0.06);
  const back = sheet(scalp, plan, end);
  const locks = ([-1, 1] as const).flatMap((side) =>
    SHOULDER_LOCKS.map((each) => lock(scalp, plan, end, side, each)),
  );
  const framing = ([-1, 1] as const).map((side) => faceLock(plan, side));
  return merged([back, ...locks, ...framing]);
}
