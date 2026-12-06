"""
Original weapon, hand and pickup models for Simple FPS Maker, built from simple
shapes in code and rendered with Blender (no downloaded models, no asset
libraries, no reference images). Run with:

  blender --background --factory-startup --python tools/art/models.py -- <outDir> [only]

It writes full-size renders to <outDir>; tools/art/sprites.py turns them into
the game's pixel-art sprites. See ASSET_LICENSES.md.
"""
import bpy
import bmesh
import json
import math
import os
import sys
from mathutils import Euler, Matrix, Vector

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(ARGS[0] if ARGS else 'tools/art/out/renders')
ONLY = ARGS[1].split(',') if len(ARGS) > 1 else None
os.makedirs(OUT, exist_ok=True)

R = math.radians
VIEW_W, VIEW_H = 1280, 800  # first-person frames, later halved to 640 x 400
PICKUP_PX = 384  # pickups, later reduced to 64 x 64

# --------------------------------------------------------------------- scene


def clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.lights, bpy.data.cameras):
        for item in list(coll):
            coll.remove(item)


scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = int(os.environ.get("SFM_SAMPLES", 48))
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'Standard'
scene.view_settings.look = 'None'
world = scene.world or bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs[0].default_value = (0.22, 0.23, 0.26, 1)
bg.inputs[1].default_value = 0.12


def _input(node, *names):
    for inp in node.inputs:
        if inp.identifier in names or inp.name in names:
            return inp
    raise KeyError(names)


MATS = {}


