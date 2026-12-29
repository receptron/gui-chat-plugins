// A model's pose at a time: what `animate { key … }` blocks ask of their
// groups. One evaluator serves seeking, playing and a still or an export at a
// time: the converter stands the model at time 0 with it, and `seekPose` moves
// the same groups afterwards. Nothing is rebuilt: a seek writes the position,
// the rotation and the scale of each keyed group, and reads no geometry.
//
// A pose depends on the time alone, never on the seeks before it: the same
// time gives the same numbers, bit for bit, in whatever order it is reached.

import * as THREE from "three";
import { setGlslTime } from "./glslMaterial";
import { skinsOf } from "./skin";

/** The most `key` lines one `animate` block takes. */
export const MAX_POSE_KEYS = 1024;

// A `motion` line's formula is not evaluated at a seek: the converter reads
// it once, at even steps over the block's `duration`, into the keys of an
// `ease linear` channel. So a block of formulas is a block of keys to all of
// the above, and its limits are these three, each known before a formula is
// read.

/** The steps a second a `motion` is read at where its block names no
 *  `steps`: fewer for a block longer than `MAX_POSE_KEYS` holds at this
 *  rate. */
export const POSE_FORMULA_RATE = 60;

/** The most times the formulas of one model are read, over all its blocks:
 *  a formula is read at each step's start and middle, and at the end. */
export const MAX_POSE_FORMULA_READS = 65_536;

/** How far a `motion` may be, halfway between two steps, from the even move
 *  between them, as a share of how far its formula takes it: past this the
 *  block is still built, and a warning says how far it is. */
export const POSE_FORMULA_ACCURACY = 1 / 200;

/** The steps a `motion` of `duration` seconds is read in without a `steps`
 *  line. */
export function poseFormulaSteps(duration: number): number {
  return Math.min(
    MAX_POSE_KEYS - 1,
    Math.max(1, Math.ceil(duration * POSE_FORMULA_RATE)),
  );
}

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

/** A rotation's keys, where they are not a script's `roll yaw pitch`: a
 *  ball's, as `physics` worked it out, or a bone's that an `ik` turns
 *  (`ik.ts`). `values` holds `x y z w` a key, and between two it turns
 *  evenly, the shorter way. */
export type PoseTurn = PoseChannel;

/** One `animate` block, or one `ball` of a `physics` block: the group it
 *  built, and what moves it. */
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
  /** One held value per key, independent of transform easing. */
  visibility?: PoseChannel;
  /** In place of `orientation`: for a `ball`, at the same times as its
   *  `position`; for a bone an `ik` turns, the only thing keyed. */
  turn?: PoseTurn;
  /** For a joint a `skinned` mesh bends over (`skin.ts`): the target goes
   *  half as far from the frame as the rest of this says, and turns half as
   *  far. The other lines are then a bone's, whose track this is a copy of. */
  half?: true;
}

/** Something that is not a group of the model but moves on its timeline
 *  (`particles.ts`): stood at a time with the tracks, at every seek. */
