// What a `rig anime` is drawn as: a slender figure six and a half heads tall
// in a cel-shaded film's manner, with a face drawn on a real head, hair in
// clumps and twin tails that swing, and a concert dress — and the keys that
// make the face blink, wink, smile and speak.
//
// Every surface is made here as geometry (`animeMesh.ts`), shaped for the
// part it is: a limb tapers from its root to its wrist or ankle with no ball
// at a joint, a head narrows to a small chin, a skirt is pleated. The parts
// that bend are `skinned` blocks over the rig's bones, each over the bones it
// follows; what keeps its shape (the head, the face, the hair, a boot) is in
// an `attach` of its bone. The face's parts are drawings laid on the head's
// surface, a little off it, each in its own `animate` group whose size keys
// show or hide it: so a blink, a wink, an expression or a vowel is a key the
// model plays, seeks and exports like any other (no morphing). Every
// material is a `toon` (`toon.ts`), whose ink line the viewers draw.

import * as THREE from "three";
import {
  TAU,
  along,
  clamp,
  curve,
  drawing,
  ellipse,
  merged,
  mix,
  oval,
  ramp,
  rings,
  smooth,
  stroke,
  sweep,
  type RGB,
  type V2,
  type V3,
} from "./animeMesh";
import {
  ANIME_HAND,
  FINGERS,
  HEAD_PIVOT,
  SKIRT_STRANDS,
  handFrame,
  type ANIME_EXPRESSIONS,
  type ANIME_GESTURES,
  type ANIME_MOUTHS,
} from "./animeBones";
import { at } from "./at";
import { parseShapeScript } from "./parser";
import type { RigLayout } from "./rig";
import type { Toon } from "./toon";
import type {
  AnimateNode,
  AttachNode,
  BuiltNode,
  SceneNode,
  SkinLineNode,
  SkinnedNode,
} from "./types";

export type AnimeExpression = (typeof ANIME_EXPRESSIONS)[number];
export type AnimeMouth = (typeof ANIME_MOUTHS)[number];
export type AnimeGesture = (typeof ANIME_GESTURES)[number];

/** An anime figure's colours. */
export interface AnimePalette {
  hair: RGB;
  eyes: RGB;
  skin: RGB;
  /** The dress, gloves, boots and ribbons. */
  outfit: RGB;
  /** Buckles and eyelets. */
  accent: RGB;
}

/** The colours of a `rig anime` that names none: lavender hair, teal eyes,
 *  a navy dress with silver. */
export const ANIME_PALETTE: Readonly<AnimePalette> = {
  hair: [0.86, 0.5, 0.72],
  eyes: [0.06, 0.5, 0.55],
  skin: [1, 0.84, 0.76],
  outfit: [0.05, 0.07, 0.18],
  accent: [0.8, 0.82, 0.9],
};

/** What the face does, in seconds of the model's timeline. */
export interface AnimeFacePlan {
  /** How long the model's motion is: the face's keys loop with it. */
  duration: number;
  /** Seconds between automatic blinks, about; 0 for none. */
  every: number;
  blinks: number[];
  winks: { time: number; side: "left" | "right" }[];
  expressions: { time: number; name: AnimeExpression }[];
  mouths: { time: number; name: AnimeMouth }[];
  hands: {
    time: number;
    gesture: AnimeGesture;
    side: "left" | "right" | "both";
  }[];
}

/** How far each finger curls from how it rests, at its first joint and its
 *  second (radians; below 0 straighter), in each gesture. */
const GESTURE_CURLS: Record<
  AnimeGesture,
  Record<(typeof FINGERS)[number]["name"], [number, number]>
> = (() => {
  const straight: [number, number] = [-0.32, -0.3];
  const folded: [number, number] = [1.3, 1.45];
  const thumbIn: [number, number] = [0.55, 0.65];
  const all = (
    finger: [number, number],
    thumb: [number, number],
  ): Record<(typeof FINGERS)[number]["name"], [number, number]> => ({
    thumb,
    index: finger,
    middle: finger,
    ring: finger,
    little: finger,
  });
  return {
    relaxed: all([0, 0], [0, 0]),
    open: all(straight, [-0.2, -0.2]),
    fist: all(folded, thumbIn),
    peace: { ...all(folded, thumbIn), index: straight, middle: straight },
    point: { ...all(folded, thumbIn), index: straight },
  };
})();

/** The seconds a hand takes to change from one gesture to the next. */
const GESTURE_CHANGE = 0.14;

/** The rig's motion with its fingers turned as the face's `hands` keys say:
 *  each finger bone's turn from rest at each of the motion's times (or, for a
 *  rig that does not move, at times of its own round each key). */
export function animeHands<
  T extends {
    times: number[];
    motions: Map<string, { position?: number[]; turn: number[] }>;
  },
>(
  layout: RigLayout,
  plan: AnimeFacePlan,
  moved: T | undefined,
):
  | T
  | {
      times: number[];
      motions: Map<string, { turn: number[] }>;
      spans: Map<string, never[]>;
    } {
  const times = moved
    ? moved.times
    : [
        ...new Set(
          [
            0,
            plan.duration,
            ...plan.hands.flatMap(({ time }) =>
              [0, 0.25, 0.5, 0.75, 1].map((k) => time + k * GESTURE_CHANGE),
            ),
          ]
            .filter((time) => time <= plan.duration)
            .map((time) => Math.round(time * 1e6) / 1e6),
        ),
      ].sort((a, b) => a - b);
  const place = (name: string): V3 =>
    layout.bones.find((bone) => bone.name === name)?.at ?? [0, 0, 0];
  const curlAt = (
    side: "left" | "right",
    finger: (typeof FINGERS)[number]["name"],
    joint: 0 | 1,
    time: number,
  ): number => {
    let value = 0;
    for (const key of plan.hands) {
      if (key.time > time) break;
      if (key.side !== "both" && key.side !== side) continue;
      const to = GESTURE_CURLS[key.gesture][finger][joint];
      value = mix(value, to, smooth((time - key.time) / GESTURE_CHANGE));
    }
    return value;
  };
  const motions = new Map(moved?.motions ?? []);
  const axis = new THREE.Vector3();
  const curl = new THREE.Quaternion();
  const own = new THREE.Quaternion();
  for (const [side, z] of SIDES) {
    const frame = handFrame(place(`forearm ${side}`), place(`hand ${side}`), z);
    const palm = new THREE.Vector3(...frame.palm);
    for (const finger of FINGERS) {
      const names = [`${finger.name} ${side} 1`, `${finger.name} ${side} 2`];
      const joints = [
        place(names[0] as string),
        place(names[1] as string),
        layout.tips[names[1] as string] ?? place(names[1] as string),
      ];
      names.forEach((name, joint) => {
        const from = joints[joint] as V3;
        const to = joints[joint + 1] as V3;
        axis
          .set(to[0] - from[0], to[1] - from[1], to[2] - from[2])
          .normalize()
          .cross(palm)
          .normalize();
        const was = motions.get(name);
        const turn: number[] = [];
        times.forEach((time, at) => {
          curl.setFromAxisAngle(
            axis,
            curlAt(side, finger.name, joint as 0 | 1, time),
          );
          if (was) {
            own.fromArray(was.turn, at * 4);
            curl.premultiply(own);
          }
          turn.push(curl.x, curl.y, curl.z, curl.w);
        });
        motions.set(name, {
          ...(was?.position ? { position: was.position } : {}),
          turn,
        });
      });
    }
  }
  return moved ? { ...moved, motions } : { times, motions, spans: new Map() };
}

const INK: RGB = [0.16, 0.08, 0.1];
const WHITE: RGB = [1, 1, 1];
const SIDES = [
  ["left", -1],
  ["right", 1],
] as const;

const lerp3 = (a: RGB, b: RGB, t: number): RGB => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];
const times = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const luma = (c: RGB): number => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

/** A toon for a colour: its shadow a deeper, warmer or cooler tone of it. */
function toonFor(
  color: RGB,
  options: { shade?: RGB; outline?: number; gloss?: number } = {},
): Toon {
  const dark = luma(color) < 0.2;
  return {
    shade: [
      ...(options.shade ?? (dark ? [0.42, 0.42, 0.5] : [0.8, 0.68, 0.74])),
    ],
    outline: options.outline ?? 1,
    ink: [...(dark ? ([0.02, 0.02, 0.03] as RGB) : INK)],
    gloss: options.gloss ?? 0,
  };
}

let built = 0;
function part(
  geometry: () => THREE.BufferGeometry,
  color: RGB,
  toon: Toon | null,
  extra: Partial<BuiltNode> = {},
): BuiltNode {
  return {
    type: "built",
    name: `anime part ${++built}`,
    geometry,
    color,
    toon,
    roughness: 0.8,
    metallicity: 0,
    ...extra,
  };
}

// ── The head ───────────────────────────────────────────────────────────────
//
// In the head's own units (`HEAD_PIVOT`): chin to crown 1, the face to +x.
// Each height is an oval: how far it reaches forward and back of the middle,
// how wide it is, and how square its front is.

const FRONT = curve([
  [0, 0.25],
  [0.04, 0.3],
  [0.1, 0.335],
  [0.18, 0.352],
  [0.28, 0.362],
  [0.38, 0.355],
  [0.48, 0.352],
  [0.58, 0.356],
  [0.68, 0.335],
  [0.78, 0.29],
  [0.87, 0.215],
  [0.94, 0.13],
  [0.985, 0.05],
  [1, 0.0],
]);
const BACK = curve([
  [0, 0.18],
  [0.06, 0.02],
  [0.14, -0.14],
  [0.26, -0.28],
  [0.38, -0.38],
  [0.5, -0.43],
  [0.62, -0.45],
  [0.74, -0.43],
  [0.85, -0.36],
  [0.93, -0.26],
  [0.985, -0.12],
  [1, 0],
]);
const WIDE = curve([
  [0, 0.03],
  [0.04, 0.085],
  [0.1, 0.145],
  [0.18, 0.21],
  [0.28, 0.27],
  [0.38, 0.31],
  [0.48, 0.335],
  [0.58, 0.35],
  [0.68, 0.355],
  [0.78, 0.343],
  [0.87, 0.3],
  [0.94, 0.225],
  [0.985, 0.12],
  [1, 0.0],
]);
/** How square the front is: a V jaw, a flat face about the eyes. */
const SQUARE = curve([
  [0, 1.7],
  [0.15, 1.75],
  [0.3, 2.05],
  [0.45, 2.3],
  [0.6, 2.25],
  [0.8, 2.05],
  [1, 2],
]);

