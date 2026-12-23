#!/usr/bin/env python3
"""SHRINE & CROWN — v1.4 WALL sprites (palisade / stone wall / gates).

Same render recipe as blender/make_world.py exactly: Cycles Toon BSDF +
Freestyle outline, orthographic camera at 52 deg elevation, azimuth 0
(front = -Y), warm sun, transparent background, no baked ground shadow,
palette-quantized PIL post-pass. Raw renders land in
shots/visual-v14/raw/; finals in assets/sprites/; contact sheet (large +
phone size + assembled wall runs) at shots/visual-v14/walls-contact.png.

Scale convention (matches make_world house: 192px drawn 3.55 tiles):
  0.96 Blender units = 1 tile horizontally; final sprites are
  58 px per unit (~55.7 px/tile). A horizontal segment is 0.96u wide
  and draws ~1.02 tiles wide. Vertical (N-S) segments are modelled
  1.27u deep so their projected depth (1.27*sin(52deg)) is exactly
  1.0 tile on screen and they tile seamlessly up the grid; their
  sprite is narrow, so draw width in tiles = width_px / 55.68
  (printed per sprite by the post-pass).
  Palisade visual height ~1.87 tiles, stone wall ~2.41 tiles
  (person 1.08, house 3.66).

Corner sprites: horizontal arm extends WEST, vertical arm recedes
NORTH from the corner post at the east end. Flip horizontally for
the mirrored (east + north) corner.

Run:  blender -b --python blender/make_walls.py [-- name ...]
"""
import bpy, math, os, shutil, subprocess, sys
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPRITES = os.path.join(ROOT, "assets", "sprites")
RAW = os.path.join(ROOT, "shots", "visual-v14", "raw")
os.makedirs(SPRITES, exist_ok=True)
os.makedirs(RAW, exist_ok=True)

# ---------------------------------------------------------------- scene
# (identical to make_world.py)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.samples = 20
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
ls.linestyle.thickness = 2.1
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

# palette copied from make_world.py
TIMBER   = mat('timber',   (0.32, 0.19, 0.09))
WOOD     = mat('wood',     (0.52, 0.35, 0.18))
WOOD_L   = mat('wood_l',   (0.64, 0.45, 0.24))
STONE    = mat('stone',    (0.40, 0.42, 0.46))
STONE_L  = mat('stone_l',  (0.52, 0.54, 0.57))
STONE_D  = mat('stone_d',  (0.27, 0.29, 0.33))
STEEL    = mat('steel',    (0.62, 0.66, 0.72))
RED      = mat('red',      (0.62, 0.08, 0.10))
GOLD     = mat('gold',     (0.95, 0.66, 0.10), emit=(0.55, 0.34, 0.02), emit_strength=0.7)
GOLD_B   = mat('gold_b',   (1.00, 0.78, 0.18), emit=(0.70, 0.45, 0.03), emit_strength=0.9)
GLOW     = mat('glow',     (1.00, 0.72, 0.28), emit=(1.0, 0.60, 0.16))
ROOF_R   = mat('roof_r',   (0.42, 0.11, 0.07))
LOG      = mat('log',      (0.38, 0.24, 0.12))   # palisade logs: browner
LOG_L    = mat('log_l',    (0.48, 0.32, 0.17))   # than house WOOD so the
# wall reads as rough timber, not pale pickets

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

def ball(name, loc, scale, material, subdiv=2):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=1.0, location=loc)
    o = bpy.context.object; o.name = name; o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if material: o.data.materials.append(material)
    for p in o.data.polygons: p.use_smooth = False
    return reg(o)

def mesh_obj(name, loc, verts, faces, material, rot=(0, 0, 0)):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    o.location = loc; o.rotation_euler = rot
    if material: o.data.materials.append(material)
    return reg(o)

