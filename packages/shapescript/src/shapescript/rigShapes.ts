// What a `rig` is drawn as when the script draws nothing itself: a person, a
// small round one, a robot, a cat and a bird, at the rig's own proportions.
//
// It is written as ShapeScript, the language's own lines with every number in
// place, and read by the same parser: so a default body is made, skinned,
// counted and refused exactly as one a script writes. No name is in it that a
// script could have given another meaning.
//
// The parts that bend are one `smoothUnion` in a `skinned` (a robot has none:
// it is rigid), and what keeps its shape (a head, an eye, a feather) is in
// an `attach` of its bone. Each part is some bone's, so that `bare "head"`
// leaves out a head and nothing else.

import * as THREE from "three";
import { at } from "./at";
import type { RigLayout } from "./rig";

type V3 = [number, number, number];
export type RigColor = readonly [number, number, number];

export interface RigPalette {
  /** Absent where the script has a colour or a material in force for it. */
  main?: RigColor;
  accent: RigColor;
  skin: RigColor;
}

/** The colours of a kind that names none. */
export function rigPalette(kind: RigLayout["kind"]): Required<RigPalette> {
  const skin: RigColor = [0.93, 0.72, 0.56];
  switch (kind) {
    case "humanoid":
    case "anime":
      return { main: [0.2, 0.46, 0.62], accent: [0.17, 0.19, 0.27], skin };
    case "chibi":
      return { main: [0.93, 0.42, 0.3], accent: [0.22, 0.27, 0.42], skin };
    case "robot":
      return { main: [0.86, 0.87, 0.84], accent: [0.95, 0.55, 0.16], skin };
    case "quadruped":
      return { main: [0.88, 0.55, 0.25], accent: [0.98, 0.93, 0.84], skin };
    case "bird":
      return { main: [0.24, 0.52, 0.74], accent: [0.97, 0.87, 0.68], skin };
  }
}

const INK: RigColor = [0.05, 0.045, 0.05];
const WHITE: RigColor = [1, 1, 1];
const PINK: RigColor = [0.9, 0.5, 0.5];
const STEEL: RigColor = [0.36, 0.38, 0.42];
const HAIR: RigColor = [0.25, 0.14, 0.09];
const BEAK: RigColor = [0.95, 0.6, 0.16];

/** A number as a script has it: never `1e-7`, which the language does not
 *  read. */
const written = (value: number): string => {
  const text = value.toFixed(6);
  return text.includes(".") ? text.replace(/\.?0+$/, "") || "0" : text;
};
const list = (values: readonly number[]): string =>
  values.map(written).join(" ");
const tint = (color: RigColor | undefined): string =>
  color ? ` color ${list(color)}` : "";

class Drawing {
  private readonly parts: string[] = [];
  private readonly tubes: string[] = [];
  private readonly attached = new Map<string, string[]>();
  private readonly joints: ReadonlyMap<string, V3>;

  constructor(
    readonly layout: RigLayout,
    private readonly bare: ReadonlySet<string>,
  ) {
    this.joints = new Map(
      layout.bones.map(({ name, at: place }) => [name, place]),
    );
  }

  /** A joint, moved by lengths of the kind's own units. */
  joint(name: string, x = 0, y = 0, z = 0): V3 {
    const place = this.joints.get(name) ?? this.layout.tips[name] ?? [0, 0, 0];
    const { scale } = this.layout;
    return [place[0] + x * scale, place[1] + y * scale, place[2] + z * scale];
  }

  /** A part of the body that bends, along two places or round one. */
  part(bone: string, places: V3[], radius: number, color?: RigColor): void {
    if (this.bare.has(bone)) return;
    const what = places.length > 1 ? "capsule" : "ball";
    this.parts.push(
      `${what} ${list(places.flat())} radius ${written(radius * this.layout.scale)}${tint(color)}`,
    );
  }

