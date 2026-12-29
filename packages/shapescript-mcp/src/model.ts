import {
  MAX_GLB_BYTES,
  validatePhysicsUpload,
} from "@gui-chat-plugin/shapescript";
import { loadModelAsset, isPhysics, isZip } from "./modelAsset";
import { FILE_INPUT, fileObject, fetchFile } from "./files";
import type { TextureStore } from "./upload";

export const modelHelp =
  'For an attached GLB, call upload_model once. Use model "model.glb" { size 1 } and pass model_id on each check, presentation, render and share (even with draft). Keep its original origin and axes. Size multiplies the original dimensions. Position, orientation and name are optional. Wrap in animate for motion. Share only with permission to publish the entire file. For LiDAR terrain ZIP use upload_model and the same model_id workflow with terrain { heightMap "height.f32" surfaceMap "surface.u8" } on separate lines. Sharing publishes the entire archive including routing. For a CLI .physics take, upload_model once, then pass model_id with the original physics block on check, present and share. Obtain permission to publish the full take.';
export const modelTool = {
  name: "upload_model",
  title: "Upload a GLB, .physics take or terrain ZIP",
  description:
    modelHelp +
    " Signed in, private for 24 hours. Supply file or raw base64. One .physics JSON, terrain ZIP or self-contained static glTF 2.0 GLB up to 12 MB, 500k triangles, embedded PNG/JPEG. No skins, morphs, compression or external resources. Embedded animation clips are ignored.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      file: { ...FILE_INPUT, required: ["download_url"] },
      base64: { type: "string", maxLength: 16_000_000 },
    },
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: true,
    idempotentHint: false,
  },
  _meta: { "openai/fileParams": ["file"] },
};

export async function uploadModel(
  args: Record<string, unknown>,
  store: TextureStore,
  owner: string,
  fetcher?: typeof fetch,
) {
  if ((args.file === undefined) === (args.base64 === undefined))
    throw Error("Supply one GLB, .physics or ZIP file or base64.");
  if (!(await store.allow(owner))) throw Error("Upload rate limit reached.");
  let bytes: Uint8Array;
  if (args.file !== undefined) {
    const file = fileObject(args.file, "file", false);
    if (typeof file === "string") throw Error(file);
    bytes = await fetchFile(
      file.download_url,
      fetcher,
      undefined,
      MAX_GLB_BYTES,
      "glb",
    );
  } else {
    if (typeof args.base64 !== "string" || args.base64.length > 16_000_000)
      throw Error("Expected GLB, .physics or ZIP Base64 up to 12 MB decoded.");
    bytes = Uint8Array.from(atob(args.base64), (c) => c.charCodeAt(0));
  }
  const assets = await loadModelAsset(bytes, false);
  const take = assets.get("scene.physics");
  if (take) validatePhysicsUpload(take.userData.physicsBake);
  const zip = isZip(bytes),
    physics = isPhysics(bytes);
  return {
    model_id: await store.save(
      owner,
      bytes,
      physics ? "physics" : zip ? "zip" : "glb",
    ),
    name: physics ? "scene.physics" : zip ? "terrain.zip" : "model.glb",
    bytes: bytes.length,
  };
}
