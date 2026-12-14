// The picture of a model, drawn without a browser: that it shows what is
// where, which is all it is for.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { astToThreeJS, parseShapeScript } from "@gui-chat-plugin/shapescript";
import {
  CHECK_TOOL,
  LOOKS,
  PRESENT_TOOL,
  encodePng,
  renderSheet,
  serve,
  sheetPixels,
  type ToolResult,
} from "../src/index";

const TILE = { tileWidth: 64, tileHeight: 64, samples: 1 };
const sheetOf = (script: string) => {
  const sheet = sheetPixels(astToThreeJS(parseShapeScript(script)), TILE);
  assert.ok(sheet);
  return sheet;
};

/** The colour at a place in one of the four views, by tile and by pixel. */
const at = (
  sheet: { pixels: Uint8Array; width: number },
  tile: number,
  x: number,
  y: number,
): number[] => {
  const left = (tile % 2) * (TILE.tileWidth + 1) + x;
  const top = Math.floor(tile / 2) * (TILE.tileHeight + 1) + y;
  const cell = (top * sheet.width + left) * 3;
  return [...sheet.pixels.subarray(cell, cell + 3)];
};
const isRed = ([r = 0, g = 0, b = 0]: number[]) => r > 100 && g < 60 && b < 60;
const isBlue = ([r = 0, g = 0, b = 0]: number[]) => b > 100 && r < 60 && g < 60;

// A red cube at -X and a blue one at +X, apart along X alone.
const PAIR = `cube {
    position -2 0 0
    color 1 0 0
}
cube {
    position 2 0 0
    color 0 0 1
}`;

describe("the picture", () => {
  it("has four views, and says which is which", () => {
    assert.equal(LOOKS.length, 4);
    const sheet = sheetOf(PAIR);
    assert.equal(sheet.width, 129);
    assert.equal(sheet.height, 129);
  });

  it("puts +X to the right from the front and from above", () => {
    const sheet = sheetOf(PAIR);
    // The cubes are 4 apart in a ball of radius 2.6, drawn 11 pixels to the
    // unit: their middles are 22 pixels either side of the tile's.
    for (const tile of [1, 3]) {
      assert.ok(isRed(at(sheet, tile, 10, 32)), `tile ${tile} left is red`);
      assert.ok(isBlue(at(sheet, tile, 54, 32)), `tile ${tile} right is blue`);
    }
  });

  it("shows the nearer part from the side: blue, at +X, hides red", () => {
    const sheet = sheetOf(PAIR);
    assert.ok(isBlue(at(sheet, 2, 32, 32)));
  });

  it("puts +Y up and +Z down the top view", () => {
    const sheet = sheetOf(`cube {
    position 0 2 0
    color 1 0 0
}
cube {
    position 0 -2 0
    color 0 0 1
}`);
    assert.ok(isRed(at(sheet, 1, 32, 10)), "front: +Y is up");
    assert.ok(isBlue(at(sheet, 1, 32, 54)));
    const deep = sheetOf(`cube {
    position 0 0 2
    color 1 0 0
}
cube {
    position 0 0 -2
    color 0 0 1
}`);
    assert.ok(isRed(at(deep, 3, 32, 54)), "top: +Z is down the picture");
    assert.ok(isBlue(at(deep, 3, 32, 10)));
    assert.ok(isRed(at(deep, 2, 10, 32)), "side: +Z is to the left");
  });

  it("shows a part that is turned as turned", () => {
    // A long bar along X, and the same turned a quarter turn about Y: from
    // the front the first is wide and the second is seen end on.
    const wide = (script: string) => {
      const sheet = sheetOf(script);
      let count = 0;
      for (let x = 0; x < TILE.tileWidth; x++)
        if (isRed(at(sheet, 1, x, 32))) count++;
      return count;
    };
    const along = wide("cube {\n    size 6 1 1\n    color 1 0 0\n}");
    const turned = wide(
      "cube {\n    size 6 1 1\n    orientation 0 0.5 0\n    color 1 0 0\n}",
    );
    assert.ok(along > 40, `along X it is wide (${along})`);
    assert.ok(turned < 16, `turned it is narrow (${turned})`);
  });

  it("is nothing for a model with no mesh", async () => {
    const group = astToThreeJS(
      parseShapeScript("path {\n    point 0 0\n    point 1 0\n}"),
    );
    assert.equal(sheetPixels(group), null);
    assert.equal(await renderSheet(group), null);
  });

  it("is given up when the pixels to try are too many, however few the triangles", () => {
    // Two hundred faces one behind another: 2,400 triangles, each most of a view.
    const group = astToThreeJS(
      parseShapeScript(
        "for i in 1 to 200 {\n    cube {\n        size 4\n    }\n}",
      ),
    );
    assert.ok(sheetPixels(group, TILE), "drawn within the usual budget");
    assert.equal(
      sheetPixels(group, { ...TILE, mostPixelTests: 100_000 }),
      null,
    );
  });

  it("is a PNG that reads back as the pixels written", async () => {
    const pixels = Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 8, 7]);
    const png = await encodePng(pixels, 2, 2);
    assert.deepEqual(
      [...png.subarray(0, 8)],
      [137, 80, 78, 71, 13, 10, 26, 10],
    );
    const view = new DataView(png.buffer);
    assert.equal(view.getUint32(16), 2);
    assert.equal(view.getUint32(20), 2);
    // IHDR is 25 bytes after the signature; IDAT's data follows its 8 of header.
    const length = view.getUint32(33);
    const raw = inflateSync(png.subarray(41, 41 + length));
    assert.deepEqual(
      [...raw],
      [0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 9, 8, 7],
    );
  });
});

