// A `dance { … }` in a `rig`: moves one after another, each so many beats
// long, on the beat of the script's `jingle`. Like a clip (`rig.ts`) it is
// worked out once, as the model is built, into the keys of the bones that are
// turned and the lines of each foot's `ik`: a seek, a player and a file read
// what they always read, and the music and the dance keep one clock because
// both are counted in the same beats from the same first one.
//
//   - **Moves** (`step`, `tap`, `heel`, `kick`, `sidestep`, `spin`, `hold`)
//     are plans: when each foot leaves the ground and where it comes down,
//     and how the body is carried, as functions of the time in the move. A
//     dance's own moves all begin and end with both feet down where they
//     rest, so that from one to the next a foot that is down stays down.
//     `walk`, `run` and `jump` are a clip's own motion (`clipMotion`), whose
//     cycles are counted in beats.
//   - **Blends.** Over `blend` beats about the line between two moves, every
//     bone's turn is the one move's slerped into the next (quaternions), the
//     body's place is mixed likewise, and so is each foot: a foot that is
//     down in the same place in both stays down; one that is down in two
//     places steps from one to the other, lifted, and is never slid.
//   - **Overlays.** A move's `with wave right` (or `jazz`, `clap`, `point`,
//     `nod`) turns some bones only, over what the move does with the rest: a
//     wave turns one arm, a nod adds to the head's turn. It comes and goes
//     with its move's blend.
//   - **The loop.** The dance is a ring: its last move blends into its first,
//     so a dance that ends where it began (sidesteps that come back, whole
//     turns) goes round without a seam.
//
// A figure faces +x, its up is +y and its right is +z.

import * as THREE from "three";
import { at } from "./at";
import { MAX_POSE_KEYS } from "./pose";
import {
  BIPEDS,
  CLIP_KEY_RATE,
  LEG_REACH,
  MOMENT,
  STEP_GIVE,
  TURN,
  UP,
  clamped,
  clipMotion,
  eased,
  euler,
  hump,
  short,
  type ClipLeg,
  type FootPose,
  type RigBone,
  type RigLayout,
  type RigMotion,
  type RigSpan,
} from "./rig";
import { MAX_IK_SPANS } from "./ik";
import {
  MAX_TRAVEL_STEP,
  travelAt,
  travelsOf,
  type TravelMark,
} from "./formation";

/** A dance's own moves, and the clips it may dance. */
export const DANCE_STEPS = [
  "step",
  "tap",
  "heel",
  "kick",
  "sidestep",
  "spin",
  "hold",
] as const;
export const DANCE_MOVES = [...DANCE_STEPS, "walk", "run", "jump"] as const;
export type DanceMoveName = (typeof DANCE_MOVES)[number];
/** What a move may do with some bones besides: `with wave right`. */
export const DANCE_GESTURES = [
  "wave",
  "jazz",
  "clap",
  "point",
  "hips",
  "cheer",
  "cheek",
  "nod",
] as const;
export type DanceGesture = (typeof DANCE_GESTURES)[number];
export type DanceSide = "left" | "right";

/** The longest a dance is, in seconds, and the most moves it has. */
export const MAX_DANCE_SECONDS = 300;
export const MAX_DANCE_MOVES = 64;
/** Beats a cycle of a clip takes when it is danced: a step a beat. */
export const DANCE_CLIP_BEATS: Record<"walk" | "run" | "jump", number> = {
  walk: 2,
  run: 2,
  jump: 2,
};
/** The most a `spin` turns a beat. */
export const MAX_SPIN_A_BEAT = 0.5;
/** How far a `sidestep` goes a step, in legs, at `stride` 1. */
const SIDESTEP = 0.42;

/** What the moves that need them are refused on: two legs, or arms. */
const TWO_LEGGED: readonly DanceMoveName[] = ["tap", "heel", "kick"];
const WITH_ARMS: readonly DanceGesture[] = [
  "wave",
  "jazz",
  "clap",
  "point",
  "hips",
  "cheer",
  "cheek",
];

/** One line of a `dance`, its numbers read. */
export interface DanceMoveAsked {
  name: DanceMoveName;
  line?: number;
  /** Whole beats. */
  beats: number;
  side?: DanceSide;
  /** Of a `spin`: whole turns or parts of one. */
  turns?: number;
  /** Of a `sidestep` and a clip: against its own. */
  stride?: number;
  /** Beats over which this move blends in from the one before. */
  blend?: number;
  gesture?: { name: DanceGesture; side?: DanceSide | "both" };
}

/** A `dance` block, its numbers read. */
export interface DanceAsked {
  /** Beats a minute. */
  tempo: number;
  /** Seconds before the first beat, held still. */
  start: number;
  /** Beats a bar. */
  meter: number;
  /** Beats over which one move blends into the next. */
  blend: number;
  moves: DanceMoveAsked[];
  /** Where a `formation` has it stand, in the rig's own space from its first
   *  mark, earliest first (`formation.ts`). */
  travel?: readonly TravelMark[];
}

/** What a dance came to, for the report. */
export interface RigDance {
  tempo: number;
  meter: number;
  /** Seconds before its first beat. */
  start: number;
  beats: number;
  /** Seconds, all of it, the wait before the first beat too. */
  duration: number;
  moves: {
    name: DanceMoveName;
    beats: number;
    /** Seconds into the motion it begins. */
    at: number;
    side?: DanceSide;
    gesture?: string;
  }[];
  /** How far from where it began it ends, and how far turned, in radians:
   *  both 0 for a dance that loops without a jump. */
  drift: number;
  turned: number;
  /** Of a dancer a `formation` places: how many times it travels, and the
   *  steps of each travel. */
  travels?: { from: number; to: number; steps: number; stride: number }[];
}

export interface BakedDance {
  dance: RigDance;
  times: number[];
  motions: Map<string, RigMotion>;
  /** Each foot's lines, over the whole dance. */
  spans: Map<string, RigSpan[]>;
}

// ── Places and turns ──────────────────────────────────────────────────────

type V3 = [number, number, number];

/** Where a move stands on the ground, and which way it faces. */
interface Frame {
  place: THREE.Vector3;
  heading: number;
}

const ORIGIN: Frame = { place: new THREE.Vector3(), heading: 0 };

const compose = (outer: Frame, inner: Frame): Frame => ({
  place: inner.place.clone().applyAxisAngle(UP, outer.heading).add(outer.place),
  heading: outer.heading + inner.heading,
});

const inverse = (frame: Frame): Frame => ({
  place: frame.place.clone().negate().applyAxisAngle(UP, -frame.heading),
  heading: -frame.heading,
});

/** The body at a moment: where the first bone's joint is, its turn, and the
 *  turn of every other bone that is not a leg's, each from identity. */
interface Body {
  place: THREE.Vector3;
  turn: THREE.Quaternion;
  turns: Map<string, THREE.Quaternion>;
}

const framedBody = (frame: Frame, body: Body): Body => ({
  place: body.place.clone().applyAxisAngle(UP, frame.heading).add(frame.place),
  turn: new THREE.Quaternion()
    .setFromAxisAngle(UP, frame.heading)
    .multiply(body.turn),
  turns: body.turns,
});

const framedFoot = (frame: Frame, foot: FootPose): FootPose => ({
  position: foot.position
    .clone()
    .applyAxisAngle(UP, frame.heading)
    .add(frame.place),
  heading: foot.heading + frame.heading,
  tilt: foot.tilt,
  flat: foot.flat,
});

/** `b` turned the short way round from `a`. */
const near = (a: number, b: number): number =>
  a + (b - a) - TURN * Math.round((b - a) / TURN);

