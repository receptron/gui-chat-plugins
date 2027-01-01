// What is read of a file before any loader sees it: that it is a VRM 1.0 in a
// binary glTF, that it names nothing outside itself, and that it does not ask
// for far more memory than it is big.

/** The largest accessor, and all of a file's together. An accessor with no
 *  buffer view is allocated at its count, whatever the file's size. */
const MAX_ACCESSOR_COUNT = 5_000_000;
const MAX_ACCESSOR_TOTAL = 100_000_000;

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;

export interface GltfJson {
  extensions?: {
    VRM?: unknown;
    VRMC_vrm?: { specVersion?: unknown };
  };
  buffers?: { uri?: unknown }[];
  images?: { uri?: unknown }[];
  accessors?: { count?: unknown }[];
}

/** The glTF JSON of a binary glTF: its first chunk, and the only JSON one (a
 *  loader takes the last, so a second would go unchecked). */
export function jsonOf(
  bytes: ArrayBuffer,
  fail: (why: string) => never,
): GltfJson {
  const view = new DataView(bytes);
  if (
    bytes.byteLength < 20 ||
    view.getUint32(0, true) !== GLB_MAGIC ||
    view.getUint32(4, true) !== 2 ||
    view.getUint32(8, true) !== bytes.byteLength
  )
    fail("it is not a whole binary glTF 2.0 file");
  let json: GltfJson | undefined;
  for (let at = 12; at < bytes.byteLength;) {
    if (at + 8 > bytes.byteLength) fail("a chunk is cut short");
    const length = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    if (at + 8 + length > bytes.byteLength) fail("a chunk is cut short");
    if ((type === JSON_CHUNK) !== (at === 12))
      fail("it must hold one JSON chunk, first");
    if (type === JSON_CHUNK) {
      const text = new TextDecoder().decode(
        new Uint8Array(bytes, at + 8, length),
      );
      try {
        json = JSON.parse(text) as GltfJson;
      } catch {
        fail("its JSON cannot be read");
      }
    }
    at += 8 + length;
  }
  return json ?? fail("it has no JSON chunk");
}

/** Refuse `bytes` unless it is a self-contained VRM 1.0 of a sensible size. */
export function checkVrm(
  name: string,
  bytes: ArrayBuffer,
  allowLegacy = false,
): void {
  const fail = (why: string): never => {
    throw new Error(`VRM "${name}" was not loaded: ${why}`);
  };
  const json = jsonOf(bytes, fail);
  const spec = json.extensions?.VRMC_vrm?.specVersion;
  if (
    spec !== "1.0" &&
    !(allowLegacy && !json.extensions?.VRMC_vrm && json.extensions?.VRM)
  )
    fail(
      json.extensions?.VRM
        ? "it is a VRM 0.x file — export it as VRM 1.0"
        : "it is not a VRM 1.0 file",
    );
  for (const each of [...(json.buffers ?? []), ...(json.images ?? [])]) {
    const { uri } = each;
    if (
      uri !== undefined &&
      !(typeof uri === "string" && uri.startsWith("data:"))
    )
      fail("it refers to a file outside itself, which is never fetched");
  }
  let total = 0;
  for (const { count } of json.accessors ?? []) {
    if (!(typeof count === "number" && Number.isInteger(count) && count >= 0))
      fail("an accessor's count is not a whole number");
    if ((count as number) > MAX_ACCESSOR_COUNT)
      fail(`an accessor has more than ${MAX_ACCESSOR_COUNT} elements`);
    total += count as number;
  }
  if (total > MAX_ACCESSOR_TOTAL) fail("its accessors are too large together");
}