  /** A tail through its joints to `end`, as far as the first bare one: its
   *  last bone's part in another colour. */
  tail(
    joints: readonly string[],
    end: string,
    radius: number,
    color: RigColor,
  ): void {
    const bare = joints.findIndex((name) => this.bare.has(name));
    const places = [...joints, end].map((name) => this.joint(name));
    const drawn = bare < 0 ? places : places.slice(0, bare + 1);
    if (drawn.length < 2) return;
    const across = radius * this.layout.scale;
    const last = new THREE.Vector3(...at(drawn, drawn.length - 1));
    const from = new THREE.Vector3(...at(drawn, drawn.length - 2)).lerp(
      last,
      0.5,
    );
    this.tubes.push(
      [
        "tube {",
        "smooth 6",
        "sides 16",
        ...drawn.map(
          (place) => `point ${list(place)} radius ${written(across)}`,
        ),
        "}",
      ].join("\n"),
      // The tip: a little wider than the curve, and round at its end.
      [
        "smoothUnion {",
        "blend 0",
        "resolution 24",
        `color ${list(color)}`,
        `capsule ${list([...from.toArray(), ...last.toArray()])} radius ${written(across * 1.08)}`,
        "}",
      ].join("\n"),
    );
  }

  /** Lines of shapes on a bone, about its joint. */
  on(bone: string, ...lines: string[]): void {
    if (this.bare.has(bone)) return;
    const before = this.attached.get(bone);
    if (before) before.push(...lines);
    else this.attached.set(bone, [...lines]);
  }

  /** One shape, in the kind's own units. */
  shape(
    what: "sphere" | "cube" | "cylinder" | "cone",
    position: V3,
    size: V3,
    color?: RigColor,
    more = "",
  ): string {
    const { scale } = this.layout;
    const placed = (values: V3): string =>
      list(values.map((value) => value * scale));
    return [
      `${what} {`,
      `position ${placed(position)}`,
      `size ${placed(size)}`,
      // (They are small: an eye, a feather, a joint.)
      ...(what === "sphere" ? ["detail 20"] : []),
      //(An eye has none of the pattern of the coat about it.)
      ...(color ? [`color ${list(color)}`, "noise none", "grain none"] : []),
      ...(more ? [more] : []),
      "}",
    ].join("\n");
  }

  /** Balls joined into one, in the kind's own units. */
  blob(
    blend: number,
    resolution: number,
    balls: readonly (readonly [V3, number, RigColor?])[],
  ): string {
    const { scale } = this.layout;
    return [
      "smoothUnion {",
      `blend ${written(blend * scale)}`,
      `resolution ${resolution}`,
      ...balls.map(
        ([place, radius, color]) =>
          `ball ${list(place.map((value) => value * scale))} radius ${written(radius * scale)}${tint(color)}`,
      ),
      "}",
    ].join("\n");
  }

  source(blend: number, resolution: number, main: RigColor | undefined) {
    const color = main ? [`color ${list(main)}`] : [];
    return {
      skin:
        this.parts.length + this.tubes.length === 0
          ? ""
          : [
              ...color,
              ...(this.parts.length === 0
                ? []
                : [
                    "smoothUnion {",
                    `blend ${written(blend * this.layout.scale)}`,
                    `resolution ${resolution}`,
                    ...this.parts,
                    "}",
                  ]),
              ...this.tubes,
            ].join("\n"),
      attached: [...this.attached].map(([bone, lines]) => ({
        bone,
        source: [...color, ...lines].join("\n"),
      })),
    };
  }
}

/** The default shapes of a rig, as source: what is skinned (about the
 *  skeleton's own origin, "" for nothing), and what each bone carries. */
export interface RigSource {
  skin: string;
  attached: { bone: string; source: string }[];
}

const BOTH = [
  ["left", -1],
  ["right", 1],
] as const;

/** Two eyes with a glint in each. */
function eyes(
  d: Drawing,
  place: V3,
  size: V3,
  color: RigColor = INK,
): string[] {
  return BOTH.flatMap(([, z]) => [
    d.shape(
      "sphere",
      [place[0], place[1], z * place[2]],
      size,
      color,
      "roughness 0.15",
    ),
    d.shape(
      "sphere",
      [
        place[0] + size[0] * 0.42,
        place[1] + size[1] * 0.2,
        z * place[2] + size[2] * 0.12,
      ],
      [size[1] * 0.26, size[1] * 0.26, size[1] * 0.26],
      WHITE,
      "roughness 0.2",
    ),
  ]);
}

