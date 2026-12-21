import type { SceneNode, ScriptPhysics } from "@gui-chat-plugin/shapescript";

export const physicsRule =
  "For rolling balls, impacts and domino chains, use one top-level physics block with ball, fixed box ramps and mass on moving boxes. Use start in seconds inside physics to delay motion without a hidden ramp. Never substitute animate keys for collisions. Check the final script with check_shapescript. Report only recorded impacts from that script. A jingle or a keyed motion is no evidence of contact.";

export const rampExample = `## Ball, two ramps, twelve dominoes and a bell
Positive roll slopes down toward +X. Leave clearance for the entire ball at each turn. Here the bodies wait in view until 25 s and run for 10 s. Impact times already include start. Match camera cuts to measured impacts. Keep the physics block outside animate.
physics {
 start 25
 duration 10
 restitution 0.15
 friction 0.35
 ball {
 name "red"
 position -1.7 2.38 0
 radius 0.13
 restitution 0.45
 color #FF3949
 }
 box {
 name "upper"
 position -0.31 1.99 0
 size 3.39 0.08 0.44
 orientation 0.047
 color #224976
}
 box {
 name "lower"
 position 0.24 1.135 0
 size 3.49 0.08 0.44
 orientation -0.046
 color #224976
}
 box {
 name "floor"
 position 0 0.31 0
 size 4.36 0.08 0.44
 orientation 0
 color #224976
 friction 0.65
}
 box {
 name "right"
 position 1.91 1.8 0
 size 0.08 1 0.44
 orientation 0
 color #E7AB52
 restitution 0.8
}
 box {
 name "left"
 position -2.18 0.91 0
 size 0.08 1.12 0.44
 orientation 0
 color #E7AB52
 restitution 0.8
}
 for i in 0 to 11 {
 box {
  name "tile" i
  position (-1.32 + i * 0.18) 0.53 0
  size 0.032 0.36 0.19
  mass 0.004
  friction 0.01
  restitution 0.1
  color #FF8635
 }
}
 box {
 name "bell"
 position 0.93 0.46 0
 size 0.07 0.16 0.44
 orientation 0
 color #E7AB52
 sound glockenspiel "C6" 1
}
}
`;

// Inspect parsed blocks, never comments, dialogue or encoded audio.
export function physicsAdvice(
  nodes: SceneNode[],
  physics?: ScriptPhysics,
): string[] {
  const lines: string[] = [];
  const balls: number[] = [],
    tiles: number[] = [];
  function visit(list: SceneNode[]) {
    for (const node of list) {
      if (node.type === "animate") {
        if (
          node.keys.filter((k) => k.position).length >= 5 &&
          node.children.some(
            (c) => c.type === "shape" && c.primitive === "sphere",
          )
        )
          balls.push(node.line ?? 0);
        if (
          node.keys.filter((k) => k.orientation).length >= 3 &&
          node.children.some(
            (c) => c.type === "shape" && c.primitive === "cube",
          )
        )
          tiles.push(node.line ?? 0);
      }
      if ("children" in node && Array.isArray(node.children))
        visit(node.children);
    }
  }
  visit(nodes);
  if (tiles.length >= 3 || balls.length) {
    const suspects = [
      balls.length ? "sphere motion at line " + balls[0] : "",
      tiles.length >= 3
        ? tiles.length + " cube rotations starting at line " + tiles[0]
        : "",
    ].filter(Boolean);
    lines.push(
      "Physics advisory: " +
        suspects.join(" and ") +
        " use animate keys without collision response. " +
        (physics
          ? "The physics report covers only ball and box bodies."
          : "No physics block ran. No impacts were verified.") +
        " If contact drives this action, use ball and box bodies with mass on movable boxes and recheck.",
    );
  }
  if (physics && physics.impacts.length > 16) {
    const seen = new Set<string>(),
      pairs: string[] = [];
    for (const { ball, other, time } of physics.impacts) {
      const label = (b: typeof ball) => b.kind + "#" + b.index;
      const pair = [label(ball), label(other)].sort().join("/");
      if (seen.has(pair)) continue;
      seen.add(pair);
      if (pairs.length < 48) pairs.push(pair + " " + time.toFixed(2) + "s");
    }
    lines.push(
      "First recorded impact per pair (body indices): " +
        pairs.join(", ") +
        (seen.size > pairs.length ? " …" : ""),
    );
  }
  return lines;
}
