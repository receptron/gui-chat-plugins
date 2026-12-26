// Texture LOD keeps silhouettes and reuses identical binary geometry URLs.
import sharp from "sharp";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Box3, Vector3 } from "three";

import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";

export async function textureLevels(
  dir,
  id,
  source,
  vertices,
  texture,
  building = false,
) {
  const box = new Box3();
  for (const v of vertices) box.expandByPoint(new Vector3().fromArray(v));
  const geometry = Object.fromEntries(
    [...source.matchAll(/^geometry "([\w.-]+\.bin)"/gm)].map(([, name]) => [
      name,
      name,
    ]),
  );
  const levels = [];
  const add = (label, script, options) => {
    const file = id + "-" + label + ".shape";
    writeFileSync(join(dir, file), script);
    levels.push({ script: file, geometry, ...options });
  };
  if (texture) {
    const full = join(dir, texture);
    const { width, height } = await sharp(full).metadata();
    add("near", source, {
      until: 800,
      textures: { [texture]: { file: texture, width, height } },
    });
    const file = id + "-medium.png";
    const medium = await sharp(full)
      .resize({
        width: 512,
        height: 512,
        fit: "inside",
        withoutEnlargement: true,
      })
      .png()
      .toFile(join(dir, file));
    add("medium", source, {
      until: 1800,
      textures: {
        [texture]: { file, width: medium.width, height: medium.height },
      },
    });
    const pixel = await sharp(full)
      .resize(1, 1, { fit: "fill" })
      .removeAlpha()
      .toColourspace("srgb")
      .raw()
      .toBuffer();
    const rgb = Array.from(pixel, (c) =>
      Math.pow(c / 255, 2.2).toFixed(5),
    ).join(" ");
    if (building) {
      const { encodeGeometry } =
        await import("../src/shapescript/binaryGeometry.ts");
      const hull = new ConvexGeometry(
        vertices.map((row) => new Vector3().fromArray(row)),
      );
      const pos = hull.getAttribute("position");
      const rows = Array.from({ length: pos.count }, (_, i) => [
        pos.getX(i),
        pos.getY(i),
        pos.getZ(i),
        0,
        0,
      ]);
      const faces = Array.from({ length: pos.count / 3 }, (_, i) => [
        3 * i,
        3 * i + 1,
        3 * i + 2,
      ]);
      const name = id + "-hull.bin";
      writeFileSync(join(dir, name), encodeGeometry(rows, faces));
      const credits = source
        .split("\n")
        .filter((line) => line.startsWith("//"))
        .join("\n");
      source =
        credits + "\nmesh {\ncolor " + rgb + '\ngeometry "' + name + '"\n}';
      add("far", source, { geometry: { [name]: name } });
      return {
        id,
        bounds: [...box.min.toArray(), ...box.max.toArray()],
        levels,
      };
    }
    source = source.replace(
      'color 1 1 1\ntexture "' + texture + '"',
      "color " + rgb,
    );
  }
  add("far", source, {});
  return { id, bounds: [...box.min.toArray(), ...box.max.toArray()], levels };
}
