// Experiment: Mulmo3D scenes drawn by three's WebGPURenderer on Dawn in plain
// Node, with no browser. Nothing in `src/` imports this and it is not built,
// tested or published.
//
//   node scripts/experimental/dawn.mjs <deps> <out> <scene.shape>...
//
// <deps> is a directory with `webgpu` (Dawn for Node) and `pngjs` installed
// in it, outside this repository. <out> takes, for each scene, `<name>.png`
// (time 0) and `<name>-1.png` (1 second), with `dawn.log`, `dawn.json` and
// the bundled stage. DAWN_FLAGS (comma separated: `backend=vulkan`,
// `adapter=…`) is handed to Dawn as it is. EXTRA_TIME=8 (a positive integer)
// adds `<name>-8.png`, drawn after the timed frames and not timed itself.
// SKY_PORT=1 draws the engine's sky by `sky-port.mjs`, and PARTICLE_PORT=1 its
// glow and trail particles by `particle-port.mjs`: each is off without it.
// With PARTICLE_WGSL=1 the WGSL of a scene's first ported block is written
// too, as `<name>-particles.wgsl`.
//
// The scene is built and posed by the engine's own code (`dawn-stage.mjs`);
// only the renderer differs from `mulmo3d render`. There is no WebGL here to
// fall back to.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { arch, cpus, platform, release } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const WIDTH = 640;
const HEIGHT = 360;
/** The warm frames: 0.1 s to 1 s. The last one is the second picture. */
const WARM = Array.from({ length: 10 }, (_, index) => (index + 1) / 10);

const EXTRA_TIME = process.env.EXTRA_TIME || undefined;
if (
  EXTRA_TIME !== undefined &&
  (EXTRA_TIME === "1" || !/^[1-9]\d*$/.test(EXTRA_TIME))
) {
  console.error(
    `EXTRA_TIME must be a positive integer other than 1 (got "${EXTRA_TIME}")`,
  );
  process.exit(2);
}

const [depsArg, outArg, ...files] = process.argv.slice(2);
if (!depsArg || !outArg || !files.length) {
  console.error("usage: node dawn.mjs <deps> <out> <scene.shape>...");
  process.exit(2);
}
const deps = resolve(depsArg);
const out = resolve(outArg);
mkdirSync(out, { recursive: true });

const lines = [];
const log = (text = "") => {
  lines.push(text);
  console.log(text);
};
const ms = (value) => `${value.toFixed(1)} ms`;
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[half]
    : (sorted[half - 1] + sorted[half]) / 2;
};
const messageOf = (error) =>
  error instanceof Error ? error.message : String(error);

// What three and Dawn say while drawing is part of the answer: kept, once
// each, and listed with the scene it was said for.
let said = new Map();
for (const level of ["warn", "error"]) {
  const real = console[level].bind(console);
  console[level] = (...parts) => {
    const text = parts.map((part) => messageOf(part)).join(" ");
    const key = `${level}: ${text.split("\n")[0].slice(0, 300)}`;
    if (!said.has(key)) real(...parts);
    said.set(key, (said.get(key) ?? 0) + 1);
  };
}
const takeSaid = () => {
  const taken = [...said].map(([text, times]) =>
    times > 1 ? `${text} (x${times})` : text,
  );
  said = new Map();
  return taken;
};

// The stage, bundled: the engine's TypeScript with every `three` the WebGPU
// build.
const root = resolve(import.meta.dirname, "..", "..");
const fromPackage = createRequire(join(root, "package.json"));
const fromDeps = createRequire(join(deps, "package.json"));
const { build } = await import(pathToFileURL(fromPackage.resolve("esbuild")));
// `three/webgpu` first, and from the WebGL build only the names it has not
// (ShaderChunk, UniformsLib, WebGLRenderer…): the two share `three.core.js`,
// so there is one Mesh and one Material whichever the engine reaches.
const builds = dirname(fromPackage.resolve("three"));
const classic = join(builds, "three.module.js");
const webgpu = join(builds, "three.webgpu.js");
const inWebGPU = await import(pathToFileURL(webgpu));
const onlyClassic = Object.keys(await import(pathToFileURL(classic))).filter(
  (name) =>
    name !== "default" && name !== "WebGLRenderer" && !(name in inWebGPU),
);
const three =
  `export * from ${JSON.stringify(webgpu)};\n` +
  (process.env.SKY_PORT === "1"
    ? 'export { SkyPMREM as PMREMGenerator } from "./scripts/experimental/sky-port.mjs";\n'
    : "") +
  // What the engine asks of "the WebGL renderer" (`display/localReflections`)
  // it asks of this one.
  `export { WebGPURenderer as WebGLRenderer } from ${JSON.stringify(webgpu)};\n` +
  `export { ${onlyClassic.join(", ")} } from ${JSON.stringify(classic)};\n`;
