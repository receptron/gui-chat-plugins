// Rotate world points into a fixed light-space box. The shortest rotation
// from +Z has a unique basis except at -Z. Choose a half-turn around Y there.
function lightBasis(direction) {
  if (direction?.length !== 3 || !Array.from(direction).every(Number.isFinite))
    throw RangeError("Expected a finite direction toward the light");
  const scale = Math.max(...Array.from(direction, Math.abs));
  if (!scale) throw RangeError("Expected a nonzero light direction");
  const scaled = Array.from(direction, (v) => v / scale);
  const len = Math.hypot(...scaled);
  const [x, y, z] = scaled.map((v) => v / len);
  const h = Math.hypot(x, y);
  const a = h ? x / h : 1,
    b = h ? y / h : 0;
  const xy = (z - 1) * a * b;
  return new Float32Array([
    1 + (z - 1) * a * a,
    xy,
    -x,
    0,
    xy,
    1 + (z - 1) * b * b,
    -y,
    0,
    x,
    y,
    z,
    0,
  ]);
}
// Four bilinear taps per particle. Fixed-point splats make reduction order
// irrelevant, with 750000 * 4096 < 2^32 even if all samples coincide.
const source = `
@group(0) @binding(0) var<storage, read> points: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> grid: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> gain: array<f32>;
@group(0) @binding(3) var<uniform> basis:mat3x3f;
const side=96u;
const layers=64u;
const plane=side*side;
fn taps(point:vec4f,deposit:bool) -> f32 {
  let p=vec4f(point.xyz*basis,point.w);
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
      "Expected 1..750000 world-space vec4 particles in a storage buffer",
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
  const light = device.createBuffer({
    size: 48,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const setLight = (direction) =>
    device.queue.writeBuffer(light, 0, lightBasis(direction));
  setLight([0, 0, 1]);
  const module = device.createShaderModule({ code: source });
  const layout = device.createBindGroupLayout({
    entries: [0, 1, 2, 3].map((binding) => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer: {
        type:
          binding === 3 ? "uniform" : binding ? "storage" : "read-only-storage",
      },
    })),
  });
  const group = device.createBindGroup({
    layout,
    entries: [points, grid, gain, light].map((buffer, binding) => ({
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
    setLight,
    bytes: grid.size + gain.size + light.size,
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
      light.destroy();
    },
  };
}
