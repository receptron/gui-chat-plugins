// The film grade in `postprocess`: vignette, contrast, saturation, grain and
// the named looks. What the block parses to, that a block which asks for
// none of them draws with the shader it always had, and that grain follows
// animation time alone. The shader itself is drawn in a browser by
// `scripts/verify-grade.ts`.

import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import {
  GRAIN_FPS,
  POSTPROCESS_LOOKS,
  createPostprocess,
  grainFrameAt,
  waterPlaneAt,
  type Postprocess,
} from "../src/display/postprocess";

const optionsOf = (body: string): Postprocess => {
  const options = sceneInfoOf(
    astToThreeJS(parseShapeScript(`postprocess {\n${body}\n}\ncube`)),
  ).postprocess;
  assert.ok(options);
  return options;
};

const DEFAULTS = {
  tone: "aces",
  exposure: 1,
  bloom: 0,
  threshold: 0.8,
  radius: 0.5,
} as const;

/** What the last pass (the one to the screen) was drawn with, by a renderer
 *  that draws nothing. */
function outputOf(options: Postprocess, time?: number) {
  let last: THREE.ShaderMaterial | undefined;
  let target: THREE.WebGLRenderTarget | null = null;
  const renderer = {
    extensions: { has: () => true },
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    getRenderTarget: () => target,
    setRenderTarget(to: THREE.WebGLRenderTarget | null) {
      target = to;
    },
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(64, 48),
    render(object: THREE.Object3D) {
      const material = (object as THREE.Mesh).material;
      if (target === null && material instanceof THREE.ShaderMaterial)
        last = material;
    },
  };
  const fx = createPostprocess(
    renderer as unknown as THREE.WebGLRenderer,
    options,
  );
  const render = (at?: number) => {
    fx.render(new THREE.Scene(), new THREE.PerspectiveCamera(), at);
    assert.ok(last);
    return {
      defines: { ...last.defines },
      frame: Number(last.uniforms.grainFrame?.value),
      uniforms: last.uniforms,
      fragmentShader: last.fragmentShader,
    };
  };
  return { ...render(time), render, dispose: () => fx.dispose() };
}

it("keeps brush placement independent of playback time and disables it at zero", () => {
  assert.deepEqual(outputOf(optionsOf("painterly 0")).defines, {});
  for (const invalid of ["painterly -0.1", "painterly 1.1"])
    assert.throws(() => optionsOf(invalid), /painterly needs 0 to 1/);
  const pass = outputOf(optionsOf("painterly .85"), 1);
  assert.equal(pass.defines.PAINTERLY, 1);
  assert.equal(pass.uniforms.painterly?.value, 0.85);
  assert.equal(pass.render(4).uniforms.painterly?.value, 0.85);
  assert.equal(pass.render(1).fragmentShader, pass.fragmentShader);
  pass.dispose();
});

it("reads the grade fields and keeps a plain block as it was", () => {
  assert.deepEqual(optionsOf(""), DEFAULTS);
  assert.deepEqual(
    optionsOf("vignette 0.4\n contrast 1.2\n saturation 0.8\n grain 0.25"),
    { ...DEFAULTS, vignette: 0.4, contrast: 1.2, saturation: 0.8, grain: 0.25 },
  );
  for (const line of [
    "vignette 1.1",
    "vignette -0.1",
    "grain 2",
    "contrast 2.5",
    "saturation -1",
    "grain 0.1\n grain 0.2",
    "look sepia",
    "look 3",
    "look noir\n look vivid",
  ])
    assert.throws(() => optionsOf(line), /postprocess/, line);
});

it("fills a look in under the fields the block writes, in either order", () => {
  assert.deepEqual(optionsOf("look neutral"), DEFAULTS);
  for (const [name, look] of Object.entries(POSTPROCESS_LOOKS))
    assert.deepEqual(optionsOf("look " + name), { ...DEFAULTS, ...look }, name);
  assert.deepEqual(optionsOf('look "noir"'), optionsOf("look noir"));
  const expected = {
    ...DEFAULTS,
    ...POSTPROCESS_LOOKS.cinematic,
    grain: 0,
    bloom: 1,
    tone: "reinhard",
  };
  assert.deepEqual(
    optionsOf("look cinematic\n grain 0\n bloom 1\n tone reinhard"),
    expected,
  );
  assert.deepEqual(
    optionsOf("grain 0\n bloom 1\n tone reinhard\n look cinematic"),
    expected,
  );
  // A look is made of the same fields, within the same limits.
  for (const look of Object.values(POSTPROCESS_LOOKS)) {
    const body = Object.entries(look)
      .map(([key, value]) => `${key} ${value}`)
      .join("\n");
    assert.deepEqual(optionsOf(body), { ...DEFAULTS, ...look });
  }
});

