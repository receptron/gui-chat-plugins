// The movie editor's edits (editor/model.ts): each is a function from a spec
// to a spec the timeline compiler then accepts or refuses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  compileMovie,
  MovieTimelineError,
  type MovieSpec,
} from "@gui-chat-plugin/shapescript";
import {
  commit,
  moveShot,
  parseMovie,
  redo,
  removeShot,
  resolveSources,
  retimeShot,
  serializeMovie,
  setTransition,
  startHistory,
  trimShot,
  undo,
} from "../editor/model";

const REEL = readFileSync(
  new URL("../../shapescript/examples/movie/timeline.json", import.meta.url),
  "utf8",
);
const reel = (): MovieSpec => parseMovie(REEL);
const names = (spec: MovieSpec) => spec.shots.map((shot) => shot.name);

test("a movie file is read, checked and written back as it was", () => {
  const spec = reel();
  assert.equal(compileMovie(spec).frames, 296);
  assert.deepEqual(JSON.parse(serializeMovie(spec)), JSON.parse(REEL));
  assert.throws(() => parseMovie("{"), SyntaxError);
  assert.throws(
    () => parseMovie(JSON.stringify({ ...spec, fps: 29.97 })),
    MovieTimelineError,
  );
  assert.throws(() => parseMovie(" ".repeat(3 * 1024 * 1024)), /too large/);
});

test("undo and redo walk the specs, and an edit forgets what was undone", () => {
  const a = reel();
  const b = removeShot(a, 4);
  const c = removeShot(b, 3);
  let history = commit(commit(startHistory(a), b), c);
  assert.equal(undo(history).present, b);
  assert.equal(undo(undo(history)).present, a);
  assert.equal(undo(undo(undo(history))).present, a);
  assert.equal(redo(undo(history)).present, c);
  assert.equal(redo(history), history);
  history = commit(undo(undo(history)), c);
  assert.deepEqual([history.past, history.future], [[a], []]);
});

test("a moved shot keeps its transition, and the first shot cuts in", () => {
  const spec = reel();
  const moved = moveShot(spec, 3, 2);
  assert.deepEqual(names(moved), [
    "establish",
    "swing",
    "coast",
    "slow-swing",
    "garden-close",
  ]);
  assert.equal(moved.shots[2]?.transition?.kind, "wipe");
  compileMovie(moved);

  const first = moveShot(spec, 1, 0);
  assert.deepEqual(names(first).slice(0, 2), ["swing", "establish"]);
  assert.equal(first.shots[0]?.transition, undefined);
  compileMovie(first);
  // A shot moved to the front loses its own transition and leaves the other
  // joins as they were: "garden-close" still fades in, now from "slow-swing".
  const front = moveShot(spec, 3, 0);
  assert.deepEqual(names(front), [
    "coast",
    "establish",
    "swing",
    "slow-swing",
    "garden-close",
  ]);
  assert.equal(front.shots[0]?.transition, undefined);
  assert.equal(front.shots[4]?.transition?.kind, "fadeBlack");
  compileMovie(front);
  // The spec it was made from is untouched.
  assert.deepEqual(spec, reel());
  assert.equal(moveShot(spec, 2, 2), spec);
  assert.throws(() => moveShot(spec, 0, 9), RangeError);
});

test("a move that leaves a transition too long for its neighbours cuts there", () => {
  const spec: MovieSpec = {
    fps: 24,
    scenes: [{ name: "a", source: "a.shape" }],
    shots: [
      { name: "long", scene: "a", frames: 48 },
      {
        name: "wide",
        scene: "a",
        frames: 48,
        transition: { kind: "dissolve", frames: 40 },
      },
      { name: "short", scene: "a", frames: 8 },
      {
        name: "tail",
        scene: "a",
        frames: 24,
        transition: { kind: "wipe", frames: 6 },
      },
    ],
  };
  compileMovie(spec);
  // "wide" would dissolve for 40 frames out of the 8 of "short".
  const moved = moveShot(spec, 2, 0);
  assert.deepEqual(names(moved), ["short", "long", "wide", "tail"]);
  assert.equal(moved.shots[2]?.transition?.frames, 40);
  compileMovie(moved);
  const cuts = moveShot(spec, 1, 2);
  assert.deepEqual(names(cuts), ["long", "short", "wide", "tail"]);
  assert.equal(cuts.shots[2]?.transition, undefined);
  assert.equal(cuts.shots[3]?.transition, undefined);
  compileMovie(cuts);
});

