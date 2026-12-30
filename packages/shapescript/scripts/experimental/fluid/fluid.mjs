import { moversOf, motionAt, movingUniform } from "./movers.mjs";
// 2D smoke study. One vec4 per cell = right/down velocity and two dyes.
// Distances in cells, velocity in cells per tick. Only state persists.
export const hz = 60;
export const duration = 10;
const wgsl = `
@group(0) @binding(0) var<storage,read> state:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> moved:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> div:array<f32>;
@group(0) @binding(3) var<storage,read> pressure:array<f32>;
@group(0) @binding(4) var<storage,read_write> result:array<f32>;
@group(0) @binding(5) var<storage,read_write> projected:array<vec4f>;
@group(0) @binding(6) var<uniform> tick:u32;
const X=vec2i(1,0);
const Y=vec2i(0,1);
fn index(p:vec2i)->u32 {
 let q=clamp(p,vec2i(0),dims-1);
 return u32(q.x+q.y*dims.x);
}
fn local(p:vec2i)->vec2f {
 return (vec2f(p)+.5-.5*vec2f(dims))/f32(dims.y);
}
fn solid(p:vec2i)->bool {
 return any(p<vec2i(0)) || any(p>=dims) || length(local(p))<.143;
}
fn walls(p:vec2i,v:vec2f)->vec2f {
 return select(v,vec2f(0),vec2<bool>(solid(p+X),solid(p+Y)));
}
fn sampleCell(p:vec2i)->vec4f {
 return select(state[index(p)],vec4f(0),solid(p));
}
@compute @workgroup_size(8,8) fn advect(@builtin(global_invocation_id) gid:vec3u) {
 let p=vec2i(gid.xy);let i=index(p);
 if(solid(p)){ moved[i]=vec4f(0);return; }
 let a=vec2f(p)-state[i].xy;
 let q=vec2i(floor(a));let t=fract(a);
 // Bilinear backtrace and dissipation.
 let old=mix(mix(sampleCell(q),sampleCell(q+X),t.x),
             mix(sampleCell(q+Y),sampleCell(q+X+Y),t.x),t.y);
 let uv=local(p);
 let sec=f32(tick)/60.;
 let side=select(-1.,1.,uv.x>0.);
 let d=uv-vec2f(.71*side,.14*sin(3.8*sec+side)+.035*cos(8.*sec));
 let jet=exp(-dot(d,d)*510.);
 let dyes=old.zw*.991+jet*select(vec2f(.43,0),vec2f(0,.43),side>0.);
 let flow=vec2f(-side*1.9,.36*cos(4.1*sec+side));
 let v=mix(old.xy*.997,flow*f32(dims.y)/144.,jet);
 moved[i]=vec4f(walls(p,v),min(dyes,vec2f(4)));
}
fn divergence(p:vec2i)->f32 {
 let v=moved[index(p)].xy;
 return v.x+v.y-select(moved[index(p-X)].x,0.,p.x==0)-select(moved[index(p-Y)].y,0.,p.y==0);
}
@compute @workgroup_size(8,8) fn measure(@builtin(global_invocation_id) gid:vec3u) {
 let p=vec2i(gid.xy);
 div[index(p)]=select(divergence(p),0.,solid(p));
}
fn neighbor(p:vec2i,c:f32)->f32 {return select(pressure[index(p)],c,solid(p));}
@compute @workgroup_size(8,8) fn jacobi(@builtin(global_invocation_id) gid:vec3u) {
 let p=vec2i(gid.xy);let i=index(p);let c=pressure[i];
 result[i]=(neighbor(p-X,c)+neighbor(p+X,c)+neighbor(p-Y,c)+neighbor(p+Y,c)-div[i])*.25;
}
@compute @workgroup_size(8,8) fn project(@builtin(global_invocation_id) gid:vec3u) {
 let p=vec2i(gid.xy);let i=index(p);
 let grad=vec2f(pressure[index(p+X)],pressure[index(p+Y)])-pressure[i];
 projected[i]=select(vec4f(walls(p,moved[i].xy-grad),moved[i].zw),vec4f(0),solid(p));
}
`;
export function createFluid(device, height = 144) {
  if (!Number.isInteger(height) || height < 72 || height > 288 || height % 72)
    throw RangeError("height must be 72, 144, 216 or 288");
  const width = (height * 16) / 9;
  return solver(
    device,
    width,
    height,
    1,
    `const dims=vec2i(${width},${height});\n` + wgsl,
  );
}

