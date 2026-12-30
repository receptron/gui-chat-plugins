import { createPlumeTexture, plumeFields, type Plume } from "./plumeReplay";
import { volumeClock, sameVolumeWindows } from "./volumeTime";
import * as T from "three";
import type { VolumeSpec } from "../shapescript/types";
import { createVolumeCache } from "./volumeCache";
import { batchSize, visibleVolumes, volumeTiles } from "./volumeTiles";
import {
  screenVertex,
  traceShader,
  compositeShader,
  isCloud,
} from "./volumeShaders";

const quality = {
  low: [0.25, 32, 32],
  medium: [0.5, 64, 48],
  high: [0.75, 96, 72],
  cinematic: [1, 192, 96],
} as const;

function program(fragmentShader: string, uniforms: Record<string, T.IUniform>) {
  return new T.ShaderMaterial({
    vertexShader: screenVertex,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}
function buffer() {
  return new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthBuffer: false,
  });
}

// The same two sources illuminate the primary and reflected views.
// Updating once per shutter pose also keeps seeking independent of playback.
export function pointSamples() {
  const positions = new Float32Array(8),
    powers = new Float32Array(8);
  const at = new T.Vector3();
  const count = { value: 0 };
  return {
    uniforms: {
      localPosition: { value: positions },
      localPower: { value: powers },
      localCount: count,
    },
    update(scene: T.Scene, camera: T.Camera) {
      count.value = 0;
      scene.traverseVisible((node) => {
        if (
          count.value >= 2 ||
          !(node instanceof T.PointLight) ||
          !node.layers.test(camera.layers) ||
          node.intensity <= 0
        )
          return;
        const i = count.value++ * 4;
        node.getWorldPosition(at).toArray(positions, i);
        positions[i + 3] = node.distance;
        node.color.clone().multiplyScalar(node.intensity).toArray(powers, i);
        powers[i + 3] = node.decay;
      });
    },
  };
}

