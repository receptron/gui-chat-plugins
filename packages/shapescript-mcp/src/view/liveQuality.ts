// Measure sustained live frame cadence, not GPU time. Fixed, non-overlapping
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
  private backend = "";
  reason = "Measuring live playback";

  get scale() {
    return scales[this.level] ?? 1;
  }

  interrupt() {
    this.last = undefined;
    this.warmup = 12;
    this.samples = this.slow = this.fast = this.goodWindows = 0;
  }

  reset() {
    this.interrupt();
    this.level = 0;
    this.reason = "Measuring live playback";
  }

  frame(now: number, backend: string, loading: boolean) {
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
    if (elapsed > 40) this.slow++;
    if (elapsed < 22) this.fast++;
    if (++this.samples < 30) return;
    this.goodWindows = this.fast >= 27 ? this.goodWindows + 1 : 0;
    const lower = this.slow >= 24 && this.level < scales.length - 1;
    const raise = this.goodWindows >= 3 && this.level > 0;
    this.samples = this.slow = this.fast = 0;
    if (lower || raise) {
      this.level += lower ? 1 : -1;
      this.reason = lower
        ? "Sustained slow playback"
        : "Sustained smooth playback";
      this.interrupt();
    }
  }
}
