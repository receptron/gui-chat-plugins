import { withBakedColours } from "../export/bake";
import { verifyBake } from "./verifyBake";
import { texturedUsdz } from "../export/texturedUsdz";
import { sceneToTexturedGlb } from "../export/glb";
import { exportPalette } from "./bake-usdz";
import path from "node:path";
import { readFile, stat, writeFile } from "node:fs/promises";

import * as T from "three";
import { buildScene } from "../cli/check";
import { sceneToGlb } from "../export/glb";
import { disposeObject3D } from "../shapescript/dispose";
import { loadGlb } from "../shapescript/glb";
export function bakeGlb(script: string) {
  return bake(script, false);
}
export function bakeUsdz(script: string) {
  return bake(script, true);
}
async function bake(script: string, usd: boolean, size?: number) {
  if (Buffer.byteLength(script) > 2 * 1024 * 1024)
    throw Error("Maximum source size is 2 MiB");
  const root = buildScene(script);

  try {
    return await withBakedColours(
      root,
      size,
      async ({ baked, vertices, meshes, repacked, outputVertices }) => {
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
        if (usd)
          return { ...(await exportPalette(root)), baked, vertices, meshes };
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
      },
    );
  } finally {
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
