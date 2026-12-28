import { fieldNumber } from "../shapescript/fields";

function xyz(value: unknown): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3)
    throw Error("Expected XYZ placement vector");
  return [
    fieldNumber(value[0], "X"),
    fieldNumber(value[1], "Y"),
    fieldNumber(value[2], "Z"),
  ];
}

// Both field scatter reports use world metres. Measured generator bounds
// can be smaller than (and offset within) the reserved building lot.
function footprint(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("Expected placement object");
  const p = raw as Record<string, unknown>;
  if (p.bounds !== undefined) {
    const b = p.bounds as { min: unknown; max: unknown };
    const [left, , top] = xyz(b?.min),
      [right, , bottom] = xyz(b?.max);
    return { left, right, top, bottom };
  }
  const [x, , z] =
    p.position === undefined ? xyz([p.x, 0, p.z]) : xyz(p.position);
  const [width, , depth] =
    p.size === undefined ? xyz([p.width, 0, p.depth]) : xyz(p.size);
  return {
    left: x - width / 2,
    right: x + width / 2,
    top: z - depth / 2,
    bottom: z + depth / 2,
  };
}

export function occupy(
  cells: string[],
  w: number,
  cell: number,
  x: number,
  z: number,
  report: unknown,
  heights: number[],
) {
  const placements = (report as { placements?: unknown })?.placements;
  if (!Array.isArray(placements) || placements.length > 4096)
    throw Error("Expected field scatter report with up to 4096 placements");
  // First and past-last cell indices. Touching a cell edge leaves it clear.
  const west = x - cell / 2,
    north = z - cell / 2;
  const covered = new Set<number>();
  const buildings = [];
  for (const p of placements) {
    const { left, right, top, bottom } = footprint(p);
    if (!(right > left && bottom > top))
      throw Error("Expected positive placement footprint");
    const c0 = Math.max(0, Math.floor((left - west) / cell)),
      c1 = Math.min(w, Math.ceil((right - west) / cell));
    const r0 = Math.max(0, Math.floor((top - north) / cell)),
      r1 = Math.min(cells.length / w, Math.ceil((bottom - north) / cell));
    if (c0 >= c1 || r0 >= r1) continue;
    let base = -Infinity;
    for (let r = r0; r < r1; r++)
      for (let c = c0; c < c1; c++) {
        const i = r * w + c;
        if (cells[i] === "S" || cells[i] === "T")
          throw Error(
            "Placement overlaps " + cells[i] + " at column " + c + ", row " + r,
          );
        cells[i] = "X";
        covered.add(i);
        base = Math.max(base, Number(heights[i]));
      }
    const height = p.bounds
      ? p.bounds.max[1] - p.bounds.min[1]
      : (p.height ?? p.size?.[1] ?? 5);
    const floors = p.floors ?? Math.round(height / 3.5);
    const rgb =
      Array.isArray(p.color) &&
      p.color.length === 3 &&
      p.color.every((v: unknown) => typeof v === "number" && v >= 0 && v <= 1)
        ? p.color
        : [0.45, 0.52, 0.58];
    const color = rgb.reduce(
      (c: number, v: number) => c * 256 + Math.round(Math.sqrt(v) * 255),
      0,
    );
    if (
      ![left, right, top, bottom, height].every(
        (k) => Number.isFinite(k) && Math.abs(k) < 1e7,
      )
    )
      throw Error("Invalid building extent");
    buildings.push({
      x: (left + right) / 2 - x,
      z: (top + bottom) / 2 - z,
      base,
      width: right - left,
      depth: bottom - top,
      height: Math.max(0.1, height),
      floors: Number.isSafeInteger(floors)
        ? Math.max(1, Math.min(500, floors))
        : 1,
      color,
    });
  }
  return { covered: [...covered], buildings };
}
