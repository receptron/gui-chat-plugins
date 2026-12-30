import type { Inspection } from "./passData";
import { visibilityState } from "./frameEvidence";

// Keep this optional report portable without retaining every raw inspection.
export function evidencePage() {
  const frames: string[] = [];
  let bytes = 0;
  return {
    add(
      frame: Inspection & {
        requestedTime: number;
        checks?: { objectId?: number; advice: string }[];
        repeat?: { identicalPng: boolean };
      },
      png: Uint8Array,
    ) {
      const record = JSON.stringify({
        time: frame.requestedTime,
        backend: frame.backend,
        checks: frame.checks,
        evaluated: frame.time,
        width: frame.width,
        height: frame.height,
        repeat: frame.repeat?.identicalPng,
        warnings: frame.warnings,
        objects: frame.objects.map((o) => ({
          id: o.id,
          name: o.name,
          state: visibilityState(o),
          pixels: o.pixels,
          mean: o.meanLuminance,
          box: o.bbox,
          hit: o.occlusionSample,
        })),
      }).replaceAll("<", "\\u003c");
      bytes += Buffer.byteLength(record) + 4 * Math.ceil(png.length / 3);
      if (bytes > 64 * 1024 * 1024)
        throw new Error(
          "Preview exceeds 64 MiB. Use fewer frames, smaller images or omit --preview.",
        );
      frames.push(
        '{"image":"' +
          Buffer.from(png).toString("base64") +
          '","frame":' +
          record +
          "}",
      );
    },
    html() {
      return new TextEncoder().encode(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mulmo3D · Visibility</title>
<style>
*{box-sizing:border-box}body{background:#11161b;color:#e8f2f6;font:15px system-ui;margin:auto;max-width:1200px;padding:3vw}
header,nav,main{display:flex;gap:16px;align-items:center;flex-wrap:wrap}header{justify-content:space-between}
h1{font-size:24px}button,select{border:1px solid #49616e;background:#202c35;color:inherit;border-radius:7px;padding:9px;max-width:100%}
button{cursor:pointer}button:disabled{opacity:.35}main{align-items:start}figure{margin:0;position:relative;flex:3 1 530px}img{width:100%;display:block}
aside{flex:1 1 250px;min-width:0;overflow-wrap:anywhere}select{width:100%}p{line-height:1.6;color:#aec2ce}
#mark{position:absolute;outline:2px solid #45ffce;box-shadow:0 0 0 3px #1227}#dot{position:absolute;width:12px;height:12px;border:2px solid white;border-radius:50%;transform:translate(-50%,-50%);background:#ff5b35}
input{width:100%;accent-color:#45ffce;margin:20px 0}strong{color:#45ffce}#warn{color:#ffd695}
</style>
<header><h1>Mulmo3D · Visibility</h1><nav><button id="prev">Previous</button><span id="counter"></span><button id="next">Next</button></nav></header>
<input aria-label="Frame" id="slider" type="range" min="0" value="0" step="1">
<main><figure><img id="picture" alt="Rendered frame"><div hidden id="mark"></div><div hidden id="dot"></div></figure>
<aside><select id="subject" aria-label="Tracked object"></select><p><strong id="state"></strong></p><p id="info"></p><p id="match"></p><p id="advice"></p><p id="warn"></p></aside></main>
<script>
const data=[${frames.join(",")}], el=id=>document.getElementById(id), slider=el('slider'), select=el('subject');
slider.max=data.length-1;
const firstHit=data.find(row=>row.frame.objects.some(o=>o.hit))?.frame.objects.find(o=>o.hit)?.id;
const title=o=>'#'+o.id+' · '+(o.name??'Unnamed');
function show(){
  const i=+slider.value,{image,frame:f}=data[i], old=select.value;
  el('prev').disabled=i===0;el('next').disabled=i===data.length-1;
  el('counter').textContent=(f.backend||'')+' · '+(i+1)+' / '+data.length+' · '+f.time+' s'+(f.time!==f.evaluated?' (evaluated at '+f.evaluated+' s)':'');
  el('picture').src='data:image/png;base64,'+image;
  select.replaceChildren();
  for(const o of f.objects) select.add(new Option(title(o),o.id));
  if(f.objects.some(o=>String(o.id)===old)) select.value=old;
  else select.value=String((f.objects.find(o=>o.id===firstHit)||f.objects.find(o=>o.hit)||f.objects.find(o=>o.name)||f.objects[0])?.id);
  el('match').textContent=f.repeat===undefined?'':f.repeat?'Repeated time · identical PNG':'Repeated time · PNG changed';
  el('warn').textContent=(f.warnings||[]).join(' · ');
  track();
}
function track(){
  const i=+slider.value,f=data[i].frame,o=f.objects.find(o=>o.id===+select.value);
  const mark=el('mark'),dot=el('dot'),x=n=>100*n/f.width+'%',y=n=>100*n/f.height+'%';
  mark.hidden=!o?.box;dot.hidden=!o?.hit;
  el('state').textContent=o?o.state+' · '+o.pixels.toLocaleString()+' px':'No objects';
  const prior=data[i-1]?.frame.objects.find(a=>a.id===o?.id && a.name===o.name);
  let info=prior?'Previous frame · '+prior.state+' · '+prior.pixels.toLocaleString()+' px. ':'';
  if(o?.box){const b=o.box;Object.assign(mark.style,{left:x(b.x),top:y(b.y),width:x(b.width),height:y(b.height)})}
  if(o?.hit){const h=o.hit;dot.style.left=x(h.x+.5);dot.style.top=y(h.y+.5);
  const front=f.objects.find(a=>a.id===h.frontId);info+='Foreground at the orange point · '+(front?title(front):'#'+h.frontId)}
  el('info').textContent=info+(o?.mean===undefined?'':' Mean luminance '+o.mean.toFixed(4));
  el('advice').textContent=(f.checks||[]).filter(c=>!c.objectId||c.objectId===o?.id).map(c=>c.advice).join(' ');
}
slider.oninput=show;select.onchange=track;
el('prev').onclick=()=>{slider.stepDown();show()};el('next').onclick=()=>{slider.stepUp();show()};show();
</script></html>`);
    },
  };
}
