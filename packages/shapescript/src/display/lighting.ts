import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
// The lights a viewer draws a model under: the plugin's View and the MCP view
// share them, so a model looks the same in both.
//
// Two rigs. "default" is the one both viewers always had, value for value.
// "studio" is opt-in, for comparing against it: an environment map made in the
// page (no image is fetched), tone mapping, and a shadow on a ground under the
// model. Each of the three can be switched off by itself, to measure what it
// costs and what it adds.
//
// A script's own `light` blocks (`setScript`) are part of the default rig:
// its ambient ones are added to the three lights there, and any other kind
// takes those three's place, as upstream's lights take the place of its
// default lighting. The studio rig is the studio's alone: under it the
// script's lights are off, and they are on again, as they were, on leaving.
//
// The default rig has nothing around the model to reflect, so a flat metal
// face was nearly black. A metal (a `metallicity` above 0) and glass that
// bends what is behind it (`refraction`) are given the studio's room to
// reflect there, and no other material is: a model with neither makes no map
// and is drawn as it was. So is a script with a `light` of
// its own, which is lit as it says and by nothing else.
//
// Everything here is display only. The ground and the lights are added to the
// scene, never to the model, so the report, the size and every export are
// those of the model alone. Nothing touches the DOM: the renderer is handed
// in, and the environment map is made only for the studio rig or a metal.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { refractionOf } from "../shapescript/refraction";
import { localReflections } from "./localReflections";
import { captureSky } from "../shapescript/sky";
import { aimOf, lightAt } from "../shapescript/stage";
import type { ScriptLight, ScriptShadowMap } from "../shapescript/toThreeJS";
import { poseBoxReader } from "./playback";

export type LightingMode = "default" | "studio";

/** The whole angle of a script spotlight's cone, in degrees, where it names
 *  no `spread`: upstream's default, a quarter of a half-turn. */
export const SCRIPT_LIGHT_SPREAD = 45;

/** How much of a script spotlight's cone the light fades over where it names
 *  no `penumbra`: all of it, from the middle to the edge. Upstream's default,
 *  as the spread is. */
export const SCRIPT_LIGHT_PENUMBRA = 1;

/** The intensity of a script light whose colour has no alpha (or one of 1):
 *  a white one then shows a surface facing it in the surface's own colour,
 *  neither darker nor brighter. An alpha multiplies it. The value is this
 *  package's choice, not upstream's. */
export const SCRIPT_LIGHT_INTENSITY = Math.PI;

/** The name of every light made from a script's `light` block. */
export const SCRIPT_LIGHT_NAME = "script-light";

/** A script's light as the Three.js light that draws it. Where a light is
 *  and which way it shines are the script's, in the model's coordinates. Its
 *  point and spot lights have constant attenuation unless they name a
 *  `falloff`. Rectangular lights follow their apparent solid angle. */
let areaReady = false;
function lightOf(light: ScriptLight, limit = Infinity): THREE.Light {
  const { position } = light;
  const direction = aimOf(light);
  if (light.area && !areaReady) {
    RectAreaLightUniformsLib.init();
    areaReady = true;
  }
  const made: THREE.Light = light.area
    ? new THREE.RectAreaLight(0xffffff, 1, ...light.area)
    : position && direction
      ? new THREE.SpotLight(0xffffff, 1, 0, 0, 0, 0)
      : position
        ? new THREE.PointLight(0xffffff, 1, 0, 0)
        : direction
          ? new THREE.DirectionalLight()
          : new THREE.AmbientLight();
  made.name = SCRIPT_LIGHT_NAME;
  if (
    light.shadow &&
    (made instanceof THREE.DirectionalLight ||
      made instanceof THREE.SpotLight ||
      made instanceof THREE.PointLight)
  ) {
    made.castShadow = true;
    const point = light.kind === "point";
    // (A point light's map is six faces in one texture, four across.)
    const size = shadowSizeWithin(
      light.shadowMap?.size ?? (point ? 512 : 1024),
      point ? limit / 4 : limit,
    );
    made.shadow.mapSize.set(size, size);
  }
  if (made instanceof THREE.PointLight || made instanceof THREE.SpotLight) {
    // `falloff exponent [range]`: without one, the same at any distance.
    made.decay = light.falloff ?? 0;
    made.distance = light.range ?? 0;
  }
  return shine(made, light);
}

