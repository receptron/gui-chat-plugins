// Looking at a model while it moves: still frames of it, and a review of what
// its opening camera and its avatar's shoes do over time. Both need a real
// browser (WebGL, the VRM loader, the engine's retargeting), which the server
// does not have. So the server only says what to do, as plain data, and a
// deployment that has a browser does it (`McpEnv.animation`). Without one,
// neither is offered.
//
// Nothing here needs Node or a DOM. The page that does the work is
// `dist/animation.html` (src/view/animation.ts).
import type { TexturesJson } from "./textures";

export const MOST_FRAMES = 6;
export const MOST_FRAME_SIDE = 512;
/** The longest side of a picture of one time alone: one frame of it is about
 *  the pixels of six tiles, so about their work. */
export const MOST_SINGLE_FRAME_SIDE = 1280;
export const LEAST_FRAME_SIDE = 64;
/** The longest side a tile may have where `frames` of them are drawn. */
export const mostFrameSide = (frames: number): number =>
  frames === 1 ? MOST_SINGLE_FRAME_SIDE : MOST_FRAME_SIDE;
export const DEFAULT_FRAME_WIDTH = 512;
export const DEFAULT_FRAME_HEIGHT = 384;
/** The longest motion the engine plays, so the latest time worth asking. */
export const MOST_FRAME_TIME = 300;

/** Samples a second of a review, and the most it takes of one model: a long
 *  motion is sampled more coarsely, and its review says so. */
export const REVIEW_RATE = 30;
export const MOST_REVIEW_SAMPLES = 240;

type Scene = {
  fonts?: import("./fonts").Faces;
  glb?: string;
  script: string;
  /** The deployment's and the call's pictures, as the view is sent them. */
  textures?: TexturesJson;
  width: number;
  height: number;
};
export type FramesJob = Scene & { kind: "frames"; times: number[] };
export type ReviewJob = Scene & { kind: "review" };
export type AnimationJob = FramesJob | ReviewJob;

/** Left, bottom, right and top, in pixels of a frame 1080 high (y up). */
export type FrameBox = [number, number, number, number];

/** What a frame's `overlay`s do at its time, read and not drawn: boxes, not
 *  glyph outlines. Overlays are numbered from 1, in the script's order. */
export interface FrameOverlays {
  /** The frame measured in: `height` is 1080, `width` follows the tile's
   *  shape. */
  width: number;
  height: number;
  /** How many of the script's overlays draw something at this time. */
  shown: number;
  /** Text and counters partly or wholly outside the frame: how far past
   *  each edge (left, bottom, right, top; 0 for an edge kept). */
  outOfFrame: {
    overlay: number;
    text?: string;
    box: FrameBox;
    past: FrameBox;
  }[];
  /** Pairs of text or counters whose boxes overlap, and the overlap. */
  collisions: {
    overlays: [number, number];
    texts: [string, string];
    box: FrameBox;
  }[];
  /** Anchored overlays that are due at this time and draw nothing: their
   *  part is behind the camera, or the script has no such part. */
  unanchored: { overlay: number; anchor: string }[];
}

export interface FramesResult {
  kind: "frames";
  /** One picture: the frames in tiles, left to right and top to bottom. */
  png: Uint8Array;
  /** Of each tile: the time asked for and the time drawn (a time past the
   *  end of the motion is its last pose). `overlays` is there where the
   *  script has any overlay (a renderer from before it gives none). */
  frames: {
    requested: number;
    time: number;
    metrics?: string;
    overlays?: FrameOverlays;
  }[];
  duration: number;
}

/** The engine's review of a frame's overlays (`reviewOverlays`) and what it
 *  read, as plain data: what `Stage.overlays` answers. */
interface OverlaysRead {
  overlays: readonly {
    text?: string;
    anchor?: string;
    start: number;
    end: number;
  }[];
  time: number;
  width: number;
  anchors: readonly (object | null | undefined)[];
  review: {
    bounds: readonly (FrameBox | null)[];
    outOfFrame: readonly { overlay: number; box: FrameBox; past: FrameBox }[];
    collisions: readonly { overlays: [number, number]; box: FrameBox }[];
  };
}

const whole = (box: FrameBox): FrameBox =>
  box.map((n) => Math.round(n)) as FrameBox;

