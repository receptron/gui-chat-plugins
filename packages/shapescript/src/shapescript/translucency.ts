import { instanceSurface, markInstanceSurface } from "./glslMaterial";
import type { Material } from "three";

// Thin diffuse transmission for backlit petals, leaves and fabric. Use the
// incident radiance after Three applies the light attenuation and shadow.
export function applyTranslucency(material: Material, amount: number) {
  // Wind clones the material before WebGPU installs its lighting nodes.
  material.userData.diffuseTransmission = amount;
  const plain =
    !Object.hasOwn(material, "onBeforeCompile") &&
    !Object.hasOwn(material, "customProgramCacheKey");
  if (plain) material.userData.thinOnly = true;
  const instanceable = instanceSurface(material) || plain;
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.thinLight = { value: amount };
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_physical_pars_fragment>",
      `#include <lights_physical_pars_fragment>
uniform float thinLight;
#undef RE_Direct
#define RE_Direct RE_Thin
void RE_Thin(const in IncidentLight light, const in vec3 p,const in vec3 n,const in vec3 v,const in vec3 coat,const in PhysicalMaterial m,inout ReflectedLight sum){
  vec3 previous=sum.directDiffuse;
  RE_Direct_Physical(light,p,n,v,coat,m,sum);
  float back=max(0.,-dot(n,light.direction));
  sum.directDiffuse=mix(sum.directDiffuse,previous+RECIPROCAL_PI*back*light.color*m.diffuseColor*(1.-m.metalness),thinLight);
}
`,
    );
  };
  material.customProgramCacheKey = () => key + "|thin-light";
  if (instanceable) markInstanceSurface(material);
}
