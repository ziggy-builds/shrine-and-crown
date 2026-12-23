#!/usr/bin/env python3
"""SHRINE & CROWN — Blender sprite factory.
Builds simple low-poly models in code and renders transparent PNG sprites
with an orthographic camera at ~52 degrees elevation (2.5D top-down).
Run:  blender -b --python blender/make_sprites.py
Output: assets/sprites/<name>.png  (256x256, transparent)
"""
import bpy, math, os, sys
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "sprites")
os.makedirs(OUT, exist_ok=True)

# ---------- scene reset ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.device = 'CPU'
scene.cycles.use_denoising = True
scene.render.resolution_x = 256
scene.render.resolution_y = 256
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'Standard'
scene.view_settings.look = 'None'
world = bpy.data.worlds.new("W"); scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.75, 0.85, 1.0, 1)
bg.inputs[1].default_value = 0.32

# ---------- materials ----------
MATS = {}
def mat(name, rgb, rough=0.85, metal=0.0, emit=None):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit:
        try:
            bsdf.inputs["Emission Color"].default_value = (*emit, 1)
            bsdf.inputs["Emission Strength"].default_value = 1.6
        except KeyError:
            pass
    MATS[name] = m
    return m

PLASTER = mat("plaster", (0.88, 0.76, 0.55))
PLASTER2 = mat("plaster2", (0.85, 0.74, 0.55))
TIMBER = mat("timber", (0.36, 0.22, 0.12))
WOOD = mat("wood", (0.48, 0.32, 0.17))
WOOD_D = mat("wood_d", (0.30, 0.19, 0.10))
ROOF_R = mat("roof_red", (0.42, 0.08, 0.05))
ROOF_B = mat("roof_blue", (0.10, 0.20, 0.45))
THATCH = mat("thatch", (0.50, 0.33, 0.10))
STONE = mat("stone", (0.42, 0.44, 0.48))
STONE_D = mat("stone_d", (0.27, 0.28, 0.32))
GOLD = mat("gold", (0.95, 0.72, 0.15), rough=0.3, metal=0.85)
IRON = mat("iron", (0.62, 0.42, 0.30), rough=0.45, metal=0.6)
LEAF = mat("leaf", (0.07, 0.36, 0.10))
LEAF_L = mat("leaf_l", (0.14, 0.50, 0.15))
PINE = mat("pine", (0.03, 0.26, 0.15))
TRUNK = mat("trunk", (0.34, 0.21, 0.12))
SKIN = mat("skin", (0.96, 0.72, 0.52))
DARK = mat("dark", (0.12, 0.10, 0.10))
WHITE = mat("white", (0.96, 0.95, 0.92))
GLOW = mat("glow", (1.0, 0.80, 0.30), emit=(1.0, 0.72, 0.20))
SOIL = mat("soil", (0.36, 0.24, 0.14))
SOIL_D = mat("soil_d", (0.26, 0.17, 0.10))
CROP = mat("crop", (0.22, 0.58, 0.10))
CROP_Y = mat("crop_y", (0.85, 0.62, 0.08))

# ---------- primitives ----------
def finish(ob, material, smooth=False):
    if material: ob.data.materials.append(material)
    if smooth:
        for p in ob.data.polygons: p.use_smooth = True
    return ob

def box(name, loc, scale, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
    ob = bpy.context.object; ob.name = name; ob.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(ob, material)

def cyl(name, loc, radius, depth, material, verts=12, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth,
                                        location=loc, rotation=rot)
    ob = bpy.context.object; ob.name = name
    return finish(ob, material, smooth=True)

def cone(name, loc, r1, depth, material, verts=12, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=0.0,
                                    depth=depth, location=loc, rotation=rot)
    ob = bpy.context.object; ob.name = name
    return finish(ob, material, smooth=True)

def ball(name, loc, scale, material, subdiv=2):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=1.0, location=loc)
    ob = bpy.context.object; ob.name = name; ob.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(ob, material, smooth=True)

def prism_roof(name, loc, w, d, h, material):
    """Gable roof: ridge along X, slopes facing +/-Y. loc = centre of base."""
    x, y, z = loc; hw, hd = w / 2, d / 2
    verts = [(-hw, -hd, 0), (hw, -hd, 0), (hw, hd, 0), (-hw, hd, 0),
             (-hw, 0, h), (hw, 0, h)]
    faces = [(0, 1, 5, 4), (3, 2, 5, 4), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob)
    ob.location = (x, y, z)
    return finish(ob, material)