def banner(name, loc, w_, h, material, emblem=GOLD):
    """Hanging banner with a V notch, front = -Y. loc = top centre.
    (same construction as make_world.py)"""
    hw, t = w_ / 2, 0.035
    pts = [(-hw,0),(hw,0),(hw,-h),(0,-h*0.78),(-hw,-h)]
    verts = [(x,-t,z) for x,z in pts] + [(x,t,z) for x,z in pts]
    faces = [(4,3,2,1,0),(5,6,7,8,9)]
    for i in range(5):
        j = (i + 1) % 5
        faces.append((i,j,j+5,i+5))
    o = mesh_obj(name, loc, verts, faces, material)
    box(name+'_emblem', (loc[0], loc[1]-0.05, loc[2]-h*0.38),
        (w_*0.34, 0.03, w_*0.34), emblem, (0, math.radians(45), 0))
    cyl(name+'_rod', (loc[0], loc[1], loc[2]+0.02), 0.03, w_+0.16, TIMBER,
        (0, math.radians(90), 0), verts=8)
    return o

# ---------------------------------------------------------------- dimensions
SEG   = 0.96          # 1 tile of wall length, horizontal
VLEN  = 1.27          # N-S segment depth: projects to exactly 1 tile
LOG_R = 0.105
LOG_H = [2.42, 2.52, 2.38, 2.50, 2.44]   # deterministic height variation
STONE_H = 2.75        # wall body; coping + merlons reach 3.25

def log_post(x, y, h, r=LOG_R, material=LOG, tip=True):
    cyl('log', (x, y, h / 2), r, h, material, verts=10)
    if tip:
        cone('log_tip', (x, y, h + 0.08), r * 0.92, 0.012, 0.18, WOOD, verts=10)

def palisade_run_h(cx=0.0, y=0.0, n=5, heights=None):
    """Horizontal palisade centred at cx: n pointed logs + 2 front rails."""
    heights = heights or LOG_H
    step = SEG / n
    for i in range(n):
        x = cx - SEG / 2 + step * (i + 0.5)
        log_post(x, y, heights[i % len(heights)],
                 material=LOG if i % 2 == 0 else LOG_L)
    for z in (0.72, 1.62):
        box('rail', (cx, y - LOG_R - 0.015, z), (SEG, 0.06, 0.15), TIMBER)
    # pegs where rails cross logs
    for i in range(n):
        x = cx - SEG / 2 + step * (i + 0.5)
        for z in (0.72, 1.62):
            cyl('peg', (x, y - LOG_R - 0.055, z), 0.028, 0.04, WOOD_L,
                (math.radians(90), 0, 0), verts=8)

def palisade_run_v(x=0.0, y0=0.0, n=5):
    """N-S palisade: logs receding north from y0, rails on both flanks."""
    step = VLEN / n
    for i in range(n):
        y = y0 + step * (i + 0.5)
        log_post(x + (0.02 if i % 2 else -0.02), y, LOG_H[i], r=0.13,
                 material=LOG if i % 2 == 0 else LOG_L)
    for sx in (-1, 1):
        for z in (0.72, 1.62):
            box('rail_v', (x + sx * 0.145, y0 + VLEN / 2, z),
                (0.06, VLEN, 0.15), TIMBER)

