// R4. Frontal section through the plunge pool. The curtain and particle
// origins use the same interpolated sample of the final R3 column.
import { createFlow } from "./stream.mjs";

const shader = /* wgsl */ `
@group(0) @binding(0) var<storage,read> river: array<vec4f>;
@group(0) @binding(1) var<uniform> params: vec4f;
fn hash(p:vec2f)->f32{
 var v=fract(p.xyx*vec3f(.1031,.103,.0973));
 v+=dot(v,v.yzx+33.33);
 return fract((v.x+v.y)*v.z);
}
fn noise(p:vec2f)->f32{
 let a=floor(p);
 let u=smoothstep(vec2f(0.),vec2f(1.),fract(p));
 return mix(mix(hash(a),hash(a+vec2f(1.,0.)),u.x),mix(hash(a+vec2f(0.,1.)),hash(a+1.),u.x),u.y);
}
struct Jet { crest:f32, impact:f32, flux:f32 }
fn outlet(x:f32)->Jet{
 let s=clamp((x-.1)*135.-.5,0.,106.999);
 let i=192*i32(s)+191;
 var q=mix(river[i].xy,river[i+192].xy,fract(s));
 if(params.y==0.){q=vec2f(select(0.,.32,x>.19 && x<.81));}
 let speed=q.y/max(.001,q.x);
 return Jet(.164-.16*q.x,.592+.066*speed,max(0.,q.y/.32));
}
@vertex fn vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
 return vec4f(f32((i<<1u)&2u)*2.-1.,f32(i&2u)*2.-1.,0.,1.);
}
@fragment fn pixel(@builtin(position) pos:vec4f)->@location(0) vec4f{
 let p=pos.xy/params.zw;
 let x=p.x;
 let t=params.x;
 let jet=outlet(x);
 let y=p.y-jet.impact;
 let f=jet.flux;
 let fall=(p.y-jet.crest)/(jet.impact-jet.crest);
 let wet=smoothstep(.01,.19,f);
 let rough=noise(p*87.)+.42*noise(p*213.);
 let rock=noise(vec2f(x*38.,p.y*8.))+.24*rough;
 let layers=noise(vec2f(x*11.,p.y*32.+.6*rock));
 let moss=smoothstep(.58,.76,rock*.46+layers*.54);
 let wall=mix(vec3f(.075,.115,.16),vec3f(.38,.36,.30),rock*layers)+moss*vec3f(.09,.21,.025);
 let sky=mix(vec3f(.32,.69,.81),vec3f(1.,.88,.62),p.y*5.);
 let ridge=.13-.45*abs(x-.5)+.062*noise(vec2f(21.*x,0.))+.018*rough;
 var color=mix(sky,wall,smoothstep(ridge,ridge+.005,p.y));
 let a=sqrt(max(0.,fall));
 let fine=noise(vec2f(x*325.,a*8.-t*9.));
 let strand=noise(vec2f(x*54.,a*3.-t*3.));
 let band=noise(vec2f(x*31.,0.));
 let volume=clamp(.6*f+.35*strand+.38*band-.22*a,0.,1.);
 let water=mix(vec3f(.04,.34,.45),vec3f(.61,.94,.96),volume);
 let spray=smoothstep(.55,.99,fine*.48+strand*.4+band*.25+.11*a);
 let curtain=mix(water,vec3f(1.),spray);
 let foam=noise(vec2f(x*48.,y*40.-t*3.))+.42*noise(p*160.+t);
 let line=y+.018*(foam-.7);
 let plume=noise(vec2f(x*53.,y*12.-t*2.));
 let pool=mix(vec3f(.03,.49,.54),vec3f(.01,.08,.16),smoothstep(-.05,.34,y));
 let bubbles=wet*exp(-max(y,0.)*12./max(.25,f))*(.44+.46*plume);
 let submerged=pool+vec3f(.54,.74,.74)*bubbles+.08*strand;
 color=mix(color,curtain,wet*smoothstep(-.01,.004,fall)*(.6+.4*volume));
 color=mix(color,submerged,smoothstep(-.004,.004,line));
 let froth=exp(-abs(line)*32.)*(.25+wet*(.28+foam));
 color=mix(color,vec3f(.93,1.,1.),min(1.,froth));
 color+=.18*exp(-abs(y)*7.)*wet;
 if(params.y==2.){
   color=vec3f(.03,.075,.12);
   let heat=mix(vec3f(.11,.37,.74),vec3f(1.,.58,.1),smoothstep(.69,1.16,f));
   if(fall>=0. && fall<=1.){color+=heat*wet*(.58+.32*step(.82,fract(a*7.-t*7.)));}
   color+=wet*(1.-smoothstep(.001,.006,min(abs(y),abs(p.y-jet.crest))));
 }
 return vec4f(color*(1.-.38*abs(x-.5)),1.);
}

struct Particle { @builtin(position) pos:vec4f,@location(0) corner:vec2f,@location(1) alpha:f32,@location(2) bubble:f32 }
@vertex fn emit(@builtin(vertex_index) i:u32,@builtin(instance_index) id:u32)->Particle {
 let seed=vec2f(f32(id),847.);
 let x=.1+.8*hash(seed);
 let jet=outlet(x);
 let bubble=id%3u!=0u;
 let h=hash(seed+3.);
 let age=fract(params.x*(.67+h)+hash(seed+1.));
 let drift=(hash(seed+2.)-.5)*.13;
 let speed=clamp(jet.flux,0.,1.25);
 let arc=age*(1.-age)*speed*(.1+.42*h);
 let y=select(-arc,arc*2.1,bubble);
 let center=vec2f(x+drift*age,jet.impact+y);
 let corner=array<vec2f,6>(vec2f(-1.,-1.),vec2f(1.,-1.),vec2f(-1.,1.),vec2f(-1.,1.),vec2f(1.,-1.),vec2f(1.,1.))[i%6u];
 let r=.7+3.7*hash(seed+4.)*h;
 let uv=center+corner*r/params.zw;
 return Particle(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),corner,speed*(1.-age),select(0.,1.,bubble));
}
@fragment fn spark(input:Particle)->@location(0) vec4f{
 let r=length(input.corner);
 let mask=(1.-smoothstep(.72,1.,r))*mix(1.,.13+.78*smoothstep(.43,.73,r),input.bubble);
 return vec4f(.89,.99,1.,min(1.,input.alpha*mask));
}`;

