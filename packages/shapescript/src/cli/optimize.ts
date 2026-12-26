// A standalone source optimizer. It never evaluates a scene, resolves a
// part, or reads an asset. Keep diagnostic line numbers and attribution.
import { readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parseShapeScript, partDirectives } from "../shapescript/parser";
import { encodeGeometry, geometryLiteral } from "../shapescript/binaryGeometry";
import { CliError, UsageError } from "./args";

function shorter(literal: string) {
  const n = Number(literal);
  const candidate = Object.is(n, -0)
    ? "-0"
    : String(n).replace(/^0\./, ".").replace("e+", "e");
  return candidate.length < literal.length && Object.is(Number(candidate), n)
    ? candidate
    : literal;
}

// Transform only outside literals and comments. The lexer accepts nested
// comments, escapes, and strings spanning multiple lines.
function transform(source: string, change: (text: string) => string) {
  const pieces: string[] = [];
  let start = 0,
    i = 0;
  while (i < source.length) {
    const open = source[i];
    const next = source[i + 1];
    if (open !== '"' && !(open === "/" && (next === "/" || next === "*"))) {
      i++;
      continue;
    }
    pieces.push(change(source.slice(start, i)));
    start = i;
    if (open === '"') {
      i++;
      while (i < source.length) {
        const c = source[i++];
        if (c === '"') break;
        if (c === "\\") i++;
      }
    } else if (next === "/") {
      const end = source.indexOf("\n", i + 2);
      i = end < 0 ? source.length : end;
    } else {
      let depth = 1;
      i += 2;
      while (i < source.length && depth > 0) {
        if (source.startsWith("/*", i)) {
          depth++;
          i += 2;
        } else if (source.startsWith("*/", i)) {
          depth--;
          i += 2;
        } else i++;
      }
    }
    pieces.push(source.slice(start, i));
    start = i;
  }
  pieces.push(change(source.slice(start)));
  return pieces.join("");
}

function compact(code: string) {
  return code
    .replace(/[ \t\r]+/g, " ")
    .replace(/\n /g, "\n")
    .replace(/ \n/g, "\n")
    .replace(
      /(?<=[ \n(,])-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?(?=[ \n),}])/g,
      shorter,
    );
}

// The converter writes XYZ and UV into Float32 buffers before calculating
// normals. Keep every row and face in order, including split seam vertices.
function comparable(source: string) {
  const tree = parseShapeScript(source);
  const visit = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (
      "line" in value &&
      typeof value.line === "number" &&
      "column" in value &&
      typeof value.column === "number"
    )
      delete value.column;
    if (
      "type" in value &&
      value.type === "mesh" &&
      "indexed" in value &&
      value.indexed
    ) {
      const mesh = value.indexed as { vertices: number[][] };
      mesh.vertices = mesh.vertices.map((row) => row.map(Math.fround));
    }
    Object.values(value).forEach(visit);
  };
  visit(tree);
  return tree;
}

function optimizeSource(source: string) {
  if (partDirectives(source).imports.length)
    throw new CliError(
      "Optimize standalone parts before importing them. optimize does not resolve imports.",
    );
  const expected = comparable(source);
  const equal = (script: string) => {
    try {
      return isDeepStrictEqual(expected, comparable(script));
    } catch {
      return false;
    }
  };
  const shorterSource = transform(source, compact);
  const base =
    shorterSource !== source && equal(shorterSource) ? shorterSource : source;
  let packedMeshes = 0;
  const packed = transform(base, (code) =>
    code.replace(
      /\bvertices[ \t]*\{([\s0-9eE.+-]+)\}\s*faces[ \t]*\{([\s0-9eE.+-]+)\}/g,
      (raw: string, vertices: string, faces: string) => {
        const rows = (text: string) =>
          text
            .trim()
            .split(/\n+/)
            .map((line) => line.trim().split(/\s+/).map(Number));
        try {
          const data = geometryLiteral(
            encodeGeometry(rows(vertices), rows(faces)),
          );
          const replacement =
            'geometry "' + data + '"' + "\n".repeat(raw.split("\n").length - 1);
          if (replacement.length >= raw.length) return raw;
          packedMeshes++;
          return replacement;
        } catch {
          return raw;
        }
      },
    ),
  );
  if (packedMeshes && equal(packed)) return { script: packed, packedMeshes };
  return { script: base, packedMeshes: 0 };
}

export async function optimize(
  argv: readonly string[],
  cwd: string,
): Promise<string> {
  const [command, input, flag, output] = argv;
  if (
    argv.length !== 4 ||
    command !== "optimize" ||
    !input ||
    input.startsWith("-") ||
    flag !== "-o" ||
    !output ||
    output.startsWith("-")
  )
    throw new UsageError("Usage: mulmo3d optimize scene.shape -o out.shape");
  const path = resolve(cwd, input);
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > 4 * 1024 * 1024)
      throw new CliError("Expected a regular source file up to 4 MiB.");
    const bytes = await readFile(path);
    const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const { script, packedMeshes } = optimizeSource(source);
    const after = Buffer.byteLength(script);
    await writeFile(resolve(cwd, output), script, { flag: "wx" });
    return JSON.stringify({
      input,
      output,
      beforeBytes: bytes.length,
      afterBytes: after,
      savedBytes: bytes.length - after,
      packedMeshes,
      verified: "parsed syntax and float32 mesh data",
    });
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(error instanceof Error ? error.message : String(error));
  }
}
