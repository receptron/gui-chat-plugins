// The surfaces an `anime` rig is made of (`anime.ts`): rings swept along a
// line and joined into one smooth skin, stacks of rings up a body, and flat
// drawings laid on a curved face. Each is one indexed geometry whose
// neighbouring faces share their vertices, so its normals are smooth and an
// ink line round it (`display/outline.ts`) has no gap. Plain numbers in,
// geometry out: nothing here reads a script or touches the DOM.

import * as THREE from "three";
import { at } from "./at";

export type V3 = [number, number, number];
export type V2 = [number, number];
export type RGB = readonly [number, number, number];

export const TAU = Math.PI * 2;
export const clamp = (x: number, lo = 0, hi = 1): number =>
  Math.min(hi, Math.max(lo, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (x: number): number => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
/** 0 below `a`, 1 above `b`, smooth between. */
export const ramp = (x: number, a: number, b: number): number =>
  smooth((x - a) / (b - a));

/** A table of `[x, y]` read smoothly between its points (Catmull-Rom,
 *  clamped at its ends). */
export function curve(table: readonly V2[]): (x: number) => number {
  return (x) => {
    const n = table.length;
    const first = at(table, 0);
    const last = at(table, n - 1);
    if (x <= first[0]) return first[1];
    if (x >= last[0]) return last[1];
    let i = 0;
    while (x > at(table, i + 1)[0]) i++;
    const [x1, y1] = at(table, i);
    const [x2, y2] = at(table, i + 1);
    const y0 = (table[i - 1] ?? at(table, i))[1];
    const y3 = (table[i + 2] ?? at(table, i + 1))[1];
    const t = (x - x1) / (x2 - x1);
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      0.5 *
      (2 * y1 +
        (-y0 + y2) * t +
        (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 +
        (-y0 + 3 * y1 - 3 * y2 + y3) * t3)
    );
  };
}

/** A superellipse point at `angle` from +x towards +z: `front` and `back`
 *  are its reach along ±x, `side` along ±z, and `n` how square it is (2 an
 *  ellipse). */
export function oval(
  angle: number,
  front: number,
  back: number,
  side: number,
  n = 2,
  nBack = n,
): V2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const e = c >= 0 ? n : nBack;
  return [
    (c >= 0 ? front : back) * Math.sign(c) * Math.abs(c) ** (2 / e),
    side * Math.sign(s) * Math.abs(s) ** (2 / e),
  ];
}

/** A smooth surface of `rows` rings of `cols` points (`at(row, col)`),
 *  closed round each ring, with each end closed at a point (`start`,
 *  `end`) or left open. `color(row, col)` gives vertex colours. */
export function rings(
  rows: number,
  cols: number,
  at: (row: number, col: number) => V3,
  options: {
    start?: V3 | undefined;
    end?: V3 | undefined;
    open?: boolean;
    color?: (row: number, col: number) => RGB;
    flip?: boolean;
    /** Turned to face outward, as a closed one is. */
    solid?: boolean;
  } = {},
): THREE.BufferGeometry {
  const position: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const ring = options.open ? cols : cols;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      position.push(...at(r, c));
      if (options.color) colors.push(...options.color(r, c));
    }
  const wrap = options.open ? cols - 1 : cols;
  const face = (a: number, b: number, c: number): void => {
    if (options.flip) index.push(a, c, b);
    else index.push(a, b, c);
  };
  for (let r = 0; r + 1 < rows; r++)
    for (let c = 0; c < wrap; c++) {
      const c2 = (c + 1) % ring;
      const a = r * cols + c;
      const b = r * cols + c2;
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + c2;
      face(a, d, b);
      face(b, d, e);
    }
  const pole = (place: V3, row: number, first: boolean): void => {
    const at = position.length / 3;
    position.push(...place);
    if (options.color) colors.push(...options.color(row, 0));
    for (let c = 0; c < wrap; c++) {
      const c2 = (c + 1) % ring;
      if (first) face(at, row * cols + c, row * cols + c2);
      else face(at, row * cols + c2, row * cols + c);
    }
  };
  if (options.start) pole(options.start, 0, true);
  if (options.end) pole(options.end, rows - 1, false);
  // Faces outward: a closed (or nearly closed) surface encloses a positive
  // volume.
  if (options.start || options.end || options.solid) {
    let volume = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [
        (index[i] as number) * 3,
        (index[i + 1] as number) * 3,
        (index[i + 2] as number) * 3,
      ];
      const p = (k: number): number => position[k] as number;
      const [ax, ay, az] = [p(a), p(a + 1), p(a + 2)];
      const [bx, by, bz] = [p(b), p(b + 1), p(b + 2)];
      const [cx, cy, cz] = [p(c), p(c + 1), p(c + 2)];
      volume +=
        ax * (by * cz - bz * cy) -
        ay * (bx * cz - bz * cx) +
        az * (bx * cy - by * cx);
    }
    if (volume < 0)
      for (let i = 0; i < index.length; i += 3) {
        const keep = index[i + 1] as number;
        index[i + 1] = index[i + 2] as number;
        index[i + 2] = keep;
      }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  if (options.color)
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

const v = (p: V3): THREE.Vector3 => new THREE.Vector3(...p);

/** Points along a smooth line through `points` (Catmull-Rom), `count` of
 *  them evenly by its length. */
export function along(points: readonly V3[], count: number): THREE.Vector3[] {
  if (points.length < 2) return [v(points[0] ?? [0, 0, 0])];
  const line = new THREE.CatmullRomCurve3(points.map(v), false, "centripetal");
  return line.getSpacedPoints(count - 1);
}

/** Frames along a line that turn as little as they can (parallel
 *  transport), starting with `up` square to the line. */
export function frames(
  line: readonly THREE.Vector3[],
  up: V3,
): {
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  binormal: THREE.Vector3;
}[] {
  const out: {
    tangent: THREE.Vector3;
    normal: THREE.Vector3;
    binormal: THREE.Vector3;
  }[] = [];
  let normal = v(up);
  for (let i = 0; i < line.length; i++) {
    const a = at(line, Math.max(0, i - 1));
    const b = at(line, Math.min(line.length - 1, i + 1));
    const tangent = b.clone().sub(a).normalize();
    normal = normal
      .clone()
      .sub(tangent.clone().multiplyScalar(normal.dot(tangent)));
    if (normal.lengthSq() < 1e-12)
      normal = new THREE.Vector3(1, 0, 0).cross(tangent);
    normal.normalize();
    out.push({
      tangent,
      normal,
      binormal: tangent.clone().cross(normal).normalize(),
    });
  }
  return out;
}

/** A tube along `points`: at a share `t` of its length and an angle round
 *  it (0 towards `up`), the distance from its middle is `radius(t, angle)`.
 *  Its ends close, rounded by `round` of the end's radius. */
export function sweep(
  points: readonly V3[],
  radius: (t: number, angle: number) => number,
  options: {
    up?: V3;
    rows?: number;
    cols?: number;
    round?: [number, number];
    color?: (t: number, angle: number) => RGB;
    /** Moves a ring's middle (in its frame: along normal, binormal). */
    shift?: (t: number) => V2;
  } = {},
): THREE.BufferGeometry {
  const rows = options.rows ?? 24;
  const cols = options.cols ?? 16;
  const line = along(points, rows);
  const frame = frames(line, options.up ?? [1, 0, 0]);
  const [roundStart, roundEnd] = options.round ?? [0, 0];
  const placeAt = (r: number, angle: number, scale = 1): V3 => {
    const t = r / (rows - 1);
    const { normal, binormal } = at(frame, r);
    const [sn, sb] = options.shift?.(t) ?? [0, 0];
    const rr = radius(t, angle) * scale;
    const p = at(line, r)
      .clone()
      .addScaledVector(normal, Math.cos(angle) * rr + sn)
      .addScaledVector(binormal, Math.sin(angle) * rr + sb);
    return [p.x, p.y, p.z];
  };
  const endPlace = (r: number, out: number): V3 => {
    const { tangent } = at(frame, r);
    const [sn, sb] = options.shift?.(r / (rows - 1)) ?? [0, 0];
    const { normal, binormal } = at(frame, r);
    const p = at(line, r)
      .clone()
      .addScaledVector(normal, sn)
      .addScaledVector(binormal, sb)
      .addScaledVector(tangent, out);
    return [p.x, p.y, p.z];
  };
  // Rounded ends: extra rings that close in over `round` of the radius.
  const capRings = 4;
  const startRows = roundStart > 0 ? capRings : 0;
  const endRows = roundEnd > 0 ? capRings : 0;
  const total = startRows + rows + endRows;
  const mean = (r: number): number => {
    let sum = 0;
    for (let c = 0; c < 8; c++) sum += radius(r / (rows - 1), (c / 8) * TAU);
    return sum / 8;
  };
  const point = (row: number, col: number): V3 => {
    const angle = (col / cols) * TAU;
    if (row < startRows) {
      const k = (startRows - row) / (startRows + 0.0001);
      const phi = (k * Math.PI) / 2;
      const p = placeAt(0, angle, Math.cos(phi));
      const out = -Math.sin(phi) * mean(0) * roundStart;
      const { tangent } = at(frame, 0);
      return [
        p[0] + tangent.x * out,
        p[1] + tangent.y * out,
        p[2] + tangent.z * out,
      ];
    }
    if (row >= startRows + rows) {
      const k = (row - startRows - rows + 1) / (endRows + 0.0001);
      const phi = (k * Math.PI) / 2;
      const p = placeAt(rows - 1, angle, Math.cos(phi));
      const out = Math.sin(phi) * mean(rows - 1) * roundEnd;
      const { tangent } = at(frame, rows - 1);
      return [
        p[0] + tangent.x * out,
        p[1] + tangent.y * out,
        p[2] + tangent.z * out,
      ];
    }
    return placeAt(row - startRows, angle);
  };
  const color = options.color;
  return rings(total, cols, point, {
    start: endPlace(0, -mean(0) * roundStart),
    end: endPlace(rows - 1, mean(rows - 1) * roundEnd),
    ...(color
      ? {
          color: (row: number, col: number) =>
            color(clamp((row - startRows) / (rows - 1)), (col / cols) * TAU),
        }
      : {}),
  });
}

/** A flat shape (its outline, in order) as triangles, its points carried
 *  onto a surface by `place(x, y)`, with `color(x, y)` for each point. The
 *  inside is filled in a grid of `step` so a curved surface is followed. */
export function drawing(
  outline: readonly V2[],
  place: (x: number, y: number) => V3,
  options: {
    step?: number;
    color?: (x: number, y: number) => RGB;
    facing?: V3;
  } = {},
): THREE.BufferGeometry {
  const step = options.step ?? 0;
  const points: V2[] = [...outline];
  const contour = outline.map(([x, y]) => new THREE.Vector2(x, y));
  // Points within, so that a wide drawing bends with the face under it.
  if (step > 0) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of outline) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const inside = (x: number, y: number): boolean => {
      let hit = false;
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const [xi, yi] = at(outline, i);
        const [xj, yj] = at(outline, j);
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
          hit = !hit;
      }
      return hit;
    };
    for (let y = y0 + step / 2; y < y1; y += step)
      for (let x = x0 + step / 2; x < x1; x += step)
        if (inside(x, y)) points.push([x, y]);
  }
  const index =
    step > 0
      ? delaunay(points, contour)
      : THREE.ShapeUtils.triangulateShape(contour, []).flat();
  const position: number[] = [];
  const colors: number[] = [];
  for (const [x, y] of points) {
    position.push(...place(x, y));
    if (options.color) colors.push(...options.color(x, y));
  }
  // Facing `facing` (+x, out of a face).
  const facing = options.facing ?? [1, 0, 0];
  let toward = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [
      at(index, i) * 3,
      at(index, i + 1) * 3,
      at(index, i + 2) * 3,
    ];
    const u = [0, 1, 2].map(
      (k) => at(position, b + k) - at(position, a + k),
    ) as V3;
    const w = [0, 1, 2].map(
      (k) => at(position, c + k) - at(position, a + k),
    ) as V3;
    const n: V3 = [
      u[1] * w[2] - u[2] * w[1],
      u[2] * w[0] - u[0] * w[2],
      u[0] * w[1] - u[1] * w[0],
    ];
    toward += n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2];
  }
  if (toward < 0)
    for (let i = 0; i < index.length; i += 3) {
      const keep = at(index, i + 1);
      index[i + 1] = at(index, i + 2);
      index[i + 2] = keep;
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  if (options.color)
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Triangles of points (Bowyer-Watson), kept where their middle is inside
 *  the outline; the first `contour.length` points are the outline's. */
function delaunay(points: readonly V2[], contour: THREE.Vector2[]): number[] {
  const n = points.length;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const d = Math.max(x1 - x0, y1 - y0) * 20;
  const all: V2[] = [
    ...points,
    [x0 - d, y0 - d],
    [x0 + 2 * d, y0 - d],
    [x0 - d, y0 + 2 * d],
  ];
  let tris: [number, number, number, number, number, number][] = [];
  const circ = (
    a: number,
    b: number,
    c: number,
  ): [number, number, number, number, number, number] => {
    const [ax, ay] = at(all, a);
    const [bx, by] = at(all, b);
    const [cx, cy] = at(all, c);
    const dd = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    const ux =
      ((ax * ax + ay * ay) * (by - cy) +
        (bx * bx + by * by) * (cy - ay) +
        (cx * cx + cy * cy) * (ay - by)) /
      dd;
    const uy =
      ((ax * ax + ay * ay) * (cx - bx) +
        (bx * bx + by * by) * (ax - cx) +
        (cx * cx + cy * cy) * (bx - ax)) /
      dd;
    return [a, b, c, ux, uy, (ax - ux) ** 2 + (ay - uy) ** 2];
  };
  tris.push(circ(n, n + 1, n + 2));
  for (let i = 0; i < n; i++) {
    const [px, py] = at(all, i);
    const bad = tris.filter(
      ([, , , ux, uy, r]) => (px - ux) ** 2 + (py - uy) ** 2 < r,
    );
    const edges = new Map<string, [number, number]>();
    for (const [a, b, c] of bad)
      for (const [e0, e1] of [
        [a, b],
        [b, c],
        [c, a],
      ] as const) {
        const key = e0 < e1 ? `${e0},${e1}` : `${e1},${e0}`;
        if (edges.has(key)) edges.delete(key);
        else edges.set(key, [e0, e1]);
      }
    tris = tris.filter((t) => !bad.includes(t));
    for (const [e0, e1] of edges.values()) tris.push(circ(e0, e1, i));
  }
  const inside = (x: number, y: number): boolean => {
    let hit = false;
    for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
      const a = at(contour, i);
      const b = at(contour, j);
      if (
        a.y > y !== b.y > y &&
        x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x
      )
        hit = !hit;
    }
    return hit;
  };
  const out: number[] = [];
  for (const [a, b, c] of tris) {
    if (a >= n || b >= n || c >= n) continue;
    const [ax, ay] = at(all, a);
    const [bx, by] = at(all, b);
    const [cx, cy] = at(all, c);
    if (!inside((ax + bx + cx) / 3, (ay + by + cy) / 3)) continue;
    // Counter-clockwise in the drawing's plane.
    if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 0) out.push(a, b, c);
    else out.push(a, c, b);
  }
  return out;
}

