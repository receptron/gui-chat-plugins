// The report of a built model: what `presentShapeScript` tells the agent
// about what it made, and what the View shows of what it drew. Every case
// here is a script that BUILDS — the engine has nothing to complain about —
// and is not what its author meant.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  executePresentShapeScript,
  describeShapeReport,
  shapeReportOf,
  summarizeShapeReport,
  type ShapeReport,
} from "../src/core/index";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  ensureCsgEngine,
  type CsgEngine,
} from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";

const context = {} as Parameters<typeof executePresentShapeScript>[0];

const ENGINES: CsgEngine[] = ["three-bvh-csg", "manifold"];

function reportOf(script: string, csgEngine?: CsgEngine): ShapeReport {
  const group = astToThreeJS(
    parseShapeScript(script),
    csgEngine ? { csgEngine } : {},
  );
  try {
    return shapeReportOf(group);
  } finally {
    disposeObject3D(group);
  }
}

const MISSED = `difference {
  sphere { size 2 }
  cube { position 5 0 0 }
}`;

// Turned, so its caps are flat only to Float32: manifold hands it back with
// its volume moved by 2.5e-8, which a volume-only test reads as a cut.
const MISSED_TURNED = `difference {
  cylinder {
    size 2
    orientation 0.13 0.2 0.3
  }
  sphere { position 5 0 0 }
}`;

// A real cut that removes 1.6e-11 of the cube: smaller than the rounding
// above, and still a cut.
const NOTCH = `difference {
  cube { size 2 }
  cube {
    size 0.001
    position 1 1 1
  }
}`;

