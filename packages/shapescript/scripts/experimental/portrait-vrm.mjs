import { build } from "esbuild";
import { writeFileSync } from "node:fs";
const { outputFiles } = await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ["portrait-vrm-browser.mjs"],
  bundle: true,
  minify: true,
  write: false,
  platform: "browser",
  format: "iife",
  target: "es2022",
  external: ["manifold-3d"],
  legalComments: "inline",
});
writeFileSync(
  process.argv[2] ?? "VRM.html",
  `<!doctype html><html lang=ja><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src blob: data:; img-src blob: data:">
<title>人物スタジオ · Mulmo3D</title>
<style>
*{box-sizing:border-box}body{background:#122431;color:#faf7ee;font:16px system-ui;margin:auto;padding:4vw;max-width:1260px}
header,nav{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header{justify-content:space-between}
small{color:#a7decf;letter-spacing:2px}h1{margin:6px 0 12px;font-weight:500}
button,label,select{display:inline-block;font:inherit;padding:.6em 1em;border-radius:8px;border:none;cursor:pointer;background:#244256;color:inherit}
label{background:#bde7d4;color:#173638}label:focus-within{outline:2px solid white}input[type=file]{width:1px;height:1px;opacity:0}
main{display:grid;grid-template-columns:3fr 2fr;gap:16px;margin:20px 0}
.compare{position:relative;overflow:hidden;border-radius:12px}#overlay{position:absolute;width:100%;height:100%;inset:0;object-fit:contain;pointer-events:none}#alignment:not([hidden]){display:flex;gap:.5em;flex-wrap:wrap;margin-top:10px}#alignment label{background:none;padding:0;color:white}canvas{width:100%;display:block;border-radius:12px;background:#dbe2e7}
p{line-height:1.6;color:#c4d3de}input{accent-color:#ace3d0}output{min-width:4em}summary{cursor:pointer}pre{color:#bde7d4}
@media(max-width:620px){main{grid-template-columns:1fr}#full{width:70%;margin:auto}}
</style>
<header><div><small>MULMO3D  /  PORTRAIT</small><h1>人物スタジオ</h1></div>
<label><input id=file type=file accept=".vrm">VRM を開く</label><button id=rig>標準リグに戻す</button></header>
<nav><select id=backend aria-label="描画方式"><option value=g>WebGPU 優先</option><option value=l>WebGL</option></select>
<select id=mood aria-label="表情"><option value="">通常</option><option value=happy>笑顔</option><option value=surprised>驚き</option><option value=sad>悲しみ</option><option value=angry>怒り</option></select>
角度<input id=yaw aria-label="角度" type=range min=-180 max=180 value=0><output id=deg>0°</output><button id=save>PNG を保存</button></nav>
<p>ローカルで VRM 1.0 と 0.x（試験対応）を比較。上限 64 MiB。外部通信は行いません。</p><p id=status role=status>手元の VRM ファイル（1.0 または実験対応の 0.x）を選択してください。上限 64 MiB。外部通信は行いません。</p>
<label><input type=file id=guide accept="image/png,image/jpeg,image/webp">参考画を顔に重ねる</label>
<section hidden id=alignment>
<label>濃度<input id=opacity type=range min=0 max=1 step=.01 value=.5></label>
<label>倍率<input id=zoom type=range min=.25 max=12 step=.01 value=1></label>
<label>横<input id=dx type=range min=-600 max=600 step=.1 value=0></label>
<label>縦<input id=dy type=range min=-600 max=600 step=.1 value=0></label>
<button id=remove>外す</button></section>
<main><div class=compare><canvas width=1080 height=1200 id=portrait></canvas><img id=overlay hidden alt="参考画"></div><canvas width=720 height=1200 id=full></canvas></main>
<details><summary>ShapeScript を確認</summary><pre id=source></pre>表示角度と照明はこのページの設定です。表情はモデルの対応状況によって異なります。</details>
<script>${outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></html>`,
);
