import { it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
  readdir,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { production } from "../src/cli/production";

async function project(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "mulmo-journal-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "shots"));
  const file = join(dir, "shots", "01.shape");
  await writeFile(file, "// 朝\r\ncube\r\n");
  const run = async (...args: string[]) =>
    JSON.parse(await production(["production", ...args], dir));
  return { dir, file, run, journal: join(dir, ".mulmo3d-production") };
}

it("checkpoints explicit shots and contracts, reports pending work and restores either revision without overwriting", async (t) => {
  const { dir, file, run } = await project(t);
  await writeFile(join(dir, "scene.json"), '{"title":"Morning"}');
  const initial = await run("init", "shots/01.shape", "--note", "blocking");
  assert.equal(initial.revision, 1);
  assert.equal(initial.files.length, 1);
  assert.equal(initial.files[0].bytes, Buffer.byteLength("// 朝\r\ncube\r\n"));
  await writeFile(file, "sphere");
  assert.deepEqual((await run("status")).pending, {
    changed: ["shots/01.shape"],
    missing: [],
  });
  const saved = await run("checkpoint", "scene.json", "--note", "revised");
  assert.equal(saved.revision, 2);
  assert.deepEqual(saved.changed, ["shots/01.shape", "scene.json"]);
  assert.notEqual(saved.files[0].sha256, initial.files[0].sha256);
  assert.deepEqual((await run("status")).pending, { changed: [], missing: [] });
  await writeFile(file, "unsaved");
  const old = await run("resume", "--revision", "1", "--out", "first");
  assert.equal(old.note, "blocking");
  assert.equal(
    await readFile(join(old.out, "shots/01.shape"), "utf8"),
    "// 朝\r\ncube\r\n",
  );
  assert.deepEqual(await readdir(old.out), ["shots"]);
  await assert.rejects(run("resume", "--out", "first"), /EEXIST/);
  assert.equal(await readFile(file, "utf8"), "unsaved");
  await rm(file);
  assert.deepEqual((await run("status")).pending.missing, ["shots/01.shape"]);
  await assert.rejects(run("checkpoint"), /ENOENT/);
  const last = await run("resume", "--out", "latest");
  assert.equal(last.revision, 2);
  assert.equal(
    await readFile(join(last.out, "shots/01.shape"), "utf8"),
    "sphere",
  );
  assert.equal(
    await readFile(join(last.out, "scene.json"), "utf8"),
    '{"title":"Morning"}',
  );
});

it("deduplicates repeated content and protects journal and output paths", async (t) => {
  const { dir, run, journal } = await project(t);
  for (const path of ["../outside.shape", "secret.png", "missing.json"])
    await assert.rejects(run("init", path));
  await run("init", "shots/01.shape");
  await assert.rejects(run("init", "shots/01.shape"), /EEXIST/);
  const repeated = await run("checkpoint", "--note", "approved");
  assert.deepEqual(repeated.changed, []);
  assert.equal((await readdir(journal)).length, 3);
  await assert.rejects(
    run("resume", "--out", "lost", "--revision", "3"),
    /revision/,
  );
  await assert.rejects(
    run("resume", "--out", ".mulmo3d-production/sub"),
    /journal/,
  );
  await writeFile(join(journal, repeated.files[0].sha256), "corrupted");
  await assert.rejects(run("resume", "--out", "lost"), /Damaged/);
  assert.ok(!(await readdir(dir)).includes("lost"));
  repeated.files[0].file = "../escape.shape";
  await writeFile(join(journal, "revision-2.json"), JSON.stringify(repeated));
  await assert.rejects(run("resume", "--out", "lost"), /inside the project/);
});
