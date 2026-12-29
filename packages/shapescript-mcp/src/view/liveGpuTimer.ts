// Sample the complete WebGL frame, including mirrors and postprocessing.
// Keep at most one query outstanding. Never wait for a GPU result.
export class LiveGpuTimer {
  private ext?: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private pending: WebGLQuery | undefined;

  constructor(private gl: WebGL2RenderingContext) {}

  contextLost = () => {
    this.pending = undefined;
    delete this.ext;
  };

  reset() {
    if (this.pending) this.gl.deleteQuery(this.pending);
    this.pending = undefined;
  }

  draw(render: () => void): number | undefined {
    const gl = this.gl;
    if (gl.isContextLost()) {
      this.contextLost();
      render();
      return;
    }
    if (this.ext === undefined)
      this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const ext = this.ext;
    if (!ext) {
      this.reset();
      render();
      return;
    }
    let ms: number | undefined;
    if (
      this.pending &&
      gl.getQueryParameter(this.pending, gl.QUERY_RESULT_AVAILABLE)
    ) {
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        const ns = gl.getQueryParameter(this.pending, gl.QUERY_RESULT);
        if (Number.isFinite(ns) && ns > 0) ms = ns / 1e6;
      }
      this.reset();
    }
    // Another tool may already be measuring this frame.
    if (this.pending || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) {
      render();
      return ms;
    }
    const query = gl.createQuery();
    if (!query) {
      render();
      return ms;
    }
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    try {
      render();
    } finally {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      this.pending = query;
    }
    return ms;
  }
}
