// Textures as the two viewers draw them: the MCP view (`view.html`) and the
// plugin's View (`dist/vue.js`), in headless Chrome, read back pixel by pixel.
//
//   yarn build   (here, then in ../shapescript-mcp)
//   yarn tsx scripts/verify-textures.ts [output directory] [--gpu]
//
// Three scenes, each a sphere seen from +X with north up:
//
// - `texture "test-pattern"`, the generated grid no host supplies. Where four
//   of its cells meet (the picture's centre) faces the camera: the cell up
//   and to the right is the fifth column's colour, the cells to the left are
//   the fourth's, and the cell down and to the right shows the white square
//   of its top left corner. A picture drawn mirrored, upside down or turned
//   fails this.
// - `texture "host.png"`, a picture the host supplies (red in its left half,
//   blue in its right): to the MCP view in `_meta.shape.textures`, to the
//   Vue View with `setTextureAssets`.
// - `texture "missing.png"`, which no host supplies: the sphere is drawn in
//   its colour, and the viewer says the texture was not supplied.
//
// Then shapes with no texture coordinates of their own, which have the
// generated grid projected on them along the three axes, one picture a unit:
// a cube of side 2 seen from +X and from above, an extrusion whose `size`
// stretches it, a bevelled cube and a boolean's result seen from +Z, and a
// cube rolled a quarter turn. On each face looked at, four points are read:
// right and left of the picture's centre (the fifth and the fourth column, so
// it is not mirrored), a row lower (darker, so it is upright), and 11/16 of a
// unit to the right, which is in the NEXT picture's second column only if
// the picture is one unit wide whatever the shape's size. The boolean's cut
// face, which is the other shape's and has no texture, is in its colour.
//
// Then wood grain and the material presets (`GRAIN_SCENES`, below), surface
// noise (`NOISE_SCENES`), refraction (`REFRACTION_SCENES`) and a material's own
// GLSL (`GLSL_SCENES`).
//
// With a directory, each picture is saved there (not into the repository).
// `--only <text>` runs the scenes whose name holds the text.

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import puppeteer, { type Page } from "puppeteer";
import { build } from "vite";
import { textureAssetToJson } from "../src/shapescript/textures";
import { noiseBlendAt, noiseHeightAt } from "../src/shapescript/noise";
import { samples } from "../src/core/samples";

const PACKAGE = join(import.meta.dirname, "..");
const VIEW = join(PACKAGE, "..", "shapescript-mcp", "dist", "view.html");
const VUE_VIEW = join(PACKAGE, "dist", "vue.js");
const CORE = join(PACKAGE, "dist", "index.js");
const VUE_STYLE = join(PACKAGE, "dist", "style.css");
for (const built of [VIEW, VUE_VIEW, CORE, VUE_STYLE]) {
  try {
    statSync(built);
  } catch {
    console.error(`${built} is not built: run \`yarn build\` in its package`);
    process.exit(2);
  }
}

const FRAME = { width: 800, height: 480, deviceScaleFactor: 1 };
/** From +X, level, north up: the centre of a picture faces the camera. */
const CAMERA = {
  position: { x: 4, y: 0, z: 0 },
  target: { x: 0, y: 0, z: 0 },
};
/** A picture red in its left half and blue in its right. */
const HOST_ASSET = (() => {
  const [width, height] = [64, 32];
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++)
    data.set(
      i % width < width / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255],
      i * 4,
    );
  return textureAssetToJson({ width, height, data });
})();

type Xyz = [number, number, number];
/** A point of the model, and what is to be seen there. */
interface Point {
  what: string;
  at: Xyz;
  /** The hue of one of the grid's columns, in degrees; or the plain
   *  colour, which is white here. */
  is: number | "plain";
  /** The index of a point this one is darker than: a row below it. */
  darkerThan?: number;
}
interface Scene {
  name: string;
  script: string;
  textures?: Record<string, unknown>;
  /** Where to look from, in place of `CAMERA`'s position. */
  from?: Xyz;
  /** Where to look at, in place of the origin (the points read are placed
   *  for a camera that looks at the origin). */
  target?: Xyz;
  /** What to read, for a scene that is not one of the three spheres. */
  points?: Point[];
  /** Points of the model to read instead, and what is wrong with their
   *  colours, if anything: `earlier` holds what the same viewer showed at the
   *  points of the scenes before this one, by name. */
  read?: Xyz[];
  judge?: (colours: Rgb[], earlier: Map<string, Rgb[]>) => string[];
}

// Wood grain (`grain`, `material wood`) and the presets. A cube of side 2 is
// seen from +Z, and its front face is read along two lines through its
// middle, 81 points each over 1.6 units: left to right, then bottom to top.
// A line across the grain crosses a growth ring every `scale` × 0.05 units,
// and a line along it follows one, so the first is rough and the second is
// smooth. That is checked for a grain along y, along x, and along the y of a
// cube rolled a quarter turn; then that the rings are as wide as `scale` says
// whatever the cube's `size`, that the same seed draws the same pixels and
// another seed others, and that `grain none` leaves the colour alone. Glass is
// a pane with a red cube behind it, which shows through; through a ceramic
// pane it does not.
const LINE = Array.from({ length: 81 }, (_, i) => -0.8 + i * 0.02);
const FRONT_LINES: Xyz[] = [
  ...LINE.map((a): Xyz => [a, 0.013, 1]),
  ...LINE.map((b): Xyz => [0.013, b, 1]),
];
const light = ([r, g, b]: Rgb) => (r + g + b) / 3;
/** How much a line's brightness changes from one point to the next. */
const roughness = (line: Rgb[]) =>
  line
    .slice(1)
    .reduce(
      (sum, c, i) => sum + Math.abs(light(c) - light(line[i] as Rgb)),
      0,
    ) /
  (line.length - 1);
