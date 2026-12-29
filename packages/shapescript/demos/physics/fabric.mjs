// node demos/physics/fabric.mjs fabric.json
// mulmo3d render demos/physics/fabric.shape --vertex-cache fabric.json --time 1 -o silk.png
import { writeFileSync } from "node:fs";

const [, , file, ...extra] = process.argv;
if (!file || extra.length) throw Error("Usage: node fabric.mjs NEW.json");

const cols = 45,
  rows = 25,
  fps = 24,
  substeps = 5;
const dt = 1 / (fps * substeps);
const points = new Float64Array(rows * cols * 3);
const indices = [];
const links = [];
const spacing = 0.081;

for (let i = 0; i < rows * cols; i++) {
  const u = i % cols,
    v = Math.floor(i / cols);
  // Gather the heading along a narrower rail. Keep a little fullness below.
  points[3 * i] = (u - 22) * 0.074;
  points[3 * i + 1] = 2.29 - v * spacing;
  points[3 * i + 2] = 0.062 * Math.sin((u * Math.PI) / 4 + 0.012 * v);
  if (u && v) {
    const a = i - cols - 1,
      b = i - cols,
      c = i - 1;
    indices.push(a, c, b, b, c, i);
  }
  const link = (other, rest, strength) => {
    const w = other < cols ? 0 : 0.5;
    links.push({
      a: 3 * i,
      b: 3 * other,
      rest,
      wa: strength * (1 - w),
      wb: strength * w,
    });
  };
  if (!v) continue;
  if (u) link(i - 1, spacing, 1);
  link(i - cols, spacing, 1);
  if (u) link(i - cols - 1, spacing * Math.SQRT2, 0.48);
  if (u + 1 < cols) link(i - cols + 1, spacing * Math.SQRT2, 0.48);
  if (u >= 2) link(i - 2, spacing * 2, 0.14);
  if (v >= 2) link(i - cols * 2, spacing * 2, 0.15);
}

const prev = points.slice();
function advance(t) {
  // Verlet prediction. A pair of gusts travels from left to right.
  for (let i = 3 * cols; i < points.length; i += 3) {
    const x = points[i],
      y = points[i + 1];
    const phase = 3.3 * t - 1.9 * x + 0.6 * y;
    const gust = 0.5 + 0.5 * Math.cos(phase * 0.6);
    const pressure =
      2.5 + 6.5 * Math.sin(phase) * gust + 2.2 * Math.cos(phase * 1.6 - 3 * y);
    for (let j = i; j < i + 3; j++) {
      const p = points[j];
      points[j] += (p - prev[j]) * 0.989;
      prev[j] = p;
    }
    points[i] += dt * dt * (1.2 + gust * 1.9);
    points[i + 1] -= dt * dt * 9.81;
    points[i + 2] += dt * dt * pressure;
  }
  // Project stretch, shear and bending constraints. Alternate sweep direction
  // so the weave has no preferred drift. The pinned row has zero inverse mass.
  for (let sweep = 0; sweep < 6; sweep++) {
    for (let k = 0; k < links.length; k++) {
      const { a, b, rest, wa, wb } =
        links[sweep % 2 ? k : links.length - 1 - k];
      const dx = points[a] - points[b],
        dy = points[a + 1] - points[b + 1],
        dz = points[a + 2] - points[b + 2];
      const error = 1 - rest / Math.sqrt(dx * dx + dy * dy + dz * dz);
      for (let j = 0; j < 3; j++) {
        const delta = error * (points[a + j] - points[b + j]);
        points[a + j] -= delta * wa;
        points[b + j] += delta * wb;
      }
    }
  }
}
const frames = [];
for (let frame = -fps; frame <= 4 * fps; frame++) {
  for (let step = 0; step < substeps; step++) advance(frame / fps + step * dt);
  if (frame >= 0)
    frames.push({
      time: frame / fps,
      positions: Array.from(points, (x) => Math.round(x * 1e5) / 1e5),
    });
}
writeFileSync(
  file,
  JSON.stringify({
    version: 1,
    name: "Sirocco",
    color: [0.79, 0.195, 0.086],
    indices,
    frames,
  }),
  { flag: "wx" },
);
