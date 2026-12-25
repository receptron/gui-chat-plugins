import { it } from "node:test";
import assert from "node:assert/strict";
import { parseShapeScript, partDirectives } from "../src/core/index";

const terrain = (lines: string) =>
  `terrain {\n heightMap "height.f32"\n surfaceMap "surface.u8"\n${lines}\n}`;
const sceneOnly = (source: string) => partDirectives(source).sceneOnly;

it("takes a terrain's surface water for a style, not a scene's water", () => {
  const hole = `export define Hole {\n${terrain(" surface 9 water\n surface 4 green")}\n}`;
  parseShapeScript(hole);
  const { exports, sceneOnly: whole } = partDirectives(hole);
  assert.equal(whole, false);
  assert.equal(exports.length, 1);
  assert.equal(sceneOnly(exports[0]?.block ?? "water {}"), false);
  // Any ID a terrain takes, at the root, on one line, with a comment after.
  for (const id of [0, 3, 9, 255])
    assert.equal(sceneOnly(terrain(` surface ${id} water`)), false);
  assert.equal(sceneOnly("terrain { surface 9 water }"), false);
  assert.equal(sceneOnly(terrain(" surface 9 water // the pond")), false);
  assert.equal(
    sceneOnly(terrain(" surface 9 water\n surface 12 water")),
    false,
  );
});

it("still reports a scene's water beside or inside a terrain", () => {
  for (const source of [
    "water {\n level 0\n}",
    `${terrain(" surface 9 water")}\nwater {\n level 0\n}`,
    "define Surf water {\n level 0\n}\nwater Surf {}",
    terrain(" surface 9 water\n water {\n }"),
    terrain(" surface 9 water\n water"),
    terrain(' surface 9 water\n texture "other.png"'),
    `${terrain(" surface 9 water")}\ncamera {\n}`,
  ])
    assert.equal(sceneOnly(source), true, source);
});

it("still reports a malformed surface line", () => {
  for (const line of [
    "surface water",
    "surface 9 water water",
    "surface 9 water {",
    "surface 9 green water",
    "surface 256 water",
    "surface -9 water",
    "surface 1.5 water",
    "surface 9\n water",
    "surface nine water",
    "heightMap 9 water",
    "bunkerDepth 0.3 surface 9 water",
  ])
    assert.equal(sceneOnly(terrain(" " + line)), true, line);
});

it("still reports the same words outside a terrain's own braces", () => {
  for (const source of [
    "surface 9 water",
    "grass {\n surface 9 water\n}",
    "group {\n surface 9 water\n}",
    "terrain\nsurface 9 water",
    "terrain 1 {\n surface 9 water\n}",
    "terrains {\n surface 9 water\n}",
    "print terrain {\n surface 9 water\n}",
    "terrain {\n group {\n surface 9 water\n }\n}",
    "terrain {\n}\nsurface 9 water",
    "define terrain {\n cube\n}\nterrain {\n surface 9 water\n}",
  ])
    assert.equal(sceneOnly(source), true, source);
  // In a string it never was a scene's water.
  assert.equal(sceneOnly('print "terrain { water }"'), false);
});
