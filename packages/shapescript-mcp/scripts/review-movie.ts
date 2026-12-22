// Review a movie that was saved (Save Movie's MP4 or WebM, or any file ffmpeg
// reads) without watching it: is the picture there, is it dark, white or
// stuck where nobody meant it to be, is it badly exposed, is the sound there.
// It writes a report by frame and by time (JSON) and a contact sheet (PNG)
// with the frames either side of every change of shot and every finding.
//
//   yarn workspace @gui-chat-plugin/shapescript-mcp review-movie movie.mp4
//
// ffmpeg and ffprobe do the reading; what is decided from the frames is in
// movieReview.ts. MOVIE-REVIEW.md says what each option is for.
import { execFile, spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import {
  lstat,
  open,
  realpath,
  stat,
  unlink,
  type FileHandle,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  analyzeFrames,
  ContactSheet,
  DEFAULT_THRESHOLDS,
  FrameAnalyzer,
  medianInterval,
  parseAllow,
  planTiles,
  sheetLayout,
  type AllowRange,
  type Cut,
  type Exposure,
  type Finding,
  type ReportedSpan,
  type Shot,
  type Thresholds,
  type Tile,
} from "./movieReview";

// ---------------------------------------------------------------------------
// What ffprobe says

export interface VideoStream {
  codec: string;
  /** As shown: a movie turned on its side has these the other way round. */
  width: number;
  height: number;
  pixelFormat?: string;
  frameRate?: number;
  startTime?: number;
  duration?: number;
}

export interface AudioStream {
  codec: string;
  sampleRate?: number;
  channels?: number;
  duration?: number;
}

export interface MovieProbe {
  container?: string;
  duration?: number;
  video?: VideoStream;
  audio?: AudioStream;
}

const number = (value: unknown): number | undefined => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};

