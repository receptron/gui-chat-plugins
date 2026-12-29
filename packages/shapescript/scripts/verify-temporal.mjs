// node scripts/verify-temporal.mjs [fresh-report.html]
// Controlled moving silhouettes, so one channel measures coverage. Use a 4x
// spatial reference at EACH time to subtract actual foliage and camera motion.
import { build } from "esbuild";
import puppeteer from "puppeteer";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

function measure(T, createPostprocess, report) {
  const width = 256,
    height = 144,
    frames = 24;
  const renderer = new T.WebGLRenderer({ preserveDrawingBuffer: true });
  const camera = new T.PerspectiveCamera(44, width / height, 0.05, 50);
  const scene = new T.Scene();
  scene.background = new T.Color(0xffefd8);
  const count = 240;
  const points = new T.BufferAttribute(new Float32Array(9 * count), 3);
  const geometry = new T.BufferGeometry().setAttribute("position", points);
  const grass = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({ color: 0x164132, side: T.DoubleSide }),
  );
  grass.frustumCulled = false;
  scene.add(grass);
  function pose(t) {
    camera.position.set(t * 0.7 - 0.25, 0.83, 3.4);
    for (let i = 0; i < count; i++) {
      const x = ((i % 80) - 40) * 0.073 + Math.sin(51 * i) * 0.045;
      const z = Math.floor(i / 80) * 0.36 - 0.4;
      const tip = 1 + 0.43 * Math.sin(i * 32) + 0.12 * Math.cos(i * 12);
      const w = i % 11 ? 0.012 : 0.048;
      const bend = tip * 0.24 * Math.sin(t * 6 + 2 * x + z);
      points.setXYZ(3 * i, x - w, 0, z);
      points.setXYZ(3 * i + 1, x + w, 0, z);
      points.setXYZ(3 * i + 2, x + bend, tip, z);
    }
    points.needsUpdate = true;
  }
  const effect = (samples, temporal) =>
    createPostprocess(renderer, {
      samples,
      temporal,
      bloom: 0,
      threshold: 1,
      radius: 0,
      tone: "linear",
      exposure: 1,
    });
  const modes = [
    ["reference", 4, effect(0, 0)],
    ["off", 1, effect(4, 0)],
    ["on", 1, effect(4, 0.6)],
  ];
  const images = [];
  const gl = renderer.getContext();
  // Match the linear resolve used by MSAA before averaging the 4x reference.
  const linear = Array.from({ length: 256 }, (_, byte) => {
    const v = byte / 255;
    return 255 * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  });
  function pixels(scale, fx, t, previous) {
    renderer.setSize(width * scale, height * scale, false);
    fx.render(scene, camera, t, undefined, previous);
    const bytes = new Uint8Array(width * height * 4 * scale * scale);
    gl.readPixels(
      0,
      0,
      width * scale,
      height * scale,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      bytes,
    );
    if (gl.getError()) throw Error("WebGL readback failed");
    const result = new Float32Array(width * height);
    for (let y = 0; y < height * scale; y++)
      for (let x = 0; x < width * scale; x++)
        result[Math.floor(y / scale) * width + Math.floor(x / scale)] +=
          linear[bytes[(y * width * scale + x) * 4]] / (scale * scale);
    return result;
  }
  let prior;
  const totals = [0, 0],
    trails = [0, 0];
  let edges = 0,
    cleared = 0;
  for (let f = 0; f < frames; f++) {
    const t = (f + 1) / 30;
    pose(t);
    const now = modes.map(([, scale, fx]) => {
      const a = pixels(scale, fx, t, f / 30);
      if (report && scale === 1) images.push(renderer.domElement.toDataURL());
      return a;
    });
    if (f >= 4) {
      for (let i = 0; i < width * height; i++) {
        const a = now[0][i],
          b = prior[0][i];
        const edge = a < 254 || b < 254;
        const clear = a >= 254 && b < 128;
        if (edge) edges++;
        if (clear) cleared++;
        for (let j = 0; j < 2; j++) {
          const error = now[j + 1][i] - a;
          if (edge) totals[j] += Math.abs(error - (prior[j + 1][i] - b));
          if (clear) trails[j] += Math.max(0, -error);
        }
      }
    }
    prior = now;
  }
  // A seek must drop all history, including the subpixel offset.
  pose(0.2);
  const seek = pixels(1, modes[2][2], 0.2, undefined);
  const clean = pixels(1, modes[1][2], 0.2, undefined);
  const reset = seek.every((v, i) => v === clean[i]);
  for (const [, , fx] of modes) fx.dispose();
  geometry.dispose();
  grass.material.dispose();
  renderer.dispose();
  return {
    images,
    reset,
    width,
    height,
    frames,
    edges,
    cleared,
    shimmer: totals.map((v) => v / edges),
    trailingDarkness: trails.map((v) => v / cleared),
  };
}
const bundle = await build({
  write: false,
  bundle: true,
  stdin: {
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    contents: `
import * as T from "three";
import {createPostprocess} from "./src/display/postprocess";
window.run=(report)=>(${measure.toString()})(T,createPostprocess,report);
`,
  },
});
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
try {
  const page = await browser.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const output = process.argv[2];
  const { images, ...metrics } = await page.evaluate(
    (report) => window.run(report),
    !!output,
  );
  console.log(
    JSON.stringify(
      { order: ["MSAA 4", "MSAA 4 + temporal .6"], ...metrics },
      null,
      2,
    ),
  );
  assert.ok(metrics.edges && metrics.cleared && metrics.reset);
  // Allow minor precision differences on other drivers.
  for (const pair of [metrics.shimmer, metrics.trailingDarkness]) {
    assert.ok(pair[1] <= pair[0] + 0.1);
  }
  if (output)
    await writeFile(
      output,
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Mulmo3D • Temporal</title>
<style>body{margin:5vw auto;width:min(96vw,1050px);background:#101c20;color:white;font:16px system-ui}main{display:flex;gap:1%}section{width:49%}img{width:100%;image-rendering:pixelated}input{width:75%}b{color:#76dcbc}</style>
<h1>風に揺れる草とカメラ移動</h1><p>実測した24フレームをスロー再生。数値はリニア赤チャンネル（0〜255）の誤差で、小さいほど基準画像に近くなります。</p>
<main>${[0, 1].map((i) => `<section><b>MSAA 4× ${i ? "+ temporal .6" : ""}</b><p><img alt="草の輪郭"></p>ちらつき ${metrics.shimmer[i].toFixed(2)} 残像の暗さ ${metrics.trailingDarkness[i].toFixed(2)}</section>`).join("")}</main>
<p><button>停止</button> <input type="range" min="0" max="23" value="0"> <output></output></p>
<p>縦横4倍の参照画像との差を使い、草のある画素で誤差のフレーム間変化を測定。直前に草が半分以上を覆い、背景に戻った画素で暗さを測定。</p>
<script>const data=${JSON.stringify(images)},bar=document.querySelector("input"),play=document.querySelector("button");let running=true;
function show(){[...document.images].forEach((img,i)=>img.src=data[2*bar.value+i]);document.querySelector("output").value=bar.valueAsNumber+1+"/24"}
play.onclick=()=>{running=!running;play.textContent=running?"停止":"再生"};bar.oninput=()=>{if(running)play.click();show()};show();setInterval(()=>{if(running){bar.value=(bar.valueAsNumber+1)%24;show()}},120)</script>`,
      { flag: "wx" },
    );
} finally {
  await browser.close();
}
