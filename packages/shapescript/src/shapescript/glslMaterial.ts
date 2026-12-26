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
// The text is validated again here, where it is about to be given to a GPU:
// whatever built the material, nothing but one validated function is
// compiled. Nothing here touches the DOM.

import * as THREE from "three";
import { validateGlsl } from "./glsl";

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
const GLSL_COLOUR = `
vec3 glslNormal = vGlslNormal;
#ifdef FLAT_SHADED
vec3 glslFace = cross(dFdx(vGlslPosition), dFdy(vGlslPosition));
glslNormal = dot(glslFace, glslNormal) < 0.0 ? -glslFace : glslFace;
#else
if (dot(glslNormal, glslNormal) == 0.0)
  glslNormal = cross(dFdx(vGlslPosition), dFdy(vGlslPosition));
#endif
glslNormal = dot(glslNormal, glslNormal) > 0.0 ? normalize(glslNormal) : vec3(0.0, 0.0, 1.0);
vec3 glslShaded = shade(vGlslPosition, glslNormal, diffuseColor.rgb);
diffuseColor.rgb = vec3(
  glslShaded.r > 0.0 ? min(glslShaded.r, 1.0) : 0.0,
  glslShaded.g > 0.0 ? min(glslShaded.g, 1.0) : 0.0,
  glslShaded.b > 0.0 ? min(glslShaded.b, 1.0) : 0.0
);
`;
const GLSL_PROGRAM = "shapescript-glsl-1";

const sources = new WeakMap<THREE.Material, string>();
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
export function noteGlsl(material: THREE.Material, source: string): void {
  sources.set(material, validateGlsl(source));
}

/** Give `material` the shader that calls `source` for its colour. `source`
 *  is validated first, and an Error is thrown (the material untouched) for
 *  one that is not a `shade` function. Unlike a noise, the function is the
 *  program's own text: materials with the same function share a program,
 *  and the function is part of the program's key, so no other is drawn in
 *  its place. The shape needs positions and nothing else, and the material
 *  no texture. Call it before what adds to a shader (a refraction, a toon,
 *  a decal). */
export function applyGlsl(
  material: THREE.MeshStandardMaterial,
  source: string,
): void {
  const shade = validateGlsl(source);
  sources.set(material, shade);
  drawn.add(material);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${GLSL_VARYINGS}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>${GLSL_VERTEX}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>${GLSL_VARYINGS}\n${shade}\n`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>${GLSL_COLOUR}`,
      );
  };
  material.customProgramCacheKey = () => `${GLSL_PROGRAM}:${shade}`;
  material.needsUpdate = true;
}