def pyramid_roof(name, loc, w, d, h, material):
    x, y, z = loc; hw, hd = w / 2, d / 2
    verts = [(-hw, -hd, 0), (hw, -hd, 0), (hw, hd, 0), (-hw, hd, 0), (0, 0, h)]
    faces = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (0, 3, 2, 1)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob)
    ob.location = (x, y, z)
    return finish(ob, material)

def beam_frame(w, d, h, z0=0.0):
    """Timber corner posts + top beams around a w x d footprint."""
    t = 0.09
    for sx in (-1, 1):
        for sy in (-1, 1):
            box("post", (sx * (w/2 - t/2), sy * (d/2 - t/2), z0 + h/2), (t, t, h), TIMBER)
    box("beamF", (0, -d/2 + t/2, z0 + h - t/2), (w, t, t), TIMBER)
    box("beamB", (0,  d/2 - t/2, z0 + h - t/2), (w, t, t), TIMBER)

def door_windows(w, d, door_x=0.0, glow=True):
    box("door", (door_x, -d/2 - 0.015, 0.42), (0.42, 0.05, 0.84), WOOD_D)
    ball("knob", (door_x + 0.13, -d/2 - 0.06, 0.42), (0.035,) * 3, GOLD)
    wm = GLOW if glow else mat("glass", (0.35, 0.55, 0.70), rough=0.2)
    for wx in (-w/2 + 0.38, w/2 - 0.38):
        if abs(wx - door_x) < 0.45: continue
        box("win", (wx, -d/2 - 0.015, 0.68), (0.34, 0.05, 0.34), wm)
        box("winbarV", (wx, -d/2 - 0.045, 0.68), (0.045, 0.03, 0.34), TIMBER)
        box("winbarH", (wx, -d/2 - 0.045, 0.68), (0.34, 0.03, 0.045), TIMBER)

# ---------- models (footprint in metres ~ tiles; origin at ground centre) ----------
def build_townhall():
    w, d, h = 2.9, 2.0, 1.55
    box("base", (0, 0, 0.09), (w + 0.25, d + 0.25, 0.18), STONE)
    box("walls", (0, 0, 0.18 + h/2), (w, d, h), PLASTER)
    beam_frame(w, d, h, z0=0.18)
    door_windows(w, d)
    prism_roof("roof", (0, 0, 0.18 + h), w + 0.45, d + 0.5, 0.80, ROOF_R)
    box("ridge", (0, 0, 0.18 + h + 0.82), (w + 0.5, 0.12, 0.09), WOOD_D)
    # bell tower
    box("tower", (0, 0.25, 2.35), (0.62, 0.62, 1.15), PLASTER2)
    box("towerwin", (0, -0.08, 2.55), (0.30, 0.05, 0.42), GLOW)
    pyramid_roof("towerroof", (0, 0.25, 2.92), 0.95, 0.95, 0.62, ROOF_B)
    ball("finial", (0, 0.25, 3.62), (0.09,) * 3, GOLD)
    cyl("flagpole", (0.0, 0.25, 3.85), 0.022, 0.55, WOOD_D, verts=6)
    box("flag", (0.20, 0.25, 4.02), (0.40, 0.02, 0.22), mat("flagred", (0.75, 0.16, 0.14)))
    for sx in (-1.25, 1.25):  # barrels
        cyl("barrel", (sx, -d/2 - 0.22, 0.26), 0.19, 0.52, WOOD, verts=10)
        cyl("barrelband", (sx, -d/2 - 0.22, 0.40), 0.20, 0.05, STONE_D, verts=10)

def build_house():
    w, d, h = 1.85, 1.6, 1.28
    box("base", (0, 0, 0.07), (w + 0.18, d + 0.18, 0.14), STONE)
    box("walls", (0, 0, 0.14 + h/2), (w, d, h), PLASTER)
    beam_frame(w, d, h, z0=0.14)
    door_windows(w, d, door_x=-0.35)
    prism_roof("roof", (0, 0, 0.14 + h), w + 0.4, d + 0.45, 0.68, THATCH)
    box("ridge", (0, 0, 0.14 + h + 0.70), (w + 0.44, 0.14, 0.10), mat("thatch_d", (0.55, 0.40, 0.17)))
    box("chimney", (0.55, 0.25, 1.85), (0.30, 0.30, 0.65), STONE_D)
    box("chimneytop", (0.55, 0.25, 2.20), (0.38, 0.38, 0.10), STONE)