/** A point of the head at a height and an angle (from +x toward +z). */
export function headAt(y: number, angle: number): V3 {
  const [x, z] = oval(angle, FRONT(y), -BACK(y), WIDE(y), SQUARE(y), 2);
  // A small nose, and the softest cheeks.
  const nose =
    0.016 *
    Math.exp(-(((y - 0.285) / 0.045) ** 2)) *
    Math.exp(-((z / 0.028) ** 2)) *
    (Math.cos(angle) > 0 ? 1 : 0);
  return [x + nose, y, z];
}

/** The head's outward normal at a height and an angle. */
function headNormal(y: number, angle: number): V3 {
  const e = 0.002;
  const p = new THREE.Vector3(...headAt(y, angle));
  const dy = new THREE.Vector3(...headAt(Math.min(1, y + e), angle)).sub(
    new THREE.Vector3(...headAt(Math.max(0, y - e), angle)),
  );
  const da = new THREE.Vector3(...headAt(y, angle + e)).sub(
    new THREE.Vector3(...headAt(y, angle - e)),
  );
  const n = da.cross(dy).normalize();
  if (n.dot(new THREE.Vector3(p.x, 0, p.z)) < 0) n.negate();
  return [n.x, n.y, n.z];
}

/** The angle at which the front of the head is `z` across at height `y`. */
function faceAngle(y: number, z: number): number {
  let lo = -Math.PI / 2;
  let hi = Math.PI / 2;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (headAt(y, m)[2] < z) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** A place on the face, `lift` off it: `z` across and `y` up, in head
 *  units. */
function onFace(z: number, y: number, lift: number): V3 {
  const angle = faceAngle(y, z);
  const p = headAt(y, angle);
  const n = headNormal(y, angle);
  return [p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift];
}

function headGeometry(): THREE.BufferGeometry {
  const rows = 72;
  const cols = 96;
  const ys: number[] = [];
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    // More rows about the chin and the crown, where it turns fastest.
    ys.push(0.004 + 0.99 * (t - Math.sin(TAU * t) / (TAU * 1.15)));
  }
  return rings(rows, cols, (r, c) => headAt(at(ys, r), (c / cols) * TAU), {
    start: [FRONT(0) * 0.4 + 0.08, 0, 0],
    end: [0, 1, 0],
  });
}

// ── The face ───────────────────────────────────────────────────────────────

/** Lifts of the face's layers off the skin, in head units. */
const LAYER = {
  blush: 0.0025,
  white: 0.003,
  iris: 0.0045,
  pupil: 0.006,
  glint: 0.0075,
  lash: 0.0085,
  brow: 0.004,
  mouth: 0.003,
  mouthIn: 0.0045,
};

/** A drawing on the face (z across, y up), lifted. */
function onFaceDrawing(
  outline: readonly V2[],
  lift: number,
  color: RGB | ((z: number, y: number) => RGB),
  step = 0,
): () => THREE.BufferGeometry {
  return () =>
    drawing(outline, (z, y) => onFace(z, y, lift), {
      step,
      color: typeof color === "function" ? color : () => color,
    });
}

/** The eye opening of the right eye (z > 0), as an outline. */
function eyeOpening(): V2[] {
  const upper = along(
    [
      [0.075, 0.405, 0],
      [0.1, 0.47, 0],
      [0.15, 0.505, 0],
      [0.2, 0.495, 0],
      [0.238, 0.45, 0],
    ],
    20,
  ).map((p): V2 => [p.x, p.y]);
  const lower = along(
    [
      [0.238, 0.45, 0],
      [0.215, 0.385, 0],
      [0.16, 0.358, 0],
      [0.1, 0.37, 0],
      [0.075, 0.405, 0],
    ],
    16,
  ).map((p): V2 => [p.x, p.y]);
  return [...upper, ...lower.slice(1, -1)];
}

const EYE_MIDDLE: V2 = [0.155, 0.43];
/** How much larger the eyes are drawn than their outlines are written. */
const EYE_SCALE = 1.14;
const grow = ([x, y]: V2): V2 => [
  EYE_MIDDLE[0] + (x - EYE_MIDDLE[0]) * EYE_SCALE,
  EYE_MIDDLE[1] + (y - EYE_MIDDLE[1]) * EYE_SCALE,
];
const shrink = ([x, y]: V2): V2 => [
  EYE_MIDDLE[0] + (x - EYE_MIDDLE[0]) / EYE_SCALE,
  EYE_MIDDLE[1] + (y - EYE_MIDDLE[1]) / EYE_SCALE,
];

/** Each point of an outline moved toward `middle` until inside `bound`. */
function within(outline: V2[], bound: V2[], middle: V2): V2[] {
  const inside = ([x, y]: V2): boolean => {
    let hit = false;
    for (let i = 0, j = bound.length - 1; i < bound.length; j = i++) {
      const [xi, yi] = at(bound, i);
      const [xj, yj] = at(bound, j);
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        hit = !hit;
    }
    return hit;
  };
  return outline.map(([x, y]) => {
    let lo = 0;
    let hi = 1;
    if (inside([x, y])) return [x, y];
    for (let i = 0; i < 24; i++) {
      const m = (lo + hi) / 2;
      const p: V2 = [mix(middle[0], x, m), mix(middle[1], y, m)];
      if (inside(p)) lo = m;
      else hi = m;
    }
    return [mix(middle[0], x, lo * 0.985), mix(middle[1], y, lo * 0.985)];
  });
}

const mirror = (outline: readonly V2[], z: number): V2[] =>
  (z > 0 ? outline : [...outline].reverse()).map(([x, y]): V2 => [x * z, y]);

/** An open eye: its white, its iris and pupil, its glints, its lashes. */
function openEye(z: number, eyes: RGB, lashes: RGB): BuiltNode[] {
  const opening = eyeOpening();
  const top = 0.5;
  const white = (_x: number, y: number): RGB =>
    lerp3(WHITE, [0.78, 0.8, 0.9], ramp(y, top - 0.06, top - 0.01));
  const [cx, cy] = [0.152, 0.432];
  const [rx, ry] = [0.057, 0.077];
  const irisOutline = within(ellipse(cx, cy, rx, ry, 48), opening, [cx, cy]);
  const deep = times(eyes, 0.3);
  const bright = lerp3(eyes, WHITE, 0.45);
  const iris = (x: number, y: number): RGB => {
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    const r = Math.hypot(dx, dy);
    // Dark above, bright below, a darker rim, faint spokes.
    let c = lerp3(deep, eyes, ramp(-dy, -0.55, 0.15));
    c = lerp3(c, bright, ramp(-dy, 0.25, 0.85) * ramp(r, 0.35, 0.7));
    c = lerp3(c, times(deep, 0.7), ramp(r, 0.8, 0.97));
    const spoke = 0.06 * Math.sin(Math.atan2(dy, dx) * 9) * ramp(r, 0.4, 0.8);
    return lerp3(c, WHITE, Math.max(0, spoke));
  };
  const pupil = within(ellipse(cx, cy + 0.004, 0.02, 0.031, 24), opening, [
    cx,
    cy,
  ]);
  // The upper lash line: thick, out past the corner and flicked up.
  const lashLine = stroke(
    [
      [0.07, 0.398],
      [0.095, 0.465],
      [0.15, 0.507],
      [0.205, 0.497],
      [0.245, 0.455],
      [0.27, 0.468],
    ],
    (t) =>
      0.004 +
      0.02 *
        Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.9) *
        (1 - ramp(t, 0.86, 1)),
    40,
  );
  const lowerLash = stroke(
    [
      [0.238, 0.445],
      [0.22, 0.39],
      [0.18, 0.362],
    ],
    (t) => 0.007 * (1 - t) + 0.0015,
    16,
  );
  const crease = stroke(
    [
      [0.11, 0.505],
      [0.16, 0.53],
      [0.215, 0.515],
    ],
    (t) => 0.005 * Math.sin(t * Math.PI),
    16,
  );
  const spikes = [0.8, 0.92].map((at) => {
    const base: V2 = [mix(0.2, 0.262, at), mix(0.5, 0.465, at)];
    return stroke(
      [base, [base[0] + 0.02, base[1] + 0.018]],
      (t) => 0.008 * (1 - t),
      8,
    );
  });
  const glints = [
    ellipse(cx - 0.02, cy + 0.03, 0.016, 0.021, 20, 0.3),
    ellipse(cx + 0.024, cy - 0.032, 0.0075, 0.0075, 12),
  ];
  const decal = (
    outline: V2[],
    lift: number,
    color: RGB | ((x: number, y: number) => RGB),
    step = 0,
  ) =>
    part(
      onFaceDrawing(
        mirror(outline.map(grow), z),
        lift,
        typeof color === "function"
          ? (x, y) => color(...shrink([x * z, y]))
          : color,
        step,
      ),
      WHITE,
      EYE_TOON,
    );
  return [
    decal(opening, LAYER.white, white, 0.012),
    decal(irisOutline, LAYER.iris, iris, 0.0075),
    decal(pupil, LAYER.pupil, times(deep, 0.45)),
    ...glints.map((glint) => decal(glint, LAYER.glint, WHITE)),
    decal(lashLine, LAYER.lash, lashes),
    decal(lowerLash, LAYER.lash, lashes),
    decal(crease, LAYER.brow, lerp3(lashes, [0.75, 0.55, 0.5], 0.5)),
    ...spikes.map((spike) => decal(spike, LAYER.lash, lashes)),
  ];
}

