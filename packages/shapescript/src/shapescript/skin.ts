// `skinned { … }` in a `skeleton`: one mesh that bends over several bones.
//
// What is here is the geometry of it: which bones a point of the mesh follows
// and how much (its weights), where the mesh needs more vertices to bend, and
// the mesh as it stands in a pose. The converter (toThreeJS.ts) reads the
// script and makes the joints; a seek, a viewer and a file are three's own
// `SkinnedMesh`, so nothing of this runs again as a model plays.
//
// - **Weights** (`weigher`) are a function of a point's place alone,
//   never of the triangles there. Two vertices in one place (a cube's corner,
//   the seam of a tube) have the same weights to the bit, so a closed mesh
//   stays closed however it bends. For each joint the function is how far a
//   point is past it: with `rest` and `sub` the distances from the point to
//   the bones before the joint and to those after it, `rest² - sub²` is, at a
//   straight joint, the square of the length along the bone from the joint,
//   whatever the thickness; and it is continuous where bones branch or rest
//   bent. Over a band about the joint (its `blend`) that length goes from the
//   bone before to the bone after.
// - **Half joints.** Between a bone and the next is one more that turns half
//   as far (`PoseTrack.half`), and the band goes from the bone to it and from
//   it to the next. A weighted mean of two turns an angle apart shortens what
//   it turns by the cosine of half the angle; over half the angle twice, that
//   is cos(22.5°), 92 %, in the middle of each half of a right angle, not
//   cos(45°), 71 %, in the middle of the whole. It is still the one formula
//   every viewer and every file has (linear blend skinning), which dual
//   quaternions are not.
// - **Vertices where it bends** (`refineSkin`). An edge whose two ends follow
//   their bones too differently is cut in its middle, again and again. Whether
//   an edge is cut depends on its ends' places alone, so both triangles at it
//   agree, and no gap opens.

import * as THREE from "three";
import { at, defined } from "./at";

/** The most work the skins of one model take to build: places weighed, by
 *  the bones each is measured to. */
export const MAX_SKIN_WORK = 16_000_000;

/** The most `weight` lines of one `skinned` block. */
export const MAX_SKIN_PAINTS = 256;

/** How many joints one vertex follows: what three.js, glTF and USD hold. */
export const SKIN_INFLUENCES = 4;

/** How differently the ends of an edge may follow their joints, as the share
 *  of their weight that differs, and not be cut: an eighth of a joint's turn. */
const REFINE_SHARE = 0.25;
/** How many times an edge is halved at most. */
const REFINE_PASSES = 12;

/** One joint a skin follows. */
export interface SkinJoint {
  /** Where its parent is in the list, always before it. */
  parent?: number;
  /** Where it rests, in the skeleton's space. */
  place: THREE.Vector3;
  /** The bones it carries: each a line from one place to another. */
  segments: readonly (readonly [THREE.Vector3, THREE.Vector3])[];
  /** Half the length of the band it bends over: worked out of the mesh when
   *  absent (`fitBlends`). */
  blend?: number;
  /** The longest the worked-out one may be. */
  most: number;
}

/** A `weight` line: what is within `radius` of `place` follows `joint`,
 *  wholly to half of it and less from there to its edge. */
export interface SkinPaint {
  joint: number;
  place: THREE.Vector3;
  radius: number;
  amount: number;
}

/** Counts the work before it is done, and throws past the most. */
export type SkinSpend = (work: number) => void;

/** `x` from 0 to 1, easing out of one and into the other. */
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

const distanceSq = (
  x: number,
  y: number,
  z: number,
  [from, to]: readonly [THREE.Vector3, THREE.Vector3],
): number => {
  const ax = to.x - from.x;
  const ay = to.y - from.y;
  const az = to.z - from.z;
  const px = x - from.x;
  const py = y - from.y;
  const pz = z - from.z;
  const length = ax * ax + ay * ay + az * az;
  const t =
    length > 0
      ? Math.min(1, Math.max(0, (px * ax + py * ay + pz * az) / length))
      : 0;
  const dx = px - ax * t;
  const dy = py - ay * t;
  const dz = pz - az * t;
  return dx * dx + dy * dy + dz * dz;
};

