// A generator's inputs: what `export define Tower generator { option … }`
// says it is made from, read from its `option` lines and nothing else.
//
// An input is a name, a type and a default. The type is the default's: a
// number, a vector of two to four numbers (a colour is one), or text. Each
// default is evaluated alone, in the order written, knowing only the inputs
// above it, so a catalog can say what a generator takes without building it,
// and a default that reads anything else is refused: a name outside it, a
// shape, a material, and `rnd` or `rand()`, which are a number of the place
// the block is called at. Where the block is built its defaults are these
// same values (`generatorInputsOf`), and a call's own value for an input is
// of the input's type (`checkGeneratorOverride`).

import { Evaluator } from "./evaluator";
import type { DefineNode } from "./types";

/** The most inputs a generator declares. */
export const MAX_GENERATOR_INPUTS = 32;
/** The longest default that is text. */
const MOST_TEXT = 200;

export type GeneratorInput = { name: string } & (
  | { type: "number"; default: number }
  | { type: "vector"; default: number[] }
  | { type: "string"; default: string }
);

/** The inputs of a generator's definition, or an `Error` saying which
 *  `option` is not one. */
export function generatorInputs(node: DefineNode): GeneratorInput[] {
  const options = node.options ?? [];
  if (!node.generator || !options.length)
    throw new Error(
      `\`${node.name}\` is not a generator: write \`export define ${node.name} generator { … }\` with at least one \`option\``,
    );
  if (options.length > MAX_GENERATOR_INPUTS)
    throw new Error(
      `\`${node.name}\` has ${options.length} options, and a generator takes up to ${MAX_GENERATOR_INPUTS}`,
    );
  const evaluator = new Evaluator();
  const inputs: GeneratorInput[] = [];
  for (const { name, defaultValue } of options) {
    if (inputs.some((input) => input.name === name))
      throw new Error(`\`${node.name}\` has the option \`${name}\` twice`);
    const drawn = contextOf(defaultValue);
    if (drawn)
      throw new Error(
        `The default of \`${name}\` in \`${node.name}\` must be a constant, and ${drawn}: write a number, a vector or text, from numbers and the options above it`,
      );
    let value: unknown;
    try {
      value = evaluator.evaluate(defaultValue);
    } catch {
      throw new Error(
        `The default of \`${name}\` in \`${node.name}\` must be a constant: a number, a vector or text, written from numbers and the options above it`,
      );
    }
    const input = inputOf(name, value);
    if (!input)
      throw new Error(
        `The default of \`${name}\` in \`${node.name}\` must be a finite number, a vector of 2 to 4 numbers, or text of at most ${MOST_TEXT} characters`,
      );
    evaluator.getSymbols().set(name, input.default);
    inputs.push(input);
  }
  return inputs;
}

/** What in a default is of the place it is evaluated at and not of the
 *  line itself, if anything: the evaluator would answer these with a value. */
function contextOf(expression: unknown): string | undefined {
  if (typeof expression !== "object" || expression === null) return undefined;
  if (Array.isArray(expression)) {
    for (const each of expression) {
      const found = contextOf(each);
      if (found) return found;
    }
    return undefined;
  }
  const { type, name } = expression as { type?: unknown; name?: unknown };
  if (type === "shape") return "a shape is built where it is called";
  if (type === "material") return "a material is not a value an input has";
  if (type === "identifier" && name === "rnd")
    return "`rnd` is a different number at each call";
  if (type === "call" && typeof name === "string") {
    const called = name.toLowerCase();
    if (called === "rand") return "`rand()` is a different number at each call";
    if (called === "inset" || called.startsWith("impact"))
      return `\`${name}()\` reads the scene it is called in`;
  }
  return contextOf(Object.values(expression));
}

const cached = new WeakMap<DefineNode, GeneratorInput[]>();

/** `generatorInputs`, read once for a definition. */
export function generatorInputsOf(node: DefineNode): GeneratorInput[] {
  let inputs = cached.get(node);
  if (!inputs) cached.set(node, (inputs = generatorInputs(node)));
  return inputs;
}

const KINDS = { number: "a number", string: "text" };
const kindOf = (input: GeneratorInput): string =>
  input.type === "vector"
    ? `a vector of ${input.default.length} numbers`
    : KINDS[input.type];

/** A call's own value for an input: of the type its default has, and a
 *  vector of as many numbers. An `Error` otherwise. (A name that is no input
 *  is left to the caller, as for any block.) */
export function checkGeneratorOverride(
  generator: string,
  inputs: readonly GeneratorInput[],
  name: string,
  value: unknown,
): void {
  const input = inputs.find((each) => each.name === name);
  if (!input) return;
  const given = inputOf(name, value);
  if (
    given?.type === input.type &&
    (given.type !== "vector" ||
      given.default.length === (input.default as number[]).length)
  )
    return;
  throw new Error(
    `\`${name}\` of \`${generator}\` takes ${kindOf(input)}, and ${given ? kindOf(given) : "something else"} is given`,
  );
}

function inputOf(name: string, value: unknown): GeneratorInput | undefined {
  if (typeof value === "boolean")
    return { name, type: "number", default: value ? 1 : 0 };
  if (typeof value === "number")
    return Number.isFinite(value)
      ? { name, type: "number", default: value }
      : undefined;
  if (typeof value === "string")
    return value.length <= MOST_TEXT
      ? { name, type: "string", default: value }
      : undefined;
  if (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.length <= 4 &&
    value.every((each) => typeof each === "number" && Number.isFinite(each))
  )
    return { name, type: "vector", default: [...(value as number[])] };
  return undefined;
}

/** Inputs as they are kept and as they are read back (a catalog's answer, a
 *  cached file): `undefined` for anything that is not a list of them. */
export function readGeneratorInputs(
  value: unknown,
): GeneratorInput[] | undefined {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > MAX_GENERATOR_INPUTS
  )
    return undefined;
  const inputs: GeneratorInput[] = [];
  for (const each of value as unknown[]) {
    if (typeof each !== "object" || each === null) return undefined;
    const { name, type, default: given } = each as Record<string, unknown>;
    if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,59}$/.test(name))
      return undefined;
    const input = inputOf(name, given);
    if (!input || input.type !== type || typeof given === "boolean")
      return undefined;
    inputs.push(input);
  }
  return inputs;
}

const shown = (n: number): string => String(+n.toFixed(4));

/** A call of the generator with every input at its default, each on its own
 *  line: what a caller edits. */
export function generatorCall(
  name: string,
  inputs: readonly GeneratorInput[],
): string {
  const lines = inputs.map(
    (input) =>
      " " +
      input.name +
      " " +
      (input.type === "string"
        ? JSON.stringify(input.default)
        : input.type === "vector"
          ? input.default.map(shown).join(" ")
          : shown(input.default)),
  );
  return name + " {\n" + lines.join("\n") + "\n}";
}