function mixBodies(a: Body, b: Body, w: number): Body {
  const turns = new Map<string, THREE.Quaternion>();
  for (const [name, turn] of a.turns)
    turns.set(name, turn.clone().slerp(b.turns.get(name) ?? turn, w));
  return {
    place: a.place.clone().lerp(b.place, w),
    turn: a.turn.clone().slerp(b.turn, w),
    turns,
  };
}

/** Two places of a foot mixed: down still where both have it down in one
 *  place, and lifted between two places it is down. */
function mixFeet(a: FootPose, b: FootPose, w: number, leg: number): FootPose {
  const apart = a.position.distanceTo(b.position);
  const same = apart <= leg * 1e-7;
  const position = a.position.clone().lerp(b.position, w);
  if (!same) position.y += Math.min(0.12 * leg, apart * 0.6) * hump(w);
  return {
    position,
    heading: a.heading + (near(a.heading, b.heading) - a.heading) * w,
    tilt: a.tilt + (b.tilt - a.tilt) * w,
    flat: a.flat && b.flat && same,
  };
}

// ── Plans of feet ─────────────────────────────────────────────────────────

/** A time a foot is down: where, against where it rests (in legs), which way,
 *  and tipped on its toe (+) or its heel (-). A `pivot` turns on the ball of
 *  the foot with the body, as it spins. */
interface Plant {
  from: number;
  to: number;
  forward: number;
  across: number;
  heading: number;
  tilt: number;
  pivot?: boolean;
}

/** How a foot goes from one plant to the next: lifted by `lift` legs, tipped
 *  by `tip`, or by way of a place in the air (a kick). */
interface Swing {
  lift: number;
  tip: number;
  via?: { forward: number; up: number; tilt: number };
}

type Role = "left" | "right";

/** Feet's plans by role: what each foot of that role does. */
class Plan {
  readonly plants: Record<Role, Plant[]>;
  readonly swings: Record<Role, Swing[]> = { left: [], right: [] };
  constructor(readonly duration: number) {
    const rest = (): Plant => ({
      from: 0,
      to: duration,
      forward: 0,
      across: 0,
      heading: 0,
      tilt: 0,
    });
    this.plants = { left: [rest()], right: [rest()] };
  }

  /** The foot leaves at `up` and is down at `down`, until it next leaves. */
  step(
    role: Role,
    up: number,
    down: number,
    plant: Partial<Omit<Plant, "from" | "to">>,
    swing: Swing,
  ): void {
    const plants = this.plants[role];
    at(plants, plants.length - 1).to = up;
    this.swings[role].push(swing);
    plants.push({
      forward: 0,
      across: 0,
      heading: 0,
      tilt: 0,
      ...plant,
      from: down,
      to: this.duration,
    });
  }
}

/** A foot of a layout, with what a plan needs of it. */
interface Foot {
  limb: ClipLeg;
  role: Role;
  /** Its joint as it rests, on the ground. */
  home: THREE.Vector3;
  toe: number;
}

/** Where a foot is at a time of its plan, in the move's frame. */
function footOfPlan(
  foot: Foot,
  plan: Plan,
  time: number,
  leg: number,
  headingAt: (time: number) => number,
): FootPose {
  const plants = plan.plants[foot.role];
  const swings = plan.swings[foot.role];
  const placed = (plant: Plant, when: number): FootPose => {
    const heading = plant.pivot ? headingAt(when) : plant.heading;
    const base = new THREE.Vector3(
      foot.home.x + plant.forward * leg,
      foot.home.y,
      foot.home.z + plant.across * leg,
    );
    const turned = (vector: THREE.Vector3, about: number): THREE.Vector3 =>
      vector.applyAxisAngle(UP, about);
    if (plant.tilt === 0 && !plant.pivot)
      return {
        position: turned(base, heading),
        heading,
        tilt: 0,
        flat: true,
      };
    // On its toe (a heel lifted, or a pivot) or on its heel (a toe lifted).
    // The point it stands on is where it came down; a pivot turns about it.
    const onToe = plant.tilt >= 0;
    const reach = onToe ? foot.toe : -0.3 * foot.toe;
    const point = turned(
      base.clone().add(new THREE.Vector3(reach, -foot.home.y, 0)),
      plant.heading,
    );
    const arm = new THREE.Vector3(-reach, foot.home.y, 0)
      .applyQuaternion(euler(0, 0, -plant.tilt))
      .applyAxisAngle(UP, heading);
    return {
      position: point.add(arm),
      heading,
      tilt: plant.tilt,
      flat: false,
    };
  };
  // (A time that is a plant's end or beginning, give or take what adding
  // times up loses, is of the plant.)
  const index = plants.findIndex(({ to }) => time <= to + 1e-9);
  const plant = index < 0 ? at(plants, plants.length - 1) : at(plants, index);
  if (index < 0) return placed(plant, plant.to);
  if (time >= plant.from - 1e-9)
    return placed(plant, Math.max(time, plant.from));
  // In the air, from the plant before to this one.
  const before = at(plants, index - 1);
  const swing = at(swings, index - 1);
  const from = placed(before, before.to);
  const to = placed(plant, plant.from);
  const share = clamped((time - before.to) / (plant.from - before.to));
  const heading =
    from.heading + (near(from.heading, to.heading) - from.heading) * share;
  if (swing.via) {
    const { forward, up, tilt } = swing.via;
    const middle = new THREE.Vector3(
      foot.home.x + forward * leg,
      foot.home.y + up * leg,
      foot.home.z,
    ).applyAxisAngle(UP, heading);
    const first = share < 0.5;
    const part = eased(first ? share * 2 : share * 2 - 1);
    return {
      position: first
        ? from.position.clone().lerp(middle, part)
        : middle.clone().lerp(to.position, part),
      heading,
      tilt: first
        ? from.tilt + (tilt - from.tilt) * part
        : tilt + (to.tilt - tilt) * part,
      flat: false,
    };
  }
  // (Already moving as it leaves the ground, and slowing to it.)
  const gone = share * share * (3 - 2 * share) * 0.75 + share * 0.25;
  const position = from.position.clone().lerp(to.position, gone);
  position.y += swing.lift * leg * hump(share);
  return {
    position,
    heading,
    tilt:
      from.tilt +
      (to.tilt - from.tilt) * eased(share) +
      swing.tip * hump(share),
    flat: false,
  };
}

// ── How a body is carried ────────────────────────────────────────────────

/** An arm: out from hanging (radians, + away from the body), swung forward,
 *  its elbow bent, its forearm turned across (`wag`). */
interface ArmPose {
  out: number;
  swing: number;
  elbow: number;
  wag?: number;
  /** The wrist, bent forward (+) or back. */
  hand?: number;
}

/** A body's lines, in legs and radians: `[roll, yaw, pitch]` a bone, as
 *  `euler` reads them (+ roll lowers its right, + yaw turns it left, + pitch
 *  lifts its front). */
interface Carriage {
  shift?: V3;
  /** Where on the ground, and which way it faces, in the move's frame. */
  travel?: V3;
  heading?: number;
  hips?: V3;
  spine?: V3;
  chest?: V3;
  neck?: V3;
  head?: V3;
  arms?: [ArmPose, ArmPose];
  /** A tail's swing, side to side. */
  tail?: number;
}

/** What a rig is, for its moves. */
interface Dancer {
  layout: RigLayout;
  first: RigBone;
  joint: (name: string) => THREE.Vector3;
  /** The bones the dance turns: all but the legs' and the first. */
  turned: string[];
  /** Each bone's turn as it rests, from identity. */
  rests: Map<string, THREE.Quaternion>;
  feet: Foot[];
  /** The shortest leg. */
  leg: number;
  /** How far out an arm hangs as it rests: a two-legged kind's. */
  armRest?: number;
}

const ZERO: V3 = [0, 0, 0];

