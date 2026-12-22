// What scripts/review-movie.ts decides about a movie, with no ffmpeg in it:
// the numbers of a frame, which frames are dark, white, still or badly
// exposed, the spans those make in time, the ranges somebody said are meant,
// where the shots change, which frames go on the contact sheet, and the sheet
// itself as a PNG. Everything here takes pixels and times and gives values, so
// the tests run it without a movie or a tool (test/test_review_movie.ts).
import { deflateSync } from "node:zlib";
import { crc32 } from "../src/png";

/** What is looked for along the movie, each a span of time. */
export const SPAN_KINDS = [
  "dark",
  "white",
  "frozen",
  "underexposed",
  "overexposed",
] as const;
export type SpanKind = (typeof SPAN_KINDS)[number];

export type FindingKind =
  | SpanKind
  | "missing-video"
  | "missing-audio"
  | "unexpected-audio"
  | "silent-audio"
  | "no-frames"
  | "incomplete";

/** Where a frame counts as what. Levels and differences are luma from 0
 *  (black) to 1 (white), coverages and fractions are of the frame's pixels,
 *  and the `min…` are seconds. */
export interface Thresholds {
  /** A pixel this dark or darker is dark. */
  darkLevel: number;
  /** A frame with this much of it dark is a dark frame. */
  darkCoverage: number;
  /** Dark for less than this is not reported (0: one frame is enough). */
  minDark: number;
  whiteLevel: number;
  whiteCoverage: number;
  minWhite: number;
  /** The mean difference from the frame a still run began with that is
   *  still the same picture (the encoder's noise). */
  freezeNoise: number;
  /** The most any one pixel may differ in a still run: something small
   *  that moves is movement, however little it changes the mean. */
  freezeDelta: number;
  minFreeze: number;
  /** A frame whose brightest hundredth is this dark or darker has nothing
   *  bright in it: underexposed. (A small lit thing on a dark background,
   *  how a model is usually shown, is not.) */
  underLevel: number;
  /** A frame with this much of it clipped at white is overexposed. */
  overFraction: number;
  minExposure: number;
  /** The mean difference from the frame before that is a change of shot… */
  cutScore: number;
  /** …when it is also this many times what the frames around it differ by. */
  cutRatio: number;
  /** Sound that never gets above this (dB) is silence. */
  silenceDb: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  darkLevel: 0.1,
  darkCoverage: 0.98,
  minDark: 0,
  whiteLevel: 0.9,
  whiteCoverage: 0.98,
  minWhite: 0,
  freezeNoise: 0.002,
  freezeDelta: 0.04,
  minFreeze: 1,
  underLevel: 0.25,
  overFraction: 0.5,
  minExposure: 0.5,
  cutScore: 0.08,
  cutRatio: 2.5,
  silenceDb: -60,
};

/** Luma at or past which a pixel is clipped, at white and at black. */
const CLIP_HIGH = 250;
const CLIP_LOW = 5;
/** Frames each side of one whose differences say what is usual there. */
const CUT_WINDOW = 5;
const EPSILON = 1e-6;

/** One frame's numbers. */
export interface FrameRecord {
  /** Mean luma. */
  mean: number;
  /** The luma 99% of the pixels are at or under. */
  p99: number;
  clipLow: number;
  clipHigh: number;
  dark: boolean;
  white: boolean;
  under: boolean;
  over: boolean;
  /** Mean difference from the frame before (0 for the first). */
  diff: number;
  /** The same picture as the frame its still run began with. */
  still: boolean;
}

/** Frames in, their numbers out: it keeps three frames of luma and nothing
 *  else, however long the movie is. */
export class FrameAnalyzer {
  readonly records: FrameRecord[] = [];
  private current: Uint8Array;
  private previous: Uint8Array;
  private readonly anchor: Uint8Array;
  private readonly histogram = new Uint32Array(256);

  constructor(
    readonly width: number,
    readonly height: number,
    private readonly thresholds: Thresholds,
  ) {
    const pixels = width * height;
    if (!Number.isInteger(pixels) || pixels < 1)
      throw new Error("a frame needs a width and a height");
    this.current = new Uint8Array(pixels);
    this.previous = new Uint8Array(pixels);
    this.anchor = new Uint8Array(pixels);
  }

