import * as THREE from "three";

// Two coincident edges down the length of a sheet. Only the torn region
// separates. Connectivity stays fixed during playback and shadow passes.
export function clothSeam(geometry: THREE.PlaneGeometry, seed: number) {
  const { widthSegments, heightSegments, height } = geometry.parameters;
  const stride = widthSegments + 1;
  const upper = stride * (heightSegments / 2);
  const lower = geometry.getAttribute("position").count;
  const index = geometry.getIndex();
  if (!index) throw Error("cloth seam requires an indexed plane");
  for (let i = index.count / 2; i < index.count; i++) {
    const vertex = index.getX(i);
    if (vertex < upper + stride) index.setX(i, vertex - upper + lower);
  }
  for (const name of ["position", "normal", "uv"]) {
    const attr = geometry.getAttribute(name);
    const array = new Float32Array((lower + stride) * attr.itemSize);
    array.set(attr.array);
    array.set(
      attr.array.slice(upper * attr.itemSize, (upper + stride) * attr.itemSize),
      lower * attr.itemSize,
    );
    geometry.setAttribute(
      name,
      new THREE.BufferAttribute(array, attr.itemSize),
    );
  }
  const positions = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  let state = seed;
  for (let col = 0; col < stride; col++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const offset =
      0.024 * Math.sin(0.29 * col + seed) + 0.044 * (state / 4294967296 - 0.5);
    for (let i = col; i < positions.count; i += stride) {
      const v = uv.getY(i) - 0.5;
      const y = v + offset * (1 - 2 * Math.abs(v));
      positions.setY(i, y * height);
      uv.setY(i, y + 0.5);
    }
  }
  const normal = geometry.getAttribute("normal");
  const n = new THREE.Vector3(),
    m = new THREE.Vector3();
  return {
    side(i: number) {
      return i >= upper + stride ? -1 : 1;
    },
    smooth(front: number) {
      for (let col = 0; col <= widthSegments * front; col++) {
        n.fromBufferAttribute(normal, upper + col)
          .add(m.fromBufferAttribute(normal, lower + col))
          .normalize();
        normal.setXYZ(upper + col, n.x, n.y, n.z);
        normal.setXYZ(lower + col, n.x, n.y, n.z);
      }
    },
  };
}
