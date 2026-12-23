// Compiles a `MovieSpec` into a `MovieTimeline`: every shot placed on whole
// frames, every overlap checked to fit, every source span checked against the
// scene it plays. Everything wrong is found in one pass and reported together,
// each with the path of the value at fault.

import { speedArea } from "./speed";
import {
  DEFAULT_MOVIE_LUMA_SOFTNESS,
  MAX_MOVIE_FPS,
  MAX_MOVIE_SHOTS,
  MAX_MOVIE_SPEED,
  MOVIE_LUMA_ORDERS,
  MOVIE_TRANSITIONS,
  MOVIE_TRANSITION_EASES,
  MOVIE_WIPE_DIRECTIONS,
} from "./types";
import type {
  MovieCompileOptions,
  MovieIssue,
  MovieLumaOrder,
  MovieOverlapKind,
  MovieScene,
  MovieShot,
  MovieSpec,
  MovieSpeedKey,
  MovieTimeline,
  MovieTransition,
  MovieTransitionEase,
  MovieTransitionKind,
  MovieWipeDirection,
} from "./types";

/** What `compileMovie` throws: every problem it found, not just the first. */
export class MovieTimelineError extends Error {
  readonly issues: readonly MovieIssue[];
  constructor(issues: readonly MovieIssue[]) {
    const lines = issues.map((issue) =>
      issue.path ? `- ${issue.path}: ${issue.message}` : `- ${issue.message}`,
    );
    const count =
      issues.length === 1 ? "1 problem" : `${issues.length} problems`;
    super(`The movie has ${count}:\n${lines.join("\n")}`);
    this.name = "MovieTimelineError";
    this.issues = issues;
  }
}

// Slack for sums of binary fractions (0.1 + 0.2), in seconds.
const EPSILON = 1e-9;

const SCENE_KEYS = ["name", "source", "duration"];
const SHOT_KEYS = [
  "name",
  "scene",
  "in",
  "out",
  "frames",
  "speed",
  "handles",
  "transition",
];

/** Reports a problem; `count` says how many have been reported so far. */
interface Fail {
  (path: string, message: string): void;
  count(): number;
}

interface PlannedTransition {
  kind: MovieOverlapKind;
  frames: number;
  ease: MovieTransitionEase;
  direction?: MovieWipeDirection;
  order?: MovieLumaOrder;
  softness?: number;
}

