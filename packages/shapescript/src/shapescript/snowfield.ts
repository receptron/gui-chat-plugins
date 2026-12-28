import * as THREE from "three";
import { groundTracks, type GroundOptions } from "./groundTracks";
import type { Expression, SceneField } from "./types";

/** What a snowfield is made from. Lengths in metres, in the field's own space. */
export interface SnowSpec {
  /** Extent along X and Z. */
  size: [number, number];
  seed: number;
  /** How deep the snow lies: drifts, the path's banks and the prints scale with it. */
  depth: number;
  /** Width of the trodden path along Z. 0 is none. */
  path: number;
  /** 1 walks a line of footprints along Z. */
  tracks: number;
  /** Where the wind blows to. Its length is its strength: 0 calm, 1 steady. */
  wind: [number, number];
}

const DEFAULTS: SnowSpec = {
  size: [24, 24],
  seed: 37,
  depth: 0.6,
  path: 1.6,
  tracks: 1,
  wind: [0.8, 0.5],
};
/** Finest grid spacing at `detail 1`, and the most vertices a field may hold. */
const FINEST = 0.025;
export const SNOWFIELD_MAX_VERTICES = 120000;
/** Half the width of the band meshed finely enough for a boot print. */
const TRACK_BAND = 0.3;
const STEP = 0.36;

const clamp = THREE.MathUtils.clamp;
function smooth(t: number) {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}
function lattice(x: number, y: number, seed: number) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
/** Smooth value noise in 0..1, one feature per unit. */
function noise(x: number, y: number, seed: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const u = ease(x - ix),
    v = ease(y - iy);
  const a = lattice(ix, iy, seed),
    b = lattice(ix + 1, iy, seed);
  const c = lattice(ix, iy + 1, seed),
    d = lattice(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a + (a - b - c + d) * u) * v;
}

/** What the last sample found besides a height, for the vertex colours. */
const tone = { packed: 0, dent: 0 };
type Sampler = ((x: number, z: number, cell?: number) => number) & {
  centre: (z: number) => number;
};

