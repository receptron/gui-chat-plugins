# Language fixes: scripts that were read wrongly

Four things a script could write and get something else for, with no error.
Each has tests in `test/test_language_fixes.ts`.

## `font "Noto Serif JP" 700`

The weight after the name was joined to it (`"Noto Serif JP,700"`), no such
font was found, and the text was drawn in the built-in one: Japanese as `?`.

Now the number is the weight, wherever a font is named:

```
font "Noto Serif JP" 700        // a command: the text of its scope
text {
  font "Noto Serif JP" 700      // a text block's own
  "明朝"
}
overlay {
  text "明朝"
  font "Noto Serif JP" 700
}
```

- `font "Name"` with `weight 700` on its own line works as before, and a
  `weight` line is over the weight written after the name.
- A weight other than 400 or 700, or anything but a name and one number, is an
  error that names the line.
- In a viewer that has fonts and not that face, it is an error with the line
  and the faces the viewer has, not `?`. In a viewer with no fonts at all it is
  the warning a `font` always gave there.

## `glow` on a shape kept as a value

A shape used as a value (`define bulb sphere { glow 1 0.5 0 }`, or what a
function builds) keeps its geometry and colour, and lost its `glow`: it was
placed unlit.

Now the value carries its glow and is placed with it, over the `glow` in force
there (as its own colour is). What a function builds keeps each shape's own, so
`define lamp(h) { cylinder { … } sphere { glow … } }` is a dark post and a lit
lamp: shapes that glow differently are placed as one mesh for each glow.

Limits:

- One `define`d value is one geometry and has one glow. Where its shapes glow
  differently (`define lamp group { … }`) it is placed with none and a warning
  says so; a `define lamp { … }` block or a function keeps each.
- A value passed through a boolean, a builder or a member (`.mesh` and the
  like) is new geometry, and takes the glow in force as before.

## `motion` and the functions of its `animate`

```
animate {
  define sway(t) { sin(t) * 2 }
  duration 4
  motion position sway(time) 0 0
  cube
}
```

A block's `key` and `motion` lines are read before its statements run, so
`sway` was unknown. The block's own functions are now declared for that
reading, whichever side of the line they are written on; a `bone` likewise.

Limit: functions only. A value defined in the block (`define reach 2`) is its
statements', and is not there when the lines are read: define it outside the
block, or inside the function.

## Shape calls on consecutive lines of a function

```
define plant(n) {
  leaf(n)
  translate 0 1 0
  leaf(n * 2)
}
```

The first `leaf(n)` was taken for the value the function returns, and the
script refused ("the expression it returns must be its last line"). A call, or
a bare name, on a line that is not the last is now a statement, as it is in a
block: what it builds is collected with the rest. Any other expression before
the last line is refused as before.

Limit: a bare name on the _last_ line is still the returned value, so it must
be a value (a `define`d shape), not a `define name { … }` block written after
the function.
