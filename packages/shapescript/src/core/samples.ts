import type { ToolSample } from "gui-chat-protocol";
import { SAMPLE_LINE_AUDIO } from "./sampleVoice";

/** The chair, which two samples show: on its own, and beside the swatches. */
const CHAIR = `// A chair of boards. bevel's edges line rounds only the four edges that
// run along one axis of a cube: each board's long edges are eased and its
// two ends stay square, so it stands flat and meets the next board flush.
// material wood is a preset (a colour, a roughness and a grain); grain names
// the axis of the board's own that its grain runs along, how large it is
// drawn, and with seed which piece of wood it is

define ease 0.015

// Upright boards: the edges, and the grain, along y
define post {
    option length 1
    option width 0.1
    option depth 0.1
    option piece 0
    bevel {
        radius ease
        segments 3
        edges y
        cube {
            position 0 length / 2 0
            size width length depth
            material wood
            grain y scale 0.4 seed piece
        }
    }
}

// Boards across the chair: along x
define rail {
    option length 1
    option height 0.08
    option piece 0
    bevel {
        radius ease
        segments 3
        edges x
        cube {
            size length height 0.04
            material wood
            grain x scale 0.4 seed piece
        }
    }
}

// Boards from front to back: along z
define stretcher {
    option length 1
    option piece 0
    bevel {
        radius ease
        segments 3
        edges z
        cube {
            size 0.04 0.08 length
            material wood
            grain z scale 0.4 seed piece
        }
    }
}

// Front legs to the seat, back legs on up to carry the back
for x in (-0.4 0.4) {
    post {
        position x 0 0.4
        length 0.84
        piece x
    }
    post {
        position x 0 -0.4
        length 1.9
        piece x + 2
    }
    stretcher {
        position x 0.78 0
        length 0.7
        piece x
    }
    stretcher {
        position x 0.3 0
        length 0.7
        piece x + 2
    }
}
rail {
    position 0 0.78 0.4
    length 0.7
    piece 1
}
rail {
    position 0 0.78 -0.4
    length 0.7
    piece 2
}

// The back: two rails and the slats between them
rail {
    position 0 1.78 -0.4
    length 0.7
    height 0.16
    piece 3
}
rail {
    position 0 1.1 -0.4
    length 0.7
    piece 4
}
for x in (-0.2 0 0.2) {
    post {
        position x 1.14 -0.4
        length 0.56
        width 0.09
        depth 0.03
        piece x + 5
    }
}

// The seat is an extrude laid flat, its own +z up. rim +z rounds the rim of
// that end only: soft to sit on, square underneath where it rests on the frame.
// Its grain runs along its own x, from side to side, in a lighter wood: a
// color after the preset changes the colour and keeps the grain
bevel {
    radius 0.03
    segments 6
    rim +z
    extrude {
        position 0 0.88 0.05
        orientation 0 0 0.5
        size 1 1 0.08
        material wood
        color (0.8 0.6 0.4)
        grain x scale 0.4 seed 9
        roundrect {
            size 0.9 0.8
            radius 0.06
        }
    }
}`;

