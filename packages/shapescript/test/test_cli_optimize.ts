import { it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mesh } from "three";
import { optimize } from "../src/cli/optimize";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";

const args = ["optimize", "in.shape", "-o", "out.shape"];
async function fixture(t: TestContext, source: string) {
  const dir = await mkdtemp(join(tmpdir(), "mulmo-optimize-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "in.shape"), source);
  return dir;
}
it("compresses plain code while preserving comments, strings and diagnostic lines", async (t) => {
  const source = `// Copyright   2026.000
/* 0.000 /* nested */ "keep" */
cube {
    position 0.00000   1.0000   -0.500000
    name "A   0000.1234 // /* \\"here\\""
}
`;
  const dir = await fixture(t, source);
  const report = JSON.parse(await optimize(args, dir));
  assert.ok(report.savedBytes > 0);
  const output = await readFile(join(dir, "out.shape"), "utf8");
  assert.equal(report.afterBytes, Buffer.byteLength(output));
  assert.match(output, /position 0 1 -0.5\n/);
  assert.ok(output.includes("A   0000.1234 // /*"));
  assert.equal(output.split("\n").length, source.split("\n").length);
  assert.deepEqual(parseShapeScript(output), parseShapeScript(source));
  assert.equal(await readFile(join(dir, "in.shape"), "utf8"), source);
  await assert.rejects(optimize(args, dir), /EEXIST/);
});

it("packs a large UV mesh without welding normal seams or changing any buffers", async (t) => {
  const vertices = Array.from({ length: 18 }, (_, i) => [
    i + 0.123456789123,
    0.123456789123 + (i % 2),
    0.123456789123,
    0.823456789123,
    0.123456789123,
  ]);
  const faces = Array.from({ length: 16 }, (_, i) => [i, i + 1, i + 2]);
  const rows = (data: number[][]) => data.map((r) => r.join(" ")).join("\n");
  const source = `mesh {
  vertices {
   ${rows(vertices)}
  }
  faces {
   ${rows(faces)}
  }
 }
camera {position 0 3 6}`;
  const dir = await fixture(t, source);
  const report = JSON.parse(await optimize(args, dir));
  assert.equal(report.packedMeshes, 1);
  const result = await readFile(join(dir, "out.shape"), "utf8");
  assert.ok(result.includes('geometry "m3d1:'));
  assert.ok(result.length < source.length);
  const buffers = (script: string) => {
    const model = astToThreeJS(parseShapeScript(script));
    try {
      const [child] = model.children;
      assert.ok(child instanceof Mesh);
      const g = child.geometry;
      return [
        g.index.array,
        g.attributes.position.array,
        g.attributes.normal.array,
        g.attributes.uv.array,
      ];
    } finally {
      disposeObject3D(model);
    }
  };
  assert.deepEqual(buffers(source), buffers(result));
});
it("refuses invalid or external sources without fetching, reading dependencies or writing output", async (t) => {
  const network = t.mock.method(globalThis, "fetch", () => {
    throw Error("unexpected network");
  });
  for (const input of [
    'import "alice/hut@1.0" as Hut\nHut',
    'mesh { geometry "missing.bin" }',
    "cube {",
  ]) {
    const dir = await fixture(t, input);
    await assert.rejects(
      optimize(args, dir),
      /standalone|geometry|Parse error/,
    );
    await assert.rejects(readFile(join(dir, "out.shape")), /ENOENT/);
  }
  assert.equal(network.mock.callCount(), 0);
  await assert.rejects(optimize(["optimize"], "."), /Usage/);
});
