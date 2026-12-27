import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const stride = process.argv[4] === "lite" ? 8 : 4;
const [scores, out] = process.argv.slice(2);
if (!scores || !out)
  throw Error("Usage: node profile.mjs scores.json NEW_DIRECTORY [lite]");
const {
  best: { mat },
} = JSON.parse(await readFile(scores, "utf8"));
const bundle = await build({
  entryPoints: [
    fileURLToPath(new URL("./profile-browser.mjs", import.meta.url)),
  ],
  bundle: true,
  write: false,
});
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader", "--disable-background-networking"],
});
try {
  const page = await browser.newPage();
  await page.setOfflineMode(true);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const frames = await page.evaluate(
    (m, s) => window.profile(m, [0, 45, 70, 80, 85, 88, 90], s),
    mat,
    stride,
  );
  const stats = frames.map(({ angle, span, top }, i) => {
    const reference = frames[i - (i % 3) + 2].top;
    return {
      angle,
      mode: ["bump", "coarse", "mesh"][i % 3],
      span,
      edgeError: +(
        top.reduce((s, y, j) => s + Math.abs(y - reference[j]), 0) / top.length
      ).toFixed(3),
    };
  });
  console.table(stats);
  if (stats.at(-3).span !== 0 || !stats.at(-1).span)
    throw Error("Unexpected edge profile");
  await mkdir(out);
  for (const [i, f] of frames.entries())
    await writeFile(
      join(out, stats[i].mode + "-" + f.angle + ".jpg"),
      Buffer.from(f.image, "base64"),
    );
  await writeFile(join(out, "profile.json"), JSON.stringify(stats, null, 2));
  await writeFile(
    join(out, "index.html"),
    html(
      stats,
      frames.map((f) => f.image),
    ),
  );
} finally {
  await browser.close();
}

function html(stats, images) {
  return `<!doctype html><html lang="ja"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">
<title>樹皮を横から見る ・ Mulmo3D</title>
<style>
body{background:#101917;color:#f2f0e7;font:16px/1.65 system-ui;margin:3vw auto;padding:0 4vw;max-width:1320px}
header,output,b{color:#bedf9c}header{letter-spacing:.16em;font-size:14px}h1{margin:10px 0;font-size:clamp(24px,3.5vw,44px)}
nav,.row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:18px 0}
button{cursor:pointer;color:inherit;background:#24332f;border:1px solid #516359;padding:8px 16px;border-radius:24px;font:inherit}
button[aria-pressed=true]{background:#bedf9c;color:#142219}
label{margin-left:auto}main{display:grid;grid-template-columns:1fr 1fr;gap:16px}
figure{margin:0;min-width:0}img{width:100%;display:block;border-radius:5px}figcaption{margin-bottom:8px;font-size:18px}
.zoom{overflow:hidden;position:relative;aspect-ratio:5/1;border-radius:5px}
.zoom img{position:absolute;width:300%;left:-100%;transform:translateY(-50%)}
p,small{color:#b7c7c2}p{max-width:85ch}footer{border-top:1px solid #41524b;margin:24px 0;padding:12px 0}
@media(max-width:690px){main{grid-template-columns:1fr}button{padding:5px 9px}label{margin:0}nav{gap:6px}}
</style>
<header>MULMO3D / MATERIAL STUDY 02</header>
<h1>横から見ると、溝は見えるか。</h1>
<nav id="angles" aria-label="正面からの角度"></nav>
<div class="row"><b id="title"></b><label><input id="low" type="checkbox" ${stride === 8 ? "checked" : ""}> 右の面を軽量化（表面の三角形を 1/${stride ** 2} に）</label></div>
<main>${["現行のバンプ", "頂点を変形した試作"].map((name, i) => `<figure><figcaption>${name} <small id="tri${i}"></small></figcaption><img alt="${name}" id="img${i}"><p>上端の中央を3倍に拡大</p><div class="zoom"><img alt="輪郭" id="z${i}"></div><p id="n${i}"></p></figure>`).join("")}</main>
<p id="note"></p>
<footer>同じ柳の樹皮の一部を、平行投影で比較。淡い緑が背景、茶色が断面です。<p>原寸を幅1 mと仮定し、中央の100 × 50 mmを切り出しました。高さは前回の式のままです。正面は0°、真横は90°。上端の高低差は幅1,000画素の画像の中央880列で測った最大値と最小値の差です。真横では奥の山も重なるため、溝の深さそのものとは異なります。三角形数は樹皮面のみ。</p></footer>
<script>
const stats=${JSON.stringify(stats)}, images=${JSON.stringify(images)},el=id=>document.getElementById(id);
let k=4;
function paint(){
 const a=stats[3*k].angle;
 el("title").textContent=a+"° ・ "+(a===90?"真横":a===0?"正面":"斜めから");
 Array.from(el("angles").children).forEach((b,i)=>b.setAttribute("aria-pressed",i===k));
 const low=el("low").checked;
 [3*k,3*k+(low?1:2)].forEach((j,i)=>{
 const src="data:image/jpeg;base64,"+images[j];
 el("img"+i).src=el("z"+i).src=src;
 const t=a*Math.PI/180;
 el("z"+i).style.top=(50+(.025*Math.cos(t)+.006*Math.sin(t))/.066*900)+"%";
 el("tri"+i).textContent=(i?(low?"${stride === 8 ? "6,400" : "25,600"}":"409,600"):"2")+" 三角形";
 el("n"+i).textContent="上端の高低差 "+stats[j].span+" px"+(i&&low?" ／ 高密度版との平均ずれ "+stats[j].edgeError+" px":"");
 });
 el("note").textContent=a===90?"左は断面だけが残ります。右は断面の奥にも稜線が見えます。":a===0?"正面では両方に陰影があり、外形は同じです。":"左の上端は直線です。右は稜線が上下し、角度が浅くなると手前の起伏が奥を隠します。";
}
stats.filter((_,i)=>i%3===0).forEach(({angle},i)=>{const b=document.createElement("button");b.textContent=angle+"°";b.onclick=()=>{k=i;paint()};el("angles").append(b)});
el("low").onchange=paint;paint();
</script></html>`;
}