function person(d: Drawing, palette: RigPalette): RigSource {
  const chibi = d.layout.kind === "chibi";
  const { accent, skin, main } = palette;
  const { width: w, head: h } = d.layout.proportions;
  const r = (humanoid: number, small: number): number =>
    (chibi ? small : humanoid) * w;
  // Trousers, a shirt, and what shows of the person.
  const hip = r(0.06, 0.03);
  d.part(
    "hips",
    [d.joint("hips", 0, 0, -hip), d.joint("hips", 0, 0, hip)],
    r(0.11, 0.105),
    accent,
  );
  d.part("spine", [d.joint("spine"), d.joint("chest")], r(0.112, 0.112));
  const breast = chibi ? 0.03 : 0.09;
  d.part(
    "chest",
    [
      d.joint("chest", 0, breast, -r(0.07, 0.03)),
      d.joint("chest", 0, breast, r(0.07, 0.03)),
    ],
    r(0.115, 0.098),
  );
  d.part(
    "neck",
    [d.joint("neck", 0, -0.04), d.joint("head", 0, 0.03)],
    r(0.05, 0.045),
    skin,
  );
  for (const [side] of BOTH) {
    const [upper, fore, hand] = [
      `upper arm ${side}`,
      `forearm ${side}`,
      `hand ${side}`,
    ];
    const [thigh, shin, foot] = [
      `thigh ${side}`,
      `shin ${side}`,
      `foot ${side}`,
    ];
    d.part(upper, [d.joint(upper), d.joint(fore)], r(0.055, 0.046));
    d.part(fore, [d.joint(fore), d.joint(hand)], r(0.045, 0.042));
    d.part(hand, [d.joint(hand, 0, -0.03)], r(0.056, 0.05), skin);
    d.part(thigh, [d.joint(thigh), d.joint(shin)], r(0.075, 0.06), accent);
    d.part(shin, [d.joint(shin), d.joint(foot)], r(0.055, 0.052), accent);
    const ankle = chibi ? 0.06 : 0.08;
    const sole = chibi ? 0.045 : 0.05;
    // Shoes: they keep their shape, and stand with their soles at 0.
    d.on(
      foot,
      d.blob(0.03, 28, [
        [[-0.015, sole - ankle, 0], sole],
        [[chibi ? 0.05 : 0.075, sole - ankle, 0], sole],
        [[chibi ? 0.02 : 0.03, sole - ankle, 0], sole],
      ]),
    );
  }
  if (chibi)
    d.on(
      "head",
      d.blob(0.08, 36, [
        [[0, 0.24 * h, 0], 0.235 * h, skin],
        [[0.07 * h, 0.17 * h, -0.07 * h], 0.14 * h, skin],
        [[0.07 * h, 0.17 * h, 0.07 * h], 0.14 * h, skin],
      ]),
      // Hair, and a tuft that will not lie down.
      d.blob(0.05, 36, [
        [[-0.035 * h, 0.275 * h, 0], 0.245 * h, HAIR],
        [[0.11 * h, 0.4 * h, -0.07 * h], 0.1 * h, HAIR],
        [[0.12 * h, 0.4 * h, 0.06 * h], 0.11 * h, HAIR],
        [[-0.03 * h, 0.53 * h, 0.02 * h], 0.035 * h, HAIR],
      ]),
      ...eyes(
        d,
        [0.236 * h, 0.19 * h, 0.088 * h],
        [0.034 * h, 0.085 * h, 0.055 * h],
      ),
      ...BOTH.map(([, z]) =>
        d.shape(
          "sphere",
          [0.213 * h, 0.125 * h, z * 0.135 * h],
          [0.024 * h, 0.034 * h, 0.06 * h],
          PINK,
        ),
      ),
      d.shape(
        "sphere",
        [0.24 * h, 0.115 * h, 0],
        [0.016 * h, 0.016 * h, 0.04 * h],
        [0.6, 0.22, 0.2],
      ),
    );
  else
    d.on(
      "head",
      d.blob(0.06, 34, [
        [[0, 0.18 * h, 0], 0.125 * h, skin],
        [[0.03 * h, 0.11 * h, 0], 0.09 * h, skin],
        [[0.135 * h, 0.14 * h, 0], 0.014 * h, skin],
      ]),
      d.blob(0.03, 34, [
        [[-0.03 * h, 0.2 * h, 0], 0.13 * h, HAIR],
        [[0.055 * h, 0.265 * h, 0], 0.065 * h, HAIR],
      ]),
      ...eyes(
        d,
        [0.123 * h, 0.17 * h, 0.046 * h],
        [0.02 * h, 0.036 * h, 0.026 * h],
      ),
      d.shape(
        "sphere",
        [0.117 * h, 0.085 * h, 0],
        [0.012 * h, 0.012 * h, 0.05 * h],
        [0.6, 0.25, 0.22],
      ),
    );
  return d.source(chibi ? 0.035 : 0.04, chibi ? 60 : 84, main);
}

