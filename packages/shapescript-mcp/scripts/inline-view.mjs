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
// text, by the byte, and a host has a most it will take. Strings from 12
// characters (quotes counted) are packed here, not the default 40: more margin
// under the 2.3 MB that `resources/read` may answer with (test_mcp.ts).
//
// Measured at a62cde2, as the bytes of that answer, with the saving against
// the default beside each:
//
//   least  answer      saved    places in the script
//   40     2,300,368        0   1,391   (over the 2,300,000)
//   32     2,295,840    4,528   1,727
//   24     2,290,924    9,444   2,250
//   20     2,288,754   11,614   2,661
//   16     2,287,973   12,395   3,111
//   12     2,287,370   12,998   4,115
//   10     2,287,345   13,023   5,363
//   8      2,289,753   10,615   7,376
//
// 12 is where it stops paying. At 12 the 18 characters of
// `"shapescript-view"` would be packed too, and that name is how the built
// page is recognised as whole (test_mcp.ts looks for it in dist/view.html), so
// it is kept written out, by name. (This was 19, the lowest that left it
// written without being told to, until the answer at 19 was 2,300,126 bytes.)
// So this is all the margin a threshold has; more has to come from what the
// script contains, or from what else of it is text: the fixed text of its
// template literals (GLSL with a number put in, a message with a name), from
// 16 characters, and its long tables of numbers, both read from the same
// table. At 3687059 those took the answer from 2,298,021 bytes to 2,256,172.
//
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
const script = packStrings(whole.replace(/\/\*\s*[@#]__PURE__\s*\*\//g, ""), {
  least: 12,
  keep: [NAME, ZOD],
  leastText: 16,
  leastNumbers: 400,
});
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
