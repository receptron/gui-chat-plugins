// The movie timeline: a spec compiled onto whole frames, and what is read
// back from it. Every count below is worked by hand from the spec beside it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compileMovie,
  findMovieShot,
  movieFrameAt,
  movieShotAt,
  movieShotsAt,
  movieSourceTime,
  movieTimeOf,
  MovieTimelineError,
  sampleMovieFrame,
  sampleMovieStoryboard,
  validateMovie,
} from "../src/movie/index";
import type { MovieShotSpec, MovieSpec } from "../src/movie/index";

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLE = resolve(HERE, "../examples/movie/timeline.json");

function movie(shots: MovieShotSpec[], fps = 24): MovieSpec {
  return {
    fps,
    scenes: [
      { name: "a", source: "a.shape", duration: 10 },
      { name: "b", source: "b.shape", duration: 10 },
      { name: "open", source: "open.shape" },
    ],
    shots,
  };
}

function issuesOf(shots: MovieShotSpec[], fps = 24): string[] {
  return validateMovie(movie(shots, fps)).map((issue) => issue.path);
}

function near(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
}

describe("compileMovie: cuts", () => {
  const timeline = compileMovie(
    movie([
      { scene: "a", frames: 24 },
      { scene: "b", in: 2, frames: 36, name: "second" },
      { scene: "a", in: 5, frames: 12, transition: { kind: "cut" } },
    ]),
  );
  it("lays shots end to end on whole frames", () => {
    assert.deepEqual(
      timeline.shots.map((shot) => [shot.start, shot.end]),
      [
        [0, 24],
        [24, 60],
        [60, 72],
      ],
    );
    assert.equal(timeline.frames, 72);
    assert.equal(timeline.seconds, 3);
    assert.deepEqual(timeline.transitions, []);
  });
  it("names unnamed shots by their place and carries the scene's source", () => {
    assert.deepEqual(
      timeline.shots.map((shot) => [shot.name, shot.scene, shot.source]),
      [
        ["shot-1", "a", "a.shape"],
        ["second", "b", "b.shape"],
        ["shot-3", "a", "a.shape"],
      ],
    );
  });
  it("is plain data", () => {
    assert.deepEqual(JSON.parse(JSON.stringify(timeline)), timeline);
  });
});

describe("compileMovie: how long a shot is", () => {
  const only = (shot: MovieShotSpec, fps = 24) => {
    const [first] = compileMovie(movie([shot], fps)).shots;
    assert.ok(first);
    return first;
  };
  it("plays frames at real time from in", () => {
    const shot = only({ scene: "a", in: 1.5, frames: 48 });
    assert.equal(shot.sourceIn, 1.5);
    assert.equal(shot.sourceOut, 3.5);
  });
  it("counts the frames between in and out", () => {
    assert.equal(only({ scene: "a", in: 1.5, out: 4 }).frames, 60);
  });
  it("counts fewer frames at a higher speed, more at a lower", () => {
    assert.equal(only({ scene: "a", in: 1, out: 4, speed: 2 }).frames, 36);
    assert.equal(only({ scene: "a", in: 1, out: 4, speed: 0.5 }).frames, 144);
  });
  it("plays to the scene's end when neither frames nor out is given", () => {
    const shot = only({ scene: "a", in: 4 });
    assert.equal(shot.frames, 144);
    assert.equal(shot.sourceOut, 10);
  });
  it("rounds a span that is not whole frames, and says where it then ends", () => {
    // 1s at 24 fps and 0.7×: 34.29 frames, so 34, which play 0.99167s.
    const shot = only({ scene: "a", out: 1, speed: 0.7 });
    assert.equal(shot.frames, 34);
    near(shot.sourceOut, (34 * 0.7) / 24);
  });
  it("is not thrown off by a span that is whole only in decimal", () => {
    // In binary 0.3 - 0.1 is a hair under 0.2, and 0.4 - 0.1 a hair over 0.3.
    assert.equal(only({ scene: "a", in: 0.1, out: 0.3 }, 30).frames, 6);
    assert.equal(only({ scene: "a", in: 0.1, out: 0.4 }, 30).frames, 9);
  });
  it("finds the speed that fits out into frames", () => {
    const shot = only({ scene: "a", in: 2, out: 6, frames: 48 });
    assert.deepEqual(shot.speed, [{ frame: 0, speed: 2, hold: false }]);
    assert.equal(shot.sourceOut, 6);
  });
  it("freezes on a frame when out is in", () => {
    const shot = only({ scene: "a", in: 3, out: 3, frames: 24 });
    assert.equal(shot.sourceOut, 3);
  });
  it("takes a scene's duration from the host, over the scene's own", () => {
    const spec = movie([{ scene: "open" }, { scene: "a" }]);
    const timeline = compileMovie(spec, { durations: { open: 2, a: 1 } });
    assert.deepEqual(
      timeline.shots.map((shot) => shot.frames),
      [48, 24],
    );
    assert.deepEqual(
      timeline.scenes.map((scene) => scene.duration),
      [1, 10, 2],
    );
  });
});

