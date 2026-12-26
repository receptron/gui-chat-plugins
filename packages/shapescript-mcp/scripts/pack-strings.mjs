// The view is sent whole, as text inside JSON, to every host that reads it,
// and a quarter of its script is words: messages, GLSL, a guide's sentences.
// A minifier leaves them as they are. This moves the longer ones into one
// table, deflated, that the page inflates once before anything else runs:
// `"…"` becomes `$S[12]`. What a string says is not changed, only where it is
// kept, and the table is read back here, as the page will read it, before the
// script is let through.
import { deflateRawSync } from "node:zlib";
import ts from "typescript";
import { buildSync } from "esbuild";

// The inflater for the head of the script: the table is needed before the
// bundle's own inflater (deep inside it) has been defined, so fflate's
// `inflateSync` (the copy three ships, already installed) is bundled by
// itself here, as the build runs, into one statement that defines it. Its
// licence comment is kept, in the page too.
const FFLATE = "three/examples/jsm/libs/fflate.module.js";
const INFLATER = "__inflater";
let bundled;

/**
 * `var __inflater=(()=>{…})();`, whose `default` is fflate's `inflateSync`.
 *
 * @returns {string}
 */
export function inflaterSource() {
  if (bundled) return bundled;
  const { outputFiles } = buildSync({
    stdin: {
      contents: `export { inflateSync as default } from "${FFLATE}";`,
      resolveDir: import.meta.dirname,
      loader: "js",
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: INFLATER,
    minify: true,
    legalComments: "inline",
    target: "es2020",
    platform: "browser",
    logLevel: "silent",
  });
  const code = outputFiles[0].text.trim();
  if (!/\/\*![^]*?fflate[^]*?Licensed under MIT[^]*?\*\//.test(code))
    throw new Error("the inflater has lost fflate's licence comment");
  // (A page may not make code from text: a host's policy forbids it.)
  if (/\beval\b|\bFunction\s*\(|\bimport\s*\(|\bWorker\b/.test(code))
    throw new Error("the inflater would run code that it makes");
  bundled = code;
  return bundled;
}

/**
 * The statement that defines `name` as `strings`, for the head of a script:
 * the table deflated, and what inflates it.
 *
 * @param {string} name
 * @param {string[]} strings
 * @returns {string}
 */
export function tableHead(name, strings) {
  const bytes = Buffer.from(JSON.stringify(strings));
  const data = deflateRawSync(bytes, { level: 9 }).toString("base64");
  // (The inflater keeps its name, so it is given a scope of its own; the line
  // end is for a licence comment that the bundler may leave last.)
  return `const ${name}=(()=>{${inflaterSource()}\nreturn JSON.parse(new TextDecoder().decode(${INFLATER}.default(Uint8Array.from(atob("${data}"),c=>c.charCodeAt(0)),{out:new Uint8Array(${bytes.length})})))})();`;
}

// Text that is already packed (the fonts, the shaders a plugin deflated): it
// would come out of a second deflate no smaller.
const PACKED = /^[A-Za-z0-9+/=]{512,}$/;

// A string that is not a value where it stands: a property's or a member's
// name, what an import names, a tagged template, a directive.
function isValue(node) {
  const { parent } = node;
  return !(
    parent.name === node ||
    ts.isTaggedTemplateExpression(parent) ||
    ts.isExpressionStatement(parent) ||
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isImportAttribute(parent) ||
    (ts.isCallExpression(parent) &&
      parent.expression.kind === ts.SyntaxKind.ImportKeyword)
  );
}

function parse(script, what) {
  const file = ts.createSourceFile(
    "script.js",
    script,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  // (Not in the types: what the parser itself could not read.)
  const [wrong] = file.parseDiagnostics;
  if (wrong)
    throw new Error(
      `${what} does not parse at ${wrong.start}: ${ts.flattenDiagnosticMessageText(wrong.messageText, " ")}`,
    );
  return file;
}

/**
 * `script` (an ES module, minified or not) with its string literals of
 * `least` characters or more, quotes counted, read from a table at its head.
 * (Forty: below it there are many more strings and little more to save, in
 * the view four hundred more places in the script for five kilobytes.)
 * A string that says one of `keep` is left written where it is, whatever its
 * length: a name that the page is looked for by, as text.
 *
 * @param {string} script
 * @param {{ least?: number, keep?: string[] }} [options]
 * @returns {string}
 */
export function packStrings(script, { least = 40, keep = [] } = {}) {
  const kept = new Set(keep);
  // A template literal's line ends are all "\n" to JavaScript, whatever the
  // file has; nothing here writes "\r", so it is refused rather than handled.
  if (script.includes("\r"))
    throw new Error("the script has a carriage return");
  const name = ["$S", "$T", "$$S", "$$T"].find((one) => !script.includes(one));
  if (!name) throw new Error("no name is free for the table of strings");
  if (script.includes(INFLATER))
    throw new Error(`the script has a ${INFLATER} of its own`);

  const file = parse(script, "the script");
  const table = new Map();
  const parts = [];
  let done = 0;
  function visit(node) {
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      node.end - node.getStart(file) >= least &&
      isValue(node) &&
      !kept.has(node.text) &&
      !PACKED.test(node.text)
    ) {
      const start = node.getStart(file);
      if (!table.has(node.text)) table.set(node.text, table.size);
      // (`return"…"` would become `return$S[0]`, one name.)
      const apart = /[\w$]/.test(script[start - 1] ?? "") ? " " : "";
      parts.push(
        script.slice(done, start),
        `${apart}${name}[${table.get(node.text)}]`,
      );
      done = node.end;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (!table.size) return script;

  const strings = [...table.keys()];
  const head = tableHead(name, strings);

  // The table as a page will have it: the head run by itself. (Run here, by
  // the build, to check what it made; the page runs the head only as part of
  // its own script.)
  const read = new Function(`${head}return JSON.stringify(${name})`)();
  if (read !== JSON.stringify(strings))
    throw new Error("the table of strings does not read back as it was");

  const packed = head + parts.join("") + script.slice(done);
  parse(packed, "the packed script");
  return packed;
}
