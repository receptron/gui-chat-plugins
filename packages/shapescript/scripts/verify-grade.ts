// The film grade of `postprocess` as a browser draws it: the output shader
// compiled with each field, and the pixels read back.
//
//   yarn build
//   yarn tsx scripts/verify-grade.ts [output directory]
//
// One scene, a red, a green and a grey cube on a grey background, drawn as a
// viewer-quality still (`renderShapeScriptStill`). Checked: a block whose
// grade fields are at their defaults is the block without them, byte for
// byte; each field changes what it says and nothing it should not; grain is
// the same for a time and different a frame later; every look draws. Then
// the output shader alone, over pixels it is given on a transparent canvas:
// contrast 0 is flat middle grey, and no grade changes alpha or fills a
// pixel nothing was drawn in.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { inflateSync } from "node:zlib";
import * as THREE from "three";
import { THREE_URL, runRenderPage } from "../src/render/renderer";
import { renderShapeScriptStill } from "../src/render/still";
import {
  GRAIN_FPS,
  POSTPROCESS_LOOKS,
  createPostprocess,
  type Postprocess,
} from "../src/display/postprocess";

const WIDTH = 240;
const HEIGHT = 160;
const out = process.argv[2] ? resolve(process.argv[2]) : undefined;
if (out) mkdirSync(out, { recursive: true });

interface Picture {
  base64: string;
  /** RGBA, top row first. */
  data: Uint8Array;
  width: number;
  height: number;
}

/** An 8-bit RGBA PNG, as a canvas writes one. */
function decode(base64: string): Picture {
  const png = Buffer.from(base64, "base64");
  const width = png.readUInt32BE(16),
    height = png.readUInt32BE(20);
  assert.equal(png[24], 8, "bit depth");
  assert.equal(png[25], 6, "colour type");
  const chunks: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT")
      chunks.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x] ?? 0;
      const left = x >= 4 ? (data[y * stride + x - 4] ?? 0) : 0;
      const up = y > 0 ? (data[(y - 1) * stride + x] ?? 0) : 0;
      const corner =
        x >= 4 && y > 0 ? (data[(y - 1) * stride + x - 4] ?? 0) : 0;
      const p = left + up - corner;
      const paeth =
        Math.abs(p - left) <= Math.abs(p - up) &&
        Math.abs(p - left) <= Math.abs(p - corner)
          ? left
          : Math.abs(p - up) <= Math.abs(p - corner)
            ? up
            : corner;
      const predicted = [0, left, up, (left + up) >> 1, paeth][filter ?? 0];
      assert.notEqual(predicted, undefined, "PNG filter");
      data[y * stride + x] = (value + (predicted ?? 0)) & 255;
    }
  }
  return { base64, data, width, height };
}

const SCENE = `background 0.5 0.5 0.5
camera {
 position 0 0 9
 target 0 0 0
 fov 0.25
}
cube {
 color 0.9 0.1 0.1
 position -1.6 0 0
}
cube {
 color 0.1 0.8 0.2
}
cube {
 color 0.5 0.5 0.5
 position 1.6 0 0
}`;

async function draw(name: string, block: string | null, time = 0) {
  const warnings: string[] = [];
  const { png } = await renderShapeScriptStill({
    script:
      SCENE +
      (block === null ? "" : `\npostprocess {\n tone linear\n${block}\n}`),
    width: WIDTH,
    height: HEIGHT,
    lighting: "default",
    zoom: 1,
    time,
    onWarning: (message) => warnings.push(message),
  });
  // A shader that failed to compile is reported by three on the console.
  const shader = warnings.filter((message) =>
    /shader|program|GLSL/i.test(message),
  );
  assert.deepEqual(shader, [], name);
  if (out) writeFileSync(join(out, name + ".png"), Buffer.from(png, "base64"));
  return decode(png);
}

/** Mean colour of a square about a point given in fractions of the picture. */
function mean(picture: Picture, u: number, v: number, half = 6) {
  const sum = [0, 0, 0];
  const cx = Math.round(u * picture.width),
    cy = Math.round(v * picture.height);
  let count = 0;
  for (let y = cy - half; y <= cy + half; y++)
    for (let x = cx - half; x <= cx + half; x++, count++)
      for (let c = 0; c < 3; c++)
        sum[c] =
          (sum[c] ?? 0) + (picture.data[4 * (y * picture.width + x) + c] ?? 0);
  return sum.map((total) => total / count) as [number, number, number];
}
const luma = ([r, g, b]: [number, number, number]) =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;
const chroma = (c: [number, number, number]) => Math.max(...c) - Math.min(...c);
/** How many bytes differ, and by how much at most. */
function difference(a: Picture, b: Picture) {
  let count = 0,
    most = 0;
  for (let i = 0; i < a.data.length; i++) {
    const d = Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0));
    if (d) count++;
    most = Math.max(most, d);
  }
  return { count, most };
}

