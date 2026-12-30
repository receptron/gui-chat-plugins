import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as T from "three";
const { abs, sqrt, exp, sin, cos, PI, max, min } = Math;
const bell = (x, y = 0) => exp(-x * x - y * y);
const color = (c) => new T.Color(c);
// y, half width, front plane, rear depth in portrait units.
const rings = [
  [-99, 0.3, 58, -57],
  [-96, 17, 68, -48],
  [-87, 29, 72, -28],
  [-72, 48, 70, 6],
  [-50, 61, 71, 53],
  [-27, 70, 72, 80],
  [0, 74, 73, 91],
  [24, 75, 77, 92],
  [46, 72, 75, 87],
  [65, 63, 65, 73],
  [86, 44, 46, 55],
  [100, 20, 22, 30],
  [104, 0.1, -5, 5],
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
    10 * bell(x / 9, (y + 20) / 23) +
    12 * bell(x / 10, (y + 32) / 9) +
    7 * bell((a - 9) / 5, (y + 36) / 5) -
    5 * bell((a - 30) / 19, y / 12) +
    3 * bell((a - 32) / 23, (y - 16) / 8) +
    5 * bell((a - 40) / 19, (y + 22) / 17) +
    5 * bell(x / 24, (y + 59) / 12) -
    2 * bell(x / 15, (y + 74) / 5)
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
  const skin = color(0xedb28f),
    blush = color(0xe9786a),
    shadow = color(0xb25d51),
    ink = color(0x331a1c);
  patch(head, 192, 146, {}, (u, v) => {
    const t = (u - 0.5) * PI * 2,
      y = 203 * v - 99,
      [, w, f, r] = section(y),
      x = w * sin(t),
      a = abs(x),
      z = (f - r) / 2 + ((f + r) / 2) * cos(t);
    if (cos(t) <= 0) return [x, y, z, skin];
    const c = skin
      .clone()
      .lerp(
        blush,
        0.48 * bell((a - 46) / 20, (y + 24) / 15) +
          0.32 * bell(x / 13, (y + 34) / 9),
      )
      .lerp(
        shadow,
        0.31 * bell((a - 31) / 21, (y - 5) / 13) +
          0.25 * bell(x / 14, (y + 40) / 4),
      );
    return [x, y, z + relief(x, y), c];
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
    oval(s * 72, -21, -4, 10, 21, 12, skin);
    oval(s * 75, -20, 5, 6, 13, 5, shadow);
    oval(s * 74, -38, 6, 4, 4, 4, 0xe2a748);
    oval(s * 8, -39, front(8, -39), 3, 1.25, 1, 0x854139).rotation.z = 0.2 * s;
    for (let i = 0; i < 38; i++) {
      const x = s * (12 + 44 * (sin(i * 787 + s) * 0.5 + 0.5)),
        y = -17 - 18 * (sin(i * 474.8) * 0.5 + 0.5);
      const r = 0.48 + (i % 3) * 0.12;
      freckles.push(
        new T.SphereGeometry(1, 6, 4)
          .scale(r, r, 0.35)
          .translate(x, y, front(x, y) + 0.18),
      );
    }
    function edge(u, v) {
      const arc = sin(PI * u),
        x = s * (14 + 34 * u),
        shut = max(blink, s === 1 ? wink : 0);
      const y =
        -5 +
        6 * u +
        smile * 2 +
        arc * ((-4 + 17 * v + smile * 2) * (1 - shut) + shut * (smile * 7 - 2));
      return [
        x,
        y,
        front(x, y) + 1.2 + arc * (3 + (1 - shut) * 3.5 * sin(v * PI)),
      ];
    }
    moving(
      70,
      32,
      (u, v) => {
        const [x, y, z] = edge(u, v),
          dx = abs(x) - 30 - s * gaze * 5,
          dy = y - 1;
        const r = Math.hypot(dx, dy);
        const c = color(0xfff4e8).lerp(color(0xa17168), v ** 5 * 0.51);
        if (r < 9.9)
          c.copy(ink).lerp(
            color(0xb96727),
            min(1, max(0, 0.45 - dy * 0.065)) * min(1, 9.9 - r),
          );
        if (r < 5.4) c.copy(color(0x1f1014));
        c.lerp(
          color(0xffffff),
          bell((dx + s * 3) / 2, (dy - 4) / 2) +
            0.78 * bell((dx - s * 4) / 1.1, (dy + 3) / 1.1),
        );
        return [x, y, z, c];
      },
      { roughness: 0.28 },
    );
    for (const top of [0, 1])
      moving(48, 2, (u, v) => {
        const [x, y, z] = edge(u, top);
        return [
          x,
          y + (v - 0.32) * (top ? 3.5 : 1.05) * (0.15 + sin(u * PI) ** 0.55),
          z + 0.7,
          top ? ink : shadow,
        ];
      });
    moving(44, 3, (u, v) => {
      const x = s * (13 + 43 * u),
        y =
          19 +
          6 * sin(PI * u) -
          2 * u +
          6 * open +
          3 * smile +
          (v - 0.5) * 6 * (1 - u ** 2) * (0.3 + 0.7 * min(1, u * 10));
      return [x, y, front(x, y) + 1, color(0x59352b)];
    });
  }
  head.add(
    new T.Mesh(
      mergeGeometries(freckles),
      new T.MeshStandardMaterial({ color: 0xc78368 }),
    ),
  );
  function mouth(u) {
    const a = u * 2 - 1,
      x = a * (21 + smile * 7),
      y = -61 + (2 + smile * 7) * a * a;
    return [x, y, (1 - a * a) * (0.75 + open * 9)];
  }
  moving(48, 8, (u, v) => {
    const [x, y, h] = mouth(u),
      b = y + (2 * v - 1) * h;
    return [
      x,
      b,
      front(x, b) + 1.35,
      color(0x55201f).lerp(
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
          s * (h + v * (s < 0 ? 7 : 5 - 2 * bell(x / 4)) * sin(PI * u) ** 0.72);
      return [
        x,
        b,
        front(x, b) + 1.45 - 2 * v ** 4 + 2.5 * sin(PI * u) * sin(v * PI),
        color(s < 0 ? 0xde7968 : 0xbb5b51).lerp(skin, v ** 3 * 0.7),
      ];
    });
  return (state) => {
    ({ blink = 0, smile = 0, open = 0, wink = 0, gaze = 0 } = state);
    for (const update of updates) update();
  };
}
