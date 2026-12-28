// An open-front diffuse light box. Geometry, lamp and albedos are immutable
// shader constants. Recreate the instance to change any of them.
const size = [64, 40, 48];
const code = /* wgsl */ `
@group(0) @binding(0) var baked: texture_storage_3d<rgba16float, write>;
@group(0) @binding(1) var volume: texture_3d<f32>;
@group(0) @binding(2) var linearClamp: sampler;
@group(0) @binding(3) var<uniform> params: vec4f;

const origin = vec3f(-4, 0, -3);
const extent = vec3f(8, 5, 6);
const white = vec3f(.83, .81, .77);
const lamp = vec3f(0, 4.98, .5);

struct Hit {
  t: f32,
  n: vec3f,
  color: vec3f,
}

fn box(o: vec3f, inv: vec3f, lo: vec3f, hi: vec3f, prev: Hit) -> Hit {
  let a = (lo-o)*inv;
  let b = (hi-o)*inv;
  let near = min(a,b);
  let far = max(a,b);
  let t = max(near.x,max(near.y,near.z));
  if t < prev.t && min(far.x,min(far.y,far.z)) > max(t,0.) {
    return Hit(t, -sign(inv)*step(vec3f(t),near), white);
  }
  return prev;
}

// Both viewer and probes intersect the same opaque solids. Negative entry
// distance for a positive exit means the probe lies inside a solid.
fn solids(o: vec3f, d: vec3f) -> Hit {
  let inv = 1./select(d,vec3f(1e-7),abs(d)<vec3f(1e-7));
  var h = Hit(100.,vec3f(0),vec3f(0));
  h = box(o,inv,vec3f(-2.6,0,-1.7),vec3f(-1.,2.6,-.1),h);
  h = box(o,inv,vec3f(.65,0,-2.95),vec3f(1.05,3.6,.85),h);
  h = box(o,inv,vec3f(1.75,0,.1),vec3f(3.25,1.15,1.6),h);
  let delta = o-vec3f(-.95,.93,1.22);
  let b = dot(delta,d);
  let disc = b*b-dot(delta,delta)+.93*.93;
  if disc > 0. {
    let r = sqrt(disc);
    let t = -b-r;
    if t<h.t && -b+r>0. { return Hit(t,(delta+d*t)/.93,white); }
  }
  return h;
}

fn trace(o: vec3f, d: vec3f) -> Hit {
  let h = solids(o,d);
  let far = (select(origin,origin+extent,d>=vec3f(0))-o)
            /select(d,vec3f(1e-7),abs(d)<vec3f(1e-7));
  let t = min(far.x,min(far.y,far.z));
  if h.t<t { return h; }
  let n = -sign(d)*step(far,vec3f(t));
  if n.z < -.5 { return Hit(100.,n,vec3f(0)); }
  var color = white;
  if n.x > .5 { color = vec3f(.94,.065,.024); }
  if n.x < -.5 { color = vec3f(.025,.62,.76); }
  return Hit(t,n,color);
}

fn direct(p: vec3f, n: vec3f, source: vec3f) -> f32 {
  let ray = source-p;
  let dist = length(ray);
  let d = ray/dist;
  let c = max(0.,dot(n,d))*max(0.,d.y);
  if c <= 0. || solids(p,d).t < dist { return 0.; }
  return 48.*c/(1.+dist*dist);
}

// Spherical mean of first-bounce diffuse radiance. Alpha stores nearby
// occlusion, with 1 for solid cells. The front aperture admits no light.
@compute @workgroup_size(4,4,4)
fn bake(@builtin(global_invocation_id) id: vec3u) {
  let o = origin+(vec3f(id)+.5)*extent/vec3f(textureDimensions(baked));
  var sum = vec4f(0);
  for(var i=0; i<96; i++) {
    let y = (f32(i)+.5)/48.-1.;
    let a = f32(i)*2.399963;
    let r = sqrt(1.-y*y);
    let d = vec3f(r*cos(a),y,r*sin(a));
    let h = trace(o,d);
    if h.t < 0. {
      textureStore(baked,id,vec4f(0,0,0,1));
      return;
    }
    if h.t < 100. {
      let p = o+d*h.t+h.n*.001;
      sum += vec4f(h.color*direct(p,h.n,lamp),1.-smoothstep(0.,1.6,h.t));
    }
  }
  textureStore(baked,id,sum/96.);
}

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(array(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3))[i],0,1);
}

fn shade(uv: vec2f) -> vec3f {
  if params.y == 2. {
    // Plan at y=.8125 (cell 6), rear wall at the top.
    let xz = vec2f(uv.x,-uv.y)*6.6;
    let cell = (xz-origin.xz)*8.;
    if any(abs(xz)>vec2f(4,3)) { return vec3f(.008,.012,.023); }
    let field = textureLoad(volume,vec3i(i32(cell.x),6,i32(cell.y)),0);
    let edge = min(fract(cell),1.-fract(cell));
    let grid = smoothstep(0.,.14,min(edge.x,edge.y));
    return field.rgb*(1.-field.a)*2.3*(.72+.28*grid);
  }
  let phase = params.x*.52359878;
  let eye = vec3f(1.7*sin(phase),2.8+.5*cos(phase),9.);
  let f = normalize(vec3f(0,2.3,0)-eye);
  let right = normalize(cross(f,vec3f(0,1,0)));
  let d = normalize(f*1.25+uv.x*right+uv.y*cross(right,f));
  let h = trace(eye,d);
  let p = eye+h.t*d;
  if p.z>3. || h.t>=100. { return vec3f(.009,.014,.022); }
  if h.n.y<-.99 && p.y>4.99 && all(abs(p.xz-lamp.xz)<vec2f(1.25,.68)) {
    return vec3f(20,19,17);
  }
  var key = 0.;
  for(var i=0; i<16; i++) {
    let a = f32(i)*2.399963;
    let offset = sqrt((f32(i)+.5)/16.)*vec3f(1.25*cos(a),0,.68*sin(a));
    key += direct(p+h.n*.001,h.n,lamp+offset);
  }
  let probe = textureSampleLevel(volume,linearClamp,(p+h.n*.1-origin)/extent,0.);
  let bounce = probe.rgb*(1.-probe.a)*1.55;
  return h.color*(vec3f(.012+key/16.)+select(vec3f(0),bounce,params.y==1.));
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = (pos.xy-params.zw*.5)*vec2f(1,-1)/params.w;
  let c = shade(uv);
  return vec4f(pow(c/(1.+c),vec3f(1./2.2)),1.);
}
`;

