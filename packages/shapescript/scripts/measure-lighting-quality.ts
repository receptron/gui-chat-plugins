// Measure what a metal's reflections under the default lights, and the
// studio's shadow that follows a model that moves, add and cost: PLAN.md's
// phase 11. For developers: nothing ships it, and it needs no build.
//
//   yarn tsx scripts/measure-lighting-quality.ts <output directory> [--runs 3] [--frames 90] [--software]
//
// Each model is drawn as both viewers draw it, once as before (`before`: no
// map for a metal, a shadow map over the whole motion) and once as now
// (`after`), each run in a browser of its own so that a first frame is a cold
// one. A model that moves is pictured close up, where it then is. In the installed Chrome, on the machine's graphics card; `--software`
// is Chromium's SwiftShader, what a machine without one has.
//
// Into the directory: `<model>-<time>-before.png` and `-after.png`, and
// `results.json`. It exits 1 where a model with no metal, or with a light of
// its own, is not the picture it was pixel for pixel, or where a texture is
// left on the graphics card once everything is disposed.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import puppeteer from "puppeteer";
import { build } from "vite";
import { samples } from "../src/core/samples";
import { STUDIO_COMPARISON } from "../src/display/comparison";
import type { Asked, Measured } from "./lighting-quality-page";

const SIZE = { width: 800, height: 450 };

interface Model {
  name: string;
  script: string;
  mode: Asked["mode"];
  times?: number[];
  /** The picture must be the one there was. */
  same?: boolean;
}

const sample = (title: string): string => {
  const found = samples.find((one) => one.args.title === title);
  if (!found) throw new Error(`no sample "${title}"`);
  return String(found.args.script);
};

/** Flat faces of metal, which have only the room to show. */
const FLAT = `material metal
cube {
    position -1.6 0 0
    size 1.2
    color 0.75 0.76 0.8
}
cylinder {
    size 1.2 1.2 1.2
    color 0.9 0.7 0.3
}
cube {
    position 1.6 0 0
    size 1.2
    metallicity 0.4
    color 0.7 0.3 0.2
}
`;
/** A small model that goes a long way and back. */
const CART = `animate {
    ease smooth
    key 0 position -6 0 0
    key 2 position 6 0 0
    key 4 position -6 0 0
    cube {
        position 0 0.45 0
        size 1.4 0.4 0.8
        color 0.8 0.3 0.2
    }
    for x in 0 to 1 {
        for z in 0 to 1 {
            cylinder {
                position (x - 0.5) 0.2 (z * 0.8 - 0.4)
                orientation 0 0 0.5
                size 0.4 0.12 0.4
                color 0.2
            }
        }
    }
}
`;

const MODELS: Model[] = [
  { name: "flat-metal", script: FLAT, mode: "default" },
  {
    name: "comparison",
    script: STUDIO_COMPARISON.script,
    mode: "default",
  },
  { name: "wristwatch", script: sample("Wristwatch"), mode: "default" },
  {
    name: "engine",
    script: sample("Running Steam Engine"),
    mode: "default",
    times: [0],
  },
  {
    name: "no-metal",
    script: sample("Teddy Bear"),
    mode: "default",
    same: true,
  },
  {
    name: "own-light",
    script: `light {\n    orientation 0 0.1 -0.1\n}\n${FLAT}`,
    mode: "default",
    same: true,
  },
  { name: "cart", script: CART, mode: "studio", times: [0, 1, 2] },
  {
    name: "lamp",
    script: sample("Swinging Desk Lamp"),
    mode: "studio",
    times: [0, 2],
  },
  {
    name: "engine-studio",
    script: sample("Running Steam Engine"),
    mode: "studio",
    times: [0],
  },
  {
    name: "dancer",
    script: sample("Dancer in a Music Box"),
    mode: "studio",
    times: [0, 6],
  },
  {
    name: "still-studio",
    script: sample("Wristwatch"),
    mode: "studio",
    same: true,
  },
];

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: "string", default: "3" },
    frames: { type: "string", default: "90" },
    software: { type: "boolean", default: false },
  },
});
const runs = Number(options.runs);
const frames = Number(options.frames);
if (positionals.length !== 1 || !(runs >= 1) || !(frames >= 1)) {
  console.error(
    "usage: yarn tsx scripts/measure-lighting-quality.ts <output directory> [--runs 3] [--frames 90] [--software]",
  );
  process.exit(2);
}
const out = resolve(positionals[0]);
mkdirSync(out, { recursive: true });

