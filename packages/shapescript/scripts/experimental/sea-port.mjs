// Experiment: the water of `src/shapescript/sea.ts` as a node material, for
// three's WebGPURenderer (the Dawn stage beside this file). Nothing in `src/`
// imports this. It is bundled into the optional browser preview.
//
//   const updateSea = portSea(scene, camera, renderer, updateSky);  // once
//   …
//   updateSea();        // each frame, after the pose and before the draw
//
// The engine's water is a MeshStandardMaterial rewritten by
// `onBeforeCompile` (GLSL) and mirrored by a WebGL `Reflector` from
// `onBeforeRender`; the WebGPU renderer runs neither. `portSea` finds every
// such mesh and gives it a `MeshStandardNodeMaterial` with the same
// arithmetic in TSL, and draws its mirror itself, before the frame.
//
// The numbers are not copied. The engine's `onBeforeCompile` is run on an
// empty shader, which hands over the very uniforms it would give WebGL
// (`seaTime`, `seaOrigin`, `seaStrength`, `weather` = foam, rain, amplitude),
// so any `water { … }` is drawn by what the engine set for it. The long
// waves are the engine's own: it moves the vertices, here as in WebGL.
import { waveWeb, waveColor } from "./wave-color.mjs";
import { rippleResponse } from "./ripple-port.mjs";
import { wetSurface } from "./wet-port.mjs";
import { waveField } from "./wave-port.mjs";
import {
  cameraProjectionMatrix,
  positionView,
  refract,
  screenUV,
  normalViewGeometry,
  positionGeometry,
  Fn,
  abs,
  clamp,
  dFdx,
  dFdy,
  dot,
  exp,
  float,
  floor,
  fract,
  fwidth,
  length,
  max,
  mix,
  normalView,
  modelViewMatrix,
  cross,
  normalize,
  positionLocal,
  positionViewDirection,
  pow,
  select,
  sin,
  smoothstep,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  HalfFloatType,
  LinearMipmapLinearFilter,
  DepthTexture,
  DoubleSide,
  Matrix4,
  MeshStandardNodeMaterial,
  MeshBasicNodeMaterial,
  PerspectiveCamera,
  Plane,
  RenderTarget,
  Vector3,
  Vector4,
  WebGPUCoordinateSystem,
} from "three/webgpu";

/** What this port does not do, whatever the scene. */
export const LIMITS = [
  "the mirror shows what this renderer draws: no GLSL particles, and no sky without SKY_PORT=1",
  "rain's drops are placed by fract(sin(…)·1783): a GPU's sin may place them elsewhere than WebGL's",
  "water in a scene with no light at all gets no lighting pass, so no mirror (WebGL still mixes it)",
];

/** The engine's uniforms of a water mesh, or null for any other object. */
const waterOf = (object) => {
  const material = object.isMesh && object.material;
  if (
    !material ||
    material.isMeshStandardMaterial !== true ||
    material.isNodeMaterial === true ||
    !Object.hasOwn(material, "onBeforeCompile") ||
    !Object.hasOwn(object, "onBeforeRender")
  )
    return null;
  const shader = { uniforms: {}, vertexShader: "", fragmentShader: "" };
  try {
    material.onBeforeCompile(shader, null);
  } catch {
    return null;
  }
  const { seaTime, seaOrigin, seaStrength, weather, seaMirror } =
    shader.uniforms;
  return seaTime && seaOrigin && seaStrength && weather && seaMirror
    ? shader.uniforms
    : null;
};

const mod289 = (x) => x.sub(floor(x.div(289)).mul(289));

