// Surface noise: `noise color 0.3 0.2 0.1 scale 2 seed 3 bump 0.5`.
//
// A solid noise, not a picture laid on faces: a number from 0 to 1 at every
// point of the shape's own frame, which blends the shape's colour towards a
// second one and, with `bump`, tilts the shading as if the surface were
// dented by it. It is drawn in the material's shader. No geometry is read or
// changed, and the colour stays the shape's, which is what every export and
// every renderer without the shader shows.
//
// The noise is one function, written twice: here in TypeScript
// (`noiseValueAt` and what is built on it), for anything that has to know
// the noise without a GPU (a test, or an export that bakes it into a picture
// or into vertices), and in GLSL below, for the viewers. Both are the same
// integer hash of a lattice point and the same sums over it, so they agree
// to the precision of a float, and the TypeScript one gives the same bits on
// every machine. A seed is a number of the noise's own, hashed here: it has
// nothing to do with the script's `seed` and `rnd`. Nothing here touches the
// DOM.

import * as THREE from "three";

/** A noise as evaluated. */
export interface Noise {
  /** What is drawn of it: the noise itself when absent, a built-in finish's
   *  veins, or `pattern cells`, the edges between seeded cells (cracks,
   *  stones, veins). */
  pattern?: "vein" | "cells";
  /** The colour the shape's own is blended towards where the noise is high
   *  (red, green, blue, as a script writes them); null for a noise that
   *  leaves the colour alone (`noise bump 0.5`). */
  color: [number, number, number] | null;
  /** How large the pattern is drawn. */
  scale: number;
  /** Which noise. */
  seed: number;
  /** How deep the surface seems dented; 0 for none. */
  bump: number;
}

/** How wide the largest features are at `scale 1`, in the model's units: the
 *  side of a cell of the coarsest lattice. */
export const NOISE_CELL = 0.1;
/** How many lattices are summed, each half the size and half the weight of
 *  the one before. */
export const NOISE_OCTAVES = 4;
/** Between which values of the noise the colour goes from the shape's own to
 *  the second (a smooth step): the sum of lattices is seldom near 0 or 1. */
export const NOISE_BLEND: readonly [number, number] = [0.3, 0.7];

const [MIX_X, MIX_Y, MIX_Z, OCTAVE] = [
  0x8da6b343, 0xd8163841, 0xcb1ab31f, 0x9e3779b9,
];
const [FINAL_1, FINAL_2] = [0x7feb352d, 0x846ca68b];

/** The seed as the 32 bits the hash starts from: the bits of the number as a
 *  double (0 for -0), folded. */
export function noiseSeed(seed: number): number {
  const words = new Uint32Array(new Float64Array([seed + 0]).buffer);
  return ((words[0] ?? 0) ^ Math.imul(words[1] ?? 0, 0x9e3779b1)) >>> 0;
}

/** How sharply `pattern cells` falls from 1 on an edge between two cells to
 *  0 inside them: `exp` of minus this times how much nearer the nearest
 *  cell's point is than the next one's, in cells. */
export const NOISE_CELL_EDGE = 12;

/** The 32 bits at a lattice point: an integer hash. */
function hash(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, MIX_X) ^ Math.imul(y, MIX_Y) ^ Math.imul(z, MIX_Z);
  h ^= seed;
  h ^= h >>> 16;
  h = Math.imul(h, FINAL_1);
  h ^= h >>> 15;
  h = Math.imul(h, FINAL_2);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The number at a lattice point: 24 bits of its hash, as 0 to 1. */
function lattice(x: number, y: number, z: number, seed: number): number {
  return (hash(x, y, z, seed) >>> 8) / 16777216;
}

/** `pattern cells` at a point of the lattice: each of its cells holds one
 *  point, placed by three bytes of the cell's hash, and the value is 1 where
 *  the two nearest of them are as near as each other (an edge between two
 *  cells), falling to 0 inside a cell. The 27 cells around are read. */
