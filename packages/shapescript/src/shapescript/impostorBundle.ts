import { inflateSync } from "three/examples/jsm/libs/fflate.module.js";
import { LeafLOD } from "./screenLod";
import * as T from "three";
import { crc32 } from "../export/png";
import { type ImpostorSource, impostorSources } from "./impostor";

// A cache of raster data for the original scene, not a model loader.
// Version 1: magic, prototype count and body CRC, then for each prototype
// resolution, views, source CRC and two tightly packed RGBA8 images.
// Integers are little endian. Bump the version if bake conventions change.
const magic = "M3DIMP01";
const header = 16;
const record = 12;

function layout(root: T.Object3D) {
  const seen = new Set<T.Material>();
  const entries: { entry: ImpostorSource; offset: number; size: number }[] = [];
  let length = header;
  let texels = 0;
  root.traverse((node) => {
    if (
      !(node instanceof T.Mesh) ||
      Array.isArray(node.material) ||
      seen.has(node.material)
    )
      return;
    const entry = impostorSources.get(node.material);
    if (!entry) return;
    seen.add(node.material);
    const pixels = (entry.resolution * entry.views) ** 2;
    texels += pixels;
    if (texels > 4194304)
      throw Error("Impostor bundle exceeds scene texel budget");
    entries.push({ entry, offset: length, size: pixels * 4 });
    length += record + pixels * 8;
  });
  if (!entries.length) throw Error("No enabled impostors in this scene");
  return { entries, length };
}

// Detect stale geometry, orientation, vertex attributes and material changes.
// Ignore placement, LOD selection, UUIDs and the screen-pixel threshold.
export function fingerprint(
  source: T.Group,
  center: T.Vector3,
  radius: number,
) {
  const values: unknown[] = [center.toArray(), radius];
  function attribute(
    a: T.BufferAttribute | T.InterleavedBufferAttribute | undefined | null,
  ) {
    if (!a) return null;
    const { array } = a;
    return [
      array.constructor.name,
      a.itemSize,
      a.normalized,
      a instanceof T.InterleavedBufferAttribute
        ? [a.offset, a.data.stride]
        : null,
      crc32(new Uint8Array(array.buffer, array.byteOffset, array.byteLength)),
    ];
  }
  function visit(node: T.Object3D) {
    if (node.parent instanceof LeafLOD) {
      if (node.parent.children[0] !== node) return;
    } else if (node !== source && !node.visible) return;
    const m = node.matrixAutoUpdate
      ? new T.Matrix4().compose(node.position, node.quaternion, node.scale)
      : node.matrix;
    values.push(m.elements, node.children.length);
    if (node instanceof T.Mesh) {
      const g: T.BufferGeometry = node.geometry;
      const materials: T.MeshStandardMaterial[] = [node.material].flat();
      values.push(
        g.drawRange,
        g.groups,
        attribute(g.index),
        attribute(g.getAttribute("position")),
        attribute(g.getAttribute("normal")),
        attribute(g.getAttribute("color")),
        materials.map((m) => [
          m.color.toArray(),
          m.vertexColors,
          m.flatShading,
          m.side,
          m.roughness,
          m.metalness,
        ]),
      );
    }
    for (const child of node.children) visit(child);
  }
  visit(source);
  return crc32(new TextEncoder().encode(JSON.stringify(values)));
}

/** Explicitly bake the static impostors of a converted model on the client.
 * Save these bytes locally to avoid rasterizing them on a later load. */
export function bakeImpostorBundle(root: T.Object3D): Uint8Array {
  const { entries, length } = layout(root);
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode(magic));
  view.setUint32(8, entries.length, true);
  for (const { entry, offset, size } of entries) {
    const { source, center, radius, resolution, views } = entry;
    view.setUint32(offset, resolution, true);
    view.setUint32(offset + 4, views, true);
    view.setUint32(offset + 8, fingerprint(source, center, radius), true);
    const atlas = entry.ensure();
    bytes.set(atlas.color, offset + record);
    bytes.set(atlas.normalDepth, offset + record + size);
  }
  view.setUint32(12, crc32(bytes.subarray(header)), true);
  return bytes;
}

/** Install cached atlases before the first draw. All sizes come from the
 * model, never the file. A cache miss leaves the normal lazy bake intact. */
export function applyImpostorBundle(root: T.Object3D, bytes: Uint8Array): void {
  const { entries, length } = layout(root);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    bytes.byteLength !== length ||
    new TextDecoder().decode(bytes.subarray(0, 8)) !== magic ||
    view.getUint32(8, true) !== entries.length ||
    view.getUint32(12, true) !== crc32(bytes.subarray(header))
  )
    throw Error("Invalid or incompatible impostor bundle");
  for (const { entry, offset } of entries) {
    const { source, center, radius, resolution, views } = entry;
    if (
      view.getUint32(offset, true) !== resolution ||
      view.getUint32(offset + 4, true) !== views ||
      view.getUint32(offset + 8, true) !== fingerprint(source, center, radius)
    )
      throw Error("Impostor bundle does not match this prototype");
  }
  for (const { entry, offset, size } of entries) {
    const start = offset + record;
    entry.upload({
      color: new Uint8Array(bytes.subarray(start, start + size)),
      normalDepth: new Uint8Array(
        bytes.subarray(start + size, start + 2 * size),
      ),
    });
  }
}

// The optional cache belongs to this prototype alone. Publication and check
// only examine syntax. Decompression runs on first use of the far material.
export function attachEmbeddedAtlas(lod: T.Object3D, encoded: string) {
  if (
    !encoded.length ||
    encoded.length > 200000 ||
    encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
  )
    throw Error("Invalid base64 impostor atlas");
  const { entries, length } = layout(lod);
  const entry = entries[0]?.entry;
  if (!entry || entries.length !== 1)
    throw Error("Expected one impostor prototype");
  entry.embedded = () => {
    try {
      const raw = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      const bytes = inflateSync(raw, { out: new Uint8Array(length + 1) });
      applyImpostorBundle(lod, bytes);
    } catch {
      // An edit or a caller override can invalidate the optional cache.
      // Let ensure() regenerate from the actual geometry on this client.
    }
  };
}
