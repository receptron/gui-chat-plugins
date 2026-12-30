import { exposureAt, type ExposureTrack } from "./exposure";
import { createVolumeRenderer } from "./volumeRenderer";
import type { VolumeSpec } from "../shapescript/types";
import { mirrorVolumes } from "./volumeMirror";
// Scene-linear HDR. Extract highlights before downsampling so small stars
// survive. Blur at four resolutions, then tone map the combined light once.
import * as THREE from "three";

export interface Postprocess extends ExposureTrack {
  ao?: number;
  bounce?: number;
  bounces?: number;
  samples?: number;
  /** History weight for live playback with depth-tested camera reprojection. Default off. */
  temporal?: number;
  reach?: number;
  focus?: number;
  rackFocus?: [number, number, number];
  /** `focus "hero"` and `rackFocus 1 3 "rival"`: the names of what the focus
   *  follows, in place of the distance (`focusSubjects` holds the objects). */
  focusOn?: string;
  rackOn?: string;
  aperture?: number;
  fog?: number;
  /** Extinction per unit length and surface height in world coordinates. */
  waterFog?: [number, number];
  fogColor?: [number, number, number];
  rays?: number;
  rayOrigin?: [number, number];
  bloom: number;
  threshold: number;
  radius: number;

  tone: "aces" | "reinhard" | "linear";
  /** Darkening toward the corners, 0 to 1. Absent or 0 leaves the frame alone. */
  vignette?: number;
  /** Fixed canvas brush strength, from 0 to 1. */
  painterly?: number;
  /** Display contrast about middle grey, 0 to 2. Absent or 1 is unchanged. */
  contrast?: number;
  /** Colourfulness, 0 (monochrome) to 2. Absent or 1 is unchanged. */
  saturation?: number;
  /** Film grain strength, 0 to 1. Absent or 0 draws none. */
  grain?: number;
  /** Motion blur: how much of a 1/24 s frame the shutter stays open, 0 to 1
   *  (0.5 is a 180 degree shutter). Absent or 0 draws each frame once. */
  motionBlur?: number;
}

/** The objects a named focus follows, the `focus` one first and the
 *  `rackFocus` one second: set where the model is made, for its own
 *  `postprocess`. They are the model's, which is posed whatever is drawn. */
export const focusSubjects = new WeakMap<
  Postprocess,
  readonly [THREE.Object3D | undefined, THREE.Object3D | undefined]
>();

const focusPoint = new THREE.Vector3();

/** The distance in focus at `time`, in front of `camera` along where it
 *  looks: a named subject's as it stands now, a typed one as written. */
export function focusAt(
  options: Postprocess,
  camera: THREE.Camera,
  time: number,
): number {
  const [near, far] = focusSubjects.get(options) ?? [];
  if (near || far) camera.updateMatrixWorld();
  const depth = (object: THREE.Object3D | undefined, typed: number): number =>
    object
      ? Math.max(
          1e-3,
          -object
            .getWorldPosition(focusPoint)
            .applyMatrix4(camera.matrixWorldInverse).z,
        )
      : typed;
  const from = depth(near, options.focus ?? 1);
  if (!options.rackFocus) return from;
  const [start, end, distance] = options.rackFocus;
  return THREE.MathUtils.lerp(
    from,
    depth(far, distance),
    THREE.MathUtils.smoothstep(time, start, end),
  );
}

/** The name in focus at `time`: the `focus` one until a rack starts, the
 *  rack's from where it ends. Null where that end is a typed distance, and
 *  null while the rack is under way, when the lens is set between the two
 *  and by neither (unless both ends are the one name). */
export function focusSubjectAt(
  options: Postprocess,
  time: number,
): string | null {
  const from = options.focusOn ?? null;
  if (!options.rackFocus) return from;
  const [start, end] = options.rackFocus;
  const to = options.rackOn ?? null;
  if (time <= start) return from;
  if (time >= end) return to;
  return from === to ? from : null;
}

export type PostprocessLook = Partial<
  Pick<
    Postprocess,
    | "exposure"
    | "bloom"
    | "threshold"
    | "radius"
    | "vignette"
    | "contrast"
    | "saturation"
    | "grain"
  >
>;

/** Named starting points for `look`. A field written in the block replaces
 *  the look's value. `neutral` changes nothing. */
export const POSTPROCESS_LOOKS: Readonly<Record<string, PostprocessLook>> = {
  neutral: {},
  cinematic: {
    bloom: 0.25,
    contrast: 1.12,
    saturation: 0.9,
    vignette: 0.35,
    grain: 0.12,
  },
  noir: { contrast: 1.35, saturation: 0, vignette: 0.55, grain: 0.3 },
  vintage: {
    bloom: 0.2,
    radius: 0.7,
    contrast: 0.9,
    saturation: 0.7,
    vignette: 0.45,
    grain: 0.4,
  },
  dream: {
    bloom: 0.8,
    threshold: 0.6,
    radius: 0.8,
    contrast: 0.9,
    saturation: 1.1,
    vignette: 0.2,
  },
  vivid: { contrast: 1.1, saturation: 1.35 },
};

/** Grain changes this many times per second of animation time. */
export const GRAIN_FPS = 24;

/** The grain pattern's index at an animation time. It depends on nothing
 *  else, so a frame rendered twice gets the same grain. */
