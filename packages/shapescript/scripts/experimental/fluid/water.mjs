import { moversOf, motionAt, movingUniform } from "./movers.mjs";
import { obstaclesOf } from "./fluid.mjs";

// Linear shallow water. One sample per grid node in the XZ plane.
// Solid neighbours mirror the central height (zero normal flux).
export function waterOptions({
  obstacles = [],
  movers = [],
  drops = movers?.length ? [] : [[0, -0.26, 0, 0.045]],
  ...other
}) {
  if (Object.keys(other).length)
    throw RangeError("Water accepts only drops, movers and obstacles");
  obstaclesOf(obstacles);
  moversOf(movers);
  if (
    !Array.isArray(drops) ||
    (!drops.length && !movers.length) ||
    drops.length > 32
  )
    throw RangeError("Expected 1..32 drops");
  for (const drop of drops) {
    if (
      !Array.isArray(drop) ||
      drop.length !== 4 ||
      !Array.from(drop).every(Number.isFinite) ||
      drop[0] < 0 ||
      drop[0] >= 10 ||
      Math.abs(drop[1]) > 0.5 ||
      Math.abs(drop[2]) > 0.5 ||
      Math.abs(drop[3]) > 0.08
    )
      throw RangeError(
        "Expected drop [seconds,x,z,height], time 0..<10, x,z in ±.5 and height in ±.08",
      );
  }
  return { obstacles, drops, movers };
}