function bodyOf(dancer: Dancer, carriage: Carriage): Body {
  const { first, leg, layout } = dancer;
  const [x, y, z] = carriage.shift ?? ZERO;
  const heading = carriage.heading ?? 0;
  const place = new THREE.Vector3(...first.at)
    .add(new THREE.Vector3(x * leg, y * leg, z * leg))
    .applyAxisAngle(UP, heading)
    .add(new THREE.Vector3(...(carriage.travel ?? ZERO)));
  const [hr, hy, hp] = carriage.hips ?? ZERO;
  const turn = new THREE.Quaternion()
    .setFromAxisAngle(UP, heading)
    .multiply(euler(hr, hy, hp));
  const turns = new Map<string, THREE.Quaternion>();
  for (const name of dancer.turned)
    turns.set(name, (dancer.rests.get(name) ?? new THREE.Quaternion()).clone());
  const set = (name: string, turn: THREE.Quaternion): void => {
    if (turns.has(name)) turns.set(name, turn);
  };
  for (const name of ["spine", "chest", "neck", "head"] as const) {
    const angles = carriage[name];
    if (angles) set(name, euler(...angles));
  }
  if (carriage.arms && dancer.armRest !== undefined)
    carriage.arms.forEach((pose, index) => {
      const side = index === 0 ? "left" : "right";
      for (const [name, turn] of armTurns(dancer, side, pose)) set(name, turn);
    });
  const { tail } = carriage;
  if (tail !== undefined) {
    if (layout.kind === "quadruped")
      [1, 2, 3, 4].forEach((index) =>
        set(`tail ${index}`, euler(0, tail * (0.5 + 0.2 * index), 0)),
      );
    else set("tail", euler(0, tail, 0));
  }
  return { place, turn, turns };
}

/** The three turns of an arm. */
function armTurns(
  dancer: Dancer,
  side: Role,
  { out, swing, elbow, wag = 0, hand = 0.12 }: ArmPose,
): [string, THREE.Quaternion][] {
  const z = side === "left" ? -1 : 1;
  const rest = dancer.armRest ?? 0;
  return [
    [`upper arm ${side}`, euler(z * (rest - out), 0, swing)],
    [`forearm ${side}`, euler(z * wag, 0, elbow)],
    [`hand ${side}`, euler(0, 0, hand)],
  ];
}

/** Hands on the hips: the upper arm out and a little back, the forearm
 *  turned back in across to the hip, the wrist bent to lay the hand on it. */
const HIPS = { out: 0.78, swing: -0.3, elbow: 0.25, wag: 1.75, hand: 0.25 };
/** A hand by the cheek: the upper arm forward and a little out, the elbow
 *  folded so the hand comes up beside the face. */
const CHEEK = { out: 0.32, swing: 0.9, elbow: 2.35, wag: 0.4, hand: -0.2 };

/** Of a moment of a beat (0 to 1): 1 at its middle. */
const rounded = hump;

// ── Moves ─────────────────────────────────────────────────────────────────

/** A move made ready: its time, its plan, and its body. */
interface Move {
  name: DanceMoveName | "still";
  asked?: DanceMoveAsked;
  /** When it begins in the dance, and how long it is. */
  from: number;
  duration: number;
  /** Its start, in the dance's frame, and its end in its own. */
  frame: Frame;
  end: Frame;
  /** Of its own time, in its own frame. */
  body: (time: number) => Body;
  foot: (index: number, time: number) => FootPose;
  /** Times its feet come down or leave, in its own time. */
  moments: number[];
  /** Seconds its blend from the one before takes. */
  blend: number;
}

/** A move of the dance's own: plans of its feet, and its body's carriage. */
function plannedMove(
  dancer: Dancer,
  plan: Plan,
  carriage: (time: number) => Carriage,
  end: Frame,
  headingAt: (time: number) => number = () => 0,
): Pick<Move, "body" | "foot" | "moments" | "end"> {
  const moments = new Set<number>();
  for (const role of ["left", "right"] as const)
    for (const { from, to } of plan.plants[role]) {
      moments.add(from);
      moments.add(to);
    }
  return {
    body: (time) => bodyOf(dancer, carriage(time)),
    foot: (index, time) =>
      footOfPlan(at(dancer.feet, index), plan, time, dancer.leg, headingAt),
    moments: [...moments].sort((a, b) => a - b),
    end,
  };
}

/** Which beat of a move a time is in, and how far into it. */
function beatOf(
  time: number,
  beat: number,
  beats: number,
): { n: number; q: number } {
  const n = Math.min(beats - 1, Math.max(0, Math.floor(time / beat + 1e-9)));
  return { n, q: clamped(time / beat - n) };
}

/** The side a move's first foot is on, and of each beat after. */
const sideOf = (first: Role, n: number): Role =>
  (n % 2 === 0) === (first === "right") ? "right" : "left";
const signOf = (side: Role): number => (side === "right" ? 1 : -1);

const arm = (
  out: number,
  swing: number,
  elbow: number,
  wag = 0,
  hand = 0.12,
): ArmPose => ({ out, swing, elbow, wag, hand });

