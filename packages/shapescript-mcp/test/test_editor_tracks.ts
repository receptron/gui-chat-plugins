// The movie editor's tracks (editor/tracks.ts): sound cues, as a `.cues.json`
// has them (the cue list scripts/movieCues.ts reads for `render-movie.ts
// --audio`), and subtitles, as a WebVTT file does.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CUE_MAX_CUES,
  CUE_MAX_GAIN,
  MOVIE_AUDIO_MAX_SECONDS,
} from "@gui-chat-plugin/shapescript/sound";
import {
  CUE_KINDS,
  MOST_CUES,
  MOST_CUES_BYTES,
  MOST_CUE_SECONDS,
  MOST_CUE_SOURCES,
  MOST_GAIN,
  addCue,
  addSubtitle,
  captionText,
  cueLevel,
  cueSources,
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
  type CueSheet,
} from "../editor/tracks";
import { commit, redo, startHistory, undo } from "../editor/model";
import { CUE_KINDS as READER_KINDS, readCues } from "../scripts/movieCues";
import { MOST_MOVIE_BYTES, MOST_SCENES } from "../scripts/movieExport";

/** A cue list as MOVIE.md has one ("A cue list"), a source played twice. */
const LIST = {
  sources: {
    theme: { kind: "score", shape: "music.shape" },
    hello: { kind: "voice", shape: "lines/hello.shape" },
    crash: { kind: "effect", shape: "crash.shape" },
  },
  cues: [
    {
      source: "theme",
      at: 0,
      gain: 0.8,
      trim: 1,
      duration: 6,
      fadeIn: 0.5,
      fadeOut: 2,
    },
    { source: "hello", at: 3.2 },
    { source: "crash", at: 7, trim: 0.1, duration: 1.5, fadeOut: 0.2 },
    { source: "theme", at: 8, gain: 0 },
  ],
};
/** `LIST`, with a change to it. */
const list = (change: object): string => JSON.stringify({ ...LIST, ...change });

const dir = mkdtempSync(join(tmpdir(), "editor-tracks-"));
after(() => rmSync(dir, { recursive: true, force: true }));
/** A file in a directory of its own kind, and its path. */
const put = (name: string, content: string): string => {
  const path = join(dir, name);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
  return path;
};
/** What the renderer's own reader makes of a cue list on disk. */
const read = (path: string) => {
  const file = readCues(path);
  return {
    sources: [...file.sources].map(([name, { kind, path: shape }]) => [
      name,
      kind,
      shape,
    ]),
    cues: file.cues,
  };
};

test("a cue list has here the limits its reader gives it", () => {
  assert.equal(MOST_CUES, CUE_MAX_CUES);
  assert.equal(MOST_GAIN, CUE_MAX_GAIN);
  assert.equal(MOST_CUE_SECONDS, MOVIE_AUDIO_MAX_SECONDS);
  assert.equal(MOST_CUE_SOURCES, MOST_SCENES);
  assert.equal(MOST_CUES_BYTES, MOST_MOVIE_BYTES);
  assert.deepEqual(Object.values(CUE_KINDS).sort(), [...READER_KINDS].sort());
});

test("a cue list is read with each cue's shape and layer, and written back as it was", () => {
  const sheet = parseCues(JSON.stringify(LIST));
  assert.deepEqual(sheet.cues, [
    {
      source: "music.shape",
      at: 0,
      layer: "music",
      name: "theme",
      gain: 0.8,
      trim: 1,
      duration: 6,
      fadeIn: 0.5,
      fadeOut: 2,
    },
    { source: "lines/hello.shape", at: 3.2, layer: "dialogue", name: "hello" },
    {
      source: "crash.shape",
      at: 7,
      layer: "effect",
      name: "crash",
      trim: 0.1,
      duration: 1.5,
      fadeOut: 0.2,
    },
    { source: "music.shape", at: 8, layer: "music", name: "theme", gain: 0 },
  ]);
  const written = serializeCues(sheet);
  assert.deepEqual(JSON.parse(written), LIST);
  assert.deepEqual(parseCues(written), sheet);
  assert.ok(written.endsWith("}\n"));
});

