#!/usr/bin/env python3
"""SHRINE & CROWN — v1.5 LIVING WORLD sprites.

Renders wagon, stables, mine, quarry, dock and an animals sprite sheet
(4 cols x 8 rows, 128x96 frames: deer, boar, rabbit, wolf, horse, cow,
sheep, chicken x walk1, walk2, graze, alert; side profile facing right,
game mirrors for left) as transparent PNGs in assets/sprites/, plus a
labelled contact sheet (large + phone/actual size) at
shots/visual-v15/art-contact.png.

Same recipe as blender/make_world.py / make_walls.py: Cycles Toon BSDF +
Freestyle outline, orthographic camera at 52 deg elevation, azimuth 0
(front = -Y), warm sun, saturated storybook palette, transparent
background, NO baked ground shadow (game draws it), base grounded with
<=~2px transparent padding below. Animals are modelled along +X (head
right) with thin bodies so the 52 deg camera still reads as a side
profile; every animal frame shares one camera, so the feet baseline is
identical across frames (audited + printed by the post-pass).

Run:  blender -b --python blender/make_living.py [-- name ...]
      (names: wagon stables mine quarry dock animals; default all)
Raw renders land in /tmp/shrine-v15-raw/ (kept out of the repo); a PIL
post-pass (system python3) crops/quantizes into assets/sprites/.
"""
import bpy, math, os, random, shutil, subprocess, sys
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPRITES = os.path.join(ROOT, "assets", "sprites")
RAW = "/tmp/shrine-v15-raw"
os.makedirs(SPRITES, exist_ok=True)
os.makedirs(RAW, exist_ok=True)

# ---------------------------------------------------------------- scene
# (identical to make_world.py)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.samples = 10
sc.cycles.use_adaptive_sampling = True
sc.cycles.adaptive_threshold = 0.08
sc.cycles.device = 'CPU'
sc.cycles.use_denoising = True
sc.render.resolution_percentage = 100
sc.render.film_transparent = True
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
sc.view_settings.view_transform = 'Standard'
sc.view_settings.look = 'None'
w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.85, 1.0, 1)
w.node_tree.nodes['Background'].inputs[1].default_value = 0.35

sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
sc.collection.objects.link(sun)
sun.rotation_euler = (math.radians(52), 0, math.radians(-38))
sun.data.energy = 3.2

cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'
EL = math.radians(52)
def set_cam(target, scale):
    d = 14.0
    cam.data.ortho_scale = scale
    cam.location = (target[0], target[1] - d * math.cos(EL),
                    target[2] + d * math.sin(EL))
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()

sc.render.use_freestyle = True
vl = bpy.context.view_layer; vl.use_freestyle = True
fs = vl.freestyle_settings
if not fs.linesets:
    fs.linesets.new('LineSet')
ls = fs.linesets[0]
if ls.linestyle is None:
    ls.linestyle = bpy.data.linestyles.new('Outline')
ls.linestyle.thickness = 3.4
ls.linestyle.color = (0.10, 0.07, 0.05)

# ---------------------------------------------------------------- materials
def mat(name, rgb, emit=None, emit_strength=1.4):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree
    out = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
    toon = nt.nodes.new('ShaderNodeBsdfToon')
    toon.inputs['Color'].default_value = (*rgb, 1)
    toon.inputs['Size'].default_value = 0.55
    toon.inputs['Smooth'].default_value = 0.15
    if emit:
        em = nt.nodes.new('ShaderNodeEmission')
        em.inputs['Color'].default_value = (*emit, 1)
        em.inputs['Strength'].default_value = emit_strength
        mix = nt.nodes.new('ShaderNodeMixShader')
        mix.inputs['Fac'].default_value = 0.65
        nt.links.new(toon.outputs['BSDF'], mix.inputs[1])
        nt.links.new(em.outputs['Emission'], mix.inputs[2])
        nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    else:
        nt.links.new(toon.outputs['BSDF'], out.inputs['Surface'])
    return m

def shade(name, rgb, f):
    return mat(name, tuple(min(1.0, c * f) for c in rgb))

# palette copied from make_world.py
PLASTER  = mat('plaster',  (0.93, 0.82, 0.62))
PLASTER2 = mat('plaster2', (0.96, 0.88, 0.72))
TIMBER   = mat('timber',   (0.32, 0.19, 0.09))
WOOD     = mat('wood',     (0.52, 0.35, 0.18))
WOOD_L   = mat('wood_l',   (0.64, 0.45, 0.24))
STONE    = mat('stone',    (0.40, 0.42, 0.46))
STONE_L  = mat('stone_l',  (0.52, 0.54, 0.57))
STONE_D  = mat('stone_d',  (0.27, 0.29, 0.33))
ROOF_R   = mat('roof_r',   (0.42, 0.11, 0.07))
ROOF_R2  = mat('roof_r2',  (0.52, 0.16, 0.10))
ROCK_M   = mat('rock_m',   (0.36, 0.38, 0.42))
ROCK_L   = mat('rock_l',   (0.48, 0.50, 0.54))
ROCK_D   = mat('rock_d',   (0.26, 0.28, 0.32))
GLOW     = mat('glow',     (1.00, 0.72, 0.28), emit=(1.0, 0.60, 0.16))
FLAME    = mat('flame',    (1.00, 0.45, 0.08), emit=(1.0, 0.42, 0.05), emit_strength=2.0)
RED      = mat('red',      (0.62, 0.08, 0.10))
PURPLE   = mat('purple',   (0.34, 0.14, 0.48))
GOLD     = mat('gold',     (0.95, 0.66, 0.10), emit=(0.55, 0.34, 0.02), emit_strength=0.7)
GOLD_B   = mat('gold_b',   (1.00, 0.78, 0.18), emit=(0.70, 0.45, 0.03), emit_strength=0.9)
IRON_C   = mat('iron_c',   (0.68, 0.30, 0.12), emit=(0.30, 0.10, 0.02), emit_strength=0.5)
LEAF     = mat('leaf',     (0.08, 0.34, 0.11))
LEAF2    = mat('leaf2',    (0.14, 0.46, 0.15))
WHEAT    = mat('wheat',    (0.88, 0.62, 0.14))
HAY      = mat('hay',      (0.80, 0.58, 0.22))
WHITE    = mat('white',    (0.95, 0.93, 0.88))
SKIN     = mat('skin',     (0.92, 0.68, 0.46))
STEEL    = mat('steel',    (0.62, 0.66, 0.72))
WATER_M  = mat('water_m',  (0.10, 0.38, 0.72), emit=(0.04, 0.16, 0.38), emit_strength=0.8)
CANVAS   = mat('canvas',   (0.94, 0.84, 0.62))
CANVAS_G = mat('canvas_g', (0.10, 0.42, 0.24))
CANVAS_Y = mat('canvas_y', (0.92, 0.68, 0.16))
DARK     = mat('dark',     (0.07, 0.06, 0.07))          # shaft / stall interiors
TEAL     = mat('teal',     (0.05, 0.36, 0.37))
ORANGE   = mat('orange',   (0.92, 0.48, 0.08))
PINK     = mat('pink',     (0.92, 0.55, 0.58))

# ---------------------------------------------------------------- primitives
CUR = []
def reg(o):
    CUR.append(o); return o