const CENTRE = [0.5, 0.5] as const;
const RED = [0.3, 0.5] as const;
const CORNER = [0.06, 0.08] as const;

const plain = await draw("plain", "");
assert.ok(chroma(mean(plain, ...RED)) > 60, "the red cube is drawn");
assert.ok(luma(mean(plain, ...CORNER)) > 60, "the background is drawn");

// Defaults, zeros and the neutral look are the block without them.
const defaults = await draw(
  "defaults",
  " waterFog 0 3\n painterly 0\n grain 0\n vignette 0\n contrast 1\n saturation 1\n look neutral",
);
assert.equal(
  defaults.base64,
  plain.base64,
  "default fields change the picture",
);

// At the waterline only the lower half of the view is submerged.
// Sample the same grey background at equal distances on either side.
const submerged = await draw("water", " waterFog .8 0\n fogColor 0 0 0");
assert.ok(
  Math.abs(luma(mean(plain, 0.1, 0.1)) - luma(mean(submerged, 0.1, 0.1))) < 1,
);
assert.ok(luma(mean(submerged, 0.1, 0.9)) < 0.1 * luma(mean(plain, 0.1, 0.9)));

// Vignette: the corner darkens, the centre does not.
const vignette = await draw("vignette", " vignette 0.8");
assert.ok(
  luma(mean(vignette, ...CORNER)) < 0.6 * luma(mean(plain, ...CORNER)),
  "vignette darkens the corner",
);
assert.ok(
  Math.abs(luma(mean(vignette, ...CENTRE)) - luma(mean(plain, ...CENTRE))) < 1,
  "vignette leaves the centre",
);

// Saturation: 0 is grey, 1.6 is more colourful, luminance kept near.
const mono = await draw("saturation-0", " saturation 0");
assert.ok(chroma(mean(mono, ...RED)) < 2, "saturation 0 is monochrome");
const rich = await draw("saturation-1.6", " saturation 1.6");
assert.ok(
  chroma(mean(rich, ...CENTRE)) > chroma(mean(plain, ...CENTRE)) + 5,
  "saturation above 1 is more colourful",
);

// Contrast: the spread between a dark and a light part widens or narrows.
const spread = (picture: Picture) => {
  const lumas: number[] = [];
  for (let i = 0; i < picture.data.length; i += 4)
    lumas.push(
      luma([
        picture.data[i] ?? 0,
        picture.data[i + 1] ?? 0,
        picture.data[i + 2] ?? 0,
      ]),
    );
  const average = lumas.reduce((a, b) => a + b, 0) / lumas.length;
  return Math.sqrt(
    lumas.reduce((a, b) => a + (b - average) ** 2, 0) / lumas.length,
  );
};
const hard = await draw("contrast-1.5", " contrast 1.5");
const soft = await draw("contrast-0.6", " contrast 0.6");
assert.ok(spread(hard) > spread(plain) * 1.1, "contrast above 1 widens");
assert.ok(spread(soft) < spread(plain) * 0.9, "contrast below 1 narrows");

// Sampling a static canvas must give identical bristles at distant times.
const brushed = await draw("brush", " painterly .9");
assert.ok(
  difference(brushed, plain).count > 0.5 * WIDTH * HEIGHT,
  "paint is visible",
);
const brushLater = await draw("brush-later", " painterly .9", 2.125);
assert.equal(brushed.base64, brushLater.base64, "brush drifted over time");

// Grain: seen, small, centred on the picture, and a function of time alone.
const grain = await draw("grain", " grain 0.5");
const again = await draw("grain-again", " grain 0.5");
assert.equal(again.base64, grain.base64, "grain differs between two renders");
const noise = difference(grain, plain);
assert.ok(noise.count > 0.5 * WIDTH * HEIGHT, "grain is drawn");
assert.ok(
  noise.most <= 0.5 * 0.16 * 255 + 2,
  "grain stays within its strength",
);
assert.ok(
  Math.abs(
    luma(mean(grain, ...CENTRE, 20)) - luma(mean(plain, ...CENTRE, 20)),
  ) < 1.5,
  "grain keeps the brightness",
);
const sameFrame = await draw("grain-same-frame", " grain 0.5", 0.4 / GRAIN_FPS);
assert.equal(sameFrame.base64, grain.base64, "grain changed within a frame");
const nextFrame = await draw("grain-next-frame", " grain 0.5", 1 / GRAIN_FPS);
assert.ok(
  difference(nextFrame, grain).count > 0.5 * WIDTH * HEIGHT,
  "grain did not change with the frame",
);
const later = await draw("grain-next-again", " grain 0.5", 1 / GRAIN_FPS);
assert.equal(later.base64, nextFrame.base64, "grain differs at one time");