test("what the editor writes is what the renderer's reader reads, on disk", () => {
  for (const shape of ["music.shape", "lines/hello.shape", "crash.shape"])
    put(`film/${shape}`, "sphere\n");
  // The reader's own example, through the editor and back to the reader.
  const asGiven = read(put("film/given.cues.json", JSON.stringify(LIST)));
  const sheet = parseCues(JSON.stringify(LIST));
  const path = put("film/film.cues.json", serializeCues(sheet));
  assert.deepEqual(read(path), asGiven);
  assert.deepEqual(asGiven.cues, LIST.cues);

  // And cues made in the editor: sources by path and layer, named for their
  // files, a .shape on two layers as two sources of two kinds.
  let made: CueSheet = { cues: [] };
  for (const cue of [
    { source: "music.shape", at: 0, layer: "music", gain: 0.5, fadeOut: 2 },
    { source: "./music.shape", at: 4, layer: "music", trim: 1, duration: 2 },
    { source: "music.shape", at: 6, layer: "effect", gain: 8 },
    { source: "lines/hello.shape", at: 1.5, layer: "dialogue", fadeIn: 0.1 },
  ] as const)
    made = addCue(made, cue);
  const edited = put("film/edited.cues.json", serializeCues(made));
  assert.deepEqual(read(edited), {
    sources: [
      ["music", "score", join(dir, "film/music.shape")],
      ["music-2", "effect", join(dir, "film/music.shape")],
      ["hello", "voice", join(dir, "film/lines/hello.shape")],
    ],
    cues: [
      { source: "music", at: 0, gain: 0.5, fadeOut: 2 },
      { source: "music", at: 4, trim: 1, duration: 2 },
      { source: "music-2", at: 6, gain: 8 },
      { source: "hello", at: 1.5, fadeIn: 0.1 },
    ],
  });
  // The numbers at the limits are the reader's to take, too.
  const far = setCue(made, 0, { at: MOST_CUE_SECONDS, gain: MOST_GAIN });
  assert.equal(
    read(put("film/far.cues.json", serializeCues(far))).cues[0]?.at,
    MOST_CUE_SECONDS,
  );
});

test("cues of one shape on one layer share a source, and keep what each has", () => {
  // Two names for one score, and the same shape as an effect: the two are
  // one source, called as the first was, and the effect stays its own.
  const sheet = parseCues(
    JSON.stringify({
      sources: {
        a: { kind: "score", shape: "music.shape" },
        b: { kind: "score", shape: "music.shape" },
        c: { kind: "effect", shape: "music.shape" },
      },
      cues: [
        { source: "b", at: 0, gain: 0.25 },
        { source: "a", at: 2, gain: 2, fadeIn: 1 },
        { source: "c", at: 3, gain: 0.5 },
        { source: "b", at: 5 },
      ],
    }),
  );
  assert.deepEqual(JSON.parse(serializeCues(sheet)), {
    sources: {
      b: { kind: "score", shape: "music.shape" },
      c: { kind: "effect", shape: "music.shape" },
    },
    cues: [
      { source: "b", at: 0, gain: 0.25 },
      { source: "b", at: 2, gain: 2, fadeIn: 1 },
      { source: "c", at: 3, gain: 0.5 },
      { source: "b", at: 5 },
    ],
  });
  // A cue moved to another layer or shape is of another source; its name is
  // kept where it is free, and its shape's taken where it has none.
  const moved = setCue(sheet, 3, { layer: "dialogue" });
  assert.deepEqual(
    cueSources(setCue(moved, 2, { source: "sounds/Door.SHAPE" }).cues),
    {
      sources: [
        { name: "b", kind: "score", shape: "music.shape" },
        { name: "Door", kind: "effect", shape: "sounds/Door.SHAPE" },
        { name: "b-2", kind: "voice", shape: "music.shape" },
      ],
      of: [0, 0, 1, 2],
    },
  );
  // A name that is a key of every object is a source's name all the same.
  const odd = list({
    sources: Object.fromEntries([["__proto__", LIST.sources.theme]]),
    cues: [{ source: "__proto__", at: 0 }],
  });
  assert.equal(parseCues(odd).cues[0]?.name, "__proto__");
  assert.deepEqual(JSON.parse(serializeCues(parseCues(odd))), JSON.parse(odd));
});

