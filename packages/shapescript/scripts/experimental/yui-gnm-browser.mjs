import * as T from "three";
import { WebGPURenderer } from "three/webgpu";
import { yuiGlb } from "./yui-export.mjs";
import { addHair } from "./yui-hair.mjs";
import { addBody } from "./yui-body.mjs";
const $ = (id) => document.getElementById(id);
// Shared upper arch. Parameterize by arc length so the contact points
// stay together as the incisors turn into canines and premolars.
function upperArch() {
  const arch = new T.Group();
  const widths = [7.45, 6.2, 6.4, 6.1, 6.1, 6.1];
  for (const side of [-1, 1]) {
    let s = 0;
    widths.forEach((width, i) => {
      const radius = 25.8;
      const a = (s + width / 2) / radius;
      // Shape each crown across a stack of elliptical sections. The
      // lateral incisors are narrower and the canines have a low cusp.
      const geo = new T.BufferGeometry();
      const points = [],
        indices = [],
        slices = 16;
      const section = (value) =>
        Math.sign(value) * Math.pow(Math.abs(value), i < 2 ? 0.62 : 0.78);
      const rows = [
        [0, 0.76, 0.13],
        [0.3, 0.91, 0.4],
        [0.87, 0.96, 0.61],
        [2.5, 1, 0.88],
        [5, 1, 1],
        [8, 0.96, 0.91],
        [10, 0.75, 0.57],
      ];
      for (const [j, [height, span, depth]] of rows.entries()) {
        for (let l = 0; l < slices; l++) {
          const phase = (2 * Math.PI * l) / slices;
          const u = section(Math.cos(phase));
          const z =
            2.1 * depth * section(Math.sin(phase)) + 0.9 * (1 - height / 10);
          const x = 0.5 * width * span * u;
          const rise =
            (i === 2 ? 0.79 : i === 0 ? 0.33 : 0.46) * u * u + 0.16 * side * u;
          points.push(
            x * (1 + z / radius),
            height - 5 + rise * (1 - height / 10),
            z - (x * x) / (2 * radius),
          );
          if (j) {
            const m = j * slices + l,
              n = j * slices + ((l + 1) % slices);
            indices.push(m - slices, m, n, n, n - slices, m - slices);
          }
        }
      }
      const last = (rows.length - 1) * slices;
      for (let l = 1; l < slices - 1; l++)
        indices.push(0, l, l + 1, last, last + l + 1, last + l);
      geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
      geo.setIndex(indices);
      const position = geo.attributes.position;
      // Soft shadow from the lip above the cutting edge.
      const enamel = new T.Float32BufferAttribute(
        new Float32Array(position.count * 3),
        3,
      );
      for (let k = 0; k < position.count; k++) {
        const shade =
          1 - 0.54 * T.MathUtils.smoothstep(position.getY(k), -3.75, 2.6);
        enamel.setXYZ(k, shade, shade, shade);
      }
      geo.setAttribute("color", enamel);
      geo.computeVertexNormals();
      const tone = [0xffe6d7, 0xffdfcd, 0xe1bca3, 0x8b6151, 0x644234, 0x41231f][
        i
      ];
      const material = new T.MeshStandardMaterial({
        color: tone,
        vertexColors: true,
        roughness: 0.39,
      });
      const tooth = new T.Mesh(geo, material);
      tooth.position.set(
        side * radius * Math.sin(a),
        5.21 + [1.3, 1.34, 1.02, 0.69, 0.5, 0.6][i],
        radius * (Math.cos(a) - 1) - 2.15,
      );
      tooth.rotation.y = side * a;
      arch.add(tooth);
      s += width;
    });
  }
  arch.scale.x = 0.952;
  return arch;
}

// Corresponding samples are measured from the inner canthus or centre
// seam, not matched to the nearest point on a neighbouring fold.
function guide(source, reference) {
  function arc(points) {
    let total = 0;
    const s = points.map(([x, y], i) =>
      i ? (total += Math.hypot(x - points[i - 1][0], y - points[i - 1][1])) : 0,
    );
    return s.map((v) => v / total);
  }
  const from = arc(source),
    to = arc(reference);
  function sample(values, points, t) {
    let i = 1;
    while (i < values.length - 1 && t > values[i]) i++;
    return T.MathUtils.lerp(
      points[i - 1],
      points[i],
      T.MathUtils.clamp(
        (t - values[i - 1]) / (values[i] - values[i - 1]),
        0,
        1,
      ),
    );
  }
  const xs = source.map((p) => p[0]),
    ys = source.map((p) => p[1]),
    target = reference.map((p) => p[1]);
  const table = Array.from({ length: 129 }, (_, i) => {
    const x = T.MathUtils.lerp(xs[0], xs.at(-1), i / 128);
    return sample(to, target, sample(xs, from, x)) - sample(xs, ys, x);
  });
  return (x) => {
    const t = T.MathUtils.clamp((x - xs[0]) / (xs.at(-1) - xs[0]), 0, 1) * 128;
    const i = Math.min(127, Math.floor(t));
    return T.MathUtils.lerp(table[i], table[i + 1], t - i);
  };
}
const upperLid = guide(
  [
    [16, -3],
    [20, 2],
    [25, 6],
    [30, 7.45],
    [36, 6.6],
    [41, 4],
    [46, 1.3],
  ],
  [
    [16, -5.6],
    [20, 0.6],
    [25, 5.7],
    [30, 7.7],
    [36, 6.9],
    [41, 3.8],
    [46, 0.55],
  ],
);
const lowerLid = guide(
  [
    [16, -3],
    [22, -5],
    [30, -6],
    [37, -5],
    [45, 1],
  ],
  [
    [16, -5.6],
    [22, -6.1],
    [30, -7.2],
    [37, -5.7],
    [45, 0.3],
  ],
);
const lipSeam = guide(
  [
    [0, 0],
    [6, 0.13],
    [14, 0.73],
    [22, 1.8],
  ],
  [
    [0, -1.45],
    [6, -1.27],
    [14, -0.22],
    [22, 1.6],
  ],
);
function lidShift(x, side) {
  return upperLid(x) + side * 0.42;
}

// Shared by the socket, lash roots and rigid eye. Offsets are in mm.
function orbitHeight(x) {
  return x > 0 ? 1.22 : -0.29;
}

// Apply the same lateral lift to the lash roots and the crease.
function closedLidOffset(side, x, t) {
  return (
    t *
    (side < 0
      ? -0.53 * T.MathUtils.smoothstep(x, 17, 27) -
        0.94 * Math.exp(-(((x - 23) / 6) ** 2))
      : 1.33 +
        1.25 * T.MathUtils.smoothstep(x, 25, 38) +
        0.77 * T.MathUtils.smoothstep(x, 34, 43) +
        0.27 * (1 - T.MathUtils.smoothstep(x, 24, 32)))
  );
}

