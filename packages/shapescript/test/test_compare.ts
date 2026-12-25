// A render beside a reference picture (COMPARE.md): where each is put and at
// what size, which label is over which, what is refused of a picture a
// stranger may have written (before a byte of it is inflated, where that can
// be told), and that the comparison itself stays within its bytes.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { encodeRgbaPng } from "../src/export/png";
import {
  COMPARISON_LIMITS,
  ComparisonError,
  LEAST_PANEL_HEIGHT,
  MOST_COMPARISON_WIDTH,
  compareWithReference,
  isComparisonError,
  readComparisonPicture,
  type CompareOptions,
  type ComparisonInput,
  type ComparisonPicture,
} from "../src/export/compare";
import * as renderEntry from "../src/render/index";
import * as mainEntry from "../src/index";

type Rgba = [number, number, number, number];
const RED: Rgba = [255, 0, 0, 255];
const BLUE: Rgba = [0, 0, 255, 255];
const BAND = [28, 32, 39, 255];
const INK = [240, 242, 245, 255];
/** The label's band over panels too narrow for the larger letters. */
const SMALL_BAND = 13;
/** Across a label, the top middle dot of its third letter: F of REFERENCE
 *  has one, N of RENDER has none. */
const THIRD_LETTER = 3 + 2 * 6 + 2;

const solid = (width: number, height: number, colour: Rgba) => {
  const data = new Uint8Array(width * height * 4);
  for (let k = 0; k < width * height; k++) data.set(colour, k * 4);
  return { width, height, data };
};
/** Pixels that do not compress: the same ones every run. */
const noise = (width: number, height: number): ComparisonPicture => {
  const data = new Uint8Array(width * height * 4);
  let seed = 12345;
  for (let k = 0; k < data.length; k++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    data[k] = k % 4 === 3 ? 255 : (seed >>> 16) & 0xff;
  }
  return { width, height, data };
};
const pixel = (picture: ComparisonPicture, x: number, y: number): number[] => {
  const at = (y * picture.width + x) * 4;
  return Array.from(picture.data.subarray(at, at + 4));
};
const pngOf = ({ width, height, data }: ComparisonPicture) =>
  encodeRgbaPng(data, width, height);
const base64 = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("base64");
/** `values`, `count` times over. */
const repeated = (count: number, ...values: number[]): number[] =>
  Array.from({ length: count }, () => values).flat();

// A PNG written by hand, so that one can be written wrong.
const CRC = new Uint32Array(256).map((_, n) => {
  let value = n;
  for (let k = 0; k < 8; k++)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (const byte of out.subarray(4, 8 + data.length))
    crc = (CRC[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return out;
}
interface Written {
  width: number;
  height: number;
  depth?: number;
  colour?: number;
  interlace?: number;
  /** The chunk's own bytes: a zlib stream, when it is a good one. */
  idat: Uint8Array;
  /** Chunks between the header and the pixel data. */
  before?: [string, number[]][];
}
function written(file: Written): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, file.width);
  view.setUint32(4, file.height);
  header[8] = file.depth ?? 8;
  header[9] = file.colour ?? 6;
  header[12] = file.interlace ?? 0;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    ...(file.before ?? []).map(([type, data]) =>
      chunk(type, Uint8Array.from(data)),
    ),
    chunk("IDAT", file.idat),
    chunk("IEND", new Uint8Array(0)),
  ];
  return Uint8Array.from(parts.flatMap((part) => Array.from(part)));
}
/** `height` unfiltered rows, each of `row` (its bytes after the filter's). */
const rows = (height: number, row: number[]): Uint8Array =>
  deflateSync(Uint8Array.from(repeated(height, 0, ...row)));
/** Pixel data that is no zlib stream: never to be looked at. */
const JUNK = Uint8Array.from([1, 2, 3, 4]);

const refusal = (pattern: RegExp) => (cause: unknown) => {
  assert.ok(cause instanceof ComparisonError, String(cause));
  assert.ok(isComparisonError(cause));
  assert.match(cause.message, pattern);
  return true;
};
const RENDER = solid(64, 32, RED);
/** A comparison with `reference`, which is to be refused. */
const refuses = (
  reference: unknown,
  pattern: RegExp,
  options: CompareOptions = {},
) =>
  assert.rejects(
    compareWithReference(RENDER, reference as ComparisonInput, options),
    refusal(pattern),
  );

