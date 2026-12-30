import { previewPose } from "./previewPose";
import {
  waveGpu,
  waveLighting,
  waveShader,
  waveSpray,
  type WaveOptions,
} from "./waveGpu";
import { wetMaskShader, mirrorBlurShader } from "./wetFloor";
import { impacts, ringShader } from "./impacts";
import { transmission, transmissionShader } from "./transmission";
import { mirrorVolumes } from "../display/volumeMirror";
import { scatterRandom } from "./scatter";
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

// Long waves deform the mesh (including its silhouette and exported pose).
// Short waves perturb the lighting and the reflection in the same direction.
const ripples = `
varying float crest;
uniform vec3 weather;
uniform float seaTime;
vec2 drops(vec2 p){
  vec2 cell=floor(p);
  float id=fract(sin(dot(cell,vec2(7.37,53.1)))*1783.);
  float age=fract(seaTime*1.34+id);
  vec2 d=fract(p)-.5+.24*(fract(id*vec2(56.7,31.9))-.5);
  float r=length(d);
  float delta=r-age*.38;
  return d/max(.01,r)*sin(89.*delta)*exp(-260.*delta*delta)*(1.-age)*(1.-smoothstep(.32,.38,r));
}
uniform float seaStrength, seaAbove;
uniform sampler2D seaMirror;
uniform vec2 seaOrigin;
varying vec4 seaProjection;
varying vec2 seaPoint;
// Gradient of compact, overlapping wavelets on a triangular lattice.
// Hash fixed cell coordinates, never time, so highlights travel continuously.
vec2 gust(vec2 p){
  vec2 cell=floor(p+(p.x+p.y)*.3660254);
  vec2 a=p-cell+(cell.x+cell.y)*.21132487;
  vec2 stepCell=a.x>a.y ? vec2(1.,0.) : vec2(0.,1.);
  vec2 b=a-stepCell+.21132487;
  vec2 c=a-.57735027;
  vec3 x=vec3(a.x,b.x,c.x), y=vec3(a.y,b.y,c.y);
  vec3 ix=mod(cell.x+vec3(0.,stepCell.x,1.),289.);
  vec3 iy=mod(cell.y+vec3(0.,stepCell.y,1.),289.);
  vec3 h=mod((34.*iy+1.)*iy,289.)+ix;
  h=mod((34.*h+1.)*h,289.);
  vec3 r=2.*fract(h/41.)-1.;
  vec3 gy=abs(r)-.5, gx=r-floor(r+.5);
  vec3 f=max(.5-x*x-y*y,0.);
  vec3 f3=f*f*f;
  vec3 df=-8.*f3*(gx*x+gy*y);
  return 130.*vec2(dot(f3*f,gx)+dot(df,x),dot(f3*f,gy)+dot(df,y));
}
vec2 slopes(vec2 p) {
  vec2 wind=vec2(.27,.963);
  vec2 eddy=gust(p*.27-wind*seaTime*.18);
  vec2 q=p+.075*eddy;
  float footprint=max(length(dFdx(p)),length(dFdy(p)));
  vec2 s=vec2(0.);
  float k=1.32;
  mat2 axes=mat2(wind.y,wind.x,-wind.x,wind.y);
  for(int i=0;i<6;i++){
    vec2 local=axes*q;
    vec2 uv=local*vec2(.67,1.)*k-vec2(.12,1.)*sqrt(k*1.56)*seaTime;
    float resolved=1.-smoothstep(.12,.62,k*footprint);
    s+=resolved*(gust(uv)*vec2(.67,1.))*axes;
    axes=mat2(.858,.514,-.514,.858)*axes;
    k*=1.94;
  }
  return s*seaStrength*(.69+.15*eddy.x);
}
`;

export const waterLayers = new WeakMap<
  THREE.Object3D,
  (layers: {
    reflection: boolean;
    refraction: boolean;
    waves: boolean;
    foam: boolean;
    caustics: boolean;
  }) => void