export function grainFrameAt(time = 0): number {
  return Number.isFinite(time) && time > 0
    ? Math.floor(time * GRAIN_FPS + 1e-4)
    : 0;
}

/** `motionBlur 1` keeps the shutter open for one frame of this rate. */
export const MOTION_BLUR_FPS = 24;

/** The most times a frame's scene is drawn for motion blur: what
 *  `motionBlur 1` costs. A shorter shutter draws proportionally fewer. */
export const MAX_MOTION_BLUR_SAMPLES = 8;

/** The animation times a motion-blurred frame at `time` is the mean of:
 *  evenly through the shutter, which opens `amount` of a 1/24 s frame
 *  before `time` and closes at it. Earliest first, and the last is `time`
 *  itself, so what was posed for the samples is left standing at the frame's
 *  own time. The shutter never opens before `since` (the cut the shot began
 *  at, or 0): nothing from before a cut or from the end of a loop is in the
 *  frame, and a frame at `since` is drawn once, sharp. A function of its
 *  arguments alone, as the pose at each time is: a frame sought twice is the
 *  same frame. */
export function motionBlurTimes(
  time: number,
  amount: number | undefined,
  since = 0,
): number[] {
  if (!Number.isFinite(time) || !amount || !(amount > 0)) return [time];
  const frame = 1 / MOTION_BLUR_FPS;
  const opened = Math.max(
    time - Math.min(amount, 1) * frame,
    Number.isFinite(since) ? since : 0,
    0,
  );
  const open = time - opened;
  if (!(open > 1e-6)) return [time];
  const count = Math.min(
    MAX_MOTION_BLUR_SAMPLES,
    Math.max(2, Math.ceil((MAX_MOTION_BLUR_SAMPLES * open) / frame - 1e-6)),
  );
  return Array.from({ length: count }, (_, index) =>
    index === count - 1 ? time : opened + (open * (index + 1)) / count,
  );
}

/** What moves the scene for the samples of a motion-blurred frame. */
export interface MotionShutter {
  /** Stands everything that is drawn (the model, a script camera, the
   *  lights) as at `time`, telling no clock and no listener. */
  pose(time: number): void;
  /** The time of the last cut at or before the frame's (0 for none). */
  since?: number;
}

const vertexShader = `
varying vec2 coord;
void main(){
  coord=uv;
  gl_Position=vec4(position.xy,0.,1.);
}`;
// Threshold the four source texels individually. Filtering first would
// hide isolated highlights as the camera moves by a fraction of a pixel.
const extractShader = `
varying vec2 coord;
uniform sampler2D src;
uniform float cutoff;
vec3 highlight(ivec2 p){
  ivec2 limit=textureSize(src,0)-1;
  vec3 c=clamp(texelFetch(src,min(p,limit),0).rgb,0.,65504.);
  float peak=max(c.r,max(c.g,c.b));
  return c*(1.-min(1.,cutoff/max(peak,1.e-6)));
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy)*2;
  vec3 sum=highlight(p)+highlight(p+ivec2(1,0))+highlight(p+ivec2(0,1))+highlight(p+ivec2(1,1));
  gl_FragColor=vec4(sum*.25,1.);
}`;
const blurShader = `
varying vec2 coord;
uniform sampler2D src;
uniform vec2 stepUV;
vec3 sampleAt(float shift){
  return texture2D(src,coord+shift*stepUV).rgb;
}
void main(){
  vec3 light=0.227027*sampleAt(0.);
  light+=0.316216*(sampleAt(1.384615)+sampleAt(-1.384615));
  light+=0.070270*(sampleAt(3.230769)+sampleAt(-3.230769));
  gl_FragColor=vec4(light,1.);
}`;

// Integrate contiguous texels on each axis in linear HDR. A source spreads
// over its own footprint even when the destination is perfectly focused.
// Farther colours fill the partial coverage of a blurred foreground edge.
const lensShader = `
varying vec2 coord;
uniform sampler2D src;
uniform highp sampler2D depthMap;
uniform mat4 inverseProjection;
uniform float focus,aperture;
#ifdef HORIZONTAL
layout(location=1) out vec4 spread;
const ivec2 axis=ivec2(1,0);
#else
const ivec2 axis=ivec2(0,1);
#endif
float defocus(ivec2 p){
  float depth=texelFetch(depthMap,p,0).r;
#ifndef HORIZONTAL
  return depth;
#else
  vec4 view=inverseProjection*vec4(0.,0.,depth*2.-1.,1.);
  return aperture*clamp(1.+focus*view.w/view.z,-1.,1.);
#endif
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),limit=textureSize(src,0)-1;
  float center=defocus(p);
  vec4 sum=vec4(0.);
  float total=0.,nearest=center;
  int radius=int(ceil(aperture));
  for(int i=-radius;i<=radius;i++){
    ivec2 q=clamp(p+i*axis,ivec2(0),limit);
    float other=defocus(q);
    float reach=abs(min(center,other));
    float t=float(i)/(reach+1.);
    float w=max(0.,1.-t*t);
    w=w*w/(reach+1.);
    sum+=w*texelFetch(src,q,0);
    total+=w;
    if(w>.0002) nearest=min(nearest,other);
  }
  gl_FragColor=sum/total;
#ifdef HORIZONTAL
  // Carry the depth of the spread colour. Reusing the untouched depth
  // would turn edge pixels into long vertical streaks in the second pass.
  spread=vec4(nearest);
#endif
}`;

