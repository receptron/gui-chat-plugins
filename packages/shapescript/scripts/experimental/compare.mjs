#!/usr/bin/env node
// Compares two directories of renders of the same scenes, frame by frame, and writes
// metrics.json and a single-file Japanese report (index.html, images embedded, no network).
//
//   node compare.mjs <deps> <dirA> <dirB> <out> [names]
//
// <deps>   a directory whose node_modules has pngjs
// <dirA>   <name>.png (0s) and <name>-1.png (1s), by default labelled WebGL
// <dirB>   the same names, by default labelled Dawn WebGPU
// <out>    where metrics.json and index.html go (created if absent)
// [names]  optional directory whose file stems are the expected names (<name>.shape), so a
//          scene neither side rendered is still listed as missing
// Labels: COMPARE_LABELS="A,B" in the environment.
// EXTRA_TIME=8 in the environment (a positive integer) adds a third time, from <name>-8.png.
import { createRequire } from "node:module";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [depsDir, dirA, dirB, outDir, namesDir] = process.argv.slice(2);
if (!outDir) {
  console.error("usage: node compare.mjs <deps> <dirA> <dirB> <out> [names]");
  process.exit(2);
}
const { PNG } = createRequire(
  pathToFileURL(join(resolve(depsDir), "package.json")),
)("pngjs");
const labels = (process.env.COMPARE_LABELS ?? "WebGL,Dawn WebGPU")
  .split(",")
  .slice(0, 2);
const TIMES = [
  { time: 0, suffix: "" },
  { time: 1, suffix: "-1" },
];
const extraTime = process.env.EXTRA_TIME;
if (extraTime !== undefined && extraTime !== "") {
  if (!/^[1-9]\d*$/.test(extraTime) || extraTime === "1") {
    console.error(
      `EXTRA_TIME must be a positive integer other than 1 (got "${extraTime}")`,
    );
    process.exit(2);
  }
  TIMES.push({ time: Number(extraTime), suffix: `-${extraTime}` });
}
// The suffixes a later frame's file name ends with: "-1", and "-8" with EXTRA_TIME=8.
const LATER = new RegExp(
  `(?:${TIMES.slice(1)
    .map(({ suffix }) => suffix)
    .join("|")})$`,
);
const THRESHOLD = 10;

const stems = (dir, ext) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter(
          (file) =>
            !file.startsWith(".") &&
            (!ext || extname(file).toLowerCase() === ext),
        )
        .map((file) => basename(file, extname(file)))
    : [];
const metadata = join(dirB, "dawn.json");
const timings = existsSync(metadata)
  ? JSON.parse(readFileSync(metadata, "utf8"))
  : [];
const expected = namesDir ? stems(namesDir) : timings.map((row) => row.name);
// "<name>-1" is the 1s frame of <name>, unless <name>-1 is itself an expected name.
// The same goes for the extra time's suffix.
const rendered = [...stems(dirA, ".png"), ...stems(dirB, ".png")].map((stem) =>
  expected.includes(stem) ? stem : stem.replace(LATER, ""),
);
const names = [...new Set([...expected, ...rendered])].sort();

// status: ok | blank (every pixel the same RGBA) | missing | unreadable
const load = (dir, file) => {
  const path = join(dir, file);
  if (!existsSync(path)) return { file, status: "missing" };
  const bytes = readFileSync(path);
  try {
    const { width, height, data } = PNG.sync.read(bytes);
    let blank = true;
    for (let i = 4; i < data.length && blank; i++)
      blank = data[i] === data[i & 3];
    return { file, status: blank ? "blank" : "ok", width, height, data, bytes };
  } catch (error) {
    return {
      file,
      status: "unreadable",
      error: String(error.message ?? error),
      bytes,
    };
  }
};

const round = (value) => Math.round(value * 1e4) / 1e4;
// RGB only (alpha is not compared): mean absolute channel error, and the share of pixels
// whose largest channel error is above THRESHOLD.
const diff = (a, b) => {
  let sum = 0;
  let over = 0;
  const pixels = a.width * a.height;
  for (let i = 0; i < pixels * 4; i += 4) {
    const r = Math.abs(a.data[i] - b.data[i]);
    const g = Math.abs(a.data[i + 1] - b.data[i + 1]);
    const bl = Math.abs(a.data[i + 2] - b.data[i + 2]);
    sum += r + g + bl;
    if (Math.max(r, g, bl) > THRESHOLD) over++;
  }
  return {
    meanAbsError: round(sum / (pixels * 3)),
    pctOverThreshold: round((over / pixels) * 100),
  };
};

