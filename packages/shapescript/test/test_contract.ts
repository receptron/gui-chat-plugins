import { it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { contract, evaluateContract } from "../src/cli/contract";

const scene = `camera {
 position 0 0 5
 target 0 0 0
}
animate {
 name "Hero"
 key 0 position 0 0 0
 key 2 position 1 0 0
 cube
}
`;
const shot = { subject: "Hero", times: [0, 1, 2] };
const args = ["contract", "scene.shape", "--spec", "shots.json"];
async function fixture<T>(
  script: string,
  spec: unknown,
  run: (cwd: string) => Promise<T>,
) {
  const cwd = await mkdtemp(path.join(tmpdir(), "shot-"));
  try {
    await writeFile(path.join(cwd, "scene.shape"), script);
    await writeFile(path.join(cwd, "shots.json"), JSON.stringify(spec));
    return await run(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

it("uses the source bytes, script camera, aspect and animated model at each time", async () => {
  const raw = scene.replaceAll("\n", "\r\n");
  await fixture(
    raw,
    {
      duration: 2,
      shots: [
        {
          ...shot,
          margin: 0.1,
          minHeight: 0.19,
          maxHeight: 0.2,
          centerX: [0.45, 0.61],
          centerY: [0.49, 0.51],
        },
      ],
    },
    async (cwd) => {
      const { report, script } = await evaluateContract(args, cwd);
      assert.equal(script, raw);
      assert.equal(
        report.sourceSha256,
        createHash("sha256").update(raw).digest("hex"),
      );
      assert.equal(report.ok, true);
      assert.equal(report.width, 960);
      assert.equal(report.height, 540);
      const [start, middle, end] = report.samples;
      assert.ok(start?.bounds && middle?.bounds && end?.bounds);
      const [left, top, right, bottom] = start.bounds;
      assert.ok(Math.abs(bottom - top - Math.sqrt(3) / 9) < 1e-8);
      assert.ok(Math.abs((bottom - top) / (right - left) - 960 / 540) < 1e-8);
      assert.ok(middle.bounds[0] > left && end.bounds[0] > middle.bounds[0]);
      const json = await contract([...args, "--json"], cwd);
      assert.deepEqual(JSON.parse(json.report), report);
    },
  );
});

it("evaluates keyed cameras, collecting framing and timing failures in input order", async () => {
  const moving = `camera {
 key 0 position 0 0 5 target 0 0 0
 key 2 position 8 0 5 target 8 0 0
}
animate {
 name "Hero"
 key 0 position 0 0 0
 key 2 position 0 0 0
 cube
}`;
  await fixture(
    moving,
    {
      duration: 3,
      shots: [{ ...shot, times: [2, 0, 3], centerX: [0.4, 0.6] }],
    },
    async (cwd) => {
      const { report } = await evaluateContract(args, cwd);
      assert.equal(report.ok, false);
      assert.match(report.issues.join(), /duration/);
      assert.match(report.samples[0]?.issues.join() ?? "", /centerX/);
      assert.deepEqual(report.samples[1]?.issues, []);
      assert.match(report.samples[2]?.issues.join() ?? "", /duration/);
      const out = await contract(args, cwd);
      assert.equal(out.ok, false);
      assert.match(out.report, /Hero @ 2s/);
    },
  );
});

it("refuses unknown, ambiguous and behind-camera subjects", async () => {
  const script =
    scene + 'cube { name "Hero" }\ncube {\n name "Hidden"\n position 0 0 8\n}';
  const shots = ["Hero", "Hidden", "Missing"].map((subject) => ({
    subject,
    times: [0],
  }));
  await fixture(script, { shots }, async (cwd) => {
    const out = await contract(args, cwd);
    assert.equal(out.ok, false);
    assert.match(out.report, /Ambiguous/);
    assert.match(out.report, /depth/);
    assert.match(out.report, /Unknown/);
  });
});

it("fails closed on invalid expectations, missing camera or unresolved imports", async () => {
  for (const [script, spec] of [
    [scene, { shots: [{ ...shot, centerX: [0.5, 0.2] }] }],
    [scene, { shots: [{ ...shot, times: Array(257).fill(0) }] }],
    [scene, { shots: [{ ...shot, times: [-1] }] }],
    [scene, { shots: [{ ...shot, minHieght: 0.2 }] }],
    [scene, { width: 0, shots: [shot] }],
    ["cube", { shots: [shot] }],
    ['import "demo/hero@1.0" as Hero\nHero\n' + scene, { shots: [shot] }],
  ] as const) {
    await fixture(script, spec, async (cwd) => {
      const out = await contract([...args, "--json"], cwd);
      assert.equal(out.ok, false);
      assert.ok(JSON.parse(out.report).error);
    });
  }
});
