import * as T from "three";
import type { VolumeSpec } from "../shapescript/types";
import { createCloudField, cloudNoise } from "./cloudField";
import {
  bakeLight,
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

export function createVolumeRenderer(
  renderer: T.WebGLRenderer,
  volumes: readonly VolumeSpec[],
) {
  if (!volumes.length || volumes.length > 3)
    throw Error("Expected one to three volumes");
  const sun = volumes[0]?.sun;
  const settings = volumes
    .map((v) => quality[v.quality])
    .reduce((a, b) => (a[1] > b[1] ? a : b));
  const grid = new T.Vector2();
  const invProjection = new T.Matrix4(),
    eyeWorld = new T.Matrix4();
  const depthMap = { value: null as T.DepthTexture | null };
  const cameraUniforms = {
    invProjection: { value: invProjection },
    eyeWorld: { value: eyeWorld },
    depthMap,
  };
  const budget = { value: settings[1] as number },
    jitter = { value: 0 };
  const currentClip = new T.Matrix4(),
    previousClip = new T.Matrix4();
  const feedback = { value: 0 };
  const past = { value: null as T.Texture | null };
  const uniforms: Record<string, T.IUniform> = {
    feedback,
    past,
    currentClip: { value: currentClip },
    previousClip: { value: previousClip },
    ...cameraUniforms,
    sunDir: { value: sun },
    budget,
    jitter,
  };
  const clocks = volumes.map(() => ({ value: 0 }));
  const trace = program(traceShader(volumes), uniforms);
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), trace);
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
  const resources: { dispose(): void }[] = [trace, quad.geometry];
  const reflected = buffer(),
    mirror = buffer(),
    output = buffer();
  let atmosphere = buffer(),
    history = buffer();
  let lastTime: number | undefined,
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
  resources.push(atmosphere, history, reflected, mirror, output, combine);
  let noiseTexture: T.Data3DTexture | undefined;
  function prepare(v: VolumeSpec, i: number) {
    const put = (key: string, value: unknown) =>
      (uniforms[key + i] = { value });
    const scale = v.density * 24;
    put("centre", v.position);
    put("extent", v.size);
    put("tint", v.color);
    put("speed", v.wind);
    put("motion", [v.shear, v.lift, v.swirl]);
    put("controls", v.params);
    put("scatter", v.scattering);
    put("g", v.anisotropy);
    put("detail", [v.noiseScale, v.falloff, v.seed * 0.193]);
    put("sigma", isCloud(v) ? scale / v.size[1] : v.density);
    uniforms["clock" + i] = clocks[i] ?? { value: 0 };
    if (!isCloud(v)) return;
    if (!noiseTexture) {
      noiseTexture = cloudNoise();
      resources.push(noiseTexture);
      uniforms.flowNoise = { value: noiseTexture };
    }
    put(
      "turbulence",
      v.erosion *
        (v.type === "lenticular" ? 0.15 : v.type === "cirrus" ? 0.4 : 1),
    );
    const field = createCloudField(
      renderer,
      v.type,
      v.seed,
      v.erosion,
      v.quality,
      v.coverage,
      noiseTexture,
    );
    resources.push(field);
    const n = quality[v.quality][2];
    const light = new T.WebGL3DRenderTarget(n, Math.ceil(0.75 * n), n, {
      depthBuffer: false,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
    });
    resources.push(light);
    const slice = { value: 0 };
    const shader = program(bakeLight, {
      slice,
      field: { value: field.texture },
      opacityScale: { value: scale },
      dir: {
        value: new T.Vector3(...v.sun)
          .divide(new T.Vector3(...v.size))
          .multiplyScalar(v.size[1]),
      },
    });
    try {
      for (let z = 0; z < n; z++) {
        slice.value = (z + 0.5) / n;
        draw(shader, light, z);
      }
    } finally {
      shader.dispose();
    }
    put("field", field.texture);
    put("lightMap", light.texture);
  }
  const dispose = () => {
    for (const res of resources) res.dispose();
  };
  let ready = false;
  const invalidate = () => {
    ready = false;
    lastTime = undefined;
  };
  renderer.domElement.addEventListener("webglcontextrestored", invalidate);
  const initial = resources.length;
  return {
    render(
      input: T.WebGLRenderTarget,
      camera: T.Camera,
      time: number,
      reflection: boolean,
      previousTime?: number,
    ) {
      if (!ready) {
        for (const res of resources.splice(initial)) res.dispose();
        noiseTexture = undefined;
        volumes.forEach(prepare);
        ready = true;
      }
      const width = input.width,
        height = input.height;
      // Explicit seeks and offline frames always use authored quality.
      const consecutive =
        !reflection &&
        previousTime !== undefined &&
        previousTime === lastTime &&
        time > previousTime &&
        time - previousTime < 0.2;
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
      currentClip.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      feedback.value =
        consecutive && history.width === grid.x && history.height === grid.y
          ? 0.68
          : 0;
      past.value = feedback.value ? history.texture : null;
      const target = reflection ? mirror : output;
      target.setSize(width, height);
      invProjection.copy(camera.projectionMatrix).invert();
      eyeWorld.copy(camera.matrixWorld);
      depthMap.value = input.depthTexture;
      sceneColor.value = input.texture;
      budget.value = reflection ? Math.min(48, settings[1]) : settings[1];
      clocks.forEach(
        (c, i) => (c.value = Math.min(time, volumes[i]?.duration ?? 0)),
      );
      jitter.value = feedback.value ? (time * 37.89) % 1 : 0;
      draw(trace, work);
      draw(combine, target);
      if (!reflection) {
        previousClip.copy(currentClip);
        lastTime = time;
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
