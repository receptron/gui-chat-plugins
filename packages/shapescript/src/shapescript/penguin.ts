// `penguin { … }`: a baby emperor penguin in a cable-knit scarf, a satchel on
// its hip and a paper lantern on a pole. Modelled 1 tall (feet to crown) and
// scaled by `height`; it faces +Z, the lantern on +X. See PENGUIN.md.
import * as THREE from "three";
import type { PoseEffect } from "./pose";
import type { Expression, SceneField } from "./types";

type Vec = THREE.Vector3;
type Paint = (u: number, v: number, p: Vec, c: THREE.Color) => void;
type Numbers = ArrayLike<number>;
type V3 = readonly [number, number, number];
interface Part {
  p: Numbers;
  n: Numbers;
  c: Numbers;
  i: Numbers;
  uv?: Numbers;
}
/** A part and how it moves: 0 still, 1 with the body, 2 and 3 an eyelid. */
type Slot = [part: Part, rig: number];

const { PI, sin, cos, min, max, abs, sqrt, exp, round, hypot } = Math;
const TAU = PI * 2;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = min(1, max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function random(seed: number): () => number {
  let state = Math.imul(seed, 0x9e3779b1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise in 0..1. */
function noise(seed: number) {
  const at = (i: number, j: number, k: number) => {
    let n =
      Math.imul(i, 374761393) ^
      Math.imul(j, 668265263) ^
      Math.imul(k, 1440662683) ^
      seed;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return (x: number, y: number, z: number) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z);
    const u = smooth(0, 1, x - i),
      v = smooth(0, 1, y - j),
      w = smooth(0, 1, z - k);
    const row = (b: number, c: number) =>
      mix(at(i, j + b, k + c), at(i + 1, j + b, k + c), u);
    return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
  };
}

function join(parts: Part[], uv = false): Part {
  let vertices = 0,
    indices = 0;
  for (const part of parts) {
    vertices += part.p.length / 3;
    indices += part.i.length;
  }
  const p = new Float32Array(vertices * 3),
    n = new Float32Array(vertices * 3),
    c = new Float32Array(vertices * 3),
    i = new Uint32Array(indices),
    st = uv ? new Float32Array(vertices * 2) : undefined;
  let at = 0,
    to = 0;
  for (const part of parts) {
    p.set(part.p, at * 3);
    n.set(part.n, at * 3);
    c.set(part.c, at * 3);
    if (st && part.uv) st.set(part.uv, at * 2);
    for (let k = 0; k < part.i.length; k++) i[to++] = (part.i[k] ?? 0) + at;
    at += part.p.length / 3;
  }
  return st ? { p, n, c, i, uv: st } : { p, n, c, i };
}

/** A sheet of `nu` by `nv` quads, closed round `u` when `wrap`. It faces
 *  along du × dv, and its normals are smooth, also at a pole. */
function grid(nu: number, nv: number, wrap: boolean, paint: Paint): Part {
  const cols = wrap ? nu : nu + 1,
    count = cols * (nv + 1);
  const p = new Float32Array(count * 3),
    c = new Float32Array(count * 3),
    n = new Float32Array(count * 3),
    uv = new Float32Array(count * 2),
    i = new Uint32Array(nu * nv * 6);
  const P = v3(),
    C = new THREE.Color();
  for (let b = 0, k = 0; b <= nv; b++)
    for (let a = 0; a < cols; a++, k++) {
      paint(a / nu, b / nv, P, C.setRGB(1, 1, 1));
      P.toArray(p, k * 3);
      C.toArray(c, k * 3);
      uv.set([a / nu, b / nv], k * 2);
    }
  for (let b = 0, k = 0; b < nv; b++)
    for (let a = 0; a < nu; a++) {
      const k0 = b * cols + a,
        k1 = b * cols + ((a + 1) % cols);
      i.set([k0, k1, k1 + cols, k0, k1 + cols, k0 + cols], k);
      k += 6;
    }
  const A = v3(),
    B = v3(),
    D = v3();
  for (let k = 0; k < i.length; k += 3) {
    const corners = [i[k] ?? 0, i[k + 1] ?? 0, i[k + 2] ?? 0];
    A.fromArray(p, (corners[0] ?? 0) * 3);
    B.fromArray(p, (corners[1] ?? 0) * 3).sub(A);
    D.fromArray(p, (corners[2] ?? 0) * 3).sub(A);
    B.cross(D);
    for (const corner of corners)
      A.fromArray(n, corner * 3)
        .add(B)
        .toArray(n, corner * 3);
  }
  for (const row of [0, nv]) {
    const k = row * cols * 3;
    if (A.fromArray(p, k).distanceTo(B.fromArray(p, k + 3))) continue;
    A.set(0, 0, 0);
    for (let a = 0; a < cols; a++) A.add(B.fromArray(n, k + a * 3));
    for (let a = 0; a < cols; a++) A.toArray(n, k + a * 3);
  }
  for (let k = 0; k < n.length; k += 3) {
    A.fromArray(n, k);
    (A.lengthSq() ? A.normalize() : A.set(0, 1, 0)).toArray(n, k);
  }
  return { p, n, c, i, uv };
}

/** A swept section: `n` steps along `path`, `m` round. `section` gives the
 *  offsets along the frame's normal and binormal, the normal held to `up`
 *  where given and carried along the path where not. */
function tube(
  n: number,
  m: number,
  path: (t: number, p: Vec) => void,
  section: (t: number, a: number, o: Vec, c: THREE.Color) => void,
  up?: Vec | ((t: number, normal: Vec) => void),
): Part {
  const points: Vec[] = [],
    normals: Vec[] = [],
    binormals: Vec[] = [];
  for (let k = 0; k <= n; k++) {
    const p = v3();
    path(k / n, p);
    points.push(p);
  }
  const first = points[0] ?? v3(),
    last = points[n] ?? v3();
  const closed = first.distanceTo(last) < 1e-6;
  const T = v3(),
    N = v3(0.31, 0.72, 0.62),
    O = v3();
  for (let k = 0; k <= n; k++) {
    const next = points[k < n ? k + 1 : closed ? 1 : n] ?? last,
      prev = points[k > 0 ? k - 1 : closed ? n - 1 : 0] ?? first;
    T.subVectors(next, prev).normalize();
    if (up instanceof THREE.Vector3) N.copy(up);
    else up?.(k / n, N);
    N.addScaledVector(T, -N.dot(T)).normalize();
    normals.push(N.clone());
    binormals.push(v3().crossVectors(T, N));
  }
  return grid(m, n, true, (u, v, P, C) => {
    const k = round(v * n);
    section(k / n, u * TAU, O, C);
    P.copy(points[k] ?? first)
      .addScaledVector(normals[k] ?? N, O.x)
      .addScaledVector(binormals[k] ?? N, O.y);
  });
}

/** An ellipsoid about `c` whose pole is `Y`, or the cap of it above `v0`. */
function ball(
  nu: number,
  nv: number,
  c: Vec,
  Y: Vec,
  paint: Paint,
  v0 = 0,
  X?: Vec,
  Z?: Vec,
): Part {
  const r = Y.length();
  const x =
    X ??
    v3()
      .crossVectors(Y, abs(Y.y) < 0.9 * r ? v3(0, 1, 0) : v3(1, 0, 0))
      .setLength(r);
  const z = Z ?? v3().crossVectors(x, Y).setLength(r);
  return grid(nu, nv, true, (u, v, P, C) => {
    const lat = (mix(v0, 1, v) - 0.5) * PI,
      turn = u * TAU;
    P.copy(c)
      .addScaledVector(x, sin(turn) * cos(lat))
      .addScaledVector(z, cos(turn) * cos(lat))
      .addScaledVector(Y, sin(lat));
    paint(u, v, P, C);
  });
}

const bezier = (a: Vec, b: Vec, c: Vec) => (t: number, p: Vec) =>
  p
    .copy(a)
    .multiplyScalar((1 - t) ** 2)
    .addScaledVector(b, 2 * t * (1 - t))
    .addScaledVector(c, t * t);

export interface FurOptions {
  /** Fibres asked for, 1 to 200000: the result has at most this many. */
  count: number;
  /** A fibre's length, in the source's units. */
  length: number;
  /** Its width at the root: `length` × 0.15 unless given. */
  width?: number;
  /** An integer: the same fibres for the same seed. Default 1. */
  seed?: number;
  /** How far a fibre leans down (−Y), 0 to 1. Default 0.25. */
  droop?: number;
  /** How far it leans at random off the normal, 0 to 1. Default 0.35. */
  spread?: number;
  /** 2 bends a fibre once (7 vertices), 1 is a spike (4). Default 2. */
  segments?: 1 | 2;
  /** Brightness varied fibre to fibre, 0 to 1. Default 0.12. */
  variation?: number;
  /** The fibres' colour where the source has no `color` attribute. */
  color?: THREE.ColorRepresentation;
  /** A root's length factor from its place and normal; 0 leaves it out. */
  scale?: (position: Vec, normal: Vec) => number;
}

function fur(source: Part, options: FurOptions, tint?: THREE.Color) {
  const {
    count,
    length,
    width = length * 0.15,
    seed = 1,
    droop = 0.25,
    spread = 0.35,
    segments = 2,
    variation = 0.12,
    scale,
  } = options;
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 200000 ||
    !(length > 0 && width > 0) ||
    !Number.isInteger(seed)
  )
    throw Error("fur needs 1 to 200000 fibres, a length and an integer seed");
  const { p, n, c, i } = source;
  const triangles = (i.length || p.length / 3) / 3;
  const corner = (k: number) => (i.length ? (i[k] ?? 0) : k) * 3;
  const A = v3(),
    B = v3(),
    C = v3();
  const areas = new Float64Array(triangles);
  let total = 0;
  for (let t = 0; t < triangles; t++) {
    A.fromArray(p, corner(t * 3));
    B.fromArray(p, corner(t * 3 + 1)).sub(A);
    C.fromArray(p, corner(t * 3 + 2)).sub(A);
    areas[t] = total += B.cross(C).length();
  }
  if (!(total > 0)) throw Error("fur needs a surface");
  const rnd = random(seed);
  const ring = segments === 2 ? 7 : 4;
  const P = new Float32Array(count * ring * 3),
    Nn = new Float32Array(count * ring * 3),
    Cc = new Float32Array(count * ring * 3),
    I = new Uint32Array(count * (ring === 7 ? 27 : 9));
  const root = v3(),
    normal = v3(),
    dir = v3(),
    side = v3(),
    other = v3(),
    out = v3(),
    colour = new THREE.Color();
  let made = 0,
    to = 0;
  const put = (at: Vec, lean: Vec, shade: number) => {
    const k = made++ * 3;
    at.toArray(P, k);
    out.copy(normal).add(lean).normalize().toArray(Nn, k);
    Cc[k] = min(1, colour.r * shade);
    Cc[k + 1] = min(1, colour.g * shade);
    Cc[k + 2] = min(1, colour.b * shade);
  };
  for (let f = 0; f < count; f++) {
    // Every fibre draws the same numbers, kept or not, so `scale` only thins.
    const r: number[] = [];
    for (let k = 0; k < 10; k++) r.push(rnd());
    const [r0 = 0, r1 = 0, r2 = 0, r3 = 0, r4 = 0] = r,
      [r5 = 0, r6 = 0, r7 = 0, r8 = 0, r9 = 0] = r.slice(5);
    const target = ((f + r0) / count) * total;
    let lo = 0,
      hi = triangles - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((areas[mid] ?? 0) < target) lo = mid + 1;
      else hi = mid;
    }
    const s = sqrt(r1),
      w = [1 - s, s * (1 - r2), s * r2];
    root.set(0, 0, 0);
    normal.set(0, 0, 0);
    colour.setRGB(0, 0, 0);
    for (let k = 0; k < 3; k++) {
      const at = corner(lo * 3 + k),
        weight = w[k] ?? 0;
      root.addScaledVector(A.fromArray(p, at), weight);
      normal.addScaledVector(A.fromArray(n, at), weight);
      if (tint) colour.copy(tint);
      else
        colour.setRGB(
          colour.r + (c[at] ?? 0) * weight,
          colour.g + (c[at + 1] ?? 0) * weight,
          colour.b + (c[at + 2] ?? 0) * weight,
        );
    }
    normal.normalize();
    const size = scale ? scale(root, normal) : 1;
    if (!(size > 0)) continue;
    const long = length * size * (0.7 + 0.6 * r3),
      wide = width * (0.75 + 0.5 * r4);
    dir
      .set(r5 - 0.5, r6 - 0.5, r7 - 0.5)
      .multiplyScalar(2 * spread)
      .add(normal);
    dir.y -= droop;
    dir.normalize();
    side.set(r7 - 0.5, r5 - 0.5, r8 - 0.5).cross(dir);
    if (!side.lengthSq()) side.set(dir.y, dir.z, dir.x).cross(dir);
    side.normalize();
    other.crossVectors(dir, side);
    const shade = 1 + variation * (2 * r9 - 1),
      first = made;
    root.addScaledVector(normal, -wide);
    for (let level = 0; level < ring - 1; level += 3) {
      const reach = level ? 0.5 : 1;
      for (let k = 0; k < 3; k++) {
        const a = (k / 3 + r8) * TAU;
        out.copy(side).multiplyScalar(cos(a)).addScaledVector(other, sin(a));
        A.copy(root).addScaledVector(out, wide * reach);
        put(A, out.multiplyScalar(0.6), shade * (level ? 1 : 0.84));
      }
      if (ring === 7 && !level) {
        root.addScaledVector(dir, long * 0.5);
        dir.y -= droop * 0.8;
        dir.normalize();
      }
    }
    A.copy(root).addScaledVector(dir, long * (ring === 7 ? 0.5 : 1));
    put(A, dir, shade * 1.15);
    const tip = made - 1;
    for (let k = 0; k < 3; k++) {
      const a = first + k,
        b = first + ((k + 1) % 3);
      if (ring === 7) {
        I.set([a, b, b + 3, a, b + 3, a + 3, a + 3, b + 3, tip], to);
        to += 9;
      } else {
        I.set([a, b, tip], to);
        to += 3;
      }
    }
  }
  return {
    p: P.subarray(0, made * 3),
    n: Nn.subarray(0, made * 3),
    c: Cc.subarray(0, made * 3),
    i: I.subarray(0, to),
  };
}