// `cell` is the grid spacing the sample is for: features too small for it
// fade out instead of aliasing. 0 keeps them all.
function compile(spec: SnowSpec): Sampler {
  const { depth, path } = spec;
  const s = Math.imul(spec.seed + 1, 0x9e3779b1);
  const n = (x: number, y: number, k: number) => noise(x, y, s + k * 7919);
  const gust = Math.hypot(spec.wind[0], spec.wind[1]);
  const blow = Math.min(gust, 2);
  const wx = gust > 1e-6 ? spec.wind[0] / gust : 1,
    wz = gust > 1e-6 ? spec.wind[1] / gust : 0;
  const halfZ = spec.size[1] / 2;
  const sink = path > 0 ? 0.4 * depth : 0;
  const print = !spec.tracks
    ? 0
    : path > 0
      ? Math.min(0.055, 0.25 * depth)
      : Math.min(0.2, 0.38 * depth);
  const sway = path > 0 || print ? Math.min(0.35, spec.size[0] * 0.04) : 0;
  const bend = (z: number) =>
    sway * (2 * n(z / 9, 0, 1) - 1 + 0.3 * (2 * n(z / 2.7, 0, 2) - 1));
  const bend0 = bend(0);
  const centre = (z: number) => (sway ? bend(z) - bend0 : 0);
  // Feeding the noise back along the wind steepens each drift's lee side.
  const drift = (u: number, v: number) =>
    n((u - 1.2 * blow * n(u / 6, v / 9, 3)) / 6 + 17, v / 9, 4) -
    0.35 +
    0.45 * (n(u / 2.1, v / 2.9, 5) - 0.5);
  const level = path > 0 ? 0 : 0.5 * depth * drift(0, 0);

  const sample = (x: number, z: number, cell = 0) => {
    const c = centre(z);
    const t = Math.abs(x - c);
    const u = x * wx + z * wz,
      v = z * wx - x * wz;
    const fine = 1 - smooth((cell - 0.03) / 0.04);
    let open = 1,
      far = 1,
      y = -level;
    if (path > 0) {
      const side = x > c ? 9 : 5;
      const half =
        (path / 2) * (1 + 0.3 * (n(z * 0.4, side, 6) - 0.5)) +
        0.14 * (n(x * 0.9, z * 0.9, 7) - 0.5);
      const soft = 0.2 + 0.8 * sink;
      open = smooth((t - half) / soft + 0.5);
      far = smooth((t - half) / (1.5 + 2 * depth));
      // Snow pushed aside heaps into a shoulder along each bank.
      const q = (t - half - 0.5 * soft) / (0.5 * soft);
      const dish = t / Math.max(half, 0.1);
      y +=
        sink * open +
        0.14 * sink * Math.exp(-q * q) * (0.4 + 1.2 * n(z * 0.7, side, 8)) +
        (1 - open) *
          (0.02 * dish * dish +
            fine *
              0.012 *
              (2 * n(x * 5, z * 5, 9) - 1) *
              Math.min(dish * 3, 1));
    }
    y += 0.5 * depth * drift(u, v) * (0.2 * open + 0.8 * far);
    const resolved = 1 - smooth((cell - 0.05) / 0.07);
    if (resolved > 0 && blow > 0) {
      const phase =
        (u + 0.5 * n(u * 0.35, v * 0.5, 10)) * 17.45 +
        5 * n(v * 0.6, u * 0.12, 11);
      const w = 0.5 + 0.5 * Math.sin(phase + 0.6 * Math.cos(phase));
      const patch = smooth((n(x * 0.19, z * 0.19, 12) - 0.2) / 0.3);
      y +=
        0.022 *
        Math.min(blow, 1.5) *
        Math.min(1, depth * 2.5) *
        (w * w - 0.4) *
        patch *
        open *
        resolved;
    }
    if (fine > 0)
      y +=
        fine *
        (2 - open) *
        (0.0025 * (2 * n(x * 8.3, z * 8.3, 13) - 1) +
          0.001 * (2 * n(x * 23, z * 23, 14) - 1));
    let dent = 0;
    const sharp = 1 - smooth((cell - 0.035) / 0.04);
    if (print && sharp > 0 && t < 0.42) {
      const near = Math.round(z / STEP - 0.5);
      for (let i = near - 1; i <= near + 1; i++) {
        const zi = (i + 0.5) * STEP + 0.06 * (lattice(i, 1, s) - 0.5);
        if (Math.abs(zi) > halfZ - 0.4) continue;
        const foot = i & 1 ? 1 : -1;
        const dx = x - centre(zi) - foot * (0.095 + 0.03 * lattice(i, 2, s));
        const dz = z - zi;
        const yaw = foot * 0.16 + 0.2 * (lattice(i, 3, s) - 0.5);
        const cos = Math.cos(yaw),
          sin = Math.sin(yaw);
        const b = (dz * cos + dx * sin) / 0.15;
        const a = (dx * cos - dz * sin) / (0.058 * (1 + 0.16 * b));
        if (Math.abs(a) > 2 || Math.abs(b) > 2) continue;
        // A boot is squarer than an ellipse and wider at the toe.
        const r = (Math.abs(a) ** 2.5 + Math.abs(b) ** 2.5) ** 0.4;
        const d = 1 - smooth((r - 0.6) / 0.42);
        const e = (r - 1.22) / 0.26;
        y +=
          sharp *
          print *
          (0.3 * (0.5 + lattice(i, 4, s)) * Math.exp(-e * e) -
            d * (0.88 + 0.12 * Math.cos(b * 3.3)));
        dent = Math.max(dent, d * sharp);
      }
    }
    tone.packed = 1 - open;
    tone.dent = dent;
    return y;
  };
  return Object.assign(sample, { centre });
}

const samplers = new WeakMap<object, Sampler>();
/** The snow's height at a point of the field's own XZ (before its
 *  `position`). Pure: the same spec and point always give the same height, and
 *  the mesh is this surface sampled. Omitted values are the block's defaults. */
export function snowHeight(
  x: number,
  z: number,
  spec: Partial<SnowSpec> = DEFAULTS,
): number {
  let sampler = samplers.get(spec);
  if (!sampler) {
    sampler = compile({ ...DEFAULTS, ...spec });
    samplers.set(spec, sampler);
  }
  return sampler(x, z);
}

