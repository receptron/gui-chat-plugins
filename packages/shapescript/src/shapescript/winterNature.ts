// Winter scenery for an alpine village: `snowpine` (snow-laden firs) and
// `ridge` (a connected alpine ridge). See WINTER-NATURE.md for the fields.
//
// Both are built once from a seed, with no textures and no animation: vertex
// colours and real geometry under the scene's own lights. Each kind is at
// most two meshes (one per material), whatever its `count`, and its vertices
// are bounded by its `detail` (`SNOWPINE_LIMITS`, `RIDGE_CELLS`). Nothing
// here touches the DOM.

import * as THREE from "three";
import type { SceneField, Expression } from "./types";

type Read = (name: string, value: Expression, most: number) => number[];
type Vec = THREE.Vector3;
const V = THREE.Vector3;
const TAU = Math.PI * 2;
const UP = new V(0, 1, 0);

/** Per `detail` 0, 1, 2: the most trees a `snowpine` takes, and the most
 *  vertices one of its trees has. */
export const SNOWPINE_LIMITS = [
  { count: 120, vertices: 10000 },
  { count: 16, vertices: 92000 },
  { count: 4, vertices: 370000 },
] as const;
/** Per `detail` 0, 1, 2: how many grid cells a `ridge` has. Its vertices are
 *  under 2.2 times that. */
export const RIDGE_CELLS = [6000, 20000, 52000] as const;

const clamp = (x: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** A smooth step from `a` to `b`, which may be the lower of the two. */
function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function parse(
  kind: string,
  fields: SceneField[],
  read: Read,
  sizes: Record<string, number>,
) {
  const values = new Map<string, number[]>();
  for (const { name, value } of fields) {
    const n = Object.hasOwn(sizes, name) ? (sizes[name] ?? 0) : 0;
    if (!n) throw Error(`${kind} unknown field ${name}`);
    if (values.has(name)) throw Error(`${kind} duplicate ${name}`);
    const v = read(name, value, n);
    if (
      v.length !== n ||
      v.some((x) => !Number.isFinite(x) || Math.abs(x) > 10000)
    )
      throw Error(`${kind} invalid ${name}`);
    values.set(name, v);
  }
  const one = (name: string, fallback: number) =>
    values.get(name)?.[0] ?? fallback;
  const seed = one("seed", 37),
    level = one("detail", 1),
    snow = one("snow", 0.7);
  if (!Number.isInteger(seed)) throw Error(`${kind} seed must be an integer`);
  const detail = ([0, 1, 2] as const).find((d) => d === level);
  if (detail === undefined) throw Error(`${kind} detail must be 0, 1 or 2`);
  if (snow < 0 || snow > 1) throw Error(`${kind} snow ranges from 0 to 1`);
  return { values, one, seed, detail, snow };
}

/** Integer hashes only: the same seed gives the same bits on every machine. */
function random(seed: number) {
  let s = (Math.imul(seed | 0, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lattice(x: number, y: number, seed: number) {
  let h = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ seed;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 8) / 16777216;
}

function noise(x: number, y: number, seed: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = x - ix,
    fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx),
    uy = fy * fy * (3 - 2 * fy);
  return mix(
    mix(lattice(ix, iy, seed), lattice(ix + 1, iy, seed), ux),
    mix(lattice(ix, iy + 1, seed), lattice(ix + 1, iy + 1, seed), ux),
    uy,
  );
}

/** 0 to 1. `ridged` folds each octave into sharp creases. */
function fbm(x: number, y: number, seed: number, octaves: number, ridged = 0) {
  let sum = 0,
    weight = 0.5,
    total = 0;
  for (let o = 0; o < octaves; o++) {
    let n = noise(x, y, seed + o * 131);
    if (ridged) n = (1 - Math.abs(2 * n - 1)) ** 2;
    sum += weight * n;
    total += weight;
    weight /= 2;
    x = x * 2.03 + 17.1;
    y = y * 2.03 - 9.3;
  }
  return sum / total;
}

/** Vertices and triangles gathered for one material. */
class Soup {
  readonly points: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  get count() {
    return this.points.length / 3;
  }
  vertex(p: Vec, n: Vec, c: THREE.Color, k = 1) {
    this.points.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.colors.push(c.r * k, c.g * k, c.b * k);
    return this.points.length / 3 - 1;
  }
  /** Wound to face the way its vertices' normals do: a double-sided
   *  material lights a face by its winding. */
  tri(a: number, b: number, c: number) {
    const P = this.points,
      N = this.normals;
    const d = (i: number, j: number, k: number) =>
      (P[i * 3 + k] ?? 0) - (P[j * 3 + k] ?? 0);
    const n = (k: number) =>
      (N[a * 3 + k] ?? 0) + (N[b * 3 + k] ?? 0) + (N[c * 3 + k] ?? 0);
    const facing =
      (d(b, a, 1) * d(c, a, 2) - d(b, a, 2) * d(c, a, 1)) * n(0) +
      (d(b, a, 2) * d(c, a, 0) - d(b, a, 0) * d(c, a, 2)) * n(1) +
      (d(b, a, 0) * d(c, a, 1) - d(b, a, 1) * d(c, a, 0)) * n(2);
    if (facing < 0) this.indices.push(a, c, b);
    else this.indices.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }
  /** A tapered tube along `path`, lit round. */
  tube(
    path: Vec[],
    radius: (i: number) => number,
    around: number,
    c: THREE.Color,
    rand: () => number,
  ) {
    let last = -1;
    path.forEach((p, i) => {
      const t = (path[i + 1] ?? p)
        .clone()
        .sub(path[i - 1] ?? p)
        .normalize();
      const a = new V()
        .crossVectors(t, Math.abs(t.y) < 0.9 ? UP : new V(1, 0, 0))
        .normalize();
      const b = new V().crossVectors(t, a);
      const first = this.count;
      for (let k = 0; k < around; k++) {
        const n = a
          .clone()
          .multiplyScalar(Math.cos((k * TAU) / around))
          .addScaledVector(b, Math.sin((k * TAU) / around));
        this.vertex(
          p.clone().addScaledVector(n, radius(i)),
          n,
          c,
          0.65 + 0.7 * rand(),
        );
      }
      if (last >= 0)
        for (let k = 0; k < around; k++) {
          const j = (k + 1) % around;
          this.quad(last + k, last + j, first + j, first + k);
        }
      last = first;
    });
  }
  mesh(name: string, roughness: number, own: boolean) {
    const geometry = new THREE.BufferGeometry();
    const set = (key: string, data: number[]) =>
      geometry.setAttribute(key, new THREE.Float32BufferAttribute(data, 3));
    set("position", this.points);
    set("color", this.colors);
    geometry.setIndex(this.indices);
    if (own) geometry.computeVertexNormals();
    else set("normal", this.normals);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        roughness,
      }),
    );
    mesh.name = name;
    return mesh;
  }
}

