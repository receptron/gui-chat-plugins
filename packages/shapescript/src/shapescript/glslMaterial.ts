import { surfaceRoots } from "./surfaceStrands";
import { imprintKernel, type Imprint } from "./imprints";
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
// with (`perturbHeightNormal`, `noise.ts`). Only explicit displacement
// moves vertices in the renderer. Exports retain the original positions.
//
// Each layer is validated again before compilation. Nothing touches the DOM.

import * as THREE from "three";
import { glslHeightHeld, glslInfo, validateGrow, validateGlsl } from "./glsl";
import { textureProjectionOf } from "./textures";
import { grainOf } from "./grain";
import { noiseDrawnOn, perturbHeightNormal } from "./noise";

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
// Project the eye ray onto unit model axes, stripping nonuniform scale.
// Interpolate the unnormalised vector so perspective is correct across faces.
function addViewDir(shader: THREE.WebGLProgramParametersWithUniforms) {
  const varying = "varying vec3 vMulmoEye;\n";
  shader.vertexShader =
    varying +
    shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
mat3 eyeFrame = mat3(modelViewMatrix);
#ifdef USE_INSTANCING
  eyeFrame = eyeFrame * mat3(instanceMatrix);
#endif
#ifdef USE_BATCHING
  eyeFrame = eyeFrame * mat3(batchingMatrix);
#endif
vec3 eyeRay = isOrthographic ? vec3(0.,0.,1.) : -mvPosition.xyz;
vMulmoEye = eyeRay * mat3(normalize(eyeFrame[0]), normalize(eyeFrame[1]), normalize(eyeFrame[2]));
`,
    );
  shader.fragmentShader = varying + shader.fragmentShader;
}

const GLSL_VERTEX = `
mat3 glslWorld = mat3(modelMatrix);
#ifdef USE_INSTANCING
  glslWorld *= mat3(instanceMatrix);
#endif
vec3 glslFrame = max(
  vec3(
    length(glslWorld[0]),
    length(glslWorld[1]),
    length(glslWorld[2])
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
// Surface uses the existing height paths. Only the central sample writes PBR
// channels, even when two more samples are needed for its normal.
const SURFACE_HEAD = `
struct Surface { vec3 rgb; float w; vec3 emission; float rough; float metal; float coverage; };
float surfaceUnit(float x, float fallbackValue) {
  return isnan(x) || isinf(x) ? fallbackValue : clamp(x, 0.0, 1.0);
}
vec3 surfaceGlow(vec3 x) {
  return max(vec3(0.0), mix(mix(x, vec3(0.0), isnan(x)), vec3(0.0), isinf(x)));
}
`;
function blendSurface(material: THREE.Material) {
  material.transparent = true;
  material.depthWrite = false;
}
function surfaceFragment(
  fragment: string,
  up = false,
  shell?: Shell,
  solid = false,
): string {
  // Use the base normal before bump mapping or the camera-facing flip.
  // Mask after height derivatives. Non-growing faces keep their original
  // channels, including any finish maps, on the base pass only.
  const guard = up ? "if(glslNormal.y > 0.5) " : "";
  const mask = up
    ? `if(glslNormal.y <= 0.5){glslDH=vec2(0.0);glslShaded.coverage=${shell ? "0.0" : "1.0"};}
`
    : "";
  return fragment
    .replace("vec4 glslShaded = ", "Surface glslShaded = ")
    .replace(
      GLSL_CLAMP,
      mask +
        guard +
        GLSL_CLAMP.replaceAll("glslShaded.", "glslShaded.rgb.") +
        (shell?.[3] || solid
          ? ""
          : "\ndiffuseColor.a *= surfaceUnit(glslShaded.coverage, 0.0);\n"),
    )
    .replace(
      "#include <roughnessmap_fragment>",
      "$&\n" +
        guard +
        "roughnessFactor = surfaceUnit(glslShaded.rough, roughnessFactor);",
    )
    .replace(
      "#include <metalnessmap_fragment>",
      "$&\n" +
        guard +
        "metalnessFactor = surfaceUnit(glslShaded.metal, metalnessFactor);",
    )
    .replace(
      "#include <emissivemap_fragment>",
      "$&\n" +
        guard +
        "totalEmissiveRadiance += surfaceGlow(glslShaded.emission);",
    );
}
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

// Opt in only the exact engine-installed pair of hooks. A later wrapper,
// including a custom host hook, invalidates this permission.
const instancedSurfaces = new WeakMap<
  THREE.Material,
  {
    compile: THREE.Material["onBeforeCompile"];
    key: THREE.Material["customProgramCacheKey"];
  }
>();
export function instanceSurface(material: THREE.Material): boolean {
  const hooks = instancedSurfaces.get(material);
  return (
    !!hooks &&
    hooks.compile === material.onBeforeCompile &&
    hooks.key === material.customProgramCacheKey
  );
}
export function markInstanceSurface(material: THREE.Material) {
  instancedSurfaces.set(material, {
    compile: material.onBeforeCompile,
    key: material.customProgramCacheKey,
  });
}

// Keep the effective (budgeted) layer count and live LOD fade for the
// WebGPU renderer. These belong to the generated material, not the author.
const shells = new WeakMap<THREE.Material, Shell>();
export function glslShellOf(material: THREE.Material) {
  return shells.get(material);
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

// A wind wrapper preserves the prototype's shader. Pass its already
// validated data to node renderers without re-parsing it for every seed.
export function inheritInstanceGlsl(
  original: THREE.Material,
  copy: THREE.Material,
): void {
  const source = sources.get(original);
  if (!source || !instanceSurface(original) || !drawn.has(original)) return;
  sources.set(copy, source);
  drawn.add(copy);
  const params = numbers.get(original);
  if (params) numbers.set(copy, params);
}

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
  sources.set(material, validateGlsl(source, true));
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
  cutout = false,
  shell?: Shell,
  up = false,
  mask = false,
  imprint?: Imprint,
): void {
  const plain =
    !Object.hasOwn(material, "onBeforeCompile") &&
    !Object.hasOwn(material, "customProgramCacheKey");
  const shade = validateGlsl(source, true);
  const { mode, arity, surface, coverage, stock, viewDir } = glslInfo(shade);
  const stockUniform = stock
    ? {
        glslStock: {
          value: new THREE.Vector4(
            ...(material.userData.glslStock ?? [0, 0, 0, 0]),
          ),
        },
      }
    : {};
  if (params && arity < 5)
    throw new Error("glsl: `params` is for a shade of five arguments");
  if (params?.some((each) => !Number.isFinite(Math.fround(each))))
    throw new Error("glsl: `params` takes four finite numbers");
  if (shell) shells.set(material, shell);
  sources.set(material, shade);
  if (params) numbers.set(material, params);
  drawn.add(material);
  if (cutout && !surface)
    throw new Error("coverageMode cutout requires Surface");
  if (coverage && !cutout && !mask) blendSurface(material);
  const more =
    (arity >= 5 ? ", glslParams, glslTime" : "") +
    (viewDir
      ? ", normalize(vMulmoEye)"
      : stock
        ? ", glslStock"
        : arity === 6
          ? shell
            ? ", vShell"
            : ", 0.0"
          : "");
  const uniforms =
    (arity >= 5 ? GLSL_UNIFORMS : "") +
    (stock ? "\nuniform vec4 glslStock;\n" : "");
  const marks = imprint ? imprintKernel(shade, imprint) : undefined;
  const kernel = `${surface ? SURFACE_HEAD : ""}${uniforms}\n${marks?.source ?? shade}\n`;
  const head = kernel + (mode > 3 ? GLSL_HEIGHT_HEAD : "");
  const colour = (
    shell?.[3]
      ? GLSL_COLOUR.replace(
          GLSL_NORMAL,
          "\nvec3 glslNormal=normalize(vGlslNormal);",
        ).replace("vec3 glslShaded", "Surface glslShaded")
      : mode === 3
        ? GLSL_COLOUR
        : mode === 4 && !marks
          ? GLSL_HEIGHT
          : GLSL_HEIGHT_SAMPLED
  ).replace(GLSL_MORE, more);
  const mine = { value: new THREE.Vector4(...(params ?? [0, 0, 0, 0])) };
  if (mode > 3 && !shell && !cutout)
    heights.set(material, {
      kernel,
      call: `shade(p,n,underlying${more}).w`,
      uniforms:
        arity >= 5
          ? { glslParams: mine, ...stockUniform, ...marks?.uniforms }
          : {},
    });
  if (cutout) {
    material.transparent = false;
    material.depthWrite = true;
    shadows.set(
      material,
      makeCutoutShadows(material, shade, mine, clock, more, shell, up),
    );
  }
  const chain = material.map
    ? material.onBeforeCompile.bind(material)
    : undefined;
  const projection = textureProjectionOf(material);
  material.onBeforeCompile = (shader, renderer) => {
    chain?.(shader, renderer);
    if (arity >= 5) {
      if (marks) Object.assign(shader.uniforms, marks.uniforms);
      shader.uniforms.glslParams = mine;
      Object.assign(shader.uniforms, stockUniform);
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
    if (viewDir) addViewDir(shader);
    if (surface)
      shader.fragmentShader = surfaceFragment(
        shader.fragmentShader,
        up,
        shell,
        mask,
      );
    if (mode > 3 && !shell?.[3])
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>${GLSL_BUMP}`,
      );
    // The lighting path may still evaluate screen derivatives. Discard only
    // after these and the height gradients have been computed.
    if (cutout)
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        (shell && !shell[3] ? SHELL_FADE : "") +
          "if(diffuseColor.a < 0.5) discard;\ndiffuseColor.a=1.0;\n$&",
      );
    shiftShell(shader, shell);
  };
  material.customProgramCacheKey = () =>
    `${GLSL_PROGRAM}:${shade}${marks ? ":marks" : ""}${projection ?? ""}${mask ? ":solid" : ""}${cutout ? ":cutout" : ""}${shell?.[3] ? ":strands:" + (shell[4] ?? "") : shell ? ":shell" : ""}${up ? ":up" : ""}`;
  if (
    plain &&
    !material.map &&
    !cutout &&
    !surface &&
    !shell &&
    !imprint &&
    !up &&
    !mask &&
    !stock &&
    !viewDir
  )
    markInstanceSurface(material);
  material.needsUpdate = true;
}

// Ordered overlays read the previous colour. Masked Surface layers mix
// reflectance and pigment, and add height only within their footprint.
//
//   cube { material Rock  overlay Moss }
//
// Each layer receives the preceding RGB. Unmasked vec3/vec4 layers keep
// the underlying finish. An unmasked Surface supplies its own finish and
// multiplies opacity by coverage, as in the original two-layer shader.
//
// All layers are in one function of `p`, `n` and the material's colour
// (`glslLayers`), so a height that has to be asked again a pixel across and
// a pixel down is the whole of it asked again, of positions and never of a
// derivative's result. A material with no overlay is not drawn by anything
// here: `applyGlsl` is as it was, and so is its program.
const LAYERS_PROGRAM = "shapescript-glsl-layers-1";
const LAYERS_HEAD = `
float glslLayerH(float h) { return isnan(h) || isinf(h) ? 0.0 : h; }
vec3 glslLayerColour(vec3 c) {
  return vec3(
    c.r > 0.0 ? min(c.r, 1.0) : 0.0,
    c.g > 0.0 ? min(c.g, 1.0) : 0.0,
    c.b > 0.0 ? min(c.b, 1.0) : 0.0
  );
}
`;
const LAYERS_ONCE = `${GLSL_NORMAL}vec4 glslShaded = glslLayers(vGlslPosition, glslNormal, diffuseColor.rgb);
`;
const LAYERS_COLOUR = `${LAYERS_ONCE}${GLSL_CLAMP}`;
const LAYERS_HEIGHT = `${LAYERS_ONCE}vec2 glslDH = vec2(dFdx(glslShaded.w), dFdy(glslShaded.w));
${GLSL_CLAMP}`;
const LAYERS_SAMPLED = `${GLSL_NORMAL}vec3 glslBase = diffuseColor.rgb;
vec4 glslShaded = glslLayers(vGlslPosition, glslNormal, glslBase);
vec2 glslDH = vec2(
  glslLayers(vGlslPosition + dFdx(vGlslPosition), glslNormal, glslBase).w,
  glslLayers(vGlslPosition + dFdy(vGlslPosition), glslNormal, glslBase).w
) - glslShaded.w;
${GLSL_CLAMP}`;

/** One layer of a material stack, with optional coverage masking, source,
 *  and the four numbers it is given (0s without). */
export interface GlslLayer {
  stock?: GlslParams | undefined;
  source: string;
  mask?: boolean | undefined;
  params?: GlslParams | undefined;
}

const overlays = new WeakMap<THREE.Material, string>();
const overlayNumbers = new WeakMap<THREE.Material, GlslParams>();

/** The top overlay's function on `material` (as validated), or undefined. */
export function glslOverlayOf(material: THREE.Material): string | undefined {
  return overlays.get(material);
}

/** The four numbers `material`'s overlay is given: its own, not the base's
 *  (`glslParamsOf`). Undefined for a material with no overlay. */
export function glslOverlayParamsOf(
  material: THREE.Material,
): GlslParams | undefined {
  return overlays.has(material)
    ? (overlayNumbers.get(material) ?? [0, 0, 0, 0])
    : undefined;
}

/** A layer read: validated, and its numbers checked against it. */
function readLayer(layer: GlslLayer, what: string) {
  const shade = validateGlsl(layer.source, true);
  const info = glslInfo(shade);
  if (layer.params && info.arity < 5)
    throw new Error(`${what}: \`params\` is for a shade of five arguments`);
  if (layer.params?.some((each) => !Number.isFinite(Math.fround(each))))
    throw new Error(`${what}: \`params\` takes four finite numbers`);
  if (layer.mask && !info.surface)
    throw Error("coverageMode mask requires Surface");
  return {
    shade,
    info,
    stock: layer.stock,
    params: layer.params,
    mask: !!layer.mask,
  };
}
type Layer = ReturnType<typeof readLayer>;
// The optional WebGPU stage needs each validated layer, including masks
// and private controls. WebGL-only builds keep no extra layer records.
type LayerRecord = {
  readonly base: Readonly<Layer> | undefined;
  readonly overlays: readonly Readonly<Layer>[];
};
let stacks: WeakMap<THREE.Material, LayerRecord> | undefined;
export function captureGlslStacks() {
  const captured = (stacks ??= new WeakMap<THREE.Material, LayerRecord>());
  return (material: THREE.Material) => captured.get(material);
}
type OverlayStack = GlslLayer | readonly GlslLayer[];
function readStack(overlay: OverlayStack) {
  const list: readonly GlslLayer[] = "source" in overlay ? [overlay] : overlay;
  if (!list.length || list.length > 4) throw Error("Expected 1 to 4 overlays");
  return list.map((layer) => readLayer(layer, "overlay"));
}

function topLayer(stack: Layer[]) {
  const top = stack.at(-1);
  if (!top) throw Error("Expected an overlay");
  return top;
}
function keepLayers(
  material: THREE.Material,
  base: ReturnType<typeof readLayer> | undefined,
  overlay: ReturnType<typeof readLayer>,
): void {
  if (base) {
    sources.set(material, base.shade);
    if (base.params) numbers.set(material, base.params);
  }
  overlays.set(material, overlay.shade);
  if (overlay.params) overlayNumbers.set(material, overlay.params);
}

/** Give `material` an overlay that is not drawn, as `noteGlsl` a function. */
export function noteGlslOverlay(
  material: THREE.Material,
  base: GlslLayer | undefined,
  overlay: OverlayStack,
): void {
  keepLayers(
    material,
    base && readLayer(base, "glsl"),
    topLayer(readStack(overlay)),
  );
}

/** The key of the program `base` (none: a plain colour) and `overlay` are
 *  drawn by: ordered functions and coverage modes, independent of uniforms. */
export function glslOverlayProgram(
  base: string | undefined,
  overlay: string | readonly string[],
  masks: readonly boolean[] = [],
  baseMask = false,
): string {
  const items = typeof overlay === "string" ? [overlay] : overlay;
  return `${LAYERS_PROGRAM}:${baseMask ? "mask:" : ""}${base ?? ""}|${items.map((src, i) => (masks[i] ? "mask:" : "") + src).join("|")}`;
}

/** Give `material` the shader that calls `overlay` over `base`: over the
 *  material's plain or textured colour where `base` is undefined. Every
 *  layer is validated before the material is touched. Layers share the
 *  scene clock and have independent parameters. Replaces `applyGlsl`. */
export function applyGlslOverlay(
  material: THREE.MeshStandardMaterial,
  base: GlslLayer | undefined,
  overlay: OverlayStack,
  clock: GlslClock = { value: 0 },
): void {
  const under = base && readLayer(base, "glsl");
  const stack = readStack(overlay);
  keepLayers(material, under, topLayer(stack));
  stacks?.set(material, { base: under, overlays: stack });
  drawn.add(material);
  const all = under ? [under, ...stack] : stack;
  const viewDir = all.some((l) => l.info.viewDir);
  const height = all.some((l) => l.info.mode > 3);
  const surface = all.some((l) => l.info.surface);
  const sampled =
    height &&
    (under?.info.mode === 5 ||
      stack.some(
        (l) => glslHeightHeld(l.shade) || (l.mask && l.info.coverage),
      ));
  if (all.some((l) => l.info.coverage && !l.mask)) blendSurface(material);
  const defs: string[] = [surface ? SURFACE_HEAD : "", LAYERS_HEAD];
  const uniforms: Record<string, THREE.IUniform> = {};
  // Each layer has private controls, but shares the playback clock.
  function call(layer: Layer, name: string, param: string, base: string) {
    const { arity, mode } = layer.info;
    if (arity >= 5) {
      defs.push(`uniform vec4 ${param};`);
      uniforms[param] = {
        value: new THREE.Vector4(...(layer.params ?? [0, 0, 0, 0])),
      };
    }
    if (layer.info.stock) {
      defs.push(`uniform vec4 ${param}Stock;`);
      uniforms[param + "Stock"] = {
        value: new THREE.Vector4(...(layer.stock ?? [0, 0, 0, 0])),
      };
    }
    defs.push(layer.shade.replace(/^(vec[34]|Surface) shade\(/, `$1 ${name}(`));
    const expr = `${name}(p, n, ${base}${arity >= 5 ? ", " + param + ", glslTime" : ""}${layer.info.viewDir ? ", normalize(vMulmoEye)" : layer.info.stock ? ", " + param + "Stock" : arity === 6 ? ", 0.0" : ""})`;
    return mode === 3 ? `vec4(${expr}, 0.0)` : expr;
  }
  if (all.some((l) => l.info.arity >= 5)) defs.push("uniform float glslTime;");
  const type = surface ? "Surface" : "vec4";
  const body = [
    `${type} glslLayers(vec3 p, vec3 n, vec3 base) {`,
    `${under?.info.surface ? "Surface" : "vec4"} under = ${under ? call(under, "shade", "glslParams", "base") : "vec4(base, 0.0)"};`,
  ];
  let rgb = under ? "glslLayerColour(under.rgb)" : "under.rgb";
  let h = "glslLayerH(under.w)";
  let rough = under?.info.surface ? "under.rough" : "roughness";
  let metal = under?.info.surface ? "under.metal" : "metalness";
  let glow = under?.info.surface ? "surfaceGlow(under.emission)" : "vec3(0.0)";
  let alpha =
    under?.info.surface && !under.mask
      ? "surfaceUnit(under.coverage, 0.0)"
      : "1.0";
  stack.forEach((l, i) => {
    const suffix = i || "",
      out = "over" + suffix;
    const expr = call(
      l,
      "glslOverlay" + suffix,
      "glslOverlayParams" + suffix,
      rgb,
    );
    body.push(`${l.info.surface ? "Surface" : "vec4"} ${out} = ${expr};`);
    if (l.mask) {
      const weight = "weight" + suffix,
        mixed = "mixed" + suffix;
      body.push(
        `float ${weight}=surfaceUnit(${out}.coverage, 0.0);`,
        `vec3 ${mixed}=mix(${rgb}, glslLayerColour(${out}.rgb), ${weight});`,
      );
      rgb = mixed;
      h += ` + ${weight} * glslLayerH(${out}.w)`;
      rough = `mix(${rough},surfaceUnit(${out}.rough,roughness),${weight})`;
      metal = `mix(${metal},surfaceUnit(${out}.metal,metalness),${weight})`;
      glow = `mix(${glow},surfaceGlow(${out}.emission),${weight})`;
    } else {
      rgb = out + ".rgb";
      if (i + 1 < stack.length) rgb = "glslLayerColour(" + rgb + ")";
      h += " + glslLayerH(" + out + ".w)";
      if (l.info.surface) {
        rough = out + ".rough";
        metal = out + ".metal";
        glow += " + surfaceGlow(" + out + ".emission)";
        alpha += " * surfaceUnit(" + out + ".coverage, 0.0)";
      }
    }
  });
  body.push(`return ${type}(${rgb}, ${h}${surface ? ", " + [glow, rough, metal, alpha].join(", ") : ""});
}`);
  const kernel = [...defs, ...body].join("\n");
  if (viewDir && material.userData.reliefLimit)
    throw Error("viewDir layers cannot use vertex displacement");
  if (height && !viewDir)
    heights.set(material, {
      kernel,
      uniforms,
      call: "glslLayers(p,n,underlying).w",
    });
  // Noise already declares the shared height-to-normal helper.
  const noise = noiseDrawnOn(material);
  const head = kernel + (height && !noise ? perturbHeightNormal : "");
  const colour = !height
    ? LAYERS_COLOUR
    : sampled
      ? LAYERS_SAMPLED
      : LAYERS_HEIGHT;
  if (all.some((l) => l.info.arity >= 5)) uniforms.glslTime = clock;
  const backing = noise
    ? "noise"
    : grainOf(material)
      ? "grain"
      : textureProjectionOf(material);
  const chain = backing ? material.onBeforeCompile.bind(material) : undefined;
  material.onBeforeCompile = (shader, renderer) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${GLSL_VARYINGS}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>${GLSL_VERTEX}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>${GLSL_VARYINGS}\n${head}\n`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>${colour}`,
      );
    if (viewDir) addViewDir(shader);
    if (surface) shader.fragmentShader = surfaceFragment(shader.fragmentShader);
    if (height)
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>${GLSL_BUMP}`,
      );
    // Both callbacks insert code immediately after the same Three chunks.
    // Insert the backing last so its colour and bump run first.
    chain?.(shader, renderer);
  };
  const key =
    glslOverlayProgram(
      under?.shade,
      stack.map((l) => l.shade),
      stack.map((l) => l.mask),
      under?.mask,
    ) + (backing ?? "");
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
}

// The same validated expressions and uniforms drive the visible and shadow
// vertices. Keep the input position undeformed in every pass, and use the
// original tangent plane for bump gradients so height isn't applied twice.
const heights = new WeakMap<
  THREE.Material,
  {
    kernel: string;
    call: string;
    uniforms: Record<string, THREE.IUniform>;
  }
>();
export function applyGlslDisplacement(
  material: THREE.MeshStandardMaterial,
  limit: number,
  clock: GlslClock = { value: 0 },
) {
  const height = heights.get(material);
  if (!height)
    throw Error(
      "displacement needs a vec4 or Surface shader without shells or cutout",
    );
  if (!Number.isFinite(Math.fround(limit)) || Math.fround(limit) <= 0)
    throw Error("displacement needs a positive finite limit");
  // Grain's map holds a random lookup table, not an image. Both grain and
  // noise use fragment derivatives; in vertex passes the base input is the
  // nominal material tint. Their pattern remains visible to fragment layers.
  const texture = grainOf(material) ? null : material.map;
  const projection = textureProjectionOf(material);
  const uniforms: Record<string, THREE.IUniform> = {
    ...height.uniforms,
    glslTime: clock,
    glslLimit: { value: limit },
    glslTint: { value: material.color },
  };
  if (texture) {
    uniforms.glslPicture = { value: texture };
    uniforms.glslUV = { value: texture.matrix };
  }
  const sample = !texture
    ? ""
    : projection === "triplanar"
      ? `
  vec3 f=mix(vec3(1.),vec3(-1.),lessThan(n,vec3(0.)));
  vec3 w=pow(abs(n),vec3(4.));
  w/=w.x+w.y+w.z;
  underlying*=texture2D(glslPicture,vec2(-p.z*f.x,p.y)+.5).rgb*w.x
    +texture2D(glslPicture,vec2(p.x,-p.z*f.y)+.5).rgb*w.y
    +texture2D(glslPicture,vec2(p.x*f.z,p.y)+.5).rgb*w.z;`
      : "underlying*=texture2D(glslPicture,(glslUV*vec3(uv,1.)).xy).rgb;";
  const header = `
uniform float glslLimit;
uniform float roughness;
uniform float metalness;
uniform vec3 glslTint;
${texture ? "uniform sampler2D glslPicture; uniform mat3 glslUV;" : ""}
${height.kernel}
`;
  const shift = `
{
  vec3 p=vGlslPosition;
  vec3 n=dot(vGlslNormal,vGlslNormal)>0.?normalize(vGlslNormal):vec3(0.,0.,1.);
  vec3 underlying=glslTint;
  ${sample}
  float rise=${height.call};
  if(!isnan(rise)&&!isinf(rise)) transformed+=n*clamp(rise,-glslLimit,glslLimit)/glslFrame;
}
`;
  const depth = new THREE.MeshDepthMaterial();
  const distance = new THREE.MeshDistanceMaterial();
  const key =
    material.customProgramCacheKey() +
    ":displacement:" +
    (texture ? (projection ?? "uv") : "none");
  for (const pass of [material, depth, distance]) {
    const compile = pass.onBeforeCompile.bind(pass);
    pass.customProgramCacheKey = () => key;
    pass.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      if (pass !== material) {
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "$&" + GLSL_VARYINGS)
          .replace("#include <begin_vertex>", "$&" + GLSL_VERTEX);
      } else {
        const original = "\nvarying vec3 vRestView;\n";
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "$&" + original)
          .replace(
            GLSL_VERTEX,
            GLSL_VERTEX +
              "\nvRestView=(modelViewMatrix*vec4(position,1.)).xyz;\n",
          );
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "$&" + original)
          .replace(/noiseBumped\(\s*-vViewPosition,/g, "noiseBumped(vRestView,")
          .replace(
            "#include <normal_fragment_begin>",
            `
#define vViewPosition (-vRestView)
#include <normal_fragment_begin>
#undef vViewPosition
`,
          );
      }
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "$&" + header)
        .replace(GLSL_VERTEX, GLSL_VERTEX + shift);
    };
    pass.needsUpdate = true;
  }
  shadows.set(material, { depth, distance });
  material.addEventListener("dispose", () => {
    depth.dispose();
    distance.dispose();
  });
}

// The same base material can be shared by many meshes. Install one pair of
// shadow materials per base and release both with it. Each shadow shader
// runs the validated function once, with no perturbation or lighting.
const shadows = new WeakMap<
  THREE.Material,
  ReturnType<typeof makeCutoutShadows>
>();
function makeCutoutShadows(
  base: THREE.MeshStandardMaterial,
  shade: string,
  params: { value: THREE.Vector4 },
  clock: GlslClock,
  more: string,
  shell?: Shell,
  up = false,
) {
  const depth = new THREE.MeshDepthMaterial();
  const distance = new THREE.MeshDistanceMaterial();
  const head = [
    GLSL_VARYINGS,
    SURFACE_HEAD,
    GLSL_UNIFORMS,
    shade,
    "uniform vec3 cutoutBase; uniform float cutoutOpacity;",
  ].join("\n");
  const test = shell?.[3]
    ? "if(cutoutOpacity < 0.5) discard;"
    : `${GLSL_NORMAL}
    float mask = shade(vGlslPosition, glslNormal, cutoutBase${more}).coverage;
    ${up ? `if(glslNormal.y <= 0.5) mask=${shell ? "0.0" : "1.0"};` : ""}
    ${shell ? SHELL_FADE : ""}
    if (cutoutOpacity * surfaceUnit(mask, 0.0) < 0.5) discard;
  `;
  for (const shadow of [depth, distance]) {
    shadow.customProgramCacheKey = () =>
      `${GLSL_PROGRAM}:cutout-shadow:${base.flatShading}:${shade}${shell?.[3] ? ":strands:" + (shell[4] ?? "") : shell ? ":shell" : ""}${up ? ":up" : ""}`;
    shadow.onBeforeCompile = (shader) => {
      shader.uniforms.glslParams = params;
      shader.uniforms.glslTime = clock;
      shader.uniforms.cutoutBase = { value: base.color };
      shader.uniforms.cutoutOpacity = {
        get value() {
          return base.opacity;
        },
      };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>${GLSL_VARYINGS}`)
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>${GLSL_VERTEX}`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${head}\n`)
        .replace(
          "#include <alphatest_fragment>",
          base.flatShading ? "#define FLAT_SHADED\n" + test : test,
        );
      shiftShell(shader, shell);
    };
  }
  base.addEventListener("dispose", () => {
    depth.dispose();
    distance.dispose();
  });
  return { depth, distance };
}
export function attachCutoutShadows(
  mesh: THREE.Mesh,
  material: THREE.Material,
) {
  const pair = shadows.get(material);
  if (!pair) return;
  if (Array.isArray(mesh.material) && mesh.material.length !== 1)
    throw new Error("coverageMode cutout requires a single material per mesh");
  mesh.customDepthMaterial = pair.depth;
  mesh.customDistanceMaterial = pair.distance;
}

