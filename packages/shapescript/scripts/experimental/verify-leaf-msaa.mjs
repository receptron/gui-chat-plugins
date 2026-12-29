// Run with tsx. See docs/leaf-msaa.md. Everything stays local.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readTexturePicture } from "../../src/export/compare.ts";
import { encodeRgbaPng } from "../../src/export/png.ts";

const [cli, dir] = process.argv.slice(2);
if (!cli || !dir)
  throw Error("usage: verify-leaf-msaa.mjs CLI.mjs NEW_DIRECTORY");
mkdirSync(dir);
const width = 640,
  height = 360;
const metrics = [],
  gallery = [];
const url = (bytes) =>
  "data:image/png;base64," + Buffer.from(bytes).toString("base64");

async function capture(name, source, samples, backend, animated = true) {
  const input = join(dir, name + samples + ".shape"),
    output = join(dir, name + samples + "-" + backend);
  writeFileSync(input, source.replace("samples 4", "samples " + samples));
  const log = execFileSync(
    process.execPath,
    [
      resolve(cli),
      "render",
      input,
      "--backend",
      backend,
      "--width",
      String(width),
      "--height",
      String(height),
      "--times",
      animated ? "0,1,0" : "0",
      "-o",
      output,
    ],
    { timeout: 180000, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  writeFileSync(output + ".log", log);
  const frames = [];
  for (const n of animated ? [1, 2, 3] : [1]) {
    const png = readFileSync(join(output, "frame-000" + n + ".png"));
    const image = await readTexturePicture(png, name);
    assert.equal(image.width, width);
    assert.equal(image.height, height);
    frames.push({ data: image.data, url: url(png) });
  }
  if (!animated) return frames;
  assert.ok(
    frames[0].data.every((v, i) => v === frames[2].data[i]),
    output + " failed reverse seek",
  );
  assert.ok(
    frames[0].data.some((v, i) => v !== frames[1].data[i]),
    output + " is static",
  );
  return frames;
}

// Keep the same contrast mask for both sample counts. Only use single
// sample neighbours so a discrepancy at 4x cannot create its own edge.
function edge(a, b, i) {
  const x = i % width,
    y = Math.floor(i / width);
  for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++) {
    for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) {
      const j = 4 * (v * width + u);
      for (let c = 0; c < 3; c++) {
        if (
          Math.abs(a[4 * i + c] - a[j + c]) >= 24 ||
          Math.abs(b[4 * i + c] - b[j + c]) >= 24
        )
          return true;
      }
    }
  }
  return false;
}

for (const file of [
  "../../demos/vertex/RiceLOD.shape",
  "fixtures/canopy.shape",
]) {
  const name = file.split("/").pop().split(".")[0];
  const source = readFileSync(resolve(import.meta.dirname, file), "utf8");
  assert.equal(source.match(/samples 4/g)?.length, 1);
  const runs = {};
  for (const n of [1, 4]) {
    runs[n] = [
      await capture(name, source, n, "webgl"),
      await capture(name, source, n, "webgpu"),
    ];
  }
  for (const time of [0, 1]) {
    const [g, w] = runs[1].map((r) => r[time].data);
    const mask = Uint8Array.from({ length: width * height }, (_, i) =>
      Number(edge(g, w, i)),
    );
    const count = mask.reduce((a, b) => a + b, 0);
    assert.ok(count > 0 && count < mask.length);
    for (const samples of [1, 4]) {
      const [a, b] = runs[samples].map((r) => r[time]);
      const diff = new Uint8Array(a.data.length);
      let total = 0,
        outline = 0;
      for (let i = 0; i < diff.length; i++) {
        if (i % 4 === 3) {
          diff[i] = 255;
          continue;
        }
        const d = Math.abs(a.data[i] - b.data[i]);
        total += d;
        if (mask[i >> 2]) outline += d;
        diff[i] = Math.min(255, d * 8);
      }
      metrics.push({
        name,
        time,
        samples,
        edgePixels: count,
        mae: total / (3 * mask.length),
        edgeMAE: outline / (3 * count),
        otherMAE: (total - outline) / (3 * (mask.length - count)),
      });
      gallery.push([
        a.url,
        b.url,
        url(await encodeRgbaPng(diff, width, height)),
      ]);
    }
  }
}
console.table(metrics);
writeFileSync(
  join(dir, "metrics.json"),
  JSON.stringify(metrics, null, 2) + "\n",
);
const page = readFileSync(join(import.meta.dirname, "leaf-msaa.html"), "utf8");
writeFileSync(
  join(dir, "index.html"),
  page.replace("__DATA__", JSON.stringify({ metrics, gallery })),
);

// A diagonal blade with constant shading isolates subpixel coverage.
// Reflect the geometry, then mirror the pixel indices for the comparison.
const blade = readFileSync(
  join(import.meta.dirname, "fixtures/blade.shape"),
  "utf8",
);
const [gpu] = await capture("blade", blade, 4, "webgpu", false);
const [gl] = await capture("blade", blade, 4, "webgl", false);
const [mirror] = await capture(
  "reflected",
  blade.replace("orientation .143", "orientation -.143"),
  4,
  "webgl",
  false,
);
let direct = 0,
  reflected = 0;
assert.ok(
  gpu.data.some((v, i) => i % 4 !== 3 && v > 0),
  "Missing blade",
);
for (let i = 0; i < gpu.data.length; i++) {
  if (i % 4 === 3) continue;
  const x = (i >> 2) % width;
  direct += Math.abs(gpu.data[i] - gl.data[i]);
  reflected += Math.abs(gpu.data[i] - mirror.data[i + 4 * (width - 1 - 2 * x)]);
}
const result = {
  direct: direct / (width * height * 3),
  reflected: reflected / (width * height * 3),
};
console.log(result);
writeFileSync(join(dir, "blade.json"), JSON.stringify(result, null, 2) + "\n");
