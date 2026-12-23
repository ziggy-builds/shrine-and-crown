#!/usr/bin/env python3
"""SHRINE & CROWN — production WORLD sprites (visual pass v1.1).

Renders townhall, house, house2, shrine, watchtower, farm, tree, tree2,
pine, rock, iron, gold as transparent PNGs in assets/sprites/, plus a
contact sheet at shots/visual-v11/world-contact.png.

Style (from shots/visual-poc/scripts/house_render.py): Cycles Toon BSDF +
Freestyle outline, orthographic camera at 52 deg elevation, azimuth 0
(front = -Y, matching the tile grid), warm sun, saturated storybook
palette, transparent background, no baked ground shadow. Anchor: object
base at the bottom of the image, centred horizontally, small padding.

Run:  blender -b --python blender/make_world.py
Raw 512px renders land in shots/visual-v11/raw/; a PIL post-pass
(system python3) crops to the alpha bbox, downscales to ~2.5x display
size and palette-quantizes into assets/sprites/.
"""
import bpy, math, os, random, shutil, subprocess, sys
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPRITES = os.path.join(ROOT, "assets", "sprites")
RAW = os.path.join(ROOT, "shots", "visual-v11", "raw")
os.makedirs(SPRITES, exist_ok=True)
os.makedirs(RAW, exist_ok=True)

# ---------------------------------------------------------------- scene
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

PLASTER  = mat('plaster',  (0.93, 0.82, 0.62))
PLASTER2 = mat('plaster2', (0.96, 0.88, 0.72))
TIMBER   = mat('timber',   (0.32, 0.19, 0.09))
WOOD     = mat('wood',     (0.52, 0.35, 0.18))
WOOD_L   = mat('wood_l',   (0.64, 0.45, 0.24))
STONE    = mat('stone',    (0.40, 0.42, 0.46))
STONE_L  = mat('stone_l',  (0.52, 0.54, 0.57))
STONE_D  = mat('stone_d',  (0.27, 0.29, 0.33))
ROOF_R   = mat('roof_r',   (0.42, 0.11, 0.07))   # house red
ROOF_R2  = mat('roof_r2',  (0.52, 0.16, 0.10))
ROOF_B   = mat('roof_b',   (0.07, 0.17, 0.40))   # slate blue
ROOF_B2  = mat('roof_b2',  (0.11, 0.24, 0.50))
ROOF_T   = mat('roof_t',   (0.03, 0.27, 0.30))   # shrine teal
ROOF_T2  = mat('roof_t2',  (0.05, 0.36, 0.37))
ROOF_R_D = mat('roof_r_d', (0.30, 0.07, 0.05))
ROOF_B_D = mat('roof_b_d', (0.04, 0.10, 0.28))
ROOF_T_D = mat('roof_t_d', (0.02, 0.18, 0.20))
ROCK_M   = mat('rock_m',   (0.36, 0.38, 0.42))
ROCK_L   = mat('rock_l',   (0.48, 0.50, 0.54))
ROCK_D   = mat('rock_d',   (0.26, 0.28, 0.32))
GLOW     = mat('glow',     (1.00, 0.72, 0.28), emit=(1.0, 0.60, 0.16))
FLAME    = mat('flame',    (1.00, 0.45, 0.08), emit=(1.0, 0.42, 0.05), emit_strength=2.0)
ORB      = mat('orb',      (0.45, 0.85, 1.00), emit=(0.35, 0.75, 1.0), emit_strength=1.8)
RED      = mat('red',      (0.62, 0.08, 0.10))
PURPLE   = mat('purple',   (0.34, 0.14, 0.48))
GOLD     = mat('gold',     (0.95, 0.66, 0.10), emit=(0.55, 0.34, 0.02), emit_strength=0.7)
GOLD_B   = mat('gold_b',   (1.00, 0.78, 0.18), emit=(0.70, 0.45, 0.03), emit_strength=0.9)
IRON_C   = mat('iron_c',   (0.68, 0.30, 0.12), emit=(0.30, 0.10, 0.02), emit_strength=0.5)
RUST     = mat('rust',     (0.48, 0.22, 0.10))
LEAF     = mat('leaf',     (0.08, 0.34, 0.11))
LEAF2    = mat('leaf2',    (0.14, 0.46, 0.15))
LEAF3    = mat('leaf3',    (0.05, 0.27, 0.09))
LEAF_Y   = mat('leaf_y',   (0.30, 0.52, 0.10))
PINE_M   = mat('pine',     (0.04, 0.30, 0.16))
PINE2    = mat('pine2',    (0.07, 0.38, 0.19))
APPLE    = mat('apple',    (0.82, 0.12, 0.10))
SOIL     = mat('soil',     (0.38, 0.25, 0.14))
SOIL_D   = mat('soil_d',   (0.27, 0.17, 0.10))
CROP     = mat('crop',     (0.16, 0.52, 0.10))
CROP_L   = mat('crop_l',   (0.30, 0.62, 0.14))
WHEAT    = mat('wheat',    (0.88, 0.62, 0.14))
HAY      = mat('hay',      (0.80, 0.58, 0.22))
MOSS     = mat('moss',     (0.18, 0.46, 0.16))
WHITE    = mat('white',    (0.95, 0.93, 0.88))
SKIN     = mat('skin',     (0.92, 0.68, 0.46))
SHIRT    = mat('shirt',    (0.14, 0.32, 0.62))

# ---------------------------------------------------------------- primitives
CUR = []          # objects of the sprite currently being built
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

def ball(name, loc, scale, material, subdiv=2, jitter=0.0, seed=1):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=1.0, location=loc)
    o = bpy.context.object; o.name = name; o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if jitter:
        rnd = random.Random(seed)
        for v in o.data.vertices:
            f = 1.0 + rnd.uniform(-jitter, jitter)
            v.co = (v.co.x * f, v.co.y * f, v.co.z * f)
        o.data.update()
    if material: o.data.materials.append(material)
    for p in o.data.polygons: p.use_smooth = False   # faceted toon look
    return reg(o)

def mesh_obj(name, loc, verts, faces, material, rot=(0, 0, 0)):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    o.location = loc; o.rotation_euler = rot
    if material: o.data.materials.append(material)
    return reg(o)

