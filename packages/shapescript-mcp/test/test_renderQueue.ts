// The renderer's line (scripts/renderQueue.ts): first come first served,
// bounded in how many wait and for how long, and nothing kept for an asker
// who has gone. No browser: the jobs are promises settled by hand.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GivenUpError, renderQueue } from "../scripts/renderQueue";
import { busyOf, RendererBusyError } from "../src/animation";

/** A job that ends when it is told to. */
function held(order: string[], name: string) {
  let finish: (value: string) => void = () => {};
  let fail: (cause: Error) => void = () => {};
  const done = new Promise<string>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  return {
    task: () => {
      order.push(name);
      return done;
    },
    finish: () => finish(name),
    fail: () => fail(new Error(`${name} failed`)),
  };
}

const tick = () => new Promise<void>((done) => setImmediate(done));

describe("the renderer's line", () => {
  it("does one job at a time, in the order they came", async () => {
    const queue = renderQueue();
    const order: string[] = [];
    const jobs = ["a", "b", "c"].map((name) => held(order, name));
    const answers = jobs.map(({ task }) => queue.run(task));
    await tick();
    assert.deepEqual(order, ["a"]);
    assert.equal(queue.waiting(), 2);
    jobs[0]?.finish();
    await tick();
    assert.deepEqual(order, ["a", "b"]);
    jobs[1]?.finish();
    jobs[2]?.finish();
    assert.deepEqual(await Promise.all(answers), ["a", "b", "c"]);
    assert.deepEqual(order, ["a", "b", "c"]);
    assert.equal(queue.waiting(), 0);
    assert.equal(queue.running(), false);
  });

  it("turns away what is past its bound, unbegun, and says when to return", async () => {
    const queue = renderQueue({ mostWaiting: 1, typicalMs: 4_000 });
    const order: string[] = [];
    const [a, b, c] = ["a", "b", "c"].map((name) => held(order, name));
    assert.ok(a && b && c);
    const first = queue.run(a.task);
    const second = queue.run(b.task);
    await assert.rejects(queue.run(c.task), (cause) => {
      const busy = busyOf(cause);
      assert.ok(busy instanceof RendererBusyError);
      assert.equal(busy.retryAfter, 4);
      return true;
    });
    a.finish();
    b.finish();
    await Promise.all([first, second]);
    // The one refused never ran, and its place is free again.
    assert.deepEqual(order, ["a", "b"]);
    const again = queue.run(c.task);
    c.finish();
    assert.equal(await again, "c");
  });

  it("keeps none waiting past its time, and the line moves on without it", async () => {
    const queue = renderQueue({ mostWaitMs: 20 });
    const order: string[] = [];
    const [a, b, c] = ["a", "b", "c"].map((name) => held(order, name));
    assert.ok(a && b && c);
    const first = queue.run(a.task);
    await assert.rejects(queue.run(b.task), (cause) => Boolean(busyOf(cause)));
    assert.equal(queue.waiting(), 0);
    const third = queue.run(c.task);
    a.finish();
    c.finish();
    assert.deepEqual(await Promise.all([first, third]), ["a", "c"]);
    assert.deepEqual(order, ["a", "c"]);
  });

  it("lets go of a job whose asker has gone, waiting or not yet begun", async () => {
    const queue = renderQueue();
    const order: string[] = [];
    const [a, b, c] = ["a", "b", "c"].map((name) => held(order, name));
    assert.ok(a && b && c);
    const first = queue.run(a.task);
    const asker = new AbortController();
    const second = queue.run(b.task, asker.signal);
    const third = queue.run(c.task);
    assert.equal(queue.waiting(), 2);
    asker.abort();
    await assert.rejects(second, GivenUpError);
    assert.equal(queue.waiting(), 1);
    a.finish();
    c.finish();
    assert.deepEqual(await Promise.all([first, third]), ["a", "c"]);
    // One already gone when it comes takes no turn and blocks nobody.
    await assert.rejects(queue.run(b.task, asker.signal), GivenUpError);
    assert.deepEqual(order, ["a", "c"]);
    assert.equal(queue.running(), false);
  });

  it("moves on after a job that failed", async () => {
    const queue = renderQueue();
    const order: string[] = [];
    const [a, b] = ["a", "b"].map((name) => held(order, name));
    assert.ok(a && b);
    const first = queue.run(a.task);
    const second = queue.run(b.task);
    a.fail();
    await assert.rejects(first, /a failed/);
    b.finish();
    assert.equal(await second, "b");
    assert.equal(queue.running(), false);
  });

  it("says a wait within bounds, from how long jobs have taken", async () => {
    let clock = 0;
    const queue = renderQueue({
      mostWaiting: 0,
      typicalMs: 1_000,
      now: () => clock,
    });
    const order: string[] = [];
    const slow = held(order, "slow");
    const running = queue.run(slow.task);
    await tick();
    clock = 600_000;
    slow.finish();
    await running;
    const next = held(order, "next");
    const held2 = queue.run(next.task);
    // (After one job of ten minutes: more than is ever said.)
    await assert.rejects(queue.run(next.task), (cause) => {
      assert.equal(busyOf(cause)?.retryAfter, 120);
      return true;
    });
    next.finish();
    await held2;
  });
});
