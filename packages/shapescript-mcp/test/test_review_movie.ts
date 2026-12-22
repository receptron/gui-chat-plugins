// The movie review (scripts/review-movie.ts, scripts/movieReview.ts) without
// a movie and without ffmpeg: frames are made here, and the tools are stood
// in for. With REVIEW_MOVIE_FFMPEG=1 the last test makes a real movie with
// ffmpeg and reviews it; CI does not set it.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  analyzeFrames,
  ContactSheet,
  DEFAULT_THRESHOLDS,
  encodePng,
  FrameAnalyzer,
  parseAllow,
  planTiles,
  sheetLayout,
  subtractSpans,
  type Timeline,
} from "../scripts/movieReview";
import {
  decodeArguments,
  DEFAULT_OPTIONS,
  main,
  MAX_ALLOW_FILE,
  parseAllowFile,
  parseCommand,
  parseProbe,
  parseVolume,
  reviewMovie,
  showinfoTime,
  summary,
  UsageError,
  type MovieTools,
  type ReviewOptions,
} from "../scripts/review-movie";
import { decodePng } from "../src/png";

const W = 32;
const H = 18;

/** A frame of one grey. */
const flat = (value: number) => new Uint8Array(W * H * 3).fill(value);

/** A frame of stripes that move with `step`: two `shot`s do not look alike. */
function moving(step: number, shot = 0): Uint8Array {
  const rgb = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const value = shot
        ? ((x * 11 + y * 2 + step * 3) % 100) + 100
        : ((x * 5 + y * 3 + step * 3) % 180) + 40;
      rgb.fill(value, 3 * (y * W + x), 3 * (y * W + x) + 3);
    }
  return rgb;
}

/** The records of `frames`, and a timeline at 30 frames a second (or at
 *  `times`). */
function measured(frames: Uint8Array[], times?: number[], end?: number) {
  const analyzer = new FrameAnalyzer(W, H, DEFAULT_THRESHOLDS);
  for (const frame of frames) analyzer.push(frame);
  const at = times ?? frames.map((_, i) => i / 30);
  const timeline: Timeline = {
    times: at,
    end: end ?? (at[at.length - 1] ?? 0) + 1 / 30,
  };
  return { records: analyzer.records, timeline };
}

const near = (actual: number | undefined, expected: number) =>
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) < 1e-4,
    `${actual} is not ${expected}`,
  );

describe("a frame's numbers", () => {
  it("knows black, white and what is between", () => {
    const analyzer = new FrameAnalyzer(W, H, DEFAULT_THRESHOLDS);
    const black = analyzer.push(flat(0));
    assert.equal(black.dark, true);
    assert.equal(black.under, false, "dark is said once, not as exposure too");
    assert.equal(black.mean, 0);
    const white = analyzer.push(flat(255));
    assert.equal(white.white, true);
    assert.equal(white.over, false);
    assert.equal(white.mean, 1);
    assert.equal(white.diff, 1);
    const grey = analyzer.push(flat(128));
    assert.deepEqual(
      [grey.dark, grey.white, grey.under, grey.over],
      [false, false, false, false],
    );
    near(grey.p99, 128 / 255);
  });

  it("counts a few bright pixels as not dark only past the coverage", () => {
    const analyzer = new FrameAnalyzer(W, H, DEFAULT_THRESHOLDS);
    const speck = flat(0);
    speck.fill(255, 0, 3 * 5); // 5 of 576 pixels: under 2%
    assert.equal(analyzer.push(speck).dark, true);
    const patch = flat(0);
    patch.fill(255, 0, 3 * 40); // 7%
    assert.equal(analyzer.push(patch).dark, false);
  });

  it("says exposure: nothing bright, or much of it clipped", () => {
    const analyzer = new FrameAnalyzer(W, H, DEFAULT_THRESHOLDS);
    assert.equal(analyzer.push(flat(50)).under, true);
    // A small lit thing on a dark background is how a model is shown.
    const lit = flat(30);
    lit.fill(160, 0, 3 * 12); // 2% of the frame
    assert.equal(analyzer.push(lit).under, false);
    const blown = flat(120);
    blown.fill(255, 0, 3 * W * 12);
    const record = analyzer.push(blown);
    assert.equal(record.over, true);
    assert.equal(record.white, false);
    near(record.clipHigh, 12 / 18);
  });

  it("takes a small thing that moves for movement, and a drift too", () => {
    const analyzer = new FrameAnalyzer(W, H, DEFAULT_THRESHOLDS);
    analyzer.push(flat(100));
    assert.equal(analyzer.push(flat(100)).still, true);
    const noisy = flat(100);
    noisy.fill(102, 0, 3 * 100); // the encoder's noise
    assert.equal(analyzer.push(noisy).still, true);
    const dot = flat(100);
    dot.fill(200, 0, 3); // one pixel: nothing to the mean
    assert.equal(analyzer.push(dot).still, false);
    // A slow fade: each frame is like the one before, not like the first.
    const fade = new FrameAnalyzer(W, H, DEFAULT_THRESHOLDS);
    const stills = Array.from({ length: 40 }, (_, i) =>
      fade.push(flat(100 + i)),
    );
    assert.ok(stills.filter((record) => !record.still).length > 3);
  });

  it("refuses a frame of another size", () => {
    const analyzer = new FrameAnalyzer(W, H, DEFAULT_THRESHOLDS);
    assert.throws(() => analyzer.push(new Uint8Array(12)), /not 32×18/);
  });
});

