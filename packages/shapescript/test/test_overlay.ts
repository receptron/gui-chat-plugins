// `overlay`: kinetic lettering cut by grapheme and by word (Japanese too),
// 2D shapes, charts and counters, and where each stands in a wide, a square
// and a tall frame. The viewer only rasterizes sprites and places them as
// `overlayFrame` says, so what is on screen is read here without one.
//
// And, at the end, the other `overlay`: a shape's line (`overlay Moss`) that
// lays a second `glsl` function over what its material gives.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { linkParts, parseShapeScript } from "../src/shapescript/parser";
import { animationOf, seekPose } from "../src/shapescript/pose";
import {
  astToThreeJS,
  sceneInfoOf,
  ShapeScriptLimitError,
} from "../src/shapescript/toThreeJS";
import {
  glslDrawnOn,
  glslOf,
  glslOverlayOf,
  glslOverlayParamsOf,
  glslParamsOf,
  MAX_GLSL_PROGRAMS,
} from "../src/shapescript/glslMaterial";
import { glslHeightHeld, validateGlsl } from "../src/shapescript/glsl";
import { failureOf } from "../src/shapescript/diagnostics";
import { testPatternTexture } from "../src/shapescript/textures";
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

// --- `overlay Name` on a shape -------------------------------------------
//
// A second `shade` function, a named shader's, called with what the shape's
// own material gives as `base`. What is checked: where the line is read and
// where it is an error with its line, that the base's surface is kept, that
// each function has its own numbers and both one time, that materials share
// a program by their two functions and no uniform, that a shape with no
// overlay is drawn by the program it always was, and the text a GPU is
// given for every pair of heads.

const H3 = "shade(vec3 p, vec3 n, vec3 base)";
const H5 = "shade(vec3 p, vec3 n, vec3 base, vec4 params, float time)";
const ROCK3 = `vec3 ${H3} { return base * (0.6 + 0.4 * sin(p.x * 9.0)); }`;
const ROCK4 = `vec4 ${H3} { return vec4(base * (0.6 + 0.4 * sin(p.x * 9.0)), 0.01 * sin(p.x * 40.0)); }`;
const ROCK5 = `vec4 ${H5} { return vec4(base * (0.6 + 0.4 * sin(p.x * 9.0 + time)), params.x * n.y); }`;
const MOSS3 = `vec3 ${H3} { return mix(base, vec3(0.1, 0.9, 0.1), smoothstep(0.2, 0.6, n.y)); }`;
const MOSS4 = `vec4 ${H3} { float m = smoothstep(0.0, 0.3, sin(p.x * 20.0)); return vec4(mix(base, vec3(0.1, 0.9, 0.1), m), 0.01 * m); }`;
const MOSS5 = `vec4 ${H5} { float m = smoothstep(0.2, 0.6, n.y + 0.2 * sin(time)); return vec4(mix(base, vec3(0.1, 0.9, 0.1), m * params.x), params.y * m * base.r); }`;
const shader = (name: string, glsl: string, more = "") =>
  `define ${name} shader {\n${more}${more && "\n"} glsl "${glsl}"\n}\n`;
const ROCK = shader("Rock", ROCK4, " color .4 .38 .35\n roughness .9");
const MOSS = shader("Moss", MOSS5, " params 1 .01 0 0");

type Compiled = Parameters<THREE.Material["onBeforeCompile"]>[0];
const surfaces = (script: string, options = {}) => {
  const model = astToThreeJS(parseShapeScript(script), options);
  const found: THREE.MeshStandardMaterial[] = [];
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) found.push(mesh.material as THREE.MeshStandardMaterial);
  });
  return { model, found };
};
const only = (script: string) => {
  const [material] = surfaces(script).found;
  assert.ok(material);
  return material;
};
/** The shader a renderer would be given for `material`: three's own
 *  standard one, as `onBeforeCompile` leaves it. */
