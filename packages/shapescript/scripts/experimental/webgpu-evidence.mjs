// Read a single-sample ID attachment at the colour frame's pose, before
// lighting, fog, overlays and compositing. Use original meshes so merged
// instances keep the names from the source script.
import * as T from "three/webgpu";
import { uniform, vec4 } from "three/tsl";
import { objectsOf } from "../../src/cli/passes";
import { luminanceById } from "../../src/cli/frameMeter";
import { inspectionOf } from "../../src/cli/passData";

export async function inspectGPU(
  { renderer, camera, model, width, height },
  time,
  pixels,
) {
  const lodCounts = {};
  model.updateMatrixWorld(true);
  model.traverseVisible((node) => {
    if (node.isLOD && node.levels.length) {
      if (node.autoUpdate) node.update(camera);
      const level = node.getCurrentLevel();
      lodCounts[level] = (lodCounts[level] ?? 0) + 1;
    }
  });
  const { entries, owner } = objectsOf(model);
  const target = new T.RenderTarget(width, height, { samples: 0 });
  const scene = new T.Scene();
  scene.children = [model];
  scene.background = new T.Color(0);
  const oldTarget = renderer.getRenderTarget();
  const restore = new Map(),
    materials = new Set(),
    warnings = new Set();
  const frustum = new T.Frustum().setFromProjectionMatrix(
    new T.Matrix4().multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    ),
    camera.coordinateSystem,
  );
  const outside = new Set(owner.values());
  const convert = (source, id, obj) => {
    const m = obj.isLine
      ? new T.LineBasicNodeMaterial()
      : obj.isPoints
        ? new T.PointsNodeMaterial()
        : obj.isSprite
          ? new T.SpriteNodeMaterial()
          : new T.MeshBasicNodeMaterial();
    materials.add(m);
    m.visible = source.visible;
    m.side = source.side;
    m.positionNode = source.positionNode ?? null;
    m.maskNode = source.maskNode ?? null;
    if (
      source.alphaTest > 0 ||
      source.transparent ||
      source.isShaderMaterial ||
      source.vertexNode
    )
      warnings.add(
        "Object IDs approximate custom vertex programs, alpha textures and transparent surfaces as solid geometry.",
      );
    m.colorNode = uniform(
      new T.Color(
        ((id >> 16) & 255) / 255,
        ((id >> 8) & 255) / 255,
        (id & 255) / 255,
      ),
    );
    m.outputNode = vec4(m.colorNode, 1);
    m.toneMapped = false;
    m.blending = T.NoBlending;
    return m;
  };
  try {
    for (const [obj, id] of owner) {
      if (
        !obj.frustumCulled ||
        (obj.isSprite
          ? frustum.intersectsSprite(obj)
          : frustum.intersectsObject(obj))
      )
        outside.delete(id);
      restore.set(obj, obj.material);
      obj.material = Array.isArray(obj.material)
        ? obj.material.map((m) => convert(m, id, obj))
        : convert(obj.material, id, obj);
    }
    for (const id of outside) entries[id - 1].outsideFrustum = true;
    renderer.setRenderTarget(target);
    async function draw() {
      renderer.render(scene, camera);
      const bytes = await renderer.readRenderTargetPixelsAsync(
        target,
        0,
        0,
        width,
        height,
      );
      if (bytes.length !== width * height * 4)
        throw Error("Incomplete WebGPU object ID pass");
      const ids = new Uint32Array(width * height);
      for (let i = 0; i < ids.length; i++) {
        const k = i * 4;
        ids[i] = (bytes[k] << 16) | (bytes[k + 1] << 8) | bytes[k + 2];
        if (ids[i] > entries.length) throw Error("Invalid WebGPU object ID");
      }
      return ids;
    }
    const ids = await draw();
    const seen = inspectionOf(entries, ids, width, height, time);
    const luma = luminanceById(pixels, ids, entries.length);
    for (const obj of seen.objects)
      if (obj.pixels) obj.meanLuminance = luma[obj.id] / obj.pixels;
    if (
      seen.objects.some((o) => o.drawables && !o.visible && !o.outsideFrustum)
    ) {
      // Hide only visible surfaces, never a group that owns hidden children.
      for (const [obj, id] of owner)
        if (seen.objects[id - 1].visible)
          for (const m of [obj.material].flat()) m.visible = false;
      const behind = await draw();
      for (let i = 0; i < behind.length; i++) {
        const obj = seen.objects[behind[i] - 1];
        if (!obj || obj.visible || obj.occluded || !ids[i]) continue;
        obj.occluded = true;
        obj.occlusionSample = {
          frontId: ids[i],
          x: i % width,
          y: Math.floor(i / width),
        };
      }
    }
    return {
      ...seen,
      backend: "webgpu",
      exposure: renderer.toneMappingExposure,
      lodCounts,
      warnings: [...warnings],
      camera: {
        world: camera.matrixWorld.toArray(),
        view: camera.matrixWorldInverse.toArray(),
        projection: camera.projectionMatrix.toArray(),
      },
    };
  } finally {
    for (const [obj, material] of restore) obj.material = material;
    renderer.setRenderTarget(oldTarget);
    for (const m of materials) m.dispose();
    target.dispose();
  }
}
