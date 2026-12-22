// What the offline movie renderer takes beside a plain render, outside the
// browser: motion blur (`--shutter`, `--samples`: scripts/movieBlur.ts and
// which pictures a frame is the mean of), how many scenes and how much text
// a movie may load, and a movie's sound from a cue list
// (scripts/movieCues.ts). What must hold: a movie asked for without them is
// as it was; a blurred frame is made of that frame alone, and never of the
// shot after a cut; what is too much is refused before it is read; and a
// part of a movie gets its sound from its own first frame.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import {
  LINE_AUDIO_RATE,
  compileMovie,
  encodeLineAudio,
  type MovieSpec,
} from "@gui-chat-plugin/shapescript";
import {
  CUE_DUCK,
  CUE_RATE,
  MIX_RATE,
  type MixedSound,
} from "@gui-chat-plugin/shapescript/sound";
import {
  DEFAULT_SAMPLES,
  DEFAULT_SHUTTER,
  MOST_SAMPLES,
  frameSum,
  shutterOffsets,
} from "../scripts/movieBlur";
import {
  MOST_CUE_SAMPLES,
  mixCues,
  readCues,
  renderCueSources,
  soundOfCues,
  type CueFile,
} from "../scripts/movieCues";
import {
  MOST_SCENES,
  MOST_SOURCE_BYTES,
  UsageError,
  distinctShown,
  ffmpegArgs,
  movieBlurShown,
  movieShown,
  parseMovieArgs,
  planFrames,
  readMovie,
  shapeBlurShown,
} from "../scripts/movieExport";

