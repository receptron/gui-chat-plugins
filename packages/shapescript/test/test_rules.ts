import { it } from "node:test";
import assert from "node:assert/strict";
import {
  parseShapeScript,
  partDirectives,
  linkParts,
} from "../src/shapescript/parser";
import { sceneOf } from "../src/cli/check";
const rules = `export define Grove scatter {
 count 8
 seed 42
 turn .5
 size .5 1
}
export define Rise motion {
 duration 3
 steps 60
 motion position 0 .2*sin(2*pi*time) 0
}
export define Flock behavior {
 alignment 2
 steer guide 3 0 0 1 2
}`;
const placed = `scatter {
 pattern Trees
 density 2
 surface {cube {}}
 sphere {size .02}
}`;
const script = `import "demo/grove@1.0" as Trees
import "demo/rise@1.0" as FloatUp
import "demo/flock@1.0" as Follow
${placed}
animate {
 motion FloatUp
 sphere {}
}
define Dart {cube {size .03}}
swarm Flight {
 model Dart
 count 10
 behavior Follow
 alignment 1
}`;
it("round trips all rule kinds with aliases, local overrides and no geometry in the rules", () => {
  const parts = partDirectives(rules).exports;
  assert.deepEqual(
    parts.map((p) => p.rule),
    ["scatter", "motion", "behavior"],
  );
  const linked = linkParts(
    script,
    new Map(
      parts.map((p) => ["demo/" + p.name.toLowerCase() + "@1.0", p.block]),
    ),
  );
  const ast = parseShapeScript(linked);
  const scatter = ast.find((n) => n.type === "scatter");
  assert.ok(scatter && scatter.density && !scatter.count);
  assert.deepEqual(scatter.seed, { type: "number", value: 42 });
  const swarm = ast.find((n) => n.type === "swarm");
  assert.deepEqual(swarm?.alignment?.value, { type: "number", value: 1 });
  assert.equal(swarm?.steer?.length, 1);
  assert.ok(sceneOf(linked).duration >= 3);
});
it("rejects unsupported fields, outside dependencies and incompatible use", () => {
  for (const rule of [
    "scatter { count 8\n cube {} }",
    "scatter { density 1\n count 8 }",
    "scatter { count 1.5 }",
    "motion { key 1 size 1\n key 0 size 1 }",
    "motion { key 0 position external 0 0\n key 1 position 0 0 0 }",
    "motion {cube {}}",
    "behavior {model Fish}",
    "behavior {cohesion -1}",
    'behavior {steer flee "predator" 2 3}',
    "behavior {cohesion external}",
  ]) {
    assert.throws(() => parseShapeScript("export define Rule " + rule), rule);
  }
  assert.throws(
    () => parseShapeScript(rules + "\nscatter {pattern Flock}"),
    /scatter rule/,
  );
  assert.throws(
    () => parseShapeScript(rules + "\nanimate {motion Rise\n key 0 size 1}"),
    /single motion/,
  );
});