/** Gradient of compact, overlapping wavelets on a triangular lattice. */
const gust = Fn(([p]) => {
  const cell = floor(p.add(p.x.add(p.y).mul(0.3660254))).toVar();
  const a = p.sub(cell).add(cell.x.add(cell.y).mul(0.21132487)).toVar();
  const stepCell = select(a.x.greaterThan(a.y), vec2(1, 0), vec2(0, 1)).toVar();
  const b = a.sub(stepCell).add(0.21132487).toVar();
  const c = a.sub(0.57735027).toVar();
  const x = vec3(a.x, b.x, c.x).toVar();
  const y = vec3(a.y, b.y, c.y).toVar();
  const ix = mod289(vec3(0, stepCell.x, 1).add(cell.x));
  const iy = mod289(vec3(0, stepCell.y, 1).add(cell.y)).toVar();
  const h1 = mod289(iy.mul(34).add(1).mul(iy)).add(ix).toVar();
  const h = mod289(h1.mul(34).add(1).mul(h1));
  const r = fract(h.div(41)).mul(2).sub(1).toVar();
  const gy = abs(r).sub(0.5).toVar();
  const gx = r.sub(floor(r.add(0.5))).toVar();
  const f = max(float(0.5).sub(x.mul(x)).sub(y.mul(y)), 0).toVar();
  const f3 = f.mul(f).mul(f).toVar();
  const f4 = f3.mul(f);
  const df = f3
    .mul(-8)
    .mul(gx.mul(x).add(gy.mul(y)))
    .toVar();
  return vec2(dot(f4, gx).add(dot(df, x)), dot(f4, gy).add(dot(df, y))).mul(
    130,
  );
});

/** A raindrop's ring in each cell: its slope. */
const drops = Fn(([p, time]) => {
  const cell = floor(p);
  const id = fract(sin(dot(cell, vec2(7.37, 53.1))).mul(1783)).toVar();
  const age = fract(time.mul(1.34).add(id)).toVar();
  const d = fract(p)
    .sub(0.5)
    .add(fract(vec2(56.7, 31.9).mul(id)).sub(0.5).mul(0.24))
    .toVar();
  const r = length(d).toVar();
  const delta = r.sub(age.mul(0.38)).toVar();
  return d
    .div(max(0.01, r))
    .mul(sin(delta.mul(89)))
    .mul(exp(delta.mul(delta).mul(-260)))
    .mul(age.oneMinus())
    .mul(smoothstep(0.32, 0.38, r).oneMinus());
});

const WIND = [0.27, 0.963];

/** The short waves' slope at a point of the sheet: six octaves, each left
 *  out as a pixel grows past its length. */
const slopes = (p, time, strength) => {
  const eddy = gust(p.mul(0.27).sub(vec2(...WIND).mul(time.mul(0.18)))).toVar();
  const q = p.add(eddy.mul(0.075)).toVar();
  const footprint = max(length(dFdx(p)), length(dFdy(p))).toVar();
  const s = vec2(0).toVar();
  // `axes` and `k` of the GLSL loop are constants: turned here.
  let c0 = [WIND[1], WIND[0]];
  let c1 = [-WIND[0], WIND[1]];
  let k = 1.32;
  const turn = ([x, y]) => [0.858 * x - 0.514 * y, 0.514 * x + 0.858 * y];
  for (let i = 0; i < 6; i += 1) {
    const local = vec2(...c0)
      .mul(q.x)
      .add(vec2(...c1).mul(q.y));
    const uv = local
      .mul(vec2(0.67 * k, k))
      .sub(vec2(0.12, 1).mul(time.mul(Math.sqrt(k * 1.56))));
    const resolved = smoothstep(0.12, 0.62, footprint.mul(k)).oneMinus();
    const g = gust(uv).mul(vec2(0.67, 1)).toVar();
    s.addAssign(vec2(dot(g, vec2(...c0)), dot(g, vec2(...c1))).mul(resolved));
    c0 = turn(c0);
    c1 = turn(c1);
    k *= 1.94;
  }
  return s.mul(strength).mul(eddy.x.mul(0.15).add(0.69));
};

