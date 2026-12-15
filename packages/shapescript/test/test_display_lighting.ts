// The lights both viewers share. The default rig must stay what it was, value
// for value; the studio rig is opt-in, holds what it made only while it is
// entered, and never changes the model, its report or an export.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, type ScriptLight } from "../src/shapescript/toThreeJS";
import { shapeReportOf } from "../src/shapescript/report";
import { sceneToStl } from "../src/export/stl";
import { sceneToGlb } from "../src/export/glb";
import {
  DEFAULT_LIGHTING,
  METAL_REFLECTION,
  STUDIO_LIGHTING,
  createViewerLighting,
  type StudioSettings,
} from "../src/display/lighting";
import { STUDIO_COMPARISON } from "../src/display/comparison";

/** The part of a WebGLRenderer the lights set: no context is needed here. */
function fakeRenderer(): THREE.WebGLRenderer {
  return {
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    shadowMap: { enabled: false },
  } as unknown as THREE.WebGLRenderer;
}

/** A scene with the lights in it, and a count of the environment maps made
 *  and given back. */
function setup() {
  const scene = new THREE.Scene();
  const renderer = fakeRenderer();
  const maps = { made: 0, disposed: 0, last: null as THREE.Texture | null };
  const lighting = createViewerLighting(scene, renderer, {
    makeEnvironment: (given) => {
      assert.equal(given, renderer);
      maps.made += 1;
      const texture = new THREE.Texture();
      maps.last = texture;
      return {
        texture,
        dispose: () => {
          maps.disposed += 1;
        },
      };
    },
  });
  return { scene, renderer, maps, lighting };
}

const lightsOf = (scene: THREE.Scene) => ({
  hemisphere: scene.children.find(
    (one): one is THREE.HemisphereLight =>
      (one as THREE.HemisphereLight).isHemisphereLight === true,
  ),
  directional: scene.children.filter(
    (one): one is THREE.DirectionalLight =>
      (one as THREE.DirectionalLight).isDirectionalLight === true,
  ),
});

const groundOf = (scene: THREE.Scene) =>
  scene.getObjectByName("studio-ground") as
    THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial> | undefined;

/** The default rig as both viewers had it before they shared it: written out
 *  here, not read from DEFAULT_LIGHTING, so changing a value there fails. */
function assertDefaultRig(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const { hemisphere, directional } = lightsOf(scene);
  assert.equal(scene.children.length, 3, "three lights and nothing else");
  assert.ok(hemisphere);
  assert.equal(hemisphere.visible, true);
  assert.equal(hemisphere.color.getHex(), 0xffffff);
  assert.equal(hemisphere.groundColor.getHex(), 0x3a3f4a);
  assert.equal(hemisphere.intensity, 1.1);
  const [key, fill] = directional;
  assert.ok(key && fill && directional.length === 2);
  assert.equal(key.color.getHex(), 0xffffff);
  assert.equal(key.intensity, 1.9);
  assert.deepEqual(key.position.toArray(), [6, 10, 8]);
  assert.deepEqual(key.target.position.toArray(), [0, 0, 0]);
  assert.equal(key.castShadow, false);
  assert.equal(key.visible, true);
  assert.equal(fill.color.getHex(), 0xffffff);
  assert.equal(fill.intensity, 0.55);
  assert.deepEqual(fill.position.toArray(), [-8, 4, -6]);
  assert.equal(fill.castShadow, false);
  assert.equal(fill.visible, true);
  assert.equal(scene.environment, null);
  assert.equal(scene.environmentIntensity, 1);
  assert.equal(renderer.toneMapping, THREE.NoToneMapping);
  assert.equal(renderer.toneMappingExposure, 1);
  assert.equal(renderer.shadowMap.enabled, false);
}

const model = (script = "cube {\n    position 3 2 1\n    size 2\n}") =>
  astToThreeJS(parseShapeScript(script));

const castersIn = (root: THREE.Object3D): number => {
  let count = 0;
  root.traverse((object) => {
    if (object.castShadow) count += 1;
  });
  return count;
};

