import { AlwaysDepth, DepthTexture, Matrix4 } from "three";
import {
  ivec2,
  screenCoordinate,
  texture,
  textureLoad,
  uniform,
  wgslFn,
} from "three/tsl";

// Match display/postprocess.ts, with WebGPU depth in [0,1] and top-left pixels.
// Reject each bilinear tap separately so an occluder never bleeds into the
// revealed surface, even at a subpixel camera displacement.
const accumulate = wgslFn(`
fn accumulateTemporal(pixel:vec2f, depth:f32, src:texture_2d<f32>,
 history:texture_2d<f32>, previousDepth:texture_depth_2d,
 reprojection:mat4x4f, inverse:mat4x4f, feedback:f32, movingMSAA:f32)->vec4f {
 let p=vec2i(pixel);
 let c=textureLoad(src,p,0);
 if(feedback<=0.){return c;}
 let size=vec2f(textureDimensions(src));
 let clip=pixel/size*vec2f(2.,-2.)+vec2f(-1.,1.);
 let old=reprojection*vec4f(clip,depth,1.);
 if(old.w<=0. || any(abs(old.xy)>vec2f(old.w)) || old.z<0. || old.z>old.w){return c;}
 let prev=(old.xy/old.w*vec2f(.5,-.5)+.5)*size-.5;
 let origin=vec2i(floor(prev));
 let fraction=fract(prev);
 let eye=inverse*vec4f(0.,0.,old.z/old.w,1.);
 var prior=vec3f(0.);
 var support=0.;
 for(var y=0;y<2;y++){for(var x=0;x<2;x++){
   let q=origin+vec2i(x,y);
   if(any(q<vec2i(0)) || any(q>=vec2i(size))){continue;}
   let saved=textureLoad(previousDepth,q,0);
   if((saved==1.)!=(depth==1.)){continue;}
   let other=inverse*vec4f(0.,0.,saved,1.);
   if(depth<1. && abs(other.z*eye.w-eye.z*other.w)>.01*abs(eye.z*other.w)){continue;}
   let weight=mix(1.-fraction,fraction,vec2f(f32(x),f32(y)));
   let w=weight.x*weight.y;
   prior+=w*textureLoad(history,q,0).rgb;
   support+=w;
 }}
 if(support<.001){return c;}
 prior/=support;
 var lo=c.rgb;
 var hi=c.rgb;
 for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
   let q=clamp(p+vec2i(x,y),vec2i(0),vec2i(size)-1);
   let s=textureLoad(src,q,0).rgb;
   lo=min(lo,s);
   hi=max(hi,s);
 }}
 let difference=length(c.rgb-prior)/max(.01,length(hi-lo));
 var weight=feedback*support*(1.-.65*smoothstep(.35,1.,difference));
 if(movingMSAA>0.){
   let contrast=length(hi-lo)/max(1.,length(hi));
   weight*=1.-smoothstep(.1,.25,contrast);
 }
 return vec4f(mix(c.rgb,clamp(prior,lo,hi),weight),c.a);
}`);

// Resize recreates the whole lens pipeline. History must remain single-sampled
// even when the scene uses MSAA. Store depth sample zero alongside resolved HDR.
export function temporalPass(
  input,
  source,
  strength,
  target,
  pass,
  hdr,
  renderer,
) {
  const { width, height } = input;
  function buffer() {
    const t = target(width, height);
    t.depthBuffer = true;
    t.depthTexture = new DepthTexture(width, height);
    return t;
  }
  let read = buffer(),
    write = buffer();
  const feedback = uniform(0),
    movingMSAA = uniform(0);
  const reprojection = uniform(new Matrix4()),
    previousInverse = uniform(new Matrix4());
  const previousVP = new Matrix4(),
    delta = new Matrix4();
  const history = texture(read.texture),
    previousDepth = texture(read.depthTexture);
  const depth = textureLoad(hdr.depthTexture, ivec2(screenCoordinate)).r;
  const colour = accumulate(
    screenCoordinate,
    depth,
    texture(input.texture),
    history,
    previousDepth,
    reprojection,
    previousInverse,
    feedback,
    movingMSAA,
  );
  const resolve = pass(write, colour, null);
  Object.assign(resolve.material, {
    depthNode: depth,
    depthWrite: true,
    depthTest: true,
    depthFunc: AlwaysDepth,
  });
  let initialized = false;
  const view = new Matrix4(),
    projection = new Matrix4(),
    inverse = new Matrix4();
  let lastTime = NaN,
    phase = 0;
  return {
    begin(camera, time, previousTime) {
      camera.updateWorldMatrix(true, false);
      delta.copy(view).invert().multiply(camera.matrixWorld);
      const m = delta.elements;
      const still =
        view.equals(camera.matrixWorld) &&
        projection.equals(camera.projectionMatrix);
      const zoom = camera.projectionMatrix.elements[0] / projection.elements[0];
      const valid =
        previousTime === lastTime &&
        time > lastTime &&
        time - lastTime <= 0.15 &&
        Math.hypot(m[12], m[13], m[14]) < 1 &&
        m[0] + m[5] + m[10] > 2.93 &&
        projection.elements[11] === camera.projectionMatrix.elements[11] &&
        Math.abs(zoom - 1) < 0.05;
      lastTime = NaN;
      resolve.enabled = previousTime !== undefined && time > previousTime;
      resolve.dest = write;
      source.value = resolve.enabled ? write.texture : input.texture;
      // A bound attachment needs storage even on the first draw with zero feedback.
      if (resolve.enabled && !initialized) {
        renderer.initRenderTarget(read);
        initialized = true;
      }
      history.value = read.texture;
      previousDepth.value = read.depthTexture;
      previousInverse.value.copy(inverse);
      movingMSAA.value = hdr.samples > 1 && !still ? 1 : 0;
      feedback.value = valid ? strength : 0;
      view.copy(camera.matrixWorld);
      projection.copy(camera.projectionMatrix);
      inverse.copy(camera.projectionMatrixInverse);
      // Reproject pixel centres without the sampling jitter.
      if (valid && !still)
        reprojection.value.copy(previousVP).multiply(view).multiply(inverse);
      else reprojection.value.identity();
      previousVP.multiplyMatrices(projection, camera.matrixWorldInverse);
      if (!valid) phase = 0;
      if (!valid || movingMSAA.value) return;
      const p = camera.projectionMatrix.elements;
      const offset = camera.isPerspectiveCamera ? 8 : 12;
      p[offset] += (phase === 0 || phase === 3 ? -0.5 : 0.5) / width;
      p[offset + 1] += (phase < 2 ? -0.5 : 0.5) / height;
      phase = (phase + 1) % 4;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    },
    commit(time) {
      if (!resolve.enabled) return;
      [read, write] = [write, read];
      lastTime = time;
    },
    restore(camera) {
      camera.projectionMatrix.copy(projection);
      camera.projectionMatrixInverse.copy(inverse);
    },
  };
}