const rate = (value: unknown): number | undefined => {
  const [above, below] = String(value ?? "").split("/");
  const n = Number(above) / (below === undefined ? 1 : Number(below));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

const defined = <T extends object>(value: {
  [K in keyof T]: T[K] | undefined;
}) =>
  Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T;

/** ffprobe's `-show_format -show_streams -of json`, as what the review
 *  needs. A cover picture is not the movie's video. */
export function parseProbe(json: unknown): MovieProbe {
  const root = (json ?? {}) as {
    format?: Record<string, unknown>;
    streams?: Record<string, unknown>[];
  };
  const streams = Array.isArray(root.streams) ? root.streams : [];
  const picture = (s: Record<string, unknown>) =>
    (s.disposition as { attached_pic?: number } | undefined)?.attached_pic ===
    1;
  const video = streams.find((s) => s.codec_type === "video" && !picture(s));
  const audio = streams.find((s) => s.codec_type === "audio");
  const probe = defined<MovieProbe>({
    container: root.format?.format_name as string | undefined,
    duration: number(root.format?.duration),
  });
  const width = number(video?.width);
  const height = number(video?.height);
  if (video && width && height) {
    const sides = (video.side_data_list ?? []) as { rotation?: unknown }[];
    const turn =
      number(sides.find((side) => side.rotation !== undefined)?.rotation) ??
      number((video.tags as { rotate?: unknown } | undefined)?.rotate) ??
      0;
    const sideways = Math.abs(turn) % 180 === 90;
    probe.video = defined<VideoStream>({
      codec: String(video.codec_name ?? "unknown"),
      width: sideways ? height : width,
      height: sideways ? width : height,
      pixelFormat: video.pix_fmt as string | undefined,
      frameRate: rate(video.avg_frame_rate) ?? rate(video.r_frame_rate),
      startTime: number(video.start_time),
      duration: number(video.duration),
    });
  }
  if (audio)
    probe.audio = defined<AudioStream>({
      codec: String(audio.codec_name ?? "unknown"),
      sampleRate: number(audio.sample_rate),
      channels: number(audio.channels),
      duration: number(audio.duration),
    });
  return probe;
}

// ---------------------------------------------------------------------------
// ffmpeg, behind three functions a test can stand in for

export interface DecodeRequest {
  /** The size every frame is given at. */
  width: number;
  height: number;
  /** Only these frames (counted from 0, ascending); all of them without. */
  frames?: number[];
  /** Read no more of the movie than this, and give no more frames. */
  maxSeconds: number;
  maxFrames: number;
}

export interface DecodeResult {
  /** The time of each frame given, in the movie's own seconds. */
  times: number[];
  /** `maxFrames` came before the end. */
  stopped: boolean;
}

export interface Volume {
  /** dB; -Infinity for digital silence. */
  mean: number;
  max: number;
}

export interface MovieTools {
  probe(file: string): Promise<unknown>;
  /** The frames, one at a time as RGB bytes: `rgb` is only good until
   *  `onFrame` returns. */
  decode(
    file: string,
    request: DecodeRequest,
    onFrame: (rgb: Uint8Array, index: number) => void,
  ): Promise<DecodeResult>;
  volume(file: string, maxSeconds: number): Promise<Volume | undefined>;
}

/** The arguments that make ffmpeg write `request`'s frames to its standard
 *  output as raw RGB, and each one's time to its log. Only the local file is
 *  opened, whatever the file says it refers to. */
export function decodeArguments(
  file: string,
  request: DecodeRequest,
  threads: number,
): string[] {
  const filters = [
    ...(request.frames
      ? [`select=${request.frames.map((n) => `eq(n\\,${n})`).join("+")}`]
      : []),
    "showinfo=checksum=0",
    `scale=${request.width}:${request.height}:flags=area`,
    "format=rgb24",
  ];
  return [
    "-hide_banner",
    "-nostdin",
    "-nostats",
    "-loglevel",
    "info",
    "-threads",
    String(threads),
    "-protocol_whitelist",
    "file",
    "-t",
    String(request.maxSeconds),
    "-i",
    file,
    "-map",
    "0:v:0",
    "-an",
    "-sn",
    "-dn",
    "-vf",
    filters.join(","),
    "-fps_mode",
    "passthrough",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
    "pipe:1",
  ];
}

/** The time on one of showinfo's lines, or undefined for any other line. */
export function showinfoTime(line: string): number | undefined {
  const match = /Parsed_showinfo.*\bpts_time:\s*(-?\d+(?:\.\d+)?)/.exec(line);
  return match ? Number(match[1]) : undefined;
}

/** What volumedetect said in ffmpeg's log. */
export function parseVolume(log: string): Volume | undefined {
  const of = (name: string) => {
    const match = new RegExp(name + ":\\s*(-?inf|-?\\d+(?:\\.\\d+)?) dB").exec(
      log,
    );
    if (!match) return undefined;
    return match[1]?.includes("inf") ? -Infinity : Number(match[1]);
  };
  const mean = of("mean_volume");
  const max = of("max_volume");
  return mean === undefined || max === undefined ? undefined : { mean, max };
}

export interface ToolLimits {
  ffmpeg: string;
  ffprobe: string;
  /** Milliseconds any one run of a tool may take before it is stopped. */
  timeout: number;
  threads: number;
}

const missing = (tool: string, cause: unknown) =>
  (cause as NodeJS.ErrnoException)?.code === "ENOENT"
    ? new Error(
        `${tool} was not found: install ffmpeg, or say where it is (--ffmpeg, --ffprobe)`,
      )
    : (cause as Error);

/** ffmpeg and ffprobe themselves. Each run is stopped at `timeout`, reads
 *  its own log a line at a time, and keeps a few lines of it for the error. */
export function ffmpegTools(limits: ToolLimits): MovieTools {
  return {
    probe: (file) =>
      new Promise((done, fail) => {
        execFile(
          limits.ffprobe,
          [
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-show_format",
            "-show_streams",
            "-of",
            "json",
            file,
          ],
          { timeout: limits.timeout, maxBuffer: 4 * 1024 * 1024 },
          (error, stdout, stderr) => {
            if (!error) {
              try {
                return done(JSON.parse(stdout));
              } catch {
                return fail(new Error("ffprobe did not answer in JSON"));
              }
            }
            if ((error as NodeJS.ErrnoException).code === "ENOENT")
              return fail(missing("ffprobe", error));
            fail(
              new Error(
                `ffprobe could not read it: ${stderr.trim().slice(-400) || error.message}`,
              ),
            );
          },
        );
      }),

    decode: (file, request, onFrame) =>
      new Promise((done, fail) => {
        const size = request.width * request.height * 3;
        const most = request.frames
          ? Math.min(request.frames.length, request.maxFrames)
          : request.maxFrames;
        const child = spawn(
          limits.ffmpeg,
          decodeArguments(file, request, limits.threads),
          { stdio: ["ignore", "pipe", "pipe"] },
        );
        const frame = new Uint8Array(size);
        const times: number[] = [];
        const tail: string[] = [];
        let filled = 0;
        let given = 0;
        let ended: "full" | "late" | undefined;
        let thrown: Error | undefined;
        const stop = (why: "full" | "late") => {
          ended ??= why;
          child.kill("SIGKILL");
        };
        const timer = setTimeout(() => stop("late"), limits.timeout);
        createInterface({ input: child.stderr }).on("line", (line) => {
          const time = showinfoTime(line);
          if (time !== undefined) times.push(time);
          else if (!line.includes("Parsed_showinfo")) {
            tail.push(line);
            if (tail.length > 12) tail.shift();
          }
        });
        child.stdout.on("data", (chunk: Buffer) => {
          for (let at = 0; at < chunk.length && !ended && !thrown;) {
            const take = Math.min(size - filled, chunk.length - at);
            frame.set(chunk.subarray(at, at + take), filled);
            filled += take;
            at += take;
            if (filled < size) break;
            filled = 0;
            try {
              onFrame(frame, given++);
            } catch (cause) {
              thrown = cause as Error;
              child.kill("SIGKILL");
            }
            if (given >= most) stop("full");
          }
        });
        child.on("error", (cause) => {
          clearTimeout(timer);
          fail(missing("ffmpeg", cause));
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          if (thrown) return fail(thrown);
          if (ended === "late")
            return fail(
              new Error(
                `ffmpeg was stopped after ${limits.timeout / 1000}s (--timeout)`,
              ),
            );
          if (code !== 0 && !ended)
            return fail(
              new Error(`ffmpeg could not read it:\n${tail.join("\n")}`),
            );
          if (times.length < given)
            return fail(
              new Error("ffmpeg gave frames without saying when they are"),
            );
          done({
            times: times.slice(0, given),
            // All the frames that were asked for by number is the end.
            stopped: ended === "full" && !request.frames,
          });
        });
      }),

    volume: (file, maxSeconds) =>
      new Promise((done, fail) => {
        execFile(
          limits.ffmpeg,
          [
            "-hide_banner",
            "-nostdin",
            "-nostats",
            "-protocol_whitelist",
            "file",
            "-t",
            String(maxSeconds),
            "-i",
            file,
            "-map",
            "0:a:0",
            "-vn",
            "-af",
            "volumedetect",
            "-f",
            "null",
            "-",
          ],
          { timeout: limits.timeout, maxBuffer: 4 * 1024 * 1024 },
          (error, _stdout, stderr) => {
            if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT")
              return fail(missing("ffmpeg", error));
            // Sound that cannot be read is not a reason to say nothing of
            // the picture: the report says the sound was not measured.
            done(error ? undefined : parseVolume(stderr));
          },
        );
      }),
  };
}

// ---------------------------------------------------------------------------
// The review

export interface ReviewOptions {
  thresholds: Thresholds;
  allow: AllowRange[];
  /** Whether the movie should have sound. */
  audio: "required" | "forbidden" | "any";
  /** No more of the movie than this is read (seconds, and frames). */
  maxSeconds: number;
  maxFrames: number;
  /** The width frames are measured at. */
  analysisWidth: number;
  /** The contact sheet: `tiles` 0 for none. */
  tiles: number;
  samples: number;
  tileWidth: number;
  columns: number;
  /** Every frame's numbers in the report. */
  perFrame: boolean;
}

export const DEFAULT_OPTIONS: ReviewOptions = {
  thresholds: DEFAULT_THRESHOLDS,
  allow: [],
  audio: "any",
  maxSeconds: 600,
  maxFrames: 36_000,
  analysisWidth: 160,
  tiles: 48,
  samples: 12,
  tileWidth: 240,
  columns: 6,
  perFrame: false,
};

export interface FrameRow {
  frame: number;
  time: number;
  mean: number;
  p99: number;
  clippedHigh: number;
  /** Mean difference from the frame before. */
  change: number;
  /** "dark", "white", "still", "underexposed", "overexposed". */
  is: string[];
}

export interface Report {
  tool: "review-movie";
  version: 1;
  file: string;
  /** No error among the findings (and, with `--strict`, no warning). */
  ok: boolean;
  errors: number;
  warnings: number;
  probe: MovieProbe;
  analysis: {
    frames: number;
    /** The first frame's time, and when the last one stops being shown. */
    start: number;
    end: number;
    /** The usual time between frames, and the longest. */
    frameInterval: number;
    longestInterval: number;
    /** The size the frames were measured at. */
    width: number;
    height: number;
    /** The movie is longer than what was read (`--max-seconds`,
     *  `--max-frames`): the rest was not looked at. */
    truncated: boolean;
  };
  thresholds: Thresholds;
  exposure?: Exposure;
  audio?: { meanDb: number | null; maxDb: number | null };
  findings: Finding[];
  allowed: ReportedSpan[];
  allow: { spec: string; used: boolean }[];
  cuts: Cut[];
  shots: Shot[];
  contactSheet?: {
    /** Where it was written; the CLI fills this in. */
    path?: string;
    columns: number;
    rows: number;
    width: number;
    height: number;
    tileWidth: number;
    tileHeight: number;
    /** Cuts and findings with no tile, the sheet being full. */
    omitted: number;
    tiles: (Tile & { index: number; row: number; column: number })[];
  };
  frames?: FrameRow[];
}

const even = (value: number) => Math.max(2, 2 * Math.round(value / 2));
const fixed = (value: number, places: number) => Number(value.toFixed(places));

/** The review of `file`, and its contact sheet as a PNG. Nothing is written:
 *  the caller has both. */
export async function reviewMovie(
  file: string,
  options: ReviewOptions,
  tools: MovieTools,
  strict = false,
): Promise<{ report: Report; sheet?: Uint8Array }> {
  const probe = parseProbe(await tools.probe(file));
  const findings: Finding[] = [];
  const report: Report = {
    tool: "review-movie",
    version: 1,
    file,
    ok: true,
    errors: 0,
    warnings: 0,
    probe,
    analysis: {
      frames: 0,
      start: 0,
      end: 0,
      frameInterval: 0,
      longestInterval: 0,
      width: 0,
      height: 0,
      truncated: false,
    },
    thresholds: options.thresholds,
    findings,
    allowed: [],
    allow: options.allow.map(({ spec }) => ({ spec, used: false })),
    cuts: [],
    shots: [],
  };
  let sheet: Uint8Array | undefined;

  if (probe.audio && options.audio === "forbidden")
    findings.push({
      kind: "unexpected-audio",
      severity: "error",
      message: `there is sound (${probe.audio.codec}) where none was expected`,
    });
  if (!probe.audio && options.audio === "required")
    findings.push({
      kind: "missing-audio",
      severity: "error",
      message: "there is no sound: the file has no audio stream",
    });
  if (probe.audio) {
    const volume = await tools.volume(file, options.maxSeconds);
    if (volume) {
      const db = (value: number) => (Number.isFinite(value) ? value : null);
      report.audio = { meanDb: db(volume.mean), maxDb: db(volume.max) };
      if (volume.max <= options.thresholds.silenceDb)
        findings.push({
          kind: "silent-audio",
          severity: options.audio === "required" ? "error" : "warning",
          message: `the sound is silent: it never gets above ${
            Number.isFinite(volume.max) ? volume.max + " dB" : "digital silence"
          }`,
        });
    }
  }

  const video = probe.video;
  if (!video) {
    findings.push({
      kind: "missing-video",
      severity: "error",
      message: "there is no picture: the file has no video stream",
    });
  } else {
    const width = even(Math.min(options.analysisWidth, video.width));
    const height = even((width * video.height) / video.width);
    const analyzer = new FrameAnalyzer(width, height, options.thresholds);
    const decoded = await tools.decode(
      file,
      {
        width,
        height,
        maxSeconds: options.maxSeconds,
        maxFrames: options.maxFrames,
      },
      (rgb) => void analyzer.push(rgb),
    );
    const records = analyzer.records;
    const times = decoded.times;
    const usual = medianInterval(times) || 1 / (video.frameRate ?? 30);
    const last = times[times.length - 1] ?? 0;
    const whole =
      video.duration === undefined
        ? undefined
        : (video.startTime ?? 0) + video.duration;
    const truncated =
      decoded.stopped ||
      Math.max(whole ?? 0, probe.duration ?? 0) > options.maxSeconds + usual;
    // The last frame stays until the video ends, which a recorder that gives
    // a frame only when the picture changes may make a long time.
    const end = truncated ? last + usual : Math.max(last + usual, whole ?? 0);
    const timeline = { times, end };
    let longest = 0;
    for (let i = 0; i < times.length; i++)
      longest = Math.max(longest, (times[i + 1] ?? end) - (times[i] as number));
    report.analysis = {
      frames: records.length,
      start: fixed(times[0] ?? 0, 6),
      end: fixed(records.length ? end : 0, 6),
      frameInterval: fixed(usual, 6),
      longestInterval: fixed(longest, 6),
      width,
      height,
      truncated,
    };
    if (!records.length) {
      findings.push({
        kind: "no-frames",
        severity: "error",
        message: "the video stream has no frame that can be read",
      });
    } else {
      const analysis = analyzeFrames(
        records,
        timeline,
        options.thresholds,
        options.allow,
      );
      findings.push(...analysis.findings);
      report.allowed = analysis.allowed;
      report.allow = analysis.allow;
      report.cuts = analysis.cuts;
      report.shots = analysis.shots;
      if (analysis.exposure) report.exposure = analysis.exposure;
      if (truncated)
        findings.push({
          kind: "incomplete",
          severity: "warning",
          message: `only the first ${end.toFixed(1)}s (${records.length} frames) were looked at: raise --max-seconds or --max-frames for the rest`,
        });
      if (options.perFrame)
        report.frames = records.map((record, frame) => ({
          frame,
          time: fixed(times[frame] as number, 6),
          mean: fixed(record.mean, 4),
          p99: fixed(record.p99, 4),
          clippedHigh: fixed(record.clipHigh, 4),
          change: fixed(record.diff, 4),
          is: [
            ...(record.dark ? ["dark"] : []),
            ...(record.white ? ["white"] : []),
            ...(record.still ? ["still"] : []),
            ...(record.under ? ["underexposed"] : []),
            ...(record.over ? ["overexposed"] : []),
          ],
        }));
      const plan = planTiles({
        timeline,
        findings,
        cuts: analysis.cuts,
        most: options.tiles,
        samples: options.samples,
      });
      if (plan.tiles.length) {
        const tileWidth = even(Math.min(options.tileWidth, video.width));
        const tileHeight = even((tileWidth * video.height) / video.width);
        const layout = sheetLayout(
          plan.tiles.length,
          options.columns,
          tileWidth,
          tileHeight,
        );
        const page = new ContactSheet(layout);
        const shown = await tools.decode(
          file,
          {
            width: tileWidth,
            height: tileHeight,
            frames: plan.tiles.map((tile) => tile.frame),
            maxSeconds: options.maxSeconds,
            maxFrames: plan.tiles.length,
          },
          (rgb, index) => {
            const tile = plan.tiles[index];
            if (tile) page.place(index, tile, rgb);
          },
        );
        if (shown.times.length !== plan.tiles.length)
          throw new Error(
            `the contact sheet wanted ${plan.tiles.length} frames and ffmpeg gave ${shown.times.length}`,
          );
        sheet = page.png();
        report.contactSheet = {
          columns: layout.columns,
          rows: layout.rows,
          width: layout.width,
          height: layout.height,
          tileWidth,
          tileHeight,
          omitted: plan.omitted,
          tiles: plan.tiles.map((tile, index) => {
            const { row, column } = page.cell(index);
            return { index, row, column, ...tile };
          }),
        };
      }
    }
  }

  report.errors = findings.filter((f) => f.severity === "error").length;
  report.warnings = findings.length - report.errors;
  report.ok = report.errors === 0 && !(strict && report.warnings > 0);
  return sheet ? { report, sheet } : { report };
}

// ---------------------------------------------------------------------------
// The command line

export const USAGE = `Usage: review-movie <movie> [options]

Reviews a saved movie with ffmpeg: dark, white and frozen stretches, missing
or silent streams, exposure, and where the shots change. Writes a report
(JSON, by frame and by time) and a contact sheet (PNG).
Exit status: 0 nothing wrong, 1 findings, 2 it could not be reviewed.

Output
  --report <path>        the report (default: <movie>.review.json)
  --sheet <path>         the contact sheet (default: <movie>.review.png)
                         Neither is written over a file that is there
  --no-sheet             no contact sheet
  --json                 print the report instead of the summary
  --per-frame            every frame's numbers in the report
  --strict               warnings fail the review too

What is meant
  --allow <kind:range>   not a finding there; may be repeated. kind is dark,
                         white, frozen, underexposed, overexposed or any.
                         range is seconds (1.5-2.25), frames (f30-f44, both
                         included), to the end (12-) or all
  --allow-file <path>    a JSON array of such strings, or of
                         {"allow": "dark:0-1", "why": "fade in"}
                         (a file of at most 1 MiB)
  --audio <required|forbidden|any>   whether there should be sound (any)

Thresholds (luma and shares from 0 to 1, times in seconds)
  --dark-level 0.1   --dark-coverage 0.98   --min-dark 0
  --white-level 0.9  --white-coverage 0.98  --min-white 0
  --freeze-noise 0.002  --freeze-delta 0.04  --min-freeze 1
  --under-level 0.25  --over-fraction 0.5  --min-exposure 0.5
  --cut-score 0.08  --cut-ratio 2.5  --silence-db -60

Limits
  --max-seconds 600      read no more of the movie than this
  --max-frames 36000     nor more frames than this
  --timeout 300          seconds one run of ffmpeg may take
  --threads 2            threads ffmpeg decodes with
  --analysis-width 160   the width frames are measured at (16 to 640)
  --tiles 48             the most frames on the sheet (0 to 120)
  --samples 12           of them, frames spread evenly over the movie
  --tile-width 240       (64 to 480)
  --columns 6
  --ffmpeg <path>  --ffprobe <path>   (or FFMPEG_PATH, FFPROBE_PATH)
`;

/** An option that is a number, and what it may be. */
const THRESHOLD_FLAGS: Record<string, [keyof Thresholds, number, number]> = {
  "dark-level": ["darkLevel", 0, 1],
  "dark-coverage": ["darkCoverage", 0, 1],
  "min-dark": ["minDark", 0, 3600],
  "white-level": ["whiteLevel", 0, 1],
  "white-coverage": ["whiteCoverage", 0, 1],
  "min-white": ["minWhite", 0, 3600],
  "freeze-noise": ["freezeNoise", 0, 1],
  "freeze-delta": ["freezeDelta", 0, 1],
  "min-freeze": ["minFreeze", 0, 3600],
  "under-level": ["underLevel", 0, 1],
  "over-fraction": ["overFraction", 0, 1],
  "min-exposure": ["minExposure", 0, 3600],
  "cut-score": ["cutScore", 0, 1],
  "cut-ratio": ["cutRatio", 0, 1000],
  "silence-db": ["silenceDb", -200, 0],
};

type NumberOption =
  | "maxSeconds"
  | "maxFrames"
  | "analysisWidth"
  | "tiles"
  | "samples"
  | "tileWidth"
  | "columns";
const LIMIT_FLAGS: Record<string, [NumberOption, number, number, boolean]> = {
  "max-seconds": ["maxSeconds", 0.1, 86_400, false],
  "max-frames": ["maxFrames", 1, 1_000_000, true],
  "analysis-width": ["analysisWidth", 16, 640, true],
  tiles: ["tiles", 0, 120, true],
  samples: ["samples", 0, 120, true],
  "tile-width": ["tileWidth", 64, 480, true],
  columns: ["columns", 1, 24, true],
};

export interface Command {
  help: boolean;
  file: string;
  options: ReviewOptions;
  limits: ToolLimits;
  report?: string;
  sheet?: string;
  allowFile?: string;
  json: boolean;
  strict: boolean;
}

export class UsageError extends Error {}

export function parseCommand(
  argv: string[],
  env: Record<string, string | undefined> = {},
): Command {
  const text = { type: "string" } as const;
  const flag = { type: "boolean" } as const;
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        help: { type: "boolean", short: "h" },
        report: text,
        sheet: text,
        "no-sheet": flag,
        json: flag,
        "per-frame": flag,
        strict: flag,
        allow: { type: "string", multiple: true },
        "allow-file": text,
        audio: text,
        timeout: text,
        threads: text,
        ffmpeg: text,
        ffprobe: text,
        ...Object.fromEntries(
          [...Object.keys(THRESHOLD_FLAGS), ...Object.keys(LIMIT_FLAGS)].map(
            (name) => [name, text],
          ),
        ),
      },
    });
  } catch (cause) {
    throw new UsageError((cause as Error).message);
  }
  const values = parsed.values as Record<
    string,
    string | boolean | string[] | undefined
  >;
  const amount = (name: string, low: number, high: number, whole = false) => {
    const value = values[name];
    if (value === undefined) return undefined;
    const n = Number(value);
    if (
      value === "" ||
      !Number.isFinite(n) ||
      n < low ||
      n > high ||
      (whole && !Number.isInteger(n))
    )
      throw new UsageError(
        `--${name} ${String(value)}: ${whole ? "a whole number" : "a number"} from ${low} to ${high}`,
      );
    return n;
  };
  const thresholds = { ...DEFAULT_THRESHOLDS };
  for (const [name, [key, low, high]] of Object.entries(THRESHOLD_FLAGS))
    thresholds[key] = amount(name, low, high) ?? thresholds[key];
  const options: ReviewOptions = { ...DEFAULT_OPTIONS, thresholds };
  for (const [name, [key, low, high, whole]] of Object.entries(LIMIT_FLAGS))
    options[key] = amount(name, low, high, whole) ?? options[key];
  if (values["no-sheet"]) options.tiles = 0;
  options.perFrame = values["per-frame"] === true;
  const audio = values.audio ?? "any";
  if (audio !== "required" && audio !== "forbidden" && audio !== "any")
    throw new UsageError(
      `--audio ${String(audio)}: required, forbidden or any`,
    );
  options.audio = audio;
  try {
    options.allow = ((values.allow as string[] | undefined) ?? []).map(
      parseAllow,
    );
  } catch (cause) {
    throw new UsageError((cause as Error).message);
  }
  const help = values.help === true;
  if (!help && parsed.positionals.length !== 1)
    throw new UsageError(
      parsed.positionals.length
        ? "one movie at a time"
        : "which movie? (--help says how)",
    );
  const path = (name: string) => values[name] as string | undefined;
  const command: Command = {
    help,
    file: parsed.positionals[0] ?? "",
    options,
    limits: {
      ffmpeg: path("ffmpeg") ?? env.FFMPEG_PATH ?? "ffmpeg",
      ffprobe: path("ffprobe") ?? env.FFPROBE_PATH ?? "ffprobe",
      timeout: 1000 * (amount("timeout", 1, 86_400) ?? 300),
      threads: amount("threads", 1, 64, true) ?? 2,
    },
    json: values.json === true,
    strict: values.strict === true,
  };
  const report = path("report");
  const sheet = path("sheet");
  const allowFile = path("allow-file");
  if (report) command.report = report;
  if (sheet) command.sheet = sheet;
  if (allowFile) command.allowFile = allowFile;
  return command;
}

