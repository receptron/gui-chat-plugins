import { build } from "esbuild";
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
const second = process.argv.includes("--gen2");
const plates =
  process.argv[3] && process.argv[3] !== "--gen2"
    ? ["globe", "lashes", "lids"].map(
        (part) =>
          "data:image/png;base64," +
          readFileSync(join(process.argv[3], part + ".png")).toString("base64"),
      )
    : null;
const { outputFiles } = await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ["yui-browser.mjs"],
  bundle: true,
  define: {
    "process.env.YUI_GEN2": JSON.stringify(second),
    "process.env.YUI_PLATES": JSON.stringify(plates),
  },
  write: false,
  minify: true,
  legalComments: "inline",
  format: "iife",
});
writeFileSync(
  process.argv[2] ?? "Yui.html",
  `<!doctype html><html lang=ja><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Yui · Mulmo3D</title><style>
body{margin:0;background:#e4d3c6;color:#34271d;font:16px system-ui}canvas{width:100%;height:100%;display:block;touch-action:none;cursor:grab}main{height:calc(100dvh - 185px);min-height:320px}footer{display:grid;justify-items:center;gap:10px;padding:15px;background:#fbf6ef}div{display:flex;flex-wrap:wrap;justify-content:center;gap:6px}button{font:inherit;background:transparent;color:inherit;border:1px solid #baaa9b;padding:6px 12px;border-radius:18px}button:hover,button.active{color:white;background:#175553;cursor:pointer}header{position:absolute;left:4%;top:4%;pointer-events:none}strong{font:italic 42px Georgia}small{display:block;letter-spacing:2px;font-size:11px}input{accent-color:#175553}
</style><header><small>MULMO3D / 01</small><strong>Yui${second ? " II" : ""}</strong><small id=status>準備中</small></header><main></main>
<footer><div id=moods></div><div id=angles><input type=range aria-label="角度" min=-180 max=180 value=0 id=yaw></div></footer>
<script>${outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></html>`,
);
