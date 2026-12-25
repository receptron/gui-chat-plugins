// The picture of a model, drawn without a browser: that it shows what is
// where, which is all it is for. The drawing is kept as a utility: no tool's
// answer carries a picture, and the tests of the answers say so.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import * as THREE from "three";
import {
  astToThreeJS,
  parseShapeScript,
  testPatternTexture,
} from "@gui-chat-plugin/shapescript";
import {
  APPROXIMATE_LABEL,
  CHECK_TOOL,
  LOOKS,
  MOST_REDUCED_SHEET_TRIANGLES,
  MOST_SAMPLED_SHEET_TRIANGLES,
  MOST_SAMPLE_GROWTH,
  MOST_SHEET_TRIANGLES,
  PRESENT_TOOL,
  REDUCED_SHEET_TRIANGLES,
  SHEET_CAPTION,
  encodePng,
  renderSheet,
  serve,
  sheetPixels,
  type McpEnv,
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

describe("the picture of a heavy model (PREVIEWS.md)", () => {
  /** Rows the label's band takes above the views, on a sheet this narrow. */
  const BAND_ROWS = 13;
  const isBand = ([r = 0, g = 0, b = 0]: number[]) =>
    r > 200 && g > 130 && b < 80;
  /** A triangle count with no vertices to speak of: every index is 0. */
  const countOnly = (triangles: number) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(9), 3),
    );
    const index = new Uint32Array(triangles * 3);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  };
  /** A red ball of 430,560 triangles at -X and a blue box of 12 at +X. */
  const heavyPair = () => {
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(1, 720, 300),
      new THREE.MeshStandardMaterial({ color: 0xff0000 }),
    );
    ball.position.x = -2;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.MeshStandardMaterial({ color: 0x0000ff }),
    );
    box.position.x = 2;
    return new THREE.Group().add(ball, box);
  };

  it("leaves a model within the limits as it was: no band, no flag", () => {
    const sheet = sheetOf(PAIR);
    assert.equal(sheet.approximate, undefined);
    assert.equal(sheet.height, 129);
    assert.ok(!isBand(at(sheet, 0, 0, 0)));
  });

  it("draws one over the triangle limit from a sample, and labels it", () => {
    const group = heavyPair();
    const sheet = sheetPixels(group, TILE);
    assert.ok(sheet, "drawn, where there was no picture");
    assert.deepEqual(sheet.approximate, { stride: 2, divide: 1, samples: 1 });
    assert.equal(sheet.width, 129);
    assert.equal(sheet.height, 129 + BAND_ROWS);
    assert.ok(isBand([...sheet.pixels.subarray(0, 3)]), "the band is amber");
    // Its letters are written in it.
    let inked = 0;
    for (let k = 0; k < sheet.width * BAND_ROWS; k++)
      if ((sheet.pixels[k * 3] ?? 255) < 80) inked++;
    assert.ok(inked > 150, `the label is written (${inked} dots)`);
    // The front view, below the band: the ball is where it stands and mostly
    // closed (a sample has pinholes), and the box, kept whole, has none.
    const front = (x: number, y: number) => at(sheet, 1, x, y + BAND_ROWS);
    let red = 0;
    let blue = 0;
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        if (isRed(front(14 + dx, 32 + dy))) red++;
        if (isBlue(front(50 + dx, 32 + dy))) blue++;
      }
    assert.ok(red >= 50, `the ball is red where it is (${red} of 81)`);
    assert.equal(blue, 81, "the box is whole");
    // The same model gives the same picture.
    const again = sheetPixels(group, TILE);
    assert.ok(again);
    assert.equal(Buffer.compare(sheet.pixels, again.pixels), 0);
  });

  it("keeps the hard limit: past 3,200,000 triangles, no picture", async () => {
    assert.equal(MOST_SHEET_TRIANGLES, 400_000);
    assert.equal(MOST_SAMPLED_SHEET_TRIANGLES, 3_200_000);
    const past = countOnly(MOST_SAMPLED_SHEET_TRIANGLES + 1);
    assert.equal(sheetPixels(past, TILE), null);
    assert.equal(await renderSheet(past, TILE), null);
  });

  it("samples as before up to 1,600,000, and less of the model past it", () => {
    assert.equal(REDUCED_SHEET_TRIANGLES, 1_600_000);
    assert.equal(MOST_REDUCED_SHEET_TRIANGLES, 100_000);
    const asked = { ...TILE, samples: 2 };
    // At the old limit: a quarter of the triangles, at the samples asked.
    const before = sheetPixels(countOnly(REDUCED_SHEET_TRIANGLES), asked);
    assert.deepEqual(before?.approximate, { stride: 4, divide: 1, samples: 2 });
    // One past it: 100,000 at most, at one sample a pixel whatever was asked.
    const past = sheetPixels(countOnly(REDUCED_SHEET_TRIANGLES + 1), asked);
    assert.deepEqual(past?.approximate, { stride: 17, divide: 1, samples: 1 });
    const most = sheetPixels(countOnly(MOST_SAMPLED_SHEET_TRIANGLES), asked);
    assert.deepEqual(most?.approximate, { stride: 32, divide: 1, samples: 1 });
  });

  it("draws the benchmark: 36,000 meshes of 3,168,000 triangles", () => {
    // A wall of 200 × 180 tiles of 88 triangles each, the left half red and
    // the right half blue, facing the front view.
    const tile = new THREE.PlaneGeometry(1, 1, 4, 11);
    assert.equal((tile.index?.count ?? 0) / 3, 88);
    const red = new THREE.MeshStandardMaterial({ color: 0xff0000 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x0000ff });
    const wall = new THREE.Group();
    for (let row = 0; row < 180; row++)
      for (let column = 0; column < 200; column++) {
        const mesh = new THREE.Mesh(tile, column < 100 ? red : blue);
        mesh.position.set(column - 99.5, row - 89.5, 0);
        wall.add(mesh);
      }
    assert.equal(wall.children.length, 36_000);
    const sheet = sheetPixels(wall, { ...TILE, samples: 2 });
    assert.ok(sheet, "drawn, where there was no picture");
    // 99,000 triangles drawn, of 3,168,000.
    assert.deepEqual(sheet.approximate, { stride: 32, divide: 1, samples: 1 });
    assert.equal(sheet.height, 129 + BAND_ROWS);
    assert.ok(isBand([...sheet.pixels.subarray(0, 3)]));
    // The front view: the wall is 44 pixels wide and 39 high about the
    // middle. Each half is its own colour where it stands, with the gaps of
    // a sample whose growth is capped, and none of the other's.
    const front = (x: number, y: number) => at(sheet, 1, x, y + BAND_ROWS);
    const seen = { leftRed: 0, leftBlue: 0, rightRed: 0, rightBlue: 0 };
    for (let y = 14; y <= 50; y++)
      for (let dx = 0; dx < 19; dx++) {
        if (isRed(front(12 + dx, y))) seen.leftRed++;
        if (isBlue(front(12 + dx, y))) seen.leftBlue++;
        if (isRed(front(34 + dx, y))) seen.rightRed++;
        if (isBlue(front(34 + dx, y))) seen.rightBlue++;
      }
    const cells = 37 * 19;
    assert.ok(seen.leftRed > cells / 5, `red at -X (${seen.leftRed})`);
    assert.ok(seen.rightBlue > cells / 5, `blue at +X (${seen.rightBlue})`);
    assert.equal(seen.leftBlue, 0);
    assert.equal(seen.rightRed, 0);
    // Nothing is drawn outside the wall: no triangle grew across the view.
    for (let x = 0; x < TILE.tileWidth; x++)
      for (const y of [2, 61]) assert.deepEqual(front(x, y), [150, 158, 170]);
  });

  it("grows a kept triangle no more than the cap, however many it stands for", () => {
    // A red mesh whose first triangle (the one kept) has legs of 3, a blue
    // bar that frames the view (kept whole), and the count that makes the
    // stride 32: uncapped, the triangle would be grown by √32.
    assert.ok(MOST_SAMPLE_GROWTH ** 2 < 32);
    const corners = new Float32Array(65 * 9);
    corners.set([0, 0, 0, 3, 0, 0, 0, 3, 0]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(corners, 3));
    const big = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ color: 0xff0000 }),
    );
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(40, 0.2, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x0000ff }),
    );
    bar.position.y = -10;
    const group = new THREE.Group().add(big, bar, countOnly(3_100_000));
    const sheet = sheetPixels(group, TILE);
    assert.ok(sheet);
    assert.equal(sheet.approximate?.stride, 32);
    let red = 0;
    for (let y = 0; y < TILE.tileHeight; y++)
      for (let x = 0; x < TILE.tileWidth; x++)
        if (isRed(at(sheet, 1, x, y + BAND_ROWS))) red++;
    // Grown 4 times it has legs of 12, 16 pixels here: about 127 pixels.
    // Grown by √32 it would be about 237, and not grown about 8.
    assert.ok(red >= 95 && red <= 170, `the triangle covers ${red} pixels`);
  });

  it("leaves skinned meshes out past 1,600,000 triangles, unposed", () => {
    /** A red skinned box at -X, a blue box at +X, and a count. */
    const scene = (triangles: number) => {
      const geometry = new THREE.BoxGeometry(2, 2, 2);
      const vertices = geometry.getAttribute("position").count;
      geometry.setAttribute(
        "skinIndex",
        new THREE.Uint16BufferAttribute(new Array(vertices * 4).fill(0), 4),
      );
      geometry.setAttribute(
        "skinWeight",
        new THREE.Float32BufferAttribute(
          Array.from({ length: vertices * 4 }, (_, k) => (k % 4 ? 0 : 1)),
          4,
        ),
      );
      const skin = new THREE.SkinnedMesh(
        geometry,
        new THREE.MeshStandardMaterial({ color: 0xff0000 }),
      );
      skin.position.x = -2;
      const bone = new THREE.Bone();
      skin.add(bone);
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(2, 2, 2),
        new THREE.MeshStandardMaterial({ color: 0x0000ff }),
      );
      box.position.x = 2;
      const group = new THREE.Group().add(skin, box, countOnly(triangles));
      group.updateMatrixWorld(true);
      skin.bind(new THREE.Skeleton([bone]));
      return group;
    };
    const colours = (group: THREE.Object3D) => {
      const sheet = sheetPixels(group, TILE);
      assert.ok(sheet);
      let red = 0;
      let blue = 0;
      for (let y = 0; y < TILE.tileHeight; y++)
        for (let x = 0; x < TILE.tileWidth; x++) {
          const colour = at(sheet, 1, x, y + BAND_ROWS);
          if (isRed(colour)) red++;
          if (isBlue(colour)) blue++;
        }
      return { red, blue };
    };
    // Up to the old limit it is posed and drawn, as before.
    const posed = colours(scene(500_000));
    assert.ok(posed.red > 100, `the skinned box is drawn (${posed.red})`);
    assert.ok(posed.blue > 100, `and the plain one (${posed.blue})`);
    // Past it, only the plain one.
    const reduced = colours(scene(2_000_000));
    assert.equal(reduced.red, 0, "the skinned box is left out");
    assert.ok(reduced.blue > 100, `the plain one is drawn (${reduced.blue})`);
    // A model of nothing else has no picture, and no vertex of it is posed:
    // this one was never bound to a skeleton, and posing it would throw.
    const unbound = new THREE.SkinnedMesh(countOnly(2_000_000).geometry);
    assert.equal(sheetPixels(unbound, TILE), null);
  });

  it("does not sample for the card: that picture is whole or not drawn", async () => {
    const { renderCard } = await import("../src/render");
    const options = { width: 120, height: 63, samples: 1 };
    assert.equal(await renderCard(heavyPair(), options), null);
  });

  it("draws coarser, and says so, before it gives up for the pixels", () => {
    const group = astToThreeJS(
      parseShapeScript(
        "for i in 1 to 200 {\n    cube {\n        size 4\n    }\n}",
      ),
    );
    const options = { tileWidth: 64, tileHeight: 64, samples: 2 };
    const whole = sheetPixels(group, options);
    assert.ok(whole && !whole.approximate, "whole within the usual budget");
    // The budget is halved until there is no picture: between the whole
    // sheet and none come the coarser ones, in order, each labelled.
    const seen: string[] = [];
    let most = 150_000_000;
    for (let k = 0; k < 40; k++) {
      most = Math.floor(most / 2);
      const sheet = sheetPixels(group, { ...options, mostPixelTests: most });
      if (!sheet) {
        seen.push("none");
        break;
      }
      if (!sheet.approximate) {
        assert.equal(sheet.height, 129);
        assert.deepEqual(seen, [], "whole only before any coarser one");
        continue;
      }
      assert.equal(sheet.approximate.stride, 1, "every triangle is drawn");
      assert.equal(sheet.height, 129 + BAND_ROWS);
      assert.ok(isBand([...sheet.pixels.subarray(0, 3)]));
      // The cubes still fill the middle of the front view.
      const middle = at(sheet, 1, 32, 32 + BAND_ROWS);
      assert.notDeepEqual(middle, [150, 158, 170]);
      const { divide, samples } = sheet.approximate;
      const level = `${divide}/${samples}`;
      if (seen.at(-1) !== level) seen.push(level);
    }
    assert.deepEqual(seen, ["1/1", "2/1", "none"]);
  });

  it("is said in the words beside every picture", () => {
    assert.ok(SHEET_CAPTION.includes(APPROXIMATE_LABEL));
    assert.equal(APPROXIMATE_LABEL, "APPROXIMATE PREVIEW");
  });
});

