import {
  cameraViewMatrix,
  mat3,
  materialNormal,
  materialRoughness,
  mix,
  modelWorldMatrix,
  normalLocal,
  positionView,
  smoothstep,
  transformNormalToView,
  uniform,
  varying,
  varyingProperty,
  vec4,
  Fn,
} from "three/tsl";

// Match scatterWind.ts. Only lit standard materials use the canopy, even
// though the depth and distance passes share the groveUp uniform.
export function prepareCanopy(material, kind, up) {
  if (kind !== "canopy-1") return;
  const axis = uniform(up.value);
  const canopy = varyingProperty("vec4", "vCanopy");
  const filter = Fn(({ camera }) => {
    const depth = camera.isOrthographicCamera
      ? 1
      : positionView.z.abs().max(1e-6);
    const pixel = positionView.y.div(depth).dFdy().abs().mul(depth);
    return smoothstep(1 / 180, 1 / 35, pixel.div(canopy.w.max(1e-6)));
  })();
  material.normalNode = mix(
    materialNormal,
    canopy.xyz.div(canopy.xyz.length().max(1e-10)),
    filter.mul(0.4),
  ).normalize();
  material.roughnessNode = Fn((builder) => {
    let variance = 0;
    if (!builder.isFlatShading()) {
      const n = varying(transformNormalToView(normalLocal).normalize());
      const dx = n.dFdx();
      const dy = n.dFdy();
      variance = dx.dot(dx).add(dy.dot(dy)).mul(0.25).min(0.15);
    }
    return materialRoughness
      .mul(materialRoughness)
      .add(filter.mul(0.25).add(filter.mul(variance)))
      .min(1)
      .sqrt();
  })();
  return (instance, delta) => {
    const local = instance ? mat3(instance).mul(axis) : axis;
    const world = mat3(modelWorldMatrix).mul(local);
    canopy.assign(
      vec4(mat3(cameraViewMatrix).mul(world.add(delta)), world.length()),
    );
  };
}
