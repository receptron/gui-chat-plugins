// Compare the distributed WebGL renderer to a denser sampling of the same
// materials. Run from the package with node --import tsx.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readTexturePicture } from "../../src/export/compare.ts";
import { encodeRgbaPng } from "../../src/export/png.ts";
import assert from "node:assert/strict";

const [entry, directory, ...extra] = process.argv.slice(2);
const temporal = extra[0] === "--temporal";
if (!entry || !directory || extra.length > Number(temporal))
  throw Error(
    "usage: node --import tsx verify-surface-distance.mjs CLI.mjs NEW_DIRECTORY [--temporal]",
  );
const root = resolve(directory);
mkdirSync(root);
const cli = resolve(entry);
const width = 384,
  height = 240;
const write = (name, data) =>
  writeFileSync(join(root, name), data, { flag: "wx" });
const read = (name) => readFileSync(join(root, name));

async function render(script, name, scale = 1, ss = false, times) {
  const w = width * scale,
    h = height * scale;
  const result = spawnSync(
    process.execPath,
    [
      cli,
      "render",
      script,
      "--backend",
      "webgl",
      "--width",
      String(w),
      "--height",
      String(h),
      ...(ss ? ["--supersample", "2"] : []),
      ...(times ? ["--times", times.join(",")] : []),
      "-o",
      name,
    ],
    { cwd: root, timeout: 120000, encoding: "utf8" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(result.stderr);
  if (times)
    return Promise.all(
      times.map((_, i) =>
        decode(
          join(name, "frame-" + String(i + 1).padStart(4, "0") + ".png"),
          w,
          h,
        ),
      ),
    );
  return decode(name, w, h);
}
async function decode(name, w, h) {
  const pic = await readTexturePicture(read(name), name, {
    maxSide: w,
    maxBytes: 8e6,
    maxPixels: w * h,
  });
  assert.equal(pic.width, w);
  assert.equal(pic.height, h);
  return pic.data;
}
// Match displayed PNG code values, averaging 4×4 pixels per output pixel.
function reduce(high) {
  const ref = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 4; i++)
            sum += high[((4 * y + j) * width * 4 + 4 * x + i) * 4 + c];
        ref[dst + c] = sum / 16;
      }
      ref[dst + 3] = 255;
    }
  return ref;
}
// Both fixtures share a 1.6 × 1.04 panel normal to the camera. The central
// rectangle scales with projected area, avoiding background and silhouettes.
function score(image, ref, roi, previous, previousRef) {
  const diffs = [];
  let sum = 0;
  for (let y = roi.y; y < roi.y + roi.height; y++)
    for (let x = roi.x; x < roi.x + roi.width; x++) {
      const off = 4 * (y * width + x);
      for (let c = 0; c < 3; c++) {
        const k = off + c;
        const d = Math.abs(
          image[k] - (previous?.[k] ?? 0) - (ref[k] - (previousRef?.[k] ?? 0)),
        );
        diffs.push(d);
        sum += d;
      }
    }
  diffs.sort((a, b) => a - b);
  return {
    mae: sum / diffs.length,
    p95: diffs[Math.ceil(0.95 * diffs.length) - 1],
  };
}