/** Reads places against a rig: `past` is how far each is past every joint. */
class SkinField {
  readonly segments: number;
  readonly past: Float64Array;
  private readonly own: Float64Array;
  private readonly sub: Float64Array;
  private readonly rest: Float64Array;

  constructor(readonly joints: readonly SkinJoint[]) {
    const count = joints.length;
    this.segments = joints.reduce((sum, each) => sum + each.segments.length, 0);
    this.past = new Float64Array(count);
    this.own = new Float64Array(count);
    this.sub = new Float64Array(count);
    this.rest = new Float64Array(count);
  }

  read(x: number, y: number, z: number): Float64Array {
    const { joints, own, sub, rest, past } = this;
    const count = joints.length;
    for (let j = 0; j < count; j++) {
      let least = Infinity;
      for (const segment of at(joints, j).segments)
        least = Math.min(least, distanceSq(x, y, z, segment));
      own[j] = sub[j] = least;
    }
    for (let j = count - 1; j >= 0; j--) {
      const { parent } = at(joints, j);
      if (parent !== undefined)
        sub[parent] = Math.min(sub[parent] as number, sub[j] as number);
    }
    for (let j = 0; j < count; j++) {
      const { parent } = at(joints, j);
      let least =
        parent === undefined
          ? Infinity
          : Math.min(rest[parent] as number, own[parent] as number);
      for (let other = 0; other < count; other++)
        if (other !== j && at(joints, other).parent === parent)
          least = Math.min(least, sub[other] as number);
      rest[j] = least;
      const apart = least - (sub[j] as number);
      past[j] = Math.sign(apart) * Math.sqrt(Math.abs(apart));
    }
    return past;
  }
}

/** Every vertex's joints and weights, four a vertex. The joints are numbered
 *  as `SkinJoint`s, and after them the half joints, one for each joint, in
 *  the same order (a joint with no parent never has one used). */
export interface SkinWeights {
  indices: Uint16Array;
  weights: Float32Array;
}

/** The way to weigh one place, into `indices` and `weights` from `offset`. */
function weigher(
  joints: readonly SkinJoint[],
  paints: readonly SkinPaint[],
  halves: boolean,
): (
  x: number,
  y: number,
  z: number,
  into: SkinWeights,
  offset: number,
) => void {
  const field = new SkinField(joints);
  const count = joints.length;
  const carried = new Float64Array(count);
  const share = new Float64Array(count);
  const totals = new Float64Array(count);
  const full = new Float64Array(count * 2);
  return (x, y, z, { indices, weights }, offset) => {
    const past = field.read(x, y, z);
    full.fill(0);
    // What goes past each joint, and each parent's total of it.
    totals.fill(0);
    let roots = 0;
    for (let j = 0; j < count; j++) {
      const { parent, blend = 0 } = at(joints, j);
      const reach = past[j] as number;
      const s =
        blend > 0 ? smooth(0.5 + reach / (2 * blend)) : reach >= 0 ? 1 : 0;
      share[j] = s;
      if (parent === undefined) roots += s;
      else
        totals[parent] =
          (totals[parent] as number) + (halves ? Math.min(1, 2 * s) : s);
    }
    for (let j = 0; j < count; j++) {
      const { parent } = at(joints, j);
      const s = share[j] as number;
      if (parent === undefined) carried[j] = s / roots;
      else {
        const from = carried[parent] as number;
        const scale = from / Math.max(1, totals[parent] as number);
        carried[j] = scale * (halves ? Math.max(0, 2 * s - 1) : s);
        if (halves) full[count + j] = scale * 2 * Math.min(s, 1 - s);
      }
      full[j] = (carried[j] as number) * (1 - Math.min(1, totals[j] as number));
    }
    for (const { joint, place, radius, amount } of paints) {
      const far = Math.hypot(x - place.x, y - place.y, z - place.z) / radius;
      const part = amount * (1 - smooth(2 * far - 1));
      if (!(part > 0)) continue;
      for (let slot = 0; slot < full.length; slot++)
        full[slot] = (full[slot] as number) * (1 - part);
      full[joint] = (full[joint] as number) + part;
    }
    // The four largest, the first of them taking what rounding leaves.
    let sum = 0;
    for (let k = 0; k < SKIN_INFLUENCES; k++) {
      let best = 0;
      for (let slot = 1; slot < full.length; slot++)
        if ((full[slot] as number) > (full[best] as number)) best = slot;
      const weight = full[best] as number;
      full[best] = 0;
      indices[offset + k] = weight > 0 ? best : 0;
      weights[offset + k] = weight;
      sum += weight;
    }
    let others = 0;
    for (let k = SKIN_INFLUENCES - 1; k > 0; k--) {
      weights[offset + k] = (weights[offset + k] as number) / sum;
      others += weights[offset + k] as number;
    }
    weights[offset] = 1 - others;
  };
}

