// R3. Conservative shallow-water snapshot. Columns run downstream.
// Each cell stores h, hu, hv and accumulated boundary exchange in metres.
const steps = 160;
const bytes = 192 * 108 * 16;
const domain = /* wgsl */ `
fn cell(p: vec2i) -> i32 {return p.x + p.y*192;}
fn obstacle(p: vec2f) -> f32 {
 let bank = abs(p.y-54.-5.*sin(.052*p.x))-43.-3.*cos(.15*p.x);
 let a = length((p-vec2f(44.,44.))*vec2f(1.,.79))-11.;
 let b = length((p-vec2f(95.,73.))*vec2f(.81,1.))-13.;
 let c = length(p-vec2f(129.,34.))-9.;
 let d = length(p-vec2f(145.,44.))-5.;
 return max(bank,-min(min(a,b),min(c,d))+.7*sin(p.x*.57+p.y*.45));
}`;
const dynamics =
  domain +
  /* wgsl */ `
@group(0) @binding(0) var<storage,read> src: array<vec4f>;
@group(0) @binding(1) var<storage,read_write> dst: array<vec4f>;
const inlet = vec3f(.32,.32,0.);

@compute @workgroup_size(8,6)
fn initial(@builtin(global_invocation_id) id: vec3u) {
 let p = vec2i(id.xy);
 dst[cell(p)] = select(vec4f(inlet,0.),vec4f(0.),obstacle(vec2f(p)+.5)>=0.);
}

// Rusanov flux across a face with outward unit normal n. Dry obstacle
// neighbours reflect normal momentum. Outflow uses a zero gradient.
fn flux(q: vec3f,n: vec2f) -> vec3f {
 return q*(dot(q.yz,n)/q.x)+vec3f(0.,4.905*q.x*q.x*n);
}
fn face(p: vec2i,q: vec3f,n: vec2f) -> vec3f {
 let at = p+vec2i(n);
 var other = q;
 if (at.x < 0) {
   other = inlet;
 } else if (at.x < 192) {
   other = src[cell(at)].xyz;
   if (other.x==0.) {other=vec3f(q.x,q.yz-2.*dot(q.yz,n)*n);}
 }
 let a = abs(dot(q.yz,n)/q.x)+sqrt(9.81*q.x);
 let b = abs(dot(other.yz,n)/other.x)+sqrt(9.81*other.x);
 return .5*(flux(q,n)+flux(other,n)-max(a,b)*(other-q));
}
@compute @workgroup_size(8,6)
fn advance(@builtin(global_invocation_id) id: vec3u) {
 let p=vec2i(id.xy);
 let v=src[cell(p)];
 if (v.x==0.) {dst[cell(p)]=v;return;}
 let left=face(p,v.xyz,vec2f(-1.,0.));
 let right=face(p,v.xyz,vec2f(1.,0.));
 let top=face(p,v.xyz,vec2f(0.,-1.));
 let bottom=face(p,v.xyz,vec2f(0.,1.));
 let net=select(0.,left.x,p.x==0)+select(0.,right.x,p.x==191);
 dst[cell(p)]=v-(.005/.075)*vec4f(left+right+top+bottom,net);
}`;

const graphics =
  domain +
  /* wgsl */ `
@group(0) @binding(0) var<storage,read> water: array<vec4f>;
@group(0) @binding(1) var<uniform> params: vec4f;
@vertex fn vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
 return vec4f(f32((i<<1u)&2u)*2.-1.,f32(i&2u)*2.-1.,0.,1.);
}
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
fn state(p:vec2i)->vec3f {
 return water[cell(clamp(p,vec2i(0),vec2i(191,107)))].xyz;
}
fn sampleWater(p:vec2f)->vec3f{
 let a=vec2i(floor(p-.5));
 let f=fract(p-.5);
 return mix(mix(state(a),state(a+vec2i(1,0)),f.x),mix(state(a+vec2i(0,1)),state(a+1),f.x),f.y);
}
fn segment(p:vec2f,a:vec2f,b:vec2f)->f32{
 let v=b-a;
 return length(p-a-v*clamp(dot(p-a,v)/max(.0001,dot(v,v)),0.,1.));
}
// Two alternating local translations avoid unbounded texture stretching.
fn streak(p:vec2f,v:vec2f,t:f32)->f32 {
 let q=p-v*(fract(t)-.5)*10.;
 return .5*noise(q)+.25*(noise(q+.9*v)+noise(q-.9*v));
}
@fragment fn pixel(@builtin(position) pos:vec4f)->@location(0) vec4f{
 let p=pos.xy/params.zw*vec2f(192.,108.);
 let field=params.y==2.;
 let wall=obstacle(p);
 let grain=noise(p*2.6);
 if(wall>=0.){
   if(field){return vec4f(.055,.065,.09,1.);}
   let light=clamp(.48+.26*(obstacle(p+vec2f(1.,1.))-wall)+.29*noise(p*.4)+.17*grain,0.,1.);
   let stone=mix(vec3f(.09,.12,.14),vec3f(.78,.7,.54),light);
   return vec4f(stone*(.52+.48*smoothstep(0.,4.,wall)),1.);
 }
 let q=select(sampleWater(p),vec3f(.32,.32,0.),params.y==0.);
 let v=q.yz/max(q.x,.01);
 if(field){
   let tint=mix(vec3f(.09,.29,.57),vec3f(.99,.56,.14),smoothstep(.22,.41,q.x));
   let local=fract(p/7.)*7.-3.5;
   let s=sampleWater(p-local);
   let axis=s.yz/max(.001,length(s.yz));
   let x=vec2f(dot(local,axis),dot(local,vec2f(-axis.y,axis.x)));
   let tip=vec2f(min(2.9,1.65*length(s.yz)/max(.01,s.x)),0.);
   let line=min(segment(x,-tip,tip),segment(vec2f(x.x,abs(x.y)),tip,tip+vec2f(-.86,.68)));
   return vec4f(mix(tint,vec3f(1.),select(0.,1.-smoothstep(.09,.26,line),tip.x>.3)),1.);
 }
 let t=params.x/.79;
 let flow=mix(streak(p,v,t),streak(p,v,t+.5),abs(2.*fract(t)-1.));
 let speed=length(v);
 let foam=smoothstep(.72,.96,flow+.15*grain+.25*smoothstep(1.,1.42,speed)+.22*exp(wall*.6));
 let base=mix(vec3f(.025,.14,.23),vec3f(.07,.63,.61),smoothstep(.45,1.6,speed));
 let river=base+.22*(flow-.45)+.09*noise(p*.21)+.13*exp(wall);
 return vec4f(mix(river,vec3f(.86,.98,1.),foam),1.);
}`;

