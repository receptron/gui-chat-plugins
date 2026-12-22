// The movie editor's tracks (editor/tracks.ts): sound cues, as a `.cues.json`
// has them, and subtitles, as a WebVTT file does.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addCue,
  addSubtitle,
  captionText,
  cueLevel,
  cueSpan,
  parseCues,
  parseVtt,
  removeCue,
  removeSubtitle,
  serializeCues,
  serializeVtt,
  setCue,
  setSubtitle,
  subtitlesAt,
  type AudioCue,
} from "../editor/tracks";
import { commit, redo, startHistory, undo } from "../editor/model";

const SHEET = {
  note: "kept",
  cues: [
    {
      source: "theme.shape",
      at: 0,
      layer: "music",
      gain: 0.5,
      trim: 1,
      duration: 6,
      fadeIn: 1,
      fadeOut: 2,
    },
    { source: "sounds/door.shape", at: 2.5, layer: "effect", id: "door" },
    { source: "line.shape", at: 3, layer: "dialogue" },
  ],
};

test("a cues file is read and written back as it was, with what it has besides", () => {
  const sheet = parseCues("\uFEFF" + JSON.stringify(SHEET));
  assert.deepEqual(JSON.parse(serializeCues(sheet)), SHEET);
  // A cue with no layer is an effect.
  const bare = parseCues('{"cues":[{"source":"a.shape","at":1}]}');
  assert.equal(bare.cues[0]?.layer, "effect");
});

test("a file that is no list of cues is refused, and says where", () => {
  const bad = (cue: object) => () => parseCues(JSON.stringify({ cues: [cue] }));
  assert.throws(() => parseCues(""), SyntaxError);
  assert.throws(() => parseCues("{"), SyntaxError);
  assert.throws(() => parseCues("[]"), /list of "cues"/);
  assert.throws(() => parseCues('{"fps":10,"shots":[]}'), /list of "cues"/);
  assert.throws(bad({ source: "a.wav", at: 0 }), /cues\[0\]\.source/);
  assert.throws(bad({ source: "a.shape" }), /cues\[0\]\.at/);
  assert.throws(bad({ source: "a.shape", at: -1 }), /cues\[0\]\.at/);
  assert.throws(
    bad({ source: "a.shape", at: 0, layer: "voice" }),
    /layer is one of music, effect, dialogue/,
  );
  for (const [key, value] of [
    ["gain", 5],
    ["gain", "1"],
    ["trim", -1],
    ["duration", 0],
    ["fadeIn", NaN],
    ["fadeOut", -0.1],
  ] as const)
    assert.throws(
      bad({ source: "a.shape", at: 0, [key]: value }),
      new RegExp(`cues\\[0\\]\\.${key}`),
    );
  assert.throws(() => parseCues(" ".repeat(3 * 1024 * 1024)), /too large/);
});

test("cues are added, changed and removed, and a bad change is refused", () => {
  const sheet = parseCues(JSON.stringify(SHEET));
  const added = addCue(sheet, { source: "b.shape", at: 4, layer: "effect" });
  assert.equal(added.cues.length, 4);
  assert.equal(sheet.cues.length, 3);
  const set = setCue(added, 0, { gain: 2, duration: null, layer: "effect" });
  assert.deepEqual(set.cues[0], {
    source: "theme.shape",
    at: 0,
    layer: "effect",
    gain: 2,
    trim: 1,
    fadeIn: 1,
    fadeOut: 2,
  });
  assert.throws(() => setCue(added, 0, { gain: -1 }), /cues\[0\]\.gain/);
  assert.throws(() => setCue(added, 0, { at: null }), /cues\[0\]\.at/);
  assert.throws(() => setCue(added, 9, { at: 1 }), RangeError);
  const removed = removeCue(set, 1);
  assert.deepEqual(
    removed.cues.map((cue) => cue.source),
    ["theme.shape", "line.shape", "b.shape"],
  );
  assert.deepEqual((removed as { note?: string }).note, "kept");
  assert.throws(() => removeCue(removed, 3), RangeError);
});

test("a cue sounds from its time, for its duration or to its source's end", () => {
  const cue: AudioCue = { source: "a.shape", at: 2, layer: "music", trim: 1 };
  assert.equal(cueSpan(cue).until, Infinity);
  assert.equal(cueSpan(cue, 5).until, 6);
  assert.equal(cueSpan({ ...cue, duration: 3 }, 5).until, 5);
  assert.equal(cueSpan({ ...cue, duration: 9 }, 5).until, 6);
  assert.equal(cueSpan({ ...cue, duration: 3 }).until, 5);
});