it("compiles the grade in only where a field changes the picture", () => {
  const plain = outputOf({ ...DEFAULTS });
  assert.deepEqual(plain.defines, {});
  // Zeros and the neutral values are the block without them.
  const neutral = outputOf({
    ...DEFAULTS,
    vignette: 0,
    grain: 0,
    contrast: 1,
    saturation: 1,
  });
  assert.deepEqual(neutral.defines, {});
  assert.deepEqual(outputOf({ ...DEFAULTS, bloom: 0.5 }).defines, { BLOOM: 1 });
  assert.deepEqual(outputOf({ ...DEFAULTS, vignette: 0.3 }).defines, {
    VIGNETTE: 1,
  });
  assert.deepEqual(outputOf({ ...DEFAULTS, contrast: 1.2 }).defines, {
    GRADE: 1,
  });
  assert.deepEqual(outputOf({ ...DEFAULTS, saturation: 0 }).defines, {
    GRADE: 1,
  });
  // Contrast 0 is a grade too, and the shader never raises zero to it.
  const flat = outputOf(optionsOf("contrast 0"));
  assert.deepEqual(flat.defines, { GRADE: 1 });
  assert.equal(flat.uniforms.contrast?.value, 0);
  assert.match(
    flat.fragmentShader,
    /contrast>0\.\?[^;]*pow\([^;]*:vec3\(\.18\)/,
  );
  const all = outputOf(optionsOf("look cinematic"));
  assert.deepEqual(all.defines, { BLOOM: 1, VIGNETTE: 1, GRADE: 1, GRAIN: 1 });
  assert.equal(all.uniforms.contrast?.value, 1.12);
  assert.equal(all.uniforms.saturation?.value, 0.9);
  assert.equal(all.uniforms.vignette?.value, 0.35);
  assert.equal(all.uniforms.grain?.value, 0.12);
});

it("draws the grain of an animation time, whenever it is asked", () => {
  assert.equal(GRAIN_FPS, 24);
  assert.equal(grainFrameAt(), 0);
  assert.equal(grainFrameAt(0), 0);
  assert.equal(grainFrameAt(-3), 0);
  assert.equal(grainFrameAt(Number.NaN), 0);
  assert.equal(grainFrameAt(Number.POSITIVE_INFINITY), 0);
  assert.equal(grainFrameAt(0.04), 0);
  assert.equal(grainFrameAt(1 / 24), 1);
  // Frame times that are sums of a step land on their own frame.
  let time = 0;
  for (let frame = 0; frame < 2400; frame++, time += 1 / 24)
    assert.equal(grainFrameAt(time), frame);
  assert.equal(grainFrameAt(7 / 30), 5);

  const grainy = outputOf({ ...DEFAULTS, grain: 0.3 });
  assert.equal(grainy.frame, 0);
  const now = Date.now;
  try {
    // Neither the clock nor the order of the frames is read.
    Date.now = () => {
      throw new Error("the wall clock was read");
    };
    assert.equal(grainy.render(2).frame, 48);
    assert.equal(grainy.render(0.5).frame, 12);
    assert.equal(grainy.render(2).frame, 48);
    assert.equal(grainy.render().frame, 0);
  } finally {
    Date.now = now;
  }
  grainy.dispose();
});

it("validates underwater extinction and transforms the height plane with a tilted camera", () => {
  assert.deepEqual(optionsOf("waterFog .35 -4").waterFog, [0.35, -4]);
  for (const v of ["-.1 0", "101 0", "1", "1 1000001", "1 0 0"])
    assert.throws(() => optionsOf("waterFog " + v), /waterfog/i);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(2, -2, 4);
  camera.lookAt(1, 5, -4);
  camera.updateMatrixWorld();
  const plane = waterPlaneAt(new THREE.Vector4(), camera, -1);
  for (const y of [-3, -1, 0, 8]) {
    const point = new THREE.Vector4(-2, y, 5, 1).applyMatrix4(
      camera.matrixWorldInverse,
    );
    assert.ok(Math.abs(plane.dot(point) - (y + 1)) < 1e-6);
  }
});
