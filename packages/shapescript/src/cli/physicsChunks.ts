// Local random-access pose cache. A little-endian header and directory precede
// independently compressed, frame-major chunks. Repeat each right boundary
// sample so interpolation never needs to fetch the next chunk.
import { createHash } from "node:crypto";
import { open, writeFile, type FileHandle } from "node:fs/promises";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { Quaternion, Vector3 } from "three";
import { at } from "../shapescript/at";
import {
  MAX_BAKE_BODY_FRAMES,
  MAX_BAKE_BYTES,
  validatePhysicsUpload,
} from "../shapescript/physicsBake";
import {
  MAX_PHYSICS_BALLS,
  MAX_PHYSICS_BOXES,
  MAX_PHYSICS_SECONDS,
  type BallPath,
} from "../shapescript/physics";

const HEADER = 52,
  HASH = 32,
  ENTRY = 4 + HASH,
  POSE = 7 * 8;
const hash = (data: Buffer) => createHash("sha256").update(data).digest();

function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid or damaged physics cache");
}
async function read(file: FileHandle, offset: number, length: number) {
  const data = Buffer.alloc(length);
  let n = 0;
  while (n < length) {
    const { bytesRead } = await file.read(data, n, length - n, offset + n);
    check(bytesRead);
    n += bytesRead;
  }
  return data;
}
async function size(file: FileHandle) {
  const info = await file.stat();
  check(info.isFile() && info.size > 0 && info.size <= MAX_BAKE_BYTES);
  return info.size;
}
function layout(fps: number, bodies: number, duration: number, span: number) {
  const last = Math.max(1, Math.ceil(duration * fps - 1e-9));
  check(
    fps >= 1 &&
      fps <= 60 &&
      bodies >= 1 &&
      bodies <= MAX_PHYSICS_BALLS + MAX_PHYSICS_BOXES &&
      duration > 0 &&
      duration <= MAX_PHYSICS_SECONDS &&
      span >= 1 &&
      span <= fps * 30 &&
      (last + 1) * bodies <= MAX_BAKE_BODY_FRAMES,
  );
  const chunks = Math.ceil(last / span);
  return { last, chunks, start: HEADER + chunks * ENTRY + HASH };
}
export async function packPhysics(input: string, output: string, seconds = 2) {
  if (!(seconds > 0 && seconds <= 30))
    throw Error("--seconds must be positive and at most 30");
  const file = await open(input, "r");
  let bytes: Buffer;
  try {
    bytes = await read(file, 0, await size(file));
  } finally {
    await file.close();
  }
  const text = bytes.toString("utf8");
  validatePhysicsUpload(text);
  const {
    fps,
    scene: { duration },
    paths,
  } = JSON.parse(text) as {
    fps: number;
    scene: { duration: number };
    paths: BallPath[];
  };
  const bodies = paths.length,
    span = Math.max(1, Math.round(fps * seconds));
  const { last, chunks, start } = layout(fps, bodies, duration, span);
  const header = Buffer.alloc(start - HASH);
  header.write("M3P1");
  header.writeUInt16LE(fps, 4);
  header.writeUInt16LE(bodies, 6);
  header.writeDoubleLE(duration, 8);
  header.writeUInt32LE(span, 16);
  hash(bytes).copy(header, 20);
  const payload: Buffer[] = [];
  let total = start;
  for (let i = 0; i < chunks; i++) {
    const from = i * span,
      to = Math.min(last, from + span);
    const raw = Buffer.alloc((to - from + 1) * bodies * POSE);
    let cursor = 0;
    for (let k = from; k <= to; k++)
      for (const path of paths) {
        for (let j = 0; j < 3; j++)
          cursor = raw.writeDoubleLE(at(path.positions, k * 3 + j), cursor);
        for (let j = 0; j < 4; j++)
          cursor = raw.writeDoubleLE(at(path.quaternions, k * 4 + j), cursor);
      }
    const chunk = deflateRawSync(raw);
    total += chunk.length;
    check(total <= MAX_BAKE_BYTES);
    header.writeUInt32LE(total, HEADER + i * ENTRY);
    hash(chunk).copy(header, HEADER + i * ENTRY + 4);
    payload.push(chunk);
  }
  await writeFile(output, Buffer.concat([header, hash(header), ...payload]), {
    flag: "wx",
  });
  return {
    version: 1,
    fps,
    bodies,
    duration,
    chunks,
    framesPerChunk: span,
    sourceSha256: header.toString("hex", 20, 52),
    sourceBytes: bytes.length,
    bytes: total,
  };
}

