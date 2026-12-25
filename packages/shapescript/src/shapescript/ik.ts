// An `ik "foot" { … }` of a `skeleton`: the two bones above the named one (a
// thigh and a shin, an upper arm and a forearm) turned so that it is where
// the block says, and a foot held to one place while it stands there.
//
// Worked out once, as the model is built, and written as the turns of the
// three bones (`PoseTrack.turn`): a seek, a player and a file read those keys
// and solve nothing. The solution is the law of cosines, with no iteration:
// square roots and products, so every engine makes the same keys.
//
//   - Where the named bone is to be is a list of spans in order of time: a
//     `lock` (one place for a while, on the skeleton's ground or on a bone
//     that moves), a `key` (a place at a moment) and an `fk` (the bones' own
//     lines for a while). Between two places it goes from one to the other,
//     each where it then is; between a place and an `fk` the three bones turn
//     from the one answer to the other.
//   - `pole` is the way the middle joint bends, in the axes of the bone the
//     limb hangs from. It also says how the two bones are turned about their
//     own length: a limb at rest, straight, is solved as no turn at all.
//   - Between two keys a bone turns evenly and the foot leaves its place by a
//     hair. While it is locked the middle of every step is looked at, and a
//     step that strays is halved (`IK_ACCURACY`, `IK_HALVINGS`).
//   - Nothing here makes a number that is not finite: a place out of reach is
//     reached for with a straight limb, one nearer than the limb folds with a
//     folded one, and a limb along its own pole keeps the side it bent to.
//     Each is found out and told (`IkResult`).
//   - A figure that stands still is solved once for as long as it stands: a
//     time that asks, number for number, what the time before it asked has
//     that time's answer, and is not counted as solved (`IkResult.solves`,
//     `IkResult.reused`). No number is compared within a tolerance. The keys
//     made are the same ones, at the same times.

import * as THREE from "three";
import {
  MAX_POSE_KEYS,
  POSE_FORMULA_RATE,
  poseMatrixAt,
  type PoseChannel,
  type PoseTrack,
} from "./pose";

/** The most times the limbs of one model are solved, over all its `ik`s: at
 *  each key made, and once between two while a lock holds, but for a time
 *  that asks exactly what the one before it did. Three bones' keys of them
 *  all fit in one clip (`MAX_CLIP_SAMPLES`). It is also the most times one
 *  `ik` is looked at, solved or not. */
export const MAX_IK_SOLVES = 16_384;

/** The most spans (`lock`, `key` and `fk` lines, as loops repeat them) one
 *  `ik` has. */
export const MAX_IK_SPANS = 1024;

/** How far a locked bone may be from its place between two keys before the
 *  step between them is halved, as a share of the limb's length; a place is
 *  out of reach when it is missed by more. */
export const IK_ACCURACY = 1e-4;
/** The same of a clip's feet (`IkTask.cycle`), whose every key is written
 *  again in each cycle: 0.4 mm on a leg of half a metre. */
const CYCLE_ACCURACY = 8e-4;

/** How many times a step may be halved: to 480 a second, which a clip's 600
 *  ticks a second still tell apart. (A `cycle` has keys half as often to
 *  begin with, and may be halved once more.) */
const IK_HALVINGS = 3;

/** How near a limb may be to the line of its pole, as the sine of the angle
 *  between them, before the pole says nothing of which way it bends. */
const POLE_SINE = 0.02;

/** How far from the joint the turn of a locked foot is judged at, as a share
 *  of the limb's length: about where its toe is. */
const FOOT_SHARE = 0.25;

/** How much of the time between two locks a bone with a `lift` takes to climb
 *  to a higher place, from the first of it, or to come down to a lower one,
 *  to the last. */
const LIFT_LEAD = 0.6;

/** The moment before a `hold` jumps, as a clip writes one. */
const HOLD_MOMENT = 1 / 600;

/** One bone as the solver reads it. */
export interface IkBone {
  parent?: number;
  /** What stands between its parent's group and its own: `group`s. */
  lead: THREE.Matrix4;
  /** Where it rests, after `lead`. */
  rest: THREE.Matrix4;
  /** What moves it: absent for a bone that keeps its rest. */
  track?: PoseTrack;
}

