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
// WGSL counterpart of cloudField.ts and volumeShaders.ts. Only static
// fields are advected at draw time. Custom cloud fields bake at their local time.
import { densityWGSL } from "./wgsl-shade.mjs";
import { volumeNoise } from "./volume-noise.mjs";
import { Storage3DTexture, UnsignedByteType, RGBAFormat } from "three/webgpu";
import { fieldSize } from "../../src/display/cloudField";

const bindings = `
struct Settings { span:vec4f, shift:vec4f, optical:vec4f, sun:vec4f, params:vec4f }
@group(0) @binding(0) var<uniform> u:Settings;
@group(0) @binding(1) var src:texture_3d<f32>;
@group(0) @binding(2) var linear:sampler;
@group(0) @binding(3) var outGrid:texture_storage_3d<rgba8unorm,write>;
@group(0) @binding(4) var cells:texture_3d<f32>;
@group(0) @binding(5) var tile:sampler;

`;
const builtin = `
fn noise3(p:vec3f)->vec4f{return textureSampleLevel(cells,tile,p+u.shift.xyz,0.);}
fn cell(a:vec4f)->f32{return dot(a.gba,vec3f(.64,.265,.095))-.485;}
fn shape(p:vec3f)->f32{
 let uv=(p-vec3f(0.,u.span.w,0.))/u.span.xyz+.5;
 return (textureSampleLevel(src,linear,uv,0.).r-.5)*1.68;
}
fn structure(p:vec3f)->f32{
  let kind=i32(u.shift.w);
  let offset=u.shift.xyz;
  let erosion=u.optical.x;

  let base=shape(p);
  if(base< -.61&&kind!=7&&kind!=6&&kind!=2&&kind!=3){return -.5;}
  let m=noise3(p*.077);
  let a=noise3(.147*p+.064*(m.brg-.5));
  let b=noise3(.359*p+.046*(a.rab-.5));
  let c=noise3(.782*p+.041*(b.rga-.5));
  if(kind==2){
    let curve=.24*sin(.75*p.x+.48*p.z+offset.z*4.)+.27*sin(p.z*.8);
    let pos=p-vec3f(0.,curve+.13*p.x-.019*p.x*p.x,.21*p.x);
    let tails=noise3(pos*vec3f(.052,.61,.239)+.069*(m.rga-.5));
    let fibres=noise3(pos*vec3f(.076,1.41,.61)+.041*(tails.rgb-.5));
    let lines=.48*(tails.r-.5)+.26*cell(tails)+.18*cell(fibres)+.16*(fibres.r-.5);
    return .44*shape(pos+.31*(m.brg-.5))+erosion*lines-.025;
  }
  if(kind==3){
    var q=p;
    q.y+=.019*p.x*p.x+.01*p.z*p.z+.032*sin(p.x*1.72+offset.y*6.);
    let d=shape(q+.09*(a.rgb-.5));
    return d+erosion*(.079*(m.r-.5)+.049*cell(b)+.033*cell(c));
  }
  if(kind==4){
    return shape(p+.235*(m.gbr-.5)+.133*(a.rgb-.5))+
           .25*(m.r-.5)+erosion*(.106*cell(a)+.06*cell(b)+.053*cell(c));
  }
  let q=p+.49*(a.rbg-.5)+.28*(m.gbr-.5);
  var d=shape(q);
  if(kind==6){
    let axis=p.xz-vec2f(-1.04+p.y*.24,-.23)+.44*(m.gb-.5);
    let radius=length(axis*vec2f(.96,1.14));
    let spin=atan2(axis.y,axis.x)+offset.x*6.28;
    let band=p.y+.17*radius+.39*sin(spin*2.+radius*.61)+.49*(m.r-.5);
    let shelf=.32-abs(fract(.81*band+.13*sin(spin))-.5);
    let wall=1.67+.96*p.y+.79*sin(band*4.9)+.63*sin(spin*3.-p.y)+.53*(a.g-.5)-radius;
    let lathe=min(min(wall,.65*shelf),min(p.y-1.27,6.2-p.y));
    d=max(d-.28,lathe*2.32);
    return d+.38*(a.r-.5)+erosion*(.28*cell(b)+.182*cell(c)+.21*(b.r-.5)-.018);
  }
  if(kind==7){
    let sea=1.26+1.22*(m.r-.5)+.91*cell(a)-p.y;
    d=max(d,min(sea,p.y+.6));
  }
  if(kind==1&&p.y>7.){
    let ice=noise3(p*vec3f(.038,.58,.21)+.044*(a.grb-.5));
    d+=smoothstep(7.,8.3,p.y)*(.53*(ice.r-.5)+.39*cell(ice));
  }
  d+=.58*(m.r-.5)+.52*cell(a)+.23*(a.r-.5);
  d+=erosion*(.43*cell(b)+.275*cell(c)+.24*(b.r-.5)-.045);
  if(kind!=0){return min(d,p.y+.08+.14*(m.g-.5)+.15*cell(b));}
  // Dry air entrained between rising columns leaves irregular, connected
  // low-density pockets. They admit sunlight well inside the formation.
  let axis=vec3f(.48+.27*sin(1.8*p.z+offset.y*5.),
                 1.99+.24*sin(1.47*p.z+.3)+.15*p.x,0.);
  let gap=(p.xy-axis.xy)+.57*(m.br-.5)+.33*(a.rb-.5);
  let ch=length(gap*vec2f(.91,1.24))-.54-.18*sin(p.z*2.1+offset.x*6.);
  let cleft=length(vec2f(p.y-axis.y+.26*(a.g-.5),p.z-.6*p.x+.34*(m.r-.5)))-.48;
  d=min(d,min(ch,cleft)+.56*(a.r-.5)+.31*cell(b)+.17*cell(c));
  // The condensation level flattens only the underside.
  d=min(d,p.y+.095+.18*(m.g-.5)+.11*cell(b));
  return d;
}


@compute @workgroup_size(4,4,4)
fn density(@builtin(global_invocation_id) id:vec3u){
 let dim=textureDimensions(outGrid);
 if(any(id>=dim)){return;}
 let x=(vec3f(id)+.5)/vec3f(dim)-.5;
 let kind=i32(u.shift.w);
 let d=structure(x*u.span.xyz+vec3f(0.,u.span.w,0.))+select(.52,.24,kind==2)*(u.optical.y-.5);
 let edge=select(.456,.44,kind==5||kind==7);
 let wall=max(abs(x.x),max(abs(x.y),abs(x.z)));
 let rho=smoothstep(-.018,.181,d)*(1.-smoothstep(edge,.49,wall));
 textureStore(outGrid,id,vec4f(rho));
}
`;