/** Short tapered fibres rooted on a mesh's triangles, evenly by area: down,
 *  wool, moss, frost. They stand along the mesh's normals and take its vertex
 *  colours, darker at the root and lighter at the tip, and are lit as the
 *  surface under them is, so one front-faced material draws both. The result
 *  has `position`, `normal` and `color` and an index, in the source's space. */
export function shortFur(
  source: THREE.BufferGeometry,
  options: FurOptions,
): THREE.BufferGeometry {
  if (!source.getAttribute("position")) throw Error("fur needs a surface");
  const from = source.getAttribute("normal") ? source : source.clone();
  if (from !== source) from.computeVertexNormals();
  const read = (name: string) => from.getAttribute(name)?.array;
  const p = read("position") ?? [];
  try {
    return geometryOf(
      fur(
        {
          p,
          n: read("normal") ?? p,
          c: read("color") ?? p,
          i: from.index?.array ?? [],
        },
        options,
        read("color") ? undefined : new THREE.Color(options.color ?? 0xffffff),
      ),
    );
  } finally {
    if (from !== source) from.dispose();
  }
}

function geometryOf(part: Part): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const set = (name: string, values: Numbers, size = 3) =>
    geometry.setAttribute(
      name,
      new THREE.BufferAttribute(Float32Array.from(values), size),
    );
  set("position", part.p);
  set("normal", part.n);
  set("color", part.c);
  if (part.uv) set("uv", part.uv, 2);
  geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(part.i), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

