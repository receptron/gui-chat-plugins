import { Color } from "three";
import {
  diffuseContribution,
  diffuseColor,
  materialEmissive,
  mix,
  normalView,
  positionViewDirection,
  smoothstep,
  uniform,
  vec3,
} from "three/tsl";
import { toonOf, isFlatToon, TOON_PROGRAM } from "../../src/shapescript/toon";

const prepared = new WeakMap();

// Mirror applyToon after the underlying surface has supplied its colour.
export function prepareToon(material) {
  if (prepared.has(material)) return prepared.get(material);
  const toon = toonOf(material);
  if (
    !toon ||
    !material.isMeshStandardMaterial ||
    material.isMeshPhysicalMaterial
  )
    return false;
  const key = material.customProgramCacheKey();
  const suffix = "|" + TOON_PROGRAM;
  if (!key.endsWith(suffix)) return false;
  const substrate = key.slice(0, -suffix.length);
  const plain =
    substrate === material.constructor.prototype.onBeforeCompile.toString();
  const flat = isFlatToon(toon);
  const shade = uniform(new Color(...toon.shade));
  const gloss = uniform(toon.gloss);
  if (flat) material.emissiveNode = materialEmissive.add(diffuseColor.rgb);
  material.setupLightingModel = function (builder) {
    const model = Object.getPrototypeOf(this).setupLightingModel.call(
      this,
      builder,
    );
    model.direct = ({ lightDirection, lightColor, reflectedLight }) => {
      if (flat) return;
      const nl = normalView.dot(lightDirection);
      const lit = smoothstep(0, 0.07, nl);
      const tint = mix(
        shade.mul(0.45),
        vec3(nl.clamp(0, 1).mul(0.2).add(0.8)),
        lit,
      );
      const dark = smoothstep(
        0.04,
        0.3,
        diffuseContribution.dot(vec3(0.3, 0.59, 0.11)),
      ).oneMinus();
      const edge = smoothstep(
        0.55,
        0.72,
        normalView.dot(positionViewDirection).max(0).oneMinus(),
      );
      const rim = dark.mul(edge, smoothstep(-0.25, 0.25, nl), 0.09);
      reflectedLight.directDiffuse.addAssign(
        lightColor.mul(tint.mul(diffuseContribution, 1 / Math.PI).add(rim)),
      );
      const half = lightDirection.add(positionViewDirection).normalize();
      const shine = smoothstep(0.982, 0.988, normalView.dot(half));
      reflectedLight.directSpecular.addAssign(
        lightColor.mul(shine, lit, gloss, 1 / Math.PI),
      );
    };
    if (flat) model.indirectDiffuse = () => {};
    model.indirectSpecular = () => {};
    return model;
  };
  // Let noise and GLSL recognize the underlying program and build their own
  // per-material bindings. Plain surfaces with identical lighting share a graph.
  material.customProgramCacheKey = plain
    ? () => key + ":" + toon.shade.join(",") + ":" + toon.gloss
    : () => substrate;
  material.needsUpdate = true;
  prepared.set(material, plain);
  return plain;
}
