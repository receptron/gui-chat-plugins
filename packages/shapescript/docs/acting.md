# Acting with rig anime

[Encounter](../demos/acting/Encounter.shape) combines a [portrait](portrait.md),
[weighted expressions and idle movement](anime-life.md), a gaze and a wave.
[Rail](../demos/acting/Rail.shape) uses [wrist and foot locks](rig-contacts.md)
to reach for a handrail while standing on a step.

## A reusable performance

```shapescript
export define React motion {
 life {
  seed 12
  breathing .6
 }
 face {
  key 0 expression calm
  key .8 expression surprised weight .3
  key 1.1 expression surprised weight .9
  key 2 expression smile
 }
 dance {
  tempo 60
  hold beats 2
  hold beats 2 with wave right
 }
}
rig anime {
 name "Aya"
 perform React
 gaze camera duration 4
}
```

Share this export as a **motion** part. In another scene replace its definition
with the pinned import returned by get_part, keeping the alias React. A
performance runs from the rig's start. Put a delay into the first face key or
an initial hold. The dance sets the duration if present. Use literal numbers
in the part. Put gaze targets and prop contacts on each actor.

Each of life, face and dance can occur once per actor across inline and
imported lines. Multiple perform lines can supply distinct blocks. A transform
motion still goes in animate. The actor's appearance, light and camera stay
with the scene.

## Local checks

```sh
mulmo3d acting-review demos/acting/Encounter.shape --subject Yui --times 0,1,3,5 --aspect 1.6 --max-turn 40
mulmo3d acting-review demos/acting/Rail.shape --subject Passenger --times 1,1.5,2 --max-slip .001
mulmo3d render demos/acting/Encounter.shape --backend webgpu --times 1.4,3.2,5.3 --width 720 --height 450 -o frames
```

Run from the package directory with a local, self-contained scene. The JSON
review requires one named anime rig and an explicit camera. It uses at most
256 sample times in seconds and defaults to 16:9. A face center outside the
frame, head angle beyond the optional threshold in degrees or solver slip over
0.01 rig units returns status 1. Contact slip is the IK solver's estimate
across the locks, independent of the requested camera samples. A gaze with
torso lag can affect final wrist placement after solving.

The face center is an approximation based on standing height. Head angle
measures the head's forward axis against the camera direction. Use rendered
frames to assess iris direction, occlusion, finger contact and expression.