describe("compileMovie: speed ramps", () => {
  // 1× for 12 frames, down to 0.25× over 12, held for 12, back up over 12.
  const ramp = [
    { frame: 12, speed: 1 },
    { frame: 24, speed: 0.25 },
    { frame: 36, speed: 0.25 },
    { frame: 48, speed: 1 },
  ];
  const timeline = compileMovie(
    movie([{ scene: "a", in: 1, frames: 48, speed: ramp }]),
  );
  const [shot] = timeline.shots;
  assert.ok(shot);
  it("plays the area under the ramp", () => {
    // 12 + 12 × 0.625 + 12 × 0.25 + 12 × 0.625 = 30 source frames.
    near(shot.sourceOut, 1 + 30 / 24);
  });
  it("reads the source at any frame, whole or not", () => {
    near(movieSourceTime(timeline, shot, 0), 1);
    near(movieSourceTime(timeline, shot, 12), 1 + 12 / 24);
    // Half way down the ramp the speed is 0.625: 6 frames at a mean 0.8125.
    near(movieSourceTime(timeline, shot, 18), 1 + (12 + 6 * 0.8125) / 24);
    near(movieSourceTime(timeline, shot, 24), 1 + 19.5 / 24);
    near(movieSourceTime(timeline, shot, 30.5), 1 + (19.5 + 6.5 * 0.25) / 24);
  });
  it("never runs the source backwards", () => {
    let last = -Infinity;
    for (let frame = 0; frame < shot.frames; frame++) {
      const time = movieSourceTime(timeline, shot, frame);
      assert.ok(time >= last);
      last = time;
    }
  });
  it("holds a speed until the next key when asked", () => {
    const held = compileMovie(
      movie([
        {
          scene: "a",
          frames: 24,
          speed: [
            { frame: 0, speed: 2, hold: true },
            { frame: 12, speed: 0 },
          ],
        },
      ]),
    );
    const [only] = held.shots;
    assert.ok(only);
    near(movieSourceTime(held, only, 12), 1);
    near(movieSourceTime(held, only, 23), 1);
    assert.equal(only.sourceOut, 1);
  });
  it("rejects keys out of order, past the shot, or with an out", () => {
    assert.deepEqual(
      issuesOf([
        {
          scene: "a",
          frames: 24,
          speed: [
            { frame: 6, speed: 1 },
            { frame: 6, speed: 2 },
          ],
        },
      ]),
      ["shots[0].speed[1].frame"],
    );
    assert.deepEqual(
      issuesOf([{ scene: "a", frames: 24, speed: [{ frame: 25, speed: 1 }] }]),
      ["shots[0].speed[0].frame"],
    );
    assert.deepEqual(
      issuesOf([{ scene: "a", out: 2, speed: [{ frame: 0, speed: 1 }] }]),
      ["shots[0].speed"],
    );
  });
});

