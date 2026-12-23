// Reads a compiled `MovieTimeline`: which shot a frame belongs to, where in its
// source to draw it, how two shots share a frame of a transition, and which
// frames stand for the shots in a storyboard. Pure lookups; nothing is drawn.

import { speedArea } from "./speed";
import type {
  MovieFrameLayer,
  MovieFrameSample,
  MovieShot,
  MovieStoryboardOptions,
  MovieStoryboardPanel,
  MovieTimeline,
  MovieTransition,
} from "./types";

// A time a hair short of a frame (2.9999999996 frames) belongs to that frame.
const FRAME_SLACK = 1e-6;

function checkFrame(timeline: MovieTimeline, frame: number): void {
  if (!Number.isInteger(frame) || frame < 0 || frame >= timeline.frames) {
    throw new RangeError(`Frame ${frame} is outside 0..${timeline.frames - 1}`);
  }
}

function shotOf(timeline: MovieTimeline, index: number): MovieShot {
  const shot = timeline.shots[index];
  if (shot === undefined) throw new RangeError(`No shot ${index}`);
  return shot;
}

/** The frame showing at a time in seconds, held to the first and last. */
export function movieFrameAt(timeline: MovieTimeline, seconds: number): number {
  if (!Number.isFinite(seconds)) {
    throw new RangeError(`${seconds} is not a time`);
  }
  const frame = Math.floor(seconds * timeline.fps + FRAME_SLACK);
  return Math.min(Math.max(frame, 0), timeline.frames - 1);
}

/** When a frame starts on the timeline, in seconds. */
export function movieTimeOf(timeline: MovieTimeline, frame: number): number {
  return frame / timeline.fps;
}

/** The shot of that name. */
export function findMovieShot(
  timeline: MovieTimeline,
  name: string,
): MovieShot | undefined {
  return timeline.shots.find((shot) => shot.name === name);
}

/** The shots on screen at a frame: one, or the leaving and the arriving one
 *  of a transition, in that order. */
export function movieShotsAt(
  timeline: MovieTimeline,
  frame: number,
): MovieShot[] {
  checkFrame(timeline, frame);
  // Shots end in order, so the first that ends after the frame is on screen,
  // and only the one after it can be too.
  let low = 0;
  let high = timeline.shots.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (shotOf(timeline, middle).end > frame) high = middle;
    else low = middle + 1;
  }
  const first = shotOf(timeline, low);
  const next = timeline.shots[low + 1];
  return next !== undefined && next.start <= frame ? [first, next] : [first];
}

// How far through a transition a frame is, before easing. A transition of N
// frames has N steps strictly between 0 and 1: the frames either side of it
// are the whole shots.
function rawProgress(transition: MovieTransition, frame: number): number {
  return (frame - transition.start + 1) / (transition.frames + 1);
}

/** The shot a frame belongs to: in a transition, the leaving shot for its
 *  first half and the arriving one from the middle on. */
export function movieShotAt(timeline: MovieTimeline, frame: number): MovieShot {
  const [first, second] = movieShotsAt(timeline, frame);
  if (first === undefined) throw new RangeError(`No shot at frame ${frame}`);
  const transition = second?.transitionIn ?? null;
  if (second === undefined || transition === null) return first;
  return rawProgress(transition, frame) < 0.5 ? first : second;
}

/** Where in its source a shot is at one of its frames, in seconds.
 *  `localFrame` counts from the shot's first frame; it may be a fraction, and
 *  may reach into the handles (negative, or past the last frame). */
export function movieSourceTime(
  timeline: MovieTimeline,
  shot: MovieShot,
  localFrame: number,
): number {
  const first = -shot.handles.head;
  const last = shot.frames - 1 + shot.handles.tail;
  if (!(localFrame >= first && localFrame <= last)) {
    throw new RangeError(
      `Frame ${localFrame} of "${shot.name}" is outside ${first}..${last}`,
    );
  }
  return shot.sourceIn + speedArea(shot.speed, localFrame) / timeline.fps;
}

function layerOf(
  timeline: MovieTimeline,
  shot: MovieShot,
  frame: number,
  weight: number,
): MovieFrameLayer {
  const localFrame = frame - shot.start;
  return {
    shot: shot.index,
    name: shot.name,
    scene: shot.scene,
    source: shot.source,
    localFrame,
    sourceTime: movieSourceTime(timeline, shot, localFrame),
    weight,
  };
}

/** What to draw for a frame: each shot on screen, where in its source, and
 *  its share of the picture. */
export function sampleMovieFrame(
  timeline: MovieTimeline,
  frame: number,
): MovieFrameSample {
  const [leaving, arriving] = movieShotsAt(timeline, frame);
  if (leaving === undefined) throw new RangeError(`No shot at frame ${frame}`);
  const time = movieTimeOf(timeline, frame);
  const transition = arriving?.transitionIn ?? null;
  if (arriving === undefined || transition === null) {
    return {
      frame,
      time,
      layers: [layerOf(timeline, leaving, frame, 1)],
      transition: null,
    };
  }
  const raw = rawProgress(transition, frame);
  const progress =
    transition.ease === "smooth" ? raw * raw * (3 - 2 * raw) : raw;
  // A fade through black gives each shot half the transition and never mixes
  // them; a dissolve and a wipe split the picture between the two.
  const dips = transition.kind === "fadeBlack";
  const out = dips ? Math.max(0, 1 - 2 * progress) : 1 - progress;
  const into = dips ? Math.max(0, 2 * progress - 1) : progress;
  return {
    frame,
    time,
    layers: [
      layerOf(timeline, leaving, frame, out),
      layerOf(timeline, arriving, frame, into),
    ],
    transition: {
      kind: transition.kind,
      from: transition.from,
      to: transition.to,
      progress,
      black: dips ? 1 - out - into : 0,
      ...(transition.direction === undefined
        ? {}
        : { direction: transition.direction }),
      ...(transition.kind === "luma"
        ? { order: transition.order, softness: transition.softness }
        : {}),
    },
  };
}

/** Frames that stand for the shots, in order: `perShot` of each, spread over
 *  the part of the shot no transition covers (over all of it when transitions
 *  cover it all). A shot shorter than `perShot` gives a panel per frame. */
export function sampleMovieStoryboard(
  timeline: MovieTimeline,
  options: MovieStoryboardOptions = {},
): MovieStoryboardPanel[] {
  const perShot = options.perShot ?? 1;
  if (!Number.isInteger(perShot) || perShot < 1) {
    throw new RangeError("perShot is a whole number, 1 or more");
  }
  const panels: MovieStoryboardPanel[] = [];
  for (const shot of timeline.shots) {
    let from = shot.start + (shot.transitionIn?.frames ?? 0);
    let to = shot.end - (shot.transitionOut?.frames ?? 0);
    if (to <= from) {
      from = shot.start;
      to = shot.end;
    }
    const count = Math.min(perShot, to - from);
    for (let index = 0; index < count; index++) {
      const frame = from + Math.floor(((index + 0.5) * (to - from)) / count);
      const localFrame = frame - shot.start;
      panels.push({
        panel: panels.length,
        shot: shot.index,
        name: shot.name,
        scene: shot.scene,
        source: shot.source,
        frame,
        time: movieTimeOf(timeline, frame),
        localFrame,
        sourceTime: movieSourceTime(timeline, shot, localFrame),
      });
    }
  }
  return panels;
}
