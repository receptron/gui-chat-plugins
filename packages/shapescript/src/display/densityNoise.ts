// WebGL2 density functions share a lattice. No texture bindings, frame state
// or screen derivatives are needed in either the light bake or the ray march.
const hash = `
vec3 mulmoCell(vec3 cell) {
  uvec3 k = uvec3(ivec3(mod(cell, 65536.0)));
  k = k * 1664525u + uvec3(1013904223u,747796405u,2891336453u);
  k += k.yzx * k.zxy;
  k ^= k >> 16u;
  k += k.yzx * k.zxy;
  return vec3(k >> 8u) * (1.0 / 16777216.0);
}
`;

// Interpolate three scalar potentials at once. Their analytic derivatives
// give curl in eight lattice reads. Unused channels and partials are dead
// code when only the scalar value is requested.
const lattice = `
vec3 mulmoField(vec3 p, out vec3 dx, out vec3 dy, out vec3 dz) {
  vec3 i = floor(p), f = fract(p);
  vec3 t = f*f*(3.0-2.0*f), dt = 6.0*f*(1.0-f);
  vec3 a = mulmoCell(i), b = mulmoCell(i+vec3(1,0,0));
  vec3 c = mulmoCell(i+vec3(0,1,0)), d = mulmoCell(i+vec3(1,1,0));
  vec3 e = mulmoCell(i+vec3(0,0,1)), g = mulmoCell(i+vec3(1,0,1));
  vec3 h = mulmoCell(i+vec3(0,1,1)), j = mulmoCell(i+1.0);
  vec3 ab = mix(a,b,t.x), cd = mix(c,d,t.x);
  vec3 eg = mix(e,g,t.x), hj = mix(h,j,t.x);
  vec3 front = mix(ab,cd,t.y), back = mix(eg,hj,t.y);
  dx = dt.x * mix(mix(b-a,d-c,t.y),mix(g-e,j-h,t.y),t.z);
  dy = dt.y * mix(cd-ab,hj-eg,t.z);
  dz = dt.z * (back-front);
  return mix(front,back,t.z);
}
`;

const scalar = `
float noise3D(vec3 p) {
  vec3 dx, dy, dz;
  return mulmoField(p,dx,dy,dz).x;
}
`;

const curl = `
vec3 curlNoise(vec3 p) {
  vec3 dx, dy, dz;
  mulmoField(p,dx,dy,dz);
  return vec3(dy.z-dz.y,dz.x-dx.z,dx.y-dy.x) / 3.0;
}
`;

// Nearest-feature distance, capped at one. Features outside the surrounding
// 27 cells cannot contribute. Compare squared distances before the one sqrt.
const worley = `
float worley3D(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float best = 1.0;
  for (int z=-1;z<=1;++z)
    for (int y=-1;y<=1;++y)
      for (int x=-1;x<=1;++x) {
        vec3 s = vec3(x,y,z);
        vec3 d = s + mulmoCell(i+s) - f;
        best = min(best,dot(d,d));
      }
  return sqrt(best);
}
`;

// Rotate the octave basis to break up grid-aligned features.
const fractals = {
  fbm: "v",
  ridgeNoise: "1.0-abs(2.0*v-1.0)",
  turbulence: "abs(2.0*v-1.0)",
};

function guarded(name: string, body: string): string {
  const key = "MULMO_DENSITY_" + name.toUpperCase();
  return `\n#ifndef ${key}\n#define ${key}\n${body}\n#endif\n`;
}

/** Include only helpers referenced by a validated density function. */
export function densityNoise(source: string): string {
  const uses = (name: string) => new RegExp(`\\b${name}\\s*\\(`).test(source);
  const octaves = Object.entries(fractals).filter(([name]) => uses(name));
  const value = uses("noise3D") || octaves.length > 0;
  const field = value || uses("curlNoise");
  if (!field && !uses("worley3D")) return "";
  let code = guarded("hash", hash);
  if (field) code += guarded("field", lattice);
  if (value) code += guarded("noise3D", scalar);
  if (uses("worley3D")) code += guarded("worley3D", worley);
  if (uses("curlNoise")) code += guarded("curlNoise", curl);
  for (const [name, expression] of octaves) {
    code += guarded(
      name,
      `
float ${name}(vec3 p) {
  float sum = 0.0, weight = 8.0 / 15.0;
  for (int i=0;i<4;++i) {
    float v = noise3D(p);
    sum += weight * (${expression});
    weight *= 0.5;
    p = 2.03 * (mat3(.8,.6,0., -.48,.64,.6, .36,-.48,.8) * p) + vec3(7,31,19);
  }
  return clamp(sum,0.0,1.0);
}
`,
    );
  }
  return code;
}
