// A `dialogue { line "lead" at bar 2 "こんにちは" … }`: what the characters
// say, when, and how their mouths move as they say it. Not upstream's: an
// extension of this package.
//
// Everything here is worked out from the script alone, the same at every
// build and in any order of seeks: a line's mouth shapes are keys of the
// `rig anime` face (`anime.ts`'s mouths), its caption is a function of the
// time, and its recorded sound (a line's `audio`, 16 kHz mono µ-law in
// base64) is decoded here, with its size checked before anything is
// allocated. What sounds in a page (the recorded lines mixed with the music,
// and the device's own voice for the others) is `../sound`'s; nothing here
// touches the DOM or makes a sound.

import { captionAtTime } from "./speechTiming";
import type { LinePlace, LineSoundInfo, LineVolume } from "./spatial";
import type { YomiPlan } from "./yomiPlan";

/** The mouth shapes a line moves through: `anime.ts`'s vowels, and `n`
 *  closed. */
export type LipMouth = "rest" | "n" | "a" | "i" | "u" | "e" | "o";

/** The most lines a dialogue has. */
export const MAX_DIALOGUE_LINES = 64;
/** The most characters a line's text, or its `reading` or `vowels`, has. */
export const MAX_LINE_TEXT = 240;
/** The longest a line lasts, in seconds (a `for`, or its estimate). */
export const MAX_LINE_SECONDS = 20;
/** The rate a line's `audio` is at: 16,000 samples a second, one channel,
 *  8-bit µ-law (G.711). */
export const LINE_AUDIO_RATE = 16_000;
/** The longest a line's `audio` is, in seconds, and the most of them in a
 *  script together. */
export const MAX_LINE_AUDIO_SECONDS = 12;
export const MAX_DIALOGUE_AUDIO_SECONDS = 40;
/** The most base64 characters a line's `audio` has: past it, the text is
 *  refused before it is read. */
export const MAX_LINE_AUDIO_TEXT =
  Math.ceil((MAX_LINE_AUDIO_SECONDS * LINE_AUDIO_RATE) / 3) * 4;
/** The fewest samples a line's `audio` has: a twentieth of a second. */
export const MIN_LINE_AUDIO_SAMPLES = LINE_AUDIO_RATE / 20;
/** The most mouth keys one speaker's lines make. */
export const MAX_LIP_KEYS = 400;
/** The shortest a mouth shape is held, in seconds: the face takes 0.05 to
 *  change from one to the next. */
export const MIN_MOUTH_SECONDS = 0.06;
/** How long a caption stays after its line ends, at most. */
export const CAPTION_HOLD = 0.5;
/** How far the music goes down while a line is said, by default. */
export const DEFAULT_DUCK = 0.35;

export type DialogueLang = "ja" | "en";
/** How a line is heard: its own recorded `audio`, the speech a page makes of
 *  its `yomi` plan, the device's voice (a `speech device` dialogue, where the
 *  page has one), or not (its caption only). */
export type DialogueVoice = "recorded" | "yomi" | "device" | "captions";

/** A line, as worked out. */
export interface DialogueLineInfo {
  speaker: string;
  /** The script's line it is written on. */
  line: number;
  /** Seconds of the model's timeline. */
  start: number;
  end: number;
  text: string;
  lang: DialogueLang;
  voice: DialogueVoice;
  /** How its mouth shapes were worked out: from its recorded sound, from a
   *  `reading` or `vowels`, from the text, or not at all (no face). */
  lips: "audio" | "reading" | "vowels" | "text" | "none";
  /** How many mouth keys it made on its speaker's face. */
  mouths: number;
  /** Its `sound at "name"`: the part of the model its recording is heard
   *  from, by the script's camera (`./spatial`). Absent for a line heard in
   *  the middle, as every line was before there was one. */
  sound?: LineSoundInfo;
  /** Its `volume` keys, in seconds from its start. Absent for none. */
  volume?: LineVolume;
}

/** What a script's `dialogue` came to: `sceneInfoOf(model).dialogue`. */
export interface ScriptDialogue {
  line?: number;
  lines: DialogueLineInfo[];
  /** The music's level while a line is said (0 to 1). */
  duck: number;
  /** Whether the lines with no `audio` are said by the device's own voice. */
  speech: "device" | "none";
}

