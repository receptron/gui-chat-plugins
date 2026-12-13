// The lights a viewer draws a model under: the plugin's View and the MCP view
// share them, so a model looks the same in both.
//
// Two rigs. "default" is the one both viewers always had, value for value.
// "studio" is opt-in, for comparing against it: an environment map made in the
// page (no image is fetched), tone mapping, and a shadow on a ground under the
// model. Each of the three can be switched off by itself, to measure what it
// costs and what it adds.
//
// Everything here is display only. The ground and the lights are added to the
// scene, never to the model, so the report, the size and every export are
// those of the model alone. Nothing touches the DOM: the renderer is handed
// in, and the environment map is made only when the studio rig is entered.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export type LightingMode = "default" | "studio";

/** The camera's vertical angle of view in both viewers, in degrees. */
export const VIEWER_FOV = 50;

/** The default rig: a sky/ground fill so no face goes black, a key light from
 *  above and the front, and a weaker fill from the other side. */
export const DEFAULT_LIGHTING = {
  hemisphere: { sky: 0xffffff, ground: 0x3a3f4a, intensity: 1.1 },
  key: { color: 0xffffff, intensity: 1.9, position: [6, 10, 8] },
  fill: { color: 0xffffff, intensity: 0.55, position: [-8, 4, -6] },
} as const;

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
  /** Makes the studio rig's environment map. A test gives its own: the one
   *  here needs a WebGL context. */
  makeEnvironment?: (renderer: THREE.WebGLRenderer) => EnvironmentMap;
}

export interface ViewerLighting {
  readonly mode: LightingMode;
  /** Enters a rig, leaving the one it was in and disposing what that held.
   *  `settings` overrides STUDIO_LIGHTING, one switch at a time. */
  setMode(mode: LightingMode, settings?: Partial<StudioSettings>): void;
  /** The model the lights are for, or null when it is taken away: the ground
   *  and the shadow are fitted to it. Call it before disposing the model. */
  setSubject(subject: THREE.Object3D | null): void;
  /** Takes the lights out of the scene and gives back what they held. The
   *  renderer and the scene are left as they were found. */
  dispose(): void;
}

/** What the studio rig holds while it is entered. */
interface Studio {
  settings: StudioSettings;
  environment?: EnvironmentMap;
  ground?: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;
  /** The meshes whose `castShadow` this rig turned on. */
  casters: THREE.Object3D[];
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
  let studio: Studio | undefined;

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

  /** Fits the ground and the shadow to the subject. */
  const fit = (): void => {
    if (!studio?.ground) return;
    const { ground } = studio;
    uncast();
    const box = subject
      ? new THREE.Box3().setFromObject(subject)
      : new THREE.Box3();
    if (!subject || box.isEmpty()) {
      ground.visible = false;
      return;
    }
    subject.traverse((object) => {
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
    lens.left = lens.bottom = -radius * 1.05;
    lens.right = lens.top = radius * 1.05;
    lens.near = radius;
    lens.far = radius * 8;
    lens.updateProjectionMatrix();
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
    hemisphere.visible = true;
    fill.visible = true;
    scene.environment = found.environment;
    scene.environmentIntensity = found.environmentIntensity;
    studio.environment?.dispose();
    renderer.toneMapping = found.toneMapping;
    renderer.toneMappingExposure = found.exposure;
    renderer.shadowMap.enabled = found.shadows;
    studio = undefined;
  };

  const enter = (settings: StudioSettings): void => {
    studio = { settings, casters: [] };
    if (settings.environment) {
      studio.environment = makeEnvironment(renderer);
      scene.environment = studio.environment.texture;
      scene.environmentIntensity = settings.environmentIntensity;
      hemisphere.visible = false;
      fill.visible = false;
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
    setMode(next, settings) {
      leave();
      mode = next;
      // Entered whole or not at all: a map that cannot be made (a lost
      // context) leaves the default rig, and the caller told.
      if (next !== "studio") return;
      try {
        enter({ ...STUDIO_LIGHTING, ...settings });
      } catch (error) {
        leave();
        mode = "default";
        throw error;
      }
    },
    setSubject(next) {
      uncast();
      subject = next;
      fit();
    },
    dispose() {
      leave();
      subject = null;
      mode = "default";
      scene.remove(hemisphere, key, fill);
      hemisphere.dispose();
      key.dispose();
      fill.dispose();
    },
  };
}
