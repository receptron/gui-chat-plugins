import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [dir, out] = process.argv.slice(2);
const data = JSON.parse(readFileSync(join(dir, "head.json"), "utf8"));
data.atlas =
  "data:image/png;base64," +
  readFileSync(join(dir, "skin.png")).toString("base64");
const { outputFiles } = await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ["yui-gnm-browser.mjs"],
  bundle: true,
  write: false,
  minify: true,
  legalComments: "inline",
  define: { "process.env.GNM": JSON.stringify(data) },
});
writeFileSync(
  out,
  `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Yui III · GNM</title>
<style>body{margin:0;background:#f9f5ef;color:#352519;font:15px system-ui}main{height:calc(100dvh - 154px);min-height:300px}canvas{display:block;width:100%;height:100%;touch-action:none;cursor:grab}header{position:absolute;top:1%;left:1%;pointer-events:none}b{font:italic 28px Georgia}small{display:block;letter-spacing:2px}footer,div,label{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:10px}footer{padding:14px;flex-direction:column}button{border:1px solid #bba695;border-radius:22px;background:none;padding:6px 12px;font:inherit;color:inherit}button:hover{background:#285954;color:white;cursor:pointer}input{accent-color:#285954}</style>
<main></main><header><b>Yui III</b><small id="status">GNM · loading</small></header>
<footer><div><button id="rest">正面</button><button id="joy">笑顔</button><button id="play">表情を再生</button><button id="portrait">原画ポーズ</button><button id="side">横顔</button><button id="hair">髪を隠す</button><button id="clay">立体確認</button><button id="save">GLB ↓</button></div>
<div><label>笑顔<input type="range" id="amount" step="0.1" min="0" max="100" value="0"></label><label>回転<input type="range" id="yaw" min="-180" max="180" value="0"></label></div><small>GOOGLE GNM v4 · GLR v4 · Apache 2.0</small></footer><script>${outputFiles[0].text}</script></html>`,
);
