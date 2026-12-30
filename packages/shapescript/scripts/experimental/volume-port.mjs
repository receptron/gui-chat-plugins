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
import { volumeLights } from "./volume-lights.mjs";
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
  Fn,
  screenUV,
  cameraProjectionMatrixInverse,
  cameraWorldMatrix,
  cameraProjectionMatrix,
  cameraViewMatrix,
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
import { volumeClock } from "../../src/display/volumeTime.ts";
import { densityWGSL } from "./wgsl-shade.mjs";
import { densitySignature, isCloud } from "../../src/display/volumeShaders.ts";
import { volumeNoise } from "./volume-noise.mjs";
// One ray per pixel. Split at box boundaries so a thin layer cannot be
// skipped by a thicker neighbour's sample spacing.
const attributes = {
  form: "texture_3d<f32>",
  fs: "sampler",
  solar: "texture_3d<f32>",
  centre: "vec3f",
  extent: "vec3f",
  sun: "vec3f",
  tint: "vec3f",
  speed: "vec3f",
  motion: "vec3f",
  offset: "vec3f",
  t: "f32",
  sigma: "f32",
  erosion: "f32",
  g: "f32",
  detail: "vec3f",
  steps: "f32",
  params: "vec4f",
  seed: "f32",
};
function makeMarch(batch, points, depthType) {
  const each = (fn) =>
    batch.map(({ v }, i) => fn(v).replaceAll("@", String(i))).join("\n");
  const n = batch.length * 2;
  const signature = Object.entries(attributes)
    .map(([name, type]) => name + "@:" + type)
    .join(",");
  const custom = batch.some(({ v }) => v.glsl);
  return wgslFn(`
fn marchCloud(uv:vec2f, sceneDepth:${depthType}, inv:mat4x4f, eye:mat4x4f, clip:mat4x4f, entry:vec4f,
 cells:texture_3d<f32>, cs:sampler ${points.signature} ${each(() => "," + signature)}) -> vec4f {
 let depth=depthAt(sceneDepth,uv);
 let xy=vec2f(uv.x*2.-1.,1.-uv.y*2.);
 let pos=inv*vec4f(xy,depth,1.);
 // In the mirror the near plane is the water surface, not the virtual eye.
 let nearPoint=inv*vec4f(xy,0.,1.);
 let start=nearPoint.xyz/nearPoint.w;
 // The homogeneous derivative stays forward even when an oblique
 // projection crosses w=0. It also handles parallel camera rays.
 let delta=inv[2];
 let direction=normalize(delta.xyz*nearPoint.w-nearPoint.xyz*delta.w);
 let ray=(eye*vec4f(direction,0.)).xyz;
 let origin=(eye*vec4f(start,1.)).xyz;
 let far=select(distance(pos.xyz/pos.w,start),1.e9,depth>=1.);
 var nearDist=0.;
 // Refraction samples only the segment below the sheet. The main
 // pass already integrates the atmosphere between the eye and the water.
 let front=dot(entry,vec4f(origin,1.));
 if(front>0.){
  let approach=-dot(entry.xyz,ray);
  nearDist=select(far,front/max(approach,1.e-6),approach>1.e-6);
 }
 var shadow=1.;
 var edges:array<f32,${n}>;
 var idx=0;
 ${each(
   (v) => `
 let hit@=select(vec2f(0.),boxInterval(origin-centre@,ray,extent@,nearDist,far),t@>=0.);
 edges[idx]=hit@.x; edges[idx+1]=hit@.y; idx+=2;
 let mu@=dot(ray,sun@);
 let phase@=min(7.,.23*(1.-g@*g@)/pow(max(.001,1.+g@*g@-2.*g@*mu@),1.5));
 let light@=mix(vec3f(1.,.38,.12),vec3f(1.,.96,.88),smoothstep(.01,.38,sun@.y))*smoothstep(-.13,.04,sun@.y);
 ${
   !isCloud(v)
     ? ""
     : `
 if(t@>=0. && depth<1. && sun@.y>0.){
  let point=origin+ray*far-centre@;
  let h=boxInterval(point,sun@,extent@,0.,1.e9);
  if(h.y>h.x){
   let x=(point+sun@*mix(h.x,h.y,.02))/extent@;
   let q=${v.glsl ? "x+.5" : "cloudCoord(x,extent@,speed@,motion@,t@,erosion@,seed@,cells,cs)"};
   let visibility=textureSampleLevel(solar@,fs@,clamp(q,vec3f(0.),vec3f(1.)),0.).r;
   shadow*=mix(1.,visibility,.36*smoothstep(.01,.18,(h.y-h.x)/extent@.y));
  }
 }`
 }
 `,
 )}
 for(var i=1;i<${n};i++){
  for(var j=i;j>0;j--){
   if(edges[j]>=edges[j-1]){break;}
   let tmp=edges[j];edges[j]=edges[j-1];edges[j-1]=tmp;
  }
 }
 var col=vec3f(0.);
 var tr=1.;
 for(var j=1;j<${n};j++){
  let lo=edges[j-1];let hi=edges[j];
  if(hi<=lo){continue;}
  var stride=1.e30;
  ${each(
    () => `
  let inside@=lo>=hit@.x && hi<=hit@.y;
  if(inside@){stride=min(stride,(hit@.y-hit@.x)/steps@);}`,
  )}
  if(stride>=1.e29){continue;}
  let count=clamp(ceil((hi-lo)/max(stride,1.e-7)),1.,192.);
  let ds=(hi-lo)/count;
  for(var i=0.;i<count;i+=1.){
   let dist=lo+(i+.5)*ds;
   let point=origin+ray*dist;
   var medium=vec4f(0.);
   ${each(
     (v) => `
   if(inside@){
    let x=(point-centre@)/extent@;
    ${
      v.glsl
        ? `
    let p=x*extent@-speed@*t@;
    let value=densityAt@(${densitySignature(v).extended ? "p,p/extent@+.5,extent@,params@,t@,seed@" : "p,params@,t@"});
    let wall=max(abs(x.x),max(abs(x.y),abs(x.z)));
    let rho=select(0.,clamp(value,0.,32.),abs(value)<=3.4028234e38)*(1.-smoothstep(.425,.5,wall));
    var sampleValue=vec4f(0.);
    if(rho>=.0001){
     ${
       isCloud(v)
         ? `let q=x+.5;
     let lighting=textureSampleLevel(solar@,fs@,q,0.);
     let closeUp=1.-smoothstep(.2,1.5,dist/extent@.y);
     let grain=closeUp*(textureSampleLevel(cells,cs,(q-speed@*t@/extent@*.5)*19.,0.).r-.5)*erosion@;
     sampleValue=cloudRadiance(rho,lighting,light@,mu@,g@,phase@,grain);`
         : "sampleValue=vec4f(vec3f(.60,.69,.80)+light@*(.45+phase@)*visibility(point,sun@,extent@.y,sceneDepth,clip,inv),1.)*rho;"
     }
    }`
        : `
    let sampleValue=sampleMedium(x,dist,form@,fs@,solar@,cells,cs,extent@,speed@,motion@,offset@,t@,erosion@,g@,detail@,seed@,light@,mu@,phase@,point,sun@,sceneDepth,clip,inv);`
    }
    ${points.sample(v)}
    medium+=sampleValue*vec4f(tint@,1.)*sigma@;
   }`,
   )}
   if(medium.a>0.){
    let alpha=1.-exp(-medium.a*ds);
    col+=medium.rgb*(tr*alpha/medium.a);
    tr*=1.-alpha;
    if(tr<.005){break;}
   }
  }
  if(tr<.005){break;}
 }
 // Darken the opaque receiver only. Keep scattered light premultiplied
 // until converting to the material's straight alpha blend convention.
 let alpha=1.-tr*shadow;
 return vec4f(col/max(.00001,alpha),alpha);
}
${points.shader}
fn depthAt(tex:${depthType},uv:vec2f)->f32{
 let dims=vec2i(textureDimensions(tex));
 return textureLoad(tex,clamp(vec2i(uv*vec2f(dims)),vec2i(0),dims-1),0);
}
fn visibility(point:vec3f,sun:vec3f,height:f32,tex:${depthType},clip:mat4x4f,inv:mat4x4f)->f32{
 var result=1.;
 for(var i=1;i<=4;i++){
  let h=clip*vec4f(point+sun*height*(.021*f32(i*i)),1.);
  if(h.w<=0.){break;}
  let q=h.xyz/h.w;
  if(any(abs(q.xy)>vec2f(1.)) || q.z<0. || q.z>1.){break;}
  let z=depthAt(tex,q.xy*vec2f(.5,-.5)+.5);
  if(z<q.z){
   let hit=inv*vec4f(q.xy,z,1.);
   let samplePos=inv*vec4f(q,1.);
   if(distance(hit.xyz/hit.w,samplePos.xyz/samplePos.w)<height*1.5){result*=.36;}
  }
 }
 return result;
}
fn mistHash(p:vec3f)->f32{
 var q=fract(p*vec3f(.1031,.103,.0973));
 q+=vec3f(dot(q,q.yzx+33.33));
 return fract((q.x+q.y)*q.z);
}
fn mistNoise(p:vec3f)->f32{
 let a=floor(p);
 let f=fract(p);
 let b=f*f*(3.-2.*f);
 let e=vec3f(1.,0.,0.);
 return mix(mix(mix(mistHash(a),mistHash(a+e),b.x),mix(mistHash(a+e.yxz),mistHash(a+e.xxz),b.x),b.y),
 mix(mix(mistHash(a+e.zyx),mistHash(a+e.xzx),b.x),mix(mistHash(a+e.zxx),mistHash(a+1.),b.x),b.y),b.z);
}
fn boxInterval(local:vec3f,ray:vec3f,extent:vec3f,start:f32,end:f32)->vec2f{
 let r=select(ray,vec3f(1.e-7),abs(ray)<vec3f(1.e-7));
 let a=(-extent*.5-local)/r;
 let b=(extent*.5-local)/r;
 let lo=min(a,b);let hi=max(a,b);
 let span=vec2f(max(start,max(lo.x,max(lo.y,lo.z))),min(end,min(hi.x,min(hi.y,hi.z))));
 return select(vec2f(0.),span,span.x<span.y);
}
fn cloudCoord(x:vec3f,extent:vec3f,speed:vec3f,motion:vec3f,t:f32,erosion:f32,seed:f32,cells:texture_3d<f32>,cs:sampler)->vec3f{
  let base=x*6.-speed*t/extent*4.;
  let curl=sin(base.zxy+sin(base.yzx*2.4+t*.19));
  let flow=textureSampleLevel(cells,cs,base*.49+.08*curl+seed*.193,0.).rgb-.5;
  var r0=x+erosion*.082*flow+.021*curl+.009*sin(2.9*base.yzx+curl*2.);
  r0+=motion.z*.19*vec3f(r0.z,0.,-r0.x)*sin(t*.37+r0.y*5.);
  r0.x-=motion.x*r0.y*.23;
  r0.y-=.035*sin(motion.y*t+base.x*.5);
  return r0+.5;
}
fn sampleMedium(x:vec3f,distance:f32,form:texture_3d<f32>,fs:sampler,solar:texture_3d<f32>,cells:texture_3d<f32>,cs:sampler,extent:vec3f,speed:vec3f,motion:vec3f,offset:vec3f,t:f32,erosion:f32,g:f32,detail:vec3f,seed:f32,light:vec3f,mu:f32,phase:f32,point:vec3f,sun:vec3f,depthTex:${depthType},clip:mat4x4f,inv:mat4x4f)->vec4f{
  if(detail.z>0.){
   let wall=max(abs(x.x),max(abs(x.y),abs(x.z)));
   let y=x.y+.5;
   // Plumes with advection use kind 4 and the otherwise cloud-only
   // erosion input for their strength. Mirror the WebGL backtrace.
   if(detail.z==4.){
    let rise=motion.y+speed.y;
    let age=min(12.,y*extent.y/max(.001,rise));
    let dt=age*.25;
    let scale=max(.001,detail.x);
    var root=x.xz*extent.xz;
    for(var j=0;j<4;j++){
      let past=(f32(j)+.5)*dt;
      let h=y*extent.y-rise*past;
      let phase0=(h-.7*rise*(t-past))/scale+offset.z;
      let curl=sin(root.yx/scale+vec2f(phase0,-1.37*phase0));
      root-=dt*(speed.xz+vec2f(motion.x*h,0.)+motion.z*erosion*curl);
    }
    let radial=root/extent.xz;
    let z0=vec3f(root.x,x.y*extent.y-rise*t,root.y)/scale+offset;
    let f0=.68*mistNoise(z0)+.24*mistNoise(z0*2.2)+.08*mistNoise(z0*5.3);
    let width=mix(1.,.45+.9*f0,erosion);
    let rho0=(.09+1.6*smoothstep(.2,.74,f0))*exp(-y*detail.y)*exp(-dot(radial,radial)*mix(150.,12.,y)/width)*(1.-smoothstep(.425,.5,wall));
    return vec4f(vec3f(.60,.69,.80)+light*(.45+phase)*visibility(point,sun,extent.y,depthTex,clip,inv),1.)*rho0;
   }
   var p=x*extent-speed*t;
   p.y-=motion.y*t;
   p.x+=motion.x*x.y*extent.y+motion.z*sin(p.y+t);
   let z=p/max(.001,detail.x)+offset;
   let f=.68*mistNoise(z)+.24*mistNoise(z*2.2)+.08*mistNoise(z*5.3);
   let fog=exp(-detail.y*y*4.)*(.32+1.36*f);
   let plume=(.12+1.32*smoothstep(.16,.74,f))*exp(-y*detail.y)*exp(-dot(x.xz,x.xz)*mix(85.,8.,y));
   let rho=select(fog,plume,detail.z>1.)*(1.-smoothstep(.425,.5,wall));
   return vec4f(vec3f(.60,.69,.80)+light*(.45+phase)*visibility(point,sun,extent.y,depthTex,clip,inv),1.)*rho;
  }
  let q=cloudCoord(x,extent,speed,motion,t,erosion,seed,cells,cs);
  if(any(abs(q-.5)>vec3f(.5))){return vec4f(0.);}
  var rho=textureSampleLevel(form,fs,q,0.).r;
  if(rho<.0001){return vec4f(0.);}
  let lighting=textureSampleLevel(solar,fs,q,0.);
  let uvFlow=q-speed*t/extent*.5;
  if(rho<.98){
   let f=textureSampleLevel(cells,cs,uvFlow*8.,0.).rgb;
   rho=clamp(rho+erosion*rho*(1.-rho)*3.*(dot(f,vec3f(.5,.3,.2))-.5),0.,1.);
  }
  let closeUp=1.-smoothstep(.2,1.5,distance/extent.y);
  let grain=closeUp*(textureSampleLevel(cells,cs,uvFlow*19.,0.).r-.5)*erosion;
  rho*=1.+.28*grain;
  return cloudRadiance(rho,lighting,light,mu,g,phase,grain);
}
fn cloudRadiance(rho:f32,lighting:vec4f,light:vec3f,mu:f32,g:f32,phase:f32,grain:f32)->vec4f{
  let powder=1.-exp(-2.*rho);
  let rim=pow(max(0.,mu),8.)*max(g,0.);
  let ambient=mix(vec3f(.10,.14,.22),vec3f(.48,.64,.91),lighting.b)*(.35+.65*lighting.a);
  let direct=light*(lighting.r*(.65+phase*(.85+.42*powder)+rim*(1.-powder))+.51*lighting.g+.23*lighting.a);
  let diffuse=light*.22*powder*lighting.a*(1.-lighting.r);
  let radiance=(ambient+direct+diffuse)*(1.+.19*grain);
  return vec4f(radiance,1.)*rho;
}
${each((v) => (v.glsl ? densityWGSL(v.glsl).replace("fn densityAt(", "fn densityAt@(") : ""))}
${custom ? volumeNoise : ""}
`);
}

