import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { loadGlb } from "../../src/shapescript/glb.ts";
import * as T from "three";
export async function yuiGlb(head, body) {
  const root = new T.Group();
  root.add(head.clone(), body.clone());
  // Untextured primitives often come with unused UVs. Omit those
  // streams on export only. Object3D.clone shares live geometry.
  const compact = new Map();
  root.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.geometry.hasAttribute("uv")) return;
    const materials = [].concat(mesh.material);
    if (materials.some((m) => Object.values(m).some((v) => v?.isTexture)))
      return;
    const source = mesh.geometry;
    if (!compact.has(source)) {
      const copy = source.clone();
      copy.deleteAttribute("uv");
      compact.set(source, copy);
    }
    mesh.geometry = compact.get(source);
  });
  root.scale.setScalar(0.001);
  root.position.y = 1.587;
  const data = await new GLTFExporter().parseAsync(root, { binary: true });
  await loadGlb(new Uint8Array(data), false);
  return data;
}