def door_leaf(hinge_x, y, width, height, sign, open_deg=0.0, planks=4):
    """One plank door leaf. sign=+1: leaf extends +X from hinge (left
    door); sign=-1 extends -X. open_deg swings it north (inward)."""
    a = math.radians(open_deg) * sign
    ca, sa = math.cos(a), math.sin(a)
    def place(lx, ly, z):
        # local: lx along leaf from hinge (signed), ly = depth offset
        return (hinge_x + lx * ca - ly * sa, y + lx * sa + ly * ca, z)
    pw = width / planks
    for i in range(planks):
        lx = sign * pw * (i + 0.5)
        box('door_plank', place(lx, 0, height / 2 + 0.04),
            (pw - 0.012, 0.09, height),
            WOOD if i % 2 == 0 else WOOD_L, (0, 0, a))
    # ledges + diagonal brace on the front (-Y local) face
    for z in (0.42, height - 0.38):
        box('door_ledge', place(sign * width / 2, -0.075, z),
            (width - 0.04, 0.05, 0.16), TIMBER, (0, 0, a))
    diag_len = math.hypot(width - 0.10, height - 1.0)
    ang = math.atan2(height - 1.0, width - 0.10)
    o = box('door_brace', place(sign * width / 2, -0.075, height / 2),
            (diag_len, 0.05, 0.12), TIMBER)
    # rotate about Y in leaf space, then swing about Z: compose manually
    from mathutils import Euler
    o.rotation_euler = (Euler((0, 0, a)).to_quaternion() @
                        Euler((0, -sign * ang, 0)).to_quaternion()).to_euler()
    # iron strap hinges + ring handle near the meeting stile
    for z in (0.42, height - 0.38):
        box('hinge', place(sign * 0.13, -0.11, z), (0.26, 0.03, 0.09),
            STEEL, (0, 0, a))
    hx, hy, _ = place(sign * (width - 0.11), -0.13, 0)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.085, minor_radius=0.022,
                                     major_segments=14, minor_segments=6,
                                     location=(hx, hy, height * 0.52),
                                     rotation=(math.radians(90), 0, a))
    ring = bpy.context.object; ring.name = 'ring'
    ring.data.materials.append(STEEL); reg(ring)
    ball('ring_mount', (hx, hy + 0.03, height * 0.52 + 0.09),
         (0.045, 0.045, 0.045), STEEL, 1)

def lantern(x, y, z):
    cyl('lamp_chain', (x, y, z + 0.16), 0.018, 0.18, TIMBER, verts=6)
    box('lamp', (x, y, z), (0.17, 0.17, 0.22), GLOW)
    cone('lamp_cap', (x, y, z + 0.16), 0.16, 0.03, 0.14, TIMBER, verts=4)

def stone_courses_front(cx, y_face, width, z0, z1, rows=7):
    """Proud masonry blocks on a south-facing wall face, clipped to width."""
    rh = (z1 - z0) / rows
    bw = 0.32
    lo, hi = cx - width / 2 + 0.015, cx + width / 2 - 0.015
    for r in range(rows):
        z = z0 + rh * (r + 0.5)
        x = lo - (bw / 2 if r % 2 else 0.0)
        k = 0
        while x < hi - 0.04:
            a, b = max(x, lo), min(x + bw - 0.035, hi)
            if b - a > 0.07:
                box('block', ((a + b) / 2, y_face, z),
                    (b - a, 0.035, rh - 0.04),
                    STONE_L if (r + k) % 3 else STONE)
            x += bw; k += 1

def stone_wall_h(cx=0.0, y=0.0, length=SEG):
    box('wall', (cx, y, STONE_H / 2), (length, 0.34, STONE_H), STONE)
    stone_courses_front(cx, y - 0.185, length, 0.06, STONE_H - 0.04)
    box('plinth', (cx, y, 0.14), (length, 0.44, 0.28), STONE_D)
    box('coping', (cx, y, STONE_H + 0.08), (length + 0.04, 0.46, 0.16), STONE_D)
    n = max(1, round(length / 0.32))
    for i in range(n):
        x = cx - length / 2 + (length / n) * (i + 0.5)
        box('merlon', (x, y, STONE_H + 0.33), (0.20, 0.38, 0.34), STONE_L)
        box('merlon_cap', (x, y, STONE_H + 0.53), (0.24, 0.42, 0.07), STONE_D)

def stone_wall_v(x=0.0, y0=0.0):
    yc = y0 + VLEN / 2
    box('wall_v', (x, yc, STONE_H / 2), (0.34, VLEN, STONE_H), STONE)
    box('plinth_v', (x, yc, 0.14), (0.44, VLEN, 0.28), STONE_D)
    box('coping_v', (x, yc, STONE_H + 0.08), (0.46, VLEN + 0.04, 0.16), STONE_D)
    # masonry on the visible south end face
    stone_courses_front(x, y0 - 0.185, 0.34, 0.06, STONE_H - 0.04)
    for i in range(3):
        y = y0 + (VLEN / 3) * (i + 0.5)
        box('merlon_v', (x, y, STONE_H + 0.33), (0.38, 0.20, 0.34), STONE_L)
        box('merlon_cap_v', (x, y, STONE_H + 0.53), (0.42, 0.24, 0.07), STONE_D)

