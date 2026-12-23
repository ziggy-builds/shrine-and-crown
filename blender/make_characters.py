#!/usr/bin/env python3
"""SHRINE & CROWN visual pass v1.1 -- production character sprite sheets.

Renders KayKit Adventurers Rogue_Hooded (CC0, see assets/kaykit/LICENSE.txt)
in Cycles Toon BSDF + Freestyle outline, matching the POC in
shots/visual-poc/scripts/poc_render34.py, then downscales + palette-quantizes
into 96x96-frame sheets (8 columns):

  assets/sprites/char.png     10 rows: idle walk carry chop mine harvest
                                       build fight rest pray
  assets/sprites/king.png      5 rows: idle walk pray rest cheer
  assets/sprites/militia.png   4 rows: idle walk fight guard

Camera (identical for every row/sheet, so horizontal mirroring works):
orthographic, elevation 50 deg, azimuth -30 deg (front-right of character,
tool hand toward camera), ortho_scale 3.00. Character origin (ground point
between feet) projects to frame x=48, y=71 of 96; boot toes land ~y=82-86,
i.e. feet anchored bottom-centre with a small pad. No ground props, no
baked shadow (the game draws its own ellipse).

Usage:
  blender -b --python blender/make_characters.py -- [sheet[/row] ...]
      Render frames (192px) to $CHAR_FRAMES_DIR (default
      /tmp/shrine-char-frames), then assemble sheets + previews via
      system python3. No args = all sheets. Subset examples:
      char/pray king militia/guard
  python3 blender/make_characters.py assemble
      Only downscale/quantize/compose from existing frames.

Env: KAYKIT_GLB (default /tmp/poc/kaykit/.../Rogue_Hooded.glb),
     CHAR_FRAMES_DIR, CHAR_RENDER_RES (192), CHAR_SAMPLES (10).
"""
import os
import sys
import time

try:
    import bpy
except ImportError:  # system python: assemble-only mode
    bpy = None

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRAMES_DIR = os.environ.get('CHAR_FRAMES_DIR', '/tmp/shrine-char-frames')
FRAME = 96          # shipped frame size (px, square)
COLS = 8            # frames per row
RENDER_RES = int(os.environ.get('CHAR_RENDER_RES', '192'))
SAMPLES = int(os.environ.get('CHAR_SAMPLES', '10'))

# sheet -> (target_hue, saturation_mult, value_mult, cape_visible, rows)
# rows: (row_name, action, props, pose_override)
# Recolour: green/teal hood+tunic of the atlas hue-shifted in shader;
# red base is intended for runtime hue recolour in the game.
SHEETS = {
    'char': (0.015, 1.0, 1.15, False, [
        ('idle',    'Idle',                    (),         None),
        ('walk',    'Walking_B',               (),         None),
        ('carry',   'Walking_B',               ('sack',),  'carry'),
        ('chop',    '2H_Melee_Attack_Chop',    ('axe',),   None),
        ('mine',    '2H_Melee_Attack_Chop',    ('pick',),  None),
        ('harvest', 'PickUp',                  ('sickle',), None),
        ('build',   '1H_Melee_Attack_Chop',    ('hammer',), None),
        ('fight',   '1H_Melee_Attack_Chop',    ('sword',), None),
        ('rest',    'Sit_Floor_Idle',          (),         None),
        ('pray',    'Sit_Floor_Idle',          (),         'pray'),
    ]),
    'king': (0.76, 0.95, 1.10, True, [
        ('idle',    'Idle',                    ('crown', 'sceptre'), None),
        ('walk',    'Walking_B',               ('crown', 'sceptre'), None),
        ('pray',    'Sit_Floor_Idle',          ('crown',),           'pray'),
        ('rest',    'Sit_Floor_Idle',          ('crown', 'sceptre'), None),
        ('cheer',   'Cheer',                   ('crown',),           None),
    ]),
    'militia': (0.015, 1.0, 1.15, False, [
        ('idle',    'Idle',                    ('helmet', 'spear', 'shield'), None),
        ('walk',    'Walking_B',               ('helmet', 'spear', 'shield'), None),
        ('fight',   '1H_Melee_Attack_Chop',    ('helmet', 'spear', 'shield'), None),
        ('guard',   'Blocking',                ('helmet', 'spear', 'shield'), None),
    ]),
}
ROW_ORDER = {s: [r[0] for r in cfg[4]] for s, cfg in SHEETS.items()}


