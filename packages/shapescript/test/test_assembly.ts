// `explodedView` and `matchCut` (`src/movie/assembly.ts`, ASSEMBLY.md): what
// they write is built and played by the engine itself. The parts are where
// their offsets, stagger and easing say at each time; the second camera of a
// match cut shows its subject where, as large and from the side the first
// shows its own. Then what is refused, and that the document shows what the
// helpers write today.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel, seekPose } from "../src/shapescript/pose";
import { at } from "../src/shapescript/at";
import { createViewerCamera } from "../src/display/camera";
import { VIEWER_FOV } from "../src/display/lighting";
import {
  AssemblyError,
  MAX_ASSEMBLY_PARTS,
  explodedView,
  matchCut,
  type AssemblyPart,
  type ExplodedViewOptions,
  type MatchCutOptions,
} from "../src/index";

const PARTS: AssemblyPart[] = [
  { name: "base", body: "cylinder {\n    size 2 0.4 2\n}", center: [0, 0, 0] },
  {
    name: "body",
    body: "cube {\n    position 0 1 0\n    size 1.2\n}",
    bounds: { min: [-0.6, 0.4, -0.6], max: [0.6, 1.6, 0.6] },
  },
  {
    name: "lid",
    body: "cone {\n    position 0 2 0\n    size 1.4 0.8 1.4\n}",
    center: [0, 2, 0],
  },
];
const TOWER: ExplodedViewOptions = {
  parts: PARTS,
  origin: [0, 0, 0],
  axis: [0, 1, 0],
};

/** The engine's model of a script, and where each mesh's middle is at a
 *  time, in the order written. */
function build(script: string) {
  const model = astToThreeJS(parseShapeScript(script));
  assert.deepEqual(sceneInfoOf(model).warnings, [], script);
  const meshes: THREE.Mesh[] = [];
  model.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return {
    model,
    middles(time: number): THREE.Vector3[] {
      poseModel(model, time);
      return meshes.map((mesh) =>
        new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3()),
      );
    },
  };
}

const near = (actual: number, expected: number, what: string, within = 1e-3) =>
  assert.ok(
    Math.abs(actual - expected) <= within,
    `${what}: ${actual}, not ${expected}`,
  );
const firstIssue = (run: () => unknown): string => at(issuesOf(run), 0);
function issuesOf(run: () => unknown): string[] {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof AssemblyError, String(error));
    return [...error.issues];
  }
  return assert.fail("it was not refused");
}