/** A frame's overlays as `render_frames` answers them. */
export function frameOverlays(read: OverlaysRead): FrameOverlays {
  const { overlays, review, time } = read;
  const said = (index: number) => overlays[index]?.text ?? "";
  return {
    width: Math.round(read.width),
    height: 1080,
    shown: review.bounds.filter(Boolean).length,
    outOfFrame: review.outOfFrame.map(({ overlay, box, past }) => ({
      overlay: overlay + 1,
      ...(said(overlay) ? { text: said(overlay) } : {}),
      box: whole(box),
      past: whole(past),
    })),
    collisions: review.collisions.map(({ overlays: [a, b], box }) => ({
      overlays: [a + 1, b + 1],
      texts: [said(a), said(b)],
      box: whole(box),
    })),
    unanchored: overlays.flatMap((one, index) =>
      one.anchor !== undefined &&
      !read.anchors[index] &&
      time >= one.start &&
      time < one.end
        ? [{ overlay: index + 1, anchor: one.anchor }]
        : [],
    ),
  };
}

const quoted = (text: string | undefined): string => {
  if (!text) return "";
  const line = text.replace(/\s+/g, " ");
  return ` "${line.length > 24 ? line.slice(0, 23) + "…" : line}"`;
};

/** What is wrong with a frame's overlays, in words for an assistant, or ""
 *  where nothing is. */
export function describeFrameOverlays(seen: FrameOverlays): string {
  const edges = ["left", "bottom", "right", "top"];
  return [
    ...seen.outOfFrame.map(
      ({ overlay, text, past }) =>
        `overlay ${overlay}${quoted(text)} is out of the frame (${past
          .flatMap((n, edge) =>
            n > 0 ? [`${n} px past the ${edges[edge]}`] : [],
          )
          .join(", ")})`,
    ),
    ...seen.collisions.map(
      ({ overlays: [a, b], texts: [first, second], box }) =>
        `overlays ${a}${quoted(first)} and ${b}${quoted(second)} overlap by ${box[2] - box[0]}×${box[3] - box[1]} px`,
    ),
    ...seen.unanchored.map(
      ({ overlay, anchor }) =>
        `overlay ${overlay} is not drawn: its anchor "${anchor}" is behind the camera or names no part`,
    ),
  ].join("; ");
}

export type Edge = "left" | "right" | "top" | "bottom" | "near" | "far";

export interface AvatarCoverage {
  avatar: string;
  fullyVisible: boolean;
  croppedSamples: number;
  firstTime?: number;
  lastTime?: number;
  edges: Edge[];
}

/** What an avatar's shoes did to the floor or to one named box. */
export interface Contact {
  avatar: string;
  /** "floor", or the box's name. */
  against: string;
  firstTime: number;
  lastTime: number;
  samples: number;
  /** The deepest a sampled shoe vertex was, in metres. 0 where the shoe only
   *  passed through between two samples. */
  maxDepth: number;
}

export interface HurdleReport {
  name: string;
  /** The lowest a shoe came above the box's top while over it, in metres:
   *  absent where no sampled vertex was over it, or the box is not upright. */
  minClearance?: number;
}

export interface AnimationReview {
  duration: number;
  width: number;
  height: number;
  samples: number;
  /** Seconds between samples; 0 for a model that stands still. */
  sampleStep: number;
  cameraCoverage: {
    status: "checked" | "not-checked";
    /** Null where nothing was checked: never read as visible. */
    fullyVisible: boolean | null;
    avatars: AvatarCoverage[];
    reason?: string;
  };
  feet: {
    status: "checked" | "not-checked";
    reason?: string;
    hurdles: HurdleReport[];
    /** Named shapes that are not boxes: not tested. */
    notChecked: string[];
    contacts: Contact[];
  };
  warnings: string[];
  limitations: string[];
}

export interface ReviewResult {
  kind: "review";
  review: AnimationReview;
}

export type AnimationResult = FramesResult | ReviewResult;

/** Does a job in a real browser. Throws when it could not: a
 *  `RendererBusyError` where it had no room for the job and did not begin it.
 *  `signal` says the asker has gone, and the job may be given up. */
export type AnimationHost = (
  job: AnimationJob,
  options?: { signal?: AbortSignal },
) => Promise<AnimationResult>;