// The body is one surface: the outside of these blended ellipsoids.
const ell = (x: number, y: number, z: number, c: V3, r: V3): number =>
  (hypot((x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]) - 1) *
  min(r[0], r[1], r[2]);
const blend = (a: number, b: number, k: number) => {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - (h * h * k) / 4;
};
const HEAD: V3 = [0, 0.782, 0.005];
function body(x: number, y: number, z: number): number {
  const egg = 1 + 0.5 * (0.34 - y);
  let d = ell(x / egg, y, z / egg, [0, 0.34, 0], [0.262, 0.33, 0.245]);
  d = blend(d, ell(x, y, z, [0, 0.29, 0.05], [0.2, 0.24, 0.215]), 0.08);
  d = blend(d, ell(x, y, z, HEAD, [0.228, 0.218, 0.214]), 0.1);
  d = blend(
    d,
    ell(abs(x), y, z, [0.118, 0.705, 0.085], [0.1, 0.095, 0.1]),
    0.07,
  );
  return blend(d, ell(x, y, z, [0, 0.075, -0.2], [0.07, 0.045, 0.1]), 0.06);
}
/** How far along a ray from inside the body its skin is. */
function hit(o: Vec | number, d: Vec): number {
  const origin = typeof o === "number" ? v3(0, o, 0) : o;
  const inside = (t: number) =>
    body(origin.x + d.x * t, origin.y + d.y * t, origin.z + d.z * t) < 0;
  let lo = 0.7;
  while (lo > 0 && !inside(lo)) lo -= 0.02;
  let hi = lo + 0.02;
  for (let k = 0; k < 14; k++) {
    const mid = (lo + hi) / 2;
    if (inside(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}
const around = (a: number, into = v3()) => into.set(sin(a), 0, cos(a));

const INK: V3 = [0.03, 0.045, 0.085],
  SLATE: V3 = [0.1, 0.135, 0.21],
  CREAM: V3 = [0.94, 0.87, 0.76],
  WOOL: V3 = [0.6, 0.035, 0.04],
  HIDE: V3 = [0.34, 0.165, 0.07];
const rgb = (c: THREE.Color, a: V3, b = a, t = 0, gain = 1) =>
  c.setRGB(
    mix(a[0], b[0], t) * gain,
    mix(a[1], b[1], t) * gain,
    mix(a[2], b[2], t) * gain,
  );

function build(q: number, seed: number, glow: number, animated: boolean) {
  const nz = noise(seed),
    rnd = random(seed + 11);
  const m = round(5 + 1.5 * q);
  const matte: Slot[] = [],
    satin: Slot[] = [],
    gloss: Slot[] = [],
    frame: Part[] = [];
  const ink = (c: THREE.Color, x: number, y: number, z: number, gain = 1) =>
    rgb(
      c,
      INK,
      SLATE,
      (0.1 + 0.45 * nz(x * 6, y * 6, z * 6)) * smooth(1, 0.55, y),
      gain,
    );

  // Warm white on blue black: a belly, and a mask about the eyes and cheeks.
  const coat = ({ x, y, z }: Vec, c: THREE.Color) => {
    const wobble =
      (nz(x * 9, y * 9, z * 9) - 0.5) * 0.1 +
      (nz(x * 31, y * 31, z * 31) - 0.5) * 0.04;
    const belly =
      smooth(-0.08, 0.08, 1 - hypot(x / 0.19, (y - 0.3) / 0.275) + wobble) *
      smooth(-0.02, 0.08, z);
    const face =
      smooth(
        -0.13,
        0.1,
        1 - hypot((abs(x) - 0.092) / 0.115, (y - 0.745) / 0.118) + wobble,
      ) * smooth(0, 0.07, z);
    const white = max(belly, face);
    ink(c, x, y, z).lerp(
      { r: CREAM[0], g: CREAM[1], b: CREAM[2] } as THREE.Color,
      white,
    );
    const bib = exp(-(((y - 0.5) / 0.07) ** 2)) * 0.3 * belly,
      blush =
        exp(-((abs(x) - 0.14) ** 2 + (y - 0.69) ** 2) / 0.03 ** 2) * 0.3 * face;
    c.g *= 1 - 0.12 * bib - 0.3 * blush;
    c.b *= 1 - 0.4 * bib - 0.35 * blush;
    // Shaded where the scarf lies and where it meets the ground.
    c.multiplyScalar(
      (1 - 0.4 * exp(-(((y - 0.6) / 0.05) ** 2))) *
        (0.55 + 0.45 * smooth(0, 0.1, y)) *
        (0.86 + 0.14 * nz(x * 50, y * 50, z * 50)),
    );
  };
  const nu = round(64 * 1.6 ** q),
    ray = v3();
  const skin = grid(nu, round(nu * 0.85), true, (u, v, P, C) => {
    const lat = (v - 0.5) * PI,
      oy = mix(0.3, 0.8, smooth(0.15, 0.85, v));
    around(u * TAU, ray)
      .multiplyScalar(cos(lat))
      .setY(sin(lat));
    P.copy(ray).multiplyScalar(hit(oy, ray));
    P.y += oy;
    coat(P, C);
  });

  // The strap's loop: over the far shoulder and down to the near hip.
  const turnY = v3(0, 1, 0),
    strapC = v3(0, 0.43, 0),
    e1 = v3(0.8, 0.6, 0).applyAxisAngle(turnY, 0.44),
    e2 = v3(0, 0, 1).applyAxisAngle(turnY, 0.44),
    strapN = v3().crossVectors(e1, e2);
  const strapOut = (t: number, d: Vec) =>
    d
      .copy(e1)
      .multiplyScalar(cos(t * TAU))
      .addScaledVector(e2, sin(t * TAU));
  const strapAt = (t: number, lift: number, p: Vec) => {
    strapOut(t, p);
    return p.multiplyScalar(hit(strapC, p) + lift).add(strapC);
  };
  const bagOut = v3(-e1.x, 0, -e1.z).normalize(),
    bagUp = v3(0, 1, 0),
    bagAcross = v3().crossVectors(bagUp, bagOut),
    bagC = bagOut
      .clone()
      .multiplyScalar(hit(0.22, bagOut) + 0.03)
      .setY(0.22);

  const er = 0.043,
    eyes: { c: Vec; axis: Vec }[] = [];
  const beakZ = hit(0.722, v3(0, 0, 1)),
    beakRoot = v3(0, 0.722, beakZ);
  for (const s of [-1, 1]) {
    const F = v3(s * 0.38, -0.04, 1).normalize(),
      head = v3(...HEAD);
    const E = head.addScaledVector(F, hit(head, F) - er * 0.5);
    const R = v3().crossVectors(turnY, F).normalize(),
      U = v3().crossVectors(F, R);
    gloss.push([
      ball(4 * m, 2 * m + 2, E, F.clone().multiplyScalar(er), (_u, v, P, C) => {
        const a = (1 - v) * PI,
          low = 0.7 - (0.3 * (P.y - E.y)) / er;
        if (a < 0.4 || a > 1) rgb(C, [0.008, 0.007, 0.01]);
        else
          rgb(
            C,
            [0.05, 0.022, 0.01],
            [0.3, 0.15, 0.06],
            ((a - 0.4) / 0.6) ** 1.5 * low * smooth(1, 0.9, a),
          );
      }),
      1,
    ]);
    // Catchlights: a wide one on the lantern's side, a small one opposite.
    for (const [x, y, wide] of [
      [0.42, 0.5, 0.24],
      [-0.35, -0.3, 0.11],
    ] as const)
      gloss.push([
        ball(
          2 * m,
          3,
          E,
          v3(x, y, 0)
            .add(F)
            .setLength(er * 1.012),
          (_u, _v, _p, C) => rgb(C, [1, 0.96, 0.88]),
          1 - wide / PI,
        ),
        1,
      ]);
    const lid = F.clone()
      .multiplyScalar(cos(1.95))
      .addScaledVector(U, sin(1.95));
    eyes.push({ c: E, axis: v3().crossVectors(lid, F).normalize() });
    matte.push([
      ball(
        4 * m,
        m + 2,
        E,
        lid.multiplyScalar(er * 1.07),
        (_u, v, _p, C) =>
          rgb(C, CREAM, CREAM, 0, 0.5 + 0.34 * smooth(0, 0.2, v)),
        0.656,
      ),
      s < 0 ? 2 : 3,
    ]);
  }

  const lengthAt = (P: Vec) => {
    const { y, z } = P;
    if (eyes.some((eye) => P.distanceTo(eye.c) < er * 1.12)) return 0;
    if (P.distanceTo(beakRoot) < 0.042) return 0;
    let s = 1 + 1.3 * smooth(0.93, 1, y);
    if (z > 0 && y > 0.62 && y < 0.88) s *= 0.6;
    if (abs(y - 0.606) < 0.075 || P.distanceTo(bagC) < 0.1) s *= 0.2;
    if (y < 0.66 && abs(ray.copy(P).sub(strapC).dot(strapN)) < 0.028) s *= 0.2;
    return y < 0.04 ? s * 0.4 : s;
  };
  const fibres = round(5000 * 2.45 ** q),
    bend = q < 0.5 ? 1 : 2;
  matte.push(
    [skin, 1],
    [
      fur(skin, {
        count: fibres,
        length: 0.026,
        width: 0.0036,
        seed,
        droop: 0.3,
        spread: 0.4,
        segments: bend,
        scale: lengthAt,
      }),
      1,
    ],
  );

  // Flippers: one at rest, one raised to the lantern's pole, pale beneath.
  for (const [a, b, c, up, pale] of [
    [
      [-0.2, 0.52, 0],
      [-0.38, 0.43, -0.03],
      [-0.35, 0.21, -0.06],
      [-1, 0.2, 0.25],
      -1,
    ],
    [
      [0.2, 0.53, 0.01],
      [0.37, 0.52, 0.04],
      [0.415, 0.75, 0.112],
      [0.25, -0.2, 1],
      1,
    ],
  ] as const) {
    const wing = tube(
      round(14 + 6 * q),
      2 * m + 2,
      bezier(v3(...a), v3(...b), v3(...c)),
      (t, ang, o, C) => {
        const f = sqrt(max(0, 1 - t ** 3)) * (0.55 + 0.45 * smooth(0, 0.35, t));
        o.set(0.028 * f * cos(ang), 0.074 * f * sin(ang), 0);
        ink(C, t * 0.4, ang * 0.1, pale).lerp(
          rgb(new THREE.Color(), CREAM, CREAM, 0, 0.9),
          0.85 * smooth(-0.2, 0.6, cos(ang) * pale),
        );
      },
      v3(...up),
    );
    matte.push(
      [wing, 0],
      [
        fur(wing, {
          count: round(fibres / 14),
          length: 0.013,
          width: 0.003,
          seed: seed + (pale > 0 ? 2 : 3),
          droop: 0.2,
          segments: bend,
        }),
        0,
      ],
    );
  }

  // The beak: a hooked upper mandible over a shorter one with a warm stripe.
  for (const upper of [true, false]) {
    const tall: [number, number] = upper ? [0.022, 0.007] : [0.005, 0.015];
    satin.push([
      tube(
        round(10 + 4 * q),
        2 * m + 4,
        upper
          ? bezier(
              v3(0, 0.727, beakZ - 0.02),
              v3(0, 0.739, beakZ + 0.056),
              v3(0, 0.702, beakZ + 0.09),
            )
          : bezier(
              v3(0, 0.714, beakZ - 0.02),
              v3(0, 0.709, beakZ + 0.036),
              v3(0, 0.698, beakZ + 0.07),
            ),
        (t, a, o, C) => {
          const w = max(0, 1 - t ** 2.2) ** 0.6,
            lift = cos(a);
          o.set(
            w * lift * (lift > 0 ? tall[0] : tall[1]),
            w * sin(a) * (upper ? 0.035 : 0.028),
            0,
          );
          const nostril =
            upper && abs(t - 0.36) < 0.05 && abs(abs(a - PI) - PI + 1) < 0.2;
          if (upper)
            rgb(
              C,
              [0.05, 0.05, 0.065],
              [0.2, 0.2, 0.23],
              nostril ? -0.25 : smooth(0.5, 1, lift) * 0.6 + t * 0.4,
            );
          else
            rgb(
              C,
              [0.06, 0.055, 0.065],
              [0.85, 0.4, 0.26],
              smooth(0.8, 0.97, abs(sin(a))) * smooth(0.9, 0.5, t),
            );
        },
        turnY,
      ),
      1,
    ]);
  }

  // Feet: three knuckled toes to a claw each, over a webbed pad.
  for (const s of [-1, 1]) {
    const heel = v3(s * 0.095, 0.022, 0.03);
    for (const toe of [-1, 0, 1]) {
      const reach = around(toe * 0.5 + s * 0.2).multiplyScalar(0.125),
        tip = heel.clone().add(reach).setY(0.01),
        knee = heel.clone().addScaledVector(reach, 0.5).setY(0.036);
      satin.push([
        tube(
          round(8 + 3 * q),
          m + 2,
          bezier(heel, knee, tip),
          (t, a, o, C) => {
            const r =
              0.021 *
              (1 + 0.13 * sin(t * 17)) *
              sqrt(max(0, min(1, t * 9, (1 - t) * 3.2)));
            o.set(r * cos(a) * 0.8, r * sin(a), 0);
            rgb(
              C,
              [0.085, 0.078, 0.085],
              [0.02, 0.018, 0.02],
              smooth(0.78, 0.88, t),
              0.8 + 0.4 * nz(t * 9, a, toe + s),
            );
          },
          turnY,
        ),
        0,
      ]);
    }
    satin.push([
      ball(
        3 * m,
        m,
        v3(s * 0.1, 0.013, 0.09),
        v3(0, 0.012, 0),
        (_u, _v, P, C) =>
          rgb(
            C,
            [0.1, 0.09, 0.095],
            INK,
            0,
            0.7 + 0.5 * nz(P.x * 40, 0, P.z * 40),
          ),
        0,
        v3(0.062, 0, 0),
        v3(0, 0, 0.07),
      ),
      0,
    ]);
  }

  // The scarf: ropes of two strands wound about each other, side by side and
  // wound opposite ways, as a knit's columns are.
  const scarf: Part[] = [],
    ropes = 4,
    gap = 0.032,
    rs = 0.0125;
  type Lay = (t: number, P: Vec, N: Vec, B: Vec) => void;
  const P0 = v3(),
    N0 = v3(),
    B0 = v3();
  const rope = (lay: Lay, long: number, way: number, open: boolean) => {
    const turns = max(1, round(long / 0.1)),
      shift = rnd() * TAU;
    for (const strand of [0, 1]) {
      const wind = (t: number, into: Vec) => {
        lay(t, P0, N0, B0);
        const a = way * TAU * turns * t + strand * PI + shift;
        return into.copy(N0).multiplyScalar(cos(a)).addScaledVector(B0, sin(a));
      };
      scarf.push(
        tube(
          turns * round(8 + 4 * q),
          m,
          (t, P) =>
            wind(t, P)
              .multiplyScalar(rs * 0.92)
              .add(P0),
          (t, a, o, C) => {
            const r = rs * (open ? sqrt(min(1, t * 40, (1 - t) * 40)) : 1);
            o.set(r * cos(a), r * sin(a), 0);
            rgb(
              C,
              WOOL,
              [0.8, 0.1, 0.07],
              nz(t * turns * 9, a, strand + shift),
              0.45 + 0.55 * smooth(-0.9, 0.5, cos(a)),
            );
          },
          (t, N) => void wind(t, N),
        ),
      );
    }
  };
  const necks = Array.from({ length: ropes }, (_, j) => 0.558 + gap * j);
  necks.forEach((y, j) =>
    rope(
      (t, P, N, B) => {
        around(t * TAU, N);
        const widest = max(...necks.map((other) => hit(other, N)));
        P.copy(N)
          .multiplyScalar(
            mix(hit(y, N), widest, 0.6) +
              0.022 +
              0.012 * sin((PI * (j + 0.5)) / ropes),
          )
          .setY(y);
        B.set(0, 1, 0);
      },
      1.4,
      j % 2 ? 1 : -1,
      false,
    ),
  );
  // Two ends: one folded over the wrap, one from under it.
  for (const [from, top, long, slant, over] of [
    [-0.42, 0.672, 0.34, 0.02, 0.078],
    [-0.74, 0.58, 0.21, -0.22, 0],
  ] as const)
    for (let j = 0; j < ropes; j++) {
      const lay: Lay = (t, P, N, B) => {
        const y = top - long * t,
          mid = from + slant * t;
        around(mid + ((j - 1.5) * gap) / hit(y, around(mid, N)), N);
        P.copy(N)
          .multiplyScalar(
            hit(y, N) +
              0.026 +
              over * smooth(0.49, 0.56, y) * smooth(0.675, 0.635, y),
          )
          .setY(y);
        B.set(N.z, 0, -N.x);
      };
      rope(lay, long, j % 2 ? 1 : -1, true);
      // A fringe of loose yarns at each rope's end.
      const end = v3(),
        out = v3(),
        across = v3();
      lay(1, end, out, across);
      for (let k = 0; k < 4; k++) {
        const start = end
            .clone()
            .addScaledVector(across, (rnd() - 0.5) * 0.026)
            .addScaledVector(out, (rnd() - 0.5) * 0.012),
          drop = start
            .clone()
            .addScaledVector(across, (rnd() - 0.5) * 0.034)
            .addScaledVector(out, rnd() * 0.014)
            .setY(start.y - 0.04 - 0.022 * rnd()),
          sag = start
            .clone()
            .lerp(drop, 0.5)
            .addScaledVector(out, 0.012 * rnd());
        start.y += 0.012;
        scarf.push(
          tube(5 + round(q), 4, bezier(start, sag, drop), (t, a, o, C) => {
            const r = 0.005 * sqrt(max(0, 1 - t ** 3));
            o.set(r * cos(a), r * sin(a), 0);
            rgb(C, WOOL, [0.8, 0.1, 0.07], 0.3 + 0.5 * t);
          }),
        );
      }
    }
  const wool = join(scarf);
  matte.push(
    [wool, 1],
    [
      fur(wool, {
        count: round(4000 * 2 ** q),
        length: 0.006,
        width: 0.0009,
        seed: seed + 1,
        droop: 0.3,
        spread: 0.9,
        segments: 1,
      }),
      1,
    ],
  );

  // The satchel: a soft box under a flap, stitched, on a stitched strap.
  const pouch = (r: V3, lift: number, clip: number, gain: number) =>
    grid(8 * m, 5 * m, true, (u, v, P, C) => {
      const lat = (v - 0.5) * PI;
      around(u * TAU, ray)
        .multiplyScalar(cos(lat))
        .setY(sin(lat));
      const far =
        (abs(ray.x / r[0]) ** 4.5 +
          abs(ray.y / r[1]) ** 4.5 +
          abs(ray.z / r[2]) ** 4.5) **
        (-1 / 4.5);
      ray.multiplyScalar(far);
      const worn = abs(ray.x / r[0]) + abs(ray.y / r[1]) + abs(ray.z / r[2]);
      P.copy(bagC)
        .addScaledVector(bagAcross, ray.x)
        .addScaledVector(bagUp, max(ray.y, clip) + lift)
        .addScaledVector(bagOut, ray.z);
      rgb(
        C,
        HIDE,
        [0.62, 0.38, 0.2],
        0.5 * nz(P.x * 16, P.y * 16, P.z * 16) + 0.5 * smooth(1.5, 2, worn),
        gain,
      );
    });
  const stitch = (a: Vec, b: Vec) =>
    satin.push([
      tube(
        2,
        4,
        (t, P) => P.lerpVectors(a, b, t),
        (t, a, o, C) => {
          const r = 0.0028 * sin(t * PI);
          o.set(r * cos(a), r * sin(a), 0);
          rgb(C, [0.85, 0.72, 0.5]);
        },
      ),
      1,
    ]);
  const flapR: V3 = [0.089, 0.068, 0.041];
  const onFlap = (x: number, y: number, lift = 0.002) => {
    const far =
      (abs(x / flapR[0]) ** 4.5 + abs(y / flapR[1]) ** 4.5 + 1) ** (-1 / 4.5);
    return bagC
      .clone()
      .addScaledVector(bagAcross, x * far)
      .addScaledVector(bagUp, y * far + 0.006)
      .addScaledVector(bagOut, flapR[2] * far + lift);
  };
  satin.push(
    [pouch([0.085, 0.068, 0.036], 0, -1, 1), 1],
    [pouch(flapR, 0.006, -0.012, 0.86), 1],
    [
      ball(
        2 * m,
        m,
        onFlap(0, -0.016, 0.003),
        v3(0, 0.026, 0),
        (_u, _v, _p, C) => rgb(C, HIDE, HIDE, 0, 0.7),
        0,
        bagAcross.clone().multiplyScalar(0.011),
        bagOut.clone().multiplyScalar(0.004),
      ),
      1,
    ],
  );
  for (let k = 0; k < 19; k++) {
    // Down one side of the flap, along its edge and up the other.
    const walk = (d: number) =>
      d < 0.05
        ? onFlap(-0.066, 0.054 - d)
        : d < 0.182
          ? onFlap(d - 0.116, 0.004)
          : onFlap(0.066, d - 0.178);
    stitch(walk(k * 0.0122 + 0.002), walk(k * 0.0122 + 0.0095));
  }
  gloss.push([
    tube(
      16,
      m,
      (t, P) => {
        const a = t * TAU,
          sq = (x: number) => Math.sign(x) * sqrt(abs(x));
        P.copy(onFlap(0.015 * sq(cos(a)), -0.004 + 0.012 * sq(sin(a)), 0.006));
      },
      (_t, a, o, C) => {
        o.set(0.003 * cos(a), 0.003 * sin(a), 0);
        rgb(C, [0.85, 0.58, 0.2]);
      },
    ),
    1,
  ]);
  satin.push([
    tube(
      round(40 * 1.5 ** q),
      2 * m,
      (t, P) => void strapAt(t, 0.008, P),
      (t, a, o, C) => {
        const flat = (x: number) => Math.sign(x) * abs(x) ** 0.4;
        o.set(0.0045 * flat(cos(a)), 0.02 * flat(sin(a)), 0);
        rgb(
          C,
          HIDE,
          [0.5, 0.28, 0.13],
          nz(t * 90, a, 3),
          0.62 + 0.3 * abs(cos(a)),
        );
      },
      (t, N) => void strapOut(t, N),
    ),
    1,
  ]);
  for (const edge of [-1, 1])
    for (let k = 0; k < 110; k++)
      stitch(
        strapAt(k / 110, 0.012, v3()).addScaledVector(strapN, edge * 0.014),
        strapAt((k + 0.6) / 110, 0.012, v3()).addScaledVector(
          strapN,
          edge * 0.014,
        ),
      );

  // The pole in the raised flipper, and the lantern that hangs from its tip.
  const pole = bezier(
    v3(0.36, 0.5, 0.125),
    v3(0.41, 1.18, 0.105),
    v3(0.6, 1.1, 0.09),
  );
  const wood = (C: THREE.Color, grain: number) =>
    rgb(C, [0.2, 0.1, 0.045], [0.38, 0.22, 0.1], grain);
  satin.push([
    tube(
      30,
      m + 2,
      (t, P) => void pole(t, P),
      (t, a, o, C) => {
        const r = (0.013 - 0.004 * t) * sqrt(min(1, t * 30, (1 - t) * 30));
        o.set(r * cos(a), r * sin(a), 0);
        wood(C, nz(a * 2, t * 40, 1));
      },
    ),
    0,
  ]);
  const wire =
    (r: number) => (_t: number, a: number, o: Vec, C: THREE.Color) => {
      o.set(r * cos(a), r * sin(a), 0);
      rgb(C, [0.05, 0.045, 0.04]);
    };
  frame.push(
    tube(2, 4, (t, P) => P.set(0, -0.042 * t, 0), wire(0.003)),
    tube(
      3 * m,
      4,
      (t, P) => P.set(0.05 * cos(t * PI), -0.092 + 0.05 * sin(t * PI), 0),
      wire(0.0028),
    ),
  );
  for (const [y, r] of [
    [-0.092, 0.059],
    [-0.276, 0.059],
  ] as const)
    frame.push(
      ball(
        6 * m,
        m,
        v3(0, y, 0),
        v3(0, 0.013, 0),
        (u, v, _p, C) => wood(C, nz(u * 40, v * 3, y)),
        0,
        v3(r, 0, 0),
        v3(0, 0, r),
      ),
    );
  // Pleated paper over a dozen hoops.
  const shade = grid(8 * m, 12 * round(4 + 2 * q), true, (u, v, P, C) => {
    const pleat = cos(TAU * 12 * v);
    const r =
      (0.046 + 0.04 * sqrt(1 - 0.92 * (2 * v - 1) ** 2)) * (1 + 0.03 * pleat) +
      0.004 * (nz(u * 40, v * 70, 5) - 0.5);
    around(u * TAU, P)
      .multiplyScalar(r)
      .setY(mix(-0.274, -0.094, v));
    rgb(
      C,
      [0.98, 0.8, 0.52],
      [0.98, 0.8, 0.52],
      0,
      0.72 + 0.14 * pleat + 0.14 * nz(u * 9, v * 5, 9),
    );
  });

  const materials = {
    matte: new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.92,
      sheen: 0.7,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color(0.7, 0.72, 0.78),
    }),
    satin: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.5,
    }),
    gloss: new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.06,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
    }),
    paper: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
    }),
  };
  if (glow) {
    // Brightest by the flame, dimmer and redder toward the caps.
    const texels = new Uint8Array(64);
    for (let k = 0; k < 16; k++) {
      const g = exp(-(((k / 15 - 0.4) / 0.33) ** 2)),
        lit = 255 * (0.3 + 0.7 * g);
      texels.set(
        [lit, lit * (0.5 + 0.22 * g), lit * (0.12 + 0.2 * g), 255],
        k * 4,
      );
    }
    const map = new THREE.DataTexture(texels, 1, 16);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    materials.paper.emissive.setRGB(1, 1, 1);
    materials.paper.emissiveMap = map;
    materials.paper.emissiveIntensity = 1.5 * glow;
  }
  const root = new THREE.Group(),
    lamp = new THREE.Group();
  root.name = "penguin";
  lamp.name = "lantern";
  pole(0.98, lamp.position).y -= 0.009;
  const poses: ((look: number, breath: number, blink: number) => void)[] = [];
  const add = (
    to: THREE.Group,
    name: string,
    material: THREE.Material,
    parts: Part[],
    slots?: Slot[],
  ) => {
    const geometry = geometryOf(
      join(
        parts,
        parts.some((part) => part === shade),
      ),
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    to.add(mesh);
    if (!animated || !slots) return;
    if (geometry.boundingSphere) geometry.boundingSphere.radius += 0.05;
    const rig = new Uint8Array(geometry.getAttribute("position").count);
    let at = 0;
    for (const [part, mode] of slots)
      rig.fill(mode, at, (at += part.p.length / 3));
    poses.push(poser(geometry, rig, eyes));
  };
  for (const [name, slots] of [
    ["down", matte],
    ["leather", satin],
    ["gloss", gloss],
  ] as const)
    add(
      root,
      "penguin-" + name,
      materials[
        name === "down" ? "matte" : name === "leather" ? "satin" : "gloss"
      ],
      slots.map(([part]) => part),
      slots,
    );
  add(lamp, "lantern-frame", materials.satin, frame);
  add(lamp, "lantern-shade", materials.paper, [shade]);
  root.add(lamp);
  return { root, lamp, poses };
}

