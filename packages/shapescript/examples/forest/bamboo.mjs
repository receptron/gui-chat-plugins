// Moso bamboo: culm with swollen nodes, diverging branchlets and folded leaves.
// Returns a standalone block of ShapeScript geometry in metres.
export function bamboo(seed = 42, lite = false) {
  let state = seed >>> 0;
  const r = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const { sin, cos, PI } = Math,
    tau = 2 * PI,
    groups = {};
  const offset = (p, a, d, y) => [
    p[0] + cos(a) * d,
    p[1] + y,
    p[2] + sin(a) * d,
  ];
  const add = (p, q) => p.map((v, i) => v + q[i]);
  const sub = (p, q) => p.map((v, i) => v - q[i]);
  const cross = ([x, y, z], [a, b, c]) => [
    y * c - z * b,
    z * a - x * c,
    x * b - y * a,
  ];
  const unit = (p) => p.map((v) => v / Math.hypot(...p));
  const scaled = (p, t) => p.map((v) => v * t);
  function vertex(color, p) {
    const g = (groups[color] ??= { v: [], f: [] });
    return g.v.push(p.map((t) => +t.toFixed(5)).join(" ") + " 0 0") - 1;
  }
  function face(c, ...ids) {
    for (let j = 2; j < ids.length; j++)
      groups[c].f.push([ids[0], ids[j - 1], ids[j]].join(" "));
  }
  function stem(c, path, sides) {
    let prev;
    path.forEach(([p, rad], i) => {
      const axis = unit(
        sub(
          path[Math.min(i + 1, path.length - 1)][0],
          path[Math.max(0, i - 1)][0],
        ),
      );
      const x = unit(cross(axis, [0, 0, 1])),
        z = cross(axis, x);
      const ring = Array.from({ length: sides }, (_, j) => {
        const a = (tau * j) / sides;
        return vertex(
          c,
          add(p, add(scaled(x, rad * cos(a)), scaled(z, rad * sin(a)))),
        );
      });
      if (prev)
        for (let j = 0; j < sides; j++) {
          const k = (j + 1) % sides;
          face(c, prev[j], prev[k], ring[k], ring[j]);
        }
      prev = ring;
    });
  }
  const bend = 2.65 + r() * 0.7,
    curve = (t) => [0.2 * t + bend * t ** 5, 9 * t, 0.28 * sin(3 * t) * t];
  const radius = (t) => 0.115 * (1 - 0.95 * t ** 1.75);
  const olive = "#828c43",
    sand = "#d9c699",
    dark = "#53562e",
    bark = "#656e35";
  const count = 18;
  const nodes = Array.from(
    { length: count + 1 },
    (_, j) => j / count - 0.027 * sin((tau * j) / count),
  );
  let rings = [];
  for (let j = 0; j <= count; j++) {
    const t = nodes[j],
      d = radius(t);
    if (!lite || j % 2 === 0) rings.push([curve(t), d]);
    if (!lite && j > 0 && j < count) {
      const h = Math.min(0.0035, d * 0.05);
      stem(
        sand,
        [
          [curve(t - h), d * 0.996],
          [curve(t - h * 0.45), d * 1.095],
          [curve(t + h * 0.5), d * 1.06],
          [curve(t + h), d * 0.985],
        ],
        12,
      );
      stem(
        dark,
        [
          [curve(t - h * 1.3), d * 1.02],
          [curve(t - h * 0.65), d * 1.035],
        ],
        12,
      );
    }
  }
  stem(olive, rings, lite ? 6 : 12);
  if (lite)
    for (const t of nodes.slice(1, 16))
      stem(
        sand,
        [
          [curve(t - 0.003), radius(t) * 1.08],
          [curve(t + 0.001), radius(t) * 1.06],
        ],
        6,
      );
  const greens = [
    "#476021",
    "#69822c",
    "#9aa733",
    "#73862a",
    "#364c18",
    "#8b9c31",
  ];
  function leaf(p, a, len, dy, c) {
    const w = len * (lite ? 0.125 : 0.062 + r() * 0.026);
    const at = (t, s = 0) =>
      offset(
        offset(
          p,
          a,
          len * t,
          dy * t + len * 0.87 * t * (1 - t) - Math.abs(s) * w * 0.44,
        ),
        a + 1.57,
        w * s,
        0,
      );
    const pts = lite
      ? [p, at(0.38, 1), at(1), at(0.38, -1)]
      : [
          p,
          at(0.38, 1),
          at(0.38),
          at(0.38, -1),
          at(0.74, 0.54),
          at(0.74),
          at(0.74, -0.54),
          at(1),
        ];
    for (let side = 0; side < 2; side++) {
      const v = pts.map((q) => vertex(c, q));
      const f = (...idx) =>
        face(c, ...(side ? idx.reverse() : idx).map((i) => v[i]));
      if (lite) f(0, 1, 2, 3);
      else {
        f(0, 1, 2);
        f(0, 2, 3);
        f(1, 4, 5, 2);
        f(2, 5, 6, 3);
        f(4, 7, 5);
        f(5, 7, 6);
      }
    }
  }
  for (let i = 0; i < 10; i++) {
    const t = nodes[i + 8],
      root = curve(t);
    const a = (i === 9 ? 0 : i * 2.41 + 2.93) + (r() - 0.5) * 0.65;
    const L = (1.25 + 0.69 * r()) * (i === 9 ? 0.58 : 1),
      rise = Math.min(0.39 + r() * 0.68, 9 - root[1] - 0.13);
    const at = (u) => offset(root, a, L * u, rise * u + 0.96 * u * (1 - u));
    const many = lite ? (i === 9 ? 2 : 5) : 8;
    stem(
      bark,
      Array.from({ length: lite ? 3 : 6 }, (_, k) => {
        const u = k / (lite ? 2 : 5);
        return [at(u), (0.016 - 0.013 * u) * (lite ? 1.4 : 1)];
      }),
      lite ? 3 : 5,
    );
    for (let k = 0; k < many; k++) {
      const u = 0.23 + (0.71 * k) / Math.max(1, many - 1);
      const b = a + (k % 2 ? 1 : -1) * (0.54 + r() * 0.8),
        start = at(u),
        branchL = 0.34 + r() * 0.29;
      const up = Math.min(0.07 + r() * 0.37, 9 - start[1] - 0.08);
      const twig = (v) =>
        offset(start, b, branchL * v, up * v + 0.47 * v * (1 - v));
      stem(
        bark,
        lite
          ? [
              [start, 0.01],
              [twig(1), 0.005],
            ]
          : [
              [start, 0.006],
              [twig(0.5), 0.004],
              [twig(1), 0.0015],
            ],
        3,
      );
      for (let l = 0; l < (lite ? 3 : 6); l++) {
        const f = (l + 1) / (lite ? 3 : 6),
          p = lite ? offset(start, b, branchL * f, up * f) : twig(f);
        leaf(
          p,
          b + (l % 2 ? 1 : -1) * (0.24 + r() * 0.97),
          (0.24 + r() * 0.26) * (lite ? 1.26 : 1.14),
          -0.02 - r() * 0.42,
          greens[Math.floor(r() * greens.length)],
        );
      }
    }
  }
  return Object.entries(groups)
    .map(
      ([c, g]) =>
        "mesh {\ncolor " +
        c +
        "\nvertices {\n" +
        g.v.join("\n") +
        "\n}\nfaces {\n" +
        g.f.join("\n") +
        "\n}\n}\n",
    )
    .join("");
}