def box(name, loc, dims, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(location=loc)
    o = bpy.context.object; o.name = name
    o.scale = (dims[0] / 2, dims[1] / 2, dims[2] / 2)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.rotation_euler = rot
    if material: o.data.materials.append(material)
    return reg(o)

def cyl(name, loc, r, depth, material, rot=(0, 0, 0), verts=12, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth,
                                        location=loc, rotation=rot)
    o = bpy.context.object; o.name = name
    if material: o.data.materials.append(material)
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return reg(o)

def cone(name, loc, r1, r2, depth, material, rot=(0, 0, 0), verts=10):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2,
                                    depth=depth, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name
    if material: o.data.materials.append(material)
    return reg(o)

def ball(name, loc, scale, material, subdiv=2, jitter=0.0, seed=1, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=1.0, location=loc)
    o = bpy.context.object; o.name = name; o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.rotation_euler = rot
    if jitter:
        rnd = random.Random(seed)
        for v in o.data.vertices:
            f = 1.0 + rnd.uniform(-jitter, jitter)
            v.co = (v.co.x * f, v.co.y * f, v.co.z * f)
        o.data.update()
    if material: o.data.materials.append(material)
    for p in o.data.polygons: p.use_smooth = False
    return reg(o)

def mesh_obj(name, loc, verts, faces, material, rot=(0, 0, 0)):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    o.location = loc; o.rotation_euler = rot
    if material: o.data.materials.append(material)
    return reg(o)

def prism_x(name, loc, w_, d_, h, material):
    hw, hd = w_ / 2, d_ / 2
    verts = [(-hw,-hd,0),(hw,-hd,0),(hw,hd,0),(-hw,hd,0),(-hw,0,h),(hw,0,h)]
    faces = [(0,1,5,4),(3,2,5,4),(0,4,3),(1,2,5),(0,3,2,1)]
    return mesh_obj(name, loc, verts, faces, material)

def frustum(name, loc, w_bot, w_top, d_bot, d_top, h, material):
    hb, ht, db, dt = w_bot/2, w_top/2, d_bot/2, d_top/2
    verts = [(-hb,-db,0),(hb,-db,0),(hb,db,0),(-hb,db,0),
             (-ht,-dt,h),(ht,-dt,h),(ht,dt,h),(-ht,dt,h)]
    faces = [(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7),(4,5,6,7),(0,3,2,1)]
    return mesh_obj(name, loc, verts, faces, material)

def crystal(name, loc, r, h, material, rot=(0, 0, 0)):
    verts = [(r,0,0),(0,r,0),(-r,0,0),(0,-r,0),(0,0,h*0.62),(0,0,-h*0.38)]
    faces = [(0,1,4),(1,2,4),(2,3,4),(3,0,4),(1,0,5),(2,1,5),(3,2,5),(0,3,5)]
    return mesh_obj(name, loc, verts, faces, material, rot)

def torus(name, loc, major, minor, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor,
                                     major_segments=24, minor_segments=8,
                                     location=loc, rotation=rot)
    o = bpy.context.object; o.name = name
    if material: o.data.materials.append(material)
    return reg(o)

def limb(name, p1, p2, r, material, r2=None, verts=9):
    """Tapered cylinder between two points (legs, necks, beams, ropes)."""
    a, b = Vector(p1), Vector(p2)
    d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r,
                                    radius2=r if r2 is None else r2,
                                    depth=d.length, location=(a + b) / 2)
    o = bpy.context.object; o.name = name
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    if material: o.data.materials.append(material)
    for p in o.data.polygons: p.use_smooth = True
    return reg(o)

def barrel(x, y, z=0.0, s=1.0):
    cyl('barrel', (x, y, z + 0.31*s), 0.25*s, 0.62*s, WOOD, verts=12)
    cyl('barrel_band', (x, y, z + 0.46*s), 0.265*s, 0.07*s, TIMBER, verts=12)
    cyl('barrel_band2', (x, y, z + 0.16*s), 0.265*s, 0.07*s, TIMBER, verts=12)

def crate(x, y, z=0.0, s=0.5, ang=16):
    box('crate', (x, y, z + s/2), (s, s, s), WOOD_L, (0, 0, math.radians(ang)))
    box('crate_lid', (x, y, z + s + 0.02), (s*1.04, s*1.04, 0.07), WOOD,
        (0, 0, math.radians(ang)))

def lantern(x, y, z):
    box('lamp', (x, y, z), (0.20, 0.20, 0.26), GLOW)
    box('lamp_frame', (x, y - 0.09, z), (0.24, 0.04, 0.05), TIMBER)
    cone('lamp_cap', (x, y, z + 0.20), 0.19, 0.03, 0.16, TIMBER, verts=4)

def wheel(x, y, z, r, material=WOOD, hub=RED):
    """Spoked wheel in the XZ plane (axle along Y)."""
    torus('wheel_rim', (x, y, z), r - 0.06, 0.065, material, (math.radians(90), 0, 0))
    torus('wheel_tyre', (x, y, z), r - 0.015, 0.035, TIMBER, (math.radians(90), 0, 0))
    for i in range(6):
        a = math.radians(i * 60 + 15)
        limb('spoke', (x, y, z),
             (x + (r - 0.08) * math.cos(a), y, z + (r - 0.08) * math.sin(a)),
             0.035, WOOD_L, verts=7)
    cyl('hub', (x, y, z), 0.11, 0.16, hub, (math.radians(90), 0, 0), verts=10)

def fence_run(x0, x1, y, h=0.62):
    n = max(2, round(abs(x1 - x0) / 0.72))
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        box('fence_post', (x, y, h/2), (0.11, 0.11, h), WOOD)
        cone('fence_cap', (x, y, h + 0.05), 0.085, 0.01, 0.12, WOOD_L, verts=4)
    for z in (h * 0.78, h * 0.38):
        box('fence_rail', ((x0 + x1)/2, y - 0.07, z), (abs(x1 - x0), 0.06, 0.11), WOOD_L)

def rock_pile(cx, cy, s=1.0, seed=7, ore=None):
    ball('pile1', (cx, cy, 0.30*s), (0.55*s, 0.45*s, 0.38*s), ROCK_M, 1, jitter=0.2, seed=seed)
    ball('pile2', (cx + 0.5*s, cy - 0.12*s, 0.22*s), (0.40*s, 0.34*s, 0.28*s), ROCK_L, 1, jitter=0.2, seed=seed+1)
    ball('pile3', (cx - 0.48*s, cy - 0.15*s, 0.18*s), (0.34*s, 0.30*s, 0.24*s), ROCK_D, 1, jitter=0.2, seed=seed+2)
    ball('pile4', (cx + 0.08*s, cy - 0.42*s, 0.12*s), (0.26*s, 0.22*s, 0.16*s), ROCK_L, 1, jitter=0.2, seed=seed+3)
    if ore:
        crystal('ore1', (cx - 0.1*s, cy - 0.30*s, 0.55*s), 0.13*s, 0.5*s, ore,
                (math.radians(14), math.radians(-12), 0))
        crystal('ore2', (cx + 0.42*s, cy - 0.34*s, 0.38*s), 0.10*s, 0.38*s, ore,
                (math.radians(-8), math.radians(18), 0))

def mine_cart(x, y, load_mat, ang=0.0):
    """Ore cart: tapered bin, 4 small wheels, heaped load."""
    frustum('cart_bin', (x, y, 0.34), 0.78, 1.0, 0.52, 0.68, 0.46, WOOD)
    box('cart_rim', (x, y, 0.82), (1.06, 0.74, 0.09), TIMBER)
    for dx in (-0.34, 0.34):
        for dy in (-0.30, 0.30):
            cyl('cart_wheel', (x + dx, y + dy, 0.17), 0.17, 0.08, STEEL,
                (math.radians(90), 0, 0), verts=12)
    ball('cart_load', (x, y, 0.90), (0.42, 0.28, 0.20), load_mat, 1, jitter=0.22, seed=17)
    ball('cart_load2', (x + 0.28, y - 0.08, 0.86), (0.26, 0.20, 0.15), ROCK_L, 1, jitter=0.22, seed=18)

# ---------------------------------------------------------------- animals
# pose: 0 walk1, 1 walk2, 2 graze (head down), 3 alert (head up)
SPECIES = {
    #          body_rgb          belly_rgb         dark_rgb
    'deer':   ((0.72, 0.46, 0.24), (0.94, 0.84, 0.66), (0.40, 0.24, 0.12)),
    'boar':   ((0.30, 0.22, 0.18), (0.42, 0.33, 0.26), (0.16, 0.11, 0.09)),
    'rabbit': ((0.55, 0.48, 0.42), (0.94, 0.92, 0.88), (0.40, 0.37, 0.34)),
    'wolf':   ((0.48, 0.50, 0.55), (0.82, 0.84, 0.86), (0.28, 0.30, 0.34)),
    'horse':  ((0.52, 0.30, 0.15), (0.66, 0.42, 0.22), (0.24, 0.13, 0.07)),
    'cow':    ((0.94, 0.91, 0.85), (0.94, 0.91, 0.85), (0.35, 0.20, 0.12)),
    'sheep':  ((0.95, 0.92, 0.84), (0.95, 0.92, 0.84), (0.30, 0.24, 0.20)),
    'chicken':((0.96, 0.94, 0.90), (0.96, 0.94, 0.90), (0.72, 0.55, 0.38)),
}
AMAT = {}
for sp, (b, be, d) in SPECIES.items():
    AMAT[sp] = (mat(sp + '_body', b), mat(sp + '_belly', be),
                mat(sp + '_dark', d), shade(sp + '_far', b, 0.72))
EYE = mat('eye', (0.05, 0.04, 0.04))

# L, body_z, rx, ry, rz, leg_r, neck_len, head_r  (head_r = (rx, ry, rz))
QUAD = {
    'deer':  (1.55, 0.92, 0.62, 0.21, 0.30, 0.055, 0.52, (0.24, 0.13, 0.16)),
    'boar':  (1.35, 0.68, 0.60, 0.27, 0.34, 0.075, 0.30, (0.34, 0.22, 0.26)),
    'wolf':  (1.45, 0.80, 0.58, 0.20, 0.27, 0.060, 0.42, (0.28, 0.15, 0.17)),
    'horse': (1.80, 1.02, 0.74, 0.25, 0.34, 0.075, 0.62, (0.34, 0.16, 0.20)),
    'cow':   (1.75, 0.98, 0.76, 0.29, 0.37, 0.085, 0.42, (0.32, 0.20, 0.24)),
    'sheep': (1.25, 0.78, 0.56, 0.28, 0.34, 0.055, 0.34, (0.22, 0.14, 0.17)),
}
HEAD_ANG = {0: 32, 1: 26, 3: 58}   # neck angle deg above horizontal