interface Plan {
  name: string;
  scene: MovieScene;
  frames: number;
  sourceIn: number;
  keys: MovieSpeedKey[];
  head: number;
  tail: number;
  transition: PlannedTransition | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isLength(value: unknown): value is number {
  return isCount(value) && value >= 1;
}

function isName(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isOneOf<T extends string>(
  options: readonly T[],
  value: unknown,
): value is T {
  return options.some((option) => option === value);
}

// Seconds and speeds in a message: short, and never `0.30000000000000004`.
function shown(value: number): string {
  return String(Number(value.toFixed(4)));
}

function frameCount(count: number): string {
  return count === 1 ? "1 frame" : `${count} frames`;
}

// A misspelt key (`frame` for `frames`) would otherwise be ignored in silence.
function checkKeys(
  record: Record<string, unknown>,
  known: readonly string[],
  path: string,
  fail: Fail,
): void {
  for (const key of Object.keys(record)) {
    if (!known.includes(key)) {
      fail(
        path === "" ? key : `${path}.${key}`,
        `Unknown key; expected ${known.join(", ")}.`,
      );
    }
  }
}

function planScenes(
  raw: unknown,
  options: MovieCompileOptions,
  fail: Fail,
): Map<string, MovieScene> {
  const scenes = new Map<string, MovieScene>();
  if (!Array.isArray(raw) || raw.length === 0) {
    fail("scenes", "scenes is a list of at least one scene.");
    return scenes;
  }
  raw.forEach((entry: unknown, index) => {
    const path = `scenes[${index}]`;
    if (!isRecord(entry)) {
      fail(path, "A scene is an object with a name and a source.");
      return;
    }
    checkKeys(entry, SCENE_KEYS, path, fail);
    const { name, source } = entry;
    if (!isName(name)) {
      fail(`${path}.name`, "A scene needs a name.");
      return;
    }
    if (scenes.has(name)) {
      fail(`${path}.name`, `Two scenes are named "${name}".`);
      return;
    }
    if (typeof source !== "string" || !/[^/\\]\.shape$/i.test(source)) {
      fail(`${path}.source`, "source is the path of a .shape file.");
    }
    const measured =
      options.durations !== undefined && Object.hasOwn(options.durations, name)
        ? options.durations[name]
        : undefined;
    const duration = measured ?? entry.duration;
    if (duration !== undefined && !(isAmount(duration) && duration > 0)) {
      fail(
        measured === undefined ? `${path}.duration` : `durations.${name}`,
        "A duration is a number of seconds above 0.",
      );
    }
    scenes.set(name, {
      name,
      source: typeof source === "string" ? source : "",
      duration: isAmount(duration) ? duration : null,
    });
  });
  return scenes;
}

function planSpeedKeys(
  raw: readonly unknown[],
  path: string,
  fail: Fail,
): MovieSpeedKey[] {
  const keys: MovieSpeedKey[] = [];
  if (raw.length === 0) fail(path, "A speed ramp needs at least one key.");
  let previous = -1;
  raw.forEach((entry, index) => {
    const at = `${path}[${index}]`;
    if (!isRecord(entry)) {
      fail(at, "A speed key is an object with a frame and a speed.");
      return;
    }
    checkKeys(entry, ["frame", "speed", "hold"], at, fail);
    const { frame, speed, hold } = entry;
    if (!isCount(frame)) {
      fail(`${at}.frame`, "frame is a whole frame of the shot, 0 or later.");
      return;
    }
    if (frame <= previous) {
      fail(`${at}.frame`, "Speed keys go in order, each at a later frame.");
      return;
    }
    previous = frame;
    if (!isSpeed(speed)) {
      fail(`${at}.speed`, speedRule());
      return;
    }
    if (hold !== undefined && typeof hold !== "boolean") {
      fail(`${at}.hold`, "hold is true or false.");
      return;
    }
    keys.push({ frame, speed, hold: hold === true });
  });
  return keys;
}

function isSpeed(value: unknown): value is number {
  return isAmount(value) && value >= 0 && value <= MAX_MOVIE_SPEED;
}

function speedRule(): string {
  return `A speed is a number from 0 (a freeze) to ${MAX_MOVIE_SPEED}.`;
}

function planHandles(
  raw: unknown,
  path: string,
  fail: Fail,
): { head: number; tail: number } {
  const rule = "A handle is a whole number of frames, 0 or more.";
  if (raw === undefined) return { head: 0, tail: 0 };
  if (isCount(raw)) return { head: raw, tail: raw };
  if (!isRecord(raw)) {
    fail(path, `${rule} Give one for both ends, or head and tail.`);
    return { head: 0, tail: 0 };
  }
  checkKeys(raw, ["head", "tail"], path, fail);
  const read = (key: "head" | "tail"): number => {
    const value = raw[key];
    if (value === undefined) return 0;
    if (isCount(value)) return value;
    fail(`${path}.${key}`, rule);
    return 0;
  };
  return { head: read("head"), tail: read("tail") };
}

function planTransition(
  raw: unknown,
  path: string,
  fail: Fail,
): PlannedTransition | null {
  if (raw === undefined) return null;
  if (!isRecord(raw)) {
    fail(path, "A transition is an object with a kind.");
    return null;
  }
  checkKeys(
    raw,
    ["kind", "frames", "direction", "order", "softness", "ease"],
    path,
    fail,
  );
  const { kind, frames, direction, order, softness, ease } = raw;
  if (!isOneOf<MovieTransitionKind>(MOVIE_TRANSITIONS, kind)) {
    fail(`${path}.kind`, `kind is one of ${MOVIE_TRANSITIONS.join(", ")}.`);
    return null;
  }
  if (ease !== undefined && !isOneOf(MOVIE_TRANSITION_EASES, ease)) {
    fail(
      `${path}.ease`,
      `ease is one of ${MOVIE_TRANSITION_EASES.join(", ")}.`,
    );
    return null;
  }
  if (direction !== undefined) {
    if (kind !== "wipe") {
      fail(`${path}.direction`, "Only a wipe has a direction.");
      return null;
    }
    if (!isOneOf(MOVIE_WIPE_DIRECTIONS, direction)) {
      fail(
        `${path}.direction`,
        `direction is one of ${MOVIE_WIPE_DIRECTIONS.join(", ")}.`,
      );
      return null;
    }
  }
  if (kind !== "luma" && (order !== undefined || softness !== undefined)) {
    const key = order === undefined ? "softness" : "order";
    fail(`${path}.${key}`, `Only a luma dissolve has ${key}.`);
    return null;
  }
  if (order !== undefined && !isOneOf(MOVIE_LUMA_ORDERS, order)) {
    fail(`${path}.order`, `order is one of ${MOVIE_LUMA_ORDERS.join(", ")}.`);
    return null;
  }
  if (
    softness !== undefined &&
    !(typeof softness === "number" && softness >= 0 && softness <= 1)
  ) {
    fail(`${path}.softness`, "softness is a number from 0 to 1.");
    return null;
  }
  if (kind === "cut") {
    if (frames !== undefined && frames !== 0) {
      fail(`${path}.frames`, "A cut shares no frames.");
    }
    return null;
  }
  if (!isLength(frames)) {
    fail(
      `${path}.frames`,
      `A ${kind} needs frames: how many whole frames the two shots share.`,
    );
    return null;
  }
  return {
    kind,
    frames,
    ease: ease ?? "linear",
    ...(kind === "wipe" ? { direction: direction ?? "right" } : {}),
    ...(kind === "luma"
      ? {
          order: order ?? "bright",
          softness: softness ?? DEFAULT_MOVIE_LUMA_SOFTNESS,
        }
      : {}),
  };
}

// How long the shot is and how fast it plays, from whichever of `frames`,
// `out` and `speed` were given. Answers null after reporting why not.
function planTiming(
  shot: Record<string, unknown>,
  path: string,
  fps: number,
  scene: MovieScene,
  sourceIn: number,
  fail: Fail,
): { frames: number; keys: MovieSpeedKey[] } | null {
  const { out, frames, speed } = shot;
  if (frames !== undefined && !isLength(frames)) {
    fail(`${path}.frames`, "frames is a whole number of frames, 1 or more.");
    return null;
  }
  if (out !== undefined && !isAmount(out)) {
    fail(`${path}.out`, "out is a source time in seconds.");
    return null;
  }
  const flat = (rate: number, length: number) => ({
    frames: length,
    keys: [{ frame: 0, speed: rate, hold: false }],
  });

  if (Array.isArray(speed)) {
    if (frames === undefined || out !== undefined) {
      fail(
        `${path}.speed`,
        "A speed ramp needs frames and takes no out: its keys decide how much source plays.",
      );
      return null;
    }
    const before = fail.count();
    const keys = planSpeedKeys(speed, `${path}.speed`, fail);
    if (fail.count() !== before) return null;
    const last = keys[keys.length - 1];
    if (last !== undefined && last.frame > frames) {
      fail(
        `${path}.speed[${keys.length - 1}].frame`,
        `Frame ${last.frame} is past the shot's ${frameCount(frames)}.`,
      );
      return null;
    }
    return { frames, keys };
  }
  if (speed !== undefined && !isSpeed(speed)) {
    fail(`${path}.speed`, `${speedRule()} A ramp is a list of keys.`);
    return null;
  }

  if (frames !== undefined && out !== undefined) {
    if (speed !== undefined) {
      fail(
        path,
        "Give two of frames, out and speed: the third follows from them.",
      );
      return null;
    }
    if (out < sourceIn) {
      fail(`${path}.out`, `out (${shown(out)}s) is before in.`);
      return null;
    }
    const rate = ((out - sourceIn) * fps) / frames;
    if (rate > MAX_MOVIE_SPEED) {
      fail(
        `${path}.frames`,
        `Fitting ${shown(out - sourceIn)}s of source into ${frameCount(frames)} plays at ${shown(rate)}×; the most is ${MAX_MOVIE_SPEED}×.`,
      );
      return null;
    }
    return flat(rate, frames);
  }
  if (frames !== undefined) return flat(speed ?? 1, frames);

  const end = out ?? scene.duration;
  if (end === null) {
    fail(
      path,
      `Give frames or out: scene "${scene.name}" has no duration to play to.`,
    );
    return null;
  }
  const rate = speed ?? 1;
  if (rate === 0) {
    fail(`${path}.speed`, "A freeze (speed 0) needs frames.");
    return null;
  }
  if (end <= sourceIn) {
    fail(
      out === undefined ? `${path}.in` : `${path}.out`,
      out === undefined
        ? `in (${shown(sourceIn)}s) is at or past the end of scene "${scene.name}" (${shown(end)}s).`
        : `out (${shown(end)}s) is not after in (${shown(sourceIn)}s).`,
    );
    return null;
  }
  const length = Math.round(((end - sourceIn) * fps) / rate);
  if (length < 1 || !Number.isSafeInteger(length)) {
    fail(
      path,
      `${shown(end - sourceIn)}s of source at ${shown(rate)}× is not a whole frame at ${fps} fps.`,
    );
    return null;
  }
  return flat(rate, length);
}

function planShot(
  raw: unknown,
  index: number,
  fps: number,
  scenes: ReadonlyMap<string, MovieScene>,
  fail: Fail,
): Plan | null {
  const path = `shots[${index}]`;
  if (!isRecord(raw)) {
    fail(path, "A shot is an object naming its scene.");
    return null;
  }
  const before = fail.count();
  checkKeys(raw, SHOT_KEYS, path, fail);

  const name = raw.name ?? `shot-${index + 1}`;
  if (!isName(name)) fail(`${path}.name`, "A shot's name is some text.");

  const scene =
    typeof raw.scene === "string" ? scenes.get(raw.scene) : undefined;
  if (scene === undefined) {
    fail(
      `${path}.scene`,
      isName(raw.scene)
        ? `No scene is named "${raw.scene}".`
        : "A shot names one of the movie's scenes.",
    );
  }

  const sourceIn = raw.in ?? 0;
  if (!isAmount(sourceIn) || sourceIn < 0) {
    fail(`${path}.in`, "in is a source time in seconds, 0 or later.");
  }
  const handles = planHandles(raw.handles, `${path}.handles`, fail);
  const transition = planTransition(raw.transition, `${path}.transition`, fail);
  if (index === 0 && transition !== null) {
    fail(
      `${path}.transition`,
      `The first shot has no shot before it to ${transition.kind} from.`,
    );
  }
  if (scene === undefined || !isAmount(sourceIn) || sourceIn < 0) return null;

  const timing = planTiming(raw, path, fps, scene, sourceIn, fail);
  if (timing === null || !isName(name)) return null;
  const { frames, keys } = timing;

  // Where the source is read: every frame of the shot and of its handles.
  const timeAt = (frame: number) => sourceIn + speedArea(keys, frame) / fps;
  if (handles.head > 0 && timeAt(-handles.head) < -EPSILON) {
    fail(
      `${path}.handles`,
      `The head handle of ${frameCount(handles.head)} starts ${shown(-timeAt(-handles.head))}s before the source does.`,
    );
  }
  if (scene.duration !== null) {
    const limit = scene.duration + EPSILON;
    const last = timeAt(frames - 1);
    const lastOfTail = timeAt(frames - 1 + handles.tail);
    if (last > limit) {
      fail(
        path,
        `The shot plays to ${shown(last)}s, past the ${shown(scene.duration)}s of scene "${scene.name}".`,
      );
    } else if (lastOfTail > limit) {
      fail(
        `${path}.handles`,
        `The tail handle of ${frameCount(handles.tail)} reaches ${shown(lastOfTail)}s, past the ${shown(scene.duration)}s of scene "${scene.name}".`,
      );
    }
  }
  if (fail.count() !== before) return null;
  return {
    name,
    scene,
    frames,
    sourceIn,
    keys,
    head: handles.head,
    tail: handles.tail,
    transition,
  };
}

// Places the planned shots end to end, each overlap pulling its shot back over
// the one before, and checks that no frame is asked of three shots at once.
function layOut(
  plans: readonly Plan[],
  fps: number,
  fail: Fail,
): Pick<MovieTimeline, "shots" | "transitions" | "frames"> {
  const shots: MovieShot[] = [];
  const transitions: MovieTransition[] = [];
  let end = 0;
  plans.forEach((plan, index) => {
    const previous = shots[index - 1];
    const overlap = plan.transition?.frames ?? 0;
    const path = `shots[${index}].transition.frames`;
    if (plan.transition !== null && previous !== undefined) {
      const free = previous.frames - (previous.transitionIn?.frames ?? 0);
      if (overlap > plan.frames) {
        fail(
          path,
          `A ${plan.transition.kind} of ${frameCount(overlap)} is longer than "${plan.name}" itself (${frameCount(plan.frames)}).`,
        );
      } else if (overlap > free) {
        fail(
          path,
          previous.transitionIn === null
            ? `A ${plan.transition.kind} of ${frameCount(overlap)} is longer than "${previous.name}" before it (${frameCount(previous.frames)}).`
            : `A ${plan.transition.kind} of ${frameCount(overlap)} would run into the ${previous.transitionIn.kind} that brings "${previous.name}" in: ${frameCount(free)} of it are free.`,
        );
      }
    }
    const start = end - overlap;
    end = start + plan.frames;
    let transitionIn: MovieTransition | null = null;
    if (plan.transition !== null && previous !== undefined) {
      const { direction, order, softness } = plan.transition;
      transitionIn = {
        kind: plan.transition.kind,
        from: index - 1,
        to: index,
        start,
        end: start + overlap,
        frames: overlap,
        ease: plan.transition.ease,
        ...(direction === undefined ? {} : { direction }),
        ...(order === undefined ? {} : { order, softness }),
      };
      previous.transitionOut = transitionIn;
      transitions.push(transitionIn);
    }
    shots.push({
      index,
      name: plan.name,
      scene: plan.scene.name,
      source: plan.scene.source,
      start,
      end,
      frames: plan.frames,
      sourceIn: plan.sourceIn,
      sourceOut: plan.sourceIn + speedArea(plan.keys, plan.frames) / fps,
      speed: plan.keys,
      handles: { head: plan.head, tail: plan.tail },
      transitionIn,
      transitionOut: null,
    });
  });
  if (!Number.isSafeInteger(end)) fail("shots", "The movie is too long.");
  return { shots, transitions, frames: end };
}

function build(
  spec: unknown,
  options: MovieCompileOptions,
): { issues: MovieIssue[]; timeline: MovieTimeline | null } {
  const issues: MovieIssue[] = [];
  const fail: Fail = Object.assign(
    (path: string, message: string) => {
      issues.push({ path, message });
    },
    { count: () => issues.length },
  );
  const done = (timeline: MovieTimeline | null = null) => ({
    issues,
    timeline: issues.length === 0 ? timeline : null,
  });

  if (!isRecord(spec)) {
    fail("", "A movie is an object with fps, scenes and shots.");
    return done();
  }
  checkKeys(spec, ["name", "fps", "scenes", "shots"], "", fail);
  const { name, fps } = spec;
  if (name !== undefined && typeof name !== "string") {
    fail("name", "The movie's name is some text.");
  }
  const scenes = planScenes(spec.scenes, options, fail);
  const rawShots: unknown = spec.shots;
  if (!Array.isArray(rawShots) || rawShots.length === 0) {
    fail("shots", "shots is a list of at least one shot.");
  } else if (rawShots.length > MAX_MOVIE_SHOTS) {
    fail("shots", `A movie has at most ${MAX_MOVIE_SHOTS} shots.`);
  }
  if (!isCount(fps) || fps < 1 || fps > MAX_MOVIE_FPS) {
    fail("fps", `fps is a whole number from 1 to ${MAX_MOVIE_FPS}.`);
    return done();
  }
  if (!Array.isArray(rawShots) || rawShots.length > MAX_MOVIE_SHOTS) {
    return done();
  }

  const plans: Plan[] = [];
  const names = new Map<string, number>();
  rawShots.forEach((raw: unknown, index) => {
    const plan = planShot(raw, index, fps, scenes, fail);
    if (plan === null) return;
    const twin = names.get(plan.name);
    if (twin !== undefined) {
      fail(
        `shots[${index}].name`,
        `Shots ${twin} and ${index} are both named "${plan.name}".`,
      );
      return;
    }
    names.set(plan.name, index);
    plans.push(plan);
  });
  // A shot that could not be planned leaves no place for the ones after it.
  if (plans.length !== rawShots.length) return done();

  const laid = layOut(plans, fps, fail);
  return done({
    ...(typeof name === "string" ? { name } : {}),
    fps,
    frames: laid.frames,
    seconds: laid.frames / fps,
    scenes: [...scenes.values()],
    shots: laid.shots,
    transitions: laid.transitions,
  });
}

/** Everything wrong with a movie, or an empty list. Never throws. */
export function validateMovie(
  spec: MovieSpec,
  options: MovieCompileOptions = {},
): MovieIssue[] {
  return build(spec, options).issues;
}

/** The movie on whole frames. Throws a `MovieTimelineError` listing every
 *  problem when there is one. `spec` may be parsed JSON: it is checked as it
 *  is read, not trusted to be the type it claims. */
export function compileMovie(
  spec: MovieSpec,
  options: MovieCompileOptions = {},
): MovieTimeline {
  const { issues, timeline } = build(spec, options);
  if (timeline === null) throw new MovieTimelineError(issues);
  return timeline;
}
