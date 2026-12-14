// A model's pose at a time: what `animate { key … }` blocks ask of their
// groups. One evaluator serves seeking, playing and a still or an export at a
// time: the converter stands the model at time 0 with it, and `seekPose` moves
// the same groups afterwards. Nothing is rebuilt: a seek writes the position,
// the rotation and the scale of each keyed group, and reads no geometry.
//
// A pose depends on the time alone, never on the seeks before it: the same
// time gives the same numbers, bit for bit, in whatever order it is reached.

import * as THREE from "three";

/** The most `key` lines one `animate` block takes. */
export const MAX_POSE_KEYS = 1024;

/** How a block moves from one key to the next: evenly, easing out of one and
 *  into the next (smoothstep), or holding each until the next. */
export type PoseEase = "linear" | "smooth" | "hold";

/** One of a block's three keyed things, each with keys of its own. */
export type PoseChannelName = "position" | "orientation" | "size";

/** The keys of one channel, earliest first: `values` holds three numbers a
 *  key (`x y z`, `roll yaw pitch` in half-turns, or the three scales). */
export interface PoseChannel {
  times: readonly number[];
  values: readonly number[];
}

/** One `animate` block: the group it built, and what moves it. */
export interface PoseTrack {
  /** The block's group, whose position, rotation and scale a seek writes. */
  target: THREE.Object3D;
  /** 1-based line of the block's keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** Where the block stands in its parent (the nearest `animate` around it,
   *  else the model): the `translate`, `rotate` and `scale` in force where it
   *  was written. Never keyed. Absent for none, and for a frame that is not a
   *  placement with one scale (`frameKeepsShape`): the converter stands that
   *  one on a group of its own around the target, whose matrix it is. */
  frame?: THREE.Matrix4;
  ease: PoseEase;
  /** The block's own `position`, `orientation` and `size`: what a channel
   *  with no keys stays at. */
  rest: {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    scale: THREE.Vector3;
  };
  position?: PoseChannel;
  orientation?: PoseChannel;
  size?: PoseChannel;
}

/** What moves in a model: read with `animationOf`. */
export interface ModelAnimation {
  /** The time of the latest key, in seconds: a pose is asked for from 0 to
   *  here. 0 for a model whose keys are all at 0. */
  readonly duration: number;
  readonly tracks: readonly PoseTrack[];
}

const CHANNELS: readonly PoseChannelName[] = [
  "position",
  "orientation",
  "size",
];

/** `roll yaw pitch` in half-turns as a rotation: the converter's reading of
 *  an `orientation` (toThreeJS `rotationOf`), so a key turns a block as the
 *  same numbers in an `orientation` line would. */
export function orientationQuaternion(
  roll: number,
  yaw: number,
  pitch: number,
  into = new THREE.Quaternion(),
): THREE.Quaternion {
  return into.setFromEuler(
    EULER.set(-pitch * Math.PI, -yaw * Math.PI, -roll * Math.PI, "ZYX"),
  );
}

/** How far a frame's axes may be from square and of one length, as a share of
 *  their length squared, and still be read as a turn and one scale: what the
 *  turns of a script leave of rounding, and no more. */
const FRAME_SLACK = 1e-12;

/** Whether a frame is a move, a turn and ONE scale, not mirrored: the frames
 *  whose product with any position, rotation and scale is a position, a
 *  rotation and a scale again, so a pose in one can be written to a group as
 *  those three. Any other (`scale 2 1 1`, a skew) makes a shear of a turn
 *  inside it, which the three cannot hold: reading the product back as them
 *  drops it, and the block is drawn the wrong shape. */
export function frameKeepsShape(frame: THREE.Matrix4): boolean {
  const [x, y, z] = AXES;
  frame.extractBasis(x, y, z);
  const length = x.lengthSq();
  if (!(length > 0) || !Number.isFinite(length)) return false;
  const slack = length * FRAME_SLACK;
  return (
    Math.abs(y.lengthSq() - length) <= slack &&
    Math.abs(z.lengthSq() - length) <= slack &&
    Math.abs(x.dot(y)) <= slack &&
    Math.abs(y.dot(z)) <= slack &&
    Math.abs(z.dot(x)) <= slack &&
    frame.determinant() > 0
  );
}