/** A closed eye: a lash line curving down (a blink), or up (glad). */
function closedEye(z: number, lashes: RGB, glad: boolean): BuiltNode[] {
  const line: V2[] = glad
    ? [
        [0.08, 0.42],
        [0.155, 0.465],
        [0.235, 0.425],
      ]
    : [
        [0.072, 0.43],
        [0.155, 0.405],
        [0.245, 0.44],
        [0.265, 0.452],
      ];
  return [
    part(
      onFaceDrawing(
        mirror(
          stroke(line, (t) => 0.004 + 0.012 * Math.sin(t * Math.PI), 24).map(
            grow,
          ),
          z,
        ),
        LAYER.lash,
        lashes,
      ),
      WHITE,
      EYE_TOON,
    ),
  ];
}

const EYE_TOON: Toon = {
  shade: [0.9, 0.86, 0.9],
  outline: 0,
  ink: [0, 0, 0],
  gloss: 0,
};

/** A brow: thicker inward, tapered outward. */
function brow(z: number, color: RGB): BuiltNode {
  const outline = stroke(
    [
      [0.07, 0.565],
      [0.15, 0.592],
      [0.235, 0.575],
    ],
    (t) => 0.004 + 0.011 * (1 - t) * Math.sin(Math.min(1, t * 3 + 0.25) * 1.4),
    20,
  );
  return part(
    onFaceDrawing(mirror(outline, z), LAYER.brow, color),
    WHITE,
    EYE_TOON,
  );
}

/** A mouth's shape, at the middle of the face. */
type MouthShape =
  | "line"
  | "smile"
  | "open"
  | "grin"
  | "small"
  | "frown"
  | "shout"
  | "a"
  | "i"
  | "u"
  | "e"
  | "o";

const MOUTH_Y = 0.165;

/** An open mouth: its dark inside, a tongue below and teeth above. */
function openMouth(
  half: number,
  top: number,
  bottom: number,
  options: { corners?: number; teeth?: number; tongue?: number } = {},
): BuiltNode[] {
  const corners = options.corners ?? 0;
  const outline: V2[] = [];
  const n = 36;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = mix(-half, half, t);
    const k = 1 - (2 * t - 1) ** 2;
    outline.push([x, top + corners * (2 * t - 1) ** 2 * 0.5 - 0.004 * k]);
  }
  for (let i = n - 1; i > 0; i--) {
    const t = i / n;
    const x = mix(-half, half, t);
    const k = Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
    outline.push([x, mix(top + corners * 0.5 * (2 * t - 1) ** 2, bottom, k)]);
  }
  const inside: RGB = [0.42, 0.1, 0.14];
  const parts: BuiltNode[] = [
    part(onFaceDrawing(outline, LAYER.mouth, inside, 0.008), WHITE, EYE_TOON),
  ];
  if (options.tongue)
    parts.push(
      part(
        onFaceDrawing(
          within(
            ellipse(
              0,
              bottom + (top - bottom) * 0.22,
              half * 0.62,
              (top - bottom) * options.tongue,
              24,
            ),
            outline,
            [0, (top + bottom) / 2],
          ),
          LAYER.mouthIn,
          [0.93, 0.48, 0.52],
        ),
        WHITE,
        EYE_TOON,
      ),
    );
  if (options.teeth) {
    const band: V2[] = within(
      [
        [-half, top + 0.01],
        [half, top + 0.01],
        [half * 0.9, top - options.teeth],
        [-half * 0.9, top - options.teeth],
      ],
      outline,
      [0, (top + bottom) / 2],
    );
    parts.push(
      part(onFaceDrawing(band, LAYER.mouthIn, WHITE), WHITE, EYE_TOON),
    );
  }
  return parts;
}

function mouthShape(shape: MouthShape): BuiltNode[] {
  const y = MOUTH_Y;
  const lip: RGB = [0.5, 0.18, 0.2];
  const line = (points: V2[], width: number): BuiltNode[] => [
    part(
      onFaceDrawing(
        stroke(
          points,
          (t) => width * (0.35 + 0.65 * Math.sin(t * Math.PI)),
          20,
        ),
        LAYER.mouth,
        lip,
      ),
      WHITE,
      EYE_TOON,
    ),
  ];
  switch (shape) {
    case "line":
      return line(
        [
          [-0.03, y],
          [0, y - 0.003],
          [0.03, y],
        ],
        0.008,
      );
    case "smile":
      return line(
        [
          [-0.05, y + 0.012],
          [-0.02, y - 0.006],
          [0.02, y - 0.006],
          [0.05, y + 0.012],
        ],
        0.009,
      );
    case "frown":
      return line(
        [
          [-0.035, y - 0.01],
          [0, y + 0.002],
          [0.035, y - 0.01],
        ],
        0.008,
      );
    case "open":
      return openMouth(0.05, y + 0.012, y - 0.06, {
        corners: 0.014,
        teeth: 0.012,
        tongue: 0.4,
      });
    case "grin": {
      const half = 0.062;
      const outline: V2[] = [];
      const n = 30;
      for (let i = 0; i <= n; i++) {
        const t = (i / n) * 2 - 1;
        outline.push([
          t * half,
          y + 0.014 + 0.012 * t * t - 0.006 * (1 - t * t),
        ]);
      }
      for (let i = n - 1; i > 0; i--) {
        const t = (i / n) * 2 - 1;
        outline.push([
          t * half,
          y - 0.036 * Math.sqrt(1 - t * t) + 0.012 * t * t,
        ]);
      }
      const gap = stroke(
        [
          [-half * 0.85, y - 0.006],
          [0, y - 0.012],
          [half * 0.85, y - 0.006],
        ],
        () => 0.0035,
        16,
      );
      return [
        part(
          onFaceDrawing(outline, LAYER.mouth, [0.45, 0.12, 0.15]),
          WHITE,
          EYE_TOON,
        ),
        part(
          onFaceDrawing(
            within(
              outline.map(([x, yy]): V2 => [
                x * 0.94,
                mix(y - 0.008, yy, 0.86),
              ]),
              outline,
              [0, y - 0.01],
            ),
            LAYER.mouthIn,
            WHITE,
            0.01,
          ),
          WHITE,
          EYE_TOON,
        ),
        part(
          onFaceDrawing(gap, LAYER.mouthIn + 0.001, [0.7, 0.62, 0.66]),
          WHITE,
          EYE_TOON,
        ),
      ];
    }
    case "small":
      return openMouth(0.018, y + 0.006, y - 0.032, { tongue: 0.3 });
    case "shout":
      return openMouth(0.036, y + 0.002, y - 0.05, {
        corners: -0.014,
        tongue: 0.4,
      });
    case "a":
      return openMouth(0.036, y + 0.012, y - 0.068, {
        teeth: 0.01,
        tongue: 0.4,
        corners: 0.006,
      });
    case "i":
      return openMouth(0.048, y + 0.01, y - 0.018, {
        teeth: 0.012,
        corners: 0.008,
      });
    case "u":
      return openMouth(0.016, y + 0.004, y - 0.026, {});
    case "e":
      return openMouth(0.042, y + 0.01, y - 0.042, {
        teeth: 0.011,
        tongue: 0.35,
        corners: 0.006,
      });
    case "o":
      return openMouth(0.026, y + 0.01, y - 0.058, { tongue: 0.35 });
  }
}

/** The mouth each expression has, at rest. */
const EXPRESSION_MOUTH: Record<AnimeExpression, MouthShape> = {
  calm: "line",
  smile: "smile",
  happy: "open",
  grin: "grin",
  surprised: "small",
  sad: "frown",
  angry: "shout",
};
const VOWEL_MOUTH: Record<Exclude<AnimeMouth, "rest">, MouthShape> = {
  n: "line",
  a: "a",
  i: "i",
  u: "u",
  e: "e",
  o: "o",
};

/** How each expression holds the eyes (their height), shows them glad
 *  (closed upward), and sets the brows (raised, and turned in). */
const EXPRESSION_EYES: Record<
  AnimeExpression,
  { open: number; glad: boolean; iris: number; raise: number; tilt: number }
> = {
  calm: { open: 1, glad: false, iris: 1, raise: 0, tilt: 0 },
  smile: { open: 0.9, glad: false, iris: 1, raise: 0.008, tilt: -0.02 },
  happy: { open: 1, glad: true, iris: 1, raise: 0.014, tilt: -0.03 },
  grin: { open: 0.86, glad: false, iris: 1, raise: 0.01, tilt: -0.02 },
  surprised: { open: 1.08, glad: false, iris: 0.82, raise: 0.03, tilt: 0 },
  sad: { open: 0.88, glad: false, iris: 1, raise: 0.006, tilt: 0.09 },
  angry: { open: 0.82, glad: false, iris: 1, raise: -0.012, tilt: -0.1 },
};

// ── The face's timeline ────────────────────────────────────────────────────

/** A value over time that changes in steps (each `ease` seconds long) and
 *  in ramps, as the keys of one size channel: times and values. */
function keysOf<T extends number | V3>(
  value: (time: number) => T,
  marks: readonly number[],
  duration: number,
): [number, T][] {
  const times = [
    ...new Set([0, duration, ...marks.filter((t) => t > 0 && t < duration)]),
  ].sort((a, b) => a - b);
  const keys: [number, T][] = times.map((t) => [t, value(t)]);
  const same = (a: T, b: T): boolean => JSON.stringify(a) === JSON.stringify(b);
  // Drop a key between two of the same value.
  return keys.filter(
    (key, i) =>
      i === 0 ||
      i === keys.length - 1 ||
      !same(key[1], at(keys, i - 1)[1]) ||
      !same(key[1], at(keys, i + 1)[1]),
  );
}

/** The blinks the face makes by itself: about every `every` seconds, each
 *  gap a little different, the same at every build. */
