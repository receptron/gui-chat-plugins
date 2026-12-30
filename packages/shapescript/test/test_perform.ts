import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseShapeScript,
  linkParts,
  partDirectives,
} from "../src/shapescript/parser";
import { buildScene } from "../src/cli/check";
import { animationOf } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";

it("a pinned acting rule animates two independent actors", (t) => {
  const sample = readFileSync(
    new URL("../demos/acting/Encounter.shape", import.meta.url),
    "utf8",
  );
  const part = partDirectives(sample).exports[0];
  assert.ok(part);
  assert.equal(part.rule, "motion");
  const linked = linkParts(
    'import "demo/greeting@1.0" as React\nrig anime { perform React }\nrig anime { height 1.4\nperform React }',
    new Map([["demo/greeting@1.0", part.block]]),
  );
  const m = buildScene(linked);
  t.after(() => disposeObject3D(m));
  assert.equal(animationOf(m)?.duration, 6);
});
it("acting is isolated from transform rules and rejects duplicate channels or unbound inputs", () => {
  const preset = "define Act motion { face { key 0 expression smile } }\n";
  for (const src of [
    "animate { motion Act\ncube {} }",
    "rig anime { perform Act\n perform Act }",
    "rig humanoid {perform Act}",
    "rig anime {face {blink none}\n perform Act}",
    "define Other motion { life {seed someInput} }",
    "define Other motion { face {key 0 expression happy weight 2} }",
    "define Other motion { dance {hold beats 1}\n cube {} }",
  ])
    assert.throws(() => parseShapeScript(preset + src));
});