export async function createFlow(device) {
  if (
    device.limits.maxStorageBufferBindingSize < bytes ||
    device.limits.maxBufferSize < bytes
  )
    throw Error("R3 grid exceeds buffer limits");
  const module = device.createShaderModule({ code: dynamics });

  const compute = (entryPoint) =>
    device.createComputePipelineAsync({
      layout: "auto",
      compute: { module, entryPoint },
    });
  const [init, update] = await Promise.all([
    compute("initial"),
    compute("advance"),
  ]);
  const U = GPUBufferUsage;
  const buffers = [0, 1].map(() =>
    device.createBuffer({ size: bytes, usage: U.STORAGE | U.COPY_SRC }),
  );
  function group(pipeline, list, offset = 0) {
    return device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: list.map((buffer, i) => ({
        binding: i + offset,
        resource: { buffer },
      })),
    });
  }
  const pairs = [
    group(update, buffers),
    group(update, [buffers[1], buffers[0]]),
  ];
  const setup = device.createCommandEncoder();
  const pass = setup.beginComputePass();
  pass.setPipeline(init);
  pass.setBindGroup(0, group(init, [buffers[0]], 1));
  pass.dispatchWorkgroups(24, 18);
  pass.setPipeline(update);
  for (let i = 0; i < steps; i++) {
    pass.setBindGroup(0, pairs[i % 2]);
    pass.dispatchWorkgroups(24, 18);
  }
  pass.end();
  device.queue.submit([setup.finish()]);
  const final = buffers[steps % 2];
  return {
    final,
    group,
    destroy() {
      for (const b of buffers) b.destroy();
    },
  };
}

export async function create(device, format) {
  const display = device.createShaderModule({ code: graphics });
  const render = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: { module: display, entryPoint: "vertex" },
    fragment: { module: display, entryPoint: "pixel", targets: [{ format }] },
  });
  const flow = await createFlow(device);
  const { final, group } = flow;
  const U = GPUBufferUsage;
  const params = device.createBuffer({
    size: 16,
    usage: U.UNIFORM | U.COPY_DST,
  });
  const scene = group(render, [final, params]);
  return {
    async probe() {
      const read = device.createBuffer({
        size: bytes,
        usage: U.MAP_READ | U.COPY_DST,
      });
      try {
        const enc = device.createCommandEncoder();
        enc.copyBufferToBuffer(final, 0, read, 0, bytes);
        device.queue.submit([enc.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const data = new Float32Array(read.getMappedRange());
        let dry = 0,
          minDepth = Infinity,
          maxDepth = 0,
          maxSpeed = 0,
          change = 0,
          exchange = 0;
        for (let i = 0; i < data.length; i += 4) {
          const h = data[i],
            speed = Math.hypot(data[i + 1], data[i + 2]);
          if (!Number.isFinite(h + speed + data[i + 3]) || h < 0)
            throw Error("Invalid shallow water state");
          if (!h) {
            if (speed) throw Error("Dry cell carries momentum");
            dry++;
            continue;
          }
          minDepth = Math.min(minDepth, h);
          maxDepth = Math.max(maxDepth, h);
          maxSpeed = Math.max(maxSpeed, speed / h);
          change += h - 0.32;
          exchange += data[i + 3];
        }
        const residualM3 = (change - exchange) * 0.075 ** 2;
        if (!dry || maxSpeed < 1 || Math.abs(residualM3) > 0.001)
          throw Error("Unexpected shallow water balance");
        return {
          steps,
          dry,
          minDepth,
          maxDepth,
          maxSpeed,
          residualM3,
          outletMin: Math.min(
            ...Array.from(
              { length: 108 },
              (_, i) => data[4 * (i * 192 + 191) + 1] || Infinity,
            ),
          ),
          outletMax: Math.max(
            ...Array.from(
              { length: 108 },
              (_, i) => data[4 * (i * 192 + 191) + 1],
            ),
          ),
          netInflowM3: exchange * 0.075 ** 2,
        };
      } finally {
        read.destroy();
      }
    },
    frame(encoder, view, time, mode, width, height) {
      device.queue.writeBuffer(
        params,
        0,
        new Float32Array([time, mode, width, height]),
      );
      const draw = encoder.beginRenderPass({
        colorAttachments: [{ view, loadOp: "clear", storeOp: "store" }],
      });
      draw.setPipeline(render);
      draw.setBindGroup(0, scene);
      draw.draw(3);
      draw.end();
    },
    destroy() {
      params.destroy();
      flow.destroy();
    },
  };
}