def quad_leg(x, y, top_z, off, r, material, hoof, hind=False):
    knee = (x + off * 0.35 + (-0.07 if hind else 0.03), y, top_z * 0.52)
    foot = (x + off, y, 0.06)
    limb('leg_up', (x, y, top_z), knee, r * 1.25, material, r2=r)
    limb('leg_lo', knee, foot, r, material, r2=r * 0.8)
    box('hoof', (foot[0] + 0.03, y, 0.035), (0.13, 0.09, 0.07), hoof)

def build_quad(sp, pose):
    body_m, belly_m, dark_m, far_m = AMAT[sp]
    L, bz, rx, ry, rz, leg_r, neck_len, hr = QUAD[sp]
    leg_top = bz - rz * 0.45
    # body: main barrel + chest + rump + pale belly sliver on near side
    ball('body', (0, 0, bz), (rx, ry, rz), body_m, 2)
    ball('chest', (rx * 0.62, 0, bz - 0.02), (rx * 0.55, ry * 0.92, rz * 0.95), body_m, 2)
    ball('rump', (-rx * 0.66, 0, bz + 0.03), (rx * 0.52, ry * 0.9, rz * 0.92), body_m, 2)
    ball('belly', (0, -ry * 0.55, bz - rz * 0.55), (rx * 0.8, ry * 0.55, rz * 0.5), belly_m, 2)
    if sp == 'sheep':   # wool: cluster of puffs over the whole barrel
        rnd = random.Random(4)
        for i in range(16):
            a = rnd.uniform(0, 6.28)
            px = rnd.uniform(-rx * 0.85, rx * 0.85)
            py = math.sin(a) * ry * 0.75
            pz = bz + abs(math.cos(a)) * rz * 0.72 + rnd.uniform(-0.03, 0.06)
            s = rnd.uniform(0.16, 0.23)
            ball('wool', (px, py, pz), (s, s * 0.85, s * 0.85), body_m, 2)
    if sp == 'cow':     # patches on the near flank + back
        for px, pz, s in ((-0.38, bz + 0.16, 0.30), (0.18, bz - 0.05, 0.24),
                          (0.52, bz + 0.20, 0.20), (-0.05, bz + 0.30, 0.22)):
            ball('patch', (px, -ry * 0.82, pz), (s, 0.10, s * 0.8), dark_m, 2)
        ball('patch_top', (-0.30, 0.05, bz + rz * 0.85), (0.30, 0.20, 0.12), dark_m, 2)
        ball('udder', (-rx * 0.55, -0.05, bz - rz - 0.02), (0.17, 0.14, 0.15), PINK, 2)
    if sp == 'deer':    # white spots on near flank
        for px, pz in ((-0.42, bz + 0.14), (-0.18, bz + 0.24), (0.06, bz + 0.12),
                       (-0.30, bz - 0.04), (0.22, bz + 0.26)):
            ball('spot', (px, -ry * 0.92, pz), (0.055, 0.03, 0.055), WHITE, 1)
    if sp == 'boar':    # bristle ridge along the back
        for i in range(7):
            px = -rx * 0.8 + i * rx * 0.27
            cone('bristle', (px, 0, bz + rz + 0.07), 0.07, 0.01, 0.24, dark_m,
                 (0, math.radians(-18), 0), verts=6)
    # legs (far pair darker, drawn first in space; diagonal gait)
    fx, bx, ly = rx * 0.78, -rx * 0.82, ry * 0.60
    stride = leg_top * 0.34
    if pose == 0:
        offs = {(1, -1): stride, (-1, 1): stride * 0.9,
                (1, 1): -stride, (-1, -1): -stride * 0.9}
    elif pose == 1:
        offs = {(1, -1): -stride, (-1, 1): -stride * 0.9,
                (1, 1): stride, (-1, -1): stride * 0.9}
    else:
        offs = {(1, -1): 0.05, (1, 1): -0.05, (-1, -1): -0.04, (-1, 1): 0.05}
    for (sx, sy), off in offs.items():
        quad_leg(fx if sx > 0 else bx, sy * ly, leg_top, off, leg_r,
                 far_m if sy > 0 else (dark_m if sp == 'sheep' else body_m),
                 dark_m, hind=(sx < 0))
    # tail
    tx, tz = -rx - 0.04, bz + rz * 0.55
    if sp == 'deer':
        cone('tail', (tx - 0.05, 0, tz - 0.10), 0.09, 0.02, 0.30, WHITE,
             (0, math.radians(24), 0), verts=8)
    elif sp == 'boar':
        limb('tail', (tx, 0, tz), (tx - 0.16, 0, tz - 0.34), 0.035, dark_m, r2=0.02)
        ball('tail_tuft', (tx - 0.17, 0, tz - 0.40), (0.07, 0.06, 0.10), dark_m, 1)
    elif sp == 'wolf':
        limb('tail', (tx, 0, tz), (tx - 0.38, 0, tz - 0.30), 0.11, body_m, r2=0.07)
        limb('tail_tip', (tx - 0.38, 0, tz - 0.30), (tx - 0.52, 0, tz - 0.42),
             0.07, belly_m, r2=0.035)
    elif sp == 'horse':
        limb('tail', (tx, 0, tz), (tx - 0.20, 0, tz - 0.72), 0.10, dark_m, r2=0.05)
    elif sp == 'cow':
        limb('tail', (tx, 0, tz), (tx - 0.10, 0, 0.38), 0.04, body_m, r2=0.03)
        ball('tail_tuft', (tx - 0.11, 0, 0.30), (0.08, 0.07, 0.13), dark_m, 1)
    elif sp == 'sheep':
        ball('tail', (tx - 0.03, 0, tz - 0.06), (0.13, 0.11, 0.13), body_m, 2)
    # neck + head
    nb = Vector((rx * 0.88, 0, bz + rz * 0.30))
    if pose == 2:
        hc = Vector((rx + neck_len * 0.72, 0, max(0.24, bz - neck_len * 0.95)))
        hd = Vector((0.72, 0, -0.70)).normalized()
    else:
        a = math.radians(HEAD_ANG[pose] + (10 if sp == 'boar' else 0))
        hc = nb + Vector((math.cos(a), 0, math.sin(a))) * neck_len
        hd = Vector((math.cos(a - 0.55), 0, math.sin(a - 0.55)))
    limb('neck', tuple(nb), tuple(hc), hr[2] * 0.95,
         dark_m if sp == 'sheep' else body_m, r2=hr[2] * 0.8)
    if sp == 'horse':   # mane slabs down the back of the neck + forelock
        for i in range(5):
            t = i / 4
            p = nb.lerp(hc, t)
            box('mane', (p.x - hr[2] * 0.95, -0.03, p.z + 0.10),
                (0.16, 0.12, 0.40), dark_m, (0, math.radians(38), 0))
    head_m = dark_m if sp == 'sheep' else body_m
    ball('head', tuple(hc), hr, head_m, 2, rot=(0, -math.atan2(hd.z, hd.x), 0))
    mz = hc + hd * hr[0] * 0.95
    ball('muzzle', tuple(mz), (hr[0] * 0.55, hr[1] * 0.72, hr[2] * 0.62),
         belly_m if sp in ('deer', 'wolf', 'cow') else head_m, 2,
         rot=(0, -math.atan2(hd.z, hd.x), 0))
    if sp == 'wolf':
        cone('snout', tuple(mz + hd * hr[0] * 0.30), 0.10, 0.03, 0.34, belly_m,
             (0, math.radians(90) + math.atan2(hd.z, hd.x), 0), verts=9)
    ball('nose', tuple(mz + hd * hr[0] * 0.42), (0.055, 0.06, 0.05),
         PINK if sp in ('boar', 'cow') else EYE, 1)
    ball('eye', (hc.x + hr[0] * 0.30, -hr[1] - 0.005, hc.z + hr[2] * 0.30),
         (0.038, 0.025, 0.038), EYE, 1)
    if sp == 'cow':
        ball('eye_patch', (hc.x + hr[0] * 0.18, -hr[1] * 0.9, hc.z + hr[2] * 0.25),
             (0.11, 0.05, 0.11), dark_m, 1)
        ball('eye', (hc.x + hr[0] * 0.30, -hr[1] - 0.03, hc.z + hr[2] * 0.30),
             (0.038, 0.025, 0.038), EYE, 1)
    # ears
    ear_m = head_m
    for sy in (-1, 1):
        ex, ey, ez = hc.x - hr[0] * 0.45, sy * hr[1] * 0.85, hc.z + hr[2] * 0.85
        if sp == 'cow':      # sideways ears + horns
            ball('ear', (ex, ey * 1.7, ez - 0.04), (0.09, 0.16, 0.06), body_m, 1)
            limb('horn', (ex + 0.03, sy * hr[1] * 0.55, ez + 0.04),
                 (ex - 0.16, sy * hr[1] * 0.55, ez + 0.30), 0.05, CANVAS, r2=0.015)
        elif sp == 'sheep':
            ball('ear', (ex, ey * 1.55, ez - 0.06), (0.08, 0.14, 0.05), dark_m, 1)
            ball('wool_top', (hc.x - 0.02, 0, hc.z + hr[2] * 0.95),
                 (0.17, 0.15, 0.13), body_m, 2)
        elif sp == 'boar':
            cone('ear', (ex, ey, ez + 0.05), 0.09, 0.01, 0.22, dark_m,
                 (math.radians(sy * 18), math.radians(-14), 0), verts=7)
        else:                # deer / wolf / horse: upright points
            cone('ear', (ex, ey, ez + 0.07), 0.075, 0.01, 0.24, ear_m,
                 (math.radians(sy * 16), math.radians(-10), 0), verts=7)
            ball('ear_in', (ex + 0.02, ey - 0.045 * (1 if sy < 0 else 0), ez + 0.06),
                 (0.04, 0.025, 0.09), PINK, 1)
    if sp == 'deer':    # branching antlers, both sides
        for sy in (-1, 1):
            base = Vector((hc.x - hr[0] * 0.30, sy * hr[1] * 0.62, hc.z + hr[2] * 0.9))
            tip = base + Vector((-0.16, sy * 0.10, 0.52))
            limb('antler', tuple(base), tuple(tip), 0.038, CANVAS, r2=0.016, verts=7)
            for t, ln in ((0.35, 0.26), (0.62, 0.24), (0.85, 0.18)):
                p = base.lerp(tip, t)
                limb('tine', tuple(p), tuple(p + Vector((0.13, sy * 0.03, ln))),
                     0.026, CANVAS, r2=0.010, verts=6)
    if sp == 'boar':    # tusks curving up beside the snout
        for sy in (-1, 1):
            cone('tusk', (mz.x + 0.04, sy * hr[1] * 0.85, mz.z + 0.13),
                 0.055, 0.008, 0.34, WHITE, (0, math.radians(-24), 0), verts=7)
        cyl('snout_disc', (mz.x + hr[0] * 0.30, 0, mz.z), 0.13, 0.10, PINK,
            (0, math.radians(90), 0), verts=12)
    if sp == 'horse':   # white blaze
        ball('blaze', (mz.x - 0.02, -hr[1] * 0.55, mz.z + 0.06),
             (0.16, 0.05, 0.09), WHITE, 1, rot=(0, math.radians(28), 0))

