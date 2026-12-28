import * as THREE from "three";
import { waterLayers } from "../shapescript/sea";
import { enabled, type Layer } from "./layers";

// Keep geometry, view, animated pose and custom materials in place. In
// particular, the base colour includes the material's actual texture and
// any procedural tint added by its hook. The last step uses untouched shaders.
export function withLayer(scene: THREE.Scene, step: Layer, draw: () => string) {
  const show = enabled(step);
  if (show.postprocess) return draw();
  const restore: (() => void)[] = [];
  const materials = new Set<THREE.Material>();
  const intensity = scene.environmentIntensity;
  try {
    if (!show.reflection) scene.environmentIntensity = 0;
    scene.traverse((object) => {
      if (!show.shadows && object.receiveShadow) {
        restore.push(() => {
          object.receiveShadow = true;
        });
        object.receiveShadow = false;
      }
      const water = waterLayers.get(object);
      if (water) {
        restore.push(() => water(enabled("Postprocess")));
        water(show);
      }
      const m = (object as THREE.Mesh).material;
      if (m) for (const one of [m].flat()) materials.add(one);
    });
    for (const mat of materials) {
      if (
        !show.refraction &&
        mat instanceof THREE.MeshPhysicalMaterial &&
        mat.transmission
      ) {
        const transmission = mat.transmission;
        restore.push(() => {
          mat.transmission = transmission;
        });
        mat.transmission = 0;
      }
      if (
        !show.reflection &&
        mat instanceof THREE.MeshStandardMaterial &&
        mat.envMap
      ) {
        const strength = mat.envMapIntensity;
        restore.push(() => {
          mat.envMapIntensity = strength;
        });
        mat.envMapIntensity = 0;
      }
      if (
        show.gi ||
        !(
          mat instanceof THREE.MeshStandardMaterial ||
          mat instanceof THREE.MeshLambertMaterial ||
          mat instanceof THREE.MeshPhongMaterial ||
          mat instanceof THREE.MeshToonMaterial
        )
      )
        continue;
      if (show.lighting && !("mulmoGrid" in mat)) continue;
      const compile = mat.onBeforeCompile,
        key = mat.customProgramCacheKey;
      const originalKey = key.call(mat);
      restore.push(() => {
        mat.onBeforeCompile = compile;
        mat.customProgramCacheKey = key;
        mat.needsUpdate = true;
      });
      mat.customProgramCacheKey = () => originalKey + "|layer|" + step;
      mat.onBeforeCompile = function (shader, context) {
        compile.call(this, shader, context);
        // Three reuses the latest uniform slots even when switching back to
        // a cached program. Leave the shared gain intact across layers.
        if (shader.uniforms.gridGain)
          shader.fragmentShader = shader.fragmentShader.replace(
            "uniform float gridGain;",
            "const float gridGain = 0.;",
          );
        if (!show.lighting)
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <opaque_fragment>",
            "outgoingLight = diffuseColor.rgb;\n#include <opaque_fragment>",
          );
      };
      mat.needsUpdate = true;
    }
    return draw();
  } finally {
    for (const undo of restore.reverse()) undo();
    scene.environmentIntensity = intensity;
  }
}