function makeMove(
  dancer: Dancer,
  asked: DanceMoveAsked,
  beat: number,
  refuse: (why: string) => Error,
): Pick<Move, "body" | "foot" | "moments" | "end" | "duration"> {
  const { name, beats } = asked;
  const duration = beats * beat;
  const plan = new Plan(duration);
  const first: Role = asked.side ?? "right";
  const stand: Pick<Plant, "forward" | "across" | "heading" | "tilt"> = {
    forward: 0,
    across: 0,
    heading: 0,
    tilt: 0,
  };
  const none: Frame = ORIGIN;
  /** How far out a foot rests from the middle, in legs. */
  const wide =
    Math.max(...dancer.feet.map(({ home }) => Math.abs(home.z))) / dancer.leg;

  if (name === "walk" || name === "run" || name === "jump") {
    const cycleBeats = DANCE_CLIP_BEATS[name];
    if (!Number.isInteger(beats / cycleBeats))
      throw refuse(
        `dances a \`${name}\` of ${beats} beats, and a cycle of it is ${cycleBeats}: give it ${cycleBeats}, ${2 * cycleBeats} or more in ${cycleBeats}s`,
      );
    const clip = clipMotion(
      dancer.layout,
      {
        name,
        repeat: beats / cycleBeats,
        duration,
        ...(asked.stride === undefined ? {} : { stride: asked.stride }),
      },
      refuse,
    );
    const turned = new Set(dancer.turned);
    const moments = new Set<number>();
    for (let n = 0; n < clip.repeat; n++)
      for (const { phase, duty, roll } of Object.values(clip.gait.contacts)) {
        for (const share of [phase, phase + duty - roll, phase + duty]) {
          const time = (n + (share % 1)) * clip.period;
          if (time <= duration) moments.add(time);
        }
      }
    const endWay = clip.wayAt(clip.bodyAt(duration));
    return {
      duration,
      end: { place: endWay.place, heading: endWay.heading },
      moments: [...moments].sort((a, b) => a - b),
      body: (time) => {
        const { pose, place, turn } = clip.poseAt(time, clip.loweredAt(time));
        const turns = new Map<string, THREE.Quaternion>();
        for (const name of turned)
          turns.set(
            name,
            pose.turns[name]?.clone() ??
              (dancer.rests.get(name) ?? new THREE.Quaternion()).clone(),
          );
        return { place, turn, turns };
      },
      foot: (index, time) => clip.footAt(at(dancer.feet, index).limb, time),
    };
  }

  const arms = (left: ArmPose, right: ArmPose): [ArmPose, ArmPose] => [
    left,
    right,
  ];
  const moves = {
    // Stands on the beat, its knees giving a little at each.
    hold: () =>
      plannedMove(
        dancer,
        plan,
        (time) => {
          const { q } = beatOf(time, beat, beats);
          const bob = Math.cos(TURN * q);
          return {
            shift: [0, -0.05 - 0.02 * bob, 0],
            spine: [0, 0, 0.02],
            head: [0, 0, -0.05 * rounded(q)],
            arms: arms(arm(0.3, 0.12, 0.6), arm(0.3, 0.12, 0.6)),
            tail: 0.2 * Math.sin((Math.PI * time) / beat),
          };
        },
        none,
      ),
    // Knees up, one foot a beat, each down again where it was on the beat.
    step: () => {
      for (let n = 0; n < beats; n++)
        plan.step(sideOf(first, n), (n + 0.3) * beat, (n + 1) * beat, stand, {
          lift: 0.3,
          tip: 0.35,
        });
      return plannedMove(
        dancer,
        plan,
        (time) => {
          const { n, q } = beatOf(time, beat, beats);
          const z = signOf(sideOf(first, n));
          const up = rounded(q);
          return {
            shift: [0, -0.06 - 0.03 * Math.cos(TURN * q), -z * 0.05 * up],
            hips: [z * 0.06 * up, 0, 0],
            spine: [-z * 0.04 * up, z * 0.08 * up, -0.03],
            chest: [-z * 0.03 * up, z * 0.06 * up, 0],
            head: [z * 0.04 * up, -z * 0.1 * up, 0.03 * Math.cos(TURN * q)],
            arms: arms(
              arm(0.3, 0.1 + 0.6 * z * up, 1.4),
              arm(0.3, 0.1 - 0.6 * z * up, 1.4),
            ),
            tail: 0.3 * z * up,
          };
        },
        none,
      );
    },
    // A brush forward to a tap of the toe on the off-beat, and back to the
    // ground on the beat: two sounds a beat, one foot and then the other.
    tap: () => {
      for (let n = 0; n < beats; n++) {
        const side = sideOf(first, n);
        plan.step(
          side,
          (n + 0.08) * beat,
          (n + 0.45) * beat,
          { ...stand, forward: 0.32, across: 0.03 * signOf(side), tilt: 0.55 },
          { lift: 0.08, tip: 0.3 },
        );
        plan.step(side, (n + 0.58) * beat, (n + 1) * beat, stand, {
          lift: 0.06,
          tip: 0.2,
        });
      }
      return plannedMove(
        dancer,
        plan,
        (time) => {
          const { n, q } = beatOf(time, beat, beats);
          const z = signOf(sideOf(first, n));
          const up = rounded(q);
          return {
            shift: [
              0.02,
              -0.08 - 0.015 * Math.cos(2 * TURN * q),
              -z * 0.035 * up,
            ],
            hips: [z * 0.04 * up, z * 0.08 * up, -0.02],
            spine: [0, -z * 0.05 * up, -0.1],
            chest: [z * 0.05 * up, -z * 0.06 * up, -0.03],
            neck: [0, 0, 0.06],
            head: [0.1 * Math.sin((Math.PI * time) / beat), 0, 0.08],
            arms: arms(
              arm(0.5, 0.15 + 0.35 * z * up, 0.9),
              arm(0.5, 0.15 - 0.35 * z * up, 0.9),
            ),
            tail: 0.35 * Math.sin((Math.PI * time) / beat),
          };
        },
        none,
      );
    },
    // A heel dug in ahead and out, toe up, and back: hips swung the other way.
    heel: () => {
      for (let n = 0; n < beats; n++) {
        const side = sideOf(first, n);
        plan.step(
          side,
          (n + 0.1) * beat,
          (n + 0.4) * beat,
          {
            ...stand,
            forward: 0.36,
            across: 0.1 * signOf(side),
            heading: -0.25 * signOf(side),
            tilt: -0.5,
          },
          { lift: 0.1, tip: -0.2 },
        );
        plan.step(side, (n + 0.7) * beat, (n + 1) * beat, stand, {
          lift: 0.08,
          tip: 0.1,
        });
      }
      return plannedMove(
        dancer,
        plan,
        (time) => {
          const { n, q } = beatOf(time, beat, beats);
          const z = signOf(sideOf(first, n));
          const up = rounded(q);
          return {
            shift: [
              -0.03 * up,
              -0.06 - 0.02 * Math.cos(TURN * q),
              -z * 0.06 * up,
            ],
            hips: [z * 0.09 * up, -z * 0.1 * up, 0],
            spine: [-z * 0.05 * up, -z * 0.1 * up, 0.06 * up],
            chest: [-z * 0.04 * up, -z * 0.12 * up, 0.04],
            head: [z * 0.1 * up, z * 0.15 * up, 0.05],
            arms: arms(
              arm(1.15 + 0.15 * up, 0.2, 0.7 - 0.2 * up),
              arm(1.15 + 0.15 * up, 0.2, 0.7 - 0.2 * up),
            ),
            tail: 0.3 * z * up,
          };
        },
        none,
      );
    },
    // A kick forward on the beat between two, one leg and then the other, over
    // the foot that stays down.
    kick: () => {
      const kicks = Math.floor(beats / 2);
      for (let k = 0; k < kicks; k++)
        plan.step(
          sideOf(first, k),
          (2 * k + 0.15) * beat,
          (2 * k + 2) * beat,
          stand,
          { lift: 0, tip: 0, via: { forward: 0.5, up: 0.5, tilt: -0.45 } },
        );
      return plannedMove(
        dancer,
        plan,
        (time) => {
          const k = Math.floor(time / (2 * beat) + 1e-9);
          if (k >= kicks) {
            const q = clamped((time - 2 * kicks * beat) / beat);
            return {
              shift: [0, -0.05 - 0.02 * Math.cos(TURN * q), 0],
              arms: arms(arm(1.4, 0.1, 0.2), arm(1.4, 0.1, 0.2)),
            };
          }
          const u = clamped(time / (2 * beat) - k);
          const z = signOf(sideOf(first, k));
          const over = eased(u / 0.15) * (1 - eased((u - 0.88) / 0.12));
          const up = rounded(u);
          return {
            shift: [
              -0.04 * up,
              -0.05 - 0.02 * Math.cos(TURN * 2 * u),
              -z * wide * 0.85 * over,
            ],
            hips: [-z * 0.05 * over, 0, 0.08 * up],
            spine: [0, 0, 0.1 * up],
            chest: [z * 0.05 * over, 0, 0.05 * up],
            head: [0, 0, 0.1 * up],
            arms: arms(arm(1.4, 0.1, 0.2), arm(1.4, 0.1, 0.2)),
            tail: 0.5 * z * up,
          };
        },
        none,
      );
    },
    // To the side, one foot and the other closing to it, the arms opening.
    sidestep: () => {
      if (beats % 2 !== 0)
        throw refuse(
          `dances a \`sidestep\` of ${beats} beats: a step and a close are 2, so give it beats in 2s`,
        );
      const side = asked.side ?? "right";
      const z = signOf(side);
      const reach = SIDESTEP * (asked.stride ?? 1);
      const trail: Role = side === "right" ? "left" : "right";
      for (let k = 0; k < beats / 2; k++) {
        plan.step(
          side,
          (2 * k + 0.15) * beat,
          (2 * k + 1) * beat,
          {
            ...stand,
            across: z * reach * (k + 1),
          },
          { lift: 0.12, tip: 0.2 },
        );
        plan.step(
          trail,
          (2 * k + 1.15) * beat,
          (2 * k + 2) * beat,
          {
            ...stand,
            across: z * reach * (k + 1),
          },
          { lift: 0.1, tip: 0.2 },
        );
      }
      const gone = reach * dancer.leg;
      return plannedMove(
        dancer,
        plan,
        (time) => {
          const k = Math.min(
            beats / 2 - 1,
            Math.floor(time / (2 * beat) + 1e-9),
          );
          const u = clamped(time / (2 * beat) - k);
          const along = k + u - Math.sin(TURN * u) / TURN;
          const open = rounded(u);
          return {
            travel: [0, 0, z * gone * along],
            shift: [0, -0.06 - 0.025 * Math.cos(2 * TURN * u), 0],
            hips: [-z * 0.06 * Math.sin(TURN * u), 0, 0],
            chest: [z * 0.05 * Math.sin(TURN * u), 0, 0.03],
            head: [0, -z * 0.3, 0.04],
            arms: arms(
              arm(0.35 + 0.95 * open, 0.25, 0.4 + 0.5 * (1 - open)),
              arm(0.35 + 0.95 * open, 0.25, 0.4 + 0.5 * (1 - open)),
            ),
            tail: 0.4 * z * open,
          };
        },
        { place: new THREE.Vector3(0, 0, (z * gone * beats) / 2), heading: 0 },
      );
    },
    // Round on the spot, a foot down every half beat and turning on its ball,
    // the arms drawn in and the head looking back to the front.
    spin: () => {
      const turns = asked.turns ?? 1;
      if (turns / beats > MAX_SPIN_A_BEAT + 1e-9)
        throw refuse(
          `spins ${short(turns)} turns in ${beats} beats, and the most is ${MAX_SPIN_A_BEAT} a beat: give it ${Math.ceil(turns / MAX_SPIN_A_BEAT)} beats or more`,
        );
      const way = (asked.side ?? "left") === "left" ? 1 : -1;
      const total = way * TURN * turns;
      const headingAt = (time: number): number =>
        total * eased(time / duration);
      // (The foot on the side it turns to goes first.)
      const lead: Role = way > 0 ? "left" : "right";
      const halves = 2 * beats;
      for (let j = 0; j < halves; j++) {
        const down = ((j + 1) * beat) / 2;
        // Each foot comes down where the body faces as it lands, on its ball
        // and turning with it; the last two flat, where it faces at the end.
        const last = j >= halves - 2;
        plan.step(
          sideOf(lead, j),
          (j + 0.15) * (beat / 2),
          down,
          last
            ? { ...stand, heading: total }
            : { ...stand, heading: headingAt(down), tilt: 0.2, pivot: true },
          { lift: 0.1, tip: 0.15 },
        );
      }
      return plannedMove(
        dancer,
        plan,
        (time) => {
          const share = time / duration;
          const heading = headingAt(time);
          const tuck = eased(share / 0.25) * (1 - eased((share - 0.75) / 0.25));
          const facing = heading - TURN * Math.round(heading / TURN);
          return {
            heading,
            shift: [0, -0.03 + 0.02 * tuck, 0],
            spine: [0, 0, 0.03 * tuck],
            head: [0, -Math.max(-0.9, Math.min(0.9, facing)) * tuck, 0.05],
            arms: arms(
              arm(0.7 - 0.8 * tuck, 0.3 + 0.6 * tuck, 0.5 + 1.4 * tuck),
              arm(0.7 - 0.8 * tuck, 0.3 + 0.6 * tuck, 0.5 + 1.4 * tuck),
            ),
            tail: 0.6 * tuck,
          };
        },
        { place: new THREE.Vector3(), heading: total },
        headingAt,
      );
    },
  };
  return { duration, ...moves[name]() };
}

