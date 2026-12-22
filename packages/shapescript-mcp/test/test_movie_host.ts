// The local movie host (scripts/movieHost.ts) with a fake CLI: it is run with
// names made for the job and nothing of the caller's, what it writes is
// handed on or read back, the directory is removed, and a run is bounded.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  localMovieHost,
  movieShelf,
  type LocalMovieOptions,
} from "../scripts/movieHost";
import type { MovieJob } from "../src/movieRender";

// The CLIs as the adapter needs them to be: they log their arguments, read
// every file they are given, and write what they are asked for.
const RENDER = `
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const movie = JSON.parse(readFileSync(args[0], "utf8"));
const texts = movie.scenes.map((scene) => readFileSync(scene.source, "utf8"));
const audio = after("--audio") && readFileSync(after("--audio"), "utf8");
appendFileSync(process.env.FAKE_MOVIE_LOG, JSON.stringify({ args, movie, texts, audio, cwd: process.cwd() }) + "\\n");
if (texts[0] === "FAIL") {
  console.error("cannot read " + movie.scenes[0].source);
  process.exit(2);
}
if (texts[0] === "ONE") {
  // (Only the review's 1 is findings: this one wrote a whole movie, too.)
  writeFileSync(after("-o"), Buffer.alloc(100, 7));
  console.error("render broke on " + args[0]);
  process.exit(1);
}
if (texts[0] === "SLEEP") await new Promise((done) => setTimeout(done, 60000));
if (after("--storyboard")) writeFileSync(after("--storyboard"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
if (after("-o") && texts[0] !== "NOTHING") writeFileSync(after("-o"), Buffer.alloc(texts[0] === "HUGE" ? 5000 : 100, 7));
`;
const REVIEW = `
import { readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
const [movie, , report, , sheet] = process.argv.slice(2);
const mode = process.env.FAKE_REVIEW ?? "";
const dir = dirname(movie);
const whole = {
  file: movie,
  bytes: readFileSync(movie).length,
  args: process.argv.slice(2),
  findings: mode === "found" ? [{ at: 1.5, in: { [dir + "/frame.png"]: ["black frame in " + dir] } }] : [],
};
if (mode === "silent") {
  console.error("cannot open " + movie);
  process.exit(1);
}
// (Every "/" written escaped, as a path's separators are on Windows: the
// text has no path in it that a search for the directory's name would find.)
if (mode === "garbage" || mode === "garbage1") writeFileSync(report, "{ not json " + dir);
else if (mode === "bare") writeFileSync(report, JSON.stringify(dir));
else if (mode === "long") writeFileSync(report, JSON.stringify({ pad: "x".repeat(70000) }));
else writeFileSync(report, JSON.stringify(whole).split("/").join(String.fromCharCode(92) + "/"));
if (mode !== "sheetless") writeFileSync(sheet, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 2]));
if (mode === "broke") {
  console.error("review broke on " + movie);
  process.exit(2);
}
if (mode === "found" || mode === "garbage1") process.exit(1);
`;

let root = "";
let cli = "";
let shelf = "";
let log = "";
const kept: { path: string; bytes: number }[] = [];

