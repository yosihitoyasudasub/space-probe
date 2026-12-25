"""Builds PATHFINDER, the default probe of ORBITAL LINES, and exports it as a GLB.

    blender -b --factory-startup -P tools/blender/build_pathfinder.py -- public/models/pathfinder.glb

The dish on its back is the Voyager Golden Record: gold, grooved, engraved with binary marks around
the rim, and turned towards home. The chase camera flies behind the probe, so it is always in view.

Conventions the game relies on (src/scene/ship.ts):
  * the nose points along -Y here, which becomes +Z in glTF
  * the longest side is the length, not the wingspan
  * empties called nozzle_* mark where the engine flames start
"""

import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "pathfinder.glb"

# name: base colour (linear), metallic, roughness, emission colour
MATERIALS = {
    "hull": ((0.78, 0.71, 0.58), 0.15, 0.42, None),
    "hull_dark": ((0.40, 0.36, 0.30), 0.35, 0.5, None),
    "gold": ((0.95, 0.56, 0.14), 1.0, 0.24, None),
    "graphite": ((0.035, 0.037, 0.043), 0.7, 0.42, None),
    "cells": ((0.012, 0.028, 0.085), 0.55, 0.22, None),
    "glass": ((0.010, 0.014, 0.022), 0.4, 0.06, None),
    "glow_ion": ((0.05, 0.12, 0.2), 0.0, 0.5, (0.28, 0.72, 1.0)),
    "glow_port": ((0.2, 0.02, 0.01), 0.0, 0.5, (1.0, 0.10, 0.05)),
    "glow_starboard": ((0.02, 0.2, 0.05), 0.0, 0.5, (0.08, 1.0, 0.30)),
}


def make_materials():
    made = {}
    for name, (color, metallic, roughness, emission) in MATERIALS.items():
        material = bpy.data.materials.new(name)
        material.use_nodes = True
        shader = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        shader.inputs["Base Color"].default_value = (*color, 1)
        shader.inputs["Metallic"].default_value = metallic
        shader.inputs["Roughness"].default_value = roughness
        if emission:
            shader.inputs["Emission Color"].default_value = (*emission, 1)
            shader.inputs["Emission Strength"].default_value = 1
        made[name] = material
    return made


class Part:
    """One piece under construction. Faces carry an index into `slots`."""

    def __init__(self, name, *slots):
        self.name = name
        self.slots = slots
        self.bm = bmesh.new()

    def finish(self, bevel=0.0, matrix=None):
        if bevel:
            sharp = [e for e in self.bm.edges if e.is_manifold and e.calc_face_angle(0) > math.radians(25)]
            bmesh.ops.bevel(self.bm, geom=sharp, offset=bevel, segments=2, profile=0.6, affect="EDGES", clamp_overlap=True)
        if matrix is not None:
            self.bm.transform(matrix)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for polygon in mesh.polygons:
            polygon.use_smooth = True
        mesh.set_sharp_from_angle(angle=math.radians(34))
        for slot in self.slots:
            mesh.materials.append(MATERIAL[slot])
        thing = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(thing)
        return thing


def octagon(width, height, chamfer, lift=0.0):
    """Points of a chamfered rectangle in the XZ plane, counter-clockwise seen from behind."""
    w, h = width / 2, height / 2
    c = min(chamfer, w * 0.95, h * 0.95)
    corners = [(w, h - c), (w - c, h), (-w + c, h), (-w, h - c), (-w, -h + c), (-w + c, -h), (w - c, -h), (w, -h + c)]
    return [(x, z + lift) for x, z in corners]


def loft(part, sections, slot=0):
    """Skin over (y, outline) sections. Returns the side faces by segment."""
    rings = [[part.bm.verts.new((x, y, z)) for x, z in outline] for y, outline in sections]
    segments = []
    for a, b in zip(rings, rings[1:]):
        n = len(a)
        faces = [part.bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])) for i in range(n)]
        for face in faces:
            face.material_index = slot
        segments.append(faces)
    for ring in (rings[0], rings[-1]):
        part.bm.faces.new(ring).material_index = slot
    return segments