// Every look compiles and draws, with the bloom and focus the block had.
for (const name of Object.keys(POSTPROCESS_LOOKS)) {
  const look = await draw(
    "look-" + name,
    ` look ${name}\n focus 9\n aperture 3`,
    0.5,
  );
  assert.ok(luma(mean(look, ...CENTRE)) > 20, name + " draws the model");
  const twice = await draw(
    "look-" + name + "-again",
    ` look ${name}\n focus 9\n aperture 3`,
    0.5,
  );
  assert.equal(twice.base64, look.base64, name + " repeats");
}
const noir = await draw("noir", " look noir");
assert.ok(chroma(mean(noir, ...RED)) < 2, "noir is monochrome");

// Contrast 0 in the scene: one flat grey, cubes and background alike.
const flat = await draw("contrast-0", " contrast 0");
assert.ok(spread(flat) < 1, "contrast 0 is flat");
assert.ok(
  Math.abs(luma(mean(flat, ...CENTRE)) - 118) < 2,
  "contrast 0 is middle grey",
);

// The grade on pixels it is given, one a column: the output shader itself,
// drawn in the browser over a float texture onto a transparent canvas. Where
// nothing was drawn nothing appears, alpha is the ungraded pixel's, and
// contrast 0 (where a power of zero would be undefined) is flat middle grey.
const PIXELS = [
  [0, 0, 0, 0], // empty
  [0, 0, 0, 1], // black
  [0.5, 0.5, 0.5, 1], // grey
  [0.9, 0.1, 0.1, 1], // red
  [0.25, 0.25, 0.25, 0.5], // an edge: grey, half covered
  [0.2, 0, 0, 0], // light added over nothing
] as const;
const EMPTY = 0,
  BLACK = 1,
  GREY = 2,
  REDDISH = 3,
  EDGE = 4;

/** The shader of the pass to the screen, by a renderer that draws nothing. */
function outputShaderOf(fields: Partial<Postprocess>) {
  let last: THREE.ShaderMaterial | undefined;
  let target: THREE.WebGLRenderTarget | null = null;
  const fx = createPostprocess(
    {
      extensions: { has: () => true },
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
      getRenderTarget: () => target,
      setRenderTarget(to: THREE.WebGLRenderTarget | null) {
        target = to;
      },
      getDrawingBufferSize: (size: THREE.Vector2) => size.set(8, 8),
      render(object: THREE.Object3D) {
        const material = (object as THREE.Mesh).material;
        if (target === null && material instanceof THREE.ShaderMaterial)
          last = material;
      },
    } as unknown as THREE.WebGLRenderer,
    {
      tone: "linear",
      exposure: 1,
      bloom: 0,
      threshold: 0.8,
      radius: 0.5,
      ...fields,
    },
  );
  fx.render(new THREE.Scene(), new THREE.PerspectiveCamera(), 0);
  assert.ok(last);
  const shader = {
    defines: { ...last.defines },
    vertexShader: last.vertexShader,
    fragmentShader: last.fragmentShader,
    uniforms: Object.fromEntries(
      Object.entries(last.uniforms).flatMap(([key, { value }]) =>
        typeof value === "number" ? [[key, value]] : [],
      ),
    ),
  };
  fx.dispose();
  return shader;
}

const EXACT: Record<string, Partial<Postprocess>> = {
  plain: {},
  "contrast-0": { contrast: 0 },
  "contrast-0-grain": { contrast: 0, grain: 0.5 },
  "contrast-0-mono": { contrast: 0, saturation: 0 },
  "contrast-0.5": { contrast: 0.5 },
  "contrast-1.5": { contrast: 1.5 },
  "saturation-0": { saturation: 0 },
  "saturation-2": { saturation: 2 },
};

