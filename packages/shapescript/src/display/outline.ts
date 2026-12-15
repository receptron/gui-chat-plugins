// The ink line round a `toon` shape (`shapescript/toon.ts`): its back faces,
// grown out along their normals and drawn in the ink's colour, so that only a
// rim shows past the shape's own front. Drawn beside the model, never in it,
// as `particles` are: a report, a download and a thumbnail have none.
//
// Each line follows its shape every frame: a bent (skinned) shape's line is
// bent by the same bones, and another's stands where the shape stands. Its
// width is a share of the view's height, so a close-up and a whole figure
// have the same fine line, and at most a share of the model's own size, so a
// small far figure is not drowned in ink. Nothing here touches the DOM.

import * as THREE from "three";
import { toonOf } from "../shapescript/toon";

/** How wide a line of `outline 1` is: a share of half the view's height. */
const OUTLINE_SHARE = 0.0034;
/** The widest it grows, as a share of the model's height, at `outline 1`. */
const OUTLINE_MOST = 0.0045;

const OUTLINE_VERTEX = /* glsl */ `
#ifdef USE_SKINNING
	vec3 outlineNormal = objectNormal;
#else
	vec3 outlineNormal = normal;
#endif
#ifdef USE_INSTANCING
	outlineNormal = mat3( instanceMatrix ) * outlineNormal;
#endif
	vec3 outlineAway = normalize( normalMatrix * outlineNormal );
	float outlineGrow = min( outlineWidth * - mvPosition.z / projectionMatrix[ 1 ][ 1 ], outlineMost );
	if ( projectionMatrix[ 3 ][ 3 ] > 0.5 ) outlineGrow = min( outlineWidth / projectionMatrix[ 1 ][ 1 ], outlineMost );
	mvPosition.xyz += outlineAway * outlineGrow;
	gl_Position = projectionMatrix * mvPosition;
`;

function inkMaterial(
  ink: readonly [number, number, number],
  width: number,
  most: number,
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(...ink),
    side: THREE.BackSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: width };
    shader.uniforms.outlineMost = { value: most };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float outlineWidth;\nuniform float outlineMost;",
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>${OUTLINE_VERTEX}`,
      );
  };
  material.customProgramCacheKey = () => "shapescript-outline-1";
  return material;
}

/** The lines of a model as drawn (`object`), in one group, or undefined
 *  where nothing in it has a `toon` with an `outline`. */
export function outlinesOf(
  object: THREE.Object3D,
): { group: THREE.Group; count: number; dispose: () => void } | undefined {
  const asked: { mesh: THREE.Mesh; width: number; ink: THREE.Color }[] = [];
  object.traverse((each) => {
    const mesh = each as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const toon = toonOf(mesh.material);
    if (toon && toon.outline > 0)
      asked.push({ mesh, width: toon.outline, ink: new THREE.Color() });
  });
  if (asked.length === 0) return undefined;
  object.updateMatrixWorld(true);
  const height = Math.max(
    1e-6,
    new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3()).y,
  );
  const group = new THREE.Group();
  group.name = "shapescript-outlines";
  const materials = new Map<string, THREE.MeshBasicMaterial>();
  for (const { mesh, width } of asked) {
    const toon = toonOf(mesh.material as THREE.Material);
    if (!toon) continue;
    const key = JSON.stringify([toon.ink, width]);
    let material = materials.get(key);
    if (!material) {
      material = inkMaterial(
        toon.ink,
        width * OUTLINE_SHARE,
        width * OUTLINE_MOST * height,
      );
      materials.set(key, material);
    }
    let line: THREE.Mesh;
    const skinned = mesh as THREE.SkinnedMesh;
    const instanced = mesh as THREE.InstancedMesh;
    if (skinned.isSkinnedMesh) {
      const bent = new THREE.SkinnedMesh(mesh.geometry, material);
      // (Bound as the shape is: where it stands in the scene is then the
      // bones' alone.)
      bent.bind(skinned.skeleton, skinned.bindMatrix);
      line = bent;
    } else if (instanced.isInstancedMesh) {
      const many = new THREE.InstancedMesh(
        mesh.geometry,
        material,
        instanced.count,
      );
      many.instanceMatrix = instanced.instanceMatrix;
      line = many;
    } else line = new THREE.Mesh(mesh.geometry, material);
    line.frustumCulled = false;
    line.matrixAutoUpdate = false;
    line.castShadow = false;
    line.receiveShadow = false;
    if (!skinned.isSkinnedMesh)
      line.onBeforeRender = () => {
        line.matrixWorld.copy(mesh.matrixWorld);
      };
    line.raycast = () => {};
    group.add(line);
  }
  return {
    group,
    count: group.children.length,
    dispose() {
      group.removeFromParent();
      group.clear();
      for (const material of materials.values()) material.dispose();
    },
  };
}