/** Where the named bone is to be for a while, or (`fk`) is not said to be. */
export interface IkSpan {
  kind: "lock" | "key" | "fk";
  from: number;
  /** `from` itself for a `key`. */
  to: number;
  /** The bone the place is on; absent for the skeleton's own space. */
  on?: number;
  /** Its joint there. Absent in a `lock`: where the bones' own lines have it
   *  when the lock begins. */
  position?: THREE.Vector3;
  /** Its turn from how it rests in the skeleton, in the axes of what it is
   *  on. Absent with `position`: none. */
  orientation?: THREE.Quaternion;
}

/** One `ik` to solve. */
export interface IkTask {
  upper: number;
  lower: number;
  end: number;
  pole: THREE.Vector3;
  lift: number;
  ease: "linear" | "smooth";
  /** Earliest first, each beginning after the one before has ended. */
  spans: IkSpan[];
  /** All it reads and all its spans ask is one `period` done `repeat` times
   *  over, each a moved copy of the first (a `rig`'s clip): the first is
   *  solved, and the rest is those turns again. `spans` are the first's. */
  cycle?: { period: number; repeat: number };
}

/** A stretch of time something was so, and when it was most so. */
export interface IkTrouble {
  from: number;
  to: number;
  worst: number;
  at: number;
}

/** What one `ik` came to. */
export interface IkResult {
  /** The three bones' turns, at the same times. */
  times: number[];
  upper: number[];
  lower: number[];
  end: number[];
  /** The two bones' lengths added up. */
  length: number;
  /** The furthest the named bone's joint is from its place while a lock
   *  holds, at and halfway between its keys. */
  slip: number;
  /** A place further than the limb is long, by `worst`; a place nearer than
   *  it folds; and the limb along its pole (no `worst`). */
  far?: IkTrouble;
  near?: IkTrouble;
  along?: IkTrouble;
  /** How many times it was solved. */
  solves: number;
  /** How many times it was looked at and asked exactly what it had just been
   *  solved for, and so was not solved again. */
  reused: number;
}

/** The bones above `bone`, and itself: what it is carried by. */
export function ikCarriers(bones: readonly IkBone[], bone: number): number[] {
  const found: number[] = [];
  for (
    let each: number | undefined = bone;
    each !== undefined;
    each = bones[each]?.parent
  )
    found.push(each);
  return found;
}

/** The bones a task must know the motion of before it is solved. */
export function ikReads(bones: readonly IkBone[], task: IkTask): Set<number> {
  const reads = new Set<number>();
  const above = bones[task.upper]?.parent;
  if (above !== undefined)
    ikCarriers(bones, above).forEach((bone) => reads.add(bone));
  for (const { on } of task.spans)
    if (on !== undefined)
      ikCarriers(bones, on).forEach((bone) => reads.add(bone));
  return reads;
}

const ONE = new THREE.Vector3(1, 1, 1);

/** `vector` without its part along `unit`, at length 1; undefined when
 *  nothing (or too little to have a direction) is left. */
function across(
  vector: THREE.Vector3,
  unit: THREE.Vector3,
  least: number,
): THREE.Vector3 | undefined {
  const size = vector.length();
  if (!(size > 0)) return undefined;
  const left = vector
    .clone()
    .divideScalar(size)
    .addScaledVector(unit, -vector.dot(unit) / size);
  const sine = left.length();
  return sine > least ? left.divideScalar(sine) : undefined;
}

/** Some direction across `unit`: always the same one. */
function anyAcross(unit: THREE.Vector3): THREE.Vector3 {
  const [x, y, z] = unit.toArray().map(Math.abs) as [number, number, number];
  const axis =
    x <= y && x <= z
      ? new THREE.Vector3(1, 0, 0)
      : y <= z
        ? new THREE.Vector3(0, 1, 0)
        : new THREE.Vector3(0, 0, 1);
  return across(axis, unit, 0) as THREE.Vector3;
}

/** The turn whose x axis is `along` and whose y axis is `side`: two unit
 *  directions, square to each other. */
