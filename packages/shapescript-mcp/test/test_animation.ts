// render_frames and check_shapescript's animationReview: what is offered and
// refused without a browser, whose draft is read, what a renderer is handed,
// and the review's own geometry on an avatar made by hand. The browser itself
// is scripts/verify-animation.ts's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  CHECK_TOOL,
  FRAMES_TOOL,
  serve,
  serviceAnimationHost,
  shapeKind,
  type AnimationHost,
  type AnimationJob,
  type McpEnv,
  type ToolResult,
} from "../src/index";
import {
  astToThreeJS,
  overlayAnchorPoint,
  parseShapeScript,
  reviewOverlays,
  sceneInfoOf,
  seekPose,
} from "@gui-chat-plugin/shapescript";
import {
  busyOf,
  describeFrameOverlays,
  frameOverlays,
  fromWire,
  MOST_FRAME_TIME,
  MOST_RESULT_BYTES,
  rejectedOf,
  rejectionIn,
  RendererBusyError,
  retryAfterOf,
  type FrameOverlays,
  type WireResult,
} from "../src/animation";
import { createReviewer, entersBox, reviewTimes } from "../src/view/review";
import { hashed, saveDraft, type Site } from "@gui-chat-plugin/mcp-site";
import { database } from "../scripts/sqlite";

const ORIGIN = "https://shapes.example";
const CUBE = 'cube {\n    name "hurdle"\n}';
const view = async () => "<!doctype html>";

const SITE: Site = {
  name: "Mulmo3D",
  about: "3D models.",
  scope: "shapes:share",
  key: "ss",
  servers: [{ path: "/mcp", name: "Mulmo3D", about: "3D models." }],
  kinds: [shapeKind(view)],
  consent: {
    en: { ask: () => "", what: "", blocked: "" },
  },
};

/** A renderer that keeps what it was asked and answers with little. */
function fake(): { host: AnimationHost; jobs: AnimationJob[] } {
  const jobs: AnimationJob[] = [];
  return {
    jobs,
    host: async (job) => {
      jobs.push(job);
      if (job.kind === "frames")
        return {
          kind: "frames",
          png: new Uint8Array([137, 80, 78, 71]),
          duration: 2,
          frames: job.times.map((requested) => ({
            requested,
            time: Math.min(requested, 2),
            metrics: "near-black 2.1%",
          })),
        };
      const model = new THREE.Group();
      const reviewer = createReviewer(model, new THREE.PerspectiveCamera());
      reviewer.sample(0);
      return {
        kind: "review",
        review: reviewer.result({ duration: 0, ...job }),
      };
    },
  };
}

async function rpc(
  env: McpEnv,
  method: string,
  params: unknown,
  token?: string,
): Promise<unknown> {
  const answered = await serve(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
  );
  return ((await answered.json()) as { result: unknown }).result;
}
const call = (
  env: McpEnv,
  name: string,
  args: Record<string, unknown>,
  token?: string,
) =>
  rpc(
    env,
    "tools/call",
    { name, arguments: args },
    token,
  ) as Promise<ToolResult>;
const said = (result: ToolResult): string =>
  result.content.map((part) => ("text" in part ? part.text : "")).join("\n");

type Listed = {
  name: string;
  inputSchema: { properties: Record<string, unknown> };
};
const listed = async (env: McpEnv): Promise<Listed[]> =>
  ((await rpc(env, "tools/list", {})) as { tools: Listed[] }).tools;

describe("what is offered", () => {
  it("is neither tool nor option without a renderer", async () => {
    const env = { view };
    const tools = await listed(env);
    assert.ok(!tools.some((tool) => tool.name === FRAMES_TOOL));
    const check = tools.find((tool) => tool.name === CHECK_TOOL);
    assert.ok(check && !("animationReview" in check.inputSchema.properties));
    const refused = await call(env, CHECK_TOOL, {
      script: CUBE,
      animationReview: {},
    });
    assert.equal(refused.isError, true);
  });

  it("is both with one, and a plain check does not call it", async () => {
    const { host, jobs } = fake();
    const env = { view, animation: host };
    const tools = await listed(env);
    assert.ok(tools.some((tool) => tool.name === FRAMES_TOOL));
    const check = tools.find((tool) => tool.name === CHECK_TOOL);
    assert.ok(check && "animationReview" in check.inputSchema.properties);
    const plain = await call(env, CHECK_TOOL, { script: CUBE });
    assert.equal(jobs.length, 0);
    assert.equal(plain.structuredContent?.animationReview, undefined);
  });
});