function autoBlinks(every: number, duration: number): number[] {
  if (!(every > 0)) return [];
  const out: number[] = [];
  let seed = 7;
  const next = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (
    let t = every * (0.4 + 0.3 * next());
    t < duration - 0.2;
    t += every * (0.6 + 0.8 * next())
  )
    out.push(t);
  return out;
}

const SHUT = 0.05; // seconds to close
const CLOSED = 0.07; // seconds shut
const OPEN = 0.08; // seconds to open
const SWITCH = 0.05; // seconds from one expression or mouth to the next
const HIDDEN = 0.001;

/** An `animate` holding parts, whose size follows `keys` (each key's one
 *  scale, or three). */
function animated(
  children: SceneNode[],
  keys: readonly (readonly [number, number | V3])[],
  extra: {
    position?: V3;
    positions?: readonly V3[];
    turns?: readonly number[];
  } = {},
): AnimateNode {
  const text = [
    "animate {",
    ...(extra.position && !extra.positions
      ? [`position ${extra.position.map(num).join(" ")}`]
      : []),
    ...keys.map(([time, size], i) => {
      const s = typeof size === "number" ? [size, size, size] : size;
      const at = extra.positions?.[i];
      const turn = extra.turns?.[i];
      return `key ${num(time)} size ${s.map(num).join(" ")}${at ? ` position ${at.map(num).join(" ")}` : ""}${turn === undefined ? "" : ` orientation 0 0 ${num(turn)}`}`;
    }),
    "}",
  ].join("\n");
  const node = parseShapeScript(text)[0] as AnimateNode;
  node.children.push(...children);
  return node;
}

const num = (value: number): string => {
  const text = value.toFixed(6);
  return text.includes(".") ? text.replace(/\.?0+$/, "") || "0" : text;
};

/** The face, as `animate` groups on the head: each part shown, hidden or
 *  squeezed by its keys. In head-bone units already (`toBone`). */
function face(
  plan: AnimeFacePlan,
  palette: AnimePalette,
  toBone: (p: V3) => V3,
  unit: number,
): SceneNode[] {
  const { duration } = plan;
  const lashes: RGB = lerp3(times(palette.hair, 0.25), [0.12, 0.06, 0.06], 0.6);
  const blinks = [...plan.blinks, ...autoBlinks(plan.every, duration)].sort(
    (a, b) => a - b,
  );
  const expressionAt = (t: number): AnimeExpression => {
    let name: AnimeExpression = "smile";
    for (const each of plan.expressions)
      if (each.time <= t + 1e-9) name = each.name;
    return name;
  };
  const mouthAt = (t: number): MouthShape => {
    let vowel: AnimeMouth = "rest";
    for (const each of plan.mouths)
      if (each.time <= t + 1e-9) vowel = each.name;
    return vowel === "rest"
      ? EXPRESSION_MOUTH[expressionAt(t)]
      : VOWEL_MOUTH[vowel];
  };
  /** How shut an eye is at a time: 0 open, 1 shut (a blink or a wink). */
  const shutAt = (t: number, winks: readonly number[]): number => {
    let most = 0;
    for (const b of blinks) {
      const k =
        t < b - SHUT || t > b + CLOSED + OPEN
          ? 0
          : t < b
            ? (t - (b - SHUT)) / SHUT
            : t <= b + CLOSED
              ? 1
              : 1 - (t - b - CLOSED) / OPEN;
      most = Math.max(most, k);
    }
    for (const w of winks) {
      const k =
        t < w - SHUT || t > w + 0.45 + OPEN
          ? 0
          : t < w
            ? (t - (w - SHUT)) / SHUT
            : t <= w + 0.45
              ? 2
              : 1 - (t - w - 0.45) / OPEN;
      most = Math.max(most, k);
    }
    return most;
  };
  const marks = (extra: number[]): number[] => {
    const out = [...extra];
    for (const b of blinks)
      out.push(b - SHUT, b, b + CLOSED, b + CLOSED + OPEN);
    for (const e of plan.expressions) out.push(e.time - SWITCH, e.time);
    for (const m of plan.mouths) out.push(m.time - SWITCH, m.time);
    return out;
  };
  // Where each part is drawn about: the eyes' middle, the mouth's.
  const place = (z: number, y: number): V3 => toBone(onFace(z, y, 0));
  const nodes: SceneNode[] = [];
  // Head units to the bone's, about the part's own middle.
  const scaled = (geometry: () => THREE.BufferGeometry, about: V3) => () =>
    scaledGeometry(geometry(), toBone, FACE_SOFT, about);
  const about = (parts: BuiltNode[], middle: V3): BuiltNode[] =>
    parts.map((each) => ({ ...each, geometry: scaled(each.geometry, middle) }));

  for (const [side, z] of SIDES) {
    const winks = plan.winks.filter((w) => w.side === side).map((w) => w.time);
    const windows = marks(
      winks.flatMap((w) => [w - SHUT, w, w + 0.45, w + 0.45 + OPEN]),
    );
    const middle = place(z * EYE_MIDDLE[0], EYE_MIDDLE[1] - 0.03);
    const eyeAt = (t: number) => EXPRESSION_EYES[expressionAt(t)];
    // Open: squeezed toward its lower lid as it shuts, and by expression.
    const openSize = (t: number): V3 => {
      const shut = Math.min(1, shutAt(t, winks));
      const e = eyeAt(t);
      if (e.glad || shut >= 1) return [HIDDEN, HIDDEN, HIDDEN];
      const k = e.open * (1 - 0.88 * shut);
      return [1, k, 1];
    };
    nodes.push(
      animated(
        about(openEye(z, palette.eyes, lashes), middle),
        keysOf(openSize, windows, duration),
        { position: middle },
      ),
    );
    // Shut for a blink; glad (closed upward) for a wink and for `happy`.
    const blinkShown = (t: number): number => {
      const s = shutAt(t, winks);
      return s >= 1 && s < 2 && !eyeAt(t).glad ? 1 : HIDDEN;
    };
    const gladShown = (t: number): number =>
      shutAt(t, winks) >= 2 || eyeAt(t).glad ? 1 : HIDDEN;
    nodes.push(
      animated(
        about(closedEye(z, lashes, false), middle),
        keysOf(blinkShown, windows, duration),
        {
          position: middle,
        },
      ),
      animated(
        about(closedEye(z, lashes, true), middle),
        keysOf(gladShown, windows, duration),
        {
          position: middle,
        },
      ),
    );
    // The brow: raised and turned by expression.
    const browMiddle = place(z * 0.15, 0.58);
    const browMarks = keysOf(
      (t) => {
        const e = eyeAt(t);
        return [e.raise, e.tilt, 0] as V3;
      },
      plan.expressions.flatMap((e) => [e.time - SWITCH, e.time]),
      duration,
    ).map(([t]) => t);
    const browSizes = browMarks.map((t) => [t, 1] as const);
    nodes.push(
      animated(about([brow(z, lashes)], browMiddle), browSizes, {
        position: browMiddle,
        positions: browMarks.map((t): V3 => {
          const e = eyeAt(t);
          return [browMiddle[0], browMiddle[1] + e.raise * unit, browMiddle[2]];
        }),
        turns: browMarks.map((t) => (-z * eyeAt(t).tilt) / Math.PI),
      }),
    );
  }
  // Blush, always.
  for (const [, z] of SIDES) {
    const middle: V2 = [z * 0.2, 0.31];
    const blush = (x: number, y: number): RGB => {
      const r = Math.hypot((x - middle[0]) / 0.06, (y - middle[1]) / 0.026);
      return lerp3([1, 0.62, 0.66], palette.skin, ramp(r, 0.2, 1));
    };
    nodes.push(
      part(
        () =>
          scaledGeometry(
            drawing(
              ellipse(middle[0], middle[1], 0.06, 0.026, 28),
              (x, y) => onFace(x, y, LAYER.blush),
              {
                step: 0.01,
                color: blush,
              },
            ),
            toBone,
            FACE_SOFT,
          ),
        WHITE,
        { ...EYE_TOON, shade: [0.8, 0.68, 0.74] },
      ),
    );
    // Three short strokes across each cheek.
    for (let i = 0; i < 3; i++) {
      const x0 = middle[0] - 0.03 + i * 0.022;
      const line = stroke(
        [
          [x0 + 0.004, middle[1] + 0.012],
          [x0 - 0.006, middle[1] - 0.012],
        ],
        (t) => 0.0045 * Math.sin(t * Math.PI),
        8,
      );
      nodes.push(
        part(
          () =>
            scaledGeometry(
              drawing(line, (x, y) => onFace(x, y, LAYER.blush + 0.0008)),
              toBone,
              FACE_SOFT,
            ),
          [0.94, 0.5, 0.55],
          { ...EYE_TOON, shade: [0.8, 0.68, 0.74] },
        ),
      );
    }
  }
  // A small nose: a shade under it.
  nodes.push(
    part(
      () =>
        scaledGeometry(
          drawing(
            stroke(
              [
                [0.004, 0.27],
                [0.014, 0.258],
              ],
              (t) => 0.007 * Math.sin(t * Math.PI),
              8,
            ),
            (x, y) => onFace(x, y, LAYER.blush),
          ),
          toBone,
          FACE_SOFT,
        ),
      lerp3(palette.skin, [0.75, 0.45, 0.45], 0.45),
      { ...EYE_TOON, shade: [0.8, 0.68, 0.74] },
    ),
  );
  // The mouths: the one for the moment shown, the others hidden.
  const mouthMiddle = place(0, MOUTH_Y - 0.02);
  const shapes = [
    ...new Set<MouthShape>([
      ...Object.values(EXPRESSION_MOUTH),
      ...Object.values(VOWEL_MOUTH),
    ]),
  ];
  const mouthMarks = marks([]);
  for (const shape of shapes) {
    const keys = keysOf(
      (t) => (mouthAt(t) === shape ? 1 : HIDDEN),
      mouthMarks,
      duration,
    );
    if (keys.every(([, value]) => value === HIDDEN)) continue;
    nodes.push(
      animated(about(mouthShape(shape), mouthMiddle), keys, {
        position: mouthMiddle,
      }),
    );
  }
  return nodes;
}

