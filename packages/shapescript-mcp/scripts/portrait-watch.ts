// NOVA / 01 for a phone: the 9:16 edition of the watch film
// (packages/shapescript/examples/movie/watch), made from the four scenes as
// they are and not kept beside them. Each scene keeps its watch, its lights,
// its look and its length; only its `camera` is replaced, framed for a tall
// picture, and the end card is laid out again with the watch in the middle
// and the words under it. The edit is the same frames and dissolves.
//
//   yarn tsx scripts/portrait-watch.ts /tmp/NOVA-portrait
//
// makes that directory, which must not be there yet, writes macro.shape,
// assembly.shape, orbit.shape, hero.shape and watch.movie.json into it, and
// says how to render them. It replaces nothing: a name that is taken, by a
// file, a directory or a link, is refused. The same sources give the same
// bytes. Why each camera is where it is: PORTRAIT.md.
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import * as nodePath from "node:path";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The film this is an edition of. */
export const WATCH_DIR = join(
  import.meta.dirname,
  "../../shapescript/examples/movie/watch",
);
export const SHOTS = ["macro", "assembly", "orbit", "hero"] as const;
export type Shot = (typeof SHOTS)[number];
export const MOVIE = "watch.movie.json";
/** The picture the cameras are framed for, and the one the film is checked at. */
export const PORTRAIT = { width: 360, height: 640 } as const;

/** Each scene's camera, for a picture nine wide and sixteen high. A `fov` is
 *  the vertical angle, so a tall picture sees about a third of the width the
 *  wide one did through the same lens: each is wider, and looks where the
 *  watch is tall. Key times are the original's. */
const CAMERAS: Record<Shot, string> = {
  // The same drift, crown to name to balance, through a wider lens.
  macro: `camera {
    ease curve
    key 0 position 3.1 0.75 1.75 target 1.55 0.25 0.3 fov 0.3
    key 2 position 1.75 1.0 2.35 target 0.6 0.45 0.3 fov 0.3
    key 4 position 0.3 0.1 2.6 target 0 -0.1 0.3 fov 0.28
    key 6 position -0.55 -1.75 2.2 target 0 -0.8 0.2 fov 0.26
}`,
  // From under six o'clock, so the axis the parts come down stands upright
  // in the picture; then up and round to the face as they close.
  assembly: `camera {
    ease curve
    key 0 position 1.7 -6.2 16.3 target 0.7 0.2 2.8 fov 0.33
    key 3.5 position 1.6 -6 15.7 target 0.7 0.1 2.2 fov 0.33
    key 7 position 1.4 -5 14.5 target 0.7 0 1 fov 0.31
    key 10 position 0.8 -2.5 13 target 0.3 0 0.2 fov 0.28
}`,
  // The same arc, wide enough for the case and the crown.
  orbit: `camera {
    ease curve
    key 0 position -6.8 0.6 7.2 target 0 0 0 fov 0.3
    key 3.3 position -1.2 2.5 9.6 target 0 0 0 fov 0.3
    key 6.6 position 5.4 1.7 8.2 target 0.2 0 0 fov 0.28
    key 10 position 8.6 0.5 4.4 target 0.5 0 0 fov 0.24
}`,
  // Straight on, a little under the watch: it and the words under it.
  hero: `camera {
    ease smooth
    key 0 position 0 -2.9 17.5 target 0 -3.1 0 fov 0.29
    key T position 0 -3.1 15.8 target 0 -3.1 0 fov 0.29
}`,
};

/** The end card: the watch upright in the middle, the name, the rule that
 *  draws itself and the line under the strap, each centred on x = 0. The
 *  small print is two lines of larger letters, so it can still be read when
 *  the picture is 360 across, and the name is less of a mirror, so it shows
 *  before the key light is up. */
