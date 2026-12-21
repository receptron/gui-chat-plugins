// A `vrm`'s `face`: the keys of a `rig`'s, played on the model's own VRM
// expressions. The weights are a function of the time alone, so a seek gives
// the same face in whatever order it is reached. The loader (`./vrm`) gives
// each instance its `VrmExpressions`; nothing here needs `@pixiv/three-vrm`.
import type * as THREE from "three";
import type { MouthKey } from "./dialogue";
import type { PoseEffect } from "./pose";

/** The names a `vrm`'s `key … expression` takes. */
export const VRM_FACE_EXPRESSIONS = [
  "neutral",
  "happy",
  "smile",
  "relaxed",
  "sad",
  "angry",
  "surprised",
] as const;

const MOUTHS: Readonly<Record<string, string>> = {
  a: "aa",
  i: "ih",
  u: "ou",
  e: "ee",
  o: "oh",
};

/** The VRM expressions a `face` writes. It leaves every other one alone. */
export const VRM_FACE_PRESETS: readonly string[] = [
  "neutral",
  "happy",
  "smile",
  "relaxed",
  "sad",
  "angry",
  "surprised",
  ...Object.values(MOUTHS),
  "blink",
  "blinkLeft",
  "blinkRight",
];

/** One instance's expressions: its own morph weights and materials. */
export interface VrmExpressions {
  /** Whether the model has this expression, with something for it to move. */
  has(name: string): boolean;
  isBinary?(name: string): boolean;
  /** Set each of `VRM_FACE_PRESETS` (0 where not given) and apply them, with
   *  the model's own `isBinary` and overrides. */
  set(weights: ReadonlyMap<string, number>): void;
  /** Present where the model's `lookAt.type` is `expression`, with something
   *  to move: its eyes are turned by expressions, not by bones. */
  lookAt?: VrmExpressionLookAt;
}

/** The `lookLeft`, `lookRight`, `lookUp` and `lookDown` of one instance. A
 *  `gaze` writes these and nothing else (`vrmGaze.ts`). */
export interface VrmExpressionLookAt {
  /** From the head bone to where the model looks from, in the bone's space. */
  offset: THREE.Vector3;
  /** Which of the four the model has nothing for. */
  missing: readonly string[];
  /** Look `yaw` radians to the model's left and `pitch` up, through the file's
   *  range maps, showing `yawShare` and `pitchShare` (0 to 1) of each. All
   *  four are set, so nothing is left of an earlier look. */
  set(yaw: number, pitch: number, yawShare: number, pitchShare: number): void;
}

// A registered symbol, so that the `./vrm` bundle and the core's agree.
const EXPRESSIONS = Symbol.for("shapescript.vrmExpressions");
type Faced = THREE.Object3D & { [EXPRESSIONS]?: VrmExpressions };

export function setVrmExpressions(
  instance: THREE.Object3D,
  expressions: VrmExpressions,
): void {
  (instance as Faced)[EXPRESSIONS] = expressions;
}

export function vrmExpressionsOf(
  instance: THREE.Object3D,
): VrmExpressions | undefined {
  return (instance as Faced)[EXPRESSIONS];
}

export interface VrmFaceKey {
  seconds: number;
  expression?: string;
  /** How much of the expression, 0 to 1; 1 if not said. */
  expressionWeight?: number;
  mouth?: string;
  /** How far the mouth opens, 0 to 1; 1 if not said. */
  mouthWeight?: number;
  wink?: "left" | "right";
  blink?: true;
}

export interface VrmFacePlan {
  keys: readonly VrmFaceKey[];
  /** Seconds between automatic blinks, about; 0 for none. */
  every: number;
  /** What sets one instance's automatic blinks apart from another's. */
  seed: number;
  /** The `dialogue` lines of the instance's `name`, none overlapping: within
   *  one, the mouth is its keys' alone. */
  lines?: readonly {
    start: number;
    end: number;
    keys: readonly MouthKey[];
  }[];
  /** No `face` is written: the lines are all there is to show. */
  linesOnly?: boolean;
}

const FADE = 0.1; // seconds from one expression or mouth to the next
const LIP_FADE = 0.05; // within a line, and out of it: syllables are short
const SHUT = 0.05; // seconds to close an eye
const OPEN = 0.08; // and to open it
const BLINK_HELD = 0.07;
const WINK_HELD = 0.45;

type Weights = ReadonlyMap<string, number>;

const smooth = (x: number): number => {
  const at = Math.min(1, Math.max(0, x));
  return at * at * (3 - 2 * at);
};

/** How shut an eye is `since` seconds after a blink or a wink began. */
const shut = (since: number, held: number): number => {
  if (since < 0) return 0;
  if (since < SHUT + held) return smooth(since / SHUT);
  return 1 - smooth((since - SHUT - held) / OPEN);
};

function blend(from: Weights, to: Weights, share: number): Weights {
  if (share >= 1) return to;
  const out = new Map<string, number>();
  for (const name of new Set([...from.keys(), ...to.keys()])) {
    const start = from.get(name) ?? 0;
    out.set(name, start + ((to.get(name) ?? 0) - start) * share);
  }
  return out;
}

/** A channel that holds each value until the next, fading between them over
 *  the next one's own time (`FADE` if it has none). A value at time 0 is there
 *  from the start. */
function held(
  keys: readonly (readonly [number, Weights, number?])[],
  time: number,
): Weights {
  let from: Weights = new Map();
  let to: Weights = from;
  let since = -Infinity;
  let fade = FADE;
  for (const [at, value, over = FADE] of keys) {
    if (at > time) break;
    from = blend(from, to, smooth((at - since) / fade));
    to = value;
    fade = over;
    since = at > 0 ? at : -Infinity;
  }
  return blend(from, to, smooth((time - since) / fade));
}

