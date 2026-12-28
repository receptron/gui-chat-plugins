import { encodeRgbaPng } from "../export/png";
import type { CliOptions } from "./args";
import type { FrameViews } from "./frames";
import { difference } from "./boundary";
import { layers } from "./layers";
import { picture, type Picture } from "./materialImage";

const data = (png: Uint8Array) =>
  "data:image/png;base64," + Buffer.from(png).toString("base64");

export async function breakdownHtml(
  { file, time = 0, width, height }: CliOptions,
  draw: NonNullable<FrameViews["layer"]>,
  credits: string[],
) {
  const rows = [];
  // Keep the ordinary cold render as the reference before any diagnostic
  // draw can warm up simulation buffers or alter temporal history.
  const reference = await draw(time, "Postprocess");
  let previous: Picture | undefined;
  for (const name of layers) {
    const { png, ...metrics } =
      name === "Postprocess" ? reference : await draw(time, name);
    const frame = picture(Buffer.from(png));
    if (frame.width !== width || frame.height !== height)
      throw Error("Unexpected breakdown frame size");
    const row = { name, ...metrics, image: data(png) };
    if (previous) {
      const { rgba, ...delta } = difference(previous, frame);
      rows.push({
        ...row,
        delta,
        diff: data(await encodeRgbaPng(rgba, width, height)),
      });
    } else rows.push(row);
    previous = frame;
  }
  // The filename and imported part credits are arbitrary user text.
  const payload = JSON.stringify({
    file,
    width,
    height,
    rows,
    credits,
  }).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mulmo3D · Layer breakdown</title>
<style>
* {box-sizing:border-box}
body {margin:auto;max-width:1520px;padding:3vw;background:#11161e;color:#f0f4fc;font:15px/1.5 system-ui,sans-serif}
header,footer,p {color:#afbdd1;overflow-wrap:anywhere}
h1 {font-size:clamp(1.6rem,3vw,2.6rem);margin:.2em 0 .6em;letter-spacing:-.04em}
main {display:grid;grid-template-columns: minmax(0,1fr) 310px;gap:2vw}
figure {position:relative;margin:0;background:#080a0c;border-radius:8px;overflow:hidden}
img {display:block;width:100%;height:auto}
#before {position:absolute;inset:0;clip-path:inset(0 50% 0 0)}
#divider {position:absolute;inset:0 auto 0 50%;border-left:2px solid white}
nav,section {min-width:0}
button {font:inherit;color:inherit;cursor:pointer;border:none;border-radius:6px;background:#1b2330;padding:.65em .9em}
nav button {display:flex;width:100%;justify-content:space-between;margin-bottom:5px;align-items:center}
small {font-variant-numeric:tabular-nums}
button:hover {background:#304059}
[aria-pressed=true], [aria-pressed=true]:hover {background:#93edcf;color:#0a2722}
input {width:100%;margin:12px 0;accent-color:#93edcf}
footer {font-size:.86rem}
@media(max-width:840px){main{grid-template-columns:1fr}nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:4px}}
</style>
<header id="scene"></header>
<h1>Layer breakdown</h1>
<main>
<section>
<figure>
<img id="after" alt="Selected layer">
<img id="before" alt="Previous layer">
<div id="divider"></div>
</figure>
<input type="range" id="split" aria-label="Reveal previous layer" value="50">
<button id="single">Selected</button>
<button id="wipe">Split view</button>
<button id="delta">Difference ×8</button>
<p id="details" aria-live="polite"></p>
</section>
<nav aria-label="Cumulative layers"></nav>
</main>
<footer>
<p>Each step adds the scene’s settings to the previous frame. Base colour preserves unlit objects, sky and overlays. GI includes baked probes and screen-space bounce or occlusion. Reflection includes environment lighting. Postprocess restores the full lens, atmosphere and grade.</p>
<p>Changes count pixels where any RGB channel moves by more than 8 of 255. The difference image amplifies absolute RGB differences eightfold. An unchanged step can mean the feature is absent or out of view. Times include drawing, shader compilation, readback and PNG encoding for one cumulative frame.</p>
<div id="credits"></div>
</footer>
<script type="application/json" id="data">${payload}</script>
<script>
const el = id => document.getElementById(id);
const {file,width,height,rows,credits} = JSON.parse(el("data").textContent);
el("scene").textContent = ["MULMO3D", file, width+" × "+height, rows[0].time+" s"].join("   /   ");
el("credits").textContent = credits.join(" · ");
let index = rows.length - 1, mode = "single";
const buttons = rows.map((row,i) => {
  const button = document.createElement("button");
  button.textContent = (i+1).toString().padStart(2,"0")+"   "+row.name;
  const value = document.createElement("small");
  value.textContent = row.delta ? (100*row.delta.changedFraction).toFixed(2)+"%" : "Base";
  button.append(value);
  button.onclick = () => { index=i; update(); };
  document.querySelector("nav").append(button);
  return button;
});
const modes = ["single","wipe","delta"];
for (const key of modes) el(key).onclick=()=>{mode=key;update()};
function update(){
  const row=rows[index], prev=rows[index-1], d=row.delta;
  const active = prev ? mode : "single";
  buttons.forEach((b,i)=>b.setAttribute("aria-pressed",i===index));
  for(const key of modes){
    el(key).disabled = !prev && key!=="single";
    el(key).setAttribute("aria-pressed",active===key);
  }
  el("after").src=active==="delta" ? row.diff : row.image;
  el("before").src=(prev || row).image;
  for(const id of ["before","divider","split"]) el(id).style.display=active==="wipe"?"block":"none";
  const title = active==="wipe" ? prev.name+" (left) / "+row.name+" (right)" : row.name;
  el("details").textContent=[title, row.milliseconds.toFixed(1)+" ms", row.drawCalls+" draw calls",
    ...(d?[d.changed.toLocaleString()+" pixels changed", "Mean absolute RGB change "+d.meanAbsolute.toFixed(3), "Peak "+d.peak]:[])].join(" · ");
}
el("split").oninput = () => {
  const x = el("split").value;
  el("before").style.clipPath = "inset(0 "+(100-x)+"% 0 0)";
  el("divider").style.left = x+"%";
};
update();
</script></html>`;
}
