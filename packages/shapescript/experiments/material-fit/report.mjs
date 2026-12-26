import { readFile } from "node:fs/promises";
import { join } from "node:path";

export async function report(out, result, panFrames) {
  const url = (b) => "data:image/png;base64," + b.toString("base64");
  const png = async (name) => url(await readFile(join(out, name + ".png")));
  const { initial, best, far, trials } = result;
  const group = async (names) =>
    (
      await Promise.all(
        names.map(
          async ([name, label]) =>
            `<figure><img src="${await png(name)}" alt="${label}"><figcaption>${label}</figcaption></figure>`,
        ),
      )
    ).join("");
  return `<!DOCTYPE html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>Mulmo3D ・ 樹皮の質感を調整する</title>
<style>
body{background:#171d19;color:#f4eee0;max-width:1160px;margin:5vw auto;padding:0 4vw 6vw;font:16px/1.8 system-ui}
header,b,small{color:#b9d893;letter-spacing:.12em}h1{font-size:clamp(25px,4vw,48px);margin:.2em 0}h2{margin-top:2em}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}figure{margin:0}img{width:100%;border-radius:6px;display:block}figcaption{margin-top:8px;color:#dedacb}
#pan img{image-rendering:pixelated}input{width:66%;accent-color:#bedb9c}button{background:#bedb9c;color:#172716;padding:.6em 1.5em;border:none;border-radius:20px;font:inherit;cursor:pointer}p{max-width:78ch;color:#c8c8bd}
aside{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:3vw;margin-top:4em}footer{border-top:1px solid #54584d;margin-top:3em;padding-top:1em}
@media(max-width:620px){.grid{gap:5px}aside{display:block}figcaption{font-size:12px}}
</style>
<header>MULMO3D  /  MATERIAL STUDY  01</header>
<h1>写真から樹皮の質感を探る</h1>
<p>写真から平均色を取り出し、同じ色で溝の密度、縦横比、濃淡を変えて${trials}回描画しました。明るさのばらつきと縦横6段階の明暗差を比較した結果です。数値が小さいほど参照画像の統計に近づきます。</p>
<div class="grid">${await group([
    ["reference", "参照画像"],
    ["initial", "初期値 " + initial.score.toFixed(2)],
    ["fit", "調整後 " + best.score.toFixed(2)],
  ])}</div>
<aside><img src="${await png("lit")}" alt="Mulmo3Dの照明下"><div><b>02  /  SURFACE</b><h2>光を当てて確かめる</h2><p>Mulmo3D CLI の描画結果。溝に沿って色、凹凸、粗さを変えています。生成された素材は画像を読み込まずに動作します。</p>
<p>密度 ${best.mat.params[0]}<br>縦方向の周波数比 ${best.mat.params[1]}<br>濃淡 ${best.mat.params[2]}</p><p>この式は正面の板を想定しています。写真に写っている傷や枝の跡の位置、実際の凹凸の深さは復元していません。</p></div></aside>
<h2>遠景のちらつきを比べる</h2>
<p>64 × 64 画素で、横に1画素分を8段階に分けて移動。左の基準は512画素から縮小したものです。各画像を拡大表示しています。</p>
<div id="pan" class="grid">${await group([
    ["small", "高解像度から縮小"],
    ["raw", "抑制なし"],
    ["filtered", "細部を抑制"],
  ])}</div>
<p><button id="play">再生</button> <input aria-label="移動量" type="range" min="0" max="8" value="0" id="at"> <output id="pos">0/8</output></p>
<p>基準画像とのフレーム間変化の平均絶対誤差 <b>${far.rawDeltaMAE.toFixed(2)} → ${far.filteredDeltaMAE.toFixed(2)}</b><br>開始時の画像の平均絶対誤差 ${far.unfilteredMAE.toFixed(2)} → ${far.filteredMAE.toFixed(2)}（RGB 0〜255）</p>
<footer>ローカル実験 ・ WebGL 2 ＋ Mulmo3D ・ 近景と遠景の設定は手動指定</footer>
<script>
const frames=${JSON.stringify(panFrames.map((row) => row.map(url)))};
const at=document.querySelector("#at"), play=document.querySelector("#play");
function show(i){ at.value=i; document.querySelector("#pos").value=i+"/8";document.querySelectorAll("#pan img").forEach((img,k)=>img.src=frames[i][k]);}
let timer,dir=1;
at.oninput=()=>show(+at.value);
play.onclick=()=>{if(timer){clearInterval(timer);timer=null;play.textContent="再生";return}
play.textContent="停止";timer=setInterval(()=>{const i=+at.value;if(i===8)dir=-1;if(!i)dir=1;show(i+dir)},135)};
</script></html>`;
}