/** A shadow map's side no larger than the graphics card's largest texture:
 *  `asked`, or the largest power of two within `limit`. */
export function shadowSizeWithin(asked: number, limit: number): number {
  if (!(limit >= 1) || !Number.isFinite(limit) || asked <= limit) return asked;
  return 2 ** Math.floor(Math.log2(limit));
}

/** Puts a script's light as it is (for one that changes, as it is at a
 *  time: `lightAt`) into the Three.js light made of it. */
function shine(made: THREE.Light, light: ScriptLight): THREE.Light {
  made.color.setRGB(...light.color);
  made.intensity = SCRIPT_LIGHT_INTENSITY * light.intensity;
  const { position } = light;
  const direction = aimOf(light);
  const spot = made as THREE.SpotLight;
  if (made instanceof THREE.RectAreaLight && position && direction) {
    made.position.copy(position);
    made.lookAt(
      position.x + direction.x,
      position.y + direction.y,
      position.z + direction.z,
    );
  } else if (spot.isSpotLight && position && direction) {
    // (Three.js takes half the cone, and no more than a quarter turn.)
    spot.angle = THREE.MathUtils.degToRad(
      (light.spread ?? SCRIPT_LIGHT_SPREAD) / 2,
    );
    spot.penumbra = light.penumbra ?? SCRIPT_LIGHT_PENUMBRA;
    spot.position.set(position.x, position.y, position.z);
    spot.target.position.set(
      position.x + direction.x,
      position.y + direction.y,
      position.z + direction.z,
    );
    // (The target is not in the scene, so nothing else updates it.)
    spot.target.updateMatrixWorld();
  } else if ((made as THREE.PointLight).isPointLight && position)
    made.position.set(position.x, position.y, position.z);
  else if (made instanceof THREE.DirectionalLight && direction)
    made.position
      .set(-direction.x, -direction.y, -direction.z)
      .add(made.target.position);
  return made;
}

