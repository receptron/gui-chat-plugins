import {
  faceDirection,
  materialColor,
  mix,
  modelScale,
  normalView,
  positionLocal,
  positionView,
  uniform,
  wgslFn,
  smoothstep,
} from "three/tsl";
import {
  noiseDrawnOn,
  noiseOf,
  noiseUniforms,
  NOISE_BLEND,
  NOISE_CELL_EDGE,
  NOISE_OCTAVES,
} from "../../src/shapescript/noise";
import { bump } from "./wgsl-material.mjs";

// Match the seed bits, octave order and interpolation of noise.ts. Hashing
// signed grid coordinates as unsigned words also keeps negative positions stable.
const noiseValue = wgslFn(`fn patternValue(p:vec3f,seed:u32,mode:u32)->f32{
  if(mode==2u){
    let c=floor(p);
    var f=vec2f(9.);
    for(var i=0;i<27;i++){
      let o=c+vec3f(vec3i(i%3,i/3%3,i/9))-1.;
      let h=latticeHash(vec3i(o),seed);
      let d=distance(p,o+vec3f((vec3u(h)>>vec3u(8,16,24))&vec3u(255))/256.);
      f=select(vec2f(f.x,min(f.y,d)),vec2f(d,f.x),d<f.x);
    }
    return exp(-${NOISE_CELL_EDGE}.*(f.y-f.x));
  }
  var sum=0.;
  var total=0.;
  var weight=1.;
  var q=p;
  for(var i=0u;i<${NOISE_OCTAVES}u;i++){
    let a=vec3i(floor(q));
    let u=smoothstep(vec3f(0.),vec3f(1.),fract(q));
    let s=seed+i*0x9e3779b9u;
    let x=vec3i(1,0,0);
    let y=vec3i(0,1,0);
    let z=vec3i(0,0,1);
    let low=mix(mix(lattice(a,s),lattice(a+x,s),u.x),mix(lattice(a+y,s),lattice(a+x+y,s),u.x),u.y);
    let high=mix(mix(lattice(a+z,s),lattice(a+x+z,s),u.x),mix(lattice(a+y+z,s),lattice(a+x+y+z,s),u.x),u.y);
    sum+=weight*mix(low,high,u.z);
    total+=weight;
    weight*=.5;
    q*=2.;
  }
  if(mode==1u){return exp(-6.*abs(sin(dot(p,vec3f(1.,.55,.35))*3.+9.*sum/total)));}
  return sum/total;
}
fn latticeHash(p:vec3i,seed:u32)->u32{
 let v=bitcast<vec3u>(p)*vec3u(0x8da6b343u,0xd8163841u,0xcb1ab31fu);
 var h=v.x^v.y^v.z^seed;
 h=(h^(h>>16u))*0x7feb352du;
 h=(h^(h>>15u))*0x846ca68bu;
 return h^(h>>16u);
}
fn lattice(p:vec3i,seed:u32)->f32{return f32(latticeHash(p,seed)>>8u)/16777216.;}
`);

const prepared = new WeakSet();
export function prepareNoise(material) {
  if (prepared.has(material)) return true;
  const noise = noiseOf(material);
  if (
    !noise ||
    !noiseDrawnOn(material) ||
    material.customProgramCacheKey() !== "shapescript-noise-1"
  )
    return false;
  if (material.colorNode || material.normalNode) return true;
  const { colour, shape, seed } = noiseUniforms(noise);
  // Three copies enumerable overrides when constructing the node material.
  // Keep per-material nodes distinct instead of reusing WebGL’s shared key.
  material.customProgramCacheKey = () => "wgsl-noise-" + material.id;
  prepared.add(material);
  const key = uniform(seed, "uint"),
    mode = uniform(
      noise.pattern === "cells" ? 2 : noise.pattern === "vein" ? 1 : 0,
      "uint",
    );
  const p = positionLocal.mul(modelScale.max(1e-6)).mul(uniform(shape.x));
  const width = p.fwidth();
  const seen = smoothstep(0.5, 2, width.x.max(width.y).max(width.z)).oneMinus();
  const sample = (q) => noiseValue(q, key, mode).toVar();
  const value = sample(p);
  if (noise.color)
    material.colorNode = mix(
      materialColor.rgb,
      uniform(colour).rgb,
      mix(0.5, smoothstep(...NOISE_BLEND, value), seen),
    );
  if (noise.bump > 0) {
    const slope = (delta) =>
      sample(p.add(delta)).sub(value).mul(seen).mul(uniform(shape.y));
    material.normalNode = bump(
      positionView,
      normalView,
      slope(p.dFdx()),
      slope(p.dFdy()),
      faceDirection,
    );
  }
  return true;
}