/** How many times a line's brightness crosses its mean: twice a ring. */
const crossings = (line: Rgb[]) => {
  const mean = line.reduce((sum, c) => sum + light(c), 0) / line.length;
  return line
    .slice(1)
    .filter((c, i) => light(c) > mean !== light(line[i] as Rgb) > mean).length;
};
const linesOf = (colours: Rgb[]) => ({
  across: colours.slice(0, LINE.length),
  up: colours.slice(LINE.length),
});
const says = (what: string, holds: boolean, seen: unknown): string[] =>
  holds ? [] : [`${what} (${JSON.stringify(seen)})`];
/** A cube of side 2 with `lines` before it, and how its grain is to run on
 *  the front face as it is seen. */
const grained = (
  name: string,
  script: string,
  runs: "up" | "across" | "nowhere",
  more: Scene["judge"] = () => [],
): Scene => ({
  name,
  script,
  from: [0, 0, 3],
  read: FRONT_LINES,
  judge: (colours, earlier) => {
    const { across, up } = linesOf(colours);
    const seen = { across: roughness(across), up: roughness(up) };
    const [rough, smooth] =
      runs === "across" ? [seen.up, seen.across] : [seen.across, seen.up];
    return [
      ...(runs === "nowhere"
        ? says("the face is plain", rough < 1 && smooth < 1, seen)
        : says(
            `the grain runs ${runs}: rough across it, smooth along it`,
            rough > 1.5 && rough > 2.5 * smooth,
            seen,
          )),
      ...(more(colours, earlier) ?? []),
    ];
  },
});
const WOOD = "material wood\n";
const BASE = "grain-y";
const baseOf = (earlier: Map<string, Rgb[]>) =>
  linesOf(earlier.get(BASE) ?? []).across;
const GRAIN_SCENES: Scene[] = [
  grained(BASE, `${WOOD}grain y scale 2\ncube { size 2 }`, "up", (colours) => {
    // 1.6 units of rings 0.1 wide: 16 rings, each crossed twice.
    const count = crossings(linesOf(colours).across);
    return says(
      "a ring is scale × 0.05 wide, whatever the size",
      count >= 20 && count <= 44,
      count,
    );
  }),
  grained("grain-x", `${WOOD}grain x scale 2\ncube { size 2 }`, "across"),
  grained(
    "grain-rolled",
    `cube {\n size 2\n orientation 0.5\n ${WOOD} grain y scale 2\n}`,
    "across",
  ),
  grained(
    "grain-again",
    `seed 9\n${WOOD}grain y scale 2 seed 0\ncube { size 2 }`,
    "up",
    (colours, earlier) =>
      says(
        "the same seed draws the same pixels",
        JSON.stringify(colours) === JSON.stringify(earlier.get(BASE)),
        null,
      ),
  ),
  grained(
    "grain-seed",
    `${WOOD}grain y scale 2 seed 1\ncube { size 2 }`,
    "up",
    (colours, earlier) => {
      const base = baseOf(earlier);
      const differ =
        linesOf(colours).across.reduce(
          (sum, c, i) => sum + Math.abs(light(c) - light(base[i] ?? c)),
          0,
        ) / LINE.length;
      return says("another seed draws another piece", differ > 3, differ);
    },
  ),
  grained(
    "grain-wide",
    `${WOOD}grain y scale 6\ncube { size 2 }`,
    "up",
    (colours, earlier) => {
      const [wide, base] = [
        crossings(linesOf(colours).across),
        crossings(baseOf(earlier)),
      ];
      return says("three times the scale has fewer rings", wide < 0.6 * base, [
        wide,
        base,
      ]);
    },
  ),
  grained("grain-none", `${WOOD}grain none\ncube { size 2 }`, "nowhere"),
  ...(["glass", "ceramic"] as const).map((preset): Scene => ({
    name: `pane-${preset}`,
    script: `color 1 0 0\ncube {\n position 0 0 -1\n size 1\n}\nmaterial ${preset}\ncube { size 2 2 0.2 }`,
    from: [0, 0, 3],
    read: [[0, 0, 0.1]],
    judge: ([centre]) => {
      const [r, g] = centre as Rgb;
      return preset === "glass"
        ? says("the red cube shows through the glass", r > 1.3 * g, centre)
        : says("nothing shows through the ceramic", r < 1.2 * g, centre);
    },
  })),
];

