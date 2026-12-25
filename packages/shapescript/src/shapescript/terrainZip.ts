import { inflateSync } from "three/examples/jsm/libs/fflate.module.js";
import { crc32 } from "../export/png";
import { MAX_GLB_BYTES } from "./glb";
import { Survey, type Registration } from "./survey";

const limits = new Map<string, number>([
  ["height.f32", 12000000],
  ["surface.u8", 12000000],
  ["README.txt", 32768],
  ["terrain.json", 16384],
  ["routing.jsonl", 1000000],
] as const);

// Only ordinary, single-disk ZIPs. Bound each output independently of the
// directory's size claims. Never extract files to disk.
function unpack(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u16 = (i: number) => view.getUint16(i, true),
    u32 = (i: number) => view.getUint32(i, true);
  const end = bytes.length - 22;
  if (
    end < 0 ||
    u32(end) !== 0x06054b50 ||
    u32(end + 4) ||
    u16(end + 20) ||
    u16(end + 8) !== u16(end + 10) ||
    u16(end + 10) > limits.size
  )
    throw Error("Invalid terrain ZIP directory");
  let at = u32(end + 16);
  const stop = at;
  const files = new Map<string, Uint8Array>();
  const decoder = new TextDecoder();
  for (let i = 0; i < u16(end + 10); i++) {
    if (at + 46 > end || u32(at) !== 0x02014b50 || u16(at + 8) & 1)
      throw Error("Invalid terrain ZIP entry");
    const name = decoder.decode(
      bytes.subarray(at + 46, at + 46 + u16(at + 28)),
    );
    const limit = limits.get(name);
    const local = u32(at + 42),
      method = u16(at + 10),
      size = u32(at + 24);
    if (
      !limit ||
      files.has(name) ||
      !size ||
      size > limit ||
      local + 30 > stop ||
      u32(local) !== 0x04034b50 ||
      u16(local + 8) !== method ||
      ![0, 8].includes(method) ||
      decoder.decode(
        bytes.subarray(local + 30, local + 30 + u16(local + 26)),
      ) !== name
    )
      throw Error(
        "Unexpected, duplicate, oversized or invalid terrain ZIP entry",
      );
    const start = local + 30 + u16(local + 26) + u16(local + 28),
      finish = start + u32(at + 20);
    if (finish > stop) throw Error("Truncated terrain ZIP");
    const raw = bytes.subarray(start, finish);
    const data =
      method === 8 ? inflateSync(raw, { out: new Uint8Array(size + 1) }) : raw;
    if (data.length !== size || crc32(data) !== u32(at + 16))
      throw Error("Damaged terrain ZIP entry");
    files.set(name, data);
    at += 46 + u16(at + 28) + u16(at + 30) + u16(at + 32);
  }
  if (at !== end) throw Error("Invalid terrain ZIP size");
  return files;
}

function registration(files: Map<string, Uint8Array>): Registration {
  const decoder = new TextDecoder();
  if (files.has("terrain.json"))
    return JSON.parse(decoder.decode(files.get("terrain.json")));
  // Original Kukio archive predates the JSON manifest.
  const readme = decoder.decode(files.get("README.txt"));
  if (
    ![
      "110.5+1.822*u-0.032*v, row 58.5+0.032*u+1.822*v",
      "column 4*u, row 4*v",
      "0<=u<=704, 0<=v<=996",
      "(u-352)*hypot(1.822,0.032), height-120, (v-498)*hypot(1.822,0.032)",
    ].every((str) => readme.includes(str))
  )
    throw Error("Missing terrain.json grid registration");
  const k = Math.hypot(1.822, 0.032);
  return {
    height: [
      1400,
      1880,
      110.5 + 1.822 * 352 - 0.032 * 498,
      1.822 / k,
      -0.032 / k,
      58.5 + 0.032 * 352 + 1.822 * 498,
      0.032 / k,
      1.822 / k,
    ],
    surface: [2864, 3984, 1408, 4 / k, 0, 1992, 0, 4 / k],
    size: [704 * k, 996 * k],
    datum: 120,
  };
}

/** A terrain ZIP (`height.f32`, `surface.u8` and `terrain.json`, or the
 *  original Kukio archive with its README) as the `Survey` a `terrain` block
 *  draws: pass it as `models.get("terrain.zip")`. Read in memory, each entry
 *  bounded and checked. Throws for anything else. */
export function loadTerrainZip(bytes: Uint8Array): Survey {
  if (bytes.length > MAX_GLB_BYTES) throw Error("Terrain ZIP exceeds 12 MB");
  const files = unpack(bytes);
  const h = files.get("height.f32"),
    s = files.get("surface.u8");
  if (!h || !s || h.length % 4)
    throw Error("Expected height.f32 and surface.u8");
  const grid = registration(files);
  const heights =
    h.byteOffset % 4
      ? new Float32Array(new Uint8Array(h).buffer)
      : new Float32Array(h.buffer, h.byteOffset, h.length / 4);
  return new Survey(heights, s, grid);
}