/** The time a pose is taken at: within 0 and `duration`, and 0 for a time
 *  that is no number. */
export function clampPoseTime(duration: number, time: number): number {
  if (!(time > 0)) return 0;
  return time < duration ? time : duration;
}

/** The key a time falls at or after: the last whose time is not later, and
 *  the first for a time before every key. `hint` is where to look first (the
 *  key of the seek before), which changes how long this takes and never what
 *  it answers. */
function keyAt(times: readonly number[], time: number, hint: number): number {
  const last = times.length - 1;
  const from = (index: number): number => times[index] as number;
  const holds = (index: number): boolean =>
    (index === 0 || from(index) <= time) &&
    (index === last || time < from(index + 1));
  if (holds(hint)) return hint;
  if (hint < last && holds(hint + 1)) return hint + 1;
  let low = 0;
  let high = last;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (from(middle) <= time) low = middle;
    else high = middle - 1;
  }
  return low;
}

function eased(ease: PoseEase, share: number): number {
  if (ease === "hold") return 0;
  return ease === "smooth" ? share * share * (3 - 2 * share) : share;
}

/** A channel's three numbers at a time, into `out`: a key's own at its time,
 *  between two keys the share of the way from one to the next, and the first
 *  or the last key's outside them. Returns the key found, for the next seek. */
function sample(
  channel: PoseChannel,
  ease: PoseEase,
  time: number,
  hint: number,
  out: [number, number, number],
): number {
  const { times, values } = channel;
  const key = keyAt(times, time, hint);
  const value = (index: number): number => values[index] as number;
  const start = times[key] as number;
  const end = times[key + 1];
  const share =
    end === undefined || time <= start
      ? 0
      : eased(ease, (time - start) / (end - start));
  for (let axis = 0; axis < 3; axis++) {
    const here = value(key * 3 + axis);
    out[axis] =
      share === 0 ? here : here + (value(key * 3 + 3 + axis) - here) * share;
  }
  return key;
}

const EULER = new THREE.Euler();
const POSITION = new THREE.Vector3();
const QUATERNION = new THREE.Quaternion();
const SCALE = new THREE.Vector3();
const MATRIX = new THREE.Matrix4();
const AXES = [
  new THREE.Vector3(),
  new THREE.Vector3(),
  new THREE.Vector3(),
] as const;
const NUMBERS: [number, number, number] = [0, 0, 0];

/** A model's tracks, and where its last seek left them. */
class Pose implements ModelAnimation {
  readonly duration: number;
  /** The time the groups stand at; none before the first seek. */
  private applied: number | undefined;
  /** For each track, the key each of its channels was last found at. */
  private readonly hints: [number, number, number][];

  constructor(readonly tracks: readonly PoseTrack[]) {
    let duration = 0;
    for (const track of tracks)
      for (const name of CHANNELS) {
        const times = track[name]?.times;
        if (times) duration = Math.max(duration, times[times.length - 1] ?? 0);
      }
    this.duration = duration;
    this.hints = tracks.map(() => [0, 0, 0]);
  }

  seek(time: number): number {
    const at = clampPoseTime(this.duration, time);
    if (at === this.applied) return at;
    this.tracks.forEach((track, index) =>
      this.place(track, at, this.hints[index] as [number, number, number]),
    );
    this.applied = at;
    return at;
  }

  private place(
    track: PoseTrack,
    time: number,
    hints: [number, number, number],
  ): void {
    const { target, rest, ease, frame } = track;
    const read = (channel: PoseChannel, slot: 0 | 1 | 2): void => {
      hints[slot] = sample(channel, ease, time, hints[slot], NUMBERS);
    };
    if (track.position) {
      read(track.position, 0);
      POSITION.set(...NUMBERS);
    } else POSITION.copy(rest.position);
    if (track.orientation) {
      read(track.orientation, 1);
      orientationQuaternion(...NUMBERS, QUATERNION);
    } else QUATERNION.copy(rest.quaternion);
    if (track.size) {
      read(track.size, 2);
      SCALE.set(...NUMBERS);
    } else SCALE.copy(rest.scale);
    if (frame) {
      // As the converter places any shape: its own placement, then the frame
      // it was written in, read back as a position, a rotation and a scale.
      // Nothing is lost in the reading: a track's frame keeps shape.
      MATRIX.compose(POSITION, QUATERNION, SCALE).premultiply(frame);
      MATRIX.decompose(target.position, target.quaternion, target.scale);
    } else {
      target.position.copy(POSITION);
      target.quaternion.copy(QUATERNION);
      target.scale.copy(SCALE);
    }
  }
}

