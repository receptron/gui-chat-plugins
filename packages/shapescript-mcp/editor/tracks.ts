// The movie editor's two tracks beside the shots: sound cues (a `.cues.json`,
// the cue list `render-movie.ts --audio` mixes: scripts/movieCues.ts) and
// subtitles (a WebVTT file). Neither is in the `.movie.json` and the timeline
// compiler knows of neither: each is a file of its own, timed in seconds of
// the movie. Nothing here touches a page.
import {
  CUE_MAX_CUES,
  CUE_MAX_GAIN,
  MOVIE_AUDIO_MAX_SECONDS,
} from "@gui-chat-plugin/shapescript/sound";

/** The most a subtitle file may be, in bytes. */
export const MOST_TRACK_BYTES = 2 * 1024 * 1024;
export const MOST_SUBTITLES = 5000;

// The limits of a cue list are those of its reader (`readCues`), so that what
// is saved here is read there. The two it has from scripts/movieExport.ts
// (`MOST_MOVIE_BYTES`, `MOST_SCENES`) are said again: that file is Node's, and
// this one a page's. test/test_editor_tracks.ts holds them equal.
/** The most a `.cues.json` may be, in bytes. */
export const MOST_CUES_BYTES = 2_000_000;
/** The most sources one cue list may have. */
export const MOST_CUE_SOURCES = 64;
export const MOST_CUES = CUE_MAX_CUES;
/** The most a cue may be turned up. */
export const MOST_GAIN = CUE_MAX_GAIN;
/** The latest a cue's time may be, and the longest, in seconds. */
export const MOST_CUE_SECONDS = MOVIE_AUDIO_MAX_SECONDS;

// ---- Sound cues ----------------------------------------------------------

export const CUE_LAYERS = ["music", "effect", "dialogue"] as const;
export type CueLayer = (typeof CUE_LAYERS)[number];

/** What a cue list calls a source of each layer (its `kind`): a `score` goes
 *  down while a `voice` sounds. */
export const CUE_KINDS = {
  music: "score",
  effect: "effect",
  dialogue: "voice",
} as const satisfies Record<CueLayer, string>;

/** The sound of a `.shape` (its `jingle` and recorded lines) laid on the
 *  movie. Times are seconds. */
export interface AudioCue {
  /** The `.shape` file whose sound it is, as a scene's `source` names one. */
  source: string;
  /** When on the movie it starts. */
  at: number;
  layer: CueLayer;
  /** What its source is called in the file it was read from: written back,
   *  unless the cue has another source since. */
  name?: string;
  /** How loud: 1 (as the shape has it) unless given. */
  gain?: number;
  /** Where in the source it starts: 0 unless given. */
  trim?: number;
  /** How long it sounds: to the source's end unless given. */
  duration?: number;
  fadeIn?: number;
  fadeOut?: number;
}

/** The cues of a `.cues.json`, each with its source's `.shape` and layer in
 *  it: the file's `sources` are made of them again when it is written. */
export interface CueSheet {
  cues: readonly AudioCue[];
}

export const NO_CUES: CueSheet = { cues: [] };

const NUMBERS = [
  "at",
  "gain",
  "trim",
  "duration",
  "fadeIn",
  "fadeOut",
] as const;
const CUE_KEYS = ["source", "layer", "name", ...NUMBERS] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Throws for a key that is not one of `known`, as the reader does: a
 *  misspelt `fadeout` is told, not left out of the mix. */
function only(
  value: Record<string, unknown>,
  known: readonly string[],
  where: string,
): void {
  const extra = Object.keys(value).find((key) => !known.includes(key));
  if (extra !== undefined)
    throw new Error(
      `${where} has "${extra}", which is not one of ${known.join(", ")}.`,
    );
}

/** Whether the reader takes `path` as a `.shape` (its `extname`): a name,
 *  then `.shape`, with nothing after it. */
const isShape = (path: unknown): path is string =>
  typeof path === "string" && /[^/\\]\.shape$/i.test(path);

/** A cue as the editor holds one, or a throw saying what is wrong at `path`.
 *  Its numbers are those a cue list may have. */