  /** The next frame, as RGB bytes from the top row. */
  push(rgb: Uint8Array): FrameRecord {
    const pixels = this.width * this.height;
    if (rgb.length !== pixels * 3)
      throw new Error(
        `a frame of ${rgb.length} bytes is not ${this.width}×${this.height} RGB`,
      );
    const { current, previous, anchor, histogram, thresholds: t } = this;
    const first = this.records.length === 0;
    histogram.fill(0);
    let sum = 0;
    let fromPrevious = 0;
    let fromAnchor = 0;
    let mostFromAnchor = 0;
    for (let i = 0, at = 0; i < pixels; i++, at += 3) {
      // Rec. 709 luma in eighths of a bit: the weights add up to 256.
      const y =
        (54 * (rgb[at] as number) +
          183 * (rgb[at + 1] as number) +
          19 * (rgb[at + 2] as number)) >>
        8;
      current[i] = y;
      histogram[y] = (histogram[y] as number) + 1;
      sum += y;
      if (first) continue;
      fromPrevious += Math.abs(y - (previous[i] as number));
      const delta = Math.abs(y - (anchor[i] as number));
      fromAnchor += delta;
      if (delta > mostFromAnchor) mostFromAnchor = delta;
    }
    const count = (from: number, to: number) => {
      let total = 0;
      for (let y = from; y <= to; y++) total += histogram[y] as number;
      return total / pixels;
    };
    let p99 = 0;
    for (let seen = 0; p99 < 255; p99++) {
      seen += histogram[p99] as number;
      if (seen >= 0.99 * pixels) break;
    }
    const dark =
      count(0, Math.floor(t.darkLevel * 255 + EPSILON)) >= t.darkCoverage;
    const white =
      count(Math.ceil(t.whiteLevel * 255 - EPSILON), 255) >= t.whiteCoverage;
    const clipHigh = count(CLIP_HIGH, 255);
    const still =
      !first &&
      fromAnchor / pixels / 255 <= t.freezeNoise &&
      mostFromAnchor / 255 <= t.freezeDelta;
    const record: FrameRecord = {
      mean: sum / pixels / 255,
      p99: p99 / 255,
      clipLow: count(0, CLIP_LOW),
      clipHigh,
      dark,
      white,
      under: !dark && p99 / 255 <= t.underLevel,
      over: !white && clipHigh >= t.overFraction,
      diff: first ? 0 : fromPrevious / pixels / 255,
      still,
    };
    if (!still) anchor.set(current);
    this.current = previous;
    this.previous = current;
    this.records.push(record);
    return record;
  }
}

/** A span of time: from `start` up to, not including, `end`. */
export interface Span {
  start: number;
  end: number;
}

/** A range somebody said is meant: `kind` there is not reported. */
export interface AllowRange {
  kind: SpanKind | "any";
  /** Seconds, or frame numbers (both ends included) when `unit` is "frame".
   *  `end` may be Infinity: to the end of the movie. */
  start: number;
  end: number;
  unit: "time" | "frame";
  /** As it was written, for the report. */
  spec: string;
}

const ALLOW =
  /^([a-z-]+):(?:(all)|(f?)(\d+(?:\.\d+)?)-(?:(f?)(\d+(?:\.\d+)?))?)$/;

/** `dark:1.5-2.25` (seconds), `frozen:f0-f29` (frames, both included),
 *  `white:12-` (to the end), `overexposed:all`, `any:3-4`. */
export function parseAllow(spec: string): AllowRange {
  const match = ALLOW.exec(spec.trim());
  const kind = match?.[1] as AllowRange["kind"] | undefined;
  if (!match || !kind || !(kind === "any" || SPAN_KINDS.includes(kind)))
    throw new Error(
      `--allow ${spec}: write it as kind:start-end in seconds (dark:1.5-2.25), ` +
        `kind:fSTART-fEND in frames, kind:start- or kind:all, where kind is one of ` +
        `${SPAN_KINDS.join(", ")} or any`,
    );
  if (match[2]) return { kind, start: 0, end: Infinity, unit: "time", spec };
  const frames = match[3] === "f";
  const start = Number(match[4]);
  const end = match[6] === undefined ? Infinity : Number(match[6]);
  if (match[6] !== undefined && (match[5] === "f") !== frames)
    throw new Error(
      `--allow ${spec}: both ends are frames (f12-f40) or both are seconds`,
    );
  if (
    frames &&
    !(Number.isInteger(start) && (end === Infinity || end % 1 === 0))
  )
    throw new Error(`--allow ${spec}: a frame is a whole number`);
  if (end < start || (!frames && end === start))
    throw new Error(`--allow ${spec}: it ends before it starts`);
  return { kind, start, end, unit: frames ? "frame" : "time", spec };
}

