// A deterministic offline diffuse bake. The viewer only receives RGB samples.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import * as T from "three";
import { MeshBVH } from "three-mesh-bvh";
import { decodeGrid } from "../shapescript/irradiance";
import { parseShapeScript } from "../shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../shapescript/toThreeJS";
import { animationOf } from "../shapescript/pose";
import { disposeObject3D } from "../shapescript/dispose";
import { UsageError } from "./args";
import {
  SCRIPT_LIGHT_SPREAD,
  SCRIPT_LIGHT_PENUMBRA,
} from "../display/lighting";

const V = T.Vector3;
const clamp = T.MathUtils.clamp;
function gather(root: T.Group) {
  const dynamic = new Set(animationOf(root)?.tracks.map((t) => t.target));
  const positions: number[] = [],
    surfaces: T.MeshStandardMaterial[] = [];
  let skipped = 0;
  root.updateMatrixWorld(true);
  root.traverseVisible((obj) => {
    if (!(obj instanceof T.Mesh)) return;
    for (let parent: T.Object3D | null = obj; parent; parent = parent.parent) {
      if (dynamic.has(parent)) {
        skipped++;
        return;
      }
    }
    const m = obj.material;
    if (
      !(m instanceof T.MeshStandardMaterial) ||
      m.transparent ||
      obj instanceof T.SkinnedMesh ||
      obj instanceof T.InstancedMesh ||
      obj.morphTargetInfluences
    ) {
      skipped++;
      return;
    }
    const geo: T.BufferGeometry = obj.geometry;
    const p = geo.getAttribute("position"),
      ix = geo.index;
    if (!p) return;
    const point = new V();
    const end = Math.min(
      ix?.count ?? p.count,
      geo.drawRange.start + geo.drawRange.count,
    );
    for (let i = geo.drawRange.start; i + 2 < end; i += 3) {
      if (surfaces.length >= 250000)
        throw Error("GI bake limit is 250000 static triangles");
      for (let j = i; j < i + 3; j++) {
        point
          .fromBufferAttribute(p, ix ? ix.getX(j) : j)
          .applyMatrix4(obj.matrixWorld);
        if (!Number.isFinite(point.lengthSq()))
          throw Error("Non-finite GI geometry");
        positions.push(point.x, point.y, point.z);
      }
      surfaces.push(m);
    }
  });
  if (!surfaces.length) throw Error("GI needs opaque static meshes");
  const geometry = new T.BufferGeometry().setAttribute(
    "position",
    new T.Float32BufferAttribute(positions, 3),
  );
  geometry.computeBoundingBox();
  return { geometry, surfaces, skipped };
}
export function bakeProbes(
  root: T.Group,
  resolution = 10,
  samples = 96,
  bounces = 2,
) {
  for (const [n, min, max] of [
    [resolution, 2, 16],
    [samples, 8, 512],
    [bounces, 1, 5],
  ] as const)
    if (!Number.isInteger(n) || n < min || n > max)
      throw new UsageError(
        "GI expects --grid 2..16 --samples 8..512 --bounces 1..5",
      );
  const { geometry, surfaces, skipped } = gather(root);
  const box = geometry.boundingBox;
  if (!box) throw Error("No GI bounds");
  const size = box.getSize(new V()),
    span = Math.max(...size.toArray());
  if (
    span < 0.0001 ||
    span > 1e8 ||
    box.min.toArray().some((x) => Math.abs(x) > 1e8)
  )
    throw Error("Invalid GI bounds");
  size.max(new V().setScalar(span / resolution));
  const min = box.getCenter(new V()).addScaledVector(size, -0.5);
  const dims = size
    .toArray()
    .map((x) => Math.max(2, Math.round((resolution * x) / span)));
  const [nx = 2, ny = 2, nz = 2] = dims,
    count = nx * ny * nz;
  const lights = (sceneInfoOf(root).lights ?? []).filter(
    (l) => l.kind === "directional" || l.kind === "point" || l.kind === "spot",
  );
  if (!lights.length && !surfaces.some((m) => m.emissive.getHex()))
    throw Error(
      "GI needs a directional, point or spot light, or emissive mesh",
    );
  if (count * samples * bounces * (1 + lights.length) > 24000000)
    throw Error("GI ray budget exceeded. Lower grid, samples or bounces.");
  const tree = new MeshBVH(geometry, { indirect: true });
  const ray = new T.Ray(),
    shadow = new T.Ray(),
    eps = span * 1e-5;
  const result = new T.Color(),
    through = new T.Color(),
    sun = new T.Color();
  let random = 4357;
  const rand = () =>
    (random = (Math.imul(1664525, random) + 1013904223) >>> 0) / 4294967296;
  function trace(origin: T.Vector3, dir: T.Vector3) {
    ray.set(origin, dir);
    result.setRGB(0, 0, 0);
    through.setRGB(1, 1, 1);
    for (let j = 0; j < bounces; j++) {
      const hit = tree.raycastFirst(ray, T.DoubleSide, eps);
      if (!hit?.face) break;
      const m = surfaces[hit.faceIndex ?? -1];
      if (!m) break;
      const n = hit.face.normal;
      if (n.dot(ray.direction) > 0) n.negate();
      const point = hit.point.addScaledVector(n, eps);
      result.add(
        sun
          .copy(m.emissive)
          .multiplyScalar(m.emissiveIntensity)
          .multiply(through),
      );
      through.multiply(m.color).multiplyScalar(1 - m.metalness);
      for (const l of lights) {
        const d = shadow.direction;
        let distance = Infinity,
          power = l.intensity;
        if (l.position) {
          const a = l.position;
          d.set(a.x, a.y, a.z).sub(point);
          distance = d.length();
          if (distance < eps) continue;
          d.normalize();
          if (l.range && distance >= l.range) continue;
          power /= Math.max(0.01, distance ** (l.falloff ?? 0));
          if (l.range) power *= (1 - (distance / l.range) ** 4) ** 2;
          if (l.direction) {
            const axis = l.direction;
            const cone = ((l.spread ?? SCRIPT_LIGHT_SPREAD) * Math.PI) / 360;
            const cos = -(d.x * axis.x + d.y * axis.y + d.z * axis.z);
            if (cos <= Math.cos(cone)) continue;
            power *= T.MathUtils.smoothstep(
              cos,
              Math.cos(cone),
              Math.cos(cone * (1 - (l.penumbra ?? SCRIPT_LIGHT_PENUMBRA))),
            );
          }
        } else if (l.direction)
          d.set(-l.direction.x, -l.direction.y, -l.direction.z);
        else continue;
        const cosine = n.dot(d);
        if (cosine <= 0) continue;
        shadow.origin.copy(point);
        if (tree.raycastFirst(shadow, T.DoubleSide, eps, distance - eps))
          continue;
        result.add(
          sun
            .setRGB(...l.color)
            .multiplyScalar(power * cosine)
            .multiply(through),
        );
      }
      if (j + 1 < bounces) {
        ray.origin.copy(point);
        const z = 2 * rand() - 1,
          a = 2 * Math.PI * rand(),
          r = Math.sqrt(1 - z * z);
        ray.direction
          .set(r * Math.cos(a), r * Math.sin(a), z)
          .add(n)
          .normalize();
      }
    }
    return result;
  }
  const rgb = new Uint8Array(count * 18);
  const origin = new V(),
    dir = new V();
  for (let k = 0; k < count; k++) {
    origin
      .set(
        ((k % nx) + 0.5) / nx,
        ((Math.floor(k / nx) % ny) + 0.5) / ny,
        (Math.floor(k / (nx * ny)) + 0.5) / nz,
      )
      .multiply(size)
      .add(min);
    const sums = Array.from({ length: 6 }, () => new T.Color(0));
    const phase = rand() * Math.PI * 2;
    for (let i = 0; i < samples; i++) {
      const z = 1 - (2 * (i + 0.5)) / samples,
        angle = i * 2.39996322973 + phase,
        r = Math.sqrt(1 - z * z);
      dir.set(r * Math.cos(angle), r * Math.sin(angle), z);
      const c = trace(origin, dir);
      for (let axis = 0; axis < 3; axis++) {
        const v = dir.getComponent(axis),
          s = sums[2 * axis + Number(v < 0)];
        if (s) s.add(sun.copy(c).multiplyScalar((4 * Math.abs(v)) / samples));
      }
    }
    sums.forEach((s, side) =>
      rgb.set(
        s.toArray().map((x) => Math.round(255 * Math.sqrt(clamp(x / 8, 0, 1)))),
        3 * (side * count + k),
      ),
    );
  }
  geometry.dispose();
  const data =
    "GI1:" +
    [...dims, ...min.toArray(), ...size.toArray()].join(",") +
    ":" +
    Buffer.from(rgb).toString("base64");
  return {
    data,
    dims,
    skipped,
    triangles: surfaces.length,
    probes: count,
    samples,
    bounces,
  };
}
export async function gi(argv: readonly string[], cwd: string) {
  const [, file, ...args] = argv;
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i],
      value = args[i + 1];
    if (
      !key ||
      !value ||
      !["-o", "--grid", "--samples", "--bounces"].includes(key) ||
      flags.has(key)
    )
      throw new UsageError("Invalid or duplicate gi option: " + key);
    flags.set(key, value);
  }
  const output = flags.get("-o");
  if (!file || !output)
    throw new UsageError(
      "mulmo3d gi scene.shape -o lit.shape [--grid 10 --samples 96 --bounces 2]",
    );
  const script = await readFile(resolve(cwd, file), "utf8");
  const nodes = parseShapeScript(script);
  if (nodes.some((n) => n.type === "irradiance"))
    throw Error("Bake from the original source without irradiance");
  const root = astToThreeJS(nodes, { drawTextures: false });
  try {
    const { data, ...report } = bakeProbes(
      root,
      Number(flags.get("--grid") ?? 10),
      Number(flags.get("--samples") ?? 96),
      Number(flags.get("--bounces") ?? 2),
    );
    const baked =
      script + '\nirradiance {\n strength 1\n data "' + data + '"\n}\n';
    decodeGrid(data);
    parseShapeScript(baked);
    await writeFile(resolve(cwd, output), baked, { flag: "wx" });
    return JSON.stringify({ ...report, output });
  } finally {
    disposeObject3D(root);
  }
}