# ---------------------------------------------------------------- builders
def build_palisade_h():
    palisade_run_h()

def build_palisade_v():
    palisade_run_v(y0=-VLEN / 2)

def build_palisade_corner():
    # Corner post at x=0 (~80% of sprite width); horizontal arm extends
    # WEST with log spacing matching palisade_h (overlaps the west
    # neighbour's logs exactly), vertical arm recedes NORTH from the
    # post so it aligns with palisade_v segments stacked above.
    for i, x in enumerate((-0.192, -0.384, -0.576, -0.768)):
        log_post(x, 0.0, LOG_H[i], material=LOG if i % 2 == 0 else LOG_L)
    for z in (0.72, 1.62):
        box('rail', (-0.407, -LOG_R - 0.015, z), (0.914, 0.06, 0.15), TIMBER)
    log_post(0.0, 0.0, 2.62, r=0.135, material=LOG)
    palisade_run_v(x=0.0, y0=0.06, n=5)
    # diagonal brace from corner post down the horizontal arm
    box('corner_brace', (-0.28, -0.16, 1.05), (0.09, 0.07, 1.55), TIMBER,
        (0, math.radians(32), 0))

def _gate_h(open_deg):
    for sx in (-1, 1):   # chunky gate posts with pointed caps
        box('gate_post', (sx * 0.40, 0, 1.30), (0.17, 0.22, 2.60), TIMBER)
        cone('post_cap', (sx * 0.40, 0, 2.72), 0.115, 0.02, 0.26, WOOD_L, verts=4)
        box('post_band', (sx * 0.40, -0.115, 2.02), (0.19, 0.03, 0.10), STEEL)
        box('post_band2', (sx * 0.40, -0.115, 0.55), (0.19, 0.03, 0.10), STEEL)
    # lintel beam across the top, ends proud of the posts
    box('lintel', (0, 0, 2.42), (0.98, 0.16, 0.20), TIMBER)
    box('lintel_peg_l', (-0.40, -0.10, 2.42), (0.07, 0.05, 0.07), WOOD_L)
    box('lintel_peg_r', (0.40, -0.10, 2.42), (0.07, 0.05, 0.07), WOOD_L)
    door_leaf(-0.315, 0, 0.315, 2.08, +1, open_deg)
    door_leaf(0.315, 0, 0.315, 2.08, -1, open_deg)

def build_gate_h():
    _gate_h(0)

def build_gate_h_open():
    _gate_h(55)

def build_gate_v():
    # posts at south/north ends, doors in the YZ plane (edge-on),
    # lintel receding north, banner + lantern mark the gate
    for y in (-VLEN / 2 + 0.09, VLEN / 2 - 0.09):
        box('gate_post_v', (0, y, 1.30), (0.24, 0.19, 2.60), TIMBER)
        cone('post_cap_v', (0, y, 2.72), 0.17, 0.02, 0.26, WOOD_L, verts=4)
    box('lintel_v', (0, 0, 2.42), (0.18, VLEN + 0.06, 0.20), TIMBER)
    # door leaves: south leaf + north leaf, plank edges on the flanks
    for i in range(6):
        y = -0.45 + i * 0.18
        box('door_plank_v', (0, y, 1.08), (0.10, 0.165, 2.08),
            WOOD if i % 2 == 0 else WOOD_L)
    for sx in (-1, 1):   # ledges visible as flank strips
        for z in (0.42, 1.70):
            box('door_ledge_v', (sx * 0.075, 0, z), (0.05, 1.02, 0.16), TIMBER)
    banner('gate_banner', (0, -VLEN / 2 - 0.06, 2.30), 0.34, 0.72, RED)

def build_stonewall_h():
    stone_wall_h()

def build_stonewall_v():
    stone_wall_v(y0=-VLEN / 2)

