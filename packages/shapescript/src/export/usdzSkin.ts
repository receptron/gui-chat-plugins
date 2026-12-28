// A `skinned` mesh in a USDZ that plays, as USD's own skeleton (UsdSkel).
// three's `USDZExporter` writes a `SkinnedMesh` as the mesh it is at rest and
// knows nothing of its bones, so what bends it is added to the archive it
// made: the mesh's joints and weights, a `Skeleton` beside it, and a
// `SkelAnimation` with where every joint is at every time.
//
// The joints are the objects from the skeleton's group down to each bone, the
// groups between them too, so that each has the one place and turn its object
// has, and a player going from one time to the next turns a joint as it turns
// the rigid shapes the bone carries.

import * as THREE from "three";
import {
  strFromU8,
  strToU8,
  unzipSync,
  zipSync,
} from "three/examples/jsm/libs/fflate.module.js";
import { at, defined } from "../shapescript/at";
import { SKIN_INFLUENCES, skinsOf } from "../shapescript/skin";

/** The most joint placements (a joint at a time) one file's skeletons hold:
 *  each is some sixty characters of it. */
export const MAX_USDZ_JOINT_SAMPLES = 400_000;

/** The archive's file three writes the scene in. */
const MODEL = "model.usda";
/** What each skinned mesh is called while it is written, so that its prim can
 *  be found again: the exporter keeps these letters. */
const PRIM = "shapescriptSkin";

const number = (value: number): string =>
  Number.isFinite(value) ? String(Number(value.toPrecision(7))) : "0";
const tuple = (values: readonly number[]): string =>
  `(${values.map(number).join(", ")})`;
const matrixText = ({ elements: e }: THREE.Matrix4): string =>
  `( ${[0, 4, 8, 12].map((row) => tuple(e.slice(row, row + 4))).join(", ")} )`;

/** One object's placements over a clip, read from its tracks. */
interface JointMotion {
  position: (time: number) => readonly number[];
  quaternion: (time: number) => readonly number[];
  scale: (time: number) => readonly number[];
  times: readonly number[];
}

function motionOf(
  object: THREE.Object3D,
  clip: THREE.AnimationClip,
): JointMotion {
  const times = new Set<number>();
  const read = (
    name: "position" | "quaternion" | "scale",
  ): ((time: number) => readonly number[]) => {
    const track = clip.tracks.find(
      (each) => each.name === `${object.uuid}.${name}`,
    );
    if (!track) {
      const still = object[name].toArray() as number[];
      return () => still;
    }
    for (const time of track.times) times.add(time);
    const along = (
      track as unknown as {
        createInterpolant(): THREE.Interpolant;
      }
    ).createInterpolant();
    return (time) => Array.from(along.evaluate(time) as ArrayLike<number>);
  };
  return {
    position: read("position"),
    quaternion: read("quaternion"),
    scale: read("scale"),
    times: [...times],
  };
}

/** The objects from the one that holds both the mesh and its bones down to
 *  each bone, a parent before what it holds. */
function jointObjects(mesh: THREE.SkinnedMesh): THREE.Object3D[] {
  const holders = new Set<THREE.Object3D>();
  for (let up = mesh.parent; up; up = up.parent) holders.add(up);
  const joints = new Set<THREE.Object3D>();
  for (const bone of mesh.skeleton.bones) {
    const path: THREE.Object3D[] = [];
    for (
      let each: THREE.Object3D | null = bone;
      each && !holders.has(each);
      each = each.parent
    )
      path.unshift(each);
    for (const each of path) joints.add(each);
  }
  return [...joints];
}

/** The text of a mesh's `Skeleton` and its animation. */
function skeletonText(
  mesh: THREE.SkinnedMesh,
  joints: readonly THREE.Object3D[],
  names: readonly string[],
  clip: THREE.AnimationClip,
  fps: number,
  spend: (samples: number) => void,
): string {
  const { bones, boneInverses } = mesh.skeleton;
  const list = `[${names.map((name) => `"${name}"`).join(", ")}]`;
  const bind = joints.map((joint) => {
    const bone = bones.indexOf(joint as THREE.Bone);
    return bone < 0
      ? new THREE.Matrix4()
      : at(boneInverses, bone).clone().invert();
  });
  const rest = joints.map((joint) =>
    new THREE.Matrix4().compose(joint.position, joint.quaternion, joint.scale),
  );
  const motions = joints.map((joint) => motionOf(joint, clip));
  const times = [
    ...new Set([0, ...motions.flatMap((each) => each.times)]),
  ].sort((a, b) => a - b);
  spend(times.length * joints.length);
  const samples = (
    type: string,
    name: "position" | "quaternion" | "scale",
    write: (values: readonly number[]) => string,
  ): string =>
    `${type}.timeSamples = {\n${times
      .map(
        (time) =>
          `${number(time * fps)}: [${motions.map((motion) => write(motion[name](time))).join(", ")}],`,
      )
      .join("\n")}\n}`;
  return `def Skeleton "Skeleton" (
prepend apiSchemas = ["SkelBindingAPI"]
)
{
uniform token[] joints = ${list}
uniform matrix4d[] bindTransforms = [${bind.map(matrixText).join(", ")}]
uniform matrix4d[] restTransforms = [${rest.map(matrixText).join(", ")}]
rel skel:animationSource = <Motion>

def SkelAnimation "Motion"
{
uniform token[] joints = ${list}
${samples("float3[] translations", "position", tuple)}
${samples("quatf[] rotations", "quaternion", ([x = 0, y = 0, z = 0, w = 1]) => tuple([w, x, y, z]))}
${samples("half3[] scales", "scale", tuple)}
}
}
`;
}

