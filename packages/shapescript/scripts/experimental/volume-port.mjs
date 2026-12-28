/*!MIT License

Copyright (c) 2026 Lovis Odin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import { cloudBaker } from "./cloud-bake.mjs";
import { buildCloudForm, cloudNoise } from "../../src/display/cloudField";
import {
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  Data3DTexture,
  LinearFilter,
  RedFormat,
  Vector3,
  Vector4,
} from "three";
import {
  screenUV,
  cameraProjectionMatrixInverse,
  cameraWorldMatrix,
  viewportDepthTexture,
  texture3D,
  sampler,
  uniform,
  positionGeometry,
  vec4,
  wgslFn,
} from "three/tsl";

// Reuse the seeded CPU scaffold and noise atlas. March in world units,
// stopping at the opaque depth reconstructed with WebGPU's [0,1] NDC.
import { densityWGSL } from "./wgsl-shade.mjs";
import { densityInfo } from "../../src/shapescript/glsl.ts";
import { volumeNoise } from "./volume-noise.mjs";
function makeMarch(source) {
  const custom = source ? densityWGSL(source) : "";
  const inputs =
    source && densityInfo(source).extended
      ? "p,p/extent+.5,extent,params,t,seed"
      : "p,params,t";
  return wgslFn(`
fn marchCloud(uv:vec2f, depth:f32, inv:mat4x4f, eye:mat4x4f,
 form:texture_3d<f32>, fs:sampler, solar:texture_3d<f32>, cells:texture_3d<f32>, cs:sampler,
 centre:vec3f, extent:vec3f, sun:vec3f, tint:vec3f, speed:vec3f,
 motion:vec3f, offset:vec3f, t:f32, sigma:f32, erosion:f32, g:f32, detail:vec3f, steps:f32,params:vec4f,seed:f32) -> vec4f {
 let xy=vec2f(uv.x*2.-1.,1.-uv.y*2.);
 let pos=inv*vec4f(xy,depth,1.);
 // In the mirror the near plane is the water surface, not the virtual eye.
 let nearPoint=inv*vec4f(xy,0.,1.);
 let nearDist=length(nearPoint.xyz)/max(nearPoint.w,1.e-8);
 let far=select(length(pos.xyz)/max(pos.w,1.e-8),1.e9,depth>=1.);
 let ray=(eye*vec4f(normalize(pos.xyz),0.)).xyz;
 let local=eye[3].xyz-centre;
 let r=select(ray,vec3f(1.e-7),abs(ray)<vec3f(1.e-7));
 let a=(-extent*.5-local)/r;
 let b=(extent*.5-local)/r;
 let lo=min(a,b);
 let hi=max(a,b);
 let start=max(nearDist,max(lo.x,max(lo.y,lo.z)));
 let end=min(far,min(hi.x,min(hi.y,hi.z)));
 if(start>=end){return vec4f(0.);}
 let ds=(end-start)/steps;
 var col=vec3f(0.);
 var tr=1.;
 let mu=dot(ray,sun);
 let phase=min(7.,.23*(1.-g*g)/pow(max(.001,1.+g*g-2.*g*mu),1.5));
 let light=mix(vec3f(1.,.38,.12),vec3f(1.,.96,.88),smoothstep(.01,.38,sun.y))*smoothstep(-.13,.04,sun.y);
 for(var i=0.;i<steps;i+=1.){
  let x=(local+ray*(start+(i+.5)*ds))/extent;
  let wall=max(abs(x.x),max(abs(x.y),abs(x.z)));
  ${
    custom
      ? `
  let p=x*extent-speed*t;
  let sampleMass=densityAt(${inputs});
  let rho=select(0.,clamp(sampleMass,0.,32.),abs(sampleMass)<=3.4028234e38)*(1.-smoothstep(.425,.5,wall));
  let alpha=1.-exp(-rho*sigma*ds);
  col+=(vec3f(.60,.69,.80)+light*(.45+phase))*tr*alpha;
  tr*=1.-alpha;
  if(tr<.005){break;}
  `
      : `
  if(detail.z>0.){
   let y=x.y+.5;
   var p=x*extent-speed*t;
   p.y-=motion.y*t;
   p.x+=motion.x*x.y*extent.y+motion.z*sin(p.y+t);
   let z=p/max(.001,detail.x)/4.+offset;
   let f=.68*textureSampleLevel(cells,cs,z,0.).r+.24*textureSampleLevel(cells,cs,z*2.2,0.).r+.08*textureSampleLevel(cells,cs,z*5.3,0.).r;
   let fog=exp(-detail.y*y*4.)*(.32+1.36*f);
   let plume=(.12+1.32*smoothstep(.16,.74,f))*exp(-y*detail.y)*exp(-dot(x.xz,x.xz)*mix(85.,8.,y));
   let rho=select(fog,plume,detail.z>1.)*(1.-smoothstep(.425,.5,wall));
   let alpha=1.-exp(-rho*sigma*ds);
   col+=(vec3f(.60,.69,.80)+light*(.45+phase))*tr*alpha;
   tr*=1.-alpha;
   if(tr<.005){break;}
   continue;
  }
  let base=x*6.-speed*t/extent*4.;
  let curl=sin(base.zxy+sin(base.yzx*2.4+t*.19));
  let flow=textureSampleLevel(cells,cs,base*.49+.08*curl+seed*.193,0.).rgb-.5;
  var r0=x+erosion*.082*flow+.021*curl+.009*sin(2.9*base.yzx+curl*2.);
  r0+=motion.z*.19*vec3f(r0.z,0.,-r0.x)*sin(t*.37+r0.y*5.);
  r0.x-=motion.x*r0.y*.23;
  r0.y-=.035*sin(motion.y*t+base.x*.5);
  let q=r0+.5;
  if(any(abs(r0)>vec3f(.5))){continue;}
  var rho=textureSampleLevel(form,fs,q,0.).r;
  if(rho<.0001){continue;}
  let lighting=textureSampleLevel(solar,fs,q,0.);
  let uvFlow=q-speed*t/extent*.5;
  if(rho<.98){
   let f=textureSampleLevel(cells,cs,uvFlow*8.,0.).rgb;
   rho=clamp(rho+erosion*rho*(1.-rho)*3.*(dot(f,vec3f(.5,.3,.2))-.5),0.,1.);
  }
  let closeUp=1.-smoothstep(.2,1.5,(start+(i+.5)*ds)/extent.y);
  let grain=closeUp*(textureSampleLevel(cells,cs,uvFlow*19.,0.).r-.5)*erosion;
  rho*=1.+.28*grain;
  let powder=1.-exp(-2.*rho);
  let rim=pow(max(0.,mu),8.)*max(g,0.);
  let ambient=mix(vec3f(.10,.14,.22),vec3f(.48,.64,.91),lighting.b)*(.35+.65*lighting.a);
  let direct=light*(lighting.r*(.65+phase*(.85+.42*powder)+rim*(1.-powder))+.51*lighting.g+.23*lighting.a);
  let diffuse=light*.22*powder*lighting.a*(1.-lighting.r);
  let radiance=(ambient+direct+diffuse)*(1.+.19*grain);
  let alpha=1.-exp(-rho*sigma*ds);
  col+=radiance*tr*alpha;
  tr*=1.-alpha;
  if(tr<.005){break;}
  `
  }
 }
 return vec4f(tint*col/max(.00001,1.-tr),1.-tr);
}
${custom}
${custom ? volumeNoise : ""}
`);
}
const builtin = makeMarch();

export function portVolumes(renderer, scene, specs, gap, notice = gap) {
  const layers = [];
  let noise, bake;
  const steps = { low: 32, medium: 64, high: 96, cinematic: 192 };
  const vector = (values) => uniform(new Vector3(...values));
  for (const v of specs) {
    const march = v.glsl ? makeMarch(v.glsl) : builtin;
    if (v.glsl)
      notice(
        "WebGPU custom density uses direct integration without a solar cache",
      );
    if (layers.length >= 16) {
      gap("WebGPU preview omits volumes beyond 16");
      break;
    }
    noise ??= cloudNoise();
    if (v.localLights) gap("WebGPU preview omits local lights inside volumes");
    const kind = v.glsl
      ? 3
      : v.type === "fog"
        ? 1
        : ["smoke", "steam"].includes(v.type)
          ? 2
          : 0;
    const { data, offset, config } = kind
      ? {
          data: new Uint8Array(1),
          offset: new Vector3().setScalar(v.seed * 0.193),
        }
      : buildCloudForm(v.type, v.seed);
    const field = kind
      ? new Data3DTexture(data, 1, 1, 1)
      : new Data3DTexture(data, 112, 80, 112);
    if (!kind && field.image.data.length !== 112 * 80 * 112)
      throw Error("Cloud scaffold dimensions changed");
    field.minFilter = field.magFilter = LinearFilter;
    field.format = RedFormat;
    field.needsUpdate = true;
    let maps;
    if (!kind) {
      bake ??= cloudBaker(renderer, Math.min(specs.length, 16));
      maps = bake(v, config, offset, field, noise);
      field.dispose();
    }
    const form = texture3D(maps?.field ?? field),
      cells = texture3D(noise),
      clock = uniform(0);
    const mat = new MeshBasicNodeMaterial();
    mat.transparent = true;
    mat.depthTest = false;
    mat.depthWrite = false;
    mat.vertexNode = vec4(positionGeometry.xy, 0, 1);
    mat.fragmentNode = march(
      screenUV,
      viewportDepthTexture().x,
      cameraProjectionMatrixInverse,
      cameraWorldMatrix,
      form,
      sampler(form),
      maps ? texture3D(maps.light) : form,
      cells,
      sampler(cells),
      vector(v.position),
      vector(v.size),
      vector(v.sun),
      vector(v.color.map((c) => c * v.scattering)),
      vector(v.wind),
      vector([v.shear, v.lift, v.swirl]),
      uniform(offset),
      clock,
      uniform(kind ? v.density : (24 * v.density) / v.size[1]),
      uniform(
        v.erosion *
          (v.type === "lenticular" ? 0.15 : v.type === "cirrus" ? 0.4 : 1),
      ),
      uniform(v.anisotropy),
      vector([v.noiseScale, v.falloff, kind]),
      uniform(steps[v.quality]),
      uniform(new Vector4(...v.params)),
      uniform(v.seed),
    );
    const mesh = new Mesh(new PlaneGeometry(2, 2), mat);
    mesh.position.fromArray(v.position);
    mesh.frustumCulled = false;
    mesh.renderOrder = 999;
    scene.add(mesh);
    layers.push({
      mesh,
      clock,
      field: maps?.field ?? field,
      light: maps?.light,
      v,
    });
  }
  if (layers.length)
    notice(
      "WebGPU volume preview does not project cloud shadows onto geometry",
    );
  if (layers.length > 1)
    notice("Overlapping WebGPU volumes blend in centre-depth order");
  return {
    seek(time) {
      for (const { clock, v } of layers)
        clock.value = Math.min(time, v.duration);
    },
    dispose() {
      for (const { mesh, field, light } of layers) {
        scene.remove(mesh);
        mesh.material.dispose();
        mesh.geometry.dispose();
        field.dispose();
        light?.dispose();
      }
      noise?.dispose();
    },
  };
}