function turnOf(along: THREE.Vector3, side: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(
      along,
      side,
      new THREE.Vector3().crossVectors(along, side),
    ),
  );
}

/** A two-bone limb in the space its first joint rests in, with that joint at
 *  the origin. */
export interface Limb {
  /** From the first joint to the middle one at rest, and on to the end. */
  first: THREE.Vector3;
  second: THREE.Vector3;
  /** The way the middle joint bends. */
  pole: THREE.Vector3;
  lengths: readonly [number, number];
  /** The inverses of how the two are turned at rest. */
  restFirst: THREE.Quaternion;
  restSecond: THREE.Quaternion;
}

/** A limb by its two offsets at rest and its pole, each longer than 0. */
export function limbOf(
  first: THREE.Vector3,
  second: THREE.Vector3,
  pole: THREE.Vector3,
): Limb {
  const along = first.clone().normalize();
  const on = second.clone().normalize();
  // The hinge at rest: square to the thigh and the pole. A pole along the
  // thigh says nothing, and the bend the limb rests in does, or any will do.
  const bent = first
    .clone()
    .addScaledVector(
      first.clone().add(second),
      -first.dot(first.clone().add(second)) /
        Math.max(first.clone().add(second).lengthSq(), Number.MIN_VALUE),
    );
  const front =
    across(pole, along, POLE_SINE) ??
    across(bent, along, POLE_SINE) ??
    anyAcross(along);
  const hinge = new THREE.Vector3().crossVectors(along, front);
  const hingeOn = across(hinge, on, POLE_SINE) ?? anyAcross(on);
  return {
    first,
    second,
    pole,
    lengths: [first.length(), second.length()],
    restFirst: turnOf(along, hinge.normalize()).invert(),
    restSecond: turnOf(on, hingeOn).invert(),
  };
}

/** A limb's answer: the turns of its two parts from rest (the second's is of
 *  the space the limb is in, not of the first part), and what there was to
 *  say. */
export interface LimbTurns {
  first: THREE.Quaternion;
  second: THREE.Quaternion;
  /** Where its end is. */
  end: THREE.Vector3;
  /** The way it bends: handed to the next time's answer, which keeps it
   *  where the pole says nothing. */
  side: THREE.Vector3;
  /** Whether the pole said nothing. */
  along: boolean;
  /** How far the place is past the limb's length (above 0), or nearer than
   *  it folds (below 0). */
  beyond: number;
}

/** How far `place` is from a limb's first joint and which way, and the
 *  pole's part across that way: undefined where the pole says nothing of
 *  the bend, and the answer keeps the side it bent to before. */
function aimOf(
  limb: Limb,
  place: THREE.Vector3,
): { distance: number; toward: THREE.Vector3; asked?: THREE.Vector3 } {
  const length = limb.lengths[0] + limb.lengths[1];
  const distance = place.length();
  const toward =
    distance > length * 1e-9
      ? place.clone().divideScalar(distance)
      : limb.first.clone().normalize();
  const asked = across(limb.pole, toward, POLE_SINE);
  return { distance, toward, ...(asked ? { asked } : {}) };
}

/** Turn `limb` so that its end is at `place`, or as near as it reaches. Its
 *  middle joint is on the pole's side of the line from its first joint to
 *  its end. */
export function solveLimb(
  limb: Limb,
  place: THREE.Vector3,
  before?: THREE.Vector3,
): LimbTurns {
  const [first, second] = limb.lengths;
  const length = first + second;
  const { distance, toward, asked } = aimOf(limb, place);
  // (Never quite folded onto its first joint, which is in no direction.)
  const least = Math.max(Math.abs(first - second), length * 1e-9);
  const reach = Math.min(length, Math.max(least, distance));
  const side =
    asked ??
    (before && across(before, toward, POLE_SINE)) ??
    across(limb.first, toward, POLE_SINE) ??
    anyAcross(toward);
  // The law of cosines, at the first joint.
  const cosine = Math.min(
    1,
    Math.max(
      -1,
      (first * first + reach * reach - second * second) / (2 * first * reach),
    ),
  );
  const sine = Math.sqrt(Math.max(0, 1 - cosine * cosine));
  const along = toward
    .clone()
    .multiplyScalar(cosine)
    .addScaledVector(side, sine)
    .normalize();
  const end = toward.clone().multiplyScalar(reach);
  const on = end.clone().addScaledVector(along, -first);
  const hinge = new THREE.Vector3().crossVectors(toward, side).normalize();
  if (on.length() > length * 1e-9) on.normalize();
  else on.copy(along).negate();
  return {
    first: turnOf(along, hinge).multiply(limb.restFirst),
    second: turnOf(on, hinge).multiply(limb.restSecond),
    end,
    side,
    along: asked === undefined,
    beyond:
      distance > length
        ? distance - length
        : distance < Math.abs(first - second)
          ? distance - Math.abs(first - second)
          : 0,
  };
}

