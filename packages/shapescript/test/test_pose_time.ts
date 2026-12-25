// An optional `time` in seconds, wherever a model is taken without being
// played: `presentShapeScript`, `renderShapeScript` (the sheet and the
// viewer still), the USDZ and STL tools, and the three serialisers the
// viewers' downloads call. One way in for all of them (`poseTimeOf`,
// `poseModelAt`, over `poseModel`), so the same time is the same pose in
// each. First that way in; then each tool, with a time and, as it always
// was, without one; last, that a file made at a time leaves a model that is
// on screen where it stands.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { FileOps } from "gui-chat-protocol";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import { at, defined } from "../src/shapescript/at";
import {
  describePoseAt,
  poseModel,
  poseModelAt,
  poseTimeOf,
} from "../src/shapescript/pose";
import { shapeReportOf } from "../src/shapescript/report";
import { executePresentShapeScript } from "../src/core/plugin";
import { TOOL_DEFINITION } from "../src/core/definition";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToUsdz } from "../src/export/usdz";
import {
  EXPORT_USDZ_SCHEMA,
  executeExportShapeScriptUsdz,
} from "../src/export/tool";
import {
  EXPORT_STL_SCHEMA,
  executeExportShapeScriptStl,
} from "../src/export/stlTool";
import {
  RENDER_SHAPE_SCRIPT_SCHEMA,
  executeRenderShapeScript,
  savedMessage,
  viewAngles,
  type RenderToolRenderers,
} from "../src/render/tool";
import type { RenderShapeScriptOptions } from "../src/render/renderer";
import type { RenderShapeScriptStillOptions } from "../src/render/still";
import { stillAssets } from "../src/render/still";
import { createModelDisplay } from "../src/display/instancing";
import { createModelPlayback } from "../src/display/playback";

/** A box that stands, and one that slides from x = 2 to x = 6 in 2 seconds:
 *  the model is 3 wide at the start, 5 at 1 s and 7 at the end. */
const SLIDE = `cube {
    size 1
}
animate {
    key 0 position 2 0 0
    key 2 position 6 0 0
    cube {
        size 1
    }
}`;
const STILL = "cube {\n    size 1\n}";

const build = (script: string) => astToThreeJS(parseShapeScript(script));
const widthOf = (model: THREE.Object3D): number =>
  shapeReportOf(model).size?.[0] ?? NaN;