// ── Overlays ──────────────────────────────────────────────────────────────

/** A gesture's turns at a time, counted in beats from the dance's first: some
 *  arms' in place of what the move does with them, a head's on top. */
function gestureTurns(
  dancer: Dancer,
  { name, side }: NonNullable<DanceMoveAsked["gesture"]>,
  beats: number,
): { put: [string, THREE.Quaternion][]; add: [string, THREE.Quaternion][] } {
  const q = beats - Math.floor(beats);
  const swing = Math.sin(Math.PI * beats);
  const sides: Role[] =
    side === "both"
      ? ["left", "right"]
      : side
        ? [side]
        : name === "wave" || name === "point" || name === "cheek"
          ? ["right"]
          : ["left", "right"];
  const put: [string, THREE.Quaternion][] = [];
  const add: [string, THREE.Quaternion][] = [];
  if (name === "nod") {
    add.push(["head", euler(0, 0, -0.2 * rounded(q))]);
    add.push(["neck", euler(0, 0, -0.08 * rounded(q))]);
    return { put, add };
  }
  for (const each of sides) {
    const pose: ArmPose =
      name === "wave"
        ? arm(2.7, 0.2, 0.25, 0.5 * swing, -0.3)
        : name === "jazz"
          ? arm(2.35, 0.3, 0.15, 0.25 * Math.sin(2 * TURN * beats), -0.45)
          : name === "clap"
            ? arm(0.35 - 0.6 * (1 - rounded(q)) ** 2, 1.25, 0.5, 0, 0.35)
            : name === "hips"
              ? // (Hands on the hips, elbows out, a bounce on each beat.)
                arm(
                  HIPS.out + 0.06 * rounded(q),
                  HIPS.swing,
                  HIPS.elbow,
                  HIPS.wag,
                  HIPS.hand,
                )
              : name === "cheer"
                ? // (Up in a V, punched higher on each beat.)
                  arm(
                    2.35 + 0.3 * rounded(q),
                    0.35,
                    0.55 * (1 - rounded(q)),
                    0,
                    -0.2,
                  )
                : name === "cheek"
                  ? // (The hand up by the cheek, palm out, rocking on the beat.)
                    arm(
                      CHEEK.out + 0.08 * rounded(q),
                      CHEEK.swing,
                      CHEEK.elbow,
                      CHEEK.wag,
                      CHEEK.hand,
                    )
                  : // (Up and out on one beat, down and across on the next.)
                    arm(
                      swing > 0 ? 2.6 : -0.15,
                      swing > 0 ? 0.6 : 0.9,
                      0.05,
                      0,
                      0,
                    );
    put.push(...armTurns(dancer, each, pose));
  }
  return { put, add };
}

function withGesture(body: Body, turns: ReturnType<typeof gestureTurns>): Body {
  const next = new Map(body.turns);
  for (const [name, turn] of turns.put)
    if (next.has(name)) next.set(name, turn);
  for (const [name, turn] of turns.add) {
    const own = next.get(name);
    if (own) next.set(name, own.clone().multiply(turn));
  }
  return { ...body, turns: next };
}

// ── The dance ─────────────────────────────────────────────────────────────

/** Work out a dance. `refuse` makes the error of what cannot be; `where` a
 *  line's name, for what is said of one move. */