def prism_x(name, loc, w_, d_, h, material):
    """Pitched roof, ridge along X. loc = centre of the base rectangle."""
    hw, hd = w_ / 2, d_ / 2
    verts = [(-hw,-hd,0),(hw,-hd,0),(hw,hd,0),(-hw,hd,0),(-hw,0,h),(hw,0,h)]
    faces = [(0,1,5,4),(3,2,5,4),(0,4,3),(1,2,5),(0,3,2,1)]
    return mesh_obj(name, loc, verts, faces, material)

def prism_y(name, loc, w_, d_, h, material):
    """Pitched roof, ridge along Y (gable faces front)."""
    hw, hd = w_ / 2, d_ / 2
    verts = [(-hw,-hd,0),(hw,-hd,0),(hw,hd,0),(-hw,hd,0),(0,-hd,h),(0,hd,h)]
    faces = [(0,4,5,3),(1,2,5,4),(0,1,4),(3,5,2),(0,3,2,1)]
    return mesh_obj(name, loc, verts, faces, material)

def frustum(name, loc, w_bot, w_top, d_bot, d_top, h, material):
    """Tapered box; loc = centre of base."""
    hb, ht, db, dt = w_bot/2, w_top/2, d_bot/2, d_top/2
    verts = [(-hb,-db,0),(hb,-db,0),(hb,db,0),(-hb,db,0),
             (-ht,-dt,h),(ht,-dt,h),(ht,dt,h),(-ht,dt,h)]
    faces = [(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7),(4,5,6,7),(0,3,2,1)]
    return mesh_obj(name, loc, verts, faces, material)

def crystal(name, loc, r, h, material, rot=(0, 0, 0)):
    """Elongated octahedron — ore crystal."""
    verts = [(r,0,0),(0,r,0),(-r,0,0),(0,-r,0),(0,0,h*0.62),(0,0,-h*0.38)]
    faces = [(0,1,4),(1,2,4),(2,3,4),(3,0,4),(1,0,5),(2,1,5),(3,2,5),(0,3,5)]
    return mesh_obj(name, loc, verts, faces, material, rot)

def banner(name, loc, w_, h, material, emblem=GOLD):
    """Hanging banner with a V notch, front = -Y. loc = top centre."""
    hw, t = w_ / 2, 0.035
    pts = [(-hw,0),(hw,0),(hw,-h),(0,-h*0.78),(-hw,-h)]
    verts = [(x,-t,z) for x,z in pts] + [(x,t,z) for x,z in pts]
    faces = [(4,3,2,1,0),(5,6,7,8,9)]
    for i in range(5):
        j = (i + 1) % 5
        faces.append((i,j,j+5,i+5))
    o = mesh_obj(name, loc, verts, faces, material)
    # gold diamond emblem
    box(name+'_emblem', (loc[0], loc[1]-0.05, loc[2]-h*0.38),
        (w_*0.34, 0.03, w_*0.34), emblem, (0, math.radians(45), 0))
    cyl(name+'_rod', (loc[0], loc[1], loc[2]+0.02), 0.03, w_+0.16, TIMBER,
        (0, math.radians(90), 0), verts=8)
    return o

def flag(name, loc, w_, h, material):
    """Triangular pennant flying +X from a pole top at loc."""
    t = 0.02
    pts = [(0,0),(w_,-h*0.5),(0,-h)]
    verts = [(x,-t,z) for x,z in pts] + [(x,t,z) for x,z in pts]
    faces = [(2,1,0),(3,4,5),(0,1,4,3),(1,2,5,4),(2,0,3,5)]
    return mesh_obj(name, loc, verts, faces, material)

# ---------------------------------------------------------------- shared details
def window(x, y, z, w_=0.5, h=0.55, glow=GLOW):
    box('win_frame', (x, y, z), (w_+0.14, 0.10, h+0.14), TIMBER)
    box('win_glow',  (x, y-0.03, z), (w_, 0.08, h), glow)
    box('win_cv', (x, y-0.07, z), (0.06, 0.05, h), TIMBER)
    box('win_ch', (x, y-0.07, z), (w_, 0.05, 0.06), TIMBER)
    box('win_sill', (x, y-0.05, z-h/2-0.10), (w_+0.24, 0.16, 0.09), WOOD)

def round_window(x, y, z, r=0.26):
    cyl('rwin_frame', (x, y, z), r+0.08, 0.10, TIMBER, (math.radians(90),0,0), verts=16)
    cyl('rwin_glow',  (x, y-0.03, z), r, 0.08, GLOW, (math.radians(90),0,0), verts=16)
    box('rwin_cv', (x, y-0.07, z), (0.06, 0.05, r*2), TIMBER)
    box('rwin_ch', (x, y-0.07, z), (r*2, 0.05, 0.06), TIMBER)

def door(x, y, z_base, w_=0.56, h=1.05, material=WOOD):
    box('door_frame', (x, y+0.02, z_base+h/2), (w_+0.18, 0.10, h+0.10), TIMBER)
    box('door', (x, y-0.02, z_base+h/2), (w_, 0.09, h), material)
    cyl('door_arch', (x, y-0.02, z_base+h), w_/2, 0.09, material,
        (math.radians(90),0,0), verts=16)
    box('door_plank', (x, y-0.08, z_base+h/2), (0.05, 0.04, h*0.92), TIMBER)
    ball('knob', (x+w_*0.32, y-0.10, z_base+h*0.48), (0.05,0.05,0.05), GOLD, 1)

def timber_front(w_, y, z0, z1, studs=()):
    """Corner posts + top/bottom beams + studs on a front wall at depth y."""
    for sx in (-w_/2+0.09, w_/2-0.09):
        box('post', (sx, y, (z0+z1)/2), (0.17, 0.14, z1-z0), TIMBER)
    box('beam_t', (0, y, z1-0.08), (w_+0.06, 0.14, 0.17), TIMBER)
    box('beam_b', (0, y, z0+0.09), (w_+0.06, 0.14, 0.15), TIMBER)
    for sx in studs:
        box('stud', (sx, y, (z0+z1)/2), (0.13, 0.12, z1-z0-0.2), TIMBER)

