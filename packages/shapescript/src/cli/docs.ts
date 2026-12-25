// `mulmo3d docs [words]` and `mulmo3d examples [words]`: the language
// reference and the sample scenes, from inside the command itself. Both are
// what the tool already gives a host (../core/definition, ../core/samples),
// bundled as they are: nothing is read from a disk or a network, and nothing
// is written. An example's script goes to stdout alone, so
// `mulmo3d examples bevel > bevel.shape` is a file `check` can read.

import { TOOL_DEFINITION } from "../core/definition";
import { samples } from "../core/samples";
import type { CliDeps } from "./main";

type Deps = Pick<CliDeps, "stdout" | "stderr" | "cwd">;

/** One piece of the reference: a bullet or a paragraph, under its heading. */
export interface Passage {
  section: string;
  text: string;
}

export interface Example {
  /** As it is asked for: `basic-shapes`. */
  name: string;
  title: string;
  script: string;
}

/** The most passages a search prints without `--all`. */
export const MOST_PASSAGES = 6;

const REFERENCE = TOOL_DEFINITION.parameters.properties.script.description;

const fold = (text: string): string => text.normalize("NFKC").toLowerCase();

/** `Basic Shapes` and `basic-shapes` are one name. */
const key = (text: string): string =>
  fold(text).replace(/[^\p{L}\p{N}]+/gu, "");

const slug = (text: string): string =>
  fold(text)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

/** The reference from its first heading on, cut where a heading, a bullet at
 *  the margin or an empty line begins another piece. */
function passagesOf(reference: string): Passage[] {
  const passages: Passage[] = [];
  let section = "";
  let lines: string[] = [];
  const close = (): void => {
    if (lines.length) passages.push({ section, text: lines.join("\n") });
    lines = [];
  };
  for (const line of reference.split("\n")) {
    const heading = /^#{2,3} +(.*?):?\s*$/.exec(line);
    if (heading) {
      close();
      section = heading[1] as string;
    } else if (!line.trim()) close();
    else if (section) {
      if (line.startsWith("- ")) close();
      lines.push(line);
    }
  }
  close();
  return passages;
}

export const passages: readonly Passage[] = passagesOf(REFERENCE);

export const examples: readonly Example[] = samples.map((sample) => {
  const { title, script } = sample.args as { title?: string; script: string };
  return { name: slug(sample.name), title: title ?? sample.name, script };
});

const sections = (): string[] => [
  ...new Set(passages.map((each) => each.section)),
];

const count = (text: string, word: string): number =>
  text.split(word).length - 1;

/** The passages with every word, in their section's name or their own text:
 *  the ones that say it most first, a section's own before the rest. */
export function searchDocs(words: readonly string[]): Passage[] {
  const asked = words.map(fold).filter(Boolean);
  return passages
    .map((passage, index) => {
      const section = fold(passage.section);
      const text = fold(passage.text);
      let score = 0;
      for (const word of asked) {
        const inText = Math.min(count(text, word), 5);
        const inSection = section.includes(word) ? 10 : 0;
        if (!inText && !inSection) return undefined;
        score += inText + inSection;
      }
      return { passage, index, score };
    })
    .filter((found) => found !== undefined)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((found) => found.passage);
}

/** The example of that name, or else the ones with every word in their name,
 *  title or script. */
export function searchExamples(words: readonly string[]): Example[] {
  const named = examples.find(
    (each) => each.name && key(each.name) === key(words.join(" ")),
  );
  if (named) return [named];
  const asked = words.map(fold).filter(Boolean);
  const inNames = examples.filter((each) => {
    const text = fold(`${each.name} ${each.title}`);
    return asked.every((word) => text.includes(word));
  });
  if (inNames.length) return inNames;
  return examples.filter((each) => {
    const text = fold(each.script);
    return asked.every((word) => text.includes(word));
  });
}

function printPassages(found: readonly Passage[], deps: Deps): void {
  let section = "";
  for (const each of found) {
    if (each.section !== section) deps.stdout(`## ${each.section}\n\n`);
    section = each.section;
    deps.stdout(`${each.text}\n\n`);
  }
}

function docs(words: string[], all: boolean, deps: Deps): number {
  if (!words.length) {
    if (all) {
      printPassages(passages, deps);
      return 0;
    }
    const list = sections()
      .map((name) => {
        const size = passages.filter((each) => each.section === name).length;
        return `  ${name} (${size})`;
      })
      .join("\n");
    deps.stdout(
      `Mulmo3DScript reference. Sections, with how many passages each has:\n${list}\n\n` +
        "  mulmo3d docs WORDS…   the passages with every word (a section's name too)\n" +
        "  mulmo3d docs --all    the whole reference\n" +
        "  mulmo3d examples      scenes to run\n",
    );
    return 0;
  }
  const found = searchDocs(words);
  if (!found.length) {
    deps.stderr(
      `mulmo3d: nothing in the reference has ${words.join(" ")}: try fewer or other words, or mulmo3d docs for its sections\n`,
    );
    return 1;
  }
  const shown = all ? found : found.slice(0, MOST_PASSAGES);
  printPassages(shown, deps);
  if (shown.length < found.length)
    deps.stdout(
      `${found.length - shown.length} more passages have ${words.join(" ")}: add a word, or --all for every one.\n`,
    );
  return 0;
}

const listed = (found: readonly Example[]): string =>
  found.map((each) => `${each.name}\t${each.title}\n`).join("");

function showExamples(words: string[], deps: Deps): number {
  if (!words.length) {
    deps.stdout(listed(examples));
    deps.stderr(
      "mulmo3d examples NAME prints one: mulmo3d examples NAME > scene.shape\n",
    );
    return 0;
  }
  const found = searchExamples(words);
  const [only] = found;
  if (!only) {
    deps.stderr(
      `mulmo3d: no example has ${words.join(" ")}: mulmo3d examples lists them\n`,
    );
    return 1;
  }
  if (found.length === 1) {
    deps.stdout(only.script.endsWith("\n") ? only.script : `${only.script}\n`);
    return 0;
  }
  deps.stdout(listed(found));
  deps.stderr(
    `${found.length} examples have ${words.join(" ")}: name one of them\n`,
  );
  return 0;
}

/** Runs `docs …` or `examples …` (the command's own name first) and answers
 *  its exit code: 0, 1 when nothing was found, 2 for a command line that
 *  cannot be run. */
export async function runDocs(
  argv: string[],
  deps: Pick<CliDeps, "stdout" | "stderr" | "cwd">,
): Promise<number> {
  const [command, ...rest] = argv;
  const usage = (message: string): number => {
    deps.stderr(`mulmo3d: ${message}\nRun mulmo3d --help for usage.\n`);
    return 2;
  };
  if (command !== "docs" && command !== "examples")
    return usage(`${command ?? "no command"} is not docs or examples`);
  const words: string[] = [];
  let all = false;
  for (const [index, arg] of rest.entries()) {
    if (arg === "--") {
      words.push(...rest.slice(index + 1));
      break;
    }
    if (arg === "--all" && command === "docs") all = true;
    else if (arg.startsWith("-")) return usage(`${command} has no ${arg}`);
    else words.push(arg);
  }
  return command === "docs"
    ? docs(words, all, deps)
    : showExamples(words, deps);
}