def build_stonewall_corner():
    # Corner pier at x=0 (~74% of sprite width); wall arm WEST,
    # wall arm NORTH aligned with stonewall_v segments above.
    stone_wall_h(cx=-0.46, length=0.80)
    box('corner_pier', (0, 0, 1.52), (0.46, 0.46, 3.05), STONE)
    stone_courses_front(0, -0.245, 0.46, 0.06, 2.95)
    box('pier_plinth', (0, 0, 0.14), (0.54, 0.54, 0.28), STONE_D)
    box('pier_coping', (0, 0, 3.12), (0.54, 0.54, 0.15), STONE_D)
    cone('pier_cap', (0, 0, 3.42), 0.38, 0.04, 0.46, ROOF_R, (0, 0, math.radians(45)), verts=4)
    ball('pier_finial', (0, 0, 3.70), (0.07, 0.07, 0.07), GOLD_B, 1)
    stone_wall_v(x=0.0, y0=0.10)

def _stonegate_h(open_deg):
    for sx in (-1, 1):   # stone piers with masonry + caps
        box('pier', (sx * 0.36, 0, 1.50), (0.26, 0.44, 3.00), STONE)
        stone_courses_front(sx * 0.36, -0.235, 0.26, 0.06, 2.92, rows=8)
        box('pier_plinth', (sx * 0.36, 0, 0.14), (0.34, 0.52, 0.28), STONE_D)
        box('pier_coping', (sx * 0.36, 0, 3.07), (0.36, 0.54, 0.15), STONE_D)
        box('pier_merlon', (sx * 0.36, 0, 3.30), (0.22, 0.40, 0.32), STONE_L)
    # stone lintel / arch band over the opening with keystone
    box('arch_band', (0, 0, 2.72), (0.98, 0.46, 0.42), STONE_L)
    box('arch_trim', (0, -0.24, 2.52), (0.98, 0.04, 0.10), STONE_D)
    box('keystone', (0, -0.25, 2.72), (0.16, 0.06, 0.52), STONE_D)
    for i in range(5):   # voussoir ticks on the band
        if i == 2:
            continue
        box('voussoir', (-0.36 + i * 0.18, -0.24, 2.72), (0.035, 0.04, 0.36),
            STONE_D)
    door_leaf(-0.235, 0, 0.235, 2.42, +1, open_deg, planks=3)
    door_leaf(0.235, 0, 0.235, 2.42, -1, open_deg, planks=3)
    banner('gate_banner', (0, -0.30, 3.06), 0.30, 0.60, RED)

def build_stonegate_h():
    _stonegate_h(0)

def build_stonegate_h_open():
    _stonegate_h(55)

def build_stonegate_v():
    for y in (-VLEN / 2 + 0.13, VLEN / 2 - 0.13):
        box('pier_v', (0, y, 1.50), (0.46, 0.28, 3.00), STONE)
        box('pier_plinth_v', (0, y, 0.14), (0.54, 0.36, 0.28), STONE_D)
        box('pier_coping_v', (0, y, 3.07), (0.56, 0.38, 0.15), STONE_D)
        box('pier_merlon_v', (0, y, 3.30), (0.40, 0.22, 0.32), STONE_L)
    stone_courses_front(0, -VLEN / 2 - 0.035, 0.46, 0.06, 2.92, rows=8)
    box('arch_band_v', (0, 0, 2.72), (0.48, VLEN, 0.42), STONE_L)
    box('arch_trim_v', (0, -VLEN / 2 - 0.02, 2.52), (0.50, 0.04, 0.10), STONE_D)
    for i in range(6):
        y = -0.45 + i * 0.18
        box('door_plank_v', (0, y, 1.25), (0.10, 0.165, 2.42),
            WOOD if i % 2 == 0 else WOOD_L)
    for sx in (-1, 1):
        for z in (0.42, 2.04):
            box('door_ledge_v', (sx * 0.075, 0, z), (0.05, 1.02, 0.16), TIMBER)
    banner('gate_banner', (0, -VLEN / 2 - 0.10, 2.98), 0.36, 0.78, RED)

