# Reusable placement, motion and swarm rules

Each block below can be published separately with `share_shapescript`. Use
`part.kind` matching the word after the name. Supply a small scene using
the rule for the preview. Only the exported rule travels with an import.
Search by kind with `search_parts`, then use the exact reference returned
by `get_part`. The example publisher and version below are placeholders.

```shapescript
export define Grove scatter {
 count 80
 seed 42
 turn .5
 size .5 1
}
```

```shapescript
export define FloatUp motion {
 duration 3
 steps 60
 motion position 0 .2*sin(2*pi*time) 0
}
```

```shapescript
export define Follow behavior {
 alignment 2
 steer guide 3 0 0 1 2
}
```

## Using the three parts

```shapescript
import "demo/grove@1.0" as Trees
import "demo/float-up@1.0" as Bob
import "demo/follow@1.0" as School
scatter {
 pattern Trees
 count 24
 surface { cube {} }
 sphere { size .02 }
}
animate {
 motion Bob
 sphere { position 0 1 0 }
}
define Dart { cube { size .03 } }
swarm Flight {
 model Dart
 count 10
 behavior School
 alignment 1
}
```

- Scatter supplies placement settings. Supply the surface and prototype
  locally. A local count or density replaces the rule's choice.
- Motion supplies one transform or visibility track. Use 2–1024 ordered keys or a
  sampled transform formula with duration and steps. Formulas can use
  arithmetic, time, pi, sin, cos and abs. Material channels are outside
  this version.
- Behavior supplies Boids coefficients and steering at fixed coordinates.
  The caller owns models, swarm identity and playback. Custom neighbor
  programs and references to external swarms are outside this version.

Rule definitions must be self-contained. Static settings take numeric
literals. Place overrides after the reference. Each use has its own settings.
The CLI and View resolve these definitions during scene construction.

## Delaying individual uses (8.92+)

In an `animate`, follow a named rule with `delay` and a nonnegative number
of seconds. The scene evaluates the expression once per instance at build
time. Each channel holds its first value until its shifted first key. A
formula starts at local time zero after the delay. The scene duration
includes the shifted last key. Omit the delay to start at zero.

```shapescript
export define Lights motion {
 key 0 visible 0
 key 1 visible 1
}
for i in 0 to 3 {
 animate {
  position i 0 0
  motion Lights delay .5*i
  cube {
   size .6 .3 .02
   glow 1 .5 .1
  }
 }
}
```

The four windows switch on at 1, 1.5, 2 and 2.5 seconds. Their geometry
stays in memory. The visibility track controls whether each emissive pane
is drawn. Use a separate light to illuminate nearby objects.

Run [the harbor example](../examples/rules/harbor.shape) to see the same
sway applied to a tree and coral half a second apart. Five buildings light
up in sequence, each using a single track for twelve windows.

```sh
mulmo3d render examples/rules/harbor.shape --times 0,4,8,4 -o harbor-frames
```
