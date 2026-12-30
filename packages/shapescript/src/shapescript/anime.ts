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
  frames,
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
import {
  DEFAULT_EYES,
  DEFAULT_MOUTH_Y,
  DEFAULT_NOSE_Y,
  bakeHairAtlas,
  bakeHeadAtlases,
  featureRegions,
  hairColourOf,
  isIllustrated,
  type FeatureRegion,
  type AnimeHeadSpec,
  type Paintable,
} from "./animeHead";
import {
  HANGING_CAP,
  baseRows,
  illustratedCap,
  illustratedHead,
  illustratedTail,
  templeLock,
  toLinear,
  type HairPlan,
} from "./animeIllustrated";
import { shoulderHair } from "./animeShoulder";
import { at } from "./at";
import { parseShapeScript } from "./parser";
import type { RigLayout } from "./rig";
import type { TextureAsset } from "./textures";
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
  /** What it wears: the concert dress unless it says. */
  wear?: AnimeWear;
}

/** The clothes a `rig anime` can wear (`outfit "casual"`): the concert dress
 *  with its frill, corset, belt, choker, sleeves and gloves, or a plain top
 *  with bare arms and hands, over the same skirt, shorts and boots. Either is
 *  skinned to the same bones, so the skirt and the hair swing the same. */
export const ANIME_WEARS = ["concert", "casual"] as const;
export type AnimeWear = (typeof ANIME_WEARS)[number];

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
  expressions: { time: number; name: AnimeExpression; weight?: number }[];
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
const tuple = (a: RGB): [number, number, number] => [a[0], a[1], a[2]];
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

/** Which head the shapes being made are of, and how the face's drawings are
 *  moved on it. Geometries are made later than the figure is described
 *  (`geometry` is a thunk), by which time another figure may have been
 *  described: each part takes the head that was in force when it was made, and
 *  puts it back in force while its geometry is. */
let activeHead: HeadModel | undefined;
let activeWarp: ((z: number, y: number) => [number, number]) | undefined;

function withHead<T>(head: HeadModel | undefined, run: () => T): T {
  const before = activeHead;
  const warp = activeWarp;
  activeHead = head;
  try {
    return run();
  } finally {
    activeHead = before;
    activeWarp = warp;
  }
}

/** `run` with the face's drawings moved by `warp` (face units to face
 *  units): where an eye, a mouth or a nose is on this head. */
function warped<T>(
  warp: ((z: number, y: number) => [number, number]) | undefined,
  run: () => T,
): T {
  const before = activeWarp;
  activeWarp = warp;
  try {
    return run();
  } finally {
    activeWarp = before;
  }
}

