import { scatterBlocks } from "./fieldBlocks";
import { scatterFields } from "./fieldScatter";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { compileFields, fieldNumber, surveyPoint } from "../shapescript/fields";
import { loadTerrainZip } from "../shapescript/terrainZip";
import { MAX_GLB_BYTES } from "../shapescript/glb";
import { UsageError } from "./args";

function record(v: unknown, names: string[]): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw Error("Expected object with " + names.join(", "));
  for (const key of Object.keys(v))
    if (!names.includes(key)) throw Error("Unknown field option " + key);
  return v as Record<string, unknown>;
}
export async function runField(
  args: string[],
  cwd: string,
  stdout: (s: string) => void,
): Promise<void> {
  const json = args[0] === "scatter" && args.at(-1) === "--json";
  const [command, input, flag, asset] = json ? args.slice(0, -1) : args;
  const verify: string[] = [];
  const terrain = flag === "--terrain" ? asset : undefined;
  const n = args.length - Number(json);
  if (command === "scatter" && flag === "--verify") {
    for (let i = 2; i < n; i += 2) {
      const file = args[i + 1];
      if (
        args[i] !== "--verify" ||
        !file ||
        file.startsWith("-") ||
        verify.length >= 32
      )
        throw new UsageError("Expected 1..32 --verify FILE pairs");
      verify.push(file);
    }
  }
  if (
    (command !== "sample" && command !== "scatter") ||
    !input ||
    !(n === 2 || (n === 4 && terrain) || verify.length)
  )
    throw new UsageError(
      "Use field sample|scatter fields.json [--terrain survey.zip] (scatter also accepts --json and blocks support repeated --verify Tower.shape)",
    );
  async function read(name: string, limit: number) {
    const file = resolve(cwd, name);
    const info = await stat(file);
    if (!info.isFile() || info.size > limit)
      throw Error("Expected file up to " + limit + " bytes");
    return readFile(file);
  }
  const doc = record(
    JSON.parse((await read(input, 1048576)).toString("utf8")),
    [
      "fields",
      "datum",
      "points",
      "grid",
      ...(command === "scatter" ? ["scatter", "blocks"] : []),
    ],
  );
  if (doc.blocks !== undefined) {
    if (terrain || Object.keys(doc).length !== 1)
      throw Error("Use blocks alone without a terrain");
    const sources: string[] = [];
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let remaining = 1048576;
    for (const file of verify) {
      const data = await read(file, remaining);
      remaining -= data.length;
      sources.push(decoder.decode(data));
    }
    stdout(scatterBlocks(doc.blocks, json, sources));
    return;
  }
  if (verify.length) throw new UsageError("--verify requires a blocks recipe");
  const sample = compileFields(doc.fields);
  const datum = doc.datum === undefined ? 0 : fieldNumber(doc.datum, "datum");
  const survey = terrain
    ? loadTerrainZip(await read(terrain, MAX_GLB_BYTES))
    : undefined;
  if (command === "scatter") {
    if (doc.points !== undefined) throw Error("Scatter requires a grid");
    stdout(scatterFields(doc, survey, datum, json));
    return;
  }
  const rows: Record<string, number>[] = [];
  function add(x: number, z: number, y = 0, slope = 0) {
    rows.push(
      sample(
        survey
          ? surveyPoint(survey, x, z, datum)
          : { x, z, elevation: y - datum, slope },
      ),
    );
  }
  const limit = 16384;
  if (doc.points !== undefined && doc.grid === undefined) {
    if (
      !Array.isArray(doc.points) ||
      !doc.points.length ||
      doc.points.length > limit
    )
      throw Error("Use 1..16384 points");
    for (const point of doc.points) {
      if (!Array.isArray(point) || point.length !== (survey ? 2 : 4))
        throw Error(
          survey ? "Expected [x,z] with terrain" : "Expected [x,z,y,slope]",
        );
      const [x, z, y, slope] = point.map((v) => fieldNumber(v, "point"));
      add(fieldNumber(x, "x"), fieldNumber(z, "z"), y, slope);
    }
  } else if (doc.grid !== undefined && doc.points === undefined) {
    const g = record(doc.grid, [
      "x",
      "z",
      "step",
      "columns",
      "rows",
      ...(survey ? [] : ["y", "slope"]),
    ]);
    const w = fieldNumber(g.columns, "columns"),
      h = fieldNumber(g.rows, "rows"),
      step = fieldNumber(g.step, "step");
    if (
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      w < 1 ||
      h < 1 ||
      w * h > limit ||
      step <= 0
    )
      throw Error("Expected positive step and 1..16384 grid points");
    const x = fieldNumber(g.x, "x"),
      z = fieldNumber(g.z, "z");
    const y = g.y === undefined ? 0 : fieldNumber(g.y, "y"),
      slope = g.slope === undefined ? 0 : fieldNumber(g.slope, "slope");
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) add(x + i * step, z + j * step, y, slope);
  } else throw Error("Specify exactly one of points or grid");
  stdout(JSON.stringify({ samples: rows }) + "\n");
}
