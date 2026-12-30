// One sound for a model: its music (a rendered `jingle`) lowered while a line
// is said, with timed effects and recorded lines laid in at their own
// times. A pure function of what it is handed, with no Web Audio in it: the
// viewers play what it makes as the one buffer their clock is (./index), and
// Node renders it the same way into a WAV file, beside the frames of a movie
// made for checking (`renderModelAudio`, `encodeWav`).
//
// What it cannot hold is the device's own voice (a `speech device` line with
// no `audio`): a browser speaks that by itself, as the model plays
// (./speech). Such a line still lowers the music here.
//
// A recorded line with `sound at "name"` is laid in from where that part of
// the model is, as the script's camera hears it, and one with `volume` at
// its level over its time (`../shapescript/spatial`): both are gains on the
// line's own samples, so they are the same here, in a page and in a file.
import {
  LINE_AUDIO_RATE,
  MU_LAW_TABLE,
  duckSpans,
  lineAudioOf,
  linePlaceOf,
  type ScriptDialogue,
} from "../shapescript/dialogue";
import { placeAt, volumeAt } from "../shapescript/spatial";
import type { SoundEvent } from "../shapescript/soundEvent";
import type { JingleScore } from "../shapescript/jingle";

/** Sound as channels of samples (-1 to 1): left and right. */
export interface MixedSound {
  audio: readonly [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
  sampleRate: number;
}

/** The rate of a mix with no music to take one from. */
export const MIX_RATE = 24_000;
/** Seconds the music takes to go down before a line, and up after it. */
export const DUCK_RAMP = 0.12;
/** How loud a recorded line is laid in. */
export const VOICE_GAIN = 0.9;

export interface MixInput {
  /** The length of the model's motion, in seconds: the mix is at least as
   *  long, and its loop ends there. */
  duration: number;
  /** The rendered music, where the model has some. */
  music?: MixedSound;
  /** Timed effects, rendered before resampling into the mix. */
  effects?: readonly RenderedEffect[];
  /** The model's lines (`sceneInfoOf(model).dialogue`). */
  dialogue?: ScriptDialogue;
}

interface RenderedEffect {
  event: SoundEvent;
  sound: MixedSound;
}

/** Reuse a synthesized effect at any number of times, gains and pitches.
 *  No sample loader: these standalone scores play from synthesis alone. */
export async function renderEffects(
  events: readonly SoundEvent[],
): Promise<RenderedEffect[]> {
  if (!events.length) return [];
  const { parseScore, render } = await import("./synth");
  const rendered = new Map<string, MixedSound>();
  const effects: RenderedEffect[] = [];
  for (const event of events) {
    const { score, seed } = event;
    const key = JSON.stringify([score, seed]);
    let sound = rendered.get(key);
    if (!sound) {
      const { audio, sampleRate } = await render(parseScore(score), { seed });
      sound = { audio: audio as MixedSound["audio"], sampleRate };
      rendered.set(key, sound);
    }
    effects.push({ event, sound });
  }
  return effects;
}

/** Whether a model has music, timed effects, or a line that is heard. */
export function hasModelSound(
  score: JingleScore | undefined,
  dialogue: ScriptDialogue | undefined,
  sounds?: readonly SoundEvent[],
): boolean {
  return (
    score !== undefined ||
    !!sounds?.length ||
    (dialogue?.lines.some((line) => line.voice !== "captions") ?? false)
  );
}

/** The music's level at each moment, from 1 down to `duck` over every span
 *  a line is said in (`duckSpans`), with a ramp at each edge. */
export function duckLevel(
  dialogue: ScriptDialogue | undefined,
): (time: number) => number {
  if (!dialogue || dialogue.duck >= 1) return () => 1;
  const spans = duckSpans(dialogue);
  const low = Math.max(0, Math.min(1, dialogue.duck));
  return (time) => {
    let most = 0;
    for (const [from, until] of spans) {
      const into =
        time < from - DUCK_RAMP || time > until + DUCK_RAMP
          ? 0
          : time < from
            ? (time - (from - DUCK_RAMP)) / DUCK_RAMP
            : time <= until
              ? 1
              : 1 - (time - until) / DUCK_RAMP;
      most = Math.max(most, into);
    }
    return 1 - (1 - low) * most;
  };
}

/** The model's one sound: the music ducked under its lines and each
 *  recorded line resampled into it at its time (cut at its end, and at the
 *  motion's), the whole turned down only where it would clip. */
export function mixModelAudio({
  duration,
  music,
  effects,
  dialogue,
}: MixInput): MixedSound {
  const sampleRate = music?.sampleRate ?? MIX_RATE;
  const length = Math.max(
    music?.audio[0].length ?? 0,
    Math.ceil(Math.max(0, duration) * sampleRate),
    1,
  );
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  if (music) {
    const level = duckLevel(dialogue);
    const [ml, mr] = music.audio;
    // (The level changes slowly: read every 64th sample, held between.)
    let gain = 1;
    for (let i = 0; i < Math.min(length, ml.length); i++) {
      if (i % 64 === 0) gain = level(i / sampleRate);
      left[i] = (ml[i] as number) * gain;
      right[i] = ((mr[i] ?? ml[i]) as number) * gain;
    }
  }
  // Effects keep their stereo image and level under speech. Pitch changes
  // playback speed, so a double-speed sound takes half as long.
  for (const { event, sound } of effects ?? []) {
    const first = Math.round(event.time * sampleRate);
    const last = Math.min(length, Math.round(duration * sampleRate));
    const step = (sound.sampleRate * event.pitch) / sampleRate;
    for (const [channel, output] of [
      [sound.audio[0], left],
      [sound.audio[1], right],
    ] as const) {
      for (let i = Math.max(0, first); i < last; i++) {
        const at = (i - first) * step;
        const k = Math.floor(at);
        if (k >= channel.length) break;
        const a = channel[k] as number;
        const b = channel[k + 1] ?? 0;
        output[i] =
          (output[i] as number) + (a + (b - a) * (at - k)) * event.gain;
      }
    }
  }
  for (const line of dialogue?.lines ?? []) {
    const bytes = lineAudioOf(line);
    if (!bytes) continue;
    const first = Math.round(line.start * sampleRate);
    const last = Math.min(
      length,
      Math.round(Math.min(line.end, duration) * sampleRate),
    );
    const step = LINE_AUDIO_RATE / sampleRate;
    // Where it is heard from (`sound at`: the gains of each side, read over
    // its time) and how loud (`volume`): a line with neither is laid in the
    // middle at its own level, as every line was.
    const place = linePlaceOf(line);
    const { volume } = line;
    for (let i = Math.max(0, first); i < last; i++) {
      const at = (i - first) * step;
      const k = Math.floor(at);
      if (k >= bytes.length) break;
      const a = MU_LAW_TABLE[bytes[k] as number] as number;
      const b =
        k + 1 < bytes.length
          ? (MU_LAW_TABLE[bytes[k + 1] as number] as number)
          : 0;
      let sample = (a + (b - a) * (at - k)) * VOICE_GAIN;
      const into = (i - first) / sampleRate;
      if (volume) sample *= volumeAt(volume, into);
      if (place) {
        const [l, r] = placeAt(place, into);
        left[i] = (left[i] as number) + sample * l;
        right[i] = (right[i] as number) + sample * r;
        continue;
      }
      left[i] = (left[i] as number) + sample;
      right[i] = (right[i] as number) + sample;
    }
  }
  let peak = 0;
  for (let i = 0; i < length; i++)
    peak = Math.max(
      peak,
      Math.abs(left[i] as number),
      Math.abs(right[i] as number),
    );
  if (peak > 0.99) {
    const scale = 0.99 / peak;
    for (let i = 0; i < length; i++) {
      left[i] = (left[i] as number) * scale;
      right[i] = (right[i] as number) * scale;
    }
  }
  return { audio: [left, right], sampleRate };
}

/** A model's sound in a page or Node. Mix music and timed effects made
 *  by JingleScript's synthesizer (loaded on first use) with the model's
 *  recorded lines. Null if none are present. The device's own
 *  voice is not in it (only a page has one). */
export async function renderModelAudio(
  info: {
    jingle?: JingleScore;
    dialogue?: ScriptDialogue;
    sounds?: readonly SoundEvent[];
  },
  duration: number,
  render?: (score: JingleScore) => Promise<MixedSound>,
): Promise<MixedSound | null> {
  const recorded =
    info.dialogue?.lines.some((line) => lineAudioOf(line) !== undefined) ??
    false;
  if (!info.jingle && !recorded && !info.sounds?.length) return null;
  let music: MixedSound | undefined;
  if (info.jingle) {
    if (render) music = await render(info.jingle);
    else {
      const { render: synth } = await import("./synth");
      const { audio, sampleRate } = await synth(info.jingle);
      music = {
        audio: audio as [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>],
        sampleRate,
      };
    }
  }
  return mixModelAudio({
    duration,
    effects: await renderEffects(info.sounds ?? []),
    ...(music ? { music } : {}),
    ...(info.dialogue ? { dialogue: info.dialogue } : {}),
  });
}

/** Sound as a 16-bit PCM WAV file, its first `seconds` (all of it by
 *  default): to put beside a movie's frames. */
export function encodeWav(
  sound: MixedSound,
  seconds?: number,
): Uint8Array<ArrayBuffer> {
  const [left, right] = sound.audio;
  const frames =
    seconds === undefined
      ? left.length
      : Math.min(left.length, Math.round(seconds * sound.sampleRate));
  const bytes = new Uint8Array(44 + frames * 4);
  const view = new DataView(bytes.buffer);
  const text = (at: number, words: string): void => {
    for (let i = 0; i < words.length; i++)
      view.setUint8(at + i, words.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + frames * 4, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sound.sampleRate, true);
  view.setUint32(28, sound.sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, frames * 4, true);
  for (let i = 0; i < frames; i++) {
    const at = 44 + i * 4;
    const l = Math.max(-1, Math.min(1, left[i] as number));
    const r = Math.max(-1, Math.min(1, right[i] as number));
    view.setInt16(at, Math.round(l * 32767), true);
    view.setInt16(at + 2, Math.round(r * 32767), true);
  }
  return bytes;
}
