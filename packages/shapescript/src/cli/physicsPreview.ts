// Use the same WebGL stage as render. No Python, network or per-frame PNGs.
import { gzipSync } from "node:zlib";
import { browserBundle } from "./frames";
import type { PageJob } from "./page";

export function physicsPreview(
  job: PageJob,
  credits: string[],
  compress = false,
  volumeCache?: Uint8Array,
): string {
  const embedded = { ...job };
  const compressed: Partial<Record<"vertexCache" | "physicsBake", string>> = {};
  if (compress) {
    for (const key of ["vertexCache", "physicsBake"] as const) {
      const raw = embedded[key];
      if (!raw) continue;
      const packed = gzipSync(raw).toString("base64");
      if (packed.length >= raw.length) continue;
      compressed[key] = packed;
      if (key === "vertexCache") delete embedded.vertexCache;
      else delete embedded.physicsBake;
    }
  }
  const data = JSON.stringify({
    ...(volumeCache ? { plume: gzipSync(volumeCache).toString("base64") } : {}),
    job: embedded,
    credits,
    compressed,
  }).replaceAll("<", "\\u003c");
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:">
<title>Mulmo3D · Physics replay</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101827;color:#eef4ff;font:15px system-ui;min-height:100dvh;display:grid;place-content:center}
canvas,nav,header{width:min(96vw,138vh,1280px)}canvas{background:#e6e9ed;display:block;height:auto}
nav,header{display:flex;gap:1rem;align-items:center;padding:1rem 0;flex-wrap:wrap}
header{font-weight:600;letter-spacing:.12em}small{color:#98bacd;letter-spacing:normal}
input{flex:1;min-width:75px;accent-color:#ffc476}button,select{border:0;border-radius:6px;background:#23374c;color:inherit;padding:10px 14px;cursor:pointer}
button{background:#ffc476;color:#142237;min-width:78px;font-weight:bold}output{font-variant-numeric:tabular-nums}
footer{max-width:90vw;white-space:pre-wrap;color:#b6cad6}
</style><body>Opening replay…
<script type="application/json" id="take">${data}</script>
<script>${browserBundle().replace(/<\/script/gi, "<\\/script")}</script>
<script>
(async()=>{
const {job,credits,compressed,plume}=JSON.parse(document.getElementById("take").textContent);
for(const key of ["vertexCache","physicsBake"]){
  if(!compressed[key]) continue;
  if(typeof DecompressionStream==="undefined") throw Error("This replay needs gzip support. Use a recent browser or export again with uncompressed input.");
  const bytes=Uint8Array.from(atob(compressed[key]),c=>c.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  job[key]=await new Response(stream).text();
}
let density;
if(plume){
  const bytes=Uint8Array.from(atob(plume),c=>c.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  density=new Uint8Array(await new Response(stream).arrayBuffer());
}
const {duration,warnings}=await window.mulmo3d.open(job,density);
document.body.insertAdjacentHTML("afterbegin","<header>MULMO3D <small>PHYSICS · LOCAL REPLAY</small></header>");
document.body.insertAdjacentHTML("beforeend",'<nav><button>Play</button><input aria-label="Time" type="range" step="any" min="0"><output></output><select aria-label="Speed"><option value=".25">0.25×</option><option value=".5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option></select></nav><footer></footer>');
const get=s=>document.querySelector(s), bar=get("input"), btn=get("button"), speed=get("select");
get("footer").textContent=[...credits,...warnings].join("\\n");
bar.max=duration;
let t=0, playing=false, last=0, id;
function draw(){window.mulmo3d.present(t);bar.value=t;get("output").textContent=t.toFixed(2)+" / "+duration.toFixed(2)+" s"}
function tick(now){t=(t+Math.max(0,now-last)*Number(speed.value)/1000)%duration;last=now;draw();id=requestAnimationFrame(tick)}
function toggle(){playing=!playing;btn.textContent=playing?"Pause":"Play";cancelAnimationFrame(id);if(playing){last=performance.now();id=requestAnimationFrame(tick)}}
bar.oninput=()=>{if(playing)toggle();t=Number(bar.value);draw()};
btn.onclick=get("canvas").onclick=toggle;
document.onvisibilitychange=()=>{if(document.hidden&&playing)toggle()};
draw();if(!matchMedia("(prefers-reduced-motion: reduce)").matches)toggle()
})().catch(error=>document.body.textContent=error.message)
</script></body></html>`;
}
