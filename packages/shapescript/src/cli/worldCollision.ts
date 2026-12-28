import { Box3, Triangle, Vector3 } from "three";
import { fieldNumber } from "../shapescript/fields";
import type { World } from "./walk";

// Intersect time intervals of overlap on the 13 triangle/box separating
// axes. Translation leaves every axis fixed throughout the step.
function hitsSlope(
  t: Triangle,
  center: Vector3,
  travel: Vector3,
  radius: number,
  height: number,
) {
  let enter = 0,
    exit = 1;
  function overlap(axis: Vector3) {
    const a = t.a.dot(axis),
      b = t.b.dot(axis),
      c = t.c.dot(axis);
    const middle = center.dot(axis);
    const reach =
      radius * (Math.abs(axis.x) + Math.abs(axis.z)) +
      height * 0.5 * Math.abs(axis.y);
    const lo = Math.min(a, b, c) - middle - reach;
    const hi = Math.max(a, b, c) - middle + reach;
    const speed = travel.dot(axis);
    if (speed === 0) return lo <= 0 && hi >= 0;
    enter = Math.max(enter, (speed > 0 ? lo : hi) / speed);
    exit = Math.min(exit, (speed > 0 ? hi : lo) / speed);
    return enter <= exit + 1e-12;
  }
  const axis = new Vector3();
  if (!overlap(t.getNormal(axis))) return false;
  const edge = new Vector3();
  for (const basis of boxAxes) {
    if (!overlap(basis)) return false;
    for (const [a, b] of [
      [t.a, t.b],
      [t.b, t.c],
      [t.c, t.a],
    ] as const)
      if (!overlap(axis.crossVectors(basis, edge.subVectors(b, a))))
        return false;
  }
  return true;
}
const boxAxes = [
  new Vector3(1, 0, 0),
  new Vector3(0, 1, 0),
  new Vector3(0, 0, 1),
];

// Local coordinates match the viewer, with only XZ translated by the origin.
// An enclosing box covers the entire linear step, including both endpoints.
export function sweepWorld(
  w: World,
  originX: number,
  originZ: number,
  raw: unknown,
) {
  const triangles = (raw as { triangles?: unknown })?.triangles;
  if (
    !Array.isArray(triangles) ||
    !triangles.length ||
    triangles.length > 20000
  )
    throw Error("Expected 1..20000 collision triangles");
  const positions: number[] = [];
  const blocked = Array<number>(w.cells.length).fill(0);
  const radius = 0.35,
    height = 1.85;
  const bounds = new Box3(),
    sweep = new Box3();
  const rows = w.cells.length / w.w;
  let budget = 500000;
  function vertex(v: unknown) {
    if (!Array.isArray(v) || v.length !== 3)
      throw Error("Expected XYZ collision vertex");
    const p = new Vector3(
      fieldNumber(v[0], "X") - originX,
      fieldNumber(v[1], "Y"),
      fieldNumber(v[2], "Z") - originZ,
    );
    if (p.length() > 1e6) throw Error("Collision vertex too far from map");
    positions.push(p.x, p.y, p.z);
    return p;
  }
  function edge(t: Triangle, i: number, j: number, dir: number) {
    if (((blocked[i] ?? 0) & (1 << dir)) !== 0) return;
    const y = Number(w.y[i]),
      other = Number(w.y[j]);
    sweep.min.set(
      (i % w.w) * w.cell - radius,
      Math.min(y, other),
      Math.floor(i / w.w) * w.cell - radius,
    );
    sweep.max.set(
      (j % w.w) * w.cell + radius,
      Math.max(y, other) + height,
      Math.floor(j / w.w) * w.cell + radius,
    );
    if (!sweep.intersectsTriangle(t)) return;
    // A level walk fills the entire enclosing box. On a slope use it
    // only for rejection, then check the moving box at its actual height.
    if (
      y !== other &&
      !hitsSlope(
        t,
        new Vector3(sweep.min.x + radius, y + height / 2, sweep.min.z + radius),
        new Vector3(dir === 1 ? w.cell : 0, other - y, dir === 2 ? w.cell : 0),
        radius,
        height,
      )
    )
      return;
    // N,E,S,W match neighbors() and the walk controls.
    blocked[i] = (blocked[i] ?? 0) | (1 << dir);
    blocked[j] = (blocked[j] ?? 0) | (1 << ((dir + 2) % 4));
  }
  for (const face of triangles) {
    if (!Array.isArray(face) || face.length !== 3)
      throw Error("Expected three vertices per collision triangle");
    const t = new Triangle(vertex(face[0]), vertex(face[1]), vertex(face[2]));
    if (t.getArea() === 0) throw Error("Degenerate collision triangle");
    bounds.setFromPoints([t.a, t.b, t.c]).expandByScalar(radius);
    // Visit only east/south edge starts within a step of the face.
    const x0 = Math.max(0, Math.ceil(bounds.min.x / w.cell) - 1),
      x1 = Math.min(w.w - 1, Math.floor(bounds.max.x / w.cell));
    const z0 = Math.max(0, Math.ceil(bounds.min.z / w.cell) - 1),
      z1 = Math.min(rows - 1, Math.floor(bounds.max.z / w.cell));
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        if (--budget < 0)
          throw Error(
            "Collision budget exceeded. Crop the mesh or split large triangles.",
          );
        const i = z * w.w + x;
        if (x + 1 < w.w) edge(t, i, i + 1, 1);
        if (z + 1 < rows) edge(t, i, i + w.w, 2);
      }
  }
  return { positions, blocked };
}