export const samples: ToolSample[] = [
  {
    name: "Basic Shapes",
    args: {
      title: "Basic 3D Shapes",
      script: `// Basic shapes demonstration
cube {
 position -2 0 0
 size 1
 color (1 0.3 0.3)
}
sphere {
 position 0 0 0
 size 1
 color (0.3 1 0.3)
}
cylinder {
 position 2 0 0
 size 0.5 1
 color (0.3 0.3 1)
}`,
    },
  },
  {
    name: "Circular Pattern",
    args: {
      title: "Circular Pattern",
      script: `// 12個の立方体を円形に配置

define count 12
define radius 3

for i in 1 to count {
    // 各立方体の角度を計算（2 * PI = 6.283ラジアン）
    define angle ((i / count) * 6.283)

    // 円形配置のためのX座標とZ座標を計算
    define x (cos(angle) * radius)
    define z (sin(angle) * radius)

    // グラデーションカラーを作成
    define colorValue (i / count)

    cube {
        position x 0 z
        size 0.5
        color colorValue 0.5 (1 - colorValue)
    }
}

// 中心に参考用の球体を配置
sphere {
    position 0 0 0
    size 0.3
    color 1 1 0
    opacity 0.5
}`,
    },
  },
  {
    name: "CSG Difference",
    args: {
      title: "Hollow Sphere",
      script: `// Create a hollow sphere using CSG difference
difference {
    sphere {
        size 2
        color (1 0.5 0)
    }
    sphere {
        size 1.7
        color (1 1 1)
    }
    cube {
        position 0 0 2
        size 2
    }
}`,
    },
  },
  {
    name: "Bevel",
    args: {
      title: "Rounded Boxes",
      script: `// bevel rounds a cube's edges and corners, inside the cube's own size

// A sharp cube, to compare
cube {
    position -2.6 0 0
    size 2 1 1.4
    color (0.75 0.75 0.78)
}

// The same cube, rounded
bevel {
    radius 0.15
    segments 8
    cube {
        size 2 1 1.4
        color (0.85 0.55 0.3)
    }
}

// One segment is a chamfer
bevel {
    radius 0.15
    segments 1
    cube {
        position 2.6 0 0
        size 2 1 1.4
        color (0.35 0.6 0.85)
    }
}

// A rounded box is a solid: drill it
difference {
    bevel {
        radius 0.25
        cube {
            position 0 0 2.2
            size 2 0.5 1.4
            color (0.4 0.7 0.45)
        }
    }
    for x in (-0.5 0.5) {
        cylinder {
            position x 0 2.2
            size 0.5 2
        }
    }
}`,
    },
  },
  {
    name: "BevelExtrude",
    args: {
      title: "Rounded Rims",
      script: `// bevel rounds the rims of a straight extrude: the edges where its two
// flat ends meet its walls. The outline has to be convex.

// A sharp hexagonal slab, to compare
extrude {
    position -2.6 0 0
    size 2 2 0.6
    color (0.75 0.75 0.78)
    polygon {
        sides 6
    }
}

// The same slab with its rims rounded: the six edges along it stay sharp
bevel {
    radius 0.15
    segments 8
    extrude {
        size 2 2 0.6
        color (0.85 0.55 0.3)
        polygon {
            sides 6
        }
    }
}

// A round outline: a puck. One segment would be a chamfer
bevel {
    radius 0.2
    extrude {
        position 2.6 0 0
        size 2 2 0.6
        color (0.35 0.6 0.85)
        circle
    }
}

// A path's outline, and a radius of half the depth: no straight wall is left
bevel {
    radius 0.3
    extrude {
        position -1.3 -2.6 0
        size 1 1 0.6
        color (0.7 0.45 0.75)
        path {
            point -1 -0.8
            point 1 -0.8
            point 0.4 0.8
            point -1 0.5
            point -1 -0.8
        }
    }
}

// It is a solid: cut the hole afterwards (an outline with a hole is refused)
difference {
    bevel {
        radius 0.15
        extrude {
            position 1.3 -2.6 0
            size 2 2 0.6
            color (0.4 0.7 0.45)
            roundrect
        }
    }
    cylinder {
        position 1.3 -2.6 0
        orientation 0 0 0.5
        size 0.8 2
    }
}`,
    },
  },
  {
    name: "BevelChair",
    args: {
      title: "Wooden Chair",
      script: CHAIR,
    },
  },
  {
    name: "Material Presets",
    args: {
      title: "Chair and Material Swatches",
      script: `${CHAIR}

// The four presets, as swatches beside the chair. Each is a whole material:
// one after another leaves nothing of the one before
detail 48
material wood
grain y scale 0.4
sphere {
    position 0.9 0.2 0.6
    size 0.4
}
material metal
sphere {
    position 1.4 0.2 0.6
    size 0.4
}
material ceramic
sphere {
    position 0.9 0.2 0.1
    size 0.4
}
material glass
sphere {
    position 1.4 0.2 0.1
    size 0.4
}

// The properties after a preset change it: tinted, frosted glass
color (0.45 0.75 0.5)
roughness 0.35
sphere {
    position 1.15 0.2 -0.4
    size 0.4
}`,
    },
  },
  {
    name: "BevelWatch",
    args: {
      title: "Wristwatch",
      script: `// A wristwatch, face toward +z. bevel's rim line rounds one end of an
// extrude and its edges line rounds a cube along one axis, so every part
// keeps a flat side to sit against the next

detail 48
define steel (0.78 0.8 0.83)
define dark (0.1 0.12 0.2)

// The case: its top rim is rounded and its back is flat on the wrist. It is
// a solid, so the dial's recess is cut from it
difference {
    bevel {
        radius 0.3
        segments 8
        rim +z
        extrude {
            size 4 4 1
            color steel
            metallicity 1
            roughness 0.25
            circle
        }
    }
    extrude {
        position 0 0 0.45
        size 3.2 3.2 0.3
        circle
    }
}

// The dial, at the bottom of the recess
extrude {
    position 0 0 0.31
    size 3.2 3.2 0.04
    color dark
    circle
}

// The crown: its outer rim is rounded, its inner end is flat on the case
bevel {
    radius 0.08
    segments 4
    rim +z
    extrude {
        position 2.15 0 0
        orientation 0 -0.5 0
        size 0.6 0.6 0.4
        color steel
        metallicity 1
        roughness 0.4
        polygon {
            sides 12
        }
    }
}

// Hour markers: bars with their upright edges chamfered
for i in 1 to 12 {
    group {
        orientation i / 6 0 0
        bevel {
            radius 0.03
            segments 1
            edges z
            cube {
                position 0 1.35 0.345
                size 0.1 0.3 0.04
                color steel
                metallicity 1
                roughness 0.3
            }
        }
    }
}

// Hands: a radius of half the width rounds each end to a half circle, and
// the face stays flat. The edges along the hand are left out, so the radius
// can be more than half its thickness
define hand {
    option length 1
    option width 0.1
    bevel {
        radius width / 2
        edges z
        cube {
            position 0 length / 2 - width / 2 0
            size width length 0.03
            color (0.95 0.95 0.95)
        }
    }
}
group {
    position 0 0 0.37
    orientation 10 / 6 + 1 / 36 0 0
    hand {
        length 0.9
        width 0.14
    }
}
group {
    position 0 0 0.41
    orientation 10 / 30 0 0
    hand {
        length 1.4
    }
}

// The pin that holds them, capped the way the case is
bevel {
    radius 0.04
    segments 3
    rim +z
    extrude {
        position 0 0 0.385
        size 0.22 0.22 0.15
        color steel
        metallicity 1
        roughness 0.3
        circle
    }
}

// Lugs and a bracelet: every bar is rounded along x only, so its two ends
// are flat. The links overlap a little, and print as one piece with the case
define bar {
    option length 0.5
    bevel {
        radius 0.15
        edges x
        cube {
            size 2.3 length 0.3
            color steel
            metallicity 1
            roughness 0.35
        }
    }
}
for side in (-1 1) {
    for x in (-1.35 1.35) {
        bevel {
            radius 0.25
            edges x
            cube {
                position x side * 1.9 -0.2
                size 0.5 1.2 0.6
                color steel
                metallicity 1
                roughness 0.25
            }
        }
    }
    for i in 0 to 4 {
        bar {
            position 0 side * (2.3 + i * 0.45) -0.35
        }
    }
}`,
    },
  },
  {
    name: "Tube",
    args: {
      title: "Branches and Cables",
      script: `// tube draws a round tube through points in space, with a radius at each

define bark (0.45 0.3 0.18)

// A tree: a trunk and two branches. smooth draws a curve through the
// points, and a last radius of 0 ends each in a point
tube {
    color bark
    smooth
    point 0 0 0 radius 0.35
    point 0.05 1 0 radius 0.25
    point -0.1 2 0.1 radius 0.18
    point 0 3 0 radius 0
}
tube {
    color bark
    smooth
    point 0.02 0.9 0 radius 0.16
    point 0.7 1.5 0.2 radius 0.1
    point 1.1 2.3 0.3 radius 0
}
tube {
    color bark
    smooth
    point -0.05 1.6 0.05 radius 0.12
    point -0.6 2 -0.3 radius 0.07
    point -0.8 2.7 -0.5 radius 0
}

// A cable: the block's own radius serves every point that names none
tube {
    position 2 0 0
    color (0.15 0.15 0.18)
    radius 0.06
    sides 12
    smooth
    point 0 0.06 0
    point 1 0.06 0.4
    point 1.2 0.8 0
    point 2 1.2 -0.4
    point 2.2 2 0
}

// Points from a loop: a spring
tube {
    position -2.5 0 0
    color (0.7 0.72 0.75)
    radius 0.07
    sides 10
    for i in 0 to 60 {
        point 0.5 * cos(i / 4) i / 20 0.5 * sin(i / 4)
    }
}

// Without smooth the pieces are straight and each bend is mitred. A tube is
// a solid: a thinner one, a little longer at both ends, hollows a pipe
difference {
    tube {
        color (0.8 0.5 0.25)
        radius 0.3
        point -1.5 0.3 2.5
        point 0 0.3 2.5
        point 0 1.8 2.5
    }
    tube {
        radius 0.22
        point -1.6 0.3 2.5
        point 0 0.3 2.5
        point 0 1.9 2.5
    }
}`,
    },
  },
  {
    name: "Deform",
    args: {
      title: "Bent, Twisted and Tapered",
      script: `// bend, twist and taper deform the shapes in their block along an axis
// (y unless the block names another). The low end stays as it is

// A twisted column: its top is half a turn round from its foot
twist {
    position -3 0 0
    angle 1
    color (0.8 0.78 0.7)
    cube {
        position 0 1.5 0
        size 0.8 3 0.8
    }
}

// A tapered leg: its top is 0.4 the size of its foot
taper {
    position -1.5 0 0
    factor 0.4
    color (0.55 0.35 0.2)
    cylinder {
        position 0 1.5 0
        size 0.7 3 0.7
    }
}

// A bent pipe: a quarter turn, toward x. segments is how many parts the
// arc is drawn in
bend {
    angle 0.5
    segments 12
    color (0.3 0.5 0.7)
    cylinder {
        position 0 1.5 0
        size 0.5 3 0.5
    }
}

// Nested blocks, the inner first: tapered, then twisted, then bent
bend {
    position 3.5 0 0
    angle 0.6
    twist {
        angle 2
        taper {
            factor 0.2
            color (0.85 0.7 0.3)
            cube {
                position 0 1.5 0
                size 0.7 3 0.7
            }
        }
    }
}

// Along another axis: a strip that lies along x, bent up toward y
bend {
    position -3 0.05 2.5
    axis x
    angle 0.5
    color (0.7 0.72 0.75)
    cube {
        position 1.5 0 0
        size 3 0.1 0.8
    }
}

// A deformed shape is still a solid: a twisted bar with a hole through it
difference {
    twist {
        position 3 0 2.5
        angle 0.5
        color (0.75 0.35 0.3)
        cube {
            position 0 1 0
            size 0.8 2 0.8
        }
    }
    cylinder {
        position 3 1 2.5
        orientation 0 0 0.5
        size 0.4 2 0.4
    }
}`,
    },
  },
  {
    name: "MirrorSolidify",
    args: {
      title: "Mirrored and Solidified",
      script: `// mirror draws the shapes in its block and their reflection in a plane
// of the block (across x unless an axis line names another); solidify
// gives an open surface a thickness

// One wing, built beside the plane, and its reflection
mirror {
    color (0.3 0.5 0.7)
    cube {
        position 0.9 0.5 0
        size 1.2 0.2 0.8
    }
}

// An open path extrudes to a wall with no thickness. solidify makes it a
// solid 0.1 thick, and mirror adds its other half
mirror {
    position 0 0 2
    color (0.8 0.6 0.3)
    solidify {
        thickness 0.1
        extrude {
            size 1 1 1.2
            path {
                point 0 0
                point 0.8 0
                point 1.2 0.8
            }
        }
    }
}

// A flat fill made a plate, which is then a solid to drill
difference {
    solidify {
        position -1 0 -2.5
        thickness 0.2
        color (0.7 0.72 0.75)
        fill {
            path {
                point 0 0
                point 2 0
                point 2 1.2
                point 0 1.2
                point 0 0
            }
        }
    }
    cylinder {
        position 0 0.6 -2.5
        orientation 0 0 0.5
        size 0.5 1 0.5
    }
}`,
    },
  },
  {
    name: "Texture",
    args: {
      title: "Textured Globe",
      script: `// texture draws a picture on a sphere: north up, the picture's centre
// facing +X. "test-pattern" is a generated grid that needs no file; any
// other name is a picture the host supplied, and a name it has none for
// is reported and drawn in the shape's colour. (On any other shape the
// picture is projected: the sample "Projected Texture")

detail 64

texture "test-pattern"
sphere {
    size 2
}

// A colour takes the texture's place again
color (0.75 0.75 0.78)
cylinder {
    position 0 -1.3 0
    size 1.2 0.6 1.2
}`,
    },
  },
  {
    name: "Projected Texture",
    args: {
      title: "Projected Texture",
      script: `// On any shape but a sphere, texture projects its picture along the three
// axes of the shape's own frame: one picture a unit whatever the shape's
// size, turning and moving with the shape. Nothing about the shape changes

texture "test-pattern"

// A box: the picture at the same scale on every face
cube {
    position -2.2 0 0
    size 1.5
}

// A bevelled box: its rounds blend the three projections
bevel {
    radius 0.25
    cube {
        size 1.5
    }
}

// An extrusion, and a hole cut by a shape with no texture: the cut is
// in the cutter's colour
difference {
    extrude {
        position 2.2 0 0
        size 1.5 1.5 0.5
        square
    }
    cylinder {
        position 2.2 0 0
        orientation 0 0 0.5
        size 0.7 1
        color 0.9
    }
}

// Rolled a quarter turn: the picture turns with the box
cube {
    position 0 1.7 0
    orientation 0.5
    size 1 2 1
}`,
    },
  },
  {
    name: "Surface Noise",
    args: {
      title: "Perfume Bottle",
      script: `// A perfume bottle on a stone slab. noise is a solid noise drawn in the
// material: color is the second colour the shape's own is blended towards,
// bump shades the surface as if dented, scale is how large it is drawn and
// seed which noise it is (its own number: no rnd is drawn). No shape changes
detail 48

// A material with a noise in it: two colours of stone and shallow dents
define stone material {
    color 0.8 0.78 0.74
    roughness 0.7
    noise color 0.45 0.43 0.4 scale 2.5 seed 7 bump 0.3
}
cube {
    position 0 -0.06 0
    size 2.2 0.12 1.6
    material stone
}

// The perfume, drawn before the glass around it
cube {
    position 0 0.45 0
    size 0.72 0.64 0.32
    color 0.9 0.55 0.15 0.75
    roughness 0.1
}

// Thick glass: a rounded box with its inside cut away
difference {
    material glass
    bevel {
        radius 0.12
        cube {
            position 0 0.55 0
            size 0.9 1.1 0.5
        }
    }
    cube {
        position 0 0.58 0
        size 0.74 0.92 0.34
    }
}

// A frosted neck: a bump alone, which leaves the colour as it is
cylinder {
    position 0 1.17 0
    size 0.26 0.16
    material glass
    roughness 0.5
    noise bump 0.6 scale 0.2
}

// A cap of hammered brass: a darker second colour in the dents
cylinder {
    position 0 1.4 0
    size 0.34 0.3
    material metal
    color 0.85 0.68 0.35
    noise color 0.55 0.4 0.15 scale 0.4 seed 2 bump 0.8
}`,
    },
  },
  {
    name: "Refraction",
    args: {
      title: "Crystal Ball on Brass",
      script: `// A crystal ball in a brass cradle, before a screen of slats. refraction
// bends what is behind a shape: ior is how strongly (1 not at all, glass 1.5)
// and thickness how far the light goes inside. Change ior to 1 and the slats
// and the brass hoop run straight through the ball
detail 64
background 0.86 0.85 0.81

define ball 1.3
define brass material {
    color 0.83 0.6 0.25
    metallicity 1
    roughness 0.28
}

camera {
    position 0.75 1.3 4.2
    fov 0.2
}

// The plinth and the screen: opaque, as what is seen bent has to be
color 0.3 0.32 0.33
roughness 0.7
cylinder {
    position 0 -0.06 -0.3
    size 3.2 0.12
}
for i in -9 to 9 {
    if i % 3 = 0 {
        color 0.7 0.27 0.17
    } else {
        color 0.1 0.29 0.34
    }
    cube {
        position i * 0.14 0.95 -0.9
        size 0.07 1.9 0.07
    }
}

// A brass hoop on the screen, partly behind the ball
torus {
    position 0.42 1.22 -0.8
    size 1.05
    innerRadius 0.035
    material brass
}

// The cradle: a foot, a stem and a ring the ball rests in
material brass
cylinder {
    position 0 0.04 0.1
    size 0.9 0.08
}
cylinder {
    position 0 0.16 0.1
    size 0.16 0.2
}
torus {
    position 0 0.34 0.1
    orientation 0 0 0.5
    size 0.86
    innerRadius 0.035
}
for i in 1 to 3 {
    tube {
        smooth
        point 0 0.2 0.1 radius 0.035
        point 0.26 * cos(i * 2 * pi / 3) 0.2 0.1 + 0.26 * sin(i * 2 * pi / 3) radius 0.03
        point 0.395 * cos(i * 2 * pi / 3) 0.34 0.1 + 0.395 * sin(i * 2 * pi / 3) radius 0.03
    }
}

// The ball: clear crystal
sphere {
    position 0 0.86 0.1
    size ball
    material glass
    color 0.95 0.98 0.98
    roughness 0
    refraction ior 1.5 thickness 0.9
}`,
    },
  },
  {
    name: "Smooth Union",
    args: {
      title: "Teddy Bear",
      script: `// A teddy bear. smoothUnion joins balls and capsules into one body, with a
// fillet where they meet in place of a crease: blend is how wide the fillet
// is, resolution how fine the grid the surface is drawn on. Neither changes
// the other. Move or resize the ears: they stay joined to the head
define earSide 0.42
define earHeight 2.28
define earSize 0.2

define fur material {
    color 0.68 0.46 0.26
    roughness 0.95
    noise color 0.52 0.33 0.17 scale 0.35 seed 3 bump 0.5
}
define cream (0.93 0.82 0.64)
define dark (0.12 0.09 0.08)

smoothUnion {
    material fur
    blend 0.16
    resolution 64
    // body, head and snout
    capsule 0 0.62 0 0 0.92 0 radius 0.66
    ball 0 1.8 0.04 radius 0.56
    ball 0 1.68 0.5 radius 0.24
    // tail
    ball 0 0.36 -0.68 radius 0.16
    for side in (-1 1) {
        ball side * earSide earHeight 0 radius earSize
        // an arm and a leg: a radius, and the two ends of a straight line
        capsule side * 0.58 1.25 0.1 side * 0.98 0.72 0.42 radius 0.19
        capsule side * 0.38 0.32 0.3 side * 0.55 0.26 0.95 radius 0.25
    }
}

// What is not fur is drawn as ordinary shapes, placed on the body
for side in (-1 1) {
    sphere {
        position side * 0.2 1.92 0.55
        size 0.11
        color dark
        roughness 0.2
    }
    sphere {
        position side * earSide earHeight earSize * 0.85
        size earSize * 1.2 earSize * 1.2 earSize * 0.5
        color cream
    }
    sphere {
        position side * 0.55 0.26 1.17
        size 0.3 0.3 0.1
        color cream
    }
}
sphere {
    position 0 1.76 0.71
    size 0.17 0.12 0.1
    color dark
    roughness 0.3
}`,
    },
  },
  {
    name: "Smooth Difference",
    args: {
      title: "Bowl, Pebble and Shell",
      script: `// smoothDifference is its first part less the rest, smoothIntersection what
// every part holds, and a shell line makes any of them hollow. blend rounds
// the creases each would leave
define clay (0.8 0.45 0.3)

// A bowl: a ball with a ball cut from it. The blend rounds its rim
smoothDifference {
    position -1.5 0 0
    color clay
    blend 0.08
    resolution 64
    ball 0 0 0 radius 0.6
    ball 0 0.25 0 radius 0.5
}

// A pebble: what two balls share, its edge rounded
smoothIntersection {
    color 0.55 0.6 0.65
    roughness 0.4
    blend 0.15
    resolution 64
    ball 0 -0.55 0 radius 1
    ball 0 0.55 0 radius 1
}

// A hollow gourd, cut open to show its wall: nowhere thinner than the shell
difference {
    position 1.5 0 0
    smoothUnion {
        color 0.9 0.8 0.5
        blend 0.2
        shell 0.06
        resolution 64
        ball 0 -0.15 0 radius 0.45
        ball 0 0.4 0 radius 0.28
    }
    cube {
        position 0 0 0.5
        size 2 2 1
    }
}`,
    },
  },
  {
    name: "Smooth Materials",
    args: {
      title: "Penguin",
      script: `// A penguin: one closed body in three materials. A ball or capsule line may
// end with a material of its own (color, material, roughness …). The surface
// is that part's wherever it is the nearest part, so the line between two
// materials runs through the middle of their fillet, and nothing is split
define coat material {
    color 0.07 0.08 0.11
    roughness 0.5
}
define down material {
    color 0.96 0.96 0.93
    roughness 0.75
}
define horn material {
    color 0.98 0.58 0.12
    roughness 0.4
}

smoothUnion {
    material coat
    blend 0.14
    // the line between two materials follows the grid: finer is crisper
    resolution 112
    // body and head
    capsule 0 0.75 0 0 1.25 0 radius 0.62
    ball 0 1.95 0.02 radius 0.46
    // belly and face: in front of the body, so the front is theirs
    capsule 0 0.72 0.17 0 1.2 0.15 radius 0.54 material down
    ball 0 1.9 0.2 radius 0.33 material down
    // beak
    capsule 0 1.86 0.5 0 1.82 0.74 radius 0.08 material horn
    for side in (-1 1) {
        // a wing and a foot
        capsule side * 0.64 1.4 0 side * 0.84 0.7 0.05 radius 0.12
        capsule side * 0.26 0.1 0.15 side * 0.36 0.08 0.6 radius 0.13 material horn
    }
}
for side in (-1 1) {
    sphere {
        position side * 0.17 2.03 0.45
        size 0.09
        color 0.02 0.02 0.02
        roughness 0.2
    }
}

// In a smoothDifference the wall a cut leaves is the cut's: a glazed bowl
smoothDifference {
    position 1.7 0.5 0.3
    color 0.35 0.6 0.8
    roughness 0.3
    blend 0.06
    resolution 64
    ball 0 0 0 radius 0.5
    ball 0 0.3 0 radius 0.45 color 0.97 0.97 0.95
}`,
    },
  },
  {
    name: "Subdivision",
    args: {
      title: "Sports Car",
      script: `// A sports car from a few sections. subdivision draws the smooth surface of
// a loft's sections: each section is a ring of control points, joined point
// to point to the next one's, and the surface is drawn toward them without
// passing through. Change a number in a row and the body follows, with no
// twist and no crease but the ones asked for

// The body, nose to tail. A row is a section: where it is along the car,
// half its width, the heights of its floor, its widest line, its shoulder
// and its top, and half the width of its top
define body (
    (2.25 0.64 0.36 0.44 0.52 0.54 0.38)
    (1.70 0.95 0.18 0.42 0.64 0.70 0.56)
    (0.60 0.92 0.14 0.42 0.72 0.80 0.60)
    (-0.40 0.92 0.14 0.44 0.78 0.84 0.60)
    (-1.20 1.00 0.16 0.50 0.90 0.94 0.58)
    (-1.90 0.95 0.24 0.54 0.88 0.90 0.56)
    (-2.30 0.66 0.40 0.58 0.76 0.78 0.42)
)
// The canopy, front to back: where, half its width, the heights of its base
// and its top, and half the width of its top
define canopy (
    (0.75 0.44 0.70 0.80 0.26)
    (0.00 0.62 0.74 1.17 0.40)
    (-0.80 0.60 0.80 1.13 0.38)
    (-1.55 0.40 0.86 0.94 0.24)
)
define wheelRadius 0.34
define axles (1.38 -1.32)

define paint material {
    color 0.78 0.05 0.07
    metallicity 0.35
    roughness 0.28
}

difference {
    subdivision {
        levels 3
        ends round
        // the two edges of the floor: sharp for two levels, then rounded
        crease rail 1 2 sharpness 2
        loft {
            material paint
            for s in body {
                path {
                    position 0 0 s.first
                    point -0.8 * s.second s.third
                    point 0.8 * s.second s.third
                    point s.second s.fourth
                    point 0.94 * s.second s.fifth
                    point s.seventh s.sixth
                    point -s.seventh s.sixth
                    point -0.94 * s.second s.fifth
                    point -s.second s.fourth
                    point -0.8 * s.second s.third
                }
            }
        }
    }
    // the wheel arches, cut from the body as from any solid
    for z in axles {
        for side in (-1 1) {
            cylinder {
                position side wheelRadius z
                orientation 0.5
                size wheelRadius * 2.3 0.6
                color 0.04 0.04 0.05
            }
        }
    }
}

subdivision {
    levels 3
    ends round
    loft {
        color 0.05 0.07 0.1
        roughness 0.08
        metallicity 0.6
        for s in canopy {
            path {
                position 0 0 s.first
                point -s.second s.third
                point s.second s.third
                point s.second (s.third + s.fourth) / 2
                point s.fifth s.fourth
                point -s.fifth s.fourth
                point -s.second (s.third + s.fourth) / 2
                point -s.second s.third
            }
        }
    }
}

for z in axles {
    for side in (-1 1) {
        cylinder {
            position side * 0.72 wheelRadius z
            orientation 0.5
            size wheelRadius * 2 0.24
            color 0.06 0.06 0.07
            roughness 0.9
        }
        cylinder {
            position side * 0.8 wheelRadius z
            orientation 0.5
            size wheelRadius * 1.2 0.1
            material metal
        }
    }
}
// lights
for side in (-1 1) {
    sphere {
        position side * 0.5 0.6 1.78
        size 0.22 0.1 0.34
        color 1 0.97 0.85
        glow 1 0.97 0.85
    }
    sphere {
        position side * 0.44 0.68 -2.12
        size 0.3 0.07 0.08
        color 1 0.1 0.05
        glow 0.8 0.05 0.02
    }
}`,
    },
  },
  {
    name: "Lattice",
    args: {
      title: "Stylized Face",
      script: `// A stylized face to edit by two numbers. lattice puts a box of control
// points round the shapes in its block, and each move line pulls one of
// them: the face follows smoothly, and stays the closed body it was
define cheek 0.25  // how far each cheek is pushed out; below 0 hollows them
define jaw 0.2     // how much wider and squarer the jaw is; below 0 narrows it

define skin material {
    color 0.93 0.72 0.6
    roughness 0.6
}

lattice {
    // 3 control points across (x), 4 up (y), 3 deep (z), numbered from 1:
    // x 1 and 3 are the two sides, y 1 is the chin's level and y 4 the
    // crown's, z 3 is the front
    divisions 2 3 2
    // cheeks: the front control points beside the mouth
    move 1 2 3 -cheek 0 0
    move 3 2 3 cheek 0 0
    // jaw: the lowest control points at the sides, out and a little down
    move 1 1 2 -jaw -jaw / 2 0
    move 3 1 2 jaw -jaw / 2 0
    move 1 1 3 -jaw 0 0
    move 3 1 3 jaw 0 0

    smoothUnion {
        material skin
        blend 0.2
        resolution 72
        // skull, face and chin
        ball 0 1.3 0 radius 0.82
        ball 0 0.85 0.2 radius 0.6
        capsule -0.14 0.42 0.46 0.14 0.42 0.46 radius 0.25
        // nose
        capsule 0 1.05 0.84 0 0.82 0.98 radius 0.09
        for side in (-1 1) {
            // an ear and a brow
            capsule side * 0.84 1.2 -0.05 side * 0.86 0.98 -0.02 radius 0.1
            capsule side * 0.2 1.32 0.74 side * 0.44 1.33 0.64 radius 0.07
        }
    }
    for side in (-1 1) {
        sphere {
            position side * 0.3 1.14 0.7
            size 0.2
            color 0.1 0.12 0.16
            roughness 0.15
        }
    }
    // mouth
    tube {
        color 0.7 0.3 0.3
        smooth
        radius 0.045
        point -0.2 0.6 0.7
        point 0 0.55 0.77
        point 0.2 0.6 0.7
    }
}`,
    },
  },
  {
    name: "Parametric",
    args: {
      title: "Seashell",
      script: `// A seashell from one formula. parametric draws the surface a formula of two
// parameters gives: u runs along the spiral, from the tip to the mouth, and
// v round the whorl; point is where the surface is at each u and v.
// Change a number and the shell follows
define turns 4.5 // whorls of the spiral
define growth 1.7 // how many times larger each whorl is than the one before
define spire 1.4 // how tall the shell stands
define width 0.62 // how thick a whorl is, beside how far out it is
define ribs 14 // ridges on each whorl (0 for a smooth shell)
define ribDepth 0.035

// solidify gives the surface, open at the mouth, a wall with an inside
solidify {
    thickness 0.03
    offset 1
    parametric {
        color 0.97 0.84 0.7
        roughness 0.35
        range v 0 2 * pi
        wrap v
        segments 288 32
        // how large the shell is at u: 1 at the mouth
        define grown pow(growth, turns * (u - 1))
        define turn u * turns * 2 * pi
        define whorl width * grown * (1 + ribDepth * cos(ribs * turn))
        define out grown + whorl * cos(v)
        point out * cos(turn) spire * (1 - grown) + whorl * sin(v) out * sin(turn)
    }
}`,
    },
  },
  {
    name: "Scatter",
    args: {
      title: "Cherry Blossom Tree",
      script: `// A cherry tree in blossom. scatter copies the shapes in its block over the
// shapes in its surface block: a triangle gets copies by its share of the
// area, and the same seed gives the same tree every time.
// Change a count or a seed
define twigCount 150      // twigs on the boughs
define blossomCount 2200  // blossoms on the twigs
define fallen 260         // petals on the ground

define bark (0.33 0.22 0.19)
define petalPink (1 0.78 0.86)
detail 12

// The trunk: drawn, and nothing grows from it
tube {
    color bark
    smooth
    sides 12
    point 0.1 0 0 radius 0.42
    point 0 0.5 0.03 radius 0.3
    point -0.08 1.2 0 radius 0.25
    point 0.02 1.9 0.05 radius 0.2
}

// The boughs: drawn here, and below the surface the twigs grow from
define boughs {
    color bark
    tube {
        smooth
        point 0 1.75 0.03 radius 0.19
        point 0.7 2.4 0.25 radius 0.13
        point 1.5 2.75 0.5 radius 0.08
        point 2.3 2.85 0.7 radius 0.03
    }
    tube {
        smooth
        point 0 1.8 0.05 radius 0.18
        point -0.6 2.5 -0.2 radius 0.12
        point -1.4 3 -0.3 radius 0.07
        point -2.2 3.15 -0.2 radius 0.03
    }
    tube {
        smooth
        point 0 1.8 0 radius 0.17
        point 0.15 2.6 -0.6 radius 0.11
        point 0.4 3.2 -1.3 radius 0.07
        point 0.5 3.5 -2 radius 0.03
    }
    tube {
        smooth
        point 0 1.85 0.05 radius 0.16
        point -0.2 2.7 0.6 radius 0.1
        point -0.5 3.3 1.2 radius 0.06
        point -0.8 3.6 1.8 radius 0.03
    }
    tube {
        smooth
        point 0.02 1.9 0.05 radius 0.17
        point 0.1 2.8 0.05 radius 0.11
        point 0.3 3.6 -0.1 radius 0.06
        point 0.35 4.2 0 radius 0.03
    }
}
boughs

// A twig is built along its own +Y, and align turns that to the bough's
// surface where it stands. size and turn vary each copy by the seed. The
// block is used twice below, and one seed gives the same twigs both times:
// the twigs drawn are the very twigs the blossoms stand on
define twigs {
    scatter {
        count twigCount
        seed 4
        align
        size 0.6 1.5
        turn 1
        surface {
            boughs
        }
        tube {
            color bark
            sides 5
            smooth
            point 0 -0.03 0 radius 0.03
            point 0.06 0.3 0 radius 0.022
            point 0.02 0.62 0.08 radius 0.012
            point 0.1 0.9 0.1 radius 0
        }
    }
}
twigs

// Blossoms over the twigs: a scatter may stand in another's surface. Five
// petals and a heart are joined once, and every blossom draws with that one
// geometry and its materials
scatter {
    count blossomCount
    seed 9
    align
    size 0.7 1.3
    turn 1
    surface {
        twigs
    }
    detail 8
    union {
        for i in 1 to 5 {
            rotate 0 0.4 0
            sphere {
                color petalPink
                roughness 0.6
                position 0.085 0.045 0
                orientation 0.07 0 0
                size 0.15 0.022 0.11
            }
        }
        sphere {
            color 0.86 0.3 0.45
            position 0 0.045 0
            size 0.05 0.035 0.05
        }
    }
}

// The lawn, and the petals fallen on it: with no align they lie as they
// were built, each turned its own way. The circle is only somewhere to
// scatter over, and is not drawn
detail 48
cylinder {
    color 0.42 0.6 0.36
    position 0 -0.1 0
    size 7 0.2 7
}
scatter {
    count fallen
    seed 21
    size 0.6 1.2
    turn 1
    surface {
        circle {
            orientation 0 0 -0.5
            size 6.4
        }
    }
    detail 8
    sphere {
        color petalPink
        position 0 0.012 0
        size 0.15 0.012 0.1
    }
}`,
    },
  },
  {
    name: "Terrain",
    args: {
      title: "Pine Lake",
      script: `// A lake among hills, with pines. displace raises a parametric surface by a
// seeded noise, along its own normals: the formula says where the land lies
// (a bowl for the lake, a ridge behind it), the noise makes it hills, and
// the same seed makes the same hills every time.
// Change a seed, the hills or a count
define hills 2.2       // how high the noise raises the land
define landSeed 3      // which hills
define reach 11        // the land's radius
define lake 2.6        // the lake's radius, about
define shore 3         // from the lake's floor up to the bank
define ridge 4.5       // the ridge behind the lake
define pines 420
define maples 60
define rocks 90

// The land from radius \`from\` out, on a round grid: u goes round and v is
// the radius. Whatever part is asked for has the hills of the whole, for the
// noise is read where a point is
define land {
    option from 0
    parametric {
        range u 0 2 * pi
        range v from reach
        wrap u
        segments 120 round(72 * (reach - from) / reach)
        displace hills scale 40 seed landSeed
        // 0 on the lake's floor, 1 from the bank out
        define t min(1, max(0, (v - lake) / shore))
        define bank t * t * (3 - 2 * t)
        // higher behind the lake, and toward the rim
        define back pow(max(0, sin(u)), 2) * pow(max(0, v - lake - shore) / (reach - lake - shore), 2)
        point v * cos(u) (bank - 1) * (hills + 0.3) + 0.1 * bank + ridge * back v * sin(u)
    }
}

// The land drawn, two greens over it by a noise of the material. It is an
// open surface, seen from above: solidify gives it an underside
color 0.33 0.5 0.26
noise color 0.52 0.5 0.3 scale 14 seed 2
solidify {
    thickness 0.4
    offset -1
    land
}
noise none

// The water: level at 0, and the shore is where the hills come up through it
detail 64
cylinder {
    color 0.25 0.5 0.62
    opacity 0.82
    roughness 0.15
    position 0 -0.03 0
    size 2 * lake + 1.6 * shore 0.06 2 * lake + 1.6 * shore
}

// Pines over the land from the bank out: with no align they stand upright,
// each its own size and turned its own way
detail 10
scatter {
    count pines
    seed 8
    size 0.55 1.45
    turn 1
    surface {
        land { from lake + shore }
    }
    cylinder {
        color 0.36 0.25 0.18
        position 0 0.15 0
        size 0.1 0.5 0.1
    }
    for i in 0 to 2 {
        cone {
            color 0.13 0.34 - 0.04 * i 0.2
            position 0 0.6 + 0.32 * i 0
            size 0.62 - 0.14 * i 0.6 0.62 - 0.14 * i
        }
    }
}

// A few maples in autumn among them
scatter {
    count maples
    seed 31
    size 0.7 1.3
    turn 1
    surface {
        land { from lake + shore }
    }
    cylinder {
        color 0.3 0.22 0.18
        position 0 0.25 0
        size 0.08 0.7 0.08
    }
    sphere {
        color 0.86 0.42 0.14
        roughness 0.8
        position 0 0.78 0
        size 0.7 0.62 0.7
    }
}

// Rocks over all of it, the lake's floor too: align lays each on the slope
detail 6
scatter {
    count rocks
    seed 5
    align
    size 0.5 1.6
    turn 1
    surface {
        land
    }
    sphere {
        color 0.55 0.54 0.52
        roughness 0.9
        position 0 0.04 0
        size 0.34 0.2 0.26
    }
}`,
    },
  },
  {
    name: "City",
    args: {
      title: "City After Rain",
      script: `// A city at dusk, after rain. Everything in it repeats: a storey of a
// tower, a window, a lamp, a tree, a car. seed fixes what rnd answers, so
// the same script is the same city every time, and a viewer draws each kind
// of part that repeats (the same size and the same material) in one go.
// Change the seed, the blocks or the storeys
seed 11
define blocks 6        // blocks a side
define tallest 12      // storeys of the tallest tower
define pitch 3.4       // from one block to the next
define lot 2           // a tower's side
define storey 0.42

define concrete (0.56 0.58 0.62)
define brick (0.55 0.36 0.3)
define slate (0.3 0.36 0.45)
define lit (1 0.82 0.45)
define unlit (0.1 0.13 0.2)

background 0.06 0.08 0.14
detail 12

// Wet asphalt: smooth enough to shine
define span ((blocks - 1) * pitch / 2)
cube {
    color 0.07 0.08 0.1
    roughness 0.15
    metallicity 0.55
    position 0 -0.05 0
    size (blocks * pitch + 1) 0.1 (blocks * pitch + 1)
}

// A window, lit or not as rnd falls
define pane {
    option wide 0.27
    option deep 0.03
    if rnd < 0.42 {
        cube {
            color lit
            glow lit
            size wide 0.21 deep
        }
    } else {
        cube {
            color unlit
            roughness 0.2
            metallicity 0.6
            size wide 0.21 deep
        }
    }
}

// A tower: a slab, a ledge and four windows a side for every storey
define tower {
    option tone concrete
    option floors 3
    for k in 1 to floors {
        define y ((k - 0.5) * storey)
        cube {
            color tone
            roughness 0.8
            position 0 y 0
            size lot storey lot
        }
        cube {
            color 0.75 0.76 0.78
            position 0 (y + storey / 2) 0
            size (lot + 0.1) 0.04 (lot + 0.1)
        }
        define out (lot / 2 + 0.005)
        for n in 1 to 4 {
            define along ((n - 2.5) * 0.44)
            for s in 0 to 1 {
                pane {
                    position along y (out * (s * 2 - 1))
                }
                pane {
                    wide 0.03
                    deep 0.27
                    position (out * (s * 2 - 1)) y along
                }
            }
        }
    }
    cube {
        color 0.22 0.23 0.26
        position 0 (floors * storey + 0.1) 0
        size (lot - 0.5) 0.2 (lot - 0.5)
    }
}

define tree {
    cylinder {
        color 0.32 0.22 0.16
        position 0 0.2 0
        size 0.08 0.4 0.08
    }
    sphere {
        color 0.2 0.45 0.25
        roughness 0.9
        position 0 0.62 0
        size 0.55 0.65 0.55
    }
}

define lamp {
    cylinder {
        color 0.2 0.2 0.22
        metallicity 0.8
        position 0 0.5 0
        size 0.04 1 0.04
    }
    sphere {
        color lit
        glow lit
        position 0 1.03 0
        size 0.13
    }
}

for i in 1 to blocks {
    for j in 1 to blocks {
        define x ((i - 1) * pitch - span)
        define z ((j - 1) * pitch - span)
        // The pavement, and a lamp at its corner
        cube {
            color 0.4 0.41 0.44
            roughness 0.45
            position x 0.03 z
            size 2.5 0.06 2.5
        }
        lamp {
            position (x + 1.12) 0.06 (z + 1.12)
        }
        if rnd < 0.14 {
            // A park
            for n in 1 to 5 {
                tree {
                    position (x + (rnd - 0.5) * 1.8) 0.06 (z + (rnd - 0.5) * 1.8)
                }
            }
        } else {
            define high floor(3 + rnd * (tallest - 2))
            define pick (rnd * 3)
            if pick < 1 {
                tower {
                    tone concrete
                    floors high
                    position x 0.06 z
                }
            } else {
                if pick < 2 {
                    tower {
                        tone brick
                        floors high
                        position x 0.06 z
                    }
                } else {
                    tower {
                        tone slate
                        floors high
                        position x 0.06 z
                    }
                }
            }
        }
        // Cars parked along the two streets by the block
        if rnd < 0.7 {
            cube {
                color 0.75 0.12 0.1
                roughness 0.3
                metallicity 0.4
                position (x + pitch / 2 - 0.28) 0.09 (z + (rnd - 0.5) * 1.6)
                size 0.24 0.18 0.54
            }
        }
        if rnd < 0.7 {
            cube {
                color 0.85 0.86 0.9
                roughness 0.3
                metallicity 0.4
                position (x + (rnd - 0.5) * 1.6) 0.09 (z + pitch / 2 - 0.28)
                size 0.54 0.18 0.24
            }
        }
    }
}`,
    },
  },
  {
    name: "Keyframes",
    args: {
      title: "Swinging Desk Lamp",
      script: `// A desk lamp that swings. Each animate block is a joint: its key lines say
// how the block is turned at a time (seconds; orientation is roll yaw pitch
// in half-turns), and it carries everything inside it, the next joint
// included. The shapes of a block are built about its own origin, which is
// the point it turns about. The model stands as at time 0 until it is played,
// and its last keys are its first, so it swings round again
define reach 1.1      // the length of each arm
define lean 0.1       // how far the lower arm leans either way
define beat 4         // seconds there and back

define arm {
    cylinder {
        position 0 reach / 2 0
        size 0.06 reach 0.06
        material metal
        color 0.75 0.76 0.8
    }
}
define joint {
    option called "joint"
    sphere {
        name called
        size 0.16
        material metal
        color 0.3 0.31 0.34
    }
}

// The base, which stays where it is
cylinder {
    name "base"
    position 0 0.05 0
    size 0.9 0.1 0.9
    color 0.16 0.17 0.2
    roughness 0.5
}

// The shoulder: the lower arm leans one way, then the other
animate {
    position 0 0.1 0
    ease smooth
    key 0 orientation -lean
    key beat / 2 orientation lean
    key beat orientation -lean
    joint { called "shoulder" }
    arm

    // The elbow, at the end of the lower arm: it folds as the arm leans
    translate 0 reach 0
    animate {
        ease smooth
        key 0 orientation 0.3
        key beat / 2 orientation 0.42
        key beat orientation 0.3
        joint { called "elbow" }
        arm

        // The head, at the end of the upper arm: it nods twice a swing
        translate 0 reach 0
        animate {
            ease smooth
            key 0 orientation 0.42
            key beat / 4 orientation 0.5
            key beat / 2 orientation 0.42
            key beat * 3 / 4 orientation 0.5
            key beat orientation 0.42
            joint { called "wrist" }
            // The shade opens away from the arm: a cone turned point first
            cone {
                position 0 0.2 0
                orientation 1
                size 0.5 0.4 0.5
                color 0.85 0.3 0.2
                roughness 0.4
            }
            sphere {
                name "bulb"
                position 0 0.38 0
                size 0.2
                color 1 0.95 0.7
                glow 1 0.9 0.6
            }
        }
    }
}`,
    },
  },
  {
    name: "Motion Formulas",
    args: {
      title: "Running Steam Engine",
      script: `// A steam engine that runs. The crank turns, the connecting rod swings on it
// and the piston slides: a slider crank, each part where a formula of time
// puts it. A motion line gives a block's position, orientation or size as
// expressions of time, in seconds from 0 to the block's duration (sin and cos
// take radians; an orientation is roll yaw pitch in half-turns). Written as
// key lines at 25 a second, these four blocks would be 404 of them
detail 48
define throw 0.56      // the crank's radius: half the piston's stroke
define rod 2.35        // the connecting rod, between its two pins
define period 2        // seconds a turn of the crank
define run 4           // seconds in all: two turns, ending where it began

// The crank's angle at a time, in radians, and where that puts its pin
define angle(t) { 2 * pi * t / period }
define pinX(t) { throw * cos(angle(t)) }
define pinY(t) { -throw * sin(angle(t)) }
// How far along the bed the rod's far end is: the rod is the long side of a
// right triangle whose short side is the pin's height
define slide(t) { pinX(t) + sqrt(rod * rod - pinY(t) * pinY(t)) }

define steel 0.8 0.81 0.84
define brass 0.86 0.66 0.3
define green 0.1 0.32 0.24

camera {
    position 4.4 1.5 7
    fov 0.2
}

// What stands still: the bed, the bearing, the guides and the cylinder
group {
    color green
    roughness 0.45
    cube {
        name "bed"
        position 1.9 -1.3 -0.2
        size 6.6 0.2 1.7
    }
    cube {
        position 0 -0.62 -0.4
        size 0.5 1.16 0.2
    }
    // the saddle the cylinder lies in, and the post under the lower guide
    cube {
        position 4.1 -0.845 0
        size 1.1 0.71 0.9
    }
    cube {
        position 2.4 -0.775 0
        size 0.2 0.85 0.3
    }
    for end in -1 to 1 step 2 {
        cylinder {
            position 4.1 + end * 0.79 0 0
            orientation 0.5
            size 1.14 0.08 1.14
        }
    }
    color steel
    metallicity 0.4
    roughness 0.35
    // the guides: wide enough apart for the rod to swing between them, and
    // run into the cylinder's end, which holds the upper one
    for side in -1 to 1 step 2 {
        cube {
            name "guide"
            position 2.445 side * 0.33 0
            size 1.69 0.06 0.3
        }
    }
}
// The cylinder, of glass here to show the piston in it
cylinder {
    name "cylinder"
    position 4.1 0 0
    orientation 0.5
    size 1 1.5 1
    color 0.7 0.88 0.95
    opacity 0.3
}

// The shaft, with the flywheel and the crank on it: one turn a period
animate {
    duration run
    motion orientation 2 * time / period
    color green
    roughness 0.45
    torus {
        name "flywheel"
        position 0 0 -0.7
        size 2.2
        innerRadius 0.09
    }
    for spoke in 1 to 3 {
        cube {
            position 0 0 -0.7
            orientation spoke / 3
            size 0.07 2 0.07
        }
    }
    cylinder {
        position 0 0 -0.7
        orientation 0 0 0.5
        size 0.42 0.2 0.42
    }
    color steel
    metallicity 0.4
    roughness 0.35
    cylinder {
        position 0 0 -0.43
        orientation 0 0 0.5
        size 0.2 0.74 0.2
    }
    // the crank: an arm from the shaft out to its pin
    cube {
        position throw / 2 0 -0.14
        size throw + 0.3 0.26 0.1
    }
    cylinder {
        name "crank pin"
        color brass
        position throw 0 -0.05
        orientation 0 0 0.5
        size 0.14 0.26 0.14
    }
}

// The connecting rod: its near end rides the crank pin, and it leans so
// that its far end stays on the line the piston slides along
animate {
    duration run
    motion position pinX(time) pinY(time) 0 orientation asin(pinY(time) / rod) / pi
    color steel
    metallicity 0.4
    roughness 0.35
    cube {
        name "connecting rod"
        position rod / 2 0 0
        size rod 0.12 0.08
    }
    color brass
    cylinder {
        name "big end"
        orientation 0 0 0.5
        size 0.3 0.1 0.3
    }
    cylinder {
        name "small end"
        position rod 0 0
        orientation 0 0 0.5
        size 0.3 0.1 0.3
    }
}

// The crosshead, the piston rod and the piston: they only slide
animate {
    duration run
    motion position slide(time) 0 0
    color steel
    metallicity 0.4
    roughness 0.35
    cylinder {
        position 0.875 0 0
        orientation 0.5
        size 0.08 1.75 0.08
    }
    cylinder {
        name "piston"
        position 1.75 0 0
        orientation 0.5
        size 0.94 0.16 0.94
    }
    // the pin that holds the rod's small end, the crosshead and the piston
    // rod together
    cylinder {
        position 0 0 -0.05
        orientation 0 0 0.5
        size 0.1 0.26 0.1
    }
    // the crosshead, behind the rod, as tall as the guides are apart
    cube {
        name "crosshead"
        color brass
        position 0 0 -0.12
        size 0.3 0.6 0.1
    }
}

// The governor on the cylinder: two balls hung from a spindle, two turns a
// period. An arm runs from the spindle's axis at the hub down and out to the
// centre of its ball. A positive roll is clockwise, which swings the foot of
// an upright arm toward -x: the arm on the side toward +x rolls the other way
define hub 0.76        // how far up the spindle the arms hang from
define arm 0.5         // an arm's length, from the hub to its ball's centre
define lean 0.2        // how far an arm leans out from the spindle, in half-turns
define reach arm * sin(pi * lean)   // a ball's distance from the spindle
define drop arm * cos(pi * lean)    // and how far below the hub it hangs
translate 4.1 0.5 0
animate {
    duration run
    motion orientation 0 4 * time / period
    color steel
    metallicity 0.4
    roughness 0.35
    cylinder {
        name "spindle"
        position 0 0.4 0
        size 0.06 0.8 0.06
    }
    for side in -1 to 1 step 2 {
        cube {
            name "governor arm"
            position side * reach / 2 hub - drop / 2 0
            orientation -side * lean
            size 0.03 arm 0.03
        }
        sphere {
            name "governor ball"
            color brass
            position side * reach hub - drop 0
            size 0.24
        }
    }
}`,
    },
  },
  {
    name: "Jingle",
    args: {
      title: "Dancer in a Music Box",
      script: `// A music box that plays while it is open. The lid rises and the dancer stands
// up, a waltz of eight bars plays once, and she lies down as the lid closes.
// The jingle block is the music: it keeps the motion's time, round after round.
// The same numbers place the notes and move the parts, so each pin of the
// cylinder meets its tooth of the comb as its note sounds
detail 32
define beat 0.5                      // seconds
define beats 24                      // eight bars of three
define opens 1.5                     // when the first note sounds
define closes opens + beats * beat   // and when the last has been held
define run 16

jingle {
    tempo 60 / beat
    start opens
    reverb "room"
    musicbox "D5 G5 B5 | A5:2 F#5 | E5 G5 C6 | B5:3 | C6 B5 G5 | A5 E5 F#5 | G5 D5 B4 | G5:3" 0.9
    musicbox "G3 B3+D4 B3+D4 | D3 A3+D4 A3+D4 | C3 G3+E4 G3+E4 | G3 B3+D4 B3+D4 | C3 G3+E4 G3+E4 | D3 F#3+C4 F#3+C4 | G3 B3+D4 B3+D4 | G3+B3+D4:3" 0.4
}

// The melody as pins: the tooth each beat plucks, from B4 (0) up to C6 (7),
// and 8 for a beat that holds the note before it
define teeth (1 4 6 5 8 3 2 4 7 6 8 8 7 6 4 5 2 3 4 1 0 4 8 8)
define across(tooth) { (tooth - 3.5) * 0.22 }

// How far through the music a time is, from 0 to 1
define played(t) { min(1 max(0 ((t - opens) / (closes - opens)))) }

define walnut 0.36 0.2 0.12
define lining 0.5 0.08 0.14
define brass 0.86 0.66 0.3

camera {
    position 3 4.4 7.6
    fov 0.2
}

// The box: a floor, three walls and the red lining of the stage
group {
    color walnut
    roughness 0.5
    cube {
        name "floor"
        position 0 0.05 0
        size 3 0.1 2
    }
    for side in -1 to 1 step 2 {
        cube {
            position side * 1.45 0.55 0
            size 0.1 0.9 2
        }
    }
    cube {
        position 0 0.55 -0.95
        size 2.8 0.9 0.1
    }
    color lining
    roughness 0.9
    cube {
        name "stage"
        position 0 0.25 -0.4
        size 2.8 0.3 1
    }
}

// The front is glass, to see the music made behind it
cube {
    name "glass"
    position 0 0.55 0.95
    size 2.8 0.9 0.04
    color 0.8 0.9 0.95
    opacity 0.15
    roughness 0.1
}

// The comb: eight steel teeth reaching for the cylinder
group {
    metallicity 0.4
    roughness 0.3
    color brass
    cube {
        position 0 0.24 0.84
        size 2 0.28 0.1
    }
    color 0.8 0.81 0.84
    for tooth in 0 to 7 {
        cube {
            name "tooth"
            position across(tooth) 0.39 0.78
            size 0.15 0.02 0.22
        }
    }
}

// The cylinder: one turn for the whole melody, with a pin for each note
translate 0 0.39 0.45
animate {
    duration run
    motion orientation 0 0 -2 * played(time)
    metallicity 0.4
    roughness 0.35
    color brass
    cylinder {
        name "cylinder"
        orientation 0.5
        size 0.36 2.2 0.36
    }
    color 1 0.9 0.6
    for i in 0 to beats - 1 {
        if teeth[i] < 8 {
            define turn 2 * pi * i / beats
            cube {
                name "pin"
                position across(teeth[i]) (sin(turn) * 0.2) (cos(turn) * 0.2)
                size 0.05
            }
        }
    }
    // the shaft out through the wall, and the crank on it
    cylinder {
        position 1.4 0 0
        orientation 0.5
        size 0.08 0.6 0.08
    }
    cube {
        position 1.7 0.17 0
        size 0.06 0.42 0.1
    }
    sphere {
        name "knob"
        position 1.8 0.34 0
        size 0.18
        color 0.95 0.93 0.86
        metallicity 0
    }
}
translate 0 -0.39 -0.45

// The lid, about its hinge along the back
translate 0 1 -1
animate {
    ease smooth
    key 0 orientation 0
    key 0.2 orientation 0
    key opens orientation 0 0 0.6
    key closes orientation 0 0 0.6
    key run - 0.6 orientation 0
    key run orientation 0
    color walnut
    roughness 0.5
    cube {
        name "lid"
        position 0 0.05 1
        size 3.06 0.1 2.06
    }
    color lining
    roughness 0.9
    cube {
        position 0 -0.01 1
        size 2.7 0.02 1.7
    }
    color brass
    metallicity 0.4
    roughness 0.35
    sphere {
        position 0 0.04 2.04
        size 0.16 0.12 0.1
    }
}
translate 0 -1 1

// The dancer, on a post in the stage: folded forward under the lid, upright
// while it is open
translate 0 0.7 -0.5
cylinder {
    position 0 -0.15 0
    size 0.07 0.3 0.07
    color brass
    metallicity 0.4
    roughness 0.35
}
animate {
    ease smooth
    key 0 orientation 0 0 -0.5
    key 0.2 orientation 0 0 -0.5
    key opens orientation 0
    key closes orientation 0
    key run - 0.6 orientation 0 0 -0.5
    key run orientation 0 0 -0.5
    // She turns once every two bars, and rises a little on each bar
    animate {
        duration run
        motion position 0 0.06 * abs(sin(8 * pi * played(time))) 0 orientation 0 8 * played(time)
        color 0.96 0.8 0.7
        roughness 0.6
        cylinder {
            position 0 0.2 0
            size 0.05 0.44 0.05
        }
        cylinder {
            position 0.07 0.28 0
            orientation 0.2
            size 0.045 0.26 0.045
        }
        sphere {
            name "head"
            position 0 0.86 0
            size 0.15 0.17 0.15
        }
        for side in -1 to 1 step 2 {
            cylinder {
                position side * 0.13 0.84 0
                orientation side * 0.11
                size 0.035 0.3 0.035
            }
            cylinder {
                position side * 0.1 1.04 0
                orientation -side * 0.24
                size 0.03 0.2 0.03
            }
        }
        color 0.3 0.16 0.1
        sphere {
            position 0 0.93 -0.03
            size 0.15 0.1 0.13
        }
        color 0.95 0.62 0.72
        sphere {
            position 0 0.62 0
            size 0.17 0.32 0.13
        }
        cone {
            name "skirt"
            position 0 0.47 0
            size 0.54 0.2 0.54
        }
    }
}`,
    },
  },
  {
    name: "Skeleton",
    args: {
      title: "Brass Robot on a Small World",
      script: `// A clockwork robot that walks round a world of its own. Its skeleton is
// bones, one inside another: each is a joint, rests at its position in the
// bone around it, and turns from there by its motion line, carrying whatever
// is in its block. One define makes both legs and one both arms, and the hat
// and the lantern are attached to bones afterwards, from outside
detail 32
define strides 8           // strides in one turn of the world
define period 1            // seconds a stride
define run strides * period
define world 1.5           // the world's radius, to the road
define ankle 0.13          // how high the ankle is over the sole
define limb 0.56           // how long a thigh is, and a shin
define stand 1.1           // how high the hips are over the road

define brass material {
    color 0.87 0.62 0.27
    metallicity 0.65
    roughness 0.28
}
define steel material {
    color 0.3 0.33 0.38
    metallicity 0.6
    roughness 0.35
}
define copper material {
    color 0.78 0.36 0.22
    metallicity 0.6
    roughness 0.3
}

background 0.78 0.86 0.89
camera {
    position 3.6 1.6 6.2
    orientation 0 -0.1675 0.041
    fov 0.2
}

// ── The walk, as functions of how far through its stride a leg is: p, 0 to 1
// For the first part of it the foot is on the road and goes back with it, and
// for the rest it swings forward again, leaving the road and meeting it at
// the road's own speed
define planted 0.6
define reach pi * planted / strides          // how far round the world, in radians
define stride(t) { t / period - floor(t / period) }
define swung(p) { max(0 ((p - planted) / (1 - planted))) }
define carry 2 * (1 - planted) / planted
define swing(u) { 2 * u * u * (3 - 2 * u) - 1 - carry * u * (1 - u) * (1 - 2 * u) }
define round(p) {
    if p < planted {
        reach * (1 - 2 * p / planted)
    } else {
        reach * swing(swung(p))
    }
}
define rise(p) { 0.15 * pow(sin(pi * swung(p)) 2) }
define bob(p) { 0.025 * cos(4 * pi * (p - planted / 2)) }

// Where that puts the ankle from the hip: forward, and down
define out(p) { world + ankle + rise(p) }
define ahead(p) { out(p) * sin(round(p)) }
define below(p) { stand + bob(p) + world - out(p) * cos(round(p)) }
// The knee makes the leg as long as that, and the thigh points it there
define fold(p) { acos(sqrt(pow(ahead(p) 2) + pow(below(p) 2)) / (2 * limb)) / pi }
define lean(p) { atan(ahead(p) / below(p)) / pi + fold(p) }
// The sole lies along the road, and the toe dips as the foot swings
define tread(p) { round(p) / pi + 0.08 * sin(2 * pi * swung(p)) * sin(pi * swung(p)) }

define joint {
    option across 0.2
    option wide 0.2
    cylinder {
        orientation 0 0 0.5
        size across wide across
        material steel
    }
    cylinder {
        orientation 0 0 0.5
        size (across * 0.5) (wide + 0.03) (across * 0.5)
        material brass
    }
}
define tubing {
    option long 0.5
    option thick 0.12
    cylinder {
        position 0 -long / 2 0
        size thick long thick
        material brass
    }
    for end in (0.22 0.78) {
        cylinder {
            position 0 -long * end 0
            size (thick * 1.22) 0.035 (thick * 1.22)
            material copper
        }
    }
}

define leg {
    option called "left"
    option side 1
    option start 0         // how far through its stride it begins
    bone "thigh " called {
        position 0 0 side * 0.17
        motion orientation -lean(stride(time + start))
        joint
        tubing {
            long limb
            thick 0.15
        }
        bone "shin " called {
            position 0 -limb 0
            steps run * 100        // a knee is quick: read it closely
            motion orientation 2 * fold(stride(time + start))
            joint { across 0.18 }
            tubing {
                long limb
                thick 0.12
            }
            bone "foot " called {
                position 0 -limb 0
                steps run * 100
                motion orientation lean(stride(time + start)) - 2 * fold(stride(time + start)) + tread(stride(time + start))
                joint {
                    across 0.14
                    wide 0.16
                }
                bevel {
                    radius 0.035
                    segments 4
                    cube {
                        position 0.06 -0.085 0
                        size 0.4 0.09 0.22
                        material steel
                    }
                }
                bevel {
                    radius 0.035
                    segments 4
                    cube {
                        position 0.1 -0.02 0
                        size 0.24 0.08 0.17
                        material brass
                    }
                }
            }
        }
    }
}

define arm {
    option called "left"
    option side 1
    option start 0
    define beat(t) { cos(2 * pi * stride(t + start)) }
    bone "upper arm " called {
        position 0 0.43 side * 0.43
        motion orientation 0.07 * beat(time)
        sphere {
            size 0.25
            material copper
        }
        tubing {
            long 0.4
            thick 0.11
        }
        bone "forearm " called {
            position 0 -0.4 0
            orientation -0.17             // how it rests: bent at the elbow
            motion orientation 0.05 * beat(time)
            joint {
                across 0.15
                wide 0.15
            }
            tubing {
                long 0.34
                thick 0.1
            }
            bone "hand " called {
                position 0 -0.36 0
                orientation 0.17          // and upright again at the wrist
                motion orientation -0.12 * beat(time)
                sphere {
                    size 0.14
                    material steel
                }
                for grip in -1 to 1 step 2 {
                    cube {
                        position 0 -0.09 grip * 0.05
                        orientation 0 0 grip * 0.06
                        size 0.07 0.13 0.03
                        material copper
                    }
                }
            }
        }
    }
}

skeleton {
    duration run
    bone "hips" {
        position 0 stand 0
        motion position 0 bob(stride(time)) 0
        bevel {
            radius 0.06
            cube {
                position 0 0.06 0
                size 0.3 0.18 0.42
                material steel
            }
        }
        leg
        leg {
            called "right"
            side -1
            start period / 2
        }

        bone "chest" {
            position 0 0.17 0
            motion orientation 0 0.025 * cos(2 * pi * time / period)
            cylinder {
                size 0.24 0.14 0.24
                material copper
            }
            bevel {
                radius 0.13
                segments 8
                cube {
                    position 0 0.32 0
                    size 0.46 0.56 0.64
                    material brass
                }
            }
            // a row of rivets round the seam
            for side in -1 to 1 step 2 {
                for i in -2 to 2 {
                    sphere {
                        position (side * 0.228) 0.14 (i * 0.09)
                        size 0.026
                        material steel
                    }
                }
            }
            // each arm goes with the other side's leg
            arm
            arm {
                called "right"
                side -1
                start period / 2
            }

            // The gauge on its chest, whose needle shivers as it steps
            group {
                position 0.225 0.38 0
                torus {
                    orientation 0 0.5
                    size 0.32
                    material copper
                }
                cylinder {
                    orientation 0.5
                    size 0.26 0.05 0.26
                    color 0.97 0.94 0.84
                    roughness 0.5
                }
            }
            bone "needle" {
                position 0.255 0.38 0
                motion orientation 0 0 0.16 * sin(2 * pi * time / run) + 0.035 * sin(8 * pi * time / period)
                cube {
                    position 0.002 0.045 0
                    size 0.008 0.11 0.016
                    color 0.75 0.1 0.08
                }
                sphere {
                    size 0.035
                    material steel
                }
            }

            // The key in its back: it unwinds, a turn every two strides
            bone "key" {
                position -0.23 0.36 0
                motion orientation 0 0 time / period
                cylinder {
                    position -0.1 0 0
                    orientation 0.5
                    size 0.06 0.24 0.06
                    material steel
                }
                for side in -1 to 1 step 2 {
                    torus {
                        position -0.23 0 side * 0.1
                        orientation 0 0.5
                        size 0.2
                        material copper
                    }
                }
            }

            bone "neck" {
                position 0 0.6 0
                motion orientation 0 -0.025 * cos(2 * pi * time / period)
                cylinder {
                    position 0 0.04 0
                    size 0.17 0.14 0.17
                    material steel
                }
                // It looks about, once to each side on its way round
                bone "head" {
                    position 0 0.1 0
                    key 0 orientation 0
                    key run * 0.2 orientation 0 0.1
                    key run * 0.35 orientation 0 0.1
                    key run * 0.55 orientation 0 -0.12
                    key run * 0.75 orientation 0 -0.12
                    key run orientation 0
                    ease smooth
                    bevel {
                        radius 0.11
                        segments 8
                        cube {
                            position 0 0.19 0
                            size 0.38 0.36 0.46
                            material brass
                        }
                    }
                    for side in -1 to 1 step 2 {
                        cylinder {
                            position 0.19 0.24 side * 0.105
                            orientation 0.5
                            size 0.15 0.05 0.15
                            material steel
                        }
                        sphere {
                            name "eye"
                            position 0.2 0.24 side * 0.105
                            size 0.07 0.11 0.11
                            color 1 0.95 0.75
                            glow 0.9 0.7 0.3
                        }
                        cylinder {
                            position 0 0.2 side * 0.245
                            orientation 0 0 0.5
                            size 0.16 0.05 0.16
                            material copper
                        }
                    }
                    for i in -2 to 2 {
                        cube {
                            position 0.19 0.1 i * 0.035
                            size 0.02 0.06 0.016
                            material steel
                        }
                    }
                }
            }
        }
    }

    // What it wears and carries: shapes for a bone, written apart from it
    attach "head" {
        translate -0.01 0.37 0
        rotate 0.02
        color 0.16 0.17 0.23
        roughness 0.7
        cylinder { size 0.5 0.025 0.5 }
        cylinder {
            position 0 0.12 0
            size 0.31 0.24 0.31
        }
        cylinder {
            position 0 0.04 0
            size 0.32 0.05 0.32
            color 0.7 0.14 0.12
        }
    }
    attach "hand left" {
        translate 0 -0.13 0
        torus {
            position 0 -0.03 0
            size 0.13
            material steel
        }
        cone {
            position 0 -0.14 0
            size 0.2 0.1 0.2
            material copper
        }
        cylinder {
            name "lantern"
            position 0 -0.25 0
            size 0.13 0.14 0.13
            color 1 0.85 0.45
            glow 0.9 0.6 0.15
        }
        cylinder {
            position 0 -0.34 0
            size 0.18 0.04 0.18
            material copper
        }
    }
}

// ── The world, which turns under its feet as fast as they go back
define tree {
    option tall 0.5
    cylinder {
        position 0 tall * 0.15 0
        size 0.05 (tall * 0.4) 0.05
        color 0.42 0.28 0.18
        roughness 0.9
    }
    for i in 0 to 2 {
        cone {
            position 0 (tall * (0.42 + i * 0.2)) 0
            size (tall * (0.56 - i * 0.12)) (tall * 0.36) (tall * (0.56 - i * 0.12))
            color 0.16 (0.4 + i * 0.07) 0.3
            roughness 0.85
        }
    }
}
define house {
    cube {
        position 0 0.1 0
        size 0.26 0.28 0.22
        color 0.95 0.9 0.8
        roughness 0.8
    }
    for side in -1 to 1 step 2 {
        cube {
            position (side * 0.075) 0.275 0
            orientation side * 0.22
            size 0.24 0.03 0.27
            color 0.72 0.26 0.2
            roughness 0.8
        }
    }
    cube {
        position 0.135 0.08 0
        size 0.01 0.14 0.07
        color 0.35 0.2 0.14
    }
}
// Something standing on the world: turn of the way round, tilt off the road
define about(turn tilt) { turn * 2 0 tilt }

translate 0 -world 0
animate {
    duration run
    motion orientation -2 * time / run
    sphere {
        name "world"
        detail 64
        size world * 2 - 0.06
        color 0.42 0.62 0.36
        roughness 0.95
        noise color 0.3 0.5 0.3 scale 4 seed 3
    }
    cylinder {
        name "road"
        detail 96
        orientation 0 0 0.5
        size world * 2 0.78 world * 2
        color 0.83 0.75 0.61
        roughness 0.9
    }
    for i in 1 to 32 {
        group {
            rotate i / 16
            for side in -1 to 1 step 2 {
                cube {
                    position 0 world side * 0.37
                    size 0.2 0.03 0.07
                    color 0.62 0.55 0.46
                    roughness 0.9
                }
            }
        }
    }
    for i in 0 to 10 {
        group {
            rotate about(i / 11 0.19 + (i % 3) * 0.03)
            translate 0 world - 0.05 0
            tree { tall 0.42 + (i % 4) * 0.07 }
        }
        group {
            rotate about((i + 0.4) / 11 -0.2 - (i % 2) * 0.05)
            translate 0 world - 0.05 0
            if i % 4 = 1 {
                house
            } else {
                tree { tall 0.5 + (i % 3) * 0.09 }
            }
        }
    }
}`,
    },
  },
  {
    name: "IK",
    args: {
      title: "The Lighthouse Keeper's Stairs",
      script: `// A lighthouse keeper climbs a winding stair with the evening lantern, steps
// on to a lift at the top and rides it round the back, down to where the climb
// began. Nothing here works out a knee: each ik names a foot and says where it
// stands and from when to when, and the thigh and the shin are turned for it.
// On the stairs a foot is locked to the ground; on the lift, to the lift
detail 32
define treads 9
define rise 0.21           // from one tread up to the next
define apart 0.3           // and round to it, in radians
define lane 1.45           // how far from the tower's middle the keeper walks
define landing treads + 1.4 // where the lift stops at the top, in treads
define top rise * (treads + 1)
define round pi * 2 - landing * apart // what is left of the circle: the ride

// ── The climb: step n begins at leaves(n) and is down again at lands(n)
define begin 0.5
define beat 0.5
define leaves(n) { begin + (n - 1) * beat }
define lands(n) { leaves(n) + 0.4 }
define aboard lands(treads + 2) + 0.35     // both feet are on the lift
define ashore aboard + 4
define run ashore + 0.6

define eased(t from to) {
    define u min(1 max(0 (t - from) / (to - from)))
    u * u * (3 - 2 * u)
}
// Nothing before 0, t after it, and round the corner between the two
define soft(t) {
    if t < -0.35 { 0 } else {
        if t > 0.35 { t } else { (t + 0.35) * (t + 0.35) / 1.4 }
    }
}
// How many treads up the body is, of so many
define climbed(t many) {
    (soft(t - begin - 0.2) - soft(t - begin - 0.2 - many * beat)) / beat
}
define ride(t) { eased(t aboard ashore) }
// The lift goes back up, empty, while the keeper climbs
define called(t) { eased(t leaves(3) leaves(treads)) }
define lifted(t) { called(t) - ride(t) }
define body(t) { climbed(t landing) * apart + ride(t) * round }
define climbing(t) { eased(t begin - 0.3 begin + 0.4) - eased(t leaves(treads + 2) aboard) }
define hips(t) {
    define high rise * climbed(t treads + 1) - top * ride(t)
    high + 1.03 - 0.13 * climbing(t) + 0.012 * climbing(t) * cos(4 * pi * (t - begin) / (2 * beat))
}

define oilskin material {
    color 0.98 0.74 0.16
    roughness 0.45
}
define navy material {
    color 0.13 0.19 0.33
    roughness 0.85
}
define rubber material {
    color 0.7 0.16 0.13
    roughness 0.35
}
define skin material {
    color 0.93 0.69 0.55
    roughness 0.7
}
define wool material {
    color 0.96 0.95 0.91
    roughness 0.95
}
define brass material {
    color 0.86 0.64 0.3
    metallicity 0.6
    roughness 0.3
}
define red material {
    color 0.78 0.22 0.18
    roughness 0.6
}
define oak material {
    color 0.66 0.45 0.28
    roughness 0.75
}

background 0.45 0.61 0.69
camera {
    position 2 3.7 9.6
    orientation 0 -0.0654 0.043
    fov 0.165
}

// A hoop lying flat: how far across its middle line, and how thick
define ring {
    option across 1
    option thick 0.05
    tube {
        radius thick / 2
        sides 12
        for i in 0 to 24 {
            point (across / 2 * cos(i * pi / 12)) 0 (across / 2 * sin(i * pi / 12))
        }
    }
}

define limb {
    option long 0.5
    option thick 0.14
    option thin 0.11
    sphere { size thick }
    lathe path {
        point 0 0
        point (thick / 2) 0
        point (thin / 2) -long
        point 0 -long
    }
    sphere {
        position 0 -long 0
        size thin
    }
}

define leg {
    option called "left"
    option side -1
    bone "thigh " called {
        position 0 0 side * 0.12
        material navy
        limb {
            thick 0.2
            thin 0.15
        }
        bone "shin " called {
            position 0 -0.5 0
            material navy
            limb {
                thick 0.16
                thin 0.12
            }
            bone "foot " called {
                position 0 -0.5 0
                material rubber
                cylinder {
                    position 0 0.09 0
                    size 0.17 0.24 0.17
                }
                ring {
                    across 0.17
                    thick 0.035
                    position 0 0.2 0
                }
                sphere { size 0.17 }
                hull {
                    sphere {
                        position 0 -0.05 0
                        size 0.17 0.14 0.16
                    }
                    sphere {
                        position 0.13 -0.06 0
                        size 0.17 0.12 0.18
                    }
                }
                bevel {
                    radius 0.015
                    cube {
                        position 0.06 -0.105 0
                        size 0.31 0.03 0.18
                        color 0.16 0.13 0.13
                    }
                }
            }
        }
    }
}

// Where a foot stands: so far round, so far out, its sole at a height
define ankle 0.12
define heel 0.06           // the ankle is behind the middle of the boot
define spot(n side) {
    define out lane + side * 0.12
    define turned n * apart - heel / lane
    (out * sin(turned)) (n * rise + ankle) (out * cos(turned))
}
// first is the step this foot takes first: 1, or 2 for the other
define steps {
    option called "left"
    option side -1
    option first 2
    define last treads + first - 1 + (treads + first) % 2
    ik "foot " called {
        pole 1 0 side * 0.12              // the knee goes forward, and out a little
        lift 0.25
        lock 0 leaves(first) on "lift" position -heel ankle side * 0.12
        for n in first to treads step 2 {
            lock lands(n) leaves(n + 2) position spot(n side) orientation 0 ((heel / lane - n * apart) / pi)
        }
        lock lands(treads + 3 - first) run on "lift" position -heel ankle side * 0.12
    }
}

define arm {
    option called "left"
    option side -1
    option bent -0.3
    option swing 0.05
    bone "upper arm " called {
        position 0 0.46 side * 0.21
        orientation 0 0 side * 0.1
        motion orientation swing * climbing(time) * sin(pi * (time - begin) / beat)
        material oilskin
        limb {
            long 0.3
            thick 0.17
            thin 0.14
        }
        bone "forearm " called {
            position 0 -0.3 0
            orientation bent
            motion orientation -0.04 * climbing(time)
            material oilskin
            limb {
                long 0.26
                thick 0.14
                thin 0.14
            }
            bone "hand " called {
                position 0 -0.31 0
                sphere {
                    size 0.12 0.13 0.11
                    material skin
                }
            }
        }
    }
}

rotate 0 0.5
skeleton {
    duration run
    // The keeper goes round the tower on a bone in the middle of it
    bone "way" {
        motion orientation 0 (-body(time) / pi)
        bone "hips" {
            position 0 0 lane
            motion position 0 hips(time) 0
            sphere {
                size 0.3 0.26 0.4
                material navy
            }
            leg
            leg {
                called "right"
                side 1
            }
            bone "chest" {
                position 0 0.06 0
                motion orientation 0.035 * climbing(time) (0.02 * climbing(time) * sin(pi * (time - begin) / beat))
                material oilskin
                scale 0.92 1 1.08
                lathe path {
                    point 0 -0.16
                    point 0.25 -0.17
                    point 0.262 -0.15
                    curve 0.24 0.1
                    curve 0.21 0.34
                    curve 0.17 0.5
                    point 0.1 0.56
                    point 0 0.56
                }
                scale 1 / 0.92 1 1 / 1.08
                for i in 0 to 3 {
                    sphere {
                        position 0.232 - i * i * 0.003 (-0.03 + i * 0.12) 0
                        size 0.025 0.045 0.045
                        material brass
                    }
                }
                arm
                arm {
                    called "right"
                    side 1
                    bent -0.12
                    swing -0.09
                }
                ring {
                    across 0.22
                    thick 0.1
                    position 0 0.55 0
                    material red
                }
                bone "head" {
                    position 0 0.6 0
                    key 0 orientation 0
                    key leaves(4) orientation 0 0.07
                    key leaves(8) orientation 0 -0.05
                    key aboard orientation 0
                    key aboard + 0.7 orientation 0 0.2
                    key ashore - 0.8 orientation 0 0.2
                    key run orientation 0
                    ease smooth
                    sphere {
                        position 0 0.16 0
                        size 0.32 0.34 0.31
                        material skin
                    }
                    sphere {
                        position 0.165 0.14 0
                        size 0.08 0.07 0.075
                        color 0.9 0.52 0.43
                    }
                    for side in -1 to 1 step 2 {
                        sphere {
                            position 0.142 0.2 side * 0.06
                            size 0.025 0.045 0.032
                            color 0.08 0.08 0.1
                        }
                        sphere {
                            position 0.15 0.095 side * 0.045
                            orientation 0 side * 0.1 side * 0.08
                            size 0.06 0.05 0.12
                            material wool
                        }
                    }
                    // a beard, from ear to ear
                    smoothUnion {
                        material wool
                        blend 0.06
                        resolution 48
                        ball 0.09 0.02 0 radius 0.1
                        ball 0.1 -0.06 0 radius 0.07
                        ball 0.05 0.06 0.1 radius 0.06
                        ball 0.05 0.06 -0.1 radius 0.06
                    }
                    // a sou'wester, long at the back
                    group {
                        position -0.02 0.24 0
                        orientation -0.04
                        material oilskin
                        lathe path {
                            point 0 0.17
                            curve 0.1 0.155
                            curve 0.165 0.07
                            point 0.18 0.015
                            point 0.27 -0.03
                            point 0.265 -0.045
                            point 0.16 -0.005
                            point 0 -0.005
                        }
                        sphere {
                            position -0.17 -0.035 0
                            size 0.3 0.03 0.36
                        }
                    }
                }
            }
        }
    }

    // The lift: an arm round the tower, and a footboard where the lane is
    bone "collar" {
        motion position 0 top * lifted(time) 0 orientation 0 (round * lifted(time) / pi)
        material brass
        cylinder {
            position 0 -0.1 0
            size 1.16 0.14 1.16
        }
        cube {
            position 0 -0.1 0.9
            size 0.1 0.07 0.8
        }
        bone "lift" {
            position 0 0 lane
            cylinder {
                position 0 -0.03 0
                size 0.72 0.06 0.72
                material oak
            }
            material brass
            ring {
                across 0.76
                thick 0.05
                position 0 -0.03 0
            }
            cylinder {
                position 0.2 0.48 0.31
                size 0.035 0.98 0.035
                material brass
            }
            sphere {
                position 0.2 1 0.31
                size 0.09
                material red
            }
        }
    }

    steps
    steps {
        called "right"
        side 1
        first 1
    }
    // The right arm swings by its own lines on the stairs, and holds the lift
    ik "hand right" {
        pole -1 -0.4 0.5
        fk 0 aboard - 0.5
        lock aboard ashore on "lift" position 0.2 1.05 0.31 orientation 0.3
        fk run - 0.05 run
    }

    attach "hand left" {
        rotate 0.3 + 0.04
        translate 0 -0.06 0
        material brass
        group {
            orientation 0 0 0.5
            ring {
                across 0.12
                thick 0.02
            }
        }
        cone {
            position 0 -0.11 0
            size 0.16 0.09 0.16
        }
        cylinder {
            name "lantern"
            position 0 -0.2 0
            size 0.11 0.13 0.11
            color 1 0.9 0.6
            glow 1 0.72 0.25
        }
        cylinder {
            position 0 -0.28 0
            size 0.15 0.035 0.15
        }
    }
}

// ── The stairs
for n in 1 to treads {
    group {
        rotate 0 (-n * apart / pi)
        translate 0 n * rise 0
        // a wedge, narrow at the tower
        bevel {
            radius 0.018
            extrude {
                position 0 -0.035 0
                orientation 0 0 -0.5
                size 1 1 0.07
                material oak
                path {
                    point -0.054 0.45
                    point 0.054 0.45
                    point 0.212 1.97
                    point -0.212 1.97
                    point -0.054 0.45
                }
            }
        }
        cylinder {
            position 0.12 0.42 1.93
            size 0.026 0.86 0.026
            material brass
        }
    }
}
tube {
    material oak
    radius 0.032
    smooth 6
    for n in 1 to treads {
        point (1.93 * sin(n * apart) + 0.12 * cos(n * apart)) (n * rise + 0.86) (1.93 * cos(n * apart) - 0.12 * sin(n * apart))
    }
}

// ── The tower, and the rock it stands on
for i in 0 to 3 {
    cylinder {
        position 0 (0.3 + i * 0.86) 0
        size 1 0.86 1
        detail 64
        color 0.95 - (i % 2) * 0.17 0.94 - (i % 2) * 0.72 0.9 - (i % 2) * 0.72
        roughness 0.7
    }
}
translate 0 3.31 0
cylinder {
    position 0 0.04 0
    size 1.4 0.08 1.4
    material navy
}
for i in 1 to 12 {
    group {
        rotate 0 i / 6
        cylinder {
            position 0 0.2 0.65
            size 0.02 0.26 0.02
            material navy
        }
    }
}
ring {
    across 1.32
    thick 0.035
    position 0 0.33 0
    material navy
}
cylinder {
    name "lamp"
    position 0 0.37 0
    size 0.62 0.58 0.62
    color 1 0.93 0.7
    glow 0.95 0.75 0.35
}
for i in 1 to 8 {
    group {
        rotate 0 i / 4
        cube {
            position 0 0.37 0.315
            size 0.03 0.6 0.03
            material navy
        }
    }
}
cone {
    position 0 0.86 0
    size 0.92 0.4 0.92
    material red
}
sphere {
    position 0 1.09 0
    size 0.1
    material brass
}
translate 0 -3.31 0
cylinder {
    name "rock"
    position 0 -0.35 0
    size 4.6 0.36 4.6
    detail 64
    color 0.52 0.6 0.42
    roughness 0.95
}
cylinder {
    position 0 -0.5 0
    size 4.9 0.36 4.9
    detail 64
    color 0.5 0.49 0.5
    roughness 0.95
}`,
    },
  },
  {
    name: "Skinning",
    args: {
      title: "The Elephant's Bow",
      script: `// A young elephant takes a bow on a circus drum. From the tip of the trunk to
// the tip of the tail it is one mesh, with no ball at a knee and no seam at a
// shoulder: skinned hands that mesh to the bones, each part of it follows the
// bones it lies along, and it bends smoothly where two of them meet. The feet
// are held to the drum by ik, and the skin goes with them
define hide material {
    color 0.52 0.6 0.7
    roughness 0.85
    noise color 0.44 0.52 0.63 scale 0.2 seed 4 bump 0.2
}
define velvet material {
    color 0.74 0.13 0.2
    roughness 0.8
    noise color 0.66 0.1 0.17 scale 0.2 seed 4 bump 0.2
}
define ivory material {
    color 0.97 0.94 0.85
    roughness 0.4
}
define brass material {
    color 0.88 0.67 0.32
    metallicity 0.6
    roughness 0.3
}

background 0.95 0.86 0.72
camera {
    position 3.1 1.7 7.4
    orientation 0 -0.119 0.04
    fov 0.18
}

// ── When things happen
define run 8
define eased(t from to) {
    define u min(1 max(0 (t - from) / (to - from)))
    u * u * (3 - 2 * u)
}
// The trunk goes up with the ball, and comes down
define raised(t) { eased(t 1.2 3) - eased(t 5 6.8) }
// Down on the knees before it, and a little after
define bow(t) { eased(t 0.2 1) - eased(t 1.3 2.4) + 0.6 * (eased(t 5.6 6.5) - eased(t 6.7 7.8)) }
// So many waves in a run, so much of one late
define wave(t beats late) { sin(2 * pi * (t * beats / run - late)) }

// ── Where the trunk's joints and the tail's are at rest
define trunkX (1.14 1.35 1.49 1.58 1.65 1.75)
define trunkY (1.34 1.16 0.95 0.72 0.5 0.31)
define tailX (-0.78 -0.98 -1.09 -1.14)
define tailY (1.2 1.05 0.83 0.58)

define leg {
    option called "front left"
    option along 0.44
    option side -1
    bone "thigh " called {
        position along -0.14 side * 0.24
        bone "shin " called {
            position 0.03 -0.4 0
            bone "foot " called {
                position -0.03 -0.36 0
                for n in -1 to 1 {
                    sphere {
                        position 0.145 * cos(n * 0.75) -0.08 0.145 * sin(n * 0.75)
                        size 0.07 0.08 0.09
                        material ivory
                    }
                }
            }
        }
    }
}

// How a joint of the trunk turns: up with the ball, and swaying on the way
define curl(t n) { 0.02 * wave(t 2 n / 9) - 0.165 * raised(t) - 0.04 * bow(t) }
define sway(t n) { 0.03 * wave(t 2 n / 7) * (1 - raised(t)) }
define swish(t n) { 0.09 * wave(t 4 n / 7) }

define ear {
    option called "left"
    option side -1
    bone "ear " called {
        position -0.1 0.12 side * 0.27
        motion orientation 0 side * (0.06 + 0.05 * wave(time 5 0))
        group {
            orientation 0 side * -0.2
            sphere {
                position -0.22 -0.06 side * 0.02
                size 0.64 0.74 0.09
                material hide
            }
            sphere {
                position -0.2 -0.07 side * 0.036
                size 0.48 0.57 0.08
                color 0.88 0.62 0.62
                roughness 0.9
            }
        }
    }
}

skeleton {
    duration run
    bone "body" {
        position 0 1 0
        motion position 0 (-0.06 - 0.12 * bow(time) + 0.01 * wave(time 4 0)) (0.04 * wave(time 2 0)) orientation (0.035 * bow(time) - 0.02 * raised(time))
        leg
        leg {
            called "front right"
            side 1
        }
        leg {
            called "back left"
            along -0.42
        }
        leg {
            called "back right"
            along -0.42
            side 1
        }
        bone "neck" {
            position 0.46 0.17 0
            motion orientation (0.05 * bow(time) - 0.05 * raised(time)) 0.03 * wave(time 2 0.1)
            bone "head" {
                position 0.42 0.23 0
                motion orientation (0.03 * bow(time) - 0.05 * raised(time)) 0 0.02 * wave(time 2 0.2)
                ear
                ear {
                    called "right"
                    side 1
                }
                for side in (-1 1) {
                    sphere {
                        position 0.255 0.1 side * 0.2
                        size 0.07 0.085 0.06
                        color 0.06 0.06 0.08
                        roughness 0.15
                    }
                    tube {
                        material ivory
                        smooth 6
                        point 0.18 -0.15 side * 0.18 radius 0.045
                        point 0.36 -0.23 side * 0.21 radius 0.036
                        point 0.5 -0.19 side * 0.21 radius 0.014
                    }
                }
                // a velvet cap
                group {
                    position -0.02 0.34 0
                    cylinder {
                        size 0.3 0.06 0.3
                        material brass
                    }
                    cylinder {
                        position 0 0.1 0
                        size 0.26 0.17 0.26
                        material velvet
                    }
                    sphere {
                        position 0 0.2 0
                        size 0.08
                        material brass
                    }
                }
                bone "trunk 1" {
                    position trunkX[0] - 0.88 trunkY[0] - 1.4 0
                    motion orientation curl(time 0) sway(time 0)
                    bone "trunk 2" {
                        position trunkX[1] - trunkX[0] trunkY[1] - trunkY[0] 0
                        motion orientation curl(time 1) sway(time 1)
                        bone "trunk 3" {
                            position trunkX[2] - trunkX[1] trunkY[2] - trunkY[1] 0
                            motion orientation curl(time 2) sway(time 2)
                            bone "trunk 4" {
                                position trunkX[3] - trunkX[2] trunkY[3] - trunkY[2] 0
                                motion orientation curl(time 3) sway(time 3)
                                bone "trunk 5" {
                                    position trunkX[4] - trunkX[3] trunkY[4] - trunkY[3] 0
                                    motion orientation curl(time 4) sway(time 4)
                                    // the ball spins: not a bone, or the trunk would follow it
                                    animate {
                                        position 0.21 -0.39 0
                                        duration run
                                        motion orientation 0 0 time / 2
                                        sphere {
                                            size 0.42
                                            color 0.97 0.75 0.2
                                            roughness 0.35
                                        }
                                        for n in 0 to 1 {
                                            cylinder {
                                                orientation n / 2
                                                size 0.424 0.05 0.424
                                                detail 48
                                                material velvet
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        bone "tail 1" {
            position tailX[0] tailY[0] - 1 0
            motion orientation 0 swish(time 0)
            bone "tail 2" {
                position tailX[1] - tailX[0] tailY[1] - tailY[0] 0
                motion orientation 0 swish(time 1) swish(time 1)
                bone "tail 3" {
                    position tailX[2] - tailX[1] tailY[2] - tailY[1] 0
                    motion orientation 0 swish(time 2) swish(time 2)
                }
            }
        }
    }

    // One mesh for all of it. A velvet girth is a part like any other
    skinned {
        smoothUnion {
            blend 0.1
            resolution 120
            material hide
            capsule -0.36 1.06 0 0.34 1.08 0 radius 0.42
            ball -0.02 1.07 0 radius 0.465 material velvet
            capsule 0.5 1.2 0 0.8 1.36 0 radius 0.27
            ball 0.9 1.42 0 radius 0.33
            for x in (-0.42 0.44) {
                for side in (-1 1) {
                    capsule x 0.8 side * 0.24 (x + 0.03) 0.46 side * 0.24 radius 0.165
                    capsule (x + 0.03) 0.46 side * 0.24 x 0.15 side * 0.24 radius 0.15
                }
            }
            for n in 0 to 4 {
                capsule trunkX[n] trunkY[n] 0 trunkX[n + 1] trunkY[n + 1] 0 radius 0.15 - n * 0.016
            }
            for n in 0 to 2 {
                capsule tailX[n] tailY[n] 0 tailX[n + 1] tailY[n + 1] 0 radius 0.045
            }
            ball tailX[3] tailY[3] 0 radius 0.085
        }
    }

    ik "foot front left" {
        pole 1 0 0
        lock 0 run position 0.44 0.1 -0.24
    }
    ik "foot back left" {
        pole 1 0 0
        lock 0 run position -0.42 0.1 -0.24
    }
    ik "foot back right" {
        pole 1 0 0
        lock 0 run position -0.42 0.1 0.24
    }
    // and one foot up to greet the crowd
    ik "foot front right" {
        pole 1 0 0
        lock 0 1.8 position 0.44 0.1 0.24
        lock 2.8 5 on "body" position 0.86 -0.28 0.24 orientation -0.12
        lock 6 run position 0.44 0.1 0.24
    }
}

// ── The drum, and the ring
define drum 2.5
for n in 0 to 1 {
    cylinder {
        position 0 -0.05 - n * 0.62 0
        size drum + 0.06 0.1 drum + 0.06
        detail 72
        material brass
    }
}
cylinder {
    position 0 -0.02 0
    size drum - 0.1 0.06 drum - 0.1
    detail 72
    color 0.96 0.9 0.76
    roughness 0.9
}
cylinder {
    position 0 -0.36 0
    size drum 0.54 drum
    detail 72
    material velvet
}
for n in 1 to 16 {
    group {
        rotate 0 n / 8
        cube {
            position 0 -0.36 drum / 2 - 0.005
            orientation 0.25
            size 0.2 0.2 0.04
            material ivory
        }
    }
}
cylinder {
    position 0 -0.78 0
    size 4 0.1 4
    detail 72
    color 0.87 0.72 0.5
    roughness 1
}`,
    },
  },
  {
    name: "Rigs",
    args: {
      title: "Once Round the Apple Tree",
      script: `// A calico cat takes her kitten for a walk round the apple tree, and a little
// bird comes hopping after them. Each is one rig: its bones, its body and its
// steps are the language's own, and the lines in it say how it differs. The
// kitten has short legs and takes two steps and more to each of its mother's,
// and every paw stays where it is put down. The collar, the bell and the
// balloon are this script's own, each attached to a bone
define brass material {
    color 0.95 0.74 0.3
    metallicity 0.55
    roughness 0.3
}
define rose material {
    color 0.86 0.2 0.28
    roughness 0.5
}

background 0.75 0.88 0.93
camera {
    position 0.6 2.2 6.6
    orientation 0 -0.029 0.076
    fov 0.17
}

// Once round in so many seconds, for all three: so the walk has no end
define lap 14
define path 1.55

// ── The mother, in three colours
define calico material {
    color 0.97 0.93 0.86
    roughness 0.85
    noise color 0.86 0.45 0.17 scale 1.6 seed 11
}
rig quadruped {
    orientation 0 -0.17 0
    height 1.02
    legs 0.95
    material calico
    accent 0.99 0.97 0.92
    clip walk duration lap around path
    attach "neck" {
        torus {
            position 0.03 0.015 0
            orientation 0.2 0 0
            size 0.2
            material rose
        }
        sphere {
            position 0.125 -0.045 0
            size 0.06
            material brass
        }
    }
}

// ── The kitten, a little way behind her, with a balloon tied to its tail
rig quadruped {
    orientation 0 0.13 0
    height 0.6
    legs 0.66
    head 1.45
    body 0.82
    tail 0.8
    ears 1.15
    color 0.5 0.53 0.6
    accent 0.97 0.96 0.94
    clip walk duration lap around path stride 1.3
    attach "tail 4" {
        tube {
            color 0.95 0.95 0.95
            point 0 0.05 0 radius 0.003
            point -0.02 0.22 0 radius 0.003
            point 0 0.42 0 radius 0.003
        }
        sphere {
            position 0 0.55 0
            size 0.24 0.28 0.24
            color 0.95 0.35 0.4
            roughness 0.2
        }
    }
}

// ── The bird, and how it keeps up
rig bird {
    orientation 0 0.34 0
    height 0.4
    head 1.25
    color 0.98 0.78 0.25
    accent 1 0.95 0.8
    clip jump duration lap around path stride 1.4
}

// ── The path, with grass on either side
cylinder {
    position 0 -0.1 0
    size 5 0.16 5
    detail 96
    color 0.5 0.7 0.36
    roughness 1
}
cylinder {
    position 0 -0.06 0
    size 4.2 0.12 4.2
    detail 96
    color 0.93 0.85 0.69
    roughness 1
}
cylinder {
    position 0 -0.045 0
    size 2 0.12 2
    detail 72
    color 0.46 0.67 0.34
    roughness 1
}

// ── The tree, and its apples
cylinder {
    position 0 0.4 0
    size 0.2 0.9 0.2
    color 0.5 0.34 0.23
    roughness 1
}
smoothUnion {
    blend 0.12
    resolution 40
    color 0.4 0.63 0.33
    roughness 0.95
    ball 0 1.3 0 radius 0.5
    ball 0.34 1.1 0.12 radius 0.3
    ball -0.33 1.13 0.1 radius 0.31
    ball 0.02 1.1 -0.3 radius 0.33
    ball 0.05 1.68 0 radius 0.3
}
for n in 1 to 9 {
    define turn n * 2.4
    define out 0.53 - 0.03 * abs(n - 4)
    sphere {
        position out * cos(turn) 1.02 + 0.07 * n out * sin(turn)
        size 0.1
        material rose
    }
}

// ── Flowers round the edge
for n in 1 to 26 {
    group {
        rotate 0 n / 13
        group {
            position 0 0 2.28 + 0.07 * sin(n * 5)
            cylinder {
                position 0 0.05 0
                size 0.016 0.16 0.016
                detail 8
                color 0.3 0.5 0.25
            }
            for p in 1 to 5 {
                sphere {
                    position 0.038 * cos(p * pi * 0.4) 0.14 0.038 * sin(p * pi * 0.4)
                    size 0.05 0.03 0.05
                    detail 12
                    color (0.85 + 0.15 * cos(n * 2.1)) (0.75 + 0.2 * cos(n * 4.2)) 0.92
                }
            }
            sphere {
                position 0 0.15 0
                size 0.04
                detail 12
                color 0.98 0.8 0.25
            }
        }
    }
}`,
    },
  },
  {
    name: "Dance",
    args: {
      title: "Three Brass Cats Tap-Dance",
      script: `// Three clockwork cats in brass tap-dance to a jazz tune of eight bars. Each
// is one rig with a dance: its moves are counted in the jingle's beats, so a
// foot comes down as the bass plays, round after round, and one move blends
// into the next. Their ears, whiskers, tails, hats and bow ties are this
// script's own, each attached to a bone. Press the sound button to hear it
define brass material {
    color 0.9 0.62 0.2
    metallicity 0.45
    roughness 0.28
}
define bronze material {
    color 0.45 0.25 0.1
    metallicity 0.4
    roughness 0.32
}
define ink 0.08 0.07 0.09
define rose 0.82 0.12 0.2

background 0.02 0.015 0.03
camera {
    position 0 1.75 7.6
    orientation 0 0 0.03
    fov 0.17
}

// ── The music, written above the dancers so that they dance to its beat: a
// swinging tune in C, a walking bass, chords on the beat and the "and" of
// two, and a click on the off-beats like a tap's
jingle {
    tempo 144
    reverb "room"
    vibraphone "G4:0.67 A4:0.33 C5:0.67 E5:0.33 G5 E5 | C#5:0.67 E5:0.33 G5:0.67 A5:0.33 G5:2 | F5:0.67 E5:0.33 D5:0.67 C5:0.33 A4 F4 | G4:0.67 B4:0.33 D5:0.67 F5:0.33 E5 D5 | E5:0.67 G5:0.33 A5:0.67 G5:0.33 E5 C5 | C#5:0.67 E5:0.33 A5:0.67 G5:0.33 E5 - | F5:0.67 A5:0.33 F5:0.67 D5:0.33 B4:0.67 D5:0.33 G5 | G5:0.67 E5:0.33 C6:1.5 -:1.5" 0.75
    marimba "C3 E3 G3 A3 | A2 C#3 E3 G3 | D3 F3 A3 C4 | G2 B2 D3 F3 | C3 E3 G3 E3 | A2 C#3 E3 C#3 | D3 A2 G2 B2 | C3 G2 C3:2" 0.8
    electricpiano "E4+G4+A4:1.5 E4+G4+A4:0.5 -:2 | C#4+E4+G4:1.5 C#4+E4+G4:0.5 -:2 | F4+A4+C5:1.5 F4+A4+C5:0.5 -:2 | F4+G4+B4:1.5 F4+G4+B4:0.5 -:2 | E4+G4+A4:1.5 E4+G4+A4:0.5 -:2 | C#4+E4+G4:1.5 C#4+E4+G4:0.5 -:2 | F4+A4+C5:1.5 F4+G4+B4:0.5 -:2 | E4+G4+A4:1.5 E4+G4+C5:0.5 -:2" 0.35
    xylophone "-:1.67 C7:0.33 -:1.67 C7:0.33 | -:1.67 C7:0.33 -:1.67 C7:0.33 | -:1.67 C7:0.33 -:1.67 C7:0.33 | -:1.67 C7:0.33 -:1.67 C7:0.33 | -:1.67 C7:0.33 -:1.67 C7:0.33 | -:1.67 C7:0.33 -:1.67 C7:0.33 | -:1.67 C7:0.33 -:1.67 C7:0.33 | -:1.67 C7:0.33 -:2" 0.25
}

// ── What makes a robot a cat: ears and whiskers on its head, and a tail
define ears {
    option inner rose
    for z in -1 to 1 step 2 {
        cone {
            position 0.02 0.33 z * 0.14
            orientation z * -0.07 0 0
            size 0.12 0.2 0.1
            material brass
        }
        cone {
            position 0.05 0.32 z * 0.14
            orientation z * -0.07 0 0
            size 0.06 0.13 0.06
            color inner
            roughness 0.6
        }
        for w in -1 to 1 {
            cylinder {
                position 0.16 0.12 + w * 0.025 z * 0.2
                orientation w * -0.06 * z 0 0.5
                size 0.006 0.16 0.006
                color 0.95 0.93 0.85
            }
        }
    }
}
define tail {
    tube {
        material bronze
        point -0.1 0.05 0 radius 0.028
        point -0.28 0.1 0 radius 0.024
        point -0.36 0.32 0 radius 0.02
        point -0.28 0.5 0 radius 0.018
    }
    sphere {
        position -0.26 0.52 0
        size 0.06
        material brass
    }
}
define bowtie {
    option tint rose
    for z in -1 to 1 step 2 {
        cone {
            position 0.1 0.02 z * 0.05
            orientation 0.5 * z 0 0
            size 0.07 0.09 0.07
            color tint
        }
    }
}

// ── Left: a straw boater and a blue bow tie; heel-digs, a sidestep there
// and back, a kick and a spin
rig robot {
    position -1.85 0 0.1
    orientation 0 0.5 0
    height 1.5
    material brass
    accent 0.16 0.3 0.6
    dance {
        heel bars 2 with nod
        sidestep beats 4 left with wave left
        sidestep beats 4 right with clap
        tap bars 1
        kick bars 1
        spin bars 1 left
        hold bars 1 with jazz
    }
    attach "head" {
        ears { inner 0.98 0.75 0.5 }
        group {
            position -0.04 0 0
            orientation 0.03 0 0.05
            cylinder {
                position 0 0.31 0
                size 0.4 0.02 0.4
                color 0.95 0.85 0.55
                roughness 0.8
            }
            cylinder {
                position 0 0.36 0
                size 0.22 0.09 0.22
                color 0.95 0.85 0.55
                roughness 0.8
            }
            cylinder {
                position 0 0.335 0
                size 0.225 0.03 0.225
                color 0.16 0.3 0.6
            }
        }
    }
    attach "hips" { tail }
    attach "neck" { bowtie { tint 0.16 0.3 0.6 } }
}

// ── In the middle the lead, in a top hat: taps, two spins and a kick
rig robot {
    position 0 0 -0.2
    orientation 0 0.5 0
    height 1.6
    material brass
    accent 0.55 0.1 0.14
    dance {
        tap bars 2
        spin bars 1 left
        kick bars 1
        heel beats 4 with wave right
        tap beats 4 with jazz
        spin bars 1 right
        hold bars 1 with jazz
    }
    attach "head" {
        ears
        group {
            position -0.03 0 0
            orientation 0 0 0.04
            cylinder {
                position 0 0.31 0
                size 0.32 0.02 0.36
                color ink
                roughness 0.4
            }
            cylinder {
                position 0 0.43 0
                size 0.19 0.24 0.19
                color ink
                roughness 0.4
            }
            cylinder {
                position 0 0.35 0
                size 0.195 0.04 0.195
                color rose
            }
        }
    }
    attach "hips" { tail }
    attach "neck" { bowtie }
}

// ── Right: the kitten, with a bow and a bell; it marches, claps, waves,
// taps and points
rig robot {
    position 1.85 0 0.1
    orientation 0 0.5 0
    height 1.25
    head 1.25
    legs 0.9
    material brass
    accent 0.2 0.5 0.35
    dance {
        step bars 1 with clap
        step bars 1 with wave left
        sidestep beats 4 right with jazz
        sidestep beats 4 left
        tap bars 2 with nod
        spin bars 1 right
        hold bars 1 with point right
    }
    attach "head" {
        ears { inner 0.98 0.6 0.7 }
        for z in -1 to 1 step 2 {
            cone {
                position 0.03 0.3 0.14 + z * 0.045
                orientation 0.5 * z 0 0
                size 0.05 0.07 0.05
                color rose
            }
        }
    }
    attach "hips" { tail }
    attach "neck" {
        torus {
            position 0 0.03 0
            size 0.2 0.03 0.2
            color 0.2 0.5 0.35
        }
        sphere {
            position 0.1 -0.01 0
            size 0.06
            material brass
        }
    }
}

// ── The stage: boards, a brass edge, the curtain and its wings, footlights
cube {
    position 0 -0.1 0
    size 8.6 0.2 3.6
    material wood
    color 0.55 0.33 0.18
    grain x scale 0.6
}
for n in -4 to 4 {
    cube {
        position 0 0.001 n * 0.4
        size 8.6 0.002 0.012
        color 0.28 0.16 0.08
    }
}
cube {
    position 0 -0.08 1.86
    size 8.6 0.16 0.12
    color 0.78 0.58 0.22
    metallicity 0.3
    roughness 0.4
}
for n in -22 to 22 {
    cylinder {
        position n * 0.28 2.2 -1.7 + 0.06 * cos(n * 1.7)
        size 0.34 4.6 0.24
        color 0.3 0.03 0.07
        roughness 0.85
    }
}
for side in -1 to 1 step 2 {
    cube {
        position side * 5 2.2 0
        size 1.4 4.6 4
        color 0.12 0.02 0.04
        roughness 0.9
    }
}
cube {
    position 0 -0.9 2.6
    size 12 1.6 1.4
    color 0.012 0.01 0.014
    roughness 1
}
cube {
    position 0 4.25 -1.3
    size 8.8 0.5 0.3
    color 0.5 0.06 0.1
    roughness 0.8
}
cube {
    position 0 4 -1.13
    size 8.8 0.06 0.04
    color 0.9 0.7 0.3
    metallicity 0.3
}
for n in -6 to 6 {
    sphere {
        position n * 0.66 0.02 1.72
        size 0.12 0.08 0.12
        color 1 0.92 0.7
        glow 1 0.85 0.55
    }
}

// ── A dim fill, a warm light from behind for their outlines, and a spotlight
// on each dancer
light { color 0.24 0.2 0.28 }
light {
    color 1 0.9 0.75 1.1
    orientation 0 1 0.22
}
light {
    color 1 0.95 0.85 1.3
    position -1.85 5.5 4
    orientation 0 0 0.27
    spread 0.12
    penumbra 0.6
}
light {
    color 1 0.95 0.85 1.4
    position 0 5.5 4
    orientation 0 0 0.27
    spread 0.12
    penumbra 0.6
}
light {
    color 1 0.95 0.85 1.3
    position 1.85 5.5 4
    orientation 0 0 0.27
    spread 0.12
    penumbra 0.6
}`,
    },
  },
  {
    name: "Sway",
    args: {
      title: "A Twirl in a Ponytail and a Flared Skirt",
      script: `// A dancer with a ponytail and a flared skirt dances to a tune of eight bars.
// She is one rig with a dance. Her ponytail is a line of bones hung on her
// head by an attach, and her skirt twelve lines of bones round her hips under
// one skinned mesh. Each line is a sway: swung by how she moves, pulled down
// by gravity and kept out of her head, her back and her legs. Watch the skirt
// flare as she spins and the ponytail swing after her. Press the sound
// button to hear it
define tempo 120
define rose 0.9 0.3 0.45
define blush 1 0.86 0.88
define plum 0.22 0.1 0.25
define gold 1 0.78 0.3
define hair 0.25 0.14 0.09

background 0.04 0.03 0.07
camera {
    position -1.9 1.25 3.1
    orientation 0 0.17 0.035
    fov 0.17
}

// ── The music, above the dancer so that she dances to its beat: a bright
// tune in C over a bass on the beat, chords, and a sparkle for the spins
jingle {
    tempo tempo
    reverb "hall"
    glockenspiel "E5 G5 A5 G5 | E5:1.5 D5:0.5 C5 D5 | E5 G5 A5 C6 | B5:2 G5:2 | A5 F5 A5 C6 | B5 G5 E5 G5 | F5 A5 G5 B5 | C6:3 -" 0.7
    marimba "C3 G3 C3 G3 | A2 E3 A2 E3 | F2 C3 F2 C3 | G2 D3 G2 D3 | D3 A3 D3 A3 | E3 B3 E3 B3 | F2 C3 G2 D3 | C3 G2 C3:2" 0.8
    electricpiano "C4+E4+G4:2 C4+E4+G4:2 | A3+C4+E4:2 A3+C4+E4:2 | F3+A3+C4:2 F3+A3+C4:2 | G3+B3+D4:2 G3+B3+D4:2 | D4+F4+A4:2 D4+F4+A4:2 | E4+G4+B4:2 E4+G4+B4:2 | F3+A3+C4:2 G3+B3+D4:2 | C4+E4+G4:4" 0.3
    musicbox "-:4 | -:4 | -:4 | G6:0.5 E6:0.5 C6:0.5 G5:0.5 -:2 | -:4 | -:4 | -:4 | C7:0.5 G6:0.5 E6:0.5 C6:0.5 -:2" 0.4
}

// One lock of the ponytail, about the middle of its bone
define lock {
    option along 0 -0.08 0
    option wide 0.09
    sphere {
        position along / 2
        size wide wide * 1.1 wide
        color hair
        roughness 0.5
    }
    sphere {
        size 0.03
        color gold
        metallicity 0.6
        roughness 0.3
    }
}

rig humanoid {
    orientation 0 0.5 0
    height 1.6
    color blush
    accent plum
    dance {
        step bars 1 with clap
        sidestep beats 4 left with wave right
        sidestep beats 4 right with wave left
        spin bars 1 left turns 2 with jazz
        kick beats 4 with point right
        heel beats 4 right with nod
        spin bars 1 right turns 2
        hold bars 1 with wave both
    }

    // The ponytail: six bones from high on the back of her head, a lock of
    // hair on each, and a gold tie at each joint
    attach "head" {
        bone "pony 1" {
            position -0.1 0.25 0
            lock {
                along -0.07 0 0
                wide 0.08
            }
            bone "pony 2" {
                position -0.07 0 0
                lock {
                    along -0.04 -0.07 0
                    wide 0.095
                }
                bone "pony 3" {
                    position -0.04 -0.07 0
                    lock {
                        along -0.015 -0.08 0
                        wide 0.1
                    }
                    bone "pony 4" {
                        position -0.015 -0.08 0
                        lock { wide 0.095 }
                        bone "pony 5" {
                            position 0 -0.08 0
                            lock { wide 0.085 }
                            bone "pony 6" {
                                position 0 -0.08 0
                                cone {
                                    position 0 -0.04 0
                                    orientation 0 0 1
                                    size 0.07 0.09 0.07
                                    color hair
                                    roughness 0.5
                                }
                                bone "pony tip" { position 0 -0.09 0 }
                            }
                        }
                    }
                }
            }
        }
    }
    sway "pony 1" {
        stiffness 30
        damping 2.5
        radius 0.04
        collide "head" radius 0.11 position -0.025 0.165 0
        collide "neck" radius 0.055 to "head"
        collide "chest" radius 0.11 position -0.02 0.07 -0.07 to -0.02 0.07 0.07
        collide "spine" radius 0.11 to "chest"
    }

    // The skirt: twelve lines of three bones from her waist, hung on her
    // hips, each a sway kept out of her legs, under one skinned mesh
    attach "hips" {
        for i in 1 to 12 {
            define a 2 * pi * (i - 0.5) / 12
            bone "skirt " i {
                position 0.125 * cos(a) 0.08 0.125 * sin(a)
                bone "skirt " i " 2" {
                    position 0.06 * cos(a) -0.11 0.06 * sin(a)
                    bone "skirt " i " 3" {
                        position 0.065 * cos(a) -0.11 0.065 * sin(a)
                        bone "skirt " i " hem" {
                            position 0.07 * cos(a) -0.11 0.07 * sin(a)
                        }
                    }
                }
            }
        }
    }
    for i in 1 to 12 {
        sway "skirt " i {
            stiffness 60
            damping 4
            radius 0.025
            limit 0.6
            collide "thigh left" radius 0.075 position 0 -0.12 0 to "shin left"
            collide "thigh right" radius 0.075 position 0 -0.12 0 to "shin right"
            collide "hips" radius 0.12
        }
    }
    // (Her hips rest at 0.796 at this height, and the skirt is built where
    // its bones rest: from the waist at 0.876 to the hem at 0.546.)
    skinned {
        bones "hips"
        for i in 1 to 12 {
            bones ("skirt " i) ("skirt " i " 2") ("skirt " i " 3") ("skirt " i " hem")
        }
        blend 0.25
        lathe {
            detail 48
            color rose
            roughness 0.45
            path {
                for k in 0 to 10 {
                    point 0.13 + 0.0195 * k 0.876 - 0.033 * k
                }
                for k in 10 to 0 step -1 {
                    point 0.121 + 0.0195 * k 0.87 - 0.033 * k
                }
            }
        }
        lathe {
            detail 48
            color gold
            metallicity 0.6
            roughness 0.3
            path {
                point 0.316 0.56
                point 0.326 0.556
                point 0.328 0.54
                point 0.319 0.536
                point 0.311 0.55
            }
        }
    }
}

// ── The stage: a round floor with a gold rim, and a curtain behind
cylinder {
    position 0 -0.06 0
    size 3.2 0.12 3.2
    material wood
    color 0.45 0.27 0.16
}
cylinder {
    position 0 -0.065 0
    size 3.3 0.11 3.3
    color gold
    metallicity 0.6
    roughness 0.3
}
for n in -24 to 24 {
    cylinder {
        position n * 0.25 2 -1.9 + 0.05 * cos(n * 1.7)
        size 0.3 4.4 0.2
        color 0.32 0.05 0.16
        roughness 0.85
    }
}

// ── A dim fill, a warm light from behind for her outline, and a spotlight
light { color 0.25 0.2 0.3 }
light {
    color 1 0.85 0.9 1
    orientation 0 1 0.22
}
light {
    color 1 0.95 0.88 1.5
    position 0 5.5 4
    orientation 0 0 0.3
    spread 0.1
    penumbra 0.5
}`,
    },
  },
  {
    name: "Stage",
    args: {
      title: "A Duet in Four Shots",
      script: `// Two dancers on a round stage, filmed in four shots: a wide view that flies
// in on a curve, a close-up of the lead as she spins, a low shot that pans
// from her partner back to her, and a crane that comes down to the opening
// view, so it goes round without a seam. The camera and the lights have key
// lines in the jingle's bars: the camera's target follows a dancer by name,
// the follow-spots change colour, and a third light sweeps the curtain. Turn
// the view to take the camera; Reset gives it back. Press the sound button
// to hear the tune
define violet 0.55 0.3 1
define rose 1 0.35 0.65
define sky 0.35 0.8 1
define amber 1 0.8 0.45

background 0.02 0.02 0.05

// ── The tune: eight bars at 128, a vibraphone over a marimba bass and
// electric piano chords, and a glockenspiel run as each spin ends
jingle {
    tempo 128
    reverb "hall"
    vibraphone "A4 C5 E5 A5 | G5:1.5 E5:0.5 D5 C5 | F4 A4 C5 F5 | E5:2 B4:2 | A4 C5 E5 G5 | F5:1.5 D5:0.5 E5 C5 | D5 F5 E5 B4 | A4:3 -" 0.7
    marimba "A2 E3 A2 E3 | C3 G3 C3 G3 | F2 C3 F2 C3 | E2 B2 E2 G#2 | A2 E3 A2 E3 | D3 A3 D3 A3 | G2 D3 E2 B2 | A2 E3 A2:2" 0.8
    electricpiano "A3+C4+E4:2 A3+C4+E4:2 | C4+E4+G4:2 C4+E4+G4:2 | F3+A3+C4:2 F3+A3+C4:2 | E3+G#3+B3:4 | A3+C4+E4:2 A3+C4+E4:2 | D4+F4+A4:2 D4+F4+A4:2 | G3+B3+D4:2 E3+G#3+B3:2 | A3+C4+E4:4" 0.3
    glockenspiel "-:4 | -:4 | -:4 | -:2 E6:0.5 B5:0.5 G#5:0.5 E5:0.5 | -:4 | -:4 | -:4 | -:2 A6:0.5 E6:0.5 C6:0.5 A5:0.5" 0.4
}

// ── The camera: four shots, cut on the bar lines. Each key says where it
// stands and what it looks at; ease curve flies through the keys of a shot
camera {
    fov 0.2
    ease curve
    key 0 position 0 2.2 9 target 0 1 0
    key bar 1.5 position 3.4 1.7 6.2 target "lead"
    key bar 3 position 1.2 1.5 3.4 target "lead"
    // The lead spins in the fourth bar: close on her head, going round her
    key bar 3 cut position -2.4 1.9 2.1 target "lead/head" fov 0.1
    key bar 4 position -0.2 1.8 2.9 target "lead/head"
    // Low, from the front: her partner spins, and the camera pans to her
    key bar 4 cut position 2.8 0.45 3.4 target "partner" fov 0.16
    key bar 6 position -2.6 0.5 3.4 target "lead"
    // A crane from above, down to where it began
    key bar 6 cut position 0 5.6 4.2 target 0 0.6 0 fov 0.24
    key bar 8 position 0 2.2 9 target 0 1 0 fov 0.2
}

// ── The lead, in rose, and her partner, a chibi in sky blue. Each has a
// name, which the camera and the lights follow
rig humanoid {
    name "lead"
    position -0.85 0 0
    orientation 0 0.5 0
    height 1.6
    color 0.98 0.86 0.84
    accent rose
    dance {
        step bars 1 with clap
        sidestep beats 4 left with wave right
        sidestep beats 4 right with wave left
        spin bars 1 left turns 2 with jazz
        kick beats 4 with point right
        heel beats 4 right with nod
        spin bars 1 right
        hold bars 1 with wave both
    }
    attach "head" {
        sphere {
            position -0.07 0.2 0
            size 0.13
            color 0.2 0.1 0.08
        }
    }
}
rig chibi {
    name "partner"
    position 0.95 0 0.25
    orientation 0 0.5 0
    height 1.1
    color 0.98 0.88 0.8
    accent sky
    dance {
        tap bars 1 with clap
        step bars 1 with wave both
        sidestep beats 4 right with jazz
        sidestep beats 4 left
        spin bars 1 right
        heel beats 4 right with nod
        kick bars 1 with point left
        hold bars 1 with jazz
    }
    attach "head" {
        for z in -1 to 1 step 2 {
            cone {
                position 0 0.3 z * 0.09
                orientation z * 0.25 0 0
                size 0.09 0.12 0.09
                color amber
            }
        }
    }
}

// ── The stage: a round floor with a gold rim, a curtain, and stars
cylinder {
    position 0 -0.06 0
    size 5 0.12 5
    material wood
    color 0.32 0.2 0.14
}
cylinder {
    position 0 -0.065 0
    size 5.1 0.11 5.1
    color amber
    metallicity 0.6
    roughness 0.3
}
cube {
    position 0 -0.13 2
    size 26 0.02 16
    color 0.03 0.025 0.05
    roughness 0.9
}
for n in -32 to 32 {
    cylinder {
        position n * 0.3 3 -2.6 + 0.06 * cos(n * 1.7)
        size 0.36 6.4 0.24
        color 0.16 0.05 0.22
        roughness 0.85
    }
}
seed 7
for n in 1 to 48 {
    sphere {
        position rnd * 16 - 8 3 + rnd * 3 -2.4
        size 0.03 + rnd * 0.03
        color 1 0.95 0.8
        glow 1 0.9 0.7
    }
}
for n in -5 to 5 {
    sphere {
        position n * 0.42 0.02 2.45 - abs(n) * 0.06
        size 0.1 0.07 0.1
        color 1 0.92 0.7
        glow 1 0.85 0.55
    }
}

// ── A dim wash, a cool light from behind for their outlines, a follow-spot
// on each dancer that changes colour on the bar, and one that sweeps the
// curtain from side to side
light { color 0.14 0.1 0.2 }
light {
    color 0.6 0.7 1 0.9
    orientation 0 1 0.22
}
light {
    position -3 6 5
    target "lead"
    spread 0.1
    penumbra 0.5
    color rose 1.8
    key bar 3 color rose 1.8
    key bar 3.5 color 1 1 1 2.6
    key bar 4 color amber 1.8
    key bar 7 color amber 1.8
    key bar 8 color rose 1.8
}
light {
    position 3 6 5
    target "partner"
    spread 0.08
    penumbra 0.5
    color sky 1.6
    key bar 4 color sky 1.6
    key bar 4.5 color 1 1 1 2.4
    key bar 5 color violet 1.8
    key bar 7 color violet 1.8
    key bar 8 color sky 1.6
}
light {
    position 0 7 0.5
    spread 0.14
    penumbra 0.7
    color violet 1.4
    ease smooth
    key 0 target -4.5 2.5 -2.5
    key bar 2 target 4.5 2.5 -2.5
    key bar 4 target -4.5 2.5 -2.5
    key bar 6 target 4.5 2.5 -2.5
    key bar 8 target -4.5 2.5 -2.5
}`,
    },
  },
  {
    name: "Formation",
    args: {
      title: "Three Dancers Trade Places",
      script: `// Three dancers trade places on a round stage: from a line at the front into
// a triangle, round it three times, back to the line for the finale, where
// confetti falls and stars burst. The formation says where each stands at a
// bar, and each steps there on the beat, its feet held where they come down.
// The camera goes with the middle of the three (a follow, and a target of
// three names), closes in on one as they spin, and comes back to where it
// began, so it goes round without a seam. Turn the view to take the camera;
// Reset gives it back. Press the sound button to hear the tune
define coral 1 0.45 0.4
define mint 0.35 0.9 0.7
define indigo 0.45 0.45 1
define gold 1 0.8 0.35

background 0.03 0.02 0.06

// ── The tune: eight bars at 128, a bright vibraphone tune over marimba and
// electric piano, with a glockenspiel sparkle where the stars burst
jingle {
    tempo 128
    reverb "hall"
    vibraphone "C5 E5 G5 E5 | D5:1.5 F5:0.5 A5 F5 | E5 G5 C6 G5 | F5:2 D5:2 | E5 G5 B5 G5 | A5:1.5 F5:0.5 D5 B4 | C5 E5 G5 C6 | C6:3 -" 0.7
    marimba "C3 G3 C3 G3 | D3 A3 D3 A3 | E3 B3 C3 G3 | F2 C3 G2 D3 | C3 G3 E3 G3 | F2 C3 G2 D3 | C3 G3 E3 G3 | C3 G2 C3:2" 0.8
    electricpiano "C4+E4+G4:4 | D4+F4+A4:4 | C4+E4+G4:4 | F3+A3+C4:2 G3+B3+D4:2 | C4+E4+G4:4 | F3+A3+C4:2 G3+B3+D4:2 | C4+E4+G4:4 | C4+E4+G4+C5:4" 0.3
    glockenspiel "-:4 | -:4 | -:4 | -:4 | C7:0.5 G6:0.5 E6:0.5 C6:0.5 -:2 | -:4 | -:4 | E6:0.5 G6:0.5 C7:0.5 E7:0.5 -:2" 0.4
}

// ── Where each stands. A line at the front; a triangle (front left, front
// right, back); round it three times; and back to the line
define lineA -2 0 0.7
define lineB 0 0 1
define lineC 2 0 0.7
define left -0.95 0 0.6
define right 0.95 0 0.6
define back 0 0 -0.9
formation {
    face path
    at bar 0 "coral" lineA
    at bar 1 "coral" lineA
    at bar 2 "coral" left
    at bar 3 "coral" back
    at bar 4 "coral" right
    at bar 5 "coral" right
    at bar 6 "coral" left
    at bar 7 "coral" lineA
    at bar 8 "coral" lineA
    at bar 0 "mint" lineB
    at bar 1 "mint" lineB
    at bar 2 "mint" back
    at bar 3 "mint" right
    at bar 4 "mint" left
    at bar 5 "mint" left
    at bar 6 "mint" back
    at bar 7 "mint" lineB
    at bar 8 "mint" lineB
    at bar 0 "indigo" lineC
    at bar 1 "indigo" lineC
    at bar 2 "indigo" right
    at bar 3 "indigo" left
    at bar 4 "indigo" back
    at bar 5 "indigo" back
    at bar 6 "indigo" right
    at bar 7 "indigo" lineC
    at bar 8 "indigo" lineC
}

// ── The dancers, each with a name the formation, the camera and the lights
// know them by. They step as they travel, spin together in the fifth bar,
// and finish with their arms up
rig humanoid {
    name "coral"
    orientation 0 0.5 0
    height 1.6
    color 0.98 0.86 0.84
    accent coral
    dance {
        step bars 1 with clap
        step bars 1 with wave right
        step bars 1 with jazz
        step bars 1 with point right
        spin bars 1 left turns 2
        step bars 1 with clap
        step bars 1 with wave both
        hold bars 1 with jazz
    }
    attach "head" {
        sphere {
            position -0.06 0.2 0
            size 0.13
            color 0.25 0.12 0.08
        }
    }
}
rig chibi {
    name "mint"
    orientation 0 0.5 0
    height 1.25
    legs 1.6
    color 0.98 0.88 0.8
    accent mint
    dance {
        tap bars 1 with clap
        step bars 1 with wave both
        step bars 1 with jazz
        step bars 1 with clap
        spin bars 1 right turns 2
        step bars 1 with point left
        step bars 1 with jazz
        hold bars 1 with wave both
    }
    attach "head" {
        for z in -1 to 1 step 2 {
            sphere {
                position -0.02 0.22 z * 0.16
                size 0.1
                color gold
            }
        }
    }
}
rig robot {
    name "indigo"
    orientation 0 0.5 0
    height 1.5
    color indigo
    accent gold
    dance {
        heel bars 1 with nod
        step bars 1 with wave left
        step bars 1 with clap
        step bars 1 with jazz
        spin bars 1 left
        step bars 1 with wave right
        step bars 1 with clap
        hold bars 1 with jazz
    }
}

// ── The camera: with the middle of the three, from the front; round to the
// right as they circle; close on the chibi's spin; up high as they go back;
// and down to the opening view for the finale
camera {
    fov 0.2
    ease smooth
    key 0 follow "coral" "mint" "indigo" position 0 1.9 8 target "coral" "mint" "indigo"
    key bar 2 position 0 2.3 7.4
    key bar 2 cut position 3 3.4 6.4
    key bar 4 position -3 3.4 6.4
    key bar 4 cut follow "mint" position 1.2 1.3 4 target "mint/head" fov 0.15
    key bar 5 position -1.2 1.3 4
    key bar 5 cut follow "coral" "mint" "indigo" position 0 7.6 2 target "coral" "mint" "indigo" fov 0.26
    key bar 7 position 0 2.4 7.2 fov 0.21
    key bar 8 position 0 1.9 8 fov 0.2
}

// ── The finale: confetti from above the stage and stars over the three as
// they spin and as they finish; the same fall every time it plays
particles confetti {
    seed 11
    count 360
    burst bar 6.5
    position 0 5 0.4
    area 6 0.6 3.4
    velocity 0 0.3 0
    drag 3
    life 4.2
}
particles stars {
    seed 3
    count 70
    burst bar 4
    burst bar 7
    position 0 1.6 0.2
    area 2.6 0.4 1.8
    speed 2.6
    gravity 1
    life 1.8
}

// ── The stage: a round floor with a gold rim, a dark curtain, and lamps
cylinder {
    position 0 -0.06 0
    size 6 0.12 6
    material wood
    color 0.3 0.18 0.14
}
cylinder {
    position 0 -0.065 0
    size 6.12 0.11 6.12
    color gold
    metallicity 0.6
    roughness 0.3
}
cube {
    position 0 -0.13 2
    size 26 0.02 16
    color 0.03 0.025 0.05
    roughness 0.9
}
for n in -30 to 30 {
    cylinder {
        position n * 0.3 3 -3.1 + 0.06 * cos(n * 1.3)
        size 0.36 6.4 0.24
        color 0.1 0.05 0.2
        roughness 0.85
    }
}
for n in -6 to 6 {
    sphere {
        position n * 0.45 0.02 2.95 - abs(n) * 0.05
        size 0.1 0.07 0.1
        color 1 0.92 0.7
        glow 1 0.85 0.55
    }
}

// ── A dim wash, a rim light from behind, a follow-spot on each dancer that
// warms to white on the finale, and two beams that sweep the curtain
light { color 0.15 0.12 0.22 }
light {
    color 0.6 0.7 1 0.8
    orientation 0 1 0.22
}
light {
    position -3.5 6 5
    target "coral"
    spread 0.09
    penumbra 0.5
    color coral 1.8
    key bar 7 color coral 1.8
    key bar 7.25 color 1 1 1 2.6
    key bar 8 color coral 1.8
}
light {
    position 0 6.5 5.5
    target "mint"
    spread 0.07
    penumbra 0.5
    color mint 1.7
    key bar 7 color mint 1.7
    key bar 7.25 color 1 1 1 2.6
    key bar 8 color mint 1.7
}
light {
    position 3.5 6 5
    target "indigo"
    spread 0.09
    penumbra 0.5
    color indigo 1.9
    key bar 7 color indigo 1.9
    key bar 7.25 color 1 1 1 2.6
    key bar 8 color indigo 1.9
}
light {
    position -2 7 1
    spread 0.12
    penumbra 0.7
    color gold 1.2
    ease smooth
    key 0 target -4.5 2.5 -3
    key bar 2 target 4.5 2.5 -3
    key bar 4 target -4.5 2.5 -3
    key bar 6 target 4.5 2.5 -3
    key bar 8 target -4.5 2.5 -3
}
light {
    position 2 7 1
    spread 0.12
    penumbra 0.7
    color 0.7 0.4 1 1.2
    ease smooth
    key 0 target 4.5 2.5 -3
    key bar 2 target -4.5 2.5 -3
    key bar 4 target 4.5 2.5 -3
    key bar 6 target -4.5 2.5 -3
    key bar 8 target 4.5 2.5 -3
}`,
    },
  },
  {
    name: "Anime portrait",
    args: {
      title: "A Character Portrait",
      script: `// A character shaped by \`animeHead\`, with no picture: a longer chin, a
// side profile of her own (pairs of height from the chin and how far forward
// the face is there), larger eyes set a little wider, small pointed ears, and
// the \`long\` hairstyle. Her teeth show on a smile or a grin and nowhere else,
// from whatever side you look. With a host's pictures the block also says
//   front "front.png" crop 0.1 0 0.9 1 eyes 0.38 0.42 0.62 0.42 mouth 0.5 0.7
//   side "side.png" facing right eyes 0.8 0.42 mouth 0.9 0.7
// and the head is drawn from them (the face's own features are then not
// drawn twice; blinks and expressions still play over the picture)
background 0.78 0.84 0.92

rig anime {
    name "portrait"
    orientation 0 0.5 0
    hair 0.35 0.22 0.15
    eyes 0.2 0.45 0.35
    color 0.9 0.9 0.95
    accent 0.8 0.55 0.2
    animeHead {
        width 1.05
        chin 0.35
        profile 0 0.18 0.2 0.2 0.45 0.3 0.75 0.28 1 0.02
        eyes x 0.17 y 0.44 size 1.15 tilt 0.03
        nose size 0.8
        mouth y 0.17 width 0.9
        ears size 1 point 0.5
        hair long
        teeth smile grin
    }
    face {
        blink every 3
        key 0 expression calm
        key 1.5 expression smile wink left
        key 3 expression grin mouth a
        key 4.5 expression calm mouth rest
    }
}

camera {
    position 0.5 1.5 1.6
    target 0 1.4 0
}`,
    },
  },
  {
    name: "Anime wardrobe",
    args: {
      title: "A Casual Outfit and Long Hair",
      script: `// The same \`rig anime\` in two outfits and two hair lengths. \`outfit\` is
// "concert" (the default dress) or "casual" (a plain top, bare arms and
// hands); \`hairLength\` is a factor of its own, 0.4 to 2.5. Her proportions
// (\`legs\`, \`body\`, \`neck\`, \`arms\`, \`width\`, \`head\`) are factors too, at the
// same \`height\`. The outfit and the hair change what is drawn and nothing
// under it: the skirt and the tails swing the same in both, on the same bones
background 0.8 0.86 0.94

rig anime {
    name "concert"
    position -0.45 0 0
    orientation 0 0.4 0
    hair 0.86 0.5 0.72
    dance { step bars 2 }
}

rig anime {
    name "casual"
    position 0.45 0 0
    orientation 0 -0.4 0
    outfit "casual"
    hairLength 1.5
    legs 1.1
    hair 0.35 0.22 0.15
    color 0.3 0.55 0.8
    accent 0.9 0.8 0.5
    dance { step bars 2 }
}

camera {
    position 0 1.2 3.4
    target 0 0.85 0
}`,
    },
  },
  {
    name: "Anime",
    args: {
      title: "An Idol's Encore",
      script: `// A cel-shaded idol in a navy concert dress sings and dances eight bars on a
// lit stage. \`rig anime\` draws her: a slender figure with a face drawn on a
// real head, clumped bangs, twin tails and a pleated skirt that swing, ink
// outlines and two-tone shading. Her \`face\` keys say when she smiles, winks,
// opens her mouth on a vowel and makes a peace sign; she blinks by herself.
// The camera cuts to her face for the wink. Press the sound button to hear
// the tune
define lilac 0.75 0.55 1
define mint 0.4 1 0.8
define silver 0.85 0.88 0.95

background 0.02 0.02 0.06

// ── The tune: eight bars at 136, vibraphone over marimba and electric piano
jingle {
    tempo 136
    reverb "hall"
    vibraphone "A4 C5 E5 G5 | F5:1.5 E5:0.5 D5 C5 | D5 F5 A5 C6 | B5:2 G5 E5 | A5 G5 E5 C5 | D5:1.5 E5:0.5 F5 A5 | G5:1.5 F5:0.5 E5 D5 | C5:3 -" 0.7
    marimba "A2 E3 A2 E3 | F2 C3 F2 C3 | D3 A3 D3 A3 | G2 D3 G2 B2 | A2 E3 A2 E3 | D3 A3 D3 A3 | G2 D3 G2 D3 | C3 G3 C3:2" 0.8
    electricpiano "A3+C4+E4:4 | F3+A3+C4:4 | D4+F4+A4:4 | G3+B3+D4:4 | A3+C4+E4:4 | D4+F4+A4:4 | G3+B3+D4:4 | C4+E4+G4+C5:4" 0.3
    glockenspiel "-:4 | -:4 | -:4 | -:2 G6:0.5 E6:0.5 D6:0.5 B5:0.5 | -:4 | -:4 | -:4 | C7:0.5 G6:0.5 E6:0.5 C6:0.5 -:2" 0.4
}

// ── The idol: her own colours, a dance on the beat, and her face
rig anime {
    name "idol"
    orientation 0 0.5 0
    hair 0.86 0.5 0.72
    eyes 0.06 0.5 0.55
    color 0.05 0.07 0.18
    accent silver
    dance {
        step bars 1 with clap
        sidestep beats 4 left with wave right
        sidestep beats 4 right with wave left
        heel beats 4 right with point right
        spin bars 1 left with jazz
        kick beats 4 with hips
        spin bars 1 right with cheer
        hold bars 1 with jazz
    }
    face {
        blink every 3
        key 0 expression smile
        key bar 1 expression happy mouth a
        key bar 1.25 mouth i
        key bar 1.5 mouth u
        key bar 1.75 mouth e
        key bar 2 mouth o
        key bar 2.5 mouth rest
        key bar 3 expression grin wink right hands peace right
        key bar 3.75 expression smile hands relaxed
        key bar 4.5 expression surprised
        key bar 5 expression happy mouth a
        key bar 5.5 mouth o
        key bar 6 mouth rest expression grin
        key bar 7 expression happy hands open
        key bar 7.75 expression smile hands relaxed
    }
}

// ── The camera: wide; close on her face for the wink; round her as she
// spins; low for the kick; up high and back to the wide view
camera {
    fov 0.2
    ease smooth
    key 0 position 0 1.45 3.2 target "idol/spine"
    key bar 2 position 1.5 1.4 2.8 target "idol/spine"
    key bar 2.75 cut position 0.15 1.5 1.85 target "idol/head" fov 0.12
    key bar 3.75 position -0.25 1.48 1.75 target "idol/head"
    key bar 3.75 cut position 2.3 1.9 2.6 target "idol/spine" fov 0.2
    key bar 5 position -2.3 1.9 2.6 target "idol/spine"
    key bar 5 cut position 1.2 0.5 2.9 target "idol" fov 0.2
    key bar 6.5 position -1.4 0.55 2.7 target "idol"
    key bar 6.5 cut position 0 3.4 3.6 target 0 0.85 0 fov 0.22
    key bar 8 position 0 1.45 3.2 target "idol/spine" fov 0.2
}

// ── Stars as she spins, and confetti for the last bars
particles stars {
    seed 9
    count 60
    burst bar 4
    burst bar 6.5
    position 0 1.4 0.2
    area 1.6 0.4 1.2
    speed 2.4
    gravity 1
    life 1.8
}
particles confetti {
    seed 5
    count 260
    burst bar 6
    position 0 4.5 0.4
    area 4 0.6 2.6
    velocity 0 0.3 0
    drag 3
    life 3
}

// ── The stage: a dark round floor with a silver rim, a curtain, footlights
cylinder {
    position 0 -0.06 0
    size 5 0.12 5
    color 0.06 0.06 0.12
    roughness 0.3
}
cylinder {
    position 0 -0.065 0
    size 5.1 0.11 5.1
    color silver
    metallicity 0.7
    roughness 0.3
}
cube {
    position 0 -0.13 2
    size 26 0.02 16
    color 0.03 0.025 0.05
    roughness 0.9
}
for n in -30 to 30 {
    cylinder {
        position n * 0.3 3 -2.6 + 0.06 * cos(n * 1.5)
        size 0.36 6.4 0.24
        color 0.06 0.08 0.2
        roughness 0.85
    }
}
for n in -5 to 5 {
    sphere {
        position n * 0.42 0.02 2.45 - abs(n) * 0.06
        size 0.1 0.07 0.1
        color 0.9 0.95 1
        glow 0.7 0.85 1
    }
}

// ── A dim wash, a rim light from behind, a follow-spot that changes colour,
// and two beams that sweep the curtain
light { color 0.2 0.17 0.26 }
light {
    color 0.6 0.7 1 0.4
    orientation 0 1 0.22
}
light {
    position 0 6 5
    target "idol"
    spread 0.1
    penumbra 0.5
    color 1 0.95 0.9 0.62
    key bar 4 color 1 0.95 0.9 0.62
    key bar 5 color 0.9 0.8 1 0.62
    key bar 6.5 color 0.8 1 0.9 0.62
    key bar 8 color 1 0.95 0.9 0.62
}
light {
    position -2 7 1
    spread 0.12
    penumbra 0.7
    color lilac 0.8
    ease smooth
    key 0 target -4.5 2.5 -2.5
    key bar 2 target 4.5 2.5 -2.5
    key bar 4 target -4.5 2.5 -2.5
    key bar 6 target 4.5 2.5 -2.5
    key bar 8 target -4.5 2.5 -2.5
}
light {
    position 2 7 1
    spread 0.12
    penumbra 0.7
    color mint 0.7
    ease smooth
    key 0 target 4.5 2.5 -2.5
    key bar 2 target -4.5 2.5 -2.5
    key bar 4 target 4.5 2.5 -2.5
    key bar 6 target -4.5 2.5 -2.5
    key bar 8 target 4.5 2.5 -2.5
}`,
    },
  },
  {
    name: "Dialogue",
    args: {
      title: "A Host Says Hello",
      script: `// A cel-shaded host greets the audience, dances a little and says goodbye,
// with captions under the model. The \`dialogue\` says what she says and when:
// her mouth moves with the words by itself (kana a shape a mora, English by
// simple rules), and the camera comes close for each line. Press the sound
// button for the tune: the lines with no \`audio\` are said by this device's
// own voice where it has one (captions only where it has none), and her
// "yahoo!" is the line's own recorded sound, a synthesised voice, which also
// times her mouth. The music goes down while she speaks
background 0.03 0.04 0.07

// ── What she says: in seconds, beats or bars of the tune
dialogue {
    speech device
    duck 0.3
    line "host" at bar 0.25 "こんにちは!"
    line "host" at bar 0.75 "Welcome to our little stage."
    line "host" at bar 3 "やっほー!" audio "${SAMPLE_LINE_AUDIO}"
    line "host" at bar 5 "Thank you, see you soon!"
}

// ── A soft tune, six bars at 120
jingle {
    tempo 120
    reverb "room"
    electricpiano "C4+E4+G4:4 | A3+C4+E4:4 | F3+A3+C4:4 | G3+B3+D4:4 | C4+E4+G4:4 | F3+A3+C4:2 G3+B3+D4:2" 0.35
    vibraphone "-:4 | -:4 | E5 G5 A5 G5 | F5:2 D5:2 | E5 C5 D5 E5 | C5:3 -" 0.5
    marimba "C3 G3 C3 G3 | A2 E3 A2 E3 | F2 C3 F2 C3 | G2 D3 G2 B2 | C3 G3 C3 G3 | F2 C3 G2 D3" 0.6
}

// ── The host: her own colours; still while she speaks, dancing between
rig anime {
    name "host"
    orientation 0 0.5 0
    hair 0.3 0.78 0.74
    eyes 0.72 0.42 0.12
    color 0.32 0.05 0.12
    accent 0.95 0.78 0.42
    dance {
        hold bars 1
        step bars 1 with clap
        sidestep beats 4 left with wave right
        hold bars 1
        spin bars 1 right with cheer
        hold bars 1
    }
    face {
        blink every 3.5
        key 0 expression smile
        key bar 1.5 expression happy
        key bar 2.75 expression grin hands peace right
        key bar 3.5 expression smile hands relaxed
        key bar 4 expression happy
        key bar 5 expression smile
    }
}

// ── The camera: close for each line, wide for the dance
camera {
    fov 0.12
    ease smooth
    key 0 position 0 1.5 1.9 target "host/head"
    key bar 1.5 cut position 0.4 1.4 3.4 target "host/spine" fov 0.2
    key bar 2.75 position -0.6 1.4 3.3 target "host/spine" fov 0.2
    key bar 2.75 cut position 0.2 1.5 1.9 target "host/head" fov 0.12
    key bar 3.75 cut position -1.6 1.6 3 target "host/spine" fov 0.2
    key bar 4.75 position 1.6 1.6 3 target "host/spine" fov 0.2
    key bar 4.75 cut position -0.15 1.5 1.9 target "host/head" fov 0.12
    key bar 6 position 0 1.5 1.9 target "host/head"
}

// ── A small round stage, a curtain and the lights
cylinder {
    position 0 -0.06 0
    size 4 0.12 4
    color 0.12 0.07 0.1
    roughness 0.4
}
cube {
    position 0 -0.13 1
    size 20 0.02 12
    color 0.03 0.03 0.05
}
for n in -20 to 20 {
    cylinder {
        position n * 0.3 3 -2 + 0.05 * cos(n * 1.7)
        size 0.34 6.4 0.22
        color 0.28 0.04 0.08
        roughness 0.85
    }
}
light { color 0.3 0.28 0.32 }
light {
    color 0.7 0.75 1 0.35
    orientation 0 1 0.3
}
light {
    position 0 6 5
    target "host"
    spread 0.1
    penumbra 0.5
    color 1 0.96 0.9 0.55
}`,
    },
  },
  {
    name: "Physics",
    args: {
      title: "Marble Run",
      script: `// An instrument that marbles play: five of them roll down three ramps and
// bounce down a stair of eight chime bars, each bar a note of its own.
// Nothing here says where a marble goes or when a bar sounds: physics works it
// out once, when the model is built, from the gravity, the boxes and where each
// marble starts. Move a bar or change the gravity, and the tune changes with it.
// A ball moves, a box stands still, and each is drawn as what its block
// builds, or as the plain ball or box it is. Press Sound to hear it

// What the bars play, from the first and longest: five notes of the scale
// that sound well together however the marbles overlap
define notes "C4" "D4" "E4" "G4" "A4" "C5" "D5" "E5"

// Soft chords under the marbles, written out: a chord every two seconds
jingle {
    tempo 120
    reverb "hall"
    electricpiano "C3+G3+E4:4 | A2+E3+C4:4 | F2+C3+A3:4 | G2+D3+G3:4 | C3+G3+E4:4 | A2+E3+C4:4 | C3+G3+C4:4" 0.3
}

define r 0.15
define depth 0.5
define length 3.4
define walnut 0.36 0.2 0.11
define maple 0.86 0.66 0.42
define brass 0.95 0.72 0.35
define ground 0.15

background 0.04 0.05 0.08
camera {
    position 4.2 4.6 10.8
    fov 0.21
}

// How high the middle of a bar is, and its colour
define height(i) { 2.2 - i * 0.15 }
define rainbow(hue) {
    (0.5 + 0.5 * cos(2 * pi * hue)) (0.5 + 0.5 * cos(2 * pi * (hue - 0.33))) (0.5 + 0.5 * cos(2 * pi * (hue - 0.67)))
}

// What only stands there: the base, and the brass posts that hold it all up
cube {
    position 2.7 (ground - 0.1) 0
    size 10.4 0.2 2.4
    material wood
    color walnut
    grain x scale 1.5
}
group {
    color brass
    metallicity 0.6
    roughness 0.3
    define post(x z top) {
        cylinder {
            position x ((ground + top) / 2) z
            size 0.07 (top - ground) 0.07
        }
    }
    for x in (-1.5 1.2) {
        post(x -0.36 4.5)
        post(x 0.36 2.55)
    }
    for i in 0 to 7 {
        post(1.85 + i * 0.5 0 height(i))
    }
}

// A board with a rail on each side, level until its call turns it
define ramp {
    box {
        name "ramp"
        size length 0.08 depth
        material wood
        color maple
        grain x scale 0.5
    }
    for side in -1 to 1 step 2 {
        box {
            name "rail"
            position 0 0.07 side * (depth / 2 + 0.03)
            size length 0.22 0.06
            color walnut
            roughness 0.6
        }
    }
}

// What stops a marble at the end of a ramp and turns it back, between two
// panes of glass that keep it from jumping out: inward is the side it comes from
define stop {
    option inward 1
    box {
        name "stop"
        size 0.1 1.1 depth + 0.12
        color walnut
        roughness 0.6
    }
    for side in -1 to 1 step 2 {
        box {
            name "glass"
            position (inward * 0.45) 0.05 (side * (depth / 2 + 0.03))
            size 0.8 1 0.04
            color 0.7 0.9 1
            opacity 0.2
            roughness 0.1
        }
    }
}

physics {
    duration 14
    friction 0.4
    restitution 0.35

    // Each ramp goes down to the next stop, and the one below begins under it
    ramp {
        position -0.35 4.6 0
        orientation 0.04
    }
    stop {
        position 1.95 4 0
        inward -1
    }
    ramp {
        position 0.2 3.6 0
        orientation -0.035
    }
    stop { position -1.95 3 0 }
    ramp {
        position -0.2 2.6 0
        orientation 0.03
    }

    // The stair: eight bars, from a low red to a high violet
    for i in 0 to 7 {
        box {
            name "bar " (i + 1)
            position (1.85 + i * 0.5) height(i) 0
            size 0.44 0.07 (0.95 - i * 0.05)
            restitution 0.2
            sound vibraphone notes[i] 0.9
            color rainbow(i / 8)
            metallicity 0.5
            roughness 0.25
        }
    }

    // The tray they end in
    group {
        position 6.5 0.2 0
        color walnut
        roughness 0.6
        box {
            name "tray"
            size 1.7 0.1 1.3
            restitution 0.1
        }
        for side in -1 to 1 step 2 {
            box {
                name "tray"
                position side * 0.85 0.3 0
                size 0.08 0.7 1.3
            }
            box {
                name "tray"
                position 0 0.3 side * 0.65
                size 1.78 0.7 0.08
            }
        }
    }

    // The marbles, one behind another at the top: each wears a brass band, so
    // that its rolling is seen
    for i in 0 to 4 {
        ball {
            name "marble " (i + 1)
            radius r
            position (-0.3 - i * 0.38) (4.786 + i * 0.048) (0.02 * (i - 2))
            orientation 0.5 0.1 * i
            restitution 0.6
            sphere {
                size r * 1.94
                color rainbow(i / 5 + 0.05)
                roughness 0.12
            }
            cylinder {
                size (r * 2) 0.05 (r * 2)
                color brass
                metallicity 0.6
                roughness 0.3
            }
        }
    }
}`,
    },
  },
];
