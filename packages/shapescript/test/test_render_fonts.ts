// Opt-in faces for the viewer still (`renderShapeScriptStill`'s `loadFonts`):
// which pages a script needs, that they are read only through the reader the
// caller gave (never the network, never a path of the script's), that the
// model is built with them here and the page is handed them, and that a call
// without a loader is the call it was. No browser is started: the still's
// two halves are checked where they meet, at the request.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { shapeReportOf } from "../src/shapescript/report";
import { assetFor } from "../src/render/renderer";
import {
  FONT_PAGE_FILE,
  checkedFontFaces,
  fontDirectoryLoader,
  fontDirectoryReader,
  fontFilesFor,
  loadFontFaces,
  type FontPageReader,
} from "../src/render/fonts";
import {
  stillAssets,
  stillFontsOf,
  stillRequestOf,
  type RenderShapeScriptStillOptions,
} from "../src/render/still";

const PACKAGE_DIR = join(import.meta.dirname, "..");
/** The pages as the site ships them: what a local workflow copies. */
const PAGES_DIR = join(
  PACKAGE_DIR,
  "..",
  "share-site",
  "worker",
  "public",
  "fonts",
  "v1",
);
const EXAMPLE = readFileSync(
  join(PACKAGE_DIR, "examples", "fonts", "sakura-ja.shape"),
  "utf8",
);
const EXAMPLE_FILES = [
  "notosansjp-400-0.bin",
  "notosansjp-400-24.bin",
  "notosansjp-400-52.bin",
  "notosansjp-700-0.bin",
  "notosansjp-700-24.bin",
  "notosansjp-700-52.bin",
];

/** A page as stored: zlib-compressed JSON. */
const page = (table: unknown): Uint8Array =>
  new Uint8Array(deflateSync(JSON.stringify(table)));

const SQUARE = "m 0 0 l 500 0 l 500 500 l 0 500";
const JA = `text {
 font "Noto Sans JP"
 depth 0.1
 "あ"
}`;