function robot(d: Drawing, { accent, main }: RigPalette): RigSource {
  const { width: w, head: h, body: b, legs: l, arms: a } = d.layout.proportions;
  const steel = (place: V3, size: V3): string =>
    d.shape("sphere", place, size, STEEL, "metallicity 0.6\nroughness 0.35");
  const pipe = (length: number, across: number): string =>
    d.shape(
      "cylinder",
      [0, -length / 2, 0],
      [across, length, across],
      STEEL,
      "metallicity 0.6\nroughness 0.35",
    );
  const glow = "glow 0.35 0.85 1\nroughness 0.2";
  d.on(
    "hips",
    d.shape("cube", [0, 0.03, 0], [0.24 * w, 0.12, 0.34 * w]),
    d.shape("cylinder", [0, 0.1, 0], [0.16 * w, 0.1 * b, 0.16 * w], STEEL),
  );
  d.on(
    "spine",
    d.shape("cylinder", [0, 0.06 * b, 0], [0.2 * w, 0.14 * b, 0.2 * w], STEEL),
  );
  d.on(
    "chest",
    d.shape("cube", [0, 0.13 * b, 0], [0.32 * w, 0.3 * b, 0.46 * w]),
    d.shape(
      "cube",
      [0.165 * w, 0.15 * b, 0],
      [0.02, 0.17 * b, 0.28 * w],
      accent,
    ),
    d.shape(
      "sphere",
      [0.175 * w, 0.17 * b, -0.07 * w],
      [0.03, 0.07, 0.07],
      [0.5, 0.9, 1],
      glow,
    ),
    ...[0, 1, 2].map((row) =>
      d.shape(
        "cube",
        [0.176 * w, (0.11 + 0.045 * row) * b, 0.065 * w],
        [0.012, 0.018, 0.08 * w],
        INK,
      ),
    ),
  );
  d.on(
    "neck",
    d.shape("cylinder", [0, 0.03, 0], [0.1 * w, 0.12, 0.1 * w], STEEL),
  );
  d.on(
    "head",
    d.shape("cube", [0, 0.14 * h, 0], [0.3 * h, 0.26 * h, 0.36 * h]),
    d.shape(
      "cube",
      [0.145 * h, 0.14 * h, 0],
      [0.03 * h, 0.17 * h, 0.3 * h],
      INK,
      "roughness 0.25",
    ),
    ...BOTH.flatMap(([, z]) => [
      d.shape(
        "sphere",
        [0.162 * h, 0.15 * h, z * 0.075 * h],
        [0.02 * h, 0.075 * h, 0.065 * h],
        [0.5, 0.9, 1],
        glow,
      ),
      d.shape(
        "cylinder",
        [0, 0.14 * h, z * 0.19 * h],
        [0.1 * h, 0.04 * h, 0.1 * h],
        accent,
        "orientation 0 0 0.5",
      ),
    ]),
    d.shape(
      "cylinder",
      [0, 0.305 * h, 0],
      [0.014 * h, 0.08 * h, 0.014 * h],
      STEEL,
    ),
    d.shape("sphere", [0, 0.35 * h, 0], [0.04 * h, 0.04 * h, 0.04 * h], accent),
  );
  for (const [side, z] of BOTH) {
    // (The arms rest a little out: their parts hang straight from each joint.)
    const along = (length: number): string =>
      [
        "group {",
        `orientation 0 0 ${written((z * 0.12) / Math.PI)}`,
        pipe(length, 0.075),
        d.shape("cylinder", [0, -length * 0.55, 0], [0.12, length * 0.6, 0.12]),
        "}",
      ].join("\n");
    d.on(
      `upper arm ${side}`,
      steel([0, 0, 0], [0.14, 0.14, 0.14]),
      along(0.27 * a),
    );
    d.on(
      `forearm ${side}`,
      steel([0, 0, 0], [0.11, 0.11, 0.11]),
      along(0.25 * a),
    );
    d.on(
      `hand ${side}`,
      steel([0, 0, 0], [0.09, 0.09, 0.09]),
      d.shape("cube", [0, -0.05, 0], [0.08, 0.05, 0.1], accent),
      ...[-1, 1].map((finger) =>
        d.shape("cube", [0, -0.1, finger * 0.035], [0.05, 0.07, 0.022], STEEL),
      ),
    );
    d.on(
      `thigh ${side}`,
      steel([0, 0, 0], [0.15, 0.15, 0.15]),
      pipe(0.3 * l, 0.085),
      d.shape("cylinder", [0, -0.14 * l, 0], [0.14, 0.18 * l, 0.14]),
    );
    d.on(
      `shin ${side}`,
      steel([0, 0, 0], [0.13, 0.13, 0.13]),
      pipe(0.3 * l, 0.075),
      d.shape("cylinder", [0, -0.17 * l, 0], [0.15, 0.18 * l, 0.15]),
    );
    d.on(
      `foot ${side}`,
      steel([0, 0, 0], [0.1, 0.1, 0.1]),
      d.shape("cube", [0.035, -0.06, 0], [0.27, 0.08, 0.17], accent),
    );
  }
  return d.source(0.02, 48, main);
}

