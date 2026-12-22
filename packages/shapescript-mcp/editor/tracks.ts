// The movie editor's two tracks beside the shots: sound cues (a `.cues.json`)
// and subtitles (a WebVTT file). Neither is in the `.movie.json` and the
// timeline compiler knows of neither: each is a file of its own, timed in
// seconds of the movie. Nothing here touches a page.

/** The most a track's file may be, in bytes. */
export const MOST_TRACK_BYTES = 2 * 1024 * 1024;
export const MOST_CUES = 500;
export const MOST_SUBTITLES = 5000;
/** The most a cue may be turned up. */
export const MOST_GAIN = 4;

// ---- Sound cues ----------------------------------------------------------

export const CUE_LAYERS = ["music", "effect", "dialogue"] as const;
export type CueLayer = (typeof CUE_LAYERS)[number];

/** The sound of a `.shape` (its `jingle` and recorded lines) laid on the
 *  movie. Times are seconds. */
export interface AudioCue {
  /** The `.shape` file whose sound it is, as a scene's `source` names one. */
  source: string;
  /** When on the movie it starts. */
  at: number;
  layer: CueLayer;
  /** How loud: 1 (as the shape has it) unless given. */
  gain?: number;
  /** Where in the source it starts: 0 unless given. */
  trim?: number;
  /** How long it sounds: to the source's end unless given. */
  duration?: number;
  fadeIn?: number;
  fadeOut?: number;
}

/** A `.cues.json`: `{ "cues": [...] }`. What else the file says, here and in
 *  each cue, is kept as it was read. */
export interface CueSheet {
  cues: readonly AudioCue[];
}

export const NO_CUES: CueSheet = { cues: [] };

const OPTIONAL = ["gain", "trim", "duration", "fadeIn", "fadeOut"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A cue as the file may say it, or a throw saying what is wrong at `path`. */
function checkCue(value: unknown, path: string): AudioCue {
  const fail = (key: string, why: string): never => {
    throw new Error(`${path}.${key}: ${why}`);
  };
  if (!isRecord(value)) throw new Error(`${path}: a cue is an object.`);
  const { source, at, layer = "effect" } = value;
  if (typeof source !== "string" || !/\.shape$/i.test(source.trim()))
    fail("source", "source is the name of a .shape file.");
  if (typeof at !== "number" || !Number.isFinite(at) || at < 0)
    fail("at", "at is a time on the movie in seconds, 0 or later.");
  if (!CUE_LAYERS.includes(layer as CueLayer))
    fail("layer", `layer is one of ${CUE_LAYERS.join(", ")}.`);
  for (const key of OPTIONAL) {
    const given = value[key];
    if (given === undefined) continue;
    if (typeof given !== "number" || !Number.isFinite(given) || given < 0)
      fail(key, `${key} is a number, 0 or more.`);
    else if (key === "duration" && given === 0)
      fail(key, "duration is a number of seconds above 0.");
    else if (key === "gain" && given > MOST_GAIN)
      fail(key, `gain is at most ${MOST_GAIN}.`);
  }
  return { ...value, source: (source as string).trim(), layer } as AudioCue;
}

function checkSheet(cues: readonly unknown[], rest: object = {}): CueSheet {
  if (cues.length > MOST_CUES)
    throw new Error(`A movie has at most ${MOST_CUES} cues.`);
  return {
    ...rest,
    cues: cues.map((cue, index) => checkCue(cue, `cues[${index}]`)),
  };
}

/** The cues read from the text of a `.cues.json`. Throws a `SyntaxError` for
 *  a file that is empty or not JSON, and an `Error` naming the place for one
 *  that is not a list of cues. */
export function parseCues(text: string): CueSheet {
  if (typeof text !== "string") throw new SyntaxError("The file is not text.");
  if (text.length > MOST_TRACK_BYTES) throw new Error("The file is too large");
  const body = text.replace(/^\uFEFF/, "");
  if (body.trim() === "") throw new SyntaxError("The file is empty.");
  let read: unknown;
  try {
    read = JSON.parse(body);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new SyntaxError(`The file is not JSON: ${why.slice(0, 200)}`, {
      cause: error,
    });
  }
  if (!isRecord(read) || !Array.isArray(read.cues))
    throw new Error('A cues file is an object with a list of "cues".');
  return checkSheet(read.cues, read);
}

/** The text of a `.cues.json`. */
export const serializeCues = (sheet: CueSheet): string =>
  JSON.stringify(sheet, null, 2) + "\n";

export const addCue = (sheet: CueSheet, cue: AudioCue): CueSheet =>
  checkSheet([...sheet.cues, cue], sheet);

/** A cue changed: a key given `null` is taken off it (its default again). */
export function setCue(
  sheet: CueSheet,
  index: number,
  change: { [Key in keyof AudioCue]?: AudioCue[Key] | null },
): CueSheet {
  const cue = sheet.cues[index];
  if (cue === undefined) throw new RangeError(`No cue ${index}`);
  const next = Object.fromEntries(
    Object.entries({ ...cue, ...change }).filter(([, value]) => value !== null),
  );
  const cues = [...sheet.cues];
  cues[index] = checkCue(next, `cues[${index}]`);
  return { ...sheet, cues };
}

export function removeCue(sheet: CueSheet, index: number): CueSheet {
  if (sheet.cues[index] === undefined) throw new RangeError(`No cue ${index}`);
  return { ...sheet, cues: sheet.cues.filter((_, at) => at !== index) };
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
