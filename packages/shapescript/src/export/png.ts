// RGBA pixels as a PNG, with no canvas: three's `GLTFExporter` bakes a
// texture through one, which a server has not. The compression is the
// platform's own (`CompressionStream`: browsers, workers and Node), so nothing
// is bundled for it.

const CRC = new Uint32Array(256).map((_, n) => {
  let value = n;
  for (let k = 0; k < 8; k++)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes)
    value = (CRC[(value ^ byte) & 0xff] as number) ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Rows of `stride` bytes as a PNG of `depth` bits a sample and the colour
 *  type `kind` (0 grey, 6 RGBA). */
async function encodePng(
  rows: Uint8Array | Uint8ClampedArray,
  stride: number,
  width: number,
  height: number,
  depth: number,
  kind: number,
): Promise<Uint8Array<ArrayBuffer>> {
  // Each row begins with the byte that says it is not filtered.
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++)
    raw.set(rows.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const packed = new Uint8Array(
    await new Response(
      new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer(),
  );
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([depth, kind, 0, 0, 0], 8); // no interlace
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", packed),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** `width` × `height` RGBA pixels (a byte each, row by row, the first row
 *  first in the file) as a PNG. */
export function encodeRgbaPng(
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Uint8Array<ArrayBuffer>> {
  return encodePng(pixels, width * 4, width, height, 8, 6);
}

/** `width` × `height` grey values of 16 bits each (row by row, the first row
 *  first in the file) as a PNG: what 8 bits are too few for (a depth). */
export function encodeGray16Png(
  values: Uint16Array,
  width: number,
  height: number,
): Promise<Uint8Array<ArrayBuffer>> {
  // (A PNG's samples are the high byte first.)
  const bytes = new Uint8Array(values.length * 2);
  for (let i = 0; i < values.length; i++) {
    const value = values[i] as number;
    bytes[i * 2] = value >> 8;
    bytes[i * 2 + 1] = value & 0xff;
  }
  return encodePng(bytes, width * 2, width, height, 16, 0);
}