/** The `index`th automatic blink: each gap a little different, the same at
 *  every build and worked out without the ones before it. */
function autoBlink(every: number, seed: number, index: number): number {
  const noise = Math.sin((index + 1) * 12.9898 + seed * 78.233) * 43758.5453;
  return every * (index + 0.55 + 0.4 * (noise - Math.floor(noise) - 0.5));
}

/** The face of one instance, as something that moves on the model's timeline.
 *  What the model has no expression for is said through `warn` and left out;
 *  without any `expressions` (a stand-in) nothing is shown. `end` covers the
 *  `lines` and a second after them. */
export function vrmFaceEffect(
  expressions: VrmExpressions | undefined,
  plan: VrmFacePlan,
  warn: (message: string) => void,
): PoseEffect & { last: number } {
  const keys = [...plan.keys].sort((a, b) => a.seconds - b.seconds);
  const last = Math.max(0, ...keys.map((key) => key.seconds));
  const lines = plan.lines ?? [];
  const said = lines.length
    ? Math.max(...lines.map((line) => line.end)) + 1
    : 0;
  const end = Math.max(plan.linesOnly ? 0 : Math.max(6, last + 2), said);
  if (!expressions) {
    warn(
      plan.linesOnly
        ? "has no VRM expressions, so its `dialogue` moves no mouth"
        : "has no VRM expressions, so its `face` is not shown",
    );
    return { last, end, seek: () => {} };
  }
  const has = (name: string): boolean => expressions.has(name);
  const need = (name: string, of = "face"): void => {
    if (!has(name))
      warn(
        `has no \`${name}\` expression, so that part of its \`${of}\` is not shown`,
      );
  };
  const one = (name: string, weight = 1): Weights => new Map([[name, weight]]);
  const expression = (name: string, weight = 1): Weights => {
    // Every weight at 0 is neutral, so a model needs nothing for it.
    if (name === "neutral") return has(name) ? one(name, weight) : new Map();
    // A gentle smile for older models with a continuous happy expression.
    if (
      name === "relaxed" &&
      !has(name) &&
      has("happy") &&
      !expressions.isBinary?.("happy")
    )
      return one("happy", 0.3 * weight);
    // VRM has no `smile` preset: a model's own, or half of `happy`.
    if (name === "smile" && !has(name)) {
      need("happy");
      return one("happy", 0.5 * weight);
    }
    need(name);
    return one(name, weight);
  };
  const mouth = (name: string, weight = 1, of = "face"): Weights => {
    const preset = MOUTHS[name];
    if (!preset) return new Map(); // `rest` and `n`: closed
    need(preset, of);
    return one(preset, weight);
  };
  const expressionKeys = keys.flatMap((key) =>
    key.expression
      ? [
          [
            key.seconds,
            expression(key.expression, key.expressionWeight),
          ] as const,
        ]
      : [],
  );
  const ownMouths = keys.flatMap((key) =>
    key.mouth
      ? [[key.seconds, mouth(key.mouth, key.mouthWeight)] as const]
      : [],
  );
  const inLine = (time: number): boolean =>
    lines.some((line) => time >= line.start - 1e-9 && time < line.end - 1e-9);
  // A line's keys in place of the face's own, which come back after it.
  const mouthKeys: (readonly [number, Weights, number?])[] = [
    ...ownMouths.filter(([at]) => !inLine(at)),
    ...lines.flatMap((line) => [
      ...line.keys.map(
        (key) => [key.time, mouth(key.name, 1, "dialogue"), LIP_FADE] as const,
      ),
      ...(inLine(line.end)
        ? []
        : [
            [
              line.end,
              ownMouths.filter(([at]) => at <= line.end + 1e-9).at(-1)?.[1] ??
                new Map<string, number>(),
              LIP_FADE,
            ] as const,
          ]),
    ]),
  ].sort((a, b) => a[0] - b[0]);
  const blinks = keys.filter((key) => key.blink).map((key) => key.seconds);
  const winks = keys.filter((key) => key.wink);
  const paired = !has("blink") && has("blinkLeft") && has("blinkRight");
  if ((plan.every > 0 || blinks.length > 0) && !paired) need("blink");
  for (const key of winks)
    need(key.wink === "left" ? "blinkLeft" : "blinkRight");

  return {
    last,
    end,
    seek(time, duration) {
      const weights = new Map([
        ...held(expressionKeys, time),
        ...held(mouthKeys, time),
      ]);
      let blink = 0;
      for (const at of blinks)
        blink = Math.max(blink, shut(time - at, BLINK_HELD));
      if (plan.every > 0) {
        const near = Math.floor(time / plan.every);
        for (let index = Math.max(0, near - 1); index <= near; index++) {
          const at = autoBlink(plan.every, plan.seed, index);
          // (None so late that the loop would cut it off.)
          if (at < duration - 0.25)
            blink = Math.max(blink, shut(time - at, BLINK_HELD));
        }
      }
      if (paired) {
        weights.set("blinkLeft", blink);
        weights.set("blinkRight", blink);
      } else weights.set("blink", blink);
      for (const key of winks) {
        const name = key.wink === "left" ? "blinkLeft" : "blinkRight";
        // (Over a blink, only what the blink has not closed already.)
        const more = shut(time - key.seconds, WINK_HELD) - (paired ? 0 : blink);
        weights.set(name, Math.max(weights.get(name) ?? 0, more));
      }
      expressions.set(weights);
    },
  };
}
