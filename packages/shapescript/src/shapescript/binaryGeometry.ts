// M3D1 wire format, always little endian. Counts precede interleaved XYZUV
// float32 records and then triples of uint32 indices. No native struct padding.
const MAGIC = 0x3144334d;
export const MAX_GEOMETRY_BYTES = 16 * 1024 * 1024;
function size(n: number, m: number) {
  const bytes = 12 + 20 * n + 12 * m;
  if (n < 3 || m < 1 || bytes > MAX_GEOMETRY_BYTES)
    throw Error("Invalid M3D1 counts or geometry exceeds 16 MiB");
  return bytes;
}
function valid(row: readonly number[], face: boolean, n: number) {
  if (
    row.length !== (face ? 3 : 5) ||
    row.some((x, i) =>
      face
        ? !Number.isInteger(x) || x < 0 || x >= n
        : !Number.isFinite(Math.fround(x)) || (i >= 3 && (x < 0 || x > 1)),
    )
  )
    throw Error(
      face ? "Invalid M3D1 triangle index" : "Invalid M3D1 XYZUV vertex",
    );
}
export function encodeGeometry(
  vertices: readonly (readonly number[])[],
  faces: readonly (readonly number[])[],
) {
  const bytes = new Uint8Array(size(vertices.length, faces.length)),
    view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, vertices.length, true);
  view.setUint32(8, faces.length, true);
  let at = 12;
  for (const v of vertices) {
    valid(v, false, vertices.length);
    for (const x of v) {
      view.setFloat32(at, x, true);
      at += 4;
    }
  }
  for (const f of faces) {
    valid(f, true, vertices.length);
    for (const x of f) {
      view.setUint32(at, x, true);
      at += 4;
    }
  }
  return bytes;
}
export function geometryLiteral(bytes: Uint8Array) {
  if (bytes.byteLength > MAX_GEOMETRY_BYTES)
    throw Error("Geometry exceeds 16 MiB");
  let raw = "";
  for (let i = 0; i < bytes.length; i += 16384)
    raw += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return "m3d1:" + btoa(raw);
}
export function decodeGeometry(value: string) {
  if (!value.startsWith("m3d1:"))
    throw Error(
      "Supply geometry with --geometry NAME=PATH or bundle it with check --bundle-geometry FILE",
    );
  const encoded = value.slice(5);
  if (
    encoded.length > 4 * Math.ceil(MAX_GEOMETRY_BYTES / 3) ||
    encoded.length % 4 ||
    /[^A-Za-z0-9+/=]/.test(encoded)
  )
    throw Error("Invalid M3D1 base64 or geometry exceeds 16 MiB");
  let raw: string;
  try {
    raw = atob(encoded);
  } catch {
    throw Error("Invalid M3D1 base64");
  }
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  if (bytes.length < 12 || view.getUint32(0, true) !== MAGIC)
    throw Error("Invalid M3D1 header");
  const n = view.getUint32(4, true),
    m = view.getUint32(8, true);
  if (size(n, m) !== bytes.length) throw Error("Incorrect M3D1 payload length");
  let at = 12;
  const read = (count: number, face: boolean) => {
    const rows: number[][] = [];
    for (let i = 0; i < count; i++) {
      const row: number[] = [];
      for (let j = 0; j < (face ? 3 : 5); j++) {
        row.push(face ? view.getUint32(at, true) : view.getFloat32(at, true));
        at += 4;
      }
      valid(row, face, n);
      rows.push(row);
    }
    return rows;
  };
  return { vertices: read(n, false), faces: read(m, true) };
}
