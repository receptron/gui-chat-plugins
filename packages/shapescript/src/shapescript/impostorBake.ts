import { LeafLOD } from "./screenLod";
import * as T from "three";
import { at } from "./at";

// The baker is also used during scene construction, before deferred
// textures and material hooks have been installed.
function plain(material: T.Material): T.MeshStandardMaterial {
  if (
    !(material instanceof T.MeshStandardMaterial) ||
    material instanceof T.MeshPhysicalMaterial ||
    !material.visible ||
    material.transparent ||
    material.opacity !== 1 ||
    material.wireframe ||
    material.alphaTest ||
    material.alphaHash ||
    !material.colorWrite ||
    !material.depthTest ||
    !material.depthWrite ||
    material.emissive.r ||
    material.emissive.g ||
    material.emissive.b ||
    material.onBeforeCompile !== T.Material.prototype.onBeforeCompile ||
    material.clippingPlanes?.length ||
    Object.values(material).some((value) => value instanceof T.Texture) ||
    [
      "texture",
      "grain",
      "noise",
      "glsl",
      "glslOverlay",
      "weathering",
      "imprint",
      "toon",
      "decal",
      "surfaceMaps",
    ].some((key) => key in material.userData)
  )
    throw Error(
      "impostor needs opaque standard materials without textures, emission or custom shaders",
    );
  return material;
}

type Batch = {
  geometry: T.BufferGeometry;
  matrix: T.Matrix4;
  material: T.MeshStandardMaterial;
  start: number;
  end: number;
};

// Match the draw ranges Three uses for a single material or material
// groups. Compose local matrices so neither ancestors nor the current
// world's LOD selection move the prototype, and leave the source intact.
function batches(source: T.Object3D) {
  let triangles = 0,
    nodes = 0;
  const parts: Batch[] = [];
  function visit(node: T.Object3D, parent: T.Matrix4, depth: number) {
    if (++nodes > 10000 || depth > 256)
      throw Error("impostor source hierarchy is too large");
    if (node.parent instanceof LeafLOD) {
      if (node.parent.children[0] !== node) return;
    } else if (node !== source && !node.visible) return;
    const matrix = node.matrixAutoUpdate
      ? new T.Matrix4().compose(node.position, node.quaternion, node.scale)
      : node.matrix.clone();
    matrix.premultiply(parent);
    if (node instanceof T.Mesh) {
      const geometry: T.BufferGeometry = node.geometry;
      if (
        node instanceof T.InstancedMesh ||
        node instanceof T.BatchedMesh ||
        node instanceof T.SkinnedMesh ||
        (!(node.parent instanceof LeafLOD) &&
          Object.keys(geometry.morphAttributes).length) ||
        node.onBeforeRender !== T.Object3D.prototype.onBeforeRender ||
        !matrix.determinant() ||
        !matrix.elements.every(Number.isFinite)
      )
        throw Error("impostor needs static meshes with invertible transforms");
      const position = geometry.getAttribute("position");
      if (!position || position.itemSize !== 3)
        throw Error("impostor needs triangle positions");
      const count = geometry.index?.count ?? position.count;
      const range = geometry.drawRange;
      function add(m: T.Material, first: number, length: number) {
        const start = Math.max(first, range.start),
          end = Math.min(first + length, range.start + range.count, count);
        if (end <= start) return;
        if (
          !Number.isInteger(start) ||
          start < 0 ||
          !Number.isInteger((end - start) / 3)
        )
          throw Error("impostor needs whole triangles");
        triangles += (end - start) / 3;
        if (triangles > 100000)
          throw Error("impostor source exceeds 100000 triangles");
        const material = plain(m);
        const colors = geometry.getAttribute("color");
        if (
          material.vertexColors &&
          (!colors || colors.itemSize !== 3 || colors.count !== position.count)
        )
          throw Error("impostor needs RGB vertex colours");
        parts.push({ geometry, matrix, material, start, end });
      }
      if (Array.isArray(node.material)) {
        if (geometry.groups.length > 100000)
          throw Error("impostor has too many material groups");
        for (const group of geometry.groups) {
          const m = node.material[group.materialIndex ?? 0];
          if (!m) throw Error("impostor missing group material");
          add(m, group.start, group.count);
        }
      } else add(node.material, 0, count);
    } else if (
      !(node instanceof LeafLOD) &&
      node.type !== "Group" &&
      node.type !== "Object3D"
    )
      throw Error("impostor supports only static meshes and groups");
    for (const child of node.children) visit(child, matrix, depth + 1);
  }
  visit(source, new T.Matrix4(), 0);
  if (!triangles) throw Error("impostor needs visible triangles");
  return { parts, triangles };
}

