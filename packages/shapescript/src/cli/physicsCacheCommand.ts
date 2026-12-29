import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { UsageError } from "./args";
import { packPhysics, samplePhysics } from "./physicsChunks";

export async function physicsCacheCommand(
  argv: readonly string[],
  cwd: string,
) {
  const pack = argv[0] === "physics-pack";
  const { values, positionals } = (() => {
    try {
      return parseArgs({
        args: argv.slice(1),
        allowPositionals: true,
        options: {
          output: { type: "string", short: "o" },
          time: { type: "string" },
          seconds: { type: "string" },
        },
      });
    } catch (error) {
      throw new UsageError(
        error instanceof Error ? error.message : "Invalid options",
      );
    }
  })();
  const [input] = positionals;
  if (
    !input ||
    positionals.length !== 1 ||
    (pack
      ? !values.output || values.time !== undefined
      : values.output !== undefined ||
        values.seconds !== undefined ||
        !values.time?.trim())
  )
    throw new UsageError(
      pack
        ? "physics-pack take.physics -o take.m3p [--seconds 2]"
        : "physics-sample take.m3p --time S",
    );
  if (
    pack &&
    values.seconds !== undefined &&
    !(Number(values.seconds) > 0 && Number(values.seconds) <= 30)
  )
    throw new UsageError("--seconds must be positive and at most 30");
  if (
    !pack &&
    !(Number.isFinite(Number(values.time)) && Number(values.time) >= 0)
  )
    throw new UsageError("--time must be finite and nonnegative");
  const file = resolve(cwd, input);
  return pack && values.output
    ? packPhysics(
        file,
        resolve(cwd, values.output),
        Number(values.seconds ?? 2),
      )
    : samplePhysics(file, Number(values.time));
}