let at = Date.now();
const bundle = join(out, "dawn-stage.bundle.mjs");
await build({
  absWorkingDir: root,
  entryPoints: [join(import.meta.dirname, "dawn-stage.mjs")],
  outfile: bundle,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  mainFields: ["module", "main"],
  external: ["manifold-3d"],
  logLevel: "warning",
  plugins: [
    {
      name: "three-is-three-webgpu",
      setup(setup) {
        // Preserve the parsed particle expression tree only in the lab bundle.
        setup.onLoad(
          { filter: /[\\/]shapescript[\\/]glow\.ts$/ },
          ({ path }) => {
            const src = readFileSync(path, "utf8");
            const line = "const mesh = new THREE.Points(geometry, material);";
            if (src.split(line).length !== 2)
              throw Error("Update the particle draft hook for glow.ts");
            return {
              loader: "ts",
              contents:
                src.replace(line, line + " drafts.set(mesh, d);") +
                "\nconst drafts=new WeakMap(); export const glowDraftOf=(mesh)=>drafts.get(mesh);",
            };
          },
        );
        setup.onResolve({ filter: /^three$/ }, () => ({
          path: "three",
          namespace: "dawn",
        }));
        setup.onLoad({ filter: /^three$/, namespace: "dawn" }, () => ({
          contents: three,
          resolveDir: root,
        }));
      },
    },
  ],
});
const bundled = Date.now() - at;
const stage = await import(`${pathToFileURL(bundle).href}?${Date.now()}`);

const { create, globals } = await import(
  pathToFileURL(fromDeps.resolve("webgpu"))
);
const { PNG } = fromDeps("pngjs");
Object.assign(globalThis, globals);
const flags = (process.env.DAWN_FLAGS ?? "").split(",").filter(Boolean);
const gpu = create(flags);

log(`# three r${stage.REVISION} WebGPURenderer on Dawn, no browser`);
log(
  `node ${process.version}, ${platform()} ${release()} ${arch()}, ${cpus()[0]?.model ?? "?"}`,
);
log(
  `webgpu ${fromDeps("webgpu/package.json").version}${flags.length ? `, flags ${flags.join(",")}` : ""}; bundle ${ms(bundled)} (esbuild, once)`,
);

/** An adapter gives one device: each scene asks for its own. */
const findAdapter = async () =>
  (await gpu.requestAdapter({ powerPreference: "high-performance" })) ??
  // Dawn's software adapter, where there is one: WebGPU still.
  (await gpu.requestAdapter({ forceFallbackAdapter: true }));
/** Every feature the adapter has, as three asks; none where that fails. */
const deviceOf = async (adapter) => {
  try {
    return await adapter.requestDevice({
      requiredFeatures: [...adapter.features],
    });
  } catch (error) {
    log(
      `device with every feature refused (${messageOf(error)}): asking for none`,
    );
    return (await findAdapter()).requestDevice();
  }
};
const probe = await findAdapter();
if (!probe) {
  log(
    "no WebGPU adapter: Dawn found no GPU or driver it can use. Nothing drawn.",
  );
  writeFileSync(join(out, "dawn.log"), `${lines.join("\n")}\n`);
  process.exit(1);
}
const { vendor, architecture, device: card, description } = probe.info;
log(
  `adapter: ${[vendor, architecture, card, description].filter(Boolean).join(" | ")}` +
    `${probe.info.isFallbackAdapter ? " (FALLBACK: software)" : ""}`,
);
log(
  `${WIDTH}x${HEIGHT}; build = parse + astToThreeJS; init = adapter + device + renderer + lights, ` +
    "camera and playback; a frame = pose + draw + read back as rgba8 over the paper (PNG encoding " +
    "not timed); warm = 10 frames in a row, 0.1 s to 1 s. A later scene's first frame may find " +
    "shaders the driver compiled for an earlier one.",
);

