import { clothBurn, clothSeam } from "./clothSeam";
import { contactField, type ContactJob } from "./contactField";
import { turf } from "./turf";
import { vegetation } from "./vegetation";
import { sea } from "./sea";
import * as THREE from "three";
import { orientationQuaternion, type PoseEffect } from "./pose";
import { snowfield, snowCap } from "./snowfield";
import { cottage } from "./cottage";
import { snowpine, ridge } from "./winterNature";
import type { SceneField, Expression } from "./types";

/** The winter blocks: each is built by a module of its own from its fields. */
export type WinterKind = "snowfield" | "cottage" | "snowpine" | "ridge";
export type NatureKind =
  | import("./sky").SkyKind
  | "water"
  | "surface"
  | "cloth"
  | "smoke"
  | "tree"
  | "grass"
  | WinterKind;
type Built = { object: THREE.Group; effect: PoseEffect | undefined };
type Read = (name: string, value: Expression, most: number) => number[];
type Triple = [number, number, number];

// Scalar surface controls, as [default, minimum, maximum].
const surfaceControls = {
  reflection: [0, 0, 1],
  reflectionblur: [0, 0, 1],
  wetness: [1, 0, 1],
  puddlescale: [1, 0.001, 10000],
  refraction: [0, 0, 1],
  underwater: [0, 0, 2],
  ior: [1.333, 1, 2.5],
  depth: [10, 0, 10000],
  roughness: [0.22, 0, 1],
  drops: [0, 0, 100],
  radius: [0.22, 0.01, 10],
  lifetime: [1.2, 0.1, 10],
  impact: [0.5, 0, 1],
} as const;

