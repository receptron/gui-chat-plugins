// Experiment: Mulmo3D's sky gradient drawn by WebGPU in Node (Dawn), with no
// browser. Not part of the package: nothing in src/ imports it, it is not
// built or published, and vgpu is not a dependency. See README.md beside it.
//
//   node sky-gradient.mjs                      the checks that need no GPU
//   node sky-gradient.mjs <dir> [--png <file>] and the render, where <dir> is
//                                              where `npm install vgpu@0.7.1` ran
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const WIDTH = 1280;
const HEIGHT = 720;
const WARMUP = 20;
const FRAMES = 300;
/** Bytes a GPU pixel may differ from the reference by (float32 against
 *  float64, and each driver's own pow and asin). */
const TOLERANCE = 2;

// The sky of SKY-GRADIENT.md, under the default sun, seen by a 50° camera
// looking 20° above the horizon and towards the sun.
const scene = {
  horizon: [1, 0.78, 0.6],
  zenith: [0.34, 0.36, 0.72],
  mid: [1, 0.72, 0.8, 0.3],
  sun: normalize([-0.45, 0.35, -1]),
  exposure: 1,
};
const camera = (yaw, pitch = (20 * Math.PI) / 180) => {
  const tan = Math.tan((25 * Math.PI) / 180);
  const forward = [
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  ];
  const right = [Math.cos(yaw), 0, Math.sin(yaw)];
  return {
    right,
    up: cross(right, forward),
    forward,
    tan: [(tan * WIDTH) / HEIGHT, tan],
  };
};
const YAW = -0.3;

// The lines of src/shapescript/sky.ts this ports. If one is no longer there,
// the sky has changed and this file has to follow it.
const PORTED = [
  "float h=asin(clamp(y,0.,1.))*.63661977;",
  "return h<gradMid.w?mix(gradHorizon,gradMid.rgb,h/gradMid.w)",
  ":mix(gradMid.rgb,gradZenith,(h-gradMid.w)/(1.-gradMid.w));",
  "float warm=1.-smoothstep(.015,.38,sun.y);",
  "vec3 tint=mix(vec3(1.,.96,.89),vec3(1.,.38,.11),warm);",
  "float mu=clamp(dot(rd,sun),-1.,1.);",
  "col=skyGradient(rd.y)+tint*(.4*pow(max(mu,0.),8.)+.85*pow(max(mu,0.),128.)+8.*smoothstep(.99979,.99986,mu))*mix(.08,1.,smoothstep(-.23,.04,sun.y));",
  "vec2 slope=(p+vec2(projectionMatrix[2]))/vec2(projectionMatrix[0].x,projectionMatrix[1].y);",
  "ray=vec3(slope,-1.)*mat3(viewMatrix);",
];

// The same sky in WGSL: the GRADIENT path with the sun above the horizon (no
// night, clouds, aurora or rainbow), then three's NeutralToneMapping and sRGB
// transfer, which the WebGL shader gets from its two #includes.
const WGSL = /* wgsl */ `
struct Sky {
  right: vec3f, up: vec3f, forward: vec3f, tan: vec2f,
  sun: vec3f, horizon: vec3f, zenith: vec3f, mid: vec4f, exposure: f32,
}
@group(0) @binding(0) var<uniform> sky: Sky;

fn skyGradient(y: f32) -> vec3f {
  let h = asin(clamp(y, 0., 1.)) * .63661977;
  if (h < sky.mid.w) { return mix(sky.horizon, sky.mid.rgb, h / sky.mid.w); }
  return mix(sky.mid.rgb, sky.zenith, (h - sky.mid.w) / (1. - sky.mid.w));
}

fn neutral(linear: vec3f) -> vec3f {
  var c = linear * sky.exposure;
  let x = min(c.r, min(c.g, c.b));
  c -= select(.04, x - 6.25 * x * x, x < .08);
  let peak = max(c.r, max(c.g, c.b));
  if (peak < .76) { return c; }
  let d = 1. - .76;
  let newPeak = 1. - d * d / (peak + d - .76);
  c *= newPeak / peak;
  return mix(c, vec3f(newPeak), 1. - 1. / (.15 * (peak - newPeak) + 1.));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  // uv has its origin at the top; the sky's quad has it at the bottom.
  let slope = vec2f(uv.x * 2. - 1., 1. - uv.y * 2.) * sky.tan;
  let rd = normalize(sky.right * slope.x + sky.up * slope.y + sky.forward);
  let warm = 1. - smoothstep(.015, .38, sky.sun.y);
  let tint = mix(vec3f(1., .96, .89), vec3f(1., .38, .11), warm);
  let mu = clamp(dot(rd, sky.sun), -1., 1.);
  let glow = .4 * pow(max(mu, 0.), 8.) + .85 * pow(max(mu, 0.), 128.)
    + 8. * smoothstep(.99979, .99986, mu);
  let col = skyGradient(rd.y) + tint * glow * mix(.08, 1., smoothstep(-.23, .04, sky.sun.y));
  let c = clamp(neutral(col), vec3f(0.), vec3f(1.));
  return vec4f(select(pow(c, vec3f(.41666)) * 1.055 - .055, c * 12.92, c <= vec3f(.0031308)), 1.);
}`;

