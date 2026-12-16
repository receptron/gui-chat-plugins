// The bones an `anime` rig has besides a person's seventeen: two in each
// finger, a line of five in each twin tail, and a ring of lines round the
// waist that a skirt hangs from. Worked out from where the body's own bones
// rest, in the layout's units before it is scaled (`rig.ts`), so that every
// proportion carries them with it. Its shapes are in `anime.ts`.

import type { RigBone, RigProportions } from "./rig";

type V3 = [number, number, number];

/** The head's own units: chin to crown is 1, the chin at y 0, the face to
 *  +x. Where the head bone's joint is in them. */
export const HEAD_PIVOT: V3 = [-0.06, 0.08, 0];

/** The fingers, from the thumb: where each knuckle is across the hand (a
 *  share of its width, toward the thumb), and its length against the
 *  middle finger's. */
export const FINGERS = [
  { name: "thumb", across: 1.05, length: 0.78 },
  { name: "index", across: 0.62, length: 0.92 },
  { name: "middle", across: 0.2, length: 1 },
  { name: "ring", across: -0.22, length: 0.94 },
  { name: "little", across: -0.6, length: 0.76 },
] as const;

/** A hand's length, wrist to fingertip, in the layout's units. */
export const ANIME_HAND = 0.145;

/** The skirt's lines round the waist. */
export const SKIRT_STRANDS = 10;
/** The joints down each twin tail, the last its tip. */
export const TAIL_JOINTS = 5;

/** Whether a bone of an anime rig is one its `sway`s swing (a twin tail's or
 *  the skirt's), which no clip or dance moves. */
export function animeSwings(name: string): boolean {
  return /^(twin tail (left|right) |skirt \d+( |$))/.test(name);
}

const SIDES = [
  ["left", -1],
  ["right", 1],
] as const;

const add = (a: V3, b: V3, k = 1): V3 => [
  a[0] + b[0] * k,
  a[1] + b[1] * k,
  a[2] + b[2] * k,
];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** A hand's frame at rest: along it, towards its thumb, and out of its
 *  palm. */
export function handFrame(
  elbow: V3,
  wrist: V3,
  z: number,
): { along: V3; thumb: V3; palm: V3 } {
  const along = unit([
    wrist[0] - elbow[0],
    wrist[1] - elbow[1],
    wrist[2] - elbow[2],
  ]);
  // The thumb is forward, the palm towards the body.
  const palm = unit(cross([1, 0, 0], along).map((each) => each * z) as V3);
  const thumb = unit(cross(along, palm).map((each) => each * z) as V3);
  return { along, thumb, palm };
}

/** Where a finger's joints rest (knuckle, middle, tip), in the hand's
 *  units of `size` (the middle finger's length plus the palm's). */
export function fingerJoints(
  wrist: V3,
  frame: { along: V3; thumb: V3; palm: V3 },
  finger: (typeof FINGERS)[number],
  size: number,
): [V3, V3, V3] {
  const { along, thumb, palm } = frame;
  const palmLength = 0.46 * size;
  const width = 0.36 * size;
  const length = 0.5 * size * finger.length;
  if (finger.name === "thumb") {
    const knuckle = add(
      add(add(wrist, along, 0.16 * size), thumb, 0.17 * size),
      palm,
      0.05 * size,
    );
    const way = unit(add(add(along, thumb, 0.55), palm, 0.35));
    const middle = add(knuckle, way, length * 0.5);
    const bend = unit(add(add(along, thumb, 0.1), palm, 0.75));
    return [knuckle, middle, add(middle, bend, length * 0.48)];
  }
  const spread = finger.across * 0.08;
  const knuckle = add(
    add(wrist, along, palmLength + Math.abs(finger.across) * -0.03 * size),
    thumb,
    (width / 2) * finger.across * 0.85,
  );
  // A hand at rest: each finger a little bent, toward the palm.
  const way = unit(add(add(along, thumb, spread), palm, 0.42));
  const middle = add(knuckle, way, length * 0.55);
  const bend = unit(add(add(along, thumb, spread), palm, 1.1));
  return [knuckle, middle, add(middle, bend, length * 0.47)];
}

