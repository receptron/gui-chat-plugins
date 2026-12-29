"""Convert trusted local Physika standalone rigid takes into a ShapeScript file.

python fracture.py hit.vsim wall.shape
mulmo3d render wall.shape --times 0,0.5,2.95 -o frames

Uses one static M3D1 mesh per piece available from Take.meshes(). Pose samples
are exact at ticks up to rounding, with Euler interpolation between ticks.
Missing poses use a near-zero scale. Material and camera are demo defaults.
"""
import base64
import math
import struct
import sys


def up(v):
    return float(v[0]), float(v[2]), -float(v[1])


def orientation(q, previous):
    x, y, z = up(q)
    w = float(q[3])
    norm = math.hypot(x, y, z, w)
    if not math.isfinite(norm) or norm < 1e-8:
        raise ValueError("invalid quaternion")
    x, y, z, w = (v / norm for v in (x, y, z, w))
    sy = 2 * (w*y - z*x)
    pitch = math.asin(max(-1, min(1, sy)))
    if abs(sy) >= 1 - 1e-12:
        yaw, roll = 2 * math.atan2(z, w), 0
    else:
        yaw = math.atan2(2*(w*z + x*y), 1 - 2*(y*y + z*z))
        roll = math.atan2(2*(w*x + y*z), 1 - 2*(x*x + y*y))
    # ShapeScript uses negative half turns in ZYX order. Choose the nearest
    # equivalent Euler triple so crossing pi does not add an extra revolution.
    def closest(a, b, c):
        return tuple(p + math.remainder(-v/math.pi - p, 2)
                     for p, v in zip(previous, (a, b, c)))
    return min(closest(yaw, pitch, roll),
               closest(yaw+math.pi, math.pi-pitch, roll+math.pi),
               key=lambda v: math.dist(v, previous))


def numbers(values):
    if not all(math.isfinite(v) for v in values):
        raise ValueError("invalid sample")
    return " ".join(f"{v:.10f}".rstrip("0").rstrip(".") for v in values)


def track(piece, frames, fps):
    previous = (0, 0, 0)
    visible = None
    for index, frame in enumerate(frames):
        t = index / fps
        pose = frame.get(piece)
        state = pose is not None
        # A zero-sized ShapeScript key is invalid. Hide missing pieces by
        # shrinking to a billionth of their size during the last 100 ns.
        if not state and state == visible and index < len(frames) - 1:
            continue
        line = f"key {t:.17f}"
        if state != visible or not state:
            if state != visible and visible is not None:
                yield f"key {t-1e-7:.10f} size {1 if visible else '0.000000001'}"
            line += f" size {1 if state else '0.000000001'}"
            visible = state
        if state:
            pos, q = pose
            previous = orientation(q, previous)
            line += f" position {numbers(up(pos))} orientation {numbers(previous)}"
        yield line


def convert(take):
    import numpy as np
    fps = take.fps
    if not 1 <= fps <= 240 or take.manifest["up"] != "+Z":
        raise ValueError("expected 1–240 fps and Z-up")
    frames = []
    samples = 0
    for tick in take.ticks():
        if tick != len(frames) or tick >= 512:
            raise ValueError("expected contiguous ticks 0–511")
        frame = take.poses(tick)
        samples += len(frame)
        if samples > 100000:
            raise ValueError("too many visible poses")
        frames.append(frame)
    if len(frames) < 2:
        raise ValueError("expected at least two frames")
    remaining = set().union(*frames)
    if not remaining or len(remaining)*len(frames) > 100000:
        raise ValueError("invalid number of body samples")
    total = 0
    for piece, (name, vertices, faces) in take.meshes():
        if piece not in remaining:
            continue
        remaining.remove(piece)
        total += 12 + 20*len(vertices) + 12*len(faces)
        if total > 16*1024*1024:
            raise ValueError("geometry exceeds 16 MiB")
        if not np.isfinite(vertices).all() or faces.max() >= len(vertices) or faces.min() < 0:
            raise ValueError("invalid mesh")
        xyzuv = np.zeros((len(vertices), 5), dtype="<f4")
        xyzuv[:, :3] = vertices[:, [0, 2, 1]]
        xyzuv[:, 2] *= -1
        raw = struct.pack("<4sII", b"M3D1", len(vertices), len(faces))
        raw += xyzuv.tobytes() + faces.astype("<u4").tobytes()
        yield 'animate {'
        yield f'name "piece-{int(piece)}"'
        yield 'ease linear'
        yield from track(piece, frames, fps)
        yield 'mesh {'
        yield 'color ' + {"Floor": ".13 .16 .2", "Weight": ".95 .17 .03"}.get(name, ".74 .61 .41")
        yield 'geometry "m3d1:' + base64.b64encode(raw).decode("ascii") + '"'
        yield '}'
        yield '}'
    if remaining:
        raise ValueError(f"missing render mesh for {min(remaining)}")


if __name__ == "__main__":
    import physika as pk
    from pathlib import Path
    _, source, destination = sys.argv
    scene = "\n".join(convert(pk.Take(source)))
    with Path(destination).open("x", encoding="utf8") as output:
        output.write(Path(__file__).with_suffix(".shape").read_text() + scene + "\n")