def lathe(part, profile, segments, slots=None, closed=False):
    """Turn (y, radius) points around the Y axis. A radius of 0 makes a tip."""
    rings = []
    for y, r in profile:
        if r <= 1e-6:
            rings.append([part.bm.verts.new((0, y, 0))])
        else:
            rings.append([part.bm.verts.new((math.cos(t) * r, y, math.sin(t) * r)) for t in (2 * math.pi * k / segments for k in range(segments))])
    pairs = list(zip(rings, rings[1:]))
    if closed:
        pairs.append((rings[-1], rings[0]))
    for index, (a, b) in enumerate(pairs):
        for k in range(segments):
            n = (k + 1) % segments
            corners = [a[k % len(a)], a[n % len(a)], b[n % len(b)], b[k % len(b)]]
            unique = list(dict.fromkeys(corners))
            if len(unique) < 3:
                continue
            part.bm.faces.new(unique).material_index = slots[index] if slots else 0


def tube(part, start, end, radius, sides=6, slot=0, tip=None):
    """Thin rod from start to end."""
    a, b = Vector(start), Vector(end)
    turn = (b - a).to_track_quat("Z", "Y")
    rings = []
    for center, r in ((a, radius), (b, radius if tip is None else tip)):
        rings.append([part.bm.verts.new(center + turn @ Vector((math.cos(t) * r, math.sin(t) * r, 0))) for t in (2 * math.pi * k / sides for k in range(sides))])
    for k in range(sides):
        n = (k + 1) % sides
        part.bm.faces.new((rings[0][k], rings[0][n], rings[1][n], rings[1][k])).material_index = slot
    for ring in rings:
        part.bm.faces.new(ring).material_index = slot


def box(part, center, size, slot=0, matrix=None):
    made = bmesh.ops.create_cube(part.bm, size=1)
    transform = Matrix.Translation(center) @ (matrix or Matrix()) @ Matrix.Diagonal((*size, 1))
    bmesh.ops.transform(part.bm, matrix=transform, verts=made["verts"])
    for face in {f for v in made["verts"] for f in v.link_faces}:
        face.material_index = slot


def inset(part, faces, border, depth, slot):
    """Sink a panel into each face."""
    faces = [f for f in faces if f.is_valid]
    bmesh.ops.inset_individual(part.bm, faces=faces, thickness=border, depth=-depth, use_even_offset=True)
    for face in faces:
        face.material_index = slot


# ---------------------------------------------------------------------------------------- the pieces


def fuselage():
    part = Part("fuselage", "hull", "hull_dark", "graphite", "glass", "glow_ion")
    outline = [
        # y, width, height, chamfer, lift
        (-3.05, 0.10, 0.07, 0.02, -0.06),
        (-2.72, 0.32, 0.20, 0.06, -0.04),
        (-2.10, 0.56, 0.36, 0.12, -0.01),
        (-1.45, 0.76, 0.52, 0.17, 0.02),
        (-0.75, 0.90, 0.62, 0.20, 0.03),
        (0.05, 0.98, 0.66, 0.22, 0.03),
        (0.85, 0.98, 0.66, 0.22, 0.03),
        (1.55, 0.88, 0.60, 0.20, 0.03),
        (2.10, 0.66, 0.46, 0.16, 0.03),
    ]
    segments = loft(part, [(y, octagon(w, h, c, lift)) for y, w, h, c, lift in outline])
    # Faces of one segment, in the order of octagon(): 0 upper left bevel, 1 top, 2 upper right bevel,
    # 3 right side, 4 lower right bevel, 5 bottom, 6 lower left bevel, 7 left side
    canopy = [segments[1][1], segments[2][1]]
    sides = [segments[s][f] for s in (3, 4, 5, 6) for f in (3, 7)]
    tops = [segments[s][1] for s in (3, 4)]
    bevels = [segments[s][f] for s in (3, 5) for f in (0, 2)]
    belly = [segments[s][5] for s in (2, 3, 4, 5, 6)]
    inset(part, canopy, 0.045, 0.012, 3)
    inset(part, sides, 0.05, 0.018, 1)
    inset(part, tops, 0.06, 0.016, 1)
    inset(part, bevels, 0.035, 0.010, 2)
    inset(part, belly, 0.05, 0.02, 2)
    thing = part.finish(bevel=0.012)

    # Light strips along the flanks
    strips = Part("strips", "glow_ion", "graphite")
    for side in (1, -1):
        box(strips, (side * 0.492, 0.46, 0.03), (0.012, 1.25, 0.030), 0)
        box(strips, (side * 0.415, -1.12, 0.02), (0.012, 0.42, 0.022), 0, Matrix.Rotation(side * -0.095, 4, "Z"))
    # Collar at the tail
    lathe(strips, [(2.06, 0.20), (2.24, 0.24), (2.34, 0.20), (2.34, 0.13), (2.20, 0.10), (2.20, 0.0)], 16, [1, 1, 1, 1, 1])
    return [thing, strips.finish(bevel=0.004)]


