import { Matrix4 } from "three";
import { uniform } from "three/tsl";
import { pointSamples } from "../../src/display/volumeRenderer.ts";

// Match localShader in volumeShaders.ts. The first two columns hold
// world positions and reach, the last two hold linear power and decay.
const shader = `
fn pointRadiance(point:vec3f, ray:vec3f, g:f32, extinction:f32, lights:mat4x4f, count:f32)->vec3f {
  var result=vec3f(0.);
  for(var j=0;j<2;j++){
    if(f32(j)>=count){break;}
    let delta=lights[j].xyz-point;
    let d=length(delta);
    let reach=lights[j].w;
    if(reach>0. && d>=reach){continue;}
    let power=lights[j+2];
    var attenuation=1./max(.04,pow(max(.001,d),power.w));
    if(reach>0.){
      let edge=1.-pow(d/reach,4.);
      attenuation*=edge*edge;
    }
    let mu=dot(ray,delta)/max(.001,d);
    let phase=min(7.,.07957747*(1.-g*g)/pow(max(.001,1.+g*g-2.*g*mu),1.5));
    result+=power.rgb*(attenuation*phase*exp(-d*extinction));
  }
  return result;
}
`;

export function volumeLights(batch) {
  if (!batch.some(({ v }) => v.localLights))
    return { signature: "", inputs: [], sample: () => "", shader: "" };

  const sources = pointSamples();
  const lights = uniform(new Matrix4());
  const count = uniform(0);
  return {
    signature: ", lights:mat4x4f, localCount:f32",
    inputs: [lights, count],
    shader,
    sample: (v) =>
      v.localLights
        ? `if(sampleValue.a>=.0001 && localCount>0.){
      let s=sampleValue.a*sigma@;
      let local=pointRadiance(point,ray,g@,s,lights,localCount);
      medium+=vec4f(tint@*local*(s*${v.localLights}),0.);
    }`
        : "",
    update(scene, camera) {
      sources.update(scene, camera);
      const { localCount, localPosition, localPower } = sources.uniforms;
      count.value = localCount.value;
      const data = lights.value.elements;
      for (let j = 0; j < 8; j++) {
        data[j] = localPosition.value[j];
        data[j + 8] = localPower.value[j];
      }
    },
  };
}