def build_shrine():
    # stepped stone platform, pillars, glowing altar stone, gold sun disc
    box("step1", (0, 0, 0.10), (2.0, 1.8, 0.20), STONE)
    box("step2", (0, 0, 0.30), (1.6, 1.4, 0.20), STONE_D)
    for sx in (-0.68, 0.68):
        for sy in (-0.55, 0.55):
            cyl("pillar", (sx, sy, 1.05), 0.11, 1.3, WHITE, verts=10)
            box("capital", (sx, sy, 1.73), (0.30, 0.30, 0.10), GOLD)
    box("lintelF", (0, -0.55, 1.86), (1.7, 0.24, 0.16), STONE)
    box("lintelB", (0, 0.55, 1.86), (1.7, 0.24, 0.16), STONE)
    box("lintelL", (-0.68, 0, 1.86), (0.24, 1.35, 0.16), STONE)
    box("lintelR", (0.68, 0, 1.86), (0.24, 1.35, 0.16), STONE)
    box("altar", (0, 0, 0.62), (0.72, 0.5, 0.45), STONE_D)
    ball("orb", (0, -0.05, 1.12), (0.30, 0.30, 0.34), GLOW)
    for sx in (-0.55, 0.55):  # braziers
        cyl("brazier", (sx, -0.72, 0.32), 0.13, 0.28, STONE_D, verts=8)
        ball("flame", (sx, -0.72, 0.55), (0.10, 0.10, 0.16), GLOW)

def build_tree():
    cyl("trunk", (0, 0, 0.42), 0.13, 0.85, TRUNK, verts=8)
    ball("canopy", (0, 0, 1.45), (0.78, 0.78, 0.72), LEAF)
    ball("canopy2", (-0.45, 0.15, 1.12), (0.48, 0.48, 0.44), LEAF_L)
    ball("canopy3", (0.48, -0.10, 1.18), (0.50, 0.50, 0.46), LEAF_L)
    ball("canopy4", (0.05, 0.30, 1.95), (0.46, 0.46, 0.42), LEAF_L)
    for i, (ax, ay, az) in enumerate([(-0.55,-0.45,1.25),(0.6,-0.35,1.45),(0.1,-0.68,1.7),(-0.25,-0.6,1.0)]):
        ball("apple%d" % i, (ax, ay, az), (0.075,) * 3, mat("apple", (0.80, 0.15, 0.12)))

def build_pine():
    cyl("trunk", (0, 0, 0.35), 0.11, 0.7, TRUNK, verts=8)
    cone("tier1", (0, 0, 1.05), 0.78, 1.15, PINE, verts=10)
    cone("tier2", (0, 0, 1.70), 0.58, 1.05, PINE, verts=10)
    cone("tier3", (0, 0, 2.32), 0.38, 0.95, mat("pine_l", (0.06, 0.36, 0.19)), verts=10)

def rock_cluster(vein_mat, n_veins, seed_offsets):
    _before = set(bpy.data.objects)
    ball("rock1", (0, 0.05, 0.42), (0.72, 0.62, 0.52), STONE, subdiv=1)
    ball("rock2", (-0.55, -0.25, 0.28), (0.42, 0.38, 0.34), STONE_D, subdiv=1)
    ball("rock3", (0.58, -0.18, 0.30), (0.45, 0.40, 0.36), STONE, subdiv=1)
    ball("rock4", (0.10, 0.45, 0.30), (0.40, 0.36, 0.32), STONE_D, subdiv=1)
    for i in range(n_veins):
        ox, oy, oz, s = seed_offsets[i % len(seed_offsets)]
        ball("vein%d" % i, (ox, oy, oz), (s, s * 0.7, s * 0.8), vein_mat, subdiv=1)
    for ob in bpy.data.objects:
        if ob not in _before:
            for p in ob.data.polygons: p.use_smooth = False

def build_rock():
    rock_cluster(STONE_D, 0, [])

def build_iron():
    rock_cluster(IRON, 6, [(-0.3,-0.5,0.55,0.16),(0.35,-0.45,0.7,0.14),(0.0,-0.58,0.35,0.13),
                            (-0.62,-0.45,0.35,0.12),(0.62,-0.4,0.42,0.13),(0.15,-0.4,0.9,0.11)])

def build_gold():
    rock_cluster(GOLD, 7, [(-0.3,-0.5,0.55,0.15),(0.35,-0.45,0.7,0.13),(0.0,-0.58,0.35,0.12),
                           (-0.62,-0.45,0.35,0.11),(0.62,-0.4,0.42,0.12),(0.15,-0.4,0.9,0.10),
                           (-0.1,-0.62,0.75,0.09)])

