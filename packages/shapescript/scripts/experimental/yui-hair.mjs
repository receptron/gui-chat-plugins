import { depthOffset, portraitSlope } from "./yui-head.mjs";
import * as T from "three";

// Rounded locks following the part, with a finer comb of highlights along
// each crest. Bake the strands into one indexed mesh for both renderers.
export function addHair(head, animate = false) {
  const p = [],
    c = [],
    uv = [],
    idx = [];
  const base = new T.Color(0x492c20);
  const V = T.Vector3,
    { sin, cos, PI } = Math;
  const falloff = (a, b) => Math.exp(-a * a - b * b);
  function shape({ x, y, z }) {
    const fringe =
      falloff((x + 38) / 34, (y - 36) / 35) * T.MathUtils.smoothstep(z, 45, 72);
    const lift =
      falloff((x - 51) / 32, (y - 30) / 48) * T.MathUtils.smoothstep(z, 22, 56);
    const temple = falloff((Math.abs(x) - 65) / 20, (y + 3) / 42);
    p.push(
      x +
        fringe * 7.7 +
        lift * 4 +
        Math.sign(x) *
          (temple * 7.4 + 5 * falloff((y + 36) / 34, (Math.abs(x) - 93) / 22)),
      y -
        5 * fringe -
        10 * T.MathUtils.smoothstep(y, 80, 123) -
        15 *
          T.MathUtils.smoothstep(-y, 32, 96) *
          T.MathUtils.smoothstep(95 - Math.abs(x), 0, 45) +
        4 * lift +
        10 *
          falloff(z / 25, (y + 20) / 31) *
          T.MathUtils.smoothstep(Math.abs(x), 58, 83),
      z + fringe * 10 - temple - 3 * falloff((z + 88) / 57, (y - 4) / 69),
    );
  }
  const locks = [],
    ribbons = [];
  function grid(m, n, point, closed = true, headSpace = false) {
    locks.push({ start: p.length, m, n });
    for (let i = 0; i <= m; i++) {
      const sample = point(i / m);
      for (let j = 0; j < n; j++) {
        const id = p.length / 3;
        let [pt, brightness] = sample(j / n);
        if (headSpace) p.push(pt.x, pt.y, pt.z);
        else shape(pt);
        const { x, y } = pt;
        brightness *=
          0.82 +
          0.76 *
            falloff((x + 5) / 24, (y - 51) / 27) *
            T.MathUtils.smoothstep(pt.z, 45, 70) +
          1.35 * falloff((x + 8) / 66, (y - 81) / 32) +
          0.35 * falloff((x - 70) / 47, (y - 29) / 35);
        uv.push(j / n, i / m);
        c.push(base.r * brightness, base.g * brightness, base.b * brightness);
        if (i && (closed || j)) {
          const prev = j ? id - 1 : id + n - 1;
          idx.push(prev - n, prev, id, prev - n, id, id - n);
        }
      }
    }
  }
  // Underlayer closes the crown and follows the nape.
  grid(17, 52, (t) => (u) => {
    const a = 2 * PI * u;
    const stop =
      0.94 +
      0.045 * sin(6 * a) +
      0.038 * cos(11 * a) +
      1.66 * T.MathUtils.smoothstep(0.73 - cos(a) - 0.21 * sin(a), 0, 0.87);
    const b = t * stop;
    const drop = Math.max(0, b - 1.64);
    return [
      new V(
        78 * sin(a) * sin(b) + 14 * drop * sin(a),
        17 + 95 * cos(b) - 6 * drop,
        -9 + 98 * cos(a) * sin(b) + 25 * drop * cos(a),
      ),
      0.48,
    ];
  });

  let seed = 453;
  function rand() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function lock(knots, width, depth, normal, shade = 1) {
    const points = knots.map((q) => new V(...q));
    const controls = [points[0]];
    for (let j = 1; j < points.length - 1; j++) {
      for (const neighbor of [j - 1, j + 1])
        controls.push(points[j].clone().lerp(points[neighbor], 0.32));
    }
    controls.push(points[points.length - 1]);
    const path = new T.CatmullRomCurve3(controls);
    const axis = new V(...normal).normalize();
    const k = rand() * 10;
    const near = normal[2] > 0.4;
    const steps = near ? 25 : 17;
    const frames = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps,
        center = path.getPointAt(t),
        dir = path.getTangentAt(t);
      const side = new V().crossVectors(dir, axis).normalize();
      const up = new V().crossVectors(side, dir);
      const h =
        Math.pow(sin(PI * (0.025 + 0.975 * t)), 0.72 + 0.9 * t ** 4) *
        (1 + 0.065 * sin(12 * t + k));
      return { t, center, side, up, h, dir };
    });
    const tone = Array.from({ length: 16 }, () => 0.94 + 0.14 * rand());
    grid(steps, 13, (t) => {
      const { center, side, up, h } = frames[Math.round(t * steps)];
      return (u) => {
        const j = Math.round(13 * u),
          a = -u * 2 * PI;
        const x = sin(a),
          y = cos(a);
        const pt = center
          .clone()
          .addScaledVector(side, width * x * h * (near ? 1.13 : 1.045))
          .addScaledVector(up, depth * y * h * 0.69);
        return [
          pt,
          shade *
            tone[j] *
            (0.64 + 0.56 * y) *
            (0.57 +
              0.51 * sin(PI * t) +
              0.25 * Math.pow(Math.max(0, cos(18 * t + k * 0.5 + 2 * x)), 9)),
        ];
      };
    });
    // Lay down a ribbon per strand, combed along the curved envelope.
    // Tips bend independently and a few hairs lift away at the crown.
    const count = width < 5 ? 6 : near ? 12 : 8;
    for (let j = 0; j < count; j++) {
      const v = ((j + rand()) / count) * 2 - 1;
      const fly = j % 7 === 0;
      const w = fly ? 0.068 + rand() * 0.07 : 0.1 + rand() * 0.19;
      const lift = fly ? 3 + rand() * 6 : rand() * 1.8;
      const phase = rand() * PI * 2;
      const kink = (rand() - 0.5) * (fly ? 9 : 3.4);
      const length = (rand() - 0.4) * (near ? 9 : 10);
      const light = (0.85 + Math.pow(rand(), 2) * 0.78) * shade;
      ribbons.push({ start: p.length, m: frames.length - 1, n: 2 });
      for (const { t, center, side, up, h, dir } of frames) {
        const tip = t ** 5;
        const x = v + 0.086 * sin(8 * t + phase);
        const y = Math.sqrt(Math.max(0, 1 - x * x));
        const q = center
          .clone()
          .addScaledVector(
            up,
            depth * y * h * 0.72 +
              lift * (sin(t * PI) + 0.14 * sin(16 * t + phase)) +
              tip * kink * 0.5,
          )
          .addScaledVector(side, width * x * h + tip * kink)
          .addScaledVector(dir, tip * length);
        const id = p.length / 3;
        for (const a of [-1, 1]) {
          const pt = q
            .clone()
            .addScaledVector(side, a * w * Math.pow(sin(PI * t), 0.5));
          const val =
            light *
            (0.65 + 0.35 * sin(t * PI) + 0.18 * sin(10 * t + phase)) *
            (1 + 0.2 * a);
          shape(pt);
          uv.push(((j || 0.1) + a * 0.1) / count, t);
          c.push(base.r * val, base.g * val, base.b * val);
        }
        if (t > 0) idx.push(id - 2, id - 1, id, id - 1, id + 1, id);
      }
    }
  }
  // Continuous combed mantle. Adjacent waves share vertices all the way
  // from the offset part to the scalloped nape. Tuck the open edges inside.
  const mantle = [
    [14, 110, 0],
    [53, 102, 5],
    [86, 65, 0],
    [101, 15, 2],
    [98, -23, 11],
    [84, -55, 10],
    [61, -68, 0],
    [47, -78, -6],
  ];
  grid(
    36,
    128,
    (t) => {
      const k = t * (mantle.length - 1),
        i = Math.min(mantle.length - 2, Math.floor(k)),
        f = k - i;
      const [r, y, sweep] = mantle[i].map((v, j) => {
        const b = mantle[i + 1][j],
          a = mantle[Math.max(0, i - 1)][j],
          d = mantle[Math.min(i + 2, mantle.length - 1)][j];
        return (
          v +
          f *
            (0.5 * (b - a) +
              f *
                (a -
                  2.5 * v +
                  2 * b -
                  0.5 * d +
                  f * (1.5 * (v - b) + 0.5 * (d - a))))
        );
      });
      return (u) => {
        const a = 1.54 + 3.21 * u;
        const wave = 26 * a + 2 * sin(6 * a) + 1.8 * sin(t * 5 + a);
        const edge = T.MathUtils.smoothstep(Math.min(u, 1 - u), 0, 0.095);
        const radius =
          r * (0.68 + 0.32 * edge) + t * (2.5 * cos(wave) + 4 * sin(8 * a));
        const tail =
          t ** 6 * (9 * cos(wave) + 4.5 * sin(49 * a) + 4 * sin(9 * a));
        return [
          new V(
            12 * (1 - t) ** 4 + radius * sin(a) + sweep * cos(a),
            y + tail,
            radius * cos(a) - 12 - sweep * sin(a),
          ),
          0.92 + 0.15 * cos(wave) + 0.09 * cos(2 * wave),
        ];
      };
    },
    false,
  );
  // A few free locks follow the surface and turn out near the ears.
  for (let i = 0; i < 12; i++) {
    const a = 1.68 + ((2 * PI - 3.36) * i) / 11,
      x = sin(a),
      z = cos(a);
    const at = (r, y, w = 0) => [x * r + z * w, y, z * r - 12 - x * w];
    lock(
      [
        [12, 106, -24],
        at(57, 101, 6),
        at(89, 63, 0),
        at(101, 8, 6),
        at(99, -22, 9),
        at(87, -54, 10),
        at(70, -78, 0),
        at(69 + 7 * sin(i * 7), -89 + 6 * sin(i * 3.5), -10),
      ],
      16,
      5,
      [x, 0.26, z],
      0.96 + 0.15 * cos(i * 3),
    );
  }
  // Locks starting at the offset part. Comb the far side behind the ear.
  lock(
    [
      [7, 98, -10],
      [47, 90, -12],
      [81, 62, -8],
      [93, 29, -21],
      [102, -14, -40],
      [88, -60, -29],
      [71, -82, -28],
    ],
    18,
    10,
    [1, 0.15, 0.4],
    0.84,
  );
  // The front locks arc out from the forehead and merge into the crown.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = 12 * i;
      lock(
        [
          [12, 88, 10],
          [sign * 21, 105 - i, 4 + z],
          [sign * 59, 87, 12 + z],
          [sign * (78 + 3 * i), 58, 3 + z],
          [sign * (94 + 2 * i), 20, -30 + z],
          [sign * 98, -7, -59 + z],
          [sign * 82, -52, -66 + z],
        ],
        24,
        10,
        [sign, 0.5, 0.25],
        0.71 + i * 0.11,
      );
    }
    for (let i = 0; i < 3; i++) {
      lock(
        [
          [sign * 83, 31, -32 - i * 12],
          [sign * 79, 4, -31 - i * 9],
          [sign * 73, -32, -27 - i * 8],
          [sign * 64, -56, -16 - i * 13],
          [sign * (52 + i * 5), -75, 1 - i * 8],
          [sign * (61 + i * 6), -83, 6 - i * 9],
        ],
        18,
        9,
        [sign, 0.07, 0.9],
        0.45,
      );
    }
  }
  lock(
    [
      [17, 85, 61],
      [1, 91, 74],
      [-8, 57, 89],
      [-24, 40, 90],
      [-46, 25, 80],
    ],
    6,
    3,
    [-0.1, 0.2, 1],
    1.25,
  );
  lock(
    [
      [11, 87, 64],
      [-7, 95, 73],
      [-50, 74, 84],
      [-72, 31, 77],
      [-106, -4, 59],
      [-121, 1, 46],
    ],
    7,
    4,
    [-0.25, 0.21, 1],
    1.12,
  );
  lock(
    [
      [-22, 90, 46],
      [-48, 93, 65],
      [-82, 53, 62],
      [-92, 7, 55],
      [-108, -19, 29],
      [-93, -60, 16],
    ],
    6,
    5,
    [-0.55, 0.2, 1],
    1.33,
  );
  lock(
    [
      [8, 100, 16],
      [-44, 77, 58],
      [-85, 34, 50],
      [-91, -11, 58],
      [-81, -45, 37],
      [-54, -62, 21],
    ],
    6,
    4,
    [-0.4, 0.2, 1],
    0.94,
  );
  lock(
    [
      [25, 102, 9],
      [8, 104, 24],
      [-15, 104, 64],
      [-25, 59, 82],
      [-60, 30, 84],
      [-98, 26, 65],
    ],
    11,
    4,
    [-0.25, 0.3, 1],
    1.1,
  );
  lock(
    [
      [4, 101, 12],
      [33, 109, 6],
      [61, 84, -3],
      [84, 43, -22],
      [102, 20, -31],
      [98, -16, -34],
      [98, -61, -43],
    ],
    8,
    6,
    [1, 0.3, 0.1],
    1.16,
  );
  lock(
    [
      [16, 94, 55],
      [7, 76, 83],
      [3, 39, 93],
      [-15, 24, 87],
      [-37, 24, 81],
    ],
    2.2,
    1.4,
    [-0.1, 0.3, 1],
    1.6,
  );
  lock(
    [
      [-4, 97, 64],
      [-53, 92, 74],
      [-85, 28, 69],
      [-114, -6, 50],
      [-125, 0, 42],
    ],
    3,
    2,
    [-0.3, 0.1, 1],
    1.3,
  );
  lock(
    [
      [21, 88, 64],
      [34, 60, 84],
      [70, 14, 64],
      [63, -12, 23],
    ],
    3,
    2,
    [0.5, 0.2, 1],
    0.9,
  );
  lock(
    [
      [-57, 67, 36],
      [-95, -14, 37],
      [-88, -43, 45],
      [-52, -71, 46],
    ],
    3,
    2,
    [-0.7, 0.1, 1],
    1.4,
  );
  lock(
    [
      [22, 85, 8],
      [52, 90, -41],
      [91, 38, -60],
      [96, -1, -72],
      [74, -49, -74],
      [60, -75, -54],
    ],
    26,
    9,
    [0.8, 0.25, -0.5],
    0.8,
  );
  lock(
    [
      [33, 69, -33],
      [77, 17, -52],
      [87, -20, -59],
      [74, -55, -31],
      [47, -86, -29],
    ],
    23,
    10,
    [0.8, 0.25, -0.5],
    0.65,
  );
  const fringe = [
    [
      [17, 87, 45],
      [1, 100, 35],
      [-46, 89, 35],
      [-82, 53, 32],
      [-97, 7, 19],
      [-91, -47, 9],
      [-52, -87, 7],
    ],
    [
      [22, 85, 48],
      [0, 97, 46],
      [-45, 86, 57],
      [-74, 54, 54],
      [-100, 4, 42],
      [-108, -21, 30],
      [-89, -62, 23],
    ],
    [
      [16, 85, 53],
      [-8, 92, 59],
      [-50, 71, 69],
      [-70, 34, 59],
      [-84, -6, 50],
      [-80, -43, 36],
      [-68, -65, 33],
    ],
    [
      [20, 81, 55],
      [-1, 90, 61],
      [-44, 78, 73],
      [-68, 48, 69],
      [-94, 22, 56],
      [-115, 13, 44],
    ],
    [
      [19, 84, 53],
      [-14, 90, 65],
      [-44, 68, 77],
      [-64, 43, 74],
      [-89, 30, 62],
      [-113, 19, 48],
    ],
    [
      [16, 83, 55],
      [-2, 87, 67],
      [-24, 65, 82],
      [-45, 48, 83],
      [-66, 24, 72],
      [-85, 8, 60],
    ],
    [
      [16, 83, 55],
      [4, 82, 75],
      [-8, 56, 86],
      [-29, 49, 87],
      [-54, 39, 78],
      [-84, 17, 63],
    ],
    [
      [14, 81, 55],
      [11, 78, 75],
      [10, 49, 87],
      [-6, 31, 94],
      [-30, 24, 91],
    ],
    [
      [11, 78, 51],
      [24, 95, 24],
      [63, 86, 23],
      [86, 55, 21],
      [98, 7, -24],
      [94, -42, -63],
      [67, -86, -91],
    ],
    [
      [11, 80, 50],
      [32, 95, 36],
      [64, 81, 36],
      [82, 41, 30],
      [95, 4, -12],
      [94, -24, -44],
      [73, -55, -73],
    ],
    [
      [11, 78, 51],
      [32, 92, 47],
      [54, 77, 58],
      [73, 41, 43],
      [86, 11, 9],
      [95, -12, -21],
    ],
    [
      [11, 71, 56],
      [27, 86, 64],
      [48, 72, 68],
      [64, 39, 55],
      [78, 17, 25],
      [86, 10, 5],
    ],
    [
      [9, 73, 55],
      [22, 81, 71],
      [37, 64, 77],
      [54, 32, 72],
      [68, 16, 55],
      [75, 1, 8],
    ],
  ];
  fringe.forEach((pts, i) => {
    pts = pts.map(([x, y, z]) => [x, y + Math.max(0, y - 62) * 0.35, z]);
    const s = i < 8 ? -1 : 1;
    const axis = [0.39 * s, 0.31, 1];
    lock(
      pts,
      [21, 21, 18, 18, 16, 15, 8, 3.2, 23, 19, 19, 17, 11][i],
      i === 7 ? 4.5 : 8,
      axis,
      0.95 + 0.16 * cos(i * 4),
    );
  });
  // Blend the top of each lock into a common curved crown.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const crown =
      129 -
      0.0055 * (x + 7) ** 2 -
      0.004 * (z + 2) ** 2 -
      7 * Math.exp(-(((x - 15) / 10) ** 2));
    const k = T.MathUtils.smoothstep(y, 76, 113) * 0.83;
    p[i + 1] = y + k * (crown - y);
    p[i] *= 1 - 0.114 * T.MathUtils.smoothstep(y, 0, 85);
    p[i + 1] -=
      1 * Math.exp(-(((x - 17) / 14) ** 2)) * T.MathUtils.smoothstep(y, 75, 95);
    p[i] -= x * 0.045 * T.MathUtils.smoothstep(-y, 5, 65);
    p[i + 1] -=
      1 *
      T.MathUtils.smoothstep(z, 62, 80) *
      T.MathUtils.smoothstep(-x, 8, 26) *
      T.MathUtils.smoothstep(55 - y, 2, 40);
    // Round the temple into the loose curl behind the ear.
    const sweep =
      falloff((y - 5) / 34, (z + 54) / 37) *
      T.MathUtils.smoothstep(Math.abs(x), 56, 84);
    p[i] -= Math.sign(x) * sweep * 9;
    p[i + 1] += sweep * (8 + 6 * sin(z * 0.08));
    p[i + 2] += sweep * 6;
    const ends = T.MathUtils.smoothstep(-y, 25, 95);
    p[i] *=
      1 -
      0.057 *
        Math.exp(-(((y + 28) / 30) ** 2)) *
        T.MathUtils.smoothstep(Math.abs(x), 75, 110);
    p[i] *=
      1 -
      0.16 *
        T.MathUtils.smoothstep(-z, 12, 52) *
        T.MathUtils.smoothstep(y, -56, 0);
    p[i] += ends * (2.5 * sin(x * 0.21 + z * 0.17) - x * 0.055);
    p[i + 1] +=
      ends * (2 * sin(z * 0.16 + x * 0.09) + 1 + Math.max(0, -y - 84) * 0.29);
    p[i + 2] +=
      ends * (8 * sin(x * 0.06) + 5) * T.MathUtils.smoothstep(-z, 25, 85);
  }
  // Fine independent tufts break the silhouette. Keep the guide curves in
  // portrait coordinates so the outer wisps can be tuned against the sheet.
  function tuft(knots, count, width, light) {
    const path = new T.CatmullRomCurve3(knots.map((k) => new V(...k)));
    const frames = Array.from({ length: 20 }, (_, i) => {
      const t = i / 19,
        center = path.getPointAt(t),
        dir = path.getTangentAt(t);
      const side = new V(dir.y, -dir.x, 0).normalize();
      return { t, center, side, dir };
    });
    for (let j = 0; j < count; j++) {
      const phase = rand() * 6.28,
        spread = (2 * j) / count - 1;
      const lift = rand() * 7;
      const brightness = (0.55 + rand() ** 2 * 2.45) * light;
      const wander = (rand() - 0.5) * 12,
        tail = (rand() - 0.4) * 18;
      const glintCenter = 0.3 + 0.21 * sin(phase);
      const radius = 0.059 + rand() ** 1.8 * 0.25;
      ribbons.push({ start: p.length, m: frames.length - 1, n: 2 });
      for (const { t, center, side, dir } of frames) {
        const h = sin(PI * t) ** 0.47;
        const id = p.length / 3;
        const offset =
          (width * spread + 1.1 * sin(11 * t + phase)) * h + t ** 4 * wander;
        for (const s of [-1, 1]) {
          const pt = center
            .clone()
            .addScaledVector(side, offset + s * radius * h)
            .addScaledVector(dir, tail * t ** 4);
          p.push(pt.x, pt.y, pt.z + h * lift);
          uv.push(0.45 + 0.02 * s, t);
          // A secondary, narrower streak follows each ribbon.
          const filament = falloff((t - glintCenter) / 0.063, spread * 0.86);
          const value =
            brightness * (0.68 + 0.21 * cos(15 * t + phase) + 1.9 * filament);
          c.push(base.r * value, base.g * value, base.b * value);
        }
        if (t > 0) idx.push(id - 2, id - 1, id, id - 1, id + 1, id);
      }
    }
  }
  tuft(
    [
      [13, 82, 66],
      [-3, 111, 45],
      [-34, 115, 34],
      [-61, 91, 35],
      [-82, 66, 31],
      [-102, 48, 22],
      [-108, 24, 24],
    ],
    10,
    6,
    1.14,
  );
  tuft(
    [
      [13, 83, 77],
      [-10, 101, 85],
      [-45, 91, 76],
      [-68, 62, 75],
      [-79, 42, 77],
      [-106, 23, 66],
    ],
    15,
    9,
    1.15,
  );
  tuft(
    [
      [12, 70, 66],
      [11, 60, 90],
      [2, 32, 93],
      [-13, 16, 86],
      [-31, 22, 78],
    ],
    11,
    3,
    0.91,
  );
  tuft(
    [
      [12, 71, 68],
      [-7, 65, 92],
      [-27, 37, 94],
      [-53, 19, 91],
      [-82, 8, 83],
      [-113, 10, 73],
    ],
    16,
    7,
    0.91,
  );
  tuft(
    [
      [16, 83, 71],
      [41, 83, 82],
      [49, 59, 73],
      [59, 32, 64],
      [68, 6, 64],
      [68, -24, 24],
    ],
    11,
    5,
    0.93,
  );
  tuft(
    [
      [12, 72, 65],
      [32, 110, 44],
      [57, 101, 35],
      [76, 76, 27],
      [88, 38, 33],
      [110, 8, 26],
      [114, -18, 11],
    ],
    9,
    5,
    0.92,
  );
  tuft(
    [
      [-75, 51, 70],
      [-93, 1, 65],
      [-111, -25, 42],
      [-110, -53, 22],
      [-90, -71, 6],
    ],
    14,
    5,
    1.13,
  );
  tuft(
    [
      [-64, 28, 70],
      [-88, -7, 65],
      [-96, -39, 57],
      [-81, -72, 41],
      [-87, -87, 27],
    ],
    15,
    6,
    1.1,
  );
  tuft(
    [
      [63, 43, 56],
      [80, 17, 50],
      [101, -4, 32],
      [112, -30, 24],
      [100, -58, 16],
    ],
    12,
    5,
    1.14,
  );
  // Face-framing layers curl under the ear, then turn out at the nape.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const x = sign * (88 - 4 * i),
        z = -31 - 13 * i;
      lock(
        [
          [x, 35, z],
          [x + sign * 8, 1, z - 10],
          [x + sign * 7, -32, z - 6],
          [x - sign * 6, -54, z + 12],
          [x - sign * 15, -69 - i * 4, z + 25],
          [x - sign * (9 - i * 2), -72 - i * 4, z + 35],
        ],
        10 + i,
        7,
        [sign, 0, 0.32],
        1.14 - 0.07 * i,
      );
    }
  }
  tuft(
    [
      [-47, 75, 68],
      [-79, 52, 69],
      [-93, 22, 64],
      [-99, 10, 63],
      [-103, -9, 47],
    ],
    11,
    7,
    0.78,
  );
  tuft(
    [
      [62, 56, 61],
      [81, 26, 52],
      [105, 5, 29],
      [116, -18, 8],
      [109, -45, 5],
    ],
    11,
    6,
    0.83,
  );
  tuft(
    [
      [13, 93, 46],
      [7, 109, 51],
      [-13, 104, 73],
      [-38, 76, 80],
      [-76, 25, 73],
    ],
    14,
    8,
    1.05,
  );
  tuft(
    [
      [14, 94, 41],
      [32, 103, 44],
      [57, 81, 61],
      [73, 55, 54],
      [83, 30, 37],
    ],
    9,
    9,
    1.08,
  );
  lock(
    [
      [11, 97, 53],
      [9, 80, 85],
      [4, 50, 94],
      [-4, 31, 99],
      [-18, 23, 98],
    ],
    4,
    2,
    [-0.2, 0.15, 1],
    1.22,
  );
  lock(
    [
      [-32, 76, 82],
      [-47, 40, 71],
      [-61, 21, 57],
      [-65, -10, 29],
      [-61, -27, 24],
    ],
    4,
    3,
    [-0.4, 0, 1],
    0.82,
  );
  lock(
    [
      [44, 75, 62],
      [55, 43, 63],
      [61, 15, 42],
      [61, -9, 40],
      [64, -25, 32],
    ],
    4,
    3,
    [0.4, 0, 1],
    0.69,
  );
  lock(
    [
      [13, 95, 45],
      [11, 82, 74],
      [6, 55, 90],
      [-2, 32, 94],
      [-10, 22, 97],
      [-23, 18, 95],
    ],
    3.6,
    2,
    [-0.2, 0.15, 1],
    1.3,
  );
  lock(
    [
      [4, 96, 66],
      [-8, 77, 82],
      [-32, 32, 93],
      [-59, 21, 84],
      [-78, 4, 70],
      [-98, 8, 54],
    ],
    6,
    3,
    [-0.2, 0.15, 1],
    1.18,
  );
  // Sweep over the temple, crossing the vertical locks beneath.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      lock(
        [
          [sign * 22, 102, 14],
          [sign * 58, 101 - i * 3, -14 + i * 9],
          [sign * (62 + i * 4), 85 - i * 7, -32 + i * 13],
          [sign * (78 + i * 3.7), 56 - i * 8, -68 + i * 12],
          [sign * (79 + i * 4.6), 29 - i * 6, -99 + i * 10],
          [sign * (67 + i * 4.5), 6 - i * 5, -117 + i * 7],
          [sign * (44 + i * 5), -10 - i * 5 + 7 * cos(i * 3), -126 + i * 5],
          [
            sign * (30 + i * 5),
            -4 - i * 6 + 10 * cos(i * 3),
            -131 + i * 4 + 6 * sin(i * 4),
          ],
        ],
        13 + (i % 3),
        7,
        [sign, 0.3, -0.34],
        1.23 - 0.06 * i,
      );
    }
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      lock(
        [
          [sign * 71, 17, 2],
          [sign * (89 + i * 3), 0, -16 - i * 9],
          [sign * (102 + i * 3), -24, -19 - i * 10],
          [sign * (89 + i * 3), -55, -23 - i * 8],
          [sign * (72 + i * 7), -69, -15 - i * 10],
          [sign * (78 + i * 7), -78, -10 - i * 7],
        ],
        8,
        5,
        [sign, 0, 0.6],
        1.3,
      );
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++)
      tuft(
        [
          [s * 80, -21, -23 - 8 * i],
          [s * (79 - i * 3), -54, -31 - 9 * i],
          [s * (67 - i * 4), -81, -14 - 10 * i],
          [s * (56 - i * 3), -93, 1 - 10 * i],
        ],
        8,
        6,
        0.84,
      );
    tuft(
      [
        [s * 76, 60, 40],
        [s * 88, 19, 2],
        [s * 96, 0, -31],
        [s * 101, -32, -62],
        [s * 77, -62, -49],
      ],
      12,
      8,
      1.23,
    );
  }
  tuft(
    [
      [16, 91, 67],
      [17, 74, 82],
      [10, 49, 86],
      [-3, 32, 89],
      [-25, 24, 79],
    ],
    12,
    4,
    1.28,
  );
  tuft(
    [
      [8, 94, 66],
      [12, 74, 79],
      [1, 41, 86],
      [-14, 32, 89],
      [-36, 27, 80],
    ],
    10,
    3,
    1.45,
  );
  for (const sign of [-1, 1]) {
    tuft(
      [
        [sign * 64, 60, 52],
        [sign * 87, 22, 8],
        [sign * 95, 12, -28],
        [sign * 92, -4, -70],
        [sign * 75, -27, -94],
      ],
      14,
      8,
      1.58,
    );
    tuft(
      [
        [sign * 81, -19, -47],
        [sign * 85, -49, -27],
        [sign * 71, -77, -12],
        [sign * 58, -85, 6],
      ],
      14,
      5,
      1.48,
    );
  }
  // Sweep the lower bob forward. Curve the silhouette over the ear,
  // including the fine ribbons that stand away from the main locks.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    // Pull the front hairline into the off-centre part.
    const split =
      falloff((x - 12) / 14, (y - 70) / 19) * T.MathUtils.smoothstep(z, 43, 71);
    p[i] -= split * 3.5;
    p[i + 1] -= split * 6.3;
    p[i + 2] += split * 4;
    // Offset the crown and open a crescent of forehead below the part.
    const crownShift = T.MathUtils.smoothstep(y, 8, 90);
    const bang =
      falloff((x + 14) / 36, (y - 35) / 30) * T.MathUtils.smoothstep(z, 56, 80);
    p[i] -=
      10 * crownShift * T.MathUtils.smoothstep(Math.abs(x - 10), 8, 55) +
      2.6 * bang +
      5 * falloff((y + 45) / 29, (Math.abs(x) - 100) / 22);
    p[i + 1] += 1.5 * crownShift - 1.4 * bang;
    p[i + 2] += 4 * bang;
    const rear = T.MathUtils.smoothstep(-z, 15, 95);
    const tip = T.MathUtils.smoothstep(-y, 32, 91);
    const part = falloff((x - 12) / 28, (y - 101) / 31);
    const curl =
      falloff((z + 48) / 46, (y + 20) / 48) *
      T.MathUtils.smoothstep(Math.abs(x), 56, 92);
    p[i] += Math.sign(x) * tip * 5;
    p[i + 1] += part * 6 + curl * (11 * sin(z * 0.056 + 1) + 4) - tip * 3;
    p[i + 2] += rear * (8 + tip * 6) - curl * 6;
    const nape =
      T.MathUtils.smoothstep(-y, 54, 100) * T.MathUtils.smoothstep(-z, 0, 48);
    p[i + 1] += nape * (-1 + Math.max(0, -y - 85) * 0.35);
    p[i + 2] += nape * 5;
    p[i] += nape * 6 * Math.sign(x);
    const tail = T.MathUtils.smoothstep(-y, 44, 98);
    const ripple = sin(0.21 * x + 0.16 * z) + 0.65 * cos(0.29 * z - 0.14 * x);
    p[i + 1] +=
      tail * (3.3 * ripple + 8 - 9 * T.MathUtils.smoothstep(-z, 25, 82));
    p[i] -= tail * x * (0.15 + 0.04 * sin(z * 0.19));
    p[i + 2] -= tail * (8 + 4 * cos(x * 0.17));
    const tuck =
      falloff((z - 8) / 39, (y - 1) / 24) * T.MathUtils.smoothstep(x, 62, 95);
    p[i + 1] += 12 * tuck;
    p[i + 2] -= 7 * tuck;
    p[i + 2] += 11 * falloff((z + 130) / 26, y / 40);
    p[i + 1] -= 19 * falloff((z + 117) / 38, (y + 13) / 24);
    p[i] += 4 * falloff((y - 52) / 45, (x + 88) / 34);
    p[i + 1] +=
      1.8 *
      falloff((y - 15) / 21, (x + 33) / 25) *
      T.MathUtils.smoothstep(z, 60, 78);
  }
  const wispStart = p.length;
  const strands = [];
  // Flyaway strands follow independent guides from the part. Taper
  // both ends so the fine locks cast broken shadows across the brow.
  function wisps(knots, count, radius, spread, tone, profile = false) {
    const path = new T.CatmullRomCurve3(knots.map((q) => new V(...q)));
    const steps = 20;
    const frames = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps,
        dir = path.getTangentAt(t);
      return [
        t,
        path.getPointAt(t),
        (profile
          ? new V(0, -dir.z, dir.y)
          : new V(dir.y, -dir.x, 0)
        ).normalize(),
      ];
    });
    for (let j = 0; j < count; j++) {
      const phase = rand() * 2 * PI,
        off = (j / (count - 1) - 0.5) * spread;
      strands.push([p.length, p.length + 6 * frames.length]);
      const tipLength = -rand() * 0.07;
      const width = radius * (0.262 + 0.497 * rand());
      const shade = tone * (0.9 + rand() ** 2 * 2.62);
      for (const [t, center, normal] of frames) {
        const id = p.length / 3,
          taper = sin(PI * t) ** 0.65;
        const dist =
          off * (0.18 + 1.08 * t * sin(t * 2.9)) +
          1.6 * sin(t * 6 + phase) * taper;
        for (const s of [-1, 1]) {
          const pt = (
            t > 0.7 ? path.getPointAt(t + tipLength * t ** 5) : center.clone()
          ).addScaledVector(normal, dist + s * width * taper);
          const drift = 1.7 * cos(phase) * taper;
          p.push(
            pt.x + (profile ? drift : 0),
            pt.y,
            pt.z + (profile ? 0 : drift),
          );
          uv.push(0.5 + s * 0.018, t);
          const val = shade * (1 + 0.23 * s) * (0.6 + 0.6 * taper);
          c.push(base.r * val, base.g * val, base.b * val);
        }
        if (t > 0) idx.push(id - 2, id - 1, id, id - 1, id + 1, id);
      }
    }
  }
  wisps(
    [
      [15, 103, 53],
      [18, 87, 74],
      [13, 59, 91],
      [2, 34, 94],
      [-11, 17, 96],
      [-24, 15, 88],
    ],
    10,
    0.39,
    5,
    0.62,
  );
  wisps(
    [
      [14, 103, 54],
      [14, 82, 81],
      [6, 55, 96],
      [-14, 32, 97],
      [-40, 27, 89],
      [-61, 17, 80],
    ],
    14,
    0.46,
    10,
    1.04,
  );
  wisps(
    [
      [-38, 69, 86],
      [-57, 38, 83],
      [-85, 13, 74],
      [-114, 2, 57],
      [-128, 9, 32],
    ],
    7,
    0.46,
    4,
    1.45,
  );
  wisps(
    [
      [-90, 19, 47],
      [-108, -8, 45],
      [-119, -36, 29],
      [-115, -59, 18],
      [-99, -71, 3],
    ],
    9,
    0.44,
    8,
    1.4,
  );
  wisps(
    [
      [17, 94, 61],
      [40, 78, 81],
      [55, 53, 83],
      [64, 24, 71],
      [62, -16, 41],
    ],
    6,
    0.28,
    5,
    0.75,
  );
  // Loose outer curls follow the bob and flare independently below the ear.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const x = sign * (96 - 6 * i);
      const z = -4 - 10 * i;
      const y = -80 - 3 * i + 5 * sin(i * 4);
      wisps(
        [
          [x, 4, z],
          [x + sign * 7, -29, z - 11],
          [x - sign * 4, -57, z - 5],
          [x - sign * 15, y + 7, z + 5],
          [x + sign * (8 * cos(i * 3) - 9), y + 3 + 5 * sin(i * 9.2), z + 11],
        ],
        9,
        0.69,
        7,
        1.36,
      );
    }
    for (let i = 0; i < 6; i++) {
      const x = sign * (107 - i * 8),
        z = -32 - 11 * i;
      wisps(
        [
          [x - sign * 12, 24, z + 26],
          [x, 1, z + 6],
          [x + 4 * sign, -35, z],
          [x - sign * 6, -61, z + 13],
          [x - sign * 14, -76 - 4 * i, z + 26],
          [x - sign * 19, -82 - 5 * i, z + 36],
        ],
        9,
        0.84,
        11,
        1.37,
        true,
      );
    }
    for (let i = 0; i < 5; i++) {
      const x = sign * (96 + i * 2);
      wisps(
        [
          [sign * 46, 97, 42],
          [sign * 78, 75 - i * 9, 19],
          [x, 44 - i * 8, -21],
          [x, 33 - i * 11, -62],
          [sign * 84, 13 - i * 11, -102],
          [sign * 64, -14 - i * 8, -118],
          [sign * 47, -7 - i * 10, -118 + 4 * sin(i * 4)],
        ],
        8,
        0.67,
        11,
        1.28,
        true,
      );
    }
    wisps(
      [
        [20, 103, 37],
        [sign * 46, 103, 61],
        [sign * 83, 63, 55],
        [sign * 98, 30, 24],
        [sign * 113, 1, 4],
        [sign * 113, -26, -8],
        [sign * 102, -46, -19],
      ],
      6,
      0.53,
      7,
      1.8,
    );
  }
  wisps(
    [
      [14, 98, 61],
      [-21, 107, 65],
      [-63, 78, 74],
      [-90, 43, 66],
      [-107, 24, 50],
      [-111, 6, 33],
      [-104, -6, 34],
    ],
    7,
    0.56,
    5,
    1.84,
  );
  wisps(
    [
      [11, 96, 63],
      [-14, 97, 74],
      [-52, 69, 82],
      [-82, 32, 79],
      [-110, 13, 64],
      [-128, 11, 46],
    ],
    8,
    0.74,
    5,
    1.9,
  );
  wisps(
    [
      [14, 99, 64],
      [16, 76, 87],
      [9, 46, 102],
      [-4, 30, 101],
      [-19, 23, 92],
    ],
    5,
    0.36,
    4,
    1.42,
  );
  wisps(
    [
      [15, 100, 55],
      [13, 84, 83],
      [6, 58, 99],
      [-10, 38, 103],
      [-27, 24, 94],
      [-43, 20, 86],
    ],
    9,
    0.46,
    10,
    1.78,
  );
  wisps(
    [
      [12, 105, 45],
      [-5, 123, 51],
      [-40, 115, 46],
      [-66, 92, 53],
      [-86, 72, 48],
      [-100, 49, 36],
      [-92, 21, 34],
    ],
    5,
    0.47,
    7,
    1.71,
  );
  wisps(
    [
      [-64, 56, 62],
      [-89, 36, 60],
      [-103, 17, 58],
      [-122, 5, 55],
      [-131, 13, 40],
    ],
    5,
    0.56,
    5,
    1.62,
  );
  // Soft ribbons of warm reflected light on the convex waves.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const wave = y + 0.24 * x + 5 * cos(x * 0.087 + z * 0.032);
    const value =
      0.64 +
      1.2 * falloff((wave - 76) / 16, (x + 24) / 58) +
      0.86 * falloff((wave - 58) / 14, (x - 66) / 32) +
      1.14 * falloff((y + 19 + 0.21 * z) / 23, (Math.abs(x) - 101) / 15) +
      0.58 * falloff((y - 43 - 0.41 * z) / 15, (Math.abs(x) - 90) / 21);
    const gain = value / (1 + Math.max(0, c[i] * value - 0.245) * 3.1);
    c[i] *= gain;
    c[i + 1] *= gain * 1.05;
    c[i + 2] *= gain * 1.1;
  }
  // Fine, brushed highlights follow each lock. Use a small, periodic strip
  // with mipmaps to avoid resolving individual fibres at a distance.
  // Sweep the bob back behind the ear and separate the jaw from the ends.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const ear =
      falloff((y + 16) / 31, (x - 70) / 18) *
      T.MathUtils.smoothstep(z, -15, 25);
    p[i] +=
      -4 * ear -
      Math.sign(x) * 12 * falloff((Math.abs(x) - 107) / 26, (y + 51) / 33);
    p[i + 2] -= 17 * ear;
    // Tuck the opposite lock behind the lobe through the full smile.
    const behind =
      falloff((x + 67) / 27, (y + 32) / 32) * T.MathUtils.smoothstep(z, -38, 6);
    p[i + 2] -= 31 * behind;
    p[i] -= 6 * behind;
    const light =
      falloff((x + 14) / 30, (y - 37) / 29) * T.MathUtils.smoothstep(z, 60, 88);
    const shine = 1 + light * (1.25 + 0.6 * sin(0.37 * x - 0.26 * y));
    c[i] += (shine - 1) * 0.026;
    c[i + 1] += (shine - 1) * 0.009;
    c[i + 2] += (shine - 1) * 0.003;
  }
  const pixels = new Uint8Array(256 * 64 * 4);
  const strand = Array.from({ length: 256 }, () => rand());
  for (let row = 0; row < 64; row++) {
    for (let col = 0; col < 256; col++) {
      const a = (2 * PI * col) / 256,
        b = (2 * PI * row) / 64;
      const n =
        strand[(256 + col + Math.round(1.2 * sin(b * 2 + a * 3))) % 256];
      const glint = Math.pow(
        Math.max(0, cos(a * 4 + b * 3 + 0.6 * sin(a * 7))),
        7,
      );
      const val = Math.max(
        23,
        Math.min(
          255,
          104 +
            67 * n +
            18 * sin(a * 37) +
            (animate ? 66 : 39) * sin(a * 6 + sin(b)) +
            glint * 42,
        ),
      );
      const encoded = Math.round(
        255 * new T.Color(val / 255, 0, 0).convertLinearToSRGB().r,
      );
      pixels.set([encoded, encoded, encoded, 255], (row * 256 + col) * 4);
    }
  }
  const map = new T.DataTexture(pixels, 256, 64);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  // Lift the heavier fringe off the brow and tuck the temple behind
  // the helix. Apply the same displacement to fine strands and locks.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2],
      a = Math.abs(x);
    const swept =
      falloff((x + 28) / 26, (y - 25) / 26) * T.MathUtils.smoothstep(z, 59, 82);
    const tuck =
      falloff((a - 68) / 16, (y + 15) / 28) *
      T.MathUtils.smoothstep(z, -28, 10);
    const curl = falloff((x + 102) / 27, (y + 22) / 23);
    p[i] +=
      Math.sign(x) * tuck * 4 -
      4 * swept -
      10 * curl -
      5 * falloff((x + 85) / 25, (y - 45) / 32);
    p[i + 1] +=
      5 * swept -
      13 * falloff((x + 104) / 23, (y - 9) / 21) -
      6 * falloff((a - 60) / 26, (y + 80) / 28);
    p[i + 2] -= tuck * 7;
    // Open a channel between the light curl and the main fringe.
    const part =
      falloff((x - 3) / 20, (y - 43) / 27) * T.MathUtils.smoothstep(z, 62, 88);
    p[i] -= 1.6 * part;
    p[i + 1] += 0.6 * part;
    p[i] += Math.sign(x) * 3 * falloff((a - 87) / 23, (y - 55) / 27);
    p[i + 1] -= 6 * falloff((a - 55) / 21, (y + 87) / 22);
    const shine =
      0.64 +
      1.12 * falloff((x - 6) / 43, (y - 104) / 19) +
      0.73 * falloff((a - 100) / 16, (y + 39) / 38);
    c[i] *= shine;
    c[i + 1] *= shine * 1.07;
    c[i + 2] *= shine * 1.18;
  }
  // A few separated strands over the forehead, then the small curls
  // which turn away from the cheeks and frame the lobes.
  wisps(
    [
      [14, 102, 58],
      [9, 74, 93],
      [-4, 49, 99],
      [-18, 32, 104],
      [-43, 22, 97],
      [-54, 10, 89],
    ],
    10,
    0.43,
    6,
    1.88,
  );
  wisps(
    [
      [18, 99, 62],
      [21, 74, 85],
      [16, 44, 103],
      [-1, 23, 106],
      [-20, 15, 103],
    ],
    6,
    0.38,
    4,
    1.42,
  );
  wisps(
    [
      [-42, 61, 85],
      [-63, 24, 73],
      [-71, 2, 43],
      [-76, -19, 23],
      [-66, -35, 19],
    ],
    18,
    0.6,
    9,
    0.9,
  );
  wisps(
    [
      [13, 103, 49],
      [18, 79, 82],
      [12, 46, 97],
      [-1, 22, 101],
      [-23, 13, 94],
    ],
    8,
    0.57,
    3.6,
    1.4,
  );
  wisps(
    [
      [14, 105, 46],
      [2, 87, 85],
      [-29, 57, 98],
      [-59, 20, 83],
      [-94, 2, 74],
      [-113, 18, 60],
    ],
    11,
    0.68,
    7,
    1.5,
  );
  wisps(
    [
      [11, 105, 52],
      [-6, 111, 70],
      [-42, 96, 78],
      [-72, 66, 79],
      [-97, 41, 69],
      [-109, 14, 61],
      [-94, 6, 60],
    ],
    9,
    0.62,
    6,
    1.9,
  );
  wisps(
    [
      [10, 103, 45],
      [-4, 121, 52],
      [-43, 118, 47],
      [-88, 82, 41],
      [-108, 38, 48],
    ],
    6,
    0.48,
    6,
    1.7,
  );
  wisps(
    [
      [-10, 76, 83],
      [-53, 41, 87],
      [-88, 6, 78],
      [-123, -17, 54],
      [-124, -48, 31],
      [-107, -70, 10],
    ],
    10,
    0.7,
    5,
    1.55,
  );
  wisps(
    [
      [-24, 65, 81],
      [-69, 20, 68],
      [-101, 3, 67],
      [-126, -6, 47],
      [-134, 1, 41],
    ],
    10,
    0.57,
    4,
    1.25,
  );
  wisps(
    [
      [14, 99, 55],
      [37, 112, 54],
      [74, 83, 46],
      [100, 42, 33],
      [114, 12, 22],
    ],
    7,
    0.55,
    4,
    1.75,
  );
  for (const s of [-1, 1]) {
    const path = (rows) => rows.map(([x, y, z]) => [x * s, y, z]);
    wisps(
      path([
        [24, 79, 67],
        [51, 39, 75],
        [58, 10, 61],
        [62, -6, 44],
        [61, -18, 40],
      ]),
      13,
      0.43,
      5,
      0.88,
    );
    wisps(
      path([
        [68, 33, 52],
        [87, 10, 48],
        [94, -18, s > 0 ? 39 : 34],
        [79, -55, s > 0 ? 36 : 23],
        [83, -79, 12],
        [92, -86, 3],
      ]),
      13,
      0.39,
      5,
      1.25,
    );
    wisps(
      path([
        [93, 25, 31],
        [105, -13, 25],
        [86, -55, s > 0 ? 27 : 15],
        [78, -80, 5],
        [62, -99, -17],
      ]),
      11,
      0.36,
      4,
      1.28,
    );
    wisps(
      path([
        [83, -24, -11],
        [76, -53, -17],
        [59, -74, -26],
        [57, -98, -18],
        [61, -103, -21],
      ]),
      9,
      0.5,
      5,
      1.45,
    );
  }
  wisps(
    [
      [-45, 48, 84],
      [-77, 15, 71],
      [-98, -8, 64],
      [-112, -40, 46],
      [-102, -68, 25],
      [-87, -75, 11],
    ],
    8,
    0.65,
    6,
    1.24,
  );
  wisps(
    [
      [-59, 37, 75],
      [-80, 8, 71],
      [-91, -28, 51],
      [-79, -73, 23],
      [-90, -91, 6],
    ],
    12,
    0.77,
    7,
    1.36,
  );
  wisps(
    [
      [25, 100, 59],
      [49, 93, 68],
      [76, 55, 62],
      [103, 24, 45],
      [118, -6, 29],
      [107, -32, 17],
    ],
    8,
    0.7,
    5,
    1.95,
  );
  // Sweep the front locks clear of the brow. Keep a few wisps over it.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const frontal = T.MathUtils.smoothstep(z, 35, 76);
    const bump = (dx, dy, w, h) =>
      Math.exp(-(((x - dx) / w) ** 2 + ((y - dy) / h) ** 2));
    p[i] +=
      frontal * (-7 * bump(-26, 29, 24, 34) + 6 * bump(34, 48, 25, 27)) +
      1 * bump(-70, -16, 21, 30) -
      2 * bump(78, -18, 19, 32) -
      6 * bump(-80, 24, 22, 19) +
      8 * bump(77, 12, 22, 30);
    p[i + 1] +=
      frontal * (1.4 * bump(-34, 28, 21, 27) + 3 * bump(38, 47, 30, 30)) -
      4 * bump(-98, -30, 28, 40);
    const tone =
      1 +
      0.42 * bump(-71, 53, 30, 40) +
      0.24 * bump(58, 65, 26, 28) -
      0.48 * bump(-17, 71, 23, 44) +
      0.68 * bump(69, -57, 28, 33) +
      0.62 * bump(-68, -55, 27, 37);
    for (let j = 0; j < 3; j++) c[i + j] *= tone;
  }
  // Guide the silhouette through the temple and turn the ends out.
  wisps(
    [
      [5, 112, 48],
      [-57, 88, 69],
      [-88, 43, 56],
      [-108, 0, 25],
      [-139, 7, 13],
    ],
    7,
    0.44,
    6,
    2.2,
  );
  wisps(
    [
      [-64, 21, 51],
      [-96, -13, 40],
      [-91, -41, 32],
      [-79, -67, 22],
      [-94, -92, 13],
    ],
    4,
    0.54,
    6,
    2.1,
  );
  wisps(
    [
      [49, 76, 64],
      [76, 22, 52],
      [108, -9, 18],
      [95, -48, 18],
      [99, -73, 12],
    ],
    7,
    0.48,
    5,
    1.95,
  );
  wisps(
    [
      [14, 97, 63],
      [5, 57, 99],
      [-8, 29, 102],
      [-24, 15, 100],
      [-41, 17, 95],
    ],
    6,
    0.36,
    3,
    1.6,
  );
  tuft(
    [
      [16, 98, 71],
      [10, 63, 99],
      [-20, 39, 101],
      [-54, 16, 88],
      [-86, -8, 56],
      [-98, -36, 32],
    ],
    11,
    6,
    0.64,
  );
  tuft(
    [
      [10, 101, 65],
      [-19, 92, 92],
      [-60, 53, 88],
      [-102, 0, 57],
      [-138, 6, 31],
    ],
    7,
    4,
    0.74,
  );
  tuft(
    [
      [-51, 29, 69],
      [-83, -6, 49],
      [-89, -40, 33],
      [-70, -74, 25],
      [-76, -91, 17],
    ],
    7,
    5,
    0.85,
  );
  tuft(
    [
      [30, 103, 57],
      [48, 62, 87],
      [72, 22, 70],
      [100, -6, 47],
      [104, -44, 23],
    ],
    9,
    6,
    0.82,
  );
  // Lift the crown and let the fringe sweep lower toward the part.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const fringe =
      T.MathUtils.smoothstep(z, 60, 91) *
      Math.exp(-(((x + 5) / 24) ** 2 + ((y - 37) / 24) ** 2));
    p[i + 1] += 1.8 * T.MathUtils.smoothstep(y, 60, 114) - 5 * fringe;
    p[i] += 3.6 * fringe;
    const tuck =
      Math.exp(-(((x - 64) / 10) ** 2 + ((y + 14) / 21) ** 2)) *
      T.MathUtils.smoothstep(z, 0, 35);
    p[i] += 4 * tuck;
    p[i + 2] -= 10 * tuck;

    // Roll the nape under. The rear ends turn in before the side locks.
    const tip = T.MathUtils.smoothstep(-y, 27, 105);
    const back = T.MathUtils.smoothstep(-z, -14, 78);
    p[i + 1] += (1 + 7 * back) * tip;
    p[i + 2] += 18 * back * tip;
    p[i] -= Math.sign(x) * tip * 8;

    const curlEnd = T.MathUtils.smoothstep(-y, 55, 100);
    const flow = sin(0.133 * x + 0.066 * z + 1.2 * sin(z * 0.086));
    p[i + 1] += curlEnd * (2.5 * flow + 0.6 * cos(0.4 * z + x * 0.19));
    p[i + 2] += curlEnd * (3 * flow - 2);
    p[i] += Math.sign(x) * curlEnd * (2.5 * flow + 2);

    // Guide the rear sweep into the bob instead of a horizontal wedge.
    const turn = T.MathUtils.smoothstep(-z, 50, 120);
    const fan = turn * falloff((y + 18) / 34, x / 150);
    p[i + 1] += 3 * fan;
    p[i + 2] +=
      turn *
      (12 * falloff((y + 33) / 27, x / 170) -
        3 * falloff((y - 20) / 29, x / 180));

    const temple =
      T.MathUtils.smoothstep(x, 47, 76) * falloff((y + 10) / 26, (z - 9) / 29);
    p[i + 1] += 6.7 * temple;
    p[i + 2] -= 8.5 * temple;
    // Sweep the upper side locks over the roots and leave the helix clear.
    const roots =
      falloff((y - 7) / 16, (z - 3) / 25) * T.MathUtils.smoothstep(x, 54, 69);
    p[i] += 7 * roots;
    p[i + 1] -= 6 * roots;
    const behindEar =
      falloff((y + 21) / 25, (z - 2) / 26) *
      falloff((Math.abs(x) - 70) / 14, 0);
    p[i + 2] -= 24 * behindEar;
    p[i] -= Math.sign(x) * 8 * behindEar;

    // Compress the side locks progressively toward the underside of the clip.
    const clamp = falloff((y - 41 + (z - 40) * 0.21) / 16, (z - 40) / 38);
    const limit = 81 - 0.31 * (z - 40);
    p[i] -= clamp * Math.max(0, p[i] - limit);

    // Split the fringe in depth and expose a sliver of forehead.
    const nearBrow =
      T.MathUtils.smoothstep(z, 66, 90) * falloff((x + 14) / 24, (y - 34) / 24);
    const strandLift = T.MathUtils.smoothstep(z, 91, 107);
    p[i] -= nearBrow * (2.2 + 2.4 * strandLift);
    p[i + 1] += nearBrow * (0.6 + 3.4 * strandLift);
    const crest =
      T.MathUtils.smoothstep(z, 0, 85) * falloff((y - 93) / 26, (x - 20) / 37);
    p[i + 1] += crest * (1.4 - 5.5 * falloff((x - 23) / 9, (y - 95) / 34));

    const parting =
      falloff((x - 14) / 36, (y - 83) / 32) * T.MathUtils.smoothstep(z, 10, 65);
    p[i] += 5.8 * parting;
    p[i + 1] -= 4.4 * parting * falloff((x - 16) / 9, 0);

    const veil =
      falloff((x + 5) / 29, (y - 45) / 36) * T.MathUtils.smoothstep(z, 61, 84);
    const tips = T.MathUtils.smoothstep(z, 91, 106);
    p[i] += veil * (5 * tips - 3);
    p[i + 1] += veil * (-1 - 0.6 * tips);

    // Open a crescent between the broad fringe and the last fine tendrils.
    const gap =
      falloff((x + 2) / 30, (y - 42) / 33) * T.MathUtils.smoothstep(z, 68, 87);
    const free =
      i >= wispStart ? T.MathUtils.smoothstep(x - 0.48 * (y - 40), -2, 5) : 0;
    p[i] += gap * (-4 + 5 * free);
    p[i + 1] += gap * (3 - 5 * free);
    const frontLight =
      T.MathUtils.smoothstep(z, 60, 86) *
      falloff((x + 20) / 54, (y - 67 - x * 0.33) / 15);
    const rootDepth = parting * falloff((x - 15) / 16, 0);
    for (let j = 0; j < 3; j++)
      c[i + j] *= 1 + 0.85 * frontLight - 0.42 * rootDepth;

    const shell = T.MathUtils.smoothstep(x, 74, 104);
    p[i] +=
      shell * (3 * falloff((y + 31) / 28, 0) - 3 * falloff((y - 6) / 21, 0));
    p[i + 1] -= 6 * shell * falloff(y / 18, 0);

    const lower =
      T.MathUtils.smoothstep(Math.abs(x), 47, 83) * falloff((y + 72) / 24, 0);
    p[i] += Math.sign(x) * lower * (2.2 + 1.6 * sin(z * 0.08));
    p[i + 1] -= lower * (3 + 2 * sin(0.1 * z));

    const brow =
      falloff((x + 35) / 26, (y - 21) / 23) * T.MathUtils.smoothstep(z, 62, 87);
    p[i] -= 0.4 * brow;
    p[i + 1] += 0.9 * brow;
    const drape =
      falloff((x + 81) / 20, (y + 21) / 24) * T.MathUtils.smoothstep(z, 0, 30);
    p[i] += 9 * drape;
    p[i + 1] += 5 * drape;

    const top = falloff((x - 52) / 33, (y - 88) / 28);
    p[i + 1] += top * (2.8 - 0.34 * Math.max(0, Math.hypot(x, y, z) - 116));
    p[i] -= top * 2.6;

    const overEar =
      falloff((y - 6) / 17, (z - 9) / 26) * T.MathUtils.smoothstep(x, 48, 67);
    p[i] += 6 * overEar;
    p[i + 1] -= 3 * overEar;
    // The sideburn's tapered end curls behind the top of the ear.
    const bury =
      falloff((p[i] - 71) / 24, (p[i + 1] + 7) / 12) *
      falloff((p[i + 2] - 15) / 19, 0);
    p[i] -= 16 * bury;
    // Comb the fine ends into the temple in the deformed frame.
    const helix =
      falloff((p[i] - 66) / 15, (p[i + 1] + 8) / 13) *
      falloff((p[i + 2] - 4) / 16, 0);
    p[i + 1] += 8 * helix;
    p[i] -= 4 * helix;
    const earSweep =
      falloff((p[i + 1] + 6) / 11, (p[i + 2] - 7) / 23) *
      T.MathUtils.smoothstep(p[i], 41, 61);
    p[i + 1] += 9 * earSweep;
    p[i] -= 5 * earSweep;

    const nape =
      T.MathUtils.smoothstep(-z, 62, 103) * falloff((y + 45) / 19, x / 95);
    p[i + 2] += 6 * nape;
    p[i + 1] -= 7 * nape;

    const outerWave =
      falloff((y + 25) / 28, (z + 7) / 62) * T.MathUtils.smoothstep(x, 72, 101);
    p[i] += 4 * outerWave;
    p[i + 1] -= 1.6 * outerWave;

    const loop = falloff((x + 86) / 27, (y + 24) / 39);
    p[i] += loop * (6 - 14 * T.MathUtils.smoothstep(z, -8, 21));
    p[i + 1] -= 6 * loop;
    const arch = falloff((x + 32) / 64, (y - 96 - 0.2 * x) / 30);
    p[i + 1] -= 2 * arch;
    p[i] -= 3 * arch;
    const templeLine =
      falloff((x - 71) / 21, (y - 6) / 23) * T.MathUtils.smoothstep(z, 0, 25);
    p[i] += 3 * templeLine;
    p[i + 1] += 5 * templeLine;
    // Curl the tips toward the nape and keep the face framing locks separate.
    const side = Math.sign(x);
    const under =
      T.MathUtils.smoothstep(-y, 30, 97) *
      T.MathUtils.smoothstep(Math.abs(x), 30, 81);
    p[i] -= side * 7 * under;
    p[i + 1] -= 7 * under;
    const fringeLift =
      T.MathUtils.smoothstep(z, 76, 97) *
      falloff((x - 0.46 * y + 10) / 25, (y - 45) / 34);
    p[i] -= 2 * fringeLift;
    p[i + 1] += 1.2 * fringeLift;
    const wave = falloff((x + 89) / 22, (y - 5) / 30);
    p[i] -= 7 * wave;
    p[i + 1] += 6 * wave;
    // Preserve the outer silhouette as the bob curves back below the ear.
    const flare =
      T.MathUtils.smoothstep(-x, 62, 95) * T.MathUtils.smoothstep(z, -47, 10);
    const bend = falloff((y + 36) / 34, 0);
    p[i] += flare * (7 * bend - 12 * falloff((y - 8) / 19, 0));
    p[i + 1] -= flare * 10 * bend;
    const tuckTip =
      T.MathUtils.smoothstep(-y, 42, 80) *
      T.MathUtils.smoothstep(Math.abs(x), 32, 70);
    p[i] += 4 * side * tuckTip;
    const crown = falloff((y - 87) / 31, (x + 48) / 50);
    p[i] -= 8 * crown;
    p[i + 1] += 4 * crown;
    // Deepen the part and let the two sides rise in separate arcs.
    const sideLock = T.MathUtils.smoothstep(Math.abs(x), 75, 96);
    // Offset neighboring sheets by depth to avoid a single straight edge.
    const outerCurl =
      sideLock * falloff((y + 8) / 54, 0) * Math.sin(z * 0.112 + y * 0.049);
    p[i] += 3.5 * side * outerCurl;
    p[i + 1] += 4.5 * outerCurl;
    const hairline = T.MathUtils.smoothstep(y, 66, 105);
    const valley = falloff((x - 17) / 7, 0);
    p[i + 1] += hairline * (3.7 - 7 * valley);
    const lightBand = falloff((y - 74 - 0.35 * x) / 18, (x + 45) / 57);
    for (let j = 0; j < 3; j++) c[i + j] *= 0.58 + 1.33 * lightBand;
    // A warm band follows the swept locks, leaving the inner layer darker.
    const surface = T.MathUtils.smoothstep(Math.hypot(x, z), 77, 106);
    const ribbon = surface * falloff((y - 0.42 * z - 19) / 16, (z + 23) / 85);
    const edge = surface * falloff((y + 44) / 31, (z + 62) / 69);
    c[i] *= 1.11 + 0.48 * ribbon + 0.32 * edge;
    c[i + 1] *= 1.055 + 0.4 * ribbon + 0.2 * edge;
    c[i + 2] *= 1.02 + 0.32 * ribbon + 0.13 * edge;
  }
  // A narrow lock follows the forehead beyond the edge of the fringe.
  // Separate tips and roots so the skin stays visible through the gaps.
  wisps(
    [
      [19, 97, 62],
      [17, 76, 87],
      [12, 55, 98],
      [4, 35, 101],
      [-10, 21, 99],
      [-30, 14, 92],
    ],
    7,
    1.45,
    1.7,
    1.13,
  );
  wisps(
    [
      [-54, 68, 62],
      [-71, 39, 65],
      [-95, 13, 63],
      [-112, 7, 39],
      [-124, 13, 32],
    ],
    4,
    2.15,
    3.3,
    1.35,
  );
  wisps(
    [
      [55, 63, 56],
      [70, 32, 51],
      [97, 14, 40],
      [111, -11, 20],
      [103, -36, 24],
      [94, -44, 28],
    ],
    4,
    1.8,
    3,
    1.45,
  );
  // Relax bends along the comb direction after all displacements. Avoid
  // smoothing across the part or across neighboring strands. Pin tips.
  const previous = new Float32Array(p.length);
  for (let pass = 0; pass < 3; pass++) {
    previous.set(p);
    for (const { start, m, n } of locks) {
      const stride = n * 3;
      for (let j = start + stride; j < start + m * stride; j += 3) {
        const a = Math.abs(previous[j]);
        const weight = 0.075 + 0.23 * T.MathUtils.smoothstep(a, 46, 83);
        for (let i = j; i < j + 3; i++) {
          p[i] +=
            weight *
            (previous[i - stride] + previous[i + stride] - 2 * previous[i]);
        }
      }
    }
  }
  // Tuck the cap underneath the individual locks at temple height.
  const cap = locks[0];
  for (let i = 0; i < 3 * (cap.m + 1) * cap.n; i += 3) {
    p[i] -=
      Math.sign(p[i]) *
      9 *
      T.MathUtils.smoothstep(Math.abs(p[i]), 57, 86) *
      falloff((p[i + 1] - 5) / 54, 0);
  }
  // Shape the fringe into a single sweep over the brow. Keep a few
  // fine tips separate from the mass and bring the curl in toward the temple.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const fringe =
      T.MathUtils.smoothstep(z, 64, 88) * falloff((x + 6) / 31, (y - 36) / 32);
    const side = T.MathUtils.smoothstep(Math.abs(x), 61, 100);
    const part = T.MathUtils.smoothstep(y, 58, 100);
    p[i] +=
      4 * part * falloff((x - 12) / 42, 0) -
      10 * fringe * (i < wispStart ? 0.45 : 0.8) -
      Math.sign(x) * side * (4 + 4 * falloff((y - 14) / 32, 0));
    p[i + 1] -= 6 * part + 5 * side + fringe * (i < wispStart ? -1 : 0);
    p[i + 2] -= fringe * T.MathUtils.smoothstep(z, 88, 110) * 10;
  }

  // Connect the waved outer locks to the nape with a dark, fluted
  // inner layer. Leave the ear open as the locks turn behind the lobe.
  for (const side of [-1, 1]) {
    const guide = new T.CatmullRomCurve3([
      new V(37, 76, -5),
      new V(67, 40, 9),
      new V(75, 10, 7),
      new V(76, -15, -26),
      new V(72, -47, -24),
      new V(51, -82, -26),
    ]);

    grid(15, 14, (t) => {
      const center = guide.getPoint(t);
      return (u) => {
        const angle = 2 * PI * u + 0.6 * sin(5 * t);
        const comb = cos(5 * angle - 3 * t);
        const fullness =
          (0.54 + 0.46 * sin(PI * t)) *
          (1 - T.MathUtils.smoothstep(t, 0.78, 1)) *
          (1 + 0.092 * comb);
        return [
          new V(
            side * (center.x + 14 * fullness * cos(angle)),
            center.y + 4 + 4 * t ** 5 * comb,
            center.z + 19 * fullness * sin(angle),
          ),
          0.52 + 0.13 * comb,
        ];
      };
    });
  }
  // Sweep whole flyaways behind the clip. Select once per guide to
  // avoid bending a strand back across the ear at the temple boundary.
  for (const [j, end] of strands) {
    let extent = 0;
    for (let i = j; i < end; i += 6) extent = Math.max(extent, p[i]);
    const weight = T.MathUtils.smoothstep(extent, 78, 95);
    for (let i = j; i < end; i += 3) {
      const u = T.MathUtils.smoothstep(-p[i + 1], -32, 45) * weight;
      p[i] -= 7 * u;
      p[i + 2] += u * (-13 + 0.48 * p[i + 1] - p[i + 2]);
    }
  }
  // One continuous S-shaped lock falls from the clip behind the ear.
  const sweep = new T.CatmullRomCurve3([
    new V(52, 63, 38),
    new V(65, 37, 29),
    new V(74, 14, 28),
    new V(83, 2, 1),
    new V(85, -22, -21),
    new V(66, -55, -36),
  ]);
  grid(19, 11, (t) => {
    const center = sweep.getPoint(t);
    const width =
      (0.56 + 0.44 * sin(PI * t)) * (1 - T.MathUtils.smoothstep(t, 0.72, 1));
    return (u) => {
      const angle = 2 * PI * u + 0.8 * sin(4 * t);
      const ridge = cos(4 * angle + 2 * t);
      return [
        new V(
          center.x + 7 * width * cos(angle),
          center.y + 4 * t * t * ridge,
          center.z + 10 * width * sin(angle),
        ),
        0.81 + 0.26 * ridge,
      ];
    };
  });
  // Wind the lower right side of the bob back around the neck.
  // Rotate the whole cross section, including the fine exterior strands.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const bend =
      0.46 *
      T.MathUtils.smoothstep(x, 64, 102) *
      T.MathUtils.smoothstep(-y, -42, 50) *
      T.MathUtils.smoothstep(z, -60, 18);
    p[i] = x * cos(bend) + z * sin(bend);
    p[i + 2] = z * cos(bend) - x * sin(bend);
  }
  // Frame the forehead with overlapping, tapered locks. Sweep flattened
  // cross sections in the final head frame, keeping the ends independent.
  function curl(knots, radius, tone, samples = 19, ribbon = false) {
    const path = new T.CatmullRomCurve3(knots.map((q) => new V(...q)));

    grid(
      samples,
      ribbon ? 2 : 9,
      (t) => {
        const center = path.getPointAt(t),
          tangent = path.getTangentAt(t);
        const side = new V(-tangent.y, tangent.x, 0).normalize();
        const outward = tangent.clone().cross(side).normalize();
        const taper =
          (0.38 + 0.62 * sin(PI * t)) *
          (1 - T.MathUtils.smoothstep(t, 0.58, 1));
        return (u) => {
          const a = PI * 2 * u;
          const q = center
            .clone()
            .addScaledVector(side, radius * taper * cos(a))
            .addScaledVector(outward, radius * taper * 0.3 * sin(a));
          return [
            q,
            tone *
              (ribbon
                ? 0.92 + 0.24 * cos(a)
                : 0.92 + 0.42 * cos(a * 4) + 0.2 * sin(a)) *
              (0.76 + 0.54 * sin(t * PI)),
          ];
        };
      },
      !ribbon,
      true,
    );
  }
  curl(
    [
      [16, 92, 50],
      [13, 74, 80],
      [1, 50, 101],
      [-18, 39, 102],
      [-39, 23, 93],
      [-64, 8, 77],
    ],
    10,
    0.91,
  );
  curl(
    [
      [17, 93, 48],
      [16, 73, 78],
      [9, 48, 99],
      [0, 30, 101],
      [-12, 19, 96],
      [-26, 16, 91],
    ],
    2.8,
    1.23,
  );
  curl(
    [
      [19, 95, 47],
      [20, 69, 81],
      [16, 46, 95],
      [10, 28, 96],
      [-2, 15, 94],
      [-14, 12, 92],
    ],
    1.15,
    1.365,
  );
  curl(
    [
      [-49, 80, 52],
      [-71, 44, 64],
      [-86, 21, 60],
      [-101, 10, 48],
      [-118, 7, 39],
      [-129, 14, 30],
    ],
    4.3,
    0.91,
  );
  curl(
    [
      [-83, 23, 43],
      [-105, -2, 39],
      [-116, -24, 25],
      [-117, -42, 13],
      [-106, -57, 2],
    ],
    3.9,
    1.02,
  );
  curl(
    [
      [66, 46, 42],
      [82, 26, 32],
      [99, 4, -6],
      [105, -16, -19],
      [96, -37, -28],
      [82, -56, -26],
    ],
    4.8,
    0.91,
  );
  curl(
    [
      [15, 95, 48],
      [4, 70, 85],
      [-9, 51, 104],
      [-22, 36, 105],
      [-41, 24, 94],
      [-72, 5, 63],
    ],
    7.8,
    0.79,
  );
  curl(
    [
      [-59, 48, 56],
      [-88, 17, 54],
      [-106, -7, 35],
      [-109, -29, 10],
      [-96, -55, -11],
      [-77, -72, -18],
    ],
    6.8,
    0.76,
  );
  curl(
    [
      [14, 89, 58],
      [7, 64, 92],
      [-1, 47, 105],
      [-15, 31, 105],
      [-35, 21, 96],
      [-61, 12, 72],
    ],
    1.25,
    1.45,
  );
  // The side of the bob fans out from the clip, then turns up behind
  // the ear. Follow those arcs in head space so the comb follows the mesh.
  for (let i = 0; i < p.length; i += 3) {
    const x = Math.abs(p[i]),
      y = p[i + 1],
      z = p[i + 2];
    const flow =
      y - 0.42 * z - 0.003 * (z + 46) ** 2 + 4 * sin(0.042 * z + 0.023 * y);
    const mask =
      T.MathUtils.smoothstep(x, 65, 95) *
      T.MathUtils.smoothstep(55 - z, 0, 36) *
      falloff((flow - 34) / 52, (z + 31) / 87);
    const phase = 0.39 * flow + 0.65 * sin(0.17 * flow);
    const ridges = 0.5 + 0.5 * cos(phase);
    const fibers = 0.5 + 0.5 * cos(phase * 4 + 0.57 * sin(phase));
    const sheen =
      2.3 *
      (ridges ** 3 * (0.45 + 0.55 * fibers) + 0.18 * fibers - 0.19) *
      mask;
    p[i] += Math.sign(p[i]) * mask * (ridges - 0.5) * 2.1;
    c[i] *= 1 + sheen;
    c[i + 1] *= 1 + 0.88 * sheen;
    c[i + 2] *= 1 + 0.76 * sheen;

    // Keep the volume at the nape and bring the side locks up behind the ear.
    const depth = z - 14 * T.MathUtils.smoothstep(-z, -22, 69);
    const tuck =
      T.MathUtils.smoothstep(Math.abs(p[i]), 54, 76) *
      falloff((y + 27) / 29, (depth + 20) / 44);
    p[i + 2] = depth + 5 * tuck;
    const lift =
      T.MathUtils.smoothstep(p[i], 57, 78) *
      falloff((y + 13) / 33, (p[i + 2] - 16) / 39);
    p[i + 1] += 8 * lift;
    const dz = depthOffset(p[i + 1], p[i + 2]);
    p[i] -= dz * portraitSlope;
    p[i + 2] += dz;
  }
  // Group the silhouette into swept curls, keeping the fine tips inside the arc.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const side = Math.sign(x);
    const rim = T.MathUtils.smoothstep(Math.abs(x), 70, 101);
    const curl = falloff((y + 13) / 24, 0);
    p[i] +=
      side *
      rim *
      (4 * curl - (i >= wispStart ? 7 : 1) * falloff((y - 8) / 39, 0));
    const arcLimit = 90 + 5 * falloff((y + 12) / 24, 0);
    const excess = Math.max(0, Math.abs(p[i]) - arcLimit);
    p[i] -= (side * 0.5 * excess * excess) / (4 + excess);
    const front = T.MathUtils.smoothstep(z, 32, 81);
    const crown = front * falloff((x + 22) / 51, (y - 68) / 40);
    const line = x - 0.64 * y + 0.006 * (y - 63) ** 2;
    const glimmer = cos(0.52 * line + 0.64 * sin(line * 0.27));
    const shine = 1 + crown * (0.19 + 0.38 * glimmer + 0.19 * cos(1.67 * line));
    c[i] *= shine;
    c[i + 1] *= shine;
    c[i + 2] *= shine;
    p[i + 1] +=
      5 * falloff((x + 34) / 42, (y - 79) / 42) * front -
      3 * falloff((x - 10) / 12, (y - 95) / 20);
  }
  // Relax individual guides after the final temple and depth corrections.
  // Keep the root and tip fixed, and avoid averaging across neighboring locks.
  const guides = [
    ...locks.slice(1),
    ...strands.map(([start, end]) => ({
      start,
      n: 2,
      m: (end - start) / 6 - 1,
    })),
  ];
  const previousFinal = new Float32Array(p.length);
  for (let pass = 0; pass < 9; pass++) {
    previousFinal.set(p);
    for (const { start, m, n } of guides) {
      const stride = 3 * n;
      for (let i = start + stride; i < start + m * stride; i++) {
        p[i] +=
          0.31 *
          (previousFinal[i - stride] +
            previousFinal[i + stride] -
            2 * previousFinal[i]);
      }
    }
  }

  // Round the occipital silhouette and gather the dry ends at the nape.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const back = T.MathUtils.smoothstep(-z, -22, 90);
    const mass = falloff((y + 14) / 95, 0);
    const push = back * (27 * mass - 9 * T.MathUtils.smoothstep(-y, 42, 109));
    p[i + 2] -= push;
    p[i] += push * portraitSlope;
    p[i + 1] -= T.MathUtils.smoothstep(y, 55, 121) * 4;
    const sweep =
      T.MathUtils.smoothstep(-z, 30, 93) * T.MathUtils.smoothstep(-y, -40, 5);
    p[i + 2] +=
      sweep * (12 * falloff(y / 16, 0) - 9 * falloff((y + 36) / 29, 0));
    p[i + 1] -= sweep * 8;
    const temple =
      T.MathUtils.smoothstep(Math.abs(x), 55, 86) *
      falloff((z + 21) / 49, (y - 1) / 48);
    p[i + 1] += temple * 17;
    const band = y - 0.54 * z - 0.003 * z * z + 5 * sin(z * 0.041 + y * 0.028);
    const phase = 0.34 * band;
    const rib = cos(phase) + 0.49 * cos(phase * 3.1);
    const side = T.MathUtils.smoothstep(Math.abs(x), 59, 92);
    const envelope = side * falloff((y - 14) / 67, (z + 21) / 69);
    p[i] += Math.sign(x) * envelope * 1.8 * rib;
    const shade = 1 + envelope * (0.32 + 0.32 * rib + 0.14 * cos(phase * 6));
    c[i] *= shade;
    c[i + 1] *= shade;
    c[i + 2] *= shade;
  }

  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const temple =
      T.MathUtils.smoothstep(Math.abs(x), 48, 79) *
      falloff((z + 15) / 58, (y + 25) / 47);
    p[i + 2] -= 13.12 * temple;
    p[i + 1] +=
      5 * temple -
      6 * T.MathUtils.smoothstep(y, 58, 121) -
      10 * falloff((y + 76) / 28, (z + 42) / 44);
    const crest = T.MathUtils.smoothstep(z, 52, 90) * falloff((y - 46) / 36, 0);
    p[i + 2] += crest * 7;
    const flare =
      falloff((y + 24) / 33, (z + 31) / 51) *
      T.MathUtils.smoothstep(Math.abs(x), 66, 92);
    p[i] += Math.sign(x) * flare * 5.3999999999999995;
    p[i + 1] -= 7 * flare;
    p[i + 2] -= 8 * flare;
    const loose =
      falloff((x + 46) / 34, (y - 34) / 34) * T.MathUtils.smoothstep(z, 45, 86);
    p[i] -= 4 * loose;
    p[i + 1] += 1.52 * loose;
    p[i + 2] -= 8 * loose;
    const tip = T.MathUtils.smoothstep(-z, 69, 113);
    p[i + 2] += tip * (5 + 1 * falloff((y + 15) / 18, 0));
    p[i + 1] -= tip * 6;
    const limit = 117 - 0.005 * (y - 7) ** 2 + 4 * sin(0.09 * y);
    const drift = Math.max(0, -p[i + 2] - limit);
    p[i + 2] += (tip * drift * drift) / (drift + 12);
    const lower = falloff((z + 80) / 29, (y + 42) / 32);
    p[i + 2] -= lower * (8 + 6 * sin(0.17 * x));
    p[i + 1] -= lower * (3 + 8 * cos(0.14 * x));
    p[i + 2] += tip * 4 * falloff((y - 9) / 11, 0);
    p[i + 2] +=
      T.MathUtils.smoothstep(z, 35, 95) * falloff((y - 24) / 34, 0) * 4;
    p[i + 1] -=
      falloff((z + 12) / 37, (y - 8) / 27) *
      3.5 *
      T.MathUtils.smoothstep(Math.abs(x), 59, 88);
    p[i + 1] -= 8 * falloff((z + 78) / 31, (y + 41) / 27);
    p[i + 2] -= 6 * falloff((z + 75) / 29, (y + 19) / 22);
    const flyaway =
      falloff((x + 34) / 35, (y - 24) / 26) * T.MathUtils.smoothstep(z, 60, 85);
    p[i + 2] -= flyaway * 4;
    p[i] -= flyaway * 2;
    p[i + 1] += 4 * T.MathUtils.smoothstep(y, 60, 110);

    const end = falloff((z + 39) / 41, (y + 69) / 26);
    p[i + 2] -= end * (6 + 4 * sin(0.31 * x));
    p[i + 1] += end * (6 + 3 * sin(0.21 * x));
    const volume = falloff((z + 15) / 31, (y + 45) / 24);
    p[i + 2] += volume * 4;
    p[i] += Math.sign(x) * volume * 6;
    const side = T.MathUtils.smoothstep(Math.abs(x), 60, 90);
    const wave = cos(0.37 * (y - 0.47 * z) + sin(0.11 * z));
    const tint =
      1 +
      side *
        falloff((y + 12) / 71, (z + 32) / 64) *
        0.87 *
        (0.32 + 0.46 * wave);
    c[i] *= tint;
    c[i + 1] *= tint;
    c[i + 2] *= tint;
    p[i + 1] -= 10 * falloff((y + 76) / 32, (z + 12) / 36);
    p[i + 1] -= 7 * temple;
    const tuck =
      T.MathUtils.smoothstep(x, 28, 54) *
      T.MathUtils.smoothstep(z, 18, 76) *
      falloff((y - 2) / 36, 0);
    p[i + 2] -= 22 * tuck;
    p[i] += 2 * tuck;
    const fringe =
      T.MathUtils.smoothstep(-x, 15, 52) *
      T.MathUtils.smoothstep(z, 20, 75) *
      falloff((y + 2) / 42, 0);
    const arch = T.MathUtils.smoothstep(y, 2, 19);
    p[i + 2] -= fringe * T.MathUtils.smoothstep(-x, 36, 65) * (34 - 19 * arch);
    p[i + 1] += fringe * (7 - 9 * arch);
    p[i] += 2 * fringe * arch;
    const bang =
      T.MathUtils.smoothstep(z, 68, 91) * falloff((x + 12) / 35, (y - 25) / 30);
    p[i + 1] -= 5.3 * bang;
    p[i + 2] -= 4 * bang;
    const nape =
      T.MathUtils.smoothstep(-z, 24, 74) * T.MathUtils.smoothstep(-y, 24, 68);
    p[i + 1] += 6 * nape;
    p[i + 2] -= 10 * falloff((y - 14) / 54, (z + 98) / 48);
  }
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2],
      side = Math.sign(x);
    const hip =
      T.MathUtils.smoothstep(Math.abs(x), 52, 92) *
      (1 - T.MathUtils.smoothstep(z, 5, 45));
    const weight = T.MathUtils.smoothstep(-y, 16, 84);
    const turn = sin(z * 0.087 + side * 1.2 + 0.6 * sin(y * 0.08));
    const wave = sin((y + 20) * 0.11 + turn * 0.72);
    const tip = weight * hip;
    p[i] += side * 0.34 * hip * (5 * wave - weight * (11 - 12 * turn));
    p[i + 1] += 0.55 * tip * (9 + 12 * turn);
    p[i + 2] +=
      0.66 *
      (tip * (6 * sin(x * 0.19) - 4 * wave) -
        9 * falloff((y - 28) / 52, (z + 110) / 42) +
        4 * T.MathUtils.smoothstep(-z, 86, 129) * sin((y + 20) * 0.12));
    const flow = y - 0.59 * z + 12 * sin(z * 0.056);
    const glare =
      hip *
      (0.4 + 0.6 * falloff((y - 15) / 85, 0)) *
      (0.62 * sin(flow * 0.46) + 0.34 * sin(flow * 0.21));
    const gain = 1 + 0.36 * glare;
    const ruffle =
      T.MathUtils.smoothstep(-y, 34, 87) *
      (1 - T.MathUtils.smoothstep(z, 5, 45));
    p[i + 1] += ruffle * (3.7 * sin(0.24 * x + 0.07 * z) + 3.5);
    p[i + 2] -= ruffle * 6 * sin(0.19 * x);
    p[i] +=
      side *
      hip *
      (3.2 * sin((y + 19) * 0.091 + sin(z * 0.11)) +
        1.8 * sin((y + 13) * 0.15 + sin(x * 0.14))) *
      falloff((y + 7) / 48, 0);
    for (let j = 0; j < 3; j++) c[i + j] *= gain;
  }
  // Alternating tapered sweeps leave the ear visible as they cross the temple.
  for (const side of [-1, 1]) {
    function templeCurl(row, knots, w) {
      const line = new T.CatmullRomCurve3(
        knots.map(([x, y, z]) => new V(side * x, y, z)),
      );
      // A broad guide and a narrower companion separate near the ends.
      for (let l = 0; l < (row === 6 ? 1 : 2); l++) {
        grid(
          11,
          3,
          (t) => {
            const center = line.getPointAt(t);
            const normal = center.clone();
            normal.y = Math.max(0, normal.y);
            normal.normalize();
            center.x -=
              side *
              10 *
              T.MathUtils.smoothstep(Math.abs(center.x), 54, 111) *
              (1 + 0.58 * T.MathUtils.smoothstep(-center.y, 46, 79));
            center.z +=
              ((row % 3) + 1) * 5 * T.MathUtils.smoothstep(-center.z, 74, 136);
            center.x -=
              side *
              (21 + 4 * cos(row)) *
              (1 - T.MathUtils.smoothstep(t, 0.09, 0.42));
            center.y -= 22 * (1 - T.MathUtils.smoothstep(t, 0, 0.19));
            center.y += 4 * sin(9 * t + row) * sin(PI * t);
            center.z += 4 * cos(10 * t + row) * sin(PI * t);
            center.y += 9 * T.MathUtils.smoothstep(t, 0.77, 1) * sin(row * 4);
            center.z -= 9 * falloff((center.z + 2) / 26, (center.y + 9) / 37);
            center.y += 13 * falloff((center.z - 5) / 38, (center.y - 9) / 38);
            center.x -=
              side * 13 * falloff((center.z - 45) / 20, (center.y - 40) / 20);

            center.x -=
              side * 4.5 * falloff((center.z + 33) / 44, (center.y + 39) / 40);
            if (row === 3)
              center.x -=
                side * 12 * (1 - T.MathUtils.smoothstep(t, 0.26, 0.55));
            const tangent = line.getTangentAt(t);
            const across = normal.cross(tangent).normalize();
            const up = tangent.cross(across).normalize();
            center.addScaledVector(
              across,
              (l - 0.45) * w * 1.27 * sin(t * PI) + l * sin(t * 14 + row),
            );
            center.y += l * 3 * sin(8 * t + row);
            const width =
              w *
              (l ? 0.27 : 0.69) *
              Math.pow(sin(PI * t), 0.75) *
              T.MathUtils.smoothstep(t, 0, 0.26) *
              (1 - T.MathUtils.smoothstep(t, 0.72, 1));
            return (u) => {
              const a = u * 2 * PI + 0.4 + 0.53 * sin(t * 6 + row);
              return [
                center
                  .clone()
                  .addScaledVector(across, width * cos(a))
                  .addScaledVector(up, width * 0.4 * sin(a)),
                1.83 *
                  (1 +
                    0.78 * cos(a * 2 + 4 * t + row + 0.7 * l) +
                    0.14 * sin(a * 3)),
              ];
            };
          },
          true,
          true,
        );
      }
    }
    templeCurl(
      1,
      [
        [16, 93, 42],
        [57, 76, 60],
        [81, 47, 59],
        [92, 28, 39],
        [110, 13, 5],
        [119, -21, -37],
        [109, -47, -71],
        [99, -49, -111],
        [95, -40, -138],
      ],
      10 * 0.76,
    );
    templeCurl(
      2,
      [
        [20, 93, 49],
        [57, 88, 42],
        [86, 62, 22],
        [100, 42, -2],
        [111, 19, -29],
        [116, -9, -52],
        [112, -35, -81],
        [97, -38, -113],
        [90, -33, -129],
      ],
      9 * 0.76,
    );
    templeCurl(
      3,
      [
        [7, 95, 24],
        [43, 96, 17],
        [76, 76, -14],
        [103, 42, -52],
        [111, 15, -70],
        [105, -13, -95],
        [90, -28, -114],
        [69, -16, -135],
      ],
      12 * 0.76,
    );
    templeCurl(
      4,
      [
        [94, 27, 18],
        [108, 6, 2],
        [113, -12, -12],
        [114, -39, -34],
        [104, -65, -33],
        [84, -87, -14],
        [65, -89, 7],
      ],
      9 * 0.76,
    );
    templeCurl(
      5,
      [
        [98, 2, -19],
        [106, -13, -39],
        [113, -36, -59],
        [104, -67, -63],
        [88, -85, -47],
        [72, -101, -45],
      ],
      9 * 0.76,
    );
    templeCurl(
      6,
      [
        [81, 21, 37],
        [90, 11, 23],
        [103, 1, 6],
        [118, -9, -27],
        [118, -35, -61],
        [102, -60, -91],
        [87, -58, -125],
      ],
      3 * 0.76,
    );
    templeCurl(
      7,
      [
        [98, -16, -52],
        [107, -40, -68],
        [100, -63, -80],
        [91, -82, -73],
        [74, -95, -61],
        [63, -106, -67],
      ],
      7 * 0.76,
    );
    templeCurl(
      8,
      [
        [93, -13, -19],
        [103, -32, -19],
        [93, -56, -10],
        [76, -84, -4],
        [60, -94, 6],
      ],
      4 * 0.76,
    );
  }
  // Let the loose side fan out below the swept fringe. Keep the roots,
  // temple and the opposite side pinned by the barrette in place.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const loose =
      T.MathUtils.smoothstep(-x, 52, 96) *
      falloff((y + 17) / 77, (z - 7) / 109);
    const wave = sin(y * 0.072 + 0.026 * z);
    p[i] -= loose * (9 + 3 * wave + 4 * sin(z * 0.11 + y * 0.06));
    p[i + 1] += loose * (6 + 3 * wave);
    const fringe =
      T.MathUtils.smoothstep(z, 51, 91) * falloff((x + 34) / 36, (y - 28) / 24);
    p[i] -= fringe * 7.8;
    p[i + 1] += fringe * 1.5;
    const flip =
      T.MathUtils.smoothstep(-x, 65, 90) * falloff((y - 2) / 24, (z - 36) / 53);
    p[i] -= flip * (i < wispStart ? -2 : 8);
    p[i + 1] += flip * (i < wispStart ? 1 : 5);
    p[i + 2] += flip * 5;
    // Extend the part and round the occipital contour inward.
    const crown = T.MathUtils.smoothstep(y, 57, 111);
    const rear = T.MathUtils.smoothstep(-z, 36, 110);
    const tips = T.MathUtils.smoothstep(-y, 15, 94);
    p[i + 1] += 4.6 * crown * (1 + 0.12 * sin(x * 0.15 + z * 0.07));
    p[i + 2] += 7 * rear * (1 - 0.7 * tips);
    p[i] -=
      Math.sign(x) *
      2.1 *
      T.MathUtils.smoothstep(Math.abs(x), 60, 106) *
      (1 - crown) *
      (0.5 + 0.5 * rear);
    const flick = sin(z * 0.103 + x * 0.121 + 0.025 * y);
    p[i] += 2.6 * tips * (flick - 0.38 * Math.sign(x));
    p[i + 1] += 2.6 * tips * sin(z * 0.17 + 0.021 * x);
    p[i + 2] += 2.6 * tips * 0.75 * cos(0.167 * x + 0.07 * y);
    const barrette =
      falloff((x - 75) / 19, (y - 27) / 27) * T.MathUtils.smoothstep(z, 4, 33);
    p[i + 2] += 11 * barrette;
    p[i] += 1.25 * barrette;
    const cheek =
      T.MathUtils.smoothstep(-x, 64, 99) * falloff((y + 28) / 46, (z - 8) / 96);
    p[i] -= cheek * 7 * sin((y + 25) * 0.072 + 0.025 * z);
    p[i + 1] += cheek * 3 * sin(0.094 * z + 0.066 * x);
    const nape = T.MathUtils.smoothstep(-y, 38, 84);
    p[i + 1] += nape * (1 + 4 * cos(0.21 * z + 0.07 * x));
    p[i] += Math.sign(x) * nape * 5 * cos(0.145 * z);
    const lift =
      0.95 *
      T.MathUtils.smoothstep(-x, 48, 91) *
      falloff((y + 25) / 48, (z - 27) / 80);
    p[i] += lift * (9 + 5 * sin(y * 0.08 + z * 0.025));
    p[i + 1] += lift * 4;
    p[i + 2] += lift * 6;
    const curlEnd =
      T.MathUtils.smoothstep(-y, 40, 84) *
      T.MathUtils.smoothstep(Math.abs(x), 37, 72);
    p[i] += curlEnd * 0.95 * Math.sign(x) * (3 + 4 * sin(z * 0.12));
    p[i + 1] += curlEnd * 0.95 * (5 + 5 * sin(0.117 * z - 0.023 * x));
    // Guide the strands toward the part, leaving a soft break above the temple.
    const arc =
      falloff((x + 42) / 38, (y - 32) / 30) * T.MathUtils.smoothstep(z, 49, 89);
    p[i] += 4.5 * arc;
    p[i + 1] += 5.25 * arc;
    // Open the fringe around the forehead without moving its roots.
    const sweepBack =
      falloff((y - 41) / 35, (x + 28) / 34) * T.MathUtils.smoothstep(z, 50, 84);
    p[i] -= 7.0 * sweepBack;
    p[i + 1] += 5.0 * sweepBack;
    p[i] -=
      Math.sign(x) * 4.0 * tips * T.MathUtils.smoothstep(Math.abs(x), 65, 104);
    if (animate) {
      // Follow the underside of the bob around the cervical curve.
      const hem =
        T.MathUtils.smoothstep(-y, 45, 92) * T.MathUtils.smoothstep(-z, 5, 57);
      p[i + 1] -= hem * (12 + 4 * sin(x * 0.13));
      p[i + 2] += hem * 6;
      const fringeTip =
        T.MathUtils.smoothstep(-x, 18, 40) *
        T.MathUtils.smoothstep(z, 55, 79) *
        falloff((y - 25) / 24, (x + 35) / 34);
      p[i] += fringeTip * 9;
      p[i + 1] -= fringeTip * 5;
    }
    const crownSheen = falloff((y - 73) / 29, (x + 29) / 40);
    const sheen =
      1 +
      crownSheen * 0.12 +
      (0.28 * loose + 0.36 * fringe + 0.15 * falloff((y - 61) / 58, z / 100));
    for (let j = 0; j < 3; j++)
      c[i + j] *= sheen * (1.05 + 0.24 * rear + 0.16 * loose + 0.48 * lift);
  }
  // Separate overlapping face-framing arcs from the bulk of the bob.
  curl(
    [
      [9, 103, 72],
      [4, 75, 98],
      [-19, 43, 109],
      [-48, 28, 98],
      [-78, 15, 77],
      [-99, 4, 49],
      [-113, 9, 34],
    ],
    2.95,
    0.84,
  );
  curl(
    [
      [-52, 29, 65],
      [-71, 6, 41],
      [-86, -15, 44],
      [-88, -49, 29],
      [-79, -67, 24],
      [-78, -81, 11],
    ],
    2.95,
    0.83,
  );
  curl(
    [
      [62, 53, 47],
      [75, 33, 44],
      [88, 13, 13],
      [96, 1, -20],
      [90, -23, -37],
      [73, -58, -42],
    ],
    3.2,
    0.83,
  );
  if (animate) {
    // Double-sided wisps keep the same longitudinal sampling as the
    // solid curls without a closed tube for each fine strand.
    const wisp = (knots, radius, tone, samples) =>
      curl(knots, radius, tone, samples, true);
    // Fine front locks end in a lifted hook above the outer brow.
    for (let k = 0; k < 20; k++) {
      const u = k / 19,
        w = cos(3.65 * k);
      wisp(
        [
          [7 + u * 6, 88, 86],
          [8 + u * 10, 62, 96 + 2 * w],
          [-4 + u * 12, 37 + 4 * u, 97 + 2 * w],
          [-18 + u * 9, 18 + 4 * u, 95 + w],
          [-28 + u * 18, 13 + 2 * w + 4 * u, 90 - 2 * w],
          [-39 + u * 22, 16 + 3 * w + 3 * u, 86 - 3 * w],
        ],
        1.86 + 1.52 * w,
        1 + 0.3 * w,
        42,
      );
    }
    // Layer the short temple hairs under the sweep from the barrette.
    for (let k = 0; k < 25; k++) {
      const u = k / 24,
        w = sin(4 * k);
      wisp(
        [
          [53 + 10 * u, 47, 68 - 14 * u],
          [65 + 9 * u, 23, 57 - 16 * u],
          [68 + 7 * u, 4, 46 - 13 * u],
          [68 + 4 * u, -10 + 5 * u, 42 - 11 * u + 2 * w],
          [67 + 3 * u, -24 + 11 * u, 38 - 10 * u + 2 * w],
          [63 + 5 * u, -42 + 24 * u + 4 * w, 35 - 12 * u + 6 * cos(k * 2)],
        ],
        1.63 + 1.12 * w,
        0.79 + 0.18 * w,
      );
      wisp(
        [
          [43, 60, 78],
          [56 + 7 * u, 31, 68 - 6 * u],
          [68 + 7 * u, -1 + 16 * u + 6 * w, 51 + 3 * u + 3 * w],
          [72 + 9 * u, -13 + 21 * u + 1.9 * w, 30 + 2 * w],
          [76 + 10 * u, 1 + 12 * u + 5 * w, 10],
          [85, 8, -14],
        ],
        3.14 + 1.02 * w,
        0.84 + 0.21 * w,
        44,
      );
    }
    for (const side of [-1, 1]) {
      for (let k = 0; k < 22; k++) {
        const u = k / 21,
          w = cos(3.45 * k);
        wisp(
          [
            [side * (80 - 12 * u), -28, -23 - 12 * u],
            [side * (77 - 10 * u), -51, -18 - 13 * u],
            [side * (66 - 9 * u), -75 - 11 * u, 2 - 19 * u],
            [side * (53 - 9 * u), -86 - 17 * u + 4 * w, 14 - 20 * u],
            [side * (42 - 6 * u + 4 * w), -84 - 23 * u + 10 * w, 15 - 24 * u],
          ],
          2.31 + 1.44 * w,
          0.86 + 0.25 * w,
        );
      }
      for (let k = 0; k < 15; k++) {
        const u = k / 14,
          w = sin(4 * k);
        wisp(
          [
            [side * 78, -12, -22],
            [side * (81 - 17 * u), -38, -20 - 26 * u],
            [side * (72 - 19 * u), -60 - 8 * u, 3 - 38 * u],
            [side * (58 - 17 * u), -73 - 18 * u, 10 - 47 * u],
            [
              side * (53 - 20 * u + 4 * w),
              -83 - 26 * u + 13 * w,
              26 - 71 * u + 6 * w,
            ],
          ],
          3.7 + 1.6 * w,
          0.73 + 0.22 * w,
        );
      }
    }
    // Lift a few strands off the temple and let them curl back under
    // the pin. Their roots ride the same guide surface as the fringe.
    for (let i = 0; i < 14; ++i) {
      const u = i / 13,
        w = sin(3.78 * i);
      wisp(
        [
          [32 + 6 * u, 65, 80],
          [49 + 6 * u, 33, 72],
          [61 + 6 * u, 9, 60 + 3 * w],
          [69 + 5 * u, -9 - 5 * u, 48 + 2 * w],
          [72 + 8 * u, -15 - 4 * u + 3 * w, 30 + 5 * u],
          [82, -4 + 7 * u, 10],
        ],
        0.29 + 0.18 * w,
        1.21 + 0.51 * w,
        31,
      );
    }
    // The short underside curls turn back up toward the jawline.
    for (let i = 0; i < 13; i++) {
      const u = i / 12,
        w = cos(i * 2.61);
      wisp(
        [
          [90, -15, -19],
          [87 - 4 * u, -42, -10 - 10 * u],
          [76 - 7 * u, -66 - 9 * u, -4 - 7 * u],
          [59 - 4 * u, -81 - 14 * u + 4 * w, 8 - 6 * u],
          [42 + 5 * w, -91 - 13 * u + 6 * w, 10 - 3 * u],
          [38 - 7 * w, -74 - 22 * u + 9 * w, 8 - 4 * u],
        ],
        0.54 + 0.31 * w,
        1.13 + 0.42 * w,
        21,
      );
    }
    // Small loose curls following the far cheek.
    for (let k = 0; k < 14; k++) {
      const u = k / 13,
        w = sin(2 * k);
      wisp(
        [
          [-78, 14, 53],
          [-86 + 5 * u, -18, 42 + 2 * w],
          [-90 + 7 * u, -43, 31 + 4 * w],
          [-78 + 7 * u, -65, 23 + 5 * w],
          [-66 + 7 * u, -84, 23 + 4 * w],
          [-65 + 12 * u, -87 - 16 * u, 48 + 8 * w],
        ],
        1.2 + 0.92 * w,
        1 + 0.21 * w,
        36,
      );
    }
    for (let k = 0; k < 9; k++) {
      const u = k / 8,
        w = sin(5 * k);
      wisp(
        [
          [-70, 44, 53],
          [-83, 6, 43 - 13 * u],
          [-91 + 13 * u, -24, 26 - 25 * u],
          [-92 + 23 * u, -50, 8 - 32 * u],
          [-80 + 25 * u, -69 + 8 * w, 5 - 20 * u],
          [-84 + 24 * u, -85 + 9 * w, 17 - 9 * u],
        ],
        3.2 + w,
        0.95 + 0.24 * w,
      );
    }
  }
  const fibers = [
    ...locks,
    ...ribbons,
    ...strands.map(([start, end]) => ({
      start,
      m: (end - start) / 6 - 1,
      n: 2,
    })),
  ];
  // Smooth the last silhouette corrections along each lock without
  // averaging across the part, joining tips or changing root positions.
  for (let pass = 0; pass < 4; pass++) {
    const snapshot = Float32Array.from(p);
    for (const { start, m, n } of fibers) {
      if (n > 20) continue;
      const stride = 3 * n;
      for (let j = start + stride; j < start + m * stride; j++) {
        p[j] +=
          0.21 *
          (snapshot[j - stride] + snapshot[j + stride] - 2 * snapshot[j]);
      }
    }
  }
  // Recess the two continuous shells behind the outer comb. Keep
  // enough overlap to hide the scalp when the ends fan apart.
  for (const { start, m, n } of locks.slice(0, 2)) {
    for (let j = start; j < start + (m + 1) * n * 3; j += 3) {
      const back = T.MathUtils.smoothstep(-p[j + 2], 28, 94);
      const down = T.MathUtils.smoothstep(118 - p[j + 1], 0, 63);
      const nape = T.MathUtils.smoothstep(-p[j + 1], 24, 83);
      p[j + 1] += nape * (19 + 4 * sin(p[j] * 0.34));
      p[j] *= 1 - 0.12 * nape;
      p[j + 2] += back * down * (n === 52 ? 22 : 19);
    }
  }
  // Vary the fall of the twelve locks over the occiput, moving each
  // combed ribbon with its parent lock.
  for (let i = 0; i < 12; i++) {
    const start = locks[i + 2].start,
      end = locks[i + 3].start;
    for (let j = start; j < end; j += 3) {
      const back = T.MathUtils.smoothstep(-p[j + 2], 30, 86);
      const u = T.MathUtils.clamp((100 - p[j + 1]) / 192, 0, 1);
      const h = back * sin(PI * u);
      p[j] += h * (10 * sin(5 * u + 0.68 * i) + 6 * cos(9 * u + 0.3 * i));
      p[j + 2] -= h * (10 + 6 * sin(10 * u + i));
      const light =
        1 +
        back * (0.14 + 0.22 * cos(12 * u + 0.67 * i) + 0.24 * sin(6 * u + i));
      for (let k = 0; k < 3; k++) c[j + k] *= light;
    }
  }
  // Feather the ends of the broad locks before lighting the strands.
  for (const { start, m, n } of locks) {
    if (n > 20 || n < 5) continue;
    for (let i = Math.ceil(m * 0.76); i <= m; i++) {
      const offset = start + i * n * 3;
      const center = new V();
      for (let j = 0; j < n; j++)
        center.add(new V().fromArray(p, offset + 3 * j));
      center.divideScalar(n);
      const mix = 0.85 * T.MathUtils.smoothstep(i / m, 0.76, 1);
      for (let j = 0; j < n; j++)
        new V()
          .fromArray(p, offset + 3 * j)
          .lerp(center, mix)
          .toArray(p, offset + 3 * j);
    }
  }
  // A short inner row frames the lobes. Keep the roots behind the ear
  // and fan the ends out over the dark underside of the bob.
  for (const side of [-1, 1]) {
    for (let k = 0; k < 10; k++) {
      const u = k / 9;
      const path = new T.CatmullRomCurve3([
        new V(side * (85 - 11 * u), -8, -13 - 12 * u),
        new V(side * (79 - 13 * u), -39, -11 - 6 * u),
        new V(side * (67 - 11 * u), -62 + 7 * u, -3 - 7 * u),
        new V(side * (57 - 12 * u), -78 + 12 * u, -6 - 8 * u),
        new V(
          side * (62 - 19 * u + 6 * cos(k * 4)),
          -86 + 11 * u + 6 * sin(2 * k),
          -17 - 8 * u,
        ),
      ]);
      const start = p.length;
      grid(
        13,
        7,
        (t) => {
          const at = path.getPoint(t);
          const w = (3.7 + 1.1 * cos(4 * k)) * Math.pow(sin(PI * t), 0.6);
          return (v) => [
            new V(
              at.x + side * w * cos(2 * PI * v),
              at.y - 0.38 * w * cos(2 * PI * v),
              at.z + 0.63 * w * sin(2 * PI * v),
            ),
            (1.1 + 0.25 * cos(3 * k)) * (0.62 + 0.35 * sin(2 * PI * v)),
          ];
        },
        true,
        true,
      );
      fibers.push({ start, m: 13, n: 7 });
    }
  }
  if (animate) {
    // Let the bob frame the GNM cheek rather than following its outline.
    // Open out the ends below the ears and sweep the fringe over the brow.
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i],
        y = p[i + 1],
        z = p[i + 2],
        side = Math.sign(x);
      // Bury the smooth cap under the part and break up the crown highlight.
      const top = T.MathUtils.smoothstep(y, 88, 121);
      const shell = i < locks[2].start;
      p[i + 1] -= top * (shell ? 7.0 : 2.8 + 1.6 * sin(0.28 * x + 0.07 * z));
      for (let channel = 0; channel < 3; channel++)
        c[i + channel] *= 1 - top * (shell ? 0.74 : 0.34);
      const ends =
        T.MathUtils.smoothstep(Math.abs(x), 48, 80) * falloff((y + 42) / 44, 0);
      const sweep =
        falloff((x + 29) / 35, (y - 29) / 25) *
        T.MathUtils.smoothstep(z, 50, 78);
      p[i] +=
        side * ends * (6 + 3 * Math.sin(0.066 * z + 0.045 * y)) + 5 * sweep;
      p[i + 1] -= 6 * sweep + ends * 3 * Math.sin(0.096 * z);
      p[i + 2] += sweep * 4 + ends * 4;
      const curlUnder =
        T.MathUtils.smoothstep(-y, 49, 82) *
        T.MathUtils.smoothstep(x, 20, 48) *
        T.MathUtils.smoothstep(z, -44, -5);
      p[i + 1] -= curlUnder * (1 + 3 * cos(0.12 * z));
      p[i + 2] -= curlUnder * 7;
      p[i + 1] -= curlUnder * (2 + 5 * sin(z * 0.08));
      const fringeArch =
        falloff((x + 18) / 22, (y - 19) / 24) *
        T.MathUtils.smoothstep(z, 76, 91);
      p[i + 1] -= 1.5 * fringeArch;
      p[i] += 9 * fringeArch;
      const atEar =
        falloff((x - 73) / 19, (y + 5) / 18) *
        T.MathUtils.smoothstep(z, 10, 35);
      p[i + 2] += 3 * atEar;
      p[i + 1] += 1.7 * atEar;
    }
  }
  if (animate) {
    // Sweep the long flicks back into the bob and separate the ends
    // of the short wisps below the ear.
    const smooth = T.MathUtils.smoothstep;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i],
        y = p[i + 1],
        z = p[i + 2];
      const flick = smooth(Math.abs(x) - z, 150, 211) * smooth(-y, 10, 52);
      p[i] -= Math.sign(x) * 20 * flick;
      p[i + 1] -= 18 * flick;
      p[i + 2] += 19 * flick;
      const lift = smooth(-y, 52, 91) * smooth(x, 32, 59) * smooth(z, -46, 1);
      p[i] -= lift * 3;
      p[i + 1] += lift * (7 + 3 * sin(0.17 * z));
      p[i + 2] += lift * 2;
    }
    // Fair the guide centers independently of the cross sections.
    for (let pass = 0; pass < 3; pass++) {
      const samples = Float32Array.from(p);
      for (const { start, m, n } of fibers) {
        if (n > 20) continue;
        const stride = 3 * n;
        for (let j = start + stride; j < start + m * stride; j++) {
          p[j] +=
            0.18 * (samples[j - stride] + samples[j + stride] - 2 * samples[j]);
        }
      }
    }
    // A curved comb of loose hairs hides the broad cut above the nape.
    for (let i = 0; i < 32; i++) {
      const u = i / 31,
        drift = sin(i * 2.11),
        z = 2 - 51 * u;
      const start = p.length;
      const path = new T.CatmullRomCurve3([
        new V(77, 1, z - 6),
        new V(93 + 6 * drift, -28, z),
        new V(86 + 4 * drift, -55, z + 9),
        new V(68 + 8 * drift, -74 - 10 * u, z + 12),
        new V(43 + 11 * drift, -75 - 17 * u + 9 * sin(i), z + 5),
      ]);
      grid(
        22,
        2,
        (t) => {
          const at = path.getPoint(t);
          const width =
            (1.28 + 0.84 * cos(1.4 * i)) * Math.pow(sin(PI * t), 0.81);
          return (v) => [
            new V(
              at.x,
              at.y + 4 * (v - 0.25) * t * width,
              at.z + 4 * (v - 0.25) * width,
            ),
            (1.46 + 0.54 * sin(i)) * (0.72 + 0.7 * v),
          ];
        },
        false,
        true,
      );
      fibers.push({ start, m: 22, n: 2 });
    }
    // Sweep behind the ear, over the inset between the nape and the bob.
    for (let i = 0; i < 10; i++) {
      const u = i / 9,
        start = p.length;
      const path = new T.CatmullRomCurve3([
        new V(62, 5, -21 - 16 * u),
        new V(68 + 8 * u, -26, -15 - 14 * u),
        new V(65 + 15 * u, -48, -5 - 18 * u),
        new V(61 + 14 * u, -68, -4 - 19 * u),
        new V(47 + 13 * u, -90 + 9 * sin(i * 2), 9 - 31 * u),
      ]);
      grid(
        20,
        4,
        (t) => {
          const at = path.getPoint(t),
            w = (3 + 0.7 * cos(i)) * Math.pow(sin(PI * t), 0.68);
          return (v) => [
            new V(
              at.x + 0.55 * w * sin(2 * PI * v),
              at.y + w * t * cos(2 * PI * v),
              at.z + w * cos(2 * PI * v),
            ),
            0.73 + 0.21 * sin(i * 2.3) + 0.17 * cos(2 * PI * v),
          ];
        },
        true,
        true,
      );
      fibers.push({ start, m: 20, n: 4 });
    }
    // Short arched fibers fan out across the part, following the crown.
    for (let i = 0; i < 75; i++) {
      const u = i / 74;
      const z = -25 + 70 * u;
      const drift = sin(4.31 * i);
      const lift = 3.2 * drift - 0.0038 * z * z - 4;
      const start = p.length;
      const path = new T.CatmullRomCurve3([
        new V(-29, 91, z + 15),
        new V(-10, 113 + lift, z + 6),
        new V(14, 111 + lift, z),
        new V(36, 108 + lift, z + 5),
        new V(55, 91 + lift, z + 9),
        new V(73, 72 + lift, z + 2),
      ]);
      grid(
        23,
        2,
        (t) => {
          const at = path.getPoint(t);
          const width =
            (0.77 + 0.45 * cos(1.34 * i)) * Math.pow(sin(PI * t), 0.45);
          return (v) => [
            new V(
              at.x,
              at.y + (v - 0.25) * width,
              at.z + 4 * (v - 0.25) * width,
            ),
            (0.91 + 0.34 * sin(1.67 * i)) * (0.8 + 0.7 * v),
          ];
        },
        false,
        true,
      );
      fibers.push({ start, m: 23, n: 2 });
    }
    // Vary the warmth and sheen across each lock, along the comb lines.
    for (const { start, m, n } of fibers) {
      const phase = 4.21 * start;
      for (let row = 0; row <= m; row++) {
        const t = row / m;
        for (let col = 0; col < n; col++) {
          const i = start + 3 * (row * n + col);
          const x = p[i],
            y = p[i + 1],
            z = p[i + 2];
          const ridge = cos(phase + 1.83 * col + 0.53 * sin(6 * t));
          const band = falloff(
            (y - 51 - 0.25 * x + 10 * sin(phase)) / 24,
            (z - 65) / 66,
          );
          const wave = falloff(
            (y + 17 + 0.32 * z) / 24,
            (Math.abs(x) - 86) / 28,
          );
          const light =
            (0.025 + 0.975 * (0.5 + 0.5 * ridge) ** 3) *
            (0.75 + 2.13 * band + 1.33 * wave);
          const gain = 0.33 + 0.26 * cos(phase) + 2.1 * light;
          const value = Math.min(0.239, (c[i] * 0.58 + 0.045) * gain);
          c[i] = value;
          c[i + 1] = value * (0.41 + 0.082 * light);
          c[i + 2] = value * (0.25 + 0.075 * light);

          const fringe =
            falloff((x + 28) / 32, (y - 23) / 20) * smooth(z, 50, 80);
          p[i + 1] += 7 * fringe;
          p[i] -= 3 * fringe;
          // Comb the fine fringe and the main lock into the same arc.
          const brow =
            smooth(z, 77, 90) *
            smooth(x, -32, -13) *
            smooth(10 - x, 0, 16) *
            smooth(35 - y, 0, 21);
          p[i + 1] +=
            brow * 0.85 * (11.7 + 0.043 * Math.max(0, x + 12) ** 2 - p[i + 1]);
          p[i] -= 3.4 * brow;
          if (n === 2) {
            const temple =
              falloff((Math.abs(x) - 66) / 10, y / 15) * smooth(z, 0, 30);
            p[i + 1] += temple * (2 + 6 * sin(phase));
            p[i] += Math.sign(x) * temple * (1 + 2 * cos(phase));
            const drift =
              smooth(Math.abs(x), 70, 95) * falloff((y - 4) / 48, z / 70);
            p[i] += Math.sign(x) * drift * (2.8 + 3.8 * sin(phase));
            // Thin the two edges of each ribbon together at the temple.
            if (col === 1) {
              const taper = temple * smooth(-y, -10, 12) * 0.4;
              for (let j = i; j < i + 3; j++) {
                const inset = (p[j] - p[j - 3]) * taper;
                p[j] -= inset;
                p[j - 3] += inset;
              }
            }
          }
          p[i + 1] += 5 * falloff((x + 11) / 24, (y - 107) / 21);
        }
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.setAttribute(
    "color",
    new T.Uint8BufferAttribute(
      c.map((v) => Math.min(255, Math.round(v * 1060))),
      3,
      true,
    ),
  );
  g.setIndex(idx);
  g.computeVertexNormals();
  // Pull sharp highlights on fine locks toward the soft head envelope.
  const normals = g.attributes.normal;
  const n = new V(),
    radial = new V();
  for (let i = 0; i < normals.count; i++) {
    n.fromBufferAttribute(normals, i);
    radial.fromArray(p, i * 3);
    radial.y = Math.max(0, radial.y - 8);
    radial.normalize();
    n.lerp(radial.multiplyScalar(n.dot(radial) < 0 ? -1 : 1), 0.55).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
  const hair = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      map,
      color: new T.Color(0.32, 0.32, 0.32),
      vertexColors: true,
      roughness: animate ? 1 : 0.83,
      metalness: animate ? 0.17 : 0,
      side: T.DoubleSide,
    }),
  );
  hair.name = "Bob";
  head.add(hair);
  const clip = new T.Mesh(
    new T.CapsuleGeometry(3.32, 34, 6, animate ? 24 : 12, animate ? 15 : 1),
    new T.MeshStandardMaterial({
      color: 0xffce80,
      metalness: 0.28,
      roughness: 0.27,
    }),
  );
  clip.position.set(81, 39, 37);
  if (animate) clip.position.add(new V(-10, 9, 17));
  clip.quaternion.setFromUnitVectors(
    new V(0, 1, 0),
    new V(0.5, 0.25, -1).normalize(),
  );
  const pin = clip.geometry.attributes.position;
  for (let i = 0; i < pin.count; i++) {
    const x = pin.getX(i),
      y = pin.getY(i);
    pin.setZ(i, pin.getZ(i) * 0.52);
    pin.setX(i, x * (1 + 0.0005 * y * y) + 4.3 - 0.003 * y * y);
  }
  if (animate) {
    // Hammered gold with two raised edges around a stippled inset.
    const colors = [];
    for (let i = 0; i < pin.count; i++) {
      const u = pin.getY(i) / 20;
      const edge = Math.abs(pin.getX(i) - 4.3 + 0.003 * pin.getY(i) ** 2);
      const brightness =
        0.79 + 0.14 * cos(edge * 3) + 0.07 * sin(23 * u + 9 * i);
      colors.push(brightness, brightness * 0.94, brightness * 0.81);
    }
    clip.geometry.setAttribute(
      "color",
      new T.Float32BufferAttribute(colors, 3),
    );
    clip.material.vertexColors = true;
  }
  clip.updateMatrix();
  clip.geometry.applyMatrix4(clip.matrix);
  clip.position.set(0, 0, 0);
  clip.quaternion.identity();
  for (let i = 0; i < pin.count; i++) {
    const dz = depthOffset(pin.getY(i), pin.getZ(i));
    pin.setX(i, pin.getX(i) - portraitSlope * dz);
    pin.setZ(i, pin.getZ(i) + dz);
  }
  clip.geometry.computeVertexNormals();
  head.add(clip);
  if (animate) return hairMotion(g, fibers);
}

