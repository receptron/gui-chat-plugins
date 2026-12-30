// The music, effects and voices of a model that moves, as both viewers play
// it: the plugin's View and the MCP view share this, as they share the
// playback. For a page alone: it needs Web Audio. The core (`.`) imports
// nothing from here, so a server has neither this nor the synthesizer.
//
// Silent until `turnOn`, which a viewer calls from a press of its sound
// button: a browser lets a page sound only from one, and a conversation must
// not play by itself. The synthesizer (JingleScript) is loaded and the score
// rendered then, once, in the page: everything in it is computed, and nothing
// is fetched for it.
//
// While it sounds, the sound is the clock: the playback reads its time from
// the part of the music being heard (`PlaybackClock`), so the two cannot drift
// apart, over any number of rounds. Wherever it cannot sound (muted, a hidden
// page, an audio device taken away) the playback goes on by the viewer's
// frames, and the sound joins it again where it then is.
//
// A model's lines (`dialogue`) are part of the same sound: each recorded
// line's `audio` is mixed into the one buffer with the music, which goes down
// under every line (./mix), so the lines keep the clock too. The lines of a
// `speech device` dialogue that have no `audio` are said by the device's own
// voice as the clock passes them (./speech).
import type { ModelPlayback, PlaybackClock } from "../display/playback";
import {
  keepLineAudio,
  lineAudioOf,
  lineYomiOf,
  type ScriptDialogue,
} from "../shapescript/dialogue";
import type { SoundEvent } from "../shapescript/soundEvent";
import type { JingleScore } from "../shapescript/jingle";
import { yomiPlanKey } from "../shapescript/yomiPlan";
import { createYomiVoices, type YomiVoiceOptions } from "./yomi";
import { hasModelSound, mixModelAudio, renderEffects } from "./mix";
import {
  createLineSpeech,
  type SpeechSynth,
  type SpeechUtterance,
} from "./speech";

export {
  DUCK_RAMP,
  MIX_RATE,
  VOICE_GAIN,
  duckLevel,
  encodeWav,
  hasModelSound,
  mixModelAudio,
  renderModelAudio,
  type MixInput,
  type MixedSound,
} from "./mix";
export {
  createYomiVoices,
  YOMI_WORKER_URL,
  type YomiVoiceOptions,
  type YomiVoices,
  type YomiWorker,
} from "./yomi";
export {
  createLineSpeech,
  deviceVoice,
  type LineSpeech,
  type LineSpeechOptions,
  type SpeechSynth,
  type SpeechUtterance,
  type SpeechVoice,
} from "./speech";

/** `preparing` while the music is being rendered; `failed` where it could not
 *  be (`problem` says why). The model plays in all of them. */
export type SoundState = "off" | "preparing" | "on" | "failed";

