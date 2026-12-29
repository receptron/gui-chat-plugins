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

// Five printable digits hold a 32-bit word. This alphabet keeps the data
// literal safe in HTML, JavaScript and JSON without any escaping.
const DIGITS =
  "!#%()*+,-.0123456789:;=?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]^_abcdefghijklmnopqrstuvwxyz{|}~";

function base85(bytes) {
  let data = "";
  for (let i = 0; i < bytes.length; i += 4) {
    // Little-endian, with zero padding on the final word.
    let word = bytes.readUIntLE(i, Math.min(4, bytes.length - i));
    let group = "";
    for (let j = 0; j < 5; j++) {
      group = DIGITS[word % 85] + group;
      word = Math.floor(word / 85);
    }
    data += group;
  }
  return data;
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
  const compressed = deflateRawSync(bytes, { level: 9 });
  // (The inflater keeps its name, so it is given a scope of its own; the line
  // end is for a licence comment that the bundler may leave last.)
  // Decode in the page using explicit little-endian stores. Pass only the
  // original bytes to the inflater, excluding up to three padding bytes.
  return `const ${name}=(()=>{${inflaterSource()}\nconst digits="${DIGITS}",data="${base85(compressed)}",buf=new DataView(new ArrayBuffer(data.length/5*4));for(let i=0,k=0;i<data.length;k+=4){let v=0;for(let j=0;j<5;j++)v=v*85+digits.indexOf(data[i++]);buf.setUint32(k,v,true)}return JSON.parse(new TextDecoder().decode(${INFLATER}.default(new Uint8Array(buf.buffer,0,${compressed.length}),{out:new Uint8Array(${bytes.length})})))})();`;
}

