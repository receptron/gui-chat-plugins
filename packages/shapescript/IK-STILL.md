# IK: a limb that stands still is solved once

`ik.ts` solves a limb at every key it makes, and once more between two keys
while a `lock` holds. A figure that stood for a minute used about 2 000 of a
model's 16 384 solutions (`MAX_IK_SOLVES`) on a foot that never moved, and
nine such figures were refused. Now a time that asks exactly what the time
before it asked takes that answer and is not counted.

All of it is in `src/shapescript/ik.ts`; the tests are `test/test_ik_still.ts`.

## What is compared

Everything one solution is worked out from, number for number (`Object.is`,
so 0 and -0 differ): the place and turn asked of the end, how far it is
followed, the space the limb hangs in, and the bones' own turns where they
are part of the answer. There is no tolerance: hips that move by one bit are
solved again.

Where the pole says nothing of the bend, an answer also depends on the side
the limb bent to before, so it is reused only when that side is the same too.

Two answers are kept: the last of the times set out beforehand, and the last
of all (they differ once a step has been halved). A pose that comes back
later, after another, is solved again.

## Tracks between equal keys

A player turns a bone between two keys of a rotation even when they are the
same four numbers, and three.js rounds as it does: the hips of a standing
figure differ in the last bit from time to time. The solver now reads a
track at its latest key wherever every channel's key before the time and
its key after are the same numbers (`settledAt`). Every time of such a
stretch then reads the same numbers.

This is the one place the keys an `ik` makes can differ from before: in such
a stretch, by that rounding (about 1e-16 of a turn). Everywhere else they
are the same numbers at the same times.

## Limits

- `MAX_IK_SOLVES` is unchanged, and counts what is solved. What a task needs
  is counted before any of it is solved, by reading every time first; what
  does not fit is refused then, as before. A step is halved only where that
  fits too. Should that count ever be wrong, the solve that would pass the
  limit throws instead.
- One `ik` is looked at no more than `MAX_IK_SOLVES` times, solved or not,
  as before. Over a model, the times looked at are no longer under that one
  number: each one still asks the build's clock (`checkDuration`).
- `IkResult.solves` is what was solved and `IkResult.reused` what was not;
  `usage.ikSolves` is the sum of `solves`, as it was.

## What it does not do

- A `rig`'s `dance { hold … }` is not still: its knees give on every beat,
  so its hips move at every key and it is solved at every one. In a `rig`
  only the wait before a jingle's first beat is still; a `rig` with no
  `clip` and no `dance` has no `ik` at all. A `skeleton` whose bones keep
  their keys (or have none) while a foot is locked is the case this serves.
- A time not solved is still read: its bones' places are worked out to be
  compared. That is a good part of the work of a time (not measured), so a
  build may be little quicker; it is the budget that is spared.
- A foot locked `on` a bone that another `ik` turns, or hung from one, is
  reused only where that bone's keys are the same numbers.