function checkCue(value: unknown, path: string): AudioCue {
  const fail = (key: string, why: string): never => {
    throw new Error(`${path}.${key}: ${why}`);
  };
  if (!isRecord(value)) throw new Error(`${path}: a cue is an object.`);
  only(value, CUE_KEYS, path);
  const { source, layer = "effect", name } = value;
  if (!isShape(source))
    fail(
      "source",
      "source is the name of a .shape file, with no space after it.",
    );
  if (!CUE_LAYERS.includes(layer as CueLayer))
    fail("layer", `layer is one of ${CUE_LAYERS.join(", ")}.`);
  if (name !== undefined && typeof name !== "string")
    fail("name", "name is what the source is called.");
  if (value.at === undefined)
    fail("at", "at is a time on the movie in seconds, 0 or later.");
  const cue: Record<string, unknown> = { source, at: 0, layer };
  if (name !== undefined) cue.name = name;
  for (const key of NUMBERS) {
    const given = value[key];
    if (given === undefined) continue;
    const most = key === "gain" ? MOST_GAIN : MOST_CUE_SECONDS;
    if (typeof given !== "number" || !(given >= 0 && given <= most))
      fail(
        key,
        key === "gain"
          ? `gain is a number from 0, and is at most ${most}.`
          : `${key} is a number of seconds from 0 to ${most}.`,
      );
    if (key === "duration" && given === 0)
      fail(key, "duration is a number of seconds above 0.");
    cue[key] = given;
  }
  return cue as unknown as AudioCue;
}

/** A source of a cue list: what it is called there, its kind and its file. */
export interface CueSourceEntry {
  name: string;
  kind: (typeof CUE_KINDS)[CueLayer];
  shape: string;
}

/** The same file, however its path begins: `./a.shape` is `a.shape`. */
const samePath = (shape: string): string => shape.replace(/^(?:\.\/+)+/, "");

/** The sources the cues play, in the order they are first played, and which
 *  each cue plays. Cues of one `.shape` on one layer share a source, since a
 *  source is rendered once; the same `.shape` on two layers is two sources (a
 *  source has one kind). A source is called what the file it was read from
 *  called it, or else as its `.shape` is; a name already another's gets a
 *  number (`theme-2`). */
export function cueSources(cues: readonly AudioCue[]): {
  sources: CueSourceEntry[];
  /** The place in `sources` of each cue's. */
  of: number[];
} {
  const sources: CueSourceEntry[] = [];
  const places = new Map<string, number>();
  const taken = new Set<string>();
  const of = cues.map((cue) => {
    const key = `${cue.layer}\n${samePath(cue.source)}`;
    const known = places.get(key);
    if (known !== undefined) return known;
    const wanted =
      cue.name ??
      (cue.source.split(/[/\\]/).pop() ?? "").replace(/\.shape$/i, "");
    let name = wanted;
    for (let count = 2; taken.has(name); count++) name = `${wanted}-${count}`;
    taken.add(name);
    places.set(key, sources.length);
    sources.push({ name, kind: CUE_KINDS[cue.layer], shape: cue.source });
    return sources.length - 1;
  });
  return { sources, of };
}

function checkSheet(cues: readonly unknown[]): CueSheet {
  if (cues.length > MOST_CUES)
    throw new Error(`A movie has at most ${MOST_CUES} cues.`);
  const checked = cues.map((cue, index) => checkCue(cue, `cues[${index}]`));
  const many = cueSources(checked).sources.length;
  if (many > MOST_CUE_SOURCES)
    throw new Error(
      `${many} sources is more than the ${MOST_CUE_SOURCES} one cue list may have: a source is a .shape on a layer.`,
    );
  return { cues: checked };
}

const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

/** The cues read from the text of a `.cues.json`, as `readCues` reads one
 *  (scripts/movieCues.ts): what that refuses is refused here, but for the
 *  `.shape` files themselves, which only it opens. Each cue is given its
 *  source's `.shape`, and the layer of its source's kind. Throws a
 *  `SyntaxError` for a file that is empty or not JSON, and an `Error` naming
 *  the place for one that is not a cue list. */
