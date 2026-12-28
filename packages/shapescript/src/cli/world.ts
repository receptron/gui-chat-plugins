import { createHash } from "node:crypto";
import { stat, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { options, rank } from "./fieldScatter";
import { browserBundle } from "./frames";
import { UsageError } from "./args";
import { neighbors, restoreWalk, type World } from "./walk";

export function planWorld(raw: unknown): World {
  const v = options(raw, [
    "map",
    "seed",
    "density",
    "cell",
    "step",
    "rise",
    "heights",
  ]);
  const { map, heights } = v;
  if (
    !Array.isArray(map) ||
    map.length < 2 ||
    map.length > 96 ||
    typeof map[0] !== "string" ||
    map[0].length < 2 ||
    map[0].length > 96 ||
    !map.every(
      (s) =>
        typeof s === "string" &&
        /^[.X~=ST]+$/.test(s) &&
        s.length === map[0].length,
    )
  )
    throw Error("Expected rectangular 2..96 map using . X ~ = S T");
  const w = map[0].length,
    cells = map.join("");
  const start = cells.indexOf("S"),
    goal = cells.indexOf("T");
  if (
    start < 0 ||
    goal < 0 ||
    start !== cells.lastIndexOf("S") ||
    goal !== cells.lastIndexOf("T")
  )
    throw Error("Place one start S and one goal T");
  function num(key: string, min: number, max: number, d: number) {
    const a = v[key] === undefined ? d : v[key];
    if (typeof a !== "number" || !Number.isFinite(a) || a < min || a > max)
      throw Error("Invalid " + key);
    return a;
  }
  const seed = num("seed", 0, 4294967295, 0),
    cell = num("cell", 3, 10, 4),
    density = num("density", 0, 1, 0.4),
    step = num("step", 0, 1, 0.3),
    rise = num("rise", -1, 1, 0);
  if (!Number.isInteger(seed)) throw Error("Expected integer seed");
  if (
    heights !== undefined &&
    (!Array.isArray(heights) ||
      heights.length !== cells.length ||
      !heights.every(
        (h) =>
          typeof h === "number" && Number.isFinite(h) && Math.abs(h) <= 1000,
      ))
  )
    throw Error("Supply one finite height per cell within ±1000");
  const y: number[] =
    heights ??
    Array.from(cells, (_, i) => rise * (map.length - 1 - Math.floor(i / w)));
  const key = createHash("sha256")
    .update(JSON.stringify([1, cells, w, seed, density, cell, step, y]))
    .digest("hex");
  const world: World = {
    key,
    w,
    cells,
    start,
    goal,
    y,
    step,
    cell,
    trees: {},
    path: [],
  };
  const queue = [start],
    parent = new Map([[start, -1]]);
  let closest = start;
  const distance = (i: number) =>
    Math.abs((i % w) - (goal % w)) +
    Math.abs(Math.floor(i / w) - Math.floor(goal / w));
  for (const i of queue) {
    if (distance(i) < distance(closest)) closest = i;
    if (i === goal) break;
    for (const next of neighbors(world, i))
      if (!parent.has(next)) {
        parent.set(next, i);
        queue.push(next);
      }
  }
  if (!parent.has(goal))
    throw Error(
      "Unreachable goal. Check water, buildings and step limit near column " +
        (closest % w) +
        ", row " +
        Math.floor(closest / w),
    );
  for (let i = goal; i >= 0; i = parent.get(i) ?? -1) world.path.push(i);
  world.path.reverse();
  const reserved = new Set(world.path);
  for (let i = 0; i < cells.length; i++) {
    const id = "tree:" + (i % w) + ":" + Math.floor(i / w);
    if (cells[i] === "." && !reserved.has(i) && rank(seed, id) < density)
      world.trees[i] = id;
  }
  return world;
}

export async function runWorld(
  args: string[],
  cwd: string,
  stdout: (s: string) => void,
) {
  const [file, ...flags] = args;
  const take = (flag: string) => {
    const i = flags.indexOf(flag);
    if (i === -1) return;
    const value = flags[i + 1];
    if (!value || value.startsWith("-"))
      throw new UsageError("Missing value for " + flag);
    flags.splice(i, 2);
    return value;
  };
  const html = take("--html"),
    state = take("--state");
  if (!file || flags.length)
    throw new UsageError(
      "world map.json [--state save.json] [--html walk.html]",
    );
  async function load(path: string) {
    const f = resolve(cwd, path),
      s = await stat(f);
    if (!s.isFile() || s.size > 1024 * 1024)
      throw Error("Expected a JSON file up to 1 MiB");
    return JSON.parse(await readFile(f, "utf8"));
  }
  const world = planWorld(await load(file));
  const save = restoreWalk(world, state ? await load(state) : undefined);
  if (html) {
    const json = JSON.stringify({ world, save }).replaceAll("<", "\\u003c");
    await writeFile(
      resolve(cwd, html),
      `<!DOCTYPE html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forest trail · Mulmo3D</title><style>body{margin:0;background:#123033;color:white;font:15px system-ui}canvas{display:block}aside,nav{position:fixed;left:4%;padding:16px;background:#102828dd;border-radius:14px}aside{top:5%}nav{bottom:5%}button{padding:9px;margin:3px;color:white;background:#36554b;border:0;border-radius:7px;cursor:pointer}nav{max-width:86%}#map{position:fixed;right:4%;top:5%;width:min(24vw,185px);border:5px solid #102828dd;border-radius:10px}@media(max-width:550px){aside{font-size:11px}h2{font-size:15px}button{font-size:12px;padding:5px}}button:first-child{background:#daab5d;color:#102828}small{letter-spacing:.18em;color:#efcf98}h2{margin:6px 0}</style><body><canvas id="map"></canvas><aside><small>MULMO3D / TRAIL</small><h2>森を抜けて、塔へ</h2><span id="info"></span></aside><nav><button id="go">道を歩く</button><button id="turn">左</button><button id="forward">前進</button><button id="right">右</button><button id="cut">伐採</button><button id="save">保存</button><button id="load">読込</button><input id="loadFile" type="file" accept=".json" hidden><button id="reset">最初から</button></nav><script id="walk-data" type="application/json">${json}</script><script>${browserBundle().replace(new RegExp("</script", "ig"), "<\\/script")}</script></body></html>`,
      { flag: "wx" },
    );
  }
  stdout(JSON.stringify({ world, save }) + "\n");
}
