// The device's own voice for a `speech device` dialogue's lines that have no
// recorded `audio`: the page's speech synthesis, with a voice that runs on
// the device (`localService`) and never one over the network, so no line's
// words leave it. Opt-in twice over: the script asks for it, and nothing is
// said until the viewer's sound button is pressed.
//
// A line is said when the music clock passes its start while the model plays
// (`at`); a play, a seek or a round again from the middle of a line does not
// start it halfway (its caption is shown). A pause, a seek, a hidden page, a
// sound turned off and `dispose` stop what this said, and only that: speech
// another page or app started is never cancelled, and while it talks a line
// is not said (its caption is). Where nothing can be said (no synthesis, no
// voice on the device for the line's language), `note` says so and the lines
// are captions only.
import type { DialogueLineInfo, ScriptDialogue } from "../shapescript/dialogue";

/** What a page's `speechSynthesis` is to this. */
export interface SpeechSynth {
  readonly speaking: boolean;
  readonly pending: boolean;
  speak(utterance: SpeechUtterance): void;
  cancel(): void;
  getVoices(): readonly SpeechVoice[];
  addEventListener?(type: "voiceschanged", listener: () => void): void;
  removeEventListener?(type: "voiceschanged", listener: () => void): void;
}
export interface SpeechVoice {
  readonly name: string;
  readonly lang: string;
  readonly localService: boolean;
  readonly default: boolean;
}
/** What a `SpeechSynthesisUtterance` is to this. */
export interface SpeechUtterance {
  text: string;
  lang: string;
  voice: SpeechVoice | null;
  rate: number;
  volume: number;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

export interface LineSpeechOptions {
  /** The page's synthesis; none where it has none. */
  synth?: SpeechSynth | null;
  /** Makes an utterance of a text. */
  utterance?: (text: string) => SpeechUtterance;
  /** Told when `note` changes. */
  onChange?: () => void;
}

export interface LineSpeech {
  /** What the viewer says of the device's voice: "" when it has nothing to
   *  say (no line is the device's). */
  readonly note: string;
  /** The lines the model now drawn has, or none. Stops what was said. */
  attach(dialogue: ScriptDialogue | undefined, duration: number): void;
  /** Time begins to pass from `time`: no line already begun is said. */
  from(time: number): void;
  /** The time it now is (seconds, round again past the end): says each
   *  line of the device's whose start was passed since the last. */
  at(time: number): void;
  /** Stops what this said, and only that. */
  stop(): void;
  dispose(): void;
}

/** A voice on the device for `lang`: its default where it is one, else the
 *  first. Never one that is not `localService`. */
export function deviceVoice(
  voices: readonly SpeechVoice[],
  lang: string,
): SpeechVoice | undefined {
  const fits = voices.filter(
    (voice) =>
      voice.localService === true &&
      voice.lang.toLowerCase().replace("_", "-").split("-")[0] === lang,
  );
  return fits.find((voice) => voice.default) ?? fits[0];
}

export function createLineSpeech(options: LineSpeechOptions = {}): LineSpeech {
  const g = globalThis as {
    speechSynthesis?: SpeechSynth;
    SpeechSynthesisUtterance?: new (text: string) => SpeechUtterance;
  };
  const synth =
    options.synth === undefined ? (g.speechSynthesis ?? null) : options.synth;
  const Utterance = g.SpeechSynthesisUtterance;
  const utterance =
    options.utterance ??
    (Utterance ? (text: string) => new Utterance(text) : undefined);
  let lines: DialogueLineInfo[] = [];
  let duration = 0;
  let cursor: number | undefined;
  /** What this said that has not ended. */
  const mine = new Set<SpeechUtterance>();
  let note = "";
  let skipped = "";
  let disposed = false;

  const tell = (next: string): void => {
    if (next === note) return;
    note = next;
    if (!disposed) options.onChange?.();
  };
  /** The note for the lines now, before anything is said. */
  const plain = (): string => {
    if (lines.length === 0) return "";
    if (!synth || !utterance)
      return "This browser has no speech synthesis: the lines are captions only.";
    const langs = [...new Set(lines.map((line) => line.lang))];
    const voices = synth.getVoices();
    const found = langs.map(
      (lang) => [lang, deviceVoice(voices, lang)] as const,
    );
    const missing = found.filter(([, voice]) => !voice).map(([lang]) => lang);
    const used = found.flatMap(([lang, voice]) =>
      voice ? [`${voice.name} (${lang})`] : [],
    );
    const words = [
      used.length
        ? `Lines are said by this device's own voice: ${used.join(", ")}.`
        : "",
      missing.length
        ? `No voice on this device speaks ${missing.join(" or ")} (none over the network is used): ${used.length ? "those lines are" : "the lines are"} captions only.`
        : "",
      skipped,
    ];
    return words.filter(Boolean).join(" ");
  };
  const voicesChanged = (): void => tell(plain());
  synth?.addEventListener?.("voiceschanged", voicesChanged);

  const stop = (): void => {
    if (mine.size === 0) return;
    mine.clear();
    // (Only while what speaks is this page's: `say` speaks only when
    // nothing else is.)
    synth?.cancel();
  };

  const say = (line: DialogueLineInfo): void => {
    if (!synth || !utterance) return;
    const voice = deviceVoice(synth.getVoices(), line.lang);
    if (!voice) return;
    if (mine.size > 0) stop();
    else if (synth.speaking || synth.pending) {
      skipped = `Something else was speaking, so the line at ${line.start.toFixed(1)} s was shown as a caption only.`;
      tell(plain());
      return;
    }
    const spoken = utterance(line.text);
    spoken.voice = voice;
    spoken.lang = voice.lang;
    spoken.rate = 1;
    spoken.volume = 1;
    const done = (): void => {
      mine.delete(spoken);
    };
    spoken.onend = done;
    spoken.onerror = done;
    mine.add(spoken);
    synth.speak(spoken);
  };

  return {
    get note() {
      return note;
    },
    attach(dialogue, length) {
      stop();
      lines = (dialogue?.lines ?? []).filter((line) => line.voice === "device");
      duration = length;
      cursor = undefined;
      skipped = "";
      tell(plain());
    },
    from(time) {
      stop();
      cursor = time;
    },
    at(time) {
      if (cursor === undefined || lines.length === 0) {
        cursor = time;
        return;
      }
      const before = cursor;
      cursor = time;
      // (A start exactly where time began is said: a play from 0.)
      const passed = (start: number): boolean =>
        time >= before
          ? start >= before && start < time
          : start >= before || start < time;
      if (time === before) return;
      // Round again by most of the loop is a seek the clock made, not time.
      if (time < before && before - time < duration / 2) return;
      const due = lines.filter((line) => passed(line.start));
      const last = due[due.length - 1];
      if (last) say(last);
    },
    stop,
    dispose() {
      if (disposed) return;
      stop();
      synth?.removeEventListener?.("voiceschanged", voicesChanged);
      disposed = true;
      lines = [];
    },
  };
}
