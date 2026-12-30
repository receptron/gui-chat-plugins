// Match indirectShader and combineIndirect in display/postprocess.ts.
// WebGPU depth is already NDC z. Texture pixels start at the top, so
// invert Y for reconstruction, the normal and the spiral's phase and offsets.
import { float, sampler, screenCoordinate, texture, wgslFn } from "three/tsl";

export function indirectPasses(hdr, inverse, options, render) {
  // Read sample zero for MSAA or mip zero for ordinary depth, just like lens.
  const depthType =
    hdr.samples > 1 ? "texture_depth_multisampled_2d" : "texture_depth_2d";
  const gather = wgslFn(`
fn gatherIndirect(pixel:vec2f, depth:${depthType}, src:texture_2d<f32>, linearSampler:sampler,
 inv:mat4x4f, reach:f32, ao:f32, bounce:f32)->vec4f {
 let size=vec2f(textureDimensions(depth));
 let coord=pixel/size;
 let d=textureLoad(depth,vec2i(pixel),0);
 let center=inv*vec4f(coord*vec2f(2.,-2.)+vec2f(-1.,1.),d,1.);
 let p=center.xyz/center.w;
 let normal=normalize(cross(dpdx(p),-dpdy(p)));
 if(d>=1.){return vec4f(0.,0.,0.,1.);}
 let radius=min(vec2f(.28),.5*reach/(-p.z*vec2f(inv[0].x,inv[1].y)));
 let phase=6.283185*fract(52.982*fract(dot(vec2f(pixel.x,size.y-pixel.y),vec2f(.06711056,.00583715))));
 var occ=0.;
 var fill=vec3f(0.);
 for(var i=0;i<24;i++){
  let t=(f32(i)+.5)/24.;
  let a=phase+f32(i)*2.399963;
  let q=coord+radius*vec2f(cos(a),-sin(a))*t*t;
  if(any(q<vec2f(0.))||any(q>vec2f(1.))){continue;}
  let sampleDepth=textureLoad(depth,min(vec2i(q*size),vec2i(size)-1),0);
  let other=inv*vec4f(q*vec2f(2.,-2.)+vec2f(-1.,1.),sampleDepth,1.);
  let v=other.xyz/other.w-p;
  let dist=length(v);
  let w=max(0.,(dot(normal,v)-.003*reach)/max(.00001,dist)-.065)*(1.-smoothstep(.1,1.,dist/reach));
  occ+=w;
  if(bounce>0.){fill+=w*min(vec3f(3.),textureSampleLevel(src,linearSampler,q,0.).rgb);}
 }
 return vec4f(bounce*fill*.08,exp(-ao*occ*.22));
}`);

  const combine = wgslFn(`
fn applyIndirect(pixel:vec2f, depth:${depthType}, base:texture_2d<f32>, src:texture_2d<f32>, inv:mat4x4f)->vec4f {
 let pos=vec2i(pixel);
 let hi=vec2i(textureDimensions(depth))-1;
 let c=textureLoad(base,pos,0);
 let center=inv*vec4f(0.,0.,textureLoad(depth,pos,0),1.);
 let z=center.z/center.w;
 var total=0.;
 var sum=vec4f(0.);
 for(var x=-1;x<=1;x++){
  for(var y=-1;y<=1;y++){
   let q=clamp(pos+vec2i(x,-y),vec2i(0),hi);
   let p=inv*vec4f(0.,0.,textureLoad(depth,q,0),1.);
   let w=1.-smoothstep(.002,.016,abs((p.z/p.w)/z-1.));
   sum+=textureLoad(src,q,0)*w;
   total+=w;
  }
 }
 sum/=max(1.,total);
 return vec4f(c.rgb*sum.a+sum.rgb*sqrt(max(c.rgb,vec3f(0.))),c.a);
}`);

  const depth = texture(hdr.depthTexture);
  const source = texture(hdr.texture);
  let input = source;
  let output;
  for (let i = 0; i < (options.bounces ?? 1); i++) {
    const illumination = render(
      gather(
        screenCoordinate,
        depth,
        input,
        sampler(input),
        inverse,
        float(options.reach ?? 0.4),
        float(options.ao ?? 0),
        float(options.bounce ?? 0),
      ),
    );
    output = render(
      combine(
        screenCoordinate,
        depth,
        source,
        texture(illumination.texture),
        inverse,
      ),
    );
    input = texture(output.texture);
  }
  return output;
}