describe("render_frames", () => {
  it("refuses bad times and sizes before the renderer is asked", async () => {
    const { host, jobs } = fake();
    const env = { view, animation: host };
    for (const args of [
      { times: [] },
      { times: [0, 1, 2, 3, 4, 5, 6] },
      { times: [-1] },
      { times: [MOST_FRAME_TIME + 1] },
      { times: ["1"] },
      { times: [0, 1], width: 513 },
      { times: [0], width: 1281 },
      { times: [0], height: 63 },
      { times: [0], width: 100.5 },
      { times: [0], draft: "abcdefghijkl" },
    ]) {
      const result = await call(env, FRAMES_TOOL, { script: CUBE, ...args });
      assert.equal(result.isError, true, JSON.stringify(args));
    }
    const broken = await call(env, FRAMES_TOOL, {
      script: "cube {",
      times: [0],
    });
    assert.equal(broken.isError, true);
    assert.equal(jobs.length, 0);
  });

  it("hands the script over in time order and answers one picture", async () => {
    const { host, jobs } = fake();
    const result = await call({ view, animation: host }, FRAMES_TOOL, {
      script: CUBE,
      times: [5, 0, 1],
    });
    // (As it crosses to a renderer: the server's maps have no prototype.)
    assert.deepEqual(JSON.parse(JSON.stringify(jobs[0])), {
      kind: "frames",
      script: CUBE,
      textures: {},
      times: [0, 1, 5],
      width: 512,
      height: 384,
    });
    assert.equal(
      result.content.filter((part) => part.type === "image").length,
      1,
    );
    assert.match(said(result), /near-black 2.1%/);
    assert.match(said(result), /3\) t = 2\.00 s \(asked 5 s/);
  });

  it("takes the latest time the engine plays, and no later", async () => {
    assert.equal(MOST_FRAME_TIME, 300);
    const { host, jobs } = fake();
    const env = { view, animation: host };
    const last = await call(env, FRAMES_TOOL, {
      script: CUBE,
      times: [MOST_FRAME_TIME],
    });
    assert.notEqual(last.isError, true);
    assert.deepEqual(JSON.parse(JSON.stringify(jobs[0])).times, [
      MOST_FRAME_TIME,
    ]);
    const past = await call(env, FRAMES_TOOL, {
      script: CUBE,
      times: [MOST_FRAME_TIME + 0.001],
    });
    assert.equal(past.isError, true);
    assert.equal(jobs.length, 1);
  });

  it("says when the renderer failed", async () => {
    const env = {
      view,
      animation: async () => {
        throw new Error("no Chrome");
      },
    };
    const frames = await call(env, FRAMES_TOOL, { script: CUBE, times: [0] });
    assert.equal(frames.isError, true);
    const checked = await call(env, CHECK_TOOL, {
      script: CUBE,
      animationReview: {},
    });
    assert.match(said(checked), /NOT reviewed/);
    assert.deepEqual(checked.structuredContent?.animationReview, {
      status: "failed",
    });
  });

  it("takes one time up to 1280 a side, and several only to 512", async () => {
    const { host, jobs } = fake();
    const env = { view, animation: host };
    const large = await call(env, FRAMES_TOOL, {
      script: CUBE,
      times: [1],
      width: 1280,
      height: 720,
    });
    assert.notEqual(large.isError, true, said(large));
    const [job] = jobs;
    assert.deepEqual([job?.width, job?.height], [1280, 720]);
    for (const args of [
      { times: [1], width: 1281 },
      { times: [1], height: 1281 },
      { times: [0, 1], width: 513 },
      { times: [0, 1], width: 1280, height: 720 },
      // (The same time twice is still two tiles.)
      { times: [1, 1], height: 720 },
    ]) {
      const refused = await call(env, FRAMES_TOOL, { script: CUBE, ...args });
      assert.equal(refused.isError, true, JSON.stringify(args));
    }
    const two = await call(env, FRAMES_TOOL, {
      script: CUBE,
      times: [0, 1],
      width: 1280,
    });
    assert.match(said(two), /from 64 to 512 for 2 times \(up to 1280 for a/);
    assert.equal(jobs.length, 1);
    // What a host is told the tool takes says the same.
    const tool = (await listed(env)).find((one) => one.name === FRAMES_TOOL);
    const width = tool?.inputSchema.properties.width as {
      maximum: number;
      description: string;
    };
    assert.equal(width.maximum, 1280);
    assert.match(width.description, /512 with two or more times, 1280 with/);
    // A review's view is not a single frame: it keeps its bound.
    const review = await call(env, CHECK_TOOL, {
      script: CUBE,
      animationReview: { width: 1280, height: 720 },
    });
    assert.equal(review.isError, true);
  });

  it("says a busy renderer is busy, when to return, and blames no script", async () => {
    let asked = 0;
    const env = {
      view,
      animation: async () => {
        asked++;
        throw new RendererBusyError(12);
      },
    };
    const frames = await call(env, FRAMES_TOOL, { script: CUBE, times: [0] });
    assert.equal(frames.isError, true);
    assert.match(said(frames), /renderer is busy/);
    assert.match(said(frames), /same call again in about 12 s, unchanged/);
    assert.doesNotMatch(said(frames), /renderer failed/);
    assert.deepEqual(frames.structuredContent, {
      error: {
        code: "RENDERER_BUSY",
        message: "The renderer is busy: the same call may be made again.",
        retryAfterSeconds: 12,
      },
    });
    // (It is asked once: a full renderer is not asked again in the same call.)
    assert.equal(asked, 1);
    const checked = await call(env, CHECK_TOOL, {
      script: CUBE,
      animationReview: {},
    });
    assert.notEqual(checked.isError, true);
    assert.match(said(checked), /NOT reviewed: the renderer is busy/);
    assert.deepEqual(checked.structuredContent?.animationReview, {
      status: "busy",
      retryAfterSeconds: 12,
    });
  });

  it("reads a draft for its owner alone, and publishes nothing", async () => {
    const db = database();
    const at = new Date().toISOString();
    const tokens: Record<string, string> = {};
    for (const [index, id] of [
      "owner00000000001",
      "other00000000001",
    ].entries()) {
      db.raw
        .prepare(
          "INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(id, id, id, id, at, at);
      tokens[id] = `sso_${String(index + 1).repeat(48)}`;
      db.raw
        .prepare(
          "INSERT INTO oauth_tokens (token_hash, client_id, user_id, resource, expires_at, created_at) VALUES (?, 'c', ?, ?, ?, ?)",
        )
        .run(
          await hashed(tokens[id] as string),
          id,
          `${ORIGIN}/mcp`,
          4_000_000_000,
          at,
        );
    }
    const { host, jobs } = fake();
    const env: McpEnv = {
      view,
      animation: host,
      site: SITE,
      db,
      xClientId: "x",
    };
    const draft = await saveDraft(
      db,
      { id: "owner00000000001" } as Parameters<typeof saveDraft>[1],
      SITE.kinds[0] as Site["kinds"][number],
      "Mine",
      CUBE,
    );
    assert.ok(draft);
    const args = { draft, times: [0] };
    const nobody = await call(env, FRAMES_TOOL, args);
    assert.equal(nobody.isError, true);
    assert.ok(nobody._meta?.["mcp/www_authenticate"]);
    const other = await call(env, FRAMES_TOOL, args, tokens.other00000000001);
    assert.match(said(other), /another account/);
    assert.equal(jobs.length, 0);
    const owner = await call(env, FRAMES_TOOL, args, tokens.owner00000000001);
    assert.equal(owner.isError, undefined, said(owner));
    assert.equal(jobs[0]?.script, CUBE);
    assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM works").get()?.n, 0);
  });
});

describe("render_frames and a script's overlays", () => {
  const FACE = Object.fromEntries(
    [..."ABCD"].map((char) => [
      char,
      { ha: 1000, o: "m 100 0 l 900 0 l 900 800 l 100 800" },
    ]),
  );
  const TITLE = `overlay {\ntext "ABCD"\nfont "Noto Sans JP"\nweight 700\n`;
  /** A cube that travels right, a title, a second title that lands on it at
   *  2 s, one that hangs off the left edge, and a label on the cube. */
  const SCRIPT =
    `animate {\nkey 0 position 0 0 0\nkey 4 position 4 0 0\ncube {\nname "crate"\n}\n}\n` +
    `${TITLE}y 0.5\n}\n` +
    `${TITLE}y 0.51\nstart 2\n}\n` +
    `${TITLE}x 0\nalign right\nsize 100\nend 1\n}\n` +
    `${TITLE}anchor "crate"\noffset 0 300\n}\n` +
    `overlay {\nshape rect\nwidth 4000\nheight 200\n}`;
  /** What the page does at a time, without its WebGL: `Stage.overlays`. */
  const read = (
    time: number,
    behind = false,
    script = SCRIPT,
  ): FrameOverlays => {
    const model = astToThreeJS(parseShapeScript(script), {
      fonts: { "Noto Sans JP 700": FACE },
    });
    const overlays = sceneInfoOf(model).overlays ?? [];
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
    camera.position.set(2, 0, behind ? -10 : 10);
    seekPose(model, time);
    const anchors = overlays.map((one) =>
      one.anchor === undefined
        ? undefined
        : overlayAnchorPoint(model, one.anchor, camera, 1920),
    );
    return frameOverlays({
      overlays,
      time,
      width: 1920,
      anchors,
      review: reviewOverlays(overlays, time, 1920, anchors),
    });
  };

  it("names the text that leaves the frame, by how much, at its time", () => {
    const opening = read(0);
    assert.deepEqual([opening.width, opening.height], [1920, 1080]);
    // (The second title is not due yet.)
    assert.equal(opening.shown, 4);
    assert.deepEqual(opening.collisions, []);
    assert.deepEqual(opening.unanchored, []);
    assert.equal(opening.outOfFrame.length, 1);
    const [off] = opening.outOfFrame;
    assert.ok(off);
    assert.deepEqual([off.overlay, off.text], [3, "ABCD"]);
    assert.ok(off.past[0] > 50 && off.past[2] === 0);
    assert.match(
      describeFrameOverlays(opening),
      /^overlay 3 "ABCD" is out of the frame \(\d+ px past the left\)$/,
    );
    // Gone at its `end`: nothing to say of it, nor of the plate off both sides.
    assert.deepEqual(read(1.5).outOfFrame, []);
    assert.equal(describeFrameOverlays(read(1.5)), "");
  });

  it("names texts that overlap once both are drawn", () => {
    assert.deepEqual(read(1.5).collisions, []);
    const { collisions } = read(2);
    assert.deepEqual(
      collisions.map((one) => one.overlays),
      [[1, 2]],
    );
    assert.deepEqual(collisions[0]?.texts, ["ABCD", "ABCD"]);
    assert.match(
      describeFrameOverlays(read(2)),
      /overlays 1 "ABCD" and 2 "ABCD" overlap by \d+×\d+ px/,
    );
  });

  it("follows an anchored label, and says when its part is not seen", () => {
    // A label on a crate that crosses the frame behind a title: clear of it
    // at both ends, and over it while the crate passes the middle.
    const crossing =
      `animate {\nkey 0 position -2 0 0\nkey 4 position 6 0 0\ncube {\nname "crate"\n}\n}\n` +
      `${TITLE}y 0.5\n}\n` +
      `${TITLE}anchor "crate"\n}`;
    const hits = (time: number) =>
      read(time, false, crossing).collisions.map((one) => one.overlays);
    assert.deepEqual([hits(0), hits(2), hits(4)], [[], [[1, 2]], []]);
    assert.deepEqual(read(2, false, crossing).unanchored, []);
    const lost = read(0, true);
    assert.deepEqual(lost.unanchored, [{ overlay: 4, anchor: "crate" }]);
    assert.equal(lost.shown, 3);
    assert.match(
      describeFrameOverlays(lost),
      /overlay 4 is not drawn: its anchor "crate" is behind the camera/,
    );
  });

  it("is said by the tool, and left out by a renderer from before it", async () => {
    const seen = [read(0), read(1.5)];
    const env = {
      view,
      animation: (async (job) => ({
        kind: "frames",
        png: new Uint8Array([137, 80, 78, 71]),
        duration: 4,
        frames: (job.kind === "frames" ? job.times : []).map(
          (requested, index) => ({
            requested,
            time: requested,
            ...(seen[index] ? { overlays: seen[index] } : {}),
          }),
        ),
      })) as AnimationHost,
    };
    const result = await call(env, FRAMES_TOOL, {
      script: CUBE,
      times: [0, 1.5],
    });
    assert.match(
      said(result),
      /1\) t = 0\.00 s OVERLAY WARNING: overlay 3 "ABCD" is out of the frame/,
    );
    assert.doesNotMatch(said(result), /2\) t = 1\.50 s OVERLAY WARNING/);
    assert.match(said(result), /read at each time in a 1920×1080 frame/);
    const frames = result.structuredContent?.frames as {
      overlays?: FrameOverlays;
    }[];
    assert.deepEqual(frames[0]?.overlays, seen[0]);
    // All clear is said too; and nothing at all of a script with no overlay.
    seen[0] = seen[1] as FrameOverlays;
    const clear = await call(env, FRAMES_TOOL, { script: CUBE, times: [0] });
    assert.match(said(clear), /no text leaves the frame or overlaps/);
    assert.doesNotMatch(said(clear), /OVERLAY WARNING/);
    const { host } = fake();
    const old = await call({ view, animation: host }, FRAMES_TOOL, {
      script: CUBE,
      times: [0],
    });
    assert.doesNotMatch(said(old), /[Oo]verlay/);
    // Its answer still says what was checked: the exposure, from its metrics
    // (2.1% near black is no warning), and not the sheet, which is no PNG.
    assert.doesNotMatch(said(old), /Automatic warnings/);
    assert.deepEqual(old.structuredContent, {
      duration: 2,
      frames: [{ requested: 0, time: 0, metrics: "near-black 2.1%" }],
      warnings: [],
      warningsChecked: ["exposure"],
    });
  });

  it("is said beside an exposure warning of the same frame", async () => {
    const overlays = read(0);
    const result = await call(
      {
        view,
        animation: (async (job) => ({
          kind: "frames",
          png: new Uint8Array([137, 80, 78, 71]),
          duration: 4,
          frames: (job.kind === "frames" ? job.times : []).map(
            (requested, index) => ({
              requested,
              time: requested,
              metrics: index ? "near-black 2.1%" : "near-black 95.0%",
              ...(index ? {} : { overlays }),
            }),
          ),
        })) as AnimationHost,
      },
      FRAMES_TOOL,
      { script: CUBE, times: [0, 1.5] },
    );
    // Each in its own place: the overlay's in the frame's line, the exposure's
    // after them all.
    assert.match(
      said(result),
      /1\) t = 0\.00 s \(near-black 95\.0%\) OVERLAY WARNING: overlay 3 "ABCD" is out of the frame/,
    );
    assert.doesNotMatch(said(result), /2\) t = 1\.50 s[^;]*WARNING/);
    assert.match(
      said(result),
      /Automatic warnings \(advisory[^)]*\): t = 0\.00 s \(frame 1\) is almost all dark \(near-black 95\.0%\)/,
    );
    const answered = result.structuredContent as {
      frames: { overlays?: FrameOverlays }[];
      warnings: { kind: string; frames: number[]; times: number[] }[];
      warningsChecked: string[];
    };
    assert.deepEqual(answered.frames[0]?.overlays, overlays);
    assert.equal("overlays" in (answered.frames[1] ?? {}), false);
    // The exposure warning is the only one there: an overlay's is its frame's.
    assert.deepEqual(
      answered.warnings.map(({ kind, frames, times }) => ({
        kind,
        frames,
        times,
      })),
      [{ kind: "dark", frames: [1], times: [0] }],
    );
    assert.deepEqual(answered.warningsChecked, ["exposure"]);
  });
});

