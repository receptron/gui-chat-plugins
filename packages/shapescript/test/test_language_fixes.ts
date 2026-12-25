// Four scripts that were read wrongly, each without a word said (see
// LANGUAGE-FIXES.md): a font's weight written after its name, the `glow` of
// a shape kept as a value, a `motion` that calls a function of its own
// block, and shape calls on consecutive lines of a function.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { at } from "../src/shapescript/at";

type Options = NonNullable<Parameters<typeof astToThreeJS>[1]>;

/** What a script builds, read and then released. */
function build<T>(
  script: string,
  read: (root: THREE.Group, meshes: THREE.Mesh[], warnings: string[]) => T,
  options: Options = {},
): T {
  const root = astToThreeJS(parseShapeScript(script), options);
  try {
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    root.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
    });
    return read(root, meshes, sceneInfoOf(root).warnings);
  } finally {
    disposeObject3D(root);
  }
}

const refused = (script: string, why: RegExp, options: Options = {}) =>
  assert.throws(() => build(script, () => undefined, options), why);

const glows = (script: string): number[][] =>
  build(script, (_root, meshes) =>
    meshes.map((mesh) =>
      (mesh.material as THREE.MeshStandardMaterial).emissive.toArray(),
    ),
  );

/** How far along X, from where to where, a script's model is. */
const spanX = (script: string, options: Options = {}): [number, number] =>
  build(
    script,
    (root) => {
      const box = new THREE.Box3().setFromObject(root);
      return [box.min.x, box.max.x];
    },
    options,
  );

const near = (actual: readonly number[], expected: readonly number[]) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) =>
    assert.ok(
      Math.abs(value - at(expected, index)) < 1e-6,
      `${actual.join(" ")} is not ${expected.join(" ")}`,
    ),
  );
};

describe('`font "Name" 700`: the weight after the name', () => {
  /** A face with a box for each character, `advance` font units wide. */
  const face = (text: string, advance: number) =>
    Object.fromEntries(
      [...text].map((char) => [
        char,
        { ha: advance, o: `m 0 0 l ${advance} 0 l ${advance} 800 l 0 800` },
      ]),
    );
  const REGULAR = { "Noto Serif JP": face("明朝", 1000) };
  const FONTS = { ...REGULAR, "Noto Serif JP 700": face("明朝", 1400) };
  const width = (script: string): number => {
    const [from, to] = spanX(script, { fonts: FONTS });
    return to - from;
  };
  const block = (...lines: string[]) =>
    `text {\n${lines.join("\n")}\n"明朝"\n}`;

  it("is the bold face in a `text`, with nothing warned and no `?`", () => {
    const script = block('font "Noto Serif JP" 700');
    build(
      script,
      (_root, _meshes, warnings) => assert.deepEqual(warnings, []),
      {
        fonts: FONTS,
      },
    );
    const bold = width(block('font "Noto Serif JP"', "weight 700"));
    assert.equal(width(script), bold);
    assert.ok(bold > width(block('font "Noto Serif JP"')));
    // A `weight` line of the block's own is over the one after the name.
    assert.equal(
      width(block('font "Noto Serif JP" 700', "weight 400")),
      width(block('font "Noto Serif JP"')),
    );
  });

  it("is the bold face as a command, for the text of its scope", () => {
    const bold = width(block('font "Noto Serif JP"', "weight 700"));
    assert.equal(width('font "Noto Serif JP" 700\ntext "明朝"'), bold);
    // A plain name after it is the regular face again.
    assert.equal(
      width('font "Noto Serif JP" 700\nfont "Noto Serif JP"\ntext "明朝"'),
      width(block('font "Noto Serif JP"')),
    );
  });

  it("is the bold face in an `overlay`", () => {
    const box = (fields: string) =>
      build(
        `overlay {\ntext "明朝"\n${fields}\n}`,
        (root, _meshes, warnings) => {
          assert.deepEqual(warnings, []);
          return sceneInfoOf(root).overlays?.[0]?.box;
        },
        { fonts: FONTS },
      );
    const bold = box('font "Noto Serif JP"\nweight 700');
    assert.ok(bold);
    assert.deepEqual(box('font "Noto Serif JP" 700'), bold);
    assert.notDeepEqual(box('font "Noto Serif JP"'), bold);
  });

  it("refuses a weight it has not, and a face the viewer has not, with the line", () => {
    refused(
      block('font "Noto Serif JP" 500'),
      /font "Noto Serif JP"` \(line 2\) takes a weight of 400 or 700/,
      { fonts: FONTS },
    );
    refused(
      'cube\nfont "Noto Serif JP" "bold"',
      /\(line 2\) takes a weight of 400 or 700/,
      { fonts: FONTS },
    );
    refused(
      block('font "Noto Serif JP" 700'),
      /font "Noto Serif JP" 700` \(line 2\): this viewer has no such face.*"Noto Serif JP"/,
      { fonts: REGULAR },
    );
    refused(
      'cube\nfont "Noto Serif JP" 700\ntext "明朝"',
      /\(line 2\): this viewer has no such face/,
      { fonts: REGULAR },
    );
    refused(
      'overlay {\ntext "明朝"\nfont "Noto Serif JP" 700\n}',
      /\(line 1\): this viewer has no such face/,
      { fonts: REGULAR },
    );
  });

  it("is skipped with the warning a font always had where the viewer has no fonts", () => {
    build('font "Noto Serif JP" 700\ncube', (_root, meshes, warnings) => {
      assert.equal(meshes.length, 1);
      assert.deepEqual(warnings, [
        "`font` is not rendered by this viewer and was skipped",
      ]);
    });
    build(
      'fill text {\nfont "Zapfino" 700\n"Hi"\n}',
      (_root, meshes, warnings) => {
        assert.equal(meshes.length, 1);
        assert.match(at(warnings, 0), /font/);
      },
    );
  });
});

