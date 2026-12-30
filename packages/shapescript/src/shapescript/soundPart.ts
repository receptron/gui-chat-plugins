// The offline blocks subset of jinglescript/1. Keep the synthesizer (including
// the reference notes it renders for level matching) out of the server and
// the initial View. The player calls JingleScript's parser to fill defaults.
export interface SoundScore {
  score: object;
  seconds: number;
  cost: number;
}

type Fields = Record<string, unknown>;

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error("Sound score: " + message);
}

function object(value: unknown, keys?: string): Fields {
  check(
    value && typeof value === "object" && !Array.isArray(value),
    "expected an object",
  );
  if (keys) {
    const allowed = keys.split(" ");
    for (const k of Object.keys(value))
      check(allowed.includes(k), "unsupported field " + k);
  }
  return value as Fields;
}

function list(value: unknown, key: string, max: number): unknown[] {
  check(
    Array.isArray(value) && value.length && value.length <= max,
    key + " needs 1–" + max + " entries",
  );
  return value;
}

function num(
  o: Fields,
  k: string,
  min: number,
  max: number,
  fallback?: number,
) {
  const n = o[k] === undefined ? fallback : o[k];
  check(
    typeof n === "number" && n >= min && n <= max,
    k + " must be " + min + " to " + max,
  );
  return n;
}

function choice(o: Fields, k: string, options: string) {
  const v = o[k];
  check(
    typeof v === "string" && options.split(" ").includes(v),
    k + " must be one of " + options,
  );
}