def build_rabbit(pose):
    body_m, belly_m, dark_m, far_m = AMAT['rabbit']
    bz = 0.42
    ball('body', (-0.05, 0, bz), (0.46, 0.24, 0.30), body_m, 2)
    ball('chest', (0.30, 0, bz + 0.04), (0.30, 0.21, 0.27), body_m, 2)
    ball('belly', (0.05, -0.13, bz - 0.16), (0.36, 0.13, 0.16), belly_m, 2)
    ball('tail', (-0.52, 0, bz + 0.10), (0.15, 0.13, 0.15), WHITE, 2)
    # big hind foot + haunch, small front legs
    for sy in (-1, 1):
        m = far_m if sy > 0 else body_m
        ball('haunch', (-0.34, sy * 0.15, 0.30), (0.24, 0.11, 0.26), m, 2)
        fo = 0.14 if pose == 0 else (-0.06 if pose == 1 else 0.02)
        if sy > 0:
            fo = -fo
        box('hind_foot', (-0.30 + fo, sy * 0.16, 0.045), (0.34, 0.10, 0.09), m)
        fo2 = -0.12 if pose == 0 else (0.14 if pose == 1 else 0.0)
        if sy > 0:
            fo2 = -fo2
        limb('front_leg', (0.34, sy * 0.12, 0.34), (0.36 + fo2, sy * 0.13, 0.05),
             0.05, m, r2=0.04)
        box('front_foot', (0.42 + fo2, sy * 0.13, 0.035), (0.16, 0.08, 0.07), m)
    if pose == 2:
        hc = Vector((0.62, 0, 0.30))
    elif pose == 3:
        hc = Vector((0.52, 0, 0.78))
    else:
        hc = Vector((0.58, 0, 0.62))
    ball('head', tuple(hc), (0.23, 0.17, 0.20), body_m, 2)
    ball('muzzle', (hc.x + 0.17, 0, hc.z - 0.05), (0.13, 0.11, 0.11), belly_m, 2)
    ball('nose', (hc.x + 0.29, 0, hc.z - 0.02), (0.04, 0.045, 0.04), PINK, 1)
    ball('eye', (hc.x + 0.07, -0.165, hc.z + 0.06), (0.04, 0.025, 0.04), EYE, 1)
    for sy in (-1, 1):   # long ears: up when alert, swept back otherwise
        if pose == 3:
            tip = (hc.x - 0.06, sy * 0.09, hc.z + 0.58)
        elif pose == 2:
            tip = (hc.x - 0.42, sy * 0.10, hc.z + 0.30)
        else:
            tip = (hc.x - 0.30, sy * 0.10, hc.z + 0.44)
        tip = (tip[0] + (0.10 if sy < 0 else -0.06), tip[1], tip[2])
        limb('ear', (hc.x - 0.04 + (0.07 if sy < 0 else -0.05), sy * 0.08, hc.z + 0.16),
             tip, 0.075, body_m, r2=0.04)
        limb('ear_in', (hc.x - 0.02, sy * 0.08 - 0.045, hc.z + 0.18),
             (tip[0] + 0.02, tip[1] - 0.045, tip[2] - 0.05), 0.042, PINK, r2=0.02)

def build_chicken(pose):
    body_m, belly_m, dark_m, far_m = AMAT['chicken']
    bz = 0.44
    tilt = math.radians(-14) if pose == 2 else math.radians(6)
    ball('body', (0, 0, bz), (0.40, 0.24, 0.30), body_m, 2, rot=(0, tilt, 0))
    ball('breast', (0.28, 0, bz - 0.04), (0.24, 0.20, 0.26), body_m, 2)
    ball('wing', (-0.04, -0.21, bz + 0.02), (0.28, 0.07, 0.19), dark_m, 2,
         rot=(0, math.radians(12), 0))
    for i, a in enumerate((-38, -14, 12)):   # tail feathers fanned up-back
        cone('tail_feather', (-0.42, (i - 1) * 0.09, bz + 0.34), 0.11, 0.015, 0.58,
             dark_m, (0, math.radians(52 + a * 0.4), 0), verts=7)
    for sy in (-1, 1):
        fo = 0.13 if pose == 0 else (-0.11 if pose == 1 else 0.0)
        if sy > 0:
            fo = -fo
        limb('leg', (0.08, sy * 0.10, 0.30), (0.08 + fo, sy * 0.11, 0.04),
             0.032, ORANGE, r2=0.026)
        for ta in (-0.5, 0.0, 0.5):
            limb('toe', (0.08 + fo, sy * 0.11, 0.035),
                 (0.08 + fo + 0.14 * math.cos(ta), sy * 0.11 + 0.09 * math.sin(ta), 0.02),
                 0.018, ORANGE, r2=0.010, verts=6)
    if pose == 2:
        hc = Vector((0.52, 0, 0.26)); beak_dir = Vector((0.55, 0, -0.83))
    elif pose == 3:
        hc = Vector((0.40, 0, 0.86)); beak_dir = Vector((0.94, 0, 0.10))
    else:
        hc = Vector((0.50, 0, 0.72)); beak_dir = Vector((0.96, 0, -0.12))
    limb('neck', (0.30, 0, bz + 0.16), tuple(hc), 0.11, body_m, r2=0.09)
    ball('head', tuple(hc), (0.17, 0.13, 0.16), body_m, 2)
    bk = hc + beak_dir * 0.20
    cone('beak', tuple(bk), 0.07, 0.008, 0.24, ORANGE,
         (0, math.radians(90) - math.atan2(beak_dir.z, beak_dir.x) * -1, 0), verts=8)
    for i in range(3):   # red comb
        ball('comb', (hc.x - 0.08 + i * 0.09, 0, hc.z + 0.17 + (0.035 if i == 1 else 0)),
             (0.08, 0.045, 0.105), RED, 1)
    ball('wattle', (hc.x + 0.10, -0.03, hc.z - 0.17), (0.06, 0.045, 0.09), RED, 1)
    ball('eye', (hc.x + 0.05, -0.125, hc.z + 0.04), (0.035, 0.022, 0.035), EYE, 1)

def build_animal(sp, pose):
    if sp == 'rabbit':
        build_rabbit(pose)
    elif sp == 'chicken':
        build_chicken(pose)
    else:
        build_quad(sp, pose)