def nacelle(side):
    part = Part("nacelle", "hull", "graphite", "gold", "glow_ion", "hull_dark")
    n = 28
    # Outside from the intake lip to the nozzle, then back up on the inside
    profile = [
        (-0.62, 0.0), (-0.98, 0.10), (-0.70, 0.215), (-0.70, 0.245), (-1.00, 0.275), (-1.04, 0.305), (-0.98, 0.335),
        (-0.55, 0.375), (-0.10, 0.385), (-0.10, 0.365), (-0.02, 0.365), (-0.02, 0.385), (0.95, 0.375), (0.95, 0.345),
        (1.06, 0.345), (1.06, 0.365), (1.42, 0.315), (1.42, 0.295), (1.95, 0.345), (1.98, 0.330), (1.60, 0.225),
        (1.60, 0.205), (1.62, 0.120), (1.62, 0.0),
    ]
    slots = [1, 1, 1, 1, 2, 2, 0, 0, 1, 1, 1, 0, 1, 1, 1, 4, 1, 1, 1, 1, 3, 3, 3]
    lathe(part, profile, n, slots)
    # Cooling fins around the nozzle
    for k in range(12):
        t = 2 * math.pi * k / 12
        box(part, (math.cos(t) * 0.345, 1.66, math.sin(t) * 0.345), (0.055, 0.40, 0.016), 1, Matrix.Rotation(-t, 4, "Y"))
    where = Matrix.Translation((side * 1.36, 0.05, -0.02))
    thing = part.finish(matrix=where)
    nozzle = bpy.data.objects.new("nozzle_left" if side > 0 else "nozzle_right", None)
    nozzle.location = where @ Vector((0, 1.80, 0))
    bpy.context.scene.collection.objects.link(nozzle)
    return [thing]


def wing(side):
    """Swept wing with solar cells on top, passing through the nacelle."""
    part = Part("wing", "hull", "cells", "graphite", "gold")
    root_x, tip_x = 0.40, 2.10
    spans, chords = 8, 3

    def corner(s, c, top):
        x = root_x + (tip_x - root_x) * s
        front = -0.62 + 1.42 * s
        back = 1.62 + 0.28 * s
        thick = 0.055 * (1 - s) + 0.018
        y = front + (back - front) * c
        bulge = 1 - (2 * c - 1) ** 4 * 0.6
        return (side * x, y, 0.02 + 0.10 * s + (thick if top else -thick) * bulge)

    grid = {(i, j, top): part.bm.verts.new(corner(i / spans, j / chords, top)) for i in range(spans + 1) for j in range(chords + 1) for top in (0, 1)}
    cells = []
    for i in range(spans):
        for j in range(chords):
            for top in (0, 1):
                face = part.bm.faces.new([grid[i, j, top], grid[i + 1, j, top], grid[i + 1, j + 1, top], grid[i, j + 1, top]])
                face.material_index = 0 if top else 2
                if top and j < 2:
                    cells.append(face)
    for i in range(spans):
        for j in (0, chords):
            part.bm.faces.new([grid[i, j, 0], grid[i + 1, j, 0], grid[i + 1, j, 1], grid[i, j, 1]]).material_index = 3 if j == 0 else 0
    for i in (0, spans):
        for j in range(chords):
            part.bm.faces.new([grid[i, j, 0], grid[i, j + 1, 0], grid[i, j + 1, 1], grid[i, j, 1]]).material_index = 0
    bmesh.ops.recalc_face_normals(part.bm, faces=part.bm.faces)
    inset(part, cells, 0.016, 0.006, 1)
    pieces = [part.finish()]

    # Canted fin at the tip, with a navigation light: red on the left, green on the right
    fin = Part("fin", "hull", "gold", "glow_port" if side > 0 else "glow_starboard")
    outline = [(0.62, -0.16), (1.72, -0.16), (2.02, 0.52), (1.62, 0.52)]
    for offset in (-0.018, 0.018):
        fin.bm.faces.new([fin.bm.verts.new((offset, y, z)) for y, z in outline])
    faces = list(fin.bm.faces)
    for k in range(4):
        a, b = faces[0].verts[k], faces[0].verts[(k + 1) % 4]
        c, d = faces[1].verts[(k + 1) % 4], faces[1].verts[k]
        fin.bm.faces.new([a, b, c, d]).material_index = 1 if k == 3 else 0
    box(fin, (0, 1.86, 0.56), (0.05, 0.36, 0.045), 2)
    where = Matrix.Translation((side * 2.10, 0, 0.10)) @ Matrix.Rotation(side * 0.42, 4, "Y")
    pieces.append(fin.finish(matrix=where))
    return pieces


