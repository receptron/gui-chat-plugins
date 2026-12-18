// A `rig humanoid { … }`: a ready-made `skeleton`, with its bones' names, where
// they rest, and what a `clip` (a walk, a run, a jump) does with them.
//
// Nothing here moves a model or knows of one. A rig is worked out once, as the
// model is built, into numbers: bones, the keys of those that are turned, and
// where each foot is and when. The converter hands them to the same code a
// script's own `bone`, `ik` and `skinned` lines go to, so a seek, a player and
// a file read what they always read.
//
//   - **Layout** (`rigLayout`). Each kind is a table of joints in units of its
//     own, stretched by its proportions and then scaled as a whole, so that
//     `height` is the height it stands at whatever the proportions are.
//   - **Clip** (`bakeClip`). A gait is one cycle: when each foot is down, and a
//     pose as a function of the phase. A foot's place is worked out from where
//     the body is in the middle of the foot's time on the ground, so it stands
//     still while the body goes by, on a line or round a circle. Lengths are
//     shares of the leg and times go by its square root (a pendulum's), so a
//     kitten takes more and shorter steps than its mother.
//   - **Reach**. The body is carried as low as its legs need, and hardly lower:
//     each moment of a cycle is asked how far down every foot wants it, and it
//     goes down to the furthest and comes back up gently. That is what keeps
//     feet planted at any proportions, with no script choosing a height.
//
// A pose is a pure function of the phase (`Gait.pose`), and a foot's path one
// of the time (`footPath`): a later mix of two clips is a mix of their answers,
// before they are baked.
//
// A figure faces +x, its up is +y and its right is +z.

import * as THREE from "three";
import { at } from "./at";
import { limbOf, solveLimb } from "./ik";
import { MAX_POSE_KEYS } from "./pose";
import { animeBones } from "./animeBones";
import type { BipedKind, RigClipName, RigKind, RigOptionName } from "./types";

export const RIG_KINDS: readonly RigKind[] = [
  "humanoid",
  "chibi",
  "robot",
  "quadruped",
  "bird",
  "anime",
];
export const RIG_CLIPS: readonly RigClipName[] = ["walk", "run", "jump"];

/** The longest one clip runs, in seconds, and the most cycles it has: what is
 *  baked is known to fit before any of it is made. */
export const MAX_CLIP_SECONDS = 300;
export const MAX_CLIP_REPEATS = 64;

/** What a proportion may be, against the kind's own. */
export const RIG_PROPORTION_RANGE = [0.4, 2.5] as const;
/** The longest stride, against the gait's own. */
export const MAX_CLIP_STRIDE = 1.4;

/** How straight a leg is ever asked to be, as a share of its length. */
const LEG_REACH = 0.985;
/** How many places of a cycle the body's height is worked out from. */
const REACH_SAMPLES = 96;
/** How sharply the body comes back up from where its legs asked it down, in
 *  legs by the square of a cycle's share: over steps, and in a jump. */
const STEP_GIVE = 0.7;
const JUMP_GIVE = 9;
/** Keys a second, and the fewest a cycle: enough to be smooth, and few enough
 *  that some figures walking for a while are still a file that plays
 *  (`MAX_CLIP_SAMPLES`). A foot that strays between them has more. */
const CLIP_KEY_RATE = 30;
const LEAST_KEYS = 12;
/** The least a `lock` lasts, and the time between two lines of an `ik`. */
const MOMENT = 1e-3;

type Proportion = Exclude<
  RigOptionName,
  "height" | "spread" | "accent" | "skin" | "hair" | "eyes" | "outfit"
>;
export type RigProportions = Record<Proportion, number>;

const BODY: readonly Proportion[] = ["head", "neck", "body", "legs", "width"];
/** The proportions each kind has. */
export const RIG_PROPORTIONS: Record<RigKind, readonly Proportion[]> = {
  humanoid: [...BODY, "arms"],
  anime: [...BODY, "arms", "hairLength"],
  chibi: [...BODY, "arms"],
  robot: [...BODY, "arms"],
  quadruped: [...BODY, "ears", "tail"],
  bird: [...BODY, "tail", "wings"],
};

/** The height each kind stands at without a `height`. */
export const RIG_HEIGHTS: Record<RigKind, number> = {
  humanoid: 1.8,
  anime: 1.58,
  chibi: 1.2,
  robot: 1.6,
  quadruped: 1,
  bird: 0.7,
};

type V3 = [number, number, number];

export interface RigBone {
  name: string;
  parent?: string;
  /** Its joint at rest, in the skeleton's space. */
  at: V3;
  /** How it rests there: only a bird's wings are turned. */
  turn?: THREE.Quaternion;
}

/** A leg: the two bones that are turned, and the one that is placed. */
interface Leg {
  key: LegKey;
  upper: string;
  lower: string;
  foot: string;
  /** The way its middle joint bends. */
  pole: V3;
  /** From the foot's joint forward to what it rolls over. */
  toe: number;
}

type LegKey =
  "left" | "right" | "front left" | "front right" | "back left" | "back right";

export interface RigLayout {
  kind: RigKind;
  bones: RigBone[];
  legs: Leg[];
  proportions: RigProportions;
  /** What its lengths were multiplied by to stand at its height. */
  scale: number;
  height: number;
  /** A bird's wings, 0 folded to 1 spread, as they rest. */
  spread: number;
  /** Ends of chains that no joint marks, in the skeleton's space. */
  tips: Record<string, V3>;
}

const SIDES = [
  { side: "left", z: -1 },
  { side: "right", z: 1 },
] as const;

/** The joints of a kind that walks on two legs and has arms. */
interface BipedTable {
  ankle: number;
  shin: number;
  thigh: number;
  spine: number;
  chest: number;
  neck: number;
  headAt: number;
  head: number;
  hip: number;
  shoulder: V3;
  arm: [number, number];
  /** How far the arms rest out from hanging, in radians. */
  out: number;
  toe: number;
}

const BIPEDS: Record<BipedKind, BipedTable> = {
  // Six and a half heads tall: long legs, a short narrow body, a fine neck.
  anime: {
    ankle: 0.07,
    shin: 0.37,
    thigh: 0.36,
    spine: 0.09,
    chest: 0.14,
    neck: 0.2,
    headAt: 0.095,
    head: 0.27,
    hip: 0.083,
    shoulder: [0, 0.18, 0.15],
    arm: [0.245, 0.215],
    out: 0.2,
    toe: 0.1,
  },
  humanoid: {
    ankle: 0.08,
    shin: 0.43,
    thigh: 0.45,
    spine: 0.1,
    chest: 0.2,
    neck: 0.26,
    headAt: 0.05,
    head: 0.36,
    hip: 0.1,
    shoulder: [0, 0.19, 0.2],
    arm: [0.29, 0.26],
    out: 0.35,
    toe: 0.1,
  },
  chibi: {
    ankle: 0.06,
    shin: 0.14,
    thigh: 0.14,
    spine: 0.06,
    chest: 0.1,
    neck: 0.14,
    headAt: 0.02,
    head: 0.52,
    hip: 0.085,
    shoulder: [0, 0.08, 0.14],
    arm: [0.12, 0.11],
    out: 0.6,
    toe: 0.07,
  },
  robot: {
    ankle: 0.1,
    shin: 0.3,
    thigh: 0.3,
    spine: 0.1,
    chest: 0.18,
    neck: 0.3,
    headAt: 0.07,
    head: 0.36,
    hip: 0.13,
    shoulder: [0, 0.2, 0.31],
    arm: [0.27, 0.25],
    out: 0.12,
    toe: 0.11,
  },
};