// Linear colours: vertex colours are read as they are.
const tone = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const BARK = tone(0.06, 0.045, 0.035),
  TWIG = tone(0.04, 0.028, 0.02),
  DEEP = tone(0.008, 0.022, 0.016),
  NEEDLE = tone(0.022, 0.066, 0.04),
  SHOOT = tone(0.055, 0.125, 0.06),
  RIME = tone(0.62, 0.7, 0.76),
  SNOW = tone(0.9, 0.92, 0.96),
  SHADE = tone(0.46, 0.57, 0.78),
  SLATE = tone(0.04, 0.043, 0.052),
  STONE = tone(0.135, 0.118, 0.102),
  OCHRE = tone(0.17, 0.11, 0.055);

/** What a tree is made of, per `detail`: whorls of boughs up the trunk,
 *  boughs a whorl, spans along a bough, twigs a side, needle stations a
 *  twig, sides of the trunk, spans across a bough's snow, a needle's length
 *  (of the height) and width (of its length), and whether needles also stand
 *  up from the twig and snow sits on single twigs. */
const PINE = [
  {
    whorls: 8,
    boughs: 4,
    spine: 3,
    twigs: 4,
    needles: 2,
    around: 5,
    across: 2,
    long: 0.036,
    thin: 0.42,
    fine: 0,
  },
  {
    whorls: 12,
    boughs: 5,
    spine: 5,
    twigs: 7,
    needles: 6,
    around: 7,
    across: 4,
    long: 0.024,
    thin: 0.2,
    fine: 0.5,
  },
  {
    whorls: 17,
    boughs: 6,
    spine: 8,
    twigs: 9,
    needles: 9,
    around: 10,
    across: 6,
    long: 0.017,
    thin: 0.14,
    fine: 1,
  },
] as const;