/** A geometry in head units moved to the head bone's (a uniform scale, so
 *  its normals stand). With `soft`, its normals are turned that far toward
 *  the head's middle's: the face is then lit as a ball is, with one clean
 *  edge of shadow and none along a cheek or a nose. */
function scaledGeometry(
  g: THREE.BufferGeometry,
  toBone: (p: V3) => V3,
  soft = 0,
  about: V3 = [0, 0, 0],
): THREE.BufferGeometry {
  g.computeVertexNormals();
  const pos = g.getAttribute("position");
  const normal = g.getAttribute("normal");
  const n = new THREE.Vector3();
  const out = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (soft > 0) {
      n.fromBufferAttribute(normal, i);
      out.set(x - HEAD_MIDDLE[0], (y - HEAD_MIDDLE[1]) * 0.8, z).normalize();
      n.lerp(out, soft).normalize();
      normal.setXYZ(i, n.x, n.y, n.z);
    }
    const p = toBone([x, y, z]);
    pos.setXYZ(i, p[0] - about[0], p[1] - about[1], p[2] - about[2]);
  }
  return g;
}

/** Where the face's normals are turned toward, in head units. */
const HEAD_MIDDLE: V3 = [-0.05, 0.52, 0];
/** How far the face's normals are turned toward it. */
const FACE_SOFT = 0.7;

// ── Hair ───────────────────────────────────────────────────────────────────

/** A place on the scalp `lift` off it, at a height and an angle. */
function scalp(y: number, angle: number, lift: number): V3 {
  const p = headAt(clamp(y, 0, 1), angle);
  const n = headNormal(clamp(y, 0.02, 0.985), angle);
  return [p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift];
}

/** How low the hair comes round the head: under the bangs in front, over
 *  the temples, down the nape. */
const hairline = (angle: number): number => {
  const c = Math.cos(angle);
  return c > 0 ? mix(0.5, 0.72, c ** 1.4) : mix(0.5, 0.1, (-c) ** 1.1);
};

function hairCap(): THREE.BufferGeometry {
  const rows = 40;
  const cols = 80;
  const lift = 0.05;
  return rings(
    rows + 3,
    cols,
    (r, c) => {
      const angle = (c / cols) * TAU;
      const low = hairline(angle);
      if (r <= rows) {
        const s = Math.max(0.015, r / rows);
        const y = mix(1, low, s ** 1.15);
        return scalp(y, angle, lift * (1 - 0.35 * s ** 3));
      }
      // Its edge turns in to the scalp.
      const k = r - rows;
      const y = low + k * 0.025;
      return scalp(y, angle, lift * 0.65 * (1 - k / 3) + 0.002);
    },
    { start: scalp(1, 0, lift) },
  );
}

/** A lock of hair: a flat clump along `path` (head units), `width` and
 *  `thick` at its widest, narrowing to a point at its end. */
function lock(
  path: readonly V3[],
  width: number,
  thick: number,
  options: { root?: number; up?: V3; bend?: number } = {},
): THREE.BufferGeometry {
  const root = options.root ?? 0.25;
  const shape = (t: number): number =>
    t < root
      ? 0.55 + 0.45 * smooth(t / root)
      : (1 - smooth((t - root) / (1 - root))) ** 0.75;
  return sweep(
    path,
    (t, angle) => {
      const w = width * 0.5 * shape(t);
      const h = thick * 0.5 * Math.max(0.18, shape(t));
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      // A lens: thick along the normal, wide across; a ridge down its back.
      const r = 1 / Math.sqrt((c / h) ** 2 + (s / Math.max(w, 1e-4)) ** 2);
      return r * (1 + 0.12 * Math.max(0, c) * Math.cos(s * Math.PI));
    },
    { rows: 28, cols: 14, up: options.up ?? [1, 0, 0], round: [0.6, 0] },
  );
}

function bangs(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const u = (i / (count - 1)) * 2 - 1; // -1 … 1 across the brow
    const angle = u * 1.0;
    const end =
      0.555 -
      0.03 * Math.abs(u) ** 1.6 -
      0.12 * Math.max(0, Math.abs(u) - 0.7) +
      0.022 * Math.sin(i * 2.7);
    const lift = 0.05 + 0.014 * (i % 2);
    const pts: V3[] = [];
    for (const s of [0, 0.3, 0.55, 0.78, 1]) {
      const y = mix(0.97, end, s);
      const a = mix(angle * 0.4, angle * (1 + 0.03 * s), smooth(s * 1.2));
      const p = scalp(y, a, lift + 0.028 * s * s);
      pts.push(p);
    }
    const n = headNormal(0.8, angle);
    out.push(lock(pts, 0.23 - 0.04 * Math.abs(u), 0.07, { up: n, root: 0.45 }));
  }
  return out;
}

function sideLocks(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const [, z] of SIDES)
    for (const [angle, length, width] of [
      [1.2, -0.42, 0.13],
      [1.42, -0.3, 0.12],
      [1.62, -0.12, 0.12],
    ] as const) {
      const a = angle * z;
      const pts: V3[] = [
        scalp(0.86, a * 0.8, 0.05),
        scalp(0.6, a, 0.052),
        scalp(0.36, a, 0.05),
      ];
      const last = at(pts, 2);
      pts.push(
        [last[0] + 0.01, 0.12, last[2] + z * 0.025],
        [last[0] + 0.02, length * 0.5 + 0.04, last[2] + z * 0.035],
        [last[0] + 0.035, length, last[2] + z * 0.02],
      );
      out.push(
        lock(pts, width, 0.05, {
          up: [Math.cos(a), 0, Math.sin(a)],
          root: 0.2,
        }),
      );
    }
  return out;
}

function backLocks(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + (i / 8 - 0.5) * 2.4;
    const end = 0.02 - 0.06 * Math.cos((i / 8 - 0.5) * Math.PI);
    const pts: V3[] = [
      scalp(0.75, a, 0.05),
      scalp(0.45, a, 0.055),
      scalp(0.2, a, 0.05),
    ];
    const last = at(pts, 2);
    pts.push([last[0] * 1.02, end, last[2] * 1.02]);
    out.push(
      lock(pts, 0.2, 0.05, { up: [Math.cos(a), 0, Math.sin(a)], root: 0.3 }),
    );
  }
  return out;
}

/** The glossy band round the crown: a jagged ring, lighter than the hair. */
function shine(): THREE.BufferGeometry {
  const cols = 144;
  return rings(
    2,
    cols,
    (r, c) => {
      const angle = (c / cols) * TAU;
      // A band whose lower edge comes down in long points, one a lock.
      const tooth = Math.abs(Math.sin(angle * 9)) ** 4;
      const y =
        0.8 + 0.015 * Math.sin(angle * 2) + (r === 0 ? 0.035 : -0.045 * tooth);
      return scalp(y, angle, 0.05 + 0.0035);
    },
    { flip: true },
  );
}

/** A twin tail: clumps twisted round the line of its bones, each tapering
 *  to its own point. In the skeleton's space. */
function twinTail(
  line: readonly V3[],
  unit: number,
  z: number,
): THREE.BufferGeometry {
  const path = along(line, 24);
  const clumps = 7;
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < clumps; k++) {
    const phase = (k / clumps) * TAU;
    const reach = 0.78 + (0.22 * ((k * 5) % clumps)) / clumps;
    const pts: V3[] = [];
    const n = 12;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * reach;
      const point = at(path, Math.round(t * (path.length - 1)));
      const spread =
        unit *
        (0.02 +
          0.075 *
            Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.6) *
            (1 - 0.5 * t));
      const twist = phase + t * 1.6 * z;
      pts.push([
        point.x + Math.cos(twist) * spread * 0.85,
        point.y,
        point.z + Math.sin(twist) * spread,
      ]);
    }
    parts.push(
      sweep(
        pts,
        (t, angle) => {
          const w =
            unit *
            0.13 *
            (t < 0.15
              ? 0.6 + (0.4 * t) / 0.15
              : (1 - smooth((t - 0.15) / 0.85)) ** 0.8);
          const h = w * 0.62;
          const c = Math.cos(angle);
          const s = Math.sin(angle);
          return (
            1 /
            Math.sqrt(
              (c / Math.max(h, 1e-5)) ** 2 + (s / Math.max(w, 1e-5)) ** 2,
            )
          );
        },
        {
          rows: 30,
          cols: 12,
          up: [Math.cos(phase), 0, Math.sin(phase)],
          round: [0.8, 0],
        },
      ),
    );
  }
  return merged(parts);
}

// ── Body ───────────────────────────────────────────────────────────────────

/** A ring stack up the body: `at(y)` the oval at each height. */
function body(
  ys: readonly number[],
  ring: (y: number) => {
    front: number;
    back: number;
    side: number;
    n?: number;
    x?: number;
  },
  options: {
    cols?: number;
    lift?: number;
    start?: boolean;
    end?: boolean;
    color?: (y: number, angle: number) => RGB;
  } = {},
): THREE.BufferGeometry {
  const cols = options.cols ?? 48;
  const lift = options.lift ?? 0;
  const point = (r: number, c: number): V3 => {
    const y = at(ys, r);
    const { front, back, side, n, x } = ring(y);
    const angle = (c / cols) * TAU;
    const [px, pz] = oval(
      angle,
      front + lift,
      back + lift,
      side + lift,
      n ?? 2,
    );
    return [px + (x ?? 0), y, pz];
  };
  const bottom = at(ys, 0);
  const top = at(ys, ys.length - 1);
  const first = ring(bottom);
  const last = ring(top);
  const color = options.color;
  return rings(ys.length, cols, point, {
    ...(options.start
      ? { start: [first.x ?? 0, bottom - 0.004, 0] as V3 }
      : {}),
    ...(options.end ? { end: [last.x ?? 0, top + 0.004, 0] as V3 } : {}),
    ...(color
      ? {
          color: (r: number, c: number) => color(at(ys, r), (c / cols) * TAU),
        }
      : {}),
  });
}