/** The corners of a geometry, three a triangle. */
const cornersOf = (geometry: THREE.BufferGeometry): ArrayLike<number> =>
  geometry.index?.array ??
  Uint32Array.from(
    { length: geometry.getAttribute("position").count },
    (_, corner) => corner,
  );

/** How many places the width of a joint is read from, spread over all the
 *  edges that pass it, and how many halvings find where one does. */
const BLEND_SAMPLES = 64;
const BLEND_HALVINGS = 10;

/** Gives every joint with no `blend` the one its mesh asks for: as wide each
 *  way as the mesh is thick there, so that the inside of a right-angled bend
 *  is pressed together and does not fold over itself; and no more than
 *  `most`. The thickness is the middle one of the distances from the joint to
 *  where the mesh's edges pass it. Answers which joints the mesh passes. */
export function fitBlends(
  joints: SkinJoint[],
  geometries: readonly THREE.BufferGeometry[],
  spend: SkinSpend,
): boolean[] {
  const field = new SkinField(joints);
  const count = joints.length;
  const widths: number[][] = joints.map(() => []);
  for (const geometry of geometries) {
    const position = geometry.getAttribute("position");
    spend(position.count * (field.segments + count));
    const past = new Float32Array(position.count * count);
    for (let v = 0; v < position.count; v++)
      past.set(
        field.read(position.getX(v), position.getY(v), position.getZ(v)),
        v * count,
      );
    const corners = cornersOf(geometry);
    /** The corner each edge that passes a joint begins at, a joint each. */
    const passing: number[][] = joints.map(() => []);
    const endOf = (corner: number): number =>
      at(corners, corner % 3 === 2 ? corner - 2 : corner + 1);
    for (let corner = 0; corner < corners.length; corner++) {
      const a = at(corners, corner);
      const b = endOf(corner);
      for (let j = 0; j < count; j++) {
        const from = past[a * count + j] as number;
        const to = past[b * count + j] as number;
        if (from >= 0 !== to >= 0 && Number.isFinite(from - to))
          at(passing, j).push(corner);
      }
    }
    const before = new THREE.Vector3();
    const after = new THREE.Vector3();
    const middle = new THREE.Vector3();
    passing.forEach((edges, j) => {
      const step = Math.max(1, edges.length / BLEND_SAMPLES);
      for (let edge = 0; edge < edges.length; edge += step) {
        const corner = at(edges, Math.floor(edge));
        const a = at(corners, corner);
        const b = endOf(corner);
        const ahead = (past[a * count + j] as number) >= 0;
        before.fromBufferAttribute(position, ahead ? b : a);
        after.fromBufferAttribute(position, ahead ? a : b);
        spend(BLEND_HALVINGS * (field.segments + count));
        for (let halving = 0; halving < BLEND_HALVINGS; halving++) {
          middle.lerpVectors(before, after, 0.5);
          const reach = field.read(middle.x, middle.y, middle.z)[j] as number;
          (reach >= 0 ? after : before).copy(middle);
        }
        at(widths, j).push(after.distanceTo(at(joints, j).place));
      }
    });
  }
  return joints.map((joint, j) => {
    const seen = at(widths, j).sort((a, b) => a - b);
    const middle = seen[seen.length >> 1];
    joint.blend ??= Math.min(middle ?? joint.most / 2, joint.most);
    return middle !== undefined;
  });
}