/** The pose of each converted root that has one. Not in its `userData`: the
 *  GLB exporter writes that into the file. */
const POSES = new WeakMap<THREE.Object3D, Pose>();

/** The converter's: give `model` its tracks, standing at time 0. */
export function setAnimation(
  model: THREE.Object3D,
  tracks: readonly PoseTrack[],
): void {
  const pose = new Pose(tracks);
  pose.seek(0);
  POSES.set(model, pose);
}

/** Stand one track at time 0 on its own: the converter's, while the model is
 *  still being built, so what reads a block's shapes before the script ends
 *  (a boolean around it, a `scatter` over it) reads them where time 0 has
 *  them. */
export function standAtStart(track: PoseTrack): void {
  new Pose([track]).seek(0);
}

/** What moves in a converted model: absent for a model with no `animate`
 *  block, which is every model made before there was one. */
export function animationOf(model: THREE.Object3D): ModelAnimation | undefined {
  return POSES.get(model);
}

/** Stand `model` as at `time` (seconds, kept within 0 and its duration) and
 *  answer the time used. Only the keyed groups' own placements are written:
 *  a renderer brings the rest up to date as it draws. A model with no
 *  `animate` block is left as it is, at time 0. */
export function seekPose(model: THREE.Object3D, time: number): number {
  return POSES.get(model)?.seek(time) ?? 0;
}

/** `seekPose`, and the model's world matrices brought up to date: for what
 *  reads the model without drawing it (bounds, a report, an export). */
export function poseModel(model: THREE.Object3D, time: number): number {
  const at = seekPose(model, time);
  model.updateMatrixWorld(true);
  return at;
}

/** A tool's optional `time` argument, as its seconds: undefined for none
 *  given (the tool then does what it did before there was one). Throws for
 *  what is not a time: no number, not finite, or before 0. A time past the
 *  model's end is one, and is its last pose (`clampPoseTime`). */
export function poseTimeOf(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw new Error("`time` must be a number of seconds, 0 or more");
  return value;
}

/** Where a model was stood for a still, a report or an export at a time. */
export interface PoseAt {
  /** The time asked for, in seconds. */
  asked: number;
  /** The time the model stands at: `asked` kept within 0 and `duration`. */
  time: number;
  /** The length of the model's motion: 0 for a model that does not move. */
  duration: number;
}

/** Stand `model` as at an optional `time`, for what reads it without playing
 *  it: a report, a still, an export. With no time nothing is touched and
 *  nothing is answered: the model is as it was built, at time 0. This is the
 *  one way the tools and the downloads take a time, by `poseModel`. */
export function poseModelAt(
  model: THREE.Object3D,
  time: number | undefined,
): PoseAt | undefined {
  if (time === undefined) return undefined;
  return {
    asked: time,
    time: poseModel(model, time),
    duration: POSES.get(model)?.duration ?? 0,
  };
}

/** Seconds as a sentence writes them: three decimals at most. */
const seconds = (value: number): string => Number(value.toFixed(3)).toString();

/** A `PoseAt` in a sentence, for the agent that asked for the time. */
export function describePoseAt(at: PoseAt): string {
  if (!(at.duration > 0))
    return "`time` was given, but this model does not move (no `animate` block with a key after time 0): it is as it is without one.";
  const past =
    at.asked > at.duration
      ? ` (\`time\` ${seconds(at.asked)} is past the end, so this is the last pose)`
      : "";
  return `Posed at ${seconds(at.time)} s of ${seconds(at.duration)} s${past}.`;
}
