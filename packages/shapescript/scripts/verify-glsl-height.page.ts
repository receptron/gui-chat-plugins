// The page `verify-glsl-height.ts` draws in: a script built by this source's
// own parser and renderer, under one light it is told, read back pixel by
// pixel. Bundled twice (the source as it is, and an earlier revision's), so what is kept
// (`shots`) is the window's, not a bundle's. For developers: nothing ships it.
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

type Xyz = [number, number, number];
export interface Asked {
  script: string;
  size: [number, number];
  from: Xyz;
  target?: Xyz;
  fov?: number;
  /** Towards the one light, in the world. */
  light: Xyz;
  /** Light from everywhere, beside it (0: none). */
  ambient?: number;
  /** Linear numbers out, to measure; sRGB otherwise, to look at. */
  linear?: boolean;
  /** Draw this many times as large, and average down. */
  supersample?: number;
  /** Both sides of every face (to look at one from behind). */
  doubleSided?: boolean;
  /** A GLSL vec3 in `p` and `n` (the function's own): the height's gradient,
   *  worked out by hand. The script's materials are then shaded by it and not
   *  by any `glsl` of theirs: what the height should look like. `coat` tilts
   *  a clearcoat with it. */
  gradient?: string;
  coat?: boolean;
  /** Frames to time, after the first. */
  frames?: number;
}
export interface Drawn {
  graphics: string;
  /** Of the program that holds a `shade`: what it gives, how often it is
   *  called, the lines that call it, and a hash of the whole fragment text. */
  shade: { gives: string; calls: number; lines: string[]; hash: string }[];
  /** Per frame, medians: on the graphics card (null without the timer
   *  extension), and by the clock around a draw and a read of one pixel. */
  gpuMs: number | null;
  wallMs: number | null;
}
interface Kept {
  width: number;
  height: number;
  /** RGBA, bottom row first, as the drawing buffer has it. */
  data: Uint8Array;
}

const store = window as unknown as { glslHeightShots?: Map<string, Kept> };
const shots = (store.glslHeightShots ??= new Map<string, Kept>());
const kept = (key: string): Kept => {
  const found = shots.get(key);
  if (!found) throw new Error(`no shot "${key}"`);
  return found;
};

let renderer: THREE.WebGLRenderer | undefined;

/** The normal of a surface as high as a function whose gradient is
 *  `gradient`: no differences between pixels, so nothing of what is tested. */
const shadeByGradient = (
  material: THREE.Material,
  gradient: string,
  coat: boolean,
): void => {
  const varyings =
    "\nvarying vec3 vRefP;\nvarying vec3 vRefN;\nvarying vec3 vRefS;\n";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${varyings}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vRefS = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
vRefP = position * vRefS;
vRefN = normal / vRefS;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>${varyings}uniform mat3 normalMatrix;\n`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
{
  vec3 p = vRefP;
  vec3 n = normalize(vRefN);
  vec3 g = ${gradient};
  g -= dot(g, n) * n;
  normal = normalize(normalMatrix * ((n - g) * vRefS));
  #ifdef DOUBLE_SIDED
  normal *= faceDirection;
  #endif
}`,
      )
      .replace(
        "#include <clearcoat_normal_fragment_maps>",
        `#include <clearcoat_normal_fragment_maps>
#ifdef USE_CLEARCOAT
${coat ? "clearcoatNormal = normal;" : ""}
#endif`,
      );
  };
  material.customProgramCacheKey = () => `reference:${gradient}:${coat}`;
  material.needsUpdate = true;
};