/** A score as sound: left and right. */
export interface RenderedJingle {
  audio: readonly [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
  sampleRate: number;
}

export interface ModelSoundOptions {
  /** Told after every change of `state`. */
  onChange?: () => void;
  /** Makes the page's audio context. */
  context?: () => AudioContext;
  /** Renders a score, in place of JingleScript's synthesizer. */
  render?: (score: JingleScore) => Promise<RenderedJingle>;
  /** The page, whose sound stops while it is hidden. */
  page?: Pick<
    Document,
    "hidden" | "addEventListener" | "removeEventListener"
  > | null;
  /** The page's speech synthesis, for a `speech device` dialogue: the
   *  page's own by default, null for none. */
  speech?: SpeechSynth | null;
  /** Makes an utterance, in place of `SpeechSynthesisUtterance`. */
  utterance?: (text: string) => SpeechUtterance;
  /** How the speech of `yomi` lines is made. */
  yomi?: YomiVoiceOptions;
  /** Told when new speech was made: a viewer builds its model again with
   *  `voiced` as `yomiAudio` and attaches it, so the mouths follow the sound.
   *  Without it, the sound plays and the mouths keep their timing. */
  onVoiced?: () => void;
}

/** What `ModelSound.tap` gives. */
export interface ModelSoundTap {
  /** The sound, as a stream with one audio track. */
  readonly stream: MediaStream;
  /** Takes the tap off the graph; the sound goes on to the speakers. Safe to
   *  call again. */
  release(): void;
}

export interface ModelSound {
  readonly state: SoundState;
  /** Why the sound `failed`. */
  readonly problem: string;
  /** What the viewer says of the device's voice for a `speech device`
   *  dialogue (which one says the lines, or why none does): "" for a model
   *  with no such line. */
  readonly speech: string;
  /** How far the making of `yomi` speech is, while it is being made. */
  readonly progress: { done: number; total: number } | null;
  /** The speech made so far: the `yomiAudio` to build a model with. */
  readonly voiced: ReadonlyMap<string, Uint8Array>;
  /** The model now drawn: its playback, its music, lines and effects, or null and
   *  undefined for one with none. A sound that was on goes on with the new
   *  one. */
  attach(
    playback: ModelPlayback | null,
    score: JingleScore | undefined,
    dialogue?: ScriptDialogue,
    sounds?: readonly SoundEvent[],
  ): void;
  /** A tap on the audio graph: what sounds goes to the page's speakers and,
   *  as well, to `stream` (one audio track), for a recorder. Taken from the
   *  context the sound is on with, so the sound must have been turned on;
   *  undefined without one, while another tap is held, and after `dispose`.
   *  What is heard is what is recorded: the music, timed effects, recorded lines and
   *  the speech made of `yomi` lines, but not a `speech device` line, which
   *  the browser says by itself, outside the graph. Release it when done. */
  tap(): ModelSoundTap | undefined;
  /** Call it from a press. Settles once the music sounds, or cannot. */
  turnOn(): Promise<void>;
  turnOff(): void;
  /** Stops, and gives the audio device back. */
  dispose(): void;
}

/** How long a sound takes to come in and to go, in seconds: no click. */
const FADE = 0.01;

/** Plays a score with JingleScript, loaded the first time one is asked for. */
export async function renderJingle(
  score: JingleScore,
): Promise<RenderedJingle> {
  const { render } = await import("./synth");
  const { audio, sampleRate } = await render(score);
  return {
    audio: audio as [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>],
    sampleRate,
  };
}

export function createModelSound(options: ModelSoundOptions = {}): ModelSound {
  const render = options.render ?? renderJingle;
  const page =
    options.page === undefined ? (globalThis.document ?? null) : options.page;
  let state: SoundState = "off";
  let problem = "";
  /** Whether the user has the sound on: kept while a model is built again. */
  let wanted = false;
  let disposed = false;
  let playback: ModelPlayback | null = null;
  let score: JingleScore | undefined;
  let dialogue: ScriptDialogue | undefined;
  let sounds: readonly SoundEvent[] | undefined;
  let context: AudioContext | undefined;
  /** Where a tap takes the sound too, while one is held. */
  let tapped: MediaStreamAudioDestinationNode | undefined;
  const speech = createLineSpeech({
    ...(options.speech === undefined ? {} : { synth: options.speech }),
    ...(options.utterance ? { utterance: options.utterance } : {}),
    onChange: () => {
      if (!disposed) options.onChange?.();
    },
  });
  /** Each dialogue's own number, for the key of what was rendered. */
  const dialogueIds = new WeakMap<ScriptDialogue, number>();
  let dialogueCount = 0;
  const keyOf = (): string => {
    let id = 0;
    if (dialogue) {
      id = dialogueIds.get(dialogue) ?? ++dialogueCount;
      dialogueIds.set(dialogue, id);
    }
    return `${JSON.stringify([score, sounds])}|${id}|${playback?.duration ?? 0}`;
  };
  /** The score last rendered, as text, and its sound. */
  let prepared: { key: string; buffer: AudioBuffer } | undefined;
  /** Which preparation is the latest: an older one that ends is dropped. */
  let turn = 0;
  let resting: ReturnType<typeof setTimeout> | undefined;
  /** What sounds: begun at `when` of the context's clock, `from` seconds into
   *  the motion, and `heard` seconds of it heard so far. */
  let voice:
    | {
        source: AudioBufferSourceNode;
        gain: GainNode;
        when: number;
        from: number;
        heard: number;
      }
    | undefined;

  const voices = createYomiVoices(options.yomi);
  let progress: { done: number; total: number } | null = null;
  /** The speech being made, and whether the model played before it paused. */
  let saying: { abort: AbortController; played: boolean } | undefined;
  /** Speech was made: the sound then begins with the model, from its start. */
  let restart = false;
  /** Stops the making of speech; `resume` lets the model it paused go on. */
  const cancel = (resume: boolean): void => {
    if (!saying) return;
    const { abort, played } = saying;
    saying = undefined;
    progress = null;
    restart = false;
    abort.abort();
    if (resume && played) playback?.play();
  };

  /** Gives each `yomi` line its sound, making what is missing. False where
   *  this preparation is no longer the one wanted. */
  const voiceLines = async (mine: number): Promise<boolean> => {
    const pending = (dialogue?.lines ?? []).flatMap((line) => {
      const plan = lineAudioOf(line) ? undefined : lineYomiOf(line);
      return plan ? [{ line, plan }] : [];
    });
    if (pending.length === 0 || !playback) return true;
    const made = pending.some(
      ({ plan }) => !voices.audio.has(yomiPlanKey(plan)),
    );
    if (made) {
      const own = {
        abort: new AbortController(),
        played: playback.playing,
      };
      saying = own;
      restart = true;
      playback.follow(null);
      playback.pause();
      silence();
      change("preparing");
      try {
        await voices.say(
          pending.map(({ plan }) => plan),
          own.abort.signal,
          (done, total) => {
            progress = { done, total };
            if (!disposed) options.onChange?.();
          },
        );
      } catch (error) {
        if (mine !== turn) return false;
        cancel(true);
        throw error;
      }
      if (mine !== turn) return false;
      saying = undefined;
      progress = null;
    }
    for (const { line, plan } of pending) {
      const bytes = voices.audio.get(yomiPlanKey(plan));
      if (bytes) keepLineAudio(line, bytes);
    }
    prepared = undefined;
    // (A viewer that builds the model again attaches it here and now.)
    if (made) options.onVoiced?.();
    return mine === turn;
  };

  const change = (next: SoundState, why = ""): void => {
    if (state === next && problem === why) return;
    state = next;
    problem = why;
    if (!disposed) options.onChange?.();
  };

  const silence = (): void => {
    speech.stop();
    if (!voice || !context) return;
    const { source, gain } = voice;
    voice = undefined;
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, FADE / 4);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.stop(now + FADE * 2);
  };