describe("the report of a model", () => {
  it("gives the size by vertex, and counts what is drawn", () => {
    const report = reportOf(`cube { size 2 1 4 }
sphere { position 3 0 0 }
path {
  point 0 0
  point 1 1
}`);
    assert.deepEqual(
      report.size?.map((value) => Number(value.toFixed(3))),
      [4.5, 1.5, 4],
    );
    assert.equal(report.meshes, 2);
    assert.equal(report.paths, 1);
    assert.ok(report.triangles > 12);
    assert.deepEqual(report.warnings, []);
    assert.deepEqual(report.csg, []);
  });

  // A ball's own box is a cube, and that cube turned an eighth is 1.41 wide.
  // The ball is still 1 wide: the size is its vertices', not its box's.
  it("measures a turned shape by its vertices, not by its turned box", () => {
    const report = reportOf(`sphere {
  orientation 0.25
}`);
    for (const extent of report.size ?? [])
      assert.ok(extent > 0.99 && extent < 1.001, `extent is ${extent}`);
  });

  it("warns that a script which places nothing draws nothing", () => {
    const report = reportOf("define side 2");
    assert.equal(report.size, null);
    assert.equal(report.warnings.length, 1);
    assert.match(report.warnings[0] ?? "", /^Nothing is drawn/);
    assert.equal(summarizeShapeReport(report), "Nothing is drawn.");
  });

  for (const engine of ENGINES) {
    describe(`CSG blocks, with ${engine}`, () => {
      it("warns of a difference whose cutter misses", async () => {
        await ensureCsgEngine(engine);
        for (const script of [MISSED, MISSED_TURNED]) {
          const report = reportOf(script, engine);
          assert.equal(report.csg.length, 1);
          assert.equal(report.csg[0]?.unchanged, 1, script);
          assert.equal(report.warnings.length, 1);
          assert.match(
            report.warnings[0] ?? "",
            /^line 1: `difference` removed nothing: /,
          );
        }
      });

      it("does not call a small cut no cut", async () => {
        await ensureCsgEngine(engine);
        const report = reportOf(NOTCH, engine);
        assert.equal(report.csg[0]?.unchanged, 0);
        assert.deepEqual(report.warnings, []);
        assert.match(
          describeShapeReport(report),
          /`difference` of 2 shapes removed under 0\.001% of the first/,
        );
      });

      // A cutter that shaves one face: manifold answers a box of twelve
      // triangles, as the cube was, and 5e-7 or 6e-8 of its volume is gone.
      // Only the box says it was cut.
      it("does not call a shaved face no cut", async () => {
        await ensureCsgEngine(engine);
        for (const x of ["1.999999", "1.9999999"]) {
          const report = reportOf(
            `difference {
  cube { size 2 }
  cube {
    size 2
    position ${x} 0 0
  }
}`,
            engine,
          );
          assert.equal(report.csg[0]?.unchanged, 0, `position ${x}`);
          assert.deepEqual(report.warnings, [], `position ${x}`);
        }
      });

      it("says how much a cut removed", async () => {
        await ensureCsgEngine(engine);
        const report = reportOf(
          `difference {
  cube { size 2 }
  cube {
    size 2
    position 1 0 0
  }
}`,
          engine,
        );
        assert.deepEqual(report.warnings, []);
        assert.ok(Math.abs((report.csg[0]?.kept ?? 0) - 0.5) < 1e-6);
        assert.match(
          describeShapeReport(report),
          /line 1: `difference` of 2 shapes removed 50% of the first/,
        );
      });

      it("warns of a block that leaves nothing, and that nothing is drawn", async () => {
        await ensureCsgEngine(engine);
        const cases: [string, RegExp][] = [
          [
            "difference {\n  cube\n  cube { size 3 }\n}",
            /^line 1: `difference` left nothing: the shapes after the first cover all of it/,
          ],
          [
            "intersection {\n  cube\n  cube { position 4 0 0 }\n}",
            /^line 1: `intersection` left nothing: there is no place all of its shapes share/,
          ],
        ];
        for (const [script, expected] of cases) {
          const report = reportOf(script, engine);
          assert.equal(report.csg[0]?.empty, 1, script);
          assert.equal(report.warnings.length, 2);
          assert.match(report.warnings[0] ?? "", /^Nothing is drawn/);
          assert.match(report.warnings[1] ?? "", expected);
        }
      });

      it("warns of an intersection that keeps all of its first shape", async () => {
        await ensureCsgEngine(engine);
        const report = reportOf(
          "intersection {\n  sphere\n  cube { size 4 }\n}",
          engine,
        );
        assert.match(
          report.warnings[0] ?? "",
          /^line 1: `intersection` removed nothing: the first shape lies inside all the others/,
        );
      });

      // One block of the source, run six times: one record, and the warning
      // says how many of the runs it is about.
      it("keeps one record for a block a loop runs, counting the runs", async () => {
        await ensureCsgEngine(engine);
        const report = reportOf(
          `for i in 1 to 6 {
  difference {
    cube { position (i * 2) 0 0 }
    sphere {
      size 0.5
      position (i * 2 + (i % 2) * 3) 0 0
    }
  }
}`,
          engine,
        );
        assert.equal(report.csg.length, 1);
        assert.equal(report.csg[0]?.line, 2);
        assert.equal(report.csg[0]?.runs, 6);
        assert.equal(report.csg[0]?.unchanged, 3);
        assert.match(
          report.warnings[0] ?? "",
          /^line 2: `difference` removed nothing in 3 of 6 runs: /,
        );
        assert.match(
          describeShapeReport(report),
          /line 2: `difference` of 2 shapes, run 6 times/,
        );
      });

      it("records a nested block and the block around it, each at its line", async () => {
        await ensureCsgEngine(engine);
        const report = reportOf(
          `difference {
  union {
    cube
    cube { position 0.5 0 0 }
  }
  sphere {
    size 0.2
    position 4 4 4
  }
}`,
          engine,
        );
        assert.deepEqual(
          report.csg.map(({ operation, line }) => [operation, line]),
          [
            ["union", 2],
            ["difference", 1],
          ],
        );
        assert.equal(report.warnings.length, 1);
        assert.match(report.warnings[0] ?? "", /^line 1: `difference`/);
      });

      // A shape inside a scaled group reaches the block with the scale on
      // its matrix, not in its geometry: its volume is the placed one.
      it("measures a first shape that a group scaled where it is placed", async () => {
        await ensureCsgEngine(engine);
        const scaled = (cutter: string): ShapeReport =>
          reportOf(
            `difference {
  group {
    size 2
    cube
  }
  cube {
    size 2
    position ${cutter}
  }
}`,
            engine,
          );
        assert.equal(scaled("5 0 0").csg[0]?.unchanged, 1);
        const cut = scaled("1 0 0").csg[0];
        assert.ok(Math.abs((cut?.kept ?? 0) - 0.5) < 1e-6, `kept ${cut?.kept}`);
      });

      it("has nothing to say of a union, a stencil or a block of one shape", async () => {
        await ensureCsgEngine(engine);
        for (const script of [
          "union {\n  cube\n  cube { position 4 0 0 }\n}",
          "stencil {\n  cube\n  sphere { position 0.5 0 0 }\n}",
          "difference {\n  cube\n}",
        ])
          assert.deepEqual(reportOf(script, engine).warnings, [], script);
      });
    });
  }

  // The volumes are compared where the block is, before it is placed: a block
  // inside a scaled, mirrored group is the same block.
  it("compares volumes in the block's own space", () => {
    for (const size of ["3", "-1 1 1", "0.01"]) {
      const missed = reportOf(
        `group {\n  size ${size}\n  difference {\n    sphere\n    cube { position 9 0 0 }\n  }\n}`,
      );
      assert.equal(missed.csg[0]?.unchanged, 1, `size ${size}`);
      const cut = reportOf(
        `group {\n  size ${size}\n  difference {\n    cube\n    cube { position 0.5 0 0 }\n  }\n}`,
      );
      assert.ok(
        Math.abs((cut.csg[0]?.kept ?? 0) - 0.5) < 1e-6,
        `size ${size}: kept ${cut.csg[0]?.kept}`,
      );
    }
  });

  it("does not compare volumes for a flat first shape", () => {
    const report = reportOf(
      "difference {\n  fill { square }\n  cube { position 4 0 0 }\n}",
    );
    assert.equal(report.csg[0]?.kept, undefined);
    assert.deepEqual(report.warnings, []);
  });

  it("lists at most twenty blocks and counts the rest", () => {
    const blocks = Array.from(
      { length: 23 },
      (_, i) => `union {\n  cube { position ${i * 2} 0 0 }\n}`,
    ).join("\n");
    const text = describeShapeReport(reportOf(blocks));
    assert.equal(text.match(/`union`/g)?.length, 20);
    assert.match(text, /… and 3 more$/);
  });
});

