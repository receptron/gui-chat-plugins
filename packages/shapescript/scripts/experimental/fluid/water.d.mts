export function waterOptions(options: unknown): {
  movers: { radius: number; keys: number[][] }[];
  obstacles: number[][];
  drops: number[][];
};
export function bakeWater(
  device: unknown,
  frames: number,
  n: number,
  options: unknown,
  api: unknown,
): Promise<{ frames: unknown[] }>;
