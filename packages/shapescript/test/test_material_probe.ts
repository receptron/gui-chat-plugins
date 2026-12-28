import assert from "node:assert/strict";
import { it } from "node:test";
import { tmpdir } from "node:os";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { material } from "../src/cli/material";

it("reports CPU shade intermediates separately per sample and flags non-finite values", async () => {
  const dir = await mkdtemp(join(tmpdir(), "probe-"));
  try {
    await writeFile(
      join(dir, "probe.shape"),
      `export define Test shader {
 params 2 0 0 0
 glsl "vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
 float wave = p.x*params.x + time;
 float ratio = n.z/wave;
 return vec4(vec3(wave),ratio);
 }"
}`,
    );
    const probe = async (samples: unknown) => {
      await writeFile(join(dir, "points.json"), JSON.stringify(samples));
      return JSON.parse(
        await material(
          ["material", "probe", "probe.shape", "points.json"],
          dir,
        ),
      );
    };
    const { samples } = await probe([
      { p: [1, 0, 0], time: 1, n: [0, 0, 4] },
      { p: [0, 0, 0] },
    ]);
    assert.deepEqual(samples[0].trace.shade_l0, [3]);
    assert.deepEqual(samples[0].output.color, [1, 1, 1]);
    assert.equal(samples[0].output.height, Math.fround(1 / 3));
    assert.deepEqual(samples[1].nonFinite, ["shade_l1", "return"]);
    assert.equal(samples[1].output.height, 0);
    for (const invalid of [
      [],
      Array(257).fill({ p: [0, 0, 0] }),
      [{ p: [0, 0, 0], n: [0, 0, 0] }],
      [{ p: [1e100, 1, 0] }],
      [{ p: [1, 2, 3], typo: 1 }],
    ]) {
      await assert.rejects(probe(invalid), /sample/);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