test("removing the first shot leaves the next to cut in", () => {
  const spec = removeShot(reel(), 0);
  assert.deepEqual(names(spec)[0], "swing");
  assert.equal(spec.shots[0]?.transition, undefined);
  assert.equal(compileMovie(spec).shots.length, 4);
});

test("a transition is set, changed and taken away", () => {
  const spec = reel();
  const wiped = setTransition(spec, 2, {
    kind: "wipe",
    frames: 10,
    direction: "up",
  });
  const timeline = compileMovie(wiped);
  assert.equal(timeline.frames, 296 - 10);
  assert.equal(timeline.shots[2]?.transitionIn?.direction, "up");
  for (const none of [null, { kind: "cut" } as const]) {
    const plain = setTransition(spec, 1, none);
    assert.equal("transition" in (plain.shots[1] ?? {}), false);
    assert.equal(compileMovie(plain).frames, 296 + 12);
  }
  // The compiler refuses what does not fit; the editor shows why.
  assert.throws(
    () =>
      compileMovie(setTransition(spec, 1, { kind: "dissolve", frames: 500 })),
    MovieTimelineError,
  );
  assert.throws(
    () => compileMovie(setTransition(spec, 0, { kind: "wipe", frames: 4 })),
    /first shot/,
  );
});

test("a trimmed tail changes the length alone", () => {
  const spec = reel();
  const timeline = compileMovie(spec);
  // "swing" says `in` and `out`; it is written back as `in` and `frames`.
  const longer = trimShot(spec, timeline, 1, "tail", 6);
  assert.deepEqual(longer.shots[1], {
    name: "swing",
    scene: "impacts",
    in: 0.5,
    frames: 78,
    speed: 1,
    handles: 6,
    transition: { kind: "dissolve", frames: 12 },
  });
  assert.equal(compileMovie(longer).frames, 302);
  // Past the source's end (4 s, with a tail handle of 6): refused.
  assert.throws(
    () => compileMovie(trimShot(spec, timeline, 1, "tail", 12)),
    MovieTimelineError,
  );
  assert.equal(trimShot(spec, timeline, 0, "tail", -500).shots[0]?.frames, 1);
});

test("a trimmed head starts later in the source, at the shot's speed", () => {
  const spec = reel();
  const timeline = compileMovie(spec);
  // "garden-close" plays at half speed from 2 s: 12 frames in is 0.25 s on.
  const later = trimShot(spec, timeline, 4, "head", 12);
  assert.equal(later.shots[4]?.in, 2.25);
  assert.equal(later.shots[4]?.frames, 48);
  const made = compileMovie(later).shots[4];
  assert.equal(made?.sourceOut, timeline.shots[4]?.sourceOut);
  // Dragged left past the source's start: held at 0, the end where it was.
  const early = trimShot(spec, timeline, 4, "head", -1000);
  assert.equal(early.shots[4]?.in, 0);
  assert.equal(early.shots[4]?.frames, 60 + 96);
  assert.equal(
    compileMovie(setTransition(early, 4, null)).shots[4]?.sourceOut,
    timeline.shots[4]?.sourceOut,
  );
  // Dragged right past its end: a frame is left.
  assert.equal(trimShot(spec, timeline, 4, "head", 999).shots[4]?.frames, 1);
  assert.throws(() => trimShot(spec, timeline, 2, "head", 4), /ramps/);
});

