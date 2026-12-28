import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSwarm, type SwarmBehavior } from "../src/shapescript/swarm";
import { withSteering } from "../src/shapescript/swarmSteering";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import { seekPose } from "../src/shapescript/pose";
import { InstancedMesh } from "three";

const still: SwarmBehavior = {
  key: "still",
  radius: 1,
  accelerate: () => [0, 0, 0],
};
const self = { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
it("guides toward the moving target then matches velocity, and flees only inside the radius", () => {
  const guide = withSteering(still, [
    { mode: "guide", values: [0, 0, 0, 1, 2, 1, 0, 0] },
  ]);
  assert.deepEqual(guide.accelerate(self, [], 2), [5, 0, 0]);
  assert.deepEqual(
    guide.accelerate({ ...self, x: 2, vx: 1 }, [], 2),
    [0, 0, 0],
  );
  const flee = withSteering(still, [
    { mode: "flee", values: [1, 0, 0, 2, 4, 1, 0, 0] },
  ]);
  assert.deepEqual(flee.accelerate(self, [], 0), [-2, 0, 0]);
  assert.deepEqual(flee.accelerate(self, [], 1), [0, 0, 0]);
});
it("anticipates a direct hit and leaves separating agents alone", () => {
  const rule = withSteering(still, [
    { mode: "avoid", values: [1, 0, 0, 0.3, 6] },
  ]);
  assert.deepEqual(rule.accelerate({ ...self, vx: 2 }, []), [0, 0, -6]);
  assert.deepEqual(rule.accelerate({ ...self, vx: -2 }, []), [0, 0, 0]);
});
it("restores moving guidance from a checkpoint only with matching rules", () => {
  const options = {
    name: "Flight",
    seed: 6,
    count: 20,
    spawn: { size: [2, 2, 2] as const },
    behavior: withSteering(still, [
      { mode: "guide", values: [0, 1, 2, 0.5, 2, 0.5, 0, 0] },
    ]),
  };
  const a = createSwarm(options);
  a.sample(2);
  const b = createSwarm(options, a.save());
  assert.deepEqual(a.sample(3.14), b.sample(3.14));
  assert.throws(
    () => createSwarm({ ...options, behavior: still }, a.save()),
    /checkpoint/,
  );
});
it("seeks the example with identical matrices at 30 and 60 fps", () => {
  const source = readFileSync(
    new URL("../demos/swarm/Guidance.shape", import.meta.url),
    "utf8",
  );
  function matrices(fps: number) {
    const root = astToThreeJS(parseShapeScript(source));
    try {
      const mesh = root.getObjectByProperty("isInstancedMesh", true);
      assert.ok(mesh instanceof InstancedMesh);
      for (let frame = 0; frame < fps * 3; frame++) seekPose(root, frame / fps);
      seekPose(root, 3);
      const result = mesh.instanceMatrix.array.slice();
      seekPose(root, 6);
      seekPose(root, 3);
      assert.deepEqual(result, mesh.instanceMatrix.array);
      return result;
    } finally {
      disposeObject3D(root);
    }
  }
  assert.deepEqual(matrices(30), matrices(60));
  assert.deepEqual(matrices(0), matrices(60));
});
it("refuses unknown modes, bad argument counts, invalid bounds and excessive rules", () => {
  for (const rule of [
    "hunt 1 2 3 4 5",
    "guide 0 0 0 2",
    "guide 0 0 0 2 2 1",
    "avoid 0 0 0 0 2",
    "flee 0 0 0 2 101",
    Array(9).fill("guide 0 0 0 2 2").join("\nsteer "),
  ]) {
    assert.throws(
      () =>
        astToThreeJS(
          parseShapeScript(
            "define Dart { cube {} }\nswarm Flight {\nmodel Dart\nsteer " +
              rule +
              "\n}",
          ),
        ),
      /steer/,
    );
  }
});

it("tracks an earlier centroid across seeks and holds its final position", () => {
  const source = readFileSync(
    new URL("../demos/swarm/Pursuit.shape", import.meta.url),
    "utf8",
  );
  function follow(script: string, times: number[]) {
    const root = astToThreeJS(parseShapeScript(script));
    try {
      const mesh = root
        .getObjectByName("Followers")
        ?.getObjectByProperty("isInstancedMesh", true);
      assert.ok(mesh instanceof InstancedMesh);
      for (const time of times) seekPose(root, time);
      return mesh.instanceMatrix.array.slice();
    } finally {
      disposeObject3D(root);
    }
  }
  const result = follow(source, [7]);
  assert.deepEqual(result, follow(source, [0.45, 2.3, 8, 1, 7]));
  assert.notDeepEqual(
    result,
    follow(source.replace("seed 18", "seed 19"), [7]),
  );
  assert.throws(
    () => follow(source.replace('guide "Leaders"', 'guide "Followers"'), [1]),
    /earlier swarm/,
  );
  assert.throws(
    () =>
      follow(
        source.replace(
          "steer guide 1 0 -3 1.5 2 1 0 .95",
          'steer flee "Followers" 1 2',
        ),
        [1],
      ),
    /earlier swarm/,
  );
  assert.throws(
    () => follow(source.replace('guide "Leaders"', 'guide "Missing"'), [1]),
    /earlier swarm/,
  );
});
