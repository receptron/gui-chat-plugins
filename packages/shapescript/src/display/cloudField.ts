// Adapted from Lovis Odin's Cloud Lab, revision ca81df1 (forms.mjs,
// library.mjs, noise.mjs, volume.glsl and bake.glsl). The license is in
// the fragment string below so it also ships in minified distributions.
import * as T from "three";

type Size = [number, number, number];
type Formation = { kind: number; span: Size; center: number };
const clouds: Record<string, Formation> = {
  cumulus: { kind: 0, span: [11.6, 7.5, 11.6], center: 2 },
  cumulonimbus: { kind: 1, span: [21, 14, 17], center: 5 },
  cirrus: { kind: 2, span: [24, 9, 17], center: 3 },
  lenticular: { kind: 3, span: [16, 8, 12], center: 2 },
  mammatus: { kind: 4, span: [21, 9, 21], center: 2.2 },
  stratocumulus: { kind: 5, span: [21, 6, 21], center: 1.1 },
  supercell: { kind: 6, span: [23, 12, 21], center: 3.3 },
  sea: { kind: 7, span: [24, 7, 24], center: 1.3 },
};
type FormTools = {
  puff: (
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    k?: number,
  ) => void;
  rand: () => number;
  jitter: (amount: number) => number;
};

function generator(seed: number) {
  let n = seed >>> 0;
  return () => {
    n = (n + 0x6d2b79f5) >>> 0;
    let v = Math.imul(n ^ (n >>> 15), 1 | n);
    v ^= v + Math.imul(v ^ (v >>> 7), 61 | v);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

const grid: Size = [112, 80, 112];
// Splat ellipsoidal distance fields into a coarse scaffold once per seed.
// The edge width is expressed in km so that tiny lobes can break into mist.
function scaffold({ span, center }: Formation) {
  const [nx, ny, nz] = grid;
  const data = new Uint8Array(nx * ny * nz);
  const [sx, sy, sz] = [nx / span[0], ny / span[1], nz / span[2]];
  const puff: FormTools["puff"] = (x, y, z, rx, ry, rz, k = 0.095) => {
    const r = Math.min(rx, ry, rz);
    const gain = 127.5 / 0.84,
      rel = 1 + Math.min(0.86, 0.49 / r);
    const cx = x * sx + nx * 0.5 - 0.5,
      cy = (y - center) * sy + ny * 0.5 - 0.5,
      cz = z * sz + nz * 0.5 - 0.5;
    const ax = rx * sx,
      ay = ry * sy,
      az = rz * sz;
    const x0 = Math.max(0, Math.floor(cx - ax * rel)),
      x1 = Math.min(nx, Math.ceil(cx + ax * rel) + 1);
    const y0 = Math.max(0, Math.floor(cy - ay * rel)),
      y1 = Math.min(ny, Math.ceil(cy + ay * rel) + 1);
    const z0 = Math.max(0, Math.floor(cz - az * rel)),
      z1 = Math.min(nz, Math.ceil(cz + az * rel) + 1);
    const width = k * gain;
    for (let l = z0; l < z1; l++) {
      const dz = ((l - cz) / az) ** 2;
      for (let j = y0; j < y1; j++) {
        const d = dz + ((j - cy) / ay) ** 2;
        if (d > rel * rel) continue;
        let i = (l * ny + j) * nx + x0;
        for (let m = x0; m < x1; m++, i++) {
          const dist = d + ((m - cx) / ax) ** 2;
          if (dist > rel * rel) continue;
          const v = 127.5 + gain * r * (1 - Math.sqrt(dist));
          const b = data[i] ?? 0;
          const t = Math.max(0, width - Math.abs(b - v));
          data[i] = Math.min(
            255,
            Math.max(v, b) + (0.25 * t * t) / width + 0.5,
          );
        }
      }
    }
  };
  return { data, puff };
}
function cumulus({ puff, rand, jitter }: FormTools) {
  const tilt = jitter(0.17);
  const crown = jitter(0.42);
  function head(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    d: number,
    n: number,
  ) {
    puff(x, y, z, r, h, d);
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2,
        v = rand() * 1.44 - 0.52,
        u = Math.sqrt(1 - v * v);
      const size = 0.19 + rand() * 0.34;
      const spread = 1 - size * 0.67 + rand() * 0.23;
      const b = r * size;
      puff(
        x + r * spread * u * Math.cos(a),
        y + h * v * spread,
        z + d * u * Math.sin(a) * spread,
        b,
        b * (0.78 + rand() * 0.51),
        b * (0.84 + rand() * 0.3),
        0.063,
      );
    }
  }
  // Low horizontal shelf, then a series of updrafts of unequal age.
  puff(0, 0.48, 0.05, 2.9, 0.63, 1.63);
  for (let i = 0; i < 23; i++) {
    const x = jitter(3.12),
      r = 0.38 + rand() * 0.65;
    const z = jitter(1.35) * Math.sqrt(1 - (x / 3.5) ** 2);
    puff(x, 0.32 + rand() * 0.28, z, r * 1.33, 0.36 + r * 0.25, r * 0.96);
  }
  for (const [x, y, z, r, h, d, n] of [
    [-2.47, 0.84, 0.07, 0.83, 0.68, 0.83, 13],
    [-1.84, 1.27, 0.35, 0.85, 0.84, 0.89, 12],
    [-1.25, 1.18, -0.61, 0.77, 0.9, 0.83, 13],
    [-0.72, 1.87, 0.11, 1.16, 1.46, 1.15, 19],
    [-0.58, 3, 0.22, 1.02, 1.12, 0.97, 18],
    [0.47, 1.85, 0.43, 1.27, 1.54, 1.34, 18],
    [0.75, 2.78, 0.53, 0.86, 0.91, 0.98, 15],
    [0.17, 1.21, -1.03, 1.03, 1.14, 0.89, 17],
    [1.51, 1.5, -0.44, 1.06, 1.11, 0.96, 17],
    [2.3, 1, 0.3, 0.88, 0.89, 0.72, 14],
    [3.1, 0.6, 0.25, 0.62, 0.48, 0.57, 8],
  ] as const) {
    const s = 1 + jitter(0.135);
    head(
      x + jitter(0.23) + tilt * y,
      y + jitter(0.15) + crown * Math.max(0, y - 1) * 0.5,
      z + jitter(0.26),
      r * s,
      h * s,
      d * s,
      n,
    );
  }
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2;
    const b = 0.16 + 0.43 * rand();
    puff(
      3.57 * Math.cos(a) + jitter(0.46),
      rand() * 0.76,
      1.92 * Math.sin(a) + jitter(0.32),
      b,
      0.47 * b,
      b * 0.7,
    );
  }
}
function cumulonimbus({ puff, rand, jitter }: FormTools) {
  // Plumes overshoot the stable layer while the ice cap spreads downwind.
  const shear = 0.86 + jitter(0.58);
  puff(-0.72, 0.91, 0, 5.08, 1.19, 3.02);
  for (let i = 0; i < 34; i++) {
    const x = jitter(4.6),
      z = jitter(1.96);
    const h = 0.75 + rand() ** 2 * 3.57;
    puff(x, 0.61 * h, z, 0.72 + rand(), 0.63 * h, 0.67 + rand());
  }
  for (let i = 0; i < 17; i++) {
    const a = i * 2.399,
      w = rand() * 2.37;
    const x = -1.9 + w * Math.cos(a),
      z = w * Math.sin(a);
    const h = 8.69 - w * 0.84 + jitter(1.26);
    const r = 1.03 + jitter(0.34);
    puff(x + shear * 0.5, h * 0.51, z, r, h * 0.51, r);
    for (let j = 0; j < 14; j++) {
      const y = 1.06 + rand() * (h - 0.72),
        b = 0.46 + rand() * 0.69;
      puff(
        x + shear * y * 0.137 + jitter(r),
        y,
        z + jitter(r),
        b,
        b * 1.21,
        b,
        0.17,
      );
    }
  }
  puff(0.67, 8.3, 0.49, 7.12, 1.07, 3.6, 0.2);
  for (let i = 0; i < 26; i++) {
    const x = jitter(5.86) + 0.78;
    const r = rand() * 0.91 + 0.53;
    puff(x, 8.26 + jitter(0.42), jitter(2.18), r * 2, r * 0.58, r, 0.14);
  }
  puff(-1.33, 9.03, -0.35, 2.3, 1.23, 1.74);
}
function cirrus({ puff, jitter, rand }: FormTools) {
  // Guides get drawn out into ice fibres by the shear field in the shader.
  for (let i = 0; i < 17; i++) {
    const x = jitter(4.1),
      y = 3 + jitter(1.51),
      z = jitter(4.2);
    const l = 2.24 + rand() * 3.7;
    puff(x, y, z, l, 0.27 + rand() * 0.24, 0.57 + rand() * 1.51);
    puff(x - l * 0.64, y - 0.04, z, l * 0.62, 0.24, 0.6);
  }
}
function lenticular({ puff, rand, jitter }: FormTools) {
  const layers = 4 + Math.floor(2 * rand());
  const shift = jitter(0.62);
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const r = 4.2 - t * 1.17 + 0.79 * Math.sin(t * 4.64) + jitter(0.31);
    const y = 1.02 + 2.41 * t;
    const x = shift * (i - 1) + jitter(0.28);
    puff(x, y, jitter(0.24), r, 0.25 + (1 - t) * 0.16, r * 0.67);
    puff(x + 0.12, y - 0.12, jitter(0.15), r * 0.84, 0.21, r * 0.56);
  }
}
function mammatus({ puff, jitter, rand }: FormTools) {
  puff(0, 4.23, 1.44, 8.82, 1.1, 7.42);
  // A suspended cellular canopy with pendant lobes of varying depth.
  for (let j = -3; j <= 6; j++)
    for (let i = -5; i <= 5; i++) {
      const x = 1.57 * (i + 0.5 * (j & 1)) + jitter(0.34);
      const z = j * 1.42 + jitter(0.39);
      if (Math.hypot(x * 0.93, z - 1.7) > 7.95 + jitter(0.8)) continue;
      const r = 0.7 + rand() * 0.4;
      const h = 1.17 + rand() * 1.09 + 0.18 * Math.sin(i * 0.9 + j * 0.64);
      puff(x, 3.29 + jitter(0.23), z, r, h, r * 0.96, 0.14);
      if (rand() < 0.32)
        puff(x + 0.57, 3.18, z - 0.51, r * 0.58, h * 0.78, r * 0.52, 0.15);
    }
}
function stratocumulus({ puff, rand, jitter }: FormTools) {
  // Rows of shallow cells alternate with clear slots.
  for (let i = -5; i <= 5; i++)
    for (let j = -6; j <= 6; j++) {
      if (rand() < 0.21) continue;
      const x = i * 2.12 + jitter(0.73);
      const z = j * 1.86 + 0.48 * Math.sin(x * 0.92 + j * 0.8) + jitter(0.23);
      const r = 0.66 + rand() * 0.84;
      puff(x, 0.83 + jitter(0.13), z, 1.36 * r, 0.54 * r, 0.75 * r, 0.14);
      puff(x - 0.63, 0.94 + jitter(0.24), z + 0.16, r, 0.47 * r, 0.57 * r);
    }
}
function supercell({ puff, rand, jitter }: FormTools) {
  // A low wall cloud, flared mesocyclone and spiral bands of scud.
  puff(-0.53, 3.7, 0, 3.9, 3, 3.7);
  puff(0.24, 6.3, 0.34, 8.64, 1.45, 6.23);
  puff(-1.21, 1.23, -0.6, 2.07, 1.14, 1.86);
  for (let i = 0; i < 90; i++) {
    const a = i * 0.37,
      h = 0.5 + rand() * 5.32;
    const w = 1.19 + h * 0.9 + jitter(0.43),
      b = 0.51 + rand() * 1.04;
    puff(
      -1 + h * 0.22 + Math.cos(a) * w,
      h,
      Math.sin(a) * w * 0.83,
      b * 1.36,
      b * 0.53,
      b * 1.23,
      0.12,
    );
  }
  for (let i = 0; i < 22; i++) {
    const a = i * 0.22;
    puff(
      -0.48 + 2.97 * Math.cos(a),
      1.15 + jitter(0.43),
      2.67 * Math.sin(a),
      0.77,
      0.46 + rand() * 0.51,
      0.81,
    );
  }
}
function sea({ puff, rand, jitter }: FormTools) {
  // Long swell is computed in the shader. These towers breach its surface.
  for (let i = 0; i < 138; i++) {
    const x = jitter(12),
      z = jitter(12),
      r = 0.34 + rand() * 1.42;
    const h = 0.52 + rand() ** 3 * 1.74;
    puff(x, 1.05, z, r, h, r, 0.21);
    puff(x + 0.59, 1.08 + h * 0.35, z + 0.34, r * 0.61, h * 0.59, r * 0.6);
  }
}
const recipes: Record<string, (tools: FormTools) => void> = {
  cumulus,
  cumulonimbus,
  cirrus,
  lenticular,
  mammatus,
  stratocumulus,
  supercell,
  sea,
};
export function buildCloudForm(id: string, seed: number) {
  const config = clouds[id],
    build = recipes[id];
  if (!config || !build || !Object.hasOwn(clouds, id))
    throw Error("Unknown cloud family: " + id);
  const rand = generator(seed);
  const { data, puff } = scaffold(config);
  const offset = new T.Vector3(rand(), rand(), rand());
  build({ puff, rand, jitter: (amount) => (2 * rand() - 1) * amount });
  return { data, offset, config };
}

