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
import { animationOf, seekPose } from "../shapescript/pose";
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

export interface ModelPlayback {
  /** The length of the model's motion, in seconds: more than 0. */
  readonly duration: number;
  /** The time the model stands at, in seconds, from 0 to `duration`. */
  readonly time: number;
  readonly playing: boolean;
  play(): void;
  pause(): void;
  /** Stands the model as at `time` (seconds, kept within 0 and `duration`),
   *  playing or not: a playback goes on from there. */
  seek(time: number): void;
  /** While held, time does not pass, playing or not: for the length of a
   *  drag of the time control, so the model stays under the pointer. */
  hold(held: boolean): void;
  /** A frame of the viewer, at `now` in milliseconds (what
   *  `requestAnimationFrame` hands its callback): while playing, the time
   *  that passed since the frame before is added, round again past the end.
   *  True when the model moved. */
  frame(now: number): boolean;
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
  const targets = new Set(animation.tracks.map((track) => track.target));
  return [...targets].filter((target) => {
    for (let at = target.parent; at; at = at.parent)
      if (targets.has(at)) return false;
    return true;
  });
}

/** How many poses `motionBounds` reads between the start and the end. */
const REACH_STEPS = 48;

/** The room a model takes over the whole of its motion: its box as it
 *  stands, and wherever its moving parts are at the start and at each of
 *  `REACH_STEPS` even steps after. Null for a model that does not move. The
 *  model is left as it stood. */
export function motionBounds(
  model: THREE.Object3D,
  standing = 0,
): THREE.Box3 | null {
  const roots = movedRoots(model);
  const duration = animationOf(model)?.duration ?? 0;
  if (roots.length === 0) return null;
  model.updateMatrixWorld(true);
  const reach = new THREE.Box3().setFromObject(model);
  const box = new THREE.Box3();
  for (let step = 0; step <= REACH_STEPS; step++) {
    seekPose(model, (duration * step) / REACH_STEPS);
    for (const root of roots) {
      root.updateWorldMatrix(false, true);
      reach.union(box.setFromObject(root));
    }
  }
  seekPose(model, standing);
  model.updateMatrixWorld(true);
  return reach;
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
  let held = false;
  /** When the frame before was, while time is passing. */
  let last: number | undefined;
  let listeners: (() => void)[] = [];
  let disposed = false;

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
    play() {
      if (playing || disposed) return;
      playing = true;
      last = undefined;
      tell();
    },
    pause() {
      if (!playing) return;
      playing = false;
      last = undefined;
      tell();
    },
    seek(next) {
      if (disposed) return;
      if (stand(next)) tell();
    },
    hold(next) {
      held = next;
      last = undefined;
    },
    frame(now) {
      if (!playing || held || disposed) return false;
      const passed = last === undefined ? 0 : (now - last) / 1000;
      last = now;
      // (A clock that stood still, or went back: no time passed.)
      if (!(passed > 0) || !Number.isFinite(passed)) return false;
      // Round again: the end of a motion is where it began, or a cut to it.
      if (!stand((time + passed) % duration)) return false;
      tell();
      return true;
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
      listeners = [];
    },
  };
}

/** A time as a viewer writes it beside its control: seconds, to a tenth. */
export function playbackLabel(time: number, duration: number): string {
  return `${time.toFixed(1)} / ${duration.toFixed(1)} s`;
}
