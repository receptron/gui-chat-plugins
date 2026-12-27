import type { TextureAssets } from "@gui-chat-plugin/shapescript";
import {
  checkMapEntries,
  packMaps,
  readMapIndex,
  unpackMaps,
  type MapEntry,
} from "./mapBundle";
import { sharedViewMap, storageKey } from "./sharedMap";
import { publishedTexture } from "./partsApi";
import type { TextureStore } from "./upload";
import { encodePng } from "./render";
import { crc32 } from "./png";

type Image = { key: string; id: string };
export type ImportedMaps = {
  assets: TextureAssets;
  urls: Record<string, string>;
};

// Metadata is attached only to imported placeholders. It never crosses the
// JSON boundary or extends the lifetime of the request.
const links = new WeakMap<
  TextureAssets[string],
  { key: string; checksum: number }
>();
export const pinnedImage = (asset?: TextureAssets[string]) =>
  asset && links.get(asset);

export async function copyImage(store: TextureStore, from: string, to: string) {
  from = storageKey(from);
  if (store.copyPublished) return store.copyPublished(from, to);
  const png = await store.shared(from);
  if (!png) throw Error("Missing published part texture.");
  await store.publish(to, png);
}

// Like CLI check, the server needs dimensions and lengths for validation,
// not a separate RGBA buffer per map. Never transmit or store these pixels.
function dimensions(entries: MapEntry[]): TextureAssets {
  const blank = new Uint8Array(
    entries.reduce((m, e) => Math.max(m, e.width * e.height * 4), 0),
  );
  return Object.fromEntries(
    entries.map(({ name, width, height }) => [
      name,
      { width, height, data: blank.subarray(0, width * height * 4) },
    ]),
  );
}
export async function loadMaps(
  env: { textureStore?: TextureStore; animation?: unknown },
  images: Map<string, Image>,
): Promise<ImportedMaps> {
  const store = env.textureStore;
  if (!store) throw Error("Part texture storage unavailable.");
  const urls: Record<string, string> = Object.create(null);
  const entries = Array.from(images, ([name, image]) => {
    const { url, width, height, checksum } = sharedViewMap(
      store.origin,
      image.id,
      image.key,
    );
    urls[name] = url;
    return { name, width, height, checksum };
  });
  checkMapEntries(entries);
  if (!env.animation) {
    const assets = dimensions(entries);
    for (const { name, checksum } of entries) {
      const image = images.get(name),
        asset = assets[name];
      if (image && asset) links.set(asset, { key: image.key, checksum });
    }
    return { assets, urls };
  }
  const assets: Record<string, TextureAssets[string]> = Object.create(null);
  for (const [name, image] of images)
    assets[name] = (await publishedTexture(store, image)).asset;
  return { assets, urls };
}
export function savedMaps(bytes: Uint8Array) {
  const index = readMapIndex(bytes);
  return index ? dimensions(index) : unpackMaps(bytes);
}
export async function publishMaps(
  store: TextureStore,
  key: string,
  assets: TextureAssets,
  separate = false,
): Promise<MapEntry[] | undefined> {
  const entries = Object.entries(assets);
  if (
    !separate &&
    !entries.some(([, asset]) => pinnedImage(asset)) &&
    entries.reduce((n, [, a]) => n + a.data.byteLength, 0) <= 32 * 1024 * 1024
  ) {
    await store.publish(key, packMaps(assets));
    return;
  }
  const maps: MapEntry[] = [];
  for (const [name, asset] of entries) {
    const { width, height, data } = asset;
    const source = pinnedImage(asset);
    const child = key + "/" + maps.length + ".png";
    if (source) await copyImage(store, source.key, child);
    else
      await store.publish(
        child,
        await encodePng(
          new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
          width,
          height,
          4,
        ),
      );
    const checksum = source?.checksum ?? crc32(data);
    maps.push({ name, width, height, checksum });
  }
  const index = new TextEncoder().encode(JSON.stringify({ version: 2, maps }));
  readMapIndex(index);
  await store.publish(key, index);
  return maps;
}
