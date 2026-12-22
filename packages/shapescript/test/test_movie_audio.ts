// The sound of a movie, made away from a page (`mixMovieAudio`,
// `renderMovieAudio` on `./sound`; SOUND-EXPORT.md): the viewers' mix of the
// music, the notes impacts strike and the recorded lines, cut to a part of
// the motion and to a whole number of the movie's frames. What must hold:
// the same scene gives the same bytes; a part is the same samples as that
// part of the whole; the sound is as long as the frames and never plays past
// the motion's end; the music goes down under the lines; a line with no
// recorded sound is told, not silently missing; and what cannot be is
// refused before anything is rendered.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { LINE_AUDIO_RATE, encodeLineAudio } from "../src/shapescript/dialogue";
import {
  MIX_RATE,
  MOVIE_AUDIO_FADE,
  MOVIE_AUDIO_MAX_FPS,
  MOVIE_AUDIO_MAX_SAMPLES,
  MOVIE_AUDIO_MAX_SECONDS,
  encodeWav,
  mixModelAudio,
  mixMovieAudio,
  movieFrameCount,
  renderMovieAudio,
  type MixedSound,
  type MovieAudioScene,
} from "../src/sound";

/** A script's scene and the length of its motion. */
const sceneOf = (
  script: string,
): { scene: MovieAudioScene; duration: number; done: () => void } => {
  const model = astToThreeJS(parseShapeScript(script));
  return {
    scene: sceneInfoOf(model),
    duration: animationOf(model)?.duration ?? 0,
    done: () => disposeObject3D(model),
  };
};

/** 0.3 s of a 220 Hz tone at the lines' rate, as a line's `audio`. */
const TONE = encodeLineAudio(
  Float32Array.from(
    { length: 0.3 * LINE_AUDIO_RATE },
    (_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / LINE_AUDIO_RATE),
  ),
);
/** A recorded line at 2 s and the device's own at 4 s, in a motion of 6 s. */
const TALK = `dialogue {
duck 0.25
speech device
line "lead" at 2 "あ" audio "${TONE}"
line "lead" at 4 for 1 "Hi"
}
rig anime {
 name "lead"
}`;
const RATE = 8000;
/** Music that is one level throughout, so that a sample tells its gain. */
const level = (seconds: number, value = 0.5): MixedSound => {
  const channel = new Float32Array(Math.round(seconds * RATE)).fill(value);
  return { audio: [channel, channel.slice()], sampleRate: RATE };
};
/** A ball dropped 2 m on a bar that sounds: one note, at about 0.64 s. */
const DROP = `physics {
    duration 3
    gravity 9.8
    restitution 0
    box {
        name "bar"
        position 0 -0.1 0
        size 2 0.2 2
        sound marimba "C5"
    }
    ball {
        radius 0.25
        position 0 2.25 0
    }
}`;
const loudest = (samples: Float32Array, from: number, until: number): number =>
  samples
    .subarray(from, until)
    .reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