describe("the default lights", () => {
  it("are the three both viewers always had, and nothing else is set", () => {
    const { scene, renderer, maps, lighting } = setup();
    assert.equal(lighting.mode, "default");
    assertDefaultRig(scene, renderer);
    assert.equal(maps.made, 0);
    assert.deepEqual(DEFAULT_LIGHTING, {
      hemisphere: { sky: 0xffffff, ground: 0x3a3f4a, intensity: 1.1 },
      key: { color: 0xffffff, intensity: 1.9, position: [6, 10, 8] },
      fill: { color: 0xffffff, intensity: 0.55, position: [-8, 4, -6] },
    });
  });

  it("stay as they are when a model is put under them", () => {
    const { scene, renderer, maps, lighting } = setup();
    const group = model();
    lighting.setSubject(group);
    assertDefaultRig(scene, renderer);
    assert.equal(castersIn(group), 0);
    assert.equal(maps.made, 0);
    lighting.setSubject(null);
    assertDefaultRig(scene, renderer);
  });

  it("are what each viewer uses: neither has lights of its own", () => {
    const view = readFileSync(
      join(import.meta.dirname, "../src/vue/View.vue"),
      "utf8",
    );
    assert.match(view, /createViewerLighting\(scene, renderer\)/);
    assert.doesNotMatch(view, /new THREE\.\w*Light\(/);
  });
});

describe("the studio lights", () => {
  it("are an environment map, tone mapping and a shadow on a ground", () => {
    const { scene, renderer, maps, lighting } = setup();
    const group = model();
    scene.add(group);
    lighting.setSubject(group);
    lighting.setMode("studio");
    assert.equal(lighting.mode, "studio");

    assert.equal(maps.made, 1);
    assert.equal(scene.environment, maps.last);
    assert.equal(
      scene.environmentIntensity,
      STUDIO_LIGHTING.environmentIntensity,
    );
    const { hemisphere, directional } = lightsOf(scene);
    const [key, fill] = directional;
    assert.ok(hemisphere && key && fill);
    assert.equal(hemisphere.visible, false);
    assert.equal(fill.visible, false);
    assert.equal(key.intensity, STUDIO_LIGHTING.keyIntensity);
    assert.equal(renderer.toneMapping, THREE.NeutralToneMapping);
    assert.equal(renderer.toneMappingExposure, STUDIO_LIGHTING.exposure);
    assert.equal(renderer.shadowMap.enabled, true);
    assert.equal(key.castShadow, true);
    assert.equal(key.shadow.mapSize.x, STUDIO_LIGHTING.shadowMapSize);
    assert.equal(key.shadow.radius, STUDIO_LIGHTING.shadowRadius);

    // The cube is 2 across, centred at 3 2 1: its lowest point is y = 1.
    const ground = groundOf(scene);
    assert.ok(ground);
    assert.equal(ground.visible, true);
    assert.equal(ground.receiveShadow, true);
    assert.equal(ground.castShadow, false);
    assert.equal(ground.material.opacity, STUDIO_LIGHTING.shadowOpacity);
    assert.ok(Math.abs(ground.position.x - 3) < 1e-9);
    assert.ok(Math.abs(ground.position.z - 1) < 1e-9);
    assert.ok(ground.position.y < 1 && ground.position.y > 0.99);
    assert.equal(castersIn(group), 1);
    assert.equal(castersIn(ground), 0);

    // The key light shines from where it always did, at the model, and its
    // shadow's camera holds the whole model and the ground under it.
    const toward = key.position.clone().sub(key.target.position).normalize();
    const was = new THREE.Vector3(6, 10, 8).normalize();
    assert.ok(toward.distanceTo(was) < 1e-9);
    assert.ok(
      key.target.position.distanceTo(new THREE.Vector3(3, 2, 1)) < 1e-9,
    );
    const radius = Math.sqrt(3);
    const lens = key.shadow.camera;
    assert.ok(lens.right >= radius && lens.top >= radius);
    assert.ok(lens.left <= -radius && lens.bottom <= -radius);
    const distance = key.position.distanceTo(key.target.position);
    assert.ok(lens.near <= distance - radius);
    // The farthest the shadow of the model's top reaches along the light.
    const drop = (2 * radius) / toward.y;
    assert.ok(lens.far >= distance + radius + drop);
  });

  // Written out, not read from STUDIO_LIGHTING, so changing a value there
  // fails. At 0.7 of the room a white model washed into the viewers' light
  // background (scripts/compare-lighting.ts pictures it); the key light and
  // the exposure are what they were.
  it("light a scene with the room at 0.35, the key at 0.9, exposure 1", () => {
    const { scene, renderer, lighting } = setup();
    lighting.setMode("studio");
    const [key] = lightsOf(scene).directional;
    assert.ok(key);
    assert.equal(scene.environmentIntensity, 0.35);
    assert.equal(key.intensity, 0.9);
    assert.equal(renderer.toneMappingExposure, 1);

    // One value can still be asked for, to compare: the rest stay.
    lighting.setMode("studio", { environmentIntensity: 0.7 });
    assert.equal(scene.environmentIntensity, 0.7);
    assert.equal(key.intensity, 0.9);
    lighting.setMode("studio");
    assert.equal(scene.environmentIntensity, 0.35);

    lighting.setMode("default");
    assertDefaultRig(scene, renderer);
  });

  it("leave nothing behind when the default lights are entered again", () => {
    const { scene, renderer, maps, lighting } = setup();
    const group = model();
    lighting.setSubject(group);
    lighting.setMode("studio");
    const ground = groundOf(scene);
    assert.ok(ground);
    const gone: string[] = [];
    ground.geometry.addEventListener("dispose", () => gone.push("geometry"));
    ground.material.addEventListener("dispose", () => gone.push("material"));
    const [key] = lightsOf(scene).directional;
    assert.ok(key);
    // As the renderer makes it on the first frame it is used.
    const shadowMap = new THREE.WebGLRenderTarget(4, 4);
    shadowMap.addEventListener("dispose", () => gone.push("shadow map"));
    key.shadow.map = shadowMap;

    lighting.setMode("default");
    assert.equal(lighting.mode, "default");
    assert.equal(maps.disposed, 1);
    assert.deepEqual(gone.sort(), ["geometry", "material", "shadow map"]);
    assert.equal(key.shadow.map, null);
    assert.equal(groundOf(scene), undefined);
    assert.equal(castersIn(group), 0);
    assertDefaultRig(scene, renderer);
  });

  it("make a map each time they are entered and give each one back", () => {
    const { scene, renderer, maps, lighting } = setup();
    lighting.setMode("studio");
    lighting.setMode("studio");
    assert.deepEqual([maps.made, maps.disposed], [2, 1]);
    assert.equal(
      scene.children.filter((one) => one.name === "studio-ground").length,
      1,
    );
    lighting.setMode("default");
    lighting.setMode("default");
    assert.deepEqual([maps.made, maps.disposed], [2, 2]);
    assertDefaultRig(scene, renderer);
  });

  it("follow the model: the ground moves, and only the model shown casts", () => {
    const { scene, lighting } = setup();
    lighting.setMode("studio");
    const ground = groundOf(scene);
    assert.ok(ground);
    assert.equal(ground.visible, false, "nothing to stand on it yet");

    const first = model();
    lighting.setSubject(first);
    assert.equal(ground.visible, true);
    assert.equal(castersIn(first), 1);

    const second = model("sphere {\n    position 0 -5 0\n    size 4\n}");
    lighting.setSubject(null);
    assert.equal(castersIn(first), 0);
    assert.equal(ground.visible, false);
    lighting.setSubject(second);
    assert.equal(castersIn(second), 1);
    assert.equal(ground.visible, true);
    assert.ok(Math.abs(ground.position.y + 7) < 0.01);

    // Lines cast nothing, and a script that draws nothing has no ground.
    lighting.setSubject(model("// nothing"));
    assert.equal(ground.visible, false);
  });

  it("leave a mesh that already cast a shadow casting one", () => {
    const { lighting } = setup();
    const group = model();
    let mesh: THREE.Object3D | undefined;
    group.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) mesh = object;
    });
    assert.ok(mesh);
    mesh.castShadow = true;
    lighting.setSubject(group);
    lighting.setMode("studio");
    lighting.setMode("default");
    assert.equal(mesh.castShadow, true);
  });

  it("can be entered one part at a time", () => {
    const off = (settings: Partial<StudioSettings>) => {
      const made = setup();
      const group = model();
      made.lighting.setSubject(group);
      made.lighting.setMode("studio", settings);
      return { ...made, group, ...lightsOf(made.scene) };
    };

    const noMap = off({ environment: false });
    assert.equal(noMap.maps.made, 0);
    assert.equal(noMap.scene.environment, null);
    assert.equal(noMap.hemisphere?.visible, true);
    assert.equal(noMap.directional[1]?.visible, true);
    assert.equal(noMap.directional[0]?.intensity, 1.9);
    assert.equal(noMap.renderer.toneMapping, THREE.NeutralToneMapping);
    assert.ok(groundOf(noMap.scene));

    const noTone = off({ toneMapping: false });
    assert.equal(noTone.renderer.toneMapping, THREE.NoToneMapping);
    assert.equal(noTone.maps.made, 1);
    assert.ok(groundOf(noTone.scene));

    const noShadow = off({ groundShadow: false });
    assert.equal(groundOf(noShadow.scene), undefined);
    assert.equal(noShadow.renderer.shadowMap.enabled, false);
    assert.equal(noShadow.directional[0]?.castShadow, false);
    assert.equal(castersIn(noShadow.group), 0);
    assert.equal(noShadow.maps.made, 1);

    for (const made of [noMap, noTone, noShadow]) {
      made.lighting.setMode("default");
      assertDefaultRig(made.scene, made.renderer);
      assert.equal(made.maps.disposed, made.maps.made);
    }
  });

  it("stay off, with nothing changed, when the map cannot be made", () => {
    const scene = new THREE.Scene();
    const renderer = fakeRenderer();
    const lighting = createViewerLighting(scene, renderer, {
      makeEnvironment: () => {
        throw new Error("context lost");
      },
    });
    assert.throws(() => lighting.setMode("studio"), /context lost/);
    assert.equal(lighting.mode, "default");
    assertDefaultRig(scene, renderer);
  });

  it("put back the renderer's own settings, whatever they were", () => {
    const scene = new THREE.Scene();
    const renderer = fakeRenderer();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.7;
    renderer.shadowMap.enabled = true;
    const own = new THREE.Texture();
    scene.environment = own;
    scene.environmentIntensity = 0.4;
    const lighting = createViewerLighting(scene, renderer, {
      makeEnvironment: () => ({
        texture: new THREE.Texture(),
        dispose: () => undefined,
      }),
    });
    lighting.setMode("studio");
    assert.notEqual(scene.environment, own);
    lighting.setMode("default");
    assert.equal(renderer.toneMapping, THREE.ACESFilmicToneMapping);
    assert.equal(renderer.toneMappingExposure, 0.7);
    assert.equal(renderer.shadowMap.enabled, true);
    assert.equal(scene.environment, own);
    assert.equal(scene.environmentIntensity, 0.4);
  });
});

