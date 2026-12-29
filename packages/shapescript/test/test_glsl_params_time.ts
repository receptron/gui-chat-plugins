// `shade(vec3 p, vec3 n, vec3 base, vec4 params, float time)`: a function
// given the material's four numbers (`params a b c d`) and the scene's time.
// What is checked here: the two heads and no other, what the result reads
// (a local nothing returns does not count), that the three-argument form is
// as it was, where a `params` line applies and where it is an error with
// its line, that materials that differ only in their numbers share one
// program and not one uniform, and that the time is the model's own, set by
// `seekPose` and by nothing else.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript, partDirectives } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import {
  applyGlsl,
  glslClock,
  glslOf,
  glslParamsOf,
} from "../src/shapescript/glslMaterial";
import { glslInfo, glslMode, validateGlsl } from "../src/shapescript/glsl";
import { failureOf } from "../src/shapescript/diagnostics";
import { disposeObject3D } from "../src/shapescript/dispose";
import { seekPose } from "../src/shapescript/pose";

const HEAD = "shade(vec3 p, vec3 n, vec3 base, vec4 params, float time)";
const PULSE = `vec3 ${HEAD} { return base * (0.5 + 0.5 * cos(time * params.x)); }`;
const RIPPLE = `vec4 ${HEAD} {
  float wavelength = max(abs(params.x), .0001);
  float period = max(abs(params.z), .001);
  float k = 6.2831853 / wavelength;
  float phase = 6.2831853 * (time / period + params.w);
  float a = sin(k * p.x - phase);
  float b = sin(k * (.6 * p.x + .8 * p.z) * 1.7 - 2.0 * phase);
  float h = params.y * (.72 * a + .28 * b);
  return vec4(base, h);
 }`;
const STRIPES =
  "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }";

const WATER = `export define RippleWater shader {
 color .065 .24 .32
 roughness .18
 params .28 .004 6 0
 glsl "${RIPPLE}"
}`;

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

function build(script: string): THREE.Group {
  return astToThreeJS(parseShapeScript(script));
}
function materials(model: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const found: THREE.MeshStandardMaterial[] = [];
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) found.push(mesh.material as THREE.MeshStandardMaterial);
  });
  return found;
}
/** The shader a renderer would be given for `material`. */
function compiled(
  material: THREE.Material,
  lib = THREE.ShaderLib.standard,
): Shader {
  const shader = {
    uniforms: THREE.UniformsUtils.clone(lib.uniforms),
    vertexShader: lib.vertexShader,
    fragmentShader: lib.fragmentShader,
  } as unknown as Shader;
  material.onBeforeCompile(shader, undefined as never);
  return shader;
}
function lineOf(script: string): number | undefined {
  try {
    build(script);
  } catch (error) {
    return (error as { line?: number }).line ?? failureOf(error)?.line;
  }
  return assert.fail("expected an error");
}