// Gather nearby visible surfaces in view space, before lens blur and bloom.
// A short radius limits bleeding across silhouettes and unrelated objects.
const indirectShader = `
varying vec2 coord;
uniform sampler2D src;
uniform highp sampler2D depthMap;
uniform mat4 inverseProjection;
uniform float reach,ao,bounce;
vec3 pointAt(vec2 uv){
 float depth=texture2D(depthMap,uv).r;
 vec4 p=inverseProjection*vec4(uv*2.-1.,depth*2.-1.,1.);
 return p.xyz/p.w;
}
void main(){
 vec3 p=pointAt(coord);
 vec3 normal=normalize(cross(dFdx(p),dFdy(p)));
 if(texture2D(depthMap,coord).r>=1.){gl_FragColor=vec4(0.,0.,0.,1.);return;}
 vec2 radius=min(vec2(.28),.5*reach/(-p.z*vec2(inverseProjection[0].x,inverseProjection[1].y)));
 float occ=0.;
 vec3 fill=vec3(0.);
 float phase=6.283185*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 for(int i=0;i<24;i++){
   float t=(float(i)+.5)/24.;
   float a=phase+float(i)*2.399963;
   vec2 uv=coord+radius*vec2(cos(a),sin(a))*t*t;
   if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))continue;
   vec3 v=pointAt(uv)-p;
   float dist=length(v);
   float w=max(0.,(dot(normal,v)-.003*reach)/max(.00001,dist)-.065)*(1.-smoothstep(.1,1.,dist/reach));
   occ+=w;
   if(bounce>0.)fill+=w*min(vec3(3.),texture2D(src,uv).rgb);
 }
 gl_FragColor=vec4(bounce*fill*.08,exp(-ao*occ*.22));
}`;
const combineIndirect = `
varying vec2 coord;
uniform sampler2D src,base;
uniform highp sampler2D depthMap;
uniform mat4 inverseProjection;
float depthAt(vec2 uv){
 vec4 p=inverseProjection*vec4(uv*2.-1.,texture2D(depthMap,uv).r*2.-1.,1.);
 return p.z/p.w;
}
void main(){
 vec4 c=texture2D(base,coord);
 vec2 stepUV=1./vec2(textureSize(src,0));
 float z=depthAt(coord);
 float total=0.;
 vec4 sum=vec4(0.);
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
   vec2 uv=coord+vec2(x,y)*stepUV;
   float w=1.-smoothstep(.002,.016,abs(depthAt(uv)/z-1.));
   sum+=texture2D(src,uv)*w;
   total+=w;
 }
 sum/=max(1.,total);
 gl_FragColor=vec4(c.rgb*sum.a+sum.rgb*sqrt(max(c.rgb,vec3(0.))),c.a);
}`;
// Signed height of a view-space point relative to the horizontal water plane.
// Both backends use the camera matrix from the current scene draw.
export function waterPlaneAt(
  out: THREE.Vector4,
  camera: THREE.Camera,
  level: number,
) {
  return out
    .set(0, 1, 0, -level)
    .applyMatrix4(waterMatrix.copy(camera.matrixWorld).transpose());
}
const waterMatrix = new THREE.Matrix4();
const waterShader = `
varying vec2 coord;
uniform sampler2D src,depthMap;
uniform mat4 inverseProjection;
uniform vec4 waterPlane;
uniform vec3 tint;
uniform float density;
void main(){
  vec4 c=texture2D(src,coord);
  vec4 v=inverseProjection*vec4(coord*2.-1.,texture2D(depthMap,coord).r*2.-1.,1.);
  vec3 ray=v.xyz/max(v.w,1e-9);
  float eye=waterPlane.w, endY=eye+dot(ray,waterPlane.xyz);
  float lower=min(eye,endY), upper=max(eye,endY);
  float wet=upper<0.?1.:clamp(-lower/max(upper-lower,1e-9),0.,1.);
  float fade=exp(-density*length(ray)*wet);
  gl_FragColor=vec4(mix(tint*c.a,c.rgb,fade),c.a);
}`;
// A single fragment meters a fixed grid of scene-linear samples. Matching
// the WebGPU pass keeps the exposure independent of frame history and titles.
const meterShader = `
uniform sampler2D src;
uniform float amount;
void main(){
 float sum=0.;
 float weight=0.;
 for(int y=0;y<16;y++)for(int x=0;x<16;x++){
  vec4 c=texture2D(src,(vec2(x,y)+.5)/16.);
  float w=clamp(c.a,0.,1.);
  float lum=dot(c.rgb,vec3(.2126,.7152,.0722))/max(w,.001);
  sum+=w*log2(clamp(lum,.0078125,8.));
  weight+=w;
 }
 float ev=weight>0.?clamp(log2(.18)-sum/weight,-2.,2.):0.;
 gl_FragColor=vec4(exp2(ev*amount));
}`;
const outputShader = `
varying vec2 coord;
uniform sampler2D src;
#ifdef METER
uniform sampler2D meter;
#endif
#ifdef SHAFTS
uniform float rays,cutoff;
uniform vec2 rayOrigin;
#endif
#ifdef BLOOM
uniform sampler2D nearGlow,midGlow,farGlow,haze;
uniform float strength,radius;
#endif
#ifdef PAINTERLY
uniform float painterly;
// Fixed canvas coordinates. Bend the rows and stagger the strokes to
// avoid a rigid grid. Every pixel in a stroke samples the same bristles.
vec3 paint(vec4 original){
  vec2 dims=vec2(textureSize(src,0));
  float scale=max(0.65,dims.y/540.);
  vec2 q=coord*dims/scale;
  float row=floor((q.y+3.*sin(.062*q.x+.03*q.y)+1.2*sin(.21*q.x))/4.);
  float stagger=fract(row*.618034);
  float col=floor(q.x/13.+stagger);
  float x=(col+.5-stagger)*13.;
  float y=(row+.5)*4.;
  float phase=.062*x+.03*y;
  y-=3.*sin(phase)+1.2*sin(.21*x);
  float ink=fract((col+row*13.)*(stagger+.37));
  vec2 axis=vec2(1.,-.186*cos(phase)-.252*cos(.21*x));
  vec3 sum=original.rgb*.45;
  float weights=.45;
  for(int i=-2;i<=2;i++){
    vec4 dab=texture2D(src,(vec2(x,y)+float(i)*2.4*axis)*scale/dims);
    // Reject unrelated values across edges and transparent cutouts.
    vec3 d=(original.rgb-dab.rgb)/(vec3(.22)+original.rgb+dab.rgb);
    float w=max(0.,1.-abs(original.a-dab.a)*8.)/(1.+dot(d,d)*3.);
    sum+=dab.rgb*w;
    weights+=w;
  }
  return mix(original.rgb,(sum/weights)*(.84+.32*ink),painterly);
}
#endif
#ifdef VIGNETTE
uniform float vignette;
#endif
#ifdef GRADE
uniform float contrast,saturation;
#endif
#ifdef GRAIN
uniform float grain,grainFrame;
// Integer hash (PCG3D), exact on every GPU.
float grainAt(uvec3 v){
  v=v*1664525u+1013904223u;
  v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;
  v^=v>>16u;
  v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;
  // Two uniform samples make a triangular distribution centred on zero.
  return (float(v.x>>8u)+float(v.y>>8u))/16777216.-1.;
}
#endif
void main(){
  vec4 c=texture2D(src,coord);
  #ifdef PAINTERLY
    c.rgb=paint(c);
  #endif
  #ifdef SHAFTS
    // Screen-space scattering from visible highlights toward the light.
    vec3 scatter=vec3(0.);
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    for(int i=0;i<32;i++){
      float t=(float(i)+jitter)/32.;
      vec2 uv=mix(coord,rayOrigin,t*.96);
      vec3 l=texture2D(src,uv).rgb;
      float source=1.-smoothstep(.04,.18,length(uv-rayOrigin));
      scatter+=max(l-vec3(cutoff),vec3(0.))*source*(1.-t);
    }
    c.rgb+=scatter*(rays/16.);
  #endif
  #ifdef BLOOM
    vec4 weights=mix(vec4(.63,.25,.09,.03),vec4(.06,.14,.3,.5),radius);
    c.rgb+=strength*(weights.x*texture2D(nearGlow,coord).rgb+
      weights.y*texture2D(midGlow,coord).rgb+
      weights.z*texture2D(farGlow,coord).rgb+
      weights.w*texture2D(haze,coord).rgb);
  #endif
  #ifdef VIGNETTE
    // Lens falloff on scene light, so bright corners roll off through tone mapping.
    c.rgb*=1.-vignette*smoothstep(.3,1.,length(coord-.5)*1.414214);
  #endif
  #ifdef METER
    c.rgb*=texture2D(meter,vec2(.5)).r;
  #endif
  gl_FragColor=vec4(clamp(c.rgb,0.,65504.),clamp(c.a,0.,1.));
  #include <tonemapping_fragment>
  #ifdef GRADE
    // The alpha the ungraded pixel gets: the grade never changes coverage.
    vec3 shown=linearToOutputTexel(gl_FragColor).rgb;
    float alpha=max(gl_FragColor.a,max(max(shown.r,shown.g),shown.b));
    vec3 graded=clamp(gl_FragColor.rgb,0.,1.);
    // The colour is premultiplied. Grade it under its coverage, so an edge
    // keeps its weight and an empty pixel stays empty.
    float cover=max(gl_FragColor.a,max(max(graded.r,graded.g),graded.b));
    if(cover>0.){
      graded/=cover;
      graded=max(mix(vec3(dot(graded,vec3(.2126,.7152,.0722))),graded,saturation),0.);
      // Pivot on linear middle grey. Black stays black, except at contrast 0:
      // flat middle grey, written out because pow(0,0) is undefined.
      graded=contrast>0.?min(.18*pow(graded/.18,vec3(contrast)),1.):vec3(.18);
      gl_FragColor.rgb=graded*cover;
    }
  #endif
  #include <colorspace_fragment>
  #ifdef GRAIN
    // Scale by coverage so an empty transparent canvas stays empty.
    float peak=max(max(gl_FragColor.r,gl_FragColor.g),gl_FragColor.b);
    float luma=dot(clamp(gl_FragColor.rgb,0.,1.),vec3(.2126,.7152,.0722));
    float noise=grainAt(uvec3(uvec2(gl_FragCoord.xy),uint(grainFrame)));
    gl_FragColor.rgb=max(gl_FragColor.rgb+noise*grain*.16*(1.-.5*luma)*max(clamp(c.a,0.,1.),min(peak,1.)),0.);
  #endif
  // Preserve additive light even over a transparent canvas.
  #ifdef GRADE
    gl_FragColor.a=alpha;
  #else
    gl_FragColor.a=max(gl_FragColor.a,max(max(gl_FragColor.r,gl_FragColor.g),gl_FragColor.b));
  #endif
}`;

