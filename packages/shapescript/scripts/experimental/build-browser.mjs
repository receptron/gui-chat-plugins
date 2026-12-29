// Build an opt-in, immutable module for a test View, outside its inline budget.
import { build } from "esbuild";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dawnPlugins } from "./dawn-plugin.mjs";
const root = resolve(import.meta.dirname, "../..");
if (!process.argv[2]) throw Error("Supply a static asset directory");
const out = await build({
  absWorkingDir: root,
  entryPoints: ["scripts/experimental/browser-stage.mjs"],
  bundle: true,
  minify: true,
  write: false,
  platform: "browser",
  format: "esm",
  target: "es2022",
  external: ["manifold-3d"],
  mainFields: ["module", "main"],
  legalComments: "inline",
  plugins: await dawnPlugins(root, createRequire(import.meta.url), true),
  define: Object.fromEntries([
    [
      "process.env.RIPPLE_PORT",
      JSON.stringify(process.env.RIPPLE_PORT === "1" ? "1" : "0"),
    ],
    ...["SKY", "SEA", "PARTICLE"].map((key) => [
      "process.env." + key + "_PORT",
      '"1"',
    ]),
  ]),
});
const data = out.outputFiles[0].contents;
const name =
  "view-" +
  createHash("sha256").update(data).digest("hex").slice(0, 16) +
  ".mjs";
mkdirSync(process.argv[2], { recursive: true });
writeFileSync(resolve(process.argv[2], name), data);
console.log(name);
