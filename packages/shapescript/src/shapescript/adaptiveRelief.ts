import * as THREE from "three";
import { glslInfo } from "./glsl";
import { evaluateShade } from "./shadeCpu";

export interface ReliefLayer {
  glsl: string;
  params?: readonly number[] | undefined;
  mask?: boolean;
  stock?: readonly number[] | undefined;
}

// Sample on the same lattice as the GPU. The samples only select triangles:
// the actual height still comes from the vertex shader in every render pass.
export function reliefSampler(
  mesh: THREE.Mesh,
  layers: readonly ReliefLayer[],
) {
  const material = mesh.material;
  if (
    !(material instanceof THREE.MeshStandardMaterial) ||
    material.userData.imprint ||
    material.map ||
    !layers.length ||
    layers.some((l) => glslInfo(l.glsl).time)
  )
    return;
  const limit = Number(material.userData.reliefLimit);
  if (!(limit > 0)) return;
  mesh.updateWorldMatrix(true, false);
  const frame = new THREE.Vector3()
    .setFromMatrixScale(mesh.matrixWorld)
    .max(new THREE.Vector3(1e-6, 1e-6, 1e-6));
  const tint = material.color.toArray();
  const zero = [0, 0, 0, 0];
  const unit = (x: number) =>
    Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
  return {
    key: JSON.stringify([frame, tint, limit, layers]),
    height(p: THREE.Vector3, n: THREE.Vector3) {
      const local = p.multiply(frame).toArray();
      n.divide(frame).normalize();
      if (n.lengthSq() === 0) n.z = 1;
      const normal = n.toArray();
      let base: number[] = tint,
        rise = 0;
      for (const layer of layers) {
        const out = evaluateShade(
          layer.glsl,
          local,
          normal,
          base,
          layer.params ?? zero,
          0,
          layer.stock ?? zero,
        );
        const weight = layer.mask ? unit(out.coverage ?? 0) : 1;
        if (Number.isFinite(out.height)) rise += weight * out.height;
        base = base.map((v, i) => v + weight * (unit(out.color[i] ?? 0) - v));
      }
      return Math.max(-1, Math.min(1, rise / limit));
    },
  };
}

type Sampler = NonNullable<ReturnType<typeof reliefSampler>>;
export function adaptiveIndices(
  geometry: THREE.BufferGeometry,
  faces: number,
  n: number,
  sampler: Sampler,
) {
  const pos = geometry.getAttribute("position"),
    normal = geometry.getAttribute("normal");
  const p = new THREE.Vector3(),
    v = new THREE.Vector3();
  const offsets = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const rise = sampler.height(
      p.fromBufferAttribute(pos, i),
      v.fromBufferAttribute(normal, i),
    );
    v.multiplyScalar(rise).toArray(offsets, i * 3);
  }

  // Mark subdivisions bottom up. If a child needs detail, keep its parent
  // split even when a tall narrow ridge happens to miss every parent sample.
  // Coordinates are integer barycentric lattice pairs packed as x + y*stride.
  const stride = 2 * n + 2,
    vertices = ((n + 1) * (n + 2)) / 2;
  const levels = Array.from({ length: Math.log2(n) + 1 }, () => [] as number[]);
  for (let f = 0; f < faces; f++) {
    const keep = new Uint8Array(stride * (n + 1));
    const index = (t: number) => {
      const y = Math.floor(t / stride),
        x = t - y * stride;
      return f * vertices + y * (n + 1) - (y * (y - 1)) / 2 + x;
    };
    const edge = (a: number, b: number) => {
      const i = index(a) * 3,
        j = index(b) * 3,
        m = index((a + b) / 2) * 3;
      let error = 0;
      for (let k = 0; k < 3; k++)
        error = Math.max(
          error,
          Math.abs(
            (offsets[m + k] ?? 0) -
              ((offsets[i + k] ?? 0) + (offsets[j + k] ?? 0)) * 0.5,
          ),
        );
      return error;
    };
    function mark(a: number, b: number, c: number, len: number): boolean {
      if (len === 1) return false;
      const d = (a + b) / 2,
        e = (b + c) / 2,
        g = (c + a) / 2,
        half = len / 2;
      const u = mark(a, d, g, half),
        w = mark(d, b, e, half),
        x = mark(g, e, c, half),
        y = mark(d, e, g, half);
      // Comparing vector offsets keeps a constant height on curved surfaces
      // from collapsing. (Normals are smoothed, as in lattice.)
      if (
        !u &&
        !w &&
        !x &&
        !y &&
        Math.max(edge(a, b), edge(b, c), edge(c, a)) <= 0.01
      )
        return false;
      keep[d] = keep[e] = keep[g] = 1;
      return true;
    }
    mark(0, n, n * stride, n);
    // Independent source faces (including UV seams) must use identical
    // edge samples. Keep their full perimeter at each requested LOD.
    for (let i = 1; i < n; i++)
      keep[i] = keep[i * stride] = keep[i + (n - i) * stride] = 1;
    for (const [level, out] of levels.entries()) {
      const step = 2 ** level;
      const split = (t: number) =>
        Number.isInteger(t) &&
        keep[t] &&
        (t % stride) % step === 0 &&
        Math.floor(t / stride) % step === 0;
      // A green leaf stitches the points requested by its finer neighbours.
      // Bisect only a marked edge; each new diagonal lies inside this leaf.
      function stitch(a: number, b: number, c: number) {
        const d = (a + b) / 2,
          e = (b + c) / 2,
          g = (c + a) / 2;
        if (split(d) && split(e) && split(g)) {
          stitch(a, d, g);
          stitch(d, b, e);
          stitch(g, e, c);
          stitch(d, e, g);
        } else if (split(d)) {
          stitch(a, d, c);
          stitch(d, b, c);
        } else if (split(e)) {
          stitch(b, e, a);
          stitch(e, c, a);
        } else if (split(g)) {
          stitch(c, g, b);
          stitch(g, a, b);
        } else out.push(index(a), index(b), index(c));
      }
      stitch(0, n, n * stride);
    }
  }
  return levels;
}