/** One water mesh: its node material and its mirror. */
function portOne(object, from, renderer, response) {
  const field = from.waveMap ? waveField(renderer, from) : null;
  const caustics = from.waveEffects?.value.x ?? 0;
  const underwater = !!from.sheetUnderwater?.value;
  const reverseMirror = from.sheetUnderwater?.value === 2;
  const through = from.sheetOptics
    ? new RenderTarget(512, 512, {
        type: HalfFloatType,
        depthTexture: new DepthTexture(512, 512),
      })
    : null;
  const old = object.material;
  const hook = object.onBeforeRender;
  const [foam, rain] = from.weather.value.toArray();

  const time = uniform(0);
  const above = uniform(1);
  const strength = uniform(from.seaStrength.value);
  const origin = uniform(from.seaOrigin.value);
  const weather = uniform(from.weather.value);
  const seaMatrix = uniform(new Matrix4());
  // As the engine's Reflector: 512 square, half float, not multisampled.
  const target =
    from.reflectance.value || reverseMirror
      ? new RenderTarget(512, 512, { type: HalfFloatType })
      : null;

  const spread = 16 * (from.sheetBlur?.value ?? 0) ** 2;
  if (target && spread) {
    target.texture.generateMipmaps = true;
    target.texture.minFilter = LinearMipmapLinearFilter;
  }
  const crest = varying(positionLocal.y);
  const seaPoint = varying(positionLocal.xz);
  const seaProjection = varying(
    seaMatrix.mul(vec4(positionLocal.x, positionLocal.z.negate(), 0, 1)),
  );
  const st = seaPoint.add(origin);
  const resolve = () => smoothstep(0.006, 0.035, length(fwidth(st))).oneMinus();
  // Keep ripple directions and bed hit points in the sheet's frame,
  // including tilted or rotated surfaces.
  const axisX = varying(normalize(modelViewMatrix[0].xyz));
  const axisZ = varying(normalize(modelViewMatrix[2].xyz));
  const project = (v) => vec2(dot(v, axisX), dot(v, axisZ));
  const tangent = (slope) => axisX.mul(slope.x).add(axisZ.mul(slope.y));

  const material = new MeshStandardNodeMaterial();
  material.name = "sea-port";
  const follow = () => {
    for (const key of [
      "color",
      "roughness",
      "metalness",
      "opacity",
      "transparent",
      "side",
      "depthWrite",
      "depthTest",
      "envMapIntensity",
      "fog",
      "visible",
    ])
      material[key] = old[key];
  };
  follow();

  const { wet, impact } = wetSurface(
    material,
    from,
    seaPoint,
    origin,
    response,
  );
  const waveSlope = field?.gradient(seaPoint);
  if (field)
    material.positionNode = positionGeometry.add(
      vec3(0, field.displacement(positionGeometry.xz), 0),
    );
  material.normalNode = Fn(() => {
    const slope = slopes(st, time, strength).toVar();
    if (rain > 0)
      slope.addAssign(
        drops(st.mul(2.1), time)
          .add(drops(st.mul(3.2).add(0.6), time))
          .mul(weather.y.mul(0.17))
          .mul(resolve()),
      );
    if (field) slope.addAssign(waveSlope);
    slope.addAssign(impact);
    slope.mulAssign(wet);
    return normalize(normalViewGeometry.sub(tangent(slope)));
  })();

  // `outgoingLight` of the GLSL, where it has the diffuse and the specular
  // light apart: at the end of the lighting model.
  material.setupLightingModel = function (builder) {
    const model = MeshStandardNodeMaterial.prototype.setupLightingModel.call(
      this,
      builder,
    );
    const finish = model.finish.bind(model);
    model.finish = (given) => {
      finish(given);
      const { totalDiffuseNode: diffuse, totalSpecularNode: specular } =
        given.lightsNode;
      const { outgoingLight } = given.context;
      const grazing = clamp(dot(normalView, positionViewDirection), 0, 1)
        .oneMinus()
        .toVar();
      const r = from.reflectance.value;
      const fresnel = above.mul(wet).mul(
        pow(grazing, 5)
          .mul(1 - r)
          .add(r),
      );
      const tilt = tangent(project(normalView));
      const uv = clamp(
        seaProjection.xy
          .div(seaProjection.w)
          .add(vec2(tilt.x.mul(-0.42), tilt.z.mul(1.45))),
        0.001,
        0.999,
      );
      // A render target's first row is its top here: WebGL's is its bottom.
      const coord = vec2(uv.x, uv.y.oneMinus()).toVar();
      const reflected = vec3(0).toVar();
      if (target && spread) {
        // Match softMirror in wetFloor.ts, including the fractional mip.
        const lod = Math.log2(1 + spread);
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++) {
            const tap = clamp(
              coord.add(vec2(i / target.width, j / target.height).mul(spread)),
              0.001,
              0.999,
            );
            reflected.addAssign(
              texture(target.texture, tap)
                .level(lod)
                .rgb.mul((i ? 0.25 : 0.5) * (j ? 0.25 : 0.5)),
            );
          }
      } else if (target) reflected.assign(texture(target.texture, coord).rgb);
      let sheet = diffuse;
      if (through) {
        const optics = uniform(from.sheetOptics.value);
        const ray = refract(
          positionViewDirection.negate(),
          normalView,
          underwater
            ? select(above.lessThan(0.5), optics.y, optics.y.reciprocal())
            : optics.y.reciprocal(),
        ).toVar();
        const axial = (at) => {
          const z = texture(through.depthTexture, at).x;
          return cameraProjectionMatrix[3].z
            .sub(z.mul(cameraProjectionMatrix[3].w))
            .div(
              cameraProjectionMatrix[2].z.sub(
                z.mul(cameraProjectionMatrix[2].w),
              ),
            );
        };
        const pathTo = (z) =>
          clamp(
            z.add(positionView.z).div(max(0.001, ray.z.negate())),
            0,
            optics.z,
          );
        const path = pathTo(axial(screenUV)).toVar();
        const hit = cameraProjectionMatrix
          .mul(vec4(positionView.add(ray.mul(path)), 1))
          .toVar();
        const at = hit.xy
          .div(max(0.001, hit.w))
          .mul(vec2(0.5, -0.5))
          .add(0.5)
          .toVar();
        const depth = axial(clamp(at, 0, 1)).toVar();
        const edge = abs(at.sub(0.5));
        const valid = select(
          depth
            .add(positionView.z)
            .greaterThan(0.0001)
            .and(hit.w.greaterThan(0.001)),
          smoothstep(0.45, 0.5, max(edge.x, edge.y)).oneMinus(),
          0,
        );
        const uvBed = mix(screenUV, at, valid).toVar();
        const distance = mix(path, pathTo(depth), valid).toVar();
        const bed = texture(through.texture, uvBed).rgb.toVar();
        const waterPath = underwater
          ? select(
              above.lessThan(0.5),
              clamp(length(positionView), 0, optics.z),
              distance,
            )
          : distance;
        const trans = exp(
          uniform(from.sheetAbsorption.value).mul(waterPath).negate(),
        );
        if (caustics > 0 && field) {
          const ground = seaPoint.add(project(ray).mul(distance)).toVar();
          const bedDepth = distance
            .mul(max(0, dot(ray, cross(axisZ, axisX)).negate()))
            .toVar();
          const travel = bedDepth.mul(optics.y.reciprocal().oneMinus()).toVar();
          const gradient = field.gradient(ground).toVar();
          const concentration = field.focus(ground, gradient, travel);
          const fine = waveWeb(ground.add(origin), gradient, time, gust).mul(
            smoothstep(0, 0.08, travel),
          );
          // Empty depth is sky. Never project caustics onto it.
          const submerged = select(
            texture(through.depthTexture, uvBed).x.lessThan(1),
            smoothstep(0, 0.05, bedDepth),
            0,
          );
          bed.mulAssign(
            concentration
              .mul(0.62)
              .add(fine.mul(0.72))
              .mul(submerged)
              .mul(above)
              .mul(caustics)
              .add(1),
          );
        }
        // refract returns zero outside Snell's window.
        const tir = above.lessThan(0.5).and(dot(ray, ray).lessThan(0.5));
        if (reverseMirror) bed.assign(select(tir, reflected, bed));
        const transmitted = reverseMirror
          ? float(1)
          : underwater
            ? select(dot(ray, ray).lessThan(0.5), 0, 1)
            : above;
        const tint = underwater
          ? select(above.lessThan(0.5), uniform(old.color), diffuse)
          : diffuse;
        sheet = mix(
          diffuse,
          mix(tint, bed, trans.mul(transmitted)),
          optics.x.mul(wet),
        );
      } else if (caustics > 0 && field) {
        sheet = diffuse.add(
          waveWeb(st, waveSlope, time, gust)
            .mul(wet)
            .mul(caustics)
            .mul(diffuse.add(0.07)),
        );
      }
      outgoingLight.assign(
        (r ? mix(sheet, reflected, fresnel) : sheet).add(specular),
      );
      if (foam > 0) {
        const q = st.sub(vec2(0.14, 0.38).mul(time)).toVar();
        const froth = crest
          .div(max(0.0001, weather.z))
          .add(gust(q.mul(4)).x.mul(0.065))
          .add(gust(q.mul(19)).x.mul(0.04).mul(resolve()));
        outgoingLight.assign(
          mix(
            outgoingLight,
            vec3(0.81, 0.91, 0.97).mul(
              dot(diffuse.add(reflected), vec3(0.38)).add(0.07),
            ),
            wet.mul(weather.x).mul(smoothstep(0.24, 0.51, froth)),
          ),
        );
      }
      if (field && (from.waveStyle.value || from.waveEffects.value.y)) {
        outgoingLight.assign(
          mix(
            outgoingLight,
            waveColor(
              outgoingLight,
              st,
              waveSlope,
              field.displacement(seaPoint),
              time,
              gust,
              from.waveStyle.value,
              from.waveEffects.value.y,
            ),
            wet,
          ),
        );
      }
    };
    return model;
  };

  object.material = material;
  // The WebGL mirror's hook: its work is `mirror` below.
  object.onBeforeRender = () => {};

  return {
    object,
    target,
    through,
    underwater,
    reverseMirror,
    topMirror: !!from.reflectance.value,
    time,
    above,
    seaMatrix,
    follow: () => {
      follow();
      time.value = from.seaTime.value;
      field?.seek(time.value);
    },
    dispose() {
      if (object.material === material) object.material = old;
      object.onBeforeRender = hook;
      material.dispose();
      target?.dispose();
      through?.dispose();
      field?.dispose();
    },
  };
}