/** A line's recorded sound, as µ-law bytes: kept out of the info, which is
 *  told as JSON. */
const LINE_AUDIO = new WeakMap<DialogueLineInfo, Uint8Array>();

/** The recorded sound of a line, as µ-law bytes at `LINE_AUDIO_RATE`; none
 *  for a line with no `audio`. */
export function lineAudioOf(line: DialogueLineInfo): Uint8Array | undefined {
  return LINE_AUDIO.get(line);
}

/** Keeps `bytes` as `line`'s recorded sound. */
export function keepLineAudio(line: DialogueLineInfo, bytes: Uint8Array): void {
  LINE_AUDIO.set(line, bytes);
}

/** A line's speech plan: kept out of the info, as its sound is. */
const LINE_YOMI = new WeakMap<DialogueLineInfo, YomiPlan>();

/** The speech plan of a line with `yomi`; none for any other. */
export function lineYomiOf(line: DialogueLineInfo): YomiPlan | undefined {
  return LINE_YOMI.get(line);
}

/** Keeps `plan` as `line`'s speech plan. */
export function keepLineYomi(line: DialogueLineInfo, plan: YomiPlan): void {
  LINE_YOMI.set(line, plan);
}

/** How a placed line's gains are read: kept out of the info, as its sound
 *  is (it reads the model). */
const LINE_PLACE = new WeakMap<DialogueLineInfo, () => LinePlace | undefined>();

/** The left and right gains of a line with `sound at`, over its time, read
 *  from the model the first time they are asked for; none for a line that is
 *  not placed, or whose script has no camera to hear it from. */
export function linePlaceOf(line: DialogueLineInfo): LinePlace | undefined {
  return LINE_PLACE.get(line)?.();
}

/** Keeps `read` as the way `line`'s gains are read. */
export function keepLinePlace(
  line: DialogueLineInfo,
  read: () => LinePlace | undefined,
): void {
  LINE_PLACE.set(line, read);
}

// ── µ-law and base64 ───────────────────────────────────────────────────────

/** Each µ-law byte as a sample, from -1 to 1 (G.711). */
export const MU_LAW_TABLE: Float32Array = (() => {
  const table = new Float32Array(256);
  for (let byte = 0; byte < 256; byte++) {
    const u = ~byte & 0xff;
    const exponent = (u >> 4) & 7;
    const magnitude = ((((u & 0x0f) << 3) + 0x84) << exponent) - 0x84;
    table[byte] = (u & 0x80 ? -magnitude : magnitude) / 32768;
  }
  return table;
})();

