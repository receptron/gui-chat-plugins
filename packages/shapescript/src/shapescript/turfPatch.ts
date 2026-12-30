import * as T from "three";

// Partition indices, never resample the elevations, normals or contact data.
// Boundaries stay with the built-in paint when a triangle straddles a hole.
export function turfPatch(
  source: T.BufferGeometry,
  eligible: (a: number, b: number, c: number) => boolean,
) {
  const p = source.getAttribute("position");
  const base: number[] = [],
    patch: number[] = [];
  const indices = source.index;
  for (let i = 0; i + 2 < (indices?.count ?? p.count); i += 3) {
    const a = indices?.getX(i) ?? i,
      b = indices?.getX(i + 1) ?? i + 1,
      c = indices?.getX(i + 2) ?? i + 2;
    (eligible(a, b, c) ? patch : base).push(a, b, c);
  }
  source.setIndex(base);
  const surface = new T.BufferGeometry();
  surface.setAttribute("position", p);
  surface.setAttribute("normal", source.getAttribute("normal"));
  surface.setIndex(patch);
  return surface;
}