export async function create(device, format) {
  const module = device.createShaderModule({ code: shader });
  const blend = {
    operation: "add",
    srcFactor: "src-alpha",
    dstFactor: "one-minus-src-alpha",
  };
  const pipeline = (vertex, fragment, overlay) =>
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module, entryPoint: vertex },
      fragment: {
        module,
        entryPoint: fragment,
        targets: [
          {
            format,
            blend: overlay
              ? { color: blend, alpha: { srcFactor: "zero", dstFactor: "one" } }
              : undefined,
          },
        ],
      },
    });
  const [main, spray] = await Promise.all([
    pipeline("vertex", "pixel", false),
    pipeline("emit", "spark", true),
  ]);
  const flow = await createFlow(device);
  const params = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const scene = flow.group(main, [flow.final, params]);
  const particles = flow.group(spray, [flow.final, params]);
  return {
    frame(encoder, view, time, mode, width, height) {
      device.queue.writeBuffer(
        params,
        0,
        new Float32Array([time, mode, width, height]),
      );
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view, loadOp: "clear", storeOp: "store" }],
      });
      pass.setPipeline(main);
      pass.setBindGroup(0, scene);
      pass.draw(3);
      pass.setPipeline(spray);
      pass.setBindGroup(0, particles);
      pass.draw(6, 4096);
      pass.end();
    },
    destroy() {
      params.destroy();
      flow.destroy();
    },
  };
}
