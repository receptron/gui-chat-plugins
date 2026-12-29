// createModelDisplay already places back-face meshes next to toon surfaces.
// Preserve their material, skeleton and placement. Move the same vertices
// in view space as display/outline.ts, after skinning and instancing.
import {
  cameraProjectionMatrix,
  mat3,
  modelViewMatrix,
  normalGeometry,
  normalLocal,
  positionLocal,
  referenceAttribute,
  transformNormalToView,
  uniform,
} from "three/tsl";

export function prepareInk(material) {
  if (!material.isMeshBasicMaterial) return false;
  const key = material.customProgramCacheKey();
  if (key === "shapescript-ink-" + material.id) return true;
  if (key !== "shapescript-outline-1") return false;
  const shader = { vertexShader: "", uniforms: {} };
  material.onBeforeCompile(shader);
  const width = uniform(shader.uniforms.outlineWidth.value);
  const most = uniform(shader.uniforms.outlineMost.value);
  material.setupPositionView = ({ object }) => {
    const point = modelViewMatrix.mul(positionLocal).xyz;
    const projection = cameraProjectionMatrix;
    const depth = projection[3][3].greaterThan(0.5).select(1, point.z.negate());
    const grow = width.mul(depth).div(projection[1][1]).min(most);
    // Match the original instance matrix multiplication even for
    // non-uniform scales. Three's normalLocal already inverse-scales it.
    const normal = object.isInstancedMesh
      ? mat3(referenceAttribute("instanceMatrix", "mat4")).mul(normalGeometry)
      : normalLocal;
    return point.add(transformNormalToView(normal).normalize().mul(grow));
  };
  material.customProgramCacheKey = () => "shapescript-ink-" + material.id;
  material.needsUpdate = true;
  return true;
}