const near = (actual: number, expected: number): void =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≈ ${expected}`);

/** How far along X a binary STL's triangles reach. */
function stlWidth(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let low = Infinity;
  let high = -Infinity;
  for (let triangle = 0; triangle < view.getUint32(80, true); triangle++)
    for (let corner = 0; corner < 3; corner++) {
      const x = view.getFloat32(84 + triangle * 50 + 12 + corner * 12, true);
      low = Math.min(low, x);
      high = Math.max(high, x);
    }
  return high - low;
}

function glbJson(bytes: Uint8Array): {
  nodes?: { translation?: number[]; matrix?: number[] }[];
  animations?: unknown[];
} {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))),
  );
}
/** Where a GLB has its moved box: the one node away from the origin, which
 *  the exporter writes as a translation or as a whole matrix. */
const glbSlide = (bytes: Uint8Array): number | undefined =>
  glbJson(bytes)
    .nodes?.map((node) => node.translation?.[0] ?? node.matrix?.[12])
    .find((x) => x);

function memoryFiles(): FileOps & { store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  const missing = (name: string) => (): never => {
    throw new Error(`FileOps.${name} is not part of this double`);
  };
  return {
    store,
    read: async (rel: string) => String(store.get(rel)),
    readBytes: missing("readBytes"),
    write: async (rel: string, content: string | Uint8Array) => {
      store.set(rel, content);
    },
    readDir: missing("readDir"),
    stat: missing("stat"),
    exists: async (rel: string) => store.has(rel),
    unlink: missing("unlink"),
  } as unknown as FileOps & { store: Map<string, unknown> };
}

describe("a tool's `time`", () => {
  it("is absent, or seconds from 0; anything else is refused", () => {
    assert.equal(poseTimeOf(undefined), undefined);
    assert.equal(poseTimeOf(null), undefined);
    assert.equal(poseTimeOf(0), 0);
    assert.equal(poseTimeOf(1.5), 1.5);
    for (const bad of [-1, NaN, Infinity, "1", true, {}])
      assert.throws(
        () => poseTimeOf(bad),
        /`time` must be a number of seconds/,
      );
  });

  it("stands the model there by the one evaluator, and says where", () => {
    const model = build(SLIDE);
    const other = build(SLIDE);
    try {
      assert.deepEqual(poseModelAt(model, 1), {
        asked: 1,
        time: 1,
        duration: 2,
      });
      near(widthOf(model), 5);
      // The same pose as `poseModel` gives, to the bit.
      poseModel(other, 1);
      const matrices = (root: THREE.Object3D): number[] => {
        const all: number[] = [];
        root.traverse((object) => all.push(...object.matrixWorld.elements));
        return all;
      };
      assert.deepEqual(matrices(model), matrices(other));
      // Past the end is the last pose, and is said to be.
      const last = poseModelAt(model, 9);
      assert.deepEqual(last, { asked: 9, time: 2, duration: 2 });
      near(widthOf(model), 7);
      assert.equal(
        describePoseAt({ asked: 1, time: 1, duration: 2 }),
        "Posed at 1 s of 2 s.",
      );
      assert.match(
        describePoseAt(defined(last, "the pose")),
        /^Posed at 2 s of 2 s \(.*past the end/,
      );
    } finally {
      disposeObject3D(model);
      disposeObject3D(other);
    }
  });

  it("touches nothing where none is given", () => {
    const model = build(SLIDE);
    try {
      model.updateMatrixWorld(true);
      const before = model.children.map((child) => [...child.matrix.elements]);
      assert.equal(poseModelAt(model, undefined), undefined);
      assert.deepEqual(
        model.children.map((child) => [...child.matrix.elements]),
        before,
      );
      near(widthOf(model), 3);
    } finally {
      disposeObject3D(model);
    }
  });

  it("says so of a model that does not move, and leaves it as it is", () => {
    const model = build(STILL);
    try {
      const pose = poseModelAt(model, 3);
      assert.deepEqual(pose, { asked: 3, time: 0, duration: 0 });
      assert.match(describePoseAt(defined(pose, "the pose")), /does not move/);
      near(widthOf(model), 1);
    } finally {
      disposeObject3D(model);
    }
  });
});

describe("presentShapeScript with a time", () => {
  const present = (args: Record<string, unknown>) =>
    executePresentShapeScript(
      {} as never,
      {
        title: "Slide",
        script: SLIDE,
        ...args,
      } as never,
    );

  it("is offered, and not required", () => {
    assert.equal(TOOL_DEFINITION.parameters.properties.time.type, "number");
    assert.deepEqual(TOOL_DEFINITION.parameters.required, ["title"]);
  });

  it("is what it always was without one", async () => {
    const result = await present({});
    assert.deepEqual(result.data, { script: SLIDE });
    assert.deepEqual(Object.keys(result.jsonData ?? {}), ["report", "usage"]);
    assert.doesNotMatch(result.message ?? "", /Posed|`time`/);
    const { report } = result.jsonData as { report: { size: number[] } };
    near(report.size[0] as number, 3);
  });

  it("reports the pose asked for, and opens the View there", async () => {
    const result = await present({ time: 1 });
    assert.deepEqual(result.data, { script: SLIDE, time: 1 });
    assert.match(result.message ?? "", /Posed at 1 s of 2 s\./);
    const json = result.jsonData as {
      report: { size: number[] };
      pose: unknown;
    };
    near(json.report.size[0] as number, 5);
    assert.deepEqual(json.pose, { asked: 1, time: 1, duration: 2 });
    // A time past the end: the View is given the time the model stands at.
    assert.equal((await present({ time: 30 })).data?.time, 2);
  });

  it("gives the View no time for a model that does not move", async () => {
    const result = await present({ script: STILL, time: 1 });
    assert.deepEqual(result.data, { script: STILL });
    assert.match(result.message ?? "", /does not move/);
  });

  it("refuses what is not a time, as an argument", async () => {
    const result = await present({ time: -1 });
    assert.equal(result.data, undefined);
    assert.equal(
      (result as { error?: { code: string } }).error?.code,
      "INVALID_ARGUMENT",
    );
  });
});

describe("an export at a time", () => {
  it("is the file it always was without one, and at time 0", async () => {
    const plain = await shapeScriptToStl(SLIDE);
    assert.deepEqual(await shapeScriptToStl(SLIDE, { time: 0 }), plain);
    near(stlWidth(plain), 3);
    assert.equal(glbSlide(await shapeScriptToGlb(SLIDE)), 2);
  });

  it("writes an STL and a GLB of that pose, still", async () => {
    near(stlWidth(await shapeScriptToStl(SLIDE, { time: 1 })), 5);
    near(stlWidth(await shapeScriptToStl(SLIDE, { time: 9 })), 7);
    const glb = await shapeScriptToGlb(SLIDE, { time: 1 });
    assert.equal(glbSlide(glb), 4);
    assert.equal(glbJson(glb).animations, undefined);
  });

  it("writes a USDZ of that pose", async () => {
    const text = (bytes: Uint8Array): string =>
      new TextDecoder("latin1").decode(bytes);
    const moved = /\(4, 0, 0, 1\)/;
    assert.doesNotMatch(text(await shapeScriptToUsdz(SLIDE)), moved);
    assert.match(text(await shapeScriptToUsdz(SLIDE, { time: 1 })), moved);
  });

  it("tells where the model was stood", async () => {
    const poses: unknown[] = [];
    await shapeScriptToStl(SLIDE, {
      time: 1.5,
      onPosed: (pose) => poses.push(pose),
    });
    await shapeScriptToStl(SLIDE, { onPosed: (pose) => poses.push(pose) });
    assert.deepEqual(poses, [{ asked: 1.5, time: 1.5, duration: 2 }]);
  });

  it("is taken by the USDZ tool, which says the pose", async () => {
    assert.equal(EXPORT_USDZ_SCHEMA.properties.time.type, "number");
    const artifacts = memoryFiles();
    const plain = await executeExportShapeScriptUsdz(
      { files: { artifacts } },
      { script: SLIDE },
    );
    assert.doesNotMatch(plain.message, /Posed/);
    assert.equal(plain.pose, undefined);
    const posed = await executeExportShapeScriptUsdz(
      { files: { artifacts } },
      { script: SLIDE, time: 1 },
    );
    assert.match(posed.message, /\nPosed at 1 s of 2 s\.$/);
    assert.deepEqual(posed.pose, { asked: 1, time: 1, duration: 2 });
    await assert.rejects(
      executeExportShapeScriptUsdz(
        { files: { artifacts } },
        { script: SLIDE, time: "soon" },
      ),
      /`time` must be/,
    );
  });

  it("is taken by the STL tool: the solid printed is that pose", async () => {
    assert.equal(EXPORT_STL_SCHEMA.properties.time.type, "number");
    const artifacts = memoryFiles();
    const context = { files: { artifacts } };
    const plain = await executeExportShapeScriptStl(context, { script: SLIDE });
    near(plain.report.sizeMm[0], 3);
    assert.doesNotMatch(plain.message, /Posed/);
    const posed = await executeExportShapeScriptStl(context, {
      script: SLIDE,
      time: 1,
      unitScale: 10,
    });
    near(posed.report.sizeMm[0], 50);
    assert.match(posed.message, /\nPosed at 1 s of 2 s\.\n/);
  });
});

describe("renderShapeScript with a time", () => {
  /** Renderers that start no browser: each stands the model as the real one
   *  does and hands it to `onBuilt`. */
  function fakes(): {
    renderers: RenderToolRenderers;
    sheet: RenderShapeScriptOptions[];
    still: RenderShapeScriptStillOptions[];
  } {
    const sheet: RenderShapeScriptOptions[] = [];
    const still: RenderShapeScriptStillOptions[] = [];
    const built = (options: {
      script: string;
      time?: number;
      onBuilt?: (model: THREE.Object3D) => void;
    }): void => {
      const model = build(options.script);
      poseModelAt(model, options.time);
      options.onBuilt?.(model);
      disposeObject3D(model);
    };
    return {
      sheet,
      still,
      renderers: {
        sheet: (options) => {
          sheet.push(options);
          built(options);
          return Promise.resolve("SHEET");
        },
        still: (options) => {
          still.push(options);
          built(options);
          return Promise.resolve({
            png: "STILL",
            drawn: {
              camera: "fitted",
              fov: 45,
              lighting: options.lighting,
              scriptLights: 0,
              grain: 0,
              noise: 0,
              reflections: options.lighting === "studio",
            },
          });
        },
      },
    };
  }
  const deps = {
    readShape: () => Promise.reject(new Error("no files")),
    saveImage: () => Promise.resolve("out.png"),
  };

  it("is offered", () => {
    assert.equal(RENDER_SHAPE_SCRIPT_SCHEMA.properties.time.type, "number");
  });

  it("asks the renderers for nothing new without one", async () => {
    const { renderers, sheet, still } = fakes();
    const plain = await executeRenderShapeScript(
      deps,
      { script: SLIDE },
      renderers,
    );
    assert.equal(
      plain.message,
      savedMessage("out.png", viewAngles(30, 25, false)),
    );
    const viewer = await executeRenderShapeScript(
      deps,
      { script: SLIDE, quality: "viewer" },
      renderers,
    );
    assert.equal("time" in at(sheet, 0), false);
    assert.equal("time" in at(still, 0), false);
    assert.doesNotMatch(viewer.message, /Posed/);
    assert.match(viewer.message, /Size 3 x 1 x 1/);
  });

  it("draws the sheet at the time, and says the pose beside it", async () => {
    const { renderers, sheet } = fakes();
    const { message } = await executeRenderShapeScript(
      deps,
      { script: SLIDE, time: 1 },
      renderers,
    );
    assert.equal(sheet[0]?.time, 1);
    assert.deepEqual(message.split("\n"), [
      savedMessage("out.png", viewAngles(30, 25, false)),
      "Posed at 1 s of 2 s.",
    ]);
  });

  it("draws the viewer still at the time, with the report of that pose", async () => {
    const { renderers, still } = fakes();
    const { message } = await executeRenderShapeScript(
      deps,
      { script: SLIDE, time: 1, quality: "viewer" },
      renderers,
    );
    assert.equal(still[0]?.time, 1);
    assert.match(message, /\nPosed at 1 s of 2 s\.\nSize 5 x 1 x 1/);
  });

  it("stands the model itself for the report, whatever the renderer did", async () => {
    const { renderers } = fakes();
    const lazy: RenderToolRenderers = {
      ...renderers,
      still: (options) =>
        renderers.still({ ...options, time: undefined } as never),
    };
    const { message } = await executeRenderShapeScript(
      deps,
      { script: SLIDE, time: 2, quality: "viewer" },
      lazy,
    );
    assert.match(message, /Size 7 x 1 x 1/);
  });

  it("refuses what is not a time before anything is drawn", async () => {
    const { renderers, sheet } = fakes();
    await assert.rejects(
      executeRenderShapeScript(deps, { script: SLIDE, time: -2 }, renderers),
      /`time` must be/,
    );
    assert.equal(sheet.length, 0);
  });

  it("hands the still's page the time with its request, and none otherwise", async () => {
    const request = { script: SLIDE, width: 4, height: 3, zoom: 1 } as const;
    const asked = async (time?: number): Promise<unknown> =>
      JSON.parse(
        (
          await stillAssets(
            {
              ...request,
              lighting: "default",
              ...(time === undefined ? {} : { time }),
            },
            "",
          )("/still.json")
        )?.body ?? "",
      );
    assert.equal(((await asked(1.25)) as { time?: number }).time, 1.25);
    assert.equal("time" in ((await asked()) as object), false);
  });
});

describe("a file made at a time, beside a model on screen", () => {
  it("leaves the playing model where it stands", async () => {
    const live = build(SLIDE);
    const display = createModelDisplay(live);
    const playback = createModelPlayback(display, { playing: true });
    try {
      assert.ok(playback);
      playback.seek(0.5);
      // What a viewer does at the click: reads the time, then awaits a file
      // made from the script.
      const clicked = playback.time;
      const drawn = (): number[] => {
        const all: number[] = [];
        // (Where a seek writes: a renderer makes the matrices of these.)
        live.traverse((object) => all.push(...object.position.toArray()));
        return all;
      };
      const before = drawn();
      const making = shapeScriptToStl(SLIDE, { time: clicked });
      // The playback goes on while the file is made: it is not the file's.
      playback.frame(1000);
      playback.frame(1400);
      near(playback.time, 0.9);
      near(stlWidth(await making), 4);
      near(playback.time, 0.9);
      assert.notDeepEqual(drawn(), before);
      assert.equal(playback.playing, true);
    } finally {
      playback?.dispose();
      display.dispose();
      disposeObject3D(live);
    }
  });
});