def shingles_front(w_, y_front, z_base, depth, height, mats, rows=4):
    """Shingle rows on the front slope of a ridge-along-X roof."""
    slope = math.atan2(height, depth/2)
    for i in range(rows):
        t = (i + 0.5) / rows
        y = y_front + t * (depth/2)
        z = z_base + t * height
        box('shingle', (0, y-0.035, z+0.045), (w_-0.02, depth/2/rows+0.18, 0.055),
            mats[i % 2], (slope, 0, 0))
        if len(mats) > 2:      # vertical tile seams, staggered per row
            off = 0.24 if i % 2 else 0.0
            sx = -w_/2 + 0.48 + off
            while sx < w_/2 - 0.2:
                box('tile_seam', (sx, y-0.045, z+0.055),
                    (0.035, depth/2/rows+0.14, 0.06), mats[2], (slope, 0, 0))
                sx += 0.48

def roof_x(w_, d_, z_base, height, mats, ridge_mat=TIMBER, rows=4):
    prism_x('roof', (0, 0, z_base), w_, d_, height, mats[0])
    shingles_front(w_, -d_/2, z_base, d_, height, mats, rows)
    box('ridge', (0, 0, z_base+height+0.03), (w_+0.06, 0.20, 0.13), ridge_mat)
    # eave beam under the front lip so the facade reads as sheltered, not hidden
    box('eave', (0, -d_/2+0.02, z_base-0.05), (w_, 0.16, 0.14), TIMBER)

def dormer(x, y_front, z_base, roof_mat, wall=PLASTER, w_=0.62, h=0.64):
    box('dormer_body', (x, y_front+0.28, z_base+h/2), (w_, 0.56, h), wall)
    box('dormer_trim', (x, y_front-0.01, z_base+h/2), (w_+0.10, 0.06, h+0.06), TIMBER)
    window(x, y_front-0.04, z_base+h/2, w_*0.52, h*0.55)
    prism_y('dormer_cap', (x, y_front+0.28, z_base+h), w_+0.26, 0.80, 0.38, roof_mat)
    box('dormer_ridge', (x, y_front+0.28, z_base+h+0.40), (0.12, 0.84, 0.09), TIMBER)

def chimney(x, y, z_base, h=0.95):
    box('chimney', (x, y, z_base+h/2), (0.34, 0.34, h), STONE)
    box('chimney_band', (x, y, z_base+h*0.62), (0.40, 0.40, 0.10), STONE_D)
    box('chimney_cap', (x, y, z_base+h+0.05), (0.46, 0.46, 0.12), STONE_D)

def barrel(x, y):
    cyl('barrel', (x, y, 0.31), 0.25, 0.62, WOOD, verts=12)
    cyl('barrel_band', (x, y, 0.46), 0.265, 0.07, TIMBER, verts=12)
    cyl('barrel_band2', (x, y, 0.16), 0.265, 0.07, TIMBER, verts=12)

def crate(x, y, s=0.5, ang=16):
    box('crate', (x, y, s/2), (s, s, s), WOOD_L, (0, 0, math.radians(ang)))
    box('crate_lid', (x, y, s+0.02), (s*1.04, s*1.04, 0.07), WOOD,
        (0, 0, math.radians(ang)))

# ---------------------------------------------------------------- builders
def build_house():
    box('foundation', (0,0,0.15), (2.55,1.50,0.30), STONE_D)
    box('walls', (0,0,1.22), (2.35,1.30,1.85), PLASTER)
    timber_front(2.35, -0.66, 0.30, 2.15, studs=(-0.02,))
    box('diag_l', (-0.82,-0.67,1.72), (0.11,0.10,0.72), TIMBER, (0,math.radians(38),0))
    box('diag_r', (0.95,-0.67,0.68), (0.11,0.10,0.62), TIMBER, (0,math.radians(-38),0))
    roof_x(2.9, 1.78, 2.15, 1.02, (ROOF_R, ROOF_R2, ROOF_R_D), rows=4)
    dormer(-0.55, -0.86, 2.24, ROOF_R)
    chimney(0.82, 0.28, 2.55, 0.92)
    door(-0.55, -0.68, 0.30)
    window(0.58, -0.68, 1.38, 0.52, 0.60)
    box('flowerbox', (0.58,-0.79,0.98), (0.62,0.18,0.15), WOOD)
    for fx in (-0.19, 0, 0.19):
        ball('flower', (0.58+fx,-0.80,1.11), (0.075,0.075,0.075), APPLE, 1)
        ball('flower_leaf', (0.58+fx+0.07,-0.77,1.06), (0.06,0.06,0.06), LEAF2, 1)
    box('step', (-0.55,-0.92,0.10), (0.85,0.38,0.20), STONE)
    barrel(1.40, -0.72)
    crate(-1.40, -0.70)

def build_house2():
    """Gable-front variant: steep slate-blue roof, round gable window."""
    box('foundation', (0,0,0.15), (2.35,1.55,0.30), STONE)
    box('walls', (0,0,1.15), (2.15,1.35,1.70), PLASTER2)
    timber_front(2.15, -0.68, 0.30, 2.00, studs=(-0.62, 0.62))
    # gable triangle (plaster, flush with roof front) + roof prism ridge along Y
    hw = 1.075
    mesh_obj('gable', (0,-0.66,2.00),
             [(-hw,0,0),(hw,0,0),(0,0,1.05),(-hw,0.10,0),(hw,0.10,0),(0,0.10,1.05)],
             [(0,1,2),(5,4,3),(0,3,4,1),(1,4,5,2),(2,5,3,0)], PLASTER2)
    prism_y('roof', (0,0.12,2.00), 2.62, 1.52, 1.18, ROOF_B)
    box('ridge', (0,0.12,3.22), (0.18,1.60,0.13), TIMBER)
    for side in (-1, 1):      # eave boards along the slope feet
        box('eave_side', (side*1.32, 0.12, 1.97), (0.12, 1.58, 0.14), TIMBER)
    # bargeboards along the front gable edges
    for side in (-1, 1):
        box('barge', (side*0.66,-0.70,2.56), (0.13,0.09,1.72), TIMBER,
            (0, side*math.radians(48), 0))
    round_window(0, -0.72, 2.48, 0.23)
    chimney(-0.72, 0.42, 2.35, 0.9)
    door(0, -0.70, 0.30, 0.58, 1.08, material=TIMBER)
    window(-0.68, -0.70, 1.28, 0.42, 0.50)
    window(0.68, -0.70, 1.28, 0.42, 0.50)
    # little porch awning over the door
    box('awning', (0,-0.88,1.70), (0.92,0.42,0.07), ROOF_B2, (math.radians(28),0,0))
    box('step', (0,-0.96,0.10), (0.9,0.42,0.20), STONE_L)
    barrel(-1.36, -0.72)
    ball('bush', (1.30,-0.70,0.34), (0.36,0.32,0.34), LEAF2, 2, jitter=0.14, seed=7)
    ball('bush2', (1.02,-0.82,0.24), (0.26,0.24,0.24), LEAF, 2, jitter=0.14, seed=8)

