import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isCloud } from "../display/volumeShaders";
import { disposeObject3D } from "../shapescript/dispose";
import { parseShapeScript } from "../shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../shapescript/toThreeJS";
import { UsageError } from "./args";

declare const __SLICE_PAGE__: string;
const usage =
  "mulmo3d volume-slice scene.shape -o slice.html [--volume 1 --axis z --at .5 --time 0]";

export function sliceOptions(argv: readonly string[]) {
  const [file, ...args] = argv;
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i],
      value = args[i + 1];
    if (
      !name ||
      !value?.trim() ||
      value.startsWith("--") ||
      !["-o", "--volume", "--axis", "--at", "--time"].includes(name) ||
      flags.has(name)
    )
      throw new UsageError(usage);
    flags.set(name, value);
  }
  const output = flags.get("-o");
  const volume = Number(flags.get("--volume") ?? 1);
  const at = Number(flags.get("--at") ?? 0.5);
  const axis = flags.get("--axis") ?? "z";
  const time = Number(flags.get("--time") ?? 0);
  if (
    !file ||
    file.startsWith("-") ||
    !output ||
    !Number.isSafeInteger(volume) ||
    volume < 1 ||
    !["x", "y", "z"].includes(axis) ||
    !(at >= 0 && at <= 1) ||
    !Number.isFinite(time) ||
    time < 0
  )
    throw new UsageError(usage);
  return { file, output, volume, at, axis, time };
}

export function sliceData(
  source: string,
  { volume, axis, at, time }: ReturnType<typeof sliceOptions>,
) {
  const root = astToThreeJS(parseShapeScript(source), { drawTextures: false });
  try {
    const volumes = sceneInfoOf(root).volumes ?? [];
    const spec = volumes[volume - 1];
    if (!spec)
      throw new UsageError(
        `No volume ${volume} in this scene (${volumes.length} volumes)`,
      );
    if (!isCloud(spec))
      throw new UsageError(
        `Volume ${volume} has no baked grids. Choose a cloud with built-in or extended densityAt shading.`,
      );
    return { spec, volume, axis, at, time: Math.min(time, spec.duration) };
  } finally {
    disposeObject3D(root);
  }
}

export function sliceHtml(data: ReturnType<typeof sliceData>, script: string) {
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cloud cross section</title>
<style>
body{margin:5vw auto;padding:0 4vw;max-width:1080px;background:#111927;color:#eef4fa;font:16px/1.6 system-ui}
h1{font-size:1.6rem;margin:0}p{color:#b8c8db}label{margin-right:1em}input{vertical-align:middle;width:28%}
select,input{accent-color:#8cdefd;color-scheme:dark}
header{display:grid;grid-template-columns:1fr 1fr;text-align:center;margin-top:2em}
canvas{display:block;width:100%}header span{color:#8cdefd}header label{color:#ffdc91}
</style>
<h1>Cloud cross section</h1><p id="details"></p>
<label>Axis <select id="axis"><option>x</option><option>y</option><option>z</option></select></label>
<label>Position <input id="at" type="range" min="0" max="1" step=".001"></label><output></output>
<section style="margin:auto"><header><span>Density</span><label>Light <select id="channel"><option>Direct sun</option><option>Diffuse sun</option><option>Open sky</option><option>Fill</option></select></label></header>
<canvas></canvas></section><p id="status">Loading grids… This report requires WebGL 2.</p>
<script type="application/json" id="data">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>
<script>${script.replace(/<\/script/gi, "<\\/script")}</script></html>`;
}

export async function runVolumeSlice(
  argv: readonly string[],
  cwd: string,
  stdout: (s: string) => void,
) {
  const options = sliceOptions(argv);
  const data = sliceData(
    await readFile(resolve(cwd, options.file), "utf8"),
    options,
  );
  await writeFile(
    resolve(cwd, options.output),
    sliceHtml(data, __SLICE_PAGE__),
    { flag: "wx" },
  );
  stdout(options.output + "\n");
}
