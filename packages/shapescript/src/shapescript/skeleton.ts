// What a script's `skeleton` blocks built: named bones, each a group inside
// its parent's, with where it rests. The converter (toThreeJS.ts) makes them,
// and a bone that moves is a track of the model's animation like any other
// (`pose.ts`), whose frame is the bone's rest: so nothing here is read at a
// seek. This is the part a reader of the model wants beside the motion: which
// bones there are, what holds which, and the rest each pose is turned from.

import type * as THREE from "three";

/** The most bones one `skeleton` has. */
export const MAX_SKELETON_BONES = 256;

/** One `bone` of a skeleton. */
export interface SkeletonBone {
  /** As written, and the only one of the name in its skeleton. */
  name: string;
  /** 1-based line of its keyword; absent in a tree not parsed from source. */
  line?: number;
  /** Where its parent is in the skeleton's `bones`, always before it: absent
   *  for a bone that stands in the skeleton itself. */
  parent?: number;
  /** The group it is in the model: what it carries and its child bones are
   *  in it, about its joint. */
  object: THREE.Object3D;
  /** Where it stands in its parent with no motion: a move and a turn, never a
   *  scale. Its `key` and `motion` lines are moves and turns from here. */
  rest: THREE.Matrix4;
  /** Whether it has `key` or `motion` lines of its own, or an `ik` turns
   *  it. */
  moves: boolean;
}

/** One `ik` of a skeleton, as it was worked out. */
export interface SkeletonIk {
  line?: number;
  /** The bone that is placed, and the two above it that are turned for it:
   *  each where it is in the skeleton's `bones`. */
  end: number;
  lower: number;
  upper: number;
  /** When it is locked, earliest first, and the bone each lock is on: absent
   *  for the skeleton's own space. */
  locks: { from: number; to: number; on?: number }[];
  /** The furthest its joint is from its place while a lock holds, at its
   *  keys and halfway between them, in the skeleton's units. */
  slip: number;
  /** How many keys each of the three bones was given. */
  keys: number;
}

/** One `skinned` block of a skeleton, as it was bound to its bones. */
export interface SkeletonSkin {
  line?: number;
  /** Its meshes, in the skeleton's group: `SkinnedMesh`es, or plain ones
   *  where none of its bones moves. */
  meshes: THREE.Mesh[];
  /** The bones it follows, each where it is in the skeleton's `bones`. */
  bones: number[];
  /** The joints it bends over, and half the length of the band about each. */
  bends: { bone: number; blend: number }[];
  /** Its vertices, and how many of them were added where it bends. */
  vertices: number;
  added: number;
}

/** One `skeleton` of a model. */
export interface ScriptSkeleton {
  line?: number;
  /** The group its bones are in. */
  object: THREE.Object3D;
  /** Every bone, a parent before its children. */
  bones: SkeletonBone[];
  /** Its `ik`s, in the order written: absent for a skeleton with none. */
  iks?: SkeletonIk[];
  /** Its `skinned` blocks, likewise. */
  skins?: SkeletonSkin[];
}

/** How many skeletons, and how many bones and `ik`s of one, a description
 *  names. */
const LISTED_SKELETONS = 4;
const LISTED_BONES = 64;
const LISTED_IKS = 8;
const LISTED_SKINS = 4;
const LISTED_BENDS = 12;

/** An `ik` in a few words: what it places, what it turns for that, and how
 *  still its locks are. */
function describeIk(ik: SkeletonIk, bones: readonly SkeletonBone[]): string {
  const { end, lower, upper, locks, slip } = ik;
  const called = (index: number): string => bones[index]?.name ?? "";
  const limb = `${called(end)} by ${called(upper)} and ${called(lower)}`;
  if (locks.length === 0) return `${limb}, no lock`;
  const on = [...new Set(locks.flatMap((lock) => lock.on ?? []))].map(called);
  const places =
    on.length === 0
      ? ""
      : ` (on ${on.slice(0, 4).join(", ")}${on.length > 4 ? ", …" : ""}${locks.some((lock) => lock.on === undefined) ? " and the ground" : ""})`;
  return `${limb}, ${locks.length} lock${locks.length === 1 ? "" : "s"}${places} held within ${Math.max(1e-4, Number(slip.toPrecision(2)))}`;
}

/** A skeleton's `ik`s in a sentence, or nothing for one with none. */
function describeIks({ iks, bones }: ScriptSkeleton): string {
  if (!iks) return "";
  const more = iks.length - LISTED_IKS;
  return ` IK: ${iks
    .slice(0, LISTED_IKS)
    .map((ik) => describeIk(ik, bones))
    .join("; ")}${more > 0 ? `; and ${more} more` : ""}.`;
}

/** A skeleton's skins in a sentence, or nothing for one with none: which
 *  joints each bends over and how wide, so that a joint the mesh does not
 *  reach, or one that bends too sharply, is seen. */
function describeSkins({ skins, bones }: ScriptSkeleton): string {
  if (!skins) return "";
  const said = skins.slice(0, LISTED_SKINS).map((skin) => {
    const { line, bends, vertices, added } = skin;
    const over = bends
      .slice(0, LISTED_BENDS)
      .map(
        ({ bone, blend }) =>
          `${bones[bone]?.name} (blend ${Number(blend.toPrecision(2))})`,
      )
      .join(", ");
    const more = bends.length - LISTED_BENDS;
    return `${line === undefined ? "" : `line ${line}, `}${vertices} vertices (${added} added to bend), ${bends.length === 0 ? "bends over no joint" : `bends at ${over}${more > 0 ? `, and ${more} more` : ""}`}`;
  });
  const more = skins.length - LISTED_SKINS;
  return ` Skinned: ${said.join("; ")}${more > 0 ? `; and ${more} more` : ""}.`;
}

/** The skeletons in sentences,for the agent that wrote the script: what is
 *  in what, so that a bone in the wrong place is seen. */
export function describeSkeletons(
  skeletons: readonly ScriptSkeleton[],
): string {
  const lines = skeletons.slice(0, LISTED_SKELETONS).map((skeleton) => {
    const { line, bones } = skeleton;
    const children = new Map<number | undefined, number[]>();
    bones.slice(0, LISTED_BONES).forEach(({ parent }, index) => {
      const beside = children.get(parent);
      if (beside) beside.push(index);
      else children.set(parent, [index]);
    });
    const tree = (parent?: number): string =>
      (children.get(parent) ?? [])
        .map((index) => {
          const held = tree(index);
          return `${bones[index]?.name}${held ? ` (${held})` : ""}`;
        })
        .join(", ");
    const moving = bones.filter(({ moves }) => moves).length;
    const more = bones.length - LISTED_BONES;
    return `Skeleton${line === undefined ? "" : ` (line ${line})`}: ${bones.length} bone${bones.length === 1 ? "" : "s"}, ${moving} with motion: ${tree()}${more > 0 ? `; and ${more} more` : ""}.${describeIks(skeleton)}${describeSkins(skeleton)}`;
  });
  const more = skeletons.length - LISTED_SKELETONS;
  if (more > 0)
    lines.push(`And ${more} more skeleton${more === 1 ? "" : "s"}.`);
  return lines.join("\n");
}
