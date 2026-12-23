// A movie as data: named scenes (each a `.shape` source), and shots that play
// spans of them one after another, joined by cuts or overlapping transitions.
// `MovieSpec` is what an author writes (JSON); `MovieTimeline` is what
// `compileMovie` makes of it, in whole frames. Nothing here reads a file or
// draws a picture: the sources are names, and compositing is the caller's.

/** How one shot gives way to the next. `cut` overlaps nothing. */
export const MOVIE_TRANSITIONS = [
  "cut",
  "dissolve",
  "wipe",
  "fadeBlack",
  "luma",
] as const;
export type MovieTransitionKind = (typeof MOVIE_TRANSITIONS)[number];
/** The transitions that overlap two shots. */
export type MovieOverlapKind = Exclude<MovieTransitionKind, "cut">;

/** The way a wipe's edge travels across the picture. */
export const MOVIE_WIPE_DIRECTIONS = ["right", "left", "down", "up"] as const;
export type MovieWipeDirection = (typeof MOVIE_WIPE_DIRECTIONS)[number];

/** Which parts of the leaving picture a `luma` dissolve gives up first. */
export const MOVIE_LUMA_ORDERS = ["bright", "dark"] as const;
export type MovieLumaOrder = (typeof MOVIE_LUMA_ORDERS)[number];
/** How wide a band of brightness is part way through a `luma` dissolve at
 *  once, 0 (a hard edge) to 1 (close to a plain dissolve), unless given. */
export const DEFAULT_MOVIE_LUMA_SOFTNESS = 0.25;

/** How a transition's progress runs: evenly, or eased at both ends. */
export const MOVIE_TRANSITION_EASES = ["linear", "smooth"] as const;
export type MovieTransitionEase = (typeof MOVIE_TRANSITION_EASES)[number];

export const MAX_MOVIE_FPS = 240;
export const MAX_MOVIE_SHOTS = 10_000;
/** The fastest a shot may play its source, as a multiple of real time. */
export const MAX_MOVIE_SPEED = 100;

/** A scene: a name the shots use, and the `.shape` source it is. */
export interface MovieSceneSpec {
  name: string;
  /** A path ending in `.shape`. Never opened here; a host resolves it. */
  source: string;
  /** How long the source plays, in seconds. Shots are checked against it. */
  duration?: number;
}

/** A speed at a frame of a shot (0 is its first). */
export interface MovieSpeedKeySpec {
  frame: number;
  /** Source seconds per second: 1 is real time, 0.5 half speed, 0 a freeze. */
  speed: number;
  /** Keep this speed until the next key instead of ramping to it. */
  hold?: boolean;
}

/** One speed for the whole shot, or keys the speed ramps between. */
export type MovieSpeedSpec = number | readonly MovieSpeedKeySpec[];

/** Spare source before and after a shot, in frames. */
export interface MovieHandlesSpec {
  head?: number;
  tail?: number;
}

/** How a shot arrives from the one before it. */
export interface MovieTransitionSpec {
  kind: MovieTransitionKind;
  /** How many frames the two shots share. Required unless `kind` is `cut`. */
  frames?: number;
  /** `wipe` only; `right` unless given. */
  direction?: MovieWipeDirection;
  /** `luma` only; `bright` unless given. */
  order?: MovieLumaOrder;
  /** `luma` only, 0..1; `DEFAULT_MOVIE_LUMA_SOFTNESS` unless given. */
  softness?: number;
  ease?: MovieTransitionEase;
}

export interface MovieShotSpec {
  /** Unique among the shots; `shot-<n>` (from 1) unless given. */
  name?: string;
  /** The name of one of the movie's scenes. */
  scene: string;
  /** Where in the source the shot starts, in seconds. 0 unless given. */
  in?: number;
  /** Where in the source the shot ends, in seconds. */
  out?: number;
  /** How long the shot is on the timeline, in whole frames. */
  frames?: number;
  speed?: MovieSpeedSpec;
  /** A count for both ends, or one for each. */
  handles?: number | MovieHandlesSpec;
  /** A cut unless given. The first shot has none. */
  transition?: MovieTransitionSpec;
}

