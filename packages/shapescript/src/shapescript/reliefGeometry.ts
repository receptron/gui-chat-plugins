import * as THREE from "three";

// One indexed lattice per original triangle. Levels share vertices; even
// the coarsest level samples exactly the same corners as the finest.
function lattice(source: THREE.BufferGeometry, faces: number, n: number) {
  const geometry = new THREE.BufferGeometry();
  const vertices = ((n + 1) * (n + 2)) / 2;
  for (const [name, attr] of Object.entries(source.attributes)) {
    const dst = new THREE.BufferAttribute(
      new Float32Array(faces * vertices * attr.itemSize),
      attr.itemSize,
    );
    geometry.setAttribute(name, dst);
    let k = 0;
    for (let f = 0; f < faces; f++) {
      const at = (i: number) =>
        source.index ? source.index.getX(3 * f + i) : 3 * f + i;
      const a = at(0),
        b = at(1),
        c = at(2);
      for (let y = 0; y <= n; y++)
        for (let x = 0; x <= n - y; x++) {
          for (let j = 0; j < attr.itemSize; j++)
            dst.setComponent(
              k,
              j,
              ((n - x - y) * attr.getComponent(a, j) +
                x * attr.getComponent(b, j) +
                y * attr.getComponent(c, j)) /
                n,
            );
          k++;
        }
    }
  }
  geometry.normalizeNormals();
  const levels = [];
  const indices: number[] = [];
  for (let step = 1; step <= n; step *= 2) {
    const start = indices.length;
    for (let f = 0; f < faces; f++) {
      const index = (x: number, y: number) =>
        f * vertices + y * (n + 1) - (y * (y - 1)) / 2 + x;
      for (let y = 0; y < n; y += step)
        for (let x = 0; x < n - y; x += step) {
          const b = index(x + step, y),
            c = index(x, y + step);
          indices.push(index(x, y), b, c);
          if (x + y + step < n) indices.push(b, index(x + step, y + step), c);
        }
    }
    levels.push({ start, count: indices.length - start });
  }
  geometry.setIndex(indices);
  geometry.setDrawRange(0, 3 * faces * n * n);
  geometry.computeBoundingSphere();
  return { geometry, levels };
}

export function refineRelief(warn: (message: string) => void) {
  let remaining = 786432,
    reported = false;
  const cache = new WeakMap<THREE.BufferGeometry, ReturnType<typeof lattice>>();
  return (mesh: THREE.Mesh) => {
    const src = mesh.geometry;
    if (
      Array.isArray(mesh.material) ||
      mesh instanceof THREE.SkinnedMesh ||
      Object.keys(src.morphAttributes).length ||
      !src.attributes.normal
    )
      throw Error(
        "displacement needs a static surface with one material and vertex normals",
      );
    // GPU displacement can extend beyond the original bounds even after scaling.
    mesh.frustumCulled = false;
    const faces = (src.index?.count ?? src.getAttribute("position").count) / 3;
    if (
      !faces ||
      !Number.isInteger(faces) ||
      Number.isFinite(src.drawRange.count) ||
      mesh instanceof THREE.InstancedMesh ||
      Object.keys(src.attributes).some(
        (name) =>
          !["position", "normal", "uv", "uv1", "tangent"].includes(name),
      )
    )
      return;
    let refined = cache.get(src);
    if (!refined) {
      let n = 1;
      while (n < 256 && faces * n * n * 4 <= Math.min(196608, remaining))
        n *= 2;
      if (!reported && faces * n * n * 4 <= 196608 && n < 256) {
        warn(
          "displacement subdivision budget reached; remaining meshes use fewer triangles",
        );
        reported = true;
      }
      if (n === 1) return;
      remaining -= faces * n * n;
      refined = lattice(src, faces, n);
      cache.set(src, refined);
    }
    const { geometry, levels } = refined;
    mesh.geometry = geometry;
    const center = new THREE.Vector3(),
      eye = new THREE.Vector3();
    function choose(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
      const bounds = geometry.boundingSphere;
      if (!bounds) return;
      center.copy(bounds.center).applyMatrix4(mesh.matrixWorld);
      const scale = mesh.matrixWorld.getMaxScaleOnAxis();
      const depth =
        camera instanceof THREE.PerspectiveCamera
          ? Math.max(
              1e-6,
              center.distanceTo(eye.setFromMatrixPosition(camera.matrixWorld)) -
                bounds.radius * scale,
            )
          : 1;
      const diameter =
        (bounds.radius *
          scale *
          renderer.domElement.height *
          Math.abs(camera.projectionMatrix.elements[5])) /
        depth;
      const level =
        levels.find(
          (l) => l.count / 3 <= Math.max(1, diameter * diameter * 0.65),
        ) ?? levels.at(-1);
      if (!level) return;
      geometry.setDrawRange(level.start, level.count);
    }
    const before = mesh.onBeforeRender,
      shadow = mesh.onBeforeShadow;
    mesh.onBeforeRender = function (...args) {
      before.apply(this, args);
      choose(args[0], args[2]);
    };
    mesh.onBeforeShadow = function (...args) {
      shadow.apply(this, args);
      choose(args[0], args[2]);
    };
  };
}
