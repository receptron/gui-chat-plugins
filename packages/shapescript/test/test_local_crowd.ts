import { it } from "node:test";
import assert from "node:assert/strict";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  ShapeScriptLimitError,
} from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import { windDraftOf, setGustExposure } from "../src/shapescript/vegetation";

function scene(count: number, duration: number, name = "School") {
  return `swarm ${name} {
 model Dart
 count ${count}
 spawn box(70 30 20)
 duration ${duration}
}
`;
}
function build(source: string, localCrowd = false) {
  return astToThreeJS(parseShapeScript("define Dart { cube {} }\n" + source), {
    localCrowd,
  });
}
it("keeps the shared 500 limit and requires host opt-in for larger local schools", () => {
  assert.throws(() => build(scene(501, 1)), ShapeScriptLimitError);
  const model = build(scene(10000, 1), true);
  disposeObject3D(model);
  assert.throws(() => build(scene(10001, 0.1), true), ShapeScriptLimitError);
  assert.throws(() => build(scene(10000, 1.1), true), /member-seconds/);
  assert.throws(
    () => build(scene(500, 20) + scene(20, 1, "Other"), true),
    /member-seconds/,
  );
});

it("keeps root-dependent wind shelter on CPU", () => {
  const root = astToThreeJS(
    parseShapeScript(`grass {
 count 1000
 wind .5
 gust .7
 duration 1
}`),
  );
  let drafts = 0;
  root.traverse((node) => {
    if (!windDraftOf(node)) return;
    drafts++;
    setGustExposure(node, () => 0.6);
    assert.equal(windDraftOf(node), undefined);
  });
  assert.equal(drafts, 1);
  disposeObject3D(root);
});
