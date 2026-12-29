// node --import tsx scripts/experimental/verify-cedar-lod.mjs dist/mulmo3d.mjs NEW_REPORT.html
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { readTexturePicture } from "../../src/export/compare.ts";
const [entry, out] = process.argv.slice(2);
if (!entry || !out) throw Error("Provide the CLI bundle and a new HTML file");
const times = [0, 1, 2, 3, 4];
const pixel = (2 * 9.56 * Math.tan((Math.PI * 0.154) / 2)) / 240;
const keys = times.map((t) => {
  const x = (t * pixel) / 4;
  return ` key ${t} position ${x} 0 9.6 target ${x} 0 0 fov .154`;
});
const dir = mkdtempSync(join(tmpdir(), "cedar-"));
async function run(file, label) {
  const scene =
    readFileSync(join(import.meta.dirname, "../..", file), "utf8")
      .replace(/camera \{[^}]*\}/, "camera {\n" + keys.join("\n") + "\n}")
      .replace(
        "cube {",
        "animate {\n key 0 position 0 0 0\n key 4 position 0 0 0\n cube {",
      ) + "\n}\n";
  writeFileSync(join(dir, label + ".shape"), scene);
  execFileSync(
    process.execPath,
    [
      resolve(entry),
      "render",
      label + ".shape",
      "--backend",
      "webgl",
      "--width",
      "384",
      "--height",
      "240",
      "--times",
      times.join(","),
      "-o",
      label,
    ],
    { cwd: dir, timeout: 60000 },
  );
  let prev,
    delta = 0,
    sum = 0,
    n = 0,
    square = 0;
  const urls = [];
  for (const i of times) {
    const name = join(dir, label, "frame-000" + (i + 1) + ".png");
    const bytes = readFileSync(name);
    urls.push("data:image/png;base64," + bytes.toString("base64"));
    const { data } = await readTexturePicture(bytes, name, {
      maxSide: 384,
      maxPixels: 384 * 240,
      maxBytes: 1e6,
    });
    for (let y = 100; y < 140; y++)
      for (let x = 159; x < 225; x++)
        for (let c = 0; c < 3; c++) {
          const k = 4 * (y * 384 + x) + c;
          if (prev) delta += Math.abs(data[k] - prev[k]);
          if (c === 1) {
            sum += data[k];
            square += data[k] ** 2;
            n++;
          }
        }
    prev = data;
  }
  const change = delta / (66 * 40 * 3 * 4),
    mean = sum / n,
    contrast = Math.sqrt(square / n - mean ** 2);
  console.log(label, { change, mean, contrast });
  return { urls, change, mean, contrast };
}
try {
  const a = await run("demos833/Cedar.shape", "Original");
  const b = await run("demos/materials/CedarDistance.shape", "Distance");
  assert.ok(a.change > 0 && b.change > 0 && b.change < a.change);
  assert.ok(b.contrast > 0.65 * a.contrast);
  const panel = (name, m) =>
    `<section><h2>${name}</h2><figure><img alt="${name} cedar bark" src="${m.urls[0]}"></figure><p>Δ RGB ${m.change.toFixed(2)} · Green mean ${m.mean.toFixed(1)} · σ ${m.contrast.toFixed(1)}</p></section>`;
  writeFileSync(
    out,
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Cedar · distance study</title><style>body{max-width:920px;margin:auto;padding:5%;background:#161d21;color:#efece2;font:16px/1.5 system-ui}main{display:grid;grid-template-columns:1fr 1fr;gap:4%}section{min-width:0}figure{position:relative;overflow:hidden;aspect-ratio:1.6;margin:0}img{width:400%;top:-150%;left:-150%;position:absolute;image-rendering:pixelated}p{color:#c1cace}button,input{accent-color:#efbf86;vertical-align:middle}button{padding:.6em 2em;background:#efbf86;border:0;border-radius:6px}input{width:50%}</style>
<h1>Cedar · distant bark</h1><main>${panel("Original", a)}${panel("Broad relief", b)}</main><button>Play</button> <input type=range min=0 max=4 value=0 aria-label="Camera pan"> <output>0 px</output>
<p>WebGL · 384 × 240 · enlarged centre crops · four quarter-pixel steps. Mean absolute RGB change (0–255) in the central 66 × 40 pixels fell by ${Math.round(100 * (1 - b.change / a.change))}%. Green-channel spread σ tracks contrast. This compares different bark patterns. The change includes real motion and depends on the shot. The detail blend is manual.</p>
<script>const data=${JSON.stringify([a.urls, b.urls])},slider=document.querySelector("input"),btn=document.querySelector("button");let timer,d=1;slider.oninput=()=>{document.querySelectorAll("img").forEach((img,i)=>img.src=data[i][slider.value]);document.querySelector("output").textContent=slider.value/4+" px"};btn.onclick=()=>{if(timer){clearInterval(timer);timer=null;btn.textContent="Play";return}btn.textContent="Pause";timer=setInterval(()=>{if(+slider.value===4)d=-1;if(+slider.value===0)d=1;slider.value=+slider.value+d;slider.oninput()},230)}</script>`,
    { flag: "wx" },
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
