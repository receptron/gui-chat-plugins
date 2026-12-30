export function cellsWithStats(
  data: Buffer,
  stride: number,
  style: Record<string, unknown>,
): { mesh: { frames: unknown[] }; active: number; retained: number };
export function validateStyle(
  stride: number,
  style: Record<string, unknown>,
): void;