const made = await build({
  configFile: false,
  root: join(import.meta.dirname, ".."),
  logLevel: "error",
  build: {
    write: false,
    rolldownOptions: {
      input: join(import.meta.dirname, "lighting-quality-page.ts"),
      external: ["manifold-3d"],
    },
  },
});
const page = [made]
  .flat()
  .flatMap((one) => ("output" in one ? one.output : []))
  .filter((one) => one.type === "chunk")
  .map((one) => one.code)
  .join("\n");

const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const ms = (value: number): string => `${value.toFixed(2)} ms`;

const launch = () =>
  puppeteer.launch({
    headless: true,
    ...(options.software
      ? { args: ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"] }
      : { channel: "chrome" as const }),
  });
const browser = await launch();
const faults: string[] = [];
try {
  const version = await browser.version();
  const results = [];
  let graphics = "";
  console.log(
    "| Model | Lights | First frame, before → after | Frame, before → after | Shadow texel, before → after | Pixels changed | Brighter there (of 255) | Textures |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- |");
  const open = async (from = browser) => {
    const tab = await from.newPage();
    tab.setDefaultTimeout(300_000);
    await tab.setContent("<!doctype html><body></body>");
    await tab.addScriptTag({ content: page, type: "module" });
    await tab.waitForFunction("window.quality !== undefined");
    return tab;
  };
  for (const model of MODELS) {
    const drawn: Record<"before" | "after", Measured[]> = {
      before: [],
      after: [],
    };
    for (let run = 0; run < runs; run++)
      for (const way of ["before", "after"] as const) {
        const asked: Asked = {
          script: model.script,
          mode: model.mode,
          improved: way === "after",
          times: model.times ?? [0],
          frames,
          size: SIZE,
        };
        // A browser of its own: one keeps the shaders it has compiled. Its
        // graphics process is started first, by a page that draws nothing.
        const cold = await launch();
        let one: Measured;
        try {
          const tab = await open(cold);
          await tab.evaluate(
            `document.createElement("canvas").getContext("webgl2").finish()`,
          );
          // (Text: tsx would wrap a function in helpers the page lacks.)
          one = (await tab.evaluate(
            `window.quality.measure(${JSON.stringify(asked)})`,
          )) as Measured;
        } finally {
          await cold.close();
        }
        drawn[way].push(one);
        graphics = one.graphics;
        if (one.left !== 0)
          faults.push(`${model.name} (${way}) left ${one.left} textures`);
      }
    const { before, after } = drawn;
    const tab = await open();
    const differences = [];
    for (const [at, picture] of before[0].pictures.entries()) {
      const difference = (await tab.evaluate(
        `window.quality.compare(${JSON.stringify(picture)}, ${JSON.stringify(after[0].pictures[at])})`,
      )) as { changed: number; brighter: number };
      differences.push(difference);
      const time = model.times?.[at] ?? 0;
      for (const [way, one] of [
        ["before", picture],
        ["after", after[0].pictures[at]],
      ])
        writeFileSync(
          join(out, `${model.name}-${time}-${way}.png`),
          Buffer.from(one, "base64"),
        );
    }
    await tab.close();
    if (model.same && differences.some((one) => one.changed !== 0))
      faults.push(`${model.name} is not the picture it was`);
    const of = (ones: Measured[]) => ({
      firstMs: median(ones.map((one) => one.firstMs)),
      frameMs: median(ones.map((one) => median(one.frameMs))),
      texel: ones[0].texel,
      textures: ones[0].textures,
    });
    const [was, is] = [of(before), of(after)];
    results.push({ model: model.name, mode: model.mode, was, is, differences });
    console.log(
      `| ${model.name} | ${model.mode} | ${ms(was.firstMs)} → ${ms(is.firstMs)} | ${ms(was.frameMs)} → ${ms(is.frameMs)} | ${was.texel === null ? "–" : `${was.texel.toFixed(5)} → ${is.texel?.toFixed(5)}`} | ${differences.map((one) => `${(one.changed * 100).toFixed(2)}%`).join(", ")} | ${differences.map((one) => one.brighter.toFixed(1)).join(", ")} | ${was.textures} → ${is.textures} |`,
    );
  }
  console.log(`\n${version}, ${graphics}; ${runs} run(s), ${frames} frames`);
  writeFileSync(
    join(out, "results.json"),
    `${JSON.stringify({ version, graphics, runs, frames, results }, null, 2)}\n`,
  );
} finally {
  await browser.close();
}
for (const fault of faults) console.error(`✗ ${fault}`);
if (faults.length > 0) process.exit(1);
