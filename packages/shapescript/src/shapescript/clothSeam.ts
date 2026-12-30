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

// Bake a removal time for each triangle in rest space. A single draw range
// can then expose all surviving triangles, including in depth/shadow passes.
export function clothBurn(
  geometry: THREE.PlaneGeometry,
  width: number,
  depth: number,
  seed: number,
  tint: THREE.Color,
) {
  const index = geometry.getIndex();
  if (!index) throw Error("cloth burn requires an indexed plane");
  const { widthSegments, heightSegments } = geometry.parameters;
  const stride = widthSegments + 1;
  const count = geometry.getAttribute("position").count;
  const arrival = new Float32Array(count);
  const colors = new THREE.BufferAttribute(new Float32Array(3 * count), 3);
  geometry.setAttribute("color", colors);
  // Both copies of the seam share the same arrival time. Distance from
  // the seam is measured before rippling so gusts cannot regrow cloth.
  for (let i = 0; i < count; i++) {
    const col = i % stride;
    const row = Math.floor(i / stride);
    const v = row > heightSegments ? 0 : row / heightSegments - 0.5;
    const spread =
      0.84 +
      0.11 * Math.sin(0.51 * col + seed + 18 * v) +
      0.05 * Math.sin(2.3 * col + 77 * v + seed);
    arrival[i] =
      (1 - col / widthSegments) / depth +
      (Math.abs(v) / (width * spread)) ** 1.5;
  }
  const faces = Array.from({ length: index.count / 3 }, (_, i) => {
    const a = index.getX(i * 3),
      b = index.getX(i * 3 + 1),
      c = index.getX(i * 3 + 2);
    return {
      a,
      b,
      c,
      at:
        ((arrival[a] as number) +
          (arrival[b] as number) +
          (arrival[c] as number)) /
        3,
    };
  }).sort((a, b) => b.at - a.at);
  faces.forEach(({ a, b, c }, i) => {
    index.setX(3 * i, a);
    index.setX(3 * i + 1, b);
    index.setX(3 * i + 2, c);
  });
  return (progress: number) => {
    let left = 0,
      right = faces.length;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if ((faces[mid]?.at ?? 0) > progress) left = mid + 1;
      else right = mid;
    }
    geometry.setDrawRange(0, 3 * left);
    const ignite = THREE.MathUtils.smoothstep(progress, 0, 0.08);
    const heat = ignite * (1 - THREE.MathUtils.smoothstep(progress, 0.88, 1));
    for (let i = 0; i < count; i++) {
      const gap = (arrival[i] as number) - progress;
      const ember = heat * (1 - THREE.MathUtils.smoothstep(gap, 0, 0.095));
      const dye =
        1 - 0.96 * ignite * (1 - THREE.MathUtils.smoothstep(gap, 0.065, 0.19));
      colors.setXYZ(
        i,
        tint.r * dye + 6 * ember,
        tint.g * dye + 1.1 * ember * ember,
        tint.b * dye + 0.025 * ember,
      );
    }
    colors.needsUpdate = true;
  };
}
