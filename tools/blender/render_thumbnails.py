"""Renders the hangar pictures of the probes: one <name>.webp next to every GLB that is passed in.

    blender -b --factory-startup -P tools/blender/render_thumbnails.py -- \
        public/models/pathfinder.glb=180 public/models/space_fighter.glb=180 public/models/lego_885_-_space_scooter.glb=180

The number after "=" turns the model around its vertical axis (degrees) until the tail faces the camera,
because that is the side the player looks at.
"""

import math
import os
import sys

import bpy
from mathutils import Euler, Matrix, Vector

WIDTH, HEIGHT = 480, 270
#: Seen from behind and above, a little from the right, like in the game
VIEW = Euler((math.radians(63), 0, math.radians(38)))


def aim(thing, target):
    thing.rotation_euler = (target - thing.location).to_track_quat("-Z", "Y").to_euler()


def light(name, location, energy, color, size):
    data = bpy.data.lights.new(name, "AREA")
    data.energy, data.color, data.size = energy, color, size
    thing = bpy.data.objects.new(name, data)
    thing.location = location
    bpy.context.scene.collection.objects.link(thing)
    aim(thing, Vector())


def render(path, heading, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in scene.objects if o.type == "MESH"]

    # Bring every model to the same size, centred, with the nose along -Y
    corners = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    low = Vector(min(c[i] for c in corners) for i in range(3))
    high = Vector(max(c[i] for c in corners) for i in range(3))
    fit = Matrix.Rotation(math.radians(heading), 4, "Z") @ Matrix.Scale(6 / max(high - low), 4) @ Matrix.Translation(-(low + high) / 2)
    for thing in scene.objects:
        if thing.parent is None:
            thing.matrix_world = fit @ thing.matrix_world
    bpy.context.view_layer.update()

    world = scene.world = bpy.data.worlds.new("space")
    world.use_nodes = True
    background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs["Color"].default_value = (0.022, 0.032, 0.058, 1)
    light("key", Vector((6, -5, 7)), 2400, (1.0, 0.93, 0.82), 3)
    light("rim", Vector((-7, 5, 3)), 2200, (0.45, 0.70, 1.0), 2)
    light("fill", Vector((-4, -7, 1)), 700, (0.80, 0.86, 1.0), 6)

    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    camera.data.lens = 70
    camera.rotation_euler = VIEW
    scene.camera = camera
    bpy.context.view_layer.update()
    # Move back until everything fits, with a small margin. A few thousand vertices are plenty for that.
    points = []
    for thing in meshes:
        vertices = thing.data.vertices
        for index in range(0, len(vertices), max(1, len(vertices) // 2000)):
            points += (thing.matrix_world @ vertices[index].co)[:]
    scene.render.resolution_x, scene.render.resolution_y = WIDTH, HEIGHT
    location, _ = camera.camera_fit_coords(bpy.context.evaluated_depsgraph_get(), points)
    camera.location = location + camera.matrix_world.to_3x3() @ Vector((0, 0, 0.8))

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.quality = 86
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print("rendered:", out)


for argument in sys.argv[sys.argv.index("--") + 1:]:
    model, _, degrees = argument.partition("=")
    render(model, float(degrees or 0), os.path.splitext(os.path.abspath(model))[0] + ".webp")
