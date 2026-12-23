// The editor as one file (scripts/export-editor.mjs) and the example it may
// carry (editor/example.ts): what the page is allowed, that the example is
// data the browser cannot run, and what the editor takes for an example.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  bundleScript,
  dataBlock,
  exportPage,
  parseArgs,
  readExample,
  writeExport,
} from "../scripts/export-editor.mjs";
import {
  EXAMPLE_ID,
  MOST_EXAMPLE_SHAPES,
  exampleFiles,
  parseExample,
} from "../editor/example";

const WATCH = join(
  import.meta.dirname,
  "../../shapescript/examples/movie/watch",
);
const PAGE = `<!doctype html><html><head>
    <meta charset="utf-8" />
    <script type="module" crossorigin src="./assets/index-abc.js"></script>
  </head><body><canvas id="preview"></canvas></body></html>`;

describe("the exported page", () => {
  it("holds its script inline, allowed by its hash and nothing else", () => {
    const html = exportPage({ page: PAGE, script: 'x("</script>$&");' });
    assert.doesNotMatch(html, /\bsrc=/);
    const inline = /<script type="module">([^]*?)<\/script>/.exec(html)?.[1];
    assert.equal(inline, '\nx("<\\/script>$&");\n');
    const hash = createHash("sha256").update(inline).digest("base64");
    const policy = /Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1];
    assert.ok(policy?.split("; ").includes(`script-src 'sha256-${hash}'`));
    assert.ok(policy?.split("; ").includes("default-src 'none'"));
    assert.doesNotMatch(policy ?? "", /https?:|unsafe-eval|connect-src/);
    // The policy is read before the script it governs.
    assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf(inline));
    assert.doesNotMatch(html, new RegExp(`id="${EXAMPLE_ID}"`));
  });

  it("refuses a page or a script that would reach outside the file", () => {
    const refused = (page: string, script: string, why: RegExp) =>
      assert.throws(() => exportPage({ page, script }), why);
    refused(PAGE.replace(/<script.*<\/script>/, ""), "", /one script/);
    refused(
      PAGE.replace("<body>", '<body><script src="b.js"></script>'),
      "",
      /one script/,
    );
    refused(
      PAGE.replace("</head>", '<link rel="stylesheet" href="a.css" /></head>'),
      "",
      /besides its script/,
    );
    refused(PAGE, "a<!--b", /<!--/);
    for (const code of [
      'fetch("m.wasm")',
      "new Worker(u)",
      "eval(t)",
      "new Function(t)",
    ])
      refused(PAGE, code, /code of its own/);
  });

  it("carries an example as data that cannot end its element", () => {
    const example = {
      label: "</script><script>alert(1)</script><!--",
      movie: { name: "a.movie.json", text: "{}" },
      shapes: [{ name: "a.shape", text: "// </script>\ncube\n" }],
    };
    const html = exportPage({ page: PAGE, script: "x();", example });
    const block = new RegExp(
      `<script type="application/json" id="${EXAMPLE_ID}">([^]*?)</script>`,
    ).exec(html)?.[1];
    assert.equal(block, dataBlock(example));
    assert.doesNotMatch(block ?? "", /</);
    assert.deepEqual(parseExample(block), example);
    // Two script elements: the data, then the one module.
    assert.equal(html.match(/<script\b/g)?.length, 2);
    assert.ok(html.indexOf(block ?? "") < html.indexOf("x();"));
  });
});

