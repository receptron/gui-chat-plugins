import { describeTrend, meterTrend } from "./meterTrend";
import { phases, type FrameProfile } from "./frameProfile";
import type { RenderTimings } from "./benchmark";

const labels = [
  "Pose",
  "Scene",
  "Shadows",
  "Secondary views",
  "Volumes",
  "Finish",
  "Readback + PNG",
];
const colors = [
  "#7289ff",
  "#28c4a3",
  "#ab79ed",
  "#42b4f3",
  "#ffaf57",
  "#f36b87",
  "#8da6bc",
];
const ms = (value: number | null) =>
  value === null ? "unmeasured" : value.toFixed(2) + " ms";

// The first draw warms the renderer. Compare consecutive samples in request
// order, including backwards seeks. No external resources or JavaScript.
function comparisons(rows: FrameProfile[]) {
  const images = rows.slice(1, 65).map(({ requestedTime, light }) => {
    const url = light?.thumbnail;
    if (
      !light ||
      !url ||
      url.length > 128 * 1024 ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(url)
    )
      return "";
    return `<figure><img src="${url}" alt="Scene at ${requestedTime} seconds"><figcaption>${requestedTime} s · Y ${light.mean.toFixed(3)}</figcaption></figure>`;
  });
  const pairs = images
    .map((current, i) => {
      const previous = images[i - 1];
      if (!current || !previous) return "";
      const delta = rows[i + 1]?.light?.changeStops;
      if (delta == null) return "";
      return `<article>${previous}${current}<b class="${Math.abs(delta) >= 1 ? "jump" : ""}">${delta > 0 ? "+" : ""}${delta.toFixed(2)} stops</b></article>`;
    })
    .join("");
  if (!pairs && !images[0]) return "";
  return `<h2>Scene samples</h2><p>${pairs ? "Previous and current frames in request order. Scroll to compare more pairs. " : ""}Timings include thumbnail encoding.</p><div class="strip" tabindex="0">${pairs || images[0]}</div>`;
}

export function profileReport(
  file: string,
  width: number,
  height: number,
  render: RenderTimings,
  rows: FrameProfile[],
) {
  const name = file
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const legend = phases
    .map(
      (_, i) =>
        `<span><i style="background:${colors[i]}"></i>${labels[i]}</span>`,
    )
    .join("");
  const totals = rows.map((row) =>
    phases.reduce((sum, key) => sum + row.cpuMs[key], 0),
  );
  const max = Math.max(0.001, ...totals.slice(1));
  const trend = meterTrend(rows);
  const lightRows = rows
    .slice(1)
    .map(({ requestedTime, light }) => {
      if (!light) return "";
      const pct = (x: number) => (100 * x).toFixed(1) + "%";
      const delta = light.changeStops;
      return `<tr><td>${requestedTime} s</td><td>${light.mean.toFixed(3)}</td><td style="color:${Math.abs(delta ?? 0) >= 1 ? "#ffaf57" : "inherit"}">${delta === null ? "—" : delta.toFixed(2)}</td><td>${light.pixelDeltaY?.toFixed(4) ?? "—"}</td><td>${pct(light.nearBlack)}</td><td>${pct(light.nearWhite)}</td><td>${pct(light.clippedChannel)}</td></tr>`;
    })
    .join("");
  const lightTable = lightRows
    ? `<h2>Scene brightness</h2><strong>${trend ? describeTrend(trend) : ""}</strong><p>Steady means at least four consecutive final samples spanning ≤0.05 stops in mean Y, with mean absolute pixel ΔY ≤0.005 between each pair (linear Y from 0 to 1). Motion or cuts can cause jumps. These measurements cannot isolate reflection convergence.</p><p>Linear luminance after tone mapping, sampled without overlays. Amber marks a change of at least one stop. Timing includes sampling.</p><div style="overflow:auto"><table style="width:100%;min-width:540px;text-align:right"><thead><tr><th>Time</th><th>Mean Y</th><th>Δ stops</th><th>Pixel ΔY</th><th>Near black</th><th>Near white</th><th>Channel at max</th></tr></thead><tbody>${lightRows}</tbody></table></div>`
    : "";
  const frames = rows
    .map(({ cpuMs, requestedTime, gpuMs, programWork }, index) => {
      const scale = index === 0 ? Math.max(0.001, totals[0] ?? 0) : max;
      const bars = phases
        .map(
          (key, i) =>
            `<i title="${labels[i]} · ${ms(cpuMs[key])}" style="width:${(100 * cpuMs[key]) / scale}%;background:${colors[i]}"></i>`,
        )
        .join("");
      const stats = phases
        .map((key, i) => `<span>${labels[i]} <b>${ms(cpuMs[key])}</b></span>`)
        .join("");
      return `<details ${index === 1 ? "open" : ""}><summary><strong>${index === 0 ? "First" : requestedTime + " s"}</strong><span class="bar">${bars}</span><b>${ms(totals[index] ?? 0)}</b><b>${ms(gpuMs)}</b></summary><section>${stats}${programWork ? `<span>Included · ${programWork.compiles} compiles · ${programWork.links} links · submission ${ms(programWork.submissionMs)} · link status ${ms(programWork.linkStatusMs)}</span>` : ""}</section></details>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Frame profile · ${name}</title>
<style>
.strip{display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x proximity;padding-bottom:12px}
article{display:grid;grid-template-columns:1fr 1fr;gap:10px;flex:0 0 min(100%,540px);scroll-snap-align:start;background:#192737;padding:10px;border-radius:10px}
figure{margin:0;min-width:0;max-width:256px}figure img{width:100%;display:block;border-radius:5px}figcaption{margin-top:6px;font-size:13px;color:#aebed0}
article b{grid-column:1/-1;color:#5ed8bd}article b.jump{color:#ffaf57}
*{box-sizing:border-box}body{background:#0f1824;color:#dae4ef;font:15px system-ui;margin:auto;padding:5vw;max-width:1120px;font-variant-numeric:tabular-nums}small{color:#5ed8bd;letter-spacing:.16em}h1{overflow-wrap:anywhere;font-size:clamp(20px,3vw,34px)}p,header{color:#aebed0;line-height:1.6}nav,section{display:flex;flex-wrap:wrap;gap:12px 22px;font-size:13px;padding:20px 0}i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}.bar{display:flex;height:16px;background:#223242}.bar i{height:100%;margin:0;border-radius:0}summary,header{display:grid;grid-template-columns:15% 1fr 18% 20%;align-items:center;text-align:right;padding:14px 1%;font-size:clamp(10px,1.6vw,15px)}strong{text-align:left}summary{cursor:pointer;border-top:1px solid #334455}summary:hover,details[open]{background:#192737}summary strong:before{content:"＋ ";color:#5ed8bd}details[open] strong:before{content:"− "}section{padding:15px;color:#aebed0}section b{display:block;color:white}details:first-of-type{margin-bottom:20px}
</style><small>MULMO3D / WEBGL · ${width} × ${height}</small><h1>${name}</h1>
<p>Browser startup ${ms(render.startupMs)} · First frame ${ms(render.firstFrameMs)} · Median subsequent frame ${ms(render.frameMs)}</p>
${comparisons(rows)}${lightTable}<nav>${legend}</nav><header><strong>Frame</strong>CPU phases<em>CPU total</em><em>GPU</em></header>${frames}
<p>Expand a row for phase timings. The first bar uses its own scale and includes initial setup during drawing. Later bars share one scale. CPU wall times inside the page include stalls. End-to-end times above include transport. GPU queries can overlap CPU work and exclude readback. Missing or pending queries appear as unmeasured.</p></html>`;
}
