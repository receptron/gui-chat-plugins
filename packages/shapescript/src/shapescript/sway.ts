// A `sway "hair 1" { … }` of a `skeleton`: the named bone and the line of
// bones below it (a ponytail, a strand of a skirt, an ear, a tail) swung by
// how the skeleton moves and pulled down by gravity, each joint held to where
// the bone above would carry it by a spring.
//
// Worked out once, as the model is built, and written as the turns of the
// bones (`PoseTrack.turn`), as an `ik`'s are: a seek, a player and a file read
// those keys and work nothing out. So a pose is the same at any frame rate and
// in any order of seeks.
//
//   - Each joint below the first is a point with a mass, a velocity and a
//     place, moved in fixed steps (`SWAY_STEP_RATE` a second, the same at
//     every time): gravity, a spring toward where the bone above carries it
//     (`stiffness`), and a damping of how fast it goes past that place
//     (`damping`), all over its `mass`. Then it is put back at its bone's
//     length from the joint above, no further than `limit` from its rest, and
//     out of the balls and capsules (`collide`) that stand for the body.
//   - The motion it is swung by repeats, as a model's motion does when it
//     plays: so the swinging is warmed up, cycle after cycle, until the
//     points come back where they were at the start of a cycle (`SWAY_SETTLE`),
//     and the last cycle is kept. What little is left between its end and its
//     start is taken out evenly over the cycle, in the space of the bone the
//     line hangs from, so the loop has no jump.
//   - Only sums, products, quotients and square roots, in one order: every
//     engine makes the same keys.

import * as THREE from "three";
import type { IkBone } from "./ik";
import { poseMatrixAt } from "./pose";

/** The steps a second the points are moved in: at least this many, and as
 *  many in each key's time. */
export const SWAY_STEP_RATE = 240;

/** The keys a second the turns are written at, fewer for a motion longer
 *  than a track holds at this rate (`MAX_SWAY_KEYS`). A dance's rate: a skirt
 *  of a dozen strands skinned is some eighty tracks, and at 60 a second its
 *  16 s would be more samples than an animated file holds. */
export const SWAY_KEY_RATE = 30;

/** The most keys one bone's turns have: a track's (`MAX_POSE_KEYS`). */
export const MAX_SWAY_KEYS = 1024;

/** The most work the sways of one model take, over all of them: a point
 *  moved a step is one, and one more for each ball or capsule it is kept out
 *  of. Counted before it is done; past it the warm-up is cut short, and a
 *  motion whose one cycle is more is refused. */
export const MAX_SWAY_WORK = 24_000_000;

/** The most `collide` lines one `sway` has. */
export const MAX_SWAY_COLLIDERS = 32;

/** The most seconds a motion is warmed up over before its kept cycle. */
export const MAX_SWAY_WARMUP = 60;

/** A swinging that comes back within this share of the line's length, at the
 *  start of a cycle, is settled. */
export const SWAY_SETTLE = 1e-3;

/** How long a skeleton that does not move is let hang before its one pose is
 *  kept, in seconds. */
const STILL_SECONDS = 6;

/** The bounds of the lines, for the converter to hold. */
export const SWAY_RANGES = {
  stiffness: [0, 10_000],
  damping: [0, 1000],
  mass: [0.01, 100],
  radius: [0, 1000],
  limit: [0.01, 0.95],
} as const;

/** What a line says when it is not written. */
export const SWAY_DEFAULTS = {
  stiffness: 40,
  damping: 4,
  mass: 1,
  gravity: 9.8,
  radius: 0,
  limit: 0.75,
} as const;

/** A ball about a point of a bone, or a capsule from it to another point. */
export interface SwayCollider {
  bone: number;
  radius: number;
  /** In the bone's axes, about its joint. */
  from: THREE.Vector3;
  /** The other end of a capsule, in the axes of `bone` here. */
  to?: { bone: number; at: THREE.Vector3 };
}

/** One `sway`: a line of bones, the first turned at its joint, the last its
 *  tip, which is not turned. */
