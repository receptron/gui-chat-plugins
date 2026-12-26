// A `glsl` function's height (`vec4 shade(…)`, `w`), in a real WebGL: what it
// is shaded as, what it costs, and that a `vec3 shade(…)` is drawn as it was.
// For developers: nothing ships it, and it needs no build (the page is this
// source, bundled by esbuild; "before" is the source of the revision before
// the height, `--before`, taken with git archive into a directory that is
// removed again).
//
//   yarn tsx scripts/verify-glsl-height.ts [report.md] [--software] [--only <text>]
//     [--before <revision>] [--full <file.shape>]
//
// The report (default glsl-height-report.md in the system's temporary
// directory) has a line per check, and its pictures are beside it in a
// directory of the same name (never in the repository). The full grain
// leather is the README's example, or `--full`'s file. A height is judged against the same surface shaded by its
// gradient worked out by hand (`gradient`, the page's `shadeByGradient`), so
// nothing of the differences between pixels that are tested is in what they
// are compared with. It exits 1 where a check fails, 2 where it can not run.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { build } from "esbuild";
import puppeteer from "puppeteer";
import { linkParts } from "../src/shapescript/parser";
import type { Asked, Drawn } from "./verify-glsl-height.page";

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    software: { type: "boolean", default: false },
    only: { type: "string", default: "" },
    before: { type: "string", default: "e3a8c9e" },
    full: { type: "string" },
  },
});
/** What can not run: said, and 2. */
const stop = (why: string): never => {
  console.error(why);
  process.exit(2);
};
const REPORT = resolve(
  positionals[0] ?? join(tmpdir(), "glsl-height-report.md"),
);
const PICTURES = REPORT.replace(/\.md$/, "");
const PACKAGE = join(import.meta.dirname, "..");
const PAGE = "verify-glsl-height.page.ts";
/** git, with its arguments as they are: no shell reads them. */
const git = (...args: string[]): string =>
  execFileSync("git", args, { cwd: PACKAGE, encoding: "utf8" }).trim();
// (A revision is never an option of git's.)
if (!/^[\w][\w./~^@{}-]*$/.test(options.before))
  stop(`--before ${options.before}: not a revision`);
let commit = "";
try {
  commit = git("rev-parse", "--verify", `${options.before}^{commit}`);
} catch {
  stop(`--before ${options.before}: no such revision here`);
}
const BEFORE = commit.slice(0, 7);

/** The leather: `--full`'s file, or the README's example. */
const leatherSource = (): string | null => {
  if (options.full !== undefined) {
    if (!existsSync(options.full)) stop(`--full ${options.full}: not there`);
    return readFileSync(options.full, "utf8");
  }
  const readme = readFileSync(join(PACKAGE, "README.md"), "utf8");
  const found =
    /```shapescript\r?\n(export define FullGrainLeather shader \{[^]*?)```/.exec(
      readme,
    );
  return found ? found[1].replace(/\r\n/g, "\n") : null;
};
const full = leatherSource();
const FULL = options.full ?? "the README's FullGrainLeather";
mkdirSync(PICTURES, { recursive: true });

/** The page, of the source in `root` (a `packages/shapescript`). */
const bundle = async (root: string, name: string): Promise<string> => {
  const made = await build({
    entryPoints: [join(root, "scripts", PAGE)],
    bundle: true,
    format: "iife",
    globalName: name,
    write: false,
    external: ["manifold-3d"],
    nodePaths: [
      join(PACKAGE, "node_modules"),
      join(PACKAGE, "..", "..", "node_modules"),
    ],
    logLevel: "error",
  });
  return made.outputFiles[0].text;
};
/** The two pages. The earlier source is in a directory of its own for as
 *  long as it takes to bundle it. */