function cat(d: Drawing, palette: RigPalette): RigSource {
  const { accent, main } = palette;
  const { width: w, head, ears, legs: l } = d.layout.proportions;
  const h = head * 1.2;
  const lean = Math.sqrt(w);
  d.part("hips", [d.joint("hips"), d.joint("hips", 0.06)], 0.128 * w);
  d.part("spine", [d.joint("hips", 0.08, 0.005), d.joint("chest")], 0.122 * w);
  d.part("chest", [d.joint("chest"), d.joint("chest", 0.1, 0)], 0.13 * w);
  d.part("chest", [d.joint("chest", 0.15, -0.015)], 0.085 * w, accent);
  d.part(
    "neck",
    [d.joint("chest", 0.13, 0.04), d.joint("head", -0.02)],
    0.082 * lean,
  );
  for (const end of ["front", "back"] as const)
    for (const [side] of BOTH) {
      const front = end === "front";
      const [thigh, shin, foot] = ["thigh", "shin", "foot"].map(
        (name) => `${name} ${end} ${side}`,
      ) as [string, string, string];
      d.part(
        thigh,
        [d.joint(thigh), d.joint(shin)],
        (front ? 0.06 : 0.074) * lean,
      );
      d.part(shin, [d.joint(shin), d.joint(foot)], 0.043 * lean);
      const [, height] = d.joint(foot);
      const down = height / d.layout.scale;
      const paw = 0.046 * lean;
      const toe = front ? 0.03 * l : 0.045 * l;
      d.part(
        foot,
        [d.joint(foot), d.joint(foot, toe * 0.5, paw - down)],
        0.038 * lean,
      );
      d.part(
        foot,
        [
          d.joint(foot, toe * 0.4, paw - down),
          d.joint(foot, toe + 0.02, paw - down),
        ],
        paw,
        accent,
      );
    }
  // The tail is drawn as one curve, with no knuckle at a joint.
  d.tail(["tail 1", "tail 2", "tail 3", "tail 4"], "tail", 0.04 * lean, accent);
  d.on(
    "head",
    d.blob(0.05, 36, [
      [[0.05 * h, 0.09 * h, 0], 0.15 * h],
      [[0.075 * h, 0.055 * h, -0.055 * h], 0.105 * h],
      [[0.075 * h, 0.055 * h, 0.055 * h], 0.105 * h],
      [[0.165 * h, 0.03 * h, -0.026 * h], 0.044 * h, accent],
      [[0.165 * h, 0.03 * h, 0.026 * h], 0.044 * h, accent],
      [[0.15 * h, 0.0, 0], 0.04 * h, accent],
    ]),
    ...eyes(
      d,
      [0.172 * h, 0.105 * h, 0.072 * h],
      [0.04 * h, 0.076 * h, 0.058 * h],
    ),
    d.shape(
      "sphere",
      [0.207 * h, 0.055 * h, 0],
      [0.02 * h, 0.02 * h, 0.03 * h],
      PINK,
      "roughness 0.4",
    ),
    // Ears: pointed, with the inside showing in front.
    ...BOTH.flatMap(([, z]) => [
      "group {",
      `position ${list([0.03 * h, 0.2 * h, z * 0.092 * h].map((each) => each * d.layout.scale))}`,
      `orientation 0.03 0 ${written(z * 0.1)}`,
      d.shape(
        "cone",
        [0, 0.05 * h * ears, 0],
        [0.065 * h, 0.15 * h * ears, 0.115 * h],
      ),
      d.shape(
        "cone",
        [0.014 * h, 0.042 * h * ears, 0],
        [0.05 * h, 0.112 * h * ears, 0.076 * h],
        PINK,
      ),
      "}",
    ]),
  );
  return d.source(0.035, 68, main);
}

