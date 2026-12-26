// A surface's own colour function: `glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { … }"`.
//
// One function, validated (`glsl.ts`), that the material's shader calls for
// each pixel in the place of its plain colour: `p` is where the pixel is in
// the shape's own frame, in the model's units (as a noise measures it, so a
// `size` does not stretch it), `n` the surface's normal there, normalized,
// in the same frame, and `base` the shape's colour, linear. What it returns
// is the colour the lights then fall on: the lighting, the shadows, the
// roughness and the opacity are the material's, as before. No geometry is
// read or changed, and the colour stays the shape's, which is what every
// export and every renderer without the shader shows.
//
// A function may give a vec4 instead: the same colour, and in `w` a height,
// how far the surface stands out of the shape there (signed, in `p`'s
// units). The lights fall on it as on a surface that high: the normal is
// tilted by the height's slope, with the function a noise's bump is drawn
// with (`perturbHeightNormal`, `noise.ts`). It is not an opacity and it
// moves nothing: the outline and every export are the shape's.
//
// The text is validated again here, where it is about to be given to a GPU:
// whatever built the material, nothing but one validated function is
// compiled. Nothing here touches the DOM.

import * as THREE from "three";
import { glslInfo, validateGlsl } from "./glsl";
import { perturbHeightNormal } from "./noise";

/** The most different functions one scene draws: each is a program of its
 *  own (several, with the lights and the kinds of material), compiled when
 *  it is first seen. */
export const MAX_GLSL_PROGRAMS = 16;

// As a noise measures a point (`noise.ts`): in the shape's own frame, in the
// model's units. The normal is the same frame's, so a `size` that is not
// even tilts it as it tilts the surface.
const GLSL_VARYINGS = `
varying vec3 vGlslPosition;
varying vec3 vGlslNormal;
`;
const GLSL_VERTEX = `
vec3 glslFrame = max(
  vec3(
    length(modelMatrix[0].xyz),
    length(modelMatrix[1].xyz),
    length(modelMatrix[2].xyz)
  ),
  vec3(1e-6)
);
vGlslPosition = position * glslFrame;
vGlslNormal = normal / glslFrame;
`;
// A flat-shaded shape, and one with no normals, has its faces' own: across
// the pixel, on the side its vertices' normals are where it has them.
// What comes back is a colour for the lights to fall on, so it is held to
// one: 0 to 1 (and 0 where it is no number).
const GLSL_NORMAL = `
vec3 glslNormal = vGlslNormal;
#ifdef FLAT_SHADED
vec3 glslFace = cross(dFdx(vGlslPosition), dFdy(vGlslPosition));
glslNormal = dot(glslFace, glslNormal) < 0.0 ? -glslFace : glslFace;
#else
if (dot(glslNormal, glslNormal) == 0.0)
  glslNormal = cross(dFdx(vGlslPosition), dFdy(vGlslPosition));
#endif
glslNormal = dot(glslNormal, glslNormal) > 0.0 ? normalize(glslNormal) : vec3(0.0, 0.0, 1.0);
`;
const GLSL_CLAMP = `diffuseColor.rgb = vec3(
  glslShaded.r > 0.0 ? min(glslShaded.r, 1.0) : 0.0,
  glslShaded.g > 0.0 ? min(glslShaded.g, 1.0) : 0.0,
  glslShaded.b > 0.0 ? min(glslShaded.b, 1.0) : 0.0
);
`;
const GLSL_COLOUR = `${GLSL_NORMAL}vec3 glslShaded = shade(vGlslPosition, glslNormal, diffuseColor.rgb GLSL_MORE);
${GLSL_CLAMP}`;
// A function that gives a vec4: the colour as before, and `w` a height. A
// height that is no number, or no finite one, is none (0), before anything
// is taken from it. What the normal is tilted by is how much the height
// changes from this pixel to the next across and the next down (`glslDH`):
// taken here, where every pixel comes, and not in a branch.
const GLSL_HEIGHT_HEAD = `
float glslH(float h) { return isnan(h) || isinf(h) ? 0.0 : h; }
${perturbHeightNormal}`;
// A height that `n` is no part of is asked once, and its change is the
// pixels' own (`dFdx`, `dFdy`).
const GLSL_HEIGHT = `${GLSL_NORMAL}vec4 glslShaded = shade(vGlslPosition, glslNormal, diffuseColor.rgb GLSL_MORE);
float glslHeight = glslH(glslShaded.w);
vec2 glslDH = vec2(dFdx(glslHeight), dFdy(glslHeight));
${GLSL_CLAMP}`;
// One that `n` is, or may be, part of: `n` jumps from face to face, and its
// own change is not the surface's. So the function is asked again a pixel
// across and a pixel down, of the same `n` and the same `base`.
const GLSL_HEIGHT_SAMPLED = `${GLSL_NORMAL}vec3 glslBase = diffuseColor.rgb;
vec4 glslShaded = shade(vGlslPosition, glslNormal, glslBase GLSL_MORE);
vec2 glslDH = vec2(
  glslH(shade(vGlslPosition + dFdx(vGlslPosition), glslNormal, glslBase GLSL_MORE).w),
  glslH(shade(vGlslPosition + dFdy(vGlslPosition), glslNormal, glslBase GLSL_MORE).w)
) - glslH(glslShaded.w);
${GLSL_CLAMP}`;
// In view space, on the side that is seen, after the material's own maps;
// the clearcoat keeps the shape's normal. A tilt that is no direction (a
// change too large for a float) is left out. So is one of no change at all
// (a height of 0, or the same everywhere): the normal is then the very one
// a vec3 function has, and not that one made a unit again. The tilt is
// worked out for every pixel all the same, its derivatives outside any
// branch; only what is kept of it is chosen.
const GLSL_BUMP = `
vec3 glslBumped = noiseBumped(-vViewPosition, normal, glslDH, faceDirection);
if (glslDH != vec2(0.0) && abs(dot(glslBumped, glslBumped) - 1.0) < 0.1) normal = glslBumped;
`;
const GLSL_PROGRAM = "shapescript-glsl-1";
// A function of five arguments is given two more: the material's four
// numbers and the model's time, neither a part of the program (its key is
// the function's text), so materials that differ in them share one. Where
// the function is asked again for its height's slope they are the same, as
// `n` and `base` are.
const GLSL_MORE = / GLSL_MORE/g;
const GLSL_UNIFORMS = `
uniform vec4 glslParams;
uniform float glslTime;
`;

