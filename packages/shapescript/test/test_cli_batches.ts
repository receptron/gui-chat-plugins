// `mulmo3d benchmark`'s `drawing`: how the page draws the model. What the
// script made (drawables), what the renderer is handed once repeats are
// drawn as runs (drawn), what a whole frame cost (draw calls), where the
// objects left one by one are and why, and what to change where one reason
// holds many. The page's counting (`drawStatsOf`) is read in Node, of the
// display the viewers make; the browser is stood in for.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  ADVISED_OBJECTS,
  benchmarkScript,
  describeBenchmark,
  describeDrawing,
  drawingOf,
} from "../src/cli/benchmark";
import type { FrameViews } from "../src/cli/frames";
import type { WithFrames } from "../src/cli/main";
import {
  DRAW_STATS_LISTED,
  drawStatsOf,
  type PageDrawStats,
} from "../src/cli/page";
import { samples } from "../src/core/samples";
import { STAGE_NAME, createModelDisplay } from "../src/display/instancing";
import { disposeObject3D } from "../src/shapescript/dispose";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

const sample = (name: string): string =>
  (samples.find((one) => one.name === name)?.args as { script: string }).script;

/** The reasons of `alone`, which each object is under one of. */
const reasons = (alone: PageDrawStats["alone"]): number =>
  alone.notMeshes +
  alone.moving +
  alone.notOpaque +
  alone.uniqueShapes +
  alone.sameSizeAsAnother;

const statsOf = (model: THREE.Object3D): PageDrawStats => {
  const display = createModelDisplay(model);
  try {
    return drawStatsOf(display);
  } finally {
    display.dispose();
  }
};

describe("the page's draw stats", () => {
  it("counts a model's runs and what is left, and every object once", () => {
    for (const name of ["Scatter", "City"]) {
      const model = astToThreeJS(parseShapeScript(sample(name)));
      const display = createModelDisplay(model);
      const stats = drawStatsOf(display);
      assert.ok(stats.batches > 0, name);
      assert.deepEqual(
        [stats.drawables, stats.drawn, stats.batches, stats.instances],
        [
          display.stats.drawables,
          display.stats.drawn,
          display.stats.batches,
          display.stats.instances,
        ],
      );
      // What is drawn is the runs and the rest; the model is those in runs
      // and the rest.
      assert.equal(stats.batches + stats.alone.total, stats.drawn, name);
      assert.equal(stats.instances + stats.alone.total, stats.drawables, name);
      assert.equal(reasons(stats.alone), stats.alone.total, name);
      const listed = stats.largestBatches;
      assert.equal(listed.length, Math.min(stats.batches, DRAW_STATS_LISTED));
      for (const [at, run] of listed.entries()) {
        assert.ok(run.instances >= 2 && run.triangles > 0);
        if (at) assert.ok(run.instances <= (listed[at - 1]?.instances ?? 0));
      }
      // Plain data: it crosses from the page as JSON.
      assert.deepEqual(JSON.parse(JSON.stringify(stats)), stats);
      display.dispose();
      disposeObject3D(model);
    }
  });

  it("says why an object is drawn alone, and under which name", () => {
    const box = new THREE.BoxGeometry();
    const root = new THREE.Group();
    const town = new THREE.Group();
    town.name = "town";
    root.add(town);
    // Three alike: a run. Four the same size, a colour each: alone.
    const brick = new THREE.MeshStandardMaterial({ color: "red" });
    for (let at = 0; at < 3; at++) {
      const mesh = new THREE.Mesh(box, brick);
      mesh.position.x = at * 2;
      town.add(mesh);
    }
    for (let at = 0; at < 4; at++) {
      const mesh = new THREE.Mesh(
        box,
        new THREE.MeshStandardMaterial({ color: at * 1000 + 5 }),
      );
      mesh.position.z = 2 + at * 2;
      town.add(mesh);
    }
    const glass = new THREE.Mesh(
      box,
      new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.4 }),
    );
    glass.name = "window";
    const ball = new THREE.Mesh(new THREE.SphereGeometry(), brick);
    const line = new THREE.Line(new THREE.BufferGeometry());
    root.add(glass, ball, line);

    const stats = statsOf(root);
    assert.deepEqual(
      [stats.drawables, stats.drawn, stats.batches, stats.instances],
      [10, 8, 1, 3],
    );
    assert.deepEqual(stats.largestBatches, [
      { name: "town", instances: 3, triangles: 12 },
    ]);
    assert.deepEqual(stats.alone, {
      total: 7,
      notMeshes: 1,
      moving: 0,
      notOpaque: 1,
      uniqueShapes: 1,
      sameSizeAsAnother: 4,
      byName: [
        { name: "town", objects: 4 },
        { name: null, objects: 2 },
        { name: "window", objects: 1 },
      ],
    });
    assert.equal(stats.frame, undefined);
  });

  it("puts what has no name under none, not under the display's groups", () => {
    // Particles put the model in the stage's group, which has a name.
    const particles = `particles stars {
burst 2
}
`;
    const names = (
      script: string,
      named: (model: THREE.Object3D) => THREE.Object3D | undefined = () =>
        undefined,
    ): (string | null)[] => {
      const model = astToThreeJS(parseShapeScript(script));
      const part = named(model);
      if (part) part.name = "part";
      const display = createModelDisplay(model);
      assert.equal(display.object.name, STAGE_NAME);
      // Where the page has the stage: in a scene with a name of its own.
      const scene = new THREE.Group();
      scene.name = "scene";
      scene.add(display.object);
      try {
        const stats = drawStatsOf(display);
        return [
          ...stats.largestBatches.map((run) => run.name),
          ...stats.alone.byName.map((one) => one.name),
        ];
      } finally {
        display.dispose();
        disposeObject3D(model);
      }
    };
    // Drawn as it is: the model itself is under the stage.
    assert.deepEqual(names(`${particles}cube\nsphere`), [null]);
    // Drawn as a tree of runs and stand-ins beside it.
    const row = `for i in 1 to 4 {
cube { position i * 2 0 0 }
}
`;
    assert.deepEqual(names(`${particles}${row}sphere`), [null, null]);
    // A name in the model is still found, the model's own too.
    assert.deepEqual(
      names(`${particles}${row}sphere`, (model) => {
        let ball: THREE.Object3D | undefined;
        model.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (mesh.isMesh && mesh.geometry.type !== "BoxGeometry")
            ball = object;
        });
        return ball;
      }),
      [null, "part"],
    );
    assert.deepEqual(
      names(`${particles}cube`, (model) => model),
      ["part"],
    );
  });

  it("counts a model with no run as it is, and what moves as moving", () => {
    const one = statsOf(astToThreeJS(parseShapeScript("cube")));
    assert.deepEqual(
      [one.drawables, one.drawn, one.batches, one.alone.uniqueShapes],
      [1, 1, 0, 1],
    );
    assert.deepEqual(one.largestBatches, []);
    const moved = statsOf(
      astToThreeJS(
        parseShapeScript(`animate {
key 0 position 0 0 0
key 1 position 1 0 0
cube
}
sphere`),
      ),
    );
    assert.equal(moved.alone.moving, 1);
    assert.equal(moved.alone.total, 2);
  });
});

