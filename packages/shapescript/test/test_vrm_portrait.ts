import { it } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { loadVrmLibrary } from "../src/vrm/index";
import { disposeObject3D } from "../src/shapescript/dispose";
import { syntheticVrm } from "./syntheticVrm";

function legacy(uri?: string) {
  return syntheticVrm({
    edit(json) {
      const { humanBones } = json.extensions.VRMC_vrm.humanoid as {
        humanBones: Record<string, { node: number }>;
      };
      Reflect.deleteProperty(json.extensions, "VRMC_vrm");
      Object.assign(json.extensions, {
        VRM: {
          specVersion: "0.0",
          meta: { title: "Local", author: "test" },
          humanoid: {
            humanBones: Object.entries(humanBones).map(([bone, b]) => ({
              bone,
              node: b.node,
            })),
          },
        },
      });
      const used = (json as unknown as { extensionsUsed: string[] })
        .extensionsUsed;
      used[used.indexOf("VRMC_vrm")] = "VRM";
      if (uri) json.images = [{ uri }];
    },
  });
}
it("VRM 0.x preview is opt-in, rotates the legacy root only, and retains file isolation", async (t) => {
  const files = { "old.vrm": legacy(), "new.vrm": syntheticVrm() };
  await assert.rejects(loadVrmLibrary(files), /VRM 0\.x/);
  const options = { experimentalVrm0: true };
  await assert.rejects(
    loadVrmLibrary({ "a.vrm": legacy("external.png") }, options),
    /outside itself/,
  );
  const library = await loadVrmLibrary(files, options);
  const old = library.create("old.vrm"),
    current = library.create("new.vrm");
  t.after(() => {
    disposeObject3D(old);
    disposeObject3D(current);
    library.dispose();
  });
  assert.ok(old.getWorldDirection(new Vector3()).z < -0.99);
  assert.ok(current.getWorldDirection(new Vector3()).z > 0.99);
});