/** An attribute that grows as vertices are added. */
interface Growing {
  name: string;
  size: number;
  values: number[];
}

/** `geometry` with more vertices where it bends, and the joints and weights
 *  of every one. A new vertex is in the middle of an edge, on the surface as
 *  it was: the shape at rest is the same shape. `halves` false leaves the
 *  half joints out, to compare with. `room` is told how many vertices there
 *  are before more are made. */
export function refineSkin(
  geometry: THREE.BufferGeometry,
  joints: readonly SkinJoint[],
  paints: readonly SkinPaint[],
  spend: SkinSpend,
  room: (vertices: number) => void,
  halves = true,
): THREE.BufferGeometry {
  const weigh = weigher(joints, paints, halves);
  // (A vertex costs its attributes too, however few bones it is measured to.)
  const segments = Math.max(
    16,
    joints.reduce((sum, each) => sum + each.segments.length, 0) +
      joints.length +
      paints.length,
  );
  const start = geometry.getAttribute("position").count;
  const attributes: Growing[] = Object.entries(geometry.attributes).map(
    ([name, attribute]) => {
      const values: number[] = [];
      for (let v = 0; v < attribute.count; v++)
        for (let k = 0; k < attribute.itemSize; k++)
          values.push(attribute.getComponent(v, k));
      return { name, size: attribute.itemSize, values };
    },
  );
  const places = defined(
    attributes.find(({ name }) => name === "position"),
    "a skin's positions",
  ).values;
  let count = start;
  let into: SkinWeights = {
    indices: new Uint16Array(start * SKIN_INFLUENCES),
    weights: new Float32Array(start * SKIN_INFLUENCES),
  };
  // A place is weighed on a grid a millionth of the mesh fine: the first and
  // the last side of a tube meet but for a rounding (the sine of a whole turn
  // is not quite 0), and an edge there must be cut on both sides or neither.
  const widest = places.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
  const grid = widest > 0 ? 2 ** (Math.ceil(Math.log2(widest)) - 20) : 1;
  const snapped = (value: number): number => Math.round(value / grid) * grid;
  const weighFrom = (first: number): void => {
    spend((count - first) * segments);
    for (let v = first; v < count; v++)
      weigh(
        snapped(places[v * 3] as number),
        snapped(places[v * 3 + 1] as number),
        snapped(places[v * 3 + 2] as number),
        into,
        v * SKIN_INFLUENCES,
      );
  };
  weighFrom(0);

  /** The share of two vertices' weight that is on different joints. */
  const apart = (a: number, b: number): number => {
    const { indices, weights } = into;
    let same = 0;
    for (let k = 0; k < SKIN_INFLUENCES; k++)
      for (let m = 0; m < SKIN_INFLUENCES; m++)
        if (
          indices[a * SKIN_INFLUENCES + k] === indices[b * SKIN_INFLUENCES + m]
        )
          same += Math.min(
            weights[a * SKIN_INFLUENCES + k] as number,
            weights[b * SKIN_INFLUENCES + m] as number,
          );
    return 1 - same;
  };
  const ends: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  /** Whether an edge passes through a painted place it is long beside. */
  const painted = (a: number, b: number): boolean => {
    if (paints.length === 0) return false;
    ends[0].fromArray(places, a * 3);
    ends[1].fromArray(places, b * 3);
    const length = ends[0].distanceTo(ends[1]);
    return paints.some(
      ({ place, radius }) =>
        length > radius / 2 &&
        distanceSq(place.x, place.y, place.z, ends) < radius * radius,
    );
  };

  let triangles: number[] = Array.from(cornersOf(geometry));
  let groups = geometry.groups.map((group) => ({ ...group }));
  for (let pass = 0; pass < REFINE_PASSES; pass++) {
    /** The new vertex on each edge looked at, or -1 for one left whole. */
    const middles = new Map<number, number>();
    const before = count;
    const middleOf = (a: number, b: number): number => {
      const key = Math.min(a, b) * before + Math.max(a, b);
      const known = middles.get(key);
      if (known !== undefined) return known;
      let made = -1;
      if (apart(a, b) > REFINE_SHARE || painted(a, b)) {
        made = count++;
        for (const { name, size, values } of attributes) {
          const middle = Array.from(
            { length: size },
            (_, k) =>
              ((values[a * size + k] as number) +
                (values[b * size + k] as number)) /
              2,
          );
          if (name === "normal") {
            const length = Math.hypot(...middle);
            // (Two that point opposite ways have no middle: the first's.)
            for (let k = 0; k < size; k++)
              middle[k] =
                length > 1e-6
                  ? (middle[k] as number) / length
                  : (values[Math.min(a, b) * size + k] as number);
          }
          // (As a buffer keeps it: what is measured is what is drawn.)
          for (const value of middle) values.push(Math.fround(value));
        }
      }
      middles.set(key, made);
      return made;
    };
    const next: number[] = [];
    const cut = (from: number, to: number): void => {
      for (let corner = from; corner + 2 < to; corner += 3) {
        const a = triangles[corner] as number;
        const b = triangles[corner + 1] as number;
        const c = triangles[corner + 2] as number;
        const ab = middleOf(a, b);
        const bc = middleOf(b, c);
        const ca = middleOf(c, a);
        divide(next, places, [a, b, c], [ab, bc, ca]);
      }
    };
    if (groups.length === 0) cut(0, triangles.length);
    else
      groups = groups.map((group) => {
        const first = next.length;
        cut(group.start, Math.min(triangles.length, group.start + group.count));
        return { ...group, start: first, count: next.length - first };
      });
    if (count === before) break;
    room(count);
    triangles = next;
    const grown: SkinWeights = {
      indices: new Uint16Array(count * SKIN_INFLUENCES),
      weights: new Float32Array(count * SKIN_INFLUENCES),
    };
    grown.indices.set(into.indices);
    grown.weights.set(into.weights);
    into = grown;
    weighFrom(before);
  }

  const result = new THREE.BufferGeometry();
  for (const { name, size, values } of attributes)
    result.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  result.setAttribute(
    "skinIndex",
    new THREE.Uint16BufferAttribute(into.indices, SKIN_INFLUENCES),
  );
  result.setAttribute(
    "skinWeight",
    new THREE.Float32BufferAttribute(into.weights, SKIN_INFLUENCES),
  );
  result.setIndex(triangles);
  for (const { start: first, count: length, materialIndex } of groups)
    result.addGroup(first, length, materialIndex);
  return result;
}