describe("compileMovie: transitions", () => {
  const timeline = compileMovie(
    movie([
      { scene: "a", frames: 48 },
      { scene: "b", frames: 48, transition: { kind: "dissolve", frames: 12 } },
      {
        scene: "a",
        frames: 30,
        transition: { kind: "wipe", frames: 8, direction: "up" },
      },
      { scene: "b", frames: 24, transition: { kind: "fadeBlack", frames: 9 } },
    ]),
  );
  it("pulls each shot back over the one before by the overlap", () => {
    assert.deepEqual(
      timeline.shots.map((shot) => [shot.start, shot.end]),
      [
        [0, 48],
        [36, 84],
        [76, 106],
        [97, 121],
      ],
    );
  });
  it("totals the shots less the overlaps", () => {
    assert.equal(timeline.frames, 48 + 48 + 30 + 24 - 12 - 8 - 9);
    near(timeline.seconds, 121 / 24);
  });
  it("lists each overlap once, on both of its shots", () => {
    assert.deepEqual(timeline.transitions, [
      {
        kind: "dissolve",
        from: 0,
        to: 1,
        start: 36,
        end: 48,
        frames: 12,
        ease: "linear",
      },
      {
        kind: "wipe",
        from: 1,
        to: 2,
        start: 76,
        end: 84,
        frames: 8,
        ease: "linear",
        direction: "up",
      },
      {
        kind: "fadeBlack",
        from: 2,
        to: 3,
        start: 97,
        end: 106,
        frames: 9,
        ease: "linear",
      },
    ]);
    const [first, second] = timeline.shots;
    assert.equal(first?.transitionIn, null);
    assert.equal(first?.transitionOut, timeline.transitions[0]);
    assert.equal(second?.transitionIn, timeline.transitions[0]);
    assert.equal(second?.transitionOut, timeline.transitions[1]);
  });
  it("wipes to the right unless told", () => {
    const [, wiped] = compileMovie(
      movie([
        { scene: "a", frames: 10 },
        { scene: "b", frames: 10, transition: { kind: "wipe", frames: 4 } },
      ]),
    ).shots;
    assert.equal(wiped?.transitionIn?.direction, "right");
  });
  it("lets two overlaps meet in a shot but not cross", () => {
    const meeting = (out: number) =>
      issuesOf([
        { scene: "a", frames: 20 },
        {
          scene: "b",
          frames: 20,
          transition: { kind: "dissolve", frames: 12 },
        },
        {
          scene: "a",
          frames: 20,
          transition: { kind: "dissolve", frames: out },
        },
      ]);
    assert.deepEqual(meeting(8), []);
    assert.deepEqual(meeting(9), ["shots[2].transition.frames"]);
  });
  it("rejects an overlap longer than either shot", () => {
    const paths = ["shots[1].transition.frames"];
    assert.deepEqual(
      issuesOf([
        { scene: "a", frames: 6 },
        { scene: "b", frames: 20, transition: { kind: "wipe", frames: 7 } },
      ]),
      paths,
    );
    assert.deepEqual(
      issuesOf([
        { scene: "a", frames: 20 },
        { scene: "b", frames: 6, transition: { kind: "wipe", frames: 7 } },
      ]),
      paths,
    );
  });
  it("rejects a transition into the first shot, one with no frames, and a direction off a wipe", () => {
    assert.deepEqual(
      issuesOf([
        {
          scene: "a",
          frames: 20,
          transition: { kind: "fadeBlack", frames: 4 },
        },
      ]),
      ["shots[0].transition"],
    );
    assert.deepEqual(
      issuesOf([
        { scene: "a", frames: 20 },
        { scene: "b", frames: 20, transition: { kind: "dissolve" } },
      ]),
      ["shots[1].transition.frames"],
    );
    assert.deepEqual(
      issuesOf([
        { scene: "a", frames: 20 },
        {
          scene: "b",
          frames: 20,
          transition: { kind: "dissolve", frames: 4, direction: "left" },
        },
      ]),
      ["shots[1].transition.direction"],
    );
    assert.deepEqual(
      issuesOf([
        { scene: "a", frames: 20 },
        { scene: "b", frames: 20, transition: { kind: "cut", frames: 4 } },
      ]),
      ["shots[1].transition.frames"],
    );
  });
});