// The same again on the CPU, in float64: what each pixel is checked against.
function reference({ right, up, forward, tan }) {
  const { sun, horizon, zenith, mid, exposure } = scene;
  const warm = 1 - smoothstep(0.015, 0.38, sun[1]);
  const tint = mix([1, 0.96, 0.89], [1, 0.38, 0.11], warm);
  const lit = mix1(0.08, 1, smoothstep(-0.23, 0.04, sun[1]));
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let py = 0; py < HEIGHT; py++)
    for (let px = 0; px < WIDTH; px++) {
      const sx = (((px + 0.5) / WIDTH) * 2 - 1) * tan[0];
      const sy = (1 - ((py + 0.5) / HEIGHT) * 2) * tan[1];
      const rd = normalize(
        forward.map((f, i) => right[i] * sx + up[i] * sy + f),
      );
      const h = Math.asin(clamp(rd[1], 0, 1)) * 0.63661977;
      const sky =
        h < mid[3]
          ? mix(horizon, mid, h / mid[3])
          : mix(mid, zenith, (h - mid[3]) / (1 - mid[3]));
      const mu = clamp(rd[0] * sun[0] + rd[1] * sun[1] + rd[2] * sun[2], -1, 1);
      const glow =
        0.4 * Math.max(mu, 0) ** 8 +
        0.85 * Math.max(mu, 0) ** 128 +
        8 * smoothstep(0.99979, 0.99986, mu);
      let c = sky.map((v, i) => (v + tint[i] * glow * lit) * exposure);
      const x = Math.min(...c);
      const offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
      c = c.map((v) => v - offset);
      const peak = Math.max(...c);
      if (peak >= 0.76) {
        const d = 1 - 0.76;
        const newPeak = 1 - (d * d) / (peak + d - 0.76);
        const g = 1 - 1 / (0.15 * (peak - newPeak) + 1);
        c = c.map((v) => mix1((v * newPeak) / peak, newPeak, g));
      }
      const at = (py * WIDTH + px) * 4;
      for (let i = 0; i < 3; i++) {
        const v = clamp(c[i], 0, 1);
        pixels[at + i] = Math.round(
          255 * (v <= 0.0031308 ? v * 12.92 : v ** 0.41666 * 1.055 - 0.055),
        );
      }
      pixels[at + 3] = 255;
    }
  return pixels;
}

