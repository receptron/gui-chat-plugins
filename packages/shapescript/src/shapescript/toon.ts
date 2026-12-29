// Cel shading: `toon shade 0.7 0.55 0.6 outline 1 ink 0.1 0.05 0.1 gloss 0.5`.
//
// A shape drawn as a picture is in an animated film: lit or in shadow, with a
// clean edge between the two and no gradient across a face, a hard small
// highlight where it is glossy, and an ink line round its silhouette. The
// material stays a `MeshStandardMaterial` with its colour, so every export,
// report and renderer without the shader sees the shape as it always was; the
// viewers' shader replaces how a light falls on it (`applyToon`), and the line
// is drawn beside the model by the display (`display/outline.ts`), never in
// it. Nothing here touches the DOM.

import * as THREE from "three";

/** A `toon` as evaluated. */
export interface Toon {
  /** What the side away from a light is multiplied by (red, green, blue). */
  shade: [number, number, number];
  /** The ink line's width, in thousandths of the view's height; 0 for none. */
  outline: number;
  /** The ink line's colour. */
  ink: [number, number, number];
  /** How bright a hard highlight is, 0 for none (hair, a boot, an eye). */
  gloss: number;
}

/** What a `toon` line leaves out: a cool violet shadow, a fine dark line, no
 *  highlight. */
export const TOON_DEFAULTS: Readonly<Toon> = {
  shade: [0.66, 0.6, 0.74],
  outline: 1,
  ink: [0.13, 0.09, 0.12],
  gloss: 0,
};

/** The widest an ink line may be asked to be, in thousandths of the view. */
export const MAX_TOON_OUTLINE = 8;

/** Where a material's toon is kept, as data (so a copy keeps it). */
export const TOON_KEY = "toon";

/** The toon `material` is drawn with, or undefined. */
export function toonOf(material: THREE.Material): Toon | undefined {
  const toon = material.userData[TOON_KEY] as Toon | undefined;
  return toon && Array.isArray(toon.shade) ? toon : undefined;
}

const TOON_FUNCTIONS = /* glsl */ `
uniform vec3 toonShade;
uniform float toonGloss;
uniform float toonFlat;
#undef RE_Direct
#define RE_Direct RE_Direct_Toon
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	// A flat toon (a face drawn from a picture) takes no light: it is shown as
	// its picture is (\`toonFlat\`, below), one brightness all over.
	if ( toonFlat > 0.5 ) return;
	float dotNL = dot( geometryNormal, directLight.direction );
	// A narrow ramp, not a step: the edge is sharp and not jagged.
	float lit = smoothstep( 0.0, 0.07, dotNL );
	// The shaded side takes a little of each light, tinted; the lit side all
	// of it, a little less where it grazes, so many lights do not add up to
	// white.
	vec3 toonLight = mix( toonShade * 0.45, vec3( 0.8 + 0.2 * clamp( dotNL, 0.0, 1.0 ) ), lit );
	reflectedLight.directDiffuse += directLight.color * toonLight * BRDF_Lambert( material.diffuseColor );
	// A thin sheen at the edge of a dark surface where a light reaches it, so
	// black cloth keeps its folds and its outline against a dark ground.
	float toonDark = 1.0 - smoothstep( 0.04, 0.3, dot( material.diffuseColor, vec3( 0.3, 0.59, 0.11 ) ) );
	float toonEdge = smoothstep( 0.55, 0.72, 1.0 - max( dot( geometryNormal, geometryViewDir ), 0.0 ) );
	reflectedLight.directDiffuse += directLight.color * toonDark * toonEdge * smoothstep( -0.25, 0.25, dotNL ) * 0.09;
	if ( toonGloss > 0.0 ) {
		vec3 halfway = normalize( directLight.direction + geometryViewDir );
		float shine = smoothstep( 0.982, 0.988, dot( geometryNormal, halfway ) );
		reflectedLight.directSpecular += directLight.color * shine * lit * toonGloss * RECIPROCAL_PI;
	}
}
#undef RE_IndirectDiffuse
#define RE_IndirectDiffuse RE_IndirectDiffuse_Toon
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	if ( toonFlat > 0.5 ) return;
	RE_IndirectDiffuse_Physical( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
}
#undef RE_IndirectSpecular
#define RE_IndirectSpecular RE_IndirectSpecular_Toon
void RE_IndirectSpecular_Toon( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {}
`;
export const TOON_PROGRAM = "shapescript-toon-4";

/** Whether a toon is flat: no shade at all (every channel of `shade` is 1), so
 *  its surface shows its colour and its picture just as they are, lit by
 *  nothing and shadowed by nothing. A face drawn from a picture is one: its
 *  head and the patches of its eyes and mouth are one brightness all over. */
export function isFlatToon(toon: Toon): boolean {
  return toon.shade.every((k) => k >= 1);
}

/** Give `material` the shader of its toon (`toonOf`): one program for all,
 *  the shade and the gloss in uniforms. What it had before (a noise) is kept
 *  and run first. */
export function applyToon(material: THREE.MeshStandardMaterial): void {
  const toon = toonOf(material);
  if (!toon || (material as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial)
    return;
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.toonShade = { value: new THREE.Color(...toon.shade) };
    shader.uniforms.toonGloss = { value: toon.gloss };
    shader.uniforms.toonFlat = { value: isFlatToon(toon) ? 1 : 0 };
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n\tif ( toonFlat > 0.5 ) totalEmissiveRadiance += diffuseColor.rgb;",
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_physical_pars_fragment>",
      `#include <lights_physical_pars_fragment>${TOON_FUNCTIONS}`,
    );
  };
  material.customProgramCacheKey = () => `${key}|${TOON_PROGRAM}`;
  material.needsUpdate = true;
}

/** Give every toon material of a built model its shader, once each. */
export function finishToons(root: THREE.Object3D): void {
  const done = new Set<THREE.Material>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of [mesh.material].flat()) {
      if (done.has(material) || !toonOf(material)) continue;
      done.add(material);
      applyToon(material as THREE.MeshStandardMaterial);
    }
  });
}
