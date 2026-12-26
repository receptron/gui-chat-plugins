// The contact sheet `mulmo3d storyboard` and `mulmo3d compare` write
// (src/cli/sheet): made here from PNGs whose pixels are known, read back, and
// looked at where a tile, a rail and a label must be; and what it says
// changed between two frames, against numbers worked out by hand.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readComparisonPicture } from "../src/export/compare";
import { encodeRgbaPng } from "../src/export/png";
import {
  MOST_SHEET_FRAMES,
  SheetError,
  makeSheet,
  timeLabel,
} from "../src/cli/sheet";

import { describeRevision, describeContinuity } from "../src/cli/continuity";

const W = 160;
const H = 90;
const MARGIN = 16;
const GUTTER = 12;
const RAIL = 24; // 7 rows of 2 pixels, and 5 above and below
const BACKGROUND = [15, 17, 21, 255];
const BACKDROP = [24, 27, 33];

type Colour = [number, number, number, number?];

/** A PNG of one colour, but `patch` pixels from the top left of another. */
async function frame(
  colour: Colour,
  other?: { colour: Colour; pixels: number },
  width = W,
  height = H,
): Promise<Uint8Array> {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const [r, g, b, a = 255] =
      other && i < other.pixels ? other.colour : colour;
    data.set([r, g, b, a], i * 4);
  }
  return encodeRgbaPng(data, width, height);
}

const read = (png: Uint8Array) =>
  readComparisonPicture(png, "the sheet", {
    maxSide: 16384,
    maxPixels: 16_000_000,
  });

const pixel = (
  sheet: { width: number; data: Uint8Array | Uint8ClampedArray },
  x: number,
  y: number,
) => [
  ...sheet.data.subarray(
    (y * sheet.width + x) * 4,
    (y * sheet.width + x) * 4 + 4,
  ),
];

/** How many pixels of a rectangle are not the background. */
function inked(
  sheet: { width: number; data: Uint8Array | Uint8ClampedArray },
  x: number,
  y: number,
  w: number,
  h: number,
) {
  let count = 0;
  for (let j = y; j < y + h; j++)
    for (let i = x; i < x + w; i++)
      if (pixel(sheet, i, j).join() !== BACKGROUND.join()) count++;
  return count;
}

describe("a storyboard sheet", () => {
  it("lays the frames out in rows, each under its time", async () => {
    const colours: Colour[] = [
      [200, 30, 30],
      [30, 200, 30],
      [30, 30, 200],
      [200, 200, 30],
    ];
    const made = await makeSheet({
      times: [0, 0.5, 1, 1.5],
      width: W,
      height: H,
      columns: 3,
      before: await Promise.all(colours.map((colour) => frame(colour))),
    });
    assert.equal(made.changes, undefined);
    const sheet = await read(made.png);
    assert.equal(sheet.width, MARGIN * 2 + 3 * W + 2 * GUTTER);
    assert.equal(sheet.height, MARGIN * 2 + 2 * (RAIL + H) + GUTTER);
    colours.forEach(([r, g, b], index) => {
      const x = MARGIN + (index % 3) * (W + GUTTER);
      const y = MARGIN + Math.floor(index / 3) * (RAIL + H + GUTTER) + RAIL;
      for (const [dx, dy] of [
        [0, 0],
        [W - 1, H - 1],
        [W >> 1, H >> 1],
      ] as const)
        assert.deepEqual(pixel(sheet, x + dx, y + dy), [r, g, b, 255]);
      // The time is written in the rail, and nothing is written in a gutter.
      assert.ok(inked(sheet, x, y - RAIL, W, RAIL - 1) > 20, `rail ${index}`);
    });
    assert.deepEqual(pixel(sheet, 0, 0), BACKGROUND);
    assert.equal(inked(sheet, MARGIN + W + 1, MARGIN, GUTTER - 2, RAIL + H), 0);
    // The last row has one frame: the rest of it is background.
    const second = MARGIN + RAIL + H + GUTTER;
    assert.equal(
      inked(
        sheet,
        MARGIN + W + 1,
        second,
        sheet.width - MARGIN - W - 1,
        RAIL + H,
      ),
      0,
    );
  });

  it("has no more columns than frames, and says a time to two places", async () => {
    const made = await makeSheet({
      times: [2],
      width: W,
      height: H,
      columns: 3,
      before: [await frame([9, 9, 9])],
    });
    const sheet = await read(made.png);
    assert.equal(sheet.width, MARGIN * 2 + W);
    assert.equal(timeLabel(2), "2.00s");
    assert.equal(timeLabel(0.125), "0.13s");
  });

  it("writes different times differently", async () => {
    const before = [await frame([9, 9, 9])];
    const sheet = (time: number) =>
      makeSheet({ times: [time], width: W, height: H, columns: 1, before });
    const [a, b, again] = await Promise.all([sheet(1), sheet(2), sheet(1)]);
    assert.notDeepEqual(a?.png, b?.png);
    assert.deepEqual(a?.png, again?.png);
  });

  it("draws a transparent frame over the backdrop", async () => {
    const made = await makeSheet({
      times: [0],
      width: W,
      height: H,
      columns: 1,
      before: [await frame([255, 255, 255, 0])],
    });
    const sheet = await read(made.png);
    assert.deepEqual(pixel(sheet, MARGIN + 5, MARGIN + RAIL + 5), [
      ...BACKDROP,
      255,
    ]);
  });
});