type Draft = Pick<RigLayout, "bones" | "legs" | "tips"> & { crown: number };

function bipedDraft(kind: BipedKind, p: RigProportions): Draft {
  const t = BIPEDS[kind];
  const knee = t.ankle + t.shin * p.legs;
  const hip = knee + t.thigh * p.legs;
  const spine = hip + t.spine * p.body;
  const chest = spine + t.chest * p.body;
  const neck = chest + t.neck * p.body;
  const head = neck + t.headAt * p.neck;
  const bones: RigBone[] = [
    { name: "hips", at: [0, hip, 0] },
    { name: "spine", parent: "hips", at: [0, spine, 0] },
    { name: "chest", parent: "spine", at: [0, chest, 0] },
    { name: "neck", parent: "chest", at: [0, neck, 0] },
    { name: "head", parent: "neck", at: [0, head, 0] },
  ];
  const tips: Draft["tips"] = { head: [0, head + t.head * p.head, 0] };
  const legs: Leg[] = [];
  for (const { side, z } of SIDES) {
    const [x, y, wide] = t.shoulder;
    const shoulder: V3 = [x, chest + y * p.body, z * wide * p.width];
    const down = (from: V3, length: number): V3 => [
      from[0],
      from[1] - Math.cos(t.out) * length * p.arms,
      from[2] + z * Math.sin(t.out) * length * p.arms,
    ];
    const elbow = down(shoulder, t.arm[0]);
    const wrist = down(elbow, t.arm[1]);
    const across = z * t.hip * p.width;
    bones.push(
      { name: `upper arm ${side}`, parent: "chest", at: shoulder },
      { name: `forearm ${side}`, parent: `upper arm ${side}`, at: elbow },
      { name: `hand ${side}`, parent: `forearm ${side}`, at: wrist },
      { name: `thigh ${side}`, parent: "hips", at: [0, hip, across] },
      { name: `shin ${side}`, parent: `thigh ${side}`, at: [0, knee, across] },
      {
        name: `foot ${side}`,
        parent: `shin ${side}`,
        at: [0, t.ankle, across],
      },
    );
    legs.push({
      key: side,
      upper: `thigh ${side}`,
      lower: `shin ${side}`,
      foot: `foot ${side}`,
      pole: [1, 0, 0],
      toe: t.toe,
    });
  }
  // An anime figure's fingers, twin tails and skirt are bones too.
  if (kind === "anime") animeBones(bones, tips, p);
  return { bones, legs, tips, crown: head + t.head * p.head };
}

function quadrupedDraft(p: RigProportions): Draft {
  const { legs: l, body: b, neck: n, head: h, width: w, tail } = p;
  const hip = 0.58 * l;
  const neck: V3 = [0.34 * b, hip + 0.09, 0];
  const head: V3 = [neck[0] + 0.08 * n, neck[1] + 0.1 * n, 0];
  const bones: RigBone[] = [
    { name: "hips", at: [-0.32 * b, hip + 0.03, 0] },
    { name: "spine", parent: "hips", at: [-0.08 * b, hip + 0.05, 0] },
    { name: "chest", parent: "spine", at: [0.16 * b, hip + 0.04, 0] },
    { name: "neck", parent: "chest", at: neck },
    { name: "head", parent: "neck", at: head },
  ];
  // Up and over, as a cat that is pleased carries it.
  const tailAt: V3[] = [[-0.45 * b, hip + 0.08, 0]];
  for (const [x, y] of [
    [-0.12, 0.05],
    [-0.1, 0.12],
    [-0.02, 0.15],
    [0.05, 0.13],
  ] as const) {
    const from = at(tailAt, tailAt.length - 1);
    tailAt.push([from[0] + x * tail, from[1] + y * tail, 0]);
  }
  tailAt.slice(0, 4).forEach((place, index) =>
    bones.push({
      name: `tail ${index + 1}`,
      parent: index === 0 ? "hips" : `tail ${index}`,
      at: place,
    }),
  );
  const legs: Leg[] = [];
  for (const end of ["front", "back"] as const)
    for (const { side, z } of SIDES) {
      const key = `${end} ${side}` as const;
      const front = end === "front";
      const x = (front ? 0.24 : -0.31) * b;
      const across = z * 0.115 * w;
      const joints: [V3, V3, V3] = front
        ? [
            [x, hip, across],
            [x - 0.08 * l, 0.33 * l, across],
            [x + 0.01 * l, 0.085 * l, across],
          ]
        : [
            [x, hip, across],
            [x + 0.09 * l, 0.35 * l, across],
            [x - 0.09 * l, 0.16 * l, across],
          ];
      bones.push(
        {
          name: `thigh ${key}`,
          parent: front ? "chest" : "hips",
          at: joints[0],
        },
        { name: `shin ${key}`, parent: `thigh ${key}`, at: joints[1] },
        { name: `foot ${key}`, parent: `shin ${key}`, at: joints[2] },
      );
      legs.push({
        key,
        upper: `thigh ${key}`,
        lower: `shin ${key}`,
        foot: `foot ${key}`,
        pole: front ? [-1, 0, 0] : [1, 0, 0],
        toe: (front ? 0.045 : 0.06) * l,
      });
    }
  return {
    bones,
    legs,
    tips: { tail: at(tailAt, 4) },
    crown: head[1] + 0.29 * h,
  };
}

/** A wing spread level to its side, and folded along the body. Its parts are
 *  drawn along +z (the left one's along -z), its leading edge to +x. */
const WING_FOLD = new THREE.Quaternion()
  .setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, -1, 0),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(-1, 0, 0),
    ),
  )
  .premultiply(
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.45),
  );
const mirrored = (turn: THREE.Quaternion): THREE.Quaternion =>
  new THREE.Quaternion(-turn.x, -turn.y, turn.z, turn.w);

/** The three turns of a wing: `open` from 0 (folded) to 1, and raised by `up`
 *  radians, its outer parts lagging by `lag`. */
function wingTurns(
  z: 1 | -1,
  open: number,
  up = 0,
  lag = 0,
): [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion] {
  const sided = (turn: THREE.Quaternion): THREE.Quaternion =>
    z > 0 ? turn : mirrored(turn);
  const spread = euler(-up, 0, 0);
  const part = (fold: number): THREE.Quaternion =>
    sided(euler(-lag, 0, 0).slerp(euler(0, fold, 0), 1 - open));
  return [
    sided(WING_FOLD.clone().slerp(spread, open)),
    part(-0.12),
    part(-0.1),
  ];
}