// One sample of a motion-blurred frame, weighted into the mean.
const sampleShader = `
varying vec2 coord;
uniform sampler2D src;
uniform float weight;
void main(){
  gl_FragColor=texture2D(src,coord)*weight;
}`;

// Small projection shifts collect four subpixel phases in live playback.
// History is accumulated on the unjittered pixel lattice. Project into the
// previous frame and reject individual bilinear taps on a different surface.
// No object velocity buffer: attenuate changes inside the local colour range.
const temporalShader = `
uniform sampler2D src;
uniform sampler2D history;
uniform sampler2D currentDepth;
uniform sampler2D previousDepth;
uniform bool movingMSAA;
uniform mat4 reprojection;
uniform mat4 inverseProjection;
uniform float feedback;
float eyeDepth(float z){
  vec4 eye=inverseProjection*vec4(0.,0.,z,1.);
  return -eye.z/eye.w;
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  ivec2 limit=textureSize(src,0)-1;
  vec4 c=texelFetch(src,p,0);
  float depth=texelFetch(currentDepth,p,0).r;
  gl_FragDepth=depth;
  gl_FragColor=c;
  if(feedback<=0.) return;
  vec2 size=vec2(limit+1);
  vec4 old=reprojection*vec4(gl_FragCoord.xy*2./size-1.,depth*2.-1.,1.);
  if(old.w<=0. || any(greaterThan(abs(old.xyz),vec3(old.w)))) return;
  vec2 prev=(old.xy/old.w*.5+.5)*size-.5;
  ivec2 origin=ivec2(floor(prev));
  vec2 frac=fract(prev);
  float expected=eyeDepth(old.z/old.w);
  vec3 prior=vec3(0.);
  float support=0.;
  for(int y=0;y<2;y++) for(int x=0;x<2;x++){
    ivec2 q=origin+ivec2(x,y);
    if(any(lessThan(q,ivec2(0))) || any(greaterThan(q,limit))) continue;
    float saved=texelFetch(previousDepth,q,0).r;
    if((saved==1.)!=(depth==1.)) continue;
    if(depth<1. && abs(eyeDepth(saved*2.-1.)-expected)>.01*abs(expected)) continue;
    vec2 weight=mix(1.-frac,frac,vec2(x,y));
    float w=weight.x*weight.y;
    prior+=w*texelFetch(history,q,0).rgb;
    support+=w;
  }
  if(support<.001) return;
  prior/=support;
  vec3 lo=c.rgb, hi=c.rgb;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec3 s=texelFetch(src,clamp(p+ivec2(x,y),ivec2(0),limit),0).rgb;
    lo=min(lo,s); hi=max(hi,s);
  }
  float difference=length(c.rgb-prior)/max(.01,length(hi-lo));
  float weight=feedback*support*(1.-.65*smoothstep(.35,1.,difference));
  // MSAA resolves coverage before this pass. A single depth cannot
  // reproject mixed leaf/sky samples, even if the depth test succeeded.
  if(movingMSAA){
    float contrast=length(hi-lo)/max(1.,length(hi));
    weight*=1.-smoothstep(.1,.25,contrast);
  }
  gl_FragColor=vec4(mix(c.rgb,clamp(prior,lo,hi),weight),c.a);
}`;

