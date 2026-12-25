// The private HTTP renderer (scripts/renderService.ts), with a fake browser:
// it speaks serviceAnimationHost's protocol, and refuses everything else.

import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { renderService, strongToken } from "../scripts/renderService";
import {
  busyOf,
  MOST_REJECTION_MESSAGE,
  rejectedOf,
  RendererBusyError,
  ScriptRejectedError,
  serviceAnimationHost,
  type AnimationHost,
  type AnimationJob,
} from "../src/animation";

const TOKEN = "0123456789abcdefghijklmnopqrstuv";
const JOB: AnimationJob = {
  kind: "frames",
  script: "cube",
  times: [0],
  width: 64,
  height: 64,
};
const MOST = 2_000;

const jobs: AnimationJob[] = [];
let failure: Error | undefined;
/** Where set, a job is held by it (and told of its asker's signal). */
let hold: ((signal: AbortSignal | undefined) => Promise<void>) | undefined;
const host: AnimationHost = async (job, options) => {
  if (failure) throw failure;
  if (hold) await hold(options?.signal);
  jobs.push(job);
  return {
    kind: "frames",
    png: new Uint8Array([97, 98, 99]),
    frames: [],
    duration: 0,
  };
};
const server = renderService({ token: TOKEN, host, mostBytes: MOST, log() {} });
let base = "";

before(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const post = (
  body: string,
  { path = "", method = "POST", token = TOKEN, type = "application/json" } = {},
): Promise<Response> =>
  fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": type },
    ...(method === "GET" ? {} : { body }),
  });

