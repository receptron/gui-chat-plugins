// Writes the movie editor as ONE html file that opens from disk (file://) with
// no server and no network: editor/dist (`yarn editor:build`) with its script
// and the chunks it loads later bundled into one inline module, under a
// content security policy that lets the page fetch nothing and run no script
// but that one. `--watch` adds the NOVA / 01 example as data (EDITOR-EXPORT.md).
//
//   node scripts/export-editor.mjs [--watch] [--force] [-o <file.html>]
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const here = join(import.meta.dirname, "..");
const WATCH = join(here, "../shapescript/examples/movie/watch");
const EXAMPLE_ID = "example"; // editor/example.ts

/** The built script and every chunk it imports, as one module. manifold (the
 *  other CSG engine and the printable STL, neither of which the editor asks
 *  for) is left out: its WebAssembly is a file of its own, and would be code
 *  kept as base64.
 *
 * @param {string} entry the path of editor/dist's script
 * @returns {Promise<string>}
 */
export async function bundleScript(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    platform: "browser",
    minifyWhitespace: true,
    charset: "utf8",
    legalComments: "inline",
    logLevel: "silent",
    plugins: [
      {
        name: "no-manifold",
        setup(esbuild) {
          esbuild.onLoad({ filter: /[\\/]manifold-[\w-]+\.js$/ }, () => ({
            contents:
              'export default () => { throw new Error("manifold is not in the exported editor"); };',
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

/** JSON for a data block: `<` is written as its escape, so that no text in it
 *  can end the element or begin a comment.
 *
 * @param {unknown} value
 * @returns {string}
 */
export const dataBlock = (value) =>
  JSON.stringify(value).replace(/</g, "\\u003c");

/** The example read from a movie's folder: the movie and the shape of each of
 *  its scenes, which must be plain file names beside it.
 *
 * @param {string} dir
 * @param {string} movie the movie's file name
 */
export function readExample(dir, movie) {
  const text = readFileSync(join(dir, movie), "utf8");
  const spec = JSON.parse(text);
  const names = [...new Set(spec.scenes.map((scene) => scene.source))];
  for (const name of names)
    if (typeof name !== "string" || !/^[\w-]+\.shape$/.test(name))
      throw new Error(`${movie}: "${name}" is not a shape beside the movie`);
  return {
    label: String(spec.name ?? movie),
    movie: { name: movie, text },
    shapes: names.map((name) => ({
      name,
      text: readFileSync(join(dir, name), "utf8"),
    })),
  };
}

/** The page: editor/dist/index.html with `script` in place of its one script
 *  element, the policy, and the example where one is given.
 *
 * @param {{ page: string, script: string, example?: unknown }} parts
 * @returns {string}
 */
export function exportPage({ page, script, example }) {
  const external = /<script\b[^>]*\bsrc="[^"]*"[^>]*><\/script>/g;
  if ((page.match(external) ?? []).length !== 1)
    throw new Error("the built page must have exactly one script file");
  const rest = page.replace(external, "");
  // Anything else the page would fetch (a stylesheet, a preload, a picture).
  if (/<link\b|\bsrc=|url\(|@import/i.test(rest))
    throw new Error("the built page refers to a file besides its script");
  // Inside a <script> the parser reads "</script" and "<!--" (see
  // inline-view.mjs): the first has a safe spelling, the second is refused.
  if (script.includes("<!--"))
    throw new Error("the script contains `<!--`, which cannot be inlined");
  if (/\.wasm\b|\bnew Worker\b|\beval\(|\bnew Function\(/.test(script))
    throw new Error("the script would load or make code of its own");
  const code = `\n${script.replace(/<\/script/gi, "<\\/script")}\n`;
  // Nothing is fetched (`default-src 'none'`), and the one script allowed is
  // this one, by its hash: not another inline one, and none made from text.
  const hash = createHash("sha256").update(code).digest("base64");
  const policy = [
    "default-src 'none'",
    `script-src 'sha256-${hash}'`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "media-src data: blob:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  const data =
    example === undefined
      ? ""
      : `<script type="application/json" id="${EXAMPLE_ID}">${dataBlock(example)}</script>\n    `;
  const charset = '<meta charset="utf-8" />';
  if (rest.split(charset).length !== 2)
    throw new Error("the built page must declare its charset once");
  // (Functions as the replacements: `$&` in the script is not a pattern.)
  return page
    .replace(
      charset,
      () =>
        `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
    )
    .replace(external, () => `${data}<script type="module">${code}</script>`);
}

const USAGE =
  "usage: node scripts/export-editor.mjs [--watch] [--force] [-o <file.html>]";

/** What the command line asks for. Every argument must be one it knows (the
 *  first one too, with or without `-o`), and the file must be an .html one.
 *
 * @param {string[]} args
 * @returns {{ watch: boolean, force: boolean, out: string }}
 */
export function parseArgs(args) {
  let watch = false;
  let force = false;
  let out;
  for (let at = 0; at < args.length; at++) {
    const arg = args[at];
    if (arg === "--watch" && !watch) watch = true;
    else if (arg === "--force" && !force) force = true;
    else if (arg === "-o" && out === undefined && args[at + 1])
      out = args[++at];
    else throw new Error(USAGE);
  }
  if (out !== undefined && !/[^\\/]\.html$/i.test(out))
    throw new Error(`${out}: the export is an .html file\n${USAGE}`);
  return {
    watch,
    force,
    out: resolve(out ?? join(here, "editor/dist/movie-editor.html")),
  };
}

/** Writes the page. A file already there is left as it is (the file is made
 *  only if no other is, in one step) unless `force` says to replace it.
 *
 * @param {string} out
 * @param {string} html
 * @param {boolean} [force]
 */
export function writeExport(out, html, force = false) {
  try {
    writeFileSync(out, html, { flag: force ? "w" : "wx" });
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    throw new Error(`${out} exists: --force replaces it`, { cause: error });
  }
}

/** Whether `script` is the file this module is, by whatever path it was run
 *  (macOS's /tmp is a link to /private/tmp, and Node names the module by the
 *  real one).
 *
 * @param {string | undefined} script process.argv[1]
 */
function isMain(script) {
  if (!script) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(script)).href;
  } catch {
    return false;
  }
}

async function main(args) {
  const { watch, force, out } = parseArgs(args);
  const dist = join(here, "editor/dist");
  let page;
  try {
    page = readFileSync(join(dist, "index.html"), "utf8");
  } catch {
    throw new Error("editor/dist is not built: run `yarn editor:build` first");
  }
  const src = /<script\b[^>]*\bsrc="([^"]*)"/.exec(page)?.[1];
  if (!src || /^[a-z]+:|^\/|\.\./i.test(src))
    throw new Error("the built page's script is not a file of editor/dist");
  const html = exportPage({
    page,
    script: await bundleScript(join(dist, src)),
    example: watch ? readExample(WATCH, "watch.movie.json") : undefined,
  });
  writeExport(out, html, force);
  console.log(
    `${basename(out)}  ${(Buffer.byteLength(html) / 1024).toFixed(0)} kB${watch ? "  (with the NOVA / 01 example)" : ""}\n${out}`,
  );
}

if (isMain(process.argv[1]))
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