export function createVolumeRenderer(
  renderer: T.WebGLRenderer,
  volumes: readonly VolumeSpec[],
) {
  if (!volumes.length) throw Error("Expected a volume");
  const points = volumes.some((v) => v.localLights)
    ? pointSamples()
    : undefined;
  const units = renderer.capabilities.maxTextures;
  const limit = batchSize(units);
  let compact = false;
  const sun = volumes[0]?.sun;
  const grid = new T.Vector2();
  const invProjection = new T.Matrix4(),
    eyeWorld = new T.Matrix4();
  const depthMap = { value: null as T.DepthTexture | null };
  const cameraUniforms = {
    invProjection: { value: invProjection },
    eyeWorld: { value: eyeWorld },
    depthMap,
  };
  const budget = { value: 32 },
    jitter = { value: 0 };
  const currentClip = new T.Matrix4(),
    previousClip = new T.Matrix4();
  const feedback = { value: 0 };
  const past = { value: null as T.Texture | null };
  const entryPlane = new T.Vector4(0, 0, 0, 0);
  const uniforms: Record<string, T.IUniform> = {
    entryPlane: { value: entryPlane },
    feedback,
    past,
    currentClip: { value: currentClip },
    previousClip: { value: previousClip },
    ...cameraUniforms,
    ...points?.uniforms,
    sunDir: { value: sun },
    budget,
    jitter,
  };

  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial());
  quad.frustumCulled = false;
  const eye = new T.Camera();
  const draw = (
    shader: T.ShaderMaterial,
    to: T.WebGLRenderTarget,
    slice = 0,
  ) => {
    quad.material = shader;
    renderer.setRenderTarget(to, slice);
    renderer.render(quad, eye);
  };
  const resources: { dispose(): void }[] = [quad.material, quad.geometry];
  const reflected = buffer(),
    mirror = buffer(),
    transmitted = buffer(),
    output = buffer();
  let atmosphere = buffer(),
    history = buffer();
  let lastTiled = false,
    lastTime: number | undefined,
    liveScale = 1,
    slow = 0;
  const air = { value: atmosphere.texture };
  const sceneColor = { value: null as T.Texture | null };
  const combine = program(compositeShader, {
    ...cameraUniforms,
    grid: { value: grid },
    atmosphere: air,
    sceneColor,
  });
  resources.push(
    atmosphere,
    history,
    reflected,
    mirror,
    transmitted,
    output,
    combine,
  );
  const plumes = new Map<Plume, ReturnType<typeof createPlumeTexture>>();
  const cache = createVolumeCache(renderer, draw);
  const shaders = new Map<string, T.ShaderMaterial>();
  const volumePass = { value: 0 };
  function prepare(
    v: VolumeSpec,
    i: number,
    time: number,
    u: Record<string, T.IUniform>,
  ) {
    const put = (key: string, value: unknown) => (u[key + i] = { value });
    const scale = v.density * 24;
    put("centre", v.position);
    put("extent", v.size);
    put("tint", v.color);
    put("speed", v.wind);
    put("motion", [v.shear, v.lift, v.swirl]);
    put("controls", v.params);
    put("seed", v.seed);
    if (v.advection) put("advection", v.advection);
    put("scatter", v.scattering);
    if (v.localLights) put("localGain", v.localLights);
    put("g", v.anisotropy);
    put("detail", [v.noiseScale, v.falloff, v.seed * 0.193]);
    put("sigma", isCloud(v) && !v.glsl ? scale / v.size[1] : v.density);
    put("clock", volumeClock(v, time));
    const baked = plumeFields.get(v);
    if (baked) {
      let plume = plumes.get(baked);
      if (!plume) {
        plume = createPlumeTexture(baked);
        plumes.set(baked, plume);
        resources.push(plume.texture);
      }
      plume.seek(volumeClock(v, time));
      put("plume", plume.texture);
    }
    if (!isCloud(v)) return;
    const maps = cache.get(v);
    u.flowNoise = { value: maps.flowNoise };
    put("field", maps.field);
    put("lightMap", maps.lightMap);
    put(
      "turbulence",
      v.erosion *
        (v.type === "lenticular" ? 0.15 : v.type === "cirrus" ? 0.4 : 1),
    );
  }
  // Volume output is premultiplied radiance and *transmission*. Accumulate
  // far to near: L = Lnear + Tnear * Lfar, T = Tnear * Tfar.
  function batch(
    list: VolumeSpec[],
    time: number,
    pass: number,
    work: T.WebGLRenderTarget,
  ) {
    const key = JSON.stringify([
      compact,
      list.map((v) => [
        isCloud(v) ? "cloud" : v.type,
        v.glsl,
        !!v.localLights,
        !!v.advection,
        plumeFields.has(v),
      ]),
    ]);
    let shader = shaders.get(key);
    if (!shader) {
      shader = program(traceShader(list, compact), { ...uniforms, volumePass });
      shader.blending = T.CustomBlending;
      shader.blendSrc = T.OneFactor;
      shader.blendDst = T.SrcAlphaFactor;
      shader.blendSrcAlpha = T.ZeroFactor;
      shader.blendDstAlpha = T.SrcAlphaFactor;
      shader.transparent = true;
      shader.forceSinglePass = true;
    }
    shaders.delete(key);
    shaders.set(key, shader);
    if (shaders.size > 64) {
      const oldest = shaders.keys().next().value ?? key;
      shaders.get(oldest)?.dispose();
      shaders.delete(oldest);
    }
    volumePass.value = pass;
    list.forEach((v, i) => prepare(v, i, time, shader.uniforms));
    shader.uniformsNeedUpdate = true;
    draw(shader, work);
  }
  const dispose = () => {
    cache.dispose();
    for (const shader of shaders.values()) shader.dispose();
    shaders.clear();
    for (const res of resources) res.dispose();
  };
  const invalidate = () => {
    cache.dispose();
    lastTime = undefined;
  };
  renderer.domElement.addEventListener("webglcontextrestored", invalidate);

  return {
    updateLights: points?.update,
    render(
      input: T.WebGLRenderTarget,
      camera: T.Camera,
      time: number,
      reflection: boolean,
      previousTime?: number,
      plane?: T.Plane,
    ) {
      currentClip.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      const visible = visibleVolumes(volumes, camera, currentClip, time);
      if (!visible.length) {
        if (!reflection) lastTime = undefined;
        return input;
      }
      const settings = visible
        .map(({ spec }) => quality[spec.quality])
        .reduce((a, b) => (a[1] > b[1] ? a : b));
      const clouds = visible.map((e) => e.spec).filter(isCloud);
      compact =
        clouds.reduce(
          (n, v) => n + (v.glsl ? 1 : 2),
          3 + visible.filter(({ spec }) => plumeFields.has(spec)).length,
        ) > units;
      cache.begin(clouds, time, compact);
      clouds.forEach((v) => cache.get(v));
      const tiled = visible.length > limit;
      const width = input.width,
        height = input.height;
      // Explicit seeks and offline frames always use authored quality.
      const consecutive =
        !reflection &&
        previousTime !== undefined &&
        previousTime === lastTime &&
        time > previousTime &&
        time - previousTime < 0.2 &&
        sameVolumeWindows(volumes, previousTime, time);
      if (!reflection) {
        if (!consecutive) {
          slow = 0;
          liveScale = 1;
        } else {
          const dt = time - previousTime;
          slow =
            dt > 0.05
              ? Math.max(0, slow) + 1
              : dt < 0.024
                ? Math.min(0, slow) - 1
                : 0;
          if (slow >= 8 || slow <= -45) {
            liveScale = T.MathUtils.clamp(
              liveScale + (slow > 0 ? -0.125 : 0.125),
              0.5,
              1,
            );
            slow = 0;
          }
        }
      }
      const scale = reflection
        ? Math.min(0.5, settings[0])
        : Math.max(0.25, settings[0] * liveScale);
      grid.set(Math.ceil(width * scale), Math.ceil(height * scale));
      const work = reflection ? reflected : atmosphere;
      work.setSize(grid.x, grid.y);
      air.value = work.texture;
      feedback.value =
        !points &&
        !lastTiled &&
        !tiled &&
        consecutive &&
        history.width === grid.x &&
        history.height === grid.y
          ? 0.68
          : 0;
      past.value = feedback.value ? history.texture : null;
      // Both samples are used by a single sheet draw. Keep their textures distinct.
      const target = plane ? transmitted : reflection ? mirror : output;
      if (plane)
        entryPlane.set(
          plane.normal.x,
          plane.normal.y,
          plane.normal.z,
          plane.constant,
        );
      else entryPlane.set(0, 0, 0, 0);
      target.setSize(width, height);
      invProjection.copy(camera.projectionMatrix).invert();
      eyeWorld.copy(camera.matrixWorld);
      depthMap.value = input.depthTexture;
      sceneColor.value = input.texture;
      budget.value = reflection ? Math.min(48, settings[1]) : settings[1];
      jitter.value = feedback.value ? (time * 37.89) % 1 : 0;
      const auto = renderer.autoClear,
        alpha = renderer.getClearAlpha(),
        color = renderer.getClearColor(new T.Color());
      try {
        renderer.autoClear = false;
        renderer.setRenderTarget(work);
        renderer.setClearColor(0, 1);
        renderer.clear(true, false, false);
        if (!tiled)
          batch(
            visible.map((e) => e.spec),
            time,
            0,
            work,
          );
        else {
          // Shadows affect the opaque background, never another batch of mist.
          for (let i = 0; i < clouds.length; i += limit)
            batch(clouds.slice(i, i + limit), time, 1, work);
          work.scissorTest = true;
          // Partition before culling tiles. A box crossing a tile boundary
          // must have the same overlapping neighbours on both sides.
          visible.sort((a, b) => a.front - b.front || a.index - b.index);
          for (let end = visible.length; end > 0; end -= limit) {
            const group = visible.slice(Math.max(0, end - limit), end);
            for (const { x, y, w, h, items } of volumeTiles(
              group,
              grid.x,
              grid.y,
            )) {
              work.scissor.set(x, y, w, h);
              batch(
                items.map((e) => e.spec),
                time,
                2,
                work,
              );
            }
          }
        }
      } finally {
        work.scissorTest = false;
        work.scissor.set(0, 0, grid.x, grid.y);
        renderer.setClearColor(color, alpha);
        renderer.autoClear = auto;
      }
      draw(combine, target);
      if (!reflection) {
        previousClip.copy(currentClip);
        lastTime = time;
        lastTiled = tiled;
        [history, atmosphere] = [atmosphere, history];
      }
      return target;
    },
    dispose() {
      renderer.domElement.removeEventListener(
        "webglcontextrestored",
        invalidate,
      );
      dispose();
    },
  };
}