/** A sample from -1 to 1 as a µ-law byte (G.711). */
export function muLawByte(sample: number): number {
  const clipped = Math.max(
    -1,
    Math.min(1, Number.isFinite(sample) ? sample : 0),
  );
  let value = Math.round(clipped * 32767);
  const sign = value < 0 ? 0x80 : 0;
  if (sign) value = -value;
  value = Math.min(value, 32635) + 0x84;
  let exponent = 7;
  for (let mask = 0x4000; (value & mask) === 0 && exponent > 0; mask >>= 1)
    exponent--;
  const mantissa = (value >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

const BASE64 =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_VALUE: Int8Array = (() => {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < BASE64.length; i++) table[BASE64.charCodeAt(i)] = i;
  return table;
})();

/** Samples (-1 to 1, at `LINE_AUDIO_RATE`) as a line's `audio` text: µ-law
 *  bytes in base64. For authors and tests: a script's sound is made this way
 *  from any recording resampled to 16 kHz mono. */
export function encodeLineAudio(samples: ArrayLike<number>): string {
  let out = "";
  for (let i = 0; i < samples.length; i += 3) {
    const a = muLawByte(samples[i] as number);
    const b = i + 1 < samples.length ? muLawByte(samples[i + 1] as number) : 0;
    const c = i + 2 < samples.length ? muLawByte(samples[i + 2] as number) : 0;
    const n = (a << 16) | (b << 8) | c;
    out += BASE64[(n >> 18) & 63];
    out += BASE64[(n >> 12) & 63];
    out += i + 1 < samples.length ? BASE64[(n >> 6) & 63] : "=";
    out += i + 2 < samples.length ? BASE64[n & 63] : "=";
  }
  return out;
}

/** A line's `audio` text as µ-law bytes. Strict: standard base64 with its
 *  padding and nothing else (no spaces, no prefix), its length checked
 *  against `maxBytes` before anything is allocated. Throws why it is not. */
export function decodeLineAudio(
  text: string,
  maxBytes = MAX_LINE_AUDIO_SECONDS * LINE_AUDIO_RATE,
): Uint8Array {
  const most = Math.ceil(maxBytes / 3) * 4;
  if (typeof text !== "string" || text.length === 0)
    throw new Error("its `audio` is empty");
  if (text.length > most)
    throw new Error(
      `its \`audio\` is ${text.length} characters, past the most, ${most} (${MAX_LINE_AUDIO_SECONDS} s at ${LINE_AUDIO_RATE} Hz)`,
    );
  if (text.length % 4 !== 0)
    throw new Error(
      "its `audio` is not base64: its length is not a multiple of 4 (write it with its `=` padding, in one string with no spaces)",
    );
  let pad = 0;
  if (text.endsWith("==")) pad = 2;
  else if (text.endsWith("=")) pad = 1;
  const length = (text.length / 4) * 3 - pad;
  if (length > maxBytes)
    throw new Error(
      `its \`audio\` is ${length} bytes, past the most, ${maxBytes}`,
    );
  if (length < MIN_LINE_AUDIO_SAMPLES)
    throw new Error(
      `its \`audio\` is ${length} samples, and the fewest is ${MIN_LINE_AUDIO_SAMPLES} (a twentieth of a second at ${LINE_AUDIO_RATE} Hz)`,
    );
  const body = text.length - pad;
  for (let i = 0; i < body; i++) {
    const code = text.charCodeAt(i);
    if (code >= 128 || (BASE64_VALUE[code] as number) < 0)
      throw new Error(
        `its \`audio\` is not base64: \`${text[i]}\` at character ${i + 1}`,
      );
  }
  const bytes = new Uint8Array(length);
  let out = 0;
  for (let i = 0; i < text.length; i += 4) {
    const value = (at: number): number =>
      at < body ? (BASE64_VALUE[text.charCodeAt(at)] as number) : 0;
    const n =
      (value(i) << 18) |
      (value(i + 1) << 12) |
      (value(i + 2) << 6) |
      value(i + 3);
    if (out < length) bytes[out++] = (n >> 16) & 0xff;
    if (out < length) bytes[out++] = (n >> 8) & 0xff;
    if (out < length) bytes[out++] = n & 0xff;
  }
  return bytes;
}

// ── From text to mouth shapes ──────────────────────────────────────────────

/** A step of a line's mouth: a shape and how long it is held, before a line
 *  is fitted to its time. `pause` is a closed mouth between words. */
export interface LipCue {
  mouth: "a" | "i" | "u" | "e" | "o" | "n" | "pause";
  seconds: number;
}

const MORA = 0.13;
const SYLLABLE = 0.2;
const CLOSURE = 0.06;
const SMALL_PAUSE = 0.18;
const BIG_PAUSE = 0.32;

const KANA_VOWELS: Record<"a" | "i" | "u" | "e" | "o", string> = {
  a: "あかさたなはまやらわがざだばぱ",
  i: "いきしちにひみりぎじぢびぴゐ",
  u: "うくすつぬふむゆるぐずづぶぷゔ",
  e: "えけせてねへめれげぜでべぺゑ",
  o: "おこそとのほもよろをごぞどぼぽ",
};
const SMALL_KANA: Record<string, "a" | "i" | "u" | "e" | "o"> = {
  ぁ: "a",
  ぃ: "i",
  ぅ: "u",
  ぇ: "e",
  ぉ: "o",
  ゃ: "a",
  ゅ: "u",
  ょ: "o",
  ゎ: "a",
};
const KANA_OF = new Map<string, LipCue["mouth"]>();
for (const [vowel, kana] of Object.entries(KANA_VOWELS))
  for (const each of kana) KANA_OF.set(each, vowel as LipCue["mouth"]);

/** Katakana as hiragana; anything else as it is. */
const hiragana = (char: string): string => {
  const code = char.charCodeAt(0);
  return code >= 0x30a1 && code <= 0x30f6
    ? String.fromCharCode(code - 0x60)
    : char;
};

const isKana = (char: string): boolean => /[ぁ-ゟ゠-ヿ]/.test(char);
const isKanji = (char: string): boolean => /[㐀-䶿一-鿿豈-﫿]/.test(char);

/** Whether a text is Japanese: any kana or kanji in it. */
export function textLang(text: string): DialogueLang {
  for (const char of text) if (isKana(char) || isKanji(char)) return "ja";
  return "en";
}

/** An English word's syllables as mouth shapes, by simple rules: each group
 *  of vowel letters is a syllable, its shape from its letters, a silent
 *  final `e` dropped, and the lips shut a moment before a group that follows
 *  an `m`, `b` or `p`. */
function englishWord(word: string, out: LipCue[]): void {
  let letters = word.toLowerCase().replace(/[^a-z]/g, "");
  if (letters === "") {
    // Digits and the like: a syllable each, as near as can be said.
    for (const char of word)
      if (/[0-9]/.test(char)) out.push({ mouth: "a", seconds: SYLLABLE });
    return;
  }
  if (/[^aeiouy]e$/.test(letters) && /[aeiouy]/.test(letters.slice(0, -1)))
    letters = letters.slice(0, -1);
  const groups = [...letters.matchAll(/[aeiouy]+/g)];
  if (groups.length === 0) {
    // "hmm", "shh": the lips together.
    out.push({ mouth: "n", seconds: SYLLABLE });
    return;
  }
  for (const group of groups) {
    const before = letters[(group.index ?? 0) - 1];
    if (before === "m" || before === "b" || before === "p")
      out.push({ mouth: "n", seconds: CLOSURE });
    // A `y` before a vowel is a consonant ("you", "yes"); a group that ends
    // the word in `ou`, `ew` or `oo` is an "oo" ("you", "new", "too").
    let g = group[0];
    if (g.length > 1 && g.startsWith("y")) g = g.slice(1);
    const last = (group.index ?? 0) + group[0].length === letters.length;
    if (last && /^(ou|ew|oo)$/.test(g)) {
      out.push({ mouth: "u", seconds: SYLLABLE });
      continue;
    }
    const mouth: LipCue["mouth"] =
      g === "y" && group.index === 0
        ? "i"
        : /^(ee|ea|ie|i|y|ey$)/.test(g)
          ? "i"
          : /^(oo|ew|ue|u)/.test(g)
            ? g.startsWith("u") && g.length === 1
              ? "a"
              : "u"
            : /^(ai|ay|ei|e)/.test(g)
              ? "e"
              : /^(ou|ow|au|aw|o)/.test(g)
                ? "o"
                : "a";
    out.push({ mouth, seconds: SYLLABLE });
  }
}

/** The mouth shapes of a text, each with how long it is held when said at
 *  an easy pace: kana a mora each, kanji (whose reading is not known here)
 *  two, English words by `englishWord`, and a pause at each mark. `unread`
 *  says how many kanji were guessed at. */
export function lipCues(text: string): { cues: LipCue[]; unread: number } {
  const cues: LipCue[] = [];
  let unread = 0;
  let word = "";
  const flush = (): void => {
    if (word) englishWord(word, cues);
    word = "";
  };
  const last = (): LipCue | undefined => cues[cues.length - 1];
  for (const raw of text) {
    const char = hiragana(raw);
    if (/[A-Za-z0-9']/.test(char)) {
      word += char;
      continue;
    }
    flush();
    const kana = KANA_OF.get(char);
    if (kana) cues.push({ mouth: kana, seconds: MORA });
    else if (SMALL_KANA[char]) {
      const before = last();
      // (It changes the mora before it: き + ゃ is one mora, "kya".)
      if (before && before.mouth !== "pause" && before.mouth !== "n")
        before.mouth = SMALL_KANA[char] as LipCue["mouth"];
      else
        cues.push({
          mouth: SMALL_KANA[char] as LipCue["mouth"],
          seconds: MORA,
        });
    } else if (char === "ん") cues.push({ mouth: "n", seconds: MORA * 0.85 });
    else if (char === "っ") cues.push({ mouth: "n", seconds: MORA * 0.7 });
    else if (char === "ー" || char === "〜" || char === "~") {
      const before = last();
      if (before) cues.push({ mouth: before.mouth, seconds: MORA });
    } else if (isKanji(char)) {
      unread++;
      cues.push({ mouth: "a", seconds: MORA }, { mouth: "u", seconds: MORA });
    } else if (/[、,，・;:]/.test(char))
      cues.push({ mouth: "pause", seconds: SMALL_PAUSE });
    else if (/[。.!?！？…]/.test(char))
      cues.push({ mouth: "pause", seconds: BIG_PAUSE });
  }
  flush();
  // No pause at either end: the line begins and ends with its sounds.
  while (cues[0]?.mouth === "pause") cues.shift();
  while (cues[cues.length - 1]?.mouth === "pause") cues.pop();
  return { cues, unread };
}

/** A line's `vowels "a i u - o n"` as its mouth shapes: a vowel, `n` (lips
 *  shut) or `-` (a pause) a word, each a mora long. Throws on anything
 *  else. */
export function vowelCues(text: string): LipCue[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) throw new Error("its `vowels` has none");
  return words.map((word) => {
    const lower = word.toLowerCase();
    if (lower === "-") return { mouth: "pause", seconds: SMALL_PAUSE };
    if (!/^[aiueon]$/.test(lower))
      throw new Error(
        `its \`vowels\` are each a, i, u, e, o, n (lips shut) or - (a pause), with spaces between, not \`${word}\``,
      );
    return { mouth: lower as LipCue["mouth"], seconds: MORA };
  });
}

/** How long cues take at their easy pace. */
export const cueSeconds = (cues: readonly LipCue[]): number =>
  cues.reduce((sum, cue) => sum + cue.seconds, 0);

/** A mouth key on a face, in seconds of the model's timeline. */
export interface MouthKey {
  time: number;
  name: LipMouth;
}

/** Keys of one shape after another, none closer than `MIN_MOUTH_SECONDS`
 *  (a later key that would be is dropped) and no two of the same shape in a
 *  row. */
function tidy(keys: MouthKey[]): MouthKey[] {
  const out: MouthKey[] = [];
  for (const key of keys) {
    const before = out[out.length - 1];
    if (before && key.time - before.time < MIN_MOUTH_SECONDS - 1e-9) {
      // Too soon after the one before: a shut mouth there gives way to the
      // shape after it (as a recording's first sound at its very start);
      // any other is kept, and this one dropped.
      if (before.name === "n" && key.name !== "n") {
        before.name = key.name;
        const again = out[out.length - 2];
        if (again && again.name === before.name) out.pop();
      }
      continue;
    }
    if (before && before.name === key.name) continue;
    out.push({ ...key });
  }
  return out;
}

/** The mouth keys of a line said from `start` to `end` with `cues`, spread
 *  over its time in proportion to their easy pace, closed at each pause. The
 *  last key is the line's end, shut (`n`): what the face was doing before
 *  comes back after it (`mouthsWithLines`). */
export function cueKeys(
  cues: readonly LipCue[],
  start: number,
  end: number,
): MouthKey[] {
  const total = cueSeconds(cues);
  if (!(total > 0) || !(end > start)) return [];
  const scale = (end - start) / total;
  const keys: MouthKey[] = [];
  let t = start;
  for (const cue of cues) {
    keys.push({ time: t, name: cue.mouth === "pause" ? "n" : cue.mouth });
    t += cue.seconds * scale;
  }
  return tidy(keys).filter((key) => key.time < end - MIN_MOUTH_SECONDS / 2);
}

/** How loud a recording is, a value every `step` seconds: the root mean
 *  square of the samples in each. */
export function loudness(bytes: Uint8Array, step = 0.01): Float32Array {
  const size = Math.max(1, Math.round(step * LINE_AUDIO_RATE));
  const out = new Float32Array(Math.ceil(bytes.length / size));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    let n = 0;
    for (let j = i * size; j < Math.min(bytes.length, (i + 1) * size); j++) {
      const s = MU_LAW_TABLE[bytes[j] as number] as number;
      sum += s * s;
      n++;
    }
    out[i] = n > 0 ? Math.sqrt(sum / n) : 0;
  }
  return out;
}