describe("glsl: a shade of five arguments", () => {
  it("is read and written as itself, and again as the same", () => {
    const once = validateGlsl(RIPPLE);
    assert.match(
      once,
      /^vec4 shade\(vec3 p, vec3 n, vec3 base, vec4 params, float time\) \{/,
    );
    assert.equal(validateGlsl(once), once);
    assert.deepEqual(glslInfo(once), {
      mode: 4,
      arity: 5,
      time: true,
      params: true,
    });
  });

  it("takes three arguments or five, and those five", () => {
    for (const head of [
      "shade(vec3 p, vec3 n, vec3 base, vec4 params)",
      "shade(vec3 p, vec3 n, vec3 base, float time)",
      "shade(vec3 p, vec3 n, vec3 base, float time, vec4 params)",
      "shade(vec3 p, vec3 n, vec3 base, vec3 params, float time)",
      "shade(vec3 p, vec3 n, vec3 base, vec4 q, float time)",
      "shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float more)",
    ])
      assert.throws(
        () => validateGlsl(`vec3 ${head} { return base; }`),
        /glsl:/,
      );
    assert.throws(
      () =>
        validateGlsl(
          "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params) { return base; }",
        ),
      /3 arguments, or 5/,
    );
  });

  it("keeps `params` and `time` as a local's names in the form of three", () => {
    const text = validateGlsl(
      "vec3 shade(vec3 p, vec3 n, vec3 base) { float time = p.x; vec3 params = base * time; return params; }",
    );
    assert.equal(
      text,
      "vec3 shade(vec3 p, vec3 n, vec3 base) { float shade_l0 = p.x; vec3 shade_l1 = base * shade_l0; return shade_l1; }",
    );
    assert.deepEqual(glslInfo(text), {
      mode: 3,
      arity: 3,
      time: false,
      params: false,
    });
    // In the form of five they are the arguments, and outside the 16 locals.
    assert.throws(
      () => validateGlsl(`vec3 ${HEAD} { float time = 1.0; return base; }`),
      /already defined/,
    );
    const locals = Array.from(
      { length: 16 },
      (_, at) => `float l${at} = time + params.x;`,
    ).join(" ");
    assert.match(
      validateGlsl(`vec3 ${HEAD} { ${locals} return base * l15; }`),
      /shade_l15/,
    );
    assert.throws(
      () =>
        validateGlsl(
          `vec3 ${HEAD} { ${locals} float one = 1.0; return base; }`,
        ),
      /more than 16 locals/,
    );
  });

  it("says what the result reads, a component at a time", () => {
    const info = (body: string, gives = "vec3") =>
      glslInfo(validateGlsl(`${gives} ${HEAD} { ${body} }`));
    // A local that reads `time` and is returned by nothing.
    assert.equal(info("float unused = sin(time); return base;").time, false);
    assert.equal(info("float t = sin(time); return base * t;").time, true);
    assert.equal(
      info("vec2 v = vec2(time, 1.0); return base * v.y;").time,
      false,
    );
    assert.equal(
      info("vec2 v = vec2(time, 1.0); return base * v.x;").time,
      true,
    );
    assert.equal(info("return base * params.wzy;").params, true);
    assert.equal(info("return base;").params, false);
    assert.equal(info("return base * length(vec2(time, 1.0));").time, true);
    // The height: once for `p`, `params`, `time` and numbers …
    assert.equal(
      info("return vec4(base, params.y * sin(p.x + time));", "vec4").mode,
      4,
    );
    assert.equal(
      info("return vec4(cos(time) * base * n.y, 0.001);", "vec4").mode,
      4,
    );
    // … and three times where `n` or `base` is, or may be, part of it.
    assert.equal(info("return vec4(base, n.y * params.y);", "vec4").mode, 5);
    assert.equal(info("return vec4(base, base.r * params.y);", "vec4").mode, 5);
    assert.equal(
      info("return vec4(base, dot(base, vec3(time)));", "vec4").mode,
      5,
    );
    assert.equal(info("return vec4(p, base.r - base.r);", "vec4").mode, 5);
    assert.equal(info("return base * n * time;").mode, 3);
  });

  it("leaves the form of three as it was: `base` in a height is asked once", () => {
    const old = validateGlsl(
      "vec4 shade(vec3 p, vec3 n, vec3 base) { return vec4(base, base.r * 0.001); }",
    );
    assert.equal(glslMode(old), 4);
    assert.equal(
      glslMode(
        validateGlsl(
          "vec4 shade(vec3 p, vec3 n, vec3 base) { return vec4(base, n.y); }",
        ),
      ),
      5,
    );
  });
});

describe("glsl: `params` in a script", () => {
  it("gives a shader's own numbers to each shape that names it, and a shape's to that shape", () => {
    const model = build(`${WATER}
cube {\n size 2 .02 2\n material RippleWater\n}
cube {\n size 2 .02 2\n material RippleWater\n color .04 .17 .21\n params .16 .007 3 .25\n}
cube {\n size 2 .02 2\n material RippleWater\n}`);
    const [left, right, after] = materials(model);
    assert.ok(left && right && after);
    const f = Math.fround;
    assert.deepEqual(glslParamsOf(left), [f(0.28), f(0.004), 6, 0]);
    assert.deepEqual(glslParamsOf(right), [f(0.16), f(0.007), 3, 0.25]);
    // The definition and the next shape that names it are as they were.
    assert.deepEqual(glslParamsOf(after), glslParamsOf(left));
    // One program, a uniform each, one time.
    assert.equal(left.customProgramCacheKey(), right.customProgramCacheKey());
    assert.equal(
      left.customProgramCacheKey(),
      `shapescript-glsl-1:${validateGlsl(RIPPLE)}`,
    );
    const [a, b] = [compiled(left), compiled(right)];
    assert.notEqual(a.uniforms.glslParams, b.uniforms.glslParams);
    assert.deepEqual(a.uniforms.glslParams?.value.toArray(), [
      f(0.28),
      f(0.004),
      6,
      0,
    ]);
    assert.deepEqual(b.uniforms.glslParams?.value.toArray(), [
      f(0.16),
      f(0.007),
      3,
      0.25,
    ]);
    assert.equal(a.uniforms.glslTime, b.uniforms.glslTime);
    assert.equal(a.uniforms.glslTime, glslClock(model));
    assert.match(
      a.fragmentShader,
      /uniform vec4 glslParams;\nuniform float glslTime;/,
    );
    assert.match(
      a.fragmentShader,
      /shade\(vGlslPosition, glslNormal, diffuseColor\.rgb, glslParams, glslTime\)/,
    );
  });

  it("is the same whichever shape comes first", () => {
    const one = "cube { material RippleWater }";
    const other = "cube {\n material RippleWater\n params .16 .007 3 .25\n}";
    const [a, b] = materials(build(`${WATER}\n${one}\n${other}`));
    const [c, d] = materials(build(`${WATER}\n${other}\n${one}`));
    assert.ok(a && b && c && d);
    assert.deepEqual(glslParamsOf(a), glslParamsOf(d));
    assert.deepEqual(glslParamsOf(b), glslParamsOf(c));
    assert.equal(compiled(a).fragmentShader, compiled(c).fragmentShader);
  });

  it("is 0s where none are given, and replaced whole", () => {
    const model = build(`glsl "${PULSE}"
cube
params 1 2 3 4
cube
group {
  params 5 0 0 0
  cube
}
cube`);
    assert.deepEqual(materials(model).map(glslParamsOf), [
      [0, 0, 0, 0],
      [1, 2, 3, 4],
      [5, 0, 0, 0],
      [1, 2, 3, 4],
    ]);
  });

  it("ends with its function: another, none, a noise, a grain, a preset", () => {
    for (const line of [
      `glsl "${STRIPES}"`,
      "glsl none",
      "noise color 1 0 0",
      "grain y",
      "material gold",
    ]) {
      const model = build(`glsl "${PULSE}"
params 1 2 3 4
${line}
cube`);
      const [material] = materials(model);
      assert.ok(material);
      const params = glslParamsOf(material);
      assert.ok(
        params === undefined || params.every((each) => each === 0),
        line,
      );
    }
    // A new function of five arguments begins at 0s too.
    const [fresh] = materials(
      build(`glsl "${PULSE}"\nparams 1 2 3 4\nglsl "${RIPPLE}"\ncube`),
    );
    assert.ok(fresh);
    assert.deepEqual(glslParamsOf(fresh), [0, 0, 0, 0]);
  });

  it("may stand before `glsl` in a shader, and with a shape's own `glsl`", () => {
    const [material] = materials(
      build(`cube {\n params 1 2 3 4\n glsl "${PULSE}"\n}`),
    );
    assert.ok(material);
    assert.deepEqual(glslParamsOf(material), [1, 2, 3, 4]);
  });

  it("takes expressions, and a value of four", () => {
    const [material] = materials(
      build(
        `define four 1 2 3 4\ndefine k 2\nglsl "${PULSE}"\ncube { params four }\ncube { params k k*2 -k 0 }`,
      ),
    );
    assert.ok(material);
    assert.deepEqual(glslParamsOf(material), [1, 2, 3, 4]);
    assert.deepEqual(
      glslParamsOf(
        materials(
          build(`define k 2\nglsl "${PULSE}"\ncube { params k k*2 -k 0 }`),
        )[0] as THREE.Material,
      ),
      [2, 4, -2, 0],
    );
  });

  it("is an error at its line with nothing to be given to", () => {
    const at = (script: string, message: RegExp): number | undefined => {
      assert.throws(() => build(script), message);
      return lineOf(script);
    };
    assert.equal(at("cube\nparams 1 2 3 4\ncube", /no `glsl` function/), 2);
    assert.equal(
      at(`glsl "${STRIPES}"\ncube {\n params 1 2 3 4\n}`, /takes three/),
      3,
    );
    assert.equal(at(`glsl "${PULSE}"\n\nparams 1 2 3`, /3 are given/), 3);
    assert.equal(at(`glsl "${PULSE}"\nparams 1 2 3 4 5`, /5 are given/), 2);
    assert.equal(at(`glsl "${PULSE}"\nparams 1e39 0 0 0`, /finite/), 2);
    assert.equal(at(`glsl "${PULSE}"\nparams 1/0 0 0 0`, /finite|zero/i), 2);
    assert.equal(
      at(`glsl "${PULSE}"\nnoise color 1 0 0\nparams 1 2 3 4`, /no `glsl`/),
      3,
    );
    // In a shader the whole block is read.
    assert.equal(
      at(
        "define Plain shader {\n color 1 0 0\n params 1 2 3 4\n}",
        /no `glsl`/,
      ),
      3,
    );
    assert.equal(
      at(
        `define Old shader {\n params 1 2 3 4\n glsl "${STRIPES}"\n}`,
        /takes three/,
      ),
      2,
    );
    assert.equal(
      at(
        `define Bad shader {\n glsl "${PULSE}"\n params 1 2\n}\ncube { material Bad }`,
        /2 are given/,
      ),
      3,
    );
    assert.equal(
      at(
        `define leaf { cube }\nglsl "${PULSE}"\nleaf {\n params 1 2 3 4\n}`,
        /not an option of `leaf`/,
      ),
      4,
    );
  });

  it("stays a script's own word where it has one", () => {
    const model = build(`define params 3
define leaf {
  option params 1
  cube { size params }
}
leaf { params 2 }
cube { size params }`);
    assert.equal(materials(model).length, 2);
  });

  it("is kept where nothing is drawn", () => {
    const model = astToThreeJS(
      parseShapeScript(
        `${WATER}\ncube {\n material RippleWater\n params 1 2 3 4\n}`,
      ),
      { drawTextures: false },
    );
    const [material] = materials(model);
    assert.ok(material);
    assert.equal(glslOf(material), validateGlsl(RIPPLE));
    assert.deepEqual(glslParamsOf(material), [1, 2, 3, 4]);
  });
});

describe("glsl: `time`", () => {
  const MOVING = `${WATER}
animate {
 key 0 position 0 0 0
 key 6 position 0 0 0
 cube {\n size 2 .02 2\n material RippleWater\n}
}`;

  it("is the model's seconds, set by seekPose and read by reference", () => {
    const model = build(MOVING);
    const [material] = materials(model);
    assert.ok(material);
    // Stood before anything is compiled: the first draw is at that time.
    assert.equal(seekPose(model, 2), 2);
    const shader = compiled(material);
    assert.equal(shader.uniforms.glslTime?.value, 2);
    seekPose(model, 0.5);
    assert.equal(shader.uniforms.glslTime?.value, 0.5);
    // Kept within the scene's length, as the pose is.
    seekPose(model, 60);
    assert.equal(shader.uniforms.glslTime?.value, 6);
    assert.deepEqual(sceneInfoOf(model)?.warnings ?? [], []);
  });

  it("is one model's and not another's", () => {
    const [one, other] = [build(MOVING), build(MOVING)];
    seekPose(one, 2);
    seekPose(other, 4);
    assert.equal(glslClock(one).value, 2);
    assert.equal(glslClock(other).value, 4);
  });

  it("stands at 0 in a scene with no length, which is said", () => {
    const model = build(`${WATER}\ncube { material RippleWater }`);
    assert.equal(seekPose(model, 3), 0);
    assert.equal(glslClock(model).value, 0);
    assert.match(
      (sceneInfoOf(model)?.warnings ?? []).join("\n"),
      /reads `time`, and the scene has no length/,
    );
    // A function that reads no time says nothing.
    const still = build(
      `glsl "vec3 ${HEAD} { float unused = time; return base * params.x; }"\ncube`,
    );
    assert.deepEqual(sceneInfoOf(still)?.warnings ?? [], []);
  });
});

describe("applyGlsl: the two forms", () => {
  it("gives a function of three the shader it had: no uniform, no argument", () => {
    const material = new THREE.MeshStandardMaterial();
    applyGlsl(material, STRIPES);
    const shader = compiled(material);
    assert.doesNotMatch(shader.fragmentShader, /glslParams|glslTime/);
    assert.equal(shader.uniforms.glslParams, undefined);
    assert.equal(
      material.customProgramCacheKey(),
      `shapescript-glsl-1:${validateGlsl(STRIPES)}`,
    );
    assert.throws(
      () => applyGlsl(material, STRIPES, [1, 2, 3, 4]),
      /five arguments/,
    );
  });

  it("holds `n`, `base`, `params` and `time` for a height's three points", () => {
    const material = new THREE.MeshStandardMaterial();
    applyGlsl(
      material,
      `vec4 ${HEAD} { return vec4(base, base.r * params.y * sin(p.x + time)); }`,
      [0, 0.01, 0, 0],
    );
    const { fragmentShader } = compiled(material);
    const calls = fragmentShader.match(
      /shade\([^;]*?glslBase, glslParams, glslTime\)/g,
    );
    assert.equal(calls?.length, 3);
    assert.throws(
      () => applyGlsl(material, PULSE, [Infinity, 0, 0, 0]),
      /finite/,
    );
    assert.throws(() => applyGlsl(material, PULSE, [1e39, 0, 0, 0]), /finite/);
  });
});

describe("named shader variants", () => {
  const variants = `${WATER}
define Small shader {
 material RippleWater
 params .125 .25 4 1
}
define Big shader {
 material Small
 params 2 1 6 .5
}`;
  it("shares code, preserves sibling defaults and allows a local override", () => {
    const model = build(`${variants}
cube { material Big }
cube {
 material Small
 params 4 3 2 1
}
cube { material Small }
cube { material RippleWater }`);
    const m = materials(model);
    assert.deepEqual(
      m.map((v) => glslParamsOf(v)),
      [
        [2, 1, 6, 0.5],
        [4, 3, 2, 1],
        [0.125, 0.25, 4, 1],
        [Math.fround(0.28), Math.fround(0.004), 6, 0],
      ],
    );
    assert.equal(new Set(m.map((v) => v.customProgramCacheKey())).size, 1);
    assert.equal(
      new Set(m.map((v) => compiled(v).uniforms.glslParams)).size,
      4,
    );
    assert.equal(new Set(m.map((v) => v.color.getHex())).size, 1);
    assert.equal(new Set(m.map((v) => v.roughness)).size, 1);
  });
  it("rejects missing, cyclic, incompatible or extra definitions", () => {
    for (const [parent, lines] of [
      ["Unknown", "params 1 2 3 4"],
      ["Variant", "params 1 2 3 4"],
      ["Old", "params 1 2 3 4"],
      ["Small", "params 1 2 3"],
      ["Small", "params 1 2 3 4\n color 1 0 0"],
      ["Small", "params 1 2 3 4\n params 1 2 3 4"],
      ["Small", `params 1 2 3 4\n glsl "${PULSE}"`],
    ])
      assert.throws(
        () =>
          build(
            `${variants}\ndefine Old shader { glsl "${STRIPES}" }\ndefine Variant shader {\n material ${parent}\n ${lines}\n}\ncube { material Variant }`,
          ),
        /shader|params|RBRACE|four|4/i,
      );
  });
});

describe("Surface channels", () => {
  const source = (h = "p.y", coverage = "1.0") =>
    `Surface ${HEAD} { return Surface(base*n.x, ${h}, vec3(time), params.x, .7, ${coverage}); }`;
  it("tracks dependencies per height and across material outputs", () => {
    const text = validateGlsl(source());
    assert.equal(validateGlsl(text), text);
    assert.deepEqual(glslInfo(text), {
      surface: true,
      mode: 4,
      arity: 5,
      time: true,
      params: true,
    });
    assert.equal(glslMode(validateGlsl(source("n.z"))), 5);
    assert.equal(glslMode(validateGlsl(source("base.x"))), 5);
  });
  it("requires the exact signature, channel types and fixed coverage", () => {
    for (const bad of [
      source().replace(", vec4 params, float time", ""),
      source("base"),
      source("p.y", "params.w"),
      source("p.y", "0.0"),
      source().replace("vec3(time)", "time"),
      source().replace(".7, ", ""),
      source() + PULSE,
    ])
      assert.throws(() => validateGlsl(bad));
  });
  it("applies each material channel once even with an overlay", () => {
    for (const extra of ["", "overlay Alloy", "overlay Stripe"]) {
      const model = build(`define Alloy shader { glsl "${source()}" }
define Stripe shader { glsl "${STRIPES}" }
sphere {
 material Alloy
 ${extra}
}`);
      const first = materials(model)[0];
      assert.ok(first);
      const frag = compiled(first).fragmentShader;
      for (const expr of [
        "roughnessFactor = surfaceUnit",
        "metalnessFactor = surfaceUnit",
        "totalEmissiveRadiance += surfaceGlow",
        "struct Surface",
      ])
        assert.equal(frag.split(expr).length, 2, expr);
    }
  });
});

describe("Surface coverage", () => {
  const fn = `Surface ${HEAD} { return Surface(base,p.x,vec3(0.0),.5,.2,params.x*time); }`;
  const source = `export define Glaze shader {
    glsl "${fn}"
    coverageMode blend
    params .5 0 0 0
  }`;
  it("requires an explicit mode on the shader and rejects unknown modes", () => {
    assert.equal(lineOf(source.replace("coverageMode blend", "")), 2);
    assert.equal(lineOf(source.replace("blend", "opaque")), 2);
    assert.equal(lineOf(source.replace("blend", "unknown")), 3);
    assert.equal(
      lineOf(source.replace("blend", "blend\n coverageMode blend")),
      4,
    );
    assert.throws(() => build(source.replace(fn, PULSE)), /coverageMode/);
    assert.throws(() => build(`cube { glsl "${fn}" }`), /coverageMode/);
    assert.doesNotThrow(() =>
      build(source.replace("params.x*time", "1.0").replace("blend", "opaque")),
    );
  });
  it("keeps opacity and height separate, carries blend through variants and clears it on glsl none", () => {
    const [named, cleared] = materials(
      build(`${source}
    define Mist shader {
      material Glaze
      params .3 0 0 0
    }
    cube {
      material Mist
      opacity .75
    }
    cube {
      material Glaze
      glsl none
    }`),
    );
    assert.ok(named && cleared);
    assert.equal(named.opacity, 0.75);
    assert.equal(named.transparent, true);
    assert.equal(named.depthWrite, false);
    assert.equal(cleared.transparent, false);
    assert.equal(cleared.depthWrite, true);
    const shader = compiled(named);
    assert.match(
      shader.fragmentShader,
      /diffuseColor\.a \*= surfaceUnit\(glslShaded.coverage, 0.0\)/,
    );
    assert.match(shader.fragmentShader, /glslH\(glslShaded.w\)/);
    assert.equal(glslInfo(validateGlsl(fn, true)).time, true);
  });
  it("composes clamped base and overlay coverage", () => {
    const [material] = materials(
      build(`${source}
    cube {
      material Glaze
      overlay Glaze
    }`),
    );
    assert.ok(material);
    assert.equal(material.depthWrite, false);
    assert.match(
      compiled(material).fragmentShader,
      /surfaceUnit\(under.coverage, 0.0\) \* surfaceUnit\(over.coverage, 0.0\)/,
    );
  });
});

describe("Surface cutout", () => {
  const def = `export define Screen shader {
   coverageMode cutout
   params 1 2 3 4
   glsl "Surface ${HEAD} { return Surface(base,p.x,vec3(0.0),.35,0.0,step(0.0,n.x+sin(time*params.y))); }"
 }
 define Grid shader {
   material Screen
   params 4 3 2 1
 }`;
  for (const flat of [true, false]) {
    it(
      "uses matching colour, depth and distance tests with " +
        (flat ? "flat" : "smooth") +
        " shading",
      () => {
        const model = build(`${def}
animate {
 key 0 position 0 0 0
 key 4 position 0 0 0
 sphere {
  smoothing ${flat ? 0 : 0.9}
  material Grid
  opacity .5
 }
}`);
        const mesh = model.getObjectByProperty("isMesh", true) as THREE.Mesh;
        const {
          material,
          customDepthMaterial: depth,
          customDistanceMaterial: distance,
        } = mesh;
        assert.ok(material instanceof THREE.MeshStandardMaterial);
        assert.ok(depth instanceof THREE.MeshDepthMaterial);
        assert.ok(distance instanceof THREE.MeshDistanceMaterial);
        assert.equal(material.transparent, false);
        assert.equal(material.depthWrite, true);
        const main = compiled(material);
        assert.match(main.fragmentShader, /diffuseColor\.a < 0\.5\) discard/);
        assert.ok(
          main.fragmentShader.indexOf("glslBumped") <
            main.fragmentShader.indexOf("discard"),
        );
        assert.equal(main.uniforms.glslParams?.value.x, 4);
        const passes = [
          compiled(depth, THREE.ShaderLib.depth),
          compiled(distance, THREE.ShaderLib.distance),
        ];
        for (const shadow of passes) {
          assert.equal(shadow.uniforms.glslParams, main.uniforms.glslParams);
          assert.equal(shadow.uniforms.glslTime, main.uniforms.glslTime);
          assert.equal(shadow.uniforms.cutoutOpacity?.value, 0.5);
          assert.equal(shadow.uniforms.cutoutBase?.value, material.color);
          assert.equal(
            shadow.fragmentShader.includes("#define FLAT_SHADED"),
            flat,
          );
          assert.match(
            shadow.fragmentShader,
            /cutoutOpacity \* surfaceUnit\(mask, 0.0\) < 0.5\) discard/,
          );
          assert.match(
            shadow.vertexShader,
            /vGlslPosition = position \* glslFrame/,
          );
        }
        seekPose(model, 3);
        assert.equal(passes[0]?.uniforms.glslTime?.value, 3);
        seekPose(model, 1);
        assert.equal(passes[1]?.uniforms.glslTime?.value, 1);
        let disposed = 0;
        for (const shadow of [depth, distance])
          shadow.addEventListener("dispose", () => disposed++);
        disposeObject3D(model);
        assert.equal(disposed, 2);
      },
    );
  }
  it("separates modes without leaking the pass or its program key", () => {
    const model = build(`${def}
${def.split("define Grid")[0]?.replace("Screen", "Blend").replace("cutout", "blend")}
cube { material Screen }
cube { material Blend }
cube {
 material Screen
 glsl none
}`);
    const [screen, blend, plain] = materials(model);
    assert.ok(screen && blend && plain);
    assert.notEqual(
      screen.customProgramCacheKey(),
      blend.customProgramCacheKey(),
    );
    assert.equal(blend.depthWrite, false);
    assert.equal(plain.depthWrite, true);
    assert.equal(plain.transparent, false);
    assert.throws(() => build(`${def}\ncube { overlay Screen }`), /cutout/);
    assert.throws(
      () =>
        build(
          `${def}\ndefine Paint shader { glsl "${PULSE}" }\ncube {\n material Screen\n overlay Paint\n}`,
        ),
      /cutout/,
    );
  });
});

