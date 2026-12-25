// `mulmo3d movie`'s encoder: PNG frames written to ffmpeg's standard input,
// one at a time and no faster than it reads them, with the model's sound
// beside them. ffmpeg is started by name with its arguments as a list: no
// shell reads any of them.

import type { ChildProcess, SpawnOptions } from "node:child_process";
import { once } from "node:events";
import type { MixedSound } from "../sound/mix";
import { CliError } from "./args";

/** `node:child_process`'s `spawn`, as much of it as is used. */
export type Spawn = (
  command: string,
  args: string[],
  options: SpawnOptions,
) => ChildProcess;

export const FFMPEG_HINT =
  "movie needs ffmpeg on the PATH (https://ffmpeg.org/download.html)";

/** The most of what ffmpeg said that an error repeats. */
const MOST_SAID = 2000;

/** `sound` from `start` to `end` seconds: what is heard over those frames. */
export function clipSound(
  sound: MixedSound,
  start: number,
  end: number,
): MixedSound {
  const [left, right] = sound.audio;
  const from = Math.min(left.length, Math.round(start * sound.sampleRate));
  const to = Math.min(
    left.length,
    Math.max(from, Math.round(end * sound.sampleRate)),
  );
  return {
    audio: [left.subarray(from, to), right.subarray(from, to)],
    sampleRate: sound.sampleRate,
  };
}

export interface EncodeOptions {
  spawn: Spawn;
  fps: number;
  /** A WAV file to lay under the frames, already cut to their length. */
  audio?: string;
  /** The `.mp4` to write: a path of the caller's own, absolute. */
  out: string;
  /** Draws the frames, handing each to `write` in order. Not called when
   *  ffmpeg cannot be started. */
  frames: (write: (png: Uint8Array) => Promise<void>) => Promise<void>;
}

export function ffmpegArgs(
  options: Pick<EncodeOptions, "fps" | "audio" | "out">,
): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "image2pipe",
    "-framerate",
    String(options.fps),
    "-c:v",
    "png",
    "-i",
    "pipe:0",
    ...(options.audio === undefined ? [] : ["-i", options.audio]),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    ...(options.audio === undefined ? [] : ["-c:a", "aac"]),
    "-movflags",
    "+faststart",
    options.out,
  ];
}

/** Encodes the frames (and the sound) into `out`. Throws what ffmpeg said
 *  when it fails, and stops it when a frame cannot be drawn. */
export async function encodeMovie(options: EncodeOptions): Promise<void> {
  const child = options.spawn("ffmpeg", ffmpegArgs(options), {
    stdio: ["pipe", "ignore", "pipe"],
    shell: false,
    windowsHide: true,
  });
  const { stdin, stderr } = child;
  if (!stdin) throw new CliError("ffmpeg was started without an input");
  let said = "";
  stderr?.setEncoding("utf8");
  stderr?.on("data", (chunk: string) => {
    said = (said + chunk).slice(-MOST_SAID);
  });
  /** `ended` is set once ffmpeg is gone: why, or null where it finished
   *  well. `broken` once its input takes no more frames. */
  const state: { ended?: Error | null; broken: boolean } = { broken: false };
  const stopped = (): boolean => state.ended !== undefined || state.broken;
  const gone = new Promise<void>((resolve) => {
    const end = (why: Error | null): void => {
      if (state.ended === undefined) state.ended = why;
      resolve();
    };
    child.once("error", (error: NodeJS.ErrnoException) =>
      end(error.code === "ENOENT" ? new CliError(FFMPEG_HINT) : error),
    );
    child.once("close", (code, signal) =>
      end(
        code === 0
          ? null
          : new CliError(
              `ffmpeg failed (${code ?? signal})${said.trim() ? `: ${said.trim()}` : ""}`,
            ),
      ),
    );
  });
  // A pipe that broke is told by how ffmpeg ended, not by the write.
  stdin.on("error", () => {
    state.broken = true;
  });
  const early = (): Error =>
    state.ended ?? new CliError("ffmpeg stopped before the last frame");
  const write = async (png: Uint8Array): Promise<void> => {
    if (stopped()) throw early();
    if (stdin.write(png)) return;
    await Promise.race([once(stdin, "drain"), gone]).catch(() => {
      state.broken = true;
    });
    if (stopped()) throw early();
  };
  try {
    // A missing ffmpeg says so before a browser is started for nothing.
    await new Promise((resolve) => setImmediate(resolve));
    if (stopped()) throw early();
    await options.frames(write);
    stdin.end();
  } catch (error) {
    const ours = stopped();
    child.kill();
    stdin.destroy();
    await gone;
    throw ours ? early() : error;
  }
  await gone;
  if (state.ended) throw state.ended;
}
