import ani from "./characters/ani.json" with { type: "json" };
import teacher from "./characters/hatena_sensei.json" with { type: "json" };
export const characters = [
  { ...ani, vrm: "Ani" },
  {
    ...teacher,
    aliases: ["はてな先生", "HatenaSensei"],
    vrm: "HatenaSensei.vrm",
  },
];
export function castFor(library: boolean) {
  return characters.map((c) => ({
    ...c,
    vrm: c.id === "ani" && !library ? "Ani.vrm" : c.vrm,
    expressions: [
      "neutral",
      "happy",
      "smile",
      "relaxed",
      "sad",
      "angry",
      "surprised",
    ],
  }));
}

export function castVoice(speaker: string) {
  const key = speaker.toLowerCase().replace(/[ _-]/g, "");
  const voice = characters.find((c) =>
    [c.id, c.name, c.reading, ...("aliases" in c ? c.aliases : [])].some(
      (v) => v.toLowerCase().replace(/[ _-]/g, "") === key,
    ),
  )?.voices.ja.default;
  return voice === "elder" || voice === "heroine" ? voice : undefined;
}