describe("a renderer that is another service", () => {
  it("is POSTed the job and answers with base64", async () => {
    const host = serviceAnimationHost({
      fetch: async (request) => {
        const job = (await request.json()) as AnimationJob;
        assert.equal(job.kind, "frames");
        return Response.json({
          kind: "frames",
          png: btoa("abc"),
          frames: [],
          duration: 0,
        });
      },
    });
    const result = await host({
      kind: "frames",
      script: CUBE,
      times: [0],
      width: 64,
      height: 64,
    });
    assert.ok(result.kind === "frames");
    assert.deepEqual([...result.png], [97, 98, 99]);
  });

  const JOB: AnimationJob = {
    kind: "frames",
    script: CUBE,
    times: [0],
    width: 64,
    height: 64,
  };
  const answering = (
    answer: () => Response,
    options: { mostBytes?: number } = {},
  ) => serviceAnimationHost({ fetch: async () => answer() }, options);
  const busyAfter = async (answer: () => Response): Promise<number> => {
    let seconds = -1;
    await assert.rejects(answering(answer)(JOB), (cause) => {
      seconds = busyOf(cause)?.retryAfter ?? -1;
      return true;
    });
    return seconds;
  };

  it("reads a full service as busy, with the wait it names or one of its own", async () => {
    const named = () =>
      new Response('{"error":"busy"}', {
        status: 503,
        headers: { "retry-after": "9" },
      });
    assert.equal(await busyAfter(named), 9);
    // A platform in front of the renderer (no instance free) names none.
    assert.equal(await busyAfter(() => new Response("", { status: 429 })), 15);
    assert.equal(
      await busyAfter(
        () =>
          new Response(null, {
            status: 503,
            headers: { "retry-after": "86400" },
          }),
      ),
      120,
    );
    // Any other refusal is a failure, and is not asked again as if busy.
    await assert.rejects(
      answering(() => new Response("no", { status: 500 }))(JOB),
      (cause) => {
        assert.equal(busyOf(cause), undefined);
        assert.match(String(cause), /answered 500/);
        return true;
      },
    );
  });

  it("reads a 422 as the script's rejection, and only a diagnostic as one", async () => {
    const diagnostic = {
      code: "PARSE_ERROR",
      message: "Unexpected token",
      line: 3,
      column: 1,
    };
    const answered = (body: unknown, status = 422) =>
      answering(() => Response.json(body, { status }))(JOB);
    await assert.rejects(
      answered({
        error: "script",
        diagnostic: { ...diagnostic, usage: { a: 1 }, related: [diagnostic] },
        png: "AAAA",
      }),
      (cause) => {
        assert.deepEqual(rejectedOf(cause), diagnostic);
        assert.equal(busyOf(cause), undefined);
        return true;
      },
    );
    // Anything else at 422, and a diagnostic at another status, is a failure
    // that says its status alone.
    for (const [body, status] of [
      [{ error: "script" }, 422],
      [
        { error: "script", diagnostic: { code: "INTERNAL", message: "x" } },
        422,
      ],
      [
        { error: "script", diagnostic: { code: "PARSE_ERROR", message: 1 } },
        422,
      ],
      [{ error: "other", diagnostic }, 422],
      ["no", 422],
      [{ error: "script", diagnostic }, 500],
    ] as const)
      await assert.rejects(answered(body, status), (cause) => {
        assert.equal(rejectedOf(cause), undefined);
        assert.equal(
          String(cause),
          `Error: the animation service answered ${status}`,
        );
        return true;
      });
    // A place that is no place is left out; the message is kept.
    assert.deepEqual(rejectionIn({ ...diagnostic, line: -1, column: 4 }), {
      code: "PARSE_ERROR",
      message: "Unexpected token",
    });
    // A page's answer (`fromWire`) is read the same way.
    assert.throws(
      () => fromWire({ kind: "rejected", diagnostic } as unknown as WireResult),
      (cause) => {
        assert.deepEqual(rejectedOf(cause), diagnostic);
        return true;
      },
    );
    assert.throws(
      () =>
        fromWire({ kind: "rejected", diagnostic: {} } as unknown as WireResult),
      /answered with something else/,
    );
  });

  it("reads Retry-After as seconds or a date, within bounds", () => {
    assert.equal(retryAfterOf("7"), 7);
    assert.equal(retryAfterOf("0"), 1);
    assert.equal(retryAfterOf("99999"), 120);
    assert.equal(retryAfterOf(null), undefined);
    assert.equal(retryAfterOf("soon"), undefined);
    const now = Date.parse("2026-01-01T00:00:00Z");
    assert.equal(retryAfterOf("Thu, 01 Jan 2026 00:00:30 GMT", now), 30);
    assert.equal(new RendererBusyError(Number.NaN).retryAfter, 15);
  });

  it("reads no more of an answer than a sheet can be", async () => {
    // (The largest sheets, a PNG that did not compress, in base64.)
    assert.ok(MOST_RESULT_BYTES > (1280 * 1300 * 4 * 4) / 3);
    assert.ok(MOST_RESULT_BYTES > (1536 * 1064 * 4 * 4) / 3);
    const long = JSON.stringify({
      kind: "frames",
      png: btoa("a".repeat(300)),
      frames: [],
      duration: 0,
    });
    const options = { mostBytes: 200 };
    // Said to be long, and long without saying so.
    const declared = () =>
      new Response(long, {
        headers: { "content-length": String(long.length) },
      });
    const streamed = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(long));
            controller.close();
          },
        }),
      );
    for (const answer of [declared, streamed])
      await assert.rejects(
        answering(answer, options)(JOB),
        /more than is read/,
      );
    const whole = await answering(declared, { mostBytes: 2_000 })(JOB);
    assert.equal(whole.kind, "frames");
    await assert.rejects(
      answering(() => new Response("<html>"))(JOB),
      /something else/,
    );
  });

  it("waits only so long, and gives up when its asker does", async () => {
    // AbortSignal.timeout's timer is unref'd, so a service that only listens
    // leaves nothing to keep Node alive: 22.19 then cancels the test and its
    // suite instead of failing it. The guard is a referenced timer that holds
    // the loop open, and says so in its own words if no abort ever comes.
    const GUARD_MS = 5_000;
    let asked = 0;
    let guarded = 0;
    const never = {
      fetch: (request: Request) =>
        new Promise<Response>((_, reject) => {
          asked++;
          const { signal } = request;
          if (signal.aborted) return reject(signal.reason);
          const left = () => {
            clearTimeout(guard);
            guarded--;
            reject(signal.reason);
          };
          const guard = setTimeout(() => {
            signal.removeEventListener("abort", left);
            guarded--;
            reject(
              new Error(`the mock service was not aborted in ${GUARD_MS} ms`),
            );
          }, GUARD_MS);
          guarded++;
          signal.addEventListener("abort", left, { once: true });
        }),
    };
    await assert.rejects(
      serviceAnimationHost(never, { timeoutMs: 20 })(JOB),
      /did not answer in/,
    );
    // (The abort cleared its guard: none is left to hold the run open.)
    assert.equal(guarded, 0);
    const asker = new AbortController();
    const waiting = serviceAnimationHost(never)(JOB, { signal: asker.signal });
    asker.abort(new Error("the caller left"));
    await assert.rejects(waiting, /the caller left/);
    assert.equal(guarded, 0);
    assert.equal(asked, 2);
  });
});