describe("compileMovie: bounds", () => {
  it("accepts a shot whose last frame is inside the source", () => {
    // 240 frames from 0 read the source at 0..239/24s, inside its 10s.
    assert.deepEqual(issuesOf([{ scene: "a", frames: 240 }]), []);
    assert.deepEqual(issuesOf([{ scene: "a", frames: 242 }]), ["shots[0]"]);
  });
  it("rejects in or out outside the source", () => {
    assert.deepEqual(issuesOf([{ scene: "a", in: -1, frames: 2 }]), [
      "shots[0].in",
    ]);
    assert.deepEqual(issuesOf([{ scene: "a", in: 10 }]), ["shots[0].in"]);
    assert.deepEqual(issuesOf([{ scene: "a", in: 2, out: 12 }]), ["shots[0]"]);
    assert.deepEqual(issuesOf([{ scene: "a", in: 4, out: 3 }]), [
      "shots[0].out",
    ]);
  });
  it("counts the speed in what a shot reaches", () => {
    assert.deepEqual(issuesOf([{ scene: "a", frames: 121, speed: 2 }]), []);
    assert.deepEqual(issuesOf([{ scene: "a", frames: 122, speed: 2 }]), [
      "shots[0]",
    ]);
  });
  it("needs frames or out of a scene with no duration", () => {
    assert.deepEqual(issuesOf([{ scene: "open" }]), ["shots[0]"]);
    assert.deepEqual(issuesOf([{ scene: "open", in: 99, frames: 500 }]), []);
  });
  it("keeps handles inside the source, at the shot's speed", () => {
    const handled = (shot: Partial<MovieShotSpec>) =>
      issuesOf([{ scene: "a", in: 1, frames: 24, ...shot }]);
    assert.deepEqual(handled({ handles: 24 }), []);
    assert.deepEqual(handled({ handles: 25 }), ["shots[0].handles"]);
    // At 2× a frame of handle is two of source: 12 reach back the whole 1s.
    assert.deepEqual(handled({ speed: 2, handles: { head: 12 } }), []);
    assert.deepEqual(handled({ speed: 2, handles: { head: 13 } }), [
      "shots[0].handles",
    ]);
    // From 9s, 24 frames end at 9 + 23/24s: one more frame is the 10s itself.
    assert.deepEqual(handled({ in: 9, handles: { tail: 1 } }), []);
    assert.deepEqual(handled({ in: 9, handles: { tail: 2 } }), [
      "shots[0].handles",
    ]);
  });
  it("reads handles before and after the shot, and nothing past them", () => {
    const timeline = compileMovie(
      movie([{ scene: "a", in: 2, frames: 24, handles: { head: 6, tail: 3 } }]),
    );
    const [shot] = timeline.shots;
    assert.ok(shot);
    assert.deepEqual(shot.handles, { head: 6, tail: 3 });
    near(movieSourceTime(timeline, shot, -6), 2 - 6 / 24);
    near(movieSourceTime(timeline, shot, 26), 2 + 26 / 24);
    assert.throws(() => movieSourceTime(timeline, shot, -7), RangeError);
    assert.throws(() => movieSourceTime(timeline, shot, 27), RangeError);
    // Handles are spare source: they add nothing to the timeline.
    assert.equal(timeline.frames, 24);
  });
});

