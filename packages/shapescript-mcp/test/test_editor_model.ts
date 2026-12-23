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
  checkRender,
  commit,
  duplicateShot,
  insertShot,
  issueText,
  moveShot,
  newlyUnrenderable,
  renameShot,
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
  // A luma dissolve is as long as the dissolve it replaces, and is written
  // back with what was said of it and no more.
  const luma = setTransition(spec, 1, { kind: "luma", frames: 12 });
  assert.equal(compileMovie(luma).frames, 296);
  assert.equal(compileMovie(luma).shots[1]?.transitionIn?.order, "bright");
  assert.deepEqual(JSON.parse(serializeMovie(luma)).shots[1].transition, {
    kind: "luma",
    frames: 12,
  });
  assert.throws(
    () =>
      compileMovie(
        setTransition(spec, 1, { kind: "luma", frames: 12, softness: 2 }),
      ),
    /softness is a number from 0 to 1/,
  );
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

test("a file that is not a movie is refused, and says what it is instead", () => {
  assert.throws(() => parseMovie(""), /empty/);
  assert.throws(() => parseMovie(" \n\t"), SyntaxError);
  assert.throws(() => parseMovie("\u0000\u0001PNG"), /not JSON/);
  assert.throws(() => parseMovie("[".repeat(200_000)), SyntaxError);
  assert.throws(() => parseMovie(undefined as unknown as string), SyntaxError);
  // JSON, but no movie: the compiler's to say, and it never gets past it.
  for (const text of ["null", "[]", '"movie"', "7", '{"fps":24}', "1e999"])
    assert.throws(() => parseMovie(text), MovieTimelineError, text);
  for (const wrong of [
    { scenes: {} },
    { shots: "all" },
    { shots: [null] },
    { shots: [{ scene: "garden", frames: "many" }] },
    { shots: [{ scene: "garden", frames: -3 }] },
    { extra: 1 },
  ])
    assert.throws(
      () => parseMovie(JSON.stringify({ ...reel(), ...wrong })),
      MovieTimelineError,
    );
  // A byte order mark, as some editors save one, is not part of the movie.
  assert.deepEqual(parseMovie(`\uFEFF${REEL}`), reel());
});

test("a new shot cuts in after another, named for its scene", () => {
  const spec = reel();
  const timeline = compileMovie(spec);
  const added = insertShot(spec, timeline, 2, "garden");
  assert.deepEqual(names(added), [
    "establish",
    "swing",
    "garden",
    "slow-swing",
    "coast",
    "garden-close",
  ]);
  assert.deepEqual(added.shots[2], {
    name: "garden",
    scene: "garden",
    in: 0,
    frames: 24,
  });
  // The shot after it arrives as it did, now from the new one.
  assert.deepEqual(added.shots[3]?.transition, spec.shots[2]?.transition);
  compileMovie(added);
  // Again: another name. At either end; and nowhere else.
  const twice = insertShot(added, compileMovie(added), 0, "garden");
  assert.equal(twice.shots[0]?.name, "garden 2");
  assert.equal(twice.shots[1]?.transition, undefined);
  compileMovie(twice);
  assert.equal(
    insertShot(spec, timeline, 5, "coast").shots[5]?.name,
    "coast 2",
  );
  assert.throws(() => insertShot(spec, timeline, 6, "coast"), RangeError);
  assert.throws(() => insertShot(spec, timeline, 1.5, "coast"), RangeError);
  assert.throws(() => insertShot(spec, timeline, 1, "sea"), /no scene "sea"/);
  assert.deepEqual(spec, reel());
});

test("a new shot is no longer than its scene, and a join it breaks cuts", () => {
  const spec: MovieSpec = {
    fps: 24,
    scenes: [
      { name: "blink", source: "blink.shape", duration: 0.25 },
      { name: "shot-1", source: "still.shape" },
    ],
    shots: [
      { scene: "shot-1", frames: 48 },
      {
        scene: "shot-1",
        frames: 48,
        transition: { kind: "dissolve", frames: 12 },
      },
    ],
  };
  const timeline = compileMovie(spec);
  // Frames 0..6 of a quarter second at 24 fps; 12 do not fit in them.
  const short = insertShot(spec, timeline, 1, "blink");
  assert.equal(short.shots[1]?.frames, 7);
  assert.equal(short.shots[2]?.transition, undefined);
  compileMovie(short);
  // As measured, the scene is shorter still: frames 0..2 end by 0.1 s.
  const measured = compileMovie(spec, { durations: { blink: 0.1 } });
  const shorter = insertShot(spec, measured, 2, "blink");
  assert.equal(shorter.shots[2]?.frames, 3);
  compileMovie(shorter, { durations: { blink: 0.1 } });
  // A name a shot has by its place, or would come to have, is not given.
  const still = insertShot(spec, timeline, 2, "shot-1");
  assert.deepEqual(names(still), [undefined, undefined, "shot-1 2"]);
  compileMovie(still);
});

test("a duplicated shot plays again after itself, under another name", () => {
  const spec = reel();
  const twice = duplicateShot(spec, 1);
  assert.deepEqual(names(twice).slice(0, 4), [
    "establish",
    "swing",
    "swing copy",
    "slow-swing",
  ]);
  assert.deepEqual(twice.shots[2], { ...spec.shots[1], name: "swing copy" });
  assert.equal(compileMovie(twice).shots.length, 6);
  assert.equal(duplicateShot(twice, 1).shots[2]?.name, "swing copy 2");
  // A ramp is copied, not shared; the first shot's copy cuts in as it does.
  const ramp = duplicateShot(spec, 2);
  assert.deepEqual(ramp.shots[3]?.speed, spec.shots[2]?.speed);
  assert.notEqual(ramp.shots[3]?.speed, spec.shots[2]?.speed);
  const first = duplicateShot(spec, 0);
  assert.equal(first.shots[1]?.transition, undefined);
  assert.equal(first.shots[2]?.transition?.kind, "dissolve");
  compileMovie(first);
  assert.throws(() => duplicateShot(spec, 5), RangeError);
  assert.deepEqual(spec, reel());
});