/** A camera 5 back from the origin, and an "avatar" that is one small shoe on
 *  a foot bone, standing on y = 0. */
function scene() {
  const model = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0.5, 5);
  const avatar = new THREE.Group();
  avatar.userData.shapescriptVrm = "Ani.vrm";
  const geometry = new THREE.BoxGeometry(0.1, 0.1, 0.1).translate(0, 0.05, 0);
  const count = geometry.getAttribute("position").count;
  geometry.setAttribute(
    "skinIndex",
    new THREE.Uint16BufferAttribute(new Array(count * 4).fill(0), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new THREE.Float32BufferAttribute(
      Array.from({ length: count * 4 }, (_, k) => (k % 4 ? 0 : 1)),
      4,
    ),
  );
  const shoe = new THREE.SkinnedMesh(geometry);
  const foot = new THREE.Bone();
  foot.userData.shapescriptVrmBone = "leftFoot";
  shoe.add(foot);
  avatar.add(shoe);
  model.add(avatar);
  model.updateMatrixWorld(true);
  shoe.bind(new THREE.Skeleton([foot]));
  const box = (name: string, size: number[], at: number[]) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size));
    mesh.name = name;
    mesh.position.fromArray(at);
    model.add(mesh);
    return mesh;
  };
  /** Reviews the shoe at each place in turn. */
  const review = (places: [number, number][]) => {
    const reviewer = createReviewer(model, camera);
    places.forEach(([x, y], time) => {
      foot.position.set(x, y, 0);
      reviewer.sample(time);
    });
    return reviewer.result({
      duration: places.length - 1,
      width: 64,
      height: 64,
    });
  };
  return { model, box, review };
}