/** Seconds to wait before asking a busy renderer again: what is said where
 *  the renderer said nothing, and the least and most ever said. */
export const DEFAULT_RETRY_SECONDS = 15;
export const LEAST_RETRY_SECONDS = 1;
export const MOST_RETRY_SECONDS = 120;

/** A number of seconds as a hint that can be said: whole and within bounds. */
export const retrySeconds = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(
        MOST_RETRY_SECONDS,
        Math.max(LEAST_RETRY_SECONDS, Math.ceil(value)),
      )
    : DEFAULT_RETRY_SECONDS;

/** The renderer had no room: the job was not begun, nothing is wrong with it,
 *  and the same job may be asked again after `retryAfter` seconds. */
export class RendererBusyError extends Error {
  readonly retryAfter: number;
  constructor(retryAfter?: number) {
    const seconds = retrySeconds(retryAfter);
    super(`the renderer is busy: try again in about ${seconds} s`);
    this.name = "RendererBusyError";
    this.retryAfter = seconds;
  }
}

/** `cause` as a busy renderer's refusal, where it is one. Told by its name,
 *  so one thrown by another copy of this module is known too. */
export const busyOf = (cause: unknown): RendererBusyError | undefined =>
  cause instanceof Error &&
  cause.name === "RendererBusyError" &&
  typeof (cause as RendererBusyError).retryAfter === "number"
    ? (cause as RendererBusyError)
    : undefined;

/** A script the engine would not build, as a renderer says it: the engine's
 *  own diagnostic and no more of it than this. */
export interface ScriptRejection {
  code: "PARSE_ERROR" | "EVALUATION_ERROR" | "LIMIT_EXCEEDED";
  message: string;
  line?: number;
  column?: number;
}

/** The longest message a rejection carries across a boundary. */
export const MOST_REJECTION_MESSAGE = 1000;
const REJECTION_CODES: readonly unknown[] = [
  "PARSE_ERROR",
  "EVALUATION_ERROR",
  "LIMIT_EXCEEDED",
];

/** `value` as a rejection, where it is one: only these four fields are read,
 *  whatever else a page or a service sent with them. */
export function rejectionIn(value: unknown): ScriptRejection | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { code, message, line, column } = value as Record<string, unknown>;
  if (!REJECTION_CODES.includes(code)) return undefined;
  if (typeof message !== "string" || !message.trim()) return undefined;
  const place = (at: unknown): at is number =>
    typeof at === "number" && Number.isInteger(at) && at > 0 && at < 1e7;
  return {
    code: code as ScriptRejection["code"],
    message:
      message.length > MOST_REJECTION_MESSAGE
        ? `${message.slice(0, MOST_REJECTION_MESSAGE - 1)}…`
        : message,
    ...(place(line) ? { line } : {}),
    ...(place(line) && place(column) ? { column } : {}),
  };
}

/** The renderer's engine refused the script: nothing is wrong with the
 *  renderer, and the same script will be refused again. */
export class ScriptRejectedError extends Error {
  readonly diagnostic: ScriptRejection;
  constructor(diagnostic: ScriptRejection) {
    super(`the script does not build: ${diagnostic.message}`);
    this.name = "ScriptRejectedError";
    this.diagnostic = diagnostic;
  }
}

/** `cause` as a script's rejection, where it is one (told by its name, as
 *  `busyOf`), read again field by field. */
export const rejectedOf = (cause: unknown): ScriptRejection | undefined =>
  cause instanceof Error && cause.name === "ScriptRejectedError"
    ? rejectionIn((cause as ScriptRejectedError).diagnostic)
    : undefined;

/** A `Retry-After` header in seconds: a count, or a date. */
export function retryAfterOf(
  header: string | null,
  now = Date.now(),
): number | undefined {
  const text = header?.trim();
  if (!text) return undefined;
  if (/^\d{1,9}$/.test(text)) return retrySeconds(Number(text));
  const at = Date.parse(text);
  return Number.isNaN(at) ? undefined : retrySeconds((at - now) / 1000);
}

type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

const side = (
  value: unknown,
  name: string,
  otherwise: number,
  most: number,
): Checked<number> => {
  if (value === undefined || value === null)
    return { ok: true, value: otherwise };
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= LEAST_FRAME_SIDE &&
    value <= most
    ? { ok: true, value }
    : {
        ok: false,
        message: `\`${name}\` is a whole number from ${LEAST_FRAME_SIDE} to ${most}`,
      };
};

