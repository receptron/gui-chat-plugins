import { it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildScene } from "../src/cli/check";
import { poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { Quaternion, Vector3 } from "three";

it(
  "converts Z-up fracture keys, hides missing samples and restores exact IDs on reverse seeks",
  { skip: !process.env.MULMO3D_PYTHON },
  () => {
    const keys = execFileSync(
      process.env.MULMO3D_PYTHON ?? "python3",
      [
        "-B",
        "-c",
        `
from fracture import track
p=18446744073709551615
a={p:((1,2,3),(0,0,1,1))}
print("\\n".join(track(p,[a,{},a],24)))
`,
      ],
      {
        cwd: fileURLToPath(new URL("../demos/physics/", import.meta.url)),
        encoding: "utf8",
      },
    );
    const model = buildScene(`animate {
 name "piece-18446744073709551615"
 ease linear
 ${keys}
 cube {}
}`);
    try {
      const piece = model.getObjectByName("piece-18446744073709551615");
      assert.ok(piece);
      for (const tick of [0, 1, 2, 1, 0]) {
        poseModel(model, tick / 24);
        assert.ok(Math.abs(piece.scale.x - (tick === 1 ? 0 : 1)) < 0.001);
        if (tick !== 1) {
          assert.deepEqual(piece.position.toArray(), [1, 3, -2]);
          assert.ok(
            piece.quaternion.angleTo(
              new Quaternion().setFromAxisAngle(
                new Vector3(0, 1, 0),
                Math.PI / 2,
              ),
            ) < 1e-6,
          );
        }
      }
    } finally {
      disposeObject3D(model);
    }
  },
);