function birdDraft(p: RigProportions, spread: number): Draft {
  const { legs: l, body: b, neck: n, head: h, width: w, tail, wings } = p;
  const hip = 0.34 * l;
  const neck: V3 = [0.13 * b, hip + 0.33 * b, 0];
  const head: V3 = [neck[0] + 0.03 * n, neck[1] + 0.07 * n, 0];
  const bones: RigBone[] = [
    { name: "hips", at: [0, hip + 0.06 * b, 0] },
    { name: "chest", parent: "hips", at: [0.04 * b, hip + 0.17 * b, 0] },
    { name: "neck", parent: "chest", at: neck },
    { name: "head", parent: "neck", at: head },
    { name: "tail", parent: "hips", at: [-0.2 * b, hip + 0.08 * b, 0] },
  ];
  const legs: Leg[] = [];
  for (const { side, z } of SIDES) {
    const [wing, fore, tip] = wingTurns(z, spread);
    const shoulder = new THREE.Vector3(
      0.1 * b,
      hip + 0.27 * b,
      z * 0.135 * w * Math.sqrt(b),
    );
    const out = (length: number): THREE.Vector3 =>
      new THREE.Vector3(0, 0, z * length * wings);
    const turned = wing.clone().multiply(fore);
    const elbow = shoulder.clone().add(out(0.15).applyQuaternion(wing));
    const wrist = elbow.clone().add(out(0.16).applyQuaternion(turned));
    const across = z * 0.075 * w;
    bones.push(
      { name: `wing ${side}`, parent: "chest", at: [0, 0, 0], turn: wing },
      {
        name: `forewing ${side}`,
        parent: `wing ${side}`,
        at: [0, 0, 0],
        turn: fore,
      },
      {
        name: `wingtip ${side}`,
        parent: `forewing ${side}`,
        at: [0, 0, 0],
        turn: tip,
      },
      { name: `thigh ${side}`, parent: "hips", at: [0, hip, across] },
      {
        name: `shin ${side}`,
        parent: `thigh ${side}`,
        at: [-0.07 * l, 0.18 * l, across],
      },
      {
        name: `foot ${side}`,
        parent: `shin ${side}`,
        at: [0, 0.03 * l, across],
      },
    );
    const placed = bones.slice(-6);
    at(placed, 0).at = shoulder.toArray();
    at(placed, 1).at = elbow.toArray();
    at(placed, 2).at = wrist.toArray();
    legs.push({
      key: side,
      upper: `thigh ${side}`,
      lower: `shin ${side}`,
      foot: `foot ${side}`,
      pole: [-1, 0, 0],
      toe: 0.06 * l,
    });
  }
  return {
    bones,
    legs,
    tips: {
      tail: [-0.2 * b - 0.24 * tail, hip + 0.08 * b + 0.05 * tail, 0],
    },
    crown: head[1] + 0.2 * h,
  };
}

/** A rig's bones at a height and at proportions that were checked. */
export function rigLayout(
  kind: RigKind,
  proportions: RigProportions,
  height: number,
  spread = 0,
): RigLayout {
  const { crown, bones, legs, tips } =
    kind === "quadruped"
      ? quadrupedDraft(proportions)
      : kind === "bird"
        ? birdDraft(proportions, spread)
        : bipedDraft(kind, proportions);
  const scale = height / crown;
  const scaled = ([x, y, z]: V3): V3 => [x * scale, y * scale, z * scale];
  return {
    kind,
    bones: bones.map((bone) => ({ ...bone, at: scaled(bone.at) })),
    legs: legs.map((leg) => ({ ...leg, toe: leg.toe * scale })),
    tips: Object.fromEntries(
      Object.entries(tips).map(([name, place]) => [name, scaled(place)]),
    ),
    proportions,
    scale,
    height,
    spread,
  };
}

// ── Gaits ──────────────────────────────────────────────────────────────────

const TURN = 2 * Math.PI;

/** Turned about x, then y, then z, in radians: for a figure that faces +x a
 *  +z turn lifts its front (and swings a hanging arm forward), a +y turn is to
 *  its left, and a +x turn lowers its right side. */
function euler(x: number, y: number, z: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "ZYX"));
}

const clamped = (value: number): number => Math.min(1, Math.max(0, value));
const eased = (value: number): number => {
  const share = clamped(value);
  return share * share * (3 - 2 * share);
};
/** 0 at both ends and 1 in the middle, level at all three. */
const hump = (value: number): number => {
  const share = clamped(value);
  return 16 * share * share * (1 - share) * (1 - share);
};

/** A curve through places with a slope at each (cubic Hermite): `[when, what,
 *  slope]`, earliest first. */
function curve(
  knots: readonly (readonly [number, number, number])[],
  time: number,
): number {
  const next = knots.findIndex(([when]) => when > time);
  if (next < 0) return at(knots, knots.length - 1)[1];
  if (next === 0) return at(knots, 0)[1];
  const [from, a, slopeA] = at(knots, next - 1);
  const [to, b, slopeB] = at(knots, next);
  const span = to - from;
  const u = (time - from) / span;
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    a * (2 * u3 - 3 * u2 + 1) +
    b * (3 * u2 - 2 * u3) +
    span * (slopeA * (u3 - 2 * u2 + u) + slopeB * (u3 - u2))
  );
}

/** What the bones do at a moment of a cycle, besides the legs. */
interface RigPose {
  /** How far the first bone is from its rest, in legs, in the figure's own
   *  axes: forward, up, to the right. */
  shift: V3;
  /** The turn of each bone that has one, from identity: not from its rest. */
  turns: Record<string, THREE.Quaternion>;
}

/** When a foot is down: from `phase` of the cycle, for `duty` of it, the last
 *  `roll` of it on its toe. */
interface Contact {
  phase: number;
  duty: number;
  roll: number;
}

interface Gait {
  /** Seconds a cycle, for a leg 1 long. */
  period: number;
  /** How far a cycle goes, in legs. */
  stride: number;
  contacts: Partial<Record<LegKey, Contact>>;
  /** How far a foot is from the body's middle line, as a share of rest. */
  narrow: number;
  /** How high a foot is carried, in legs, and how far it is tipped, in
   *  radians, as it leaves the ground. */
  lift: number;
  tilt: number;
  /** How far along a cycle the body is, 0 to 1: evenly without it. */
  along?: (phase: number) => number;
  /** How high off the ground the whole figure is, in legs: its feet too. */
  rise?: (phase: number) => number;
  pose: (phase: number) => RigPose;
}

const opposite = (
  phase: number,
  duty: number,
  roll: number,
): Gait["contacts"] => ({
  left: { phase, duty, roll },
  right: { phase: phase + 0.5, duty, roll },
});

/** How each two-legged kind carries itself. */
interface Manner {
  period: number;
  stride: number;
  bob: number;
  sway: number;
  roll: number;
  twist: number;
  lean: number;
  arms: number;
  elbows: number;
  /** How far the arms hang in from where they rest. */
  in: number;
}

const WALKS: Record<BipedKind, Manner> = {
  anime: {
    period: 1.05,
    stride: 1.15,
    bob: 0.04,
    sway: 0.05,
    roll: 0.08,
    twist: 0.16,
    lean: 0.04,
    arms: 0.55,
    elbows: 0.4,
    in: 0.16,
  },
  humanoid: {
    period: 1.12,
    stride: 1.2,
    bob: 0.034,
    sway: 0.03,
    roll: 0.05,
    twist: 0.12,
    lean: 0.07,
    arms: 0.5,
    elbows: 0.35,
    in: 0.24,
  },
  chibi: {
    period: 1.15,
    stride: 1.3,
    bob: 0.06,
    sway: 0.1,
    roll: 0.11,
    twist: 0.2,
    lean: 0.03,
    arms: 0.75,
    elbows: 0.3,
    in: 0.2,
  },
  robot: {
    period: 1.3,
    stride: 1.2,
    bob: 0.035,
    sway: 0.06,
    roll: 0.06,
    twist: 0.1,
    lean: 0,
    arms: 0.45,
    elbows: 0.6,
    in: 0.02,
  },
};

