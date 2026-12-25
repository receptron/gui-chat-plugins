// Draws a model that moves through `src/cli/frames.ts` in a real headless
// Chromium, and checks the frames: that they are PNGs of the size asked, that
// the model moved between them, that one model serves every frame, and that
// what the command line cannot load is refused in words. Then, where the
// package is built, the same through `dist/mulmo3d.mjs render`.
//
//   node scripts/verify-cli.mjs [out-dir]
//
// The frames are written to <out-dir>, to look at, where one is given. Needs
// the repo's esbuild and Puppeteer with its Chromium (or
// PUPPETEER_EXECUTABLE_PATH); nothing is asked of the network.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WIDTH = 320;
const HEIGHT = 180;

const SCENE = `background 0.1 0.12 0.2
camera {
    position 0 3 9
}
animate {
    key 0 position -3 0 0
    key 2 position 3 0 0
    cube {
        size 1
    }
}
`;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function checkPng(bytes, what) {
  assert.deepEqual([...bytes.subarray(0, 8)], PNG, `${what} is a PNG`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint32(16), WIDTH, `${what}: width`);
  assert.equal(view.getUint32(20), HEIGHT, `${what}: height`);
}
const same = (one, other) =>
  Buffer.compare(Buffer.from(one), Buffer.from(other)) === 0;

// As the command's build does: the page first, for a browser, then the
// driver with the page in it as a string. (Under node_modules, so the bare
// `puppeteer` is found from there; removed again below.)
const work = join(root, "node_modules", ".cache", "mulmo3d-verify");
await mkdir(work, { recursive: true });
const out = process.argv[2] ? resolve(process.argv[2]) : null;
if (out) await mkdir(out, { recursive: true });
try {
  const page = await build({
    entryPoints: [join(root, "src/cli/page.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    // (Loaded only where a host asks for manifold; the page never does.)
    external: ["manifold-3d"],
    write: false,
    logLevel: "warning",
  });
  const pageText = page.outputFiles[0].text;
  const driver = join(work, "frames.mjs");
  await build({
    entryPoints: [join(root, "src/cli/frames.ts")],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    external: ["puppeteer"],
    define: { __MULMO_PAGE__: JSON.stringify(pageText) },
    outfile: driver,
    logLevel: "warning",
  });
  const { withFrames, FramesUnavailableError } = await import(
    `${pathToFileURL(driver).href}?${Date.now()}`
  );

  const warnings = [];
  const frames = [];
  try {
    await withFrames(
      {
        script: SCENE,
        width: WIDTH,
        height: HEIGHT,
        onWarning: (message) => warnings.push(message),
      },
      async (draw) => {
        for (const time of [0, 1, 2, 1]) frames.push(await draw(time));
      },
    );
  } catch (error) {
    if (error instanceof FramesUnavailableError) {
      console.error(`verify-cli: cannot draw here — ${error.message}`);
      process.exit(2);
    }
    throw error;
  }
  assert.equal(frames.length, 4);
  for (const [index, frame] of frames.entries()) {
    checkPng(frame, `frame ${index}`);
    if (out) await writeFile(join(out, `frame-${index}.png`), frame);
  }
  assert.ok(!same(frames[0], frames[1]), "the model moved between 0 s and 1 s");
  assert.ok(!same(frames[1], frames[2]), "the model moved between 1 s and 2 s");
  assert.ok(same(frames[1], frames[3]), "a time drawn again is the same frame");
  assert.deepEqual(warnings, [], "a plain scene draws without warnings");
  console.log("ok  withFrames: 4 frames of one model, moving, repeatable");

  // Many `motion`s off their formulas are said by line, the most serious
  // first and eight at most, not a sentence a block; what else the engine
  // said is still said.
  const turning = (steps, formula) =>
    `animate {\nduration 1\nsteps ${steps}\nmotion orientation 0 0 ${formula}\ncube\n}\n`;
  const MILD = 12;
  const noisy =
    turning(4, "0.25 * time * time").repeat(MILD) +
    turning(2, "0.3 * sin(2 * pi * time)") +
    'texture "nowhere.png"\ncube\n';
  const said = [];
  await withFrames(
    {
      script: noisy,
      width: WIDTH,
      height: HEIGHT,
      onWarning: (message) => said.push(message),
    },
    async (draw) => checkPng(await draw(0.5), "a frame of many motions"),
  );
  assert.ok(
    !said.some((line) => line.includes("goes evenly between")),
    "no raw motion sentences",
  );
  const motions = said.filter((line) => line.startsWith("motion "));
  assert.equal(motions.length, 8, "eight motions at most");
  assert.match(
    motions[0],
    new RegExp(`^motion warning: line ${6 * MILD + 1} · orientation — `),
    "the most serious first",
  );
  assert.ok(motions.slice(1).every((line) => line.startsWith("motion info: ")));
  assert.ok(
    said.some((line) => line.includes(`${MILD + 1 - 8} more \`motion\` notes`)),
    "the rest are counted",
  );
  assert.ok(
    said.some((line) => line.includes("nowhere.png")),
    "other warnings are kept",
  );
  assert.ok(said.join("\n").length < 2000, "short enough to read");
  console.log(
    "ok  withFrames: motion warnings grouped, the most serious first",
  );

  // What the command line cannot load is refused in words, and a script
  // that does not build is the engine's own error; neither leaves a browser.
  await assert.rejects(
    withFrames(
      { script: 'vrm "Ani.vrm"\n', width: WIDTH, height: HEIGHT },
      async () => assert.fail("a vrm is not drawn"),
    ),
    /not loaded by the command line/,
  );
  await assert.rejects(
    withFrames({ script: "cube {\n", width: WIDTH, height: HEIGHT }, async () =>
      assert.fail("a broken script is not drawn"),
    ),
  );
  await assert.rejects(
    withFrames({ script: SCENE, width: 0, height: HEIGHT }, async () => {}),
    /--width/,
  );
  // What `use` throws is what the caller gets.
  await assert.rejects(
    withFrames({ script: SCENE, width: WIDTH, height: HEIGHT }, async () => {
      throw new Error("stopped by the caller");
    }),
    /stopped by the caller/,
  );
  console.log("ok  withFrames: refusals and errors");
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
    await writeFile(join(dir, "scene.shape"), SCENE);
    const run = (...args) =>
      promisify(execFile)(process.execPath, [cli, ...args], { cwd: root });
    const size = ["--width", String(WIDTH), "--height", String(HEIGHT)];
    await run(
      "render",
      join(dir, "scene.shape"),
      "--time",
      "1",
      "-o",
      join(dir, "frame.png"),
      ...size,
    );
    checkPng(await readFile(join(dir, "frame.png")), "frame.png");
    await run(
      "render",
      join(dir, "scene.shape"),
      "--times",
      "0,1,2",
      "-o",
      join(dir, "frames"),
      ...size,
    );
    const names = (await readdir(join(dir, "frames"))).filter((name) =>
      name.endsWith(".png"),
    );
    assert.equal(names.length, 3, "one PNG a time in the directory");
    for (const name of names) {
      const bytes = await readFile(join(dir, "frames", name));
      checkPng(bytes, name);
      if (out) await writeFile(join(out, `cli-${name}`), bytes);
    }
    console.log("ok  mulmo3d render: --time and --times");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
