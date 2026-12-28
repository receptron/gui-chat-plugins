// R2. The screen looks obliquely down on a 3 x 2 metre patch. The shore
// masks the infinite-plane solution. No reflected waves or bottom friction.
const kernel = /* wgsl */ `
@group(0) @binding(0) var lut: texture_storage_2d<rgba16float, write>;

// J0 by power series near zero, then its large-argument expansion.
fn bessel(x: f32) -> f32 {
  if (x < 4.) {
    let z = -.25*x*x;
    var term = 1.;
    var sum = 1.;
    for (var n = 1.; n <= 9.; n += 1.) {
      term *= z/(n*n);
      sum += term;
    }
    return sum;
  }
  let a = x - .78539816;
  return sqrt(.63661977/x)*(cos(a)*(1.-.0703125/(x*x)) + sin(a)*.125/x);
}

// Axisymmetric impulse, Gaussian footprint. Sum a band of gravity waves
// with deep-water dispersion omega^2 = g*k. Store height and radial slope.
@compute @workgroup_size(8,8)
fn bake(@builtin(global_invocation_id) id: vec3u) {
  let r = 1.5*f32(id.x)/511.;
  let t = 3.*f32(id.y)/255.;
  var h = 0.;
  var slope = 0.;
  for (var i=0; i<96; i++) {
    let k = 2.*f32(i)+1.;
    let amplitude = -.000014*sqrt(k)*exp(-.00023*k*k)*sin(sqrt(9.81*k)*t);
    let lo = bessel(abs(r-.002)*k);
    let hi = bessel((r+.002)*k);
    h += amplitude*.5*(hi+lo);
    slope += amplitude*250.*(hi-lo);
  }
  let fade = exp(-.68*t)*(1.-smoothstep(2.,3.,t))*(1.-smoothstep(1.15,1.5,r));
  textureStore(lut,id.xy,vec4f(h,slope,0.,0.)*fade);
}`;

const waves = /* wgsl */ `
@group(0) @binding(0) var<uniform> params: vec4f;
@group(0) @binding(1) var<storage, read> events: array<vec4f>;
@group(0) @binding(2) var response: texture_2d<f32>;
@group(0) @binding(3) var linearSampler: sampler;
@group(0) @binding(4) var grid: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8,8)
fn simulate(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec2f(id.xy)+.5)/128.-vec2f(1.5,1.);
  var total = vec3f(0.);
  for (var i=0u; i<arrayLength(&events); i++) {
    let e = events[i];
    let t = params.x-e.z;
    if (t<0. || t>=3.) { continue; }
    let delta = p-e.xy;
    let radius = length(delta);
    if (radius>=1.5) { continue; }
    if (params.y==0.) {
      // impacts.ts ringShader at a resolved footprint, same event list.
      let extent = select(.35,.72,e.w>1.);
      let r = radius/extent;
      let age = t/1.2;
      let d = r-age;
      let env = exp(-58.*d*d)*smoothstep(0.,.06,age)*(1.-smoothstep(.15,1.,age))*(1.-smoothstep(.84,1.,r));
      let s = .32*.5*e.w*sin(49.*d)*env;
      total += vec3f(0.,delta/max(.02*extent,radius)*s);
    } else {
      let uv = (vec2f(radius/1.5,t/3.)*vec2f(511.,255.)+.5)/vec2f(512.,256.);
      let wave = textureSampleLevel(response,linearSampler,uv,0.).xy;
      total += e.w*vec3f(wave.x,wave.y*delta/max(.0001,radius));
    }
  }
  textureStore(grid,id.xy,vec4f(total,1.));
}`;

