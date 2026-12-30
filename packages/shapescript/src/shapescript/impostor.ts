import * as T from "three";
import { bakeImpostor, validateImpostor } from "./impostorBake";
import { impostorMesh } from "./impostorMesh";
import { ScreenLOD } from "./screenLod";

type Options = { resolution: number; views: number; pixels: number };

type Atlas = ReturnType<typeof bakeImpostor>;
// The material is shared by clones. Only explicit bundle operations need
// to look up the prototype, independently of the current LOD selection.
export type ImpostorSource = {
  source: T.Group;
  center: T.Vector3;
  radius: number;
  resolution: number;
  views: number;
  ensure: () => Atlas;
  onBake?: () => void;
  embedded?: () => void;
  ready: () => boolean;
  upload: (atlas: Atlas) => void;
};
export const impostorSources = new WeakMap<T.Material, ImpostorSource>();

// One allocation per prototype, shared across all placements and render passes.
// Static checking and part validation must never rasterize a tree.
export class ImpostorBudget {
  private texels = 0;
  private projections = 0;
  build(
    source: T.Group,
    { resolution, views, pixels }: Options,
    enabled = true,
  ) {
    const side = resolution * views;
    if (
      !Number.isInteger(views) ||
      views < 2 ||
      views > 9 ||
      !Number.isInteger(resolution) ||
      resolution < 16 ||
      resolution > 256 ||
      side > 1024
    )
      throw Error(
        "impostor needs views 2..9 and resolution 16..256 (integers, product at most 1024)",
      );
    if (!Number.isFinite(pixels) || pixels < 0 || pixels > 1000000)
      throw Error("impostor pixels must be 0..1000000");
    const triangles = validateImpostor(source);
    if (!pixels || !enabled) return source;
    this.texels += side * side;
    this.projections += triangles * views * views;
    if (this.texels > 4194304 || this.projections > 4000000)
      throw Error(
        "impostor scene budget exceeded: reduce views, resolution or source detail, or reuse a scatter prototype",
      );
    const bounds = new T.Box3().setFromObject(source, true);
    const { center, radius } = bounds.getBoundingSphere(new T.Sphere());
    if (!Number.isFinite(radius) || radius <= 0)
      throw Error("impostor needs finite, nonempty bounds");
    const color = new T.DataTexture(),
      nd = new T.DataTexture();
    const far = impostorMesh(center, radius, resolution, views, color, nd);
    let ready: Atlas | undefined;
    const upload = (atlas: Atlas) => {
      for (const [texture, data] of [
        [color, atlas.color],
        [nd, atlas.normalDepth],
      ] as const) {
        texture.image = { data, width: side, height: side };
        texture.magFilter = texture.minFilter = T.LinearFilter;
        texture.needsUpdate = true;
      }
      ready = atlas;
    };
    const ensure = () => {
      if (ready) return ready;
      if (!Array.isArray(far.material)) {
        impostorSources.get(far.material)?.embedded?.();
        if (ready) return ready;
      }
      const atlas = bakeImpostor(source, center, radius, resolution, views);
      upload(atlas);
      if (!Array.isArray(far.material))
        impostorSources.get(far.material)?.onBake?.();
      return atlas;
    };
    if (!Array.isArray(far.material))
      impostorSources.set(far.material, {
        source,
        center,
        radius,
        resolution,
        views,
        ensure,
        ready: () => !!ready,
        upload,
      });
    for (const pass of [
      far.material,
      far.customDepthMaterial,
      far.customDistanceMaterial,
    ]) {
      if (!pass || Array.isArray(pass)) continue;
      const compile = pass.onBeforeCompile;
      pass.onBeforeCompile = (shader, renderer) => {
        ensure();
        compile.call(pass, shader, renderer);
      };
    }
    const lod = new ScreenLOD();
    lod.userData.impostorCenter = center.toArray();
    lod.addLevel(source, 0);
    lod.addLevel(far, (2 * radius) / pixels);
    far.visible = false;
    return lod;
  }
}