describe("a shape kept as a value keeps its `glow`", () => {
  it("as a `define`d shape placed by name", () => {
    assert.deepEqual(glows("define bulb sphere { glow 1 0.5 0 }\nbulb"), [
      [1, 0.5, 0],
    ]);
    assert.deepEqual(
      glows("define bulb sphere {\nglow 1 0.5 0\n}\nbulb { position 2 0 0 }"),
      [[1, 0.5, 0]],
    );
  });

  it("as what a function builds, each shape its own", () => {
    const lamp = (call: string) =>
      glows(
        `define lamp(h) {\ncylinder { size 0.1 h 0.1 }\nsphere {\nglow 1 0.5 0\nposition 0 h 0\n}\n}\n${call}`,
      );
    const sorted = (all: number[][]) =>
      all.map((each) => each.join(" ")).sort();
    assert.deepEqual(sorted(lamp("lamp(1)")), ["0 0 0", "1 0.5 0"]);
    // Kept in a symbol first, and placed twice.
    assert.deepEqual(
      sorted(lamp("define one lamp(1)\none\ntranslate 2 0 0\none")),
      ["0 0 0", "0 0 0", "1 0.5 0", "1 0.5 0"],
    );
    // Shapes that glow alike are still the one mesh they were.
    assert.deepEqual(
      glows(
        "define pair() {\nglow 0 0 1\nsphere\ncube { position 2 0 0 }\n}\npair()",
      ),
      [[0, 0, 1]],
    );
  });

  it("over the `glow` in force where it is placed, which one without takes", () => {
    assert.deepEqual(
      glows("define bulb sphere { glow 1 0 0 }\nglow 0 1 0\nbulb"),
      [[1, 0, 0]],
    );
    assert.deepEqual(glows("define ball sphere\nglow 0 1 0\nball"), [
      [0, 1, 0],
    ]);
    build("define ball sphere\nball", (_root, _meshes, warnings) =>
      assert.deepEqual(warnings, []),
    );
  });

  it("and says so where one value's shapes glow differently", () =>
    build(
      "define lamp group {\nsphere { glow 1 0 0 }\ncube { position 2 0 0 }\n}\nlamp",
      (_root, meshes, warnings) => {
        assert.equal(meshes.length, 1);
        assert.match(at(warnings, 0), /glow differently/);
      },
    ));
});

describe("a `motion` calls the functions of its own block", () => {
  const positions = (...lines: string[]): number[] =>
    build(`animate {\n${lines.join("\n")}\ncube\n}`, (root) => {
      const track = at(animationOf(root)?.tracks ?? [], 0);
      return [...(track.position?.values ?? [])];
    });
  const expected = [0, 0.5, 1, 1.5, 2].flatMap((time) => [
    Math.sin(time) * 2,
    0,
    0,
  ]);

  it("defined before the line, or after it", () => {
    near(
      positions(
        "define sway(t) { sin(t) * 2 }",
        "duration 2",
        "steps 4",
        "motion position sway(time) 0 0",
      ),
      expected,
    );
    near(
      positions(
        "duration 2",
        "steps 4",
        "motion position sway(time) 0 0",
        "define sway(t) { sin(t) * 2 }",
      ),
      expected,
    );
  });

  it("as a `key` does, and one function another", () => {
    near(
      positions(
        "define twice(x) { x * 2 }",
        "define sway(t) { twice(sin(t)) }",
        "duration 2",
        "steps 4",
        "motion position sway(time) 0 0",
      ),
      expected,
    );
    near(
      positions(
        "define twice(x) { x * 2 }",
        "key 0 position twice(1) 0 0",
        "key 1 position twice(2) 0 0",
      ),
      [2, 0, 0, 4, 0, 0],
    );
  });

  it("and the function ends with the block", () =>
    refused(
      "animate {\ndefine sway(t) { t }\nduration 1\nmotion position sway(time)\ncube\n}\ncube { size sway(1) }",
      /sway/,
    ));
});

describe("shape calls on consecutive lines of a function", () => {
  const LEAF = "define leaf(s) {\ncube { size s }\n}";

  it("are each a shape of what it builds, the last one too", () => {
    // A cube of 1 at the origin, and one of 2 two units along.
    near(
      spanX(
        `${LEAF}\ndefine plant(n) {\nleaf(n)\ntranslate 2 0 0\nleaf(n * 2)\n}\nplant(1)`,
      ),
      [-0.5, 3],
    );
    near(
      spanX(
        `${LEAF}\ndefine row() {\nleaf(1)\ntranslate 2 0 0\nleaf(1)\ntranslate 2 0 0\nleaf(1)\n}\nrow()`,
      ),
      [-0.5, 4.5],
    );
  });

  it("as are the names of shapes kept as values", () => {
    near(
      spanX(
        "define dot cube\ndefine pair() {\ndot\ntranslate 2 0 0\ndot\n}\npair()",
      ),
      [-0.5, 2.5],
    );
  });

  it("and a value that is not the last line is still refused", () => {
    assert.throws(
      () => parseShapeScript("define f(x) {\nx * 2\nx\n}\ncube { size f(1) }"),
      /must be its last line/,
    );
    // A function of one expression is what it was.
    near(spanX("define half(x) { x / 2 }\ncube { size half(4) }"), [-1, 1]);
  });
});
