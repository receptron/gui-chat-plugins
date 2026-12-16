// Writes dist/avatar-preview.html: src/avatarPreview.ts bundled with three and
// the VRM loader into one page, so the /avatar-preview route answers with one
// file. Run after the other builds (it needs shapescript's dist).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const root = join(import.meta.dirname, "..");

const result = await build({
  absWorkingDir: root,
  entryPoints: ["src/avatarPreview.ts"],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
});

const script = result.outputFiles[0].text;
// See inline-view.mjs: "</script" is escaped, and "<!--" has no safe spelling.
if (script.includes("<!--"))
  throw new Error(
    "the preview script contains `<!--`, which cannot be inlined",
  );
const safe = script.replace(/<\/script/gi, "<\\/script");

const style = `
html,body{margin:0;height:100%;overflow:hidden}
body{background:linear-gradient(#f4f5f8,#d9dce4);color:#222;font:14px system-ui,sans-serif}
canvas{display:block;touch-action:none}
#views{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);display:flex;gap:8px}
button{font:inherit;padding:6px 14px;border:1px solid #99a;border-radius:999px;background:#fff;color:inherit;cursor:pointer;white-space:nowrap}
button[aria-pressed=true]{background:#334;border-color:#334;color:#fff}
button:disabled{opacity:.5;cursor:default}
#status{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);box-sizing:border-box;width:max-content;max-width:90%;padding:10px 14px;border-radius:8px;background:#fffd;text-align:center;overflow-wrap:anywhere}
#status.error{color:#8a1111;background:#ffe9e9;border:1px solid #d99}
[hidden]{display:none}
`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Avatar preview</title>
<style>${style}</style>
</head>
<body>
<div id="status" role="status">Loading preview…</div>
<div id="views">
<button type="button" id="head" aria-pressed="false" disabled>Head</button>
<button type="button" id="full" aria-pressed="true" disabled>Full body</button>
</div>
<script>${safe}</script>
</body>
</html>
`;

mkdirSync(join(root, "dist"), { recursive: true });
writeFileSync(join(root, "dist/avatar-preview.html"), html);
console.log(
  `dist/avatar-preview.html  ${(Buffer.byteLength(html) / 1024).toFixed(0)} kB`,
);