/** The parts of a recording in which something is said, in seconds from its
 *  start: louder than a sixth of its loudest moment (and than a quiet
 *  floor), each at least 0.05 s, and gaps shorter than 0.07 s closed. */
export function voicedSpans(bytes: Uint8Array): [number, number][] {
  const step = 0.01;
  const levels = loudness(bytes, step);
  let peak = 0;
  for (const level of levels) peak = Math.max(peak, level);
  const open = Math.max(0.012, peak / 6);
  const close = open * 0.7;
  const spans: [number, number][] = [];
  let from: number | undefined;
  levels.forEach((level, i) => {
    if (from === undefined && level >= open) from = i;
    else if (from !== undefined && level < close) {
      spans.push([from * step, i * step]);
      from = undefined;
    }
  });
  if (from !== undefined) spans.push([from * step, levels.length * step]);
  const merged: [number, number][] = [];
  for (const span of spans) {
    const before = merged[merged.length - 1];
    if (before && span[0] - before[1] < 0.07) before[1] = span[1];
    else merged.push([span[0], span[1]]);
  }
  return merged.filter(([a, b]) => b - a >= 0.05);
}

/** The mouth keys of a recorded line that begins at `start`: open only where
 *  the recording is voiced (`voicedSpans`) and shut (`n`) in its silences,
 *  the shapes of `cues` (its text's, reading's or vowels') spread over the
 *  voiced time in their order. With no cues, a loud moment is `a`, a softer
 *  one `o`. */