describe("a tool's answer", () => {
  const view = async () => "";
  const call = async (
    name: string,
    args: unknown,
    env: McpEnv = { view },
  ): Promise<ToolResult> => {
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
      env,
    );
    return ((await response.json()) as { result: ToolResult }).result;
  };
  /** The words of an answer that is words alone, none of them of a picture
   *  that was drawn, is to be looked at or left something out. */
  const wordsAlone = (result: ToolResult, of: string): string => {
    assert.deepEqual(
      result.content.map((part) => part.type),
      ["text"],
      of,
    );
    const [words] = result.content;
    assert.ok(words?.type === "text");
    assert.ok(!words.text.includes(SHEET_CAPTION), of);
    assert.doesNotMatch(
      words.text,
      /four views|Look at the picture|Not in this picture|picture that comes|picture shows/i,
      of,
    );
    assert.ok(!words.text.includes(APPROXIMATE_LABEL), of);
    return words.text;
  };

  // A model with surfaces, one staged with what the sheet used to leave out,
  // and one of lines alone, which never had a picture.
  const STAGED = `camera {\n    position 3 2 4\n}\nlight {\n    orientation 0 0.2 0.1\n}\nmaterial wood\ncube\nmaterial glass\nsphere { position 2 0 0 }`;
  const LINES = "path {\n    point 0 0\n    point 1 0\n}";
  const SCRIPTS = [PAIR, STAGED, LINES];

  it(`has no picture from ${CHECK_TOOL}: the report, and that none was drawn`, async () => {
    for (const script of SCRIPTS) {
      const result = await call(CHECK_TOOL, { script });
      const words = wordsAlone(result, script);
      assert.match(words, /^The script builds\./, script);
      assert.match(
        words,
        /No picture came with this answer: this server draws none\. Go by the report, and do not say you looked at it\./,
        script,
      );
      assert.equal(result.structuredContent?.ok, true, script);
      assert.ok(result.structuredContent?.report, script);
      assert.equal(result._meta, undefined, script);
    }
  });

  it(`hands a script that stands alone to the view from ${PRESENT_TOOL}, read for its syntax only`, async () => {
    for (const script of SCRIPTS) {
      const result = await call(PRESENT_TOOL, { title: "Pair", script });
      assert.equal(result.isError, undefined, script);
      // The view is given the source as written, and nothing else.
      assert.deepEqual(result._meta, { shape: { title: "Pair", script } });
      assert.deepEqual(result.structuredContent, {
        title: "Pair",
        built: false,
      });
      const words = wordsAlone(result, script);
      assert.match(words, /^"Pair" was sent to the view as written\./, script);
      assert.match(words, /Only its syntax was read here\. It was not built/);
      assert.match(words, /Do not say it was built, checked or displayed/);
      assert.ok(words.includes(CHECK_TOOL), script);
      assert.doesNotMatch(words, /No picture came|triangles/, script);
    }
  });

  it(`builds a model with a file for ${PRESENT_TOOL}, and still draws no picture of it`, async () => {
    const script = 'texture "Earth.png"\nsphere';
    const result = await call(
      PRESENT_TOOL,
      { title: "Earth", script },
      { view, textures: { "Earth.png": testPatternTexture(64) } },
    );
    assert.equal(result.isError, undefined);
    const words = wordsAlone(result, script);
    assert.match(words, /^"Earth" was sent to the view\./);
    assert.match(words, /Textures: "Earth\.png" — drawn in the view/);
    assert.doesNotMatch(words, /Only its syntax was read/);
    // It was built here: the report, and the texture for the view.
    assert.ok(result.structuredContent?.report);
    assert.equal(result.structuredContent?.built, undefined);
    const shape = result._meta?.shape as {
      title?: string;
      script?: string;
      textures?: Record<string, unknown>;
    };
    assert.deepEqual([shape.title, shape.script], ["Earth", script]);
    assert.deepEqual(Object.keys(shape.textures ?? {}), ["Earth.png"]);
  });

  it("is words alone for a script that does not parse, and shows nothing", async () => {
    const result = await call(PRESENT_TOOL, { title: "x", script: "cube {" });
    assert.equal(result.isError, true);
    assert.equal(result._meta, undefined);
    assert.match(wordsAlone(result, "cube {"), /^The model was not shown/);
  });
});

describe("a shared model's card", () => {
  it("fills a wide card with a long model, and has none for no surface", async () => {
    const { renderCard } = await import("../src/render");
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