/** A triangle into `next`, as the pieces its cut edges make of it: `middles`
 *  are of the edges ab, bc and ca, -1 for one not cut. */
function divide(
  next: number[],
  places: readonly number[],
  corners: [number, number, number],
  middles: [number, number, number],
): void {
  const cuts = middles.filter((middle) => middle >= 0).length;
  if (cuts === 0) {
    next.push(...corners);
    return;
  }
  if (cuts === 3) {
    const [a, b, c] = corners;
    const [ab, bc, ca] = middles;
    next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    return;
  }
  // Turned so that ab is cut, and with two cuts bc as well.
  const turn =
    cuts === 1
      ? middles.findIndex((middle) => middle >= 0)
      : (middles.findIndex((middle) => middle < 0) + 1) % 3;
  const [a, b, c] = [0, 1, 2].map((k) => at(corners, (k + turn) % 3)) as [
    number,
    number,
    number,
  ];
  const ab = at(middles, turn);
  if (cuts === 1) {
    next.push(a, ab, c, ab, b, c);
    return;
  }
  const bc = at(middles, (turn + 1) % 3);
  const length = (p: number, q: number): number =>
    Math.hypot(
      ...[0, 1, 2].map(
        (k) => (places[p * 3 + k] as number) - (places[q * 3 + k] as number),
      ),
    );
  next.push(ab, b, bc);
  if (length(a, bc) <= length(ab, c)) next.push(a, ab, bc, a, bc, c);
  else next.push(a, ab, c, ab, bc, c);
}