// Same storage, checkpoint and fixed-step rules in 2D and 3D.
function solver(
  device,
  width,
  height,
  depth,
  code,
  api = globalThis,
  iterations = 20,
  movers = [],
) {
  const U = api.GPUBufferUsage;
  const bytes = width * height * depth * 16;
  const buffers = [];
  function buffer(size = bytes, usage = U.STORAGE | U.COPY_SRC | U.COPY_DST) {
    const b = device.createBuffer({ size, usage });
    buffers.push(b);
    return b;
  }
  const state = buffer(),
    moved = buffer(),
    div = buffer(bytes / 4),
    p = buffer(bytes / 4),
    q = buffer(bytes / 4),
    tick = buffer(4, U.UNIFORM | U.COPY_DST);
  const moving = movers.length
    ? buffer(movers.length * 32, U.UNIFORM | U.COPY_DST)
    : null;
  const slots = Array.from({ length: 3 }, () => ({
    step: -1,
    data: buffer(bytes, U.COPY_DST | U.COPY_SRC),
  }));
  const module = device.createShaderModule({
    code,
  });
  function kernel(entryPoint, bindings) {
    const pipeline = device.createComputePipeline({
      layout: "auto",
      compute: { module, entryPoint },
    });
    if (moving) bindings[7] = moving;
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: Object.entries(bindings).map(([binding, b]) => ({
        binding: +binding,
        resource: { buffer: b },
      })),
    });
    return (pass) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      if (depth === 1) pass.dispatchWorkgroups(width / 8, height / 8);
      else pass.dispatchWorkgroups(width / 4, height / 4, depth / 4);
    };
  }
  const advect = kernel("advect", { 0: state, 1: moved, 6: tick });
  const measure = kernel("measure", { 1: moved, 2: div });
  const relax = kernel("jacobi", { 2: div, 3: p, 4: q }),
    back = kernel("jacobi", { 2: div, 3: q, 4: p });
  const project = kernel("project", { 1: moved, 3: p, 5: state });
  let step = 0;
  function advance() {
    if (moving) device.queue.writeBuffer(moving, 0, motionAt(movers, step));
    device.queue.writeBuffer(tick, 0, new Uint32Array([step]));
    const cmd = device.createCommandEncoder();
    cmd.clearBuffer(p);
    const pass = cmd.beginComputePass();
    advect(pass);
    measure(pass);
    for (let j = 0; j < iterations / 2; j++) {
      relax(pass);
      back(pass);
    }
    project(pass);
    pass.end();
    step++;
    if (step % hz === 0) {
      const slot = slots[(step / hz) % slots.length];
      cmd.copyBufferToBuffer(state, 0, slot.data, 0, bytes);
      slot.step = step;
    }
    device.queue.submit([cmd.finish()]);
  }
  function seek(target) {
    if (!Number.isInteger(target) || target < 0 || target > duration * hz)
      throw RangeError("step outside clip");
    const slot = slots
      .filter((s) => s.step > 0 && s.step <= target)
      .sort((a, b) => b.step - a.step)[0];
    if (step > target || (slot && slot.step > step)) {
      const cmd = device.createCommandEncoder();
      if (slot) cmd.copyBufferToBuffer(slot.data, 0, state, 0, bytes);
      else cmd.clearBuffer(state);
      step = slot?.step ?? 0;
      device.queue.submit([cmd.finish()]);
    }
    while (step < target) advance();
  }
  async function read(source = state) {
    const staging = device.createBuffer({
      size: bytes,
      usage: U.COPY_DST | U.MAP_READ,
    });
    try {
      const cmd = device.createCommandEncoder();
      cmd.copyBufferToBuffer(source, 0, staging, 0, bytes);
      device.queue.submit([cmd.finish()]);
      await staging.mapAsync(api.GPUMapMode.READ);
      return new Float32Array(staging.getMappedRange().slice(0));
    } finally {
      staging.destroy();
    }
  }
  return {
    width,
    height,
    state,
    depth,
    seek,
    read: () => read(),
    beforeProjection: () => read(moved),
    destroy: () => buffers.forEach((b) => b.destroy()),
  };
}