# ---------------------------------------------------------------- props
def build_wagon():
    """Merchant wagon facing right: horse, shafts, covered cargo, driver."""
    # wagon bed + side planks (bed centre x=-1.15)
    box('bed', (-1.15, 0, 0.98), (2.35, 1.06, 0.16), WOOD)
    box('bed_side', (-1.15, -0.53, 1.22), (2.35, 0.09, 0.52), WOOD_L)
    box('bed_side_far', (-1.15, 0.53, 1.22), (2.35, 0.09, 0.52), WOOD)
    box('bed_back', (-2.30, 0, 1.22), (0.09, 1.06, 0.52), WOOD)
    box('bed_front', (-0.02, 0, 1.22), (0.09, 1.06, 0.52), WOOD_L)
    for px in (-2.1, -1.55, -1.0, -0.45):
        box('side_stud', (px, -0.59, 1.22), (0.12, 0.05, 0.52), TIMBER)
    box('side_rail', (-1.15, -0.59, 1.46), (2.4, 0.06, 0.11), TIMBER)
    # canvas cover: half-round top with coloured bands + hoop ribs
    cyl('cover', (-1.28, 0, 1.60), 0.68, 1.95, CANVAS, (0, math.radians(90), 0), verts=18)
    for i, px in enumerate((-2.05, -1.55, -1.05, -0.55)):
        torus('cover_band', (px, 0, 1.60), 0.685, 0.065,
              RED if i % 2 == 0 else TEAL, (0, math.radians(90), 0))
    cyl('cover_back', (-2.27, 0, 1.60), 0.58, 0.07, CANVAS_G, (0, math.radians(90), 0), verts=18)
    # cargo peeking at the front of the bed
    crate(-0.28, -0.28, 1.06, 0.46, 8)
    barrel(-0.30, 0.30, 1.06, 0.85)
    ball('sack', (-0.62, -0.34, 1.24), (0.24, 0.20, 0.26), HAY, 2, jitter=0.08, seed=3)
    # wheels: big rear, smaller front, near + far
    wheel(-1.88, -0.56, 0.70, 0.70)
    wheel(-0.42, -0.56, 0.52, 0.52)
    wheel(-1.88, 0.56, 0.70, 0.70, material=WOOD)
    wheel(-0.42, 0.56, 0.52, 0.52, material=WOOD)
    cyl('axle_r', (-1.88, 0, 0.62), 0.06, 1.15, TIMBER, (math.radians(90), 0, 0), verts=8)
    cyl('axle_f', (-0.42, 0, 0.46), 0.06, 1.15, TIMBER, (math.radians(90), 0, 0), verts=8)
    # driver bench + merchant (seated, facing +X)
    box('bench', (0.22, -0.10, 1.28), (0.55, 0.85, 0.12), WOOD_L)
    box('bench_back', (-0.02, -0.10, 1.62), (0.10, 0.85, 0.62), WOOD)
    limb('bench_leg', (0.42, -0.42, 1.24), (0.42, -0.42, 0.72), 0.05, TIMBER)
    limb('bench_leg2', (0.42, 0.22, 1.24), (0.42, 0.22, 0.72), 0.05, TIMBER)
    mx, my = 0.20, -0.14
    box('driver_hips', (mx, my, 1.44), (0.36, 0.40, 0.26), PURPLE)
    limb('driver_thigh', (mx + 0.10, my - 0.12, 1.40), (mx + 0.42, my - 0.14, 1.32),
         0.10, PURPLE, r2=0.08)
    limb('driver_shin', (mx + 0.42, my - 0.14, 1.32), (mx + 0.44, my - 0.14, 0.94),
         0.075, PURPLE, r2=0.06)
    box('driver_boot', (mx + 0.50, my - 0.14, 0.90), (0.22, 0.11, 0.10), TIMBER)
    limb('driver_thigh2', (mx + 0.10, my + 0.16, 1.40), (mx + 0.40, my + 0.18, 1.34),
         0.10, PURPLE, r2=0.08)
    limb('driver_shin2', (mx + 0.40, my + 0.18, 1.34), (mx + 0.42, my + 0.18, 0.96),
         0.075, PURPLE, r2=0.06)
    ball('driver_torso', (mx, my, 1.82), (0.24, 0.24, 0.34), TEAL, 2)
    box('driver_belt', (mx, my, 1.56), (0.42, 0.44, 0.12), TIMBER)
    ball('driver_buckle', (mx + 0.16, my - 0.16, 1.56), (0.07, 0.04, 0.07), GOLD_B, 1)
    limb('driver_arm', (mx + 0.08, my - 0.22, 1.98), (mx + 0.44, my - 0.26, 1.72),
         0.085, TEAL, r2=0.065)
    ball('driver_hand', (mx + 0.47, my - 0.26, 1.70), (0.075, 0.07, 0.075), SKIN, 1)
    limb('driver_arm2', (mx + 0.06, my + 0.24, 1.96), (mx + 0.36, my + 0.22, 1.74),
         0.085, TEAL, r2=0.065)
    ball('driver_head', (mx + 0.02, my, 2.34), (0.21, 0.20, 0.23), SKIN, 2)
    ball('driver_nose', (mx + 0.20, my - 0.04, 2.30), (0.06, 0.06, 0.06), SKIN, 1)
    ball('driver_beard', (mx + 0.10, my - 0.05, 2.14), (0.15, 0.15, 0.16), WHITE, 2)
    cyl('driver_hat_brim', (mx, my, 2.52), 0.25, 0.05, RED, verts=16)
    cone('driver_hat', (mx, my, 2.70), 0.22, 0.10, 0.34, RED, verts=14)
    ball('hat_pom', (mx, my, 2.90), (0.07, 0.07, 0.07), GOLD_B, 1)
    # horse (reuse animal builder, scaled + shifted right)
    start = len(CUR)
    build_quad('horse', 0)
    for o in CUR[start:]:
        o.location = Vector(o.location) * 1.08 + Vector((1.48, 0, 0))
        o.scale = Vector(o.scale) * 1.08
    # shafts + harness + reins
    for sy in (-0.34, 0.34):
        limb('shaft', (0.05, sy, 1.02), (1.55, sy, 1.12), 0.045, WOOD)
    torus('harness', (1.92, 0, 1.14), 0.42, 0.05, RED, (0, math.radians(90), 0))
    limb('rein', (mx + 0.47, my - 0.26, 1.72), (2.62, -0.14, 1.72), 0.022, TIMBER, verts=6)
    limb('rein2', (mx + 0.44, my + 0.10, 1.74), (2.62, 0.10, 1.74), 0.022, TIMBER, verts=6)
    lantern(-2.38, -0.45, 1.72)
    limb('lamp_arm', (-2.30, -0.45, 1.95), (-2.38, -0.45, 1.86), 0.03, TIMBER)