describe("explodedView", () => {
  it("moves each part by its offset, one after another, and back", () => {
    const view = explodedView(TOWER);
    // 3 parts, 0.15 apart, 1.5 each: apart at 1.8, back from 2.8 to 4.6.
    assert.deepEqual(
      [view.apartAt, view.end, view.origin],
      [1.8, 4.6, [0, 0, 0]],
    );
    assert.deepEqual(view.parts, [
      { name: "base", offset: [0, 0, 0], explodeAt: 0, reassembleAt: 3.1 },
      { name: "body", offset: [0, 1, 0], explodeAt: 0.15, reassembleAt: 2.95 },
      { name: "lid", offset: [0, 2, 0], explodeAt: 0.3, reassembleAt: 2.8 },
    ]);
    const { model, middles } = build(view.script);
    assert.equal(animationOf(model)?.duration, 4.6);
    const heights = (time: number) => middles(time).map((middle) => middle.y);
    const rest = heights(0);
    const lifted = (time: number) =>
      heights(time).map((height, index) => height - at(rest, index));
    for (const time of [1.8, 2.3, 2.8])
      lifted(time).forEach((lift, index) =>
        near(lift, index, `part ${index} at ${time}`),
      );
    lifted(4.6).forEach((lift, index) => near(lift, 0, `part ${index} back`));
    // The stagger: at 0.3 the lid has not left, and the body is 0.15 in.
    const early = lifted(0.3);
    near(at(early, 2), 0, "the lid waits");
    const u = 0.15 / 1.5;
    near(at(early, 1), u * u * (3 - 2 * u), "the body eases out");
    // Back in the reverse order: the lid is half way while the base waits.
    near(at(lifted(2.8 + 0.75), 2), 1, "the lid is half way back");
  });

  it("takes a mode, an order, a spread and offsets", () => {
    const view = explodedView({
      parts: [
        ...PARTS,
        { name: "knob", body: "sphere {\n    size 0.2\n}", offset: [1, 0, 0] },
      ],
      mode: "reassemble",
      order: "far",
      spread: 2,
      start: 1,
      stagger: 0.5,
      duration: 1,
      ease: "linear",
    });
    // The origin is the mean of the three middles: 0 1 0.
    assert.deepEqual(view.origin, [0, 1, 0]);
    assert.deepEqual(
      view.parts.map(({ offset, reassembleAt }) => [offset, reassembleAt]),
      // The furthest would leave first, so it is the last one back.
      [
        [[0, -2, 0], 2.5],
        [[0, 0, 0], 1],
        [[0, 2, 0], 2],
        [[1, 0, 0], 1.5],
      ],
    );
    assert.deepEqual([view.apartAt, view.end], [0, 3.5]);
    const { middles } = build(view.script);
    const [apart, back] = [middles(0), middles(3.5)];
    near(at(apart, 0).y - at(back, 0).y, -2, "the base starts apart");
    near(at(apart, 3).x - at(back, 3).x, 1, "the knob starts apart");
    near(at(middles(3), 0).y - at(back, 0).y, -1, "the base is half way at 3");
    near(at(middles(2), 3).x - at(back, 3).x, 0.5, "the knob is half way at 2");
  });

  it("writes a curve out as keys the engine follows", () => {
    const back = (u: number) =>
      1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2;
    for (const [ease, curve] of [
      ["in", (u: number) => u ** 3],
      ["back", back],
      [(u: number) => Math.sqrt(u), Math.sqrt],
    ] as const) {
      const view = explodedView({
        ...TOWER,
        mode: "explode",
        stagger: 0,
        duration: 2,
        ease,
        steps: 20,
      });
      assert.equal(view.script.match(/key /g)?.length, 63);
      const { middles } = build(view.script);
      const rest = at(middles(0), 2).y;
      for (const u of [0.25, 0.5, 0.9, 1])
        near(at(middles(2 * u), 2).y - rest, 2 * curve(u), `${ease} at ${u}`);
    }
    // "back" passes its end before it settles there.
    const overshoot = explodedView({ ...TOWER, ease: "back" });
    assert.match(overshoot.script, /position 0 2\.\d+ 0/);
  });

  it("keeps a prelude and the bodies as they are", () => {
    const view = explodedView({
      prelude: "define tall 3",
      parts: [
        {
          name: "post",
          body: "cube {\n    size 1 tall 1\n}",
          center: [0, 0, 0],
        },
        { name: "cap", body: "sphere\n\ncube", center: [0, 2, 0] },
      ],
      hold: 0,
      stagger: 0,
    });
    assert.ok(view.script.startsWith("define tall 3\nanimate {"));
    assert.ok(
      view.script.includes("    cube {\n        size 1 tall 1\n    }\n}"),
    );
    // No hold and no stagger: the two moves share the key between them.
    assert.equal(view.script.match(/key /g)?.length, 6);
    assert.equal(build(view.script).middles(1.5).length, 3);
  });

  it("says everything that is wrong", () => {
    const part = at(PARTS, 0);
    assert.deepEqual(
      issuesOf(() => explodedView({ parts: [] })),
      ["parts: one or more"],
    );
    assert.match(
      firstIssue(() =>
        explodedView({
          parts: Array.from({ length: MAX_ASSEMBLY_PARTS + 1 }, () => part),
        }),
      ),
      /at most 256/,
    );
    assert.deepEqual(
      issuesOf(() =>
        explodedView({
          parts: [
            part,
            { ...part, center: [0, NaN, 0] },
            { name: 'a"b', body: "cube" },
            { name: "bare", body: "cube" },
            { name: "empty", body: " ", center: [1, 1, 1] },
            {
              name: "inside-out",
              body: "cube",
              bounds: { min: [1, 0, 0], max: [0, 1, 1] },
            },
          ],
          duration: 0,
          stagger: -1,
          hold: Infinity,
          steps: 2000,
          axis: [0, 0, 0],
          ease: "bounce" as "in",
          mode: "burst" as "both",
        }),
      ),
      [
        "duration is 0.01 or more",
        "stagger is 0 or more",
        "hold is 0 or more",
        'mode is "explode", "reassemble" or "both"',
        'ease is "linear", "smooth", "in", "out", "back" or a function',
        "steps is a whole number from 2 to 1023",
        "axis has no length",
        '"base": named twice',
        '"base": center is three numbers',
        "a part's name is text without quotes or line breaks",
        '"bare": give a center, bounds or an offset',
        '"empty": body is ShapeScript',
        '"inside-out": bounds are a min and a max, min at most max',
      ],
    );
    assert.match(
      firstIssue(() => explodedView({ parts: [part] })),
      /^nothing moves/,
    );
    assert.deepEqual(
      issuesOf(() => explodedView({ ...TOWER, ease: () => NaN })),
      ["ease answers NaN, which is no number"],
    );
    // A body that would leave its block or rename it, and one that never
    // ends: each is named with what is wrong.
    const body = (source: string, prelude?: string) =>
      issuesOf(() =>
        explodedView({
          ...TOWER,
          ...(prelude === undefined ? {} : { prelude }),
          parts: [{ ...part, body: source }, at(PARTS, 2)],
        }),
      );
    assert.deepEqual(body("cube\n}\ncube {"), [
      '"base": body closes a block it did not open',
    ]);
    assert.deepEqual(body('cube\n  name "other"'), [
      '"base": body has a `name` line of its own',
    ]);
    assert.deepEqual(body("cube {"), ['"base": body leaves a block open']);
    assert.deepEqual(body('text "lid'), [
      '"base": body has a string that never closes',
    ]);
    assert.deepEqual(body("cube /* /* */"), [
      '"base": body has a comment that never closes',
    ]);
    assert.deepEqual(body("cube", "define wide {"), [
      "prelude leaves a block open",
    ]);
  });

  it("reads braces as the parser does: not in strings or comments", () => {
    const view = explodedView({
      ...TOWER,
      parts: [
        {
          name: "base",
          center: [0, 0, 0],
          body: [
            "// } a brace in a comment",
            "/* { /* nested } */ { */",
            "cube {",
            '    name "inner" // inside a block, a name is the shape\'s own',
            "}",
          ].join("\n"),
        },
        at(PARTS, 2),
      ],
    });
    assert.deepEqual(
      parseShapeScript(view.script).map((node) => node.type),
      ["animate", "animate"],
    );
    assert.equal(build(view.script).middles(0).length, 2);
  });
});