// A small periodic volume generated once per client. Sampling this in the
// bake avoids shipping cells.dat and keeps the display shader inexpensive.
const noiseSize = 48;
function lattice(n: number, channels: number, random: () => number) {
  const a = Float32Array.from({ length: n * n * n * channels }, random);
  const wrap = (i: number) => (i + n) % n;
  const sample = (x: number, y: number, z: number) =>
    a[channels * (wrap(x) + n * (wrap(y) + n * wrap(z)))] ?? 0;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const lerp = (a: number, b: number, t: number) => a + t * (b - a);
  return (x: number, y: number, z: number) => {
    const i = Math.floor((x *= n)),
      j = Math.floor((y *= n)),
      k = Math.floor((z *= n));
    if (channels === 1) {
      const u = smooth(x - i),
        v = smooth(y - j),
        w = smooth(z - k);
      const l = (j: number, k: number) =>
        lerp(sample(i, j, k), sample(i + 1, j, k), u);
      return lerp(
        lerp(l(j, k), l(j + 1, k), v),
        lerp(l(j, k + 1), l(j + 1, k + 1), v),
        w,
      );
    }
    let r = 1;
    for (let c = k - 1; c <= k + 1; ++c)
      for (let b = j - 1; b <= j + 1; ++b)
        for (let d = i - 1; d <= i + 1; ++d) {
          const q = 3 * (wrap(d) + n * (wrap(b) + n * wrap(c)));
          const px = d - x + (a[q] ?? 0),
            py = b - y + (a[q + 1] ?? 0),
            pz = c - z + (a[q + 2] ?? 0);
          r = Math.min(r, px * px + py * py + pz * pz);
        }
    return 1 - Math.sqrt(r);
  };
}
let noiseBytes: Uint8Array | undefined;
function cellsData() {
  if (noiseBytes) return noiseBytes;
  let seed = 773134;
  const random = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const f = [4, 8, 16, 32].map((n) => lattice(n, 1, random));
  const w = [5, 11, 23].map((n) => lattice(n, 3, random));
  const N = noiseSize;
  const data = new Uint8ClampedArray(N ** 3 * 4);
  for (let z = 0, i = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const q = (x + 0.5) / N,
          r = (y + 0.5) / N,
          s = (z + 0.5) / N;
        let v = 0;
        for (const [j, fn] of f.entries())
          v += fn(q, r, s) * ([0.58, 0.25, 0.12, 0.05][j] ?? 0);
        data[i++] = v * 255;
        for (const fn of w) data[i++] = fn(q, r, s) * 255;
      }
  noiseBytes = new Uint8Array(data.buffer);
  return noiseBytes;
}