# name -> (builder, cam_target_y, cam_target_z)  [ortho 4.27 = ~120px/unit
# raw at 512px, matching make_world's raw px/unit so outlines land ~1px]
ORTHO = 4.27
SPRITE_DEFS = {
    'palisade_h':       (build_palisade_h,       0.0, 1.15),
    'palisade_v':       (build_palisade_v,       0.0, 1.55),
    'palisade_corner':  (build_palisade_corner,  0.35, 1.55),
    'gate_h':           (build_gate_h,           0.0, 1.25),
    'gate_h_open':      (build_gate_h_open,      0.15, 1.25),
    'gate_v':           (build_gate_v,           0.0, 1.55),
    'stonewall_h':      (build_stonewall_h,      0.0, 1.50),
    'stonewall_v':      (build_stonewall_v,       0.0, 1.85),
    'stonewall_corner': (build_stonewall_corner, 0.35, 1.85),
    'stonegate_h':      (build_stonegate_h,      0.0, 1.60),
    'stonegate_h_open': (build_stonegate_h_open, 0.15, 1.60),
    'stonegate_v':      (build_stonegate_v,      0.0, 1.85),
}

only = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
groups = {}
for name, (builder, _ty, _tz) in SPRITE_DEFS.items():
    if only and name not in only:
        continue
    CUR.clear()
    builder()
    groups[name] = list(CUR)