>();
const waters = new WeakSet<THREE.Object3D>();
export type Swell = (x: number, z: number, time: number) => number | undefined;
export const swellAt = new WeakMap<THREE.Object3D, Swell>();
export function sea(
  w: number,
  h: number,
  color: THREE.Color,
  opacity: number,
  a: number,
  seed: number,
  foam = 0,
  rain = 0,
  optics?: {
    reflection: number;
    reflectionBlur: number;
    wetness: number;
    puddleScale: number;
    refraction: number;
    underwater?: number;
    ior: number;
    depth: number;
    absorption: [number, number, number];
    roughness: number;
    drops: number;
    radius: number;
    lifetime: number;
    impact: number;
  },
  options?: WaveOptions,
  speed = 1,
  breakers?: readonly [number, number, number],
) {
  const field = options ? waveGpu(w, h, options) : undefined;
  const spray = options?.spray ? waveSpray(options, seed) : undefined;
  const rings = optics?.drops
    ? impacts(w, h, seed, optics.drops, optics.lifetime)
    : undefined;
  const wetness = optics?.wetness ?? 1;
  const masked = wetness < 1;
  const through =
    wetness && optics?.refraction
      ? transmission(
          optics.refraction,
          optics.ior,
          optics.depth,
          optics.absorption,
          optics.underwater,
        )
      : undefined;
  const reflectance = wetness ? (optics?.reflection ?? 0.021) : 0;
  const reverseMirror = optics?.underwater === 2;
  const blur = reflectance || reverseMirror ? (optics?.reflectionBlur ?? 0) : 0;
  const random = scatterRandom(seed);
  const origin = new THREE.Vector2(random() * 32, random() * 32);
  const segments = (length: number) =>
    Math.max(32, Math.min(144, Math.ceil(length * 8)));
  const geometry = new THREE.PlaneGeometry(
    w,
    h,
    optics && !a && !field ? 1 : segments(w),
    optics && !a && !field ? 1 : segments(h),
  ).rotateX(-Math.PI / 2);
  const p = geometry.getAttribute("position"),
    base = p.clone();
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: optics?.roughness ?? 0.22,
    opacity,
    transparent: opacity < 1,
    side: THREE.DoubleSide,
  });
  const object = new THREE.Mesh(geometry, material);
  object.userData.skipProbe = true;
  waters.add(object);
  if (spray) object.add(spray.object);
  if (field) object.frustumCulled = false;
  if (rings) object.add(rings.streaks);
  material.customProgramCacheKey = () =>
    [
      "sheet-v2",
      !!optics,
      !!field,
      !!reflectance,
      reverseMirror,
      !!through,
      !!rings,
      masked,
      !!blur,
    ].join(":");
  const clock = { value: 0 },
    above = { value: 1 };
  const localEye = new THREE.Vector3();
  // Three's planar reflector uses local XY with a +Z normal. Keep the actual
  // mesh in XZ so exports, bounds and transforms use the same coordinates.
  const mirror =
    !reflectance && !reverseMirror
      ? undefined
      : new Reflector(geometry, {
          textureWidth: 512,
          textureHeight: 512,
          multisample: 0,
        });
  const mip = { value: 0 };
  if (mirror && blur) {
    const texture = mirror.getRenderTarget().texture;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  const plane = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  const underside = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  const flipPlane = new THREE.Matrix4().makeScale(1, -1, 1);
  const uniforms = (mirror?.material as THREE.ShaderMaterial | undefined)
    ?.uniforms;
  material.addEventListener("dispose", () => {
    field?.dispose();
    mirror?.dispose();
    through?.dispose();
    rings?.texture.dispose();
  });
  const reflection = { value: mirror?.getRenderTarget().texture ?? null };
  const weather = { value: new THREE.Vector3(foam, rain, a) };
  const waveVisible = { value: 1 },
    mirrorVisible = { value: 1 };
  waterLayers.set(object, (layers) => {
    mirrorVisible.value = Number(layers.reflection);
    if (through && optics)
      through.uniforms.sheetOptics.value.x = layers.refraction
        ? optics.refraction
        : 0;
    weather.value.x = layers.foam ? foam : 0;
    waveVisible.value = Number(layers.waves);
    if (rings) rings.streaks.visible = layers.waves;
    if (spray) spray.object.visible = layers.waves;
    if (field && options)
      field.uniforms.waveEffects.value.set(
        layers.caustics ? options.caustics : 0,
        layers.foam ? options.foam : 0,
      );
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      weather,
      mirrorVisible,
      waveVisible,
      ...field?.uniforms,
      seaTime: clock,
      seaOrigin: { value: origin },
      seaAbove: above,
      seaStrength: { value: Math.min(0.038, a * 0.28) },
      seaMirror: reflection,
      ...(masked && optics
        ? {
            sheetWetness: {
              value: new THREE.Vector2(wetness, optics.puddleScale),
            },
          }
        : {}),
      ...(blur ? { sheetBlur: { value: blur }, sheetMip: mip } : {}),
      seaMatrix: uniforms?.textureMatrix ?? { value: new THREE.Matrix4() },
      reflectance: { value: reflectance },
      ...through?.uniforms,
      ...(rings && optics
        ? {
            impactGrid: { value: rings.grid },
            impactDims: { value: rings.dims },
            impactParams: {
              value: new THREE.Vector2(optics.radius, optics.impact),
            },
            impactData: { value: rings.texture },
          }
        : {}),
    });
    const frame = optics ? "varying vec3 sheetX, sheetZ;" : "";
    shader.vertexShader =
      `${frame}${field ? waveShader : ""}
uniform mat4 seaMatrix;
   varying float crest;
   varying vec4 seaProjection;
   varying vec2 seaPoint;
   ` +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
    ${optics ? "sheetX=normalize(modelViewMatrix[0].xyz); sheetZ=normalize(modelViewMatrix[2].xyz);" : ""}
    ${field ? "transformed.y+=waveHeight(position.xz/waveExtent+.5);" : ""}
    crest=position.y;
    seaPoint=position.xz;
    seaProjection=seaMatrix*vec4(position.x,-position.z,0.,1.);`,
      );
    shader.fragmentShader =
      frame +
      "uniform float reflectance, mirrorVisible;" +
      ripples +
      (field ? waveShader + waveLighting : "uniform float waveVisible;") +
      (rings ? ringShader : "") +
      (through ? transmissionShader : "") +
      (masked ? wetMaskShader : "") +
      (blur ? mirrorBlurShader : "") +
      "\n" + // Three starts its standard shader with a preprocessor directive.
      shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          ${masked ? "float wet=sheetWetness.x>0.?wetPatch(seaPoint):0.; roughnessFactor=mix(max(.82,roughnessFactor),roughnessFactor,wet);" : "const float wet=1.;"}`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
     vec2 slope=seaStrength>0.?slopes(seaPoint+seaOrigin):vec2(0.);
     ${rings ? "slope+=impactSlope(seaPoint);" : ""}
     vec2 st=seaPoint+seaOrigin;
     float resolve=1.-smoothstep(.006,.035,length(fwidth(st)));
     if(weather.y>0.) slope+=.17*weather.y*resolve*(drops(st*2.1)+drops(st*3.2+.6));
     ${field ? "vec2 waveSlope=waveGradient(seaPoint); slope+=waveSlope;" : ""}
     slope*=wet*waveVisible;
     normal=normalize(normal-(${optics ? "sheetX*slope.x+sheetZ*slope.y" : "mat3(viewMatrix)*vec3(slope.x,0.,slope.y)"}));
     vec3 seaN=inverseTransformDirection(normal,viewMatrix);
   `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
     vec3 eye=normalize(vViewPosition);
     float grazing=1.-clamp(dot(normal,eye),0.,1.);
     float fresnel=mirrorVisible*wet*seaAbove*(reflectance+(1.-reflectance)*pow(grazing,5.));
     vec2 uv=seaProjection.xy/seaProjection.w;
     vec3 tilt=${optics ? "sheetX*dot(normal,sheetX)+sheetZ*dot(normal,sheetZ)" : "mat3(viewMatrix)*vec3(seaN.x,0.,seaN.z)"};
     uv+=vec2(-tilt.x*.42,tilt.z*1.45);
     vec3 reflected=${blur ? "softMirror(uv)" : mirror ? "texture2D(seaMirror,clamp(uv,.001,.999)).rgb" : "vec3(0.)"};
     vec3 diffuseSheet=totalDiffuse;
     ${through ? "if(seaAbove>0. || sheetUnderwater>0.) diffuseSheet=mix(totalDiffuse,transmittedColor(eye,normal,totalDiffuse,diffuse,vViewPosition,reflected),wet*sheetOptics.x);" : ""}
     ${field && !through ? "if(waveEffects.x>0.) diffuseSheet+=wet*waveEffects.x*waveWeb(st,waveSlope)*(.07+totalDiffuse);" : ""}
     outgoingLight=${reflectance ? "mix(diffuseSheet,reflected,fresnel)" : "diffuseSheet"}+totalSpecular;
     if(weather.x>0.){
       vec2 q=st-vec2(.14,.38)*seaTime;
       float froth=crest/max(.0001,weather.z)+.065*gust(q*4.).x+.04*resolve*gust(q*19.).x;
       outgoingLight=mix(outgoingLight,vec3(.81,.91,.97)*(.07+dot(totalDiffuse+reflected,vec3(.38))),wet*weather.x*smoothstep(.24,.51,froth));
     }
     ${field ? "outgoingLight=mix(outgoingLight,waveColor(outgoingLight,st,waveSlope,waveHeight(seaPoint/waveExtent+.5)),wet);" : ""}
     #include <opaque_fragment>`,
        );
  };
  object.onBeforeRender = (renderer, scene, camera, geom, mat, group) => {
    field?.render(renderer, clock.value);
    localEye.setFromMatrixPosition(camera.matrixWorld);
    above.value = object.worldToLocal(localEye).y > 0 ? 1 : 0;
    if (
      (!above.value && !(through && optics?.underwater)) ||
      (!mirror && !through)
    )
      return;
    // Use a renderable target on mobile GPUs without float colour attachments.
    const floatColor =
      renderer.extensions.has("EXT_color_buffer_float") ||
      renderer.extensions.has("EXT_color_buffer_half_float");
    if (mirror && !floatColor)
      mirror.getRenderTarget().texture.type = THREE.UnsignedByteType;
    const hidden: THREE.Object3D[] = [];
    scene.traverseVisible((node) => {
      if (waters.has(node)) hidden.push(node);
    });
    // Suppress every water sheet in the mirror pass to avoid nested reflections.
    for (const node of hidden) node.visible = false;
    const target = renderer.getRenderTarget(),
      xr = renderer.xr.enabled,
      shadows = renderer.shadowMap.autoUpdate;
    try {
      if (through) {
        through.capture(
          renderer,
          scene,
          camera,
          floatColor,
          object.matrixWorld,
          !above.value,
        );
        renderer.setRenderTarget(target);
      }
      if (!mirror || !(above.value ? reflectance : reverseMirror)) return;
      mirror.matrixWorld.multiplyMatrices(
        object.matrixWorld,
        above.value ? plane : underside,
      );
      const volumes = mirrorVolumes.get(scene);
      const reflected = mirror.getRenderTarget();
      if (volumes && !reflected.depthTexture) {
        reflected.dispose();
        reflected.depthTexture = new THREE.DepthTexture(
          reflected.width,
          reflected.height,
        );
      }
      mirror.onBeforeRender(renderer, scene, camera, geom, mat, group);
      // Reflector maps coordinates on its own XY plane. Flipping its
      // normal also reversed Y, but the sheet still passes (x,-z).
      if (!above.value) uniforms?.textureMatrix?.value.multiply(flipPlane);
      reflection.value = volumes
        ? volumes(mirror.getReflectionCamera(camera), reflected)
        : reflected.texture;
      mip.value = reflection.value === reflected.texture ? 1 : 0;
    } finally {
      for (const node of hidden) node.visible = true;
      renderer.xr.enabled = xr;
      renderer.shadowMap.autoUpdate = shadows;
      renderer.setRenderTarget(target);
    }
  };
  const scale = Math.max(1, w / 32, h / 32);
  // Split each swell into nearby directions and frequencies. Their differing
  // phase speeds produce moving groups of crests instead of parallel ridges.
  const bands = [
    [0.27, 0.46, 4.6],
    [1.17, 0.24, 2.63],
    [-0.61, 0.16, 1.51],
    [0.08, 0.09, 1.03],
    [2.42, 0.05, 0.67],
  ] as const;
  const columns = geometry.parameters.widthSegments + 1;
  const rows = geometry.parameters.heightSegments + 1;
  // Separate x and z phases to keep trig work linear in the grid dimensions.
  const roll = breakers?.[2] ?? 0;
  function component(
    dx: number,
    dz: number,
    k: number,
    phase: number,
    omega: number,
    amp: number,
    drift: number,
  ) {
    const xPhase = (i: number) => base.getX(i) * k * dx + phase;

    return {
      dx,
      dz,
      k,
      phase,
      omega,
      amp,
      drift,
      cosX: Float32Array.from({ length: columns }, (_, i) =>
        Math.cos(xPhase(i)),
      ),
      sinX: Float32Array.from({ length: columns }, (_, i) =>
        Math.sin(xPhase(i)),
      ),
      zPhase: Float32Array.from(
        { length: rows },
        (_, i) => base.getZ(i * columns) * k * dz,
      ),
      cosZ: 0,
      sinZ: 0,
    };
  }
  const waves = bands.flatMap(([heading, weight, length], band) => {
    const weights = [-1, 0, 1].map(() => 0.4 + random());
    const sum = weights.reduce((x, y) => x + y, 0);
    return weights.map((strength, j) => {
      const side = j - 1;
      const angle = heading + (side + random() - 0.5) * (0.21 + 0.053 * band);
      const k =
        (2 * Math.PI) /
        (length *
          scale *
          (1 + (side + random() - 0.5) * (0.136 + 0.013 * band)));
      const dx = Math.sin(angle),
        dz = Math.cos(angle);
      const phase = random() * 2 * Math.PI;
      const part = ((weight * strength) / sum) * (1 - roll);
      return component(
        dx,
        dz,
        k,
        phase,
        Math.sqrt(9.81 * k),
        a * part,
        Math.min(a * 0.46, 0.65 / k) * part,
      );
    });
  });
  if (breakers && roll) {
    // Phase-locked second harmonic sharpens the leading face. The total
    // horizontal displacement gradient stays below 1, keeping height single-valued.
    const [length, heading] = breakers;
    const dx = Math.sin(heading * Math.PI),
      dz = Math.cos(heading * Math.PI);
    const grid = Math.max(
      (w * Math.abs(dx)) / (columns - 1),
      (h * Math.abs(dz)) / (rows - 1),
    );
    if (length < 8 * grid)
      throw Error(
        "breakers wavelength too short for this grid, use at least " +
          Math.ceil(8 * grid * 100) / 100,
      );
    const k = (2 * Math.PI) / length,
      phase = random() * 2 * Math.PI,
      omega = Math.sqrt(9.81 * k);
    waves.push(
      component(
        dx,
        dz,
        k,
        phase,
        omega,
        0.82 * a * roll,
        Math.min(a * 0.95, 0.72 / k) * roll,
      ),
    );
    waves.push(
      component(
        dx,
        dz,
        2 * k,
        2 * phase - Math.PI * 0.65,
        2 * omega,
        0.18 * a * roll,
        0,
      ),
    );
  }
  // Offline probes use the same analytic waves as the mesh. Invert the
  // horizontal drift before evaluating height at a fixed world-space point.
  if (!field && !masked && wetness)
    swellAt.set(object, (x, z, time) => {
      let u = x,
        v = z,
        y = 0;
      for (let step = 0; step < (roll ? 48 : 5); step++) {
        let dx = 0,
          dz = 0;
        y = 0;
        for (const wave of waves) {
          const angle =
            (u * wave.dx + v * wave.dz) * wave.k +
            wave.phase -
            wave.omega * time * speed;
          const shift = wave.drift * Math.cos(angle);
          dx += wave.dx * shift;
          dz += wave.dz * shift;
          y += wave.amp * Math.sin(angle);
        }
        if (Math.abs(u + dx - x) + Math.abs(v + dz - z) < 1e-6) break;
        u = x - dx;
        v = z - dz;
      }
      return Math.abs(u) <= w / 2 && Math.abs(v) <= h / 2 ? y : undefined;
    });
  const copyPose = previewPose(geometry, "water");
  function update(time: number) {
    clock.value = time;
    rings?.update(time);
    spray?.update(time);
    if (optics && !a) return;
    if (copyPose(time)) return;
    for (let row = 0; row < rows; row++) {
      const offset = row * columns;
      for (const wave of waves) {
        const theta = Number(wave.zPhase[row]) - wave.omega * time;
        wave.sinZ = Math.sin(theta);
        wave.cosZ = Math.cos(theta);
      }
      for (let col = 0; col < columns; col++) {
        const i = offset + col;
        let u = base.getX(i),
          y = 0,
          v = base.getZ(i);
        for (const wave of waves) {
          const c = Number(wave.cosX[col]),
            s = Number(wave.sinX[col]);
          const shift = wave.drift * (c * wave.cosZ - s * wave.sinZ);
          u += wave.dx * shift;
          v += wave.dz * shift;
          y += wave.amp * (s * wave.cosZ + c * wave.sinZ);
        }
        p.setXYZ(i, u, y, v);
      }
    }
    p.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  return { object, update };
}
