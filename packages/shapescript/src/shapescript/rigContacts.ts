import type { RigLayout } from "./rig";
import type { RigNode, IkCommand } from "./types";

// A plant names the spot on the ground directly under the ankle. Convert
// only explicit targets. A lock without a position captures the current
// ankle as usual. Never mutate the shared AST of a reusable character.
function atAnkle(commands: IkCommand[], height: number): IkCommand[] {
  return commands.map((c) => {
    if (c.type === "for")
      return { ...c, commands: atAnkle(c.commands, height) };
    if (c.type === "define" || !c.position) return c;
    const [x, y, z] = c.position;
    if (!x || !y || !z || c.position.length !== 3)
      throw Error(
        "plant needs position X Y Z as separate ground coordinates at line " +
          c.line,
      );
    return {
      ...c,
      position: [
        x,
        {
          type: "binary",
          operator: "+",
          left: y,
          right: { type: "number", value: height },
        },
        z,
      ],
    };
  });
}

export function rigContacts(node: RigNode, layout: RigLayout) {
  const planted = new Set<string>();
  const children = node.children.map((c) => {
    if (c.type !== "ik" || !c.contact) return c;
    const name = c.name[0];
    if (
      name?.type !== "string" ||
      !["anime", "humanoid", "robot", "chibi"].includes(node.kind)
    )
      throw Error(c.contact + " requires a biped rig at line " + c.line);
    if (c.contact === "reach") return c;
    const foot = layout.bones.find((b) => b.name === name.value);
    if (!foot) throw Error("Unknown foot at line " + c.line);
    planted.add(foot.name);
    return { ...c, commands: atAnkle(c.commands, foot.at[1]) };
  });
  return { children, planted };
}
