// GLB (binary glTF) export of a ShapeScript model — the format the web, game
// engines and most 3D tools read natively. Like the USDZ exporter it is
// browser-safe: three's `GLTFExporter` reaches for a canvas only to bake
// textures, and a model is written without its textures, in plain colours
// (`withoutTextures`). It
// is Node-safe too, by way of one shim (below): the exporter merges its
// buffers through `FileReader`, which browsers have and Node does not.
// Vertex-coloured meshes (a `mesh { }` of coloured polygons, a `minkowski`
// result) need no splitting here: glTF carries them as `COLOR_0`, which
// viewers multiply into the material as the spec requires.

import type * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { exportShapeScript, type ClipExportOptions } from "./model";
import { animationClipOf, type SerialiseOptions } from "./clip";
import { withSharedResources } from "./share";
import { withPosedSkins } from "../shapescript/skin";
import { withoutTextures } from "../shapescript/textures";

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
  ensureFileReader();
  const exporter = new GLTFExporter();
  // No picture is written: baking one takes a canvas, which a server has
  // not, so a textured shape is written in its plain colour everywhere. From
  // a copy: the tree handed in may be on screen while this is awaited.
  const posed = clip
    ? { root: object, dispose: () => undefined }
    : withPosedSkins(object);
  const plain = withoutTextures(posed.root);
  // The exporter names a skin's first joint as the node that holds them all,
  // which it is not where two bones stand side by side. The name is optional.
  exporter.register((writer) => ({
    afterParse() {
      const { json } = writer as unknown as {
        json: { skins?: { skeleton?: number }[] };
      };
      for (const skin of json.skins ?? []) delete skin.skeleton;
    },
  }));
  try {
    const result = await withSharedResources(plain.root, (shared) =>
      exporter.parseAsync(
        shared,
        clip
          ? {
              binary: true,
              animations: [animationClipOf(clip, object, plain.root)],
            }
          : { binary: true },
      ),
    );
    return new Uint8Array(result as ArrayBuffer);
  } finally {
    plain.dispose();
    posed.dispose();
  }
}

/** Parse, evaluate and export one ShapeScript source as a GLB. */
export function shapeScriptToGlb(
  script: string,
  options: ClipExportOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  return exportShapeScript(script, sceneToGlb, options);
}