test("a cue's level is its gain, faded in and out, and nothing outside it", () => {
  const cue: AudioCue = {
    source: "a.shape",
    at: 10,
    layer: "music",
    gain: 0.5,
    duration: 8,
    fadeIn: 2,
    fadeOut: 4,
  };
  const levels = [9.9, 10, 11, 12, 14, 16, 18, 18.1].map((time) =>
    cueLevel(cue, time),
  );
  assert.deepEqual(levels, [0, 0, 0.25, 0.5, 0.5, 0.25, 0, 0]);
  assert.equal(cueLevel({ source: "a.shape", at: 0, layer: "effect" }, 3), 1);
  // Fades longer than the cue are made to fit it: 1 s up, 2 s down.
  const short = cueSpan(cue, 3);
  assert.deepEqual([short.until, short.fadeIn, short.fadeOut], [13, 1, 2]);
  assert.equal(cueLevel(cue, 11, 3), 0.5);
  assert.equal(cueLevel(cue, 12, 3), 0.25);
});

const VTT = `WEBVTT - made by hand

NOTE
A note, passed over.

STYLE
::cue { color: lime }

second
00:00:04.000 --> 00:00:06.500 line:0 align:start
<v Ann>Tea &amp; <i>cake</i>?
On two lines.

00:01.500 --> 00:03.000
First

3
01:00:00.000 --> 01:00:01.250
Late
`;

test("a WebVTT file is read in the order its cues start, and written back", () => {
  const subtitles = parseVtt(VTT.replace(/\n/g, "\r\n"));
  assert.deepEqual(subtitles, [
    { start: 1.5, end: 3, text: "First" },
    {
      start: 4,
      end: 6.5,
      text: "<v Ann>Tea &amp; <i>cake</i>?\nOn two lines.",
      settings: "line:0 align:start",
    },
    { start: 3600, end: 3601.25, text: "Late" },
  ]);
  const written = serializeVtt(subtitles);
  assert.equal(
    written,
    "WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nFirst\n\n" +
      "2\n00:00:04.000 --> 00:00:06.500 line:0 align:start\n" +
      "<v Ann>Tea &amp; <i>cake</i>?\nOn two lines.\n\n" +
      "3\n01:00:00.000 --> 01:00:01.250\nLate\n",
  );
  assert.deepEqual(parseVtt(written), subtitles);
  assert.deepEqual(parseVtt("WEBVTT"), []);
  assert.equal(serializeVtt([]), "WEBVTT\n");
});

test("text that is not WebVTT, or a cue with no span, is refused", () => {
  assert.throws(
    () => parseVtt("1\n00:00:01.000 --> 00:00:02.000\nHi"),
    /WEBVTT/,
  );
  assert.throws(() => parseVtt("WEBVTTX\n"), SyntaxError);
  assert.throws(() => parseVtt("WEBVTT\n\n1 --> 2\nHi\n"), /times/);
  assert.throws(
    () => parseVtt("WEBVTT\n\n00:00:02.000 --> 00:00:01.000\nHi\n"),
    /ends after it starts/,
  );
});

test("what is typed cannot break the file it is written to", () => {
  const { subtitles } = addSubtitle([], {
    start: 0,
    end: 1,
    text: " a --> b\n\n\nc ",
  });
  const written = serializeVtt(subtitles);
  assert.deepEqual(parseVtt(written), [
    { start: 0, end: 1, text: "a --&gt; b\nc" },
  ]);
});

test("subtitles are shown by time, without their tags", () => {
  const subtitles = parseVtt(VTT);
  const shown = (time: number) =>
    subtitlesAt(subtitles, time).map((one) => captionText(one.text));
  assert.deepEqual(shown(1.49), []);
  assert.deepEqual(shown(1.5), ["First"]);
  assert.deepEqual(shown(3), []);
  assert.deepEqual(shown(5), ["Tea & cake?\nOn two lines."]);
  assert.equal(
    captionText("a &lt;b&gt; &nope; <c.loud>c</c>"),
    "a <b> &nope; c",
  );
});

test("a subtitle added or retimed goes to its place among the others", () => {
  const subtitles = parseVtt(VTT);
  const added = addSubtitle(subtitles, { start: 3.5, end: 3.9, text: "New" });
  assert.equal(added.index, 1);
  assert.equal(added.subtitles.length, 4);
  const moved = setSubtitle(added.subtitles, 1, { start: 7, end: 8 });
  assert.equal(moved.index, 2);
  assert.deepEqual(
    moved.subtitles.map((one) => one.text.slice(0, 5)),
    ["First", "<v An", "New", "Late"],
  );
  assert.throws(() => setSubtitle(subtitles, 0, { end: 1 }), /ends after/);
  assert.throws(() => setSubtitle(subtitles, 0, { start: -1 }), /0 or later/);
  assert.throws(() => setSubtitle(subtitles, 5, { end: 1 }), RangeError);
  assert.deepEqual(
    removeSubtitle(moved.subtitles, 2).map((one) => one.text.slice(0, 5)),
    ["First", "<v An", "Late"],
  );
  assert.equal(subtitles.length, 3);
});

test("one history holds a movie's tracks beside it", () => {
  const a = {
    cues: parseCues(JSON.stringify(SHEET)),
    subtitles: parseVtt(VTT),
  };
  const b = { ...a, cues: removeCue(a.cues, 0) };
  const history = commit(startHistory(a), b);
  assert.equal(undo(history).present, a);
  assert.equal(undo(history).present.subtitles, b.subtitles);
  assert.equal(redo(undo(history)).present, b);
});