def build_townhall():
    box('foundation', (0,0,0.16), (3.55,1.62,0.32), STONE_D)
    box('ground', (0,0,0.82), (3.35,1.42,1.02), STONE)          # stone ground floor
    box('upper', (0,0,1.95), (3.45,1.48,1.25), PLASTER)          # timber upper floor
    timber_front(3.45, -0.75, 1.33, 2.58, studs=(-1.15,-0.38,0.38,1.15))
    box('beam_mid', (0,-0.76,1.33), (3.52,0.16,0.18), TIMBER)
    for sx in (-1.62, 1.62):                                      # stone corner quoins
        box('quoin', (sx,-0.69,0.82), (0.30,0.14,1.02), STONE_L)
    roof_x(3.95, 1.98, 2.58, 1.12, (ROOF_B, ROOF_B2, ROOF_B_D), rows=4)
    dormer(-1.30, -0.96, 2.74, ROOF_B)
    dormer(1.30, -0.96, 2.74, ROOF_B)
    chimney(-1.58, 0.42, 3.05, 0.80)
    chimney(1.58, 0.42, 3.05, 0.80)
    # central bell gable rising in front of the ridge
    box('bell_base', (0,-0.36,3.05), (0.95,0.80,1.15), PLASTER)
    timber_front(0.95, -0.77, 2.55, 3.62)
    box('bell_arch', (0,-0.78,3.22), (0.52,0.10,0.72), TIMBER)
    cone('bell', (0,-0.83,3.16), 0.21, 0.09, 0.42, GOLD_B, verts=12)
    ball('bell_clapper', (0,-0.83,2.92), (0.07,0.07,0.07), GOLD, 1)
    frustum('bell_cap', (0,-0.28,3.64), 1.08, 0.10, 0.88, 0.10, 0.72, ROOF_R)
    cyl('finial_pole', (0,-0.28,4.54), 0.035, 0.42, TIMBER, verts=8)
    ball('finial', (0,-0.28,4.46), (0.09,0.09,0.09), GOLD_B, 1)
    flag('flag', (0.03,-0.28,4.74), 0.55, 0.32, RED)
    # grand double door + steps
    door(-0.27, -0.73, 0.32, 0.5, 1.0, material=TIMBER)
    door(0.27, -0.73, 0.32, 0.5, 1.0, material=TIMBER)
    box('door_lintel', (0,-0.78,1.52), (1.35,0.14,0.20), WOOD)
    ball('crest', (0,-0.86,1.52), (0.13,0.05,0.13), GOLD_B, 1)
    box('step1', (0,-0.94,0.13), (1.45,0.34,0.26), STONE)
    box('step2', (0,-1.18,0.06), (1.65,0.32,0.12), STONE_D)
    window(-1.18, -0.73, 0.88, 0.46, 0.52)
    window(1.18, -0.73, 0.88, 0.46, 0.52)
    for wx in (-1.38, -0.55, 0, 0.55, 1.38):
        window(wx, -0.77, 2.02, 0.42, 0.52)
    banner('banner_l', (-0.95,-0.86,2.50), 0.44, 1.02, RED)
    banner('banner_r', (0.95,-0.86,2.50), 0.44, 1.02, RED)
    for sx in (-1.98, 1.98):                                      # lantern posts
        cyl('lamp_post', (sx,-0.85,0.55), 0.05, 1.1, TIMBER, verts=8)
        box('lamp', (sx,-0.85,1.22), (0.24,0.24,0.30), GLOW)
        frustum('lamp_cap', (sx,-0.85,1.37), 0.38, 0.05, 0.38, 0.05, 0.22, TIMBER)