describe("findings by time and by frame", () => {
  const frames = Array.from({ length: 60 }, (_, i) =>
    i >= 30 && i < 45 ? flat(0) : moving(i),
  );

  it("reports a dark stretch once, with its frames and its times", () => {
    const { records, timeline } = measured(frames);
    const { findings, cuts } = analyzeFrames(
      records,
      timeline,
      DEFAULT_THRESHOLDS,
    );
    assert.deepEqual(
      findings.map((finding) => finding.kind),
      ["dark"],
      "black is dark, and is not frozen as well",
    );
    const [dark] = findings;
    assert.equal(dark?.severity, "error");
    assert.equal(dark?.startFrame, 30);
    assert.equal(dark?.endFrame, 44);
    assert.equal(dark?.frames, 15);
    near(dark?.start, 1);
    near(dark?.end, 1.5);
    near(dark?.duration, 0.5);
    assert.deepEqual(
      cuts.map((cut) => [cut.beforeFrame, cut.frame]),
      [
        [29, 30],
        [44, 45],
      ],
    );
  });

  it("does not call black that lasts frozen as well", () => {
    const long = Array.from({ length: 90 }, (_, i) =>
      i >= 20 && i < 65 ? flat(0) : moving(i),
    );
    const { records, timeline } = measured(long);
    assert.deepEqual(
      analyzeFrames(records, timeline, DEFAULT_THRESHOLDS).findings.map((f) => [
        f.kind,
        f.startFrame,
        f.endFrame,
      ]),
      [["dark", 20, 64]],
    );
  });

  it("leaves out what is allowed, and reports the rest", () => {
    const { records, timeline } = measured(frames);
    const all = analyzeFrames(records, timeline, DEFAULT_THRESHOLDS, [
      parseAllow("dark:0.9-1.6"),
      parseAllow("white:all"),
    ]);
    assert.deepEqual(all.findings, []);
    assert.deepEqual(
      all.allowed.map((span) => [span.kind, span.startFrame, span.endFrame]),
      [["dark", 30, 44]],
    );
    assert.deepEqual(all.allow, [
      { spec: "dark:0.9-1.6", used: true },
      { spec: "white:all", used: false },
    ]);
    const part = analyzeFrames(records, timeline, DEFAULT_THRESHOLDS, [
      parseAllow("any:f30-f39"),
    ]);
    assert.deepEqual(
      part.findings.map((f) => [f.kind, f.startFrame, f.endFrame]),
      [["dark", 40, 44]],
    );
    assert.deepEqual(
      part.allowed.map((span) => [span.startFrame, span.endFrame]),
      [[30, 39]],
    );
    const other = analyzeFrames(records, timeline, DEFAULT_THRESHOLDS, [
      parseAllow("frozen:0-"),
    ]);
    assert.equal(
      other.findings.length,
      1,
      "another kind's range allows nothing",
    );
  });

  it("does not report a stretch shorter than its minimum", () => {
    const { records, timeline } = measured(frames);
    const { findings } = analyzeFrames(records, timeline, {
      ...DEFAULT_THRESHOLDS,
      minDark: 0.6,
    });
    // Half a second of black under the minimum for dark is still a picture
    // that does not change, but for less than the second that is frozen.
    assert.deepEqual(findings, []);
  });

  it("reports frames that are the same as frozen", () => {
    const held = Array.from({ length: 90 }, (_, i) =>
      i >= 20 && i < 65 ? moving(20) : moving(i),
    );
    const { records, timeline } = measured(held);
    const { findings } = analyzeFrames(records, timeline, DEFAULT_THRESHOLDS);
    assert.deepEqual(
      findings.map((f) => [f.kind, f.startFrame, f.endFrame]),
      [["frozen", 20, 64]],
    );
    near(findings[0]?.duration, 1.5);
  });

  it("reports one frame left on screen as frozen (a recorder that skips)", () => {
    const { records, timeline } = measured(
      [moving(0), moving(1), moving(2), moving(3)],
      [0, 1 / 30, 3, 3 + 1 / 30],
    );
    const { findings } = analyzeFrames(records, timeline, DEFAULT_THRESHOLDS);
    assert.deepEqual(
      findings.map((f) => [f.kind, f.startFrame, f.endFrame, f.frames]),
      [["frozen", 1, 1, 1]],
    );
    near(findings[0]?.start, 1 / 30);
    near(findings[0]?.end, 3);
  });

  it("reports the last frame held to the end of the video", () => {
    const { records, timeline } = measured(
      [moving(0), moving(1), moving(2)],
      undefined,
      2.5,
    );
    const { findings } = analyzeFrames(records, timeline, DEFAULT_THRESHOLDS);
    assert.deepEqual(
      findings.map((f) => [f.kind, f.startFrame, f.end]),
      [["frozen", 2, 2.5]],
    );
  });

  it("warns of exposure only when it lasts", () => {
    const dim = Array.from({ length: 60 }, (_, i) =>
      i < 24 ? flat(40 + (i % 2) * 20) : moving(i),
    );
    const { records, timeline } = measured(dim);
    const { findings } = analyzeFrames(records, timeline, DEFAULT_THRESHOLDS);
    assert.deepEqual(
      findings.map((f) => [f.kind, f.severity, f.startFrame, f.endFrame]),
      [["underexposed", "warning", 0, 23]],
    );
    const brief = measured(dim.slice(14));
    assert.deepEqual(
      analyzeFrames(brief.records, brief.timeline, DEFAULT_THRESHOLDS).findings,
      [],
    );
  });

  it("finds a change of shot, and not movement", () => {
    const two = Array.from({ length: 40 }, (_, i) => moving(i, i < 25 ? 0 : 1));
    const { records, timeline } = measured(two);
    const { cuts, shots, findings } = analyzeFrames(
      records,
      timeline,
      DEFAULT_THRESHOLDS,
    );
    assert.deepEqual(findings, []);
    assert.equal(cuts.length, 1);
    assert.equal(cuts[0]?.frame, 25);
    assert.equal(cuts[0]?.beforeFrame, 24);
    near(cuts[0]?.time, 25 / 30);
    assert.deepEqual(
      shots.map((shot) => [shot.startFrame, shot.endFrame]),
      [
        [0, 24],
        [25, 39],
      ],
    );
    // The same change every frame is how the movie moves, not a cut.
    const shaking = measured(
      Array.from({ length: 30 }, (_, i) => moving(i, i % 2)),
    );
    assert.deepEqual(
      analyzeFrames(shaking.records, shaking.timeline, DEFAULT_THRESHOLDS).cuts,
      [],
    );
  });

  it("needs a time for every frame", () => {
    const { records } = measured(frames);
    assert.throws(() =>
      analyzeFrames(records, { times: [0], end: 1 }, DEFAULT_THRESHOLDS),
    );
  });
});