describe("a movie's sound: the mix, cut", () => {
  it("is the viewers' mix of one playthrough, the music down under each line and the recorded line in", () => {
    const { scene, duration, done } = sceneOf(TALK);
    assert.equal(duration, 6);
    const music = level(6);
    const movie = mixMovieAudio(scene, music, { duration, fade: 0 });
    const whole = mixModelAudio({
      duration,
      music,
      ...(scene.dialogue ? { dialogue: scene.dialogue } : {}),
    });
    assert.equal(movie.sampleRate, RATE);
    assert.deepEqual(movie.audio, whole.audio);
    assert.equal(movie.seconds, 6);
    assert.deepEqual([movie.from, movie.until], [0, 6]);
    assert.equal(movie.frames, undefined);
    const at = (t: number) => movie.audio[0][Math.round(t * RATE)] as number;
    assert.ok(Math.abs(at(1) - 0.5) < 1e-6, "full before a line");
    assert.ok(Math.abs(at(4.5) - 0.125) < 1e-6, `ducked ${at(4.5)}`);
    let voice = 0;
    for (let t = 2; t < 2.3; t += 1 / RATE)
      voice = Math.max(voice, Math.abs(at(t) - 0.125));
    assert.ok(voice > 0.3, `voice ${voice}`);
    done();
  });

  it("tells which lines are in it and which have no sound to put there", () => {
    const { scene, duration, done } = sceneOf(TALK);
    const whole = mixMovieAudio(scene, undefined, { duration });
    assert.deepEqual(
      whole.heard.map((line) => [line.start, line.voice]),
      [[2, "recorded"]],
    );
    assert.deepEqual(
      whole.unheard.map((line) => [line.start, line.voice]),
      [[4, "device"]],
    );
    // Only the lines said during the part.
    const part = mixMovieAudio(scene, undefined, {
      duration,
      from: 3,
      until: 5,
    });
    assert.equal(part.heard.length, 0);
    assert.equal(part.unheard.length, 1);
    // A line already under way where the part starts is one of them: its
    // sound is in the part (the recorded line at 2 s), or missing from it
    // (the device's, from 4 s to 5 s).
    const cutOf = (from: number, until: number) =>
      mixMovieAudio(scene, undefined, { duration, from, until });
    const told = (from: number, until: number): [number[], number[]] => {
      const cut = cutOf(from, until);
      return [
        cut.heard.map((line) => line.start),
        cut.unheard.map((line) => line.start),
      ];
    };
    const [recorded] = whole.heard;
    assert.ok(recorded && recorded.end > 2.15, `ends at ${recorded?.end}`);
    assert.deepEqual(told(2.1, 2.15), [[2], []]);
    assert.ok(
      loudest(cutOf(2.1, 2.15).audio[0], 0, 0.05 * MIX_RATE) > 0.3,
      "and it is heard there",
    );
    assert.deepEqual(told(4.5, 4.75), [[], [4]]);
    assert.deepEqual(told(1, 4.5), [[2], [4]]);
    // A line that ends where the part starts, or starts where it ends, is
    // not.
    assert.deepEqual(told(5, 6), [[], []]);
    assert.deepEqual(told(recorded.end, 4), [[], []]);
    assert.deepEqual(told(0.5, 2), [[], []]);
    // No music: the lines alone, at the mix's own rate.
    assert.equal(whole.sampleRate, MIX_RATE);
    assert.ok(loudest(whole.audio[0], 2 * MIX_RATE, 2.3 * MIX_RATE) > 0.3);
    assert.equal(loudest(whole.audio[0], 3 * MIX_RATE, 6 * MIX_RATE), 0);
    done();
  });

  it('with duck "heard", keeps the music up under a line that is not in the movie', () => {
    const { scene, duration, done } = sceneOf(TALK);
    const movie = mixMovieAudio(scene, level(6), { duration, duck: "heard" });
    const at = (t: number) => movie.audio[0][Math.round(t * RATE)] as number;
    assert.ok(Math.abs(at(4.5) - 0.5) < 1e-6, `not ducked ${at(4.5)}`);
    // (Just after the recorded line's 0.3 s, before the music comes back.)
    assert.ok(Math.abs(at(2.4) - 0.125) < 1e-6, `ducked ${at(2.4)}`);
    assert.equal(movie.unheard.length, 1, "and is still told");
    done();
  });

  it("cuts a part that is the same samples as that part of the whole", () => {
    const { scene, duration, done } = sceneOf(TALK);
    const music = level(6);
    const whole = mixMovieAudio(scene, music, { duration, fade: 0 });
    const part = mixMovieAudio(scene, music, {
      duration,
      from: 1.5,
      until: 3,
      fade: 0,
    });
    assert.equal(part.audio[0].length, 1.5 * RATE);
    assert.equal(part.seconds, 1.5);
    for (const side of [0, 1] as const)
      assert.deepEqual(
        part.audio[side],
        whole.audio[side].slice(1.5 * RATE, 3 * RATE),
      );
    done();
  });

  it("fades in and out at its ends, and nowhere else", () => {
    const music = level(2);
    const plain = mixMovieAudio({}, music, { duration: 2, fade: 0 });
    const faded = mixMovieAudio({}, music, { duration: 2 });
    const ramp = Math.round(MOVIE_AUDIO_FADE * RATE);
    const [left] = faded.audio;
    const end = left.length - 1;
    assert.equal(left[0], 0);
    assert.equal(left[end], 0);
    assert.ok(Math.abs((left[ramp / 2] as number) - 0.25) < 1e-6);
    assert.ok(Math.abs((left[end - ramp / 2] as number) - 0.25) < 1e-6);
    assert.deepEqual(
      left.slice(ramp, left.length - ramp),
      plain.audio[0].slice(ramp, left.length - ramp),
    );
    // Never more than half of a short movie at each end.
    const short = mixMovieAudio({}, music, {
      duration: 2,
      until: 10 / RATE,
      fade: 1,
    });
    assert.equal(short.audio[0].length, 10);
    assert.equal(short.audio[0][0], 0);
    assert.ok(Math.abs((short.audio[0][4] as number) - 0.4) < 1e-6);
  });

  it("is as long as a whole number of the movie's frames, and silent past the motion's end", () => {
    // 0.99 s is 30 frames at 30 a second: 1 s of sound, the last 0.01 s of
    // it silence, though the music rings on past the motion.
    const movie = mixMovieAudio({}, level(3), {
      duration: 0.99,
      fps: 30,
      fade: 0,
    });
    assert.equal(movie.frames, 30);
    assert.equal(movie.audio[0].length, RATE);
    assert.equal(movie.seconds, 1);
    assert.equal(movie.audio[0][0.99 * RATE - 1], 0.5);
    assert.equal(loudest(movie.audio[0], 0.99 * RATE, RATE), 0);
    // A rate the frames do not divide: the nearest sample.
    const ntsc = mixMovieAudio({}, level(3), {
      duration: 3,
      from: 1,
      until: 2,
      fps: 30000 / 1001,
    });
    assert.equal(ntsc.frames, 30);
    assert.equal(ntsc.audio[0].length, Math.round((30 * 1001 * RATE) / 30000));
    // The frames are counted as the movie's own are: the fewest that cover
    // the part. 1.01 s at 24 a second is 25 frames, not the nearest 24.
    assert.equal(movieFrameCount(1.01, 24), 25);
    assert.equal(movieFrameCount(1, 24), 24);
    assert.equal(movieFrameCount(0.001, 24), 1);
    assert.equal(movieFrameCount(3, 30), 90);
    const odd = mixMovieAudio({}, level(3), {
      duration: 1.01,
      fps: 24,
      fade: 0,
    });
    assert.equal(odd.frames, 25);
    assert.equal(odd.audio[0].length, Math.round((25 / 24) * RATE));
    // Without frames, the music's tail past the motion is cut too.
    assert.equal(
      mixMovieAudio({}, level(3), { duration: 2 }).audio[0].length,
      2 * RATE,
    );
  });

  it("is silent past until, in the last frame's share too, though the motion goes on", () => {
    const { scene, duration, done } = sceneOf(TALK);
    // 1.01 s of a part from 1.5 s, at 24 frames a second: 25 frames, the
    // sound of the motion's next 0.03 s left out of them. The recorded line
    // at 2 s is under way at the cut.
    const options = { duration, from: 1.5, until: 2.51, fps: 24 };
    const stop = 1.01 * RATE;
    const movie = mixMovieAudio(scene, level(6), { ...options, fade: 0 });
    const length = Math.round((25 / 24) * RATE);
    assert.equal(movie.frames, 25);
    assert.equal(movie.until, 2.51);
    assert.ok(length > stop);
    for (const side of [0, 1] as const) {
      assert.equal(movie.audio[side].length, length);
      assert.notEqual(movie.audio[side][stop - 1], 0);
      assert.equal(loudest(movie.audio[side], stop, length), 0);
    }
    // The fade out ends where the sound does, not in the silence.
    const faded = mixMovieAudio({}, level(6), options);
    const ramp = Math.round(MOVIE_AUDIO_FADE * RATE);
    const [left] = faded.audio;
    assert.ok(Math.abs((left[stop - 1] as number) - 0) < 1e-6);
    assert.ok(Math.abs((left[stop - 1 - ramp / 2] as number) - 0.25) < 1e-6);
    assert.equal(left[stop - 1 - ramp], 0.5);
    assert.equal(loudest(left, stop, left.length), 0);
    done();
  });

  it("does not change what it is handed, and gives the same samples again", () => {
    const { scene, duration, done } = sceneOf(TALK);
    const music = level(6);
    const before = music.audio[0].slice();
    const one = mixMovieAudio(scene, music, { duration, from: 1, fps: 24 });
    const two = mixMovieAudio(scene, music, { duration, from: 1, fps: 24 });
    assert.deepEqual(music.audio[0], before);
    assert.deepEqual(encodeWav(one), encodeWav(two));
    assert.notEqual(one.audio[0], two.audio[0]);
    done();
  });

  it("refuses a span, a length or a frame rate that cannot be", async () => {
    const bad = [
      { duration: 0 },
      { duration: Number.NaN },
      { duration: 2, from: -0.1 },
      { duration: 2, from: 1, until: 1 },
      { duration: 2, until: 2.5 },
      { duration: 2, fps: 0 },
      { duration: 2, fps: 0.5 },
      { duration: 2, fps: MOVIE_AUDIO_MAX_FPS + 1 },
      { duration: 2, fps: Number.NaN },
      { duration: MOVIE_AUDIO_MAX_SECONDS + 1 },
      { duration: 1e12, until: 1 },
      { duration: 2, fade: -1 },
      { duration: 2, from: Number.POSITIVE_INFINITY },
    ];
    for (const options of bad)
      assert.throws(
        () => mixMovieAudio({}, undefined, options),
        RangeError,
        JSON.stringify(options),
      );
    // (A frame count's rounding past the end is not one of them.)
    assert.equal(
      mixMovieAudio({}, undefined, { duration: 2, until: 2 + 1e-9 }).until,
      2,
    );
    assert.equal(
      mixMovieAudio({}, undefined, { duration: 2, fps: MOVIE_AUDIO_MAX_FPS })
        .frames,
      2 * MOVIE_AUDIO_MAX_FPS,
    );
    // Music that is too much to mix, or at a rate that cannot be: refused
    // before the mix is made. (Its samples are never read: a stand-in.)
    const standIn = (length: number, sampleRate: number): MixedSound => {
      const channel = { length } as Float32Array<ArrayBuffer>;
      return { audio: [channel, channel], sampleRate };
    };
    for (const [length, rate] of [
      [MOVIE_AUDIO_MAX_SAMPLES + 1, RATE],
      [1, MOVIE_AUDIO_MAX_SAMPLES],
      [1, 0],
      [1, Number.NaN],
      [1, Number.POSITIVE_INFINITY],
    ] as const)
      assert.throws(
        () => mixMovieAudio({}, standIn(length, rate), { duration: 2 }),
        RangeError,
        `${length} samples at ${rate}`,
      );
    // A scene with no sound is told too, though it has no sound track.
    for (const options of bad)
      await assert.rejects(
        renderMovieAudio({}, options),
        RangeError,
        JSON.stringify(options),
      );
    // Before the music is rendered.
    const { scene, done } = sceneOf(DROP);
    let rendered = 0;
    await assert.rejects(
      renderMovieAudio(scene, {
        duration: 3,
        until: 4,
        render: async () => {
          rendered++;
          return level(3);
        },
      }),
      RangeError,
    );
    assert.equal(rendered, 0);
    done();
  });
});