// ── A skinned mesh as it stands ────────────────────────────────────────────

const isSkin = (object: THREE.Object3D): object is THREE.SkinnedMesh =>
  (object as THREE.SkinnedMesh).isSkinnedMesh === true;

/** Every skinned mesh of a tree. */
export function skinsOf(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const skins: THREE.SkinnedMesh[] = [];
  root.traverse((object) => {
    if (isSkin(object)) skins.push(object);
  });
  return skins;
}

/** What moves each joint's share of a skin, from the mesh's space at rest to
 *  its space now. The world matrices of both are read as they stand. */
function jointMatrices(mesh: THREE.SkinnedMesh): THREE.Matrix4[] {
  const back = mesh.matrixWorld.clone().invert();
  return mesh.skeleton.bones.map((bone, index) =>
    back
      .clone()
      .multiply(bone.matrixWorld)
      .multiply(at(mesh.skeleton.boneInverses, index))
      .multiply(mesh.bindMatrix),
  );
}

/** A skinned mesh's triangles as its bones have them now, in its own space:
 *  the places and the normals a viewer's graphics card works out, by the same
 *  sum. A normal that comes to nothing stays as it was at rest. */
export function posedGeometry(mesh: THREE.SkinnedMesh): THREE.BufferGeometry {
  const matrices = jointMatrices(mesh).map(({ elements }) => elements);
  const geometry = mesh.geometry.clone();
  const indices = geometry.getAttribute("skinIndex");
  const weights = geometry.getAttribute("skinWeight");
  geometry.deleteAttribute("skinIndex");
  geometry.deleteAttribute("skinWeight");
  const move = (
    attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
    w: 0 | 1,
  ): void => {
    for (let v = 0; v < attribute.count; v++) {
      const x = attribute.getX(v);
      const y = attribute.getY(v);
      const z = attribute.getZ(v);
      let [px, py, pz] = [0, 0, 0];
      for (let k = 0; k < SKIN_INFLUENCES; k++) {
        const weight = weights.getComponent(v, k);
        if (weight === 0) continue;
        const e = at(matrices, indices.getComponent(v, k));
        px += weight * (e[0] * x + e[4] * y + e[8] * z + e[12] * w);
        py += weight * (e[1] * x + e[5] * y + e[9] * z + e[13] * w);
        pz += weight * (e[2] * x + e[6] * y + e[10] * z + e[14] * w);
      }
      if (w === 0) {
        const length = Math.hypot(px, py, pz);
        if (!(length > 1e-9)) continue;
        px /= length;
        py /= length;
        pz /= length;
      }
      attribute.setXYZ(v, px, py, pz);
    }
  };
  move(geometry.getAttribute("position"), 1);
  if (geometry.hasAttribute("normal")) move(geometry.getAttribute("normal"), 0);
  geometry.boundingBox = null;
  geometry.boundingSphere = null;
  return geometry;
}

/** A skinned mesh as a plain one, standing where its bones have it now. It
 *  draws with the same material. */
export function posedMesh(mesh: THREE.SkinnedMesh): THREE.Mesh {
  const posed = new THREE.Mesh(posedGeometry(mesh), mesh.material);
  posed.name = mesh.name;
  posed.visible = mesh.visible;
  posed.castShadow = mesh.castShadow;
  posed.receiveShadow = mesh.receiveShadow;
  posed.userData = mesh.userData;
  posed.applyMatrix4(mesh.matrix);
  return posed;
}

/** A copy of a tree, whose skinned meshes follow the copy's own bones: an
 *  `Object3D.clone` leaves them on the bones of the tree it copied. */