describe("ranges that are meant", () => {
  it("reads seconds, frames, to the end and all", () => {
    assert.deepEqual(parseAllow("dark:1.5-2.25"), {
      kind: "dark",
      start: 1.5,
      end: 2.25,
      unit: "time",
      spec: "dark:1.5-2.25",
    });
    const frames = parseAllow("frozen:f0-f29");
    assert.deepEqual([frames.unit, frames.start, frames.end], ["frame", 0, 29]);
    assert.equal(parseAllow("white:12-").end, Infinity);
    assert.equal(parseAllow("overexposed:all").end, Infinity);
    assert.equal(parseAllow("any:f7-f7").start, 7);
  });

  it("refuses what it cannot read, saying how to write it", () => {
    for (const spec of [
      "dark",
      "black:0-1",
      "dark:2-1",
      "dark:1-1",
      "dark:f1-2",
      "dark:f1.5-f3",
      "dark:-1-2",
      "missing-video:0-1",
    ])
      assert.throws(() => parseAllow(spec), /--allow/, spec);
  });

  it("takes holes out of a span", () => {
    assert.deepEqual(
      subtractSpans({ start: 0, end: 10 }, [
        { start: 8, end: 12 },
        { start: -1, end: 2 },
        { start: 4, end: 5 },
        { start: 20, end: 30 },
      ]),
      {
        kept: [
          { start: 2, end: 4 },
          { start: 5, end: 8 },
        ],
        removed: [
          { start: 0, end: 2 },
          { start: 4, end: 5 },
          { start: 8, end: 10 },
        ],
      },
    );
  });
});

describe("the contact sheet", () => {
  const timeline: Timeline = {
    times: Array.from({ length: 100 }, (_, i) => i / 25),
    end: 4,
  };
  const cut = (index: number, frame: number) => ({
    index,
    frame,
    time: frame / 25,
    beforeFrame: frame - 1,
    beforeTime: (frame - 1) / 25,
    score: 0.5,
  });
  const dark = {
    kind: "dark" as const,
    severity: "error" as const,
    message: "",
    startFrame: 50,
    endFrame: 59,
  };

  it("has the frames either side of a cut and of a finding", () => {
    const { tiles, omitted } = planTiles({
      timeline,
      findings: [dark],
      cuts: [cut(1, 50), cut(2, 80)],
      most: 48,
      samples: 4,
    });
    assert.equal(omitted, 0);
    const by = new Map(tiles.map((tile) => [tile.frame, tile]));
    assert.deepEqual(by.get(49)?.labels, ["CUT 1 BEFORE", "#1 DARK BEFORE"]);
    assert.deepEqual(by.get(50)?.labels, ["CUT 1 AFTER", "#1 DARK START"]);
    assert.equal(by.get(50)?.tone, "error", "the worst reason colours a tile");
    assert.deepEqual(by.get(59)?.labels, ["#1 DARK END"]);
    assert.deepEqual(by.get(60)?.labels, ["#1 DARK AFTER"]);
    assert.deepEqual(by.get(79)?.labels, ["CUT 2 BEFORE"]);
    assert.deepEqual(by.get(80)?.labels, ["CUT 2 AFTER"]);
    assert.equal(by.get(80)?.time, 3.2);
    assert.deepEqual(by.get(12)?.labels, ["SAMPLE"]);
    assert.deepEqual(
      tiles.map((tile) => tile.frame),
      [...tiles.map((tile) => tile.frame)].sort((a, b) => a - b),
    );
  });

  it("is never more than it was allowed, and says what it left out", () => {
    const cuts = Array.from({ length: 30 }, (_, i) => cut(i + 1, 3 * i + 2));
    const { tiles, omitted } = planTiles({
      timeline,
      findings: [dark],
      cuts,
      most: 16,
      samples: 12,
    });
    assert.ok(tiles.length <= 16);
    assert.ok(omitted > 0);
    assert.ok(tiles.some((tile) => tile.labels.includes("#1 DARK START")));
    assert.ok(tiles.some((tile) => tile.labels.includes("SAMPLE")));
    assert.deepEqual(
      planTiles({ timeline, findings: [], cuts, most: 0, samples: 12 }).tiles,
      [],
    );
  });

  it("is a PNG with each picture in its place, in a border of its tone", async () => {
    const layout = sheetLayout(3, 2, 16, 10);
    assert.deepEqual([layout.columns, layout.rows], [2, 2]);
    const sheet = new ContactSheet(layout);
    const picture = new Uint8Array(16 * 10 * 3).fill(77);
    sheet.place(
      2,
      { frame: 123, time: 4.5, labels: ["CUT 1 AFTER"], tone: "cut" },
      picture,
    );
    const { row, column, x, y } = sheet.cell(2);
    assert.deepEqual([row, column], [1, 0]);
    const png = sheet.png();
    const image = await decodePng(png, { maxSide: 4096, maxPixels: 1 << 22 });
    assert.equal(image.width, layout.width);
    assert.equal(image.height, layout.height);
    const pixel = (px: number, py: number) => [
      ...image.data.subarray(
        4 * (py * layout.width + px),
        4 * (py * layout.width + px) + 3,
      ),
    ];
    assert.deepEqual(pixel(x, y), [232, 200, 48]);
    assert.deepEqual(pixel(x + 3, y + 3), [77, 77, 77]);
    assert.deepEqual(pixel(x + 18, y + 12), [77, 77, 77]);
    // "F": its top-left pixel is ink, under the picture.
    assert.deepEqual(pixel(x, y + 10 + 6 + 4), [232, 232, 232]);
    assert.throws(() =>
      sheet.place(
        0,
        { frame: 0, time: 0, labels: [], tone: "sample" },
        flat(0),
      ),
    );
  });

  it("encodes pixels a PNG reader gives back", async () => {
    const rgb = Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 8, 7]);
    const image = await decodePng(encodePng(rgb, 2, 2), {
      maxSide: 8,
      maxPixels: 64,
    });
    assert.equal(image.width, 2);
    assert.equal(image.height, 2);
    assert.deepEqual(
      [...image.data],
      [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 8, 7, 255],
    );
    assert.throws(() => encodePng(rgb, 3, 2));
  });
});

