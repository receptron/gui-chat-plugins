// Rasterize scaled local attributes in UV space. Preserve continuous charts
// whenever possible. A repeated UV (e.g. six cube sides) needs fresh islands.
import * as T from "three";
import { srgb } from "./materialImage";
import { evaluateShade } from "../shapescript/shadeCpu";

function islands(source: T.BufferGeometry, size: number) {
  const count = source.index?.count ?? source.getAttribute("position").count;
  const cols = Math.ceil(Math.sqrt(count / 3));
  const cell = Math.floor(size / cols);
  if (cell < 8 || count > 600000)
    throw Error(
      "Overlapping or missing UVs need a larger --texture or fewer triangles",
    );
  const g = source.index ? source.toNonIndexed() : source.clone();
  const uv = new T.BufferAttribute(new Float32Array(count * 2), 2);
  for (let i = 0; i < count; i += 3) {
    const x = ((i / 3) % cols) * cell,
      y = Math.floor(i / 3 / cols) * cell;
    uv.setXY(i, (x + 2) / size, (y + 2) / size);
    uv.setXY(i + 1, (x + cell - 2) / size, (y + 2) / size);
    uv.setXY(i + 2, (x + 2) / size, (y + cell - 2) / size);
  }
  g.setAttribute("uv", uv);
  return g;
}

export function bakeTexture(
  source: T.BufferGeometry,
  size: number,
  scale: T.Vector3,
  shader: string,
  base: number[],
  params: readonly number[],
) {
  const rgba = new Uint8Array(size * size * 4);
  const covered = new Uint8Array(size * size);
  const pos = new T.Vector3(),
    normal = new T.Vector3();
  function draw(g: T.BufferGeometry) {
    const p = g.getAttribute("position"),
      n = g.getAttribute("normal"),
      uv = g.getAttribute("uv");
    const count = g.index?.count ?? p.count;
    if (!uv || uv.count !== p.count || count > 600000) return false;
    let budget = 10 * size * size + count;
    const read = (i: number) => g.index?.getX(i) ?? i;
    for (let i = 0; i < count; i += 3) {
      const a = read(i),
        b = read(i + 1),
        c = read(i + 2);
      const x = uv.getX(a) * size,
        y = uv.getY(a) * size;
      const bx = uv.getX(b) * size,
        by = uv.getY(b) * size,
        cx = uv.getX(c) * size,
        cy = uv.getY(c) * size;
      const x0 = Math.min(x, bx, cx),
        x1 = Math.max(x, bx, cx),
        y0 = Math.min(y, by, cy),
        y1 = Math.max(y, by, cy);
      const det = (bx - x) * (cy - y) - (by - y) * (cx - x);
      if (!(
        x0 >= 0 &&
        y0 >= 0 &&
        x1 <= size &&
        y1 <= size &&
        Math.abs(det) > 1e-12
      ))
        return false;
      const left = Math.ceil(x0 - 0.5),
        right = Math.floor(x1 - 0.5),
        top = Math.ceil(y0 - 0.5),
        bottom = Math.floor(y1 - 0.5);
      budget -= (right - left + 1) * (bottom - top + 1);
      if (budget < 0) return false;
      for (let row = top; row <= bottom; row++)
        for (let col = left; col <= right; col++) {
          const dx = col + 0.5 - x,
            dy = row + 0.5 - y;
          const v = (dx * (cy - y) - dy * (cx - x)) / det,
            w = ((bx - x) * dy - (by - y) * dx) / det,
            u = 1 - v - w;
          const min = Math.min(u, v, w);
          if (min < -1e-7) continue;
          const k = row * size + col;
          if (covered[k]) {
            if (min > 1e-7 && covered[k] === 2) return false;
            continue;
          }
          covered[k] = min > 1e-7 ? 2 : 1;
          for (let j = 0; j < 3; j++) {
            pos.setComponent(
              j,
              u * p.getComponent(a, j) +
                v * p.getComponent(b, j) +
                w * p.getComponent(c, j),
            );
            normal.setComponent(
              j,
              u * n.getComponent(a, j) +
                v * n.getComponent(b, j) +
                w * n.getComponent(c, j),
            );
          }
          pos.multiply(scale);
          normal.divide(scale).normalize();
          if (!normal.lengthSq()) throw Error("Missing interpolated normal");
          const { color } = evaluateShade(
            shader,
            pos.toArray(),
            normal.toArray(),
            base,
            params,
            0,
          );
          for (let j = 0; j < 3; j++)
            rgba[k * 4 + j] = Math.round(srgb(Number(color[j])));
          rgba[k * 4 + 3] = 255;
        }
    }
    return covered.some(Boolean);
  }
  const repacked = !draw(source);
  const geometry = repacked ? islands(source, size) : source.clone();
  if (repacked) {
    covered.fill(0);
    rgba.fill(0);
    if (!draw(geometry)) throw Error("Cannot rasterize triangle islands");
  }
  // Spread edge colours two texels beyond each island for linear filtering.
  for (let pass = 0; pass < 2; pass++) {
    const previous = covered.slice();
    for (let i = 0; i < covered.length; i++) {
      if (previous[i]) continue;
      const x = i % size;
      const near =
        x && previous[i - 1]
          ? i - 1
          : x < size - 1 && previous[i + 1]
            ? i + 1
            : previous[i - size]
              ? i - size
              : previous[i + size]
                ? i + size
                : -1;
      if (near < 0) continue;
      rgba.copyWithin(4 * i, 4 * near, 4 * near + 4);
      covered[i] = 1;
    }
  }
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  const map = new T.DataTexture(rgba, size, size);
  map.colorSpace = T.SRGBColorSpace;
  map.flipY = false;
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return { geometry, map, repacked };
}