  const sounding = (): boolean =>
    context?.state === "running" && page?.hidden !== true;

  const clock: PlaybackClock = {
    start(time, loop = true) {
      silence();
      if (!context || !prepared || !playback || !sounding()) return;
      const length = playback.duration;
      const source = context.createBufferSource();
      const gain = context.createGain();
      const when = context.currentTime + FADE / 2;
      const from = loop ? time % length : time;
      source.buffer = prepared.buffer;
      source.loop = loop;
      source.loopStart = 0;
      source.loopEnd = length;
      gain.gain.setValueAtTime(0, when);
      gain.gain.linearRampToValueAtTime(1, when + FADE);
      source.connect(gain).connect(context.destination);
      if (tapped) gain.connect(tapped);
      if (loop) source.start(when, from);
      else source.start(when, from, length - from);
      voice = { source, gain, when, from, heard: 0 };
      speech.from(from);
    },
    stop: silence,
    time() {
      if (!voice || !context || !playback) return undefined;
      if (!sounding()) {
        silence();
        return undefined;
      }
      // What is heard now left the context a moment ago. That moment is an
      // estimate the browser revises: the time heard never goes back for it.
      const late = [context.baseLatency, context.outputLatency]
        .filter((each) => Number.isFinite(each))
        .reduce((sum, each) => sum + each, 0);
      voice.heard = Math.max(
        voice.heard,
        context.currentTime - late - voice.when,
      );
      const elapsed = voice.from + voice.heard;
      const time = voice.source.loop
        ? elapsed % playback.duration
        : Math.min(elapsed, playback.duration);
      speech.at(time);
      return time;
    },
  };

  const hidden = (): void => {
    // (Frames stop in a hidden page, and nothing else would stop the sound.
    // Shown again, the playback's next frame starts it.)
    if (page?.hidden) silence();
  };

