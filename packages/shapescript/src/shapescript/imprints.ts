import type { GlslParams } from "./glslMaterial";

export interface Imprint {
  response: GlslParams;
  events: {
    start: number;
    x: number;
    z: number;
    radius: number;
    strength: number;
    wet: boolean;
  }[];
}

// A short, immutable log is cheaper than a texture per object. Each event
// has compact spatial support. Reconstruct its state from the absolute clock,
// so a seek costs the same as sequential playback. Only two uniform arrays,
// shared by the surface, vertex and shadow programs.
export function imprintKernel(source: string, imprint: Imprint) {
  const { events, response } = imprint;
  const marks = new Float32Array(4 * 32);
  const times = new Float32Array(2 * 32);
  events.forEach(({ start, x, z, radius, strength, wet }, i) => {
    marks.set([x, z, 1 / radius, strength], 4 * i);
    times.set([start, wet ? 0 : 1], 2 * i);
  });
  return {
    uniforms: {
      markResponse: { value: response },
      markCount: { value: events.length },
      markDisks: { value: marks },
      markTimes: { value: times },
    },
    source: `
uniform vec4 markResponse;
uniform int markCount;
uniform vec4 markDisks[32];
uniform vec2 markTimes[32];
${source.replace("shade(", "unmarkedSurface(")}
Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
  Surface value = unmarkedSurface(p,n,base,params,time);
  float untouched=1., dry=1.;
  for(int i=0; i<32; ++i){
    if(i>=markCount) break;
    float t=(time-markTimes[i].x)/markResponse.w;
    if(t<0. || t>=1.) continue;
    vec4 disk=markDisks[i];
    vec2 offset=(p.xz-disk.xy)*disk.z;
    float r2=dot(offset,offset);
    if(r2>=1.) continue;
    float amount=disk.w*(1.-smoothstep(.0,1.,t))*(1.-smoothstep(.12,1.,r2));
    dry*=1.-amount;
    untouched*=1.-amount*markTimes[i].y;
  }
  float up=smoothstep(.35,.85,n.y);
  value.rgb*=1.-up*(1.-dry)*markResponse.y;
  value.rough=mix(value.rough,markResponse.z,up*(1.-dry));
  value.w-=up*(1.-untouched)*markResponse.x;
  return value;
}
`,
  };
}