// Surface noise (`noise`). The same cube and the same two lines. The shader's
// noise is held against the noise as numbers (`noiseBlendAt`,
// `noiseHeightAt`: what a test or a bake reads): a white cube blended towards
// black is as dark along the lines as the numbers say (a correlation), for
// the cube as it is, scaled by a block, and rolled a quarter turn, where the
// noise turns with it. The same noise seed draws the same pixels whatever the
// script's `seed`, another draws another noise, a larger scale has fewer
// features, and `noise none` leaves the colour alone. A bump alone leaves the
// colour and shades the face by the slope of the height: darker where the
// surface rises towards +X and +Y, which face away from the key light
// (6, 10, 8). Glass with a noise is still seen through. `pattern cells` is
// held against its numbers the same way, colour and bump.
type Pattern = { scale: number; seed: number; pattern?: "cells" };
const SPECKLE: Pattern = { scale: 2, seed: 1 };
const CELLS: Pattern = { scale: 6, seed: 1, pattern: "cells" };
/** How well two lists follow each other: Pearson's r. */
const correlation = (a: number[], b: number[]) => {
  const mean = (list: number[]) =>
    list.reduce((sum, value) => sum + value, 0) / list.length;
  const [ma, mb] = [mean(a), mean(b)];
  let [ab, aa, bb] = [0, 0, 0];
  a.forEach((value, i) => {
    const [da, db] = [value - ma, (b[i] ?? 0) - mb];
    ab += da * db;
    aa += da * da;
    bb += db * db;
  });
  return ab / Math.sqrt(aa * bb || 1);
};
/** How light the numbers say a white shape blended towards black is at each
 *  point read, for the point of the shape's own frame `place` gives. */
const blended = (noise: Pattern, place: (at: Xyz) => Xyz = (at) => at) =>
  FRONT_LINES.map((at) => 1 - noiseBlendAt(noise, place(at)));
/** A white cube of side 2 blended towards black by `SPECKLE` (or `noise`),
 *  seen from +Z: its front follows the numbers. */
const speckled = (
  name: string,
  script: string,
  more: Scene["judge"] = () => [],
  noise = SPECKLE,
  place?: (at: Xyz) => Xyz,
): Scene => ({
  name,
  script,
  from: [0, 0, 3],
  read: FRONT_LINES,
  judge: (colours, earlier) => {
    const lights = colours.map(light);
    const follows = correlation(lights, blended(noise, place));
    return [
      ...says(
        "the face is as dark as the numbers say",
        follows > 0.95,
        follows,
      ),
      ...says(
        "both colours are seen",
        Math.max(...lights) - Math.min(...lights) > 120,
        [Math.min(...lights), Math.max(...lights)],
      ),
      ...(more(colours, earlier) ?? []),
    ];
  },
});
const INK = "color 1\nnoise color 0 scale 2 seed 1\n";
const NOISE_BASE = "noise-two-colours";
const NOISE_SCENES: Scene[] = [
  speckled(NOISE_BASE, `${INK}cube { size 2 }`),
  speckled(
    "noise-again",
    `seed 9\n${INK}cube {\n size 2\n position rnd * 0 0 0\n}`,
    (colours, earlier) =>
      says(
        "the same seed draws the same pixels",
        JSON.stringify(colours) === JSON.stringify(earlier.get(NOISE_BASE)),
        null,
      ),
  ),
  speckled(
    "noise-seed",
    "color 1\nnoise color 0 scale 2 seed 2\ncube { size 2 }",
    (colours) => {
      const other = correlation(colours.map(light), blended(SPECKLE));
      return says("another seed is another noise", other < 0.6, other);
    },
    { scale: 2, seed: 2 },
  ),
  speckled(
    "noise-wide",
    "color 1\nnoise color 0 scale 6 seed 1\ncube { size 2 }",
    (colours, earlier) => {
      const [wide, base] = [
        crossings(linesOf(colours).across) + crossings(linesOf(colours).up),
        crossings(linesOf(earlier.get(NOISE_BASE) ?? []).across) +
          crossings(linesOf(earlier.get(NOISE_BASE) ?? []).up),
      ];
      return says("three times the scale has fewer features", wide < base, [
        wide,
        base,
      ]);
    },
    { scale: 6, seed: 1 },
  ),
  // A unit cube in a block twice the size: the noise is not stretched.
  speckled("noise-scaled", `scale 2\n${INK}cube`),
  // A quarter turn about Z, clockwise seen from +Z: what is at (x, y) of
  // the picture is the shape's own (-y, x).
  speckled(
    "noise-rolled",
    `${INK}cube {\n size 2\n orientation 0.5\n}`,
    (colours) => {
      const unturned = correlation(colours.map(light), blended(SPECKLE));
      return says("the noise turns with the shape", unturned < 0.6, unturned);
    },
    SPECKLE,
    ([x, y, z]) => [-y, x, z],
  ),
  grained("noise-none", `${INK}noise none\ncube { size 2 }`, "nowhere"),
  speckled(
    "noise-cells",
    "color 1\nnoise pattern cells color 0 scale 6 seed 1\ncube { size 2 }",
    (colours) => {
      const plain = correlation(
        colours.map(light),
        blended({ scale: 6, seed: 1 }),
      );
      return says("the cells are not the plain noise", plain < 0.6, plain);
    },
    CELLS,
  ),
  // (An edge is far steeper than a patch: a shallow bump keeps its shading in
  // the range where brightness follows the slope.)
  ...[
    { ...SPECKLE, bump: 1 },
    { ...CELLS, bump: 0.1 },
  ].map((pattern): Scene => ({
    name: pattern.pattern ? "noise-cells-bump" : "noise-bump",
    script: `color 0.8\nnoise ${pattern.pattern ? "pattern cells " : ""}bump ${pattern.bump} scale ${pattern.scale} seed 1\ncube { size 2 }`,
    from: [0, 0, 3],
    read: FRONT_LINES,
    judge: (colours) => {
      // Brightness = c + cx × (slope along x) + cy × (slope along y), fitted.
      const noise = { ...pattern, color: null };
      const e = 0.004;
      const slopes = FRONT_LINES.map(([x, y, z]): [number, number] => [
        (noiseHeightAt(noise, [x + e, y, z]) -
          noiseHeightAt(noise, [x - e, y, z])) /
          (2 * e),
        (noiseHeightAt(noise, [x, y + e, z]) -
          noiseHeightAt(noise, [x, y - e, z])) /
          (2 * e),
      ]);
      const lights = colours.map(light);
      const mean = (list: number[]) =>
        list.reduce((sum, value) => sum + value, 0) / list.length;
      const [mx, my, ml] = [
        mean(slopes.map(([sx]) => sx)),
        mean(slopes.map(([, sy]) => sy)),
        mean(lights),
      ];
      let [xx, xy, yy, xl, yl] = [0, 0, 0, 0, 0];
      slopes.forEach(([sx, sy], i) => {
        const [dx, dy, dl] = [sx - mx, sy - my, (lights[i] ?? 0) - ml];
        xx += dx * dx;
        xy += dx * dy;
        yy += dy * dy;
        xl += dx * dl;
        yl += dy * dl;
      });
      const det = xx * yy - xy * xy;
      const [cx, cy] = [(xl * yy - yl * xy) / det, (yl * xx - xl * xy) / det];
      const fits = correlation(
        lights,
        slopes.map(([sx, sy]) => cx * sx + cy * sy),
      );
      const tints = colours.map((colour) => hueOf(colour).saturation);
      return [
        ...says(
          "the face is shaded",
          roughness(colours) > 1,
          roughness(colours),
        ),
        ...says("by the slope of the height", fits > 0.8, fits),
        ...says(
          "darker where it rises towards +X and +Y, away from the key light",
          cx < 0 && cy < 0,
          [cx, cy],
        ),
        ...says(
          "in its own colour",
          Math.max(...tints) < 0.1,
          Math.max(...tints),
        ),
      ];
    },
  })),
  {
    name: "noise-glass",
    script:
      "color 1 0 0\ncube {\n position 0 0 -1\n size 1\n}\nmaterial glass\nnoise color 1 scale 2 bump 0.5\ncube { size 2 2 0.2 }",
    from: [0, 0, 3],
    read: [[0, 0, 0.1]],
    judge: ([centre]) => {
      const [r, g] = centre as Rgb;
      return says(
        "the red cube shows through the noisy glass",
        r > 1.3 * g,
        centre,
      );
    },
  },
];

