import * as THREE from "three";
import { scatterRandom } from "./scatter";

export type WaveOptions = {
  resolution: number;
  damping: number;
  propagation: number;
  caustics: number;
  foam: number;
  spray: number;
  style: string;
  events: {
    time: number;
    x: number;
    z: number;
    radius: number;
    strength: number;
  }[];
};

// Use near-square cells. Cap work on small or fast sheets by reducing
// resolution before the squared Courant numbers sum to one.
export function waveGrid(w: number, h: number, options: WaveOptions) {
  const { resolution, propagation: speed } = options;
  const density = resolution / Math.max(w, h);
  const hz = Math.min(120, Math.max(60, Math.ceil((density * speed) / 0.68)));
  const cells = (size: number) =>
    Math.max(1, Math.floor(size * Math.min(density, (0.68 * hz) / speed)));
  const width = cells(w),
    height = cells(h);
  const courant = (n: number, size: number) =>
    n === 1 ? 0 : ((n * speed) / (hz * size)) ** 2;
  return {
    width,
    height,
    hz,
    weights: new THREE.Vector2(courant(width, w), courant(height, h)),
  };
}

export const waveInputs = new WeakMap<object, WaveOptions>();
const batch = 16;
const stepShader = `
uniform sampler2D stateMap;
uniform vec2 extent, weights;
uniform float drag;
uniform bool resetField, roll, advance;
uniform vec4 hits[${batch}];
uniform int hitCount;
varying vec2 coord;
void main(){
  ivec2 cell=ivec2(gl_FragCoord.xy);
  vec4 state=resetField ? vec4(0.) : texelFetch(stateMap,cell,0);
  if(advance && !resetField){
    ivec2 dx=ivec2(1,0), dz=ivec2(0,1);
    ivec2 edge=textureSize(stateMap,0)-1;
    vec2 xx=texelFetch(stateMap,max(cell-dx,ivec2(0)),0).rb+texelFetch(stateMap,min(cell+dx,edge),0).rb-2.*state.rb;
    vec2 zz=texelFetch(stateMap,max(cell-dz,ivec2(0)),0).rb+texelFetch(stateMap,min(cell+dz,edge),0).rb-2.*state.rb;
    state.ga=drag*state.ga+(.5+.5*drag)*(weights.x*xx+weights.y*zz);
    state.rb+=state.ga;
    if(roll) state=vec4(0.,0.,state.rg);
  }
  vec2 p=(coord-.5)*extent;
  for(int i=0;i<hitCount;i++){
    vec4 hit=hits[i];
    vec2 q=(p-hit.xy)/hit.z;
    float d=dot(q,q);
    // A depressed centre with a raised rim, integrating to zero volume.
    state.r-=hit.w*(1.-d)*exp(-d);
  }
  gl_FragColor=clamp(state,-2.,2.);
}`;

