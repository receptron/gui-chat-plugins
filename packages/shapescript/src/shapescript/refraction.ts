// Glass that bends what is behind it: `refraction [ior N] [thickness T]
// [transmission T]`. Not upstream's, and opt-in: a script without the line
// has the materials it had (`material glass` and `opacity` blend a shape over
// what is behind it, and bend nothing).
//
// It is drawn by Three.js's `MeshPhysicalMaterial`: the opaque shapes are
// drawn to a picture first, and the glass reads that picture where a ray bent
// at its surface comes out `thickness` further on. So what is opaque is seen
// through it, and neither an `opacity` below 1 nor another refracting shape.
import * as THREE from "three";

/** What a `refraction` line says. */
export interface Refraction {
  /** The share of the light that goes through: 0 to 1. */
  transmission: number;
  /** The index of refraction: 1 bends nothing, water 1.33, glass 1.5. */
  ior: number;
  /** How far the light goes inside, in the shape's own units. */
  thickness: number;
}

/** What a `refraction` line leaves out: clear window glass, half a unit
 *  through. */
export const REFRACTION_DEFAULTS: Readonly<Refraction> = {
  transmission: 1,
  ior: 1.5,
  thickness: 0.5,
};

/** The most an `ior` may be: a little over a diamond's 2.42. */
export const MAX_IOR = 2.5;

/** The roughness of a refracting shape that names none: `material glass`'s.
 *  (Three.js's own, 1, is ground glass, through which nothing is made out.) */
export const REFRACTION_ROUGHNESS = 0.05;

/** The opacity of a wholly refracting shape in a format that cannot refract
 *  (USDZ): `material glass`'s. */
const PLAIN_OPACITY = 0.3;

/** The refraction a material draws, or undefined for one that draws none. */
export function refractionOf(material: THREE.Material): Refraction | undefined {
  const { transmission, ior, thickness } =
    material as THREE.MeshPhysicalMaterial;
  return transmission > 0 ? { transmission, ior, thickness } : undefined;
}

// Where a script names no `background` the viewers' canvas is see-through, and
// Three.js then clears the picture the glass reads to white at half alpha: on
// a dark page the glass is a grey ball. A share `c` of a sample that is of the
// model's shapes, the rest being that white, reads as alpha `c + (1 - c) / 2`,
// with `(1 - c) / 2` of white in its colour. This takes the white out again,
// so the page is what is seen there. Over a `background` the alpha is 1 and
// nothing changes.
const SAMPLE =
  "transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );";
const CLEARED = `${SAMPLE}
			transmittedLight = vec4(
				max( transmittedLight.rgb - ( 1.0 - transmittedLight.a ), 0.0 ),
				clamp( 2.0 * transmittedLight.a - 1.0, 0.0, 1.0 )
			);`;

/** Lets the page show through a refracting material where nothing of the model
 *  is behind it. Call it last: a shader the material already has (a noise, a
 *  grain, a projected picture) is kept, and this is added to it. */
export function applyRefraction(material: THREE.Material): void {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <transmission_pars_fragment>",
      THREE.ShaderChunk.transmission_pars_fragment.replace(SAMPLE, CLEARED),
    );
  };
  material.customProgramCacheKey = () => `${key}-refraction-1`;
}

/** A copy of a refracting material that is see-through by its opacity alone,
 *  for a format with no refraction. The caller's to dispose. */
export function withoutRefraction(
  material: THREE.MeshPhysicalMaterial,
): THREE.MeshPhysicalMaterial {
  const plain = material.clone();
  plain.opacity *= 1 - material.transmission * (1 - PLAIN_OPACITY);
  plain.transparent = plain.opacity < 1;
  plain.transmission = 0;
  return plain;
}