const bundles = async (): Promise<string[]> => {
  const work = mkdtempSync(join(tmpdir(), "glsl-height-before-"));
  try {
    const [archive, tree] = [join(work, "src.tar"), join(work, "tree")];
    mkdirSync(join(tree, "scripts"), { recursive: true });
    git("archive", "--format=tar", "-o", archive, commit, "src");
    execFileSync("tar", ["-xf", archive, "-C", tree]);
    cpSync(join(PACKAGE, "scripts", PAGE), join(tree, "scripts", PAGE));
    return [await bundle(tree, "before"), await bundle(PACKAGE, "after")];
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};
const pages = await bundles();

// --- What is drawn -------------------------------------------------------

type Xyz = [number, number, number];
const SINE =
  "vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x); return vec4(base, h); }";
/** Its gradient, by hand. */
const SINE_GRADIENT = "vec3(0.24 * cos(120.0 * p.x), 0.0, 0.0)";
/** The height times something of the normal: straight, and through a local. */
const BY_NORMAL =
  "vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x) * (0.5 + 0.5 * n.y); return vec4(base, h); }";
const BY_NORMAL_LOCAL =
  "vec4 shade(vec3 p, vec3 n, vec3 base) { float k = 0.5 + 0.5 * n.y; float s = sin(120.0 * p.x); float h = 0.002 * s * k; return vec4(base, h); }";
/** (`n` is held where the height is asked again, so it is no part of this.) */
const BY_NORMAL_GRADIENT =
  "vec3(0.24 * cos(120.0 * p.x) * (0.5 + 0.5 * n.y), 0.0, 0.0)";

/** Ten functions that give a colour alone, of every kind of expression. */
const COLOURS: [name: string, body: string][] = [
  ["waves", "float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v);"],
  [
    "checker",
    "vec3 c = floor(p * 8.0); float k = mod(c.x + c.y + c.z, 2.0); return mix(base, base * 0.25, k);",
  ],
  ["normal", "return vec3(0.5) + 0.5 * n;"],
  [
    "rings",
    "float r = length(p.xz); float k = smoothstep(0.4, 0.6, fract(r * 12.0)); return mix(base, vec3(0.9, 0.7, 0.2), k);",
  ],
  ["rim", "float k = pow(1.0 - abs(n.z), 3.0); return base + vec3(k) * 0.5;"],
  [
    "dots",
    "vec3 g = fract(p * 10.0) - vec3(0.5); float d = length(g); return base * step(0.3, d);",
  ],
  [
    "marble",
    "float t = sin(p.x * 14.0 + 4.0 * sin(p.y * 9.0 + 2.0 * sin(p.z * 11.0))); return mix(base, vec3(0.1, 0.12, 0.2), 0.5 + 0.5 * t);",
  ],
  [
    "gradient",
    "float k = clamp(p.y + 0.5, 0.0, 1.0); return mix(vec3(0.1, 0.2, 0.8), vec3(1.0, 0.5, 0.1), k);",
  ],
  [
    "reflect",
    "vec3 r = reflect(normalize(p + vec3(0.0, 0.0, 1.0)), n); vec3 c = cross(n, vec3(0.0, 1.0, 0.0)); return abs(r) * 0.6 + abs(c) * 0.4;",
  ],
  [
    "beyond",
    "float s = sin(p.y * 40.0); return base * vec3(2.0 * s, 1.0 - s, exp(-4.0 * abs(p.x)));",
  ],
];
const colour = (body: string): string =>
  `vec3 shade(vec3 p, vec3 n, vec3 base) { ${body} }`;
/** The same colour, with `w` beside it. */
const withHeight = (source: string, w: string): string =>
  source
    .replace(/^\s*vec3 shade/, "vec4 shade")
    .replace(/return ([^;]*);(\s*})\s*$/, `return vec4($1, ${w});$2`);

/** A shape of the colour `rgb`, matt, with a `glsl` (or none) and more lines. */
const shape = (
  kind: string,
  glsl: string | null,
  more: string[] = [],
  rgb = "0.9 0.9 0.9",
): string =>
  [
    `${kind} {`,
    ` color ${rgb}`,
    " roughness 1",
    ...more,
    ...(glsl === null ? [] : [` glsl "${glsl}"`]),
    "}",
    "",
  ].join("\n");
const SPHERE = [" size 1", " detail 64"];

/** To look at: a light over the shoulder, and some from everywhere. */
const LOOK = { light: [1, 2, 3] as Xyz, ambient: 0.4 };
const SIZE: [number, number] = [640, 480];
/** Three lights that all reach what faces +Z, for `normalsApart`. */
const LIGHTS: Xyz[] = [
  [0.5, 0.1, 0.86],
  [-0.4, 0.4, 0.82],
  [-0.1, -0.5, 0.86],
].map(([x, y, z]) => {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
});