def build_shrine():
    box('platform2', (0,0,0.09), (2.85,1.90,0.18), STONE_D)
    box('platform', (0,0,0.27), (2.55,1.68,0.20), STONE)
    box('step', (0,-1.06,0.08), (1.15,0.38,0.16), STONE_L)
    # back wall with arched niche
    box('backwall', (0,0.58,1.42), (2.25,0.26,2.10), PLASTER2)
    box('niche', (0,0.42,1.50), (0.85,0.14,1.55), PURPLE)
    cyl('niche_arch', (0,0.42,2.27), 0.425, 0.14, PURPLE, (math.radians(90),0,0), verts=16)
    box('niche_trim', (0,0.38,0.74), (1.0,0.12,0.14), GOLD)
    # columns (front pair carries the roof visually, back pair at the wall)
    for sx in (-1.02, 1.02):
        for sy in (-0.60, 0.42):
            cyl('column', (sx,sy,1.44), 0.155, 2.05, STONE_L, verts=12)
            box('capital', (sx,sy,2.52), (0.44,0.44,0.16), GOLD)
            box('col_base', (sx,sy,0.45), (0.42,0.42,0.16), STONE_D)
    box('entablature', (0,0,2.68), (2.7,1.72,0.20), STONE_L)
    box('frieze', (0,-0.87,2.68), (2.7,0.08,0.20), PURPLE)
    for fx in (-0.9,-0.45,0,0.45,0.9):
        ball('frieze_dot', (fx,-0.93,2.68), (0.075,0.04,0.075), GOLD_B, 1)
    roof_x(3.0, 1.98, 2.78, 0.92, (ROOF_T, ROOF_T2, ROOF_T_D), ridge_mat=GOLD, rows=3)
    dormer(0, -0.96, 2.94, ROOF_T, wall=PLASTER2, w_=0.58, h=0.56)
    ball('gablet_finial', (0,-0.98,3.94), (0.09,0.09,0.09), GOLD_B, 1)
    for sx in (-1.42, 1.42):                                      # gold roof finials
        ball('roof_finial', (sx,0,3.74), (0.11,0.11,0.11), GOLD_B, 1)
    # altar + glowing orb, forward so the eave never hides it
    frustum('altar', (0,-0.42,0.37), 0.95, 0.72, 0.66, 0.52, 0.62, STONE)
    box('altar_top', (0,-0.42,1.03), (0.95,0.68,0.10), STONE_L)
    box('altar_cloth', (0,-0.77,0.85), (0.62,0.06,0.42), PURPLE)
    ball('altar_gem', (0,-0.82,0.87), (0.09,0.04,0.09), GOLD_B, 1)
    cyl('orb_stand', (0,-0.42,1.15), 0.10, 0.15, GOLD, verts=10)
    cyl('orb_halo', (0,-0.20,1.52), 0.45, 0.05, GOLD, (math.radians(90),0,0), verts=20)
    ball('orb', (0,-0.44,1.52), (0.34,0.34,0.34), ORB, 2)
    ball('orb_spark', (0.42,-0.62,1.82), (0.06,0.06,0.06), ORB, 1)
    ball('orb_spark2', (-0.44,-0.60,1.30), (0.05,0.05,0.05), ORB, 1)
    banner('banner_l', (-1.02,-0.80,2.58), 0.40, 0.95, PURPLE)
    banner('banner_r', (1.02,-0.80,2.58), 0.40, 0.95, PURPLE)
    for sx in (-0.72, 0.72):                                      # braziers
        cyl('brazier_leg', (sx,-0.80,0.58), 0.07, 0.44, TIMBER, verts=8)
        cone('brazier_bowl', (sx,-0.80,0.86), 0.10, 0.24, 0.20, STONE_D, verts=10)
        cone('flame', (sx,-0.80,1.14), 0.16, 0.02, 0.44, FLAME, verts=8)
        cone('flame_core', (sx,-0.83,1.10), 0.09, 0.01, 0.32, GLOW, verts=8)

def build_watchtower():
    frustum('base', (0,0,0), 1.55, 1.22, 1.28, 1.02, 1.85, STONE)
    box('base_band', (0,-0.58,0.92), (1.42,0.10,0.16), STONE_D)
    box('base_band2', (0,-0.52,1.78), (1.30,0.10,0.16), STONE_D)
    for qx, qz in ((-0.62,0.45),(0.62,0.45),(-0.56,1.35),(0.56,1.35)):
        box('quoin', (qx,-0.60 if qz<1 else -0.54,qz), (0.26,0.10,0.34), STONE_L)
    door(0, -0.62, 0.02, 0.52, 0.95, material=TIMBER)
    box('step', (0,-0.86,0.07), (0.8,0.38,0.14), STONE_L)
    window(0, -0.54, 1.48, 0.30, 0.42)
    # timber gallery
    box('gallery_floor', (0,0,1.95), (1.85,1.52,0.16), WOOD)
    for sx in (-0.80, 0.80):
        for sy in (-0.64, 0.64):
            box('gallery_post', (sx,sy,2.62), (0.15,0.15,1.25), TIMBER)
            box('brace', (sx*0.82,sy,2.12), (0.10,0.10,0.55), TIMBER,
                (0, math.radians(35 if sx<0 else -35), 0))
    box('gallery_back', (0,0.62,2.55), (1.55,0.12,1.05), PLASTER)
    box('rail_top', (0,-0.67,2.52), (1.72,0.09,0.11), TIMBER)
    box('rail_mid', (0,-0.67,2.24), (1.72,0.07,0.08), WOOD)
    for rx in (-0.55,-0.18,0.18,0.55):
        box('baluster', (rx,-0.67,2.28), (0.08,0.08,0.5), WOOD)
    box('gallery_beam', (0,-0.69,3.22), (1.85,0.14,0.16), TIMBER)
    # pyramidal shingled cap: stacked shrinking frustums, depth-squashed
    cap_mats = (ROOF_R, ROOF_R2)
    cap_w = [2.05, 1.64, 1.23, 0.82]
    for i in range(4):
        wb = cap_w[i]; wt = cap_w[i+1] if i < 3 else 0.14
        frustum('cap', (0,0,3.28+i*0.30), wb, wt, wb*0.80, wt*0.80, 0.32,
                cap_mats[i%2])
    cyl('finial_pole', (0,0,4.68), 0.035, 0.5, TIMBER, verts=8)
    ball('finial', (0,0,4.58), (0.09,0.09,0.09), GOLD_B, 1)
    flag('flag', (0.03,0,4.92), 0.55, 0.32, RED)
    banner('banner', (0,-0.76,2.46), 0.42, 0.85, RED)
    barrel(0.98, -0.66)
    crate(-0.98, -0.64, 0.44, -14)

