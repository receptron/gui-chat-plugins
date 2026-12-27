import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { tilePriority, type Tile } from "../display/tileStream";
import { UsageError } from "./args";
import { browserBundle } from "./frames";

export async function tilePage(argv: readonly string[], cwd: string) {
  const [, manifest, flag] = argv;
  if (
    !manifest ||
    argv.length > 3 ||
    (flag !== undefined && flag !== "--standalone")
  )
    throw new UsageError("mulmo3d tiles tiles.json [--standalone]");
  const file = path.resolve(cwd, manifest);
  const dir = await realpath(path.dirname(file));
  const { tiles, title, credits, camera, duration } = JSON.parse(
    await readFile(file, "utf8"),
  ) as {
    tiles: Tile[];
    title?: string;
    credits?: string;
    camera?: string;
    duration?: number;
  };
  if (!Array.isArray(tiles) || !tiles.length)
    throw Error("Expected a non-empty tiles array");
  for (const tile of tiles) tilePriority(tile);
  const assets: Record<string, string> = Object.create(null);
  if (flag) {
    let total = 0;
    for (const { levels } of tiles)
      for (const level of levels) {
        for (const name of [
          level.script,
          ...Object.values(level.geometry ?? {}),
          ...Object.values(level.textures ?? {}).map((t) => t.file),
        ]) {
          if (
            !/^[\w-]+(?:[.\w/-]*[\w-])?\.(shape|png|bin)$/.test(name) ||
            name.split("/").some((s) => s === ".." || !s)
          )
            throw Error("Invalid tile path " + name);
          if (Object.hasOwn(assets, name)) continue;
          const resolved = await realpath(path.join(dir, name));
          const relative = path.relative(dir, resolved);
          if (relative.startsWith("..") || path.isAbsolute(relative))
            throw Error("Tile outside manifest directory");
          const found = await stat(resolved);
          total += found.size;
          if (!found.isFile() || total > 128 * 1024 * 1024)
            throw Error(
              "Standalone assets must be regular files totaling at most 128 MiB",
            );
          assets[name] = await readFile(resolved, "base64");
        }
      }
  }
  const data = JSON.stringify({
    tiles,
    title,
    credits,
    camera,
    duration,
    ...(flag ? { assets } : {}),
  }).replaceAll("<", "\\u003c");
  const out = path.join(dir, flag ? "standalone.html" : "index.html");
  const html = `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Mulmo3D</title><style>
 body{margin:0;background:#e9eff5;color:#193141;overflow:hidden;font:14px system-ui}header,footer,nav,aside{position:fixed;left:4vw;right:4vw;pointer-events:none}header{top:5vh}h1{margin:.25em 0 8px;font-size:clamp(23px,4vw,45px);letter-spacing:-.04em}b{letter-spacing:.18em;color:#34665f;font-size:11px}output,small{display:block;font-variant-numeric:tabular-nums;white-space:pre-wrap}small{margin-top:6px}nav{bottom:9vh;display:flex;gap:6px}button{pointer-events:auto;border:1px solid #19314125;border-radius:6px;background:#ffffffde;color:inherit;padding:10px 16px;font-weight:600;cursor:pointer}button:hover,button:focus{background:#193141;color:white}footer{bottom:2vh;font-size:11px}aside{bottom:18vh;color:#8e2412}
 </style><body><header><b>MULMO3D  /  TILE VIEWER</b><h1></h1><output>Loading…</output><small></small></header><aside role="alert"></aside><nav><button data-scale="1.15">Near</button><button data-scale="2.2">Medium</button><button data-scale="4.6">Far</button><button data-scale="3.25">Reset</button></nav><footer></footer>
 <script type="application/json" id="mulmo-tiles">${data}</script><script>${browserBundle().replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
  await writeFile(out, html, { flag: "wx" });
  return out;
}