export async function bakeWater(device, frames, n, options, api) {
  if (
    ![32, 48, 64].includes(n) ||
    !Number.isInteger(frames) ||
    frames < 2 ||
    frames > 300 ||
    n * n * frames > 800000
  )
    throw RangeError(
      "Water requires 2..300 frames, grid 32/48/64 and at most 800000 vertex samples",
    );
  const { obstacles, drops, movers } = waterOptions(options);
  const mask = new Uint32Array(n * n),
    indices = [],
    plane = [];
  for (let i = 0; i < n * n; i++) {
    const x = (i % n) / (n - 1) - 0.5,
      z = Math.floor(i / n) / (n - 1) - 0.5;
    plane.push(+x.toFixed(5), 0, +z.toFixed(5));
    mask[i] = Number(
      obstacles.some(([a, b, c, w, h, d]) =>
        h === undefined
          ? Math.hypot(x - a, b, z - c) <= w
          : Math.abs(x - a) <= w / 2 &&
            Math.abs(b) <= h / 2 &&
            Math.abs(z - c) <= d / 2,
      ),
    );
  }
  for (let i = 0; i < n * n - n; i++) {
    if (i % n === n - 1) continue;
    const a = i + n;
    if (!mask[i] && !mask[a] && !mask[i + 1]) indices.push(i, a, i + 1);
    if (!mask[i + 1] && !mask[a] && !mask[a + 1]) indices.push(i + 1, a, a + 1);
  }
  if (!indices.length) throw RangeError("All water covered by obstacles");
  for (const [time, x, z] of drops) {
    if (Math.round(time * 60) >= 2 * (frames - 1))
      throw RangeError("Drop outside sampled time");
    if (
      mask[
        Math.round((z + 0.5) * (n - 1)) * n + Math.round((x + 0.5) * (n - 1))
      ]
    )
      throw RangeError("Drop inside obstacle");
  }
  const pulses = drops
    .map(
      ([time, x, z, h]) => `if(step==${Math.round(time * 60)}u){
 let d=pos-vec2f(${x},${z});
 if(dot(d,d)<.0225 && clearPath(vec2f(p),d)){height+=${h}*exp(-dot(d,d)*800.);}
 }`,
    )
    .join("\n");
  const code = `
 @group(0) @binding(0) var<storage,read> inputField:array<vec2f>;
 @group(0) @binding(1) var<storage,read_write> outputField:array<vec2f>;
 @group(0) @binding(2) var<storage,read> wall:array<u32>;
 ${drops.length ? "@group(0) @binding(3) var<uniform> step:u32;" : ""}
 const side=${n};
 // Clip each impulse to its side of a thin baffle. The maximum radius
 // is .15 units, so twenty samples are less than half a cell apart.
 fn clearPath(node:vec2f,d:vec2f)->bool{
 for(var j=1;j<=20;j++){
 let uv=vec2i(round(node-d*f32(side-1)*(f32(j)/20.)));
 if(wall[uv.x+side*uv.y]!=0u){return false;}
 }
 return true;
 }
 ${movingUniform(movers, 4)}
 // Apply a submerged pressure footprint to the wave equation. Its
 // Laplacian redistributes height without adding water. The surface
 // remains continuous under the body for fixed-topology replay.
 fn head(p:vec2i)->f32 {
 var h=inputField[p.x+side*p.y].x;
 ${
   movers.length
     ? `let point=vec2f(p)/f32(side-1)-.5;
 for(var j=0;j<${movers.length};j++){
 let b=bodies[j];
 let q=(point-b.center.xz)/b.radius;
 let wet=clamp(.5-.5*b.center.y/b.radius,0.,1.);
 let impact=clamp(-b.velocity.y,0.,1.5)*wet*(1.-wet);
 let depth=wet*exp(min(0.,1.+b.center.y/b.radius));
 h+=b.radius*(.52*depth+1.35*impact)*exp(-1.8*dot(q,q));
 }`
     : ""
 }
 return h;
 }
 fn sampleHeight(p:vec2i,h:f32)->f32{
 if(any(p<vec2i(0))||any(p>=vec2i(side))){return h;}
 let i=p.x+side*p.y;
 return select(head(p),h,wall[i]!=0u);
 }
 @compute @workgroup_size(8,8) fn wave(@builtin(global_invocation_id) id:vec3u){
 let i=id.x+id.y*side;
 if(wall[i]!=0u){outputField[i]=vec2f(0.);return;}
 let p=vec2i(id.xy);
 let prev=inputField[i];
 let x=vec2i(1,0);let z=vec2i(0,1);
 let center=head(p);
 let curvature=sampleHeight(p+x,center)+sampleHeight(p-x,center)+sampleHeight(p+z,center)+sampleHeight(p-z,center)-4.*center;
 // c=.60 unit/s at 60 Hz. CFL <= .63 for the largest grid.
 let velocity=.989*prev.y+${((n - 1) * 0.01) ** 2}*curvature;
 let pos=vec2f(p)/f32(side-1)-.5;
 var height=prev.x+velocity;
 ${pulses}
 outputField[i]=vec2f(height,velocity);
 }`;
  const U = api.GPUBufferUsage,
    bytes = n * n * 8;
  const buffers = [];
  function make(size, usage) {
    const b = device.createBuffer({ size, usage });
    buffers.push(b);
    return b;
  }
  const mesh = {
    name: "Ripple",
    version: 1,
    indices,
    color: [0.023, 0.35, 0.43],
    frames: [],
  };
  let error;
  device.pushErrorScope("validation");
  try {
    const fields = [0, 1].map(() => make(bytes, U.STORAGE | U.COPY_SRC));
    const walls = make(mask.byteLength, U.STORAGE | U.COPY_DST);
    device.queue.writeBuffer(walls, 0, mask);
    const tick = drops.length ? make(4, U.UNIFORM | U.COPY_DST) : null;
    const moving = movers.length
      ? make(movers.length * 32, U.UNIFORM | U.COPY_DST)
      : null;
    const copy = make(bytes, U.MAP_READ | U.COPY_DST);
    const pipeline = await device.createComputePipelineAsync({
      layout: "auto",
      compute: {
        module: device.createShaderModule({ code }),
        entryPoint: "wave",
      },
    });
    const groups = fields.map((field, j) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [field, fields[1 - j], walls, tick, moving].flatMap(
          (buffer, binding) =>
            buffer
              ? {
                  binding,
                  resource: { buffer },
                }
              : [],
        ),
      }),
    );
    mesh.frames.push({ time: 0, positions: plane });
    for (let step = 0; step < 2 * (frames - 1); step++) {
      if (moving) device.queue.writeBuffer(moving, 0, motionAt(movers, step));
      if (tick) device.queue.writeBuffer(tick, 0, new Uint32Array([step]));
      const cmd = device.createCommandEncoder(),
        pass = cmd.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, groups[step % 2]);
      pass.dispatchWorkgroups(n / 8, n / 8);
      pass.end();
      if (step % 2) cmd.copyBufferToBuffer(fields[0], 0, copy, 0, bytes);
      device.queue.submit([cmd.finish()]);
      if (step % 2) {
        await copy.mapAsync(api.GPUMapMode.READ);
        const f = new Float32Array(copy.getMappedRange()),
          positions = plane.slice();
        for (let i = 0; i < n * n; i++)
          positions[3 * i + 1] = +f[2 * i].toFixed(6);
        copy.unmap();
        mesh.frames.push({ time: (step + 1) / 60, positions });
      }
    }
  } finally {
    buffers.forEach((b) => b.destroy());
    error = await device.popErrorScope();
  }
  if (error) throw error;
  return mesh;
}