/** The ranges in an `--allow-file`: strings, or objects with `allow` (and
 *  anything else, a `why` say, for whoever reads the file). */
export function parseAllowFile(text: string): AllowRange[] {
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    throw new UsageError("--allow-file: it is not JSON");
  }
  if (!Array.isArray(list))
    throw new UsageError("--allow-file: a JSON array of ranges");
  return list.map((entry: unknown) => {
    const spec =
      typeof entry === "string"
        ? entry
        : (entry as { allow?: unknown } | null)?.allow;
    if (typeof spec !== "string")
      throw new UsageError(
        '--allow-file: each range is "dark:0-1" or {"allow": "dark:0-1"}',
      );
    try {
      return parseAllow(spec);
    } catch (cause) {
      throw new UsageError((cause as Error).message);
    }
  });
}

/** The most of an `--allow-file` that is read, in bytes. */
export const MAX_ALLOW_FILE = 1 << 20;

/** What an `--allow-file` says: a file, and no more of it than
 *  `MAX_ALLOW_FILE`, however long it is or grows while it is read. */
async function readAllowFile(path: string): Promise<string> {
  const refused = (why: string) =>
    new UsageError(`--allow-file ${path}: ${why}`);
  const large = () => refused(`more than ${MAX_ALLOW_FILE} bytes`);
  // Asked before it is opened: opening a pipe would wait for its other end.
  const info = await stat(path).catch(() => undefined);
  if (!info?.isFile()) throw refused("cannot read it");
  if (info.size > MAX_ALLOW_FILE) throw large();
  const handle = await open(path, "r").catch(() => {
    throw refused("cannot read it");
  });
  try {
    if (!(await handle.stat()).isFile()) throw refused("cannot read it");
    const bytes = Buffer.alloc(MAX_ALLOW_FILE + 1);
    let filled = 0;
    while (filled < bytes.length) {
      const { bytesRead } = await handle.read(
        bytes,
        filled,
        bytes.length - filled,
        filled,
      );
      if (!bytesRead) break;
      filled += bytesRead;
    }
    if (filled > MAX_ALLOW_FILE) throw large();
    return bytes.toString("utf8", 0, filled);
  } finally {
    await handle.close();
  }
}