# ---------------------------------------------------------------- assemble
def assemble():
    """Downscale frames to 96px, palette-quantize, compose sheets+previews."""
    from PIL import Image, ImageDraw

    sheets = {}
    for sheet, rows in ROW_ORDER.items():
        missing = [f'{r}_{i}' for r in rows for i in range(COLS)
                   if not os.path.exists(os.path.join(
                       FRAMES_DIR, sheet, f'{r}_{i}.png'))]
        if missing:
            print(f'skip {sheet}: {len(missing)} frames missing')
            continue
        img = Image.new('RGBA', (COLS * FRAME, len(rows) * FRAME), (0, 0, 0, 0))
        for ri, row in enumerate(rows):
            for i in range(COLS):
                p = os.path.join(FRAMES_DIR, sheet, f'{row}_{i}.png')
                fr = Image.open(p).convert('RGBA').resize(
                    (FRAME, FRAME), Image.LANCZOS)
                img.paste(fr, (i * FRAME, ri * FRAME))
        q = img.quantize(colors=160, method=Image.FASTOCTREE,
                         dither=Image.Dither.NONE)
        out = os.path.join(REPO, 'assets', 'sprites', f'{sheet}.png')
        q.save(out, optimize=True)
        sheets[sheet] = q.convert('RGBA')
        print(f'{sheet}.png {q.size[0]}x{q.size[1]} '
              f'{os.path.getsize(out) / 1024:.1f} KB')
        # clipping check: alpha touching a frame edge
        for ri, row in enumerate(rows):
            for i in range(COLS):
                fr = sheets[sheet].crop((i * FRAME, ri * FRAME,
                                         (i + 1) * FRAME, (ri + 1) * FRAME))
                bb = fr.getchannel('A').point(lambda a: 255 if a > 16 else 0).getbbox()
                if bb and (bb[0] <= 0 or bb[1] <= 0 or bb[2] >= FRAME
                           or bb[3] >= FRAME):
                    print(f'  CLIP? {sheet}/{row}_{i} bbox {bb}')

    os.makedirs(os.path.join(REPO, 'shots', 'visual-v11'), exist_ok=True)
    green = (106, 168, 74)
    # contact sheet: every row at shipped 96px on green, labelled
    total_rows = sum(len(ROW_ORDER[s]) for s in sheets)
    label_w, row_h = 150, FRAME + 6
    contact = Image.new('RGB', (label_w + COLS * (FRAME + 4),
                                total_rows * row_h + 8), green)
    d = ImageDraw.Draw(contact)
    y = 4
    for sheet in sheets:
        rows = ROW_ORDER[sheet]
        for ri, row in enumerate(rows):
            d.rectangle([0, y, label_w - 4, y + FRAME], fill=(30, 26, 20))
            d.text((8, y + 34), sheet.upper(), fill=(240, 210, 140))
            d.text((8, y + 52), row, fill=(255, 255, 255))
            for i in range(COLS):
                fr = sheets[sheet].crop((i * FRAME, ri * FRAME,
                                         (i + 1) * FRAME, (ri + 1) * FRAME))
                contact.paste(fr, (label_w + i * (FRAME + 4), y), fr)
            y += row_h
    p = os.path.join(REPO, 'shots', 'visual-v11', 'char-contact.png')
    contact.save(p, optimize=True)
    print('preview', p, contact.size)

    # phone strip: frames at 31px wide on green, as displayed in game
    pw, gap, label_w2, row_h2 = 31, 6, 110, 31 + 8
    phone = Image.new('RGB', (label_w2 + COLS * (pw + gap),
                              total_rows * row_h2 + 8), green)
    d = ImageDraw.Draw(phone)
    y = 4
    for sheet in sheets:
        rows = ROW_ORDER[sheet]
        for ri, row in enumerate(rows):
            d.rectangle([0, y, label_w2 - 4, y + pw], fill=(30, 26, 20))
            d.text((6, y + 9), f'{sheet} {row}', fill=(255, 255, 255))
            for i in range(COLS):
                fr = sheets[sheet].crop((i * FRAME, ri * FRAME,
                                         (i + 1) * FRAME, (ri + 1) * FRAME))
                fr = fr.resize((pw, pw), Image.LANCZOS)
                phone.paste(fr, (label_w2 + i * (pw + gap), y), fr)
            y += row_h2
    p = os.path.join(REPO, 'shots', 'visual-v11', 'char-phone.png')
    phone.save(p, optimize=True)
    print('preview', p, phone.size)


