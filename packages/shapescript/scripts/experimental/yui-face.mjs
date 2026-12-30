import { fitDepth } from "./yui-depth.mjs";
import * as T from "three";
const { abs, sqrt, exp, sin, cos, PI, max, min } = Math;
const bell = (x, y = 0) => exp(-x * x - y * y);
const color = (c) => new T.Color(c);
// y, half width, front plane, rear depth in portrait units.
const rings = [
  [-97.9, 0.12, 71, -70.8],
  [-97, 9.6, 78, -55],
  [-94, 18.1, 83, -35],
  [-89, 25.4, 85, -25],
  [-83, 34.5, 85.8, -7],
  [-77, 41.2, 86, 6],
  [-68, 48, 87.4, 24],
  [-56, 54.6, 89, 43],
  [-40, 59, 88, 66],
  [-22, 61, 86, 80],
  [0, 63, 83, 94],
  [23, 64, 86, 96],
  [46, 62, 80, 88],
  [65, 57, 67, 75],
  [86, 40, 48, 55],
  [100, 18, 23, 30],
  [104, 0.1, -5, 5.2],
];
function section(y) {
  let i = 0;
  while (i < rings.length - 2 && rings[i + 1][0] < y) i++;
  const a = rings[max(0, i - 1)],
    b = rings[i],
    c = rings[i + 1],
    d = rings[min(i + 2, rings.length - 1)];
  const t = (y - b[0]) / (c[0] - b[0]);
  return b.map(
    (v, k) =>
      v +
      (c[k] - v) * t * t * (3 - 2 * t) +
      0.5 * t * (1 - t) * ((c[k] - a[k]) * (1 - t) - (d[k] - v) * t),
  );
}
function sculpt(x, y) {
  const a = abs(x);
  return (
    8.4 * bell(x / 7.5, (y + 22) / 23) +
    11.45 * bell(x / 9.5, (y + 32.9) / 8.7) +
    5.9 * bell((a - 9.5) / 3.75, (y + 36.4) / 5.4) -
    1.33 * bell((a - 6) / 2.8, (y + 39.8) / 1.65) +
    0.75 * bell((a - 4) / 2.7, (y + 47) / 6) -
    6.3 * bell((a - 29) / 21, (y - 1) / 11) +
    2.5 * bell((a - 32) / 24, (y - 16) / 9) +
    5.9 * bell((a - 37) / 21, (y + 20) / 22) +
    0.82 * bell((a - 46) / 11, (y + 14) / 15) +
    4.35 * bell(x / 22, (y + 57) / 14) +
    1.1 * bell(x / 13, (y + 68) / 3.2) -
    2.5 * bell(x / 10, (y + 61) / 2.65) -
    1.25 * bell(x / 15, (y + 72) / 5) -
    1.17 * bell((a - 21.5) / 5, (y + 58) / 4)
  );
}
const correction = new URLSearchParams(globalThis.location?.search).has(
  "sculptOnly",
)
  ? () => 0
  : fitDepth((x, y) => {
      const [, w, f, r] = section(y);
      const u = Math.min(0.85, abs(x) / w);
      return f + (f + r) * 0.5 * (sqrt(1 - u * u) - 1) + sculpt(x, y);
    });