def build_stables():
    """Open-front stable: 3 stalls, horse head out, hay, paddock fence."""
    box('foundation', (0, 0.25, 0.14), (5.5, 1.9, 0.28), STONE_D)
    box('back_wall', (0, 0.95, 1.32), (5.3, 0.24, 2.4), WOOD)
    box('side_l', (-2.58, 0.25, 1.32), (0.22, 1.65, 2.4), WOOD)
    box('side_r', (2.58, 0.25, 1.32), (0.22, 1.65, 2.4), WOOD)
    # front: pillars + header beam, three dark stall openings between
    for px in (-2.58, -0.88, 0.88, 2.58):
        box('pillar', (px, -0.52, 1.32), (0.30, 0.26, 2.4), TIMBER)
    box('header', (0, -0.52, 2.42), (5.45, 0.28, 0.34), TIMBER)
    box('sill', (0, -0.52, 0.32), (5.45, 0.28, 0.20), TIMBER)
    for cx in (-1.73, 0.0, 1.73):
        box('stall_dark', (cx, -0.30, 1.38), (1.42, 0.30, 2.0), DARK)
        # half-door (lower leaf) with diagonal brace
        box('half_door', (cx, -0.56, 0.72), (1.38, 0.09, 0.72), WOOD_L)
        box('door_ledge', (cx, -0.62, 1.02), (1.38, 0.05, 0.13), TIMBER)
        box('door_brace', (cx, -0.62, 0.72), (1.45, 0.05, 0.13), TIMBER,
            (0, math.radians(26), 0))
    # horse head + neck poking out of the middle stall
    limb('stall_neck', (0.05, -0.18, 1.70), (0.12, -0.85, 1.95), 0.24,
         AMAT['horse'][0], r2=0.17)
    ball('stall_head', (0.14, -1.08, 1.90), (0.22, 0.38, 0.27), AMAT['horse'][0], 2)
    ball('stall_muzzle', (0.14, -1.38, 1.74), (0.17, 0.18, 0.18), AMAT['horse'][1], 2)
    ball('stall_blaze', (0.14, -1.36, 1.98), (0.08, 0.11, 0.18), WHITE, 1)
    for sx in (-1, 1):
        cone('stall_ear', (0.14 + sx * 0.14, -0.90, 2.22), 0.08, 0.01, 0.30,
             AMAT['horse'][0], (0, math.radians(sx * -14), 0), verts=7)
        ball('stall_eye', (0.14 + sx * 0.20, -1.12, 2.00), (0.04, 0.04, 0.04), EYE, 1)
    for i in range(4):
        box('stall_mane', (0.02 - i * 0.02, -0.42 - i * 0.13, 2.08 - i * 0.02),
            (0.12, 0.16, 0.30), AMAT['horse'][2], (math.radians(30), 0, 0))
    # hay heaped in the left stall, bucket + saddle in the right
    ball('stall_hay', (-1.73, -0.52, 1.45), (0.55, 0.22, 0.34), HAY, 2, jitter=0.12, seed=6)
    ball('stall_hay2', (-1.95, -0.55, 1.72), (0.36, 0.18, 0.26), WHEAT, 2, jitter=0.12, seed=7)
    frustum('bucket', (1.45, -0.62, 0.42), 0.30, 0.42, 0.30, 0.42, 0.38, STEEL)
    box('saddle', (2.05, -0.60, 1.18), (0.55, 0.14, 0.30), RED)
    box('saddle_seat', (2.05, -0.60, 1.38), (0.42, 0.16, 0.12), TIMBER)
    # thatch roof with rows + ridge + horseshoe sign
    prism_x('roof', (0, 0.25, 2.56), 5.95, 2.05, 0.95, HAY)
    for i in range(3):
        t = (i + 0.5) / 3
        box('thatch_row', (0, 0.25 - 1.025 + t * 1.025 - 0.03, 2.56 + t * 0.95 + 0.05),
            (5.9, 0.48, 0.07), WHEAT if i % 2 else HAY,
            (math.atan2(0.95, 1.025), 0, 0))
        for sx in range(-5, 6):   # thatch seams breaking up the slope
            box('thatch_seam', (sx * 0.52 + (0.26 if i % 2 else 0),
                                0.25 - 1.025 + t * 1.025 - 0.055,
                                2.56 + t * 0.95 + 0.06),
                (0.04, 0.42, 0.075), HAY, (math.atan2(0.95, 1.025), 0, 0))
    box('ridge', (0, 0.25, 3.56), (6.0, 0.20, 0.14), TIMBER)
    box('sign_board', (0, -0.72, 2.42), (0.72, 0.07, 0.72), WOOD)
    torus('horseshoe', (0, -0.80, 2.42), 0.22, 0.06, GOLD_B, (0, 0, math.radians(180)))
    # paddock fence in front (gap at right), trough, hay bales
    fence_run(-2.85, 0.85, -1.55, 0.66)
    fence_run(1.85, 2.85, -1.55, 0.66)
    box('trough', (-1.55, -1.18, 0.20), (1.25, 0.44, 0.40), WOOD)
    box('trough_water', (-1.55, -1.18, 0.41), (1.10, 0.32, 0.05), WATER_M)
    for hx, hy in ((2.35, -1.05), (-2.45, -1.02)):
        cyl('hay_bale', (hx, hy, 0.34), 0.34, 0.60, HAY, (math.radians(90), 0, 0), verts=14)
        cyl('hay_band', (hx, hy, 0.34), 0.355, 0.09, WHEAT, (math.radians(90), 0, 0), verts=14)
    barrel(2.95, -0.55)

def build_mine():
    """Mine over a deposit: rock face, timber headframe, shaft, cart+rails."""
    # rock face backdrop
    ball('face_main', (-0.65, 0.75, 1.05), (1.55, 0.75, 1.20), ROCK_D, 1, jitter=0.16, seed=31)
    ball('face_l', (-2.05, 0.45, 0.65), (0.72, 0.62, 0.72), ROCK_M, 1, jitter=0.18, seed=32)
    ball('face_r', (0.95, 0.60, 0.75), (0.80, 0.65, 0.82), ROCK_M, 1, jitter=0.18, seed=33)
    ball('face_top', (-0.55, 0.85, 2.05), (1.05, 0.60, 0.62), ROCK_M, 1, jitter=0.16, seed=34)
    crystal('face_ore', (-1.75, -0.18, 1.55), 0.17, 0.62, IRON_C,
            (math.radians(16), math.radians(-14), 0))
    crystal('face_ore2', (0.95, -0.12, 1.85), 0.14, 0.52, GOLD_B,
            (math.radians(-10), math.radians(18), 0))
    # dark shaft entrance with timber frame, centre-left
    box('shaft', (-0.55, -0.28, 0.90), (1.35, 0.35, 1.80), DARK)
    cyl('shaft_arch', (-0.55, -0.28, 1.70), 0.625, 0.35, DARK,
        (math.radians(90), 0, 0), verts=16)
    for sx in (-1.28, 0.18):
        box('shaft_post', (sx, -0.48, 0.95), (0.24, 0.22, 1.90), TIMBER)
    box('shaft_lintel', (-0.55, -0.48, 1.98), (1.85, 0.24, 0.28), TIMBER)
    box('shaft_brace_l', (-1.28, -0.50, 1.62), (0.14, 0.10, 0.85), WOOD,
        (0, math.radians(38), 0))
    box('shaft_brace_r', (0.18, -0.50, 1.62), (0.14, 0.10, 0.85), WOOD,
        (0, math.radians(-38), 0))
    # headframe: A-legs, cross braces, top beam + pulley wheel + rope + bucket
    for sx, lean in ((-1.45, 12), (0.35, -12)):
        for sy in (-0.55, 0.55):
            limb('head_leg', (sx, sy, 0.0), (sx + (0.62 if sx < 0 else -0.62), sy * 0.45, 3.55),
                 0.11, TIMBER, r2=0.09)
    for z in (1.15, 2.25):
        t = z / 3.55
        xl, xr = -1.45 + 0.62 * t, 0.35 - 0.62 * t
        box('head_cross', ((xl + xr)/2, -0.55 + 0.30 * t, z), (xr - xl + 0.2, 0.12, 0.16), WOOD)
        limb('head_diag', (xl, -0.55 + 0.30 * t, z - 0.55), (xr, -0.55 + 0.30 * t, z + 0.55),
             0.055, WOOD_L)
    box('head_beam', (-0.55, 0, 3.62), (0.85, 0.70, 0.20), TIMBER)
    cyl('pulley', (-0.55, -0.30, 3.30), 0.34, 0.12, WOOD_L, (math.radians(90), 0, 0), verts=16)
    cyl('pulley_hub', (-0.55, -0.38, 3.30), 0.11, 0.10, RED, (math.radians(90), 0, 0), verts=10)
    limb('rope', (-0.55, -0.30, 3.30), (-0.55, -0.30, 2.62), 0.028, HAY, verts=6)
    frustum('hoist_bucket', (-0.55, -0.30, 2.18), 0.40, 0.56, 0.40, 0.56, 0.44, WOOD)
    ball('hoist_ore', (-0.55, -0.30, 2.66), (0.24, 0.20, 0.14), IRON_C, 1, jitter=0.2, seed=9)
    # rails running out of the shaft toward front-right, sleepers, cart
    for dy in (-0.26, 0.26):
        limb('rail', (-0.55, -0.55 + dy, 0.10), (1.95, -1.15 + dy, 0.10), 0.045, STEEL, verts=7)
    for i in range(6):
        t = i / 5
        box('sleeper', (-0.45 + 2.3 * t, -0.60 - 0.55 * t, 0.05),
            (0.16, 0.85, 0.09), TIMBER, (0, 0, math.radians(-13)))
    mine_cart(1.55, -1.02, IRON_C)
    rock_pile(-1.95, -0.95, 0.95, seed=41, ore=GOLD_B)
    # lantern post + pickaxe stuck in a stump + barrels
    box('lamp_post', (1.95, -0.35, 0.85), (0.13, 0.13, 1.70), TIMBER)
    limb('lamp_arm', (1.95, -0.35, 1.68), (1.62, -0.55, 1.68), 0.04, TIMBER)
    lantern(1.58, -0.58, 1.42)
    cyl('stump', (-1.15, -1.28, 0.20), 0.24, 0.40, WOOD, verts=10)
    limb('pick_handle', (-1.15, -1.28, 0.38), (-0.88, -1.34, 1.02), 0.04, WOOD_L)
    limb('pick_head', (-1.08, -1.34, 1.06), (-0.66, -1.34, 0.94), 0.045, STEEL, r2=0.015)
    limb('pick_head2', (-1.08, -1.34, 1.06), (-1.24, -1.34, 0.80), 0.045, STEEL, r2=0.015)
    barrel(2.25, 0.05)