def build_farm():
    # soil field (3x2 tiles), furrow ridges running along X
    box('field', (0,0,0.07), (3.5,2.3,0.14), SOIL_D)
    rows_y = [-0.92,-0.55,-0.18,0.18,0.55,0.92]
    for i, ry in enumerate(rows_y):
        box('furrow', (0,ry,0.17), (3.34,0.26,0.10), SOIL if i%2 else SOIL_D)
    rnd = random.Random(11)
    # crop rows: green tufts on front rows, gold wheat on back rows
    for i, ry in enumerate(rows_y):
        wheat = i >= 3
        for cx in [x*0.56-1.40 for x in range(6)]:
            if abs(cx-0.85) < 0.38 and ry in (-0.18, 0.18):
                continue                      # scarecrow clearing
            jx, jy = cx+rnd.uniform(-0.05,0.05), ry+rnd.uniform(-0.04,0.04)
            if wheat:
                cyl('wheat_stalk', (jx,jy,0.40), 0.028, 0.42, HAY, verts=6)
                cone('wheat_head', (jx,jy,0.74), 0.105, 0.01, 0.36, WHEAT, verts=7)
            else:
                ball('crop_tuft', (jx,jy,0.36), (0.20,0.17,0.21),
                     CROP_L if (i+int(cx*10))%2 else CROP, 1, jitter=0.18, seed=int(cx*37+i*7))
    # fence: posts + two rails, front rail low so crops stay visible
    for fx in (-1.72,-1.15,-0.57,0,0.57,1.15,1.72):
        box('fence_post_f', (fx,-1.18,0.30), (0.10,0.10,0.60), WOOD)
        box('fence_post_b', (fx,1.18,0.34), (0.10,0.10,0.68), WOOD)
    for fy in (-0.6, 0, 0.6):
        box('fence_post_l', (-1.78,fy,0.32), (0.10,0.10,0.64), WOOD)
        box('fence_post_r', (1.78,fy,0.32), (0.10,0.10,0.64), WOOD)
    box('rail_f1', (0,-1.18,0.46), (3.56,0.07,0.10), WOOD_L)
    box('rail_f2', (0,-1.18,0.24), (3.56,0.07,0.09), WOOD)
    box('rail_b1', (0,1.18,0.54), (3.56,0.07,0.10), WOOD_L)
    box('rail_b2', (0,1.18,0.30), (3.56,0.07,0.09), WOOD)
    for sx in (-1.78, 1.78):
        box('rail_s1', (sx,0,0.50), (0.07,2.42,0.10), WOOD_L)
        box('rail_s2', (sx,0,0.27), (0.07,2.42,0.09), WOOD)
    # scarecrow
    sx, sy = 0.85, 0.0
    cyl('sc_pole', (sx,sy,0.62), 0.045, 1.25, TIMBER, verts=8)
    cyl('sc_arms', (sx,sy,1.02), 0.035, 0.95, TIMBER, (0,math.radians(90),0), verts=8)
    box('sc_shirt', (sx,sy,0.88), (0.46,0.20,0.52), SHIRT)
    box('sc_sleeve_l', (sx-0.36,sy,1.02), (0.34,0.15,0.16), SHIRT, (0,math.radians(-14),0))
    box('sc_sleeve_r', (sx+0.36,sy,1.02), (0.34,0.15,0.16), SHIRT, (0,math.radians(14),0))
    for hx in (sx-0.52, sx+0.52):
        cone('sc_straw_hand', (hx,sy,0.98), 0.09, 0.01, 0.24, WHEAT,
             (0, math.radians(90 if hx<sx else -90), 0), verts=7)
    ball('sc_head', (sx,sy,1.32), (0.17,0.16,0.18), SKIN, 2)
    cyl('sc_hat_brim', (sx,sy,1.46), 0.30, 0.05, HAY, verts=14)
    cone('sc_hat', (sx,sy,1.60), 0.19, 0.05, 0.26, WHEAT, verts=12)
    cone('sc_straw_skirt', (sx,sy,0.48), 0.20, 0.30, 0.34, HAY, verts=10)
    # hay bale + pumpkins for colour pops
    cyl('hay_bale', (-1.32,-0.72,0.30), 0.30, 0.55, HAY,
        (math.radians(90),0,0), verts=14)
    cyl('hay_band', (-1.32,-0.72,0.30), 0.315, 0.08, WHEAT,
        (math.radians(90),0,0), verts=14)
    for px, py in ((-0.95,-1.0),(-0.68,-0.95)):
        ball('pumpkin', (px,py,0.17), (0.17,0.15,0.14), FLAME, 2, jitter=0.05, seed=3)
        cyl('pumpkin_stem', (px,py,0.32), 0.03, 0.09, LEAF3, verts=6)

def _oak(canopy, apples, seed):
    cyl('trunk', (0,0,0.72), 0.21, 1.45, TIMBER, verts=10)
    cyl('trunk_flare', (0,0,0.14), 0.30, 0.30, TIMBER, verts=10)
    cyl('branch1', (-0.28,0.02,1.5), 0.09, 0.95, TIMBER, (0,math.radians(40),0), verts=8)
    cyl('branch2', (0.30,-0.02,1.55), 0.09, 0.95, TIMBER, (0,math.radians(-40),0), verts=8)
    cyl('branch3', (0.02,0.22,1.6), 0.08, 0.85, TIMBER, (math.radians(-32),0,0), verts=8)
    for i,(x,y,z,s,m) in enumerate(canopy):
        ball(f'canopy{i}', (x,y,z), (s,s*0.92,s*0.86), m, 2, jitter=0.10, seed=seed+i)
    if apples:
        for i,(ax,ay,az) in enumerate([
                (-0.72,-0.72,2.12),(-0.35,-0.92,2.48),(0.12,-0.98,2.22),
                (0.56,-0.84,2.52),(0.88,-0.58,2.06),(-0.98,-0.42,2.44),
                (0.36,-0.92,1.86),(-0.16,-0.88,2.84),(0.78,-0.68,2.78),
                (-0.55,-0.85,1.90)]):
            ball(f'apple{i}', (ax,ay,az), (0.105,0.105,0.105), APPLE, 1)

def build_tree():
    _oak([(0,0.1,2.5,1.08,LEAF),(-0.62,-0.05,2.08,0.74,LEAF2),(0.64,0.18,2.14,0.80,LEAF3),
          (-0.18,-0.42,2.28,0.68,LEAF2),(0.30,0.55,2.82,0.72,LEAF)], apples=True, seed=3)
    ball('bush', (0.62,-0.52,0.26), (0.34,0.30,0.27), LEAF2, 2, jitter=0.14, seed=21)
    ball('mushroom_cap', (-0.48,-0.58,0.20), (0.16,0.16,0.10), APPLE, 2)
    cyl('mushroom_stem', (-0.48,-0.58,0.09), 0.07, 0.18, WHITE, verts=8)