describe("a metal under the default lights", () => {
  const METAL =
    "cube {\n metallicity 1\n roughness 0\n}\ncube {\n position 2 0 0\n metallicity 0.5\n roughness 1\n}\ncube {\n position 4 0 0\n}";
  const materialsOf = (group: THREE.Object3D) => {
    const found: THREE.MeshStandardMaterial[] = [];
    group.traverse((object) => {
      const { material } = object as THREE.Mesh;
      if (material) found.push(material as THREE.MeshStandardMaterial);
    });
    return found;
  };

  it("has a room to reflect, and nothing else has or is changed", async () => {
    const { scene, renderer, maps, lighting } = setup();
    const group = model(METAL);
    const glb = await sceneToGlb(group);
    lighting.setSubject(group);
    assert.equal(lighting.reflections, true);
    assert.equal(maps.made, 1);
    const [mirror, rough, plain] = materialsOf(group);
    assert.ok(mirror && rough && plain);
    assert.equal(mirror.envMap, maps.last);
    assert.equal(mirror.envMapIntensity, METAL_REFLECTION);
    assert.equal(rough.envMap, maps.last);
    assert.ok(rough.envMapIntensity > 0);
    assert.ok(rough.envMapIntensity < METAL_REFLECTION / 4);
    assert.equal(plain.envMap, null);
    assertDefaultRig(scene, renderer);
    assert.deepEqual(await sceneToGlb(group), glb);

    // Taken away before the model is disposed: the map is not the model's.
    lighting.setSubject(null);
    for (const material of materialsOf(group)) {
      assert.equal(material.envMap, null);
      assert.equal(material.envMapIntensity, 1);
    }
  });

  it("has one map, kept through edits and the studio, and given back", () => {
    const { scene, renderer, maps, lighting } = setup();
    for (let edit = 0; edit < 3; edit++) {
      lighting.setSubject(null);
      lighting.setSubject(model(METAL));
    }
    const group = model(METAL);
    lighting.setSubject(group);
    lighting.setMode("studio");
    // The studio lights all of it, the metals too, at its own strength.
    assert.equal(scene.environment, maps.last);
    assert.ok(materialsOf(group).every((one) => one.envMap === null));
    lighting.setMode("default");
    assertDefaultRig(scene, renderer);
    assert.equal(materialsOf(group)[0]?.envMap, maps.last);
    assert.deepEqual([maps.made, maps.disposed], [1, 0]);

    // A model with no metal has no use for it, and the one after may.
    lighting.setSubject(null);
    lighting.setSubject(model());
    assert.equal(lighting.reflections, false);
    lighting.setSubject(group);
    assert.equal(lighting.reflections, true);
    assert.deepEqual([maps.made, maps.disposed], [1, 0]);
    lighting.dispose();
    assert.deepEqual([maps.made, maps.disposed], [1, 1]);
    assert.equal(materialsOf(group)[0]?.envMap, null);
  });

  it("is lit by the script's own lights alone, where it has any", () => {
    for (const kind of [{}, { direction: { x: 0, y: 0, z: -1 } }]) {
      const { maps, lighting } = setup();
      const group = model(METAL);
      lighting.setScript([
        { color: [1, 1, 1], intensity: 1, ...kind } as ScriptLight,
      ]);
      lighting.setSubject(group);
      assert.equal(maps.made, 0);
      assert.equal(lighting.reflections, false);
      assert.ok(materialsOf(group).every((one) => one.envMap === null));
      // An edit that takes the lights out gives it the room.
      lighting.setScript(null);
      assert.equal(lighting.reflections, true);
      lighting.dispose();
      assert.deepEqual([maps.made, maps.disposed], [1, 1]);
    }
  });

  it("is drawn as it was where the map cannot be made", () => {
    const scene = new THREE.Scene();
    const renderer = fakeRenderer();
    const lighting = createViewerLighting(scene, renderer, {
      makeEnvironment: () => {
        throw new Error("context lost");
      },
    });
    const group = model(METAL);
    lighting.setSubject(group);
    assert.equal(lighting.reflections, false);
    assert.ok(materialsOf(group).every((one) => one.envMap === null));
    assertDefaultRig(scene, renderer);
    lighting.dispose();
  });
});

