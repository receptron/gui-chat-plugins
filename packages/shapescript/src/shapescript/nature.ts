import { turf } from "./turf";
import { vegetation } from "./vegetation";
import { sea } from "./sea";
import * as THREE from "three";
import type { PoseEffect } from "./pose";
import { snowfield, snowCap } from "./snowfield";
import { cottage } from "./cottage";
import { snowpine, ridge } from "./winterNature";
import { penguin } from "./penguin";
import type { SceneField, Expression } from "./types";

/** The winter blocks: each is built by a module of its own from its fields. */
export type WinterKind =
  "snowfield" | "cottage" | "snowpine" | "ridge" | "penguin";
export type NatureKind =
  | import("./sky").SkyKind
  | "water"
  | "cloth"
  | "smoke"
  | "tree"
  | "grass"
  | WinterKind;
type Built = { object: THREE.Group; effect: PoseEffect | undefined };
type Read = (name: string, value: Expression, most: number) => number[];
type Triple = [number, number, number];

// Closed-form waves and plumes keep scrubbing independent of the playback rate.
export function nature(
  kind: Exclude<NatureKind, import("./sky").SkyKind>,
  fields: SceneField[],
  read: Read,
): { object: THREE.Object3D; effect: PoseEffect | undefined } {
  if (kind === "snowfield") return snowfield(fields, read) satisfies Built;
  if (kind === "cottage") return cottage(fields, read, snowCap) satisfies Built;
  if (kind === "snowpine") return snowpine(fields, read) satisfies Built;
  if (kind === "ridge") return ridge(fields, read) satisfies Built;
  if (kind === "penguin") return penguin(fields, read) satisfies Built;
  if (kind === "grass" && fields.some((f) => f.name === "type"))
    return turf(fields, read);
  if (kind === "tree" || kind === "grass")
    return vegetation(kind, fields, read);
  const plume = kind === "smoke",
    water = kind === "water";
  const values = new Map<string, number[]>();
  for (const { name, value } of fields) {
    const count =
      name === "position" || name === "color"
        ? 3
        : name === "size"
          ? 2
          : (water && ["seed", "rain", "foam"].includes(name)) ||
              ["duration", "speed", "opacity", "amplitude"].includes(name)
            ? 1
            : 0;
    if (!count || values.has(name))
      throw Error(kind + " unknown or duplicate field " + name);
    const v = read(name, value, count);
    if (v.length !== count || v.some((n) => Math.abs(n) > 10000))
      throw Error(kind + " invalid " + name);
    values.set(name, v);
  }
  const scalar = (name: string, fallback: number) =>
    values.get(name)?.[0] ?? fallback;
  const position = (values.get("position") ?? [0, 0, 0]) as Triple;
  const color = (values.get("color") ??
    (plume
      ? [0.65, 0.68, 0.74]
      : water
        ? [0.035, 0.29, 0.46]
        : [0.85, 0.12, 0.06])) as Triple;
  const [width, height] = (values.get("size") ??
    (water ? [6, 6] : [2, 1.5])) as [number, number];
  const end = scalar("duration", 8),
    speed = scalar("speed", 1),
    opacity = scalar("opacity", plume ? 0.24 : 1);
  const seed = scalar("seed", 37);
  if (!Number.isInteger(seed)) throw Error("water seed must be an integer");
  const foam = scalar("foam", 0),
    rain = scalar("rain", 0);
  if (Math.min(foam, rain) < 0 || Math.max(foam, rain) > 1)
    throw Error("water foam and rain range from 0 to 1");
  const amplitude = scalar("amplitude", plume ? 0.3 : 0.08);
  if (
    width <= 0 ||
    height <= 0 ||
    end <= 0 ||
    end > 300 ||
    speed < 0 ||
    speed > 50 ||
    amplitude < 0 ||
    amplitude > 100 ||
    opacity < 0 ||
    opacity > 1 ||
    color.some((n) => n < 0 || n > 1)
  )
    throw Error(kind + " values out of range");
  const tint = new THREE.Color(...color);
  const { object, update } = plume
    ? smoke(width, height, tint, opacity, amplitude)
    : water
      ? sea(width, height, tint, opacity, amplitude, seed, foam, rain)
      : sheet(width, height, tint, opacity, amplitude);
  object.position.set(...position);
  const effect: PoseEffect = {
    end,
    seek(time) {
      update(time * speed);
    },
  };
  effect.seek(0, end);
  return { object, effect };
}

function sheet(
  w: number,
  h: number,
  color: THREE.Color,
  opacity: number,
  a: number,
) {
  const geometry = new THREE.PlaneGeometry(w, h, 64, 48);

  const p = geometry.getAttribute("position");
  const base = p.clone();
  const object = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color,
      opacity,
      transparent: opacity < 1,
      side: THREE.DoubleSide,
      roughness: 0.85,
    }),
  );
  const tau = Math.PI * 2;
  function update(t: number) {
    for (let i = 0; i < p.count; i++) {
      const x = base.getX(i),
        u = x / w + 0.5;
      const v = base.getY(i) / h;
      const phase = tau * (1.35 * u + 0.23 * v) - 4 * t;
      p.setZ(i, a * u * (Math.sin(phase) + 0.28 * Math.sin(phase * 2 + v * 4)));
      p.setY(
        i,
        base.getY(i) + a * u * (0.22 * Math.sin(phase + 0.7) - 0.35 * u),
      );
    }
    p.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  return { object, update };
}

// One draw call for soft camera-facing puffs. The quad corners live in UV.
function smoke(
  w: number,
  h: number,
  color: THREE.Color,
  opacity: number,
  a: number,
) {
  const count = 48;
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(count * 12), 3);
  const ages = new THREE.BufferAttribute(new Float32Array(count * 4), 1);
  const uv: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const j = i * 4;
    uv.push(-1, -1, 1, -1, 1, 1, -1, 1);
    indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  geometry.setIndex(indices);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("age", ages);
  const object = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        tint: { value: color },
        alpha: { value: opacity },
        width: { value: w },
      },
      vertexShader: `attribute float age;
   uniform float width;
   varying vec2 offset;
   varying float fade;
   void main(){
    offset=uv;
    fade=smoothstep(0.,.12,age)*(1.-age);
    vec4 p=modelViewMatrix*vec4(position,1.);
    p.xy+=uv*width*(.075+.425*age);
    gl_Position=projectionMatrix*p;
   }`,
      fragmentShader: `uniform vec3 tint;
   uniform float alpha;
   varying vec2 offset;
   varying float fade;
   void main(){
     float f=max(0.,1.-dot(offset,offset));
     gl_FragColor=vec4(tint,alpha*fade*f*f*f);
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
   }`,
    }),
  );
  object.frustumCulled = false;
  function update(t: number) {
    for (let i = 0; i < count; i++) {
      const age = (i / count + t * 0.25) % 1;
      const x =
        a * age * (Math.sin(6 * age - t) + 0.45 * Math.sin(i * 2.4 + t));
      const z = a * age * Math.cos(i * 2.4 - t);
      for (let j = i * 4; j < i * 4 + 4; j++) {
        positions.setXYZ(j, x, h * age, z);
        ages.setX(j, age);
      }
    }
    positions.needsUpdate = ages.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.boundingBox?.expandByScalar(w / 2);
    geometry.computeBoundingSphere();
  }
  return { object, update };
}