/** What binds the points of a mesh to the skeleton beside it. */
function bindingText(
  mesh: THREE.SkinnedMesh,
  joints: readonly THREE.Object3D[],
): string {
  const slots = mesh.skeleton.bones.map((bone) => joints.indexOf(bone));
  const indices = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  const slotList: number[] = [];
  const weightList: string[] = [];
  for (let v = 0; v < indices.count; v++)
    for (let k = 0; k < SKIN_INFLUENCES; k++) {
      slotList.push(at(slots, indices.getComponent(v, k)));
      weightList.push(number(weights.getComponent(v, k)));
    }
  return `matrix4d primvars:skel:geomBindTransform = ${matrixText(mesh.bindMatrix)}
int[] primvars:skel:jointIndices = [${slotList.join(", ")}] (
elementSize = ${SKIN_INFLUENCES}
interpolation = "vertex"
)
float[] primvars:skel:jointWeights = [${weightList.join(", ")}] (
elementSize = ${SKIN_INFLUENCES}
interpolation = "vertex"
)
rel skel:skeleton = <../Skeleton>
`;
}

/** Name every skinned mesh of `root` (a copy of the model: its names are
 *  changed) so that its prim is found in what the exporter writes. Answers
 *  what adds the skeletons to that archive. */
export function usdzSkins(
  root: THREE.Object3D,
  clip: THREE.AnimationClip,
  fps: number,
): (archive: ArrayBuffer | Uint8Array) => Uint8Array<ArrayBuffer> {
  const skins = skinsOf(root);
  let samples = 0;
  const spend = (more: number): void => {
    samples += more;
    if (samples > MAX_USDZ_JOINT_SAMPLES)
      throw new Error(
        `This motion is too much to write as a USDZ with a skeleton: its joints take ${samples} placements or more, and the most is ${MAX_USDZ_JOINT_SAMPLES}. A GLB holds each bone's motion apart and may fit; or export a still pose (\`time\`) instead.`,
      );
  };
  const written = skins.map((mesh, index) => {
    mesh.name = `${PRIM}${index}`;
    const joints = jointObjects(mesh);
    const names: string[] = [];
    joints.forEach((joint, slot) => {
      const parent = joint.parent ? joints.indexOf(joint.parent) : -1;
      const own = `j${slot}_${joint.name.replace(/[^A-Za-z0-9_]/g, "")}`;
      names.push(parent < 0 ? own : `${at(names, parent)}/${own}`);
    });
    return {
      skeleton: skeletonText(mesh, joints, names, clip, fps, spend),
      binding: bindingText(mesh, joints),
      many: Array.isArray(mesh.material) && mesh.material.length > 1,
    };
  });
  return (archive) => {
    const files = unzipSync(new Uint8Array(archive));
    let text = strFromU8(defined(files[MODEL], "the archive's model"));
    const put = (from: string, to: string, after = 0): number => {
      const place = text.indexOf(from, after);
      if (place < 0) throw new Error(`Internal error: no ${from} in a USDZ`);
      text = text.slice(0, place) + to + text.slice(place + from.length);
      return place;
    };
    // What bends is under a `SkelRoot`, and the scene is the one there is.
    put('def Xform "Scene"', 'def SkelRoot "Scene"');
    written.forEach(({ skeleton, binding, many }, index) => {
      const name = `def Xform "${PRIM}${index}"`;
      const prim = put(name, name);
      const body = (from: number): number => {
        const open = text.indexOf("\n", text.indexOf("{", from));
        if (open < 0)
          throw new Error("Internal error: a USDZ prim has no body");
        return open + 1;
      };
      if (many) {
        // Its mesh is written here, a subset of the faces to each material.
        const mesh = 'def Mesh "Geometry"';
        const inner = body(
          put(
            mesh,
            `${mesh} (\nprepend apiSchemas = ["SkelBindingAPI"]\n)`,
            prim,
          ),
        );
        text = text.slice(0, inner) + binding + text.slice(inner);
      }
      // Else in a file of its own, which every character of its shape shares:
      // what is this one's goes over it.
      const over = many
        ? ""
        : `over "Geometry" (\nprepend apiSchemas = ["SkelBindingAPI"]\n)\n{\n${binding}}\n`;
      const first = body(prim);
      text = text.slice(0, first) + over + skeleton + text.slice(first);
    });
    files[MODEL] = strToU8(text);
    return packed(files);
  };
}

/** The archive again, each file's bytes beginning at a multiple of 64, as a
 *  USDZ's must, and none compressed. */
export function packed(
  files: Record<string, Uint8Array>,
): Uint8Array<ArrayBuffer> {
  const aligned: Parameters<typeof zipSync>[0] = {};
  let offset = 0;
  // The model first: the first file is the one a reader opens.
  const names = [MODEL, ...Object.keys(files).filter((name) => name !== MODEL)];
  for (const name of names) {
    const file = defined(files[name], name);
    // A local header is 30 bytes and the name, and an extra field 4 more.
    const header = offset + 30 + name.length + 4;
    const pad = (64 - (header % 64)) % 64;
    aligned[name] = [file, { extra: { 12345: new Uint8Array(pad) } }];
    offset = header + pad + file.length;
  }
  return new Uint8Array(zipSync(aligned, { level: 0, mtime: new Date() }));
}
