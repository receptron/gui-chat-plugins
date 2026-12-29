// Run with Node. The optional JSON input overrides the defaults in bakeDebris.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Body, Box, Plane, Vec3, World } from "cannon-es";
import { Euler, Quaternion } from "three";

const fmt = (x) => String(+x.toFixed(4));
const vector = (v) => v.map(fmt).join(" ");

// ShapeScript interpolates negative ZYX Euler half-turns component by component.
// Choose the nearer of the two equivalent branches before unwrapping each axis.
function angles(q, last) {
  const { x, y, z } = new Euler().setFromQuaternion(
    new Quaternion(q.x, q.y, q.z, q.w),
    "ZYX",
  );
  const a = [z, y, x].map((v) => -v / Math.PI);
  const unwrap = (v) => v.map((n, i) => n + 2 * Math.round((last[i] - n) / 2));
  const cost = (v) => v.reduce((s, n, i) => s + (last[i] - n) ** 2, 0);
  const near = unwrap(a);
  const flip = unwrap([1 + a[0], 1 - a[1], 1 + a[2]]);
  return cost(flip) < cost(near) ? flip : near;
}

// Trim redundant sampled keys within 1 mm and 0.18 degrees per axis.
function simplify(poses) {
  const out = [0];
  function split(lo, hi) {
    let worst = 0.001,
      at;
    for (let i = lo + 1; i < hi; i++) {
      const s = (i - lo) / (hi - lo);
      for (let j = 0; j < 6; j++) {
        const error = Math.abs(
          poses[i][j] - (1 - s) * poses[lo][j] - s * poses[hi][j],
        );
        if (error > worst) {
          worst = error;
          at = i;
        }
      }
    }
    if (at !== undefined) {
      split(lo, at);
      split(at, hi);
    } else out.push(hi);
  }
  split(0, poses.length - 1);
  return out;
}

export function bakeDebris(config = {}) {
  const defaults = {
    seed: 712,
    rows: 4,
    columns: 6,
    size: [0.79, 0.59, 0.42],
    impulse: 4,
    seconds: 3,
    fps: 20,
    mode: "mirror",
  };
  if (
    !config ||
    typeof config !== "object" ||
    Array.isArray(config) ||
    Object.keys(config).some((k) => !Object.hasOwn(defaults, k))
  )
    throw Error("Expected debris settings");
  const { seed, rows, columns, size, impulse, seconds, fps, mode } = {
    ...defaults,
    ...config,
  };
  const ticks = seconds * fps;
  const mirrored = mode === "mirror";
  if (
    !Number.isSafeInteger(seed) ||
    seed < 0 ||
    seed > 4294967295 ||
    ![rows, columns, fps, seconds].every(
      (n) => Number.isInteger(n) && n >= 1,
    ) ||
    rows * columns > 128 ||
    fps > 60 ||
    seconds > 12 ||
    ticks * (mirrored ? 2 : 1) >= 1024 ||
    rows * columns * ticks * (mirrored ? 2 : 1) > 12000 ||
    !Array.isArray(size) ||
    size.length !== 3 ||
    !size.every((v) => Number.isFinite(v) && v >= 0.2 && v <= 2) ||
    !Number.isFinite(impulse) ||
    impulse < 0 ||
    impulse > 8 ||
    !["forward", "reverse", "mirror"].includes(mode)
  )
    throw Error("Invalid debris settings or pose budget exceeded");
  let state = seed;
  const next = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const world = new World({ gravity: new Vec3(0, -9.81, 0), allowSleep: true });
  world.defaultContactMaterial.friction = 0.6;
  world.defaultContactMaterial.restitution = 0.24;
  const floor = new Body({ mass: 0, shape: new Plane() });
  floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(floor);
  const [w, h, d] = size;
  const blocks = Array.from({ length: rows * columns }, (_, i) => {
    const u = ((i % columns) + 0.5) / columns - 0.5,
      v = (Math.floor(i / columns) + 0.5) / rows;
    const body = new Body({
      mass: 1,
      shape: new Box(new Vec3(w / 2, h / 2, d / 2)),
      position: new Vec3(u * columns * (w + 0.012), v * rows * (h + 0.012), 0),
    });
    const thrust =
      impulse *
      (0.23 + 0.95 * Math.exp(-8 * (u * u + (v - 0.42) ** 2))) *
      (0.82 + 0.36 * next());
    body.velocity.set(
      thrust * 1.6 * u,
      thrust * (0.67 + 0.5 * v),
      thrust * (next() - 0.14),
    );
    body.angularVelocity.set(
      thrust * (next() - 0.5) * 2,
      thrust * (next() - 0.5),
      thrust * (next() - 0.5) * 1.3,
    );
    world.addBody(body);
    return { body, rotation: [0, 0, 0], poses: [] };
  });
  return replayDebris(world, blocks, { fps, ticks, mode }, (i) => {
    const color = [
      ".024 .088 .14",
      ".037 .14 .22",
      ".066 .205 .27",
      ".026 .106 .19",
    ][(i * 7 + Math.floor(i / columns)) % 4];
    return ` color ${color}
 metallicity .43
 roughness .32
 bevel {
  radius .024
  cube { size ${vector(size)} }
 }
 glow 3 .69 .07
 cube {
  size ${vector([w * 0.86, 0.021, d + 0.003])}
 }`;
  });
}

// Bake once, then reorder the same trajectories for reverse or mirrored playback.
export function replayDebris(world, blocks, { fps, ticks, mode }, geometry) {
  const mirrored = mode === "mirror";
  const steps = Math.ceil(120 / fps);
  for (let i = 0; i <= ticks; i++) {
    if (i > 0) for (let s = 0; s < steps; s++) world.step(1 / (steps * fps));
    for (const b of blocks) {
      b.rotation = angles(b.body.quaternion, b.rotation);
      b.poses.push([...b.body.position.toArray(), ...b.rotation]);
    }
  }
  return blocks
    .map(({ poses }, i) => {
      const keys = simplify(poses);
      const sample = (index, t) =>
        " key " +
        fmt(t / fps) +
        " position " +
        vector(poses[index].slice(0, 3)) +
        " orientation " +
        vector(poses[index].slice(3));
      const forwards = keys.map((j) => sample(j, j));
      const backwards = keys
        .reverse()
        .map((j) => sample(j, (mirrored ? 2 : 1) * ticks - j));
      const timeline = mirrored
        ? forwards.concat(backwards.slice(1))
        : mode === "reverse"
          ? backwards
          : forwards;
      return `animate {
${timeline.join("\n")}
${geometry(i)}
}`;
    })
    .join("\n");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const config = process.argv[2]
    ? JSON.parse(readFileSync(process.argv[2], "utf8"))
    : {};
  console.log(bakeDebris(config));
}
