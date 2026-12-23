// The batch render (scripts/render-batch.ts) without a renderer and without
// ffmpeg: a fake host writes a file for each clip it is asked for and says
// what it was asked. The real render-movie.ts and ffmpeg are not run here.

import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import {
  compileMovie,
  type MovieShotSpec,
  type MovieSpec,
} from "@gui-chat-plugin/shapescript";
import {
  chunkKey,
  concatArgs,
  concatList,
  MAX_MOVIE_BYTES,
  MAX_SCENE_BYTES,
  MAX_SCENES,
  MAX_SHOTS,
  parseCommand,
  planChunks,
  readBounded,
  renderArgs,
  renderBatch as renderBatchOnce,
  RENDERER_FILES,
  rendererVersion,
  UsageError,
  type BatchReport,
  type BatchHost,
  type BatchOptions,
  type ConcatJob,
  type RenderJob,
} from "../scripts/render-batch";

// a: 0-48, b: 36-84 (a dissolve of 12), c: 84-108 (a cut). 108 frames.
const A: MovieShotSpec = { name: "a", scene: "one", frames: 48 };
const B: MovieShotSpec = {
  name: "b",
  scene: "two",
  frames: 48,
  transition: { kind: "dissolve", frames: 12 },
};
const C: MovieShotSpec = { name: "c", scene: "one", in: 2, frames: 24 };
const SPEC: MovieSpec = {
  fps: 24,
  scenes: [
    { name: "one", source: "one.shape" },
    { name: "two", source: "sub/two.shape" },
  ],
  shots: [A, B, C],
};

interface Fake extends BatchHost {
  renders: RenderJob[];
  concats: ConcatJob[];
  /** The most clips that were rendering at once. */
  most: number;
  fail?: (job: RenderJob) => boolean;
}

function fakeHost(): Fake {
  let clock = 0;
  let running = 0;
  const host: Fake = {
    renders: [],
    concats: [],
    most: 0,
    now: () => (clock += 10),
    render: async (job) => {
      host.renders.push(job);
      host.most = Math.max(host.most, ++running);
      await new Promise((done) => setTimeout(done, 5));
      running--;
      if (host.fail?.(job)) throw new Error("the renderer fell over");
      writeFileSync(job.out, `${job.from}-${job.to}`);
    },
    concat: async (job) => {
      host.concats.push(job);
      writeFileSync(job.out, job.clips.map((c) => readFileSync(c)).join("|"));
    },
  };
  return host;
}

/** A movie and its two scenes in a folder of their own. */
function project(spec: MovieSpec = SPEC) {
  const dir = mkdtempSync(join(tmpdir(), "render-batch-"));
  const movie = join(dir, "edit.movie.json");
  writeFileSync(movie, JSON.stringify(spec));
  writeFileSync(join(dir, "one.shape"), "cube");
  mkdirSync(join(dir, "sub"));
  writeFileSync(join(dir, "sub", "two.shape"), "sphere");
  const options: BatchOptions = {
    movie,
    out: join(dir, "out", "edit.mp4"),
    cache: join(dir, "cache"),
    size: "640x360",
    jobs: 2,
    renderer: "r1",
  };
  return { dir, movie, options };
}

/** As most tests here render: again and again to one place. The tests of
 *  what is done about a movie that is already there use `renderBatchOnce`. */
const renderBatch = (
  options: BatchOptions,
  host: BatchHost,
): Promise<BatchReport> => renderBatchOnce({ force: true, ...options }, host);

/** What was rendered, as frames, in the movie's order. */
const spans = (jobs: RenderJob[]) =>
  [...jobs]
    .sort((a, b) => a.from - b.from)
    .map((job) => [job.from * 24, job.to * 24]);

describe("planChunks", () => {
  it("cuts at every shot and transition edge, with no frame twice", () => {
    const chunks = planChunks(compileMovie(SPEC));
    assert.deepEqual(
      chunks.map(({ kind, start, end, shots }) => [kind, start, end, shots]),
      [
        ["shot", 0, 36, [0]],
        ["transition", 36, 48, [0, 1]],
        ["shot", 48, 84, [1]],
        ["shot", 84, 108, [2]],
      ],
    );
  });

  it("gives no chunk of its own to a shot its transitions cover", () => {
    const timeline = compileMovie({
      ...SPEC,
      shots: [
        { scene: "one", frames: 24 },
        { scene: "two", frames: 12, transition: { kind: "wipe", frames: 6 } },
        {
          scene: "one",
          frames: 24,
          transition: { kind: "fadeBlack", frames: 6 },
        },
      ],
    });
    const chunks = planChunks(timeline);
    assert.deepEqual(
      chunks.map(({ start, end, shots }) => [start, end, shots]),
      [
        [0, 18, [0]],
        [18, 24, [0, 1]],
        [24, 30, [1, 2]],
        [30, 48, [2]],
      ],
    );
    assert.equal(chunks.at(-1)?.end, timeline.frames);
  });
});