const hash = (text: string): string => {
  let value = 0x811c9dc5;
  for (let at = 0; at < text.length; at++)
    value = Math.imul(value ^ text.charCodeAt(at), 0x01000193);
  return `${text.length}:${(value >>> 0).toString(16)}`;
};
const median = (values: number[]): number | null =>
  values.length === 0
    ? null
    : [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Draw `asked` and keep the picture as `key`. */
async function shot(key: string, asked: Asked): Promise<Drawn> {
  renderer ??= new THREE.WebGLRenderer({ antialias: true, alpha: true });
  const times = asked.supersample ?? 1;
  const [width, height] = asked.size;
  renderer.setPixelRatio(1);
  renderer.setSize(width * times, height * times, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = asked.linear
    ? THREE.LinearSRGBColorSpace
    : THREE.SRGBColorSpace;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const scene = new THREE.Scene();
  const model = astToThreeJS(parseShapeScript(asked.script));
  scene.add(model);
  const materials = new Set<THREE.Material>();
  model.traverse((object) => {
    for (const one of [(object as THREE.Mesh).material ?? []].flat())
      materials.add(one);
  });
  for (const material of materials) {
    if (asked.doubleSided) material.side = THREE.DoubleSide;
    if (asked.gradient !== undefined)
      shadeByGradient(material, asked.gradient, asked.coat === true);
  }
  const light = new THREE.DirectionalLight(0xffffff, 0.8 * Math.PI);
  light.position.set(...asked.light);
  scene.add(light);
  if (asked.ambient) scene.add(new THREE.AmbientLight(0xffffff, asked.ambient));
  const camera = new THREE.PerspectiveCamera(
    asked.fov ?? 30,
    width / height,
    0.01,
    100,
  );
  camera.position.set(...asked.from);
  camera.lookAt(...(asked.target ?? [0, 0, 0]));

  const pixel = new Uint8Array(4);
  const draw = (): void => {
    renderer?.render(scene, camera);
    // (A draw call only queues the work.)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
  draw();
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const queries: WebGLQuery[] = [];
  const wall: number[] = [];
  for (let frame = 0; frame < (asked.frames ?? 0); frame++) {
    const query = timer ? gl.createQuery() : null;
    if (timer && query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    const from = performance.now();
    draw();
    wall.push(performance.now() - from);
    if (timer && query) {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      queries.push(query);
    }
  }
  const gpu: number[] = [];
  for (const query of queries) {
    for (
      let tries = 0;
      tries < 500 && !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE);
      tries++
    )
      await wait(4);
    if (
      timer &&
      gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) &&
      !gl.getParameter(timer.GPU_DISJOINT_EXT)
    )
      gpu.push(Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6);
    gl.deleteQuery(query);
  }

  renderer.render(scene, camera);
  const large = new Uint8Array(width * times * height * times * 4);
  gl.readPixels(
    0,
    0,
    width * times,
    height * times,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    large,
  );
  const data = new Uint8Array(width * height * 4);
  for (let at = 0; at < data.length; at++) {
    const [x, y, channel] = [
      (at >> 2) % width,
      Math.floor((at >> 2) / width),
      at & 3,
    ];
    let sum = 0;
    for (let v = 0; v < times; v++)
      for (let u = 0; u < times; u++)
        sum +=
          large[
            ((y * times + v) * width * times + x * times + u) * 4 + channel
          ];
    data[at] = Math.round(sum / (times * times));
  }
  shots.set(key, { width, height, data });

  const shade = (renderer.info.programs ?? [])
    .map((program) => gl.getShaderSource(program.fragmentShader) ?? "")
    .flatMap((text) => {
      const gives = /(vec[34]) shade\(vec3 p/.exec(text)?.[1];
      if (!gives) return [];
      const lines = text
        .split("\n")
        .filter(
          (line) => /\bshade\s*\(/.test(line) && !/^vec[34] shade/.test(line),
        );
      return [
        {
          gives,
          calls: (text.match(/\bshade\s*\(/g)?.length ?? 1) - 1,
          lines: lines.map((line) => line.trim()),
          hash: hash(text),
        },
      ];
    });
  const named = gl.getExtension("WEBGL_debug_renderer_info");
  const graphics = String(
    gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
  );
  model.traverse((object) => (object as THREE.Mesh).geometry?.dispose());
  for (const material of materials) material.dispose();
  return { graphics, shade, gpuMs: median(gpu), wallMs: median(wall) };
}

/** How two pictures differ, of 255: over every pixel and channel. `alpha` is
 *  the most their opacity differs, `outline` the pixels only one covers. */
function diff(one: string, other: string) {
  const [a, b] = [kept(one).data, kept(other).data];
  let [changed, max, sum, squares, alpha, outline] = [0, 0, 0, 0, 0, 0];
  for (let at = 0; at < a.length; at += 4) {
    let most = 0;
    for (let channel = 0; channel < 3; channel++) {
      const by = Math.abs(a[at + channel] - b[at + channel]);
      most = Math.max(most, by);
      sum += by;
      squares += by * by;
    }
    if (most > 0) changed++;
    max = Math.max(max, most);
    alpha = Math.max(alpha, Math.abs(a[at + 3] - b[at + 3]));
    if (a[at + 3] > 0 !== b[at + 3] > 0) outline++;
  }
  const count = (a.length / 4) * 3;
  return {
    changed,
    max,
    mean: sum / count,
    rms: Math.sqrt(squares / count),
    alpha,
    outline,
  };
}

const light = (data: Uint8Array, at: number): number =>
  (data[at] + data[at + 1] + data[at + 2]) / 3;

/** How what `one` adds to `base` goes with what `other` adds to its own
 *  (`otherBase`, under another light): 1 the same relief, -1 its opposite.
 *  With `sd`, how much each adds (of 255). */
function relief(one: string, other: string, base: string, otherBase = base) {
  const [a, b, flat] = [kept(one).data, kept(other).data, kept(base).data];
  const flatOther = kept(otherBase).data;
  let [n, sa, sb, saa, sbb, sab] = [0, 0, 0, 0, 0, 0];
  for (let at = 0; at < a.length; at += 4) {
    if (flat[at + 3] < 255) continue;
    const [x, y] = [
      light(a, at) - light(flat, at),
      light(b, at) - light(flatOther, at),
    ];
    n++;
    sa += x;
    sb += y;
    saa += x * x;
    sbb += y * y;
    sab += x * y;
  }
  const [va, vb] = [saa / n - (sa / n) ** 2, sbb / n - (sb / n) ** 2];
  return {
    correlation: (sab / n - (sa * sb) / (n * n)) / Math.sqrt(va * vb || 1),
    sd: [Math.sqrt(va), Math.sqrt(vb)],
  };
}

/** The angle, in degrees, between the normals two surfaces show under the
 *  same three lights (linear pictures; a matt surface's light is its normal
 *  along the light), where all three reach both. */
function normalsApart(ones: string[], others: string[], lights: Xyz[]) {
  const inverse = new THREE.Matrix3()
    .set(...lights[0], ...lights[1], ...lights[2])
    .invert();
  const [a, b] = [ones, others].map((keys) =>
    keys.map((key) => kept(key).data),
  );
  const normal = (pictures: Uint8Array[], at: number): THREE.Vector3 | null => {
    const lit = pictures.map((data) => light(data, at));
    if (pictures[0][at + 3] < 255 || Math.min(...lit) < 12) return null;
    return new THREE.Vector3(...lit).applyMatrix3(inverse).normalize();
  };
  const angles: number[] = [];
  for (let at = 0; at < a[0].length; at += 4) {
    const [one, other] = [normal(a, at), normal(b, at)];
    if (one && other) angles.push(THREE.MathUtils.radToDeg(one.angleTo(other)));
  }
  angles.sort((x, y) => x - y);
  return {
    pixels: angles.length,
    mean: angles.reduce((sum, each) => sum + each, 0) / (angles.length || 1),
    p99: angles[Math.floor(angles.length * 0.99)] ?? 0,
    max: angles.at(-1) ?? 0,
  };
}

/** A shot as a PNG (base64), on a grey ground. */
function png(key: string): string {
  const { width, height, data } = kept(key);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2D canvas");
  const image = context.createImageData(width, height);
  for (let at = 0; at < data.length; at += 4) {
    const to =
      ((height - 1 - Math.floor(at / 4 / width)) * width + ((at / 4) % width)) *
      4;
    // (The buffer's colours are already multiplied by their opacity.)
    for (let channel = 0; channel < 3; channel++)
      image.data[to + channel] =
        data[at + channel] + ((255 - data[at + 3]) * 128) / 255;
    image.data[to + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png").split(",")[1];
}

export const qa = { shot, diff, relief, normalsApart, png };
export type Qa = typeof qa;