export function validateImpostor(source: T.Object3D) {
  return batches(source).triangles;
}

// Flatten transformed positions, unit normals and linear albedo only
// once. Reverse winding for mirrored instances just as WebGL does.
function flatten(
  parts: Batch[],
  triangles: number,
  center: T.Vector3,
  radius: number,
) {
  const vertices = new Float32Array(triangles * 27);
  const sides = new Uint8Array(triangles);
  const p = new T.Vector3(),
    n = new T.Vector3(),
    c = new T.Vector3(),
    ab = new T.Vector3();
  let t = 0;
  for (const { geometry, matrix, material, start, end } of parts) {
    const position = geometry.getAttribute("position");
    const normals = geometry.getAttribute("normal");
    const colors = geometry.getAttribute("color");
    const normalMatrix = new T.Matrix3().getNormalMatrix(matrix);
    const mirrored = matrix.determinant() < 0;
    for (let i = start; i < end; i += 3, t++) {
      const offset = t * 27;
      sides[t] = material.side;
      for (let j = 0; j < 3; j++) {
        const k = i + (mirrored && j !== 0 ? 3 - j : j);
        const index = geometry.index?.getX(k) ?? k;
        const base = offset + 9 * j;
        p.fromBufferAttribute(position, index)
          .applyMatrix4(matrix)
          .sub(center)
          .divideScalar(radius)
          .toArray(vertices, base);
        if (normals && !material.flatShading)
          n.fromBufferAttribute(normals, index)
            .applyNormalMatrix(normalMatrix)
            .toArray(vertices, base + 3);
        c.set(material.color.r, material.color.g, material.color.b);
        if (material.vertexColors)
          c.multiply(n.fromBufferAttribute(colors, index));
        c.toArray(vertices, base + 6);
      }
      if (!normals || material.flatShading) {
        p.fromArray(vertices, offset);
        ab.fromArray(vertices, offset + 9).sub(p);
        n.fromArray(vertices, offset + 18)
          .sub(p)
          .crossVectors(ab, n)
          .normalize();
        for (let j = 0; j < 3; j++) n.toArray(vertices, offset + 9 * j + 3);
      }
    }
  }
  if (!vertices.every(Number.isFinite))
    throw Error("impostor needs finite vertex data");
  return { vertices, sides };
}

const byte = (v: number) => Math.round(255 * Math.max(0, Math.min(1, v)));