def build_tree2():
    """Taller, narrower oak, yellow-green, no apples."""
    cyl('trunk', (0,0,0.95), 0.18, 1.9, TIMBER, verts=10)
    cyl('trunk_flare', (0,0,0.13), 0.27, 0.28, TIMBER, verts=10)
    cyl('branch1', (-0.30,0,1.95), 0.08, 1.0, TIMBER, (0,math.radians(42),0), verts=8)
    cyl('branch2', (0.32,0.05,2.05), 0.08, 1.0, TIMBER, (0,math.radians(-38),0), verts=8)
    for i,(x,y,z,s,m) in enumerate([
            (0.05,0.12,3.15,0.88,LEAF_Y),(-0.55,-0.02,2.62,0.62,LEAF2),
            (0.60,0.16,2.72,0.66,LEAF),(0.0,-0.40,2.85,0.56,LEAF_Y),
            (-0.15,0.5,3.45,0.55,LEAF2)]):
        ball(f'canopy{i}', (x,y,z), (s,s*0.92,s*0.88), m, 2, jitter=0.10, seed=31+i)
    ball('bush', (-0.58,-0.48,0.24), (0.30,0.27,0.25), LEAF, 2, jitter=0.14, seed=41)
    for fx in (0.40, 0.60):
        ball('flower', (fx,-0.55,0.16), (0.08,0.08,0.08), WHITE, 1)
        cyl('flower_stem', (fx,-0.55,0.07), 0.025, 0.14, LEAF3, verts=6)

def build_pine():
    cyl('trunk', (0,0,0.42), 0.16, 0.85, TIMBER, verts=10)
    cyl('trunk_flare', (0,0,0.12), 0.24, 0.26, TIMBER, verts=10)
    layers = [(1.02,0.95),(0.86,1.55),(0.68,2.12),(0.48,2.66),(0.28,3.16)]
    for i,(r,z) in enumerate(layers):
        cone(f'pine_layer{i}', (0,0,z), r, r*0.42, 0.95,
             PINE_M if i%2==0 else PINE2, verts=9)
        CUR[-1].rotation_euler = (0, 0, math.radians(i*14))
    cone('pine_tip', (0,0,3.62), 0.17, 0.01, 0.5, PINE2, verts=9)
    rnd = random.Random(5)
    for i in range(6):                                   # pinecones
        a = rnd.uniform(0,6.28); r = rnd.uniform(0.45,0.8)
        cone(f'pinecone{i}', (r*math.cos(a), r*math.sin(a)*0.8-0.15,
                              rnd.uniform(1.1,2.3)), 0.07, 0.03, 0.18, WOOD,
             (math.radians(180),0,0), verts=7)
    ball('bush', (0.72,-0.5,0.22), (0.30,0.27,0.23), PINE2, 2, jitter=0.14, seed=51)
    ball('rocklet', (-0.68,-0.48,0.16), (0.26,0.22,0.18), STONE, 1, jitter=0.16, seed=52)

def _rock_cluster(seed, dark=False):
    base = ROCK_D if dark else ROCK_M
    ball('boulder_main', (-0.18,0.12,0.52), (0.78,0.68,0.62), base, 1, jitter=0.20, seed=seed)
    ball('boulder_r', (0.62,-0.05,0.36), (0.52,0.46,0.42), ROCK_L if not dark else ROCK_M, 1, jitter=0.20, seed=seed+1)
    ball('boulder_l', (-0.82,-0.28,0.28), (0.42,0.38,0.32), ROCK_M if not dark else ROCK_D, 1, jitter=0.20, seed=seed+2)
    ball('pebble1', (0.28,-0.62,0.14), (0.24,0.20,0.15), ROCK_L, 1, jitter=0.18, seed=seed+3)
    ball('pebble2', (-0.45,-0.68,0.11), (0.19,0.16,0.12), base, 1, jitter=0.18, seed=seed+4)

def build_rock():
    _rock_cluster(61)
    ball('moss1', (-0.32,-0.18,1.04), (0.27,0.21,0.11), MOSS, 2, jitter=0.12, seed=71)
    ball('moss2', (0.62,-0.28,0.70), (0.19,0.16,0.09), MOSS, 2, jitter=0.12, seed=72)
    ball('moss3', (-0.85,-0.45,0.52), (0.16,0.13,0.08), LEAF2, 2, jitter=0.12, seed=73)

def build_iron():
    _rock_cluster(81, dark=True)
    crystal('iron_c1', (-0.30,-0.30,0.95), 0.20, 0.78, IRON_C, (math.radians(14),math.radians(-10),0))
    crystal('iron_c2', (0.02,-0.42,0.82), 0.15, 0.58, RUST, (math.radians(-8),math.radians(16),0))
    crystal('iron_c3', (0.62,-0.38,0.62), 0.16, 0.62, IRON_C, (math.radians(10),math.radians(20),0))
    crystal('iron_c4', (-0.82,-0.52,0.48), 0.13, 0.46, IRON_C, (math.radians(-14),math.radians(-18),0))
    for i,(x,y,z) in enumerate([(-0.55,-0.55,0.55),(0.35,-0.58,0.42),(0.85,-0.45,0.34)]):
        ball(f'iron_chunk{i}', (x,y,z), (0.14,0.12,0.12), RUST, 1, jitter=0.2, seed=91+i)

def build_gold():
    _rock_cluster(101)
    crystal('gold_c1', (-0.28,-0.32,1.02), 0.22, 0.92, GOLD_B, (math.radians(12),math.radians(-8),0))
    crystal('gold_c2', (0.08,-0.45,0.86), 0.16, 0.66, GOLD, (math.radians(-10),math.radians(15),0))
    crystal('gold_c3', (0.64,-0.40,0.68), 0.18, 0.72, GOLD_B, (math.radians(8),math.radians(22),0))
    crystal('gold_c4', (-0.84,-0.54,0.50), 0.14, 0.52, GOLD, (math.radians(-12),math.radians(-20),0))
    crystal('gold_c5', (0.30,-0.62,0.40), 0.11, 0.42, GOLD_B, (math.radians(18),math.radians(6),0))
    for i,(x,y,z) in enumerate([(-0.58,-0.60,0.52),(0.88,-0.48,0.36)]):
        ball(f'gold_nugget{i}', (x,y,z), (0.13,0.11,0.11), GOLD_B, 1, jitter=0.2, seed=111+i)

