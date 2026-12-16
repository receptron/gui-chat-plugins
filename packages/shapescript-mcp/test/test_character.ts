// Pictures a host sends with a call, and the five views of a character: the
// PNG reader (every way a PNG can be wrong), the bounded `textures` input
// (inline only, never an address), what reaches the view, what is never kept
// or shared, and the head drawn from the pictures it was given.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { CHECK_TOOL, PRESENT_TOOL, serve, type ToolResult } from "../src/index";
import { shapeScriptToGlb } from "@gui-chat-plugin/shapescript";
import { crc32, decodePng, fitPixels, PngError } from "../src/png";
import { texturesIn } from "../src/textures";
import {
  MOST_PICTURE_BYTES,
  MOST_PICTURE_SIDE,
  MOST_PICTURES,
  picturesIn,
} from "../src/pictures";
import { MOST_REQUEST_BYTES } from "../src/mcp";

const env = { view: async () => "<!doctype html>" };
const LIMITS = { maxSide: 64, maxPixels: 4096 };

// --- PNGs, written here ---------------------------------------------------

const chunk = (type: string, data: Uint8Array): Uint8Array => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
};

interface Make {
  width: number;
  height: number;
  /** PNG colour type and bit depth. */
  type: number;
  depth: number;
  /** The scanlines, each without its filter byte. */
  rows: Uint8Array[];
  filter?: number;
  interlace?: number;
  palette?: number[];
  trns?: number[];
  /** Replace what is inflated (to lie about the size). */
  raw?: Uint8Array;
  header?: Partial<{ width: number; height: number }>;
}

function png(make: Make): Uint8Array {
  const header = new Uint8Array(13);
  const hv = new DataView(header.buffer);
  hv.setUint32(0, make.header?.width ?? make.width);
  hv.setUint32(4, make.header?.height ?? make.height);
  header.set([make.depth, make.type, 0, 0, make.interlace ?? 0], 8);
  const filter = make.filter ?? 0;
  const rowBytes = make.rows[0]?.length ?? 0;
  const raw = new Uint8Array((rowBytes + 1) * make.rows.length);
  make.rows.forEach((row, y) => {
    raw[y * (rowBytes + 1)] = filter;
    // (Filtered the way a PNG encoder does, for the filters the tests use.)
    const bpp = Math.max(1, Math.floor((rowBytes / make.width) | 0) || 1);
    for (let x = 0; x < rowBytes; x++) {
      const left = x >= bpp ? (row[x - bpp] as number) : 0;
      const above = y > 0 ? (make.rows[y - 1]?.[x] as number) : 0;
      const value = row[x] as number;
      raw[y * (rowBytes + 1) + 1 + x] =
        (filter === 1
          ? value - left
          : filter === 2
            ? value - above
            : filter === 3
              ? value - ((left + above) >> 1)
              : value) & 0xff;
    }
  });
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    ...(make.palette ? [chunk("PLTE", new Uint8Array(make.palette))] : []),
    ...(make.trns ? [chunk("tRNS", new Uint8Array(make.trns))] : []),
    chunk("IDAT", new Uint8Array(deflateSync(make.raw ?? raw))),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** An RGBA PNG whose pixel at each place is `colour(x, y)` (shares 0..1). */
function rgba(
  width: number,
  height: number,
  colour: (x: number, y: number) => [number, number, number, number?],
  filter = 0,
): Uint8Array {
  const rows: Uint8Array[] = [];
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(width * 4);
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = colour((x + 0.5) / width, (y + 0.5) / height);
      row.set([r, g, b, a], x * 4);
    }
    rows.push(row);
  }
  return png({ width, height, type: 6, depth: 8, rows, filter });
}

const base64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

/** A front picture: skin, a red mark at each eye, a blue one at the mouth. */
const FRONT = rgba(96, 96, (x, y) => {
  const near = (cx: number, cy: number, r: number) =>
    Math.hypot(x - cx, y - cy) < r;
  if (near(0.38, 0.4, 0.07) || near(0.62, 0.4, 0.07)) return [230, 10, 10];
  if (near(0.5, 0.7, 0.07)) return [10, 10, 230];
  return [240, 200, 180];
});
const SIDE = rgba(96, 96, (x) => (x < 0.2 ? [230, 220, 10] : [200, 170, 150]));

