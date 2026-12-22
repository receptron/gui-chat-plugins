// A movie's sound from a cue list, for `render-movie.ts --audio film.cues.json`:
// named `.shape` sources (a score, a voice, an effect), each rendered once to
// the sound its script makes, and cues that lay them on the movie's timeline
// at their times. The mix is the engine's own (`mixMovieCues`,
// packages/shapescript/CUES.md): the scores go down under the voices, and a
// part of a movie gets the same samples as that part of the whole. No
// puppeteer and no ffmpeg here. The format: MOVIE.md, "A cue list".
import { readFileSync, statSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import {
  animationOf,
  astToThreeJS,
  parseShapeScript,
  sceneInfoOf,
} from "@gui-chat-plugin/shapescript";
import {
  CUE_MAX_CUES,
  CUE_MAX_GAIN,
  CUE_RATE,
  MIX_RATE,
  MOVIE_AUDIO_MAX_SAMPLES,
  MOVIE_AUDIO_MAX_SECONDS,
  encodeWav,
  mixMovieCues,
  renderMovieAudio,
  type MixedSound,
  type MovieCue,
  type MovieCueLayer,
} from "@gui-chat-plugin/shapescript/sound";
import {
  MOST_MOVIE_BYTES,
  MOST_SCENES,
  checkSources,
  readShape,
} from "./movieExport";

/** What a source is in the mix: a `score` goes down while a `voice` sounds,
 *  and an `effect` is laid in as it is. */
export const CUE_KINDS = ["score", "voice", "effect"] as const;
export type CueKind = (typeof CUE_KINDS)[number];

const LAYERS: Record<CueKind, MovieCueLayer> = {
  score: "music",
  voice: "dialogue",
  effect: "effect",
};

/** The most samples a channel all the sources of one cue list may be
 *  together, once rendered (600 s at 48 kHz; twice as long for speech alone,
 *  which is made at `MIX_RATE`). Each is held whole, left and right, as
 *  32-bit floats, so this is 8 bytes a sample: 230 MB. */
export const MOST_CUE_SAMPLES = MOVIE_AUDIO_MAX_SAMPLES;

export interface CueSource {
  kind: CueKind;
  /** Its `.shape`, absolute. */
  path: string;
  script: string;
}

/** One sound on the timeline: `mixMovieCues`'s cue, its sound by name. */
export interface CueEntry {
  source: string;
  /** Where on the timeline it starts, in seconds. */
  at: number;
  gain?: number;
  /** Seconds of the source's start to skip, and of it to play after that. */
  trim?: number;
  duration?: number;
  fadeIn?: number;
  fadeOut?: number;
}

export interface CueFile {
  /** The sources some cue plays, by name. */
  sources: Map<string, CueSource>;
  cues: CueEntry[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Throws for a key that is not one of `known`: a misspelt `fadeout` is told,
 *  not left out of the mix. */
const only = (
  value: Record<string, unknown>,
  known: readonly string[],
  where: string,
): void => {
  const extra = Object.keys(value).find((key) => !known.includes(key));
  if (extra !== undefined)
    throw new Error(
      `${where} has "${extra}", which is not one of ${known.join(", ")}`,
    );
};

const TIMES = ["at", "trim", "duration", "fadeIn", "fadeOut"] as const;

/** Reads a cue list, and the script of each source: a path from the list's
 *  own directory, as a movie's scenes are from the movie's. Everything in it
 *  is checked here, before a picture is drawn: its shape, every number, and
 *  (before a source is opened) how many sources there are and how much text
 *  they are together. */
export function readCues(path: string): CueFile {
  let size;
  try {
    size = statSync(path);
  } catch {
    throw new Error(`the cue list is not there: ${path}`);
  }
  if (!size.isFile()) throw new Error(`the cue list is not a file: ${path}`);
  if (size.size > MOST_MOVIE_BYTES)
    throw new Error(
      `the cue list is ${size.size} bytes: ${MOST_MOVIE_BYTES} at most`,
    );
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(
      `the cue list is not JSON: ${path} (${error instanceof Error ? error.message : String(error)})`,
      { cause: error },
    );
  }
  if (!isRecord(json) || !isRecord(json.sources) || !Array.isArray(json.cues))
    throw new Error(
      `the cue list is not one: ${path} (it has "sources", by name, and a list of "cues")`,
    );
  only(json, ["sources", "cues"], "the cue list");

  const named = Object.entries(json.sources);
  if (named.length > MOST_SCENES)
    throw new Error(
      `${named.length} sources is more than the ${MOST_SCENES} one cue list may have`,
    );
  const kinds = new Map<string, { kind: CueKind; path: string }>();
  for (const [name, source] of named) {
    const where = `source "${name}"`;
    if (!isRecord(source)) throw new Error(`${where} is not a source`);
    only(source, ["kind", "shape"], where);
    const kind = CUE_KINDS.find((one) => one === source.kind);
    if (!kind)
      throw new Error(
        `${where} has a "kind" that is score, voice or effect, not ${JSON.stringify(source.kind)}`,
      );
    if (
      typeof source.shape !== "string" ||
      extname(source.shape).toLowerCase() !== ".shape"
    )
      throw new Error(
        `${where} has a .shape file as its "shape", not ${JSON.stringify(source.shape)}`,
      );
    kinds.set(name, { kind, path: resolve(dirname(path), source.shape) });
  }

  if (!json.cues.length) throw new Error(`the cue list has no cue: ${path}`);
  if (json.cues.length > CUE_MAX_CUES)
    throw new Error(
      `${json.cues.length} cues is more than the ${CUE_MAX_CUES} one mix may have`,
    );
  const cues = json.cues.map((cue: unknown, index): CueEntry => {
    const where = `cue ${index + 1}`;
    if (!isRecord(cue)) throw new Error(`${where} is not a cue`);
    only(cue, ["source", "gain", ...TIMES], where);
    if (typeof cue.source !== "string" || !kinds.has(cue.source))
      throw new Error(
        `${where} plays ${JSON.stringify(cue.source)}, which is not a source: there ${kinds.size === 1 ? "is" : "are"} ${[...kinds.keys()].join(", ") || "none"}`,
      );
    if (cue.at === undefined) throw new Error(`${where} has no "at"`);
    const entry: CueEntry = { source: cue.source, at: 0 };
    for (const key of ["gain", ...TIMES] as const) {
      const value = cue[key];
      if (value === undefined) continue;
      const most = key === "gain" ? CUE_MAX_GAIN : MOVIE_AUDIO_MAX_SECONDS;
      if (
        typeof value !== "number" ||
        !(value >= 0 && value <= most) ||
        (key === "duration" && value === 0)
      )
        throw new Error(
          `${where} has a "${key}" from 0 to ${most}${key === "gain" ? "" : " s"}, not ${JSON.stringify(value)}`,
        );
      entry[key] = value;
    }
    return entry;
  });

  // (A source no cue plays would be rendered for nothing: more likely a cue
  // names another by mistake.)
  const idle = [...kinds.keys()].find(
    (name) => !cues.some((cue) => cue.source === name),
  );
  if (idle !== undefined)
    throw new Error(`source "${idle}" is played by no cue`);

  const reading = [...kinds].map(([name, { path: shape }]) => ({
    path: shape,
    what: `source "${name}"`,
  }));
  checkSources(reading, { many: "sources", all: "one cue list" });
  const sources = new Map<string, CueSource>();
  for (const [name, { kind, path: shape }] of kinds)
    sources.set(name, {
      kind,
      path: shape,
      script: readShape(shape, `source "${name}"`),
    });
  return { sources, cues };
}

/** The part of a movie's timeline a mix is for, in seconds. */
export interface CueSpan {
  /** How long the whole timeline is. */
  duration: number;
  /** The part that is rendered: all of it by default. */
  from?: number;
  until?: number;
}

/** The cues as one sound, from the sources' sounds by name: `from` to
 *  `until` of a timeline `duration` long. The whole is mixed and then cut
 *  (`mixMovieCues`), so the sound's first sample is the movie's first frame
 *  whatever part is asked: it is laid under the picture from its own time 0,
 *  not from `from` again. A source at another rate (speech alone is at
 *  `MIX_RATE`) is brought to the mix's. */
export function mixCues(
  file: CueFile,
  sounds: ReadonlyMap<string, MixedSound>,
  span: CueSpan,
): MixedSound {
  if (!(span.duration <= MOVIE_AUDIO_MAX_SECONDS))
    throw new Error(
      `a cue list is mixed for a movie of ${MOVIE_AUDIO_MAX_SECONDS} s at most, and this one is ${Number(span.duration.toFixed(3))} s: give a longer one its sound as a .wav`,
    );
  const cues = file.cues.map(({ source, ...cue }, index): MovieCue => {
    const sound = sounds.get(source);
    const kind = file.sources.get(source)?.kind;
    if (!sound || !kind)
      throw new Error(`cue ${index + 1}: source "${source}" has no sound`);
    return { ...cue, sound, layer: LAYERS[kind] };
  });
  try {
    return mixMovieCues(cues, {
      duration: span.duration,
      sampleRate: CUE_RATE,
      from: span.from ?? 0,
      until: Math.min(span.until ?? span.duration, span.duration),
    });
  } catch (error) {
    // (The engine counts cues from 0, and a cue list's reader from 1.)
    throw new Error(
      `the cues could not be mixed: ${(error instanceof Error ? error.message : String(error)).replace(/^cue (\d+)/, (_, index) => `cue ${Number(index) + 1}`)}`,
      { cause: error },
    );
  }
}

/** A source's sound, and how many of its lines only a page can speak. */
export interface CueSourceSound {
  sound: MixedSound;
  unheard: number;
}

/** What a source will be once rendered, from its script alone: its scene's
 *  sound and its motion's length, and the samples a channel that takes
 *  (speech alone is made at `MIX_RATE`, half a score's rate, though it too
 *  is held left and right). Throws for a source with no sound to render. */
function planSource(name: string, source: CueSource) {
  const where = `source "${name}"`;
  let model;
  try {
    model = astToThreeJS(parseShapeScript(source.script));
  } catch (error) {
    throw new Error(
      `${where} could not be read: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  const duration = animationOf(model)?.duration ?? 0;
  const scene = sceneInfoOf(model);
  if (!(duration > 0))
    throw new Error(
      `${where} stands still, so it has no sound to render: ${source.path} (a jingle, impact sounds or recorded lines, in a model that moves)`,
    );
  if (duration > MOVIE_AUDIO_MAX_SECONDS)
    throw new Error(
      `${where} moves for ${Number(duration.toFixed(3))} s: a sound is rendered from ${MOVIE_AUDIO_MAX_SECONDS} s at most`,
    );
  return {
    scene: { jingle: scene.jingle, dialogue: scene.dialogue },
    duration,
    samples: Math.ceil(duration * (scene.jingle ? CUE_RATE : MIX_RATE)),
  };
}

const tooMuch = (samples: number): Error =>
  new Error(
    `the sources are ${Math.ceil(samples / CUE_RATE)} s of sound together (at ${CUE_RATE} a second; speech alone counts half): ${MOST_CUE_SAMPLES / CUE_RATE} s at most for one cue list`,
  );

/** Renders every source of a cue list to its sound, one playthrough of its
 *  motion each. How much sound that is together is counted first, from the
 *  scripts alone, and what is above `MOST_CUE_SAMPLES` is refused before any
 *  is rendered; what was really made is counted again as it comes. */
export async function renderCueSources(
  file: CueFile,
): Promise<Map<string, CueSourceSound>> {
  const plans = [...file.sources].map(
    ([name, source]) => [name, planSource(name, source)] as const,
  );
  const planned = plans.reduce((sum, [, plan]) => sum + plan.samples, 0);
  if (planned > MOST_CUE_SAMPLES) throw tooMuch(planned);
  const sounds = new Map<string, CueSourceSound>();
  let made = 0;
  for (const [name, { scene, duration }] of plans) {
    const sound = await renderMovieAudio(
      {
        ...(scene.jingle ? { jingle: scene.jingle } : {}),
        ...(scene.dialogue ? { dialogue: scene.dialogue } : {}),
      },
      { duration },
    );
    if (!sound)
      throw new Error(
        `source "${name}" has no sound to render: ${file.sources.get(name)?.path} (a jingle, impact sounds or recorded lines, in a model that moves)`,
      );
    made += sound.audio[0].length;
    if (made > MOST_CUE_SAMPLES) throw tooMuch(made);
    sounds.set(name, {
      sound: { audio: sound.audio, sampleRate: sound.sampleRate },
      unheard: sound.unheard.length,
    });
  }
  return sounds;
}

/** A cue list's sound for a part of a movie, as a WAV whose time 0 is the
 *  part's first frame. `unheard` counts the lines only a page can speak. */
export async function soundOfCues(
  file: CueFile,
  span: CueSpan,
): Promise<{ wav: Uint8Array; seconds: number; unheard: number }> {
  // (Asked of the mix first: a movie too long for one costs no rendering.)
  if (!(span.duration <= MOVIE_AUDIO_MAX_SECONDS))
    mixCues(file, new Map(), span);
  const rendered = await renderCueSources(file);
  const sound = mixCues(
    file,
    new Map([...rendered].map(([name, { sound }]) => [name, sound])),
    span,
  );
  return {
    wav: encodeWav(sound),
    seconds: sound.audio[0].length / sound.sampleRate,
    unheard: [...rendered.values()].reduce(
      (sum, source) => sum + source.unheard,
      0,
    ),
  };
}