/** Stands a mesh's moving vertices: a blink, a breath, then the head's turn,
 *  eased in through the neck so the one skin bends and nothing parts. */
function poser(
  geometry: THREE.BufferGeometry,
  rig: Uint8Array,
  eyes: { c: Vec; axis: Vec }[],
) {
  const P = geometry.getAttribute("position") as THREE.BufferAttribute,
    N = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const rest = P.clone(),
    restN = N.clone();
  // Per moving vertex: how far its chest swells, it rises and its head turns.
  const ids: number[] = [],
    lids: [vertex: number, eye: { c: Vec; axis: Vec }][] = [],
    weights: number[] = [];
  rig.forEach((mode, k) => {
    const eye = eyes[mode - 2],
      y = rest.getY(k);
    if (eye) lids.push([k, eye]);
    else if (mode) {
      ids.push(k);
      weights.push(
        exp(-(((y - 0.42) / 0.17) ** 2)),
        smooth(0.25, 0.55, y),
        smooth(0.56, 0.68, y),
      );
    }
  });
  const moving = new THREE.Uint32BufferAttribute(ids, 1),
    weight = new THREE.Float32BufferAttribute(weights, 3);
  const turn = new THREE.Matrix4(),
    euler = new THREE.Euler(),
    a = v3(),
    b = v3();
  return (look: number, breath: number, blink: number) => {
    const e = turn.makeRotationFromEuler(
      euler.set(-0.14 * look, 0.36 * look, -0.07 * look),
    ).elements;
    for (let m = 0; m < moving.count; m++) {
      const k = moving.getX(m),
        chest = weight.getX(m) * breath,
        w = weight.getZ(m);
      let x = rest.getX(k) * (1 + 0.012 * chest),
        y = rest.getY(k) + 0.004 * breath * weight.getY(m),
        z = rest.getZ(k) * (1 + 0.016 * chest);
      if (w) {
        // Blended as a skin is between two bones: the neck bends, unbroken.
        const dy = y - 0.6,
          nx = restN.getX(k),
          ny = restN.getY(k),
          nz = restN.getZ(k);
        const tx = e[0] * x + e[4] * dy + e[8] * z,
          ty = e[1] * x + e[5] * dy + e[9] * z,
          tz = e[2] * x + e[6] * dy + e[10] * z;
        x += w * (tx - x);
        y += w * (ty - dy);
        z += w * (tz - z);
        N.setXYZ(
          k,
          nx + w * (e[0] * nx + e[4] * ny + e[8] * nz - nx),
          ny + w * (e[1] * nx + e[5] * ny + e[9] * nz - ny),
          nz + w * (e[2] * nx + e[6] * ny + e[10] * nz - nz),
        );
      }
      P.setXYZ(k, x, y, z);
    }
    for (const [k, eye] of lids) {
      a.fromBufferAttribute(rest, k)
        .sub(eye.c)
        .applyAxisAngle(eye.axis, blink * 1.95)
        .add(eye.c);
      a.y += 0.004 * breath - 0.6;
      a.applyMatrix4(turn).y += 0.6;
      b.fromBufferAttribute(restN, k)
        .applyAxisAngle(eye.axis, blink * 1.95)
        .applyMatrix4(turn);
      P.setXYZ(k, a.x, a.y, a.z);
      N.setXYZ(k, b.x, b.y, b.z);
    }
    P.needsUpdate = N.needsUpdate = true;
  };
}