describe("the private renderer", () => {
  it("answers serviceAnimationHost, png and all", async () => {
    const remote = serviceAnimationHost({
      fetch: async (request) =>
        fetch(base, {
          method: request.method,
          headers: {
            authorization: `Bearer ${TOKEN}`,
            "content-type": "application/json",
          },
          body: await request.text(),
        }),
    });
    const result = await remote(JOB);
    assert.ok(result.kind === "frames");
    assert.deepEqual([...result.png], [97, 98, 99]);
    assert.deepEqual(jobs.at(-1), JOB);
  });

  it("wants its token, one path and POST", async () => {
    const body = JSON.stringify(JOB);
    const count = jobs.length;
    assert.equal((await post(body, { token: `${TOKEN}x` })).status, 401);
    assert.equal((await fetch(base, { method: "POST", body })).status, 401);
    assert.equal((await post(body, { path: "other" })).status, 404);
    assert.equal((await post(body, { path: "?a=1" })).status, 404);
    assert.equal((await post(body, { method: "GET" })).status, 405);
    assert.equal((await post(body, { type: "text/plain" })).status, 415);
    assert.equal(jobs.length, count);
  });

  it("takes only a whole and valid job", async () => {
    const bad: unknown[] = [
      null,
      [],
      { ...JOB, url: "https://example.com/" },
      { ...JOB, kind: "other" },
      { ...JOB, kind: "review" },
      { ...JOB, script: "" },
      { ...JOB, script: 1 },
      { ...JOB, width: 4096 },
      { ...JOB, width: undefined },
      { ...JOB, times: [] },
      { ...JOB, times: [301] },
      { ...JOB, textures: [] },
      { ...JOB, textures: { a: "https://example.com/a.png" } },
    ];
    const count = jobs.length;
    for (const job of bad)
      assert.equal(
        (await post(JSON.stringify(job))).status,
        400,
        JSON.stringify(job),
      );
    assert.equal((await post("{")).status, 400);
    assert.equal(jobs.length, count);
  });

  it("bounds a body, declared or chunked", async () => {
    assert.equal((await post("x".repeat(MOST + 1))).status, 413);
    const status = await new Promise<number>((done, fail) => {
      const sent = httpRequest(
        base,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${TOKEN}`,
            "content-type": "application/json",
          },
        },
        (answered) => {
          answered.resume();
          done(answered.statusCode ?? 0);
        },
      );
      sent.on("error", fail);
      // (No content-length, and never ended: it is answered all the same.)
      sent.write("x".repeat(MOST));
      sent.write("x");
    });
    assert.equal(status, 413);
  });

  it("says nothing of why a render failed", async () => {
    try {
      failure = new Error("/private/path: secret");
      const failed = await post(JSON.stringify(JOB));
      assert.equal(failed.status, 500);
      assert.deepEqual(await failed.json(), { error: "render failed" });
    } finally {
      failure = undefined;
    }
  });

  it("says what the engine refused of a script (422), and only that", async () => {
    try {
      failure = Object.assign(
        new ScriptRejectedError({
          code: "EVALUATION_ERROR",
          message: "Undefined variable: missing",
          line: 2,
          column: 13,
        }),
        { stack: "at /private/path" },
      );
      Object.assign((failure as ScriptRejectedError).diagnostic, {
        usage: { triangles: 1 },
        textures: "AAAA",
      });
      const refused = await post(JSON.stringify(JOB));
      assert.equal(refused.status, 422);
      assert.deepEqual(await refused.json(), {
        error: "script",
        diagnostic: {
          code: "EVALUATION_ERROR",
          message: "Undefined variable: missing",
          line: 2,
          column: 13,
        },
      });
      // And through the client the site uses, the diagnostic is still there.
      const remote = serviceAnimationHost({
        fetch: async (request) =>
          fetch(base, {
            method: request.method,
            headers: {
              authorization: `Bearer ${TOKEN}`,
              "content-type": "application/json",
            },
            body: await request.text(),
          }),
      });
      await assert.rejects(remote(JOB), (cause) => {
        assert.deepEqual(rejectedOf(cause), {
          code: "EVALUATION_ERROR",
          message: "Undefined variable: missing",
          line: 2,
          column: 13,
        });
        assert.equal(busyOf(cause), undefined);
        return true;
      });
      // A long message is cut, and what is no diagnostic stays a 500.
      failure = new ScriptRejectedError({
        code: "PARSE_ERROR",
        message: "x".repeat(MOST_REJECTION_MESSAGE * 3),
      });
      const long = (await (await post(JSON.stringify(JOB))).json()) as {
        diagnostic: { message: string };
      };
      assert.equal(long.diagnostic.message.length, MOST_REJECTION_MESSAGE);
      failure = Object.assign(new Error("/private/path: secret"), {
        name: "ScriptRejectedError",
        diagnostic: { code: "INTERNAL", message: "/private/path: secret" },
      });
      const other = await post(JSON.stringify(JOB));
      assert.equal(other.status, 500);
      assert.deepEqual(await other.json(), { error: "render failed" });
    } finally {
      failure = undefined;
    }
  });

  it("says when to return where it had no room, header and body", async () => {
    try {
      failure = new RendererBusyError(7);
      const busy = await post(JSON.stringify(JOB));
      assert.equal(busy.status, 503);
      assert.equal(busy.headers.get("retry-after"), "7");
      assert.deepEqual(await busy.json(), { error: "busy", retryAfter: 7 });
      // And through the client the site uses, the hint is still there.
      const remote = serviceAnimationHost({
        fetch: async (request) =>
          fetch(base, {
            method: request.method,
            headers: {
              authorization: `Bearer ${TOKEN}`,
              "content-type": "application/json",
            },
            body: await request.text(),
          }),
      });
      await assert.rejects(remote(JOB), (cause) => {
        assert.equal(busyOf(cause)?.retryAfter, 7);
        return true;
      });
    } finally {
      failure = undefined;
    }
  });

  it("takes one frame up to 1280 a side, and several only to 512", async () => {
    const count = jobs.length;
    const one = { ...JOB, width: 1280, height: 720 };
    assert.equal((await post(JSON.stringify(one))).status, 200);
    assert.deepEqual(jobs.at(-1), one);
    for (const job of [
      { ...one, width: 1281 },
      { ...one, times: [0, 1] },
      { ...one, times: [0, 0] },
      { kind: "review", script: "cube", width: 1280, height: 720 },
    ])
      assert.equal(
        (await post(JSON.stringify(job))).status,
        400,
        JSON.stringify(job),
      );
    assert.equal(jobs.length, count + 1);
  });

  it("gives a job up when whoever asked has gone", async () => {
    let entered: () => void = () => {};
    const began = new Promise<void>((done) => {
      entered = done;
    });
    let release: () => void = () => {};
    const count = jobs.length;
    try {
      const aborted = new Promise<void>((done) => {
        hold = (signal) =>
          new Promise<void>((free) => {
            release = free;
            signal?.addEventListener("abort", () => done(), { once: true });
            entered();
          });
      });
      const sent = httpRequest(base, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
        },
      });
      sent.on("error", () => {});
      sent.end(JSON.stringify(JOB));
      await began;
      sent.destroy();
      await aborted;
    } finally {
      hold = undefined;
      release();
    }
    // It still answers the next one.
    assert.equal((await post(JSON.stringify(JOB))).status, 200);
    assert.ok(jobs.length > count);
  });

  it("does not start with a weak token", () => {
    for (const token of ["", "short", "a".repeat(64), `${TOKEN} x`]) {
      assert.equal(strongToken(token), false);
      assert.throws(() => renderService({ token, host }));
    }
  });
});
