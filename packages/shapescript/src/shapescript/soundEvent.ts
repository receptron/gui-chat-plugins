import type { SoundScore } from "./soundPart";

export interface SoundEvent {
  score: object;
  seconds: number;
  time: number;
  gain: number;
  pitch: number;
  seed: number;
}

/** Scene-local schedule. No PCM allocation or synthesis during conversion. */
export class SoundSchedule {
  private readonly parts = new Map<string, SoundScore>();
  readonly events: SoundEvent[] = [];
  private cost = 0;
  private mixed = 0;
  end = 0;

  define(name: string, part: SoundScore) {
    if (this.parts.has(name)) throw new Error("Duplicate sound " + name);
    this.parts.set(name, part);
  }

  has(name: string) {
    return this.parts.has(name);
  }

  add(name: string, fields: Map<string, number>) {
    const part = this.parts.get(name);
    if (!part) throw new Error("Define or import sound " + name + " first");
    const read = (key: string, fallback: number, min: number, max: number) => {
      const n = fields.get(key) ?? fallback;
      if (!Number.isFinite(n) || n < min || n > max)
        throw new Error(key + " must be in " + min + ".." + max);
      return n;
    };
    const time = read("time", 0, 0, 300);
    const gain = read("gain", 1, 0, 1);
    const pitch = read("pitch", 1, 0.25, 4);
    const seed = read(
      "seed",
      (part.score as { seed?: number }).seed ?? 1,
      0,
      Number.MAX_SAFE_INTEGER,
    );
    if (!Number.isInteger(seed)) throw new Error("Expected integer seed");
    const { score, seconds } = part;
    const end = time + seconds / pitch;
    // The mixer synthesizes each part/seed once. Replays only resample it.
    if (!this.events.some((e) => e.score === score && e.seed === seed))
      this.cost += part.cost;
    this.mixed += seconds / pitch;
    if (
      end > 300 ||
      this.events.length >= 256 ||
      this.cost > 120 ||
      this.mixed > 600
    )
      throw new Error(
        "Sound budget exceeded (300s timeline, 256 events, 120 synthesis units, 600s mixed)",
      );
    this.end = Math.max(this.end, end);
    this.events.push({ score, seconds, time, gain, pitch, seed });
  }
}