function temporalPass(
  target: (depth: boolean) => THREE.WebGLRenderTarget,
  strength: number,
  depth: THREE.DepthTexture,
  multisampled: boolean,
) {
  const movingMSAA = { value: false };
  function buffer() {
    const rt = target(true);
    rt.depthTexture = new THREE.DepthTexture(1, 1);
    return rt;
  }
  const previousDepth = { value: depth },
    reprojection = { value: new THREE.Matrix4() },
    inverseProjection = { value: new THREE.Matrix4() };
  const previousVP = new THREE.Matrix4(),
    delta = new THREE.Matrix4();
  let read = buffer(),
    write = buffer();
  const history = { value: read.texture },
    src = { value: read.texture },
    feedback = { value: 0 };
  const shader = new THREE.ShaderMaterial({
    uniforms: {
      history,
      src,
      feedback,
      currentDepth: { value: depth },
      previousDepth,
      movingMSAA,
      reprojection,
      inverseProjection,
    },
    vertexShader,
    fragmentShader: temporalShader,
    depthFunc: THREE.AlwaysDepth,
    toneMapped: false,
  });
  const view = new THREE.Matrix4(),
    projection = new THREE.Matrix4(),
    inverse = new THREE.Matrix4();
  let lastTime = NaN,
    phase = 0;
  return {
    begin(
      camera: THREE.Camera,
      size: THREE.Vector2,
      time: number,
      previousTime?: number,
    ) {
      camera.updateWorldMatrix(true, false);
      delta.copy(view).invert().multiply(camera.matrixWorld);
      const m = delta.elements;
      const still =
        view.equals(camera.matrixWorld) &&
        projection.equals(camera.projectionMatrix);
      const zoom = camera.projectionMatrix.elements[0] / projection.elements[0];
      // A jump of a scene unit or a turn of ~15 degrees is treated as a cut.
      const valid =
        previousTime === lastTime &&
        time > lastTime &&
        time - lastTime <= 0.15 &&
        read.width === size.x &&
        read.height === size.y &&
        Math.hypot(m[12], m[13], m[14]) < 1 &&
        m[0] + m[5] + m[10] > 2.93 &&
        projection.elements[11] === camera.projectionMatrix.elements[11] &&
        Math.abs(zoom - 1) < 0.05;
      lastTime = NaN; // Failed or discontinuous draws cannot seed the next one.
      feedback.value = valid ? strength : 0;
      if (!valid) phase = 0;
      view.copy(camera.matrixWorld);
      projection.copy(camera.projectionMatrix);
      inverseProjection.value.copy(inverse);
      inverse.copy(camera.projectionMatrixInverse);
      if (valid && !still)
        reprojection.value.copy(previousVP).multiply(view).multiply(inverse);
      else reprojection.value.identity();
      previousVP.multiplyMatrices(projection, camera.matrixWorldInverse);
      // Preserve the current MSAA sample pattern during a pan. Jitter
      // otherwise shifts narrow geometry by half a pixel between frames.
      movingMSAA.value = multisampled && !still;
      if (valid && !movingMSAA.value) {
        const dx = phase === 0 || phase === 3 ? -0.25 : 0.25;
        const dy = phase < 2 ? -0.25 : 0.25;
        phase = (phase + 1) % 4;
        const p = camera.projectionMatrix.elements;
        const offset = (camera as THREE.PerspectiveCamera).isPerspectiveCamera
          ? 8
          : 12;
        p[offset] = p[offset] + (2 * dx) / size.x;
        p[offset + 1] = (p[offset + 1] ?? 0) + (2 * dy) / size.y;
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      }
    },
    restore(camera: THREE.Camera) {
      camera.projectionMatrix.copy(projection);
      camera.projectionMatrixInverse.copy(inverse);
    },
    resolve(
      input: THREE.WebGLRenderTarget,
      time: number,
      draw: (shader: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) => void,
    ) {
      src.value = input.texture;
      history.value = feedback.value ? read.texture : input.texture;
      previousDepth.value = (feedback.value && read.depthTexture) || depth;
      write.setSize(input.width, input.height);
      draw(shader, write);
      [read, write] = [write, read];
      lastTime = time;
      return read;
    },
    dispose() {
      read.dispose();
      write.dispose();
      shader.dispose();
    },
  };
}

