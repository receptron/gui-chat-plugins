// Sharing for an export: meshes whose geometry or material is the same in
// content are made to use the same object while a serialiser runs.
//
// The converter builds a new geometry and a new material for every shape it
// places, so a loop of a thousand roof tiles is a thousand copies of one box.
// three's `GLTFExporter` writes a mesh once per (geometry, material) OBJECT and
// lets every node that uses it point at that one entry — plain glTF, no
// extension — so making identical copies the same object is all it takes for
// the file to carry each shape once. Position, orientation and scale stay on
// the nodes and are untouched.
//
// What is the same: every attribute, the index and the groups, byte for byte.
// A cube of size 1 and a cube of size 2 are different geometries (the
// converter bakes `size` into the vertices), and so are two CSG results that
// differ in one vertex.

import type * as THREE from "three";

type Bytes = Uint8Array;

function bytesOf(array: ArrayLike<number>): Bytes | null {
  if (!ArrayBuffer.isView(array)) return null;
  return new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
}

/** FNV-1a, 32 bits. A bucket key only: equality is settled by `sameBytes`. */
function hashBytes(bytes: Bytes, seed: number): number {
  let hash = seed;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i] as number;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function hashText(text: string, seed: number): number {
  let hash = seed;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function sameBytes(a: Bytes, b: Bytes): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** One buffer of a geometry, with what says how to read it. */
interface Part {
  label: string;
  bytes: Bytes;
}

/** A geometry as the parts an exporter writes, or null for one this does not
 *  describe completely (interleaved or morphed), which is then left alone. */
function partsOf(geometry: THREE.BufferGeometry): Part[] | null {
  if (Object.keys(geometry.morphAttributes).length > 0) return null;
  const parts: Part[] = [];
  for (const name of Object.keys(geometry.attributes).sort()) {
    const attribute = geometry.attributes[name] as THREE.BufferAttribute;
    if (!attribute.isBufferAttribute) return null;
    const bytes = bytesOf(attribute.array);
    if (!bytes) return null;
    parts.push({
      label: `${name}/${attribute.itemSize}/${attribute.normalized}/${attribute.array.constructor.name}`,
      bytes,
    });
  }
  if (geometry.index) {
    const bytes = bytesOf(geometry.index.array);
    if (!bytes) return null;
    parts.push({
      label: `index/${geometry.index.array.constructor.name}`,
      bytes,
    });
  }
  // The name and `userData` are written too (as the primitive's `extras`), so
  // two geometries that differ only there are not the same.
  const rest = textOf([
    geometry.name,
    geometry.userData,
    geometry.groups.map((group) => [
      group.start,
      group.count,
      group.materialIndex,
    ]),
  ]);
  if (rest === null) return null;
  parts.push({ label: "rest", bytes: new TextEncoder().encode(rest) });
  return parts;
}

/** `value` as JSON, or null when it cannot be written as JSON (a cycle). */
function textOf(value: unknown): string | null {
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

function sameParts(a: Part[], b: Part[]): boolean {
  return (
    a.length === b.length &&
    a.every((part, i) => {
      const other = b[i] as Part;
      return part.label === other.label && sameBytes(part.bytes, other.bytes);
    })
  );
}

function hashParts(parts: Part[]): number {
  let hash = 0x811c9dc5;
  for (const part of parts)
    hash = hashBytes(part.bytes, hashText(part.label, hash));
  return hash;
}

/** Everything of a material an export can write, as one string, or null for a
 *  material this does not describe completely (one with a texture, or of a
 *  kind the converter does not make), which is then left alone. */
function materialKey(material: THREE.Material): string | null {
  const standard = material as THREE.MeshStandardMaterial;
  if (!standard.isMeshStandardMaterial) return null;
  for (const value of Object.values(material))
    if (value && (value as THREE.Texture).isTexture) return null;
  // Glass that refracts: every field it has, beside the ones below.
  let physical: object | null = null;
  if (material.type === "MeshPhysicalMaterial")
    physical = { ...material.toJSON(), uuid: "" };
  else if (material.type !== "MeshStandardMaterial") return null;
  return textOf([
    material.name,
    standard.color.toArray(),
    standard.emissive.toArray(),
    standard.emissiveIntensity,
    standard.metalness,
    standard.roughness,
    material.opacity,
    material.transparent,
    material.alphaTest,
    material.side,
    material.vertexColors,
    standard.flatShading,
    standard.wireframe,
    material.userData,
    physical,
  ]);
}

type Restore = () => void;

/** What a mesh drew with before an export changed it, and how many exports
 *  running now are counting on the change. Exports are asynchronous, so two
 *  may overlap on one tree: the second must not take the first's substitutes
 *  for the mesh's own, and the mesh gets its own back only when both are done. */
interface Held {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  exports: number;
}

const held = new WeakMap<THREE.Mesh, Held>();

/** Tells which geometries and which materials are the same in content. */
export interface Sharer {
  /** The first geometry given with this one's content: itself, where it is
   *  the first or is not described completely. */
  geometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry;
  /** The first material given with this one's content, likewise. */
  material(material: THREE.Material): THREE.Material;
}

/** A `Sharer` that has seen nothing yet. It reads, and changes nothing. */
export function createSharer(): Sharer {
  const buckets = new Map<
    number,
    { parts: Part[]; geometry: THREE.BufferGeometry }[]
  >();
  // (Weak: a geometry given here and since freed is not kept by this.)
  const seenGeometries = new WeakMap<
    THREE.BufferGeometry,
    THREE.BufferGeometry
  >();
  const materials = new Map<string, THREE.Material>();

  return {
    geometry(geometry) {
      const seen = seenGeometries.get(geometry);
      if (seen) return seen;
      let first = geometry;
      const parts = partsOf(geometry);
      if (parts) {
        const hash = hashParts(parts);
        const bucket = buckets.get(hash) ?? [];
        const match = bucket.find((entry) => sameParts(entry.parts, parts));
        if (match) first = match.geometry;
        else bucket.push({ parts, geometry });
        buckets.set(hash, bucket);
      }
      seenGeometries.set(geometry, first);
      return first;
    },
    material(material) {
      const key = materialKey(material);
      if (key === null) return material;
      const first = materials.get(key);
      if (first) return first;
      materials.set(key, material);
      return material;
    },
  };
}

/** Point every mesh under `root` whose geometry or material repeats an earlier
 *  one at that earlier object. Answers what puts the tree back as it was. */
function share(root: THREE.Object3D): Restore {
  const restores: Restore[] = [];
  const { geometry: sharedGeometry, material: sharedMaterial } = createSharer();

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.isBufferGeometry) return;
    const holding = held.get(mesh);
    if (holding) {
      // An export already running shares this mesh's resources: leave them.
      holding.exports += 1;
      restores.push(() => release(mesh, holding));
      return;
    }
    const { geometry, material } = mesh;
    const own: Held = { geometry, material, exports: 1 };
    held.set(mesh, own);
    restores.push(() => release(mesh, own));
    mesh.geometry = sharedGeometry(geometry);
    mesh.material = Array.isArray(material)
      ? material.map(sharedMaterial)
      : sharedMaterial(material);
  });

  return () => {
    for (const restore of restores) restore();
  };
}

function release(mesh: THREE.Mesh, own: Held): void {
  own.exports -= 1;
  if (own.exports > 0) return;
  held.delete(mesh);
  mesh.geometry = own.geometry;
  mesh.material = own.material;
}

/** Run `serialise` on `root` with identical geometries and materials shared,
 *  then put every mesh back on its own: the tree belongs to the caller, who
 *  goes on drawing it and disposes of each geometry it made. */
export async function withSharedResources<T>(
  root: THREE.Object3D,
  serialise: (root: THREE.Object3D) => Promise<T>,
): Promise<T> {
  const restore = share(root);
  try {
    return await serialise(root);
  } finally {
    restore();
  }
}