describe("a comparison sheet", () => {
  it("pairs A and B for each time and measures what changed", async () => {
    const grey: Colour = [100, 100, 100];
    // A quarter of the second frame changes, by 51, 0 and 102 levels.
    const quarter = (W * H) / 4;
    const made = await makeSheet({
      times: [0, 1],
      width: W,
      height: H,
      columns: 1,
      before: [await frame(grey), await frame(grey)],
      after: [
        await frame(grey),
        await frame(grey, { colour: [151, 100, 202], pixels: quarter }),
      ],
    });
    assert.deepEqual(made.changes?.[0], {
      time: 0,
      changedFraction: 0,
      meanAbsoluteError: 0,
    });
    const change = made.changes?.[1];
    assert.equal(made.changes?.length, 2);
    assert.equal(change?.time, 1);
    assert.equal(change?.changedFraction, 0.25);
    // (51 + 0 + 102) / (3 × 255) over a quarter of the pixels.
    assert.ok(Math.abs((change?.meanAbsoluteError ?? 0) - 0.05) < 1e-12);

    const sheet = await read(made.png);
    assert.equal(sheet.width, MARGIN * 2 + W * 2 + 4);
    assert.equal(sheet.height, MARGIN * 2 + 2 * (RAIL + H) + GUTTER);
    const y = MARGIN + RAIL + H + GUTTER + RAIL;
    const bx = MARGIN + W + 4;
    assert.deepEqual(pixel(sheet, MARGIN, y), [100, 100, 100, 255]);
    assert.deepEqual(pixel(sheet, bx, y), [151, 100, 202, 255]);
    assert.deepEqual(pixel(sheet, bx + W - 1, y + H - 1), [100, 100, 100, 255]);
    // A's label is amber and B's is blue, each at the left of its own tile.
    const label = MARGIN + 3;
    const [ar, , ab] = pixel(sheet, MARGIN, label);
    const [br, , bb] = pixel(sheet, bx, label);
    assert.ok((ar ?? 0) > (ab ?? 0) + 100, "A is amber");
    assert.ok((bb ?? 0) > (br ?? 0) + 100, "B is blue");
  });

  it("does not count a level or two as a change, but measures it", async () => {
    const made = await makeSheet({
      times: [0, 1],
      width: W,
      height: H,
      columns: 2,
      before: [await frame([100, 100, 100]), await frame([100, 100, 100])],
      after: [await frame([102, 98, 100]), await frame([103, 100, 100])],
    });
    const [within, beyond] = made.changes ?? [];
    assert.equal(within?.changedFraction, 0);
    assert.ok(Math.abs((within?.meanAbsoluteError ?? 0) - 4 / 765) < 1e-12);
    assert.equal(beyond?.changedFraction, 1);
    const sheet = await read(made.png);
    assert.equal(sheet.width, MARGIN * 2 + 2 * (W * 2 + 4) + GUTTER);
  });

  it("measures black against white as all of it", async () => {
    const made = await makeSheet({
      times: [0],
      width: 64,
      height: 64,
      columns: 1,
      before: [await frame([0, 0, 0], undefined, 64, 64)],
      after: [await frame([255, 255, 255], undefined, 64, 64)],
    });
    assert.deepEqual(made.changes, [
      { time: 0, changedFraction: 1, meanAbsoluteError: 1 },
    ]);
  });
});

