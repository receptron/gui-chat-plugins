// Moving shell in front of an undulating sheet. Data stays on the device.
export function study(device, count) {
  if (!Number.isInteger(count) || count < 16 || count > 750000)
    throw RangeError("Expected 16..750000 particles");
  const points = device.createBuffer({
    size: count * 16,
    usage: GPUBufferUsage.STORAGE,
  });
  const params = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const module = device.createShaderModule({
    code: `
 @group(0) @binding(0) var<storage,read_write> points:array<vec4f>;
 @group(0) @binding(1) var<uniform> settings:vec4f;
 fn random(i:u32)->f32{
   let h=(i^(i>>16u))*0x7feb352du;
   let n=(h^(h>>15u))*0x846ca68bu;
   return f32(n^(n>>16u))/4294967296.;
 }
 @compute @workgroup_size(128) fn flow(@builtin(global_invocation_id) g:vec3u){
   let i=g.x;
   let count=arrayLength(&points);
   if(i>=count){return;}
   let x=random(2u*i);
   let y=random(2u*i+1u);
   let phase=settings.x*.785398163;
   let u=2.*y-1.;
   let scale=sqrt(100000./f32(count));
   if(i<count/5u){
     let angle=x*6.2831853+phase;
     let radius=sqrt(1.-u*u)*(.52+.06*sin(5.*angle+4.*u+phase));
     let center=vec3f(.95*sin(phase),.34*cos(phase*2.),.78);
     points[i]=vec4f(center+vec3f(radius*cos(angle),.53*u,radius*sin(angle)),.014*scale);
   }else{
     let a=3.78*x-1.89;
     let z=.17*sin(a*3.+phase*2.+u)+.1*sin(9.*u+phase);
     points[i]=vec4f(a,u*.87+.09*sin(a*3.-phase*2.+6.*u),z-.76,.01*scale);
   }
 }`,
  });
  const pipeline = device.createComputePipeline({
    layout: "auto",
    compute: { module, entryPoint: "flow" },
  });
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [points, params].map((buffer, binding) => ({
      binding,
      resource: { buffer },
    })),
  });
  return {
    points,
    encode(encoder, t) {
      if (!Number.isFinite(t) || t < 0 || t > 8)
        throw RangeError("Expected a time from 0 to 8");
      device.queue.writeBuffer(params, 0, new Float32Array([t, 0, 0, 0]));
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(count / 128));
      pass.end();
    },
    destroy() {
      points.destroy();
      params.destroy();
    },
  };
}
