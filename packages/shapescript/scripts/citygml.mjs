// Offline converter for one trusted PLATEAU tile, with one atlas per output.
import { readFileSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { resolve, dirname, relative, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import sharp from "sharp";
import { ShapeUtils, Vector2, Vector3 } from "three";

const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const numbers = (s, n) => {
  const values = String(s?.["#text"] ?? s)
    .trim()
    .split(/\s+/)
    .map(Number);
  if (values.length % n || !values.every(Number.isFinite))
    throw Error("Invalid coordinates");
  return values;
};

function visit(obj, lod, fn) {
  for (const [key, value] of Object.entries(obj)) {
    if (/^lod\d/i.test(key) && Number(key[3]) !== lod) continue;
    for (const item of list(value)) {
      if (item && typeof item === "object") {
        fn(key, item);
        visit(item, lod, fn);
      }
    }
  }
}

// Local tangent-plane approximation for a neighbourhood at the supplied latitude.
function projection(origin) {
  if (!origin) return ([e, n, h]) => [e, h, -n];
  const pair = numbers(origin.replace(",", " "), 2);
  const [lat, lon] = pair;
  if (pair.length !== 2 || Math.abs(lat) >= 90 || Math.abs(lon) > 180)
    throw Error("Invalid latitude or longitude");
  const rad = Math.PI / 180;
  const d = 1 - 0.00669438 * Math.sin(lat * rad) ** 2;
  const east = (6378137 * rad * Math.cos(lat * rad)) / Math.sqrt(d);
  const north = (6335439.327 * rad) / d ** 1.5;
  return ([a, b, h]) => [(b - lon) * east, h, (lat - a) * north];
}

// Project the polygon to its dominant plane for triangulation and restore
// source orientation even when the projection reverses winding.
function triangulate(rings) {
  const points = rings.flat().map((row) => new Vector3().fromArray(row));
  const normal = new Vector3();
  for (let i = 0; i < rings[0].length; i++)
    normal.add(
      new Vector3().crossVectors(points[i], points[(i + 1) % rings[0].length]),
    );
  const abs = normal.toArray().map(Math.abs);
  const axis = abs.indexOf(Math.max(...abs));
  const [outer, ...holes] = rings.map((r) =>
    r.map((row) => new Vector2(row[(axis + 1) % 3], row[(axis + 2) % 3])),
  );
  const result = ShapeUtils.triangulateShape(outer, holes);
  if (!result.length) throw Error("Cannot triangulate a polygon");
  return result.map(([a, b, c]) => {
    const cross = new Vector3()
      .subVectors(points[b], points[a])
      .cross(points[c].clone().sub(points[a]));
    return cross.dot(normal) < 0 ? [a, c, b] : [a, b, c];
  });
}

async function atlas(images, out, side) {
  const grid = Math.ceil(Math.sqrt(images.size));
  const tile = Math.floor(side / grid);
  if (tile < 8) throw Error("Too many textures for one atlas. Split the tile.");
  const layers = [];
  for (const [name, entry] of images) {
    const left = (layers.length % grid) * tile,
      top = Math.floor(layers.length / grid) * tile;
    const inner = tile - 4;
    const input = await sharp(name)
      .flatten({ background: "#808080" })
      .resize(inner, inner, { fit: "fill" })
      .extend({ top: 2, left: 2, bottom: 2, right: 2, extendWith: "copy" })
      .png()
      .toBuffer();
    layers.push({ input, left, top });
    entry.uv = (u, v) => [
      (left + 2 + inner * u) / side,
      1 - (top + 2 + inner * (1 - v)) / side,
    ];
  }
  const png = await sharp({
    create: { width: side, height: side, channels: 3, background: "black" },
  })
    .composite(layers)
    .png()
    .toBuffer();
  if (png.byteLength > 4_000_000)
    throw Error("Atlas exceeds 4 MB. Reduce --side.");
  writeFileSync(join(out, "texture.png"), png);
}

export async function convert(
  file,
  out,
  {
    origin,
    lod = 2,
    side = 1536,
    ground,
    bounds,
    tiles = false,
    binary = false,
  } = {},
) {
  if (!Number.isInteger(side) || side < 8 || side > 1732)
    throw Error("Atlas side must be 8 to 1732");
  const xml = readFileSync(file, "utf8");
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true)
    throw Error("Invalid or unsupported XML");
  const doc = new XMLParser({
    removeNSPrefix: true,
    ignoreAttributes: false,
    parseTagValue: false,
    processEntities: false,
  }).parse(xml);
  const base = dirname(realpathSync(file));
  const textures = new Map(),
    polygons = [],
    images = new Map();
  const project = projection(origin);
  const extent = bounds ? numbers(bounds.replaceAll(",", " "), 4) : [];
  const [west, south, east, north] = extent;
  if (ground && (!(west < east && south < north) || extent.length !== 4))
    throw Error("Ground requires --bounds west,south,east,north");
  visit(doc, Number(lod), (key, item) => {
    if (key === "Polygon" || key === "Triangle") polygons.push(item);
    if (ground || key !== "ParameterizedTexture") return;
    for (const target of list(item.target)) {
      for (const uv of list(target.TexCoordList?.textureCoordinates)) {
        const ring = uv["@_ring"]?.replace(/^#/, "");
        if (!ring) throw Error("Missing texture ring ID");
        textures.set(ring, { image: item.imageURI, coords: numbers(uv, 2) });
      }
    }
  });
  if (!polygons.length) throw Error("No polygons at selected LOD");
  function image(name) {
    const path = realpathSync(resolve(base, name));
    const rel = relative(base, path);
    if (!ground && (rel.startsWith("..") || isAbsolute(rel)))
      throw Error("Texture outside input directory");
    if (!images.has(path)) images.set(path, {});
    return images.get(path);
  }
  const prepared = polygons.map((poly) => {
    let mapped = false;
    const rings = [poly.exterior, ...list(poly.interior)].map(
      ({ LinearRing: ring }) => {
        const values = ring.posList
          ? numbers(ring.posList, 3)
          : list(ring.pos).flatMap((p) => numbers(p, 3));
        const t = textures.get(ring["@_id"]);
        if (t && t.coords.length !== (values.length / 3) * 2)
          throw Error("UV count mismatch");
        if (
          values.length < 12 ||
          !values.slice(-3).every((v, i) => v === values[i])
        )
          throw Error("Expected a closed XYZ ring");
        const rows = [];
        for (let i = 0; i < values.length / 3 - 1; i++) {
          const [x, y, z] = project(values.slice(i * 3, i * 3 + 3));
          const u = ground
            ? (x - west) / (east - west)
            : (t?.coords[i * 2] ?? 0);
          const v = ground
            ? (-z - south) / (north - south)
            : (t?.coords[i * 2 + 1] ?? 0);
          if (Math.min(u, v) < 0 || Math.max(u, v) > 1)
            throw Error("UV outside image. Check bounds or tiled UVs.");
          rows.push([x, y, z, u, v]);
        }
        const map = ground ? image(resolve(ground)) : t ? image(t.image) : null;
        if (mapped !== false && map !== mapped)
          throw Error("Inconsistent polygon ring textures");
        mapped = map;
        return rows;
      },
    );
    return { map: mapped, rows: rings.flat(), faces: triangulate(rings) };
  });
  mkdirSync(out, { recursive: true });
  if (images.size) await atlas(images, out, side);
  const lines = [];
  let triangles = 0;
  for (const textured of [false, true]) {
    const lookup = new Map(),
      vertices = [],
      faces = [];
    for (const p of prepared) {
      if (Boolean(p.map) !== textured) continue;
      const ids = p.rows.map(([x, y, z, u, v]) => {
        const row = [x, y, z, ...(p.map ? p.map.uv(u, v) : [0, 0])].map((v) =>
          Number(v.toFixed(8)),
        );
        const key = row.join(" ");
        if (!lookup.has(key)) {
          lookup.set(key, vertices.length);
          vertices.push(row);
        }
        return lookup.get(key);
      });
      for (const f of p.faces) faces.push(f.map((i) => ids[i]));
    }
    if (!faces.length) continue;
    triangles += faces.length;
    lines.push(
      "mesh {",
      textured ? 'color 1 1 1\ntexture "texture.png"' : "color .5 .5 .5",
    );
    if (binary || tiles) {
      const name = textured ? "wall.bin" : "base.bin";
      const { encodeGeometry } =
        await import("../src/shapescript/binaryGeometry.ts");
      writeFileSync(join(out, name), encodeGeometry(vertices, faces));
      lines.push('geometry "' + name + '"');
    } else
      lines.push(
        "vertices {",
        vertices.map((row) => row.join(" ")).join("\n"),
        "}",
        "faces {",
        faces.map((row) => row.join(" ")).join("\n"),
        "}",
      );
    lines.push("}");
  }
  writeFileSync(join(out, "tile.shape"), lines.join("\n"));
  if (tiles) {
    const { textureLevels } = await import("./texture-levels.mjs");
    const tile = await textureLevels(
      out,
      "tile",
      lines.join("\n"),
      prepared.flatMap((p) => p.rows),
      images.size ? "texture.png" : null,
    );
    writeFileSync(
      join(out, "tiles.json"),
      JSON.stringify({ tiles: [tile] }, null, 2),
    );
  }
  return { triangles, images: images.size };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const {
    positionals: [file, out],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      origin: { type: "string" },
      side: { type: "string" },
      lod: { type: "string" },
      ground: { type: "string" },
      bounds: { type: "string" },
      tiles: { type: "boolean" },
      binary: { type: "boolean" },
    },
  });
  if (!file || !out)
    throw Error(
      "Usage: node scripts/citygml.mjs INPUT.gml OUTPUT_DIR [--origin lat,lon] [--lod 2] [--binary]",
    );
  console.log(
    await convert(file, out, { ...values, side: Number(values.side ?? 1536) }),
  );
}