const exactWarnings: string[] = [];
const exact = (await runRenderPage({
  html: `<!doctype html>
<meta charset="utf-8">
<script type="importmap">${JSON.stringify({ imports: { three: THREE_URL } })}</script>
<script type="module">
import * as THREE from "three";
const { pixels, shaders } = await (await fetch("./grade.json")).json();
const renderer = new THREE.WebGLRenderer({ alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(pixels.length, 2, false);
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.LinearToneMapping;
const src = new THREE.DataTexture(new Float32Array(pixels.flat()), pixels.length, 1, THREE.RGBAFormat, THREE.FloatType);
src.needsUpdate = true;
const lens = new THREE.OrthographicCamera();
const gl = renderer.getContext();
const answer = {};
for (const [name, shader] of Object.entries(shaders)) {
  const uniforms = { src: { value: src } };
  for (const [key, value] of Object.entries(shader.uniforms)) uniforms[key] = { value };
  const material = new THREE.ShaderMaterial({ ...shader, uniforms, depthTest: false, depthWrite: false });
  renderer.clear();
  renderer.render(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material), lens);
  const bytes = new Uint8Array(pixels.length * 4);
  gl.readPixels(0, 0, pixels.length, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  answer[name] = Array.from(bytes);
}
window.__gradeExact = answer;
</script>`,
  beside: (pathname) =>
    pathname === "/grade.json"
      ? {
          contentType: "application/json; charset=utf-8",
          body: JSON.stringify({
            pixels: PIXELS,
            shaders: Object.fromEntries(
              Object.entries(EXACT).map(([name, fields]) => [
                name,
                outputShaderOf(fields),
              ]),
            ),
          }),
        }
      : null,
  result: "__gradeExact",
  onWarning: (message) => exactWarnings.push(message),
})) as Record<string, number[]>;
assert.deepEqual(
  exactWarnings.filter((message) => /shader|program|GLSL/i.test(message)),
  [],
  "the grade's shader compiles",
);
if (out) writeFileSync(join(out, "exact.json"), JSON.stringify(exact));
const at = (name: string, pixel: number) => {
  const bytes = exact[name];
  assert.ok(bytes, name + " was drawn");
  return bytes.slice(4 * pixel, 4 * pixel + 4);
};
const near = (got: number[], want: number[], what: string) =>
  want.forEach((value, i) =>
    assert.ok(
      Math.abs((got[i] ?? Number.NaN) - value) <= 1,
      `${what}: ${got.join(" ")}, not ${want.join(" ")}`,
    ),
  );
const srgb = (linear: number) =>
  Math.round(
    255 *
      (linear <= 0.0031308
        ? 12.92 * linear
        : 1.055 * linear ** (1 / 2.4) - 0.055),
  );
near(at("plain", GREY), [srgb(0.5), srgb(0.5), srgb(0.5), 255], "plain grey");
assert.ok((at("plain", EDGE)[3] ?? 0) < 255, "the edge is part covered");
for (const name of Object.keys(EXACT)) {
  assert.deepEqual(at(name, EMPTY), [0, 0, 0, 0], name + " fills nothing");
  for (let pixel = 0; pixel < PIXELS.length; pixel++)
    assert.equal(
      at(name, pixel)[3],
      at("plain", pixel)[3],
      `${name} changes the alpha of pixel ${pixel}`,
    );
}
// Contrast 0: everything drawn is middle grey, in the share it is covered.
const MIDDLE = srgb(0.18);
for (const name of ["contrast-0", "contrast-0-mono"]) {
  for (const pixel of [BLACK, GREY, REDDISH])
    near(at(name, pixel), [MIDDLE, MIDDLE, MIDDLE, 255], `${name}, ${pixel}`);
  const half = srgb(0.09);
  near(at(name, EDGE), [half, half, half], name + ", the edge");
}
for (const pixel of [BLACK, GREY, REDDISH])
  for (const value of at("contrast-0-grain", pixel).slice(0, 3))
    assert.ok(
      Math.abs(value - MIDDLE) <= 0.5 * 0.16 * 255 + 2,
      "grain over contrast 0 stays about middle grey",
    );
// Any other contrast keeps black, and moves a grey about the pivot.
for (const name of ["contrast-0.5", "contrast-1.5", "saturation-0"])
  assert.deepEqual(at(name, BLACK), [0, 0, 0, 255], name + " keeps black");
assert.ok(
  (at("contrast-0.5", GREY)[0] ?? 0) < (at("plain", GREY)[0] ?? 0) &&
    (at("contrast-1.5", GREY)[0] ?? 0) > (at("plain", GREY)[0] ?? 0),
  "contrast moves a light grey toward or away from the pivot",
);
const [monoR, monoG, monoB] = at("saturation-0", REDDISH);
assert.ok(monoR === monoG && monoG === monoB, "saturation 0 is grey");

console.log("verify-grade: ok");
