export function plumeOptions(options: unknown): {
  wind: number[];
  medium: "smoke" | "fire";
  iterations: number;
  sphere?: number[];
  movers: { radius: number; keys: number[][] }[];
  obstacles?: number[][];
};