// A string table can have thousands of references. Use one to three
// identifier letters in place of each bracketed decimal index. Assign in
// insertion order and verify every generated key against its expected value
// at build time, just as for the array. The page only decodes data.
const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
function shortKey(i) {
  const n = LETTERS.length;
  return LETTERS[i % n] + (i < n ? "" : shortKey(Math.floor(i / n) - 1));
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

// The fixed text of a template literal that has substitutions: its head,
// middles and tail. (A tagged one's parts go to its tag, raw, and are left.)
function isTemplateText(node) {
  if (ts.isTemplateHead(node))
    return !ts.isTaggedTemplateExpression(node.parent.parent);
  return (
    (ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) &&
    !ts.isTaggedTemplateExpression(node.parent.parent.parent)
  );
}

// What an array literal of numbers alone (in arrays, to any depth) holds, or
// undefined: a table of constants. Minus zero is left, which JSON cannot say.
function numbers(node) {
  if (!ts.isArrayLiteralExpression(node) || !node.elements.length) return;
  const values = [];
  for (const element of node.elements) {
    const minus =
      ts.isPrefixUnaryExpression(element) &&
      element.operator === ts.SyntaxKind.MinusToken;
    const literal = minus ? element.operand : element;
    let value;
    if (ts.isNumericLiteral(literal)) {
      value = Number(literal.text);
      if (minus) value = -value;
      if (!Number.isFinite(value) || Object.is(value, -0)) return;
    } else value = minus ? undefined : numbers(element);
    if (value === undefined) return;
    values.push(value);
  }
  return values;
}

/**
 * `script` (an ES module, minified or not) with its string literals of
 * `least` characters or more, quotes counted, read from a table at its head.
 * (Forty: below it there are many more strings and little more to save, in
 * the view four hundred more places in the script for five kilobytes.)
 * A string that says one of `keep` is left written where it is, whatever its
 * length: a name that the page is looked for by, as text. (So is a
 * template's text that says one.)
 *
 * With `leastText`, the fixed text of a template literal between its
 * substitutions is read from the table too, from that many characters:
 * `…${a}…` becomes `${$S[1]}${a}${$S[2]}`, the same string. With
 * `leastNumbers`, so is an array literal of numbers alone, from that many
 * characters as it is written: `[1,2]` becomes `JSON.parse($S[3])`, a new
 * array of the same numbers each time it is reached, as the literal was.
 * (For tables of constants, hence long ones only: it is parsed each time.)
 * With compact, read properties by short names in place of decimal indices.
 *
 * @param {string} script
 * @param {{ least?: number, keep?: string[], leastText?: number, leastNumbers?: number, compact?: boolean }} [options]
 * @returns {string}
 */
export function packStrings(
  script,
  {
    least = 40,
    keep = [],
    leastText = Infinity,
    leastNumbers = Infinity,
    compact = false,
  } = {},
) {
  const kept = new Set(keep);
  // A template literal's line ends are all "\n" to JavaScript, whatever the
  // file has; nothing here writes "\r", so it is refused rather than handled.
  if (script.includes("\r"))
    throw new Error("the script has a carriage return");
  const file = parse(script, "the script");
  const name = ["$S", "$T", "$$S", "$$T"].find((one) => !script.includes(one));
  if (!name) throw new Error("no name is free for the table of strings");
  if (script.includes(INFLATER))
    throw new Error(`the script has a ${INFLATER} of its own`);

  // Frequently read property names can share the literal table. Give the
  // shortest keys to the names that remove the most bytes. Keep ?. on optional
  // member reads and leave private names untouched.
  const table = new Map();
  const keys = new Set();
  const aliases = new Map();
  if (compact) {
    const counts = new Map();
    const literals = new Map();
    const used = new Set([name]);
    function count(node) {
      if (ts.isIdentifier(node)) used.add(node.text);
      if (
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text.length >= 4
      )
        counts.set(node.name.text, (counts.get(node.name.text) ?? 0) + 1);
      if (
        ts.isStringLiteral(node) &&
        isValue(node) &&
        node.text.length >= 3 &&
        node.text.length < 64
      )
        literals.set(node.text, (literals.get(node.text) ?? 0) + 1);
      ts.forEachChild(node, count);
    }
    count(file);
    // Common properties occur hundreds of times. A short alias
    // beats a table lookup after a few uses. Exclude identifiers in every
    // scope (including escaped spellings) to avoid shadowing or capture.
    // Prefer unused two-character identifiers. The shorter the alias,
    // the more common properties (including length) pay for themselves.
    const names = [];
    for (const prefix of "_$" + LETTERS)
      for (const suffix of LETTERS + "0123456789_$") {
        const id = prefix + suffix;
        if (!used.has(id) && !["do", "in", "if", "of", "as", "is"].includes(id))
          names.push(id);
      }
    for (let i = 52; i < 52 * 53; i++) {
      const id = "_" + shortKey(i);
      if (!used.has(id)) names.push(id);
    }
    let candidate = 0;
    for (const [key, n] of [...counts].sort((a, b) => b[1] - a[1])) {
      if (kept.has(key)) continue;
      const id = names[candidate];
      if (id && n >= 8 && (key.length - id.length - 1) * n > key.length + 12) {
        aliases.set(key, id);
        candidate++;
      } else if ((key.length - 6) * n < key.length + 5) continue;
      keys.add(key);
      table.set(key, table.size);
    }
    // Reuse aliases for common string values such as type discriminants.
    // Keep directives, property declarations and import paths untouched.
    for (const [text, n] of literals) {
      const id = names[candidate];
      if (
        !id ||
        kept.has(text) ||
        aliases.has(text) ||
        n < 8 ||
        (Math.min(text.length + 2, 6) - id.length - 1) * n <= text.length + 12
      )
        continue;
      aliases.set(text, id);
      candidate++;
      if (!table.has(text)) table.set(text, table.size);
    }
  }
  const parts = [];
  let done = 0;
  const entry = (text) => {
    if (!table.has(text)) table.set(text, table.size);
    const i = table.get(text);
    if (aliases.has(text)) return aliases.get(text);
    return compact ? `${name}.${shortKey(i)}` : `${name}[${i}]`;
  };
  function visit(node) {
    if (
      compact &&
      ts.isIdentifier(node) &&
      keys.has(node.text) &&
      ts.isPropertyAccessExpression(node.parent) &&
      node.parent.name === node &&
      script[node.getStart(file) - 1] === "."
    ) {
      parts.push(
        script.slice(
          done,
          node.getStart(file) - (node.parent.questionDotToken ? 0 : 1),
        ),
        `[${entry(node.text)}]`,
      );
      done = node.end;
      return;
    }
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      (node.end - node.getStart(file) >= least || aliases.has(node.text)) &&
      isValue(node) &&
      !kept.has(node.text) &&
      !PACKED.test(node.text)
    ) {
      const start = node.getStart(file);
      // (`return"…"` would become `return$S[0]`, one name.)
      const apart = /[\w$]/.test(script[start - 1] ?? "") ? " " : "";
      // Compact references end in a letter. Keep a following keyword
      // (for instance "in") separate as well.
      const after =
        compact &&
        /^[$_\p{ID_Continue}\\]/u.test(script.slice(node.end, node.end + 2))
          ? " "
          : "";
      parts.push(
        script.slice(done, start),
        `${apart}${entry(node.text)}${after}`,
      );
      done = node.end;
      return;
    }
    if (
      isTemplateText(node) &&
      node.text.length >= leastText &&
      !kept.has(node.text) &&
      !PACKED.test(node.text)
    ) {
      // Between the mark it opens with (a backtick or a brace) and the one
      // it closes with (`${`, or a backtick).
      const start = node.getStart(file) + 1;
      const end = node.end - (ts.isTemplateTail(node) ? 1 : 2);
      parts.push(script.slice(done, start), `\${${entry(node.text)}}`);
      done = end;
      return;
    }
    if (
      ts.isArrayLiteralExpression(node) &&
      node.end - node.getStart(file) >= leastNumbers
    ) {
      const values = numbers(node);
      if (values) {
        const start = node.getStart(file);
        const apart = /[\w$]/.test(script[start - 1] ?? "") ? " " : "";
        parts.push(
          script.slice(done, start),
          `${apart}JSON.parse(${entry(JSON.stringify(values))})`,
        );
        done = node.end;
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (!table.size) return script;

  const strings = [...table.keys()];
  let head = tableHead(name, strings);
  if (compact) {
    // This runs after inflation, inside its own scope. The null prototype
    // keeps the table independent of inherited property names.
    head =
      head.slice(0, -1) +
      `.reduce((o,v,i)=>{const a="${LETTERS}",k=j=>a[j%52]+(j<52?"":k(Math.floor(j/52)-1));o[k(i)]=v;return o},Object.create(null));`;
  }

  // The table as a page will have it: the head run by itself. (Run here, by
  // the build, to check what it made; the page runs the head only as part of
  // its own script.)
  const read = new Function(`${head}return JSON.stringify(${name})`)();
  const expected = compact
    ? Object.fromEntries(strings.map((v, i) => [shortKey(i), v]))
    : strings;
  if (read !== JSON.stringify(expected))
    throw new Error("the table of strings does not read back as it was");

  if (aliases.size) {
    head +=
      "const " +
      [...aliases]
        .map(
          ([text, alias]) =>
            alias + "=" + name + "." + shortKey(table.get(text)),
        )
        .join(",") +
      ";";
  }
  const packed = head + parts.join("") + script.slice(done);
  parse(packed, "the packed script");
  return packed;
}
