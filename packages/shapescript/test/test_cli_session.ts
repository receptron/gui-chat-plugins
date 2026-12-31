// `mulmo3d render-server` (src/cli/session.ts): one browser for many renders.
// That its frames are `render`'s own, that a script which has not changed is
// not built again (in the browser or in Node), that one which has changed is,
// that a request which fails is answered and the next one read, and that the
// browser is closed when the input ends. No browser is started: the session
// is a stand-in that counts what it is asked to build.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { HELP } from "../src/cli/args";
import { run, type CliDeps, type WithFrames } from "../src/cli/main";
import { keyOf, type OpenSession } from "../src/cli/session";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mulmo3d-session-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const write = (name: string, script: string): string => {
  writeFileSync(path.join(dir, name), script);
  return name;
};
const read = (name: string): string =>
  readFileSync(path.join(dir, name), "utf8");

type Job = Parameters<WithFrames>[0];

/** A time the stand-in fails to draw. */
const UNDRAWN = 13;

/** A session that says what it was asked: each model it built, and whether
 *  it was closed. Its frames name their script, time and size. */
function fakeSession(fail: (job: Job) => string | undefined = () => undefined) {
  const built: Job[] = [];
  const state = { opened: 0, closed: 0 };
  const open: OpenSession = async () => {
    state.opened++;
    return {
      browser: { version: "Chrome/0", renderer: "stand-in" },
      async open(job) {
        const failure = fail(job);
        if (failure) throw new Error(failure);
        built.push(job);
        job.onWarning?.(`built ${built.length}`);
        return {
          draw: async (time) => {
            if (time === UNDRAWN) throw new Error("the page drew nothing");
            return new TextEncoder().encode(
              `png ${job.script} @${time} ${job.width}x${job.height}`,
            );
          },
        };
      },
      async close() {
        state.closed++;
      },
    };
  };
  return { open, built, state };
}

interface Answer {
  id: string | number | null;
  ok: boolean;
  out?: string;
  files?: string[];
  rebuilt?: boolean;
  warnings?: string[];
  closed?: boolean;
  ready?: boolean;
  timing?: Record<string, number>;
  error?: {
    kind: string;
    message: string;
    diagnostics?: { code: string; message: string; line?: number }[];
  };
}

/** Runs a session over `requests` (objects, or lines as they are) and
 *  answers what it said, the `ready` line first. */
async function serve(
  requests: (object | string)[],
  session = fakeSession(),
  argv: string[] = [],
  deps: Partial<CliDeps> = {},
): Promise<{ code: number; answers: Answer[]; err: string }> {
  let out = "";
  let err = "";
  const code = await run(["render-server", ...argv], {
    cwd: dir,
    stdout: (text) => (out += text),
    stderr: (text) => (err += text),
    frames: async () => {
      throw new Error("a browser of its own was started");
    },
    session: session.open,
    lines: async function* () {
      for (const request of requests)
        yield typeof request === "string" ? request : JSON.stringify(request);
    },
    ...deps,
  });
  return {
    code,
    err,
    answers: out
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Answer),
  };
}

