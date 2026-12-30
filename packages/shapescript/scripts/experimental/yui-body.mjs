import * as T from "three";

// Lengths in portrait pixels, relative to the eye line. Seam at the front.
export function addBody(group) {
  const cloth = (color, roughness = 0.85) =>
    new T.MeshStandardMaterial({ color, roughness, side: T.DoubleSide });
  const skin = cloth(0xedb28f, 0.6);
  const knit = cloth(0x31545a);
  const trim = cloth(0x294a4e);
  const tee = cloth(0xfff4df);
  const navy = cloth(0x303042);
  const belt = cloth(0x222232);
  const boot = cloth(0x96522e, 0.38);
  const piping = cloth(0x663620, 0.52);
  const sole = cloth(0x33201e);
  const button = cloth(0xb17a4c, 0.42);
  button.metalness = 0.28;
  const stitch = new Uint8Array(32 * 32 * 4);
  for (let i = 0; i < 1024; i++) {
    const x = (i % 32) / 32,
      y = Math.floor(i / 32) / 32;
    const v = 0.5 + 0.5 * Math.cos(x * Math.PI * 2);
    const row = Math.cos(2 * Math.PI * (y + Math.abs(x - 0.5) * 0.95));
    const f = 132 + 78 * v + 44 * row;
    stitch.set([f, f, f, 255], 4 * i);
  }
  const weave = new T.DataTexture(stitch, 32, 32);
  weave.wrapS = weave.wrapT = T.RepeatWrapping;
  weave.generateMipmaps = true;
  weave.magFilter = T.LinearFilter;
  weave.minFilter = T.LinearMipmapLinearFilter;
  weave.needsUpdate = true;
  knit.map = trim.map = weave;

  function add(geometry, material) {
    const mesh = new T.Mesh(geometry, material);
    group.add(mesh);
    return mesh;
  }
  function oval(mat, x, y, z, rx, ry, rz) {
    const mesh = add(
      new T.SphereGeometry(1, rx < 2 ? 8 : 18, rx < 2 ? 6 : 12),
      mat,
    );
    mesh.position.set(x, y, z);
    mesh.scale.set(rx, ry, rz);
    return mesh;
  }
  function line(mat, points, radius) {
    const curve = new T.CatmullRomCurve3(
      points.map((p) => new T.Vector3(...p)),
    );
    return add(
      new T.TubeGeometry(
        curve,
        Math.max(10, points.length * 2),
        radius,
        8,
        false,
      ),
      mat,
    );
  }
  // Each station stores height, center X, radii X/Z, center Z and optional half opening.
  function loft(
    mat,
    stations,
    {
      rib = 0,
      fold = 0,
      columns = 80,
      repeat = 64,
      neckline = false,
      pleats = 0,
    } = {},
  ) {
    const rows = (stations.length - 1) * 4;
    const attr = [],
      uv = [],
      ix = [];
    const curves = Array.from(
      { length: 6 },
      (_, k) =>
        new T.CatmullRomCurve3(
          stations.map((s, i) => new T.Vector3(i, s[k] ?? 0, 0)),
          false,
          "catmullrom",
        ),
    );
    const edges = [[], []];
    for (let j = 0; j <= rows; j++) {
      const [y, cx, rx, rz, cz, gap] = curves.map(
        (c) => c.getPoint(j / rows).y,
      );
      for (let i = 0; i <= columns; i++) {
        const t = i / columns;
        const a = gap + t * (2 * Math.PI - 2 * gap);
        const r =
          1 +
          rib * Math.cos(t * Math.PI * repeat * 2) +
          fold *
            (Math.sin(7 * a + y * 0.004) +
              0.5 * Math.cos(13 * a) +
              0.4 * Math.sin(y * 0.066 + 3 * a));
        const front = Math.max(0, Math.cos(a));
        const drop = neckline
          ? 50 * front ** 1.65 * T.MathUtils.smoothstep(y, -227, -125)
          : 0;
        const x = cx + rx * r * Math.sin(a);
        const crease =
          pleats *
          Math.exp(-(((Math.abs(x) - 80 - 6 * Math.sin(0.007 * y)) / 9) ** 2)) *
          front;
        const p = [
          x,
          y -
            drop +
            (mat === tee
              ? 16 * (1 - front) * T.MathUtils.smoothstep(y, -195, -158)
              : 0),
          cz + rz * r * Math.cos(a) + crease,
        ];
        if (i === 0) edges[0].push(p);
        if (i === columns) edges[1].push(p);
        attr.push(...p);
        uv.push(t * repeat, y / 3.3);
        if (i < columns && j < rows) {
          const k = j * (columns + 1) + i,
            l = k + columns + 1;
          ix.push(k, l, k + 1, l, l + 1, k + 1);
        }
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(attr, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(ix);
    geo.computeVertexNormals();
    add(geo, mat);
    return edges;
  }
  loft(skin, [
    [-53, 0, 34, 34, -5],
    [-93, 0, 34, 35, -6],
    [-123, 0, 39, 37, -5],
    [-147, 0, 52, 51, -5],
    [-170, 0, 66, 48, -4],
    [-189, 0, 86, 53, -4],
  ]);
  loft(tee, [
    [-163, 0, 58, 51, -4],
    [-172, 0, 69, 55, -3],
    [-183, 0, 87, 60, -2],
    [-211, 0, 119, 79],
    [-258, 0, 117, 91, 8],
    [-330, 0, 103, 79],
    [-424, 0, 93, 66],
    [-456, 0, 105, 68],
  ]);
  loft(
    tee,
    [
      [-160, 0, 58, 52, -4],
      [-165, 0, 61, 52, -3],
      [-171, 0, 65, 54, -3],
    ],
    { columns: 180, rib: 0.007 },
  );
  // A continuous curved neckline dips in front, below the tee.
  const seams = loft(
    knit,
    [
      [-122, 0, 46, 58, -1, 0.24],
      [-137, 0, 69, 72, -1, 0.19],
      [-153, 0, 117, 80, -1, 0.12],
      [-168, 0, 143, 85, 0, 0.085],
      [-192, 0, 147, 93, 0, 0.044],
      [-220, 0, 143, 100, 3, 0],
      [-262, 0, 137, 108, 9, 0],
      [-287, 0, 131, 108, 9, 0],
      [-323, 0, 122, 96, 7, 0],
      [-374, 0, 111, 83, 3, 0],
      [-403, 0, 115, 84, 2, 0],
      [-427, 0, 123, 88, 2, 0],
      [-449, 0, 121, 88, 2, 0.04],
      [-467, 0, 133, 94, 1, 0.079],
      [-488, 0, 125, 89, 2, 0.154],
      [-527, 0, 133, 91, 0, 0.237],
    ],
    { fold: 0.018, repeat: 204, columns: 128, neckline: true },
  );
  loft(
    trim,
    [
      [-125, 0, 46, 60, 0, 0.23],
      [-120, 0, 48, 62, 0, 0.23],
      [-122, 0, 51, 66, 0, 0.22],
      [-133, 0, 66, 73, 0, 0.18],
      [-136, 0, 72, 76, 0, 0.16],
      [-139, 0, 69, 70, 0, 0.16],
    ],
    { rib: 0.014, columns: 288, repeat: 96, neckline: true },
  );
  for (let i = 0; i < 2; i++) {
    const edge = seams[i];
    const sign = i === 0 ? 1 : -1;
    oval(trim, edge[0][0] + sign * 6, edge[0][1], edge[0][2] - 2, 9, 4, 9);
    line(
      trim,
      edge.map(([x, y, z]) => [x + sign * 6, y, z - 2]),
      9,
    );
    line(
      trim,
      edge.map(([x, y, z]) => [x + sign * 14, y, z - 1]),
      3,
    );
    line(
      knit,
      edge.map(([x, y, z]) => [x + sign * 11, y, z + 5]),
      1,
    );
  }
  loft(
    trim,
    [
      [-483, 0, 129, 92, 2, 0.145],
      [-504, 0, 131, 94, 1, 0.19],
      [-529, 0, 136, 95, 0, 0.24],
      [-530, 0, 127, 82, 0, 0.24],
    ],
    { rib: 0.006, repeat: 128, columns: 384 },
  );
  for (const target of [-180, -226, -277, -337, -396, -455, -505]) {
    const [cx, y, cz] = seams[0].reduce((a, b) =>
      Math.abs(a[1] - target) < Math.abs(b[1] - target) ? a : b,
    );
    const x = cx + 6,
      z = cz + 11;
    oval(piping, x, y, z, 8, 8, 4);
    oval(button, x, y, z + 2, 7, 7, 3);
    for (const u of [-2, 2])
      for (const v of [-2, 2]) oval(sole, x + u, y + v, z + 5, 1, 1, 0.6);
  }
  loft(navy, [
    [-442, 0, 100, 72],
    [-493, 0, 115, 76],
    [-562, 0, 141, 90, -4],
    [-614, 0, 139, 83, -9],
    [-631, 0, 95, 38, -9],
    [-638, 0, 9, 19],
  ]);
  loft(belt, [
    [-455, 0, 106, 77],
    [-480, 0, 118, 83],
    [-496, 0, 123, 84],
  ]);
  for (const s of [-1, 1]) {
    const stations = (points) =>
      points.map(([y, x, ...rest]) => [y, s * x, ...rest]);
    loft(
      knit,
      stations([
        [-160, 98, 1, 2],
        [-174, 115, 33, 53],
        [-208, 126, 46, 64],
        [-260, 146, 46, 57],
        [-321, 163, 46, 50],
        [-371, 172, 44, 50, -5],
        [-391, 174, 47, 47, -6],
        [-414, 177, 39, 44, -8],
        [-444, 189, 42, 45, -5],
        [-475, 198, 36, 43],
        [-502, 203, 45, 45],
        [-537, 214, 38, 41, 5],
        [-563, 220, 37, 39, 10],
        [-590, 228, 28, 31, 16],
        [-634, 238, 27, 27, 26],
      ]),
      { fold: 0.032, repeat: 64 },
    );
    loft(
      trim,
      stations([
        [-572, 223, 34, 37, 11],
        [-585, 227, 31, 33, 16],
        [-637, 239, 29, 29, 27],
        [-640, 239, 24, 23, 27],
      ]),
      { rib: 0.018, columns: 160, repeat: 48 },
    );
    loft(
      skin,
      stations([
        [-621, 235, 19, 22, 23],
        [-653, 242, 17, 23, 31],
        [-687, 252, 20, 32, 39],
        [-715, 255, 18, 30, 44],
        [-729, 254, 11, 27, 44],
        [-735, 254, 3, 14, 44],
      ]),
    );
    for (let f = 0; f < 4; f++) {
      const z = 65 - 14 * f;
      const y = -779 + [7, 0, 4, 17][f];
      const r = 7.35 - f * 0.35;
      const x = 247 + f * 6;
      line(
        skin,
        [
          [s * x, -712, z],
          [s * (x + 6), -739, z],
          [s * (x + 4), y + 17, z - f],
          [s * (x - 4), y, z - f],
        ],
        r,
      );
      oval(skin, s * (x - 4), y, z - f, r, r, r);
    }
    line(
      skin,
      [
        [s * 247, -676, 52],
        [s * 236, -698, 68],
        [s * 228, -720, 70],
      ],
      8,
    );
    oval(skin, s * 228, -720, 70, 8, 9, 8);
    loft(
      navy,
      stations([
        [-511, 59, 49, 60],
        [-559, 69, 71, 90, -1],
        [-635, 76, 79, 96, -2],
        [-749, 78, 75, 90],
        [-927, 78, 68, 81, 5],
        [-1101, 80, 70, 79, 8],
        [-1240, 80, 72, 78, 0],
        [-1412, 81, 73, 79],
        [-1433, 81, 73, 79],
        [-1436, 81, 71, 75],
      ]),
      { fold: 0.025, pleats: 7, columns: 112 },
    );
    line(
      belt,
      [
        [s * 112, -531, 40],
        [s * 145, -630, 1],
        [s * 145, -855, 0],
        [s * 148, -1100, 0],
        [s * 152, -1433, 0],
      ],
      1.4,
    );
    oval(skin, s * 81, -1451, 0, 29, 76, 34);
    loft(
      sole,
      stations([
        [-1550, 81, 43, 115, 63],
        [-1565, 81, 46, 119, 63],
        [-1583, 81, 45, 118, 63],
        [-1586, 81, 41, 111, 63],
        [-1587, 81, 1, 2, 63],
      ]),
    );
    loft(
      boot,
      stations([
        [-1497, 81, 35, 46],
        [-1515, 81, 41, 69, 15],
        [-1532, 81, 44, 105, 54],
        [-1546, 81, 45, 115, 62],
        [-1563, 81, 45, 117, 63],
        [-1567, 81, 42, 111, 63],
      ]),
    );
    line(
      piping,
      [
        [s * 42, -1548, 87],
        [s * 51, -1527, 91],
        [s * 81, -1521, 91],
        [s * 111, -1527, 91],
        [s * 120, -1548, 87],
      ],
      6,
    );
    line(
      piping,
      [
        [s * 47, -1548, 111],
        [s * 54, -1540, 148],
        [s * 81, -1541, 166],
        [s * 108, -1540, 148],
        [s * 115, -1548, 111],
      ],
      2,
    );
  }
}