describe("a render beside its reference", () => {
  it("puts the reference on the left, at the render's height, each in its own shape", async () => {
    const compared = await compareWithReference(
      await pngOf(RENDER),
      await pngOf(solid(32, 32, BLUE)),
    );
    assert.deepEqual(compared.order, ["REFERENCE", "RENDER"]);
    assert.equal(compared.width, 32 + 8 + 64);
    assert.equal(compared.height, SMALL_BAND + 32);
    assert.deepEqual(compared.panels, [
      {
        label: "REFERENCE",
        left: 0,
        top: SMALL_BAND,
        width: 32,
        height: 32,
        source: { width: 32, height: 32 },
      },
      {
        label: "RENDER",
        left: 40,
        top: SMALL_BAND,
        width: 64,
        height: 32,
        source: { width: 64, height: 32 },
      },
    ]);
    const drawn = await readComparisonPicture(compared.png);
    assert.equal(drawn.width, compared.width);
    assert.equal(drawn.height, compared.height);
    assert.deepEqual(pixel(drawn, 16, SMALL_BAND + 16), BLUE);
    assert.deepEqual(pixel(drawn, 40 + 32, SMALL_BAND + 16), RED);
    // Between them, and around the letters: the band's own colour.
    assert.deepEqual(pixel(drawn, 35, SMALL_BAND + 16), BAND);
    assert.deepEqual(pixel(drawn, 0, 0), BAND);
    // "R" begins both labels: its top left dot, three dots in and down.
    assert.deepEqual(pixel(drawn, 3, 3), INK);
    assert.deepEqual(pixel(drawn, 40 + 3, 3), INK);
    // The third letter tells them apart.
    assert.deepEqual(pixel(drawn, THIRD_LETTER, 3), INK);
    assert.deepEqual(pixel(drawn, 40 + THIRD_LETTER, 3), BAND);
    // A label too long for its panel is cut at the panel: where its sixth
    // letter would have a dot, between the panels, there is none.
    assert.deepEqual(pixel(drawn, 36, 3), BAND);
  });

  it("puts the render first when asked, and the labels with it", async () => {
    const compared = await compareWithReference(RENDER, solid(32, 32, BLUE), {
      order: "render-first",
    });
    assert.deepEqual(compared.order, ["RENDER", "REFERENCE"]);
    assert.deepEqual(
      compared.panels.map(({ label, left, width }) => [label, left, width]),
      [
        ["RENDER", 0, 64],
        ["REFERENCE", 72, 32],
      ],
    );
    const drawn = await readComparisonPicture(compared.png);
    assert.deepEqual(pixel(drawn, 32, SMALL_BAND + 16), RED);
    assert.deepEqual(pixel(drawn, 72 + 16, SMALL_BAND + 16), BLUE);
    assert.deepEqual(pixel(drawn, THIRD_LETTER, 3), BAND);
    assert.deepEqual(pixel(drawn, 72 + THIRD_LETTER, 3), INK);
  });

  it("brings a reference of another size to the render's height, its shape kept", async () => {
    const wide = await compareWithReference(
      solid(64, 64, RED),
      solid(200, 100, BLUE),
    );
    assert.deepEqual(
      wide.panels.map(({ width, height }) => [width, height]),
      [
        [128, 64],
        [64, 64],
      ],
    );
    // A smaller one is enlarged; the render never is.
    const small = await compareWithReference(
      solid(64, 64, RED),
      solid(16, 32, BLUE),
    );
    assert.deepEqual(
      small.panels.map(({ width, height }) => [width, height]),
      [
        [32, 64],
        [64, 64],
      ],
    );
    const drawn = await readComparisonPicture(small.png);
    assert.deepEqual(pixel(drawn, 31, small.height - 1), BLUE);
  });

  it("writes the larger letters over panels wide enough for them", async () => {
    const compared = await compareWithReference(
      solid(160, 64, RED),
      solid(160, 64, BLUE),
    );
    assert.equal(compared.height, 26 + 64);
    const drawn = await readComparisonPicture(compared.png);
    // Each dot is two pixels a side.
    assert.deepEqual(pixel(drawn, 6, 6), INK);
    assert.deepEqual(pixel(drawn, 7, 7), INK);
    assert.deepEqual(pixel(drawn, 5, 5), BAND);
  });

  it("draws a transparent pixel over white, and a half-covered one between", async () => {
    const reference = solid(16, 16, [0, 0, 0, 0]);
    reference.data.set([0, 0, 0, 128], 0);
    const compared = await compareWithReference(solid(16, 16, RED), reference);
    const drawn = await readComparisonPicture(compared.png);
    assert.deepEqual(pixel(drawn, 8, SMALL_BAND + 8), [255, 255, 255, 255]);
    assert.deepEqual(pixel(drawn, 0, SMALL_BAND), [127, 127, 127, 255]);
  });

  it("is no wider than its most, with both shapes kept", async () => {
    const compared = await compareWithReference(
      solid(1600, 400, RED),
      solid(1600, 400, BLUE),
    );
    assert.ok(compared.width <= MOST_COMPARISON_WIDTH, `${compared.width}`);
    for (const { width, height } of compared.panels) {
      assert.ok(height < 400);
      assert.ok(Math.abs(width - height * 4) <= 1, `${width} × ${height}`);
    }
    assert.equal(compared.panels[0].height, compared.panels[1].height);
  });

  it("is made smaller until it fits its bytes, and refused where it cannot", async () => {
    const noisy = noise(256, 256);
    const whole = await compareWithReference(noisy, noisy);
    assert.equal(whole.panels[0].height, 256);
    const most = Math.floor(whole.png.length / 3);
    const fitted = await compareWithReference(noisy, noisy, {
      maxOutputBytes: most,
    });
    assert.ok(fitted.png.length <= most, `${fitted.png.length} > ${most}`);
    assert.ok(fitted.panels[0].height < 256);
    assert.ok(fitted.panels[0].height >= LEAST_PANEL_HEIGHT);
    assert.equal(fitted.panels[0].width, fitted.panels[0].height);
    await assert.rejects(
      compareWithReference(noisy, noisy, { maxOutputBytes: 1000 }),
      refusal(/does not fit in 1000 bytes/),
    );
  });

  it("is exported by `./render`, and by the main entry for a caller with no Node", () => {
    assert.equal(renderEntry.compareWithReference, compareWithReference);
    assert.equal(renderEntry.readComparisonPicture, readComparisonPicture);
    assert.equal(renderEntry.ComparisonError, ComparisonError);
    assert.equal(mainEntry.compareWithReference, compareWithReference);
    assert.equal(mainEntry.isComparisonError, isComparisonError);
  });
});