const wave = (phase: number, offset = 0): number =>
  Math.sin(TURN * (phase - offset));

/** Both arms: swung forward (+) or back, bent, and let in from their rest. */
function arms(
  swing: readonly [number, number],
  elbows: readonly [number, number],
  inward: number,
): RigPose["turns"] {
  const turns: RigPose["turns"] = {};
  SIDES.forEach(({ side, z }, index) => {
    turns[`upper arm ${side}`] = euler(z * inward, 0, at(swing, index));
    turns[`forearm ${side}`] = euler(0, 0, at(elbows, index));
    turns[`hand ${side}`] = euler(0, 0, 0.12);
  });
  return turns;
}

function bipedGait(kind: BipedKind, clip: RigClipName): Gait {
  const m = WALKS[kind];
  if (clip === "walk")
    return {
      period: m.period,
      stride: m.stride,
      contacts: opposite(0, 0.6, 0.16),
      narrow: kind === "humanoid" ? 0.75 : 0.95,
      lift: kind === "robot" ? 0.16 : 0.11,
      tilt: kind === "robot" ? 0.25 : 0.65,
      pose: (p) => {
        // (The left foot comes down at 0, ahead; the left arm is back.)
        const stance = wave(p, 0.05);
        const ahead = Math.cos(TURN * p);
        return {
          shift: [
            0,
            -m.bob * Math.cos(2 * TURN * (p - 0.05)),
            -m.sway * stance,
          ],
          turns: {
            hips: euler(m.roll * stance, -m.twist * ahead, 0),
            spine: euler(-m.roll * 0.6 * stance, m.twist * ahead, -m.lean),
            chest: euler(-m.roll * 0.4 * stance, m.twist * 0.8 * ahead, 0),
            neck: euler(0, -m.twist * 0.4 * ahead, 0),
            head: euler(
              (kind === "chibi" ? 0.6 : 0) * m.roll * stance,
              -m.twist * 0.4 * ahead,
              m.lean + 0.03 * Math.cos(2 * TURN * (p - 0.1)),
            ),
            ...arms(
              [-m.arms * ahead, m.arms * ahead],
              [m.elbows * (1 - 0.5 * ahead), m.elbows * (1 + 0.5 * ahead)],
              m.in,
            ),
          },
        };
      },
    };
  if (clip === "run")
    return {
      period: m.period * 0.64,
      stride: kind === "humanoid" ? 2.5 : 2.2,
      contacts: opposite(0, 0.32, 0.12),
      narrow: 0.6,
      lift: 0.34,
      tilt: kind === "robot" ? 0.4 : 0.9,
      pose: (p) => {
        const stance = wave(p, -0.09);
        const ahead = Math.cos(TURN * (p + 0.02));
        return {
          shift: [
            0,
            -(m.bob + 0.03) * Math.cos(2 * TURN * (p - 0.15)),
            -m.sway * 0.5 * stance,
          ],
          turns: {
            hips: euler(m.roll * stance, -m.twist * 1.4 * ahead, -0.08),
            spine: euler(0, m.twist * 1.5 * ahead, -0.1),
            chest: euler(0, m.twist * 1.3 * ahead, -0.04),
            neck: euler(0, -m.twist * 0.7 * ahead, 0.08),
            head: euler(0, -m.twist * 0.7 * ahead, 0.1),
            ...arms(
              [-0.1 - 0.95 * ahead, -0.1 + 0.95 * ahead],
              [1.5 - 0.3 * ahead, 1.5 + 0.3 * ahead],
              m.in * 0.7,
            ),
          },
        };
      },
    };
  return {
    ...JUMP,
    contacts: {
      left: jumpContact(0.36, 0.66),
      right: jumpContact(0.36, 0.66),
    },
    pose: (p) => {
      // Down, up off the toes, and down again to soften the landing.
      const { crouch, air } = jumpShape(p);
      const swing = curve(
        [
          [0, 0, 0],
          [0.22, -1.1, 0],
          [0.42, 2.3, 0],
          [0.68, 1, -5],
          [0.8, 0.1, 0],
          [1, 0, 0],
        ],
        p,
      );
      return {
        shift: [-0.06 * crouch, 0, 0],
        turns: {
          hips: euler(0, 0, -0.3 * crouch),
          spine: euler(0, 0, -0.35 * crouch + 0.08 * air),
          chest: euler(0, 0, -0.1 * crouch + 0.06 * air),
          neck: euler(0, 0, 0.3 * crouch),
          head: euler(0, 0, 0.35 * crouch),
          ...arms(
            [swing, swing],
            [0.35 + 0.5 * crouch, 0.35 + 0.5 * crouch],
            m.in * (1 - air),
          ),
        },
      };
    },
  };
}

/** When the body leaves the ground in a jump and when it is back. */
const LEAP = [0.36, 0.66] as const;
const LEAP_HEIGHT = 0.5;

/** A foot of a jump: up at `off` and down at `on` of a cycle that begins and
 *  ends standing. */
const jumpContact = (off: number, on: number): Contact => ({
  phase: on,
  duty: 1 - on + off,
  roll: 0.1,
});

/** How deep the body is in its crouch, and how far into the air, 0 to 1. */
function jumpShape(p: number): { crouch: number; air: number } {
  return {
    crouch: curve(
      [
        [0, 0, 0],
        [0.22, 1, 0],
        [0.36, 0, -3],
        [0.5, 0, 0],
        [0.66, 0.1, 3],
        [0.77, 0.75, 0],
        [1, 0, 0],
      ],
      p,
    ),
    air: Math.sin(Math.PI * clamped((p - LEAP[0]) / (LEAP[1] - LEAP[0]))),
  };
}

const JUMP = {
  period: 1.45,
  stride: 1.5,
  narrow: 1,
  lift: 0.12,
  tilt: 0.75,
  along: (p: number): number =>
    curve(
      [
        [0, 0, 0],
        [0.2, 0.01, 0.1],
        [LEAP[0], 0.16, 2.2],
        [LEAP[1], 0.84, 2.2],
        [0.8, 0.99, 0.1],
        [1, 1, 0],
      ],
      p,
    ),
  rise: (p: number): number => {
    const u = clamped((p - LEAP[0]) / (LEAP[1] - LEAP[0]));
    return LEAP_HEIGHT * 4 * u * (1 - u);
  },
};
/** How far a crouch lowers the body, in legs. */
const CROUCH = 0.3;

/** A tail's four joints: each a little later than the one before it. */
function tail(
  side: (index: number) => number,
  up: (index: number) => number,
): RigPose["turns"] {
  return Object.fromEntries(
    [1, 2, 3, 4].map((index) => [
      `tail ${index}`,
      euler(0, side(index), up(index)),
    ]),
  );
}

