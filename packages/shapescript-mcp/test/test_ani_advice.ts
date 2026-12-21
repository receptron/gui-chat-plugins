// The advice a check gives in its plain text, for a host that has only the
// guide and `check_shapescript` with a script.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CHECK_TOOL, GUIDE_TOOL, serve, type ToolResult } from "../src/index";
import { ARMS_DOWN } from "../src/aniAdvice";
import { VERIFIED_AVATARS } from "../src/motionEquivalence";

const env = { view: async () => "<!doctype html>" };

async function call(name: string, args: object): Promise<string> {
  const response = await serve(
    new Request("https://example.test/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
    env,
  );
  const { result } = (await response.json()) as { result: ToolResult };
  const [first] = result.content;
  assert.equal(first?.type, "text");
  return first?.type === "text" ? first.text : "";
}

const check = async (script: string): Promise<string> => {
  const said = await call(CHECK_TOOL, { script });
  assert.match(said, /^The script builds\./);
  return said;
};

const vrm = (name: string, ...lines: string[]): string =>
  [`vrm "${name}" {`, ...lines.map((line) => `    ${line}`), "}"].join("\n");

const arm = (side: string, roll: number): string[] => [
  `gesture bone "${side}UpperArm" start 0 duration 3 blend 0 {`,
  `    key 0 orientation ${roll} 0 0`,
  "}",
];

const MOUTH = ["face {", "    key 0 mouth a", "}"];
const OTHER = `avatars/0123456789abcdef/1.0.0/${"a".repeat(64)}.vrm`;
const HURDLE = /position 0 0\.14 0\.09/;

describe("Ani advice from check_shapescript", () => {
  it("gives the tested hurdle for a default half-speed Leap, before the show line", async () => {
    for (const name of ["Ani.vrm", ...VERIFIED_AVATARS.map(({ ref }) => ref)]) {
      const said = await check(vrm(name, 'motion "Leap.vrma" speed 0.5'));
      assert.match(said, HURDLE);
      assert.ok(said.indexOf("Advice:") < said.indexOf("Review the advice"));
      assert.match(said, /check it again before showing/);
    }
  });

  it("gives no Leap numbers once she is moved, repeated or not alone", async () => {
    const leap = vrm("Ani.vrm", 'motion "Leap.vrma" speed 0.5');
    for (const script of [
      vrm("Ani.vrm", "position 0 0 1", 'motion "Leap.vrma" speed 0.5'),
      vrm("Ani.vrm", "size 2", 'motion "Leap.vrma"'),
      vrm("Ani.vrm", 'motion "Leap.vrma" speed 0.5 repeat 2'),
      vrm("Ani.vrm", 'motion "Leap.vrma" speed 0.7'),
      `translate 0 0 1\n${leap}`,
      `${leap}\n${vrm("Ani.vrm", 'motion "Walk.vrma"')}`,
    ])
      assert.doesNotMatch(await check(script), HURDLE, script);
  });

  it("warns of the T pose and of arms raised overhead", async () => {
    assert.match(await check(vrm("Ani.vrm")), /T pose[\s\S]*-0\.44 0 0/);
    const raised = vrm("Ani.vrm", ...arm("right", 0.43), ...arm("left", -0.43));
    assert.match(await check(raised), /above her head/);
    const lowered = vrm(
      "Ani.vrm",
      ...arm("left", 0.44),
      ...arm("right", -0.44),
    );
    assert.doesNotMatch(await check(lowered), /Advice:/);
  });

  it("warns of a fast Talk and of silent mouth keys", async () => {
    const said = await check(
      vrm("Ani.vrm", 'motion "Talk.vrma" speed 1.57', ...MOUTH),
    );
    assert.match(said, /faster tempo \(not larger\)/);
    assert.match(said, /Mouth keys make no sound[\s\S]*audio/);
    const spoken = [
      "dialogue {",
      '    line "host" at 0 "こんにちは"',
      "}",
      vrm("Ani.vrm", 'name "host"', 'motion "Talk.vrma"', ...MOUTH),
    ].join("\n");
    assert.doesNotMatch(await check(spoken), /Advice:/);
  });

  it("says nothing of another avatar, or of what a comment writes", async () => {
    for (const script of [
      vrm(OTHER, ...MOUTH),
      vrm(OTHER, 'motion "Talk.vrma" speed 1.57'),
      vrm(OTHER, 'motion "Leap.vrma" speed 0.5'),
      '// vrm "Ani.vrm"\ncube',
      vrm("Ani.vrm", 'motion "Talk.vrma" // speed 1.57'),
    ])
      assert.doesNotMatch(await check(script), /Advice:/, script);
  });

  it("gives an arms-down example that builds as written", async () => {
    assert.doesNotMatch(ARMS_DOWN, /\bD\b/);
    const said = await check(vrm("Ani.vrm", ...ARMS_DOWN.split("\n")));
    assert.doesNotMatch(said, /Advice:|Not rendered/);
  });

  it("says conditionally that separate gestures raise her arms", async () => {
    const later = arm("right", 0.43).map((line) =>
      line.replace("start 0", "start 4"),
    );
    const said = await check(vrm("Ani.vrm", ...arm("left", -0.43), ...later));
    assert.match(said, /if they apply at the same time/);
  });

  it("says each thing once, however many Ani there are", async () => {
    const some = [
      vrm("Ani.vrm", ...arm("left", -0.43), ...arm("right", 0.43), ...MOUTH),
      vrm("Ani.vrm", 'motion "Talk.vrma" speed 1.57', ...MOUTH),
      vrm("Ani.vrm"),
    ];
    // Four is the most a script places.
    const said = await check([...some, some[0]].join("\n"));
    assert.equal(said.match(/^Advice:/gm)?.length, 5);
    assert.equal(said.split(ARMS_DOWN).length, 2);
  });

  it("calls a face or a mouth unevaluated, not left undrawn", async () => {
    const face = vrm("Ani.vrm", 'motion "Talk.vrma"', ...MOUTH);
    const spoken = [
      "dialogue {",
      '    line "host" at 0 "こんにちは"',
      "}",
      vrm("Ani.vrm", 'name "host"', 'motion "Talk.vrma"'),
    ].join("\n");
    for (const script of [face, spoken]) {
      const said = await check(script);
      assert.match(said, /Faces and mouths are not evaluated here/);
      assert.doesNotMatch(
        said,
        /no VRM expressions|Not rendered|take those commands out/,
      );
    }
  });

  it("keeps the other warnings of a stood-in script", async () => {
    const said = await check(
      `${vrm("Ani.vrm", 'motion "Talk.vrma"', ...MOUTH)}\ncube {\n    texture "nowhere.png"\n}`,
    );
    assert.match(said, /Not rendered: .*nowhere\.png/);
    assert.match(said, /take those commands out/);
  });

  it("teaches the same in the guide", async () => {
    const said = await call(GUIDE_TOOL, { topic: "full" });
    assert.match(said, /T pose/);
    assert.match(said, /key 0 orientation -0\.44 0 0/);
    assert.match(said, /Mouth keys are silent/);
    assert.match(said, HURDLE);
  });
});
