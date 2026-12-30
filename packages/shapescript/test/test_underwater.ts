import assert from "node:assert/strict";
import { it } from "node:test";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { parseShapeScript } from "../src/shapescript/parser";

const build = (s: string) => astToThreeJS(parseShapeScript(s));

it("requires explicit underwater mode with a transmitting surface", () => {
  for (const lines of [
    "underwater 1",
    "underwater 2",
    "refraction 1\nunderwater 3",
    "refraction 1\nunderwater .5",
    "refraction 1\nunderwater 1\nwetness 0",
  ])
    assert.throws(() => build("surface {\n" + lines + "\n}"), /underwater/);
  build(
    readFileSync(
      new URL("../examples/vfx/UnderGlass.shape", import.meta.url),
      "utf8",
    ),
  );
});

it("captures a background from below only for opted-in refractive sheets", () => {
  for (const reflection of [0, 1])
    for (const mode of [0, 1, 2]) {
      const root = build(
        `surface {\nrefraction 1\nreflection ${reflection}\nunderwater ${mode}\n}`,
      );
      const scene = new THREE.Scene();
      scene.add(root);
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(0, -2, 0);
      camera.lookAt(0, 0, -0.5);
      camera.updateMatrixWorld();
      let draws = 0;
      const renderer = {
        state: { buffers: { depth: { setMask: () => {} } } },
        extensions: { has: () => true },
        xr: { enabled: false },
        shadowMap: { autoUpdate: true },
        getRenderTarget: () => null,
        setRenderTarget: () => {},
        clear: () => {},
        render: (_scene: THREE.Scene, view: THREE.Camera) => {
          assert.equal(
            view.position.y,
            draws === 0 ? camera.position.y : -camera.position.y,
          );
          draws++;
        },
      } as unknown as THREE.WebGLRenderer;
      const draw = () =>
        root.traverse((o) => {
          if (o instanceof THREE.Mesh)
            o.onBeforeRender(
              renderer,
              scene,
              camera,
              o.geometry,
              o.material,
              new THREE.Group(),
            );
        });
      draw();
      assert.equal(draws, mode);
      draws = 0;
      camera.position.y = 2;
      camera.updateMatrixWorld();
      draw();
      assert.equal(
        draws,
        1 + reflection,
        "the upper mirror is independent of underwater mode",
      );
      assert.equal(renderer.shadowMap.autoUpdate, true);
    }
});