describe("renderBatch", () => {
  it("renders every chunk once, joins them in order and profiles each", async () => {
    const { options, movie } = project();
    const host = fakeHost();
    const report = await renderBatch({ ...options, audio: "m.wav" }, host);
    assert.deepEqual(spans(host.renders), [
      [0, 36],
      [36, 48],
      [48, 84],
      [84, 108],
    ]);
    assert.ok(host.renders.every((job) => job.movie === movie));
    assert.ok(host.renders.every((job) => job.size === "640x360"));
    assert.ok(host.most <= 2);
    assert.equal(
      readFileSync(options.out, "utf8"),
      "0-1.5|1.5-2|2-3.5|3.5-4.5",
    );
    const [concat] = host.concats;
    assert.equal(concat?.audio, "m.wav");
    assert.equal(concat?.seconds, 4.5);
    assert.equal(report.rendered, 4);
    assert.equal(report.cached, 0);
    assert.deepEqual(
      report.chunks.map((c) => [c.kind, c.shotNames.join(">"), c.cached]),
      [
        ["shot", "a", false],
        ["transition", "a>b", false],
        ["shot", "b", false],
        ["shot", "c", false],
      ],
    );
    for (const chunk of report.chunks) {
      assert.ok(chunk.ms > 0);
      assert.equal(chunk.msPerFrame, chunk.ms / (chunk.end - chunk.start));
    }
    // Nothing is left in the cache but the four clips.
    assert.deepEqual(
      readdirSync(options.cache).sort(),
      report.chunks.map((c) => `${c.key}.mp4`).sort(),
    );
  });

  it("renders nothing the second time", async () => {
    const { options } = project();
    await renderBatch(options, fakeHost());
    const host = fakeHost();
    const report = await renderBatch(options, host);
    assert.equal(host.renders.length, 0);
    assert.equal(report.cached, 4);
    assert.equal(host.concats.length, 1);
  });

  it("renders a changed scene's shots and the transitions beside them", async () => {
    const { options, dir } = project();
    await renderBatch(options, fakeHost());
    writeFileSync(join(dir, "sub", "two.shape"), "sphere 2");
    const host = fakeHost();
    await renderBatch(options, host);
    assert.deepEqual(spans(host.renders), [
      [36, 48],
      [48, 84],
    ]);
  });

  it("keeps the clips of shots that only moved", async () => {
    const { options, movie } = project();
    await renderBatch(options, fakeHost());
    const longer = { ...SPEC, shots: [{ ...A, frames: 60 }, B, C] };
    writeFileSync(movie, JSON.stringify(longer));
    const host = fakeHost();
    const report = await renderBatch(options, host);
    // a's own part is longer, and its end under the dissolve is other frames
    // of it. b alone and c are what they were, 12 frames later.
    assert.deepEqual(spans(host.renders), [
      [0, 48],
      [48, 60],
    ]);
    assert.deepEqual(
      report.chunks.map((chunk) => chunk.cached),
      [false, false, true, true],
    );
  });

  it("renders a changed transition and neither shot beside it", async () => {
    const { options, movie } = project();
    await renderBatch(options, fakeHost());
    const wiped = { kind: "wipe", frames: 12 } as const;
    const spec = { ...SPEC, shots: [A, { ...B, transition: wiped }, C] };
    writeFileSync(movie, JSON.stringify(spec));
    const host = fakeHost();
    await renderBatch(options, host);
    assert.deepEqual(spans(host.renders), [[36, 48]]);
  });

  it("renders a luma transition again when its order or softness changes", async () => {
    const luma = { kind: "luma", frames: 12 } as const;
    const withJoin = (transition: object) =>
      JSON.stringify({ ...SPEC, shots: [A, { ...B, transition }, C] });
    const { options, movie } = project();
    writeFileSync(movie, withJoin({ ...luma, order: "bright", softness: 0.2 }));
    await renderBatch(options, fakeHost());
    const same = fakeHost();
    await renderBatch(options, same);
    assert.equal(same.renders.length, 0);
    writeFileSync(movie, withJoin({ ...luma, order: "dark", softness: 0.2 }));
    const order = fakeHost();
    await renderBatch(options, order);
    assert.deepEqual(spans(order.renders), [[36, 48]]);
    writeFileSync(movie, withJoin({ ...luma, order: "dark", softness: 0.6 }));
    const softness = fakeHost();
    await renderBatch(options, softness);
    assert.deepEqual(spans(softness.renders), [[36, 48]]);
    // Back to the first: its clip is still there.
    writeFileSync(movie, withJoin({ ...luma, order: "bright", softness: 0.2 }));
    const back = fakeHost();
    await renderBatch(options, back);
    assert.equal(back.renders.length, 0);
  });

  it("renders a shot again when its timing changes", async () => {
    const { options, movie } = project();
    await renderBatch(options, fakeHost());
    const spec = { ...SPEC, shots: [A, B, { ...C, speed: 0.5 }] };
    writeFileSync(movie, JSON.stringify(spec));
    const host = fakeHost();
    await renderBatch(options, host);
    assert.deepEqual(spans(host.renders), [[84, 108]]);
  });

  it("renders everything for another renderer or size", async () => {
    const { options } = project();
    await renderBatch(options, fakeHost());
    const renderer = fakeHost();
    await renderBatch({ ...options, renderer: "r2" }, renderer);
    assert.equal(renderer.renders.length, 4);
    const size = fakeHost();
    await renderBatch({ ...options, size: "1280x720" }, size);
    assert.equal(size.renders.length, 4);
  });

  it("renders one clip for two chunks that show the same thing", async () => {
    const shot = { scene: "one", frames: 24 };
    const { options } = project({ ...SPEC, shots: [shot, shot] });
    const host = fakeHost();
    const report = await renderBatch(options, host);
    assert.equal(host.renders.length, 1);
    const clips = host.concats[0]?.clips;
    assert.equal(clips?.length, 2);
    assert.equal(clips?.[0], clips?.[1]);
    assert.equal(report.rendered, 1);
  });

  it("holds to --jobs, and refuses one outside 1 to 4", async () => {
    const { options } = project();
    const one = fakeHost();
    await renderBatch({ ...options, jobs: 1 }, one);
    assert.equal(one.most, 1);
    const four = fakeHost();
    await renderBatch({ ...options, jobs: 4, renderer: "r2" }, four);
    assert.equal(four.most, 4);
    for (const jobs of [0, 5, 1.5])
      await assert.rejects(
        renderBatch({ ...options, jobs }, fakeHost()),
        UsageError,
      );
  });

  it("keeps what rendered when a chunk fails, and writes no movie", async () => {
    const { options, dir } = project();
    const host = fakeHost();
    host.fail = (job) => job.from === 2;
    await assert.rejects(
      renderBatch({ ...options, jobs: 1 }, host),
      /fell over/,
    );
    assert.equal(host.renders.length, 3); // nothing started after the failure
    assert.equal(host.concats.length, 0);
    // The two clips that rendered, and nothing of the one that did not.
    const kept = readdirSync(options.cache);
    assert.equal(kept.length, 2);
    assert.ok(kept.every((name) => !name.includes("partial")));
    assert.ok(!readdirSync(dir).includes("out"));
    const again = fakeHost();
    await renderBatch(options, again);
    assert.deepEqual(spans(again.renders), [
      [48, 84],
      [84, 108],
    ]);
  });

  it("refuses a clip that is not there", async () => {
    const { options } = project();
    const host = fakeHost();
    host.render = async () => {};
    await assert.rejects(renderBatch(options, host), /rendered no clip/);
  });

  it("removes the partial clip of a render that wrote one and failed", async () => {
    const { options } = project();
    const host = fakeHost();
    host.render = async (job) => {
      writeFileSync(job.out, "half a clip");
      throw new Error("the renderer fell over");
    };
    await assert.rejects(renderBatch(options, host), /fell over/);
    assert.deepEqual(readdirSync(options.cache), []);
  });

  it("refuses a movie that is already there, before rendering", async () => {
    const { options } = project();
    mkdirSync(join(options.out, ".."));
    writeFileSync(options.out, "the last cut");
    const host = fakeHost();
    await assert.rejects(renderBatchOnce(options, host), (error: Error) => {
      assert.ok(error instanceof UsageError);
      assert.match(error.message, /already there.*--force/);
      return true;
    });
    assert.equal(host.renders.length, 0);
    assert.equal(readFileSync(options.out, "utf8"), "the last cut");
    await renderBatchOnce({ ...options, force: true }, host);
    assert.equal(
      readFileSync(options.out, "utf8"),
      "0-1.5|1.5-2|2-3.5|3.5-4.5",
    );
  });

  it("writes a movie where there is none without being forced", async () => {
    const { options } = project();
    await renderBatchOnce(options, fakeHost());
    assert.deepEqual(readdirSync(join(options.out, "..")), ["edit.mp4"]);
  });

  it("keeps a movie that arrived while this one rendered", async () => {
    const { options } = project();
    const host = fakeHost();
    const joined = host.concat;
    host.concat = async (job) => {
      await joined(job);
      writeFileSync(options.out, "somebody else's");
    };
    await assert.rejects(renderBatchOnce(options, host), /already there/);
    assert.equal(readFileSync(options.out, "utf8"), "somebody else's");
    assert.deepEqual(readdirSync(join(options.out, "..")), ["edit.mp4"]);
  });

  it("leaves no movie, partial or list when the join fails", async () => {
    const { options, dir } = project();
    const host = fakeHost();
    host.concat = async (job) => {
      writeFileSync(job.out, "half a movie");
      writeFileSync(job.list, "a list");
      throw new Error("ffmpeg fell over");
    };
    await assert.rejects(renderBatchOnce(options, host), /ffmpeg fell over/);
    assert.ok(!existsSync(options.out));
    assert.ok(!readdirSync(dir).includes("out"));
    assert.equal(readdirSync(options.cache).length, 4); // the clips
    // An older movie is not touched by a join that fails, even forced.
    mkdirSync(join(options.out, ".."));
    writeFileSync(options.out, "the last cut");
    await assert.rejects(renderBatch(options, host), /ffmpeg fell over/);
    assert.equal(readFileSync(options.out, "utf8"), "the last cut");
    assert.deepEqual(readdirSync(join(options.out, "..")), ["edit.mp4"]);
  });

  it("refuses a join that wrote nothing", async () => {
    const { options } = project();
    const host = fakeHost();
    host.concat = async () => {};
    await assert.rejects(renderBatch(options, host), /wrote no movie/);
  });

  it("never writes over what the movie is made from", async () => {
    const { options, dir } = project();
    const out = join(dir, "one.shape");
    const host = fakeHost();
    await assert.rejects(
      renderBatch({ ...options, out }, host),
      /one of the movie's own files/,
    );
    assert.equal(readFileSync(out, "utf8"), "cube");
    assert.equal(host.renders.length, 0);
  });

  it("gives the join each clip's frames and the rate", async () => {
    const { options } = project({ ...SPEC, fps: 30 });
    const host = fakeHost();
    await renderBatch(options, host);
    assert.deepEqual(host.concats[0]?.frames, [36, 12, 36, 24]);
    assert.equal(host.concats[0]?.fps, 30);
  });

  it("takes scenes named like an object's own members", async () => {
    const names = ["__proto__", "constructor"];
    const { options } = project({
      ...SPEC,
      scenes: [
        { name: "__proto__", source: "one.shape" },
        { name: "constructor", source: "sub/two.shape" },
      ],
      shots: names.map((scene) => ({ scene, frames: 24 })),
    });
    const host = fakeHost();
    const report = await renderBatch(options, host);
    assert.equal(host.renders.length, 2);
    assert.notEqual(report.chunks[0]?.key, report.chunks[1]?.key);
  });

  it("refuses a line break in a path", async () => {
    const { options } = project();
    for (const bad of [
      { out: "/tmp/a\nfile 'b'.mp4" },
      { cache: "/tmp/c\r" },
      { audio: "/tmp/a\n.wav" },
      { movie: "/tmp/a\n.movie.json" },
    ]) {
      const host = fakeHost();
      await assert.rejects(
        renderBatch({ ...options, ...bad }, host),
        UsageError,
      );
      assert.equal(host.renders.length, 0);
    }
  });
});