export async function samplePhysics(file: string, time: number) {
  const handle = await open(file, "r");
  try {
    const total = await size(handle);
    const h = await read(handle, 0, HEADER);
    check(h.toString("latin1", 0, 4) === "M3P1");
    const fps = h.readUInt16LE(4),
      bodies = h.readUInt16LE(6),
      duration = h.readDoubleLE(8),
      span = h.readUInt32LE(16);
    const { last, chunks, start } = layout(fps, bodies, duration, span);
    check(start < total);
    const index = await read(handle, HEADER, start - HEADER);
    check(
      hash(Buffer.concat([h, index.subarray(0, -HASH)])).equals(
        index.subarray(-HASH),
      ),
    );
    if (!(time >= 0 && time <= duration))
      throw Error("Time outside physics take");
    // Find the preceding frame using the same grid as bakeTimes, even when
    // (i / fps) * fps rounds just below the integer i.
    let frame = Math.min(last - 1, Math.floor(time * fps));
    if (frame + 1 < last && (frame + 1) / fps <= time) frame++;
    if (frame > 0 && time < frame / fps) frame--;
    const chunk = Math.floor(frame / span);
    let offset = start,
      end = start;
    for (let i = 0; i < chunks; i++) {
      const next = index.readUInt32LE(i * ENTRY);
      check(next > end && next <= total);
      if (i === chunk) offset = end;
      end = next;
    }
    check(end === total);
    const limit = (Math.min(span, last - chunk * span) + 1) * bodies * POSE;
    const length = index.readUInt32LE(chunk * ENTRY) - offset;
    // Allow deflate overhead, but never allocate a take-sized input buffer
    // for a tiny chunk just because its directory requests one.
    check(length <= limit + Math.ceil(limit / 100) + 64);
    const packed = await read(handle, offset, length);
    check(
      hash(packed).equals(
        index.subarray(chunk * ENTRY + 4, (chunk + 1) * ENTRY),
      ),
    );
    const data = inflateRawSync(packed, { maxOutputLength: limit });
    check(data.length === limit);
    const pose = (k: number, id: number) => {
      const base = ((k - chunk * span) * bodies + id) * POSE;
      const values = Array.from({ length: 7 }, (_, j) =>
        data.readDoubleLE(base + 8 * j),
      );
      const q = new Quaternion().fromArray(values, 3);
      check(
        values.every((v) => Number.isFinite(Math.fround(v))) &&
          Math.abs(q.length() - 1) <= 1e-5,
      );
      return { p: new Vector3().fromArray(values), q };
    };
    const from = frame / fps,
      to = frame + 1 === last ? duration : (frame + 1) / fps;
    const u = (time - from) / (to - from);
    const poses = Array.from({ length: bodies }, (_, id) => {
      const a = pose(frame, id),
        b = pose(frame + 1, id);
      const { p, q } =
        u === 1 ? b : { p: a.p.lerp(b.p, u), q: a.q.slerp(b.q, u) };
      return { id, position: p.toArray(), quaternion: q.toArray() };
    });
    return {
      version: 1,
      sourceSha256: h.toString("hex", 20),
      fps,
      duration,
      time,
      chunk,
      chunks,
      bytesRead: start + packed.length,
      bytes: total,
      poses,
    };
  } finally {
    await handle.close();
  }
}