// Refraction (`refraction ior … thickness …`). A ball of radius 1 before a
// screen that is red on the left and blue on the right, read left and right of
// its middle. Thick glass bends the light across the middle, so the two change
// sides; where nothing is bent (`ior 1`, and `material glass` alone) they stay.
// Then the same ball with a `noise`, one kept as a value and one under
// `rotate` and `scale`, which bend as it does; and, with no `background` and
// nothing behind it, a ball the page shows through.
const SCREEN =
  "cube {\n position -2 0 -1.6\n size 4 6 0.1\n color 1 0.05 0.05\n}\ncube {\n position 2 0 -1.6\n size 4 6 0.1\n color 0.05 0.05 1\n}\n";
const refractionScene = (
  name: string,
  ball: string,
  swapped: boolean,
): Scene => ({
  name: `refraction-${name}`,
  script: SCREEN + ball,
  from: [0, 0, 4],
  read: [
    [-0.5, 0.1, 0.86],
    [0.5, 0.1, 0.86],
  ],
  judge: ([left, right]) => {
    const red = (colour: Rgb | undefined) =>
      colour !== undefined && colour[0] > 1.3 * colour[2];
    const blue = (colour: Rgb | undefined) =>
      colour !== undefined && colour[2] > 1.3 * colour[0];
    return says(
      swapped ? "the colours change sides" : "the colours keep their sides",
      swapped ? blue(left) && red(right) : red(left) && blue(right),
      [left, right],
    );
  },
});
const THICK = "refraction ior 1.5 thickness 8";
const REFRACTION_SCENES: Scene[] = [
  refractionScene("bent", `sphere {\n size 2\n ${THICK}\n}`, true),
  refractionScene(
    "ior-1",
    "sphere {\n size 2\n refraction ior 1 thickness 8\n}",
    false,
  ),
  refractionScene("glass", "sphere {\n size 2\n material glass\n}", false),
  refractionScene(
    "noise",
    `sphere {\n size 2\n material glass\n noise bump 0.02\n ${THICK}\n}`,
    true,
  ),
  refractionScene(
    "value",
    `define ball sphere { size 2 }\nmaterial glass\n${THICK}\nball`,
    true,
  ),
  refractionScene(
    "scaled",
    "rotate 0 0.25 0\nscale 2\nsphere {\n size 1\n refraction ior 1.5 thickness 4\n}",
    true,
  ),
  {
    // Read below the middle of the ball, clear of the lights' highlights and
    // of the Vue View's grid, and beside the ball, where the page is.
    name: "refraction-page",
    script: `sphere {\n size 2\n ${THICK}\n}`,
    from: [0, 0, 4],
    read: [
      [0, -0.3, 0.95],
      [1.5, -0.3, 0.95],
    ],
    judge: ([ball, page]) =>
      says(
        "the page shows through the ball",
        light(ball as Rgb) - light(page as Rgb) < 45,
        [ball, page],
      ),
  },
];

