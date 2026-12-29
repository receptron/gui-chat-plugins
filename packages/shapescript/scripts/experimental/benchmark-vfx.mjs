// Run from packages/shapescript after building. The second CLI can live
// alongside Dawn while the first uses the workspace's Chromium dependency.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
const [directory, gl = "dist/mulmo3d.mjs", gpu = gl] = process.argv.slice(2);
if (!directory)
  throw Error("Use benchmark-vfx.mjs NEW_DIR [WEBGL_CLI WEBGPU_CLI]");
mkdirSync(directory);
const rows = [];
for (const [name, original] of [
  ["OrbitMorph", 12000],
  ["CurlStream", 16000],
]) {
  const source = readFileSync("examples/vfx/" + name + ".shape", "utf8");
  for (const n of [10000, 100000, 750000]) {
    const scene = join(directory, name + n + ".shape");
    // Keep the same extent when changing the number of samples.
    const index = name === "OrbitMorph" ? "i/3000" : "i/16000";
    assert.ok(source.includes(index) && source.includes("count " + original));
    writeFileSync(
      scene,
      source
        .replace("count " + original, "count " + n)
        .replace(index, "i/" + (name === "OrbitMorph" ? n / 4 : n)),
    );
    const run = (cli, ...args) =>
      execFileSync(process.execPath, [cli, ...args], {
        encoding: "utf8",
        stdio: "pipe",
        timeout: 120000,
      });
    if (n === 750000) {
      assert.throws(() => run(gl, "check", scene), /131072/);
      console.log(name, n, "rejected by count limit");
      continue;
    }
    for (const [backend, cli] of [
      ["webgl", gl],
      ["webgpu", gpu],
    ]) {
      const samples = [];
      for (let i = 0; i < 3; i++) {
        const raw = run(
          cli,
          "benchmark",
          scene,
          "--backend",
          backend,
          "--width",
          "640",
          "--height",
          "360",
          "--times",
          "0,.5,1,1.5,2,2.5,3,1",
          "--json",
        );
        const data = JSON.parse(raw);
        assert.ok(
          data.ok &&
            data.backend === backend &&
            data.render.frames.length === 8,
        );
        writeFileSync(join(directory, name + n + backend + i + ".json"), raw);
        samples.push(data);
      }
      const median = (f) => samples.map(f).sort((a, b) => a - b)[1];
      const row = {
        name,
        n,
        backend,
        firstMs: median((s) => s.render.firstFrameMs),
        frameMs: median((s) => s.render.frameMs),
        processMiB: Math.round(median((s) => s.memory.peakRssBytes) / 1048576),
      };
      rows.push(row);
      console.log(JSON.stringify(row));
    }
  }
}
writeFileSync(join(directory, "summary.json"), JSON.stringify(rows, null, 2));