describe("a movie's sound: a parsed scene, in Node", () => {
  it("has no sound track for a scene with no music and no recorded line", async () => {
    assert.equal(await renderMovieAudio({}, { duration: 3 }), null);
    const { scene, duration, done } = sceneOf(
      `dialogue {\nspeech device\nline "lead" at 1 for 1 "Hi"\n}\nrig anime {\n name "lead"\n}`,
    );
    assert.equal(await renderMovieAudio(scene, { duration }), null);
    done();
  });

  it("renders the scene's score once, by what it is handed", async () => {
    const { scene, duration, done } = sceneOf(DROP);
    const scores: unknown[] = [];
    const movie = await renderMovieAudio(scene, {
      duration,
      fps: 30,
      fade: 0,
      render: async (score) => {
        scores.push(score);
        return level(4);
      },
    });
    assert.deepEqual(scores, [scene.jingle]);
    assert.ok(movie);
    assert.equal(movie.frames, 90);
    assert.equal(movie.audio[0].length, 3 * RATE);
    assert.equal(movie.audio[0][0], 0.5);
    done();
  });

  it("plays an impact's note at its time, with JingleScript's own synthesizer", async () => {
    const { scene, duration, done } = sceneOf(DROP);
    const [note] = scene.jingle?.tracks.flatMap(({ notes }) => notes) ?? [];
    assert.ok(note, "the impact is a note of the scene's score");
    const struck = note.at.seconds;
    assert.ok(Math.abs(struck - Math.sqrt(4 / 9.8)) < 1e-3);
    const movie = await renderMovieAudio(scene, { duration, fps: 30 });
    assert.ok(movie);
    const { sampleRate } = movie;
    assert.equal(movie.audio[0].length, 3 * sampleRate);
    const [left] = movie.audio;
    const quiet = loudest(left, 0, Math.floor((struck - 0.02) * sampleRate));
    const rung = loudest(
      left,
      Math.floor(struck * sampleRate),
      Math.floor((struck + 0.2) * sampleRate),
    );
    assert.ok(quiet < 1e-4, `silent before the ball lands: ${quiet}`);
    assert.ok(rung > 0.02, `the bar sounds: ${rung}`);
    done();
  });

  it("gives the same WAV bytes each time: music, an impact and a recorded line", async () => {
    const script = `jingle {\n reverb "none"\n musicbox "C5:1 E5:1 G5:1"\n}\n${DROP}\ndialogue {\nline "lead" at 1 "あ" audio "${TONE}"\n}\nrig anime {\n name "lead"\n}`;
    const wavOf = async (): Promise<Uint8Array> => {
      // (Parsed anew: nothing is kept from one render to the next.)
      const { scene, duration, done } = sceneOf(script);
      assert.ok((scene.jingle?.tracks.length ?? 0) >= 2, "music and impact");
      const movie = await renderMovieAudio(scene, { duration, fps: 30 });
      assert.ok(movie);
      assert.equal(movie.heard.length, 1);
      assert.equal(movie.unheard.length, 0);
      done();
      const wav = encodeWav(movie);
      const view = new DataView(wav.buffer);
      assert.equal(new TextDecoder().decode(wav.subarray(0, 4)), "RIFF");
      assert.equal(view.getUint16(20, true), 1, "PCM");
      assert.equal(view.getUint16(22, true), 2, "stereo");
      assert.equal(view.getUint32(24, true), movie.sampleRate);
      assert.equal(view.getUint16(34, true), 16, "bits");
      assert.equal(view.getUint32(40, true), movie.audio[0].length * 4);
      assert.equal(wav.length, 44 + movie.audio[0].length * 4);
      assert.equal(
        movie.audio[0].length,
        Math.round(((movie.frames ?? 0) / 30) * movie.sampleRate),
      );
      return wav;
    };
    const one = await wavOf();
    const two = await wavOf();
    assert.ok(one.some((byte, index) => index >= 44 && byte !== 0));
    assert.deepEqual(one, two);
  });
});