test("a ramp's tail is trimmed at the speed it had reached", () => {
  const spec = reel();
  const timeline = compileMovie(spec);
  const shorter = trimShot(spec, timeline, 2, "tail", -6);
  assert.deepEqual(shorter.shots[2]?.speed, [
    { frame: 0, speed: 1 },
    { frame: 12, speed: 0.25 },
    { frame: 36, speed: 0.25 },
    { frame: 42, speed: 0.625 },
  ]);
  const made = compileMovie(shorter).shots[2];
  assert.equal(made?.frames, 42);
  // The frames it kept are drawn where they were.
  assert.ok(
    Math.abs(
      (made?.sourceOut ?? 0) - (1 + (7.5 + 6 + ((0.25 + 0.625) / 2) * 6) / 24),
    ) < 1e-9,
  );
  const longer = trimShot(spec, timeline, 2, "tail", 12);
  assert.deepEqual(longer.shots[2]?.speed, spec.shots[2]?.speed);
  assert.equal(longer.shots[2]?.frames, 60);
});

test("a new speed plays the same source in more or fewer frames", () => {
  const spec = reel();
  const timeline = compileMovie(spec);
  // "swing": 3 s of source, 72 frames at speed 1.
  const slow = retimeShot(spec, timeline, 1, { speed: 0.5 });
  assert.equal(slow.shots[1]?.frames, 144);
  assert.equal("out" in (slow.shots[1] ?? {}), false);
  const made = compileMovie(slow).shots[1];
  assert.equal(made?.sourceIn, 0.5);
  assert.equal(made?.sourceOut, 3.5);
  assert.equal(
    retimeShot(spec, timeline, 1, { speed: 2 }).shots[1]?.frames,
    36,
  );
  // A freeze keeps its length; a ramp given one speed keeps its span.
  const frozen = retimeShot(spec, timeline, 1, { speed: 0 });
  assert.equal(frozen.shots[1]?.frames, 72);
  assert.equal(compileMovie(frozen).shots[1]?.sourceOut, 0.5);
  const flat = retimeShot(spec, timeline, 2, { speed: 1 });
  assert.deepEqual([flat.shots[2]?.speed, flat.shots[2]?.frames], [1, 21]);
  // Frames and `in` are set as given; a speed out of range is the compiler's.
  const set = retimeShot(spec, timeline, 0, { in: 1, frames: 30 });
  assert.deepEqual(
    [set.shots[0]?.in, set.shots[0]?.frames, set.shots[0]?.speed],
    [1, 30, 1],
  );
  assert.throws(
    () => compileMovie(retimeShot(spec, timeline, 1, { speed: -1 })),
    MovieTimelineError,
  );
});

test("a fit-to-fill shot is written back with the speed it compiled to", () => {
  const spec: MovieSpec = {
    fps: 24,
    scenes: [{ name: "a", source: "a.shape", duration: 10 }],
    shots: [{ scene: "a", in: 1, out: 3, frames: 24 }],
  };
  const timeline = compileMovie(spec);
  const next = trimShot(spec, timeline, 0, "tail", 12);
  assert.deepEqual(next.shots[0], { scene: "a", in: 1, frames: 36, speed: 2 });
  assert.equal(compileMovie(next).shots[0]?.sourceOut, 4);
});

test("a folder's files are matched to the scenes' sources by name alone", () => {
  const scenes = reel().scenes;
  const found = resolveSources(scenes, [
    "effects/garden.shape",
    "effects/impacts.shape",
    "effects/old/impacts.shape",
    "effects/garden.png",
  ]);
  assert.deepEqual(
    [...found],
    [
      ["garden", "effects/garden.shape"],
      ["impacts", "effects/impacts.shape"],
    ],
  );
  // Files chosen without their folders are matched by their names; two that
  // fit equally are not guessed between.
  assert.equal(
    resolveSources(scenes, ["coast33.shape"]).get("coast"),
    "coast33.shape",
  );
  assert.equal(
    resolveSources(scenes, ["a/coast33.shape", "b/coast33.shape"]).size,
    0,
  );
  assert.equal(
    resolveSources(
      [{ name: "up", source: "..\\..\\shapes\\a.shape" }],
      ["x/shapes/a.shape", "x/other/a.shape"],
    ).get("up"),
    "x/shapes/a.shape",
  );
});
