# Renders the scene `still-study.ts` staged with Blender's Cycles, for
# comparing against the viewers' picture and the browser's path tracing. For
# developers: nothing ships it. Blender is its Python module, so nothing is
# installed in the repository:
#
#   uv run --isolated --no-project --python 3.11 --with bpy==4.5.3 \
#       python scripts/still-study-blender.py <scene.json>
#
# The scene is the model as its GLB, and beside it what a GLB does not hold:
# the camera, the studio rig's key light and room, and a ground. Three.js has
# y up and Blender z, so a point (x, y, z) is placed at (x, -z, y), as the
# glTF importer places the model.
import json
import math
import os
import sys
import time

import bpy
import numpy
from mathutils import Vector

began = time.perf_counter()
with open(sys.argv[1], encoding="utf-8") as file:
    spec = json.load(file)
beside = os.path.dirname(os.path.abspath(sys.argv[1]))


def z_up(point):
    return Vector((point[0], -point[2], point[1]))


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"

# The graphics card where Cycles has one.
device = "CPU"
cycles = bpy.context.preferences.addons["cycles"].preferences
for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
    try:
        cycles.compute_device_type = kind
        cycles.get_devices()
        if any(one.type == kind for one in cycles.devices):
            for one in cycles.devices:
                one.use = True
            scene.cycles.device = "GPU"
            device = kind
            break
    except TypeError:
        pass

if not hasattr(bpy.ops.import_scene, "gltf"):
    bpy.ops.preferences.addon_enable(module="io_scene_gltf2")
bpy.ops.import_scene.gltf(filepath=os.path.join(beside, spec["glb"]))

# A GLB's blended material is the viewers': the tracers refract that share
# of the light instead, as the page's tracer is told to.
refracting = 0
for material in bpy.data.materials:
    shader = material.node_tree and material.node_tree.nodes.get("Principled BSDF")
    if not shader or shader.inputs["Alpha"].is_linked:
        continue
    alpha = shader.inputs["Alpha"].default_value
    if alpha < 1:
        shader.inputs["Transmission Weight"].default_value = 1 - alpha
        shader.inputs["IOR"].default_value = spec["ior"]
        shader.inputs["Alpha"].default_value = 1
        refracting += 1

ground = spec["ground"]
bpy.ops.mesh.primitive_plane_add(size=ground["side"], location=z_up(ground["centre"]))
matte = bpy.data.materials.new("ground")
matte.use_nodes = True
matte.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (
    *ground["color"],
    1,
)
matte.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 1
bpy.context.object.data.materials.append(matte)

# The key light: a sun's strength is the irradiance Three.js calls a
# directional light's intensity. It shines down its own -Z.
sun = bpy.data.objects.new("key", bpy.data.lights.new("key", "SUN"))
sun.data.energy = spec["key"]["intensity"]
sun.data.angle = 0
sun.rotation_euler = z_up(spec["key"]["toward"]).to_track_quat("Z", "Y").to_euler()
scene.collection.objects.link(sun)

# The room, for light and reflections; the ground's colour behind the model.
room = spec["room"]
image = bpy.data.images.new(
    "room", room["width"], room["height"], alpha=True, float_buffer=True, is_data=True
)
image.pixels.foreach_set(
    numpy.fromfile(os.path.join(beside, room["floats"]), dtype=numpy.float32)
)
image.filepath_raw = os.path.join(beside, os.path.splitext(room["floats"])[0] + ".exr")
image.file_format = "OPEN_EXR"
image.save()
world = bpy.data.worlds.new("room")
world.use_nodes = True
scene.world = world
nodes, links = world.node_tree.nodes, world.node_tree.links
nodes.clear()
# (Placed as the model is, the map's middle column is +x in both.)
picture = nodes.new("ShaderNodeTexEnvironment")
picture.image = image
lit = nodes.new("ShaderNodeBackground")
lit.inputs["Strength"].default_value = room["intensity"]
behind = nodes.new("ShaderNodeBackground")
behind.inputs["Color"].default_value = (*ground["color"], 1)
either = nodes.new("ShaderNodeMixShader")
links.new(picture.outputs["Color"], lit.inputs["Color"])
links.new(nodes.new("ShaderNodeLightPath").outputs["Is Camera Ray"], either.inputs["Fac"])
links.new(lit.outputs["Background"], either.inputs[1])
links.new(behind.outputs["Background"], either.inputs[2])
links.new(either.outputs["Shader"], nodes.new("ShaderNodeOutputWorld").inputs["Surface"])

view = spec["camera"]
lens = bpy.data.cameras.new("view")
lens.sensor_fit = "VERTICAL"
lens.angle_y = math.radians(view["fov"])
lens.clip_start, lens.clip_end = view["near"], view["far"]
camera = bpy.data.objects.new("view", lens)
point = lambda at: [at["x"], at["y"], at["z"]]
camera.location = z_up(point(view["position"]))
camera.rotation_euler = (
    (z_up(point(view["target"])) - camera.location).to_track_quat("-Z", "Y").to_euler()
)
scene.collection.objects.link(camera)
scene.camera = camera

scene.render.resolution_x = spec["size"]["width"]
scene.render.resolution_y = spec["size"]["height"]
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.filepath = os.path.join(beside, spec["picture"])
scene.cycles.samples = spec["samples"]
scene.cycles.use_adaptive_sampling = False
try:
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.use_denoising = True
except TypeError:
    scene.cycles.use_denoising = False
# The viewers' tone mapping, where this Blender has it.
try:
    scene.view_settings.view_transform = "Khronos PBR Neutral"
except TypeError:
    scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"

staged = time.perf_counter()
bpy.ops.render.render(write_still=True)
rendered = time.perf_counter()

# What a machine holds to run this: the module's own directory.
module = bpy.__file__.split(os.sep + "bpy" + os.sep)[0] + os.sep + "bpy"
held = sum(
    os.path.getsize(os.path.join(folder, name))
    for folder, _, names in os.walk(module)
    for name in names
    if not os.path.islink(os.path.join(folder, name))
)
print(
    "still-study "
    + json.dumps(
        {
            "blender": bpy.app.version_string,
            "device": device,
            "denoised": scene.cycles.use_denoising,
            "viewTransform": scene.view_settings.view_transform,
            "refracting": refracting,
            "stageMs": (staged - began) * 1000,
            "renderMs": (rendered - staged) * 1000,
            "moduleBytes": held,
        }
    )
)