describe("compileMovie: what is wrong", () => {
  it("reports every problem at once, each with its path", () => {
    const spec = {
      fps: 24,
      scenes: [
        { name: "a", source: "a.shape", duration: 10 },
        { name: "a", source: "b.shape" },
        { name: "c", source: "c.glb" },
      ],
      shots: [
        { scene: "a", frame: 12 },
        { scene: "nowhere", frames: 12 },
        { scene: "a", frames: 1.5 },
        { scene: "a", frames: 12, out: 3, speed: 2 },
        { scene: "a", frames: 12, speed: -1 },
      ],
    } as unknown as MovieSpec;
    assert.deepEqual(
      validateMovie(spec).map((issue) => issue.path),
      [
        "scenes[1].name",
        "scenes[2].source",
        "shots[0].frame",
        "shots[1].scene",
        "shots[2].frames",
        "shots[3]",
        "shots[4].speed",
      ],
    );
    assert.throws(
      () => compileMovie(spec),
      (error: unknown) =>
        error instanceof MovieTimelineError &&
        error.issues.length === 7 &&
        error.message.includes(
          '- shots[1].scene: No scene is named "nowhere".',
        ),
    );
  });
  it("rejects a frame rate that is not whole, and a movie of nothing", () => {
    const paths = (spec: unknown) =>
      validateMovie(spec as MovieSpec).map((issue) => issue.path);
    assert.deepEqual(paths({ ...movie([{ scene: "a" }]), fps: 29.97 }), [
      "fps",
    ]);
    assert.deepEqual(paths({ fps: 24, scenes: [], shots: [] }), [
      "scenes",
      "shots",
    ]);
    assert.deepEqual(paths(null), [""]);
    assert.deepEqual(paths({ ...movie([{ scene: "a" }]), fpz: 1 }), ["fpz"]);
  });
  it("rejects two shots of one name", () => {
    assert.deepEqual(
      issuesOf([
        { scene: "a", frames: 4, name: "shot-2" },
        { scene: "a", frames: 4 },
      ]),
      ["shots[1].name"],
    );
  });
});

