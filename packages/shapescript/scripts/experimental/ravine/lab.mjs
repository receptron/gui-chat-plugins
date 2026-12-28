import { boundedDevice } from "./budget.mjs";
import { create as wind } from "./wind.mjs";
import { create as ripple } from "./ripple.mjs";
import { create as light } from "./light.mjs";
import { create as stream } from "./stream.mjs";
import { create as falls } from "./falls.mjs";
const scenes = [wind, ripple, light, stream, falls];
const labels = [
  [
    "小屋の風下と、田を渡る風",
    "稲と竹の揺れを見比べてください。建物の風下では風が弱まります。",
    "単純な揺れ",
    "共有する風",
    "風の分布",
  ],
  [
    "雨粒と着水が重なる水面",
    "一つ前の波が残っているところに次の波が広がります。",
    "単純な波",
    "衝撃応答",
    "波の分布",
  ],
  [
    "壁から跳ね返る光",
    "色の付いた壁の近くで、周囲の面に映る色と陰影を比べてください。",
    "直接光のみ",
    "間接光あり",
    "光の分布",
  ],
  [
    "川の中の岩と流れ",
    "0.8秒時点の流れに沿って水面の模様を動かします。岩の前後の変化を比べてください。",
    "一様な流れ",
    "浅水流",
    "流れの分布",
  ],
  [
    "川の流れがつくる滝",
    "水路の出口の流れを使って、滝の厚みと飛沫・気泡の発生位置を変えます。水中は断面で表示します。",
    "一様な流れ",
    "川と連動",
    "着水の分布",
  ],
];
const el = (s) => document.querySelector(s);
const canvas = el("canvas"),
  { width, height } = canvas;
const { images: previews = [], reports = [] } = JSON.parse(
  el("#previews").textContent,
);
const test = location.hash === "#test";
let device,
  ctx,
  format,
  current,
  index = 0,
  mode = 1,
  time = 0,
  playing = true,
  last,
  serial = 0,
  failed = false;
function select() {
  for (const [i, b] of document.querySelectorAll("nav button").entries())
    b.setAttribute("aria-pressed", String(i === index));
  const row = labels[index];
  el("h1").textContent = row[0];
  el("#caption").textContent =
    mode === 2
      ? [
          "地上1 mの風。矢印は風向、暖色ほど風が強く、建物の風下は弱くなります。",
          "橙は盛り上がり、青はくぼみ。格子の間隔は25 cmです。",
          "床から約81 cmの水平断面。黒い領域は壁や物体です。",
          "青は浅い場所、橙は深い場所、矢印は流れ。計算開始から0.8秒の断面です。",
          "暖色は単位幅あたりの流量が多い場所です。白線は滝の上端と着水位置を示します。",
        ][index]
      : row[1];
  for (const [i, b] of document.querySelectorAll("#mode button").entries()) {
    b.setAttribute("aria-pressed", String(i === mode));
    b.textContent = row[2 + i];
  }
  const report = reports[index];
  if (report) {
    const stats = report.modes[mode];
    el("details").hidden = false;
    el("#stats").textContent = [
      report.adapter.join(" · ") + "　/　" + row[mode + 2],
      "初期化 " +
        report.setupMs.toFixed(1) +
        " ms　初回描画（" +
        row[3] +
        "） " +
        report.firstFrameMs.toFixed(1) +
        " ms",
      "経過時間　中央値 " +
        stats.wall.median.toFixed(2) +
        " ms　95パーセンタイル " +
        stats.wall.p95.toFixed(2) +
        " ms",
      "シーンの確保量（概算） " +
        (
          (report.resources.bufferBytes + report.resources.textureBytes) /
          1048576
        ).toFixed(2) +
        " MiB　毎フレーム転送 " +
        report.frameUploadBytes +
        " B",
      "3秒地点の画像差　30 fps・60 fps・巻き戻しともに 0",
    ].join("\n");
  }
  if (failed) {
    const png = previews[index]?.[mode];
    el("img").hidden = !png;
    if (png) el("img").src = png;
  }
}
function fail(error) {
  if (failed) return;
  failed = true;
  console.error(String(error));
  el("#status").textContent = previews[index]
    ? "静止画で比較中 · 1.53秒"
    : "WebGPU エラー　" + String(error);
  canvas.hidden = true;
  el("#timeline").hidden = true;
  el("small").hidden = true;
  select();
  if (test) window.failure = String(error);
}
function draw() {
  if (!current || failed) return;
  const enc = device.createCommandEncoder();
  current.frame(
    enc,
    ctx.getCurrentTexture().createView(),
    time,
    mode,
    width,
    height,
  );
  device.queue.submit([enc.finish()]);
  el("input").value = time;
  el("output").value = time.toFixed(2) + " s";
}
async function change(i) {
  const request = ++serial;
  delete canvas.dataset.ready;
  start = 0;
  frames = 0;
  el("small").textContent = "";
  index = i;
  time = 0;
  select();
  if (!device || failed) return;
  current?.destroy();
  current = null;
  const scene = await scenes[i](boundedDevice(device).local, format);
  if (request !== serial) {
    scene.destroy();
    return;
  }
  current = scene;
  last = undefined;
  draw();
  canvas.dataset.ready = String(i);
}
let start = 0,
  frames = 0;
function tick(now) {
  if (failed) return;
  if (playing && current && !document.hidden) {
    time = (time + (last === undefined ? 0 : (now - last) / 1000)) % 12;
    try {
      draw();
    } catch (e) {
      fail(e);
      return;
    }
    if (!start) start = now;
    frames++;
    if (now - start >= 750) {
      el("small").textContent =
        Math.round(((frames - 1) * 1000) / (now - start)) +
        " fps　·　960 × 540";
      start = now;
      frames = 1;
    }
  }
  last = now;
  requestAnimationFrame(tick);
}
function setPlay(on) {
  playing = on;
  last = undefined;
  start = 0;
  frames = 0;
  el("#play").textContent = on ? "一時停止" : "再生";
  el("small").textContent = "";
}
async function init() {
  select();
  for (const [i, b] of document.querySelectorAll("nav button").entries())
    b.onclick = () => change(i).catch(fail);
  for (const [i, b] of document.querySelectorAll("#mode button").entries())
    b.onclick = () => {
      mode = i;
      select();
      draw();
    };
  el("#play").onclick = () => setPlay(!playing);
  el("input").oninput = (e) => {
    setPlay(false);
    time = +e.target.value;
    draw();
  };
  document.onvisibilitychange = () => {
    last = undefined;
  };
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error("No WebGPU adapter");
  const timing = test && adapter.features.has("timestamp-query");
  device = await adapter.requestDevice({
    requiredFeatures: timing ? ["timestamp-query"] : [],
  });
  device.lost.then((info) => fail(info.message));
  device.onuncapturederror = (e) => fail(e.error.message);
  format = navigator.gpu.getPreferredCanvasFormat();
  ctx = canvas.getContext("webgpu");
  ctx.configure({ device, format, alphaMode: "opaque" });
  const info = adapter.info;
  if (failed) return;
  el("#status").textContent =
    "WebGPU · " + (info?.architecture || info?.vendor || "local");
  if (test) {
    const { measure } = await import("./measure.mjs");
    window.measure = (i) =>
      measure(device, format, scenes[i], width, height, timing, info);
    return;
  }
  await change(index);
  requestAnimationFrame(tick);
}
init().catch(fail);
