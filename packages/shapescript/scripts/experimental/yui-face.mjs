import * as T from "three";
const { abs, sqrt, exp, sin, cos, PI, max, min } = Math;
const bell = (x, y = 0) => exp(-x * x - y * y);
const color = (c) => new T.Color(c);
// y, half width, front plane, rear depth in portrait units.
const rings = [
  [-99, 0.12, 71, -70.8],
  [-98, 8, 80, -55],
  [-95, 15, 86, -35],
  [-90, 23, 87, -25],
  [-83, 34, 87, -7],
  [-77, 42, 86, 6],
  [-68, 49, 87, 24],
  [-56, 55, 90, 43],
  [-40, 60, 88, 66],
  [-22, 62, 86, 80],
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
function relief(x, y) {
  const a = abs(x);
  return (
    9.1 * bell(x / 7.1, (y + 22) / 23) +
    10.8 * bell(x / 9, (y + 34.2) / 8.9) +
    5.9 * bell((a - 9.6) / 4.4, (y + 36.4) / 5.4) -
    1.6 * bell((a - 6) / 2.8, (y + 39.8) / 1.65) +
    1.1 * bell((a - 4) / 2.7, (y + 47) / 6) -
    6.3 * bell((a - 29) / 21, (y - 1) / 11) +
    2.5 * bell((a - 32) / 24, (y - 16) / 9) +
    6 * bell((a - 37) / 21, (y + 20) / 22) +
    4.7 * bell(x / 22, (y + 57) / 14) -
    1.25 * bell(x / 15, (y + 72) / 5) -
    2.1 * bell((a - 21.5) / 5, (y + 58) / 4)
  );
}
function front(x, y) {
  const [, w, f, r] = section(y);
  return (
    (f - r) / 2 + ((f + r) / 2) * sqrt(max(0, 1 - (x / w) ** 2)) + relief(x, y)
  );
}
function patch(parent, nu, nv, material, fn, dynamic = false) {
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
  parent.add(mesh);
  function update() {
    for (let j = 0, k = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++, k++) {
        const [x, y, z, c] = fn(i / nu, j / nv);
        pos.setXYZ(k, x, y, z);
        tint.setXYZ(k, c.r, c.g, c.b);
      }
    pos.needsUpdate = tint.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }
  if (!dynamic) {
    update();
    if (material.map) {
      const uv = new T.Float32BufferAttribute(
        new Float32Array(pos.count * 2),
        2,
      );
      for (let i = 0; i < pos.count; i++)
        uv.setXY(i, 0.5 + pos.getX(i) / 160, 0.5 + pos.getY(i) / 160);
      geo.setAttribute("uv", uv);
    }
  }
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
    const grain = (random() + random() - 1) * 17;
    data.set([247 + grain, 245 + grain, 244 + grain, 255], 4 * i);
  }
  for (let i = 0; i < 410; i++) {
    const x = (i % 2 ? 1 : -1) * (random() * 53),
      y = -8 - random() * 23 - abs(x) * 0.18;
    const cx = n * (0.5 + x / 160),
      cy = n * (0.5 + y / 160);
    const r = 0.45 + random() ** 2 * 1.86,
      f = (0.018 + 0.27 * random() ** 3) * bell((y + 21) / 17);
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
    [22, -4.37, 0.89, 1.65],
    [25, -4.83, 3.6, 2.45],
    [28, -5.35, 5.4, 2.5],
    [32, -6.15, 6.46, 3.97],
    [36, -6.25, 6.06, 4.1],
    [40, -5.7, 4.76, 5.54],
    [43, -4.35, 3.36, 6.72],
    [45, -4.47, 1.1, 5.7],
    [47.79, -2.85, -2.85, 5.1],
  ],
  [
    [14.9, -3.4, -3.4, 0.2],
    [16.7, -3.25, 0.5, 1.25],
    [19, -2.8, 4.1, 1.65],
    [22, -3.98, 6.35, 2.15],
    [25, -4.4, 7.13, 3.32],
    [29, -3.93, 7.44, 3.6],
    [33, -3.83, 7.6, 3.5],
    [37, -2.77, 6.8, 4],
    [40, -1.65, 6.5, 3.46],
    [42.4, 0.35, 4.76, 3.1],
    [45, 2.298, 2.298, 3.1],
  ],
];
// Upper vermilion border, lip seal and lower vermilion border.
const lips = [
  [-21.5, -59.67, -59.67, -59.67],
  [-18, -59.95, -60.54, -62.376],
  [-14, -58.65, -61, -64.89],
  [-10, -56.8, -61.23, -68.0],
  [-5, -54.3, -61.28, -69.96],
  [0, -54.7, -61, -71.35],
  [5, -54.2, -60.57, -70.2],
  [10, -54.9, -59.75, -68.4],
  [15, -56.52, -59.0, -64.3],
  [19, -57.02, -57.8, -59.48],
  [23.7, -55.59, -55.59, -55.59],
];
export function addFace(head) {
  const skin = color(0xf3bd98),
    blush = color(0xe68673),
    shadow = color(0x944439),
    ink = color(0x271512);
  function complexion(x, y) {
    const a = abs(x);
    const c = skin
      .clone()
      .lerp(
        blush,
        0.46 * bell((a - 39) / 23, (y + 23) / 20) +
          0.32 * bell(x / 13, (y + 34) / 9),
      )
      .lerp(
        shadow,
        0.42 * bell((a - 31) / 20, (y - 4) / 12) +
          0.12 * bell((a - 28) / 19, (y + 7) / 4) +
          0.61 * bell((a - 22) / 4, (y + 58) / 4) +
          0.27 * bell(x / 15, (y + 67) / 5) +
          0.18 * bell(x / 14, (y + 40) / 4),
      );
    const shade =
      1 -
      0.45 * bell((x + 43) / 13, (y - 1) / 14) -
      0.23 * bell((x - 44) / 7, (y - 4) / 7) -
      0.23 * bell((a - 22) / 4, (y + 58) / 3) -
      0.23 * bell((a - 58) / 10, (y - 1) / 56) -
      0.05 * bell(x / 18, (y + 43) / 5) -
      0.1 * bell(x / 18, (y + 74) / 4);
    c.multiplyScalar(max(0.14, shade) * (1 + 0.013 * sin(x * 772 + y * 849)));
    return c;
  }
  patch(head, 200, 145, { roughness: 0.53, map: pigment() }, (u, v) => {
    const t = (u - 0.5) * PI * 2,
      y = 203 * v - 99,
      [, w, f, r] = section(y),
      x = w * sin(t),
      z = (f - r) / 2 + ((f + r) / 2) * cos(t);
    if (cos(t) <= 0) return [x, y, z, skin];
    return [x, y, z + relief(x, y), complexion(x, y)];
  });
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
      const x = 61 + 10 * w * d + 4 * h * d + 5 * rim + 2 * inner;
      const y = -18 + 21 * h * d;
      const z = -10 + 16 * w * d + 4 * rim + 2 * inner - 6 * h * d;
      const c = skin
        .clone()
        .lerp(
          shadow,
          0.78 * (1 - 0.88 * rim - 0.35 * inner) * (0.86 + 0.14 * h),
        );
      return [s * x, y, z, c];
    });
    oval(s * 64, -23, 0, 3, 5, 4, 0xd48d66);
    oval(s * 64, -37, -1, 5.3, 7, 6, skin);
    oval(s * 66, -38, 4, 3.3, 3.35, 3.1, 0xdda64b);
    oval(s * 67, -37, 6, 1, 1, 1, 0xfff3d1);
    oval(
      s * 6.75,
      -39.6,
      front(6.8, -39.6) + 0.28,
      2.03,
      0.79,
      0.48,
      0x774135,
    ).rotation.z = 0.21 * s;
    function edge(u, v) {
      const [width, low, high, lash] = contour(lids[s < 0 ? 0 : 1], u);
      const arc = sin(u * PI),
        x = s * width,
        shut = max(blink, s === 1 ? wink : 0);
      const y =
        low +
        smile * 2.8 +
        (high - low + open * 2 * arc) * v * (1 - shut) +
        shut * arc * (smile * 7 + 1);
      const z =
        front(x, y) + 0.4 + arc * (1.8 + (1 - shut) * 3.6 * sin(v * PI));
      return [x, y, z, lash];
    }
    moving(
      70,
      32,
      (u, v) => {
        const [x, y, z] = edge(u, v),
          dx = abs(x) - 29.99 + s * 1.42 - s * gaze * 5,
          dy = y - 1.82 - s * 0.78;
        const r = Math.hypot(dx, dy);
        const c = color(0xead5c9).lerp(
          color(0x64392e),
          min(0.99, v ** 1.75 * 0.88 + 0.97 * (2 * u - 1) ** 4),
        );
        const iris = ink
          .clone()
          .lerp(
            color(0x9e6035),
            min(1, max(0, 0.36 - dy * 0.066)) *
              (0.85 + 0.15 * cos(Math.atan2(dy, dx) * 28)) *
              T.MathUtils.smoothstep(6.52 - r, 0, 0.91),
          );
        iris.lerp(color(0x080504), T.MathUtils.smoothstep(4.21 - r, 0, 0.8));
        c.lerp(iris, T.MathUtils.smoothstep(7.87 - r, 0, 0.92));
        c.multiplyScalar(
          (1 - 0.31 * v ** 3) *
            (s < 0 ? 0.77 : 1) *
            (1 - 0.41 * bell(u / 0.176)) *
            (1 - (s < 0 ? 0.94 : 0.75) * bell((1 - u) / (s < 0 ? 0.29 : 0.22))),
        );
        c.lerp(
          color(0xffffff),
          bell((dx - s * (s < 0 ? 3.14 : 1.72)) / 0.79, (dy - 2.26) / 0.76) +
            0.055 * bell((dx + s * 3) / 0.76, (dy - 2) / 0.8),
        );
        return [x, y, z, c];
      },
      { roughness: 0.98 },
    );
    for (const top of [0, 1]) {
      // Sculpt a fold between the rim and the orbital socket.
      moving(42, 9, (u, v) => {
        const [x, y, z] = edge(u, top),
          arc = sin(u * PI) ** 0.55;
        const b = y + (top ? 1 : -1) * v * (top ? 10 : 8) * (0.12 + 0.88 * arc);
        const dz = top
          ? (z - front(x, y)) * (1 - v) + arc * 1.32 * sin(v * PI * 1.43)
          : (z - front(x, y)) * (1 - v) ** 3;
        const tint = top
          ? 0.28 + 0.7 * bell((v - 0.59) / 0.08) + 0.12 * (1 - v)
          : 0.035 + (0.35 + 0.52 * u ** 4) * bell(v / 0.35);
        return [
          x,
          b,
          front(x, b) + dz - (top ? 0.29 : 0.08) * v ** 3,
          complexion(x, b)
            .lerp(shadow, tint * (1 - v ** 2))
            .multiplyScalar(
              1 - (s < 0 ? 0.87 : 0.27) * bell((u - 0.91) / 0.22, v / 0.76),
            ),
        ];
      });
      moving(48, 3, (u, v) => {
        const [x, y, z, lash] = edge(u, top);
        return [
          x,
          y + (v - 0.04) * (top ? lash : -0.44),
          front(x, y + (v - 0.04) * (top ? lash : -0.44)) +
            z -
            front(x, y) +
            (top ? 0.68 : 0.12) +
            sin(v * PI) * (top ? 0.45 : 0.038),
          top ? ink.clone().lerp(shadow, 0.24 * v ** 4) : color(0xc3826c),
        ];
      });
    }
    for (let i = 0; i < 8; i++)
      moving(6, 2, (u, v) => {
        const [x, y, z] = edge(0.63 + i * 0.052, 1);
        return [
          x + s * u * (2 + (3.25 * i) / 7),
          y + u * (2.38 + 0.85 * cos(i)) + u * u * 0.2 + v * 1.5 * (1 - u),
          z + 0.66 - u * 2,
          ink,
        ];
      });
    moving(44, 6, (u, v) => {
      const x = s * (10 + 41 * u),
        y =
          20.6 +
          4.84 * sin(PI * u) +
          1.3 * u -
          4 * u ** 6 +
          6 * open +
          2 * smile +
          s * 0.7 +
          (v - 0.5) * 7.1 * (1 - u ** 2) * (0.26 + 0.74 * min(1, u * 8));
      const c = color(0x3d231c).lerp(
        skin,
        0.018 +
          0.29 * (2 * v - 1) ** 4 +
          0.05 * cos(u * 79 - v * 5) +
          0.24 * bell(u / 0.16),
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
      (1 - a * a) * (0.53 + open * 9) + 0.5 * sin(PI * u) ** 0.21,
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
      color(0x6c2f23)
        .multiplyScalar(0.5 + 0.5 * sin(u * PI))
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
          1.26 * v ** 2 +
          (s < 0 ? 0.64 : 0.88) * sin(PI * u) * sin(v * PI),
        color(s < 0 ? 0xef927e : 0xc76954)
          .lerp(skin, v ** (s < 0 ? 5.4 : 3.2) * 0.85)
          .lerp(
            color(0x9f6a59),
            s < 0 ? 0.94 * bell((x + 18) / 4, v / 0.75) : 0,
          )
          .lerp(
            color(0xffe5ca),
            s < 0 ? 0.63 * bell((x - 7.9) / 1.48, (v - 0.26) / 0.126) : 0,
          ),
      ];
    });
  return (state) => {
    ({ blink = 0, smile = 0, open = 0, wink = 0, gaze = 0 } = state);
    for (const update of updates) update();
  };
}