describe("what ffprobe and ffmpeg say", () => {
  it("reads a recorder's MP4, which says little of durations", () => {
    const probe = parseProbe({
      format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "4.033000" },
      streams: [
        {
          codec_type: "audio",
          codec_name: "aac",
          sample_rate: "48000",
          channels: 2,
        },
        {
          codec_type: "video",
          codec_name: "h264",
          width: 1280,
          height: 720,
          pix_fmt: "yuv420p",
          avg_frame_rate: "0/0",
          r_frame_rate: "30/1",
          start_time: "0.000000",
        },
      ],
    });
    assert.deepEqual(probe, {
      container: "mov,mp4,m4a,3gp,3g2,mj2",
      duration: 4.033,
      video: {
        codec: "h264",
        width: 1280,
        height: 720,
        pixelFormat: "yuv420p",
        frameRate: 30,
        startTime: 0,
      },
      audio: { codec: "aac", sampleRate: 48000, channels: 2 },
    });
  });

  it("knows a movie on its side, a cover picture, and no stream at all", () => {
    const turned = parseProbe({
      streams: [
        {
          codec_type: "video",
          codec_name: "h264",
          width: 1920,
          height: 1080,
          side_data_list: [{ rotation: -90 }],
        },
      ],
    });
    assert.deepEqual([turned.video?.width, turned.video?.height], [1080, 1920]);
    const cover = parseProbe({
      streams: [
        { codec_type: "audio", codec_name: "mp3" },
        {
          codec_type: "video",
          codec_name: "mjpeg",
          width: 500,
          height: 500,
          disposition: { attached_pic: 1 },
        },
      ],
    });
    assert.equal(cover.video, undefined);
    assert.equal(cover.audio?.codec, "mp3");
    assert.deepEqual(parseProbe({}), {});
    assert.deepEqual(parseProbe(null), {});
  });

  it("reads a frame's time from showinfo's line and no other", () => {
    assert.equal(
      showinfoTime(
        "[Parsed_showinfo_0 @ 0x600001] n:  12 pts:  6144 pts_time:0.4     duration:    512 duration_time:0.0333 fmt:yuv420p",
      ),
      0.4,
    );
    assert.equal(
      showinfoTime("[Parsed_showinfo_1 @ 0x1] n:0 pts:-512 pts_time:-0.0333 x"),
      -0.0333,
    );
    assert.equal(
      showinfoTime("[Parsed_showinfo_0 @ 0x1] config in time_base: 1/15360"),
      undefined,
    );
    assert.equal(showinfoTime("frame=  120 pts_time:4"), undefined);
  });

  it("reads the volume, silence included", () => {
    assert.deepEqual(
      parseVolume(
        "[Parsed_volumedetect_0 @ 0x1] mean_volume: -23.4 dB\n[Parsed_volumedetect_0 @ 0x1] max_volume: -5.0 dB\n",
      ),
      { mean: -23.4, max: -5 },
    );
    assert.deepEqual(parseVolume("mean_volume: -inf dB\nmax_volume: -inf dB"), {
      mean: -Infinity,
      max: -Infinity,
    });
    assert.equal(parseVolume("nothing"), undefined);
  });

  it("asks ffmpeg for small frames of the local file, and for some by number", () => {
    const request = { width: 160, height: 90, maxSeconds: 60, maxFrames: 10 };
    const all = decodeArguments("/tmp/a movie.mp4", request, 2);
    const value = (args: string[], flag: string) =>
      args[args.indexOf(flag) + 1];
    assert.equal(value(all, "-i"), "/tmp/a movie.mp4");
    assert.equal(value(all, "-protocol_whitelist"), "file");
    assert.equal(value(all, "-t"), "60");
    assert.equal(value(all, "-threads"), "2");
    assert.ok(all.indexOf("-t") < all.indexOf("-i"), "a limit on what is read");
    assert.equal(
      value(all, "-vf"),
      "showinfo=checksum=0,scale=160:90:flags=area,format=rgb24",
    );
    const some = decodeArguments("m.mp4", { ...request, frames: [3, 40] }, 1);
    assert.equal(
      value(some, "-vf"),
      "select=eq(n\\,3)+eq(n\\,40),showinfo=checksum=0,scale=160:90:flags=area,format=rgb24",
    );
  });
});