const fragmentShader = `/*
MIT License

Copyright (c) 2026 Lovis Odin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
// Shared by the volume builders and the camera pass.
precision highp float;
precision highp sampler3D;
precision highp sampler2D;
uniform sampler3D cells, form;
uniform vec3 span, origin, offset;
uniform float erosion, coverage, slice;
uniform int kind;
bool blanket(){return kind==5||kind==7;}
float textureStrength(){
  if(kind==3)return .132;
  if(kind==2)return .55;
  if(kind==4)return .305;
  return 1.;
}

float sat(float v){return clamp(v,0.,1.);}
vec4 noise3(vec3 p){return textureLod(cells,p+offset,0.);}
vec3 coord(vec3 p){return (p-origin)/span+.5;}
vec3 world(vec3 uv){return (uv-.5)*span+origin;}
float mask(float d){return smoothstep(-.018,.181,d);}
float cell(vec4 a){return dot(a.gba,vec3(.64,.265,.095))-.485;}
float macro(vec3 p){
  return (textureLod(form,coord(p),0.).x-.5)*1.68;
}
float structure(vec3 p){
  float base=macro(p);
  if(base<-.61&&kind!=7&&kind!=6&&kind!=2&&kind!=3)return -.5;
  vec4 m=noise3(p*.077);
  vec4 a=noise3(.147*p+.064*(m.brg-.5));
  vec4 b=noise3(.359*p+.046*(a.rab-.5));
  vec4 c=noise3(.782*p+.041*(b.rga-.5));
  if(kind==2){
    float curve=.24*sin(.75*p.x+.48*p.z+offset.z*4.)+.27*sin(p.z*.8);
    vec3 pos=p-vec3(0.,curve+.13*p.x-.019*p.x*p.x,.21*p.x);
    vec4 tails=noise3(pos*vec3(.052,.61,.239)+.069*(m.rga-.5));
    vec4 fibres=noise3(pos*vec3(.076,1.41,.61)+.041*(tails.rgb-.5));
    float lines=.48*(tails.r-.5)+.26*cell(tails)+.18*cell(fibres)+.16*(fibres.r-.5);
    return .44*macro(pos+.31*(m.brg-.5))+erosion*lines-.025;
  }
  if(kind==3){
    vec3 q=p;
    q.y+=.019*p.x*p.x+.01*p.z*p.z+.032*sin(p.x*1.72+offset.y*6.);
    float d=macro(q+.09*(a.rgb-.5));
    return d+erosion*(.079*(m.r-.5)+.049*cell(b)+.033*cell(c));
  }
  if(kind==4){
    return macro(p+.235*(m.gbr-.5)+.133*(a.rgb-.5))+
           .25*(m.r-.5)+erosion*(.106*cell(a)+.06*cell(b)+.053*cell(c));
  }
  vec3 q=p+.49*(a.rbg-.5)+.28*(m.gbr-.5);
  float d=macro(q);
  if(kind==6){
    vec2 axis=p.xz-vec2(-1.04+p.y*.24,-.23)+.44*(m.gb-.5);
    float radius=length(axis*vec2(.96,1.14));
    float spin=atan(axis.y,axis.x)+offset.x*6.28;
    float band=p.y+.17*radius+.39*sin(spin*2.+radius*.61)+.49*(m.r-.5);
    float shelf=.32-abs(fract(.81*band+.13*sin(spin))-.5);
    float wall=1.67+.96*p.y+.79*sin(band*4.9)+.63*sin(spin*3.-p.y)+.53*(a.g-.5)-radius;
    float lathe=min(min(wall,.65*shelf),min(p.y-1.27,6.2-p.y));
    d=max(d-.28,lathe*2.32);
    return d+.38*(a.r-.5)+erosion*(.28*cell(b)+.182*cell(c)+.21*(b.r-.5)-.018);
  }
  if(kind==7){
    float sea=1.26+1.22*(m.r-.5)+.91*cell(a)-p.y;
    d=max(d,min(sea,p.y+.6));
  }
  if(kind==1&&p.y>7.){
    vec4 ice=noise3(p*vec3(.038,.58,.21)+.044*(a.grb-.5));
    d+=smoothstep(7.,8.3,p.y)*(.53*(ice.r-.5)+.39*cell(ice));
  }
  d+=.58*(m.r-.5)+.52*cell(a)+.23*(a.r-.5);
  d+=erosion*(.43*cell(b)+.275*cell(c)+.24*(b.r-.5)-.045);
  if(kind!=0)return min(d,p.y+.08+.14*(m.g-.5)+.15*cell(b));
  // Dry air entrained between rising columns leaves irregular, connected
  // low-density pockets. They admit sunlight well inside the formation.
  vec3 axis=vec3(.48+.27*sin(1.8*p.z+offset.y*5.),
                 1.99+.24*sin(1.47*p.z+.3)+.15*p.x,0.);
  vec2 gap=(p.xy-axis.xy)+.57*(m.br-.5)+.33*(a.rb-.5);
  float ch=length(gap*vec2(.91,1.24))-.54-.18*sin(p.z*2.1+offset.x*6.);
  float cleft=length(vec2(p.y-axis.y+.26*(a.g-.5),p.z-.6*p.x+.34*(m.r-.5)))-.48;
  d=min(d,min(ch,cleft)+.56*(a.r-.5)+.31*cell(b)+.17*cell(c));
  // The condensation level flattens only the underside.
  d=min(d,p.y+.095+.18*(m.g-.5)+.11*cell(b));
  return d;
}

varying vec2 uvField;
void main(){
  vec3 uv=vec3(uvField,slice);
  vec3 edge=abs(uv-.5);
  float wall=max(max(edge.x,edge.z),edge.y);
  float d=structure(world(uv)) + (kind==2?.24:.52)*(coverage-.5);
  float mass=mask(d)*(1.-smoothstep(blanket()?.44:.456,.49,wall));
  gl_FragColor=vec4(mass,0.,0.,1.);
}
`;

