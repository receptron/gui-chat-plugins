import type { ToolSample } from "gui-chat-protocol";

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
];
