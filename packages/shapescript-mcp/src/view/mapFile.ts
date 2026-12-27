import {
  MAX_TEXTURE_BYTES,
  type TextureAssets,
} from "@gui-chat-plugin/shapescript";
import { readMapIndex, unpackMaps } from "../mapBundle";
import { fetchFile, MOST_MAP_BYTES, FILE_TIMEOUT_MS } from "../files";
import {
  picturesIn,
  MOST_PICTURE_PIXELS,
  MOST_PICTURE_SIDE,
} from "../pictures";
import { crc32, decodePng } from "../png";

export type MapFile = { fileId: string; width: number; height: number };
export type FileBridge = {
  getFileDownloadUrl?: (input: {
    fileId: string;
  }) => Promise<{ downloadUrl: string }>;
};

export async function loadMapFile(
  ref: MapFile,
  host: FileBridge | undefined,
  fetcher = fetch,
  progress?: (stage: string, bytes?: number) => void,
) {
  progress?.("file-api");
  if (!host?.getFileDownloadUrl) throw Error("ChatGPT file API unavailable");
  if (typeof ref.fileId !== "string" || !ref.fileId)
    throw Error("Missing texture file ID");
  const { downloadUrl } = await host
    .getFileDownloadUrl({ fileId: ref.fileId })
    .catch(() => {
      throw Error("ChatGPT could not issue a texture download URL");
    });
  progress?.("download");
  const bytes = await fetchFile(
    downloadUrl,
    (url, init) =>
      fetcher(url, {
        ...init,
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
      }),
    FILE_TIMEOUT_MS,
    MOST_MAP_BYTES,
  );
  progress?.("decode", bytes.byteLength);
  const map = await decodePng(bytes, {
    maxSide: MOST_PICTURE_SIDE,
    maxPixels: MOST_PICTURE_PIXELS,
  });
  progress?.("dimensions");
  if (map.width !== ref.width || map.height !== ref.height)
    throw Error("ChatGPT texture dimensions differ from the validated PNG");
  return map;
}

export type MapInput = { width: number; height: number; checksum: number };

export function mapData(input: unknown): unknown {
  const pictures = (input as { textures?: unknown } | null)?.textures;
  return Array.isArray(pictures)
    ? pictures.find((entry) => entry?.name === "texture.png")?.data
    : undefined;
}

export async function loadMapInput(ref: MapInput, data: unknown) {
  if (typeof data !== "string" || !data)
    throw Error("texture.png Base64 missing from tool input");
  const read = await picturesIn([{ name: "texture.png", data }]);
  if (!read.ok) throw Error(read.message);
  const map = read.assets["texture.png"];
  if (!map || map.width !== ref.width || map.height !== ref.height)
    throw Error("texture.png input dimensions differ from the validated PNG");
  if (crc32(map.data) !== ref.checksum)
    throw Error("texture.png input checksum differs from the validated PNG");
  return map;
}

export type MapAsset = MapInput & { url: string };

function validateMapUrl(url: string) {
  if (
    !/^https:\/\/[a-z0-9.-]+\/api\/textures\/(?:[a-f0-9]{32}\?token=[a-f0-9]{32}|[A-Za-z0-9]{10}\/permanent\/[a-f0-9]{32}-\d+-\d+-\d+\.png|[A-Za-z0-9]{10}\/permanent\/[a-f0-9]{32}\.maps\/(?:0|[1-9]\d*)\.png)$/.test(
      url,
    )
  )
    throw Error("Invalid texture link");
}

async function readBytes(
  url: string,
  fetcher: typeof fetch,
  mime: string,
  limit: number,
) {
  const response = await fetcher(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
  }).catch(() => {
    throw Error("Texture download failed");
  });
  if (response.status !== 200 || response.headers.get("content-type") !== mime)
    throw Error(
      url.includes("/permanent/")
        ? "Shared texture unavailable. Reload the model."
        : "Texture unavailable or expired. Upload the original image again.",
    );
  // A proxy may omit Content-Length. Bound the stream itself and verify
  // the full PNG and decoded pixels independently of transport headers.
  const reader = response.body?.getReader();
  if (!reader) throw Error("Empty texture download");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw Error("Texture download exceeds the size limit");
    }
    chunks.push(value);
  }
  if (chunks.length === 1 && chunks[0]) return chunks[0];
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function loadMapAsset(ref: MapAsset, fetcher = fetch) {
  validateMapUrl(ref.url);
  const map = await decodePng(
    await readBytes(ref.url, fetcher, "image/png", 16_000_000),
    { maxSide: MOST_PICTURE_SIDE, maxPixels: MOST_PICTURE_PIXELS },
  );
  if (
    map.width !== ref.width ||
    map.height !== ref.height ||
    crc32(map.data) !== ref.checksum
  )
    throw Error("Uploaded texture did not match the validated pixels");
  return map;
}

