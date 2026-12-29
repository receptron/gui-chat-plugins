// Write a single file with no imports so the demo also works from disk.
import { readFileSync } from "node:fs";
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const html = read(
  process.argv.includes("--plume") ? "plume.html" : "index.html",
);
const combined = html.replace(
  /import\s*\{[^}]+\}\s*from\s*"\.\/fluid.mjs";/,
  () => read("fluid.mjs"),
);
if (combined === html) throw Error("Missing module import");
process.stdout.write(combined);