test("a file that is no cue list is refused as its reader refuses it, and says where", () => {
  const cue = (change: object) => () =>
    parseCues(list({ cues: [{ ...LIST.cues[0], ...change }, ...LIST.cues] }));
  const refused = (text: string, why: RegExp) => {
    assert.throws(() => parseCues(text), why);
    // The renderer's reader refuses it too (for a reason of its own wording).
    assert.throws(() => readCues(put("bad/bad.cues.json", text)));
  };
  for (const shape of ["music.shape", "lines/hello.shape", "crash.shape"])
    put(`bad/${shape}`, "sphere\n");
  assert.doesNotThrow(() => readCues(put("bad/bad.cues.json", list({}))));

  assert.throws(() => parseCues(""), SyntaxError);
  assert.throws(() => parseCues("{"), SyntaxError);
  refused("\uFEFF" + list({}), /not JSON/);
  refused("[]", /"sources", by name, and a list of "cues"/);
  refused('{"fps":10,"shots":[]}', /"sources", by name/);
  // The editor's file of before: cues by their shape, with a layer each.
  refused(
    '{"cues":[{"source":"a.shape","at":0,"layer":"music"}]}',
    /"sources", by name/,
  );
  refused(list({ note: "kept" }), /The cues file has "note"/);
  refused(list({ cues: [] }), /has no cue/);
  refused(
    list({ sources: { ...LIST.sources, spare: LIST.sources.theme } }),
    /sources\["spare"\]: the source is played by no cue/,
  );
  const source = (change: unknown) =>
    list({ sources: { ...LIST.sources, theme: change } });
  refused(
    source({ kind: "music", shape: "a.shape" }),
    /sources\["theme"\]\.kind/,
  );
  refused(
    source({ kind: "score", shape: "a.wav" }),
    /sources\["theme"\]\.shape/,
  );
  refused(
    source({ kind: "score", shape: ".shape" }),
    /sources\["theme"\]\.shape/,
  );
  refused(
    source({ kind: "score", shape: "a.shape " }),
    /sources\["theme"\]\.shape/,
  );
  refused(
    source({ kind: "score", shape: "a.shape", gain: 1 }),
    /sources\["theme"\] has "gain"/,
  );
  refused(source("music.shape"), /sources\["theme"\]: a source is an object/);

  for (const [change, why] of [
    [{ source: "music.shape" }, /cues\[0\]\.source: "music.shape" is not one/],
    [{ source: 1 }, /cues\[0\]\.source/],
    [{ at: undefined }, /cues\[0\]\.at/],
    [{ at: null }, /cues\[0\]\.at/],
    [{ at: -1 }, /cues\[0\]\.at/],
    [{ at: MOVIE_AUDIO_MAX_SECONDS + 1 }, /cues\[0\]\.at/],
    [{ layer: "music" }, /cues\[0\] has "layer"/],
    [{ name: "theme" }, /cues\[0\] has "name"/],
    [{ fadeout: 1 }, /cues\[0\] has "fadeout"/],
    [{ gain: CUE_MAX_GAIN + 0.5 }, /cues\[0\]\.gain: .* at most 8/],
    [{ gain: "1" }, /cues\[0\]\.gain/],
    [{ trim: -1 }, /cues\[0\]\.trim/],
    [{ duration: 0 }, /cues\[0\]\.duration/],
    [{ duration: 601 }, /cues\[0\]\.duration/],
    [{ fadeOut: -0.1 }, /cues\[0\]\.fadeOut/],
  ] as const) {
    assert.throws(cue(change), why);
    const text = list({ cues: [{ ...LIST.cues[0], ...change }] });
    assert.throws(() => readCues(put("bad/bad.cues.json", text)));
  }
  assert.throws(() => parseCues('{"sources":{},"cues":[1e999]}'), /cues\[0\]/);

  const many = (count: number, cues: number) => {
    const names = Array.from({ length: count }, (_, index) => `s${index}`);
    return JSON.stringify({
      sources: Object.fromEntries(
        names.map((name) => [name, { kind: "effect", shape: `${name}.shape` }]),
      ),
      cues: Array.from({ length: cues }, (_, index) => ({
        source: names[index % count],
        at: 0,
      })),
    });
  };
  assert.equal(parseCues(many(64, 256)).cues.length, 256);
  refused(many(65, 65), /65 sources is more than the 64/);
  refused(many(1, 257), /at most 256 cues/);
  refused(" ".repeat(MOST_MOVIE_BYTES + 1), /too large/);
  // (Bytes, as the reader counts a file: not the letters there are.)
  assert.throws(
    () => parseCues("é".repeat(MOST_MOVIE_BYTES / 2 + 1)),
    /too large/,
  );
});

