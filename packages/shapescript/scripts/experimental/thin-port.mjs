import { diffuseContribution, mix, normalView, uniform } from "three/tsl";

// Three copies own properties into the corresponding NodeMaterial. Retain
// its physical model, including the specular and indirect contributions.
// Only replace the diffuse increment of this one shadowed direct light.
export function prepareThin(material) {
  const amount = material.userData.diffuseTransmission;
  if (!amount || !material.isMeshStandardMaterial) return false;
  const key = material.customProgramCacheKey();
  const thinOnly = material.userData.thinOnly && key.endsWith("|thin-light");
  if (!Object.hasOwn(material, "setupLightingModel")) {
    const strength = uniform(amount);
    material.setupLightingModel = function (builder) {
      const model = Object.getPrototypeOf(this).setupLightingModel.call(
        this,
        builder,
      );
      const direct = model.direct.bind(model);
      model.direct = (input, context) => {
        const { reflectedLight, lightColor, lightDirection } = input;
        const sum = reflectedLight.directDiffuse;
        const previous = sum.toVar();
        direct(input, context);
        const back = normalView.dot(lightDirection).negate().max(0);
        const transmitted = lightColor.mul(
          back,
          diffuseContribution,
          1 / Math.PI,
        );
        sum.assign(mix(sum, previous.add(transmitted), strength));
      };
      return model;
    };
  }
  return thinOnly;
}