/** A tile's size. `most` is its longest side: `mostFrameSide(times.length)`
 *  for frames, and `MOST_FRAME_SIDE` for all else. */
export function frameSize(
  width: unknown,
  height: unknown,
  most: number = MOST_FRAME_SIDE,
): Checked<{ width: number; height: number }> {
  const w = side(width, "width", DEFAULT_FRAME_WIDTH, most);
  if (!w.ok) return w;
  const h = side(height, "height", DEFAULT_FRAME_HEIGHT, most);
  if (!h.ok) return h;
  return { ok: true, value: { width: w.value, height: h.value } };
}

export function frameTimes(value: unknown): Checked<number[]> {
  const message = `\`times\` is a list of 1 to ${MOST_FRAMES} times in seconds, each from 0 to ${MOST_FRAME_TIME}`;
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > MOST_FRAMES ||
    !value.every(
      (time) =>
        typeof time === "number" &&
        Number.isFinite(time) &&
        time >= 0 &&
        time <= MOST_FRAME_TIME,
    )
  )
    return { ok: false, message };
  return { ok: true, value: [...(value as number[])].sort((a, b) => a - b) };
}

/** `animationReview`, as a call gives it: an object, maybe empty. */
export function reviewSize(
  value: unknown,
): Checked<{ width: number; height: number }> {
  const message =
    "`animationReview` is an object: {} or { width, height } (the shape of the view it assumes)";
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return { ok: false, message };
  const { width, height, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length) return { ok: false, message };
  return frameSize(width, height);
}

export const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
};
export const fromBase64 = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

/** A result as it crosses to or from a page or another service. */
export type WireResult =
  | (Omit<FramesResult, "png"> & { png: string })
  | ReviewResult
  // (No result: the engine refused the script, and this is what it said.)
  | { kind: "rejected"; diagnostic: ScriptRejection };

const NOT_A_RESULT = "the animation renderer answered with something else";

export const fromWire = (wire: WireResult): AnimationResult => {
  if (wire?.kind === "rejected") {
    const diagnostic = rejectionIn(wire.diagnostic);
    if (diagnostic) throw new ScriptRejectedError(diagnostic);
    throw new Error(NOT_A_RESULT);
  }
  if (wire?.kind === "review" && wire.review) return wire;
  if (wire?.kind === "frames" && typeof wire.png === "string")
    return { ...wire, png: fromBase64(wire.png) };
  throw new Error(NOT_A_RESULT);
};

/** How long another service is waited for, in milliseconds: past the longest
 *  a renderer waits for a turn and then draws (scripts/animationHost.ts). */
export const SERVICE_TIMEOUT_MS = 150_000;

/** The most bytes of an answer that is read: the largest sheet (a single
 *  frame at its largest, or six tiles) as a PNG that did not compress, in
 *  base64, and room for what is said of its frames. */
export const MOST_RESULT_BYTES = 16 * 1024 * 1024;

/** The status a renderer answers a script its engine refused with, as
 *  `{ error: "script", diagnostic }`, and the most of that answer read. */
export const REJECTED_STATUS = 422;
const MOST_REJECTION_BYTES = 16 * 1024;

/** Statuses that say "not now" and not "not this": a renderer's own full
 *  queue (503, scripts/renderService.ts), and a platform in front of it with
 *  no instance free (Cloud Run answers 429, and at times 503). */
const BUSY_STATUSES = new Set([429, 503]);

/** An answer that is not going to be read: let go, so nothing is held. */
const dropped = async (answered: Response): Promise<void> => {
  try {
    await answered.body?.cancel();
  } catch {
    // (Already read or closed: there is nothing to let go.)
  }
};

/** An answer's text, or an error once it is past `most` bytes (whether or
 *  not it said how long it is). */
async function textWithin(answered: Response, most: number): Promise<string> {
  const tooMuch = () =>
    new Error("the animation service answered more than is read");
  if (Number(answered.headers.get("content-length") ?? 0) > most) {
    await dropped(answered);
    throw tooMuch();
  }
  const reader = answered.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let read = await reader.read();
  while (!read.done) {
    bytes += read.value.length;
    if (bytes > most) {
      await reader.cancel().catch(() => {});
      throw tooMuch();
    }
    chunks.push(read.value);
    read = await reader.read();
  }
  const whole = new Uint8Array(bytes);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.length;
  }
  return new TextDecoder().decode(whole);
}

