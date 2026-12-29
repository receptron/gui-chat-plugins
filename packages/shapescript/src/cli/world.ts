import { createHash } from "node:crypto";
import { stat, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { options, rank } from "./fieldScatter";
import { browserBundle } from "./frames";
import { UsageError } from "./args";
import { migrateWalk, neighbors, restoreWalk, type World } from "./walk";

import { surveyPoint, fieldNumber } from "../shapescript/fields";
import { loadTerrainZip } from "../shapescript/terrainZip";
import { MAX_GLB_BYTES } from "../shapescript/glb";
import type { Survey } from "../shapescript/survey";
import { scheduleWorld } from "./worldSchedule";
import { sweepWorld } from "./worldCollision";
import { terrainEdges } from "./worldTerrain";
import { addOverpasses } from "./worldDeck";
import { occupy } from "./worldFootprints";

function mapOrigin(v: Record<string, unknown>) {
  const origin = v.origin === undefined ? [0, 0] : v.origin;
  if (!Array.isArray(origin) || origin.length !== 2)
    throw Error("Expected origin [x,z]");
  const x = fieldNumber(origin[0], "origin x"),
    z = fieldNumber(origin[1], "origin z");
  return [x, z] as const;
}

export function planWorld(
  raw: unknown,
  survey?: Survey,
  placements?: unknown,
  collision?: unknown,
): World {
  const v = options(raw, [
    "map",
    "seed",
    "density",
    "cell",
    "step",
    "rise",
    "heights",
    "origin",
    "overpasses",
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
    source = map.join("");
  const start = source.indexOf("S"),
    goal = source.indexOf("T");
  if (
    start < 0 ||
    goal < 0 ||
    start !== source.lastIndexOf("S") ||
    goal !== source.lastIndexOf("T")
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
      heights.length !== source.length ||
      !heights.every(
        (h) =>
          typeof h === "number" && Number.isFinite(h) && Math.abs(h) <= 1000,
      ))
  )
    throw Error("Supply one finite height per cell within ±1000");
  const [x, z] = mapOrigin(v);
  if (survey && (heights !== undefined || v.rise !== undefined))
    throw Error("Omit heights and rise with --terrain");
  const tiles = Array.from(source);
  const y: number[] =
    heights ??
    tiles.map((symbol, i) => {
      const row = Math.floor(i / w);
      if (!survey) return rise * (map.length - 1 - row);
      const px = x + (i % w) * cell,
        pz = z + row * cell;
      const { elevation } = surveyPoint(survey, px, pz);
      // Survey surface code 9 is water. Explicit bridges cross it.
      if (survey.surface(px, pz) === 9 && symbol !== "=" && symbol !== "X") {
        if (symbol === "S" || symbol === "T")
          throw Error(symbol + " lies on survey water");
        tiles[i] = "~";
      }
      return elevation;
    });
  const blocks =
    placements === undefined
      ? undefined
      : occupy(tiles, w, cell, x, z, placements, y);
  const cells = tiles.join("");
  const world: World = {
    ...(blocks ? { blocks } : {}),
    key: "",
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
  if (survey && v.overpasses !== undefined)
    throw Error("Overpasses require an explicit grid without --terrain");
  const ends = addOverpasses(
    world,
    v.overpasses === undefined ? [] : v.overpasses,
  );
  if (survey) {
    const blocked = terrainEdges(world, survey, x, z);
    if (blocked.some(Boolean)) world.terrainBlocked = blocked;
  }
  if (collision !== undefined)
    world.collision = sweepWorld(world, x, z, collision);
  world.key = createHash("sha256")
    .update(
      JSON.stringify([
        1,
        cells,
        w,
        seed,
        density,
        cell,
        step,
        y,
        ...(x || z ? [x, z] : []),
        ...(world.decks ? [world.decks] : []),
        ...(world.terrainBlocked ? [world.terrainBlocked] : []),
        ...(world.collision ? [world.collision] : []),
      ]),
    )
    .digest("hex");
  const queue = [start],
    parent = new Map([[start, -1]]);
  let closest = start;
  const distance = (i: number) =>
    Math.abs((i % w) - (goal % w)) +
    Math.abs(Math.floor((i % cells.length) / w) - Math.floor(goal / w));
  for (const i of queue) {
    if (distance(i) < distance(closest)) closest = i % cells.length;
    if (i === goal) break;
    for (const next of neighbors(world, i))
      if (!parent.has(next)) {
        parent.set(next, i);
        queue.push(next);
      }
  }
  if (!parent.has(goal))
    throw Error(
      "Unreachable goal. Check water, buildings, step limit" +
        (world.collision ? " and mesh clearance" : "") +
        (world.collision?.sweeps ? " including moving obstacle sweeps" : "") +
        " near column " +
        (closest % w) +
        ", row " +
        Math.floor(closest / w),
    );
  for (let i = goal; i >= 0; i = parent.get(i) ?? -1) world.path.push(i);
  world.path.reverse();
  const reserved = new Set(world.path);
  for (let i = 0; i < cells.length; i++) {
    const id = "tree:" + (i % w) + ":" + Math.floor(i / w);
    if (
      !ends.has(i) &&
      !world.decks?.[i] &&
      cells[i] === "." &&
      !reserved.has(i) &&
      rank(seed, id) < density
    )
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
    state = take("--state"),
    migrate = take("--migrate"),
    terrain = take("--terrain"),
    placements = take("--placements"),
    schedule = take("--schedule"),
    collision = take("--collision");
  if (schedule && (html || state || migrate))
    throw new UsageError(
      "--schedule is a JSON route query without --html, --state or --migrate",
    );
  if (migrate && !state) throw new UsageError("--migrate requires --state");
  if (!file || flags.length)
    throw new UsageError(
      "world map.json [--terrain survey.zip] [--placements scatter.json] [--collision mesh.json [--schedule START,STEP,COUNT]] [--state save.json [--migrate old-map.json]] [--html walk.html]",
    );
  async function read(path: string, limit: number) {
    const f = resolve(cwd, path),
      s = await stat(f);
    if (!s.isFile() || s.size > limit)
      throw Error("Expected file up to " + limit + " bytes");
    return readFile(f);
  }
  async function load(path: string, limit = 1048576) {
    return JSON.parse((await read(path, limit)).toString("utf8"));
  }
  const spec = await load(file);
  const survey = terrain
    ? loadTerrainZip(await read(terrain, MAX_GLB_BYTES))
    : undefined;
  const lots = placements ? await load(placements, 8388608) : undefined;
  const mesh = collision ? await load(collision, 8388608) : undefined;
  if (schedule) {
    const world = planWorld(spec, survey, lots);
    const [x, z] = mapOrigin(spec);
    stdout(
      JSON.stringify({ schedule: scheduleWorld(world, x, z, mesh, schedule) }) +
        "\n",
    );
    return;
  }
  const world = planWorld(spec, survey, lots, mesh);
  const raw = state ? await load(state) : undefined;
  async function resume(oldFile: string) {
    const oldSpec = await load(oldFile);
    const previous = planWorld(oldSpec, survey, lots, mesh);
    const [ox, oz] = mapOrigin(oldSpec);
    const [x, z] = mapOrigin(spec);
    if (ox !== x || oz !== z || previous.cell !== world.cell)
      throw Error("Migration requires the same origin and cell size");
    return migrateWalk(previous, world, raw);
  }
  const result = migrate
    ? await resume(migrate)
    : { save: restoreWalk(world, raw) };
  const { save } = result;
  if (html) {
    const json = JSON.stringify({ world, save }).replaceAll("<", "\\u003c");
    await writeFile(
      resolve(cwd, html),
      `<!DOCTYPE html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forest trail · Mulmo3D</title><style>body{margin:0;background:#123033;color:white;font:15px system-ui}canvas{display:block}aside,nav{position:fixed;left:4%;padding:16px;background:#102828dd;border-radius:14px}aside{top:5%}nav{bottom:5%}button{padding:9px;margin:3px;color:white;background:#36554b;border:0;border-radius:7px;cursor:pointer}nav{max-width:86%}#map{position:fixed;right:4%;top:5%;width:min(24vw,185px);border:5px solid #102828dd;border-radius:10px}@media(max-width:550px){aside{font-size:11px}h2{font-size:15px}button{font-size:12px;padding:5px}}button:first-child{background:#daab5d;color:#102828}small{letter-spacing:.18em;color:#efcf98}h2{margin:6px 0}</style><body><canvas id="map"></canvas><aside><small>MULMO3D / TRAIL</small><h2>${placements && world.cells.includes("X") ? "街区" : "森"}を抜けて、塔へ</h2><span id="info"></span></aside><nav><button id="go">道を歩く</button><button id="turn">左</button><button id="forward">前進</button><button id="right">右</button><button id="cut">伐採</button><button id="save">保存</button><button id="load">読込</button><input id="loadFile" type="file" accept=".json" hidden><button id="reset">最初から</button></nav><script id="walk-data" type="application/json">${json}</script><script>${browserBundle().replace(new RegExp("</script", "ig"), "<\\/script")}</script></body></html>`,
      { flag: "wx" },
    );
  }
  stdout(JSON.stringify({ world, ...result }) + "\n");
}