describe("mulmo3d render-server", () => {
  it("says it is ready, then answers each request with one line, in order", async () => {
    write("scene.shape", "cube");
    const session = fakeSession();
    const { code, answers } = await serve(
      [
        { id: 1, command: "render", file: "scene.shape", out: "a.png" },
        { id: "two", file: "scene.shape", time: 0, out: "b.png" },
      ],
      session,
    );
    assert.equal(code, 0);
    assert.deepEqual(
      answers.map((answer) => answer.id),
      [undefined, 1, "two"],
    );
    const [ready, first] = answers as [Answer, Answer, Answer];
    assert.equal(ready.ready, true);
    assert.equal((ready as { browser?: string }).browser, "Chrome/0");
    assert.equal(first.ok, true);
    assert.equal(first.out, "a.png");
    assert.deepEqual(first.files, ["a.png"]);
    for (const name of ["buildMs", "renderMs", "totalMs"])
      assert.equal(typeof first.timing?.[name], "number", name);
    assert.deepEqual(session.state, { opened: 1, closed: 1 });
  });

  it("writes the frame `render` writes, at the size and time asked", async () => {
    write("scene.shape", "cube");
    const request = { file: "scene.shape", time: 0, width: 640, height: 360 };
    await serve([{ ...request, out: "session.png" }]);
    const asked: Job[] = [];
    let err = "";
    const code = await run(
      [
        "render",
        "scene.shape",
        "--time=0",
        "--width=640",
        "--height=360",
        "-o",
        "alone.png",
      ],
      {
        cwd: dir,
        stdout: () => undefined,
        stderr: (text) => (err += text),
        frames: async (options, use) => {
          asked.push(options);
          await use(async (time) =>
            new TextEncoder().encode(
              `png ${options.script} @${time} ${options.width}x${options.height}`,
            ),
          );
        },
      },
    );
    assert.equal(code, 0, err);
    assert.equal(read("session.png"), "png cube @0 640x360");
    assert.equal(read("session.png"), read("alone.png"));
  });

  it("does not build a script again that has not changed", async () => {
    write("scene.shape", "cube");
    const session = fakeSession();
    const { answers } = await serve(
      [
        { file: "scene.shape", time: 0, out: "a.png" },
        { file: "scene.shape", time: 0, out: "b.png" },
        { file: "scene.shape", times: [0, 0], out: "frames" },
      ],
      session,
    );
    assert.equal(session.built.length, 1);
    assert.deepEqual(
      answers.slice(1).map((answer) => answer.rebuilt),
      [true, false, false],
    );
    assert.equal(answers[2]?.timing?.buildMs, 0);
    assert.deepEqual(answers[3]?.files, [
      path.join("frames", "frame-0001.png"),
      path.join("frames", "frame-0002.png"),
    ]);
    // What was said as it was built is said of each frame of it.
    assert.deepEqual(answers[2]?.warnings, ["built 1"]);
  });

  it("builds again when the file changes, the size changes or the script is another", async () => {
    write("scene.shape", "cube");
    const session = fakeSession();
    const changing = async function* () {
      yield JSON.stringify({ file: "scene.shape", out: "a.png" });
      write("scene.shape", "sphere");
      yield JSON.stringify({ file: "scene.shape", out: "b.png" });
      yield JSON.stringify({ file: "scene.shape", width: 320, out: "c.png" });
      yield JSON.stringify({ source: "cone", width: 320, out: "d.png" });
      yield JSON.stringify({ source: "cone", width: 320, out: "e.png" });
    };
    const { answers } = await serve([], session, [], { lines: changing });
    assert.deepEqual(
      answers.slice(1).map((answer) => [answer.ok, answer.rebuilt]),
      [
        [true, true],
        [true, true],
        [true, true],
        [true, true],
        [true, false],
      ],
    );
    assert.deepEqual(
      session.built.map((job) => `${job.script} ${job.width}`),
      ["cube 1280", "sphere 1280", "sphere 320", "cone 320"],
    );
    assert.equal(read("b.png"), "png sphere @0 1280x720");
    assert.equal(read("d.png"), "png cone @0 320x720");
  });

  it("answers a script that does not build with its diagnostics, and reads on", async () => {
    write("scene.shape", "cube");
    const session = fakeSession();
    const { code, answers } = await serve(
      [
        { id: 1, file: "scene.shape", out: "a.png" },
        { id: 2, source: "cube {\n  size nonsense(\n}", out: "bad.png" },
        { id: 3, file: "scene.shape", out: "b.png" },
      ],
      session,
    );
    assert.equal(code, 0);
    const [, , bad, after] = answers as Answer[];
    assert.equal(bad?.ok, false);
    assert.equal(bad?.error?.kind, "script");
    assert.ok(bad?.error?.message.startsWith("source:"), bad?.error?.message);
    assert.ok((bad?.error?.diagnostics?.length ?? 0) >= 1);
    assert.equal(typeof bad?.error?.diagnostics?.[0]?.line, "number");
    assert.equal(existsSync(path.join(dir, "bad.png")), false);
    // It was refused in Node: the model in the browser is still the first.
    assert.equal(after?.ok, true);
    assert.equal(after?.rebuilt, false);
    assert.equal(session.built.length, 1);
  });

  it("answers what the browser refuses, and builds afresh for the next request", async () => {
    write("scene.shape", "cube");
    write("other.shape", "sphere");
    const session = fakeSession((job) =>
      job.script === "sphere" ? "the page refused it" : undefined,
    );
    const { answers } = await serve(
      [
        { file: "scene.shape", out: "a.png" },
        { file: "other.shape", out: "b.png" },
        { file: "scene.shape", out: "c.png" },
      ],
      session,
    );
    const [, , refused, after] = answers as Answer[];
    assert.equal(refused?.ok, false);
    assert.equal(refused?.error?.kind, "render");
    assert.match(refused?.error?.message ?? "", /the page refused it/);
    // The page disposed of its model to build the one that failed.
    assert.equal(after?.ok, true);
    assert.equal(after?.rebuilt, true);
  });

  it("builds afresh after a frame that failed to draw", async () => {
    write("scene.shape", "cube");
    const session = fakeSession();
    const { answers } = await serve(
      [
        { file: "scene.shape", out: "a.png" },
        { file: "scene.shape", time: UNDRAWN, out: "b.png" },
        { file: "scene.shape", out: "c.png" },
      ],
      session,
    );
    const [, , failed, after] = answers as Answer[];
    assert.equal(failed?.ok, false);
    assert.match(failed?.error?.message ?? "", /the page drew nothing/);
    // What the page was left with is not known.
    assert.equal(after?.ok, true);
    assert.equal(after?.rebuilt, true);
    assert.equal(session.built.length, 2);
  });

  it("answers a request it cannot run without ending: no JSON, no script, a file that is there", async () => {
    write("scene.shape", "cube");
    write("there.png", "kept");
    const { code, answers } = await serve([
      "not json",
      "[1]",
      { id: 1, out: "a.png" },
      { id: 2, file: "scene.shape", source: "cube", out: "a.png" },
      { id: 3, file: "scene.shape" },
      { id: 4, file: "scene.shape", time: "1", out: "a.png" },
      { id: 5, file: "scene.shape", out: "there.png" },
      { id: 6, file: "missing.shape", out: "a.png" },
      { id: 7, command: "movie", file: "scene.shape", out: "a.mp4" },
      { id: 8, file: "scene.shape", out: "a.png", options: ["--nonsense"] },
      {
        id: 9,
        file: "scene.shape",
        out: "a.png",
        options: ["--backend", "webgpu"],
      },
      { id: 10, file: "scene.shape", out: "h.png", options: ["--help"] },
      { id: 11, file: "scene.shape", out: "h.png", options: ["-h"] },
      { id: 12, file: "scene.shape", out: "a.png" },
    ]);
    assert.equal(code, 0);
    const kinds = answers.slice(1).map((answer) => answer.error?.kind);
    assert.deepEqual(kinds, [
      "request",
      "request",
      "request",
      "request",
      "request",
      "request",
      "render",
      "render",
      "request",
      "usage",
      "request",
      "request",
      "request",
      undefined,
    ]);
    assert.match(answers[12]?.error?.message ?? "", /takes no --help/);
    assert.match(answers[7]?.error?.message ?? "", /already exists/);
    assert.equal(read("there.png"), "kept");
    assert.match(answers[8]?.error?.message ?? "", /cannot read missing/);
    assert.equal(answers[14]?.ok, true);
  });

  it("says a model's warnings of the requests that drew it only", async () => {
    write("scene.shape", "cube");
    const { answers } = await serve([
      { file: "scene.shape", out: "a.png" },
      {
        source: "sphere",
        out: "replay.html",
        options: ["--vertex-cache", "take.json"],
      },
    ]);
    assert.deepEqual(answers[1]?.warnings, ["built 1"]);
    // (It fails or not: either way it drew nothing, and says nothing of
    // the cube.)
    assert.ok(!answers[2]?.warnings?.includes("built 1"));
  });

  it("takes other render options as words, and a model built with them is another", async () => {
    write("scene.shape", "cube");
    const session = fakeSession();
    const { answers } = await serve(
      [
        { file: "scene.shape", out: "a.png" },
        { file: "scene.shape", out: "b.png", options: ["--supersample", "2"] },
      ],
      session,
    );
    assert.equal(answers[2]?.ok, true, answers[2]?.error?.message);
    assert.deepEqual(
      session.built.map((job) => job.width),
      [1280, 2560],
    );
  });

  it("stops at close, and closes the browser though requests are left", async () => {
    write("scene.shape", "cube");
    const session = fakeSession();
    const { answers } = await serve(
      [
        { id: 1, command: "close" },
        { id: 2, file: "scene.shape", out: "a.png" },
      ],
      session,
    );
    assert.deepEqual(answers.slice(1), [{ id: 1, ok: true, closed: true }]);
    assert.equal(session.state.closed, 1);
    assert.equal(existsSync(path.join(dir, "a.png")), false);
  });

  it("reads nothing where the browser does not start, and exits 1", async () => {
    const { code, answers, err } = await serve(
      [{ file: "scene.shape", out: "a.png" }],
      {
        ...fakeSession(),
        open: async () => {
          throw new Error("no browser here");
        },
      },
    );
    assert.equal(code, 1);
    assert.deepEqual(answers, []);
    assert.match(err, /no browser here/);
  });

  it("refuses a command line it does not take", async () => {
    const session = fakeSession();
    const { code, err } = await serve([], session, ["scene.shape"]);
    assert.equal(code, 2);
    assert.match(err, /render-server takes --software/);
    assert.equal(session.state.opened, 0);
  });

  it("is in the help, and has its own, which starts no browser", async () => {
    assert.match(HELP, /mulmo3d render-server/);
    const session = fakeSession();
    let out = "";
    const code = await run(["render-server", "--help"], {
      stdout: (text) => (out += text),
      session: session.open,
    });
    assert.equal(code, 0);
    assert.match(out, /source +the script itself/);
    assert.match(out, /\{"command":"close"\}/);
    assert.equal(session.state.opened, 0);
  });
});

describe("keyOf", () => {
  const job: Job = { script: "cube", width: 4, height: 4 };
  it("is the same for the same job, whatever the order it is written in", () => {
    assert.equal(keyOf(job), keyOf({ ...job }));
  });
  it("tells bytes apart by what they are", () => {
    const one = keyOf({ ...job, impostors: new Uint8Array([1, 2, 3]) });
    assert.equal(one, keyOf({ ...job, impostors: new Uint8Array([1, 2, 3]) }));
    assert.notEqual(
      one,
      keyOf({ ...job, impostors: new Uint8Array([1, 2, 4]) }),
    );
    assert.notEqual(one, keyOf(job));
  });
  it("tells a Buffer as the bytes it is, and not a number a byte", () => {
    // (What `readFile` answers: it writes itself as JSON before a replacer
    // is asked.)
    const bytes = new Uint8Array([1, 2, 3]);
    assert.equal(
      keyOf({ ...job, impostors: Buffer.from(bytes) }),
      keyOf({ ...job, impostors: bytes }),
    );
  });
});
