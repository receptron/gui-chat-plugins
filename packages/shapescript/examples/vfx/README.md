# Reusable visual effects

ContactFlare, EmberBanner, AmberOrbit, MirrorLagoon, PrismFall, BlueDepth, ShapeDrift, ShatterGlass, UnderGlass, BrushHarbor, ReverseRuin and TornBanner are standalone scenes. Each other file contains one self-contained export and a small showcase. Paste the export into your scene, then use its name as below. When working with a published version, import the exact reference returned by the catalog and use its alias. The public examples below are CC BY 4.0 by snakajima.

| Source                               | Preview                                    | Controls and cost per use                                                                                          |
| ------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| [EnergyShield](EnergyShield.shape)   | ![Cyan hexagonal shield](EnergyShield.png) | One transparent mesh. The showcase sphere has 18,240 triangles. The material adds a pulsing hex grid and emission. |
| [SparkBurst](SparkBurst.shape)       | ![Amber and blue sparks](SparkBurst.png)   | 3,240 glow points per burst, grouped into 180 streaks. The second instance overrides burst time, palette and seed. |
| [SpiralGate](SpiralGate.shape)       | ![Three spiral arms](SpiralGate.png)       | 4,800 glow points in three arms. Four seconds per turn.                                                            |
| [EnergyTornado](EnergyTornado.shape) | ![Twin streams](EnergyTornado.png)         | 8,000 glow points. One 4 s loop.                                                                                   |
| [Fireflies](Fireflies.shape)         | ![Fireflies over a lagoon](Fireflies.png)  | 190 lights. Only the flying lights belong to the part.                                                             |
| [SpiralGalaxy](SpiralGalaxy.shape)   | ![Galaxy](SpiralGalaxy.png)                | 62,000 glow points. Set count to 31,000 to halve the load.                                                         |
| [Starfall](Starfall.shape)           | ![Staggered bursts](Starfall.png)          | 4,200 points per instance. Two emitters per impact.                                                                |
| [Whirlpool](Whirlpool.shape)         | ![Local rotation](Whirlpool.png)           | Two streams of 3,600 points, rotating inside a sphere.                                                             |
| [CampFire](CampFire.shape)           | ![Campfire](CampFire.png)                  | 9,000 particles. The logs and forest belong to the showcase.                                                       |
| [LightningBolt](LightningBolt.shape) | ![Lightning](LightningBolt.png)            | 7,200 particles. Each 0.34 s pulse starts at burst. Position anchors the foot.                                     |
| [WaterSplash](WaterSplash.shape)     | ![Water crown](WaterSplash.png)            | 7,200 particles. Align a separate water stamp with the burst at 0.18 s.                                            |
| [EmberBeacon](EmberBeacon.shape)     | ![Signal lights](EmberBeacon.png)          | Each instance has four primitives, one point light, smoke and 520 sparks.                                          |
| [ChimneySmoke](ChimneySmoke.shape)   | ![Smoke](ChimneySmoke.png)                 | Local density function. Place the centre two units above the outlet.                                               |
| [CherryDrift](CherryDrift.shape)     | ![Petal shower](CherryDrift.png)           | 440 tumbling confetti flakes approximate petals.                                                                   |
| [MagicCircle](MagicCircle.shape)     | ![Gold sigil](MagicCircle.png)             | Five layers of 6,000 points. Keep the full count.                                                                  |
| [ImpactBloom](ImpactBloom.shape)     | ![Collision](ImpactBloom.png)              | Collision-triggered sparks with a point light, bright core and smoke.                                              |
| [ShadowPearl](ShadowPearl.shape)     | ![Comparison](ShadowPearl.png)             | 27,000 points per sphere. Only the right one has directional attenuation.                                          |
| [AmberDust](AmberDust.shape)         | ![Dust](AmberDust.png)                     | 38,000 points. Baked upper rim with mild curl.                                                                     |
| [FrostRift](FrostRift.shape)         | ![Ice](FrostRift.png)                      | Ice seams on an XZ slab. Frequency, width, seconds and emission.                                                   |
| [MagmaPulse](MagmaPulse.shape)       | ![Lava](MagmaPulse.png)                    | Glowing veins on rock. Frequency, width, seconds and emission.                                                     |
| [TideLace](TideLace.shape)           | ![Foam](TideLace.png)                      | XZ beach. Tide amplitude, foam width, seconds and shore Z.                                                         |
| [PhaseGhost](PhaseGhost.shape)       | ![Hologram](PhaseGhost.png)                | Lines per unit, glitch strength, seconds and emission.                                                             |
| [ContactFlare](ContactFlare.shape)   | ![Collision](ContactFlare.png)             | Three contacts automatically time and place lights and sparks.                                                     |
| [EmberBanner](EmberBanner.shape)     | ![Charred cloth](EmberBanner.png)          | Width fraction controls the spread from the tear.                                                                  |
| [AmberOrbit](AmberOrbit.shape)       | ![Gold particles](AmberOrbit.png)          | Four directional shadow projections on 29,000 particles.                                                           |
| [MirrorLagoon](MirrorLagoon.shape)   | ![Lagoon](MirrorLagoon.png)                | Underwater reflection adds a planar capture.                                                                       |
| [PrismFall](PrismFall.shape)         | ![Gem](PrismFall.png)                      | 25 baked shards with a reversible trajectory.                                                                      |
| [Afterglow](Afterglow.shape)         | ![Secondary blooms](Afterglow.png)         | Four phases and 9,000 points per shell including a flash and ten secondary bursts.                                 |
| [ShapeDrift](ShapeDrift.shape)       | ![Point ring](ShapeDrift.png)              | 29,000 glow particles interpolate from a sphere to a torus and back.                                               |
| [ShatterGlass](ShatterGlass.shape)   | ![Falling shards](ShatterGlass.png)        | 28 locally simulated convex prisms in a six-second mirrored replay.                                                |
| [BlueDepth](BlueDepth.shape)         | ![Submerged ruins](BlueDepth.png)          | A dive through jellyfish and columns with distance-dependent fog below Y=0.                                        |
| [BrushHarbor](BrushHarbor.shape)     | ![Painted harbor](BrushHarbor.png)         | Compare painterly .96 with zero at the same time. Five extra samples per pixel.                                    |
| [ReverseRuin](ReverseRuin.shape)     | ![Flying masonry](ReverseRuin.png)         | 24 boxes. Three seconds of local simulation play forward and backward.                                             |
| [TornBanner](TornBanner.shape)       | ![Torn cloth](TornBanner.png)              | One cloth. The tear opens from 1 to 3.6 seconds across 81% of the width.                                           |
| [AshSilk](AshSilk.shape)             | ![Burning silk](AshSilk.png)               | One cutout shader. Params set XY ignition center, speed and start time. Sparks belong to the showcase.             |
| [RollingSurf](RollingSurf.shape)     | ![Swells](RollingSurf.png)                 | Directional wave trains. Adjust wavelength, heading and strength with breakers.                                    |
| [UnderGlass](UnderGlass.shape)       | ![Submerged camera](UnderGlass.png)        | A six-second view of a parasol through a refracting surface.                                                       |
| [NorthernVeil](NorthernVeil.shape)   | ![Aurora](NorthernVeil.png)                | Volume params control folds, sheet width, period in seconds and lower edge.                                        |
| [WindRibbons](WindRibbons.shape)     | ![Wind](WindRibbons.png)                   | 19,200 glowing points trace twelve strands.                                                                        |
| [OrbitMorph](OrbitMorph.shape)       | ![Helix](OrbitMorph.png)                   | 12,000 points fold into a torus over two seconds and return.                                                       |
| [CurlStream](CurlStream.shape)       | ![Flow](CurlStream.png)                    | 16,000 points. Adjust amplitude, frequency and speed on curlFlow.                                                  |
| [ReefLight](ReefLight.shape)         | ![Pool floor](ReefLight.png)               | Simulated light pattern on upward faces. Frequency, width, seconds and emission.                                   |
| [PulseLattice](PulseLattice.shape)   | ![Scan](PulseLattice.png)                  | Grid pitch, line width fraction, seconds and emission.                                                             |
| [PointVortex](PointVortex.shape)     | ![Fields](PointVortex.png)                 | 6,200 points per instance. Horizontal and spatial pull at equal strength.                                          |
| [PlasmaRing](PlasmaRing.shape)       | ![Portal](PlasmaRing.png)                  | XY slab. Radius, relative width, cycle seconds and emission.                                                       |
| [EmberDissolve](EmberDissolve.shape) | ![Burn](EmberDissolve.png)                 | Pattern frequency, sweep seconds, half height and ember width.                                                     |

