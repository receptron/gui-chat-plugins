import { it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  writeFile,
  readFile,
  rm,
  truncate,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { UsageError } from "../src/cli/args";
import { MAX_VERTEX_CACHE_BYTES } from "../src/cli/vertexCache";
import { vertexPack, readVertexCache } from "../src/cli/vertexPack";

const source =
  JSON.stringify(
    {
      version: 1,
      name: "風の布",
      color: [0.5, 0.3, 0.2],
      indices: [0, 1, 2],
      frames: [0, 0.75, 2].map((time) => ({
        time,
        positions: [0, 0, 0, 1, 0, 0, 0, 1, time],
      })),
    },
    null,
    2,
  ) + "\n";
const args = ["vertex-pack", "take.json", "-o", "take.json.gz"];
async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "vertex-pack-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
it("round-trips exact UTF-8 text, reports byte counts and never overwrites a file", async (t) => {
  const dir = await setup(t),
    input = join(dir, "take.json"),
    packed = input + ".gz";
  await writeFile(input, source);
  assert.equal(await readVertexCache(input), source);
  const report = JSON.parse(await vertexPack([...args, "--json"], dir));
  const bytes = await readFile(packed);
  assert.deepEqual(report, {
    file: "take.json.gz",
    sourceBytes: Buffer.byteLength(source),
    duration: 2,
    vertices: 3,
    triangles: 1,
    bytes: bytes.length,
  });
  assert.equal(await readVertexCache(packed), source);
  await assert.rejects(vertexPack(args, dir), /EEXIST/);
  assert.deepEqual(await readFile(packed), bytes);
  assert.match(
    await vertexPack(["vertex-pack", "take.json", "--output", "other.gz"], dir),
    /other.gz/,
  );
});
it("refuses invalid topology, malformed UTF-8 and ambiguous command lines before writing", async (t) => {
  const dir = await setup(t),
    input = join(dir, "take.json");
  await writeFile(input, source.replace('"version": 1', '"version": 2'));
  await assert.rejects(vertexPack(args, dir), /colors positions time/);
  await writeFile(input, source.replace('"version": 1', '"version": 3'));
  await assert.rejects(vertexPack(args, dir), /version/);
  await writeFile(input, Buffer.from([255]));
  await assert.rejects(vertexPack(args, dir), /utf-8/i);
  for (const values of [
    args.slice(0, 2),
    [...args, "extra"],
    [...args, "-o", "new.gz"],
    [...args, "--foo"],
    ["vertex-pack", "take.json", "-o", "other.json"],
  ])
    await assert.rejects(vertexPack(values, dir), UsageError);
  assert.deepEqual(await readdir(dir), ["take.json"]);
});
it("bounds compressed and uncompressed bytes and rejects truncated gzip", async (t) => {
  const dir = await setup(t),
    path = join(dir, "bad.gz");
  await writeFile(path, gzipSync(source).subarray(0, -1));
  await assert.rejects(readVertexCache(path), /gzip/);
  await writeFile(path, gzipSync(Buffer.alloc(MAX_VERTEX_CACHE_BYTES + 1)));
  await assert.rejects(readVertexCache(path), /20 MiB/);
  await truncate(path, MAX_VERTEX_CACHE_BYTES + 1);
  await assert.rejects(readVertexCache(path), /20 MiB/);
});
