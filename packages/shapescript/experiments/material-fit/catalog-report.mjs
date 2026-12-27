import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
const [gpu, cpu, out] = process.argv.slice(2);
if (!out)
  throw Error("Usage: node catalog-report.mjs GPU_DIR CPU_DIR NEW_HTML");
const read = async (dir) =>
  JSON.parse(await readFile(join(dir, "results.json"), "utf8"));
const results = await read(gpu),
  software = await read(cpu);
for (const r of results) {
  r.cpu = software.find((x) => x.name === r.name).timings;
  for (const [i, f] of r.stats.entries()) {
    f.before = (
      await readFile(
        join(gpu, r.name + "-before-" + (i % 4) + "-" + f.angle + ".png"),
      )
    ).toString("base64");
    f.src = (
      await readFile(join(gpu, r.name + "-" + f.mode + "-" + f.angle + ".png"))
    ).toString("base64");
  }
}
await writeFile(
  out,
  `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>革と畳の断面 | Mulmo3D</title>
<style>
body{margin:3vw auto 7vw;max-width:1300px;padding:0 4vw;background:#121916;color:#ebece2;font:16px/1.65 system-ui}header,small,b{color:#bde299}header{letter-spacing:.18em;font-size:13px}h1{font-size:clamp(24px,3.5vw,42px);margin:10px 0}nav{display:flex;flex-wrap:wrap;align-items:center;gap:7px;margin:12px 0}button{background:#27342e;border:1px solid #465f52;color:inherit;padding:6px 14px;font:inherit;cursor:pointer;border-radius:24px}button[aria-pressed=true]{background:#bedf9c;color:#142219}main{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0;min-width:0}img{width:100%;display:block;border-radius:6px}figcaption{margin:10px 0}p,footer{max-width:88ch;color:#bbc7c0}.zoom{aspect-ratio:4/1;position:relative;overflow:hidden;border-radius:6px}.zoom img{position:absolute;width:250%;transform:translateY(-50%)}input{accent-color:#bedf9c}table{border-collapse:collapse;width:100%;max-width:840px;font-variant-numeric:tabular-nums}td,th{padding:9px 4px;text-align:right;border-bottom:1px solid #47544c}th:first-child,td:first-child{text-align:left}tr.active{color:#bedf9c}footer{font-size:14px}a{color:#bedf9c}nav span{min-width:4em}#mat{float:right}h2{font-size:20px;margin:22px 0 6px}
@media(max-width:760px){#mat{float:none}main{grid-template-columns:1fr}button{padding:4px 9px}body{font-size:14px}table{font-size:12px}}
</style>
<header>MULMO3D / MATERIAL STUDY 04</header>
<nav id="mat"></nav><h1>革と畳のノイズを抑える</h1>
<nav id="angle"><span>視点</span></nav><nav id="level"><span>分割数</span></nav>
<p id="intro"></p>
<main>${[0, 1].map((i) => `<figure><figcaption id="label${i}"></figcaption><img id="img${i}" alt="全体像"></figure>`).join("")}</main>
<nav id="edge"><span>2.5倍</span></nav>
<main>${[0, 1].map((i) => `<div class="zoom"><img id="zoom${i}" alt="拡大図"></div>`).join("")}</main>
<nav>拡大位置 <input type="range" id="pan" aria-label="拡大位置" value="50" min="0" max="100"></nav>
<h2 id="head"></h2><table><thead><tr><th>表面の三角形数</th><th>輪郭の高低差</th><th>平均ずれ</th><th>M2 Max</th><th>SwiftShader</th></tr></thead><tbody id="rows"></tbody></table>
<p>平均ずれは、上端の輪郭を高密度版と比較した値です。手前の断面の深さや、実物との誤差は表しません。描画時間は1000 × 600で8方向を各8回描いた中央値。静的な面を使い回し、1画素の読み戻しを含みます。初期生成と動画出力は含みません。</p>
<footer>原作 snakajima ・ <a href="https://share.mulmocast.com/snakajima/Os8VV9pbA9">FullGrainLeather 1.0</a> / <a href="https://share.mulmocast.com/snakajima/nypzynsOYI">IgusaTatami 2.0</a> ・ <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a><br>
公開素材をローカルで改変。乱数を連続的な模様に変更し、立体版では高さを平滑化して法線マップを生成。1単位を1mと仮定した100 × 50mmの切り出しです。畳は模様を90度回転。茶色の断面は比較用の板です。素材の高さ倍率は等倍です。</footer>
<script>
const db=${JSON.stringify(results)},el=id=>document.getElementById(id),angles=[0,45,70,80,85,88,90],tris=['2','6,400','25,600','409,600'];
const state={mat:0,angle:0,level:1,edge:2};
for(const [id,options] of Object.entries({mat:['本革','畳'],angle:angles.map(a=>a+'°'),level:['平面','6,400','25,600','409,600'],edge:['手前の断面','奥の輪郭','中央']})){
 options.forEach((label,i)=>{const b=document.createElement('button');b.textContent=label;b.onclick=()=>{state[id]=i;paint()};el(id).append(b)});
}
function paint(){
 for(const id of Object.keys(state))el(id).querySelectorAll("button").forEach((b,i)=>b.setAttribute("aria-pressed",state[id]===i));
 const {mat,angle,level,edge}=state,d=db[mat],a=angles[angle],t=a*Math.PI/180;
 const frames=d.stats.filter(f=>f.angle===a);
 el('intro').textContent=a===0?'正面で格子模様と光の点を比較できます。80°に切り替えると溝の立体感も確認できます。':a===90?'奥の山が重なり、真横の輪郭は手前の断面より平らに見えます。':mat?'い草の丸みが断面に並びます。80°では織り目の奥と手前を同時に比較できます。':'斜めに走る深い皺と細かなシボに注目。左右の分割数は同じです。';
 [level,level].forEach((j,i)=>{
 el('label'+i).textContent=(i?'修正後':'修正前')+' ・ '+tris[j]+' 三角形';
 el('img'+i).src=el('zoom'+i).src='data:image/png;base64,'+(i?frames[j].src:frames[j].before);
 el('zoom'+i).style.top=(50+((edge===2?0:edge?1:-1)*.025*Math.cos(t)+.006*Math.sin(t))/.066*600)+'%';
 el('zoom'+i).style.left=-1.5*el('pan').value+'%';
 });
 el('head').textContent='修正後 ・ '+d.name+' / '+a+'°';
 el('rows').innerHTML=frames.map((f,j)=>'<tr class="'+(j===level?'active':'')+'"><td>'+tris[j]+'</td><td>'+f.span+' px</td><td>'+f.edgeError+' px</td><td>'+d.timings.results[j].median.toFixed(1)+' ms</td><td>'+d.cpu.results[j].median.toFixed(1)+' ms</td></tr>').join('');
}
el('pan').oninput=paint;paint();
</script></html>`,
  { flag: "wx" },
);
