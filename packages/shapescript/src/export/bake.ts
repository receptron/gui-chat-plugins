import { planBake } from "./bakePlan";
import { bakeTexture } from "./bakeTexture";
import * as T from "three";
import { glslParamsOf } from "../shapescript/glslMaterial";
import { evaluateShade } from "../shapescript/shadeCpu";
// The caller owns the scene. Only keep temporary resources for the writer.
export async function withBakedColours<R>(
  root: T.Object3D,
  size: number | undefined,
  write: (stats: {
    baked: number;
    vertices: number;
    meshes: number;
    repacked: number;
    outputVertices: number;
  }) => Promise<R>,
): Promise<R> {
  const {
    shaders,
    vertices,
    meshes,
    outputVertices: plain,
  } = planBake(root, size);
  const baked = shaders.length;
  let outputVertices = plain,
    repacked = 0;
  const restore: (() => void)[] = [];
  root.updateMatrixWorld(true);
  try {
    for (const { o, m, shader } of shaders) {
      const g = o.geometry,
        position = g.getAttribute("position"),
        normal = g.getAttribute("normal");
      const scale = new T.Vector3()
        .setFromMatrixScale(o.matrixWorld)
        .max(new T.Vector3(1e-6, 1e-6, 1e-6));
      const base = m.color.toArray(),
        params = glslParamsOf(m) ?? [0, 0, 0, 0];
      const mat = m.clone();
      let geometry: T.BufferGeometry;
      if (size) {
        const result = bakeTexture(g, size, scale, shader, base, params);
        geometry = result.geometry;
        mat.map = result.map;
        if (result.repacked) repacked++;
      } else {
        const p = new T.Vector3(),
          n = new T.Vector3();
        const rgb = new Float32Array(position.count * 3);

        for (let i = 0; i < position.count; i++) {
          p.fromBufferAttribute(position, i).multiply(scale);
          n.fromBufferAttribute(normal, i).divide(scale).normalize();
          if (!n.lengthSq()) throw Error("Missing vertex normal");
          rgb.set(
            evaluateShade(shader, p.toArray(), n.toArray(), base, params, 0)
              .color,
            3 * i,
          );
        }
        geometry = g.clone();
        geometry.setAttribute("color", new T.BufferAttribute(rgb, 3));
      }
      outputVertices += geometry.getAttribute("position").count;
      mat.color.setRGB(1, 1, 1);
      mat.vertexColors = !size;
      mat.userData = {};
      o.geometry = geometry;
      o.material = mat;
      restore.push(() => {
        o.geometry.dispose();
        o.geometry = g;
        o.material = m;
        mat.map?.dispose();
        mat.dispose();
      });
    }
    return await write({ baked, vertices, meshes, repacked, outputVertices });
  } finally {
    for (const undo of restore) undo();
  }
}