describe("reading a timeline", () => {
  const timeline = compileMovie(
    movie([
      { name: "one", scene: "a", in: 1, frames: 48 },
      {
        name: "two",
        scene: "b",
        frames: 48,
        speed: 2,
        transition: { kind: "dissolve", frames: 3 },
      },
      { name: "three", scene: "a", frames: 24 },
      {
        name: "four",
        scene: "b",
        frames: 24,
        transition: { kind: "fadeBlack", frames: 4, ease: "smooth" },
      },
      {
        name: "five",
        scene: "a",
        frames: 24,
        transition: { kind: "wipe", frames: 2, direction: "down" },
      },
    ]),
  );
  // one 0..48, two 45..93, three 93..117, four 113..137, five 135..159.
  const names = (frame: number) =>
    movieShotsAt(timeline, frame).map((shot) => shot.name);

  it("finds the shots on screen at a frame", () => {
    assert.equal(timeline.frames, 159);
    assert.deepEqual(names(0), ["one"]);
    assert.deepEqual(names(44), ["one"]);
    assert.deepEqual(names(45), ["one", "two"]);
    assert.deepEqual(names(47), ["one", "two"]);
    assert.deepEqual(names(48), ["two"]);
    assert.deepEqual(names(92), ["two"]);
    assert.deepEqual(names(93), ["three"]);
    assert.deepEqual(names(158), ["five"]);
  });
  it("covers every frame with one shot or two", () => {
    for (let frame = 0; frame < timeline.frames; frame++) {
      const shots = movieShotsAt(timeline, frame);
      assert.ok(shots.length === 1 || shots.length === 2);
      for (const shot of shots) {
        assert.ok(shot.start <= frame && frame < shot.end);
      }
      const on = timeline.shots.filter(
        (shot) => shot.start <= frame && frame < shot.end,
      );
      assert.deepEqual(shots, on);
    }
  });
  it("gives a frame of a transition to the leaving shot, then the arriving", () => {
    const owner = (frame: number) => movieShotAt(timeline, frame).name;
    assert.deepEqual([45, 46, 47].map(owner), ["one", "two", "two"]);
    assert.deepEqual([113, 114, 115, 116].map(owner), [
      "three",
      "three",
      "four",
      "four",
    ]);
  });
  it("refuses a frame that is not in the movie", () => {
    for (const frame of [-1, 159, 1.5, Number.NaN]) {
      assert.throws(() => movieShotsAt(timeline, frame), RangeError);
      assert.throws(() => sampleMovieFrame(timeline, frame), RangeError);
    }
  });
  it("finds a shot by name", () => {
    assert.equal(findMovieShot(timeline, "three")?.start, 93);
    assert.equal(findMovieShot(timeline, "six"), undefined);
  });
  it("turns times into frames and back", () => {
    assert.equal(movieTimeOf(timeline, 36), 1.5);
    assert.equal(movieFrameAt(timeline, 1.5), 36);
    assert.equal(movieFrameAt(timeline, 1.52), 36);
    assert.equal(movieFrameAt(timeline, -3), 0);
    assert.equal(movieFrameAt(timeline, 99), 158);
    for (let frame = 0; frame < timeline.frames; frame++) {
      assert.equal(movieFrameAt(timeline, movieTimeOf(timeline, frame)), frame);
    }
  });

  it("samples a frame of one shot", () => {
    assert.deepEqual(sampleMovieFrame(timeline, 12), {
      frame: 12,
      time: 0.5,
      layers: [
        {
          shot: 0,
          name: "one",
          scene: "a",
          source: "a.shape",
          localFrame: 12,
          sourceTime: 1.5,
          weight: 1,
        },
      ],
      transition: null,
    });
    // "two" plays at 2×: its frame 10 is 20 frames into the source.
    const [layer] = sampleMovieFrame(timeline, 55).layers;
    assert.equal(layer?.localFrame, 10);
    near(layer?.sourceTime ?? -1, 20 / 24);
  });
  it("samples a dissolve as two layers whose weights cross", () => {
    const weights = [45, 46, 47].map((frame) => {
      const sample = sampleMovieFrame(timeline, frame);
      assert.equal(sample.transition?.kind, "dissolve");
      assert.equal(sample.transition?.black, 0);
      assert.deepEqual(
        sample.layers.map((layer) => layer.name),
        ["one", "two"],
      );
      return sample.layers.map((layer) => layer.weight);
    });
    assert.deepEqual(weights, [
      [0.75, 0.25],
      [0.5, 0.5],
      [0.25, 0.75],
    ]);
    const sample = sampleMovieFrame(timeline, 46);
    assert.deepEqual(
      sample.layers.map((layer) => layer.localFrame),
      [46, 1],
    );
    near(sample.layers[0]?.sourceTime ?? -1, 1 + 46 / 24);
    near(sample.layers[1]?.sourceTime ?? -1, 2 / 24);
  });
  it("fades through black without mixing the shots, eased", () => {
    const samples = [113, 114, 115, 116].map((frame) =>
      sampleMovieFrame(timeline, frame),
    );
    const smooth = (raw: number) => raw * raw * (3 - 2 * raw);
    samples.forEach((sample, index) => {
      const progress = smooth((index + 1) / 5);
      const [out, into] = sample.layers.map((layer) => layer.weight);
      near(sample.transition?.progress ?? -1, progress);
      near(out ?? -1, Math.max(0, 1 - 2 * progress));
      near(into ?? -1, Math.max(0, 2 * progress - 1));
      near(sample.transition?.black ?? -1, 1 - (out ?? 0) - (into ?? 0));
      assert.ok(out === 0 || into === 0);
    });
    assert.ok((samples[0]?.transition?.black ?? 0) > 0);
  });
  it("says which way a wipe travels and how far it has got", () => {
    const { transition, layers } = sampleMovieFrame(timeline, 135);
    assert.equal(transition?.kind, "wipe");
    assert.equal(transition?.direction, "down");
    near(transition?.progress ?? -1, 1 / 3);
    near(layers[1]?.weight ?? -1, 1 / 3);
  });
  it("keeps the weights and the black of every frame adding to 1", () => {
    for (let frame = 0; frame < timeline.frames; frame++) {
      const sample = sampleMovieFrame(timeline, frame);
      const weight = sample.layers.reduce(
        (sum, layer) => sum + layer.weight,
        0,
      );
      near(weight + (sample.transition?.black ?? 0), 1);
    }
  });

  it("picks a storyboard frame from the part of each shot that is its own", () => {
    const panels = sampleMovieStoryboard(timeline);
    assert.deepEqual(
      panels.map((panel) => [panel.panel, panel.name, panel.frame]),
      [
        // one: 0..45 clear; two: 48..93; three: 93..113; four: 117..135;
        // five: 137..159. Each gives the frame in the middle of that.
        [0, "one", 22],
        [1, "two", 70],
        [2, "three", 103],
        [3, "four", 126],
        [4, "five", 148],
      ],
    );
    for (const panel of panels) {
      assert.equal(sampleMovieFrame(timeline, panel.frame).transition, null);
      assert.equal(movieShotAt(timeline, panel.frame).index, panel.shot);
    }
    const [first] = panels;
    assert.equal(first?.localFrame, 22);
    near(first?.sourceTime ?? -1, 1 + 22 / 24);
    near(first?.time ?? -1, 22 / 24);
  });
  it("spreads several panels over a shot, and no more than it has frames", () => {
    const frames = (perShot: number) =>
      sampleMovieStoryboard(timeline, { perShot })
        .filter((panel) => panel.name === "three")
        .map((panel) => panel.frame);
    assert.deepEqual(frames(2), [98, 108]);
    assert.deepEqual(frames(4), [95, 100, 105, 110]);
    assert.equal(frames(500).length, 20);
    assert.throws(() => sampleMovieStoryboard(timeline, { perShot: 0 }));
  });
  it("still gives a panel for a shot that transitions cover entirely", () => {
    const covered = compileMovie(
      movie([
        { scene: "a", frames: 12 },
        { scene: "b", frames: 8, transition: { kind: "dissolve", frames: 4 } },
        { scene: "a", frames: 12, transition: { kind: "dissolve", frames: 4 } },
      ]),
    );
    assert.deepEqual(
      sampleMovieStoryboard(covered).map((panel) => panel.frame),
      [4, 12, 20],
    );
  });
});

