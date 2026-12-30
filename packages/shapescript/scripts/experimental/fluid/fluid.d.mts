export function plumeOptions(options: unknown): {
  wind: number[];
  medium: "smoke" | "fire";
  iterations: number;
  sphere?: number[];
  obstacles?: number[][];
};