def build_person(tunic_rgb, king=False):
    tunic = mat("tunic_%s" % ("king" if king else "_".join(str(c) for c in tunic_rgb)), tunic_rgb)
    # legs / boots
    for sx in (-0.11, 0.11):
        cyl("leg", (sx, 0, 0.20), 0.085, 0.40, mat("trousers", (0.30, 0.24, 0.18)), verts=8)
        box("boot", (sx, -0.05, 0.045), (0.15, 0.26, 0.09), WOOD_D)
    # tunic body (tapered cone-ish cylinder)
    bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=0.34, radius2=0.22, depth=0.78,
                                    location=(0, 0, 0.78))
    body = bpy.context.object; body.name = "body"; finish(body, tunic, smooth=True)
    cyl("belt", (0, 0, 0.62), 0.30, 0.10, WOOD_D, verts=12)
    if king:
        box("cape", (0, 0.26, 0.85), (0.62, 0.07, 1.05), mat("cape", (0.55, 0.10, 0.16)),
            rot=(math.radians(6), 0, 0))
        cyl("collar", (0, 0, 1.18), 0.24, 0.12, WHITE, verts=12)
    # arms angled down-out
    for sx in (-1, 1):
        cyl("arm", (sx * 0.34, -0.02, 0.88), 0.085, 0.55, tunic, verts=8,
            rot=(0, math.radians(sx * 22), 0))
        ball("hand", (sx * 0.45, -0.02, 0.62), (0.085,) * 3, SKIN)
    # head
    ball("head", (0, 0, 1.42), (0.24, 0.23, 0.26), SKIN)
    for sx in (-0.085, 0.085):
        ball("eye", (sx, -0.205, 1.46), (0.032,) * 3, DARK)
    if king:
        ball("beard", (0, -0.13, 1.24), (0.17, 0.13, 0.20), mat("beard", (0.55, 0.52, 0.50)))
        cyl("crownband", (0, 0, 1.66), 0.25, 0.14, GOLD, verts=12)
        for i in range(6):
            a = i * math.pi / 3
            cone("crownpoint", (0.21 * math.cos(a), 0.21 * math.sin(a), 1.86), 0.07, 0.26, GOLD, verts=6)
        ball("gem", (0, -0.25, 1.66), (0.055,) * 3, mat("gem", (0.75, 0.10, 0.20), rough=0.25))
    else:
        ball("hair", (0, 0.045, 1.55), (0.25, 0.24, 0.20), mat("hair", (0.30, 0.19, 0.10)))
        ball("facecut", (0, -0.10, 1.40), (0.21, 0.17, 0.23), SKIN)
        for sx in (-0.085, 0.085):
            ball("eye2", (sx, -0.245, 1.46), (0.032,) * 3, DARK)

def build_farm():
    w, d = 2.9, 1.95
    box("soil", (0, 0, 0.05), (w, d, 0.10), SOIL)
    for i in range(5):  # furrow ridges along X
        y = -d/2 + 0.22 + i * 0.38
        box("furrow", (0, y, 0.12), (w - 0.15, 0.20, 0.07), SOIL_D)
        for j in range(7):
            x = -w/2 + 0.30 + j * 0.40 + (0.08 if i % 2 else -0.04)
            ball("crop", (x, y, 0.28), (0.15, 0.15, 0.20), CROP if (i + j) % 3 else CROP_Y, subdiv=1)
    # fence posts + rails front/back
    for sx in (-w/2, -w/4, 0, w/4, w/2):
        for sy in (-d/2, d/2):
            box("fpost", (sx, sy, 0.24), (0.08, 0.08, 0.48), WOOD)
    for sy in (-d/2, d/2):
        box("frail", (0, sy, 0.36), (w, 0.05, 0.07), WOOD)