export function parseCues(text: string): CueSheet {
  if (typeof text !== "string") throw new SyntaxError("The file is not text.");
  if (text.length > MOST_CUES_BYTES || bytesOf(text) > MOST_CUES_BYTES)
    throw new Error(
      `The file is too large: a cues file is ${MOST_CUES_BYTES} bytes at most.`,
    );
  if (text.trim() === "") throw new SyntaxError("The file is empty.");
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new SyntaxError(`The file is not JSON: ${why.slice(0, 200)}`, {
      cause: error,
    });
  }
  if (!isRecord(read) || !isRecord(read.sources) || !Array.isArray(read.cues))
    throw new Error(
      'A cues file is an object with "sources", by name, and a list of "cues".',
    );
  only(read, ["sources", "cues"], "The cues file");

  const named = Object.entries(read.sources);
  if (named.length > MOST_CUE_SOURCES)
    throw new Error(
      `${named.length} sources is more than the ${MOST_CUE_SOURCES} one cue list may have.`,
    );
  const sources = new Map<string, { layer: CueLayer; shape: string }>();
  for (const [name, source] of named) {
    const where = `sources[${JSON.stringify(name)}]`;
    if (!isRecord(source)) throw new Error(`${where}: a source is an object.`);
    only(source, ["kind", "shape"], where);
    const layer = CUE_LAYERS.find((one) => CUE_KINDS[one] === source.kind);
    if (!layer)
      throw new Error(`${where}.kind: kind is one of score, voice, effect.`);
    if (!isShape(source.shape))
      throw new Error(`${where}.shape: shape is the name of a .shape file.`);
    sources.set(name, { layer, shape: source.shape });
  }

  if (!read.cues.length) throw new Error("The cues file has no cue.");
  if (read.cues.length > MOST_CUES)
    throw new Error(`A movie has at most ${MOST_CUES} cues.`);
  const cues = read.cues.map((cue: unknown, index): AudioCue => {
    const path = `cues[${index}]`;
    if (!isRecord(cue)) throw new Error(`${path}: a cue is an object.`);
    only(cue, ["source", ...NUMBERS], path);
    const source =
      typeof cue.source === "string" ? sources.get(cue.source) : undefined;
    if (!source)
      throw new Error(
        `${path}.source: ${JSON.stringify(cue.source)} is not one of the sources (${[...sources.keys()].join(", ") || "none"}).`,
      );
    return checkCue(
      { ...cue, source: source.shape, layer: source.layer, name: cue.source },
      path,
    );
  });
  const idle = [...sources.keys()].find(
    (name) => !cues.some((cue) => cue.name === name),
  );
  if (idle !== undefined)
    throw new Error(
      `sources[${JSON.stringify(idle)}]: the source is played by no cue.`,
    );
  return { cues };
}

/** The text of a `.cues.json`, as `readCues` takes one: the sources the cues
 *  play (`cueSources`), and each cue by its source's name, with its numbers
 *  as they are. A cue's layer is its source's kind. Throws for what the
 *  reader would refuse: no cue at all, or more than a file may be. */
export function serializeCues(sheet: CueSheet): string {
  const { cues } = checkSheet(sheet.cues);
  if (!cues.length)
    throw new Error("A cues file has at least one cue: there is none yet.");
  const { sources, of } = cueSources(cues);
  const file = {
    // (`fromEntries`, so that a source called `__proto__` is a key.)
    sources: Object.fromEntries(
      sources.map(({ name, kind, shape }) => [name, { kind, shape }]),
    ),
    cues: cues.map((cue, index) => ({
      source: sources[of[index] as number]?.name,
      ...Object.fromEntries(
        NUMBERS.flatMap((key) =>
          cue[key] === undefined ? [] : [[key, cue[key]]],
        ),
      ),
    })),
  };
  const text = JSON.stringify(file, null, 2) + "\n";
  if (bytesOf(text) > MOST_CUES_BYTES)
    throw new Error(`A cues file is ${MOST_CUES_BYTES} bytes at most.`);
  return text;
}

export const addCue = (sheet: CueSheet, cue: AudioCue): CueSheet =>
  checkSheet([...sheet.cues, cue]);