// --- The run -------------------------------------------------------------

const browser = await puppeteer.launch({
  headless: true,
  ...(options.software
    ? { args: ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"] }
    : { channel: "chrome" as const }),
});
const tab = await browser.newPage();
tab.setDefaultTimeout(600_000);
await tab.setContent("<!doctype html><body></body>");
for (const content of pages) await tab.addScriptTag({ content });

// (Text: tsx would wrap a function in helpers the page lacks.)
const call = <T>(text: string): Promise<T> => tab.evaluate(text) as Promise<T>;
const text = JSON.stringify;
let graphics = "";
const shot = async (
  key: string,
  asked: Asked,
  from: "before" | "after" = "after",
): Promise<Drawn> => {
  const drawn = await call<Drawn>(
    `${from}.qa.shot(${text(key)}, ${text(asked)})`,
  );
  graphics = drawn.graphics;
  return drawn;
};
interface Diff {
  changed: number;
  max: number;
  mean: number;
  rms: number;
  alpha: number;
  outline: number;
}
const diff = (a: string, b: string) =>
  call<Diff>(`after.qa.diff(${text(a)}, ${text(b)})`);
const relief = (a: string, b: string, base: string, otherBase = base) =>
  call<{ correlation: number; sd: [number, number] }>(
    `after.qa.relief(${text(a)}, ${text(b)}, ${text(base)}, ${text(otherBase)})`,
  );
const save = async (key: string): Promise<void> =>
  writeFileSync(
    join(PICTURES, `${key}.png`),
    Buffer.from(await call<string>(`after.qa.png(${text(key)})`), "base64"),
  );
const f = (value: number, digits = 2): string => value.toFixed(digits);
const showDiff = (d: Diff): string =>
  `${d.changed} px differ, max ${d.max}, rms ${f(d.rms)} of 255`;

const rows: string[] = [];
let failed = 0;
/** One line of the report: `ok` null is a number to read, not a verdict. */
const say = (check: string, ok: boolean | null, measured: string): void => {
  if (ok === false) failed++;
  const mark = ok === null ? "info" : ok ? "PASS" : "**FAIL**";
  rows.push(`| ${check} | ${mark} | ${measured} |`);
  console.log(`${ok === false ? "✗" : ok ? "✓" : "·"} ${check}: ${measured}`);
};
const sections: [name: string, run: () => Promise<void>][] = [];
const section = (name: string, run: () => Promise<void>): void => {
  sections.push([name, run]);
};

/** A height beside what it should look like: the same shape without the
 *  function, shaded by `gradient`. Under one light to save, then under three
 *  for the angle between the two surfaces' normals. */
const againstGradient = async (
  name: string,
  script: (glsl: string | null) => string,
  glsl: string,
  gradient: string,
  view: Partial<Asked> & Pick<Asked, "from">,
  limits: { rms: number; mean: number } = { rms: 3, mean: 1 },
): Promise<Drawn> => {
  const asked = { size: SIZE, linear: true, ...view };
  let drawn: Drawn | undefined;
  for (const [at, light] of LIGHTS.entries()) {
    drawn = await shot(`${name}-height-${at}`, {
      ...asked,
      light,
      script: script(glsl),
    });
    await shot(`${name}-wanted-${at}`, {
      ...asked,
      light,
      script: script(null),
      gradient,
    });
  }
  await shot(`${name}-flat`, {
    ...asked,
    light: LIGHTS[0],
    script: script(null),
  });
  await save(`${name}-height-0`);
  await save(`${name}-wanted-0`);
  const keys = (which: string) =>
    LIGHTS.map((_, at) => `${name}-${which}-${at}`);
  const apart = await call<{
    pixels: number;
    mean: number;
    p99: number;
    max: number;
  }>(
    `after.qa.normalsApart(${text(keys("height"))}, ${text(keys("wanted"))}, ${text(LIGHTS)})`,
  );
  const d = await diff(`${name}-height-0`, `${name}-wanted-0`);
  const r = await relief(
    `${name}-height-0`,
    `${name}-wanted-0`,
    `${name}-flat`,
  );
  say(
    `${name}: as the gradient by hand`,
    d.rms < limits.rms &&
      apart.mean < limits.mean &&
      r.correlation > 0.95 &&
      r.sd[0] > 2,
    `normals ${f(apart.mean)}° apart (99% within ${f(apart.p99)}°, most ${f(apart.max)}°, ${apart.pixels} px); light rms ${f(d.rms)}, max ${d.max} of 255; relief ${f(r.sd[0])} drawn, ${f(r.sd[1])} wanted, correlation ${f(r.correlation, 3)}`,
  );
  if (!drawn) throw new Error("no light");
  return drawn;
};
const calls = (drawn: Drawn): string =>
  drawn.shade.map((one) => `${one.gives} shade × ${one.calls}`).join(", ") ||
  "no shade";
/** How much a picture changes from one frame to the next as the camera goes
 *  sideways, 0.3 of a pixel (at its target) a frame, over five frames: the
 *  mean of the four differences' rms, and the most one pixel changes. */
const shimmer = async (
  key: string,
  asked: Asked,
): Promise<{ rms: number; max: number }> => {
  const FRAMES = 5;
  const target = asked.target ?? [0, 0, 0];
  const distance = Math.hypot(...asked.from.map((v, at) => v - target[at]));
  const pixel =
    (2 * distance * Math.tan(((asked.fov ?? 30) * Math.PI) / 360)) /
    asked.size[1];
  let [rms, max] = [0, 0];
  for (let frame = 0; frame < FRAMES; frame++) {
    const by = frame * 0.3 * pixel;
    await shot(`${key}-${frame}`, {
      ...asked,
      from: [asked.from[0] + by, asked.from[1], asked.from[2]],
      target: [target[0] + by, target[1], target[2]],
    });
    if (frame === 0) continue;
    const d = await diff(`${key}-${frame - 1}`, `${key}-${frame}`);
    rms += d.rms / (FRAMES - 1);
    max = Math.max(max, d.max);
  }
  return { rms, max };
};
const showShimmer = (s: { rms: number; max: number }): string =>
  `rms ${f(s.rms)}, max ${s.max}`;
const cube =
  (more: string[] = []) =>
  (glsl: string | null) =>
    shape("cube", glsl, [" size 1", ...more]);
const sphere =
  (more: string[] = []) =>
  (glsl: string | null) =>
    shape("sphere", glsl, [...SPHERE, ...more]);
/** A cube's +Z face, 0.25 across the picture: a wave of SINE is 134 pixels. */
const NEAR = {
  from: [0.1, 0.05, 0.97] as Xyz,
  target: [0.1, 0.05, 0.5] as Xyz,
};

section("vec3 as before (10 functions)", async () => {
  for (const [at, [name, body]] of COLOURS.entries()) {
    const kind = at % 2 ? "cube" : "sphere";
    const script = (glsl: string) =>
      shape(
        kind,
        glsl,
        kind === "cube" ? [" size 1", " orientation 0.1 0.15 0.05"] : SPHERE,
        "0.8 0.5 0.3",
      );
    const view = { size: SIZE, from: [1.3, 1, 2.2] as Xyz, ...LOOK };
    const was = await shot(
      `vec3-${name}-before`,
      { ...view, script: script(colour(body)) },
      "before",
    );
    const is = await shot(`vec3-${name}-after`, {
      ...view,
      script: script(colour(body)),
    });
    await shot(`vec3-${name}-w0`, {
      ...view,
      script: script(withHeight(colour(body), "0.0")),
    });
    const constant = await shot(`vec3-${name}-w001`, {
      ...view,
      script: script(withHeight(colour(body), "0.01")),
    });
    for (const which of ["before", "after", "w0"])
      await save(`vec3-${name}-${which}`);
    const same = await diff(`vec3-${name}-before`, `vec3-${name}-after`);
    const program = was.shade[0]?.hash === is.shade[0]?.hash;
    say(
      `vec3 ${name} (${kind}): ${BEFORE} → now`,
      same.changed === 0 && same.alpha === 0 && program,
      `${showDiff(same)}; fragment text ${program ? "identical" : `changed (${was.shade[0]?.hash} → ${is.shade[0]?.hash})`}; ${calls(is)}`,
    );
    // The two heights give the same colour, and neither has a slope: one
    // picture, exactly. Against the vec3, a code value is another program's
    // rounding.
    const [zero, some, level] = [
      await diff(`vec3-${name}-after`, `vec3-${name}-w0`),
      await diff(`vec3-${name}-after`, `vec3-${name}-w001`),
      await diff(`vec3-${name}-w0`, `vec3-${name}-w001`),
    ];
    say(
      `vec3 ${name}: vec4 with w 0.0, and w 0.01, are flat (the vec3 within 1 of 255), and the same picture exactly`,
      zero.max <= 1 &&
        some.max <= 1 &&
        zero.alpha === 0 &&
        some.alpha === 0 &&
        level.changed === 0 &&
        level.alpha === 0 &&
        level.outline === 0,
      `w 0.0 against the vec3: ${showDiff(zero)}; w 0.01 against the vec3: ${showDiff(some)}; w 0.0 against w 0.01: ${showDiff(level)}, opacity differs by ${level.alpha}; ${calls(constant)}`,
    );
  }
});

section("the sine, against its gradient", async () => {
  const drawn = await againstGradient(
    "sine-near",
    cube(),
    SINE,
    SINE_GRADIENT,
    NEAR,
  );
  say(
    "sine: one evaluation (a height the normal is no part of)",
    drawn.shade[0]?.calls === 1,
    `${calls(drawn)}: \`${drawn.shade[0]?.lines.join(" ")}\``,
  );
  await againstGradient(
    "turned-stretched",
    cube([" size 1.6 0.7 0.4", " orientation 0.1 0.2 0.15"]),
    SINE,
    SINE_GRADIENT,
    { from: [0.15, 0.1, 0.75], target: [0.1, 0.05, 0.2], fov: 20 },
  );
  await againstGradient("round", sphere(), SINE, SINE_GRADIENT, {
    from: [0, 0, 1.1],
    fov: 20,
  });
  // From the middle of the sphere: every face is seen from behind.
  await againstGradient("back-faces", sphere(), SINE, SINE_GRADIENT, {
    from: [0, 0, 0],
    target: [0, 0, -1],
    fov: 20,
    doubleSided: true,
  });
});

section("which way it leans", async () => {
  const view = { size: SIZE, linear: true, ...NEAR };
  const [left, right]: Xyz[] = [
    [-0.6, 0, 0.8],
    [0.6, 0, 0.8],
  ];
  const down = SINE.replace("0.002", "-0.002");
  for (const [name, light, glsl] of [
    ["lit-right", right, SINE],
    ["lit-left", left, SINE],
    ["lit-right-down", right, down],
  ] as const)
    await shot(`lean-${name}`, { ...view, light, script: cube()(glsl) });
  await shot("lean-flat-right", {
    ...view,
    light: right,
    script: cube()(null),
  });
  await shot("lean-flat-left", { ...view, light: left, script: cube()(null) });
  await shot("lean-wanted-right", {
    ...view,
    light: right,
    script: cube()(null),
    gradient: SINE_GRADIENT,
  });
  await save("lean-lit-right");
  await save("lean-lit-left");
  // What each adds to its own flat picture, then one against the other.
  const wanted = await relief(
    "lean-lit-right",
    "lean-wanted-right",
    "lean-flat-right",
  );
  say(
    "lit from +X: the slopes that face +X are the light ones",
    wanted.correlation > 0.95,
    `correlation with the gradient by hand ${f(wanted.correlation, 3)}`,
  );
  const turned = await relief(
    "lean-lit-right",
    "lean-lit-left",
    "lean-flat-right",
    "lean-flat-left",
  );
  say(
    "the light on the other side: the light and dark slopes change places",
    turned.correlation < -0.9,
    `correlation ${f(turned.correlation, 3)}`,
  );
  const negative = await relief(
    "lean-lit-right",
    "lean-lit-right-down",
    "lean-flat-right",
  );
  say(
    "w is signed: -h is the opposite relief",
    negative.correlation < -0.9,
    `correlation ${f(negative.correlation, 3)}`,
  );
});

section("not an opacity, nothing moved", async () => {
  const view = { size: SIZE, from: [0, 0, 2.4] as Xyz, ...LOOK };
  const big = withHeight(colour("return base;"), "0.4 * sin(9.0 * p.x) - 0.3");
  for (const [name, more] of [
    ["opaque", []],
    ["half", [" opacity 0.5"]],
  ] as const) {
    await shot(`alpha-${name}-height`, {
      ...view,
      script: sphere([...more])(big),
    });
    await shot(`alpha-${name}-plain`, {
      ...view,
      script: sphere([...more])(null),
    });
    await save(`alpha-${name}-height`);
    const d = await diff(`alpha-${name}-height`, `alpha-${name}-plain`);
    say(
      `${name} sphere, w from -0.7 to 0.1: its opacity and outline are the plain sphere's`,
      d.alpha === 0 && d.outline === 0 && d.max > 20,
      `opacity differs by ${d.alpha} of 255, ${d.outline} px of outline differ; the shading does change (max ${d.max})`,
    );
  }
});

section("clearcoat", async () => {
  const coated = sphere([
    " finish {",
    "  clearcoat 0.8",
    "  coatRoughness 0.12",
    " }",
  ]);
  const view = {
    size: SIZE,
    from: [0, 0, 1.1] as Xyz,
    fov: 20,
    light: LIGHTS[0],
  };
  const drawn = await shot("coat-height", { ...view, script: coated(SINE) });
  await shot("coat-wanted-under", {
    ...view,
    script: coated(null),
    gradient: SINE_GRADIENT,
  });
  await shot("coat-wanted-both", {
    ...view,
    script: coated(null),
    gradient: SINE_GRADIENT,
    coat: true,
  });
  await shot("coat-flat", { ...view, script: coated(null) });
  for (const key of ["coat-height", "coat-wanted-under", "coat-wanted-both"])
    await save(key);
  const [under, both, flat] = [
    await diff("coat-height", "coat-wanted-under"),
    await diff("coat-height", "coat-wanted-both"),
    await diff("coat-height", "coat-flat"),
  ];
  // The height is of what is under the coat: the coat itself stays smooth.
  say(
    "a clearcoat over the height: a smooth coat over the relief, not a coat that follows it",
    under.rms < 3 && under.rms < both.rms && flat.max > 20,
    `rms ${f(under.rms)} from a smooth coat over the relief, ${f(both.rms)} from a coat that follows it; from no relief rms ${f(flat.rms)}, max ${flat.max}; ${calls(drawn)}`,
  );
});

section("a height the normal is part of", async () => {
  for (const [name, glsl] of [
    ["straight", BY_NORMAL],
    ["through-a-local", BY_NORMAL_LOCAL],
  ] as const) {
    const drawn = await againstGradient(
      `by-normal-${name}`,
      sphere(),
      glsl,
      BY_NORMAL_GRADIENT,
      { from: [0, 0.3, 1.1], fov: 20 },
    );
    say(
      `${name}: asked again at two more points (n and base held)`,
      drawn.shade[0]?.calls === 3,
      `${calls(drawn)}: \`${drawn.shade[0]?.lines.join(" ")}\``,
    );
  }
});

section("near and far (aliasing)", async () => {
  // The cube's face from further and further: pixels to a wave of the sine.
  const rowsOf: string[] = [];
  let worst = 0;
  for (const distance of [0.47, 2, 8, 24, 60]) {
    const name = `far-${distance}`;
    const view = {
      size: SIZE,
      linear: true,
      light: LIGHTS[0],
      from: [0.3, 0.2, 0.5 + distance] as Xyz,
      target: [0, 0, 0.5] as Xyz,
    };
    await shot(`${name}-height`, { ...view, script: cube()(SINE) });
    await shot(`${name}-wanted`, {
      ...view,
      script: cube()(null),
      gradient: SINE_GRADIENT,
      supersample: 4,
    });
    await shot(`${name}-flat`, {
      ...view,
      script: cube()(null),
      supersample: 4,
    });
    await save(`${name}-height`);
    await save(`${name}-wanted`);
    const d = await diff(`${name}-height`, `${name}-wanted`);
    const r = await relief(`${name}-height`, `${name}-wanted`, `${name}-flat`);
    const wave =
      ((Math.PI / 60) * (SIZE[1] / 2)) / (distance * Math.tan(Math.PI / 12));
    // Far away, the relief is to fade and not to sparkle: no more of it than
    // sixteen samples a pixel of the surface itself show, and a little.
    if (wave < 4) worst = Math.max(worst, r.sd[0] - r.sd[1]);
    rowsOf.push(
      `${f(wave, 1)} px a wave: rms ${f(d.rms)}, max ${d.max}, relief ${f(r.sd[0])} drawn / ${f(r.sd[1])} wanted`,
    );
  }
  say(
    "the sine from 0.47 to 60 away, against 16 samples a pixel of its gradient",
    worst < 4,
    rowsOf.join("; "),
  );
  // In time: the same face as the camera slides. What the edges of the cube
  // alone change is the flat one's number.
  for (const distance of [24, 60]) {
    const view = {
      size: SIZE,
      linear: true,
      light: LIGHTS[0],
      from: [0.3, 0.2, 0.5 + distance] as Xyz,
      target: [0, 0, 0.5] as Xyz,
    };
    const [height, flat, wanted] = [
      await shimmer(`slide-${distance}-height`, {
        ...view,
        script: cube()(SINE),
      }),
      await shimmer(`slide-${distance}-flat`, {
        ...view,
        script: cube()(null),
      }),
      await shimmer(`slide-${distance}-wanted`, {
        ...view,
        script: cube()(null),
        gradient: SINE_GRADIENT,
        supersample: 4,
      }),
    ];
    say(
      `the sine from ${distance} away, the camera 0.3 px sideways a frame (5 frames)`,
      null,
      `frame to frame, of 255: the height ${showShimmer(height)}; no relief ${showShimmer(flat)}; its gradient at 16 samples a pixel ${showShimmer(wanted)}`,
    );
  }
});

/** The user's leather as a colour alone, and with a height the normal is in. */
const asColour = (source: string) =>
  source
    .replace("vec4 shade", "vec3 shade")
    .replace("return vec4(dye,height);", "return dye;");
const byNormal = (source: string) =>
  source
    .replace("float height = ", "float height = (0.9+0.1*n.y)*")
    .replace("(0.9+0.1*n.y)*-", "-(0.9+0.1*n.y)*");

section("the full grain leather", async () => {
  if (full === null) return say(FULL, null, "not in the README: skipped");
  for (const [name, from] of [
    ["near", [0.25, 0.2, 0.75]],
    ["whole", [0.8, 0.6, 2.2]],
    ["far", [3, 2, 9]],
  ] as const) {
    const view = { size: SIZE, from: [...from] as Xyz, ...LOOK };
    const drawn = await shot(`leather-${name}`, { ...view, script: full });
    await shot(`leather-${name}-colour`, { ...view, script: asColour(full) });
    await shot(`leather-${name}-w0`, {
      ...view,
      script: full.replace("vec4(dye,height)", "vec4(dye,0.0)"),
    });
    await save(`leather-${name}`);
    await save(`leather-${name}-colour`);
    const [flat, raised] = [
      await diff(`leather-${name}-colour`, `leather-${name}-w0`),
      await diff(`leather-${name}`, `leather-${name}-colour`),
    ];
    say(
      `leather, ${name}: its colour is the vec3's, its height one evaluation`,
      flat.max <= 1 &&
        raised.alpha === 0 &&
        raised.outline === 0 &&
        drawn.shade[0]?.calls === 1 &&
        (name === "far" || raised.max > 10),
      `colour as vec3 against w 0.0: ${showDiff(flat)}; the height adds ${showDiff(raised)}; ${calls(drawn)}`,
    );
  }
  // As a part somebody published, pinned: the same picture.
  const block = full.slice(full.indexOf("shader"), full.indexOf("sphere {"));
  const ref = "someone/full-grain-leather@1.0";
  const linked = linkParts(
    `import "${ref}" as Hide\nsphere {\n size 1\n detail 64\n material Hide\n}\n`,
    new Map([[ref, block]]),
  );
  const view = { size: SIZE, from: [0.8, 0.6, 2.2] as Xyz, ...LOOK };
  await shot("leather-imported", { ...view, script: linked });
  const d = await diff("leather-imported", "leather-whole");
  say(`leather imported as \`${ref}\``, d.changed === 0, showDiff(d));
  // In time, far away: against its colour alone, which has the same edges.
  const far = { size: SIZE, from: [3, 2, 9] as Xyz, ...LOOK };
  const [height, plain] = [
    await shimmer("leather-slide", { ...far, script: full }),
    await shimmer("leather-slide-colour", { ...far, script: asColour(full) }),
  ];
  say(
    "leather, far, the camera 0.3 px sideways a frame (5 frames)",
    null,
    `frame to frame, of 255: with its height ${showShimmer(height)}; its colour alone ${showShimmer(plain)}`,
  );
});

section("cost at 1920 × 1080 (every pixel the surface)", async () => {
  const sizes = {
    size: [1920, 1080] as [number, number],
    frames: 60,
    light: LIGHTS[0],
    ambient: 0.4,
  };
  const leather = (source: string) =>
    source.replace(
      /sphere \{[^]*$/,
      "cube {\n size 1\n material FullGrainLeather\n}\n",
    );
  const kinds: [string, string | null, string][] = [
    [
      "sine: vec3",
      cube()(
        colour("float h = 0.002 * sin(120.0 * p.x); return base + vec3(h);"),
      ),
      "after",
    ],
    [
      `sine: vec3 (${BEFORE})`,
      cube()(
        colour("float h = 0.002 * sin(120.0 * p.x); return base + vec3(h);"),
      ),
      "before",
    ],
    ["sine: vec4, fast", cube()(SINE), "after"],
    ["sine: vec4, by the normal", cube()(BY_NORMAL), "after"],
    ["leather: vec3", full && leather(asColour(full)), "after"],
    [`leather: vec3 (${BEFORE})`, full && leather(asColour(full)), "before"],
    ["leather: vec4, fast", full && leather(full), "after"],
    ["leather: vec4, by the normal", full && leather(byNormal(full)), "after"],
  ];
  // Five rounds of every kind in turn (a card changes its speed as it
  // works): the middle round's median frame, and the least and the most.
  const view = { ...sizes, ...NEAR, fov: 40 };
  const rounds = new Map<string, Drawn[]>();
  for (let round = -1; round < 5; round++)
    for (const [name, script, from] of kinds) {
      if (script === null) continue;
      const drawn = await shot("cost", { ...view, script }, from as "after");
      // (The first compiles and warms.)
      if (round >= 0) rounds.set(name, [...(rounds.get(name) ?? []), drawn]);
    }
  for (const [name, drawn] of rounds) {
    const span = (of: (one: Drawn) => number | null): string => {
      const all = drawn.map((one) => of(one) ?? NaN).sort((x, y) => x - y);
      return `${f(all[2], 3)} ms a frame (${f(all[0], 3)} to ${f(all[4], 3)})`;
    };
    say(
      name,
      null,
      `${drawn[0].gpuMs === null ? "no EXT_disjoint_timer_query_webgl2" : `GPU ${span((one) => one.gpuMs)}, by timer query`}; wall clock ${span((one) => one.wallMs)}, a draw and a read of one pixel, not the GPU's time alone; ${calls(drawn[0])}`,
    );
  }
});

const report: string[] = [];
try {
  for (const [name, run] of sections) {
    if (!name.includes(options.only)) continue;
    rows.length = 0;
    try {
      await run();
    } catch (error) {
      say(
        name,
        false,
        `threw: ${String(error instanceof Error ? error.message : error).split("\n")[0]}`,
      );
    }
    report.push(
      `## ${name}\n\n| Check | | Measured |\n| --- | --- | --- |\n${rows.join("\n")}\n`,
    );
  }
  writeFileSync(
    REPORT,
    `# glsl height (\`vec4 shade\`, w): a real WebGL\n\n${new Date().toISOString()}; ${await browser.version()}, ${graphics}${options.software ? " (--software)" : ""}. "Before" is git ${BEFORE}; "now" the working tree. The leather: ${FULL}. Pictures: \`${PICTURES}/\`. ${failed} check(s) failed.\n\n${report.join("\n")}`,
  );
  console.log(`\n${REPORT}: ${failed} failed`);
} finally {
  await browser.close();
}
process.exit(failed > 0 ? 1 : 0);
