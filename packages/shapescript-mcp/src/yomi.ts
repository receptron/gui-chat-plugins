// Japanese speech for `present_shapescript`'s `yomi`, where the deployment has
// a speech host (`McpEnv.yomi`): what a call may ask for, how its speech
// plans (or recordings) are written into the script, and the client of the
// private renderer's `/yomi`. They go into the script and the view, not into
// what a showing tells the assistant.

import {
  JAPANESE_VOICES,
  isJapaneseVoice,
  type JapaneseVoice,
  decodeLineAudio,
  LINE_AUDIO_RATE,
  MAX_DIALOGUE_AUDIO_SECONDS,
  MAX_VRM_MOTION_SECONDS,
  parseShapeScript,
  validateYomiPlan,
  yomiPlanSeconds,
  type YomiPlan,
} from "@gui-chat-plugin/shapescript";

export type YomiWord = { text: string; reading: string };
export type YomiSpoken =
  { words: YomiWord[]; accent?: string } | { ys: string };
export type YomiLine = {
  speaker: string;
  at: number;
  voice?: JapaneseVoice;
} & YomiSpoken;

// Older callers only supplied words. Mark each spoken word as a level phrase
// in that case. Never replace an explicit contour with this compatibility default.
export function readerLine(line: YomiSpoken): YomiSpoken {
  if ("ys" in line) return { ys: line.ys };
  const words = line.words.map(({ text, reading }) => ({ text, reading }));
  const accent =
    line.accent ??
    words
      .filter((w) => w.reading)
      .map((w) => w.text + ":0")
      .join(" ");
  return { words, accent };
}
/** Says each line, one answer for each, in order: a compact speech plan, which
 *  the view makes into sound, or (as before) the sound itself as a `dialogue`
 *  line's `audio` text (`encodeLineAudio`: 16 kHz mono µ-law in base64). It
 *  throws when any line cannot be said. */
export type YomiHost = (lines: YomiSpoken[]) => Promise<string[] | YomiPlan[]>;

export const MOST_YOMI_LINES = 10;
export const MOST_YOMI_WORDS = 40;
/** Of one line, all its words together. */
export const MOST_YOMI_TEXT = 80;
export const MOST_YOMI_READING = 120;
export const MOST_YOMI_SPEAKER = 40;
/** A line starts within the engine's longest motion, which its timeline is held to. */
export const MOST_YOMI_AT = MAX_VRM_MOTION_SECONDS;
// speak_japanese also limits each word independently.
const WORD_TEXT = 48;
const WORD_READING = 64;

/** How long the client waits for the renderer. */
const SERVICE_MILLISECONDS = 150_000;

export const YOMI_INPUT = {
  type: "array",
  minItems: 1,
  maxItems: MOST_YOMI_LINES,
  description:
    "Japanese speech for a named vrm. Give speaker, at (start seconds), words [{text, reading}] and accent. Use contextual kana (particles わ・え・お) and separate punctuation with empty reading. Alternatively give speaker, at and ys alone. No dialogue in script. The speech service receives only words and accent or ys. The browser synthesizes on Sound. Keep each line within 80 characters and 12 seconds, 40 seconds total.",
  items: {
    type: "object",
    properties: {
      voice: {
        type: "string",
        enum: JAPANESE_VOICES,
        description:
          "Japanese Chibi voice for this line. Repeat the same voice for a speaker. Defaults to the character preset or saya.",
      },
      speaker: { type: "string", maxLength: MOST_YOMI_SPEAKER },
      at: { type: "number", minimum: 0, maximum: MOST_YOMI_AT },
      accent: {
        type: "string",
        minLength: 3,
        maxLength: 1024,
        description:
          "Space-separated phrases in order excluding punctuation, e.g. 明日は:3 休みです:0. 0 is level, otherwise the one-based mora of the fall. Use numeric accents for Chibi. H/L/U/D and lowercase variants select Kokoro. Never split a word or cross punctuation.",
      },
      ys: {
        type: "string",
        minLength: 1,
        maxLength: 4096,
        description:
          "Instead of words and accent, inline Japanese YomiScript with phrase and text tags, e.g. ja /<a:3>aɕita<t:明日> wa<t:は> <a:0>jasɯmi<t:休み> desɯ<t:です。> ↘/",
      },
      words: {
        type: "array",
        minItems: 1,
        maxItems: MOST_YOMI_WORDS,
        items: {
          type: "object",
          properties: {
            text: { type: "string", maxLength: WORD_TEXT },
            reading: { type: "string", maxLength: WORD_READING },
          },
          required: ["text", "reading"],
          additionalProperties: false,
        },
      },
    },
    required: ["speaker", "at"],
    oneOf: [{ required: ["words"] }, { required: ["ys"] }],
    not: { required: ["ys", "accent"] },
    additionalProperties: false,
  },
};

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const only = (value: Record<string, unknown>, keys: string[]): boolean =>
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));