/** A cue changed: a key given `null` is taken off it (its default again). A
 *  cue given another source is no longer called as the old one was. */
export function setCue(
  sheet: CueSheet,
  index: number,
  change: { [Key in keyof AudioCue]?: AudioCue[Key] | null },
): CueSheet {
  const cue = sheet.cues[index];
  if (cue === undefined) throw new RangeError(`No cue ${index}`);
  const renamed =
    typeof change.source === "string" &&
    change.source !== cue.source &&
    change.name === undefined;
  const next = Object.fromEntries(
    Object.entries({
      ...cue,
      ...change,
      ...(renamed ? { name: null } : {}),
    }).filter(([, value]) => value !== null),
  );
  const cues = [...sheet.cues];
  cues[index] = checkCue(next, `cues[${index}]`);
  return checkSheet(cues);
}

export function removeCue(sheet: CueSheet, index: number): CueSheet {
  if (sheet.cues[index] === undefined) throw new RangeError(`No cue ${index}`);
  return { cues: sheet.cues.filter((_, at) => at !== index) };
}

/** Where a cue sounds on the movie, given how long its source plays (not
 *  known: to no end, unless it has a `duration`), and its fades, made to fit
 *  where the two are longer than it. */
export function cueSpan(
  cue: AudioCue,
  sourceSeconds = Infinity,
): { from: number; until: number; fadeIn: number; fadeOut: number } {
  const left = Math.max(0, sourceSeconds - (cue.trim ?? 0));
  const length = Math.min(cue.duration ?? Infinity, left);
  const fades = (cue.fadeIn ?? 0) + (cue.fadeOut ?? 0);
  const fit = fades > length ? length / fades : 1;
  return {
    from: cue.at,
    until: cue.at + length,
    fadeIn: (cue.fadeIn ?? 0) * fit,
    fadeOut: (cue.fadeOut ?? 0) * fit,
  };
}

/** How loud a cue is at a time on the movie: its gain, rising over its fade
 *  in and falling over its fade out, and 0 outside it. */
export function cueLevel(
  cue: AudioCue,
  time: number,
  sourceSeconds = Infinity,
): number {
  const { from, until, fadeIn, fadeOut } = cueSpan(cue, sourceSeconds);
  if (time < from || time > until || until <= from) return 0;
  const rise = fadeIn > 0 ? (time - from) / fadeIn : 1;
  const fall = fadeOut > 0 ? (until - time) / fadeOut : 1;
  return (cue.gain ?? 1) * Math.max(0, Math.min(1, rise, fall));
}

// ---- Subtitles -----------------------------------------------------------

/** A WebVTT cue. `text` is its payload as the file has it (`<v Ann>Hi`,
 *  `&amp;`), and `settings` what follows its times (`line:0 align:start`). */
export interface Subtitle {
  start: number;
  end: number;
  text: string;
  settings?: string;
}

const STAMP = String.raw`(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})`;
const TIMING = new RegExp(`^\\s*${STAMP}\\s+-->\\s+${STAMP}(?:\\s+(.*))?$`);

const seconds = (h = "0", m = "0", s = "0", ms = "0"): number =>
  Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;

const byStart = (subtitles: readonly Subtitle[]): Subtitle[] =>
  [...subtitles].sort((a, b) => a.start - b.start || a.end - b.end);

function checkSubtitle(subtitle: Subtitle): Subtitle {
  const { start, end } = subtitle;
  if (!Number.isFinite(start) || start < 0)
    throw new Error("A subtitle starts at a time in seconds, 0 or later.");
  if (!Number.isFinite(end) || end <= start)
    throw new Error("A subtitle ends after it starts.");
  return { ...subtitle, text: subtitle.text.trim() };
}

/** The subtitles of a WebVTT file, in the order they start. Its notes,
 *  styles, regions and cue names are passed over. Throws for text that is not
 *  WebVTT, and for a cue whose times cannot be read or do not run forward. */
