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
  const U = GPUBufferUsage;
  const bytes = width * height * 16;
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
  const slots = Array.from({ length: 3 }, () => ({
    step: -1,
    data: buffer(bytes, U.COPY_DST | U.COPY_SRC),
  }));
  const module = device.createShaderModule({
    code: `const dims=vec2i(${width},${height});\n` + wgsl,
  });
  function kernel(entryPoint, bindings) {
    const pipeline = device.createComputePipeline({
      layout: "auto",
      compute: { module, entryPoint },
    });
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
      pass.dispatchWorkgroups(width / 8, height / 8);
    };
  }
  const advect = kernel("advect", { 0: state, 1: moved, 6: tick });
  const measure = kernel("measure", { 1: moved, 2: div });
  const relax = kernel("jacobi", { 2: div, 3: p, 4: q }),
    back = kernel("jacobi", { 2: div, 3: q, 4: p });
  const project = kernel("project", { 1: moved, 3: p, 5: state });
  let step = 0;
  function advance() {
    device.queue.writeBuffer(tick, 0, new Uint32Array([step]));
    const cmd = device.createCommandEncoder();
    cmd.clearBuffer(p);
    const pass = cmd.beginComputePass();
    advect(pass);
    measure(pass);
    for (let j = 0; j < 10; j++) {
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
      await staging.mapAsync(GPUMapMode.READ);
      return new Float32Array(staging.getMappedRange().slice(0));
    } finally {
      staging.destroy();
    }
  }
  return {
    width,
    height,
    state,
    seek,
    read: () => read(),
    beforeProjection: () => read(moved),
    destroy: () => buffers.forEach((b) => b.destroy()),
  };
}
