// GI1 is packed as six volumes along Z. Filter encoded values inside
// each slab, then decode and combine signed hemispheres (irradiance.ts).
import {
  context,
  normalWorld,
  positionWorld,
  texture3D,
  uniform,
  vec3,
  vec4,
  float,
} from "three/tsl";
import { Matrix4 } from "three";

const prepared = new WeakSet();
export function prepareProbes(material) {
  const probe = material.mulmoProbe;
  if (!probe) return false;
  if (prepared.has(material)) return true;
  const { root, uniforms: u, custom, key } = probe;
  if (
    material.contextNode ||
    custom ||
    material.customProgramCacheKey() !== key + "/probe-1"
  )
    throw Error("Combined irradiance and custom materials need WebGL");
  const value = new Matrix4();
  const frame = uniform(value).onRenderUpdate(() =>
    value.copy(root.matrixWorld).invert(),
  );
  const dims = uniform(u.gridDims.value);
  const local = frame.mul(vec4(positionWorld, 1)).xyz;
  const dir = frame.mul(vec4(normalWorld, 0)).xyz.normalize();
  const f = local.sub(uniform(u.gridMin.value)).div(uniform(u.gridSize.value));
  const margin = float(0.5).div(dims);
  const uv = f.add(dir.mul(0.45).div(dims)).clamp(margin, margin.oneMinus());
  function axis(d, index) {
    const z = uv.z
      .add(d.greaterThanEqual(0).select(float(index), float(index + 1)))
      .div(6);
    const sample = texture3D(u.mulmoGrid.value, vec3(uv.xy, z)).level(0).rgb;
    return sample.mul(sample).mul(d.mul(d));
  }
  const edge = f.negate().max(f.sub(1)).mul(dims);
  const fade = edge.x.max(edge.y).max(edge.z).smoothstep(0, 1).oneMinus();
  const light = axis(dir.x, 0)
    .add(axis(dir.y, 2))
    .add(axis(dir.z, 4))
    .mul(fade)
    .mul(8 * u.gridGain.value);
  material.contextNode = context({ getGI: () => light });
  prepared.add(material);
  return true;
}