// --- the PNG reader -------------------------------------------------------

describe("the PNG reader", () => {
  it("reads RGBA, whichever row filter the file used", async () => {
    for (const filter of [0, 1, 2, 3]) {
      const bytes = rgba(
        8,
        6,
        (x, y) => [Math.floor(x * 255), Math.floor(y * 255), 40, 200],
        filter,
      );
      const read = await decodePng(bytes, LIMITS);
      assert.equal(read.width, 8);
      assert.equal(read.height, 6);
      // The pixel at column 3, row 2.
      const at = (2 * 8 + 3) * 4;
      assert.deepEqual(
        [...read.data.subarray(at, at + 4)],
        [
          Math.floor(((3 + 0.5) / 8) * 255),
          Math.floor(((2 + 0.5) / 6) * 255),
          40,
          200,
        ],
        `filter ${filter}`,
      );
    }
  });

  it("reads RGB, grey, grey with alpha, a palette and 16 bits", async () => {
    const rgb = await decodePng(
      png({
        width: 2,
        height: 1,
        type: 2,
        depth: 8,
        rows: [Uint8Array.of(1, 2, 3, 4, 5, 6)],
      }),
      LIMITS,
    );
    assert.deepEqual([...rgb.data], [1, 2, 3, 255, 4, 5, 6, 255]);
    const grey = await decodePng(
      png({
        width: 2,
        height: 1,
        type: 0,
        depth: 8,
        rows: [Uint8Array.of(10, 200)],
      }),
      LIMITS,
    );
    assert.deepEqual([...grey.data], [10, 10, 10, 255, 200, 200, 200, 255]);
    const greyAlpha = await decodePng(
      png({
        width: 1,
        height: 1,
        type: 4,
        depth: 8,
        rows: [Uint8Array.of(90, 7)],
      }),
      LIMITS,
    );
    assert.deepEqual([...greyAlpha.data], [90, 90, 90, 7]);
    const palette = await decodePng(
      png({
        width: 3,
        height: 1,
        type: 3,
        depth: 2,
        rows: [Uint8Array.of(0b00_01_10_00)],
        palette: [255, 0, 0, 0, 255, 0, 0, 0, 255],
        trns: [255, 128],
      }),
      LIMITS,
    );
    assert.deepEqual(
      [...palette.data],
      [255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255],
    );
    // 16 bits: the high byte of each sample.
    const deep = await decodePng(
      png({
        width: 1,
        height: 1,
        type: 2,
        depth: 16,
        rows: [Uint8Array.of(100, 1, 150, 2, 200, 3)],
      }),
      LIMITS,
    );
    assert.deepEqual([...deep.data], [100, 150, 200, 255]);
  });

  it("refuses what is not a whole, plain PNG, with the reason", async () => {
    const good = rgba(4, 4, () => [1, 2, 3]);
    const refused = async (bytes: Uint8Array, reason: RegExp) =>
      await assert.rejects(
        decodePng(bytes, LIMITS),
        (cause: unknown) =>
          cause instanceof PngError && reason.test(cause.message),
      );
    await refused(new Uint8Array(0), /not a PNG/);
    await refused(
      new TextEncoder().encode("GIF89a...................................."),
      /not a PNG/,
    );
    await refused(good.subarray(0, good.length - 20), /cut short|damaged/);
    const damaged = good.slice();
    damaged[good.length - 20] = (damaged[good.length - 20] as number) ^ 0xff;
    await refused(damaged, /damaged/);
    await refused(
      png({
        width: 2,
        height: 2,
        type: 6,
        depth: 8,
        interlace: 1,
        rows: [new Uint8Array(8), new Uint8Array(8)],
      }),
      /interlaced/,
    );
    await refused(
      png({
        width: 2,
        height: 2,
        type: 5,
        depth: 8,
        rows: [new Uint8Array(8), new Uint8Array(8)],
      }),
      /colour type/,
    );
  });

  it("checks the size against the limits before inflating anything", async () => {
    // A header that claims 60000 × 60000 over a few bytes of data.
    const bomb = png({
      width: 1,
      height: 1,
      type: 6,
      depth: 8,
      rows: [new Uint8Array(4)],
      header: { width: 60000, height: 60000 },
    });
    await assert.rejects(decodePng(bomb, LIMITS), /most is 64 on a side/);
    const wide = rgba(64, 64, () => [0, 0, 0]);
    await assert.rejects(
      decodePng(wide, { maxSide: 64, maxPixels: 100 }),
      /pixels/,
    );
  });

  it("refuses pixel data that is not the size its header says", async () => {
    const long = png({
      width: 2,
      height: 2,
      type: 6,
      depth: 8,
      rows: [new Uint8Array(8), new Uint8Array(8)],
      raw: new Uint8Array(1000),
    });
    await assert.rejects(decodePng(long, LIMITS), /longer than its header/);
    const short = png({
      width: 2,
      height: 2,
      type: 6,
      depth: 8,
      rows: [new Uint8Array(8), new Uint8Array(8)],
      raw: new Uint8Array(5),
    });
    await assert.rejects(decodePng(short, LIMITS), /shorter than its header/);
  });

  it("makes a picture smaller by averaging, keeping its shape and transparency", () => {
    const data = new Uint8Array(8 * 8 * 4);
    for (let k = 0; k < 64; k++)
      data.set([200, 100, 0, k % 2 ? 255 : 0], k * 4);
    const small = fitPixels({ width: 8, height: 8, data }, 16);
    assert.equal(small.width * small.height <= 16, true);
    assert.equal(small.width, small.height);
    // (Transparent pixels do not darken the colour.)
    assert.deepEqual([...small.data.subarray(0, 3)], [200, 100, 0]);
    const same = { width: 2, height: 2, data: new Uint8Array(16) };
    assert.equal(fitPixels(same, 100), same);
  });
});

