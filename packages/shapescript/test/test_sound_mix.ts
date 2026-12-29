import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SoundEvent } from "../src/shapescript/soundEvent";
import {
  MIX_RATE,
  encodeWav,
  hasModelSound,
  mixModelAudio,
  renderModelAudio,
} from "../src/sound";
import { renderEffects } from "../src/sound/mix";

// A standalone score with defaults left to the browser synthesizer.
const hit: SoundEvent = {
  score: {
    format: "jinglescript/1",
    tempo: 120,
    length: { seconds: 0.2 },
    master: { reverb: "none" },
    instruments: {
      tap: { kind: "sfx", blocks: [{ noise: "pink", decay: 0.1 }] },
    },
    tracks: [
      {
        instrument: "tap",
        pan: 0.1,
        notes: [{ at: 0, len: { seconds: 0.15 } }],
      },
    ],
  },
  seconds: 0.2,
  time: 0.25,
  pitch: 1,
  gain: 0.5,
  seed: 10,
};

describe("timed sound effects", () => {
  it("renders an effects-only WAV with the browser synthesizer, at the scheduled time, gain and speed", async () => {
    const sounds = [hit, { ...hit, time: 0.5, gain: 0.25, pitch: 2 }];
    assert.equal(hasModelSound(undefined, undefined, []), false);
    assert.ok(hasModelSound(undefined, undefined, sounds));
    const sound = await renderModelAudio({ sounds }, 1);
    assert.ok(sound);
    const {
      audio: [left, right],
      sampleRate: rate,
    } = sound;
    assert.equal(rate, MIX_RATE);
    assert.equal(encodeWav(sound).length, 44 + rate * 4);
    assert.ok(left.some(Boolean));
    assert.ok(right.some(Boolean));
    assert.notDeepEqual(left, right);
    for (const samples of sound.audio) {
      assert.ok(!samples.subarray(0, rate / 4).some(Boolean));
      assert.ok(!samples.subarray(rate * 0.45, rate / 2).some(Boolean));
      assert.ok(!samples.subarray(rate * 0.6).some(Boolean));
      const fast = samples.slice(rate / 2, rate * 0.6);
      assert.deepEqual(
        fast,
        fast.map((_, i) => (samples[rate / 4 + 2 * i] as number) / 2),
      );
    }
  });

  it("reuses a score with the same seed and honors seed overrides", async () => {
    const [one, two, three] = await renderEffects([
      hit,
      { ...hit, time: 1 },
      { ...hit, seed: 11 },
    ]);
    assert.ok(one && two && three);
    assert.equal(one.sound, two.sound);
    assert.notDeepEqual(one.sound.audio[0], three.sound.audio[0]);
  });

  it("interpolates, sums overlapping effects with music and limits the combined peak", () => {
    const channel = Float32Array.of(0, 0.5, 1, 0);
    const music = { sampleRate: 4, audio: [channel, channel] as const };
    const effect = { sound: music, event: { ...hit, pitch: 0.5, gain: 1 } };
    const {
      audio: [left],
    } = mixModelAudio({ duration: 1, music, effects: [effect, effect] });
    assert.deepEqual(left, Float32Array.of(0, 0.33, 0.99, 0.66));
  });
});
