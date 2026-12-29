// Light-space coordinates in [-2,2]^3. Light comes from positive Z.
// Four bilinear taps per particle. Fixed-point splats make reduction order
// irrelevant, with 750000 * 4096 < 2^32 even if all samples coincide.
const source = `
@group(0) @binding(0) var<storage, read> points: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> grid: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> gain: array<f32>;
const side=96u;
const layers=64u;
const plane=side*side;
fn taps(p:vec4f,deposit:bool) -> f32 {
  if(!(all(abs(p.xyz)<=vec3f(2)) && p.w>0.0)){return 1.;}
  let uv=(p.xy+2.)*23.5;
  let xy=vec2u(uv);
  let z=min(63u,u32((2.-p.z)*16.));
  let start=xy.x+side*xy.y+plane*z;
  let f=fract(uv);
  let weights=vec4f(1.-f.x,f.x,1.-f.x,f.x)*vec4f(1.-f.y,1.-f.y,f.y,f.y);
  let offsets=vec4u(0,1,side,side+1u);
  let diameter=p.w*23.5;
  let area=min(1.,.785398163*diameter*diameter);
  var tau=0.;
  for(var k=0u;k<4u;k++){
    let cell=start+offsets[k];
    if(deposit){
      atomicAdd(&grid[cell],u32(round(4096.*area*weights[k])));
    }else{
      tau+=weights[k]*f32(atomicLoad(&grid[cell]))/4096.;
    }
  }
  return exp(-tau);
}
@compute @workgroup_size(128) fn splat(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x<arrayLength(&points)){_=taps(points[gid.x],true);}
}
// Exclusive prefix: samples in one layer never shadow each other.
@compute @workgroup_size(128) fn scan(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x>=plane){return;}
  var sum=0u;
  for(var z=0u;z<layers;z++){
    let slot=gid.x+z*plane;
    let increment=atomicLoad(&grid[slot]);
    atomicStore(&grid[slot],sum);
    sum+=increment;
  }
}
@compute @workgroup_size(128) fn gather(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x<arrayLength(&points)){gain[gid.x]=taps(points[gid.x],false);}
}`;

export function projection(device, points) {
  const count = points.size / 16;
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 750000 ||
    !(points.usage & GPUBufferUsage.STORAGE)
  )
    throw RangeError(
      "Expected 1..750000 light-space vec4 particles in a storage buffer",
    );
  const buffer = (size) =>
    device.createBuffer({
      size,
      usage:
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.COPY_SRC |
        GPUBufferUsage.COPY_DST,
    });
  const grid = buffer(96 * 96 * 64 * 4),
    gain = buffer(count * 4);
  const module = device.createShaderModule({ code: source });
  const layout = device.createBindGroupLayout({
    entries: [0, 1, 2].map((binding) => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type: binding ? "storage" : "read-only-storage" },
    })),
  });
  const group = device.createBindGroup({
    layout,
    entries: [points, grid, gain].map((buffer, binding) => ({
      binding,
      resource: { buffer },
    })),
  });
  const shared = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const pipelines = ["splat", "scan", "gather"].map((entryPoint) =>
    device.createComputePipeline({
      layout: shared,
      compute: { module, entryPoint },
    }),
  );
  return {
    gain,
    bytes: grid.size + gain.size,
    encode(encoder) {
      encoder.clearBuffer(grid);
      const pass = encoder.beginComputePass();
      pass.setBindGroup(0, group);
      pipelines.forEach((pipeline, i) => {
        pass.setPipeline(pipeline);
        pass.dispatchWorkgroups(Math.ceil((i === 1 ? 96 * 96 : count) / 128));
      });
      pass.end();
    },
    destroy() {
      grid.destroy();
      gain.destroy();
    },
  };
}
