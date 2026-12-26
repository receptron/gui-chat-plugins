// The fixed set of a blind review (VISION-PLAN.md, stage 5): 20 deliberate
// regressions, as scripts. Five small scenes, each with a brief, and each
// broken four ways: its shadow lost, its subject out of the frame, its
// lighting flat, its highlight clipped. A reviewer who is shown an intact
// scene and its regression as sheets A and B, in an order they are not told,
// should pick the intact one: at least 18 times of the 20.
//
// A scene is a function of the parts a regression changes, so a regression
// is the intact scene with one part written otherwise, and nothing else.
// test/test_cli_blind_review.ts holds the set to that; scripts/blind-review.ts
// draws it for reviewers and scores their answers.

export const REGRESSIONS = [
  "lost-shadow",
  "subject-out-of-frame",
  "flat-lighting",
  "clipped-highlight",
] as const;
export type Regression = (typeof REGRESSIONS)[number];

export interface BlindCase {
  /** `<scene>-<regression>`. Never shown to a reviewer. */
  id: string;
  scene: string;
  regression: Regression;
  /** What the scene is for: the same for the four regressions of a scene,
   *  so that it does not say which this one is. */
  brief: string;
  intact: string;
  regressed: string;
}

/** The parts of a scene a regression writes otherwise. */
interface Parts {
  /** A line of the key light: `shadow true`, or nothing. */
  shadow: string;
  /** The key light's intensity. */
  key: number;
  /** Every light, in place of the ambient, the key and the fill. */
  lights?: string;
  /** Where the camera is and looks, or where the subject goes. */
  framing: string;
}

interface SceneSpec {
  name: string;
  brief: string;
  intact: Parts;
  /** The framing that loses the subject, the key that clips, and the one
   *  ambient light that flattens. */
  lost: string;
  clipped: number;
  flat: string;
  script: (parts: Parts, lights: string) => string;
}

const lightsOf = (parts: Parts, fill: string): string =>
  parts.lights ??
  `light { color .28 }
light {
  orientation 0 .2 .2
  color 1 .95 .85 ${parts.key}
${parts.shadow}
}
light {
  orientation 0 -.3 .1
  color ${fill}
}`;

