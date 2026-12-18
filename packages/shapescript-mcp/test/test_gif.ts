// The view's GIF writer, read back by a decoder written from the format's own
// rules (variable-width LZW with clear codes), not by the encoder's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  GIF_FPS,
  GIF_MAX_FRAMES,
  GIF_MAX_SECONDS,
  GIF_MAX_SIDE,
  encodeGif,
  gifFrames,
  gifSize,
  gifTimes,
} from "../src/view/gif";

/** The indices an LZW stream of GIF holds. */
function unpack(min: number, data: number[], count: number): number[] {
  const clear = 1 << min;
  const end = clear + 1;
  let size = min + 1;
  let next = end + 1;
  const prefix: number[] = [];
  const suffix: number[] = [];
  const expand = (code: number): number[] => {
    const out: number[] = [];
    for (let at = code; ; at = prefix[at] as number) {
      if (at < clear) {
        out.push(at);
        break;
      }
      out.push(suffix[at] as number);
    }
    return out.reverse();
  };
  const out: number[] = [];
  let bits = 0;
  let held = 0;
  let at = 0;
  let before = -1;
  for (;;) {
    while (held < size) {
      assert.ok(at < data.length, "ran out of data before the end code");
      bits |= (data[at++] as number) << held;
      held += 8;
    }
    const code = bits & ((1 << size) - 1);
    bits >>>= size;
    held -= size;
    if (code === clear) {
      size = min + 1;
      next = end + 1;
      before = -1;
      continue;
    }
    if (code === end) break;
    if (before === -1) {
      out.push(code);
      before = code;
      continue;
    }
    assert.ok(code <= next, `code ${code} is past the table (${next})`);
    const entry =
      code < next
        ? expand(code)
        : [...expand(before), expand(before)[0] as number];
    out.push(...entry);
    if (next < 4096) {
      prefix[next] = before;
      suffix[next] = entry[0] as number;
      next++;
      if (next === 1 << size && size < 12) size++;
    }
    before = code;
  }
  assert.equal(out.length, count);
  return out;
}

interface Decoded {
  width: number;
  height: number;
  palette: number[];
  loops: boolean;
  delays: number[];
  pictures: number[][];
}

/** Every picture of a GIF as RGBA, in the order it is shown. */
function decode(bytes: Uint8Array): Decoded {
  const text = (from: number, count: number): string =>
    String.fromCharCode(...bytes.subarray(from, from + count));
  assert.equal(text(0, 6), "GIF89a");
  const u16 = (at: number): number =>
    (bytes[at] as number) | ((bytes[at + 1] as number) << 8);
  const width = u16(6);
  const height = u16(8);
  const packed = bytes[10] as number;
  assert.ok(packed & 0x80, "a global colour table");
  const colours = 1 << ((packed & 7) + 1);
  const palette = [...bytes.subarray(13, 13 + colours * 3)];
  let at = 13 + colours * 3;
  const done: Decoded = {
    width,
    height,
    palette,
    loops: false,
    delays: [],
    pictures: [],
  };
  const skip = (): number[] => {
    const data: number[] = [];
    for (let size = bytes[at++] as number; size; size = bytes[at++] as number) {
      data.push(...bytes.subarray(at, at + size));
      at += size;
    }
    return data;
  };
  for (;;) {
    const block = bytes[at++];
    if (block === 0x3b) break;
    if (block === 0x21) {
      const label = bytes[at++];
      if (label === 0xff) {
        assert.equal(bytes[at], 11);
        const id = text(at + 1, 11);
        at += 12;
        const data = skip();
        if (id === "NETSCAPE2.0")
          done.loops = data[0] === 1 && data[1] === 0 && data[2] === 0;
      } else if (label === 0xf9) {
        assert.equal(bytes[at], 4);
        done.delays.push(u16(at + 2));
        at += 5;
        skip();
      } else skip();
      continue;
    }
    assert.equal(block, 0x2c, `a block we know, at ${at - 1}`);
    assert.deepEqual(
      [u16(at), u16(at + 2), u16(at + 4), u16(at + 6)],
      [0, 0, width, height],
    );
    assert.equal(bytes[at + 8], 0, "no local table, not interlaced");
    at += 9;
    const min = bytes[at++] as number;
    const indices = unpack(min, skip(), width * height);
    done.pictures.push(
      indices.flatMap((index) => [
        palette[index * 3] as number,
        palette[index * 3 + 1] as number,
        palette[index * 3 + 2] as number,
        255,
      ]),
    );
  }
  assert.equal(at, bytes.length, "nothing after the trailer");
  return done;
}

const picture = (
  width: number,
  height: number,
  colour: (x: number, y: number) => [number, number, number],
): Uint8ClampedArray => {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colour(x, y);
      out.set([r, g, b, 255], (y * width + x) * 4);
    }
  return out;
};