export function audioKeys(
  bytes: Uint8Array,
  start: number,
  cues: readonly LipCue[],
): MouthKey[] {
  const spans = voicedSpans(bytes);
  const voiced = spans.reduce((sum, [a, b]) => sum + (b - a), 0);
  const length = bytes.length / LINE_AUDIO_RATE;
  const keys: MouthKey[] = [{ time: start, name: "n" }];
  if (!(voiced > 0)) return keys;
  let shapes = cues
    .filter((cue) => cue.mouth !== "pause")
    .map((cue) => cue.mouth as LipMouth);
  // No more shapes than the voiced time holds.
  const room = Math.max(1, Math.floor(voiced / (MIN_MOUTH_SECONDS * 1.4)));
  if (shapes.length > room)
    shapes = Array.from(
      { length: room },
      (_, i) => shapes[Math.floor((i * shapes.length) / room)] as LipMouth,
    );
  if (shapes.length === 0) {
    const levels = loudness(bytes, 0.01);
    let peak = 0;
    for (const level of levels) peak = Math.max(peak, level);
    const per = 0.15;
    for (const [a, b] of spans)
      for (let t = a; t < b - 0.02; t += per) {
        const i = Math.min(levels.length - 1, Math.floor((t + per / 2) / 0.01));
        shapes.push((levels[i] ?? 0) > peak * 0.55 ? "a" : "o");
      }
  }
  const each = voiced / shapes.length;
  let done = 0;
  let index = 0;
  for (const [a, b] of spans) {
    // The shapes whose share of the voiced time begins in this span.
    while (index < shapes.length && index * each < done + (b - a) - 1e-9) {
      const t = a + Math.max(0, index * each - done);
      keys.push({ time: start + t, name: shapes[index] as LipMouth });
      index++;
    }
    done += b - a;
    if (b < length - 1e-6) keys.push({ time: start + b, name: "n" });
  }
  return tidy(keys);
}