// A material's own GLSL (`glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { … }"`
// in a `shader` definition): what it returns is the diffuse colour, at the
// shape's own point `p`. A white unit cube rolled a quarter turn, seen from +Z,
// with stripes along its own x: `base * (0.5 + 0.5 * sin(p.x * 6.0))`. A unit
// cube has no size to stretch its points, and the roll puts its own x along
// the picture's -y, so the stripes are read up the face: black at π/12 above
// the middle, white at π/12 below, and the same all the way across. A viewer
// that ignores the line draws a plain white face, and one that gives the
// function the world's point draws the stripes across it: both fail.
const WAVES_LINE = Array.from({ length: 81 }, (_, i) => -0.4 + i * 0.01);
const WAVES_LINES: Xyz[] = [
  ...WAVES_LINE.map((a): Xyz => [a, 0.013, 0.5]),
  ...WAVES_LINE.map((b): Xyz => [0.013, b, 0.5]),
];
/** The share of the base colour the function returns where the shape's own
 *  x is `x`. */
const wave = (x: number) => 0.5 + 0.5 * Math.sin(x * 6);
const GLSL_SCENES: Scene[] = [
  {
    name: "glsl-waves",
    script: `export define Waves shader {
 color 1 1 1
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }"
}
cube {
 orientation 0.5
 material Waves
}`,
    from: [0, 0, 2],
    read: WAVES_LINES,
    judge: (colours) => {
      const across = colours.slice(0, WAVES_LINE.length);
      const up = colours.slice(WAVES_LINE.length);
      const lights = up.map(light);
      // What is at (x, y) of the picture is the shape's own (-y, x).
      const follows = correlation(
        lights,
        WAVES_LINE.map((b) => wave(-b)),
      );
      const unturned = correlation(lights, WAVES_LINE.map(wave));
      const darkest = WAVES_LINE[lights.indexOf(Math.min(...lights))] ?? 0;
      const at = (b: number) =>
        lights[Math.round((b - (WAVES_LINE[0] ?? 0)) / 0.01)] ?? 0;
      const [trough, crest] = [at(Math.PI / 12), at(-Math.PI / 12)];
      const tints = colours.map((colour) => hueOf(colour).saturation);
      return [
        ...says(
          "the stripes are the function's: white at the crest, black at the trough",
          crest - trough > 120 && trough < 0.4 * crest,
          { crest, trough },
        ),
        ...says(
          "the face is as light up its own x as sin(p.x * 6.0) says",
          follows > 0.85,
          follows,
        ),
        ...says(
          "the darkest point is where the sine is -1, π/12 above the middle",
          Math.abs(darkest - Math.PI / 12) < 0.05,
          darkest,
        ),
        ...says(
          "p is the shape's own point: the stripes turn with the shape",
          unturned < 0 && roughness(up) > 1.5 && roughness(across) < 1,
          { unturned, up: roughness(up), across: roughness(across) },
        ),
        ...says(
          "base is the colour: white stays grey",
          Math.max(...tints) < 0.1,
          Math.max(...tints),
        ),
      ];
    },
  },
];

/** The four points read on a flat face the grid is projected on. `place`
 *  takes a point of the picture, rightwards and upwards from its centre in
 *  the model's units, to where that is on the model. Columns are 45° of hue
 *  apart, a cell 1/8 wide and 1/4 high: each point is a cell's middle. */
const onFace = (
  face: string,
  place: (a: number, b: number) => Xyz,
): Point[] => [
  {
    what: `${face}: right of centre is the fifth column`,
    at: place(1 / 16, 1 / 8),
    is: 180,
  },
  {
    what: `${face}: left of centre is the fourth column`,
    at: place(-1 / 16, 1 / 8),
    is: 135,
  },
  {
    what: `${face}: the row below is the fifth column, darker`,
    at: place(1 / 16, -1 / 8),
    is: 180,
    darkerThan: 0,
  },
  {
    what: `${face}: 11/16 to the right is the next picture's second column`,
    at: place(11 / 16, 1 / 8),
    is: 45,
  },
];
const PATTERN = 'texture "test-pattern"\n';