describe("what is read", () => {
  it("does not read a movie or a scene over its size", async () => {
    const { options, movie, dir } = project();
    writeFileSync(join(dir, "one.shape"), Buffer.alloc(MAX_SCENE_BYTES + 1));
    const host = fakeHost();
    await assert.rejects(renderBatch(options, host), /Scene "one" is over/);
    writeFileSync(movie, Buffer.alloc(MAX_MOVIE_BYTES + 1, " "));
    await assert.rejects(renderBatch(options, host), /The movie is over/);
    assert.equal(host.renders.length, 0);
  });

  it("refuses what is not a file, and reads up to the limit", async () => {
    const { dir } = project();
    const path = join(dir, "one.shape");
    await assert.rejects(readBounded(dir, 10, "It"), /not a file/);
    await assert.rejects(readBounded(path, 3, "It"), /over 3 bytes/);
    assert.equal((await readBounded(path, 4, "It")).toString(), "cube");
  });

  it("refuses a movie of the wrong shape before compiling it", async () => {
    const { options, movie } = project();
    const shot = { scene: "one", frames: 1 };
    const scene = { name: "one", source: "one.shape" };
    const cases: [string, RegExp][] = [
      ["{", /not JSON/],
      ["[]", /JSON object/],
      ["null", /JSON object/],
      [JSON.stringify({ ...SPEC, scenes: {} }), /scenes is a list/],
      [JSON.stringify({ ...SPEC, shots: "all" }), /shots is a list/],
      [
        JSON.stringify({ ...SPEC, shots: Array(MAX_SHOTS + 1).fill(shot) }),
        /shots is a list of at most/,
      ],
      [
        JSON.stringify({ ...SPEC, scenes: Array(MAX_SCENES + 1).fill(scene) }),
        /scenes is a list of at most/,
      ],
    ];
    for (const [spec, said] of cases) {
      writeFileSync(movie, spec);
      await assert.rejects(renderBatch(options, fakeHost()), (error: Error) => {
        assert.ok(error instanceof UsageError);
        assert.match(error.message, said);
        return true;
      });
    }
  });

  it("keys a chunk by a scene's own hash, never an inherited member", () => {
    const named = compileMovie({
      ...SPEC,
      scenes: [{ name: "toString", source: "one.shape" }],
      shots: [{ scene: "toString", frames: 24 }],
    });
    const [chunk] = planChunks(named);
    assert.ok(chunk);
    const parts = { renderer: "r", size: "1x1" };
    assert.throws(() => chunkKey(named, chunk, { ...parts, sceneBytes: {} }));
    const sceneBytes = { toString: "abc" };
    assert.match(chunkKey(named, chunk, { ...parts, sceneBytes }), /^\w{40}$/);
  });
});