function cellEdges(x: number, y: number, z: number, seed: number): number {
  const [cx, cy, cz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  let [near, next] = [9, 9];
  for (let k = cz - 1; k < cz + 2; k++)
    for (let j = cy - 1; j < cy + 2; j++)
      for (let i = cx - 1; i < cx + 2; i++) {
        const h = hash(i | 0, j | 0, k | 0, seed);
        const d = Math.hypot(
          i + ((h >>> 8) & 255) / 256 - x,
          j + ((h >>> 16) & 255) / 256 - y,
          k + (h >>> 24) / 256 - z,
        );
        if (d < near) [near, next] = [d, near];
        else if (d < next) next = d;
      }
  return Math.exp(-NOISE_CELL_EDGE * (next - near));
}

/** One lattice read at a point of it: its eight corners, eased. */
function octave(x: number, y: number, z: number, seed: number): number {
  const [cx, cy, cz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [ux, uy, uz] = [ease(x - cx), ease(y - cy), ease(z - cz)];
  const [ix, iy, iz] = [cx | 0, cy | 0, cz | 0];
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const along = (dy: number, dz: number) =>
    mix(
      lattice(ix, iy + dy, iz + dz, seed),
      lattice(ix + 1, iy + dy, iz + dz, seed),
      ux,
    );
  return mix(
    mix(along(0, 0), along(1, 0), uy),
    mix(along(0, 1), along(1, 1), uy),
    uz,
  );
}

/** A point of the shape's own frame, in the model's units: where a vertex is
 *  in its geometry, times the lengths the transforms above the shape give
 *  the frame's axes (`noiseFrameScale`). */
export type NoisePoint = readonly [number, number, number];

/** The noise at a point: 0 to 1, about 0.5 on average (`pattern cells`: 1 on
 *  an edge between cells, near 0 inside one). The same noise and the same
 *  point give the same bits on every machine. */
export function noiseValueAt(
  noise: Pick<Noise, "scale" | "seed" | "pattern">,
  [x, y, z]: NoisePoint,
): number {
  const seed = noiseSeed(noise.seed);
  const k = 1 / (noise.scale * NOISE_CELL);
  if (noise.pattern === "cells") return cellEdges(x * k, y * k, z * k, seed);
  let [sum, weight, total, size] = [0, 1, 0, k];
  for (let o = 0; o < NOISE_OCTAVES; o++) {
    const of = (seed + Math.imul(o, OCTAVE)) | 0;
    sum += weight * octave(x * size, y * size, z * size, of);
    total += weight;
    weight /= 2;
    size *= 2;
  }
  const n = sum / total;
  return noise.pattern === "vein"
    ? Math.exp(
        -6 * Math.abs(Math.sin((x + 0.55 * y + 0.35 * z) * k * 3 + 9 * n)),
      )
    : n;
}

/** How much of the second colour is drawn at a point: 0 to 1. */
export function noiseBlendAt(
  noise: Pick<Noise, "scale" | "seed" | "pattern">,
  point: NoisePoint,
): number {
  const [low, high] = NOISE_BLEND;
  const t = Math.min(
    1,
    Math.max(0, (noiseValueAt(noise, point) - low) / (high - low)),
  );
  return t * t * (3 - 2 * t);
}

/** The colour drawn at a point of a shape whose own colour is `base`: the
 *  two blended as the shader blends them (component by component, in the
 *  space the script's numbers are in). */
export function noiseColorAt(
  noise: Noise,
  base: readonly [number, number, number],
  point: NoisePoint,
): [number, number, number] {
  if (!noise.color) return [base[0], base[1], base[2]];
  const t = noiseBlendAt(noise, point);
  const [r, g, b] = noise.color;
  return [
    base[0] + (r - base[0]) * t,
    base[1] + (g - base[1]) * t,
    base[2] + (b - base[2]) * t,
  ];
}

/** The most the bump raises the surface, in the model's units: `bump` ×
 *  `scale` × `NOISE_CELL`, and minus that for `pattern cells`, whose edges
 *  are cut into the surface (cracks, joints) and not raised from it. */
const noiseDepth = (noise: Noise): number =>
  (noise.pattern === "cells" ? -1 : 1) * noise.bump * noise.scale * NOISE_CELL;

/** How far out of the surface a point is taken to be for the bump, in the
 *  model's units: 0 to `bump` × `scale` × `NOISE_CELL` (`pattern cells`: 0
 *  down to minus that, on an edge). The shader shades by this height's slope
 *  and moves nothing. */
export function noiseHeightAt(noise: Noise, point: NoisePoint): number {
  return noiseDepth(noise) * noiseValueAt(noise, point);
}

/** The lengths a mesh's world matrix gives its axes: what its geometry's
 *  positions are multiplied by, axis by axis, to be `NoisePoint`s, so a noise
 *  is not stretched by a `size`. */
export function noiseFrameScale(
  matrixWorld: THREE.Matrix4,
): [number, number, number] {
  const e = matrixWorld.elements;
  const length = (i: number) =>
    Math.max(Math.hypot(e[i] ?? 0, e[i + 1] ?? 0, e[i + 2] ?? 0), 1e-6);
  return [length(0), length(4), length(8)];
}

/** What the shader is given for a noise: the second colour (its fourth
 *  number 0 for a noise with none), one over the cell's side, the height of
 *  the bump, and the seed's 32 bits. */
export function noiseUniforms(noise: Noise): {
  colour: THREE.Vector4;
  shape: THREE.Vector2;
  seed: number;
} {
  const [r, g, b] = noise.color ?? [0, 0, 0];
  const cell = noise.scale * NOISE_CELL;
  return {
    colour: new THREE.Vector4(r, g, b, noise.color ? 1 : 0),
    shape: new THREE.Vector2(1 / cell, noiseDepth(noise)),
    seed: noiseSeed(noise.seed),
  };
}

// As a grain measures a point (`grain.ts`): where it is in the shape's own
// frame, in the model's units.
const NOISE_VARYINGS = `
varying vec3 vNoisePosition;
`;
const NOISE_VERTEX = `
vNoisePosition = position * max(
  vec3(
    length(modelMatrix[0].xyz),
    length(modelMatrix[1].xyz),
    length(modelMatrix[2].xyz)
  ),
  vec3(1e-6)
);
`;
/** The one function a height becomes shading by, a noise's bump and a `glsl`
 *  function's height (`glslMaterial.ts`) alike: a fragment shader's text,
 *  which declares `noiseBumped`. */
export const perturbHeightNormal = `// The normal of a surface raised by a height that changes by dH from this
// pixel to the next one across and the next one down (Mikkelsen's bump
// mapping of an unparametrised surface): heights and positions are both in
// the model's units, so the dents are as deep from near as from far.
vec3 noiseBumped(vec3 at, vec3 n, vec2 dH, float facing) {
  vec3 sx = dFdx(at);
  vec3 sy = dFdy(at);
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * facing;
  if (det == 0.0) return n;
  return normalize(abs(det) * n - sign(det) * (dH.x * r1 + dH.y * r2));
}
`;
// `hash`, `lattice`, `cellEdges`, `octave` and `noiseValueAt` above, line for
// line. A program draws one pattern, chosen by a define.
const NOISE_FUNCTIONS = `
uniform vec4 noiseColour;
uniform vec2 noiseShape;
uniform highp uint noiseSeed;
highp uint noiseHash(highp ivec3 at, highp uint seed) {
  highp uvec3 u = uvec3(at);
  highp uint h = (u.x * ${MIX_X}u) ^ (u.y * ${MIX_Y}u) ^ (u.z * ${MIX_Z}u);
  h ^= seed;
  h ^= h >> 16;
  h *= ${FINAL_1}u;
  h ^= h >> 15;
  h *= ${FINAL_2}u;
  return h ^ (h >> 16);
}
#ifdef NOISE_CELLS
float noiseValue(highp vec3 at) {
highp vec3 c = floor(at), o;
vec2 f = vec2(9);
for (int i = 0; i < 27; i++) {
o = c + vec3(i % 3, i / 3 % 3, i / 9) - 1.;
highp uint h = noiseHash(ivec3(o), noiseSeed);
float d = distance(at, o + vec3(uvec3(h) >> uvec3(8, 16, 24) & 255u) / 256.);
f = d < f.x ? vec2(d, f.x) : vec2(f.x, min(f.y, d));
}
return exp(-${NOISE_CELL_EDGE}. * (f.y - f.x));
}
#else
float noiseLattice(highp ivec3 at, highp uint seed) {
  return float(noiseHash(at, seed) >> 8) / 16777216.0;
}
float noiseOctave(highp vec3 at, highp uint seed) {
  highp vec3 cell = floor(at);
  highp vec3 u = at - cell;
  u = u * u * (3.0 - 2.0 * u);
  highp ivec3 i = ivec3(cell);
  return mix(
    mix(
      mix(noiseLattice(i, seed), noiseLattice(i + ivec3(1, 0, 0), seed), u.x),
      mix(noiseLattice(i + ivec3(0, 1, 0), seed), noiseLattice(i + ivec3(1, 1, 0), seed), u.x),
      u.y
    ),
    mix(
      mix(noiseLattice(i + ivec3(0, 0, 1), seed), noiseLattice(i + ivec3(1, 0, 1), seed), u.x),
      mix(noiseLattice(i + ivec3(0, 1, 1), seed), noiseLattice(i + ivec3(1, 1, 1), seed), u.x),
      u.y
    ),
    u.z
  );
}
float noiseValue(highp vec3 at) {
  vec3 startAt=at;
  float sum = 0.0;
  float weight = 1.0;
  float total = 0.0;
  for (int o = 0; o < ${NOISE_OCTAVES}; o++) {
    sum += weight * noiseOctave(at, noiseSeed + uint(o) * ${OCTAVE}u);
    total += weight;
    weight *= 0.5;
    at *= 2.0;
  }
  #ifdef NOISE_VEIN
    return exp(-6.*abs(sin(dot(startAt,vec3(1.,.55,.35))*3.+9.*sum/total)));
  #else
    return sum / total;
  #endif
}
#endif
${perturbHeightNormal}`;
// Where the pattern is finer than pixels it fades to its mean (half of each
// colour, and no dents) instead of flickering.
const NOISE_COLOUR = `
highp vec3 noiseAt = vNoisePosition * noiseShape.x;
vec3 noiseStep = fwidth(noiseAt);
float noiseSeen = 1.0 - smoothstep(0.5, 2.0, max(noiseStep.x, max(noiseStep.y, noiseStep.z)));
float noiseIs = noiseValue(noiseAt);
diffuseColor.rgb = mix(
  diffuseColor.rgb,
  noiseColour.rgb,
  noiseColour.a * mix(0.5, smoothstep(${NOISE_BLEND[0]}, ${NOISE_BLEND[1]}, noiseIs), noiseSeen)
);
`;
const NOISE_BUMP = `
#ifdef NOISE_BUMP
normal = noiseBumped(
  -vViewPosition,
  normal,
  (vec2(noiseValue(noiseAt + dFdx(noiseAt)), noiseValue(noiseAt + dFdy(noiseAt))) - noiseIs) *
    noiseShape.y * noiseSeen,
  faceDirection
);
#endif
`;
const NOISE_PROGRAM = "shapescript-noise-1";

const noises = new WeakMap<THREE.Material, Noise>();
const drawn = new WeakSet<THREE.Material>();

/** The noise the script gave `material`, or undefined for a material with
 *  none: there whether or not it is drawn (`noiseDrawnOn`), so an export that
 *  wants to bake it can find it on a model built with `drawTextures: false`.
 *  A copy of the material (`clone`) has none. */
export function noiseOf(material: THREE.Material): Noise | undefined {
  return noises.get(material);
}

/** Whether `material`'s shader draws its noise: false for one built with
 *  `drawTextures: false`, which keeps its colour alone. */
export function noiseDrawnOn(material: THREE.Material): boolean {
  return drawn.has(material);
}

/** Give `material` a noise, and with `draw` the shader that draws it. Every
 *  noisy material of a pattern shares one program (two: one with a bump, one
 *  without; the defines are part of a program's key); the noise is in its
 *  uniforms. The shape needs positions and nothing else, and
 *  the material no texture. */
export function applyNoise(
  material: THREE.MeshStandardMaterial,
  noise: Noise,
  draw = true,
): void {
  noises.set(material, noise);
  if (!draw) return;
  drawn.add(material);
  const { colour, shape, seed } = noiseUniforms(noise);
  if (noise.pattern)
    material.defines = {
      ...material.defines,
      [noise.pattern === "vein" ? "NOISE_VEIN" : "NOISE_CELLS"]: "",
    };
  if (noise.bump > 0)
    material.defines = { ...material.defines, NOISE_BUMP: "" };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.noiseColour = { value: colour };
    shader.uniforms.noiseShape = { value: shape };
    shader.uniforms.noiseSeed = { value: seed };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${NOISE_VARYINGS}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>${NOISE_VERTEX}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>${NOISE_VARYINGS}${NOISE_FUNCTIONS}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>${NOISE_COLOUR}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>${NOISE_BUMP}`,
      );
  };
  material.customProgramCacheKey = () => NOISE_PROGRAM;
  material.needsUpdate = true;
}