export function bakeDance(
  layout: RigLayout,
  asked: DanceAsked,
  refuse: (why: string) => Error,
): BakedDance {
  const { tempo, start, meter, moves: lines } = asked;
  const beat = 60 / tempo;
  const lineOf = (move: DanceMoveAsked): string =>
    move.line === undefined ? "" : ` (line ${move.line})`;
  if (lines.length === 0)
    throw refuse(
      "has a `dance` with no moves: write one a line, as `tap beats 4` or `spin bars 1 left`",
    );
  if (lines.length > MAX_DANCE_MOVES)
    throw refuse(
      `dances ${lines.length} moves, and the most is ${MAX_DANCE_MOVES}`,
    );
  const beats = lines.reduce((sum, { beats: each }) => sum + each, 0);
  const duration = start + beats * beat;
  if (duration > MAX_DANCE_SECONDS * (1 + 1e-9))
    throw refuse(
      `dances for ${short(duration)} s (${beats} beats at ${short(tempo)} a minute${start > 0 ? `, from ${short(start)} s` : ""}), and the most is ${MAX_DANCE_SECONDS} s — fewer beats, or a quicker \`tempo\``,
    );
  for (const move of lines) {
    if (layout.kind === "quadruped" && TWO_LEGGED.includes(move.name))
      throw refuse(
        `dances a \`${move.name}\`${lineOf(move)}, which is for two legs, and a quadruped has four: it may \`step\`, \`sidestep\`, \`spin\`, \`hold\`, \`walk\`, \`run\` and \`jump\``,
      );
    const gesture = move.gesture?.name;
    if (gesture && WITH_ARMS.includes(gesture) && !(layout.kind in BIPEDS))
      throw refuse(
        `dances \`with ${gesture}\`${lineOf(move)}, which needs arms, and a ${layout.kind} has none: \`with nod\` is for any kind`,
      );
  }

  // ── The dancer ──
  const bones = new Map(layout.bones.map((bone) => [bone.name, bone]));
  const bone = (name: string): RigBone => {
    const found = bones.get(name);
    if (!found) throw new Error(`a rig without its ${name}`);
    return found;
  };
  const joint = (name: string): THREE.Vector3 =>
    new THREE.Vector3(...bone(name).at);
  const first = at(layout.bones, 0);
  const legBones = new Set(
    layout.legs.flatMap(({ upper, lower, foot }) => [upper, lower, foot]),
  );
  const limbs: ClipLeg[] = layout.legs.map((leg) => {
    const [hip, knee, ankle] = [leg.upper, leg.lower, leg.foot].map(joint) as [
      THREE.Vector3,
      THREE.Vector3,
      THREE.Vector3,
    ];
    return {
      leg,
      hip,
      ankle,
      length: hip.distanceTo(knee) + knee.distanceTo(ankle),
    };
  });
  const leg = Math.min(...limbs.map(({ length }) => length));
  const dancer: Dancer = {
    layout,
    first,
    joint,
    turned: layout.bones
      .filter(({ name }) => name !== first.name && !legBones.has(name))
      .map(({ name }) => name),
    rests: new Map(
      layout.bones.map(({ name, turn }) => [
        name,
        turn?.clone() ?? new THREE.Quaternion(),
      ]),
    ),
    feet: limbs.map((limb) => ({
      limb,
      // (A four-legged kind's diagonal pairs go together, as at a trot.)
      role:
        layout.kind === "quadruped"
          ? limb.leg.key === "front left" || limb.leg.key === "back right"
            ? "left"
            : "right"
          : limb.leg.key.includes("left")
            ? "left"
            : "right",
      home: limb.ankle.clone(),
      toe: limb.leg.toe,
    })),
    leg,
    ...(layout.kind in BIPEDS
      ? { armRest: BIPEDS[layout.kind as keyof typeof BIPEDS].out }
      : {}),
  };

  // ── The moves, one after another, each from where the last ended ──
  const moves: Move[] = [];
  let frame = ORIGIN;
  let clock = 0;
  const blendOf = (move?: DanceMoveAsked): number =>
    (move?.blend ?? asked.blend) * beat;
  if (start > 0) {
    // Still, until the first beat.
    const plan = new Plan(start);
    const still = plannedMove(
      dancer,
      plan,
      () => ({
        shift: [0, -0.07, 0],
        spine: [0, 0, 0.02],
        arms: [arm(0.3, 0.12, 0.6), arm(0.3, 0.12, 0.6)],
      }),
      ORIGIN,
    );
    moves.push({
      name: "still",
      from: 0,
      duration: start,
      frame,
      blend: blendOf(at(lines, 0)),
      ...still,
    });
    clock = start;
  }
  for (const line of lines) {
    const where = (why: string): Error =>
      refuse(why.replace(/^dances/, `dances${lineOf(line)}`));
    const made = makeMove(dancer, line, beat, where);
    const gesture = line.gesture;
    const from = clock;
    const body = gesture
      ? (time: number): Body =>
          withGesture(
            made.body(time),
            gestureTurns(dancer, gesture, (from + time - start) / beat),
          )
      : made.body;
    moves.push({
      ...made,
      body,
      name: line.name,
      asked: line,
      from,
      frame,
      blend: blendOf(line),
    });
    frame = compose(frame, made.end);
    clock += made.duration;
  }
  const whole = frame;
  const drift = whole.place.length();
  const turned = near(0, whole.heading);
  /** The ring's last move as it is before its first, and the first as it is
   *  after its last. */
  const before = inverse(whole);

  // ── A moment of the dance, mixed where one move blends into the next ──
  const count = moves.length;
  const halfOf = (index: number): number => {
    // The blend into move `index` from the one before it, round the ring.
    const into = at(moves, index % count);
    const from = at(moves, (index - 1 + count) % count);
    return Math.max(
      0,
      Math.min(into.blend / 2, into.duration / 2, from.duration / 2),
    );
  };
  /** The moves a moment is of: one, or two blending, the second `weight` of
   *  the way in. Each is at a time of its own, held at its end before the line
   *  and at its start after it, and in its frame, round the ring too. */
  type Mix = { move: Move; frame: Frame; local: number }[];
  const mixAt = (time: number): { parts: Mix; weight: number } => {
    let index = moves.findIndex(
      (move) => time < move.from + move.duration - 1e-12,
    );
    if (index < 0) index = count - 1;
    const move = at(moves, index);
    const local = Math.min(move.duration, Math.max(0, time - move.from));
    const own = { move, frame: move.frame, local };
    const intoHalf = halfOf(index);
    if (intoHalf > 0 && local < intoHalf) {
      const prior = at(moves, (index - 1 + count) % count);
      return {
        parts: [
          {
            move: prior,
            frame: index === 0 ? compose(before, prior.frame) : prior.frame,
            local: prior.duration,
          },
          own,
        ],
        weight: eased((local + intoHalf) / (2 * intoHalf)),
      };
    }
    const outHalf = halfOf(index + 1);
    if (outHalf > 0 && move.duration - local < outHalf) {
      const next = at(moves, (index + 1) % count);
      return {
        parts: [
          own,
          {
            move: next,
            frame:
              index === count - 1 ? compose(whole, next.frame) : next.frame,
            local: 0,
          },
        ],
        weight: eased((local - move.duration + outHalf) / (2 * outHalf)),
      };
    }
    return { parts: [own], weight: 0 };
  };
  const danceBody = (time: number): Body => {
    const { parts, weight } = mixAt(time);
    const bodies = parts.map(({ move, frame, local }) =>
      framedBody(frame, move.body(local)),
    );
    return bodies.length === 1
      ? at(bodies, 0)
      : mixBodies(at(bodies, 0), at(bodies, 1), weight);
  };
  const danceFoot = (index: number, time: number): FootPose => {
    const { parts, weight } = mixAt(time);
    const feet = parts.map(({ move, frame, local }) =>
      framedFoot(frame, move.foot(index, local)),
    );
    return feet.length === 1
      ? at(feet, 0)
      : mixFeet(at(feet, 0), at(feet, 1), weight, at(limbs, index).length);
  };

  // ── Where a `formation` takes it: the body carried along its path, and
  // the feet stepping there (`formation.ts`) ──
  const marks = asked.travel ?? [];
  marks.forEach((mark, index) => {
    const where = mark.line === undefined ? "" : ` (line ${mark.line})`;
    if (index > 0 && !(mark.time > (marks[index - 1] as TravelMark).time))
      throw refuse(
        `is placed by its \`formation\` at ${short(mark.time)} s${where}, which is not after its mark before`,
      );
    if (mark.time > duration + 1e-9)
      throw refuse(
        `is placed by its \`formation\` at ${short(mark.time)} s${where}, after its dance ends at ${short(duration)} s`,
      );
  });
  const travels = travelsOf(marks, beat);
  const stageAt = (time: number) => travelAt(marks, travels, time);
  /** The body where the formation has it: moved, and turned about itself. */
  const rawBody = (time: number): Body => {
    const body = danceBody(time);
    if (marks.length === 0) return body;
    const { x, z, heading } = stageAt(time);
    body.place.x += x;
    body.place.z += z;
    if (heading !== 0)
      body.turn = new THREE.Quaternion()
        .setFromAxisAngle(UP, heading)
        .multiply(body.turn);
    return body;
  };
  /** A foot where the dance has it, moved with the formation: where no
   *  travel is, the formation stands still. */
  const placedFoot = (index: number, time: number): FootPose => {
    const foot = danceFoot(index, time);
    if (marks.length === 0) return foot;
    const { x, z } = stageAt(time);
    foot.position.x += x;
    foot.position.z += z;
    return foot;
  };
  const headingOf = (turn: THREE.Quaternion): number => {
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(turn);
    return Math.atan2(-forward.z, forward.x);
  };
  /** Of each travel, each foot's plants: down from `from` to `to`, and in the
   *  air from one to the next. */
  type Down = { from: number; to: number; foot: FootPose };
  const gaits: { from: number; to: number; plants: Down[][] }[] = [];
  const travelled: NonNullable<RigDance["travels"]> = [];
  for (const travel of travels) {
    const span = travel.to - travel.from;
    // (The foot on the side it goes to steps first: +z is its right.)
    const lead: Role = Math.sin(travel.way) > 1e-9 ? "left" : "right";
    const plan = (slots: number) => {
      const slot = span / slots;
      let longest = 0;
      const plants = dancer.feet.map((foot, index) => {
        const ownSlots = Array.from({ length: slots }, (_, j) => j).filter(
          (j) => sideOf(lead, j) === foot.role,
        );
        const downs: Down[] = [
          {
            from: travel.from,
            to: travel.from,
            foot: placedFoot(index, travel.from),
          },
        ];
        ownSlots.forEach((j, n) => {
          const up = travel.from + (j + 0.12) * slot;
          const down = travel.from + (j + 0.88) * slot;
          at(downs, downs.length - 1).to = up;
          let foot: FootPose;
          if (n === ownSlots.length - 1) foot = placedFoot(index, travel.to);
          else {
            // Where the body will be over it, halfway through its time down.
            const over = Math.min(travel.to, travel.from + (j + 1.5) * slot);
            const body = rawBody(over);
            const heading = headingOf(body.turn);
            const home = dancer.feet[index]?.home ?? new THREE.Vector3();
            const offset = new THREE.Vector3(
              home.x - first.at[0],
              0,
              home.z - first.at[2],
            ).applyAxisAngle(UP, heading);
            foot = {
              position: new THREE.Vector3(
                body.place.x + offset.x,
                home.y,
                body.place.z + offset.z,
              ),
              heading,
              tilt: 0,
              flat: true,
            };
          }
          const before = at(downs, downs.length - 1).foot.position;
          longest = Math.max(
            longest,
            Math.hypot(foot.position.x - before.x, foot.position.z - before.z),
          );
          downs.push({ from: down, to: travel.to, foot });
        });
        return downs;
      });
      return { plants, longest };
    };
    let slots = Math.max(2, Math.round(span / beat));
    let made = plan(slots);
    if (made.longest > MAX_TRAVEL_STEP * leg) {
      slots *= 2;
      made = plan(slots);
    }
    if (made.longest > MAX_TRAVEL_STEP * leg)
      throw refuse(
        `travels ${short(Math.hypot(travel.bx - travel.ax, travel.bz - travel.az))} in ${short(span)} s to its mark${travel.line === undefined ? "" : ` on line ${travel.line}`}, ${short(made.longest / leg)} legs a step even at two steps a beat, and the most is ${MAX_TRAVEL_STEP} — give it more beats, or a nearer mark`,
      );
    gaits.push({ from: travel.from, to: travel.to, plants: made.plants });
    travelled.push({
      from: travel.from,
      to: travel.to,
      steps: slots,
      stride: made.longest,
    });
  }
  const footAt = (index: number, time: number): FootPose => {
    const gait = gaits.find(({ from, to }) => time >= from && time <= to);
    if (!gait) return placedFoot(index, time);
    const downs = gait.plants[index] as Down[];
    const found = downs.findIndex(({ to }) => time <= to + 1e-9);
    const down = at(downs, found < 0 ? downs.length - 1 : found);
    if (found < 0 || time >= down.from - 1e-9) {
      const { position, heading, tilt, flat } = down.foot;
      return { position: position.clone(), heading, tilt, flat };
    }
    // In the air, from the plant before to this one.
    const before = at(downs, found - 1);
    const share = clamped((time - before.to) / (down.from - before.to));
    const gone = share * share * (3 - 2 * share) * 0.75 + share * 0.25;
    const from = before.foot;
    const to = down.foot;
    const position = from.position.clone().lerp(to.position, gone);
    position.y +=
      Math.min(
        0.14 * leg,
        0.5 * from.position.distanceTo(to.position) + 0.04 * leg,
      ) * hump(share);
    return {
      position,
      heading:
        from.heading +
        (near(from.heading, to.heading) - from.heading) * eased(share),
      tilt:
        from.tilt + (to.tilt - from.tilt) * eased(share) + 0.15 * hump(share),
      flat: false,
    };
  };
  /** Where a leg's hip is, of a body. */
  const hipOf = (body: Body, name: string): THREE.Vector3 => {
    const chain: RigBone[] = [];
    for (let each = bone(name); each.parent; each = bone(each.parent))
      chain.unshift(each);
    const found = body.place.clone();
    const turned = body.turn.clone();
    for (const each of chain) {
      found.add(
        joint(each.name)
          .sub(joint(each.parent ?? first.name))
          .applyQuaternion(turned),
      );
      turned.multiply(body.turns.get(each.name) ?? new THREE.Quaternion());
    }
    return found;
  };

  // ── Moments: when feet come down and leave, the moves' lines ──
  const moments = new Set<number>([0, duration]);
  const clipMoments = new Set<number>();
  for (const move of moves) {
    moments.add(move.from);
    const clip =
      move.name === "walk" || move.name === "run" || move.name === "jump";
    for (const moment of move.moments)
      if (moment > 0 && moment < move.duration) {
        moments.add(move.from + moment);
        if (clip) clipMoments.add(move.from + moment);
      }
  }
  for (const { plants } of gaits)
    for (const downs of plants)
      for (const { from, to } of downs)
        for (const moment of [from, to])
          if (moment > 0 && moment < duration) moments.add(moment);

  // ── Reach: as low as the legs need, and back up gently ──
  const probes = [
    ...new Set([
      ...Array.from({ length: Math.ceil(duration * 60) + 1 }, (_, n) =>
        Math.min(duration, n / 60),
      ),
      ...moments,
    ]),
  ].sort((a, b) => a - b);
  const drops: { time: number; drop: number }[] = [];
  for (const time of probes) {
    const body = rawBody(time);
    let lowered = 0;
    limbs.forEach((limb, index) => {
      const hip = hipOf(body, limb.leg.upper);
      const { position } = footAt(index, time);
      const reach = limb.length * LEG_REACH;
      const beside = Math.hypot(hip.x - position.x, hip.z - position.z);
      const below = reach * reach - beside * beside;
      const what = (): string => {
        const named = mixAt(time)
          .parts.map(({ move }) => move.asked)
          .find(Boolean);
        return named
          ? `its \`${named.name}\`${lineOf(named)}`
          : "its first beat";
      };
      if (!(below > 0))
        throw refuse(
          `dances a step its legs do not reach, at ${short(time)} s, in ${what()} — a lower \`stride\`, or a longer \`blend\``,
        );
      const drop = hip.y - position.y - Math.sqrt(below);
      if (drop > limb.length * 0.45)
        throw refuse(
          `dances a step its legs reach only on their knees, at ${short(time)} s, in ${what()} — a lower \`stride\``,
        );
      lowered = Math.max(lowered, drop);
    });
    if (lowered > 0) drops.push({ time, drop: lowered });
  }
  const give = (leg * STEP_GIVE) / (2 * beat) ** 2;
  const loweredAt = (time: number): number =>
    drops.reduce((most, { time: asking, drop }) => {
      const apart = Math.abs(time - asking);
      const away = Math.min(apart, duration - apart);
      return Math.max(most, drop - give * away * away);
    }, 0);
  const bodyAt = (time: number): Body => {
    const body = rawBody(time);
    body.place.y -= loweredAt(time);
    return body;
  };

  // ── Keys of the bones: evenly, and as feet land and leave, where a body
  // changes at once (a jump's landing). With too many for a track, fewer
  // even ones, and then only a clip's moments. ──
  let marked = [...moments].filter((time) => time > 0 && time < duration);
  let steps = Math.max(12, Math.ceil(duration * CLIP_KEY_RATE));
  if (steps + marked.length + 1 > MAX_POSE_KEYS) {
    steps = Math.max(
      Math.ceil(duration * 15),
      MAX_POSE_KEYS - 1 - marked.length,
    );
    if (steps + marked.length + 1 > MAX_POSE_KEYS) {
      marked = marked.filter((time) => clipMoments.has(time));
      steps = MAX_POSE_KEYS - 1 - marked.length;
    }
  }
  const step = duration / steps;
  const times = [
    ...new Set([
      ...Array.from({ length: steps + 1 }, (_, n) =>
        n === steps ? duration : n * step,
      ).filter((tick) =>
        marked.every((moment) => Math.abs(moment - tick) > step / 4),
      ),
      ...marked,
      0,
      duration,
    ]),
  ].sort((a, b) => a - b);
  const motions = new Map<string, RigMotion>();
  const last = new Map<string, THREE.Quaternion>();
  const write = (name: string, turn: THREE.Quaternion): void => {
    const motion = motions.get(name) ?? { turn: [] };
    motions.set(name, motion);
    const prior = last.get(name);
    // Of a rotation's two quaternions, the one on the side of the key before.
    if (prior && prior.dot(turn) < 0)
      turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
    last.set(name, turn);
    motion.turn.push(...turn.toArray());
  };
  const unrest = new Map(
    layout.bones.map(({ name, turn }) => [name, turn?.clone().invert()]),
  );
  const rest = joint(first.name);
  for (const time of times) {
    const { place, turn, turns } = bodyAt(time);
    write(first.name, turn.clone());
    const motion = motions.get(first.name) as RigMotion;
    (motion.position ??= []).push(...place.clone().sub(rest).toArray());
    for (const [name, own] of turns) {
      const undo = unrest.get(name);
      write(name, undo ? undo.clone().multiply(own) : own.clone());
    }
  }

  // ── Each foot's lines: locked where it is down and still, keyed between ──
  const spans = new Map<string, RigSpan[]>();
  const spanOf = (foot: FootPose): Omit<RigSpan, "from"> => ({
    position: foot.position.toArray(),
    turn: new THREE.Quaternion()
      .setFromAxisAngle(UP, foot.heading)
      .multiply(euler(0, 0, -foot.tilt)),
  });
  const fine = [
    ...new Set([
      ...Array.from({ length: Math.ceil(duration * 120) + 1 }, (_, n) =>
        Math.min(duration, n / 120),
      ),
      ...moments,
    ]),
  ].sort((a, b) => a - b);
  limbs.forEach((limb, index) => {
    const locks: [number, number][] = [];
    let run: { from: number; to: number; at: THREE.Vector3 } | undefined;
    const close = (): void => {
      if (run && run.to - run.from > MOMENT) locks.push([run.from, run.to]);
      run = undefined;
    };
    for (const time of fine) {
      const foot = footAt(index, time);
      if (
        foot.flat &&
        run &&
        foot.position.distanceTo(run.at) <= limb.length * 1e-7
      )
        run.to = time;
      else {
        close();
        if (foot.flat) run = { from: time, to: time, at: foot.position };
      }
    }
    close();
    const outside = (time: number): boolean =>
      locks.every(([from, to]) => time < from - MOMENT || time > to + MOMENT);
    const lines = (stride: number): RigSpan[] => {
      const keyed = [
        ...new Set([
          ...times.filter((_, n) => n % stride === 0 || n === times.length - 1),
          ...moments,
        ]),
      ]
        .filter(outside)
        .sort((a, b) => a - b);
      const made: RigSpan[] = [];
      for (const [from, to] of locks) {
        while (keyed.length > 0 && at(keyed, 0) < from) {
          const time = keyed.shift() as number;
          made.push({ from: time, ...spanOf(footAt(index, time)) });
        }
        made.push({ from, to, ...spanOf(footAt(index, (from + to) / 2)) });
      }
      for (const time of keyed)
        made.push({ from: time, ...spanOf(footAt(index, time)) });
      return made;
    };
    let stride = 1;
    let made = lines(stride);
    while (made.length > MAX_IK_SPANS && stride < 8) made = lines(++stride);
    if (made.length > MAX_IK_SPANS)
      throw refuse(
        `dances for too long for its feet to be worked out: ${made.length} lines for its "${limb.leg.foot}", and the most is ${MAX_IK_SPANS} — fewer beats`,
      );
    spans.set(limb.leg.foot, made);
  });

  return {
    dance: {
      tempo,
      meter,
      start,
      beats,
      duration,
      moves: moves
        .filter((move) => move.asked)
        .map((move) => {
          const line = move.asked as DanceMoveAsked;
          return {
            name: line.name,
            beats: line.beats,
            at: move.from,
            ...(line.side ? { side: line.side } : {}),
            ...(line.gesture
              ? {
                  gesture: `${line.gesture.name}${line.gesture.side ? ` ${line.gesture.side}` : ""}`,
                }
              : {}),
          };
        }),
      drift,
      turned,
      ...(travelled.length > 0 ? { travels: travelled } : {}),
    },
    times,
    motions,
    spans,
  };
}

