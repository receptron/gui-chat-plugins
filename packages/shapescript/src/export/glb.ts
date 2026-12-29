// GLB (binary glTF) export of a ShapeScript model — the format the web, game
// engines and most 3D tools read natively. Like the USDZ exporter it is
// browser-safe: three's `GLTFExporter` reaches for a canvas only to bake
// textures. We write mapped pictures and opt-in baked maps as PNGs and
// otherwise use plain colours (`withoutTextures`). It
// is Node-safe too, by way of one shim (below): the exporter merges its
// buffers through `FileReader`, which browsers have and Node does not.
// Vertex-coloured meshes (a `mesh { }` of coloured polygons, a `minkowski`
// result) need no splitting here: glTF carries them as `COLOR_0`, which
// viewers multiply into the material as the spec requires.

import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { exportShapeScript, type ClipExportOptions } from "./model";
import { animationClipOf, type SerialiseOptions } from "./clip";
import { withSharedResources } from "./share";
import { cloneModel, withPosedSkins } from "../shapescript/skin";
import { isMapped, withoutTextures } from "../shapescript/textures";
import { encodeRgbaPng } from "./png";
import { isFlatToon, toonOf } from "../shapescript/toon";
import { refuseVrm } from "../shapescript/vrm";

/** The MIME type a `.glb` is served / downloaded as (Khronos' registration). */
export const GLB_MIME_TYPE = "model/gltf-binary";

/** The extension a binary glTF carries. */
export const GLB_EXTENSION = ".glb";

/** The two `FileReader` calls `GLTFExporter` makes, on top of `Blob`, which
 *  Node has had as a global since 18. Installed only where `FileReader` is
 *  missing, so a browser keeps its own; a server-side host calling
 *  `sceneToGlb` otherwise rejects with a `ReferenceError` (codex on #3171). */
class BlobFileReader {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob): void {
    void blob.arrayBuffer().then((buffer) => this.finish(buffer));
  }
  readAsDataURL(blob: Blob): void {
    void blob
      .arrayBuffer()
      .then((buffer) =>
        this.finish(
          `data:${blob.type};base64,${bytesToBase64(new Uint8Array(buffer))}`,
        ),
      );
  }
  private finish(result: ArrayBuffer | string): void {
    this.result = result;
    this.onloadend?.();
  }
}

/** Base64 without `Buffer`, so the shim stays runtime-neutral. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function ensureFileReader(): void {
  const scope = globalThis as { FileReader?: unknown };
  if (scope.FileReader === undefined) scope.FileReader = BlobFileReader;
}

/** Serialise an already-built Three.js object tree to a GLB. A shape placed
 *  many times is written once: every node that draws it points at the one
 *  mesh (`./share`). The tree itself is as it was when this returns.
 *
 *  With a `clip` (the tree's motion, `samplePoseClip`) the file has one
 *  animation as well: a sampler each for the translation, the rotation and
 *  the scale of each node that moves, going evenly between samples
 *  (`LINEAR`). The nodes stand as the tree stands.
 *
 *  A `skinned` mesh is a glTF skin in a file with a clip: the mesh as its
 *  bones rest, with four joints and weights a vertex, and the nodes of its
 *  bones as the joints. In a still file it is the plain mesh it is in the
 *  pose it stands in, which every reader draws. */
export async function sceneToGlb(
  object: THREE.Object3D,
  { clip }: SerialiseOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  return writeGlb(object, clip, false);
}

/** A static model whose base colours have already been baked to sRGB
 *  RGBA8 DataTextures. Like glTF, the bake puts v=0 in the first row. */
export async function sceneToTexturedGlb(
  root: THREE.Object3D,
): Promise<Uint8Array<ArrayBuffer>> {
  return writeGlb(root, undefined, true);
}

