// R1. Coordinates in metres, +Y up. The same indexed plants are used at every time.
function paddy() {
  let seed = 847;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const vertices = [],
    indices = [];
  let root = [0, 0],
    height = 1,
    amplitude = 0;
  function vertex(p, c, f = 1, flutter = 0) {
    const i = vertices.length / 10;
    const h = Math.max(0, Math.min(1, p[1] / height));
    vertices.push(
      ...p,
      ...c.map((x) => (x * f) / 255),
      ...root,
      amplitude * h * h,
      flutter,
    );
    return i;
  }
  function quad(a, b, c, d, col, f = 1) {
    const i = vertex(a, col, f);
    vertex(b, col, f);
    vertex(c, col, f);
    vertex(d, col, f);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function box(x, y, z, w, h, d, c) {
    const l = x - w / 2,
      r = x + w / 2,
      a = z - d / 2,
      b = z + d / 2,
      t = y + h;
    quad([l, t, a], [r, t, a], [r, t, b], [l, t, b], c);
    quad([l, y, b], [r, y, b], [r, t, b], [l, t, b], c, 0.85);
    quad([r, y, b], [r, y, a], [r, t, a], [r, t, b], c, 0.62);
  }
  box(0, -0.53, 0, 17, 0.43, 10, [136, 95, 63]);
  box(0, -0.1, 0, 17, 0.1, 10, [91, 141, 130]);
  const ground = indices.length;
  const cedar = [116, 57, 32],
    plaster = [255, 231, 175],
    slate = [55, 76, 88];
  box(-4, 0, -1, 3.3, 0.22, 2.7, cedar);
  box(-4, 0.22, -1, 2.8, 1.65, 2.2, plaster);
  for (let i = -2; i <= 2; i++)
    box(-4 + i * 0.68, 0.22, 0.12, 0.08, 1.65, 0.09, cedar);
  box(-4, 0.22, 0.17, 1.18, 1.33, 0.06, [68, 47, 40]);
  for (let i = -4; i <= 4; i++)
    box(-4 + 0.126 * i, 0.22, 0.21, 0.034, 1.33, 0.03, cedar);
  for (let i = 0; i < 3; i++)
    box(-2.58, 0.26, -1 + i * 0.38, 0.06, 1.35, 0.09, cedar);
  for (const s of [-1, 1]) {
    const roof = (x, u, lift = 0) => [
      x,
      lift + 2.76 - 0.95 * u,
      -1 + s * 1.53 * u,
    ];
    quad(
      roof(-5.8, 0),
      roof(-2.2, 0),
      roof(-2.2, 1),
      roof(-5.8, 1),
      slate,
      s > 0 ? 1 : 0.68,
    );
    for (let x = -5.8; x < -2.21; x += 0.15) {
      quad(
        roof(x, 0, 0.012),
        roof(x + 0.038, 0, 0.012),
        roof(x + 0.038, 1, 0.012),
        roof(x, 1, 0.012),
        [91, 111, 118],
        1,
      );
    }
    quad(
      roof(-2.59, 0),
      roof(-2.59, 1),
      [-2.59, 1.8, -1 + s * 1.53],
      [-2.59, 1.8, -1],
      cedar,
    );
    box(-4, 1.72, -1 + s * 1.53, 3.65, 0.1, 0.1, cedar);
  }
  box(-4, 2.7, -1, 3.72, 0.14, 0.16, slate);
  const building = indices.length;
  box(6.4, 0, 0, 4.15, 0.005, 10, [123, 137, 66]);
  for (const x of [-8.36, 4.22, 8.36])
    box(x, 0, 0, 0.26, 0.06, 10, [212, 176, 103]);
  for (const z of [-4.87, 4.87, 1.08])
    box(-2, 0, z, 12.55, 0.06, 0.21, [218, 189, 125]);

  // Tapered strips. A leaf's base shares its parent's bend, only the tip flutters.
  function blade(x, y, z, dx, dy, dz, w, c, light, tip) {
    const i = vertex([x - w * 0.33, y, z], c, light * 0.6);
    vertex([x + w * 0.33, y, z], c, light * 0.6);
    const mid = [x + dx * 0.4, y + dy * 0.62 + tip, z + dz * 0.4];
    const a = Math.atan2(dz, dx);
    const wx = w * Math.sin(a),
      wz = -w * Math.cos(a);
    vertex([mid[0] - wx, mid[1], mid[2] - wz], c, light, tip * 0.25);
    vertex([mid[0] + wx, mid[1], mid[2] + wz], c, light, tip * 0.25);
    vertex([x + dx, y + dy, z + dz], c, light * 1.23, tip);
    indices.push(i, i + 1, i + 3, i, i + 3, i + 2, i + 2, i + 3, i + 4);
  }
  for (let j = 0; j < 36; j++)
    for (let k = 0; k < 48; k++) {
      const x = -8 + k * 0.25 + rand() * 0.1,
        z = -4.57 + j * 0.26 + rand() * 0.1;
      if (
        Math.abs(z - 1.08) < 0.27 ||
        (Math.abs(x + 4) < 1.89 && Math.abs(z + 1) < 1.53)
      )
        continue;
      root = [x, z];
      height = 0.68 + rand() * 0.23;
      amplitude = height * 0.74;
      const light = 0.78 + rand() * 0.29;
      for (let l = 0; l < 7; l++) {
        const a = l * 2.4 + x + z;
        blade(
          x,
          0,
          z,
          0.25 * Math.cos(a),
          height * (0.55 + rand() * 0.45),
          0.25 * Math.sin(a),
          0.055,
          [158, 183, 52],
          light,
          0.07,
        );
      }
      blade(x, 0, z, 0.13, height, 0.04, 0.04, [243, 192, 55], light, 0.075);
    }
  for (let n = 0; n < 35; n++) {
    const x = 4.7 + rand() * 3.35,
      z = -4.5 + rand() * 8.9;
    root = [x, z];
    height = 2 + rand() * 2.1 - 0.21 * z;
    amplitude = height * 0.32;
    const green = [61 + rand() * 42, 143, 78];
    const lean = rand() * 0.8 - 0.4;
    for (let j = 0; j < 10; j++) {
      const h = height / 10,
        y = h * j,
        px = x + (lean * j) / 10;
      const w = 0.077 - j * 0.004;
      quad(
        [px - w, y, z],
        [px + w, y, z],
        [px + w + lean * 0.1, y + h, z],
        [px - w + lean * 0.1, y + h, z],
        green,
      );
      box(px, y, z, w * 2.25, 0.036, 0.09, [170, 179, 93]);
      if (j < 4) continue;
      for (let l = 0; l < 9; l++) {
        const a = rand() * 6.28,
          d = 0.27 + rand() * 0.73;
        blade(
          px,
          y,
          z,
          d * Math.cos(a),
          rand() * 0.61 - 0.28,
          d * Math.sin(a),
          0.085,
          [36, 117, 72],
          0.67 + rand() * 0.63,
          0.155,
        );
      }
    }
  }
  return {
    vertices: new Float32Array(vertices),
    indices: new Uint32Array(indices),
    ground,
    building,
  };
}

const uniforms = `
@group(0) @binding(0) var<uniform> clock: vec4f;
`;
const compute =
  uniforms +
  `
@group(0) @binding(1) var<storage,read_write> wind: array<vec2f>;
@compute @workgroup_size(8,8)
fn gust(@builtin(global_invocation_id) id: vec3u){
  let p=(vec2f(id.xy)+.5)*.25-vec2f(12,8);
  let phase=1.04719755*clock.x-.326*p.x+.52*sin(.91*p.y)+.28*sin(1.7*p.y+.55*p.x);
  let front=pow(.5+.5*cos(phase),5.);
  let y=f32(id.z)*.5;
  let wake=(1.-smoothstep(1.6,3.1,y))*smoothstep(-4.,-2.55,p.x)*(1.-smoothstep(-1.,5.,p.x))*
    (1.-smoothstep(.91,1.76,abs(p.y+1.)));
  let speed=(.14+.92*front+.07*sin(phase*4.+p.y*2.))*(1.-.94*wake);
  wind[id.z*6144u+id.y*96u+id.x]=(.87+.06*y)*speed*vec2f(1.,.35*sin(phase*2.+p.y));
}`;
const draw =
  uniforms +
  `
@group(0) @binding(1) var<storage,read> wind: array<vec2f>;
fn cell(k:u32,i:vec2u)->vec2f{return wind[k*6144u+i.y*96u+i.x];}
fn layer(k:u32,p:vec2f)->vec2f{
  let q=clamp((p+vec2f(12,8))*4.-.5,vec2f(0),vec2f(95,63));
  let i=vec2u(q);let j=vec2u(ceil(q));let f=fract(q);
  return mix(mix(cell(k,i),cell(k,vec2u(j.x,i.y)),f.x),mix(cell(k,vec2u(i.x,j.y)),cell(k,j),f.x),f.y);
}
fn flow(p:vec2f,y:f32)->vec2f{
  let t=clamp(y*2.,0.,10.);
  return mix(layer(u32(t),p),layer(u32(ceil(t)),p),fract(t));
}
struct Out {
  @builtin(position) pos:vec4f,
  @location(0) color:vec3f,
  @location(1) world:vec3f,
  @location(2) @interpolate(flat) shadow:u32,
}
@vertex fn plant(@location(0) point:vec3f,@location(1) color:vec3f,
 @location(2) root:vec2f,@location(3) bend:vec2f,@builtin(instance_index) shadow:u32)->Out{
  var p=point;
  var c=color;
  if(bend.x>0.){
    // scatterWind.ts default bend, period 6 s, wavelength ~19.27 m, stiffness 2.
    var v=vec2f(sin(clock.x*1.04719755-root.x*.326),0);
    var flutter=0.;
    if(clock.y>0.){
      v=flow(root,point.y);
      flutter=bend.y*sin(clock.x*12.56637+point.x*7.+point.z*4.)*v.x;
      c+=vec3f(.29,.17,.035)*v.x*min(1.,bend.x*2.);
    }
    p+=vec3f(v.x*bend.x+flutter,flutter*.48-v.x*v.x*bend.x*.29*clock.y,v.y*bend.x);
  }
  if(shadow==1u){
    p=vec3f(p.x+.68*p.y,.009,p.z+.42*p.y);
    c=vec3f(.16,.26,.22);
  }
  let x=dot(p,vec3f(.96,0,-.28));
  let z=dot(p,vec3f(.28,0,.96));
  return Out(vec4f(x*.0883,(p.y*.74-z*.673-.48)*.157,.5-(z*.74+p.y*.673)*.042,1),c,p,shadow);
}
@fragment fn paint(in:Out)->@location(0) vec4f{
  if(in.shadow==1u && (abs(in.world.x)>8.5 || abs(in.world.z)>5.)){discard;}
  var c=in.color;
  if(clock.y==2. && abs(in.world.y)<.001){
    let p=in.world.xz;
    let speed=length(flow(p,1.));
    c=mix(vec3f(.04,.13,.24),vec3f(.02,.62,.64),smoothstep(.0,.48,speed));
    c=mix(c,vec3f(1.,.65,.16),smoothstep(.42,1.,speed));
    let q=floor(p)+.5;
    let v=flow(q,1.);
    let d=normalize(v);
    let uv=vec2f(dot(p-q,d),dot(p-q,vec2f(-d.y,d.x)));
    let h=.075+.3*length(v);
    if(abs(uv.x)<h && abs(uv.y)<max(.023,.115-abs(uv.x-h+.12)*.94) &&
       (uv.x>h-.12 || abs(uv.y)<.023)){c=vec3f(.98);}
  }
  return vec4f(c,1);
}`;

export async function create(device, format) {
  const mesh = paddy();
  const U = GPUBufferUsage;
  function upload(data, usage) {
    const b = device.createBuffer({
      size: data.byteLength,
      usage: usage | U.COPY_DST,
    });
    device.queue.writeBuffer(b, 0, data);
    return b;
  }
  const vertices = upload(mesh.vertices, U.VERTEX),
    indices = upload(mesh.indices, U.INDEX);
  const clock = device.createBuffer({
    size: 16,
    usage: U.UNIFORM | U.COPY_DST,
  });
  const wind = device.createBuffer({
    size: 96 * 64 * 11 * 8,
    usage: U.STORAGE | U.COPY_SRC,
  });
  const module = device.createShaderModule({ code: draw });
  const [generation, scene] = await Promise.all([
    device.createComputePipelineAsync({
      layout: "auto",
      compute: {
        module: device.createShaderModule({ code: compute }),
        entryPoint: "gust",
      },
    }),
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: {
        module,
        entryPoint: "plant",
        buffers: [
          {
            arrayStride: 40,
            attributes: [0, 12, 24, 32].map((offset, shaderLocation) => ({
              shaderLocation,
              offset,
              format: shaderLocation < 2 ? "float32x3" : "float32x2",
            })),
          },
        ],
      },
      fragment: { module, entryPoint: "paint", targets: [{ format }] },
      depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: true,
        depthCompare: "less-equal",
      },
    }),
  ]);
  const bind = (pipeline) =>
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [clock, wind].map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    });
  const write = bind(generation),
    read = bind(scene);
  let depth;
  return {
    // Only the benchmark reads back two cells one metre above the ground.
    async probe(frame) {
      const buffer = device.createBuffer({
        size: 24 * 16,
        usage: U.COPY_DST | U.MAP_READ,
      });
      try {
        for (let i = 0; i < 24; i++) {
          frame(i / 4, 1);
          const enc = device.createCommandEncoder();
          // x=-.875, z=-.875 behind the shed, z=3.125 in the open.
          for (const [k, row] of [28, 44].entries()) {
            enc.copyBufferToBuffer(
              wind,
              8 * (2 * 6144 + 96 * row + 44),
              buffer,
              i * 16 + k * 8,
              8,
            );
          }
          device.queue.submit([enc.finish()]);
        }
        await buffer.mapAsync(GPUMapMode.READ);
        const data = new Float32Array(buffer.getMappedRange());
        let sheltered = 0,
          open = 0;
        for (let i = 0; i < data.length; i += 4) {
          sheltered += Math.hypot(data[i], data[i + 1]) / 24;
          open += Math.hypot(data[i + 2], data[i + 3]) / 24;
        }
        if (!(sheltered > 0 && sheltered < open))
          throw Error("Expected a weaker gust behind the shed");
        return { sheltered, open };
      } finally {
        buffer.destroy();
      }
    },
    frame(encoder, view, time, mode, width, height) {
      device.queue.writeBuffer(clock, 0, new Float32Array([time, mode, 0, 0]));
      if (mode !== 0) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(generation);
        pass.setBindGroup(0, write);
        pass.dispatchWorkgroups(12, 8, 11);
        pass.end();
      }
      if (depth?.width !== width || depth?.height !== height) {
        depth?.destroy();
        depth = device.createTexture({
          size: [width, height],
          format: "depth24plus",
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
      }
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view,
            loadOp: "clear",
            storeOp: "store",
            clearValue: [0.83, 0.9, 0.87, 1],
          },
        ],
        depthStencilAttachment: {
          view: depth.createView(),
          depthClearValue: 1,
          depthLoadOp: "clear",
          depthStoreOp: "discard",
        },
      });
      pass.setPipeline(scene);
      pass.setBindGroup(0, read);
      pass.setVertexBuffer(0, vertices);
      pass.setIndexBuffer(indices, "uint32");
      pass.drawIndexed(mode === 2 ? mesh.building : mesh.indices.length);
      if (mode !== 2)
        pass.drawIndexed(
          mesh.indices.length - mesh.ground,
          1,
          mesh.ground,
          0,
          1,
        );
      pass.end();
    },
    destroy() {
      for (const resource of [depth, vertices, indices, clock, wind])
        resource?.destroy();
    },
  };
}
