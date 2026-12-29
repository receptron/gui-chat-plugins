// Offline rigid takes. A pose is XYZ followed by a quaternion in XYZW order.
// Keep identifiers as text throughout, including IDs beyond JS integer precision.
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Euler, Quaternion } from "three";
import {
  encodeGeometry,
  geometryLiteral,
  MAX_GEOMETRY_BYTES,
} from "../shapescript/binaryGeometry";
import { UsageError } from "./args";
import { sceneOf } from "./check";
import { readBounded } from "./readBounded";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Expected a rigid take object");
  return value as Record<string, unknown>;
}
function vector(value: unknown, count: number): number[] {
  if (
    !Array.isArray(value) ||
    value.length !== count ||
    !value.every(
      (x) => typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= 1e8,
    )
  )
    throw Error("Expected " + count + " finite coordinates within ±100000000");
  return value;
}
const format = (n: number) => n.toFixed(12).replace(/\.?0+$/, "");
function angles(q: Quaternion, previous: number[]) {
  const { x, y, z } = new Euler().setFromQuaternion(q, "ZYX");
  // Choose the nearer equivalent ZYX solution and unwrap across ±pi.
  const near = (v: number[]) =>
    v.map((a, i) => {
      const r = -a / Math.PI;
      return r + 2 * Math.round(((previous[i] ?? 0) - r) / 2);
    });
  const distance = (v: number[]) =>
    Math.hypot(...v.map((a, i) => a - (previous[i] ?? 0)));
  const a = near([z, y, x]),
    b = near([z + Math.PI, Math.PI - y, x + Math.PI]);
  return distance(a) <= distance(b) ? a : b;
}

export function rigidSource(input: unknown) {
  const { version, up, fps, bodies, meshes } = record(input);
  if (
    version !== 1 ||
    (up !== "+Y" && up !== "+Z") ||
    typeof fps !== "number" ||
    !(fps >= 1 && fps <= 240) ||
    !Array.isArray(bodies) ||
    !bodies.length
  )
    throw Error(
      "Expected rigid take version 1, +Y or +Z up, 1–240 fps and bodies",
    );
  if (bodies.length > 512) throw Error("At most 512 rigid bodies");
  const xyz = ([x, y, z]: number[]) => {
    if (x === undefined || y === undefined || z === undefined)
      throw Error("Missing XYZ");
    return up === "+Z" ? [x, z, -y] : [x, y, z];
  };
  const ids = new Set<string>();
  const frames = record(bodies[0]).poses;
  if (
    !Array.isArray(frames) ||
    frames.length < 2 ||
    frames.length > 512 ||
    frames.length * bodies.length > 100000
  )
    throw Error("Expected 2–512 frames and at most 100000 rigid poses");
  let bytes = 0;
  const lines: string[] = [];
  function charge(size: number) {
    bytes += size;
    if (bytes > MAX_GEOMETRY_BYTES)
      throw Error("Combined rigid geometry exceeds 16 MiB");
  }
  function geometry(value: unknown, id: string) {
    const { vertices, faces } = record(value);
    if (!Array.isArray(vertices) || !Array.isArray(faces))
      throw Error("Missing geometry for " + id);
    const size = 12 + 20 * vertices.length + 12 * faces.length;
    charge(size);
    const data = encodeGeometry(
      vertices.map((v) => [...xyz(vector(v, 3)), 0, 0]),
      faces.map((f) => vector(f, 3)),
    );
    return { size, block: 'mesh { geometry "' + geometryLiteral(data) + '" }' };
  }
  const library: Record<string, unknown> =
    meshes === undefined ? {} : record(meshes);
  const shared = new Map<string, { size: number; name: string }>();
  function meshOf(body: Record<string, unknown>, id: string) {
    const { mesh } = body;
    if (mesh === undefined) return geometry(body, id).block;
    if ("vertices" in body || "faces" in body)
      throw Error("Choose mesh or inline geometry for " + id);
    if (
      typeof mesh !== "string" ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(mesh) ||
      !Object.hasOwn(library, mesh)
    )
      throw Error("Unknown or invalid mesh reference for " + id);
    const reuse = shared.get(mesh);
    if (reuse) {
      // Budget the expanded scene, even though the source stores the mesh once.
      charge(reuse.size);
      return reuse.name + " {}";
    }
    const { size, block } = geometry(library[mesh], mesh);
    const name = "RigidMesh" + shared.size;
    lines.push("define " + name + " {", block, "}");
    shared.set(mesh, { name, size });
    return name + " {}";
  }
  for (const value of bodies) {
    const body = record(value);
    const { id, poses } = body;
    if (
      typeof id !== "string" ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(id) ||
      ids.has(id)
    )
      throw Error(
        "Expected unique string body IDs of 1–64 letters, digits, _ or -",
      );
    ids.add(id);
    if (
      !Array.isArray(poses) ||
      poses.length !== frames.length ||
      poses.every((p) => p === null)
    )
      throw Error(
        "Expected aligned pose tracks with at least one visible sample for " +
          id,
      );
    const shape = meshOf(body, id);
    lines.push("animate {", 'name "piece-' + id + '"', "ease linear");
    let previous = [0, 0, 0];
    for (const [i, pose] of poses.entries()) {
      const key = "key " + String(i / fps);
      if (pose === null) {
        if (i === 0 || poses[i - 1] !== null || i === poses.length - 1)
          lines.push(key + " visible 0");
        continue;
      }
      const row = vector(pose, 7);
      const [x, y, z] = xyz(row.slice(3));
      const q = new Quaternion(x, y, z, row[6]);
      if (q.length() < 1e-8)
        throw Error("Invalid quaternion for " + id + " at frame " + i);
      previous = angles(q.normalize(), previous);
      lines.push(
        key +
          (i === 0 || poses[i - 1] === null ? " visible 1" : "") +
          " position " +
          xyz(row).map(format).join(" ") +
          " orientation " +
          previous.map(format).join(" "),
      );
    }
    lines.push(shape, "}");
  }
  return lines.join("\n") + "\n";
}

export async function rigidImport(argv: readonly string[], cwd: string) {
  const [, source, flag, output] = argv;
  if (
    argv.length !== 4 ||
    !source ||
    flag !== "-o" ||
    !output?.endsWith(".shape")
  )
    throw new UsageError("Use rigid-import take.json -o pieces.shape");
  const bytes = await readBounded(
    resolve(cwd, source),
    20 * 1024 * 1024,
    "rigid take",
  );
  const script = rigidSource(
    JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(bytes)),
  );
  sceneOf(script);
  await writeFile(resolve(cwd, output), script, { flag: "wx" });
  return output;
}
