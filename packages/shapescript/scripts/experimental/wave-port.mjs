// Fixed step, two age bands and stamp profile match waveGpu.ts. Work never
// depends on the number of frames between poses, only on the simulated time.
import { waveGrid, waveInputs } from "../../src/shapescript/waveGpu";
import { StorageTexture, HalfFloatType, LinearFilter } from "three/webgpu";
import {
  uniform,
  texture,
  dot,
  vec2,
  fwidth,
  max,
  inverseSqrt,
} from "three/tsl";

const code = `
struct Tick { size:vec2f, weights:vec2f, drag:f32, reset:f32, roll:f32, count:f32, hits:array<vec4f,16> }
@group(0) @binding(0) var prev:texture_2d<f32>;
@group(0) @binding(1) var dest:texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var<uniform> tick:Tick;
fn heightAt(p:vec2i)->vec2f{
 return textureLoad(prev,clamp(p,vec2i(0),vec2i(textureDimensions(prev))-1),0).rb;
}
@compute @workgroup_size(8,8)
fn wave(@builtin(global_invocation_id) id:vec3u){
 let size=textureDimensions(dest);
 if(any(id.xy>=size)){return;}
 let p=vec2i(id.xy);
 var state=vec4f(0.);
 if(tick.reset<1.){
  state=textureLoad(prev,p,0);
  if(tick.reset==0.){
   let x=vec2i(1,0);
   let y=vec2i(0,1);
   let xx=heightAt(p-x)+heightAt(p+x)-2.*state.rb;
   let yy=heightAt(p-y)+heightAt(p+y)-2.*state.rb;
   let v=tick.drag*state.ga+(.5+.5*tick.drag)*(tick.weights.x*xx+tick.weights.y*yy);
   state+=vec4f(v.x,0.,v.y,0.);
   state.g=v.x;state.a=v.y;
   if(tick.roll>0.){state=vec4f(0.,0.,state.rg);}
  }
 }
 let at=((vec2f(p)+.5)/vec2f(size)-.5)*tick.size;
 for(var i=0;i<i32(tick.count);i++){
  let hit=tick.hits[i];
  let q=(at-hit.xy)/hit.z;
  let d=dot(q,q);
  state.r-=hit.w*(1.-d)*exp(-d);
 }
 textureStore(dest,p,clamp(state,vec4f(-2.),vec4f(2.)));
}`;

