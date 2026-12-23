// `cottage { … }`: an alpine chalet to stand beside, built board by board.
// Everything is one of two primitives, merged by material into at most five
// draw calls: a box whose edges are rounded by its normals (24 vertices, the
// bevel costs triangles only), and a parametric sheet for snow, interiors and
// light. Windows are holes in the planking with a liner, a casing, a sash and
// a small lamplit room behind, drawn unlit so it glows under any lights or
// none; what the lamps throw on the snow outside is additive geometry, not a
// light. Nothing here adds a light to the scene. See COTTAGE.md.
//
// The house is hollow and its faces are one-sided, so whatever gets between
// two boards would show the sky beyond the far wall. Nothing may: behind the
// planking of each wall is one dark sheet, whole but for the openings; the
// chimney has a core and the ridge a beam. And a face that butts another is
// dark and never frosted, so a joint reads as its shadow, not as a bright
// line where the rounded arris turns to the sky.

import * as THREE from "three";
import { scatterRandom } from "./scatter";
import type { SceneField, Expression } from "./types";

type Read = (name: string, value: Expression, most: number) => number[];
type Vec = THREE.Vector3;
type Triple = [number, number, number];
type Paint = (x: number, y: number, z: number, out: THREE.Color) => void;

/** A roof face's snow, made elsewhere: a slab in its own XZ plane, centred,
 *  `width` along X (the slope) and `length` along Z (the ridge), Y up. The
 *  cottage turns it by `slope` radians about Z (positive rises with X, so
 *  the eave is at local -X; negative, at +X) and places it on the face. */
export type CottageCap = (
  width: number,
  length: number,
  slope: number,
  depth: number,
  seed: number,
) => THREE.Mesh;

/** Each field's count, least, most and default. */
export const COTTAGE_FIELDS = new Map<string, number[]>([
  ["position", [3, -10000, 10000, 0]],
  ["width", [1, 2, 20, 5]],
  ["depth", [1, 2, 20, 4]],
  ["height", [1, 2.4, 12, 3]],
  ["pitch", [1, 15, 60, 38]],
  ["floors", [1, 1, 3, 1]],
  ["seed", [1, -10000, 10000, 37]],
  ["snow", [1, 0, 1, 0.25]],
  ["lit", [1, 0, 1, 0.8]],
  ["yaw", [1, -10000, 10000, 0]],
  ["detail", [1, 0, 2, 1]],
]);

const V = THREE.Vector3;
const rgb = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const WOOD = rgb(0.17, 0.058, 0.017),
  WOOD2 = rgb(0.29, 0.11, 0.035),
  DARK = rgb(0.075, 0.028, 0.012),
  TRIM = rgb(0.33, 0.15, 0.055),
  SASH = rgb(0.62, 0.55, 0.42),
  DOOR = rgb(0.2, 0.05, 0.018),
  STONE = rgb(0.32, 0.31, 0.29),
  STONE2 = rgb(0.19, 0.19, 0.2),
  SLATE = rgb(0.07, 0.075, 0.085),
  SLATE2 = rgb(0.14, 0.125, 0.115),
  IRON = rgb(0.02, 0.02, 0.022),
  SNOW = rgb(0.93, 0.95, 1),
  SHADE = rgb(0.6, 0.72, 0.92),
  ICE = rgb(0.75, 0.86, 1),
  AMBER = rgb(1, 0.5, 0.13),
  AMBER2 = rgb(1, 0.74, 0.36),
  COLD = rgb(0.03, 0.045, 0.08),
  SHADOW = rgb(0.022, 0.01, 0.006);
const PAINTS = [rgb(0.03, 0.1, 0.055), rgb(0.23, 0.02, 0.02), DARK];
const tau = 2 * Math.PI;

/** The rounded box's triangles: six faces, twelve edge strips, eight corners.
 *  Vertex `corner * 3 + axis` is the corner's copy on that axis's face. */
const BOX = (() => {
  const at = (i: number) =>
    new V().fromArray(
      [0, 1, 2].map(
        (j) => (((i / 3) >> j) & 1 ? 1 : -1) * (j === i % 3 ? 1 : 0.7),
      ),
    );
  const out: number[] = [];
  const tri = (a: number, b: number, c: number) => {
    const p = at(a),
      q = at(b);
    const facing = q.clone().sub(p).cross(at(c).sub(p)).dot(p.add(q));
    out.push(a, facing > 0 ? b : c, facing > 0 ? c : b);
  };
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3,
      c = (a + 2) % 3;
    for (let k = 0; k < 8; k++) {
      // The face on this side of axis `a`, from its lowest corner.
      if (!((k >> b) & 1) && !((k >> c) & 1)) {
        const q = [k, k | (1 << b), k | (1 << b) | (1 << c), k | (1 << c)];
        const [w, x, y, z] = q.map((n) => n * 3 + a) as [number, ...Triple];
        tri(w, x, y);
        tri(w, y, z);
      }
      // The edge along `a` from this corner, between its two faces.
      if (!((k >> a) & 1)) {
        const far = k | (1 << a);
        tri(k * 3 + b, far * 3 + b, far * 3 + c);
        tri(k * 3 + b, far * 3 + c, k * 3 + c);
      }
    }
  }
  for (let k = 0; k < 8; k++) tri(k * 3, k * 3 + 1, k * 3 + 2);
  return out;
})();

interface Bucket {
  p: number[];
  n: number[];
  c: number[];
  i: number[];
  /** Lit wood or stone: toned board by board, damp at the ground, frosted. */
  solid: boolean;
}
interface Opening {
  x: number;
  y: number;
  w: number;
  h: number;
  floor: number;
  door?: boolean;
}