describe("the command", () => {
  it("has defaults, and takes limits, thresholds and ranges", () => {
    const plain = parseCommand(["movie.mp4"]);
    assert.equal(plain.file, "movie.mp4");
    assert.deepEqual(plain.options, DEFAULT_OPTIONS);
    assert.deepEqual(plain.limits, {
      ffmpeg: "ffmpeg",
      ffprobe: "ffprobe",
      timeout: 300_000,
      threads: 2,
    });
    const set = parseCommand(
      [
        "m.mp4",
        "--min-freeze",
        "2.5",
        "--silence-db=-45",
        "--max-seconds",
        "30",
        "--tiles",
        "20",
        "--allow",
        "dark:0-1",
        "--allow",
        "frozen:f0-f10",
        "--audio",
        "required",
        "--strict",
        "--per-frame",
        "--report",
        "out.json",
        "--timeout",
        "20",
      ],
      { FFMPEG_PATH: "/opt/ffmpeg" },
    );
    assert.equal(set.options.thresholds.minFreeze, 2.5);
    assert.equal(set.options.thresholds.silenceDb, -45);
    assert.equal(set.options.thresholds.darkLevel, 0.1);
    assert.equal(set.options.maxSeconds, 30);
    assert.equal(set.options.tiles, 20);
    assert.deepEqual(
      set.options.allow.map((range) => range.spec),
      ["dark:0-1", "frozen:f0-f10"],
    );
    assert.equal(set.options.audio, "required");
    assert.equal(set.options.perFrame, true);
    assert.equal(set.strict, true);
    assert.equal(set.report, "out.json");
    assert.equal(set.limits.ffmpeg, "/opt/ffmpeg");
    assert.equal(set.limits.timeout, 20_000);
    assert.equal(parseCommand(["m.mp4", "--no-sheet"]).options.tiles, 0);
    assert.equal(parseCommand(["--help"]).help, true);
    assert.equal(
      DEFAULT_THRESHOLDS.minFreeze,
      1,
      "the defaults are not changed by a command",
    );
  });

  it("refuses what it cannot use, as a mistake in the command", () => {
    for (const argv of [
      [],
      ["a.mp4", "b.mp4"],
      ["a.mp4", "--tiles", "1000"],
      ["a.mp4", "--tiles", "2.5"],
      ["a.mp4", "--dark-level", "dim"],
      ["a.mp4", "--max-frames", "0"],
      ["a.mp4", "--audio", "loud"],
      ["a.mp4", "--allow", "dark"],
      ["a.mp4", "--nonsense"],
    ])
      assert.throws(() => parseCommand(argv), UsageError, argv.join(" "));
  });

  it("reads a file of ranges", () => {
    assert.deepEqual(
      parseAllowFile(
        '["dark:0-1", {"allow": "frozen:f3-f9", "why": "title card"}]',
      ).map((range) => [range.kind, range.unit, range.start, range.end]),
      [
        ["dark", "time", 0, 1],
        ["frozen", "frame", 3, 9],
      ],
    );
    for (const text of ["{", "{}", "[3]", '[{"range": "dark:0-1"}]', '["x"]'])
      assert.throws(() => parseAllowFile(text), UsageError, text);
  });

  it("says a file that is not there is a mistake in the command", async () => {
    await assert.rejects(
      main([join(tmpdir(), "no-such-movie-" + process.pid + ".mp4")], {}),
      UsageError,
    );
  });
});