export function cloudNoise() {
  const cells = new T.Data3DTexture(
    cellsData(),
    noiseSize,
    noiseSize,
    noiseSize,
  );
  cells.wrapS = cells.wrapT = cells.wrapR = T.RepeatWrapping;
  cells.minFilter = cells.magFilter = T.LinearFilter;
  cells.needsUpdate = true;
  return cells;
}

export function createCloudField(
  renderer: T.WebGLRenderer,
  type: string,
  seed: number,
  erosion: number,
  quality: string,
  coverage: number,
  sharedNoise?: T.Data3DTexture,
) {
  const { data, offset, config } = buildCloudForm(type, seed);
  const form = new T.Data3DTexture(data, ...grid);
  form.format = T.RedFormat;
  form.minFilter = form.magFilter = T.LinearFilter;
  form.needsUpdate = true;
  const cells = sharedNoise ?? cloudNoise();
  const extent =
    quality === "low"
      ? 64
      : quality === "medium"
        ? 96
        : quality === "high"
          ? 160
          : 192;
  const target = new T.WebGL3DRenderTarget(
    extent,
    Math.round(extent * 0.7),
    extent,
    {
      format: T.RedFormat,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    },
  );
  const slice = { value: 0 };
  const material = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    blending: T.NoBlending,
    toneMapped: false,
    uniforms: {
      slice,
      form: { value: form },
      cells: { value: cells },
      span: { value: new T.Vector3(...config.span) },
      origin: { value: new T.Vector3(0, config.center, 0) },
      offset: { value: offset },
      erosion: { value: erosion },
      coverage: { value: coverage },
      kind: { value: config.kind },
    },
    vertexShader:
      "varying vec2 uvField;void main(){uvField=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const camera = new T.Camera();
  const saved = renderer.getRenderTarget(),
    face = renderer.getActiveCubeFace(),
    level = renderer.getActiveMipmapLevel();
  try {
    for (let i = 0; i < extent; i++) {
      slice.value = (i + 0.5) / extent;
      renderer.setRenderTarget(target, i);
      renderer.render(quad, camera);
    }
    return { texture: target.texture, dispose: () => target.dispose() };
  } catch (e) {
    target.dispose();
    throw e;
  } finally {
    renderer.setRenderTarget(saved, face, level);
    material.dispose();
    quad.geometry.dispose();
    form.dispose();
    if (!sharedNoise) cells.dispose();
  }
}
