// USDZ export of a ShapeScript model — the pure part, shared by the
// `exportShapeScriptUsdz` tool (server) and the View's Download menu (USDZ)
// (browser). It is browser-safe on purpose: three's `USDZExporter` needs a
// canvas only to bake TEXTURES, and a model is written without its textures,
// as `MeshStandardMaterial`s with plain colours, so no `document` is touched
// on either side. That is what lets one function serve both hosts and both ends.

import * as THREE from "three";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";
import { exportShapeScript, type ClipExportOptions } from "./model";
import {
  animationClipOf,
  USDZ_TIME_CODES_PER_SECOND,
  type SerialiseOptions,
} from "./clip";
import { withSharedResources } from "./share";
import { refractionOf, withoutRefraction } from "../shapescript/refraction";
import { cloneModel, skinsOf, withPosedSkins } from "../shapescript/skin";
import { withoutTextures } from "../shapescript/textures";
import { usdzSkins } from "./usdzSkin";
import { refuseVrm } from "../shapescript/vrm";

/** The MIME type a `.usdz` is served / downloaded as (Apple's registration). */
export const USDZ_MIME_TYPE = "model/vnd.usdz+zip";

/** The extension a USDZ archive carries. */
export const USDZ_EXTENSION = ".usdz";

/** Serialise an already-built Three.js object tree to a USDZ archive.
 *
 *  `quickLookCompatible` lets Apple's AR Quick Look open the file, which is the
 *  main reason anyone wants USDZ; the flag costs nothing elsewhere.
 *
 *  A shape placed many times is written once, as it is in a GLB (`./share`):
 *  the exporter keeps one geometry file per geometry OBJECT and one material
 *  per material object, and every prim that draws them refers to those.
 *
 *  With a `clip` (the tree's motion, `samplePoseClip`) each prim that moves
 *  has time samples on its translate, orient and scale in place of one
 *  matrix, and the stage says where its time starts and ends, at
 *  `USDZ_TIME_CODES_PER_SECOND`. A channel that does not move is the value
 *  the tree stands at.
 *
 *  A `skinned` mesh is bent by a USD skeleton in a file with a clip
 *  (`./usdzSkin`), and is the plain mesh of the pose it stands in in a still
 *  one.
 *
 *  The format has no refraction: glass that bends what is behind it is
 *  written see-through by its opacity, as `material glass` is. */
export async function sceneToUsdz(
  object: THREE.Object3D,
  { clip }: SerialiseOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  refuseVrm(object, "USDZ");
  // No picture is written, as in a GLB: a textured shape is written in its
  // plain colour, from a copy, so a tree that is on screen keeps its pictures
  // while this is awaited.
  const posed = clip
    ? { root: object, dispose: () => undefined }
    : withPosedSkins(object);
  const plain = withoutTextures(posed.root);
  // The clip is tied to the copy before any mesh of it is split by colour:
  // until then the copy has the shape of the tree handed in.
  let animation: THREE.AnimationClip | undefined;
  const { root, dispose } = withPlainColours(plain.root, (copy) => {
    if (clip) animation = animationClipOf(clip, object, copy);
  });
  try {
    const exporter = new USDZExporter();
    const withSkins =
      animation && skinsOf(root).length > 0
        ? usdzSkins(root, animation, USDZ_TIME_CODES_PER_SECOND)
        : undefined;
    const buffer = await withSharedResources(root, (shared) =>
      exporter.parseAsync(
        shared,
        animation
          ? {
              quickLookCompatible: true,
              animations: [animation],
              animationFrameRate: USDZ_TIME_CODES_PER_SECOND,
            }
          : { quickLookCompatible: true },
      ),
    );
    return withSkins ? withSkins(buffer) : new Uint8Array(buffer);
  } finally {
    dispose();
    plain.dispose();
    posed.dispose();
  }
}

/** Colour precision when grouping faces: three decimals tell colours apart
 *  without splitting one colour over float noise. */
const COLOUR_KEY_SCALE = 1000;

/** A copy of the tree in which every vertex-coloured mesh — a `mesh { }` of
 *  coloured polygons, a `minkowski` result — is split into one mesh per
 *  colour with that colour on a plain material. The exporter writes vertex
 *  colours as `displayColor`, but Quick Look and most USD viewers shade with
 *  the material's `diffuseColor`, which is white under vertex colours, so a
 *  coloured model came out white. Glass that refracts is made see-through by
 *  its opacity (`withoutRefraction`). Geometries and materials created here are
 *  released by `dispose`; the originals are shared and untouched. */
