// Exercise the bundled CLI with actual rendering. Keep the evidence in a
// fresh directory so failed comparisons are inspectable.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";

const [entry, directory, ...backends] = process.argv.slice(2);
if (
  !entry ||
  !directory ||
  backends.some((name) => !["webgl", "webgpu"].includes(name)) ||
  new Set(backends).size !== backends.length
)
  throw Error(
    "usage: node verify-physics.mjs CLI.mjs NEW_DIRECTORY [webgl] [webgpu]",
  );
if (!backends.length) backends.push("webgl", "webgpu");
const root = resolve(directory);
mkdirSync(root);
const write = (name, data) =>
  writeFileSync(join(root, name), data, { flag: "wx" });
const read = (name) => readFileSync(join(root, name));
const cli = resolve(entry);
function run(...args) {
  const start = performance.now();
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 120000,
  });
  const ms = Math.round(performance.now() - start);
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(args.join(" ") + "\n" + result.stderr);
  return { ms, stdout: result.stdout, stderr: result.stderr };
}
const source = readFileSync(
  join(import.meta.dirname, "../../demos/physics/physika-domino.shape"),
  "utf8",
);
assert.match(source, /^physics \{$/m);
write("scene.shape", source.replace(/^physics \{$/m, "physics {\n start 1"));
run(
  "bake-physics",
  "scene.shape",
  "--engine",
  "cannon",
  "--fps",
  "30",
  "-o",
  "take.physics",
);
const packed = JSON.parse(
  run("physics-pack", "take.physics", "--seconds", ".5", "-o", "take.m3p")
    .stdout,
);
const times = [2.125, 2.5, 2.25];
const report = { packed, times, runs: [] };
const figures = [];
for (const backend of backends) {
  let reference;
  for (const mode of ["original", "full", "window"]) {
    const out = backend + "-" + mode;
    const result = run(
      "render",
      "scene.shape",
      "--physics",
      mode === "original" ? "take.physics" : "take.m3p",
      ...(mode === "window" ? ["--physics-window"] : []),
      "--backend",
      backend,
      "--width",
      "384",
      "--height",
      "216",
      "--times",
      times.join(","),
      "-o",
      out,
    );
    const frames = times.map((_, i) =>
      read(out + "/frame-" + String(i + 1).padStart(4, "0") + ".png"),
    );
    const log = result.stderr.match(
      /physics window: (\d+)\/(\d+) chunks, (\d+) bytes read/,
    );
    const bytes =
      mode === "window"
        ? Number(log?.[3])
        : mode === "full"
          ? packed.bytes
          : packed.sourceBytes;
    if (mode === "window") {
      assert.ok(
        log && Number(log[1]) < Number(log[2]) && bytes < packed.bytes,
        "expected a partial read",
      );
    }
    if (!reference) {
      reference = frames;
      assert.ok(
        frames.some((frame) => !frame.equals(frames[0])),
        "expected a moving scene",
      );
    } else {
      frames.forEach((image, i) =>
        assert.ok(
          image.equals(reference[i]),
          out + " differs at " + times[i] + "s",
        ),
      );
    }
    report.runs.push({ backend, mode, elapsedMs: result.ms, bytesRead: bytes });
    if (mode === "window")
      figures.push(
        ...frames.map(
          (image, i) =>
            `<figure><img alt="Domino" src="data:image/png;base64,${image.toString("base64")}"><figcaption>${backend} · ${times[i]} s</figcaption></figure>`,
        ),
      );
  }
}
write("results.json", JSON.stringify(report, null, 2) + "\n");
write(
  "index.html",
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Physics replay</title>
<style>body{margin:4vw auto;max-width:1160px;padding:0 3vw;background:#101923;color:#e8edf2;font:16px system-ui}div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:16px}figure{margin:0}img{width:100%;border-radius:6px}figcaption{color:#56e0bf}table{width:100%;text-align:left;margin:24px 0;font-variant-numeric:tabular-nums}td,th{padding:6px 0;border-bottom:1px solid #405063}</style>
<h1>Physics replay</h1><p>Each windowed frame matched both the JSON take and the full cache byte for byte on its own backend. The physics starts at 1 s. Samples include a chunk boundary and a reverse seek.</p>
<table><tr><th>Backend</th><th>Mode</th><th>Take bytes read</th><th>Elapsed</th></tr>${report.runs.map((r) => `<tr><td>${r.backend}</td><td>${r.mode}</td><td>${r.bytesRead}</td><td>${r.elapsedMs} ms</td></tr>`).join("")}</table><p>One process per row including startup, scene assembly and PNG encoding. These single runs do not establish a speed ranking.</p><div>${figures.join("")}</div></html>`,
);
console.log(join(root, "index.html"));
