// Playing a model that moves: the time its `animate` blocks are read at, as
// both viewers keep it. The plugin's View and the MCP view share it, so play,
// pause and a scrub mean the same in both.
//
// Display only, and only for a model with keys after time 0: any other has no
// playback (`createModelPlayback` answers null) and is drawn as it always
// was. The pose itself is `seekPose`'s (`../shapescript/pose`), the one
// evaluator a still and an export read too: nothing is rebuilt for a frame.
//
// Nothing here touches the DOM or keeps a timer: a viewer hands each of its
// frames to `frame(now)`, and draws.
import * as THREE from "three";
import {
  animationOf,
  seekPose,
  type ModelAnimation,
} from "../shapescript/pose";
import { skinBox, skinsOf } from "../shapescript/skin";
import { swarmObjectsOf } from "../shapescript/swarmScene";
import type { ModelDisplay } from "./instancing";

export interface ModelPlaybackOptions {
  /** True where the user asked for less motion: the model then stands at the
   *  start until it is played (`prefersReducedMotion`). */
  reducedMotion?: boolean;
  /** Where to begin, in seconds, in place of 0: a model built again (an
   *  edit, a wireframe) goes on from where the last was. */
  time?: number;
  /** Whether to begin playing, in place of what `reducedMotion` says. */
  playing?: boolean;
}

/** A clock a playback follows in place of its viewer's frames: the music a
 *  model is played with (../sound), which must not be told the time by
 *  anything slower or faster than itself. */
export interface PlaybackClock {
  /** Time begins to pass from `time` (seconds into the motion), wherever it
   *  was before. A clock that cannot run yet does nothing. */
  start(time: number, loop?: boolean): void;
  stop(): void;
  /** The time it is, from 0 to the motion's end and round again only if looping; undefined
   *  while it does not run. */
  time(): number | undefined;
}

export interface ModelPlayback {
  /** The length of the model's motion, in seconds: more than 0. */
  readonly duration: number;
  /** The time the model stands at, in seconds, from 0 to `duration`. */
  readonly time: number;
  readonly playing: boolean;
  /** Play from the current position. Each new play loops unless explicitly disabled. */
  play(options?: { loop?: boolean }): void;
  pause(): void;
  /** Stands the model as at `time` (seconds, kept within 0 and `duration`),
   *  playing or not: a playback goes on from there. */
  seek(time: number): void;
  /** Stands the model as at `time` for a draw of it there and nothing more:
   *  the playback's `time` is as it was, nobody is told, and the clock is
   *  not asked or started. For the samples of one frame (motion blur), the
   *  last of which is at `time` itself, so the model is left where the
   *  playback has it. */
  sample(time: number): void;
  /** While held, time does not pass, playing or not: for the length of a
   *  drag of the time control, so the model stays under the pointer. */
  hold(held: boolean): void;
  /** A frame of the viewer, at `now` in milliseconds (what
   *  `requestAnimationFrame` hands its callback): while playing, the time
   *  that passed since the frame before is added, round again past the end.
   *  True when the model moved. */
  frame(now: number): boolean;
  /** Takes the time from `clock` from now on, or from the frames again with
   *  null. The clock runs exactly while time passes here: it is started at
   *  the model's time by a play, a seek and a let-go control, and stopped by
   *  a pause, a held control and `dispose`. While it does not run though
   *  asked to, time passes by the frames, and each asks it again. */
  follow(clock: PlaybackClock | null): void;
  /** Told after every change of the time or of playing. Returns the way to
   *  stop being told. */
  listen(listener: () => void): () => void;
  /** Stops, and tells nobody from then on. The model stays as it stands. */
  dispose(): void;
}

/** True where the page's user asked their system for less motion. False where
 *  that cannot be asked (no page). */
export function prefersReducedMotion(
  page: {
    matchMedia?: (query: string) => { matches: boolean };
  } = globalThis,
): boolean {
  try {
    return (
      page.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
    );
  } catch {
    return false;
  }
}

/** The groups a pose moves that no other moved group holds: bringing each of
 *  these up to date brings everything that moves. None for a model that
 *  stands still (no `animate` block, or keys at time 0 alone). */
export function movedRoots(model: THREE.Object3D): THREE.Object3D[] {
  const animation = animationOf(model);
  if (!animation || !(animation.duration > 0)) return [];
  // (A `swarm`'s group is moved by the seek too, each of it inside.)
  const targets = new Set([
    ...animation.tracks.map((track) => track.target),
    ...swarmObjectsOf(model),
  ]);
  return [...targets].filter((target) => {
    for (let at = target.parent; at; at = at.parent)
      if (targets.has(at)) return false;
    return true;
  });
}