type Shell = readonly [
  number,
  number,
  { value: number },
  boolean?,
  string?,
  number?,
  number?,
];

// Dither the last fractional layer at fixed root positions. Using the same
// mask on the light passes avoids casting from invisible tips.
const SHELL_FADE = `
if (glslFade < 1.0) {
 vec3 cell=floor(vGlslPosition * (12.0 / max(glslShell.y,1e-6)));
 float jitter=fract(52.982 * fract(dot(cell,vec3(.06711,.00584,.03173))));
 if (vShell - jitter/glslShell.x > glslFade) discard;
}
`;

// One seed per root, shared by both ribbons and both shadow passes.
const GROW_VERTEX = `
 float rootSeed=float((uint(gl_InstanceID)*1664525u+1013904223u)>>8u)/16777216.;
 vec4 blade=grow(vGlslPosition,vGlslNormal,glslParams,glslTime,vShell,rootSeed);
 vec3 bend=blade.xyz;
 if(vShell==0. || any(isnan(bend)) || any(isinf(bend))) bend=vec3(0.);
 float peak=max(max(abs(bend.x),abs(bend.y)),abs(bend.z));
 if(peak>0.){
   vec3 direction=bend/peak;
   bend=direction*min(peak,glslLimits.x/length(direction));
 }
 transformed.xz *= isnan(blade.w)||isinf(blade.w)?0.:clamp(blade.w,0.,glslLimits.y)/glslLimits.y;
 transformed += transpose(strandFrame)*bend;
`;

