// What the avatars of a built model do over its motion, read off the posed
// world vertices: whether the camera has all of each in its frame, and
// whether their shoes go into the floor or a named box. The caller poses the
// model and the camera at each time and calls `sample`. No DOM, so it is
// tested with a model made by hand.
import * as THREE from "three";
import {
  REVIEW_RATE,
  MOST_REVIEW_SAMPLES,
  type AnimationReview,
  type AvatarCoverage,
  type Contact,
  type Edge,
} from "../animation";
import { shoesOf } from "./shoes";

/** The engine's mark on a placed VRM model (`VRM_KEY`). */
const AVATAR_KEY = "shapescriptVrm";
/** A shoe this far into the floor or a box is warned of: resting on one, a
 *  sole goes a little in. Metres, times the avatar's scale. */
export const CONTACT_TOLERANCE = 0.02;
/** A vertex that goes farther than this between two samples did not travel
 *  there (a repeat starting over): the path between is not tested. */
const LONGEST_STEP = 0.5;
const MOST_BOXES = 32;

/** The times a motion of `duration` seconds is sampled at, both ends in. */
export function reviewTimes(duration: number): number[] {
  if (!(duration > 0)) return [0];
  const steps = Math.min(
    MOST_REVIEW_SAMPLES - 1,
    Math.ceil(duration * REVIEW_RATE),
  );
  return Array.from({ length: steps + 1 }, (_, k) => (duration * k) / steps);
}

interface Box {
  name: string;
  mesh: THREE.Mesh;
  centre: THREE.Vector3;
  half: THREE.Vector3;
  minClearance?: number;
}

/** The nearest name given to `object` or to what holds it, below `root`. */
function nameOf(object: THREE.Object3D, root: THREE.Object3D): string {
  for (
    let at: THREE.Object3D | null = object;
    at && at !== root;
    at = at.parent
  )
    if (at.name) return at.name;
  return "";
}

/** Whether the segment from `a` to `b` enters the box of half sizes `half`
 *  about the origin. */
export function entersBox(
  a: THREE.Vector3,
  b: THREE.Vector3,
  half: THREE.Vector3,
): boolean {
  let from = 0;
  let to = 1;
  for (const axis of ["x", "y", "z"] as const) {
    const go = b[axis] - a[axis];
    if (Math.abs(go) < 1e-12) {
      if (Math.abs(a[axis]) >= half[axis]) return false;
      continue;
    }
    const one = (-half[axis] - a[axis]) / go;
    const two = (half[axis] - a[axis]) / go;
    from = Math.max(from, Math.min(one, two));
    to = Math.min(to, Math.max(one, two));
    if (from >= to) return false;
  }
  return true;
}

