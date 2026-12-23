// The `luma` transition: how the timeline times it, and the pixels of
// `lumaDissolve`. What must hold: it is timed as a dissolve is, and the other
// kinds are as they were; the leaving picture's bright parts give way first
// (its dark ones with `order: "dark"`); the first and last of it are the two
// pictures exactly, with no jump between; pictures of different sizes are
// read to the size asked for; and nothing is read or written out of bounds.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MOVIE_LUMA_SOFTNESS,
  MAX_LUMA_PIXELS,
  MOVIE_TRANSITIONS,
  compileMovie,
  lumaDissolve,
  sampleMovieFrame,
  validateMovie,
} from "../src/movie/index";
import type {
  LumaPicture,
  MovieSpec,
  MovieTransitionSpec,
} from "../src/movie/index";

function movie(transition: MovieTransitionSpec): MovieSpec {
  return {
    fps: 24,
    scenes: [
      { name: "a", source: "a.shape", duration: 10 },
      { name: "b", source: "b.shape", duration: 10 },
    ],
    shots: [
      { scene: "a", frames: 24 },
      { scene: "b", frames: 24, transition },
    ],
  };
}

type Picture = LumaPicture & { data: Uint8ClampedArray };

/** A picture of greys, one a pixel, row by row. */
function greys(width: number, height: number, levels: number[]): Picture {
  const data = new Uint8ClampedArray(width * height * 4);
  levels.forEach((level, at) => data.set([level, level, level, 255], at * 4));
  return { data, width, height };
}
const flat = (width: number, height: number, level: number): Picture =>
  greys(width, height, new Array<number>(width * height).fill(level));
const blank = (width: number, height: number): Picture =>
  flat(width, height, 0);
/** The red of every pixel. */
const reds = (picture: Picture): number[] =>
  Array.from({ length: picture.width * picture.height }, (_, at) =>
    Number(picture.data[at * 4]),
  );

describe("the luma transition on the timeline", () => {
  it("is timed as a dissolve of the same frames is", () => {
    const luma = compileMovie(movie({ kind: "luma", frames: 3 }));
    const plain = compileMovie(movie({ kind: "dissolve", frames: 3 }));
    assert.equal(luma.frames, 45);
    assert.deepEqual(luma.transitions, [
      {
        ...plain.transitions[0],
        kind: "luma",
        order: "bright",
        softness: DEFAULT_MOVIE_LUMA_SOFTNESS,
      },
    ]);
    for (let frame = 0; frame < luma.frames; frame++) {
      const [mine, theirs] = [luma, plain].map((timeline) =>
        sampleMovieFrame(timeline, frame),
      );
      assert.deepEqual(mine?.layers, theirs?.layers);
      assert.equal(mine?.transition?.progress, theirs?.transition?.progress);
    }
    assert.deepEqual(
      [21, 22, 23].map(
        (frame) => sampleMovieFrame(luma, frame).layers[1]?.weight,
      ),
      [0.25, 0.5, 0.75],
    );
    assert.equal(sampleMovieFrame(luma, 20).transition, null);
    assert.equal(sampleMovieFrame(luma, 24).transition, null);
  });
  it("carries its order and softness to every frame, eased like the others", () => {
    const timeline = compileMovie(
      movie({
        kind: "luma",
        frames: 3,
        order: "dark",
        softness: 0,
        ease: "smooth",
      }),
    );
    assert.deepEqual(sampleMovieFrame(timeline, 21).transition, {
      kind: "luma",
      from: 0,
      to: 1,
      progress: 0.25 * 0.25 * (3 - 0.5),
      black: 0,
      order: "dark",
      softness: 0,
    });
    // It survives JSON, as the rest of a timeline does.
    assert.deepEqual(JSON.parse(JSON.stringify(timeline)), timeline);
  });
  it("leaves the other kinds as they were", () => {
    assert.deepEqual(MOVIE_TRANSITIONS.slice(0, 4), [
      "cut",
      "dissolve",
      "wipe",
      "fadeBlack",
    ]);
    for (const kind of ["dissolve", "wipe", "fadeBlack"] as const) {
      const [join] = compileMovie(movie({ kind, frames: 4 })).transitions;
      assert.deepEqual(join, {
        kind,
        from: 0,
        to: 1,
        start: 20,
        end: 24,
        frames: 4,
        ease: "linear",
        ...(kind === "wipe" ? { direction: "right" } : {}),
      });
    }
  });
  it("refuses an order or a softness that is wrong, or on another kind", () => {
    const paths = (transition: object): string[] =>
      validateMovie(movie(transition as MovieTransitionSpec)).map(
        (issue) => issue.path,
      );
    const at = (key: string) => [`shots[1].transition.${key}`];
    assert.deepEqual(paths({ kind: "luma", frames: 4, order: "up" }), [
      "shots[1].transition.order",
    ]);
    for (const softness of [-0.1, 1.5, "soft", null, Number.NaN])
      assert.deepEqual(
        paths({ kind: "luma", frames: 4, softness }),
        at("softness"),
      );
    assert.deepEqual(
      paths({ kind: "dissolve", frames: 4, softness: 0.5 }),
      at("softness"),
    );
    assert.deepEqual(
      paths({ kind: "wipe", frames: 4, order: "dark" }),
      at("order"),
    );
    assert.deepEqual(
      paths({ kind: "luma", frames: 4, direction: "left" }),
      at("direction"),
    );
    assert.deepEqual(paths({ kind: "luma" }), at("frames"));
    assert.deepEqual(paths({ kind: "luma", frames: 25 }), at("frames"));
  });
});