  const prepare = async (): Promise<void> => {
    if (!context || !playback || !hasModelSound(score, dialogue, sounds))
      return;
    const mine = ++turn;
    const key = keyOf();
    try {
      // (Awaited only where there is speech to make or add.)
      if (
        dialogue?.lines.some(
          (line) => lineYomiOf(line) && !lineAudioOf(line),
        ) &&
        !(await voiceLines(mine))
      )
        return;
      if (prepared?.key !== key) {
        prepared = undefined;
        change("preparing");
        // (Rendering holds the page up: the button says so first.)
        await new Promise((done) => setTimeout(done, 30));
        if (mine !== turn) return;
        const music = score ? await render(score) : undefined;
        if (mine !== turn) return;
        const effects = await renderEffects(sounds ?? []);
        if (mine !== turn) return;
        const { audio, sampleRate } = mixModelAudio({
          // At least the whole motion, so that the loop's end is in it.
          duration: Math.max(playback.duration, score?.length.seconds ?? 0),
          effects,
          ...(music ? { music } : {}),
          ...(dialogue ? { dialogue } : {}),
        });
        const buffer = context.createBuffer(
          audio.length,
          audio[0].length,
          sampleRate,
        );
        audio.forEach((channel, index) => buffer.copyToChannel(channel, index));
        prepared = { key, buffer };
      }
      change("on");
      playback.follow(clock);
      if (restart) {
        restart = false;
        playback.seek(0);
        playback.play();
      }
    } catch (error) {
      if (mine !== turn) return;
      wanted = false;
      restart = false;
      change("failed", error instanceof Error ? error.message : String(error));
    }
  };

  const rest = (): void => {
    clearTimeout(resting);
    // Once the last of it has gone: a resting context uses no device.
    resting = setTimeout(() => {
      if (!wanted && !disposed) void context?.suspend().catch(() => undefined);
    }, 100);
  };

  return {
    get state() {
      return state;
    },
    get problem() {
      return problem;
    },
    get speech() {
      return speech.note;
    },
    get progress() {
      return progress;
    },
    get voiced() {
      return voices.audio;
    },
    attach(nextPlayback, nextScore, nextDialogue, nextSounds) {
      if (disposed) return;
      turn++;
      cancel(false);
      playback?.follow(null);
      silence();
      playback = nextPlayback;
      score = nextPlayback ? nextScore : undefined;
      dialogue = nextPlayback ? nextDialogue : undefined;
      sounds = nextPlayback ? nextSounds : undefined;
      speech.attach(dialogue, nextPlayback?.duration ?? 0);
      if (wanted && hasModelSound(score, dialogue, sounds)) void prepare();
      else change("off");
    },
    tap() {
      if (disposed || !context || tapped) return undefined;
      let node: MediaStreamAudioDestinationNode;
      try {
        node = context.createMediaStreamDestination();
      } catch {
        return undefined;
      }
      tapped = node;
      // (What already sounds joins it now; what starts later joins as it
      // starts.)
      voice?.gain.connect(node);
      return {
        stream: node.stream,
        release() {
          if (tapped !== node) return;
          tapped = undefined;
          try {
            voice?.gain.disconnect(node);
          } catch {
            // (Not connected: nothing sounded since.)
          }
          node.disconnect();
        },
      };
    },
    async turnOn() {
      if (
        disposed ||
        wanted ||
        !playback ||
        !hasModelSound(score, dialogue, sounds)
      )
        return;
      wanted = true;
      clearTimeout(resting);
      // Explicit Sound playback should follow media volume even on a silent iPhone.
      try {
        const session = (
          navigator as Navigator & { audioSession?: { type: string } }
        ).audioSession;
        if (session) session.type = "playback";
      } catch {
        // Keep Web Audio working when the host denies session changes.
      }
      try {
        // Before anything is awaited: in the press itself.
        if (!context) {
          context = options.context?.() ?? new AudioContext();
          page?.addEventListener("visibilitychange", hidden);
        }
        void context.resume().catch(() => undefined);
      } catch (error) {
        wanted = false;
        change(
          "failed",
          error instanceof Error ? error.message : String(error),
        );
        return;
      }
      await prepare();
    },
    turnOff() {
      wanted = false;
      turn++;
      cancel(true);
      restart = false;
      playback?.follow(null);
      silence();
      change("off");
      rest();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      wanted = false;
      turn++;
      cancel(false);
      clearTimeout(resting);
      playback?.follow(null);
      silence();
      state = "off";
      speech.dispose();
      playback = null;
      score = undefined;
      dialogue = undefined;
      sounds = undefined;
      prepared = undefined;
      tapped = undefined;
      page?.removeEventListener("visibilitychange", hidden);
      void context?.close().catch(() => undefined);
      context = undefined;
    },
  };
}