/** A place in what it is on: where the joint is, and how the bone is turned
 *  there. */
interface Place {
  on?: number;
  position: THREE.Vector3;
  turn: THREE.Quaternion;
}

/** What the three bones are at a time. */
interface Solved {
  time: number;
  turns: [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];
  side: THREE.Vector3;
}

/** All that the three bones' turns at a time are worked out from, but for the
 *  side the limb bent to the time before. */
interface Asked {
  /** Where the end is to be; also where it is not followed (`fk`). */
  place?: Place;
  /** The space the limb rests in. Absent where nothing is followed, and the
   *  turns are the bones' own. */
  root?: THREE.Matrix4;
  share: number;
  /** The bones' own turns, where they are part of the answer. */
  own?: Solved["turns"];
  /** Every number of these that the answer reads, in one order: two times
   *  with the same numbers have the same answer. */
  numbers: number[];
}

/** An answer, kept for the time after it. */
interface Kept {
  numbers: number[];
  turns: Solved["turns"];
  /** The way it bent; absent where nothing was followed, and the side is
   *  the one handed in. */
  side?: THREE.Vector3;
  /** Whether the pole said nothing, and the answer is also of `before`. */
  along: boolean;
  before?: THREE.Vector3;
  /** What there was to say of it, said again of each time it answers. */
  told: ["far" | "near" | "along", number][];
}

/** The same numbers, each bit for bit (0 and -0 are two). */
const sameNumbers = (one: readonly number[], other: readonly number[]) =>
  one.length === other.length &&
  one.every((value, index) => Object.is(value, other[index]));

const sameSide = (one?: THREE.Vector3, other?: THREE.Vector3): boolean =>
  one === other ||
  (one !== undefined &&
    other !== undefined &&
    sameNumbers(one.toArray(), other.toArray()));

/** The time to read a track at for `time`. Where every channel's key before
 *  `time` and its key after are the same numbers, the track is still from
 *  the latest of those keys on, and is read there: every time of the stretch
 *  then reads the very same numbers, where reading each at its own time adds
 *  the rounding of a turn between two equal keys. Anywhere else, `time`. */
function settledAt(track: PoseTrack, time: number): number {
  const channels: [PoseChannel | undefined, number][] = [
    [track.position, 3],
    [track.orientation, 3],
    [track.size, 3],
    [track.turn, 4],
  ];
  let settled = -Infinity;
  for (const [channel, width] of channels) {
    if (!channel) continue;
    const { times, values } = channel;
    // (The key `pose.ts` reads at: the last that is not later.)
    let low = 0;
    let high = times.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((times[middle] as number) <= time) low = middle;
      else high = middle - 1;
    }
    const start = times[low];
    // (Before its first key a channel is that key's.)
    if (start === undefined || !(start <= time)) continue;
    if (low < times.length - 1)
      for (let axis = 0; axis < width; axis++)
        if (
          !Object.is(
            values[low * width + axis],
            values[(low + 1) * width + axis],
          )
        )
          return time;
    settled = Math.max(settled, start);
  }
  return settled > -Infinity ? settled : time;
}

const smooth = (share: number): number => share * share * (3 - 2 * share);

/** Solve one task: `bones` with the motion of everything it reads, and with
 *  its own three bones' `track`s as their own lines have them. Throws what
 *  `tooMany` makes when it would solve more than `left` times, before it
 *  solves at all. A time that asks exactly what the time before it asked is
 *  not solved again, and is not one of those times. */
