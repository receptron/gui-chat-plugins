// `overlay`: kinetic lettering cut by grapheme and by word (Japanese too),
// 2D shapes, charts and counters, and where each stands in a wide, a square
// and a tall frame. The viewer only rasterizes sprites and places them as
// `overlayFrame` says, so what is on screen is read here without one.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseShapeScript } from "../src/shapescript/parser";
import { animationOf } from "../src/shapescript/pose";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import {
  counterText,
  overlayFrame,
  overlayPlacement,
  segmentText,
  type Overlay,
  type OverlayDraw,
} from "../src/shapescript/overlay";

const DEMO = readFileSync(
  join(import.meta.dirname, "../examples/overlays/overlays.shape"),
  "utf8",
);
/** A face with a box for each character, as a host's Japanese font gives. */
const face = (text: string) =>
  Object.fromEntries(
    [...text].map((char) => [
      char,
      { ha: 1000, o: "m 100 0 l 900 0 l 900 800 l 100 800" },
    ]),
  );
const FONTS = { "Noto Sans JP 700": face("銀河鉄道の夜") };

const build = (script: string) => {
  const model = astToThreeJS(parseShapeScript(script), { fonts: FONTS });
  return { model, info: sceneInfoOf(model) };
};
const overlay = (fields: string): Overlay => {
  const made = build(`overlay {\n${fields}\n}`).info.overlays?.[0];
  assert.ok(made);
  return made;
};
/** A draw's left, bottom, right and top in the frame (not turned). */
const edges = (c: Overlay, d: OverlayDraw) => {
  const [x0, y0, x1, y1] = c.sprites[d.sprite]?.box ?? [0, 0, 0, 0];
  const w = ((x1 - x0) * d.sx) / 2;
  const h = ((y1 - y0) * d.sy) / 2;
  return [d.x - w, d.y - h, d.x + w, d.y + h] as const;
};
const around = (c: Overlay, draws: OverlayDraw[]) => {
  const all = draws.map((d) => edges(c, d));
  return [
    Math.min(...all.map((e) => e[0])),
    Math.min(...all.map((e) => e[1])),
    Math.max(...all.map((e) => e[2])),
    Math.max(...all.map((e) => e[3])),
  ] as const;
};
const near = (a: number, b: number, what?: string) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${what ?? ""} ${a} is not ${b}`);

describe("overlay text units", () => {
  it("keeps a grapheme cluster whole", () => {
    assert.deepEqual(segmentText("か\u3099き", "grapheme"), ["か\u3099", "き"]);
    assert.deepEqual(segmentText("a👨‍👩‍👧b", "grapheme"), ["a", "👨‍👩‍👧", "b"]);
  });

  it("cuts Japanese into words, and keeps punctuation with its word", () => {
    assert.deepEqual(segmentText("銀河鉄道の夜", "word"), [
      "銀河",
      "鉄道",
      "の",
      "夜",
    ]);
    assert.deepEqual(segmentText("Hello, big world!", "word"), [
      "Hello, ",
      "big ",
      "world!",
    ]);
    assert.deepEqual(segmentText("「夜」です。", "word"), ["「夜」", "です。"]);
  });
});

describe("overlay kinetic text", () => {
  const title = `text "銀河鉄道の夜"\nfont "Noto Sans JP"\nweight 700\nsize 80`;

  it("draws a plain title where it always was", () => {
    const c = overlay(`${title}\nx 0.25\ny 0.4\nstart 1\nfadeIn 2\nend 9`);
    assert.equal(c.sprites.length, 1);
    assert.deepEqual(overlayFrame(c, 0.5, 1920), []);
    const [d] = overlayFrame(c, 2, 1920);
    assert.ok(d);
    near(d.x, 0.25 * 1920);
    near(d.y, 0.6 * 1080);
    assert.deepEqual([d.sx, d.sy, d.opacity], [80, 80, 0.5]);
    // And it shrinks to a narrow frame, as before.
    const [narrow] = overlayFrame(c, 2, 300);
    assert.ok(narrow);
    near(narrow.sx, (0.96 * 300) / (c.box[2] - c.box[0]));
  });

  it("staggers words, each rising into the place the plain title has", () => {
    const whole = overlay(`${title}\nend 9`);
    const c = overlay(
      `${title}\nby word\nstagger 0.5\nfadeIn 1\nrise 40\nend 9\nfadeOut 1`,
    );
    assert.equal(c.sprites.length, 4);
    assert.deepEqual(c.box, whole.box);
    // One word in, the second halfway, the others not yet.
    const draws = overlayFrame(c, 1, 1920);
    assert.deepEqual(
      draws.map((d) => d.opacity),
      [1, 0.5],
    );
    const settled = overlayFrame(c, 4, 1920);
    assert.equal(settled.length, 4);
    const [first, second] = draws;
    assert.ok(first && second && settled[0] && settled[1]);
    near(first.y, settled[0].y);
    near(second.y, settled[1].y - 40 * 0.5 ** 3, "eased rise");
    near(second.x, settled[1].x);
    assert.deepEqual(
      around(c, settled).map((v) => Math.round(v * 1e6)),
      around(whole, overlayFrame(whole, 4, 1920)).map((v) =>
        Math.round(v * 1e6),
      ),
    );
    // All fade out together.
    assert.deepEqual(
      overlayFrame(c, 8.75, 1920).map((d) => d.opacity),
      [0.25, 0.25, 0.25, 0.25],
    );
    // A title with no `end` holds the scene until its last word is in.
    const open = build(
      `overlay {\n${title}\nby word\nstagger 0.5\nfadeIn 1\n}`,
    );
    assert.equal(animationOf(open.model)?.duration, 2.5);
  });

  it("enters by grapheme in the order asked, popping or sliding", () => {
    const c = overlay(
      `text "abc de"\nby grapheme\norder center\nstagger 1\npop 0.5\nslide 30`,
    );
    // (The space is no sprite.) From the middle: c, then b and d, then a and e.
    assert.equal(c.sprites.length, 5);
    const sprites = (t: number) =>
      overlayFrame(c, t, 1920).map((d) => d.sprite);
    assert.deepEqual(sprites(0), [2]);
    assert.deepEqual(sprites(1), [1, 2, 3]);
    assert.deepEqual(sprites(2), [0, 1, 2, 3, 4]);
    const back = overlay(`text "abc"\nby grapheme\norder reverse\nstagger 1`);
    assert.deepEqual(
      overlayFrame(back, 0, 1920).map((d) => d.sprite),
      [2],
    );
    const pop = overlay(`text "ab"\nby grapheme\nfadeIn 1\npop 0.5\nslide 30`);
    const [early] = overlayFrame(pop, 0.5, 1920);
    const [late] = overlayFrame(pop, 1, 1920);
    assert.ok(early && late);
    near(early.sx, 64 * (0.5 + 0.5 * 0.875));
    near(early.x - late.x, 30 * 0.125);
  });

  it("lays lines out as the plain title does", () => {
    const whole = overlay(`text "ab\ncd"`);
    const lines = overlay(`text "ab\ncd"\nby line\nstagger 1`);
    assert.equal(lines.sprites.length, 2);
    assert.deepEqual(lines.box, whole.box);
    assert.equal(overlayFrame(lines, 0.5, 1920).length, 1);
  });
});

describe("overlay shapes", () => {
  it("draws a rounded plate and an ellipse at their size in pixels", () => {
    const plate = overlay(
      `shape rect\nwidth 400\nheight 100\nradius 20\ny 0.5`,
    );
    assert.deepEqual(plate.box, [0, 0, 400, 100]);
    const [d] = overlayFrame(plate, 0, 1920);
    assert.ok(d);
    assert.deepEqual(edges(plate, d), [760, 490, 1160, 590]);
    const dot = overlay(`shape ellipse\nwidth 50\nalign left\nx 0.5\ny 0.5`);
    const [e] = overlayFrame(dot, 0, 1920);
    assert.ok(e);
    assert.deepEqual(
      edges(dot, e).map((v) => Math.round(v * 1e6) / 1e6),
      [960, 515, 1010, 565],
    );
  });

  it("draws a line on from its start to its end", () => {
    const c = overlay(
      `shape line\nx 0.25\ny 0.5\nto 0.75 0.25\nthickness 8\nfadeIn 1`,
    );
    assert.deepEqual(overlayFrame(c, 0, 1000), []);
    const [d] = overlayFrame(c, 5, 1000);
    assert.ok(d);
    const length = Math.hypot(500, 270);
    near(d.x, 500);
    near(d.y, 540 + 135);
    near(d.sx * 1080, length);
    near(d.rotation, Math.atan2(270, 500));
    assert.deepEqual(edges(c, d)[3] - edges(c, d)[1], 8);
    const [half] = overlayFrame(c, 0.5, 1000);
    assert.ok(half);
    near(half.sx * 1080, length * 0.875);
    near(half.x, 250 + 250 * 0.875);
  });
});

describe("overlay charts and counters", () => {
  it("grows bars from one baseline, each in its turn", () => {
    const c = overlay(
      `chart bars\nvalues 2 4 8\nwidth 300\nheight 200\ngap 0.2\nx 0.5\ny 0.5\nfadeIn 1\nstagger 1`,
    );
    const settled = overlayFrame(c, 9, 1920);
    assert.deepEqual(
      settled.map((d) => edges(c, d).map((v) => Math.round(v * 1e6) / 1e6)),
      [
        [820, 440, 900, 490],
        [920, 440, 1000, 540],
        [1020, 440, 1100, 640],
      ],
    );
    const growing = overlayFrame(c, 1.5, 1920);
    assert.equal(growing.length, 2);
    const second = growing[1];
    assert.ok(second);
    const [, bottom, , top] = edges(c, second);
    near(bottom, 440);
    near(top, 440 + 100 * 0.875);
    assert.throws(() => overlay(`chart bars\nvalues 1 -2`), /values/);
  });

  it("draws a line chart through its points, one segment after another", () => {
    const c = overlay(
      `chart line\nvalues 0 3 3 0\nmax 4\nwidth 300\nheight 400\nthickness 10\nfadeIn 3`,
    );
    assert.equal(c.sprites.length, 3);
    const first = c.sprites[0];
    assert.ok(first);
    near(first.angle, Math.atan2(300, 100));
    assert.deepEqual(first.box, [-5, -5, Math.hypot(100, 300) + 5, 5]);
    assert.equal(overlayFrame(c, 0.5, 1920).length, 1);
    assert.equal(overlayFrame(c, 1.5, 1920).length, 2);
    const flat = overlayFrame(c, 3, 1920)[1];
    assert.ok(flat);
    // The middle segment lies level, three quarters up the chart's box.
    const centre = (1 - 0.85) * 1080;
    near(flat.y, centre - 200 + 300);
    near(flat.x, 960);
    near(flat.sx, 1);
  });

  it("counts up, with decimals and a separator", () => {
    const c = overlay(
      `counter 12500\nfrom 500\ntext "¥{} up"\nseparator ","\nduration 2\nstart 1\nalign right\nx 0.9`,
    );
    const k = c.counter;
    assert.ok(k);
    assert.equal(counterText(k, 0), "¥500 up");
    assert.equal(counterText(k, 1), "¥11,000 up");
    assert.equal(counterText(k, 9), "¥12,500 up");
    assert.equal(
      counterText({ ...k, from: -1.26, to: 0, decimals: 1 }, 0),
      "¥-1.3 up",
    );
    assert.equal(counterText({ ...k, from: -0.01, decimals: 1 }, 0), "¥0.0 up");
    // Its digits are as wide as each other, and its right edge stays put.
    const widths = [..."0123456789"].map((d) => k.glyphs.get(d)?.advance);
    assert.equal(new Set(widths).size, 1);
    const at = (t: number) => overlayFrame(c, t, 1920);
    assert.equal(at(1).length, "¥500up".length);
    assert.equal(at(3).length, "¥12,500up".length);
    assert.ok(around(c, at(1))[0] > around(c, at(3))[0]);
    near(
      around(c, at(2.99))[2] - around(c, at(3))[2],
      0,
      "the last glyph's right edge",
    );
    assert.ok(around(c, at(3))[2] <= 0.9 * 1920 + 1e-6);
    // With no `end`, the scene lasts as long as the count.
    const model = build(`overlay {\ncounter 10\nduration 2\nstart 1\n}`).model;
    assert.equal(animationOf(model)?.duration, 3);
  });
});

describe("overlay safe areas", () => {
  const FRAMES = { landscape: 1920, square: 1080, portrait: 607.5 } as const;

  it("names a frame's aspect and its margins", () => {
    const c = overlay(`text "Hi"\nsafe auto\nsquareSafe 0.1 0.2`);
    assert.deepEqual(
      Object.values(FRAMES).map((w) => {
        const p = overlayPlacement(c, w);
        return [p.aspect, p.margins];
      }),
      [
        ["landscape", [0.05, 0.05, 0.05, 0.05]],
        ["square", [0.1, 0.2, 0.1, 0.2]],
        ["portrait", [0.06, 0.12, 0.06, 0.2]],
      ],
    );
  });

  it("places and keeps an overlay inside the margins", () => {
    // Asked into the corners, and wider than a tall frame at its size.
    for (const align of ["left", "center", "right"])
      for (const [x, y] of [
        [0, 0],
        [1, 1],
      ]) {
        const c = overlay(
          `text "A long title to fit"\nsize 120\nalign ${align}\nx ${x}\ny ${y}\nsafe auto`,
        );
        for (const width of Object.values(FRAMES)) {
          const [l, top, r, b] = overlayPlacement(c, width).margins;
          const [x0, y0, x1, y1] = around(c, overlayFrame(c, 0, width));
          assert.ok(x0 >= l * width - 1e-6 && x1 <= (1 - r) * width + 1e-6);
          assert.ok(y0 >= b * 1080 - 1e-6 && y1 <= (1 - top) * 1080 + 1e-6);
        }
      }
    // x and y are measured inside the margins.
    const c = overlay(
      `shape rect\nwidth 10\nheight 10\nx 0.5\ny 0.5\nsafe 0.1 0 0.3 0.2`,
    );
    const [d] = overlayFrame(c, 0, 1000);
    assert.ok(d);
    near(d.x, 100 + 0.5 * 600);
    near(d.y, 1080 - 0.5 * 0.8 * 1080);
  });

  it("takes a tall or square frame's own place and size", () => {
    const c = overlay(
      `text "Hi"\nsize 100\nx 0.2\ny 0.8\nportraitY 0.5\nportraitSize 50\nsquareX 0.6`,
    );
    const at = (width: number) => {
      const [d] = overlayFrame(c, 0, width);
      assert.ok(d);
      return [d.x / width, 1 - d.y / 1080, d.sx].map(
        (v) => Math.round(v * 1e6) / 1e6,
      );
    };
    assert.deepEqual(at(FRAMES.landscape), [0.2, 0.8, 100]);
    assert.deepEqual(at(FRAMES.square), [0.6, 0.8, 100]);
    assert.deepEqual(at(FRAMES.portrait), [0.2, 0.5, 50]);
  });
});

describe("overlay refusals", () => {
  for (const [fields, why] of [
    [`text "a"\nwobble 1`, /Unknown overlay field wobble/],
    [`text "a"\nshape rect`, /one of text, shape, chart or counter/],
    [`size 10`, /one of text, shape, chart or counter/],
    [`counter 5\ntext "five"`, /\{\} for its number/],
    [`text "a"\nby syllable`, /Invalid overlay by/],
    [`text "a"\nsafe 0.6`, /Invalid overlay safe/],
    [`text "a"\nportraitY 2`, /Invalid overlay portraity/],
    [`text "${"abc ".repeat(60)}"\nby grapheme`, /up to 128 animated units/],
    [`text "a"\nfadeOut 1`, /timing/],
    [`text "ab"\nby grapheme\nstagger 10\nstart 295`, /timing/],
    [`shape line\nto 2 0`, /Invalid overlay to/],
    [`chart line\nvalues 1`, /Invalid overlay values/],
  ] as const)
    it(`refuses ${JSON.stringify(fields)}`, () => {
      assert.throws(() => overlay(fields), why);
    });
});

describe("examples/overlays", () => {
  it("builds with nothing reported and lasts 8 s", () => {
    const { model, info } = build(DEMO);
    assert.deepEqual(info.warnings, []);
    assert.equal(animationOf(model)?.duration, 8);
    assert.equal(info.overlays?.length, 7);
  });

  it("keeps every overlay inside each frame's safe area throughout", () => {
    const overlays = build(DEMO).info.overlays ?? [];
    for (const width of [1920, 1080, 607.5])
      for (let t = 0; t <= 8; t += 0.25)
        for (const c of overlays) {
          const draws = overlayFrame(c, t, width);
          // (A turned sprite is read by its centre.)
          const [l, top, r, b] = overlayPlacement(c, width).margins;
          for (const d of draws) {
            const [x0, y0, x1, y1] = d.rotation
              ? [d.x, d.y, d.x, d.y]
              : edges(c, d);
            assert.ok(
              x0 >= l * width - 1e-6 &&
                x1 <= (1 - r) * width + 1e-6 &&
                y0 >= b * 1080 - 1e-6 &&
                y1 <= (1 - top) * 1080 + 1e-6,
              `overlay at ${t}s in ${width}: ${[x0, y0, x1, y1].join(" ")}`,
            );
          }
        }
    // The title's four words are all in by 1.5 s, and gone at the end.
    const title = overlays[2];
    assert.ok(title);
    assert.equal(overlayFrame(title, 1.5, 1920).length, 4);
    assert.deepEqual(overlayFrame(title, 7.5, 1920), []);
    // The bars and the count stand apart in every frame.
    const [bars, count] = [overlays[4], overlays[6]];
    assert.ok(bars && count);
    for (const width of [1920, 1080, 607.5]) {
      const a = around(bars, overlayFrame(bars, 7, width));
      const b = around(count, overlayFrame(count, 7, width));
      assert.ok(
        a[2] < b[0] || b[3] < a[1],
        `the bars and the count overlap in ${width}`,
      );
    }
  });
});

describe("examples/overlays/timeline-ja", () => {
  const script = readFileSync(
    join(import.meta.dirname, "../examples/overlays/timeline-ja.shape"),
    "utf8",
  );
  // Every character the script has, in both weights it asks for.
  const glyphs = face([...new Set(script)].join(""));
  const model = astToThreeJS(parseShapeScript(script), {
    fonts: { "Noto Sans JP": glyphs, "Noto Sans JP 700": glyphs },
  });
  const info = sceneInfoOf(model);
  const overlays = info.overlays ?? [];
  const FRAMES = [1920, 1080, 607.5];
  const at = (i: number): Overlay => {
    const c = overlays[i];
    assert.ok(c);
    return c;
  };
  const [HEADING, AXIS, BARS, LINE, CAPTION, COUNT] = [1, 3, 10, 11, 12, 13];
  const YEARS = [5, 7, 9];

  it("builds with nothing reported and lasts 10 s", () => {
    assert.deepEqual(info.warnings, []);
    assert.equal(animationOf(model)?.duration, 10);
    assert.equal(overlays.length, 14);
    assert.ok(overlays.every((c) => c.safe === "auto"));
  });

  it("keeps every overlay inside each frame's safe area throughout", () => {
    for (const width of FRAMES)
      for (let t = 0; t <= 10; t += 0.25)
        overlays.forEach((c, i) => {
          const [l, top, r, b] = overlayPlacement(c, width).margins;
          for (const d of overlayFrame(c, t, width)) {
            // (A turned sprite is read by its centre.)
            const [x0, y0, x1, y1] = d.rotation
              ? [d.x, d.y, d.x, d.y]
              : edges(c, d);
            assert.ok(
              x0 >= l * width - 1e-6 &&
                x1 <= (1 - r) * width + 1e-6 &&
                y0 >= b * 1080 - 1e-6 &&
                y1 <= (1 - top) * 1080 + 1e-6,
              `overlay ${i} at ${t}s in ${width}: ${[x0, y0, x1, y1].join(" ")}`,
            );
          }
        });
  });

  it("shrinks nothing to fit: each stands at the size its frame gives it", () => {
    for (const width of FRAMES)
      for (const i of [0, HEADING, ...YEARS, BARS, LINE, CAPTION, COUNT]) {
        const c = at(i);
        const [d] = overlayFrame(c, 9, width);
        assert.ok(d);
        near(d.sy, overlayPlacement(c, width).size, `overlay ${i} in ${width}`);
      }
  });

  it("stands the heading, the years, the chart and the count apart", () => {
    for (const width of FRAMES) {
      const boxes = [HEADING, ...YEARS, BARS, CAPTION, COUNT].map((i) =>
        around(at(i), overlayFrame(at(i), 9, width)),
      );
      boxes.forEach((a, i) =>
        boxes
          .slice(i + 1)
          .forEach((b, j) =>
            assert.ok(
              a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1],
              `${i} and ${i + 1 + j} overlap in ${width}`,
            ),
          ),
      );
      // The years hang under a level axis, and the line lies over its bars.
      const [axis] = overlayFrame(at(AXIS), 9, width);
      assert.ok(axis);
      near(axis.rotation ?? 0, 0);
      for (const b of boxes.slice(1, 4)) assert.ok(b[3] < axis.y);
      const [bars, line] = [BARS, LINE].map((i) =>
        overlayPlacement(at(i), width),
      );
      assert.deepEqual(
        [line?.x, line?.y, line?.size],
        [bars?.x, bars?.y, bars?.size],
      );
    }
  });

  it("brings the years in from the oldest, then counts up to 78,000万km", () => {
    const shown = (t: number) =>
      YEARS.map((i) => overlayFrame(at(i), t, 1920).length);
    assert.deepEqual(shown(1.9), [0, 0, 0]);
    assert.deepEqual(shown(2.5), [2, 0, 0]);
    assert.deepEqual(shown(3.3), [2, 2, 0]);
    assert.deepEqual(shown(4.1), [2, 2, 2]);
    const counter = at(COUNT).counter;
    assert.ok(counter);
    assert.equal(counterText(counter, 0), "0万km");
    assert.equal(counterText(counter, 2.5), "78,000万km");
    assert.deepEqual(overlayFrame(at(COUNT), 9.5, 1920), []);
  });
});