export function portVolumes(renderer, scene, specs, gap, notice = gap) {
  const layers = [];
  let noise, bake;
  const steps = { low: 32, medium: 64, high: 96, cinematic: 192 };
  const vector = (values) => uniform(new Vector3(...values));
  for (const v of specs) {
    if (layers.length >= 16) {
      gap("WebGPU preview omits volumes beyond 16");
      break;
    }
    noise ??= cloudNoise();

    const kind = v.advection
      ? 4
      : v.glsl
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
    if (isCloud(v)) {
      bake ??= cloudBaker(renderer, Math.min(specs.length, 16));
      maps = bake(v, config, offset, field, noise);
      field.dispose();
    }
    const form = texture3D(maps?.field ?? field),
      clock = uniform(volumeClock(v, 0));
    maps?.update?.(clock.value);
    layers.push({
      update: maps?.update,
      dispose: maps?.dispose,
      clock,
      field: maps?.field ?? field,
      light: maps?.light,
      v,
      inputs: [
        form,
        sampler(form),
        maps ? texture3D(maps.light) : form,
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
          v.advection ??
            v.erosion *
              (v.type === "lenticular" ? 0.15 : v.type === "cirrus" ? 0.4 : 1),
        ),
        uniform(v.anisotropy),
        vector([v.noiseScale, v.falloff, kind]),
        uniform(steps[v.quality]),
        uniform(new Vector4(...v.params)),
        uniform(v.seed),
      ],
    });
  }
  // Two 3D maps per cloud plus noise and scene depth fit the 16-texture
  // baseline. Additional batches remain sorted as transparent planes.
  const entry = uniform(new Vector4(0, 0, 0, 0));
  const meshes = [];
  const updates = [];
  const batchSize = 6;
  if (layers.length > batchSize)
    notice(
      "WebGPU integrates six volumes per batch; overlap between batches is approximate",
    );
  for (let i = 0; i < layers.length; i += batchSize) {
    const batch = layers.slice(i, i + batchSize);
    const cells = texture3D(noise);
    const mat = new MeshBasicNodeMaterial();
    mat.transparent = true;
    mat.depthTest = false;
    mat.depthWrite = false;
    mat.vertexNode = vec4(positionGeometry.xy, 0, 1);
    const points = volumeLights(batch);
    if (points.update) updates.push(points.update);
    // Depth is multisampled on the canvas but single-sampled in mirrors.
    mat.fragmentNode = Fn(() => {
      const depth = viewportDepthTexture();
      const { primarySamples } = renderer.backend.utils.getTextureSampleData(
        depth.value,
      );
      const type =
        primarySamples > 1
          ? "texture_depth_multisampled_2d"
          : "texture_depth_2d";
      return makeMarch(batch, points, type)(
        screenUV,
        depth,
        cameraProjectionMatrixInverse,
        cameraWorldMatrix,
        cameraProjectionMatrix.mul(cameraViewMatrix),
        entry,
        cells,
        sampler(cells),
        ...points.inputs,
        ...batch.flatMap((layer) => layer.inputs),
      );
    })();
    const mesh = new Mesh(new PlaneGeometry(2, 2), mat);
    for (const { v } of batch) mesh.position.add(new Vector3(...v.position));
    mesh.position.divideScalar(batch.length);
    mesh.frustumCulled = false;
    mesh.renderOrder = 999;
    if (batch.some(({ v }) => v.window)) {
      const sync = () => {
        mesh.visible = batch.some(({ clock }) => clock.value >= 0);
      };
      sync();
      updates.push(sync);
    }
    scene.add(mesh);
    meshes.push(mesh);
  }
  return {
    enter(plane) {
      if (plane)
        entry.value.set(
          plane.normal.x,
          plane.normal.y,
          plane.normal.z,
          plane.constant,
        );
      else entry.value.set(0, 0, 0, 0);
    },
    seek(time, camera) {
      for (const { clock, v, update } of layers) {
        clock.value = volumeClock(v, time);
        update?.(clock.value);
      }
      for (const update of updates) update(scene, camera);
    },
    dispose() {
      for (const mesh of meshes) {
        scene.remove(mesh);
        mesh.material.dispose();
        mesh.geometry.dispose();
      }
      for (const { field, light, dispose } of layers) {
        dispose?.();
        field.dispose();
        light?.dispose();
      }
      noise?.dispose();
    },
  };
}
