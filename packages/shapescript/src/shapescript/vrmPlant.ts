// `plant` of a VRM's `motion`: while a foot stands, its leg is turned so that
// the toes (the foot, for a model with none) stay over one spot.
//
// Worked out once over the motion's baked tracks, in the model's space (ground
// at y 0, model facing +Z), and written back as the turns of the thigh, shin
// and foot: a seek solves nothing, and the same script makes the same keys.
//
//   - A foot stands while it and its toes are near the ground and the toes are
//     nearly still. A swing or a jump is neither.
//   - While it stands it is held over the mean of where the clip had it. Before
//     and after, the correction at that edge fades over the clip's own path.
//   - Only x and z change: heights, and the foot's turn in the model's space,
//     stay the clip's.
//   - The knee keeps the plane and the side it bends to; a leg is never asked
//     to reach farther than it can, so a correction is cut short instead.
import * as THREE from "three";
import type { PoseTrack } from "./pose";

// Lengths are shares of the leg's (thigh and shin), times are seconds of the
// clip at speed 1.
/** How far above its standing height a foot or its toes still touch. */
const CONTACT_HEIGHT = 0.022;
/** How far above its rest height a clip's lowest foot may be taken as the
 *  ground: a retarget that floats a little still stands. */
const FLOAT_HEIGHT = 0.05;
/** A standing foot moves over the ground no faster, in legs a second. */
const CONTACT_SPEED = 0.8;
/** A contact that wanders farther than this is a slide the clip means. */
const MAX_WANDER = 0.15;
/** The shortest contact. */
const MIN_CONTACT = 0.1;
/** How long a correction takes to come and to go. */
const BLEND = 0.12;
/** The straightest a leg is made to reach, as a share of its length. */
const MAX_REACH = 0.999;

interface Leg {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  foot: THREE.Object3D;
  toes: THREE.Object3D | undefined;
}

/** A leg as the clip has it at one key, in the model's space. */
interface Frame {
  hip: THREE.Vector3;
  knee: THREE.Vector3;
  ankle: THREE.Vector3;
  /** The toes, or the ankle again. */
  tip: THREE.Vector3;
  upper: THREE.Quaternion;
  lower: THREE.Quaternion;
  foot: THREE.Quaternion;
  upperAbove: THREE.Quaternion;
  lowerAbove: THREE.Quaternion;
  footAbove: THREE.Quaternion;
  /** The way the knee's hinge lies when the leg is too straight to say. */
  hinge: THREE.Vector3;
}

const placeOf = (node: THREE.Object3D): THREE.Vector3 =>
  node.getWorldPosition(new THREE.Vector3());
const turnOf = (node: THREE.Object3D): THREE.Quaternion =>
  node.getWorldQuaternion(new THREE.Quaternion());

function frameOf({ upper, lower, foot, toes }: Leg): Omit<Frame, "hinge"> {
  return {
    hip: placeOf(upper),
    knee: placeOf(lower),
    ankle: placeOf(foot),
    tip: placeOf(toes ?? foot),
    upper: turnOf(upper),
    lower: turnOf(lower),
    foot: turnOf(foot),
    upperAbove: turnOf(upper.parent as THREE.Object3D),
    lowerAbove: turnOf(lower.parent as THREE.Object3D),
    footAbove: turnOf(foot.parent as THREE.Object3D),
  };
}

/** Each leg at each key of `tracks`, which all have the times `count` long. */
function readLegs(
  model: THREE.Object3D,
  tracks: readonly PoseTrack[],
  legs: readonly Leg[],
  hips: THREE.Object3D,
  count: number,
): Frame[][] {
  const kept = tracks.map(({ target }) => ({
    target,
    position: target.position.clone(),
    quaternion: target.quaternion.clone(),
  }));
  const restHips = turnOf(hips).invert();
  const frames = legs.map((): Frame[] => []);
  for (let key = 0; key < count; key++) {
    for (const { target, turn, position } of tracks) {
      if (turn) target.quaternion.fromArray(turn.values as number[], key * 4);
      if (position)
        target.position.fromArray(position.values as number[], key * 3);
    }
    model.updateMatrixWorld(true);
    const hinge = new THREE.Vector3(1, 0, 0).applyQuaternion(
      turnOf(hips).multiply(restHips),
    );
    legs.forEach((leg, i) => frames[i]?.push({ ...frameOf(leg), hinge }));
  }
  for (const { target, position, quaternion } of kept) {
    target.position.copy(position);
    target.quaternion.copy(quaternion);
  }
  model.updateMatrixWorld(true);
  return frames;
}

