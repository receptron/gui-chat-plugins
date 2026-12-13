// A fixed viewpoint and one scene to compare lighting under: the same model
// from the same place in the plugin's View and in the MCP view, so two
// pictures differ by their lights and nothing else.
import * as THREE from "three";

interface Point {
  x: number;
  y: number;
  z: number;
}

/** Where a camera stands and what it looks at. The shape of the View's saved
 *  `viewState.cameraState`, of the `viewState.initialCamera` a host may give
 *  it, and of the MCP view's `_meta.shape.camera`. */
export interface Viewpoint {
  position: Point;
  target: Point;
}

/** The fixed viewpoint the comparison scene is seen from, and where the
 *  plugin's View opened every model before 8.5.0. The View now opens fitted
 *  to its model (./camera), and a host names this one to get it. */
export const HOME_VIEWPOINT: Viewpoint = {
  position: { x: 5, y: 5, z: 10 },
  target: { x: 0, y: 0, z: 0 },
};

function readPoint(value: unknown): Point | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, z } = value as Record<string, unknown>;
  const finite = (n: unknown): n is number =>
    typeof n === "number" && Number.isFinite(n);
  return finite(x) && finite(y) && finite(z) ? { x, y, z } : null;
}

/** A viewpoint out of something a host sent, or null: a missing axis would
 *  put the camera at NaN, and a camera on its own target looks nowhere. */
export function readViewpoint(value: unknown): Viewpoint | null {
  if (typeof value !== "object" || value === null) return null;
  const given = value as Record<string, unknown>;
  const position = readPoint(given.position);
  const target = readPoint(given.target);
  if (!position || !target) return null;
  const apart = new THREE.Vector3(
    position.x,
    position.y,
    position.z,
  ).distanceTo(new THREE.Vector3(target.x, target.y, target.z));
  return apart > 0 ? { position, target } : null;
}

/** The scene to compare lighting with. Two rows of spheres that differ only
 *  in roughness, from mirror to matte — metal behind, paint in front — and
 *  three solids standing on the ground, for where they meet it. Everything
 *  stands on y = 0 and is in sight from HOME_VIEWPOINT. */
const SCRIPT = `// Lighting comparison: roughness from 0 to 1, left to right
detail 32

define spacing 1.6
define back 0 - 1.4

// Metal
for i in 0 to 4 {
    sphere {
        position (i - 2) * spacing 0.6 back
        size 1.2
        color 0.9 0.9 0.92
        metallicity 1
        roughness i / 4
    }
}

// Paint
for i in 0 to 4 {
    sphere {
        position (i - 2) * spacing 0.6 0.4
        size 1.2
        color 0.8 0.15 0.1
        metallicity 0
        roughness i / 4
    }
}

// Standing on the ground
cube {
    position 0 - 2.4 0.4 2.2
    size 0.8
    color 0.85 0.85 0.85
    roughness 0.6
}
cylinder {
    position 0 0.5 2.2
    size 0.8 1 0.8
    color 0.2 0.45 0.85
    roughness 0.3
}
difference {
    position 2.4 0.5 2.2
    color 0.95 0.75 0.2
    roughness 0.4
    cube
    sphere {
        size 1.3
    }
}
`;

export const STUDIO_COMPARISON: {
  title: string;
  script: string;
  camera: Viewpoint;
} = {
  title: "Lighting comparison",
  script: SCRIPT,
  camera: HOME_VIEWPOINT,
};
