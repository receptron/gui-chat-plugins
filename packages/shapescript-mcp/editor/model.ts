// The movie editor's edits, as functions from one `MovieSpec` to the next.
// Nothing here touches a page: the timeline compiler says whether an edit
// stands (`compileMovie` throws for one that does not), and the page keeps the
// specs it accepted in a `History`.
import {
  compileMovie,
  validateMovie,
  type MovieIssue,
  type MovieShotSpec,
  type MovieSpec,
  type MovieSpeedKeySpec,
  type MovieTimeline,
  type MovieTransitionSpec,
} from "@gui-chat-plugin/shapescript";

/** The most a movie file may be, in bytes. */
export const MOST_MOVIE_BYTES = 2 * 1024 * 1024;

/** A movie read from the text of a `.movie.json` (a byte order mark before
 *  it is passed over). Throws a `SyntaxError` for a file that is empty or not
 *  JSON, and a `MovieTimelineError` for JSON that is not a movie that
 *  compiles: whatever is returned, the compiler has read all of. */
export function parseMovie(text: string): MovieSpec {
  if (typeof text !== "string") throw new SyntaxError("The file is not text.");
  if (text.length > MOST_MOVIE_BYTES) throw new Error("The movie is too large");
  const body = text.replace(/^\uFEFF/, "");
  if (body.trim() === "") throw new SyntaxError("The file is empty.");
  let spec: MovieSpec;
  try {
    spec = JSON.parse(body) as MovieSpec;
  } catch (error) {
    // (A `RangeError` too: brackets nested deeper than the parser goes.)
    const why = error instanceof Error ? error.message : String(error);
    throw new SyntaxError(`The file is not JSON: ${why.slice(0, 200)}`, {
      cause: error,
    });
  }
  compileMovie(spec);
  return spec;
}

/** The text of a `.movie.json`. */
export const serializeMovie = (spec: MovieSpec): string =>
  JSON.stringify(spec, null, 2) + "\n";

// ---- History -------------------------------------------------------------

/** The states a page went through: movies, or (the page's) a movie with its
 *  tracks. */
export interface History<T = MovieSpec> {
  past: readonly T[];
  present: T;
  future: readonly T[];
}

const MOST_UNDO = 200;

export const startHistory = <T = MovieSpec>(spec: T): History<T> => ({
  past: [],
  present: spec,
  future: [],
});

/** An edit made: what was redone is forgotten. */
export const commit = <T>(history: History<T>, spec: T): History<T> => ({
  past: [...history.past, history.present].slice(-MOST_UNDO),
  present: spec,
  future: [],
});

export function undo<T>(history: History<T>): History<T> {
  const present = history.past.at(-1);
  if (present === undefined) return history;
  return {
    past: history.past.slice(0, -1),
    present,
    future: [history.present, ...history.future],
  };
}

export function redo<T>(history: History<T>): History<T> {
  const [present, ...future] = history.future;
  if (present === undefined) return history;
  return { past: [...history.past, history.present], present, future };
}

// ---- Edits ---------------------------------------------------------------

function shotAt(spec: MovieSpec, index: number): MovieShotSpec {
  const shot = spec.shots[index];
  if (shot === undefined) throw new RangeError(`No shot ${index}`);
  return shot;
}

const withShots = (spec: MovieSpec, shots: MovieShotSpec[]): MovieSpec => ({
  ...spec,
  shots,
});

const cut = (shot: MovieShotSpec): MovieShotSpec => {
  const { transition: _transition, ...rest } = shot;
  return rest;
};

const compiles = (spec: MovieSpec): boolean => {
  try {
    compileMovie(spec);
    return true;
  } catch {
    return false;
  }
};

/** Shots in a new order: the first cuts in, and where a transition then does
 *  not fit its new neighbours, the shots at `joins` cut in too. */
function joined(
  spec: MovieSpec,
  shots: readonly MovieShotSpec[],
  joins: readonly number[],
): MovieSpec {
  const first = shots.map((shot, index) => (index === 0 ? cut(shot) : shot));
  const kept = withShots(spec, first);
  if (compiles(kept)) return kept;
  return withShots(
    spec,
    first.map((shot, index) => (joins.includes(index) ? cut(shot) : shot)),
  );
}

/** The shot at `from` played at `to` instead. Transitions stay with their
 *  shots, but the first shot arrives from nothing and so cuts; where a kept
 *  transition no longer fits its new neighbours, the joins the move made
 *  become cuts. */