/** The keys `[first, last]` of each time the leg stands. */
function contacts(
  frames: readonly Frame[],
  times: readonly number[],
  rest: Omit<Frame, "hinge">,
  length: number,
  speed: number,
) {
  const ground = (of: (frame: Omit<Frame, "hinge">) => number): number => {
    const low = frames.reduce(
      (least, frame) => Math.min(least, of(frame)),
      Infinity,
    );
    return Math.min(of(rest) + FLOAT_HEIGHT * length, Math.max(of(rest), low));
  };
  const ankle = ground((frame) => frame.ankle.y) + CONTACT_HEIGHT * length;
  const tip = ground((frame) => frame.tip.y) + CONTACT_HEIGHT * length;
  const stands = frames.map((frame, key) => {
    if (frame.ankle.y > ankle || frame.tip.y > tip) return false;
    // The slower side of the key: a landing's last step is not the stance's.
    const rates = [key - 1, key + 1].flatMap((other) => {
      const near = frames[other];
      const gap = Math.abs((times[other] ?? 0) - (times[key] as number));
      return near && gap > 0
        ? [Math.hypot(near.tip.x - frame.tip.x, near.tip.z - frame.tip.z) / gap]
        : [];
    });
    return Math.min(...rates) <= CONTACT_SPEED * length * speed;
  });
  const runs: [number, number][] = [];
  for (let key = 0; key < stands.length; key++) {
    if (!stands[key]) continue;
    const first = key;
    while (stands[key + 1]) key++;
    if (
      (times[key] as number) - (times[first] as number) >=
      MIN_CONTACT / speed
    )
      runs.push([first, key]);
  }
  return { runs, ankle, tip };
}

const smooth = (share: number): number => share * share * (3 - 2 * share);

/** How far over the ground each key's foot is to be moved. */
function corrections(
  frames: readonly Frame[],
  times: readonly number[],
  runs: readonly [number, number][],
  length: number,
  speed: number,
): THREE.Vector3[] {
  const out = frames.map(() => new THREE.Vector3());
  const held = runs.flatMap(([first, last]) => {
    const tips = frames.slice(first, last + 1).map(({ tip }) => tip);
    const spot = tips
      .reduce((sum, tip) => sum.add(tip), new THREE.Vector3())
      .divideScalar(tips.length);
    const off = (tip: THREE.Vector3): THREE.Vector3 =>
      spot.clone().sub(tip).setY(0);
    if (tips.some((tip) => off(tip).length() > MAX_WANDER * length)) return [];
    tips.forEach((tip, i) => out[first + i]?.copy(off(tip)));
    return [{ first, last }];
  });
  const blend = BLEND / speed;
  const at = (key: number): number => times[key] as number;
  // Before the first, between two, and after the last.
  for (let i = 0; i <= held.length; i++) {
    const before = held[i - 1];
    const after = held[i];
    if (!before && !after) continue;
    const from = before ? before.last + 1 : 0;
    const to = after ? after.first : frames.length;
    const gap = before && after ? at(after.first) - at(before.last) : Infinity;
    for (let key = from; key < to; key++) {
      const offset = out[key] as THREE.Vector3;
      // Two contacts close together hand one correction to the other.
      if (before && after && gap <= 2 * blend) {
        offset.lerpVectors(
          out[before.last] as THREE.Vector3,
          out[after.first] as THREE.Vector3,
          smooth((at(key) - at(before.last)) / gap),
        );
        continue;
      }
      for (const [edge, away] of [
        [before?.last, before ? at(key) - at(before.last) : 0],
        [after?.first, after ? at(after.first) - at(key) : 0],
      ] as const)
        if (edge !== undefined && away < blend)
          offset.addScaledVector(
            out[edge] as THREE.Vector3,
            smooth(1 - away / blend),
          );
    }
  }
  return out;
}

/** The turns of thigh, shin and foot, each on its parent, that take the ankle
 *  by `offset` over the ground. */
