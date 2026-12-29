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

## Stop or bounce at a solid obstacle

In 8.85 or later, add a stationary spherical boundary to the swarm. Use a
slightly larger avoidance radius for early steering around it.

```shapescript
define Dart { sphere { size .08 } }
swarm Flight {
 model Dart
 count 80
 seed 42
 spawn box(2 2 2)
 duration 6
 steer guide 6 0 0 1 2
 steer avoid 3 0 0 1.6 5
 collider 3 0 0 1.1 .2
}
```

Each of up to eight `collider X Y Z RADIUS BOUNCE` lines reserves a sphere
in the swarm frame. Coordinates are in metres within ±1,000,000. The radius
(0.001–1,000 m) is measured to each member's centre, so include the radius
of the moving model in the clearance. Add visible obstacle geometry separately.

The simulation retries blocked spawn points using the same seed. A blocked
box can fail with the number of unplaced agents. Each fixed step scans the
entire travel segment and stops at the first contact. The next velocity
retains tangential motion and reverses the inward normal component multiplied
by bounce (0 to slide, 1 for full rebound). Travel after contact resumes on
the next step. Tail phase uses distance actually travelled. Changing the
colliders invalidates previous checkpoints. Members still use flocking
forces for mutual spacing. Solid contacts between members are outside this mode.

### Moving boundaries

From 8.86, append all three velocity components in local metres per second.
For example, replace the collider above with the following line to start at
X = 3 and travel toward the origin at 0.5 m/s.

```shapescript
collider 3 0 0 1.1 .2 -.5 0 0
```

The velocity magnitude must fit the swarm speed limit (2 m/s in ShapeScript).
The sphere's centre follows its initial position plus velocity times simulation
time. Match the motion of any visible model and steering target separately.
Contact and bounce use the member's velocity relative to the obstacle. After
the first impact the member travels with the sphere for the rest of the step,
then resumes with the resulting velocity capped at the speed limit. If a
second obstacle blocks that path the simulation reports conflicting contacts.
Adjust the sphere paths or clearance to avoid squeezing members.

## Track another swarm

[Pursuit.shape](../demos/swarm/Pursuit.shape) follows four scouts as a group and slows down near their centre. Use these lines inside a subsequent swarm.

```shapescript
steer guide "Leaders" 1.5 2
steer flee "Leaders" 1 5
```

Replace the three coordinates with a quoted swarm name. Use the same modes, radius and strength. Omit velocity because it comes from the motion of the referenced group. The engine tracks the mean of its members' positions in fixed ID order and estimates velocity from consecutive steps. When the source duration ends, its centre stays in place. The centre is computed once per step per referenced group within a follower swarm. Only references to earlier swarms are valid, so self-reference, forward links and mutual feedback are rejected. This steers against a centre, which can be empty in a widely dispersed group.

## Local simulation benchmark

Run `yarn tsx scripts/swarm-steering.ts` for the first 30 steps of Boids with three controls at a fixed initial density of 0.5 agents/m³. One Node 24 run on macOS measured 0.75, 2.48 and 13.58 ms per step for 500, 2,000 and 10,000 agents respectively. Raw checkpoint arrays occupied 40,000, 160,000 and 800,000 bytes each. A denser trial at 10,000 agents with side length 7 × ∛20 m exceeded the one-million neighbor visit limit. This measures the simulation alone. ShapeScript drawing still allows 500 members in total.