const frames = [];
const view = []; // the same frames, with the image bytes, for the page
for (const name of names) {
  const result = timings.find((row) => row.name === name);
  const sample = {
    name,
    frames: [],
    median: result?.median,
    gaps: result?.gaps,
  };
  view.push(sample);
  for (const { time, suffix } of TIMES) {
    const sides = [
      load(dirA, `${name}${suffix}.png`),
      load(dirB, `${name}${suffix}.png`),
    ];
    const flags = sides.flatMap((side, i) =>
      side.status === "ok" ? [] : [`${i ? "b" : "a"}:${side.status}`],
    );
    const decoded = sides.every((side) => side.data);
    const sameSize =
      decoded &&
      sides[0].width === sides[1].width &&
      sides[0].height === sides[1].height;
    if (decoded && !sameSize) flags.push("size-mismatch");
    const metrics = sameSize
      ? diff(sides[0], sides[1])
      : { meanAbsError: null, pctOverThreshold: null };
    const describe = ({ file, status, width, height, error }) => ({
      file,
      status,
      width,
      height,
      error,
    });
    const frame = {
      name,
      time,
      ...metrics,
      flags,
      a: describe(sides[0]),
      b: describe(sides[1]),
    };
    frames.push(frame);
    const src = (side) =>
      side.bytes?.length
        ? `data:image/png;base64,${side.bytes.toString("base64")}`
        : null;
    sample.frames.push({
      ...frame,
      a: { ...frame.a, src: src(sides[0]) },
      b: { ...frame.b, src: src(sides[1]) },
    });
  }
}

const report = {
  generated: new Date().toISOString(),
  labels: { a: labels[0], b: labels[1] },
  threshold: THRESHOLD,
  metrics: {
    meanAbsError: "mean absolute RGB channel error, 0..255",
    pctOverThreshold: `% of pixels whose largest RGB channel error is above ${THRESHOLD}`,
  },
  summary: {
    names: names.length,
    frames: frames.length,
    compared: frames.filter((frame) => frame.meanAbsError !== null).length,
    flagged: frames.filter((frame) => frame.flags.length).length,
  },
  frames,
};

