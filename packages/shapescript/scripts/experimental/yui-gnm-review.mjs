// node yui-gnm-review.mjs previous.html current.html review.html front-reference.png [laugh-reference.png]
// Only use trusted locally generated viewers. Both run in this page's origin.
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const [previous, current, output, reference, laughReference] =
  process.argv.slice(2);
if (!reference)
  throw new Error("Expected previous, current, output and reference paths");
const viewers = [previous, current].map((path) => {
  const html = readFileSync(path, "utf8");
  if (!html.includes("Yui III") || !html.includes('id="glance"'))
    throw new Error("Expected a standalone Yui III viewer");
  return html.replace(
    "<main>",
    "<style>header,footer{visibility:hidden}</style><main>",
  );
});
const data = JSON.stringify({
  viewers,
  laugh: laughReference
    ? {
        name: basename(laughReference),
        src:
          "data:image/png;base64," +
          readFileSync(laughReference).toString("base64"),
      }
    : null,
  sources: [reference, previous, current].map((path) => basename(path)),
}).replaceAll("<", "\\u003c");
writeFileSync(
  output,
  `<!doctype html>
<html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Yui III · 表情の検討</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1510px;padding:20px 3vw 45px;background:#f7f4ee;color:#372f29;font:15px system-ui}
header,nav,article,label{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
header{justify-content:space-between}h1{font:italic 32px Georgia;margin:0}small,output{font-variant-numeric:tabular-nums;color:#665647}
main{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:14px auto;width:min(100%,155vh)}
figure{margin:0;min-width:0}figcaption{text-align:center;margin-bottom:6px}
section{aspect-ratio:520/575;overflow:hidden;position:relative;border-radius:12px;background:#ede5da;cursor:crosshair}
iframe,img{border:none;pointer-events:none;position:absolute;transform-origin:0 0}
iframe{width:840px;height:1020px;left:-160px;top:-92px}img{width:520px;height:575px}
.scene{position:absolute;inset:0;transform-origin:0 0;pointer-events:none}
i{position:absolute;width:20px;height:20px;line-height:18px;text-align:center;border-radius:50%;background:#c14e30;color:white;border:1px solid white;pointer-events:none;transform:translate(-50%,-50%);font-size:11px}
nav{justify-content:center;margin:12px 0}button,select,input,textarea{font:inherit;color:inherit;accent-color:#24554c}
button,select{padding:6px 13px;border:1px solid #c9bcad;border-radius:18px;background:#fffcf7;cursor:pointer}
button:hover,button[aria-pressed=true],#save{background:#24554c;color:white}
button:disabled{opacity:.5;cursor:default}output{min-width:52px}input{width:clamp(110px,20vw,290px)}
aside{margin:20px auto;max-width:960px;border-top:1px solid #d2c6b7}
article{margin-top:8px}textarea{flex:1;min-width:180px;background:white;border:1px solid #c9bcad;border-radius:8px;padding:8px}
@media(max-width:720px){main{display:flex;overflow-x:auto;scroll-snap-type:x mandatory}figure{flex:0 0 77vw;scroll-snap-align:center}body{font-size:13px}button,select{padding:6px 9px}}
</style>
<header><h1>Yui III <small> / Review</small></h1><small id="state">読み込み中…</small></header>
<main>
<figure><figcaption>原画 · 正面</figcaption><section><div class="scene"><img alt="正面の原画" src="data:image/png;base64,${readFileSync(reference).toString("base64")}"></div></section></figure>
<figure><figcaption>前回</figcaption><section><div class="scene"><iframe title="前回"></iframe></div></section></figure>
<figure><figcaption>今回</figcaption><section><div class="scene"><iframe title="今回"></iframe></div></section></figure>
</main>
<nav>
<button data-id="rest">基本</button><button data-id="glance">微笑み</button><button data-id="wink">ウインク</button><button data-id="wonder">驚き</button><button data-id="joy">笑顔</button>${laughReference ? '<button data-id="portrait">原画の笑顔</button>' : ""}
<select id="zoom" aria-label="拡大"><option value="face">全体</option><option value="eyes">目元 ×2</option><option value="lips">口元 ×2</option></select>
<select id="mode" aria-label="表示"><option value="full">完成色</option><option value="hair">髪なし</option><option value="clay">形状のみ</option><option value="regions">部位別（新版）</option><option value="wire">ワイヤー（新版）</option><option value="normals">法線（新版）</option></select></nav>
<nav><label>笑顔<input type="range" id="amount" min="0" max="100" step=".1" value="0"><output></output></label>
<label>角度<input type="range" id="yaw" min="-90" max="90" value="0"><output></output></label>
<label>原画を重ねる<input id="blend" type="range" min="0" max="100" value="0"></label><button data-y="-45">左45°</button><button data-y="0">正面</button><button data-y="45">右45°</button></nav>
<aside><p>気になる箇所をクリックしてメモを追加。番号ボタンでその表情と角度に戻れます。閉じる前にメモを保存してください。</p>
<div id="notes"></div><nav><button id="copy">メモをコピー</button><button id="save">JSON を保存</button><small id="msg" role="status"></small></nav></aside>
<script>(${review.toString()})(${data})</script></html>`,
);

