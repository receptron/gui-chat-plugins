// The `animeHead { … }` block of a `rig anime`: a head whose shape, features
// and picture the script says, in place of the one head every anime figure
// had. Three things are here, none of which touches the DOM or a graphics
// card:
//
//  - `resolveAnimeHead`: the block's lines, already evaluated, read and
//    checked into an `AnimeHeadSpec`, every mistake said with its line;
//  - the mapping of two pictures (a front and a side one, named assets the
//    host supplied) onto the head, by alignment alone: a crop and landmarks,
//    never a camera;
//  - `bakeHeadAtlas`: the one picture the head is drawn with, made from the
//    two once, with a feathered seam between them. The head's own texture
//    coordinates (u round the head from its back, v from chin to crown) are
//    fixed, so the picture is the same from every side and in every viewer
//    that reads a glTF.
//
// In the head's own units, as `anime.ts` has them: chin 0, crown 1, the face
// toward +x, the character's right toward +z. A picture looks at the face
// from +x, so its left is +z.

import type { HeadFit } from "./animeFit";
import { at as item } from "./at";
import { textureAssetProblem, type TextureAsset } from "./textures";

type RGB = readonly [number, number, number];

/** A word or a value on a line of the block, as it was written: a bare word
 *  (`size`, `left`), or what an expression came to (a number, or a quoted
 *  name). */
export type HeadToken = { word: string } | { value: number | string };

/** One line of the block, its values evaluated. */
export interface HeadLine {
  line: number;
  name: string;
  tokens: HeadToken[];
}

export const HEAD_EXPRESSIONS = [
  "calm",
  "smile",
  "happy",
  "grin",
  "surprised",
  "sad",
  "angry",
] as const;
export type HeadExpression = (typeof HEAD_EXPRESSIONS)[number];

export const HAIRSTYLES = ["twintails", "bob", "long", "shoulder"] as const;
export type Hairstyle = (typeof HAIRSTYLES)[number];

/** What the pictures may draw, so a drawn feature is left out where its
 *  picture has it already (no feature twice). */
export const PAINTABLE = ["eyes", "brows", "mouth", "nose", "blush"] as const;
export type Paintable = (typeof PAINTABLE)[number];

/** The picture of one side of the head. */
export interface HeadImage {
  /** The asset's name, as the script wrote it. */
  name: string;
  asset: TextureAsset;
  /** The box that is used, as shares of the picture (left, top, right,
   *  bottom; the top is 0). */
  crop: [number, number, number, number];
  /** Where the eyes are in the picture, as shares of it: the front's two
   *  (the picture's left eye first), the side's one. */
  eyes?: number[];
  /** Where the middle of the mouth is. */
  mouth?: [number, number];
  /** Which way the face looks in a side picture. */
  facing: "left" | "right";
}

export interface AnimeHeadSpec {
  width: number;
  depth: number;
  chin: number;
  /** The sagittal profile: [height, forward] from the chin (0) to the crown
   *  (1), in head units; replaces the front of the head. */
  profile?: [number, number][];
  eyes: { x: number; y: number; size: number; tilt: number };
  nose: { y: number; size: number; length: number };
  /** `lips`: how far the lips stand out of the face (0 none; unsaid it is 0.8
   *  for a head with a picture and 0 for one without), so a smile has relief
   *  and is seen from the side. `spread`: how far across the face that relief
   *  reaches, as a share of the mouth's width (smaller is a rounder, narrower
   *  pout and a steeper fall-off at the corners). */
  mouth: {
    y: number;
    width: number;
    height: number;
    lips: number;
    spread: number;
  };
  /** Ears are drawn only where asked. */
  ears?: { size: number; y: number; point: number; tilt: number };
  hair: Hairstyle;
  teeth: { mode: "auto" | "none" | "always" | "when"; when: HeadExpression[] };
  paint: ReadonlySet<Paintable>;
  /** The expression its pictures show. */
  rest: HeadExpression;
  blend: number;
  seam: number;
  front?: HeadImage;
  side?: HeadImage;
  /** `illustrated`: the hair is drawn from the front picture too (one smooth
   *  cap swept from the crown to the fringe, locks at the temples, smooth
   *  tails), in place of the generic hair. Only where there is a front
   *  picture (`isIllustrated`). */
  illustrated?: boolean;
  /** `contour`: [height, half width] of an illustrated head's cheeks and
   *  jaw, in head units as drawn (`width` is not multiplied into it). */
  contour?: [number, number][];
  /** What the cheeks and jaw are made from (`animeFit.ts`); unsaid for a
   *  head that is not fitted. */
  fit?: HeadFit;
}

/** Whether a head's hair is the picture's: asked for, and a front picture to
 *  draw it from. */
export function isIllustrated(spec: AnimeHeadSpec | undefined): boolean {
  return spec?.illustrated === true && spec.front !== undefined;
}

/** What a head says nothing of is as the figure always had it. */
export const DEFAULT_EYES = { x: 0.155, y: 0.43 };
export const DEFAULT_NOSE_Y = 0.285;
export const DEFAULT_MOUTH_Y = 0.165;

const RANGES = {
  width: [0.6, 1.6],
  depth: [0.6, 1.6],
  chin: [-1, 1],
  eyeX: [0.08, 0.3],
  eyeY: [0.3, 0.6],
  size: [0.5, 2],
  tilt: [-0.25, 0.25],
  noseY: [0.2, 0.4],
  noseSize: [0, 2.5],
  noseLength: [0.5, 1.6],
  mouthY: [0.08, 0.25],
  lips: [0, 2.5],
  spread: [0.4, 2.5],
  scale: [0.5, 2],
  earSize: [0.3, 2],
  earY: [0.3, 0.6],
  earPoint: [0, 1],
  earTilt: [-0.3, 0.3],
  blend: [0.02, 1],
  seam: [0.2, 0.9],
} as const;

/** The most heads with pictures one model draws from them: each bakes two
 *  pictures of 1024 × 1024 pixels. */
export const MOST_PICTURE_HEADS = 4;

/** The most points a profile may have. */
export const MOST_PROFILE_POINTS = 24;
/** The farthest forward a profile may reach, and how far the crown may. */
const PROFILE_FORWARD = [0.02, 0.6] as const;
const CROWN_FORWARD = 0.05;
/** The half widths a `contour` may say. */
const CONTOUR_HALF = [0.02, 0.65] as const;

/** Every word a line of the block may have, bare. */
export const HEAD_WORDS = [
  "x",
  "y",
  "size",
  "tilt",
  "length",
  "width",
  "height",
  "lips",
  "spread",
  "point",
  "crop",
  "eyes",
  "mouth",
  "facing",
  "left",
  "right",
  "none",
  "auto",
  "always",
  "all",
  ...HEAD_EXPRESSIONS,
  ...HAIRSTYLES,
  ...PAINTABLE,
] as const;