function relief(x, y) {
  const blend =
    0.68 *
    (1 - 0.58 * bell(x / 5, (y + 35) / 16)) *
    T.MathUtils.smoothstep(y, -88, -64) *
    T.MathUtils.smoothstep(56 - abs(x), 0, 18) *
    T.MathUtils.smoothstep(34 - y, 0, 22);
  return sculpt(x, y) + blend * correction(x, y);
}
function front(x, y) {
  const [, w, f, r] = section(y);
  return (
    (f - r) / 2 + ((f + r) / 2) * sqrt(max(0, 1 - (x / w) ** 2)) + relief(x, y)
  );
}
function patch(parent, nu, nv, material, fn, dynamic = false, omit) {
  const geo = new T.BufferGeometry(),
    idx = [];
  const pos = new T.Float32BufferAttribute(
    new Float32Array((nu + 1) * (nv + 1) * 3),
    3,
  );
  const tint = pos.clone();
  geo.setAttribute("position", pos);
  geo.setAttribute("color", tint);
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      if (omit?.(i, j)) continue;
      const a = i + j * (nu + 1),
        b = a + nu + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  geo.setIndex(idx);
  const mesh = new T.Mesh(
    geo,
    new T.MeshStandardMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      roughness: 0.67,
      ...material,
    }),
  );
  mesh.userData.diffuseSkin = !material.userData?.eye;
  parent.add(mesh);
  const uv = material.map
    ? new T.Float32BufferAttribute(new Float32Array(pos.count * 2), 2)
    : null;
  if (uv) geo.setAttribute("uv", uv);
  function update() {
    for (let j = 0, k = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++, k++) {
        const [x, y, z, c] = fn(i / nu, j / nv);
        // The jaw sits slightly to the right below the cheekbones.
        const jaw =
          T.MathUtils.smoothstep(-y, 22, 73) *
          T.MathUtils.smoothstep(abs(x), 14, 42);
        pos.setXYZ(k, x + jaw * (x < 0 ? 4.1 : 1.8), y, z);
        uv?.setXY(k, 0.5 + x / 160, 0.5 + y / 210);
        tint.setXYZ(k, c.r, c.g, c.b);
      }
    pos.needsUpdate = tint.needsUpdate = true;
    if (uv) uv.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }
  if (!dynamic) update();
  return update;
}
// Pigment on the skin rather than tiny protruding spheres. Keep the same
// mottling between views, expressions and GLB export.
function pigment() {
  const n = 384,
    data = new Uint8ClampedArray(n * n * 4);
  let seed = 7347;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < n * n; i++) {
    const grain = (random() + random() - 1) * 32;
    data.set([247 + grain, 245 + grain, 244 + grain, 255], 4 * i);
  }
  for (let i = 0; i < 410; i++) {
    const x = (i % 2 ? 1 : -1) * (random() * 53),
      y = -8 - random() * 23 - abs(x) * 0.18;
    const cx = n * (0.5 + x / 160),
      cy = n * (0.5 + y / 210);
    const r = 0.66 + random() ** 2 * 1.83,
      f = (0.034 + 0.32 * random() ** 3) * bell((y + 21) / 17);
    for (let a = Math.floor(cx) - 5; a <= cx + 5; a++)
      for (let b = Math.floor(cy) - 5; b <= cy + 5; b++) {
        const depth = f * bell((a - cx) / r, (b - cy) / r);
        for (let k = 0; k < 3; k++)
          data[(a + n * b) * 4 + k] *= 1 - depth * (k === 0 ? 0.71 : 1.36);
      }
  }
  const t = new T.DataTexture(new Uint8Array(data.buffer), n, n);
  t.generateMipmaps = true;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}