// Obstacles use centre coordinates and a radius or three full lengths.
// Bounds also limit the work done in each pressure iteration.
export function obstaclesOf(obstacles) {
  if (!Array.isArray(obstacles) || obstacles.length > 8)
    throw RangeError("Expected at most 8 obstacles");
  for (const a of obstacles) {
    if (
      !Array.isArray(a) ||
      ![4, 6].includes(a.length) ||
      !Array.from(a).every(Number.isFinite)
    )
      throw RangeError(
        "Expected obstacle [x,y,z,r] or [x,y,z,width,height,depth]",
      );
    for (let i = 0; i < 3; i++) {
      const half = a.length === 4 ? a[3] : a[3 + i] / 2;
      if (half < 0.02 || Math.abs(a[i]) + half > 0.5)
        throw RangeError(
          "Obstacle must fit inside the unit cube with radius or half lengths >= .02",
        );
    }
  }
  return obstacles;
}
export function plumeOptions(options = {}) {
  if (
    !options ||
    typeof options !== "object" ||
    Array.isArray(options) ||
    Object.keys(options).some(
      (k) =>
        ![
          "wind",
          "sphere",
          "obstacles",
          "movers",
          "medium",
          "iterations",
        ].includes(k),
    )
  )
    throw RangeError(
      "Expected wind, movers, sphere or obstacles, medium and iterations",
    );
  const { wind = [0, 0], sphere = [0, 0, 0, 0.13] } = options;
  const vector = (a, n) =>
    Array.isArray(a) && a.length === n && Array.from(a).every(Number.isFinite);
  if (!vector(wind, 2) || Math.hypot(...wind) > 1)
    throw RangeError("wind needs [x,z] of length at most 1");
  if (
    !vector(sphere, 4) ||
    sphere[3] < 0.04 ||
    sphere[3] > 0.25 ||
    sphere.slice(0, 3).some((v) => Math.abs(v) + sphere[3] > 0.5) ||
    sphere[1] - sphere[3] < -0.3
  )
    throw RangeError(
      "sphere needs [x,y,z,r] inside the unit cube, radius .04 to .25 and bottom at or above -.30",
    );
  const movers = moversOf(options.movers);
  const { medium = "smoke", iterations = 20, obstacles } = options;
  if (medium !== "smoke" && medium !== "fire")
    throw RangeError("Expected medium smoke, fire or water");
  if (
    !Number.isInteger(iterations) ||
    iterations < 2 ||
    iterations > 40 ||
    iterations % 2
  )
    throw RangeError("Expected even pressure iterations 2..40");
  if (obstacles !== undefined) {
    if (options.sphere !== undefined)
      throw RangeError("Use sphere or obstacles, not both");
    return {
      wind,
      movers,
      medium,
      iterations,
      obstacles: obstaclesOf(obstacles),
    };
  }
  if (movers.length && options.sphere === undefined)
    return { wind, movers, medium, iterations, obstacles: [] };
  return { wind, movers, sphere, medium, iterations };
}

