// (For the test, which is TypeScript: the build runs pack-strings.mjs as it is.)
export function inflaterSource(): string;
export function tableHead(name: string, strings: string[]): string;
export function packStrings(
  script: string,
  options?: {
    least?: number;
    keep?: string[];
    leastText?: number;
    leastNumbers?: number;
    compact?: boolean;
  },
): string;
