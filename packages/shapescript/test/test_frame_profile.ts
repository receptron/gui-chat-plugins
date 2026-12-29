import { it } from "node:test";
import assert from "node:assert/strict";
import { Scene, PerspectiveCamera, type WebGLRenderer } from "three";
import { createFrameProfile, phases } from "../src/cli/frameProfile";
import { parseArgs } from "../src/cli/args";
import { profileReport } from "../src/cli/profileReport";
function setup(supported = true) {
  const state = { ready: false, disjoint: false, deleted: 0 };
  const compile = () => {};
  const gl = {
    compileShader: compile,
    linkProgram() {},
    LINK_STATUS: 4,
    getProgramParameter() {
      return true;
    },
    getExtension: () =>
      supported ? { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 } : null,
    createQuery: () => ({}),
    getQuery: () => null,
    beginQuery() {},
    endQuery() {},
    getParameter: () => state.disjoint,
    QUERY_RESULT_AVAILABLE: 3,
    getQueryParameter: (_: unknown, k: number) =>
      k === 3 ? state.ready : 2345000,
    deleteQuery() {
      state.deleted++;
    },
  };
  const scene = new Scene(),
    camera = new PerspectiveCamera();
  const render = () => {};
  const renderer = {
    getContext: () => gl,
    render,
    shadowMap: { enabled: true, render },
  } as unknown as WebGLRenderer;
  const recorder = createFrameProfile(renderer, scene, camera);
  function draw() {
    recorder.begin(1);
    recorder.paint();
    renderer.render(scene, camera);
    renderer.render(scene, camera.clone());
    recorder.mark("volume");
    recorder.readback();
    recorder.end();
  }
  return { state, recorder, renderer, render, draw, gl, compile };
}
it("polls without blocking and drops disjoint queries", () => {
  const { state, recorder, draw, renderer, render } = setup();
  draw();
  assert.equal(recorder.results()[0]?.gpuMs, null);
  state.ready = true;
  assert.equal(recorder.results()[0]?.gpuMs, 2.345);
  draw();
  state.disjoint = true;
  assert.equal(recorder.results()[1]?.gpuMs, null);
  state.disjoint = false;
  draw();
  recorder.dispose();
  assert.equal(state.deleted, 3);
  assert.equal(renderer.render, render);
  assert.equal(renderer.shadowMap.render, render);
});
it("limits history and releases pending queries", () => {
  const { state, recorder, draw } = setup();
  for (let i = 0; i < 70; i++) draw();
  assert.equal(recorder.results().length, 65);
  assert.equal(state.deleted, 5);
  recorder.dispose();
  assert.equal(state.deleted, 70);
});
it("keeps CPU measurements without a GPU timer and escapes HTML filenames", () => {
  const { recorder, draw } = setup(false);
  draw();
  const rows = recorder.results();
  assert.deepEqual(Object.keys(rows[0]?.cpuMs ?? {}), phases);
  const report = profileReport(
    "<script>.shape",
    16,
    16,
    {
      startupMs: 1,
      firstFrameMs: 2,
      frameMs: 3,
      slowestFrameMs: 3,
      frames: [],
      closeMs: 4,
    },
    rows,
  );
  assert.match(report, /&lt;script&gt;/);
  assert.doesNotMatch(report, /<script>|NaN|Infinity/);
  assert.match(report, /unmeasured/);
  recorder.dispose();
});
it("profiling is opt-in and benchmark only", () => {
  const args = ["benchmark", "a.shape"];
  function profile(argv: string[]) {
    const result = parseArgs(argv);
    assert.ok(result !== "help");
    return result.profile;
  }
  assert.equal(profile(args), undefined);
  assert.equal(profile([...args, "--profile"]), true);
  assert.equal(profile([...args, "--preview", "out.html"]), true);
  assert.throws(() => parseArgs([...args, "--preview", "x.png"]));
  assert.throws(() =>
    parseArgs(["render", "a.shape", "--profile", "-o", "x.png"]),
  );
});

it("counts shader submissions on their own frame and restores the original calls", () => {
  const { recorder, gl, compile, draw } = setup(false);
  recorder.begin(0);
  gl.compileShader();
  gl.compileShader();
  gl.linkProgram();
  assert.equal(gl.getProgramParameter(), true);
  recorder.end();
  draw();
  const [cold, warm] = recorder.results();
  assert.equal(cold?.programWork?.compiles, 2);
  assert.equal(cold?.programWork?.links, 1);
  assert.equal(warm?.programWork, undefined);
  recorder.dispose();
  assert.equal(gl.compileShader, compile);
});

it("ranks warm phases, links repeated times by sample and excludes missing GPU measurements", () => {
  const report = profileReport(
    "scene",
    10,
    10,
    {
      startupMs: 0,
      firstFrameMs: 0,
      frameMs: 0,
      slowestFrameMs: 0,
      frames: [],
      closeMs: 0,
    },
    [100, 0, 6, 0, 6].map((volume, i) => ({
      requestedTime: 3,
      gpuMs: [99, null, 1, 3, null][i] ?? null,
      cpuMs: {
        pose: 0,
        scene: 1,
        shadows: 0,
        secondaryViews: 0,
        volume,
        finish: 0,
        readbackAndPng: 0,
      },
    })),
  );
  assert.match(report, /GPU median 2.00 ms · 2\/4 measured/);
  assert.match(
    report,
    /Volumes<\/th><td>75.0%<\/td><td>3.00 ms<\/td><td>6.00 ms<\/td><td><a href="#sample-2">#2 · 3 s/,
  );
  assert.match(report, /<details id="sample-2"/);
  assert.ok(report.indexOf("Volumes") < report.indexOf("Scene"));
  assert.doesNotMatch(report, /NaN|Infinity/);
});
