// What a check says about pitfalls with Ani that still build, for a host that
// sees nothing but the check's plain text. Read from the parsed script (never
// changing it), and only for Ani: nothing here holds for another avatar.

import { parseShapeScript } from "@gui-chat-plugin/shapescript";
import { ANI_AVATAR } from "./ani";
import { LIBRARY_ANI_ID } from "./libraryAni";
import { isVerifiedRef } from "./motionEquivalence";

type VrmNode = Extract<
  ReturnType<typeof parseShapeScript>[number],
  { type: "vrm" }
>;
type Value = NonNullable<VrmNode["motion"]>["speed"];

/** A number written as one (or negated); null for anything worked out. */
function literal(value: Value): number | null {
  if (value?.type === "number") return value.value;
  if (value?.type !== "unary" || value.operator !== "-") return null;
  const operand = literal(value.operand);
  return operand === null ? null : -operand;
}

function vrmsIn(value: unknown): VrmNode[] {
  if (!value || typeof value !== "object") return [];
  if ((value as { type?: unknown }).type === "vrm") return [value as VrmNode];
  return Object.values(value).flatMap(vrmsIn);
}

const isAni = ({ name }: VrmNode): boolean =>
  name === ANI_AVATAR || name.startsWith(`avatars/${LIBRARY_ANI_ID}/`);

/** The bone example that brings her arms down from the T pose, for a scene
 *  of 8 seconds. */
export const ARMS_DOWN = [
  'gesture bone "leftUpperArm" start 0 duration 8 blend 0 {',
  "    key 0 orientation 0.44 0 0",
  "}",
  'gesture bone "rightUpperArm" start 0 duration 8 blend 0 {',
  "    key 0 orientation -0.44 0 0",
  "}",
].join("\n");

/** Whether an upper arm is turned far enough the way that raises it. */
const raises = (node: VrmNode, bone: string, sign: number): boolean =>
  (node.gestures ?? []).some(
    (gesture) =>
      gesture.bone === bone &&
      gesture.keys.some(
        (key) => (literal(key.orientation?.[0]) ?? 0) * sign > 0.25,
      ),
  );

const moves = (node: VrmNode, side: "left" | "right"): boolean =>
  (node.gestures ?? []).some(({ bone }) => bone === `${side}UpperArm`) ||
  (node.reach ?? []).some((reach) => reach.side === side);

/** The arms' advice for all of a script's Ani, with the example written once
 *  however many of them need it. */
function armAdvice(anis: VrmNode[]): string[] {
  const overhead = (node: VrmNode): boolean =>
    raises(node, "leftUpperArm", -1) && raises(node, "rightUpperArm", 1);
  const resting = (node: VrmNode): boolean =>
    !overhead(node) &&
    !node.motion &&
    !node.dance &&
    !node.gestures?.some((g) => g.kind === "idle") &&
    !(moves(node, "left") && moves(node, "right"));
  const said = [
    ...(anis.some(overhead)
      ? [
          "These upper-arm rolls (left negative, right positive) raise BOTH of Ani's arms above her head if they apply at the same time (at different times, one arm at a time). Check that this is what you meant.",
        ]
      : []),
    ...(anis.some(resting)
      ? [
          "Without a `motion` or `dance`, an arm of Ani's that no gesture or `reach` is moving rests in the T pose.",
        ]
      : []),
  ];
  return said.length
    ? [
        ...said,
        `If you meant arms at her sides, this goes inside her \`vrm\` block (8 is the seconds it lasts: set your scene's):\n${ARMS_DOWN}\nA \`reach\` or later gesture lays over this; look at frames or the user's view to check.`,
      ]
    : [];
}

function talkAdvice(node: VrmNode, spoken: boolean): string[] {
  const fast =
    node.motion?.name === "Talk.vrma" &&
    (literal(node.motion.speed) ?? 1) > 1.2;
  const silent =
    !spoken &&
    (node.face?.keys ?? []).some((key) => key.mouth && key.mouth !== "rest");
  return [
    ...(fast
      ? [
          "A higher `speed` plays `Talk.vrma`'s gestures at a faster tempo (not larger). For calm speech do not use `Talk.vrma`, even at `speed 1`: take the `motion` out and keep her still with relaxed arms, a blink, a small smile and `gaze camera` (the guide's `dialogue` example). Keep it only where expressive gesturing is meant.",
        ]
      : []),
    ...(silent
      ? [
          'Mouth keys make no sound. If the user wants speech heard, use a root `dialogue` (YomiScript) with the actual recording as `audio "…"` and a kana `reading`; do not fall back to the browser voice (`speech device`) without permission.',
        ]
      : []),
  ];
}

/** Only for the case the hurdle was tried in: one Ani whose motion numbers are
 *  known, at the root, where nothing moves, turns or scales her. */
function leapAdvice(
  nodes: ReturnType<typeof parseShapeScript>,
  vrms: VrmNode[],
): string[] {
  const [node] = vrms;
  if (vrms.length !== 1 || !node || node.motion?.name !== "Leap.vrma")
    return [];
  if (node.name !== ANI_AVATAR && !isVerifiedRef(node.name)) return [];
  const at = nodes.indexOf(node);
  const { position, orientation, rotation, size } = node.properties;
  if (at < 0 || position || orientation || rotation || size) return [];
  if (
    nodes.slice(0, at).some(({ type }) => /translate|rotate|scale/.test(type))
  )
    return [];
  const speed = node.motion.speed ? literal(node.motion.speed) : 1;
  const repeat = node.motion.repeat ? literal(node.motion.repeat) : 1;
  if ((speed !== 1 && speed !== 0.5) || repeat !== 1) return [];
  return [
    'Leap timing for this default placement: the apex is about 0.8 s at speed 1, 1.6 s at speed 0.5. A hurdle tested at speed 0.5 (do not guess a place such as z 1.0):\ncube {\n    name "hurdle"\n    size 1.2 0.28 0.05\n    position 0 0.14 0.09\n}\nThese numbers do not hold if she is moved, turned, scaled or repeated.',
  ];
}

/** The advice for a script that built, one paragraph each. `speaks` says a
 *  recording is still to be written into it (a `// @yomi` line). */
export function aniAdvice(script: string, speaks = false): string[] {
  const nodes = parseShapeScript(script);
  const vrms = vrmsIn(nodes);
  const spoken = speaks || nodes.some(({ type }) => type === "dialogue");
  const anis = vrms.filter(isAni);
  // Each paragraph is a fixed text said once, so the whole stays short however
  // many Ani a script places.
  return [
    ...armAdvice(anis),
    ...new Set(anis.flatMap((node) => talkAdvice(node, spoken))),
    ...leapAdvice(nodes, vrms),
  ];
}