const SCENES: Scene[] = [
  { name: "pattern", script: 'texture "test-pattern"\nsphere { size 2 }' },
  {
    name: "host",
    script: 'texture "host.png"\nsphere { size 2 }',
    textures: { "host.png": HOST_ASSET },
  },
  { name: "missing", script: 'texture "missing.png"\nsphere { size 2 }' },
  {
    name: "box-side",
    script: `${PATTERN}cube { size 2 }`,
    from: [3, 0, 0],
    // Seen from +X, rightwards is -Z.
    points: onFace("the +X face", (a, b) => [1, b, -a]),
  },
  {
    name: "box-top",
    script: `${PATTERN}cube { size 2 }`,
    // From above, a little towards +Z: the picture's top is towards -Z.
    from: [0, 3, 0.3],
    points: onFace("the top", (a, b) => [a, 1, -b]),
  },
  {
    name: "extrusion",
    // A unit square stretched to 2 × 2 by `size`: the picture is not.
    script: `${PATTERN}extrude {\n size 2 2 0.5\n square\n}`,
    from: [0, 0, 2.25],
    points: onFace("the front", (a, b) => [a, b, 0.25]),
  },
  {
    name: "bevel",
    script: `${PATTERN}bevel {\n radius 0.2\n cube { size 2 }\n}`,
    from: [0, 0, 3],
    points: onFace("the front", (a, b) => [a, b, 1]),
  },
  {
    name: "boolean",
    // A corner cut away by a white cube with no texture.
    script:
      'difference {\n cube {\n  size 2\n  texture "test-pattern"\n }\n cube {\n  position 1 -1 1\n  color 1 1 1\n }\n}',
    from: [0, 0, 3],
    points: [
      ...onFace("the front", (a, b): Xyz => [a, b, 1]),
      {
        what: "the cut face is the cutter's, in its colour",
        at: [0.75, -0.75, 0.5],
        is: "plain",
      },
    ],
  },
  {
    name: "rolled",
    // A quarter turn about Z, clockwise seen from +Z: the picture turns
    // with the shape, so its right is downwards and its top to the right.
    script: `${PATTERN}cube {\n size 2\n orientation 0.5\n}`,
    from: [0, 0, 3],
    points: onFace("the front", (a, b) => [b, -a, 1]),
  },
  ...GRAIN_SCENES,
  ...NOISE_SCENES,
  ...REFRACTION_SCENES,
  ...GLSL_SCENES,
  // The samples, to look at (with a directory): they must draw, and
  // report nothing.
  ...(
    [
      ["sample-perfume", "Surface Noise", [1.7, 1.5, 2.6], [0, 0.65, 0]],
      ["sample-perfume-near", "Surface Noise", [0.7, 1.5, 1.2], [0, 0.95, 0]],
      ["sample-refraction", "Refraction", [0.9, 1.35, 4.6], [0, 1, -0.3]],
      ["sample-chair", "BevelChair", [1.7, 1.9, 2.4], [0, 0.9, 0]],
      ["sample-swatches", "Material Presets", [2.6, 1.6, 2.6], [0.5, 0.7, 0]],
      [
        "sample-swatches-near",
        "Material Presets",
        [1.9, 0.9, 1.6],
        [1.15, 0.2, 0.2],
      ],
    ] as const
  ).map(([name, sample, from, target]): Scene => ({
    name,
    script: String(samples.find((one) => one.name === sample)?.args.script),
    from: [...from],
    target: [...target],
    read: [],
    judge: () => [],
  })),
];

const cameraOf = ({ from, target }: Scene): typeof CAMERA => ({
  position: from ? { x: from[0], y: from[1], z: from[2] } : CAMERA.position,
  target: target ? { x: target[0], y: target[1], z: target[2] } : CAMERA.target,
});

/** Where a point of the model is in the picture taken from `from` (looking
 *  at the origin, +Y up, at the viewers' 50°): rightwards and downwards
 *  from the picture's centre, as shares of its height. */
function offsetOf(at: Xyz, from: Xyz): [number, number] {
  const minus = (a: Xyz, b: Xyz): Xyz => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
  ];
  const dot = (a: Xyz, b: Xyz) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a: Xyz, b: Xyz): Xyz => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (a: Xyz): Xyz => {
    const length = Math.hypot(...a);
    return [a[0] / length, a[1] / length, a[2] / length];
  };
  const forward = unit(minus([0, 0, 0], from));
  const right = unit(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const to = minus(at, from);
  const span = 2 * dot(to, forward) * Math.tan((25 * Math.PI) / 180);
  return [dot(to, right) / span, -dot(to, up) / span];
}

interface Viewer {
  name: string;
  stage: string;
  shown: string;
  open(page: Page, scene: Scene): Promise<void>;
}

const mcp: Viewer = {
  name: "mcp",
  stage: "#stage",
  shown: "document.body.dataset.shown !== undefined",
  // As ChatGPT's bridge hands the view what the tool answered.
  async open(page, scene) {
    const { name, script, textures } = scene;
    const shape = { title: name, script, camera: cameraOf(scene), textures };
    await page.evaluateOnNewDocument(
      `window.openai = { toolResponseMetadata: { shape: ${JSON.stringify(shape)} } };`,
    );
    await page.goto(pathToFileURL(VIEW).href, { waitUntil: "load" });
  },
};

