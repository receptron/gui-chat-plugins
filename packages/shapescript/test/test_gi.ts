import { it } from "node:test";
import assert from "node:assert/strict";
import { Mesh, Data3DTexture } from "three";
import { bakeProbes, gi } from "../src/cli/gi";
import { decodeGrid } from "../src/shapescript/irradiance";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const slab = `light {
 position 0 2 0
 color 1 1 1 1
}
cube {
 size 4 .1 4
 color .8 0 0
}
animate {
 key 0 position 0 .5 0
 key 1 position 1 .5 0
 sphere { size .4 }
}`;
it("samples a red static floor and excludes the moving receiver", () => {
  const root = astToThreeJS(parseShapeScript(slab));
  const baked = bakeProbes(root, 4, 48, 1);
  assert.equal(baked.skipped, 1);
  assert.equal(baked.triangles, 12);
  assert.equal(baked.data, bakeProbes(root, 4, 48, 1).data);
  const g = decodeGrid(baked.data);
  assert.ok(g.rgb.some((x) => x > 0));
  assert.ok(g.rgb.every((x, i) => i % 3 === 0 || x === 0));
  const total = (side: number) =>
    g.rgb
      .slice(side * baked.probes * 3, (side + 1) * baked.probes * 3)
      .reduce((a, b) => a + b, 0);
  assert.ok(total(3) > total(2));
  assert.throws(() => bakeProbes(root, 17), /grid/);
});
it("keeps generated GI local, portable and bounded", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gi-"));
  try {
    await writeFile(join(dir, "test.shape"), slab);
    const args = ["gi", "test.shape", "--grid", "3", "-o", "baked.shape"];
    await gi(args, dir);
    await assert.rejects(gi(args, dir), /EEXIST/);
    const source = await readFile(join(dir, "baked.shape"), "utf8");
    const scene = parseShapeScript(source);
    const gridOf = (drawTextures: boolean) => {
      const textures = new Set<Data3DTexture>();
      const root = astToThreeJS(scene, { drawTextures });
      let receivers = 0;
      root.traverse((obj) => {
        if (obj instanceof Mesh && obj.material.mulmoGrid) {
          textures.add(obj.material.mulmoGrid);
          receivers++;
        }
      });
      return [receivers, textures.size];
    };
    assert.deepEqual(gridOf(true), [2, 1]);
    assert.deepEqual(gridOf(false), [0, 0]);
    for (const bad of [
      source.replace("GI1:", "BAD:"),
      source.replace("strength 1", "strength -1"),
      source + "\nirradiance {}",
    ])
      assert.throws(() => astToThreeJS(parseShapeScript(bad)), /irradiance/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
