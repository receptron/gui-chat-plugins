import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as T from "three";
const { abs, sqrt, exp, sin, cos, PI, max, min } = Math;
const bell = (x, y = 0) => exp(-x * x - y * y);
const color = (c) => new T.Color(c);
// y, half width, front plane, rear depth in portrait units.
const rings = [
  [-99, 0.15, 77, -76.8],
  [-98, 10, 83, -69],
  [-95, 18, 86, -61],
  [-88, 29, 87, -44],
  [-78, 40, 85, -21],
  [-69, 48, 85, 4],
  [-55, 55, 86, 36],
  [-38, 60, 85, 62],
  [-21, 63, 84, 76],
  [0, 64, 82, 91],
  [23, 66, 83, 93],
  [46, 64, 78, 87],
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
    8 * bell(x / 8, (y + 24) / 21) +
    10 * bell(x / 9, (y + 33.5) / 8.3) +
    5.7 * bell((a - 9) / 5.5, (y + 36) / 5.6) -
    2 * bell((a - 6) / 2.6, (y + 39) / 1.6) +
    1.1 * bell((a - 4) / 2.7, (y + 47) / 6) -
    4.2 * bell((a - 30) / 19, (y - 3) / 12) +
    2.5 * bell((a - 32) / 24, (y - 16) / 9) +
    4.2 * bell((a - 38) / 22, (y + 22) / 19) +
    4 * bell(x / 21, (y + 58) / 12) -
    2 * bell(x / 15, (y + 72) / 5) -
    1.1 * bell((a - 22) / 4, (y + 58) / 4)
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
  if (!dynamic) update();
  return update;
}
export function addFace(head) {
  const skin = color(0xf1b791),
    blush = color(0xea8070),
    shadow = color(0x944439),
    ink = color(0x271512);
  function complexion(x, y) {
    const a = abs(x);
    const c = skin
      .clone()
      .lerp(
        blush,
        0.5 * bell((a - 43) / 20, (y + 24) / 15) +
          0.32 * bell(x / 13, (y + 34) / 9),
      )
      .lerp(
        shadow,
        0.45 * bell((a - 31) / 20, (y - 4) / 12) +
          0.12 * bell((a - 28) / 19, (y + 7) / 4) +
          0.34 * bell((a - 22) / 4, (y + 58) / 4) +
          0.27 * bell(x / 15, (y + 67) / 5) +
          0.18 * bell(x / 14, (y + 40) / 4),
      );
    const shade =
      1 -
      0.15 * bell((a - 58) / 10, (y - 1) / 56) -
      0.09 * bell(x / 18, (y + 43) / 5);
    c.multiplyScalar(shade * (1 + 0.013 * sin(x * 772 + y * 849)));
    return c;
  }
  patch(head, 220, 168, { roughness: 0.58 }, (u, v) => {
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
  const freckles = [];
  const updates = [];
  let blink, smile, open, wink, gaze;
  const moving = (nu, nv, fn, mat = {}) =>
    updates.push(patch(head, nu, nv, mat, fn, true));
  for (const s of [-1, 1]) {
    oval(s * 65, -21, 3, 11, 22, 11, skin).rotation.z = -0.22 * s;
    oval(s * 67, -19, 10, 7, 15, 5, shadow).rotation.z = -0.25 * s;
    oval(s * 65, -24, 13, 5, 8, 3, 0xd1906c);
    oval(s * 64, -40, 13, 3.3, 3.6, 3.5, 0xffc067);
    oval(s * 64 - 0.9, -39, 16, 1, 1, 1, 0xfff7cd);
    oval(
      s * 6.8,
      -39.6,
      front(6.8, -39.6) + 0.1,
      1.85,
      0.68,
      0.48,
      0x774135,
    ).rotation.z = 0.21 * s;
    for (let i = 0; i < 38; i++) {
      const x = s * (3 + 51 * (sin(i * 787 + s) * 0.5 + 0.5)),
        y = -10 - 21 * (sin(i * 474.8 + s) * 0.5 + 0.5);
      const r = 0.22 + (i % 5) * 0.1;
      freckles.push(
        new T.SphereGeometry(1, 6, 4)
          .scale(r, r, 0.35)
          .translate(x, y, front(x, y) + 0.18),
      );
    }
    function edge(u, v) {
      const arc = sin(u * PI),
        x = s * (14.9 + 33.4 * u),
        shut = max(blink, s === 1 ? wink : 0);
      const lower =
        -5.5 + 3.35 * u - 2.6 * arc - 0.85 * sin(u * PI) ** 0.45 + smile * 2.8;
      const y =
        lower +
        s * 1.05 +
        arc ** 0.8 *
          ((15.25 * v + open * 2 * v) * (1 - shut) + shut * (smile * 7 + 1));
      const z =
        front(x, y) + 0.45 + arc * (2.2 + (1 - shut) * 2.3 * sin(v * PI));
      return [x, y, z];
    }
    moving(
      70,
      32,
      (u, v) => {
        const [x, y, z] = edge(u, v),
          dx = abs(x) - 30.4 - s * gaze * 5,
          dy = y - 0.12 - s * 0.55;
        const r = Math.hypot(dx, dy);
        const c = color(0xead5c9).lerp(
          color(0x64392e),
          min(0.98, v ** 2 * 0.95 + 0.4 * (2 * u - 1) ** 4),
        );
        const iris = ink
          .clone()
          .lerp(
            color(0x804322),
            min(1, max(0, 0.49 - dy * 0.09)) *
              (0.85 + 0.15 * cos(Math.atan2(dy, dx) * 28)) *
              T.MathUtils.smoothstep(8.52 - r, 0, 1.5),
          );
        iris.lerp(color(0x0b0706), T.MathUtils.smoothstep(4.82 - r, 0, 0.8));
        c.lerp(iris, T.MathUtils.smoothstep(8.58 - r, 0, 0.8));
        c.multiplyScalar(1 - 0.6 * v ** 3);
        c.lerp(
          color(0xffffff),
          bell((dx - s * 2) / 1.16, (dy - 2.1) / 1.15) +
            0.145 * bell((dx + s * 3) / 0.76, (dy - 2) / 0.8),
        );
        return [x, y, z, c];
      },
      { roughness: 0.75 },
    );
    for (const top of [0, 1]) {
      // Sculpt a fold between the rim and the orbital socket.
      moving(42, 9, (u, v) => {
        const [x, y, z] = edge(u, top),
          arc = sin(u * PI) ** 0.55;
        const b = y + (top ? 1 : -1) * v * (top ? 10 : 8) * (0.12 + 0.88 * arc);
        const dz = top
          ? (z - front(x, y)) * (1 - v) + arc * 1.14 * sin(v * PI * 1.52)
          : (z - front(x, y)) * (1 - v) ** 3;
        const tint = top
          ? 0.27 + 0.52 * bell((v - 0.41) / 0.15) + 0.12 * (1 - v)
          : 0.02 + 0.26 * bell(v / 0.4);
        return [
          x,
          b,
          front(x, b) + dz - (top ? 0.29 : 0.08) * v ** 3,
          complexion(x, b).lerp(shadow, tint * (1 - v ** 2)),
        ];
      });
      moving(48, 3, (u, v) => {
        const [x, y, z] = edge(u, top),
          arc = sin(u * PI) ** 0.58;
        return [
          x,
          y + (v - 0.18) * (top ? 2.95 + 2 * u : 0.86) * (0.13 + arc),
          z + 0.42 + sin(v * PI) * 0.32,
          top ? ink : color(0xbb8470),
        ];
      });
    }
    for (let i = 0; i < 8; i++)
      moving(6, 2, (u, v) => {
        const [x, y, z] = edge(0.61 + i * 0.049, 1);
        return [
          x + s * u * (2 + (2 * i) / 7),
          y + u * (2 + 0.85 * cos(i)) + u * u * 1.15 + v * 1.5 * (1 - u),
          z + u * 2 + 0.52,
          ink,
        ];
      });
    moving(44, 6, (u, v) => {
      const x = s * (10 + 41 * u),
        y =
          21.25 +
          5.65 * sin(PI * u) +
          1.3 * u -
          4 * u ** 6 +
          6 * open +
          2 * smile +
          s * 0.7 +
          (v - 0.5) * 7.1 * (1 - u ** 2) * (0.26 + 0.74 * min(1, u * 8));
      const c = color(0x3d231c).lerp(
        skin,
        0.1 +
          0.45 * (2 * v - 1) ** 4 +
          0.025 * cos(u * 79 - v * 5) +
          0.24 * bell(u / 0.16),
      );
      return [x, y, front(x, y) + 0.54, c];
    });
  }
  head.add(
    new T.Mesh(
      mergeGeometries(freckles),
      new T.MeshStandardMaterial({ color: 0xd6967c }),
    ),
  );
  function mouth(u) {
    const a = u * 2 - 1,
      x = a * (21.8 + smile * 6),
      y = -61.8 + (3.55 + smile * 6) * a * a + 1.44 * a;
    return [x, y, (1 - a * a) * (0.48 + open * 9)];
  }
  moving(48, 8, (u, v) => {
    const [x, y, h] = mouth(u),
      b = y + (2 * v - 1) * h;
    return [
      x,
      b,
      front(x, b) + 1.35,
      color(0x58271f).lerp(
        color(0xffecdc),
        v > 0.72 ? T.MathUtils.smoothstep(open, 0.12, 0.35) : 0,
      ),
    ];
  });
  for (const s of [-1, 1])
    moving(52, 9, (u, v) => {
      const [x, y, h] = mouth(u),
        b =
          y +
          s *
            (h +
              v *
                (s < 0 ? 7.4 : 6.1 - 1.7 * bell(x / 4)) *
                sin(PI * u) ** 0.72);
      return [
        x,
        b,
        front(x, b) + 1.41 - 1.5 * v ** 2 + 1.06 * sin(PI * u) * sin(v * PI),
        color(s < 0 ? 0xce6c60 : 0xb76152)
          .lerp(skin, v ** 2 * 0.97)
          .lerp(
            color(0xffe5ca),
            s < 0 ? 0.52 * bell((x - 6) / 2.1, (v - 0.4) / 0.16) : 0,
          ),
      ];
    });
  return (state) => {
    ({ blink = 0, smile = 0, open = 0, wink = 0, gaze = 0 } = state);
    for (const update of updates) update();
  };
}
