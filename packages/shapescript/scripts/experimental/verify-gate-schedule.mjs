// node scripts/experimental/verify-gate-schedule.mjs dist/mulmo3d.mjs /tmp/gate-demo
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";

const [entry, dir, ...extra] = process.argv.slice(2);
if (!entry || !dir || extra.length)
  throw Error("usage: node verify-gate-schedule.mjs CLI.mjs NEW_DIRECTORY");
const cwd = resolve(dir);
mkdirSync(cwd);
const map = { map: ["ST", "XX"], density: 0, cell: 4 };
const gate = {
  min: [1.8, 0, -0.5],
  max: [2.2, 2, 0.5],
  travel: [0, 0, 4],
  time: [2, 4],
};
const write = (file, data) =>
  writeFileSync(join(cwd, file), data, { flag: "wx" });
write("map.json", JSON.stringify(map, null, 2) + "\n");
write("gate.json", JSON.stringify({ sweeps: [gate] }, null, 2) + "\n");

function run(spec) {
  const json = execFileSync(
    process.execPath,
    [
      resolve(entry),
      "world",
      "map.json",
      "--collision",
      "gate.json",
      "--schedule",
      spec,
    ],
    { cwd, encoding: "utf8" },
  );
  return JSON.parse(json).schedule;
}
const schedule = run("0,1,6");
assert.deepEqual(schedule.path, [0, 0, 0, 0, 1]);
assert.equal(schedule.start, 0);
assert.equal(schedule.step, 1);
assert.equal(schedule.waits, 3);
assert.equal(schedule.arrival, 4);
// Replan at the first legal departure. No prior walk or stored state required.
assert.deepEqual(run("3,1,3").path, [0, 1]);
// A half-second grid opens the crossing at 2.5 s, after the last overlap.
const fine = run("0,0.5,10");
assert.deepEqual(fine.path, [0, 0, 0, 0, 0, 0, 1]);
assert.equal(fine.arrival, 3);
write("results.json", JSON.stringify({ schedule, fine }, null, 2) + "\n");