// Closed-form waves and plumes keep scrubbing independent of the playback rate.
export function nature(
  kind: Exclude<NatureKind, import("./sky").SkyKind>,
  fields: SceneField[],
  read: Read,
  jobs: ContactJob[] = [],
): { object: THREE.Object3D; effect: PoseEffect | undefined } {
  const simulation =
    (kind === "surface" || kind === "snowfield") &&
    fields.some((f) => f.name === "simulation")
      ? contactField(fields, read, jobs)
      : undefined;
  if (simulation) {
    fields = simulation.kept;
    const field = simulation.field;
    if (field.ground) {
      const { object, effect } = snowfield(fields, read, field.ground);
      const [width, depth] = object.userData.snow.size as [number, number];
      jobs.push({ ...field, object, width, depth });
      return {
        object,
        effect: {
          end: field.duration,
          seek(time, duration) {
            effect?.seek(Math.min(time, field.duration), duration);
          },
        },
      };
    }
    if (kind === "snowfield")
      throw Error("snowfield supports only simulation tracks");
  }
  if (kind === "snowfield") return snowfield(fields, read) satisfies Built;
  if (kind === "cottage") return cottage(fields, read, snowCap) satisfies Built;
  if (kind === "snowpine") return snowpine(fields, read) satisfies Built;
  if (kind === "ridge") return ridge(fields, read) satisfies Built;
  if (kind === "grass" && fields.some((f) => f.name === "type"))
    return turf(fields, read);
  if (kind === "tree" || kind === "grass")
    return vegetation(kind, fields, read);
  const plume = kind === "smoke",
    optical = kind === "surface",
    water = kind === "water" || optical;
  const values = new Map<string, number[]>();
  for (const { name, value } of fields) {
    const count =
      name === "position" ||
      name === "color" ||
      (kind === "cloth" && name === "tear") ||
      (water && name === "breakers") ||
      (optical && (name === "orientation" || name === "absorption"))
        ? 3
        : name === "size"
          ? 2
          : (kind === "cloth" && (name === "seed" || name === "burn")) ||
              (water && ["seed", "rain", "foam"].includes(name)) ||
              (optical && Object.hasOwn(surfaceControls, name)) ||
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
      : optical
        ? [0.5, 0.5, 0.5]
        : water
          ? [0.035, 0.29, 0.46]
          : [0.85, 0.12, 0.06])) as Triple;
  const [width, height] = (values.get("size") ??
    (water ? [6, 6] : [2, 1.5])) as [number, number];
  const end = simulation?.field.duration ?? scalar("duration", 8),
    speed = scalar("speed", 1),
    opacity = scalar("opacity", plume ? 0.24 : 1);
  const seed = scalar("seed", 37);
  if (!Number.isInteger(seed)) throw Error(kind + " seed must be an integer");
  const foam = scalar("foam", 0),
    rain = scalar("rain", 0);
  if (Math.min(foam, rain) < 0 || Math.max(foam, rain) > 1)
    throw Error(kind + " foam and rain range from 0 to 1");
  const breakers = values.get("breakers") as Triple | undefined;
  if (
    breakers &&
    (!(breakers[0] >= 0.01) || !(breakers[2] >= 0 && breakers[2] <= 1))
  )
    throw Error(
      kind +
        " breakers needs wavelength >= .01, heading in half-turns and strength 0..1",
    );
  const amplitude = scalar("amplitude", plume ? 0.3 : optical ? 0 : 0.08);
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
  const control = (key: keyof typeof surfaceControls) => {
    const [fallback, min, max] = surfaceControls[key];
    const value = scalar(key, fallback);
    if (value < min || value > max)
      throw Error(`surface ${key} ranges from ${min} to ${max}`);
    return value;
  };
  const optics = optical
    ? {
        reflection: control("reflection"),
        reflectionBlur: control("reflectionblur"),
        wetness: control("wetness"),
        puddleScale: control("puddlescale"),
        refraction: control("refraction"),
        underwater: control("underwater"),
        ior: control("ior"),
        absorption: (values.get("absorption") ?? [0, 0, 0]) as Triple,
        depth: control("depth"),
        roughness: control("roughness"),
        drops: control("drops"),
        radius: control("radius"),
        lifetime: control("lifetime"),
        impact: control("impact"),
      }
    : undefined;
  if (optics) {
    if (
      !Number.isInteger(optics.underwater) ||
      (optics.underwater && (!optics.refraction || !optics.wetness))
    )
      throw Error(
        "surface underwater needs 0, 1 or 2, with positive refraction and wetness when enabled",
      );
    if (optics.absorption.some((n) => n < 0 || n > 100))
      throw Error("surface absorption ranges from 0 to 100");
    if (optics.depth <= 0) throw Error("surface depth must be positive");
    if (optics.drops * optics.radius ** 2 * optics.lifetime > 1)
      throw Error("surface drops × radius² × lifetime must be at most 1");
  }
  const tear = values.get("tear") as Triple | undefined;
  if (
    tear &&
    !(
      tear[0] >= 0 &&
      tear[0] < tear[1] &&
      tear[1] <= end &&
      tear[2] > 0 &&
      tear[2] <= 1
    )
  )
    throw Error(
      "cloth tear needs 0 <= start < finish <= duration and a depth fraction in (0, 1]",
    );
  const burn = scalar("burn", 0);
  if (values.has("burn") && (!tear || !(burn > 0 && burn <= 0.5)))
    throw Error("cloth burn requires tear and a width fraction in (0, 0.5]");
  const tint = new THREE.Color(...color);
  const { object, update } = plume
    ? smoke(width, height, tint, opacity, amplitude)
    : water
      ? sea(
          width,
          height,
          tint,
          opacity,
          amplitude,
          seed,
          foam,
          rain,
          optics,
          simulation?.field.waves,
          speed,
          breakers,
        )
      : sheet(width, height, tint, opacity, amplitude, tear, seed, burn);
  if (simulation)
    jobs.push({ ...simulation.field, object, width, depth: height });
  object.position.set(...position);
  if (optics) {
    const angles = values.get("orientation") as Triple | undefined;
    if (angles) orientationQuaternion(...angles, object.quaternion);
    if (
      !simulation &&
      !values.has("duration") &&
      (!speed || (!amplitude && !rain && !optics.drops))
    ) {
      update(0);
      return { object, effect: undefined };
    }
  }
  const effect: PoseEffect = {
    end,
    seek(time) {
      update(simulation ? Math.min(time, end) : time * speed, time);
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
  tear: Triple | undefined,
  seed: number,
  burn: number,
) {
  const geometry = new THREE.PlaneGeometry(w, h, 64, 48);
  const seam = tear ? clothSeam(geometry, seed) : undefined;
  const char =
    tear && burn ? clothBurn(geometry, burn, tear[2], seed, color) : undefined;

  const p = geometry.getAttribute("position");
  const base = p.clone();
  const object = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color: char ? 0xffffff : color,
      vertexColors: !!char,
      opacity,
      transparent: opacity < 1,
      side: THREE.DoubleSide,
      roughness: 0.85,
    }),
  );
  const tau = Math.PI * 2;
  function update(t: number, seconds = t) {
    const progress = tear
      ? THREE.MathUtils.smoothstep(seconds, tear[0], tear[1])
      : 0;
    char?.(progress);
    const front = tear ? 1 - tear[2] * progress : 1;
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
      if (seam) {
        const loosen = Math.max(
          0,
          (i % (geometry.parameters.widthSegments + 1)) /
            geometry.parameters.widthSegments -
            front,
        );
        const side = seam.side(i);
        const flap = phase * 1.6 + side * 1.3;
        p.setY(
          i,
          p.getY(i) + side * h * loosen * (0.18 + 0.06 * Math.sin(flap)),
        );
        p.setZ(i, p.getZ(i) + loosen * a * 0.86 * Math.cos(flap));
      }
    }
    p.needsUpdate = true;
    geometry.computeVertexNormals();
    seam?.smooth(front);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  return { object, update };
}

const smokeMaterials = new WeakSet<THREE.Material>();
export function isSmokeMaterial(material: THREE.Material) {
  return smokeMaterials.has(material);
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
  smokeMaterials.add(object.material);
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
