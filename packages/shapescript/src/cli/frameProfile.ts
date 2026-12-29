import type { WebGLRenderer, Scene, Camera } from "three";

export const phases = [
  "pose",
  "scene",
  "shadows",
  "secondaryViews",
  "volume",
  "finish",
  "readbackAndPng",
] as const;
type Phase = (typeof phases)[number];
export interface FrameProfile {
  light?: import("./frameMeter").LightReading;
  requestedTime: number;
  cpuMs: Record<Phase, number>;
  gpuMs: number | null;
  programWork?: {
    compiles: number;
    links: number;
    submissionMs: number;
    linkStatusMs: number;
  };
}

// The initial frame and at most 64 requested samples. No blocking waits for
// GPU queries. Null also covers disjoint measurements and pending results.
export function createFrameProfile(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
) {
  const rows: FrameProfile[] = [];
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null;
  const pending = new Map<WebGLQuery, FrameProfile>();
  let active: WebGLQuery | null = null;
  const poll = (dispose = false) => {
    if (!ext || !pending.size) return;
    const reset = dispose || gl.getParameter(ext.GPU_DISJOINT_EXT);
    for (const [query, row] of pending) {
      if (!reset) {
        if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) continue;
        const ns = gl.getQueryParameter(query, gl.QUERY_RESULT);
        if (Number.isFinite(ns) && ns > 0) row.gpuMs = ns / 1e6;
      }
      gl.deleteQuery(query);
      pending.delete(query);
    }
  };
  let phase: Phase = "pose",
    last = 0;
  let row: FrameProfile | undefined;
  // Time only calls already made by Three. A driver may defer compilation
  // until link, first use or later. These times overlap the enclosing phases.
  const compile = gl.compileShader,
    link = gl.linkProgram,
    parameter = gl.getProgramParameter;
  const work = () =>
    row
      ? (row.programWork ??= {
          compiles: 0,
          links: 0,
          submissionMs: 0,
          linkStatusMs: 0,
        })
      : undefined;
  gl.compileShader = function (shader) {
    const start = performance.now();
    compile.call(gl, shader);
    const stats = work();
    if (stats) {
      stats.compiles++;
      stats.submissionMs += performance.now() - start;
    }
  };
  gl.linkProgram = function (program) {
    const start = performance.now();
    link.call(gl, program);
    const stats = work();
    if (stats) {
      stats.links++;
      stats.submissionMs += performance.now() - start;
    }
  };
  gl.getProgramParameter = function (program, key) {
    if (key !== gl.LINK_STATUS) return parameter.call(gl, program, key);
    const start = performance.now();
    const result = parameter.call(gl, program, key);
    const stats = work();
    if (stats) stats.linkStatusMs += performance.now() - start;
    return result;
  };
  const mark = (next: Phase) => {
    const previous = phase;
    const now = performance.now();
    if (row) row.cpuMs[phase] += now - last;
    phase = next;
    last = now;
    return previous;
  };
  const render = renderer.render,
    shadows = renderer.shadowMap.render;
  // Instrument this local benchmark renderer only. Nested shadow and mirror
  // submissions are excluded from the outer scene's CPU time.
  renderer.render = function (object, eye) {
    if (!row || object !== scene) return render.call(renderer, object, eye);
    const prev = mark(eye === camera ? "scene" : "secondaryViews");
    try {
      render.call(renderer, object, eye);
    } finally {
      mark(prev);
    }
  };
  renderer.shadowMap.render = function (lights, world, eye) {
    if (!row || !lights.length || !renderer.shadowMap.enabled)
      return shadows.call(renderer.shadowMap, lights, world, eye);
    const prev = mark("shadows");
    try {
      shadows.call(renderer.shadowMap, lights, world, eye);
    } finally {
      mark(prev);
    }
  };
  function endGpu() {
    if (active && ext) {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      if (row) pending.set(active, row);
      active = null;
    }
  }
  return {
    begin(requestedTime: number) {
      poll();
      if (rows.length === 65) {
        const first = rows.shift();
        for (const [q, sample] of pending)
          if (sample === first) {
            gl.deleteQuery(q);
            pending.delete(q);
          }
      }
      row = {
        requestedTime,
        gpuMs: null,
        cpuMs: {
          pose: 0,
          scene: 0,
          shadows: 0,
          secondaryViews: 0,
          volume: 0,
          finish: 0,
          readbackAndPng: 0,
        },
      };
      phase = "pose";
      last = performance.now();
    },
    paint() {
      if (ext && !gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) {
        active = gl.createQuery();
        if (active) gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
      }
      mark("finish");
    },
    mark,
    readback() {
      endGpu();
      mark("readbackAndPng");
    },
    measure(read: () => import("./frameMeter").LightReading) {
      if (row) row.light = read();
    },
    end() {
      endGpu();
      mark("finish");
      if (row) rows.push(row);
      row = undefined;
    },
    results() {
      poll();
      return rows;
    },
    dispose() {
      endGpu();
      poll(true);
      gl.compileShader = compile;
      gl.linkProgram = link;
      gl.getProgramParameter = parameter;
      renderer.render = render;
      renderer.shadowMap.render = shadows;
    },
  };
}