# ------------------------------------------------------------------ render
def render(subset):
    import math
    from mathutils import Vector, Matrix

    glb = os.environ.get(
        'KAYKIT_GLB',
        '/tmp/poc/kaykit/addons/kaykit_character_pack_adventures/'
        'Characters/gltf/Rogue_Hooded.glb')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    rig = bpy.data.objects['Rig']
    for name in ('1H_Crossbow', '2H_Crossbow', 'Knife', 'Knife_Offhand',
                 'Throwable', 'Icosphere'):
        o = bpy.data.objects.get(name)
        if o:
            o.hide_render = True
    cape = bpy.data.objects['Rogue_Cape']

    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.render.use_persistent_data = True
    sc.render.resolution_x = RENDER_RES
    sc.render.resolution_y = RENDER_RES
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('W')
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.75, 0.85, 1.0, 1)
    bg.inputs[1].default_value = 0.35
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
    sc.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(52), 0, math.radians(-38))
    sun.data.energy = 3.2

    # camera: ortho, elevation 50, azimuth -30, origin -> (48, 78)/96
    az, el, ortho = math.radians(-30), math.radians(50), 3.00
    camdir = Vector((math.cos(el) * math.sin(az),
                     -math.cos(el) * math.cos(az), math.sin(el)))
    fwd = -camdir
    right = fwd.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(fwd).normalized()
    origin_y_ndc = (0.5 - 71 / 96) * 2
    target = up * (-origin_y_ndc * ortho / 2)
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = ortho
    cam.location = target + camdir * 7
    cam.rotation_euler = (target - cam.location).to_track_quat(
        '-Z', 'Y').to_euler()

    # freestyle outline (POC style; thicker to survive 192->96 downscale)
    sc.render.use_freestyle = True
    vl = bpy.context.view_layer
    vl.use_freestyle = True
    fs = vl.freestyle_settings
    if not fs.linesets:
        fs.linesets.new('LineSet')
    ls = fs.linesets[0]
    if ls.linestyle is None:
        ls.linestyle = bpy.data.linestyles.new('Outline')
    ls.linestyle.thickness = 2.3
    ls.linestyle.color = (0.10, 0.07, 0.05)

    # character material: selective hue shift of green hood/tunic -> Toon
    mat = bpy.data.materials['rogue_texture']
    nt = mat.node_tree
    tex = [n for n in nt.nodes if n.type == 'TEX_IMAGE'][0]
    out = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    sep.mode = 'HSV'
    nt.links.new(tex.outputs['Color'], sep.inputs['Color'])

    def math_node(op, a_socket, b_value):
        n = nt.nodes.new('ShaderNodeMath')
        n.operation = op
        nt.links.new(a_socket, n.inputs[0])
        n.inputs[1].default_value = b_value
        return n

    m1 = math_node('GREATER_THAN', sep.outputs[0], 0.16)   # hue > .16
    m2 = math_node('LESS_THAN', sep.outputs[0], 0.54)      # hue < .54
    m3 = math_node('GREATER_THAN', sep.outputs[1], 0.25)   # sat > .25
    mm = nt.nodes.new('ShaderNodeMath')
    mm.operation = 'MULTIPLY'
    nt.links.new(m1.outputs[0], mm.inputs[0])
    nt.links.new(m2.outputs[0], mm.inputs[1])
    mask = nt.nodes.new('ShaderNodeMath')
    mask.operation = 'MULTIPLY'
    nt.links.new(mm.outputs[0], mask.inputs[0])
    nt.links.new(m3.outputs[0], mask.inputs[1])
    # masked pixels get an absolute target hue, keeping atlas S/V shading
    sat_mul = math_node('MULTIPLY', sep.outputs[1], 1.0)
    val_mul = math_node('MULTIPLY', sep.outputs[2], 1.0)
    combine = nt.nodes.new('ShaderNodeCombineColor')
    combine.mode = 'HSV'
    nt.links.new(sat_mul.outputs[0], combine.inputs[1])
    nt.links.new(val_mul.outputs[0], combine.inputs[2])
    mix = nt.nodes.new('ShaderNodeMixRGB')
    nt.links.new(mask.outputs[0], mix.inputs['Fac'])
    nt.links.new(tex.outputs['Color'], mix.inputs['Color1'])
    nt.links.new(combine.outputs['Color'], mix.inputs['Color2'])
    toon = nt.nodes.new('ShaderNodeBsdfToon')
    toon.inputs['Size'].default_value = 0.55
    toon.inputs['Smooth'].default_value = 0.12
    nt.links.new(mix.outputs['Color'], toon.inputs['Color'])
    nt.links.new(toon.outputs['BSDF'], out.inputs['Surface'])

    # ---------------------------------------------------------- materials
    def toon_mat(name, rgb):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nodes = m.node_tree.nodes
        nodes.remove(nodes['Principled BSDF'])
        t = nodes.new('ShaderNodeBsdfToon')
        t.inputs['Color'].default_value = (*rgb, 1)
        t.inputs['Size'].default_value = 0.55
        t.inputs['Smooth'].default_value = 0.12
        m.node_tree.links.new(
            t.outputs['BSDF'],
            [n for n in nodes if n.type == 'OUTPUT_MATERIAL'][0]
            .inputs['Surface'])
        return m

    WOOD = toon_mat('tool_wood', (0.45, 0.26, 0.11))
    WOOD_D = toon_mat('tool_wood_dark', (0.32, 0.18, 0.08))
    STEEL = toon_mat('tool_steel', (0.62, 0.66, 0.72))
    STEEL_L = toon_mat('tool_steel_light', (0.80, 0.84, 0.88))
    STEEL_D = toon_mat('tool_darksteel', (0.30, 0.33, 0.38))
    GOLD = toon_mat('gold', (0.95, 0.62, 0.10))
    GOLD_L = toon_mat('gold_light', (1.00, 0.78, 0.25))
    RED = toon_mat('shield_red', (0.70, 0.09, 0.06))
    CREAM = toon_mat('cream', (0.92, 0.86, 0.70))
    TAN = toon_mat('sack_tan', (0.66, 0.50, 0.31))
    TAN_D = toon_mat('sack_dark', (0.50, 0.36, 0.20))
    PATCH = toon_mat('patch', (0.45, 0.52, 0.28))
    GEM = toon_mat('gem_red', (0.85, 0.08, 0.12))
    LOG_END = toon_mat('log_end', (0.85, 0.68, 0.45))

    # ------------------------------------------------------------- props
    # Tool space (handslot.r): grip at origin, shaft +Z for swung tools
    # (axe/pick/hammer/sickle/sword, as POC). Spear/sceptre shaft runs
    # along -X, which is world-up when the arm hangs (idle/walk).
    # Shield space (handslot.l): disc in XY plane, face toward +Z
    # (world-front in the Blocking pose).
    # Crown/helmet/sack holders are rotated so local +Z is world-up,
    # local -Y is character-front.
    def holder(name, bone, loc=(0, -0.112, 0), rot=(0, 0, 0)):
        h = bpy.data.objects.new(name, None)
        sc.collection.objects.link(h)
        h.parent = rig
        h.parent_type = 'BONE'
        h.parent_bone = bone
        h.matrix_parent_inverse.identity()
        h.location = loc
        h.rotation_euler = rot
        return h

    def prim(parent, kind, name, loc, material, rot=(0, 0, 0), scale=None,
             dims=None, radius=0.1, depth=0.2, major=0.3, minor=0.05):
        if kind == 'box':
            bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
        elif kind == 'cyl':
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=12, radius=radius, depth=depth,
                location=loc, rotation=rot)
        elif kind == 'cone':
            bpy.ops.mesh.primitive_cone_add(
                vertices=12, radius1=radius, radius2=0.0, depth=depth,
                location=loc, rotation=rot)
        elif kind == 'sphere':
            bpy.ops.mesh.primitive_uv_sphere_add(
                segments=20, ring_count=14, radius=radius,
                location=loc, rotation=rot)
        elif kind == 'torus':
            bpy.ops.mesh.primitive_torus_add(
                major_radius=major, minor_radius=minor,
                major_segments=28, minor_segments=10,
                location=loc, rotation=rot)
        o = bpy.context.object
        o.name = name
        if dims:
            o.dimensions = dims
            bpy.ops.object.transform_apply(
                location=False, rotation=False, scale=True)
        if scale:
            o.scale = scale
        if material:
            o.data.materials.append(material)
        if kind != 'box':
            for p in o.data.polygons:
                p.use_smooth = True
        o.parent = parent
        return o

    def prism(parent, name, profile, thickness, material, plane='XZ',
              loc=(0, 0, 0)):
        """Extrude a 2D profile; plane XZ extrudes along Y, XY along Z."""
        import bmesh
        n = len(profile)
        verts = []
        for s in (-thickness / 2, thickness / 2):
            for a, b in profile:
                verts.append((a, s, b) if plane == 'XZ' else (a, b, s))
        faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
        for i in range(n):
            j = (i + 1) % n
            faces.append((i, j, n + j, n + i))
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        o = bpy.data.objects.new(name, mesh)
        sc.collection.objects.link(o)
        o.location = loc
        if material:
            mesh.materials.append(material)
        o.parent = parent
        return o

    def sector(r_in, r_out, a0_deg, a1_deg, steps=14):
        pts = []
        for i in range(steps + 1):
            a = math.radians(a0_deg + (a1_deg - a0_deg) * i / steps)
            pts.append((r_out * math.cos(a), r_out * math.sin(a)))
        for i in range(steps, -1, -1):
            a = math.radians(a0_deg + (a1_deg - a0_deg) * i / steps)
            pts.append((r_in * math.cos(a), r_in * math.sin(a)))
        return pts

    props = {}

    h = holder('ToolAxe', 'handslot.r')
    prim(h, 'cyl', 'AxeHandle', (0, 0, 0.40), WOOD, radius=0.052, depth=1.16)
    prim(h, 'sphere', 'AxePommel', (0, 0, -0.20), WOOD_D, radius=0.065)
    prism(h, 'AxeBlade', [(-0.08, 0.54), (0.38, 0.46), (0.56, 0.78),
                          (0.38, 1.10), (-0.08, 1.02)], 0.085, STEEL)
    prism(h, 'AxeEdge', [(0.44, 0.52), (0.58, 0.78), (0.44, 1.04)],
          0.095, STEEL_L)
    prim(h, 'box', 'AxeEye', (0, 0, 0.78), STEEL_D, dims=(0.16, 0.11, 0.20))
    props['axe'] = h

    h = holder('ToolPick', 'handslot.r')
    prim(h, 'cyl', 'PickHandle', (0, 0, 0.45), WOOD, radius=0.052, depth=1.30)
    prim(h, 'sphere', 'PickPommel', (0, 0, -0.20), WOOD_D, radius=0.065)
    prof = [(x, z + 0.66) for x, z in sector(0.38, 0.54, 8, 172)]
    prism(h, 'PickHead', prof, 0.10, STEEL)
    prim(h, 'box', 'PickEye', (0, 0, 1.02), STEEL_D, dims=(0.15, 0.11, 0.18))
    props['pick'] = h

    h = holder('ToolHammer', 'handslot.r')
    prim(h, 'cyl', 'HammerHandle', (0, 0, 0.28), WOOD, radius=0.05,
         depth=0.88)
    prim(h, 'sphere', 'HammerPommel', (0, 0, -0.18), WOOD_D, radius=0.06)
    prim(h, 'box', 'HammerHead', (0, 0, 0.68), STEEL_D,
         dims=(0.56, 0.20, 0.25))
    prim(h, 'box', 'HammerFaceL', (-0.32, 0, 0.68), STEEL,
         dims=(0.10, 0.24, 0.29))
    prim(h, 'box', 'HammerFaceR', (0.32, 0, 0.68), STEEL,
         dims=(0.10, 0.24, 0.29))
    props['hammer'] = h

    h = holder('ToolSickle', 'handslot.r')
    prim(h, 'cyl', 'SickleHandle', (0, 0, 0.10), WOOD, radius=0.04,
         depth=0.44)
    prof = [(x + 0.03, z + 0.42) for x, z in sector(0.19, 0.32, -45, 195)]
    prism(h, 'SickleBlade', prof, 0.06, STEEL_L)
    props['sickle'] = h

    h = holder('ToolSword', 'handslot.r')
    prim(h, 'cyl', 'SwordGrip', (0, 0, -0.02), WOOD_D, radius=0.04,
         depth=0.32)
    prim(h, 'sphere', 'SwordPommel', (0, 0, -0.22), GOLD, radius=0.075)
    prim(h, 'box', 'SwordGuard', (0, 0, 0.17), GOLD, dims=(0.36, 0.075, 0.075))
    prism(h, 'SwordBlade', [(-0.08, 0.20), (0.08, 0.20), (0.058, 0.94),
                            (0.0, 1.12), (-0.058, 0.94)], 0.04, STEEL_L)
    props['sword'] = h

    h = holder('ToolSpear', 'handslot.r', loc=(0, -0.112, 0.14))
    prim(h, 'cyl', 'SpearShaft', (-0.44, 0, 0), WOOD,
         rot=(0, math.radians(90), 0), radius=0.06, depth=1.86)
    prim(h, 'sphere', 'SpearButt', (0.52, 0, 0), STEEL_D, radius=0.06)
    prim(h, 'cyl', 'SpearSocket', (-1.34, 0, 0), STEEL_D,
         rot=(0, math.radians(90), 0), radius=0.072, depth=0.22)
    prism(h, 'SpearHead', [(-1.34, 0.15), (-1.58, 0.18), (-1.78, 0.0),
                           (-1.58, -0.18), (-1.34, -0.15)], 0.065, STEEL_L,
          plane='XY')
    props['spear'] = h

    h = holder('ToolShield', 'handslot.l')
    prim(h, 'cyl', 'ShieldDisc', (0.02, 0, 0.15), RED,
         rot=(0, 0, 0), radius=0.50, depth=0.07)
    # cylinder axis is Z: disc already faces +Z
    prim(h, 'torus', 'ShieldRim', (0.02, 0, 0.15), STEEL,
         major=0.50, minor=0.055)
    prim(h, 'box', 'ShieldCrossV', (0.02, 0, 0.195), CREAM,
         dims=(0.15, 0.82, 0.03))
    prim(h, 'box', 'ShieldCrossH', (0.02, 0, 0.195), CREAM,
         dims=(0.82, 0.15, 0.03))
    prim(h, 'sphere', 'ShieldBoss', (0.02, 0, 0.21), STEEL, radius=0.14,
         scale=(1, 1, 0.62))
    props['shield'] = h

    h = holder('ToolSceptre', 'handslot.r', loc=(0, -0.112, 0.13))
    prim(h, 'cyl', 'SceptreRod', (-0.28, 0, 0), GOLD,
         rot=(0, math.radians(90), 0), radius=0.062, depth=0.98)
    prim(h, 'sphere', 'SceptreButt', (0.24, 0, 0), GOLD_L, radius=0.065)
    prim(h, 'sphere', 'SceptreOrb', (-0.88, 0, 0), GOLD_L, radius=0.17)
    prim(h, 'sphere', 'SceptreGem', (-0.88, 0.105, 0), GEM, radius=0.055)
    prim(h, 'box', 'SceptreCrossV', (-1.10, 0, 0), GOLD,
         dims=(0.30, 0.06, 0.06))
    prim(h, 'box', 'SceptreCrossH', (-1.14, 0, 0), GOLD,
         dims=(0.06, 0.06, 0.30))
    props['sceptre'] = h

    # crown: band around the hood, spikes, front jewel (local +Z up)
    h = holder('Crown', 'head', loc=(0, 0, 0),
               rot=(math.radians(-90), 0, 0))
    prim(h, 'cyl', 'CrownBand', (0, 0, 0.30), GOLD, radius=0.47, depth=0.17)
    prim(h, 'torus', 'CrownRim', (0, 0, 0.385), GOLD_L, major=0.47,
         minor=0.045)
    for k in range(8):
        a = k * math.pi / 4
        x, y = 0.45 * math.cos(a), 0.45 * math.sin(a)
        prim(h, 'cone', f'CrownSpike{k}', (x, y, 0.56), GOLD,
             radius=0.095, depth=0.38)
        prim(h, 'sphere', f'CrownTip{k}', (x, y, 0.78),
             GEM if k % 2 else GOLD_L, radius=0.05)
    prim(h, 'sphere', 'CrownJewel', (0, -0.48, 0.30), GEM, radius=0.095)
    props['crown'] = h

    # helmet: steel lathe cap over the hood + brim + nasal (local +Z up)
    h = holder('Helmet', 'head', loc=(0, 0, 0),
               rot=(math.radians(-90), 0, 0))
    profile = [(0.61, 0.16), (0.59, 0.34), (0.51, 0.56), (0.39, 0.79),
               (0.23, 0.96), (0.02, 1.05)]
    seg = 24
    verts, faces = [], []
    for r, z in profile:
        for k in range(seg):
            a = 2 * math.pi * k / seg
            verts.append((r * math.cos(a), r * math.sin(a), z))
    for i in range(len(profile) - 1):
        for k in range(seg):
            j = (k + 1) % seg
            faces.append((i * seg + k, i * seg + j,
                          (i + 1) * seg + j, (i + 1) * seg + k))
    mesh = bpy.data.meshes.new('HelmetDome')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    dome = bpy.data.objects.new('HelmetDome', mesh)
    sc.collection.objects.link(dome)
    mesh.materials.append(STEEL)
    for p in mesh.polygons:
        p.use_smooth = True
    dome.parent = h
    prim(h, 'torus', 'HelmetBrim', (0, 0, 0.17), STEEL_D, major=0.61,
         minor=0.055)
    prim(h, 'box', 'HelmetNasal', (0, -0.58, 0.0), STEEL_D,
         dims=(0.11, 0.045, 0.36))
    prim(h, 'box', 'HelmetRidge', (0, 0.02, 0.97), STEEL_D,
         dims=(0.07, 0.72, 0.12))
    props['helmet'] = h

    # carry sack on the right shoulder, logs poking out (local +Z up,
    # holder on chest bone; local x = world x, local z = world up after
    # the -90 deg X rotation, holder loc is in chest-bone space where
    # Y is up and Z is front)
    h = holder('CarrySack', 'chest', loc=(-0.48, 0.04, -0.10),
               rot=(math.radians(-90), 0, 0))
    prim(h, 'sphere', 'SackBody', (0, 0, 0.06), TAN, radius=1.0,
         scale=(0.37, 0.33, 0.43))
    prim(h, 'torus', 'SackRope', (0, 0, 0.42), WOOD_D, major=0.15,
         minor=0.04)
    prim(h, 'cone', 'SackKnot', (0, 0, 0.56), TAN_D, radius=0.14,
         depth=0.28)
    prim(h, 'box', 'SackPatch', (-0.10, -0.31, 0.02), PATCH,
         rot=(math.radians(12), 0, math.radians(10)),
         dims=(0.26, 0.04, 0.26))
    for k, (dx, tilt) in enumerate(((-0.10, 18), (0.09, -14))):
        prim(h, 'cyl', f'SackLog{k}', (dx, 0.05, 0.72), WOOD,
             rot=(math.radians(tilt), math.radians(tilt * 0.6), 0),
             radius=0.075, depth=0.58)
        prim(h, 'cyl', f'SackLogEnd{k}',
             (dx - math.sin(math.radians(tilt * 0.6)) * 0.30,
              0.05 + math.sin(math.radians(tilt)) * 0.30, 1.0),
             LOG_END, rot=(math.radians(tilt),
                           math.radians(tilt * 0.6), 0),
             radius=0.075, depth=0.04)
    props['sack'] = h

    cape.data.materials.clear()
    cape.data.materials.append(toon_mat('cape_violet', (0.28, 0.09, 0.50)))

    def set_visible(holder_obj, vis):
        holder_obj.hide_render = not vis
        for c in holder_obj.children:
            c.hide_render = not vis

    # ------------------------------------------------------ pose overrides
    def set_bone(name, loc, y_dir, x_hint=(1, 0, 0)):
        pb = rig.pose.bones[name]
        y = Vector(y_dir).normalized()
        x = Vector(x_hint) - y * Vector(x_hint).dot(y)
        x.normalize()
        z = x.cross(y)
        m = Matrix.Identity(4)
        m.col[0][:3] = x
        m.col[1][:3] = y
        m.col[2][:3] = z
        m.translation = Vector(loc)
        pb.matrix = m
        bpy.context.view_layer.update()

    def dir_bow(deg):
        """Spine-bone Y direction bowed forward (front = -Y) by deg."""
        a = math.radians(deg)
        return (0, -math.sin(a), math.cos(a))

    def pose_pray(t):
        # Seated prayer on the Sit_Floor_Idle base (no KayKit clip
        # kneels, and a kneel/deep bow is fully occluded by the hood
        # at this camera): legs splayed by the clip, chest/head bow,
        # palms together in front of the chest. Gentle sway.
        s = math.sin(2 * math.pi * t)
        bow = 3.0 * s
        set_bone('chest', (0, 0.04, 0.62 - 0.01 * s), dir_bow(14 + bow))
        set_bone('head', (0, -0.04 - 0.02 * s, 0.88 - 0.02 * s),
                 dir_bow(25 + bow * 1.4))
        for side, sx in (('l', 1), ('r', -1)):
            elbow = (0.42 * sx, -0.14, 0.48)
            wrist = (0.03 * sx, -0.58, 0.66)
            set_bone(f'upperarm.{side}', (0.21 * sx, -0.02, 0.74),
                     Vector(elbow) - Vector((0.21 * sx, -0.02, 0.74)),
                     x_hint=(0, 0, 1))
            set_bone(f'lowerarm.{side}', elbow,
                     Vector(wrist) - Vector(elbow), x_hint=(0, 0, 1))
            set_bone(f'wrist.{side}', wrist, (0, -0.20, 0.98),
                     x_hint=(sx, 0, 0))
            set_bone(f'hand.{side}', wrist, (0, -0.20, 0.98),
                     x_hint=(sx, 0, 0))

    def pose_carry(t):
        # Right hand up gripping the sack at the shoulder while the
        # Walking_B cycle drives everything else.
        bpy.context.view_layer.update()
        shoulder = rig.pose.bones['upperarm.r'].matrix.translation.copy()
        delta = shoulder - Vector((-0.212, 0, 1.107))
        elbow = Vector((-0.56, -0.02, 0.76)) + delta * 0.6
        wrist = Vector((-0.44, -0.30, 1.16)) + delta * 0.8
        set_bone('upperarm.r', shoulder, elbow - shoulder, x_hint=(0, 0, 1))
        set_bone('lowerarm.r', elbow, wrist - elbow, x_hint=(0, 0, 1))
        set_bone('wrist.r', wrist, (0, -0.3, 0.95), x_hint=(-1, 0, 0))
        set_bone('hand.r', wrist, (0, -0.3, 0.95), x_hint=(-1, 0, 0))

    overrides = {'pray': pose_pray, 'carry': pose_carry}
    OVERRIDE_BONES = {
        'pray': ['chest', 'head',
                 'upperarm.l', 'lowerarm.l', 'wrist.l', 'hand.l',
                 'handslot.l', 'upperarm.r', 'lowerarm.r', 'wrist.r',
                 'hand.r', 'handslot.r'],
        'carry': ['upperarm.r', 'lowerarm.r', 'wrist.r', 'hand.r',
                  'handslot.r'],
    }
    _action_cache = {}

    def action_for(action, override):
        if not override:
            return bpy.data.actions[action]
        key = (action, override)
        if key not in _action_cache:
            act = bpy.data.actions[action].copy()
            act.name = f'{action}__{override}'
            bones = OVERRIDE_BONES[override]
            for fc in list(act.fcurves):
                if any(f'pose.bones["{b}"]' in fc.data_path
                       for b in bones):
                    act.fcurves.remove(fc)
            _action_cache[key] = act
        return _action_cache[key]

    # ------------------------------------------------------------ render
    wanted = []
    for sheet, (hue_off, sat, val, cape_vis, rows) in SHEETS.items():
        for row, action, prop_names, override in rows:
            if subset and sheet not in subset and \
                    f'{sheet}/{row}' not in subset:
                continue
            wanted.append((sheet, row, action, prop_names, override,
                           hue_off, sat, val, cape_vis))

    total_t0 = time.time()
    frames = 0
    for (sheet, row, action, prop_names, override,
         hue_off, sat, val, cape_vis) in wanted:
        combine.inputs[0].default_value = hue_off
        sat_mul.inputs[1].default_value = sat
        val_mul.inputs[1].default_value = val
        cape.hide_render = not cape_vis
        for name, holder_obj in props.items():
            set_visible(holder_obj, name in prop_names)
        rig.animation_data.action = action_for(action, override)
        f0, f1 = bpy.data.actions[action].frame_range
        out_dir = os.path.join(FRAMES_DIR, sheet)
        os.makedirs(out_dir, exist_ok=True)
        t0 = time.time()
        for i in range(COLS):
            f = f0 + (f1 - f0) * i / COLS
            sc.frame_set(int(f), subframe=f - int(f))
            if override:
                overrides[override](i / COLS)
            sc.render.filepath = os.path.join(out_dir, f'{row}_{i}.png')
            bpy.ops.render.render(write_still=True)
            frames += 1
        print(f'ROW {sheet}/{row} clip={action} props={prop_names} '
              f'override={override} {time.time() - t0:.1f}s', flush=True)
    print(f'RENDERED {frames} frames in {time.time() - total_t0:.1f}s '
          f'({(time.time() - total_t0) / max(frames, 1):.2f}s/frame)')


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if bpy is None or (argv and argv[0] == 'assemble'):
        assemble()
        return
    render(set(argv))
    # assemble with system python (Blender python has no PIL)
    import shutil
    import subprocess
    py = shutil.which('python3')
    if py:
        subprocess.run([py, os.path.abspath(__file__), 'assemble'],
                       check=False)
    else:
        print('python3 not found; run assemble manually')


if __name__ == '__main__':
    main()