/** A face's own mouth keys with its lines' in their place: within a line,
 *  its keys alone; after it, the shape the face's own keys had there. */
export function mouthsWithLines(
  own: readonly MouthKey[],
  lines: readonly { start: number; end: number; keys: readonly MouthKey[] }[],
): MouthKey[] {
  const sorted = [...own].sort((a, b) => a.time - b.time);
  const inForce = (t: number): LipMouth => {
    let name: LipMouth = "rest";
    for (const key of sorted) if (key.time <= t + 1e-9) name = key.name;
    return name;
  };
  const inside = (t: number): boolean =>
    lines.some(({ start, end }) => t >= start - 1e-9 && t < end - 1e-9);
  const out: MouthKey[] = sorted.filter((key) => !inside(key.time));
  for (const line of lines) {
    out.push(...line.keys);
    if (!inside(line.end))
      out.push({ time: line.end, name: inForce(line.end) });
  }
  return out.sort((a, b) => a.time - b.time);
}

// ── Captions ───────────────────────────────────────────────────────────────

/** A caption shown at a time: who says it, and what. */
export interface Caption {
  speaker: string;
  text: string;
}

/** How long a line's caption is shown: from its start until a while after
 *  it ends (`CAPTION_HOLD`), or until its speaker's next line. */
export function captionSpan(
  dialogue: Pick<ScriptDialogue, "lines">,
  line: DialogueLineInfo,
): [number, number] {
  let until = line.end + CAPTION_HOLD;
  for (const other of dialogue.lines)
    if (
      other !== line &&
      other.speaker === line.speaker &&
      other.start >= line.start &&
      other.start < until
    )
      until = Math.max(line.end, other.start);
  return [line.start, until];
}