describe("the picture in a tool's answer", () => {
  const call = async (name: string, args: unknown): Promise<ToolResult> => {
    const response = await serve(
      new Request("https://shapes.example/mcp", {
        method: "POST",
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      }),
      { view: async () => "" },
    );
    return ((await response.json()) as { result: ToolResult }).result;
  };

  for (const tool of [CHECK_TOOL, PRESENT_TOOL])
    it(`comes with ${tool}, after the words that say what it shows`, async () => {
      const result = await call(tool, { title: "Pair", script: PAIR });
      assert.deepEqual(
        result.content.map((part) => part.type),
        ["text", "image"],
      );
      const [words, picture] = result.content;
      assert.ok(words?.type === "text" && /four views/.test(words.text));
      assert.ok(picture?.type === "image");
      assert.equal(picture.mimeType, "image/png");
      assert.equal(atob(picture.data).slice(1, 4), "PNG");
    });

  it("says what it left out of this model, and nothing of a model it shows whole", async () => {
    const plain = (await call(CHECK_TOOL, { script: PAIR })).content[0];
    assert.ok(plain?.type === "text");
    assert.doesNotMatch(plain.text, /Not in this picture/);
    const staged = `camera {\n    position 3 2 4\n}\nlight {\n    orientation 0 0.2 0.1\n}\nmaterial wood\ncube\nmaterial glass\nsphere { position 2 0 0 }`;
    const words = (await call(CHECK_TOOL, { script: staged })).content[0];
    assert.ok(words?.type === "text");
    const line = words.text
      .split("\n")
      .find((one) => one.startsWith("Not in this picture"));
    for (const said of [
      "the script's `camera`",
      "the script's `light`",
      "wood grain on 1 material",
      "`opacity` below 1 on 1 material",
    ])
      assert.ok(line?.includes(said), `${said} in: ${line}`);
    assert.ok(!line?.includes("noise"), line);
  });

  it("is not asked to be looked at where there is none", async () => {
    const lines = "path {\n    point 0 0\n    point 1 0\n}";
    for (const tool of [CHECK_TOOL, PRESENT_TOOL]) {
      const result = await call(tool, { title: "Line", script: lines });
      assert.deepEqual(
        result.content.map((part) => part.type),
        ["text"],
      );
      const words = result.content[0];
      assert.ok(words?.type === "text");
      assert.match(words.text, /No picture came with this answer/);
      assert.doesNotMatch(words.text, /Look at the picture/);
    }
  });

  it("does not come with a script that does not build", async () => {
    const result = await call(PRESENT_TOOL, { title: "x", script: "cube {" });
    assert.deepEqual(
      result.content.map((part) => part.type),
      ["text"],
    );
  });
});

describe("a shared model's card", () => {
  it("fills a wide card with a long model, and has none for no surface", async () => {
    const { renderCard } = await import("../src/render");
    const THREE = await import("three");
    const long = new THREE.Mesh(
      new THREE.BoxGeometry(10, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xff0000 }),
    );
    const png = await renderCard(long, { width: 120, height: 63, samples: 1 });
    assert.ok(png);
    assert.deepEqual([...png.subarray(0, 4)], [137, 80, 78, 71]);
    const header = new DataView(png.buffer, 16, 8);
    assert.deepEqual([header.getUint32(0), header.getUint32(4)], [120, 63]);
    // Red reaches near both sides of the card: the model was fitted to it.
    const raw = inflateSync(png.subarray(41, png.length - 16));
    const redAt = (x: number, y: number): boolean => {
      const at = y * (120 * 3 + 1) + 1 + x * 3;
      return (raw[at] ?? 0) > (raw[at + 2] ?? 0) + 40;
    };
    const reds = [...Array(120).keys()].filter((x) =>
      [...Array(63).keys()].some((y) => redAt(x, y)),
    );
    assert.ok((reds[0] ?? 99) < 14, `leftmost red at ${reds[0]}`);
    assert.ok((reds.at(-1) ?? 0) > 105, `rightmost red at ${reds.at(-1)}`);
    assert.equal(await renderCard(new THREE.Group()), null);
  });
});
