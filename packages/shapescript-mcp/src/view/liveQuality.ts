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

  interrupt(reason = "Measuring live playback") {
    this.reason = reason;
    this.gpuSamples.length = 0;
    this.last = undefined;
    this.warmup = 12;
    this.samples = this.slow = this.fast = this.goodWindows = 0;
  }

  reset() {
    this.interrupt();
    this.level = 0;
  }

  frame(now: number, backend: string, loading: boolean, gpuMs?: number) {
    if (backend !== this.backend) {
      this.reset();
      this.backend = backend;
    }
    if (loading) {
      this.interrupt("Waiting for streamed models");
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
    // per window, otherwise use the cadence-only policy.
    const median =
      this.gpuSamples.length >= 5
        ? this.gpuSamples.sort((a, b) => a - b)[
            Math.floor(this.gpuSamples.length / 2)
          ]
        : undefined;
    const gpuCount = this.gpuSamples.length;
    this.gpuSamples.length = 0;
    const smooth = this.fast >= 27 && (median === undefined || median < 18);
    this.goodWindows = smooth ? this.goodWindows + 1 : 0;
    const slow = this.slow >= 24;
    const headroom = median !== undefined && median <= 22;
    const lower = slow && !headroom && this.level < scales.length - 1;
    const raise = this.goodWindows >= 3 && this.level > 0;
    let decision = "Holding resolution";
    if (lower) decision = "Sustained slow playback";
    else if (raise) decision = "Sustained smooth playback";
    else if (slow)
      decision = headroom ? "GPU has headroom" : "Minimum resolution";
    else if (smooth && this.level > 0)
      decision = `Recovery window ${this.goodWindows} of 3`;
    const timing =
      median === undefined
        ? `using frame intervals only (${gpuCount}/5 GPU samples)`
        : `median GPU time ${median.toFixed(1)} ms over ${gpuCount} samples`;
    this.reason = `${decision}. ${backend} · ${this.slow}/30 over 40 ms, ${this.fast}/30 under 22 ms, ${timing}`;
    this.samples = this.slow = this.fast = 0;
    if (lower || raise) {
      this.level += lower ? 1 : -1;
      this.interrupt(this.reason);
      this.last = now;
    }
  }
}