function part(
  geometry: () => THREE.BufferGeometry,
  color: RGB,
  toon: Toon | null,
  extra: Partial<BuiltNode> = {},
): BuiltNode {
  const head = activeHead;
  return {
    type: "built",
    name: `anime part ${++built}`,
    geometry: () => withHead(head, geometry),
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
  [0, 0.22],
  [0.04, 0.285],
  [0.1, 0.33],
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
// A short, soft chin and full cheeks: the jaw rounds in under the mouth
// rather than running to a point.
const WIDE = curve([
  [0, 0.075],
  [0.04, 0.135],
  [0.1, 0.192],
  [0.18, 0.247],
  [0.28, 0.292],
  [0.38, 0.322],
  [0.48, 0.34],
  [0.58, 0.35],
  [0.68, 0.355],
  [0.78, 0.343],
  [0.87, 0.3],
  [0.94, 0.225],
  [0.985, 0.12],
  [1, 0.0],
]);
/** How square the front is: a round chin, a flat face about the eyes. */
const SQUARE = curve([
  [0, 2],
  [0.15, 1.95],
  [0.3, 2.1],
  [0.45, 2.3],
  [0.6, 2.25],
  [0.8, 2.05],
  [1, 2],
]);

/** A head: a point of it at a height (chin 0, crown 1) and an angle (from +x
 *  toward +z), and how much wider the face's drawings are laid than the
 *  figure's own head has them. */
export interface HeadModel {
  at(y: number, angle: number): V3;
  /** What the face's drawings' across is multiplied by. */
  faceWidth: number;
  /** The heights of its rows (chin 0 to crown 1), and its two poles. */
  rows: number[];
  chin: V3;
  crown: V3;
}

/** The head every `rig anime` has, and one whose `animeHead` says nothing
 *  of its shape: the same numbers it always was made from. */
function headModel(spec?: AnimeHeadSpec): HeadModel {
  if (spec && isIllustrated(spec)) {
    const head = illustratedHead(spec);
    return { faceWidth: spec.width, ...head };
  }
  const width = spec?.width ?? 1;
  const depth = spec?.depth ?? 1;
  const chin = spec?.chin ?? 0;
  const front = spec?.profile ? curve(spec.profile) : FRONT;
  const nose = spec?.nose ?? { y: DEFAULT_NOSE_Y, size: 1, length: 1 };
  return {
    faceWidth: width,
    rows: baseRows(72),
    chin: [FRONT(0) * 0.4 + 0.08, 0, 0],
    crown: [0, 1, 0],
    at(y, angle) {
      // How much the chin's end of the head is: 1 at the chin, 0 from the
      // mouth up. A positive `chin` is longer and pointed, a negative one
      // short and broad.
      const low = (1 - smooth(clamp(y / 0.45, 0, 1))) ** 1.2;
      // Two independent smooth bands. Fade out at the poles and before
      // reaching the eyes, so the lashes and the chin seam stay anchored.
      const jaw = spec?.jaw
        ? spec.jaw * ramp(y, 0, 0.12) * (1 - ramp(y, 0.16, 0.35))
        : 0;
      const cheek = spec?.cheeks
        ? spec.cheeks * ramp(y, 0.1, 0.28) * (1 - ramp(y, 0.28, 0.4))
        : 0;
      const [x, z] = oval(
        angle,
        front(y) * depth * (1 + 0.12 * chin * low),
        -BACK(y) * depth,
        WIDE(y) *
          width *
          (1 - (chin > 0 ? 0.38 : 0.22) * chin * low) *
          (1 + 0.15 * jaw + 0.08 * cheek),
        SQUARE(y) - 0.35 * chin * low + 0.32 * jaw,
        2,
      );
      // A small nose, and the softest cheeks.
      const bump =
        0.016 *
        nose.size *
        Math.exp(-(((y - nose.y) / (0.045 * nose.length)) ** 2)) *
        Math.exp(-((z / (0.028 * width)) ** 2)) *
        (Math.cos(angle) > 0 ? 1 : 0);
      // The lips stand out of the face at the mouth, and fall away toward its
      // corners at a rate of their own (`mouth lips`, `mouth spread`): a smile
      // is a line over relief, so it is seen from the side too.
      const lips = spec?.mouth.lips ?? 0;
      const lipBump =
        lips > 0 && spec
          ? 0.014 *
            lips *
            Math.exp(-(((y - (spec.mouth.y - 0.01)) / 0.034) ** 2)) *
            Math.exp(
              -(
                (z / (0.085 * spec.mouth.spread * spec.mouth.width * width)) **
                2
              ),
            ) *
            (Math.cos(angle) > 0 ? 1 : 0)
          : 0;
      // Add relief off the midline, leaving nose and lips unchanged.
      const pad =
        cheek && Math.cos(angle) > 0
          ? 0.032 * cheek * depth * Math.sin(2 * angle) ** 2
          : 0;
      return [x + bump + lipBump + pad, y, z];
    },
  };
}

const DEFAULT_HEAD = headModel();

/** A point of the head at a height and an angle (from +x toward +z). */
export function headAt(y: number, angle: number): V3 {
  return (activeHead ?? DEFAULT_HEAD).at(y, angle);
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
  if (activeWarp) [z, y] = activeWarp(z, y);
  z *= (activeHead ?? DEFAULT_HEAD).faceWidth;
  const angle = faceAngle(y, z);
  const p = headAt(y, angle);
  const n = headNormal(y, angle);
  return [p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift];
}

/** A patch of the head's own surface over a feature (an eye, the mouth): a
 *  block of the very rows and columns the head's own mesh has
 *  (`headGeometryMapped`: the same heights, the same angles, the same texture
 *  coordinates and triangles), each vertex lifted a hair's breadth off the head
 *  along its normal. The picture it is drawn with is the head's, so it shows
 *  the picture's feature exactly where the picture put it, and nothing else of
 *  the picture differs from what is under it. It reaches past the feature to
 *  the rim of what was taken out, so it has no edge to be seen. */
export function featurePatch(region: FeatureRegion): THREE.BufferGeometry {
  const ys = headRows();
  const across = HEAD_COLS + 1;
  const reach = 1.12;
  const [y0, y1] = [region.y - region.ry * reach, region.y + region.ry * reach];
  const rowCount = ys.length;
  let [r0, r1] = [rowCount, -1];
  ys.forEach((y, r) => {
    if (y >= y0 && y <= y1) [r0, r1] = [Math.min(r0, r), Math.max(r1, r)];
  });
  if (r1 < r0) return new THREE.BufferGeometry();
  r0 = Math.max(1, r0 - 1);
  r1 = Math.min(rowCount - 2, r1 + 1);
  // The columns the feature spans, at the widest of its rows (the head turns
  // away at its sides, so a row's reach in angle is not the same at each).
  let [low, high] = [Infinity, -Infinity];
  for (const y of [y0, region.y, y1])
    for (const z of [
      region.z - region.rz * reach,
      region.z + region.rz * reach,
    ]) {
      const angle = faceAngle(Math.min(1, Math.max(0, y)), z);
      low = Math.min(low, angle);
      high = Math.max(high, angle);
    }
  const column = (angle: number): number =>
    ((angle + Math.PI) / TAU) * HEAD_COLS;
  const c0 = Math.max(0, Math.floor(column(low)) - 1);
  const c1 = Math.min(HEAD_COLS, Math.ceil(column(high)) + 1);
  // The head's own normals (smoothed over the whole of it), not a patch's.
  const whole = headGeometryMapped();
  whole.computeVertexNormals();
  const wholeP = whole.getAttribute("position");
  const wholeN = whole.getAttribute("normal");
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const n = new THREE.Vector3();
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      const k = r * across + c;
      n.fromBufferAttribute(wholeN, k).normalize();
      position.push(
        wholeP.getX(k) + n.x * LAYER.patch,
        wholeP.getY(k) + n.y * LAYER.patch,
        wholeP.getZ(k) + n.z * LAYER.patch,
      );
      normal.push(n.x, n.y, n.z);
      uv.push(c / HEAD_COLS, at(ys, r));
    }
  // The triangles are the head's own, cell for cell, in the order it winds
  // them (up the head, across it toward +z, out of it: `[a, a + across,
  // a + 1]` and `[a + 1, a + across, a + across + 1]`, or both turned where
  // the head's were turned to face out): never judged again, since a judge by
  // a vertex's normal is wrong where the surface bends (the lips, the chin).
  const own = whole.getIndex() as THREE.BufferAttribute;
  const width = c1 - c0 + 1;
  const index: number[] = [];
  for (let r = r0; r < r1; r++)
    for (let c = c0; c < c1; c++)
      for (let j = 0; j < 6; j++) {
        const k = own.getX((r * HEAD_COLS + c) * 6 + j);
        index.push((Math.floor(k / across) - r0) * width + (k % across) - c0);
      }
  whole.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** The heights of the head's rows: more about the chin and the crown, where
 *  it turns fastest. */
function headRows(): number[] {
  return (activeHead ?? DEFAULT_HEAD).rows;
}

function headGeometry(): THREE.BufferGeometry {
  const ys = headRows();
  const rows = ys.length;
  const cols = 96;
  const head = activeHead ?? DEFAULT_HEAD;
  return rings(rows, cols, (r, c) => headAt(at(ys, r), (c / cols) * TAU), {
    start: head.chin,
    end: head.crown,
  });
}

// ── The face ───────────────────────────────────────────────────────────────

/** Lifts of the face's layers off the skin, in head units. */
const LAYER = {
  blush: 0.0025,
  /** The picture's own eye or mouth, as a patch of the head's surface: above
   *  the head, under every line the face draws. */
  patch: 0.0016,
  white: 0.003,
  iris: 0.0045,
  pupil: 0.006,
  glint: 0.0075,
  lash: 0.0085,
  brow: 0.004,
  mouth: 0.003,
  mouthIn: 0.0045,
};

/** The head with texture coordinates, for one that is laid with a picture:
 *  its columns round from the back (so the picture's seam is under the hair),
 *  `u` across them, `v` the height from chin to crown. The seam's vertices
 *  are twice, and share their normals. */
const HEAD_COLS = 96;
function headGeometryMapped(): THREE.BufferGeometry {
  const ys = headRows();
  const rows = ys.length;
  const cols = HEAD_COLS;
  const across = cols + 1;
  const position: number[] = [];
  const uv: number[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c <= cols; c++) {
      position.push(...headAt(at(ys, r), Math.PI + (c / cols) * TAU));
      uv.push(c / cols, at(ys, r));
    }
  const index: number[] = [];
  for (let r = 0; r + 1 < rows; r++)
    for (let c = 0; c < cols; c++) {
      const a = r * across + c;
      const b = a + 1;
      const d = (r + 1) * across + c;
      const e = d + 1;
      index.push(a, d, b, b, d, e);
    }
  // A fan to each pole, a vertex of its own to each triangle so its picture
  // is not smeared across the seam.
  const { chin, crown } = activeHead ?? DEFAULT_HEAD;
  for (const [pole, row, v, first] of [
    [chin, 0, 0, true],
    [crown, rows - 1, 1, false],
  ] as const)
    for (let c = 0; c < cols; c++) {
      const at0 = position.length / 3;
      position.push(...pole);
      uv.push((c + 0.5) / cols, v);
      const a = row * across + c;
      const b = a + 1;
      if (first) index.push(at0, a, b);
      else index.push(at0, b, a);
    }
  // Faces outward: a closed surface encloses a positive volume.
  let volume = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]].map(
      (k) => (k as number) * 3,
    ) as [number, number, number];
    const p = (k: number): number => position[k] as number;
    volume +=
      p(a) * (p(b + 1) * p(c + 2) - p(b + 2) * p(c + 1)) -
      p(a + 1) * (p(b) * p(c + 2) - p(b + 2) * p(c)) +
      p(a + 2) * (p(b) * p(c + 1) - p(b + 1) * p(c));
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
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** The normals of the seam's two columns made one, and the poles' pointed
 *  along the head's axis: what `computeVertexNormals` leaves a mapped head
 *  with is a crease down the back and a dent at each pole. */
function seamedNormals(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const normal = geometry.getAttribute("normal");
  const across = HEAD_COLS + 1;
  const count = headRows().length;
  const sum = new THREE.Vector3();
  for (let r = 0; r < count; r++) {
    const first = r * across;
    const last = first + HEAD_COLS;
    sum
      .fromBufferAttribute(normal, first)
      .add(new THREE.Vector3().fromBufferAttribute(normal, last))
      .normalize();
    normal.setXYZ(first, sum.x, sum.y, sum.z);
    normal.setXYZ(last, sum.x, sum.y, sum.z);
  }
  const poles = count * across;
  for (let c = 0; c < HEAD_COLS; c++) {
    normal.setXYZ(poles + c, 0, -1, 0);
    normal.setXYZ(poles + HEAD_COLS + c, 0, 1, 0);
  }
  normal.needsUpdate = true;
  return geometry;
}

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

/** The eye opening of the right eye (z > 0), as an outline: an almond,
 *  wider than tall, its outer corner pointed and lifted (a cat's eye). */
function eyeOpening(): V2[] {
  const upper = along(
    [
      [0.072, 0.414, 0],
      [0.094, 0.462, 0],
      [0.148, 0.494, 0],
      [0.205, 0.487, 0],
      [0.248, 0.458, 0],
      [0.266, 0.444, 0],
    ],
    22,
  ).map((p): V2 => [p.x, p.y]);
  const lower = along(
    [
      [0.266, 0.444, 0],
      [0.238, 0.402, 0],
      [0.18, 0.374, 0],
      [0.118, 0.376, 0],
      [0.084, 0.395, 0],
      [0.072, 0.414, 0],
    ],
    18,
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

/** The middle of the right eye's iris, as its outline is written. */
const IRIS_AT: V2 = [0.158, 0.43];
/** Which of an open eye's parts a `gaze` moves, from and to (as `slice`
 *  takes them): its iris, its pupil and its two glints. */
const IRIS_PARTS = [1, 5] as const;

/** One iris of a drawn face, for a `gaze` to move (`animeGaze.ts`). */
export interface AnimeGazeIris {
  /** The name of the group its iris, pupil and glints are in. */
  name: string;
  /** Its middle on the face, in the head bone's space. */
  centre: V3;
  /** The face's surface `across` (toward the figure's right) and `up` from
   *  its middle, in head units: the place and the outward normal, in the
   *  group's own space. */
  surface: (across: number, up: number) => { at: V3; normal: V3 };
}

/** What `animeShapes` tells of the face it drew, where it is asked to draw
 *  one a `gaze` can move: an iris for each eye it drew (none for eyes that
 *  are a picture's). */
export interface AnimeGazeFace {
  irises: AnimeGazeIris[];
}

/** An open eye: its white, its iris and pupil, its glints, its lashes. */
function openEye(
  z: number,
  eyes: RGB,
  lashes: RGB,
  pupilScale = 1,
): BuiltNode[] {
  const opening = eyeOpening();
  const top = 0.5;
  const white = (_x: number, y: number): RGB =>
    lerp3(WHITE, [0.78, 0.8, 0.9], ramp(y, top - 0.06, top - 0.01));
  // The iris: a little taller than the opening, so the upper lid cuts it.
  const [cx, cy] = IRIS_AT;
  const [rx, ry] = [0.051, 0.066];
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
  const pupil = within(
    ellipse(cx, cy + 0.003, 0.018 * pupilScale, 0.027 * pupilScale, 24),
    opening,
    [cx, cy],
  );
  // The upper lid's liner: dark and heavy across the top, out past the outer
  // corner in a wing that tapers to a point.
  const lashLine = stroke(
    [
      [0.066, 0.405],
      [0.09, 0.462],
      [0.148, 0.5],
      [0.21, 0.492],
      [0.255, 0.46],
      [0.282, 0.452],
      [0.3, 0.468],
    ],
    (t) =>
      0.005 +
      0.024 *
        Math.sin(Math.min(1, t * 1.08) * Math.PI * 0.82) *
        (1 - ramp(t, 0.8, 1)),
    48,
  );
  // The lower lid: a fine line on its outer half, meeting the wing.
  const lowerLash = stroke(
    [
      [0.268, 0.446],
      [0.24, 0.4],
      [0.19, 0.374],
      [0.15, 0.372],
    ],
    (t) => 0.0065 * (1 - t) ** 1.3 + 0.0012,
    20,
  );
  const crease = stroke(
    [
      [0.1, 0.505],
      [0.16, 0.527],
      [0.235, 0.505],
    ],
    (t) => 0.0045 * Math.sin(t * Math.PI),
    16,
  );
  const spikes = [0.72, 0.86].map((at) => {
    const base: V2 = [mix(0.2, 0.27, at), mix(0.493, 0.452, at)];
    return stroke(
      [base, [base[0] + 0.022, base[1] + 0.02]],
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
        [0.08, 0.418],
        [0.16, 0.462],
        [0.25, 0.43],
      ]
    : [
        [0.07, 0.43],
        [0.16, 0.405],
        [0.255, 0.438],
        [0.282, 0.455],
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

function mouthShape(
  shape: MouthShape,
  teeth = TEETH[shape] !== undefined,
): BuiltNode[] {
  const y = MOUTH_Y;
  /** The teeth's thickness in this mouth: none where they are not shown. */
  const bite = teeth ? TEETH[shape] || 0.01 : 0;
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
        teeth: bite,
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
      const inner = [
        part(
          onFaceDrawing(outline, LAYER.mouth, [0.45, 0.12, 0.15]),
          WHITE,
          EYE_TOON,
        ),
      ];
      // (Without its teeth, a dark mouth open in a smile.)
      if (!teeth) return inner;
      return [
        ...inner,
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
      return openMouth(0.018, y + 0.006, y - 0.032, {
        tongue: 0.3,
        teeth: bite,
      });
    case "shout":
      return openMouth(0.036, y + 0.002, y - 0.05, {
        corners: -0.014,
        tongue: 0.4,
        teeth: bite,
      });
    case "a":
      return openMouth(0.036, y + 0.012, y - 0.068, {
        teeth: bite,
        tongue: 0.4,
        corners: 0.006,
      });
    case "i":
      return openMouth(0.048, y + 0.01, y - 0.018, {
        teeth: bite,
        corners: 0.008,
      });
    case "u":
      return openMouth(0.016, y + 0.004, y - 0.026, { teeth: bite });
    case "e":
      return openMouth(0.042, y + 0.01, y - 0.042, {
        teeth: bite,
        tongue: 0.35,
        corners: 0.006,
      });
    case "o":
      return openMouth(0.026, y + 0.01, y - 0.058, {
        tongue: 0.35,
        teeth: bite,
      });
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

/** Keys that show a part (size 1) or hide it (`HIDDEN`) in steps, never a
 *  ramp between: between two marks the part is shown if `shown` says so in the
 *  middle of the span, and the key before a change holds the old value to a
 *  millisecond short of it. */
export function steppedKeys(
  shown: (time: number) => boolean,
  marks: readonly number[],
  duration: number,
): [number, number][] {
  const times = [
    ...new Set([0, duration, ...marks.filter((t) => t > 0 && t < duration)]),
  ].sort((a, b) => a - b);
  const out: [number, number][] = [];
  times.forEach((t, i) => {
    const next = times[i + 1];
    const value =
      next === undefined
        ? (out.at(-1)?.[1] ?? 1)
        : shown((t + next) / 2)
          ? 1
          : HIDDEN;
    const before = out.at(-1);
    if (before && before[1] !== value && t - STEP > before[0])
      out.push([t - STEP, before[1]]);
    if (!before || before[1] !== value || next === undefined)
      out.push([t, value]);
  });
  return out;
}
const STEP = 0.001;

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
    name?: string;
  } = {},
): AnimateNode {
  const text = [
    "animate {",
    ...(extra.name ? [`name "${extra.name}"`] : []),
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
  head?: AnimeHeadSpec,
  /** For a head drawn from a picture: how its painted features come back as
   *  patches of the head's own surface (see `featurePatch`). */
  overlay?: { toon: Toon; full: () => TextureAsset },
  /** For a rig with a `gaze`: each drawn eye's iris, pupil and glints are in
   *  a group of their own, told of here. Without it the face is as it always
   *  was. */
  gaze?: AnimeGazeFace,
): SceneNode[] {
  const { duration } = plan;
  // (The head in force now: what a `gaze` reads the face's surface of later.)
  const model = activeHead;
  /** The picture's own eye or mouth, as a patch on the head's surface that
   *  shows the picture and is hidden when the face moves. */
  const patchOf = (region: FeatureRegion): BuiltNode[] =>
    overlay
      ? [
          part(() => featurePatch(region), WHITE, overlay.toon, {
            picture: overlay.full,
          }),
        ]
      : [];
  const warps = featureWarps(head);
  /** Whether the head's picture has this feature drawn on it already. */
  const painted = (what: Paintable): boolean => head?.paint.has(what) ?? false;
  const restExpression: AnimeExpression = head?.front ? head.rest : "smile";
  // The liner nearly black, warmed by the hair; the brows the hair's own
  // deeper tone, fine, as a lighter line than the liner.
  const lashes: RGB = lerp3(times(palette.hair, 0.2), [0.06, 0.03, 0.04], 0.8);
  const brows: RGB = lerp3(times(palette.hair, 0.5), [0.36, 0.2, 0.13], 0.5);
  const blinks = [...plan.blinks, ...autoBlinks(plan.every, duration)].sort(
    (a, b) => a - b,
  );
  const expressionKey = (t: number) => {
    let key: AnimeFacePlan["expressions"][number] | undefined;
    for (const each of plan.expressions) {
      if (each.time <= t + 1e-9) {
        key = each;
        continue;
      }
      // Adjacent explicit weights of the same expression are a continuous ramp.
      if (
        key &&
        key.name === each.name &&
        key.weight !== undefined &&
        each.weight !== undefined
      ) {
        return {
          ...key,
          weight: THREE.MathUtils.lerp(
            key.weight,
            each.weight,
            (t - key.time) / (each.time - key.time),
          ),
        };
      }
      break;
    }
    return key;
  };
  const expressionAt = (t: number): AnimeExpression => {
    const key = expressionKey(t);
    return !key || key.weight === 0 ? restExpression : key.name;
  };
  const vowelAt = (t: number): AnimeMouth => {
    let vowel: AnimeMouth = "rest";
    for (const each of plan.mouths)
      if (each.time <= t + 1e-9) vowel = each.name;
    return vowel;
  };
  const mouthAt = (t: number): MouthShape => {
    const vowel = vowelAt(t);
    return vowel === "rest"
      ? EXPRESSION_MOUTH[expressionAt(t)]
      : VOWEL_MOUTH[vowel];
  };
  /** Whether the face is as its pictures drew it: the expression they show
   *  and no vowel said. The painted mouth is seen then, and none is drawn. */
  const atRest = (t: number): boolean =>
    vowelAt(t) === "rest" && expressionAt(t) === restExpression;
  /** Whether the teeth of a mouth are drawn at a time: by the expression, as
   *  the head says (`teeth`), and by nothing of where it is seen from. */
  const teethAt = (shape: MouthShape, t: number): boolean => {
    const own = TEETH[shape] !== undefined;
    const rule = head?.teeth;
    if (!rule || rule.mode === "auto") return own;
    if (!OPEN_MOUTHS.has(shape) || rule.mode === "none") return false;
    return rule.mode === "always" || rule.when.includes(expressionAt(t));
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
  const about = (parts: BuiltNode[], middle: V3, warp?: Warp): BuiltNode[] =>
    parts.map((each) => ({
      ...each,
      geometry: () => warped(warp, scaled(each.geometry, middle)),
    }));
  /** A place on the face as a feature's own warp puts it. */
  const placeWith = (warp: Warp | undefined, z: number, y: number): V3 =>
    warped(warp, () => place(z, y));

  for (const [side, z] of SIDES) {
    const winks = plan.winks.filter((w) => w.side === side).map((w) => w.time);
    const windows = marks(
      winks.flatMap((w) => [w - SHUT, w, w + 0.45, w + 0.45 + OPEN]),
    );
    const eyeWarp = warps.eye(z);
    const middle = placeWith(eyeWarp, z * EYE_MIDDLE[0], EYE_MIDDLE[1] - 0.03);
    const eyeAt = (t: number) => {
      const key = expressionKey(t);
      const rest = EXPRESSION_EYES[restExpression];
      if (!key || key.weight === 0) return rest;
      const e = EXPRESSION_EYES[key.name];
      const k = key.weight ?? 1;
      if (k === 1) return e;
      const open =
        (rest.glad ? 0 : rest.open) * (1 - k) + (e.glad ? 0 : e.open) * k;
      return {
        open,
        glad: open < 0.14,
        raise: rest.raise + (e.raise - rest.raise) * k,
        tilt: rest.tilt + (e.tilt - rest.tilt) * k,
        iris: rest.iris + (e.iris - rest.iris) * k,
      };
    };
    // Open: squeezed toward its lower lid as it shuts, and by expression.
    const openSize = (t: number): V3 => {
      const shut = Math.min(1, shutAt(t, winks));
      const e = eyeAt(t);
      if (e.glad || shut >= 1) return [HIDDEN, HIDDEN, HIDDEN];
      const k = e.open * (1 - 0.88 * shut);
      return [1, k, 1];
    };
    // Where its picture has the eye, none is drawn: the head under it has the
    // eye taken out, and the picture's own eye is a patch on its surface that
    // squeezes as the lid comes down and is gone for a blink, a wink and a
    // glad eye (below); what shuts is drawn on plain skin.
    const region = painted("eyes")
      ? featureRegions(head as AnimeHeadSpec).find((one) => one.side === z)
      : undefined;
    if (region && overlay)
      nodes.push(
        animated(
          about(patchOf(region), middle, undefined),
          // (Shown or not, in steps: the picture's eye keeps its own size and
          // shape through every expression and every blink, as the artist drew
          // it. Squeezing it would push its part into the head.)
          steppedKeys(
            (t) => !(eyeAt(t).glad || shutAt(t, winks) >= 1),
            windows,
            duration,
          ),
          { position: middle, name: `painted eye ${side}` },
        ),
      );
    else if (!painted("eyes")) {
      const drawn: SceneNode[] = about(
        openEye(z, palette.eyes, lashes, head?.pupil),
        middle,
        eyeWarp,
      );
      if (gaze) {
        // What a `gaze` moves, in a group it finds by its name: it stays where
        // it is drawn until one moves it.
        const name = `anime iris ${side}`;
        const [from, to] = IRIS_PARTS;
        drawn.splice(
          from,
          to - from,
          animated(
            drawn.slice(from, to),
            [
              [0, 1],
              [duration, 1],
            ],
            { name },
          ),
        );
        const [across, up] = grow(IRIS_AT);
        gaze.irises.push({
          name,
          centre: placeWith(eyeWarp, z * across, up),
          surface: (dz, dy) =>
            withHead(model, () =>
              warped(eyeWarp, (): { at: V3; normal: V3 } => {
                const on = toBone(onFace(z * across + dz, up + dy, 0));
                const off = toBone(onFace(z * across + dz, up + dy, 0.01));
                const normal = new THREE.Vector3(
                  off[0] - on[0],
                  off[1] - on[1],
                  off[2] - on[2],
                ).normalize();
                return {
                  at: [on[0] - middle[0], on[1] - middle[1], on[2] - middle[2]],
                  normal: [normal.x, normal.y, normal.z],
                };
              }),
            ),
        });
      }
      nodes.push(
        animated(drawn, keysOf(openSize, windows, duration), {
          position: middle,
          name: `open eye ${side}`,
        }),
      );
    }
    // Shut for a blink; glad (closed upward) for a wink and for `happy`.
    const blinkShown = (t: number): number => {
      const s = shutAt(t, winks);
      return s >= 1 && s < 2 && !eyeAt(t).glad ? 1 : HIDDEN;
    };
    const gladShown = (t: number): number =>
      shutAt(t, winks) >= 2 || eyeAt(t).glad ? 1 : HIDDEN;
    nodes.push(
      animated(
        about(closedEye(z, lashes, false), middle, eyeWarp),
        keysOf(blinkShown, windows, duration),
        {
          position: middle,
          name: `shut eye ${side}`,
        },
      ),
      animated(
        about(closedEye(z, lashes, true), middle, eyeWarp),
        keysOf(gladShown, windows, duration),
        {
          position: middle,
          name: `glad eye ${side}`,
        },
      ),
    );
    // The brow: raised and turned by expression (where it is drawn).
    if (painted("brows")) continue;
    const browWarp = warps.brow(z);
    const browMiddle = placeWith(browWarp, z * 0.15, 0.58);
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
      animated(about([brow(z, brows)], browMiddle, browWarp), browSizes, {
        position: browMiddle,
        positions: browMarks.map((t): V3 => {
          const e = eyeAt(t);
          return [browMiddle[0], browMiddle[1] + e.raise * unit, browMiddle[2]];
        }),
        turns: browMarks.map((t) => (-z * eyeAt(t).tilt) / Math.PI),
      }),
    );
  }
  // Blush, always (but where its picture has it).
  for (const [, z] of SIDES) {
    if (painted("blush")) break;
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
  // A small nose: a short line down its side to its tip, in ink, and a soft
  // shade under the tip.
  const noseInk = lerp3(palette.skin, [0.42, 0.2, 0.2], 0.75);
  for (const [outline, color] of [
    [
      stroke(
        [
          [0.006, 0.318],
          [0.016, 0.29],
          [0.014, 0.272],
          [0.003, 0.262],
        ],
        (t) => 0.0016 + 0.0062 * Math.sin(Math.min(1, t * 1.25) * Math.PI),
        16,
      ),
      noseInk,
    ],
    [
      ellipse(0.004, 0.252, 0.016, 0.0055, 16),
      lerp3(palette.skin, [0.8, 0.5, 0.5], 0.35),
    ],
  ] as const)
    if (!painted("nose") && (head?.nose.size ?? 1) > 0)
      nodes.push(
        part(
          () =>
            warped(warps.nose, () =>
              scaledGeometry(
                drawing(outline, (x, y) => onFace(x, y, LAYER.blush + 0.0004)),
                toBone,
                FACE_SOFT,
              ),
            ),
          color,
          { ...EYE_TOON, shade: [0.8, 0.68, 0.74] },
        ),
      );
  // The mouths: the one for the moment shown, the others hidden. With its
  // picture painting the mouth, it is the picture's while the face is as it
  // drew it, and a patch of the face's own colour comes over it (under the
  // drawn mouth) whenever one is drawn: never both.
  const mouthMiddle = placeWith(warps.mouth, 0, MOUTH_Y - 0.02);
  const mouthMarks = marks([]);
  const drawnAt = (t: number): boolean => !(painted("mouth") && atRest(t));
  const combos = new Map<string, { shape: MouthShape; teeth: boolean }>();
  for (const t of [0, ...mouthMarks, duration]) {
    const shape = mouthAt(t);
    const teeth = teethAt(shape, t);
    combos.set(`${shape}|${teeth}`, { shape, teeth });
  }
  // The picture's own mouth is a patch on the head's surface, shown while the
  // face is as the picture drew it; the head under it has no mouth, so a
  // mouth drawn at another time is on plain skin: nothing to cover, and
  // nothing to be covered by.
  const mouthRegion = painted("mouth")
    ? featureRegions(head as AnimeHeadSpec).find((one) => one.name === "mouth")
    : undefined;
  if (mouthRegion && overlay) {
    const keys = steppedKeys((t) => !drawnAt(t), mouthMarks, duration);
    if (!keys.every(([, value]) => value === HIDDEN))
      nodes.push(
        animated(about(patchOf(mouthRegion), mouthMiddle, undefined), keys, {
          position: mouthMiddle,
          // (Not `mouth …`, which is a mouth that is drawn: `mouthShownAt`.)
          name: "painted mouth",
        }),
      );
  }
  for (const { shape, teeth } of combos.values()) {
    const keys = keysOf(
      (t) =>
        mouthAt(t) === shape && teethAt(shape, t) === teeth && drawnAt(t)
          ? vowelAt(t) === "rest" && expressionAt(t) !== restExpression
            ? 1 - 0.34 * (1 - (expressionKey(t)?.weight ?? 1))
            : 1
          : HIDDEN,
      mouthMarks,
      duration,
    );
    if (keys.every(([, value]) => value === HIDDEN)) continue;
    nodes.push(
      // (Named, so what the face says at a time can be read: `mouthShownAt`.)
      animated(
        about(mouthShape(shape, teeth), mouthMiddle, warps.mouth),
        keys,
        {
          position: mouthMiddle,
          name: `mouth ${shape}`,
        },
      ),
    );
  }
  return nodes;
}

type Warp = (z: number, y: number) => [number, number];

/** Where an `animeHead` has the face's features, as moves of the places
 *  they are drawn at on the figure's own face. None for a head that says
 *  nothing of one: its drawings are laid as they always were. */
function featureWarps(head: AnimeHeadSpec | undefined): {
  eye: (side: number) => Warp | undefined;
  brow: (side: number) => Warp | undefined;
  nose: Warp | undefined;
  mouth: Warp | undefined;
} {
  if (!head) {
    return {
      eye: () => undefined,
      brow: () => undefined,
      nose: undefined,
      mouth: undefined,
    };
  }
  const { eyes, nose, mouth } = head;
  const angle = eyes.tilt * Math.PI;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const eyeMoved =
    eyes.x !== DEFAULT_EYES.x ||
    eyes.y !== DEFAULT_EYES.y ||
    eyes.size !== 1 ||
    eyes.tilt !== 0;
  return {
    eye: (side) =>
      eyeMoved
        ? (z, y) => {
            const lx = side * z - DEFAULT_EYES.x;
            const ly = y - DEFAULT_EYES.y;
            return [
              side * (eyes.x + eyes.size * (lx * cos - ly * sin)),
              eyes.y + eyes.size * (lx * sin + ly * cos),
            ];
          }
        : undefined,
    brow: (side) =>
      eyeMoved
        ? (z, y) => [
            side *
              (0.15 +
                (side * z - 0.15) * eyes.size +
                (eyes.x - DEFAULT_EYES.x)),
            0.58 + (eyes.y - DEFAULT_EYES.y) + (y - 0.58) * eyes.size,
          ]
        : undefined,
    nose:
      nose.y !== DEFAULT_NOSE_Y || nose.size !== 1 || nose.length !== 1
        ? (z, y) => [
            z * Math.max(nose.size, 0.2),
            nose.y + (y - DEFAULT_NOSE_Y) * nose.length,
          ]
        : undefined,
    mouth:
      mouth.y !== DEFAULT_MOUTH_Y || mouth.width !== 1 || mouth.height !== 1
        ? (z, y) => [
            z * mouth.width,
            mouth.y + (y - DEFAULT_MOUTH_Y) * mouth.height,
          ]
        : undefined,
  };
}

/** How thick the teeth are, in the mouths that have them of their own. */
const TEETH: Partial<Record<MouthShape, number>> = {
  open: 0.012,
  grin: 0.012,
  a: 0.01,
  i: 0.012,
  e: 0.011,
};
/** The mouths with an inside, which teeth may be shown in. */
const OPEN_MOUTHS: ReadonlySet<MouthShape> = new Set([
  "open",
  "grin",
  "small",
  "shout",
  "a",
  "i",
  "u",
  "e",
  "o",
]);

/** The mouth an anime face shows as it now stands (`seekPose`): its shape's
 *  name (a vowel's, `a` to `o`, `line` shut, or an expression's), or none
 *  for a model with no anime face. The first face found. */
export function mouthShownAt(root: THREE.Object3D): string | undefined {
  let shown: string | undefined;
  root.traverse((object) => {
    if (
      shown === undefined &&
      object.name.startsWith("mouth ") &&
      object.scale.x > 0.5
    )
      shown = object.name.slice("mouth ".length);
  });
  return shown;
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
const hairline = (angle: number, hanging = false): number => {
  const c = Math.cos(angle);
  const own = c > 0 ? mix(0.5, 0.72, c ** 1.4) : mix(0.5, 0.1, (-c) ** 1.1);
  if (!hanging) return own;
  // Under hair that hangs from the head, it comes down behind the ears too
  // (`HANGING_CAP`): never higher than it is without.
  const round = Math.acos(clamp(c, -1, 1));
  return Math.min(
    own,
    mix(own, HANGING_CAP.low, ramp(round, HANGING_CAP.from, HANGING_CAP.to)),
  );
};

function hairCap(hanging = false): THREE.BufferGeometry {
  const rows = 40;
  const cols = 80;
  const lift = 0.05;
  return rings(
    rows + 3,
    cols,
    (r, c) => {
      const angle = (c / cols) * TAU;
      const low = hairline(angle, hanging);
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
  options: { root?: number; up?: V3; bend?: number; round?: boolean } = {},
): THREE.BufferGeometry {
  const root = options.root ?? 0.25;
  // A round lock keeps its width and closes in an arc to its point, so a
  // row of them makes a scalloped edge; otherwise it narrows evenly.
  const shape = (t: number): number =>
    t < root
      ? 0.55 + 0.45 * smooth(t / root)
      : options.round
        ? (1 - ((t - root) / (1 - root)) ** 2.2) ** 0.62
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

/** Where the fringe parts, as an angle round the head (+ toward the head's
 *  right). */
const PART = 0.2;

/** The fringe: broad locks that fall from a parting a little off the middle,
 *  each sweeping away from it and turning back in at its end, their round
 *  ends making a scalloped edge over the brows. */
function bangs(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  // Where each lock ends, across the brow (radians); more to the wider side.
  const ends = [-1.18, -0.92, -0.66, -0.4, -0.15, 0.08, 0.36, 0.64, 0.9, 1.16];
  ends.forEach((angle, i) => {
    const away = Math.sign(angle - PART) || 1;
    const u = Math.abs(angle) / 1.18;
    const end =
      0.548 -
      0.035 * u ** 2 -
      0.16 * Math.max(0, u - 0.72) +
      0.014 * Math.sin(i * 2.3);
    const lift = 0.05 + 0.012 * (i % 2);
    // The two either side of the parting turn their ends away from it, so a
    // little of the brow shows there; the rest turn theirs back in.
    const parted = Math.abs(angle - PART) < 0.3;
    const pts: V3[] = [];
    for (const s of [0, 0.2, 0.42, 0.62, 0.8, 0.92, 1]) {
      const y = mix(0.95, end, s);
      // From the parting, out to the lock's place, and its end turned.
      const a =
        PART +
        (angle - PART) * (0.32 + 0.68 * smooth(s * 1.25)) +
        away * (parted ? 0.06 : -0.075) * ramp(s, 0.7, 1);
      pts.push(scalp(y, a, lift + 0.03 * s * s));
    }
    const n = headNormal(0.78, angle);
    out.push(
      lock(pts, 0.26 - 0.035 * u, 0.065, { up: n, root: 0.62, round: true }),
    );
  });
  return out;
}

/** The locks that frame the face, two each side in front of the ears, down
 *  past the jaw, their ends turning in toward the cheek. */
function sideLocks(
  /** Where the two locks each side hang (an angle from the face's middle,
   *  and how low), when the ears are to show between them and the back. */
  placed: readonly [number, number][] = [
    [1.22, -0.1],
    [1.5, -0.2],
  ],
): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const [, z] of SIDES)
    for (const [angle, length, width] of [
      [placed[0]?.[0] ?? 1.22, placed[0]?.[1] ?? -0.1, 0.17],
      [placed[1]?.[0] ?? 1.5, placed[1]?.[1] ?? -0.2, 0.16],
    ] as const) {
      const a = angle * z;
      const pts: V3[] = [
        scalp(0.9, a * 0.7, 0.05),
        scalp(0.66, a, 0.054),
        scalp(0.42, a, 0.056),
      ];
      const last = at(pts, 2);
      pts.push(
        [last[0] + 0.012, 0.18, last[2] + z * 0.02],
        [last[0] + 0.03, mix(0.18, length, 0.6), last[2] + z * 0.012],
        [last[0] + 0.06, length, last[2] - z * 0.02],
      );
      out.push(
        // (Broad side half toward the front, so it frames the face as a
        // lock and is not seen edge on, as a string.)
        lock(pts, width, 0.055, {
          up: [Math.cos(a * 0.45), 0, Math.sin(a * 0.45)],
          root: 0.3,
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

/** A bob: locks all round the back of the head and its sides, falling to the
 *  jaw and turning in under it, their round ends a scalloped edge. */
function bobLocks(length = 1): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const count = 17;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1) - 0.5;
    const a = Math.PI + u * 4.1;
    // Level at the back, a little shorter toward the face; `length` takes
    // its fall from the 0.3 it starts to hang from (no lower than the chin).
    const own = 0.17 + 0.05 * Math.cos(u * Math.PI) - 0.035 * Math.abs(u) ** 2;
    const end = Math.max(0.02, 0.3 - (0.3 - own) * length);
    const pts: V3[] = [
      scalp(0.82, a, 0.05),
      scalp(0.52, a, 0.058),
      scalp(0.3, a, 0.07),
    ];
    const last = at(pts, 2);
    pts.push(
      [last[0] * 1.05, mix(0.3, end, 0.5), last[2] * 1.05],
      [last[0] * 0.98, end, last[2] * 0.98],
    );
    out.push(
      lock(pts, 0.2, 0.062, {
        up: [Math.cos(a), 0, Math.sin(a)],
        root: 0.3,
        round: true,
      }),
    );
  }
  return out;
}

/** An ear on one side of the head (`z` its sign): a shallow shell, its rim
 *  raised, sunk into the head at its edge, in the head's units. `point`
 *  lengthens its top to a tip. */
function earGeometry(
  z: number,
  ears: NonNullable<AnimeHeadSpec["ears"]>,
): THREE.BufferGeometry {
  const rows = 7;
  const cols = 32;
  const a = 0.062 * ears.size;
  const b = 0.1 * ears.size;
  const cx = -0.03;
  const angle = ears.tilt * Math.PI * -z;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const point = (r: number, c: number): V3 => {
    const k = (r + 1) / rows;
    const t = (c / cols) * TAU;
    let ex = k * a * Math.cos(t);
    let ey = k * b * Math.sin(t);
    // The top drawn out to a tip.
    if (Math.sin(t) > 0)
      ey += ears.point * 0.1 * ears.size * k * Math.sin(t) ** 3;
    const rx = ex * cos - ey * sin;
    const ry = ex * sin + ey * cos;
    ex = cx + rx;
    ey = ears.y + ry;
    // The head's side at that height, the rim raised off it.
    const side = Math.abs(headAt(clamp(ey, 0.02, 0.98), Math.PI / 2)[2]);
    const raise = 0.04 * ears.size * Math.sin(k * Math.PI * 0.95) ** 0.8;
    return [ex, ey, z * (side - 0.014 + raise)];
  };
  return rings(rows, cols, point, {
    start: [cx, ears.y, z * (Math.abs(headAt(ears.y, Math.PI / 2)[2]) - 0.012)],
  });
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

/** How many locks a twin tail is gathered from. */
export const TAIL_LOCKS = 11;

/** A twin tail: slim locks gathered at the tie, fanning a little round the
 *  line of its bones and falling with it, each a flat lens that tapers to a
 *  point of its own length, some flicked out and some in. Each is laid in the
 *  line's own frame (square to it wherever it goes), so none folds where the
 *  line turns. In the skeleton's space. */
function twinTail(
  line: readonly V3[],
  unit: number,
  z: number,
): THREE.BufferGeometry {
  const first = new THREE.Vector3(...(line[0] as V3));
  const second = new THREE.Vector3(...(line[1] as V3));
  // From a little inside the tie, so no lock's root shows past it.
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
  for (let k = 0; k < TAIL_LOCKS; k++) {
    // An even ring, each lock a little off its place, the same every build.
    const jitter = Math.sin(k * 12.9898) * 0.5;
    const phase = ((k + 0.3 * jitter) / TAIL_LOCKS) * TAU;
    const reach = 0.7 + 0.3 * ((k * 0.618 + 0.35) % 1);
    const flick = [0.9, -0.6, 0.3, -1, 0.6, 0][k % 6] as number;
    const pts: V3[] = [];
    const n = 18;
    let outward: V3 = [0, 1, 0];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * reach;
      const u = i / n;
      const index = Math.min(samples - 1, Math.round(t * (samples - 1)));
      const p = middle.getPointAt(t);
      const { normal, binormal } = at(frame, index);
      // Gathered at the tie, fuller below it, narrowing toward the ends.
      const bulge = Math.sin(Math.PI * Math.min(1, t / 0.92)) ** 0.75;
      const r =
        unit *
        (0.012 + 0.07 * bulge * (1 - 0.3 * t) + 0.04 * flick * ramp(u, 0.7, 1));
      // (A little twist, so it falls as hair and not as a drill.)
      const twist = phase + 0.3 * z * t;
      const out = normal
        .clone()
        .multiplyScalar(Math.cos(twist))
        .addScaledVector(binormal, Math.sin(twist));
      if (i === 0) outward = [out.x, out.y, out.z];
      pts.push([p.x + out.x * r, p.y + out.y * r, p.z + out.z * r]);
    }
    parts.push(
      sweep(
        pts,
        (u, angle) => {
          // Flat across the bundle, thin out of it; a point at its end.
          const w =
            unit *
            0.078 *
            (u < 0.1
              ? 0.5 + (0.5 * u) / 0.1
              : (1 - ((u - 0.1) / 0.9) ** 1.4) ** 0.9);
          const h = w * 0.4;
          const c = Math.abs(Math.cos(angle)) / Math.max(h, 1e-5);
          const s = Math.abs(Math.sin(angle)) / Math.max(w, 1e-5);
          return (c ** 1.7 + s ** 1.7) ** (-1 / 1.7);
        },
        { rows: 40, cols: 12, up: outward, round: [0.6, 0] },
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

/** Where a boot's top is, as a share of the way from the hip to the knee. */
const BOOT_TOP = 0.74;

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
  /** The head its `animeHead` says: none for the figure's own. */
  head?: AnimeHeadSpec,
  /** For a rig with a `gaze`: filled with what of its face a gaze moves. */
  gaze?: AnimeGazeFace,
): SceneNode[] {
  return withHead(head ? headModel(head) : undefined, () =>
    animeNodes(layout, palette, bare, plan, swing, head, gaze),
  );
}

function animeNodes(
  layout: RigLayout,
  palette: AnimePalette,
  bare: ReadonlySet<string>,
  plan: AnimeFacePlan,
  swing: boolean,
  headSpec: AnimeHeadSpec | undefined,
  gaze: AnimeGazeFace | undefined,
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
  const skinToon = toonFor(skin, {
    shade: [0.9, 0.72, 0.74],
    gloss: headSpec?.skinGloss ?? 0,
  });
  // The hair's shadow a deeper, warmer tone of it (gold to amber), its ink a
  // dark tone of it too, finer than the body's.
  const hairToon: Toon = {
    ...toonFor(palette.hair, {
      shade: lerp3([0.95, 0.7, 0.42], times(palette.hair, 0.85), 0.25),
      gloss: 0.35,
    }),
    ink: tuple(lerp3(times(palette.hair, 0.25), INK, 0.5)),
  };
  const cloth = palette.outfit;
  const clothToon = toonFor(cloth);
  /** The casual outfit: a plain top, bare arms and hands. */
  const casual = palette.wear === "casual";
  /** How long the hair hangs, a factor of its own length. */
  const hairLength = layout.proportions.hairLength;
  /** What the hands are drawn in: gloves, or the skin itself. */
  const handColour = casual ? skin : cloth;
  const handToon = casual ? skinToon : clothToon;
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
    // Both the skin and the fitted clothing sample this same section.
    // Keep hip and shoulder joins fixed and do not change bone lengths.
    const build = headSpec?.build ?? 1;
    const k =
      W * S * (1 + (build - 1) * ramp(t, 0, 0.26) * (1 - ramp(t, 0.55, 0.88)));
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
          [0.88, 0.148],
          [0.94, 0.138],
          [0.985, 0.112],
          [1.025, 0.078],
          [1.065, 0.052],
          [1.11, 0.04],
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
          [0.88, 0.078],
          [0.96, 0.062],
          [1.02, 0.046],
          [1.07, 0.036],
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
          [0.97, 0.062],
          [1.02, 0.047],
          [1.07, 0.036],
          [1.2, 0.034],
        ])(t),
      // (Rounder toward the neck, so the shoulders slope into it.)
      n: mix(2.15, 2, ramp(t, 0.9, 1)),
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
    // The shoulder's joint filled: a ball on the upper arm's bone about its
    // joint, inside the arm and the chest as they rest, which stays where it
    // is as the arm turns, so no gap opens between them when it is raised.
    const ball = armRadius(0.1, 0) * 0.96;
    attach(`upper arm ${side}`, [
      part(
        shiftTo(
          () =>
            body(
              steps(upper[1] - ball, upper[1] + ball, 14),
              (y) => {
                const r = Math.sqrt(
                  Math.max(0, ball ** 2 - (y - upper[1]) ** 2),
                );
                return { front: r, back: r, side: r, x: upper[0] };
              },
              { start: true, end: true, cols: 24 },
            ).translate(0, 0, upper[2]),
          upper,
        ),
        skin,
        { ...skinToon, outline: 0 },
      ),
    ]);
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
        handColour,
        handToon,
      ),
    );
    // (Casual: no glove on the forearm, the hand's own skin.)
    if (casual) gloveParts.shift();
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
          handColour,
          handToon,
        ),
      );
    }
    skinned(
      [
        `forearm ${side}`,
        `hand ${side}`,
        ...FINGERS.map((f) => `${f.name} ${side} 2`),
      ],
      gloveParts.map((p) => ({ ...p, toon: handToon })),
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
    if (!casual)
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
    // The leg's thickness at a share of its whole path, top, hip, knee and
    // ankle.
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
    // The leg's path by its length: where a share of the way from the hip to
    // the knee is along it, so the boot and the skin meet where they should.
    const lengths = [
      Math.hypot(hip[0] - top[0], hip[1] - top[1], hip[2] - top[2]),
      Math.hypot(knee[0] - hip[0], knee[1] - hip[1], knee[2] - hip[2]),
      Math.hypot(ankle[0] - knee[0], ankle[1] - knee[1], ankle[2] - knee[2]),
    ] as const;
    const whole = lengths[0] + lengths[1] + lengths[2];
    const thighAt = (k: number): { at: V3; u: number } => ({
      at: [
        mix(hip[0], knee[0], k),
        mix(hip[1], knee[1], k),
        mix(hip[2], knee[2], k),
      ],
      u: (lengths[0] + k * lengths[1]) / whole,
    });
    // The boot comes up over the knee; the bare leg goes into it a little and
    // ends there, so no skin lies under the boot to show through it as the
    // knee bends.
    const bootTop = thighAt(BOOT_TOP);
    const skinEnd = thighAt(BOOT_TOP + 0.14);
    skinned(
      ["hips", `thigh ${side}`, `shin ${side}`, `foot ${side}`],
      [
        part(
          () =>
            sweep(
              [top, hip, skinEnd.at],
              (t, angle) => legRadius(t * skinEnd.u, angle),
              { rows: 30, cols: 24, up: [1, 0, 0], round: [0, 0.5] },
            ),
          skin,
          skinToon,
        ),
        // An over-the-knee boot, with a turned cuff at its top.
        part(
          () =>
            sweep(
              [bootTop.at, knee, ankle],
              (t, angle) => {
                const u = mix(bootTop.u, 1, t);
                const cuff = (1 - ramp(t, 0.03, 0.07)) * 0.0045 * S;
                return legRadius(u, angle) + 0.0045 * S + cuff;
              },
              { rows: 40, cols: 24, up: [1, 0, 0], round: [0, 0.4] },
            ),
          cloth,
          clothToon,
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
  // The belt sits on the waist, wholly above the skirt's gathered top.
  const skirtTop = J("skirt 1")[1];
  const beltLow = Math.max(skirtTop + 0.01 * S, waistY - 0.02 * S);
  const beltHigh = beltLow + 0.03 * S;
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
    // The belt: at the waist, over the top of the skirt, not under it.
    part(
      () =>
        body(steps(beltLow, beltHigh, 5), torso, {
          lift: 0.024 * S,
          cols: 56,
          start: true,
          end: true,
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
  const lacingYs = steps(beltHigh + 0.008 * S, chestY - 0.02 * S, 5);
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
  // The buckle: a square frame on the front of the belt, standing out from
  // it, with its bar and prong.
  const buckleY = (beltLow + beltHigh) / 2;
  const buckleX = torso(buckleY).front + 0.03 * S;
  const half = [0.019 * S, 0.026 * S] as const; // up, across
  const corner = (y: number, z: number): V3 => [buckleX, buckleY + y, z];
  lacing.push(
    part(
      () =>
        merged([
          sweep(
            [
              corner(-half[0], -half[1]),
              corner(-half[0], 0),
              corner(-half[0], half[1]),
              corner(0, half[1]),
              corner(half[0], half[1]),
              corner(half[0], 0),
              corner(half[0], -half[1]),
              corner(0, -half[1]),
              corner(-half[0], -half[1]),
            ],
            () => 0.0036 * S,
            { rows: 64, cols: 8, up: [1, 0, 0] },
          ),
          sweep(
            [corner(-half[0], -0.004 * S), corner(half[0], -0.004 * S)],
            () => 0.0024 * S,
            { rows: 6, cols: 8, up: [1, 0, 0], round: [1, 1] },
          ),
          sweep(
            [
              corner(0, -0.004 * S),
              [buckleX + 0.003 * S, buckleY, 0.012 * S],
              [buckleX + 0.002 * S, buckleY, 0.022 * S],
            ],
            () => 0.0018 * S,
            { rows: 8, cols: 6, up: [1, 0, 0], round: [1, 1] },
          ),
        ]),
      palette.accent,
      metalToon,
    ),
  );
  // (Casual: the bodice alone, a plain top, with no frill, corset, belt or
  // lacing over it.)
  skinned(
    ["hips", "spine", "chest"],
    casual ? dressParts.slice(0, 1) : [...dressParts, ...lacing],
  );

  // The skirt: pleats that flare from the waist, over its strands.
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
            // Deep enough that each pleat has a lit face and a dark one.
            const fold = 1 + (0.02 + 0.085 * t) * (pleat(angle) - 0.5);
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
        // (Where a lifted knee folds it, its back shows, not a hole.)
        { double: true },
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
  // Its lace at the front: an openwork knot of loops, a scalloped fall under
  // it and a drop, standing just off the band.
  const lace = (): THREE.BufferGeometry => {
    const y = neckY + 0.7 * (neckTop - neckY) - 0.004 * S;
    const x = 0.031 * S * Math.sqrt(W) + 0.0095 * S;
    const loop = (cy: number, cz: number, r: number, squash = 1) =>
      sweep(
        Array.from({ length: 17 }, (_, i): V3 => {
          const a = (i / 16) * TAU;
          return [
            x + 0.0015 * S * Math.cos(a * 2),
            y + cy + r * Math.sin(a) * squash,
            cz + r * Math.cos(a),
          ];
        }),
        () => 0.0013 * S,
        { rows: 24, cols: 6, up: [1, 0, 0] },
      );
    const r = 0.0085 * S;
    const k = 1.35 * S;
    return merged([
      loop(0, 0, r * 0.75),
      loop(0.007 * k, 0, r, 0.8),
      loop(-0.008 * k, 0, r, 0.9),
      loop(0, 0.009 * k, r, 0.85),
      loop(0, -0.009 * k, r, 0.85),
      loop(-0.004 * k, 0.017 * k, r * 0.75),
      loop(-0.004 * k, -0.017 * k, r * 0.75),
      loop(-0.019 * k, 0, r * 0.65, 1.3),
    ]);
  };
  if (!casual)
    attach(
      "neck",
      [
        part(choker, cloth, clothToon),
        part(lace, lerp3(cloth, WHITE, 0.06), toonFor(cloth, { outline: 0.6 })),
      ].map((p) => ({
        ...p,
        geometry: shiftTo(p.geometry, J("neck")),
      })),
    );

  const style = headSpec?.hair ?? "twintails";
  // A bob and a shoulder cut hang from the head, off it: the cap goes on down
  // under them behind the ears, so what shows in the gap is hair, not scalp.
  const hanging = style === "bob" || style === "shoulder";
  const illustrated = isIllustrated(headSpec);
  // An illustrated head's hair is the picture's: its tie dark, flat as it is.
  // `hairBase` is the picture's own (sRGB: what its atlas is filled with);
  // the engine's part and vertex colours are linear (and a GLB's COLOR_0 too),
  // so the tails and the tie are drawn in `hairLinear`, converted once.
  const hairBase: RGB = illustrated
    ? hairColourOf(headSpec as AnimeHeadSpec, palette.hair)
    : palette.hair;
  const hairLinear: RGB = illustrated ? toLinear(hairBase) : palette.hair;
  const flatHair: Toon = illustrated
    ? { ...toonFor(hairLinear), shade: [1, 1, 1] }
    : { ...hairToon, shade: [1, 1, 1] };
  if (shown("head")) {
    // The head: the figure's own, or the one an `animeHead` shapes, with
    // texture coordinates and, where it has pictures, the one it is drawn
    // with (made once, when it is first wanted).
    let atlases: ReturnType<typeof bakeHeadAtlases> | undefined;
    const model = headModel(headSpec);
    const baked = (): ReturnType<typeof bakeHeadAtlases> =>
      (atlases ??= bakeHeadAtlases(headSpec as AnimeHeadSpec, model, skin));
    // A face drawn from a picture is shaded in it already: its toon is flat
    // (`isFlatToon`), no band across a cheek or a patch, and the head and the
    // patches of its eyes and mouth are one brightness.
    const pictureToon: Toon = { ...skinToon, shade: [1, 1, 1] };
    // The illustrated hair's own picture: the head's, with the hair's colour
    // where none reaches and no eye.
    const hairPlan: HairPlan = {
      eyeY: headSpec?.eyes.y ?? DEFAULT_EYES.y,
      eyeSize: headSpec?.eyes.size ?? 1,
      // (Across the face, the eyes' reach is a share of its half width.)
      eyeX: headSpec?.eyes.x ?? DEFAULT_EYES.x,
      ...(headSpec?.ears ? { ears: headSpec.ears } : {}),
      ...(hanging ? { hanging } : {}),
    };
    let hairPicture: TextureAsset | undefined;
    const hairAtlas = (): TextureAsset =>
      (hairPicture ??= bakeHairAtlas(
        headSpec as AnimeHeadSpec,
        model,
        hairBase,
      ));
    const surface: BuiltNode = headSpec
      ? part(
          () =>
            seamedNormals(
              scaledGeometry(headGeometryMapped(), toBone, FACE_SOFT),
            ),
          skin,
          headSpec.front ? pictureToon : skinToon,
          headSpec.front
            ? {
                name: "anime head",
                // (With the features the face draws itself taken out.)
                picture: () => baked().clean,
              }
            : { name: "anime head" },
        )
      : part(
          () => scaledGeometry(headGeometry(), toBone, FACE_SOFT),
          skin,
          skinToon,
        );
    const sideAngles: [number, number][] | undefined = headSpec?.ears
      ? [
          [1.0, -0.1],
          [1.24, -0.2],
        ]
      : undefined;
    // An illustrated head's hair is the front picture's: one cap and a lock
    // at each temple that wear its hair by the head's own coordinates, in
    // place of the generic cap, fringe, side locks, back locks and shine.
    const hairParts: SceneNode[] = illustrated
      ? [
          part(
            () => headSpace(illustratedCap(scalp, hairPlan)),
            hairLinear,
            flatHair,
            { name: "illustrated hair", picture: hairAtlas },
          ),
          // (A `shoulder` cut has locks of its own at the temples.)
          ...(style === "shoulder" ? [] : SIDES).map(([, z]) =>
            part(
              () => headSpace(templeLock(scalp, z as -1 | 1)),
              hairLinear,
              flatHair,
              { name: "temple lock", picture: hairAtlas },
            ),
          ),
        ]
      : [
          part(() => headSpace(hairCap(hanging)), palette.hair, hairToon),
          part(() => headSpace(merged(bangs())), palette.hair, hairToon),
          part(
            () => headSpace(merged(sideLocks(sideAngles))),
            palette.hair,
            hairToon,
          ),
        ];
    const headParts: SceneNode[] = [
      surface,
      ...hairParts,
      ...(style === "twintails" && !illustrated
        ? [part(() => headSpace(merged(backLocks())), palette.hair, hairToon)]
        : style === "bob"
          ? [
              part(
                () => headSpace(merged(bobLocks(hairLength))),
                palette.hair,
                hairToon,
              ),
            ]
          : style === "shoulder"
            ? [
                part(
                  () =>
                    headSpace(
                      shoulderHair(scalp, {
                        length: hairLength,
                        width: headSpec?.width ?? 1,
                        depth: headSpec?.depth ?? 1,
                        // (The generic cap stands farther off the head.)
                        lift: illustrated ? 0.048 : 0.062,
                      }),
                    ),
                  hairLinear,
                  illustrated ? flatHair : hairToon,
                  { name: "shoulder hair" },
                ),
              ]
            : []),
      ...(illustrated
        ? []
        : [
            part(
              () => headSpace(shine()),
              lerp3(palette.hair, WHITE, 0.55),
              toonFor(palette.hair, { outline: 0 }),
            ),
          ]),
      ...(headSpec?.ears
        ? SIDES.map(([, z]) =>
            part(
              () =>
                headSpace(
                  earGeometry(
                    z,
                    headSpec.ears as NonNullable<AnimeHeadSpec["ears"]>,
                  ),
                ),
              skin,
              skinToon,
              { double: true },
            ),
          )
        : []),
      ...face(
        plan,
        palette,
        toBone,
        unit,
        headSpec,
        headSpec?.front
          ? { toon: { ...pictureToon, outline: 0 }, full: () => baked().full }
          : undefined,
        gaze,
      ),
    ];
    // Near black, with a trace of the hair's hue.
    const tieColour = lerp3(times(hairLinear, 0.06), [0.01, 0.01, 0.012], 0.5);
    const flatTie: Toon = { ...toonFor(tieColour), shade: [1, 1, 1] };
    // The scrunchies that tie the tails, each with a bow.
    for (const [side] of style === "twintails" ? SIDES : []) {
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
      if (illustrated) {
        // A dark tie, and no bow.
        headParts.push(part(scrunchie, tieColour, flatTie));
      } else {
        headParts.push(part(scrunchie, cloth, clothToon));
        headParts.push(part(() => bow(centre, axis, S), cloth, clothToon));
      }
    }
    attach("head", headParts);
  }

  // ── Hair that falls down the back, over the bones of the back ──
  if (shown("head") && style === "long") {
    const startY = J("neck")[1];
    // To the waist, as far down the back as `hairLength` takes it (no lower
    // than the hips).
    const endY = Math.max(
      J("hips")[1],
      mix(startY, J("spine")[1] - 0.02 * S, hairLength),
    );
    const toSkeleton = (p: V3): V3 => {
      const q = toBone(p);
      return [q[0] + head[0], q[1] + head[1], q[2] + head[2]];
    };
    const locks: THREE.BufferGeometry[] = [];
    const count = 11;
    for (let i = 0; i < count; i++) {
      const f = (i / (count - 1)) * 2 - 1;
      const a = Math.PI + f * 1.15;
      const pts: V3[] = [
        toSkeleton(scalp(0.82, a, 0.05)),
        toSkeleton(scalp(0.52, a, 0.057)),
        toSkeleton(scalp(0.3, a, 0.062)),
      ];
      // Down the back, outside the body, narrowing toward its ends and a
      // little more at the sides.
      for (const t of [0.12, 0.4, 0.7, 1]) {
        const y = mix(startY, endY, t);
        const body = torso(y);
        const across =
          Math.min(body.side * 0.85, 0.075 * S) * f * (1 - 0.25 * t);
        pts.push([
          body.x - body.back - 0.026 * S,
          y,
          across * (0.95 + 0.15 * t),
        ]);
      }
      locks.push(
        lock(pts, 0.19 * unit, 0.05 * unit, {
          up: [1, 0, 0],
          root: 0.2,
          round: i % 2 === 0,
        }),
      );
    }
    skinned(
      ["head", "neck", "chest", "spine"],
      [part(() => merged(locks), palette.hair, hairToon)],
    );
  }

  // ── The twin tails: their own skins, over their bones ──
  if (shown("head") && style === "twintails")
    for (const [side, z] of SIDES) {
      const names = [1, 2, 3, 4].map((i) => `twin tail ${side} ${i}`);
      const line = [...names, `twin tail ${side} tip`].map(J);
      skinned(
        ["head", `twin tail ${side} tip`],
        [
          illustrated
            ? part(() => illustratedTail(line, unit), hairLinear, flatHair)
            : part(() => twinTail(line, unit, z), palette.hair, hairToon),
        ],
      );
    }
  void darkHair;

  // ── What swings: the tails and the skirt ──
  const text: string[] = [];
  if (swing && shown("head") && style === "twintails")
    for (const [side] of SIDES)
      text.push(
        `sway "twin tail ${side} 1" {`,
        "stiffness 70",
        "damping 6",
        `radius ${num(0.045 * S)}`,
        "limit 0.3",
        `collide "head" radius ${num(0.125 * S)} position 0 ${num(0.1 * S)} 0`,
        `collide "chest" radius ${num(0.11 * S)} position ${num(-0.03 * S)} ${num(0.06 * S)} 0`,
        `collide "upper arm ${side}" radius ${num(0.05 * S)} to "forearm ${side}"`,
        "}",
      );
  if (swing && shown("hips"))
    for (let i = 1; i <= SKIRT_STRANDS; i++)
      text.push(
        `sway "skirt ${i}" {`,
        // Starched: it keeps its flare, and gravity pulls it in little.
        "stiffness 120",
        "damping 14",
        "gravity 2.5",
        `radius ${num(0.012 * S)}`,
        // Room to be lifted by a knee raised in a step or a kick, by a thigh
        // as thick as the leg is, so the leg does not show through it; stiff
        // and damped, so it does not fly.
        "limit 0.42",
        ...SIDES.map(
          ([side]) =>
            `collide "thigh ${side}" radius ${num(0.082 * S)} position 0 ${num(-0.07 * S)} 0 to "shin ${side}"`,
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