export function moveShot(spec: MovieSpec, from: number, to: number): MovieSpec {
  const moved = shotAt(spec, from);
  shotAt(spec, to);
  if (from === to) return spec;
  const shots = spec.shots.filter((_, index) => index !== from);
  shots.splice(to, 0, moved);
  // The joins the move made: into the moved shot, out of it, and where the
  // shot after its old place now arrives from another.
  return joined(spec, shots, [to, to + 1, from < to ? from : from + 1]);
}

/** The name the compiler knows each shot by: its own, or `shot-<n>`. */
const shotNames = (spec: MovieSpec): string[] =>
  spec.shots.map((shot, index) => shot.name ?? `shot-${index + 1}`);

/** `base`, or `base 2`, `base 3`…: the first no shot has, nor would have by
 *  its place were there one shot more. */
function freeName(spec: MovieSpec, base: string): string {
  const taken = new Set(shotNames(spec));
  for (let n = 0; n <= spec.shots.length; n++) taken.add(`shot-${n + 1}`);
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base} ${n}`;
    if (!taken.has(name)) return name;
  }
}

/** A new shot of `scene` put before the shot at `at` (after the last, where
 *  `at` is how many there are). It cuts in, plays its scene from the start for
 *  a second (less where the scene, as `timeline` has it, is shorter), and is
 *  named for its scene. The shot after it keeps its transition where that
 *  still fits, and cuts in where it does not. */
export function insertShot(
  spec: MovieSpec,
  timeline: MovieTimeline,
  at: number,
  scene: string,
): MovieSpec {
  if (!Number.isInteger(at) || at < 0 || at > spec.shots.length)
    throw new RangeError(`No place ${at} for a shot`);
  const source = timeline.scenes.find((one) => one.name === scene);
  if (source === undefined)
    throw new Error(`The movie has no scene "${scene}".`);
  // Its last frame is drawn no later than the scene's end.
  const room =
    source.duration === null
      ? Infinity
      : Math.floor(source.duration * timeline.fps + 1e-9) + 1;
  const shot: MovieShotSpec = {
    name: freeName(spec, scene),
    scene,
    in: 0,
    frames: Math.max(1, Math.min(timeline.fps, room)),
  };
  const shots = [...spec.shots];
  shots.splice(at, 0, shot);
  return joined(spec, shots, [at + 1]);
}

/** A shot played once more straight after itself: the same span, speed and
 *  handles, named `<name> copy`. The copy arrives as the shot did where that
 *  fits between the two, and cuts in where it does not (after the first shot,
 *  which has no transition to copy). */
export function duplicateShot(spec: MovieSpec, index: number): MovieSpec {
  const shot = shotAt(spec, index);
  const base = shotNames(spec)[index] ?? "shot";
  const copy: MovieShotSpec = {
    ...structuredClone(shot),
    name: freeName(spec, `${base} copy`),
  };
  const shots = [...spec.shots];
  shots.splice(index + 1, 0, copy);
  const kept = withShots(spec, shots);
  if (compiles(kept)) return kept;
  shots[index + 1] = cut(copy);
  return joined(spec, shots, [index + 2]);
}

/** The most a shot's name may be, in characters. */
export const MOST_NAME_LENGTH = 80;

/** A shot called something else (what is typed, without the spaces around
 *  it). No name at all gives it back the compiler's own, `shot-<n>`. Throws
 *  for a name that is too long; one another shot has is the compiler's to
 *  refuse. */
export function renameShot(
  spec: MovieSpec,
  index: number,
  name: string,
): MovieSpec {
  const shot = shotAt(spec, index);
  const wanted = name.trim();
  if (wanted.length > MOST_NAME_LENGTH)
    throw new Error(`A shot's name is at most ${MOST_NAME_LENGTH} characters.`);
  if (wanted === (shot.name ?? "")) return spec;
  const { name: _name, ...rest } = shot;
  const shots = [...spec.shots];
  shots[index] = wanted === "" ? rest : { name: wanted, ...rest };
  return withShots(spec, shots);
}

/** The movie without a shot. What then plays first cuts in. */
export function removeShot(spec: MovieSpec, index: number): MovieSpec {
  shotAt(spec, index);
  const shots = spec.shots.filter((_, at) => at !== index);
  return withShots(
    spec,
    shots.map((shot, at) => (at === 0 ? cut(shot) : shot)),
  );
}

