import * as T from "three";

// Rounded locks following the part, with a finer comb of highlights along
// each crest. Bake the strands into one indexed mesh for both renderers.
export function addHair(head) {
  const p = [],
    c = [],
    uv = [],
    idx = [];
  const base = new T.Color(0x4a2d1d);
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
  function grid(m, n, point, closed = true) {
    for (let i = 0; i <= m; i++) {
      const sample = point(i / m);
      for (let j = 0; j < n; j++) {
        const id = p.length / 3;
        let [pt, brightness] = sample(j / n);
        shape(pt);
        const { x, y } = pt;
        brightness *=
          0.82 +
          3.6 *
            falloff((x + 5) / 24, (y - 51) / 27) *
            T.MathUtils.smoothstep(pt.z, 45, 70) +
          0.95 * falloff((x + 8) / 66, (y - 81) / 32) +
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
  grid(32, 96, (t) => (u) => {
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
    const steps = near ? 30 : 21;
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
    const tone = Array.from({ length: 16 }, () => 0.84 + 0.34 * rand());
    grid(steps, 16, (t) => {
      const { center, side, up, h } = frames[Math.round(t * steps)];
      return (u) => {
        const j = Math.round(16 * u),
          a = -u * 2 * PI;
        const x = sin(a),
          y = cos(a);
        const pt = center
          .clone()
          .addScaledVector(side, width * x * h)
          .addScaledVector(up, depth * y * h * 0.62);
        return [
          pt,
          shade *
            tone[j] *
            (0.73 + 0.39 * y) *
            (0.57 +
              0.51 * sin(PI * t) +
              0.42 * Math.pow(Math.max(0, cos(21 * t + k * 0.5 + 2 * x)), 9)),
        ];
      };
    });
    // Lay down a ribbon per strand, combed along the curved envelope.
    // Tips bend independently and a few hairs lift away at the crown.
    const count = width < 5 ? 6 : near ? 12 : 8;
    for (let j = 0; j < count; j++) {
      const v = ((j + rand()) / count) * 2 - 1;
      const fly = j % 7 === 0;
      const w = fly ? 0.068 + rand() * 0.07 : 0.13 + rand() * 0.32;
      const lift = fly ? 3 + rand() * 6 : rand() * 1.8;
      const phase = rand() * PI * 2;
      const kink = (rand() - 0.5) * (fly ? 18 : 8);
      const length = (rand() - 0.4) * (near ? 16 : 23);
      const light = (0.36 + Math.pow(rand(), 2) * 2.8) * shade;
      for (const { t, center, side, up, h, dir } of frames) {
        const tip = t ** 5;
        const x = v + 0.086 * sin(8 * t + phase);
        const y = Math.sqrt(Math.max(0, 1 - x * x));
        const q = center
          .clone()
          .addScaledVector(
            up,
            depth * y * h * 0.66 +
              lift * (sin(t * PI) + 0.25 * sin(16 * t + phase)) +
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
          uv.push((j + a * 0.1) / count, t);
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
    [66, -79, 0],
    [60, -88, -6],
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
          t ** 6 * (4 * cos(wave) + 1.5 * sin(49 * a) + 4 * sin(9 * a));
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
      [-25, 44, 87],
      [-54, 39, 78],
      [-84, 17, 63],
    ],
    [
      [14, 81, 55],
      [11, 78, 75],
      [10, 49, 87],
      [-6, 31, 94],
      [-26, 26, 91],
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
      [21, 21, 18, 18, 16, 17, 12, 7, 23, 19, 19, 17, 11][i],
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
    const frames = Array.from({ length: 27 }, (_, i) => {
      const t = i / 26,
        center = path.getPointAt(t),
        dir = path.getTangentAt(t);
      const side = new V(dir.y, -dir.x, 0).normalize();
      return { t, center, side, dir };
    });
    for (let j = 0; j < count; j++) {
      const phase = rand() * 6.28,
        spread = (2 * j) / count - 1;
      const lift = rand() * 7;
      const brightness = (0.38 + rand() ** 2 * 3.6) * light;
      const wander = (rand() - 0.5) * 17,
        tail = (rand() - 0.4) * 25;
      const glintCenter = 0.3 + 0.21 * sin(phase);
      const radius = 0.071 + rand() ** 1.8 * 0.34;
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
      [60, -11, 34],
      [61, -37, 19],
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
  }
  // Fine, brushed highlights follow each lock. Use a small, periodic strip
  // with mipmaps to avoid resolving individual fibres at a distance.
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
        45,
        Math.min(
          255,
          88 + 108 * n + 10 * sin(a * 37) + 20 * sin(a * 9 + b) + glint * 62,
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
  const g = new T.BufferGeometry();
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.setAttribute(
    "color",
    new T.Uint8BufferAttribute(
      c.map((v) => Math.min(255, Math.round(v * 850))),
      3,
      true,
    ),
  );
  g.setIndex(idx);
  g.computeVertexNormals();
  const hair = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      map,
      color: new T.Color(0.3, 0.3, 0.3),
      vertexColors: true,
      roughness: 0.51,
      side: T.DoubleSide,
    }),
  );
  hair.name = "Bob";
  head.add(hair);
  const clip = new T.Mesh(
    new T.CapsuleGeometry(3.1, 34, 6, 12),
    new T.MeshStandardMaterial({
      color: 0xffc265,
      metalness: 0.35,
      roughness: 0.27,
    }),
  );
  clip.position.set(84, 42, 59);
  clip.quaternion.setFromUnitVectors(
    new V(0, 1, 0),
    new V(0.55, 0.25, -1).normalize(),
  );
  const pin = clip.geometry.attributes.position;
  for (let i = 0; i < pin.count; i++) {
    const x = pin.getX(i),
      y = pin.getY(i);
    pin.setX(i, x + 3 - 0.004 * y * y);
  }
  clip.geometry.computeVertexNormals();
  head.add(clip);
}