function quadrupedGait(clip: RigClipName, p: RigProportions): Gait {
  // A long body on short legs rocks less: they would not reach the ground.
  const rocks = Math.min(1, p.legs / p.body);
  if (clip === "walk")
    return {
      period: 1.35,
      stride: 1.3,
      // One foot after another: back left, front left, back right, front right.
      contacts: {
        "back left": { phase: 0, duty: 0.66, roll: 0.16 },
        "front left": { phase: 0.25, duty: 0.64, roll: 0.12 },
        "back right": { phase: 0.5, duty: 0.66, roll: 0.16 },
        "front right": { phase: 0.75, duty: 0.64, roll: 0.12 },
      },
      narrow: 0.62,
      lift: 0.13,
      tilt: 0.6,
      pose: (p) => {
        const hind = wave(p, 0.05);
        const fore = wave(p, 0.3);
        const ahead = Math.cos(TURN * p);
        const aheadFront = Math.cos(TURN * (p - 0.25));
        return {
          shift: [0, -0.014 * Math.cos(2 * TURN * (p - 0.05)), -0.03 * hind],
          turns: {
            hips: euler(0.07 * hind, -0.1 * ahead, 0.015 * wave(2 * p)),
            spine: euler(-0.05 * hind, 0.05 * (ahead + aheadFront), 0),
            chest: euler(
              0.06 * fore - 0.02 * hind,
              0.05 * ahead - 0.1 * aheadFront,
              0.02 * wave(2 * p, 0.1),
            ),
            neck: euler(0, 0.04 * aheadFront, 0.05 * wave(2 * p, 0.2)),
            head: euler(
              0.05 * fore,
              0.04 * aheadFront,
              -0.06 * wave(2 * p, 0.26),
            ),
            ...tail(
              (index) => 0.16 * wave(p, 0.1 + 0.11 * index),
              (index) => 0.06 * wave(2 * p, 0.12 * index),
            ),
          },
        };
      },
    };
  if (clip === "run")
    return {
      period: 0.86,
      stride: 2.9,
      // A gallop: it gathers itself, and stretches out.
      contacts: {
        "back left": { phase: 0, duty: 0.27, roll: 0.1 },
        "back right": { phase: 0.1, duty: 0.27, roll: 0.1 },
        "front left": { phase: 0.46, duty: 0.25, roll: 0.08 },
        "front right": { phase: 0.57, duty: 0.25, roll: 0.08 },
      },
      narrow: 0.75,
      lift: 0.3,
      tilt: 0.9,
      pose: (p) => {
        // 1 when its feet are under it, -1 when it is stretched out.
        const gather = rocks * Math.cos(TURN * (p - 0.93));
        const pitch = rocks * Math.cos(TURN * (p - 0.33));
        return {
          shift: [0.04 * pitch, 0.05 * Math.cos(2 * TURN * (p - 0.42)), 0],
          turns: {
            hips: euler(0, 0, 0.1 * pitch + 0.26 * gather),
            spine: euler(0, 0, -0.24 * gather),
            chest: euler(0, 0, -0.24 * gather),
            neck: euler(0, 0, 0.1 * gather - 0.12 - 0.06 * pitch),
            head: euler(0, 0, 0.12 * gather + 0.1 - 0.04 * pitch),
            ...tail(
              (index) => 0.05 * wave(p, 0.1 * index),
              (index) =>
                (index === 1 ? 0.55 : 0.12) - 0.16 * wave(p, 0.1 * index),
            ),
          },
        };
      },
    };
  const back = jumpContact(0.39, 0.72);
  const front = jumpContact(0.3, 0.62);
  return {
    ...JUMP,
    period: 1.7,
    stride: 2.3,
    contacts: {
      "back left": back,
      "back right": back,
      "front left": front,
      "front right": front,
    },
    pose: (p) => {
      const { crouch, air } = jumpShape(p);
      const pitch =
        rocks *
        curve(
          [
            [0, 0, 0],
            [0.2, -0.02, 0.4],
            [0.36, 0.34, 0],
            [0.66, -0.3, 0],
            [0.82, 0.04, 0],
            [1, 0, 0],
          ],
          p,
        );
      return {
        shift: [-0.1 * crouch, 0, 0],
        turns: {
          hips: euler(0, 0, pitch),
          spine: euler(0, 0, 0.08 * air),
          chest: euler(0, 0, 0.06 * air),
          neck: euler(0, 0, 0.16 * crouch - 0.5 * pitch),
          head: euler(0, 0, 0.12 * crouch - 0.45 * pitch),
          ...tail(
            (index) => 0.2 * crouch * wave(4 * p, 0.12 * index),
            (index) => (index === 1 ? 0.5 : 0.1) * air - 0.1 * crouch,
          ),
        },
      };
    },
  };
}

function birdGait(clip: RigClipName, spread: number): Gait {
  const wings = (open: number, up: number, lag: number): RigPose["turns"] =>
    Object.fromEntries(
      SIDES.flatMap(({ side, z }) =>
        wingTurns(z, Math.max(spread, clamped(open)), up, lag).map(
          (turn, index) => [
            `${at(["wing", "forewing", "wingtip"], index)} ${side}`,
            turn,
          ],
        ),
      ),
    );
  if (clip === "walk")
    return {
      period: 1.25,
      stride: 1.3,
      contacts: opposite(0, 0.62, 0.14),
      narrow: 0.55,
      lift: 0.22,
      tilt: 0.8,
      pose: (p) => {
        const stance = wave(p, 0.05);
        const ahead = Math.cos(TURN * p);
        // The head goes forward at once and then waits for the body.
        const bob = wave(2 * p, 0.05) + 0.3 * wave(4 * p, 0.1);
        return {
          shift: [0, -0.03 * Math.cos(2 * TURN * (p - 0.05)), -0.06 * stance],
          turns: {
            hips: euler(0.08 * stance, -0.1 * ahead, 0.02 * bob),
            chest: euler(-0.05 * stance, 0.08 * ahead, 0),
            neck: euler(0, 0.02 * ahead, -0.3 * bob),
            head: euler(0, 0, 0.28 * bob),
            tail: euler(0, 0.12 * stance, 0.08 * bob),
            ...wings(0.05 + 0.03 * bob, 0, 0),
          },
        };
      },
    };
  if (clip === "run")
    return {
      period: 0.8,
      stride: 2.3,
      contacts: opposite(0, 0.34, 0.12),
      narrow: 0.5,
      lift: 0.4,
      tilt: 1,
      pose: (p) => {
        const beat = wave(2 * p, 0.1);
        const ahead = Math.cos(TURN * p);
        return {
          shift: [0, -0.07 * Math.cos(2 * TURN * (p - 0.15)), 0],
          turns: {
            hips: euler(0.06 * wave(p, 0), -0.12 * ahead, -0.22),
            chest: euler(0, 0.12 * ahead, 0.02 * beat),
            neck: euler(0, 0, 0.1),
            head: euler(0, 0, 0.14),
            tail: euler(0, 0, 0.2 + 0.08 * beat),
            ...wings(0.62, 0.45 + 0.4 * beat, 0.3 * wave(2 * p, 0.25)),
          },
        };
      },
    };
  return {
    ...JUMP,
    period: 1.9,
    stride: 2.2,
    contacts: {
      left: jumpContact(0.36, 0.66),
      right: jumpContact(0.36, 0.66),
    },
    rise: (p) => 1.8 * JUMP.rise(p),
    pose: (p) => {
      const { crouch, air } = jumpShape(p);
      const open = eased((p - 0.16) / 0.16) * (1 - eased((p - 0.72) / 0.2));
      // Three beats, the first down as it leaves the ground.
      const beat = open * Math.cos(TURN * 3 * ((p - 0.28) / 0.5));
      const late = open * Math.cos(TURN * 3 * ((p - 0.32) / 0.5));
      return {
        shift: [-0.05 * crouch, 0, 0],
        turns: {
          hips: euler(0, 0, -0.25 * crouch + 0.14 * air),
          chest: euler(0, 0, 0),
          neck: euler(0, 0, 0.2 * crouch - 0.1 * air),
          head: euler(0, 0, 0.1 * crouch),
          tail: euler(0, 0, -0.35 * air + 0.2 * crouch),
          ...wings(open, 0.25 * open + 0.8 * beat, 0.35 * late),
        },
      };
    },
  };
}