export interface PoseEffect {
  /** Where its own motion ends, in seconds: the model's length where
   *  nothing else moves. */
  readonly end: number;
  /** Stand it as at `time`, of a motion `duration` long that goes round. */
  seek(time: number, duration: number): void;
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

/** `sample` for a rotation's keys, into `out`. */
function sampleTurn(
  { times, values }: PoseTurn,
  time: number,
  hint: number,
  out: THREE.Quaternion,
): number {
  const key = keyAt(times, time, hint);
  const start = times[key] as number;
  const end = times[key + 1];
  out.fromArray(values as number[], key * 4);
  if (end !== undefined && time > start)
    out.slerp(
      NEXT.fromArray(values as number[], key * 4 + 4),
      (time - start) / (end - start),
    );
  return key;
}

const NEXT = new THREE.Quaternion();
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

/** A track's own placement at a time, before its frame, into `POSITION`,
 *  `QUATERNION` and `SCALE`. */
function readTrack(
  track: PoseTrack,
  time: number,
  hints: [number, number, number],
): void {
  const { rest, ease } = track;
  const read = (channel: PoseChannel, slot: 0 | 1 | 2): void => {
    hints[slot] = sample(channel, ease, time, hints[slot], NUMBERS);
  };
  if (track.position) {
    read(track.position, 0);
    POSITION.set(...NUMBERS);
  } else POSITION.copy(rest.position);
  if (track.turn) {
    hints[1] = sampleTurn(track.turn, time, hints[1], QUATERNION);
  } else if (track.orientation) {
    read(track.orientation, 1);
    orientationQuaternion(...NUMBERS, QUATERNION);
  } else QUATERNION.copy(rest.quaternion);
  if (track.size) {
    read(track.size, 2);
    SCALE.set(...NUMBERS);
  } else SCALE.copy(rest.scale);
  if (track.half) {
    POSITION.multiplyScalar(0.5);
    // Halfway from no turn: the middle of the two, made a turn again. The
    // numbers an `orientation` gives go on past a half-turn, and so does
    // this, up to a whole one. An `ik`'s may be either of the two quaternions
    // of one turn: the nearer.
    const { x, y, z, w } = QUATERNION;
    const side = track.turn && w < 0 ? -1 : 1;
    QUATERNION.set(side * x, side * y, side * z, side * w + 1);
    if (QUATERNION.lengthSq() > 1e-12) QUATERNION.normalize();
    else QUATERNION.identity();
  }
}

/** Where a track has its group in the group's parent at a time, without
 *  moving it: for what works out one motion from others (`ik.ts`). */
export function poseMatrixAt(track: PoseTrack, time: number): THREE.Matrix4 {
  readTrack(track, time, [0, 0, 0]);
  const placed = new THREE.Matrix4().compose(POSITION, QUATERNION, SCALE);
  return track.frame ? placed.premultiply(track.frame) : placed;
}

/** Have a skinned mesh measured afresh when next asked how large it is. */
export function forgetBounds(skin: THREE.SkinnedMesh): void {
  // (Null is three's own word for "not measured"; its types have no null.)
  const bounds = skin as { boundingBox: unknown; boundingSphere: unknown };
  bounds.boundingBox = null;
  bounds.boundingSphere = null;
}

/** A model's tracks, and where its last seek left them. */
class Pose implements ModelAnimation {
  readonly duration: number;
  /** The time the groups stand at; none before the first seek. */
  private applied: number | undefined;
  /** For each track, the key each of its channels was last found at. */
  private readonly hints: [number, number, number][];

  constructor(
    readonly tracks: readonly PoseTrack[],
    /** The meshes that bend with the groups: three.js keeps a box and a ball
     *  of each, which are of the pose they were measured in. */
    private readonly skins: readonly THREE.SkinnedMesh[] = [],
    /** What moves with the tracks and is not a group of the model. */
    readonly effects: readonly PoseEffect[] = [],
    minimumDuration = 0,
  ) {
    let duration = 0;
    for (const track of tracks)
      for (const name of [...CHANNELS, "turn", "visibility"] as const) {
        const times = track[name]?.times;
        if (times) duration = Math.max(duration, times[times.length - 1] ?? 0);
      }
    // (An effect lengthens no motion of the model's: it gives one to a model
    // with none.)
    if (!(duration > 0))
      for (const effect of effects) duration = Math.max(duration, effect.end);
    this.duration = Math.max(duration, minimumDuration);
    this.hints = tracks.map(() => [0, 0, 0]);
  }

  seek(time: number): number {
    const at = clampPoseTime(this.duration, time);
    if (at === this.applied) return at;
    this.tracks.forEach((track, index) =>
      this.place(track, at, this.hints[index] as [number, number, number]),
    );
    for (const skin of this.skins) forgetBounds(skin);
    for (const effect of this.effects) effect.seek(at, this.duration);
    this.applied = at;
    return at;
  }

