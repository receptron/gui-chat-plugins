// Saving what the view shows as a movie: the choices that do not need a page
// (what size, what format) and the recording of one full playthrough of a
// model's motion, with its recorder, its streams and its clock handed in, so
// a test can stand in for a browser. The page's part (the stage's size, the
// sound's tap, the controls, the file given to the user) is view.ts's.
import type { ModelPlayback } from "@gui-chat-plugin/shapescript";

/** Frames a second of a movie. */
export const MOVIE_FPS = 30;

/** The sizes offered: the height of the picture, as "720p" and "1080p" say. */
export const MOVIE_HEIGHTS = [720, 1080] as const;
export type MovieHeight = (typeof MOVIE_HEIGHTS)[number];
export const DEFAULT_MOVIE_HEIGHT: MovieHeight = 720;

/** The size of a movie shown `width` by `height` on screen, at `resolution`
 *  pixels high: the same shape, even sides (a video codec wants them), and no
 *  longer than 16:9 at that height (a wider frame is the same width as one
 *  that is 16:9, and lower). */
export function movieSize(
  width: number,
  height: number,
  resolution: number = DEFAULT_MOVIE_HEIGHT,
): { width: number; height: number } {
  const shape =
    width > 0 && height > 0 && Number.isFinite(width / height)
      ? width / height
      : 16 / 9;
  const widest = Math.round((resolution * 16) / 9);
  let wide = Math.round(resolution * shape);
  let high = resolution;
  if (wide > widest) {
    high = Math.round(widest / shape);
    wide = widest;
  }
  const even = (value: number): number =>
    Math.max(2, Math.round(value / 2) * 2);
  return { width: even(wide), height: even(high) };
}

/** Bits a second to record at: more for the larger picture. */
export const movieBitrate = (height: number): number =>
  height > 720 ? 8_000_000 : 4_000_000;

/** What a recorder is asked to make, MP4 before WebM. */
export interface MovieType {
  mimeType: string;
  extension: ".mp4" | ".webm";
}

/** The first of MP4's and WebM's types, in that order, `supported` says a
 *  recorder can make; the audio codecs only where there is sound to record.
 *  Undefined where none is. */
export function movieType(
  supported: (type: string) => boolean,
  withAudio: boolean,
): MovieType | undefined {
  const mp4 = withAudio
    ? [
        "video/mp4;codecs=avc1.640028,mp4a.40.2",
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4;codecs=avc1,mp4a.40.2",
        "video/mp4;codecs=h264,aac",
      ]
    : [
        "video/mp4;codecs=avc1.640028",
        "video/mp4;codecs=avc1.42E01E",
        "video/mp4;codecs=avc1",
        "video/mp4;codecs=h264",
      ];
  const webm = withAudio
    ? [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm;codecs=av1,opus",
      ]
    : [
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm;codecs=av1",
      ];
  const safe = (type: string): boolean => {
    try {
      return supported(type);
    } catch {
      return false;
    }
  };
  const found = [...mp4, "video/mp4", ...webm, "video/webm"].find(safe);
  if (!found) return undefined;
  return {
    mimeType: found,
    extension: found.startsWith("video/mp4") ? ".mp4" : ".webm",
  };
}

/** What stopped a recording that was asked to stop. */
export class MovieCancelled extends Error {
  constructor(reason = "The movie was cancelled.") {
    super(reason);
    this.name = "MovieCancelled";
  }
}