/** How a shot arrives (`null`: a cut). */
export function setTransition(
  spec: MovieSpec,
  index: number,
  transition: MovieTransitionSpec | null,
): MovieSpec {
  const shot = shotAt(spec, index);
  const shots = [...spec.shots];
  shots[index] =
    transition === null || transition.kind === "cut"
      ? cut(shot)
      : { ...cut(shot), transition };
  return withShots(spec, shots);
}

/** A ramp cut off at `frames`: the keys up to there, and one at the end with
 *  the speed the ramp had reached. */
function clipRamp(
  keys: readonly MovieSpeedKeySpec[],
  frames: number,
): MovieSpeedKeySpec[] {
  const kept = keys.filter((key) => key.frame <= frames);
  const last = kept.at(-1);
  const next = keys[kept.length];
  if (last === undefined) return [{ frame: 0, speed: keys[0]?.speed ?? 1 }];
  if (next === undefined || last.frame === frames) return kept;
  const reach = (frames - last.frame) / (next.frame - last.frame);
  const speed = last.hold
    ? last.speed
    : last.speed + (next.speed - last.speed) * reach;
  return [...kept, { frame: frames, speed }];
}

export interface Retime {
  /** Source time of the first frame, in seconds. */
  in?: number;
  /** Length on the timeline, in whole frames. */
  frames?: number;
  /** One speed for the whole shot, in place of what it had (a ramp too). The
   *  shot plays the same span of its source unless `frames` is given. */
  speed?: number;
}

/** A shot with a new start, length or speed. However the shot said how long
 *  it is (`out`, `frames`, both or neither), it is written back as `in`,
 *  `frames` and `speed`: what the compiler made of it, with the change. */
export function retimeShot(
  spec: MovieSpec,
  timeline: MovieTimeline,
  index: number,
  change: Retime,
): MovieSpec {
  const shot = shotAt(spec, index);
  const made = timeline.shots[index];
  if (made === undefined) throw new RangeError(`No shot ${index}`);
  let frames = change.frames ?? made.frames;
  let speed: number | MovieSpeedKeySpec[];
  if (change.speed !== undefined) {
    speed = change.speed;
    const span = (made.sourceOut - made.sourceIn) * timeline.fps;
    if (change.frames === undefined && speed > 0 && span > 0)
      frames = Math.max(1, Math.round(span / speed));
  } else if (Array.isArray(shot.speed)) {
    speed = clipRamp(shot.speed, frames);
  } else {
    speed = made.speed[0]?.speed ?? 1;
  }
  const shots = [...spec.shots];
  shots[index] = {
    ...(shot.name === undefined ? {} : { name: shot.name }),
    scene: shot.scene,
    in: change.in ?? made.sourceIn,
    frames,
    speed,
    ...(shot.handles === undefined ? {} : { handles: shot.handles }),
    ...(shot.transition === undefined ? {} : { transition: shot.transition }),
  };
  return withShots(spec, shots);
}

/** An end of a shot dragged by `delta` timeline frames (to the right when
 *  positive): its head, which then starts later in the source, or its tail.
 *  The shot keeps a frame at least, and its head stays at or after the
 *  source's start. Throws for the head of a shot whose speed ramps. */
export function trimShot(
  spec: MovieSpec,
  timeline: MovieTimeline,
  index: number,
  edge: "head" | "tail",
  delta: number,
): MovieSpec {
  const shot = shotAt(spec, index);
  const made = timeline.shots[index];
  if (made === undefined) throw new RangeError(`No shot ${index}`);
  if (edge === "tail")
    return retimeShot(spec, timeline, index, {
      frames: Math.max(1, made.frames + Math.round(delta)),
    });
  if (Array.isArray(shot.speed))
    throw new Error(
      "The head of a shot whose speed ramps cannot be trimmed: give it one speed first, or trim its tail.",
    );
  const speed = made.speed[0]?.speed ?? 1;
  const perFrame = speed / timeline.fps;
  // No earlier than the source's start, and no later than the last frame.
  const earliest =
    perFrame > 0 ? -Math.floor(made.sourceIn / perFrame + 1e-9) : -Infinity;
  const by = Math.max(earliest, Math.min(Math.round(delta), made.frames - 1));
  if (!Number.isFinite(by)) return spec;
  return retimeShot(spec, timeline, index, {
    in: Math.max(0, made.sourceIn + by * perFrame),
    frames: made.frames - by,
  });
}