/** How many even steps `motionBounds` reads between the start and the end. */
const REACH_STEPS = 48;

/** The most key times `motionBounds` reads besides the even steps: of more,
 *  that many are read, spread evenly over them all by their order. */
export const MAX_REACH_KEYS = 256;

/** Every time a key of `animation` is at, earliest first and each once. */
function keyTimes(animation: ModelAnimation): number[] {
  const times = new Set<number>();
  for (const track of animation.tracks)
    for (const channel of [track.position, track.orientation, track.size])
      for (const time of channel?.times ?? []) times.add(time);
  return [...times].sort((one, other) => one - other);
}

/** The times `motionBounds` reads a model at, earliest first and each once:
 *  the start, `REACH_STEPS` even steps after it, the times of its keys, and
 *  the time halfway between each key read and the next (a turn from one key
 *  to the next is widest between them, not at either). The same for the same
 *  keys, and never more than `REACH_STEPS + 2 * MAX_REACH_KEYS` of them: of
 *  more than `MAX_REACH_KEYS` key times, the first, the last and those evenly
 *  between them by their order are the ones read. */
export function reachTimes(animation: ModelAnimation): number[] {
  const { duration } = animation;
  const times = new Set<number>();
  for (let step = 0; step <= REACH_STEPS; step++)
    times.add((duration * step) / REACH_STEPS);
  const keys = keyTimes(animation);
  const count = Math.min(keys.length, MAX_REACH_KEYS);
  let before: number | undefined;
  for (let index = 0; index < count; index++) {
    const key = keys[
      count === keys.length
        ? index
        : Math.round((index * (keys.length - 1)) / (count - 1))
    ] as number;
    times.add(key);
    if (before !== undefined) times.add(before + (key - before) / 2);
    before = key;
  }
  return [...times].sort((one, other) => one - other);
}

/** About the room a model takes over the whole of its motion: its box as it
 *  stands, and wherever its moving parts are at each of `reachTimes`. Null
 *  for a model that does not move. The model is left as it stood.
 *
 *  A reading of poses, not a bound: the model is read at those times and at
 *  no other, so a part may pass outside this box between two of them (a fast
 *  or a long turn between two keys, a key left out of more than
 *  `MAX_REACH_KEYS`), and what is fitted to the box (the camera, the ground,
 *  the shadow) may cut that part off for that moment. Every key time of a
 *  model with no more than `MAX_REACH_KEYS` of them is read. */
export function motionBounds(
  model: THREE.Object3D,
  standing = 0,
): THREE.Box3 | null {
  return motionReach(model, standing)?.room ?? null;
}

/** What `motionBounds` read: the room of the whole motion, and the model's
 *  box in each pose it was read from. */
export interface MotionReach {
  room: THREE.Box3;
  poses: THREE.Box3[];
}

/** `motionBounds` with the box of each pose read beside it: how large the
 *  model is at one time, where the room says how far it goes. */
export function motionReach(
  model: THREE.Object3D,
  standing = 0,
): MotionReach | null {
  const animation = animationOf(model);
  const read = poseBoxReader(model);
  if (!animation || !read) return null;
  const room = new THREE.Box3().setFromObject(model);
  const poses: THREE.Box3[] = [];
  for (const time of reachTimes(animation)) {
    seekPose(model, time);
    const pose = read(new THREE.Box3());
    room.union(pose);
    poses.push(pose);
  }
  seekPose(model, standing);
  model.updateMatrixWorld(true);
  return { room, poses };
}

/** The way to read the model's box as it stands, again and again, into the
 *  box handed in: what never moves is measured once, here. Null for a model
 *  that does not move. */