def build_quarry():
    """Stepped stone terraces, derrick crane lifting a block, cut blocks."""
    # terraced rock face (back-left), each step lighter toward the top
    steps = [(4.6, 1.05, 0.55, ROCK_D), (3.9, 1.05, 1.15, ROCK_M),
             (3.1, 1.05, 1.75, ROCK_L), (2.2, 1.0, 2.35, ROCK_M)]
    for i, (w_, d_, z, m) in enumerate(steps):
        cx, cy = -0.55 - i * 0.16, 0.62 + i * 0.22
        box('terrace', (cx, cy, z / 2), (w_, d_, z), m)
        box('strata', (cx, cy - d_/2 - 0.02, z - 0.16), (w_ - 0.06, 0.05, 0.13),
            ROCK_L if i % 2 else ROCK_D)
        for sx in range(-2, 3):   # vertical block seams, staggered
            box('seam', (cx + sx * w_ / 5.2 + (0.18 if i % 2 else 0),
                         cy - d_/2 - 0.02, z - 0.42), (0.05, 0.04, 0.42), ROCK_D)
    ball('terrace_rock', (-2.15, 0.15, 0.55), (0.62, 0.52, 0.55), ROCK_M, 1, jitter=0.18, seed=51)
    ball('terrace_rock2', (1.35, 0.55, 0.45), (0.55, 0.48, 0.48), ROCK_L, 1, jitter=0.18, seed=52)
    # derrick: mast, jib, back-stay, winch, rope + hanging cut block
    limb('mast', (1.55, 0.25, 0.0), (1.55, 0.25, 3.30), 0.13, TIMBER, r2=0.10)
    limb('jib', (1.55, 0.25, 0.55), (0.35, -0.55, 3.05), 0.10, WOOD, r2=0.07)
    limb('stay', (1.55, 0.25, 3.28), (2.45, 0.75, 0.05), 0.035, HAY, verts=6)
    limb('tie', (1.55, 0.25, 3.28), (0.35, -0.55, 3.05), 0.035, HAY, verts=6)
    for sy in (-0.28, 0.78):
        limb('mast_brace', (1.55, 0.25, 1.5), (1.55, sy, 0.0), 0.06, WOOD)
    cyl('winch', (1.85, -0.25, 0.42), 0.20, 0.55, WOOD_L, (0, math.radians(90), 0), verts=12)
    box('winch_frame', (1.85, -0.25, 0.20), (0.70, 0.55, 0.18), TIMBER)
    limb('crane_rope', (0.35, -0.55, 3.05), (0.35, -0.55, 1.95), 0.028, HAY, verts=6)
    box('hang_block', (0.35, -0.55, 1.62), (0.78, 0.58, 0.58), STONE_L)
    box('hang_block_band', (0.35, -0.55, 1.93), (0.82, 0.62, 0.08), TIMBER)
    limb('sling_l', (0.35, -0.55, 1.95), (0.02, -0.55, 1.90), 0.025, HAY, verts=6)
    limb('sling_r', (0.35, -0.55, 1.95), (0.68, -0.55, 1.90), 0.025, HAY, verts=6)
    # cut-block stacks front-left, cart front-right, rubble
    for i, (bx, bz) in enumerate([(-1.95, 0.28), (-1.15, 0.28), (-1.55, 0.82)]):
        box('cut_block', (bx, -0.95, bz), (0.74, 0.56, 0.52),
            STONE_L if i % 2 else STONE, (0, 0, math.radians(4 - i * 5)))
    box('cut_block_top', (-1.55, -0.95, 1.10), (0.78, 0.60, 0.08), STONE_D)
    mine_cart(1.45, -1.05, STONE_L)
    rock_pile(-0.25, -1.25, 0.8, seed=61)
    barrel(2.35, -0.55)
    lantern(2.35, -0.55, 1.05)
    box('lamp_post', (2.35, -0.42, 0.55), (0.11, 0.11, 1.1), TIMBER)

def build_dock():
    """Wooden fishing dock: plank deck on posts, crates, nets, rod."""
    # deck planks running front-back, edge beams
    for i in range(9):
        x = -1.92 + i * 0.48
        box('plank', (x, 0, 1.02), (0.42, 1.55, 0.12), WOOD_L if i % 2 else WOOD)
    box('deck_edge_f', (0, -0.80, 0.94), (4.15, 0.14, 0.28), TIMBER)
    box('deck_edge_b', (0, 0.80, 0.94), (4.15, 0.14, 0.28), TIMBER)
    for px in (-1.85, -0.62, 0.62, 1.85):
        for py in (-0.70, 0.70):
            cyl('post', (px, py, 0.50), 0.11, 1.05, TIMBER, verts=10)
            cyl('post_band', (px, py, 0.30), 0.125, 0.09, WOOD_L, verts=10)
    # mooring posts rising above deck + rope coil
    for px in (-1.95, 1.95):
        cyl('mooring', (px, -0.70, 1.35), 0.12, 0.85, TIMBER, verts=10)
        ball('mooring_cap', (px, -0.70, 1.80), (0.14, 0.14, 0.10), WOOD_L, 1)
    torus('rope_coil', (1.45, -0.45, 1.13), 0.24, 0.07, HAY)
    torus('rope_coil2', (1.45, -0.45, 1.23), 0.19, 0.06, WHEAT)
    # crates, barrels, fish bucket on deck
    crate(-1.55, 0.35, 1.08, 0.58, 10)
    crate(-1.45, 0.30, 1.68, 0.48, -8)
    barrel(-0.72, 0.42, 1.08, 0.95)
    barrel(0.55, 0.48, 1.08, 0.85)
    frustum('fish_bucket', (0.05, -0.40, 1.08), 0.34, 0.48, 0.34, 0.48, 0.42, WOOD_L)
    for i, a in enumerate((-0.5, 0.1, 0.6)):   # fish tails sticking out
        cone('fish', (0.05 + a * 0.22, -0.40, 1.62), 0.09, 0.01, 0.34, STEEL,
             (math.radians(180), math.radians(a * 40), 0), verts=7)
    # net drying frame at the back: posts, crossbar, criss-cross net
    for px in (-0.15, 1.35):
        box('net_post', (px, 0.82, 1.75), (0.11, 0.11, 1.60), TIMBER)
    box('net_bar', (0.60, 0.82, 2.52), (1.70, 0.09, 0.11), WOOD)
    for i in range(6):
        x0 = -0.05 + i * 0.27
        limb('net_v', (x0, 0.80, 2.48), (x0 + 0.10, 0.80, 1.55), 0.016, CANVAS, verts=5)
    for i in range(4):
        z = 2.36 - i * 0.27
        limb('net_h', (-0.08, 0.80, z), (1.38, 0.80, z - 0.06), 0.016, CANVAS, verts=5)
    for i in range(5):   # cork floats along the net top
        ball('float', (0.02 + i * 0.30, 0.78, 2.44), (0.055, 0.05, 0.055),
             RED if i % 2 else WHITE, 1)
    # fishing rod leaning off the front-right corner + lantern
    limb('rod', (1.15, -0.72, 1.02), (2.35, -1.25, 2.05), 0.028, WOOD_L, r2=0.012, verts=6)
    limb('rod_line', (2.35, -1.25, 2.05), (2.42, -1.30, 1.15), 0.010, WHITE, verts=5)
    ball('bobber', (2.42, -1.30, 1.10), (0.055, 0.05, 0.07), RED, 1)
    box('lamp_post', (-2.02, 0.72, 1.65), (0.11, 0.11, 1.40), TIMBER)
    lantern(-2.02, 0.55, 2.28)
    # little rowboat hint at front-left, below deck edge
    frustum('boat', (-1.30, -1.22, 0.02), 1.15, 1.45, 0.42, 0.62, 0.42, TEAL)
    box('boat_rim', (-1.30, -1.22, 0.46), (1.50, 0.66, 0.08), WOOD_L)
    box('boat_seat', (-1.30, -1.22, 0.40), (0.30, 0.52, 0.07), WOOD)

# name -> (builder, ortho_scale, target, raw_w, raw_h, final_w, colors, phone_w)
PROP_DEFS = {
    'wagon':   (build_wagon,   6.9, (0.20, 0, 1.10), 896, 560, 384, 56, 96),
    'stables': (build_stables, 7.2, (0, -0.1, 1.55), 896, 672, 312, 56, 84),
    'mine':    (build_mine,    6.2, (0, -0.1, 1.55), 896, 728, 384, 56, 84),
    'quarry':  (build_quarry,  6.4, (0, -0.1, 1.35), 896, 672, 352, 56, 84),
    'dock':    (build_dock,    5.9, (0.10, -0.1, 0.95), 896, 560, 288, 56, 72),
}
ANIMAL_ROWS = ['deer', 'boar', 'rabbit', 'wolf', 'horse', 'cow', 'sheep', 'chicken']

only = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
want_props = [n for n in PROP_DEFS if not only or n in only]
want_animals = (not only) or ('animals' in only)

