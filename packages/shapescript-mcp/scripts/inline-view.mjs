// Writes dist/view.html: src/view/view.html with the stylesheet and the built
// script (dist/view-script.js) inside it, so the view is one file a server
// answers `resources/read` with and nothing else has to be hosted.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { transformSync } from "esbuild";
import { packStrings } from "./pack-strings.mjs";

const here = join(import.meta.dirname, "..");
const page = readFileSync(join(here, "src/view/view.html"), "utf8");
const style = transformSync(
  readFileSync(join(here, "src/view/view.css"), "utf8"),
  { loader: "css", minify: true },
).code;
const built = join(here, "dist/view-script.js");
// The final inline module has no further tree-shaking stage. Its longer
// strings are then kept deflated (pack-strings.mjs): the page is answered as
// text, by the byte, and a host has a most it will take. Compact property
// references keep the JSON response smaller than decimal array lookups.
// With that saving, packing strings down to eight characters pays off.
// Keep the view name and one schema message readable for test_mcp.ts.
// The built page is also looked at for its schema library (test_mcp.ts: zod
// once, in English alone), by the head of one message's template, which is
// kept written out for it. What that test could see of another language was
// a template's text too, which is no longer there to see, so it is looked for
// here, in the script before it is packed.
const NAME = "shapescript-view";
const ZOD = "Invalid input: expected ";
const whole = readFileSync(built, "utf8");
if (whole.includes("Неверный ввод"))
  throw new Error("the script has zod's Russian: its languages are bundled");
const packed = packStrings(whole.replace(/\/\*\s*[@#]__PURE__\s*\*\//g, ""), {
  least: 8,
  compact: true,
  keep: [NAME, ZOD],
  leastText: 13,
  leastNumbers: 200,
});
// Packing introduces frequently used table names after Vite has allocated
// identifiers. Let esbuild shorten those references across the final module.
// Keep property names, syntax and inline licence notices intact.
const script = transformSync(packed, {
  format: "esm",
  target: "esnext",
  charset: "utf8",
  minifyIdentifiers: true,
  minifyWhitespace: true,
  legalComments: "inline",
}).code;
if (!script.includes(NAME))
  throw new Error(`the packed script does not say "${NAME}" as it is written`);

// Inside a <script> element the HTML parser reads two things in the text:
// "</script", which ends the element, and "<!--", which begins a state where a
// later "<script" swallows the real end tag. The first is written "<\/script",
// the same to JavaScript wherever a bundler leaves it (a string or a regular
// expression). The second has no spelling that is safe in every place, so it
// is refused, to be looked at, rather than shipped as a page that stops short.
if (script.includes("<!--"))
  throw new Error(
    "dist/view-script.js contains `<!--`, which cannot be inlined in a <script> safely",
  );
const safe = script.replace(/<\/script/gi, "<\\/script");

for (const mark of ["/*STYLE*/", "/*SCRIPT*/"])
  if (page.split(mark).length !== 2)
    throw new Error(`src/view/view.html must contain ${mark} exactly once`);

// (A function as the replacement: in a string, `$&` and `$'` in the script
// would be read as patterns.)
const html = page
  .replace("/*STYLE*/", () => style)
  .replace("/*SCRIPT*/", () => safe);
writeFileSync(join(here, "dist/view.html"), html);
rmSync(built);
console.log(`dist/view.html  ${(html.length / 1024).toFixed(0)} kB`);

// The animation renderer's page, the same way (it has no stylesheet).
const renderer = join(here, "dist/animation-script.js");
const code = readFileSync(renderer, "utf8");
if (code.includes("<!--"))
  throw new Error("dist/animation-script.js contains `<!--`");
const shell = readFileSync(join(here, "src/view/animation.html"), "utf8");
if (shell.split("/*SCRIPT*/").length !== 2)
  throw new Error("animation.html must contain /*SCRIPT*/ exactly once");
const inlined = code.replace(/<\/script/gi, "<\\/script");
writeFileSync(
  join(here, "dist/animation.html"),
  shell.replace("/*SCRIPT*/", () => inlined),
);
rmSync(renderer);