// --- the `textures` input ---------------------------------------------------

describe("the pictures of a call", () => {
  const entry = (name: string, bytes: Uint8Array = FRONT) => ({
    name,
    data: base64(bytes),
  });

  it("reads base64 and a data address, and says what it made of each", async () => {
    const read = await picturesIn([
      entry("front.png"),
      { name: "side.png", data: `data:image/png;base64,${base64(SIDE)}` },
    ]);
    assert.ok(read.ok);
    assert.deepEqual(Object.keys(read.assets), ["front.png", "side.png"]);
    assert.equal(read.assets["front.png"]?.width, 96);
    assert.equal(read.notes.length, 2);
  });

  it("takes nothing, and nothing, as no pictures", async () => {
    for (const none of [undefined, null, []]) {
      const read = await picturesIn(none);
      assert.ok(read.ok);
      assert.deepEqual(Object.keys(read.assets), []);
    }
  });

  it("refuses an address, a file id or a link instead of the picture, and never fetches", async () => {
    let fetched = 0;
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetched++;
      return new Response("");
    }) as typeof fetch;
    try {
      for (const bad of [
        { name: "front.png", url: "https://example.com/a.png" },
        { name: "front.png", download_url: "https://files.example/x" },
        { name: "front.png", file_id: "file_123" },
        { name: "front.png", path: "/etc/passwd" },
        { name: "front.png", data: "https://example.com/a.png" },
        { name: "front.png", data: "file:///etc/passwd" },
        { name: "front.png", data: "/Users/someone/a.png" },
      ]) {
        const read = await picturesIn([bad]);
        assert.ok(!read.ok, JSON.stringify(bad));
        assert.match(read.message, /does not fetch addresses or read files/);
      }
    } finally {
      globalThis.fetch = original;
    }
    assert.equal(fetched, 0);
  });

  it("refuses what is not a list of { name, data }, with the reason", async () => {
    const wrong = async (value: unknown, words: RegExp) => {
      const read = await picturesIn(value);
      assert.ok(!read.ok, JSON.stringify(value)?.slice(0, 60));
      assert.match(read.message, words);
    };
    await wrong("front.png", /is a list/);
    await wrong({ name: "x", data: "y" }, /is a list/);
    await wrong(Array(MOST_PICTURES + 1).fill(entry("a.png")), /the most is 4/);
    await wrong([42], /is not a picture/);
    await wrong([{ name: "a.png", data: base64(FRONT), extra: 1 }], /`extra`/);
    await wrong([{ name: "../etc/passwd", data: base64(FRONT) }], /`name`/);
    await wrong([{ name: "", data: base64(FRONT) }], /`name`/);
    await wrong([{ name: "a.png" }], /base64 text/);
    await wrong([{ name: "a.png", data: "***" }], /not valid base64/);
    await wrong(
      [entry("a.png"), entry("a.png")],
      /two pictures are named "a.png"/,
    );
    await wrong(
      [{ name: "a.png", data: `data:image/jpeg;base64,${base64(FRONT)}` }],
      /only a PNG/,
    );
    await wrong(
      [{ name: "a.png", data: base64(new Uint8Array(50)) }],
      /not a PNG/,
    );
  });

  it("refuses a picture past its bounds before reading it", async () => {
    const huge = "A".repeat(Math.ceil((MOST_PICTURE_BYTES * 4) / 3) + 1000);
    const read = await picturesIn([{ name: "a.png", data: huge }]);
    assert.ok(!read.ok);
    assert.match(read.message, /longer than/);
    // A header that claims more than the side allowed.
    const claims = png({
      width: 1,
      height: 1,
      type: 6,
      depth: 8,
      rows: [new Uint8Array(4)],
      header: { width: MOST_PICTURE_SIDE + 1, height: 1 },
    });
    const tall = await picturesIn([entry("a.png", claims)]);
    assert.ok(!tall.ok);
    assert.match(tall.message, /2048 on a side/);
  });

  it("makes a large picture smaller, so that four fit one answer", async () => {
    const large = rgba(1500, 1000, (x) => [Math.floor(x * 255), 90, 90]);
    const read = await picturesIn([entry("big.png", large)]);
    assert.ok(read.ok);
    const asset = read.assets["big.png"];
    assert.ok(asset && asset.width * asset.height <= 512 * 512);
    assert.ok(Math.abs(asset.width / asset.height - 1.5) < 0.05, "same shape");
    assert.match(read.notes[0] as string, /1500 × 1000, drawn from a copy of/);
  });
});

