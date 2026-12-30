import * as T from "three";

// Rounded locks following the part, with a finer comb of highlights along
// each crest. Bake the strands into one indexed mesh for both renderers.
export function addHair(head) {
  const p = [],
    c = [],
    idx = [];
  const base = new T.Color(0x472b25);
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
      1.01 +
      1.66 * T.MathUtils.smoothstep(0.73 - cos(a) - 0.21 * sin(a), 0, 0.87);
    const b = t * stop;
    const drop = Math.max(0, b - 1.64);
    return [
      new V(
        83 * sin(a) * sin(b) + 14 * drop * sin(a),
        17 + 93 * cos(b) - 27 * drop,
        -9 + 98 * cos(a) * sin(b) + 25 * drop * cos(a),
      ),
      0.48,
    ];
  });
  let number = 0;
  function lock(knots, width, depth, normal, shade = 1) {
    const k = number++;
    const path = new T.CatmullRomCurve3(knots.map((q) => new V(...q)));
    const axis = new V(...normal).normalize();
    const slim = width < 3;
    grid(slim ? 22 : 36, slim ? 6 : 32, (t) => {
      const center = path.getPoint(t),
        dir = path.getTangent(t);
      const side = new V().crossVectors(dir, axis).normalize();
      const up = new V().crossVectors(side, dir);
      const taper = Math.pow(sin(PI * (0.085 + 0.915 * t)), 0.58);
      return (u) => {
        const a = -u * 2 * PI;
        const x = sin(a),
          y = cos(a);
        const streak =
          0.18 * sin(x * 17 + k * 12 + t) +
          0.17 * cos(x * 43 + k) +
          0.16 * cos(x * 7 + k);
        const h = taper * (1 + 0.06 * sin(14 * t + k));
        return [
          center
            .clone()
            .addScaledVector(side, width * x * h)
            .addScaledVector(up, depth * y * h * (1 + streak * 0.12)),
          shade * (0.77 + 0.2 * y + streak) * (0.55 + 0.57 * sin(t * PI)),
        ];
      };
    });
  }
  // Tresses against the back, fanning out and turning under at the ends.
  for (let i = 0; i < 29; i++) {
    const a = 1.81 + ((2 * PI - 2.94) * i) / 28;
    const x = sin(a),
      z = cos(a);
    const at = (r, y, w = 0) => [x * r + z * w, y, z * r - 12 - x * w];
    const pts = [
      [12, 102, -27],
      at(59, 87),
      at(89, 46, 8),
      at(100 + 6 * sin(i), -5, -5),
      at(98, -41, -10),
      at(78 + 9 * cos(i * 4), -74, 4),
      at(65 + 12 * sin(i * 7), -90 + 12 * sin(i * 3.5), 20),
    ];
    lock(pts, 17, 9, [x, 0.26, z], 0.8 + 0.22 * cos(i * 3));
    if (i % 2)
      lock(
        pts.map(([px, y, pz]) => [px + x * 10, y + 3, pz + z * 10]),
        1.1,
        0.9,
        [x, 0.2, z],
        1.55,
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
  const fringe = [
    [
      [17, 87, 45],
      [1, 100, 35],
      [-46, 89, 35],
      [-82, 53, 32],
      [-97, 7, 19],
      [-91, -47, 9],
      [-67, -88, 7],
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
      [-108, 9, 44],
    ],
    [
      [19, 84, 53],
      [-14, 90, 65],
      [-44, 68, 77],
      [-64, 43, 74],
      [-89, 30, 62],
      [-109, 34, 48],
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
      [-54, 22, 78],
      [-71, 19, 63],
    ],
    [
      [14, 81, 55],
      [11, 78, 75],
      [4, 52, 85],
      [-8, 33, 85],
      [-27, 21, 79],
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
    const s = i < 8 ? -1 : 1;
    const axis = [0.39 * s, 0.31, 1];
    lock(
      pts,
      [21, 21, 18, 18, 16, 17, 12, 7, 23, 19, 19, 17, 11][i],
      i === 7 ? 4 : 9,
      axis,
      0.95 + 0.16 * cos(i * 4),
    );
    for (const w of [-1, 1]) {
      lock(
        pts.map(([x, y, z], j) => [
          x + w * 5 + sin(i + j) * 2,
          y + w * 3,
          z + (j === 0 ? 0 : 7),
        ]),
        0.75,
        0.63,
        axis,
        w === 1 ? 1.65 : 0.61,
      );
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(c, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const hair = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.53,
      side: T.DoubleSide,
    }),
  );
  hair.name = "Bob";
  head.add(hair);
  const clip = new T.Mesh(
    new T.CapsuleGeometry(2.25, 26, 6, 12),
    new T.MeshStandardMaterial({
      color: 0xffc265,
      metalness: 0.35,
      roughness: 0.27,
    }),
  );
  clip.position.set(61, 45, 80);
  clip.quaternion.setFromUnitVectors(
    new V(0, 1, 0),
    new V(1, 0.24, -0.38).normalize(),
  );
  head.add(clip);
}