const page = (data) => `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mulmo3D 描画比較</title>
<style>
:root{--bg:#0d1117;--panel:#151b24;--line:#263041;--text:#e6ebf2;--dim:#8a96a8;--a:#f5b942;--b:#4cc9f0;--bad:#ff6b6b;
  font-family:"Hiragino Sans","Yu Gothic UI","Noto Sans JP",system-ui,sans-serif}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);height:100vh;display:grid;grid-template:auto 1fr/280px 1fr;font-size:14px}
header{grid-column:1/3;display:flex;flex-wrap:wrap;gap:12px 24px;align-items:center;padding:12px 20px;background:var(--panel);border-bottom:1px solid var(--line)}
h1{font-size:16px;margin:0;font-weight:600;letter-spacing:.02em}
h1 .a{color:var(--a)} h1 .b{color:var(--b)} h1 small{color:var(--dim);font-weight:400;margin-left:10px;font-size:12px}
.controls{display:flex;flex-wrap:wrap;gap:16px;margin-left:auto}
.seg{display:flex;align-items:center;gap:8px;color:var(--dim);font-size:12px}
.seg div{display:flex;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:2px}
button{font:inherit;color:var(--dim);background:none;border:0;border-radius:6px;padding:5px 12px;cursor:pointer}
button:hover{color:var(--text)} button.on{background:#2b3b55;color:#fff}
aside{overflow:auto;border-right:1px solid var(--line);background:var(--panel)}
.item{display:block;width:100%;text-align:left;border-radius:0;padding:10px 16px;border-bottom:1px solid var(--line);border-left:3px solid transparent}
.item.on{background:#1d2635;border-left-color:var(--b)}
.item b{display:block;color:var(--text);font-weight:600;margin-bottom:4px;word-break:break-all}
.item span{display:grid;grid-template-columns:32px 1fr;font-size:12px;line-height:1.6;font-variant-numeric:tabular-nums}
.item i{font-style:normal} .item i+i{text-align:right}
.item .bad{color:var(--bad)}
main{overflow:auto;padding:20px;min-width:0}
.head{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:16px}
.head h2{margin:0 8px 0 0;font-size:20px}
.chip{background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:4px 12px;font-size:12px;color:var(--dim);font-variant-numeric:tabular-nums}
.chip strong{color:var(--text);font-size:14px;margin-left:6px}
.chip.bad{border-color:var(--bad);color:var(--bad)}
.tag{font-size:12px;font-weight:600;padding:3px 10px;border-radius:6px;background:rgba(13,17,23,.8)}
.tag.a{color:var(--a)} .tag.b{color:var(--b)}
img{display:block;max-width:100%;height:auto;background:repeating-conic-gradient(#222b38 0 25%,#1a212c 0 50%) 0 0/16px 16px}
.full img,.full .wipe{max-width:none}
.wipe{position:relative;width:fit-content;max-width:100%;border:1px solid var(--line);border-radius:6px;overflow:hidden;cursor:ew-resize;touch-action:none;user-select:none}
.wipe .over{position:absolute;inset:0;clip-path:inset(0 0 0 var(--x))}
.wipe .over img{width:100%;height:100%}
.wipe .bar{position:absolute;top:0;bottom:0;left:var(--x);width:2px;margin-left:-1px;background:#fff;box-shadow:0 0 6px #000}
.wipe .bar::after{content:"⇆";position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:34px;height:34px;border-radius:50%;background:#fff;color:#111;display:grid;place-items:center;font-size:16px;box-shadow:0 2px 8px rgba(0,0,0,.6)}
.wipe .tag{position:absolute;top:10px;pointer-events:none} .wipe .tag.a{left:10px} .wipe .tag.b{right:10px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}
.full .pair{grid-template-columns:max-content max-content}
figure{margin:0;min-width:0} figcaption{margin-bottom:8px;display:flex;gap:10px;align-items:center;color:var(--dim);font-size:12px}
figure img{border:1px solid var(--line);border-radius:6px}
.none{border:1px dashed var(--line);border-radius:6px;padding:60px 20px;text-align:center;color:var(--dim)}
.note{color:var(--dim);font-size:12px;margin-top:14px;line-height:1.7}
</style>
<header>
  <h1><span class="a"></span> ／ <span class="b"></span> 描画比較<small id="sum"></small></h1>
  <div class="controls">
    <div class="seg">時刻<div id="time"></div></div>
    <div class="seg">表示<div id="mode"></div></div>
    <div class="seg">大きさ<div id="size"></div></div>
  </div>
</header>
<aside id="list"></aside>
<main id="main"></main>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
<script>
var D = JSON.parse(document.getElementById("data").textContent);
var S = { i: 0, t: 0, mode: "wipe", full: false, x: 50 };
// index.html#<name>/<time>/<wipe|pair> opens on that frame (time: 0, 1 or the extra one).
var hash = decodeURIComponent(location.hash.slice(1)).split("/");
D.samples.forEach(function (sample, i) { if (sample.name === hash[0]) S.i = i; });
D.times.forEach(function (time, i) { if (hash[1] === String(time)) S.t = i; });
if (hash[2] === "pair") S.mode = "pair";
var STATUS = { missing: "画像なし", blank: "空白(全画素が同色)", unreadable: "読み込めない" };
function el(tag, cls, text) {
  var node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
function flagText(flag) {
  if (flag === "size-mismatch") return "サイズ不一致";
  var part = flag.split(":");
  return D.labels[part[0]] + ": " + STATUS[part[1]];
}
function num(value, unit) { return value == null ? "—" : value.toFixed(2) + unit; }
function seg(id, options, key) {
  var box = document.getElementById(id);
  box.textContent = "";
  options.forEach(function (option) {
    var button = el("button", S[key] === option[0] ? "on" : "", option[1]);
    button.onclick = function () { S[key] = option[0]; render(); };
    box.appendChild(button);
  });
}
function image(side) {
  if (!side.src) return el("div", "none", STATUS[side.status]);
  var img = el("img");
  img.src = side.src;
  img.draggable = false;
  return img;
}
function wipe(frame) {
  var box = el("div", "wipe");
  var over = el("div", "over");
  box.appendChild(image(frame.a));
  over.appendChild(image(frame.b));
  box.appendChild(over);
  box.appendChild(el("div", "bar"));
  box.appendChild(el("span", "tag a", D.labels.a));
  box.appendChild(el("span", "tag b", D.labels.b));
  box.style.setProperty("--x", S.x + "%");
  function move(event) {
    var rect = box.getBoundingClientRect();
    S.x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
    box.style.setProperty("--x", S.x + "%");
  }
  box.onpointerdown = function (event) { box.setPointerCapture(event.pointerId); move(event); };
  box.onpointermove = function (event) { if (box.hasPointerCapture(event.pointerId)) move(event); };
  return box;
}
function pair(frame) {
  var box = el("div", "pair");
  ["a", "b"].forEach(function (key) {
    var side = frame[key];
    var figure = el("figure");
    var caption = el("figcaption");
    caption.appendChild(el("span", "tag " + key, D.labels[key]));
    caption.appendChild(el("span", "", side.file + (side.width ? "  " + side.width + "×" + side.height : "")));
    figure.appendChild(caption);
    figure.appendChild(image(side));
    box.appendChild(figure);
  });
  return box;
}
function render() {
  seg("time", D.times.map(function (time, i) { return [i, time + "秒"]; }), "t");
  seg("mode", [["wipe", "ワイプ"], ["pair", "左右に並べる"]], "mode");
  seg("size", [[false, "幅に合わせる"], [true, "原寸"]], "full");
  var list = document.getElementById("list");
  list.textContent = "";
  D.samples.forEach(function (sample, i) {
    var item = el("button", "item" + (i === S.i ? " on" : ""));
    item.appendChild(el("b", "", sample.name));
    sample.frames.forEach(function (frame) {
      var row = el("span", frame.flags.length ? "bad" : "");
      row.appendChild(el("i", "", frame.time + "秒"));
      row.appendChild(el("i", "", frame.flags.length ? frame.flags.map(flagText).join("、") : num(frame.meanAbsError, "") + " / " + num(frame.pctOverThreshold, "%")));
      item.appendChild(row);
    });
    item.onclick = function () { S.i = i; render(); };
    list.appendChild(item);
  });
  var main = document.getElementById("main");
  main.textContent = "";
  main.className = S.full ? "full" : "";
  var sample = D.samples[S.i];
  if (!sample) { main.appendChild(el("div", "none", "比較する画像がありません")); return; }
  var frame = sample.frames[S.t];
  var head = el("div", "head");
  head.appendChild(el("h2", "", sample.name + "(" + frame.time + "秒)"));
  [["RGB平均絶対誤差(0〜255)", num(frame.meanAbsError, "")], ["誤差が" + D.threshold + "を超える画素", num(frame.pctOverThreshold, "%")]].forEach(function (metric) {
    var chip = el("span", "chip", metric[0]);
    chip.appendChild(el("strong", "", metric[1]));
    head.appendChild(chip);
  });
  frame.flags.forEach(function (flag) { head.appendChild(el("span", "chip bad", flagText(flag))); });
  main.appendChild(head);
  if (sample.median != null) main.appendChild(el("p","note","Dawn の描画時間（姿勢更新・読み戻しを含む10回の中央値） "+sample.median.toFixed(2)+" ms"));
  (sample.gaps || []).forEach(function(gap){main.appendChild(el("p","note","未対応項目 "+gap));});
  var both = frame.a.src && frame.b.src;
  main.appendChild(S.mode === "wipe" && both ? wipe(frame) : pair(frame));
  var note = S.mode === "wipe" && both ? "画像の上をドラッグすると境界が動きます。左が " + D.labels.a + "、右が " + D.labels.b + " です。" : "";
  if (S.mode === "wipe" && !both) note = "片方の画像がないため、左右に並べて表示しています。";
  main.appendChild(el("p", "note", note + " ↑↓でシーン、" + D.times.join(" / ") + " で時刻を切り替えられます。誤差はRGBのみで計算し、アルファは比べていません。"));
  var active = list.querySelector(".on");
  if (active) active.scrollIntoView({ block: "nearest" });
}
document.querySelector("h1 .a").textContent = D.labels.a;
document.querySelector("h1 .b").textContent = D.labels.b;
document.getElementById("sum").textContent = D.summary.names + " シーン・" + D.summary.frames + " フレーム中 " + D.summary.compared + " を比較、要確認 " + D.summary.flagged + "(" + new Date(D.generated).toLocaleString("ja-JP") + ")";
document.onkeydown = function (event) {
  if (event.key === "ArrowDown") S.i = Math.min(D.samples.length - 1, S.i + 1);
  else if (event.key === "ArrowUp") S.i = Math.max(0, S.i - 1);
  else if (D.times.map(String).indexOf(event.key) >= 0) S.t = D.times.map(String).indexOf(event.key);
  else return;
  event.preventDefault();
  render();
};
render();
</script>
`;

mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "metrics.json"),
  `${JSON.stringify(report, null, 2)}\n`,
);
const { frames: _frames, ...shared } = report;
writeFileSync(
  join(outDir, "index.html"),
  page({ ...shared, times: TIMES.map(({ time }) => time), samples: view }),
);

for (const frame of frames) {
  const values =
    frame.meanAbsError === null
      ? "-"
      : `mean ${frame.meanAbsError}  >${THRESHOLD}: ${frame.pctOverThreshold}%`;
  console.log(
    `${frame.name} @${frame.time}s  ${values}  ${frame.flags.join(" ")}`,
  );
}
const { summary } = report;
console.log(
  `${summary.compared}/${summary.frames} frames compared, ${summary.flagged} flagged -> ${resolve(outDir, "index.html")}`,
);