// --- the face over its picture, in rendered pixels --------------------------

/** A front whose skin shades from lighter at the brow to darker at the chin,
 *  with a red mark at each eye and a wide blue one at the mouth. A patch of
 *  one flat colour, or a pale blob, shows against it. */
const SHADED = rgba(192, 192, (x, y) => {
  const near = (cx: number, cy: number, rx: number, ry: number) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
  if (near(0.38, 0.4, 0.07, 0.05) || near(0.62, 0.4, 0.07, 0.05))
    return [230, 10, 10];
  if (near(0.5, 0.7, 0.11, 0.03)) return [10, 10, 230];
  const k = 1 - 0.18 * y;
  return [Math.round(245 * k), Math.round(205 * k), Math.round(185 * k)];
});

const PORTRAIT = `rig anime {
  animeHead {
    eyes x 0.172 y 0.373
    mouth y 0.151 width 1.38
    rest smile
    front "front.png" eyes 0.38 0.4 0.62 0.4 mouth 0.5 0.7
    side "side.png" facing right
  }
  face {
    blink none
    key 0 expression smile
    key 1 blink
    key 2 wink left
    key 4 expression calm
    key 5 mouth a
  }
}`;

interface Rendered {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/** The face close-up of the portrait at a time, as pixels. */
async function faceAt(time: number, script = PORTRAIT): Promise<Rendered> {
  const result = await post(CHECK_TOOL, {
    script,
    time,
    inspect: "character",
    textures: [
      { name: "front.png", data: base64(SHADED) },
      { name: "side.png", data: base64(SIDE) },
    ],
  });
  const picture = images(result)[5];
  assert.ok(picture, "a face close-up");
  return decodePng(
    Uint8Array.from(atob(picture.data), (c) => c.charCodeAt(0)),
    {
      maxSide: 2048,
      maxPixels: 4_000_000,
    },
  );
}

const count = (
  { data }: Rendered,
  test: (r: number, g: number, b: number) => boolean,
): number => {
  let n = 0;
  for (let k = 0; k < data.length; k += 4)
    if (test(data[k] as number, data[k + 1] as number, data[k + 2] as number))
      n++;
  return n;
};
const isRed = (r: number, g: number, b: number) => r > 130 && g < 70 && b < 70;
const isBlue = (r: number, g: number, b: number) => b > 130 && r < 70 && g < 70;
/** The ink of a drawn mouth: a dark red. */
const isInk = (r: number, g: number, b: number) =>
  r > 55 && r < 190 && g < 95 && b < 110 && r > g + 22 && b < r + 25;

/** The box of the pixels that differ between two pictures of one face. */
function changed(a: Rendered, b: Rendered, by = 8) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
  let n = 0;
  for (let y = 0; y < a.height; y++)
    for (let x = 0; x < a.width; x++) {
      const at = (y * a.width + x) * 4;
      const d =
        Math.abs((a.data[at] as number) - (b.data[at] as number)) +
        Math.abs((a.data[at + 1] as number) - (b.data[at + 1] as number)) +
        Math.abs((a.data[at + 2] as number) - (b.data[at + 2] as number));
      if (d > by) {
        n++;
        [x0, y0, x1, y1] = [
          Math.min(x0, x),
          Math.min(y0, y),
          Math.max(x1, x),
          Math.max(y1, y),
        ];
      }
    }
  return { n, x0, y0, x1, y1, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

describe("a face drawn from its picture keeps what it moves, in rendered pixels", () => {
  it("shows the picture's eyes and mouth at rest", async () => {
    const rest = await faceAt(0);
    assert.ok(count(rest, isRed) > 40, "both painted eyes");
    assert.ok(count(rest, isBlue) > 25, "the painted mouth");
  });

  it("shows a calm mouth, and not the painted one, with no pale patch round it", async () => {
    const rest = await faceAt(0);
    const calm = await faceAt(4.2);
    assert.equal(count(calm, isBlue), 0, "the painted mouth is gone");
    assert.ok(
      count(calm, isInk) > 12,
      `the calm mouth is drawn (${count(calm, isInk)})`,
    );
    // What changed is the mouth's own place: a box not much larger than the
    // mouth, and not a patch over the chin.
    const box = changed(rest, calm);
    assert.ok(box.n > 0);
    assert.ok(
      box.width < 150 && box.height < 80,
      `${box.width} × ${box.height}`,
    );
    // The skin round it is the picture's: no pixel under or beside the box
    // is lighter than the same pixel at rest by a visible step.
    let paler = 0;
    for (let y = box.y0 - 60; y < box.y1 + 60; y++)
      for (let x = box.x0 - 40; x < box.x1 + 40; x++) {
        if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) continue;
        const at = (y * rest.width + x) * 4;
        if ((calm.data[at] as number) > (rest.data[at] as number) + 6) paler++;
      }
    assert.equal(paler, 0, "nothing round the mouth is paler than at rest");
  });

  it("shows the open mouth of a vowel, whole, with its inside", async () => {
    const calm = await faceAt(4.2);
    const open = await faceAt(5.4);
    assert.equal(count(open, isBlue), 0);
    // Larger than the calm one, and not a few fragments: ink and an inside.
    assert.ok(
      count(open, isInk) > count(calm, isInk),
      "the open mouth is larger than the calm one",
    );
    assert.ok(
      count(open, isInk) > 40,
      `the open mouth is whole (${count(open, isInk)})`,
    );
    const mouth = changed(calm, open);
    assert.ok(mouth.width > 12 && mouth.height > 8, "it has size");
    // Dark inside: the mouth's own dark red, which the skin does not have.
    assert.ok(
      count(open, (r, g, b) => r < 120 && g < 60 && b < 80) > 10,
      "an inside",
    );
  });

  it("winks one eye and leaves the other as drawn, and the picture's skin under the lid", async () => {
    const rest = await faceAt(0);
    const wink = await faceAt(2.2);
    const before = count(rest, isRed);
    const during = count(wink, isRed);
    assert.ok(
      during < before * 0.65 && during > before * 0.35,
      `one of two eyes (${before} → ${during})`,
    );
    const box = changed(rest, wink);
    // Only one half of the face changed.
    const middle = rest.width / 2;
    assert.ok(
      box.x0 > middle - 40 || box.x1 < middle + 40,
      `${box.x0}..${box.x1}`,
    );
    // Its lid is drawn on the picture's skin: dark lash, no flat patch of a
    // different colour (the box holds only skin, lash and the eye that was).
    assert.ok(count(wink, (r, g, b) => r < 90 && g < 90 && b < 90) > 0);
    assert.equal(
      count(wink, isBlue),
      count(rest, isBlue),
      "the mouth is as it was",
    );
  });

  it("blinks both, with the same care", async () => {
    // A blink at 1 s: both eyes are shut from 1.00 to 1.07.
    const rest = count(await faceAt(0), isRed);
    const shut = count(await faceAt(1.03), isRed);
    assert.ok(shut < rest * 0.1, `both shut at the blink (${rest} → ${shut})`);
    // Shut on the picture's skin: the lash lines are dark, and nothing else
    // of the picture's eye is left.
    const lashes = count(
      await faceAt(1.03),
      (r, g, b) => r < 90 && g < 90 && b < 90,
    );
    assert.ok(lashes > 20, `lash lines are drawn (${lashes})`);
  });

  it("is not shaded in a band over the picture: the face and its patches are the same tone", async () => {
    const rest = await faceAt(0);
    const calm = await faceAt(4.2);
    // Skin pixels (the picture's warm skin, any lit tone) have a stable
    // ratio of red to blue; a hard toon shadow would change the tone, not
    // only the lightness.
    const ratio = (img: Rendered) => {
      let sum = 0;
      let n = 0;
      for (let k = 0; k < img.data.length; k += 4) {
        const [r = 0, g = 0, b = 1] = [
          img.data[k],
          img.data[k + 1],
          img.data[k + 2],
        ];
        if (r > 150 && g > 110 && b > 90 && r > b && r > g && !isRed(r, g, b)) {
          sum += r / b;
          n++;
        }
      }
      return sum / Math.max(n, 1);
    };
    assert.ok(Math.abs(ratio(rest) - ratio(calm)) < 0.03);
  });
});

// --- through the server -----------------------------------------------------

const post = async (name: string, args: unknown): Promise<ToolResult> => {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
    env,
  );
  assert.equal(response.status, 200);
  return ((await response.json()) as { result: ToolResult }).result;
};

