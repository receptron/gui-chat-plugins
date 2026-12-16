// `hair shoulder` in an `animeHead`: a smooth lob to just past the shoulders.
// One continuous sculpted sheet round the back and sides, and three tapered
// locks a side lying over it. Both begin under the scalp cap, are widest about
// the ears, turn a little out and then in at their ends, and leave the face
// clear. Their vertex colours are shares of the part's colour: exactly 1 where
// they meet the cap, with long cel shadows and a narrow highlight below.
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

/** How far out the hair is, to the side and to the back, by height. */
const SIDE_REACH = curve([
  [-1.3, 0.47],
  [-0.3, 0.445],
  [-0.12, 0.465],
  [0.08, 0.46],
  [0.28, 0.49],
  [0.43, 0.51],
  [0.6, 0.46],
  [0.8, 0.4],
]);
const BACK_REACH = curve([
  [-1.3, 0.48],
  [-0.3, 0.46],
  [-0.12, 0.49],
  [0.08, 0.475],
  [0.28, 0.505],
  [0.43, 0.515],
  [0.6, 0.49],
  [0.8, 0.4],
]);

/** The hair's outer surface at a height and an angle from the face's middle:
 *  the scalp's own under the cap, easing into the cut's own shape below. */
function surface(
  scalp: Scalp,
  plan: ShoulderPlan,
  y: number,
  angle: number,
): V3 {
  const c = Math.cos(angle);
  const free: V3 = [
    c * (c < 0 ? BACK_REACH(y) : 0.45) * plan.depth,
    y,
    Math.sin(angle) * SIDE_REACH(y) * plan.width,
  ];
  const held = smooth(ramp(y, 0.42, 0.7));
  if (held <= 0) return free;
  const lift = mix(plan.lift, 0.008, ramp(y, 0.52, 0.74));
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
function tone(y: number, across: number, under: number): RGB {
  // Nothing of it near the cap, so no line shows where the two meet.
  const shown = 1 - ramp(y, 0.36, 0.56);
  const flow = across * TAU + 0.5 * Math.sin(y * 5 + across * 4);
  const groove = ramp(Math.sin(flow * 3.5), 0.45, 0.65);
  const dark = shown * Math.min(1, 0.85 * groove + 0.8 * under);
  const k = 1 - shown * (0.24 * groove + 0.2 * under);
  const at = 0.3 + 0.025 * Math.sin(across * TAU * 3);
  const glint =
    0.55 *
    Math.exp(-(((y - at) / 0.024) ** 2)) *
    ramp(Math.sin(flow * 2 + 1), -0.2, 0.5) *
    (1 - under);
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
        // Soft rounded ends, level in the middle (no point at the nape).
        const low = end - 0.028 * Math.sin(side * Math.PI * 2.5) ** 2;
        const y = mix(ROOT, low, s);
        // Out a little, then curled in.
        const curl =
          0.075 * smooth(ramp(s, 0.84, 1)) -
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
        color.push(...tone(y, t, under));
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
  { angle: 1.33, width: 0.17, rise: 0.01 },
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
    const out = 0.014 * ramp(s, 0.05, 0.35);
    const flick = s > 0.8 && s < 0.95 ? 0.012 : 0;
    const curl = 0.08 * ramp(s, 0.86, 1);
    return inward(surface(scalp, plan, y, own), own, curl - out - flick);
  });
  const taper = (t: number): number =>
    t < 0.35
      ? 0.4 + 0.6 * smooth(t / 0.35)
      : (1 - ((t - 0.35) / 0.65) ** 1.7) ** 0.8;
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
          0.5 + 0.16 * Math.sin(around) + angle * 0.1,
          Math.max(0, -Math.cos(around)),
        ),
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
  return merged([back, ...locks]);
}
