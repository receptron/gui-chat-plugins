// Writes the directory a deployment serves the Mulmo3D CLI from: the engine's
// built CLI, its skill, and a manifest of their lengths and digests (read by
// src/cli.ts `assetsCli`). The files are copied, never bundled: a server's
// script holds none of them.
//
//   node scripts/cli-kit.mjs <out directory>
//
// Run after the engine's build (its dist/mulmo3d.mjs). What it writes is
// generated: not committed.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ENGINE = join(import.meta.dirname, "../../shapescript");

/** The kit's files, by the name each is served under. */
const sourcesOf = (engine, webgpu) => ({
  ...(webgpu
    ? { "mulmo3d-webgpu.mjs": join(engine, "dist/mulmo3d-webgpu.mjs") }
    : {}),
  "mulmo3d.mjs": join(engine, "dist/mulmo3d.mjs"),
  "SKILL.md": join(engine, "skills/mulmo3d/SKILL.md"),
});

/** Writes the kit into `out` and returns its manifest. */
export function writeCliKit(out, engine = ENGINE, webgpu = false) {
  const { version } = JSON.parse(
    readFileSync(join(engine, "package.json"), "utf8"),
  );
  mkdirSync(out, { recursive: true });
  const files = Object.entries(sourcesOf(engine, webgpu)).map(
    ([name, path]) => {
      let bytes;
      try {
        bytes = readFileSync(path);
      } catch {
        throw new Error(`cli-kit: ${path} is missing (build the engine first)`);
      }
      if (!bytes.length) throw new Error(`cli-kit: ${path} is empty`);
      writeFileSync(join(out, name), bytes);
      return {
        name,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      };
    },
  );
  const manifest = { version, files };
  writeFileSync(
    join(out, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return manifest;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const out = process.argv[2];
  if (!out) {
    console.error("usage: node scripts/cli-kit.mjs <out directory>");
    process.exit(1);
  }
  const manifest = writeCliKit(
    resolve(out),
    ENGINE,
    process.argv.includes("--webgpu"),
  );
  for (const file of manifest.files)
    console.log(`${file.name}  ${file.bytes} bytes  sha256 ${file.sha256}`);
}