// Anchor the lashes to the fitted upper lid. Reuse a single geometry per
// eye and carry its contour from the open lid into the smiling arc.
function lashLine(head, side, depth) {
  const smoothstepAngle = (yaw) =>
    T.MathUtils.smoothstep(yaw, 18, 52) *
    (1 - T.MathUtils.smoothstep(yaw, 65, 87));
  const geometry = new T.BufferGeometry();
  const hairs = 21,
    rings = 5,
    n = 38,
    k = 8;
  const pos = new T.Float32BufferAttribute(
    new Float32Array((n + 1 + hairs * rings) * k * 3),
    3,
  );
  geometry.setAttribute("position", pos);
  const triangles = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < k; j++) {
      const a = i * k + j,
        b = i * k + ((j + 1) % k);
      triangles.push(a, b, a + k, b, b + k, a + k);
    }
  // Taper each lash away from its own point on the lid.
  for (let h = 0; h < hairs; h++) {
    const first = (n + 1 + h * rings) * k;
    for (let r = 0; r < rings - 1; r++)
      for (let j = 0; j < k; j++) {
        const a = first + r * k + j,
          b = first + r * k + ((j + 1) % k);
        triangles.push(a, b, a + k, b, b + k, a + k);
      }
  }
  geometry.setIndex(triangles);
  const mesh = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({
      color: 0x391c13,
      roughness: 0.84,
      side: T.DoubleSide,
    }),
  );
  head.add(mesh);
  return (t, winking, yaw) => {
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        x = 18 + 26 * u + t * (3.2 * u - 1.4) + (1 - t) * (3.25 * u - 1.76),
        curve = 4 * u * (1 - u);
      const outer = side < 0 ? t * T.MathUtils.smoothstep(x, 20, 39) : 0;
      const y = T.MathUtils.lerp(
        -0.43 + 7.02 * curve + 1.72 * u - 2.74 * (1 - u) ** 5,
        2.8 -
          0.024 * (x - 30) ** 2 +
          side * 0.68 +
          closedLidOffset(side, x, t) -
          1.47 +
          1.26 * Math.exp(-(((x - 30) / 9.5) ** 2)),
        t,
      );
      const z =
        78.4 -
        (side < 0 ? 0.22 * t * T.MathUtils.smoothstep(x, 12, 29) : 0) -
        0.046 * (x - 27) ** 2 +
        1.68 * t +
        1.9 * t * (1 - T.MathUtils.smoothstep(u, 0, 0.23)) +
        2.4 * t * T.MathUtils.smoothstep(u, 0.65, 0.94);
      // At oblique angles the distant lid is foreshortened. Taper its
      // inner liner without displacing its roots or rotating the globe.
      const far = smoothstepAngle(-side * yaw);
      const width =
        (1 - 0.26 * far * (1 - u) * (1 - t)) *
        (0.68 + (winking ? 0.33 : 0.72) * t + (1 - t) * (0.21 + 0.76 * u * u)) *
        Math.sin(Math.PI * u) ** (0.55 + 0.14 * t - 0.24 * (1 - t) * u) *
        (1.14 + 0.27 * u) *
        (0.66 + 0.34 * T.MathUtils.smoothstep(u, 0, 0.33));
      // Follow the lid as it rounds forward over the globe.
      const rootX =
        side * (x + 1.3 * (1 - t) * T.MathUtils.smoothstep(u, 0.8, 1)) -
        0.95 * t +
        0.75 * outer;
      const relax =
        side < 0 ? (1 - t) * T.MathUtils.smoothstep(u, 0.2, 0.88) : 0;
      const rootY =
        (1 - t) * (0.78 * lidShift(x, side) - 0.18 + orbitHeight(side)) +
        y -
        1.12 * outer -
        0.54 * relax;
      const contact = depth(rootX, rootY);
      const baseZ = z - 2.1 * outer;
      const rootZ = T.MathUtils.lerp(
        contact > 0 ? contact + 0.18 : baseZ,
        winking ? contact + 0.17 : Math.max(baseZ, contact + 0.17),
        T.MathUtils.smoothstep(t, 0, 0.85),
      );
      for (let j = 0; j < k; j++) {
        const a = (j * Math.PI * 2) / k;
        pos.setXYZ(
          i * k + j,
          rootX,
          rootY + width * Math.cos(a),
          rootZ + width * Math.sin(a),
        );
      }
    }
    // Fair the lash spine over the lid triangles before planting hairs.
    for (let pass = 0; pass < 5; pass++) {
      for (let j = 0; j < k; j++) {
        let prev = pos.getZ(j);
        for (let index = k + j; index < n * k; index += k) {
          const mid = pos.getZ(index);
          pos.setZ(index, mid + 0.3 * (prev + pos.getZ(index + k) - 2 * mid));
          prev = mid;
        }
      }
    }
    for (let h = 0; h < hairs; h++) {
      const u = h / (hairs - 1);
      const fan = winking ? 1 : 1 - t;
      const clump = fan * Math.sin(2.09 * h);
      const anchor =
        Math.round(n * (0.13 + 0.82 * u ** 0.74 + 0.013 * clump)) * k;
      const x = pos.getX(anchor),
        y = pos.getY(anchor + k / 2) * 0.42 + pos.getY(anchor) * 0.58,
        z = pos.getZ(anchor);
      const length =
        (1.13 - 0.26 * t) *
        (1 - 0.29 * fan - 0.23 * fan * (1 - u) ** 2) *
        (1 - (1 - t) * 0.72 * (1 - T.MathUtils.smoothstep(u, 0, 0.55))) *
        (0.81 + 0.21 * Math.cos(2.4 * h) + 0.11 * Math.sin(1.35 * h));
      for (let r = 0; r < rings; r++) {
        const v = r / (rings - 1),
          radius = (0.105 + 0.192 * u + 0.006 * (1 - t)) * (1 - v ** 1.4);
        for (let j = 0; j < k; j++) {
          const a = (j * Math.PI * 2) / k;
          pos.setXYZ(
            (n + 1 + h * rings + r) * k + j,
            x +
              side *
                (length *
                  v *
                  (0.45 +
                    0.7 * Math.sin(1.51 * h) -
                    0.63 * clump +
                    (4.25 + 2.5 * t + 1.53 * (1 - t)) * u -
                    (1 - t) * 1.1) +
                  radius * Math.cos(a)),
            y +
              length * ((2.5 + 0.52 * Math.cos(h * 1.94)) * v * v + 0.55 * v) +
              radius * Math.sin(a),
            z + length * v * 3.8,
          );
        }
      }
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  };
}

// Sample the closing lid itself so the crease follows the skin in profile.
function lidCrease(head, side, poses, tri, pos) {
  const surface = [];
  for (let j = 0; j < tri.length; j += 3) {
    const k = 3 * tri[j],
      x = side * poses[1][k],
      y = poses[1][k + 1];
    if (x > 6 && x < 54 && y > -10 && y < 24 && poses[1][k + 2] > 46)
      surface.push(j);
  }
  const steps = 50;
  const g = new T.BufferGeometry(),
    points = new T.Float32BufferAttribute(new Float32Array((steps + 1) * 6), 3),
    indices = [];
  g.setAttribute("position", points);
  for (let i = 0; i < 2 * steps; i += 2)
    indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  g.setIndex(indices);
  const mesh = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      color: 0x985a46,
      side: T.DoubleSide,
      roughness: 1,
    }),
  );
  head.add(mesh);
  function depth(x, y) {
    let z = 0;
    for (const j of surface) {
      const a = tri[j],
        b = tri[j + 1],
        c = tri[j + 2],
        ax = pos.getX(a),
        ay = pos.getY(a);
      const bx = pos.getX(b) - ax,
        by = pos.getY(b) - ay,
        cx = pos.getX(c) - ax,
        cy = pos.getY(c) - ay;
      const det = bx * cy - by * cx;
      if (Math.abs(det) < 1e-7) continue;
      const u = ((x - ax) * cy - (y - ay) * cx) / det,
        v = (bx * (y - ay) - by * (x - ax)) / det;
      if (u >= 0 && v >= 0 && u + v <= 1)
        z = Math.max(
          z,
          (1 - u - v) * pos.getZ(a) + u * pos.getZ(b) + v * pos.getZ(c),
        );
    }
    return z;
  }
  const lash = lashLine(head, side, depth);
  return (t, winking, yaw) => {
    lash(t, winking, yaw);
    const f = T.MathUtils.smoothstep(t, 0.46, 0.98);
    const weight =
      0.54 * f + 0.65 * (1 - T.MathUtils.smoothstep(t, 0.05, 0.42));
    mesh.visible = weight > 0;
    if (!mesh.visible) return;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps,
        x = 17 + 26 * u,
        arc = Math.sin(Math.PI * u);
      const shut =
        3.0 +
        side * 0.68 +
        closedLidOffset(side, x, t) -
        1.47 -
        0.022 * (x - 30) ** 2 +
        (winking ? 3.2 : 3.83) * arc +
        4.5 * (1 - t);
      // A thin crease tracks the lid rather than crossing the moving globe.
      const open =
        1.27 +
        7.62 * 4 * u * (1 - u) +
        1.62 * u -
        2.74 * (1 - u) ** 5 +
        0.78 * lidShift(x, side) +
        orbitHeight(side);
      const y = T.MathUtils.lerp(open, shut, t);

      for (let j = 0; j < 2; j++) {
        const h = y + (j - 0.5) * (winking ? 0.29 : 0.46) * arc * weight;
        const px = side * x - 0.95 * t;
        const z = depth(px, h);
        if (z <= 0) {
          mesh.visible = false;
          return;
        }
        points.setXYZ(2 * i + j, px, h, z + 0.095);
      }
    }
    points.needsUpdate = true;
    g.computeVertexNormals();
    g.computeBoundingSphere();
  };
}
// Polar guide in head space, in degrees from the brow centre and mm up.
// A higher part on the pinned side exposes the right temple.