describe("Surface shells", () => {
  const fn = `Surface ${HEAD.slice(0, -1)}, float layer) { return Surface(base*layer, .001*n.x, vec3(0.0), .7, 0.0, 1.0); }`;
  const pile = (settings: string) => `export define Pile shader {
 ${settings}
 glsl "${fn}"
}`;
  for (const n of [0, 1, 16, 32]) {
    it(`draws base plus ${n} layers using the same roots for lighting and shadows`, () => {
      const model = build(`${pile("shells " + n + "\nthickness .02")}
 cube {
  material Pile
  params 1 2 3 4
 }`);
      const [base, ...copies] = materials(model);
      assert.ok(base);
      assert.equal(base.shadowSide, null);
      const main = compiled(base);
      assert.match(main.fragmentShader, /glslParams, glslTime, 0\.0\)/);
      assert.doesNotMatch(main.vertexShader, /vShell/);
      assert.equal(copies.length, n ? 1 : 0);
      if (n) {
        const mesh = model.getObjectByProperty(
          "isInstancedMesh",
          true,
        ) as THREE.InstancedMesh;
        assert.equal(mesh.count, n);
        const [copy] = copies;
        assert.ok(
          copy && mesh.customDepthMaterial && mesh.customDistanceMaterial,
        );
        assert.equal(copy.shadowSide, THREE.DoubleSide);
        assert.notEqual(
          copy.customProgramCacheKey(),
          base.customProgramCacheKey(),
        );
        for (const pass of [
          compiled(copy),
          compiled(mesh.customDepthMaterial, THREE.ShaderLib.depth),
          compiled(mesh.customDistanceMaterial, THREE.ShaderLib.distance),
        ]) {
          assert.deepEqual(pass.uniforms.glslShell?.value.toArray(), [n, 0.02]);
          assert.equal(pass.uniforms.glslTime, main.uniforms.glslTime);
          assert.equal(pass.uniforms.glslParams?.value.x, 1);
          assert.match(
            pass.vertexShader,
            /vGlslPosition = position \* glslFrame;[\s\S]*gl_InstanceID[\s\S]*transformed\+=/,
          );
          assert.match(pass.fragmentShader, /glslParams, glslTime, vShell\)/);
          assert.match(pass.fragmentShader, /discard/);
        }
      }
      disposeObject3D(model);
    });
  }
  it("masks only the selected shape, for the base, extra layers and both shadows", () => {
    const model = build(`${pile("shells 8\nthickness .03")}
 cube {
  material Pile
  surfaceMask up
 }
 cube { material Pile }`);
    const meshes: THREE.Mesh[] = [];
    model.traverse((o) => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    assert.equal(meshes.length, 4);
    for (const [index, mesh] of meshes.entries()) {
      const mat = mesh.material;
      assert.ok(
        mat instanceof THREE.MeshStandardMaterial &&
          mesh.customDepthMaterial &&
          mesh.customDistanceMaterial,
      );
      const main = compiled(mat).fragmentShader;
      const shadows = [
        compiled(mesh.customDepthMaterial, THREE.ShaderLib.depth),
        compiled(mesh.customDistanceMaterial, THREE.ShaderLib.distance),
      ];
      if (index < 2) {
        const coverage = index === 0 ? "1.0" : "0.0";
        assert.ok(main.includes("glslShaded.coverage=" + coverage));
        assert.ok(
          main.indexOf("dFdx(vGlslPosition)") <
            main.indexOf("glslDH=vec2(0.0)"),
        );
        for (const target of [
          "diffuseColor.rgb",
          "metalnessFactor",
          "roughnessFactor",
          "totalEmissiveRadiance",
        ]) {
          assert.ok(main.includes("if(glslNormal.y > 0.5) " + target));
        }
        for (const shadow of shadows)
          assert.ok(
            shadow.fragmentShader.includes(
              "if(glslNormal.y <= 0.5) mask=" + coverage,
            ),
          );
      } else {
        assert.doesNotMatch(main, /glslNormal.y > 0.5/);
        for (const shadow of shadows)
          assert.doesNotMatch(shadow.fragmentShader, /glslNormal.y <= 0.5/);
      }
    }
    disposeObject3D(model);
  });
  it("rejects masks without shells, unsupported directions and duplicates", () => {
    assert.equal(lineOf("cube {\n surfaceMask up\n}"), 2);
    for (const mask of ["down", "up\n surfaceMask up"]) {
      assert.throws(
        () =>
          build(`${pile("shells 8\nthickness .03")}
 cube {
  material Pile
  surfaceMask ${mask}
 }`),
        /surfaceMask/,
      );
    }
  });
  it("shares the grow clock with both shadow passes and limits segmented geometry", () => {
    const spec = `strands gridXZ
maxWidth .003
lod 1 3
shells 8
thickness .1
maxBend .02
segments 4
grow "vec4 grow(vec3 root, vec3 n, vec4 params, float time, float layer, float seed) {
 return vec4(.02*sin(time+seed)*layer,0.0,0.0,.003);
}"`;
    const cube = "\ncube {\nmaterial Pile\nsurfaceMask up\nparams 120 0 0 0\n}";
    const model = build(pile(spec) + cube);
    const blades = model.getObjectByProperty("isLOD", true)
      ?.children[1] as THREE.InstancedMesh;
    assert.equal(blades.geometry.index?.count, 48);
    assert.ok(blades.customDepthMaterial && blades.customDistanceMaterial);
    for (const pass of [
      compiled(blades.material as THREE.MeshStandardMaterial),
      compiled(blades.customDepthMaterial, THREE.ShaderLib.depth),
      compiled(blades.customDistanceMaterial, THREE.ShaderLib.distance),
    ]) {
      assert.match(pass.vertexShader, /blade=grow/);
      assert.equal(pass.uniforms.glslTime, glslClock(model));
    }
    disposeObject3D(model);
    const large = build(pile(spec.replace("segments 4", "segments 8")) + cube);
    assert.equal(large.getObjectByProperty("isLOD", true)?.children.length, 1);
    disposeObject3D(large);
  });
  it("switches grid blades, shells and ground without moving the roots", () => {
    const spec =
      "strands gridXZ\nmaxWidth .02\nlod 1 3\nshells 8\nthickness .1";
    const cube =
      "cube {\n material Pile\n surfaceMask up\n params 120 0 0 0\n}";
    const model = build(pile(spec) + "\n" + cube);
    const lod = model.getObjectByProperty("isLOD", true) as THREE.LOD;
    const shell = lod.children[0] as THREE.InstancedMesh;
    const blades = lod.children[1] as THREE.InstancedMesh;
    assert.equal(blades.instanceMatrix.count, 14400);
    assert.equal(blades.geometry.attributes.position?.count, 6);
    const camera = new THREE.PerspectiveCamera();
    for (const [d, n, r] of [
      [1, 0, 14400],
      [2, 8, 0],
      [4, 0, 0],
      [1, 0, 14400],
    ] as const) {
      camera.position.y = d;
      camera.updateMatrixWorld();
      lod.update(camera);
      assert.equal(shell.count, n);
      assert.equal(blades.count, r);
    }
    const root = new THREE.Matrix4();
    blades.getMatrixAt(0, root);
    assert.ok(Math.abs((root.elements[12] + 0.5) * 120 - 0.5) < 1e-5);
    const mat = blades.material as THREE.MeshStandardMaterial;
    const pass = compiled(mat);
    assert.match(pass.vertexShader, /instanceMatrix\[3\]/);
    assert.doesNotMatch(pass.fragmentShader, /glslDH|glslShaded.coverage/);
    assert.ok(blades.customDepthMaterial && blades.customDistanceMaterial);
    assert.match(
      compiled(blades.customDepthMaterial, THREE.ShaderLib.depth)
        .fragmentShader,
      /cutoutOpacity < 0.5/,
    );
    assert.match(
      compiled(blades.customDistanceMaterial, THREE.ShaderLib.distance)
        .fragmentShader,
      /cutoutOpacity < 0.5/,
    );
    disposeObject3D(model);
    for (const rate of [1, 3, 5]) {
      const tile = build(pile(spec) + "\n" + cube.replace("120", String(rate)));
      const grid = tile.getObjectByProperty("isLOD", true)
        ?.children[1] as THREE.InstancedMesh;
      assert.equal(grid.instanceMatrix.count, rate * rate);
      grid.getMatrixAt(0, root);
      assert.equal(root.elements[12], -0.5);
      grid.getMatrixAt(rate * rate - 1, root);
      assert.ok(root.elements[12] < 0.5);
      disposeObject3D(tile);
    }
    const heavy = build(pile(spec) + "\n" + cube.replace("120", "10000000"));
    assert.equal(heavy.getObjectByProperty("isLOD", true)?.children.length, 1);
    disposeObject3D(heavy);
    for (const line of ["maxWidth .02", "lod 1 3", "strands gridXZ"])
      assert.throws(
        () => build(pile(spec.replace(line, "")) + "\n" + cube),
        /strands/,
      );
    assert.throws(
      () => build(pile(spec) + "\n" + cube.replace("cube", "sphere")),
      /strands/,
    );
  });
  it("switches only the shell instances at the transformed box distance for each camera", () => {
    const model = build(`${pile("shells 3\nthickness .03\nlod 1 3")}
cube {
 material Pile
 surfaceMask up
 size 20 2 2
}`);
    const lod = model.getObjectByProperty("isLOD", true) as THREE.LOD;
    const shell = lod.children[0] as THREE.InstancedMesh;
    assert.ok(shell.customDepthMaterial && shell.customDistanceMaterial);
    const camera = new THREE.PerspectiveCamera();
    const parent = new THREE.Group();
    parent.add(camera);
    parent.position.x = 100;
    model.position.x = 100;
    model.scale.set(2, 2, 1);
    model.updateMatrixWorld(true);
    function draw(x: number, y: number, z: number, expected: boolean) {
      camera.position.set(x, y, z);
      parent.updateMatrixWorld(true);
      lod.update(camera);
      assert.equal(shell.count, expected ? shell.instanceMatrix.count : 0);
      assert.equal(lod.parent?.visible, true);
    }
    assert.ok(shell.material instanceof THREE.MeshStandardMaterial);
    const main = compiled(shell.material);
    const fade = main.uniforms.glslFade;
    assert.ok(fade);
    for (const shader of [
      main,
      compiled(shell.customDepthMaterial, THREE.ShaderLib.depth),
      compiled(shell.customDistanceMaterial, THREE.ShaderLib.distance),
    ]) {
      assert.equal(shader.uniforms.glslFade, fade);
      assert.match(shader.fragmentShader, /floor\(vGlslPosition/);
      assert.match(
        shader.fragmentShader,
        /vShell - jitter\/glslShell.x > glslFade/,
      );
    }
    draw(19, 4.7, 0, true);
    assert.ok(Math.abs(fade.value - 1) < 1e-8);
    draw(19, 4.85, 0, true);
    const middle = fade.value;
    assert.ok(Math.abs(middle - 0.5) < 1e-8);
    draw(19, 2.2, 0, true); // nearer than 'near', far from the origin
    draw(19, 5, 0, false); // equality goes to the base
    assert.equal(fade.value, 0);
    draw(19, 4.85, 0, true);
    assert.equal(fade.value, middle);
    draw(19, 4.99, 0, true);
    draw(22.5, 4, 0, false); // distance to corner
    model.rotation.y = Math.PI / 2;
    model.updateMatrixWorld(true);
    draw(19, 2.2, 0, false);
    draw(0, 2.2, 19, true);
    disposeObject3D(model);
  });
  it("repeats the shell visibility at a direct seek with a moving model", () => {
    const model = build(`${pile("lod 0 2\nshells 2\nthickness .01")}
animate {
 key 0 position 0 0 0
 key 4 position 12 0 0
 cube { material Pile }
}`);
    const lod = model.getObjectByProperty("isLOD", true) as THREE.LOD;
    const camera = new THREE.PerspectiveCamera();
    for (const t of [4, 0, 4, 0]) {
      seekPose(model, t);
      model.updateMatrixWorld(true);
      lod.update(camera);
      assert.equal(
        (lod.children[0] as THREE.InstancedMesh).count,
        t === 0 ? 2 : 0,
      );
    }
    disposeObject3D(model);
  });
  it("rejects invalid or orphan shell distances", () => {
    for (const settings of [
      "lod 0 4",
      "shells 0\nlod 1 2",
      "shells 1\nthickness .03\nlod 4 4",
      "shells 1\nthickness .02\nlod 4 2",
      "shells 1\nthickness .02\nlod 1 2\nlod 3 4",
    ]) {
      assert.throws(() => build(pile(settings)), /lod/);
    }
  });
  it("limits layers across repeated shapes sharing one definition", () => {
    const model = build(`${pile("shells 32\nthickness .04")}
 for i in 0 to 32 {
  cube {
   position i 0 0
   material Pile
  }
 }`);
    let total = 0;
    model.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) total += o.count;
    });
    assert.equal(total, 1024);
    assert.match(
      (sceneInfoOf(model)?.warnings ?? []).join(" "),
      /shells:.*32 layers to 0/,
    );
    disposeObject3D(model);
  });
  it("rejects bad counts, incompatible heads and missing dimensions", () => {
    for (const settings of [
      "shells 33\nthickness .02",
      "shells 1.5\nthickness .02",
      "shells 3",
      "shells 3\nthickness 0",
      "shells 2\nthickness .2\ncoverageMode blend",
      "thickness .03",
    ]) {
      assert.throws(() => build(pile(settings)), /shells|thickness/);
    }
    assert.throws(
      () =>
        build(
          pile("shells 1\nthickness .01")
            .replace(", float layer", "")
            .replace("*layer", ""),
        ),
      /six-argument/,
    );
  });
});