write(
  "index.html",
  `<!doctype html>
<html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>門が開いたら • Mulmo3D</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#09191d;color:#e5efef;font:16px/1.65 system-ui,sans-serif}
main{width:min(910px,94vw);margin:5vh auto}
header,nav,.metrics,.line{display:flex;gap:14px;align-items:center;justify-content:space-between}
small{font-size:12px;letter-spacing:.18em;color:#8edfc6}
h1{font-size:clamp(24px,4vw,36px);margin:5px 0 16px;letter-spacing:.05em}
select,button,input{font:inherit;color:inherit;cursor:pointer;accent-color:#70e5bd}
button,select{background:#17363b;border:1px solid #345257;border-radius:10px;padding:9px 14px}
button{background:#85e4c6;color:#072e2b;min-width:90px;font-weight:700}
article{background:#10282e;border:1px solid #25464b;border-radius:22px;overflow:hidden}
section{display:grid;grid-template-columns:1.4fr 1fr}
svg{width:100%;background:#0d2328;display:block;height:100%}
text{fill:#a8c3c6;font-size:14px;letter-spacing:.08em;text-anchor:middle}
aside{padding:7%}
h2{margin:0 0 .5em;font-size:24px}
p{color:#b1cbcb;font-size:14px;margin:14px 0}
.metrics{border-block:1px solid #335156;padding:12px 0}
strong,output{font-size:22px;font-variant-numeric:tabular-nums}
.line{border-left:3px solid #345257;padding-left:12px;margin:7px 0;font-variant-numeric:tabular-nums;color:#92acae}
.active{border-color:#85e4c6;color:#85e4c6}
nav{padding:20px;border-top:1px solid #27454a}
input{flex:1;min-width:50px}
output{min-width:5em;text-align:right}
@media(max-width:650px){section{display:block}aside{padding:16px}main{margin:10px auto}nav{padding:10px;gap:6px}output{font-size:16px}svg{height:auto}select{padding:6px}}
</style>
<main><header><div><small>MULMO3D / WORLD</small><h1>門が開いたら</h1></div>
<select id="mode" aria-label="計画の刻み"><option>1 秒刻み</option><option>0.5 秒刻み</option></select></header>
<article><section>
<svg viewBox="0 0 480 430" aria-label="真上から見たゲートと歩行者の移動">
<defs><pattern id="grid" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" stroke="#1a353a" fill="none"/></pattern>
<pattern id="stripe" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M-1 1L13 15M13 1L27 15" stroke="#a25d37" stroke-width="5"/></pattern></defs>
<rect width="480" height="430" fill="url(#grid)"/>
<rect x="26" y="81" width="428" height="108" rx="20" fill="#28454b"/>
<path d="M120 135H360" stroke="#91acab" stroke-width="2" stroke-dasharray="6 6"/>
<rect x="99" y="114" width="282" height="42" rx="3" fill="#85e4c6" fill-opacity=".12" stroke="#85e4c6" stroke-dasharray="4 4"/>
<text x="120" y="66">出発</text><text x="360" y="66">到着</text>
<text x="164" y="222">4 m</text>
<path d="M240 105V405" stroke="#fcb472" opacity=".3" stroke-width="8" stroke-linecap="round"/>
<g id="door"><rect x="228" y="105" width="24" height="60" rx="4" fill="#ffba76"/><rect x="228" y="105" width="24" height="60" rx="4" fill="url(#stripe)"/></g>
<g id="walker"><rect x="99" y="114" width="42" height="42" rx="4" fill="#85e4c6" opacity=".55"/><circle cx="120" cy="135" r="15" fill="#97f7d5"/><path d="M116 128L125 135L116 142" fill="none" stroke="#0d2328" stroke-width="3"/></g>
<text x="100" y="376" style="fill:#85e4c6">歩行者</text><text x="360" y="376" style="fill:#ffba76">移動する門</text></svg>
<aside><small>ROUTE / 01</small><h2 id="status"></h2>
<div class="metrics"><div>待機<br><strong id="wait"></strong></div><div>到着時刻<br><strong id="arrival"></strong></div></div>
<p>門は2秒後に動き始めます。緑の点線は歩行に必要な幅です。区間全体で門に触れない最初の一歩を選びます。</p>
<div id="list"></div></aside>
</section>
<nav><button id="play">再生</button><input id="clock" type="range" min="0" max="4" step="0.01" value="0" aria-label="再生時刻"><output id="time"></output></nav></article>
<p>右上の刻みを切り替えると、同じ開閉動作で出発できる時刻が変わります。どちらも1歩は4 mなので、刻みを半分にすると移動速度も2倍になります。</p>
</main>
<script>
const [normal,fine]=${JSON.stringify([schedule, fine]).replaceAll("<", "\\u003c")};
const by=id=>document.getElementById(id);
const slider=by("clock"), play=by("play");
let plan=normal, frame=0, base=0;
function draw(t){
  const f=Math.min(t/plan.step,plan.path.length-1), i=Math.floor(f);
  const pos=plan.path[i], next=plan.path[i+1]??pos;
  by("walker").setAttribute("transform","translate("+(240*(pos+(next-pos)*(f-i)))+" 0)");
  by("door").setAttribute("transform","translate(0 "+(240*Math.max(0,Math.min(1,(t-2)/2)))+")");
  by("status").textContent=t>=plan.arrival?"到着":pos===next?"門の手前で待機":"通過中";
  by("time").textContent=t.toFixed(2)+" 秒";
  Array.from(by("list").children).forEach((el,j)=>el.classList.toggle("active",i===j));
  slider.value=t;
}
function pause(){cancelAnimationFrame(frame);frame=0;play.textContent="再生"}
function tick(now){
  const t=Math.min(4,(now-base)/1000);
  draw(t);
  if(t>=4) pause(); else frame=requestAnimationFrame(tick);
}
function select(){
  plan=by("mode").selectedIndex?fine:normal;
  by("wait").textContent=plan.waits*plan.step+" 秒";
  by("arrival").textContent=plan.arrival+" 秒";
  by("list").replaceChildren(...plan.path.slice(1).map((v,i)=>{
    const row=document.createElement("div");row.className="line";
    row.textContent=i*plan.step+" – "+(i+1)*plan.step+" 秒 "+(v===plan.path[i]?"待機":"移動");
    return row;
  }));
  draw(+slider.value);
}
by("mode").onchange=select;
slider.oninput=()=>{pause();draw(+slider.value)};
play.onclick=()=>{if(frame)return pause();base=performance.now()-(+slider.value>=4?0:1000*slider.value);play.textContent="停止";frame=requestAnimationFrame(tick)};
select();
</script></html>`,
);
console.log(join(cwd, "index.html"));
