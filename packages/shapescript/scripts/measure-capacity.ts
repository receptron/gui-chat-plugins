// Measure how many parts a model can have, and what they cost: the time
// `astToThreeJS` takes, the bytes of geometry the model holds, the geometries
// and materials it makes, which budget refuses a model that is too large, and
// what the model then costs the code after it (the tool's report, a viewer's
// display, a GLB and an STL). For developers: nothing ships it.
//
//   yarn tsx --expose-gc scripts/measure-capacity.ts [--runs 3] [--json out.json] [--only <text>] [--no-exports]
//
// Each case is a script of N parts written as a loop, the way an assistant
// writes one: the same part again and again (`same`), parts that differ in
// size (`distinct`), and parts that differ in colour. A case that a budget
// refuses prints the refusal. Times are the median of the runs; the rest is
// the first run's.

import { parseArgs } from "node:util";
import { writeFileSync } from "node:fs";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { shapeReportOf } from "../src/shapescript/report";
import { disposeObject3D } from "../src/shapescript/dispose";
import { createModelDisplay } from "../src/display/instancing";
import { sceneToGlb } from "../src/export/glb";
import { sceneToStl } from "../src/export/stl";

const { values } = parseArgs({
  options: {
    runs: { type: "string", default: "3" },
    json: { type: "string" },
    only: { type: "string" },
    "no-exports": { type: "boolean", default: false },
  },
});
const runs = Number(values.runs);

/** A loop of `count` parts on a grid, 100 to a row. */
const grid = (count: number, body: string, before = ""): string =>
  `${before}
for i in 0 to ${count - 1} {
  translate (i % 100) * 1.5 0 floor(i / 100) * 1.5
  ${body}
  translate -(i % 100) * 1.5 0 -floor(i / 100) * 1.5
}`;

/** A size of its own for every part, however many: no two share. */
const DISTINCT = "sphere { size 0.5 + i / 20000 }";

const CASES: { name: string; script: string; options?: ConversionOptions }[] = [
  { name: "cube x 20k, same", script: grid(20_000, "cube") },
  { name: "cube x 100k, same", script: grid(100_000, "cube") },
  {
    name: "cube x 100k, a size each",
    script: grid(100_000, "cube { size 0.5 + i / 200000 }"),
  },
  { name: "sphere x 4k, same", script: grid(4_000, "sphere") },
  { name: "sphere x 8k, same", script: grid(8_000, "sphere") },
  { name: "sphere x 18k, same", script: grid(18_000, "sphere") },
  { name: "sphere x 20k, same", script: grid(20_000, "sphere") },
  { name: "sphere x 4k, distinct size", script: grid(4_000, DISTINCT) },
  {
    name: "sphere x 4k, distinct size, shareRepeats false",
    script: grid(4_000, DISTINCT),
    options: { shareRepeats: false },
  },
  { name: "sphere x 8k, distinct size", script: grid(8_000, DISTINCT) },
  {
    name: "sphere x 8k, 10 colours",
    script: grid(8_000, "sphere { color (i % 10) / 10 0.5 0.5 }"),
  },
  {
    name: "sphere x 8k, colour each",
    script: grid(8_000, "sphere { color (i % 8000) / 8000 0.5 0.5 }"),
  },
  {
    name: "cylinder x 8k, same, detail 64",
    script: grid(8_000, "cylinder", "detail 64"),
  },
  {
    name: "sphere+cube x 8k in groups",
    script: grid(8_000, "group { sphere\n translate 0 1 0\n cube }"),
  },
  {
    name: "difference x 300 (CSG)",
    script: grid(300, "difference { cube\n sphere { size 1.2 } }"),
  },
  {
    name: "sphere x 8k, same, caller maxVertices 5M",
    script: grid(8_000, "sphere"),
    options: { maxVertices: 5_000_000 },
  },
];

interface Measured {
  name: string;
  ok: boolean;
  error?: string;
  ms: number;
  meshes: number;
  geometries: number;
  materials: number;
  vertices: number;
  geometryBytes: number;
  heapBytes: number;
  reportMs?: number;
  displayMs?: number;
  drawn?: number;
  glbMs?: number;
  glbBytes?: number;
  stlMs?: number;
  stlBytes?: number;
}

const gc = (globalThis as { gc?: () => void }).gc;
if (!gc)
  console.warn(
    "No `gc` (run with --expose-gc): the heap column is not after a collection.",
  );

/** A full collection: array buffers are freed a turn after their owners. */
async function collect(): Promise<void> {
  for (let pass = 0; pass < 3; pass++) {
    gc?.();
    await new Promise((done) => setImmediate(done));
  }
}