/** A closed outline of `count` points round an ellipse. */
export function ellipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  count = 32,
  turn = 0,
): V2[] {
  const out: V2[] = [];
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    out.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return out;
}

/** A stroke along a line of points, `width(t)` wide at a share `t` of it:
 *  the outline of a brush mark that tapers where its width does. */
export function stroke(
  line: readonly V2[],
  width: (t: number) => number,
  count = 24,
): V2[] {
  const pts = along(
    line.map(([x, y]): V3 => [x, y, 0]),
    count,
  );
  const left: V2[] = [];
  const right: V2[] = [];
  pts.forEach((p, i) => {
    const a = at(pts, Math.max(0, i - 1));
    const b = at(pts, Math.min(pts.length - 1, i + 1));
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    const w = width(i / (pts.length - 1)) / 2;
    left.push([p.x - (dy / l) * w, p.y + (dx / l) * w]);
    right.push([p.x + (dy / l) * w, p.y - (dx / l) * w]);
  });
  return [...left, ...right.reverse()];
}

/** Several geometries as one. */
export function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const colored = parts.some((part) => part.hasAttribute("color"));
  let count = 0;
  for (const part of parts) count += part.getAttribute("position").count;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const color = colored ? new Float32Array(count * 3) : undefined;
  const index: number[] = [];
  let offset = 0;
  for (const part of parts) {
    const p = part.getAttribute("position");
    const nn = part.getAttribute("normal");
    const c = part.getAttribute("color");
    position.set(p.array as Float32Array, offset * 3);
    normal.set(nn.array as Float32Array, offset * 3);
    if (color)
      if (c) color.set(c.array as Float32Array, offset * 3);
      else color.fill(1, offset * 3, (offset + p.count) * 3);
    const idx = part.getIndex();
    if (idx)
      for (let i = 0; i < idx.count; i++) index.push(idx.getX(i) + offset);
    else for (let i = 0; i < p.count; i++) index.push(i + offset);
    offset += p.count;
    part.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  if (color)
    geometry.setAttribute("color", new THREE.BufferAttribute(color, 3));
  geometry.setIndex(index);
  return geometry;
}

/** A geometry moved by a matrix (its normals with it). */
export function moved(
  geometry: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
): THREE.BufferGeometry {
  geometry.applyMatrix4(matrix);
  return geometry;
}