/** The lines the block has. */
export const HEAD_LINES = [
  "width",
  "depth",
  "chin",
  "profile",
  "contour",
  "eyes",
  "nose",
  "mouth",
  "ears",
  "hair",
  "teeth",
  "paint",
  "rest",
  "front",
  "side",
  "illustrated",
  "blend",
  "seam",
] as const;

const USAGE =
  '`animeHead { … }` in a `rig anime`, one line each, e.g. `width 1.1`, `chin 0.4`, `profile 0 0.2 0.5 0.34 1 0`, `contour 0.05 0.13 0.2 0.28 0.35 0.36`,`eyes x 0.16 y 0.43 size 1.1 tilt 0.03`, `nose y 0.285 size 1`, `mouth y 0.165 width 1`, `ears size 1 point 0.4`, `hair bob`, `teeth smile grin`, `front "front.png" crop 0.1 0 0.9 1 eyes 0.38 0.42 0.62 0.42 mouth 0.5 0.7`, `side "side.png" facing right`, `illustrated`, `blend 0.3`';

const finite = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);

/** The head a block says, or the first mistake in it. `asset` finds the
 *  picture a name stands for (the host's, by name, as written); `warn` is
 *  told what is left out and goes on. */
export function resolveAnimeHead(
  lines: readonly HeadLine[],
  asset: (name: string) => TextureAsset | undefined,
  warn: (words: string) => void,
): AnimeHeadSpec {
  const spec: AnimeHeadSpec = {
    width: 1,
    depth: 1,
    chin: 0,
    eyes: { ...DEFAULT_EYES, size: 1, tilt: 0 },
    nose: { y: DEFAULT_NOSE_Y, size: 1, length: 1 },
    mouth: { y: DEFAULT_MOUTH_Y, width: 1, height: 1, lips: -1, spread: 1 },
    hair: "twintails",
    teeth: { mode: "auto", when: [] },
    paint: new Set(),
    rest: "calm",
    blend: 0.3,
    seam: 0.55,
  };
  const seen = new Set<string>();
  let paintAsked = false;
  const fail = (line: number, why: string): never => {
    throw new Error(`\`animeHead\` (line ${line}): ${why} — ${USAGE}`);
  };
  for (const entry of lines) {
    const { line, name, tokens } = entry;
    if (!(HEAD_LINES as readonly string[]).includes(name))
      fail(line, `has no \`${name}\` line; it has ${HEAD_LINES.join(", ")}`);
    if (seen.has(name)) fail(line, `takes one \`${name}\` line`);
    seen.add(name);
    const numbers = (): number[] =>
      tokens.map((token) => {
        if (!("value" in token) || !finite(token.value))
          return fail(line, `\`${name}\` takes numbers`);
        return token.value;
      });
    const within = (
      what: string,
      value: number,
      [low, high]: readonly [number, number],
    ): number => {
      if (!finite(value) || value < low || value > high)
        fail(
          line,
          `\`${what}\` needs a number from ${low} to ${high}, not ${String(value)}`,
        );
      return value;
    };
    /** `name key v key v …`: the values after each key word. */
    const keyed = (
      keys: readonly string[],
      counts: Record<string, number> = {},
    ): Map<string, number[]> => {
      const found = new Map<string, number[]>();
      let current: string | undefined;
      for (const token of tokens) {
        if ("word" in token) {
          if (!keys.includes(token.word))
            return fail(
              line,
              `\`${name}\` has ${keys.map((key) => `\`${key}\``).join(", ")}, not \`${token.word}\``,
            );
          if (found.has(token.word))
            fail(line, `\`${name}\` takes one \`${token.word}\``);
          found.set(token.word, []);
          current = token.word;
        } else if (current !== undefined && finite(token.value))
          (found.get(current) as number[]).push(token.value);
        else
          fail(
            line,
            `\`${name}\` has a number after one of ${keys.join(", ")}`,
          );
      }
      for (const [key, values] of found) {
        const count = counts[key] ?? 1;
        if (values.length !== count)
          fail(
            line,
            `\`${name} ${key}\` takes ${count} number${count === 1 ? "" : "s"}, not ${values.length}`,
          );
      }
      return found;
    };
    switch (name) {
      case "width":
      case "depth":
      case "chin":
      case "blend":
      case "seam": {
        const values = numbers();
        if (values.length !== 1) fail(line, `\`${name}\` takes one number`);
        spec[name] = within(name, values[0] as number, RANGES[name]);
        break;
      }
      case "profile": {
        const values = numbers();
        if (values.length < 4 || values.length % 2 !== 0)
          fail(
            line,
            "`profile` takes pairs of numbers, a height from the chin (0) to the crown (1) and how far forward the face is there, at least two pairs",
          );
        const points: [number, number][] = [];
        for (let i = 0; i < values.length; i += 2)
          points.push([values[i] as number, values[i + 1] as number]);
        if (points.length > MOST_PROFILE_POINTS)
          fail(
            line,
            `\`profile\` has ${points.length} points, and the most is ${MOST_PROFILE_POINTS}`,
          );
        points.forEach(([y, forward], i) => {
          if (y < 0 || y > 1)
            fail(
              line,
              `a \`profile\` height is from 0 (the chin) to 1 (the crown), not ${y}`,
            );
          if (i > 0 && y <= (points[i - 1] as [number, number])[0])
            fail(
              line,
              "a `profile`'s heights must rise, each above the one before",
            );
          const crown = y === 1;
          if (
            forward < (crown ? 0 : PROFILE_FORWARD[0]) ||
            forward > PROFILE_FORWARD[1]
          )
            fail(
              line,
              `a \`profile\` depth is from ${PROFILE_FORWARD[0]} to ${PROFILE_FORWARD[1]} head units forward of the head's middle, not ${forward}`,
            );
          if (crown && forward > CROWN_FORWARD)
            fail(
              line,
              `the crown (height 1) is where the head closes: its depth must be ${CROWN_FORWARD} or less, not ${forward}`,
            );
        });
        // The ends close the head where the profile does not say.
        const first = points[0] as [number, number];
        const last = points[points.length - 1] as [number, number];
        if (first[0] > 0) points.unshift([0, first[1]]);
        if (last[0] < 1) points.push([1, 0]);
        spec.profile = points;
        break;
      }
      case "contour": {
        const values = numbers();
        if (values.length < 4 || values.length % 2 !== 0)
          fail(
            line,
            "`contour` takes pairs of numbers, a height from the chin (0) to the crown (1) and the head's half width there, at least two pairs",
          );
        const points: [number, number][] = [];
        for (let i = 0; i < values.length; i += 2)
          points.push([values[i] as number, values[i + 1] as number]);
        if (points.length > MOST_PROFILE_POINTS)
          fail(
            line,
            `\`contour\` has ${points.length} points, and the most is ${MOST_PROFILE_POINTS}`,
          );
        points.forEach(([y, half], i) => {
          within("contour height", y, [0, 1]);
          within("contour half width", half, CONTOUR_HALF);
          if (i > 0 && y <= (points[i - 1] as [number, number])[0])
            fail(
              line,
              "a `contour`'s heights must rise, each above the one before",
            );
        });
        spec.contour = points;
        break;
      }
      case "eyes": {
        const found = keyed(["x", "y", "size", "tilt"]);
        const [x, y, size, tilt] = ["x", "y", "size", "tilt"].map(
          (key) => found.get(key)?.[0],
        );
        if (x !== undefined) spec.eyes.x = within("eyes x", x, RANGES.eyeX);
        if (y !== undefined) spec.eyes.y = within("eyes y", y, RANGES.eyeY);
        if (size !== undefined)
          spec.eyes.size = within("eyes size", size, RANGES.size);
        if (tilt !== undefined)
          spec.eyes.tilt = within("eyes tilt", tilt, RANGES.tilt);
        break;
      }
      case "nose": {
        const found = keyed(["y", "size", "length"]);
        const y = found.get("y")?.[0];
        const size = found.get("size")?.[0];
        const length = found.get("length")?.[0];
        if (y !== undefined) spec.nose.y = within("nose y", y, RANGES.noseY);
        if (size !== undefined)
          spec.nose.size = within("nose size", size, RANGES.noseSize);
        if (length !== undefined)
          spec.nose.length = within("nose length", length, RANGES.noseLength);
        break;
      }
      case "mouth": {
        const found = keyed(["y", "width", "height", "lips", "spread"]);
        const y = found.get("y")?.[0];
        const w = found.get("width")?.[0];
        const h = found.get("height")?.[0];
        const lips = found.get("lips")?.[0];
        const spread = found.get("spread")?.[0];
        if (lips !== undefined)
          spec.mouth.lips = within("mouth lips", lips, RANGES.lips);
        if (spread !== undefined)
          spec.mouth.spread = within("mouth spread", spread, RANGES.spread);
        if (y !== undefined) spec.mouth.y = within("mouth y", y, RANGES.mouthY);
        if (w !== undefined)
          spec.mouth.width = within("mouth width", w, RANGES.scale);
        if (h !== undefined)
          spec.mouth.height = within("mouth height", h, RANGES.scale);
        break;
      }
      case "ears": {
        if (
          tokens.length === 1 &&
          "word" in (tokens[0] as HeadToken) &&
          (tokens[0] as { word: string }).word === "none"
        )
          break;
        const found = keyed(["size", "y", "point", "tilt"]);
        const get = (key: string): number | undefined => found.get(key)?.[0];
        const size = get("size");
        const y = get("y");
        const point = get("point");
        const tilt = get("tilt");
        spec.ears = {
          size:
            size === undefined ? 1 : within("ears size", size, RANGES.earSize),
          y: y === undefined ? 0.43 : within("ears y", y, RANGES.earY),
          point:
            point === undefined
              ? 0
              : within("ears point", point, RANGES.earPoint),
          tilt:
            tilt === undefined ? 0 : within("ears tilt", tilt, RANGES.earTilt),
        };
        break;
      }
      case "hair": {
        const [word] = tokens;
        const style =
          tokens.length === 1 && word && "word" in word
            ? HAIRSTYLES.find((each) => each === word.word)
            : undefined;
        if (!style) fail(line, `\`hair\` is one of ${HAIRSTYLES.join(", ")}`);
        spec.hair = style as Hairstyle;
        break;
      }
      case "teeth": {
        const words = tokens.map((token) =>
          "word" in token ? token.word : fail(line, "`teeth` takes words"),
        );
        if (words.length === 0)
          fail(
            line,
            "`teeth` is `auto`, `none`, `always`, or the expressions they show in",
          );
        if (
          words.length === 1 &&
          ["auto", "none", "always"].includes(words[0] as string)
        )
          spec.teeth = {
            mode: words[0] as "auto" | "none" | "always",
            when: [],
          };
        else {
          const when = words.map((word) => {
            const found = HEAD_EXPRESSIONS.find((each) => each === word);
            if (!found)
              return fail(
                line,
                `\`teeth\` names expressions (${HEAD_EXPRESSIONS.join(", ")}), not \`${word}\``,
              );
            return found;
          });
          spec.teeth = { mode: "when", when: [...new Set(when)] };
        }
        break;
      }
      case "paint": {
        paintAsked = true;
        const words = tokens.map((token) =>
          "word" in token ? token.word : fail(line, "`paint` takes words"),
        );
        const set = new Set<Paintable>();
        for (const word of words) {
          if (word === "none") continue;
          if (word === "all") PAINTABLE.forEach((each) => set.add(each));
          else {
            const found = PAINTABLE.find((each) => each === word);
            if (!found)
              fail(
                line,
                `\`paint\` is \`all\`, \`none\` or what the pictures draw: ${PAINTABLE.join(", ")} — not \`${word}\``,
              );
            set.add(found as Paintable);
          }
        }
        spec.paint = set;
        break;
      }
      case "rest": {
        const [word] = tokens;
        const found =
          tokens.length === 1 && word && "word" in word
            ? HEAD_EXPRESSIONS.find((each) => each === word.word)
            : undefined;
        if (!found)
          fail(line, `\`rest\` is one of ${HEAD_EXPRESSIONS.join(", ")}`);
        spec.rest = found as HeadExpression;
        break;
      }
      case "illustrated": {
        if (tokens.length > 0)
          fail(
            line,
            "`illustrated` is a line of its own, with nothing after it",
          );
        spec.illustrated = true;
        break;
      }
      case "front":
      case "side": {
        const [first, ...rest] = tokens;
        if (
          !first ||
          !("value" in first) ||
          typeof first.value !== "string" ||
          first.value === ""
        )
          fail(
            line,
            `\`${name}\` needs the name of a picture the host supplied, in quotes`,
          );
        const picture = (first as { value: string }).value;
        const keys =
          name === "front"
            ? ["crop", "eyes", "mouth"]
            : ["crop", "eyes", "mouth", "facing"];
        const image = {
          name: picture,
          crop: [0, 0, 1, 1] as [number, number, number, number],
          facing: "right" as "left" | "right",
        } as Omit<HeadImage, "asset">;
        // Words, each followed by its numbers (`facing` by `left`/`right`).
        const groups: { key: string; values: HeadToken[] }[] = [];
        for (const token of rest) {
          if ("word" in token && keys.includes(token.word)) {
            if (groups.some((group) => group.key === token.word))
              fail(line, `\`${name}\` takes one \`${token.word}\``);
            groups.push({ key: token.word, values: [] });
          } else {
            const group = groups[groups.length - 1];
            if (!group)
              return fail(
                line,
                `\`${name}\` has ${keys.map((k) => `\`${k}\``).join(", ")} after its name`,
              );
            group.values.push(token);
          }
        }
        for (const { key, values } of groups) {
          if (key === "facing") {
            const [word] = values;
            if (
              values.length !== 1 ||
              !word ||
              !("word" in word) ||
              (word.word !== "left" && word.word !== "right")
            )
              fail(line, "`facing` is `left` or `right`");
            image.facing = (word as { word: "left" | "right" }).word;
            continue;
          }
          const need =
            key === "crop"
              ? 4
              : key === "eyes"
                ? name === "front"
                  ? 4
                  : 2
                : 2;
          const nums = values.flatMap((token) =>
            "value" in token && finite(token.value) ? [token.value] : [],
          );
          if (nums.length !== values.length || nums.length !== need)
            fail(line, `\`${name} ${key}\` takes ${need} numbers`);
          for (const n of nums)
            if (n < 0 || n > 1)
              fail(
                line,
                `\`${name} ${key}\` is in shares of the picture, from 0 to 1 (the top left is 0 0), not ${n}`,
              );
          if (key === "crop") {
            const [a, b, c, d] = nums as [number, number, number, number];
            if (c - a < 0.05 || d - b < 0.05)
              fail(
                line,
                "a `crop` is left top right bottom, each right and bottom past its left and top by at least 0.05",
              );
            image.crop = [a, b, c, d];
          } else if (key === "eyes") image.eyes = nums;
          else image.mouth = [nums[0] as number, nums[1] as number];
        }
        const found = asset(picture);
        if (!found) {
          warn(
            `\`animeHead\`'s \`${name}\` picture "${picture}" was not supplied by the host (pictures are named assets the host puts in memory; a script cannot load a file or an address) — the head is drawn in the skin colour with its features drawn on`,
          );
          break;
        }
        const problem = textureAssetProblem(found);
        if (problem !== null) {
          warn(
            `\`animeHead\`'s \`${name}\` picture "${picture}" cannot be drawn: ${problem} — the head is drawn in the skin colour with its features drawn on`,
          );
          break;
        }
        spec[name] = { ...image, asset: found };
        break;
      }
    }
  }
  if (spec.side && !spec.front) {
    warn(
      "`animeHead` has a `side` picture and no `front` one: the side is laid with the front, so the head is drawn in the skin colour — give the `front` picture too",
    );
    delete spec.side;
  }
  if (spec.contour && !spec.illustrated) {
    warn(
      "`animeHead`'s `contour` shapes an `illustrated` head, and this one does not say `illustrated`: it is not used",
    );
    delete spec.contour;
  }
  if (spec.illustrated && !spec.front) {
    warn(
      "`animeHead`'s `illustrated` draws the hair from the `front` picture, and there is none: the hair is the figure's own",
    );
    delete spec.illustrated;
  }
  if (spec.front && !paintAsked) spec.paint = new Set(PAINTABLE);
  // (Lips unsaid: a head with a picture has some, one without is as it was.)
  if (spec.mouth.lips < 0) spec.mouth.lips = spec.front ? 0.8 : 0;
  return spec;
}