describe("the script of the exported page", () => {
  it("is one module: later chunks inside it, manifold left out", async () => {
    const dir = mkdtempSync(join(tmpdir(), "editor-export-"));
    try {
      writeFileSync(
        join(dir, "index-a.js"),
        'export const sound = () => import("./synth-b.js");\nexport const csg = () => import("./manifold-c.js");\n',
      );
      writeFileSync(join(dir, "synth-b.js"), 'export default "the synth";\n');
      writeFileSync(
        join(dir, "manifold-c.js"),
        'export default new URL("manifold-c.wasm", import.meta.url);\n',
      );
      const script = await bundleScript(join(dir, "index-a.js"));
      assert.doesNotMatch(script, /\bimport\s*\(|\.wasm/);
      assert.match(script, /the synth/);
      assert.match(script, /manifold is not in the exported editor/);
      exportPage({ page: PAGE, script });
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe("the command line of the export", () => {
  it("takes --watch, --force and -o <file.html>, in any order", () => {
    const plain = parseArgs([]);
    assert.equal(plain.watch, false);
    assert.equal(plain.force, false);
    assert.match(plain.out, /editor[\\/]dist[\\/]movie-editor\.html$/);
    assert.deepEqual(parseArgs(["--force", "-o", "a/b.HTML", "--watch"]), {
      watch: true,
      force: true,
      out: resolve("a/b.HTML"),
    });
  });

  it("refuses what it does not know, the first argument too", () => {
    for (const args of [
      ["out.html"], // was taken for -o's value when there was no -o
      ["--wath"],
      ["--watch", "extra"],
      ["-o", "a.html", "b.html"],
      ["-o", "a.html", "-o", "b.html"],
      ["--watch", "--watch"],
      ["-o"],
      ["-o", ""],
    ])
      assert.throws(() => parseArgs(args), /^Error: usage:/, args.join(" "));
  });

  it("refuses a destination that is not an .html file", () => {
    for (const out of [
      "movie.json",
      "watch.movie.json",
      "page.html.txt",
      "html",
      ".html",
      "dir/.html",
      "--watch",
    ])
      assert.throws(() => parseArgs(["-o", out]), /an \.html file/, out);
  });
});

describe("the exported file", () => {
  it("is not written over one that exists, unless forced", () => {
    const dir = mkdtempSync(join(tmpdir(), "editor-export-"));
    try {
      const out = join(dir, "page.html");
      writeExport(out, "first");
      assert.equal(readFileSync(out, "utf8"), "first");
      assert.throws(() => writeExport(out, "second"), /exists: --force/);
      assert.equal(readFileSync(out, "utf8"), "first");
      writeExport(out, "third", true);
      assert.equal(readFileSync(out, "utf8"), "third");
      // Another failure is not said to be a file that exists.
      assert.throws(
        () => writeExport(join(dir, "none", "page.html"), "x"),
        /ENOENT/,
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("is exported by the script run through a link to it", () => {
    // As on macOS, where /tmp is a link: Node names the module by its real
    // path, and the script must still know it is the one being run. (The
    // argument is refused before anything is read or written.)
    const dir = mkdtempSync(join(tmpdir(), "editor-export-"));
    try {
      const link = join(dir, "scripts");
      symlinkSync(join(import.meta.dirname, "../scripts"), link, "junction");
      const run = spawnSync(
        process.execPath,
        [join(link, "export-editor.mjs"), "out.html"],
        { encoding: "utf8" },
      );
      assert.equal(run.status, 1, run.stderr);
      assert.match(run.stderr, /^usage:/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe("the example", () => {
  it("is NOVA / 01 and the four shapes its scenes name", () => {
    const example = readExample(WATCH, "watch.movie.json");
    assert.equal(example.label, "NOVA / 01");
    assert.deepEqual(
      example.shapes.map((shape) => shape.name),
      ["macro.shape", "assembly.shape", "orbit.shape", "hero.shape"],
    );
    const read = parseExample(dataBlock(example));
    assert.deepEqual(read, example);
    if (!read) return;
    const { movie, shapes } = exampleFiles(read);
    assert.equal(movie.name, "watch.movie.json");
    assert.equal(movie.size, Buffer.byteLength(example.movie.text));
    assert.deepEqual(
      shapes.map((file) => file.name),
      example.shapes.map((shape) => shape.name),
    );
  });

  it("is refused from a movie whose shapes are not beside it", () => {
    const dir = mkdtempSync(join(tmpdir(), "editor-export-"));
    try {
      writeFileSync(
        join(dir, "m.movie.json"),
        JSON.stringify({ scenes: [{ name: "a", source: "../a.shape" }] }),
      );
      assert.throws(() => readExample(dir, "m.movie.json"), /not a shape/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("is not taken by the page unless it is one", () => {
    const good = {
      label: "L",
      movie: { name: "m.movie.json", text: "{}" },
      shapes: [{ name: "a.shape", text: "cube" }],
    };
    assert.deepEqual(parseExample(JSON.stringify(good)), good);
    const shapes = (count: number) =>
      Array.from({ length: count }, (_, at) => ({
        name: `s${at}.shape`,
        text: "",
      }));
    for (const bad of [
      undefined,
      null,
      "",
      "not json",
      "null",
      "[]",
      JSON.stringify({ ...good, label: 1 }),
      JSON.stringify({ ...good, movie: { name: "m.js", text: "" } }),
      JSON.stringify({ ...good, movie: { name: "../m.json", text: "" } }),
      JSON.stringify({ ...good, shapes: [{ name: "a/b.shape", text: "" }] }),
      JSON.stringify({ ...good, shapes: [{ name: "a.shape", text: 1 }] }),
      JSON.stringify({ ...good, shapes: [{ name: "a.html", text: "" }] }),
      JSON.stringify({ ...good, shapes: shapes(MOST_EXAMPLE_SHAPES + 1) }),
    ])
      assert.equal(parseExample(bad), undefined, String(bad));
  });
});