function clamp(v, lo, hi) {
  return Math.min(Math.max(v, lo), hi);
}
function smoothstep(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function mix1(a, b, t) {
  return a + (b - a) * t;
}
function mix(a, b, t) {
  return [0, 1, 2].map((i) => mix1(a[i], b[i], t));
}
function normalize(v) {
  const length = Math.hypot(...v);
  return v.map((n) => n / length);
}
function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function check(ok, message, found = []) {
  if (!ok) throw Error(["not " + message, ...found].join("\n"));
  console.log("ok   " + message);
}

/** What needs no GPU: the sky is still what was ported, and the reference
 *  draws what SKY-GRADIENT.md describes. */
function checkReference(pixels, { right, up, forward, tan }) {
  const source = readFileSync(
    new URL("../../src/shapescript/sky.ts", import.meta.url),
    "utf8",
  );
  const moved = PORTED.filter((line) => !source.includes(line));
  check(!moved.length, "sky.ts still has the ported lines", moved);
  const at = (x, y) => [...pixels.subarray((y * WIDTH + x) * 4).subarray(0, 3)];
  const column = WIDTH - 1; // the edge furthest from the sun
  const [top, low] = [at(column, 0), at(column, HEIGHT - 1)];
  // (Not exactly one: the sun's glow reaches below the horizon too.)
  const under = at(column, HEIGHT - 40);
  check(
    low.every((v, i) => Math.abs(v - under[i]) <= 2),
    `one colour below the horizon (${low} and ${under})`,
  );
  check(
    top[2] > low[2] + 20 && top[1] < low[1],
    `bluer at the top (${top}) than at the horizon (${low})`,
  );
  const along = (axis) => axis.reduce((sum, n, i) => sum + n * scene.sun[i], 0);
  const x = ((along(right) / along(forward) / tan[0] + 1) / 2) * WIDTH;
  const y = ((1 - along(up) / along(forward) / tan[1]) / 2) * HEIGHT;
  const disc = at(Math.floor(x), Math.floor(y));
  check(
    Math.min(...disc) > 240 && Math.min(...disc) > Math.max(...low),
    `the sun's disc is where the sun is (${disc})`,
  );
}

async function render(dir, png) {
  const from = createRequire(resolve(dir, "package.json"));
  const load = (name) => import(pathToFileURL(from.resolve(name)).href);
  const { version } = from("vgpu/package.json");
  check(version === "0.7.1", "vgpu is 0.7.1 (" + version + ")");
  const { effect, init, target } = await load("vgpu/node");
  const { prepareShader } = await load("@vgpu/wgsl/prepare");

  const gpu = await init();
  const errors = [];
  gpu.onError((error) => errors.push(error));
  const { vendor, architecture, device, description, isFallbackAdapter } =
    gpu.device.adapterInfo;
  console.log(
    `adapter: ${vendor} ${device} (${architecture}) ${description}` +
      (isFallbackAdapter ? " [software fallback]" : ""),
  );
  const image = target(gpu, { size: [WIDTH, HEIGHT], format: "rgba8unorm" });
  const read = () => image.color.read({ mipLevel: 0, region: "all" });
  const uniforms = (yaw) => ({ sky: { ...scene, ...camera(yaw) } });

  let start = performance.now();
  const sky = effect(gpu, prepareShader(WGSL), { set: uniforms(YAW) });
  sky.draw(image);
  const pixels = await read();
  const cold = performance.now() - start;

  const expected = reference(camera(YAW));
  let worst = 0;
  let off = 0;
  for (let i = 0; i < expected.length; i++) {
    const d = Math.abs(pixels[i] - expected[i]);
    if (d > worst) worst = d;
    if (d > 1) off++;
  }
  check(
    worst <= TOLERANCE,
    `every byte of ${WIDTH}×${HEIGHT} within ${TOLERANCE} of the reference ` +
      `(worst ${worst}, ${off} off by more than 1)`,
  );
  if (png) {
    const { PNG } = await load("pngjs");
    const file = new PNG({ width: WIDTH, height: HEIGHT });
    file.data.set(pixels);
    writeFileSync(png, PNG.sync.write(file));
    console.log("wrote " + png);
  }

  // Warm frames: the camera pans, so each has new uniforms and new pixels.
  const pan = (frame) => YAW + (frame / FRAMES) * 0.6;
  for (let i = 0; i < WARMUP; i++) sky.set(uniforms(pan(i))).draw(image);
  await read();
  start = performance.now();
  for (let i = 0; i < FRAMES; i++) sky.set(uniforms(pan(i))).draw(image);
  await read(); // which the queue finishes all of them before
  const drawn = (performance.now() - start) / FRAMES;
  const times = [];
  let last;
  for (let i = 0; i < FRAMES; i++) {
    start = performance.now();
    sky.set(uniforms(pan(i))).draw(image);
    last = await read();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  await gpu.settled();
  check(!errors.length, "no WebGPU errors", errors);
  check(
    last.some((v, i) => v !== pixels[i]),
    "the last warm frame is a different picture",
  );
  const ms = (n) => n.toFixed(2) + " ms";
  console.log(`first frame (compile, draw, read back): ${ms(cold)}`);
  console.log(
    `warm, ${FRAMES} frames drawn and the last read back: ${ms(drawn)} a frame`,
  );
  console.log(
    `warm, each frame drawn and read back: median ${ms(times[FRAMES >> 1])}, ` +
      `p95 ${ms(times[Math.floor(FRAMES * 0.95)])}, worst ${ms(times[FRAMES - 1])}`,
  );
  gpu.dispose();
}

const args = process.argv.slice(2);
const flag = args.indexOf("--png");
const png = flag < 0 ? undefined : args.splice(flag, 2)[1];
const start = performance.now();
checkReference(reference(camera(YAW)), camera(YAW));
console.log(
  `reference on the CPU: ${(performance.now() - start).toFixed(0)} ms`,
);
if (args[0]) await render(args[0], png);
else console.log("no vgpu directory given: nothing was drawn on a GPU");
