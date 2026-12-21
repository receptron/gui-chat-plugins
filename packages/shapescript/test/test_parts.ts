import { it } from "node:test";
import assert from "node:assert/strict";
import { Mesh } from "three";
import {
  parseShapeScript,
  linkParts,
  partDirectives,
} from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

it("parts evaluate options in the caller and keep helper definitions private", () => {
  const ref = "alice/cart@1.0";
  const block = `{
 option paint #ffffff
 define width 2
 cube {
 size width
 color paint
 }
}`;
  const script = linkParts(
    `define width 5
define redPaint #ff0000
import "${ref}" as Cart
Cart {
 paint redPaint
 position 2 0 0
}
Cart { paint #0000ff }
cube { size width }`,
    new Map([[ref, block]]),
  );
  const colors: number[] = [];
  astToThreeJS(parseShapeScript(script)).traverse((m) => {
    if (m instanceof Mesh) colors.push(m.material.color.getHex());
  });
  assert.deepEqual(colors.slice(0, 2), [0xff0000, 0x0000ff]);
  assert.throws(
    () => parseShapeScript(script + "\ndefine Cart { sphere }"),
    /Duplicate part/,
  );
  assert.throws(
    () => astToThreeJS(parseShapeScript(script + "\nCart { typo 1 }")),
    /option|typo/,
  );
});
it("links nested imports only in executable text", () => {
  const source =
    '// import "ignored" as D\nexport define Car {\n import "alice/wheel@1.0" as Wheel\n Wheel\n}\nCar';
  const parts = new Map([["alice/wheel@1.0", '{ sphere { name "}" } }']]);
  const linked = linkParts(source, parts);
  assert.equal(partDirectives(linked).imports.length, 0);
  assert.equal(partDirectives(linked).exports.length, 1);
  assert.match(
    partDirectives(linked).exports[0]?.block ?? "",
    /part define Wheel/,
  );
  astToThreeJS(parseShapeScript(linked));
});