# name -> (builder, ortho_scale, target_z, final_width_px, phone_width_px, colors)
SPRITE_DEFS = {
    'townhall':   (build_townhall,   5.6, 1.85, 232, 95, 64),
    'house':      (build_house,      4.4, 1.45, 192, 72, 96),
    'house2':     (build_house2,     4.4, 1.50, 192, 72, 96),
    'shrine':     (build_shrine,     4.7, 1.60, 192, 72, 96),
    'watchtower': (build_watchtower, 5.6, 2.15, 160, 64, 96),
    'farm':       (build_farm,       4.9, 0.55, 208, 95, 44),
    'tree':       (build_tree,       4.5, 1.55, 160, 56, 96),
    'tree2':      (build_tree2,      4.9, 1.80, 160, 56, 96),
    'pine':       (build_pine,       4.9, 1.75, 144, 50, 96),
    'rock':       (build_rock,       3.1, 0.50, 160, 50, 96),
    'iron':       (build_iron,       3.1, 0.55, 160, 50, 96),
    'gold':       (build_gold,       3.1, 0.58, 160, 50, 96),
}

only = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
groups = {}
for name, (builder, scale, tz, _fw, _pw, _c) in SPRITE_DEFS.items():
    if only and name not in only:
        continue
    CUR.clear()
    builder()
    groups[name] = list(CUR)

for name, objs in groups.items():
    for other, oobjs in groups.items():
        for o in oobjs:
            o.hide_render = (other != name)
    _b, scale, tz, _fw, _pw, _c = SPRITE_DEFS[name]
    sc.render.resolution_x = 640 if name == 'farm' else 512
    sc.render.resolution_y = 512
    set_cam((0, 0, tz), scale)
    sc.render.filepath = os.path.join(RAW, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', name)

# ---------------------------------------------------------------- PIL post-pass
POST = r'''
import os, sys
from PIL import Image, ImageDraw, ImageFont
ROOT, RAW, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
DEFS = __DEFS__
os.makedirs(OUT, exist_ok=True)
final = {}
for name, (fw, pw, colors) in DEFS.items():
    raw = os.path.join(RAW, name + '.png')
    if not os.path.exists(raw):
        print('skip (no raw)', name); continue
    im = Image.open(raw).convert('RGBA')
    bbox = im.getchannel('A').getbbox()
    im = im.crop(bbox)
    pad = 8
    canvas = Image.new('RGBA', (im.width + pad*2, im.height + pad*2), (0,0,0,0))
    canvas.alpha_composite(im, (pad, pad))
    h = round(canvas.height * fw / canvas.width)
    im = canvas.resize((fw, h), Image.LANCZOS)
    # palette-quantize RGB (alpha kept separate so edges stay clean)
    alpha = im.getchannel('A')
    q = im.convert('RGB').quantize(colors=colors, method=Image.MEDIANCUT)
    im = q.convert('RGB').convert('RGBA')
    im.putalpha(alpha)
    path = os.path.join(OUT, name + '.png')
    im.save(path, optimize=True)
    final[name] = im
    print(name, im.size, os.path.getsize(path), 'bytes')
# contact sheet on game grass: large row(s) + phone-size strip
names = list(DEFS)
if len(final) == len(names):
    try:
        font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 20)
        small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 15)
    except Exception:
        font = small = ImageFont.load_default()
    cell_w, cell_h, cols = 300, 330, 4
    rows = (len(names) + cols - 1) // cols
    phone_h = 190
    W = cols * cell_w
    H = rows * cell_h + phone_h + 46
    sheet = Image.new('RGB', (W, H), (0x5e, 0xa3, 0x46))
    dr = ImageDraw.Draw(sheet)
    for ty in range(0, H, 54):                      # subtle tile checker
        for tx in range(0, W, 54):
            if (tx//54 + ty//54) % 2:
                dr.rectangle([tx, ty, tx+53, ty+53], fill=(0x61, 0xa5, 0x49))
    for i, name in enumerate(names):
        im = final[name]
        cx = (i % cols) * cell_w + cell_w // 2
        base = (i // cols) * cell_h + cell_h - 34
        disp_w = min(240, im.width)
        disp = im.resize((disp_w, round(im.height*disp_w/im.width)), Image.LANCZOS)
        dr.ellipse([cx-disp_w*0.42, base-10, cx+disp_w*0.42, base+12],
                   fill=(46, 84, 34))
        sheet.paste(disp, (cx - disp.width//2, base - disp.height), disp)
        dr.text((cx, base + 8), name, fill=(255,255,255), font=font, anchor='ma',
                stroke_width=2, stroke_fill=(30,50,20))
    y0 = rows * cell_h + 8
    dr.text((14, y0), 'PHONE SIZE (buildings 64-95px):', fill=(255,255,255),
            font=font, stroke_width=2, stroke_fill=(30,50,20))
    x = 16
    base = H - 30
    for name in names:
        im, pw = final[name], DEFS[name][1]
        disp = im.resize((pw, round(im.height*pw/im.width)), Image.LANCZOS)
        dr.ellipse([x+2, base-5, x+pw-2, base+6], fill=(46, 84, 34))
        sheet.paste(disp, (x, base - disp.height), disp)
        dr.text((x + pw//2, base + 6), name, fill=(255,255,255), font=small,
                anchor='ma', stroke_width=2, stroke_fill=(30,50,20))
        x += pw + 24
    out = os.path.join(ROOT, 'shots', 'visual-v11', 'world-contact.png')
    sheet.save(out, optimize=True)
    print('contact', out, sheet.size, os.path.getsize(out), 'bytes')
'''
defs = {n: (d[3], d[4], d[5]) for n, d in SPRITE_DEFS.items()}
post_path = os.path.join(RAW, '_post.py')
with open(post_path, 'w') as f:
    f.write(POST.replace('__DEFS__', repr(defs)))
py = shutil.which('python3') or 'python3'
r = subprocess.run([py, post_path, ROOT, RAW, SPRITES])
print('post-pass exit', r.returncode)
