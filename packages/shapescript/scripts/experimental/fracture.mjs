// Local slab fracture. Clip the plate against every bisector before simulating
// the resulting convex prisms. Render and physics share the same outlines.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Body, ConvexPolyhedron, Plane, Vec3, World } from "cannon-es";
import { replayDebris } from "./debris.mjs";

function bisect(polygon, [x, y], [u, v]) {
  const signed = ([a, b]) =>
    (a - (x + u) / 2) * (u - x) + (b - (y + v) / 2) * (v - y);
  const clipped = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length];
    const l = signed(a),
      r = signed(b);
    if (l <= 0) clipped.push(a);
    if (l * r < 0)
      clipped.push(a.map((val, j) => val + (b[j] - val) * (l / (l - r))));
  }
  return clipped;
}

function shard(polygon, depth) {
  // Coalesce near-coincident sites of the clipped boundary to keep rounded
  // points distinct after text serialization.
  const corners = [];
  for (const pt of polygon) {
    const prev = corners.at(-1);
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.0001)
      corners.push(pt);
  }
  if (
    Math.hypot(
      corners[0][0] - corners.at(-1)[0],
      corners[0][1] - corners.at(-1)[1],
    ) < 0.0001
  )
    corners.pop();
  let area = 0,
    x = 0,
    y = 0;
  const n = corners.length;
  for (let i = 0; i < n; i++) {
    const [a, b] = corners[i],
      [c, d] = corners[(i + 1) % n];
    const cross = a * d - b * c;
    area += cross / 2;
    x += (a + c) * cross;
    y += (b + d) * cross;
  }
  if (!(area > 0.00001)) throw Error("Degenerate fracture cell");
  x /= 6 * area;
  y /= 6 * area;
  const profile = corners.map(([a, b]) => [(a - x) * 0.995, (b - y) * 0.995]);
  const vertices = [-depth / 2, depth / 2].flatMap((z) =>
    profile.map(([a, b]) => new Vec3(a, b, z)),
  );
  const ids = profile.map((_, i) => i);
  const faces = [
    ids.slice().reverse(),
    ids.map((i) => n + i),
    ...ids.map((i) => {
      const j = (i + 1) % n;
      return [i, j, j + n, i + n];
    }),
  ];
  const shape = new ConvexPolyhedron({ vertices, faces });
  return { x, y, area, profile, shape };
}

export function fractureCells(width, height, depth, count, random) {
  if (
    ![width, height].every((v) => Number.isFinite(v) && v >= 1 && v <= 12) ||
    !Number.isFinite(depth) ||
    depth < 0.06 ||
    depth > 0.5 ||
    !Number.isInteger(count) ||
    count < 2 ||
    count > 64
  )
    throw Error("Invalid fracture dimensions or count");
  const sites = [];
  for (let i = 0; i < count; i++) {
    // Best candidate among four samples prevents clusters of tiny slivers.
    let best,
      score = -1;
    for (let j = 0; j < 4; j++) {
      const x = (random() - 0.5) * width,
        y = random() * height;
      const d = Math.min(...sites.map(([u, v]) => (x - u) ** 2 + (y - v) ** 2));
      if (d > score) {
        score = d;
        best = [x, y];
      }
    }
    sites.push(best);
  }
  const outline = [
    [-width / 2, 0],
    [width / 2, 0],
    [width / 2, height],
    [-width / 2, height],
  ];
  return sites.map((a) =>
    shard(
      sites.reduce((poly, b) => (a === b ? poly : bisect(poly, a, b)), outline),
      depth,
    ),
  );
}

export function bakeFracture(config = {}) {
  const defaults = {
    seed: 47,
    count: 28,
    size: [5.5, 3.35, 0.115],
    impulse: 3.2,
    seconds: 3,
    fps: 14,
    mode: "mirror",
  };
  if (
    !config ||
    typeof config !== "object" ||
    Array.isArray(config) ||
    Object.keys(config).some((k) => !Object.hasOwn(defaults, k))
  )
    throw Error("Expected fracture settings");
  const { seed, count, size, impulse, seconds, fps, mode } = {
    ...defaults,
    ...config,
  };
  if (
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 4294967295 ||
    !Array.isArray(size) ||
    size.length !== 3 ||
    !Number.isFinite(impulse) ||
    impulse < 0 ||
    impulse > 8 ||
    !Number.isInteger(seconds) ||
    seconds < 1 ||
    seconds > 12 ||
    !Number.isInteger(fps) ||
    fps < 1 ||
    fps > 60 ||
    !["forward", "reverse", "mirror"].includes(mode)
  )
    throw Error("Invalid fracture settings");
  const ticks = seconds * fps,
    intervals = ticks * (mode === "mirror" ? 2 : 1);
  if (intervals >= 1024 || intervals * count > 12000)
    throw Error("Exceeded fracture pose budget");
  let state = seed;
  const random = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const [width, height, depth] = size;
  const cells = fractureCells(width, height, depth, count, random);
  const world = new World({ gravity: new Vec3(0, -9.81, 0), allowSleep: true });
  world.defaultContactMaterial.friction = 0.49;
  world.defaultContactMaterial.restitution = 0.26;
  const floor = new Body({ mass: 0, shape: new Plane() });
  floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(floor);
  const blocks = cells.map(({ x, y, shape, area }) => {
    const body = new Body({
      shape,
      mass: area * depth * 12,
      position: new Vec3(x, y, 0),
    });
    const a = x / width,
      b = y / height - 0.5;
    const push = impulse * (0.57 + 0.43 * random());
    body.velocity.set(
      push * 1.8 * a,
      push * (0.62 + 1.1 * b),
      push * (random() - 0.35),
    );
    body.angularVelocity.set(
      push * (random() - 0.5) * 2,
      push * (random() - 0.5) * 2,
      push * (random() - 0.5),
    );
    world.addBody(body);
    return { body, rotation: [0, 0, 0], poses: [] };
  });
  return replayDebris(world, blocks, { fps, ticks, mode }, (i) => {
    const { profile } = cells[i];
    const points = profile
      .concat([profile[0]])
      .map(([x, y]) => "   point " + +x.toFixed(6) + " " + +y.toFixed(6))
      .join("\n");
    const color = [
      ".02 .47 .73",
      ".015 .24 .43",
      ".028 .55 .51",
      ".38 .105 .39",
      ".025 .12 .39",
      ".8 .22 .048",
    ][i % 6];
    return ` color ${color}
 metallicity .36
 roughness .23
 extrude {
  size 1 1 ${depth}
  path {
${points}
  }
 }`;
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  console.log(
    bakeFracture(
      process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8")) : {},
    ),
  );
}