async function writeGlb(
  object: THREE.Object3D,
  clip: SerialiseOptions["clip"],
  baked: boolean,
): Promise<Uint8Array<ArrayBuffer>> {
  refuseVrm(object, "GLB");
  ensureFileReader();
  const exporter = new GLTFExporter();
  const posed = clip
    ? { root: object, dispose: () => undefined }
    : withPosedSkins(object);
  const plain = baked
    ? { root: posed.root, dispose: () => undefined }
    : withoutTextures(posed.root, { keepMapped: true });
  // The pictures a shape's own coordinates lay (an `animeHead`'s) are kept:
  // each is written as the PNG it is, by this file's own writer, so the
  // exporter never asks for a canvas.
  const mapped = withoutMapsOf(plain.root, baked);
  // Head patches share pixels. Baked maps may sample the same pixels differently.
  const written = new Map<
    THREE.Texture | Uint8Array | Uint8ClampedArray,
    number
  >();
  // The exporter names a skin's first joint as the node that holds them all,
  // which it is not where two bodies stand side by side. The name is optional.
  exporter.register((writer) => ({
    afterParse() {
      const { json } = writer as unknown as {
        json: { skins?: { skeleton?: number }[] };
      };
      for (const skin of json.skins ?? []) delete skin.skeleton;
    },
    async writeMaterialAsync(material: THREE.Material, def: GltfMaterial) {
      const map = mapped.pictures.get(material);
      if (!map) return;
      const picture = map.image as {
        data: Uint8Array | Uint8ClampedArray;
        width: number;
        height: number;
      };
      if (
        baked &&
        (!(map as THREE.DataTexture).isDataTexture ||
          map.flipY ||
          map.colorSpace !== THREE.SRGBColorSpace ||
          map.format !== THREE.RGBAFormat ||
          map.type !== THREE.UnsignedByteType ||
          !(
            picture.data instanceof Uint8Array ||
            picture.data instanceof Uint8ClampedArray
          ) ||
          picture.data.length !== picture.width * picture.height * 4)
      )
        throw new Error(
          "Baked GLB maps require an sRGB RGBA8 DataTexture with flipY=false",
        );
      const parts = writer as unknown as GltfWriter;
      const { json } = parts;
      // The same pixels (a head and the patches of its face that move) are
      // one image and one texture, written once.
      const key = baked ? map : picture.data;
      let index = written.get(key);
      if (index === undefined) {
        const png = await encodeRgbaPng(
          picture.data,
          picture.width,
          picture.height,
        );
        const bufferView = await parts.processBufferViewImage(
          new Blob([png], { type: "image/png" }),
        );
        const images = (json.images ??= []);
        const samplers = (json.samplers ??= []);
        const textures = (json.textures ??= []);
        const source = images.push({ mimeType: "image/png", bufferView }) - 1;
        // Linear, mipmapped, repeating round the head and clamped at the
        // crown and the chin.
        const sampler = baked
          ? parts.processSampler(map)
          : samplers.push({
              magFilter: 9729,
              minFilter: 9987,
              wrapS: 10497,
              wrapT: 33071,
            }) - 1;
        index = textures.push({ sampler, source }) - 1;
        written.set(key, index);
      }
      // A flat picture (a face's) is written unlit, as the viewers show it:
      // its texture as it is, with no shadow across a cheek or a patch.
      const toon = toonOf(material);
      if (toon && isFlatToon(toon)) {
        (def.extensions ??= {}).KHR_materials_unlit = {};
        const used = (parts.extensionsUsed ??= {});
        used.KHR_materials_unlit = true;
      }
      const pbr = (def.pbrMetallicRoughness ??= {});
      pbr.baseColorTexture = { index };
      if (!baked)
        pbr.baseColorFactor = [1, 1, 1, pbr.baseColorFactor?.[3] ?? 1];
    },
  }));
  try {
    const result = await withSharedResources(mapped.root, (shared) =>
      exporter.parseAsync(
        shared,
        clip
          ? {
              binary: true,
              animations: [animationClipOf(clip, object, mapped.root)],
            }
          : { binary: true },
      ),
    );
    return new Uint8Array(result as ArrayBuffer);
  } finally {
    mapped.dispose();
    plain.dispose();
    posed.dispose();
  }
}

/** The parts of a glTF writer a plugin of this file reaches. */
interface GltfWriter {
  processSampler(map: THREE.Texture): number;
  processBufferViewImage(blob: Blob): Promise<number>;
  extensionsUsed?: Record<string, boolean>;
  json: {
    images?: object[];
    samplers?: object[];
    textures?: object[];
  };
}

/** A glTF material as `writeMaterial` is given it. */
interface GltfMaterial {
  extensions?: Record<string, object>;
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    baseColorTexture?: { index: number };
  };
}

/** Take the maps off copies of the materials so the exporter never tries
 *  to draw them on a canvas. Keep each map by the copy that used it. */
function withoutMapsOf(
  root: THREE.Object3D,
  baked: boolean,
): {
  root: THREE.Object3D;
  pictures: Map<THREE.Material, THREE.Texture>;
  dispose: () => void;
} {
  const pictures = new Map<THREE.Material, THREE.Texture>();
  const mapOf = (material: THREE.Material) => {
    const standard = material as THREE.MeshStandardMaterial;
    return (baked ? standard.isMeshStandardMaterial : isMapped(material))
      ? standard.map
      : null;
  };
  let any = false;
  root.traverse((object) => {
    const { material } = object as Partial<THREE.Mesh>;
    any ||= [material ?? []].flat().some(mapOf);
  });
  if (!any) return { root, pictures, dispose: () => undefined };
  const copy = cloneModel(root);
  const copies = new Map<THREE.Material, THREE.Material>();
  const plainOf = (material: THREE.Material): THREE.Material => {
    const map = mapOf(material);
    if (!map) return material;
    let made = copies.get(material);
    if (!made) {
      const standard = material as THREE.MeshStandardMaterial;
      made = standard.clone();
      (made as THREE.MeshStandardMaterial).map = null;
      // (Named apart: materials alike in content are written once, and this
      // one's picture is not alike another's.)
      made.name = `picture ${pictures.size + 1}`;
      pictures.set(made, map);
      copies.set(material, made);
    }
    return made;
  };
  copy.traverse((object) => {
    const mesh = object as Partial<THREE.Mesh>;
    if (!mesh.material) return;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(plainOf)
      : plainOf(mesh.material);
  });
  return {
    root: copy,
    pictures,
    dispose: () => copies.forEach((material) => material.dispose()),
  };
}

/** Parse, evaluate and export one ShapeScript source as a GLB. */
export function shapeScriptToGlb(
  script: string,
  options: ClipExportOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  return exportShapeScript(
    script,
    sceneToGlb,
    options,
    "mapped",
    sceneToTexturedGlb,
  );
}