/** What could end a quoted string in a script, or is not text. */
const UNQUOTABLE = /["\\\p{Cc}\p{Cs}\u2028\u2029]/u;
const quotable = (value: unknown, most: number): value is string =>
  typeof value === "string" && value.length <= most && !UNQUOTABLE.test(value);

const KANA = /^[ぁ-ゖァ-ヺー]+$/;
const MARKS = /^[\p{P}\s]+$/u;

function wordIn(value: unknown): YomiWord | undefined {
  if (!record(value) || !only(value, ["text", "reading"])) return undefined;
  const { text, reading } = value;
  if (!quotable(text, WORD_TEXT) || text === "") return undefined;
  if (!quotable(reading, WORD_READING)) return undefined;
  if (reading === "" ? !MARKS.test(text) : !KANA.test(reading))
    return undefined;
  return { text, reading };
}

const textOf = (words: YomiWord[]): string =>
  words.map((word) => word.text).join("");
/** How the line is said, with its punctuation where it has no reading. */
const readingOf = (words: YomiWord[]): string =>
  words.map((word) => word.reading || word.text).join("");

/** The words of one line, or nothing. */
export function wordsIn(value: unknown): YomiWord[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > MOST_YOMI_WORDS)
    return undefined;
  const words = value.flatMap((word) => wordIn(word) ?? []);
  return words.length === value.length &&
    words.some((word) => word.reading) &&
    textOf(words).length <= MOST_YOMI_TEXT &&
    readingOf(words).length <= MOST_YOMI_READING
    ? words
    : undefined;
}

export function spokenIn(value: unknown): YomiSpoken | undefined {
  if (!record(value)) return undefined;
  const { ys, accent } = value;
  if (
    only(value, ["ys"]) &&
    quotable(ys, 4096) &&
    ys.startsWith("ja /<a:") &&
    ys.endsWith("/")
  )
    return { ys };
  const words = wordsIn(value.words);
  if (!words) return undefined;
  if (only(value, ["words"])) return { words };
  if (
    !only(value, ["words", "accent"]) ||
    !quotable(accent, 1024) ||
    !/^[^\s:]+:(?:0|[1-9]\d*)[NHLUDhlud]?(?: +[^\s:]+:(?:0|[1-9]\d*)[NHLUDhlud]?)*$/u.test(
      accent,
    )
  )
    return undefined;
  return { words, accent };
}

function lineIn(value: unknown): YomiLine | undefined {
  if (!record(value)) return undefined;
  const { speaker, at, voice, ...speech } = value;
  if (voice !== undefined && !isJapaneseVoice(voice)) return undefined;
  if (!quotable(speaker, MOST_YOMI_SPEAKER) || !speaker.trim())
    return undefined;
  if (typeof at !== "number" || !(at >= 0 && at <= MOST_YOMI_AT))
    return undefined;
  const spoken = spokenIn(speech);
  return spoken
    ? { speaker, at, ...(voice ? { voice } : {}), ...spoken }
    : undefined;
}

/** A call's `yomi`, or nothing: no field is defaulted and none ignored. */
export function yomiIn(value: unknown): YomiLine[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > MOST_YOMI_LINES)
    return undefined;
  const lines = value.flatMap((line) => lineIn(line) ?? []);
  return lines.length === value.length ? lines : undefined;
}

// For a host whose copy of the tool has no `yomi` argument (older ChatGPT shows
// only `title` and `script`): the same array, as a comment on the first line.
const DIRECTIVE = /^\/\/ @yomi(?=\s|$)/;

export type InlineYomi =
  { lines: YomiLine[]; script: string } | { refused: string };

/** The `// @yomi` line of a script: nothing when it has none. With one, its
 *  lines and the script with that line left blank (so the other lines keep
 *  their numbers), or why it cannot be taken. */
