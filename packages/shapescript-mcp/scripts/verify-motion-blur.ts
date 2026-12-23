// Run after yarn build. `postprocess { motionBlur }` in a real browser, by
// the page `render_frames` uses: a fast box is smeared along its way and no
// other, the first frame and the frame at a camera cut are the frames drawn
// without it, nothing of the shot before a cut shows after it, a frame sought
// again is the same frame at the time asked, an overlay keeps its pixels, and
// `motionBlur 0` is the block without the line.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { puppeteerAnimationHost } from "./animationHost";
import { loadFonts } from "../src/fonts";
import { decodePng } from "../src/png";

const WIDTH = 256;
const HEIGHT = 192;
const LABEL = 20;
const COLUMNS = 3;
/** The camera cuts here, to the other side of the box's path. */
const CUT = 0.25;
const TIMES = [0, CUT, CUT + 1 / 48, 0.6, 0.1, 0.6];

const render = puppeteerAnimationHost({
  page: () =>
    readFile(new URL("../dist/animation.html", import.meta.url), "utf8"),
});
const font = async (url: string) =>
  new Response(
    await readFile(
      new URL(
        "../../share-site/worker/public" + new URL(url).pathname,
        import.meta.url,
      ),
    ),
  );

const scriptOf = (blur: string) => `background 0 0 0
camera {
 fov 0.2
 key 0 position 0 0 10 target 0 0 0
 key ${CUT} cut position 0 0 -10 target 0 0 0
}
postprocess {
 tone linear
${blur}
}
overlay {
 text "Hi"
 font "Great Vibes"
 size 160
 color #FFFFFF
 x 0.5
 y 0.2
 start 0
 end 1
}
animate {
 key 0 position -3 0 0
 key 1 position 3 0 0
 cube {
  size 0.4
  color 1 0.3 0.1
 }
}`;

async function frames(blur: string) {
  const script = scriptOf(blur);
  const result = await render({
    kind: "frames",
    script,
    fonts: await loadFonts(script, font),
    width: WIDTH,
    height: HEIGHT,
    times: TIMES,
  });
  assert.equal(result.kind, "frames");
  // The time drawn is the time asked, after the samples before it.
  result.frames.forEach((frame, index) =>
    assert.ok(Math.abs(frame.time - (TIMES[index] ?? 0)) < 1e-9, `${index}`),
  );
  const { data, width } = await decodePng(result.png, {
    maxSide: 2048,
    maxPixels: 2048 * 2048,
  });
  /** The red of tile `index`, a row of numbers for each row of it. */
  const tile = (index: number): number[][] => {
    const left = (index % COLUMNS) * WIDTH;
    const top = Math.floor(index / COLUMNS) * (HEIGHT + LABEL) + LABEL;
    return Array.from({ length: HEIGHT }, (_, y) =>
      Array.from({ length: WIDTH }, (_, x) =>
        Number(data[4 * ((top + y) * width + left + x)]),
      ),
    );
  };
  return { png: result.png, tiles: TIMES.map((_, index) => tile(index)) };
}

/** The rows the overlay is in, and the rows the box crosses. */
const TITLE = [8, 70] as const;
const PATH = [80, 112] as const;
const rows = (tile: number[][], [from, to]: readonly [number, number]) =>
  tile.slice(from, to);
/** How the lit pixels of some rows lie: how many columns and rows have one,
 *  the first and last such column, and the brightest. */
function lit(part: number[][]) {
  const columns = new Set<number>();
  let high = 0;
  let peak = 0;
  for (const row of part) {
    let any = false;
    row.forEach((red, x) => {
      // (Not the tile's own outline, which the sheet draws over its edge.)
      if (x < 2 || x >= WIDTH - 2 || red <= 40) return;
      peak = Math.max(peak, red);
      columns.add(x);
      any = true;
    });
    if (any) high++;
  }
  return {
    wide: columns.size,
    high,
    first: Math.min(...columns),
    last: Math.max(...columns),
    peak,
  };
}

const absent = await frames("");
const off = await frames(" motionBlur 0");
const on = await frames(" motionBlur 1");
const half = await frames(" motionBlur 0.5");
const [start, cut, afterCut, moving, , again] = on.tiles;
const [, , sharpAfterCut, sharp] = off.tiles;
assert.ok(start && cut && afterCut && moving && again && sharp);
assert.ok(sharpAfterCut && half.tiles[3]);

// Off is the block without the line, to the byte.
assert.deepEqual(off.png, absent.png);

// The first frame and the frame at the cut: drawn once, the same pixels.
assert.deepEqual(start, off.tiles[0]);
assert.deepEqual(cut, off.tiles[1]);

// In motion: smeared along the way it goes, and no taller.
const [crisp, smeared, halfway] = [sharp, moving, half.tiles[3]].map((tile) =>
  lit(rows(tile, PATH)),
);
assert.ok(crisp && smeared && halfway);
console.log({ crisp, halfway, smeared });
assert.ok(crisp.wide > 6 && crisp.peak > 60);
assert.ok(smeared.wide >= crisp.wide + 5, "motionBlur 1 widens the box");
assert.ok(halfway.wide >= crisp.wide + 2, "motionBlur 0.5 widens it");
assert.ok(smeared.wide > halfway.wide, "a longer shutter smears further");
assert.ok(Math.abs(smeared.high - crisp.high) <= 1);
assert.ok(smeared.peak <= crisp.peak, "the light is spread, not added");
// The shutter closes at the frame's time: the leading edge is where the
// sharp box has it (seen from behind after the cut, it goes leftwards).
assert.ok(Math.abs(smeared.first - crisp.first) <= 1);
assert.ok(smeared.last > crisp.last + 4);

// A frame sought again, after another, is the same frame.
assert.deepEqual(again, moving);
assert.notDeepEqual(moving, sharp);

// Just after the cut the shutter opens at the cut: the box is on the side
// the new shot has it, and nothing is left where the shot before had it.
const shotAfter = lit(rows(afterCut, PATH));
const sharpAfter = lit(rows(sharpAfterCut, PATH));
console.log({ shotAfter, sharpAfter });
assert.ok(sharpAfter.first > WIDTH / 2);
assert.ok(shotAfter.first > WIDTH / 2, "no ghost of the shot before the cut");
assert.ok(shotAfter.wide > sharpAfter.wide, "blurred within the new shot");

// The overlay is there, and has the pixels it has without the blur.
assert.ok(lit(rows(moving, TITLE)).wide > 10);
assert.deepEqual(rows(moving, TITLE), rows(sharp, TITLE));
console.log("motion blur verified");