export function createReviewer(
  model: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
) {
  const avatars: { label: string; root: THREE.Object3D }[] = [];
  const boxes: Box[] = [];
  const notBoxes = new Set<string>();
  const inAvatar = new Set<THREE.Object3D>();
  model.traverse((object) => {
    const file = object.userData[AVATAR_KEY] as unknown;
    if (typeof file !== "string") return;
    avatars.push({
      label: `${object.name || file} #${avatars.length + 1}`,
      root: object,
    });
    object.traverse((part) => inAvatar.add(part));
  });
  let leftOut = 0;
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || inAvatar.has(mesh)) return;
    const name = nameOf(mesh, model);
    if (!name) return;
    if (mesh.geometry.type !== "BoxGeometry") return void notBoxes.add(name);
    if (boxes.length >= MOST_BOXES) return void leftOut++;
    mesh.geometry.computeBoundingBox();
    const bounds = mesh.geometry.boundingBox as THREE.Box3;
    boxes.push({
      name,
      mesh,
      centre: bounds.getCenter(new THREE.Vector3()),
      half: bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5),
    });
  });

  const watched = avatars.map((avatar) => {
    const meshes: THREE.Mesh[] = [];
    avatar.root.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
    });
    const shoes = shoesOf(avatar.root);
    const count = shoes.reduce((all, [, vertices]) => all + vertices.length, 0);
    return {
      ...avatar,
      meshes,
      shoes,
      world: new Float32Array(count * 3),
      /** Each shoe vertex in each box's own frame at the sample before, and
       *  in the world. */
      before: boxes.map(() => new Float32Array(count * 3)),
      beforeWorld: new Float32Array(count * 3),
      cropped: {
        avatar: avatar.label,
        fullyVisible: true,
        croppedSamples: 0,
        edges: [],
      } as AvatarCoverage,
    };
  });

  const contacts = new Map<string, Contact>();
  const touched = (
    avatar: string,
    against: string,
    time: number,
    depth: number,
  ): void => {
    const key = JSON.stringify([avatar, against]);
    const found = contacts.get(key);
    if (!found)
      return void contacts.set(key, {
        avatar,
        against,
        firstTime: time,
        lastTime: time,
        samples: 1,
        maxDepth: depth,
      });
    if (found.lastTime !== time) found.samples++;
    found.lastTime = time;
    found.maxDepth = Math.max(found.maxDepth, depth);
  };

  const times: number[] = [];
  const point = new THREE.Vector3();
  const seen = new THREE.Vector3();
  const local = new THREE.Vector3();
  const earlier = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const up = new THREE.Vector3();
  const inverse = new THREE.Matrix4();

  function frame(avatar: (typeof watched)[number], time: number): void {
    const edges = new Set<Edge>();
    for (const mesh of avatar.meshes) {
      if (!mesh.visible) continue;
      const count = mesh.geometry.getAttribute("position").count;
      for (let at = 0; at < count; at++) {
        mesh.getVertexPosition(at, point).applyMatrix4(mesh.matrixWorld);
        seen.copy(point).applyMatrix4(camera.matrixWorldInverse);
        // (Behind the camera a projection mirrors: nothing else is read.)
        if (-seen.z < camera.near) {
          edges.add("near");
          continue;
        }
        if (-seen.z > camera.far) edges.add("far");
        seen.applyMatrix4(camera.projectionMatrix);
        if (seen.x < -1) edges.add("left");
        if (seen.x > 1) edges.add("right");
        if (seen.y > 1) edges.add("top");
        if (seen.y < -1) edges.add("bottom");
      }
    }
    if (!edges.size) return;
    const { cropped } = avatar;
    cropped.fullyVisible = false;
    cropped.croppedSamples++;
    cropped.firstTime ??= time;
    cropped.lastTime = time;
    cropped.edges = [...new Set([...cropped.edges, ...edges])];
  }

  function feet(avatar: (typeof watched)[number], time: number): void {
    const tolerance =
      CONTACT_TOLERANCE *
      avatar.root.getWorldScale(scale).y; /* 1 for an avatar as it is */
    const { world, beforeWorld } = avatar;
    let at = 0;
    let lowest = Infinity;
    for (const [mesh, vertices] of avatar.shoes)
      for (const vertex of vertices) {
        mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld);
        point.toArray(world, at);
        lowest = Math.min(lowest, point.y);
        at += 3;
      }
    if (lowest < -tolerance) touched(avatar.label, "floor", time, -lowest);
    boxes.forEach((box, index) => {
      const matrix = box.mesh.matrixWorld;
      scale.setFromMatrixScale(matrix);
      if (!(scale.x * box.half.x && scale.y * box.half.y)) return;
      if (!(scale.z * box.half.z)) return;
      const upright =
        up.setFromMatrixColumn(matrix, 1).normalize().y > 0.999 &&
        matrix.determinant() > 0;
      inverse.copy(matrix).invert();
      // Shrunk by the tolerance, but never to less than half.
      for (const axis of ["x", "y", "z"] as const)
        inner[axis] = Math.max(
          box.half[axis] - tolerance / scale[axis],
          box.half[axis] / 2,
        );
      const before = avatar.before[index] as Float32Array;
      for (let k = 0; k < world.length; k += 3) {
        point.fromArray(world, k);
        local.copy(point).applyMatrix4(inverse).sub(box.centre);
        const travelled =
          times.length > 0 &&
          point.distanceTo(seen.fromArray(beforeWorld, k)) <= LONGEST_STEP;
        if (travelled) earlier.fromArray(before, k);
        else earlier.copy(local);
        local.toArray(before, k);
        const over =
          Math.abs(local.x) <= box.half.x && Math.abs(local.z) <= box.half.z;
        if (over && upright) {
          const clearance = (local.y - box.half.y) * scale.y;
          box.minClearance = Math.min(box.minClearance ?? Infinity, clearance);
        }
        if (!entersBox(earlier, local, inner)) continue;
        const depth = Math.min(
          (box.half.x - Math.abs(local.x)) * scale.x,
          (box.half.y - Math.abs(local.y)) * scale.y,
          (box.half.z - Math.abs(local.z)) * scale.z,
        );
        touched(avatar.label, box.name, time, Math.max(0, depth));
      }
    });
    beforeWorld.set(world);
  }

  return {
    /** Reads the model and the camera as they stand, which is at `time`. */
    sample(time: number): void {
      model.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      for (const avatar of watched) {
        frame(avatar, time);
        if (avatar.shoes.length) feet(avatar, time);
      }
      times.push(time);
    },
    result(size: {
      duration: number;
      width: number;
      height: number;
    }): AnimationReview {
      const sampleStep =
        times.length > 1 ? size.duration / (times.length - 1) : 0;
      const shod = watched.filter((avatar) => avatar.shoes.length);
      const coverage = watched.map((avatar) => avatar.cropped);
      const found = [...contacts.values()];
      const seconds = (value: number) => `${value.toFixed(2)} s`;
      const warnings = [
        ...coverage
          .filter((one) => !one.fullyVisible)
          .map(
            (one) =>
              `${one.avatar} is cropped (${one.edges.join(", ")}) at ${one.croppedSamples} sampled time(s), from ${seconds(one.firstTime ?? 0)} to ${seconds(one.lastTime ?? 0)}`,
          ),
        ...found.map(
          (one) =>
            `${one.avatar}'s shoes ${one.against === "floor" ? "go below the floor" : `hit box "${one.against}"`} at ${one.samples} sampled time(s), from ${seconds(one.firstTime)} to ${seconds(one.lastTime)}${one.maxDepth > 0 ? `, up to ${one.maxDepth.toFixed(3)} m deep` : " (passing through between samples)"}`,
        ),
        ...(sampleStep > 1.5 / REVIEW_RATE
          ? [
              `the motion is long, so it is sampled only every ${seconds(sampleStep)}: brief contacts and crops can be missed`,
            ]
          : []),
        ...(leftOut
          ? [`${leftOut} named box(es) past ${MOST_BOXES} were not tested`]
          : []),
      ];
      return {
        ...size,
        samples: times.length,
        sampleStep,
        cameraCoverage: watched.length
          ? {
              status: "checked",
              fullyVisible: coverage.every((one) => one.fullyVisible),
              avatars: coverage,
            }
          : {
              status: "not-checked",
              fullyVisible: null,
              avatars: [],
              reason: "the model has no VRM avatar",
            },
        feet: {
          ...(shod.length && shod.length === watched.length
            ? { status: "checked" as const }
            : {
                status: "not-checked" as const,
                reason: watched.length
                  ? "no shoe vertices were found on an avatar"
                  : "the model has no VRM avatar",
              }),
          hurdles: boxes.map(({ name, minClearance }) => ({
            name,
            ...(minClearance === undefined ? {} : { minClearance }),
          })),
          notChecked: [...notBoxes],
          contacts: found,
        },
        warnings,
        limitations: [
          "sampled times only",
          "the opening camera only (not the user's own turning), at this view shape; being hidden behind something is not tested",
          "only VRM avatars are reviewed, not rigs or other moving shapes",
          "only shoes are tested, by their vertices, against the floor plane y = 0 and named `cube`s: not legs or body, not other or unnamed shapes, and a thin edge can slip between vertices",
          ...(notBoxes.size
            ? [
                `named shapes that are not boxes were not tested: ${[...notBoxes].join(", ")}`,
              ]
            : []),
        ],
      };
    },
  };
}
