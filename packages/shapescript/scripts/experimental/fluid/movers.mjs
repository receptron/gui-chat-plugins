// Prescribed kinematic spheres, sampled at fixed tick boundaries. Reconstruct
// the pose from the absolute tick so restoring a checkpoint needs no cursor.
export function moversOf(movers = []) {
  if (!Array.isArray(movers) || movers.length > 4)
    throw RangeError("Expected at most four movers");
  for (const body of movers) {
    if (
      !body ||
      typeof body !== "object" ||
      Object.keys(body).some((k) => k !== "radius" && k !== "keys")
    )
      throw RangeError("Expected mover with radius and keys");
    const { radius, keys } = body;
    if (
      !Number.isFinite(radius) ||
      radius < 0.03 ||
      radius > 0.25 ||
      !Array.isArray(keys) ||
      keys.length < 2 ||
      keys.length > 32
    )
      throw RangeError("Expected mover radius 0.03 to 0.25 and 2..32 keys");
    let prev;
    for (const key of keys) {
      if (
        !Array.isArray(key) ||
        key.length !== 4 ||
        !Array.from(key).every(Number.isFinite) ||
        key[0] < 0 ||
        key[0] > 10 ||
        key.slice(1).some((x) => Math.abs(x) + radius > 0.5)
      )
        throw RangeError(
          "Mover key [seconds,x,y,z] must fit inside the unit cube and 0..10 seconds",
        );
      if (prev) {
        const dt = key[0] - prev[0];
        if (
          dt < 1 / 60 - 1e-9 ||
          Math.hypot(...key.slice(1).map((x, i) => x - prev[i + 1])) > dt * 1.5
        )
          throw RangeError(
            "Mover keys must advance at least one tick and travel at most 1.5 units/s",
          );
      }
      prev = key;
    }
  }
  return movers;
}
function position(keys, t) {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1][0] < t) i++;
  const a = keys[i],
    b = keys[i + 1];
  if (!b || t <= a[0]) return a.slice(1);
  const f = (t - a[0]) / (b[0] - a[0]);
  return a.slice(1).map((x, k) => x + (b[k + 1] - x) * f);
}
export function motionAt(movers, step) {
  const data = new Float32Array(movers.length * 8);
  movers.forEach(({ radius, keys }, i) => {
    const a = position(keys, step / 60),
      b = position(keys, (step + 1) / 60);
    data.set([...b, radius, ...b.map((v, k) => (v - a[k]) * 60), 0], i * 8);
  });
  return data;
}
export function movingUniform(movers, binding) {
  return movers.length
    ? `
 struct Mover {center:vec3f,radius:f32,velocity:vec3f,pad:f32}
 @group(0) @binding(${binding}) var<uniform> bodies:array<Mover,${movers.length}>;`
    : "";
}