const custom = (source) => `
${volumeNoise}
${densityWGSL(source)}
@compute @workgroup_size(4,4,4)
fn density(@builtin(global_invocation_id) id:vec3u){
 let dim=textureDimensions(outGrid);
 if(any(id>=dim)){return;}
 let x=(vec3f(id)+.5)/vec3f(dim)-.5;
 let p=x*u.span.xyz-u.shift.xyz*u.optical.w;
 let value=densityAt(p,p/u.span.xyz+.5,u.span.xyz,u.params,u.optical.w,u.shift.w);
 let wall=max(abs(x.x),max(abs(x.y),abs(x.z)));
 let r=select(0.,clamp(value,0.,32.),abs(value)<=3.4028234e38)*(1.-smoothstep(.425,.5,wall))/32.;
 textureStore(outGrid,id,vec4f(floor(r*255.)/255.,fract(r*255.),0.,1.));
}
`;

const transport = `
fn mass(p:vec3f)->f32{
 if(any(abs(p-.5)>vec3f(.5))){return 0.;}
 let sampleValue=textureSampleLevel(src,linear,p,0.);
 return select(sampleValue.r,dot(sampleValue.rg,vec2f(32.,32./255.)),u.sun.w>0.);
}
@compute @workgroup_size(4,4,4)
fn lighting(@builtin(global_invocation_id) id:vec3u){
 let dim=textureDimensions(outGrid);
 if(any(id>=dim)){return;}
 let q=(vec3f(id)+.5)/vec3f(dim);
 var depth=0.;var ds=.006;var p=q;
 for(var i=0;i<16;i++){
  depth+=mass(p+.5*ds*u.sun.xyz)*ds*u.optical.z;
  if(depth>42.){break;}
  p+=ds*u.sun.xyz;ds*=1.32;
 }
 var cover=0.;
 for(var i=1;i<=6;i++){cover+=mass(q+vec3f(0.,.01*f32(i*i),0.));}
 textureStore(outGrid,id,exp(-vec4f(depth,.21*depth,.46*cover,.054*depth)));
}
`;

