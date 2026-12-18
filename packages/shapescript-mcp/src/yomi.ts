// Japanese speech for `present_shapescript`'s `yomi`, where the deployment has
// a speech host (`McpEnv.yomi`): what a call may ask for, how its speech
// plans (or recordings) are written into the script, and the client of the
// private renderer's `/yomi`. They go into the script and the view, not into
// what a showing tells the assistant.

import {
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
export type YomiLine = { speaker: string; at: number; words: YomiWord[] };
export type YomiSpoken = Pick<YomiLine, "words">;
/** Says each line, one answer for each, in order: a compact speech plan, which
 *  the view makes into sound, or (as before) the sound itself as a `dialogue`
 *  line's `audio` text (`encodeLineAudio`: 16 kHz mono µ-law in base64). It
 *  throws when any line cannot be said. */
export type YomiHost = (lines: YomiSpoken[]) => Promise<string[] | YomiPlan[]>;

export const MOST_YOMI_LINES = 3;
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
  description: `Optional: Japanese lines to be said aloud in a synthesized voice (YomiScript), each { speaker, at, words }. \`speaker\` is the \`name\` of the \`vrm\` that says it, \`at\` the seconds it starts at, and \`words\` the line cut into words, each { text, reading }: \`text\` as it is written and \`reading\` how it is said, in kana ("" for punctuation). The server writes the \`dialogue\` with the speech itself (a compact \`yomi\` \`ids\` \`steps\` plan the view turns into sound, or a recording), so \`script\` must have no \`dialogue\` block. The words are sent to a speech service. A line is at most ${MOST_YOMI_TEXT} characters and 12 seconds: keep lines short (where the server writes recordings, all of them together only about 9 seconds). Sound is off until the user presses the view's sound button, and a plan's sound is made then.`,
  items: {
    type: "object",
    properties: {
      speaker: { type: "string", maxLength: MOST_YOMI_SPEAKER },
      at: { type: "number", minimum: 0, maximum: MOST_YOMI_AT },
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
    required: ["speaker", "at", "words"],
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

function lineIn(value: unknown): YomiLine | undefined {
  if (!record(value) || !only(value, ["speaker", "at", "words"]))
    return undefined;
  const { speaker, at } = value;
  if (!quotable(speaker, MOST_YOMI_SPEAKER) || !speaker.trim())
    return undefined;
  if (typeof at !== "number" || !(at >= 0 && at <= MOST_YOMI_AT))
    return undefined;
  const words = wordsIn(value.words);
  return words ? { speaker, at, words } : undefined;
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
        "the `// @yomi` line is not `// @yomi ` and then, on that one line, the JSON array `yomi` takes (1 to 3 short lines, each { speaker, at, words: [{ text, reading }] }, a reading in kana or empty for punctuation, no quotes or backslashes).",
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
  return {
    written: `yomi "${plan.ys}" ids "${plan.ids.join(" ")}" steps "${plan.steps.join(" ")}"`,
    seconds: yomiPlanSeconds(plan),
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
  const written = lines.map(({ speaker, at, words }, index) => {
    const sound = soundIn(sounds[index]);
    seconds += sound.seconds;
    return `    line "${speaker}" at ${at.toFixed(3)} "${textOf(words)}" reading "${readingOf(words)}" ${sound.written}`;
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
