// Draws the passes of `mulmo3d render --pass` and what `mulmo3d inspect`
// reads, through `src/cli/frames.ts` in a real headless Chromium, and checks
// them against a scene whose answers are known: a depth to a face a known
// distance away, the normal of a face that faces the camera, the id of what
// is in front, an object wholly behind another, objects drawn as one run of
// instances, one that moves, a shadow, and a red cube that is white in the
// lighting pass. Then that a frame drawn after the passes is the frame drawn
// before them, and, where the package is built, the same through
// `dist/mulmo3d.mjs`.
//
//   node scripts/verify-passes.mjs [out-dir]
//
// Needs the repo's esbuild and Puppeteer with its Chromium (or
// PUPPETEER_EXECUTABLE_PATH); nothing is asked of the network.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { inflateSync } from "node:zlib";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WIDTH = 320;
const HEIGHT = 180;

// The camera looks down -Z at the origin from 10 away: the red cube's front
// face is 9 in front of it, and hides the sphere behind it. The wall at the
// back is what the shadows fall on.
const SCENE = `background 0.1 0.12 0.2
camera {
    position 0 0 10
    target 0 0 0
}
light {
    position 4 6 10
    shadow true
}
cube {
    name "front"
    color 1 0 0
    size 2
}
sphere {
    name "behind"
    size 1
    position 0 0 -3
}
animate {
    key 0 position -4 2 0
    key 2 position 4 2 0
    cube {
        name "mover"
        size 1
    }
}
for i in 1 to 4 {
    cube {
        name "tile"
        size 0.5
        position (i - 2.5) -2.5 0
    }
}
cylinder {
    size 0.5
    position -3 -1 0
}
cube {
    size 16 9 0.2
    position 0 0 -5
}
`;

/** A PNG's samples: 8-bit RGBA or 16-bit grey, the top row first. */
function decodePng(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const depth = bytes[24];
  const kind = bytes[25];
  const data = [];
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (type === "IDAT") data.push(bytes.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const channels = { 0: 1, 2: 3, 6: 4 }[kind];
  const step = (channels * depth) / 8;
  const stride = width * step;
  const raw = inflateSync(Buffer.concat(data));
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x];
      const a = x >= step ? out[y * stride + x - step] : 0;
      const b = y ? out[(y - 1) * stride + x] : 0;
      const c = x >= step && y ? out[(y - 1) * stride + x - step] : 0;
      const p = a + b - c;
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c;
      const add = [0, a, b, (a + b) >> 1, paeth][filter];
      out[y * stride + x] = (value + add) & 0xff;
    }
  }
  return { width, height, depth, kind, channels, step, out };
}
/** The samples of the pixel at (x, y). */
function pixel(png, x, y) {
  const at = (y * png.width + x) * png.step;
  if (png.depth === 16) return [(png.out[at] << 8) | png.out[at + 1]];
  return [...png.out.subarray(at, at + png.channels)];
}
const same = (one, other) =>
  Buffer.compare(Buffer.from(one), Buffer.from(other)) === 0;