function gaitOf(layout: RigLayout, clip: RigClipName): Gait {
  if (layout.kind === "quadruped")
    return quadrupedGait(clip, layout.proportions);
  if (layout.kind === "bird") return birdGait(clip, layout.spread);
  return bipedGait(layout.kind, clip);
}

// ── Baking ─────────────────────────────────────────────────────────────────

/** A `clip` line, its numbers read. */
export interface RigClipAsked {
  name: RigClipName;
  repeat?: number;
  speed?: number;
  duration?: number;
  stride?: number;
  around?: number;
}

/** What a clip came to, for the report. */
export interface RigClip {
  name: RigClipName;
  repeat: number;
  /** Seconds, all of it. */
  duration: number;
  /** How far it goes, along its line or round its circle. */
  distance: number;
  /** The circle's radius. */
  around?: number;
}

/** A line of a foot's `ik`: `to` for a lock. */
export interface RigSpan {
  from: number;
  to?: number;
  position: V3;
  /** Its turn from how it rests, in the skeleton's axes. */
  turn: THREE.Quaternion;
}

/** The keys of one bone, from its rest: `times` is shared by all of them. */
export interface RigMotion {
  /** `x y z` a key. */
  position?: number[];
  /** `x y z w` a key. */
  turn: number[];
}

export interface BakedClip {
  clip: RigClip;
  times: number[];
  /** By the bone's name. */
  motions: Map<string, RigMotion>;
  /** By the foot's name, of the first cycle: each other is that one, moved. */
  spans: Map<string, RigSpan[]>;
}