## Published parts

```shapescript
import "snakajima/frost-rift@1.0" as Frost
import "snakajima/magma-pulse@1.0" as Magma
import "snakajima/ash-silk@1.0" as Silk
import "snakajima/northern-veil@1.0" as Veil
import "snakajima/wind-ribbons@1.0" as Ribbons
import "snakajima/tide-lace@1.0" as Shore
import "snakajima/phase-ghost@1.0" as Ghost
import "snakajima/reef-light@1.0" as Caustics
import "snakajima/pulse-lattice@1.0" as Scan
import "snakajima/ember-dissolve@1.0" as Burn
import "snakajima/plasma-ring@1.0" as Portal
import "snakajima/chimney-smoke@1.0" as Plume
import "snakajima/cherry-drift@1.0" as Petals
import "snakajima/magic-circle@1.0" as Sigil
import "snakajima/lightning-bolt@1.0" as LightningBolt
import "snakajima/camp-fire@1.0" as CampFire
import "snakajima/water-splash@1.0" as WaterSplash
import "snakajima/energy-shield@1.0" as EnergyShield
import "snakajima/spark-burst@1.0" as SparkBurst
import "snakajima/spiral-gate@1.0" as SpiralGate
import "snakajima/energy-tornado@1.0" as EnergyTornado
import "snakajima/fireflies@1.0" as Fireflies
import "snakajima/spiral-galaxy@1.0" as SpiralGalaxy
```

