// render_frames before the renderer (src/framesPreflight.ts): a script with no
// pictures and no model is read here and built only by the renderer, what is
// still refused here, and what is said when the renderer could not draw.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { testPatternTexture } from "@gui-chat-plugin/shapescript";
import {
  FRAMES_TOOL,
  MOST_SCRIPT_BYTES,
  type AnimationHost,
  type AnimationJob,
  type McpEnv,
  type ToolResult,
  serve,
} from "../src/index";
import { RendererBusyError, ScriptRejectedError } from "../src/animation";
import {
  jobRefusal,
  MOST_GLB_BASE64,
  MOST_JOB_FACES,
  MOST_OUTLINE_LENGTH,
  mostJobBytes,
  readAlone,
  readForRenderer,
  rendererFailure,
} from "../src/framesPreflight";
import { MOST_JOB_BYTES } from "../scripts/renderService";

const view = async () => "<!doctype html>";
const CUBE = "cube";
/** Parses, and the engine refuses it on building (test_diagnostics.ts). */
const UNBUILDABLE = "cube\ncube { size missing }";
const LETTERED = `text {\n font "Noto Sans JP"\n weight 700\n depth 0.12\n "桜"\n}`;

/** The site's own font pages, and which were asked for. */
function pages(): {
  fetch: (url: string) => Promise<Response>;
  asked: string[];
} {
  const asked: string[] = [];
  return {
    asked,
    fetch: async (url) => {
      asked.push(new URL(url).pathname.replace("/fonts/v1/", ""));
      return new Response(
        await readFile(
          new URL(
            "../../share-site/worker/public" + new URL(url).pathname,
            import.meta.url,
          ),
        ),
      );
    },
  };
}

/** A renderer that draws whatever it is given, or fails with `failure`. */
function renderer(failure?: () => Error): {
  host: AnimationHost;
  jobs: AnimationJob[];
  signals: (AbortSignal | undefined)[];
} {
  const jobs: AnimationJob[] = [];
  const signals: (AbortSignal | undefined)[] = [];
  return {
    jobs,
    signals,
    host: async (job, options) => {
      jobs.push(job);
      signals.push(options?.signal);
      if (failure) throw failure();
      if (job.kind !== "frames") throw new Error("not asked for here");
      return {
        kind: "frames",
        png: new Uint8Array([137, 80, 78, 71]),
        duration: 0,
        frames: job.times.map((time) => ({ requested: time, time })),
      };
    },
  };
}

async function frames(
  env: McpEnv,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const answered = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: FRAMES_TOOL, arguments: { times: [0], ...args } },
      }),
    }),
    env,
  );
  return ((await answered.json()) as { result: ToolResult }).result;
}
const said = (result: ToolResult): string =>
  result.content.map((part) => ("text" in part ? part.text : "")).join("\n");

