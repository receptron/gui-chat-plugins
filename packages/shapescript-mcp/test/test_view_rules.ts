import { it } from "node:test";
import assert from "node:assert/strict";
import { expandViewImports, scriptDigest } from "../src/view/imports";
import { linkParts, parseShapeScript } from "@gui-chat-plugin/shapescript";

it("validates pinned rule kinds and resolves independent aliases in the View", async () => {
  const entries = [
    ["scatter", "scatter { count 8 }", "Grove"],
    [
      "motion",
      "motion { key 0 position 0 0 0\n key 1 position 0 1 0 }",
      "Rise",
    ],
    [
      "sound",
      String.raw`sound { score "{\"format\":\"jinglescript/1\",\"tempo\":60,\"length\":{\"seconds\":0.25},\"master\":{\"reverb\":\"none\"},\"instruments\":{\"tap\":{\"kind\":\"sfx\",\"blocks\":[{\"noise\":\"pink\",\"decay\":0.1}]}},\"tracks\":[{\"instrument\":\"tap\",\"notes\":[{\"at\":0}]}]}" }`,
      "Tap",
    ],
    ["behavior", "behavior { cohesion .9 }", "Flock"],
  ] as const;
  const source =
    entries
      .map(([kind, , name]) => `import "demo/${kind}@1.0" as ${name}`)
      .join("\n") +
    `\nscatter { pattern Grove
 surface { cube {} }
 sphere { size .05 } }
animate { motion Rise
 cube {} }
define Dart { cube { size .05 } }
swarm Flight { model Dart
 behavior Flock }
sound Tap { time 0 }`;
  const blocks = new Map(
    entries.map(([kind, block]) => ["demo/" + kind + "@1.0", block]),
  );
  const expected = linkParts(source, blocks);
  const plan = {
    catalog: "https://example.org/api/mulmo3d/parts",
    slots: {},
    prefix: "",
    length: expected.length,
    digest: await scriptDigest(expected),
  };
  const run = (wrong?: string) =>
    expandViewImports(source, plan, async (input) => {
      const ref = new URL(String(input)).searchParams.get("ref") ?? "";
      const kind = ref.split("/")[1]?.split("@")[0];
      return Response.json({
        kind: kind === wrong ? "shape" : kind,
        block: blocks.get(ref),
      });
    });
  const linked = await run();
  assert.equal(linked, expected);
  parseShapeScript(linked);
  for (const [kind] of entries)
    await assert.rejects(run(kind), /Could not load pinned part/);
});