describe("a review, with the tools stood in for", () => {
  const VIDEO = {
    codec_type: "video",
    codec_name: "h264",
    width: 1280,
    height: 720,
    avg_frame_rate: "30/1",
  };
  const AUDIO = { codec_type: "audio", codec_name: "aac" };

  /** A movie of 90 frames: stripes, black from frame 30 to 44, another shot
   *  from frame 60. `seen` is what was asked of the tools. */
  function movie(streams: object[], volume?: { mean: number; max: number }) {
    const seen: { decodes: Parameters<MovieTools["decode"]>[1][] } = {
      decodes: [],
    };
    const tools: MovieTools = {
      probe: async () => ({ format: { duration: "3.0" }, streams }),
      volume: async () => volume,
      decode: async (_file, request, onFrame) => {
        seen.decodes.push(request);
        const wanted =
          request.frames ?? Array.from({ length: 90 }, (_, i) => i);
        const times: number[] = [];
        const scale = request.width / W;
        for (const frame of wanted.slice(0, request.maxFrames)) {
          const small =
            frame >= 30 && frame < 45
              ? flat(0)
              : moving(frame, frame < 60 ? 0 : 1);
          // The same picture at the size that was asked for.
          const rgb = new Uint8Array(request.width * request.height * 3);
          for (let y = 0; y < request.height; y++)
            for (let x = 0; x < request.width; x++) {
              const from =
                3 *
                (Math.min(H - 1, Math.floor(y / scale)) * W +
                  Math.min(W - 1, Math.floor(x / scale)));
              rgb.set(
                small.subarray(from, from + 3),
                3 * (y * request.width + x),
              );
            }
          onFrame(rgb, times.length);
          times.push(frame / 30);
        }
        return {
          times,
          stopped: !request.frames && wanted.length > request.maxFrames,
        };
      },
    };
    return { tools, seen };
  }
  const options = (extra: Partial<ReviewOptions> = {}): ReviewOptions => ({
    ...DEFAULT_OPTIONS,
    analysisWidth: 32,
    tileWidth: 64,
    ...extra,
  });

  it("reports by frame and by time, with a sheet of the frames around", async () => {
    const { tools, seen } = movie([VIDEO, AUDIO], { mean: -20, max: -3 });
    const { report, sheet } = await reviewMovie(
      "/movies/a.mp4",
      options({ perFrame: true }),
      tools,
    );
    assert.equal(report.ok, false);
    assert.equal(report.errors, 1);
    assert.deepEqual(
      report.findings.map((f) => [
        f.kind,
        f.startFrame,
        f.endFrame,
        f.start,
        f.end,
      ]),
      [["dark", 30, 44, 1, 1.5]],
    );
    assert.deepEqual(
      report.cuts.map((cut) => cut.frame),
      [30, 45, 60],
    );
    assert.equal(report.shots.length, 4);
    assert.deepEqual(report.analysis, {
      frames: 90,
      start: 0,
      end: 3,
      frameInterval: 0.033333,
      longestInterval: 0.033333,
      width: 32,
      height: 18,
      truncated: false,
    });
    assert.deepEqual(report.audio, { meanDb: -20, maxDb: -3 });
    assert.equal(report.exposure?.darkest.mean, 0);
    assert.equal(report.frames?.length, 90);
    assert.deepEqual(report.frames?.[30]?.is, ["dark"]);
    assert.deepEqual(report.frames?.[31]?.is, ["dark", "still"]);
    // The sheet: one more read, of just its frames, in order.
    assert.equal(seen.decodes.length, 2);
    const asked = seen.decodes[1]?.frames ?? [];
    for (const frame of [29, 30, 44, 45, 59, 60])
      assert.ok(asked.includes(frame), `frame ${frame} is on the sheet`);
    assert.deepEqual(
      asked,
      [...asked].sort((a, b) => a - b),
    );
    assert.deepEqual(
      report.contactSheet?.tiles.map((tile) => tile.frame),
      asked,
    );
    assert.ok(sheet);
    const image = await decodePng(sheet, { maxSide: 8192, maxPixels: 1 << 24 });
    assert.equal(image.width, report.contactSheet?.width);
    assert.equal(image.height, report.contactSheet?.height);
    const text = summary(report);
    assert.match(
      text,
      /ERROR {2}dark: dark for 0\.500s: 1\.000s–1\.500s, frames 30–44/,
    );
    assert.match(text, /FAILED: 1 error/);
    JSON.stringify(report);
  });

  it("passes a movie whose dark stretch is meant", async () => {
    const { tools } = movie([VIDEO]);
    const { report } = await reviewMovie(
      "a.mp4",
      options({ allow: [parseAllow("dark:1-1.5")], tiles: 0 }),
      tools,
    );
    assert.equal(report.ok, true);
    assert.deepEqual(report.findings, []);
    assert.equal(report.allowed.length, 1);
    assert.equal(report.contactSheet, undefined);
    assert.match(summary(report), /allowed {2}dark 1\.000s–1\.500s/);
  });

  it("says which streams are missing, unexpected or silent", async () => {
    const none = await reviewMovie("a.mp4", options(), movie([AUDIO]).tools);
    assert.deepEqual(
      none.report.findings.map((f) => [f.kind, f.severity]),
      [["missing-video", "error"]],
    );
    assert.equal(none.sheet, undefined);
    const allow = [parseAllow("dark:all")];
    const mute = await reviewMovie(
      "a.mp4",
      options({ audio: "required", allow }),
      movie([VIDEO]).tools,
    );
    assert.deepEqual(
      mute.report.findings.map((f) => f.kind),
      ["missing-audio"],
    );
    const loud = await reviewMovie(
      "a.mp4",
      options({ audio: "forbidden", allow }),
      movie([VIDEO, AUDIO], { mean: -20, max: -3 }).tools,
    );
    assert.deepEqual(
      loud.report.findings.map((f) => f.kind),
      ["unexpected-audio"],
    );
    const silent = movie([VIDEO, AUDIO], { mean: -Infinity, max: -Infinity });
    const quiet = await reviewMovie("a.mp4", options({ allow }), silent.tools);
    assert.deepEqual(
      quiet.report.findings.map((f) => [f.kind, f.severity]),
      [["silent-audio", "warning"]],
    );
    assert.equal(quiet.report.ok, true);
    assert.deepEqual(quiet.report.audio, { meanDb: null, maxDb: null });
    const strict = await reviewMovie(
      "a.mp4",
      options({ allow }),
      silent.tools,
      true,
    );
    assert.equal(strict.report.ok, false, "--strict fails on a warning");
  });

  it("reads no more than it may, and says the rest was not looked at", async () => {
    const { tools, seen } = movie([VIDEO]);
    const { report } = await reviewMovie(
      "a.mp4",
      options({ maxFrames: 20, maxSeconds: 2 }),
      tools,
    );
    assert.equal(seen.decodes[0]?.maxFrames, 20);
    assert.equal(seen.decodes[0]?.maxSeconds, 2);
    assert.equal(report.analysis.frames, 20);
    assert.equal(report.analysis.truncated, true);
    assert.deepEqual(
      report.findings.map((f) => [f.kind, f.severity]),
      [["incomplete", "warning"]],
    );
    assert.equal(report.ok, true);
  });

  it("says a video with no frame is one", async () => {
    const { tools } = movie([VIDEO]);
    const empty: MovieTools = {
      ...tools,
      decode: async () => ({ times: [], stopped: false }),
    };
    const { report } = await reviewMovie("a.mp4", options(), empty);
    assert.deepEqual(
      report.findings.map((f) => f.kind),
      ["no-frames"],
    );
  });

  describe("what the command writes, and what it reads", () => {
    const MOVIE = "not a movie, but the tools are stood in for";
    const links = process.platform !== "win32";

    /** A folder with a movie in it, and the command run there. */
    async function within(
      run: (place: {
        dir: string;
        file: string;
        review: (...argv: string[]) => Promise<number>;
        /** How many times the movie was asked about. */
        probes: () => number;
        /** The folder's files, and that the movie is as it was. */
        files: () => string[];
      }) => Promise<void>,
      tools = movie([VIDEO]).tools,
    ) {
      const dir = realpathSync(mkdtempSync(join(tmpdir(), "review-movie-")));
      const file = join(dir, "movie.mp4");
      writeFileSync(file, MOVIE);
      let probes = 0;
      const counted: MovieTools = {
        ...tools,
        probe: (path) => (probes++, tools.probe(path)),
      };
      try {
        await run({
          dir,
          file,
          review: (...argv) => main(argv, {}, () => {}, counted),
          probes: () => probes,
          files: () => {
            assert.equal(readFileSync(file, "utf8"), MOVIE);
            return readdirSync(dir).sort();
          },
        });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
    const refused = (pattern: RegExp) => (cause: unknown) =>
      cause instanceof UsageError && pattern.test(cause.message);

    it("writes the report and the sheet where there was nothing", async () => {
      await within(async ({ dir, file, review, files }) => {
        assert.equal(await review(file), 1);
        assert.deepEqual(files(), [
          "movie.mp4",
          "movie.mp4.review.json",
          "movie.mp4.review.png",
        ]);
        const report = join(dir, "r.json");
        const sheet = join(dir, "s.png");
        assert.equal(
          await review(file, "--report", report, "--sheet", sheet),
          1,
        );
        const written = JSON.parse(readFileSync(report, "utf8"));
        // The same file, whichever of its names each side has: Windows gives
        // a temp directory as C:\Users\RUNNER~1 and as C:\Users\runneradmin.
        assert.equal(
          realpathSync.native(written.contactSheet.path),
          realpathSync.native(sheet),
        );
        const image = await decodePng(readFileSync(sheet), {
          maxSide: 8192,
          maxPixels: 1 << 24,
        });
        assert.equal(image.width, written.contactSheet.width);
      });
    });

    it("does not write over the movie, nor over any file that is there", async () => {
      await within(async ({ dir, file, review, probes, files }) => {
        const other = join(dir, "other.txt");
        writeFileSync(other, "kept");
        for (const flag of ["--report", "--sheet"])
          for (const path of [file, other, dir])
            await assert.rejects(
              review(file, flag, path),
              refused(/already there/),
              `${flag} ${path}`,
            );
        // Nor over what an earlier run left, the names being its own.
        writeFileSync(file + ".review.json", "an earlier report");
        await assert.rejects(review(file), refused(/already there/));
        writeFileSync(file + ".review.png", "an earlier sheet");
        await assert.rejects(
          review(file, "--report", join(dir, "r.json")),
          refused(/review\.png is already there/),
        );
        assert.equal(probes(), 0, "refused before the movie is read");
        // A sheet that will not be written is in nobody's way.
        assert.equal(
          await review(file, "--report", join(dir, "r.json"), "--no-sheet"),
          1,
        );
        assert.deepEqual(files(), [
          "movie.mp4",
          "movie.mp4.review.json",
          "movie.mp4.review.png",
          "other.txt",
          "r.json",
        ]);
        assert.equal(readFileSync(other, "utf8"), "kept");
        assert.equal(
          readFileSync(file + ".review.json", "utf8"),
          "an earlier report",
        );
        assert.equal(
          readFileSync(file + ".review.png", "utf8"),
          "an earlier sheet",
        );
      });
    });

    it("knows a file by another spelling of its path", async () => {
      await within(async ({ dir, file, review, probes, files }) => {
        mkdirSync(join(dir, "sub"));
        const spelled = [
          [dir, "sub", "..", "movie.mp4"].join("/"),
          [dir, ".", "movie.mp4"].join("/"),
        ];
        if (links) {
          symlinkSync(dir, join(dir, "sub", "back"));
          spelled.push(join(dir, "sub", "back", "movie.mp4"));
        }
        for (const flag of ["--report", "--sheet"])
          for (const path of spelled)
            await assert.rejects(
              review(file, flag, path),
              refused(/already there/),
              `${flag} ${path}`,
            );
        // The report and the sheet as one file, spelled twice.
        const same = [[dir, "sub", "..", "out"].join("/"), join(dir, "out")];
        if (links) same.push(join(dir, "sub", "back", "out"));
        for (const sheet of same)
          await assert.rejects(
            review(file, "--report", join(dir, "out"), "--sheet", sheet),
            refused(/the same file/),
            sheet,
          );
        await assert.rejects(
          review(file, "--sheet", file + ".review.json"),
          refused(/the same file/),
        );
        await assert.rejects(
          review(file, "--report", join(dir, "nowhere", "r.json")),
          refused(/its folder is not there/),
        );
        assert.equal(probes(), 0);
        assert.deepEqual(files(), ["movie.mp4", "sub"]);
      });
    });

    it("does not write through a link", { skip: !links }, async () => {
      await within(async ({ dir, file, review, probes, files }) => {
        const other = join(dir, "other.txt");
        writeFileSync(other, "kept");
        symlinkSync(file, join(dir, "to-movie"));
        symlinkSync("other.txt", join(dir, "to-other"));
        symlinkSync(join(dir, "nothing-yet"), join(dir, "to-nothing"));
        // The report's own name, as a link somebody left.
        symlinkSync(file, file + ".review.json");
        for (const flag of ["--report", "--sheet"])
          for (const name of ["to-movie", "to-other", "to-nothing"])
            await assert.rejects(
              review(file, flag, join(dir, name)),
              refused(/already there/),
              `${flag} ${name}`,
            );
        await assert.rejects(review(file), refused(/already there/));
        assert.equal(probes(), 0);
        assert.equal(readFileSync(other, "utf8"), "kept");
        assert.equal(existsSync(join(dir, "nothing-yet")), false);
        assert.deepEqual(files(), [
          "movie.mp4",
          "movie.mp4.review.json",
          "other.txt",
          "to-movie",
          "to-nothing",
          "to-other",
        ]);
      });
    });

    it("makes its files itself: one that appears meanwhile is kept", async () => {
      for (const late of ["r.json", "s.png"]) {
        const { tools } = movie([VIDEO]);
        let dir = "";
        // Somebody else writes there while the movie is read.
        const racing: MovieTools = {
          ...tools,
          probe: async (path) => {
            writeFileSync(join(dir, late), "theirs");
            return tools.probe(path);
          },
        };
        await within(async (place) => {
          dir = place.dir;
          await assert.rejects(
            place.review(
              place.file,
              "--report",
              join(dir, "r.json"),
              "--sheet",
              join(dir, "s.png"),
            ),
            refused(/already there/),
          );
          assert.equal(readFileSync(join(dir, late), "utf8"), "theirs");
          // And the other one is not left behind without it.
          assert.deepEqual(place.files(), ["movie.mp4", late].sort());
        }, racing);
      }
    });

    it("reads an --allow-file, a file of a bounded size, and keeps it", async () => {
      await within(async ({ dir, file, review, probes, files }) => {
        const allow = join(dir, "movie.allow.json");
        const ranges = JSON.stringify([
          { allow: "dark:1-1.5", why: "the lights go out" },
        ]);
        writeFileSync(allow, ranges);
        for (const flag of ["--report", "--sheet"])
          await assert.rejects(
            review(file, "--allow-file", allow, flag, allow),
            refused(/already there/),
          );
        assert.equal(readFileSync(allow, "utf8"), ranges);

        const large = join(dir, "large.json");
        writeFileSync(large, `[${" ".repeat(MAX_ALLOW_FILE)}]`);
        await assert.rejects(
          review(file, "--allow-file", large),
          refused(/--allow-file .*more than 1048576 bytes/),
        );
        for (const path of [dir, join(dir, "none.json")])
          await assert.rejects(
            review(file, "--allow-file", path),
            refused(/--allow-file .*cannot read it/),
          );
        assert.equal(probes(), 0);
        assert.deepEqual(files(), [
          "large.json",
          "movie.allow.json",
          "movie.mp4",
        ]);

        // At the limit it is read, and what it allows is no finding.
        writeFileSync(
          allow,
          ranges + " ".repeat(MAX_ALLOW_FILE - ranges.length),
        );
        assert.equal(await review(file, "--allow-file", allow), 0);
        const report = JSON.parse(readFileSync(file + ".review.json", "utf8"));
        assert.deepEqual(report.allow, [{ spec: "dark:1-1.5", used: true }]);
        assert.equal(report.allowed.length, 1);
      });
    });
  });
});

describe("a real movie", { skip: !process.env.REVIEW_MOVIE_FFMPEG }, () => {
  it("is reviewed with ffmpeg: black in the middle, then another picture", async () => {
    const dir = mkdtempSync(join(tmpdir(), "review-movie-"));
    try {
      const file = join(dir, "made.mp4");
      execFileSync(
        process.env.FFMPEG_PATH ?? "ffmpeg",
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "lavfi",
          "-i",
          "testsrc2=size=640x360:rate=30:duration=2",
          "-f",
          "lavfi",
          "-i",
          "color=black:size=640x360:rate=30:duration=1",
          "-f",
          "lavfi",
          "-i",
          "smptebars=size=640x360:rate=30:duration=2",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:duration=5",
          "-filter_complex",
          "[0:v][1:v][2:v]concat=n=3:v=1[v]",
          "-map",
          "[v]",
          "-map",
          "3:a",
          "-pix_fmt",
          "yuv420p",
          "-y",
          file,
        ],
        { stdio: "inherit" },
      );
      const lines: string[] = [];
      const status = await main([file], process.env, (text) =>
        lines.push(text),
      );
      const report = JSON.parse(readFileSync(file + ".review.json", "utf8"));
      assert.equal(status, 1, lines.join("\n"));
      assert.equal(report.analysis.frames, 150);
      const dark = report.findings.filter(
        (f: { kind: string }) => f.kind === "dark",
      );
      assert.deepEqual(
        dark.map((f: { startFrame: number; endFrame: number }) => [
          f.startFrame,
          f.endFrame,
        ]),
        [[60, 89]],
      );
      near(dark[0].start, 2);
      near(dark[0].end, 3);
      // smptebars does not move: two seconds of it is frozen.
      assert.deepEqual(
        report.findings.map((f: { kind: string }) => f.kind),
        ["dark", "frozen"],
      );
      assert.deepEqual(
        report.cuts.map((cut: { frame: number }) => cut.frame),
        [60, 90],
      );
      assert.equal(report.probe.audio.codec, "aac");
      assert.ok(report.audio.maxDb > -30);
      const sheet = readFileSync(file + ".review.png");
      const image = await decodePng(sheet, {
        maxSide: 8192,
        maxPixels: 1 << 24,
      });
      assert.equal(image.width, report.contactSheet.width);
      const allowed = await main(
        [
          file,
          "--allow",
          "dark:2-3",
          "--allow",
          "frozen:3-",
          "--no-sheet",
          // The first run's report is there, and is not written over.
          "--report",
          join(dir, "allowed.json"),
        ],
        process.env,
        () => {},
      );
      assert.equal(allowed, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