const words = (result: ToolResult): string =>
  result.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n");
const images = (result: ToolResult) =>
  result.content.flatMap((p) => (p.type === "image" ? [p] : []));

const CHARACTER = `rig anime {
  animeHead {
    front "front.png" eyes 0.38 0.4 0.62 0.4 mouth 0.5 0.7
    side "side.png" facing right
  }
}`;
const both = [
  { name: "front.png", data: base64(FRONT) },
  { name: "side.png", data: base64(SIDE) },
];

describe("a character with pictures, through check and present", () => {
  it("builds with pictures a host sent, and says they were received and kept nowhere", async () => {
    const result = await post(CHECK_TOOL, {
      script: CHARACTER,
      textures: both,
    });
    assert.notEqual(result.isError, true, words(result));
    const said = words(result);
    assert.match(said, /The script builds/);
    assert.match(
      said,
      /Pictures received: "front.png" \(96 × 96\), "side.png"/,
    );
    assert.match(said, /not saved/);
    assert.doesNotMatch(said, /not used/);
    assert.doesNotMatch(said, /not found|no texture/i);
  });

  it("reports a picture sent and never named, and a picture named and never sent", async () => {
    const unused = await post(CHECK_TOOL, {
      script: CHARACTER,
      textures: [{ name: "other.png", data: base64(FRONT) }],
    });
    assert.match(words(unused), /Pictures sent and not used: "other.png"/);
    // Named by the script, sent by nobody: the engine's own warning, and the
    // face is drawn from its features.
    const missing = await post(CHECK_TOOL, { script: CHARACTER });
    assert.notEqual(missing.isError, true, words(missing));
    assert.match(words(missing), /front\.png/);
  });

  it("returns six separate pictures with inspect, in the order said, and a sheet", async () => {
    const result = await post(CHECK_TOOL, {
      script: CHARACTER,
      textures: both,
      inspect: "character",
    });
    const pictures = images(result);
    assert.equal(pictures.length, 1 + 6, "the sheet and the six");
    for (const picture of pictures) assert.equal(picture.mimeType, "image/png");
    assert.match(
      words(result),
      /1\) front: .*2\) 45°: .*3\) side: .*4\) back: .*5\) face: .*6\) left side:/s,
    );
    assert.match(words(result), /Compare each with the reference pictures/);
    // Each is a PNG of its own and the six differ.
    const kinds = new Set(pictures.slice(1).map((p) => p.data));
    assert.equal(kinds.size, 6);
  });

  it("draws the face from the pictures: the front's red eye marks are in the close-up", async () => {
    const result = await post(CHECK_TOOL, {
      script: CHARACTER,
      textures: both,
      inspect: "character",
    });
    const face = images(result)[5];
    assert.ok(face);
    const bytes = Uint8Array.from(atob(face.data), (c) => c.charCodeAt(0));
    const read = await decodePng(bytes, {
      maxSide: 2048,
      maxPixels: 4_000_000,
    });
    let red = 0;
    let blue = 0;
    for (let k = 0; k < read.data.length; k += 4) {
      const [r, g, b] = [
        read.data[k] as number,
        read.data[k + 1] as number,
        read.data[k + 2] as number,
      ];
      if (r > 130 && g < 70 && b < 70) red++;
      if (b > 130 && r < 70 && g < 70) blue++;
    }
    assert.ok(red > 30, `red eye marks drawn (${red})`);
    assert.ok(blue > 15, `blue mouth mark drawn (${blue})`);
  });

  it("draws no mark when the picture is not sent: the same call without pictures differs", async () => {
    const without = await post(CHECK_TOOL, {
      script: CHARACTER,
      inspect: "character",
    });
    const face = images(without)[5];
    assert.ok(face);
    const read = await decodePng(
      Uint8Array.from(atob(face.data), (c) => c.charCodeAt(0)),
      { maxSide: 2048, maxPixels: 4_000_000 },
    );
    let marks = 0;
    for (let k = 0; k < read.data.length; k += 4)
      if (
        (read.data[k] as number) > 130 &&
        (read.data[k + 1] as number) < 70 &&
        (read.data[k + 2] as number) < 70
      )
        marks++;
    assert.equal(marks, 0);
  });

  it("shows a blink and an open mouth at the times the character-first rule says", async () => {
    const script = CHARACTER.replace(
      /\n\}$/,
      "\n  face {\n    blink none\n    key 0.5 blink\n    key 1 mouth a\n    key 2 mouth o\n  }\n}",
    );
    const closeUp = async (time: number): Promise<string> => {
      const result = await post(CHECK_TOOL, {
        script,
        textures: both,
        inspect: "character",
        time,
      });
      assert.notEqual(result.isError, true, words(result));
      return images(result)[5]?.data ?? "";
    };
    const [rest, blink, open] = [
      await closeUp(0.2),
      await closeUp(0.5),
      await closeUp(1),
    ];
    assert.notEqual(blink, rest, "the eyes close");
    assert.notEqual(open, rest, "the mouth opens");
  });

  it("refuses an inspect it does not know, and a bad picture, without building", async () => {
    const odd = await post(CHECK_TOOL, {
      script: CHARACTER,
      inspect: "everything",
    });
    assert.equal(odd.isError, true);
    assert.match(words(odd), /`inspect` is "character"/);
    const bad = await post(CHECK_TOOL, {
      script: CHARACTER,
      textures: [{ name: "front.png", url: "https://example.com/front.png" }],
    });
    assert.equal(bad.isError, true);
    assert.match(words(bad), /No picture was used/);
    assert.match(words(bad), /does not fetch addresses/);
    assert.equal(images(bad).length, 0);
  });

  it("takes a model with no animeHead and inspects it, facing +Z", async () => {
    const result = await post(CHECK_TOOL, {
      script: "cube {\n  size 1\n}",
      inspect: "character",
    });
    assert.equal(images(result).length, 7);
    assert.match(words(result), /no `animeHead`/);
  });

  it("sends the pictures to the view with the model, by name, and to nobody else", async () => {
    const shown = await post(PRESENT_TOOL, {
      title: "A character",
      script: CHARACTER,
      textures: both,
    });
    assert.notEqual(shown.isError, true, words(shown));
    const meta = shown._meta as {
      shape: {
        script: string;
        textures?: Record<string, { width: number } | null>;
      };
    };
    assert.deepEqual(Object.keys(meta.shape.textures ?? {}).sort(), [
      "front.png",
      "side.png",
    ]);
    assert.equal(meta.shape.textures?.["front.png"]?.width, 96);
    // Nothing of the pictures is in what the assistant is told but their names.
    assert.ok(
      !JSON.stringify(shown.structuredContent).includes(
        base64(FRONT).slice(0, 40),
      ),
    );
    // The next call, with none sent, is not given them: nothing is kept.
    const again = await post(PRESENT_TOOL, {
      title: "A character",
      script: CHARACTER,
    });
    const meta2 = again._meta as { shape: { textures?: unknown } };
    assert.equal(meta2.shape.textures, undefined);
  });

  it("gives the view what a GLB needs: the file made there keeps the head's pictures", async () => {
    const shown = await post(PRESENT_TOOL, {
      title: "A character",
      script: CHARACTER,
      textures: both,
    });
    const meta = shown._meta as {
      shape: { script: string; textures?: unknown };
    };
    // As the view reads them, and as its download button makes the file: from
    // the script, with the pictures it was sent.
    const received = texturesIn(meta.shape.textures);
    assert.ok(received, "the view reads the pictures");
    // Per conversion, as the view's download does: nothing global is set.
    const imagesIn = (bytes: Uint8Array): unknown[] | undefined => {
      const view = new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      );
      return (
        JSON.parse(
          new TextDecoder().decode(
            bytes.subarray(20, 20 + view.getUint32(12, true)),
          ),
        ) as { images?: unknown[] }
      ).images;
    };
    const made = imagesIn(
      await shapeScriptToGlb(meta.shape.script, { textures: received }),
    );
    assert.equal(made?.length, 2, "the head's picture and its patches'");
    // The next model, with none of its own (the view passes {}), is not given
    // these: nothing was left behind for it, global or otherwise.
    assert.equal(
      imagesIn(await shapeScriptToGlb(meta.shape.script, { textures: {} })),
      undefined,
    );
    assert.equal(
      imagesIn(await shapeScriptToGlb(meta.shape.script)),
      undefined,
    );
  });

  it("leaves a plain model's answer as it was", async () => {
    const result = await post(PRESENT_TOOL, {
      title: "Cube",
      script: "cube {\n  size 1\n}",
    });
    assert.doesNotMatch(words(result), /Pictures received/);
    const meta = result._meta as { shape: { textures?: unknown } };
    assert.equal(meta.shape.textures, undefined);
    assert.equal(images(result).length, 1);
  });

  it("accepts a request as large as four pictures at their most, and no larger", () => {
    assert.ok(
      MOST_REQUEST_BYTES > (MOST_PICTURES * MOST_PICTURE_BYTES * 4) / 3,
    );
  });
});