test("a copy whose transition does not fit between the two cuts in", () => {
  const spec: MovieSpec = {
    fps: 24,
    scenes: [{ name: "a", source: "a.shape" }],
    shots: [
      { scene: "a", frames: 48 },
      { scene: "a", frames: 20, transition: { kind: "wipe", frames: 12 } },
      { scene: "a", frames: 48, transition: { kind: "wipe", frames: 6 } },
    ],
  };
  compileMovie(spec);
  // Two wipes of 12 frames in and out of a shot of 20 overlap each other.
  const twice = duplicateShot(spec, 1);
  assert.deepEqual(
    twice.shots.map((shot) => [shot.name, shot.transition?.frames]),
    [
      [undefined, undefined],
      [undefined, 12],
      ["shot-2 copy", undefined],
      [undefined, 6],
    ],
  );
  compileMovie(twice);
});

test("a shot is renamed, or given back the name of its place", () => {
  const spec = reel();
  const named = renameShot(spec, 1, "  the swing ");
  assert.equal(named.shots[1]?.name, "the swing");
  assert.deepEqual({ ...named.shots[1], name: "swing" }, spec.shots[1]);
  assert.equal(compileMovie(named).shots[1]?.name, "the swing");
  assert.equal(renameShot(spec, 1, "swing"), spec);
  const bare = renameShot(spec, 1, " ");
  assert.equal("name" in (bare.shots[1] ?? {}), false);
  assert.equal(compileMovie(bare).shots[1]?.name, "shot-2");
  assert.equal(renameShot(bare, 1, ""), bare);
  // Another shot's name is the compiler's to refuse; a long one is not kept.
  assert.throws(
    () => compileMovie(renameShot(spec, 1, "coast")),
    /both named "coast"/,
  );
  assert.throws(() => renameShot(spec, 1, "x".repeat(81)), /at most 80/);
  assert.throws(() => renameShot(spec, 9, "x"), RangeError);
  assert.deepEqual(spec, reel());
});

test("a movie is checked against its shapes as measured, shot by shot", () => {
  const spec: MovieSpec = {
    fps: 10,
    scenes: [
      { name: "red", source: "red.shape", duration: 4 },
      { name: "blue", source: "blue.shape" },
    ],
    shots: [
      { name: "a", scene: "red", frames: 20 },
      { name: "b", scene: "blue", frames: 20 },
      { name: "c", scene: "red", in: 0.5 },
    ],
  };
  // Nothing measured: the movie's own word, and "c" plays to red's 4 s.
  const own = checkRender(spec);
  assert.deepEqual([own.measured, own.issues], [true, []]);
  assert.equal(own.timeline.shots[2]?.frames, 35);
  // Red measures 3 s: all still renders, and "c" is as long as a renderer
  // will make it, not as the file said.
  const fits = checkRender(spec, { red: 3, gone: 9, blue: NaN });
  assert.deepEqual([fits.measured, fits.issues], [true, []]);
  assert.equal(fits.timeline.shots[2]?.frames, 25);
  assert.equal(fits.timeline.frames, 65);
  // Red measures 1.5 s: "a" reads past it. The timeline is the file's own.
  const short = checkRender(spec, { red: 1.5 });
  assert.equal(short.measured, false);
  assert.equal(short.timeline.frames, own.timeline.frames);
  assert.deepEqual(
    short.issues.map((issue) => [issue.shot, issue.name, issue.path]),
    [[0, "a", "shots[0]"]],
  );
  const [told] = short.issues.map(issueText);
  assert.match(told ?? "", /^shot "a": .*past the 1\.5s/);
  // A shape that does not build: every shot of its scene.
  const bad = checkRender(spec, { red: 3 }, { blue: "Unknown command" });
  assert.equal(bad.measured, true);
  assert.deepEqual(
    bad.issues.map((issue) => [issue.shot, issue.message]),
    [[1, 'The shape of scene "blue" does not build: Unknown command']],
  );
  assert.throws(() => checkRender({ ...spec, fps: 0 }), MovieTimelineError);
});

test("an edit is flagged for the shots it left unable to render", () => {
  const spec: MovieSpec = {
    fps: 10,
    scenes: [{ name: "red", source: "red.shape" }],
    shots: [
      { name: "a", scene: "red", frames: 20 },
      { name: "b", scene: "red", frames: 30 },
    ],
  };
  const measured = { red: 2 };
  const before = checkRender(spec, measured);
  assert.deepEqual(
    before.issues.map((issue) => issue.name),
    ["b"],
  );
  // The file allows any length; the shape, 2 s.
  const longer = trimShot(spec, before.timeline, 0, "tail", 5);
  compileMovie(longer);
  const after = checkRender(longer, measured);
  assert.deepEqual(newlyUnrenderable(before, after), ["a"]);
  // What could not render before a move is not the move's doing.
  const moved = checkRender(moveShot(spec, 1, 0), measured);
  assert.deepEqual(newlyUnrenderable(before, moved), []);
  // And an edit that mends it is not flagged.
  const mended = checkRender(
    trimShot(spec, before.timeline, 1, "tail", -9),
    measured,
  );
  assert.deepEqual(mended.issues, []);
  assert.deepEqual(newlyUnrenderable(before, mended), []);
});
