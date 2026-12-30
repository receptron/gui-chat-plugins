import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  expandScore,
  INSTRUMENT_NAMES,
  parseScore,
} from "jinglescript/browser";
import { parseSoundScore } from "../src/shapescript/soundPart";

const tap = { kind: "sfx", blocks: [{ noise: "pink", decay: 0.1 }] };
const track = { instrument: "tap", notes: [{ at: 0 }] };
const score = {
  format: "jinglescript/1",
  tempo: 60,
  length: { seconds: 0.25 },
  master: { reverb: "none" },
  instruments: { tap },
  tracks: [track],
};
function parse(changes: object = {}) {
  return parseSoundScore(JSON.stringify({ ...score, ...changes }));
}

describe("sound score", () => {
  it("passes data unchanged to the player and budgets the five reference hits", () => {
    const result = parse();
    assert.deepEqual(result.score, score);
    assert.equal(result.seconds, 0.25);
    assert.equal(result.cost, 0.25 + 1 / 64 + 0.6 / 16);
    assert.equal(expandScore(parseScore(result.score)).events.length, 1);
  });
  it("accepts a layered burst of timed block sounds and counts repeats in beats", () => {
    const result = parse({
      tempo: 120,
      length: { seconds: 2 },
      seed: 17,
      cues: { start: { seconds: 0 } },
      instruments: {
        tap,
        whistle: {
          kind: "sfx",
          pitch: "F#6",
          length: 1.1,
          blocks: [
            { osc: "sine", level: 0.6 },
            { env: { attack: 0.04, sustain: 0.5 } },
            { pitchEnv: { from: -17, time: 0.8 } },
            { lfo: "vibrato", depth: 18 },
            { filter: "lowpass", cutoff: 4600 },
            { modes: [{ ratio: 1.2, level: 0.2, decay: 0.4 }] },
          ],
        },
      },
      tracks: [
        { instrument: "whistle", notes: [{ at: "start" }] },
        {
          instrument: "tap",
          notes: [
            {
              at: { seconds: 1 },
              repeat: { every: 0.25, until: 3 },
              humanize: 10,
            },
            { at: 3.5, repeat: { every: 0.05, count: 3 } },
          ],
        },
      ],
    });
    const rendered = expandScore(parseScore(result.score));
    assert.equal(rendered.duration, result.seconds);
    assert.equal(rendered.events.length, 9);
    assert.deepEqual(rendered.issues, []);
  });
  it("rejects malformed and unbounded data before synthesis", () => {
    assert.throws(() => parseSoundScore("{"), /JSON/);
    assert.throws(() => parseSoundScore(" ".repeat(48001)), /48000/);
    for (const invalid of [
      { format: "jinglescript/2" },
      { length: { seconds: 7 } },
      { seed: -1 },
      { title: "https://example.org/file" },
      { master: { reverb: "room" } },
      { instruments: { tap: { base: "pistol" } } },
      { instruments: { tap: { layers: [tap, tap] } } },
      { tracks: [{ ...track, instrument: "pistol" }] },
      { tracks: [{ ...track, sing: {} }] },
      { instruments: { constructor: tap } },
    ])
      assert.throws(() => parse(invalid), /Sound score/);
    for (const name of INSTRUMENT_NAMES)
      assert.throws(
        () =>
          parse({
            instruments: { [name]: tap },
            tracks: [{ ...track, instrument: name }],
          }),
        /built-in/,
      );
  });
  it("enforces block fields, ranges, sources and required pitches", () => {
    for (const blocks of [
      [{ noise: "pink", url: "file" }],
      [{ noise: "pink", decay: 1, burst: 0.1 }],
      [{ noise: "pink", filter: { type: "highpass", cutoff: 0 } }],
      [{ osc: "sine" }],
      [{ env: {} }],
      [{ noise: "white" }, { env: {} }, { env: {} }],
      [{ noise: "white" }, { lfo: "tremolo", depth: 2 }],
      [{ modes: [{ ratio: 1, level: 0.5, decay: 1, attack: 0.01 }] }],
      Array(17).fill({ noise: "pink" }),
    ])
      assert.throws(
        () => parse({ instruments: { tap: { kind: "sfx", blocks } } }),
        /Sound score/,
      );
  });
  it("bounds repeat expansion and charges even for tails cut by the score", () => {
    const notes = (...items: object[]) =>
      parse({ tracks: [{ ...track, notes: items }] });
    for (const repeat of [
      { count: 2, every: 0.25 },
      { every: 0.001, count: 1.5 },
      { every: 0.1, until: 0.2, count: 3 },
      { every: 0.0001, until: 0.24 },
    ]) {
      assert.throws(() => notes({ at: 0, repeat }), /Sound score/);
    }
    const fast = { at: 0, repeat: { every: 0.0001, count: 256 } };
    assert.throws(() => notes(fast, fast, { at: 0 }), /512/);
    assert.throws(
      () =>
        parse({
          instruments: {
            tap: { kind: "sfx", blocks: [{ noise: "pink", decay: 10 }] },
          },
          tracks: [{ ...track, notes: [fast] }],
        }),
      /budget/,
    );
  });
});