/** A `params` line's four numbers. */
export type GlslParams = readonly [number, number, number, number];
/** A model's time in seconds, as every one of its materials reads it. */
export interface GlslClock {
  value: number;
}

const sources = new WeakMap<THREE.Material, string>();
const numbers = new WeakMap<THREE.Material, GlslParams>();
const clocks = new WeakMap<THREE.Object3D, GlslClock>();

/** The time `model`'s functions read (`float time`): one for the model and
 *  no other, at 0 until `setGlslTime`. Not in `userData`, which a file
 *  would be given. */
export function glslClock(model: THREE.Object3D): GlslClock {
  const clock = clocks.get(model) ?? { value: 0 };
  clocks.set(model, clock);
  return clock;
}

/** `seekPose`'s: the time `model` stands at, for the functions that read
 *  it. Nothing is compiled or drawn by it, and a model with no such
 *  function is not touched. */
export function setGlslTime(model: THREE.Object3D, time: number): void {
  const clock = clocks.get(model);
  if (clock) clock.value = time;
}

/** The four numbers `material`'s function is given: 0s where none were
 *  set, undefined for a material with no function. */
export function glslParamsOf(material: THREE.Material): GlslParams | undefined {
  return sources.has(material)
    ? (numbers.get(material) ?? [0, 0, 0, 0])
    : undefined;
}
const drawn = new WeakSet<THREE.Material>();

/** The function the script gave `material` (as validated), or undefined for
 *  a material with none: there whether or not it is drawn (`glslDrawnOn`). A
 *  copy of the material (`clone`) has none. */
export function glslOf(material: THREE.Material): string | undefined {
  return sources.get(material);
}

/** Whether `material`'s shader calls its function: false for one built with
 *  `drawTextures: false`, which keeps its colour alone. */
export function glslDrawnOn(material: THREE.Material): boolean {
  return drawn.has(material);
}

/** Give `material` a function that is not drawn: its colour stays alone.
 *  Validated all the same, so what is kept is what would be drawn. */
export function noteGlsl(
  material: THREE.Material,
  source: string,
  params?: GlslParams,
): void {
  sources.set(material, validateGlsl(source));
  if (params) numbers.set(material, params);
}

/** Give `material` the shader that calls `source` for its colour. `source`
 *  is validated first, and an Error is thrown (the material untouched) for
 *  one that is not a `shade` function. Unlike a noise, the function is the
 *  program's own text: materials with the same function share a program,
 *  and the function is part of the program's key, so no other is drawn in
 *  its place. The shape needs positions and nothing else, and the material
 *  no texture. A `vec4 shade(…)` also tilts the shading by its height
 *  (`w`); a `vec3 shade(…)` is the shader it always was. Call it before what adds to a shader (a refraction, a toon,
 *  a decal). A function of five arguments is given `params` (0s without)
 *  and `clock`'s time, read as it stands at each draw: `clock` is kept, not
 *  copied, so a time set before the first draw is the one first drawn. */
export function applyGlsl(
  material: THREE.MeshStandardMaterial,
  source: string,
  params?: GlslParams,
  clock: GlslClock = { value: 0 },
): void {
  const shade = validateGlsl(source);
  const { mode, arity } = glslInfo(shade);
  if (params && arity < 5)
    throw new Error("glsl: `params` is for a shade of five arguments");
  if (params?.some((each) => !Number.isFinite(Math.fround(each))))
    throw new Error("glsl: `params` takes four finite numbers");
  sources.set(material, shade);
  if (params) numbers.set(material, params);
  drawn.add(material);
  const more = arity === 5 ? ", glslParams, glslTime" : "";
  const uniforms = arity === 5 ? GLSL_UNIFORMS : "";
  const head = `${uniforms}\n${shade}\n${mode > 3 ? GLSL_HEIGHT_HEAD : ""}`;
  const colour = (
    mode === 3 ? GLSL_COLOUR : mode === 4 ? GLSL_HEIGHT : GLSL_HEIGHT_SAMPLED
  ).replace(GLSL_MORE, more);
  const mine = { value: new THREE.Vector4(...(params ?? [0, 0, 0, 0])) };
  material.onBeforeCompile = (shader) => {
    if (arity === 5) {
      shader.uniforms.glslParams = mine;
      shader.uniforms.glslTime = clock;
    }
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${GLSL_VARYINGS}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>${GLSL_VERTEX}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${GLSL_VARYINGS}${head}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>${colour}`,
      );
    if (mode > 3)
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>${GLSL_BUMP}`,
      );
  };
  material.customProgramCacheKey = () => `${GLSL_PROGRAM}:${shade}`;
  material.needsUpdate = true;
}