const steps = (from: number, to: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => mix(from, to, i / (count - 1)));

/** Everything an anime rig is drawn as: its `skinned` blocks, its
 *  `attach`es and its `sway`s. */
export function animeShapes(
  layout: RigLayout,
  palette: AnimePalette,
  bare: ReadonlySet<string>,
  plan: AnimeFacePlan,
  /** Whether the tails and skirt swing: not for a motion that ends away from
   *  where it began (a walk, a dance that travels), which jumps back as it
   *  loops and would kick them every time round. */
  swing = true,
): SceneNode[] {
  built = 0;
  const joints = new Map(layout.bones.map(({ name, at }) => [name, at]));
  const J = (name: string): V3 => joints.get(name) ?? [0, 0, 0];
  const S = layout.scale;
  const { width: W } = layout.proportions;
  const head = J("head");
  const crown = layout.tips["head"] ?? head;
  const unit = (crown[1] - head[1]) / (1 - HEAD_PIVOT[1]);
  /** Head units to the head bone's own space. */
  const toBone = ([x, y, z]: V3): V3 => [
    (x - HEAD_PIVOT[0]) * unit,
    (y - HEAD_PIVOT[1]) * unit,
    z * unit,
  ];
  const headSpace = (g: THREE.BufferGeometry): THREE.BufferGeometry =>
    scaledGeometry(g, toBone);
  const all = bare.size === layout.bones.length;
  const shown = (bone: string): boolean => !all && !bare.has(bone);

  const skin = palette.skin;
  const skinToon = toonFor(skin, { shade: [0.9, 0.72, 0.74] });
  const hairToon = toonFor(palette.hair, {
    shade: lerp3([0.78, 0.6, 0.62], times(palette.hair, 0.8), 0.3),
    gloss: 0.35,
  });
  const cloth = palette.outfit;
  const clothToon = toonFor(cloth);
  const shinyToon = toonFor(cloth, { gloss: 0.12 });
  const metalToon = toonFor(palette.accent, {
    shade: [0.55, 0.5, 0.5],
    gloss: 1.2,
  });
  const darkHair = lerp3(palette.hair, [0.3, 0.16, 0.12], 0.5);

  const nodes: SceneNode[] = [];
  const skinned = (bones: readonly string[], parts: BuiltNode[]): void => {
    if (parts.length === 0) return;
    const line: SkinLineNode = {
      type: "skinLine",
      kind: "bones",
      line: 0,
      name: bones.map((value) => ({ type: "string", value })),
    };
    // (The rig's line, put on it by the converter, keeps it quiet when the
    // rig does not move, as a rig's own skins are.)
    const node: SkinnedNode = {
      type: "skinned",
      line: 0,
      children: [line, ...parts],
    };
    nodes.push(node);
  };
  const attach = (bone: string, children: SceneNode[]): void => {
    if (children.length === 0 || !shown(bone)) return;
    const node: AttachNode = {
      type: "attach",
      name: [{ type: "string", value: bone }],
      children,
    };
    nodes.push(node);
  };

  // ── The torso, the neck, the shoulders ──
  const hipY = J("hips")[1];
  const waistY = J("spine")[1];
  const chestY = J("chest")[1];
  const neckY = J("neck")[1];
  const torso = (y: number) => {
    const t = (y - hipY) / (neckY - hipY);
    const k = W * S;
    return {
      side:
        k *
        curve([
          [-0.16, 0.06],
          [-0.1, 0.12],
          [-0.03, 0.152],
          [0.06, 0.15],
          [0.2, 0.112],
          [0.3, 0.104],
          [0.48, 0.118],
          [0.62, 0.128],
          [0.78, 0.14],
          [0.9, 0.15],
          [0.96, 0.13],
          [1.0, 0.075],
          [1.04, 0.04],
          [1.2, 0.038],
        ])(t),
      front:
        k *
        curve([
          [-0.16, 0.03],
          [-0.03, 0.082],
          [0.2, 0.07],
          [0.4, 0.07],
          [0.55, 0.082],
          [0.66, 0.108],
          [0.74, 0.1],
          [0.88, 0.08],
          [1.0, 0.048],
          [1.04, 0.035],
          [1.2, 0.034],
        ])(t),
      back:
        k *
        curve([
          [-0.16, 0.04],
          [-0.05, 0.1],
          [0.12, 0.085],
          [0.3, 0.064],
          [0.55, 0.075],
          [0.78, 0.082],
          [0.9, 0.076],
          [1.0, 0.05],
          [1.04, 0.035],
          [1.2, 0.034],
        ])(t),
      n: t > 0.95 ? 2 : 2.15,
      x:
        k *
        curve([
          [0, 0],
          [0.6, 0.004],
          [1, -0.006],
          [1.2, 0.0],
        ])(t),
    };
  };
  const torsoYs = steps(
    hipY - 0.16 * (neckY - hipY),
    neckY + 0.12 * (neckY - hipY),
    44,
  );
  const neckTop = head[1] + 0.02 * S;
  const skinParts: BuiltNode[] = [
    part(() => body(torsoYs, torso, { start: true }), skin, skinToon),
    part(
      () =>
        sweep(
          [
            [0, neckY - 0.03 * S, 0],
            [0.004 * S, (neckY + neckTop) / 2, 0],
            [0.012 * S, neckTop, 0],
          ],
          (t) => S * (0.028 + 0.01 * (1 - smooth(t * 2.5))) * Math.sqrt(W),
          { rows: 10, cols: 20, up: [1, 0, 0] },
        ),
      skin,
      skinToon,
    ),
  ];

  // ── Arms, hands and gloves ──
  for (const [side, z] of SIDES) {
    const upper = J(`upper arm ${side}`);
    const elbow = J(`forearm ${side}`);
    const wrist = J(`hand ${side}`);
    const into: V3 = [upper[0], upper[1] + 0.012 * S, upper[2] - z * 0.035 * S];
    const armPath: V3[] = [into, upper, elbow, wrist];
    const armRadius = (t: number, angle: number): number => {
      const r = curve([
        [0, 0.042],
        [0.12, 0.041],
        [0.32, 0.036],
        [0.52, 0.0275],
        [0.6, 0.0285],
        [0.68, 0.03],
        [0.85, 0.024],
        [1, 0.0195],
      ])(t);
      // A little flatter side to side at the forearm.
      return (
        S *
        Math.sqrt(W) *
        r *
        (1 - 0.1 * ramp(t, 0.55, 0.8) * Math.sin(angle) ** 2)
      );
    };
    const arm =
      (from: number, to: number, grow: number, flare = 0) =>
      () =>
        sweep(
          armPath,
          (t, angle) => {
            const u = mix(from, to, t);
            return (
              armRadius(u, angle) +
              grow * S +
              flare * S * ramp(t, 0, 0.12) * (1 - ramp(t, 0, 0.12)) * 0
            );
          },
          { rows: 40, cols: 20, up: [1, 0, 0], round: [0.4, 0.5] },
        );
    // Each arm follows its own bones alone, so a hand at the hip takes
    // nothing from the hips or the thigh.
    skinned(
      ["chest", `upper arm ${side}`, `forearm ${side}`, `hand ${side}`],
      [part(arm(0, 1, 0), skin, skinToon)],
    );
    // The glove: the forearm from below its middle, and the hand.
    const frame = handFrame(elbow, wrist, z);
    const gloveFrom: V3 = [
      mix(elbow[0], wrist[0], 0.38),
      mix(elbow[1], wrist[1], 0.38),
      mix(elbow[2], wrist[2], 0.38),
    ];
    const gloveParts: BuiltNode[] = [
      part(
        () =>
          sweep(
            [
              gloveFrom,
              wrist,
              [
                wrist[0] + frame.along[0] * 0.02 * S,
                wrist[1] + frame.along[1] * 0.02 * S,
                wrist[2] + frame.along[2] * 0.02 * S,
              ],
            ],
            (t, angle) => {
              const u = mix(0.76, 1.04, t);
              const cuff = 0.006 * (1 - smooth(t / 0.18));
              return armRadius(Math.min(1, u), angle) + (0.0028 + cuff) * S;
            },
            { rows: 18, cols: 20, up: [1, 0, 0], round: [0, 0.3] },
          ),
        cloth,
        clothToon,
      ),
    ];
    // The palm, and each finger along its two bones.
    const size = ANIME_HAND * layout.proportions.arms * S;
    const at = (base: V3, dir: V3, k: number): V3 => [
      base[0] + dir[0] * k,
      base[1] + dir[1] * k,
      base[2] + dir[2] * k,
    ];
    gloveParts.push(
      part(
        () =>
          sweep(
            [
              at(wrist, frame.along, -0.01 * S),
              at(wrist, frame.along, 0.2 * size),
              at(wrist, frame.along, 0.43 * size),
            ],
            (t, angle) => {
              const wide =
                size * mix(0.13, 0.19, smooth(t * 1.4)) * (1 - 0.1 * t);
              const thick = size * mix(0.07, 0.055, t);
              const c = Math.cos(angle);
              const s = Math.sin(angle);
              return 1 / Math.sqrt((c / thick) ** 2 + (s / wide) ** 2);
            },
            {
              rows: 12,
              cols: 18,
              up: frame.palm,
              round: [0.2, 0.5],
              shift: (t) => [
                0,
                size * 0.03 * z * 0 + size * 0.02 * Math.sin(t * Math.PI) * 0,
              ],
            },
          ),
        cloth,
        clothToon,
      ),
    );
    for (const finger of FINGERS) {
      const first = J(`${finger.name} ${side} 1`);
      const second = J(`${finger.name} ${side} 2`);
      const tip = layout.tips[`${finger.name} ${side} 2`] ?? second;
      const thumb = finger.name === "thumb";
      const back: V3 = at(
        first,
        [first[0] - second[0], first[1] - second[1], first[2] - second[2]],
        thumb ? 0.6 : 0.35,
      );
      gloveParts.push(
        part(
          () =>
            sweep(
              [back, first, second, tip],
              (t) =>
                size *
                (thumb ? 0.068 : 0.058) *
                (1 - 0.25 * t) *
                (finger.name === "little" ? 0.88 : 1),
              { rows: 14, cols: 12, up: frame.palm, round: [0.6, 0.9] },
            ),
          cloth,
          clothToon,
        ),
      );
    }
    skinned(
      [
        `forearm ${side}`,
        `hand ${side}`,
        ...FINGERS.map((f) => `${f.name} ${side} 2`),
      ],
      gloveParts.map((p) => ({ ...p, toon: clothToon })),
    );
    // The puffed sleeve over the shoulder, gathered at its hem.
    const sleevePath: V3[] = [
      [upper[0], upper[1] + 0.02 * S, upper[2] - z * 0.012 * S],
      upper,
      at(
        upper,
        [elbow[0] - upper[0], elbow[1] - upper[1], elbow[2] - upper[2]],
        0.42,
      ),
    ];
    skinned(
      ["chest", `upper arm ${side}`, `forearm ${side}`],
      [
        part(
          () =>
            sweep(
              sleevePath,
              (t, angle) => {
                const puff = Math.sin(Math.min(1, t * 1.05) * Math.PI) ** 0.7;
                const ruffle = 0.004 * Math.sin(angle * 9) * ramp(t, 0.8, 1);
                return (
                  S *
                  (0.044 +
                    0.026 * puff +
                    ruffle +
                    0.006 * Math.cos(angle * 7) * puff * 0.4)
                );
              },
              { rows: 22, cols: 36, up: [1, 0, 0], round: [0.5, 0.25] },
            ),
          cloth,
          clothToon,
        ),
      ],
    );
  }
  skinned(["hips", "spine", "chest", "neck", "head"], skinParts);

  // ── Legs, shorts and boots ──
  for (const [side] of SIDES) {
    const hip = J(`thigh ${side}`);
    const knee = J(`shin ${side}`);
    const ankle = J(`foot ${side}`);
    const top: V3 = [hip[0], hip[1] + 0.05 * S, hip[2] * 0.7];
    const legPath: V3[] = [top, hip, knee, ankle];
    const legRadius = (t: number, angle: number): number => {
      const r = curve([
        [0, 0.07],
        [0.1, 0.073],
        [0.25, 0.064],
        [0.42, 0.052],
        [0.52, 0.0445],
        [0.58, 0.0435],
        [0.67, 0.047],
        [0.78, 0.04],
        [0.92, 0.029],
        [1, 0.027],
      ])(t);
      const calf =
        1 +
        0.16 *
          Math.max(0, -Math.cos(angle)) *
          Math.exp(-(((t - 0.67) / 0.08) ** 2));
      return S * Math.sqrt(W) * r * calf;
    };
    // (The leg path's share at the knee.)
    skinned(
      ["hips", `thigh ${side}`, `shin ${side}`, `foot ${side}`],
      [
        part(
          () =>
            sweep(legPath, legRadius, {
              rows: 48,
              cols: 24,
              up: [1, 0, 0],
              round: [0, 0.5],
            }),
          skin,
          skinToon,
        ),
        // A tall boot, from above the knee, with a cuff.
        part(
          () =>
            sweep(
              legPath.slice(1),
              (t, angle) => {
                const u = mix(0.06, 1, t);
                const leg = legRadius(clamp(u * 1.0 + 0.0), angle);
                const cuff = ramp(t, 0.36, 0.33) * 0.007 * S;
                return leg + 0.0045 * S + cuff;
              },
              {
                rows: 40,
                cols: 24,
                up: [1, 0, 0],
                round: [0, 0.4],
              },
            ),
          cloth,
          shinyToon,
        ),
        // Shorts, under the skirt.
        part(
          () =>
            sweep(
              [
                top,
                hip,
                [
                  mix(hip[0], knee[0], 0.15),
                  mix(hip[1], knee[1], 0.15),
                  mix(hip[2], knee[2], 0.15),
                ],
              ],
              (t, angle) => legRadius(t * 0.4, angle) + 0.004 * S,
              { rows: 10, cols: 24, up: [1, 0, 0], round: [0, 0] },
            ),
          cloth,
          clothToon,
        ),
      ],
    );
  }
  // The boot from the ankle down cut away: a boot's foot, on its bone.
  for (const [side] of SIDES) {
    const ankle = J(`foot ${side}`);
    const ground = -ankle[1];
    const foot = () =>
      sweep(
        [
          [-0.045 * S, ground + 0.045 * S, 0],
          [0.0, ground + 0.05 * S, 0],
          [0.07 * S, ground + 0.04 * S, 0],
          [0.15 * S, ground + 0.026 * S, 0],
        ],
        (t, angle) => {
          const wide =
            S *
            mix(0.03, 0.036, smooth(t * 2)) *
            (1 - 0.45 * smooth((t - 0.6) / 0.4));
          const tall = S * mix(0.045, 0.024, smooth(t));
          const c = Math.cos(angle);
          const s = Math.sin(angle);
          const r = 1 / Math.sqrt((c / tall) ** 2 + (s / wide) ** 2);
          return c < 0 ? Math.min(r, tall * 1.0) : r;
        },
        { rows: 16, cols: 20, up: [0, 1, 0], round: [0.6, 0.8] },
      );
    const sole = () =>
      body(
        steps(ground + 0.0, ground + 0.012 * S, 3),
        () => ({
          front: 0.158 * S,
          back: 0.058 * S,
          side: 0.033 * S,
          n: 2.6,
          x: 0.055 * S,
        }),
        { start: true, end: true, cols: 40 },
      );
    attach(`foot ${side}`, [
      part(foot, cloth, shinyToon),
      part(sole, lerp3(cloth, [0.35, 0.33, 0.35], 0.15), clothToon),
      // A heel.
      part(
        () =>
          body(
            steps(ground, ground + 0.035 * S, 4),
            (y) => ({
              front: 0.022 * S,
              back: 0.022 * S,
              side: 0.022 * S - (y - ground) * 0.1,
              n: 3,
              x: -0.035 * S,
            }),
            { start: true, end: true, cols: 20 },
          ),
        lerp3(cloth, [0.35, 0.33, 0.35], 0.15),
        clothToon,
      ),
    ]);
  }

  // ── The dress ──
  const neckline = chestY + 0.6 * (neckY - chestY) * 0.6;
  const bodiceYs = steps(hipY - 0.02 * S, neckline, 28);
  const dressParts: BuiltNode[] = [
    part(
      () => body(bodiceYs, torso, { lift: 0.005 * S, cols: 56 }),
      cloth,
      clothToon,
    ),
    // The frill round the neckline and across the arms.
    part(
      () => {
        const cols = 140;
        const t0 = (neckline - hipY) / (neckY - hipY);
        void t0;
        return rings(
          5,
          cols,
          (r, c) => {
            const angle = (c / cols) * TAU;
            const ring = torso(neckline);
            const wave = Math.sin(angle * 26) * 0.5 + 0.5;
            const out =
              at([0.004, 0.012, 0.02 + 0.006 * wave, 0.014, 0.006], r) * S;
            const down =
              at([0.004, 0.006, -0.026 - 0.006 * wave, -0.022, -0.004], r) * S;
            const [x, zz] = oval(
              angle,
              ring.front + out + 0.005 * S,
              ring.back + out + 0.005 * S,
              ring.side + out + 0.012 * S,
              ring.n ?? 2,
            );
            return [x + (ring.x ?? 0), neckline + down + 0.006 * S, zz];
          },
          { solid: true },
        );
      },
      cloth,
      clothToon,
    ),
    // The corset over the waist, and the belt.
    part(
      () =>
        body(steps(waistY - 0.035 * S, chestY - 0.005 * S, 12), torso, {
          lift: 0.011 * S,
          cols: 56,
          color: (_y, angle) => {
            // Its seams: darker lines down it.
            const seam = Math.abs(Math.sin(angle * 4)) < 0.08 ? 0.7 : 1;
            return [seam, seam, seam];
          },
        }),
      lerp3(cloth, WHITE, 0.04),
      shinyToon,
    ),
    part(
      () =>
        body(steps(waistY - 0.05 * S, waistY - 0.022 * S, 4), torso, {
          lift: 0.016 * S,
          cols: 56,
        }),
      times(cloth, 0.8),
      shinyToon,
    ),
  ];
  // The lacing down the corset's front, and its eyelets.
  const front = (y: number) => torso(y).front + 0.012 * S;
  const lacing: BuiltNode[] = [];
  const eyelets: THREE.BufferGeometry[] = [];
  const laces: THREE.BufferGeometry[] = [];
  const lacingYs = steps(waistY - 0.015 * S, chestY - 0.02 * S, 5);
  lacingYs.forEach((y, i) => {
    for (const z of [-1, 1]) {
      const zz = z * 0.018 * S;
      eyelets.push(
        sweep(
          ellipse(0, 0, 0.0042 * S, 0.0042 * S, 12)
            .map(([a, b]): V3 => [front(y) + 0.0015 * S, y + b, zz + a])
            .concat([[front(y) + 0.0015 * S, y, zz + 0.0042 * S]]),
          () => 0.0013 * S,
          { rows: 13, cols: 6, up: [1, 0, 0] },
        ),
      );
    }
    const next = lacingYs[i + 1];
    if (next !== undefined)
      for (const z of [-1, 1])
        laces.push(
          sweep(
            [
              [front(y) + 0.002 * S, y, -z * 0.018 * S],
              [front((y + next) / 2) + 0.004 * S, (y + next) / 2, 0],
              [front(next) + 0.002 * S, next, z * 0.018 * S],
            ],
            () => 0.0016 * S,
            { rows: 8, cols: 6, up: [1, 0, 0], round: [0.5, 0.5] },
          ),
        );
  });
  lacing.push(
    part(() => merged(eyelets), palette.accent, metalToon),
    part(
      () => merged(laces),
      times(cloth, 0.55),
      toonFor(cloth, { outline: 0 }),
    ),
  );
  // The buckle: a frame at the front of the belt.
  const buckleY = waistY - 0.036 * S;
  const buckleX = torso(buckleY).front + 0.018 * S;
  lacing.push(
    part(
      () =>
        sweep(
          [
            [buckleX, buckleY - 0.013 * S, -0.02 * S],
            [buckleX, buckleY - 0.013 * S, 0.02 * S],
            [buckleX, buckleY + 0.013 * S, 0.02 * S],
            [buckleX, buckleY + 0.013 * S, -0.02 * S],
            [buckleX, buckleY - 0.013 * S, -0.02 * S],
          ],
          () => 0.0028 * S,
          { rows: 40, cols: 8, up: [1, 0, 0] },
        ),
      palette.accent,
      metalToon,
    ),
  );
  skinned(["hips", "spine", "chest"], [...dressParts, ...lacing]);

  // The skirt: pleats that flare from the waist, over its strands.
  const skirtTop = J("skirt 1")[1];
  const skirtHem = J("skirt 1 tip")[1];
  skinned(
    [
      "hips",
      ...Array.from({ length: SKIRT_STRANDS }, (_, i) => `skirt ${i + 1} tip`),
    ],
    [
      part(
        () => {
          const cols = 24 * 8;
          const rows = 16;
          const pleat = (angle: number): number => {
            const u = ((angle / TAU) * 24) % 1;
            return Math.abs(u - 0.5) * 2; // a fold every 1/24
          };
          const outer = (r: number, c: number): V3 => {
            const t = r / (rows - 1);
            const y = mix(skirtTop + 0.005 * S, skirtHem, t);
            const angle = (c / cols) * TAU;
            const base = torso(skirtTop);
            const flare = mix(1, 1.85, t ** 0.9);
            const fold = 1 + (0.012 + 0.06 * t) * (pleat(angle) - 0.5);
            const [x, z] = oval(
              angle,
              (base.front + 0.02 * S) * flare * fold,
              (base.back + 0.024 * S) * flare * fold,
              (base.side + 0.014 * S) * flare * fold,
              2,
            );
            return [x, y, z];
          };
          return rings(
            rows * 2 + 1,
            cols,
            (r, c) => {
              if (r < rows) return outer(r, c);
              if (r === rows) {
                const p = outer(rows - 1, c);
                return [p[0] * 0.985, p[1] - 0.004 * S, p[2] * 0.985];
              }
              const p = outer(rows * 2 - r, c);
              return [p[0] * 0.96, p[1], p[2] * 0.96];
            },
            { solid: true },
          );
        },
        cloth,
        clothToon,
      ),
    ],
  );

  // ── The head ──
  const choker = (): THREE.BufferGeometry => {
    const y = neckY + 0.7 * (neckTop - neckY);
    const r0 = 0.031 * S * Math.sqrt(W);
    return rings(
      6,
      48,
      (r, c) => {
        const angle = (c / 48) * TAU;
        const lace =
          r >= 4 ? 0.005 * S * (0.5 + 0.5 * Math.cos(angle * 16)) : 0;
        const ys = [0.012, 0.013, 0.0, -0.012, -0.014, -0.015];
        const out = [0, 0.0035, 0.004, 0.0035, 0.002, 0];
        return [
          Math.cos(angle) * (r0 + at(out, r) * S) + 0.005 * S,
          y + at(ys, r) * S - lace,
          Math.sin(angle) * (r0 + at(out, r) * S),
        ];
      },
      { solid: true },
    );
  };
  attach(
    "neck",
    [part(choker, cloth, clothToon)].map((p) => ({
      ...p,
      geometry: shiftTo(p.geometry, J("neck")),
    })),
  );

  if (shown("head")) {
    const headParts: SceneNode[] = [
      part(
        () => scaledGeometry(headGeometry(), toBone, FACE_SOFT),
        skin,
        skinToon,
      ),
      part(() => headSpace(hairCap()), palette.hair, hairToon),
      part(() => headSpace(merged(bangs())), palette.hair, hairToon),
      part(() => headSpace(merged(sideLocks())), palette.hair, hairToon),
      part(() => headSpace(merged(backLocks())), palette.hair, hairToon),
      part(
        () => headSpace(shine()),
        lerp3(palette.hair, WHITE, 0.55),
        toonFor(palette.hair, { outline: 0 }),
      ),
      ...face(plan, palette, toBone, unit),
    ];
    // The scrunchies that tie the tails, each with a bow.
    for (const [side] of SIDES) {
      const root = J(`twin tail ${side} 1`);
      const next = J(`twin tail ${side} 2`);
      const axis = new THREE.Vector3(
        next[0] - root[0],
        next[1] - root[1],
        next[2] - root[2],
      ).normalize();
      const local = (p: V3): V3 => [
        p[0] - head[0],
        p[1] - head[1],
        p[2] - head[2],
      ];
      const centre = local(root);
      const scrunchie = () => {
        const q = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          axis,
        );
        const g = rings(
          11,
          48,
          (r, c) => {
            const a = (c / 48) * TAU;
            const b = (r / 10) * TAU;
            const R = 0.03 * S + 0.004 * S * Math.sin(a * 10);
            const tube = 0.014 * S;
            const p = new THREE.Vector3(
              Math.cos(a) * (R + tube * Math.cos(b)),
              tube * Math.sin(b),
              Math.sin(a) * (R + tube * Math.cos(b)),
            ).applyQuaternion(q);
            return [p.x + centre[0], p.y + centre[1], p.z + centre[2]];
          },
          { solid: true },
        );
        return g;
      };
      headParts.push(part(scrunchie, cloth, clothToon));
      headParts.push(part(() => bow(centre, axis, S), cloth, clothToon));
    }
    attach("head", headParts);
  }

  // ── The twin tails: their own skins, over their bones ──
  if (shown("head"))
    for (const [side, z] of SIDES) {
      const names = [1, 2, 3, 4].map((i) => `twin tail ${side} ${i}`);
      const line = [...names, `twin tail ${side} tip`].map(J);
      skinned(
        ["head", `twin tail ${side} tip`],
        [part(() => twinTail(line, unit, z), palette.hair, hairToon)],
      );
    }
  void darkHair;

  // ── What swings: the tails and the skirt ──
  const text: string[] = [];
  if (swing && shown("head"))
    for (const [side] of SIDES)
      text.push(
        `sway "twin tail ${side} 1" {`,
        "stiffness 55",
        "damping 4",
        `radius ${num(0.045 * S)}`,
        "limit 0.32",
        `collide "head" radius ${num(0.11 * S)} position 0 ${num(0.1 * S)} 0`,
        `collide "chest" radius ${num(0.11 * S)} position ${num(-0.03 * S)} ${num(0.06 * S)} 0`,
        `collide "upper arm ${side}" radius ${num(0.05 * S)} to "forearm ${side}"`,
        "}",
      );
  if (swing && shown("hips"))
    for (let i = 1; i <= SKIRT_STRANDS; i++)
      text.push(
        `sway "skirt ${i}" {`,
        // Starched: it keeps its flare, and gravity pulls it in little.
        "stiffness 90",
        "damping 6",
        "gravity 2.5",
        `radius ${num(0.012 * S)}`,
        "limit 0.3",
        ...SIDES.map(
          ([side]) =>
            `collide "thigh ${side}" radius ${num(0.05 * S)} position 0 ${num(-0.1 * S)} 0 to "shin ${side}"`,
        ),
        "}",
      );
  nodes.push(...parseShapeScript(text.join("\n")));
  return nodes;
}