const timed = async <T>(run: () => T | Promise<T>): Promise<[T, number]> => {
  const started = performance.now();
  const value = await run();
  return [value, performance.now() - started];
};

async function measureOnce(
  script: string,
  options: ConversionOptions = {},
): Promise<Omit<Measured, "name">> {
  await collect();
  const heapBefore = process.memoryUsage();
  const started = performance.now();
  let group: THREE.Group;
  try {
    group = astToThreeJS(parseShapeScript(script), options);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      ms: performance.now() - started,
      meshes: 0,
      geometries: 0,
      materials: 0,
      vertices: 0,
      geometryBytes: 0,
      heapBytes: 0,
    };
  }
  const ms = performance.now() - started;
  // What the built model holds: collected first, the model still referenced.
  await collect();
  const heapAfter = process.memoryUsage();
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  let meshes = 0;
  let vertices = 0;
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    geometries.add(mesh.geometry);
    for (const one of [mesh.material].flat()) materials.add(one);
    vertices += mesh.geometry.getAttribute("position").count;
  });
  let geometryBytes = 0;
  for (const geometry of geometries) {
    for (const attribute of Object.values(geometry.attributes))
      geometryBytes += (attribute as THREE.BufferAttribute).array.byteLength;
    geometryBytes += geometry.index?.array.byteLength ?? 0;
  }
  const [, reportMs] = await timed(() => {
    sceneInfoOf(group);
    shapeReportOf(group);
  });
  const [display, displayMs] = await timed(() => createModelDisplay(group));
  const drawn = display.stats.drawn;
  display.dispose();
  const exports: Partial<Measured> = {};
  if (!values["no-exports"]) {
    const [glb, glbMs] = await timed(() => sceneToGlb(group));
    const [stl, stlMs] = await timed(() => sceneToStl(group));
    Object.assign(exports, {
      glbMs,
      glbBytes: glb.byteLength,
      stlMs,
      stlBytes: stl.byteLength,
    });
  }
  disposeObject3D(group);
  return {
    ok: true,
    ms,
    meshes,
    geometries: geometries.size,
    materials: materials.size,
    vertices,
    geometryBytes,
    heapBytes:
      heapAfter.heapUsed +
      heapAfter.arrayBuffers -
      heapBefore.heapUsed -
      heapBefore.arrayBuffers,
    reportMs,
    displayMs,
    drawn,
    ...exports,
  };
}

const median = (list: number[]): number => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
};
const mb = (bytes: number | undefined): string =>
  bytes === undefined ? "" : `${(bytes / 1e6).toFixed(1)} MB`;
const ms = (value: number | undefined): string =>
  value === undefined ? "" : value.toFixed(0);

const results: Measured[] = [];
console.log(
  "| Case | Built | Build ms | Meshes | Geometries | Materials | Drawn vertices | Geometry bytes | Heap + buffers held | Report ms | Display ms (objects drawn) | GLB ms (bytes) | STL ms (bytes) |",
);
console.log(
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
);
for (const { name, script, options } of CASES) {
  if (values.only && !name.includes(values.only)) continue;
  const all: Omit<Measured, "name">[] = [];
  for (let run = 0; run < runs; run++)
    all.push(await measureOnce(script, options));
  const first = all[0] as Omit<Measured, "name">;
  const mid = (pick: (one: Omit<Measured, "name">) => number | undefined) => {
    const list = all.map(pick).filter((one) => one !== undefined);
    return list.length ? median(list) : undefined;
  };
  const one: Measured = {
    name,
    ...first,
    ms: mid((each) => each.ms) as number,
    heapBytes: mid((each) => each.heapBytes) as number,
    reportMs: mid((each) => each.reportMs),
    displayMs: mid((each) => each.displayMs),
    glbMs: mid((each) => each.glbMs),
    stlMs: mid((each) => each.stlMs),
  };
  results.push(one);
  console.log(
    one.ok
      ? `| ${name} | yes | ${ms(one.ms)} | ${one.meshes} | ${one.geometries} | ${one.materials} | ${one.vertices} | ${mb(one.geometryBytes)} | ${mb(one.heapBytes)} | ${ms(one.reportMs)} | ${ms(one.displayMs)} (${one.drawn}) | ${ms(one.glbMs)} (${mb(one.glbBytes)}) | ${ms(one.stlMs)} (${mb(one.stlBytes)}) |`
      : `| ${name} | no: ${one.error} | ${ms(one.ms)} | | | | | | | | | | |`,
  );
}
if (values.json)
  writeFileSync(
    values.json,
    `${JSON.stringify({ node: process.version, runs, results }, null, 2)}\n`,
  );
