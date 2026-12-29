"""Convert a Mulmo3D --inputs-only file to a pose-only take using Python 3."""
import json
import sys

with open(sys.argv[1], encoding="utf-8") as source:
    take = json.load(source)
scene = take["scene"]
times = take.pop("times")
if take["version"] != 1 or scene["boxes"] or len(scene["balls"]) != 1:
    raise ValueError("This example needs one freely moving ball")
ball = scene["balls"][0]
if any(ball["angularVelocity"]):
    raise ValueError("This example needs zero initial spin")
xyz = []
for t in times:
    for x, v, a in zip(ball["position"], ball["velocity"], scene["gravity"]):
        xyz.append(x + v * t + 0.5 * a * t * t)
take["paths"] = [{
    "times": times,
    "positions": xyz,
    "quaternions": ball["quaternion"] * len(times),
}]
with open(sys.argv[2], "x", encoding="utf-8") as out:
    json.dump(take, out, allow_nan=False)
