# Idle acting and weighted expressions

Add one `life` block inside `rig anime` to give a standing or moving actor a seeded rhythm. An empty block enables the defaults shown below. Omit it for the original motion.

```shapescript
rig anime {
 life {
  seed 1
  breathing .6
  blink .65
  eyeMotion .4
  weightShift .35
  secondaryMotion .4
 }
 face {
  key 0 expression surprised weight 0
  key .7 expression surprised weight .75
  key 1.3 expression surprised weight .2
  key 2 expression grin weight .55
  key 3 expression grin weight 1
  key 4 wink left
 }
}
```

Set `seed` to an integer from 0 through 4294967295. Each other value is a strength from 0 to 1.

- Breathing turns the spine and chest. Weight shift adds lateral sway to the upper body and leaves the root and foot targets alone. Secondary motion adds a delayed neck and head response.
- Blink controls the frequency of irregular blinks. An explicit `blink none` or `blink every S` in the face takes precedence. Manual blink and wink keys remain active.
- Eye motion moves drawn irises in short glances. An explicit `gaze` owns the eyes for that rig. Eyes painted into a head image cannot move independently.
- An actor with no other motion gets six seconds by default. Face keys can extend this. Life follows a clip or dance when present and supports up to 120 seconds of rig motion. Seeking reconstructs the same pose from seed and time.

A face can use `expression NAME weight W` with or without life. Zero shows the resting expression (normally smile), one shows the full expression. Adjacent explicit weights for the same expression interpolate. Brow angles and eyelid openings blend continuously. Mouth drawings still switch by expression with size adjusted for intensity. A spoken vowel keeps its own size. The upward closed lash for a happy expression appears near full weight.