const taken = (path: string) =>
  new UsageError(
    `${path} is already there, and nothing is written over a file: move it away, or say where to write (--report, --sheet)`,
  );

/** Where something will be written, by the real name of its folder, so that
 *  two spellings of one place are one path. There must be nothing there yet:
 *  not the movie, not any other file, not a link (to a file or to nothing). */
async function outputPath(path: string): Promise<string> {
  const full = resolve(path);
  const folder = await realpath(dirname(full)).catch(() => {
    throw new UsageError(`${path}: its folder is not there`);
  });
  const real = join(folder, basename(full));
  const there = await lstat(real).then(
    () => true,
    (cause: NodeJS.ErrnoException) => {
      if (cause.code === "ENOENT") return false;
      throw new UsageError(`${path}: ${cause.message}`);
    },
  );
  if (there) throw taken(real);
  return real;
}

/** Each of `outputs` in a file of its own that this makes: all of them are
 *  made before anything is written, and one that turns out to be there (made
 *  since it was looked for, or another spelling of one of the others) is
 *  refused and leaves none of them behind. */
async function writeNew(
  outputs: { path: string; data: string | Uint8Array }[],
): Promise<void> {
  const made: { path: string; handle: FileHandle }[] = [];
  try {
    for (const { path } of outputs)
      made.push({
        path,
        // "wx": only a file that is not there, and never through a link.
        handle: await open(path, "wx").catch((cause: NodeJS.ErrnoException) => {
          throw cause.code === "EEXIST" ? taken(path) : cause;
        }),
      });
    for (const [index, { handle }] of made.entries())
      await handle.writeFile(outputs[index]?.data ?? "");
  } catch (cause) {
    for (const { path, handle } of made) {
      await handle.close().catch(() => undefined);
      await unlink(path).catch(() => undefined);
    }
    throw cause;
  }
  for (const { handle } of made) await handle.close();
}

