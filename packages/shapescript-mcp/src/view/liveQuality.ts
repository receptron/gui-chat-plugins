// Use GPU cost to distinguish slow rendering from CPU stalls. Fixed, non-overlapping
// windows and a longer recovery gate avoid reacting to a single stall.
const scales = [1, 0.75, 0.5] as const;

export class LiveQuality {
  private level = 0;
  private last: number | undefined;
  private warmup = 12;
  private samples = 0;
  private slow = 0;
  private fast = 0;
  private goodWindows = 0;
  private gpuSamples: number[] = [];
  private backend = "";
  reason = "Measuring live playback";

  get scale() {
    return scales[this.level] ?? 1;
  }

  interrupt() {
    this.gpuSamples.length = 0;
    this.last = undefined;
    this.warmup = 12;
    this.samples = this.slow = this.fast = this.goodWindows = 0;
  }

  reset() {
    this.interrupt();
    this.level = 0;
    this.reason = "Measuring live playback";
  }

  frame(now: number, backend: string, loading: boolean, gpuMs?: number) {
    if (backend !== this.backend) {
      this.reset();
      this.backend = backend;
    }
    if (loading) {
      this.interrupt();
      return;
    }
    const elapsed = now - (this.last ?? now);
    if (elapsed <= 0 || elapsed > 500) this.interrupt();
    this.last = now;
    if (this.warmup > 0) {
      this.warmup--;
      return;
    }
    if (gpuMs !== undefined && Number.isFinite(gpuMs) && gpuMs > 0)
      this.gpuSamples.push(gpuMs);
    if (elapsed > 40) this.slow++;
    if (elapsed < 22) this.fast++;
    if (++this.samples < 30) return;
    // Results can arrive several frames late. Require at least five samples
    // per window, otherwise use the cadence-only policy (also used by WebGPU).
    const median =
      this.gpuSamples.length >= 5
        ? this.gpuSamples.sort((a, b) => a - b)[
            Math.floor(this.gpuSamples.length / 2)
          ]
        : undefined;
    this.gpuSamples.length = 0;
    const smooth = this.fast >= 27 && (median === undefined || median < 18);
    this.goodWindows = smooth ? this.goodWindows + 1 : 0;
    const lower =
      this.slow >= 24 &&
      (median === undefined || median > 22) &&
      this.level < scales.length - 1;
    const raise = this.goodWindows >= 3 && this.level > 0;
    this.samples = this.slow = this.fast = 0;
    if (lower || raise) {
      this.level += lower ? 1 : -1;
      this.reason = lower
        ? "Sustained slow playback"
        : "Sustained smooth playback";
      if (median !== undefined)
        this.reason += ` (median GPU time ${median.toFixed(1)} ms)`;
      this.interrupt();
    }
  }
}
