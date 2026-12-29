// Run against the bundled CLI, including the Node-only Dawn sidecar.
// Compare warmed end-to-end costs with and without timestamp collection.
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
const [cli, out] = process.argv.slice(2);
if (!cli || !out)
  throw Error("Use verify-webgpu-profile.mjs CLI.mjs NEW_DIRECTORY");
mkdirSync(out);
const scene = join(out, "spiral.shape");
writeFileSync(
  scene,
  `particles glow {
 count 50000
 seed 42
 emitter disk
 radius 3
 vortex .8
 attraction -.3
 color #5588FF
 color #FF88CC
 motion position cos(i) * sqrt(i) * .02 sin(i) * sqrt(i) * .02 sin(time + age + i) * .1
 noise .2 1 .3
}
`,
);
const summary = [];
const times = [0, 0.2, 0.4, 0.6, 0.8, 1, 0.8, 0.6, 0.4, 0.2, 0];
for (const compute of [false, true]) {
  for (const profile of [false, true]) {
    const name = (compute ? "compute" : "vertex") + (profile ? "-profile" : "");
    const html = join(out, name + ".html");
    const json = execFileSync(
      process.execPath,
      [
        resolve(cli),
        "benchmark",
        scene,
        "--backend",
        "webgpu",
        "--width",
        "640",
        "--height",
        "360",
        "--times",
        times.join(","),
        "--json",
        ...(profile ? ["--preview", html] : []),
      ],
      {
        encoding: "utf8",
        env: { ...process.env, MULMO3D_PARTICLE_COMPUTE: compute ? "1" : "0" },
        timeout: 120000,
      },
    );
    writeFileSync(join(out, name + ".json"), json);
    const { ok, backend, render, webgpu } = JSON.parse(json);
    assert.ok(ok);
    assert.equal(backend, "webgpu");
    if (profile) {
      assert.match(readFileSync(html, "utf8"), /GPU compute/);
      assert.deepEqual(
        webgpu.map((r) => r.time),
        [times[0], ...times],
      );
      for (const row of webgpu) {
        if (!compute) assert.equal(row.computeBlocks, 0);
        for (const n of Object.values(row.cpuMs))
          assert.ok(Number.isFinite(n) && n >= 0);
        for (const n of Object.values(row.gpuMs))
          assert.ok(n === null || (Number.isFinite(n) && n > 0));
        if (!row.computeBlocks) assert.equal(row.gpuMs.compute, null);
      }
    } else assert.equal(webgpu, undefined);
    summary.push({
      name,
      firstMs: render.firstFrameMs,
      medianMs: render.frameMs,
      computeBlocks: webgpu?.[0].computeBlocks,
    });
  }
}
console.table(summary);