describe("a sheet that cannot be made", () => {
  const refused = async (
    input: Partial<Parameters<typeof makeSheet>[0]>,
    message: RegExp,
  ) => {
    const png = await frame([1, 2, 3]);
    await assert.rejects(
      makeSheet({
        times: [0],
        width: W,
        height: H,
        columns: 1,
        before: [png],
        ...input,
      }),
      (cause) => cause instanceof SheetError && message.test(cause.message),
    );
  };

  it("is refused before a frame is read", async () => {
    await refused({ times: [], before: [] }, /1 to 32 times/);
    await refused(
      { times: Array.from({ length: MOST_SHEET_FRAMES + 1 }, (_, i) => i) },
      /1 to 32 times/,
    );
    await refused({ times: [Number.NaN] }, /number of seconds/);
    await refused({ width: 0 }, /tile's width/);
    await refused({ width: 100.5 }, /tile's width/);
    await refused({ height: 4096 }, /tile's height/);
    await refused({ columns: 0 }, /columns/);
    await refused({ columns: 1.5 }, /columns/);
    await refused({ times: [0, 1] }, /2 times and 1 `before`/);
    await refused({ after: [] }, /1 times and 0 `after`/);
    await refused({ before: [new Uint8Array(0)] }, /bytes of a PNG/);
  });

  it("is refused when it would be too large to hold", async () => {
    const times = Array.from({ length: 32 }, (_, i) => i);
    // The frames are never read: the size is known without them.
    const before = times.map(() => new Uint8Array([1]));
    await refused(
      { times, before, after: before, width: 1024, height: 576, columns: 4 },
      /the most is 16000000 in all/,
    );
  });

  it("is refused for a frame that is not a tile", async () => {
    await refused({ before: [new Uint8Array([1, 2, 3])] }, /frame 1.*PNG/);
    await refused(
      { before: [await frame([1, 2, 3], undefined, 80, 90)] },
      /frame 1 is 80 × 90, and the tiles are 160 × 90/,
    );
    await refused(
      { before: [await frame([1, 2, 3], undefined, 320, 180)] },
      /frame 1/,
    );
    await refused(
      { after: [await frame([1, 2, 3], undefined, 80, 90)] },
      /frame 1 \(B\) is 80 × 90/,
    );
  });
});

describe("storyboard continuity", () => {
  it("catches a low contrast excursion only with a matching return within one shot", async () => {
    const dark = await frame([12, 16, 20]);
    const mid = await frame([38, 42, 46]);
    const options = {
      times: [0, 0.04, 0.08],
      width: W,
      height: H,
      columns: 3,
      before: [dark, mid, dark],
    };
    const check = async (cuts: number[]) =>
      (
        await makeSheet({ ...options, continuityCuts: cuts })
      ).continuity?.findings.map((f) => f.kind);
    assert.deepEqual(await check([]), ["flash"]);
    assert.deepEqual(await check([0.04]), []);
    assert.deepEqual(await check([0.08]), []);
  });
  it("measures displayed RGB across rows, skipping cut boundaries and labels", async () => {
    const black = await frame([0, 0, 0]);
    const white = await frame([255, 255, 255]);
    const before = [black, white, black, white, white, white, black, white];
    const options = {
      times: [0, 0.04, 0.08, 0.12, 0.16, 0.2, 0.24, 1],
      width: W,
      height: H,
      columns: 2,
      before,
    };
    const { png, continuity } = await makeSheet({
      ...options,
      continuityCuts: [0.12],
    });
    assert.deepEqual(png, (await makeSheet(options)).png);
    assert.deepEqual(
      continuity?.pairs.map((p) => [
        p.from,
        p.to,
        p.changedFraction,
        p.meanAbsoluteError,
      ]),
      [
        [0, 0.04, 1, 1],
        [0.04, 0.08, 1, 1],
        [0.12, 0.16, 0, 0],
        [0.16, 0.2, 0, 0],
        [0.2, 0.24, 1, 1],
        [0.24, 1, 1, 1],
      ],
    );
    assert.deepEqual(
      continuity?.findings.map((f) => [f.kind, f.from, f.to]),
      [
        ["flash", 0, 0.08],
        ["near-duplicate", 0.12, 0.2],
        ["abrupt-change", 0.2, 0.24],
      ],
    );
    assert.ok(continuity);
    const flash = continuity.findings[0];
    assert.equal(flash?.peak, 0.04);
    assert.deepEqual(
      flash.inspectTimes,
      [0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08],
    );
    assert.ok(!("peakFrame" in flash));
    assert.ok(
      describeContinuity(continuity).includes(
        "--times " + flash.inspectTimes.join(","),
      ),
    );
    for (const hint of continuity?.findings ?? []) {
      assert.ok(hint.recheck.length);
      for (const t of hint.recheck)
        assert.ok(t > hint.from && t < hint.to && !options.times.includes(t));
    }
  });

  it("compares transparent tiles on their backdrop and respects unsampled cuts", async () => {
    const before = [
      await frame([0, 0, 0, 0]),
      await frame([255, 255, 255, 0]),
      await frame([255, 255, 255]),
    ];
    const { continuity } = await makeSheet({
      before,
      times: [0, 0.05, 0.1],
      width: W,
      height: H,
      columns: 3,
      continuityCuts: [0.07],
    });
    assert.equal(continuity?.pairs.length, 1);
    assert.equal(continuity?.pairs[0]?.meanAbsoluteError, 0);
    assert.equal(continuity?.findings[0]?.kind, "near-duplicate");
  });
});

describe("compare continuity", () => {
  it("locates removed and newly introduced flashes without crossing cuts or shorter ends", async () => {
    const black = await frame([0, 0, 0]),
      white = await frame([255, 255, 255]);
    const options = {
      times: [0, 0.04, 0.08, 0.12, 0.16, 0.2, 0.24],
      width: W,
      height: H,
      columns: 2,
      before: [black, white, black, white, white, white, black],
      after: [black, black, black, black, white, black, white],
    };
    const { png, revision } = await makeSheet({
      ...options,
      continuityCuts: [0.12],
      sharedDuration: 0.2,
      frameRate: 25,
    });
    assert.deepEqual(png, (await makeSheet(options)).png);
    assert.ok(revision);
    assert.deepEqual(
      revision.resolved.map((h) => [h.kind, h.from, h.to, h.peak]),
      [
        ["flash", 0, 0.08, 0.04],
        ["near-duplicate", 0.12, 0.2, undefined],
      ],
    );
    assert.deepEqual(
      revision.new.map((h) => [h.kind, h.from, h.to, h.peak]),
      [
        ["near-duplicate", 0, 0.08, undefined],
        ["flash", 0.12, 0.2, 0.16],
      ],
    );
    const added = revision.new[1];
    assert.ok(added);
    assert.deepEqual(
      [added.fromFrame, added.peakFrame, added.toFrame],
      [3, 4, 5],
    );
    assert.deepEqual(
      added.inspectTimes,
      [0.12, 0.13, 0.14, 0.15, 0.16, 0.17, 0.18, 0.19, 0.2],
    );
    assert.equal(revision.resolved[0]?.peakFrame, 1);
    assert.deepEqual(revision.new[0]?.inspectTimes, [0, 0.02, 0.06, 0.08]);
    assert.ok(describeRevision(revision).includes("frames 3–5, peak 4"));
    assert.deepEqual(revision.skipped, [
      { from: 0.08, to: 0.12, reason: "cut" },
      { from: 0.2, to: 0.24, reason: "duration" },
    ]);
  });
  it("splits a shortened hold into its resolved and persistent samples", async () => {
    const black = await frame([0, 0, 0]),
      white = await frame([255, 255, 255]);
    const { revision } = await makeSheet({
      times: [0, 0.5, 1, 1.5],
      width: W,
      height: H,
      columns: 1,
      before: [black, black, black, black],
      after: [black, black, black, white],
      continuityCuts: [],
    });
    assert.ok(revision);
    assert.deepEqual(
      revision.persisted.map((h) => [h.kind, h.from, h.to]),
      [["near-duplicate", 0, 1]],
    );
    assert.deepEqual(
      revision.resolved.map((h) => [h.kind, h.from, h.to]),
      [["near-duplicate", 1, 1.5]],
    );
    assert.deepEqual(revision.new, []);
  });
});