export function cloudBaker(renderer, count) {
  const device = renderer.backend.device;
  const pipeline = (entryPoint, source) =>
    device.createComputePipeline({
      layout: "auto",
      compute: {
        module: device.createShaderModule({ code: bindings + source }),
        entryPoint,
      },
    });
  let density;
  const lighting = pipeline("lighting", transport);
  const linear = device.createSampler({
    minFilter: "linear",
    magFilter: "linear",
  });
  const tile = device.createSampler({
    minFilter: "linear",
    magFilter: "linear",
    addressModeU: "repeat",
    addressModeV: "repeat",
    addressModeW: "repeat",
  });
  function view(texture) {
    renderer.initTexture(texture);
    return renderer.backend
      .get(texture)
      .texture.createView({ mipLevelCount: 1 });
  }
  return (v, config, offset, form, noise) => {
    // Bound both RGBA8 volumes together, including scenes with 16 clouds.
    const limit = count <= 2 ? 192 : count <= 5 ? 160 : count <= 10 ? 128 : 96;
    const d = Math.min(limit, fieldSize[v.quality]);
    const n = Math.min(
      d / 2,
      { low: 32, medium: 48, high: 72, cinematic: 96 }[v.quality],
    );
    const buffer = device.createBuffer({
      size: 80,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const data = new Float32Array([
      ...(v.glsl
        ? [...v.size, 0, ...v.wind, v.seed]
        : [...config.span, config.center, ...offset.toArray(), config.kind]),
      v.erosion,
      v.coverage,
      v.density * (v.glsl ? v.size[1] : 24),
      0,
      ...v.sun.map((f, i) => (f * v.size[1]) / v.size[i]),
      v.glsl ? 1 : 0,
      ...v.params,
    ]);
    function prepare(pipe, w, h, inputs) {
      const tex = new Storage3DTexture(w, h, w);
      tex.generateMipmaps = false;
      tex.type = UnsignedByteType;
      tex.format = RGBAFormat;
      const group = device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer } },
          { binding: 3, resource: view(tex) },
          ...inputs.map((resource, i) => ({
            binding: [1, 2, 4, 5][i],
            resource,
          })),
        ],
      });
      return {
        tex,
        run(encoder) {
          const pass = encoder.beginComputePass();
          pass.setPipeline(pipe);
          pass.setBindGroup(0, group);
          pass.dispatchWorkgroups(
            Math.ceil(w / 4),
            Math.ceil(h / 4),
            Math.ceil(w / 4),
          );
          pass.end();
        },
      };
    }
    const height = Math.ceil(n * 0.75);
    const field = v.glsl
      ? prepare(pipeline("density", custom(v.glsl)), n, height, [])
      : prepare(
          (density ??= pipeline("density", builtin)),
          d,
          Math.round(d * 0.7),
          [view(form), linear, view(noise), tile],
        );
    const light = prepare(lighting, n, height, [view(field.tex), linear]);
    let previous;
    function update(time) {
      if (time < 0 || time === previous) return;
      previous = time;
      data[11] = time;
      device.queue.writeBuffer(buffer, 0, data);
      const encoder = device.createCommandEncoder();
      field.run(encoder);
      light.run(encoder);
      device.queue.submit([encoder.finish()]);
    }
    const maps = { field: field.tex, light: light.tex };
    if (v.glsl) return { ...maps, update, dispose: () => buffer.destroy() };
    update(0);
    buffer.destroy();
    return maps;
  };
}