const work = join(root, "node_modules", ".cache", "mulmo3d-verify-passes");
await mkdir(work, { recursive: true });
const out = process.argv[2] ? resolve(process.argv[2]) : null;
if (out) await mkdir(out, { recursive: true });
const keep = async (name, bytes) => {
  if (out) await writeFile(join(out, name), bytes);
};
try {
  const page = await build({
    entryPoints: [join(root, "src/cli/page.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    external: ["manifold-3d"],
    write: false,
    logLevel: "warning",
  });
  const driver = join(work, "frames.mjs");
  await build({
    entryPoints: [join(root, "src/cli/frames.ts")],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    external: ["puppeteer"],
    define: { __MULMO_PAGE__: JSON.stringify(page.outputFiles[0].text) },
    outfile: driver,
    logLevel: "warning",
  });
  const data = join(work, "passData.mjs");
  await build({
    entryPoints: [join(root, "src/cli/passData.ts")],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile: data,
    logLevel: "warning",
  });
  const stamp = Date.now();
  const { withFrames, FramesUnavailableError } = await import(
    `${pathToFileURL(driver).href}?${stamp}`
  );
  const { idColor } = await import(`${pathToFileURL(data).href}?${stamp}`);

  const centre = [WIDTH / 2, HEIGHT / 2];
  try {
    await withFrames(
      { script: SCENE, width: WIDTH, height: HEIGHT, onWarning: () => {} },
      async (draw, views) => {
        const before = [await draw(0), await draw(1)];
        await keep("frame.png", before[0]);

        // What is seen: every object is listed, the hidden one with none.
        const seen = await views.inspect(0);
        const named = (name) =>
          seen.objects.filter((object) => object.name === name);
        assert.equal(seen.time, 0);
        assert.deepEqual(
          seen.objects.map((object) => object.name),
          ["front", "behind", "mover", "tile", "tile", "tile", "tile", null],
        );
        assert.deepEqual(
          seen.objects.map((object) => object.id),
          [1, 2, 3, 4, 5, 6, 7, 8],
        );
        assert.equal(
          seen.background +
            seen.objects.reduce((sum, object) => sum + object.pixels, 0),
          WIDTH * HEIGHT,
          "every pixel is an object's or nobody's",
        );
        const [front] = named("front");
        const [behind] = named("behind");
        assert.ok(front.visible && front.pixels > 500);
        assert.ok(
          front.bbox.x < centre[0] &&
            front.bbox.x + front.bbox.width > centre[0] &&
            Math.abs(front.bbox.width - front.bbox.height) <= 1,
          "the cube's face is a square about the centre",
        );
        assert.deepEqual(
          [behind.visible, behind.pixels, behind.bbox, behind.drawables],
          [false, 0, null, 1],
          "an object wholly behind another is listed, with no pixels",
        );
        // Four cubes alike are one run of instances on the screen, and four
        // objects here.
        const tiles = named("tile");
        assert.ok(tiles.every((tile) => tile.pixels > 20));
        assert.ok(
          tiles.every(
            (tile, index) => !index || tile.bbox.x > tiles[index - 1].bbox.x,
          ),
          "each tile is where its own cube is",
        );
        assert.ok(
          seen.objects.at(-1).pixels > 0,
          "what has no name is counted",
        );
        // The model as it stands at another time.
        const [mover] = named("mover");
        const later = (await views.inspect(2)).objects.find(
          (object) => object.name === "mover",
        );
        assert.ok(mover.bbox.x + mover.bbox.width < centre[0]);
        assert.ok(later.bbox.x > centre[0], "an object that moves is followed");
        console.log(
          "ok  inspect: ids, pixels, boxes, hidden and moving objects",
        );

        // The id buffer as a picture: the colour of what is in front.
        const ids = await views.pass(0, "object-id");
        await keep("object-id.png", ids.png);
        const colour = idColor(front.id);
        assert.deepEqual(pixel(decodePng(ids.png), ...centre), [
          colour >> 16,
          (colour >> 8) & 0xff,
          colour & 0xff,
          255,
        ]);
        assert.deepEqual(pixel(decodePng(ids.png), 1, 1), [0, 0, 0, 255]);

        // Depth: the face is 9 in front of the camera.
        const ranged = await views.pass(0, "depth", [8, 10]);
        const grey = decodePng(ranged.png);
        assert.deepEqual([grey.depth, grey.kind], [16, 0], "16-bit grey");
        assert.deepEqual(ranged.depth, [8, 10]);
        const [level] = pixel(grey, ...centre);
        const depth = 10 - ((level - 1) / 65534) * 2;
        assert.ok(
          Math.abs(depth - 9) < 1e-4,
          `the face is 9 away, not ${depth}`,
        );
        assert.deepEqual(pixel(grey, 1, 1), [0], "nothing is 0");
        const fitted = await views.pass(0, "depth");
        await keep("depth.png", fitted.png);
        // (Its own range: from the cube's face to the wall's, 14.9 away.)
        assert.ok(Math.abs(fitted.depth[0] - 9) < 1e-4, `${fitted.depth}`);
        assert.ok(Math.abs(fitted.depth[1] - 14.9) < 1e-4, `${fitted.depth}`);

        // Normals: the face looks at the camera.
        const normals = await views.pass(0, "normals");
        await keep("normals.png", normals.png);
        const facing = pixel(decodePng(normals.png), ...centre);
        assert.ok(
          Math.abs(facing[0] - 128) <= 1 &&
            Math.abs(facing[1] - 128) <= 1 &&
            facing[2] === 255 &&
            facing[3] === 255,
          `the face's normal is +Z, not ${facing}`,
        );
        assert.equal(pixel(decodePng(normals.png), 1, 1)[3], 0);

        // Shadows: mostly light, and somewhere dark.
        const shadows = await views.pass(0, "shadows");
        await keep("shadows.png", shadows.png);
        const shade = decodePng(shadows.png);
        let dark = 0;
        let light = 0;
        for (let at = 0; at < shade.out.length; at += 4)
          if (shade.out[at] < 64) dark++;
          else if (shade.out[at] > 192) light++;
        assert.ok(dark > 20, `some of the frame is in shadow (${dark} pixels)`);
        assert.ok(light > dark, "more of it is not");

        // Lighting: the red cube is white under the same light.
        const lit = await views.pass(0, "lighting");
        await keep("lighting.png", lit.png);
        const [r, g, b] = pixel(decodePng(lit.png), ...centre);
        const [r0, g0, b0] = pixel(decodePng(before[0]), ...centre);
        assert.ok(r0 > g0 + 60 && r0 > b0 + 60, "the cube is red in the frame");
        assert.ok(
          Math.abs(r - g) < 12 && Math.abs(r - b) < 12 && r > 60,
          `and grey in the lighting pass, not ${[r, g, b]}`,
        );
        console.log("ok  passes: object-id, depth, normals, shadows, lighting");

        // A pass at a time is the model at that time.
        const moved = await views.pass(2, "object-id");
        assert.ok(!same(moved.png, ids.png), "a pass follows the motion");

        // And nothing is left as a pass had it.
        assert.ok(
          same(await draw(0), before[0]),
          "the frame at 0 s is as it was",
        );
        assert.ok(
          same(await draw(1), before[1]),
          "the frame at 1 s is as it was",
        );
        assert.ok(same((await views.pass(0, "object-id")).png, ids.png));
        console.log("ok  frames drawn after the passes are as before them");
      },
    );
  } catch (error) {
    if (error instanceof FramesUnavailableError) {
      console.error(`verify-passes: cannot draw here — ${error.message}`);
      process.exit(2);
    }
    throw error;
  }
} finally {
  await rm(work, { recursive: true, force: true });
}

// The command itself, where it is built.
const cli = join(root, "dist", "mulmo3d.mjs");
if (!existsSync(cli)) {
  console.log("--  dist/mulmo3d.mjs is not built: the command was not tried");
} else {
  const dir = await mkdtemp(join(tmpdir(), "mulmo3d-verify-"));
  try {
    const file = join(dir, "scene.shape");
    await writeFile(file, SCENE);
    const run = (...args) =>
      promisify(execFile)(process.execPath, [cli, ...args], { cwd: root });
    const size = ["--width", String(WIDTH), "--height", String(HEIGHT)];
    for (const pass of [
      "depth",
      "normals",
      "object-id",
      "shadows",
      "lighting",
    ]) {
      const to = join(dir, `${pass}.png`);
      const { stdout } = await run(
        "render",
        file,
        "--pass",
        pass,
        "-o",
        to,
        ...size,
      );
      const png = decodePng(await readFile(to));
      assert.deepEqual([png.width, png.height], [WIDTH, HEIGHT], pass);
      if (pass === "depth") assert.match(stdout, /\tdepth [\d.]+\.\.[\d.]+\n$/);
    }
    const { stdout } = await run(
      "inspect",
      file,
      "--time",
      "0",
      "--json",
      ...size,
    );
    const seen = JSON.parse(stdout);
    assert.equal(seen.objects.length, 8);
    assert.equal(seen.objects[1].visible, false);
    await run(
      "render",
      file,
      "--evidence",
      "-o",
      join(dir, "pair.png"),
      ...size,
    );
    const pair = JSON.parse(await readFile(join(dir, "pair.json"), "utf8"));
    assert.equal(pair.camera.view.length, 16);
    assert.equal(pair.objects.find((o) => o.name === "behind").occluded, true);
    assert.equal(
      pair.objects.find((o) => o.name === "front").occluded,
      undefined,
    );
    const table = await run("inspect", file, ...size);
    assert.match(table.stdout, /\thidden\tbehind\n/);
    console.log("ok  mulmo3d render --pass and mulmo3d inspect");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