// ---------------------------------------------------------------------------

const cube = (at: string, size: number, pad = ""): string =>
  `${pad}cube {\n${pad}    position ${at}\n${pad}    size ${size}\n${pad}}`;

/** A subject with three marks that tell its sides apart: placed, turned and
 *  scaled as a `MatchCutSubject` says. */
const subject = (
  name: string,
  { center, radius, yaw = 0 }: MatchCutOptions["from"],
) => `animate {
    name "${name}"
    orientation 0 ${yaw} 0
    size ${radius}
    key 0 position ${center.join(" ")}
    key 4 position ${center.join(" ")}
${["0.6 0 0", "0 0.5 0.2", "-0.2 -0.3 0.7"].map((at) => cube(at, 0.1, "    ")).join("\n")}
}`;

/** The viewers' own camera playing a script: where the scene's points are in
 *  its picture at a time. */
function picture(script: string) {
  const { model, middles } = build(script);
  const info = sceneInfoOf(model);
  const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
  const controls = new OrbitControls(camera);
  const view = createViewerCamera(camera, controls);
  view.resize(1600, 900);
  view.setScript(info.camera ?? null);
  view.setSubject(model);
  return (time: number): THREE.Vector3[] => {
    seekPose(model, time);
    view.setTime(time);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    return middles(time).map((middle) => middle.project(camera));
  };
}

const CUT: MatchCutOptions = {
  from: { center: [0, 1, 0], radius: 1, yaw: 0.1 },
  to: { center: [9, 0.4, -3], radius: 0.35, yaw: -0.65 },
  camera: { position: [2.5, 2.2, 5], target: [0.4, 0.8, 0], fov: 0.2 },
};