describe("rendererVersion", () => {
  /** A package and an engine beside it, with what is given written in. */
  function tree(files: Record<string, string>) {
    const top = mkdtempSync(join(tmpdir(), "render-batch-version-"));
    const root = join(top, "shapescript-mcp");
    const all = {
      "package.json": '{"version":"1.2.3"}',
      "../shapescript/package.json": '{"version":"4.5.6"}',
      ...files,
    };
    for (const [path, text] of Object.entries(all)) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return root;
  }

  it("changes with each file that renders, and with a built one", async () => {
    const base = await rendererVersion(tree({}));
    assert.match(base, /^1\.2\.3\+4\.5\.6\+[0-9a-f]{16}$/);
    assert.equal(await rendererVersion(tree({})), base);
    const seen = new Set([base]);
    for (const path of [
      "scripts/render-movie.ts",
      "scripts/movieExport.ts",
      "scripts/movie-page.ts",
      "scripts/movieBlur.ts",
      "src/view/stage.ts",
      "dist/animation.html",
      "dist/index.js",
      "../shapescript/dist/index.js",
      "../shapescript/dist/core-abc123.js",
      "../shapescript/dist/render.cjs",
    ]) {
      const version = await rendererVersion(tree({ [path]: "one" }));
      assert.ok(!seen.has(version), `${path} is not in the version`);
      seen.add(version);
      const edited = await rendererVersion(tree({ [path]: "two" }));
      assert.notEqual(edited, version, `${path}'s bytes are not in it`);
    }
    for (const path of ["scripts/render-movie.ts", "src/view/stage.ts"])
      assert.ok(RENDERER_FILES.includes(path));
  });

  it("is not moved by a file that renders nothing", async () => {
    const base = await rendererVersion(tree({}));
    const other = tree({ "../shapescript/dist/index.d.ts": "types" });
    assert.equal(await rendererVersion(other), base);
  });
});