describe("lumaDissolve", () => {
  const LEVELS = [0, 64, 128, 192, 255];
  const from = greys(5, 1, LEVELS);
  const white = flat(5, 1, 255);
  const black = flat(5, 1, 0);

  /** How far each pixel has got from `from` towards a picture of `level`. */
  function shares(progress: number, options = {}, level = 255): number[] {
    const out = blank(5, 1);
    lumaDissolve(out, from, flat(5, 1, level), progress, options);
    return reds(out).map((red, at) => {
      const start = LEVELS[at] ?? 0;
      // (`+ 0`: a pixel that has not moved is at 0, not at −0.)
      return start === level ? Number.NaN : (red - start) / (level - start) + 0;
    });
  }

  it("is the leaving picture at 0 and the arriving one at 1, whatever the softness", () => {
    const into = greys(5, 1, [9, 200, 31, 77, 140]);
    for (const softness of [0, 0.01, DEFAULT_MOVIE_LUMA_SOFTNESS, 1])
      for (const order of ["bright", "dark"] as const) {
        const out = blank(5, 1);
        lumaDissolve(out, from, into, 0, { softness, order });
        assert.deepEqual(out.data, from.data);
        lumaDissolve(out, from, into, 1, { softness, order });
        assert.deepEqual(out.data, into.data);
      }
  });
  it("takes a progress outside 0..1, or not a number, as the nearer end", () => {
    const out = blank(5, 1);
    for (const progress of [-3, Number.NaN]) {
      lumaDissolve(out, from, black, progress);
      assert.deepEqual(out.data, from.data);
    }
    lumaDissolve(out, from, black, 7);
    assert.deepEqual(out.data, black.data);
  });
  it("gives up the bright parts first, and the dark ones with order dark", () => {
    // To black, so that every pixel but the black one has somewhere to go.
    for (let step = 1; step < 20; step++) {
      const bright = shares(step / 20, {}, 0).slice(1);
      const dark = shares(step / 20, { order: "dark" }).slice(0, 4);
      for (let at = 1; at < 4; at++) {
        assert.ok(Number(bright[at]) >= Number(bright[at - 1]) - 0.02);
        assert.ok(Number(dark[at]) <= Number(dark[at - 1]) + 0.02);
      }
    }
    // Half way with a hard edge: the brighter half has gone, the rest not.
    assert.deepEqual(shares(0.5, { softness: 0 }, 0).slice(1), [0, 1, 1, 1]);
    assert.deepEqual(
      shares(0.3, { softness: 0, order: "dark" }).slice(0, 4),
      [1, 1, 0, 0],
    );
  });
  it("reads brightness as luma: green before red before blue", () => {
    const colours = greys(3, 1, [0, 0, 0]);
    colours.data.set([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
    const out = blank(3, 1);
    lumaDissolve(out, colours, flat(3, 1, 128), 0.5, { softness: 0 });
    // Only the green one (luma 0.72) has gone by half way.
    assert.deepEqual([...out.data.slice(0, 4)], [255, 0, 0, 255]);
    assert.deepEqual([...out.data.slice(4, 8)], [128, 128, 128, 255]);
    assert.deepEqual([...out.data.slice(8, 12)], [0, 0, 255, 255]);
  });
  it("moves every pixel only towards the arriving picture, in small steps", () => {
    const STEPS = 200;
    for (const softness of [0.1, DEFAULT_MOVIE_LUMA_SOFTNESS, 1]) {
      let before = shares(0, { softness }, 0).slice(1);
      assert.deepEqual(before, [0, 0, 0, 0]);
      for (let step = 1; step <= STEPS; step++) {
        const now = shares(step / STEPS, { softness }, 0).slice(1);
        now.forEach((share, at) => {
          const moved = share - Number(before[at]);
          assert.ok(moved >= 0, `went back at ${step}`);
          // (Smoothstep's steepest is 1.5; the edge moves 1 + softness; and
          // the darkest of these has 64 levels to cross, each 1/64 of it.)
          const most = (1.5 * (1 + softness)) / softness / STEPS + 0.02;
          assert.ok(moved <= most, `jumped ${moved} at ${step}`);
        });
        before = now;
      }
      assert.deepEqual(before, [1, 1, 1, 1]);
    }
  });
  it("starts and ends gently: nothing has moved far one step from either end", () => {
    const softness = 1;
    for (const share of shares(0.01, { softness }, 0).slice(1))
      assert.ok(share < 0.01);
    for (const share of shares(0.99, { softness }, 0).slice(1))
      assert.ok(share > 0.99);
  });
  it("reads pictures of other sizes at the nearest pixel", () => {
    // Leaving: 4 by 2, bright on the left. Arriving: 1 by 1. Out: 2 by 2.
    const wide = greys(4, 2, [250, 250, 10, 10, 250, 250, 10, 10]);
    const dot = flat(1, 1, 100);
    const out = blank(2, 2);
    lumaDissolve(out, wide, dot, 0.5, { softness: 0 });
    assert.deepEqual(reds(out), [100, 10, 100, 10]);
    lumaDissolve(out, wide, dot, 0);
    assert.deepEqual(reds(out), [250, 10, 250, 10]);
    // Larger than either: every pixel of it is written, from inside both.
    const large = flat(7, 5, 77);
    lumaDissolve(large, wide, dot, 1);
    assert.deepEqual(reds(large), new Array<number>(35).fill(100));
    lumaDissolve(large, wide, dot, 0);
    // (Column 3 of 7 is centred at 3.5 / 7 of the way: column 2 of 4.)
    assert.deepEqual(reds(large).slice(0, 7), [250, 250, 250, 10, 10, 10, 10]);
  });
  it("writes its own pixels and no others, and may write over a picture it reads", () => {
    // A buffer longer than the picture: the rest of it is left alone.
    const data = new Uint8ClampedArray(5 * 4 + 8).fill(7);
    lumaDissolve({ data, width: 5, height: 1 }, from, white, 1);
    assert.deepEqual([...data.slice(20)], new Array<number>(8).fill(7));
    assert.deepEqual([...data.slice(0, 20)], [...white.data]);
    for (const progress of [0, 0.4, 1]) {
      const apart = blank(5, 1);
      lumaDissolve(apart, from, black, progress);
      const over = greys(5, 1, LEVELS);
      lumaDissolve(over, over, black, progress);
      assert.deepEqual(over.data, apart.data);
      const under = flat(5, 1, 0);
      lumaDissolve(under, from, under, progress);
      assert.deepEqual(under.data, apart.data);
    }
    // A plain byte array rounds as a clamped one does.
    const plain = { data: new Uint8Array(20), width: 5, height: 1 };
    const clamped = blank(5, 1);
    lumaDissolve(plain, from, greys(5, 1, [3, 3, 3, 3, 3]), 0.37);
    lumaDissolve(clamped, from, greys(5, 1, [3, 3, 3, 3, 3]), 0.37);
    assert.deepEqual([...plain.data], [...clamped.data]);
  });
  it("refuses a picture that is not one, too large, or short of its pixels", () => {
    const out = blank(2, 2);
    const good = flat(2, 2, 9);
    const refuse = (a: LumaPicture, b: LumaPicture, why: RegExp) =>
      assert.throws(() => lumaDissolve(out, a, b, 0.5), why);
    refuse({ ...good, width: 0 }, good, /from is 0 by 2/);
    refuse(good, { ...good, height: 1.5 }, /to is 2 by 1.5/);
    refuse({ ...good, width: -2 }, good, /from is -2 by 2: not a picture/);
    refuse(good, { ...good, height: -2 }, /to is 2 by -2: not a picture/);
    // Two negatives make a positive count of pixels, and still no picture.
    refuse(
      { ...good, width: -2, height: -2 },
      good,
      /from is -2 by -2: not a picture/,
    );
    assert.throws(
      () => lumaDissolve({ ...out, width: -2, height: -2 }, good, good, 0.5),
      /out is -2 by -2: not a picture/,
    );
    refuse({ ...good, width: 3 }, good, /from has 16 bytes, fewer/);
    refuse(
      { data: [], width: MAX_LUMA_PIXELS + 1, height: 1 },
      good,
      /more than/,
    );
    assert.throws(
      () => lumaDissolve({ ...out, width: 4 }, good, good, 0.5),
      /out has 16 bytes/,
    );
    const small = { data: out.data, width: 1, height: 1 };
    assert.throws(() => lumaDissolve(out, small, good, 0.5), /at another size/);
    assert.deepEqual(reds(out), [0, 0, 0, 0]);
  });
});