export function cottage(
  fields: SceneField[],
  read: Read,
  makeCap?: CottageCap,
) {
  const values = new Map<string, number[]>();
  for (const { name, value } of fields) {
    const spec = COTTAGE_FIELDS.get(name);
    if (!spec) throw Error("cottage unknown field " + name);
    if (values.has(name)) throw Error("cottage duplicate " + name);
    const [count, least, most] = spec as Triple;
    const v = read(name, value, count);
    if (
      v.length !== count ||
      v.some((x) => !Number.isFinite(x) || x < least || x > most)
    )
      throw Error(
        `cottage ${name} needs ${count > 1 ? count + " numbers" : "a number"} from ${least} to ${most}`,
      );
    values.set(name, v);
  }
  const num = (name: string) =>
    (values.get(name) ?? COTTAGE_FIELDS.get(name)?.slice(3))?.[0] ?? 0;
  const width = num("width"),
    depth = num("depth"),
    height = num("height"),
    floors = num("floors"),
    seed = num("seed"),
    snow = num("snow"),
    lit = num("lit"),
    detail = num("detail");
  if (![floors, seed, detail].every(Number.isInteger))
    throw Error("cottage floors, seed and detail need whole numbers");
  const storey = height / floors;
  if (storey < 2.4) throw Error("cottage height needs 2.4 for each floor");

  const rand = scatterRandom(seed);
  const bucket = (solid = false): Bucket => ({
    p: [],
    n: [],
    c: [],
    i: [],
    solid,
  });
  const wood = bucket(true),
    stone = bucket(true),
    white = bucket(),
    glow = bucket(),
    spill = bucket();
  const p = new V(),
    q = new V(),
    tint = new THREE.Color(),
    hue = new THREE.Color();
  const frost = snow ? 0.55 : 0;
  // The axes (bit 0 x, 1 y, 2 z) on which the boxes being built butt their
  // neighbours: those faces are in the joint's shadow.
  let shut = 0;
  function butted(axes: number, build: () => void) {
    const was = shut;
    shut = axes;
    build();
    shut = was;
  }
  const mix = (a: THREE.Color, b: THREE.Color) => hue.copy(a).lerp(b, rand());
  const paint = PAINTS[Math.floor(rand() * PAINTS.length)] ?? DARK;

  // Every part is built in the frame of what it belongs to: a wall (x along
  // it, z out of it), a roof face (x down the slope, y its normal).
  let frame = new THREE.Matrix4();
  const move = (x: number, y: number, z: number) =>
    new THREE.Matrix4().makeTranslation(x, y, z);
  const turnY = (a: number) => new THREE.Matrix4().makeRotationY(a);
  const turnZ = (a: number) => new THREE.Matrix4().makeRotationZ(a);
  function within(inner: THREE.Matrix4[], build: () => void) {
    const was = frame;
    frame = inner.reduce((m, next) => m.multiply(next), was.clone());
    build();
    frame = was;
  }

  /** A box at its centre, of its full sizes, its edges rounded by `r`. */
  function box(
    b: Bucket,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    color: THREE.Color,
    r = 0.012,
    warp?: (v: Vec) => void,
  ) {
    const half = [sx / 2, sy / 2, sz / 2];
    const bevel = Math.min(r, sx * 0.45, sy * 0.45, sz * 0.45);
    const start = b.p.length / 3,
      shade = b.solid ? 0.84 + rand() * 0.32 : 1,
      // A butted board is paler down one edge than the other, as sapwood is.
      sweep = b.solid && shut ? (rand() - 0.5) * 0.36 : 0,
      sizes = [sx, sy, sz],
      across = sizes.indexOf([...sizes].sort((s, t) => s - t)[1] ?? sx);
    for (let i = 0; i < 24; i++) {
      const k = Math.floor(i / 3),
        a = i % 3;
      for (let j = 0; j < 3; j++)
        p.setComponent(
          j,
          ((k >> j) & 1 ? 1 : -1) * ((half[j] ?? 0) - (j === a ? 0 : bevel)),
        );
      p.set(p.x + x, p.y + y, p.z + z);
      warp?.(p);
      p.applyMatrix4(frame);
      q.set(0, 0, 0)
        .setComponent(a, (k >> a) & 1 ? 1 : -1)
        .transformDirection(frame);
      tint.copy(color);
      if (b.solid) {
        const damp = 0.6 + 0.4 * Math.min(1, Math.max(0, p.y / 0.8));
        tint.multiplyScalar(
          shade *
            (0.93 + rand() * 0.14) *
            damp *
            (1 + ((k >> across) & 1 ? sweep : -sweep)),
        );
        if ((shut >> a) & 1) tint.multiplyScalar(0.3);
        else if (q.y > 0.9) tint.lerp(SNOW, frost);
      }
      b.p.push(p.x, p.y, p.z);
      b.n.push(q.x, q.y, q.z);
      b.c.push(tint.r, tint.g, tint.b);
    }
    for (const i of BOX) b.i.push(start + i);
  }

  /** A grid over `at(u, v)`, smooth, facing d/du × d/dv. */
  function sheet(
    b: Bucket,
    nu: number,
    nv: number,
    at: (u: number, v: number, out: Vec) => void,
    color: (u: number, v: number, out: THREE.Color) => void,
  ) {
    const start = b.p.length / 3,
      from = b.i.length,
      row = nv + 1;
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        at(i / nu, j / nv, p);
        p.applyMatrix4(frame);
        color(i / nu, j / nv, tint);
        b.p.push(p.x, p.y, p.z);
        b.n.push(0, 0, 0);
        b.c.push(tint.r, tint.g, tint.b);
        if (i < nu && j < nv) {
          const a = start + i * row + j;
          b.i.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
        }
      }
    const P = b.p,
      N = b.n;
    const get = (k: number, out: Vec) =>
      out.set(P[k] ?? 0, P[k + 1] ?? 0, P[k + 2] ?? 0);
    const corner = new V();
    for (let t = from; t < b.i.length; t += 3) {
      const ids = [0, 1, 2].map((k) => (b.i[t + k] ?? 0) * 3) as Triple;
      get(ids[0], corner);
      get(ids[1], p).sub(corner).cross(get(ids[2], q).sub(corner));
      for (const k of ids)
        for (let j = 0; j < 3; j++)
          N[k + j] = (N[k + j] ?? 0) + p.getComponent(j);
    }
    for (let k = start * 3; k < N.length; k += 3) {
      p.set(N[k] ?? 0, N[k + 1] ?? 0, N[k + 2] ?? 0).normalize();
      N[k] = p.x;
      N[k + 1] = p.y;
      N[k + 2] = p.z;
    }
  }

  /** A flat sheet from `o` along `a` and `c`, painted by where each point is. */
  function panel(
    b: Bucket,
    o: Triple,
    a: Triple,
    c: Triple,
    nu: number,
    nv: number,
    color: Paint,
  ) {
    const f = (u: number, v: number, k: 0 | 1 | 2) =>
      o[k] + a[k] * u + c[k] * v;
    sheet(
      b,
      nu,
      nv,
      (u, v, out) => out.set(f(u, v, 0), f(u, v, 1), f(u, v, 2)),
      (u, v, out) => color(f(u, v, 0), f(u, v, 1), f(u, v, 2), out),
    );
  }

  /** A fading disc of light, lying in the plane of `a` and `c`. */
  function pool(o: Triple, a: Triple, c: Triple, color: THREE.Color) {
    sheet(
      spill,
      12,
      3,
      (u, v, out) => {
        const s = Math.cos(u * tau) * v,
          t = Math.sin(u * tau) * v;
        out.set(
          o[0] + a[0] * s + c[0] * t,
          o[1] + a[1] * s + c[1] * t,
          o[2] + a[2] * s + c[2] * t,
        );
      },
      (_, v, out) => out.copy(color).multiplyScalar((1 - v) ** 2),
    );
  }

  /** `a` to `b` in uneven lengths of about `unit`, none a sliver. */
  function runs(
    a: number,
    b: number,
    unit: number,
    each: (x0: number, x1: number) => void,
  ) {
    for (let x = a; x < b - 1e-6;) {
      let end = x + unit * (0.7 + rand() * 0.6);
      if (b - end < unit * 0.45) end = b;
      each(x, end);
      x = end;
    }
  }

  /** Even lines from `a` to `b`, giving way to the `extra` ones among them. */
  function cuts(a: number, b: number, step: number, extra: number[]) {
    const lines = extra.filter((e) => e > a + 0.05 && e < b - 0.05);
    const n = Math.max(1, Math.round((b - a) / step));
    for (let i = 0; i <= n; i++) {
      const t = a + ((b - a) * i) / n;
      if (lines.every((e) => Math.abs(e - t) > 0.05)) lines.push(t);
    }
    return lines
      .sort((s, t) => s - t)
      .filter((t, i, all) => !i || t - (all[i - 1] ?? 0) > 1e-4);
  }

  /** Coursed stone facing +z, its face at `z`. */
  function masonry(x0: number, x1: number, y1: number, z: number) {
    const rows = Math.max(1, Math.round(y1 / 0.2)),
      course = y1 / rows;
    const unit = Math.max(0.5, (x1 - x0) / (detail ? 26 : 8));
    for (let r = 0; r < rows; r++)
      butted(r < rows - 1 ? 3 : 1, () =>
        runs(x0, x1, unit, (a, b) =>
          box(
            stone,
            (a + b) / 2,
            (r + 0.5) * course,
            z - 0.2 + rand() * 0.03,
            b - a,
            course,
            0.4,
            mix(STONE, STONE2),
            0.03,
          ),
        ),
      );
  }

  /** A dark sheet facing +z at `z`, over the grid of `xs` and `ys` and up to
   *  `head(x)`, but for the `holes`: what is behind boards that butt. It is
   *  one sheet with shared corners, so it has no seams of its own, and it
   *  lies in no other face's plane. */
  function backing(
    xs: number[],
    ys: number[],
    z: number,
    head: (x: number) => number,
    holes: Opening[],
  ) {
    const order = (list: number[]) =>
      list
        .sort((s, t) => s - t)
        .filter((t, i, all) => !i || t - (all[i - 1] ?? 0) > 1e-4);
    const cols = order(xs),
      rows = [...order(ys), Infinity],
      start = wood.p.length / 3,
      high: number[] = [];
    q.set(0, 0, 1).transformDirection(frame);
    for (const x of cols)
      for (const row of rows) {
        const y = Math.min(row, head(x));
        high.push(y);
        p.set(x, y, z).applyMatrix4(frame);
        wood.p.push(p.x, p.y, p.z);
        wood.n.push(q.x, q.y, q.z);
        wood.c.push(SHADOW.r, SHADOW.g, SHADOW.b);
      }
    const n = rows.length;
    for (let i = 0; i + 1 < cols.length; i++)
      for (let j = 0; j + 1 < n; j++) {
        const x = ((cols[i] ?? 0) + (cols[i + 1] ?? 0)) / 2,
          y = ((rows[j] ?? 0) + (rows[j + 1] ?? 0)) / 2;
        if (
          holes.some(
            (o) =>
              Math.abs(x - o.x) < o.w / 2 + 0.01 &&
              y > o.y - 0.02 &&
              y < o.y + o.h + 0.02,
          )
        )
          continue;
        // Under a rake a cell is cut to a triangle, or to nothing.
        const a = i * n + j,
          b = a + n;
        if ((high[b + 1] ?? 0) > (high[b] ?? 0))
          wood.i.push(start + a, start + b, start + b + 1);
        if ((high[a + 1] ?? 0) > (high[a] ?? 0))
          wood.i.push(start + a, start + b + 1, start + a + 1);
      }
  }

  const base = 0.4,
    top = base + height,
    pitch = (num("pitch") * Math.PI) / 180,
    tan = Math.tan(pitch),
    cos = Math.cos(pitch),
    ridge = top + 0.1 + (width / 2) * tan,
    slope = (width / 2 + 0.5) / cos,
    along = depth + 0.9,
    coarse = detail ? 1 : 2,
    // Where a wall's backing is, behind the backs of its boards and beams.
    BACK = -0.105,
    plank = Math.max(0.19, height / 34) * coarse;

  /** A lamplit room behind an opening: five walls, lit by where its lamp is,
   *  so it shifts behind the mullions as the viewer walks past. */
  function room(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z: number,
    lamp: THREE.Color,
    level: number,
  ) {
    const deep = 0.6,
      e = 0.25,
      lx = (x0 + x1) / 2 + (rand() - 0.5) * (x1 - x0) * 0.6,
      ly = y0 + (y1 - y0) * (0.55 + 0.4 * rand()),
      lz = z - deep * 0.6;
    const shine: Paint = (x, y, zz, out) =>
      out
        .copy(lamp)
        .multiplyScalar(
          level *
            (0.12 +
              2.4 /
                (1 + ((x - lx) ** 2 + (y - ly) ** 2 + (zz - lz) ** 2) / 0.07)),
        );
    const X = x1 - x0 + 2 * e,
      Y = y1 - y0 + 2 * e,
      a = x0 - e,
      b = y0 - e;
    panel(glow, [a, b, z - deep], [X, 0, 0], [0, Y, 0], 4, 4, shine);
    for (const y of [b, b + Y])
      panel(glow, [a, y, z], [X, 0, 0], [0, 0, -deep], 4, 2, shine);
    for (const x of [a, a + X])
      panel(glow, [x, b, z], [0, Y, 0], [0, 0, -deep], 4, 2, shine);
    if (level && lamp !== COLD)
      box(
        glow,
        lx,
        ly,
        lz,
        0.12,
        0.1,
        0.12,
        hue.copy(lamp).multiplyScalar(level * 2.5),
        0.03,
      );
  }

  /** A window or the door, in its own frame: the opening's foot at the wall's
   *  face. `lie` is the snow's height in front of the wall. */
  function opening(o: Opening, lie: (x: number, z: number) => number) {
    const { w, h } = o,
      thick = 0.26,
      on = rand() < lit,
      level = on ? (0.5 + 0.5 * rand()) * (0.55 + 0.45 * lit) : 1,
      lamp = on ? new THREE.Color().copy(AMBER).lerp(AMBER2, rand()) : COLD;
    for (const s of [-1, 1]) {
      box(
        wood,
        s * (w / 2 + 0.015),
        h / 2,
        0.01 - thick / 2,
        0.03,
        h + 0.06,
        thick + 0.02,
        TRIM,
      );
      box(wood, s * (w / 2 + 0.085), h / 2, 0.03, 0.1, h + 0.06, 0.035, TRIM);
    }
    box(
      wood,
      0,
      h + 0.015,
      0.01 - thick / 2,
      w + 0.06,
      0.03,
      thick + 0.02,
      TRIM,
    );
    box(wood, 0, h + 0.1, 0.035, w + 0.36, 0.14, 0.045, TRIM, 0.015);
    box(wood, 0, h + 0.185, 0.05, w + 0.42, 0.03, 0.1, DARK, 0.01);
    const pillow = Math.min(0.09, snow * 0.3);
    if (snow)
      box(
        white,
        0,
        h + 0.2 + pillow * 0.3,
        0.05,
        w + 0.4,
        pillow * 0.7,
        0.1,
        SNOW,
        1,
      );
    if (o.door) {
      box(stone, 0, -0.07, 0.1, w + 0.4, 0.14, 0.5, STONE, 0.03);
      const stile = 0.12,
        lite = h * 0.62,
        inner = w - 2 * stile,
        hinge = rand() < 0.5 ? -1 : 1;
      for (const s of [-1, 1])
        box(wood, s * (w / 2 - stile / 2), h / 2, -0.13, stile, h, 0.055, DOOR);
      box(wood, 0, 0.1, -0.13, inner, 0.2, 0.055, DOOR);
      for (const y of [lite - 0.06, h - 0.06])
        box(wood, 0, y, -0.13, inner, 0.12, 0.055, DOOR);
      butted(1, () => {
        for (let i = 0; i < 4; i++)
          box(
            wood,
            (i - 1.5) * (inner / 4),
            (0.2 + lite - 0.12) / 2,
            -0.145,
            inner / 4,
            lite - 0.32,
            0.03,
            mix(DOOR, WOOD),
          );
      });
      // Behind the boarded half of the leaf; the room is behind its lights.
      backing(
        [-w / 2 - 0.1, w / 2 + 0.1],
        [-0.05],
        -0.165,
        () => lite - 0.09,
        [],
      );
      box(
        wood,
        0,
        (lite + h - 0.12) / 2,
        -0.135,
        0.025,
        h - 0.12 - lite,
        0.03,
        DOOR,
        0.005,
      );
      box(
        wood,
        0,
        (lite + h - 0.12) / 2,
        -0.135,
        inner,
        0.025,
        0.03,
        DOOR,
        0.005,
      );
      for (const y of [0.28, lite - 0.06])
        box(
          stone,
          hinge * (w / 2 - 0.2),
          y,
          -0.1,
          0.36,
          0.04,
          0.012,
          IRON,
          0.004,
        );
      box(
        stone,
        -hinge * (w / 2 - 0.06),
        h * 0.5,
        -0.1,
        0.04,
        0.2,
        0.01,
        IRON,
        0.004,
      );
      box(
        stone,
        -hinge * (w / 2 - 0.11),
        h * 0.5 + 0.03,
        -0.075,
        0.13,
        0.025,
        0.03,
        IRON,
        0.01,
      );
      room(-inner / 2, inner / 2, lite, h - 0.12, -0.16, lamp, level);
      return;
    }
    box(wood, 0, -0.03, -0.085, w + 0.4, 0.06, 0.37, TRIM, 0.02);
    box(wood, 0, -0.11, 0.03, w + 0.27, 0.1, 0.03, TRIM);
    for (const s of [-1, 1])
      box(wood, s * (w / 2 - 0.025), h / 2, -0.17, 0.05, h, 0.05, SASH);
    for (const y of [0.025, h - 0.025])
      box(wood, 0, y, -0.17, w - 0.1, 0.05, 0.05, SASH);
    box(wood, 0, h / 2, -0.17, 0.045, h - 0.1, 0.05, SASH);
    const bars = h > 0.9 ? 3 : 2;
    for (let i = 1; i < bars; i++)
      box(wood, 0, (h * i) / bars, -0.17, w - 0.1, 0.022, 0.03, SASH, 0.005);
    if (detail && o.floor < floors)
      for (const s of [-1, 1]) {
        const x = s * (w * 0.75 + 0.145);
        butted(1, () => {
          for (let i = -1; i < 2; i++)
            box(
              wood,
              x + (i * w) / 6,
              h / 2,
              0.028,
              w / 6,
              h,
              0.032,
              paint,
              0.006,
            );
        });
        for (const y of [0.18, 0.82])
          box(wood, x, h * y, 0.052, w / 2 - 0.03, 0.07, 0.02, paint, 0.006);
      }
    if (snow)
      box(white, 0, pillow / 2 - 0.005, 0, w - 0.02, pillow, 0.19, SNOW, 1);
    room(-w / 2, w / 2, 0, h, -thick, lamp, level);
    for (const s of [-1, 1]) {
      const fold = rand() * 6,
        drawn = w * (0.12 + 0.2 * rand());
      panel(
        glow,
        [s * (w / 2 + 0.02), 0, -thick - 0.01],
        [-s * drawn, 0, 0],
        [0, h, 0],
        6,
        1,
        (x, _y, _z, out) =>
          out
            .copy(lamp)
            .multiplyScalar(level * (0.3 + 0.15 * Math.sin(x * 60 + fold))),
      );
    }
    if (!on) return;
    // The lamp on the reveal, then on the snow below.
    const reveal: Paint = (_x, _y, z, out) =>
      out
        .copy(lamp)
        .multiplyScalar(level * 0.4 * (Math.max(0, 0.02 - z) / 0.165) ** 2);
    for (const s of [-1, 1])
      panel(
        spill,
        [s * (w / 2 - 0.003), 0, -0.145],
        [0, 0, 0.165],
        [0, h, 0],
        3,
        1,
        reveal,
      );
    for (const y of [pillow + 0.004, h - 0.003])
      panel(
        spill,
        [-w * 0.45, y, -0.145],
        [w * 0.9, 0, 0],
        [0, 0, 0.165],
        1,
        3,
        reveal,
      );
    const reach = Math.min(4, 1.6 + (o.y + h) * 0.6),
      near = 0.12 + o.y * 0.25;
    sheet(
      spill,
      6,
      6,
      (u, v, out) => {
        const z = near + u * reach,
          x = (v - 0.5) * (w + u * reach * 0.9);
        out.set(x, lie(o.x + x, z) + 0.03 - o.y, z);
      },
      (u, v, out) =>
        out
          .copy(lamp)
          .multiplyScalar(
            ((level * 0.6) / (1 + o.floor)) *
              27 *
              u *
              (1 - u) ** 2 *
              v *
              (1 - v),
          ),
    );
  }

  function wall(index: number, W: number, gable: boolean) {
    const bays = Math.max(1, Math.min(6, Math.floor((W - 0.5) / 1.4))),
      bay = (W - 0.5) / bays,
      ww = Math.min(1, (bay - 0.3) / 2),
      doorBay = index
        ? -1
        : bays % 2
          ? (bays - 1) / 2
          : Math.floor(rand() * bays);
    const openings: Opening[] = [];
    for (let floor = 0; floor < floors; floor++)
      for (let k = 0; k < bays; k++) {
        const x = -W / 2 + 0.25 + bay * (k + 0.5),
          y = base + floor * storey;
        if (!floor && k === doorBay)
          openings.push({
            x,
            y: y + 0.16,
            w: Math.min(0.95, bay - 0.45),
            h: Math.min(2, storey - 0.6),
            floor,
            door: true,
          });
        else if (!index || rand() < 0.82)
          openings.push({
            x,
            y: y + storey * 0.32,
            w: ww,
            h: Math.min(storey * 0.4, ww * 1.6),
            floor,
          });
      }
    const attic = Math.min(0.9, (W / 2 - 0.65) * tan - 0.5);
    if (gable && attic > 0.45)
      openings.push({ x: 0, y: top + 0.4, w: 0.6, h: attic, floor: floors });

    masonry(-W / 2 - 0.06, W / 2 + 0.06, base, 0.06);
    const beam = (y: number, tall: number) =>
      box(wood, 0, y, -0.03, W - 0.1, tall, 0.16, DARK, 0.02);
    beam(base + 0.08, 0.16);
    beam(top - 0.08, 0.16);
    // Under the eaves, blocking between the rafters shuts the wall's head.
    if (!gable)
      box(wood, 0, top + 0.05, -0.08, W - 0.1, 0.1, 0.16, DARK, 0.005, (v) => {
        if (v.y > top + 0.05) v.y -= v.z * tan;
      });
    const board = (
      x0: number,
      x1: number,
      y0: number,
      y1: number,
      warp?: (v: Vec) => void,
    ) =>
      butted(3, () =>
        box(
          wood,
          (x0 + x1) / 2,
          (y0 + y1) / 2,
          -0.05 + rand() * 0.012,
          x1 - x0,
          y1 - y0,
          0.1,
          mix(WOOD, WOOD2),
          0.012,
          warp,
        ),
      );
    // Behind the boards, from the ground into the roof deck, its edges
    // inside the posts, the liners and the sills.
    backing(
      [
        -W / 2 + 0.06,
        W / 2 - 0.06,
        ...(gable ? [0] : []),
        ...openings.flatMap((o) => [
          o.x - o.w / 2 - 0.01,
          o.x + o.w / 2 + 0.01,
        ]),
      ],
      [0, ...openings.flatMap((o) => [o.y - 0.02, o.y + o.h + 0.02])],
      BACK,
      (x) =>
        gable ? ridge - Math.abs(x) * tan + 0.03 : top + 0.13 - BACK * tan,
      openings,
    );
    for (let floor = 0; floor < floors; floor++) {
      const y = base + floor * storey;
      if (floor) {
        beam(y, 0.2);
        // The floor's joists, their ends through the wall.
        if (detail)
          for (let x = -W / 2 + 0.4; x < W / 2 - 0.3; x += 0.7)
            box(wood, x, y, 0.07, 0.1, 0.13, 0.12, DARK, 0.015);
      }
      const ys = cuts(
        y + (floor ? 0.1 : 0.16),
        y + storey - (floor === floors - 1 ? 0.16 : 0.1),
        plank,
        openings.flatMap((o) => [o.y - 0.03, o.y + o.h + 0.03]),
      );
      for (let r = 0; r + 1 < ys.length; r++) {
        const y0 = ys[r] ?? 0,
          y1 = ys[r + 1] ?? 0,
          mid = (y0 + y1) / 2;
        // The row stops at each opening it meets, and butts end to end.
        const stops = openings
          .filter((o) => mid > o.y - 0.03 && mid < o.y + o.h + 0.03)
          .flatMap((o) => [o.x - o.w / 2 - 0.02, o.x + o.w / 2 + 0.02]);
        stops.unshift(-W / 2 + 0.05);
        stops.push(W / 2 - 0.05);
        for (let s = 0; s < stops.length; s += 2) {
          const x0 = stops[s] ?? 0,
            x1 = stops[s + 1] ?? 0,
            n = detail ? Math.ceil((x1 - x0) / 3) : 1;
          for (let i = 0, a = x0; i < n; i++) {
            const b =
              i === n - 1
                ? x1
                : x0 + ((x1 - x0) * (i + 0.75 + rand() * 0.5)) / n;
            board(a, b, y0, y1);
            a = b;
          }
        }
      }
    }
    if (gable) {
      // Upright boards, each cut to the rake of the roof.
      const hole = openings.find((o) => o.floor === floors);
      const xs = cuts(
        -W / 2 + 0.05,
        W / 2 - 0.05,
        Math.max(0.2, W / 44) * coarse,
        [0, ...(hole ? [-hole.w / 2 - 0.02, hole.w / 2 + 0.02] : [])],
      );
      for (let i = 0; i + 1 < xs.length; i++) {
        const x0 = xs[i] ?? 0,
          x1 = xs[i + 1] ?? 0,
          xc = (x0 + x1) / 2,
          under = ridge - Math.abs(xc) * tan;
        const raked = (y0: number) =>
          board(x0, x1, y0, under, (v) => {
            if (v.y > (y0 + under) / 2)
              v.y -= (Math.abs(v.x) - Math.abs(xc)) * tan;
          });
        if (hole && Math.abs(xc) < hole.w / 2) {
          board(x0, x1, top, hole.y - 0.03);
          raked(hole.y + hole.h + 0.03);
        } else raked(top);
      }
    }

    // Snow banked against the three walls without a door.
    const bank = index && snow ? base * 0.6 + snow * 0.6 : 0,
      far = 0.7 + snow,
      wave = rand() * 7;
    const lie = (x: number, z: number) => {
      const t = Math.max(0, Math.min(1, (W / 2 + 0.4 - Math.abs(x)) / 0.8));
      return (
        bank *
        Math.max(0, 1 - z / far) ** 2 *
        t *
        (2 - t) *
        (1 + 0.18 * Math.sin(x * 2.1 + wave))
      );
    };
    if (bank)
      sheet(
        white,
        10,
        Math.min(40, Math.ceil(W * 2.5)),
        (u, v, out) => {
          const x = (v - 0.5) * (W + 0.8);
          out.set(x, lie(x, u * far) - 0.01, 0.04 + u * far);
        },
        (u, _, out) => out.copy(SHADE).lerp(SNOW, 0.4 + 0.6 * u),
      );
    for (const o of openings)
      within([move(o.x, o.y, 0)], () => opening(o, lie));
    return openings.find((o) => o.door);
  }

  /** One slope, x down it from the ridge and z along it: deck, rafters,
   *  fascia, then slates or snow. `meet` carries the snow up to the ridge. */
  function roofFace(L: number, RL: number, meet: number, own: boolean) {
    box(wood, L / 2, 0.03, 0, L, 0.06, RL, DARK, 0.01);
    box(wood, L + 0.012, -0.05, 0, 0.035, 0.22, RL + 0.02, DARK, 0.01);
    const rafters = detail
      ? Math.min(28, Math.max(2, Math.round(RL / 0.62)))
      : 2;
    for (let i = 0; i <= rafters; i++) {
      const barge = !i || i === rafters;
      box(
        wood,
        L / 2,
        barge ? -0.09 : -0.07,
        (i / rafters - 0.5) * (RL - 0.06),
        L,
        barge ? 0.22 : 0.14,
        barge ? 0.05 : 0.085,
        barge ? TRIM : DARK,
      );
    }
    if (meet) {
      const purlins = 1 + Math.round(L / 1.7),
        run = (width / 2 - 0.05) / cos;
      for (let i = 0; i <= purlins; i++)
        box(
          wood,
          0.15 + ((run - 0.15) * i) / purlins,
          -0.225,
          0,
          0.14,
          0.17,
          RL - 0.12,
          DARK,
          0.03,
        );
    }
    if (!snow) {
      const rows = Math.min(28, Math.ceil(L / 0.24)),
        course = L / rows,
        unit =
          RL /
          (detail === 2
            ? Math.min(28, RL / 0.24)
            : detail
              ? Math.min(8, RL / 1.2)
              : 1);
      for (let r = 0; r < rows; r++) {
        const x = (r + 0.5) * course;
        runs(-RL / 2, RL / 2, unit, (a, b) =>
          box(
            stone,
            x + 0.02,
            0.085,
            (a + b) / 2,
            course + 0.08,
            0.03,
            b - a,
            mix(SLATE, SLATE2),
            0.006,
            (v) => {
              v.y += (v.x - x) * 0.1;
            },
          ),
        );
      }
      return;
    }
    const lip: [number, number] = own
      ? [L + 0.72 * snow, 0.06 - 0.25 * snow]
      : [L + 0.03, -0.02];
    if (own) {
      // A slab that thins to nothing at the gables and rolls over the eave.
      const wave = rand() * 7;
      sheet(
        white,
        Math.min(
          detail ? 64 : 16,
          Math.max(8, Math.round(RL * (detail ? 5 : 2))),
        ),
        detail ? 14 : 8,
        (a, b, out) => {
          const z =
              (a - (Math.sin(a * tau) / tau) * 0.8 - 0.5) * (RL + snow * 0.6),
            end = Math.max(
              0,
              Math.min(1, (RL / 2 + snow * 0.3 - Math.abs(z)) / snow),
            ),
            lift =
              snow *
              Math.sqrt(1 - (1 - end) ** 2) *
              (1 + 0.12 * Math.sin(z * 1.9 + wave) * Math.sin(b * 9 + wave));
          const t = (Math.max(0, b - 0.7) / 0.3) * 1.95,
            sag = Math.cos(t) < 0 ? 1 + 0.3 * Math.sin(z * 2.7 + wave * 2) : 1;
          out.set(
            Math.min(1, b / 0.7) * (L - 0.2 * snow + meet * snow) -
              meet * snow +
              Math.sin(t) * lift * 1.1,
            0.06 + lift * Math.cos(t) * sag,
            z,
          );
        },
        (_, b, out) =>
          out.copy(SNOW).lerp(SHADE, b > 0.7 ? (b - 0.7) * 2.3 : 0.1 * rand()),
      );
    }
    if (!detail) return;
    // Icicles hang plumb, whatever the slope.
    const down = new V(0, -1, 0).transformDirection(frame.clone().invert()),
      side = new V(0, 0, 1),
      fore = down.clone().cross(side);
    const inset = 0.1 + snow * 0.6;
    for (let z = inset - RL / 2; z < RL / 2 - inset; z += 0.12 + rand() * 0.5) {
      const length = 0.06 + rand() ** 2 * 0.4 * (0.5 + snow),
        r = 0.012 + length * 0.05;
      sheet(
        white,
        5,
        2,
        (a, b, out) =>
          out
            .set(lip[0], lip[1], z)
            .addScaledVector(side, Math.cos(a * tau) * r * (1 - b))
            .addScaledVector(fore, Math.sin(a * tau) * r * (1 - b))
            .addScaledVector(down, length * b - 0.02),
        (_a, _b, out) => out.copy(ICE),
      );
    }
  }

  function porch(o: Opening) {
    const pw = o.w + 1.1,
      pd = 1.25,
      deck = base + 0.14,
      by = o.y + o.h + 0.3,
      lean = 0.26;
    within([move(0, 0, pd - 0.02)], () =>
      masonry(-pw / 2, pw / 2, deck - 0.05, 0),
    );
    for (const s of [-1, 1])
      within([move(s * (pw / 2 - 0.02), 0, 0), turnY((s * Math.PI) / 2)], () =>
        masonry(s > 0 ? -pd : 0, s > 0 ? 0 : pd, deck - 0.05, 0),
      );
    butted(1, () =>
      runs(-pw / 2, pw / 2, 0.15 * coarse, (a, b) =>
        box(
          wood,
          (a + b) / 2,
          deck - 0.025,
          pd / 2 + 0.03,
          b - a,
          0.05,
          pd + 0.06,
          mix(WOOD, WOOD2),
          0.008,
        ),
      ),
    );
    for (const i of [0, 1])
      box(
        stone,
        0,
        (deck * (2 - i)) / 6,
        pd + 0.2 + i * 0.34,
        o.w + 0.6,
        (deck * (2 - i)) / 3,
        0.36,
        mix(STONE, STONE2),
        0.03,
      );
    for (const s of [-1, 1]) {
      const x = s * (pw / 2 - 0.08);
      box(
        wood,
        x,
        (deck + by) / 2,
        pd - 0.1,
        0.13,
        by - deck,
        0.13,
        DARK,
        0.02,
      );
      within(
        [
          move(s * (pw / 2 - 0.3), by - 0.3, pd - 0.1),
          turnZ((-s * Math.PI) / 4),
        ],
        () => box(wood, 0, 0, 0, 0.55, 0.07, 0.07, DARK),
      );
      if (!detail) continue;
      box(wood, x, deck + 0.85, pd / 2 - 0.1, 0.07, 0.06, pd - 0.25, DARK);
      box(wood, x, deck + 0.15, pd / 2 - 0.1, 0.05, 0.05, pd - 0.25, DARK);
      const slats = detail === 2 ? 7 : 3;
      for (let i = 0; i < slats; i++)
        box(
          wood,
          x,
          deck + 0.5,
          0.12 + ((pd - 0.45) * (i + 0.5)) / slats,
          0.03,
          0.66,
          detail === 2 ? 0.035 : 0.14,
          mix(WOOD, WOOD2),
          0.008,
        );
    }
    box(wood, 0, by, pd - 0.1, pw + 0.3, 0.15, 0.13, DARK, 0.025);
    within(
      [
        move(0, by + 0.215 + (pd - 0.1) * Math.tan(lean), 0),
        turnY(-Math.PI / 2),
        turnZ(-lean),
      ],
      () => roofFace((pd + 0.25) / Math.cos(lean), pw + 0.5, 0, true),
    );
    // A lantern by the door, and what it throws on the wall and the boards.
    const x = (o.x > 0 ? -1 : 1) * (o.w / 2 + 0.2),
      y = o.y + o.h * 0.86,
      flame = tint
        .copy(lit ? AMBER2 : COLD)
        .multiplyScalar(lit ? 1.5 + lit : 1)
        .clone();
    box(stone, x, y + 0.11, 0.1, 0.03, 0.03, 0.2, IRON, 0.005);
    box(stone, x, y + 0.075, 0.17, 0.13, 0.03, 0.13, IRON, 0.01);
    box(stone, x, y - 0.1, 0.17, 0.1, 0.02, 0.1, IRON, 0.005);
    box(glow, x, y - 0.015, 0.17, 0.085, 0.15, 0.085, flame, 0.01);
    if (!lit) return;
    flame.copy(AMBER).multiplyScalar(0.45 * lit);
    pool([x, y, 0.06], [0.8, 0, 0], [0, 0.8, 0], flame);
    pool(
      [0, deck + 0.004, pd / 2 + 0.03],
      [pw / 2 - 0.05, 0, 0],
      [0, 0, pd / 2],
      flame,
    );
  }

  [width, depth, width, depth].forEach((W, i) =>
    within(
      [turnY((i * Math.PI) / 2), move(0, 0, (i % 2 ? width : depth) / 2)],
      () => {
        const door = wall(i, W, i % 2 === 0);
        if (door) within([move(door.x, 0, 0)], () => porch(door));
      },
    ),
  );
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      box(
        wood,
        x * (width / 2 - 0.07),
        base + height / 2,
        z * (depth / 2 - 0.07),
        0.24,
        height,
        0.24,
        DARK,
        0.025,
      );

  const group = new THREE.Group();
  group.name = "cottage";
  for (const s of [1, -1]) {
    within([turnY(s > 0 ? 0 : Math.PI), move(0, ridge, 0), turnZ(-pitch)], () =>
      roofFace(slope, along, tan, !makeCap),
    );
    if (!makeCap || !snow) continue;
    const cap = makeCap(slope, along, -s * pitch, snow, seed + (s > 0 ? 0 : 1));
    cap.position.set(
      s * ((slope / 2) * cos + 0.06 * Math.sin(pitch)),
      ridge - (slope / 2) * Math.sin(pitch) + 0.06 * cos,
      0,
    );
    cap.rotation.set(0, 0, -s * pitch);
    group.add(cap);
  }
  if (!snow)
    box(stone, 0, ridge + 0.13 / cos, 0, 0.3, 0.06, along, SLATE, 0.02);
  // The ridge beam, its head in both decks: it shuts the line they meet on.
  box(wood, 0, ridge - 0.09, 0, 0.1, 0.22, along - 0.06, DARK, 0.01);

  // The chimney: bonded courses, a corbelled crown, a slab on four piers.
  const cs = Math.min(0.9, Math.max(0.55, width * 0.13)),
    cx = (rand() < 0.5 ? -1 : 1) * (cs / 2 + 0.3),
    foot = ridge - Math.abs(cx) * tan - 0.4,
    crown = ridge + 0.7,
    rows = Math.max(1, Math.round((crown - foot) / 0.17)),
    course = (crown - foot) / rows;
  within([move(cx, 0, (rand() - 0.5) * depth * 0.4)], () => {
    for (let r = 0; r < rows; r++) {
      const cut = (rand() - 0.5) * cs * 0.4,
        y = foot + (r + 0.5) * course;
      butted(2, () => {
        for (const s of [-1, 1]) {
          const c = (cut + (s * cs) / 2) / 2,
            len = cs / 2 - s * cut;
          box(
            stone,
            r % 2 ? 0 : c,
            y,
            r % 2 ? c : 0,
            r % 2 ? cs : len,
            course,
            r % 2 ? len : cs,
            mix(STONE, STONE2),
            0.03,
          );
        }
      });
    }
    // A core within the stones, from inside the roof to inside the crown.
    box(
      stone,
      0,
      (foot + crown + 0.03) / 2,
      0,
      cs - 0.09,
      crown + 0.03 - foot,
      cs - 0.09,
      IRON,
      0.005,
    );
    for (const i of [0, 1])
      box(
        stone,
        0,
        crown + 0.035 + i * 0.07,
        0,
        cs + 0.1 + i * 0.1,
        0.07,
        cs + 0.1 + i * 0.1,
        STONE2,
        0.02,
      );
    box(stone, 0, crown + 0.15, 0, cs * 0.6, 0.02, cs * 0.6, IRON, 0.002);
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        box(
          stone,
          x * (cs / 2 - 0.02),
          crown + 0.22,
          z * (cs / 2 - 0.02),
          0.11,
          0.16,
          0.11,
          STONE,
          0.02,
        );
    box(stone, 0, crown + 0.335, 0, cs + 0.26, 0.07, cs + 0.26, STONE, 0.03);
    const heap = Math.min(0.3, snow * 0.7);
    if (snow)
      box(
        white,
        0,
        crown + 0.36 + heap / 2,
        0,
        cs + 0.2,
        heap,
        cs + 0.2,
        SNOW,
        1,
      );
  });

  const mesh = (b: Bucket, name: string, material: () => THREE.Material) => {
    if (!b.i.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(b.p, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(b.n, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(b.c, 3));
    geometry.setIndex(b.i);
    const part = new THREE.Mesh(geometry, material());
    part.name = "cottage-" + name;
    group.add(part);
    return part;
  };
  const lit3 = (roughness: number) => () =>
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness });
  mesh(wood, "wood", lit3(0.82));
  mesh(stone, "stone", lit3(0.95));
  mesh(white, "snow", lit3(0.9));
  mesh(
    glow,
    "glow",
    () =>
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
  );
  const light = mesh(
    spill,
    "spill",
    () =>
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
  );
  if (light) light.renderOrder = 1;
  group.position.set(...((values.get("position") ?? [0, 0, 0]) as Triple));
  group.rotation.y = num("yaw") * Math.PI;
  return { object: group, effect: undefined };
}