// The network is not this module's to use: any fetch fails the test.
let fetched: string[];
const realFetch = globalThis.fetch;
beforeEach(() => {
  fetched = [];
  globalThis.fetch = ((input: unknown) => {
    fetched.push(String(input));
    return Promise.reject(new Error("no network in this test"));
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  assert.deepEqual(fetched, [], "nothing was fetched");
});

describe("fontFilesFor", () => {
  it("names nothing for a script with no font of a known family", () => {
    assert.deepEqual(fontFilesFor("cube"), []);
    assert.deepEqual(fontFilesFor('text "桜"'), []);
    assert.deepEqual(fontFilesFor('text {\n font "Comic Sans"\n "a"\n}'), []);
  });

  it("names the pages of the characters in the script, in each weight", () => {
    assert.deepEqual(fontFilesFor(EXAMPLE).sort(), EXAMPLE_FILES);
    // No `weight` in the script: the regular face alone.
    assert.deepEqual(fontFilesFor(JA).sort(), [
      "notosansjp-400-0.bin",
      "notosansjp-400-24.bin",
    ]);
  });

  // Found at integration: the parser takes `font "Noto Serif JP" 700` with no
  // `weight` statement, and the bold pages were not asked for.
  it("names the bold pages for 700 right after a Noto family", () => {
    for (const [name, family] of [
      ["Noto Sans JP", "notosansjp"],
      ["Noto Serif JP", "notoserifjp"],
    ]) {
      const both = [
        `${family}-400-0.bin`,
        `${family}-400-24.bin`,
        `${family}-700-0.bin`,
        `${family}-700-24.bin`,
      ];
      const inline = `text {\n font "${name}" 700\n depth 0.1\n "あ"\n}`;
      assert.deepEqual(fontFilesFor(inline).sort(), both, name);
      // The separate statement is still read.
      const separate = `text {\n font "${name}"\n weight 700\n "あ"\n}`;
      assert.deepEqual(fontFilesFor(separate).sort(), both, name);
      // Regular, inline or unsaid, is the regular face alone.
      for (const regular of [
        `text {\n font "${name}" 400\n "あ"\n}`,
        `text {\n font "${name}"\n "あ"\n}`,
        `text {\n font "${name}"\n "あ" 700\n}`,
        `text {\n font "${name}" 7000\n "あ"\n}`,
      ])
        assert.deepEqual(
          fontFilesFor(regular).sort(),
          both.slice(0, 2),
          regular,
        );
    }
  });

  it("names them for the family 700 follows, not for another", () => {
    assert.deepEqual(
      fontFilesFor(
        'text {\n font "Noto Serif JP" 700\n "a"\n}\ntext {\n font "Noto Sans JP"\n "b"\n}\ntext {\n font "Great Vibes" 700\n "c"\n}',
      ).sort(),
      [
        "greatvibes-400-0.bin",
        "notosansjp-400-0.bin",
        "notoserifjp-400-0.bin",
        "notoserifjp-700-0.bin",
      ],
    );
  });

  it("asks a Latin face for no Japanese page, and only for names of one form", () => {
    const files = fontFilesFor(
      'text {\n font "Great Vibes"\n "Happy 桜"\n}\n// "../../etc/passwd" "https://example.com/x.bin"',
    );
    assert.deepEqual(files, ["greatvibes-400-0.bin"]);
    for (const file of [...files, ...fontFilesFor(EXAMPLE)])
      assert.match(file, FONT_PAGE_FILE);
  });
});

describe("loadFontFaces", () => {
  it("reads nothing for a script with no font", async () => {
    const asked: string[] = [];
    const faces = await loadFontFaces("cube", (file) => {
      asked.push(file);
      return Promise.resolve(page({}));
    });
    assert.deepEqual(Object.keys(faces), []);
    assert.deepEqual(asked, []);
  });

  it("keeps ASCII and the script's own characters, through the reader alone", async () => {
    const asked: string[] = [];
    const read: FontPageReader = (file) => {
      asked.push(file);
      return Promise.resolve(
        page(
          file.endsWith("-0.bin")
            ? { A: { ha: 600, o: SQUARE }, é: { ha: 600, o: SQUARE } }
            : {
                あ: { ha: 1000, o: SQUARE },
                い: { ha: 1000, o: SQUARE },
              },
        ),
      );
    };
    const faces = await loadFontFaces(JA, read);
    assert.deepEqual(asked.sort(), [
      "notosansjp-400-0.bin",
      "notosansjp-400-24.bin",
    ]);
    assert.deepEqual(Object.keys(faces), ["Noto Sans JP"]);
    assert.deepEqual(Object.keys(faces["Noto Sans JP"] ?? {}).sort(), [
      "A",
      "あ",
    ]);
  });

  it("loads the bold face for an inline 700, with the pages the site ships", async () => {
    for (const name of ["Noto Sans JP", "Noto Serif JP"]) {
      const faces = await fontDirectoryLoader(PAGES_DIR)(
        `text {\n font "${name}" 700\n depth 0.1\n "桜"\n}`,
      );
      assert.deepEqual(Object.keys(faces).sort(), [name, `${name} 700`]);
      assert.ok(faces[`${name} 700`]?.["桜"]?.o, `a bold outline in ${name}`);
    }
  });

  it("says which family and file could not be read", async () => {
    await assert.rejects(
      loadFontFaces(JA, () => Promise.reject(new Error("gone"))),
      /Cannot load font "Noto Sans JP" \(notosansjp-400-\d+\.bin\): gone/,
    );
    await assert.rejects(
      loadFontFaces(JA, () => Promise.resolve(new Uint8Array([1, 2, 3]))),
      /Cannot load font "Noto Sans JP"/,
    );
    await assert.rejects(
      loadFontFaces(JA, () => Promise.resolve(page([1]))),
      /not a page/,
    );
  });

  it("drops what is not a glyph rather than building with it", async () => {
    const faces = await loadFontFaces(JA, (file) =>
      Promise.resolve(
        page(
          file.endsWith("-0.bin")
            ? { A: { ha: "wide" }, B: { ha: 600, o: "<script>" } }
            : { あ: { ha: 1000, o: SQUARE } },
        ),
      ),
    );
    assert.deepEqual(Object.keys(faces["Noto Sans JP"] ?? {}), ["あ"]);
  });
});

describe("fontDirectoryReader", () => {
  it("opens only a page's own name, in its own directory", async () => {
    const directory = await mkdtemp(join(tmpdir(), "shape-fonts-"));
    try {
      await writeFile(join(directory, "notosansjp-400-0.bin"), page({}));
      await writeFile(join(directory, "secret.txt"), "no");
      const read = fontDirectoryReader(directory);
      assert.ok((await read("notosansjp-400-0.bin")).byteLength > 0);
      for (const name of [
        "secret.txt",
        "../notosansjp-400-0.bin",
        "sub/notosansjp-400-0.bin",
        "https://example.com/notosansjp-400-0.bin",
        join(directory, "notosansjp-400-0.bin"),
        "notosansjp-400-0.bin\n",
      ])
        await assert.rejects(read(name), /not a font page/, name);
      await assert.rejects(
        read("notosansjp-400-1.bin"),
        /not found in /,
        "a page that is not there",
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("the example, with the pages the site ships", () => {
  it("builds solid Japanese lettering with no warning", async () => {
    const fonts = await fontDirectoryLoader(PAGES_DIR)(EXAMPLE);
    assert.deepEqual(Object.keys(fonts).sort(), [
      "Noto Sans JP",
      "Noto Sans JP 700",
    ]);
    for (const char of "桜さくら")
      assert.ok(fonts["Noto Sans JP 700"]?.[char]?.o, `an outline for ${char}`);
    const model = astToThreeJS(parseShapeScript(EXAMPLE), { fonts });
    assert.deepEqual(sceneInfoOf(model).warnings, []);
    assert.ok(shapeReportOf(model).triangles > 100);
  });

  it("is not drawn in that face without them, and says so", () => {
    const model = astToThreeJS(parseShapeScript(EXAMPLE));
    assert.ok(
      sceneInfoOf(model).warnings.some((warning) =>
        warning.includes("`font` is not rendered"),
      ),
    );
  });
});

describe("the still's fonts", () => {
  const options: RenderShapeScriptStillOptions = {
    script: EXAMPLE,
    width: 320,
    height: 240,
    lighting: "default",
    zoom: 1,
  };

  it("are none by default: the request is the one it was", async () => {
    assert.equal(await stillFontsOf(EXAMPLE, undefined), undefined);
    assert.deepEqual(stillRequestOf(options), {
      script: EXAMPLE,
      width: 320,
      height: 240,
      lighting: "default",
      zoom: 1,
    });
    assert.ok(!("fonts" in stillRequestOf(options, undefined)));
  });

  it("are asked of the caller's loader once, and handed to the page as data", async () => {
    const asked: string[] = [];
    const loaded = await fontDirectoryLoader(PAGES_DIR)(EXAMPLE);
    const fonts = await stillFontsOf(EXAMPLE, (script) => {
      asked.push(script);
      return Promise.resolve(loaded);
    });
    assert.deepEqual(asked, [EXAMPLE]);
    assert.ok(fonts);
    const request = stillRequestOf({ ...options, time: 1 }, fonts);
    assert.equal(request.time, 1);
    const served = await assetFor(
      "https://shapescript.invalid/still.json",
      "<html>",
      stillAssets(request, "/* the page */"),
      "/nowhere",
    );
    const read = JSON.parse(served?.body ?? "") as typeof request;
    assert.deepEqual(read.fonts, JSON.parse(JSON.stringify(loaded)));
    // What the page then does with it: the same build, from the same data.
    const model = astToThreeJS(parseShapeScript(read.script), {
      fonts: read.fonts,
    });
    assert.deepEqual(sceneInfoOf(model).warnings, []);
  });

  it("are left out where the loader found the script needs none", async () => {
    assert.equal(
      await stillFontsOf("cube", fontDirectoryLoader(PAGES_DIR)),
      undefined,
    );
  });

  it("fail the call, by name, where they cannot be loaded", async () => {
    await assert.rejects(
      stillFontsOf(EXAMPLE, fontDirectoryLoader(join(PAGES_DIR, "absent"))),
      /The still's fonts could not be loaded: Cannot load font "Noto Sans JP" \(notosansjp-\d+-\d+\.bin\): not found in /,
    );
  });

  it("refuse a loader's answer that is not faces", async () => {
    const bad: unknown[] = [
      null,
      "Noto Sans JP",
      { "Noto Sans JP": "glyphs" },
      { "Noto Sans JP": { あ: { ha: "1" } } },
      { "Noto Sans JP": { あ: { ha: 1, o: "</script>" } } },
      { "Noto Sans JP": { ああ: { ha: 1 } } },
      Object.fromEntries(
        Array.from({ length: 9 }, (_, i) => [`Face ${i}`, {}]),
      ),
    ];
    for (const answer of bad)
      await assert.rejects(
        stillFontsOf(EXAMPLE, () => Promise.resolve(answer as never)),
        /font loader/,
        JSON.stringify(answer),
      );
    // A copy on objects with no prototype: a face named as a property of
    // Object is a face and nothing else.
    const faces = checkedFontFaces(
      JSON.parse('{"__proto__":{"a":{"ha":1}},"toString":{}}'),
    );
    assert.deepEqual(Object.keys(faces).sort(), ["__proto__", "toString"]);
    assert.equal(Object.getPrototypeOf(faces), null);
  });
});

describe("the font module", () => {
  it("has no way to the network in it", () => {
    const source = readFileSync(
      join(PACKAGE_DIR, "src", "render", "fonts.ts"),
      "utf8",
    );
    assert.doesNotMatch(source, /\bfetch\s*\(|https?:\/\/|XMLHttpRequest/);
  });
});