/** Add an anime figure's own bones to a person's. */
export function animeBones(
  bones: RigBone[],
  tips: Record<string, V3>,
  p: RigProportions,
): void {
  const place = (name: string): V3 =>
    bones.find((bone) => bone.name === name)?.at ?? [0, 0, 0];
  for (const [side, z] of SIDES) {
    const elbow = place(`forearm ${side}`);
    const wrist = place(`hand ${side}`);
    const frame = handFrame(elbow, wrist, z);
    const size = ANIME_HAND * p.arms;
    for (const finger of FINGERS) {
      const [knuckle, middle, tip] = fingerJoints(wrist, frame, finger, size);
      const first = `${finger.name} ${side} 1`;
      const second = `${finger.name} ${side} 2`;
      bones.push(
        { name: first, parent: `hand ${side}`, at: knuckle },
        { name: second, parent: first, at: middle },
      );
      tips[second] = tip;
    }
  }
  // Twin tails, tied high at the back of the head.
  const head = place("head");
  const crown = tips["head"] ?? head;
  const unitH = (crown[1] - head[1]) / (1 - HEAD_PIVOT[1]);
  const inHead = ([x, y, z]: V3): V3 => [
    head[0] + (x - HEAD_PIVOT[0]) * unitH,
    head[1] + (y - HEAD_PIVOT[1]) * unitH,
    head[2] + z * unitH,
  ];
  for (const [side, z] of SIDES) {
    let at = inHead([-0.2, 0.84, z * 0.37]);
    // Out and a little up from the tie, over in an arc, and down: each turn
    // from one bone to the next under a third of a turn, so it hangs as a
    // curve and not a kinked pipe.
    const steps: V3[] = [
      [-0.08, 0.04, z * 0.3],
      [-0.07, -0.3, z * 0.2],
      [-0.04, -0.44, z * 0.05],
      [0.01, -0.44, -z * 0.03],
    ];
    for (let joint = 0; joint < TAIL_JOINTS; joint++) {
      const name =
        joint === TAIL_JOINTS - 1
          ? `twin tail ${side} tip`
          : `twin tail ${side} ${joint + 1}`;
      bones.push({
        name,
        parent:
          joint === 0 ? "head" : (bones[bones.length - 1] as RigBone).name,
        at,
      });
      const step = steps[joint];
      // (`hairLength`: how far it hangs, the bones past the first turn out
      // of the tie longer or shorter; the sway on them is the same.)
      if (step)
        at = add(at, step, unitH * p.head * (joint >= 1 ? p.hairLength : 1));
    }
  }
  // The skirt: lines from the waist down past the hips, flaring out.
  const waist = place("spine");
  const hips = place("hips");
  const width = p.width;
  for (let strand = 0; strand < SKIRT_STRANDS; strand++) {
    const angle = ((strand + 0.5) / SKIRT_STRANDS) * Math.PI * 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const ring = (radius: number, y: number, x = 0): V3 => [
      c * radius * (c > 0 ? 0.84 : 0.95) * width + x,
      y,
      s * radius * width,
    ];
    const top = waist[1] - 0.02;
    const drop = (top - hips[1]) * 2.2 + 0.1 * p.legs;
    bones.push(
      { name: `skirt ${strand + 1}`, parent: "hips", at: ring(0.12, top) },
      {
        name: `skirt ${strand + 1} 2`,
        parent: `skirt ${strand + 1}`,
        at: ring(0.17, top - drop * 0.45),
      },
      {
        name: `skirt ${strand + 1} tip`,
        parent: `skirt ${strand + 1} 2`,
        at: ring(0.245, top - drop),
      },
    );
  }
}

/** What an anime face may show (`face { key … expression NAME }`). */
export const ANIME_EXPRESSIONS = [
  "calm",
  "smile",
  "happy",
  "grin",
  "surprised",
  "sad",
  "angry",
] as const;
/** The mouth's shapes for speech: the five vowels, closed (`n`), and
 *  `rest` for the expression's own. */
export const ANIME_MOUTHS = ["rest", "n", "a", "i", "u", "e", "o"] as const;
/** What the hands may do. */
export const ANIME_GESTURES = [
  "relaxed",
  "open",
  "fist",
  "peace",
  "point",
] as const;