def record():
    """The antenna dish that is also the Golden Record. Built facing +Y, then tilted up and back."""
    radius = 0.80
    part = Part("record", "gold", "graphite", "glow_ion", "hull")
    grooves = 7

    def bowl(r):
        return 0.16 * (r / radius) ** 2

    # Front face from the middle outwards: label, grooves, plain rim for the engraving
    front, front_slots = [(0.030, 0.0), (0.030, 0.10), (bowl(0.12) + 0.002, 0.12)], [0, 0]
    for k in range(grooves):
        r = 0.16 + 0.40 * k / grooves
        step = 0.40 / grooves
        front += [(bowl(r), r), (bowl(r + step * 0.55), r + step * 0.55), (bowl(r + step * 0.60) - 0.014, r + step * 0.60), (bowl(r + step * 0.95) - 0.014, r + step * 0.95)]
    front += [(bowl(0.57), 0.57), (bowl(0.70), 0.70), (bowl(0.77), 0.77), (bowl(radius) + 0.012, radius), (bowl(radius) - 0.012, radius + 0.012)]
    back = [(bowl(0.76) - 0.045, 0.76), (bowl(0.42) - 0.055, 0.42), (-0.075, 0.18), (-0.13, 0.16), (-0.13, 0.0)]
    profile = front + back
    slots = [0] * (len(front) - 1) + [3, 3, 1, 1, 1]
    lathe(part, profile, 56, slots)

    # Binary marks around the rim: long and short strokes
    marks = "110100100110101100101100111010010110100101101001"
    for k, bit in enumerate(marks):
        t = 2 * math.pi * k / len(marks)
        long = 0.085 if bit == "1" else 0.035
        r = 0.625 + long / 2
        turn = Matrix.Rotation(-t, 4, "Y") @ Matrix.Rotation(math.atan(2 * 0.16 * r / radius ** 2), 4, "Z")
        box(part, (math.cos(t) * r, bowl(r) + 0.003, math.sin(t) * r), (long, 0.008, 0.016), 1, turn)

    # Feed horn on three legs
    focus = 0.52
    for k in range(3):
        t = 2 * math.pi * (k / 3) + math.pi / 2
        r = 0.60
        tube(part, (math.cos(t) * r, bowl(r), math.sin(t) * r), (math.cos(t) * 0.05, focus, math.sin(t) * 0.05), 0.011, 5, 1)
    lathe(part, [(focus - 0.09, 0.0), (focus - 0.09, 0.045), (focus + 0.02, 0.085), (focus + 0.05, 0.085), (focus + 0.05, 0.0)], 14, [2, 1, 1, 1])
    where = Matrix.Translation((0, 1.12, 0.86)) @ Matrix.Rotation(math.radians(24), 4, "X")
    dish = part.finish(matrix=where)

    mast = Part("mast", "graphite", "hull")
    tube(mast, (0, 0.62, 0.30), (0, 1.02, 0.82), 0.075, 8, 0, 0.055)
    for side in (1, -1):
        tube(mast, (side * 0.24, 1.18, 0.30), (side * 0.10, 1.04, 0.78), 0.026, 6, 0)
    box(mast, (0, 0.62, 0.36), (0.30, 0.34, 0.10), 1)
    return [dish, mast.finish(bevel=0.006)]