export interface SwayChain {
  bones: number[];
  stiffness: number;
  damping: number;
  mass: number;
  /** In the skeleton's space, units a second a second. */
  gravity: THREE.Vector3;
  /** How thick the line is, kept out of what it collides with. */
  radius: number;
  /** The most a bone turns from its rest, in radians. */
  limit: number;
  colliders: SwayCollider[];
}

/** What one `sway` came to. */
export interface SwayResult {
  /** The turns of each bone but the tip, at the same times: `x y z w` a key,
   *  from how the bone rests. */
  times: number[];
  turns: number[][];
  /** How many cycles it was warmed up over, and whether it settled. */
  warmup: number;
  settled: boolean;
  /** How far its points were, at the end of the kept cycle, from where they
   *  were at its start, before that was taken out. */
  seam: number;
  /** The most a bone turned from its rest, in radians. */
  swing: number;
  /** The deepest a joint is inside a ball or a capsule at a key, and the
   *  time of that key. */
  inside: number;
  insideAt: number;
}

/** What the sways of one skeleton came to, and the work they took. */
export interface SwaySolution {
  results: SwayResult[];
  work: number;
}

type V = THREE.Vector3;
const v3 = (): V => new THREE.Vector3();

/** The nearest point to `p` of the segment from `a` to `b`, into `out`. */
function nearestOn(a: V, b: V, p: V, out: V): V {
  const ab = TMP_AB.subVectors(b, a);
  const length = ab.lengthSq();
  const share =
    length > 0
      ? Math.min(1, Math.max(0, TMP_AP.subVectors(p, a).dot(ab) / length))
      : 0;
  return out.copy(a).addScaledVector(ab, share);
}
const TMP_AB = v3();
const TMP_AP = v3();

/** Some direction square to `unit`: always the same one for it. */
function anyAcross(unit: V, out: V): V {
  const [x, y, z] = [Math.abs(unit.x), Math.abs(unit.y), Math.abs(unit.z)];
  out.set(
    x <= y && x <= z ? 1 : 0,
    !(x <= y && x <= z) && y <= z ? 1 : 0,
    !(x <= y && x <= z) && !(y <= z) ? 1 : 0,
  );
  out.addScaledVector(unit, -out.dot(unit));
  return out.normalize();
}

/** One line of bones as it is moved. */
interface Line {
  chain: SwayChain;
  /** The bone it hangs from: `undefined` for the skeleton. */
  hangs?: number;
  /** From that bone to each bone of the line at rest: a move and a turn. */
  stands: { position: V; turn: THREE.Quaternion }[];
  /** From each bone's joint to the next one's, in its own axes, at length 1,
   *  and how long. */
  ahead: V[];
  lengths: number[];
  /** All its lengths together. */
  length: number;
  /** Its points (a joint each, past the first), where they were a step ago
   *  and how fast they go, and where the springs pull them. */
  places: V[];
  speeds: V[];
  pulls: V[];
  /** Its colliders, by where each is in the skeleton's list. */
  colliders: number[];
  /** Its stiffness over its mass, and what a step keeps of the speed past
   *  where the spring pulls (its damping over its mass until the step is
   *  known). */
  spring: number;
  calm: number;
}

/** Solve one skeleton's sways together over a motion of `period` seconds
 *  that repeats (0: one that does not move). `bones` has the motion of
 *  everything they read, which their own bones are not among. Throws what
 *  `tooMany` makes when even one cycle is more work than `left`. */
