import { it } from "node:test";
import assert from "node:assert/strict";
import { Mesh } from "three";
import { tileLoader } from "../src/display/tileLoader";
import type { Tile } from "../src/display/tileStream";
import { encodeGeometry } from "../src/shapescript/binaryGeometry";
import { disposeObject3D } from "../src/shapescript/dispose";
import { bindGeometry } from "../src/shapescript/parser";

const base = new URL("https://example.org/city/manifest.json");
const tile: Tile = { id: "A", bounds: [0, 0, 0, 1, 1, 1], levels: [] };
const signal = new AbortController().signal;
it("loads a static indexed tile relative to the manifest and binds its binary asset", async () => {
  const requested: string[] = [];
  const load = tileLoader(base, async (url, options) => {
    assert.equal(options?.redirect, "error");
    assert.equal(options?.credentials, "omit");
    assert.equal(options?.signal, signal);
    requested.push(String(url));
    return new Response(
      String(url).endsWith(".shape")
        ? 'mesh { geometry "m.bin" }'
        : encodeGeometry(
            [
              [0, 0, 0, 0, 0],
              [1, 0, 0, 1, 0],
              [0, 1, 0, 0, 1],
            ],
            [[0, 1, 2]],
          ),
    );
  });
  const object = await load(
    tile,
    { script: "a.shape", geometry: { "m.bin": "buildings/a.bin" } },
    signal,
  );
  assert.deepEqual(requested, [
    "https://example.org/city/a.shape",
    "https://example.org/city/buildings/a.bin",
  ]);
  const [mesh] = object.children;
  assert.ok(mesh instanceof Mesh);
  assert.equal(mesh.geometry.index.count, 3);
  disposeObject3D(object);
});
it("checks all asset paths, texture allocation and cancellation before loading", async () => {
  let count = 0;
  const load = tileLoader(base, async () => {
    count++;
    return new Response("cube");
  });
  for (const path of [
    "../a",
    "/a",
    "//example.com/a",
    "https://example.org/city/a",
    "./a",
    "foo/%2e%2e/a",
    "foo\\bar",
    "a?b",
    "#a",
  ]) {
    await assert.rejects(
      load(tile, { script: "a.shape", geometry: { a: path } }, signal),
      /path/,
    );
  }
  await assert.rejects(
    load(
      tile,
      {
        script: "a.shape",
        textures: { a: { file: "a.png", width: 2049, height: 1 } },
      },
      signal,
    ),
    /dimensions/,
  );
  await assert.rejects(
    load(tile, { script: "a.shape" }, AbortSignal.abort()),
    /abort/i,
  );
  assert.equal(count, 0);
});
it("rejects byte overruns, redirects and dynamic scenes", async () => {
  for (const [value, error] of [
    [new Response("a".repeat(200001)), /byte budget/],
    [
      new Response("cube", { headers: { "Content-Length": "200001" } }),
      /byte budget/,
    ],
    [Response.redirect("https://example.org/redirect"), /unavailable/],
    [
      new Response("animate {\n key 0 size 1\n key 2 size 2\n cube\n}"),
      /static/,
    ],
  ] as const) {
    await assert.rejects(
      tileLoader(base, async () => value)(tile, { script: "a.shape" }, signal),
      error,
    );
  }
  assert.throws(
    () =>
      bindGeometry('mesh { geometry "a" }', new Map([["a", "m3d1:abcd"]]), 19),
    /budget/,
  );
});
it("checks the actual PNG dimensions before invoking the browser decoder", async () => {
  const bytes = new Uint8Array(33);
  bytes.set([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 4, 0, 0,
    0, 4, 0,
  ]);
  const load = tileLoader(
    base,
    async (url) =>
      new Response(
        String(url).endsWith(".shape") ? 'cube { texture "t.png" }' : bytes,
      ),
  );
  await assert.rejects(
    load(
      tile,
      {
        script: "a.shape",
        textures: { "t.png": { file: "a.png", width: 16, height: 16 } },
      },
      signal,
    ),
    /dimensions/,
  );
});
