// `glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { … }"`: the colour as a vec3
// function gives it, and in `w` a height the shading is tilted by. What is
// checked here is the material's side of it: that a vec3 function's shader
// and program are the ones they were, that a height is asked once where `n`
// is no part of it and three times (of one `n` and one `base`) where it may
// be, that a height that is no finite number is none before anything is
// taken from it, where the normal is tilted and what is left alone (the
// clearcoat, the opacity, the position), and that a function, a noise and a
// grain still take each other's place. What a function gives and whether `n`
// is in its height is the validator's, and tested with it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import {
  applyGlsl,
  glslDrawnOn,
  glslOf,
} from "../src/shapescript/glslMaterial";
import { glslMode, validateGlsl } from "../src/shapescript/glsl";
import { grainAskedOf } from "../src/shapescript/grain";
import {
  applyNoise,
  noiseOf,
  perturbHeightNormal,
} from "../src/shapescript/noise";

const STRIPES =
  "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }";
const SINE =
  "vec4 shade(vec3 p,vec3 n,vec3 base){ float h=.002*sin(120.0*p.x); return vec4(base,h); }";
/** A height that is another on a slope than on a floor. */
const SLOPED =
  "vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x) * n.y; return vec4(base, h); }";
const LEATHER = `vec4 shade(vec3 p, vec3 n, vec3 base) {
  vec3 t = vec3(p.x-.46*p.y,p.y-.43*p.x,.57*p.x+.76*p.y);
  vec3 a = sin(21.0*p+sin(31.0*p.zxy+11.0*p.yzx));
  vec3 b = sin(121.0*p+1.4*sin(159.0*p.zxy+27.0*p.yzx)+a);
  vec3 g = fract(t*vec3(27.0,38.0,31.0)+.57*a+.127*b);
  vec3 e = min(g,1.0-g);
  float r = min(min(e.x,e.y),e.z);
  float grain = 1.0-smoothstep(0.0,.14,r);
  float w = p.y-.61*p.x+.032*sin(6.0*p.x+4.0*p.z)+.012*a.x;
  float fold = 1.0-smoothstep(.0,.032,abs(fract(1.57*w+.39)-.5));
  vec3 dye = base*(1.0+.06*a.x-.12*grain-.18*fold);
  float height = -.00085*grain-.0024*fold;
  return vec4(dye,height);
 }`;

// The shader a vec3 function had in 8.27, to the letter.
const COLOUR_8_27 = `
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
const VARYINGS_8_27 = `
varying vec3 vGlslPosition;
varying vec3 vGlslNormal;
`;

const plain = THREE.ShaderLib.physical;
/** The shader three would compile for `material`, after its own hook. */
const compiled = (material: THREE.Material) => {
  const shader = {
    uniforms: {},
    vertexShader: plain.vertexShader,
    fragmentShader: plain.fragmentShader,
  };
  material.onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    undefined as unknown as THREE.WebGLRenderer,
  );
  return shader;
};
const made = (source: string): THREE.MeshStandardMaterial => {
  const material = new THREE.MeshStandardMaterial();
  applyGlsl(material, source);
  return material;
};
const chunks = (text: string) => text.match(/#include <\w+>/g);
const count = (text: string, part: string): number =>
  text.split(part).length - 1;
/** What a shader's `main` was given after `chunk`, up to the next one. */
const after = (text: string, chunk: string): string => {
  const from = text.indexOf(`#include <${chunk}>`);
  assert.ok(from >= 0, chunk);
  const start = from + `#include <${chunk}>`.length;
  const end = text.indexOf("#include <", start);
  return text.slice(start, end).trim();
};

describe("a `vec3 shade`, beside the height", () => {
  it("is the shader and the program it was", () => {
    const shade = validateGlsl(STRIPES);
    assert.equal(glslMode(shade), 3);
    const material = made(STRIPES);
    const { vertexShader, fragmentShader } = compiled(material);
    assert.equal(
      fragmentShader,
      plain.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>${VARYINGS_8_27}\n${shade}\n`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>${COLOUR_8_27}`,
        ),
    );
    assert.equal(vertexShader, compiled(made(SINE)).vertexShader);
    assert.equal(
      material.customProgramCacheKey(),
      `shapescript-glsl-1:${shade}`,
    );
    for (const none of ["noiseBumped", "glslDH", "glslH", "isnan"])
      assert.equal(fragmentShader.includes(none), false, none);
  });
});

