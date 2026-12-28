import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planWorld, runWorld } from "../src/cli/world";
import { migrateWalk, restoreWalk } from "../src/cli/walk";

it("migrates only validated walk saves, remapping row and column and keeping compatible cuts", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "walk-migrate-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const write = (name: string, value: unknown) =>
    writeFile(join(cwd, name), JSON.stringify(value));
  const old = { map: ["S.T", "..."], density: 1 };
  const current = { map: ["S..T", "=..."], density: 1, seed: 5 };
  const snapshot = {
    key: planWorld(old).key,
    at: 4,
    dir: 2,
    removed: ["tree:0:1", "tree:1:1"],
  };
  await write("old.json", old);
  await write("save.json", snapshot);
  const run = async (spec: unknown, ...flags: string[]) => {
    await write("new.json", spec);
    let out = "";
    await runWorld(["new.json", ...flags], cwd, (line) => {
      out += line;
    });
    return JSON.parse(out);
  };
  const state = ["--state", "save.json"];
  const migrate = ["--migrate", "old.json"];
  const flags = [...state, ...migrate];
  await assert.rejects(run(current, ...state), /changed map/);
  await assert.rejects(run(current, ...migrate), /requires --state/);
  const { world, save, migration } = await run(current, ...flags);
  assert.deepEqual(save, {
    key: planWorld(current).key,
    at: 5,
    dir: 2,
    removed: ["tree:1:1"],
  });
  assert.deepEqual(restoreWalk(world, save), save);
  assert.deepEqual(migration, { from: snapshot.key, dropped: ["tree:0:1"] });
  for (const change of [{ cell: 5 }, { origin: [1, 0] }])
    await assert.rejects(
      run({ ...current, ...change }, ...flags),
      /origin and cell/,
    );
  await assert.rejects(
    run({ ...current, map: ["S..T", ".X.."] }, ...flags),
    /unreachable/,
  );
  await write("save.json", { ...snapshot, at: 5, removed: ["tree:2:1"] });
  await assert.rejects(
    run({ ...current, map: ["ST", "..", ".."] }, ...flags),
    /outside/,
  );
  for (const change of [
    { key: "wrong" },
    { removed: [] },
    { removed: ["tree:50:2"] },
  ]) {
    await write("save.json", { ...snapshot, ...change });
    await assert.rejects(run(current, ...flags), /Invalid save|unreachable/);
  }
});

it("drops cuts isolated by the new terrain and rejects impossible cuts on the source map", () => {
  const before = planWorld({ map: ["ST", "==", ".."], density: 1 });
  const after = planWorld({ map: ["ST", "~~", ".."], density: 1 });
  const cut = { key: before.key, at: 0, dir: 0, removed: ["tree:0:2"] };
  const { save, migration } = migrateWalk(before, after, cut);
  assert.deepEqual(save.removed, []);
  assert.deepEqual(migration.dropped, cut.removed);
  assert.throws(
    () => migrateWalk(after, before, { ...cut, key: after.key }),
    /tree cut is unreachable/,
  );
});