// ── Laying the pictures ────────────────────────────────────────────────────

/** Where the head's box is, for a picture laid by its crop alone: the face's
 *  half width (before `width`), and how far back and forward the head
 *  reaches (before `depth`). */
const BOX = { half: 0.4, back: -0.46, front: 0.4 };

export interface HeadSurface {
  /** A point of the head at a height and an angle (from +x toward +z). */
  at(y: number, angle: number): [number, number, number];
}

type Place = (a: number, b: number) => [number, number];

/** Where a point of the face (z across, y up) is in the front picture, as
 *  shares of it. By the crop alone the crop's box is the head's: its bottom
 *  the chin, its top the crown, its sides the head's width. By the eyes (and
 *  the mouth) said, those are put where the face has its own. */
export function frontPlace(spec: AnimeHeadSpec, image: HeadImage): Place {
  const [x0, y0, x1, y1] = image.crop;
  const eyeZ = spec.eyes.x * spec.width;
  const eyeY = spec.eyes.y;
  const mouthY = spec.mouth.y - 0.01;
  const byCrop = {
    cx: (x0 + x1) / 2,
    scaleX: (BOX.half * 2 * spec.width) / (x1 - x0),
    scaleY: 1 / (y1 - y0),
    cy: y1,
    // (the chin is the crop's bottom)
    anchorY: 0,
  };
  let { cx, scaleX, scaleY } = byCrop;
  let rowOf = (y: number): number => byCrop.cy - (y - byCrop.anchorY) / scaleY;
  if (image.eyes) {
    const [ax, ay, bx, by] = image.eyes as [number, number, number, number];
    const gap = Math.abs(bx - ax);
    if (gap > 1e-4) {
      cx = (ax + bx) / 2;
      scaleX = (2 * eyeZ) / gap;
      const line = (ay + by) / 2;
      let sy = scaleX;
      if (image.mouth && image.mouth[1] - line > 1e-4)
        sy = (eyeY - mouthY) / (image.mouth[1] - line);
      scaleY = 1 / sy;
      rowOf = (y: number): number => line + (eyeY - y) / sy;
    }
  }
  return (z, y) => [cx - z / scaleX, rowOf(y)];
}

