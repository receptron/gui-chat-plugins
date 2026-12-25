# Sky gradient: `horizon`, `zenith`, `mid`

A `sky` in the script's own colours (`src/shapescript/sky.ts`), drawn by the same shader as every
other sky: it fills the background, water reflects it, `ibl` captures it, and stars, the Milky Way,
an aurora, clouds and a rainbow draw over it as before.

```shapescript
sky {
 horizon 1 .78 .6
 mid 1 .72 .8
 midHeight .3
 zenith .34 .36 .72
}
```

See [cherry trees at dusk](examples/sky/sakura-dusk.shape).

| Field       | Numbers | Default | Range       | Meaning                                                      |
| ----------- | ------- | ------- | ----------- | ------------------------------------------------------------ |
| `horizon`   | R G B   | none    | 0 … 4 each  | The colour at the horizon, and of everything below it.       |
| `zenith`    | R G B   | none    | 0 … 4 each  | The colour straight overhead.                                |
| `mid`       | R G B   | none    | 0 … 4 each  | Optional third colour between them.                          |
| `midHeight` | n       | `0.35`  | 0.02 … 0.98 | Where `mid` stands: 0 is the horizon, 1 overhead, .5 is 45°. |

`horizon` and `zenith` go together and turn the gradient on; `mid` needs both, and `midHeight`
needs `mid`. Colours are three numbers as a shape's `color` is (a defined colour or expressions
work: `horizon pink`), in the same space, and may pass 1 for a sky that blooms. They are fields of
`sky` itself, one per line: there is no nested `gradient { … }` block.

**The curve.** Straight lines from stop to stop over elevation, as a fraction of the way up (the
angle, not its sine). Without `mid` it is one line from `horizon` to `zenith`.

**What stays the sky's.** Every other `sky` field works as before:

- `sun` still draws its disc and glow where it points, tinted by its height, but no longer colours
  the sky: the gradient is not dimmed at dusk or at night. Point it down (`sun 0 -1 0`) for the
  colours alone.
- `stars`, `milkyWay` (with `tilt`, `azimuth`, `seed`) and `aurora` are drawn over the gradient
  instead of the night's own navy, and put the sun below the horizon as usual. A gradient adds
  none by itself: with a sun below the horizon and none of the three, it has no stars (a sky
  without a gradient fades them in).
- `clouds` and `rainbow` draw over it; clouds are lit by `sun`, not by the gradient's colours.
- `ibl` captures the gradient for reflections and fill.

A sky without `horizon` and `zenith` is unchanged: the gradient's shader lines are compiled only
when both are given (`#ifdef GRADIENT`), and its uniforms exist only then.

**Errors.** Each throws `Error("sky …")`: one of `horizon` and `zenith` without the other
(`sky gradient needs both horizon and zenith`); `midHeight` without `mid`; a colour that is not
exactly three finite numbers from 0 to 4
(`sky horizon takes three finite numbers R G B from 0 to 4`, followed by the evaluator's own reason
where it has one); a `midHeight` out of range; a repeated field.

**Limits.** The sky is tone-mapped and exposed with the scene (`tone` and `exposure` in
`postprocess`), so under `aces` a colour is not shown exactly as written. Three stops at most, with straight
segments, so a strong `mid` shows a soft edge at its height; there is no dithering, and a very
dark, wide gradient can band on an 8-bit display. The colours do not animate. The gradient lights
nothing unless `ibl` is set: add `light` blocks.