const SCENES: SceneSpec[] = [
  {
    name: "ball",
    brief:
      "A red ball rolls from left to right across a sunlit floor, past a blue post. The ball is the subject: it should be in view through the whole move, sit on the floor, look round under a clear sun, and keep its red.",
    intact: {
      shadow: "  shadow true",
      key: 1.1,
      framing: "key 2 position 2 .6 0",
    },
    lost: "key 2 position 11 .6 0",
    clipped: 3.5,
    flat: "light { color .6 }",
    script: (parts, lights) => `background .5 .64 .8
camera {
  position 4 3 7
  target 0 .6 0
  fov .25
}
${lights}
cube {
  position 0 -.1 0
  size 14 .2 14
  color .46 .5 .44
  roughness .9
}
animate {
  key 0 position -2 .6 0
  ${parts.framing}
  sphere {
    name "ball"
    size 1.2
    color .8 .16 .12
    roughness .35
  }
}
cylinder {
  position -1 .75 -2
  size .5 1.5 .5
  color .2 .4 .7
}
`,
  },
  {
    name: "vase",
    brief:
      "A product shot: a green vase on a wooden table, turning on the spot as the camera moves slowly round it. The vase is the subject: it should stay in the picture, stand on the table, show its form under a light from one side, and keep its glaze from burning out.",
    intact: {
      shadow: "  shadow true",
      key: 1.2,
      framing: "key 3 position 3.2 2.4 3.6 target 0 1.5 0",
    },
    lost: "key 3 position 3.2 2.4 3.6 target 5.5 3.6 0",
    clipped: 3.8,
    flat: "light { color .6 }",
    script: (parts, lights) => `background .2 .2 .24
camera {
  ease smooth
  key 0 position -3.2 2.4 3.6 target 0 1.5 0
  ${parts.framing}
  fov .22
}
${lights}
cube {
  position 0 .45 0
  size 3 .1 2
  color .5 .34 .2
  roughness .7
}
for i in 0 to 3 {
  cube {
    position (1.3 * (2 * (i % 2) - 1)) .2 (.8 * (2 * floor(i / 2) - 1))
    size .12 .4 .12
    color .4 .27 .16
  }
}
animate {
  key 0 orientation 0 0 0
  key 3 orientation 0 .5 0
  sphere {
    name "vase"
    position 0 .95 0
    size .9
    color .16 .5 .36
    roughness .25
  }
  cylinder {
    position 0 1.5 0
    size .34 .6 .34
    color .16 .5 .36
    roughness .25
  }
  cylinder {
    position 0 1.82 0
    size .5 .06 .5
    color .16 .5 .36
    roughness .25
  }
  cube {
    position .5 1.2 0
    size .3 .12 .12
    color .16 .5 .36
    roughness .25
  }
}
cube {
  position .95 .6 .45
  size .5 .2 .36
  color .75 .7 .6
  roughness .8
}
`,
  },
  {
    name: "lift",
    brief:
      "A yellow lift climbs the side of a grey tower, from the ground to the roof, in afternoon sun. The lift is the subject: it should be seen all the way up, and the tower should stand on its ground, show its two lit and shaded sides apart, and keep the detail of its sunlit face.",
    intact: {
      shadow: "  shadow true",
      key: 1.15,
      framing: "position 9 4 11\n  target 0 3 0",
    },
    lost: "position 9 4 11\n  target 0 -3.4 0",
    clipped: 3.5,
    flat: "light { color .6 }",
    script: (parts, lights) => `background .56 .7 .86
camera {
  ${parts.framing}
  fov .25
}
${lights}
cube {
  position 0 -.1 0
  size 30 .2 30
  color .4 .46 .36
  roughness .95
}
for i in 0 to 4 {
  cube {
    position 0 (.6 + i * 1.2) 0
    size 2.4 1.1 2.4
    color .62 .62 .64
    roughness .8
  }
}
cube {
  position 0 6.1 0
  size 2.8 .2 2.8
  color .34 .34 .38
}
animate {
  key 0 position 1.6 .5 0
  key 3 position 1.6 5.5 0
  cube {
    name "lift"
    size .8 1 .8
    color .95 .72 .1
    roughness .5
  }
}
`,
  },
  {
    name: "cart",
    brief:
      "A small orange cart drives along a road toward the camera, at midday. The cart is the subject: it should be in the picture for the whole drive, ride on the road rather than above it, read as a solid box with a top and sides, and keep its orange paint.",
    intact: {
      shadow: "  shadow true",
      key: 1.1,
      framing: "position 3.5 2.2 8\n  target 0 .5 0",
    },
    lost: "position 3.5 2.2 8\n  target 9 .5 0",
    clipped: 3.5,
    flat: "light { color .6 }",
    script: (parts, lights) => `background .6 .72 .84
camera {
  ${parts.framing}
  fov .24
}
${lights}
cube {
  position 0 -.1 0
  size 40 .2 40
  color .42 .5 .34
  roughness .95
}
cube {
  position 0 .01 0
  size 2.6 .02 40
  color .3 .3 .32
  roughness .9
}
animate {
  key 0 position 0 0 -5
  key 2.5 position 0 0 3
  group {
    cube {
      position 0 .6 0
      size 1.2 .6 2
      color .9 .45 .12
      roughness .4
    }
    cube {
      position 0 1.05 -.3
      size 1 .4 1
      color .86 .86 .82
      roughness .5
    }
    for i in 0 to 3 {
      cylinder {
        position (.62 * (2 * (i % 2) - 1)) .25 (.65 * (2 * floor(i / 2) - 1))
        orientation 0 0 .5
        size .5 .16 .5
        color .12 .12 .13
      }
    }
  }
}
`,
  },
  {
    name: "figure",
    brief:
      "A white snow figure with a red hat hops twice on a snowy field under a low winter sun. The figure is the subject: it should be in view through both hops, its height off the ground should read at each one, and it should stay round and keep the detail of its snow.",
    intact: {
      shadow: "  shadow true",
      key: 0.75,
      framing: "position 0 2.2 7.5\n  target 0 1.3 0",
    },
    lost: "position 0 2.2 7.5\n  target 0 7.6 0",
    clipped: 2.6,
    flat: "light { color .4 }",
    script: (parts, lights) => `background .38 .5 .7
camera {
  ${parts.framing}
  fov .25
}
${lights}
cube {
  position 0 -.1 0
  size 30 .2 30
  color .7 .73 .78
  roughness .95
}
animate {
  key 0 position 0 0 0
  key .5 position 0 1 0
  key 1 position 0 0 0
  key 1.5 position 0 1 0
  key 2 position 0 0 0
  group {
    sphere {
      position 0 .6 0
      size 1.2
      color .8 .82 .86
      roughness .8
    }
    sphere {
      position 0 1.45 0
      size .85
      color .8 .82 .86
      roughness .8
    }
    sphere {
      position 0 2.05 0
      size .55
      color .8 .82 .86
      roughness .8
    }
    cylinder {
      position 0 2.42 0
      size .36 .3 .36
      color .75 .12 .1
    }
  }
}
for i in 0 to 2 {
  cone {
    position (-3.4 + i * 3.4) .9 -3.5
    size 1.1 1.8 1.1
    color .16 .36 .24
  }
}
`,
  },
];

const FILL = ".5 .6 .8 .3";

function regressionOf(spec: SceneSpec, regression: Regression): Parts {
  const { intact } = spec;
  switch (regression) {
    case "lost-shadow":
      return { ...intact, shadow: "" };
    case "subject-out-of-frame":
      return { ...intact, framing: spec.lost };
    case "flat-lighting":
      return { ...intact, lights: spec.flat };
    case "clipped-highlight":
      return { ...intact, key: spec.clipped };
  }
}

const scriptOf = (spec: SceneSpec, parts: Parts): string =>
  spec.script(parts, lightsOf(parts, FILL));

/** The 20 cases: every scene with every regression. */
export const BLIND_CASES: BlindCase[] = SCENES.flatMap((spec) =>
  REGRESSIONS.map((regression) => ({
    id: `${spec.name}-${regression}`,
    scene: spec.name,
    regression,
    brief: spec.brief,
    intact: scriptOf(spec, spec.intact),
    regressed: scriptOf(spec, regressionOf(spec, regression)),
  })),
);

/** How many of the set a reviewer must pick the intact scene of. */
export const BLIND_PASS = 18;