const results = [];
for (const file of files) {
  const name = basename(file).replace(/\.shape$/, "");
  const result = { name, file };
  results.push(result);
  log();
  log(`## ${name}`);
  let device;
  let opened;
  try {
    const script = readFileSync(file, "utf8");
    at = performance.now();
    const built = stage.buildModel(script);
    result.build = performance.now() - at;

    at = performance.now();
    device = await deviceOf(await findAdapter());
    opened = await stage.openStage({
      built,
      width: WIDTH,
      height: HEIGHT,
      device,
    });
    result.init = performance.now() - at;

    const save = (pixels, suffix) => {
      const png = new PNG({ width: WIDTH, height: HEIGHT });
      png.data = Buffer.from(
        pixels.buffer,
        pixels.byteOffset,
        WIDTH * HEIGHT * 4,
      );
      const to = join(out, `${name}${suffix}.png`);
      writeFileSync(to, PNG.sync.write(png));
      return to;
    };
    at = performance.now();
    const first = await opened.frame(0);
    result.first = performance.now() - at;
    result.pictures = [save(first.pixels, "")];

    result.warm = [];
    const parts = [];
    for (const time of WARM) {
      at = performance.now();
      parts.push(await opened.frame(time));
      result.warm.push(performance.now() - at);
    }
    result.pictures.push(save(parts.at(-1).pixels, "-1"));
    if (EXTRA_TIME !== undefined) {
      const extra = await opened.frame(Number(EXTRA_TIME));
      result.pictures.push(save(extra.pixels, `-${EXTRA_TIME}`));
    }
    result.median = median(result.warm);
    for (const part of ["pose", "draw", "read"])
      result[part] = median(parts.map((each) => each[part]));
    result.took = opened.took;
    result.duration = opened.duration;
    result.shadows = opened.shadows();
    result.gaps = opened.gaps();
    result.particles = opened.particles;
    result.engine = built.warnings;

    log(
      `build ${ms(result.build)} | init ${ms(result.init)} (renderer ${ms(opened.took.renderer)}, ` +
        `lights and their maps ${ms(opened.took.lights)}) | first frame ${ms(result.first)} | ` +
        `warm median ${ms(result.median)} (min ${ms(Math.min(...result.warm))}, max ${ms(Math.max(...result.warm))}; ` +
        `pose ${ms(result.pose)}, draw ${ms(result.draw)}, read back ${ms(result.read)})`,
    );
    log(
      `motion ${result.duration.toFixed(2)} s, MSAA x${opened.samples}, tone mapping ${opened.toneMapping()}, ` +
        `shadows ${result.shadows.enabled ? `on (${result.shadows.lights} casting)` : "off (no light casts one)"}`,
    );
    if (result.particles && process.env.PARTICLE_WGSL === "1") {
      const shader = await opened.particleShader();
      if (shader)
        writeFileSync(
          join(out, `${name}-particles.wgsl`),
          `// vertex\n${shader.vertexShader}\n// fragment\n${shader.fragmentShader}\n`,
        );
    }
    if (result.particles)
      log(
        `particle port: ${result.particles.blocks} glow or trail block(s), ${result.particles.particles} particles as instanced quads`,
      );
  } catch (error) {
    result.error =
      error instanceof Error ? (error.stack ?? error.message) : String(error);
    log(`FAILED: ${result.error}`);
  }
  try {
    opened?.dispose();
  } catch (error) {
    log(`dispose: ${messageOf(error)}`);
  }
  // Errors Dawn has still to hand over arrive with the queue's next turn.
  await device?.queue.onSubmittedWorkDone().catch(() => {});
  device?.destroy();
  result.said = takeSaid();
  for (const gap of result.gaps ?? []) log(`gap: ${gap}`);
  for (const text of result.said) log(`said: ${text}`);
  for (const text of result.engine ?? []) log(`engine: ${text}`);
}

log();
log("## summary (ms)");
log("scene | build | init | first | warm median | gaps | said");
for (const each of results)
  log(
    each.error
      ? `${each.name} | FAILED: ${each.error.split("\n")[0]}`
      : `${each.name} | ${each.build.toFixed(0)} | ${each.init.toFixed(0)} | ${each.first.toFixed(0)} | ${each.median.toFixed(1)} | ${each.gaps.length} | ${each.said.length}`,
  );
writeFileSync(join(out, "dawn.log"), `${lines.join("\n")}\n`);
writeFileSync(join(out, "dawn.json"), `${JSON.stringify(results, null, 2)}\n`);
// Dawn's threads would keep the process: everything is written.
process.exit(results.some((each) => each.error) ? 1 : 0);
