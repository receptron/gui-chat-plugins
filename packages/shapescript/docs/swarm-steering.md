# Steering a swarm

[Guidance.shape](../demos/swarm/Guidance.shape) sends a flock toward a moving green waypoint, around a grey obstacle and away from a moving red target. The visible markers are independent animated geometry. Match their linear paths to these controls in the same coordinate frame.

```shapescript
swarm Flight {
 model Dart
 count 160
 seed 42
 spawn box(2 2 3)
 duration 8
 steer guide 2 0 0 2 1.3 .7 0 0
 steer avoid 3 0 0 1.65 9
 steer flee 5 0 -4 2 10 0 0 .7
}
```

Use up to eight lines of `steer MODE X Y Z RADIUS STRENGTH [VX VY VZ]`.
Coordinates are in metres within ±1,000,000, radius is 0.001–1,000 m and strength is 0–100. The three optional velocity components default to zero and are limited to ±1,000 m/s.

- `guide` targets the waypoint velocity plus 1.5 m/s toward it. The approach speed falls linearly to zero inside the radius. Strength is a velocity response rate in inverse seconds.
- `flee` pushes radially away within the radius. Strength is peak acceleration in m/s² at the centre and tapers linearly to zero at the edge.
- `avoid` uses the same repulsion at the closest predicted approach over the next 0.75 seconds using relative velocity. Choose a generous clearance. Fast or strongly guided agents can still enter the sphere. A direct hit gets a deterministic sideways push.

At each 1/60-second step all steering contributions are added to Boids before limiting the total acceleration to 3 m/s² and speed to 2 m/s. Time is absolute within the simulation. The steering definition participates in checkpoint compatibility. No collision geometry is inferred.

## Track another swarm

[Pursuit.shape](../demos/swarm/Pursuit.shape) follows four scouts as a group and slows down near their centre. Use these lines inside a subsequent swarm.

```shapescript
steer guide "Leaders" 1.5 2
steer flee "Leaders" 1 5
```

Replace the three coordinates with a quoted swarm name. Use the same modes, radius and strength. Omit velocity because it comes from the motion of the referenced group. The engine tracks the mean of its members' positions in fixed ID order and estimates velocity from consecutive steps. When the source duration ends, its centre stays in place. The centre is computed once per step per referenced group within a follower swarm. Only references to earlier swarms are valid, so self-reference, forward links and mutual feedback are rejected. This steers against a centre, which can be empty in a widely dispersed group.

## Local simulation benchmark

Run `yarn tsx scripts/swarm-steering.ts` for the first 30 steps of Boids with three controls at a fixed initial density of 0.5 agents/m³. One Node 24 run on macOS measured 0.75, 2.48 and 13.58 ms per step for 500, 2,000 and 10,000 agents respectively. Raw checkpoint arrays occupied 40,000, 160,000 and 800,000 bytes each. A denser trial at 10,000 agents with side length 7 × ∛20 m exceeded the one-million neighbor visit limit. This measures the simulation alone. ShapeScript drawing still allows 500 members in total.