function label(v: unknown) {
  check(
    v === undefined ||
      (typeof v === "string" && v.length <= 200 && !/:\/\//.test(v)),
    "expected short plain text",
  );
}

function pitch(v: unknown) {
  check(
    typeof v === "string" && /^(?:[A-G][#b]?[1-7]|C8)$/.test(v) && v !== "Cb1",
    "pitch must be C1 to C8",
  );
}

function filter(o: Fields, k: string) {
  choice(o, k, "lowpass highpass bandpass");
  num(o, "cutoff", 20, 20000);
  num(o, "q", 0.3, 12, 0.7);
  num(o, "sweep", -6, 6, 0);
  num(o, "sweepTime", 0.005, 10, 0.3);
}

type Duration = (hold: number) => number;
function envelope(value: unknown): Duration {
  const o = object(value, "attack decay sustain release");
  const attack = num(o, "attack", 0.001, 2, 0.002);
  const decay = num(o, "decay", 0.01, 10, 1);
  const sustain = num(o, "sustain", 0, 1, 0);
  const release = num(o, "release", 0.01, 5, 0.2);
  return (hold) => (sustain ? hold + release : attack + decay);
}

function instrument(value: unknown) {
  const o = object(value, "kind description length pitch blocks");
  label(o.description);
  if (o.kind !== undefined) choice(o, "kind", "sfx instrument");
  const sfx = o.kind === "sfx";
  check(
    sfx || (o.length === undefined && o.pitch === undefined),
    "pitch and length require kind sfx",
  );
  const length =
    o.length === undefined ? undefined : num(o, "length", 0.02, 10);
  const blocks = list(o.blocks, "blocks", 16);
  const sources: Duration[] = [];
  let pitched = false;
  let weight = blocks.length;
  let env: Duration | undefined;
  const shapes = new Set<string>();
  function once(key: string) {
    check(!shapes.has(key), "duplicate " + key);
    shapes.add(key);
  }
  for (const raw of blocks) {
    const b = object(raw);
    if ("noise" in b) {
      object(b, "noise burst decay at level env filter");
      choice(b, "noise", "white pink");
      num(b, "level", 0, 1, 1);
      const at = num(b, "at", 0, 2, 0);
      check(
        ["env", "burst", "decay"].filter((k) => k in b).length <= 1,
        "choose env, burst or decay",
      );
      if (b.filter !== undefined)
        filter(object(b.filter, "type cutoff q sweep sweepTime"), "type");
      if (b.env !== undefined) {
        const ring = envelope(b.env);
        sources.push((hold) => at + ring(hold));
      } else {
        const tail =
          "burst" in b
            ? num(b, "burst", 0.0005, 0.2)
            : num(b, "decay", 0.005, 10, 0.1);
        sources.push(() => at + tail);
      }
    } else if ("osc" in b) {
      object(b, "osc ratio detune width level env");
      pitched = true;
      choice(b, "osc", "sine triangle saw square pulse");
      num(b, "ratio", 0.125, 16, 1);
      num(b, "detune", -100, 100, 0);
      num(b, "width", 0.05, 0.95, 0.5);
      num(b, "level", 0, 1, 1);
      sources.push(
        b.env !== undefined
          ? envelope(b.env)
          : (hold) => (env ? env(hold) : hold + 0.05),
      );
    } else if ("modes" in b) {
      object(b, "modes");
      pitched = true;
      const modes = list(b.modes, "modes", 32);
      weight += modes.length - 1;
      const ring = Math.max(
        ...modes.map((m) => {
          const mode = object(m, "ratio level decay");
          num(mode, "ratio", 0.25, 40);
          num(mode, "level", 0, 1);
          return num(mode, "decay", 0.01, 15);
        }),
      );
      sources.push(() => ring);
    } else if ("filter" in b) {
      filter(object(b, "filter cutoff q sweep sweepTime"), "filter");
    } else if ("pitchEnv" in b) {
      once("pitchEnv");
      const p = object(object(b, "pitchEnv").pitchEnv, "from to time curve");
      num(p, "from", -48, 48);
      num(p, "to", -48, 48, 0);
      num(p, "time", 0.001, 10, 1);
      if ("curve" in p) choice(p, "curve", "exp linear");
    } else if ("lfo" in b) {
      object(b, "lfo rate depth delay");
      choice(b, "lfo", "vibrato tremolo");
      once(String(b.lfo));
      num(b, "rate", 0.1, 40, 5.5);
      num(b, "depth", 0, b.lfo === "tremolo" ? 1 : 100, 0);
      num(b, "delay", 0, 2, 0);
    } else {
      once("env");
      env = envelope(object(b, "env").env);
    }
  }
  check(sources.length, "blocks need noise, osc or modes");
  if (o.pitch !== undefined || (sfx && pitched)) pitch(o.pitch);
  // Synthesis runs for the whole note even when the score cuts it off.
  function work(hold: number) {
    const ring =
      length !== undefined
        ? hold
        : Math.max(0.02, ...sources.map((f) => f(hold)));
    return weight * Math.min(10, ring);
  }
  return { sfx, pitched, length, work };
}

// Built-in names cannot be redefined, even as a local blocks instrument.
const reserved = new Set(
  "marimba xylophone glockenspiel vibraphone musicbox grandpiano electricpiano organ ukulele piccolo trumpet clap clock footsteps heels tapdance pistol laser whoosh riser impact pop knock glass ding metal punch book door dice cards cloth applause shutter coin page droplet explosion jump powerup alarm ocean wind rain foghorn thunder stream crickets frogs birds crowd fire chime engine screech crash heartbeat magic sword ui phone train water siren typing gong horror glitch".split(
    " ",
  ),
);

export function parseSoundScore(json: string): SoundScore {
  check(json.length <= 48000, "maximum 48000 characters");
  let input: unknown;
  try {
    input = JSON.parse(json);
  } catch {
    throw new Error("Sound score: invalid JSON");
  }
  const score = object(
    input,
    "format title tempo length seed master cues instruments tracks",
  );
  check(score.format === "jinglescript/1", "expected jinglescript/1");
  label(score.title);
  const beat = 60 / num(score, "tempo", 20, 400);
  const seconds = num(object(score.length, "seconds"), "seconds", 0.01, 6);
  check(
    Number.isSafeInteger(num(score, "seed", 0, Number.MAX_SAFE_INTEGER, 1)),
    "expected an integer seed",
  );
  const master = object(score.master, "reverb loudness fadeOut limiter");
  choice(master, "reverb", "none");
  num(master, "loudness", -30, -6, -14);
  num(master, "fadeOut", 0, 5, 0.4);
  check(
    master.limiter === undefined || typeof master.limiter === "boolean",
    "invalid limiter",
  );
  if (score.cues !== undefined)
    num(object(object(score.cues, "start").start, "seconds"), "seconds", 0, 0);
  const defs = Object.entries(object(score.instruments));
  check(defs.length > 0 && defs.length <= 16, "define 1–16 instruments");
  const voices = new Map<string, ReturnType<typeof instrument>>();
  let work = 0,
    hits = 0;
  for (const [name, raw] of defs) {
    check(
      /^[a-z]\w*$/.test(name) &&
        !reserved.has(name) &&
        !(name in Object.prototype),
      "invalid or built-in instrument " + name,
    );
    const voice = instrument(raw);
    voices.set(name, voice);
    // Five reference notes for level matching on a cold cache.
    work += 5 * voice.work(voice.length ?? 1);
  }
  function time(value: unknown) {
    if (typeof value === "number") return value * beat;
    return num(object(value, "seconds"), "seconds", 0, 10);
  }
  for (const raw of list(score.tracks, "tracks", 16)) {
    const track = object(raw, "instrument notes gain pan name reverb");
    label(track.name);
    num(track, "gain", -60, 12, 0);
    num(track, "pan", 0, 1, 0.5);
    check(
      track.reverb === undefined || typeof track.reverb === "boolean",
      "invalid reverb",
    );
    const voice =
      typeof track.instrument === "string" && voices.get(track.instrument);
    check(voice, "track requires a local blocks instrument");
    for (const note of list(track.notes, "notes", 512)) {
      const n = object(note, "at pitch len vel pan repeat detune humanize");
      if (n.pitch !== undefined || (voice.pitched && !voice.sfx))
        pitch(n.pitch);
      check(voice.pitched || n.pitch === undefined, "unexpected pitch");
      num(n, "vel", 0, 1, 0.8);
      num(n, "pan", 0, 1, 0.5);
      num(n, "detune", -100, 100, 0);
      const jitter = num(n, "humanize", 0, 50, 0) / 1000;
      const at = n.at === "start" && score.cues !== undefined ? 0 : time(n.at);
      const hold =
        n.len === undefined
          ? (voice.length ?? Math.max(1.6, seconds))
          : time(n.len);
      check(hold > 0 && hold <= 10, "invalid note length");
      let count = 1,
        step = 0;
      if (n.repeat !== undefined) {
        const r = object(n.repeat, "every count until");
        step = num(r, "every", 0.00001, 100) * beat;
        check(
          (r.count !== undefined) !== (r.until !== undefined),
          "repeat needs count or until",
        );
        if ("count" in r) count = num(r, "count", 1, 256);
        else {
          const until = time(r.until);
          check(until >= at && until <= seconds, "invalid repeat end");
          // Match JingleScript's inclusive endpoint and floating-point slack.
          while (count <= 256 && at + count * step <= until + 1e-9) count++;
        }
        check(
          Number.isInteger(count) && count >= 1 && count <= 256,
          "repeat needs 1–256 hits",
        );
      }
      check(
        at >= 0 && at + (count - 1) * step + jitter < seconds - 1e-9,
        "note may start outside score",
      );
      hits += count;
      check(hits <= 512, "maximum 512 hits");
      work += count * voice.work(hold);
    }
  }
  // Charge for output samples, per-hit setup and total block-seconds.
  const cost = seconds + hits / 64 + work / 16;
  check(
    cost <= 32,
    "synthesis budget exceeded, shorten decays or reduce repeats and blocks",
  );
  return { score, seconds, cost };
}