describe("render_frames of a script with no pictures and no model", () => {
  it("is not built on this server: the renderer is handed what would not build", async () => {
    // (Were the scene built here, this script would be refused before the
    // renderer was asked: that it is asked shows no scene was made.)
    const { host, jobs, signals } = renderer();
    const drawn = await frames(
      { view, animation: host },
      {
        script: UNBUILDABLE,
      },
    );
    assert.notEqual(drawn.isError, true, said(drawn));
    assert.equal(jobs.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(jobs[0])), {
      kind: "frames",
      script: UNBUILDABLE,
      textures: {},
      times: [0],
      width: 512,
      height: 384,
    });
    // The caller's leaving still reaches the renderer.
    assert.ok(signals[0] instanceof AbortSignal);
  });

  it("loads a Japanese scene's faces once and sends them", async () => {
    const { host, jobs } = renderer();
    const fonts = pages();
    const drawn = await frames(
      { view, animation: host, fontFetch: fonts.fetch },
      { script: LETTERED },
    );
    assert.notEqual(drawn.isError, true, said(drawn));
    const [job] = jobs;
    assert.deepEqual(Object.keys(job?.fonts ?? {}).sort(), [
      "Noto Sans JP",
      "Noto Sans JP 700",
    ]);
    assert.ok(job?.fonts?.["Noto Sans JP 700"]?.["桜"]?.o);
    assert.deepEqual(JSON.parse(JSON.stringify(job?.textures)), {});
    // (Each page once: a second build would have asked for them again.)
    assert.equal(new Set(fonts.asked).size, fonts.asked.length);
    assert.ok(fonts.asked.length > 0);
  });

  it("still refuses what does not parse, is too long, or has no font page", async () => {
    const { host, jobs } = renderer();
    const env = { view, animation: host };
    const broken = await frames(env, { script: "cube {" });
    assert.match(
      said(broken),
      /^No frames were drawn: the script does not build/,
    );
    const long = await frames(env, {
      script: `cube\n${"// ".padEnd(MOST_SCRIPT_BYTES, "a")}`,
    });
    assert.match(said(long), /does not build.*longer than/);
    const none = await frames(env, {});
    assert.equal(none.isError, true);
    const unread = await frames(
      { ...env, fontFetch: async () => new Response("", { status: 404 }) },
      { script: LETTERED },
    );
    assert.match(said(unread), /does not build.*Cannot load/);
    assert.equal(jobs.length, 0);
  });

  it("says the diagnostic the renderer's engine gave, as a build here did", async () => {
    const { host, jobs } = renderer(
      () =>
        new ScriptRejectedError({
          code: "EVALUATION_ERROR",
          message: "Undefined variable: missing",
          line: 2,
          column: 13,
        }),
    );
    const wrong = await frames(
      { view, animation: host },
      {
        script: UNBUILDABLE,
      },
    );
    assert.equal(wrong.isError, true);
    assert.equal(
      said(wrong),
      "No frames were drawn: the script does not build (line 2, column 13): Undefined variable: missing.",
    );
    assert.equal(jobs.length, 1);
    // Whatever else came with it is not said.
    const dressed = Object.assign(
      new ScriptRejectedError({ code: "LIMIT_EXCEEDED", message: "too many" }),
      { stack: "at /srv/renderer.js", secret: "token" },
    );
    Object.assign(dressed.diagnostic, { usage: { secret: "token" } });
    const limited = await frames(
      { view, animation: renderer(() => dressed).host },
      { script: CUBE },
    );
    assert.equal(
      said(limited),
      "No frames were drawn: the script does not build: too many.",
    );
  });

  it("never builds here after a renderer failed, and says how to ask elsewhere", async () => {
    // (This script does not build: had it been built here after the 500,
    // the answer would be its diagnostic, as it was before the renderer's.)
    const fonts = pages();
    for (const script of [UNBUILDABLE, CUBE, LETTERED]) {
      const { host, jobs } = renderer(
        () => new Error("the animation service answered 500"),
      );
      const failed = await frames(
        { view, animation: host, fontFetch: fonts.fetch },
        { script },
      );
      assert.equal(failed.isError, true);
      assert.match(
        said(failed),
        /the renderer failed \(the animation service answered 500\)/,
      );
      assert.match(said(failed), /gave no reason/);
      assert.match(said(failed), /mulmo3d check scene\.shape --json/);
      assert.doesNotMatch(
        said(failed),
        /memory|does not build|Undefined variable|builds on this server/i,
      );
      assert.equal(jobs.length, 1);
    }
    // (Each font page once: a build after the failure would ask again.)
    assert.equal(new Set(fonts.asked).size, fonts.asked.length);
    // An error that only looks like a rejection is not read as one.
    const named = Object.assign(new Error("/srv/secret"), {
      name: "ScriptRejectedError",
      diagnostic: { code: "INTERNAL", message: "/srv/secret" },
    });
    const other = await frames(
      { view, animation: renderer(() => named).host },
      { script: CUBE },
    );
    assert.doesNotMatch(said(other), /does not build/);
  });

  it("does not build to ask about a renderer that was late, away or busy", async () => {
    // (Each would answer "does not build" had the script been built.)
    for (const [message, expected] of [
      ["the animation service did not answer in 150 s", /ran out of time/],
      ["the animation service answered 504", /could not be used/],
      ["the animation service answered 400", /did not accept the job/],
      ["the animation service answered 413", /larger than the renderer takes/],
    ] as const) {
      const { host } = renderer(() => new Error(message));
      const result = await frames(
        { view, animation: host },
        {
          script: UNBUILDABLE,
        },
      );
      assert.equal(result.isError, true);
      assert.match(said(result), expected, message);
      assert.doesNotMatch(said(result), /does not build/, message);
    }
    const { host } = renderer(() => new RendererBusyError(7));
    const busy = await frames(
      { view, animation: host },
      {
        script: UNBUILDABLE,
      },
    );
    assert.match(said(busy), /same call again in about 7 s, unchanged/);
    assert.equal(
      (busy.structuredContent?.error as { code: string }).code,
      "RENDERER_BUSY",
    );
  });
});