function solve(
  frame: Frame,
  offset: THREE.Vector3,
): [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion] {
  const thigh = frame.knee.clone().sub(frame.hip);
  const shin = frame.ankle.clone().sub(frame.knee);
  const reach = frame.ankle.clone().sub(frame.hip);
  const a = thigh.length();
  const b = shin.length();

  // No farther than the leg goes (or than the clip had it already): the part
  // of the correction that keeps the ankle within that, at the same height.
  const most = Math.max(reach.length(), MAX_REACH * (a + b));
  const move = offset.clone();
  if (reach.clone().add(move).length() > most) {
    const square = move.lengthSq();
    const along = reach.dot(move);
    const over = reach.lengthSq() - most * most;
    move.multiplyScalar(
      (-along + Math.sqrt(Math.max(0, along * along - square * over))) / square,
    );
  }
  const goal = reach.clone().add(move);

  // The knee's own hinge, leaning on the hips' as the leg straightens.
  const hinge = thigh
    .clone()
    .cross(shin)
    .divideScalar(a * b)
    .addScaledVector(frame.hinge, 0.02)
    .normalize();
  const along = thigh.dot(hinge) * shin.dot(hinge);
  const cos = thigh.dot(shin) - along;
  const sin = thigh.dot(hinge.clone().cross(shin));
  const wanted = (goal.lengthSq() - a * a - b * b) / 2 - along;
  const radius = Math.hypot(cos, sin);
  const angle =
    radius > 1e-10 * a * b
      ? Math.atan2(sin, cos) +
        Math.acos(THREE.MathUtils.clamp(wanted / radius, -1, 1))
      : 0;
  const bend = new THREE.Quaternion().setFromAxisAngle(hinge, angle);
  const swing = new THREE.Quaternion().setFromUnitVectors(
    shin.applyQuaternion(bend).add(thigh).normalize(),
    goal.normalize(),
  );

  const upper = frame.upperAbove
    .clone()
    .invert()
    .multiply(swing)
    .multiply(frame.upper);
  // (What is between a bone and the one above it turns with that one.)
  const lower = frame.lowerAbove
    .clone()
    .invert()
    .multiply(bend)
    .multiply(frame.lower);
  const foot = swing
    .clone()
    .multiply(bend)
    .multiply(frame.footAbove)
    .invert()
    .multiply(frame.foot);
  return [upper.normalize(), lower.normalize(), foot.normalize()];
}

/** `tracks` (a motion's, all at the same times) with the feet of `model`
 *  planted, `strength` of the way. The model stands as its file has it, not
 *  placed, with its humanoid bones `nodes`. */
export function plantVrmFeet(
  model: THREE.Object3D,
  nodes: ReadonlyMap<string, THREE.Object3D>,
  tracks: readonly PoseTrack[],
  strength: number,
  speed: number,
  line?: number,
): PoseTrack[] {
  const out = [...tracks];
  const times = tracks[0]?.turn?.times;
  const hips = nodes.get("hips");
  if (!(strength > 0) || !times || !hips) return out;
  model.updateMatrixWorld(true);
  const legs = (["left", "right"] as const).flatMap((side): Leg[] => {
    const [upper, lower, foot, toes] = [
      "UpperLeg",
      "LowerLeg",
      "Foot",
      "Toes",
    ].map((part) => nodes.get(`${side}${part}`));
    return upper && lower && foot ? [{ upper, lower, foot, toes }] : [];
  });
  const rests = legs.map(frameOf);
  const read = readLegs(model, out, legs, hips, times.length);

  legs.forEach((leg, i) => {
    const frames = read[i] as Frame[];
    const rest = rests[i] as (typeof rests)[number];
    const length =
      rest.hip.distanceTo(rest.knee) + rest.knee.distanceTo(rest.ankle);
    if (!(
      rest.hip.distanceTo(rest.knee) > 0 && rest.knee.distanceTo(rest.ankle) > 0
    ))
      return;
    const stance = contacts(frames, times, rest, length, speed);
    const offsets = corrections(frames, times, stance.runs, length, speed);
    if (offsets.every((offset) => offset.lengthSq() === 0)) return;
    const bones = [leg.upper, leg.lower, leg.foot];
    const values = bones.map((node) => {
      const turn = out.find(({ target }) => target === node)?.turn;
      return turn
        ? [...turn.values]
        : times.flatMap(() => node.quaternion.toArray());
    });
    offsets.forEach((offset, key) => {
      // (A key with nothing to correct is left to the bit.)
      if (offset.lengthSq() === 0) return;
      // A high step can leave the ground faster than the time fade.
      // Keep the entire stance, then release over 7% of the leg length.
      const frame = frames[key] as Frame;
      const lift = Math.max(
        0,
        frame.ankle.y - stance.ankle,
        frame.tip.y - stance.tip,
      );
      const rise = lift / (0.07 * length);
      if (rise >= 1) return;
      solve(frame, offset.multiplyScalar(strength * smooth(1 - rise))).forEach(
        (turn, bone) => turn.toArray(values[bone], key * 4),
      );
    });
    bones.forEach((node, bone) => {
      const at = out.findIndex(({ target }) => target === node);
      const track: PoseTrack = {
        ...(out[at] ?? {
          target: node,
          ...(line === undefined ? {} : { line }),
          ease: "linear",
          rest: {
            position: node.position.clone(),
            quaternion: node.quaternion.clone(),
            scale: node.scale.clone(),
          },
        }),
        turn: { times, values: values[bone] as number[] },
      };
      if (at < 0) out.push(track);
      else out[at] = track;
    });
  });
  return out;
}