for name, objs in groups.items():
    for other, oobjs in groups.items():
        for o in oobjs:
            o.hide_render = (other != name)
    _b, ty, tz = SPRITE_DEFS[name]
    sc.render.resolution_x = 512
    sc.render.resolution_y = 512
    set_cam((0, ty, tz), ORTHO)
    sc.render.filepath = os.path.join(RAW, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', name)

# ---------------------------------------------------------------- PIL post-pass
POST = r'''
import os, sys
from PIL import Image, ImageDraw, ImageFont
ROOT, RAW, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
NAMES = __NAMES__
PXU = 58.0            # final px per Blender unit
PX_TILE = PXU * 0.96  # 0.96 units = 1 tile -> draw width = w / PX_TILE
RAW_PXU = 512 / 4.27  # raw render px per unit
os.makedirs(OUT, exist_ok=True)
final = {}
for name in NAMES:
    raw = os.path.join(RAW, name + '.png')
    if not os.path.exists(raw):
        print('skip (no raw)', name); continue
    im = Image.open(raw).convert('RGBA')
    bbox = im.getchannel('A').getbbox()
    im = im.crop(bbox)
    fw = max(8, round(im.width / RAW_PXU * PXU))
    fh = max(8, round(im.height / RAW_PXU * PXU))
    im = im.resize((fw, fh), Image.LANCZOS)
    pad = 2
    canvas = Image.new('RGBA', (fw + pad*2, fh + pad*2), (0,0,0,0))
    canvas.alpha_composite(im, (pad, pad))
    im = canvas
    alpha = im.getchannel('A')
    q = im.convert('RGB').quantize(colors=40, method=Image.MEDIANCUT)
    im = q.convert('RGB').convert('RGBA')
    im.putalpha(alpha)
    path = os.path.join(OUT, name + '.png')
    im.save(path, optimize=True)
    final[name] = im
    # audit: transparent base pad below lowest opaque pixel
    bb = im.getchannel('A').getbbox()
    base_pad = im.height - bb[3]
    print('%s %dx%d %d bytes draw_w=%.3f tiles base_pad=%dpx (%.1f%%)'
          % (name, im.width, im.height, os.path.getsize(path),
             im.width / PX_TILE, base_pad, 100.0 * base_pad / im.height))
# ---- contact sheet: large cells + phone strip + assembled runs
names = [n for n in NAMES if n in final]
if len(names) == len(NAMES):
    try:
        font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 20)
        small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 14)
    except Exception:
        font = small = ImageFont.load_default()
    TILE = 28  # phone-ish tile px
    def draw_at(sheet, dr, name, cx, base_y, tile_px):
        im = final[name]
        w = round(im.width / PX_TILE * tile_px)
        h = round(im.height * w / im.width)
        disp = im.resize((w, h), Image.LANCZOS)
        sheet.paste(disp, (round(cx - w/2), round(base_y - h)), disp)
        return w, h
    cols, cell_w, cell_h = 4, 300, 340
    rows = (len(names) + cols - 1) // cols
    demo_h, phone_h = 430, 230
    W = cols * cell_w
    H = rows * cell_h + demo_h + phone_h + 40
    sheet = Image.new('RGB', (W, H), (0x5e, 0xa3, 0x46))
    dr = ImageDraw.Draw(sheet)
    for ty in range(0, H, 54):
        for tx in range(0, W, 54):
            if (tx//54 + ty//54) % 2:
                dr.rectangle([tx, ty, tx+53, ty+53], fill=(0x61, 0xa5, 0x49))
    for i, name in enumerate(names):
        cx = (i % cols) * cell_w + cell_w // 2
        base = (i // cols) * cell_h + cell_h - 36
        im = final[name]
        disp_w = min(230, round(im.width * 2.6), round(272 * im.width / im.height))
        disp = im.resize((disp_w, round(im.height*disp_w/im.width)), Image.LANCZOS)
        dr.ellipse([cx-disp_w*0.42, base-9, cx+disp_w*0.42, base+11], fill=(46,84,34))
        sheet.paste(disp, (cx - disp.width//2, base - disp.height), disp)
        dr.text((cx, base + 8), name, fill=(255,255,255), font=font, anchor='ma',
                stroke_width=2, stroke_fill=(30,50,20))
    # assembled runs at 56px tile (2x phone): palisade run + gate + corner
    # turning north; stone run + stonegate + corner turning north.
    y0 = rows * cell_h + 10
    dr.text((14, y0), 'ASSEMBLED (tile=56px):', fill=(255,255,255), font=font,
            stroke_width=2, stroke_fill=(30,50,20))
    T = 56
    base = y0 + demo_h - 30
    # north-going arms first (painter order), then the east-west row
    for k in (3, 2, 1):
        draw_at(sheet, dr, 'palisade_v', 90 + 4.5*T, base - k*T, T)
        draw_at(sheet, dr, 'stonewall_v', 90 + 9.5*T, base - k*T, T)
    ANCHOR = {'palisade_corner': 0.80, 'stonewall_corner': 0.74}
    def draw_tile(name, tile_cx, base_y, T):
        im = final[name]
        w = im.width / PX_TILE * T
        cx = tile_cx + (0.5 - ANCHOR.get(name, 0.5)) * w
        draw_at(sheet, dr, name, cx, base_y, T)
    run = ['palisade_h','palisade_h','gate_h','palisade_h','palisade_corner']
    for i, n in enumerate(run):
        draw_tile(n, 90 + (i + 0.5)*T, base, T)
    run2 = ['stonewall_h','stonegate_h','stonewall_h','stonewall_corner']
    for i, n in enumerate(run2):
        draw_tile(n, 90 + (6.5 + i)*T, base, T)
    dr.line([60, base, W-40, base], fill=(255,255,255), width=1)
    # phone strip: every sprite at tile=28px
    y1 = y0 + demo_h + 6
    dr.text((14, y1), 'PHONE SIZE (tile=28px):', fill=(255,255,255), font=font,
            stroke_width=2, stroke_fill=(30,50,20))
    x, base = 40, H - 34
    for name in names:
        im = final[name]
        w = max(6, round(im.width / PX_TILE * TILE))
        h = round(im.height * w / im.width)
        disp = im.resize((w, h), Image.LANCZOS)
        sheet.paste(disp, (x, base - h), disp)
        dr.text((x + w//2, base + 6), name.replace('palisade','pal').replace('stonewall','stw').replace('stonegate','stg'), fill=(255,255,255),
                font=small, anchor='ma', stroke_width=2, stroke_fill=(30,50,20))
        x += w + 58
    out = os.path.join(ROOT, 'shots', 'visual-v14', 'walls-contact.png')
    sheet.save(out, optimize=True)
    print('contact', out, sheet.size, os.path.getsize(out), 'bytes')
'''
post_path = os.path.join(RAW, '_post.py')
with open(post_path, 'w') as f:
    f.write(POST.replace('__NAMES__', repr(list(SPRITE_DEFS))))
py = shutil.which('python3') or 'python3'
r = subprocess.run([py, post_path, ROOT, RAW, SPRITES])
print('post-pass exit', r.returncode)