function bird(d: Drawing, palette: RigPalette): RigSource {
  const { accent, main } = palette;
  const {
    width: w,
    head: h,
    body: b,
    wings: s,
    tail,
    legs: l,
  } = d.layout.proportions;
  const girth = w * Math.sqrt(b);
  d.part(
    "hips",
    [d.joint("hips", -0.06 * b, 0.02), d.joint("hips", 0.04 * b, 0.03)],
    0.125 * girth,
  );
  d.part(
    "chest",
    [d.joint("chest", -0.01, 0), d.joint("chest", 0.04 * b, 0.03 * b)],
    0.14 * girth,
  );
  d.part(
    "chest",
    [
      d.joint("chest", 0.075 * b, -0.02 * b),
      d.joint("chest", 0.085 * b, 0.05 * b),
    ],
    0.118 * girth,
    accent,
  );
  d.part(
    "neck",
    [d.joint("neck", -0.03 * b, -0.04 * b), d.joint("head", 0, 0.02)],
    0.085 * Math.sqrt(w),
  );
  d.on(
    "head",
    d.blob(0.03, 36, [
      [[0.015 * h, 0.085 * h, 0], 0.115 * h],
      [[0.06 * h, 0.06 * h, -0.03 * h], 0.072 * h, accent],
      [[0.06 * h, 0.06 * h, 0.03 * h], 0.072 * h, accent],
    ]),
    ...eyes(
      d,
      [0.09 * h, 0.11 * h, 0.064 * h],
      [0.03 * h, 0.042 * h, 0.03 * h],
    ),
    d.shape(
      "cone",
      [0.165 * h, 0.068 * h, 0],
      [0.05 * h, 0.09 * h, 0.06 * h],
      BEAK,
      "orientation 0.5\nroughness 0.4",
    ),
    // A crest
    d.shape(
      "sphere",
      [-0.05 * h, 0.2 * h, 0],
      [0.12 * h, 0.035 * h, 0.03 * h],
      undefined,
      "orientation 0.12",
    ),
  );
  d.on(
    "tail",
    ...[-1, 0, 1].map((feather) =>
      d.shape(
        "sphere",
        [
          -0.11 * tail,
          0.025 * tail - Math.abs(feather) * 0.004,
          feather * 0.028,
        ],
        [0.27 * tail, 0.018, 0.07],
        feather === 0 ? accent : undefined,
        `orientation 0.07 ${written(feather * 0.06)}`,
      ),
    ),
  );
  for (const [side, z] of BOTH) {
    const [thigh, shin, foot] = [
      `thigh ${side}`,
      `shin ${side}`,
      `foot ${side}`,
    ];
    // Wings, spread along z: three parts that overlap, with longer feathers
    // behind.
    const feather = (
      from: number,
      to: number,
      chord: number,
      back: number,
      color?: RigColor,
      drop = 0,
    ): string =>
      d.shape(
        "sphere",
        [-back, -drop, (z * s * (from + to)) / 2],
        [chord, 0.022, (to - from) * s],
        color,
      );
    d.on(
      `wing ${side}`,
      feather(-0.05, 0.2, 0.2, 0.02),
      feather(-0.02, 0.2, 0.17, 0.06, undefined, 0.006),
    );
    d.on(
      `forewing ${side}`,
      feather(-0.05, 0.2, 0.17, 0.02),
      feather(-0.03, 0.22, 0.14, 0.055, undefined, 0.006),
      // A pale band across it
      feather(0.02, 0.08, 0.15, 0.03, accent, -0.005),
    );
    d.on(
      `wingtip ${side}`,
      feather(-0.05, 0.24, 0.11, 0.02),
      feather(-0.04, 0.2, 0.09, 0.065, undefined, 0.005),
    );
    const leg = (from: string, to: string, across: number): void => {
      const a = new THREE.Vector3(...d.joint(from));
      const along = new THREE.Vector3(...d.joint(to)).sub(a);
      // (A tube's points are in the model's units already.)
      d.on(
        from,
        `tube {\ncolor ${list(BEAK)}\nsides 12\npoint 0 0 0 radius ${written(across * d.layout.scale)}\npoint ${list(along.toArray())} radius ${written(across * 0.85 * d.layout.scale)}\n}`,
        d.shape(
          "sphere",
          [0, 0, 0],
          [across * 2.1, across * 2.1, across * 2.1],
          BEAK,
        ),
      );
    };
    d.part(
      thigh,
      [d.joint(thigh), d.joint(thigh, -0.02 * l, -0.05 * l)],
      0.05 * Math.sqrt(w),
    );
    leg(thigh, shin, 0.018);
    leg(shin, foot, 0.015);
    d.on(
      foot,
      ...[-1, 0, 1].map((toe) =>
        d.shape(
          "sphere",
          [
            0.04 * Math.cos(toe * 0.5),
            0.012 - 0.03 * l,
            0.045 * Math.sin(toe * 0.5) * 1.6,
          ],
          [0.11, 0.024, 0.026],
          BEAK,
          `orientation 0 ${written(toe * 0.16)}`,
        ),
      ),
      d.shape(
        "sphere",
        [-0.03, 0.012 - 0.03 * l, 0],
        [0.06, 0.022, 0.024],
        BEAK,
      ),
      d.shape("sphere", [0, -0.004, 0], [0.034, 0.05, 0.034], BEAK),
    );
  }
  return d.source(0.04, 54, main);
}

/** The source of a rig's own shapes, less those of the bones in `bare`. */
export function rigSource(
  layout: RigLayout,
  palette: RigPalette,
  bare: ReadonlySet<string>,
): RigSource {
  const drawing = new Drawing(layout, bare);
  const draw = {
    humanoid: person,
    chibi: person,
    anime: person,
    robot,
    quadruped: cat,
    bird,
  };
  return draw[layout.kind](drawing, palette);
}