const given = (material: THREE.Material): Compiled => {
  const lib = THREE.ShaderLib.standard;
  const made = {
    uniforms: THREE.UniformsUtils.clone(lib.uniforms),
    vertexShader: lib.vertexShader,
    fragmentShader: lib.fragmentShader,
  } as unknown as Compiled;
  material.onBeforeCompile(made, undefined as never);
  return made;
};
const refused = (script: string, parts?: Map<string, string>, options = {}) => {
  try {
    const source = parts ? linkParts(script, parts) : script;
    astToThreeJS(parseShapeScript(source), options);
  } catch (error) {
    assert.ok(error instanceof Error);
    return {
      message: error.message,
      line: (error as { line?: number }).line ?? failureOf(error)?.line,
    };
  }
  return assert.fail("expected an error");
};
const count = (text: string, part: string) => text.split(part).length - 1;

describe("overlay Name: a second glsl function over a shape's material", () => {
  it("lays a named shader over a glsl material, whose surface is kept", () => {
    const material = only(
      `${ROCK}${shader("Moss", MOSS5, " color 1 0 0\n roughness .1\n metallicity 1\n params 1 .01 0 0")}cube {\n material Rock\n overlay Moss\n}`,
    );
    assert.equal(glslOf(material), validateGlsl(ROCK4));
    assert.equal(glslOverlayOf(material), validateGlsl(MOSS5));
    assert.ok(glslDrawnOn(material));
    // The base's: nothing of the overlay's shader but its function.
    assert.equal(material.roughness, 0.9);
    assert.equal(material.metalness, 0);
    assert.deepEqual(
      material.color.toArray().map((each) => Math.round(each * 1000)),
      new THREE.Color(0.4, 0.38, 0.35)
        .toArray()
        .map((each) => Math.round(each * 1000)),
    );
    assert.equal(material.transparent, false);
    // The overlay is given the base's result, as it would have been drawn.
    const { fragmentShader } = given(material);
    assert.match(
      fragmentShader,
      /vec4 over = glslOverlay\(p, n, glslLayerColour\(under\.rgb\), glslOverlayParams, glslTime\);/,
    );
    assert.match(fragmentShader, /vec4 under = shade\(p, n, base\);/);
    // And the heights are added, each a number or none.
    assert.match(
      fragmentShader,
      /return vec4\(over\.rgb, glslLayerH\(under\.w\) \+ glslLayerH\(over\.w\)\);/,
    );
  });

  it("lays one over a plain colour", () => {
    const material = only(`${MOSS}cube {\n color .2 .4 .6\n overlay Moss\n}`);
    assert.equal(glslOf(material), undefined);
    assert.equal(glslParamsOf(material), undefined);
    assert.equal(glslOverlayOf(material), validateGlsl(MOSS5));
    const { fragmentShader } = given(material);
    assert.match(fragmentShader, /vec4 under = vec4\(base, 0\.0\);/);
    assert.match(fragmentShader, /glslOverlay\(p, n, under\.rgb, /);
    // One function in the program, and it is not called `shade`.
    assert.equal(count(fragmentShader, " shade("), 0);
    assert.equal(count(fragmentShader, "vec4 glslOverlay(vec3 p"), 1);
  });

  it("gives a GPU one program's text for every pair of heads", () => {
    const bases = { none: "", ROCK3, ROCK4, ROCK5 };
    const overs = { MOSS3, MOSS4, MOSS5 };
    for (const [baseName, base] of Object.entries(bases))
      for (const [overName, over] of Object.entries(overs)) {
        const said = `${baseName} + ${overName}`;
        const material = only(
          `${base && shader("Rock", base)}${shader("Moss", over)}cube {\n ${base ? "material Rock" : "color .4 .4 .4"}\n overlay Moss\n}`,
        );
        const { fragmentShader, vertexShader, uniforms } = given(material);
        // The uniforms each head asks, and no other.
        const [five, overFive] = [base === ROCK5, over === MOSS5];
        assert.deepEqual(
          Object.keys(uniforms)
            .filter((name) => name.startsWith("glsl"))
            .sort(),
          [
            ...(overFive ? ["glslOverlayParams"] : []),
            ...(five ? ["glslParams"] : []),
            ...(five || overFive ? ["glslTime"] : []),
          ],
          said,
        );
        for (const [name, used] of [
          ["uniform vec4 glslParams;", five],
          ["uniform vec4 glslOverlayParams;", overFive],
          ["uniform float glslTime;", five || overFive],
        ] as const)
          assert.equal(count(fragmentShader, name), used ? 1 : 0, said);
        // Each function once, under its own name, and one that calls both.
        assert.equal(count(fragmentShader, " shade(vec3 p"), base ? 1 : 0);
        assert.equal(count(fragmentShader, " glslOverlay(vec3 p"), 1, said);
        assert.equal(count(fragmentShader, "vec4 glslLayers(vec3 p"), 1);
        assert.match(vertexShader, /vGlslPosition = position \* glslFrame;/);
        // What the height takes: nothing for two colours, the pixels' own
        // change where neither height is held to `n` or `base`, and the
        // whole asked again where one is. Never a derivative of one.
        const height = base === ROCK4 || base === ROCK5 || over !== MOSS3;
        const sampled = base === ROCK5 || over === MOSS5;
        const calls = count(fragmentShader, "glslLayers(vGlslPosition");
        assert.equal(calls, height && sampled ? 3 : 1, said);
        assert.equal(
          count(fragmentShader, "dFdx(glslShaded.w)"),
          height && !sampled ? 1 : 0,
          said,
        );
        assert.equal(
          count(fragmentShader, "normal = glslBumped"),
          height ? 1 : 0,
          said,
        );
        assert.equal(count(fragmentShader, "vec3 noiseBumped("), +height);
        assert.doesNotMatch(fragmentShader, /dFd[xy]\([^)]*dFd[xy]/, said);
        assert.doesNotMatch(fragmentShader, /GLSL_MORE/, said);
        // Nothing of three's is lost, and the braces still close.
        assert.match(fragmentShader, /#include <color_fragment>\nvec3 glslN/);
        assert.equal(
          count(fragmentShader, "{"),
          count(fragmentShader, "}"),
          said,
        );
      }
  });

  it("says of a height whether it is held to n or to base", () => {
    assert.equal(glslHeightHeld(validateGlsl(MOSS3)), false);
    assert.equal(glslHeightHeld(validateGlsl(MOSS4)), false);
    assert.equal(glslHeightHeld(validateGlsl(MOSS5)), true);
    // In the three-argument form too: an overlay's base is not one colour.
    assert.equal(
      glslHeightHeld(
        validateGlsl(`vec4 ${H3} { return vec4(base, 0.01 * base.g); }`),
      ),
      true,
    );
    assert.equal(
      glslHeightHeld(validateGlsl(`vec4 ${H3} { return vec4(n, p.y); }`)),
      false,
    );
  });

  it("gives each function its own numbers, and both one time", () => {
    const script = `${shader("Rock", ROCK5, " params 9 9 9 9")}${MOSS}${shader("Lichen", MOSS5, " params .5 .02 0 0")}animate {
 key 0 position 0 0 0
 key 6 position 0 0 0
 cube {
  material Rock
  overlay Moss
 }
 cube {
  material Rock
  params .01 .02 .03 .04
  overlay Moss
 }
 cube {
  material Rock
  overlay Lichen
 }
 cube {
  color .5 .5 .5
  overlay Moss
 }
}`;
    const { model, found } = surfaces(script);
    assert.equal(found.length, 4);
    const [first, second, third, plain] = found as [
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
    ];
    const round = (params: readonly number[] | undefined) =>
      params?.map((each) => Math.round(each * 1000) / 1000);
    // A shape's `params` line is its base's; the overlay's are its shader's.
    assert.deepEqual(round(glslParamsOf(first)), [9, 9, 9, 9]);
    assert.deepEqual(round(glslParamsOf(second)), [0.01, 0.02, 0.03, 0.04]);
    assert.deepEqual(round(glslOverlayParamsOf(first)), [1, 0.01, 0, 0]);
    assert.deepEqual(round(glslOverlayParamsOf(second)), [1, 0.01, 0, 0]);
    assert.deepEqual(round(glslOverlayParamsOf(third)), [0.5, 0.02, 0, 0]);
    // One program for the three (the same two functions), and another for
    // the same overlay over a plain colour: no number is in a key.
    const keys = found.map((each) => each.customProgramCacheKey());
    assert.equal(keys[0], keys[1]);
    assert.equal(keys[0], keys[2]);
    assert.notEqual(keys[0], keys[3]);
    for (const key of keys) {
      assert.match(key, /^shapescript-glsl-layers-1:/);
      assert.doesNotMatch(key, /0\.02|0\.03|9\.0, 9/);
    }
    // And no uniform is shared but the time, which is the model's.
    const all = found.map((each) => given(each).uniforms);
    const numbers = (name: string) =>
      all.map((each) => (each[name]?.value as THREE.Vector4)?.toArray());
    assert.notEqual(all[0]?.glslParams, all[1]?.glslParams);
    assert.notEqual(all[0]?.glslOverlayParams, all[1]?.glslOverlayParams);
    assert.deepEqual(round(numbers("glslParams")[1]), [0.01, 0.02, 0.03, 0.04]);
    assert.deepEqual(round(numbers("glslOverlayParams")[2]), [0.5, 0.02, 0, 0]);
    assert.equal(all[3]?.glslParams, undefined);
    assert.deepEqual(round(numbers("glslOverlayParams")[3]), [1, 0.01, 0, 0]);
    for (const each of all) {
      assert.equal(each.glslTime, all[0]?.glslTime);
      assert.equal(each.glslTime?.value, 0);
    }
    seekPose(model, 2.5);
    for (const each of all) assert.equal(each.glslTime?.value, 2.5);
    // Another model's time is its own.
    const [other] = surfaces(script).found;
    assert.ok(other);
    assert.equal(given(first).uniforms.glslTime?.value, 2.5);
    assert.equal(given(other).uniforms.glslTime?.value, 0);
    assert.deepEqual(sceneInfoOf(model)?.warnings ?? [], []);
    // And the surface under each is its own: the plain one has no base.
    assert.equal(glslOf(third), glslOf(first));
    assert.equal(glslOf(plain), undefined);
  });

  it("warns of an overlay that reads time in a scene with no length", () => {
    const { model } = surfaces(`${MOSS}cube {\n overlay Moss\n}`);
    assert.match(
      (sceneInfoOf(model)?.warnings ?? []).join("\n"),
      /reads `time`, and the scene has no length/,
    );
    const still = surfaces(
      `${shader("Moss", MOSS4)}cube {\n overlay Moss\n}`,
    ).model;
    assert.deepEqual(sceneInfoOf(still)?.warnings ?? [], []);
  });

  it("leaves a shape with no overlay, and the shader named, as they were", () => {
    const alone = only(`${ROCK}cube {\n material Rock\n}`);
    const { found } = surfaces(
      `${ROCK}${MOSS}cube {\n material Rock\n overlay Moss\n}\ncube {\n material Rock\n}\ncube {\n material Moss\n}\nsphere {\n color red\n}`,
    );
    const [laid, sibling, moss, plain] = found;
    assert.ok(laid && sibling && moss && plain);
    // The sibling is the single function's program, text for text.
    assert.equal(glslOverlayOf(sibling), undefined);
    assert.equal(
      sibling.customProgramCacheKey(),
      alone.customProgramCacheKey(),
    );
    assert.match(sibling.customProgramCacheKey(), /^shapescript-glsl-1:vec4 /);
    assert.equal(given(sibling).fragmentShader, given(alone).fragmentShader);
    assert.doesNotMatch(given(sibling).fragmentShader, /glslLayer|glslOverlay/);
    assert.notEqual(
      laid.customProgramCacheKey(),
      sibling.customProgramCacheKey(),
    );
    // The shader named is still a material of its own, with its numbers.
    assert.equal(glslOf(moss), validateGlsl(MOSS5));
    assert.equal(glslOverlayOf(moss), undefined);
    assert.deepEqual(
      glslParamsOf(moss)?.map((each) => Math.round(each * 100) / 100),
      [1, 0.01, 0, 0],
    );
    // And a shape after it has none.
    assert.equal(glslOverlayOf(plain), undefined);
    assert.equal(
      plain.customProgramCacheKey(),
      new THREE.MeshStandardMaterial().customProgramCacheKey(),
    );
    // `overlay none` is no overlay.
    const none = only(`${ROCK}${MOSS}cube {\n material Rock\n overlay none\n}`);
    assert.equal(none.customProgramCacheKey(), alone.customProgramCacheKey());
  });

  it("keeps the function where nothing is drawn", () => {
    const [material] = surfaces(
      `${ROCK}${MOSS}cube {\n material Rock\n overlay Moss\n}`,
      { drawTextures: false },
    ).found;
    assert.ok(material);
    assert.equal(glslOf(material), validateGlsl(ROCK4));
    assert.equal(glslOverlayOf(material), validateGlsl(MOSS5));
    assert.equal(glslDrawnOn(material), false);
    assert.doesNotMatch(given(material).fragmentShader, /glslOverlay/);
  });

  it("lays over a pinned import as over a shader of the script", () => {
    const ref = "alice/moss@1.0";
    const parts = new Map([
      [ref, `shader {\n params 1 .01 0 0\n glsl "${MOSS5}"\n}`],
    ]);
    const script = `import "${ref}" as Moss\n${ROCK}cube {\n material Rock\n overlay Moss\n}`;
    const linked = linkParts(script, parts);
    assert.match(linked, /part define Moss shader \{/);
    const material = only(linked);
    const local = only(
      `${MOSS}${ROCK}cube {\n material Rock\n overlay Moss\n}`,
    );
    assert.equal(glslOverlayOf(material), validateGlsl(MOSS5));
    assert.deepEqual(glslOverlayParamsOf(material), glslOverlayParamsOf(local));
    assert.equal(
      material.customProgramCacheKey(),
      local.customProgramCacheKey(),
    );
    assert.equal(given(material).fragmentShader, given(local).fragmentShader);
    // Somebody else's part is read as the script's own: one function.
    const hostile = refused(
      script,
      new Map([
        [
          ref,
          'shader {\n glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { return base; } void main() { discard; }"\n}',
        ],
      ]),
    );
    assert.match(hostile.message, /glsl: /);
    // An import that was never linked names nothing.
    assert.throws(() => astToThreeJS(parseShapeScript(script)));
  });

  it("shades over noise and wood, keeping the backing before the overlay", () => {
    const program = (lines: string) => only(`${MOSS}cube {\n${lines}\n}`);
    const stone = program(
      "noise color .2 .2 .2 scale 4 bump .3\n overlay Moss",
    );
    const noise = given(stone).fragmentShader;
    assert.equal(count(noise, "vec3 noiseBumped("), 1);
    assert.ok(noise.includes("float noiseIs ="));
    assert.ok(
      noise.indexOf("float noiseIs =") <
        noise.indexOf("vec3 glslBase = diffuseColor.rgb"),
    );
    assert.ok(
      noise.indexOf("normal = noiseBumped(") <
        noise.indexOf("vec3 glslBumped ="),
    );
    for (const line of ["grain y", "material wood"]) {
      const wood = program("overlay Moss\n " + line);
      const grain = given(wood).fragmentShader;
      assert.ok(grain.includes("float grainTone ="));
      assert.ok(
        grain.indexOf("float grainTone =") <
          grain.indexOf("vec3 glslBase = diffuseColor.rgb"),
      );
      assert.notEqual(
        wood.customProgramCacheKey(),
        stone.customProgramCacheKey(),
      );
    }
  });

  it("refuses an invalid overlay, at its line", () => {
    const cube = (lines: string) => `${ROCK}${MOSS}cube {\n${lines}\n}`;
    // (ROCK is five lines and MOSS four: a cube's first line is the 11th.)
    const cases: [script: string, line: number, said: RegExp][] = [
      [cube(" material Rock\n overlay Lichen"), 12, /no shader is called/],
      [cube(" overlay Moss Rock"), 11, /one name/],
      [cube(" overlay Moss 1 2 3 4"), 11, /one name/],
      [cube(' overlay "Moss"'), 11, /takes the name of a shader/],
      [cube(" overlay 3"), 11, /takes the name of a shader/],
      [`define Width 3\n${cube(" overlay Width")}`, 12, /is not a shader/],
      [
        `define Plain shader {\n color red\n}\n${cube(" overlay Plain")}`,
        14,
        /has no `glsl` function/,
      ],
      [cube(" overlay gold"), 11, /no shader|not a shader|no `glsl`/],
      // Only on a shape: not a line of a block, nor of a shader.
      [`${ROCK}${MOSS}overlay Moss\ncube`, 10, /a shape's own line/],
      [
        `${ROCK}${MOSS}group {\n overlay Moss\n cube\n}`,
        11,
        /a shape's own line/,
      ],
      [
        `${MOSS}define Both shader {\n glsl "${ROCK3}"\n overlay Moss\n}`,
        5,
        /cannot take `overlay`/,
      ],
      [
        `${MOSS}define Box {\n cube\n}\nBox {\n overlay Moss\n}`,
        9,
        /not an option of `Box`/,
      ],
    ];
    for (const [script, line, said] of cases) {
      const found = refused(script);
      assert.match(found.message, said, script);
      assert.equal(found.line, line, `${found.message}\n${script}`);
    }
    // A picture the host has: one it has not is no picture, and warned of.
    const bricks = cube(' texture "bricks.png"\n overlay Moss');
    const pictured = surfaces(bricks, {
      textures: { "bricks.png": testPatternTexture(64) },
    });
    assert.ok(pictured.found[0] && glslOverlayOf(pictured.found[0]));
    const { model, found } = surfaces(bricks, { textures: {} });
    assert.ok(found[0] && glslOverlayOf(found[0]));
    assert.match(
      (sceneInfoOf(model)?.warnings ?? []).join("\n"),
      /"bricks.png" was not supplied/,
    );
  });

  it("reads an overlay's source as a glsl's: one function, no more", () => {
    const of = (glsl: string) =>
      refused(
        `define Moss shader {\n glsl "${glsl}"\n}\ncube {\n overlay Moss\n}`,
      );
    for (const glsl of [
      `vec3 ${H3} { return base; } vec3 glslLayers(vec3 p) { return p; }`,
      `vec3 ${H3} { return texture(map, p.xy).rgb; }`,
      `vec3 ${H3} { return base * glslParams.x; }`,
      `vec3 ${H3} { return dFdx(base); }`,
      `vec3 glslOverlay(vec3 p, vec3 n, vec3 base) { return base; }`,
      `vec3 ${H3} { return base; }\n#define shade main`,
      `vec3 ${H3} { ${"float a = 1.0; ".repeat(200)} return base; }`,
    ]) {
      const found = of(glsl);
      assert.match(found.message, /^glsl: |glsl: /, glsl);
      assert.equal(found.line, 2, glsl);
    }
    // A local of each may have the other's name: they are renamed apart.
    const material = only(
      `${shader("Rock", `vec3 ${H3} { float m = 0.5; vec3 under = base * m; return under; }`)}${shader("Moss", `vec3 ${H3} { float m = 0.25; vec3 under = base * m; vec3 over = under; return over; }`)}cube {\n material Rock\n overlay Moss\n}`,
    );
    const { fragmentShader } = given(material);
    assert.equal(count(fragmentShader, "vec3 shade_l1 = "), 2);
    assert.doesNotMatch(fragmentShader, /vec3 under = base/);
  });

  it("counts a function with an overlay as a program of its own", () => {
    const names = Array.from({ length: MAX_GLSL_PROGRAMS }, (_, at) => at);
    const shaders = names
      .map((at) =>
        shader(`Paint${at}`, `vec3 ${H3} { return base * ${at + 1}.0; }`),
      )
      .join("");
    const cubes = (more: string) =>
      `${shaders}${names.map((at) => `cube {\n overlay Paint${at}\n}\n`).join("")}${more}`;
    assert.equal(surfaces(cubes("")).found.length, MAX_GLSL_PROGRAMS);
    // The same overlay again is no other program; over another base it is.
    assert.equal(
      surfaces(cubes("sphere {\n color red\n overlay Paint0\n}")).found.length,
      MAX_GLSL_PROGRAMS + 1,
    );
    assert.throws(
      () =>
        surfaces(cubes(`${ROCK}cube {\n material Rock\n overlay Paint0\n}`)),
      ShapeScriptLimitError,
    );
  });

  it("leaves the word to a script that has it, and to the screen's block", () => {
    const own = surfaces("define overlay {\n cube\n}\noverlay");
    assert.equal(own.found.length, 1);
    const option = surfaces(
      "define Box {\n option overlay 2\n cube {\n  size overlay\n }\n}\nBox {\n overlay 3\n}",
    );
    assert.equal(option.found.length, 1);
    const both = build(
      `${MOSS}overlay {\n text "銀河"\n font "Noto Sans JP"\n weight 700\n size 80\n}\ncube {\n color .5 .5 .5\n overlay Moss\n}`,
    );
    assert.equal(both.info.overlays?.length, 1);
  });
});
