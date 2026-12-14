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
// With a directory, each picture is saved there (not into the repository).

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import puppeteer, { type Page } from "puppeteer";
import { build } from "vite";
import { textureAssetToJson } from "../src/shapescript/textures";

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
  /** What to read, for a scene that is not one of the three spheres. */
  points?: Point[];
}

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
];

const cameraOf = ({ from }: Scene): typeof CAMERA =>
  from
    ? { ...CAMERA, position: { x: from[0], y: from[1], z: from[2] } }
    : CAMERA;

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
      rolldownOptions: { input: VUE_ENTRY, external: ["manifold-3d"] },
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
  options: { gpu: { type: "boolean", default: false } },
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
try {
  const bench = await browser.newPage();
  // The first WebGL context of a browser may be lost while its graphics
  // process starts: taken here, not by a viewer.
  await bench.evaluate(
    'document.createElement("canvas").getContext("webgl2") !== null',
  );
  for (const scene of SCENES) {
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
      const offsets = scene.points
        ? scene.points.map(({ at }) => offsetOf(at, scene.from ?? [4, 0, 0]))
        : OFFSETS;
      const { colours } = (await bench.evaluate(
        `(${SAMPLES})(${JSON.stringify(`data:image/png;base64,${png}`)}, ${JSON.stringify(offsets)})`,
      )) as { colours: Rgb[] };
      const problems = [...errors, ...problemsOf(scene, colours, said)];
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
