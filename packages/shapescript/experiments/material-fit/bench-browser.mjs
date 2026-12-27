import {
  T,
  world,
  camera,
  renderer,
  heights,
  slab,
} from "./profile-browser.mjs";

window.measure = (mat, side, rounds) => {
  const gl = renderer.getContext();
  const gpu = gl.getParameter(
    gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL,
  );
  const pixel = new Uint8Array(4);
  const sync = () =>
    gl.readPixels(500, 300, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const now = () => performance.now();
  const cases = [0, 8, 4, 1].map((stride, i) => {
    const start = now();
    const model = slab(mat, stride ? heights(mat) : null, stride);
    const setup = now() - start;
    const bytes = model.children.reduce(
      (sum, { geometry: g }) =>
        sum +
        g.index.array.byteLength +
        Object.values(g.attributes).reduce((s, a) => s + a.array.byteLength, 0),
      0,
    );
    const group = new T.Group();
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const obj = model.clone();
        obj.position.set(
          (x - (side - 1) / 2) * 0.108,
          (y - (side - 1) / 2) * 0.064,
          0,
        );
        group.add(obj);
      }
    return {
      name: ["bump", "lite", "coarse", "dense"][i],
      setup,
      bytes,
      group,
      times: [],
    };
  });
  camera.top = 0.033;
  camera.bottom = -0.033;
  camera.zoom = 1 / side;
  camera.updateProjectionMatrix();
  function run(c) {
    world.add(c.group);
    const times = [];
    for (const angle of [5, 20, 35, 50, 65, 80, 85, 89]) {
      const t = now();
      const a = (angle * Math.PI) / 180;
      camera.position.set(0, -Math.sin(a), Math.cos(a));
      camera.up.set(0, Math.cos(a), Math.sin(a));
      camera.lookAt(0, 0, 0);
      renderer.render(world, camera);
      sync();
      times.push(now() - t);
      c.triangles = renderer.info.render.triangles;
    }
    if (gl.isContextLost() || gl.getError()) throw Error("WebGL failed");
    world.remove(c.group);
    return times;
  }
  for (const c of cases) run(c);
  for (let r = 0; r < rounds; r++)
    for (let i = 0; i < cases.length; i++) {
      const c = cases[(i + r) % cases.length];
      c.times.push(...run(c));
    }
  const percentile = (a, p) =>
    a.slice().sort((x, y) => x - y)[Math.ceil(p * a.length) - 1];
  return {
    gpu,
    tiles: side * side,
    results: cases.map(({ name, setup, bytes, triangles, times }) => ({
      name,
      setup,
      bytes,
      triangles,
      median: percentile(times, 0.5),
      p95: percentile(times, 0.95),
      times,
    })),
  };
};
