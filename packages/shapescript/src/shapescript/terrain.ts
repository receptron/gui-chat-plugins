import * as THREE from "three";

type V = THREE.Vector3;
type P = THREE.Vector2;

// Clip against vertical planes through the edges of an XZ triangle. Interpolate
// Y on the original edge so every cut retains the surveyed slope.
function clip(points: V[], a: P, b: P): V[] {
  const side = (p: V) => (b.x - a.x) * (p.z - a.y) - (b.y - a.y) * (p.x - a.x);
  const out: V[] = [];
  let prev = points[points.length - 1] as V,
    d = side(prev);
  for (const p of points) {
    const e = side(p);
    if (d < 0 !== e < 0) out.push(prev.clone().lerp(p, d / (d - e)));
    if (e >= 0) out.push(p);
    prev = p;
    d = e;
  }
  return out;
}

function regions(points: P[]) {
  if (points.length > 1 && points[0]?.equals(points[points.length - 1] as P))
    points.pop();
  if (points.length < 3 || points.length > 512)
    throw Error("grass boundary needs 3..512 points");
  const faces = THREE.ShapeUtils.triangulateShape(points, []);
  if (!faces.length) throw Error("Invalid grass boundary");
  let area = 0;
  const triangles = faces.map((face) => {
    const p = face.map((i) => points[i] as P);
    const signed = THREE.ShapeUtils.area(p);
    area += Math.abs(signed);
    if (signed < 0) p.reverse();
    return { p, box: new THREE.Box2().setFromPoints(p) };
  });
  if (Math.abs(area - Math.abs(THREE.ShapeUtils.area(points))) > area * 1e-6)
    throw Error("Use a simple grass boundary without crossings");
  // Index the mask once. A survey can have hundreds of thousands of tiny
  // triangles. Only test mask pieces in the cell covering each triangle.
  const bounds = new THREE.Box2().setFromPoints(points);
  const size = bounds.getSize(new THREE.Vector2());
  const n = Math.ceil(Math.sqrt(triangles.length));
  const cell = (p: P) =>
    Math.min(
      n - 1,
      Math.max(0, Math.floor(((p.x - bounds.min.x) * n) / size.x)),
    ) +
    n *
      Math.min(
        n - 1,
        Math.max(0, Math.floor(((p.y - bounds.min.y) * n) / size.y)),
      );
  const bins = new Map<number, typeof triangles>();
  return (box: THREE.Box2) => {
    const key = cell(box.min);
    if (cell(box.max) !== key) return triangles;
    let bin = bins.get(key);
    if (!bin) {
      const corner = new THREE.Vector2(key % n, Math.floor(key / n))
        .multiply(size)
        .divideScalar(n)
        .add(bounds.min);
      const tile = new THREE.Box2(
        corner,
        corner.clone().addScaledVector(size, 1 / n),
      );
      bin = triangles.filter((t) => tile.intersectsBox(t.box));
      bins.set(key, bin);
    }
    return bin;
  };
}

export function terrainSurface(
  source: THREE.Object3D,
  boundary: P[] | undefined,
  check: (vertices: number) => void,
) {
  const masks = boundary && regions(boundary);
  const bounds = boundary && new THREE.Box2().setFromPoints(boundary);
  const vertices: number[] = [],
    areas: number[] = [];
  const u = new THREE.Vector3(),
    v = new THREE.Vector3();
  let total = 0,
    work = 0;
  function emit(a: V, b: V, c: V) {
    const normal = u.subVectors(b, a).cross(v.subVectors(c, a));
    if (Math.abs(normal.y) < 1e-12) return;
    if (normal.y < 0) [b, c] = [c, b];
    if (areas.length % 1024 === 0) check(areas.length * 3 + 3);
    vertices.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    areas.push((total += normal.length()));
  }
  source.updateWorldMatrix(true, true);
  const a = new THREE.Vector3(),
    b = a.clone(),
    c = a.clone();
  const box = new THREE.Box2();
  source.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o instanceof THREE.InstancedMesh || o instanceof THREE.SkinnedMesh)
      throw Error("grass needs a static triangle mesh");
    const g = o.geometry,
      pos = g.getAttribute("position");
    const read = (p: V, i: number) =>
      p
        .fromBufferAttribute(pos, g.index ? g.index.getX(i) : i)
        .applyMatrix4(o.matrixWorld);
    const n = g.index?.count ?? pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      read(a, i);
      read(b, i + 1);
      read(c, i + 2);
      if (!masks) {
        emit(a, b, c);
        continue;
      }
      box.min.set(Math.min(a.x, b.x, c.x), Math.min(a.z, b.z, c.z));
      box.max.set(Math.max(a.x, b.x, c.x), Math.max(a.z, b.z, c.z));
      if (!bounds?.intersectsBox(box)) continue;
      const candidates = masks(box);
      work += candidates.length;
      if (work > 30000000)
        throw Error("Simplify the grass boundary or split the terrain");
      for (const mask of candidates) {
        if (!mask.box.intersectsBox(box)) continue;
        let poly = [a, b, c];
        for (let j = 0; j < 3 && poly.length; j++)
          poly = clip(poly, mask.p[j] as P, mask.p[(j + 1) % 3] as P);
        for (let j = 2; j < poly.length; j++)
          emit(poly[0] as V, poly[j - 1] as V, poly[j] as V);
      }
    }
  });
  if (!(total > 0) || !Number.isFinite(total))
    throw Error("No grass surface with area in XZ inside the selected region");
  const ground = new THREE.BufferGeometry();
  const pos = new THREE.Float32BufferAttribute(vertices, 3);
  ground.setAttribute("position", pos);
  ground.setAttribute(
    "edges",
    new THREE.BufferAttribute(new Float32Array(pos.count * 2).fill(1e5), 2),
  );
  ground.computeVertexNormals();
  // Sample only the clipped triangles, weighted by their actual surface area.
  const normal = new THREE.Vector3();
  function sample(random: () => number) {
    const r = random() * total;
    let lo = 0,
      hi = areas.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((areas[mid] as number) < r) lo = mid + 1;
      else hi = mid;
    }
    const i = lo * 3,
      s = Math.sqrt(random()),
      t = random() * s;
    normal.fromBufferAttribute(ground.getAttribute("normal"), i);
    return a
      .fromBufferAttribute(pos, i)
      .multiplyScalar(1 - s)
      .addScaledVector(b.fromBufferAttribute(pos, i + 1), s - t)
      .addScaledVector(c.fromBufferAttribute(pos, i + 2), t);
  }
  return { ground, sample, normal };
}