describe("a picture as it may be given", () => {
  it("is read from bytes, base64 text and a PNG's data address", async () => {
    const png = await pngOf(solid(32, 32, BLUE));
    for (const given of [
      png,
      Buffer.from(png),
      base64(png),
      `data:image/png;base64,${base64(png)}`,
      base64(png).replace(/(.{40})/g, "$1\n"),
    ]) {
      const read = await readComparisonPicture(given);
      assert.equal(read.width, 32);
      assert.deepEqual(pixel(read, 31, 31), BLUE);
    }
  });

  it("is read through each row filter, in place", async () => {
    // The first row says each pixel by the one to its left, thirteen rows by
    // the row above, one by the average of the two and one by Paeth's choice.
    const first = [1, 10, 20, 30, 255, ...repeated(15 * 4, 0)];
    const up = [2, ...repeated(16 * 4, 0)];
    const average = [3, 5, 10, 15, 128, ...repeated(15 * 4, 0)];
    const paeth = [4, ...repeated(16 * 4, 0)];
    const read = await readComparisonPicture(
      written({
        width: 16,
        height: 16,
        idat: deflateSync(
          Uint8Array.from([
            ...first,
            ...repeated(13, ...up),
            ...average,
            ...paeth,
          ]),
        ),
      }),
    );
    for (const [x, y] of [
      [0, 0],
      [15, 0],
      [15, 13],
      [0, 14],
      [1, 14],
      [0, 15],
      [15, 15],
    ] as const)
      assert.deepEqual(pixel(read, x, y), [10, 20, 30, 255], `${x}, ${y}`);
  });

  it("is read from a palette, greys of 1 and 16 bits, and a keyed colour", async () => {
    const palette = await readComparisonPicture(
      written({
        width: 16,
        height: 16,
        colour: 3,
        before: [
          ["PLTE", [255, 0, 0, 0, 255, 0]],
          ["tRNS", [255, 0]],
        ],
        idat: rows(16, [...repeated(8, 0), ...repeated(8, 1)]),
      }),
    );
    assert.deepEqual(pixel(palette, 0, 0), [255, 0, 0, 255]);
    assert.deepEqual(pixel(palette, 15, 15), [0, 255, 0, 0]);
    const bits = await readComparisonPicture(
      written({
        width: 16,
        height: 16,
        colour: 0,
        depth: 1,
        idat: rows(16, [0xff, 0x00]),
      }),
    );
    assert.deepEqual(pixel(bits, 7, 3), [255, 255, 255, 255]);
    assert.deepEqual(pixel(bits, 8, 3), [0, 0, 0, 255]);
    const deep = await readComparisonPicture(
      written({
        width: 16,
        height: 16,
        colour: 0,
        depth: 16,
        idat: rows(16, repeated(16, 0x80, 0x12)),
      }),
    );
    assert.deepEqual(pixel(deep, 9, 9), [128, 128, 128, 255]);
    const keyed = await readComparisonPicture(
      written({
        width: 16,
        height: 16,
        colour: 2,
        before: [["tRNS", [0, 9, 0, 8, 0, 7]]],
        idat: rows(16, [9, 8, 7, ...repeated(15, 1, 2, 3)]),
      }),
    );
    assert.deepEqual(pixel(keyed, 0, 0), [9, 8, 7, 0]);
    assert.deepEqual(pixel(keyed, 1, 0), [1, 2, 3, 255]);
  });
});

