// Run after yarn build (ffmpeg and ffprobe on the PATH). The local movie host
// (movieHost.ts) with the real CLI beside it, not a fake one: a tiny movie of
// two moving scenes, a dissolve and a score, with Japanese names, is drawn as
// a storyboard, rendered whole and as one shot, and each MP4 is reviewed.
//
//   node --import tsx scripts/verify-movie-host.ts
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MovieJob } from "../src/movieRender";
import { localMovieHost, movieShelf } from "./movieHost";

const FPS = 12;
const DISSOLVE = { kind: "dissolve", frames: 4 } as const;
const turning = (turn: number, more: string): string => `animate {
    key 0 orientation 0
    key T orientation ${turn}
    cube {
        size 1.6 1 1
        ${more}
    }
}`;
const scene = (color: string, turn: number): string => `define T 1
camera {
    position 0 1 6
    target 0 0 0
    fov 0.2
}
light { color 0.6 0.6 0.6 }
${turning(turn, `color ${color}`)}
`;
const SCORE = `define T 2
jingle {
    tempo 120
    vibraphone "C4 E4 G4 C5" 0.7
}
${turning(1, "")}
`;
const input = {
  movie: {
    name: "回る箱",
    fps: FPS,
    scenes: [
      { name: "朝", source: "scene-1.shape", duration: 1 },
      { name: "夜", source: "scene-2.shape", duration: 1 },
    ],
    shots: [
      { name: "朝の箱", scene: "朝", frames: FPS },
      { name: "夜の箱", scene: "夜", frames: FPS, transition: DISSOLVE },
    ],
  },
  scenes: { 朝: scene("1 0.5 0.1", 0.25), 夜: scene("0.2 0.5 1", -0.25) },
  width: 160,
  height: 90,
};
type Reviewed = {
  errors: number;
  probe: { video?: { width: number; height: number }; audio?: unknown };
  analysis: { frames: number };
};
const isPng = (bytes?: Uint8Array): boolean =>
  !!bytes && Buffer.from(bytes.subarray(1, 4)).toString("latin1") === "PNG";
const jobDirs = async (): Promise<string[]> =>
  (await readdir(tmpdir())).filter((name) => name.startsWith("ss-movie-"));
const shelf = await mkdtemp(join(tmpdir(), "verify-movie-host-"));
const before = await jobDirs();
const failures: string[] = [];
const step = (name: string, run: () => Promise<void>): Promise<unknown> =>
  run().then(
    () => console.log(`ok   ${name}`),
    (cause: unknown) => failures.push(`${name}: ${(cause as Error).message}`),
  );
try {
  const cli = join(import.meta.dirname, "..");
  const host = localMovieHost({ cli, ...movieShelf(shelf) });
  const ask = (kind: string, more: object = {}) =>
    host({ ...input, kind, ...more } as unknown as MovieJob);
  const rendered = (name: string, frames: number, shot?: string) =>
    step(name, async () => {
      // (A draft is half the size each way, to an even number.)
      const size = shot ? [80, 46] : [input.width, input.height];
      const movie = await ask("movie", { draft: !!shot, audio: SCORE, shot });
      assert.ok(movie.kind === "movie" && (movie.bytes ?? 0) > 1000);
      const review = await host({ kind: "review", artifact: movie.artifact });
      assert.ok(review.kind === "review" && isPng(review.sheet), "no sheet");
      const report = review.report as Reviewed;
      const said = JSON.stringify(report);
      assert.equal(report.errors, 0, said.slice(0, 600));
      assert.equal(report.analysis.frames, frames);
      const { video, audio } = report.probe;
      assert.deepEqual([video?.width, video?.height], size);
      assert.ok(audio, "the score is not in the movie");
      assert.ok(!said.includes("ss-movie-"), "a path left the host");
    });
  await step("storyboard", async () => {
    const board = await ask("storyboard");
    assert.ok(board.kind === "storyboard" && isPng(board.png));
  });
  await rendered("movie + review", 2 * FPS - DISSOLVE.frames);
  await rendered("draft shot 夜の箱 + review", FPS, "夜の箱");
  await step("a failure is told, without a path", async () => {
    const scenes = { ...input.scenes, 夜: "cube {" };
    const pathless = /: render-movie\.ts failed: (?!.*(ss-movie-|\.shape))\S/;
    await assert.rejects(ask("storyboard", { scenes }), pathless);
    await assert.rejects(ask("movie", { draft: true, shot: "昼" }), pathless);
    const nowhere = host({ kind: "review", artifact: "nothing-kept-here" });
    await assert.rejects(nowhere, /: no such movie$/);
  });
  await step("no job's directory is left", async () =>
    assert.deepEqual(await jobDirs(), before),
  );
} finally {
  await rm(shelf, { recursive: true, force: true });
}
if (failures.length) console.error(`FAILED:\n${failures.join("\n")}`);
else console.log("verify-movie-host: ok");
process.exitCode = failures.length ? 1 : 0;