const STATS: PageDrawStats = {
  drawables: 1000,
  drawn: 220,
  batches: 20,
  instances: 800,
  largestBatches: [{ name: "leaf", instances: 500, triangles: 8 }],
  alone: {
    total: 200,
    notMeshes: 0,
    moving: 10,
    notOpaque: 10,
    uniqueShapes: 30,
    sameSizeAsAnother: 150,
    byName: [
      { name: "houses", objects: 150 },
      { name: null, objects: 50 },
    ],
  },
  frame: { time: 0, drawCalls: 700, triangles: 90000 },
};

describe("mulmo3d benchmark's drawing", () => {
  it("recommends a change for the reason that holds most objects", () => {
    const drawing = drawingOf(STATS);
    assert.equal(drawing.saved, 780);
    assert.equal(drawing.instancedShare, 0.8);
    assert.match(drawing.recommendation ?? "", /^150 meshes are the size of/);
    assert.match(drawing.recommendation ?? "", /the same material/);
    assert.match(drawing.recommendation ?? "", /under "houses" \(150 of 200\)/);
    // 700 draw calls for 220 objects: the shadows and effects are named.
    assert.match(drawing.recommendation ?? "", /700 draw calls for 220/);

    const other = (alone: Partial<PageDrawStats["alone"]>): string =>
      drawingOf({
        ...STATS,
        frame: { time: 0, drawCalls: 230, triangles: 1 },
        alone: { ...STATS.alone, sameSizeAsAnother: 0, ...alone },
      }).recommendation ?? "";
    assert.match(other({ uniqueShapes: 150 }), /^150 meshes are each a shape/);
    assert.match(other({ moving: 150 }), /^150 objects are under `animate`/);
    assert.match(other({ notOpaque: 150 }), /^150 objects are not opaque/);
    assert.match(other({ notMeshes: 150 }), /^150 lines, points or sprites/);
    assert.doesNotMatch(other({ moving: 150 }), /draw calls for/);
  });

  it("recommends nothing for a model that is drawn well, or is small", () => {
    // Few alone beside what is drawn in runs.
    const well = drawingOf({
      ...STATS,
      frame: { time: 0, drawCalls: 300, triangles: 1 },
      alone: { ...STATS.alone, sameSizeAsAnother: ADVISED_OBJECTS - 1 },
    });
    assert.equal(well.recommendation, undefined);
    assert.ok(!("recommendation" in well));
    // Many of them, and a small part of what is drawn.
    const part = drawingOf({
      ...STATS,
      drawn: 1000,
      frame: { time: 0, drawCalls: 1100, triangles: 1 },
    });
    assert.equal(part.recommendation, undefined);
    // A small model, however its frame is drawn.
    const small = drawingOf({
      drawables: 3,
      drawn: 3,
      batches: 0,
      instances: 0,
      largestBatches: [],
      alone: {
        ...STATS.alone,
        total: 3,
        uniqueShapes: 3,
        sameSizeAsAnother: 0,
      },
      frame: { time: 0, drawCalls: 40, triangles: 36 },
    });
    assert.equal(small.recommendation, undefined);
    assert.equal(drawingOf({ ...small, drawables: 0 }).instancedShare, 0);
  });

  it("tells objects, what is drawn and draw calls apart in its lines", () => {
    const lines = describeDrawing(drawingOf(STATS));
    assert.equal(
      lines[0],
      "drawing: 1000 objects in the model are drawn as 220: 20 instanced runs of 800 (80%), 200 one by one",
    );
    assert.equal(
      lines[1],
      "  frame at 0 s: 700 draw calls, 90000 triangles (shadow maps, effects and overlays with them)",
    );
    assert.equal(lines[2], "  largest runs: leaf × 500 (8 triangles each)");
    assert.equal(
      lines[3],
      "  one by one: 10 moving, 10 not opaque, 30 a shape of its own, 150 the size of another, not drawn with it",
    );
    assert.equal(lines[4], "  most under: houses 150, (no name) 50");
    assert.match(lines[5] ?? "", /^ {2}recommendation: 150 meshes/);
    assert.equal(lines.length, 6);
    // No frame, no run, nothing to recommend: no line for them.
    const { frame: _frame, ...unframed } = STATS;
    const bare = describeDrawing(
      drawingOf({
        ...unframed,
        batches: 1,
        largestBatches: [],
        alone: { ...STATS.alone, total: 0, sameSizeAsAnother: 0, byName: [] },
      }),
    );
    assert.match(bare[0] ?? "", /1 instanced run of 800/);
    assert.ok(
      bare.every((line) => !/frame at|largest|most under|recomm/.test(line)),
    );
  });

  /** A page that hands its draw stats, and counts what it was asked. */
  const framesWith =
    (
      draws: FrameViews["draws"],
      asked: { opened: number; drawn: number; stats: number },
    ): WithFrames =>
    async (_options, use) => {
      asked.opened++;
      await use(
        async () => {
          asked.drawn++;
          return new Uint8Array();
        },
        {
          pass: async () => ({ png: new Uint8Array() }),
          inspect: async () => {
            throw new Error("not asked");
          },
          ...(draws
            ? {
                draws: () => {
                  asked.stats++;
                  return draws();
                },
              }
            : {}),
        },
      );
    };

  it("asks the page it timed, once, and draws nothing more for it", async () => {
    const asked = { opened: 0, drawn: 0, stats: 0 };
    const result = await benchmarkScript({
      script: "cube",
      width: 320,
      height: 180,
      frames: framesWith(async () => STATS, asked),
    });
    // One page, and the two frames of a still's timing.
    assert.deepEqual(asked, { opened: 1, drawn: 2, stats: 1 });
    assert.equal(result.ok, true);
    assert.deepEqual(result.drawing, drawingOf(STATS));
    // The timings are what they were: the stats are beside them.
    assert.deepEqual(Object.keys(result.render ?? {}).sort(), [
      "closeMs",
      "firstFrameMs",
      "frameMs",
      "frames",
      "slowestFrameMs",
      "startupMs",
    ]);
    const lines = describeBenchmark("scene.shape", result);
    assert.match(
      lines,
      /\ndrawing: 1000 objects in the model are drawn as 220/,
    );
    assert.match(lines, /\n {2}recommendation: .*\nmemory: /);
    assert.deepEqual(
      JSON.parse(JSON.stringify(result)).drawing,
      result.drawing,
    );
  });

  it("is a benchmark still where the page says nothing of its drawing", async () => {
    for (const draws of [
      undefined,
      async (): Promise<PageDrawStats> => {
        throw new Error("an older page");
      },
    ]) {
      const result = await benchmarkScript({
        script: "cube",
        width: 320,
        height: 180,
        frames: framesWith(draws, { opened: 0, drawn: 0, stats: 0 }),
      });
      assert.equal(result.ok, true);
      assert.ok(!("drawing" in result));
      assert.ok(result.render && result.bottleneck);
      assert.doesNotMatch(describeBenchmark("a.shape", result), /drawing:/);
    }
  });
});