/** A host for the built Vue View: it supplies the textures in memory, before
 *  the View is mounted, and nothing else. */
const VUE_HOST = `
import { createApp, h, ref } from "vue";
import { PLUGIN_RUNTIME_KEY } from "gui-chat-protocol/vue";
import { View } from ${JSON.stringify(VUE_VIEW.replaceAll("\\", "/"))};
import { setTextureAssets, textureAssetFromJson } from ${JSON.stringify(CORE.replaceAll("\\", "/"))};
const { title, script, camera, textures } = window.shape;
if (textures)
  setTextureAssets(
    Object.fromEntries(
      Object.entries(textures).map(([name, json]) => [name, textureAssetFromJson(json)]),
    ),
  );
const selectedResult = ref({
  uuid: "verify-textures",
  toolName: "presentShapeScript",
  message: "",
  title,
  data: { script },
  viewState: { initialCamera: camera },
});
createApp({
  render: () =>
    h(View, {
      selectedResult: selectedResult.value,
      onUpdateResult: (next) => {
        selectedResult.value = next;
      },
    }),
})
  .provide(PLUGIN_RUNTIME_KEY, {
    locale: ref("en"),
    dispatch: () => Promise.reject(new Error("no host")),
  })
  .mount("#app");
`;
const VUE_ENTRY = "virtual:verify-textures";
async function bundleVueHost(): Promise<string> {
  const made = await build({
    configFile: false,
    root: PACKAGE,
    logLevel: "error",
    plugins: [
      {
        name: "verify-textures-entry",
        resolveId: (id) => (id === VUE_ENTRY ? `\0${VUE_ENTRY}` : null),
        load: (id) => (id === `\0${VUE_ENTRY}` ? VUE_HOST : null),
      },
    ],
    build: {
      write: false,
      rolldownOptions: {
        input: VUE_ENTRY,
        external: ["manifold-3d"],
        // (The synthesizer is a module of its own otherwise.)
        output: { codeSplitting: false },
      },
    },
  });
  const chunks = [made]
    .flat()
    .flatMap((one) => ("output" in one ? one.output : []))
    .filter((one) => one.type === "chunk");
  if (chunks.length !== 1)
    throw new Error(`the Vue host built to ${chunks.length} modules, not one`);
  return chunks[0].code;
}

const VIEWPORT = '[data-testid="shapescript-viewport"]';
const vueStyle = readFileSync(VUE_STYLE, "utf8");
let vueHost = "";
const vue: Viewer = {
  name: "vue",
  stage: VIEWPORT,
  shown: `document.querySelector(${JSON.stringify(`${VIEWPORT} canvas`)}) !== null`,
  async open(page, scene) {
    const { name, script, textures } = scene;
    await page.setContent('<!doctype html><div id="app"></div>');
    await page.addStyleTag({
      content: `${vueStyle}\nbody { margin: 0; }\n#app { height: 100vh; }`,
    });
    await page.evaluate(
      `window.shape = ${JSON.stringify({ title: name, script, camera: cameraOf(scene), textures })};`,
    );
    await page.addScriptTag({ content: vueHost, type: "module" });
  },
};

// In-page code is text: tsx would wrap a function passed to evaluate() in
// helpers the page does not have.
const DRAWN =
  "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))";
/** The colours of a picture at offsets from its centre, as [r, g, b]. */
const SAMPLES = `(src, offsets) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    resolve({
      height: image.height,
      colours: offsets.map(([x, y]) => [
        ...context.getImageData(
          Math.round(image.width / 2 + x * image.height),
          Math.round(image.height / 2 + y * image.height),
          1,
          1,
        ).data,
      ].slice(0, 3)),
    });
  };
  image.onerror = () => reject(new Error("the picture could not be read"));
  image.src = src;
})`;

type Rgb = [number, number, number];
/** A colour's hue in degrees, and how far it is from grey (0 to 1). */
const hueOf = ([r, g, b]: Rgb): { hue: number; saturation: number } => {
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  const spread = most - least;
  if (spread === 0) return { hue: 0, saturation: 0 };
  const sixth =
    most === r
      ? ((g - b) / spread) % 6
      : most === g
        ? (b - r) / spread + 2
        : (r - g) / spread + 4;
  return { hue: (sixth * 60 + 360) % 360, saturation: spread / most };
};

/** How far from the centre to look, as a share of the picture's height: 7°
 *  of the sphere, which is inside a cell's white square (13.5° of it) and
 *  clear of the lines between cells (1.8°). The sphere's radius is 1, its
 *  near side 3 from the camera, seen at the viewers' 50°. */
const STEP =
  Math.sin((7 * Math.PI) / 180) / (2 * 3 * Math.tan((25 * Math.PI) / 180));
const OFFSETS = [
  [STEP, -STEP],
  [-STEP, -STEP],
  [-STEP, STEP],
  [STEP, STEP],
  [0.01, 0.01],
];