/** Where a foot is. */
interface FootPose {
  position: THREE.Vector3;
  /** Which way it points, in radians to the left of +x. */
  heading: number;
  /** How far its heel is up over its toe, in radians. */
  tilt: number;
  /** Flat on the ground, and still. */
  flat: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

/** A clip as functions of its time, before it is baked: what a `dance` mixes
 *  with its other moves (`dance.ts`), and what `bakeClip` writes as keys. */
export interface ClipMotion {
  gait: Gait;
  period: number;
  repeat: number;
  duration: number;
  /** How far a cycle goes. */
  cycle: number;
  around?: number;
  legs: ClipLeg[];
  /** The first bone, the one that is placed. */
  first: RigBone;
  /** Where the joint of a bone rests. */
  joint: (name: string) => THREE.Vector3;
  /** The body at a time, `lowered` by as much. */
  poseAt: (
    time: number,
    lowered: number,
  ) => { pose: RigPose; place: THREE.Vector3; turn: THREE.Quaternion };
  footAt: (limb: ClipLeg, time: number) => FootPose;
  /** How far the body is carried down at a time, for its legs to reach. */
  loweredAt: (time: number) => number;
  /** The shares of a cycle at which a foot lands or leaves the ground. */
  changes: number[];
  /** Where the body is over the ground after so far, and which way it faces. */
  wayAt: (distance: number) => { place: THREE.Vector3; heading: number };
  /** How far along it is at a time. */
  bodyAt: (time: number) => number;
}

/** A leg of a layout, and the lengths a clip reads off it. */
export interface ClipLeg {
  leg: Leg;
  hip: THREE.Vector3;
  ankle: THREE.Vector3;
  length: number;
}

/** Work out a clip. `refuse` makes the error of what cannot be. */
export function bakeClip(
  layout: RigLayout,
  asked: RigClipAsked,
  refuse: (why: string) => Error,
): BakedClip {
  return bakeClipKeys(layout, asked, clipMotion(layout, asked, refuse));
}

/** A clip's motion as functions of its time: its pace, its way, its feet and
 *  how low its body goes. */
export function clipMotion(
  layout: RigLayout,
  asked: RigClipAsked,
  refuse: (why: string) => Error,
): ClipMotion {
  const gait = gaitOf(layout, asked.name);
  const bones = new Map(layout.bones.map((bone) => [bone.name, bone]));
  const bone = (name: string): RigBone => {
    const found = bones.get(name);
    if (!found) throw new Error(`a rig without its ${name}`);
    return found;
  };
  const joint = (name: string): THREE.Vector3 =>
    new THREE.Vector3(...bone(name).at);

  // ── The legs, and the pace they give ──
  const legs = layout.legs.map((leg) => {
    const [hip, knee, ankle] = [leg.upper, leg.lower, leg.foot].map(joint) as [
      THREE.Vector3,
      THREE.Vector3,
      THREE.Vector3,
    ];
    const length = hip.distanceTo(knee) + knee.distanceTo(ankle);
    return { leg, hip, ankle, length };
  });
  const leg = Math.min(...legs.map(({ length }) => length));
  const natural = gait.stride * leg;
  let cycle = natural * (asked.stride ?? 1);
  let repeat = asked.repeat ?? 1;
  const { around } = asked;
  if (around !== undefined) {
    const least = layout.height * 0.75;
    if (!(around >= least))
      throw refuse(
        `goes \`around\` a circle too small for it: a radius of ${short(around)}, and it needs ${short(least)} or more`,
      );
    if (asked.repeat === undefined) {
      if (!(cycle > 0))
        throw refuse(
          "goes `around` with a `stride` of 0, which gets nowhere: give it a `stride`, or leave out `around`",
        );
      // As many as close the circle, each as near as can be to what was asked.
      repeat = Math.max(1, Math.round((TURN * around) / cycle));
      cycle = (TURN * around) / repeat;
    }
  }
  if (repeat > MAX_CLIP_REPEATS)
    throw refuse(
      `repeats its \`${asked.name}\` ${repeat} times, and the most is ${MAX_CLIP_REPEATS}${around === undefined || asked.repeat !== undefined ? "" : " — go `around` a smaller circle"}`,
    );
  const period =
    asked.duration === undefined
      ? (gait.period * Math.sqrt(leg)) / (asked.speed ?? 1)
      : asked.duration / repeat;
  const duration = period * repeat;
  if (duration > MAX_CLIP_SECONDS * (1 + 1e-9))
    throw refuse(
      `runs its \`${asked.name}\` for ${short(duration)} s, and the most is ${MAX_CLIP_SECONDS} s — ${
        around !== undefined && asked.repeat === undefined
          ? "go `around` a smaller circle"
          : "a lower `repeat`"
      }${asked.duration === undefined ? ", or a higher `speed`" : ""}`,
    );
  if (period < 0.1)
    throw refuse(
      `has a \`${asked.name}\` of ${short(period)} s a cycle, too quick to be seen: 0.1 s is the least`,
    );

  // ── The way ──
  const bodyAt = (time: number): number => {
    const turns = time / period;
    const whole = Math.floor(turns + 1e-9);
    const phase = Math.max(0, turns - whole);
    return (whole + (gait.along ? gait.along(phase) : phase)) * cycle;
  };
  /** Where the middle of the body is over the ground after `distance`. */
  const wayAt = (
    distance: number,
  ): { place: THREE.Vector3; heading: number } => {
    if (around === undefined)
      return { place: new THREE.Vector3(distance, 0, 0), heading: 0 };
    const heading = distance / around;
    return {
      place: new THREE.Vector3(
        around * Math.sin(heading),
        0,
        around * Math.cos(heading),
      ),
      heading,
    };
  };

  // ── The feet ──
  const footAt = (
    { leg: limb, hip, ankle, length }: (typeof legs)[number],
    time: number,
  ): FootPose => {
    const contact = gait.contacts[limb.key];
    if (!contact) throw new Error(`a gait without its ${limb.key} foot`);
    const { phase, duty, roll } = contact;
    const turns = time / period - phase;
    const index = Math.floor(turns + 1e-9);
    const into = Math.max(0, turns - index);
    /** Where it stands the `n`th time it is down. */
    const stood = (n: number): { place: THREE.Vector3; heading: number } => {
      // (A jump begins and ends standing, so its feet are set by that.)
      const when = gait.along ? n + 1 : n + phase + duty / 2;
      const way = wayAt(bodyAt(when * period));
      const place = new THREE.Vector3(
        ankle.x,
        ankle.y,
        // Nearer the middle than it rests, as far as a short leg can lean.
        Math.sign(hip.z) *
          Math.max(
            Math.abs(ankle.z) * gait.narrow,
            Math.abs(hip.z) - length * 0.35,
          ),
      ).applyAxisAngle(UP, way.heading);
      return { place: place.add(way.place), heading: way.heading };
    };
    const here = stood(index);
    /** It over the toe it stands on, tipped by `tilt`. */
    const tipped = (tilt: number): THREE.Vector3 =>
      new THREE.Vector3(-limb.toe, ankle.y, 0)
        .applyQuaternion(euler(0, 0, -tilt))
        .add(new THREE.Vector3(limb.toe, 0, 0))
        .applyAxisAngle(UP, here.heading)
        .add(here.place)
        .setY(
          new THREE.Vector3(-limb.toe, ankle.y, 0).applyQuaternion(
            euler(0, 0, -tilt),
          ).y,
        );
    // A stride of nothing lifts its feet straight up.
    const tilt = gait.tilt * (gait.along ? 1 : eased(cycle / natural / 0.6));
    if (into <= duty - roll)
      return {
        position: here.place,
        heading: here.heading,
        tilt: 0,
        flat: true,
      };
    if (into <= duty) {
      const up = tilt * eased((into - duty + roll) / roll / 2) * 2;
      return {
        position: tipped(up),
        heading: here.heading,
        tilt: up,
        flat: false,
      };
    }
    const next = stood(index + 1);
    const share = (into - duty) / (1 - duty);
    const from = tipped(tilt);
    // (Already moving as it leaves the ground, and slowing to it.)
    const gone = share * share * (3 - 2 * share) * 0.75 + share * 0.25;
    const position = from.lerp(next.place, gone);
    position.y += gait.lift * leg * hump(share * 0.96 + 0.04 * share * share);
    if (gait.rise) {
      const p = time / period - Math.floor(time / period + 1e-9);
      position.y += gait.rise(Math.max(0, p)) * leg;
    }
    return {
      position,
      heading: here.heading + (next.heading - here.heading) * gone,
      tilt:
        tilt * (1 - eased(share / 0.6)) -
        0.25 * tilt * hump((share - 0.35) / 0.65),
      flat: false,
    };
  };

  // ── The body ──
  const first = at(layout.bones, 0);
  const crouched = asked.name === "jump" ? CROUCH : 0;
  /** The bones that carry the legs, and how much of their turns they make. */
  const carrying = new Set<string>();
  for (const { leg: limb } of legs)
    for (let each = bone(limb.upper); each.parent; each = bone(each.parent))
      carrying.add(each.parent);
  let sway = 1;
  const poseAt = (
    time: number,
    lowered: number,
  ): { pose: RigPose; place: THREE.Vector3; turn: THREE.Quaternion } => {
    const turns = time / period;
    const phase = Math.max(0, turns - Math.floor(turns + 1e-9));
    const pose = gait.pose(phase);
    if (sway < 1)
      for (const name of carrying) {
        const turn = pose.turns[name];
        if (turn) pose.turns[name] = new THREE.Quaternion().slerp(turn, sway);
      }
    const way = wayAt(bodyAt(time));
    const [x, y, z] = pose.shift;
    const up =
      y +
      (gait.rise?.(phase) ?? 0) -
      (crouched ? crouched * jumpShape(phase).crouch : 0);
    const place = new THREE.Vector3(...first.at)
      .add(new THREE.Vector3(x * leg, up * leg - lowered, z * leg))
      .applyAxisAngle(UP, way.heading)
      .add(way.place);
    const turn = new THREE.Quaternion()
      .setFromAxisAngle(UP, way.heading)
      .multiply(pose.turns[first.name] ?? new THREE.Quaternion());
    return { pose, place, turn };
  };
  /** Where a joint is that only bones resting unturned lead to. */
  const jointAt = (name: string, time: number): THREE.Vector3 => {
    const { pose, place, turn } = poseAt(time, 0);
    const chain: RigBone[] = [];
    for (let each = bone(name); each.parent; each = bone(each.parent))
      chain.unshift(each);
    const found = place.clone();
    const turned = turn.clone();
    for (const each of chain) {
      found.add(
        joint(each.name)
          .sub(joint(each.parent ?? first.name))
          .applyQuaternion(turned),
      );
      turned.multiply(pose.turns[each.name] ?? new THREE.Quaternion());
    }
    return found;
  };
  /** The shares of a cycle at which a foot lands or leaves the ground. */
  const changes = [
    ...new Set(
      Object.values(gait.contacts).flatMap(({ phase, duty }) => [
        phase % 1,
        (phase + duty) % 1,
      ]),
    ),
  ].sort((a, b) => a - b);
  /** How far the legs ask the body down, at even moments of a cycle and at
   *  those changes, where a jump asks for the most. */
  const drops: { phase: number; drop: number }[] = [];
  const sampled = [
    ...Array.from({ length: REACH_SAMPLES }, (_, n) => n / REACH_SAMPLES),
    ...changes.flatMap((phase) => [Math.max(0, phase - 1e-6), phase + 1e-6]),
  ];
  /** Work them out: whether every leg reaches, without sinking to the knees. */
  const reaches = (): boolean => {
    drops.length = 0;
    for (const phase of sampled) {
      const time = phase * period;
      let lowered = 0;
      for (const limb of legs) {
        const hip = jointAt(limb.leg.upper, time);
        const { position } = footAt(limb, time);
        const reach = limb.length * LEG_REACH;
        const beside = Math.hypot(hip.x - position.x, hip.z - position.z);
        const below = reach * reach - beside * beside;
        if (!(below > 0)) return false;
        const drop = hip.y - position.y - Math.sqrt(below);
        if (drop > limb.length * 0.45) return false;
        lowered = Math.max(lowered, drop);
      }
      drops.push({ phase, drop: lowered });
    }
    return true;
  };
  // A body too long or too wide for its legs sways less, until they reach.
  while (!reaches()) {
    sway -= 0.25;
    if (sway < 0)
      throw refuse(
        `takes steps its legs do not reach: a \`${asked.name}\` of ${short(cycle)} a cycle on legs ${short(leg)} long — a lower \`stride\`${around === undefined ? "" : ", or a wider circle `around`"}`,
      );
  }
  /** How far it is carried down: as far as asked, and from there back up no
   *  quicker than a body sinks and rises. */
  const give = leg * (gait.along ? JUMP_GIVE : STEP_GIVE);
  const loweredAt = (time: number): number => {
    const phase = time / period - Math.floor(time / period + 1e-9);
    return drops.reduce((most, { phase: asking, drop }) => {
      const apart = Math.abs(phase - asking);
      const away = Math.min(apart, 1 - apart);
      return Math.max(most, drop - give * away * away);
    }, 0);
  };
  return {
    gait,
    period,
    repeat,
    duration,
    cycle,
    ...(around === undefined ? {} : { around }),
    legs,
    first,
    joint,
    poseAt,
    footAt,
    loweredAt,
    changes,
    wayAt,
    bodyAt,
  };
}

/** A clip's keys and its feet's lines, of its motion. */
function bakeClipKeys(
  layout: RigLayout,
  asked: RigClipAsked,
  motion: Omit<ClipMotion, "wayAt" | "bodyAt">,
): BakedClip {
  const {
    gait,
    period,
    repeat,
    duration,
    cycle,
    around,
    legs,
    first,
    joint,
    poseAt,
    footAt,
    loweredAt,
    changes,
  } = motion;

  // ── Keys, at the times an `ik` is solved at ──
  // A jump changes all at once as a foot lands or leaves: those moments too.
  const moments = gait.along ? changes.map((phase) => phase * period) : [];
  // (The same in every cycle, so that one is worked out for all of them.)
  const steps = Math.min(
    Math.floor((MAX_POSE_KEYS - 1) / repeat) - moments.length,
    Math.max(LEAST_KEYS, Math.ceil(period * CLIP_KEY_RATE)),
  );
  const step = period / steps;
  const within = [...moments];
  for (let tick = 0; tick < steps; tick++)
    if (moments.every((moment) => Math.abs(moment - tick * step) > step / 4))
      within.push(tick * step);
  within.sort((a, b) => a - b);
  const times = Array.from({ length: repeat }, (_, n) =>
    within.map((time) => time + n * period),
  ).flat();
  times.push(duration);

  const motions = new Map<string, RigMotion>();
  const before = new Map<string, THREE.Quaternion>();
  const write = (name: string, turn: THREE.Quaternion): void => {
    const motion = motions.get(name) ?? { turn: [] };
    motions.set(name, motion);
    const last = before.get(name);
    // Of a rotation's two quaternions, the one on the side of the key before.
    if (last && last.dot(turn) < 0)
      turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
    before.set(name, turn);
    motion.turn.push(...turn.toArray());
  };
  const rests = new Map(
    layout.bones.map(({ name, turn }) => [name, turn?.clone().invert()]),
  );
  for (const time of times) {
    const { pose, place, turn } = poseAt(time, loweredAt(time));
    write(first.name, turn);
    const motion = motions.get(first.name) as RigMotion;
    (motion.position ??= []).push(...place.sub(joint(first.name)).toArray());
    for (const [name, own] of Object.entries(pose.turns)) {
      if (name === first.name) continue;
      const rest = rests.get(name);
      write(name, rest ? rest.clone().multiply(own) : own);
    }
  }

  const spans = new Map<string, RigSpan[]>();
  for (const limb of legs) {
    const lines: RigSpan[] = [];
    const spanAt = (foot: FootPose): Omit<RigSpan, "from"> => ({
      position: foot.position.toArray(),
      turn: new THREE.Quaternion()
        .setFromAxisAngle(UP, foot.heading)
        .multiply(euler(0, 0, -foot.tilt)),
    });
    const { phase, duty, roll } = gait.contacts[limb.leg.key] as Contact;
    const locks: [number, number][] = [];
    for (let n = -2; n <= 1; n++) {
      const from = Math.max(0, (n + phase) * period);
      const to = Math.min(period, (n + phase + duty - roll) * period);
      if (to - from > MOMENT) locks.push([from, to]);
    }
    const keyed = [...within, period].filter((time) =>
      locks.every(([from, to]) => time < from - MOMENT || time > to + MOMENT),
    );
    for (const [from, to] of locks) {
      while (keyed.length > 0 && at(keyed, 0) < from) {
        const time = keyed.shift() as number;
        lines.push({ from: time, ...spanAt(footAt(limb, time)) });
      }
      lines.push({ from, to, ...spanAt(footAt(limb, (from + to) / 2)) });
    }
    for (const time of keyed)
      lines.push({ from: time, ...spanAt(footAt(limb, time)) });
    spans.set(limb.leg.foot, lines);
  }

  return {
    clip: {
      name: asked.name,
      repeat,
      duration,
      distance: cycle * repeat,
      ...(around === undefined ? {} : { around }),
    },
    times,
    motions,
    spans,
  };
}

const short = (value: number): string =>
  Number(value.toPrecision(3)).toString();

// What a `dance` (`dance.ts`) shares with a clip: its pace, its turns and its
// curves, so that a dance's moves and a clip's carry a body alike.
export {
  BIPEDS,
  CLIP_KEY_RATE,
  LEG_REACH,
  MOMENT,
  SIDES,
  STEP_GIVE,
  TURN,
  UP,
  WALKS,
  arms,
  clamped,
  curve,
  eased,
  euler,
  hump,
  short,
  wave,
};
export type { Contact, FootPose, Gait, Leg, LegKey, RigPose };

/** Whether a limb of a layout can be solved as it rests: for tests. */
export function rigLegRests(layout: RigLayout): boolean {
  const places = new Map(
    layout.bones.map(({ name, at: place }) => [name, place]),
  );
  return layout.legs.every(({ upper, lower, foot, pole }) => {
    const [hip, knee, ankle] = [upper, lower, foot].map(
      (name) => new THREE.Vector3(...(places.get(name) as V3)),
    ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const limb = limbOf(
      knee.clone().sub(hip),
      ankle.clone().sub(knee),
      new THREE.Vector3(...pole),
    );
    const solved = solveLimb(limb, ankle.clone().sub(hip));
    return solved.end.distanceTo(ankle.clone().sub(hip)) < 1e-9;
  });
}