const shade = /* wgsl */ `
@group(0) @binding(0) var<uniform> params: vec4f;
@group(0) @binding(1) var grid: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;

@vertex fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i<<1u)&2u)*2.-1.,f32(i&2u)*2.-1.,0.,1.);
}
fn hash(p: vec2f) -> f32 {
  var q = fract(p.xyx*vec3f(.1031,.103,.0973));
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
fn noise(p: vec2f) -> f32 {
  let a = floor(p);
  let f = smoothstep(vec2f(0.),vec2f(1.),fract(p));
  return mix(mix(hash(a),hash(a+vec2f(1.,0.)),f.x),
    mix(hash(a+vec2f(0.,1.)),hash(a+1.),f.x),f.y);
}
fn detail(p: vec2f) -> f32 {
  return noise(p)*.6+noise(p*2.3)*.28+noise(p*6.)*.12;
}

@fragment fn pixel(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy/params.zw;
  let p = (uv-.5)*vec2f(3.,2.);
  let wave = textureSampleLevel(grid,linearSampler,uv,0.);
  if (params.y==2.) {
    let tint = select(vec3f(.12,.71,.96),vec3f(1.,.62,.23),wave.x>0.);
    let lines = max(vec2f(0.),1.-abs(fract(p*4.+.5)-.5)*65.);
    return vec4f(vec3f(.03,.08,.13)+tint*(1.-exp(-abs(wave.x)*6500.))+.08*max(lines.x,lines.y),1.);
  }
  let grain = hash(pos.xy);
  let edge = length(p*vec2f(.64,1.04))+.33*(detail(p*3.)-.45)+.08*noise(p*33.)-1.;
  let gravel = detail(p*45.)+.18*grain;
  let bed = mix(vec3f(.06,.085,.1),vec3f(.48,.39,.29),gravel*gravel);
  // Reflection of an evening sky and overhanging foliage.
  let q = p + wave.yz*vec2f(2.4,3.6);
  let sun = length((q-vec2f(.48,-.36))*vec2f(1.,.8));
  let branches = detail(q*2.6)+.21*detail(q*17.)+.31*abs(q.x)+.19*q.y;
  let sky = mix(vec3f(.92,.56,.37),vec3f(.19,.48,.58),smoothstep(-.95,.52,q.y));
  let leaves = vec3f(.028,.105,.135)+vec3f(.08,.14,.11)*noise(q*7.);
  let light = sky + vec3f(1.,.66,.25)*(.43*exp(-3.6*sun)+1.6*(1.-smoothstep(.099,.11,sun)));
  let reflection = mix(light,leaves,smoothstep(.78,.89,branches));
  let glint = clamp(dot(wave.yz,vec2f(4.,-10.)), -.24, .44);
  let surface = mix(reflection,bed,.15+.53*smoothstep(-.17,.02,edge))+glint*vec3f(1.,.94,.78);
  let bank = bed*(.6+.4*smoothstep(0.,.07,edge));
  let color = mix(surface,bank,smoothstep(-.003,.006,edge))+.26*exp(-abs(edge)*170.);
  return vec4f(color*(1.-.1*dot(p,p))+.015*(grain-.5),1.);
}`;

function strikes() {
  const entries = [];
  let seed = 847;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 60; i++) {
    const angle = 2 * Math.PI * random();
    const r = 0.78 * Math.sqrt(random());
    entries.push(
      1.44 * r * Math.cos(angle),
      r * Math.sin(angle),
      0.14 * i,
      0.4 + 0.56 * random(),
    );
  }
  for (const t of [0.65, 1.08, 3.8, 4.17, 7.2, 7.63])
    entries.push(0.08, 0.06, t, 4);
  return new Float32Array(entries);
}

export async function create(device, format) {
  if (device.limits.maxTextureDimension2D < 512)
    throw new Error("R2 needs 512px float textures");
  const module = (code) => device.createShaderModule({ code });
  const compute = (code, entryPoint) =>
    device.createComputePipelineAsync({
      layout: "auto",
      compute: { module: module(code), entryPoint },
    });
  const draw = module(shade);
  const [bake, simulate, render] = await Promise.all([
    compute(kernel, "bake"),
    compute(waves, "simulate"),
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module: draw, entryPoint: "vertex" },
      fragment: { module: draw, entryPoint: "pixel", targets: [{ format }] },
    }),
  ]);
  const texture = (width, height) =>
    device.createTexture({
      size: [width, height],
      format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  const lut = texture(512, 256);
  const grid = texture(384, 256);
  const sampler = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
  });
  const data = strikes();
  const events = device.createBuffer({
    size: data.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(events, 0, data);
  const params = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const group = (pipeline, ...resources) =>
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: resources.map((resource, binding) => ({ binding, resource })),
    });
  const setup = device.createCommandEncoder();
  const pass = setup.beginComputePass();
  pass.setPipeline(bake);
  pass.setBindGroup(0, group(bake, lut.createView()));
  pass.dispatchWorkgroups(64, 32);
  pass.end();
  device.queue.submit([setup.finish()]);
  const inputs = group(
    simulate,
    { buffer: params },
    { buffer: events },
    lut.createView(),
    sampler,
    grid.createView(),
  );
  const scene = group(render, { buffer: params }, grid.createView(), sampler);
  return {
    async probe(frame, read, delta) {
      frame(11.5, 1);
      const quiet = await read();
      frame(12, 1);
      const residual = delta(quiet, await read());
      if (residual !== 0) throw Error("Unsettled surface after the last event");
      return { residual };
    },
    frame(encoder, view, time, mode, width, height) {
      device.queue.writeBuffer(
        params,
        0,
        new Float32Array([time, mode, width, height]),
      );
      const update = encoder.beginComputePass();
      update.setPipeline(simulate);
      update.setBindGroup(0, inputs);
      update.dispatchWorkgroups(48, 32);
      update.end();
      const display = encoder.beginRenderPass({
        colorAttachments: [{ view, loadOp: "clear", storeOp: "store" }],
      });
      display.setPipeline(render);
      display.setBindGroup(0, scene);
      display.draw(3);
      display.end();
    },
    destroy() {
      for (const resource of [lut, grid, events, params]) resource.destroy();
    },
  };
}