const HERO_CARD = `// The watch, in the middle (9:16 edition: scripts/portrait-watch.ts).
group {
    orientation 0 -0.03 0.02
    Watch
}

// The name, letter by letter on a measure, each centred in its place.
define cap 0.8
define measure 0.84
group {
    position -3.45 * measure -7.65 0
    for word in (("N" "O" "V" "A") ("/") ("0" "1")) {
        for letter in word {
            define glyph text letter
            extrude {
                position -glyph.bounds.width * cap / 2 0 0
                size cap cap 0.08
                color applied
                metallicity 0.5
                roughness 0.4
                glyph
            }
            translate measure 0 0
        }
        translate measure * 0.45 0 0
    }
}
// A rule that draws itself, then the line.
animate {
    position 0 -8.05 0
    ease smooth
    key 0 size 0.02 1 1
    key 1.2 size 0.02 1 1
    key 3.2 size 1 1 1
    cube {
        size 6.4 0.022 0.02
        color applied
        metallicity 0.86
        roughness 0.28
    }
}
define line text "TIME,  MACHINED."
extrude {
    position -line.bounds.width * 0.275 -8.9 0
    size 0.55 0.55 0.02
    color 0.86 0.88 0.93
    roughness 0.4
    line
}
for small in ("MECHANICAL    AUTOMATIC" "28 JEWELS") {
    define print text small
    extrude {
        position -print.bounds.width * 0.18 -9.65 0
        size 0.36 0.36 0.01
        color 0.6 0.66 0.8
        roughness 0.5
        print
    }
    translate 0 -0.6 0
}
`;

/** What one scene has changed: `[what it is, the original's text or pattern,
 *  what is there instead]`. Each must be found exactly once, so an original
 *  that has moved on is an error here and not a film that is quietly wrong. */
type Change = readonly [what: string, from: RegExp, to: string];
const CAMERA = /^camera \{\n[\s\S]*?\n\}$/m;
const changes = (shot: Shot): Change[] => [
  ["its camera", CAMERA, CAMERAS[shot]],
  ...(shot === "hero"
    ? ([
        // The key was aimed between a watch on the left and the words.
        [
          "the key light's aim",
          /^ {4}position -6 6 8\n {4}target -1 0 0$/m,
          "    position -5 5 9\n    target 0 -4 0",
        ],
        [
          "its end card",
          /^\/\/ The watch, turned a little[\s\S]*$/m,
          HERO_CARD,
        ],
      ] as const)
    : []),
];

/** One scene of the film as its 9:16 edition. */
export function portraitScene(shot: Shot, source: string): string {
  const out = changes(shot).reduce((text, [what, from, to]) => {
    const found = text.match(new RegExp(from.source, `${from.flags}g`)) ?? [];
    if (found.length !== 1)
      throw new Error(
        `${shot}.shape: ${what} was found ${found.length} times, not once`,
      );
    return text.replace(from, () => to);
  }, source);
  return `// 9:16 edition, made by scripts/portrait-watch.ts: change that, not this.\n${out}`;
}

/** The edit: the same scenes, shots, frames and dissolves under another name. */
export function portraitMovie(json: string): string {
  const movie = JSON.parse(json) as { name: string };
  return `${JSON.stringify({ ...movie, name: `${movie.name} (9:16)` }, null, 2)}\n`;
}

/** Every file of the edition, by name, from the film in `from`. */
export function portraitFiles(from = WATCH_DIR): Record<string, string> {
  const read = (name: string) => readFileSync(join(from, name), "utf8");
  return Object.fromEntries([
    ...SHOTS.map((shot) => {
      const name = `${shot}.shape`;
      return [name, portraitScene(shot, read(name))];
    }),
    [MOVIE, portraitMovie(read(MOVIE))],
  ]);
}

const codeOf = (cause: unknown): string | undefined =>
  (cause as NodeJS.ErrnoException | null)?.code;
/** Whether the name is taken: by a file, a directory, or a link to anything
 *  or to nothing (`lstat` does not follow it). */
