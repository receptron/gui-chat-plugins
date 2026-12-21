// A PNG read into the pixels the engine draws (`TextureAsset`), for pictures a
// host hands the server in a tool call: bytes a stranger may have written, so
// every size is checked against what is allowed before a byte is inflated, the
// inflated size is capped at what the header says it must be, and what is
// wrong is said in a sentence. No DOM and no dependency: the inflating is the
// platform's own (`DecompressionStream`: Workers, Node, browsers).
import type { TextureAsset } from "@gui-chat-plugin/shapescript";

const CRC = new Uint32Array(256).map((_, n) => {
  let value = n;
  for (let k = 0; k < 8; k++)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

/** The CRC-32 a PNG chunk ends with. */
export function crc32(bytes: Uint8Array | Uint8ClampedArray): number {
  let value = 0xffffffff;
  for (const byte of bytes)
    value = (CRC[(value ^ byte) & 0xff] as number) ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

/** What a picture may be before it is read: the longest side, and the most
 *  pixels (a 2048 × 2048 picture is more than a worker should inflate for a
 *  face). */
export interface PngLimits {
  maxSide: number;
  maxPixels: number;
}

/** A picture that cannot be read, and why. */
export class PngError extends Error {
  override readonly name = "PngError";
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** Samples a pixel has, by PNG colour type. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** The bit depths each colour type may have. */
const DEPTHS: Record<number, number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

/** The inflated bytes of `packed` (a zlib stream), which must be exactly
 *  `size` long: a stream that would be longer is stopped, not read. */
async function inflate(packed: Uint8Array, size: number): Promise<Uint8Array> {
  const stream = new Blob([packed as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"));
  const reader = stream.getReader();
  const out = new Uint8Array(size);
  let at = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > size) {
        await reader.cancel();
        throw new PngError("its pixel data is longer than its header says");
      }
      out.set(value, at);
      at += value.length;
    }
  } catch (cause) {
    if (cause instanceof PngError) throw cause;
    throw new PngError("its pixel data is not valid (it does not inflate)");
  }
  if (at !== size)
    throw new PngError("its pixel data is shorter than its header says");
  return out;
}

/** The PNG `bytes` as pixels: RGBA, a byte each, from the top row. Refused,
 *  with the reason, when it is not a PNG, is not whole, is interlaced, or is
 *  past `limits`. */
export async function decodePng(
  bytes: Uint8Array,
  limits: PngLimits,
): Promise<TextureAsset> {
  if (bytes.length < 33 || SIGNATURE.some((byte, at) => bytes[at] !== byte))
    throw new PngError("it is not a PNG file (the signature is wrong)");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let header:
    | {
        width: number;
        height: number;
        depth: number;
        type: number;
        interlace: number;
      }
    | undefined;
  let palette: Uint8Array | undefined;
  let transparent: Uint8Array | undefined;
  const parts: Uint8Array[] = [];
  let packedBytes = 0;
  let ended = false;
  while (at + 12 <= bytes.length && !ended) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (length > bytes.length - at - 12)
      throw new PngError("it is cut short (a chunk runs past its end)");
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (
      view.getUint32(at + 8 + length) !==
      crc32(bytes.subarray(at + 4, at + 8 + length))
    )
      throw new PngError(`it is damaged (the ${type} chunk's check fails)`);
    if (type === "IHDR") {
      if (length !== 13 || header) throw new PngError("its header is wrong");
      const hv = new DataView(body.buffer, body.byteOffset, 13);
      header = {
        width: hv.getUint32(0),
        height: hv.getUint32(4),
        depth: body[8] as number,
        type: body[9] as number,
        interlace: body[12] as number,
      };
      const { width, height } = header;
      if (width < 1 || height < 1)
        throw new PngError("it has no pixels (its size is 0)");
      if (width > limits.maxSide || height > limits.maxSide)
        throw new PngError(
          `it is ${width} × ${height} pixels, and the most is ${limits.maxSide} on a side`,
        );
      if (width * height > limits.maxPixels)
        throw new PngError(
          `it is ${width} × ${height} pixels, and the most is ${limits.maxPixels} pixels`,
        );
      if (
        !(header.type in CHANNELS) ||
        !DEPTHS[header.type]?.includes(header.depth)
      )
        throw new PngError(
          "its colour type or bit depth is not one PNG allows",
        );
      if (body[10] !== 0 || body[11] !== 0)
        throw new PngError("its compression or filter method is unknown");
      if (header.interlace !== 0)
        throw new PngError(
          "it is interlaced (Adam7), which is not read: save it without interlacing",
        );
    } else if (!header) {
      throw new PngError("it does not begin with its header");
    } else if (type === "PLTE") {
      if (length % 3 !== 0 || length === 0 || length > 768)
        throw new PngError("its palette is wrong");
      palette = body;
    } else if (type === "tRNS") {
      transparent = body;
    } else if (type === "IDAT") {
      packedBytes += length;
      if (packedBytes > bytes.length)
        throw new PngError("its pixel data is wrong");
      parts.push(body);
    } else if (type === "IEND") ended = true;
    at += 12 + length;
  }
  if (!header || !ended || parts.length === 0)
    throw new PngError("it is cut short (no pixel data, or no end)");
  const { width, height, depth, type: colour } = header;
  if (colour === 3 && !palette)
    throw new PngError("it has no palette for its colours");
  const channels = CHANNELS[colour] as number;
  const bitsPerPixel = channels * depth;
  const rowBytes = Math.ceil((width * bitsPerPixel) / 8);
  const packed = new Uint8Array(packedBytes);
  let offset = 0;
  for (const part of parts) {
    packed.set(part, offset);
    offset += part.length;
  }
  const raw = await inflate(packed, (rowBytes + 1) * height);
  // Undo each row's filter, in place.
  const step = Math.max(1, bitsPerPixel >> 3);
  const rows = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (rowBytes + 1)] as number;
    const line = raw.subarray(y * (rowBytes + 1) + 1, (y + 1) * (rowBytes + 1));
    const out = rows.subarray(y * rowBytes, (y + 1) * rowBytes);
    const up =
      y > 0 ? rows.subarray((y - 1) * rowBytes, y * rowBytes) : undefined;
    if (filter > 4) throw new PngError("a row has a filter PNG does not have");
    for (let x = 0; x < rowBytes; x++) {
      const left = x >= step ? (out[x - step] as number) : 0;
      const above = up ? (up[x] as number) : 0;
      const corner = up && x >= step ? (up[x - step] as number) : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = above;
      else if (filter === 3) predicted = (left + above) >> 1;
      else if (filter === 4) {
        const p = left + above - corner;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - above);
        const pc = Math.abs(p - corner);
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? above : corner;
      }
      out[x] = ((line[x] as number) + predicted) & 0xff;
    }
  }
  // To RGBA, 8 bits.
  const data = new Uint8Array(width * height * 4);
  const max = (1 << Math.min(depth, 8)) - 1;
  const sample = (row: Uint8Array, index: number): number => {
    // The `index`th sample of a row, as it is in 0..2^depth-1 (16-bit: the
    // high byte, which is all 8 bits can show).
    if (depth === 8) return row[index] as number;
    if (depth === 16) return row[index * 2] as number;
    const bit = index * depth;
    return ((row[bit >> 3] as number) >> (8 - depth - (bit & 7))) & max;
  };
  const keyOf =
    transparent && (colour === 0 || colour === 2)
      ? Array.from({ length: channels }, (_, c) =>
          depth === 16
            ? (transparent[c * 2] as number)
            : (transparent[c * 2 + 1] as number),
        )
      : undefined;
  for (let y = 0; y < height; y++) {
    const row = rows.subarray(y * rowBytes, (y + 1) * rowBytes);
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      let r: number;
      let g: number;
      let b: number;
      let a = 255;
      if (colour === 3) {
        const index = sample(row, x);
        const pal = palette as Uint8Array;
        if (index * 3 + 2 >= pal.length)
          throw new PngError("a pixel names a colour past its palette");
        [r, g, b] = [
          pal[index * 3],
          pal[index * 3 + 1],
          pal[index * 3 + 2],
        ] as [number, number, number];
        if (transparent && index < transparent.length)
          a = transparent[index] as number;
      } else if (colour === 0 || colour === 4) {
        const grey = sample(row, x * channels);
        const scaled = depth < 8 ? Math.round((grey * 255) / max) : grey;
        r = g = b = scaled;
        if (colour === 4) a = sample(row, x * channels + 1);
        else if (keyOf && grey === (keyOf[0] as number)) a = 0;
      } else {
        r = sample(row, x * channels);
        g = sample(row, x * channels + 1);
        b = sample(row, x * channels + 2);
        if (colour === 6) a = sample(row, x * channels + 3);
        else if (keyOf && r === keyOf[0] && g === keyOf[1] && b === keyOf[2])
          a = 0;
      }
      data[to] = r;
      data[to + 1] = g;
      data[to + 2] = b;
      data[to + 3] = a;
    }
  }
  return { width, height, data };
}

/** `asset` made smaller, its shape kept, until it holds at most `maxPixels`
 *  pixels (a box average, so a thin line is not lost): `asset` itself when it
 *  already does. */
export function fitPixels(
  asset: TextureAsset,
  maxPixels: number,
): TextureAsset {
  const { width, height, data } = asset;
  if (width * height <= maxPixels) return asset;
  const scale = Math.sqrt(maxPixels / (width * height));
  const w = Math.max(1, Math.floor(width * scale));
  const h = Math.max(1, Math.floor(height * scale));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w));
      // (Weighted by alpha, so a transparent pixel does not darken an edge.)
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const at = (yy * width + xx) * 4;
          const alpha = data[at + 3] as number;
          r += (data[at] as number) * alpha;
          g += (data[at + 1] as number) * alpha;
          b += (data[at + 2] as number) * alpha;
          a += alpha;
        }
      const count = (y1 - y0) * (x1 - x0);
      const to = (y * w + x) * 4;
      if (a > 0) {
        out[to] = Math.round(r / a);
        out[to + 1] = Math.round(g / a);
        out[to + 2] = Math.round(b / a);
      }
      out[to + 3] = Math.round(a / count);
    }
  }
  return { width: w, height: h, data: out };
}