export function waveField(renderer, from) {
  const options = waveInputs.get(from.waveMap);
  const extent = from.waveExtent.value;
  const { x: w, y: h } = extent;
  const { width, height, hz, weights } = waveGrid(w, h, options);
  const device = renderer.backend.device;
  const pipe = device.createComputePipeline({
    layout: "auto",
    compute: {
      module: device.createShaderModule({ code }),
      entryPoint: "wave",
    },
  });
  const maps = [0, 1].map(() => {
    const map = new StorageTexture(width, height);
    map.type = HalfFloatType;
    map.generateMipmaps = false;
    map.magFilter = map.minFilter = LinearFilter;
    renderer.initTexture(map);
    return map;
  });
  const views = maps.map((m) => renderer.backend.get(m).texture.createView());
  const block = 3 * hz,
    tick = (e) => Math.ceil(e.time * hz - 1e-7);
  const bands = uniform(from.waveMix.value);
  const minRadius = 1.25 * Math.max(w / width, h / height);
  let last = -1,
    index = 0,
    events,
    count;
  function seek(time) {
    const end = Math.floor(time * hz + 1e-7);
    if (options.events !== events || options.events.length !== count) {
      events = options.events;
      count = events.length;
      last = -1;
    }
    if (end === last) return;
    const start = Math.max(0, Math.floor(end / block) * block - block);
    let reset = last < start || last > end;
    let frame = reset ? start : last + 1;
    let i = events.findIndex((e) => tick(e) >= frame);
    if (i < 0) i = events.length;
    if (reset) {
      if (i === events.length || tick(events[i]) > end) {
        bands.value.set(0, 0);
        last = -1;
        return;
      }
      frame = tick(events[i]);
    }
    const encoder = device.createCommandEncoder();
    const ticks = [];
    for (; frame <= end; frame++) {
      let advance = true;
      do {
        const row = [
          w,
          h,
          weights.x,
          weights.y,
          options.damping ** (60 / hz),
          reset ? 1 : advance ? 0 : -1,
          Number(frame % block === 0),
          0,
        ];
        while (i < count && tick(events[i]) === frame && row[7] < 16) {
          const e = events[i++];
          row.push(
            e.x,
            e.z,
            Math.max(minRadius, e.radius),
            e.strength * Math.min(0.25, 0.65 * e.radius),
          );
          row[7]++;
        }
        ticks.push(row);
        advance = false;
        reset = false;
      } while (i < count && tick(events[i]) === frame);
    }
    // Bind offsets are aligned to 256 bytes. Keep a stable sampled texture
    // even when a seek spans an odd number of simulation passes.
    const data = new Float32Array(128 * ticks.length);
    ticks.forEach((row, j) => data.set(row, j * 128));
    const buffer = device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(buffer, 0, data);
    for (let j = 0; j < ticks.length; j++) {
      const group = device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: views[index] },
          { binding: 1, resource: views[1 - index] },
          { binding: 2, resource: { buffer, offset: j * 512, size: 288 } },
        ],
      });
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipe);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8));
      pass.end();
      index = 1 - index;
    }
    if (index) {
      encoder.copyTextureToTexture(
        { texture: renderer.backend.get(maps[1]).texture },
        { texture: renderer.backend.get(maps[0]).texture },
        [width, height],
      );
      index = 0;
    }
    device.queue.submit([encoder.finish()]);
    buffer.destroy();
    bands.value.set(1, Math.min(1, (block - (end % block)) / hz));
    last = end;
  }
  const uv = (p) => p.div(uniform(extent)).add(0.5);
  const sample = (p) => dot(texture(maps[0], p).level(0).rb, bands);
  const displacement = (p) => sample(uv(p));
  const gradient = (p) => {
    const at = uv(p),
      px = uniform(from.wavePixel.value);
    const diff = (d) => sample(at.add(d)).sub(sample(at.sub(d)));
    return vec2(diff(vec2(px.x, 0)), diff(vec2(0, px.y))).div(
      px.mul(uniform(extent)).mul(2),
    );
  };
  // Estimate compression of refracted sunlight at the bed, with centred
  // differences wide enough to cover both the grid and the pixel footprint.
  const focus = (ground, slope, travel) => {
    const center = ground.sub(slope.mul(travel)).toVar();
    const span = max(
      uniform(from.wavePixel.value).mul(uniform(extent)).mul(2),
      fwidth(ground).mul(1.5),
    ).toVar();
    const dx = vec2(span.x, 0);
    const dz = vec2(0, span.y);
    const twice = displacement(center).mul(2).toVar();
    const pair = (d) =>
      displacement(center.add(d)).add(displacement(center.sub(d)));
    const xx = pair(dx).sub(twice).div(span.x.mul(span.x));
    const zz = pair(dz).sub(twice).div(span.y.mul(span.y));
    const xz = pair(dx.add(dz))
      .sub(pair(dx.sub(dz)))
      .div(span.x.mul(span.y).mul(4))
      .toVar();
    const area = xx
      .mul(travel)
      .add(1)
      .mul(zz.mul(travel).add(1))
      .sub(travel.mul(travel).mul(xz).mul(xz))
      .toVar();
    return max(-0.5, inverseSqrt(area.mul(area).mul(0.87).add(0.13)).sub(1));
  };
  return {
    focus,
    seek,
    displacement,
    gradient,
    dispose() {
      maps.forEach((m) => m.dispose());
    },
  };
}
