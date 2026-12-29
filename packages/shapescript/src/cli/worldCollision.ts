import { Box3, BoxGeometry, Triangle, Vector3 } from "three";
import { fieldNumber } from "../shapescript/fields";
import { adjacent, level, nodeCount, type World } from "./walk";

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

// Bound every corner trajectory, including the arc between endpoint poses.
// For a constant yaw rate, the distance from the circular arc to its chord
// at the same fraction is <= max|p''| / 8 = r * angle² / 8 on [0,1].
// Linear translation contributes no curvature. Every interior point stays
// inside the convex hull of the corners at its instant.
function rotatingBox(
  min: Vector3,
  max: Vector3,
  pivot: Vector3,
  travel: Vector3,
  yaw: number,
  from: number,
  to: number,
) {
  const box = new Box3();
  let radius = 0;
  for (const x of [min.x, max.x])
    for (const z of [min.z, max.z]) {
      const dx = x - pivot.x,
        dz = z - pivot.z;
      radius = Math.max(radius, Math.hypot(dx, dz));
      for (const t of [from, to]) {
        const c = Math.cos(yaw * t),
          s = Math.sin(yaw * t);
        const u = pivot.x + dx * c + dz * s + travel.x * t;
        const v = pivot.z - dx * s + dz * c + travel.z * t;
        for (const y of [min.y, max.y])
          box.expandByPoint(new Vector3(u, y + travel.y * t, v));
      }
    }
  const pad = (radius * (yaw * (to - from)) ** 2) / 8 + 1e-9;
  return box.expandByVector(new Vector3(pad, 0, pad));
}

function interval(value: unknown, name: "window" | "time") {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length !== 2)
    throw Error("Expected collision " + name + " [start,end] in seconds");
  const start = fieldNumber(value[0], name),
    end = fieldNumber(value[1], name);
  if (start < 0 || start > end || (name === "time" && start === end))
    throw Error("Invalid collision " + name + " interval");
  return [start, end] as const;
}