/** The report in a few lines, for whoever ran it. */
export function summary(report: Report): string {
  const { probe, analysis } = report;
  const lines = [report.file];
  if (probe.video)
    lines.push(
      `  video  ${probe.video.codec} ${probe.video.width}×${probe.video.height}, ` +
        `${analysis.frames} frames, ${analysis.start.toFixed(3)}s–${analysis.end.toFixed(3)}s` +
        (analysis.truncated ? " (not all of it)" : ""),
    );
  lines.push(
    probe.audio
      ? `  audio  ${probe.audio.codec}` +
          (report.audio
            ? `, mean ${report.audio.meanDb ?? "-inf"} dB, peak ${report.audio.maxDb ?? "-inf"} dB`
            : "")
      : "  audio  none",
  );
  if (report.exposure)
    lines.push(
      `  luma   mean ${report.exposure.meanLuma}, darkest ${report.exposure.darkest.mean} ` +
        `(frame ${report.exposure.darkest.frame}), brightest ${report.exposure.brightest.mean} ` +
        `(frame ${report.exposure.brightest.frame}), clipped white ${report.exposure.clippedHigh}`,
    );
  if (probe.video)
    lines.push(
      `  shots  ${report.shots.length}` +
        (report.cuts.length
          ? ` (cuts at ${report.cuts
              .slice(0, 12)
              .map((cut) => `${cut.time.toFixed(3)}s`)
              .join(", ")}${report.cuts.length > 12 ? ", …" : ""})`
          : ""),
    );
  for (const finding of report.findings)
    lines.push(
      `  ${finding.severity.toUpperCase()}  ${finding.kind}: ${finding.message}`,
    );
  for (const span of report.allowed)
    lines.push(
      `  allowed  ${span.kind} ${span.start.toFixed(3)}s–${span.end.toFixed(3)}s, frames ${span.startFrame}–${span.endFrame}`,
    );
  for (const range of report.allow)
    if (!range.used)
      lines.push(`  note   --allow ${range.spec} covered nothing`);
  if (report.contactSheet?.path)
    lines.push(
      `  sheet  ${report.contactSheet.path} (${report.contactSheet.tiles.length} frames` +
        (report.contactSheet.omitted
          ? `, ${report.contactSheet.omitted} cuts or findings left out: raise --tiles`
          : "") +
        ")",
    );
  lines.push(
    report.ok
      ? report.warnings
        ? `  OK, with ${report.warnings} warning(s)`
        : "  OK"
      : `  FAILED: ${report.errors} error(s), ${report.warnings} warning(s)`,
  );
  return lines.join("\n");
}

