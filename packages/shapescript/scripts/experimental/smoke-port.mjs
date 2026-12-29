// Reuse the engine's animated puff centres and age buffer. Expand each
// corner in camera space, preserving the original world-space width.
import { NodeMaterial } from "three";
import {
  attribute,
  cameraProjectionMatrix,
  modelViewMatrix,
  positionGeometry,
  smoothstep,
  uniform,
  varying,
  vec4,
} from "three/tsl";
import { isSmokeMaterial } from "../../src/shapescript/nature";

export function portSmoke(object) {
  const original = object.material;
  if (!isSmokeMaterial(original)) return;
  const { tint, alpha, width } = original.uniforms;
  const age = attribute("age", "float");
  const corner = attribute("uv", "vec2");
  const centre = modelViewMatrix.mul(vec4(positionGeometry, 1));
  const offset = corner.mul(width.value).mul(age.mul(0.425).add(0.075));
  const fade = varying(smoothstep(0, 0.12, age).mul(age.oneMinus()));
  const uv = varying(corner);
  const f = uv.dot(uv).oneMinus().max(0);
  const puffs = new NodeMaterial();
  puffs.transparent = true;
  puffs.depthWrite = false;
  puffs.fog = false;
  puffs.vertexNode = cameraProjectionMatrix.mul(centre.add(vec4(offset, 0, 0)));
  puffs.fragmentNode = vec4(
    uniform(tint.value),
    fade.mul(alpha.value).mul(f).mul(f).mul(f),
  );
  object.material = puffs;
  return () => {
    object.material = original;
    puffs.dispose();
  };
}