// Bend each guide from its rest shape, preserving segment lengths. The
// roots and clasp stay fixed while the inner layers follow the wind.
export function hairMotion(geometry, guides) {
  const { position, normal } = geometry.attributes;
  const rest = position.array.slice(),
    normals = normal.array.slice();
  const { smoothstep } = T.MathUtils;
  const rows = [];
  // The wide mantle follows columns from crown to nape.
  const paths = guides.flatMap(({ start, m, n }) =>
    n > 20
      ? Array.from({ length: n }, (_, j) => ({
          start: start + 3 * j,
          m,
          n: 1,
          stride: n * 3,
        }))
      : [{ start, m, n, stride: n * 3 }],
  );
  for (const { start, m, n, stride } of paths) {
    let previous;
    const first = rows.length;
    let total = 0;
    for (let i = 0; i <= m; i++) {
      const offset = start + i * stride;
      const center = new T.Vector3();
      for (let j = offset; j < offset + n * 3; j += 3) {
        center.x += rest[j];
        center.y += rest[j + 1];
        center.z += rest[j + 2];
      }
      center.divideScalar(n);
      if (i) {
        const tangent = center.clone().sub(previous);
        const length = tangent.length();
        total += length;
        rows.push({
          offset,
          n,
          center,
          tangent: tangent.normalize(),
          length,
          travel: total,
        });
      }
      previous = center;
    }
    const tip = previous;
    const fringe = smoothstep(tip.z, 45, 88);
    const flex =
      n === 1
        ? 0.54
        : (n === 2 ? 1.03 : 0.9) *
          (0.88 + 0.12 * Math.sin(start * 1.618)) *
          (1 - 0.55 * fringe);
    // Start bending beyond the last section under the barrette.
    let pin = 0;
    for (let k = first; k < rows.length; k++) {
      const { center: c, travel } = rows[k];
      if (n !== 1 && c.x > 55 && c.y > 23 && c.y < 50 && c.z > 0 && c.z < 57)
        pin = travel;
    }
    const free = Math.max(1, total - pin);
    for (let k = first; k < rows.length; k++) {
      const row = rows[k],
        c = row.center;
      const u = (row.travel - pin) / free;
      row.reset = k === first;
      row.gain =
        flex *
        smoothstep(u, 0.09, 1) *
        smoothstep(93 - c.y, 0, 65) *
        Math.min(1, 110 / free);
      row.phase = 0.021 * tip.z + 0.013 * tip.x;
      row.lag = (n === 1 ? 0.15 : 0) + u * (0.17 + free * 0.0015);
      row.front = fringe;
    }
  }
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += 75;
  const shift = new T.Vector3(),
    dir = new T.Vector3(),
    v = new T.Vector3(),
    q = new T.Quaternion();
  let still = true;
  return (time, strength) => {
    if (strength === 0) {
      if (still) return;
      position.array.set(rest);
      normal.array.set(normals);
      still = true;
    } else {
      still = false;
      const sign = Math.sign(strength);
      for (const row of rows) {
        const { offset, n, center, tangent, length, gain, lag, phase, front } =
          row;
        if (row.reset) shift.set(0, 0, 0);
        if (!gain && shift.lengthSq() === 0) continue;
        const t = time - lag - sign * center.x * 0.002;
        const wave = Math.sin(2.1 * t + phase * 0.27);
        const gust =
          0.63 +
          0.23 * wave +
          0.15 * Math.sin(3.7 * t + phase) +
          0.065 * Math.sin(7.6 * t + phase * 2.3);
        const force = gain * Math.abs(strength) * gust;
        // A windward lock slides along the cheek instead of through it.
        const inward = smoothstep(-sign * center.x, 30, 66) * (1 - front);
        const clearance = smoothstep(Math.hypot(center.x, center.z), 65, 99);
        dir.set(
          sign * (1 - inward * (1 - 0.45 * clearance)),
          0.31 + 0.12 * wave,
          0.25 * front - 0.28 * inward + 0.13 * Math.sin(4 * t + phase),
        );
        dir.multiplyScalar(force).add(tangent).normalize();
        q.setFromUnitVectors(tangent, dir);
        shift.addScaledVector(dir, length).addScaledVector(tangent, -length);
        for (let j = offset; j < offset + n * 3; j += 3) {
          v.fromArray(rest, j)
            .sub(center)
            .applyQuaternion(q)
            .add(center)
            .add(shift)
            .toArray(position.array, j);
          v.fromArray(normals, j).applyQuaternion(q).toArray(normal.array, j);
        }
      }
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
  };
}