/** The captions shown at `time` (seconds), earliest line first: none
 *  between lines. A pure function of the time, so a seek shows the right
 *  one at once. */
export function captionsAt(
  dialogue: Pick<ScriptDialogue, "lines"> | undefined,
  time: number,
): Caption[] {
  if (!dialogue) return [];
  return dialogue.lines
    .filter((line) => {
      const [from, until] = captionSpan(dialogue, line);
      return time >= from - 1e-9 && time < until - 1e-9;
    })
    .map((line) => ({
      speaker: line.speaker,
      text: captionAtTime({ ...line, audio: lineAudioOf(line) }, time),
    }));
}

const vttTime = (seconds: number): string => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms / 60_000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  const pad = (n: number, w = 2): string => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms % 1000, 3)}`;
};
const vttText = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/-->/g, "--&gt;")
    .replace(/\r?\n/g, " ");

/** The captions as a WebVTT file: a cue a line, in the order they begin,
 *  each with its speaker as a voice (`<v name>`), over one round of the
 *  model's motion. */
export function dialogueVtt(dialogue: Pick<ScriptDialogue, "lines">): string {
  const cues = [...dialogue.lines]
    .sort((a, b) => a.start - b.start || a.line - b.line)
    .map((line, i) => {
      const [from, until] = captionSpan(dialogue, line);
      return `${i + 1}\n${vttTime(from)} --> ${vttTime(until)}\n<v ${vttText(line.speaker).replace(/\s+/g, " ")}>${vttText(line.text)}`;
    });
  return `WEBVTT\n\n${cues.join("\n\n")}${cues.length ? "\n" : ""}`;
}

/** The file type of `dialogueVtt`'s text, and its name's ending. */
export const VTT_MIME_TYPE = "text/vtt";
export const VTT_EXTENSION = ".vtt";

/** The spans the music is lowered over, each line's from a little before it
 *  to a little after (merged where they meet), in seconds. */
export function duckSpans(
  dialogue: Pick<ScriptDialogue, "lines">,
): [number, number][] {
  const spans = dialogue.lines
    .filter((line) => line.voice !== "captions")
    .map((line): [number, number] => [line.start - 0.1, line.end + 0.25])
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const span of spans) {
    const before = out[out.length - 1];
    if (before && span[0] <= before[1])
      before[1] = Math.max(before[1], span[1]);
    else out.push([span[0], span[1]]);
  }
  return out;
}

/** What a dialogue is, in a sentence: for the tool's answer. */
export function describeDialogue(dialogue: ScriptDialogue): string {
  const { lines } = dialogue;
  const speakers = [...new Set(lines.map((line) => line.speaker))];
  const count = (voice: DialogueVoice): number =>
    lines.filter((line) => line.voice === voice).length;
  const said = lines.reduce((sum, line) => sum + (line.end - line.start), 0);
  const mouths = lines.reduce((sum, line) => sum + line.mouths, 0);
  const parts = [
    count("recorded") ? `${count("recorded")} recorded` : "",
    count("yomi")
      ? `${count("yomi")} synthesized when the sound button is pressed`
      : "",
    count("device")
      ? `${count("device")} said by the device's own voice where it has one`
      : "",
    count("captions") ? `${count("captions")} captions only` : "",
  ].filter(Boolean);
  const placed = lines.filter((line) => line.sound).length;
  const levelled = lines.filter((line) => line.volume).length;
  const heard = [
    placed
      ? ` ${placed} heard from a part of the model by the script's camera.`
      : "",
    levelled ? ` ${levelled} with \`volume\` keys.` : "",
  ].join("");
  return `Dialogue: ${lines.length} line${lines.length === 1 ? "" : "s"} by ${speakers.map((name) => `"${name}"`).join(", ")} (${parts.join(", ")}), ${said.toFixed(1)} s said, ${mouths} mouth key${mouths === 1 ? "" : "s"}; captions in the viewers and as WebVTT.${heard}`;
}
