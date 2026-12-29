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
- Motion supplies one transform track. Use 2–1024 ordered keys or a
  sampled transform formula with duration and steps. Formulas can use
  arithmetic, time, pi, sin, cos and abs. Material channels are outside
  this version.
- Behavior supplies Boids coefficients and steering at fixed coordinates.
  The caller owns models, swarm identity and playback. Custom neighbor
  programs and references to external swarms are outside this version.

Rule definitions must be self-contained. Static settings take numeric
literals. Place overrides after the reference. Each use has its own settings.
The CLI and View resolve these definitions during scene construction.
