import {
  materialColor,
  modelScale,
  positionLocal,
  normalLocal,
  uniform,
  wgslFn,
} from "three/tsl";
import { Vector4 } from "three";
import {
  glslOf,
  glslOverlayOf,
  glslParamsOf,
} from "../../src/shapescript/glslMaterial";
import { shadeWGSL } from "./wgsl-shade.mjs";

// Three copies enumerable properties to the node material. Installing the
// node on the original also lets its observer refresh time on static meshes.
export function colourShaders() {
  const clock = uniform(0);
  return {
    seek(time) {
      clock.value = time;
    },
    prepare(material) {
      const source = glslOf(material);
      if (
        !source ||
        glslOverlayOf(material) ||
        material.userData.glslShells ||
        !material.isMeshStandardMaterial
      )
        return false;
      if (material.colorNode) return true;
      const code = shadeWGSL(source);
      const frame = modelScale.max(1e-6);
      const inputs = [
        positionLocal.mul(frame),
        normalLocal.div(frame).normalize(),
        materialColor.rgb,
      ];
      if (code.includes("params: vec4f"))
        inputs.push(
          uniform(new Vector4(...(glslParamsOf(material) ?? [0, 0, 0, 0]))),
          clock,
        );
      material.colorNode = wgslFn(code)(...inputs).clamp(0, 1);
      return true;
    },
  };
}