// Each channel pair holds displacement and velocity from impacts in one
// three-second interval. By superposition we can retire a whole interval
// after fading it out, bounding replay without frame-dependent truncation.
export function waveGpu(w: number, h: number, options: WaveOptions) {
  const { width, height, hz, weights } = waveGrid(w, h, options);
  const block = hz * 3;
  const target = () =>
    new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });
  let read = target(),
    write = target();
  // Park completed GPU targets, without a copy or readback. The two
  // working targets are always separate from these three snapshots.
  const checkpoints: { frame: number; buffer: THREE.WebGLRenderTarget }[] = [];
  function clearCheckpoints() {
    for (const entry of checkpoints) entry.buffer.dispose();
    checkpoints.length = 0;
  }
  const stateMap = { value: read.texture };
  waveInputs.set(stateMap, options);
  const hits = Array.from({ length: batch }, () => new THREE.Vector4());
  const extent = { value: new THREE.Vector2(w, h) };
  const uniforms = {
    stateMap,
    extent,
    weights: { value: weights },
    drag: { value: options.damping ** (60 / hz) },
    resetField: { value: true },
    roll: { value: false },
    advance: { value: true },
    hits: { value: hits },
    hitCount: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec2 coord;
    void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: stepShader,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const camera = new THREE.Camera();
  const mixField = { value: new THREE.Vector2() };
  const texel = new THREE.Vector2(1 / width, 1 / height);
  const minRadius = Math.max(w / width, h / height) * 1.25;
  let history = options.events,
    eventCount = history.length;
  let last = -1,
    owner: THREE.WebGLRenderer | undefined;
  const tick = (time: number) => Math.ceil(time * hz - 1e-7);
  function render(renderer: THREE.WebGLRenderer, time: number) {
    const end = Math.floor(time * hz + 1e-7);
    const events = options.events;
    // A tap can insert an earlier event after a seek, or replace the
    // bounded history at capacity. Even a paused frame can now be stale.
    if (history !== events || eventCount !== events.length) {
      clearCheckpoints();
      stateMap.value = read.texture;
      history = events;
      eventCount = events.length;
      if (last !== Infinity) last = -1;
    }
    if (owner !== renderer) {
      clearCheckpoints();
      owner = renderer;
      last = -1;
      if (
        !renderer.extensions.has("EXT_color_buffer_float") &&
        !renderer.extensions.has("EXT_color_buffer_half_float")
      ) {
        console.warn(
          "surface waves require floating-point render targets. Rendering without interactive displacement.",
        );
        mixField.value.set(0, 0);
        last = Infinity;
      }
    }
    if (last === Infinity || end === last) return;
    const currentBlock = Math.floor(end / block) * block;
    const start = Math.max(0, currentBlock - block);
    for (const entry of checkpoints) {
      if (
        entry.frame >= start &&
        entry.frame <= end &&
        (last > end || entry.frame > last)
      ) {
        stateMap.value = entry.buffer.texture;
        last = entry.frame;
      }
    }
    let reset = last < start || last > end;
    let frame = reset ? start : last + 1;
    let index = events.findIndex((e) => tick(e.time) >= start);
    const nextTick = () => tick(events[index]?.time ?? Infinity);
    if (nextTick() > end) {
      mixField.value.set(0, 0);
      last = -1;
      return;
    }
    if (reset) frame = nextTick();
    else while (nextTick() < frame) index++;
    const saved = renderer.getRenderTarget(),
      face = renderer.getActiveCubeFace(),
      level = renderer.getActiveMipmapLevel(),
      xr = renderer.xr.enabled,
      shadow = renderer.shadowMap.autoUpdate;
    try {
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      for (; frame <= end; frame++) {
        uniforms.advance.value = true;
        uniforms.roll.value = frame % block === 0;
        do {
          let count = 0;
          while (count < batch && nextTick() === frame) {
            const e = events[index++];
            if (!e) break;
            hits[count++]?.set(
              e.x,
              e.z,
              Math.max(e.radius, minRadius),
              e.strength * Math.min(0.25, 0.65 * e.radius),
            );
          }
          uniforms.hitCount.value = count;
          uniforms.resetField.value = reset;
          renderer.setRenderTarget(write);
          renderer.render(quad, camera);
          [read, write] = [write, read];
          stateMap.value = read.texture;
          reset = false;
          uniforms.advance.value = false;
        } while (nextTick() === frame);
        // A cold seek starts mid-history. Only the requested block has
        // both channel pairs complete, so never cache its warm-up steps.
        if (frame % hz === 0 && frame >= currentBlock) {
          const reusable =
            checkpoints.length === 3 ? checkpoints.shift() : undefined;
          checkpoints.push({ frame, buffer: read });
          read = reusable?.buffer ?? target();
        }
      }
      mixField.value.set(1, Math.min(1, (block - (end % block)) / hz));
      last = end;
    } finally {
      renderer.setRenderTarget(saved, face, level);
      renderer.xr.enabled = xr;
      renderer.shadowMap.autoUpdate = shadow;
    }
  }
  return {
    render,
    uniforms: {
      waveMap: stateMap,
      waveExtent: extent,
      waveMix: mixField,
      wavePixel: { value: texel },
      waveEffects: { value: new THREE.Vector2(options.caustics, options.foam) },
      waveStyle: {
        value: ["realistic", "ink", "lava", "neon", "ice"].indexOf(
          options.style,
        ),
      },
    },
    dispose() {
      clearCheckpoints();
      read.dispose();
      write.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
}

export const waveShader = `
uniform vec2 waveExtent, waveMix;
uniform sampler2D waveMap;
uniform float waveVisible;
float waveHeight(vec2 coord){
  return waveMix.x>0. && waveVisible>0. ? dot(texture2D(waveMap,coord).rb,waveMix) : 0.;
}
`;

export const waveLighting = `
#define WAVE_LIGHTING
uniform vec2 wavePixel, waveEffects;
uniform int waveStyle;
vec2 waveGradient(vec2 p) {
  vec2 center=p/waveExtent+.5;
  vec2 dx=vec2(wavePixel.x,0.), dz=vec2(0.,wavePixel.y);
  vec2 delta=vec2(waveHeight(center+dx)-waveHeight(center-dx),
                  waveHeight(center+dz)-waveHeight(center-dz));
  return delta/(2.*wavePixel*waveExtent);
}
// The distance between the closest two moving foci draws an irregular
// network of light. Warp it with both the swell and local wave normals.
float waveWeb(vec2 p,vec2 gradient){
  vec2 q=2.3*p+.19*gust(.81*p+seaTime*.16)+.6*gradient;
  vec2 cell=floor(q);
  float first=8.,second=8.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 tile=vec2(i,j);
    vec2 k=cell+tile;
    vec2 phase=fract(sin(vec2(dot(k,vec2(19.1,37.2)),dot(k,vec2(41.6,11.2))))*2379.);
    vec2 d=tile+.5+.39*sin(6.283*phase+seaTime*vec2(.8,-.63))-fract(q);
    float r=dot(d,d);
    second=min(second,max(first,r));
    first=min(first,r);
  }
  float gap=sqrt(second)-sqrt(first);
  float blur=length(fwidth(q));
  float width=.07+.5*blur;
  return (.07/width)*exp(-gap/width)*(1.-smoothstep(.12,.55,blur));
}
// Near vertical incidence, Snell's law gives the bed hit at
// p + depth*(1 - 1/ior)*gradient(h). Its Jacobian maps a unit patch
// of light to an area on the bed. Smaller areas receive more light.
// Estimate the source position with one inverse step and take centred
// differences over at least two cells to avoid resolving grid noise.
float waveFocus(vec2 ground,vec2 gradient,float travel){
  vec2 center=(ground-travel*gradient)/waveExtent+.5;
  vec2 span=max(2.*wavePixel*waveExtent,1.5*fwidth(ground));
  vec2 dx=vec2(span.x/waveExtent.x,0.);
  vec2 dz=vec2(0.,span.y/waveExtent.y);
  float h=waveHeight(center);
  float xx=(waveHeight(center+dx)+waveHeight(center-dx)-2.*h)/(span.x*span.x);
  float zz=(waveHeight(center+dz)+waveHeight(center-dz)-2.*h)/(span.y*span.y);
  float xz=(waveHeight(center+dx+dz)+waveHeight(center-dx-dz)
           -waveHeight(center+dx-dz)-waveHeight(center-dx+dz))/(4.*span.x*span.y);
  float area=(1.+travel*xx)*(1.+travel*zz)-travel*travel*xz*xz;
  // Bound peaks at ray crossings and leave some diffuse fill in shadows.
  return max(-.5,inversesqrt(.13+.87*area*area)-1.);
}
vec3 waveColor(vec3 light,vec2 p,vec2 gradient,float height){
  float energy=length(gradient)+abs(height)*3.;
  float edge=smoothstep(.025,.24,energy);
  float web=waveStyle==2 ? waveWeb(p,gradient) : 0.;
  vec3 hue=light;
  if(waveStyle==1) {
    float aa=max(.02,.5*fwidth(edge));
    float band=smoothstep(.38-aa,.38+aa,edge)-smoothstep(.68-aa,.68+aa,edge);
    hue=mix(vec3(.015,.043,.094)+.28*light,vec3(.96,.86,.64),band);
  } else if(waveStyle==2){
    float heat=clamp(edge+.35*web,0.,1.);
    hue=.1*light+vec3(.09,.009,.006)+vec3(2.6*heat,.66*heat*heat,.03*heat);
  } else if(waveStyle==3){
    hue=.14*light+vec3(.018,.005,.062)+mix(vec3(0.,1.6,2.),vec3(2.,.03,.7),smoothstep(.55,1.,edge))*edge;
  } else if(waveStyle==4){
    hue=.52*light+vec3(.1,.34,.54)+vec3(.64,.78,.85)*smoothstep(.42,.55,edge);
  }
  float footprint=length(fwidth(p));
  float bubbles=clamp(.5+.28*(1.-smoothstep(.02,.07,footprint))*gust(p*5.+seaTime*.35).x
                       +.19*(1.-smoothstep(.006,.03,footprint))*gust(p*13.-seaTime*.21).y,0.,1.);
  float foam=waveEffects.y*smoothstep(.11,.39,energy+.12*bubbles-.06);
  return mix(hue,vec3(.88,.97,1.)*(.67+.42*bubbles),foam);
}
`;

// Closed-form ballistic particles keep spray independent of the frame rate.
// Only bounded, recently launched droplets occupy vertex storage.
export function waveSpray(options: WaveOptions, seed: number) {
  const capacity = 2048;
  const points = new THREE.BufferAttribute(new Float32Array(3 * capacity), 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", points);
  geometry.setDrawRange(0, 0);
  const material = new THREE.PointsMaterial({
    color: 0xc3edff,
    size: 0.027,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  const object = new THREE.Points(geometry, material);
  object.frustumCulled = false;
  object.userData.skipProbe = true;
  function update(time: number) {
    let count = 0;
    for (let i = options.events.length - 1; i >= 0 && count < capacity; i--) {
      const e = options.events[i];
      if (!e) continue;
      const age = time - e.time;
      if (age < 0) continue;
      if (age > 1) break;
      const random = scatterRandom(seed + i);
      const strength = Math.abs(e.strength);
      const n = Math.round(36 * options.spray * strength);
      for (let j = 0; j < n && count < capacity; j++) {
        const angle = random() * Math.PI * 2;
        const distance =
          e.radius * (0.5 + 0.5 * random()) +
          age * (0.3 + random() * 1.6) * strength;
        const y =
          age * ((1.1 + 3.5 * random()) * Math.sqrt(strength) - 4.905 * age);
        if (y > 0)
          points.setXYZ(
            count++,
            e.x + Math.cos(angle) * distance,
            y,
            e.z + Math.sin(angle) * distance,
          );
      }
    }
    geometry.setDrawRange(0, count);
    points.needsUpdate = true;
  }
  return { object, update };
}
