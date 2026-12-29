import { it } from "node:test";
import assert from "node:assert/strict";
import { LiveGpuTimer } from "../src/view/liveGpuTimer";

function fixture() {
  const state = {
    available: false,
    supported: true,
    disjoint: false,
    active: false,
    created: 0,
    deleted: 0,
    drawn: 0,
    reads: 0,
  };
  const timer = new LiveGpuTimer({
    QUERY_RESULT_AVAILABLE: 1,
    isContextLost: () => false,
    getExtension: () => (state.supported ? {} : null),
    getQuery: () => state.active,
    getParameter: () => state.disjoint,
    getQueryParameter: (_: unknown, param: number) => {
      if (param === 1) return state.available;
      state.reads++;
      return 31_250_000;
    },
    createQuery: () => ({ id: ++state.created }),
    deleteQuery: () => state.deleted++,
    beginQuery: () => {
      state.active = true;
    },
    endQuery: () => {
      state.active = false;
    },
  } as unknown as WebGL2RenderingContext);
  return { state, timer, draw: () => timer.draw(() => state.drawn++) };
}

it("samples one asynchronous query, drops disjoint results and releases on interruption", () => {
  const { state, timer, draw } = fixture();
  for (let i = 0; i < 12; i++) assert.equal(draw(), undefined);
  assert.equal(state.created, 1);
  assert.equal(state.reads, 0);
  state.available = true;
  state.disjoint = true;
  assert.equal(draw(), undefined);
  assert.equal(state.reads, 0);
  state.disjoint = false;
  assert.equal(draw(), 31.25);
  assert.equal(state.drawn, 14);
  timer.reset();
  timer.reset();
  assert.equal(state.created, 3);
  assert.equal(state.deleted, 3);
});

it("renders normally without the extension and respects another active query", () => {
  for (const supported of [false, true]) {
    const { state, draw } = fixture();
    state.supported = supported;
    state.active = supported;
    assert.equal(draw(), undefined);
    assert.equal(state.drawn, 1);
    assert.equal(state.created, 0);
    assert.equal(state.active, supported);
  }
});

it("ends the query even if rendering throws", () => {
  const { timer, state } = fixture();
  assert.throws(
    () =>
      timer.draw(() => {
        throw new Error("renderer");
      }),
    /renderer/,
  );
  assert.equal(state.active, false);
  timer.reset();
  assert.equal(state.deleted, 1);
});