// Fit the entire motion once. A moving light only changes the projection,
// never the mesh flags or the bounds. Moving both ends of a directional
// light together keeps its illumination independent of the model's centre.
//
// A directional light's `shadow { center … radius … }` (`frame`) says what
// the map covers across the light, in place of the model's bounds: a square
// of that half-side about that point. Along the light the clipping range is
// still the bounds' (the model over its whole motion) and the frame's
// together, so whatever stands between the light and the frame casts into it
// and nothing in the frame is cut off.
function fitShadow(
  light: THREE.Light,
  bounds: THREE.Sphere,
  frame?: ScriptShadowMap,
): void {
  const { center, radius } = bounds;
  // (A block of a `size` alone leaves the fit as it is.)
  const framed = frame?.center !== undefined || frame?.radius !== undefined;
  if (light instanceof THREE.DirectionalLight && frame && framed) {
    const toLight = light.position
      .clone()
      .sub(light.target.position)
      .normalize();
    const middle = frame.center
      ? new THREE.Vector3(frame.center.x, frame.center.y, frame.center.z)
      : center.clone();
    const half = frame.radius ?? radius * SHADOW_MARGIN;
    // Heights toward the light, from the middle of the frame.
    const offset = center.clone().sub(middle).dot(toLight);
    const high = Math.max(offset + radius, half);
    const low = Math.min(offset - radius, -half);
    const depth = high - low;
    const pad = depth * 0.05;
    light.position.copy(middle).addScaledVector(toLight, high + pad);
    light.target.position.copy(middle);
    light.target.updateMatrixWorld();
    const lens = light.shadow.camera;
    lens.left = lens.bottom = -half;
    lens.right = lens.top = half;
    lens.near = pad * 0.5;
    lens.far = depth + pad * 1.5;
    lens.updateProjectionMatrix();
    // Half a texel of the map, whatever its size.
    light.shadow.normalBias = half / light.shadow.mapSize.x;
  } else if (light instanceof THREE.DirectionalLight) {
    light.position
      .sub(light.target.position)
      .normalize()
      .multiplyScalar(radius * 2)
      .add(center);
    light.target.position.copy(center);
    light.target.updateMatrixWorld();
    const lens = light.shadow.camera;
    const half = radius * 1.05;
    lens.left = lens.bottom = -half;
    lens.right = lens.top = half;
    lens.near = radius * 0.9;
    lens.far = radius * 3.1;
    lens.updateProjectionMatrix();
    // (As it was at the 1024 texels of a light that names no `size`.)
    light.shadow.normalBias = radius * 0.001 * (1024 / light.shadow.mapSize.x);
  } else if (
    light instanceof THREE.PointLight ||
    light instanceof THREE.SpotLight
  ) {
    const lens = light.shadow.camera;
    const distance = center.distanceTo(light.position);
    lens.far = distance + radius * 1.1;
    lens.near = Math.max(lens.far * 0.0001, (distance - radius) * 0.45);
    lens.updateProjectionMatrix();
    light.shadow.normalBias = radius * 0.001;
  }
}

/** The camera's vertical angle of view in both viewers, in degrees. */
export const VIEWER_FOV = 50;

/** The default rig: a sky/ground fill so no face goes black, a key light from
 *  above and the front, and a weaker fill from the other side. */
export const DEFAULT_LIGHTING = {
  hemisphere: { sky: 0xffffff, ground: 0x3a3f4a, intensity: 1.1 },
  key: { color: 0xffffff, intensity: 1.9, position: [6, 10, 8] },
  fill: { color: 0xffffff, intensity: 0.55, position: [-8, 4, -6] },
} as const;

/** How bright the room is that a mirror reflects under the default rig, as a
 *  share of the room's own brightness. */
export const METAL_REFLECTION = 0.6;

/** The same for any metal. A `metallicity` below 1 has that share of it. A
 *  rough metal has less: the default lights show on it already, and the whole
 *  of the room washed it into a light page. Glass that refracts has it by its
 *  `transmission`, as a metal by its `metallicity`. */
const reflectionOf = (material: THREE.MeshStandardMaterial): number =>
  METAL_REFLECTION *
  (refractionOf(material)?.transmission ?? material.metalness) *
  (1 - 0.7 * material.roughness);

/** The studio's shadow map follows a model that moves where it is then
 *  narrower than this share of one over the whole motion. */
const FOLLOW_BELOW = 0.9;

/** The room left about the model in the shadow map. */
const SHADOW_MARGIN = 1.05;

export interface StudioSettings {
  /** Light the model from an environment map in place of the hemisphere and
   *  fill lights: what gives a metal something to reflect. */
  environment: boolean;
  environmentIntensity: number;
  /** The key light's intensity beside the environment (without it the key
   *  keeps its default intensity, the rest of the default rig being there). */
  keyIntensity: number;
  /** Khronos PBR Neutral: highlights roll off, base colours stay as written. */
  toneMapping: boolean;
  exposure: number;
  /** The key light's shadow on a ground at the model's lowest point. */
  groundShadow: boolean;
  shadowOpacity: number;
  /** Side of the shadow map, in texels. */
  shadowMapSize: number;
  /** How far the shadow's edge is blurred, in texels of the shadow map. */
  shadowRadius: number;
}

/** The studio rig as both viewers enter it.
 *
 *  The room is a bright one. At 0.35 of it a matte surface is about as bright
 *  as under the default rig; at twice that a white model (upstream's Cog) was
 *  within a shade of the viewers' light background, and rough metal with it. */