def render_one(name, builder):
    CUR.clear()
    builder()
    if name.startswith('animal_'):
        # one shared camera for every frame: feet baseline identical,
        # near-side feet land ~6px above the 96px frame bottom.
        sc.render.resolution_x, sc.render.resolution_y = 384, 288
        ls.linestyle.thickness = 3.4
        set_cam((0.28, 0, 1.35), 3.20)
    else:
        _b, scale, target, rw, rh, _fw, _c, _pw = PROP_DEFS[name]
        sc.render.resolution_x, sc.render.resolution_y = rw, rh
        ls.linestyle.thickness = 3.0
        set_cam(target, scale)
    sc.render.filepath = os.path.join(RAW, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', name, flush=True)
    for o in list(CUR):
        bpy.data.objects.remove(o, do_unlink=True)
    CUR.clear()

for name in want_props:
    render_one(name, PROP_DEFS[name][0])
if want_animals:
    for sp in ANIMAL_ROWS:
        for pose in range(4):
            render_one('animal_%s_%d' % (sp, pose),
                       lambda sp=sp, pose=pose: build_animal(sp, pose))

# ---------------------------------------------------------------- PIL post-pass
POST = r'''
import os, sys
from PIL import Image, ImageDraw, ImageFont
ROOT, RAW, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
PROPS = __PROPS__          # name -> (final_w, colors, phone_w)
ROWS = __ROWS__
os.makedirs(OUT, exist_ok=True)

def quantize(im, colors):
    # palette PNG with alpha (FASTOCTREE keeps the alpha channel)
    return im.quantize(colors=colors, method=Image.FASTOCTREE)

final = {}
for name, (fw, colors, pw) in PROPS.items():
    raw = os.path.join(RAW, name + '.png')
    if not os.path.exists(raw):
        print('skip (no raw)', name); continue
    im = Image.open(raw).convert('RGBA')
    im = im.crop(im.getchannel('A').getbbox())
    fh = round(im.height * fw / im.width)
    im = im.resize((fw, fh), Image.LANCZOS)
    pad = 2
    canvas = Image.new('RGBA', (fw + pad*2, fh + pad*2), (0, 0, 0, 0))
    canvas.alpha_composite(im, (pad, pad))
    im = canvas
    path = os.path.join(OUT, name + '.png')
    quantize(im, colors).save(path, optimize=True)
    final[name] = Image.open(path).convert('RGBA')
    bb = final[name].getchannel('A').getbbox()
    base_pad = final[name].height - bb[3]
    print('%s %dx%d %d bytes base_pad=%dpx (%.1f%%)' % (
        name, final[name].width, final[name].height, os.path.getsize(path),
        base_pad, 100.0 * base_pad / final[name].height))

# animals sheet: fixed 128x96 frames, no per-frame cropping (baseline locked)
sheet_im = None
baselines = {}
if all(os.path.exists(os.path.join(RAW, 'animal_%s_%d.png' % (sp, p)))
       for sp in ROWS for p in range(4)):
    sheet_im = Image.new('RGBA', (512, 768), (0, 0, 0, 0))
    for r, sp in enumerate(ROWS):
        bottoms = []
        for c in range(4):
            fr = Image.open(os.path.join(
                RAW, 'animal_%s_%d.png' % (sp, c))).convert('RGBA')
            fr = fr.resize((128, 96), Image.LANCZOS)
            bb = fr.getchannel('A').getbbox()
            bottoms.append(bb[3] - 1)   # lowest opaque row, frame-local
            sheet_im.alpha_composite(fr, (c * 128, r * 96))
        baselines[sp] = bottoms
    path = os.path.join(OUT, 'animals.png')
    quantize(sheet_im, 128).save(path, optimize=True)
    sheet_im = Image.open(path).convert('RGBA')
    print('animals 512x768 %d bytes' % os.path.getsize(path))
    for sp in ROWS:
        print('  baseline %-8s rows %s (frame-local, 0=top)' % (sp, baselines[sp]))

total = sum(os.path.getsize(os.path.join(OUT, n + '.png'))
            for n in list(final) + (['animals'] if sheet_im else []))
print('total new PNG bytes:', total)

# ---- contact sheet: props large, animal grid labelled, actual-size row
try:
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 22)
    small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 16)
except Exception:
    font = small = ImageFont.load_default()
names = [n for n in PROPS if n in final]
W = 1380
prop_rows = (len(names) + 2) // 3
cell_w, cell_h = W // 3, 372
grid_h = 8 * 132 + 44 if sheet_im else 0
phone_h = 250
H = prop_rows * cell_h + grid_h + phone_h + 30
sheet = Image.new('RGB', (W, H), (0x5e, 0xa3, 0x46))
dr = ImageDraw.Draw(sheet)
for ty in range(0, H, 54):
    for tx in range(0, W, 54):
        if (tx//54 + ty//54) % 2:
            dr.rectangle([tx, ty, tx+53, ty+53], fill=(0x61, 0xa5, 0x49))
def label(x, y, text, f=font, anchor='ma'):
    dr.text((x, y), text, fill=(255, 255, 255), font=f, anchor=anchor,
            stroke_width=2, stroke_fill=(30, 50, 20))
for i, name in enumerate(names):
    im = final[name]
    cx = (i % 3) * cell_w + cell_w // 2
    base = (i // 3) * cell_h + cell_h - 40
    disp_w = min(cell_w - 36, round((cell_h - 70) * im.width / im.height))
    disp = im.resize((disp_w, round(im.height * disp_w / im.width)), Image.LANCZOS)
    dr.ellipse([cx - disp_w*0.42, base - 10, cx + disp_w*0.42, base + 12],
               fill=(46, 84, 34))
    sheet.paste(disp, (cx - disp.width//2, base - disp.height), disp)
    label(cx, base + 10, '%s %dx%d' % (name, im.width, im.height))
y = prop_rows * cell_h + 8
if sheet_im:
    label(16, y, 'ANIMALS 128x96 frames: walk1 / walk2 / graze / alert (facing right)',
          anchor='la')
    gy = y + 40
    for r, sp in enumerate(ROWS):
        base = gy + r * 132 + 118
        label(108, base - 58, sp, anchor='rm')
        for c in range(4):
            fr = sheet_im.crop((c*128, r*96, c*128 + 128, r*96 + 96))
            disp = fr.resize((160, 120), Image.LANCZOS)
            x = 124 + c * 196
            dr.ellipse([x + 14, base - 8, x + 146, base + 8], fill=(46, 84, 34))
            sheet.paste(disp, (x, base - 120), disp)
            if r == 0:
                label(x + 80, gy - 6, ['walk1', 'walk2', 'graze', 'alert'][c], small)
    # actual frame size (128px) column at right
    label(124 + 4*196 + 90, gy - 6, 'actual 128px', small)
    for r, sp in enumerate(ROWS):
        fr = sheet_im.crop((3*128, r*96, 4*128, r*96 + 96))
        base = gy + r * 132 + 118
        x = 124 + 4*196 + 26
        dr.ellipse([x + 10, base - 7, x + 118, base + 7], fill=(46, 84, 34))
        sheet.paste(fr, (x, base - 96), fr)
    y = gy + 8 * 132 + 10
label(16, y, 'PHONE / ACTUAL SIZE (props 72-96px wide, animals 48px frames):',
      anchor='la')
base = H - 42
x = 24
for name in names:
    im, pw = final[name], PROPS[name][2]
    disp = im.resize((pw, round(im.height * pw / im.width)), Image.LANCZOS)
    dr.ellipse([x + 2, base - 5, x + pw - 2, base + 6], fill=(46, 84, 34))
    sheet.paste(disp, (x, base - disp.height), disp)
    label(x + pw//2, base + 7, name, small)
    x += pw + 30
if sheet_im:
    for r, sp in enumerate(ROWS):
        fr = sheet_im.crop((3*128, r*96, 4*128, r*96 + 96)).resize((48, 36),
                                                                     Image.LANCZOS)
        dr.ellipse([x + 2, base - 4, x + 46, base + 5], fill=(46, 84, 34))
        sheet.paste(fr, (x, base - 36), fr)
        label(x + 24, base + 7, sp, small)
        x += 48 + 22
out = os.path.join(ROOT, 'shots', 'visual-v15', 'art-contact.png')
os.makedirs(os.path.dirname(out), exist_ok=True)
sheet.save(out, optimize=True)
print('contact', out, sheet.size, os.path.getsize(out), 'bytes')
'''
defs = {n: (d[5], d[6], d[7]) for n, d in PROP_DEFS.items() if n in want_props}
# contact sheet wants every prop that exists on disk, even on partial reruns:
# keep full defs; post-pass skips missing raws.
defs = {n: (d[5], d[6], d[7]) for n, d in PROP_DEFS.items()}
post_path = os.path.join(RAW, '_post.py')
with open(post_path, 'w') as f:
    f.write(POST.replace('__PROPS__', repr(defs)).replace('__ROWS__', repr(ANIMAL_ROWS)))
py = shutil.which('python3') or 'python3'
r = subprocess.run([py, post_path, ROOT, RAW, SPRITES])
print('post-pass exit', r.returncode)
