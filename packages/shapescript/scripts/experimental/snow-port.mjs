import { MeshPhysicalNodeMaterial } from "three";
import {
  cameraViewMatrix,
  diffuseColor,
  normalView,
  normalViewGeometry,
  positionLocal,
  positionViewDirection,
  vec3,
  wgslFn,
} from "three/tsl";
import { snowMaterial } from "../../src/shapescript/snowfield";

// Identify the exact shared hook. Other physical materials and coats still
// require their own translation even when the author names them "snow".
const snowShader = snowMaterial().onBeforeCompile;

// As in snowfield.ts: object-space grains, interpolated across octaves,
// with a footprint cutoff to suppress subpixel flicker.
const sparkle = wgslFn(`fn snowSpark(p:vec3f,view:mat4x4f)->vec4f{
 let lod=max(log2(max(length(dpdx(p)),length(dpdy(p)))*2.5+1.e-6),-9.4);
 let l=floor(lod);
 let g=mix(snowGrain(p*exp2(-l)),snowGrain(p*exp2(-l-1.)),lod-l)*(1.-smoothstep(-5.,-2.,lod));
 return vec4f((view*vec4f(g.xyz,0.)).xyz,g.w);
}
fn snowGrain(p:vec3f)->vec4f{
 let c=floor(p);
 let h=fract(sin(vec3f(dot(c,vec3f(127.1,311.7,74.7)),dot(c,vec3f(269.5,183.3,246.1)),dot(c,vec3f(113.5,271.9,124.6))))*43758.5453);
 return vec4f(h*2.-1.,step(.84,fract(h.x*7.13+h.y*3.7)))*(1.-smoothstep(.15,.5,length(fract(p)-.5)));
}`);

export function prepareSnow(material) {
  if (
    !material.isMeshPhysicalMaterial ||
    material.onBeforeCompile !== snowShader
  )
    return false;
  if (material.normalNode) return true;
  const grain = sparkle(positionLocal, cameraViewMatrix).toVar();
  material.normalNode = normalViewGeometry.add(grain.xyz.mul(0.13)).normalize();
  material.setupLightingModel = function (builder) {
    const model = MeshPhysicalNodeMaterial.prototype.setupLightingModel.call(
      this,
      builder,
    );
    const direct = model.direct.bind(model);
    model.direct = (data, context) => {
      direct(data, context);
      const { lightDirection, lightColor, reflectedLight } = data;
      const d = normalView.dot(lightDirection);
      const wrap = d.add(0.7).div(1.7).clamp().sub(d.clamp());
      const through = positionViewDirection
        .dot(lightDirection)
        .negate()
        .clamp()
        .pow(3)
        .mul(d.add(0.9).clamp())
        .mul(normalView.dot(positionViewDirection).clamp().oneMinus());
      reflectedLight.directDiffuse.addAssign(
        lightColor
          .mul(diffuseColor.rgb)
          .mul(1 / Math.PI)
          .mul(vec3(0.42, 0.66, 1))
          .mul(wrap.mul(0.55).add(through.mul(0.35))),
      );
      const facet = normalView.add(grain.xyz.mul(0.5)).normalize();
      const half = lightDirection.add(positionViewDirection).normalize();
      reflectedLight.directSpecular.addAssign(
        lightColor
          .mul(d.clamp())
          .mul(grain.w)
          .mul(4)
          .mul(facet.dot(half).clamp().pow(90)),
      );
    };
    return model;
  };
  return true;
}