export const STUDIO_LIGHTING: Readonly<StudioSettings> = {
  environment: true,
  environmentIntensity: 0.35,
  keyIntensity: 0.9,
  toneMapping: true,
  exposure: 1,
  groundShadow: true,
  shadowOpacity: 0.4,
  shadowMapSize: 1024,
  shadowRadius: 4,
};

/** An environment map and the way to give it back to the graphics card. */
export interface EnvironmentMap {
  texture: THREE.Texture;
  dispose(): void;
}

/** A neutral room with soft boxes, drawn into a prefiltered map by the
 *  renderer itself. Everything made on the way is disposed here; the map is
 *  the caller's to dispose. */
export function roomEnvironment(renderer: THREE.WebGLRenderer): EnvironmentMap {
  const generator = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  try {
    const target = generator.fromScene(room, 0.04);
    return { texture: target.texture, dispose: () => target.dispose() };
  } finally {
    room.dispose();
    generator.dispose();
  }
}

export interface ViewerLightingOptions {
  /** Makes the environment map of the studio rig, and of a metal under the
   *  default one. A test gives its own: the one here needs a WebGL context. */
  makeEnvironment?: (renderer: THREE.WebGLRenderer) => EnvironmentMap;
  /** False leaves a metal nothing to reflect under the default rig, as it
   *  was: to measure what the map costs and adds. */
  metalReflections?: boolean;
}

export interface ViewerLighting {
  readonly mode: LightingMode;
  /** True while metals have a room to reflect: under the studio rig with its
   *  environment, and under the default one where the model has a metal and
   *  the script no light of its own. */
  readonly reflections: boolean;
  /** Enters a rig, leaving the one it was in and disposing what that held.
   *  `settings` overrides STUDIO_LIGHTING, one switch at a time. */
  setMode(mode: LightingMode, settings?: Partial<StudioSettings>): void;
  /** The model the lights are for, or null when it is taken away: the ground
   *  and the shadow are fitted to it. Call it before disposing the model.
   *  `drawn` is what the scene holds in the model's place, where that is
   *  another tree (`createModelDisplay`): its meshes cast the shadow, and the
   *  ground is fitted to the model all the same. `reach` is the room to fit
   *  in place of the model's own box, for a model that moves: about
   *  everywhere its playback takes it (`motionBounds`, which reads a set of
   *  poses and says what it may miss), so the ground is under the lowest of
   *  those poses and each of them is in the shadow. `poses`, the model's
   *  box in each of them (`motionReach`), lets the shadow be as sharp as the
   *  model's own size allows, not its path's: call `update` as it moves.
   *  Call `setScript` first: a script's lights say whether a map is made. */
  setSubject(
    subject: THREE.Object3D | null,
    drawn?: THREE.Object3D,
    reach?: THREE.Box3 | null,
    poses?: readonly THREE.Box3[],
  ): void;
  /** Brings the shadow map to where the model now stands: call it after each
   *  change of pose. Does nothing but under the studio rig, for a model that
   *  goes from place to place. */
  update(): void;
  /** Brings the script's lights that change or follow something (`key`,
   *  `target`) to how they are at `time`, in seconds of the playback
   *  (`lightAt`, read where the model now stands): call it after each change
   *  of the time, and for the first. Any other light stays as it is. */
  setTime(time: number): void;
  /** The script's own lights (`sceneInfoOf(model).lights`), or null for
   *  none, in place of the ones given before. Under the default rig they are
   *  lit at once: ambient ones beside the default lights, and any other kind
   *  in place of them. Under the studio rig they are kept, unlit, for when
   *  the default rig is entered again. */
  setScript(lights: readonly ScriptLight[] | null): void;
  /** Takes the lights out of the scene and gives back what they held. The
   *  renderer and the scene are left as they were found. */
  dispose(): void;
}

