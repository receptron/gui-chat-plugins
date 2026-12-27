export const cedar = (seed = 42, lite = false, liteTwigs = 9) => {
  const rnd = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
    num = (x) => Math.round(x * 1000) / 1000,
    xyz = (p) => p.map(num).join(" "),
    V = (r, y, a) => [r * Math.cos(a), y, r * Math.sin(a)],
    add = (a, b) => a.map((x, i) => x + b[i]),
    mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
  let out = "group {\nroughness .92\n";
  const tube = (pts, rs, sides, color) => {
    out +=
      "tube {\ncolor " +
      color +
      "\nsides " +
      sides +
      "\n" +
      pts
        .map((v, i) => "point " + xyz(v) + " radius " + num(rs[i]) + "\n")
        .join("") +
      "}\n";
  };
  // Group the two faces of each spray by pigment. Shared positions keep
  // the indexed text small enough for a standalone material part.
  const groups = new Map();
  const face = (color, ...points) => {
    if (!groups.has(color))
      groups.set(color, { vertices: new Map(), faces: [] });
    const { vertices, faces } = groups.get(color);
    const [a, b, c] = points.map((p) => {
      const key = xyz(p);
      if (!vertices.has(key)) vertices.set(key, vertices.size);
      return vertices.get(key);
    });
    faces.push([a, b, c], [a, c, b]);
  };
  const trunk = lite
    ? [0, 0.5, 8, 14]
    : [0, 0.25, 0.75, 2, 5, 7, 9, 11, 13, 14];
  const radius = (y) =>
    0.328 * (1 - y / 14) ** 0.68 + 0.23 * Math.exp(-4 * y) + 0.006;
  tube(
    trunk.map((y) => [0, y, 0]),
    trunk.map(radius),
    lite ? 7 : 22,
    "#73422b",
  );
  if (!lite) {
    for (let j = 0; j < 62; j++) {
      let a = j * 2.4,
        h = j % 3 === 0 ? rnd() * 1.3 : 3 + 6 * rnd(),
        w = 0.006 + rnd() * 0.033;
      let y = [0, 0.18 * h, 0.55 * h, h];
      tube(
        y.map((s, i) =>
          V(radius(s) - 0.006 + (i ? 0 : 0.31 * rnd()), s, a + 0.046 * rnd()),
        ),
        [w * 2.7, w, w * 0.72, 0.002],
        4,
        ["#572f1f", "#915937", "#663321", "#ac7953"][j % 4],
      );
    }
  }
  const N = lite ? 39 : 51;
  let az = rnd() * 6.28;
  for (let j = 0; j < N; j++) {
    let t = (j + rnd() * 0.6) / N,
      a = az + 2.39996 * j + rnd() * 0.59,
      y = 5.38 + t * 8.4,
      d =
        (0.89 + rnd() * 0.25) *
        (j < 3 ? 0.72 : 1) *
        (0.95 - t * 0.84) ** 0.78 *
        2.88,
      up = t * 0.8 - 0.34 + 0.25 * rnd(),
      base = [0, y, 0],
      mid = V(0.57 * d, y + 0.45 * d * up - 0.1, a),
      end = V(d, y + up * d + 0.1, a + 0.12 * rnd() - 0.06);
    if (lite) face("#6a4529", base, end, [0, y + 0.13, 0]);
    else
      tube([base, mid, end], [0.023 + d * 0.017, 0.025, 0.006], 5, "#69452b");
    const M = lite ? liteTwigs : 15;
    for (let k = 0; k < M; k++) {
      let u = 0.18 + (0.8 * (k + rnd())) / M,
        o =
          u < 0.57
            ? mix(base, mid, u / 0.57)
            : mix(mid, end, (u - 0.57) / 0.43),
        angle = a + ((k % 2) * 2 - 1) * (0.45 + 0.94 * (1 - u)),
        len =
          (lite ? 1.58 : 1.32) *
          (0.35 + 0.49 * rnd()) *
          (1.1 - 0.57 * t - 0.29 * t ** 6),
        f = add(o, V(len, 0.08 + (0.5 * t - 0.15) * len, angle)),
        W = len * (lite ? 0.31 : 0.24);
      let shade = rnd(),
        pal =
          t > 0.72 || shade > 0.77
            ? ["#3d6028", "#587633", "#749142", "#435f22"]
            : shade < 0.35
              ? ["#153520", "#223e1b", "#264516", "#1b3516"]
              : ["#365820", "#28501d", "#405d2a", "#315025"];
      let L = add(mix(o, f, 0.48), V(W, -0.055, angle + 1.57)),
        R = add(mix(o, f, 0.48), V(-W, -0.018, angle + 1.57));
      face(pal[0], o, L, f);
      face(pal[1], o, R, f);
      face(pal[2], o, add(mix(o, f, 0.68), V(0.03, W, angle)), f);
      for (let m = 0; m < (lite ? 3 : 6); m++) {
        let side = m % 2 ? 1 : -1,
          v = 0.12 + (lite ? 0.26 : 0.13) * m,
          p = mix(o, f, v),
          q = add(
            p,
            V(
              0.68 * len * (0.6 + 0.55 * rnd()),
              (-0.56 + rnd() * 0.84) * len,
              angle + side * 1.05,
            ),
          );
        face(pal[m % 4], p, mix(o, f, v + (lite ? 0.29 : 0.14)), q);
        if (!lite)
          for (let j = 0; j < 5; j++) {
            let v2 = 0.09 + 0.163 * j,
              l = len * (0.14 + 0.18 * rnd());
            face(
              pal[(m + j) % 4],
              mix(p, q, v2),
              mix(p, q, v2 + 0.21),
              add(
                mix(p, q, v2 + 0.23),
                V(
                  l,
                  -l * (0.4 + rnd()),
                  angle + side * 1.05 + (j % 2 ? 1 : -1) * 0.94,
                ),
              ),
            );
          }
      }
    }
  }
  for (const [color, { vertices, faces }] of groups) {
    out += `mesh {
color ${color}
vertices {
${[...vertices.keys()].map((v) => v + " 0 0").join("\n")}
}
faces {
${faces.map((row) => row.join(" ")).join("\n")}
}
}
`;
  }
  return out + "}\n";
};