// In 3D xyz store outgoing face velocities and w holds smoke density.
export function createPlume(device, size = 48, options, api) {
  const {
    wind: [wx, wz],
    sphere,
    obstacles,
    movers,
    iterations,
    medium,
  } = plumeOptions(options);
  const tests = (obstacles ?? [sphere]).map((a) => {
    const center = `(d - vec3f(${a.slice(0, 3).join(",")}))`;
    return a.length === 4
      ? `dot(${center},${center})<${a[3] * a[3]}`
      : `all(abs(${center})<vec3f(${a
          .slice(3)
          .map((v) => v / 2)
          .join(",")}))`;
  });
  const fire = medium === "fire";
  const drift = wx || wz ? ` + vec3f(${wx},0.,${wz})*.025` : "";
  if (![32, 48, 64].includes(size))
    throw RangeError("grid side must be 32, 48 or 64");
  return solver(
    device,
    size,
    size,
    size,
    `
const side=${size};
@group(0) @binding(0) var<storage,read> state:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> moved:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> div:array<f32>;
@group(0) @binding(3) var<storage,read> pressure:array<f32>;
@group(0) @binding(4) var<storage,read_write> result:array<f32>;
@group(0) @binding(5) var<storage,read_write> projected:array<vec4f>;
@group(0) @binding(6) var<uniform> tick:u32;
const X=vec3i(1,0,0);
const Y=vec3i(0,1,0);
const Z=vec3i(0,0,1);
fn index(p:vec3i)->u32 {
 let q=clamp(p,vec3i(0),vec3i(side-1));
 return u32(q.x+side*(q.y+side*q.z));
}
fn local(p:vec3i)->vec3f{return (vec3f(p)+.5)/f32(side)-.5;}
${movingUniform(movers, 7)}
fn bodyVelocity(d:vec3f)->vec4f {
 ${
   movers.length
     ? `for(var j=0;j<${movers.length};j++){
 let b=bodies[j];let q=d-b.center;
 if(dot(q,q)<b.radius*b.radius){return vec4f(b.velocity*(f32(side)/60.),1.);}
 }`
     : ""
 }
 return vec4f(0.);
}
fn solid(p:vec3i)->bool {
 let d=local(p);
 return any(p<vec3i(0)) || any(p>=vec3i(side)) || bodyVelocity(d).w>0. || ${tests.join(" || ") || "false"};
}
fn walls(p:vec3i,v:vec3f)->vec3f {
 return select(v,vec3f(bodyVelocity(local(p+X)).x,bodyVelocity(local(p+Y)).y,bodyVelocity(local(p+Z)).z),vec3<bool>(solid(p+X),solid(p+Y),solid(p+Z)));
}
fn slab(p:vec3i,t:vec2f)->vec4f{
 return mix(mix(state[index(p)],state[index(p+X)],t.x),
            mix(state[index(p+Y)],state[index(p+X+Y)],t.x),t.y);
}
@compute @workgroup_size(4,4,4) fn advect(@builtin(global_invocation_id) gid:vec3u){
 let p=vec3i(gid);
 let i=index(p);
 if(solid(p)){moved[i]=vec4f(bodyVelocity(local(p)).xyz,0.);return;}
 let a=vec3f(p)-state[i].xyz;
 let q=vec3i(floor(a));let t=fract(a);
 let old=mix(slab(q,t.xy),slab(q+Z,t.xy),t.z);
 let sec=f32(tick)/60.;
 let d=local(p);
 let r=d-vec3f(.072*sin(sec*3.),-.405,.062*cos(sec*3.));
 let jet=exp(-dot(r,r)*410.);
 // Fire uses w as heat with a pulsed source, radiative cooling and stronger buoyancy.
 ${
   fire
     ? `let burn=jet*(.79+.20*sin(17.*sec)+.14*cos(33.*sec+24.*d.z));
 let density=min(3.,old.w/(1.032+.012*old.w)+burn);`
     : `let density=min(3.,old.w*.989+jet*.7);`
 }
 let force=(vec3f(.019*sin(22.*d.y+sec*3.),${fire ? ".072" : ".025"},.018*cos(18.*d.x-sec*2.))${drift})*density;
 let scale=f32(side)/48.;
 let v=mix(old.xyz*.994+force*scale,vec3f(.16*cos(sec*4.),.91,.23*sin(sec*3.))*scale,jet);
 moved[i]=vec4f(walls(p,v),density);
}
@compute @workgroup_size(4,4,4) fn measure(@builtin(global_invocation_id) gid:vec3u){
 let p=vec3i(gid);let i=index(p);let v=moved[i].xyz;
 let d=v.x+v.y+v.z-select(moved[index(p-X)].x,0.,p.x==0)
  -select(moved[index(p-Y)].y,0.,p.y==0)-select(moved[index(p-Z)].z,0.,p.z==0);
 div[i]=select(d,0.,solid(p));
}
fn n(p:vec3i,c:f32)->f32{return select(pressure[index(p)],c,solid(p));}
@compute @workgroup_size(4,4,4) fn jacobi(@builtin(global_invocation_id) gid:vec3u){
 let p=vec3i(gid);let i=index(p);let c=pressure[i];
 result[i]=(n(p-X,c)+n(p+X,c)+n(p-Y,c)+n(p+Y,c)+n(p-Z,c)+n(p+Z,c)-div[i])/6.;
}
@compute @workgroup_size(4,4,4) fn project(@builtin(global_invocation_id) gid:vec3u){
 let p=vec3i(gid);let i=index(p);
 let grad=vec3f(pressure[index(p+X)],pressure[index(p+Y)],pressure[index(p+Z)])-pressure[i];
 projected[i]=select(vec4f(walls(p,moved[i].xyz-grad),moved[i].w),vec4f(bodyVelocity(local(p)).xyz,0.),solid(p));
}
`,
    api,
    iterations,
    movers,
  );
}