/** One fir, its base at `origin`, into the dark soup and the snow's. */
function pine(
  dark: Soup,
  white: Soup,
  origin: Vec,
  h: number,
  snow: number,
  q: (typeof PINE)[number],
  rand: () => number,
  salt: number,
) {
  const hue = new THREE.Color();
  const first = dark.count,
    firstWhite = white.count;
  const r0 = h * 0.02 * (0.85 + 0.3 * rand());
  const leanTo = rand() * TAU,
    lean = h * 0.035 * rand(),
    wave = rand() * TAU;
  const axis = (t: number) => {
    const sway = h * 0.004 * Math.min(1, t * 4);
    return new V(
      Math.cos(leanTo) * lean * t * t + Math.sin(t * 5 + wave) * sway,
      h * t,
      Math.sin(leanTo) * lean * t * t + Math.cos(t * 4 + wave) * sway,
    ).add(origin);
  };
  const rings = q.whorls + 2;
  dark.tube(
    Array.from({ length: rings + 1 }, (_, i) => axis(i / rings)),
    (i) => {
      const t = i / rings;
      return r0 * ((1 - t) ** 0.85 + 0.5 * Math.exp(-t * 28)) + h * 0.0012;
    },
    q.around,
    BARK,
    rand,
  );

  /** A low mound of snow: an apex over a ring of six. */
  function clump(
    at: Vec,
    along: Vec,
    across: Vec,
    rise: Vec,
    sink: number,
    edge = SHADE,
  ) {
    const top = white.vertex(at.clone().add(rise), rise, SNOW);
    const rim: number[] = [];
    for (let k = 0; k < 6; k++)
      rim.push(
        white.vertex(
          at
            .clone()
            .addScaledVector(along, Math.cos((k * TAU) / 6))
            .addScaledVector(across, Math.sin((k * TAU) / 6))
            .addScaledVector(
              rise,
              -sink * (0.6 + 0.8 * lattice(k, white.count, salt)),
            ),
          rise,
          edge,
        ),
      );
    rim.forEach((v, k) => white.tri(top, v, rim[(k + 1) % 6] ?? v));
  }

  /** A twig from `P` along `d`, hanging, with its needles and maybe snow. */
  function twig(P: Vec, d: Vec, N: Vec, out: Vec, length: number, age: number) {
    const hang = length * (0.08 + 0.1 * rand() + 0.4 * snow * rand());
    const W = new V().crossVectors(d, N).normalize();
    const at = (u: number) =>
      P.clone()
        .addScaledVector(d, length * u)
        .addScaledVector(N, -hang * u * u);
    if (q.fine) {
      const half = h * 0.0014 + length * 0.012;
      const wood = [0, 0.5].map((u) => [
        dark.vertex(at(u).addScaledVector(W, -half * (1 - u)), N, TWIG),
        dark.vertex(at(u).addScaledVector(W, half * (1 - u)), N, TWIG),
      ]);
      const [[a = 0, b = 0] = [], [c = 0, e = 0] = []] = wood;
      dark.quad(a, b, e, c);
      dark.tri(c, e, dark.vertex(at(1), N, TWIG));
    }
    const tint = 0.75 + 0.5 * rand();
    function needle(base: Vec, to: Vec, flat: Vec, u: number) {
      const long = h * q.long * (0.7 + 0.5 * rand()) * (1 - 0.3 * u);
      const side = new V()
        .crossVectors(to, flat)
        .normalize()
        .multiplyScalar((long * q.thin) / 2);
      const normal = N.clone()
        .multiplyScalar(0.8)
        .addScaledVector(to, 0.35)
        .addScaledVector(out, 0.3)
        .normalize();
      const root = tint * (0.45 + 0.35 * age);
      const a = dark.vertex(base.clone().sub(side), normal, DEEP, root * 2);
      const b = dark.vertex(base.clone().add(side), normal, DEEP, root * 2);
      hue
        .copy(NEEDLE)
        .lerp(SHOOT, u * rand() * 0.9)
        .lerp(RIME, snow * 0.45 * rand() ** 2);
      const tip = base
        .clone()
        .addScaledVector(to, long)
        .addScaledVector(N, -long * 0.12);
      dark.tri(a, b, dark.vertex(tip, normal, hue, tint * (0.6 + 0.4 * age)));
    }
    const stations = clamp(
      Math.round((q.needles * length) / (0.07 * h)),
      2,
      q.needles,
    );
    for (let i = 0; i < stations; i++) {
      const u = (i + 0.3 + 0.5 * rand()) / stations;
      const base = at(u);
      const along = d
        .clone()
        .addScaledVector(N, (-2 * hang * u) / length)
        .normalize();
      for (const s of [-1, 1])
        needle(
          base,
          along
            .clone()
            .multiplyScalar(0.55)
            .addScaledVector(W, s * (0.7 + 0.3 * rand()))
            .addScaledVector(N, 0.15 + 0.35 * rand())
            .normalize(),
          N,
          u,
        );
      if (q.fine === 1)
        needle(
          base,
          along
            .clone()
            .multiplyScalar(0.6)
            .addScaledVector(N, 0.8)
            .addScaledVector(W, rand() - 0.5)
            .normalize(),
          W,
          u,
        );
    }
    needle(at(1), d, N, 1);
    const laden = rand() < snow * q.fine * 0.6;
    if (laden)
      clump(
        at(0.62).addScaledVector(N, h * q.long * 0.2),
        d.clone().multiplyScalar(length * 0.4),
        W.clone().multiplyScalar(length * 0.2 + h * 0.004),
        N.clone().multiplyScalar(length * 0.1 + h * 0.003 * snow),
        0.9,
      );
  }

  function bough(B: Vec, a: number, L: number, t: number, key: number) {
    const out = new V(Math.cos(a), 0, Math.sin(a)),
      aside = new V(-Math.sin(a), 0, Math.cos(a));
    const pitch = mix(-0.2, 0.85, t * t) - 0.22 * snow + (rand() - 0.5) * 0.2;
    const sag = L * (0.16 + 0.5 * snow) * (0.6 + 0.7 * rand()) * (1 - 0.55 * t);
    const bend = L * (rand() - 0.5) * 0.3,
      lift = L * 0.07 * rand();
    // The lowest boughs come to rest on the snow, not under the ground.
    const rest = origin.y + h * 0.09;
    const at = (s: number) => {
      const p = B.clone()
        .addScaledVector(out, L * Math.cos(pitch) * s * (1 - 0.12 * snow * s))
        .addScaledVector(
          UP,
          L * Math.sin(pitch) * s - sag * s * s + lift * smooth(0.7, 1, s) * s,
        )
        .addScaledVector(aside, bend * s * s);
      p.y = Math.max(p.y, Math.min(B.y, rest));
      return p;
    };
    const frame = (s: number) => {
      const T = at(Math.min(1, s + 0.02))
        .sub(at(Math.max(0, s - 0.02)))
        .normalize();
      const S = new V().crossVectors(T, UP).normalize();
      return { P: at(s), T, S, N: new V().crossVectors(S, T) };
    };
    /** How far the twigs reach to a side at `s` along the bough. */
    const spread = (s: number) =>
      L *
      0.4 *
      (0.2 + 0.8 * Math.sin(Math.PI * Math.min(1, 0.08 + s * 0.95)) ** 0.7);
    const droop = 0.12 + 0.3 * snow;

    const thick = h * 0.0045 + L * 0.012;
    dark.tube(
      Array.from({ length: q.spine + 1 }, (_, i) => at(i / q.spine)),
      (i) => thick * (1 - (0.85 * i) / q.spine),
      q.fine ? 4 : 3,
      BARK,
      rand,
    );
    // A dark underside, so the bough has mass and its snow a floor.
    let last: number[] = [];
    for (let i = 0; i <= q.spine; i++) {
      const { P, S, N } = frame(i / q.spine);
      const w = spread(i / q.spine) * 0.6 * (0.8 + 0.4 * rand());
      const row = [-1, 0, 1].map((v) =>
        dark.vertex(
          P.clone()
            .addScaledVector(S, v * w)
            .addScaledVector(N, -Math.abs(v) * w * droop),
          N,
          DEEP,
          0.5 + 0.6 * rand(),
        ),
      );
      if (last.length)
        for (let k = 0; k < 2; k++)
          dark.quad(
            last[k] ?? 0,
            last[k + 1] ?? 0,
            row[k + 1] ?? 0,
            row[k] ?? 0,
          );
      last = row;
    }
    const twigs = Math.max(
      3,
      Math.round(q.twigs * 2 * clamp(L / (0.2 * h), 0.4, 1)),
    );
    for (let k = 0; k < twigs; k++) {
      const s = 0.14 + (0.86 * (k + rand() * 0.6)) / twigs;
      const { P, T, S, N } = frame(s);
      const fan = 0.75 + (rand() - 0.5) * 0.4;
      const d = T.clone()
        .multiplyScalar(Math.cos(fan))
        .addScaledVector(S, (k % 2 ? 1 : -1) * Math.sin(fan))
        .addScaledVector(N, (rand() - 0.4) * 0.15)
        .normalize();
      twig(P, d, N, out, spread(s) * (0.7 + 0.5 * rand()), s);
    }
    const end = frame(0.86);
    twig(end.P, end.T, end.N, out, L * 0.22, 1);

    // Snow in clumps along the top: a domed strip that thins to nothing
    // where the seeded noise is low, and is not drawn there at all.
    const spans = q.spine * 2,
      clear = h * q.long * 0.25;
    const station = (i: number) => 0.06 + (0.94 * i) / spans;
    const lumps = Array.from(
      { length: spans + 1 },
      (_, i) =>
        smooth(
          0.75 - 0.8 * snow,
          1 - 0.8 * snow,
          noise(station(i) * 3.3 + key * 7.31, key * 1.7, salt),
        ) * Math.sqrt(Math.sin(Math.PI * clamp(station(i) * 0.97 + 0.015))),
    );
    const lumpAt = (i: number) => lumps[i] ?? 0;
    let before: number[] = [];
    for (let i = 0; i <= spans; i++) {
      const lump = lumpAt(i);
      const { P, S, N } = frame(station(i));
      const w =
        spread(station(i)) * 0.62 * (0.55 + 0.45 * snow) * (0.5 + 0.5 * lump);
      const deep =
        (h * 0.006 + L * 0.035) *
        (0.35 + 0.9 * snow) *
        lump *
        (0.7 + 0.6 * rand());
      const row: number[] = [];
      // A clump tapers in and out over the stations beside it.
      if (snow > 0 && Math.max(lumpAt(i - 1), lump, lumpAt(i + 1)) > 0.02)
        for (let j = 0; j <= q.across; j++) {
          const v = -1 + (2 * j) / q.across;
          const dome = (1 - v * v) ** 0.6;
          hue.copy(SHADE).lerp(SNOW, clamp(0.2 + 0.8 * Math.sqrt(dome) * lump));
          row.push(
            white.vertex(
              P.clone()
                .addScaledVector(S, v * w)
                .addScaledVector(N, clear + deep * dome - w * droop * v * v),
              N,
              hue,
            ),
          );
        }
      if (before.length && row.length)
        for (let j = 0; j < q.across; j++)
          white.quad(
            before[j] ?? 0,
            before[j + 1] ?? 0,
            row[j + 1] ?? 0,
            row[j] ?? 0,
          );
      before = row;
    }
  }

  let key = 0;
  for (let w = 0; w < q.whorls; w++) {
    const f = w / (q.whorls - 1);
    const t = 0.14 + 0.81 * f ** 0.9 + (rand() - 0.5) * 0.03;
    const n = Math.max(3, Math.round(q.boughs * (1 - 0.35 * f) + rand() * 1.6));
    const turn = rand() * TAU;
    // Shorter boughs between the whorls keep the crown from being a stack
    // of plates with daylight between them.
    const between = w < q.whorls - 1 ? 1 + Math.round(q.fine * 2) : 0;
    for (let b = 0; b < n + between; b++) {
      const minor = b >= n;
      const gap = rand() < 0.1 && f < 0.8;
      const a = minor
        ? rand() * TAU
        : turn + ((b + (rand() - 0.5) * 0.7) * TAU) / n;
      const y = minor
        ? t + (0.81 / (q.whorls - 1)) * (0.3 + 0.4 * rand())
        : t + (rand() - 0.5) * 0.02;
      const reach = (1 - y) ** 0.72 * (0.5 + 0.5 * Math.min(1, y / 0.3));
      const L =
        h * 0.25 * reach * (0.7 + 0.5 * rand()) * (minor ? 0.6 : 1) + h * 0.02;
      // A missing bough here and there breaks the outline.
      if (!gap) bough(axis(y), a, L, y, ++key);
    }
  }
  for (const soup of [dark, white])
    for (
      let i = (soup === dark ? first : firstWhite) * 3 + 1;
      i < soup.points.length;
      i += 3
    )
      soup.points[i] = Math.max(soup.points[i] ?? 0, origin.y);
  // The leader, and what settles on it and round the foot.
  const tip = axis(1);
  const X = new V(1, 0, 0),
    Z = new V(0, 0, 1);
  twig(axis(0.9), tip.clone().sub(axis(0.9)).normalize(), Z, X, h * 0.1, 1);
  if (snow > 0) {
    const r = h * 0.012 * (0.5 + snow);
    clump(
      tip,
      X.clone().multiplyScalar(r),
      Z.clone().multiplyScalar(r),
      new V(0, r * 1.5, 0),
      0.8,
    );
    const R = h * 0.1 * (0.6 + 0.8 * snow);
    clump(
      origin,
      X.clone().multiplyScalar(R * (0.8 + 0.4 * rand())),
      Z.clone().multiplyScalar(R * (0.8 + 0.4 * rand())),
      new V(0, h * 0.03 * snow, 0),
      0.15,
      SNOW,
    );
  }
}