const taken = (path: string): boolean => {
  try {
    lstatSync(path);
    return true;
  } catch (cause) {
    if (codeOf(cause) === "ENOENT" || codeOf(cause) === "ENOTDIR") return false;
    throw cause;
  }
};
/** Whether `path` is `parent` or under it, both absolute and as they really
 *  are. On Windows a path on another volume has no relative spelling, and
 *  `relative` gives it back whole (a `C:` path from a `D:` one): that is
 *  outside, as `..` and what begins `../` are, and a name that only begins
 *  with two dots is not. `paths` is the platform's rules, a parameter so that
 *  Windows' can be tested anywhere. */
export const inside = (
  parent: string,
  path: string,
  paths: Pick<typeof nodePath, "relative" | "isAbsolute" | "sep"> = nodePath,
): boolean => {
  const rel = paths.relative(parent, path);
  if (paths.isAbsolute(rel)) return false;
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${paths.sep}`));
};

/** Writes the edition of the film in `from` into `target`, a directory this
 *  makes, and gives where it is. It only ever adds: `target` must not be
 *  there (a link counts as there, wherever it leads), its parent must be,
 *  the directory is made by a `mkdir` that fails on a name that is taken, and
 *  each file is made with `wx`, which fails on one that is there and does not
 *  follow a link. So no path, however it is spelt, replaces a file of the
 *  wide film or of anybody's. Nothing is made if the edition cannot be. */
export function writeEdition(target: string, from = WATCH_DIR): string {
  const asked = resolve(target);
  if (taken(asked))
    throw new Error(
      `${asked} is already there: give a directory that is not, and it is made`,
    );
  let parent: string;
  try {
    // Where it really is, through links and (where names fold) case.
    parent = realpathSync.native(dirname(asked));
  } catch (cause) {
    if (codeOf(cause) !== "ENOENT" && codeOf(cause) !== "ENOTDIR") throw cause;
    throw new Error(`${dirname(asked)} is not a directory to make it in`, {
      cause,
    });
  }
  // A file's name resolves too, and a `mkdir` under one is ENOTDIR on some
  // systems and ENOENT on Windows: say which it is before making anything.
  if (!statSync(parent).isDirectory())
    throw new Error(`${parent} is not a directory to make it in`);
  const dir = join(parent, basename(asked));
  if (inside(realpathSync.native(from), dir))
    throw new Error(`${dir} is inside the wide film's own directory`);
  const files = portraitFiles(from);
  try {
    mkdirSync(dir);
  } catch (cause) {
    if (codeOf(cause) === "EEXIST")
      throw new Error(`${dir} is already there`, { cause });
    // The parent went, or became a file, since it was looked at.
    if (codeOf(cause) === "ENOTDIR" || codeOf(cause) === "ENOENT")
      throw new Error(`${parent} is not a directory to make it in`, { cause });
    throw cause;
  }
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(dir, name), text, { flag: "wx" });
  return dir;
}

function main(argv: readonly string[]): void {
  const [target, ...rest] = argv;
  if (!target || target.startsWith("-") || rest.length)
    throw new Error("usage: portrait-watch.ts <directory to make>");
  const dir = writeEdition(target);
  const { width, height } = PORTRAIT;
  console.log(
    `${dir}: ${SHOTS.length} scenes and ${MOVIE}. To render:\n` +
      `  yarn tsx scripts/render-movie.ts ${join(dir, MOVIE)} --size ${width}x${height} \\\n` +
      `    --audio ${join(WATCH_DIR, "music.shape")} \\\n` +
      `    -o NOVA-portrait.mp4 --storyboard NOVA-portrait.png`,
  );
}

const invoked = () => {
  try {
    return (
      !!process.argv[1] &&
      realpathSync(process.argv[1]) ===
        realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
};
if (invoked())
  try {
    main(process.argv.slice(2));
  } catch (cause) {
    console.error(`portrait-watch: ${(cause as Error).message}`);
    process.exitCode = 2;
  }