// ---- What can render -----------------------------------------------------

/** Something that keeps the movie from rendering, and the shot it is in. */
export interface RenderIssue extends MovieIssue {
  /** The shot's index and name, or `null` for a problem of no one shot. */
  shot: number | null;
  name: string | null;
}

export interface RenderCheck {
  /** The movie as it will render: compiled with the lengths measured, where
   *  it compiles so, and with its own `duration`s alone where it does not. */
  timeline: MovieTimeline;
  /** Whether `timeline` is the one made with the lengths measured. */
  measured: boolean;
  /** Why it cannot render; none when it can. */
  issues: RenderIssue[];
}

/** A movie that compiles, checked against its shapes as they are: `durations`
 *  is how long each scene's shape was measured to play (seconds, by scene
 *  name; a shape that stands still has none), which is what a renderer goes
 *  by in place of the scene's own `duration`; `broken` is why a scene's shape
 *  does not build, for those that do not. Lengths that are not numbers above
 *  0, and those of scenes the movie does not have, are passed over. Throws
 *  what `compileMovie` does for a movie that does not compile at all. */
export function checkRender(
  spec: MovieSpec,
  durations: Readonly<Record<string, number>> = {},
  broken: Readonly<Record<string, string>> = {},
): RenderCheck {
  const own = compileMovie(spec);
  const known = Object.fromEntries(
    own.scenes.flatMap((scene): [string, number][] => {
      const length = Object.hasOwn(durations, scene.name)
        ? durations[scene.name]
        : undefined;
      return typeof length === "number" && Number.isFinite(length) && length > 0
        ? [[scene.name, length]]
        : [];
    }),
  );
  const found = validateMovie(spec, { durations: known });
  const timeline =
    found.length === 0 ? compileMovie(spec, { durations: known }) : own;
  const issues: RenderIssue[] = found.map((issue) => {
    const at = /^shots\[(\d+)\]/.exec(issue.path);
    const shot = at ? Number(at[1]) : null;
    const name = shot === null ? null : (own.shots[shot]?.name ?? null);
    return { ...issue, shot, name };
  });
  for (const shot of own.shots)
    if (Object.hasOwn(broken, shot.scene))
      issues.push({
        path: `shots[${shot.index}].scene`,
        message: `The shape of scene "${shot.scene}" does not build: ${broken[shot.scene]}`,
        shot: shot.index,
        name: shot.name,
      });
  return { timeline, measured: found.length === 0, issues };
}

/** An issue as it is told: the same wherever its shot is moved to. */
export const issueText = (issue: RenderIssue): string =>
  issue.name === null
    ? `${issue.path ? `${issue.path}: ` : ""}${issue.message}`
    : `shot "${issue.name}": ${issue.message}`;

/** The shots (by name) an edit left unable to render: those with an issue
 *  after it that they did not have before. */
export function newlyUnrenderable(
  before: RenderCheck,
  after: RenderCheck,
): string[] {
  const had = new Set(before.issues.map(issueText));
  const names = after.issues
    .filter((issue) => !had.has(issueText(issue)))
    .map((issue) => issue.name ?? issue.path);
  return [...new Set(names)];
}

// ---- A folder of shapes --------------------------------------------------

const segments = (path: string): string[] =>
  path.split(/[\\/]+/).filter((part) => part && part !== "." && part !== "..");

/** Which of a chosen folder's files each scene's `source` is, by scene name:
 *  the one whose path ends with the most of the source's own (`../effects/a.shape`
 *  is `effects/a.shape`, or else a lone `a.shape`). A scene whose source is
 *  not there, or could be several files equally, has no entry. Only names are
 *  compared: nothing is opened. */
export function resolveSources(
  scenes: readonly { name: string; source: string }[],
  paths: readonly string[],
): Map<string, string> {
  const found = new Map<string, string>();
  for (const scene of scenes) {
    const want = segments(scene.source).reverse();
    let best = 0;
    let pick: string | undefined;
    for (const path of paths) {
      const have = segments(path).reverse();
      let score = 0;
      while (score < want.length && want[score] === have[score]) score++;
      if (score > best) [best, pick] = [score, path];
      else if (score === best) pick = undefined;
    }
    if (best > 0 && pick !== undefined) found.set(scene.name, pick);
  }
  return found;
}