/** Snow-laden firs: `position` (the base's centre), `height`, `seed`,
 *  `snow`, `count`, `size` (the X and Z a stand is scattered over) and
 *  `detail`. */
export function snowpine(fields: SceneField[], read: Read) {
  const { values, one, seed, detail, snow } = parse("snowpine", fields, read, {
    position: 3,
    height: 1,
    seed: 1,
    snow: 1,
    count: 1,
    size: 2,
    detail: 1,
  });
  const height = one("height", 6),
    count = one("count", 1);
  const [sx = 8, sz = 8] = values.get("size") ?? [];
  const limit = SNOWPINE_LIMITS[detail];
  if (!Number.isInteger(count) || count < 1 || count > limit.count)
    throw Error(
      `snowpine count ranges from 1 to ${limit.count} at detail ${detail}`,
    );
  if (Math.min(height, sx, sz) <= 0 || height > 200)
    throw Error("snowpine values out of range");
  const rand = random(seed);
  const dark = new Soup(),
    white = new Soup();
  // Each tree goes where the best of a few seeded tries is farthest from
  // the others. One tree stands at `position` itself.
  const spots: Vec[] = [];
  for (let i = 0; i < count; i++) {
    let best = new V(),
      room = -1;
    for (let k = 0; k < (count > 1 ? 6 : 0); k++) {
      const p = new V((rand() - 0.5) * sx, 0, (rand() - 0.5) * sz);
      const near = Math.min(...spots.map((s) => s.distanceToSquared(p)), 1e9);
      if (near > room) [best, room] = [p, near];
    }
    spots.push(best);
    pine(
      dark,
      white,
      best,
      height * (i ? 0.62 + 0.38 * rand() : 1),
      snow,
      PINE[detail],
      rand,
      seed + i,
    );
  }
  const object = new THREE.Group();
  object.name = "snowpine";
  object.add(dark.mesh("needles", 0.88, false));
  if (white.count) object.add(white.mesh("snow", 0.72, true));
  object.position.fromArray(values.get("position") ?? [0, 0, 0]);
  return { object, effect: undefined };
}