describe("render_frames of a scene with pictures", () => {
  it("is built here first, as before", async () => {
    const { host, jobs } = renderer();
    const env: McpEnv = {
      view,
      animation: host,
      textures: { "Earth.png": testPatternTexture(64) },
    };
    const wrong = await frames(env, { script: UNBUILDABLE });
    assert.match(said(wrong), /does not build \(line 2, column 13\)/);
    assert.equal(jobs.length, 0);
    const drawn = await frames(env, {
      script: 'texture "Earth.png"\nsphere',
    });
    assert.notEqual(drawn.isError, true, said(drawn));
    assert.ok(jobs[0]?.textures?.["Earth.png"]);
  });
});

describe("the preflight's own parts", () => {
  it("reads alone only with no picture and no model", () => {
    assert.equal(readAlone({}, undefined), true);
    assert.equal(readAlone({ "a.png": {} }, undefined), false);
    assert.equal(readAlone({}, { bytes: new Uint8Array(1), url: "" }), false);
  });

  it("reads a script without building it", async () => {
    const read = await readForRenderer(UNBUILDABLE);
    assert.equal(read.ok, true);
    assert.deepEqual(Object.keys(read.ok ? read.fonts : { no: 1 }), []);
    const broken = await readForRenderer("cube {");
    assert.equal(broken.ok, false);
  });

  it("keeps the renderer's bound on a job", () => {
    assert.equal(mostJobBytes(MOST_SCRIPT_BYTES), MOST_JOB_BYTES);
  });

  it("says what the renderer would turn away unread", () => {
    const most = mostJobBytes(MOST_SCRIPT_BYTES);
    const glyph = { ha: 1000, o: "m 0 0 l 9 9" };
    assert.equal(jobRefusal({ script: CUBE }, most), undefined);
    assert.equal(
      jobRefusal({ script: CUBE, fonts: { A: { 桜: glyph } } }, most),
      undefined,
    );
    assert.match(
      jobRefusal(
        { script: CUBE, glb: "A".repeat(MOST_GLB_BASE64 + 4) },
        most,
      ) ?? "",
      /uploaded model is too large/,
    );
    const faces = Object.fromEntries(
      Array.from({ length: MOST_JOB_FACES + 1 }, (_, at) => [`F${at}`, {}]),
    );
    assert.match(
      jobRefusal({ script: CUBE, fonts: faces }, most) ?? "",
      /7 font faces and the renderer takes 6/,
    );
    assert.match(
      jobRefusal(
        {
          script: CUBE,
          fonts: { A: { 桜: { ha: 1, o: "m".repeat(MOST_OUTLINE_LENGTH) } } },
        },
        most,
      ) ?? "",
      /outline of "桜" in A is longer/,
    );
    assert.match(
      jobRefusal({ script: CUBE, fonts: { A: { 桜: glyph } } }, 40) ?? "",
      /fewer different characters/,
    );
    // A model file and pictures, each within its own bound, past the job's
    // together; either alone, and both where they fit, are taken.
    const glb = "A".repeat(MOST_GLB_BASE64);
    const textures = {
      "texture.png": { rgba: "A".repeat(most - MOST_GLB_BASE64) },
    };
    assert.match(
      jobRefusal({ script: CUBE, glb, textures }, most) ?? "",
      /model file .* and the pictures are about .* MB as sent, .* cannot be drawn with them together/,
    );
    // (Files that fit, with lettering that does not fit beside them: said of
    // the lettering, which can be made less. A name with no picture is none.)
    const room = 200_000;
    const fitting = {
      "texture.png": { rgba: "A".repeat(most - MOST_GLB_BASE64 - room) },
      lost: null,
    };
    const long = { ha: 1, o: "m".repeat(MOST_OUTLINE_LENGTH - 1) };
    const letters = {
      A: Object.fromEntries(
        Array.from({ length: 4 }, (_, at) => [String(at), long]),
      ),
    };
    assert.equal(
      jobRefusal({ script: CUBE, glb, textures: fitting }, most),
      undefined,
    );
    assert.match(
      jobRefusal(
        { script: CUBE, glb, textures: fitting, fonts: letters },
        most,
      ) ?? "",
      /outlines of its lettering are about .* the model file .* and the pictures are about .* fewer different characters/,
    );
    assert.equal(
      jobRefusal({ script: CUBE, glb, textures: { lost: null } }, most),
      undefined,
    );
    // (To the byte the renderer counts: the job as it is written, with its
    // names, times and faces. Taken at that length, refused one under it.)
    const whole = {
      kind: "frames",
      script: CUBE + ' // "桜"',
      glb: "A".repeat(1000),
      textures: {
        "texture.png": { width: 1, height: 1, rgba: "AAAA" },
        lost: null,
      },
      fonts: { A: { 桜: glyph } },
      times: [0, 1.5],
      width: 512,
    };
    const length = new TextEncoder().encode(JSON.stringify(whole)).length;
    assert.equal(jobRefusal(whole, length), undefined);
    assert.ok(jobRefusal(whole, length - 1));
    // (A model file alone beside lettering is counted too; and with no
    // lettering to make less, none is spoken of.)
    const tight = MOST_GLB_BASE64 + 100_000;
    assert.match(
      jobRefusal({ script: CUBE, glb, fonts: letters }, tight) ?? "",
      /outlines of its lettering are about .* the model file .* is about .* fewer different characters/,
    );
    const wordy = jobRefusal(
      { script: CUBE + "\n" + "// x".repeat(40_000), glb },
      tight,
    );
    assert.match(
      wordy ?? "",
      /the script is about .* shorter script or smaller files/,
    );
    assert.doesNotMatch(wordy ?? "", /characters|font/);
    assert.equal(jobRefusal({ script: CUBE, glb }, most), undefined);
    assert.equal(jobRefusal({ script: CUBE, textures }, most), undefined);
    assert.equal(
      jobRefusal(
        {
          script: CUBE,
          glb: "A".repeat(1000),
          textures: { "texture.png": { rgba: "A".repeat(1000) }, lost: null },
        },
        most,
      ),
      undefined,
    );
  });

  it("tells a renderer's failures apart, and guesses at none", () => {
    const kind = (message: string) => rendererFailure(new Error(message)).kind;
    assert.equal(kind("the animation service answered 400"), "refused");
    assert.equal(kind("the animation service answered 413"), "refused");
    assert.equal(kind("the animation service did not answer in 150 s"), "late");
    assert.equal(kind("took more than 120 s"), "late");
    assert.equal(kind("the animation service answered 502"), "unreachable");
    assert.equal(kind("the animation service answered 401"), "unreachable");
    assert.equal(
      kind("the animation renderer answered with something else"),
      "unreachable",
    );
    assert.equal(kind("the animation service answered 500"), "failed");
    assert.equal(kind("no Chrome"), "failed");
    assert.equal(rendererFailure("a string").kind, "failed");
    for (const message of [
      "the animation service answered 500",
      "the animation service answered 413",
      "the animation service did not answer in 150 s",
    ])
      assert.doesNotMatch(
        rendererFailure(new Error(message)).words,
        /memory/i,
        message,
      );
  });
});
