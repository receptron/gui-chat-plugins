// Usage: node yui-gnm-compare.mjs previous.html current.html compare.html
// Both inputs must be trusted, standalone Yui III viewers generated locally.
import { readFileSync, writeFileSync } from "node:fs";
const [previous, current, output] = process.argv.slice(2);
if (!previous || !current || !output)
  throw new Error("Expected previous, current and output HTML paths");
const viewers = [previous, current].map((path) => {
  const html = readFileSync(path, "utf8");
  if (
    !html.includes("Yui III") ||
    !html.includes('id="amount"') ||
    !html.includes('id="yaw"')
  )
    throw new Error("Expected a Yui III viewer: " + path);
  return html;
});
const data = JSON.stringify(viewers).replaceAll("<", "\\u003c");
writeFileSync(
  output,
  String.raw`<!doctype html>
<html lang="ja">
  <meta charset="utf-8" /><meta
    name="viewport"
    content="width=device-width,initial-scale=1"
  /><title>Yui III · 笑顔の比較</title>
  <style>
    * {
      box-sizing: border-box;
    }
    body {
      background: #f7f3ed;
      color: #392b22;
      font: 15px system-ui;
      margin: 0 auto;
      padding: 2.5vh 2vw;
      max-width: 1440px;
    }
    header,
    section,
    nav,
    label {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
    }
    header {
      justify-content: space-between;
      margin-bottom: 2vh;
    }
    b {
      font: italic 34px Georgia;
    }
    small {
      letter-spacing: 0.12em;
    }
    figure {
      position: relative;
      overflow: hidden;
      margin: 0;
      width: min(47vw, 66vh);
      aspect-ratio: 1;
      background: #bba799;
      border-radius: 16px;
    }
    iframe {
      position: absolute;
      inset: 0;
      border: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }
    figcaption {
      position: absolute;
      top: 12px;
      left: 12px;
      background: #fff9efde;
      padding: 6px 14px;
      border-radius: 20px;
    }
    nav {
      margin-top: 2vh;
      flex-wrap: wrap;
    }
    button {
      border: 1px solid #cbb8a7;
      background: #fffcf7;
      color: inherit;
      padding: 9px 18px;
      border-radius: 18px;
      font: inherit;
      cursor: pointer;
    }
    button[aria-pressed="true"],
    #play {
      background: #244940;
      color: white;
    }
    input {
      accent-color: #244940;
      width: clamp(130px, 24vw, 340px);
    }
    output {
      min-width: 46px;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    @media (max-width: 650px) {
      nav,
      section,
      label {
        gap: 6px;
      }
      button {
        padding: 7px 11px;
      }
      figcaption {
        font-size: 12px;
        left: 4px;
        top: 4px;
        padding: 3px 7px;
      }
      small {
        font-size: 10px;
      }
    }
  </style>
  <header><b>Yui III</b><small id="state">読み込み中…</small></header>
  <section>
    <figure>
      <iframe title="前回"></iframe>
      <figcaption>前回</figcaption>
    </figure>
    <figure>
      <iframe title="今回"></iframe>
      <figcaption>今回</figcaption>
    </figure>
  </section>
  <nav>
    <button id="play">再生</button><button data-y="-45">左45°</button
    ><button data-y="0">正面</button><button data-y="45">右45°</button
    ><button id="zoom" aria-pressed="false">口元を拡大</button>
  </nav>
  <nav>
    <label
      >笑顔<input
        id="amount"
        type="range"
        min="0"
        max="100"
        step=".1"
        value="100" /><output></output></label
    ><label
      >角度<input
        id="yaw"
        type="range"
        min="-90"
        max="90"
        value="0" /><output></output
    ></label>
  </nav>
  <script>
    const frames = [...document.querySelectorAll("iframe")],
      $ = (id) => document.getElementById(id);
    let ready = false,
      playing = false,
      zoom = false,
      phase = 0,
      last;
    const t = $("amount"),
      y = $("yaw");
    if (location.hash === "#right45") y.value = "45";
    function draw() {
      if (!ready) return;
      t.nextElementSibling.value = Math.round(+t.value) + "%";
      y.nextElementSibling.value = y.value + "°";
      for (const f of frames) {
        const doc = f.contentDocument,
          a = doc.getElementById("amount");
        a.value = t.value;
        doc.getElementById("yaw").value = y.value;
        a.oninput();
        f.style.transformOrigin =
          50 - 39 * Math.sin((y.value * Math.PI) / 180) + "% 71%";
        f.style.transform = zoom ? "scale(2.6)" : "none";
      }
    }
    function pause() {
      playing = false;
      $("play").textContent = "再生";
    }
    function tick(now) {
      if (!playing) return;
      phase += (Math.min(80, now - last) * Math.PI) / 3300;
      last = now;
      t.value = 50 - 50 * Math.cos(phase);
      draw();
      requestAnimationFrame(tick);
    }
    $("play").onclick = () => {
      if (playing) return pause();
      if (!ready) return;
      phase = Math.acos(1 - t.value / 50);
      last = performance.now();
      playing = true;
      $("play").textContent = "停止";
      requestAnimationFrame(tick);
    };
    $("zoom").onclick = () => {
      zoom = !zoom;
      $("zoom").setAttribute("aria-pressed", zoom);
      draw();
    };
    for (const b of document.querySelectorAll("[data-y]"))
      b.onclick = () => {
        y.value = b.dataset.y;
        draw();
      };
    t.oninput = () => {
      pause();
      draw();
    };
    y.oninput = draw;
    frames.forEach(
      (f, i) =>
        (f.srcdoc = ${data}[i].replace(
          "<main>",
          "<style>header,footer{display:none}main{min-height:0}</style><main>",
        )),
    );
    const init = setInterval(() => {
      if (frames.every((f) => f.contentWindow.ready)) {
        clearInterval(init);
        ready = true;
        $("state").textContent =
          "笑顔の比較  /  " +
          frames[1].contentDocument.getElementById("status").textContent;
        draw();
      }
    }, 120);
  </script>
</html>
`,
);
