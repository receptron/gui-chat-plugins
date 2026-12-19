import {
  animationOf,
  poseMatrixAt,
  type PoseTrack,
} from "@gui-chat-plugin/shapescript";
import { Box3, Group, Matrix4, Mesh, Object3D, Sphere, Vector3 } from "three";
import { OBB } from "three/examples/jsm/math/OBB.js";

// Compare within the nearest common animated frame. Sampling individual tracks leaves
// the requested still, the avatar and all other animation effects untouched.
function primitive(
  child: Object3D,
  before: Matrix4,
  local: Matrix4,
  track?: PoseTrack,
) {
  if (!(child instanceof Mesh) || !child.visible) return;
  const geometry = child.geometry;
  const round = geometry.type === "SphereGeometry";
  if (!round && geometry.type !== "BoxGeometry") return;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds: Box3 = geometry.boundingBox;

  const name = round ? "sphere" : "cube";
  return {
    track,
    label: track
      ? name + " (animate line " + track.line + ")"
      : "static " + name,
    at(time: number) {
      const matrix = track
        ? poseMatrixAt(track, time).premultiply(before).multiply(local)
        : local;
      if (matrix.determinant() <= 0) return;
      const box = new OBB().fromBox3(bounds).applyMatrix4(matrix);
      bounds.getCenter(box.center).applyMatrix4(matrix);
      const { x, y, z } = box.halfSize;
      const r = Math.min(x, y, z);
      if (!(r > 0)) return;
      // Ignore grazing contact and numerical noise. Skip ellipsoids and shear.

      const axes = [0, 1, 2].map((i) =>
        new Vector3().setFromMatrixColumn(matrix, i).normalize(),
      );
      if (
        axes.some((a, i) =>
          axes.slice(i + 1).some((b) => Math.abs(a.dot(b)) > 1e-6),
        )
      )
        return;
      if (round) {
        if (Math.max(x, y, z) > r * 1.001) return;
        return new Sphere(box.center, r * 0.99);
      }
      box.halfSize.multiplyScalar(0.99);
      return box;
    },
  };
}
type Body = NonNullable<ReturnType<typeof primitive>>;
function intersects(a: OBB | Sphere, b: OBB | Sphere) {
  if (a instanceof Sphere) return b.intersectsSphere(a);
  return b instanceof Sphere ? a.intersectsSphere(b) : a.intersectsOBB(b);
}

export function overlapAdvice(group: Object3D): string[] {
  const tracks = animationOf(group)?.tracks;
  if (!tracks) return [];
  // A static group can wrap the animate block or the primitive inside it.
  // Compose each placement once, stopping at independently moving frames.
  const animated = new Set(tracks.map((t) => t.target));
  function collect(
    root: Object3D,
    bodies: Body[],
    before: Matrix4,
    track?: PoseTrack,
    local = new Matrix4(),
  ) {
    for (const child of root.children) {
      if (!child.visible || animated.has(child)) continue;
      const placement = local.clone().multiply(child.matrix);
      if (child instanceof Group)
        collect(child, bodies, before, track, placement);
      else {
        const body = primitive(child, before, placement, track);
        if (body) bodies.push(body);
      }
    }
  }
  const families = new Map<Object3D, { bodies: Body[]; times: Set<number> }>();
  for (const t of tracks) {
    let parent = t.target.parent;
    if (
      !parent ||
      !t.line ||
      t.turn ||
      t.half ||
      !(t.position || t.orientation)
    )
      continue;
    const before = new Matrix4();
    while (parent !== group && parent.parent && !animated.has(parent)) {
      before.premultiply(parent.matrix);
      parent = parent.parent;
    }
    const bodies: Body[] = [];
    collect(t.target, bodies, before, t);
    if (!bodies.length) continue;
    const family = families.get(parent) ?? { bodies: [], times: new Set([0]) };
    const { times } = family;
    family.bodies.push(...bodies);
    families.set(parent, family);
    for (const channel of [t.position, t.orientation, t.size]) {
      if (!channel) continue;
      channel.times.forEach((end, i) => {
        const start = channel.times[i - 1] ?? end;
        times.add(end);
        if (t.ease !== "hold")
          for (let j = 1; j < 4; j++)
            times.add(start + ((end - start) * j) / 4);
      });
    }
  }
  // Bound the extra work on the MCP worker, even for procedural scenes.

  const messages: string[] = [];
  let budget = 60000;
  for (const [parent, { bodies, times }] of families) {
    const sorted = [...times].sort((a, b) => a - b);
    const moving = bodies.length;
    collect(parent, bodies, new Matrix4());
    const count = Math.min(
      sorted.length,
      Math.floor(budget / (moving * bodies.length)),
    );
    if (count < 2) continue;
    budget -= count * moving * bodies.length;
    const separated = new Set<number>();
    const reported = new Set<string>();
    for (let k = 0; k < count; k++) {
      const time =
        sorted[Math.floor((k * (sorted.length - 1)) / (count - 1))] ?? 0;
      const shapes = bodies.map((b) => b.at(time));
      for (let i = 0; i < moving; i++) {
        const a = shapes[i],
          left = bodies[i];
        if (!a || !left) continue;
        for (let j = i + 1; j < bodies.length; j++) {
          const b = shapes[j],
            right = bodies[j];
          if (!b || !right || left.track === right.track) continue;
          const id = i * bodies.length + j;
          if (!intersects(a, b)) {
            separated.add(id);
            continue;
          }
          const pair = left.label + " and " + right.label;
          if (!separated.has(id) || reported.has(pair)) continue;
          reported.add(pair);
          messages.push(pair + " at " + time.toFixed(3) + "s");
          if (messages.length === 3) break;
        }
        if (messages.length === 3) break;
      }
      if (messages.length === 3) break;
    }
    if (messages.length === 3) break;
  }
  return messages.length
    ? [
        "Overlap warning: " +
          messages.join(", ") +
          ". These sampled shapes intersect after being apart. If unintended, use the rigid-body physics engine (one top-level `physics` block with `ball`, fixed `box` supports and `mass` on moving boxes) and recheck with check_shapescript. Intentional overlaps can stay.",
      ]
    : [];
}