export function createPostprocess(
  renderer: THREE.WebGLRenderer,
  options: Postprocess,
  volumes?: readonly VolumeSpec[],
  mark?: (phase: "volume" | "finish") => void,
) {
  if (
    !renderer.extensions.has("EXT_color_buffer_float") &&
    !renderer.extensions.has("EXT_color_buffer_half_float")
  )
    throw new Error("postprocess requires WebGL floating-point colour buffers");
  const target = (depthBuffer = false) =>
    new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer,
    });
  const hdr = target(true);
  const volume = volumes?.length
    ? createVolumeRenderer(renderer, volumes)
    : undefined;
  const weightTAA = options.motionBlur ? 0 : options.temporal;
  hdr.samples = options.samples === 4 ? 4 : 0;
  const indirect = Boolean(options.ao || options.bounce);
  const depth = Boolean(
    options.waterFog?.[0] ||
    options.aperture ||
    indirect ||
    volume ||
    weightTAA,
  );
  const focus = { value: options.focus ?? 1 };
  const fog = options.fog
    ? new THREE.FogExp2(
        new THREE.Color(...(options.fogColor ?? ([0.65, 0.75, 0.85] as const))),
        options.fog,
      )
    : null;
  if (depth) hdr.depthTexture = new THREE.DepthTexture(1, 1);
  const temporal =
    weightTAA && hdr.depthTexture
      ? temporalPass(target, weightTAA, hdr.depthTexture, hdr.samples > 0)
      : undefined;
  const inverseProjection = new THREE.Matrix4();
  const highlights = options.bloom > 0 ? target() : undefined;
  const levels = Array.from({ length: options.bloom > 0 ? 4 : 0 }, () => ({
    horizontal: target(),
    vertical: target(),
  }));
  // Motion blur: the mean of the scene at several times, in scene-linear
  // light before anything else reads it. Nothing is made without the field.
  const weight = { value: 1 };
  const shutterInput = { value: hdr.texture };
  const shutter = options.motionBlur
    ? {
        mean: target(),
        shader: new THREE.ShaderMaterial({
          vertexShader,
          fragmentShader: sampleShader,
          uniforms: { src: shutterInput, weight },
          blending: THREE.CustomBlending,
          blendEquation: THREE.AddEquation,
          blendSrc: THREE.OneFactor,
          blendDst: THREE.OneFactor,
          blendSrcAlpha: THREE.OneFactor,
          blendDstAlpha: THREE.OneFactor,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        }),
      }
    : undefined;
  const base = { value: hdr.texture };
  const src = { value: hdr.texture };
  const stepUV = new THREE.Vector2();
  const extract = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: extractShader,
    uniforms: { src, cutoff: { value: options.threshold } },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const blur = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: blurShader,
    uniforms: { src, stepUV: { value: stepUV } },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  function makeLens(depthMap: THREE.DepthTexture) {
    const horizontal = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      count: 2,
    });
    const vertical = target();
    const pass = (
      to: THREE.WebGLRenderTarget,
      depthTexture: THREE.Texture,
    ) => ({
      to,
      shader: new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader: lensShader,
        defines: to === horizontal ? { HORIZONTAL: 1 } : {},
        uniforms: {
          src,
          inverseProjection: { value: inverseProjection },
          depthMap: { value: depthTexture },
          focus,
          aperture: { value: options.aperture },
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    });
    return [
      pass(horizontal, depthMap),
      pass(vertical, horizontal.textures[1] as THREE.Texture),
    ];
  }
  const dof =
    options.aperture && hdr.depthTexture ? makeLens(hdr.depthTexture) : [];
  const waterPlane = new THREE.Vector4();
  if (options.waterFog?.[0]) {
    dof.unshift({
      to: target(),
      shader: new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader: waterShader,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          src,
          depthMap: { value: hdr.depthTexture },
          inverseProjection: { value: inverseProjection },
          density: { value: options.waterFog[0] },
          waterPlane: { value: waterPlane },
          tint: {
            value: new THREE.Color(
              ...(options.fogColor ?? ([0.01, 0.19, 0.25] as const)),
            ),
          },
        },
      }),
    });
  }
  if (indirect)
    dof.unshift(
      {
        to: target(),
        shader: new THREE.ShaderMaterial({
          vertexShader,
          fragmentShader: indirectShader,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          uniforms: {
            src,
            depthMap: { value: hdr.depthTexture },
            inverseProjection: { value: inverseProjection },
            reach: { value: options.reach ?? 0.4 },
            ao: { value: options.ao ?? 0 },
            bounce: { value: options.bounce ?? 0 },
          },
        }),
      },
      {
        to: target(),
        shader: new THREE.ShaderMaterial({
          vertexShader,
          fragmentShader: combineIndirect,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          uniforms: {
            src,
            base,
            depthMap: { value: hdr.depthTexture },
            inverseProjection: { value: inverseProjection },
          },
        }),
      },
    );
  // Reuse the same two scratch buffers. Each gather reads the previous
  // composite, and each combine reads the original scene-linear base.
  const passes = dof.slice();
  if (indirect) {
    for (let i = 1; i < (options.bounces ?? 1); i++)
      passes.unshift(...dof.slice(0, 2));
  }
  const graded =
    (options.contrast ?? 1) !== 1 || (options.saturation ?? 1) !== 1;
  const grainFrame = { value: 0 };
  const meter = options.autoexposure
    ? {
        to: target(),
        shader: new THREE.ShaderMaterial({
          vertexShader,
          fragmentShader: meterShader,
          depthWrite: false,
          depthTest: false,
          toneMapped: false,
          uniforms: { src, amount: { value: options.autoexposure } },
        }),
      }
    : undefined;
  const output = new THREE.ShaderMaterial({
    defines: {
      ...(meter ? { METER: 1 } : {}),
      ...(levels.length ? { BLOOM: 1 } : {}),

      ...(options.rays ? { SHAFTS: 1 } : {}),
      ...(options.painterly ? { PAINTERLY: 1 } : {}),
      ...(options.vignette ? { VIGNETTE: 1 } : {}),
      ...(graded ? { GRADE: 1 } : {}),
      ...(options.grain ? { GRAIN: 1 } : {}),
    },
    vertexShader,
    fragmentShader: outputShader,
    uniforms: {
      src,
      meter: { value: meter?.to.texture },
      rays: { value: options.rays ?? 0 },
      cutoff: { value: options.threshold },
      rayOrigin: {
        value: new THREE.Vector2(
          ...(options.rayOrigin ?? ([0.5, 0.8] as const)),
        ),
      },
      nearGlow: { value: levels[0]?.vertical.texture },
      midGlow: { value: levels[1]?.vertical.texture },
      farGlow: { value: levels[2]?.vertical.texture },
      haze: { value: levels[3]?.vertical.texture },
      strength: { value: options.bloom },
      radius: { value: options.radius },
      painterly: { value: options.painterly ?? 0 },
      vignette: { value: options.vignette ?? 0 },
      contrast: { value: options.contrast ?? 1 },
      saturation: { value: options.saturation ?? 1 },
      grain: { value: options.grain ?? 0 },
      grainFrame,
    },
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blur);
  quad.frustumCulled = false;
  const lens = new THREE.OrthographicCamera();
  const size = new THREE.Vector2();
  return {
    /** Draws the frame at `time`. With `motionBlur` and a `moving` scene it
     *  is the mean of the scene at `motionBlurTimes`, and the scene is left
     *  standing at `time`. Without either the scene is drawn once, as it
     *  stands. */
    render(
      scene: THREE.Scene,
      camera: THREE.Camera,
      time = 0,
      moving?: MotionShutter,
      // Only live playback passes the time just before the clock advanced.
      // A still, exact seek or export must be independent of past frames.
      previousTime?: number,
    ) {
      const previousFog = scene.fog;
      if (options.rackFocus || options.focusOn)
        focus.value = focusAt(options, camera, time);
      grainFrame.value = grainFrameAt(time);
      const original = renderer.getRenderTarget();
      const tone = renderer.toneMapping,
        exposure = renderer.toneMappingExposure;
      renderer.getDrawingBufferSize(size);
      if (!size.x || !size.y) return;
      const times =
        shutter && moving
          ? motionBlurTimes(time, options.motionBlur, moving.since)
          : [time];
      let standing = time;
      temporal?.begin(camera, size, time, previousTime);
      try {
        hdr.setSize(size.x, size.y);
        if (fog) scene.fog = fog;
        let image = hdr;
        for (const [index, at] of times.entries()) {
          // (A frame drawn once is not posed: it stands at its time.)
          if (times.length > 1) {
            standing = at;
            moving?.pose(at);
          }
          if (volume) mark?.("volume");
          volume?.updateLights?.(scene, camera);
          if (volume) mark?.("finish");
          if (volume)
            mirrorVolumes.set(
              scene,
              (eye, input, plane) =>
                volume.render(input, eye, at, true, undefined, plane).texture,
            );
          renderer.setRenderTarget(hdr);
          renderer.render(scene, camera);
          if (volume) mark?.("volume");
          const sample =
            volume?.render(hdr, camera, at, false, previousTime) ?? hdr;
          if (volume) mark?.("finish");
          if (!shutter || times.length === 1) {
            image = sample;
            break;
          }
          shutterInput.value = sample.texture;
          // The first sample replaces what the mean held; the rest add.
          shutter.mean.setSize(size.x, size.y);
          shutter.shader.blending =
            index === 0 ? THREE.NoBlending : THREE.CustomBlending;
          weight.value = 1 / times.length;
          quad.material = shutter.shader;
          const clears = renderer.autoClear;
          renderer.autoClear = false;
          try {
            renderer.setRenderTarget(shutter.mean);
            renderer.render(quad, lens);
          } finally {
            renderer.autoClear = clears;
          }
          image = shutter.mean;
        }
        // The depth and the projection are the last sample's: the frame's own.
        inverseProjection.copy(camera.projectionMatrixInverse);
        if (options.waterFog?.[0])
          waterPlaneAt(waterPlane, camera, options.waterFog[1]);
        base.value = image.texture;
        for (const { to, shader } of passes) {
          quad.material = shader;
          to.setSize(size.x, size.y);
          src.value = image.texture;
          renderer.setRenderTarget(to);
          renderer.render(quad, lens);
          image = to;
        }
        if (meter) {
          quad.material = meter.shader;
          src.value = image.texture;
          renderer.setRenderTarget(meter.to);
          renderer.render(quad, lens);
        }
        if (temporal && previousTime !== undefined && time > previousTime)
          image = temporal.resolve(image, time, (shader, to) => {
            quad.material = shader;
            renderer.setRenderTarget(to);
            renderer.render(quad, lens);
          });
        let input = image;
        if (highlights) {
          highlights.setSize(Math.ceil(size.x / 2), Math.ceil(size.y / 2));
          quad.material = extract;
          src.value = image.texture;
          renderer.setRenderTarget(highlights);
          renderer.render(quad, lens);
          input = highlights;
        }
        quad.material = blur;
        for (const { horizontal, vertical } of levels) {
          const divisor = input === highlights ? 1 : 2;
          const w = Math.ceil(input.width / divisor),
            h = Math.ceil(input.height / divisor);
          horizontal.setSize(w, h);
          vertical.setSize(w, h);
          src.value = input.texture;
          stepUV.set(1 / w, 0);
          renderer.setRenderTarget(horizontal);
          renderer.render(quad, lens);
          src.value = horizontal.texture;
          stepUV.set(0, 1 / h);
          renderer.setRenderTarget(vertical);
          renderer.render(quad, lens);
          input = vertical;
        }
        src.value = image.texture;
        renderer.setRenderTarget(original);
        renderer.toneMapping = {
          aces: THREE.ACESFilmicToneMapping,
          reinhard: THREE.ReinhardToneMapping,
          linear: THREE.LinearToneMapping,
        }[options.tone];
        renderer.toneMappingExposure = exposureAt(options, time);
        quad.material = output;
        renderer.render(quad, lens);
      } finally {
        if (volume) mirrorVolumes.delete(scene);
        // Whatever stopped the samples, the scene stands at the frame's time.
        if (standing !== time) moving?.pose(time);
        temporal?.restore(camera);
        scene.fog = previousFog;
        renderer.setRenderTarget(original);
        renderer.toneMapping = tone;
        renderer.toneMappingExposure = exposure;
      }
    },
    dispose() {
      volume?.dispose();
      hdr.dispose();
      temporal?.dispose();
      shutter?.mean.dispose();
      shutter?.shader.dispose();
      for (const { to, shader } of dof) {
        to.dispose();
        shader.dispose();
      }
      extract.dispose();
      meter?.to.dispose();
      meter?.shader.dispose();
      highlights?.dispose();
      for (const { horizontal, vertical } of levels) {
        horizontal.dispose();
        vertical.dispose();
      }
      quad.geometry.dispose();
      blur.dispose();
      output.dispose();
    },
  };
}