describe("a reference that is refused", () => {
  it("is anything that is not a PNG, in a sentence that names it", async () => {
    await refuses(new Uint8Array(0), /^the reference picture is not a PNG/);
    await refuses(
      Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...repeated(60, 0)]),
      /not a PNG file \(the signature is wrong\)/,
    );
    const words = Buffer.from("hello, this is not a picture at all");
    await refuses(base64(words), /not a PNG file/);
    for (const given of [undefined, null, 7, "", [], { url: "x" }])
      await refuses(given, /is a PNG file as bytes, or as base64 text/);
    await refuses("!!!! not base64 !!!!", /not valid base64/);
    await refuses("QUJD=QUJD", /not valid base64/);
    await refuses(
      "data:image/jpeg;base64,/9j/4AAQ",
      /not a PNG \(only `data:image\/png;base64,` is read\)/,
    );
  });

  it("is an address or a path: none is fetched or read", async () => {
    for (const given of [
      "https://example.com/reference.png",
      "http://127.0.0.1/reference.png",
      "file:///etc/passwd",
      "/tmp/reference.png",
      "./reference.png",
      "~/reference.png",
      "C:\\pictures\\reference.png",
    ])
      await refuses(given, /an address or a path, and none is fetched/);
  });

  it("is a PNG cut short or damaged", async () => {
    const png = await pngOf(solid(32, 32, BLUE));
    await refuses(png.slice(0, png.length - 20), /a chunk runs past its end/);
    await refuses(png.slice(0, png.length - 12), /no pixel data, or no end/);
    // The last byte of the pixel data, before its check and the end chunk.
    const flipped = png.slice();
    const last = png.length - 12 - 4 - 1;
    flipped[last] = (flipped[last] as number) ^ 0xff;
    await refuses(flipped, /damaged \(a chunk's check fails\)/);
    await refuses(
      written({ width: 32, height: 32, idat: JUNK }),
      /pixel data that is not valid \(it does not inflate\)/,
    );
    await refuses(
      written({
        width: 32,
        height: 32,
        idat: deflateSync(new Uint8Array(100)),
      }),
      /less pixel data than its header says/,
    );
    await refuses(
      written({
        width: 16,
        height: 16,
        colour: 3,
        idat: rows(16, repeated(16, 0)),
      }),
      /no palette for its colours/,
    );
    await refuses(
      written({
        width: 16,
        height: 16,
        colour: 3,
        before: [["PLTE", [1, 2, 3]]],
        idat: rows(16, repeated(16, 5)),
      }),
      /names a colour past its palette/,
    );
    const filtered = new Uint8Array((16 * 4 + 1) * 16);
    filtered[0] = 9;
    await refuses(
      written({ width: 16, height: 16, idat: deflateSync(filtered) }),
      /a row filter PNG does not have/,
    );
  });

  it("is past its size before a byte of it is inflated", async () => {
    // What would inflate to far more than the header's pixels is stopped.
    await refuses(
      written({
        width: 32,
        height: 32,
        idat: deflateSync(new Uint8Array(5_000_000)),
      }),
      /more pixel data than its header says/,
    );
    // A header that asks for more than is read: the pixel data is never
    // looked at (here it is not even a zlib stream).
    await refuses(
      written({ width: 60_000, height: 60_000, idat: JUNK }),
      /60000 × 60000 pixels, and the most is 4096 on a side/,
    );
    await refuses(
      written({ width: 3000, height: 3000, idat: JUNK }),
      /3000 × 3000 pixels, and the most is 4194304 pixels/,
    );
    await refuses(
      written({ width: 0, height: 32, idat: JUNK }),
      /has no pixels/,
    );
    await refuses(
      written({ width: 8, height: 64, idat: JUNK }),
      /8 × 64 pixels, and the least is 16 on a side/,
    );
    await refuses(
      written({ width: 400, height: 16, idat: JUNK }),
      /one side may be at most 8 times the other/,
    );
    await refuses(
      written({ width: 32, height: 32, interlace: 1, idat: JUNK }),
      /interlaced/,
    );
    await refuses(
      written({ width: 32, height: 32, depth: 3, idat: JUNK }),
      /colour type or bit depth/,
    );
  });

  it("is past the caller's own limits, in place of the usual ones", async () => {
    const png = await pngOf(solid(64, 64, BLUE));
    await refuses(png, /64 × 64 pixels, and the most is 48 on a side/, {
      referenceLimits: { maxSide: 48 },
    });
    await refuses(png, /and the most is 1000 pixels/, {
      referenceLimits: { maxPixels: 1000 },
    });
    await refuses(png, /bytes, and the most is 10$/, {
      referenceLimits: { maxBytes: 10 },
    });
    await refuses(base64(png), /is longer than 10 bytes/, {
      referenceLimits: { maxBytes: 10 },
    });
    await refuses(
      new Uint8Array(COMPARISON_LIMITS.maxBytes + 1),
      /is 8000001 bytes, and the most is 8000000/,
    );
    await refuses(png, /`maxSide` is a number of 1 or more/, {
      referenceLimits: { maxSide: Number.NaN },
    });
    // The render has its own.
    await assert.rejects(
      compareWithReference(RENDER, png, { renderLimits: { maxSide: 48 } }),
      refusal(/^the rendered picture is 64 × 32 pixels, and the most is 48/),
    );
  });

  it("is pixels that are not what they say", async () => {
    await refuses(
      { width: 32, height: 32, data: new Uint8Array(10) },
      /10 bytes of pixels, and 32 × 32 RGBA is 4096/,
    );
    await refuses(
      { width: 32.5, height: 32, data: new Uint8Array(4160) },
      /is not pixels/,
    );
    await refuses({ width: 32, height: 32, data: [1, 2, 3] }, /is not pixels/);
  });
});

describe("what else is refused", () => {
  it("is a render that cannot be read, named as the render", async () => {
    await assert.rejects(
      compareWithReference(
        Uint8Array.from([137, 80, 78, 71]),
        solid(32, 32, BLUE),
      ),
      refusal(/^the rendered picture is not a PNG file/),
    );
    await assert.rejects(
      compareWithReference("https://example.com/r.png", solid(32, 32, BLUE)),
      refusal(/^the rendered picture is an address or a path/),
    );
  });

  it("is an option that is not one", async () => {
    const reference = solid(32, 32, BLUE);
    await refuses(reference, /`order` is "reference-first" or "render-first"/, {
      order: "sideways" as "render-first",
    });
    for (const maxOutputBytes of [0, -1, Number.NaN, Infinity])
      await refuses(reference, /`maxOutputBytes` is a number of 1 or more/, {
        maxOutputBytes,
      });
  });
});
