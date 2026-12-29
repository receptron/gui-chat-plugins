import { it } from "node:test";
import assert from "node:assert/strict";
import { LiveWebGpuTimer } from "../src/view/liveWebGpuTimer";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
it("records only one WebGPU frame while a readback is pending", async () => {
  let enabled = false,
    queries = 0;
  const recorded: boolean[] = [];
  const draw = () => {
    recorded.push(enabled);
  };
  const timer = new LiveWebGpuTimer({
    track(on) {
      enabled = on;
    },
    async resolve() {
      assert.ok(enabled);
      queries++;
      return 25.4;
    },
  });
  assert.equal(timer.draw(true, draw), undefined);
  assert.equal(enabled, false);
  assert.equal(timer.draw(true, draw), undefined);
  assert.equal(queries, 1);
  await tick();
  assert.equal(timer.draw(true, draw), 25.4);
  timer.draw(false, draw);
  await tick();
  assert.equal(timer.draw(true, draw), undefined);
  assert.deepEqual(recorded, [true, false, true, false, true]);
});
it("missing, invalid or rejected timestamps leave cadence fallback active", async () => {
  let attempts = 0,
    frames = 0;
  const draw = () => {
    frames++;
  };
  const timer = new LiveWebGpuTimer({
    track() {},
    async resolve() {
      if (++attempts > 1) throw Error("device lost");
      return NaN;
    },
  });
  for (let i = 0; i < 4; i++) {
    assert.equal(timer.draw(true, draw), undefined);
    await tick();
  }
  assert.equal(new LiveWebGpuTimer().draw(true, draw), undefined);
  assert.equal(attempts, 2);
  assert.equal(frames, 5);
});
it("restores tracking after a failed render", () => {
  let enabled = false;
  const timer = new LiveWebGpuTimer({
    track(on) {
      enabled = on;
    },
    async resolve() {
      return 0;
    },
  });
  assert.throws(
    () =>
      timer.draw(true, () => {
        throw Error("render");
      }),
    /render/,
  );
  assert.equal(enabled, false);
});