export interface MovieSpec {
  name?: string;
  /** Whole frames per second. */
  fps: number;
  scenes: readonly MovieSceneSpec[];
  shots: readonly MovieShotSpec[];
}

export interface MovieCompileOptions {
  /** Source durations a host measured, in seconds by scene name. One here
   *  replaces the scene's own `duration`. */
  durations?: Readonly<Record<string, number>>;
}

/** One thing wrong with a movie, and where (`shots[2].transition.frames`). */
export interface MovieIssue {
  path: string;
  message: string;
}

export interface MovieScene {
  name: string;
  source: string;
  /** Seconds, or `null` when nobody said. */
  duration: number | null;
}

export interface MovieSpeedKey {
  frame: number;
  speed: number;
  hold: boolean;
}

/** An overlap between two shots. `start`/`end` are timeline frames. */
export interface MovieTransition {
  kind: MovieOverlapKind;
  /** The index of the shot that leaves, and of the one that arrives. */
  from: number;
  to: number;
  start: number;
  /** One past the last shared frame. */
  end: number;
  frames: number;
  ease: MovieTransitionEase;
  /** Present on a `wipe` only. */
  direction?: MovieWipeDirection;
  /** Present on a `luma` only, both of them. */
  order?: MovieLumaOrder;
  softness?: number;
}

export interface MovieShot {
  index: number;
  name: string;
  scene: string;
  source: string;
  /** The shot's first timeline frame. */
  start: number;
  /** One past its last. */
  end: number;
  frames: number;
  /** The source time of its first frame, in seconds. */
  sourceIn: number;
  /** The source time `frames` frames in: where a next frame would be. */
  sourceOut: number;
  /** At least one key, in frame order. */
  speed: MovieSpeedKey[];
  handles: { head: number; tail: number };
  transitionIn: MovieTransition | null;
  transitionOut: MovieTransition | null;
}

/** A compiled movie. Plain data: it survives `JSON.stringify`. */
export interface MovieTimeline {
  name?: string;
  fps: number;
  /** The movie's length in frames. */
  frames: number;
  /** `frames / fps`. */
  seconds: number;
  scenes: MovieScene[];
  shots: MovieShot[];
  /** The overlaps, in timeline order. Cuts are not listed. */
  transitions: MovieTransition[];
}

/** One shot's part in a frame. */
export interface MovieFrameLayer {
  /** The shot's index. */
  shot: number;
  name: string;
  scene: string;
  source: string;
  /** The frame counted from the shot's first. */
  localFrame: number;
  /** Where in the source to draw it, in seconds. */
  sourceTime: number;
  /** Its share of the picture, 0..1: opacity in a dissolve or a fade, the
   *  fraction of the frame it covers in a wipe, and in a `luma` dissolve the
   *  arriving layer's is the progress `lumaDissolve` takes. */
  weight: number;
}

export interface MovieFrameTransition {
  kind: MovieOverlapKind;
  from: number;
  to: number;
  /** 0..1, eased, never exactly either end. */
  progress: number;
  /** The share of the picture that is black (`fadeBlack`), else 0. */
  black: number;
  direction?: MovieWipeDirection;
  /** On a `luma` only, both of them. */
  order?: MovieLumaOrder;
  softness?: number;
}

export interface MovieFrameSample {
  frame: number;
  /** The frame's time on the timeline, in seconds. */
  time: number;
  /** One layer, or the leaving shot then the arriving one. */
  layers: MovieFrameLayer[];
  transition: MovieFrameTransition | null;
}

export interface MovieStoryboardOptions {
  /** Panels per shot, spread evenly. 1 unless given. */
  perShot?: number;
}

/** A frame chosen to stand for a shot. */
export interface MovieStoryboardPanel {
  /** The panel's place in the storyboard, from 0. */
  panel: number;
  shot: number;
  name: string;
  scene: string;
  source: string;
  frame: number;
  time: number;
  localFrame: number;
  sourceTime: number;
}
