// Fixed initial density. Measure simulation separately from drawing.
import { createSwarm } from "../src/shapescript/swarm";
import { boids } from "../src/shapescript/swarmView";
import { withSteering } from "../src/shapescript/swarmSteering";
for (const count of [500, 2000, 10000]) {
  const side = 10 * Math.cbrt(count / 500);
  const spawn: [number, number, number] = [side, side, side];
  const behavior = withSteering(
    boids({
      name: "Flight",
      count,
      seed: 42,
      spawn,
      duration: 2,
      perception: 1.2,
      spacing: 0.35,
      separation: 4,
      alignment: 1.2,
      cohesion: 0.8,
    }),
    [
      { mode: "guide", values: [2, 0, 0, 2, 1.3, 0.7, 0, 0] },
      { mode: "avoid", values: [3, 0, 0, 1.65, 9] },
      { mode: "flee", values: [5, 0, -4, 2, 10, 0, 0, 0.7] },
    ],
  );
  const sim = createSwarm({
    name: "Flight",
    count,
    spawn: { size: spawn },
    seed: 42,
    behavior,
  });
  const start = performance.now();
  sim.sample(0.5);
  const { steps, pairs, maxStepVisits } = sim.stats();
  console.log(
    JSON.stringify({
      count,
      steps,
      msPerStep: (performance.now() - start) / steps,
      meanNeighbors: pairs / (steps * count),
      maxStepVisits,
      bytesPerCheckpoint:
        Float64Array.BYTES_PER_ELEMENT *
        (sim.save().checkpoints[0]?.state.length ?? 0),
    }),
  );
}
