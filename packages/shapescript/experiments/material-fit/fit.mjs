import { report } from "./report.mjs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import puppeteer from "puppeteer";
import sharp from "sharp";
import { shader, scene } from "./bark.mjs";
import { setup } from "./preview.mjs";
import { describe, distance } from "./metrics.mjs";

const [input, out] = process.argv.slice(2);
if (!input || !out) throw Error("Usage: node fit.mjs photo.jpg NEW_DIRECTORY");
const photo = await sharp(input, { limitInputPixels: 32e6 })
  .rotate()
  .resize(512, 512)
  .removeAlpha()
  .toColourspace("srgb")
  .png()
  .toBuffer();
await mkdir(out);
const save = (name, data) => writeFile(join(out, name), data, { flag: "wx" });
const rgb = (png, size) =>
  sharp(png).resize(size, size).removeAlpha().raw().toBuffer();
const target = describe(await rgb(photo, 128), 128);
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader", "--disable-background-networking"],
});
const panFrames = [];
let result;
try {
  const page = await browser.newPage();
  await page.setOfflineMode(true);
  await page.evaluate(setup, shader);
  const draw = async (mat, size, pan = 0) =>
    Buffer.from(
      await page.evaluate(
        (m, s, p) => window.samplePatch(m, s, p),
        mat,
        size,
        pan,
      ),
      "base64",
    );
  const linear = (x) =>
    x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  const color = target.mean.map((x) => +linear(x / 255).toFixed(6));
  let best,
    trials = 0;
  async function attempt(x, y, z) {
    const mat = { color, params: [x, y, z, 0] };
    const data = await rgb(await draw(mat, 512), 128);
    const features = describe(data, 128);
    const score = distance(target, features);
    trials++;
    if (!best || best.score > score) best = { mat, features, score };
  }
  await attempt(9, 0.65, 0.45);
  const initial = best;
  for (const x of [5, 10, 18, 28, 42])
    for (const y of [0.06, 0.16, 0.32, 0.55]) await attempt(x, y, 1);
  for (let round = 0; round < 2; round++) {
    for (let axis = 2; axis >= 0; axis--) {
      const p = best.mat.params.slice(0, 3);
      for (const factor of round
        ? [0.8, 0.9, 1.1, 1.2]
        : [0.4, 0.65, 0.85, 1.25, 1.6, 2]) {
        const trial = p.slice();
        trial[axis] = +(p[axis] * factor).toFixed(5);
        await attempt(...trial);
      }
    }
  }
  const full = await draw(best.mat, 512);
  const size = 64;
  const reference = await sharp(full).resize(size, size).png().toBuffer();
  const far = { color, params: [...best.mat.params.slice(0, 3), 1 / size] };
  const raw = await draw(best.mat, size),
    filtered = await draw(far, size);
  const base = await rgb(reference, size);
  async function mae(png) {
    const data = await rgb(png, size);
    return (
      data.reduce((sum, x, i) => sum + Math.abs(x - base[i]), 0) / data.length
    );
  }
  // Compare temporal deltas against an 8x supersampled pan at the same positions.
  let previous,
    rawDelta = 0,
    filteredDelta = 0;
  for (let i = 0; i <= 8; i++) {
    const pan = i / (8 * size);
    const current = await Promise.all(
      [
        draw(best.mat, 512, pan),
        draw(best.mat, size, pan),
        draw(far, size, pan),
      ].map(async (png) => rgb(await png, size)),
    );
    panFrames.push(
      await Promise.all(
        current.map((data) =>
          sharp(data, { raw: { width: size, height: size, channels: 3 } })
            .png()
            .toBuffer(),
        ),
      ),
    );
    if (previous) {
      const deltaError = (k) =>
        current[k].reduce(
          (sum, v, j) =>
            sum +
            Math.abs(v - previous[k][j] - (current[0][j] - previous[0][j])),
          0,
        ) / base.length;
      rawDelta += deltaError(1);
      filteredDelta += deltaError(2);
    }
    previous = current;
  }
  result = {
    target,
    trials,
    initial,
    best,
    far: {
      size,
      rawDeltaMAE: rawDelta / 8,
      filteredDeltaMAE: filteredDelta / 8,
      unfilteredMAE: await mae(raw),
      filteredMAE: await mae(filtered),
    },
  };
  console.log(initial.score, best.score, best.mat, result.far);
  for (const [name, data] of Object.entries({
    "reference.png": photo,
    "initial.png": await draw(initial.mat, 512),
    "fit.png": full,
    "small.png": reference,
    "raw.png": raw,
    "filtered.png": filtered,
    "scores.json": JSON.stringify(result, null, 2),
    "material.shape": scene(best.mat),
    "far.shape": scene(far),
  }))
    await save(name, data);
} finally {
  await browser.close();
}

const cli = fileURLToPath(new URL("../../dist/mulmo3d.mjs", import.meta.url));
execFileSync(process.execPath, [
  cli,
  "render",
  join(out, "material.shape"),
  "--time",
  "0",
  "--width",
  "512",
  "--height",
  "512",
  "-o",
  join(out, "lit.png"),
]);
await save("index.html", await report(out, result, panFrames));