const sizes = new Map([
  ["position", 3],
  ["height", 1],
  ["seed", 1],
  ["yaw", 1],
  ["detail", 1],
  ["lantern", 1],
  ["duration", 1],
]);

export function penguin(
  fields: SceneField[],
  read: (name: string, value: Expression, most: number) => number[],
): { object: THREE.Group; effect: PoseEffect | undefined } {
  const values = new Map<string, number[]>();
  for (const { name, value } of fields) {
    const size = sizes.get(name);
    if (!size) throw Error("penguin unknown field " + name);
    if (values.has(name)) throw Error("penguin duplicate " + name);
    const v = read(name, value, size);
    if (
      v.length !== size ||
      v.some((x) => !Number.isFinite(x) || abs(x) > 10000)
    )
      throw Error("penguin invalid " + name);
    values.set(name, v);
  }
  const scalar = (name: string, d: number) => values.get(name)?.[0] ?? d;
  const height = scalar("height", 2),
    seed = scalar("seed", 37),
    detail = scalar("detail", 1),
    glow = scalar("lantern", 1),
    duration = values.get("duration")?.[0];
  if (!Number.isInteger(seed)) throw Error("penguin seed must be an integer");
  if (
    height <= 0 ||
    height > 100 ||
    detail < 0 ||
    detail > 2 ||
    glow < 0 ||
    glow > 1 ||
    (duration !== undefined && (duration <= 0 || duration > 300))
  )
    throw Error("penguin values out of range");
  const { root, lamp, poses } = build(detail, seed, glow, !!duration);
  const [x = 0, y = 0, z = 0] = values.get("position") ?? [];
  root.position.set(x, y, z);
  root.rotation.y = scalar("yaw", 0) * PI;
  root.scale.setScalar(height);
  if (glow) {
    // Scaled so the near cheek is lit alike at any height: as by a sun of 2.
    const light = new THREE.PointLight(
      new THREE.Color(1, 0.62, 0.3),
      0.5 * glow * height * height,
      8 * height,
      2,
    );
    light.name = "lantern-light";
    light.position.y = -0.185;
    lamp.add(light);
  }
  if (!duration) return { object: root, effect: undefined };
  // Whole breaths, blinks and swings to a loop, so it goes round unseen. The
  // lantern swings at a pendulum's rate for its length.
  const rnd = random(seed + 7),
    cycles = (period: number) => max(1, round(duration / period)),
    breaths = cycles(3.4),
    swings = cycles(TAU * sqrt((0.19 * height) / 9.81)),
    blinks: number[] = [];
  for (let k = 0, all = cycles(3.1); k < all; k++)
    blinks.push(((k + 0.3 + 0.4 * rnd()) * duration) / all);
  const effect: PoseEffect = {
    end: duration,
    seek(time) {
      const t = ((time % duration) + duration) % duration,
        phase = t / duration;
      let blink = 0;
      for (const at of blinks)
        blink = max(blink, t < at ? 1 - (at - t) / 0.07 : 1 - (t - at) / 0.13);
      const look = smooth(0.18, 0.36, phase) * smooth(0.86, 0.66, phase),
        swing = TAU * swings * phase,
        reach = 1 + 0.35 * sin(TAU * phase);
      for (const pose of poses)
        pose(look, 0.5 - 0.5 * cos(TAU * breaths * phase), smooth(0, 1, blink));
      lamp.rotation.set(
        0.03 * reach * sin(swing + 1.1),
        0,
        0.06 * reach * sin(swing),
      );
    },
  };
  effect.seek(0, duration);
  return { object: root, effect };
}