const dir = mkdtempSync(join(tmpdir(), "render-movie-extras-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const put = (name: string, content: unknown): string => {
  const path = join(dir, name);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(
    path,
    typeof content === "string" ? content : JSON.stringify(content),
  );
  return path;
};
const near = (a: number | undefined, b: number, slack = 1e-9): void =>
  assert.ok(Math.abs((a ?? NaN) - b) < slack, `${a} is not ${b}`);

describe("motion blur on the command line", () => {
  it("is not there unless asked for", () => {
    const plain = parseMovieArgs(["a.shape"]);
    assert.deepEqual([plain.shutter, plain.samples], [0, 1]);
    assert.deepEqual(shutterOffsets(plain.shutter, plain.samples), [0]);
  });

  it("takes a shutter and a count, and either gives the other a value", () => {
    const both = parseMovieArgs([
      "a.shape",
      "--shutter",
      "0.25",
      "--samples",
      "8",
    ]);
    assert.deepEqual([both.shutter, both.samples], [0.25, 8]);
    const open = parseMovieArgs(["a.shape", "--shutter", "1"]);
    assert.deepEqual([open.shutter, open.samples], [1, DEFAULT_SAMPLES]);
    const many = parseMovieArgs(["a.movie.json", "--samples", "2"]);
    assert.deepEqual([many.shutter, many.samples], [DEFAULT_SHUTTER, 2]);
  });

  it("refuses a shutter outside 0 to 1 and a count outside 1 to 8", () => {
    for (const shutter of ["1.01", "-0.1", "half", "1e-1", ""])
      assert.throws(
        () => parseMovieArgs(["a.shape", `--shutter=${shutter}`]),
        (error) =>
          error instanceof UsageError && /--shutter/.test(error.message),
        shutter,
      );
    for (const samples of ["0", String(MOST_SAMPLES + 1), "2.5", "-2", "x"])
      assert.throws(
        () => parseMovieArgs(["a.shape", `--samples=${samples}`]),
        (error) =>
          error instanceof UsageError && /--samples/.test(error.message),
        samples,
      );
  });
});

describe("the pictures of a blurred frame", () => {
  it("are all inside the frame, the first at its own time", () => {
    assert.deepEqual(shutterOffsets(0.5, 4), [0, 0.125, 0.25, 0.375]);
    assert.deepEqual(shutterOffsets(1, 2), [0, 0.5]);
    for (let samples = 2; samples <= MOST_SAMPLES; samples++)
      for (const shutter of [0.1, 0.5, 1]) {
        const offsets = shutterOffsets(shutter, samples);
        assert.equal(offsets.length, samples);
        assert.equal(offsets[0], 0);
        assert.ok(offsets.every((offset) => offset < shutter));
      }
    // (A shutter that is shut, or one picture, is no blur.)
    assert.deepEqual(shutterOffsets(0, 8), [0]);
    assert.deepEqual(shutterOffsets(1, 1), [0]);
  });

  it("are a .shape at the frame's time and a little later", () => {
    const plan = planFrames({ fps: 30, from: 2, to: 4 }, 6);
    const shown = shapeBlurShown(plan, 3, shutterOffsets(0.5, 2));
    assert.deepEqual(shown, [
      { layers: [{ scene: "", time: 2 + 3 / 30, weight: 1 }] },
      { layers: [{ scene: "", time: 2 + 3.25 / 30, weight: 1 }] },
    ]);
    // Each from the frame's own number: frame 3 is the same pictures
    // whichever frames were made before it.
    assert.deepEqual(shapeBlurShown(plan, 3, [0, 0.25]), shown);
  });

  // Four shots of two scenes at 24 a second: a cut into the second (at half
  // speed), a cut into the third (a freeze), and a dissolve into the fourth.
  const spec: MovieSpec = {
    fps: 24,
    scenes: [
      { name: "a", source: "a.shape" },
      { name: "b", source: "b.shape" },
    ],
    shots: [
      { name: "one", scene: "a", frames: 24 },
      { name: "two", scene: "b", in: 1, frames: 24, speed: 0.5 },
      { name: "three", scene: "a", in: 3, frames: 24, speed: 0 },
      {
        name: "four",
        scene: "b",
        in: 5,
        frames: 24,
        transition: { kind: "dissolve", frames: 12 },
      },
    ],
  };
  const timeline = compileMovie(spec);
  const offsets = shutterOffsets(1, 4);

  it("are a shot later in its own source, at its own speed", () => {
    const one = movieBlurShown(timeline, 10, offsets);
    assert.deepEqual(one[0], movieShown(timeline, 10));
    one.forEach((shown, index) => {
      assert.equal(shown.layers.length, 1);
      assert.equal(shown.layers[0]?.scene, "a");
      near(shown.layers[0]?.time, (10 + index / 4) / 24);
    });
    // The second shot's 7th frame, at half speed from 1 s.
    movieBlurShown(timeline, 30, offsets).forEach((shown, index) =>
      near(shown.layers[0]?.time, 1 + ((6 + index / 4) * 0.5) / 24),
    );
  });

  it("never show the shot after a cut", () => {
    // Frame 23 is the first shot's last; frame 24 is the second's first.
    const last = movieBlurShown(timeline, 23, offsets);
    assert.equal(last.length, 4);
    last.forEach((shown, index) => {
      assert.deepEqual(
        shown.layers.map((layer) => layer.scene),
        ["a"],
      );
      // (It goes on as it was going, in its own scene.)
      near(shown.layers[0]?.time, (23 + index / 4) / 24);
    });
    const first = movieBlurShown(timeline, 24, offsets);
    assert.ok(first.every((shown) => shown.layers[0]?.scene === "b"));
    assert.equal(first[0]?.layers[0]?.time, 1);
    // The second shot's last, at its own half speed.
    movieBlurShown(timeline, 47, offsets).forEach((shown, index) => {
      assert.equal(shown.layers[0]?.scene, "b");
      near(shown.layers[0]?.time, 1 + ((23 + index / 4) * 0.5) / 24);
    });
  });

  it("are one picture where nothing moves", () => {
    const frozen = movieBlurShown(timeline, 50, offsets);
    assert.equal(frozen.length, 4);
    assert.deepEqual(distinctShown(frozen), [movieShown(timeline, 50)]);
    assert.equal(
      distinctShown(movieBlurShown(timeline, 10, offsets)).length,
      4,
    );
  });

  it("keep a transition's mix through the frame, and move both shots", () => {
    const at = timeline.transitions[0]?.start ?? 0;
    const base = movieShown(timeline, at + 3);
    assert.equal(base.layers.length, 2);
    const shown = movieBlurShown(timeline, at + 3, offsets);
    shown.forEach((one, index) => {
      assert.deepEqual(one.mix, base.mix);
      assert.deepEqual(
        one.layers.map(({ scene, weight }) => ({ scene, weight })),
        base.layers.map(({ scene, weight }) => ({ scene, weight })),
      );
      // The leaving shot is frozen; the arriving one plays at real time.
      assert.equal(one.layers[0]?.time, base.layers[0]?.time);
      near(one.layers[1]?.time, (base.layers[1]?.time ?? 0) + index / 4 / 24);
    });
  });
});

describe("the mean of a frame's pictures", () => {
  const picture = (...pixels: [number, number, number][]): Uint8ClampedArray =>
    Uint8ClampedArray.from(pixels.flatMap((pixel) => [...pixel, 255]));

  it("is the picture itself where they are all the same", () => {
    // Every value a picture can have, in each of the three.
    const every = Uint8ClampedArray.from({ length: 256 * 4 }, (_, index) =>
      index % 4 === 3 ? 255 : (index >> 2) % 256,
    );
    for (const count of [1, 3, MOST_SAMPLES]) {
      const sum = frameSum(256);
      for (let index = 0; index < count; index++) sum.add(every);
      const mean = new Uint8ClampedArray(256 * 4);
      sum.mean(mean);
      assert.deepEqual(mean, every);
    }
  });

  it("is of their light, not of their numbers, and is opaque", () => {
    const sum = frameSum(2);
    sum.add(picture([0, 0, 0], [255, 0, 10]));
    sum.add(picture([255, 255, 255], [255, 0, 30]));
    const mean = new Uint8ClampedArray(8);
    sum.mean(mean);
    // Half of white's light is 188 in sRGB, not 128.
    assert.deepEqual([...mean.subarray(0, 4)], [188, 188, 188, 255]);
    assert.deepEqual([mean[4], mean[5], mean[7]], [255, 0, 255]);
    assert.ok((mean[6] ?? 0) > 20 && (mean[6] ?? 0) < 30);
  });

  it("refuses a picture of another size, too many, and none", () => {
    const sum = frameSum(2);
    assert.throws(() => sum.add(new Uint8ClampedArray(4)), /8 bytes, not 4/);
    assert.throws(() => sum.mean(new Uint8ClampedArray(8)), /one picture/);
    for (let index = 0; index < MOST_SAMPLES; index++)
      sum.add(new Uint8ClampedArray(8));
    assert.throws(() => sum.add(new Uint8ClampedArray(8)), /at most/);
  });
});

describe("how much a movie may load", () => {
  const movie = (count: number, source: string): MovieSpec => ({
    fps: 24,
    scenes: Array.from({ length: count }, (_, index) => ({
      name: `s${index}`,
      source,
    })),
    shots: Array.from({ length: count }, (_, index) => ({
      scene: `s${index}`,
      frames: 2,
    })),
  });

  it(`is ${MOST_SCENES} scenes, counted before any is read`, () => {
    put("many/cube.shape", "cube");
    const most = readMovie(
      put("many/most.movie.json", movie(MOST_SCENES, "cube.shape")),
    );
    assert.equal(most.scenes.size, MOST_SCENES);
    // (None of these is there: the count is told, not a missing file.)
    assert.throws(
      () =>
        readMovie(
          put("many/over.movie.json", movie(MOST_SCENES + 1, "gone.shape")),
        ),
      /65 scenes is more than the 64 one movie may have/,
    );
  });

  it("is 8 MB of scenes together, by their sizes, before any is read", () => {
    // Each is a script's size; together they are too much. The file is not
    // text in UTF-8, which reading any one of them would say instead.
    const each = 199_000;
    const count = Math.floor(MOST_SOURCE_BYTES / each) + 1;
    put("heavy/big.shape", "");
    writeFileSync(join(dir, "heavy/big.shape"), Buffer.alloc(each, 0xff));
    assert.ok(count <= MOST_SCENES);
    assert.throws(
      () => readMovie(put("heavy/over.movie.json", movie(count, "big.shape"))),
      new RegExp(
        `the scenes are ${count * each} bytes together: ${MOST_SOURCE_BYTES} at most`,
      ),
    );
    assert.throws(
      () =>
        readMovie(put("heavy/under.movie.json", movie(count - 1, "big.shape"))),
      /not text in UTF-8/,
    );
  });
});

/** A sound that is one level throughout, so that a sample tells its gain. */
const level = (
  seconds: number,
  value: number,
  sampleRate = CUE_RATE,
): MixedSound => {
  const channel = new Float32Array(Math.round(seconds * sampleRate)).fill(
    value,
  );
  return { audio: [channel, channel.slice()], sampleRate };
};
/** A sound whose sample at `t` seconds is `t / 1000`: it tells its own time
 *  (and is never loud enough for the mix to turn it down). */
const ramp = (seconds: number, sampleRate = CUE_RATE): MixedSound => {
  const channel = Float32Array.from(
    { length: Math.round(seconds * sampleRate) },
    (_, index) => index / sampleRate / 1000,
  );
  return { audio: [channel, channel.slice()], sampleRate };
};

const moving = (seconds: number): string => `animate {
    key 0 orientation 0
    key ${seconds} orientation 0.5
    cube
}`;
const SCORE = `jingle {\n    tempo 120\n    vibraphone "C4 E4 G4 C5" 0.7\n}\n${moving(2)}`;
/** 0.3 s of a 220 Hz tone at the lines' rate, as a line's `audio`. */
const TONE = encodeLineAudio(
  Float32Array.from(
    { length: 0.3 * LINE_AUDIO_RATE },
    (_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / LINE_AUDIO_RATE),
  ),
);
/** A recorded line at 0.5 s, and no music: speech alone. */
const voice = (seconds: number): string => `dialogue {
line "lead" at 0.5 "あ" audio "${TONE}"
}
rig anime {
 name "lead"
}
${moving(seconds)}`;

describe("a cue list", () => {
  put("cues/music.shape", SCORE);
  put("cues/sub/hello.shape", voice(8));
  put("cues/crash.shape", SCORE);
  const list = {
    sources: {
      theme: { kind: "score", shape: "music.shape" },
      hello: { kind: "voice", shape: "sub/hello.shape" },
      crash: { kind: "effect", shape: "crash.shape" },
    },
    cues: [
      { source: "theme", at: 0, gain: 0.8, fadeIn: 0.5, fadeOut: 1 },
      { source: "hello", at: 3.2 },
      { source: "crash", at: 7, trim: 0.1, duration: 1.5 },
      { source: "theme", at: 8 },
    ],
  };

  it("is read with its sources, from its own directory", () => {
    const file = readCues(put("cues/film.cues.json", list));
    assert.deepEqual(file.cues, list.cues);
    assert.deepEqual(
      [...file.sources].map(([name, { kind, path }]) => [name, kind, path]),
      [
        ["theme", "score", join(dir, "cues/music.shape")],
        ["hello", "voice", join(dir, "cues/sub/hello.shape")],
        ["crash", "effect", join(dir, "cues/crash.shape")],
      ],
    );
    assert.equal(file.sources.get("theme")?.script, SCORE);
  });

  it("is an --audio by its name, and a plain .json is not", () => {
    assert.equal(
      parseMovieArgs(["a.shape", "--audio", "Film.CUES.json"]).audio,
      "Film.CUES.json",
    );
    assert.throws(
      () => parseMovieArgs(["a.shape", "--audio", "film.json"]),
      /--audio is a \.wav, a \.shape or a \.cues\.json file/,
    );
    assert.throws(
      () => parseMovieArgs(["a.shape", "--audio", "a.cues.json", "--silent"]),
      UsageError,
    );
  });

  it("is refused for what is wrong with it", () => {
    const bad = (change: (copy: typeof list) => unknown): string =>
      put("cues/bad.cues.json", change(structuredClone(list)));
    const wrong: [(copy: typeof list) => unknown, RegExp][] = [
      [() => "{", /not JSON/],
      [() => [], /is not one/],
      [(copy) => ({ ...copy, fps: 24 }), /the cue list has "fps"/],
      [(copy) => ({ ...copy, cues: [] }), /has no cue/],
      [
        (copy) => {
          copy.sources.theme.kind = "music";
          return copy;
        },
        /source "theme" has a "kind" that is score, voice or effect, not "music"/,
      ],
      [
        (copy) => {
          copy.sources.theme.shape = "music.wav";
          return copy;
        },
        /source "theme" has a \.shape file/,
      ],
      [
        (copy) => {
          copy.sources.theme.shape = "gone.shape";
          return copy;
        },
        /source "theme" is not there/,
      ],
      [
        (copy) => {
          copy.cues[1] = { source: "helo", at: 1 };
          return copy;
        },
        /cue 2 plays "helo", which is not a source: there are theme, hello, crash/,
      ],
      [
        (copy) => {
          copy.cues.splice(1, 1);
          return copy;
        },
        /source "hello" is played by no cue/,
      ],
      [
        (copy) => {
          Object.assign(copy.cues[0] ?? {}, { fadeout: 1 });
          return copy;
        },
        /cue 1 has "fadeout"/,
      ],
      [
        (copy) => {
          Object.assign(copy.cues[2] ?? {}, { at: undefined });
          return copy;
        },
        /cue 3 has no "at"/,
      ],
      [
        (copy) => {
          Object.assign(copy.cues[2] ?? {}, { at: -1 });
          return copy;
        },
        /cue 3 has a "at" from 0 to 600 s, not -1/,
      ],
      [
        (copy) => {
          Object.assign(copy.cues[2] ?? {}, { duration: 0 });
          return copy;
        },
        /cue 3 has a "duration"/,
      ],
      [
        (copy) => {
          Object.assign(copy.cues[0] ?? {}, { gain: "loud" });
          return copy;
        },
        /cue 1 has a "gain" from 0 to 8, not "loud"/,
      ],
    ];
    for (const [change, message] of wrong)
      assert.throws(() => readCues(bad(change)), message);
    assert.throws(
      () => readCues(join(dir, "cues/none.cues.json")),
      /the cue list is not there/,
    );
  });

  it(`has ${MOST_SCENES} sources at most, counted before any is read`, () => {
    const names = Array.from(
      { length: MOST_SCENES + 1 },
      (_, index) => `s${index}`,
    );
    assert.throws(
      () =>
        readCues(
          put("cues/many.cues.json", {
            sources: Object.fromEntries(
              names.map((name) => [
                name,
                { kind: "effect", shape: "gone.shape" },
              ]),
            ),
            cues: names.map((source) => ({ source, at: 0 })),
          }),
        ),
      /65 sources is more than the 64 one cue list may have/,
    );
  });

  /** A list of cues over sounds made here, by name and kind. */
  const made = (
    kinds: Record<string, "score" | "voice" | "effect">,
    cues: CueFile["cues"],
  ): CueFile => ({
    sources: new Map(
      Object.entries(kinds).map(([name, kind]) => [
        name,
        { kind, path: `/${name}.shape`, script: "" },
      ]),
    ),
    cues,
  });
  const at = (sound: MixedSound, seconds: number): number =>
    sound.audio[0][Math.round(seconds * sound.sampleRate)] as number;

  it("lays each sound at its time, the scores down under the voices", () => {
    const file = made({ theme: "score", hello: "voice", crash: "effect" }, [
      { source: "theme", at: 0 },
      { source: "hello", at: 4 },
      { source: "crash", at: 8, gain: 0.5 },
    ]);
    const mix = mixCues(
      file,
      new Map([
        ["theme", level(12, 0.2)],
        ["hello", level(2, 0)],
        ["crash", level(1, 0.4)],
      ]),
      { duration: 10 },
    );
    assert.equal(mix.sampleRate, CUE_RATE);
    assert.equal(mix.audio[0].length, 10 * CUE_RATE);
    near(at(mix, 1), 0.2, 1e-6);
    near(at(mix, 5), 0.2 * CUE_DUCK, 1e-6);
    near(at(mix, 7), 0.2, 1e-6);
    near(at(mix, 8.5), 0.2 + 0.4 * 0.5, 1e-6);
    near(at(mix, 9.5), 0.2, 1e-6);
  });

  it("starts a part of a long sound at the part's first frame", () => {
    // A sound far longer than the part, laid 1 s in after 2 s of its own.
    const file = made({ long: "effect" }, [{ source: "long", at: 1, trim: 2 }]);
    const sounds = new Map([["long", ramp(300)]]);
    const whole = mixCues(file, sounds, { duration: 120 });
    const part = mixCues(file, sounds, { duration: 120, from: 60, until: 61 });
    assert.equal(part.audio[0].length, CUE_RATE);
    // Its first sample is the timeline's 60 s: 61 s into the sound.
    near(part.audio[0][0], 0.061, 1e-6);
    near(part.audio[0][CUE_RATE / 2], 0.0615, 1e-6);
    assert.deepEqual(
      part.audio[0],
      whole.audio[0].slice(60 * CUE_RATE, 61 * CUE_RATE),
    );
    // So ffmpeg is told to cut nothing more from it, whatever --from was.
    const plan = planFrames({ fps: 30, from: 60, to: 61 }, 120);
    const args = ffmpegArgs({
      plan,
      draft: false,
      part: join(dir, "part.mp4"),
      audio: join(dir, "part.wav"),
      audioFrom: 0,
    });
    assert.match(
      args[args.indexOf("-af") + 1] ?? "",
      /^atrim=start=0\.000000:duration=1\.000000,/,
    );
  });

  it("keeps speech at its own rate in time, in both ears", () => {
    // Speech alone is made at half the mix's rate, the same in both ears.
    const file = made({ said: "voice" }, [{ source: "said", at: 2, trim: 1 }]);
    const mix = mixCues(file, new Map([["said", ramp(4, MIX_RATE)]]), {
      duration: 10,
    });
    assert.equal(mix.sampleRate, CUE_RATE);
    assert.equal(at(mix, 1.9), 0);
    near(at(mix, 2), 0.001, 1e-7);
    near(at(mix, 3.5), 0.0025, 1e-7);
    // (3 s of it are left after the trim, not 6.)
    near(at(mix, 4.99), 0.00399, 1e-6);
    assert.equal(at(mix, 5.1), 0);
    assert.deepEqual(mix.audio[1], mix.audio[0]);
  });

  it("is refused for a movie longer than a mix, and for a cue past its sound", () => {
    const file = made({ one: "effect" }, [{ source: "one", at: 0, trim: 5 }]);
    assert.throws(
      () => mixCues(file, new Map([["one", level(1, 0.1)]]), { duration: 601 }),
      /a movie of 600 s at most, and this one is 601 s/,
    );
    assert.throws(
      () => mixCues(file, new Map([["one", level(1, 0.1)]]), { duration: 10 }),
      /the cues could not be mixed: cue 1: nothing of the sound is left/,
    );
    assert.throws(
      () => mixCues(file, new Map(), { duration: 10 }),
      /cue 1: source "one" has no sound/,
    );
  });

  it("renders its sources, and a part of the movie's sound as a WAV", async () => {
    const file = readCues(put("cues/film.cues.json", list));
    const sounds = await renderCueSources(file);
    assert.deepEqual([...sounds.keys()], ["theme", "hello", "crash"]);
    const theme = sounds.get("theme")?.sound;
    const hello = sounds.get("hello")?.sound;
    assert.ok(theme && hello);
    assert.equal(theme.audio[0].length / theme.sampleRate, 2);
    // Speech alone: at its own rate, 8 s of it, the same in both ears.
    assert.equal(hello.sampleRate, MIX_RATE);
    assert.equal(hello.audio[0].length, 8 * MIX_RATE);
    assert.deepEqual(hello.audio[1], hello.audio[0]);
    assert.ok(hello.audio[0].subarray(0.5 * MIX_RATE).some((one) => one !== 0));
    assert.equal(sounds.get("hello")?.unheard, 0);

    const part = await soundOfCues(file, { duration: 12, from: 3, until: 5 });
    assert.equal(part.seconds, 2);
    assert.equal(part.unheard, 0);
    assert.equal(part.wav.length, 44 + 2 * CUE_RATE * 4);
    // The line is at 3.7 s of the timeline: 0.7 s into this part, after
    // silence (the theme's first cue ended at 2 s).
    const samples = new Int16Array(
      part.wav.buffer,
      part.wav.byteOffset + 44,
      2 * CUE_RATE * 2,
    );
    const loudest = (from: number, to: number): number =>
      samples
        .subarray(from * CUE_RATE * 2, to * CUE_RATE * 2)
        .reduce((most, one) => Math.max(most, Math.abs(one)), 0);
    assert.equal(loudest(0, 0.69), 0);
    assert.ok(loudest(0.7, 1) > 3000);
    assert.equal(loudest(1.2, 2), 0);
  });

  it("refuses a source with no sound, and too much sound before rendering", async () => {
    const one = (script: string): CueFile => ({
      sources: new Map([
        ["one", { kind: "effect", path: "/one.shape", script }],
      ]),
      cues: [{ source: "one", at: 0 }],
    });
    await assert.rejects(
      renderCueSources(one("cube")),
      /source "one" stands still/,
    );
    await assert.rejects(
      renderCueSources(one(moving(2))),
      /source "one" has no sound to render/,
    );
    await assert.rejects(
      renderCueSources(one(`${SCORE}\n}`)),
      /source "one" could not be read/,
    );
    await assert.rejects(
      renderCueSources(one(voice(601))),
      /source "one" moves for 601 s/,
    );
    // Three scores of 250 s are more than a cue list holds; told from the
    // scripts, at once. Speech alone is half the samples: three of it fit.
    const three = (script: string): CueFile => ({
      sources: new Map(
        ["a", "b", "c"].map((name) => [
          name,
          { kind: "effect" as const, path: `/${name}.shape`, script },
        ]),
      ),
      cues: ["a", "b", "c"].map((source) => ({ source, at: 0 })),
    });
    assert.ok(3 * 250 * CUE_RATE > MOST_CUE_SAMPLES);
    assert.ok(3 * 250 * MIX_RATE <= MOST_CUE_SAMPLES);
    const long = SCORE.replace(moving(2), moving(250));
    const began = Date.now();
    await assert.rejects(
      renderCueSources(three(long)),
      /the sources are 750 s of sound together .*: 600 s at most for one cue list/,
    );
    assert.ok(Date.now() - began < 5000);
    const spoken = await renderCueSources(three(voice(250)));
    assert.equal(spoken.get("c")?.sound.audio[0].length, 250 * MIX_RATE);
  });
});