## Compound effects (8.93)

Copy the export from Starfall or Whirlpool. Each call at the scene root creates all its emitters.

```shapescript
effect Starfall {
 position -2 1 0
 delay .25
}
```

Position translates each emitter and its field centre. The floor stays in world space. Delay adds seconds to burst times after beat conversion. Global time in motion expressions stays on the scene clock. Both overrides default to zero. A definition can group glow, stars and confetti. Keep follow, surface references, trails and scene settings outside. Each emitter header and field counts against the 64-line definition budget. Existing scene limits apply across instances.

### Local geometry, light and volume (8.94)

See EmberBeacon for a complete example. Include at least one emitter.
Use sphere, cube, cone, cylinder or torus with simple transforms, colour, glow,
opacity, roughness or metallicity. Use a local position triple on a volume
with explicit size or a point light with finite range (for example, `falloff 2 5`).
These components stay present for the whole scene. Delay shifts particle
bursts only. Each component header and field uses the same definition budget.
Explicit lights count toward the scene light limit. Set the host lighting
explicitly to avoid relying on the default lights. Geometry can affect camera
framing, so supply a camera when composing a shot.

### Timed instances (8.95, automatic position from 8.96)

```shapescript
effect ImpactBloom {
 position impactPosition("orb" "wall")
 start impactTime("orb" "wall")
 duration 1.2
}
```

Declare physics before this call. A missing impact raises an error.
On 8.95 supply a numeric position instead. A numeric start
also works. Duration alone starts at zero. The active interval includes its
start and excludes its end. Particle and volume clocks start at zero there.
Delay offsets bursts inside this interval. The floor stays in world coordinates.
An effect can extend the timeline past the last motion key. Its geometry
stays allocated while hidden. The authored light still occupies one light slot.
Without duration, omit start and use the original whole-scene behaviour.

## Place and customize

```shapescript
sphere {
 size 2.85
 material EnergyShield
 params 4 .045 .5 3
}
particles SparkBurst {
 position 2 1 0
 burst .8
 count 1080
}
particles SpiralGate {
 position -2 1 0
 count 2400
}
```

- Shield parameters give hex density per local unit, positive edge width in cell units, vertical scan cycles per second and emission gain. The pattern is projected for a front view along Z. The rim uses the local Z normal. The effect is decorative and does not block other objects. Give the scene a timeline for the scan to move.
- Particle positions are world coordinates. Each burst starts at its declared scene time in seconds. A spark streak occupies 18 consecutive points. The gate lies roughly in XY with a little depth in Z. Reduce its count in multiples of 2,400 to preserve whole arms. Keep at least one full set.
- Glow size, brightness and bloom depend on the camera and the host scene. The preview camera, background and postprocessing stay outside each export.

Recreate a preview from the package directory with a built CLI and Chromium.

```sh
node dist/mulmo3d.mjs render examples/vfx/SparkBurst.shape --backend webgl --time .51 --width 720 --height 405 -o sparks-preview.png
```
