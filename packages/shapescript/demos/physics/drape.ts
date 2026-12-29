// Position-based dynamics. The keyed sphere in drape.shape follows the same path.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function centre(t: number) {
  const x = Math.min(3, t) * 1.5 - 2.25;
  return [x, 0.92, -0.62 + 0.64 * Math.max(0, 1 - Math.abs(x) / 1.5)] as const;
}

export function drape() {
  const width = 37,
    height = 25,
    pitch = 0.08,
    fps = 30,
    steps = 3;
  const points = Array.from({ length: width * height }, (_, i) => ({
    x: ((i % width) - 18) * 0.073,
    y: 2.26 - Math.floor(i / width) * pitch,
    z: 0.055 * Math.sin(((i % width) * Math.PI) / 5),
    vx: 0,
    vy: 0,
    vz: 0,
  }));
  const triangles: number[] = [];
  type Point = (typeof points)[number];
  const links: { a: Point; b: Point; rest: number; wa: number; wb: number }[] =
    [];
  const point = (i: number) => {
    const v = points[i];
    if (!v) throw Error("Invalid link");
    return v;
  };
  for (let i = width; i < points.length; i++) {
    const u = i % width;
    const link = (j: number, rest: number, k: number) => {
      const wb = j < width ? 0 : k / 2;
      links.push({ a: point(i), b: point(j), rest, wa: k - wb, wb });
    };
    if (u) {
      triangles.push(i - width - 1, i - 1, i - width, i - width, i - 1, i);
      link(i - 1, pitch, 1);
      link(i - width - 1, pitch * Math.SQRT2, 0.45);
    }
    if (u < width - 1) link(i - width + 1, pitch * Math.SQRT2, 0.45);
    link(i - width, pitch, 1);
    if (u > 1) link(i - 2, 2 * pitch, 0.16);
    if (i >= 2 * width) link(i - 2 * width, 2 * pitch, 0.16);
  }
  const free = points.slice(width);
  const previous = free.map((v) => ({ ...v }));
  const gravity = 9.81 / (fps * steps) ** 2;
  const reverse = [...links].reverse();
  function advance(t: number) {
    const [x, y, z] = centre(t);
    free.forEach((v, i) => {
      const p = previous[i];
      if (!p) return;
      p.x = v.x;
      p.y = v.y;
      p.z = v.z;
      v.x += 0.986 * v.vx;
      v.y += 0.986 * v.vy - gravity;
      v.z += 0.986 * v.vz;
    });
    for (let k = 0; k < 6; k++) {
      for (const { a, b, wa, wb, rest } of k % 2 ? links : reverse) {
        const dx = a.x - b.x,
          dy = a.y - b.y,
          dz = a.z - b.z;
        const e = 1 - rest / Math.sqrt(dx * dx + dy * dy + dz * dz);
        a.x -= wa * e * dx;
        a.y -= wa * e * dy;
        a.z -= wa * e * dz;
        b.x += wb * e * dx;
        b.y += wb * e * dy;
        b.z += wb * e * dz;
      }
      // Leave 12 mm for chords of the surface and interpolation between frames.
      for (const v of free) {
        const dx = v.x - x,
          dy = v.y - y,
          dz = v.z - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= 0.432 ** 2) continue;
        const s = 0.432 / Math.sqrt(d2);
        v.x = x + s * dx;
        v.y = y + s * dy;
        v.z = z + s * dz;
      }
    }
    free.forEach((v, i) => {
      const p = previous[i];
      if (!p) return;
      v.vx = v.x - p.x;
      v.vy = v.y - p.y;
      v.vz = v.z - p.z;
    });
  }
  const frames = [];
  for (let frame = -fps; frame <= 4 * fps; frame++) {
    for (let j = 1; j <= steps; j++) advance((frame - 1 + j / steps) / fps);
    if (frame >= 0)
      frames.push({
        time: frame / fps,
        positions: points.flatMap((v) =>
          [v.x, v.y, v.z].map((n) => Math.round(n * 1e5) / 1e5),
        ),
      });
  }
  return {
    version: 1,
    name: "Drape",
    indices: triangles,
    frames,
    color: [0.03, 0.34, 0.39],
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const output = process.argv[2];
  if (!output || process.argv.length !== 3)
    throw Error("Use tsx drape.ts NEW.json");
  writeFileSync(output, JSON.stringify(drape()), { flag: "wx" });
}