export function parseVtt(text: string): Subtitle[] {
  if (typeof text !== "string") throw new SyntaxError("The file is not text.");
  if (text.length > MOST_TRACK_BYTES) throw new Error("The file is too large");
  const [head = "", ...blocks] = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/);
  if (!/^WEBVTT(?:[ \t\n]|$)/.test(head))
    throw new SyntaxError(
      'The file is not WebVTT: it does not begin "WEBVTT".',
    );
  const subtitles: Subtitle[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").filter((line) => line !== "");
    if (/^(NOTE|STYLE|REGION)(\s|$)/.test(lines[0] ?? "")) continue;
    const at = lines.findIndex((line) => line.includes("-->"));
    if (at < 0) continue;
    const times = TIMING.exec(lines[at] as string);
    if (!times || at > 1)
      throw new SyntaxError(`Not a WebVTT cue's times: ${lines[at]}`);
    const settings = times[9]?.trim();
    try {
      subtitles.push(
        checkSubtitle({
          start: seconds(times[1], times[2], times[3], times[4]),
          end: seconds(times[5], times[6], times[7], times[8]),
          text: lines.slice(at + 1).join("\n"),
          ...(settings ? { settings } : {}),
        }),
      );
    } catch (error) {
      throw new SyntaxError(`${lines[at]}: ${(error as Error).message}`, {
        cause: error,
      });
    }
  }
  if (subtitles.length > MOST_SUBTITLES)
    throw new Error(`A movie has at most ${MOST_SUBTITLES} subtitles.`);
  return byStart(subtitles);
}

const stamp = (time: number): string => {
  const ms = Math.max(0, Math.round(time * 1000));
  const pad = (value: number, width = 2) =>
    String(Math.floor(value)).padStart(width, "0");
  return `${pad(ms / 3_600_000)}:${pad((ms / 60_000) % 60)}:${pad((ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
};

/** The subtitles as a WebVTT file: a numbered cue each, in the order they
 *  start. A payload cannot hold an empty line or an arrow, so neither is
 *  written. */
export const serializeVtt = (subtitles: readonly Subtitle[]): string =>
  "WEBVTT\n" +
  byStart(subtitles)
    .map((one, index) => {
      const text = one.text.replace(/\n{2,}/g, "\n").replace(/-->/g, "--&gt;");
      return `\n${index + 1}\n${stamp(one.start)} --> ${stamp(one.end)}${one.settings ? ` ${one.settings}` : ""}\n${text}\n`;
    })
    .join("");

/** The subtitles shown at a time (seconds), earliest first. */
export const subtitlesAt = (
  subtitles: readonly Subtitle[],
  time: number,
): Subtitle[] =>
  byStart(subtitles).filter((one) => time >= one.start && time < one.end);

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  nbsp: "\u00A0",
  lrm: "\u200E",
  rlm: "\u200F",
};

/** A payload as it reads on screen: without its tags, its entities spelt. */
export const captionText = (payload: string): string =>
  payload
    .replace(/<[^>]*>/g, "")
    .replace(/&(\w+);/g, (all, name: string) => ENTITIES[name] ?? all);

/** Subtitles with one more: sorted, so told where it went. */
export function addSubtitle(
  subtitles: readonly Subtitle[],
  subtitle: Subtitle,
): { subtitles: Subtitle[]; index: number } {
  if (subtitles.length >= MOST_SUBTITLES)
    throw new Error(`A movie has at most ${MOST_SUBTITLES} subtitles.`);
  const added = checkSubtitle(subtitle);
  const sorted = byStart([...subtitles, added]);
  return { subtitles: sorted, index: sorted.indexOf(added) };
}

/** A subtitle changed, and where it then is among the others. */
export function setSubtitle(
  subtitles: readonly Subtitle[],
  index: number,
  change: Partial<Subtitle>,
): { subtitles: Subtitle[]; index: number } {
  const subtitle = subtitles[index];
  if (subtitle === undefined) throw new RangeError(`No subtitle ${index}`);
  return addSubtitle(
    subtitles.filter((_, at) => at !== index),
    { ...subtitle, ...change },
  );
}

export function removeSubtitle(
  subtitles: readonly Subtitle[],
  index: number,
): Subtitle[] {
  if (subtitles[index] === undefined)
    throw new RangeError(`No subtitle ${index}`);
  return subtitles.filter((_, at) => at !== index);
}