def mat(name, color, metal=0.0, rough=0.5, emit=None, strength=0.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    _input(b, 'Base Color').default_value = (*color, 1)
    _input(b, 'Metallic').default_value = metal
    _input(b, 'Roughness').default_value = rough
    if emit:
        _input(b, 'Emission Color', 'Emission').default_value = (*emit, 1)
        _input(b, 'Emission Strength').default_value = strength
    MATS[name] = m
    return m


GUNMETAL = lambda: mat('gunmetal', (0.07, 0.075, 0.085), 0.85, 0.38)
BLUED = lambda: mat('blued', (0.045, 0.05, 0.065), 0.9, 0.3)
POLY = lambda: mat('polymer', (0.035, 0.035, 0.038), 0.0, 0.55)
POLY_LIGHT = lambda: mat('polymer_light', (0.09, 0.09, 0.085), 0.0, 0.6)
WOOD = lambda: mat('wood', (0.30, 0.135, 0.05), 0.0, 0.45)
WOOD_DARK = lambda: mat('wood_dark', (0.17, 0.075, 0.03), 0.0, 0.5)
STEEL = lambda: mat('steel', (0.62, 0.64, 0.67), 1.0, 0.18)
GLOVE = lambda: mat('glove', (0.055, 0.05, 0.045), 0.0, 0.72)
GLOVE_PAD = lambda: mat('glove_pad', (0.11, 0.1, 0.085), 0.0, 0.8)
SLEEVE = lambda: mat('sleeve', (0.14, 0.15, 0.085), 0.0, 0.92)
SLEEVE_DARK = lambda: mat('sleeve_dark', (0.075, 0.08, 0.045), 0.0, 0.95)
OLIVE = lambda: mat('olive', (0.16, 0.18, 0.09), 0.1, 0.6)
RED = lambda: mat('warhead_red', (0.5, 0.05, 0.03), 0.2, 0.4)
BRASS = lambda: mat('brass', (0.6, 0.42, 0.12), 1.0, 0.3)
FLASH = lambda: mat('flash', (1.0, 0.6, 0.2), 0.0, 1.0, emit=(1.0, 0.5, 0.12), strength=4.0)
FLASH_CORE = lambda: mat('flash_core', (1.0, 0.9, 0.6), 0.0, 1.0, emit=(1.0, 0.85, 0.45), strength=9.0)
WHITE_CASE = lambda: mat('case_white', (0.78, 0.78, 0.74), 0.0, 0.42)
GREEN = lambda: mat('first_aid_green', (0.03, 0.42, 0.16), 0.0, 0.45)
ARMOR_BLUE = lambda: mat('armor_blue', (0.07, 0.11, 0.2), 0.0, 0.7)
ARMOR_PLATE = lambda: mat('armor_plate', (0.22, 0.25, 0.28), 0.6, 0.35)
STRAP = lambda: mat('strap', (0.03, 0.03, 0.03), 0.0, 0.8)
YELLOW = lambda: mat('stripe_yellow', (0.75, 0.55, 0.05), 0.0, 0.5)

COLL = scene.collection


def link(name, me, m, parent, loc, rot):
    ob = bpy.data.objects.new(name, me)
    COLL.objects.link(ob)
    if m is not None:
        ob.data.materials.append(m)
    ob.parent = parent
    ob.location = loc
    ob.rotation_euler = Euler([R(a) for a in rot], 'XYZ')
    return ob


def bevel(ob, width, segments=2):
    if width > 0:
        mod = ob.modifiers.new('bevel', 'BEVEL')
        mod.width = width
        mod.segments = segments
        mod.limit_method = 'ANGLE'
    return ob


def empty(name, parent=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    ob = bpy.data.objects.new(name, None)
    COLL.objects.link(ob)
    ob.parent = parent
    ob.location = loc
    ob.rotation_euler = Euler([R(a) for a in rot], 'XYZ')
    return ob


def box(parent, size, loc=(0, 0, 0), rot=(0, 0, 0), m=None, bev=0.002, name='box'):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return bevel(link(name, me, m, parent, loc, rot), bev)


def cyl(parent, r, length, loc=(0, 0, 0), rot=(0, 0, 0), m=None, r2=None, seg=20, bev=0.0, name='cyl', axis='Y'):
    """A cylinder (or cone, with r2) along the local axis given, centred on loc."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=length)
    if axis == 'Y':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(R(-90), 4, 'X'))
    elif axis == 'X':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(R(90), 4, 'Y'))
    ax = {'X': Vector((1, 0, 0)), 'Y': Vector((0, 1, 0)), 'Z': Vector((0, 0, 1))}[axis]
    for f in bm.faces:
        f.smooth = abs(f.normal.dot(ax)) < 0.5
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return bevel(link(name, me, m, parent, loc, rot), bev)


def ball(parent, r, loc=(0, 0, 0), scale=(1, 1, 1), m=None, name='ball'):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=r)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
    for f in bm.faces:
        f.smooth = True
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(name, me, m, parent, loc, (0, 0, 0))


def prism(parent, profile, thickness, loc=(0, 0, 0), rot=(0, 0, 0), m=None, bev=0.0015, name='prism'):
    """A side profile [(y, z), ...] (counter-clockwise seen from +X) extruded across X."""
    bm = bmesh.new()
    vs = [bm.verts.new((-thickness / 2, y, z)) for y, z in profile]
    face = bm.faces.new(vs)
    res = bmesh.ops.extrude_face_region(bm, geom=[face])
    moved = [e for e in res['geom'] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=moved, vec=(thickness, 0, 0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return bevel(link(name, me, m, parent, loc, rot), bev)


def flash_star(parent, loc, size, rot=(0, 0, 0), name='flash'):
    """A muzzle flash: crossed star-shaped blades plus a bright core, pointing along +Y."""
    root = empty(name, parent, loc, rot)
    pts = []
    n = 7
    for i in range(n * 2):
        a = i / (n * 2) * math.tau
        rr = size if i % 2 == 0 else size * 0.38
        pts.append((math.cos(a) * rr, math.sin(a) * rr))
    for k in range(3):
        prof = [(y * 0.9 + size * 0.55, z) for y, z in pts]
        prism(root, prof, 0.002, (0, 0, 0), (0, k * 60, 0), FLASH(), bev=0, name=f'{name}_blade{k}')
    cyl(root, size * 0.32, size * 1.4, (0, size * 0.6, 0), m=FLASH_CORE(), r2=size * 0.05, name=f'{name}_core')
    ball(root, size * 0.35, (0, size * 0.1, 0), m=FLASH_CORE(), name=f'{name}_ball')
    return root


# --------------------------------------------------------------------- hands


def grip_hand(parent, loc, rot, side='R', name='hand'):
    """
    A gloved hand closed around a vertical grip at loc (grip axis = local Z,
    front of the grip = local +Y). The forearm leaves backwards and down.
    """
    s = 1 if side == 'R' else -1
    h = empty(name, parent, loc, rot)
    # Back of the hand / palm wrapping the rear and outer side of the grip.
    box(h, (0.05, 0.045, 0.095), (s * 0.016, -0.03, 0.0), (0, 0, s * 8), GLOVE(), bev=0.012, name=f'{name}_palm')
    box(h, (0.012, 0.05, 0.075), (s * 0.03, -0.012, 0.0), (0, 0, 0), GLOVE_PAD(), bev=0.005, name=f'{name}_knuckles')
    # Fingers curled round the front of the grip, one above the other.
    for i, z in enumerate((0.03, 0.009, -0.012, -0.032)):
        ln = 0.056 - abs(i - 1.3) * 0.004
        cyl(h, 0.0115, ln, (s * 0.004, 0.03, z), (0, 0, 0), GLOVE(), seg=12, bev=0.004, name=f'{name}_finger{i}', axis='X')
        ball(h, 0.0118, (-s * ln / 2 + s * 0.004, 0.024, z), m=GLOVE(), name=f'{name}_tip{i}')
    # Thumb over the inner side.
    cyl(h, 0.012, 0.06, (-s * 0.024, 0.006, 0.04), (R(0) * 0, 0, 0), GLOVE(), seg=12, bev=0.004, name=f'{name}_thumb')
    ball(h, 0.0125, (-s * 0.024, 0.036, 0.04), m=GLOVE(), name=f'{name}_thumbtip')
    # Wrist, cuff and sleeve going back and down out of the picture.
    arm = empty(f'{name}_arm', h, (s * 0.012, -0.05, -0.03), (58, 0, s * 4))
    cyl(arm, 0.032, 0.09, (0, -0.045, 0), m=GLOVE(), seg=16, name=f'{name}_wrist')
    cyl(arm, 0.04, 0.035, (0, -0.1, 0), m=SLEEVE_DARK(), seg=18, name=f'{name}_cuff')
    cyl(arm, 0.047, 0.36, (0, -0.29, 0), m=SLEEVE(), r2=0.056, seg=18, name=f'{name}_sleeve')
    return h


def support_hand(parent, loc, rot, side='L', name='support'):
    """
    A gloved hand cupping a horizontal bar from below (a forend or handguard
    along local +Y), fingers coming up the far side, thumb on the near side.
    """
    s = 1 if side == 'R' else -1
    h = empty(name, parent, loc, rot)
    box(h, (0.06, 0.1, 0.034), (s * 0.004, 0, -0.03), (0, 0, 0), GLOVE(), bev=0.013, name=f'{name}_palm')
    for i, y in enumerate((0.034, 0.012, -0.01, -0.032)):
        cyl(h, 0.0115, 0.05, (-s * 0.03, y, -0.005), (0, R(0), 0), GLOVE(), seg=12, bev=0.004, name=f'{name}_finger{i}', axis='Z')
        ball(h, 0.012, (-s * 0.03, y, 0.02), m=GLOVE(), name=f'{name}_tip{i}')
    cyl(h, 0.012, 0.06, (s * 0.032, 0.015, -0.006), (0, 0, 0), GLOVE(), seg=12, bev=0.004, name=f'{name}_thumb')
    arm = empty(f'{name}_arm', h, (s * 0.01, -0.04, -0.045), (62, 0, s * -18))
    cyl(arm, 0.032, 0.08, (0, -0.035, 0), m=GLOVE(), seg=16, name=f'{name}_wrist')
    cyl(arm, 0.04, 0.035, (0, -0.09, 0), m=SLEEVE_DARK(), seg=18, name=f'{name}_cuff')
    cyl(arm, 0.047, 0.36, (0, -0.28, 0), m=SLEEVE(), r2=0.056, seg=18, name=f'{name}_sleeve')
    return h


# --------------------------------------------------------------------- weapons
# Each builder makes the weapon in its own frame: +Y towards the muzzle, +Z up,
# the main grip near the origin. It returns (root, parts) where parts holds
# moving pieces and the muzzle position for flashes.


def build_knife(root, upright=False):
    if upright:  # in the hand: handle along Z, blade up out of the fist
        root = empty('knife_upright', root, (0, 0, 0), (90, 0, 0))
    blade = empty('blade', root, (0, 0.06, 0))
    prof = [(0, -0.012), (0.12, -0.014), (0.165, 0.0), (0.135, 0.012), (0.05, 0.016), (0, 0.014)]
    prism(blade, prof, 0.0045, m=STEEL(), bev=0.0012, name='blade_body')
    prism(blade, [(0.0, 0.006), (0.11, 0.004), (0.13, 0.009), (0.05, 0.013), (0, 0.012)], 0.0048, m=mat('blade_edge', (0.8, 0.82, 0.85), 1.0, 0.1), bev=0.0, name='blade_bevel')
    box(root, (0.012, 0.012, 0.052), (0, 0.058, 0.0), m=GUNMETAL(), bev=0.003, name='guard')
    cyl(root, 0.014, 0.1, (0, 0.0, 0.0), m=POLY(), seg=12, bev=0.003, name='handle')
    for i in range(5):
        cyl(root, 0.0152, 0.006, (0, -0.035 + i * 0.018, 0), m=POLY_LIGHT(), seg=12, name=f'ring{i}')
    cyl(root, 0.016, 0.014, (0, -0.056, 0), m=GUNMETAL(), seg=12, bev=0.003, name='pommel')
    return {'muzzle': (0, 0.0, 0.22) if upright else (0, 0.22, 0)}


def build_pistol(root):
    slide = empty('slide', root, (0, 0, 0))
    box(slide, (0.026, 0.19, 0.03), (0, 0.06, 0.055), m=GUNMETAL(), bev=0.003, name='slide_body')
    for i in range(7):
        box(slide, (0.0275, 0.003, 0.02), (0, -0.025 + i * 0.006, 0.055), m=BLUED(), bev=0, name=f'serration{i}')
    box(slide, (0.006, 0.01, 0.008), (0, 0.15, 0.074), m=BLUED(), bev=0.001, name='front_sight')
    box(slide, (0.022, 0.012, 0.009), (0, -0.028, 0.074), m=BLUED(), bev=0.001, name='rear_sight')
    box(slide, (0.012, 0.035, 0.006), (0.0, 0.07, 0.071), m=BLUED(), bev=0.001, name='ejection_port')
    cyl(root, 0.007, 0.012, (0, 0.157, 0.058), m=BLUED(), seg=16, name='barrel_tip')
    box(root, (0.024, 0.15, 0.022), (0, 0.065, 0.03), m=POLY(), bev=0.003, name='frame')
    box(root, (0.022, 0.03, 0.01), (0, 0.11, 0.016), m=POLY(), bev=0.002, name='rail')
    prism(root, [(-0.03, 0.022), (0.01, 0.022), (0.0, -0.07), (-0.045, -0.075)], 0.028, m=POLY(), bev=0.004, name='grip')
    prism(root, [(0.0, 0.02), (0.04, 0.02), (0.042, 0.0), (0.032, -0.006), (0.006, -0.004)], 0.016, m=POLY(), bev=0.002, name='trigger_guard')
    box(root, (0.004, 0.006, 0.016), (0, 0.022, 0.008), (15, 0, 0), BLUED(), bev=0.001, name='trigger')
    box(root, (0.03, 0.05, 0.01), (0, -0.022, -0.076), (-12, 0, 0), POLY_LIGHT(), bev=0.003, name='mag_base')
    return {'muzzle': (0, 0.165, 0.058), 'slide': slide}


def build_shotgun(root):
    cyl(root, 0.012, 0.62, (0, 0.34, 0.035), m=BLUED(), seg=20, name='barrel')
    cyl(root, 0.0115, 0.5, (0, 0.28, 0.008), m=BLUED(), seg=20, name='mag_tube')
    cyl(root, 0.0125, 0.012, (0, 0.53, 0.008), m=GUNMETAL(), seg=20, name='tube_cap')
    box(root, (0.012, 0.03, 0.045), (0, 0.6, 0.022), m=GUNMETAL(), bev=0.002, name='barrel_clamp')
    box(root, (0.005, 0.012, 0.01), (0, 0.64, 0.05), m=BRASS(), bev=0.001, name='bead_sight')
    box(root, (0.034, 0.2, 0.06), (0, 0.0, 0.03), m=BLUED(), bev=0.004, name='receiver')
    box(root, (0.035, 0.05, 0.018), (0.0, 0.03, 0.036), m=GUNMETAL(), bev=0.002, name='ejection')
    pump = empty('pump', root, (0, 0, 0))
    cyl(pump, 0.022, 0.16, (0, 0.24, 0.012), m=WOOD(), seg=18, bev=0.004, name='forend')
    for i in range(6):
        cyl(pump, 0.0228, 0.008, (0, 0.18 + i * 0.022, 0.012), m=WOOD_DARK(), seg=18, name=f'forend_rib{i}')
    prism(root, [(-0.1, 0.05), (-0.09, 0.0), (-0.12, -0.05), (-0.17, -0.07), (-0.42, -0.06), (-0.42, 0.05)], 0.036, m=WOOD(), bev=0.006, name='stock')
    box(root, (0.038, 0.02, 0.12), (0, -0.43, -0.005), m=POLY(), bev=0.004, name='butt_pad')
    prism(root, [(-0.01, 0.0), (0.04, 0.0), (0.04, -0.02), (0.0, -0.022)], 0.016, m=BLUED(), bev=0.002, name='trigger_guard')
    return {'muzzle': (0, 0.655, 0.035), 'pump': pump}


def build_rifle(root):
    box(root, (0.036, 0.26, 0.055), (0, 0.05, 0.03), m=GUNMETAL(), bev=0.004, name='receiver')
    box(root, (0.04, 0.22, 0.05), (0, 0.29, 0.032), m=POLY(), bev=0.006, name='handguard')
    for i in range(6):
        box(root, (0.041, 0.016, 0.008), (0, 0.205 + i * 0.034, 0.038), m=POLY_LIGHT(), bev=0, name=f'vent{i}')
    cyl(root, 0.009, 0.16, (0, 0.47, 0.035), m=BLUED(), seg=16, name='barrel')
    cyl(root, 0.014, 0.05, (0, 0.56, 0.035), m=BLUED(), seg=16, bev=0.002, name='muzzle_brake')
    for i in range(3):
        box(root, (0.015, 0.004, 0.03), (0, 0.548 + i * 0.012, 0.035), m=GUNMETAL(), bev=0, name=f'brake_slot{i}')
    box(root, (0.024, 0.46, 0.008), (0, 0.18, 0.062), m=BLUED(), bev=0.001, name='top_rail')
    for i in range(14):
        box(root, (0.026, 0.006, 0.004), (0, -0.04 + i * 0.03, 0.068), m=GUNMETAL(), bev=0, name=f'rail_tooth{i}')
    box(root, (0.03, 0.06, 0.04), (0, 0.0, 0.09), m=POLY(), bev=0.005, name='sight_body')
    box(root, (0.022, 0.006, 0.022), (0, 0.032, 0.093), m=mat('lens', (0.1, 0.2, 0.25), 0.2, 0.05), bev=0.001, name='sight_lens')
    box(root, (0.006, 0.012, 0.03), (0, 0.4, 0.08), m=BLUED(), bev=0.001, name='front_post')
    # Curved magazine.
    front = [(0.09 + 0.03 * math.sin(t / 6 * 0.9), -0.0 - 0.15 * t / 6) for t in range(7)]
    back = [(0.045 + 0.05 * math.sin(t / 6 * 0.9), -0.0 - 0.14 * t / 6) for t in range(7)]
    prism(root, [*reversed(back), *front], 0.024, m=POLY_LIGHT(), bev=0.003, name='magazine')
    prism(root, [(-0.03, 0.005), (0.005, 0.005), (-0.01, -0.08), (-0.045, -0.085)], 0.028, m=POLY(), bev=0.004, name='grip')
    prism(root, [(-0.08, 0.05), (-0.08, 0.01), (-0.3, -0.03), (-0.32, -0.035), (-0.32, 0.06), (-0.1, 0.06)], 0.03, m=POLY(), bev=0.005, name='stock')
    box(root, (0.008, 0.18, 0.012), (0.0, -0.2, 0.03), m=BLUED(), bev=0.001, name='stock_tube')
    return {'muzzle': (0, 0.59, 0.035)}


def build_minigun(root):
    barrels = empty('barrels', root, (0, 0.25, 0.0))
    for i in range(6):
        a = i / 6 * math.tau
        cyl(barrels, 0.0105, 0.55, (math.cos(a) * 0.03, 0.12, math.sin(a) * 0.03), m=BLUED(), seg=14, name=f'barrel{i}')
        cyl(barrels, 0.0062, 0.012, (math.cos(a) * 0.03, 0.397, math.sin(a) * 0.03), m=mat('bore', (0.005, 0.005, 0.005), 0.0, 1.0), seg=10, name=f'bore{i}')
    for y in (-0.08, 0.2, 0.36):
        cyl(barrels, 0.046, 0.022, (0, y, 0), m=GUNMETAL(), seg=24, bev=0.003, name=f'clamp{y}')
    cyl(barrels, 0.014, 0.6, (0, 0.1, 0), m=GUNMETAL(), seg=12, name='spindle')
    cyl(root, 0.058, 0.2, (0, 0.06, 0), m=GUNMETAL(), seg=28, bev=0.006, name='housing')
    box(root, (0.12, 0.16, 0.1), (0, -0.09, 0.0), m=OLIVE(), bev=0.01, name='motor')
    box(root, (0.125, 0.04, 0.03), (0, -0.04, 0.0), m=YELLOW(), bev=0.003, name='stripe')
    box(root, (0.02, 0.16, 0.02), (0, 0.02, 0.085), m=POLY(), bev=0.005, name='carry_bar')
    box(root, (0.02, 0.02, 0.06), (0, -0.06, 0.06), m=POLY(), bev=0.004, name='carry_post_back')
    box(root, (0.02, 0.02, 0.06), (0, 0.09, 0.06), m=POLY(), bev=0.004, name='carry_post_front')
    prism(root, [(-0.17, -0.02), (-0.13, -0.02), (-0.15, -0.13), (-0.19, -0.13)], 0.034, m=POLY(), bev=0.005, name='rear_grip')
    for i in range(5):
        box(root, (0.05, 0.035, 0.03), (0.07 + i * 0.006, -0.06 - i * 0.03, -0.07 - i * 0.045), (25 + i * 6, 0, -10), BRASS(), bev=0.004, name=f'belt{i}')
    return {'muzzle': (0, 0.66, 0.0), 'barrels': barrels}


def build_rocket(root):
    cyl(root, 0.052, 0.82, (0, 0.18, 0.06), m=OLIVE(), seg=28, bev=0.003, name='tube')
    cyl(root, 0.06, 0.06, (0, 0.6, 0.06), m=OLIVE(), r2=0.066, seg=28, bev=0.002, name='front_flare')
    cyl(root, 0.045, 0.01, (0, 0.632, 0.06), m=mat('tube_dark', (0.01, 0.01, 0.01), 0, 1), seg=28, name='tube_mouth')
    cyl(root, 0.058, 0.05, (0, -0.24, 0.06), m=OLIVE(), r2=0.07, seg=28, bev=0.002, name='rear_flare')
    for y in (0.4, 0.0):
        cyl(root, 0.056, 0.03, (0, y, 0.06), m=STRAP(), seg=28, name=f'band{y}')
    cyl(root, 0.033, 0.07, (0, 0.6, 0.06), m=RED(), r2=0.002, seg=20, name='warhead')
    box(root, (0.03, 0.09, 0.05), (-0.065, 0.2, 0.1), m=POLY(), bev=0.006, name='sight_box')
    cyl(root, 0.012, 0.03, (-0.065, 0.25, 0.1), m=mat('lens', (0.1, 0.2, 0.25), 0.2, 0.05), seg=14, name='sight_glass')
    prism(root, [(-0.03, 0.02), (0.02, 0.02), (0.0, -0.09), (-0.045, -0.09)], 0.03, m=POLY(), bev=0.005, name='grip')
    prism(root, [(0.2, 0.02), (0.24, 0.02), (0.23, -0.07), (0.2, -0.07)], 0.028, m=POLY(), bev=0.005, name='front_grip')
    box(root, (0.012, 0.6, 0.01), (0.05, 0.15, 0.06), m=YELLOW(), bev=0.001, name='stripe')
    return {'muzzle': (0, 0.66, 0.06)}


BUILDERS = {
    'knife': build_knife,
    'pistol': build_pistol,
    'shotgun': build_shotgun,
    'rifle': build_rifle,
    'minigun': build_minigun,
    'rocket': build_rocket,
}


def add_hands(name, root):
    if name == 'knife':
        grip_hand(root, (0, -0.012, 0.0), (0, 0, 0), 'R', 'hand_r')
    elif name == 'pistol':
        grip_hand(root, (0, -0.022, -0.03), (-12, 0, 0), 'R', 'hand_r')
        grip_hand(root, (-0.03, -0.012, -0.04), (-12, 8, -12), 'L', 'hand_l')
    elif name == 'shotgun':
        grip_hand(root, (0, -0.11, -0.02), (-35, 0, 0), 'R', 'hand_r')
        support_hand(root, (0, 0.24, 0.012), (0, 0, 0), 'L', 'hand_l')
    elif name == 'rifle':
        grip_hand(root, (0, -0.02, -0.035), (-14, 0, 0), 'R', 'hand_r')
        support_hand(root, (0, 0.27, 0.03), (0, 0, 0), 'L', 'hand_l')
    elif name == 'minigun':
        grip_hand(root, (0, -0.17, -0.075), (-8, 0, 0), 'R', 'hand_r')
        support_hand(root, (-0.01, 0.07, -0.04), (0, -25, 0), 'L', 'hand_l')
    elif name == 'rocket':
        grip_hand(root, (0, -0.02, -0.035), (-8, 0, 0), 'R', 'hand_r')
        grip_hand(root, (0, 0.22, -0.025), (-8, 0, 0), 'L', 'hand_l')


# How each weapon sits in front of the camera: (x, forward, z), (rx, ry, rz), plus frames.
VIEW = {
    'knife': ((0.085, 0.24, -0.15), (-50, -15, 18)),
    'pistol': ((0.045, 0.24, -0.1), (6, -12, 13)),
    'shotgun': ((0.06, 0.33, -0.16), (5, -10, 9)),
    'rifle': ((0.06, 0.32, -0.155), (5, -10, 9)),
    'minigun': ((0.09, 0.42, -0.2), (6, -10, 9)),
    'rocket': ((0.1, 0.3, -0.17), (4, -8, 5)),
}

VIEW_SCALE = {
    'pistol': (1.25, 1.0, 1.1),
    'shotgun': (1.35, 1.0, 1.2),
    'rifle': (1.35, 1.0, 1.2),
    'minigun': (1.2, 1.0, 1.15),
    'rocket': (1.0, 1.0, 1.0),
    'knife': (1.2, 1.2, 1.2),
}

# Frames per weapon: name -> (offset (x, y, z), extra rotation (deg), flash on?, special)
FRAMES = {
    'knife': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((-0.04, 0.05, 0.02), (-25, 0, 25), False, None),
        'fire2': ((-0.07, 0.06, 0.0), (-40, 0, 40), False, None),
    },
    'pistol': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.02, 0.012), (-8, 0, 0), True, ('slide', -0.02)),
        'fire2': ((0, -0.01, 0.006), (-4, 0, 0), False, ('slide', -0.01)),
    },
    'shotgun': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.04, 0.02), (-9, 0, 0), True, None),
        'fire2': ((0, -0.02, 0.008), (-4, 0, 0), False, ('pump', -0.08)),
        'fire3': ((0, -0.01, 0.0), (-2, 0, 0), False, ('pump', -0.04)),
    },
    'rifle': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.018, 0.008), (-4, 0, 0), True, None),
        'fire2': ((0, -0.008, 0.004), (-2, 0, 0), False, None),
    },
    'minigun': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.012, 0.004), (-1.5, 0, 0), True, ('spin', 30)),
        'fire2': ((0, -0.006, 0.002), (-0.8, 0, 0), True, ('spin', 60)),
    },
    'rocket': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.05, 0.02), (-6, 0, 0), True, None),
        'fire2': ((0, -0.025, 0.01), (-3, 0, 0), False, None),
    },
}

FLASH_SIZE = {'pistol': 0.05, 'shotgun': 0.085, 'rifle': 0.06, 'minigun': 0.07, 'rocket': 0.11}


def lights_view():
    def area(name, loc, rot, power, size, color=(1, 1, 1)):
        l = bpy.data.lights.new(name, 'AREA')
        l.energy = power
        l.size = size
        l.color = color
        ob = bpy.data.objects.new(name, l)
        COLL.objects.link(ob)
        ob.location = loc
        ob.rotation_euler = Euler([R(a) for a in rot], 'XYZ')
    area('key', (-0.45, 0.05, 0.45), (45, -40, 0), 7, 0.6, (1.0, 0.94, 0.86))
    area('fill', (0.5, 0.0, -0.15), (100, 45, 0), 0.8, 1.0, (0.75, 0.82, 1.0))
    area('rim', (0.2, 0.9, 0.35), (-65, 10, 0), 5, 0.5, (0.9, 0.95, 1.0))


def camera_view():
    cam = bpy.data.cameras.new('view')
    cam.sensor_fit = 'VERTICAL'
    cam.angle_y = R(58)
    cam.clip_start = 0.01
    ob = bpy.data.objects.new('view', cam)
    COLL.objects.link(ob)
    ob.location = (0, 0, 0)
    ob.rotation_euler = Euler((R(90), 0, 0), 'XYZ')
    scene.camera = ob
    return ob


def project(cam, point):
    from bpy_extras.object_utils import world_to_camera_view
    co = world_to_camera_view(scene, cam, Vector(point))
    return [co.x, 1 - co.y]


def render(path):
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def render_view(name, meta):
    clear_scene()
    lights_view()
    cam = camera_view()
    scene.render.resolution_x = VIEW_W
    scene.render.resolution_y = VIEW_H
    (loc, rot) = VIEW[name]
    holder = empty('holder', None, loc, rot)
    # View weapons are drawn a little chunkier than life, as retro shooters do.
    holder.scale = VIEW_SCALE.get(name, (1, 1, 1))
    root = empty('gun', holder)
    parts = build_knife(root, upright=True) if name == 'knife' else BUILDERS[name](root)
    add_hands(name, root)
    flash = None
    if name in FLASH_SIZE:
        flash = flash_star(root, parts['muzzle'], FLASH_SIZE[name])
    info = {}
    for frame, (off, drot, show_flash, special) in FRAMES[name].items():
        root.location = off
        root.rotation_euler = Euler([R(a) for a in drot], 'XYZ')
        if 'slide' in parts:
            parts['slide'].location = (0, 0, 0)
        if 'pump' in parts:
            parts['pump'].location = (0, 0, 0)
        if 'barrels' in parts:
            parts['barrels'].rotation_euler = Euler((0, 0, 0), 'XYZ')
        if special:
            kind, amount = special
            if kind in ('slide', 'pump'):
                parts[kind].location = (0, amount, 0)
            elif kind == 'spin':
                parts['barrels'].rotation_euler = Euler((0, R(amount), 0), 'XYZ')
        if flash is not None:
            for ob in [flash, *flash.children_recursive]:
                ob.hide_render = not show_flash
        bpy.context.view_layer.update()
        muzzle_world = root.matrix_world @ Vector(parts['muzzle'])
        info[frame] = {'muzzle': project(cam, muzzle_world)}
        render(os.path.join(OUT, f'view_{name}_{frame}.png'))
    meta[name] = info


# --------------------------------------------------------------------- pickups


def build_health(root):
    box(root, (0.34, 0.22, 0.13), (0, 0, 0.065), m=WHITE_CASE(), bev=0.018, name='case')
    box(root, (0.345, 0.225, 0.012), (0, 0, 0.09), m=mat('case_seam', (0.35, 0.35, 0.33), 0, 0.6), bev=0.004, name='seam')
    box(root, (0.12, 0.004, 0.09), (0, -0.11, 0.065), m=GREEN(), bev=0.003, name='front_label')
    box(root, (0.07, 0.006, 0.02), (0, -0.112, 0.065), m=WHITE_CASE(), bev=0.001, name='cross_h')
    box(root, (0.02, 0.006, 0.07), (0, -0.112, 0.065), m=WHITE_CASE(), bev=0.001, name='cross_v')
    for x in (-0.12, 0.12):
        box(root, (0.03, 0.01, 0.03), (x, -0.112, 0.1), m=GUNMETAL(), bev=0.003, name=f'latch{x}')
    box(root, (0.12, 0.02, 0.02), (0, 0.0, 0.16), m=POLY(), bev=0.008, name='handle_top')
    for x in (-0.05, 0.05):
        box(root, (0.018, 0.02, 0.035), (x, 0, 0.145), m=POLY(), bev=0.006, name=f'handle_post{x}')


def build_armor(root):
    # A vest standing upright: front body, plate, shoulder straps, side panels, pouches.
    box(root, (0.36, 0.08, 0.46), (0, 0, 0.27), m=ARMOR_BLUE(), bev=0.03, name='body')
    box(root, (0.26, 0.03, 0.3), (0, -0.045, 0.3), m=ARMOR_PLATE(), bev=0.02, name='plate')
    box(root, (0.2, 0.005, 0.02), (0, -0.062, 0.42), m=YELLOW(), bev=0.002, name='plate_stripe')
    for x in (-0.12, 0.12):
        box(root, (0.08, 0.1, 0.12), (x, 0.0, 0.55), m=ARMOR_BLUE(), bev=0.025, name=f'shoulder{x}')
        box(root, (0.04, 0.012, 0.32), (x, -0.045, 0.3), m=STRAP(), bev=0.003, name=f'strap{x}')
    box(root, (0.4, 0.09, 0.06), (0, 0.0, 0.07), m=STRAP(), bev=0.01, name='belt')
    for x in (-0.1, 0.0, 0.1):
        box(root, (0.075, 0.04, 0.09), (x, -0.06, 0.12), m=ARMOR_BLUE(), bev=0.012, name=f'pouch{x}')
        box(root, (0.075, 0.042, 0.02), (x, -0.062, 0.17), m=STRAP(), bev=0.004, name=f'pouch_flap{x}')
    # Neck cut-out suggested by a dark collar.
    box(root, (0.16, 0.09, 0.03), (0, 0.0, 0.5), m=STRAP(), bev=0.012, name='collar')


def build_ammo_bullets(root):
    """An olive steel ammo can with a carry handle, and a few loose rounds in front."""
    can = mat('ammo_can', (0.12, 0.15, 0.06), 0.35, 0.55)
    box(root, (0.27, 0.12, 0.17), (0, 0, 0.085), m=can, bev=0.01, name='can')
    box(root, (0.275, 0.125, 0.025), (0, 0, 0.165), m=mat('ammo_lid', (0.1, 0.12, 0.05), 0.4, 0.5), bev=0.006, name='lid')
    box(root, (0.2, 0.004, 0.03), (0, -0.062, 0.1), m=YELLOW(), bev=0.001, name='stencil')
    box(root, (0.09, 0.02, 0.012), (0, 0, 0.2), m=GUNMETAL(), bev=0.004, name='handle')
    for x in (-0.04, 0.04):
        box(root, (0.012, 0.02, 0.03), (x, 0, 0.185), m=GUNMETAL(), bev=0.003, name=f'handle_post{x}')
    copper = mat('copper', (0.55, 0.25, 0.1), 1.0, 0.35)
    for i, y in enumerate((-0.085, -0.105, -0.125)):
        x = -0.03 + i * 0.012
        cyl(root, 0.009, 0.05, (x, y, 0.009), m=BRASS(), seg=10, name=f'round{i}', axis='X')
        cyl(root, 0.009, 0.016, (x + 0.033, y, 0.009), m=copper, r2=0.002, seg=10, name=f'tip{i}', axis='X')


def build_ammo_shells(root):
    """A red card box of shotgun shells, lid open, the shells standing in rows."""
    card = mat('shell_box', (0.42, 0.06, 0.04), 0.0, 0.7)
    box(root, (0.22, 0.13, 0.09), (0, 0, 0.045), m=card, bev=0.004, name='box')
    box(root, (0.22, 0.012, 0.12), (0, 0.072, 0.15), rot=(-18, 0, 0), m=card, bev=0.003, name='lid')
    box(root, (0.14, 0.004, 0.035), (0, -0.066, 0.05), m=WHITE_CASE(), bev=0.001, name='label')
    hull = mat('shell_hull', (0.55, 0.05, 0.04), 0.0, 0.35)
    for row in range(2):
        for col in range(5):
            x = -0.08 + col * 0.04
            y = -0.03 + row * 0.045
            cyl(root, 0.016, 0.06, (x, y, 0.105), m=hull, seg=12, name=f'hull{row}{col}', axis='Z')
            cyl(root, 0.0165, 0.018, (x, y, 0.082), m=BRASS(), seg=12, name=f'base{row}{col}', axis='Z')


def build_ammo_rockets(root):
    """Two rockets resting on wooden blocks."""
    for x in (-0.07, 0.07):
        cyl(root, 0.038, 0.32, (x, 0, 0.075), m=OLIVE(), seg=18, name=f'body{x}', axis='Y')
        cyl(root, 0.038, 0.1, (x, -0.2, 0.075), m=RED(), r2=0.004, seg=18, name=f'warhead{x}', axis='Y')
        for k in range(4):
            box(root, (0.004, 0.06, 0.05), (x, 0.17, 0.075), rot=(0, k * 45, 0), m=GUNMETAL(), bev=0.001, name=f'fin{x}{k}')
    for y in (-0.08, 0.1):
        box(root, (0.26, 0.05, 0.035), (0, y, 0.018), m=WOOD(), bev=0.004, name=f'block{y}')


KEY_COLORS = {'red': (0.8, 0.04, 0.03), 'blue': (0.04, 0.2, 0.9), 'yellow': (0.95, 0.72, 0.03)}


def build_keycard(root, color):
    """A security keycard standing on its edge, leaning back a little: coloured band, chip, hole."""
    c = KEY_COLORS[color]
    band = mat(f'key_{color}', c, 0.0, 0.35, emit=c, strength=0.35)
    body = mat('key_body', (0.82, 0.82, 0.78), 0.0, 0.4)
    card = empty('card', root, (0, 0, 0.0), (-12, 0, 0))
    box(card, (0.17, 0.008, 0.11), (0, 0, 0.055), m=body, bev=0.006, name='card')
    box(card, (0.172, 0.01, 0.05), (0, 0, 0.085), m=band, bev=0.004, name='band')
    box(card, (0.035, 0.011, 0.028), (-0.045, 0, 0.035), m=BRASS(), bev=0.002, name='chip')
    box(card, (0.07, 0.011, 0.008), (0.035, 0, 0.03), m=STRAP(), bev=0.001, name='stripe')
    cyl(card, 0.009, 0.014, (0.065, 0, 0.098), m=STRAP(), seg=12, name='hole', axis='Y')


PICKUPS = {
    'pickup_knife': ('knife', (0, 0, 0.012), (0, 90, 30), 0.9),
    'pickup_pistol': ('pistol', (0, 0, 0.015), (0, 90, 30), 0.9),
    'pickup_shotgun': ('shotgun', (0, 0, 0.02), (0, 90, 30), 1.0),
    'pickup_rifle': ('rifle', (0, 0, 0.03), (0, 90, 30), 1.0),
    'pickup_minigun': ('minigun', (0, 0, 0.06), (0, 0, 35), 1.0),
    'pickup_rocket': ('rocket', (0, 0, 0.06), (0, 0, 35), 1.0),
    'pickup_health': ('health', (0, 0, 0), (0, 0, -25), 1.0),
    'pickup_armor': ('armor', (0, 0, 0), (0, 0, -20), 1.0),
    'ammo_bullets': ('ammo_bullets', (0, 0, 0), (0, 0, -18), 1.0),
    'ammo_shells': ('ammo_shells', (0, 0, 0), (0, 0, -15), 1.0),
    'ammo_rockets': ('ammo_rockets', (0, 0, 0), (0, 0, 70), 1.0),
    'key_red': ('key_red', (0, 0, 0), (0, 0, -8), 1.0),
    'key_blue': ('key_blue', (0, 0, 0), (0, 0, -8), 1.0),
    'key_yellow': ('key_yellow', (0, 0, 0), (0, 0, -8), 1.0),
}

PICKUP_BUILDERS = {
    'health': build_health,
    'armor': build_armor,
    'ammo_bullets': build_ammo_bullets,
    'ammo_shells': build_ammo_shells,
    'ammo_rockets': build_ammo_rockets,
    'key_red': lambda root: build_keycard(root, 'red'),
    'key_blue': lambda root: build_keycard(root, 'blue'),
    'key_yellow': lambda root: build_keycard(root, 'yellow'),
}


def lights_pickup():
    def area(name, loc, power, size):
        l = bpy.data.lights.new(name, 'AREA')
        l.energy = power
        l.size = size
        ob = bpy.data.objects.new(name, l)
        COLL.objects.link(ob)
        ob.location = loc
        direction = -Vector(loc)
        ob.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    area('key', (-1.2, -1.6, 2.0), 75, 1.5)
    area('fill', (1.6, -0.8, 0.8), 14, 2.0)
    area('rim', (0.5, 1.8, 1.4), 45, 1.0)


def render_pickup(pid, meta):
    clear_scene()
    lights_pickup()
    kind, loc, rot, _ = PICKUPS[pid]
    root = empty('item', None, loc, rot)
    if kind in PICKUP_BUILDERS:
        PICKUP_BUILDERS[kind](root)
    else:
        BUILDERS[kind](root)
    bpy.context.view_layer.update()
    # Frame the object with an orthographic camera from the front, a little above.
    pts = []
    for ob in COLL.objects:
        if ob.type == 'MESH':
            for c in ob.bound_box:
                pts.append(ob.matrix_world @ Vector(c))
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    centre = (lo + hi) / 2
    cam = bpy.data.cameras.new('pick')
    cam.type = 'ORTHO'
    ob = bpy.data.objects.new('pick', cam)
    COLL.objects.link(ob)
    elev = R(14)
    d = 3.0
    ob.location = centre + Vector((0, -math.cos(elev) * d, math.sin(elev) * d))
    ob.rotation_euler = (centre - ob.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = ob
    bpy.context.view_layer.update()
    # Fit: project the corners and size the ortho view to the larger extent.
    inv = ob.matrix_world.inverted()
    xs, ys = [], []
    for p in pts:
        q = inv @ p
        xs.append(q.x)
        ys.append(q.y)
    extent = max(max(xs) - min(xs), max(ys) - min(ys))
    cam.ortho_scale = extent * 1.08
    scene.render.resolution_x = PICKUP_PX
    scene.render.resolution_y = PICKUP_PX
    render(os.path.join(OUT, f'{pid}.png'))
    meta[pid] = {'width_m': max(hi.x - lo.x, hi.y - lo.y), 'height_m': hi.z - lo.z}


# --------------------------------------------------------------------- wall items
# Switches and buttons hang on walls, so they are drawn flat-on, at a fixed scale
# (1 m in Blender = 1 map unit in the game): the off and on pictures line up.


def wall_plate(root):
    plate = mat('switch_plate', (0.32, 0.33, 0.34), 0.7, 0.35)
    box(root, (0.22, 0.03, 0.3), (0, 0, 0), m=plate, bev=0.012, name='plate')
    for x in (-0.085, 0.085):
        for z in (-0.12, 0.12):
            cyl(root, 0.009, 0.008, (x, -0.017, z), m=GUNMETAL(), seg=10, name=f'screw{x}{z}', axis='Y')
    box(root, (0.16, 0.004, 0.012), (0, -0.016, -0.1), m=YELLOW(), bev=0.001, name='hazard')


def lamp(root, on, loc):
    color = (0.1, 1.0, 0.25) if on else (1.0, 0.08, 0.04)
    ball(root, 0.018, loc, m=mat(f'lamp_{on}', color, 0.0, 0.3, emit=color, strength=6.0 if on else 3.0), name='lamp')


def build_switch(root, on):
    wall_plate(root)
    box(root, (0.045, 0.02, 0.16), (0, -0.02, 0.0), m=STRAP(), bev=0.004, name='slot')
    lever = empty('lever', root, (0, -0.025, 0.0), (145 if on else 35, 0, 0))
    cyl(lever, 0.011, 0.12, (0, 0, 0.06), m=STEEL(), seg=12, name='stem', axis='Z')
    ball(lever, 0.026, (0, 0, 0.125), m=RED(), name='knob')
    lamp(root, on, (0.075, -0.02, 0.11))


def build_button(root, on):
    wall_plate(root)
    cyl(root, 0.06, 0.02, (0, -0.02, 0.01), m=STRAP(), seg=24, name='ring', axis='Y')
    face = (0.1, 0.9, 0.2) if on else (0.75, 0.06, 0.04)
    m = mat(f'button_{on}', face, 0.0, 0.3, emit=face, strength=2.5 if on else 0.4)
    cyl(root, 0.045, 0.02, (0, -0.03 if on else -0.042, 0.01), m=m, seg=24, name='cap', axis='Y')


WALL_ITEMS = {
    'wall_switch_off': lambda root: build_switch(root, False),
    'wall_switch_on': lambda root: build_switch(root, True),
    'wall_button_off': lambda root: build_button(root, False),
    'wall_button_on': lambda root: build_button(root, True),
}
WALL_PX = 256
WALL_SCALE = 0.5  # metres across the picture: 0.5 m = 0.5 map units = the 64-pixel canvas


def render_wall_item(wid, meta):
    clear_scene()
    lights_pickup()
    root = empty('item', None, (0, 0, 0), (0, 0, 0))
    WALL_ITEMS[wid](root)
    cam = bpy.data.cameras.new('wall')
    cam.type = 'ORTHO'
    cam.ortho_scale = WALL_SCALE
    ob = bpy.data.objects.new('wall', cam)
    COLL.objects.link(ob)
    ob.location = (0, -2.0, 0)
    ob.rotation_euler = Euler((R(90), 0, 0), 'XYZ')
    scene.camera = ob
    scene.render.resolution_x = WALL_PX
    scene.render.resolution_y = WALL_PX
    render(os.path.join(OUT, f'{wid}.png'))
    meta[wid] = {'scale_m': WALL_SCALE}


# --------------------------------------------------------------------- main


def main():
    meta = {'view': {}, 'pickups': {}, 'wall': {}}
    for name in BUILDERS:
        if ONLY and f'view_{name}' not in ONLY and name not in ONLY:
            continue
        render_view(name, meta['view'])
    scene.cycles.samples = 64
    for pid in PICKUPS:
        if ONLY and pid not in ONLY:
            continue
        render_pickup(pid, meta['pickups'])
    for wid in WALL_ITEMS:
        if ONLY and wid not in ONLY:
            continue
        render_wall_item(wid, meta['wall'])
    meta_path = os.path.join(OUT, 'renders.json')
    old = {}
    if os.path.exists(meta_path):
        with open(meta_path) as f:
            old = json.load(f)
    for k in ('view', 'pickups', 'wall'):
        old.setdefault(k, {}).update(meta[k])
    with open(meta_path, 'w') as f:
        json.dump(old, f, indent=1)
    print('MODELS DONE', OUT)


# enemies.py imports this file for its shape helpers; it sets SFM_ART_LIB so nothing renders here.
if os.environ.get('SFM_ART_LIB') != '1':
    main()