export function solveSways(
  bones: readonly IkBone[],
  chains: readonly SwayChain[],
  period: number,
  left: number,
  tooMany: (needed: number) => Error,
  checkBudget: () => void,
): SwaySolution {
  const bone = (index: number): IkBone => bones[index] as IkBone;
  const standOf = (index: number): THREE.Matrix4 =>
    bone(index).lead.clone().multiply(bone(index).rest);

  // ── What is read: the bones the lines hang from and the colliders are on,
  //    and those above them ──
  const colliders: SwayCollider[] = [];
  const colliderKey = new Map<string, number>();
  const lines: Line[] = chains.map((chain) => {
    const first = chain.bones[0] as number;
    const hangs = bone(first).parent;
    const stands: Line["stands"] = [];
    const ahead: V[] = [];
    const lengths: number[] = [];
    chain.bones.forEach((index, at) => {
      const matrix = standOf(index);
      stands.push({
        position: v3().setFromMatrixPosition(matrix),
        turn: new THREE.Quaternion().setFromRotationMatrix(matrix),
      });
      const next = chain.bones[at + 1];
      if (next === undefined) return;
      const offset = v3().setFromMatrixPosition(standOf(next));
      lengths.push(offset.length());
      ahead.push(offset.normalize());
    });
    const own = chain.colliders.map((collider) => {
      const key = JSON.stringify([
        collider.bone,
        collider.radius,
        collider.from.toArray(),
        collider.to ? [collider.to.bone, collider.to.at.toArray()] : null,
      ]);
      const known = colliderKey.get(key);
      if (known !== undefined) return known;
      colliderKey.set(key, colliders.length);
      colliders.push(collider);
      return colliders.length - 1;
    });
    const points = chain.bones.length - 1;
    return {
      chain,
      ...(hangs === undefined ? {} : { hangs }),
      stands,
      ahead,
      lengths,
      length: lengths.reduce((sum, each) => sum + each, 0),
      places: Array.from({ length: points }, v3),
      speeds: Array.from({ length: points }, v3),
      pulls: Array.from({ length: points }, v3),
      colliders: own,
      spring: chain.stiffness / chain.mass,
      calm: chain.damping / chain.mass,
    };
  });
  const read = new Set<number>();
  const readAbove = (index: number | undefined): void => {
    for (let each = index; each !== undefined; each = bone(each).parent)
      read.add(each);
  };
  for (const line of lines) readAbove(line.hangs);
  for (const { bone: on, to } of colliders) {
    readAbove(on);
    readAbove(to?.bone);
  }
  const order = [...read].sort((a, b) => a - b);

  // ── Steps and keys ──
  const moving = period > 0;
  const keys = moving
    ? Math.min(
        MAX_SWAY_KEYS - 1,
        Math.max(1, Math.ceil(period * SWAY_KEY_RATE)),
      )
    : 1;
  const perKey = moving
    ? Math.max(1, Math.ceil((period / keys) * SWAY_STEP_RATE))
    : Math.ceil(STILL_SECONDS * SWAY_STEP_RATE);
  const steps = keys * perKey;
  const dt = moving ? period / steps : 1 / SWAY_STEP_RATE;
  // (Damped as an implicit step is: never past standing still.)
  for (const line of lines) line.calm = 1 / (1 + line.calm * dt);
  const workPerStep = lines.reduce(
    (sum, { places, colliders: own }) => sum + places.length * (1 + own.length),
    0,
  );
  const cycleWork = workPerStep * steps;
  if (cycleWork > left) throw tooMany(cycleWork);
  const cyclesAllowed = Math.floor(left / Math.max(1, cycleWork));
  const warmLimit = moving
    ? Math.min(
        cyclesAllowed - 1,
        Math.max(1, Math.ceil(MAX_SWAY_WARMUP / period)),
        256,
      )
    : 0;

  // ── What the motion is at each step of a cycle, worked out once ──
  //    For each bone read, its place and turn; for each collider, its two
  //    ends. Steps 0 to `steps`.
  const span = order.length * 7 + colliders.length * 6;
  const table = new Float64Array((steps + 1) * span);
  {
    const worlds = new Map<number, THREE.Matrix4>();
    const position = v3();
    const turn = new THREE.Quaternion();
    const scale = v3();
    const end = v3();
    for (let s = 0; s <= steps; s++) {
      if (s % 256 === 0) checkBudget();
      const time = moving ? (s * period) / steps : 0;
      worlds.clear();
      let at = s * span;
      for (const index of order) {
        const { parent, lead, rest, track } = bone(index);
        const local = track ? poseMatrixAt(track, time) : rest.clone();
        local.premultiply(lead);
        if (parent !== undefined)
          local.premultiply(worlds.get(parent) as THREE.Matrix4);
        worlds.set(index, local);
        local.decompose(position, turn, scale);
        table[at++] = position.x;
        table[at++] = position.y;
        table[at++] = position.z;
        table[at++] = turn.x;
        table[at++] = turn.y;
        table[at++] = turn.z;
        table[at++] = turn.w;
      }
      for (const { bone: on, from, to } of colliders) {
        end.copy(from).applyMatrix4(worlds.get(on) as THREE.Matrix4);
        table[at++] = end.x;
        table[at++] = end.y;
        table[at++] = end.z;
        if (to)
          end.copy(to.at).applyMatrix4(worlds.get(to.bone) as THREE.Matrix4);
        table[at++] = end.x;
        table[at++] = end.y;
        table[at++] = end.z;
      }
    }
  }
  const slotOf = new Map(order.map((index, at) => [index, at * 7]));
  const colliderAt = order.length * 7;

  /** Where the bone a line hangs from is at step `s`: into `place`, `turn`. */
  const hanging = (
    line: Line,
    s: number,
    place: V,
    turn: THREE.Quaternion,
  ): void => {
    if (line.hangs === undefined) {
      place.set(0, 0, 0);
      turn.identity();
      return;
    }
    const at = s * span + (slotOf.get(line.hangs) as number);
    place.set(
      table[at] as number,
      table[at + 1] as number,
      table[at + 2] as number,
    );
    turn.set(
      table[at + 3] as number,
      table[at + 4] as number,
      table[at + 5] as number,
      table[at + 6] as number,
    );
  };
  const ends = (collider: number, s: number, a: V, b: V): void => {
    const at = s * span + colliderAt + collider * 6;
    a.set(
      table[at] as number,
      table[at + 1] as number,
      table[at + 2] as number,
    );
    b.set(
      table[at + 3] as number,
      table[at + 4] as number,
      table[at + 5] as number,
    );
  };

  // ── One step of one line ──
  const base = v3();
  const baseTurn = new THREE.Quaternion();
  const frame = new THREE.Quaternion();
  const head = v3();
  const rest = v3();
  const pull = v3();
  const was = v3();
  const next = v3();
  const nearest = v3();
  const a = v3();
  const b = v3();
  const across = v3();
  const arc = new THREE.Quaternion();
  const toward = v3();
  const cosines = lines.map(({ chain }) => Math.cos(chain.limit));
  const sines = lines.map(({ chain }) => Math.sin(chain.limit));

  /** Put `point` back at `length` from `head`, no further than the limit from
   *  `rest` (a direction): `point` is changed. */
  const hold = (
    point: V,
    length: number,
    cosine: number,
    sine: number,
  ): void => {
    toward.subVectors(point, head);
    const size = toward.length();
    if (size > length * 1e-9) toward.divideScalar(size);
    else toward.copy(rest);
    const along = toward.dot(rest);
    if (along < cosine) {
      across.copy(toward).addScaledVector(rest, -along);
      if (across.lengthSq() > 1e-18) across.normalize();
      else anyAcross(rest, across);
      toward.copy(rest).multiplyScalar(cosine).addScaledVector(across, sine);
    }
    point.copy(head).addScaledVector(toward, length);
  };

  /** Keep `point` out of a line's colliders at step `s`, as far as `room`
   *  more than each one's radius; a collider the joint above is inside is
   *  passed over, since the point could not be got out of it. Answers how
   *  deep the point was. */
  const clear = (line: Line, s: number, point: V, room: number): number => {
    let depth = 0;
    for (const index of line.colliders) {
      const { radius } = colliders[index] as SwayCollider;
      const reach = radius + room;
      ends(index, s, a, b);
      nearestOn(a, b, head, nearest);
      if (nearest.distanceToSquared(head) < reach * reach) continue;
      nearestOn(a, b, point, nearest);
      const away = toward.subVectors(point, nearest);
      const distance = away.length();
      if (distance >= reach) continue;
      depth = Math.max(depth, reach - distance);
      if (distance > reach * 1e-9) away.divideScalar(distance);
      else away.subVectors(point, head).normalize();
      point.copy(nearest).addScaledVector(away, reach);
    }
    return depth;
  };

  /** Move a line one step, to step `s`. With `still`, only stand it where
   *  its bone hangs it at rest (the first step of all). */
  const move = (line: Line, index: number, s: number, still: boolean): void => {
    const { stands, ahead, lengths, places, speeds, pulls, chain } = line;
    hanging(line, s, base, baseTurn);
    const first = stands[0] as Line["stands"][number];
    head.copy(first.position).applyQuaternion(baseTurn).add(base);
    frame.copy(baseTurn).multiply(first.turn);
    const gravity = chain.gravity;
    for (let j = 0; j < places.length; j++) {
      const length = lengths[j] as number;
      rest.copy(ahead[j] as V).applyQuaternion(frame);
      pull.copy(head).addScaledVector(rest, length);
      const point = places[j] as V;
      const speed = speeds[j] as V;
      const before = pulls[j] as V;
      if (still) {
        point.copy(pull);
        speed.set(0, 0, 0);
      } else {
        was.copy(point);
        // The spring's place moves: what is damped is going past it.
        next.subVectors(pull, before).divideScalar(dt);
        speed.sub(next).multiplyScalar(line.calm).add(next);
        speed
          .addScaledVector(gravity, dt)
          .addScaledVector(next.subVectors(pull, point), line.spring * dt);
        point.addScaledVector(speed, dt);
        hold(point, length, cosines[index] as number, sines[index] as number);
        for (let pass = 0; pass < 2; pass++) {
          if (clear(line, s, point, chain.radius) === 0) break;
          hold(point, length, cosines[index] as number, sines[index] as number);
        }
        speed.subVectors(point, was).divideScalar(dt);
      }
      before.copy(pull);
      // The next bone's axes: this one turned the shorter way from its rest
      // direction to where it points now.
      toward.subVectors(point, head).divideScalar(length);
      arc.setFromUnitVectors(rest, toward);
      const nextStand = stands[j + 1] as Line["stands"][number];
      frame.premultiply(arc).multiply(nextStand.turn);
      head.copy(point);
    }
  };

  /** Each line's points in the axes of the bone it hangs from at step `s`,
   *  one after another. */
  const inverse = new THREE.Quaternion();
  const localPoints = (s: number): number[] => {
    const out: number[] = [];
    for (const line of lines) {
      hanging(line, s, base, baseTurn);
      inverse.copy(baseTurn).invert();
      for (const point of line.places) {
        toward.subVectors(point, base).applyQuaternion(inverse);
        out.push(toward.x, toward.y, toward.z);
      }
    }
    return out;
  };

  // ── Warm up ──
  lines.forEach((line, index) => move(line, index, 0, true));
  let work = 0;
  let warmed = 0;
  /** Whether each line came back where it began, the last cycle warmed. */
  const calm = lines.map(() => !moving);
  const gaps = new Array<number>(lines.length).fill(0);
  const gapsOf = (from: number[], to: number[]): number[] => {
    let at = 0;
    return lines.map(({ places }) => {
      let gap = 0;
      for (let p = 0; p < places.length; p++, at += 3) {
        const x = (to[at] as number) - (from[at] as number);
        const y = (to[at + 1] as number) - (from[at + 1] as number);
        const z = (to[at + 2] as number) - (from[at + 2] as number);
        // (A square root, not `hypot`: what is settled decides the keys.)
        gap = Math.max(gap, Math.sqrt(x * x + y * y + z * z));
      }
      return gap;
    });
  };
  if (moving) {
    let start = localPoints(0);
    while (warmed < warmLimit) {
      for (let s = 1; s <= steps; s++) {
        if (s % 256 === 0) checkBudget();
        lines.forEach((line, index) => move(line, index, s, false));
      }
      work += cycleWork;
      warmed++;
      const end = localPoints(steps);
      const now = gapsOf(start, end);
      start = end;
      now.forEach((gap, index) => {
        calm[index] = gap <= (lines[index] as Line).length * SWAY_SETTLE;
      });
      if (calm.every(Boolean)) break;
    }
  } else {
    // Let it hang, and keep where it comes to.
    for (let s = 1; s <= steps; s++) {
      if (s % 256 === 0) checkBudget();
      lines.forEach((line, index) => move(line, index, 0, false));
    }
    work += cycleWork;
  }

  // ── The kept cycle: the points at each key ──
  const kept: number[][] = [localPoints(0)];
  if (moving) {
    for (let s = 1; s <= steps; s++) {
      if (s % 256 === 0) checkBudget();
      lines.forEach((line, index) => move(line, index, s, false));
      if (s % perKey === 0) kept.push(localPoints(s));
    }
    work += cycleWork;
    const last = kept[kept.length - 1] as number[];
    gapsOf(kept[0] as number[], last).forEach((gap, index) => {
      gaps[index] = gap;
    });
    // Take what is left out evenly, so the last key is the first.
    const first = kept[0] as number[];
    const short = first.map((each, at) => each - (last[at] as number));
    kept.forEach((points, key) => {
      const share = key / keys;
      for (let at = 0; at < points.length; at++)
        points[at] =
          key === keys
            ? (first[at] as number)
            : (points[at] as number) + (short[at] as number) * share;
    });
  }

  // ── Turns from the points ──
  const results: SwayResult[] = lines.map((_, index) => ({
    times: [],
    turns: [],
    warmup: warmed,
    settled: calm[index] as boolean,
    seam: 0,
    swing: 0,
    inside: 0,
    insideAt: 0,
  }));
  lines.forEach(({ places }, index) => {
    const result = results[index] as SwayResult;
    result.turns = places.map(() => []);
    result.seam = gaps[index] as number;
  });
  const turn = new THREE.Quaternion();
  const point = v3();
  kept.forEach((points, key) => {
    const s = key * perKey;
    const time = moving ? (s * period) / steps : 0;
    let at = 0;
    lines.forEach((line, index) => {
      const result = results[index] as SwayResult;
      result.times.push(time);
      const { stands, ahead, lengths, places } = line;
      hanging(line, s, base, baseTurn);
      const first = stands[0] as Line["stands"][number];
      head.copy(first.position).applyQuaternion(baseTurn).add(base);
      frame.copy(baseTurn).multiply(first.turn);
      for (let j = 0; j < places.length; j++, at += 3) {
        point
          .set(
            points[at] as number,
            points[at + 1] as number,
            points[at + 2] as number,
          )
          .applyQuaternion(baseTurn)
          .add(base);
        rest.copy(ahead[j] as V).applyQuaternion(frame);
        hold(point, lengths[j] as number, -2, 0);
        toward.subVectors(point, head).divideScalar(lengths[j] as number);
        // The bone's own turn: in its rest axes, the shorter way.
        inverse.copy(frame).invert();
        turn.setFromUnitVectors(
          ahead[j] as V,
          next.copy(toward).applyQuaternion(inverse).normalize(),
        );
        (result.turns[j] as number[]).push(turn.x, turn.y, turn.z, turn.w);
        result.swing = Math.max(
          result.swing,
          2 * Math.acos(Math.min(1, Math.abs(turn.w))),
        );
        // How deep it is in what it collides with.
        for (const c of line.colliders) {
          const { radius } = colliders[c] as SwayCollider;
          ends(c, s, a, b);
          nearestOn(a, b, head, nearest);
          if (nearest.distanceTo(head) < radius + line.chain.radius) continue;
          nearestOn(a, b, point, nearest);
          const depth = radius + line.chain.radius - nearest.distanceTo(point);
          if (depth > result.inside) {
            result.inside = depth;
            result.insideAt = time;
          }
        }
        arc.setFromUnitVectors(rest, toward);
        frame
          .premultiply(arc)
          .multiply((stands[j + 1] as Line["stands"][number]).turn);
        head.copy(point);
      }
    });
  });
  return { results, work };
}