def antennas():
    """Voyager's plasma wave antennas: two long rods in a V, plus a sensor boom under the nose."""
    part = Part("antennas", "hull", "graphite", "gold")
    for side in (1, -1):
        base = (side * 0.30, -0.95, 0.24)
        tube(part, base, (side * 1.42, -1.55, 1.18), 0.016, 5, 0, 0.007)
        lathe_at = Part("base", "graphite")
        tube(lathe_at, (side * 0.27, -0.93, 0.21), (side * 0.40, -1.00, 0.32), 0.045, 8, 0, 0.030)
        PIECES.append(lathe_at.finish())
    # Instruments under the nose
    box(part, (0, -1.62, -0.30), (0.26, 0.42, 0.13), 1)
    tube(part, (0, -1.80, -0.32), (0, -2.10, -0.34), 0.055, 10, 1)
    tube(part, (0, -2.08, -0.34), (0, -2.16, -0.345), 0.066, 10, 2)
    # Fuel tanks under the belly
    pieces = [part.finish(bevel=0.005)]
    for side in (1, -1):
        tank = Part("tank", "gold", "graphite")
        lathe(tank, [(-0.42, 0.0), (-0.40, 0.08), (-0.32, 0.135), (-0.05, 0.150), (-0.05, 0.158), (0.05, 0.158), (0.05, 0.150), (0.32, 0.135), (0.40, 0.08), (0.42, 0.0)], 16, [0, 0, 0, 1, 1, 1, 0, 0, 0])
        pieces.append(tank.finish(matrix=Matrix.Translation((side * 0.20, 0.62, -0.36))))
    return pieces


# ---------------------------------------------------------------------------------------- assembly


def shade_crevices(thing):
    """Bake ambient occlusion into vertex colours; three.js multiplies them with the base colour."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 48
    scene.world = bpy.data.worlds.new("white")
    scene.world.light_settings.distance = 0.9
    attribute = thing.data.color_attributes.new("shade", "FLOAT_COLOR", "CORNER")
    thing.data.color_attributes.active_color = attribute
    thing.data.color_attributes.render_color_index = thing.data.color_attributes.active_color_index
    bpy.ops.object.select_all(action="DESELECT")
    thing.select_set(True)
    bpy.context.view_layer.objects.active = thing
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    for corner in attribute.data:
        shade = 0.35 + 0.65 * corner.color[0]
        corner.color = (shade, shade, shade, 1)


bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
MATERIAL = make_materials()
PIECES = []
PIECES += fuselage()
PIECES += record()
PIECES += antennas()
for direction in (1, -1):
    PIECES += nacelle(direction)
    PIECES += wing(direction)

bpy.ops.object.select_all(action="DESELECT")
for piece in PIECES:
    piece.select_set(True)
bpy.context.view_layer.objects.active = PIECES[0]
bpy.ops.object.join()
ship = bpy.context.view_layer.objects.active
ship.name = ship.data.name = "pathfinder"
shade_crevices(ship)

ship.data.calc_loop_triangles()
size = ship.dimensions
print(f"PATHFINDER triangles={len(ship.data.loop_triangles)} size={size.x:.2f} x {size.y:.2f} x {size.z:.2f} materials={len(ship.data.materials)}")
assert size.y > size.x and size.y > size.z, "the game takes the longest side for the length"

bpy.ops.object.select_all(action="SELECT")
options = dict(filepath=OUT, export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_animations=False)
known = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
if "export_vertex_color" in known:
    options["export_vertex_color"] = "ACTIVE"
if "export_all_vertex_colors" in known:
    options["export_all_vertex_colors"] = False
bpy.ops.export_scene.gltf(**options)
print("written:", OUT)
