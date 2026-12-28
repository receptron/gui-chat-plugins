import { verifyBake } from "./verifyBake";
import { bakeTexture } from "./bakeTexture";
import { texturedUsdz } from "./texturedUsdz";
import { sceneToTexturedGlb } from "../export/glb";
import { exportPalette } from "./bake-usdz";
import path from "node:path";
import { readFile, stat, writeFile } from "node:fs/promises";

import * as T from "three";
import { sceneInfoOf } from "../shapescript/toThreeJS";
import { buildScene } from "../cli/check";
import { sceneToGlb } from "../export/glb";
import { disposeObject3D } from "../shapescript/dispose";
import { loadGlb } from "../shapescript/glb";
import { glslInfo } from "../shapescript/glsl";
import {
  glslOf,
  glslOverlayOf,
  glslParamsOf,
} from "../shapescript/glslMaterial";
import { noiseOf } from "../shapescript/noise";
import { grainOf } from "../shapescript/grain";
import { animationOf } from "../shapescript/pose";
import { evaluateShade } from "../shapescript/shadeCpu";

const cap = 200_000;
export function bakeGlb(script: string) {
  return bake(script, false);
}
export function bakeUsdz(script: string) {
  return bake(script, true);
}
async function bake(script: string, usd: boolean, size?: number) {
  let repacked = 0,
    outputVertices = 0;
  if (Buffer.byteLength(script) > 2 * 1024 * 1024)
    throw Error("Maximum source size is 2 MiB");
  const root = buildScene(script);
  const restore: (() => void)[] = [];
  let baked = 0,
    vertices = 0,
    triangles = 0,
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
      if (size) {
        triangles += (g.index?.count ?? position.count) / 3;
        if (!Number.isInteger(triangles) || triangles > 200000)
          throw Error("Texture bake limited to 200,000 triangles");
      }
      if (vertices > cap) throw Error("Maximum vertex count is " + cap);
      meshes++;
      const shader = glslOf(m);
      if (!shader) {
        outputVertices += position.count;
        return;
      }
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
      const base = m.color.toArray(),
        params = glslParamsOf(m) ?? [0, 0, 0, 0];
      const mat = m.clone();
      let geometry: T.BufferGeometry;
      if (size) {
        if (baked >= 32 || (baked + 1) * size * size > 4194304)
          throw Error(
            "Texture bake limited to 32 maps and 4,194,304 total texels",
          );
        const result = bakeTexture(g, size, scale, shader, base, params);
        geometry = result.geometry;
        mat.map = result.map;
        if (result.repacked) repacked++;
      } else {
        const p = new T.Vector3(),
          n = new T.Vector3();
        const rgb = new Float32Array(position.count * 3);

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
        geometry = g.clone();
        geometry.setAttribute("color", new T.BufferAttribute(rgb, 3));
      }
      outputVertices += geometry.getAttribute("position").count;
      mat.color.setRGB(1, 1, 1);
      mat.vertexColors = !size;
      mat.userData = {};
      o.geometry = geometry;
      o.material = mat;
      restore.push(() => {
        o.geometry.dispose();
        o.geometry = g;
        o.material = m;
        mat.map?.dispose();
        mat.dispose();
      });
      baked++;
    });
    if (!baked) throw Error("Expected at least one static GLSL colour shader");
    if (size) {
      const bytes = usd
        ? await texturedUsdz(root)
        : await sceneToTexturedGlb(root);
      const verifiedMaps = await verifyBake(root, bytes, usd);
      if (verifiedMaps !== baked) throw Error("Missing baked texture");
      return {
        bytes,
        verifiedMaps,
        baked,
        vertices,
        meshes,
        textureSize: size,
        repacked,
        outputVertices,
      };
    }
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

export async function runBake(args: readonly string[], cwd: string) {
  const [file, out] = args.slice(0, 2).map((x) => path.resolve(cwd, x));
  if (
    !file ||
    !out ||
    (args.length !== 2 &&
      (args.length !== 4 ||
        args[2] !== "--texture" ||
        !/^(64|128|256|512|1024)$/.test(args[3] ?? ""))) ||
    !/\.(glb|usdz)$/.test(out)
  )
    throw Error(
      "Usage: mulmo3d bake scene.shape output.glb|output.usdz [--texture 64|128|256|512|1024]",
    );
  const info = await stat(file);
  if (!info.isFile() || info.size > 2 * 1024 * 1024)
    throw Error("Expected a regular file up to 2 MiB");
  const usd = out.endsWith(".usdz");
  const size = args[3] ? Number(args[3]) : undefined;
  const { bytes, ...counts } = await bake(
    await readFile(file, "utf8"),
    usd,
    size,
  );
  await writeFile(out, bytes, { flag: "wx" });
  return JSON.stringify({
    ...counts,
    out,
    bytes: bytes.length,
    warning: size
      ? "Static sRGB colour only. Small details may alias. Repacked UVs use separate triangle islands."
      : usd
        ? "Face colours use at most 64 shades per baked mesh. No gradients inside a face. Static mesh appearance only."
        : "Vertex colours interpolate between existing vertices. Fine patterns may disappear. Only static mesh appearance is exported.",
  });
}
