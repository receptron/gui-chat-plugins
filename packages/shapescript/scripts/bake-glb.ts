// Local experiment. Feed the static GLB and USDZ writers vertex-coloured
// geometry, then check that the engine can reload the result.
import { exportPalette } from "./bake-usdz";
import { realpathSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import * as T from "three";
import { sceneInfoOf } from "../src/shapescript/toThreeJS";
import { buildScene } from "../src/cli/check";
import { sceneToGlb } from "../src/export/glb";
import { disposeObject3D } from "../src/shapescript/dispose";
import { loadGlb } from "../src/shapescript/glb";
import { glslInfo } from "../src/shapescript/glsl";
import {
  glslOf,
  glslOverlayOf,
  glslParamsOf,
} from "../src/shapescript/glslMaterial";
import { noiseOf } from "../src/shapescript/noise";
import { grainOf } from "../src/shapescript/grain";
import { animationOf } from "../src/shapescript/pose";
import { evaluateShade } from "../src/shapescript/shadeCpu";

const cap = 200_000;
export function bakeGlb(script: string) {
  return bake(script, false);
}
export function bakeUsdz(script: string) {
  return bake(script, true);
}
async function bake(script: string, usd: boolean) {
  if (Buffer.byteLength(script) > 2 * 1024 * 1024)
    throw Error("Maximum source size is 2 MiB");
  const root = buildScene(script);
  const restore: (() => void)[] = [];
  let baked = 0,
    vertices = 0,
    meshes = 0;
  try {
    if (animationOf(root)) throw Error("Expected a static model");
    const scene = sceneInfoOf(root);
    if (
      scene.textures?.length ||
      scene.warnings.some((w) => /texture/i.test(w))
    )
      throw Error("Image textures are unsupported");
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (o instanceof T.Line || o instanceof T.Points || o instanceof T.Sprite)
        throw Error("Only triangle meshes are supported");
      if (!(o instanceof T.Mesh)) return;
      const m = o.material,
        g = o.geometry;
      if (
        o instanceof T.InstancedMesh ||
        o instanceof T.SkinnedMesh ||
        o.morphTargetInfluences ||
        !(m instanceof T.MeshStandardMaterial) ||
        m instanceof T.MeshPhysicalMaterial ||
        m.transparent ||
        m.opacity !== 1 ||
        m.alphaTest ||
        m.vertexColors ||
        g.hasAttribute("color") ||
        glslOverlayOf(m) ||
        grainOf(m) ||
        noiseOf(m) ||
        m.userData.weathering ||
        m.userData.imprint ||
        m.userData.surfaceMaskBase ||
        m.userData.reliefLimit ||
        Object.values(m).some((v) => v instanceof T.Texture)
      )
        throw Error(
          "Only static opaque standard materials without textures, vertex colours, overlays or effects are supported",
        );
      const position = g.getAttribute("position"),
        normal = g.getAttribute("normal");
      vertices += position.count;
      if (vertices > cap) throw Error("Maximum vertex count is " + cap);
      meshes++;
      const shader = glslOf(m);
      if (!shader) return;
      const info = glslInfo(shader);
      if (
        info.mode !== 3 ||
        info.surface ||
        info.time ||
        m.flatShading ||
        !normal
      )
        throw Error(
          "Bake requires static vec3 shade and vertex normals. Surface, height, flat shading and time are unsupported.",
        );
      const scale = new T.Vector3()
        .setFromMatrixScale(o.matrixWorld)
        .max(new T.Vector3(1e-6, 1e-6, 1e-6));
      const p = new T.Vector3(),
        n = new T.Vector3();
      const rgb = new Float32Array(position.count * 3);
      const base = m.color.toArray(),
        params = glslParamsOf(m) ?? [0, 0, 0, 0];
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).multiply(scale);
        n.fromBufferAttribute(normal, i).divide(scale).normalize();
        if (!n.lengthSq()) throw Error("Missing vertex normal");
        rgb.set(
          evaluateShade(shader, p.toArray(), n.toArray(), base, params, 0)
            .color,
          3 * i,
        );
      }
      // The original geometry and material may be shared by differently scaled nodes.
      const geometry = g.clone(),
        mat = m.clone();
      geometry.setAttribute("color", new T.BufferAttribute(rgb, 3));
      mat.color.setRGB(1, 1, 1);
      mat.vertexColors = true;
      mat.userData = {};
      o.geometry = geometry;
      o.material = mat;
      restore.push(() => {
        o.geometry.dispose();
        o.geometry = g;
        o.material = m;
        mat.dispose();
      });
      baked++;
    });
    if (!baked) throw Error("Expected at least one static GLSL colour shader");
    if (usd) return { ...(await exportPalette(root)), baked, vertices, meshes };
    const bytes = await sceneToGlb(root);
    const reloaded = await loadGlb(bytes, false);
    try {
      let colored = 0;
      reloaded.traverse((o) => {
        if (
          o instanceof T.Mesh &&
          o.geometry.hasAttribute("color") &&
          o.material.vertexColors
        )
          colored++;
      });
      if (colored < baked) throw Error("GLB reimport lost vertex colours");
    } finally {
      disposeObject3D(reloaded);
    }
    return { bytes, baked, vertices, meshes };
  } finally {
    for (const undo of restore) undo();
    disposeObject3D(root);
  }
}

async function run() {
  const [file, out, ...rest] = process.argv.slice(2);
  if (!file || !out || rest.length || !/\.(glb|usdz)$/.test(out))
    throw Error(
      "Usage: tsx scripts/bake-glb.ts scene.shape output.glb|output.usdz",
    );
  const info = await stat(file);
  if (!info.isFile() || info.size > 2 * 1024 * 1024)
    throw Error("Expected a regular file up to 2 MiB");
  const usd = out.endsWith(".usdz");
  const { bytes, ...counts } = await bake(await readFile(file, "utf8"), usd);
  await writeFile(out, bytes, { flag: "wx" });
  console.log(
    JSON.stringify({
      ...counts,
      out,
      bytes: bytes.length,
      warning: usd
        ? "Face colours use at most 64 shades per baked mesh. No gradients inside a face. Static mesh appearance only."
        : "Vertex colours interpolate between existing vertices. Fine patterns may disappear. Only static mesh appearance is exported.",
    }),
  );
}
if (
  process.argv[1] &&
  pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url
)
  run().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