/** A connected alpine ridge along X: `position` (the base's centre), `size`
 *  (X and Z), `height`, `seed`, `snow` and `detail`. */
export function ridge(fields: SceneField[], read: Read) {
  const { values, one, seed, detail, snow } = parse("ridge", fields, read, {
    position: 3,
    size: 2,
    height: 1,
    seed: 1,
    snow: 1,
    detail: 1,
  });
  const [sx = 80, sz = 30] = values.get("size") ?? [];
  const height = one("height", 22);
  if (Math.min(sx, sz, height) <= 0 || Math.max(sx / sz, sz / sx) > 40)
    throw Error("ridge values out of range");
  const cells = RIDGE_CELLS[detail];
  const nx = clamp(Math.round(Math.sqrt((cells * sx) / sz)), 16, cells / 16);
  const nz = Math.floor(cells / nx);
  const rand = random(seed),
    ns = Math.imul(seed, 7919);
  const W = sz / 2;

  // The crest wanders and rises to peaks, never down to the ground between
  // them; spurs leave it to either side, with hollows between.
  const crestZ = (x: number) =>
    W * 0.3 * (fbm((x / W) * 0.35 + 3.1, 0.5, ns, 2) * 2 - 1);
  const crestH = (x: number) =>
    (0.5 + 0.5 * smooth(0.3, 0.75, fbm((x / W) * 0.55, 7.7, ns + 1, 3))) *
    (0.35 + 0.65 * smooth(0, 0.2, 0.5 - Math.abs(x) / sx));
  /** A flank: steep under the edge, easing to the foot. */
  const flank = (q: number) => (q >= 1 ? 0 : (1 - q) * (0.4 + 0.6 * (1 - q)));
  const spurCount = clamp(Math.round((sx / W) * 1.1), 3, 12);
  const spurs = Array.from({ length: spurCount }, (_, k) => {
    const x = sx * ((k + 0.2 + 0.6 * rand()) / spurCount - 0.5);
    const side = (k % 2 ? 1 : -1) * (rand() < 0.25 ? -1 : 1);
    const turn = (rand() - 0.5) * 0.9,
      length = W * (0.75 + 0.3 * rand());
    return {
      x,
      z: crestZ(x),
      dx: Math.sin(turn) * length,
      dz: side * Math.cos(turn) * length,
      length,
      top: crestH(x) * (0.7 + 0.25 * rand()),
    };
  });
  function rock(x: number, z: number) {
    let m = crestH(x) * flank(Math.abs(z - crestZ(x)) / (W * 0.92));
    for (const s of spurs) {
      const t = clamp(
        ((x - s.x) * s.dx + (z - s.z) * s.dz) / (s.length * s.length),
      );
      const far = Math.hypot(x - s.x - s.dx * t, z - s.z - s.dz * t);
      const b =
        s.top * (1 - 0.8 * t) * flank(far / (W * 0.42 * (1 - 0.35 * t)));
      const k = clamp(0.5 + (0.5 * (m - b)) / 0.08);
      m = mix(b, m, k) + 0.08 * k * (1 - k);
    }
    const u = x / W,
      v = z / W;
    const wx = u + 0.3 * (fbm(u * 0.9, v * 0.9, ns + 2, 3) - 0.5),
      wz = v + 0.3 * (fbm(u * 0.9, v * 0.9, ns + 3, 3) - 0.5);
    let y =
      m * (0.55 + 0.75 * fbm(wx * 1.3, wz * 1.3, ns + 4, 5, 1)) +
      m * 0.16 * (fbm(u * 6, v * 6, ns + 5, 3) - 0.5);
    // Crags: where the mask is high the slope breaks into cliff bands and
    // ledges along warped strata.
    const crag =
      smooth(0.4, 0.62, fbm(u * 0.8 + 40, v * 0.8, ns + 6, 2)) *
      smooth(0.1, 0.3, y);
    const band = y * 9 + (fbm(u * 1.7, v * 1.7, ns + 7, 2) - 0.5) * 2.2;
    const step = Math.floor(band) + smooth(0.3, 0.7, band - Math.floor(band));
    y += (crag * 0.9 * (step - band)) / 9;
    return (
      Math.max(0, y) *
      smooth(0, 0.08, 0.5 - Math.abs(x) / sx) *
      smooth(0, 0.1, 0.5 - Math.abs(z) / sz)
    );
  }

  const across = nx + 1,
    total = across * (nz + 1);
  const id = (i: number, j: number) =>
    clamp(j, 0, nz) * across + clamp(i, 0, nx);
  const xs = new Float32Array(total),
    zs = new Float32Array(total);
  let ys = new Float32Array(total);
  const get = (a: Float32Array, i: number, j: number) => a[id(i, j)] ?? 0;
  const each = (visit: (i: number, j: number, n: number) => void) => {
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) visit(i, j, id(i, j));
  };
  const cross = (a: Float32Array, i: number, j: number) =>
    get(a, i - 1, j) + get(a, i + 1, j) + get(a, i, j - 1) + get(a, i, j + 1);
  const scale = (to: number) => {
    const top = ys.reduce((a, b) => Math.max(a, b), 1e-9);
    ys = ys.map((y) => (y * to) / top);
  };
  each((i, j, n) => {
    // Off the grid's lines a little, so no crag follows them: by under a
    // fifth of a cell, which cannot turn a face over.
    const inside = i > 0 && i < nx && j > 0 && j < nz ? 0.4 : 0;
    xs[n] = sx * ((i + inside * (lattice(i, j, ns + 8) - 0.5)) / nx - 0.5);
    zs[n] = sz * ((j + inside * (lattice(j, i, ns + 9) - 0.5)) / nz - 0.5);
    ys[n] = rock(xs[n] ?? 0, zs[n] ?? 0);
  });
  scale(height);

  // Snow lies where the rock is gentle enough for it, sooner in hollows
  // than on edges, and rounds what it lies on.
  const dx = sx / nx,
    dz = sz / nz,
    cell = (dx + dz) / 2;
  const hollow = (a: Float32Array, i: number, j: number) =>
    clamp(((cross(a, i, j) / 4 - get(a, i, j)) / cell) * 3, -1, 1);
  const soft = ys.slice(),
    bare = ys.slice();
  for (let pass = 0; pass < 2; pass++) {
    const from = soft.slice();
    each((i, j, n) => {
      soft[n] = (cross(from, i, j) + 2 * get(from, i, j)) / 6;
    });
  }
  const cover = new Float32Array(total),
    steep = new Float32Array(total);
  each((i, j, n) => {
    const angle =
      (Math.atan(
        Math.hypot(
          (get(bare, i + 1, j) - get(bare, i - 1, j)) / (2 * dx),
          (get(bare, i, j + 1) - get(bare, i, j - 1)) / (2 * dz),
        ),
      ) *
        180) /
      Math.PI;
    const u = (xs[n] ?? 0) / W,
      v = (zs[n] ?? 0) / W;
    const limit =
      mix(10, 58, snow) +
      20 * (fbm(u * 2.2, v * 2.2, ns + 10, 2) - 0.5) +
      10 * hollow(bare, i, j);
    const lies = snow > 0 ? smooth(limit + 5, limit - 5, angle) : 0;
    const edge = i > 0 && i < nx && j > 0 && j < nz ? 1 : 0;
    cover[n] = lies;
    steep[n] = angle;
    ys[n] =
      edge *
      (get(bare, i, j) +
        lies *
          ((get(soft, i, j) - get(bare, i, j)) * 0.7 +
            height *
              0.012 *
              (0.4 + snow) *
              Math.min(1, get(bare, i, j) / (0.03 * height))));
  });
  scale(height);

  // Each cell is cut along the diagonal whose ends are nearer in height,
  // which keeps a crease a crease.
  const all: number[] = [];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const [a, b, c, d] = [
        id(i, j),
        id(i + 1, j),
        id(i, j + 1),
        id(i + 1, j + 1),
      ];
      if (
        Math.abs((ys[a] ?? 0) - (ys[d] ?? 0)) <
        Math.abs((ys[b] ?? 0) - (ys[c] ?? 0))
      )
        all.push(a, c, d, a, d, b);
      else all.push(a, c, b, b, c, d);
    }
  const points = new Float32Array(total * 3);
  each((_i, _j, n) => points.set([xs[n] ?? 0, ys[n] ?? 0, zs[n] ?? 0], n * 3));
  const whole = new THREE.BufferGeometry();
  whole.setAttribute("position", new THREE.BufferAttribute(points, 3));
  whole.setIndex(all);
  whole.computeVertexNormals();
  const normals = whole.getAttribute("normal").array;

  const hue = new THREE.Color();
  function part(snowy: boolean) {
    const map = new Int32Array(total).fill(-1);
    const position: number[] = [],
      normal: number[] = [],
      color: number[] = [],
      index: number[] = [];
    for (let t = 0; t < all.length; t += 3) {
      const corners = [all[t] ?? 0, all[t + 1] ?? 0, all[t + 2] ?? 0];
      const lies = corners.reduce((sum, n) => sum + (cover[n] ?? 0), 0) / 3;
      if (lies > 0.5 !== snowy) continue;
      for (const n of corners) {
        if ((map[n] ?? 0) < 0) {
          map[n] = position.length / 3;
          const [i, j] = [n % across, Math.floor(n / across)];
          const [x, y, z] = [xs[n] ?? 0, ys[n] ?? 0, zs[n] ?? 0];
          const dent = hollow(ys, i, j),
            w = cover[n] ?? 0;
          if (snowy)
            hue
              .copy(SHADE)
              .lerp(SNOW, clamp(0.74 - 0.9 * dent - (steep[n] ?? 0) / 200))
              .lerp(STONE, (1 - w) * 0.3);
          else
            hue
              .copy(SLATE)
              .lerp(
                STONE,
                noise(
                  (y / height) * 11 + ((x * 0.35 + z * 0.2) / W) * 2,
                  (x / W) * 0.7,
                  ns + 11,
                ),
              )
              .lerp(
                OCHRE,
                0.45 *
                  smooth(
                    0.55,
                    0.8,
                    fbm((x / W) * 2.5, (z / W) * 2.5, ns + 12, 3),
                  ),
              )
              .multiplyScalar(
                clamp(0.95 - 0.6 * dent, 0.4, 1.5) *
                  (0.85 + 0.3 * lattice(i, j, ns + 13)),
              )
              .lerp(SNOW, Math.min(0.55, w * 0.8));
          position.push(x, y, z);
          normal.push(
            normals[n * 3] ?? 0,
            normals[n * 3 + 1] ?? 1,
            normals[n * 3 + 2] ?? 0,
          );
          color.push(hue.r, hue.g, hue.b);
        }
        index.push(map[n] ?? 0);
      }
    }
    if (!index.length) return;
    const geometry = new THREE.BufferGeometry();
    const set = (key: string, data: number[]) =>
      geometry.setAttribute(key, new THREE.Float32BufferAttribute(data, 3));
    set("position", position);
    set("normal", normal);
    set("color", color);
    geometry.setIndex(index);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    // Rock is lit by its facets, which is what makes it look broken.
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: !snowy,
        roughness: snowy ? 0.78 : 0.95,
      }),
    );
    mesh.name = snowy ? "snow" : "rock";
    object.add(mesh);
  }
  const object = new THREE.Group();
  object.name = "ridge";
  part(false);
  part(true);
  whole.dispose();
  object.position.fromArray(values.get("position") ?? [0, 0, 0]);
  return { object, effect: undefined };
}