type Run = {
  args: string[];
  movie: { scenes: { name: string; source: string }[] };
  texts: string[];
  audio?: string;
  cwd: string;
};
const runs = async (): Promise<Run[]> =>
  (await readFile(log, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Run);
/** The directories a job was given, all of which are gone. */
const leftovers = async (): Promise<string[]> =>
  (await readdir(tmpdir())).filter((name) => name.startsWith("ss-movie-"));

const hostWith = (more: Partial<LocalMovieOptions> = {}) => {
  const { keep, find } = movieShelf(shelf);
  return localMovieHost({
    cli,
    keep: async (movie) => {
      kept.push(movie);
      return keep(movie);
    },
    find,
    nodeArgs: ["--import", import.meta.resolve("tsx")],
    ...more,
  });
};
const job = (first = "cube"): MovieJob & { kind: "movie" } => ({
  kind: "movie",
  movie: {
    fps: 24,
    scenes: [
      { name: "room", source: "scene-1.shape", duration: 4 },
      { name: "street", source: "scene-2.shape", duration: 4 },
    ],
    shots: [{ scene: "room", out: 1 }],
  },
  scenes: { room: first, street: "sphere" },
  width: 320,
  height: 180,
  draft: true,
  shot: "shot-1",
  audio: "tone 440",
});

describe("the local movie host", () => {
  let before0: string[] = [];
  before(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "fake-movie-cli-")));
    cli = join(root, "cli");
    shelf = join(root, "shelf");
    log = join(root, "log.jsonl");
    await mkdir(join(cli, "scripts"), { recursive: true });
    await mkdir(shelf);
    await writeFile(join(cli, "package.json"), '{ "type": "module" }');
    await writeFile(join(cli, "scripts", "render-movie.ts"), RENDER);
    await writeFile(join(cli, "scripts", "review-movie.ts"), REVIEW);
    process.env.FAKE_MOVIE_LOG = log;
    before0 = await leftovers();
  });
  after(async () => {
    delete process.env.FAKE_MOVIE_LOG;
    await rm(root, { recursive: true, force: true });
  });
  const cleaned = async () => assert.deepEqual(await leftovers(), before0);

  it("renders with names of its own, keeps the movie and cleans up", async () => {
    const made = await hostWith()(job());
    assert.equal(made.kind, "movie");
    const { artifact, bytes } = made as { artifact: string; bytes: number };
    assert.match(artifact, /^[0-9a-f-]{36}$/);
    assert.equal(bytes, 100);
    assert.equal((await readFile(join(shelf, `${artifact}.mp4`))).length, 100);
    const [run] = (await runs()).slice(-1) as [Run];
    const [input, o, output, ...rest] = run.args;
    const dir = dirname(input as string);
    assert.match(basename(dir), /^ss-movie-/);
    assert.equal(o, "-o");
    assert.deepEqual(
      [rest[0], rest[1], rest[2], rest[3], rest[5]],
      ["--size", "320x180", "--shot=shot-1", "--audio", "--draft"],
    );
    assert.equal(rest.length, 6);
    // Every file is in the job's directory, under a name made here.
    const files = [
      input,
      output,
      rest[4],
      ...run.movie.scenes.map((scene) => scene.source),
    ] as string[];
    for (const file of files) {
      assert.equal(dirname(file), dir, file);
      assert.match(basename(file), /^[0-9a-f]{16}\.(movie\.json|mp4|shape)$/);
    }
    assert.equal(new Set(files).size, files.length);
    assert.deepEqual(run.texts, ["cube", "sphere"]);
    assert.equal(run.audio, "tone 440");
    assert.equal(basename(run.cwd), "cli");
    assert.deepEqual(kept.pop(), { path: output, bytes: 100 });
    await cleaned();
  });

  it("draws a storyboard with no -o", async () => {
    const { movie, scenes, width, height } = job();
    const drawn = await hostWith()({
      kind: "storyboard",
      movie,
      scenes,
      width,
      height,
    });
    assert.equal(drawn.kind, "storyboard");
    assert.equal((drawn as { png: Uint8Array }).png.length, 8);
    const [run] = (await runs()).slice(-1) as [Run];
    assert.deepEqual(
      [run.args.length, run.args[1], run.args[3], run.args[4]],
      [5, "--storyboard", "--size", "320x180"],
    );
    assert.ok(!run.args.includes("-o"));
    await cleaned();
  });

  it("reviews a kept movie and answers no name of its own", async () => {
    const host = hostWith();
    const made = (await host(job())) as { artifact: string };
    const seen = await host({ kind: "review", artifact: made.artifact });
    assert.equal(seen.kind, "review");
    const { report, sheet } = seen as {
      report: { file: string; bytes: number; args: string[] };
      sheet: Uint8Array;
    };
    assert.equal(report.bytes, 100);
    assert.equal(sheet.length, 9);
    assert.deepEqual([report.args[1], report.args[3]], ["--report", "--sheet"]);
    for (const name of [report.file, report.args[2], report.args[4]])
      assert.match(name as string, /^[0-9a-f]{16}\.(mp4|json|png)$/);
    await assert.rejects(
      host({
        kind: "review",
        artifact: "00000000-0000-0000-0000-000000000000",
      }),
      /no such movie/,
    );
    await assert.rejects(
      host({ kind: "review", artifact: "../../etc/passwd" }),
      /no such movie/,
    );
    await cleaned();
  });

  it("names a shot in one argument, in any script, and bounds the name", async () => {
    const host = hostWith();
    for (const shot of ["場面-1", "Szene Übergang.2", "é"]) {
      await host({ ...job(), shot });
      const [run] = (await runs()).slice(-1) as [Run];
      assert.equal(run.args.filter((arg) => arg.includes("shot")).length, 1);
      assert.ok(run.args.includes(`--shot=${shot}`), shot);
    }
    await host({ ...job(), shot: "場".repeat(64) });
    const ran = (await runs()).length;
    for (const shot of [
      "",
      "-o",
      "--draft",
      " a",
      "a/b",
      "a\\b",
      "..",
      "a\nb",
      "a\u0000b",
      "a=b",
      "場".repeat(65),
    ])
      await assert.rejects(host({ ...job(), shot }), /^Error: no such shot$/);
    assert.equal((await runs()).length, ran);
    await cleaned();
  });

  describe("a review's end", () => {
    let artifact = "";
    before(async () => {
      ({ artifact } = (await hostWith()(job())) as { artifact: string });
    });
    after(() => {
      delete process.env.FAKE_REVIEW;
    });
    const review = (mode: string) => {
      process.env.FAKE_REVIEW = mode;
      return hostWith()({ kind: "review", artifact });
    };

    it("reads the report of a review that ended with 1: findings", async () => {
      const seen = (await review("found")) as {
        kind: string;
        report: {
          file: string;
          bytes: number;
          findings: { at: number; in: Record<string, string[]> }[];
        };
        sheet: Uint8Array;
      };
      assert.equal(seen.kind, "review");
      assert.equal(seen.report.bytes, 100);
      assert.equal(seen.sheet.length, 9);
      assert.match(seen.report.file, /^[0-9a-f]{16}\.mp4$/);
      // The directory is out of a nested string and of a key, though every
      // "/" of the report was written escaped.
      assert.deepEqual(seen.report.findings, [
        { at: 1.5, in: { "frame.png": ["black frame in "] } },
      ]);
      assert.doesNotMatch(JSON.stringify(seen.report), /ss-movie-|[\\/]/);
      await cleaned();
    });

    it("fails on 2 though a report was written, and on 1 with none", async () => {
      await assert.rejects(
        review("broke"),
        /^Error: review-movie\.ts failed: review broke on [0-9a-f]{16}\.mp4$/,
      );
      await assert.rejects(
        review("silent"),
        /^Error: review-movie\.ts failed: cannot open [0-9a-f]{16}\.mp4$/,
      );
      // 1 and a report that is not one: the failure, not the parser's words.
      // (Node's own warnings may follow it: the script said nothing.)
      await assert.rejects(review("garbage1"), (error: Error) => {
        assert.match(error.message, /^review-movie\.ts failed(: |$)/);
        assert.doesNotMatch(error.message, /JSON|token|ss-movie-/);
        return true;
      });
      await cleaned();
    });

    it("says so of a report that cannot be read, and keeps its bound", async () => {
      for (const mode of ["garbage", "bare"])
        await assert.rejects(
          review(mode),
          /^Error: review-movie\.ts wrote no readable report$/,
        );
      await assert.rejects(
        review("long"),
        /^Error: what was written is too large$/,
      );
      await cleaned();
    });

    it("answers no sheet only where none was written", async () => {
      const seen = await review("sheetless");
      assert.equal(seen.kind, "review");
      assert.ok(!("sheet" in seen));
      await cleaned();
    });
  });

  it("takes 1 for a failure of the renderer", async () => {
    const before1 = kept.length;
    await assert.rejects(
      hostWith()(job("ONE")),
      /^Error: render-movie\.ts failed: render broke on [0-9a-f]{16}\.movie\.json$/,
    );
    assert.equal(kept.length, before1);
    await cleaned();
  });

  it("fails where a kept movie is there and cannot be read", async () => {
    const odd = join(shelf, "aaaaaaaa-not-a-file.mp4");
    await mkdir(odd);
    await assert.rejects(
      hostWith()({ kind: "review", artifact: "aaaaaaaa-not-a-file" }),
      /^Error: the movie could not be read$/,
    );
    await rm(odd, { recursive: true });
    await cleaned();
  });

  it("bounds a run's time and what it writes, and says no path", async () => {
    const before1 = kept.length;
    await assert.rejects(
      hostWith({ timeoutMs: 1500 })(job("SLEEP")),
      /render-movie\.ts took too long/,
    );
    await assert.rejects(
      hostWith({ mostBytes: 1000 })(job("HUGE")),
      /what was written is too large/,
    );
    await assert.rejects(hostWith()(job("NOTHING")), /nothing was written/);
    await assert.rejects(hostWith()(job("FAIL")), (error: Error) => {
      assert.match(
        error.message,
        /^render-movie\.ts failed: cannot read [0-9a-f]{16}\.shape$/,
      );
      return true;
    });
    await assert.rejects(
      hostWith({
        keep: async ({ path }) => {
          throw new Error(`cannot keep ${path}`);
        },
      })(job()),
      /^Error: cannot keep [0-9a-f]{16}\.mp4$/,
    );
    await assert.rejects(
      hostWith({ keep: async ({ path }) => path })(job()),
      /kept under no usable id/,
    );
    assert.equal(kept.length, before1);
    await cleaned();
  });

  it("runs one job at a time and refuses a long line", async () => {
    const host = hostWith({ mostWaiting: 1 });
    const settled = await Promise.allSettled([
      host(job()),
      host(job()),
      host(job()),
    ]);
    assert.deepEqual(
      settled.map((one) => one.status),
      ["fulfilled", "fulfilled", "rejected"],
    );
    assert.match(String((settled[2] as PromiseRejectedResult).reason), /busy/);
    await cleaned();
  });
});
