// What a model asks of whatever draws it, beyond its triangles: a camera,
// lights, a background, wood grain, noise, pictures, see-through and metal
// materials, bare paths. A picture made for the assistant draws some of these
// and leaves the rest out, and one that is silent about the rest is read as
// the model: a walnut table shown plain brown reads as a script that forgot
// its grain. `describeOmissions` names what a picture left out of this model,
// so the sentence beside a picture says only what applies to it.
//
// Read off a built model, however it was built (`drawTextures: false`
// included). Nothing here touches the DOM.
import * as THREE from "three";
import { grainAskedOf } from "../shapescript/grain";
import { noiseOf } from "../shapescript/noise";
import { refractionOf } from "../shapescript/refraction";
import { sceneInfoOf } from "../shapescript/toThreeJS";

/** What a built model has that a renderer may or may not draw. */
export interface SceneEffects {
  /** The script has a `camera` block a viewer looks from. */
  camera: boolean;
  /** The script's `light` blocks the viewers use. */
  lights: number;
  /** The script names a `background`. */
  background: boolean;
  /** Materials with a wood grain (`grain`, `material wood`). */
  grain: number;
  /** Materials with a `noise`. */
  noise: number;
  /** The pictures the script's `texture` names, in the order first used. */
  textures: string[];
  /** Materials with an `opacity` below 1. */
  blended: number;
  /** Materials that bend what is behind them (`refraction`). */
  refraction: number;
  /** Materials with a `metallicity` above 0. */
  metal: number;
  /** Bare paths and text outlines, which draw as lines. */
  paths: number;
}

/** What one way of drawing shows of a `SceneEffects`. `reflections` is
 *  whether a metal has surroundings to reflect (an environment map). */
export interface DrawnEffects {
  camera: boolean;
  lights: boolean;
  background: boolean;
  grain: boolean;
  noise: boolean;
  textures: boolean;
  blended: boolean;
  refraction: boolean;
  reflections: boolean;
  paths: boolean;
}

/** The effects of a converted scene (`astToThreeJS`'s group). */
export function sceneEffectsOf(model: THREE.Object3D): SceneEffects {
  const info = sceneInfoOf(model);
  const materials = new Set<THREE.Material>();
  let paths = 0;
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh)
      for (const material of [mesh.material].flat()) materials.add(material);
    else if ((object as THREE.Line).isLine) paths++;
  });
  const count = (has: (material: THREE.MeshStandardMaterial) => boolean) =>
    [...materials].filter((material) =>
      has(material as THREE.MeshStandardMaterial),
    ).length;
  return {
    camera: info.camera !== undefined,
    lights: info.lights?.length ?? 0,
    background: info.background !== undefined,
    grain: count((material) => grainAskedOf(material) !== undefined),
    noise: count((material) => noiseOf(material) !== undefined),
    textures: info.textures ?? [],
    blended: count((material) => material.opacity < 1),
    refraction: count((material) => refractionOf(material) !== undefined),
    metal: count((material) => material.metalness > 0),
    paths,
  };
}

const materials = (count: number): string =>
  `${count} ${count === 1 ? "material" : "materials"}`;

/** What of `effects` a picture drawn as `drawn` leaves out, a clause each, in
 *  the order a script is read. Empty where the picture shows all the model
 *  has. */
export function omittedEffects(
  effects: SceneEffects,
  drawn: DrawnEffects,
): string[] {
  const omitted: string[] = [];
  if (effects.camera && !drawn.camera)
    omitted.push("the script's `camera` (the picture frames the whole model)");
  if (effects.lights > 0 && !drawn.lights)
    omitted.push(
      `the script's ${effects.lights === 1 ? "`light`" : `${effects.lights} \`light\` blocks`} (the picture has a light of its own)`,
    );
  if (effects.background && !drawn.background) omitted.push("the `background`");
  if (effects.grain > 0 && !drawn.grain)
    omitted.push(
      `wood grain on ${materials(effects.grain)} (drawn in the plain colour)`,
    );
  if (effects.noise > 0 && !drawn.noise)
    omitted.push(
      `\`noise\` on ${materials(effects.noise)} (drawn in the plain colour, with no bump)`,
    );
  if (effects.textures.length > 0 && !drawn.textures)
    omitted.push(
      `\`texture\` ${effects.textures.map((name) => `"${name}"`).join(", ")} (drawn in the plain colour)`,
    );
  if (effects.blended > 0 && !drawn.blended)
    omitted.push(
      `\`opacity\` below 1 on ${materials(effects.blended)} (drawn solid)`,
    );
  if (effects.refraction > 0 && !drawn.refraction)
    omitted.push(
      `\`refraction\` on ${materials(effects.refraction)} (drawn solid)`,
    );
  if (effects.metal > 0 && !drawn.reflections)
    omitted.push(
      `reflections on ${materials(effects.metal)} with a \`metallicity\` (nothing around the model to reflect)`,
    );
  if (effects.paths > 0 && !drawn.paths)
    omitted.push(
      `${effects.paths} bare ${effects.paths === 1 ? "path" : "paths"}`,
    );
  return omitted;
}

/** The sentence that goes with a picture: what it left out of this model, or
 *  "" where it left nothing out. The viewer the user looks at draws all of
 *  it, so none of it is a fault of the script. */
export function describeOmissions(
  effects: SceneEffects,
  drawn: DrawnEffects,
): string {
  const omitted = omittedEffects(effects, drawn);
  return omitted.length === 0
    ? ""
    : `Not in this picture, though the script has it and the viewer draws it: ${omitted.join("; ")}.`;
}
