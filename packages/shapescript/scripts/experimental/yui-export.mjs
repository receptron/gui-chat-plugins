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
    if (materials.some((m) => Object.values(m).some((v) => v?.isTexture))) {
      // Fine hair uses a dense grid. Store unit-square texture coordinates
      // at 16-bit precision on the snapshot and preserve any tiling UVs.
      const uv = mesh.geometry.getAttribute("uv");
      if (
        mesh.name === "Bob" &&
        uv.array instanceof Float32Array &&
        uv.array.every((v) => v >= 0 && v <= 1)
      ) {
        mesh.geometry = mesh.geometry.clone();
        mesh.geometry.setAttribute(
          "uv",
          new T.Uint16BufferAttribute(
            Uint16Array.from(uv.array, (v) => Math.round(v * 65535)),
            2,
            true,
          ),
        );
      }
      // The live portrait uses local fill light above unity. glTF COLOR_0
      // must be normalized. Clamp on a private snapshot only.
      const color = mesh.geometry.getAttribute("color");
      // Normalized integer colors already decode to unit values.
      if (color && !color.normalized && color.array.some((v) => v > 1)) {
        mesh.geometry = mesh.geometry.clone();
        const values = mesh.geometry.getAttribute("color").array;
        for (let i = 0; i < values.length; i++)
          values[i] = Math.min(1, values[i]);
      }
      return;
    }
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