/**
 * Replaces the material of every water mesh in `scene` and draws their
 * mirrors. Returns the function to call before each draw, after the scene
 * and the camera are posed. `sky` is `portSky`'s callback, or null: it is
 * given the mirror's camera for the mirror's picture. The function carries
 * `count`, `unsupported` and `dispose()`.
 */
export function portSea(scene, camera, renderer, sky = null) {
  if (renderer.backend?.isWebGPUBackend !== true)
    throw new Error("sea port: the renderer is not on its WebGPU backend");
  const waters = [];
  let response;
  scene.traverse((object) => {
    const from = waterOf(object);
    if (!from) return;
    if (from.impactGrid && process.env.RIPPLE_PORT === "1")
      response ??= rippleResponse();
    waters.push(portOne(object, from, renderer, response));
  });
  const unsupported = [];
  // An indoor scene without a sky reflects the ordinary scene background.
  if (waters.length && !sky)
    unsupported.push(
      "the mirror has no sky (SKY_PORT is off, or the scene has none)",
    );

  // The mirror's camera: `Reflector.onBeforeRender` of three, with the
  // clip plane as three's ReflectorNode writes it for WebGPU's depth.
  const virtual = new PerspectiveCamera();
  const flat = new Matrix4().makeRotationX(-Math.PI / 2);
  const mirrorWorld = new Matrix4();
  const rotation = new Matrix4();
  const plane = new Plane();
  const normal = new Vector3();
  const at = new Vector3();
  const eye = new Vector3();
  const view = new Vector3();
  const look = new Vector3();
  const aim = new Vector3();
  const clip = new Vector4();
  const q = new Vector4();

  const aimMirror = (water) => {
    mirrorWorld.multiplyMatrices(water.object.matrixWorld, flat);
    at.setFromMatrixPosition(mirrorWorld);
    eye.setFromMatrixPosition(camera.matrixWorld);
    rotation.extractRotation(mirrorWorld);
    normal.set(0, 0, water.above.value ? 1 : -1).applyMatrix4(rotation);
    view.subVectors(at, eye);
    if (view.dot(normal) > 0) return false;
    view.reflect(normal).negate().add(at);
    rotation.extractRotation(camera.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rotation).add(eye);
    aim.subVectors(at, look).reflect(normal).negate().add(at);
    virtual.coordinateSystem = camera.coordinateSystem;
    virtual.position.copy(view);
    virtual.up.set(0, 1, 0).applyMatrix4(rotation).reflect(normal);
    virtual.lookAt(aim);
    virtual.near = camera.near;
    virtual.far = camera.far;
    virtual.updateMatrixWorld();
    const p = virtual.projectionMatrix.copy(camera.projectionMatrix);
    p.elements[8] *= -1;
    p.elements[12] *= -1;
    water.seaMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(p)
      .multiply(virtual.matrixWorldInverse)
      .multiply(mirrorWorld);
    plane
      .setFromNormalAndCoplanarPoint(normal, at)
      .applyMatrix4(virtual.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    q.set(
      (Math.sign(clip.x) + p.elements[8]) / p.elements[0],
      (Math.sign(clip.y) + p.elements[9]) / p.elements[5],
      -1,
      (1 + p.elements[10]) / p.elements[14],
    );
    const webgpu = camera.coordinateSystem === WebGPUCoordinateSystem;
    clip.multiplyScalar((webgpu ? 1 : 2) / clip.dot(q));
    p.elements[2] = clip.x;
    p.elements[6] = clip.y;
    p.elements[10] = webgpu ? clip.z : clip.z + 1;
    p.elements[14] = clip.w;
    // Volume rays and depth reconstruction need the clipped mirror projection.
    virtual.projectionMatrixInverse.copy(p).invert();
    return true;
  };

  // Shadow maps are updated inside WebGPU's auxiliary draws. A hidden
  // sheet would let sunlight through to an otherwise shaded river bed.
  // Use a shadow caster with no colour or depth output in those passes.
  const proxy = new MeshBasicNodeMaterial({
    colorWrite: false,
    depthWrite: false,
    side: DoubleSide,
  });
  const entryPlane = new Plane();
  const update = (volumes) => {
    if (!waters.length) return;
    // What `render` would do to the camera first: the mirror copies it.
    if (camera.coordinateSystem !== renderer.coordinateSystem) {
      camera.coordinateSystem = renderer.coordinateSystem;
      camera.updateProjectionMatrix();
    }
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    const active = [];
    for (const water of waters) {
      water.follow();
      eye.setFromMatrixPosition(camera.matrixWorld);
      water.above.value = water.object.worldToLocal(eye).y > 0 ? 1 : 0;
      if (
        water.above.value
          ? water.target || water.through
          : water.underwater && water.through
      )
        active.push(water);
    }
    if (!active.length) return;
    let mirrored = false;
    const before = renderer.getRenderTarget();
    const clears = renderer.autoClear;
    const restore = [];
    try {
      for (const { object } of waters) {
        if (!object.visible) continue;
        const material = object.material;
        const children = object.children.filter((child) => child.visible);
        restore.push(() => {
          object.material = material;
          object.visible = true;
          for (const child of children) child.visible = true;
        });
        if (renderer.shadowMap.enabled && object.castShadow) {
          object.material = proxy;
          for (const child of children) child.visible = false;
        } else object.visible = false;
      }
      renderer.autoClear = true;
      for (const water of active) {
        if (water.through) {
          sky?.(camera);
          renderer.setRenderTarget(water.through);
          volumes?.enter(
            entryPlane
              .setComponents(0, water.above.value ? 1 : -1, 0, 0)
              .applyMatrix4(water.object.matrixWorld),
          );
          try {
            renderer.render(scene, camera);
          } finally {
            volumes?.enter();
          }
        }
        if (
          (water.above.value ? water.topMirror : water.reverseMirror) &&
          water.target &&
          aimMirror(water)
        ) {
          sky?.(virtual);
          renderer.setRenderTarget(water.target);
          renderer.render(scene, virtual);
          mirrored = true;
        }
      }
    } finally {
      for (const reset of restore) reset();
      renderer.setRenderTarget(before);
      renderer.autoClear = clears;
    }
    if (mirrored) sky?.(camera);
  };

  return Object.assign(update, {
    count: waters.length,
    unsupported,
    dispose() {
      proxy.dispose();
      response?.dispose();
      for (const water of waters) water.dispose();
    },
  });
}
