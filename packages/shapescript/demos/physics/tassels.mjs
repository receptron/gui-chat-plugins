// node demos/physics/tassels.mjs tassels.json
// mulmo3d render demos/physics/tassels.shape --vertex-cache tassels.json -o tassels.html
import { writeFileSync } from "node:fs";
const [, , file, ...extra] = process.argv;
if (!file || extra.length) throw Error("Usage: node tassels.mjs NEW.json");
const fps = 24,
  substeps = 6,
  dt = 1 / (fps * substeps),
  segments = 10;
const { cos, sin, hypot, PI } = Math;
const strands = [],
  indices = [],
  frames = [];
// Keep this path in sync with the sliding rail in tassels.shape.
function pin(root, t) {
  return [
    root[0] + 0.21 * sin((2 * PI * t) / 2.5),
    root[1] + 0.055 * sin((2 * PI * t) / 1.25),
    root[2],
  ];
}
for (const side of [-1, 0, 1]) {
  for (let i = 0; i < 18; i++) {
    const angle = i * 2.4,
      radius = 0.102 * Math.sqrt((i + 0.5) / 18);
    const root = [
      1.28 * side + radius * cos(angle),
      2.04 + 0.24 * Math.abs(side),
      radius * sin(angle),
    ];
    const length =
      (1.61 - 0.36 * Math.abs(side) + 0.045 * sin(31 * i)) / segments;
    const start = pin(root, -2);
    const nodes = Array.from({ length: segments + 1 }, (_, j) => [
      start[0],
      start[1] - j * length,
      start[2],
    ]);
    const base = strands.length * (segments + 1) * 2;
    for (let j = 0; j < segments; j++) {
      const k = base + j * 2;
      indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    strands.push({
      root,
      nodes,
      prev: nodes.map((p) => p.slice()),
      length,
      angle,
    });
  }
}
// Independent inextensible cords. Warm up for two seconds before recording.
// Lateral gusts pass through the three bouquets at different times.
function advance({ root, nodes, prev, length, angle }, t) {
  nodes[0] = pin(root, t);
  for (let j = 1; j <= segments; j++) {
    const p = nodes[j],
      old = prev[j],
      phase = 4.4 * t - 1.24 * p[0] - 0.54 * p[1];
    for (let k = 0; k < 3; k++) {
      const d = p[k] - old[k];
      old[k] = p[k];
      p[k] += 0.983 * d;
    }
    const gust = 1.92 * sin(phase) + 1.15 * cos(2.9 * t + 0.5 * p[0]);
    p[0] += dt * dt * (gust + 0.69 * sin(phase + angle));
    p[1] -= dt * dt * 9.81;
    p[2] += dt * dt * (0.68 * sin(angle + 2.8 * t) + 0.48 * cos(phase));
  }
  for (let pass = 0; pass < 8; pass++) {
    for (let j = 1; j <= segments; j++) {
      const a = nodes[j - 1],
        b = nodes[j],
        w = j === 1 ? 0 : 0.5;
      const error = 1 - length / hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      for (let k = 0; k < 3; k++) {
        const correction = error * (b[k] - a[k]);
        a[k] += w * correction;
        b[k] -= (1 - w) * correction;
      }
    }
  }
}
for (let step = -2 * fps * substeps + 1; step <= 5 * fps * substeps; step++) {
  const time = step / (fps * substeps);
  for (const strand of strands) advance(strand, time);
  if (step < 0 || step % substeps) continue;
  const positions = [];
  for (const { nodes, angle } of strands) {
    for (const [j, [x, y, z]] of nodes.entries()) {
      const twist = 0.91 * sin(angle + j * 0.32),
        half = 0.026 - (0.007 * j) / segments;
      for (const s of [-half, half])
        positions.push(x + s * cos(twist), y, z + s * sin(twist));
    }
  }
  frames.push({
    time,
    positions: positions.map((v) => Math.round(v * 1e5) / 1e5),
  });
}
writeFileSync(
  file,
  JSON.stringify({
    version: 1,
    name: "Vermilion",
    color: [0.81, 0.039, 0.012],
    indices,
    frames,
  }),
  { flag: "wx" },
);