/** What a 422 says of the script, or nothing where it says something else. */
async function rejectionOf(
  answered: Response,
): Promise<ScriptRejection | undefined> {
  try {
    const body = JSON.parse(
      await textWithin(answered, MOST_REJECTION_BYTES),
    ) as { error?: unknown; diagnostic?: unknown } | null;
    return body?.error === "script" ? rejectionIn(body.diagnostic) : undefined;
  } catch {
    return undefined;
  }
}

/** A host that is another service of the deployment's own (a Cloudflare
 *  service binding, say): the job is POSTed as JSON and a `WireResult` comes
 *  back. Only for a service the deployment trusts. It asks once: a service
 *  with no room (429 or 503) is a `RendererBusyError` with the service's
 *  `Retry-After`, for whoever called to ask again, and a script its engine
 *  refused (422) is a `ScriptRejectedError` with the diagnostic. */
export const serviceAnimationHost =
  (
    service: {
      fetch: (request: Request) => Promise<Response>;
    },
    {
      timeoutMs = SERVICE_TIMEOUT_MS,
      mostBytes = MOST_RESULT_BYTES,
    }: { timeoutMs?: number; mostBytes?: number } = {},
  ): AnimationHost =>
  async (job, options) => {
    const late = AbortSignal.timeout(timeoutMs);
    const signal = options?.signal
      ? AbortSignal.any([options.signal, late])
      : late;
    try {
      const answered = await service.fetch(
        new Request("https://animation.internal/", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(job),
          signal,
        }),
      );
      if (BUSY_STATUSES.has(answered.status)) {
        const wait = retryAfterOf(answered.headers.get("retry-after"));
        await dropped(answered);
        throw new RendererBusyError(wait);
      }
      if (answered.status === REJECTED_STATUS) {
        const diagnostic = await rejectionOf(answered);
        if (diagnostic) throw new ScriptRejectedError(diagnostic);
        throw new Error(`the animation service answered ${answered.status}`);
      }
      if (!answered.ok) {
        await dropped(answered);
        throw new Error(`the animation service answered ${answered.status}`);
      }
      let wire: WireResult;
      try {
        wire = JSON.parse(await textWithin(answered, mostBytes)) as WireResult;
      } catch (cause) {
        if (cause instanceof SyntaxError)
          throw new Error(NOT_A_RESULT, { cause });
        throw cause;
      }
      return fromWire(wire);
    } catch (cause) {
      // (Its own words: a timeout's are the platform's, and say little.)
      if (late.aborted && !busyOf(cause))
        throw new Error(
          `the animation service did not answer in ${Math.round(timeoutMs / 1000)} s`,
          { cause },
        );
      throw cause;
    }
  };

/** A review in sentences, for an assistant to read. */
export function describeReview(review: AnimationReview): string {
  const coverage = review.cameraCoverage;
  return [
    `Animation review, at ${review.samples} sampled time(s) over ${review.duration.toFixed(2)} s, through the opening camera in a ${review.width}×${review.height} view.`,
    coverage.status === "checked"
      ? `Avatar fully in frame at every sampled time: ${coverage.fullyVisible ? "yes" : "NO"}.`
      : `Camera coverage NOT checked: ${coverage.reason}.`,
    review.feet.status === "checked"
      ? `Shoes tested against the floor (y = 0) and ${review.feet.hurdles.length} named box(es)${review.feet.hurdles.length ? `: ${review.feet.hurdles.map((one) => `"${one.name}"${one.minClearance === undefined ? "" : ` (lowest clearance above its top ${one.minClearance.toFixed(3)} m)`}`).join(", ")}` : ""}.`
      : `Feet NOT checked: ${review.feet.reason}.`,
    ...(review.warnings.length
      ? review.warnings.map((warning) => `WARNING: ${warning}`)
      : ["No warnings among what was checked."]),
    `Limits of this review (it does not show the motion is free of other problems): ${review.limitations.join("; ")}.`,
  ].join("\n");
}