/** A dance in a sentence, for the agent that wrote it. */
export function describeDance(dance: RigDance, slip: number): string {
  const { tempo, meter, beats, start, duration, moves, drift, turned } = dance;
  const bars = beats / meter;
  const listed = moves
    .slice(0, 12)
    .map(
      ({ name, beats: each, side, gesture }) =>
        `${name} ${each}${side ? ` ${side}` : ""}${gesture ? ` with ${gesture}` : ""}`,
    )
    .join(", ");
  const more = moves.length > 12 ? `, and ${moves.length - 12} more` : "";
  const loop =
    drift < 1e-6 && Math.abs(turned) < 1e-6
      ? "it ends where it began, so it loops without a jump"
      : `it ends ${short(drift)} from where it began${Math.abs(turned) < 1e-6 ? "" : `, turned ${short((turned * 180) / Math.PI)}°`}, and jumps back as it loops: balance its sidesteps, spins and steps`;
  const { travels = [] } = dance;
  const travel =
    travels.length > 0
      ? `; its \`formation\` takes it ${travels.length} time${travels.length === 1 ? "" : "s"} across the stage, in ${travels.map(({ steps }) => steps).join(", ")} steps`
      : "";
  return ` Dance at ${short(tempo)} beats a minute, ${meter} a bar: ${Number.isInteger(bars) ? `${bars} bars` : `${short(bars)} bars`} (${beats} beats), ${short(duration - start)} s${start > 0 ? ` from ${short(start)} s, ${short(duration)} s in all` : ""}: ${listed}${more}; ${loop}${travel}; feet planted within ${slip}.`;
}
