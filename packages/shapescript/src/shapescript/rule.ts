// Validation is also used for an isolated public definition with no call site.
// Only closed scalar expressions may cross the part boundary.
import type {
  RigNode,
  AnimateNode,
  Expression,
  ScatterNode,
  SwarmNode,
} from "./types";

function scalar(e: Expression, formula = false): number {
  if (e.type === "number" && Number.isFinite(e.value)) return e.value;
  if (e.type === "unary" && e.operator === "-")
    return -scalar(e.operand, formula);
  if (formula) {
    if (e.type === "identifier" && (e.name === "time" || e.name === "pi"))
      return 0;
    if (e.type === "binary" && ["+", "-", "*", "/", "%"].includes(e.operator)) {
      scalar(e.left, true);
      scalar(e.right, true);
      return 0;
    }
    if (
      e.type === "call" &&
      ["sin", "cos", "abs"].includes(e.name) &&
      e.args.length === 1
    ) {
      e.args.forEach((a) => scalar(a, true));
      return 0;
    }
  }
  throw Error(
    "Expected a finite number in a rule or a closed motion formula using time",
  );
}
export function validateRule(
  n: ScatterNode | AnimateNode | SwarmNode | RigNode,
) {
  function range(
    e: Expression | undefined,
    min: number,
    max: number,
    integer = false,
  ) {
    if (!e) return;
    const v = scalar(e);
    if (v < min || v > max || (integer && !Number.isInteger(v)))
      throw Error(
        "Invalid " +
          n.type +
          " rule value, expected " +
          (integer ? "integer " : "") +
          min +
          " to " +
          max,
      );
  }
  if (n.type === "rig") {
    if (
      !n.face?.keys.length &&
      !n.face?.blink &&
      !n.dance?.moves.length &&
      !Object.keys(n.life ?? {}).length
    )
      throw Error("Empty acting motion");
    for (const [name, line] of Object.entries(n.life ?? {})) {
      if (name === "seed") range(line.value, 0, 4294967295, true);
      else range(line.value, 0, 1);
    }
    range(n.face?.blink?.every, 0.5, 60);
    if ((n.face?.keys.length ?? 0) > 1024 || (n.dance?.moves.length ?? 0) > 256)
      throw Error("Too many acting cues");
    for (const key of n.face?.keys ?? []) {
      range(key.time, 0, 300);
      range(key.expressionWeight, 0, 1);
    }
    for (const line of Object.values(n.dance?.options ?? {}))
      scalar(line.value);
    for (const move of n.dance?.moves ?? [])
      for (const e of Object.values(move.options)) scalar(e);
    return;
  }
  if (n.type === "scatter") {
    if (!!n.count === !!n.density)
      throw Error("A scatter rule needs either count or density");
    range(n.count, 1, 100000, true);
    range(n.density, 0, Infinity);
    range(n.spacing, 0, Infinity);
    range(n.turn, 0, 1);
    range(n.slope, 0, 1);
    if (n.seed) scalar(n.seed);
    if (n.altitude && scalar(n.altitude[0]) > scalar(n.altitude[1]))
      throw Error("Expected altitude low high");
    const sizes = n.size?.map((e) => scalar(e)) ?? [];
    if (
      sizes.length > 2 ||
      sizes.some((x) => x <= 0) ||
      (sizes[0] ?? 0) > (sizes[1] ?? Infinity)
    )
      throw Error("Invalid scatter rule size");
  } else if (n.type === "swarm") {
    const weights = [n.separation, n.alignment, n.cohesion];
    if (![...weights, n.perception, n.spacing, n.steer].some(Boolean))
      throw Error("Empty behavior rule");
    for (const w of weights) range(w?.value, 0, 100);
    range(n.perception?.value, 0.001, 100);
    const perception = n.perception ? scalar(n.perception.value) : 1.2;
    if ((n.spacing ? scalar(n.spacing.value) : 0.35) > perception)
      throw Error("Behavior spacing exceeds perception");
    range(n.spacing?.value, 0, perception);
    for (const s of n.steer ?? []) {
      if (s.source !== undefined)
        throw Error("Behavior rules cannot reference other swarms");
      for (const [i, arg] of s.args.entries()) {
        if (i < 3) range(arg, -1e6, 1e6);
        else if (i === 3) range(arg, 0.001, 1000);
        else if (i === 4) range(arg, 0, 100);
        else range(arg, -1000, 1000);
      }
    }
  } else {
    if (n.motion) {
      if (!n.duration || !n.steps || n.keys.length)
        throw Error(
          "A motion formula requires duration and steps without keys",
        );
      range(n.duration.value, 0.001, 300);
      range(n.steps.value, 1, 1023, true);
      for (const f of Object.values(n.motion))
        f.values.forEach((e) => scalar(e, true));
    } else {
      if (n.duration || n.steps || n.keys.length < 2 || n.keys.length > 1024)
        throw Error("A motion rule needs 2 to 1024 keys");
      let last = -1;
      for (const k of n.keys) {
        const t = scalar(k.time);
        if (t < 0 || t <= last || t > 300)
          throw Error("Expected increasing motion times in 0–300 seconds");
        last = t;
        range(k.visible, 0, 1, true);
        for (const a of [k.position, k.orientation, k.size])
          a?.forEach((e) => scalar(e));
      }
    }
  }
}
