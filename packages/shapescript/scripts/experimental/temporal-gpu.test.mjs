import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { dawnPlugins } from "./dawn-plugin.mjs";

test(
  "WebGPU lens reprojects a pan and rejects stale foreground depth",
  { skip: !process.env.DAWN_DEPS },
  async (t) => {
    const root = resolve(import.meta.dirname, "../..");
    const deps = createRequire(resolve(process.env.DAWN_DEPS, "package.json"));
    const { create, globals } = await import(
      pathToFileURL(deps.resolve("webgpu"))
    );
    Object.assign(globalThis, globals);
    const gpu = create([]);
    const adapter = await gpu.requestAdapter();
    const device = await adapter.requestDevice();
    t.after(() => device.destroy());
    const bundle = await build({
      stdin: {
        contents: `export * from "three"; export {portBloom} from "./scripts/experimental/bloom-port.mjs"`,
        resolveDir: root,
      },
      bundle: true,
      platform: "node",
      format: "esm",
      write: false,
      plugins: await dawnPlugins(root, createRequire(import.meta.url), false),
    });
    const T = await import(
      "data:text/javascript;base64," +
        Buffer.from(bundle.outputFiles[0].contents).toString("base64")
    );
    const width = 32,
      height = 16;
    const renderer = new T.WebGPURenderer({
      canvas: {
        width,
        height,
        style: {},
        addEventListener() {},
        removeEventListener() {},
      },
      device,
    });
    renderer._getFallback = null;
    await renderer.init();
    renderer._animation.setContext({
      requestAnimationFrame() {
        return 1;
      },
      cancelAnimationFrame() {},
    });
    const output = new T.RenderTarget(width, height);
    renderer.setRenderTarget(output);
    device.pushErrorScope("validation");
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-1.6, 1.6, 0.8, -0.8, 0.1, 20);
    camera.position.z = 5;
    const stripe = new T.Mesh(
      new T.PlaneGeometry(0.1, 1),
      new T.MeshBasicMaterial(),
    );
    scene.add(stripe);
    stripe.position.x = 0.05;
    for (const samples of [0, 4]) {
      const lens = T.portBloom(renderer, width, height, {
        temporal: 0.8,
        samples,
      });
      const draw = async (time, previous) => {
        lens.render(scene, camera, time, previous);
        return (
          await renderer.readRenderTargetPixelsAsync(output, 15, 8, 1, 1)
        )[0];
      };
      async function pan(z) {
        camera.position.x = 0;
        stripe.position.z = z;
        stripe.material.color.setScalar(0.02);
        await draw(0.1, 0);
        camera.position.x = 0.1;
        stripe.position.z = 0;
        stripe.material.color.setScalar(0.08);
        return draw(0.2, 0.1);
      }
      const same = await pan(0);
      const revealed = await pan(1);
      const fresh = await draw(0.2);

      assert.equal(revealed, fresh);
      assert.ok(
        same < fresh && same > 0,
        JSON.stringify({ samples, same, revealed, fresh }),
      );
      lens.dispose();
    }
    assert.equal(await device.popErrorScope(), null);
    output.dispose();
    renderer.dispose();
  },
);