function ribbons(
  segments: number,
  x: number,
  y: number,
  z: number,
  growing: boolean,
) {
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  for (const alongX of [true, false]) {
    for (let j = 0; j <= segments; j++) {
      const t = j / segments,
        width = growing ? 1 : 1 - t;
      const a = positions.length / 3;
      for (const side of [-1, 1]) {
        positions.push(
          alongX ? side * x * width : 0,
          y * t,
          alongX ? 0 : side * z * width,
        );
        normals.push(alongX ? 0 : -1, 0, alongX ? 1 : 0);
        uv.push((side + 1) / 2, t);
      }
      if (j < segments) index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(index);
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}

// Keep p at the root. Only the projected vertex (including its view-space
// position for bump mapping) is offset. Mesh and both shadow passes agree.
function shiftShell(
  shader: Parameters<THREE.Material["onBeforeCompile"]>[0],
  shell?: Shell,
) {
  if (!shell) return;
  shader.uniforms.glslShell = { value: new THREE.Vector2(shell[0], shell[1]) };
  shader.uniforms.glslFade = shell[2];
  const varying = "\nvarying float vShell;\n";
  if (shell[3]) {
    const grow = shell[4];
    if (grow)
      shader.uniforms.glslLimits = {
        value: new THREE.Vector2(shell[5], shell[6]),
      };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "$&" +
          varying +
          (grow
            ? GLSL_UNIFORMS + "uniform vec2 glslLimits;\n" + grow + "\n"
            : ""),
      )
      .replace(
        GLSL_VERTEX,
        // Instance axes rotate a strand in physical units. Undo scale in
        // the parent axes before Three applies the instance transform.
        `
 mat3 strandFrame=mat3(instanceMatrix);
 vec3 glslFrame=max(vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz)),vec3(1e-6));
 vShell=uv.y;
 vGlslPosition=instanceMatrix[3].xyz*glslFrame;
 vGlslNormal=strandFrame[1];
 ${grow ? GROW_VERTEX : ""}
 transformed=transpose(strandFrame)*((strandFrame*transformed)/glslFrame);
 `,
      );
  } else
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "$&" + varying + "uniform vec2 glslShell;\n",
      )
      .replace(
        GLSL_VERTEX,
        GLSL_VERTEX +
          `
 vShell=(float(gl_InstanceID)+1.0)/glslShell.x;
 transformed+=vGlslNormal/max(length(vGlslNormal),1e-12)*glslShell.y*vShell/glslFrame;
 `,
      );
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <common>",
    "$&" + varying + "uniform vec2 glslShell; uniform float glslFade;\n",
  );
}

