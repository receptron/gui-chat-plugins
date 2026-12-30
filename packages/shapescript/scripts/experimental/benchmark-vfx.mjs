// Run from packages/shapescript after building. The second CLI can live
// alongside Dawn while the first uses the workspace's Chromium dependency.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// Observe the CLI's actual selection. VK_ICD_FILENAMES alone cannot
// guarantee that Dawn chose Vulkan rather than Metal or another backend.
const args = process.argv.slice(2);
const preflight = args[0] === "--preflight";
const [directory, gl = "dist/mulmo3d.mjs", gpu = gl] = preflight
  ? [null, null, args[1] ?? "dist/mulmo3d.mjs"]
  : args;
if (!preflight && !directory)
  throw Error(
    "Use benchmark-vfx.mjs NEW_DIR [WEBGL_CLI WEBGPU_CLI] or --preflight [WEBGPU_CLI]",
  );

let adapter;
function benchmark(cli, scene, backend, probe = false) {
  const { status, error, stdout, stderr } = spawnSync(
    process.execPath,
    [
      cli,
      "benchmark",
      scene,
      "--backend",
      backend,
      "--width",
      probe ? "96" : "640",
      "--height",
      probe ? "54" : "360",
      "--times",
      probe ? "0" : "0,.5,1,1.5,2,2.5,3,1",
      "--json",
    ],
    { encoding: "utf8", timeout: 120000 },
  );
  if (error) throw error;
  if (status !== 0) throw Error(stderr || stdout || "Benchmark failed");
  const data = JSON.parse(stdout);
  assert.ok(
    data.ok &&
      data.backend === backend &&
      data.render.frames.length === (probe ? 1 : 8),
  );
  if (backend === "webgpu") {
    const name = /^WebGPU preview: (.+)$/m.exec(stderr)?.[1]?.trim();
    assert.ok(name, "CLI did not identify the WebGPU adapter");
    if (probe) adapter = name;
    assert.equal(name, adapter, "WebGPU adapter changed during benchmark");
  }
  return { data, raw: stdout };
}
benchmark(
  gpu,
  fileURLToPath(
    new URL("../../examples/vfx/OrbitMorph.shape", import.meta.url),
  ),
  "webgpu",
  true,
);
const environment = {
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  webgpuAdapter: adapter,
};
console.log(JSON.stringify(environment));
if (
  process.env.VFX_REQUIRE_SWIFTSHADER === "1" &&
  !/\bswiftshader\b/i.test(adapter)
)
  throw Error("Expected SwiftShader, got " + adapter);
if (preflight) process.exit(0);
mkdirSync(directory);
writeFileSync(
  join(directory, "environment.json"),
  JSON.stringify(environment, null, 2),
);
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
        const { data, raw } = benchmark(cli, scene, backend);
        writeFileSync(join(directory, name + n + backend + i + ".json"), raw);
        samples.push(data);
      }
      const median = (f) => samples.map(f).sort((a, b) => a - b)[1];
      const row = {
        name,
        n,
        backend,
        ...(backend === "webgpu" ? { adapter } : {}),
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
