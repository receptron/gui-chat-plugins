// A movie's sound from cues (`mixMovieCues` on `./sound`; CUES.md). What
// must hold: a cue sounds at its time and nowhere else, at its gain; a sound
// at another rate keeps its pitch and length; `trim`, `duration` and the
// fades cut it as they say; the music goes down under dialogue and nothing
// else does; a part is the same samples as that part of the whole; and what
// cannot be, or would cost too much, is refused before it is mixed.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DUCK_RAMP } from "../src/sound/mix";
import {
  CUE_DUCK,
  CUE_MAX_CUES,
  CUE_MAX_WORK,
  CUE_RATE,
  mixMovieCues,
  type MovieCue,
} from "../src/sound/cues";
import * as entry from "../src/sound";
import type { MixedSound } from "../src/sound";

const RATE = 8000;
/** `seconds` of sound at `rate`, each sample from its time. */
const sound = (
  seconds: number,
  rate: number,
  left: (time: number) => number,
  right = left,
): MixedSound => {
  const channel = (of: (time: number) => number): Float32Array<ArrayBuffer> =>
    Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) =>
      of(i / rate),
    );
  return { audio: [channel(left), channel(right)], sampleRate: rate };
};
const flat = (seconds: number, level = 0.5): MixedSound =>
  sound(seconds, RATE, () => level);
const mix = (cues: MovieCue[], duration = 4, more = {}): MixedSound =>
  mixMovieCues(cues, { duration, sampleRate: RATE, ...more });
const near = (actual: number | undefined, expected: number, by = 1e-6) =>
  assert.ok(
    Math.abs((actual as number) - expected) <= by,
    `${actual} is not ${expected}`,
  );