function withPlainColours(
  object: THREE.Object3D,
  copied: (copy: THREE.Object3D) => void,
): {
  root: THREE.Object3D;
  dispose: () => void;
} {
  // Wrapped so a vertex-coloured mesh handed in on its own has a parent to be
  // swapped out of.
  const copy = cloneModel(object);
  copied(copy);
  const root = new THREE.Group().add(copy);
  const created: { dispose(): void }[] = [];
  const meshes: THREE.Mesh[] = [];
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (
      mesh.isMesh &&
      mesh.geometry.hasAttribute("color") &&
      (mesh.material as THREE.Material & { vertexColors?: boolean })
        .vertexColors
    )
      meshes.push(mesh);
  });
  for (const mesh of meshes) {
    const replacement = new THREE.Group();
    replacement.name = mesh.name;
    replacement.visible = mesh.visible;
    replacement.position.copy(mesh.position);
    replacement.quaternion.copy(mesh.quaternion);
    replacement.scale.copy(mesh.scale);
    // The exporter reads each node's local matrix as it stands, so build it now.
    replacement.updateMatrix();
    for (const part of splitByColour(mesh)) {
      created.push(part.geometry, part.material as THREE.Material);
      replacement.add(part);
    }
    // Anything parented to the mesh stays in the tree, under the group.
    for (const child of [...mesh.children]) replacement.add(child);
    mesh.parent?.add(replacement);
    mesh.parent?.remove(mesh);
  }
  const plain = new Map<THREE.Material, THREE.Material>();
  const plainOf = (material: THREE.Material): THREE.Material => {
    if (!refractionOf(material)) return material;
    let made = plain.get(material);
    if (!made) {
      made = withoutRefraction(material as THREE.MeshPhysicalMaterial);
      plain.set(material, made);
      created.push(made);
    }
    return made;
  };
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(plainOf)
      : plainOf(mesh.material);
  });
  return { root, dispose: () => created.forEach((item) => item.dispose()) };
}

/** One mesh per distinct face colour. A polygon's vertices normally share one
 *  colour; a face whose vertices differ (`polygon { color red point a color
 *  blue point b … }`) gets the mean of the three, since a plain material has
 *  no gradient and the exporter's vertex colours are what viewers ignore. */
function splitByColour(mesh: THREE.Mesh): THREE.Mesh[] {
  const source = mesh.geometry.index
    ? mesh.geometry.toNonIndexed()
    : mesh.geometry;
  const colours = source.getAttribute("color");
  const groups = new Map<string, { colour: THREE.Color; faces: number[] }>();
  for (let face = 0; face * 3 < colours.count; face++) {
    const colour = faceColour(colours, face);
    const key = colour
      .toArray()
      .map((c) => Math.round(c * COLOUR_KEY_SCALE))
      .join(",");
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { colour, faces: [] }));
    group.faces.push(face);
  }
  const base = mesh.material as THREE.MeshStandardMaterial;
  const parts = [...groups.values()].map(({ colour, faces }) => {
    const geometry = facesOf(source, faces);
    const material = base.clone();
    material.vertexColors = false;
    material.color.copy(base.color).multiply(colour);
    const skin = mesh as THREE.SkinnedMesh;
    if (!skin.isSkinnedMesh) return new THREE.Mesh(geometry, material);
    const part = new THREE.SkinnedMesh(geometry, material);
    part.bind(skin.skeleton, skin.bindMatrix);
    return part;
  });
  if (source !== mesh.geometry) source.dispose();
  return parts;
}

/** The mean of a face's three vertex colours. */
function faceColour(
  colours: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  face: number,
): THREE.Color {
  const colour = new THREE.Color(0, 0, 0);
  for (let v = 0; v < 3; v++)
    colour.add(
      new THREE.Color(
        colours.getX(face * 3 + v),
        colours.getY(face * 3 + v),
        colours.getZ(face * 3 + v),
      ),
    );
  return colour.multiplyScalar(1 / 3);
}

/** The listed faces of a non-indexed geometry, every attribute but colour. */
function facesOf(
  source: THREE.BufferGeometry,
  faces: readonly number[],
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    if (name === "color") continue;
    const size = attribute.itemSize;
    const array = new Float32Array(faces.length * 3 * size);
    faces.forEach((face, i) => {
      for (let v = 0; v < 3; v++)
        for (let k = 0; k < size; k++)
          array[(i * 3 + v) * size + k] = attribute.getComponent(
            face * 3 + v,
            k,
          );
    });
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(array, size));
  }
  return geometry;
}

/** Parse, evaluate and export one ShapeScript source as a USDZ archive. */
export function shapeScriptToUsdz(
  script: string,
  options: ClipExportOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  return exportShapeScript(script, sceneToUsdz, options, false, async (root) =>
    (await import("./texturedUsdz")).texturedUsdz(root),
  );
}
