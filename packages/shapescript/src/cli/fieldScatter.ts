import { compileFields, fieldNumber, surveyPoint } from "../shapescript/fields";
import type { Survey } from "../shapescript/survey";
type Values = Record<string, number>;
export function options(raw: unknown, names: string[]) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("Expected object with " + names.join(", "));
  for (const k of Object.keys(raw))
    if (!names.includes(k)) throw Error("Unknown scatter option " + k);
  return raw as Record<string, unknown>;
}
export function identifier(v: unknown) {
  if (typeof v !== "string" || !/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(v))
    throw Error("Expected model or material identifier");
  return v;
}
function layer(raw: unknown, allowed: Set<string>) {
  const v = options(raw, [
    "model",
    "material",
    "params",
    "accept",
    "size",
    "color",
  ]);
  const model = identifier(v.model);
  const material =
    v.material === undefined ? undefined : identifier(v.material);
  if (v.params !== undefined && !material)
    throw Error("params require a named material");
  function number(item: unknown) {
    if (typeof item === "string" && allowed.has(item))
      return (s: Values) => fieldNumber(s[item], item);
    const f = fieldNumber(item, "scatter value");
    return () => f;
  }
  function vector(raw: unknown, size: number) {
    if (!Array.isArray(raw) || raw.length !== size)
      throw Error("Expected " + size + " scatter values");
    const getters = raw.map(number);
    return (s: Values) => getters.map((get) => get(s));
  }
  const accept = number(v.accept),
    size = vector(v.size, 3);
  const color = v.color === undefined ? undefined : vector(v.color, 3);
  const params = v.params === undefined ? undefined : vector(v.params, 4);
  return { model, material, accept, size, color, params };
}

// Each layer uses its own uniform variate for each world coordinate.
// Rejected candidates never advance a shared sequence.
export function rank(seed: number, id: string) {
  let h = seed ^ 0x811c9dc5;
  for (let i = 0; i < id.length; i++)
    h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function decimal(n: number) {
  if (!Number.isFinite(n) || Math.abs(n) > 1e8)
    throw Error("Scatter output out of range");
  return n.toFixed(8).replace(/\.?0+$/, "");
}
export function scatterFields(
  doc: Record<string, unknown>,
  survey: Survey | undefined,
  datum: number,
  json: boolean,
) {
  const grid = options(doc.grid, [
    "x",
    "z",
    "columns",
    "rows",
    "step",
    ...(survey ? [] : ["y", "slope"]),
  ]);
  const x = fieldNumber(grid.x, "x"),
    z = fieldNumber(grid.z, "z"),
    step = fieldNumber(grid.step, "step");
  const cols = fieldNumber(grid.columns, "columns"),
    rows = fieldNumber(grid.rows, "rows");
  const y = grid.y === undefined ? 0 : fieldNumber(grid.y, "y"),
    slope = grid.slope === undefined ? 0 : fieldNumber(grid.slope, "slope");
  const config = options(doc.scatter, [
    "seed",
    "radius",
    "upper",
    "lower",
    "understory",
  ]);
  const seed = fieldNumber(config.seed, "seed"),
    radius = fieldNumber(config.radius, "radius");
  const halo = Math.ceil(radius / step);
  if (
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 4294967295 ||
    !Number.isInteger(cols) ||
    !Number.isInteger(rows) ||
    cols < 1 ||
    rows < 1 ||
    step < 0.001 ||
    radius <= 0 ||
    halo > 8 ||
    (cols + 2 * halo) * (rows + 2 * halo) > 16384
  )
    throw Error(
      "Scatter needs a uint32 seed, step >= .001, radius in (0,8 steps] and 1..16384 grid points including halo",
    );
  const names = new Set([
    "x",
    "z",
    "elevation",
    "slope",
    ...Object.keys(doc.fields as object),
  ]);
  if (names.has("canopy"))
    throw Error("canopy is reserved for the lower layer");
  const upper = layer(config.upper, names);
  const first = compileFields(doc.fields);
  const later = config.understory;
  if (!later || typeof later !== "object" || Array.isArray(later))
    throw Error("Expected understory fields");
  for (const name of Object.keys(later))
    if (names.has(name)) throw Error("Duplicate field " + name);
  const second = compileFields({ ...(doc.fields as object), ...later }, true);
  const lower = layer(
    config.lower,
    new Set([...names, "canopy", ...Object.keys(later)]),
  );
  const result = [];
  const roots = new Set<number>();
  const stride = cols + 2 * halo;
  const index = (i: number, j: number) => j * stride + i;
  for (const which of ["upper", "lower"] as const) {
    const pad = which === "upper" ? halo : 0;
    const l = which === "upper" ? upper : lower;
    for (let j = -pad; j < rows + pad; j++)
      for (let i = -pad; i < cols + pad; i++) {
        const px = Number(decimal(x + i * step)),
          pz = Number(decimal(z + j * step));
        const owned = i >= 0 && j >= 0 && i < cols && j < rows;
        if (
          survey &&
          !owned &&
          (Math.abs(px) > Number(survey.grid.size[0]) / 2 ||
            Math.abs(pz) > Number(survey.grid.size[1]) / 2)
        )
          continue;
        const p = survey
          ? surveyPoint(survey, px, pz, datum)
          : { x: px, z: pz, elevation: y - datum, slope };
        let canopy = 0;
        if (which === "lower") {
          for (let a = -halo; a <= halo; a++)
            for (let b = -halo; b <= halo; b++) {
              if (roots.has(index(i + a, j + b)))
                canopy = Math.max(
                  canopy,
                  1 - (Math.hypot(a, b) * step) / radius,
                );
            }
        }
        const values = which === "upper" ? first(p) : second({ ...p, canopy });
        const id = which + ":" + px + ":" + pz;
        const rate = l.accept(values);
        if (rate < 0 || rate > 1) throw Error("accept must be in 0..1");
        if (rank(seed, id) >= rate) continue;
        if (which === "upper") roots.add(index(i, j));
        if (!owned) continue;
        const size = l.size(values);
        if (size.some((v) => v < 1e-8))
          throw Error("Scatter size must be positive");
        if (result.length >= 4096)
          throw Error("Scatter limit of 4096 placements exceeded");
        result.push({
          id,
          model: l.model,
          position: [px, p.elevation + datum + Number(size[1]) / 2, pz],
          size,
          material: l.material,
          color: l.color?.(values),
          params: l.params?.(values),
          canopy,
        });
      }
  }
  const source = result
    .map((r) =>
      [
        "// " + r.id,
        r.model + " {",
        " position " + r.position.map(decimal).join(" "),
        " size " + r.size.map(decimal).join(" "),
        ...(r.material ? [" material " + r.material] : []),
        ...(r.color ? [" color " + r.color.map(decimal).join(" ")] : []),
        ...(r.params ? [" params " + r.params.map(decimal).join(" ")] : []),
        "}",
      ].join("\n"),
    )
    .join("\n");
  return (json ? JSON.stringify({ placements: result }) : source) + "\n";
}
