// The private HTTP renderer (scripts/renderService.ts), with a fake browser:
// it speaks serviceAnimationHost's protocol, and refuses everything else.

import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { renderService, strongToken } from "../scripts/renderService";
import {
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
const host: AnimationHost = async (job) => {
  if (failure) throw failure;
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
      failure = new Error("the renderer is busy: try again");
      assert.equal((await post(JSON.stringify(JOB))).status, 503);
    } finally {
      failure = undefined;
    }
  });

  it("does not start with a weak token", () => {
    for (const token of ["", "short", "a".repeat(64), `${TOKEN} x`]) {
      assert.equal(strongToken(token), false);
      assert.throws(() => renderService({ token, host }));
    }
  });
});
