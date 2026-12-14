// Wood grain: `grain y scale 0.5 seed 3`, and what `material wood` draws.
//
// The wood is a solid, not a picture laid on faces: growth rings around a
// line that runs along one axis of the shape's own frame, so a board shows
// long lines down its sides and arcs on its ends, and they meet at the edges.
// It is drawn in the material's shader over the colour (which stays the
// shape's, and is what every export and every renderer without the shader
// shows). No geometry is read or changed. A seed says which piece of wood:
// where the tree's centre is and where in the noise the piece lies. It is a
// number of the grain's own, hashed here, and has nothing to do with the
// script's `seed` and `rnd`. Nothing here touches the DOM.

import * as THREE from "three";
import { applyOverlayTexture } from "./textures";

/** A grain as evaluated: the axis of the shape's own frame it runs along, how
 *  large it is drawn, and which piece of wood it is. */
export interface Grain {
  axis: "x" | "y" | "z";
  scale: number;
  seed: number;
}

/** How wide a growth ring is at `scale 1`, in the model's units. */
export const GRAIN_RING = 0.05;

const NOISE_SIZE = 64;

/** Mulberry32: the generator behind the noise and the seeds. */
function sequence(state: number): () => number {
  let a = state >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The noise every grain reads: `NOISE_SIZE` squared RGBA bytes, the same
 *  bytes every time. A seed moves where a piece reads it and never changes
 *  it, so a model holds one however many seeds it names. */
export function grainNoise(): Uint8Array {
  const next = sequence(0x5eed);
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(next() * 256);
  return data;
}

/** The noise as a texture a grained material samples: it tiles both ways and
 *  holds numbers, not colours. The caller disposes of it with the model. */
export function grainNoiseTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    grainNoise(),
    NOISE_SIZE,
    NOISE_SIZE,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.name = "shapescript-grain";
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** What the shader is given for a grain. `frame` takes a point of the shape's
 *  own frame to the wood's: z along the grain, one unit a ring. `piece` is the
 *  seed: where the tree's centre is from the shape's (x and y, in rings: 30 to
 *  70 away, so a board is cut clear of it) and where the piece lies in the
 *  noise (z and w). The same grain gives the same numbers on every machine. */
export function grainUniforms({ axis, scale, seed }: Grain): {
  frame: THREE.Matrix3;
  piece: THREE.Vector4;
} {
  const k = 1 / (scale * GRAIN_RING);
  const frame = new THREE.Matrix3();
  if (axis === "x") frame.set(0, k, 0, 0, 0, k, k, 0, 0);
  else if (axis === "y") frame.set(0, 0, k, k, 0, 0, 0, k, 0);
  else frame.set(k, 0, 0, 0, k, 0, 0, 0, k);
  // The seed's bits as a double (0 for -0), folded to 32.
  const words = new Uint32Array(new Float64Array([seed + 0]).buffer);
  const next = sequence(
    ((words[0] ?? 0) ^ Math.imul(words[1] ?? 0, 0x9e3779b1)) >>> 0,
  );
  const turn = next() * 2 * Math.PI;
  const away = 30 + 40 * next();
  return {
    frame,
    piece: new THREE.Vector4(
      Math.cos(turn) * away,
      Math.sin(turn) * away,
      next(),
      next(),
    ),
  };
}

// As the projection of a picture measures a point (`textures.ts`): where it
// is in the shape's own frame, in the model's units, so the wood is not
// stretched by a `size` and turns and moves with the shape.
const GRAIN_VARYINGS = `
varying vec3 vGrainPosition;
`;
const GRAIN_VERTEX = `
vGrainPosition = position * max(
  vec3(
    length(modelMatrix[0].xyz),
    length(modelMatrix[1].xyz),
    length(modelMatrix[2].xyz)
  ),
  vec3(1e-6)
);
`;
// The noise between its texels, eased (the texture's own filter is linear,
// which shows as creases in a ring): `at` is in texels.
const GRAIN_FUNCTIONS = `
uniform mat3 grainFrame;
uniform vec4 grainPiece;
vec4 grainSmooth(sampler2D noise, vec2 at) {
  vec2 cell = floor(at);
  vec2 within = at - cell;
  within = within * within * (3.0 - 2.0 * within);
  return textureLod(noise, (cell + within + 0.5) / ${NOISE_SIZE}.0, 0.0);
}
`;
// Rings around the tree's centre, bent by slow noise along the grain; each
// ring darkens towards its outer edge (the late wood) and ends sharply, some
// rings darker than others; fine streaks run along the grain. Where rings are
// finer than pixels they fade to their mean instead of flickering.
const GRAIN_FRAGMENT = `
#ifdef USE_MAP
{
  vec3 grainAt = grainFrame * vGrainPosition;
  vec2 grainAcross = grainAt.xy - grainPiece.xy;
  vec2 grainWhere = grainPiece.zw * ${NOISE_SIZE}.0;
  float grainBend =
    (grainSmooth(map, vec2(grainAt.z / 40.0, dot(grainAcross, vec2(0.1, 0.07))) + grainWhere).r - 0.5) * 4.0 +
    (grainSmooth(map, vec2(dot(grainAcross, vec2(-0.2, 0.31)), grainAt.z / 12.0) + grainWhere.yx).g - 0.5);
  float grainRings = length(grainAcross) + grainBend;
  float grainRing = fract(grainRings);
  float grainTone = textureLod(map, vec2(floor(grainRings) + 0.5, 0.5) / ${NOISE_SIZE}.0 + grainPiece.zw, 0.0).b;
  float grainLate = smoothstep(0.35, 0.9, grainRing) * (1.0 - smoothstep(0.9, 1.0, grainRing));
  float grainFibre = texture2D(map, vec2(dot(grainAcross, vec2(0.11, 0.07)), grainAt.z * 0.004) + grainPiece.zw).a;
  float grainSeen = 1.0 - smoothstep(0.35, 0.9, fwidth(grainRings));
  diffuseColor.rgb *=
    1.0 - 0.36 * mix(0.3, grainLate * (0.5 + grainTone), grainSeen) - 0.12 * (grainFibre - 0.5);
}
#endif
`;
const GRAIN_PROGRAM = "shapescript-grain-1";

const grains = new WeakMap<THREE.Material, Grain>();

/** The grain drawn on `material`, or undefined for a material with none (or
 *  one built with `drawTextures: false`, which keeps its colour alone). */
export function grainOf(material: THREE.Material): Grain | undefined {
  return (material as THREE.MeshStandardMaterial).map
    ? grains.get(material)
    : undefined;
}

/** The grain the script gave `material`, or undefined for a material with
 *  none: there whether or not it is drawn (`grainOf`), so what draws a model
 *  built with `drawTextures: false` can say the wood is left out. */
export function grainAskedOf(material: THREE.Material): Grain | undefined {
  return grains.get(material);
}

/** Give `material` a grain that is not drawn: its colour stays alone. */
export function noteGrain(material: THREE.Material, grain: Grain): void {
  grains.set(material, grain);
}

/** Draw `grain` over the colour of `material`, reading `noise`
 *  (`grainNoiseTexture`). Every grained material shares one program; the
 *  grain is in its uniforms. The shape needs positions and nothing else. A
 *  copy of the material (`clone`) is not grained, and `withoutTextures` gives
 *  the plain colour. */
export function applyGrain(
  material: THREE.MeshStandardMaterial,
  noise: THREE.Texture,
  grain: Grain,
): void {
  applyOverlayTexture(material, noise);
  grains.set(material, grain);
  const { frame, piece } = grainUniforms(grain);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grainFrame = { value: frame };
    shader.uniforms.grainPiece = { value: piece };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${GRAIN_VARYINGS}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>${GRAIN_VERTEX}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>${GRAIN_VARYINGS}${GRAIN_FUNCTIONS}`,
      )
      .replace("#include <map_fragment>", GRAIN_FRAGMENT);
  };
  material.customProgramCacheKey = () => GRAIN_PROGRAM;
}