// Defer adding children until traversal is finished. A material may be
// shared by several meshes, so keep the request until all have been read.
export function drawShells(
  meshes: THREE.Mesh[],
  group: THREE.Group,
  draw: boolean,
  warn: (message: string) => void,
) {
  let triangles = 300000,
    vertices = 600000,
    layers = 1024,
    batches = 128,
    roots = 50000;
  for (const mesh of meshes) {
    const g = mesh.geometry;
    const base = mesh.material as THREE.MeshStandardMaterial;
    const shade = glslOf(base);
    if (
      !shade ||
      !g.attributes.normal ||
      !g.attributes.position ||
      (mesh as THREE.SkinnedMesh).isSkinnedMesh ||
      (mesh as THREE.InstancedMesh).isInstancedMesh ||
      Object.keys(g.morphAttributes).length
    )
      throw new Error(
        "shells need a static mesh with normals and a single material",
      );
    const [
      requested,
      h,
      up,
      far,
      near,
      width,
      source,
      segments = 1,
      bend = 0,
      surface = false,
    ] = base.userData.glslShells as readonly [
      number,
      number,
      boolean,
      number,
      number,
      number,
      string?,
      number?,
      number?,
      boolean?,
    ];
    const grow = source ? validateGrow(source) : undefined;
    if (
      !Number.isInteger(segments) ||
      segments < 1 ||
      segments > 8 ||
      !(bend >= 0 && Number.isFinite(Math.fround(bend))) ||
      (grow && !(Math.fround(width) > 0 && Number.isFinite(Math.fround(width))))
    )
      throw Error("Invalid strand limits");
    const rate = glslParamsOf(base)?.[0] ?? 0;
    if (width && surface && !(rate >= 1))
      throw Error("strands surface needs params.x >= 1");
    if (
      width &&
      !surface &&
      (!(g instanceof THREE.BoxGeometry) || !up || rate < 1)
    )
      throw Error(
        "strands gridXZ needs a cube, surfaceMask up and params.x >= 1",
      );
    if (!draw) continue;
    const v = g.attributes.position.count,
      t = Math.ceil((g.index?.count ?? v) / 3);
    const n = batches
      ? Math.min(
          requested,
          layers,
          Math.floor(triangles / t),
          Math.floor(vertices / v),
        )
      : 0;
    if (n < requested)
      warn(
        `shells: scene budget (300000 triangles, 600000 vertices, 1024 layers, 128 batches) reduced ${requested} layers to ${n}`,
      );
    if (!n) continue;
    batches--;
    layers -= n;
    vertices -= v * n;
    triangles -= t * n;
    const copy = base.clone();
    // Cutting away the far side may leave only the face toward the light.
    // Keep the solid base on its usual shadow side to avoid self-shadow acne.
    copy.shadowSide = THREE.DoubleSide;
    Reflect.deleteProperty(copy.userData, "glslShells");
    const fade = { value: 1 };
    applyGlsl(
      copy,
      shade,
      glslParamsOf(base),
      glslClock(group),
      true,
      [n, h, fade],
      up,
    );
    const child = new THREE.InstancedMesh(g, copy, n);
    child.castShadow = mesh.castShadow;
    child.receiveShadow = mesh.receiveShadow;
    // Local bounds omit the GPU offset, which depends on the world scale.
    child.frustumCulled = false;
    attachCutoutShadows(child, copy);
    if (!far) mesh.add(child);
    else {
      // Three updates LOD before collecting shadow casters. Keep the base
      // outside the switch. Shells alone use the far threshold at all angles.
      const lod = new THREE.LOD();
      lod.addLevel(child, 0);
      if (!g.boundingBox) g.computeBoundingBox();
      const bounds = g.boundingBox;
      let blades: THREE.InstancedMesh | undefined;
      let count = 0;
      if (width && bounds) {
        const scale = mesh.getWorldScale(new THREE.Vector3());
        const x = Math.abs(scale.x),
          y = Math.abs(scale.y),
          z = Math.abs(scale.z);
        const valid = [x, y, z, width / x, h / y, width / z].every(
          (k) => Math.fround(k) > 0 && Number.isFinite(Math.fround(k)),
        );
        // Half-open bounds prevent two touching tiles from owning the
        // same edge root (e.g. three cells across a unit cube).
        const x0 = Math.ceil(bounds.min.x * x * rate - 0.5),
          x1 = Math.ceil(bounds.max.x * x * rate - 0.5),
          z0 = Math.ceil(bounds.min.z * z * rate - 0.5),
          z1 = Math.ceil(bounds.max.z * z * rate - 0.5);
        const frames =
          surface && valid && batches
            ? surfaceRoots(g, new THREE.Vector3(x, y, z), rate, up, roots)
            : undefined;
        count = frames ? frames.length : (x1 - x0) * (z1 - z0);
        const segmented = !!grow || segments > 1;
        const tc = count * (segmented ? 4 * segments : 2),
          vc = count * (segmented ? 4 * (segments + 1) : 6);
        if (
          !batches ||
          !count ||
          !valid ||
          !(
            count <= roots &&
            tc <= triangles &&
            vc <= vertices &&
            Number.isFinite(Math.fround(bend / Math.min(x, y, z)))
          )
        ) {
          warn(
            `strands ${surface ? "surface" : "gridXZ"}: empty grid or scene budget exceeded (50000 roots), keeping shells`,
          );
        } else {
          batches--;
          roots -= count;
          triangles -= tc;
          vertices -= vc;
          const geo = segmented
            ? ribbons(segments, width, h, width, !!grow)
            : new THREE.BufferGeometry();
          if (!segmented) {
            geo.setAttribute(
              "position",
              new THREE.Float32BufferAttribute(
                [
                  -width,
                  0,
                  0,
                  width,
                  0,
                  0,
                  0,
                  h,
                  0,
                  0,
                  0,
                  -width,
                  0,
                  0,
                  width,
                  0,
                  h,
                  0,
                ],
                3,
              ),
            );
            geo.setAttribute(
              "uv",
              new THREE.Float32BufferAttribute(
                [0, 0, 1, 0, 0.5, 1, 0, 0, 1, 0, 0.5, 1],
                2,
              ),
            );
            geo.setAttribute(
              "normal",
              new THREE.Float32BufferAttribute(
                [0, 0, 1, 0, 0, 1, 0, 0, 1, -1, 0, 0, -1, 0, 0, -1, 0, 0],
                3,
              ),
            );
          }
          const mat = copy.clone();
          if (grow || surface) mat.flatShading = true;
          mat.side = THREE.DoubleSide;
          applyGlsl(mat, shade, glslParamsOf(base), glslClock(group), true, [
            1,
            h,
            { value: 1 },
            true,
            grow ?? "",
            bend,
            width,
          ]);
          // The root stays fixed throughout the height of both ribbons.
          blades = new THREE.InstancedMesh(geo, mat, count);
          const matrix = new THREE.Matrix4();
          let i = 0;
          if (frames)
            for (const frame of frames) blades.setMatrixAt(i++, frame);
          else
            for (let a = x0; a < x1; a++)
              for (let b = z0; b < z1; b++)
                blades.setMatrixAt(
                  i++,
                  matrix.makeTranslation(
                    (a + 0.5) / (rate * x),
                    bounds.max.y,
                    (b + 0.5) / (rate * z),
                  ),
                );
          blades.frustumCulled = false;
          blades.castShadow = child.castShadow;
          blades.receiveShadow = child.receiveShadow;
          attachCutoutShadows(blades, mat);
          blades.count = 0;
          lod.add(blades);
        }
      }
      const eye = new THREE.Vector3(),
        point = new THREE.Vector3(),
        inverse = new THREE.Matrix4();
      lod.update = (camera) => {
        if (!bounds) return;
        // Clamp in the geometry's axes and measure in scene units, so both
        // rotation and nonuniform scale are respected even far from the origin.
        eye.setFromMatrixPosition(camera.matrixWorld);
        point.copy(eye).applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
        bounds.clampPoint(point, point).applyMatrix4(mesh.matrixWorld);
        const d = point.distanceTo(eye);
        fade.value = 1 - THREE.MathUtils.smoothstep(d / far, 0.9, 1);
        // Keep the material in the render list even at zero instances. A
        // hidden first frame can change the shadow result on a later seek.
        const close = blades && d < near;
        if (blades) blades.count = close ? count : 0;
        child.count = !close && d < far ? n : 0;
      };
      mesh.add(lod);
    }
  }
  for (const mesh of meshes)
    Reflect.deleteProperty(
      (mesh.material as THREE.Material).userData,
      "glslShells",
    );
}