describe("the example movie", () => {
  const spec = JSON.parse(readFileSync(EXAMPLE, "utf8")) as MovieSpec;
  const timeline = compileMovie(spec);
  it("compiles to the timeline its document describes", () => {
    assert.deepEqual(
      timeline.shots.map((shot) => [shot.name, shot.start, shot.end]),
      [
        ["establish", 0, 72],
        ["swing", 60, 132],
        ["slow-swing", 132, 180],
        ["coast", 164, 260],
        ["garden-close", 236, 296],
      ],
    );
    assert.equal(timeline.frames, 296);
    near(timeline.seconds, 296 / 24);
    // The ramp plays 7.5 + 6 + 7.5 = 21 source frames over its 48.
    near(findMovieShot(timeline, "slow-swing")?.sourceOut ?? -1, 1 + 21 / 24);
  });
  it("names sources that exist beside it", () => {
    for (const scene of timeline.scenes) {
      assert.ok(existsSync(resolve(dirname(EXAMPLE), scene.source)));
    }
  });
});

describe("the movie module", () => {
  it("imports nothing but itself, so it loads in a page", () => {
    const directory = resolve(HERE, "../src/movie");
    for (const file of readdirSync(directory)) {
      const source = readFileSync(resolve(directory, file), "utf8");
      for (const [, from] of source.matchAll(/from "([^"]+)"/g)) {
        assert.match(from ?? "", /^\.\/[a-z]+$/, `${file} imports ${from}`);
      }
      assert.doesNotMatch(source, /\b(document|window|process)\./, file);
    }
  });
});