/** A new snow material. Nothing here is kept between calls, so what one scene
 *  changes or disposes never reaches another; pass one to several `snowCap`s
 *  to draw a scene's caps together. Every one has the same shader source, so
 *  three compiles a single program for them all. Grains live in object space:
 *  they stay put as the camera moves and only their glints change. Each is
 *  kept wider than a pixel. */
export function snowMaterial(): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.62,
    sheen: 1,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(0.6, 0.77, 1),
  });
  material.name = "snow";
  material.onBeforeCompile = snowShader;
  return material;
}

// One function for every material: three keys its program cache on it.
function snowShader(shader: { vertexShader: string; fragmentShader: string }) {
  shader.vertexShader =
    "varying vec3 snowP;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nsnowP=position;",
    );
  shader.fragmentShader =
    `varying vec3 snowP;
vec4 snowSpark;
vec4 snowGrain(vec3 p){
  vec3 c=floor(p);
  vec3 h=fract(sin(vec3(dot(c,vec3(127.1,311.7,74.7)),dot(c,vec3(269.5,183.3,246.1)),dot(c,vec3(113.5,271.9,124.6))))*43758.5453);
  return vec4(h*2.-1.,step(.84,fract(h.x*7.13+h.y*3.7)))*(1.-smoothstep(.15,.5,length(fract(p)-.5)));
}
` +
    shader.fragmentShader
      .replace(
        "#include <lights_physical_pars_fragment>",
        `#include <lights_physical_pars_fragment>
// Light entering the snow leaves it a little further on, bluer: past the
// terminator, and at the rims seen against the light.
void RE_Direct_Snow(const in IncidentLight directLight,const in vec3 geometryPosition,const in vec3 geometryNormal,const in vec3 geometryViewDir,const in vec3 geometryClearcoatNormal,const in PhysicalMaterial material,inout ReflectedLight reflectedLight){
  RE_Direct_Physical(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
  float d=dot(geometryNormal,directLight.direction);
  float wrap=saturate((d+.7)/1.7)-saturate(d);
  float through=pow(saturate(-dot(geometryViewDir,directLight.direction)),3.)*saturate(d+.9)*(1.-saturate(dot(geometryNormal,geometryViewDir)));
  reflectedLight.directDiffuse+=directLight.color*material.diffuseColor*RECIPROCAL_PI*vec3(.42,.66,1.)*(.55*wrap+.35*through);
  // A few grains face the light's mirror direction, and glint.
  vec3 facet=normalize(geometryNormal+snowSpark.xyz*.5);
  reflectedLight.directSpecular+=directLight.color*saturate(d)*snowSpark.w*4.*pow(saturate(dot(facet,normalize(directLight.direction+geometryViewDir))),90.);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Snow`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
  float snowLod=max(log2(max(length(dFdx(snowP)),length(dFdy(snowP)))*2.5+1e-6),-9.4);
  float snowL=floor(snowLod);
  vec4 grain=mix(snowGrain(snowP*exp2(-snowL)),snowGrain(snowP*exp2(-snowL-1.)),snowLod-snowL);
  grain*=1.-smoothstep(-5.,-2.,snowLod);
  snowSpark=vec4(mat3(viewMatrix)*grain.xyz,grain.w);
  normal=normalize(normal+.13*snowSpark.xyz);`,
      );
}

/** The grid's columns: an X and how many rows each of its cells spans. The
 *  spacing doubles band by band away from the path. */
function columns(halfX: number, path: number, tracks: number, finest: number) {
  const mid = Math.max(1.3, path / 2 + 0.6);
  const bands = [tracks ? TRACK_BAND : 0, mid, mid + 2.5, mid + 7.5];
  const side: [number, number][] = [];
  let x = 0;
  while (x < halfX) {
    let level = bands.findIndex((edge) => x < edge - 1e-9);
    if (level < 0) level = 4;
    side.push([x, level]);
    const step = finest * 2 ** level;
    x = halfX - x < 1.5 * step ? halfX : x + step;
  }
  side.push([halfX, side.at(-1)?.[1] ?? 4]);
  return [
    ...side
      .slice(1)
      .reverse()
      .map(([at, level]) => [-at, level] as [number, number]),
    ...side,
  ];
}

function ground(spec: SnowSpec, detail: number) {
  const [sizeX, sizeZ] = spec.size;
  const halfX = sizeX / 2;
  const grid = (finest: number) => {
    const rows = 16 * Math.ceil(sizeZ / (16 * finest));
    const cols = columns(halfX, spec.path, spec.tracks, finest);
    let count = 0;
    for (const [, level] of cols) count += rows / 2 ** level + 1;
    return { rows, cols, count };
  };
  // Coarsen until the whole field fits the budget.
  let finest = FINEST / detail;
  while (grid(finest).count > SNOWFIELD_MAX_VERTICES) finest *= 1.12;
  const { rows, cols, count } = grid(finest);
  const dz = sizeZ / rows;
  const sampler = compile(spec);
  // The fine columns follow the path's bends, and straighten towards the edges.
  const hold = Math.min(Math.max(1.3, spec.path / 2 + 0.6), halfX / 2);
  const position = new Float32Array(count * 3),
    normal = new Float32Array(count * 3),
    color = new Float32Array(count * 3);
  const first: number[] = [];
  let i = 0;
  for (const [xc, level] of cols) {
    first.push(i / 3);
    const cell = dz * 2 ** level;
    const follow = 1 - smooth((Math.abs(xc) - hold) / (halfX - hold));
    const e = Math.max(cell / 2, 0.008);
    for (let row = 0; row <= rows; row += 2 ** level) {
      const z = row * dz - sizeZ / 2;
      const x = xc + follow * sampler.centre(z);
      const east = sampler(x + e, z, cell),
        west = sampler(x - e, z, cell);
      const south = sampler(x, z + e, cell),
        north = sampler(x, z - e, cell);
      const y = sampler(x, z, cell);
      position[i] = x;
      position[i + 1] = y;
      position[i + 2] = z;
      const nx = west - east,
        nz = north - south;
      const length = Math.hypot(nx, 2 * e, nz);
      normal[i] = nx / length;
      normal[i + 1] = (2 * e) / length;
      normal[i + 2] = nz / length;
      // Hollows, trodden snow and prints hold blue shade; crests catch light.
      const bend = (east + west + south + north - 4 * y) / (e * e);
      const hollow = bend / (Math.abs(bend) + 8);
      const cool = clamp(
        0.5 * Math.max(hollow, 0) + 0.35 * tone.packed + 0.6 * tone.dent,
        0,
        1,
      );
      const light = 0.97 - 0.15 * cool + 0.04 * Math.max(-hollow, 0);
      color[i] = light * (0.975 - 0.17 * cool);
      color[i + 1] = light * (0.98 - 0.085 * cool);
      color[i + 2] = light;
      i += 3;
    }
  }
  // Neighbouring columns may differ in spacing: zip them, never leaving a gap.
  const index: number[] = [];
  for (let c = 0; c + 1 < cols.length; c++) {
    const a = Number(first[c]),
      b = Number(first[c + 1]);
    const sa = 2 ** Number(cols[c]?.[1]),
      sb = 2 ** Number(cols[c + 1]?.[1]);
    const na = rows / sa,
      nb = rows / sb;
    let p = 0,
      q = 0;
    while (p < na || q < nb) {
      if (q >= nb || (p < na && (p + 1) * sa <= (q + 1) * sb)) {
        index.push(a + p, a + p + 1, b + q);
        p++;
      } else {
        index.push(a + p, b + q + 1, b + q);
        q++;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(color, 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

const COUNTS: Record<string, number> = {
  position: 3,
  size: 2,
  seed: 1,
  depth: 1,
  path: 1,
  tracks: 1,
  wind: 2,
  detail: 1,
};

/** `snowfield { … }`: deep snow as one mesh, its ground near Y=0 at the centre. */
export function snowfield(
  fields: SceneField[],
  read: (name: string, value: Expression, most: number) => number[],
  options?: GroundOptions,
) {
  const values = new Map<string, number[]>();
  for (const { name, value } of fields) {
    const count = Object.hasOwn(COUNTS, name) ? Number(COUNTS[name]) : 0;
    if (!count || values.has(name))
      throw Error("snowfield unknown or duplicate field " + name);
    const v = read(name, value, count);
    if (
      v.length !== count ||
      v.some((n) => !Number.isFinite(n) || Math.abs(n) > 10000)
    )
      throw Error("snowfield invalid " + name);
    values.set(name, v);
  }
  const scalar = (name: keyof SnowSpec | "detail", fallback: number) =>
    values.get(name)?.[0] ?? fallback;
  const spec: SnowSpec = {
    size: (values.get("size") ?? DEFAULTS.size) as [number, number],
    seed: scalar("seed", DEFAULTS.seed),
    depth: scalar(
      "depth",
      options && options.style !== "snow" ? 0.12 : DEFAULTS.depth,
    ),
    path: scalar("path", options ? 0 : DEFAULTS.path),
    tracks: scalar("tracks", options ? 0 : DEFAULTS.tracks),
    wind: (values.get("wind") ?? DEFAULTS.wind) as [number, number],
  };
  const detail = scalar("detail", 1);
  if (!Number.isInteger(spec.seed))
    throw Error("snowfield seed must be an integer");
  if (spec.tracks !== 0 && spec.tracks !== 1)
    throw Error("snowfield tracks is 0 or 1");
  if (
    Math.min(...spec.size) < 2 ||
    Math.max(...spec.size) > 400 ||
    spec.depth < 0.05 ||
    spec.depth > 3 ||
    spec.path < 0 ||
    (spec.path > 0 && spec.path < 0.4) ||
    spec.path > spec.size[0] / 2 ||
    Math.hypot(...spec.wind) > 3 ||
    detail < 0.25 ||
    detail > 2
  )
    throw Error("snowfield values out of range");
  const object = new THREE.Group();
  object.position.fromArray(values.get("position") ?? [0, 0, 0]);
  // For `snowHeight`, to stand things on this very field.
  object.userData.snow = spec;
  if (options) {
    const effect = groundTracks(
      object,
      spec,
      detail,
      options,
      compile(spec),
      options.style === "snow" ? snowMaterial() : undefined,
      SNOWFIELD_MAX_VERTICES,
    );
    return { object, effect };
  }
  const mesh = new THREE.Mesh(ground(spec, detail), snowMaterial());
  mesh.name = "snowfield";
  mesh.receiveShadow = true;
  object.add(mesh);
  return { object, effect: undefined };
}

/** Stations across one axis of a cap: where on the plane (-1..1), how far
 *  round the eave (0 on top, π underneath), and whether it is the last one,
 *  back at the plane's own edge. */
function stations(segments: number) {
  const turn = 8;
  const out: [number, number, boolean][] = [];
  for (let i = 0; i <= segments; i++)
    out.push([(2 * i) / segments - 1, 0, false]);
  for (let j = 1; j <= turn + 1; j++) {
    const phi = (Math.min(j, turn) / turn) * Math.PI;
    out.unshift([-1, phi, j > turn]);
    out.push([1, phi, j > turn]);
  }
  return out;
}

/** Snow lying on a `width` (X) by `length` (Z) plane at Y=0, centred, +Y out
 *  of the plane. `slope` (radians) is the tilt about Z the caller gives the
 *  mesh, positive rising with X: it only shapes the snow, which thins as the
 *  plane steepens, creeps to the lower eave and hangs over it, sagging.
 *  Each call builds a geometry of its own, the caller's to change and to
 *  dispose; without a `material` it gets a new one too (`snowMaterial`). */
export function snowCap(
  width: number,
  length: number,
  slope: number,
  depth: number,
  seed: number,
  material: THREE.Material = snowMaterial(),
): THREE.Mesh {
  if (
    ![width, length, slope, depth, seed].every(Number.isFinite) ||
    Math.min(width, length) <= 0 ||
    Math.max(width, length) > 1000 ||
    depth <= 0 ||
    depth > 10 ||
    Math.abs(slope) >= Math.PI / 2 ||
    !Number.isInteger(seed)
  )
    throw Error("snowCap values out of range");
  const mesh = new THREE.Mesh(cap(width, length, slope, depth, seed), material);
  mesh.name = "snowCap";
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function cap(
  width: number,
  length: number,
  slope: number,
  depth: number,
  seed: number,
) {
  const s = Math.imul(seed + 1, 0x9e3779b1) ^ 0x5bd1e995;
  const hw = width / 2,
    hl = length / 2;
  const steep = Math.abs(Math.sin(slope)),
    low = slope >= 0 ? -1 : 1;
  const hold = depth * clamp(1.15 * Math.cos(slope) ** 2, 0.12, 1);
  const heading = lattice(1, 1, s) * Math.PI * 2;
  const gx = Math.cos(heading),
    gz = Math.sin(heading);
  const reach = 0.3 * Math.min(width, length);
  const xs = stations(clamp(Math.round(width / 0.1), 6, 48));
  const zs = stations(clamp(Math.round(length / 0.1), 6, 96));
  const position: number[] = [],
    index: number[] = [],
    nose: number[] = [];
  for (const [px, fx, backX] of xs) {
    const sx = px < 0 ? -1 : 1;
    for (const [pz, fz, backZ] of zs) {
      const sz = pz < 0 ? -1 : 1;
      const thick =
        hold *
        (1 + 0.4 * steep * low * px) *
        (1 + 0.18 * (gx * px + gz * pz)) *
        (0.8 + 0.4 * noise(px * hw * 1.3, pz * hl * 1.3, s)) *
        (1 - 0.28 * px ** 6) *
        (1 - 0.28 * pz ** 6);
      // The lee edges and the lower eave carry the deepest overhang.
      const ox = Math.min(
        reach,
        hold *
          (sx === low ? 0.35 + steep : 0.35 * (1 - steep)) *
          (0.7 + 0.6 * noise(pz * hl * 0.9, sx, s + 1)) *
          (1 + 0.3 * gx * sx),
      );
      const oz = Math.min(
        reach,
        hold *
          0.35 *
          (0.7 + 0.6 * noise(px * hw * 0.9, sz, s + 2)) *
          (1 + 0.3 * gz * sz),
      );
      const r = Math.min(thick / 2, 0.45 * (hw + ox), 0.45 * (hl + oz));
      const phi = Math.max(fx, fz);
      const out = (r * Math.sin(phi)) / (Math.hypot(fx, fz) || 1);
      let x = backX
        ? sx * (hw + Math.min(0, ox - r)) * 0.97
        : px * (hw + ox - r) + sx * out * fx;
      const z = backZ
        ? sz * (hl + Math.min(0, oz - r)) * 0.97
        : pz * (hl + oz - r) + sz * out * fz;
      let y =
        phi <= Math.PI / 2
          ? thick - r + r * Math.cos(phi)
          : (thick - r) * (1 + Math.cos(phi));
      // Past the plane's edge nothing holds the snow up: it sags the way down is.
      const over = Math.max(Math.abs(x) - hw, Math.abs(z) - hl, 0);
      const sag = Math.min((0.5 * over * over) / hold, 0.6 * over);
      x -= Math.sin(slope) * sag;
      y -= Math.cos(slope) * sag;
      position.push(x, y, z);
      nose.push(Math.sin(phi) ** 2);
    }
  }
  const stride = zs.length;
  for (let i = 0; i + 1 < xs.length; i++)
    for (let j = 0; j + 1 < stride; j++) {
      const a = i * stride + j,
        b = a + stride;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute("normal");
  const color = new Float32Array(position.length);
  for (let i = 0; i < normal.count; i++) {
    // Underneath is icy blue shade; the thin rounded lip lets light through.
    const under = smooth((0.15 - normal.getY(i)) / 0.6);
    const light = 0.97 - 0.2 * under + 0.03 * Number(nose[i]);
    color[i * 3] = light * (0.975 - 0.2 * under);
    color[i * 3 + 1] = light * (0.98 - 0.09 * under);
    color[i * 3 + 2] = light;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(color, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
