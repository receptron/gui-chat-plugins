// `mirror { … }`: the shapes a block builds, reflected in one of the block's
// planes.
//
// A reflection is a scale by -1 along one axis, and it turns a surface inside
// out twice over: every normal's component along the axis changes sign, and
// every triangle's corners run the other way round. Both are put right here,
// in the geometry itself, so the result is an ordinary mesh under an ordinary
// matrix: its triangles face out and its normals stand on them, whatever
// reads it (a boolean, an export, another block).

import type * as THREE from "three";
import { reverseWinding } from "./winding";

export type MirrorAxis = 0 | 1 | 2;

/** Reflect `geometry` in the plane through the origin across `axis`, in
 *  place: positions and normals, and the triangles' winding with them. Every
 *  other attribute stays on its vertex. */
export function mirrorGeometry(
  geometry: THREE.BufferGeometry,
  axis: MirrorAxis,
): void {
  for (const name of ["position", "normal"]) {
    const attribute = geometry.getAttribute(name);
    if (!attribute) continue;
    for (let i = 0; i < attribute.count; i++) {
      const value = attribute.getComponent(i, axis);
      // `0 - value`, so that a vertex on the plane stays at 0 and not -0.
      attribute.setComponent(i, axis, 0 - value);
    }
    attribute.needsUpdate = true;
  }
  reverseWinding(geometry);
  if (geometry.index) geometry.index.needsUpdate = true;
  geometry.boundingBox = null;
  geometry.boundingSphere = null;
}