describe("mixMovieCues", () => {
  it("is on the ./sound entry, and silent without cues", () => {
    assert.equal(entry.mixMovieCues, mixMovieCues);
    const { audio, sampleRate } = mixMovieCues([], { duration: 0.5 });
    assert.equal(sampleRate, CUE_RATE);
    assert.equal(audio[0].length, CUE_RATE / 2);
    assert.ok(audio.every((channel) => channel.every((each) => each === 0)));
  });

  it("lays a cue in at its time and gain, each channel its own", () => {
    const stereo = sound(
      1,
      RATE,
      () => 0.5,
      () => -0.25,
    );
    const { audio } = mix([{ sound: stereo, at: 1, gain: 0.5 }]);
    assert.equal(audio[0].length, 4 * RATE);
    assert.equal(audio[0][RATE - 1], 0);
    near(audio[0][RATE], 0.25);
    near(audio[1][RATE], -0.125);
    near(audio[0][2 * RATE - 1], 0.25);
    assert.equal(audio[0][2 * RATE], 0);
  });

  it("resamples a sound at another rate, up and down", () => {
    const tone = (time: number): number =>
      0.5 * Math.sin(2 * Math.PI * 100 * time);
    for (const rate of [16_000, 44_100, 24_000]) {
      const { audio } = mixMovieCues(
        [{ sound: sound(1, rate, tone), at: 0.5 }],
        { duration: 2, sampleRate: 32_000 },
      );
      for (const i of [0, 101, 7777, 31_000])
        near(audio[0][16_000 + i], tone(i / 32_000), 2e-3);
      assert.equal(audio[0][15_999], 0);
      assert.equal(audio[0][48_000], 0);
    }
  });

  it("trims, shortens and fades a cue, and cuts it at the timeline's end", () => {
    const ramp = sound(2, RATE, (time) => time / 4);
    const { audio } = mix([{ sound: ramp, at: 1, trim: 0.5, duration: 1 }]);
    near(audio[0][RATE], 0.125);
    near(audio[0][2 * RATE - 1], 0.375, 1e-3);
    assert.equal(audio[0][2 * RATE], 0);

    const faded = mix([
      { sound: flat(2), at: 1, fadeIn: 0.5, fadeOut: 0.25 },
      // (Cut at 4 s: its fade ends there, not a second later.)
      { sound: flat(2), at: 3.5, fadeOut: 0.25 },
    ]).audio[0];
    assert.equal(faded[RATE], 0);
    near(faded[RATE + RATE / 4], 0.25);
    near(faded[2 * RATE], 0.5);
    near(faded[3 * RATE - 1 - RATE / 8], 0.25);
    assert.equal(faded[3 * RATE - 1], 0);
    near(faded[3.5 * RATE], 0.5);
    assert.equal(faded[4 * RATE - 1], 0);
  });

  it("lowers the music under dialogue, with a ramp, and nothing else", () => {
    const voice: MovieCue = { sound: flat(1, 0), at: 1.5, layer: "dialogue" };
    const level = (layer: MovieCue["layer"], time: number): number =>
      mix([{ sound: flat(4), at: 0, ...(layer ? { layer } : {}) }, voice])
        .audio[0][Math.round(time * RATE)] as number;
    near(level("music", 0.5), 0.5);
    near(level("music", 2), 0.5 * CUE_DUCK);
    near(level("music", 1.5 - DUCK_RAMP / 2), 0.25 * (1 + CUE_DUCK), 1e-3);
    near(level("music", 2.5 + DUCK_RAMP / 2), 0.25 * (1 + CUE_DUCK), 1e-3);
    near(level("music", 2.5 + DUCK_RAMP + 0.01), 0.5);
    near(level("effect", 2), 0.5);
    near(level(undefined, 2), 0.5);
    // Two lines close together: down between them; far apart: back up.
    const between = (gap: number): number =>
      mix([
        { sound: flat(4), at: 0, layer: "music" },
        { sound: flat(0.5, 0), at: 1.5 + gap, layer: "dialogue" },
        { sound: flat(0.5, 0), at: 1, layer: "dialogue" },
      ]).audio[0][Math.round((1.5 + gap / 2) * RATE)] as number;
    near(between(DUCK_RAMP), 0.5 * CUE_DUCK);
    near(between(1), 0.5);
  });

  it("gives a part the samples of that part of the whole, unclipped", () => {
    const cues: MovieCue[] = [
      { sound: flat(4, 0.8), at: 0, layer: "music", fadeIn: 1 },
      { sound: flat(1, 0.9), at: 2.25, layer: "dialogue" },
      { sound: sound(0.5, 11_025, (time) => Math.sin(900 * time)), at: 1.1 },
    ];
    const whole = mix(cues);
    const part = mix(cues, 4, { from: 1, until: 3.5 });
    assert.equal(part.audio[0].length, 2.5 * RATE);
    for (const side of [0, 1] as const)
      assert.deepEqual(
        part.audio[side],
        whole.audio[side].slice(RATE, 3.5 * RATE),
      );
    near(Math.max(...whole.audio[0]), 0.99);
    assert.deepEqual(mix(cues), whole);
  });

  it("refuses what cannot be", () => {
    const ok = flat(1);
    const one = (cue: Partial<MovieCue>) => () =>
      mix([{ sound: ok, at: 0, ...cue }]);
    const bad: [string, () => unknown][] = [
      ["duration", () => mix([], Infinity)],
      ["duration", () => mix([], 601)],
      ["samples", () => mix([], 0)],
      ["samples", () => mix([], 600, { sampleRate: 192_000 })],
      ["sampleRate", () => mix([], 4, { sampleRate: NaN })],
      ["from", () => mix([], 4, { from: -1 })],
      ["until", () => mix([], 4, { until: 5 })],
      ["from < until", () => mix([], 4, { from: 2, until: 2 })],
      ["at", one({ at: NaN })],
      ["at", one({ at: -1 })],
      ["gain", one({ gain: Infinity })],
      ["trim", one({ trim: -0.1 })],
      ["nothing", one({ trim: 1 })],
      ["nothing", one({ duration: 0 })],
      ["duration", one({ duration: Infinity })],
      ["fadeIn", one({ fadeIn: NaN })],
      ["fadeOut", one({ fadeOut: -1 })],
      ["layer", one({ layer: "voice" as "music" })],
      ["sound.sampleRate", one({ sound: { ...ok, sampleRate: 0 } })],
      [
        "two channels",
        one({
          sound: {
            audio: [ok.audio[0], new Float32Array(3)],
            sampleRate: RATE,
          },
        }),
      ],
      ["not a number", one({ sound: flat(1, NaN) })],
      ["not a number", one({ sound: flat(1, Infinity) })],
      [
        "at most",
        () => mix(Array(CUE_MAX_CUES + 1).fill({ sound: ok, at: 0 })),
      ],
    ];
    for (const [words, run] of bad)
      assert.throws(
        run,
        (error: unknown) => {
          assert.ok(error instanceof RangeError, `${words}: ${String(error)}`);
          assert.ok(error.message.includes(words), error.message);
          return true;
        },
        `${words}: not refused`,
      );
    // A cue at the timeline's end is only unheard.
    assert.ok(mix([{ sound: ok, at: 4 }]).audio[0].every((each) => each === 0));
  });

  it("refuses cues that are too much together, before mixing any", () => {
    const silence = new Float32Array(600 * RATE);
    const long: MixedSound = { audio: [silence, silence], sampleRate: RATE };
    const each = 600 * CUE_RATE;
    const cues: MovieCue[] = Array.from(
      { length: Math.floor(CUE_MAX_WORK / each) + 1 },
      () => ({ sound: long, at: 0 }),
    );
    const began = Date.now();
    assert.throws(
      () => mixMovieCues(cues, { duration: 600 }),
      /samples together/,
    );
    assert.ok(Date.now() - began < 1000, "refused without mixing");
    // (One fewer is within it: not mixed here, as it is 600 s of sound.)
    assert.ok((cues.length - 1) * each <= CUE_MAX_WORK);
  });
});
