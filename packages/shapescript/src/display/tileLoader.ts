import { animationOf } from "../shapescript/pose";
import type { Object3D } from "three";
import type { Tile, TileLevel } from "./tileStream";
import { bindGeometry, parseShapeScript } from "../shapescript/parser";
import {
  geometryLiteral,
  MAX_GEOMETRY_BYTES,
} from "../shapescript/binaryGeometry";
import {
  MAX_TEXTURE_BYTES,
  MAX_TEXTURE_SIZE,
  type TextureAsset,
} from "../shapescript/textures";
import { astToThreeJS, sceneInfoOf } from "../shapescript/toThreeJS";
import { disposeObject3D } from "../shapescript/dispose";

async function read(
  url: URL,
  limit: number,
  signal: AbortSignal,
  fetcher: typeof fetch,
) {
  signal.throwIfAborted();
  const response = await fetcher(url.href, {
    signal,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok || response.redirected || !response.body)
    throw Error("Tile asset unavailable: " + url.pathname);
  const reader = response.body.getReader();
  const pieces: Uint8Array[] = [];
  let size = 0;
  try {
    if (Number(response.headers.get("content-length")) > limit)
      throw Error("Tile asset exceeds byte budget");
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.length;
      if (size > limit) throw Error("Tile asset exceeds byte budget");
      pieces.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let pos = 0;
  for (const piece of pieces) {
    bytes.set(piece, pos);
    pos += piece.length;
  }
  return bytes;
}

async function pixels(
  bytes: Uint8Array<ArrayBuffer>,
  width: number,
  height: number,
  signal: AbortSignal,
) {
  const h = new DataView(bytes.buffer);
  // Verify PNG signature, first chunk type and dimensions before any decoder
  // can allocate a bitmap larger than the stream reserved.
  if (
    bytes.length < 33 ||
    h.getUint32(0) !== 0x89504e47 ||
    h.getUint32(4) !== 0x0d0a1a0a ||
    h.getUint32(8) !== 13 ||
    h.getUint32(12) !== 0x49484452 ||
    h.getUint32(16) !== width ||
    h.getUint32(20) !== height
  )
    throw Error("Tile PNG header or dimensions do not match manifest");
  const image = await createImageBitmap(
    new Blob([bytes], { type: "image/png" }),
    { imageOrientation: "none" },
  );
  try {
    signal.throwIfAborted();
    if (image.width !== width || image.height !== height)
      throw Error("Tile bitmap dimensions do not match manifest");
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Tile texture requires a 2D canvas");
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    image.close();
  }
}

/** Resolve only files below a trusted manifest's directory. An embedded
 * demo may supply a fetcher for local files without network access. */
export function tileLoader(base: URL, fetcher: typeof fetch = fetch) {
  const directory = new URL(".", base);
  if (
    !["https:", "http:"].includes(directory.protocol) &&
    !(directory.protocol === "file:" && fetcher !== fetch)
  )
    throw Error("Unsupported tile manifest URL");
  function asset(path: string) {
    if (
      typeof path !== "string" ||
      path
        .split("/")
        .some(
          (item) =>
            !item ||
            item === "." ||
            item === ".." ||
            /[^A-Za-z0-9._-]/.test(item),
        )
    )
      throw Error("Invalid tile asset path");
    const url = new URL(path, directory);
    if (
      url.origin !== directory.origin ||
      !url.pathname.startsWith(directory.pathname)
    )
      throw Error("Invalid tile asset path");
    return url;
  }
  return async (
    _tile: Tile,
    level: TileLevel,
    signal: AbortSignal,
  ): Promise<Object3D> => {
    const maps = Object.entries(level.textures ?? {});
    const files = Object.entries(level.geometry ?? {});
    let decoded = 0;
    for (const [, { file, width, height }] of maps) {
      asset(file);
      if (
        ![width, height].every(
          (n) => Number.isInteger(n) && n > 0 && n <= MAX_TEXTURE_SIZE,
        )
      )
        throw Error("Invalid tile texture dimensions");
      decoded += width * height * 4;
    }
    if (decoded > MAX_TEXTURE_BYTES)
      throw Error("Tile textures exceed pixel budget");
    for (const [, file] of files) asset(file);
    const source = new TextDecoder("utf-8", { fatal: true }).decode(
      await read(asset(level.script), 200000, signal, fetcher),
    );
    let remaining = MAX_GEOMETRY_BYTES;
    const slots = new Map<string, string>();
    for (const [name, file] of files) {
      const bytes = await read(asset(file), remaining, signal, fetcher);
      remaining -= bytes.length;
      slots.set(name, geometryLiteral(bytes));
    }
    const ast = parseShapeScript(bindGeometry(source, slots, 23_000_000));
    const textures: Record<string, TextureAsset> = Object.create(null);
    for (const [name, { file, width, height }] of maps) {
      textures[name] = await pixels(
        await read(asset(file), 4_000_000, signal, fetcher),
        width,
        height,
        signal,
      );
    }
    signal.throwIfAborted();
    const group = astToThreeJS(ast, { textures });
    if (animationOf(group)?.duration) {
      disposeObject3D(group);
      throw Error("Tiles must contain static geometry");
    }
    const info = sceneInfoOf(group);
    if (
      info.warnings.length ||
      info.textures?.some((name) => !textures[name])
    ) {
      disposeObject3D(group);
      throw Error(info.warnings[0] ?? "Undeclared tile texture");
    }
    return group;
  };
}