/** The command, run: the exit status. `tools` is ffmpeg, unless a test
 *  stands in for it. */
export async function main(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
  out: (text: string) => void = console.log,
  tools?: MovieTools,
): Promise<number> {
  const command = parseCommand(argv, env);
  if (command.help) {
    out(USAGE);
    return 0;
  }
  const file = resolve(command.file);
  const info = await stat(file).catch(() => undefined);
  if (!info?.isFile())
    throw new UsageError(`${command.file}: there is no such file`);
  // Where it will write is settled before the movie is read: nothing is
  // reviewed for a report that could not be kept.
  const reportPath = await outputPath(command.report ?? file + ".review.json");
  const sheetPath =
    command.options.tiles > 0
      ? await outputPath(command.sheet ?? file + ".review.png")
      : undefined;
  if (sheetPath === reportPath)
    throw new UsageError(
      `--report and --sheet are the same file: ${reportPath}`,
    );
  if (command.allowFile)
    command.options.allow.push(
      ...parseAllowFile(await readAllowFile(command.allowFile)),
    );
  const { report, sheet } = await reviewMovie(
    file,
    command.options,
    tools ?? ffmpegTools(command.limits),
    command.strict,
  );
  const outputs: { path: string; data: string | Uint8Array }[] = [];
  if (sheet && sheetPath && report.contactSheet) {
    report.contactSheet.path = sheetPath;
    outputs.push({ path: sheetPath, data: sheet });
  }
  outputs.push({
    path: reportPath,
    data: JSON.stringify(report, null, 2) + "\n",
  });
  await writeNew(outputs);
  out(
    command.json
      ? JSON.stringify(report, null, 2)
      : summary(report) + `\n  report ${reportPath}`,
  );
  return report.ok ? 0 : 1;
}

const invoked = () => {
  try {
    return (
      !!process.argv[1] &&
      realpathSync(process.argv[1]) ===
        realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
};

if (invoked())
  main(process.argv.slice(2)).then(
    (status) => {
      process.exitCode = status;
    },
    (cause: unknown) => {
      console.error(
        cause instanceof UsageError
          ? `review-movie: ${cause.message}`
          : `review-movie: ${(cause as Error)?.message ?? String(cause)}`,
      );
      process.exitCode = 2;
    },
  );
