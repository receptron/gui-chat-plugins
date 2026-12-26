// Batch the per-wall planar decals in a PLATEAU building cache into UVs.
// For static, opaque, fully covered single-decal walls and solid backing only.
import { readFileSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Vector3 } from "three";
import { astToThreeJS, parseShapeScript } from "../dist/core.js";

const [cache, out] = process.argv.slice(2);
const tiles = [];
const stream = process.argv.includes("--tiles");
const binary = stream || process.argv.includes("--binary");
const pack =
  binary &&
  (await import("../src/shapescript/binaryGeometry.ts")).encodeGeometry;
mkdirSync(out, { recursive: true });
const output = [];
let before = 0,
  after = 0,
  triangles = 0;
const round = (n) => Number(n.toFixed(7));
for (const file of readdirSync(cache)
  .filter((f) => f.endsWith(".json"))
  .sort()) {
  const { name, block, texture, ref } = JSON.parse(
    readFileSync(join(cache, file), "utf8"),
  );
  if (!/^\w+$/.test(name)) throw Error("Invalid name");
  const root = astToThreeJS(
    parseShapeScript("define " + name + " " + block + "\n" + name),
    {
      textures: {
        "texture.png": { width: 1, height: 1, data: new Uint8Array(4) },
      },
    },
  );
  root.updateMatrixWorld(true);
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    before++;
    const shader = { vertexShader: "", fragmentShader: "", uniforms: {} };
    o.material.onBeforeCompile(shader);
    const {
      decalFrame: frame,
      decalSize: size,
      decalCrop: crop,
      decalFrame1: extra,
    } = shader.uniforms;
    if (extra || o.material.transparent)
      throw Error("Need opaque walls with at most one decal");
    const key = frame ? "texture" : o.material.color.toArray().join(" ");
    if (!groups.has(key))
      groups.set(key, { vertices: [], faces: [], lookup: new Map() });
    const { vertices, faces, lookup } = groups.get(key);
    const geo = o.geometry;
    const ids = [];
    for (
      let i = 0;
      i < (geo.index?.count ?? geo.attributes.position.count);
      i++
    ) {
      const p = new Vector3().fromBufferAttribute(
        geo.attributes.position,
        geo.index?.getX(i) ?? i,
      );
      let u = 0,
        v = 0;
      if (frame) {
        const q = p.clone().applyMatrix4(frame.value);
        const x = q.x / size.value.x + 0.5,
          y = q.y / size.value.y + 0.5;
        if (Math.min(x, y) < -0.01 || Math.max(x, y) > 1.01)
          throw Error("Partial decal on " + name);
        u = crop.value.x + x * crop.value.z;
        v = crop.value.y + y * crop.value.w;
      }
      const row = [...p.applyMatrix4(o.matrixWorld).toArray(), u, v].map(round);
      const k = row.join(" ");
      if (!lookup.has(k)) {
        lookup.set(k, vertices.length);
        vertices.push(row);
      }
      ids.push(lookup.get(k));
      if (ids.length === 3) {
        faces.push(ids.splice(0));
        triangles++;
      }
    }
  });
  const start = output.length;
  output.push(
    "// Adapted from " +
      ref +
      " by snakajima (CC BY 4.0), PLATEAU Shinjuku 2023",
  );
  writeFileSync(
    join(out, name + ".png"),
    Buffer.from(texture.split(",")[1], "base64"),
  );
  let i = 0;
  for (const [key, { vertices, faces }] of groups) {
    after++;
    output.push(
      "mesh {",
      key === "texture"
        ? 'color 1 1 1\ntexture "' + name + '.png"'
        : "color " + key,
    );
    if (binary) {
      const bin = name + ++i + ".bin";
      writeFileSync(join(out, bin), pack(vertices, faces));
      output.push('geometry "' + bin + '"');
    } else
      output.push(
        "vertices {",
        ...vertices.map((row) => row.join(" ")),
        "}",
        "faces {",
        ...faces.map((row) => row.join(" ")),
        "}",
      );
    output.push("}");
  }
  if (stream) {
    const { textureLevels } = await import("./texture-levels.mjs");
    tiles.push(
      await textureLevels(
        out,
        name,
        output.slice(start).join("\n"),
        [...groups.values()].flatMap((g) => g.vertices),
        name + ".png",
        true,
      ),
    );
  }
}
if (stream)
  writeFileSync(join(out, "tiles.json"), JSON.stringify({ tiles }, null, 2));
output.push(
  "background .81 .87 .93",
  "light { color 1 1 1 1.65 }",
  "camera {",
  "position -1140 640 475",
  "target 30 95 100",
  "fov .182",
  "}",
);
writeFileSync(join(out, "district.shape"), output.join("\n"));
console.log({ before, after, triangles });
