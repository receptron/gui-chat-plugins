import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { rigidSource, rigidImport } from "../src/cli/rigidImport";
import { buildScene } from "../src/cli/check";
import { poseModel } from "../src/shapescript/pose";
import { Quaternion } from "three";
const id = "1152921504606846976";
const body = {
  id,
  vertices: [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
  ],
  faces: [[0, 1, 2]],
  poses: [null, [1, 2, 3, 0, 0, 1, 1], null, [2, 3, 4, 0, 0, 0, 1]],
};
const take = { version: 1, fps: 24, up: "+Z", bodies: [body] };
it("maps positions and rotations once, preserves long IDs and steps visibility when rewinding", () => {
  for (const up of ["+Y", "+Z"]) {
    const script = rigidSource({
      ...take,
      up,
      bodies: [body, { ...body, id: "1152921504606846977" }],
    });
    const root = buildScene(script);
    const obj = root.getObjectByName("piece-" + id);
    assert.ok(obj);
    assert.ok(root.getObjectByName("piece-1152921504606846977"));
    for (const tick of [0, 1, 2, 3, 1, 0]) {
      poseModel(root, tick / 24);
      assert.equal(obj.visible, tick % 2 === 1);
      if (tick === 1) {
        assert.deepEqual(
          obj.position.toArray(),
          up === "+Z" ? [1, 3, -2] : [1, 2, 3],
        );
        const q =
          up === "+Z" ? new Quaternion(0, 1, 0, 1) : new Quaternion(0, 0, 1, 1);
        assert.ok(obj.quaternion.angleTo(q.normalize()) < 1e-6);
      }
    }
  }
});
it("rejects lossy IDs, duplicate tracks, topology errors and malformed pose samples", () => {
  for (const b of [
    { id: Number(id) },
    { id: 'bad"ID' },
    { poses: [null, null] },
    { poses: [[0, 0, 0, 0, 0, 0, 0], null] },
    { vertices: [[1, 2, Infinity]] },
    { faces: [[0, 2, 3]] },
  ]) {
    assert.throws(() => rigidSource({ ...take, bodies: [{ ...body, ...b }] }));
  }
  assert.throws(() => rigidSource({ ...take, bodies: [body, body] }), /unique/);
  assert.throws(() => rigidSource({ ...take, up: "+X" }), /up/);
  assert.throws(
    () =>
      rigidSource({
        ...take,
        bodies: [{ ...body, poses: Array(513).fill(null) }],
      }),
    /512/,
  );
});
it("writes a checked take without overwriting an existing output", async () => {
  const dir = await mkdtemp(join(tmpdir(), "rigid-test-"));
  try {
    await writeFile(join(dir, "input.json"), JSON.stringify(take));
    const run = () =>
      rigidImport(["rigid-import", "input.json", "-o", "out.shape"], dir);
    await run();
    assert.equal(
      await readFile(join(dir, "out.shape"), "utf8"),
      rigidSource(take),
    );
    await assert.rejects(run, /EEXIST/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