describe("named params", () => {
  const source = `export define Scales shader {
 params {
 density 8
 relief .25
 shine .5
 phase -1
 }
 glsl "${PULSE}"
}`;
  const small = `define Small shader {
 material Scales
 params { density 12 * 2 }
}`;
  const large = `export define Large shader {
 material Small
 params {
 phase 2
 relief .125
 }
}`;
  it("resolves sparse overrides in declaration order across variants and siblings", () => {
    const model = build(`${source}
${small}
${large}
sphere {
 material Large
 params { shine .75 }
}
cube { material Scales }
cube { material Large }`);
    const m = materials(model);
    assert.deepEqual(
      m.map((v) => glslParamsOf(v)),
      [
        [24, 0.125, 0.75, 2],
        [8, 0.25, 0.5, -1],
        [24, 0.125, 0.5, 2],
      ],
    );
    assert.equal(new Set(m.map((v) => v.customProgramCacheKey())).size, 1);
    disposeObject3D(model);
  });
  it("flattens a variant with all four names and supports a later override", () => {
    const block = partDirectives(
      [source, small, large].join("\n"),
      "Large",
    ).exports.find((e) => e.name === "Large")?.block;
    assert.ok(block);
    const model = build(`part define Imported ${block}
cube {
 material Imported
 params { phase 3 }
}`);
    assert.deepEqual(
      materials(model).map((v) => glslParamsOf(v)),
      [[24, 0.125, 0.5, 3]],
    );
    disposeObject3D(model);
  });
  it("rejects invalid declarations and overrides", () => {
    for (const [text, error] of [
      [source.replace("phase -1", ""), /four named/],
      [source.replace("phase -1", "phase rnd"), /constant numeric/],
      [
        source.replace("phase -1", "phase 1 / 0") +
          "\ncube { material Scales }",
        /finite/,
      ],
      [source.replace("phase -1", "shine 1"), /Duplicate parameter/],
      [
        source + "\ncube {\n material Scales\n params { scale 1 }\n}",
        /Unknown parameter/,
      ],
      [source + "\ncube {\n material Scales\n params {}\n}", /at least one/],
      [
        WATER + "\ncube {\n material RippleWater\n params { phase 1 }\n}",
        /named defaults/,
      ],
    ] as const)
      assert.throws(() => build(text), error);
  });
});

