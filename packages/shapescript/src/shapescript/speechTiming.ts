// Timing belongs to one decoded take and expires with the cached audio.
type Word = { text: string; start: number; end: number };
const takes = new WeakMap<Uint8Array, Word[]>();

export function keepSpeechTiming(audio: Uint8Array, words: unknown): void {
  if (!Array.isArray(words) || words.length > 510) return;
  let last = 0;
  const checked: Word[] = [];
  for (const word of words as Word[]) {
    if (
      !word ||
      typeof word.text !== "string" ||
      !word.text ||
      !Number.isFinite(word.start) ||
      !Number.isFinite(word.end) ||
      word.start < last ||
      word.end <= word.start ||
      word.end > 12
    )
      return;
    checked.push(word);
    last = word.end;
  }
  takes.set(audio, checked);
}

type Line = {
  text: string;
  start: number;
  end: number;
  audio?: Uint8Array | undefined;
};
// Match the nth literal occurrence within a single speaker. For a partial
// word the cue starts at its first mora. Before Sound, estimate by text.
export function speechCue(
  lines: readonly Line[],
  phrase: string,
  nth: number,
): number | undefined {
  if (!phrase) return;
  for (const line of lines) {
    let from = 0;
    while (from < line.text.length) {
      const at = line.text.indexOf(phrase, from);
      if (at < 0) break;
      from = at + phrase.length;
      if (--nth > 0) continue;
      const words = line.audio && takes.get(line.audio);
      if (words?.length && words.map((w) => w.text).join("") === line.text) {
        let cursor = 0;
        for (const word of words) {
          cursor += word.text.length;
          if (cursor > at) return line.start + word.start;
        }
      }
      return line.start + ((line.end - line.start) * at) / line.text.length;
    }
  }
  return undefined;
}

/** Short Japanese captions. Break at pauses, then at word boundaries.
 * Without a decoded take, distribute the same text over the line duration. */
export function captionAtTime(line: Line, time: number): string {
  if (line.text.length <= 18 || !/[ぁ-ヿ一-龯]/u.test(line.text))
    return line.text;
  const words = line.audio && takes.get(line.audio);
  const timed =
    words?.length && words.map((w) => w.text).join("") === line.text;
  const parts = timed
    ? words
    : Array.from(line.text, (text) => ({ text, start: 0 }));
  let text = "",
    offset = 0;
  for (const part of parts) {
    if (
      text &&
      !/^[、。！？）」』]/u.test(part.text) &&
      (text.length + part.text.length > 18 ||
        /[。！？]$/u.test(text) ||
        (text.length >= 7 && text.endsWith("、")))
    ) {
      const start = timed
        ? part.start
        : ((line.end - line.start) * offset) / line.text.length;
      if (time < line.start + start) break;
      text = "";
    }
    text += part.text;
    offset += part.text.length;
  }
  return text;
}