test("cues are added, changed and removed, and a bad change is refused", () => {
  const sheet = parseCues(JSON.stringify(LIST));
  const added = addCue(sheet, { source: "b.shape", at: 4, layer: "effect" });
  assert.equal(added.cues.length, 5);
  assert.equal(sheet.cues.length, 4);
  const set = setCue(added, 0, { gain: 2, duration: null, layer: "effect" });
  assert.deepEqual(set.cues[0], {
    source: "music.shape",
    at: 0,
    layer: "effect",
    name: "theme",
    gain: 2,
    trim: 1,
    fadeIn: 0.5,
    fadeOut: 2,
  });
  // Another source is not called as the old one was.
  assert.deepEqual(setCue(added, 1, { source: "lines/bye.shape" }).cues[1], {
    source: "lines/bye.shape",
    at: 3.2,
    layer: "dialogue",
  });
  assert.throws(() => setCue(added, 0, { gain: -1 }), /cues\[0\]\.gain/);
  assert.throws(() => setCue(added, 0, { gain: 9 }), /gain .* at most 8/);
  assert.throws(() => setCue(added, 0, { at: null }), /cues\[0\]\.at/);
  assert.throws(() => setCue(added, 0, { at: 601 }), /cues\[0\]\.at/);
  assert.throws(() => setCue(added, 0, { source: "a.wav" }), /\.source/);
  assert.throws(() => setCue(added, 0, { source: "a.shape " }), /\.source/);
  assert.throws(() => setCue(added, 9, { at: 1 }), RangeError);
  assert.throws(
    () => addCue(sheet, { source: "b.shape", at: 0, id: 1 } as never),
    /cues\[4\] has "id"/,
  );
  const removed = removeCue(set, 1);
  assert.deepEqual(
    removed.cues.map((cue) => cue.source),
    ["music.shape", "crash.shape", "music.shape", "b.shape"],
  );
  assert.throws(() => removeCue(removed, 4), RangeError);

  // No more cues or sources than a file may have, and no file of none.
  let full: CueSheet = { cues: [] };
  for (let index = 0; index < MOST_CUE_SOURCES; index++)
    full = addCue(full, { source: `s${index}.shape`, at: 0, layer: "effect" });
  assert.throws(
    () => addCue(full, { source: "one-more.shape", at: 0, layer: "effect" }),
    /65 sources is more than the 64/,
  );
  for (let index = MOST_CUE_SOURCES; index < MOST_CUES; index++)
    full = addCue(full, { source: "s0.shape", at: index, layer: "effect" });
  // (One of a source's cues on another layer is one more source.)
  assert.throws(() => setCue(full, 0, { layer: "music" }), /65 sources/);
  assert.throws(
    () => addCue(full, { source: "s0.shape", at: 0, layer: "effect" }),
    /at most 256 cues/,
  );
  assert.equal(parseCues(serializeCues(full)).cues.length, MOST_CUES);
  assert.throws(() => serializeCues({ cues: [] }), /at least one cue/);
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
    cues: parseCues(JSON.stringify(LIST)),
    subtitles: parseVtt(VTT),
  };
  const b = { ...a, cues: removeCue(a.cues, 0) };
  const history = commit(startHistory(a), b);
  assert.equal(undo(history).present, a);
  assert.equal(undo(history).present.subtitles, b.subtitles);
  assert.equal(redo(undo(history)).present, b);
});
