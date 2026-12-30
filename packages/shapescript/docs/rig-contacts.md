# Reach a handle and plant a foot

[Rail.shape](../demos/acting/Rail.shape) holds a standing passenger's wrist at a rail while the fingers close, then releases the grip. The left foot stands on a 5 cm step. With the local WebGPU CLI, compare the approach, contact and release.

```sh
mulmo3d render demos/acting/Rail.shape --backend webgpu --times 0,0.6,1.4,2.4,3 --width 640 --height 480 -o rail
```

```shapescript
rig anime {
 height 1.6
 reach right {
  fk 0 .2
  lock 1 2 position .31 1.1 .19
  fk 2.8 3
 }
 plant left {
  lock 0 3 position 0 .05 -.083
 }
}
```

- Use `anime`, `chibi`, `humanoid` or `robot`. The rig faces local +X. Right is local +Z. All positions are in the rig's coordinates before the whole rig moves or turns. A lock on another bone uses that bone's coordinates.
- `reach` targets the **wrist**. Elbows bend back, down and slightly out. Animate finger closure separately with `face` on anime. Fit the wrist and grip visually to the prop. These controls don't solve finger collisions.
- `plant` targets the **ground directly below the ankle**. Give three separate numbers or scalar expressions for X Y Z. The rig adds the ankle's standing height along Y. For inclined shoes or another contact point, set the orientation and compensate for the offset. This action replaces the named foot's generated gait locks for the whole clip. Other legs retain theirs.
- Both use the existing two-bone IK solver. Knees bend forward. Override the default with `pole x y z`. Use `lock` without a position to capture the limb at the start of the lock. Use `fk` to keep the underlying pose and leave gaps for smooth interpolation. A static target can also be followed by another target and a `lift` between them.
- Each limb accepts one plan. Use multiple spans inside it. Unreachable goals clamp to the limb's reach and produce diagnostics. Solves are baked into the same seekable tracks used by WebGPU and WebGL. Move the pelvis or adjust the target to avoid overextension.
