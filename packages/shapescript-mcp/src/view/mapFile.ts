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

export async function loadMapAsset(ref: MapAsset, fetcher = fetch) {
  if (
    !/^https:\/\/[a-z0-9.-]+\/api\/textures\/(?:[a-f0-9]{32}\?token=[a-f0-9]{32}|[A-Za-z0-9]{10}\/permanent\/[a-f0-9]{32}-\d+-\d+-\d+\.png)$/.test(
      ref.url,
    )
  )
    throw Error("Invalid texture link");
  const response = await fetcher(ref.url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
  }).catch(() => {
    throw Error("Texture download failed");
  });
  if (
    response.status !== 200 ||
    response.headers.get("content-type") !== "image/png"
  )
    throw Error(
      ref.url.includes("/permanent/")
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
    if (total > 16_000_000) {
      await reader.cancel();
      throw Error("Texture download exceeds the size limit");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const map = await decodePng(bytes, {
    maxSide: MOST_PICTURE_SIDE,
    maxPixels: MOST_PICTURE_PIXELS,
  });
  if (
    map.width !== ref.width ||
    map.height !== ref.height ||
    crc32(map.data) !== ref.checksum
  )
    throw Error("Uploaded texture did not match the validated pixels");
  return map;
}