describe("the commands", () => {
  const job = {
    movie: "/m/edit.movie.json",
    from: 1.5,
    to: 2,
    size: "640x360",
  };

  it("asks render-movie.ts for a silent clip of the span", () => {
    assert.deepEqual(renderArgs({ ...job, out: "/c/k.mp4" }), [
      ...["--import", "tsx", "scripts/render-movie.ts", "/m/edit.movie.json"],
      ...["--from", "1.5", "--to", "2", "--silent"],
      ...["--size", "640x360", "-o", "/c/k.mp4"],
    ]);
  });

  it("copies the video, and maps a master WAV when there is one", () => {
    const concat = {
      clips: [],
      frames: [],
      fps: 24,
      out: "o.mp4",
      seconds: 4.5,
      list: "l.txt",
    };
    const silent = concatArgs(concat).join(" ");
    assert.match(silent, /-f concat -safe 0 -i l\.txt -map 0:v:0 -c:v copy/);
    assert.doesNotMatch(silent, /-c:a/);
    const sound = concatArgs({ ...concat, audio: "m.wav" }).join(" ");
    assert.match(sound, /-i m\.wav -map 0:v:0 -map 1:a:0 -c:a aac/);
    assert.match(sound, /-t 4\.500000 .*o\.mp4$/);
  });

  it("quotes the clips for ffmpeg's list and says how long each is", () => {
    assert.equal(
      concatList(["/a/it's.mp4", "/a/b.mp4"], [36, 12], 24),
      "ffconcat version 1.0\n" +
        "file '/a/it'\\''s.mp4'\nduration 1.500000\n" +
        "file '/a/b.mp4'\nduration 0.500000\n",
    );
  });

  it("refuses a clip whose path would be two lines of the list", () => {
    for (const path of ["/a/b.mp4\nfile '/etc/passwd", "/a/b\r.mp4", "/a\0"])
      assert.throws(() => concatList([path], [1], 24), UsageError);
    assert.throws(() => concatList(["/a.mp4"], [], 24), /frames/);
    assert.throws(() => concatList(["/a.mp4"], [0], 24), /frames/);
    assert.throws(() => concatList(["/a.mp4"], [1.5], 24), /frames/);
    assert.throws(() => concatList(["/a.mp4"], [1], 23.976), /fps/);
  });

  it("starts every clip on its frame at a rate a second does not divide by", () => {
    // 2000 clips of one frame at 30 fps are 33333.3 µs each. Rounded one by
    // one they would end 0.67 ms early; placed by their starts they do not.
    for (const fps of [30, 60, 48, 7, 240]) {
      const count = 2000;
      const clips = Array.from({ length: count }, (_, i) => `/c/${i}.mp4`);
      const list = concatList(clips, Array<number>(count).fill(1), fps);
      const micro = [...list.matchAll(/^duration (\d+)\.(\d{6})$/gm)].map(
        (found) => Number(found[1]) * 1_000_000 + Number(found[2]),
      );
      assert.equal(micro.length, count);
      let at = 0;
      for (const [frame, length] of micro.entries()) {
        assert.ok(Math.abs(at - (frame * 1_000_000) / fps) <= 0.5);
        at += length;
      }
      assert.equal(at, Math.round((count * 1_000_000) / fps));
    }
  });

  it("reads the command line", async () => {
    const { options, timeoutMs } = await parseCommand(["/m/edit.movie.json"]);
    assert.equal(options.out, resolve("/m/edit.mp4"));
    assert.equal(options.cache, resolve("/m/.render-batch"));
    assert.equal(options.jobs, 2);
    assert.equal(options.size, "640x360");
    assert.equal(timeoutMs, 900_000);
    assert.match(options.renderer, /^\d+\.\d+\.\d+\+\d+\.\d+\.\d+\+/);
    for (const bad of [
      [],
      ["a.shape"],
      ["a.json", "-o", "a.json"],
      ["a.json", "--size", "big"],
      ["a.json", "--audio", "a.mp3"],
      ["a.json", "--timeout", "0"],
      ["a\n.json"],
      ["a.json", "-o", "a\nb.mp4"],
      ["a.json", "--cache", "c\rd"],
      ["a.json", "--audio", "a\n.wav"],
    ])
      await assert.rejects(parseCommand(bad), UsageError);
    assert.equal(options.force, false);
    const forced = await parseCommand(["/m/edit.movie.json", "--force"]);
    assert.equal(forced.options.force, true);
  });
});