// Keep the target and eye parallel. The panel front is at Z=.04.
// One output pixel at that depth corresponds to this world-space distance.
async function drift(source, base, distance, roi) {
  const pixel =
    (2 * (distance - 0.04) * Math.tan((Math.PI * 0.154) / 2)) / height;
  const times = [0, 1, 2, 3, 4];
  const script = base + "-drift.shape";
  const keys = times.map((t) => {
    const x = t * 0.25 * pixel;
    return ` key ${t} position ${x} 0 ${distance} target ${x} 0 0 fov .154`;
  });
  write(
    script,
    // Static panels need a timeline for the camera keys to advance.
    source
      .replace(
        "cube {",
        "animate {\n key 0 position 0 0 0\n key 4 position 0 0 0\n cube {",
      )
      .concat("\n}\n")
      .replace(/camera \{[^}]*\}/, "camera {\n" + keys.join("\n") + "\n}"),
  );
  const native = await render(script, base + "-drift-native", 1, false, times);
  const ss = await render(script, base + "-drift-ss", 1, true, times);
  const ref = (
    await render(script, base + "-drift-dense", 4, false, times)
  ).map(reduce);
  assert.ok(
    !Buffer.from(ref[0]).equals(Buffer.from(ref.at(-1))),
    "camera did not move",
  );
  const errors = (frames) => {
    const steps = times
      .slice(1)
      .map((t) => score(frames[t], ref[t], roi, frames[t - 1], ref[t - 1]));
    return { steps, mean: steps.reduce((s, x) => s + x.mae, 0) / steps.length };
  };
  return {
    stepPixels: 0.25,
    stepWorld: 0.25 * pixel,
    native: errors(native),
    supersampled: errors(ss),
  };
}
const rows = [];
let cards = "";
for (const material of ["FineScales", "Cedar"]) {
  const source = readFileSync(
    join(import.meta.dirname, "../../demos833", material + ".shape"),
    "utf8",
  );
  assert.match(source, /camera \{\s+position 0 0 2\s+target 0 0 0\s+fov .154/);
  assert.match(source, /cube \{\s+size 1.6 1.04 .08/);
  cards += "<h2>" + material + "</h2>";
  for (const distance of [2.4, 4.8, 9.6]) {
    const base = material + "-" + distance;
    const script = base + ".shape";
    write(script, source.replace("position 0 0 2", "position 0 0 " + distance));
    const native = await render(script, base + "-native.png");
    const ss = await render(script, base + "-ss.png", 1, true);
    const ref = reduce(await render(script, base + "-dense.png", 4));
    write(base + "-ref.png", await encodeRgbaPng(ref, width, height));
    const k = 2.4 / distance;
    const roi = {
      x: width / 2 - 132 * k,
      y: height / 2 - 80 * k,
      width: 264 * k,
      height: 160 * k,
    };
    const row = {
      material,
      distance,
      roi,
      native: score(native, ref, roi),
      supersampled: score(ss, ref, roi),
    };
    rows.push(row);
    console.log(material, distance, row.native.mae, row.supersampled.mae);
    const figure = (key, title, measure) =>
      `<figure><div><img alt="${material} ${distance} ${title}" src="data:image/png;base64,${read(base + "-" + key + ".png").toString("base64")}"><i style="left:${(100 * roi.x) / width}%;top:${(100 * roi.y) / height}%;width:${(100 * roi.width) / width}%;height:${(100 * roi.height) / height}%"></i></div><figcaption>${title} ${measure ? " · MAE " + measure.mae.toFixed(2) + " · p95 " + measure.p95 : ""}</figcaption></figure>`;
    cards += `<h3>Camera Z · ${distance}</h3><section>${figure("native", "Native", row.native)}${figure("ss", "2×", row.supersampled)}${figure("ref", "4× box reference")}</section>`;
    if (temporal && distance === 9.6) {
      row.drift = await drift(source, base, distance, roi);
      const { native, supersampled } = row.drift;
      cards += `<h3>Subpixel drift · far panel</h3><p>Mean absolute error of adjacent frame changes against the 4× reference. Four horizontal quarter-pixel steps. Native <strong>${native.mean.toFixed(2)}</strong> · 2× <strong>${supersampled.mean.toFixed(2)}</strong>. This estimates instability for this short pan only, including differences in filtering and lighting.</p>`;
      console.log(material, "drift", native.mean, supersampled.mean);
    }
  }
}
write("results.json", JSON.stringify({ width, height, rows }, null, 2) + "\n");
write(
  "index.html",
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Surface detail over distance</title>
<style>
body{margin:4vw auto;max-width:1190px;padding:0 3vw;background:#111c26;color:#ecf2fa;font:16px/1.5 system-ui}section{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}div{position:relative}figure{margin:0}img{width:100%;display:block}figcaption{color:#8ce5c8;font-size:14px;margin:8px 0}p{max-width:80ch;color:#c6d2e3}h2{padding-top:1em;border-top:1px solid #445260}h3{margin:18px 0 6px;font-size:14px}i{position:absolute;outline:1px solid #76f6ce;display:none}input:checked~section i{display:block}label{cursor:pointer} @media(max-width:780px){section{grid-template-columns:1fr}}</style>
<h1>Surface detail over distance</h1><p>WebGL · ${width} × ${height}. Native and 2× supersampling compared to the same scene drawn at 4× per axis and box-filtered. MAE and p95 show mean and 95th percentile absolute RGB channel differences in 8-bit display values. Smaller differences indicate closer agreement.</p>
<p>This static comparison includes filtering and derivative-dependent shading differences. It cannot isolate aliasing or measure temporal flicker. The reference is finite and may itself alias.</p>
<input id="roi" type="checkbox"><label for="roi"> Show measurement regions</label>${cards}</html>`,
);
console.log(join(root, "index.html"));
