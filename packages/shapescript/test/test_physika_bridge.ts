import assert from "node:assert/strict";
import { it } from "node:test";
import { simulatePhysika } from "../src/cli/physika";

it(
  "Physika preserves moving body order, Y-up poses and a partial last frame",
  { skip: !process.env.MULMO3D_PYTHON },
  async () => {
    const defaults = {
      quaternion: [0, 0, 0, 1],
      friction: 0.5,
      restitution: 0,
      velocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
    } as const;
    const [ball, box] = await simulatePhysika(
      {
        gravity: [0, -10, 0],
        duration: 1.025,
        balls: [
          {
            ...defaults,
            position: [0, 3, 0],
            velocity: [0, 0, 2],
            radius: 0.5,
          },
        ],
        boxes: [
          {
            ...defaults,
            position: [0, -0.25, 0],
            size: [20, 0.5, 20],
            mass: 0,
          },
          {
            ...defaults,
            position: [3, 15, -1],
            size: [1, 2, 1],
            mass: 2,
            velocity: [2, 0, 0],
            quaternion: [0, 0.6, 0, 0.8],
          },
        ],
      },
      20,
    );
    assert.ok(ball && box);
    assert.deepEqual(ball.times.slice(-2), [1, 1.025]);
    assert.ok(Math.abs((ball.positions.at(-2) ?? NaN) - 0.5) < 0.02);
    assert.ok(Math.abs((box.positions.at(-3) ?? NaN) - 5.05) < 0.01);
    assert.deepEqual(box.positions.slice(0, 3), [3, 15, -1]);
    assert.ok(Math.abs((box.quaternions[1] ?? NaN) - 0.6) < 1e-5);
  },
);