// Local coordinates match the viewer, with only XZ translated by the origin.
// An enclosing box covers the entire linear step, including both endpoints.
export function sweepWorld(
  w: World,
  originX: number,
  originZ: number,
  raw: unknown,
  schedule?: { occupied: Uint8Array; budget: { remaining: number } },
) {
  const {
    triangles = [],
    sweeps = [],
    window: rawWindow,
  } = (raw ?? {}) as {
    triangles?: unknown;
    sweeps?: unknown;
    window?: unknown;
  };
  const window = interval(rawWindow, "window");
  if (!Array.isArray(sweeps) || sweeps.length > 1024)
    throw Error("Expected up to 1024 collision sweeps");
  if (
    !Array.isArray(triangles) ||
    triangles.length > 20000 ||
    (!triangles.length && !sweeps.length)
  )
    throw Error("Expected 1..20000 collision triangles or moving sweeps");
  const positions: number[] = [];
  const blocked = Array<number>(nodeCount(w)).fill(0);
  const radius = 0.35,
    height = 1.85;
  const bounds = new Box3(),
    sweep = new Box3();
  const rows = w.cells.length / w.w;
  let budget = 500000;
  function point(v: unknown, displacement = false) {
    if (!Array.isArray(v) || v.length !== 3)
      throw Error("Expected XYZ collision vertex");
    const p = new Vector3(
      fieldNumber(v[0], "X") - (displacement ? 0 : originX),
      fieldNumber(v[1], "Y"),
      fieldNumber(v[2], "Z") - (displacement ? 0 : originZ),
    );
    if (!displacement && p.length() > 1e6)
      throw Error("Collision vertex too far from map");
    return p;
  }
  function vertex(v: unknown) {
    const p = point(v);
    if (!schedule) positions.push(p.x, p.y, p.z);
    return p;
  }
  let blockedCount = 0;
  function edge(t: Triangle | Box3, i: number, j: number, dir: number) {
    if (((blocked[i] ?? 0) & (1 << dir)) !== 0) return;
    const y = level(w, i),
      other = level(w, j);
    sweep.min.set(
      (i % w.w) * w.cell - radius,
      Math.min(y, other),
      Math.floor((i % w.cells.length) / w.w) * w.cell - radius,
    );
    sweep.max.set(
      (j % w.w) * w.cell + radius,
      Math.max(y, other) + height,
      Math.floor((j % w.cells.length) / w.w) * w.cell + radius,
    );
    if (t instanceof Box3) {
      if (!sweep.intersectsBox(t)) return;
      // Intersect the walker foot segment with the solid envelope expanded
      // by the body. On an incline, horizontal and vertical overlap must coincide.
      if (y !== other) {
        const lo =
          dir === 1
            ? t.min.x - sweep.min.x - 2 * radius
            : t.min.z - sweep.min.z - 2 * radius;
        const hi = dir === 1 ? t.max.x - sweep.min.x : t.max.z - sweep.min.z;
        const a = (t.min.y - height - y) / (other - y);
        const b = (t.max.y - y) / (other - y);
        if (
          Math.max(0, lo / w.cell, Math.min(a, b)) >
          Math.min(1, hi / w.cell, Math.max(a, b)) + 1e-12
        )
          return;
      }
    } else {
      if (!sweep.intersectsTriangle(t)) return;
      // A level walk fills the entire enclosing box. On a slope use it
      // only for rejection, then check the moving box at its actual height.
      if (
        y !== other &&
        !hitsSlope(
          t,
          new Vector3(
            sweep.min.x + radius,
            y + height / 2,
            sweep.min.z + radius,
          ),
          new Vector3(
            dir === 1 ? w.cell : 0,
            other - y,
            dir === 2 ? w.cell : 0,
          ),
          radius,
          height,
        )
      )
        return;
    }
    blockedCount++;
    // N,E,S,W match neighbors() and the walk controls.
    blocked[i] = (blocked[i] ?? 0) | (1 << dir);
    blocked[j] = (blocked[j] ?? 0) | (1 << ((dir + 2) % 4));
  }
  function visit(t: Triangle | Box3) {
    if (t instanceof Box3) bounds.copy(t);
    else bounds.setFromPoints([t.a, t.b, t.c]);
    bounds.expandByScalar(radius);
    // Visit only east/south edge starts within a step of the obstacle.
    const x0 = Math.max(0, Math.ceil(bounds.min.x / w.cell) - 1),
      x1 = Math.min(w.w - 1, Math.floor(bounds.max.x / w.cell));
    const z0 = Math.max(0, Math.ceil(bounds.min.z / w.cell) - 1),
      z1 = Math.min(rows - 1, Math.floor(bounds.max.z / w.cell));
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        const ground = z * w.w + x;
        const last = w.decks?.[ground] ? ground + w.cells.length : ground;
        for (let i = ground; i <= last; i += w.cells.length) {
          if (--budget < 0 || (schedule && --schedule.budget.remaining < 0))
            throw Error(
              "Collision budget exceeded. Crop the mesh or reduce large collision bounds.",
            );

          if (schedule && !schedule.occupied[i]) {
            const y = level(w, i);
            sweep.min.set(x * w.cell - radius, y, z * w.cell - radius);
            sweep.max.set(x * w.cell + radius, y + height, z * w.cell + radius);
            if (
              t instanceof Box3
                ? sweep.intersectsBox(t)
                : sweep.intersectsTriangle(t)
            )
              schedule.occupied[i] = 1;
          }
          for (const dir of [1, 2]) {
            const j = adjacent(w, i, dir);
            if (j >= 0) edge(t, i, j, dir);
          }
        }
      }
  }
  for (const face of triangles) {
    if (!Array.isArray(face) || face.length !== 3)
      throw Error("Expected three vertices per collision triangle");
    const t = new Triangle(vertex(face[0]), vertex(face[1]), vertex(face[2]));
    if (t.getArea() === 0) throw Error("Degenerate collision triangle");
    visit(t);
  }
  const corners =
    !schedule && sweeps.length
      ? new BoxGeometry().toNonIndexed().getAttribute("position").array
      : [];
  let remainingBoxes = 4096;
  const reports = sweeps.map((item: unknown, index: number) => {
    if (!item || typeof item !== "object")
      throw Error("Invalid collision sweep " + index);
    const box = item as Record<string, unknown>;
    const min = point(box.min),
      max = point(box.max);
    const yawDegrees =
      box.yawDegrees === undefined
        ? 0
        : fieldNumber(box.yawDegrees, "sweep yawDegrees");
    if (Math.abs(yawDegrees) > 360)
      throw Error("Expected sweep yawDegrees within ±360");
    if ((box.yawDegrees === undefined) !== (box.pivot === undefined))
      throw Error("Specify sweep yawDegrees and pivot together");
    const pivot = box.pivot === undefined ? undefined : point(box.pivot);
    const travel =
      box.travel === undefined && pivot
        ? new Vector3()
        : point(box.travel, true);
    if (min.x >= max.x || min.y >= max.y || min.z >= max.z)
      throw Error("Expected min below max on every axis for sweep " + index);
    const time = interval(box.time, "time");
    // An obstacle stays at its initial/final pose outside its motion interval.
    // Untimed sweeps still reserve the entire motion, even for an instant.
    const progress = (seconds: number) =>
      time
        ? Math.max(0, Math.min(1, (seconds - time[0]) / (time[1] - time[0])))
        : 0;
    const from = time && window ? progress(window[0]) : 0;
    const to = time && window ? progress(window[1]) : 1;
    const count = Math.max(
      1,
      Math.ceil((Math.abs(yawDegrees) * (to - from)) / 15),
    );
    remainingBoxes -= count;
    if (remainingBoxes < 0)
      throw Error("Collision sweep budget exceeds 4096 boxes");
    const translated = (t: number) =>
      new Box3(
        min.clone().addScaledVector(travel, t),
        max.clone().addScaledVector(travel, t),
      );
    const yaw = (yawDegrees * Math.PI) / 180;
    function checkBounds(bounds: Box3) {
      if (bounds.min.length() > 1e6 || bounds.max.length() > 1e6)
        throw Error("Collision sweep extends too far from map");
    }
    // Even a query at the start must reject an invalid final position.
    if (to < 1)
      checkBounds(
        pivot && yawDegrees !== 0
          ? rotatingBox(min, max, pivot, travel, yaw, 1, 1)
          : translated(1),
      );
    const before = blockedCount;
    const combined = new Box3();
    const at = (i: number) =>
      i === count ? to : from + ((to - from) * i) / count;
    for (let step = 0; step < count; step++) {
      const envelope =
        pivot && yawDegrees !== 0
          ? rotatingBox(min, max, pivot, travel, yaw, at(step), at(step + 1))
          : translated(from).union(translated(to));
      checkBounds(envelope);
      combined.union(envelope);
      visit(envelope);
      // Reuse the viewer's triangle batch. Collision uses the solid box above.
      for (let i = 0; i < corners.length; i++) {
        const corner = Number(corners[i]) < 0 ? envelope.min : envelope.max;
        positions.push(corner.getComponent(i % 3));
      }
    }
    return {
      min: combined.min.toArray(),
      max: combined.max.toArray(),
      ...(pivot ? { yawDegrees, segments: count } : {}),
      ...(time ? { time, from, to } : {}),
      newEdges: blockedCount - before,
    };
  });
  return {
    positions,
    blocked,
    ...(window ? { window } : {}),
    ...(reports.length ? { sweeps: reports } : {}),
  };
}