describe("a GIF", () => {
  it("plays its pictures one after another for ever, as they were drawn", () => {
    const red = picture(8, 6, (x) => (x < 4 ? [248, 0, 0] : [0, 0, 248]));
    const green = picture(8, 6, (_, y) =>
      y < 3 ? [0, 248, 0] : [248, 248, 0],
    );
    const decoded = decode(
      encodeGif({ width: 8, height: 6, frames: [red, green], delay: 10 }),
    );
    assert.deepEqual([decoded.width, decoded.height], [8, 6]);
    assert.equal(decoded.loops, true);
    assert.deepEqual(decoded.delays, [10, 10]);
    assert.equal(decoded.pictures.length, 2);
    // Four colours, each kept to the 5 bits a channel that the palette reads.
    [red, green].forEach((original, at) => {
      const got = decoded.pictures[at] as number[];
      original.forEach((value, index) =>
        assert.ok(
          Math.abs(value - (got[index] as number)) <= 8,
          `picture ${at}, byte ${index}`,
        ),
      );
    });
  });

  it("holds a busy picture through a full code table and its clear codes", () => {
    // More pixels than the 4096 codes of a table can hold, with colours that
    // do not repeat in runs, so the table fills and is cleared more than once.
    let seed = 12345;
    const noise = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed >> 8;
    };
    const busy = picture(120, 90, () => [
      noise() & 255,
      noise() & 255,
      noise() & 255,
    ]);
    const decoded = decode(
      encodeGif({ width: 120, height: 90, frames: [busy, busy] }),
    );
    assert.equal(decoded.pictures.length, 2);
    assert.deepEqual(decoded.pictures[0], decoded.pictures[1]);
    // A palette of 256 for 32,768 colours: near, not equal.
    let off = 0;
    const got = decoded.pictures[0] as number[];
    for (let at = 0; at < busy.length; at += 4)
      for (let c = 0; c < 3; c++)
        off += Math.abs((busy[at + c] as number) - (got[at + c] as number));
    assert.ok(off / (120 * 90 * 3) < 40, `mean error ${off / (120 * 90 * 3)}`);
  });

  it("is a single colour or a single pixel without trouble", () => {
    for (const [width, height] of [
      [1, 1],
      [2, 1],
      [30, 30],
    ] as const) {
      const flat = picture(width, height, () => [8, 16, 24]);
      const decoded = decode(encodeGif({ width, height, frames: [flat] }));
      assert.equal(decoded.pictures[0]?.length, width * height * 4);
      assert.ok(Math.abs((decoded.pictures[0]?.[0] as number) - 8) <= 8);
    }
  });

  it("refuses what is past its bounds, before doing the work", () => {
    const one = picture(4, 4, () => [0, 0, 0]);
    assert.throws(
      () => encodeGif({ width: GIF_MAX_SIDE + 1, height: 4, frames: [one] }),
      /pixels a side/,
    );
    assert.throws(
      () => encodeGif({ width: 4, height: 0, frames: [one] }),
      /pixels a side/,
    );
    assert.throws(
      () => encodeGif({ width: 4.5, height: 4, frames: [one] }),
      /pixels a side/,
    );
    assert.throws(
      () => encodeGif({ width: 4, height: 4, frames: [] }),
      /frames/,
    );
    assert.throws(
      () =>
        encodeGif({
          width: 4,
          height: 4,
          frames: Array.from({ length: GIF_MAX_FRAMES + 1 }, () => one),
        }),
      /frames/,
    );
    assert.throws(
      () =>
        encodeGif({ width: 4, height: 4, frames: [new Uint8ClampedArray(12)] }),
      /not the size/,
    );
    // The most it takes is taken.
    const most = picture(GIF_MAX_SIDE, 2, () => [1, 2, 3]);
    assert.equal(
      decode(
        encodeGif({
          width: GIF_MAX_SIDE,
          height: 2,
          frames: Array.from({ length: GIF_MAX_FRAMES }, () => most),
        }),
      ).pictures.length,
      GIF_MAX_FRAMES,
    );
  });
});

describe("the loop's size and times", () => {
  it("keeps the shape of the frame and bounds its longer side", () => {
    assert.deepEqual(gifSize(960, 540), { width: 480, height: 270 });
    assert.deepEqual(gifSize(300, 600), { width: 240, height: 480 });
    assert.deepEqual(gifSize(200, 100), { width: 200, height: 100 });
    assert.deepEqual(gifSize(4000, 2), { width: 480, height: 1 });
    assert.deepEqual(gifSize(0, 0), { width: 1, height: 1 });
  });

  it("shows the first ten seconds of a long motion, and a short one whole", () => {
    assert.equal(GIF_MAX_SECONDS, 10);
    assert.equal(GIF_MAX_FRAMES / GIF_FPS, GIF_MAX_SECONDS);
    assert.equal(gifFrames(300), GIF_MAX_FRAMES);
    assert.equal(gifFrames(2), 20);
    assert.equal(gifFrames(0.01), 1);
    assert.equal(gifFrames(Number.NaN), 1);
    assert.deepEqual(gifTimes(2, 4), [0, 0.5, 1, 1.5]);
    const long = gifTimes(300, 100);
    assert.equal(long[0], 0);
    assert.ok((long.at(-1) as number) < GIF_MAX_SECONDS);
  });
});