export const MAP_BUDGET = MAX_TEXTURE_BYTES;
export const pixelBytes = (textures: TextureAssets = {}) =>
  Object.values(textures).reduce((n, t) => n + t.data.byteLength, 0);

export async function loadMapsBundle(
  url: string,
  fetcher = fetch,
  remaining = MAP_BUDGET,
) {
  if (
    typeof url !== "string" ||
    !/^https:\/\/[a-z0-9.-]+\/api\/textures\/[A-Za-z0-9]{10}\/permanent\/[a-f0-9]{32}\.maps$/.test(
      url,
    )
  )
    throw Error("Invalid texture bundle link");
  const bytes = await readBytes(
    url,
    fetcher,
    "application/octet-stream",
    36 * 1024 * 1024,
  );
  const index = readMapIndex(bytes);
  if (!index) {
    const maps = unpackMaps(bytes);
    if (pixelBytes(maps) > remaining) throw Error("Texture budget exceeded");
    return maps;
  }
  // Never fetch a URL supplied by the manifest. Each PNG belongs to this
  // immutable work and is addressed by its ordinal in the validated index.
  return loadSlots(
    index.map((entry, i) => ({
      name: entry.name,
      url: url + "/" + i + ".png",
      expected: entry,
    })),
    remaining,
    fetcher,
  );
}

type Slot = { name: string; url: string; expected: MapInput | undefined };
async function loadSlots(slots: Slot[], budget: number, fetcher: typeof fetch) {
  let remaining = Math.min(budget, MAP_BUDGET);
  const required = slots.reduce(
    (n, { expected }) =>
      n + (expected ? expected.width * expected.height * 4 : 4),
    0,
  );
  if (!Number.isFinite(remaining) || required > remaining)
    throw Error("Texture budget exceeded by imported pixels");
  const maps: Record<string, Awaited<ReturnType<typeof decodePng>>> = {};
  // Overlap two PNG downloads, but inflate only one at a time. The next
  // decode can only use the remaining bytes, even if a header was forged.
  for (let i = 0; i < slots.length; i += 2) {
    const pair = slots.slice(i, i + 2);
    const files = await Promise.all(
      pair.map(async (slot) => ({
        ...slot,
        bytes: await readBytes(slot.url, fetcher, "image/png", 16_000_000),
      })),
    );
    for (const { name, expected, bytes } of files) {
      const map = await decodePng(bytes, {
        maxSide: MOST_PICTURE_SIDE,
        maxPixels: Math.min(MOST_PICTURE_PIXELS, remaining / 4),
      });
      if (
        expected &&
        (map.width !== expected.width ||
          map.height !== expected.height ||
          crc32(map.data) !== expected.checksum)
      )
        throw Error("Invalid part texture: " + name);
      maps[name] = map;
      remaining -= map.data.byteLength;
    }
  }
  return maps;
}

export async function loadPartMaps(
  urls: Record<string, string>,
  remaining = MAP_BUDGET,
  fetcher = fetch,
) {
  const entries = Object.entries(urls);
  if (
    Array.isArray(urls) ||
    entries.length < 1 ||
    typeof urls !== "object" ||
    entries.some(
      ([name, url]) =>
        !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/.test(name) ||
        typeof url !== "string",
    )
  )
    throw Error("Invalid part texture slots");
  return loadSlots(
    entries.map(([name, url]) => {
      validateMapUrl(url);
      const match = /-(\d+)-(\d+)-(\d+)\.png$/.exec(url);
      return {
        name,
        url,
        expected: match
          ? {
              width: Number(match[1]),
              height: Number(match[2]),
              checksum: Number(match[3]),
            }
          : undefined,
      };
    }),
    remaining,
    fetcher,
  );
}
