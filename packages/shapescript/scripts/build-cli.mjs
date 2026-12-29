import { createRequire } from "node:module";
import { dawnPlugins } from "./experimental/dawn-plugin.mjs";
// Writes dist/mulmo3d.mjs: the `mulmo3d` command (src/cli/main.ts) as one ESM
// file for Node 22 or later, with the engine, three and the synthesizer
// inside it, so `check` and `audio` run with nothing installed beside it.
//
// The page `render` and `movie` draw in (src/cli/page.ts) is bundled first,
// as one browser script, and handed to the command as the string
// `__MULMO_PAGE__` (src/cli/frames.ts). `puppeteer` stays outside: it is
// imported when a frame is first asked for, from wherever it is installed.
//
// The file is handed out alone, so what it owes travels in it: the comments
// its packages mark as legal stay where they are, and the licence of every
// package the two bundles took a file from is written under the first line.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { build } from "esbuild";

const root = join(import.meta.dirname, "..");
const repo = resolve(root, "..", "..");

// The ESM builds first: a package with a UMD `main` beside its `module`
// (three-bvh-csg) would otherwise bring a second copy of three with it.
const shared = {
  absWorkingDir: root,
  bundle: true,
  minify: true,
  write: false,
  metafile: true,
  legalComments: "inline",
  mainFields: ["module", "main"],
  // Loaded only for `csgEngine: "manifold"` and the printable STL export,
  // which the command does not use: its WebAssembly is not one file with it.
  external: ["puppeteer", "manifold-3d"],
  logLevel: "warning",
};

const page = await build({
  ...shared,
  entryPoints: ["src/cli/page.ts"],
  format: "iife",
  platform: "browser",
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
});
const [script] = page.outputFiles;
if (!script) throw new Error("the page was not bundled");

const slice = await build({
  ...shared,
  entryPoints: ["src/cli/volumeSlicePage.ts"],
  format: "iife",
  platform: "browser",
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
});
const sliceScript = slice.outputFiles[0];
if (!sliceScript) throw new Error("the slice page was not bundled");

const isLicence = (name) => /^(licen[cs]e|copying|notice)/i.test(name);
const licencesIn = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((each) => each.isFile() && isLicence(each.name))
    .map((each) => join(dir, each.name));

const command = await build({
  ...shared,
  entryPoints: ["src/cli/main.ts"],
  format: "esm",
  platform: "node",
  target: "node22",
  define: {
    __MULMO_PAGE__: JSON.stringify(notices([page]) + "\n" + script.text),
    __SLICE_PAGE__: JSON.stringify(notices([slice]) + "\n" + sliceScript.text),
  },
});
const [code] = command.outputFiles;
if (!code) throw new Error("the command was not bundled");

/** The package a bundled file belongs to, with the licence files between the
 *  file and the package's own directory (a font's, a sample's). */
function ownerOf(file) {
  const licences = [];
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    licences.push(...licencesIn(dir));
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      const { name, version, license } = JSON.parse(
        readFileSync(manifest, "utf8"),
      );
      if (name && version) return { dir, name, version, license, licences };
    }
    if (dir === repo || dir === dirname(dir))
      throw new Error(`no package found for ${relative(repo, file)}`);
  }
}

/** Every package in the two bundles, by name and version. */
function bundledPackages(builds) {
  const packages = new Map();
  const inputs = new Set(
    builds.flatMap((each) => Object.keys(each.metafile.inputs)),
  );
  for (const input of inputs) {
    const file = resolve(root, input);
    if (!existsSync(file)) continue; // not a file: one esbuild made up
    const owner = ownerOf(file);
    // A package of this repository has the repository's licence.
    const ours = !relative(repo, owner.dir).split(sep).includes("node_modules");
    const key = `${owner.name}@${owner.version}`;
    const known = packages.get(key) ?? { ...owner, files: new Set() };
    for (const each of owner.licences) known.files.add(each);
    if (ours) known.files.add(join(repo, "LICENSE"));
    packages.set(key, known);
  }
  return [...packages.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function notices(builds = [page, command, slice]) {
  const parts = bundledPackages(builds).map((each) => {
    // A package published without the file (gui-chat-protocol) is named
    // with the licence it declares; one that declares none stops the build.
    if (!each.files.size && !each.license)
      throw new Error(`${each.name} has no licence to carry`);
    const texts = [...each.files].sort().map((file) => {
      const from = relative(each.dir, file);
      const named = from.startsWith("..") ? relative(repo, file) : from;
      return `-- ${named.split(sep).join("/")}\n\n${readFileSync(file, "utf8").trim()}`;
    });
    if (!texts.length)
      texts.push("-- no licence file in the package: as its package.json says");
    const declared =
      typeof each.license === "string" ? ` (${each.license})` : "";
    return `==== ${each.name} ${each.version}${declared}\n\n${texts.join("\n\n")}`;
  });
  const text = [
    "mulmo3d: one file, with these packages inside it, each under its own licence.",
    ...parts,
  ].join("\n\n");
  return `/*!\n${text.replaceAll("*/", "* /")}\n*/`;
}

const text = `#!/usr/bin/env node\n${notices()}\n${code.text}`;
// Nothing of the machine it was built on goes out with it.
if (text.includes(repo))
  throw new Error("the bundle names a path of this machine");
mkdirSync(join(root, "dist"), { recursive: true });
const outfile = join(root, "dist", "mulmo3d.mjs");
writeFileSync(outfile, text);
chmodSync(outfile, 0o755);

// Keep the optional WebGPU engine out of the single-file WebGL CLI.
const gpu = await build({
  ...shared,
  entryPoints: ["scripts/experimental/webgpu-cli.mjs"],
  format: "esm",
  platform: "node",
  target: "node22",
  external: [...shared.external, "webgpu"],
  plugins: await dawnPlugins(root, createRequire(import.meta.url), true),
  define: {
    "process.env.SKY_PORT": '"1"',
    "process.env.SEA_PORT": '"1"',
    "process.env.PARTICLE_PORT": '"1"',
  },
});
const sidecar = notices([gpu]) + "\n" + gpu.outputFiles[0].text;
if (sidecar.includes(repo)) throw Error("WebGPU bundle contains local paths");
writeFileSync(join(root, "dist", "mulmo3d-webgpu.mjs"), sidecar);