describe("presentShapeScript's report", () => {
  it("returns the report to the agent, in the message and as jsonData", async () => {
    const result = await executePresentShapeScript(context, {
      title: "Cube",
      script: "cube { size 2 }",
    });
    assert.ok(result.data);
    assert.equal(
      result.message,
      "Created 3D visualization: Cube\nSize 2 x 2 x 2 units (x y z), 1 mesh, 12 triangles.",
    );
    // (Beside it, the budgets the build used: test_diagnostics.ts.)
    assert.ok(result.jsonData);
    const { usage, ...json } = result.jsonData;
    assert.ok(usage);
    assert.deepEqual(json, {
      report: {
        size: [2, 2, 2],
        meshes: 1,
        paths: 0,
        triangles: 12,
        csg: [],
        warnings: [],
      },
    });
    assert.doesNotMatch(result.instructions ?? "", /warning/i);
    // The View draws from `data`, and builds its own report: none in there.
    assert.deepEqual(Object.keys(result.data), ["script"]);
  });

  // A warning below a list is a warning nobody acts on: it is the second
  // line of the message, and the instructions begin with it.
  it("puts warnings second in the message and first in the instructions", async () => {
    const result = await executePresentShapeScript(context, {
      title: "Ball",
      script: MISSED,
    });
    assert.ok(result.data, "a model with warnings is still shown");
    const lines = (result.message ?? "").split("\n");
    assert.equal(lines[1], "Warnings:");
    assert.match(lines[2] ?? "", /^ {2}line 1: `difference` removed nothing/);
    assert.match(
      result.instructions ?? "",
      /^The model was built with warnings/,
    );
    assert.match(result.instructions ?? "", /displayed to the user/);
  });

  it("keeps the skipped commands and print lines after the report", async () => {
    const result = await executePresentShapeScript(context, {
      title: "Lit",
      script: 'cube\nprint "side" 1\nlight {\n shadow 1\n}',
    });
    const message = result.message ?? "";
    assert.ok(
      message.indexOf("Size 1 x 1 x 1") < message.indexOf("Not rendered:"),
    );
    assert.match(message, /Output:\nside 1/);
  });

  it("carries no report with an error", async () => {
    const result = await executePresentShapeScript(context, {
      title: "Broken",
      script: "cube { size missing }",
    });
    assert.equal(result.data, undefined);
    assert.deepEqual(Object.keys(result.jsonData ?? {}), ["error"]);
  });
});