export function solveIk(
  bones: readonly IkBone[],
  task: IkTask,
  left: number,
  tooMany: (needed: number) => Error,
  checkBudget: () => void,
): IkResult {
  const bone = (index: number): IkBone => bones[index] as IkBone;
  const { upper, lower, end, spans } = task;

  // ── Where bones are ──
  const local = (index: number, time: number): THREE.Matrix4 => {
    const { lead, rest, track } = bone(index);
    const placed = track
      ? poseMatrixAt(track, settledAt(track, time))
      : new THREE.Matrix4().copy(rest);
    return placed.premultiply(lead);
  };
  const worldAt = (index: number | undefined, time: number): THREE.Matrix4 => {
    const world = new THREE.Matrix4();
    for (let each = index; each !== undefined; each = bone(each).parent)
      world.premultiply(local(each, time));
    return world;
  };
  const turnIn = (matrix: THREE.Matrix4): THREE.Quaternion =>
    new THREE.Quaternion().setFromRotationMatrix(matrix);
  const placeIn = (matrix: THREE.Matrix4): THREE.Vector3 =>
    new THREE.Vector3().setFromMatrixPosition(matrix);

  // ── The limb, which is the same at every time ──
  const { parent, lead, rest } = bone(upper);
  /** From the bone the limb hangs from to where the limb rests. */
  const stand = lead.clone().multiply(rest);
  const toLower = bone(lower).lead.clone().multiply(bone(lower).rest);
  const toEnd = bone(end).lead.clone().multiply(bone(end).rest);
  const lowerTurn = turnIn(toLower);
  const endTurn = turnIn(toEnd);
  const limb = limbOf(
    placeIn(toLower),
    placeIn(toEnd).applyQuaternion(lowerTurn),
    task.pole.clone().applyQuaternion(turnIn(stand).invert()),
  );
  const length = limb.lengths[0] + limb.lengths[1];

  const restTurn = new THREE.Quaternion();
  for (const each of ikCarriers(bones, end))
    restTurn.premultiply(
      turnIn(bone(each).lead.clone().multiply(bone(each).rest)),
    );
  const places = spans.map((span): Place | undefined => {
    if (span.kind === "fk") return undefined;
    const on = span.on === undefined ? {} : { on: span.on };
    const stood = span.position
      ? undefined
      : worldAt(span.on, span.from).invert().multiply(worldAt(end, span.from));
    return {
      ...on,
      position: span.position ?? placeIn(stood as THREE.Matrix4),
      turn:
        stood && !span.orientation
          ? turnIn(stood)
          : (span.orientation?.clone() ?? new THREE.Quaternion()).multiply(
              restTurn,
            ),
    };
  });

  // ── Where its end is to be at a time, and how far that is followed ──
  const standing = (index: number, time: number): Place | undefined => {
    const place = places[index];
    if (!place || place.on === undefined) return place;
    const world = worldAt(place.on, time);
    return {
      position: place.position.clone().applyMatrix4(world),
      turn: turnIn(world).multiply(place.turn),
    };
  };
  /** The last span that has begun by `time`: -1 before the first. */
  const spanAt = (time: number): number => {
    let low = -1;
    let high = spans.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((spans[middle] as IkSpan).from <= time) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const askedAt = (
    time: number,
  ): { place?: Place; share: number; locked: boolean } => {
    const index = spanAt(time);
    const here = spans[index];
    const next = spans[index + 1];
    if (!here || !next || time <= here.to) {
      const one = Math.max(0, index);
      const place = standing(one, time);
      return {
        ...(place ? { place } : {}),
        share: place ? 1 : 0,
        locked: here?.kind === "lock" && time <= here.to,
      };
    }
    const share = (time - here.to) / (next.from - here.to);
    const eased = task.ease === "smooth" ? smooth(share) : share;
    const from = standing(index, time);
    const to = standing(index + 1, time);
    if (!from || !to) {
      const place = from ?? to;
      return {
        ...(place ? { place } : {}),
        share: from ? 1 - eased : to ? eased : 0,
        locked: false,
      };
    }
    const position = from.position.clone().lerp(to.position, eased);
    if (task.lift > 0 && here.kind === "lock" && next.kind === "lock") {
      // Over the edge of a step: up before it goes on, and down after.
      const climb = to.position.y - from.position.y;
      const risen =
        climb > 0
          ? smooth(Math.min(1, share / LIFT_LEAD))
          : 1 - smooth(Math.min(1, (1 - share) / LIFT_LEAD));
      position.y =
        from.position.y +
        climb * risen +
        task.lift * 16 * share * share * (1 - share) * (1 - share);
    }
    return {
      place: { position, turn: from.turn.clone().slerp(to.turn, eased) },
      share: 1,
      locked: false,
    };
  };

  // ── One time ──
  const ownTurn = (index: number, time: number): THREE.Quaternion => {
    const { track, rest: at } = bone(index);
    if (!track) return new THREE.Quaternion();
    return turnIn(
      at
        .clone()
        .invert()
        .multiply(poseMatrixAt(track, settledAt(track, time))),
    );
  };
  const troubles: Partial<Record<"far" | "near" | "along", IkTrouble>> = {};
  const tell = (
    kind: "far" | "near" | "along",
    time: number,
    worst: number,
  ): void => {
    const told = troubles[kind];
    if (!told) {
      troubles[kind] = { from: time, to: time, worst, at: time };
      return;
    }
    told.from = Math.min(told.from, time);
    told.to = Math.max(told.to, time);
    if (worst > told.worst) Object.assign(told, { worst, at: time });
  };
  // What a time asks, read once: every bone it reads, where it then is.
  const reads = new Map<number, Asked>();
  const read = (time: number): Asked => {
    const known = reads.get(time);
    if (known) return known;
    checkBudget();
    const { place, share } = askedAt(time);
    const root =
      place && share !== 0 ? worldAt(parent, time).multiply(stand) : undefined;
    const own: Solved["turns"] | undefined =
      !root || share < 1
        ? [ownTurn(upper, time), ownTurn(lower, time), ownTurn(end, time)]
        : undefined;
    const numbers = [root ? 1 : 0];
    if (place && root)
      numbers.push(
        share,
        ...place.position.toArray(),
        ...place.turn.toArray(),
        ...root.elements,
      );
    for (const turn of own ?? []) numbers.push(...turn.toArray());
    const asked: Asked = {
      ...(place ? { place } : {}),
      ...(root ? { root } : {}),
      share,
      ...(own ? { own } : {}),
      numbers,
    };
    reads.set(time, asked);
    return asked;
  };
  /** Where the end is asked to be, in the limb's own space. */
  const reach = (place: Place, root: THREE.Matrix4): THREE.Vector3 =>
    place.position.clone().applyMatrix4(root.clone().invert());
  const copies = (turns: Solved["turns"]): Solved["turns"] =>
    turns.map((turn) => turn.clone()) as Solved["turns"];

  let solves = 0;
  let reused = 0;
  /** The most times this task is solved with no step halved: known before
   *  the first (below). */
  let most = 0;
  /** The last answer of the times set out beforehand, and the last of all:
   *  another once a step has been halved. */
  const kept: { planned?: Kept; last?: Kept } = {};
  /** `was` for another time, where that time asks the same of it. */
  const again = (
    was: Kept | undefined,
    asked: Asked,
    time: number,
    before?: THREE.Vector3,
  ): Solved | undefined => {
    if (!was || !sameNumbers(was.numbers, asked.numbers)) return undefined;
    // (Where the pole said nothing, the answer is of the side before too.)
    if (was.along && !sameSide(was.before, before)) return undefined;
    for (const [kind, worst] of was.told) tell(kind, time, worst);
    return {
      time,
      turns: copies(was.turns),
      side: was.side ?? before ?? limb.pole,
    };
  };
  const solve = (
    time: number,
    before: THREE.Vector3 | undefined,
    planned: boolean,
  ): Solved => {
    const asked = read(time);
    for (const was of new Set([kept.planned, kept.last])) {
      const same = again(was, asked, time, before);
      if (!was || !same) continue;
      reused += 1;
      kept.last = was;
      if (planned) kept.planned = was;
      return same;
    }
    // (Never reached: what is set out fits, and a step is halved only where
    // that fits too. The limit holds whatever is wrong with that.)
    if (solves >= left) throw tooMany(Math.max(most, solves + 1));
    solves += 1;
    const keep = (answer: Kept): void => {
      kept.last = answer;
      if (planned) kept.planned = answer;
    };
    const { place, root, share, numbers } = asked;
    // (Read wherever nothing is followed, and wherever `share` is under 1.)
    const own = (): Solved["turns"] => copies(asked.own as Solved["turns"]);
    if (!place || !root) {
      const turns = own();
      keep({ numbers, turns: copies(turns), along: false, told: [] });
      return { time, turns, side: before ?? limb.pole };
    }
    const told: Kept["told"] = [];
    const say = (kind: "far" | "near" | "along", worst: number): void => {
      told.push([kind, worst]);
      tell(kind, time, worst);
    };
    const turns = solveLimb(limb, reach(place, root), before);
    const slack = length * IK_ACCURACY;
    if (turns.beyond > slack) say("far", turns.beyond);
    if (turns.beyond < -slack) say("near", -turns.beyond);
    if (turns.along) say("along", 0);
    const second = turns.second.clone().multiply(lowerTurn);
    const solved: Solved["turns"] = [
      turns.first,
      turns.first.clone().multiply(lowerTurn).invert().multiply(second),
      turnIn(root)
        .multiply(second)
        .multiply(endTurn)
        .invert()
        .multiply(place.turn),
    ];
    if (share < 1)
      own().forEach((turn, index) => {
        const to = solved[index as 0 | 1 | 2];
        to.copy(turn.slerp(to, share));
      });
    keep({
      numbers,
      turns: copies(solved),
      side: turns.side,
      along: turns.along,
      ...(before ? { before } : {}),
      told,
    });
    return { time, turns: solved, side: turns.side };
  };
  /** Where the limb's end is with the three turned so. */
  const endAt = (time: number, turns: Solved["turns"]): THREE.Matrix4 => {
    const turned = (turn: THREE.Quaternion): THREE.Matrix4 =>
      new THREE.Matrix4().compose(new THREE.Vector3(), turn, ONE);
    return worldAt(parent, time)
      .multiply(stand)
      .multiply(turned(turns[0]))
      .multiply(toLower)
      .multiply(turned(turns[1]))
      .multiply(toEnd)
      .multiply(turned(turns[2]));
  };

  // ── The times: every key of what it reads, and even steps between ──
  const knots = [0];
  for (const { from, to } of spans) knots.push(from, to);
  for (const index of new Set([...ikReads(bones, task), upper, lower, end])) {
    const { track } = bone(index);
    if (!track) continue;
    for (const channel of [track.position, track.orientation, track.turn])
      for (const time of channel?.times ?? []) {
        knots.push(time);
        if (track.ease === "hold" && time > HOLD_MOMENT)
          knots.push(time - HOLD_MOMENT);
      }
  }
  knots.sort((a, b) => a - b);
  const { cycle } = task;
  if (cycle) {
    const within = knots.filter((time) => time < cycle.period * (1 - 1e-9));
    knots.splice(0, knots.length, ...within, cycle.period);
  }
  const until = knots[knots.length - 1] as number;
  const steps = Math.min(
    MAX_POSE_KEYS - 1,
    Math.max(1, Math.ceil(until * POSE_FORMULA_RATE)),
  );
  const step = until / steps;
  const times = [0];
  const last = (): number => times[times.length - 1] as number;
  let even = 1;
  for (const knot of knots) {
    // (A clip's own keys are near enough to one another.)
    for (; !cycle && even * step < knot - step / 4; even++)
      if (even * step > last() + step / 4) times.push(even * step);
    if (knot > last() + step * 1e-6) times.push(knot);
  }
  const lockedOver = (from: number, to: number): boolean =>
    spans.some(
      (span) =>
        span.kind === "lock" &&
        from >= span.from - step * 1e-6 &&
        to <= span.to + step * 1e-6,
    );
  // ── What is set out: every time, and while a lock holds the middle of
  // every step, in the order they are solved. Each is read before any is
  // solved, and costs a solution unless it asks exactly what the one before
  // it asks: so what would not fit is refused before anything is solved. ──
  const plan = [0];
  times.forEach((time, index) => {
    if (index === 0) return;
    const from = times[index - 1] as number;
    plan.push(time);
    if (lockedOver(from, time)) plan.push((from + time) / 2);
  });
  // (As many as are looked at, solved or not: what is read is bounded too.)
  if (plan.length > MAX_IK_SOLVES) throw tooMany(plan.length);
  let poleless: boolean | undefined;
  const costs = plan.map((time, index): number => {
    const asked = read(time);
    if (
      index === 0 ||
      !sameNumbers(asked.numbers, read(plan[index - 1] as number).numbers)
    ) {
      poleless = undefined;
      return 1;
    }
    // Where the pole says nothing, an answer is also of the side before it,
    // which is known only as it is solved: counted as solved every time.
    poleless ??=
      asked.place !== undefined &&
      asked.root !== undefined &&
      aimOf(limb, reach(asked.place, asked.root)).asked === undefined;
    return poleless ? 1 : 0;
  });
  most = costs.reduce((sum, cost) => sum + cost, 0);
  if (most > left) throw tooMany(most);

  // ── Every time, and while a lock holds the middle of every step ──
  let slip = 0;
  const strays = (time: number, turns: Solved["turns"]): void => {
    const { place } = read(time);
    if (place)
      slip = Math.max(
        slip,
        placeIn(endAt(time, turns)).distanceTo(place.position),
      );
  };
  /** What the next of the times set out costs. */
  let next = 0;
  const due = (): number => costs[next++] as number;
  const made: Solved[] = [solve(0, undefined, true)];
  let owed = most - due();
  const onward = (to: Solved, halvings: number): void => {
    const from = made[made.length - 1] as Solved;
    // (What a `hold` above it jumps in one such moment, it does too.)
    const moment = halvings === 0 && to.time - from.time < HOLD_MOMENT * 1.001;
    if (lockedOver(from.time, to.time)) {
      const middle = (from.time + to.time) / 2;
      const turns = from.turns.map((turn, index) =>
        turn.clone().slerp(to.turns[index as 0 | 1 | 2], 0.5),
      ) as Solved["turns"];
      const exact = solve(middle, from.side, halvings === 0);
      owed -= halvings === 0 ? due() : 1;
      const drawn = endAt(middle, turns);
      const meant = endAt(middle, exact.turns);
      const off =
        placeIn(drawn).distanceTo(placeIn(meant)) +
        turnIn(drawn).angleTo(turnIn(meant)) * length * FOOT_SHARE;
      if (
        off > length * (cycle ? CYCLE_ACCURACY : IK_ACCURACY) &&
        !moment &&
        halvings < IK_HALVINGS + (cycle ? 1 : 0) &&
        left - solves - Math.max(0, owed) > 2
      ) {
        owed += 2;
        onward(exact, halvings + 1);
        onward(to, halvings + 1);
        return;
      }
      if (!moment) strays(middle, turns);
      strays(to.time, to.turns);
    }
    made.push(to);
  };
  for (const time of times.slice(1)) {
    const to = solve(time, (made[made.length - 1] as Solved).side, true);
    owed -= due();
    onward(to, 0);
  }
  // The end of one cycle is the beginning of the next, and is written once.
  const once = made.slice(1);
  for (let n = 1; n < (cycle?.repeat ?? 1); n++)
    for (const { time, turns, side } of once)
      made.push({
        time: time + n * until,
        turns: turns.map((turn) => turn.clone()) as Solved["turns"],
        side,
      });

  // Of a rotation's two quaternions, the one on the side of the key before.
  const written = (index: 0 | 1 | 2): number[] => {
    let before: THREE.Quaternion | undefined;
    return made.flatMap(({ turns }) => {
      const turn = turns[index].normalize();
      if (before && before.dot(turn) < 0)
        turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
      before = turn;
      return turn.toArray();
    });
  };
  return {
    times: made.map(({ time }) => time),
    upper: written(0),
    lower: written(1),
    end: written(2),
    length,
    slip,
    solves,
    reused,
    ...troubles,
  };
}