export function cloneModel(root: THREE.Object3D): THREE.Object3D {
  const copy = root.clone();
  if (skinsOf(root).length === 0) return copy;
  const copies = new Map<THREE.Object3D, THREE.Object3D>();
  const pair = (from: THREE.Object3D, to: THREE.Object3D): void => {
    copies.set(from, to);
    from.children.forEach((child, index) =>
      pair(child, at(to.children, index)),
    );
  };
  pair(root, copy);
  const skeletons = new Map<THREE.Skeleton, THREE.Skeleton>();
  for (const skin of skinsOf(copy)) {
    const { skeleton } = skin;
    let own = skeletons.get(skeleton);
    if (!own) {
      own = new THREE.Skeleton(
        skeleton.bones.map((bone) => (copies.get(bone) ?? bone) as THREE.Bone),
        skeleton.boneInverses,
      );
      skeletons.set(skeleton, own);
    }
    skin.skeleton = own;
  }
  return copy;
}

/** `root` with every skinned mesh a plain one in the pose it stands in, for
 *  what cannot read a skin: `root` itself when it has none, else a copy.
 *  `dispose` releases what was made; the tree handed in is not changed. */
export function withPosedSkins(root: THREE.Object3D): {
  root: THREE.Object3D;
  dispose: () => void;
} {
  if (skinsOf(root).length === 0) return { root, dispose: () => undefined };
  const copy = cloneModel(root);
  copy.updateMatrixWorld(true);
  const made: THREE.BufferGeometry[] = [];
  let top = copy;
  for (const skin of skinsOf(copy)) {
    const posed = posedMesh(skin);
    made.push(posed.geometry);
    const { parent } = skin;
    if (parent) {
      parent.children[parent.children.indexOf(skin)] = posed;
      posed.parent = parent;
      skin.parent = null;
    } else top = posed;
  }
  return {
    root: top,
    dispose: () => made.forEach((geometry) => geometry.dispose()),
  };
}

/** The boxes of what each joint of a skin moves, at rest: for `skinBox`. */
const REACHES = new WeakMap<THREE.BufferGeometry, Map<number, THREE.Box3>>();

/** A `skinned` mesh of a script. three.js asks every mesh for its ball at
 *  every frame (what is out of sight, what is drawn first), and measures a
 *  `SkinnedMesh`'s by bending every vertex again on the processor: this one
 *  answers with the ball round `skinBox`, which reads none. */
export class ScriptSkin extends THREE.SkinnedMesh {
  override computeBoundingSphere(): void {
    const ball = new THREE.Sphere();
    skinBox(this, new THREE.Box3(), true).getBoundingSphere(ball);
    this.boundingSphere = ball;
  }
}

/** A box a skinned mesh is inside as it stands, in world space (or with
 *  `local` in the mesh's own), into `into`: every vertex is a weighted mean of
 *  where its joints take it, so it is within the boxes of what each joint
 *  moves. A little larger than the mesh, and read without reading a vertex,
 *  for what asks at many times. */
export function skinBox(
  mesh: THREE.SkinnedMesh,
  into: THREE.Box3,
  local = false,
): THREE.Box3 {
  const { geometry } = mesh;
  let reaches = REACHES.get(geometry);
  if (!reaches) {
    reaches = new Map();
    const position = geometry.getAttribute("position");
    const indices = geometry.getAttribute("skinIndex");
    const weights = geometry.getAttribute("skinWeight");
    const point = new THREE.Vector3();
    for (let v = 0; v < position.count; v++) {
      point.fromBufferAttribute(position, v);
      for (let k = 0; k < SKIN_INFLUENCES; k++) {
        if (!(weights.getComponent(v, k) > 0)) continue;
        const joint = indices.getComponent(v, k);
        let box = reaches.get(joint);
        if (!box) reaches.set(joint, (box = new THREE.Box3()));
        box.expandByPoint(point);
      }
    }
    REACHES.set(geometry, reaches);
  }
  const matrices = jointMatrices(mesh);
  into.makeEmpty();
  const box = new THREE.Box3();
  for (const [joint, reach] of reaches) {
    const matrix = at(matrices, joint);
    if (!local) matrix.premultiply(mesh.matrixWorld);
    into.union(box.copy(reach).applyMatrix4(matrix));
  }
  return into;
}