export function inlineYomi(script: unknown): InlineYomi | undefined {
  if (typeof script !== "string" || !script.includes("// @yomi"))
    return undefined;
  // (The line breaks are kept, at the odd places.)
  const parts = script.split(/(\r\n|\r|\n)/);
  const found = parts.flatMap((part, at) =>
    DIRECTIVE.test(part.trim()) ? [at] : [],
  );
  const [at] = found;
  if (at === undefined) return undefined;
  if (found.length > 1)
    return { refused: "the script has more than one `// @yomi` line." };
  if (parts.slice(0, at).some((part) => part.trim()))
    return {
      refused:
        "`// @yomi` must be the first line of the script that is not blank.",
    };
  let value: unknown;
  try {
    value = JSON.parse(String(parts[at]).trim().replace(DIRECTIVE, ""));
  } catch {
    value = undefined;
  }
  const lines = yomiIn(value);
  if (!lines)
    return {
      refused:
        "the `// @yomi` line is not `// @yomi ` and then, on that one line, the JSON array `yomi` takes (1 to 10 short lines, each { speaker, at, words: [{ text, reading }], accent } or { speaker, at, ys }, a reading in kana or empty for punctuation, no quotes or backslashes).",
    };
  parts[at] = "";
  return { lines, script: parts.join("") };
}

const speaks = (node: unknown): boolean =>
  typeof node === "object" &&
  node !== null &&
  ((node as { type?: unknown }).type === "dialogue" ||
    Object.values(node).some(speaks));

/** Whether a script that parses has a `dialogue` anywhere in it. */
export const hasDialogue = (script: string): boolean =>
  speaks(parseShapeScript(script));

/** A line's sound as it is written in the script, and how long it lasts. Only
 *  what was validated is written. */
function soundIn(sound: unknown): { written: string; seconds: number } {
  if (typeof sound === "string") {
    // (Strict base64 within a line's most: nothing else can be written.)
    const seconds = decodeLineAudio(sound).length / LINE_AUDIO_RATE;
    return { written: `audio "${sound}"`, seconds };
  }
  const plan = validateYomiPlan(sound);
  if (plan.version === 2) return { written: `yomi "${plan.ys}"`, seconds: 0 };
  return {
    written: `yomi "${plan.ys}" ids "${plan.ids.join(" ")}" steps "${plan.steps.join(" ")}"`,
    seconds: yomiPlanSeconds(plan) ?? 0,
  };
}

/** The script with the lines and their speech above it. Throws when what was
 *  answered is not a plan or a recording for each line. */
export function spokenScript(
  script: string,
  lines: YomiLine[],
  sounds: unknown,
): string {
  if (!Array.isArray(sounds) || sounds.length !== lines.length)
    throw new Error("not a sound for each line");
  let seconds = 0;
  const written = lines.map((line, index) => {
    const { speaker, at } = line;
    const result: unknown = sounds[index];
    const sound = soundIn(result);
    if (line.voice) {
      if (
        !isJapaneseVoice(line.voice) ||
        !record(result) ||
        result.version !== 2
      )
        throw new Error("voice needs an untimed Japanese speech plan");
      sound.written += ` voice "${line.voice}"`;
    }
    let text, reading;
    if ("words" in line) {
      text = textOf(line.words);
      reading = readingOf(line.words);
    } else {
      if (
        !record(result) ||
        result.version !== 2 ||
        !quotable(result.text, MOST_YOMI_TEXT) ||
        !result.text.trim() ||
        !quotable(result.reading, MOST_YOMI_READING) ||
        !result.reading.trim()
      )
        throw new Error("missing Japanese text or reading");
      text = result.text;
      reading = result.reading;
    }
    seconds += sound.seconds;
    return `    line "${speaker}" at ${at.toFixed(3)} "${text}" reading "${reading}" ${sound.written}`;
  });
  if (seconds > MAX_DIALOGUE_AUDIO_SECONDS)
    throw new Error("the lines are too long together");
  return ["dialogue {", ...written, "}", script].join("\n");
}

/** A script as the assistant may read it: long recordings left out. */
export const withoutRecordings = (script: string): string =>
  script.replace(
    /\baudio(\s+)"[A-Za-z0-9+/=]{1000,}"/g,
    "/* recording omitted */",
  );

/** The private renderer's `/yomi`, behind a service that adds its token and
 *  its address. */
export const serviceYomiHost =
  (service: { fetch: (request: Request) => Promise<Response> }): YomiHost =>
  async (lines) => {
    const answered = await service.fetch(
      new Request("https://renderer.invalid/yomi", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lines }),
        signal: AbortSignal.timeout(SERVICE_MILLISECONDS),
      }),
    );
    if (!answered.ok)
      throw new Error(`the speech service answered ${answered.status}`);
    const { audio } = (await answered.json()) as { audio?: unknown };
    if (
      !Array.isArray(audio) ||
      audio.length !== lines.length ||
      !audio.every((one) => typeof one === "string")
    )
      throw new Error("the speech service answered no recordings");
    return audio as string[];
  };
