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
  const lightRows = rows
    .slice(1)
    .map(({ requestedTime, light }) => {
      if (!light) return "";
      const pct = (x: number) => (100 * x).toFixed(1) + "%";
      const delta = light.changeStops;
      return `<tr><td>${requestedTime} s</td><td>${light.mean.toFixed(3)}</td><td style="color:${Math.abs(delta ?? 0) >= 1 ? "#ffaf57" : "inherit"}">${delta === null ? "—" : delta.toFixed(2)}</td><td>${pct(light.nearBlack)}</td><td>${pct(light.nearWhite)}</td><td>${pct(light.clippedChannel)}</td></tr>`;
    })
    .join("");
  const lightTable = lightRows
    ? `<h2>Scene brightness</h2><p>Linear luminance after tone mapping, sampled without overlays. Amber marks a change of at least one stop. Timing includes sampling.</p><div style="overflow:auto"><table style="width:100%;min-width:540px;text-align:right"><thead><tr><th>Time</th><th>Mean Y</th><th>Δ stops</th><th>Near black</th><th>Near white</th><th>Channel at max</th></tr></thead><tbody>${lightRows}</tbody></table></div>`
    : "";
  const frames = rows
    .map(({ cpuMs, requestedTime, gpuMs }, index) => {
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
      return `<details ${index === 1 ? "open" : ""}><summary><strong>${index === 0 ? "First" : requestedTime + " s"}</strong><span class="bar">${bars}</span><b>${ms(totals[index] ?? 0)}</b><b>${ms(gpuMs)}</b></summary><section>${stats}</section></details>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Frame profile · ${name}</title>
<style>
*{box-sizing:border-box}body{background:#0f1824;color:#dae4ef;font:15px system-ui;margin:auto;padding:5vw;max-width:1120px;font-variant-numeric:tabular-nums}small{color:#5ed8bd;letter-spacing:.16em}h1{overflow-wrap:anywhere;font-size:clamp(20px,3vw,34px)}p,header{color:#aebed0;line-height:1.6}nav,section{display:flex;flex-wrap:wrap;gap:12px 22px;font-size:13px;padding:20px 0}i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}.bar{display:flex;height:16px;background:#223242}.bar i{height:100%;margin:0;border-radius:0}summary,header{display:grid;grid-template-columns:15% 1fr 18% 20%;align-items:center;text-align:right;padding:14px 1%;font-size:clamp(10px,1.6vw,15px)}strong{text-align:left}summary{cursor:pointer;border-top:1px solid #334455}summary:hover,details[open]{background:#192737}summary strong:before{content:"＋ ";color:#5ed8bd}details[open] strong:before{content:"− "}section{padding:15px;color:#aebed0}section b{display:block;color:white}details:first-of-type{margin-bottom:20px}
</style><small>MULMO3D / WEBGL · ${width} × ${height}</small><h1>${name}</h1>
<p>Browser startup ${ms(render.startupMs)} · First frame ${ms(render.firstFrameMs)} · Median subsequent frame ${ms(render.frameMs)}</p>
${lightTable}<nav>${legend}</nav><header><strong>Frame</strong>CPU phases<em>CPU total</em><em>GPU</em></header>${frames}
<p>Expand a row for phase timings. The first bar uses its own scale and includes initial setup during drawing. Later bars share one scale. CPU wall times inside the page include stalls. End-to-end times above include transport. GPU queries can overlap CPU work and exclude readback. Missing or pending queries appear as unmeasured.</p></html>`;
}
