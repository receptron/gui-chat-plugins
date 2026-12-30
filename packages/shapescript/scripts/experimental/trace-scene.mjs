// A stackless binary BVH. Each node records the first node after its subtree,
// so a ray that misses an interior box can jump over its descendants.
import { Vector3, Matrix3, Box3 } from "three";
const limit = 100000;
function pack(items) {
  const nodes = [],
    triangles = [];
  function visit(lo, hi) {
    const box = new Box3();
    for (let i = lo; i < hi; i++) box.union(items[i].box);
    const at = nodes.length;
    nodes.push(...box.min.toArray(), 0, ...box.max.toArray(), 0);
    if (hi - lo <= 4) {
      nodes[at + 7] = hi - lo;
      for (let j = lo; j < hi; j++) triangles.push(...items[j].record);
    } else {
      const spans = box.getSize(new Vector3()).toArray();
      const axis = spans.indexOf(Math.max(...spans));
      const sorted = items
        .slice(lo, hi)
        .sort((a, b) => a.center[axis] - b.center[axis]);
      for (let j = lo; j < hi; j++) items[j] = sorted[j - lo];
      const mid = (lo + hi) >> 1;
      visit(lo, mid);
      visit(mid, hi);
    }
    nodes[at + 3] = nodes.length / 8;
  }
  visit(0, items.length);
  // Store triangle offsets and leaf lengths in a single exact float.
  let index = 0;
  for (let i = 7; i < nodes.length; i += 8)
    if (nodes[i]) {
      const n = nodes[i];
      nodes[i] = 8 * index + n;
      index += n;
    }
  return {
    nodes: new Float32Array(nodes),
    triangles: new Float32Array(triangles),
  };
}
export function traceScene(model, scene) {
  model.updateMatrixWorld(true);
  const items = [],
    lights = [],
    ambient = new Vector3();
  const warnings = new Set();
  const unsupported = (reason) => {
    throw Error("WebGPU --trace: " + reason);
  };
  model.traverseVisible((obj) => {
    if (obj.isLine || obj.isSprite || obj.isPoints)
      unsupported("use triangle meshes only");
    if (!obj.isMesh) return;
    const m = obj.material,
      g = obj.geometry;
    if (
      obj.isSkinnedMesh ||
      obj.isInstancedMesh ||
      obj.morphTargetInfluences ||
      Array.isArray(m) ||
      !m.color ||
      m.isShaderMaterial ||
      m.positionNode ||
      m.maskNode ||
      m.map ||
      m.alphaMap ||
      m.normalMap ||
      m.vertexColors ||
      m.colorNode ||
      m.opacity < 1
    )
      unsupported(
        "expected untextured static meshes with solid colours. Use refraction for glass.",
      );
    if (!m.visible) return;
    if (m.clearcoat || m.iridescence || m.anisotropy)
      warnings.add(
        "Coat, film and anisotropy use the underlying bulk material.",
      );
    const pos = g.attributes.position,
      norm = g.attributes.normal;
    const start = g.drawRange.start,
      end = Math.min(g.index?.count ?? pos.count, start + g.drawRange.count);
    if (end - start > (limit - items.length) * 3)
      unsupported("exceeds 100000 triangles");
    const normalMatrix = new Matrix3().getNormalMatrix(obj.matrixWorld);
    const emission = m.emissive
      ?.clone()
      .multiplyScalar(m.emissiveIntensity)
      .toArray() ?? [0, 0, 0];
    for (let i = start; i + 2 < end; i += 3) {
      const indices = [i, i + 1, i + 2].map((j) =>
        g.index ? g.index.getX(j) : j,
      );
      const [a, b, c] = indices.map((k) =>
        new Vector3().fromBufferAttribute(pos, k).applyMatrix4(obj.matrixWorld),
      );
      const box = new Box3().setFromPoints([a, b, c]);
      const e = b.sub(a),
        f = c.sub(a);
      const face = e.clone().cross(f);
      if (!face.lengthSq()) continue;
      const [u, v, w] = indices.map((k) =>
        !m.flatShading && norm
          ? new Vector3()
              .fromBufferAttribute(norm, k)
              .applyNormalMatrix(normalMatrix)
          : face.normalize(),
      );
      items.push({
        box,
        center: box.getCenter(new Vector3()).toArray(),
        record: [
          ...a.toArray(),
          m.metalness ?? 0,
          ...e.toArray(),
          m.roughness ?? 1,
          ...f.toArray(),
          m.transmission ?? 0,
          ...u.toArray(),
          m.ior ?? 1.5,
          ...v.toArray(),
          0,
          ...w.toArray(),
          0,
          ...m.color.toArray(),
          0,
          ...emission,
          0,
        ],
      });
    }
  });
  if (!items.length) unsupported("no visible triangles");
  scene.updateMatrixWorld(true);
  scene.traverseVisible((l) => {
    if (!l.isLight || l.intensity <= 0) return;
    const radiance = new Vector3(...l.color.toArray()).multiplyScalar(
      l.intensity,
    );
    if (l.isAmbientLight || l.isHemisphereLight) {
      ambient.add(radiance);
      return;
    }
    const p = l.getWorldPosition(new Vector3());
    const x = new Vector3(),
      y = new Vector3();
    if (l.isDirectionalLight)
      p.sub(l.target.getWorldPosition(new Vector3())).normalize();
    else if (l.isRectAreaLight) {
      x.setFromMatrixColumn(l.matrixWorld, 0)
        .normalize()
        .multiplyScalar(l.width);
      y.setFromMatrixColumn(l.matrixWorld, 1)
        .normalize()
        .multiplyScalar(l.height);
    } else if (!l.isPointLight)
      unsupported("use directional, area, point or ambient lights");
    if (l.isPointLight && (l.distance || l.decay !== 2))
      warnings.add("Point lights use inverse-square falloff without a cutoff.");
    lights.push(
      ...p.toArray(),
      l.isDirectionalLight ? 0 : l.isRectAreaLight ? 2 : 1,
      ...radiance.toArray(),
      0,
      ...x.toArray(),
      0,
      ...y.toArray(),
      0,
    );
  });
  if (lights.length > 16 * 32) unsupported("exceeds 32 lights");
  const data = pack(items);
  if (
    !data.triangles.every(Number.isFinite) ||
    !data.nodes.every(Number.isFinite)
  )
    unsupported("invalid coordinates");
  return {
    ...data,
    lights: new Float32Array(lights),
    ambient: ambient.toArray(),
    warnings,
  };
}