describe("disposing the lights", () => {
  it("takes them out of the scene and gives back what the studio held", () => {
    const { scene, renderer, maps, lighting } = setup();
    const group = model();
    scene.add(group);
    lighting.setSubject(group);
    lighting.setMode("studio");
    lighting.dispose();
    assert.deepEqual(scene.children, [group]);
    assert.deepEqual([maps.made, maps.disposed], [1, 1]);
    assert.equal(castersIn(group), 0);
    assert.equal(scene.environment, null);
    assert.equal(renderer.toneMapping, THREE.NoToneMapping);
    assert.equal(renderer.shadowMap.enabled, false);
  });

  it("holds nothing to give back under the default lights", () => {
    const { scene, maps, lighting } = setup();
    lighting.dispose();
    assert.deepEqual(scene.children, []);
    assert.deepEqual([maps.made, maps.disposed], [0, 0]);
  });
});

describe("the model under the studio lights", () => {
  it("has the same report and the same exports as under the default ones", async () => {
    const { scene, lighting } = setup();
    const group = model(STUDIO_COMPARISON.script);
    scene.add(group);
    lighting.setSubject(group);
    const before = {
      report: shapeReportOf(group),
      stl: await sceneToStl(group),
      glb: await sceneToGlb(group),
      children: group.children.length,
    };

    lighting.setMode("studio");
    // The ground and the lights are the scene's, never the model's.
    assert.equal(group.getObjectByName("studio-ground"), undefined);
    assert.equal(group.children.length, before.children);
    assert.deepEqual(shapeReportOf(group), before.report);
    assert.deepEqual(await sceneToStl(group), before.stl);
    assert.deepEqual(await sceneToGlb(group), before.glb);

    lighting.setMode("default");
    assert.deepEqual(shapeReportOf(group), before.report);
    assert.deepEqual(await sceneToStl(group), before.stl);
  });
});
