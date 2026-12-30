import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { traceScene } from "./trace-scene.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("threaded BVH visits every triangle and skips full subtrees", () => {
  const cube = new T.Mesh(
    new T.BoxGeometry(),
    new T.MeshPhysicalMaterial({ transmission: 1, ior: 1.52 }),
  );
  cube.position.set(0, 2, 0);
  const scene = new T.Scene();
  scene.add(cube, new T.RectAreaLight());
  const { triangles, nodes, lights } = traceScene(cube, scene);
  assert.equal(triangles.length, 12 * 32);
  assert.equal(triangles[11], 1);
  assert.equal(triangles[15], Math.fround(1.52));
  assert.equal(nodes[1], 1.5);
  assert.equal(nodes[3], nodes.length / 8);
  assert.equal(lights.length, 16);
  let covered = 0;
  for (let i = 0; i < nodes.length; i += 8) {
    assert.ok(nodes[i + 3] > i / 8 && nodes[i + 3] <= nodes.length / 8);
    if (!nodes[i + 7]) continue;
    assert.equal(Math.floor(nodes[i + 7] / 8), covered);
    covered += nodes[i + 7] % 8;
  }
  assert.equal(covered, 12);
  cube.material.opacity = 0.3;
  assert.throws(() => traceScene(cube, scene), /refraction/);
  cube.material.opacity = 1;
  cube.geometry.index = { count: 300003 };
  assert.throws(() => traceScene(cube, scene), /100000/);
});
test(
  "WebGPU CLI trace renders reproducible, distinct sample counts",
  { skip: !process.env.MULMO3D_GPU_CLI },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), "trace-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    function run(file, n) {
      const output = join(dir, file + ".png");
      execFileSync(process.execPath, [
        process.env.MULMO3D_GPU_CLI,
        "render",
        join(import.meta.dirname, "../../demos/lighting/GlassHouse.shape"),
        "--width",
        "192",
        "--height",
        "116",
        "--backend",
        "webgpu",
        "--trace",
        String(n),
        "-o",
        output,
      ]);
      return readFileSync(output);
    }
    const a = run("a", 4);
    assert.deepEqual(a, run("b", 4));
    assert.ok(!a.equals(run("c", 16)));
  },
);