/** When each frame is shown: frame `i` from `times[i]` until the next
 *  frame's time, and the last one until `end`. */
export interface Timeline {
  times: number[];
  end: number;
}

/** What a frame's time is taken to be when the movie did not say. */
export function medianInterval(times: number[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++)
    gaps.push((times[i] as number) - (times[i - 1] as number));
  return median(gaps.filter((gap) => gap > 0));
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

function frameEnd({ times, end }: Timeline, frame: number): number {
  return times[frame + 1] ?? end;
}

/** The frame on screen at `time`. */
export function frameAt({ times }: Timeline, time: number): number {
  let low = 0;
  let high = times.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((times[middle] as number) <= time + EPSILON) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The spans of time in which `flagged` frames follow one another. */
export function flaggedSpans(
  flagged: (frame: number) => boolean,
  timeline: Timeline,
): Span[] {
  const spans: Span[] = [];
  let start: number | undefined;
  for (let frame = 0; frame <= timeline.times.length; frame++) {
    const on = frame < timeline.times.length && flagged(frame);
    if (on && start === undefined) start = timeline.times[frame] as number;
    if (!on && start !== undefined) {
      spans.push({ start, end: frameEnd(timeline, frame - 1) });
      start = undefined;
    }
  }
  return spans;
}

/** The spans in which the picture does not change: a run of frames that
 *  are the same, or one frame left on screen (a recorder that gives a frame
 *  only when the picture changes). */
export function stillSpans(records: FrameRecord[], timeline: Timeline): Span[] {
  const spans: Span[] = [];
  for (let frame = 0; frame < records.length;) {
    let last = frame;
    while (records[last + 1]?.still) last++;
    spans.push({
      start: timeline.times[frame] as number,
      end: frameEnd(timeline, last),
    });
    frame = last + 1;
  }
  return spans;
}

/** `span` without `holes`: what is left of it, and what the holes took. */
export function subtractSpans(
  span: Span,
  holes: Span[],
): { kept: Span[]; removed: Span[] } {
  const kept: Span[] = [];
  const removed: Span[] = [];
  let at = span.start;
  for (const hole of [...holes].sort((a, b) => a.start - b.start)) {
    const start = Math.max(hole.start, at);
    const end = Math.min(hole.end, span.end);
    if (end - start <= EPSILON) continue;
    if (start - at > EPSILON) kept.push({ start: at, end: start });
    removed.push({ start, end });
    at = end;
  }
  if (span.end - at > EPSILON) kept.push({ start: at, end: span.end });
  return { kept, removed };
}

/** A span as the report gives it: by time and by frame. */
export interface ReportedSpan {
  kind: SpanKind;
  /** Seconds, as the movie's own timestamps count them. */
  start: number;
  end: number;
  duration: number;
  /** The first and the last frame on screen in it, counted from 0. */
  startFrame: number;
  endFrame: number;
  frames: number;
}

export interface Finding {
  kind: FindingKind;
  /** An error fails the review; a warning does only with `--strict`. */
  severity: "error" | "warning";
  message: string;
  start?: number;
  end?: number;
  duration?: number;
  startFrame?: number;
  endFrame?: number;
  frames?: number;
}

export interface Cut {
  /** Counted from 1, as the contact sheet names it. */
  index: number;
  /** The first frame of the new shot, and the last of the one before. */
  frame: number;
  time: number;
  beforeFrame: number;
  beforeTime: number;
  /** How much the two differ (mean luma difference, 0 to 1). */
  score: number;
}

export interface Shot {
  index: number;
  startFrame: number;
  endFrame: number;
  start: number;
  end: number;
}

const round = (value: number, places = 6) => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};

function reported(kind: SpanKind, span: Span, timeline: Timeline) {
  const startFrame = frameAt(timeline, span.start);
  const endFrame = Math.max(
    startFrame,
    frameAt(timeline, span.end - 2 * EPSILON),
  );
  return {
    kind,
    start: round(span.start),
    end: round(span.end),
    duration: round(span.end - span.start),
    startFrame,
    endFrame,
    frames: endFrame - startFrame + 1,
  } satisfies ReportedSpan;
}

/** Where the shots change: a frame that differs from the one before by a
 *  lot, and by much more than the frames around it differ (so movement, a
 *  fade and a shaking camera are not cuts). */
export function findCuts(
  records: FrameRecord[],
  timeline: Timeline,
  thresholds: Thresholds,
): Cut[] {
  const cuts: Cut[] = [];
  for (let frame = 1; frame < records.length; frame++) {
    const score = (records[frame] as FrameRecord).diff;
    if (score < thresholds.cutScore) continue;
    const around: number[] = [];
    for (let near = frame - CUT_WINDOW; near <= frame + CUT_WINDOW; near++)
      if (near >= 1 && near !== frame && records[near])
        around.push((records[near] as FrameRecord).diff);
    if (score < thresholds.cutRatio * median(around)) continue;
    cuts.push({
      index: cuts.length + 1,
      frame,
      time: round(timeline.times[frame] as number),
      beforeFrame: frame - 1,
      beforeTime: round(timeline.times[frame - 1] as number),
      score: round(score, 4),
    });
  }
  return cuts;
}

export function shotsOf(cuts: Cut[], timeline: Timeline): Shot[] {
  if (!timeline.times.length) return [];
  const starts = [0, ...cuts.map((cut) => cut.frame)];
  return starts.map((startFrame, at) => {
    const endFrame = (starts[at + 1] ?? timeline.times.length) - 1;
    return {
      index: at + 1,
      startFrame,
      endFrame,
      start: round(timeline.times[startFrame] as number),
      end: round(frameEnd(timeline, endFrame)),
    };
  });
}

export interface Exposure {
  /** Mean luma over the frames, 0 to 1. */
  meanLuma: number;
  darkest: { frame: number; time: number; mean: number };
  brightest: { frame: number; time: number; mean: number };
  /** The mean share of a frame clipped at black, and at white. */
  clippedLow: number;
  clippedHigh: number;
}

export function exposureOf(
  records: FrameRecord[],
  timeline: Timeline,
): Exposure | undefined {
  if (!records.length) return undefined;
  let darkest = 0;
  let brightest = 0;
  let mean = 0;
  let low = 0;
  let high = 0;
  records.forEach((record, frame) => {
    mean += record.mean;
    low += record.clipLow;
    high += record.clipHigh;
    if (record.mean < (records[darkest] as FrameRecord).mean) darkest = frame;
    if (record.mean > (records[brightest] as FrameRecord).mean)
      brightest = frame;
  });
  const of = (frame: number) => ({
    frame,
    time: round(timeline.times[frame] as number),
    mean: round((records[frame] as FrameRecord).mean, 4),
  });
  return {
    meanLuma: round(mean / records.length, 4),
    darkest: of(darkest),
    brightest: of(brightest),
    clippedLow: round(low / records.length, 4),
    clippedHigh: round(high / records.length, 4),
  };
}

export interface FrameAnalysis {
  findings: Finding[];
  /** What was found and is meant: the parts an `--allow` range covers. */
  allowed: ReportedSpan[];
  /** Each range, and whether it covered anything (one that did not is
   *  stale, or is in the wrong place). */
  allow: { spec: string; used: boolean }[];
  cuts: Cut[];
  shots: Shot[];
  exposure?: Exposure;
}

const SPAN_SEVERITY: Record<SpanKind, Finding["severity"]> = {
  dark: "error",
  white: "error",
  frozen: "error",
  underexposed: "warning",
  overexposed: "warning",
};

const seconds = (value: number) => value.toFixed(3) + "s";

function sentence(span: ReportedSpan): string {
  const what: Record<SpanKind, string> = {
    dark: "dark",
    white: "white",
    frozen: "the picture does not change",
    underexposed: "underexposed (nothing bright in the frame)",
    overexposed: "overexposed (much of the frame is clipped at white)",
  };
  const frames =
    span.frames === 1
      ? `frame ${span.startFrame}`
      : `frames ${span.startFrame}–${span.endFrame}`;
  return `${what[span.kind]} for ${seconds(span.duration)}: ${seconds(span.start)}–${seconds(span.end)}, ${frames}`;
}

/** Everything the frames say: findings by time and frame, less what is
 *  allowed, and the shots. */
export function analyzeFrames(
  records: FrameRecord[],
  timeline: Timeline,
  thresholds: Thresholds,
  allow: AllowRange[] = [],
): FrameAnalysis {
  if (records.length !== timeline.times.length)
    throw new Error("every frame needs its time");
  const flag = (key: "dark" | "white" | "under" | "over") =>
    flaggedSpans((frame) => (records[frame] as FrameRecord)[key], timeline);
  const dark = flag("dark");
  const white = flag("white");
  // Black for two seconds is dark, and is said once: not frozen as well.
  const frozen = stillSpans(records, timeline)
    .filter((span) => span.end - span.start >= thresholds.minFreeze - EPSILON)
    .flatMap((span) => subtractSpans(span, [...dark, ...white]).kept);
  const raw: [SpanKind, Span[], number][] = [
    ["dark", dark, thresholds.minDark],
    ["white", white, thresholds.minWhite],
    ["frozen", frozen, thresholds.minFreeze],
    ["underexposed", flag("under"), thresholds.minExposure],
    ["overexposed", flag("over"), thresholds.minExposure],
  ];
  const last = Math.max(0, records.length - 1);
  const ranges = allow.map((range) => ({
    range,
    used: false,
    span:
      range.unit === "time"
        ? { start: range.start, end: range.end }
        : {
            start: timeline.times[range.start] ?? timeline.end,
            end:
              range.start > last
                ? timeline.end
                : frameEnd(timeline, Math.min(range.end, last)),
          },
  }));
  const findings: Finding[] = [];
  const allowed: ReportedSpan[] = [];
  for (const [kind, spans, least] of raw) {
    const mine = ranges.filter(
      ({ range }) => range.kind === kind || range.kind === "any",
    );
    for (const span of spans) {
      if (span.end - span.start < least - EPSILON) continue;
      for (const range of mine)
        if (subtractSpans(span, [range.span]).removed.length) range.used = true;
      const { kept, removed } = subtractSpans(
        span,
        mine.map(({ span }) => span),
      );
      for (const part of removed) allowed.push(reported(kind, part, timeline));
      for (const part of kept) {
        if (part.end - part.start < least - EPSILON) continue;
        const where = reported(kind, part, timeline);
        findings.push({
          ...where,
          severity: SPAN_SEVERITY[kind],
          message: sentence(where),
        });
      }
    }
  }
  findings.sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  allowed.sort((a, b) => a.start - b.start);
  const cuts = findCuts(records, timeline, thresholds);
  const exposure = exposureOf(records, timeline);
  return {
    findings,
    allowed,
    allow: ranges.map(({ range, used }) => ({ spec: range.spec, used })),
    cuts,
    shots: shotsOf(cuts, timeline),
    ...(exposure ? { exposure } : {}),
  };
}

// ---------------------------------------------------------------------------
// The contact sheet

export type Tone = "error" | "warning" | "cut" | "sample";

export interface Tile {
  frame: number;
  time: number;
  /** Why it is on the sheet: "CUT 2 BEFORE", "#1 DARK START", "SAMPLE". */
  labels: string[];
  tone: Tone;
}

export interface TilePlan {
  /** In frame order, which is the order they are read from the movie. */
  tiles: Tile[];
  /** Cuts and findings with no tile, the sheet being full. */
  omitted: number;
}

const TONE_RANK: Record<Tone, number> = {
  error: 0,
  warning: 1,
  cut: 2,
  sample: 3,
};

/** The frames worth seeing, at most `most` of them: each change of shot's
 *  last frame before and first after, each finding's first and last frame
 *  with the frames either side, and `samples` spread over the movie. */
export function planTiles(input: {
  timeline: Timeline;
  findings: Finding[];
  cuts: Cut[];
  most: number;
  samples: number;
}): TilePlan {
  const { timeline, findings, cuts, most } = input;
  const frames = timeline.times.length;
  const chosen = new Map<number, Tile>();
  const add = (frame: number, label: string, tone: Tone) => {
    const tile = chosen.get(frame);
    if (!tile) {
      chosen.set(frame, {
        frame,
        time: round(timeline.times[frame] as number),
        labels: [label],
        tone,
      });
    } else {
      if (!tile.labels.includes(label)) tile.labels.push(label);
      if (TONE_RANK[tone] < TONE_RANK[tile.tone]) tile.tone = tone;
    }
  };
  type Group = [frame: number, label: string, tone: Tone][];
  const ofFindings: Group[] = [];
  findings.forEach((finding, at) => {
    const { startFrame, endFrame } = finding;
    if (startFrame === undefined || endFrame === undefined) return;
    const name = `#${at + 1} ${finding.kind.toUpperCase()}`;
    const group: Group = [];
    if (startFrame > 0)
      group.push([startFrame - 1, name + " BEFORE", finding.severity]);
    group.push([startFrame, name + " START", finding.severity]);
    if (endFrame > startFrame)
      group.push([endFrame, name + " END", finding.severity]);
    if (endFrame + 1 < frames)
      group.push([endFrame + 1, name + " AFTER", finding.severity]);
    ofFindings.push(group);
  });
  const ofCuts: Group[] = cuts.map((cut) => [
    [cut.beforeFrame, `CUT ${cut.index} BEFORE`, "cut"],
    [cut.frame, `CUT ${cut.index} AFTER`, "cut"],
  ]);
  const wanted = Math.min(Math.max(0, input.samples), frames);
  // The samples keep a share of a full sheet: a movie of a hundred cuts is
  // still seen from end to end.
  const kept = Math.min(wanted, Math.floor(most / 4));
  let omitted = 0;
  // A cut, then a finding, and so on: neither crowds the other out.
  for (let at = 0; at < Math.max(ofCuts.length, ofFindings.length); at++)
    for (const group of [ofCuts[at], ofFindings[at]]) {
      if (!group) continue;
      const fresh = new Set(
        group.map(([frame]) => frame).filter((frame) => !chosen.has(frame)),
      ).size;
      if (chosen.size + fresh > most - kept) omitted++;
      else for (const [frame, label, tone] of group) add(frame, label, tone);
    }
  for (let at = 0; at < wanted && chosen.size < most; at++) {
    const frame = Math.min(
      frames - 1,
      Math.floor(((at + 0.5) * frames) / wanted),
    );
    add(frame, "SAMPLE", "sample");
  }
  return {
    tiles: [...chosen.values()].sort((a, b) => a.frame - b.frame),
    omitted,
  };
}

/** Letters three pixels wide and five high, a row a digit (4 is the left
 *  pixel, 1 the right): enough to say which frame a tile is without a font
 *  ffmpeg may not have been built with. */
const GLYPHS: Record<string, string> = {
  "0": "75557",
  "1": "26227",
  "2": "71747",
  "3": "71717",
  "4": "55711",
  "5": "74717",
  "6": "74757",
  "7": "71111",
  "8": "75757",
  "9": "75717",
  A: "25755",
  B: "65656",
  C: "34443",
  D: "65556",
  E: "74647",
  F: "74644",
  G: "34553",
  H: "55755",
  I: "72227",
  J: "11152",
  K: "55655",
  L: "44447",
  M: "57755",
  N: "65555",
  O: "25552",
  P: "65644",
  Q: "25563",
  R: "65655",
  S: "34216",
  T: "72222",
  U: "55557",
  V: "55552",
  W: "55775",
  X: "55255",
  Y: "55222",
  Z: "71247",
  ".": "00002",
  ",": "00024",
  ":": "02020",
  "-": "00700",
  "+": "02720",
  "#": "57575",
  "/": "11244",
};

type Colour = readonly [number, number, number];
const TONES: Record<Tone, Colour> = {
  error: [226, 64, 64],
  warning: [240, 150, 40],
  cut: [232, 200, 48],
  sample: [96, 96, 96],
};
const PAPER: Colour = [22, 22, 24];
const INK: Colour = [232, 232, 232];
const FAINT: Colour = [160, 160, 164];

const TEXT_SCALE = 2;
const ADVANCE = 4 * TEXT_SCALE;
const LINE = 7 * TEXT_SCALE;
const BORDER = 3;
const GAP = 6;
/** Lines of reasons under a tile's frame and time; the report has them all. */
const REASON_LINES = 3;
const BAND = (1 + REASON_LINES) * LINE + 6;

export interface SheetLayout {
  columns: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  width: number;
  height: number;
}

export function sheetLayout(
  tiles: number,
  columns: number,
  tileWidth: number,
  tileHeight: number,
): SheetLayout {
  const across = Math.max(1, Math.min(columns, tiles));
  const rows = Math.max(1, Math.ceil(tiles / across));
  return {
    columns: across,
    rows,
    tileWidth,
    tileHeight,
    width: GAP + across * (tileWidth + 2 * BORDER + GAP),
    height: GAP + rows * (tileHeight + 2 * BORDER + BAND + GAP),
  };
}

/** The sheet, filled a tile at a time as the frames are read: it holds the
 *  sheet's own pixels and no frame. */
export class ContactSheet {
  readonly rgb: Uint8Array;

  constructor(readonly layout: SheetLayout) {
    this.rgb = new Uint8Array(layout.width * layout.height * 3);
    this.fill(0, 0, layout.width, layout.height, PAPER);
  }

  private fill(x: number, y: number, w: number, h: number, colour: Colour) {
    const { width, height } = this.layout;
    for (let row = Math.max(0, y); row < Math.min(height, y + h); row++)
      for (
        let column = Math.max(0, x);
        column < Math.min(width, x + w);
        column++
      )
        this.rgb.set(colour, 3 * (row * width + column));
  }

  private text(
    x: number,
    y: number,
    text: string,
    room: number,
    colour: Colour,
  ) {
    const fits = Math.max(0, Math.floor(room / ADVANCE));
    [...text.toUpperCase()].slice(0, fits).forEach((letter, at) => {
      const glyph = GLYPHS[letter];
      if (!glyph) return;
      for (let row = 0; row < 5; row++)
        for (let bit = 0; bit < 3; bit++)
          if (Number(glyph[row]) & (4 >> bit))
            this.fill(
              x + at * ADVANCE + bit * TEXT_SCALE,
              y + row * TEXT_SCALE,
              TEXT_SCALE,
              TEXT_SCALE,
              colour,
            );
    });
  }

  /** Where tile `index` is on the sheet. */
  cell(index: number): { row: number; column: number; x: number; y: number } {
    const { columns, tileWidth, tileHeight } = this.layout;
    const row = Math.floor(index / columns);
    const column = index % columns;
    return {
      row,
      column,
      x: GAP + column * (tileWidth + 2 * BORDER + GAP),
      y: GAP + row * (tileHeight + 2 * BORDER + BAND + GAP),
    };
  }

  /** Tile `index`: its picture (`rgb`, the tile's size) in a border of its
   *  tone, over its frame, its time and why it is here. */
  place(index: number, tile: Tile, rgb: Uint8Array): void {
    const { tileWidth, tileHeight, width } = this.layout;
    if (rgb.length !== tileWidth * tileHeight * 3)
      throw new Error("a tile's picture is not the tile's size");
    const { x, y } = this.cell(index);
    this.fill(
      x,
      y,
      tileWidth + 2 * BORDER,
      tileHeight + 2 * BORDER,
      TONES[tile.tone],
    );
    for (let row = 0; row < tileHeight; row++)
      this.rgb.set(
        rgb.subarray(row * tileWidth * 3, (row + 1) * tileWidth * 3),
        3 * ((y + BORDER + row) * width + x + BORDER),
      );
    const below = y + tileHeight + 2 * BORDER + 4;
    const room = tileWidth + 2 * BORDER;
    this.text(x, below, `F${tile.frame} ${tile.time.toFixed(3)}S`, room, INK);
    // As many reasons to a line as fit, a reason never split over two.
    const lines: string[] = [];
    for (const label of tile.labels) {
      const joined = lines.length ? `${lines[lines.length - 1]}, ${label}` : "";
      if (joined && joined.length * ADVANCE <= room)
        lines[lines.length - 1] = joined;
      else lines.push(label);
    }
    lines
      .slice(0, REASON_LINES)
      .forEach((line, at) =>
        this.text(
          x,
          below + (1 + at) * LINE,
          line,
          room,
          tile.tone === "sample" ? FAINT : TONES[tile.tone],
        ),
      );
  }

  png(): Uint8Array {
    return encodePng(this.rgb, this.layout.width, this.layout.height);
  }
}

/** RGB bytes from the top row, as a PNG. */
export function encodePng(
  rgb: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  if (rgb.length !== width * height * 3)
    throw new Error("the pixels are not the picture's size");
  const rows = new Uint8Array(height * (1 + width * 3));
  for (let row = 0; row < height; row++)
    rows.set(
      rgb.subarray(row * width * 3, (row + 1) * width * 3),
      row * (1 + width * 3) + 1,
    );
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    out.set(
      [...type].map((letter) => letter.charCodeAt(0)),
      4,
    );
    out.set(body, 8);
    view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
    return out;
  };
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);
  const parts = [
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}
