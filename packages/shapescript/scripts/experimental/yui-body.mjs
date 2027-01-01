import * as T from "three";

// Lengths in portrait pixels, relative to the eye line. Seam at the front.
export function addBody(group, { continuousNeck = false } = {}) {
  const cloth = (color, roughness = 0.85) =>
    new T.MeshStandardMaterial({ color, roughness, side: T.DoubleSide });
  const skin = cloth(0xe6b48d, 0.72);
  const knit = cloth(0x324e58);
  const trim = cloth(0x314d56);
  const tee = cloth(0xf0deca);
  const navy = cloth(0x303042);
  const belt = cloth(0x222232);
  const boot = cloth(0x96522e, 0.38);
  const piping = cloth(0x693e26, 0.52);
  const sole = cloth(0x33201e);
  const button = cloth(0x815535, 0.49);
  button.metalness = 0.15;
  // Populate an eight-by-eight repeat of yarn loops. The slight changes
  // in pitch and brightness break up the diagonal rows of perfectly even yarn.
  function swatch(ribs) {
    const size = 128,
      pixels = new Uint8ClampedArray(size * size * 4);
    let seed = 71;
    function random() {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const rows = Array.from({ length: 64 }, random);
    const tau = Math.PI * 2;
    for (let i = 0; i < size * size; i++) {
      const u = (i % size) / size,
        v = Math.floor(i / size) / size;
      const x =
        u * 8 +
        0.15 * Math.cos(tau * (2 * u + v)) +
        0.11 * Math.sin(tau * (u + 3 * v));
      const y = v * 8 + 0.21 * Math.cos(tau * (u + 2 * v));
      const yarn = rows[(Math.floor(x + 8) % 8) + 8 * (Math.floor(y + 8) % 8)];
      const ridge = Math.cos(tau * x);
      const loop = Math.cos(tau * (y + 0.72 * Math.abs(x - Math.round(x))));
      const fuzz = (random() - 0.5) * 75;
      const f =
        146 +
        (ribs ? 61 : 38) * ridge +
        (ribs ? 24 : 58) * loop +
        fuzz +
        105 * (yarn - 0.5);
      pixels.set([f, f, f, 255], 4 * i);
    }
    const map = new T.DataTexture(new Uint8Array(pixels.buffer), size, size);
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.generateMipmaps = true;
    map.magFilter = T.LinearFilter;
    map.minFilter = T.LinearMipmapLinearFilter;
    map.anisotropy = 4;
    map.needsUpdate = true;
    return map;
  }
  knit.map = swatch(false);
  trim.map = swatch(true);
  const neck = skin.clone();
  if (continuousNeck) neck.color.multiply(new T.Color(0xe5c9bc));
  neck.vertexColors = true;

  // Carry the shoulder girdle behind the head, fading to zero at the
  // skull base and waist. Garment seams and buttons share the same offset.
  function shoulderOffset(y) {
    return (
      14 *
      T.MathUtils.smoothstep(-y, 85, 149) *
      T.MathUtils.smoothstep(y, -443, -237)
    );
  }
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
    mesh.position.set(x, y, z - shoulderOffset(y));
    mesh.scale.set(rx, ry, rz);
    return mesh;
  }
  function line(mat, points, radius) {
    const curve = new T.CatmullRomCurve3(
      points.map(([x, y, z]) => new T.Vector3(x, y, z - shoulderOffset(y))),
    );
    const tube = new T.TubeGeometry(
      curve,
      Math.max(10, points.length),
      radius,
      8,
      false,
    );
    if (mat.map) {
      // Keep the placket stitches about as large as the body stitches.
      const uv = tube.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(
          i,
          uv.getY(i) * Math.max(1, Math.round(radius / 3)),
          (uv.getX(i) * curve.getLength()) / 22,
        );
      }
    }
    return add(tube, mat);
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
    const rows =
      (stations.length - 1) *
      (mat === neck ? 8 : mat === tee || mat === trim ? 2 : 4);
    const attr = [],
      tints = [],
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
          ? (8 + 13 * Math.cos(a)) * T.MathUtils.smoothstep(y, -205, -132) +
            27 * front ** 1.2 * T.MathUtils.smoothstep(y, -252, -132)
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
              ? 14 * (1 - front ** 1.2) * T.MathUtils.smoothstep(y, -195, -158)
              : 0),
          cz +
            rz * r * Math.cos(a) +
            crease -
            (neckline || mat === tee
              ? (mat === tee ? 16 : 17) * T.MathUtils.smoothstep(y, -249, -151)
              : 0),
        ];
        if (i === 0) edges[0].push(p);
        if (i === columns) edges[1].push(p);
        if (mat === neck) {
          // The paired tendons meet just above the collarbone.
          const band = (d, w) => Math.exp(-((d / w) ** 2));
          const h =
            T.MathUtils.smoothstep(y, -171, -146) *
            T.MathUtils.smoothstep(-y, 73, 121);
          const tendon = band(Math.abs(x) - (8 + 0.3 * (y + 155)), 6) * h;
          const clavicle = band(y + 159 - 0.24 * Math.abs(x), 4);
          const dip = band(x, 9) * band(y + 155, 8);
          p[2] += front * (0.43 * tendon + 0.36 * clavicle - 0.7 * dip);
          const shade =
            1 +
            0.135 * band(x - 11, 30) -
            0.13 * dip -
            0.23 * band(y + 164 - 14 * (1 - front ** 1.2), 4) -
            0.7 * band(y + 86 + 0.35 * (p[2] - 15), 27) +
            0.042 * tendon +
            0.009 * Math.sin(x * 337 + y * 482);
          tints.push(shade, shade ** 1.11, shade ** 1.28);
        }
        attr.push(p[0], p[1], p[2] - shoulderOffset(p[1]));
        uv.push(
          (t * repeat) / 8 +
            (mat === knit ? 0.035 * Math.sin(a * 21 + y * 0.12) : 0),
          mat === trim
            ? -j / 11
            : neckline
              ? -j * 0.5
              : (y + (mat === knit ? 15 * Math.cos(a) : 0)) / 24,
        );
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
    if (tints.length)
      geo.setAttribute("color", new T.Float32BufferAttribute(tints, 3));
    geo.setIndex(ix);
    geo.computeVertexNormals();
    // Average coincident vertices at the UV seam on closed profiles.
    if (stations.every((s) => !s[5])) {
      const normals = geo.getAttribute("normal");
      for (let j = 0; j <= rows; j++) {
        const a = j * (columns + 1),
          b = a + columns;
        const n = new T.Vector3()
          .fromBufferAttribute(normals, a)
          .add(new T.Vector3().fromBufferAttribute(normals, b))
          .normalize();
        normals.setXYZ(a, n.x, n.y, n.z);
        normals.setXYZ(b, n.x, n.y, n.z);
      }
    }
    add(geo, mat);
    return edges;
  }
  // Close the space between the cropped scan and the inside of the ribbing.
  if (continuousNeck)
    loft(
      neck,
      [
        [-118, 1, 26, 21, -3],
        [-130, 1, 31, 20, -9],
        [-142, 1, 38, 24, -12],
        [-154, 1, 44, 26, -16],
        [-169, 0, 50, 31, -16],
      ],
      { columns: 48 },
    );
  else
    loft(
      neck,
      [
        [-53, 1, 34, 38, 0],
        [-89, 3, 36, 38, 3],
        [-101, 3, 36, 37, -3],
        [-123, 3, 37, 39, -7],
        [-147, 3, 49, 44, -14],
        [-170, 0, 70, 48, -17],
        [-189, 0, 86, 49, -19],
      ],
      { columns: 52 },
    );
  loft(
    tee,
    [
      [-166, 0, 56, 48, -5],
      [-174, 0, 65, 54, -3],
      [-183, 0, 87, 57, -3],
      [-211, 0, 119, 74],
      [-258, 0, 117, 91, 8],
      [-330, 0, 103, 79],
      [-424, 0, 93, 66],
      [-456, 0, 105, 68],
    ],
    { columns: 40 },
  );
  loft(
    tee,
    [
      [-167, 0, 42, 42, -3],
      [-162, 0, 50, 51, -2],
      [-162, 0, 53, 53, -2],
      [-165, 0, 56, 54, -3],
      [-172, 0, 64, 56, -3],
      [-173, 0, 65, 55, -3],
      [-174, 0, 65, 53, -3],
    ],
    { columns: 192, rib: 0.0035 },
  );
  // A continuous curved neckline dips in front, below the tee.
  const seams = loft(
    knit,
    [
      [-132, 0, 56, 62, -1, 0.45],
      [-143, 0, 79, 71, -1, 0.29],
      [-154, 0, 120, 80, -1, 0.17],
      [-168, 0, 138, 87, 0, 0.085],
      [-192, 0, 144, 96, 0, 0.044],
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
    { fold: 0.018, repeat: 171, columns: 128, neckline: true },
  );
  loft(
    trim,
    [
      [-145, 0, 40, 41, 0, 0.43],
      [-131, 0, 53, 52, 0, 0.43],
      [-129, 0, 54, 56, 0, 0.43],
      [-129, 0, 58, 61, 0, 0.38],
      [-136, 0, 68, 67, 0, 0.34],
      [-141, 0, 75, 71, 0, 0.3],
      [-144, 0, 73, 67, 0, 0.29],
    ],
    { rib: 0.0075, columns: 256, repeat: 76, neckline: true },
  );
  for (let i = 0; i < 2; i++) {
    const edge = seams[i];
    const sign = i === 0 ? 1 : -1;
    oval(trim, edge[0][0] + sign * 3, edge[0][1], edge[0][2] + 1, 10, 6, 10);
    line(
      trim,
      edge.map(([x, y, z]) => [x + sign * 4, y, z - 2]),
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
    { rib: 0.006, repeat: 128, columns: 296 },
  );
  for (const target of [-183, -226, -277, -337, -396, -455, -505]) {
    const [cx, y, cz] = seams[0].reduce((a, b) =>
      Math.abs(a[1] - target) < Math.abs(b[1] - target) ? a : b,
    );
    const x = cx + 6,
      z = cz + 11;
    oval(button, x, y, z, 6.6, 6.6, 4);
    oval(piping, x, y, z + 2.7, 4.6, 4.6, 1.65);
    for (const u of [-2, 2])
      for (const v of [-2, 2]) oval(sole, x + u, y + v, z + 4.1, 1, 1, 0.6);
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
        [-164, 104, 1, 2],
        [-180, 117, 37, 41, -9],
        [-201, 125, 45, 56, -7],
        [-260, 146, 46, 57],
        [-321, 163, 46, 50],
        [-371, 172, 44, 50, -5],
        [-391, 174, 47, 47, -6],
        [-414, 177, 39, 44, -8],
        [-444, 189, 42, 45, -5],
        [-475, 198, 36, 43],
        [-502, 203, 43, 44],
        [-537, 214, 38, 41, 5],
        [-563, 220, 37, 39, 10],
        [-590, 228, 28, 31, 16],
        [-634, 238, 27, 27, 26],
      ]),
      { fold: 0.032, repeat: 67 },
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
