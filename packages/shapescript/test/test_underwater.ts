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
  for (const enabled of [false, true]) {
    const root = build(
      "surface {\nrefraction 1\nreflection 1\n" +
        (enabled ? "underwater 1\n" : "") +
        "}",
    );
    const scene = new THREE.Scene();
    scene.add(root);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, -2, 0);
    camera.updateMatrixWorld();
    let draws = 0;
    const renderer = {
      extensions: { has: () => true },
      xr: { enabled: false },
      shadowMap: { autoUpdate: true },
      getRenderTarget: () => null,
      setRenderTarget: () => {},
      clear: () => {},
      render: () => {
        draws++;
      },
    } as unknown as THREE.WebGLRenderer;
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
    assert.equal(draws, Number(enabled));
    assert.equal(renderer.shadowMap.autoUpdate, true);
  }
});