/** What the studio rig holds while it is entered. */
interface Studio {
  settings: StudioSettings;
  ground?: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;
  /** The meshes whose `castShadow` this rig turned on. */
  casters: THREE.Object3D[];
  /** Brings the shadow map to the model, where it follows it. */
  follow?: (() => void) | undefined;
}

/** The model's materials that are metal or refract, with nothing of their own
 *  to reflect. */
function metalsOf(model: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const metals = new Set<THREE.MeshStandardMaterial>();
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const one of [mesh.material].flat()) {
      const material = one as THREE.MeshStandardMaterial;
      const reflects = material.metalness > 0 || refractionOf(material);
      if (reflects && !material.envMap) metals.add(material);
    }
  });
  return [...metals];
}

/** Adds the default rig to `scene` and returns the way to change it. */
export function createViewerLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  options: ViewerLightingOptions = {},
): ViewerLighting {
  const makeEnvironment = options.makeEnvironment ?? roomEnvironment;
  const rig = DEFAULT_LIGHTING;
  const hemisphere = new THREE.HemisphereLight(
    rig.hemisphere.sky,
    rig.hemisphere.ground,
    rig.hemisphere.intensity,
  );
  const key = new THREE.DirectionalLight(rig.key.color, rig.key.intensity);
  key.position.set(...rig.key.position);
  const fill = new THREE.DirectionalLight(rig.fill.color, rig.fill.intensity);
  fill.position.set(...rig.fill.position);
  scene.add(hemisphere, key, fill);

  // As found, to put back on leaving the studio rig.
  const found = {
    toneMapping: renderer.toneMapping,
    exposure: renderer.toneMappingExposure,
    shadows: renderer.shadowMap.enabled,
    environment: scene.environment,
    environmentIntensity: scene.environmentIntensity,
  };

  let mode: LightingMode = "default";
  let subject: THREE.Object3D | null = null;
  /** What casts the subject's shadow: the subject, or what is drawn for it. */
  let casting: THREE.Object3D | null = null;
  /** The room fitted in place of the subject's own box, where one was given. */
  let room: THREE.Box3 | null = null;
  /** The subject's box in each pose read of its motion, where given. */
  let stances: readonly THREE.Box3[] = [];
  let studio: Studio | undefined;
  /** The one environment map, for whichever rig has a use for it. */
  let environment: EnvironmentMap | undefined;
  /** The subject's metals, while they reflect it under the default rig. */
  let reflecting: THREE.MeshStandardMaterial[] = [];
  /** The script's lights, in the scene whichever rig is entered. */
  let scripted: THREE.Light[] = [];
  /** Those that change or follow something, with what each is made of. */
  let staged: { made: THREE.Light; light: ScriptLight }[] = [];
  /** What each of them with a `shadow { … }` block says its map covers. */
  const frames = new Map<THREE.Light, ScriptShadowMap>();
  /** The largest texture the graphics card takes, where it says. */
  const { capabilities } = renderer as Partial<THREE.WebGLRenderer>;
  const largest = capabilities?.maxTextureSize ?? Infinity;
  let skyMap: ReturnType<typeof captureSky>;

  let bounds: THREE.Sphere | undefined;
  const changed = new Map<THREE.Mesh, [boolean, boolean]>();
  const clearShadows = () => {
    if (!bounds) return;
    for (const [mesh, [cast, receive]] of changed) {
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
    }
    changed.clear();
    bounds = undefined;
    renderer.shadowMap.enabled = found.shadows;
  };
  const scriptShadows = () => {
    if (
      studio ||
      !casting ||
      !subject ||
      !scripted.some((light) => light.castShadow)
    )
      return;
    const box = room ?? new THREE.Box3().setFromObject(subject);
    if (box.isEmpty()) return;
    bounds = box.getBoundingSphere(new THREE.Sphere());
    bounds.radius = Math.max(bounds.radius, 1e-6);
    renderer.shadowMap.enabled = true;
    for (const light of scripted)
      if (light.castShadow) fitShadow(light, bounds, frames.get(light));
    casting.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      // A translucent atmosphere or a particle must not eclipse a planet.
      if (materials.every((m) => m.transparent && !m.alphaTest)) return;
      changed.set(mesh, [mesh.castShadow, mesh.receiveShadow]);
      mesh.castShadow = mesh.receiveShadow = true;
    });
  };

  /** Says which lights are lit, for the rig entered and the script's lights
   *  as they now are. The studio rig is its own; under the default one the
   *  script's lights are lit, and the three default lights with them unless
   *  one of the script's is of a kind that takes their place. */
  const arrange = (): void => {
    const own = mode === "default";
    for (const light of scripted) light.visible = own;
    const replaced =
      own &&
      scripted.some((light) => !(light as THREE.AmbientLight).isAmbientLight);
    const mapped = studio?.settings.environment === true;
    key.visible = !replaced;
    hemisphere.visible = !replaced && !mapped;
    fill.visible = !replaced && !mapped;
  };

  /** What reflects the room whenever the default rig is the one entered. */
  const metalsToLight = (): THREE.MeshStandardMaterial[] =>
    subject && scripted.length === 0 && options.metalReflections !== false
      ? metalsOf(subject)
      : [];

  const dropEnvironment = (): void => {
    environment?.dispose();
    environment = undefined;
  };

  let releaseLocal: (() => void) | undefined;
  const unreflect = (): void => {
    releaseLocal?.();
    releaseLocal = undefined;
    for (const metal of reflecting) {
      metal.envMap = null;
      metal.envMapIntensity = 1;
    }
    reflecting = [];
  };

  /** Gives the subject's metals the room to reflect, under the default rig.
   *  The map, once made, is kept for the next model with a metal until these
   *  lights are disposed: where there is no graphics card it takes over a
   *  second to make. */
  const reflect = (): void => {
    unreflect();
    if (studio) return;
    if (skyMap) {
      scene.environment = skyMap.texture;
      scene.environmentIntensity = skyMap.strength;
      if (casting && options.metalReflections !== false)
        releaseLocal = localReflections(scene, renderer, casting, true);
      return;
    }
    const metals = metalsToLight();
    if (metals.length === 0) {
      if (casting && options.metalReflections !== false)
        releaseLocal = localReflections(scene, renderer, casting, false);
      return;
    }
    try {
      environment ??= makeEnvironment(renderer);
    } catch {
      // (A lost context.) The metals are drawn as they were without one.
      return;
    }
    for (const metal of metals) {
      metal.envMap = environment.texture;
      metal.envMapIntensity = reflectionOf(metal);
    }
    reflecting = metals;
    if (casting)
      releaseLocal = localReflections(scene, renderer, casting, false);
  };

  const releaseSky = () => {
    if (!skyMap) return;
    if (scene.environment === skyMap.texture) {
      scene.environment = found.environment;
      scene.environmentIntensity = found.environmentIntensity;
    }
    skyMap.dispose();
    skyMap = undefined;
  };
  const unscript = (): void => {
    for (const light of scripted) {
      scene.remove(light);
      light.dispose();
    }
    scripted = [];
    staged = [];
    frames.clear();
  };

  const uncast = (): void => {
    if (!studio) return;
    for (const caster of studio.casters) caster.castShadow = false;
    studio.casters = [];
  };

  const aimKey = (centre: THREE.Vector3, distance: number): void => {
    // The same direction wherever the model is: the shading does not change,
    // only where the shadow's camera stands.
    const toward = new THREE.Vector3(...rig.key.position).normalize();
    key.position.copy(centre).addScaledVector(toward, distance);
    key.target.position.copy(centre);
    // (The target is not in the scene, so nothing else updates it.)
    key.target.updateMatrixWorld();
  };

  const widen = (half: number): void => {
    const lens = key.shadow.camera;
    lens.left = lens.bottom = -half;
    lens.right = lens.top = half;
    lens.updateProjectionMatrix();
  };

  /** For a model that moves: the shadow map no wider than the light sees the
   *  model, and following it where that is narrower than its whole motion.
   *  It moves by whole texels, so an edge that stands still does not
   *  shimmer. */
  const tighten = (moving: THREE.Object3D, ball: THREE.Sphere): void => {
    if (!studio || !room || stances.length === 0) return;
    const { shadowMapSize } = studio.settings;
    const turned = new THREE.Matrix4().lookAt(
      new THREE.Vector3(...rig.key.position),
      new THREE.Vector3(),
      new THREE.Vector3(0, 1, 0),
    );
    const across = [0, 1].map((column) =>
      new THREE.Vector3().setFromMatrixColumn(turned, column),
    );
    const size = new THREE.Vector3();
    /** Half the side of the square that holds `box` as the light sees it. */
    const halfOf = (box: THREE.Box3): number => {
      box.getSize(size);
      const widths = across.map(
        ({ x, y, z }) =>
          Math.abs(x) * size.x + Math.abs(y) * size.y + Math.abs(z) * size.z,
      );
      return (Math.max(...widths) / 2) * SHADOW_MARGIN;
    };
    const whole = Math.min(halfOf(room), key.shadow.camera.right);
    let half = 0;
    for (const pose of stances) half = Math.max(half, halfOf(pose));
    const read =
      half > 0 && half < whole * FOLLOW_BELOW ? poseBoxReader(moving) : null;
    widen(read ? half : whole);
    if (!read) return;
    const pose = new THREE.Box3();
    const centre = new THREE.Vector3();
    studio.follow = () => {
      if (read(pose).isEmpty()) return;
      // (A pose between two of those read may be wider than both.)
      const now = halfOf(pose);
      if (now > half) widen((half = now));
      const texel = (half * 2) / shadowMapSize;
      pose.getCenter(centre);
      for (const axis of across) {
        const at = centre.dot(axis);
        centre.addScaledVector(axis, Math.round(at / texel) * texel - at);
      }
      aimKey(centre, ball.radius * 3);
    };
    studio.follow();
  };

  /** Fits the ground and the shadow to the subject. */
  const fit = (): void => {
    if (!studio?.ground) return;
    const { ground } = studio;
    uncast();
    studio.follow = undefined;
    const box = subject
      ? (room?.clone() ?? new THREE.Box3().setFromObject(subject))
      : new THREE.Box3();
    if (!subject || box.isEmpty()) {
      ground.visible = false;
      return;
    }
    (casting ?? subject).traverse((object) => {
      if (!(object as THREE.Mesh).isMesh || object.castShadow) return;
      object.castShadow = true;
      studio?.casters.push(object);
    });
    const ball = box.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(ball.radius, 1e-6);
    // A hair under the lowest point, so it does not fight a face lying on it.
    ground.position.set(
      ball.center.x,
      box.min.y - radius * 1e-3,
      ball.center.z,
    );
    ground.scale.setScalar(radius * 8);
    ground.visible = true;
    ground.updateMatrixWorld();
    // The shadow's camera looks along the light: as wide as the model, and
    // deep enough to reach the ground behind it.
    aimKey(ball.center, radius * 3);
    const lens = key.shadow.camera;
    lens.near = radius;
    lens.far = radius * 8;
    widen(radius * SHADOW_MARGIN);
    tighten(subject, ball);
  };

  const leave = (): void => {
    if (!studio) return;
    uncast();
    if (studio.ground) {
      scene.remove(studio.ground);
      studio.ground.geometry.dispose();
      studio.ground.material.dispose();
    }
    key.castShadow = false;
    // The shadow map: made by the renderer on the first frame it was used.
    key.shadow.dispose();
    key.shadow.map = null;
    key.intensity = rig.key.intensity;
    key.position.set(...rig.key.position);
    key.target.position.set(0, 0, 0);
    key.target.updateMatrixWorld();
    scene.environment = found.environment;
    scene.environmentIntensity = found.environmentIntensity;
    // (Kept for a model whose metals reflect it under the default rig.)
    if (metalsToLight().length === 0) dropEnvironment();
    renderer.toneMapping = found.toneMapping;
    renderer.toneMappingExposure = found.exposure;
    renderer.shadowMap.enabled = found.shadows;
    studio = undefined;
  };

  const enter = (settings: StudioSettings): void => {
    studio = { settings, casters: [] };
    if (settings.environment) {
      environment ??= makeEnvironment(renderer);
      scene.environment = environment.texture;
      scene.environmentIntensity = settings.environmentIntensity;
      key.intensity = settings.keyIntensity;
    }
    if (settings.toneMapping) {
      renderer.toneMapping = THREE.NeutralToneMapping;
      renderer.toneMappingExposure = settings.exposure;
    }
    if (settings.groundShadow) {
      renderer.shadowMap.enabled = true;
      key.castShadow = true;
      key.shadow.mapSize.set(settings.shadowMapSize, settings.shadowMapSize);
      key.shadow.radius = settings.shadowRadius;
      // Only shadow is drawn on it, and it hides nothing behind it.
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.ShadowMaterial({
          opacity: settings.shadowOpacity,
          depthWrite: false,
        }),
      );
      ground.name = "studio-ground";
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      ground.renderOrder = -1;
      scene.add(ground);
      studio.ground = ground;
      fit();
    }
  };

  return {
    get mode() {
      return mode;
    },
    get reflections() {
      return studio
        ? studio.settings.environment
        : !!skyMap || !!releaseLocal || reflecting.length > 0;
    },
    setMode(next, settings) {
      clearShadows();
      unreflect();
      leave();
      if (skyMap) {
        scene.environment = found.environment;
        scene.environmentIntensity = found.environmentIntensity;
      }
      mode = next;
      // Entered whole or not at all: a map that cannot be made (a lost
      // context) leaves the default rig, and the caller told.
      try {
        if (next === "studio") enter({ ...STUDIO_LIGHTING, ...settings });
      } catch (error) {
        leave();
        mode = "default";
        throw error;
      } finally {
        scriptShadows();
        arrange();
        reflect();
      }
    },
    setSubject(next, drawn, reach, poses) {
      clearShadows();
      uncast();
      unreflect();
      releaseSky();
      if (next) skyMap = captureSky(next, renderer);
      subject = next;
      casting = next ? (drawn ?? next) : null;
      room = next && reach && !reach.isEmpty() ? reach.clone() : null;
      stances = room && poses ? poses : [];
      fit();
      scriptShadows();
      reflect();
    },
    update() {
      studio?.follow?.();
    },
    setTime(time) {
      for (const { made, light } of staged) {
        shine(made, lightAt(light, time));
        if (bounds && made.castShadow) fitShadow(made, bounds, light.shadowMap);
      }
    },
    setScript(lights) {
      clearShadows();
      unscript();
      for (const light of lights ?? []) {
        const made = lightOf(lightAt(light, 0), largest);
        scripted.push(made);
        if (light.shadowMap) frames.set(made, light.shadowMap);
        if (light.stage || light.window) staged.push({ made, light });
      }
      if (scripted.length > 0) scene.add(...scripted);
      scriptShadows();
      arrange();
      reflect();
    },
    dispose() {
      clearShadows();
      unreflect();
      leave();
      dropEnvironment();
      releaseSky();
      unscript();
      subject = null;
      casting = null;
      room = null;
      stances = [];
      mode = "default";
      scene.remove(hemisphere, key, fill);
      hemisphere.dispose();
      key.dispose();
      fill.dispose();
    },
  };
}