describe("matchCut", () => {
  it("shows the second subject as the first, in one scene", () => {
    const cut = matchCut(CUT);
    const seen = picture(
      [subject("a", CUT.from), subject("b", CUT.to), cut.script].join("\n"),
    );
    const [before, after] = [seen(1), seen(3)];
    // Marks 0 to 2 are the first subject's, 3 to 5 the second's.
    for (const mark of [0, 1, 2])
      for (const axis of ["x", "y"] as const)
        near(
          at(after, mark + 3)[axis],
          at(before, mark)[axis],
          `mark ${mark} ${axis}`,
          2e-3,
        );
    // The other subject is somewhere else in each picture.
    assert.ok(Math.abs(at(after, 0).x - at(before, 0).x) > 0.5);
  });

  it("reports the picture: the middle and the angle across", () => {
    const cut = matchCut({
      ...CUT,
      from: { center: [0, 1, 0], radius: 1 },
      to: { center: [9, 0.4, -3], radius: 0.35 },
    });
    // No turn: the camera is carried by a slide and a scale alone.
    assert.deepEqual(cut.to, {
      position: [9.875, 0.82, -1.25],
      target: [9.14, 0.33, -3],
      fov: 0.2,
    });
    const distance = Math.hypot(2.5, 1.2, 5);
    near(cut.angularSize, (2 * Math.asin(1 / distance)) / Math.PI, "angle");
    // The engine's own picture of the middle, in half heights (16:9).
    const mark = `${cube("0 1 0", 0.01)}\n${subject("a", CUT.from)}`;
    const middle = at(picture(`${mark}\n${cut.script}`)(1), 0);
    near(cut.center[0], (middle.x * 16) / 9, "right");
    near(cut.center[1], middle.y, "up");
  });

  it("writes a still camera for each of two scenes", () => {
    const cut = matchCut(CUT);
    const [first, second] = [
      picture(`${subject("a", CUT.from)}\n${cut.scripts[0]}`)(0),
      picture(`${subject("b", CUT.to)}\n${cut.scripts[1]}`)(0),
    ];
    for (const mark of [0, 1, 2])
      for (const axis of ["x", "y"] as const)
        near(
          at(second, mark)[axis],
          at(first, mark)[axis],
          `mark ${mark}`,
          2e-3,
        );
    const bare = matchCut({
      ...CUT,
      camera: { position: [0, 1, 6], target: [0, 1, 0] },
    });
    assert.doesNotMatch(bare.script + bare.scripts.join(""), /fov/);
  });

  it("says everything that is wrong", () => {
    assert.deepEqual(
      issuesOf(() =>
        matchCut({
          from: { center: [0, 0, 0], radius: 0 },
          to: { center: [0, 0, Infinity], radius: 1, yaw: NaN },
          camera: { position: [0, 0, 5], target: [0, 0], fov: 1 } as never,
          at: 0,
        }),
      ),
      [
        "from.radius is above 0",
        "to.center is three numbers",
        "to.yaw is a number",
        "camera.target is three numbers",
        "camera.fov is above 0 and under 1",
        "at is above 0",
      ],
    );
    const refused = (camera: MatchCutOptions["camera"]) =>
      issuesOf(() => matchCut({ ...CUT, camera }));
    assert.deepEqual(refused({ position: [0, 9, 0], target: [0, 1, 0] }), [
      "camera looks straight up or down, or nowhere",
    ]);
    assert.deepEqual(refused({ position: [0, 1.5, 0.5], target: [0, 1, 9] }), [
      "camera is inside the first subject's ball",
      "the first subject is behind the camera",
    ]);
  });
});

// ---------------------------------------------------------------------------

describe("ASSEMBLY.md", () => {
  const document = readFileSync(
    join(import.meta.dirname, "../ASSEMBLY.md"),
    "utf8",
  );
  const blocks = (language: string): string[] =>
    [
      ...document.matchAll(
        new RegExp("```" + language + "\\n([\\s\\S]*?)```", "g"),
      ),
    ].map((match) => match[1] ?? "");

  it("shows what the helpers write today, and the engine builds it", () => {
    const calls = blocks("ts").filter((code) => code.includes("// ⇒"));
    const scripts = blocks("shapescript");
    assert.equal(calls.length, 2);
    for (const code of calls) {
      const body = code
        .replace(/^import .*$/gm, "")
        .replace(/^\/\/ ⇒.*$/m, "")
        .replace(/^const \{ script \} = /m, "return ")
        .trim();
      const made = new Function("explodedView", "matchCut", body)(
        explodedView,
        matchCut,
      ) as { script: string };
      assert.ok(
        scripts.some((script) => script.includes(made.script)),
        `the document shows the script of:\n${code}\n${made.script}`,
      );
    }
    for (const script of scripts) build(script);
  });
});