/** The part of a `MediaRecorder` a recording uses. */
export interface RecorderLike {
  readonly state: string;
  ondataavailable: ((event: BlobEvent) => void) | null;
  onstop: ((event: Event) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  start(timeslice?: number): void;
  stop(): void;
}

export interface PlaythroughOptions {
  /** The model's playback, standing at 0 and paused. */
  playback: ModelPlayback;
  /** The picture and the sound to record; its tracks are stopped at the end,
   *  however it ends. */
  stream: Pick<MediaStream, "getTracks">;
  mimeType: string;
  bitsPerSecond: number;
  makeRecorder(
    stream: Pick<MediaStream, "getTracks">,
    options: { mimeType: string; videoBitsPerSecond: number },
  ): RecorderLike;
  /** Cancels the recording (what it is aborted with says why). */
  signal: AbortSignal;
  /** Told the time the model stands at, as it passes. */
  progress?: (time: number) => void;
  /** True where the page is out of sight, which stops a recording: the frames
   *  of a page nobody sees are not made. Asked as the time passes. */
  hidden?: () => boolean;
  /** Asks for a last picture of a canvas that has not changed since. */
  flush?: () => void;
  /** Milliseconds the end is held for before the recorder stops, so that its
   *  last picture and sound are in. */
  tail?: number;
  /** Milliseconds past the motion's length after which a playthrough that has
   *  not ended is given up. */
  slack?: number;
  /** Milliseconds the recorder is waited for after it was asked to stop. */
  settle?: number;
}

/** Records one playthrough of the motion: from time 0 to its end, once, and
 *  no further (the playback loops, so it is stopped and put at its end the
 *  moment it comes round). Returns the recording. Rejects with a
 *  `MovieCancelled` where the signal was aborted, and with an `Error` where
 *  the recorder failed, the page was hidden, or the playthrough did not come
 *  to its end in time. Whatever happens, the recorder is stopped, its tracks
 *  are stopped, and the playback is paused. */
export async function recordPlaythrough(
  options: PlaythroughOptions,
): Promise<Blob> {
  const { playback, signal } = options;
  const tail = options.tail ?? 300;
  const slack = options.slack ?? 5000;
  const parts: Blob[] = [];
  let failure: Error | undefined;
  const recorder = options.makeRecorder(options.stream, {
    mimeType: options.mimeType,
    videoBitsPerSecond: options.bitsPerSecond,
  });
  let stopped!: () => void;
  const hasStopped = new Promise<void>((done) => (stopped = done));
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) parts.push(event.data);
  };
  recorder.onstop = () => stopped();
  /** Ends the wait for the playthrough. */
  let finish!: (why: Error | undefined) => void;
  const ending = new Promise<Error | undefined>((done) => (finish = done));
  recorder.onerror = (event) => {
    const error = (event as { error?: { message?: string } } | null)?.error;
    failure ??= new Error(
      `The recorder failed${error?.message ? `: ${error.message}` : "."}`,
    );
    finish(failure);
  };
  const aborted = (): void =>
    finish(
      signal.reason instanceof Error ? signal.reason : new MovieCancelled(),
    );
  let unlisten: (() => void) | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  try {
    if (signal.aborted) throw signal.reason ?? new MovieCancelled();
    signal.addEventListener("abort", aborted, { once: true });
    recorder.start(1000);
    let last = playback.time;
    unlisten = playback.listen(() => {
      const time = playback.time;
      // Time only goes forward in a playthrough: it going back is the loop,
      // and the end is where it was just before.
      if (time < last || time >= playback.duration) finish(undefined);
      else {
        last = time;
        options.progress?.(time);
        if (options.hidden?.())
          finish(
            new Error(
              "The page was hidden. Keep it in view while the movie is recorded.",
            ),
          );
      }
    });
    watchdog = setTimeout(
      () =>
        finish(
          new Error("The playback did not come to its end: no movie was made."),
        ),
      playback.duration * 1000 + slack,
    );
    playback.play();
    const why = await ending;
    if (why) throw why;
    // At its end, held there while the last of it is recorded.
    playback.pause();
    playback.seek(playback.duration);
    options.progress?.(playback.duration);
    options.flush?.();
    await new Promise((done) => setTimeout(done, tail));
    options.flush?.();
    if (signal.aborted) throw signal.reason ?? new MovieCancelled();
    if (failure) throw failure;
    if (recorder.state !== "inactive") recorder.stop();
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        hasStopped,
        new Promise((_, reject) => {
          giveUp = setTimeout(
            () => reject(new Error("The recorder did not finish.")),
            options.settle ?? 10_000,
          );
        }),
      ]);
    } finally {
      clearTimeout(giveUp);
    }
    if (failure) throw failure;
    if (signal.aborted) throw signal.reason ?? new MovieCancelled();
    if (parts.length === 0) throw new Error("The recorder made nothing.");
    return new Blob(parts, { type: options.mimeType.split(";")[0] ?? "" });
  } finally {
    clearTimeout(watchdog);
    signal.removeEventListener("abort", aborted);
    unlisten?.();
    playback.pause();
    recorder.ondataavailable = null;
    recorder.onerror = null;
    recorder.onstop = null;
    try {
      if (recorder.state !== "inactive") recorder.stop();
    } catch {
      // (Already stopped: nothing more to give back.)
    }
    for (const track of options.stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // (An ended track.)
      }
    }
  }
}