describe("view direction and brushed highlights", () => {
  const view =
    "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, vec3 viewDir) { return base * abs(dot(n,viewDir)); }";
  it("preserves a colour-only signature and rejects alternate argument types and names", () => {
    const shade = validateGlsl(view);
    assert.equal(validateGlsl(shade), shade);
    assert.deepEqual(glslInfo(shade), {
      viewDir: true,
      mode: 3,
      arity: 6,
      params: false,
      time: false,
    });
    for (const source of [
      view.replace("vec3 viewDir", "float viewDir"),
      view.replaceAll("viewDir", "eye"),
      view
        .replace("vec3 shade", "vec4 shade")
        .replace("base * abs(dot(n,viewDir))", "vec4(base,viewDir.z)"),
    ])
      assert.throws(() => validateGlsl(source));
    const previous = validateGlsl(
      "vec3 shade(vec3 p,vec3 n,vec3 base){vec3 viewDir=p;return viewDir;}",
    );
    assert.equal(glslInfo(previous).viewDir, undefined);
  });
  it("draws both directions on the same physical shader without leaking the view input", () => {
    const model = build(`export define Brush shader {
 finish {
  anisotropy .85
  angle 0
 }
 glsl "${view}"
}
sphere { material Brush }
sphere {
 material Brush
 finish {
  anisotropy .85
  angle .5
 }
}
sphere { glsl "${PULSE}" }`);
    const [first, second, pulse] = materials(
      model,
    ) as THREE.MeshPhysicalMaterial[];
    assert.ok(first && second && pulse);
    assert.equal(first.anisotropy, 0.85);
    assert.equal(first.anisotropyRotation, 0);
    assert.equal(second.anisotropyRotation, Math.PI / 2);
    const shader = compiled(first, THREE.ShaderLib.physical);
    assert.match(shader.vertexShader, /isOrthographic.*-mvPosition.xyz/);
    assert.match(shader.fragmentShader, /glslTime, normalize\(vMulmoEye\)/);
    assert.doesNotMatch(compiled(pulse).fragmentShader, /vMulmoEye/);
    disposeObject3D(model);
  });
});
