import * as T from "three";

// Rounded locks following the part, with a finer comb of highlights along
// each crest. Bake the strands into one indexed mesh for both renderers.
export function addHair(head) {
  const p = [],
    c = [],
    idx = [];
  const base = new T.Color(0x36221a);
  const V = T.Vector3,
    { sin, cos, PI } = Math;
  function grid(m, n, point) {
    for (let i = 0; i <= m; i++) {
      const sample = point(i / m);
      for (let j = 0; j < n; j++) {
        const id = p.length / 3;
        const [pt, brightness] = sample(j / n);
        p.push(pt.x, pt.y, pt.z);
        c.push(base.r * brightness, base.g * brightness, base.b * brightness);
        if (i) {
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
      0.88 +
      1.66 * T.MathUtils.smoothstep(0.73 - cos(a) - 0.21 * sin(a), 0, 0.87);
    const b = t * stop;
    const drop = Math.max(0, b - 1.64);
    return [
      new V(
        83 * sin(a) * sin(b) + 14 * drop * sin(a),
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
    const steps = near ? 33 : 26;
    const frames = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps,
        center = path.getPointAt(t),
        dir = path.getTangentAt(t);
      const side = new V().crossVectors(dir, axis).normalize();
      const up = new V().crossVectors(side, dir);
      const h =
        Math.pow(sin(PI * (0.025 + 0.975 * t)), 0.61) *
        (1 + 0.13 * sin(16 * t + k));
      return { t, center, side, up, h, dir };
    });
    const tone = Array.from({ length: 16 }, () => 0.67 + 0.75 * rand());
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
          .addScaledVector(up, depth * y * h * 0.64);
        return [
          pt,
          shade * tone[j] * (0.7 + 0.26 * y) * (0.52 + 0.54 * sin(PI * t)),
        ];
      };
    });
    // Lay down a ribbon per strand, combed along the curved envelope.
    // Tips bend independently and a few hairs lift away at the crown.
    const count = width < 5 ? 6 : near ? 20 : 10;
    for (let j = 0; j < count; j++) {
      const v = ((j + rand()) / count) * 2 - 1;
      const fly = j % 7 === 0;
      const w = fly ? 0.14 + rand() * 0.19 : 0.18 + rand() * 0.54;
      const lift = fly ? 3 + rand() * 6 : rand() * 1.8;
      const phase = rand() * PI * 2;
      const kink = (rand() - 0.5) * (fly ? 27 : 11);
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
          p.push(pt.x, pt.y, pt.z);
          c.push(base.r * val, base.g * val, base.b * val);
        }
        if (t > 0) idx.push(id - 2, id - 1, id, id - 1, id + 1, id);
      }
    }
  }
  // Tresses against the back, fanning out and turning under at the ends.
  for (let i = 0; i < 29; i++) {
    const a = 1.72 + ((2 * PI - 3.11) * i) / 28;
    const x = sin(a),
      z = cos(a);
    const at = (r, y, w = 0) => [x * r + z * w, y, z * r - 12 - x * w];
    const pts = [
      [12, 102, -27],
      at(57, 101 + 4 * cos(i * 2), 5),
      at(88 + 5 * cos(i * 5), 52 + 12 * sin(i * 4), -8),
      at(105 + 8 * sin(i), -6 + 9 * cos(i * 4), 10 * cos(i * 0.5)),
      at(93 + 8 * sin(i), -43 + 9 * cos(i * 3), 5),
      at(73 + 13 * cos(i * 4), -71, -19 * cos(i * 0.5)),
      at(47 + 16 * sin(i * 7), -93 + 12 * sin(i * 3.5), -6),
    ];
    lock(pts, 17, 9, [x, 0.26, z], 0.8 + 0.22 * cos(i * 3));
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
          [sign * 49, -59, -23 - i * 13],
          [sign * (44 + i * 5), -96, 4 - i * 8],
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
      [-24, 29, 90],
      [-46, 16, 80],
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
      [-99, 8, 59],
      [-121, 12, 46],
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
      [116, -16, -34],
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
      [-15, 18, 87],
      [-37, 17, 81],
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
      [-114, 4, 50],
      [-127, 12, 42],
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
      [65, -27, 34],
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
      [-45, 42, 83],
      [-66, 24, 72],
      [-85, 8, 60],
    ],
    [
      [16, 83, 55],
      [4, 82, 75],
      [-8, 56, 86],
      [-25, 37, 87],
      [-54, 31, 78],
      [-84, 17, 63],
    ],
    [
      [14, 81, 55],
      [11, 78, 75],
      [4, 52, 85],
      [-9, 37, 85],
      [-28, 23, 79],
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
      [106, -24, -44],
      [94, -55, -73],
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
      [71, -13, 53],
    ],
  ];
  fringe.forEach((pts, i) => {
    pts = pts.map(([x, y, z]) => [x, y + Math.max(0, y - 62) * 0.35, z]);
    const s = i < 8 ? -1 : 1;
    const axis = [0.39 * s, 0.31, 1];
    lock(
      pts,
      [21, 21, 18, 18, 16, 17, 12, 7, 23, 19, 19, 17, 11][i],
      i === 7 ? 3 : 8,
      axis,
      0.95 + 0.16 * cos(i * 4),
    );
  });
  // Blend the top of each lock into a common curved crown.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const crown = 123 - 0.0045 * (x - 1) ** 2 - 0.0036 * (z + 2) ** 2;
    const k = T.MathUtils.smoothstep(y, 76, 113) * 0.78;
    p[i + 1] = y + k * (crown - y);
    const ends = T.MathUtils.smoothstep(-y, 25, 95);
    p[i] += ends * (2.5 * sin(x * 0.21 + z * 0.17) - x * 0.055);
    p[i + 1] += ends * (3 * sin(z * 0.16 + x * 0.09) - 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(c, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const hair = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      side: T.DoubleSide,
    }),
  );
  hair.name = "Bob";
  head.add(hair);
  const clip = new T.Mesh(
    new T.CapsuleGeometry(2.7, 19, 6, 12),
    new T.MeshStandardMaterial({
      color: 0xffc265,
      metalness: 0.35,
      roughness: 0.27,
    }),
  );
  clip.position.set(62, 43, 78);
  clip.quaternion.setFromUnitVectors(
    new V(0, 1, 0),
    new V(1, 0.44, -0.38).normalize(),
  );
  head.add(clip);
}