describe("the review", () => {
  it("samples both ends, within its bound", () => {
    assert.deepEqual(reviewTimes(0), [0]);
    assert.equal(reviewTimes(1).length, 31);
    assert.equal(reviewTimes(1).at(-1), 1);
    assert.equal(reviewTimes(120).length, 240);
  });

  it("finds nothing where there is nothing", () => {
    const { box, review } = scene();
    box("low", [0.2, 0.2, 0.2], [1, 0.1, 0]);
    const clear = review([
      [0, 0],
      [0.3, 0],
    ]);
    assert.equal(clear.cameraCoverage.fullyVisible, true);
    assert.deepEqual(clear.feet.contacts, []);
  });

  it("finds a shoe in a named box, and one below the floor", () => {
    const { box, review } = scene();
    box("hurdle", [0.2, 0.2, 0.2], [0.5, 0.1, 0]);
    const hit = review([
      [0.2, 0],
      [0.5, 0.1],
      [0.8, -0.2],
    ]);
    assert.deepEqual(
      hit.feet.contacts.map((one) => one.against),
      ["hurdle", "floor"],
    );
    assert.ok((hit.feet.contacts[1]?.maxDepth ?? 0) > 0.19);
    assert.equal(hit.warnings.length >= 2, true);
  });

  it("says how high a shoe cleared a box, and rests on one freely", () => {
    const { box, review } = scene();
    box("step", [0.4, 0.2, 0.4], [0, 0.1, 0]);
    const over = review([[0, 0.5]]);
    assert.ok(Math.abs((over.feet.hurdles[0]?.minClearance ?? 0) - 0.3) < 1e-6);
    assert.deepEqual(review([[0, 0.195]]).feet.contacts, []);
  });

  it("finds a thin bar passed through between samples, not a jump cut", () => {
    const { box, review } = scene();
    box("bar", [0.01, 0.2, 0.4], [0, 0.1, 0]);
    const through = review([
      [-0.2, 0.05],
      [0.2, 0.05],
    ]);
    assert.equal(through.feet.contacts[0]?.against, "bar");
    const restarted = review([
      [1, 0.05],
      [-1, 0.05],
    ]);
    assert.deepEqual(restarted.feet.contacts, []);
  });

  it("finds an avatar out of frame, and says where", () => {
    const out = scene().review([
      [0, 0],
      [9, 0],
    ]);
    assert.equal(out.cameraCoverage.fullyVisible, false);
    assert.deepEqual(out.cameraCoverage.avatars[0]?.edges, ["right"]);
    assert.equal(out.cameraCoverage.avatars[0]?.firstTime, 1);
  });

  it("never reads a model it cannot review as clear", () => {
    const model = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry());
    ball.name = "ball";
    model.add(ball);
    const reviewer = createReviewer(model, new THREE.PerspectiveCamera());
    reviewer.sample(0);
    const none = reviewer.result({ duration: 0, width: 64, height: 64 });
    assert.equal(none.cameraCoverage.status, "not-checked");
    assert.equal(none.cameraCoverage.fullyVisible, null);
    assert.equal(none.feet.status, "not-checked");
    assert.deepEqual(none.feet.notChecked, ["ball"]);
  });

  it("enters a box only through its inside", () => {
    const half = new THREE.Vector3(1, 1, 1);
    const at = (x: number, y: number) => new THREE.Vector3(x, y, 0);
    assert.ok(entersBox(at(-2, 0), at(2, 0), half));
    assert.ok(!entersBox(at(-2, 2), at(2, 2), half));
    assert.ok(!entersBox(at(-3, 0), at(-2, 0), half));
  });
});