function problemsOf(scene: Scene, colours: Rgb[], said: string): string[] {
  const [upRight, upLeft, downLeft, downRight, centre] = colours as [
    Rgb,
    Rgb,
    Rgb,
    Rgb,
    Rgb,
  ];
  const problems: string[] = [];
  const expect = (what: string, holds: boolean, seen: unknown) => {
    if (!holds) problems.push(`${what} (${JSON.stringify(seen)})`);
  };
  const told = /was not supplied by the host/.test(said);
  // Columns are 45° of hue apart: the fourth 135°, the fifth 180°.
  const near = (colour: Rgb, hue: number) =>
    Math.abs(hueOf(colour).hue - hue) < 20 && hueOf(colour).saturation > 0.3;
  if (scene.points) {
    scene.points.forEach(({ what, is, darkerThan }, index) => {
      const colour = colours[index] as Rgb;
      expect(
        what,
        is === "plain"
          ? hueOf(colour).saturation < 0.15 && Math.min(...colour) > 120
          : near(colour, is),
        colour,
      );
      if (darkerThan !== undefined) {
        // A row is 0.14 of lightness below the one above it, at the same
        // hue: about 0.86 of its red, green and blue together.
        const above = colours[darkerThan] as Rgb;
        const light = ([r, g, b]: Rgb) => r + g + b;
        expect(
          `${what}: darker than the row above`,
          light(colour) < 0.93 * light(above),
          [colour, above],
        );
      }
    });
    expect("nothing is reported", !/Not rendered|not drawn/i.test(said), said);
  } else if (scene.name === "pattern") {
    expect(
      "up and to the right is the fifth column",
      near(upRight, 180),
      upRight,
    );
    expect(
      "up and to the left is the fourth column",
      near(upLeft, 135),
      upLeft,
    );
    expect(
      "down and to the left is the fourth column",
      near(downLeft, 135),
      downLeft,
    );
    expect(
      "down and to the right is the white square of a cell's top left",
      hueOf(downRight).saturation < 0.15 && Math.min(...downRight) > 120,
      downRight,
    );
    expect("no texture is reported", !told, said);
  } else if (scene.name === "host") {
    expect(
      "the left is the picture's left half, red",
      upLeft[0] > 2 * upLeft[2],
      upLeft,
    );
    expect(
      "the right is its right half, blue",
      upRight[2] > 2 * upRight[0],
      upRight,
    );
    expect("no texture is reported", !told, said);
  } else {
    expect(
      "the sphere is in its plain colour",
      hueOf(centre).saturation < 0.15,
      centre,
    );
    expect("the viewer says the texture was not supplied", told, said);
  }
  return problems;
}

const { values: options, positionals } = parseArgs({
  options: {
    gpu: { type: "boolean", default: false },
    only: { type: "string", default: "" },
  },
  allowPositionals: true,
});
const out = positionals[0] ? resolve(positionals[0]) : undefined;
if (out) mkdirSync(out, { recursive: true });
vueHost = await bundleVueHost();

const browser = await puppeteer.launch({
  headless: true,
  args: options.gpu
    ? []
    : ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"],
});
let failed = false;
/** What each viewer showed at the points read, by scene. */
const shownBy: Record<string, Map<string, Rgb[]>> = {};
try {
  const bench = await browser.newPage();
  // The first WebGL context of a browser may be lost while its graphics
  // process starts: taken here, not by a viewer.
  await bench.evaluate(
    'document.createElement("canvas").getContext("webgl2") !== null',
  );
  for (const scene of SCENES.filter(({ name }) =>
    name.includes(options.only),
  )) {
    for (const viewer of [mcp, vue]) {
      const page = await browser.newPage();
      await page.setViewport(FRAME);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await viewer.open(page, scene);
      await page.waitForFunction(viewer.shown, { timeout: 30_000 });
      await page.evaluate(DRAWN);
      const stage = await page.$(viewer.stage);
      if (!stage) throw new Error(`${viewer.name} has no stage`);
      const png = await stage.screenshot({ encoding: "base64" });
      const said = (await page.evaluate("document.body.innerText")) as string;
      if (out)
        writeFileSync(
          join(out, `${scene.name}-${viewer.name}.png`),
          Buffer.from(png, "base64"),
        );
      const read = scene.read ?? scene.points?.map(({ at }) => at);
      const offsets = read
        ? read.map((at) => offsetOf(at, scene.from ?? [4, 0, 0]))
        : OFFSETS;
      const { colours } = (await bench.evaluate(
        `(${SAMPLES})(${JSON.stringify(`data:image/png;base64,${png}`)}, ${JSON.stringify(offsets)})`,
      )) as { colours: Rgb[] };
      const earlier = (shownBy[viewer.name] ??= new Map<string, Rgb[]>());
      const problems = [
        ...errors,
        ...(scene.judge
          ? [
              ...scene.judge(colours, earlier),
              ...(/Not rendered|not drawn/i.test(said)
                ? [`something is reported (${JSON.stringify(said)})`]
                : []),
            ]
          : problemsOf(scene, colours, said)),
      ];
      earlier.set(scene.name, colours);
      console.log(
        `${problems.length ? "FAILED" : "ok    "} ${scene.name} in ${viewer.name}${problems.map((problem) => `\n         ${problem}`).join("")}`,
      );
      failed ||= problems.length > 0;
      await page.close();
    }
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
