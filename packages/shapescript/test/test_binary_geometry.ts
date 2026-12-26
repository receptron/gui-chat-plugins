import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { run } from "../src/cli/main";
import { bindGeometry, parseShapeScript } from "../src/shapescript/parser";
import {
  encodeGeometry,
  geometryLiteral,
  decodeGeometry,
} from "../src/shapescript/binaryGeometry";
const vertices = [
    [0, 0, 0, 0, 0],
    [4, 0, 0, 1, 0],
    [0, 4, 0, 0, 1],
  ],
  faces = [[0, 1, 2]];
const bytes = encodeGeometry(vertices, faces);
it("reads exact little-endian M3D1 records and rejects invalid geometry", () => {
  assert.equal(Buffer.from(bytes.slice(0, 4)).toString(), "M3D1");
  assert.deepEqual(decodeGeometry(geometryLiteral(bytes)), { vertices, faces });
  for (const offset of [0, 4, 8, 12, 24, 72]) {
    const copy = bytes.slice();
    new DataView(copy.buffer).setUint32(offset, 0xffffffff, true);
    assert.throws(() => decodeGeometry(geometryLiteral(copy)), /M3D1/);
  }
  assert.throws(
    () => decodeGeometry(geometryLiteral(bytes.slice(0, -1))),
    /length/,
  );
  assert.throws(() => encodeGeometry(vertices, [[0, 1, 3]]), /index/);
});
it("bundles explicitly supplied geometry once and checks the standalone source", async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), "binary-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const source = '// geometry "wall.bin"\nmesh { geometry "wall.bin" }';
  const output = bindGeometry(
    source,
    new Map([["wall.bin", geometryLiteral(bytes)]]),
  );
  assert.ok(output.startsWith('// geometry "wall.bin"\n'));
  assert.equal(parseShapeScript(output).length, 1);
  await writeFile(path.join(cwd, "wall.bin"), bytes);
  await writeFile(path.join(cwd, "wall.shape"), source);
  const opts = { cwd, stdout: () => {}, stderr: () => {} };
  assert.equal(await run(["check", "wall.shape"], opts), 1);
  const args = [
    "check",
    "wall.shape",
    "--geometry",
    "wall.bin=wall.bin",
    "--bundle-geometry",
    "packed.shape",
  ];
  assert.equal(await run(args, opts), 0);
  assert.equal(await run(args, opts), 1);
  assert.equal(await readFile(path.join(cwd, "packed.shape"), "utf8"), output);
  await rm(path.join(cwd, "wall.bin"));
  assert.equal(await run(["check", "packed.shape", "--offline"], opts), 0);
});