// Cubic interpolation of artist landmarks in head space. Each row holds
// horizontal position followed by the heights of the corresponding curves.
function contour(rows, u) {
  const a = u * (rows.length - 1),
    i = Math.min(rows.length - 2, Math.floor(a)),
    t = a - i;
  const b = rows[i],
    c = rows[i + 1],
    prev = rows[max(0, i - 1)],
    next = rows[min(rows.length - 1, i + 2)];
  return b.map(
    (v, k) =>
      v +
      (c[k] - v) * t * t * (3 - 2 * t) +
      0.5 * t * (1 - t) * ((c[k] - prev[k]) * (1 - t) - (next[k] - v) * t),
  );
}
// Inner to outer canthus, lower rim, upper rim, lash thickness.
const lids = [
  [
    [18.5, -4.61, -4.61, 0.23],
    [20, -4.57, -1.89, 1.15],
    [22, -4.37, 1.6, 1.82],
    [25, -4.83, 4.23, 2.65],
    [28, -5.35, 5.4, 2.5],
    [32, -6.15, 6.29, 3.68],
    [36, -5.85, 5.88, 3.67],
    [40, -5.2, 4.25, 5.12],
    [43, -3.28, 4.22, 4.7],
    [45, -3.8, 1.8, 4.5],
    [47.79, -2.85, -2.85, 5.1],
  ],
  [
    [14.9, -3.4, -3.4, 0.2],
    [16.7, -3.25, 0.84, 1.53],
    [19, -2.8, 4.22, 1.96],
    [22, -3.98, 6.47, 2.51],
    [25, -4.4, 7.23, 3.85],
    [29, -3.93, 7.59, 4.08],
    [33, -4.23, 7.6, 3.95],
    [37, -3.18, 6.8, 4],
    [40, -1.88, 6.5, 3.46],
    [42.4, 0.14, 4.87, 3.1],
    [45, 1.97, 1.97, 3.1],
  ],
];
// Upper vermilion border, lip seal and lower vermilion border.
const lips = [
  [-21.5, -59.67, -59.67, -59.67],
  [-18, -59.16, -60.34, -62.94],
  [-14, -57.93, -61, -65.21],
  [-10, -56.2, -61.23, -68.0],
  [-5, -53.89, -61.28, -69.48],
  [0, -54.7, -61, -71.1],
  [5, -54.2, -60.97, -69.65],
  [10, -54.9, -59.75, -68.02],
  [15, -56.52, -59.0, -63.71],
  [19, -57.02, -57.8, -59.84],
  [23.7, -55.59, -55.59, -55.59],
];
export function addFace(head) {
  const skin = color(0xf1bb96),
    blush = color(0xe68673),
    shadow = color(0x944439),
    ink = color(0x201509);
  function complexion(x, y) {
    const sgn = Math.sign(x);
    const a = abs(x);
    const c = skin
      .clone()
      .lerp(
        blush,
        0.2 * bell((a - 13) / 6, (y + 57) / 3.8) +
          0.43 * bell((a - 39) / 23, (y + 23) / 20) +
          0.39 * bell(x / 13, (y + 34) / 9),
      )
      .lerp(
        shadow,
        0.43 * bell((a - 28) / 21, (y - 8) / 9) +
          (0.36 + sgn * 0.093) * bell((a - 27) / 15, (y + 8.5) / 3.3) +
          0.43 * bell((a - 22) / 4, (y + 58) / 4) +
          0.27 * bell(x / 15, (y + 67) / 5) +
          0.19 * bell(x / 11, (y + 40) / 3.4),
      );
    const shade =
      1 -
      0.59 * bell((x + 47) / 14, (y - 12) / 16) -
      0.02 * bell((x - 44) / 7, (y - 4) / 7) -
      0.2 * bell((a - 22) / 3, (y + 58) / 3) -
      0.045 * bell((a - 58) / 10, (y - 1) / 56) -
      0.05 * bell(x / 18, (y + 43) / 5) -
      0.15 * bell(x / 18, (y + 73) / 5) -
      0.13 * bell(x / 19, (y + 93) / 7) -
      0.35 * bell((a - 12) / 1.6, (y + 37) / 4) +
      0.58 * bell((x - 3) / 3, (y + 33) / 2.2) -
      0.11 * bell((x + 9) / 9, (y + 22) / 28) +
      0.33 * bell(x / 5, (y + 25) / 16) +
      0.26 * bell((x + 6) / 6, (y + 34) / 5) +
      0.16 * bell((x - 14) / 4, (y + 32) / 9) +
      0.17 * bell((x + 33) / 14, (y + 27) / 13) +
      0.36 * bell((x - 52) / 12, (y + 20) / 31) -
      0.36 * bell((x + 54) / 7, (y + 6) / 22) -
      0.16 * bell((x - 4) / 8, (y + 43) / 4);
    c.multiplyScalar(max(0.14, shade) * (1 + 0.024 * sin(x * 772 + y * 849)));
    return c;
  }
  // Cut both sockets from the head grid. The outer row of each orbital
  // patch lands exactly on the perimeter of the removed quads.
  const inner = 5,
    outer = 29,
    mid = 70,
    half = 12;
  const omitSocket = (i, j) => {
    const col = abs(i + 0.5 - 100);
    return col > inner && col < outer && abs(j + 0.5 - mid) < half;
  };
  const skinMaterial = { roughness: 0.52, map: pigment() };
  patch(
    head,
    200,
    145,
    skinMaterial,
    (u, v) => {
      const t = (u - 0.5) * PI * 2,
        y = 201.9 * v - 97.9,
        [, w, f, r] = section(y),
        x = w * sin(t),
        z = (f - r) / 2 + ((f + r) / 2) * cos(t);
      // Lift the mandibular angle behind the chin while retaining the frontal outline.
      const lift =
        14 *
        T.MathUtils.smoothstep(-y, 46, 96) *
        T.MathUtils.smoothstep(75 - z, 0, 86);
      if (cos(t) <= 0) return [x, y + lift, z, skin];
      return [x, y + lift, z + relief(x, y), complexion(x, y)];
    },
    false,
    omitSocket,
  );
  function oval(x, y, z, w, h, d, c) {
    const m = new T.Mesh(
      new T.SphereGeometry(1, 20, 14),
      new T.MeshStandardMaterial({ color: c, roughness: 0.45 }),
    );
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    head.add(m);
    return m;
  }

  const updates = [];
  let blink, smile, open, wink, gaze;
  const moving = (nu, nv, fn, mat = {}) =>
    updates.push(patch(head, nu, nv, mat, fn, true));
  for (const s of [-1, 1]) {
    // Cartilage winds around an inset concha, with the lobe sweeping forward.
    patch(head, 40, 18, {}, (u, v) => {
      const a = 2 * PI * u,
        h = cos(a),
        w = sin(a),
        d = v * (1 + 0.14 * h);
      const rim = bell((v - 0.79) / 0.16),
        inner = bell((v - 0.48) / 0.11);
      const x = 66 + 4.3 * w * d + 3 * h * d + 6.6 * rim + 3.5 * inner;
      const y = -18 + 21 * h * d;
      const z = -10 + 17 * w * d + 4 * rim + 2 * inner - 6 * h * d;
      const c = skin
        .clone()
        .lerp(
          shadow,
          0.93 * (1 - 0.92 * rim - 0.35 * inner) * (0.86 + 0.14 * h),
        );
      return [s * x, y, z, c];
    });
    oval(s * 62, -19, -11, 8, 20, 9, 0xa45940);
    oval(s * 67, -23, 0, 3, 5, 4, 0xd48d66);
    oval(s * 65, -35, -6, 7.6, 8.6, 7, skin);
    oval(s * 67, -38, 4, 2.7, 2.8, 2.8, 0xdda64b);
    oval(s * 68, -37, 6.1, 1, 1, 1, 0xfff3d1);
    // Taper the nostril shadow into the alar fold along the nose surface.
    patch(head, 20, 10, {}, (u, v) => {
      const t = 2 * u - 1,
        x = s * (6.15 + 3.8 * t);
      const y = -39.7 + 0.42 * t - 0.78 * t * t + (2 * v - 1) * 2.15;
      const weight = bell(t / 0.74, (v - 0.5) / 0.255);
      return [
        x,
        y,
        front(x, y) + 0.28 + 0.23 * weight,
        complexion(x, y).lerp(color(0x501c0c), min(1, 1.35 * weight)),
      ];
    });
    function edge(u, v) {
      const [width, low, high, lash] = contour(lids[s < 0 ? 0 : 1], u);
      const arc = sin(u * PI),
        x = s * width,
        shut = max(blink, s === 1 ? wink : 0);
      const y =
        low +
        smile * 2.8 +
        (high - low + ((s < 0 ? 0.31 : 0.52) + open * 2) * arc) *
          v *
          (1 - shut) +
        shut * arc * (smile * 7 + 1);
      const z = front(x, y) + 0.24 + arc * (1.36 + 1.25 * u);
      return [x, y, z, lash];
    }
    // Recess the limbus behind the lash line. The cornea bows forward
    // and faces the viewer at the iris instead of following the temple.
    function globe(u, v) {
      const [x, y, z] = edge(u, v);
      const span = sin(PI * u) * (1 - max(blink, s === 1 ? wink : 0));
      const dome = 4 * v * (1 - v) * span;
      const axis = abs(x) - 29.84 + s * 1.83 - s * gaze * 5;
      return [
        x,
        y,
        z - 2.2 * span + dome * (3.66 + 0.35 * axis * bell(axis / 11)),
      ];
    }
    moving(
      72,
      30,
      (u, v) => {
        const [x, y, z] = globe(u, v),
          dx = abs(x) - 29.84 + s * 1.83 - s * gaze * 5,
          dy = y - 1.85 - s * 0.88;
        const r = Math.hypot(dx, dy);
        const c = color(0xffe5dc).lerp(
          color(0x64392e),
          min(0.99, v ** 1.75 * 0.88 + 0.97 * (2 * u - 1) ** 4),
        );
        // Pigment, warm lower crescent and the dark limbal ring follow
        // the pupil. Keep corneal reflections independent of those bands.
        const radial = Math.atan2(dy, dx);
        const fiber =
          1 + 0.13 * cos(radial * 23 + sin(r * 2)) + 0.08 * sin(radial * 47);
        const lower = T.MathUtils.smoothstep(1 - dy, 0, 7);
        const crescent = bell((r - 5.28) / 1.25) * lower;
        const iris = color(0x24140c).lerp(
          color(0x925025),
          (0.13 + 0.26 * lower + 0.21 * crescent) * fiber,
        );
        iris.add(
          color(0xffb764).multiplyScalar(
            0.046 * bell((dx + 0.36) / 3.1, (dy + 4.9) / 0.85),
          ),
        );
        iris.lerp(color(0x160a07), T.MathUtils.smoothstep(r, 5.6, 6.61));
        iris.lerp(color(0x060301), T.MathUtils.smoothstep(4.18 - r, 0, 0.92));
        c.lerp(iris, T.MathUtils.smoothstep(7.93 - r, 0, 0.92));
        c.multiplyScalar(
          (1 - 0.36 * v ** 3) *
            (s < 0 ? 1.03 : 0.77) *
            (1 - 0.83 * bell(u / 0.236)) *
            (1 - (s < 0 ? 0.63 : 0.18) * bell((1 - u) / (s < 0 ? 0.24 : 0.18))),
        );
        // The lid occludes the sclera. Keep the two studio reflections
        // on the corneal surface, independent of the iris pigment.
        const lid = bell((v - 1) / 0.26) + 0.33 * bell(v / 0.16);
        c.multiplyScalar(1 - 0.45 * lid);
        const glint = bell((dx * s - 2.78) / 0.82, (dy - 1.66) / 0.66);
        const softbox = bell((dx * s + 1.42) / 2.3, (dy - 2.72) / 0.64);
        const rim = bell((r - 6.38) / 0.38, (dy + 5) / 2.65);
        c.add(
          color(0xfff6e8).multiplyScalar(
            1.82 * glint +
              0.05 * softbox +
              0.014 * rim +
              0.21 * bell((dx * s - 1.05) / 0.59, (dy - 1.49) / 0.46),
          ),
        );
        return [x, y, z, c];
      },
      { roughness: 0.78, userData: { eye: true } },
    );
    for (const top of [0, 1]) {
      moving(72, 4, (u, v) => {
        const [x, y, z] = edge(u, top);
        const back = globe(u, top)[2];
        return [
          x,
          y,
          z + (back - z) * v,
          top ? ink : color(0xb9775e).lerp(shadow, v),
        ];
      });
      // Fan from both moving lids into the static brow and cheek.
      moving(
        48,
        14,
        (u, v) => {
          const [x, y, z] = edge(u, top);
          const k = u * 48;
          const col = inner + max(0, min(outer - inner, k - half));
          const row = mid + (top ? 1 : -1) * min(half, k, 48 - k);
          const by = (201.9 * row) / 145 - 97.9;
          const bx = s * section(by)[1] * sin((col * PI) / 100);
          const a = x + (bx - x) * v,
            b = y + (by - y) * v;
          const arc = sin(PI * u) ** 0.55,
            t = abs(b - y) / (top ? 10 : 8);
          const fade = 1 - T.MathUtils.smoothstep(v, 0.38, 1);
          const bulge = top ? arc * 1.55 * sin(min(PI, t * PI * 1.33)) : 0;
          const dz =
            ((z - front(x, y)) * max(0, 1 - t) ** (top ? 1 : 3) + bulge) * fade;
          const tint = top
            ? 0.07 + 0.54 * arc * bell((t - 0.55) / 0.11) + 0.12 * (1 - v)
            : 0.058 +
              (0.38 + 0.5 * u ** 4) * bell(t / 0.26) +
              (s > 0 ? 0.23 * bell((u - 0.7) / 0.16, t / 0.36) : 0);
          return [
            a,
            b,
            front(a, b) + dz,
            complexion(a, b)
              .lerp(shadow, tint * fade)
              .multiplyScalar(
                1 -
                  (s < 0 ? 0.62 : 0.23) *
                    bell((u - 0.91) / 0.22, v / 0.51) *
                    fade,
              ),
          ];
        },
        skinMaterial,
      );
      moving(48, 3, (u, v) => {
        const [x, y, z, lash] = edge(u, top);
        return [
          x,
          y + (v - 0.04) * (top ? lash : -0.44),
          front(x, y + (v - 0.04) * (top ? lash : -0.44)) +
            z -
            front(x, y) +
            (top ? 0.94 : 0.12) +
            sin(v * PI) * (top ? 0.68 : 0.038),
          top ? ink.clone().lerp(shadow, 0.25 * v ** 3) : color(0xb9735c),
        ];
      });
    }
    // Tear meniscus between the lower lid and the sclera.
    moving(
      48,
      4,
      (u, v) => {
        const [x, y, z] = edge(u, 0);
        const span = sin(PI * u);
        return [
          x,
          y - 1.31 * v * span,
          z + 0.38 + 0.49 * sin(PI * v) * span,
          color(0xbd765b).lerp(
            color(0xffe8c8),
            0.65 * bell((u - 0.55) / 0.27, (v - 0.5) / 0.24),
          ),
        ];
      },
      { roughness: 0.23, userData: { eye: true } },
    );
    // Fold of the upper lid, tapering before both canthi.
    moving(52, 3, (u, v) => {
      const t = 0.105 + 0.808 * u;
      const [x, y, , lash] = edge(t, 1);
      const arc = sin(t * PI) ** 0.55;
      const width = sin(u * PI) ** 0.55;
      const h =
        1.4 + lash * 0.39 + arc * (1.25 + 1.48 * t) + (v - 0.5) * width * 1.06;
      const b = y + h;
      const k = h / (10 * (0.12 + 0.88 * arc));
      const z =
        front(x, b) +
        (0.4 + 1.8 * sin(t * PI)) * (1 - k) +
        arc * 1.7 * sin(k * PI * 1.33) -
        0.29 * k ** 3 +
        0.45;
      return [
        x,
        b,
        z,
        complexion(x, b).lerp(
          color(0x633222),
          width * (0.98 - 0.22 * abs(2 * v - 1)),
        ),
      ];
    });
    for (let i = 0; i < 8; i++)
      moving(6, 2, (u, v) => {
        const [x, y, z] = edge(0.61 + i * 0.055, 1);
        return [
          x + s * u * (1.89 + (3.56 * i) / 7),
          y +
            u * (4.19 - i * 0.46 + 0.7 * cos(i)) +
            u * u * 0.7 +
            v * 1.8 * (1 - u),
          z + 1.0 + sin(u * PI) * 1.2 + u * 2.6,
          ink,
        ];
      });
    moving(44, 6, (u, v) => {
      const x = s * (10.7 + 42 * u),
        y =
          22.1 +
          3.18 * sin(PI * u) +
          1.3 * u -
          5 * u ** 6 +
          6 * open +
          2 * smile +
          s * 0.55 +
          (v - 0.5) * 7.39 * (1 - u ** 2.75) * (0.54 + 0.46 * min(1, u * 11));
      const c = color(0x462619).lerp(
        skin,
        0.012 +
          0.56 * (2 * v - 1) ** 6 +
          0.024 * cos(u * 184 - v * 7 + sin(u * 51)) +
          0.34 * bell(u / 0.084),
      );
      return [x, y, front(x, y) + 0.54, c];
    });
  }
  function mouth(u) {
    const [x, upper, seal, lower] = contour(lips, u);
    const a = u * 2 - 1;
    return [
      x + 6 * a * smile,
      seal + 6 * smile * a * a,
      (1 - a * a) * (0.4 + open * 9) + 0.56 * sin(PI * u) ** 0.34,
      upper - seal,
      seal - lower,
    ];
  }
  moving(48, 8, (u, v) => {
    const [x, y, h] = mouth(u),
      b = y + (2 * v - 1) * h;
    return [
      x,
      b,
      front(x, b) + 1.35,
      color(0x462719)
        .multiplyScalar(0.52 + 0.48 * sin(u * PI))
        .lerp(color(0x842f1c), 0.86 * bell((u - 0.91) / 0.102))
        .lerp(
          color(0xffecdc),
          v > 0.72 ? T.MathUtils.smoothstep(open, 0.12, 0.35) : 0,
        ),
    ];
  });
  for (const s of [-1, 1])
    moving(52, 9, (u, v) => {
      const [x, y, h, upper, lower] = mouth(u),
        b = y + s * (h + v * (s < 0 ? lower : upper));
      return [
        x,
        b,
        front(x, b) +
          1.4 -
          1.26 * v ** 1.6 +
          (s < 0 ? 0.83 : 0.73) * sin(PI * u) * sin(v * PI),
        color(s < 0 ? 0xda7c69 : 0xc2634c)
          .lerp(skin, v ** (s < 0 ? 5.55 : 4.8) * 0.85)
          .lerp(
            color(0x9f6a59),
            s < 0
              ? 0.934 * bell((x + 18) / 3.85, v / 0.75)
              : 0.26 * bell((x + 14) / 4, v / 0.9),
          )
          .lerp(
            color(0xffe5ca),
            s < 0 ? 0.9 * bell((x - 7.6) / 1.4, (v - 0.31) / 0.11) : 0,
          ),
      ];
    });
  return (state) => {
    ({ blink = 0, smile = 0, open = 0, wink = 0, gaze = 0 } = state);
    for (const update of updates) update();
  };
}