const pinnedEdge = [
  [0, 63],
  [12, 58],
  [22, 50],
  [32, 40],
  [46, 28],
  [55, 18],
  [63, 8],
  [70, 5],
  [79, 6],
  [90, -12],
];
const looseEdge = [
  [0, 63],
  [20, 54],
  [35, 45],
  [49, 32],
  [62, 14],
  [77, 4],
  [90, -12],
];
function hairline(angle) {
  const a = Math.abs(angle);
  const knots = angle > 0 ? pinnedEdge : looseEdge;
  for (let i = 1; i < knots.length; i++) {
    const [b, y] = knots[i],
      [c, h] = knots[i - 1];
    if (a <= b) return T.MathUtils.lerp(h, y, (a - c) / (b - c));
  }
  return -12;
}
function addRoots(hair, face) {
  const positions = [],
    colors = [],
    indices = [];
  let state = 3419;
  const rand = () =>
    (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
  // Index the rest mesh by height. Each follicle needs only the outer
  // intersection at its own level, once at construction.
  const bands = new Map(),
    g0 = face.geometry;
  for (let i = 0; i < g0.index.count; i += 3) {
    const triangle = [0, 1, 2].map((j) =>
      new T.Vector3().fromBufferAttribute(
        g0.attributes.position,
        g0.index.getX(i + j),
      ),
    );
    const heights = triangle.map((p) => Math.floor(p.y / 5));
    for (
      let band = Math.max(-4, Math.min(...heights));
      band <= Math.max(...heights);
      band++
    ) {
      if (!bands.has(band)) bands.set(band, []);
      bands.get(band).push(triangle);
    }
  }
  const ray = new T.Ray(),
    hit = new T.Vector3();
  function scalp(angle, y) {
    const a = T.MathUtils.degToRad(angle);
    ray.direction.set(-Math.sin(a), 0, -Math.cos(a));
    ray.origin.copy(ray.direction).multiplyScalar(-130).setY(y);
    let distance = Infinity;
    for (const [a, b, c] of bands.get(Math.floor(y / 5)) ?? []) {
      if (ray.intersectTriangle(a, b, c, false, hit))
        distance = Math.min(distance, ray.origin.distanceTo(hit));
    }
    return Number.isFinite(distance) ? ray.at(distance, new T.Vector3()) : null;
  }
  // A shallow band fills the gaps between roots under the larger locks.
  const rows = 4;
  for (let i = 0; i <= 160; i++) {
    const a = i - 80;
    const y =
      hairline(a) + 0.9 * Math.sin(a * 0.52) + 0.52 * Math.cos(a * 1.32);
    for (let j = 0; j < rows; j++) {
      const v = scalp(a, y + j * 4);
      if (!v) return;
      const lift = [-0.55, 1.2, 3.4, 5][j];
      v.addScaledVector(v.clone().setY(0).normalize(), lift);
      positions.push(v.x, v.y, v.z);
      const color = new T.Color(
        [0xb67c59, 0x613625, 0x311e18, 0x301c17][j],
      ).multiplyScalar(0.91 + rand() * 0.19);
      colors.push(color.r, color.g, color.b);
      if (i && j) {
        const k = i * rows + j;
        indices.push(k - rows - 1, k - 1, k, k, k - rows, k - rows - 1);
      }
    }
  }
  const steps = 8;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 175; i++) {
      const sideburn = i >= 150;
      const a = sideburn
        ? side * (64 + 10 * rand())
        : side * (3 + (76 * (i + rand())) / 150);
      const edge = hairline(a);
      const part = 1 - T.MathUtils.smoothstep(Math.abs(a - 12), 4, 18);
      const fine = i % 3 === 0;
      const y = sideburn
        ? -5 + rand() * 19 + 3 * Math.cos(a * 0.7)
        : edge +
          1.45 * part +
          (rand() - 0.55) * (fine ? 11 : 5) +
          1.2 * Math.sin(a * 0.42);
      const flow = a < 11 ? -1 : 1;
      const spread = (10 + rand() * 13) * (1 - 0.62 * part);
      const start = scalp(a, y),
        end = sideburn
          ? scalp(side * 78, 18 + rand() * 8)
          : scalp(
              a + flow * spread,
              y + 9 + rand() * 5 + part * 5 - spread * 0.44,
            );
      if (!start || !end) continue;
      const normal = start.clone().setY(0).normalize();
      const across = new T.Vector3()
        .subVectors(end, start)
        .cross(normal)
        .normalize();
      const first = positions.length / 3;
      const height = sideburn ? 5 : 8 + rand() * 5;
      const width = (sideburn ? 0.12 : fine ? 0.13 : 0.28) * (0.6 + rand());
      const tone = new T.Color(fine ? 0x74472f : 0x512e1e).multiplyScalar(
        0.65 + 0.75 * rand(),
      );
      for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        const p = start
          .clone()
          .lerp(end, t)
          .addScaledVector(normal, -0.25 + height * t);
        p.y += Math.sin(Math.PI * t) * (sideburn ? 0.5 : 1.5 + 0.05 * spread);
        if (sideburn) {
          const arc = Math.sin(t * Math.PI);
          p.x += side * (1.2 + 0.65 * Math.cos(i)) * arc;
          p.z += (2.3 + Math.sin(i)) * arc;
        }
        const w = width * Math.pow(Math.sin(Math.PI * t), 0.72);
        const color = tone.clone().multiplyScalar(1.5 - 0.65 * t);
        for (const s of [-1, 1]) {
          positions.push(
            ...p
              .clone()
              .addScaledVector(across, s * w)
              .toArray(),
          );
          colors.push(color.r, color.g, color.b);
        }
        if (j) {
          const k = first + j * 2;
          indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
        }
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  hair.add(
    new T.Mesh(
      g,
      new T.MeshStandardMaterial({
        side: T.DoubleSide,
        roughness: 0.9,
        vertexColors: true,
      }),
    ),
  );
}
async function start() {
  const {
    atlas,
    poses,
    tri,
    uv,
    weld,
    eyeIds = [],
    tongueIds = [],
    regions = [],
  } = process.env.GNM;
  const map = await new T.TextureLoader().loadAsync(atlas);
  const arch = upperArch();
  map.flipY = false;
  map.colorSpace = T.SRGBColorSpace;
  const scene = new T.Scene(),
    head = new T.Group(),
    hair = new T.Group(),
    body = new T.Group(),
    camera = new T.OrthographicCamera(-160, 160, 160, -160, 1, 5000);
  scene.background = new T.Color(0xbba799);
  scene.add(head, body, new T.HemisphereLight(0xfff8f3, 0xffd8cf, 1.34));
  for (const [x, y, z, c, i] of [
    [4, 3, 6, 0xfff4eb, 1.55],
    [-3, 3, -4, 0xffe5ca, 2.15],
    [-4, 1, 3, 0xe0eeff, 1.15],
  ]) {
    const light = new T.DirectionalLight(c, i);
    light.position.set(x, y, z);
    scene.add(light);
  }
  const lashes = [];
  head.add(arch);
  // Round studs stay on the lobes as the view crosses the profile.
  const gold = new T.MeshStandardMaterial({
    color: 0xe9ae65,
    roughness: 0.24,
    metalness: 0.36,
  });
  const bead = new T.SphereGeometry(3.08, 24, 16);
  for (const side of [-1, 1]) {
    const stud = new T.Mesh(bead, gold);
    stud.position.set(side * 67.3 + 0.55, -44.4, 16.6);
    head.add(stud);
  }
  const bendHair = addHair(hair, true);
  // Temper the brightest strand streaks in the close portrait.
  const bob = hair.getObjectByName("Bob");
  if (bob) {
    const pigment = bob.geometry.attributes.color;
    for (let i = 0; i < pigment.count; i++) {
      const gain = 1 / (1 + Math.max(0, pigment.getX(i) - 0.13) * 1.68);
      pigment.setXYZ(
        i,
        pigment.getX(i) * gain,
        pigment.getY(i) * gain,
        pigment.getZ(i) * gain,
      );
    }
  }
  // Align the clasp with the exposed temple in the side sheet.
  const clasp = hair.children.find(
    (mesh) => mesh.geometry?.type === "CapsuleGeometry",
  );
  if (clasp) clasp.position.set(2.3, -7.2, 6.8);
  head.add(hair);
  addBody(body, { continuousNeck: true });
  const g = new T.BufferGeometry(),
    pos = new T.Float32BufferAttribute(poses[0], 3);
  for (const side of [-1, 1])
    lashes.push(lidCrease(head, side, poses, tri, pos));
  g.setIndex(tri);
  g.setAttribute("position", pos);
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  // The cheek rises and the upper lid folds on laughter. Modulate
  // the shared atlas with soft, mesh-bound shadows, never a second image.
  const colour = new T.Float32BufferAttribute(
    new Float32Array(pos.count * 3),
    3,
  );
  g.setAttribute("color", colour);
  const contactShade = new Float32Array(pos.count);
  const restTint = new Float32Array(pos.array.length);
  const underEye = new Float32Array(pos.count);
  const tint = new Float32Array(pos.count * 3);
  const rootShade = new Float32Array(pos.count);
  const { smoothstep } = T.MathUtils;
  const fineOffset = new Float32Array(pos.count),
    softness = new Float32Array(pos.count);
  const lidWeight = new Float32Array(pos.count);
  const jawWeight = new Float32Array(pos.count);
  const lipLead = new Float32Array(pos.count);
  // Keep the slight tilt of the open lids without tilting the whole head.
  const eyeLift = new Float32Array(pos.count);
  const laughWidth = new Float32Array(pos.count);
  const laughLift = new Float32Array(pos.count);
  const laughDepth = new Float32Array(pos.count);
  const cheekLift = new Float32Array(pos.count);
  const bell = (u) => Math.exp(-u * u);
  for (let i = 0; i < pos.count; i++) {
    const k = 3 * i,
      x = Math.abs(poses[1][k]),
      y = poses[1][k + 1],
      z = poses[1][k + 2];
    const angle = T.MathUtils.radToDeg(
      Math.atan2(poses[0][k], poses[0][k + 2]),
    );
    rootShade[i] =
      0.67 *
      (1 - T.MathUtils.smoothstep(Math.abs(angle), 69, 84)) *
      T.MathUtils.smoothstep(poses[0][k + 1] - hairline(angle), -12, 6);
    const rx = Math.abs(poses[0][k]),
      ry = poses[0][k + 1],
      rz = poses[0][k + 2];
    // The relaxed lip seam separates as the jaw opens. Keep its
    // occlusion independent of the open-mouth texture.
    const dx = poses[0][k] - 0.8;
    const distance = ry + 60.62 - 0.0037 * dx * dx;
    const rim =
      T.MathUtils.smoothstep(rz, 69, 79) *
      (1 - T.MathUtils.smoothstep(rx, 16, 23));
    contactShade[i] =
      rim * bell(distance / 0.96) * (0.83 - 0.085 * Math.tanh(dx / 10));
    const socket =
      smoothstep(rx, 5, 16) *
      (1 - smoothstep(rx, 46, 56)) *
      smoothstep(rz, 48, 66);
    eyeLift[i] = socket * orbitHeight(poses[0][k]) * bell((ry / 20) ** 2);
    const lid = T.MathUtils.lerp(
      lowerLid(rx) + 0.42 * Math.sign(dx),
      lidShift(rx, Math.sign(dx)),
      smoothstep(ry, -5, 3),
    );
    fineOffset[i] =
      socket * (lid * 0.78 - 0.18) * bell((ry + 1) / 18) +
      smoothstep(rz, 52, 76) *
        bell(distance / 20) *
        (1 - smoothstep(rx, 19, 34)) *
        (lipSeam(rx) * 0.68 + 0.23 * Math.tanh(dx / 14));
    softness[i] =
      smoothstep(rz, 50, 71) *
      (0.38 * bell((rx - 33) / 22) * bell((ry + 29) / 22) +
        0.48 * bell(distance / 14) * bell((rx - 14) / 17) +
        0.28 * bell((ry + 40) / 9) * bell(rx / 17));
    // A warm transition instead of a white edge under the lower lid.
    const waterline =
      socket *
      bell((rx - 31) / 15) *
      bell((ry + 5.6 - 0.016 * (rx - 30) ** 2) / 1.45);
    const bounce = rim * 0.056 * bell((distance + 9.7) / 2.55);
    const rose = rim * bell((distance + 3.8) / 3.2);
    const fade =
      bell((rx - 16) / 5) * bell((distance + 4) / 3) * smoothstep(rz, 68, 79);
    const sheen = rose * bell((dx - 6) / 4.4) * bell((distance + 3.2) / 1.18);
    restTint[k] = bounce + 0.06 * waterline - 0.1 * rose + 0.31 * sheen;
    restTint[k + 1] =
      bounce - 0.04 * waterline + 0.25 * fade - 0.07 * rose + 0.46 * sheen;
    restTint[k + 2] =
      bounce - 0.05 * waterline + 0.15 * fade - 0.06 * rose + 0.49 * sheen;
    // Subtle ambient occlusion at the nostril rims and the lip seam.
    const nostril =
      smoothstep(rz, 78, 89) *
      bell((rx - 7.2) / 2.6) *
      bell((ry + 39.6) / 1.65);
    const seam = rim * bell(distance / 1.24);
    const socketLight = socket * bell((rx - 30) / 17) * bell((ry + 8) / 5);
    for (let j = k; j < k + 3; j++)
      restTint[j] += 0.18 * socketLight - 0.65 * nostril - 0.22 * seam;
    underEye[i] =
      T.MathUtils.smoothstep(rz, 50, 66) *
      bell((rx - 33) / 16) *
      bell((ry + 10) / 6) *
      0.24;
    lidWeight[i] =
      T.MathUtils.smoothstep(ry, -32, -12) * T.MathUtils.smoothstep(rz, 30, 53);
    jawWeight[i] =
      T.MathUtils.smoothstep(-ry, 43, 55) *
      T.MathUtils.smoothstep(rz, 35, 62) *
      (1 - T.MathUtils.smoothstep(rx, 23, 44));
    lipLead[i] =
      T.MathUtils.smoothstep(rz, 66, 81) *
      bell((ry + 60) / 9) *
      (bell(rx / 13) - 0.21 * bell((rx - 17) / 7)) *
      T.MathUtils.smoothstep(y, -63, -51);
    cheekLift[i] =
      (9 + 1.5 * Math.tanh(poses[0][k] / 15)) *
        bell((rx - 21) / 10) *
        bell((ry + 60) / 14) *
        jawWeight[i] +
      7.8 *
        T.MathUtils.smoothstep(Math.abs(poses[0][k]), 13, 32) *
        T.MathUtils.smoothstep(poses[0][k + 2], 30, 62) *
        bell((poses[0][k + 1] + 40) / 26);
    const front = T.MathUtils.smoothstep(z, 44, 67);
    const fold =
      front *
      bell((x - 31) / 15) *
      bell((y - 7.0 + 0.022 * (x - 30) ** 2) / 1.22);
    const blush = front * bell((x - 39) / 14) * bell((y + 20) / 13);

    const recess =
      bell((Math.abs(poses[1][k] - 0.3) - 8.3) / 3.6) *
      bell((y + 38.5) / 2.23) *
      bell((z - 91) / 6.8);
    const inner =
      T.MathUtils.smoothstep(z, 49, 60) *
      (1 - T.MathUtils.smoothstep(z, 61, 70)) *
      bell((y + 59) / 10) *
      bell(x / 17);
    const lip =
      T.MathUtils.smoothstep(z, 70, 78) *
      bell((y + 73.9 - 0.019 * x * x) / 4.3) *
      bell(x / 19);
    const upper =
      T.MathUtils.smoothstep(z, 66, 79) *
      bell((y + 50.8 + 0.002 * x * x) / 3.0) *
      bell(x / 20);
    // Occlusion in the fold where the upper and lower lip meet.
    const cornerShade =
      T.MathUtils.smoothstep(x, 14, 22) *
      (1 - T.MathUtils.smoothstep(x, 28, 35)) *
      bell((y + 54) / 8) *
      T.MathUtils.smoothstep(z, 47, 58) *
      (1 - T.MathUtils.smoothstep(z, 65, 71));
    const chinShade =
      0.05 *
      T.MathUtils.smoothstep(-y, 76, 96) *
      (1 - T.MathUtils.smoothstep(-y, 100, 122)) *
      T.MathUtils.smoothstep(z, 0, 25) *
      (1 - T.MathUtils.smoothstep(z, 35, 64));
    const lidShadow =
      front *
      bell((x - 32) / 14) *
      bell((y + 0.55 + 0.022 * (x - 30) ** 2) / 3.9);
    // Raise the malar pad and round the lips around the dental arch.
    const mound = front * bell((x - 36) / 16) * bell((y + 26) / 16);
    const smileCrease =
      front *
      bell((x - 23 + 0.78 * (y + 44) + 0.018 * (y + 44) ** 2) / 4.4) *
      bell((y + 45) / 10);
    const roll =
      (regions[i] === 8 ? 0 : 1) *
      smoothstep(z, 48, 70) *
      smoothstep(-y, 49, 68) *
      (1 - smoothstep(-y, 74, 94)) *
      bell((x / 25) ** 2);
    laughLift[i] =
      1.97 * mound +
      1.82 * front * bell((x - 26) / 9) * bell((y + 51) / 10) +
      (2.39 + 0.19 * smoothstep(x, 0, 18)) * roll +
      1.84 * front * bell(x / 15) * bell((y + 46) / 7.5) +
      0.51 * front * bell(x / 5) * bell((y + 47) / 6);
    laughDepth[i] = 1.24 * mound - 0.56 * smileCrease + 1.11 * roll;
    // Carry the cheek volume around the mandibular arc as the jaw drops.
    const jawPad = smoothstep(z, 3, 40) * bell((y + 75) / 29);
    const chin = smoothstep(z, 30, 65) * bell((y + 99) / 19) * bell(x / 34);
    laughWidth[i] =
      Math.tanh(poses[1][k] / 17) *
      jawPad *
      (3.0 * bell((x - 39) / 22) + 1.8 * bell((x - 19) / 13));
    laughLift[i] +=
      2.45 * chin -
      0.85 * smoothstep(z, 42, 61) * bell((x - 26) / 12) * bell((y + 49) / 12);
    laughDepth[i] -= 1.65 * chin;
    const edge =
      smoothstep(z, 36, 57) *
      smoothstep(x, 12, 29) *
      (1 - smoothstep(x, 29, 43)) *
      bell((y + 52) / 15);
    laughLift[i] -= 0.44 * (y + 51.2) * edge;
    // Round the lower vermilion across the turn into each corner.
    const lipTurn =
      smoothstep(z, 50, 69) * bell((y + 67) / 7) * bell((x - 16) / 8);
    laughLift[i] += 0.38 * lipTurn - 0.68 * roll * bell(x / 14);
    laughDepth[i] += 0.69 * lipTurn;
    const throat =
      bell((y + 57 + 0.78 * z) / 13) *
      T.MathUtils.smoothstep(z, -8, 12) *
      (1 - T.MathUtils.smoothstep(z, 46, 70));
    const glint =
      smoothstep(z, 68, 76) *
      bell((y + 72.0 - 0.018 * x * x) / 1.29) *
      bell((poses[1][k] - 6) / 10.7);
    const light =
      0.49 * glint +
      0.08 * lip -
      0.06 * throat -
      0.23 * lidShadow -
      (0.25 + 0.04 * Math.tanh(poses[1][k] / 9)) * smileCrease -
      chinShade -
      0.3 * cornerShade +
      front *
        (0.17 * bell((x - 34) / 20) * bell((y + 35) / 23) +
          0.1 * bell((y + 78) / 17) * bell(x / 30) +
          0.18 * bell((y + 50) / 6) * bell(x / 20) -
          0.66 * bell((y + 41) / 4.4) * bell(x / 15) -
          0.54 * bell((poses[1][k] - 5.3) / 5) * bell((y + 40) / 3.5) +
          0.09 * bell((y + 31) / 14) * bell(x / 17));
    tint[k] =
      -0.07 * inner +
      light -
      0.1 * lip +
      0.91 * recess +
      0.03 * upper -
      0.24 * fold;
    tint[k + 1] =
      -0.54 * inner +
      light -
      0.24 * lip +
      0.93 * recess -
      0.035 * upper -
      0.045 * blush -
      0.44 * fold;
    tint[k + 2] =
      -0.54 * inner +
      light -
      0.18 * lip +
      0.91 * recess -
      0.025 * upper -
      0.03 * blush -
      0.46 * fold;
  }
  for (const id of eyeIds) {
    eyeLift[id] = orbitHeight(poses[0][3 * id]);
    fineOffset[id] = 0;
    softness[id] = 0;
    const k = 3 * id;
    const r = Math.hypot(
      poses[0][k] - (poses[0][k] > 0 ? 29.4 : -30.1),
      poses[0][k + 1] - 0.95,
    );
    restTint.fill(
      0.74 * smoothstep(r, 6.6, 8.3) + 0.09 * bell((r - 5) / 1.7),
      k,
      k + 3,
    );
  }
  // Keep the lit center of the tongue and shade the edges under the arch.
  for (const i of tongueIds) {
    const k = 3 * i;
    const occlusion =
      0.48 *
      (1 -
        bell((poses[1][k] - 2) / 10) *
          T.MathUtils.smoothstep(poses[1][k + 2], 48, 67) *
          T.MathUtils.smoothstep(-poses[1][k + 1], 59, 66));
    for (let j = k; j < k + 3; j++)
      tint[j] = (1 + tint[j]) * (1 - occlusion) - 1;
  }
  const skin = new T.MeshPhysicalMaterial({
    specularIntensity: 0.12,
    map,
    roughness: 0.95,
    vertexColors: true,
    emissiveMap: map,
    emissive: 0x606062,
  });
  const clay = new T.MeshStandardMaterial({ color: 0xd3ad95, roughness: 0.86 });
  const face = new T.Mesh(g, skin);
  head.add(face);
  addRoots(hair, face);
  let renderer;
  try {
    renderer = new WebGPURenderer({ antialias: true });
    await renderer.init();
  } catch {
    renderer = new T.WebGLRenderer({ antialias: true });
  }
  $("status").textContent = renderer.backend?.isWebGPUBackend
    ? "GNM · WebGPU"
    : "GNM · WebGL";
  const main = document.querySelector("main");
  main.appendChild(renderer.domElement);
  // The texture atlas splits UV seams. Sum area normals on the original GNM vertices.
  const normals = new T.Float32BufferAttribute(
    new Float32Array(pos.array.length),
    3,
  );
  g.setAttribute("normal", normals);
  const sums = new Float32Array(pos.array.length);
  function updateNormals() {
    sums.fill(0);
    const a = new T.Vector3(),
      b = new T.Vector3(),
      c = new T.Vector3();
    for (let k = 0; k < tri.length; k += 3) {
      a.fromBufferAttribute(pos, tri[k]);
      b.fromBufferAttribute(pos, tri[k + 1]);
      c.fromBufferAttribute(pos, tri[k + 2]);
      b.sub(a).cross(c.sub(a));
      for (let j = k; j < k + 3; j++) {
        const offset = 3 * weld[tri[j]];
        sums[offset] += b.x;
        sums[offset + 1] += b.y;
        sums[offset + 2] += b.z;
      }
    }
    // Broad proxy ellipsoid for diffuse cheek light. Preserve back-facing folds.
    weld.forEach((id, i) => {
      a.fromArray(sums, 3 * id).normalize();
      if (softness[i] > 0.001 && a.z > 0 && face.material === skin) {
        b.fromBufferAttribute(pos, i);
        b.set(b.x * 0.84, (b.y + 21) * 0.52, b.z - 14).normalize();
        a.lerp(b, softness[i] * smoothstep(a.z, 0, 0.65)).normalize();
      }
      a.toArray(normals.array, 3 * i);
    });
    normals.needsUpdate = true;
  }
  let lashYaw,
    last = -1,
    tilt = 0,
    portrait = false;
  let expression = "";
  // Soft tissue corrections in local millimetres, independent of camera yaw.
  const corrections = new Map();
  function sculpt(mode) {
    if (corrections.has(mode)) return corrections.get(mode);
    const delta = new Float32Array(pos.array.length);
    const wonder = mode === "wonder",
      wink = mode === "wink",
      glance = mode === "glance";
    for (let k = 0; k < delta.length; k += 3) {
      const x = poses[0][k],
        u = Math.abs(x),
        y = poses[0][k + 1],
        z = poses[0][k + 2];
      const skinWeight = smoothstep(z, 40, 68);
      if (!skinWeight) continue;
      const mouth = smoothstep(z, 25, 55) * bell((y + 60) / 21) * bell(u / 44);
      const corner = mouth * bell((u - 21) / 10);
      const cheek = skinWeight * bell((u - 35) / 18) * bell((y + 25) / 17);
      const brow = skinWeight * bell((u - 28) / 19) * bell((y - 22) / 10);
      const lower = skinWeight * bell((u - 30) / 14) * bell((y + 6) / 5);
      const asym = Math.tanh(x / 16);
      delta[k + 1] =
        corner * (1.59 + 0.58 * asym) +
        cheek * 0.6 +
        lower * (glance && x > 0 ? -0.44 : 0.24) -
        brow * 0.72;
      delta[k + 2] = cheek * 0.68;
      if (x < 0)
        delta[k + 1] -=
          0.51 * skinWeight * bell((u - 40) / 10) * bell((y - 6) / 4);
      if (!wink || x < 0) {
        // Broaden the outer corner, easing into the lower lid.
        delta[k] +=
          Math.sign(x) * skinWeight * 1.05 * bell((u - 43) / 6) * bell(y / 6);
        delta[k + 1] +=
          skinWeight *
          (0.64 * bell((u - 32) / 7) - 0.65 * bell((u - 20) / 4)) *
          bell((y + 5) / 4);
      }
      // Round the centre without changing the commissures or jaw.
      if (!wonder) {
        delta[k + 1] +=
          mouth *
          (0.45 * asym * bell((u - 17) / 8) +
            0.89 * bell((x - 1.7) / 10) +
            0.58 * bell((x - 13) / 5));
      }
      if (wonder) {
        delta[k] = -x * 0.38 * mouth * bell(u / 34);
        delta[k + 1] +=
          brow * (4.6 - 0.13 * (u - 28)) -
          corner * 3.94 -
          0.25 * cheek -
          0.44 * lower +
          skinWeight * bell((u - 30) / 13) * bell((y - 8) / 5) * 1.1;
        delta[k + 2] +=
          mouth * bell(u / 20) * 0.35 +
          skinWeight * bell((u - 30) / 21) * bell((y + 44) / 17) * 1.52;
      } else if (wink || glance) {
        delta[k + 1] +=
          corner * (0.85 + 1.05 * asym) +
          cheek * (0.84 + asym) +
          brow * (wink ? -2.72 * asym : 1.95 * asym);
        delta[k] += mouth * 0.84;
        delta[k + 1] += glance
          ? lower * 0.82
          : x > 0
            ? cheek * 1.65 + lower * 0.91
            : 0;
      }
    }
    // Keep the eyeballs rigid while shaping the lids.
    for (const i of eyeIds) delta.fill(0, i * 3, i * 3 + 3);
    corrections.set(mode, delta);
    return delta;
  }
  function draw() {
    const t = +$("amount").value / 100;
    const wink = expression === "wink",
      glance = expression === "glance",
      wonder = expression === "wonder";
    const roll = wink ? -0.16 : glance ? 0.115 : wonder ? 0.065 : 0;
    if (portrait || expression) {
      const lift = portrait ? T.MathUtils.smoothstep(t, 0.43, 1) : 0;
      head.rotation.set(
        portrait ? -0.142 * lift : wonder ? -0.075 : 0.045,
        portrait ? 0.148 * t : glance ? -0.145 : 0,
        portrait ? 0.2 * t : roll,
      );
      // Lift one shoulder into the laugh and pivot at the collar.
      body.position.y = 8.1 * lift;
      body.rotation.z = -0.17 * lift;
      body.position.x = 25.5 * lift;
      head.position
        .set(0, -85, 0)
        .applyQuaternion(head.quaternion)
        .negate()
        .add(new T.Vector3(0, -85, 0));
    } else {
      body.position.set(0, 0, 0);
      body.rotation.z = 0;
      head.rotation.set(0, 0, 0);
      head.position.set(0, 0, 0);
    }
    const poseKey = [
      face.material.id,
      portrait,
      t,
      hair.visible,
      expression,
    ].join("/");
    const yaw = +$("yaw").value - T.MathUtils.radToDeg(head.rotation.y);
    const eyes = wonder ? 0 : T.MathUtils.smoothstep(t, 0.37, 0.79);
    if (last !== poseKey) {
      // Raise the cheeks before the jaw opens. Keep the tongue under
      // the lower lip during the half smile.
      const laugh = wonder ? 0 : smoothstep(t, 0.48, 1);
      const onset = t * (1 - t);
      const delta = sculpt(expression);
      const strength = 1 - smoothstep(eyes, 0, 1);
      const jaw = T.MathUtils.smoothstep(t, 0.435, 1);
      const part =
        T.MathUtils.smoothstep(t, 0.36, 0.61) *
        (1 - T.MathUtils.smoothstep(t, 0.61, 0.88));
      for (let k = 0; k < pos.array.length; k += 3) {
        const blink = T.MathUtils.lerp(
          wonder ? t * (0.12 + 0.88 * smoothstep(-poses[0][k + 1], 62, 92)) : t,
          wink ? smoothstep(poses[0][k], -9, 10) : eyes,
          lidWeight[k / 3],
        );
        // Broad falloff around the jaw for a relaxed, parted mouth.
        const drop = wonder
          ? smoothstep(-poses[0][k + 1], 30, 61) *
            smoothstep(poses[0][k + 2], 24, 59) *
            (1 - smoothstep(Math.abs(poses[0][k]), 14, 54))
          : jawWeight[k / 3];
        const opening = T.MathUtils.lerp(blink, jaw, drop);
        for (let j = k; j < k + 3; j++)
          pos.array[j] =
            T.MathUtils.lerp(
              poses[0][j],
              poses[1][j],
              j === k ? blink : opening,
            ) +
            strength * delta[j];
        pos.array[k + 1] +=
          fineOffset[k / 3] *
            (poses[0][k + 1] > -28 ? 1 - blink : 1 - smoothstep(t, 0, 0.58)) +
          (wonder ? 0 : onset) * cheekLift[k / 3] +
          part * 3.05 * lipLead[k / 3] +
          laugh * laughLift[k / 3];
        pos.array[k] += laugh * laughWidth[k / 3];
        pos.array[k + 2] += laugh * laughDepth[k / 3];
      }
      // Turn the corneas around their own centres, never slide the irises.
      if (glance || wonder) {
        const turn = new T.Quaternion().setFromEuler(
          new T.Euler(wonder ? -0.105 : -0.015, glance ? -0.182 : 0.14, 0),
        );
        const v = new T.Vector3(),
          center = new T.Vector3();
        for (const i of eyeIds) {
          v.fromBufferAttribute(pos, i);
          center.set(v.x > 0 ? 29.4 : -30.1, 0.95, 63.25);
          v.sub(center)
            .applyQuaternion(turn)
            .add(center)
            .toArray(pos.array, i * 3);
        }
      }
      // Move the full globe with the open orbit, after gaze rotation.
      for (let i = 0; i < pos.count; i++)
        pos.array[3 * i + 1] +=
          eyeLift[i] * (1 - (wink ? (poses[0][3 * i] > 0 ? 1 : 0) : eyes));
      // Draw the tongue down as the lips part and release it at full laugh.
      for (const i of tongueIds)
        pos.array[3 * i + 1] -=
          part * (wonder ? 6.3 : 8.0) + 2.2 * smoothstep(t, 0.64, 1);
      // Counter-rotate the neck base into torso space, fading to rigid
      // head motion above the throat. Recompute from rest on every seek.
      if (portrait || expression) {
        const inverse = head.quaternion.clone().invert();
        const v = new T.Vector3(),
          fixed = new T.Vector3();
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          const amount = T.MathUtils.smoothstep(-poses[0][3 * i + 1], 94, 137);
          if (amount > 0) {
            fixed
              .copy(v)
              .applyQuaternion(body.quaternion)
              .add(body.position)
              .sub(head.position)
              .applyQuaternion(inverse);
            v.lerp(fixed, amount).toArray(pos.array, i * 3);
          }
        }
      }
      for (let i = 0; i < tint.length; i++)
        colour.array[i] = Math.max(
          0.02,
          (1 +
            (wonder ? 0.14 : t * t) * tint[i] +
            strength * underEye[Math.floor(i / 3)]) *
            (hair.visible ? 1 - rootShade[Math.floor(i / 3)] : 1),
        );
      const closed = 1 - smoothstep(t, 0.43, 0.62);
      if (closed > 0) {
        for (let i = 0; i < pos.count; i++) {
          const occlusion = closed * contactShade[i];
          for (let j = i * 3; j < i * 3 + 3; j++)
            colour.array[j] *= (1 - occlusion) * (1 + closed * restTint[j]);
        }
      }
      colour.needsUpdate = true;
      pos.needsUpdate = true;
      updateNormals();
      g.computeBoundingSphere();
      arch.position.set(
        1.3 * t,
        -60.4 + 0.7 * t + 3.29 * t * t + 2.69 * jaw + (wonder ? 1.52 : 0),
        81 + 2.86 * t,
      );
    }
    if (last !== poseKey || lashYaw !== yaw) {
      lashes.forEach((update, index) =>
        update(wink ? index : eyes, wink && index === 1, yaw),
      );
      lashYaw = yaw;
      last = poseKey;
    }
    const a = T.MathUtils.degToRad(+$("yaw").value);
    camera.position.set(
      1000 * Math.sin(a) * Math.cos(tilt),
      -21 + 1000 * Math.sin(tilt),
      1000 * Math.cos(a) * Math.cos(tilt),
    );
    camera.lookAt(0, -21, 0);
    // Leave room for the shoulders in the posed portrait only.
    const zoom = portrait ? 0.75 : 1;
    if (camera.zoom !== zoom) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
    if (hair.visible) bendHair(windTime, flow);
    renderer.render(scene, camera);
    if (!playing && !blowing()) previousTime = undefined;
    requestTick();
  }
  function resize() {
    const w = main.clientWidth,
      h = main.clientHeight;
    renderer.setPixelRatio(Math.min(Math.max(devicePixelRatio, 1.75), 2));
    renderer.setSize(w, h, false);
    const extent = Math.max(148, (133 * h) / w);
    camera.right = (extent * w) / h;
    camera.left = -camera.right;
    camera.top = extent;
    camera.bottom = -extent;
    camera.updateProjectionMatrix();
    draw();
  }
  let frame = 0,
    playing = false,
    previousTime,
    elapsed = 0,
    windTime = 0,
    paused = false,
    sway = false,
    flow = 0;
  const wind = $("wind");
  const blowing = () =>
    hair.visible && !paused && (sway || Number(wind.value) !== 0);
  function requestTick() {
    if (!frame && (playing || blowing())) frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    frame = 0;
    const dt =
      previousTime === undefined
        ? 0
        : Math.min(0.1, (now - previousTime) / 1000);
    previousTime = now;
    if (playing) {
      elapsed += dt;
      $("amount").value = 50 - 50 * Math.cos((elapsed * Math.PI * 2) / 4.2);
    }
    if (blowing()) {
      windTime += dt;
      const target = sway
        ? 0.122 * Math.sin(windTime * 2.85) + 0.048 * Math.sin(windTime * 5.2)
        : Number(wind.value) * 0.006;
      flow = T.MathUtils.damp(flow, target, sway ? 8 : 5, dt);
    }
    draw();
  }
  function stopPreview() {
    playing = false;
    $("play").textContent = "表情を再生";
  }
  $("play").onclick = () => {
    if (playing) {
      stopPreview();
      return;
    }
    playing = true;
    elapsed =
      (Math.acos(1 - Number($("amount").value) / 50) * 4.2) / (2 * Math.PI);
    $("play").textContent = "表情停止";
    requestTick();
  };
  function windControls() {
    const value = Number(wind.value);
    if (!sway && !value) flow = 0;
    $("speed").textContent = sway
      ? "ゆらぎ"
      : value === 0
        ? "無風"
        : (value < 0 ? "← " : "→ ") + Math.abs(value);
    $("pauseWind").textContent = paused ? "風を再開" : "風を一時停止";
    $("pauseWind").disabled = !sway && value === 0;
    draw();
  }
  wind.oninput = () => {
    sway = false;
    if (paused) flow = Number(wind.value) * 0.006;
    windControls();
  };
  $("sway").onclick = () => {
    sway = true;
    wind.value = 0;
    paused = false;
    windControls();
  };
  $("pauseWind").onclick = () => {
    paused = !paused;
    windControls();
  };
  $("still").onclick = () => {
    sway = false;
    wind.value = 0;
    paused = false;
    windControls();
  };
  $("breeze").onclick = () => {
    sway = false;
    wind.value = 48;
    paused = false;
    windControls();
  };
  $("yaw").oninput = draw;
  $("amount").oninput = () => {
    stopPreview();
    draw();
  };
  for (const id of ["rest", "joy", "portrait", "save"])
    $(id).addEventListener("click", stopPreview);
  for (const id of ["rest", "joy", "portrait", "side", "play", "amount"]) {
    $(id).addEventListener(
      id === "amount" ? "input" : "click",
      () => {
        expression = "";
      },
      true,
    );
  }
  for (const [name, amount] of Object.entries({
    glance: 36,
    wink: 41,
    wonder: 69,
  })) {
    $(name).onclick = () => {
      stopPreview();
      portrait = false;
      tilt = 0;
      expression = name;
      $("amount").value = amount;
      $("yaw").value = 0;
      draw();
    };
  }
  $("rest").onclick = () => {
    portrait = false;
    tilt = 0;
    $("yaw").value = 0;
    $("amount").value = 0;
    draw();
  };
  $("joy").onclick = () => {
    portrait = false;
    $("amount").value = 100;
    draw();
  };
  $("portrait").onclick = () => {
    portrait = true;
    tilt = 0;
    $("yaw").value = 0;
    $("amount").value = 100;
    draw();
  };
  $("side").onclick = () => {
    portrait = false;
    tilt = 0;
    $("yaw").value = 90;
    draw();
  };
  let showHair = true;
  $("hair").onclick = () => {
    showHair = !showHair;
    hair.visible = showHair;
    body.visible = true;
    face.material = skin;
    $("hair").textContent = showHair ? "髪を隠す" : "髪を表示";
    draw();
  };
  $("clay").onclick = () => {
    const bare = face.material === skin;
    body.visible = !bare;
    hair.visible = !bare && showHair;
    face.material = bare ? clay : skin;
    draw();
  };
  $("save").onclick = async () => {
    if (blowing()) {
      paused = true;
      windControls();
    }
    $("save").disabled = true;
    try {
      const buf = await yuiGlb(head, body);
      const a = document.createElement("a");
      a.download = "YuiIII.glb";
      a.href = URL.createObjectURL(new Blob([buf]));
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      $("status").textContent = e.message;
      console.error(e);
    } finally {
      $("save").disabled = false;
    }
  };
  main.onpointerdown = (e) => {
    main.setPointerCapture(e.pointerId);
  };
  main.onpointermove = (e) => {
    if (main.hasPointerCapture(e.pointerId)) {
      $("yaw").value = +$("yaw").value - e.movementX * 0.45;
      tilt = T.MathUtils.clamp(tilt + e.movementY * 0.006, -1.4, 1.4);
      draw();
    }
  };
  // Unobstructed presentation. Drag to rotate, tap to reveal controls.
  if (location.hash === "#exhibit") {
    const panels = document.querySelectorAll("header,footer");
    let clean = false;
    const togglePanels = () => {
      clean = !clean;
      panels.forEach((panel) => {
        panel.style.display = clean ? "none" : "";
      });
      resize();
    };
    $("yaw").value = 45;
    $("amount").value = 100;
    togglePanels();
    let start;
    main.addEventListener("pointerdown", (e) => {
      start = [e.clientX, e.clientY];
    });
    main.addEventListener("pointerup", (e) => {
      if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 4)
        togglePanels();
      start = undefined;
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && clean) togglePanels();
      if (e.code === "Space" && clean && !e.repeat) {
        e.preventDefault();
        $("play").click();
      }
    });
  }
  window.onresize = resize;
  resize();
  if (["#skin", "#nape", "#ear", "#lids"].includes(location.hash)) {
    if (location.hash === "#nape") $("yaw").value = 135;
    if (location.hash === "#ear") $("yaw").value = 90;
    $("hair").click();
    if (location.hash === "#lids") $("play").click();
  }
  if (location.hash === "#nose" || location.hash === "#temple") {
    tilt = location.hash === "#nose" ? -0.69 : 0;
    $("yaw").value = location.hash === "#nose" ? 0 : 43;
    draw();
  }
  if (["#glance", "#wonder", "#wink"].includes(location.hash))
    $(location.hash.slice(1)).click();
  if (location.hash === "#gentle") {
    $("amount").value = 40;
    draw();
  }
  if (location.hash === "#joy") $("portrait").click();
  if (location.hash === "#profile") $("side").click();
  if (location.hash === "#skull") {
    $("clay").click();
    $("side").click();
  }
  if (location.hash === "#right45") {
    $("yaw").value = 45;
    $("amount").value = 100;
    draw();
  }
  if (location.hash === "#laugh") {
    portrait = true;
    $("play").click();
  }
  if (location.hash === "#smile") $("play").click();
  if (location.hash === "#sway") $("sway").click();
  if (location.hash === "#wind") $("breeze").click();
  // Review hooks are dormant in the standalone viewer. Use a separate
  // attribute so the ID pass cannot contaminate the live skin colours.
  const eyesSet = new Set(eyeIds),
    tongueSet = new Set(tongueIds);
  function region(i) {
    if (eyesSet.has(i)) return "眼球";
    if (tongueSet.has(i)) return "舌";
    switch (regions[i]) {
      case 5:
        return "上唇";
      case 6:
        return "下唇";
      case 7:
        return "口内";
      case 22:
        return "耳";
      case 27:
      case 29:
        return "眉周辺";
      case 32:
      case 33:
        return "まぶた";
      case 36:
        return "鼻";
      case 39:
      case 40:
      case 41:
      case 42:
        return "頬";
    }
    if (poses[0][3 * i + 1] < -103) return "首";
    return "頭部";
  }
  window.inspectYui = (x, y) => {
    const bounds = renderer.domElement.getBoundingClientRect();
    const ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(
        (2 * (x - bounds.left)) / bounds.width - 1,
        1 - (2 * (y - bounds.top)) / bounds.height,
      ),
      camera,
    );
    const visible = [];
    scene.traverseVisible((obj) => {
      if (obj.isMesh) visible.push(obj);
    });
    const hit = ray.intersectObjects(visible, false)[0];
    if (!hit) return { name: "背景" };
    const { object, faceIndex, point } = hit;
    let root = object;
    while (root.parent && root.parent !== head && root.parent !== scene)
      root = root.parent;
    const name =
      object === face
        ? region(hit.face.a)
        : root === hair
          ? "髪"
          : root === arch
            ? "上歯"
            : root === body
              ? "衣服"
              : object.material === gold
                ? "ピアス"
                : "まつ毛・まぶた";
    return { name, faceIndex, point: head.worldToLocal(point).toArray() };
  };
  let ids, wireView, normalView;
  window.yuiInspectMode = (mode) => {
    const show = mode === "regions";
    if (show && !ids) {
      const palette = {
        頭部: 0xffc888,
        眼球: 0x235ca2,
        舌: 0xa72b63,
        上唇: 0xe96865,
        下唇: 0xff9aaf,
        口内: 0x642c3e,
        頬: 0xf3a569,
        眉周辺: 0x90b6d8,
        鼻: 0xe9a149,
        まぶた: 0x63c0b5,
        首: 0x98a284,
        耳: 0xd59ac3,
      };
      const colors = new T.Float32BufferAttribute(
        new Float32Array(pos.count * 3),
        3,
      );
      for (let i = 0; i < pos.count; i++)
        new T.Color(palette[region(i)]).toArray(colors.array, 3 * i);
      ids = {
        colors,
        material: new T.MeshBasicMaterial({ vertexColors: true }),
      };
    }
    g.setAttribute("color", show ? ids.colors : colour);
    if (mode === "wire")
      face.material = wireView ??= new T.MeshBasicMaterial({
        color: 0x443735,
        wireframe: true,
      });
    else if (mode === "normals")
      face.material = normalView ??= new T.MeshNormalMaterial();
    else face.material = show ? ids.material : skin;
    draw();
  };

  // Project the open-eye centres in the fixed 520 x 575 neutral review crop.
  window.yuiPupils = [-30.1, 29.4].map((x) => [
    260 + x * 2.72,
    250 - orbitHeight(x) * 2.72,
  ]);
  window.ready = true;
}
start().catch((e) => {
  $("status").textContent = e.message;
  console.error(e);
});
