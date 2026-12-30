import * as THREE from "three";

// A half-cell offset on cumulative area prevents a finely tessellated patch
// from getting more roots than its neighbours. No per-triangle rounding.
// The caller has already bounded triangle count by the shell budget.
export function surfaceRoots(
  geometry: THREE.BufferGeometry,
  scale: THREE.Vector3,
  rate: number,
  up: boolean,
  limit: number,
): THREE.Matrix4[] {
  const positions = geometry.getAttribute("position");
  const normals = geometry.getAttribute("normal");
  const index = geometry.index;
  const roots: THREE.Matrix4[] = [];
  const a = new THREE.Vector3(),
    b = a.clone(),
    c = a.clone(),
    normal = a.clone(),
    temp = a.clone();
  const axis = new THREE.Vector3(0, 1, 0);
  const rotation = new THREE.Quaternion();
  let mass = 0,
    sample = 0;
  for (let i = 0; i + 2 < (index?.count ?? positions.count); i += 3) {
    const ia = index?.getX(i) ?? i,
      ib = index?.getX(i + 1) ?? i + 1,
      ic = index?.getX(i + 2) ?? i + 2;
    a.fromBufferAttribute(positions, ia);
    b.fromBufferAttribute(positions, ib).sub(a);
    c.fromBufferAttribute(positions, ic).sub(a);
    const area =
      temp
        .copy(b)
        .multiply(scale)
        .cross(normal.copy(c).multiply(scale))
        .length() * 0.5;
    mass += area * rate * rate;
    if (!Number.isFinite(mass) || mass >= limit + 0.5) return [];
    while (sample + 0.5 <= mass) {
      // A reproducible low-discrepancy pair mapped uniformly to the triangle.
      sample++;
      const r = Math.sqrt((sample * 0.7548776662466927) % 1);
      const v = r * ((sample * 0.5698402909980532) % 1),
        u = r - v;
      normal
        .fromBufferAttribute(normals, ia)
        .multiplyScalar(1 - r)
        .addScaledVector(temp.fromBufferAttribute(normals, ib), u)
        .addScaledVector(temp.fromBufferAttribute(normals, ic), v)
        .divide(scale)
        .normalize();
      if (!(normal.lengthSq() > 0) || (up && normal.y <= 0.5)) continue;
      rotation.setFromUnitVectors(axis, normal);
      roots.push(
        new THREE.Matrix4()
          .makeRotationFromQuaternion(rotation)
          .setPosition(
            temp.copy(a).addScaledVector(b, u).addScaledVector(c, v),
          ),
      );
    }
  }
  return roots;
}