export async function create(device, format) {
  const module = device.createShaderModule({ code });
  const [compute, draw] = await Promise.all([
    device.createComputePipelineAsync({
      layout: "auto",
      compute: { module, entryPoint: "bake" },
    }),
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module, entryPoint: "vs" },
      fragment: { module, entryPoint: "fs", targets: [{ format }] },
    }),
  ]);
  const texture = device.createTexture({
    dimension: "3d",
    size,
    format: "rgba16float",
    usage:
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_SRC,
  });
  const grid = texture.createView();
  const params = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const bakeGroup = device.createBindGroup({
    layout: compute.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: grid }],
  });
  const drawGroup = device.createBindGroup({
    layout: draw.getBindGroupLayout(0),
    entries: [
      { binding: 1, resource: grid },
      {
        binding: 2,
        resource: device.createSampler({
          minFilter: "linear",
          magFilter: "linear",
        }),
      },
      { binding: 3, resource: { buffer: params } },
    ],
  });
  let ready = false;
  return {
    frame(encoder, view, time, mode, width, height) {
      if (!ready && mode !== 0) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(compute);
        pass.setBindGroup(0, bakeGroup);
        pass.dispatchWorkgroups(...size.map((n) => n / 4));
        pass.end();
        ready = true;
      }
      device.queue.writeBuffer(
        params,
        0,
        new Float32Array([time, mode, width, height]),
      );
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view, loadOp: "clear", storeOp: "store" }],
      });
      pass.setPipeline(draw);
      pass.setBindGroup(0, drawGroup);
      pass.draw(3);
      pass.end();
    },
    // Benchmark only. One row through both wall colors and the divider
    // at y=2.5625, z=0.1875. Three centers lie inside x=[0.65,1.05].
    async probe() {
      if (!ready) throw Error("Light grid has not been baked");
      const row = device.createBuffer({
        size: size[0] * 8,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      try {
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer(
          { texture, origin: [0, 20, 25] },
          { buffer: row },
          [size[0], 1, 1],
        );
        device.queue.submit([encoder.finish()]);
        await row.mapAsync(GPUMapMode.READ);
        const values = new Float16Array(row.getMappedRange());
        if (!values.every(Number.isFinite))
          throw Error("Non-finite light probe");
        const rgb = (x) => Array.from(values.subarray(x * 4, x * 4 + 3));
        const redWall = rgb(1);
        const cyanWall = rgb(62);
        const solid = [37, 38, 39];
        const maxSolidLight = Math.max(...solid.flatMap(rgb).map(Math.abs));
        const minSolidOcclusion = Math.min(
          ...solid.map((x) => values[4 * x + 3]),
        );
        const result = { redWall, cyanWall, maxSolidLight, minSolidOcclusion };
        if (
          redWall[0] < redWall[2] + 0.025 ||
          cyanWall[2] < cyanWall[0] + 0.025 ||
          maxSolidLight !== 0 ||
          minSolidOcclusion !== 1
        ) {
          throw Error("Unexpected light probes " + JSON.stringify(result));
        }
        return result;
      } finally {
        row.destroy();
      }
    },
    destroy() {
      params.destroy();
      texture.destroy();
    },
  };
}
