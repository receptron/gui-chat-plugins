import { textureAssetToJson } from "@gui-chat-plugin/shapescript";
import { namedSurfaces } from "../textures";
import { ANI_ORIGIN } from "../ani";
import type { Shape } from "./shape";

// A fragment never travels in the HTTP request. Prefer a short owner-only
// draft reference. Anonymous models have no draft, so carry the script too.
export async function browserUrl(shape: Shape): Promise<string> {
  if (shape.url) return shape.url;
  const {
    title,
    script,
    source,
    time,
    camera,
    modelUrl,
    mapAsset,
    mapsUrl,
    partMaps,
  } = shape;
  const draft = shape.draft ?? shape.publish?.draft;
  const textures = Object.fromEntries(
    Object.entries(shape.textures ?? {})
      .filter(
        ([name]) =>
          !mapsUrl &&
          !Object.hasOwn(partMaps ?? {}, name) &&
          !(mapAsset && name === "texture.png"),
      )
      .map(([name, asset]) => [
        name,
        asset
          ? {
              ...textureAssetToJson(asset),
              ...(namedSurfaces.has(asset) ? { surface: true } : {}),
            }
          : null,
      ]),
  );
  const path = ANI_ORIGIN + "/movie/open" + (draft ? "/" + draft : "");
  if (
    draft &&
    !modelUrl &&
    !mapAsset &&
    !mapsUrl &&
    !camera &&
    !time &&
    !Object.keys(textures).length
  )
    return path;
  const payload = JSON.stringify({
    ...(draft ? {} : { title, script, source, stream: shape.stream }),
    time,
    camera,
    modelUrl,
    mapAsset,
    mapsUrl,
    // Owner-only drafts resolve imports from their saved, pinned versions.
    ...(draft ? {} : { partMaps }),
    textures,
  });
  const packed = new Blob([payload]);
  if (packed.size > MAX_PAYLOAD)
    throw Error("Model too large for a browser link.");
  const stream = packed.stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  if (bytes.length > 1_450_000)
    throw Error(
      "Model too large for a browser link. Present it with upload_texture and texture_id.",
    );
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return (
    path +
    (draft ? "?data#" : "#") +
    btoa(binary).replaceAll("+", "-").replaceAll("/", "_")
  );
}

export async function browserModel() {
  // Keep the fragment across sign-in in this tab only.
  const draft = location.pathname.split("/")[3];
  const key = "shape-movie-" + draft;
  const extra = location.search === "?data";
  const hash = location.hash.slice(1) || (extra && sessionStorage.getItem(key));
  if (extra && !hash)
    throw Error("Missing model data. Reopen this page from the View.");
  const data = hash ? await unpack(hash) : {};
  if (!draft && !hash) throw Error("Open this page from the Mulmo3D View.");
  const { textures, modelUrl, mapAsset, mapsUrl, partMaps, time, camera } =
    data;
  let model = data;
  if (draft) {
    if (!/^[a-zA-Z0-9]{12}$/.test(draft)) throw Error("Invalid draft.");
    const response = await fetch("/api/movie/" + draft, { cache: "no-store" });
    if (response.status === 401) {
      if (hash) sessionStorage.setItem(key, hash);
      return null;
    }
    if (!response.ok)
      throw Error(
        "Draft unavailable. Check your account or present the model again.",
      );
    model = await response.json();
    if (extra) sessionStorage.removeItem(key);
    if (hash && !location.hash) history.replaceState(null, "", "#" + hash);
  }
  if (typeof model.script !== "string") throw Error("Invalid model.");
  return {
    title: model.title,
    script: model.script,
    source: model.source,
    ...(model.stream ? { stream: model.stream } : {}),
    textures,
    // (An imported terrain part's archive, as the draft's pinned version
    // names it: a link with no fragment carries no address of its own.)
    modelUrl: model.modelUrl ?? modelUrl,
    mapAsset,
    mapsUrl,
    partMaps: model.partMaps ?? partMaps,
    time,
    camera,
  };
}

// 32 MiB decoded RGBA can reach 43 MiB as base64 before compression.
const MAX_PAYLOAD = 48 * 1024 * 1024;
async function unpack(hash: string) {
  if (hash.length > 2_000_000)
    throw Error("Open this page from the Mulmo3D View.");
  const raw = atob(hash.replaceAll("-", "+").replaceAll("_", "/"));
  const input = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  const reader = new Blob([input])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"))
    .getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_PAYLOAD) {
      await reader.cancel();
      throw Error("Model too large.");
    }
    chunks.push(value);
  }
  return JSON.parse(await new Blob(chunks).text());
}