export function bakeImpostor(
  source: T.Object3D,
  center: T.Vector3,
  radius: number,
  resolution: number,
  views: number,
) {
  const width = resolution * views;
  if (
    !Number.isInteger(resolution) ||
    resolution < 1 ||
    resolution > 512 ||
    !Number.isInteger(views) ||
    views < 2 ||
    views > 16 ||
    width > 2048 ||
    !Number.isFinite(radius) ||
    radius <= 0
  )
    throw Error(
      "impostor needs a positive radius, 2..16 views and cells up to 512 in a 2048 atlas",
    );
  const { parts, triangles } = batches(source);
  if (triangles * views ** 2 > 4_000_000)
    throw Error("impostor exceeds 4000000 projected triangles");
  const { vertices, sides } = flatten(parts, triangles, center, radius);
  const color = new Uint8Array(width * width * 4),
    normalDepth = new Uint8Array(color.length);
  // Reuse one 2x2 supersampled depth buffer across the whole atlas.
  const size = 2 * resolution;
  const z = new Float32Array(size * size),
    samples = new Uint8Array(size * size * 6);
  const d = new T.Vector3(),
    right = new T.Vector3(),
    up = new T.Vector3();
  const p = new T.Vector3(),
    a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  function project(v: T.Vector3, index: number) {
    p.fromArray(vertices, index);
    v.set(
      (p.dot(right) + 1) * resolution - 0.5,
      (p.dot(up) + 1) * resolution - 0.5,
      p.dot(d),
    );
  }
  let work = 0;
  function raster(t: number) {
    const k = t * 27;
    project(a, k);
    project(b, k + 9);
    project(c, k + 18);
    const bx = b.x - a.x,
      by = b.y - a.y,
      cx = c.x - a.x,
      cy = c.y - a.y;
    const area = bx * cy - cx * by;
    if (!area || sides[t] === (area < 0 ? T.FrontSide : T.BackSide)) return;
    const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))),
      x1 = Math.min(size - 1, Math.floor(Math.max(a.x, b.x, c.x)));
    const y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y))),
      y1 = Math.min(size - 1, Math.floor(Math.max(a.y, b.y, c.y)));
    if (x0 > x1 || y0 > y1) return;
    work += (x1 - x0 + 1) * (y1 - y0 + 1);
    if (work > 128_000_000)
      throw Error(
        "impostor raster work exceeded 128000000 samples. Reduce resolution or views",
      );
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const u = ((x - a.x) * cy - (y - a.y) * cx) / area;
        const v = ((y - a.y) * bx - (x - a.x) * by) / area;
        const w = 1 - u - v;
        if (Math.min(u, v, w) < -1e-8) continue;
        const pixel = x + y * size;
        const depth = Math.fround(w * a.z + u * b.z + v * c.z);
        if (depth < at(z, pixel)) continue;
        z[pixel] = depth;
        for (let j = 0; j < 6; j++) {
          const i = k + 3 + j;
          const value =
            w * at(vertices, i) +
            u * at(vertices, i + 9) +
            v * at(vertices, i + 18);
          samples[pixel * 6 + j] = byte(
            j < 3 ? 0.5 + (area < 0 ? -0.5 : 0.5) * value : value,
          );
        }
      }
  }
  const normal = new T.Vector3(),
    rgb = new T.Vector3();
  function resolve(x: number, y: number, out: number) {
    let count = 0,
      depth = 0;
    normal.setScalar(0);
    rgb.setScalar(0);
    for (let j = 0; j < 4; j++) {
      const pixel = 2 * (x + y * size) + (j % 2) + Math.floor(j / 2) * size;
      const value = at(z, pixel);
      if (value === -Infinity) continue;
      count++;
      depth += value;
      normal.add(p.fromArray(samples, 6 * pixel).addScalar(-127.5));
      rgb.add(p.fromArray(samples, 6 * pixel + 3));
    }
    if (!count) return;
    normal.normalize().multiplyScalar(0.5).addScalar(0.5);
    for (let j = 0; j < 3; j++) {
      color[out + j] = Math.round(rgb.getComponent(j) / count);
      normalDepth[out + j] = byte(normal.getComponent(j));
    }
    color[out + 3] = byte(count / 4);
    normalDepth[out + 3] = byte(0.5 + (0.5 * depth) / count);
  }
  // Extend the nearest covered texel by two pixels for bilinear
  // filtering and depth reprojection. Keep alpha and cell borders intact.
  function pad(base: number) {
    for (let y = 0; y < resolution; y++)
      for (let x = 0; x < resolution; x++) {
        const out = base + 4 * (y * width + x);
        if (color[out + 3]) continue;
        let best = 9,
          nearest = -1;
        for (
          let j = Math.max(-2, -y);
          j <= Math.min(2, resolution - 1 - y);
          j++
        )
          for (
            let i = Math.max(-2, -x);
            i <= Math.min(2, resolution - 1 - x);
            i++
          ) {
            const src = out + 4 * (j * width + i);
            const distance = i * i + j * j;
            if (distance < best && color[src + 3]) {
              best = distance;
              nearest = src;
            }
          }
        if (nearest < 0) continue;
        color.copyWithin(out, nearest, nearest + 3);
        normalDepth.copyWithin(out, nearest, nearest + 4);
      }
  }
  for (let row = 0; row < views; row++)
    for (let col = 0; col < views; col++) {
      const u = (2 * col) / (views - 1) - 1,
        v = (2 * row) / (views - 1) - 1;
      d.set(
        0.5 * (u + v),
        1 - Math.max(Math.abs(u), Math.abs(v)),
        0.5 * (u - v),
      ).normalize();
      if (Math.abs(d.y) > 0.999) right.set(0, 0, 1);
      else right.set(0, 1, 0);
      right.cross(d).normalize();
      up.crossVectors(d, right);
      z.fill(-Infinity);
      for (let t = 0; t < triangles; t++) raster(t);
      const base = 4 * resolution * (row * width + col);
      for (let y = 0; y < resolution; y++)
        for (let x = 0; x < resolution; x++)
          resolve(x, y, base + 4 * (y * width + x));
      pad(base);
    }
  return { color, normalDepth };
}
