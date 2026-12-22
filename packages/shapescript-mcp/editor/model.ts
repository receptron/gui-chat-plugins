// The movie editor's edits, as functions from one `MovieSpec` to the next.
// Nothing here touches a page: the timeline compiler says whether an edit
// stands (`compileMovie` throws for one that does not), and the page keeps the
// specs it accepted in a `History`.
import {
  compileMovie,
  type MovieShotSpec,
  type MovieSpec,
  type MovieSpeedKeySpec,
  type MovieTimeline,
  type MovieTransitionSpec,
} from "@gui-chat-plugin/shapescript";

/** The most a movie file may be, in bytes. */
export const MOST_MOVIE_BYTES = 2 * 1024 * 1024;

/** A movie read from the text of a `.movie.json`. Throws a `SyntaxError` for
 *  text that is not JSON and a `MovieTimelineError` for a movie that does not
 *  compile. */
export function parseMovie(text: string): MovieSpec {
  if (text.length > MOST_MOVIE_BYTES) throw new Error("The movie is too large");
  const spec = JSON.parse(text) as MovieSpec;
  compileMovie(spec);
  return spec;
}

/** The text of a `.movie.json`. */
export const serializeMovie = (spec: MovieSpec): string =>
  JSON.stringify(spec, null, 2) + "\n";

// ---- History -------------------------------------------------------------

export interface History {
  past: readonly MovieSpec[];
  present: MovieSpec;
  future: readonly MovieSpec[];
}

const MOST_UNDO = 200;

export const startHistory = (spec: MovieSpec): History => ({
  past: [],
  present: spec,
  future: [],
});

/** An edit made: what was redone is forgotten. */
export const commit = (history: History, spec: MovieSpec): History => ({
  past: [...history.past, history.present].slice(-MOST_UNDO),
  present: spec,
  future: [],
});

export function undo(history: History): History {
  const present = history.past.at(-1);
  if (present === undefined) return history;
  return {
    past: history.past.slice(0, -1),
    present,
    future: [history.present, ...history.future],
  };
}

export function redo(history: History): History {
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
  const first = (list: MovieShotSpec[]): MovieShotSpec[] =>
    list.map((shot, index) => (index === 0 ? cut(shot) : shot));
  const kept = withShots(spec, first(shots));
  if (compiles(kept)) return kept;
  // The joins the move made: into the moved shot, out of it, and where the
  // shot after its old place now arrives from another.
  const joins = new Set([to, to + 1, from < to ? from : from + 1]);
  return withShots(
    spec,
    first(shots).map((shot, index) => (joins.has(index) ? cut(shot) : shot)),
  );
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