  /** The whole motion as samples (`samplePoseClip`). Reading it stands the
   *  groups at one time after another; they are stood back where they were,
   *  to the bit, since a pose depends on its time alone. */
  clip(): PoseClip | undefined {
    try {
      return sampleClip(this.tracks, this.duration, (index, time) =>
        this.place(
          this.tracks[index] as PoseTrack,
          time,
          this.hints[index] as [number, number, number],
        ),
      );
    } finally {
      const stood = this.applied ?? 0;
      this.applied = undefined;
      this.seek(stood);
    }
  }

  /** The time it stands at: 0 before its first seek. */
  get standing(): number {
    return this.applied ?? 0;
  }

  /** Seek to where it stands as if it had not. */
  refresh(): void {
    const stood = this.applied ?? 0;
    this.applied = undefined;
    this.seek(stood);
  }

  private place(
    track: PoseTrack,
    time: number,
    hints: [number, number, number],
  ): void {
    const { target, frame } = track;
    if (track.visibility) {
      const { times, values } = track.visibility;
      target.visible = values[keyAt(times, time, 0)] === 1;
    }
    readTrack(track, time, hints);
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
  effects: readonly PoseEffect[] = [],
  minimumDuration = 0,
): void {
  const pose = new Pose(tracks, skinsOf(model), effects, minimumDuration);
  pose.seek(0);
  POSES.set(model, pose);
}

/** Append a local replay channel before the display takes ownership. Keep
 * the converter's tracks, particle effects and any camera-only duration. */
export function appendPoseEffect(model: THREE.Object3D, effect: PoseEffect) {
  const old = POSES.get(model);
  setAnimation(
    model,
    old?.tracks ?? [],
    [...(old?.effects ?? []), effect],
    Math.max(old?.duration ?? 0, effect.end),
  );
}

/** Stand one track at time 0 on its own: the converter's, while the model is
 *  still being built, so what reads a block's shapes before the script ends
 *  (a boolean around it, a `scatter` over it) reads them where time 0 has
 *  them. */
export function standAtStart(track: PoseTrack): void {
  new Pose([track]).seek(0);
}

/** Stand a model again where it stands, for an effect whose target was made
 *  after its animation was (a `gaze` at the camera). */
export function refreshPose(model: THREE.Object3D): void {
  POSES.get(model)?.refresh();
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
  const at = POSES.get(model)?.seek(time) ?? 0;
  // The same seconds for the functions that read `time` (`glsl`): the
  // scene's own, through cuts and nested blocks alike.
  setGlslTime(model, at);
  return at;
}

/** The time `model` stands at (where its last `seekPose` left it): for what
 *  reads it at other times and stands it back. 0 for a model that does not
 *  move. */
export function standingTime(model: THREE.Object3D): number {
  return POSES.get(model)?.standing ?? 0;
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

// ── A model's whole motion, as samples for a file ──────────────────────────
//
// A file that plays (a GLB's animation, a USDZ's time samples) cannot hold a
// pose evaluator: it holds values at times, and a player goes evenly between
// them (a straight line for a position and a scale, the shortest turn for a
// rotation). `samplePoseClip` reads this module's own poses at times chosen
// so that going evenly between them is the motion: every key, the moment
// before a `hold` jumps, and steps between keys wherever the motion is not
// even (a turn, an `ease smooth`). It is the one sampler both formats write
// from, and it is bounded: by ticks, by samples, and it says so when a
// motion does not fit.

/** The ticks a second a clip's times are whole numbers of: the first that
 *  keeps the clip within `MAX_CLIP_TICKS`. 600 divides by 24, 25, 30 and 60. */
export const CLIP_TICK_RATES: readonly number[] = [600, 60];

/** The most ticks a clip is long. Below it every tick is a time of its own
 *  both as a GLB's 32-bit float seconds and as a USDZ's seven-digit time
 *  code at 60 a second; past it two would be written as one. */
export const MAX_CLIP_TICKS = 4_000_000;

/** The most samples one clip holds, over all its tracks. */
export const MAX_CLIP_SAMPLES = 65_536;

/** Samples a second where the motion between two keys is a curve. */
export const CLIP_SAMPLE_RATE = 60;

/** The turn between two samples, in half-turns: what is asked for (15°), and
 *  the most there may be (60°). A player turns the shortest way between two
 *  samples, so a turn sampled a half-turn apart or more plays as another. */
const CLIP_TURN = 1 / 12;
const CLIP_TURN_LIMIT = 1 / 3;

/** The steepest `ease smooth` is, against an even pace. */
const SMOOTH_PEAK = 1.5;

/** How far a channel's numbers may differ and be one value in a file, as a
 *  share of their size: below what 32-bit floats and seven digits keep. */
const CLIP_STILL = 1e-7;

/** One group's samples. A channel is absent when it stays as it is. */
export interface PoseClipTrack {
  /** The group the samples place: a `PoseTrack`'s target. */
  target: THREE.Object3D;
  /** Seconds, each later than the one before, from 0 to the clip's duration:
   *  each a whole number of ticks. */
  times: number[];
  /** `x y z` a time: the group's own position in its parent. */
  position?: number[];
  /** `x y z w` a time, each on the side of the one before (of the two
   *  quaternions one rotation has). */
  quaternion?: number[];
  /** The three scales a time. */
  scale?: number[];
}

/** A model's whole motion as samples: read with `samplePoseClip`. */
export interface PoseClip {
  /** Seconds: the model's duration, as a whole number of ticks. */
  duration: number;
  /** Ticks a second: one of `CLIP_TICK_RATES`. */
  tickRate: number;
  /** One for each group that moves, in the order of the model's tracks. */
  tracks: PoseClipTrack[];
  /** Every track's sample count, added up. */
  samples: number;
}

/** A stretch between two times of a track where none of its channels passes
 *  a key, and how many samples it is to end with. */
interface ClipStretch {
  from: number;
  to: number;
  fromTick: number;
  toTick: number;
  /** A `hold`: the value of `from` until one tick before `to`. */
  held: boolean;
  /** The fewest steps (the turn limit), and the steps asked for. */
  must: number;
  want: number;
}

function clipTickRate(duration: number): number {
  const rate = CLIP_TICK_RATES.find(
    (each) => duration * each <= MAX_CLIP_TICKS,
  );
  if (rate === undefined) {
    const slowest = CLIP_TICK_RATES[CLIP_TICK_RATES.length - 1] as number;
    throw new Error(
      `This motion is too long to write as an animation: ${seconds(duration)} s, and the most is ${seconds(MAX_CLIP_TICKS / slowest)} s. Export a still pose (\`time\`) instead.`,
    );
  }
  return rate;
}

/** The stretches of one track, earliest first. */
function clipStretches(
  track: PoseTrack,
  duration: number,
  tickOf: (time: number) => number,
): ClipStretch[] {
  const knots = new Set([0, duration]);
  for (const name of [...CHANNELS, "turn"] as const)
    for (const time of track[name]?.times ?? []) knots.add(time);
  const times = [...knots].sort((a, b) => a - b);
  // (How far a `turn` goes is not looked at: between two of its keys a player
  // turns as `sampleTurn` does.)
  const held = track.ease === "hold";
  const peak = track.ease === "smooth" ? SMOOTH_PEAK : 1;
  const before: [number, number, number] = [0, 0, 0];
  const after: [number, number, number] = [0, 0, 0];
  const stretches: ClipStretch[] = [];
  for (let index = 1; index < times.length; index++) {
    const from = times[index - 1] as number;
    const to = times[index] as number;
    const fromTick = tickOf(from);
    const toTick = tickOf(to);
    let moves = false;
    let turn = 0;
    let axes = 0;
    for (const name of CHANNELS) {
      const channel = track[name];
      if (!channel) continue;
      // Within a stretch a channel is between two keys of its own and goes
      // one way, so its two ends tell how far.
      sample(channel, "linear", from, 0, before);
      sample(channel, "linear", to, 0, after);
      for (let axis = 0; axis < 3; axis++) {
        const change = Math.abs(
          (after[axis] as number) - (before[axis] as number),
        );
        if (!(change > 0)) continue;
        moves = true;
        if (name !== "orientation") continue;
        turn = Math.max(turn, change);
        axes += 1;
      }
    }
    // A step is a tick at least, and a `hold` is its two ends.
    const most = Math.max(1, toTick - fromTick);
    const steps = (count: number): number =>
      held ? 1 : Math.min(most, Math.max(1, Math.ceil(count)));
    // A turn between two keys a tick apart or less is a jump, and is played
    // as one. Over more ticks it is a turn, and one too fast for its ticks
    // would play as another turn: refused, not written wrong.
    if (!held && most > 1 && (turn * peak) / CLIP_TURN_LIMIT > most)
      throw new Error(
        `This motion turns too fast to write as an animation: the \`animate\` block${track.line === undefined ? "" : ` at line ${track.line}`} turns ${seconds(turn / 2)} times between ${seconds(from)} s and ${seconds(to)} s. Export a still pose (\`time\`) instead.`,
      );
    // Not even between two samples: an eased pace, and a turn about more
    // than one axis (roll, yaw and pitch each go evenly; their product does
    // not turn about one line).
    const curved = moves && (track.ease === "smooth" || axes > 1);
    stretches.push({
      from,
      to,
      fromTick,
      toTick,
      held,
      must: steps((turn * peak) / CLIP_TURN_LIMIT),
      want: steps(
        Math.max(
          (turn * peak) / CLIP_TURN,
          curved ? (to - from) * CLIP_SAMPLE_RATE : 0,
        ),
      ),
    });
  }
  return stretches;
}

/** Whether a channel's samples differ by more than a file keeps. */
function clipMoves(values: readonly number[], size: number): boolean {
  for (let index = size; index < values.length; index++) {
    const first = values[index % size] as number;
    const here = values[index] as number;
    if (Math.abs(here - first) > CLIP_STILL * Math.max(1, Math.abs(first)))
      return true;
  }
  return false;
}

/** `model`'s whole motion as samples a file can play: undefined for a model
 *  that does not move (no `animate` block with a key after time 0, or keys
 *  that all say the same). The model is left standing as it stood.
 *
 *  What a player shows between two samples is this module's pose, to a
 *  file's own precision, at every key and wherever the motion is even (a
 *  position, a size, a turn about one axis, under `ease linear`). Elsewhere
 *  it is as near as `CLIP_SAMPLE_RATE` samples a second and `CLIP_TURN` a
 *  step bring it. A `hold` jumps over one tick, not in no time. A key is
 *  written at the tick nearest it, and two keys of one block within a tick
 *  are written as the later.
 *
 *  Throws for a motion that does not fit: longer than `MAX_CLIP_TICKS`,
 *  turning further than `CLIP_TURN_LIMIT` a tick, or turning so far that
 *  samples `CLIP_TURN_LIMIT` apart are more than `MAX_CLIP_SAMPLES`. Within
 *  that, a motion that asks for more samples than
 *  the most is given fewer between its keys, every stretch by one share. */
export function samplePoseClip(model: THREE.Object3D): PoseClip | undefined {
  const pose = POSES.get(model);
  if (!pose || !(pose.duration > 0)) return undefined;
  return pose.clip();
}

function sampleClip(
  tracks: readonly PoseTrack[],
  duration: number,
  place: (index: number, time: number) => void,
): PoseClip | undefined {
  const tickRate = clipTickRate(duration);
  const endTick = Math.max(1, Math.round(duration * tickRate));
  const tickOf = (time: number): number =>
    time >= duration ? endTick : Math.min(endTick, Math.round(time * tickRate));
  const plans = tracks.map((track) => clipStretches(track, duration, tickOf));
  // Each track opens with a sample at 0, and a `hold` stretch ends with two.
  let must = 0;
  let more = 0;
  for (const stretches of plans) {
    must += 1;
    for (const stretch of stretches) {
      must += stretch.held ? 2 : stretch.must;
      more += stretch.want - stretch.must;
    }
  }
  if (must > MAX_CLIP_SAMPLES)
    throw new Error(
      `This motion is too much to write as an animation: it takes ${must} samples at least, and the most is ${MAX_CLIP_SAMPLES}. Fewer keys or fewer turns fit; or export a still pose (\`time\`) instead.`,
    );
  const share = more > 0 ? Math.min(1, (MAX_CLIP_SAMPLES - must) / more) : 0;

  const clip: PoseClip = {
    duration: endTick / tickRate,
    tickRate,
    tracks: [],
    samples: 0,
  };
  tracks.forEach(({ target }, index) => {
    const ticks: number[] = [];
    const position: number[] = [];
    const quaternion: number[] = [];
    const scale: number[] = [];
    /** The pose at `time`, written at `tick`: over the sample before when
     *  that is the same tick (two keys within one). */
    const read = (tick: number, time: number): void => {
      place(index, time);
      const slot = ticks.length - (ticks[ticks.length - 1] === tick ? 1 : 0);
      ticks[slot] = tick;
      target.position.toArray(position, slot * 3);
      target.scale.toArray(scale, slot * 3);
      // One rotation has two quaternions: the one on the side of the sample
      // before is written, for a player that does not look for the shorter
      // way itself.
      const turn = target.quaternion.toArray();
      let side = 0;
      if (slot > 0)
        turn.forEach((value, axis) => {
          side += (quaternion[(slot - 1) * 4 + axis] as number) * value;
        });
      turn.forEach((value, axis) => {
        quaternion[slot * 4 + axis] = side < 0 ? -value : value;
      });
    };
    read(0, 0);
    for (const stretch of plans[index] as ClipStretch[]) {
      const { from, to, fromTick, toTick } = stretch;
      if (stretch.held) {
        if (toTick - 1 > fromTick) read(toTick - 1, from);
      } else {
        const steps =
          stretch.must + Math.floor((stretch.want - stretch.must) * share);
        // Between two keys a sample is the pose AT its tick; a key's is the
        // pose at the key, written at the tick nearest it.
        for (let step = 1; step < steps; step++) {
          const tick =
            fromTick + Math.round(((toTick - fromTick) * step) / steps);
          read(tick, tick / tickRate);
        }
      }
      read(toTick, to);
    }
    const moving: PoseClipTrack = {
      target,
      times: ticks.map((tick) => tick / tickRate),
    };
    if (clipMoves(position, 3)) moving.position = position;
    if (clipMoves(quaternion, 4)) moving.quaternion = quaternion;
    if (clipMoves(scale, 3)) moving.scale = scale;
    if (!moving.position && !moving.quaternion && !moving.scale) return;
    clip.tracks.push(moving);
    clip.samples += ticks.length;
  });
  return clip.tracks.length > 0 ? clip : undefined;
}

/** A clip in a sentence, for the agent that asked for the animation. */
export function describePoseClip(clip: PoseClip | undefined): string {
  if (!clip)
    return "`animation` was asked for, but this model does not move (no `animate` block with a key after time 0): the file is a still model.";
  const parts = clip.tracks.length;
  return `The file plays the whole motion: one animation of ${seconds(clip.duration)} s, ${parts} moving part${parts === 1 ? "" : "s"}, ${clip.samples} samples.`;
}
