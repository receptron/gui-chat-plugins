import * as T from "three";
import { sceneInfoOf } from "../shapescript/toThreeJS";
import { glslInfo } from "../shapescript/glsl";
import { glslOf, glslOverlayOf } from "../shapescript/glslMaterial";
import { noiseOf } from "../shapescript/noise";
import { grainOf } from "../shapescript/grain";
import { animationOf } from "../shapescript/pose";

const cap = 200000;
export function planBake(root: T.Object3D, size?: number) {
  const shaders: { o: T.Mesh; m: T.MeshStandardMaterial; shader: string }[] =
    [];
  let outputVertices = 0;
  if (size !== undefined && ![64, 128, 256, 512, 1024].includes(size))
    throw Error("Invalid bakeTextureSize. Choose 64, 128, 256, 512 or 1024");
  let baked = 0,
    vertices = 0,
    triangles = 0,
    meshes = 0;

  if (animationOf(root)) throw Error("Expected a static model");
  const scene = sceneInfoOf(root);
  if (scene.textures?.length || scene.warnings.some((w) => /texture/i.test(w)))
    throw Error("Image textures are unsupported");

  root.traverse((o) => {
    if (o instanceof T.Line || o instanceof T.Points || o instanceof T.Sprite)
      throw Error("Only triangle meshes are supported");
    if (!(o instanceof T.Mesh)) return;
    const m = o.material,
      g = o.geometry;
    if (
      o instanceof T.InstancedMesh ||
      o instanceof T.SkinnedMesh ||
      o.morphTargetInfluences ||
      !(m instanceof T.MeshStandardMaterial) ||
      m instanceof T.MeshPhysicalMaterial ||
      m.transparent ||
      m.opacity !== 1 ||
      m.alphaTest ||
      m.vertexColors ||
      g.hasAttribute("color") ||
      glslOverlayOf(m) ||
      grainOf(m) ||
      noiseOf(m) ||
      m.userData.weathering ||
      m.userData.imprint ||
      m.userData.surfaceMaskBase ||
      m.userData.reliefLimit ||
      Object.values(m).some((v) => v instanceof T.Texture)
    )
      throw Error(
        "Only static opaque standard materials without textures, vertex colours, overlays or effects are supported",
      );
    const position = g.getAttribute("position"),
      normal = g.getAttribute("normal");
    vertices += position.count;
    if (size) {
      triangles += (g.index?.count ?? position.count) / 3;
      if (!Number.isInteger(triangles) || triangles > 200000)
        throw Error("Texture bake limited to 200,000 triangles");
    }
    if (vertices > cap) throw Error("Maximum vertex count is " + cap);
    meshes++;
    const shader = glslOf(m);
    if (!shader) {
      outputVertices += position.count;
      return;
    }
    const info = glslInfo(shader);
    if (
      info.mode !== 3 ||
      info.surface ||
      info.time ||
      m.flatShading ||
      !normal
    )
      throw Error(
        "Bake requires static vec3 shade and vertex normals. Surface, height, flat shading and time are unsupported.",
      );

    if (size) {
      if (baked >= 32 || (baked + 1) * size * size > 4194304)
        throw Error(
          "Texture bake limited to 32 maps and 4,194,304 total texels",
        );
    }
    shaders.push({ o, m, shader });
    baked++;
  });
  if (!baked) throw Error("Expected at least one static GLSL colour shader");
  return { shaders, vertices, meshes, outputVertices };
}
export function canBakeColour(root: T.Object3D, size: number) {
  try {
    return planBake(root, size).shaders.length > 0;
  } catch {
    return false;
  }
}
