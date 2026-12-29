// Optional extension of the independently deployed browser preview module.
export interface WebGpuTiming {
  track(enabled: boolean): void;
  resolve(): Promise<number>;
}

// Three shares a query pool between frames. Record only one frame until its
// result has been mapped, so a delayed read cannot mix multiple draws.
export class LiveWebGpuTimer {
  private pending = false;
  private generation = 0;
  private last?: number | undefined;
  private failed = false;

  constructor(private readonly timing?: WebGpuTiming) {}

  reset() {
    this.generation++;
    this.last = undefined;
  }

  draw(measure: boolean, render: () => void): number | undefined {
    if (!measure) this.reset();
    const timing = this.timing;
    if (!timing || this.failed || this.pending || !measure) {
      render();
      return;
    }
    const sample = this.last;
    this.last = undefined;
    const generation = this.generation;
    timing.track(true);
    try {
      render();
      this.pending = true;
      timing
        .resolve()
        .then(
          (ms) => {
            if (generation === this.generation && Number.isFinite(ms) && ms > 0)
              this.last = ms;
          },
          () => {
            this.failed = true;
          },
        )
        .finally(() => {
          this.pending = false;
        });
    } finally {
      timing.track(false);
    }
    return sample;
  }
}