describe("a `vec4 shade`", () => {
  it("is kept as validated, and a program of its own text", () => {
    const material = made(SINE);
    const shade = validateGlsl(SINE);
    assert.ok(shade.startsWith("vec4 shade(vec3 p, vec3 n, vec3 base) {"));
    assert.equal(glslOf(material), shade);
    assert.ok(glslDrawnOn(material));
    assert.equal(
      material.customProgramCacheKey(),
      `shapescript-glsl-1:${shade}`,
    );
    // The same function, written another way, is the same program; another
    // function, and the same one as a vec3, are not.
    const spaced = made(SINE.replace("{ ", "{\n  ").replace(/,/g, " , "));
    assert.equal(
      spaced.customProgramCacheKey(),
      material.customProgramCacheKey(),
    );
    assert.equal(
      compiled(spaced).fragmentShader,
      compiled(material).fragmentShader,
    );
    for (const other of [SLOPED, STRIPES, SINE.replace("120.0", "121.0")])
      assert.notEqual(
        made(other).customProgramCacheKey(),
        material.customProgramCacheKey(),
      );
    // One that does not validate leaves the material as it was.
    const bad = SINE.replace("vec4(base,h)", "base");
    assert.throws(() => applyGlsl(material, bad), /glsl: /);
    assert.equal(glslOf(material), shade);
  });

  it("asks a height `n` is no part of once, and takes the pixels' change of it", () => {
    assert.equal(glslMode(validateGlsl(SINE)), 4);
    const { vertexShader, fragmentShader } = compiled(made(SINE));
    assert.deepEqual(chunks(fragmentShader), chunks(plain.fragmentShader));
    assert.deepEqual(chunks(vertexShader), chunks(plain.vertexShader));
    // Declared once, before `main`, with the two functions it needs.
    const main = fragmentShader.indexOf("void main()");
    for (const declared of [
      "vec4 shade(vec3 p, vec3 n, vec3 base) {",
      "float glslH(float h) {",
      "vec3 noiseBumped(vec3 at, vec3 n, vec2 dH, float facing) {",
    ]) {
      assert.equal(count(fragmentShader, declared), 1, declared);
      assert.ok(fragmentShader.indexOf(declared) < main, declared);
    }
    assert.ok(fragmentShader.includes(perturbHeightNormal));
    // One call, where the colour is set and nowhere else.
    const colour = after(fragmentShader, "color_fragment");
    assert.equal(count(fragmentShader, "shade(vGlslPosition"), 1);
    assert.ok(
      colour.includes(
        "vec4 glslShaded = shade(vGlslPosition, glslNormal, diffuseColor.rgb);",
      ),
    );
    // The height is made a finite number, then its change is taken: not in
    // a branch, and of nothing else.
    assert.match(
      colour,
      /float glslHeight = glslH\(glslShaded\.w\);\nvec2 glslDH = vec2\(dFdx\(glslHeight\), dFdy\(glslHeight\)\);\n/,
    );
    assert.match(
      fragmentShader,
      /float glslH\(float h\) \{ return isnan\(h\) \|\| isinf\(h\) \? 0\.0 : h; \}/,
    );
    // The colour is the vec4's, held to 0 to 1 as a vec3's is.
    assert.ok(
      colour.endsWith(
        COLOUR_8_27.slice(
          COLOUR_8_27.indexOf("diffuseColor.rgb = vec3("),
        ).trim(),
      ),
    );
    assert.ok(
      colour.startsWith((COLOUR_8_27.split("vec3 glslShaded")[0] ?? "").trim()),
    );
  });

  it("asks a height `n` may be part of twice more, of the same `n` and `base`", () => {
    assert.equal(glslMode(validateGlsl(SLOPED)), 5);
    const { fragmentShader } = compiled(made(SLOPED));
    const colour = after(fragmentShader, "color_fragment");
    assert.equal(count(fragmentShader, "shade(vGlslPosition"), 3);
    assert.ok(colour.includes("vec3 glslBase = diffuseColor.rgb;"));
    assert.ok(
      colour.includes(
        "vec4 glslShaded = shade(vGlslPosition, glslNormal, glslBase);",
      ),
    );
    // Each height is made finite before the difference is taken.
    assert.match(
      colour,
      /vec2 glslDH = vec2\(\s*glslH\(shade\(vGlslPosition \+ dFdx\(vGlslPosition\), glslNormal, glslBase\)\.w\),\s*glslH\(shade\(vGlslPosition \+ dFdy\(vGlslPosition\), glslNormal, glslBase\)\.w\)\s*\) - glslH\(glslShaded\.w\);/,
    );
    // No change of the normal or of the height itself is taken.
    assert.equal(/dFd[xy]\((glslNormal|vGlslNormal|glslH)/.test(colour), false);
    assert.ok(
      colour.endsWith(
        COLOUR_8_27.slice(
          COLOUR_8_27.indexOf("diffuseColor.rgb = vec3("),
        ).trim(),
      ),
    );
  });

  it("tilts the normal after the material's maps, and nothing else", () => {
    for (const source of [SINE, SLOPED, LEATHER]) {
      const { fragmentShader } = compiled(made(source));
      const bump = after(fragmentShader, "normal_fragment_maps");
      // In view space, on the side that is seen; a tilt that is no
      // direction is left out.
      assert.equal(
        bump,
        "vec3 glslBumped = noiseBumped(-vViewPosition, normal, glslDH, faceDirection);\n" +
          "if (glslDH != vec2(0.0) && abs(dot(glslBumped, glslBumped) - 1.0) < 0.1) normal = glslBumped;",
      );
      // No change of height keeps the normal as it was, to the bit; and
      // the tilt is asked for before that is looked at, in no branch.
      assert.ok(
        bump.indexOf("noiseBumped(") < bump.indexOf("glslDH != vec2(0.0)"),
      );
      assert.equal(
        /if\s*\([^\n]*\)\s*(\{[^}]*)?noiseBumped\(/.test(bump),
        false,
      );
      assert.equal(count(fragmentShader, "noiseBumped("), 2);
      // The clearcoat's normal is read after, from the shape's own.
      assert.ok(
        fragmentShader.indexOf("#include <normal_fragment_maps>") <
          fragmentShader.indexOf("#include <clearcoat_normal_fragment_begin>"),
      );
      assert.equal(fragmentShader.includes("clearcoatNormal"), false);
      assert.equal(fragmentShader.includes("nonPerturbedNormal"), false);
      // `w` is no opacity and moves nothing.
      assert.equal(/diffuseColor\.a|gl_FragDepth/.test(fragmentShader), false);
      const { vertexShader } = compiled(made(source));
      assert.equal(vertexShader, compiled(made(STRIPES)).vertexShader);
      assert.equal(vertexShader.includes("transformed +="), false);
    }
  });

  it("leaves a surface it can not tilt as it is", () => {
    // What the tilt is made by: a pixel with no size gives the normal back.
    assert.match(perturbHeightNormal, /if \(det == 0\.0\) return n;/);
    assert.match(
      perturbHeightNormal,
      /return normalize\(abs\(det\) \* n - sign\(det\) \* \(dH\.x \* r1 \+ dH\.y \* r2\)\);/,
    );
    // No height is cut at a size: only what is no finite number is none.
    const { fragmentShader } = compiled(made(SINE));
    const ours = fragmentShader
      .split("\n")
      .filter((line) => /glsl(H|DH|Height|Bumped)/.test(line))
      .join("\n");
    assert.equal(/1e\d|[<>]=? *\d{2,}/.test(ours), false);
  });

  it("draws the user's leather, in one evaluation", () => {
    const shade = validateGlsl(LEATHER);
    assert.equal(glslMode(shade), 4);
    const { fragmentShader } = compiled(made(LEATHER));
    assert.ok(fragmentShader.includes(shade));
    assert.equal(count(fragmentShader, "shade(vGlslPosition"), 1);
  });
});

describe("a height, a noise and a grain", () => {
  const meshMaterials = (script: string): THREE.MeshStandardMaterial[] => {
    const group = astToThreeJS(parseShapeScript(script));
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    const found: THREE.MeshStandardMaterial[] = [];
    group.traverse((object) => {
      if (object instanceof THREE.Mesh) found.push(object.material);
    });
    return found;
  };
  const quoted = JSON.stringify(SINE);

  it("take each other's place: the later line is the one drawn", () => {
    const [height, noisy, again, grained] = meshMaterials(
      [
        `cube { glsl ${quoted} }`,
        `group {\n glsl ${quoted}\n noise color 1 0 0 bump 1\n cube\n}`,
        `group {\n noise color 1 0 0 bump 1\n glsl ${quoted}\n cube\n}`,
        `group {\n glsl ${quoted}\n grain y\n cube\n}`,
      ].join("\n"),
    ) as [
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
    ];
    assert.equal(glslOf(height), validateGlsl(SINE));
    assert.equal(noiseOf(height), undefined);
    assert.equal(height.transparent, false);
    assert.equal(height.opacity, 1);

    assert.equal(glslOf(noisy), undefined);
    assert.ok(noiseOf(noisy));
    assert.equal(noisy.customProgramCacheKey(), "shapescript-noise-1");
    assert.equal(compiled(noisy).fragmentShader.includes("glsl"), false);

    assert.equal(glslOf(again), validateGlsl(SINE));
    assert.equal(noiseOf(again), undefined);
    assert.equal(again.customProgramCacheKey(), height.customProgramCacheKey());
    assert.equal(
      compiled(again).fragmentShader,
      compiled(height).fragmentShader,
    );
    assert.equal(compiled(again).fragmentShader.includes("noiseValue"), false);

    assert.equal(glslOf(grained), undefined);
    assert.ok(grainAskedOf(grained));
  });

  it("a noise's shader is the one it was, with the one function shared", () => {
    const material = new THREE.MeshStandardMaterial();
    applyNoise(material, {
      colour: [1, 0, 0],
      opacity: 1,
      scale: 1,
      bump: 1,
      seed: 0,
    } as unknown as Parameters<typeof applyNoise>[1]);
    const { fragmentShader } = compiled(material);
    assert.equal(material.customProgramCacheKey(), "shapescript-noise-1");
    assert.equal(count(fragmentShader, perturbHeightNormal), 1);
    assert.equal(count(fragmentShader, "vec3 noiseBumped("), 1);
    assert.match(
      fragmentShader,
      /#endif\n\/\/ The normal of a surface raised by a height/,
    );
    assert.match(
      fragmentShader,
      /#include <normal_fragment_maps>\s+#ifdef NOISE_BUMP\s+normal = noiseBumped\(\s+-vViewPosition,\s+normal,/,
    );
    assert.equal(fragmentShader.includes("glsl"), false);
  });
});