function review({ viewers, sources, laugh }) {
  const $ = (id) => document.getElementById(id);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const frames = all("iframe"),
    panels = all("section"),
    pins = [];
  const controls = ["amount", "yaw", "zoom", "mode"];
  let ready = false,
    expression = "rest",
    number = 0,
    mode = "full";
  const pose = () => ({
    expression,
    amount: +$("amount").value,
    yaw: +$("yaw").value,
    zoom: $("zoom").value,
    mode: $("mode").value,
  });
  // Pupil centres measured on the 520px neutral plates. Keep jaw and
  // mouth out of the similarity fit so errors there remain visible.
  const overlay = panels[0].querySelector("img").cloneNode();
  overlay.alt = "";
  overlay.style.transformOrigin = "179px 251px";
  function alignReference() {
    const [[x, y], [rightX, rightY]] = frames[1].contentWindow.yuiPupils ?? [
      [178, 250],
      [340, 250],
    ];
    const dx = rightX - x,
      dy = rightY - y;
    const angle = Math.atan2(dy, dx) - Math.atan2(-5, 161);
    const scale = Math.hypot(dx, dy) / Math.hypot(161, 5);
    overlay.style.transform =
      "translate(" +
      (x - 179) +
      "px," +
      (y - 251) +
      "px) rotate(" +
      angle +
      "rad) scale(" +
      scale +
      ")";
  }
  panels[2].firstElementChild.appendChild(overlay);
  $("blend").oninput = layout;
  const plate = panels[0].querySelector("img");
  const frontSrc = plate.src;
  let showingLaugh = false;
  function layout() {
    const portrait = !!laugh && expression === "portrait";
    if (portrait !== showingLaugh) {
      showingLaugh = portrait;
      plate.src = overlay.src = portrait ? laugh.src : frontSrc;
      plate.alt = panels[0].previousElementSibling.textContent = portrait
        ? "原画 · 笑顔"
        : "原画 · 正面";
      // Match the eye span of YuiLaugh (290 x 318) without stretching.
      for (const image of [plate, overlay]) {
        image.style.width = portrait ? "542px" : "";
        image.style.height = portrait ? "auto" : "";
        image.style.left = portrait ? "-46px" : "";
        image.style.top = portrait ? "31px" : "";
      }
      if (portrait) overlay.style.transform = "none";
      else alignReference();
    }
    $("blend").disabled =
      (!portrait && expression !== "rest") || pose().yaw !== 0;
    overlay.style.opacity = $("blend").disabled ? 0 : $("blend").value / 100;
    const { zoom, yaw } = pose();
    panels.forEach((panel, i) => {
      const scale = panel.getBoundingClientRect().width / 520;
      // Reproduce the fixed 520×575 crop from the 840×1020 portrait sheet.
      const offset = i ? Math.sin((yaw * Math.PI) / 180) * 192 : 0;
      const x =
        zoom === "face" ? 0 : Math.max(-520, Math.min(0, -260 + 2 * offset));
      const y = zoom === "face" ? 0 : zoom === "eyes" ? -210 : -540;
      panel.firstElementChild.style.transform =
        "scale(" +
        scale +
        ") translate(" +
        x +
        "px," +
        y +
        "px) scale(" +
        (zoom === "face" ? 1 : 2) +
        ")";
      panel.querySelectorAll("i").forEach((el) => el.remove());
      const el = panel
        .querySelector(i ? "iframe" : "img")
        .getBoundingClientRect();
      const bounds = panel.getBoundingClientRect();
      for (const pin of pins) {
        if (
          pin.panel !== i ||
          (!i && pin.source !== (portrait ? laugh.name : sources[0])) ||
          (i && JSON.stringify(pin.pose) !== JSON.stringify(pose()))
        )
          continue;
        const dot = document.createElement("i");
        dot.textContent = pin.id;
        dot.style.left = el.left - bounds.left + pin.u * el.width + "px";
        dot.style.top = el.top - bounds.top + pin.v * el.height + "px";
        panel.append(dot);
      }
    });
  }
  function draw(changeExpression = false) {
    if (!ready) return;
    const state = pose();
    for (const frame of frames) {
      const get = (id) => frame.contentDocument.getElementById(id);
      if (mode !== state.mode) {
        if (["regions", "wire", "normals"].includes(mode))
          frame.contentWindow.yuiInspectMode?.("full");
        else if (mode !== "full") get(mode).click();
        if (["regions", "wire", "normals"].includes(state.mode))
          frame.contentWindow.yuiInspectMode?.(state.mode);
        else if (state.mode !== "full") get(state.mode).click();
      }
      if (changeExpression && expression !== "manual") {
        get(expression).click();
        $("amount").value = get("amount").value;
      }
      get("yaw").value = state.yaw;
      if (expression === "manual") {
        get("amount").value = state.amount;
        get("amount").dispatchEvent(new Event("input"));
      } else get("yaw").oninput();
    }
    mode = state.mode;
    all("[data-id]").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.id === expression)),
    );
    $("amount").nextElementSibling.value = $("amount").value + "%";
    $("yaw").nextElementSibling.value = state.yaw + "°";
    layout();
  }
  all("[data-id]").forEach(
    (b) =>
      (b.onclick = () => {
        expression = b.dataset.id;
        if (expression === "portrait" || expression === "rest")
          $("yaw").value = 0;
        draw(true);
      }),
  );
  all("[data-y]").forEach(
    (b) =>
      (b.onclick = () => {
        $("yaw").value = b.dataset.y;
        draw();
      }),
  );
  for (const key of controls)
    $(key).oninput = () => {
      if (key === "amount") expression = "manual";
      draw();
    };
  function annotate(e, panel, i) {
    if (!ready) return;
    const r = panel.querySelector(i ? "iframe" : "img").getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width,
      v = (e.clientY - r.top) / r.height;
    if (u < 0 || v < 0 || u > 1 || v > 1) return;
    const pin = {
      id: ++number,
      panel: i,
      source: !i && showingLaugh ? laugh.name : sources[i],
      pose: pose(),
      u,
      v,
      x: Math.round(u * (i ? 840 : showingLaugh ? 290 : 520)),
      y: Math.round(v * (i ? 1020 : showingLaugh ? 318 : 575)),
      note: "",
    };
    if (i) pin.hit = frames[i - 1].contentWindow.inspectYui?.(pin.x, pin.y);
    pins.push(pin);
    const row = document.createElement("article"),
      go = document.createElement("button"),
      comment = document.createElement("textarea"),
      del = document.createElement("button");
    go.textContent =
      "#" +
      pin.id +
      " " +
      panel.previousElementSibling.textContent +
      " · " +
      pin.pose.yaw +
      "°" +
      (pin.hit ? " · " + pin.hit.name : "");
    go.onclick = () => {
      expression = pin.pose.expression;
      controls.forEach((key) => ($(key).value = pin.pose[key]));
      draw(true);
      panel.scrollIntoView({ block: "center", inline: "center" });
    };
    comment.rows = 1;
    comment.placeholder = "修正したい点";
    comment.oninput = () => (pin.note = comment.value);
    del.textContent = "削除";
    del.onclick = () => {
      pins.splice(pins.indexOf(pin), 1);
      row.remove();
      layout();
    };
    row.append(go, comment, del);
    $("notes").append(row);
    comment.focus({ preventScroll: true });
    layout();
  }
  panels.forEach((panel, i) => (panel.onclick = (e) => annotate(e, panel, i)));
  const serialize = () =>
    JSON.stringify(
      {
        sources: laugh ? [...sources, laugh.name] : sources,
        coordinates:
          "Top-left origin. u,v normalized. x,y CSS px in front 520x575, laugh 290x318 or viewer 840x1020.",
        pins,
      },
      null,
      2,
    );
  $("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(serialize());
      $("msg").textContent = "コピーしました";
    } catch {
      $("msg").textContent = "コピーできません。JSON を保存してください。";
    }
  };
  $("save").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([serialize()], { type: "application/json" }),
    );
    a.download = "Yui-review.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  window.onresize = layout;
  layout();
  frames.forEach((f, i) => (f.srcdoc = viewers[i]));
  const waiting = setInterval(() => {
    if (!frames.every((f) => f.contentWindow.ready)) return;
    clearInterval(waiting);
    alignReference();
    ready = true;
    draw(true);
    $("state").textContent =
      frames[1].contentDocument.getElementById("status").textContent;
  }, 100);
  setTimeout(() => {
    if (!ready)
      $("state").textContent =
        "読み込みに時間がかかっています。WebGPU の設定をご確認ください。";
  }, 15000);
}