def build_watchtower():
    # Stage 2 fortify building: stone foot, timber legs + braces, plank
    # platform with railings, pyramid roof, banner, glowing brazier.
    box("base", (0, 0, 0.14), (1.55, 1.55, 0.28), STONE)
    box("base2", (0, 0, 0.36), (1.30, 1.30, 0.18), STONE_D)
    for sx in (-0.52, 0.52):
        for sy in (-0.52, 0.52):
            box("leg", (sx, sy, 1.25), (0.17, 0.17, 1.65), TIMBER)
    # cross braces front/back/sides
    for sy in (-0.52, 0.52):
        box("brace", (0, sy, 1.25), (1.45, 0.09, 0.13), WOOD,
            rot=(0, math.radians(38), 0))
        box("brace2", (0, sy, 1.25), (1.45, 0.09, 0.13), WOOD,
            rot=(0, math.radians(-38), 0))
    for sx in (-0.52, 0.52):
        box("braceS", (sx, 0, 1.25), (0.09, 1.45, 0.13), WOOD,
            rot=(math.radians(38), 0, 0))
    # ladder up the front
    for sx in (-0.20, 0.20):
        box("ladderrail", (sx, -0.72, 1.05), (0.07, 0.07, 1.85), WOOD_D,
            rot=(math.radians(10), 0, 0))
    for i in range(6):
        box("rung", (0, -0.72 - i * 0.055, 0.35 + i * 0.30), (0.44, 0.06, 0.06), WOOD)
    # platform + railing
    box("platform", (0, 0, 2.14), (1.70, 1.70, 0.16), WOOD_D)
    for sx in (-0.82, 0.82):
        for sy in (-0.82, 0.82):
            box("railpost", (sx, sy, 2.48), (0.09, 0.09, 0.55), TIMBER)
    box("railF", (0, -0.82, 2.72), (1.72, 0.07, 0.09), TIMBER)
    box("railB", (0, 0.82, 2.72), (1.72, 0.07, 0.09), TIMBER)
    box("railL", (-0.82, 0, 2.72), (0.07, 1.72, 0.09), TIMBER)
    box("railR", (0.82, 0, 2.72), (0.07, 1.72, 0.09), TIMBER)
    # roof posts + pyramid roof
    for sx in (-0.68, 0.68):
        for sy in (-0.68, 0.68):
            box("roofpost", (sx, sy, 2.78), (0.11, 0.11, 1.10), TIMBER)
    pyramid_roof("roof", (0, 0, 3.30), 1.72, 1.72, 0.72, ROOF_R)
    ball("finial", (0, 0, 4.16), (0.09,) * 3, GOLD)
    cyl("flagpole", (0, 0, 4.32), 0.022, 0.5, WOOD_D, verts=6)
    box("banner", (0.22, 0, 4.42), (0.44, 0.02, 0.26), mat("bannerblue", (0.12, 0.28, 0.62)))
    # brazier on the platform corner
    cyl("brazier", (0.55, -0.55, 2.36), 0.15, 0.26, STONE_D, verts=8)
    ball("flame", (0.55, -0.55, 2.60), (0.11, 0.11, 0.18), GLOW)

SPRITES = [
    # name, builder, ortho_scale, target centre height (camera aim z)
    ("townhall", build_townhall, 4.6, 1.55),
    ("house",    build_house,    3.4, 1.05),
    ("shrine",   build_shrine,   3.3, 1.05),
    ("tree",     build_tree,     3.1, 1.15),
    ("pine",     build_pine,     3.4, 1.30),
    ("rock",     build_rock,     2.2, 0.45),
    ("iron",     build_iron,     2.2, 0.45),
    ("gold",     build_gold,     2.2, 0.45),
    ("king",     lambda: build_person((0.45, 0.12, 0.42), king=True), 2.5, 0.95),
    ("peasant1", lambda: build_person((0.62, 0.22, 0.16)), 2.3, 0.88),
    ("peasant2", lambda: build_person((0.16, 0.34, 0.62)), 2.3, 0.88),
    ("peasant3", lambda: build_person((0.20, 0.50, 0.26)), 2.3, 0.88),
    ("farm",     build_farm,     3.6, 0.35),
    ("watchtower", build_watchtower, 5.2, 2.05),
]

# ---------- camera + lights (shared) ----------
cam_data = bpy.data.cameras.new("Cam"); cam_data.type = 'ORTHO'
cam = bpy.data.objects.new("Cam", cam_data); scene.collection.objects.link(cam)
scene.camera = cam
ELEV = math.radians(52)
DIST = 30.0

sun_data = bpy.data.lights.new("Sun", 'SUN'); sun_data.energy = 2.1
sun_data.angle = math.radians(12)
sun = bpy.data.objects.new("Sun", sun_data); scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(48), math.radians(8), math.radians(-35))

fill_data = bpy.data.lights.new("Fill", 'SUN'); fill_data.energy = 0.55
fill = bpy.data.objects.new("Fill", fill_data); scene.collection.objects.link(fill)
fill.rotation_euler = (math.radians(70), 0, math.radians(140))

def aim_camera(ortho_scale, aim_z):
    cam_data.ortho_scale = ortho_scale
    target = Vector((0, 0, aim_z))
    cam.location = target + Vector((0, -DIST * math.cos(ELEV), DIST * math.sin(ELEV)))
    direction = target - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

only = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
for name, builder, ortho, aim_z in SPRITES:
    if only and name not in only:
        continue
    for ob in list(scene.collection.objects):
        if ob not in (cam, sun, fill):
            bpy.data.objects.remove(ob, do_unlink=True)
    builder()
    aim_camera(ortho, aim_z)
    scene.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name)
print("ALL SPRITES DONE ->", OUT)