/** Where a point of the profile (x forward, y up) is in the side picture. */
export function sidePlace(
  spec: AnimeHeadSpec,
  image: HeadImage,
  surface: HeadSurface,
): Place {
  const [x0, y0, x1, y1] = image.crop;
  const right = image.facing === "right";
  const back = BOX.back * spec.depth;
  const front = BOX.front * spec.depth;
  const across = (x: number): number =>
    right
      ? x0 + ((x1 - x0) * (x - back)) / (front - back)
      : x1 - ((x1 - x0) * (x - back)) / (front - back);
  const byCrop: Place = (x, y) => [across(x), y1 - y * (y1 - y0)];
  if (!image.eyes || !image.mouth) return byCrop;
  const [ex, ey] = image.eyes as [number, number];
  const [, my] = image.mouth;
  if (my - ey < 1e-4) return byCrop;
  const eyeY = spec.eyes.y;
  const sy = (eyeY - (spec.mouth.y - 0.01)) / (my - ey);
  // The eye sits a little within the face's surface at its height.
  const eyeX = surface.at(eyeY, 0)[0] - 0.02;
  return (x, y) => [
    ex + ((right ? 1 : -1) * (x - eyeX)) / sy,
    ey + (eyeY - y) / sy,
  ];
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const smoothstep = (a: number, b: number, t: number): number => {
  const k = clamp01((t - a) / (b - a));
  return k * k * (3 - 2 * k);
};

/** The picture at a place (shares of it), blended over `out` by how much
 *  of it is there: its crop's edge feathered, its alpha kept. Returns how much
 *  of the picture covers the place, 0 to 1, and leaves its colour in `out`
 *  (bytes). */
function sampleImage(
  image: HeadImage,
  px: number,
  py: number,
  out: number[],
): number {
  const [x0, y0, x1, y1] = image.crop;
  const feather = 0.012;
  const cover =
    clamp01((px - x0) / feather) *
    clamp01((x1 - px) / feather) *
    clamp01((py - y0) / feather) *
    clamp01((y1 - py) / feather);
  if (cover <= 0) return 0;
  const { width, height, data } = image.asset;
  const fx = Math.min(width - 1, Math.max(0, px * width - 0.5));
  const fy = Math.min(height - 1, Math.max(0, py * height - 0.5));
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const jx = Math.min(width - 1, ix + 1);
  const jy = Math.min(height - 1, iy + 1);
  const tx = fx - ix;
  const ty = fy - iy;
  const cell = (x: number, y: number, c: number): number =>
    data[(y * width + x) * 4 + c] as number;
  let alpha = 0;
  for (let c = 0; c < 4; c++) {
    const v =
      (cell(ix, iy, c) * (1 - tx) + cell(jx, iy, c) * tx) * (1 - ty) +
      (cell(ix, jy, c) * (1 - tx) + cell(jx, jy, c) * tx) * ty;
    if (c < 3) out[c] = v;
    else alpha = v / 255;
  }
  return cover * alpha;
}

/** The face's colour at a place on it, from the front picture: what a
 *  closed lid or a patch over a drawn mouth is made in. */
export function frontColourAt(
  spec: AnimeHeadSpec,
  z: number,
  y: number,
): RGB | undefined {
  if (!spec.front) return undefined;
  const [px, py] = frontPlace(spec, spec.front)(z, y);
  const out = [0, 0, 0];
  const cover = sampleImage(spec.front, px, py, out);
  const [r = 0, g = 0, b = 0] = out;
  return cover > 0.5 ? [r / 255, g / 255, b / 255] : undefined;
}

/** How wide and tall the picture the head is drawn with is. */
export const ATLAS = 1024;

/** How far a side picture's eye and lashes reach about its landmark, in head
 *  units for eyes of size 1: back and forward, up and down. Its middle is a
 *  little behind the landmark, as lashes sweep back. */
const SIDE_EYE = { back: 0.02, rx: 0.16, ry: 0.12 } as const;

/** The most pixels the box round a side picture's eye may have, and the
 *  widest the rim round what goes is grown. A box of more than half the picture
 *  is no eye either: landmarks that say so are left alone. */
const MOST_EYE_PIXELS = 1 << 22;
const MOST_EYE_GROW = 3;

type Bytes = [number, number, number];

const apart = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(...a.map((x, i) => x - item(b, i)));

/** A side picture with its eye painted out in the skin round it. An
 *  illustrated face has its eyes from the front picture, on the face; the side
 *  picture's one would land beside each of them, on the temple or a cheek, and
 *  stay there through a blink.
 *
 *  Only the eye changes: what is not skin inside an ellipse about the eye's
 *  place and does not run on out of it (the iris, the white, the lashes), and
 *  close about the eye also what does, unless it is the hair's colour. Skin
 *  stays as drawn, and so does hair or an outline that passes through. */
export function withoutSideEye(
  spec: AnimeHeadSpec,
  image: HeadImage,
  surface: HeadSurface,
  skin: RGB,
): HeadImage {
  const place = sidePlace(spec, image, surface);
  const { width, height, data } = image.asset;
  const k = Math.max(1, spec.eyes.size);
  const x = surface.at(spec.eyes.y, 0)[0] - 0.02 - SIDE_EYE.back;
  const [u, v] = place(x, spec.eyes.y);
  const [cx, cy] = [u * width, v * height];
  const rx = Math.abs(place(x + SIDE_EYE.rx * k, spec.eyes.y)[0] - u) * width;
  const ry = Math.abs(place(x, spec.eyes.y + SIDE_EYE.ry * k)[1] - v) * height;
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(width - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(height - 1, Math.ceil(cy + ry));
  if (![cx, cy, rx, ry].every(Number.isFinite)) return image;
  if (rx < 1 || ry < 1 || x1 < x0 || y1 < y0) return image;
  const area = (x1 - x0 + 1) * (y1 - y0 + 1);
  if (area > Math.min(MOST_EYE_PIXELS, (width * height) / 2)) return image;
  const reach = (i: number, j: number): number =>
    Math.hypot((i + 0.5 - cx) / rx, (j + 0.5 - cy) / ry);
  const colour = (i: number, j: number): Bytes => {
    const o = (j * width + i) * 4;
    return [item(data, o), item(data, o + 1), item(data, o + 2)];
  };
  const seen = (i: number, j: number): boolean =>
    i >= 0 &&
    j >= 0 &&
    i < width &&
    j < height &&
    item(data, (j * width + i) * 4 + 3) >= 128;
  const bytes = (c: RGB): Bytes => [c[0] * 255, c[1] * 255, c[2] * 255];
  // The face's own skin, as the front picture has it, and from it the side's:
  // the median of what is near it on a ring round the eye.
  // (`frontColourAt` is in shares of 1, as `skin` is.)
  const face = bytes(
    faceSkin(spec, (z, y) => [...(frontColourAt(spec, z, y) ?? skin)]),
  );
  const luma = 0.3 * face[0] + 0.59 * face[1] + 0.11 * face[2];
  const limit = Math.min(48, Math.max(20, 12 + 0.22 * luma));
  const ring = Array.from({ length: 48 }, (_, n) => {
    const a = (n / 48) * Math.PI * 2;
    return [
      Math.round(cx + Math.cos(a) * rx * 1.08 - 0.5),
      Math.round(cy + Math.sin(a) * ry * 1.08 - 0.5),
    ] as const;
  }).filter(([i, j]) => seen(i, j) && apart(colour(i, j), face) <= limit * 1.6);
  const local: Bytes =
    ring.length > 0
      ? ([0, 1, 2].map((c) =>
          medianOf(ring.map(([i, j]) => item(colour(i, j), c))),
        ) as Bytes)
      : face;
  const inside = (i: number, j: number): boolean => reach(i, j) < 1;
  const drawn = (i: number, j: number): boolean =>
    seen(i, j) && apart(colour(i, j), local) > limit;
  const hair = bytes(hairColourOf(spec, [0, 0, 0]));
  // Each patch of what is not skin, and whether it runs out of the ellipse.
  const wide = x1 - x0 + 1;
  const done = new Uint8Array(wide * (y1 - y0 + 1));
  const key = (i: number, j: number): number => (j - y0) * wide + (i - x0);
  const gone = new Set<number>();
  const kept = new Set<number>();
  for (let j = y0; j <= y1; j++)
    for (let i = x0; i <= x1; i++) {
      if (done[key(i, j)] || !inside(i, j) || !drawn(i, j)) continue;
      const patch: [number, number][] = [[i, j]];
      done[key(i, j)] = 1;
      let runsOut = false;
      for (let n = 0; n < patch.length; n++) {
        const [a, b] = item(patch, n);
        for (const [c, d] of [
          [a + 1, b],
          [a - 1, b],
          [a, b + 1],
          [a, b - 1],
        ] as const) {
          if (!drawn(c, d)) continue;
          if (!inside(c, d)) runsOut = true;
          else if (!done[key(c, d)]) {
            done[key(c, d)] = 1;
            patch.push([c, d]);
          }
        }
      }
      for (const [a, b] of patch) {
        const eye =
          !runsOut || (reach(a, b) < 0.7 && apart(colour(a, b), hair) > 70);
        (eye ? gone : kept).add(key(a, b));
      }
    }
  if (gone.size === 0) return image;
  // The soft rim round what goes, too.
  const grow = Math.min(MOST_EYE_GROW, Math.max(1, Math.round(rx * 0.04)));
  for (const spot of [...gone]) {
    const [i, j] = [x0 + (spot % wide), y0 + Math.floor(spot / wide)];
    for (let dj = -grow; dj <= grow; dj++)
      for (let di = -grow; di <= grow; di++) {
        const [a, b] = [i + di, j + dj];
        if (a < x0 || a > x1 || b < y0 || b > y1) continue;
        if (inside(a, b) && seen(a, b) && !kept.has(key(a, b)))
          gone.add(key(a, b));
      }
  }
  const out = new Uint8Array(data);
  for (const spot of gone) {
    const [i, j] = [x0 + (spot % wide), y0 + Math.floor(spot / wide)];
    // The skin of the ring, by nearness, so its shading runs on.
    let sum = 0;
    const mixed = [0, 0, 0];
    for (const [a, b] of ring) {
      const d = ((i - a) / rx) ** 2 + ((j - b) / ry) ** 2 + 1e-3;
      const w = 1 / (d * d);
      sum += w;
      const c = colour(a, b);
      for (let n = 0; n < 3; n++) mixed[n] = item(mixed, n) + w * item(c, n);
    }
    const o = (j * width + i) * 4;
    for (let n = 0; n < 3; n++)
      out[o + n] = Math.round(sum > 0 ? item(mixed, n) / sum : item(local, n));
  }
  return { ...image, asset: { width, height, data: out } };
}

/** The one picture the head is drawn with: its columns the head's round,
 *  from the back (so that its seam is at the back of the head, under the hair),
 *  its rows from the crown to the chin. Each pixel is the front picture and
 *  the side one laid on the head by their places, the front over the face and
 *  the side over the sides, feathered across `blend` about `seam` (the cosine
 *  of the angle from the face's middle where the front gives way) — by the
 *  point's place on the head alone, so nothing depends on where a viewer is. A
 *  place no picture covers is the skin's colour. The side picture is used
 *  mirrored for the character's other side: it is read by forward and up
 *  alone, and is the same at +z and -z. */
export function bakeHeadAtlas(
  spec: AnimeHeadSpec,
  surface: HeadSurface,
  skin: RGB,
  size = ATLAS,
): TextureAsset {
  const { front } = spec;
  const side =
    spec.side && isIllustrated(spec)
      ? withoutSideEye(spec, spec.side, surface, skin)
      : spec.side;
  const data = new Uint8Array(size * size * 4);
  const skinBytes = skin.map((c) => Math.round(clamp01(c) * 255));
  const frontAt = front ? frontPlace(spec, front) : undefined;
  const sideAt = side ? sidePlace(spec, side, surface) : undefined;
  const half = spec.blend / 2;
  const colour = [0, 0, 0];
  const other = [0, 0, 0];
  for (let row = 0; row < size; row++) {
    // Rows from the top: the crown first.
    const y = Math.min(0.994, Math.max(0.004, 1 - (row + 0.5) / size));
    for (let column = 0; column < size; column++) {
      const angle = Math.PI + ((column + 0.5) / size) * Math.PI * 2;
      const weight = smoothstep(
        spec.seam - half,
        spec.seam + half,
        Math.cos(angle),
      );
      const [x, , z] = surface.at(y, angle);
      let r = skinBytes[0] as number;
      let g = skinBytes[1] as number;
      let b = skinBytes[2] as number;
      if (sideAt && side && weight < 1) {
        const [px, py] = sideAt(x, y);
        const cover = sampleImage(side, px, py, other);
        r = r + ((other[0] as number) - r) * cover;
        g = g + ((other[1] as number) - g) * cover;
        b = b + ((other[2] as number) - b) * cover;
      }
      if (frontAt && front && weight > 0) {
        const [px, py] = frontAt(z, y);
        // Over what the side (or the skin) made, by its share here.
        const k = sampleImage(front, px, py, colour) * weight;
        r += ((colour[0] as number) - r) * k;
        g += ((colour[1] as number) - g) * k;
        b += ((colour[2] as number) - b) * k;
      }
      const at = (row * size + column) * 4;
      data[at] = Math.round(r);
      data[at + 1] = Math.round(g);
      data[at + 2] = Math.round(b);
      data[at + 3] = 255;
    }
  }
  return { width: size, height: size, data };
}

/** A feature of the front picture the face draws and moves itself, as an
 *  ellipse on the head, in head units: where it is (`z` across, `y` up) and
 *  how far it reaches either way. */
export interface FeatureRegion {
  name: "eye" | "mouth";
  /** -1 and 1 for the two eyes (the character's left, right), 0 the mouth. */
  side: -1 | 0 | 1;
  z: number;
  y: number;
  rz: number;
  ry: number;
}

/** The features of the picture a head draws itself, as the paint says: each
 *  painted eye, and the painted mouth. A margin wider than the features of an
 *  ordinary picture, since the picture lands them by its landmarks and not by
 *  size. */
export function featureRegions(spec: AnimeHeadSpec): FeatureRegion[] {
  if (!spec.front) return [];
  const out: FeatureRegion[] = [];
  if (spec.paint.has("eyes")) {
    const k = Math.max(1, spec.eyes.size);
    for (const side of [-1, 1] as const)
      out.push({
        name: "eye",
        side,
        z: side * spec.eyes.x * spec.width,
        y: spec.eyes.y,
        rz: 0.17 * k * spec.width,
        ry: 0.095 * k,
      });
  }
  if (spec.paint.has("mouth"))
    out.push({
      name: "mouth",
      side: 0,
      z: 0,
      y: spec.mouth.y - 0.01,
      rz: 0.17 * Math.max(1, spec.mouth.width) * spec.width,
      ry: 0.085 * Math.max(1, spec.mouth.height),
    });
  return out;
}

/** A place on the face and the picture's colour there (bytes). */
interface SkinSample {
  z: number;
  y: number;
  c: [number, number, number];
}

const medianOf = (list: number[]): number => {
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? (sorted[half] as number)
    : ((sorted[half - 1] as number) + (sorted[half] as number)) / 2;
};

/** The face's own skin, as the median of places that are skin on a drawn
 *  face: the cheeks under each eye, the bridge and the sides of the nose.
 *  Read from the picture, so it is whatever tone the picture has. */
export function faceSkin(
  spec: AnimeHeadSpec,
  colourAt: (z: number, y: number) => [number, number, number],
): [number, number, number] {
  const { eyes, nose } = spec;
  const under = eyes.y - 0.095 * Math.max(1, eyes.size) - 0.025;
  const places: [number, number][] = [
    [0, eyes.y - 0.03],
    [-0.05, nose.y + 0.015],
    [0.05, nose.y + 0.015],
  ];
  for (const side of [-1, 1])
    for (const across of [0.8, 1.1])
      for (const down of [0, 0.04])
        places.push([side * eyes.x * across, under - down]);
  const found = places.map(([z, y]) => colourAt(z * spec.width, y));
  return [0, 1, 2].map((c) => medianOf(found.map((f) => f[c] as number))) as [
    number,
    number,
    number,
  ];
}

/** The plane (colour against z and y, in the region's own radii) that fits
 *  the samples best, so a shade running across the skin is kept. Held within
 *  the samples' own range, so it never runs away past them. */
function skinPlane(
  samples: readonly SkinSample[],
  region: FeatureRegion,
): (q: SkinSample) => [number, number, number] {
  const n = samples.length;
  const u = samples.map((q) => (q.z - region.z) / region.rz);
  const v = samples.map((q) => (q.y - region.y) / region.ry);
  const mean = (list: number[]): number => list.reduce((s, x) => s + x, 0) / n;
  const [mu, mv] = [mean(u), mean(v)];
  let [uu, uv, vv] = [1e-6, 0, 1e-6];
  for (let i = 0; i < n; i++) {
    const [du, dv] = [(u[i] as number) - mu, (v[i] as number) - mv];
    uu += du * du;
    uv += du * dv;
    vv += dv * dv;
  }
  const det = uu * vv - uv * uv;
  const fits = [0, 1, 2].map((c) => {
    const values = samples.map((q) => q.c[c] as number);
    const middle = mean(values);
    let [ur, vr] = [0, 0];
    for (let i = 0; i < n; i++) {
      ur += ((u[i] as number) - mu) * ((values[i] as number) - middle);
      vr += ((v[i] as number) - mv) * ((values[i] as number) - middle);
    }
    const a = det > 1e-9 ? (ur * vv - vr * uv) / det : 0;
    const b = det > 1e-9 ? (vr * uu - ur * uv) / det : 0;
    const [low, high] = [Math.min(...values), Math.max(...values)];
    return (du: number, dv: number): number =>
      Math.min(high, Math.max(low, middle + a * (du - mu) + b * (dv - mv)));
  });
  return (q) => {
    const du = (q.z - region.z) / region.rz;
    const dv = (q.y - region.y) / region.ry;
    return fits.map((fit) => fit(du, dv)) as [number, number, number];
  };
}

/** The ring round a feature with what is not skin (hair, an outline, a jaw's
 *  shadow line) put right: a sample far from the face's own skin, and then
 *  from the shade fitted to the samples that are near it, takes the fitted
 *  colour. The samples that are skin stay exactly as they are. */
function skinRing(
  ring: readonly SkinSample[],
  region: FeatureRegion,
  skin: [number, number, number],
): SkinSample[] {
  const distance = (a: readonly number[], b: readonly number[]): number =>
    Math.hypot(...a.map((x, c) => x - (b[c] as number)));
  // Tighter for a darker skin, where hair is nearer to it.
  const luma = 0.3 * skin[0] + 0.59 * skin[1] + 0.11 * skin[2];
  const limit = Math.min(48, Math.max(20, 12 + 0.22 * luma));
  let inliers = ring.filter((q) => distance(q.c, skin) <= limit);
  if (inliers.length < 6) return ring.map((q) => ({ ...q, c: skin }));
  let plane = skinPlane(inliers, region);
  for (let pass = 0; pass < 2; pass++) {
    const next = ring.filter(
      (q) =>
        distance(q.c, plane(q)) <= limit * 0.6 &&
        distance(q.c, skin) <= limit * 1.6,
    );
    if (next.length < 6) break;
    inliers = next;
    plane = skinPlane(inliers, region);
  }
  const kept = new Set(inliers);
  return ring.map((q) => (kept.has(q) ? q : { ...q, c: plane(q) }));
}

/** The head's picture, whole, and the same with the features the face draws
 *  itself taken out: each region filled from the picture's own colours round
 *  its rim (an inverse-distance blend of a ring of samples, so the fill runs
 *  into the skin without a seam or a tint, and shades as it does), feathered
 *  at its edge. An `illustrated` head first puts right whatever on the rim
 *  is not skin (`skinRing`), so hair at a temple or the jaw's line is not
 *  dragged across a cheek. Made once. The face draws the whole picture's features back as
 *  patches on the head's own surface (`full`, where they are seen) while the
 *  head itself shows `clean` under whatever the face draws: nothing is
 *  covered by a patch of one flat colour, and nothing is drawn twice. */
export function bakeHeadAtlases(
  spec: AnimeHeadSpec,
  surface: HeadSurface,
  skin: RGB,
  size = ATLAS,
): { full: TextureAsset; clean: TextureAsset; regions: FeatureRegion[] } {
  const full = bakeHeadAtlas(spec, surface, skin, size);
  const regions = featureRegions(spec);
  const front = spec.front;
  if (!front || regions.length === 0) return { full, clean: full, regions };
  const frontAt = frontPlace(spec, front);
  const skinBytes = skin.map((c) => clamp01(c) * 255);
  const out = [0, 0, 0];
  /** The picture's colour at a place on the face (bytes). */
  const colourAt = (z: number, y: number): [number, number, number] => {
    const [px, py] = frontAt(z, y);
    const k = sampleImage(front, px, py, out);
    return [0, 1, 2].map(
      (c) =>
        (skinBytes[c] as number) +
        ((out[c] as number) - (skinBytes[c] as number)) * k,
    ) as [number, number, number];
  };
  const clean = new Uint8Array(full.data);
  const RING = 40;
  const local = isIllustrated(spec) ? faceSkin(spec, colourAt) : undefined;
  for (const region of regions) {
    const sampled = Array.from({ length: RING }, (_, i) => {
      const a = (i / RING) * Math.PI * 2;
      const z = region.z + Math.cos(a) * region.rz * 1.1;
      const y = region.y + Math.sin(a) * region.ry * 1.1;
      return { z, y, c: colourAt(z, y) };
    });
    const ring = local ? skinRing(sampled, region, local) : sampled;
    const rowFrom = Math.max(
      0,
      Math.floor((1 - (region.y + region.ry * 1.1)) * size) - 1,
    );
    const rowTo = Math.min(
      size - 1,
      Math.ceil((1 - (region.y - region.ry * 1.1)) * size) + 1,
    );
    for (let row = rowFrom; row <= rowTo; row++) {
      const y = Math.min(0.994, Math.max(0.004, 1 - (row + 0.5) / size));
      // The front's half of the columns: the head's columns run from the
      // back, so its face is the middle half.
      for (
        let column = Math.floor(size * 0.25);
        column < size * 0.75;
        column++
      ) {
        const angle = Math.PI + ((column + 0.5) / size) * Math.PI * 2;
        const [, , z] = surface.at(y, angle);
        const r = Math.hypot(
          (z - region.z) / region.rz,
          (y - region.y) / region.ry,
        );
        if (r >= 1) continue;
        let sum = 0;
        let red = 0;
        let green = 0;
        let blue = 0;
        for (const q of ring) {
          const d =
            ((z - q.z) / region.rz) ** 2 + ((y - q.y) / region.ry) ** 2 + 1e-4;
          const w = 1 / (d * d);
          sum += w;
          red += w * q.c[0];
          green += w * q.c[1];
          blue += w * q.c[2];
        }
        // Whole inside, feathered over the outer fifth of the ellipse.
        const mask = 1 - smoothstep(0.85, 1, r);
        const at = (row * size + column) * 4;
        for (const [c, v] of [red, green, blue].entries()) {
          const was = clean[at + c] as number;
          clean[at + c] = Math.round(was + (v / sum - was) * mask);
        }
      }
    }
  }
  return {
    full,
    clean: { width: size, height: size, data: clean },
    regions,
  };
}

// ── The illustrated hair ───────────────────────────────────────────────────

/** The colour the front picture's hair is, read where hair is at the top of
 *  the head (the median of a few places there, so a highlight or a parting
 *  does not tint it): what the cap, the locks and the tails are drawn in
 *  where no picture reaches. `fallback` where the picture has nothing there. */
export function hairColourOf(spec: AnimeHeadSpec, fallback: RGB): RGB {
  const { front } = spec;
  if (!front) return fallback;
  const place = frontPlace(spec, front);
  const out = [0, 0, 0];
  const found: number[][] = [[], [], []];
  for (const y of [0.74, 0.8, 0.86])
    for (const z of [-0.14, -0.07, 0, 0.07, 0.14]) {
      const [px, py] = place(z * spec.width, y);
      if (sampleImage(front, px, py, out) < 0.9) continue;
      for (let c = 0; c < 3; c++) (found[c] as number[]).push(out[c] as number);
    }
  if ((found[0] as number[]).length === 0) return fallback;
  const middle = (list: number[]): number => {
    const sorted = [...list].sort((a, b) => a - b);
    return (sorted[Math.floor(sorted.length / 2)] as number) / 255;
  };
  return [
    middle(found[0] as number[]),
    middle(found[1] as number[]),
    middle(found[2] as number[]),
  ];
}

/** The picture the illustrated hair is drawn with: the head's own picture
 *  (the same laying, the same columns and rows, so the hair the front picture
 *  has is on the cap where it is in the picture, and the side picture is on
 *  its sides) with `hair` where no picture reaches, and with each eye's place
 *  taken out (`hair` there too), so that nothing the cap or a lock shows is
 *  ever an eye. A `shoulder` cut's is also faded to `hair` toward the back
 *  (`fadeToBack`). */
export function bakeHairAtlas(
  spec: AnimeHeadSpec,
  surface: HeadSurface,
  hair: RGB,
  size = ATLAS,
): TextureAsset {
  const atlas = bakeHeadAtlas(spec, surface, hair, size);
  const bytes = hair.map((c) => clamp01(c) * 255);
  const k = Math.max(1, spec.eyes.size);
  for (const side of [-1, 1] as const) {
    const region = {
      z: side * spec.eyes.x * spec.width,
      y: spec.eyes.y,
      rz: 0.17 * k * spec.width,
      ry: 0.095 * k,
    };
    const rowFrom = Math.max(
      0,
      Math.floor((1 - (region.y + region.ry)) * size),
    );
    const rowTo = Math.min(
      size - 1,
      Math.ceil((1 - (region.y - region.ry)) * size),
    );
    for (let row = rowFrom; row <= rowTo; row++) {
      const y = Math.min(0.994, Math.max(0.004, 1 - (row + 0.5) / size));
      // The face's half of the columns.
      for (
        let column = Math.floor(size * 0.25);
        column < size * 0.75;
        column++
      ) {
        const angle = Math.PI + ((column + 0.5) / size) * Math.PI * 2;
        const [, , z] = surface.at(y, angle);
        const r = Math.hypot(
          (z - region.z) / region.rz,
          (y - region.y) / region.ry,
        );
        if (r >= 1) continue;
        const mask = 1 - smoothstep(0.85, 1, r);
        const at = (row * size + column) * 4;
        for (let c = 0; c < 3; c++) {
          const was = atlas.data[at + c] as number;
          atlas.data[at + c] = Math.round(
            was + ((bytes[c] as number) - was) * mask,
          );
        }
      }
    }
  }
  if (spec.hair === "shoulder") fadeToBack(atlas, bytes);
  return atlas;
}

/** Where a `shoulder` cut's cap gives way to the plain hair colour, by the
 *  angle from the face's middle and by height: at the sides and back where its
 *  sheet comes out from under the cap, and higher up at the middle of the back,
 *  where the side picture meets its own mirror image. */
const BACK_FADE = [
  { angle: [0.95, 1.55], y: [0.72, 0.92] },
  { angle: [2, 2.7], y: [0.9, 0.98] },
] as const;

/** The sheet and the locks over a `shoulder` cut's cap are plain `hair` where
 *  they leave it: the cap's picture is eased into the same colour there, so no
 *  line of the side picture ends at a rim. The front and the top of the crown
 *  stay as they are. */
function fadeToBack(atlas: TextureAsset, hair: readonly number[]): void {
  const { width, height, data } = atlas;
  for (let row = 0; row < height; row++) {
    const y = 1 - (row + 0.5) / height;
    for (let column = 0; column < width; column++) {
      // The columns run from the back: this is the angle from the front.
      const angle = Math.PI * Math.abs(1 - ((column + 0.5) / width) * 2);
      const weight = Math.max(
        ...BACK_FADE.map(
          (fade) =>
            smoothstep(fade.angle[0], fade.angle[1], angle) *
            (1 - smoothstep(fade.y[0], fade.y[1], y)),
        ),
      );
      if (weight <= 0) continue;
      const at = (row * width + column) * 4;
      for (let c = 0; c < 3; c++) {
        const was = data[at + c] as number;
        data[at + c] = Math.round(was + (item(hair, c) - was) * weight);
      }
    }
  }
}