export function poseBoxReader(
  model: THREE.Object3D,
): ((into: THREE.Box3) => THREE.Box3) | null {
  const roots = movedRoots(model);
  if (roots.length === 0) return null;
  model.updateMatrixWorld(true);
  const moved = new Set(roots);
  const still = new THREE.Box3();
  const box = new THREE.Box3();
  const skins = skinsOf(model);
  const bent = new Set<THREE.Object3D>(skins);
  /** `object` and all it holds into `into`, but for what `apart` says and for
   *  what bends, which is measured by its bones. */
  const measure = (
    object: THREE.Object3D,
    into: THREE.Box3,
    apart?: ReadonlySet<THREE.Object3D>,
  ): void => {
    if (apart?.has(object)) return;
    const { geometry } = object as Partial<THREE.Mesh>;
    // (Every instance of a run, not the one geometry where the run stands.)
    if ((object as Partial<THREE.InstancedMesh>).isInstancedMesh)
      into.union(new THREE.Box3().setFromObject(object));
    else if (geometry && !bent.has(object)) {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (geometry.boundingBox)
        into.union(
          box.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld),
        );
    }
    for (const child of object.children) measure(child, into, apart);
  };
  measure(model, still, moved);
  return (into) => {
    into.copy(still);
    for (const root of roots) {
      root.updateWorldMatrix(false, true);
      if (skins.length === 0) into.union(box.setFromObject(root));
      else measure(root, into);
    }
    for (const skin of skins) into.union(skinBox(skin, box));
    return into;
  };
}

/** The playback of what `display` draws, or null for a model with nothing to
 *  play. The model stands at the time begun at when this returns. */
export function createModelPlayback(
  display: ModelDisplay,
  options: ModelPlaybackOptions = {},
): ModelPlayback | null {
  const model = display.source;
  const duration = animationOf(model)?.duration ?? 0;
  if (!(duration > 0) || !Number.isFinite(duration)) return null;

  let time = 0;
  let playing = options.playing ?? options.reducedMotion !== true;
  let loop = true;
  let held = false;
  /** When the frame before was, while time is passing. */
  let last: number | undefined;
  let listeners: (() => void)[] = [];
  let disposed = false;
  let clock: PlaybackClock | null = null;

  /** Whether time passes. */
  const passing = (): boolean => playing && !held && !disposed;
  const tell = (): void => {
    for (const listener of [...listeners]) listener();
  };
  /** Stands the model at `next`. True when that is another time. */
  const stand = (next: number): boolean => {
    const at = seekPose(model, next);
    display.sync();
    if (at === time) return false;
    time = at;
    return true;
  };
  stand(options.time ?? 0);

  return {
    duration,
    get time() {
      return time;
    },
    get playing() {
      return playing;
    },
    play({ loop: repeat = true } = {}) {
      if (playing || disposed) return;
      loop = repeat;
      playing = true;
      last = undefined;
      if (passing()) clock?.start(time, loop);
      tell();
    },
    pause() {
      if (!playing) return;
      playing = false;
      last = undefined;
      clock?.stop();
      tell();
    },
    seek(next) {
      if (disposed) return;
      if (!stand(next)) return;
      if (passing()) clock?.start(time, loop);
      tell();
    },
    sample(at) {
      if (disposed) return;
      seekPose(model, at);
      display.sync();
    },
    hold(next) {
      const before = held;
      held = next;
      last = undefined;
      if (held === before) return;
      if (passing()) clock?.start(time, loop);
      else clock?.stop();
    },
    frame(now) {
      if (!passing()) return false;
      const passed = last === undefined ? 0 : (now - last) / 1000;
      last = now;
      const told = clock?.time();
      const next =
        told ?? time + (passed > 0 && Number.isFinite(passed) ? passed : 0);
      // Clamp before posing or notifying. The canvas can be captured in this very frame.
      if (!loop && (next >= duration || next < time)) {
        const moved = stand(duration);
        playing = false;
        last = undefined;
        clock?.stop();
        tell();
        return moved;
      }
      const moved =
        told !== undefined
          ? stand(told)
          : passed > 0 && Number.isFinite(passed) && stand(next % duration);
      if (told === undefined) clock?.start(time, loop);
      if (moved) tell();
      return moved;
    },
    follow(next) {
      if (disposed || next === clock) return;
      clock?.stop();
      clock = next;
      last = undefined;
      if (passing()) clock?.start(time, loop);
    },
    listen(listener) {
      if (!disposed) listeners.push(listener);
      return () => {
        listeners = listeners.filter((one) => one !== listener);
      };
    },
    dispose() {
      disposed = true;
      playing = false;
      last = undefined;
      clock?.stop();
      clock = null;
      listeners = [];
    },
  };
}

/** A time as a viewer writes it beside its control: seconds, to a tenth. */
export function playbackLabel(time: number, duration: number): string {
  return `${time.toFixed(1)} / ${duration.toFixed(1)} s`;
}
