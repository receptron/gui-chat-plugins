// A camera move put into the text of a `.shape`: a preset of the shot library
// (`cameraShot`) written out as its `camera` block, in place of the block the
// viewers look from, or as a new one where the script has none. Nothing here
// touches a page. The text is changed only where a scan of it finds the block
// plainly, and the result only kept where the parser reads it as the same
// script with that one camera: whatever else is refused, with the reason.
import {
  cameraShot,
  parseShapeScript,
  type CameraShotScript,
} from "@gui-chat-plugin/shapescript";

/** Why a shape's camera was left as it is. */
export class CameraEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CameraEditError";
  }
}

export interface CameraEdit {
  /** The whole script, with the new block. */
  text: string;
  /** The move as the library made it: `text` has its `script`. */
  shot: CameraShotScript;
  /** The block it took the place of, as it was written; `null` where the
   *  script had none and the block was put at its start. */
  replaced: string | null;
}

type Nodes = ReturnType<typeof parseShapeScript>;

/** A tree without where in the text its nodes are: the same for a script
 *  whose lines only moved. */
const bare = (tree: unknown): string =>
  JSON.stringify(tree, (key, value: unknown) =>
    key === "line" || key === "column" ? undefined : value,
  );

/** Statements that move what follows them: a camera after one is not looked
 *  from. */
const MOVES = new Set(["translate", "rotate", "orientation", "scale"]);

/** Where the `camera { … }` that starts line `line` is in `source`, from its
 *  first letter to its closing brace. Only a block written plainly is found:
 *  `camera {` at the start of its line, no brace or block comment inside it
 *  (strings and line comments are passed over), and nothing after it on its
 *  last line but a comment. */
function blockSpan(source: string, line: number): [number, number] {
  const unclear = (why: string): CameraEditError =>
    new CameraEditError(
      `The camera block on line ${line} is not replaced: ${why}. Edit the file's camera by hand.`,
    );
  let at = 0;
  for (let n = 1; n < line; n++) {
    at = source.indexOf("\n", at) + 1;
    if (at === 0) throw unclear("the line was not found");
  }
  const head = /[ \t]*camera[ \t]*\{/y;
  head.lastIndex = at;
  const opened = head.exec(source);
  if (!opened) throw unclear("`camera {` does not start its line");
  const start = at + opened[0].length - opened[0].trimStart().length;
  for (let i = head.lastIndex; i < source.length; i++) {
    const char = source[i];
    if (char === "}") {
      const tail = /[ \t]*(\/\/[^\n]*)?\r?(\n|$)/y;
      tail.lastIndex = i + 1;
      if (!tail.test(source)) throw unclear("more follows it on its last line");
      return [start, i + 1];
    }
    if (char === "{") throw unclear("it has a block inside it");
    if (char === "/" && source[i + 1] === "*")
      throw unclear("it has a block comment inside it");
    if (char === "/" && source[i + 1] === "/") {
      const end = source.indexOf("\n", i);
      if (end < 0) break;
      i = end;
    } else if (char === '"') {
      for (i++; source[i] !== '"'; i++) {
        if (source[i] === "\\") i++;
        if (i >= source.length || source[i] === "\n")
          throw unclear("a string in it does not end on its line");
      }
    }
  }
  throw unclear("its closing brace was not found");
}

/** `source` with the camera move `name` (a preset of the shot library, or one
 *  of its aliases) as its camera: in place of the first `camera` block at the
 *  root of the script, which is the one the viewers look from, or at the
 *  start of a script that has none there. The rest of the text is as it was,
 *  to the character. Throws a `CameraShotError` for options the preset does
 *  not take, a `ParseError` for a script that does not parse, and a
 *  `CameraEditError` where the block cannot be replaced safely. */
export function applyCameraShot(
  source: string,
  name: string,
  options?: unknown,
): CameraEdit {
  const shot = cameraShot(name, options);
  const before = parseShapeScript(source);
  const index = before.findIndex((node) => node.type === "camera");
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  let text: string;
  let replaced: string | null = null;
  if (index < 0) {
    text = shot.script.replaceAll("\n", eol) + eol + source;
  } else {
    const node = before[index];
    if (node?.type !== "camera" || node.line === undefined)
      throw new CameraEditError("The camera block was not found in the text.");
    if (before.slice(0, index).some((one) => MOVES.has(one.type)))
      throw new CameraEditError(
        `The camera on line ${node.line} comes after a transform, so the viewers do not look from it: move it to the start of the file first.`,
      );
    const [start, end] = blockSpan(source, node.line);
    const indent = source.slice(source.lastIndexOf("\n", start) + 1, start);
    replaced = source.slice(start, end);
    text =
      source.slice(0, start) +
      shot.script.replaceAll("\n", eol + indent) +
      source.slice(end);
  }
  // Kept only where the parser reads the same script with that one camera.
  const at = Math.max(index, 0);
  const without = (nodes: Nodes, gone: number): string =>
    bare(nodes.filter((_, place) => place !== gone));
  let after: Nodes;
  try {
    after = parseShapeScript(text);
  } catch (error) {
    throw new CameraEditError(
      `The camera was left as it is: the script would not parse with the new block (${error instanceof Error ? error.message : String(error)}).`,
    );
  }
  if (
    bare(after[at]) !== bare(parseShapeScript(shot.script)[0]) ||
    without(after, at) !== without(before, index)
  )
    throw new CameraEditError(
      "The camera was left as it is: with the new block the script would not read as the same script.",
    );
  return { text, shot, replaced };
}

/** The shapes to write: each path whose text, as the page now has it, is not
 *  what its file was last known to hold. `now` and `saved` are the edited
 *  texts by path; a path in neither has its file's own text (`original`). */
export function changedShapes(
  now: Readonly<Record<string, string>>,
  saved: Readonly<Record<string, string>>,
  original: (path: string) => string | undefined,
): [path: string, text: string][] {
  const paths = [...new Set([...Object.keys(now), ...Object.keys(saved)])];
  return paths.flatMap((path): [string, string][] => {
    const text = now[path] ?? original(path);
    return text === undefined || text === (saved[path] ?? original(path))
      ? []
      : [[path, text]];
  });
}