/** A geometry made in the skeleton's space, moved to a bone's. */
function shiftTo(
  geometry: () => THREE.BufferGeometry,
  joint: V3,
): () => THREE.BufferGeometry {
  return () => geometry().translate(-joint[0], -joint[1], -joint[2]);
}

/** A ribbon bow at `centre`, on the side of its tail away from the head. */
function bow(centre: V3, axis: THREE.Vector3, S: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const out = new THREE.Vector3(centre[0], 0, centre[2]).normalize();
  const across = out.clone().cross(up).normalize();
  const c = new THREE.Vector3(...centre)
    .addScaledVector(up, 0.035 * S)
    .addScaledVector(axis, -0.01 * S);
  for (const k of [-1, 1]) {
    const loop: V3[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * TAU;
      const p = c
        .clone()
        .addScaledVector(across, k * (0.032 * S) * (1 - Math.cos(a)) * 0.5)
        .addScaledVector(up, 0.016 * S * Math.sin(a));
      loop.push([p.x, p.y, p.z]);
    }
    parts.push(
      sweep(loop, (t) => 0.006 * S * (0.6 + 0.4 * Math.sin(t * Math.PI)), {
        rows: 20,
        cols: 8,
        up: [out.x, out.y, out.z],
      }),
    );
    const tail = [
      [c.x, c.y, c.z],
      [
        c.x + across.x * k * 0.015 * S,
        c.y - 0.03 * S,
        c.z + across.z * k * 0.015 * S,
      ],
      [
        c.x + across.x * k * 0.022 * S,
        c.y - 0.06 * S,
        c.z + across.z * k * 0.022 * S,
      ],
    ] as V3[];
    parts.push(
      sweep(tail, (t) => 0.006 * S * (1 - 0.5 * t), {
        rows: 10,
        cols: 8,
        up: [out.x, out.y, out.z],
        round: [0.5, 0.3],
      }),
    );
  }
  parts.push(
    sweep(
      [
        [c.x - up.x * 0.008 * S, c.y - 0.008 * S, c.z],
        [c.x, c.y + 0.008 * S, c.z],
      ],
      () => 0.008 * S,
      { rows: 4, cols: 10, up: [out.x, out.y, out.z], round: [1, 1] },
    ),
  );
  return merged(parts);
}
