// A camera move put into a shape's text (editor/camera.ts): the block the
// shot library makes, in place of the one there or at the start, the rest of
// the text as it was, and what is refused rather than guessed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  CameraShotError,
  cameraShot,
  parseShapeScript,
} from "@gui-chat-plugin/shapescript";
import {
  CameraEditError,
  applyCameraShot,
  changedShapes,
} from "../editor/camera";

const cameras = (text: string) =>
  parseShapeScript(text).filter((node) => node.type === "camera");

test("a camera block is replaced by the block the library makes", () => {
  const source =
    'background 1 0 0 // camera { not this }\n  camera { // old\n    position 0 0 4\n    target "a}b"\n  } // kept\nlight { color 1 1 1 }\ncube\n';
  const options = { start: 1, duration: 2 };
  const made = applyCameraShot(source, "dolly-in", options);
  const { script } = cameraShot("dolly-in", options);
  assert.equal(
    made.text,
    `background 1 0 0 // camera { not this }\n  ${script.replaceAll("\n", "\n  ")} // kept\nlight { color 1 1 1 }\ncube\n`,
  );
  assert.equal(
    made.replaced,
    'camera { // old\n    position 0 0 4\n    target "a}b"\n  }',
  );
  assert.deepEqual(made.shot.shots, ["dolly-in"]);
  assert.match(made.text, /key 1 position .*\n\s+key 3 position /);
  // Applied again, it replaces its own block: still one camera.
  const again = applyCameraShot(made.text, "turntable");
  assert.equal(cameras(again.text).length, 1);
  assert.match(again.text, /ease curve/);
  assert.ok(again.text.endsWith("} // kept\nlight { color 1 1 1 }\ncube\n"));
});

test("a script with no camera at its root is given one at its start", () => {
  const source = "cube\r\ngroup {\r\n  sphere\r\n}\r\n";
  const made = applyCameraShot(source, "crane");
  assert.equal(made.replaced, null);
  assert.ok(made.text.startsWith("camera {\r\n    ease smooth\r\n"));
  assert.ok(made.text.endsWith(`}\r\n${source}`));
  assert.ok(!/[^\r]\n/.test(made.text));
});

test("only the first root camera is replaced, and one-line blocks too", () => {
  const source = "camera { position 0 0 4 }\ncube\ncamera {\n fov 0.2\n}\n";
  const made = applyCameraShot(source, "orbit");
  assert.equal(made.replaced, "camera { position 0 0 4 }");
  assert.ok(made.text.endsWith("}\ncube\ncamera {\n fov 0.2\n}\n"));
});

test("a block that cannot be found plainly is left alone, with the reason", () => {
  const refused = (source: string, why: RegExp) =>
    assert.throws(
      () => applyCameraShot(source, "orbit"),
      (error) => error instanceof CameraEditError && why.test(error.message),
    );
  refused(
    "/* a */ camera {\n position 0 0 4\n}\ncube\n",
    /does not start its line/,
  );
  refused("camera {\n position 0 0 4\n} /* a */\ncube\n", /more follows it/);
  refused(
    "camera {\n /* } */ position 0 0 4\n}\ncube\n",
    /block comment inside/,
  );
  refused(
    "camera /* a */ {\n position 0 0 4\n}\ncube\n",
    /does not start its line/,
  );
  refused(
    "translate 1 0 0\ncamera {\n position 0 0 4\n}\ncube\n",
    /after a transform/,
  );
  // Options the preset does not take, and a script that does not parse.
  assert.throws(
    () => applyCameraShot("cube\n", "orbit", { sweep: 0 }),
    CameraShotError,
  );
  assert.throws(() => applyCameraShot("cube {\n", "orbit"), /RBRACE|Expected/);
});

test("every example shape takes a camera and is otherwise unchanged", () => {
  const folder = new URL(
    "../../shapescript/examples/effects/",
    import.meta.url,
  );
  const shapes = readdirSync(folder).filter((name) => name.endsWith(".shape"));
  assert.ok(shapes.length > 3);
  let replaced = 0;
  for (const name of shapes) {
    const source = readFileSync(new URL(name, folder), "utf8");
    let made;
    try {
      made = applyCameraShot(source, "orbit", { start: 0.5, duration: 3 });
    } catch (error) {
      // Refused for a reason it gives, never changed wrongly.
      assert.ok(error instanceof CameraEditError, `${name}: ${String(error)}`);
      continue;
    }
    const old = made.replaced ?? "";
    if (made.replaced !== null) replaced++;
    const [head, tail] = made.text.split(made.shot.script);
    assert.equal(
      made.replaced === null ? `${tail?.slice(1)}` : `${head}${old}${tail}`,
      source,
      name,
    );
  }
  assert.ok(replaced > 3);
});

test("the shapes to write are those that differ from their files", () => {
  const original = (path: string) => ({ "a.shape": "A", "b.shape": "B" })[path];
  assert.deepEqual(changedShapes({}, {}, original), []);
  assert.deepEqual(changedShapes({ "a.shape": "A2" }, {}, original), [
    ["a.shape", "A2"],
  ]);
  // Saved with its camera and then undone: the file's own text is written.
  assert.deepEqual(changedShapes({}, { "a.shape": "A2" }, original), [
    ["a.shape", "A"],
  ]);
  assert.deepEqual(
    changedShapes(
      { "a.shape": "A2", "b.shape": "B2" },
      { "a.shape": "A2" },
      original,
    ),
    [["b.shape", "B2"]],
  );
});
