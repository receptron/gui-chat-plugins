import * as T from "three";

// Lengths in portrait pixels, relative to the eye line. Seam at the front.
export function addBody(group) {
  const cloth = (color, roughness = 0.85) =>
    new T.MeshStandardMaterial({ color, roughness, side: T.DoubleSide });
  const skin = cloth(0xedb28f, 0.6);
  const knit = cloth(0x23444a);
  const trim = cloth(0x203b41);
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
    const row = Math.cos(2 * Math.PI * (y + Math.abs(x - 0.5) * 1.35));
    const f = 165 + 60 * v + 28 * row;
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
    const mesh = add(new T.SphereGeometry(1, 24, 16), mat);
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
    { rib = 0, fold = 0, columns = 80, repeat = 64 } = {},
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
        const p = [cx + rx * r * Math.sin(a), y, cz + rz * r * Math.cos(a)];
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
    [-123, 0, 36, 37, -5],
    [-147, 0, 52, 51, -5],
    [-170, 0, 76, 58],
    [-189, 0, 96, 64],
  ]);
  loft(tee, [
    [-157, 0, 61, 58, -4],
    [-166, 0, 78, 62],
    [-183, 0, 109, 68],
    [-211, 0, 119, 79],
    [-258, 0, 117, 91, 8],
    [-330, 0, 103, 79],
    [-424, 0, 93, 66],
    [-456, 0, 105, 68],
  ]);
  loft(
    tee,
    [
      [-155, 0, 60, 58, -4],
      [-161, 0, 69, 61, -3],
      [-167, 0, 81, 64],
    ],
    { columns: 180, rib: 0.007 },
  );
  const seams = loft(
    knit,
    [
      [-131, 0, 48, 48, -6, 0.98],
      [-145, 0, 82, 66, -5, 0.56],
      [-164, 0, 139, 78, -2, 0.265],
      [-188, 0, 149, 88, 0, 0.198],
      [-235, 0, 138, 103, 5, 0.106],
      [-284, 0, 122, 100, 10, 0],
      [-320, 0, 121, 92, 8, 0],
      [-395, 0, 111, 82, 3, 0],
      [-432, 0, 125, 88, 2, 0],
      [-461, 0, 131, 90, 2, 0.058],
      [-488, 0, 123, 86, 2, 0.154],
      [-527, 0, 132, 89, 0, 0.237],
    ],
    { fold: 0.009, repeat: 165, columns: 120 },
  );
  for (const edge of seams) {
    line(trim, edge, 6);
    line(
      knit,
      edge.map(([x, y, z]) => [x, y, z + 4]),
      3,
    );
  }
  loft(
    trim,
    [
      [-483, 0, 125, 88, 2, 0.145],
      [-504, 0, 129, 90, 1, 0.19],
      [-529, 0, 134, 91, 0, 0.24],
      [-530, 0, 131, 87, 0, 0.24],
    ],
    { rib: 0.006, repeat: 128, columns: 384 },
  );
  for (const [x, y, z] of [
    [29, -181, 91],
    [16, -228, 106],
    [0, -283, 114],
    [0, -344, 102],
    [0, -405, 91],
    [6, -458, 96],
    [22, -510, 94],
  ]) {
    oval(piping, x, y, z, 8, 8, 4);
    oval(button, x, y, z + 2, 7, 7, 3);
    for (const u of [-2, 2])
      for (const v of [-2, 2]) oval(sole, x + u, y + v, z + 5, 1, 1, 0.6);
  }
  loft(navy, [
    [-442, 0, 100, 72],
    [-493, 0, 119, 79],
    [-562, 0, 145, 94, -4],
    [-632, 0, 151, 87, -7],
    [-664, 0, 126, 62, -8],
    [-676, 0, 66, 32],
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
        [-174, 113, 32, 51],
        [-208, 126, 43, 62],
        [-260, 146, 42, 57],
        [-321, 163, 40, 50],
        [-371, 172, 44, 50, -5],
        [-414, 177, 41, 44, -8],
        [-444, 189, 42, 45, -5],
        [-475, 198, 39, 43],
        [-502, 203, 44, 45],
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
        [-687, 252, 17, 32, 39],
        [-715, 255, 14, 29, 44],
        [-729, 254, 11, 27, 44],
        [-735, 254, 3, 14, 44],
      ]),
    );
    for (let f = 0; f < 4; f++) {
      const z = 65 - 14 * f;
      const y = -779 + [7, 0, 4, 17][f];
      const r = 6.5 - f * 0.35;
      const x = 253 + f * 2;
      line(
        skin,
        [
          [s * x, -712, z],
          [s * (x + 2), -739, z],
          [s * (x - 2), y + 17, z - f],
          [s * (x - 9), y, z - 2 * f],
        ],
        r,
      );
      oval(skin, s * (x - 9), y, z - 2 * f, r, r, r);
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
        [-509, 63, 47, 72],
        [-566, 69, 70, 93, -3],
        [-639, 76, 77, 93, -6],
        [-749, 78, 75, 90],
        [-927, 78, 72, 83, 5],
        [-1101, 80, 74, 80, 8],
        [-1240, 80, 76, 78, 0],
        [-1412, 81, 75, 79],
        [-1433, 81, 75, 79],
        [-1436, 81, 71, 75],
      ]),
      { fold: 0.02 },
    );
    line(
      belt,
      [
        [s * 126, -527, 42],
        [s * 148, -630, 1],
        [s * 151, -855, 0],
        [s * 152, -1100, 0],
        [s * 155, -1433, 0],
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
