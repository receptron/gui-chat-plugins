// The `rig` library looked at and measured. For developers: nothing ships it.
//
//   yarn build && yarn tsx scripts/measure-rigs.ts <output directory>
//     [--kind quadruped] [--clip walk] [--lines "legs 0.6; head 1.4"]
//
// For every kind and clip (or the ones named, with more lines in the rig, `;`
// between them): how long it takes to build, how many times its limbs are
// solved and keyed, how still its feet are held, what it warns of, its GLB
// with the animation, and a sheet of one cycle in eight stills, from the side,
// as the viewer draws it: `<kind>-<clip>.png`. Needs Puppeteer's Chromium for
// the stills; `--numbers` goes without them.

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import puppeteer, { type Browser } from "puppeteer";
import { shapeScriptToGlb } from "../src/export/glb";
import { executeRenderShapeScript } from "../src/render/tool";
import { animationOf } from "../src/shapescript/pose";
import { parseShapeScript } from "../src/shapescript/parser";
import { RIG_CLIPS, RIG_HEIGHTS, RIG_KINDS } from "../src/shapescript/rig";
import { describeSkeletons } from "../src/shapescript/skeleton";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";

const { values: options, positionals } = parseArgs({
  options: {
    kind: { type: "string" },
    clip: { type: "string" },
    lines: { type: "string", default: "" },
    numbers: { type: "boolean", default: false },
  },
  allowPositionals: true,
});
const out = resolve(positionals[0] ?? "rig-check");
mkdirSync(out, { recursive: true });
const STILLS = 8;
let browser: Browser | undefined;

const picked = (all: readonly string[], one: string | undefined) =>
  one === undefined ? all : all.filter((each) => one.split(",").includes(each));
const rows: Record<string, unknown>[] = [];
for (const kind of picked(RIG_KINDS, options.kind))
  for (const clip of picked([...RIG_CLIPS, "none"], options.clip)) {
    const high = RIG_HEIGHTS[kind as keyof typeof RIG_HEIGHTS];
    const rig = `rig ${kind} {
${options.lines.split(";").join("\n")}
${clip === "none" ? "" : `clip ${clip}`}
}`;
    const builds: number[] = [];
    let model = astToThreeJS(parseShapeScript(rig));
    for (let turn = 0; turn < 3; turn++) {
      const from = performance.now();
      model = astToThreeJS(parseShapeScript(rig));
      builds.push(performance.now() - from);
    }
    const info = sceneInfoOf(model);
    const skeleton = info.skeletons?.[0];
    const seconds = animationOf(model)?.duration ?? 0;
    rows.push({
      rig: `${kind} ${clip}`,
      buildMs: Math.round(builds.sort((a, b) => a - b)[1] ?? 0),
      seconds: Number(seconds.toFixed(3)),
      goes: Number((skeleton?.rig?.clip?.distance ?? 0).toFixed(3)),
      footKeys: skeleton?.iks?.reduce((sum, { keys }) => sum + keys, 0) ?? 0,
      slip: Number(
        Math.max(0, ...(skeleton?.iks ?? []).map((ik) => ik.slip)).toFixed(6),
      ),
      glbKb: Math.round(
        (await shapeScriptToGlb(rig, { animation: true })).byteLength / 1000,
      ),
    });
    console.log(describeSkeletons(info.skeletons ?? []));
    info.warnings.forEach((warning) => console.log(`  ! ${warning}`));
    if (options.numbers) continue;
    const distance = skeleton?.rig?.clip?.distance ?? 0;
    const script = `camera {
position ${distance / 2 + high * 1.5} ${high * 0.95} ${high * 2.2}
fov 0.2
}
${rig}
cube {
position ${distance / 2} -0.01 0
size ${distance + high} 0.02 ${high}
color 0.55 0.62 0.5
}`;
    const stills: string[] = [];
    for (let still = 0; still < (clip === "none" ? 1 : STILLS); still++)
      await executeRenderShapeScript(
        {
          readShape: () => Promise.reject(new Error("no files")),
          saveImage: (base64) => {
            stills.push(base64);
            return Promise.resolve("saved");
          },
        },
        { script, time: (still / STILLS) * seconds, quality: "viewer" },
      );
    // All of them on one sheet, four a row.
    browser ??= await puppeteer.launch({ headless: true });
    const page = await browser.newPage();
    await page.setViewport({
      width: clip === "none" ? 720 : 1600,
      height: 400,
    });
    await page.setContent(
      `<body style="margin:0;display:grid;grid-template-columns:repeat(${Math.min(4, stills.length)},1fr)">${stills
        .map(
          (png) =>
            `<img style="width:100%;display:block" src="data:image/png;base64,${png}">`,
        )
        .join("")}</body>`,
    );
    await page.screenshot({
      path: join(out, `${kind}-${clip}.png`) as `${string}.png`,
      fullPage: true,
    });
    await page.close();
  }
await browser?.close();
console.table(rows);
writeFileSync(join(out, "rigs.json"), `${JSON.stringify(rows, null, 2)}\n`);
