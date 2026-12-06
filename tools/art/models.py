"""
Original weapon, hand, pickup and decoration models for Simple FPS Maker, built from simple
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


def mat(name, color, metal=0.0, rough=0.5, emit=None, strength=0.0, spec=None):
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
    if spec is not None:  # dielectric shine; lower it for matte surfaces seen at a grazing angle
        _input(b, 'Specular IOR Level', 'Specular').default_value = spec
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


# --------------------------------------------------------------------- decorations
# Floor-standing props (barrels, crates, lamps, furniture...). The game draws them
# as billboards whose picture covers exactly 1 x 1 map unit, so they are built and
# rendered at a fixed scale: 1 m in Blender = 1 map unit (about 2.2 real metres),
# the object standing on the bottom edge of the picture, centred.

DECOR_PX = 512  # later reduced to 64 x 64
DECOR_UNITS = 1.0  # map units across (and up) the picture
DECOR_MARGIN = 1 / 64  # one sprite pixel left free under and around the object for its outline


def tube(parent, r_bot, r_top, thick, height, loc=(0, 0, 0), rot=(0, 0, 0), m=None, seg=32, name='tube'):
    """An open tube along local Z (a rim, or a lampshade with r_top < r_bot), centred on loc."""
    bm = bmesh.new()
    loops = []
    for rr, z in ((r_bot, -height / 2), (r_top, height / 2), (r_top - thick, height / 2), (r_bot - thick, -height / 2)):
        loops.append([bm.verts.new((math.cos(i / seg * math.tau) * rr, math.sin(i / seg * math.tau) * rr, z)) for i in range(seg)])
    for k in range(4):
        a, b = loops[k], loops[(k + 1) % 4]
        for i in range(seg):
            j = (i + 1) % seg
            f = bm.faces.new((a[i], a[j], b[j], b[i]))
            f.smooth = k in (0, 2)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(name, me, m, parent, loc, rot)


def flat(ob):
    """Flat shading for blocky shapes made with cyl (4-sided frustums and the like)."""
    me = ob.data
    if hasattr(me, 'shade_flat'):
        me.shade_flat()
    else:
        for p in me.polygons:
            p.use_smooth = False
    return ob


def rock(parent, size, loc=(0, 0, 0), rot=(0, 0, 0), m=None, seed=1, name='rock'):
    """A faceted stone: a sphere with random slices cut off and a flat base, standing on loc."""
    import random
    rnd = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    planes = []
    for _ in range(11):
        n = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.2, 1))).normalized()
        planes.append((n, rnd.uniform(0.66, 0.86)))
    base = -0.55
    for v in bm.verts:
        p = v.co.copy()
        for n, d in planes:
            k = p.dot(n)
            if k > d:
                p -= n * (k - d)
        p.z = max(p.z, base)
        v.co = Vector((p.x * size[0], p.y * size[1], (p.z - base) * size[2]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(name, me, m, parent, loc, rot)


def point_light(name, parent, loc, power, color=(1.0, 0.75, 0.45), radius=0.02):
    l = bpy.data.lights.new(name, 'POINT')
    l.energy = power
    l.color = color
    l.shadow_soft_size = radius
    ob = bpy.data.objects.new(name, l)
    COLL.objects.link(ob)
    ob.parent = parent
    ob.location = loc
    return ob


def drum(root, body, band, lid, name='drum'):
    """A steel drum, 0.4 tall: body, two rolling hoops, rims, a lid with two bungs."""
    r, h = 0.13, 0.4
    cyl(root, r, h - 0.02, (0, 0, h / 2), m=body, seg=32, axis='Z', name=f'{name}_body')
    for z in (0.135, 0.265):
        cyl(root, r + 0.007, 0.016, (0, 0, z), m=band, seg=32, axis='Z', bev=0.003, name=f'{name}_hoop{z}')
    for z in (0.009, h - 0.009):
        cyl(root, r + 0.004, 0.018, (0, 0, z), m=band, seg=32, axis='Z', bev=0.002, name=f'{name}_rim{z}')
    cyl(root, r - 0.012, 0.004, (0, 0, h + 0.001), m=lid, seg=32, axis='Z', name=f'{name}_lid')
    for x, y, rr in ((0.06, 0.035, 0.018), (-0.075, -0.02, 0.011)):
        cyl(root, rr, 0.012, (x, y, h + 0.005), m=band, seg=14, axis='Z', bev=0.002, name=f'{name}_bung{x}')
    return r, h


def build_deco_barrel(root):
    body = mat('drum_blue', (0.05, 0.12, 0.24), 0.45, 0.48)
    band = mat('drum_band', (0.09, 0.17, 0.3), 0.55, 0.4)
    lid = mat('drum_lid', (0.04, 0.09, 0.18), 0.45, 0.5)
    r, h = drum(root, body, band, lid)
    # A pale stencilled panel on the front and a little rust under the top rim.
    box(root, (0.11, 0.01, 0.05), (0.0, -r + 0.002, 0.2), m=mat('drum_label', (0.55, 0.55, 0.5), 0.0, 0.6), bev=0.002, name='label')
    rust = mat('rust', (0.22, 0.07, 0.02), 0.2, 0.9)
    for a, z, w, hh in ((-122, 0.35, 0.03, 0.06), (-58, 0.06, 0.04, 0.05), (-100, 0.33, 0.016, 0.09)):
        streak = empty(f'rust{a}', root, (math.cos(R(a)) * (r + 0.001), math.sin(R(a)) * (r + 0.001), z), (0, 0, a + 90))
        box(streak, (w, 0.004, hh), m=rust, bev=0, name=f'rust{a}')


def build_deco_barrel_toxic(root):
    body = mat('drum_yellow', (0.62, 0.42, 0.03), 0.35, 0.5)
    band = mat('drum_black', (0.025, 0.025, 0.025), 0.4, 0.5)
    lid = mat('drum_yellow_lid', (0.45, 0.3, 0.02), 0.35, 0.55)
    r, h = drum(root, body, band, lid, 'toxic')
    goo = mat('toxic_goo', (0.2, 0.75, 0.05), 0.0, 0.25, emit=(0.3, 1.0, 0.08), strength=2.2)
    # The lid pushed up by bubbling slime, which runs over the rim and down the front.
    ball(root, r * 0.92, (0, 0, h + 0.004), scale=(1.0, 1.0, 0.3), m=goo, name='goo_top')
    for k, (a, top, ln, w) in enumerate(((-100, h, 0.17, 0.024), (-72, h, 0.09, 0.02), (-128, h, 0.12, 0.019), (-50, h, 0.05, 0.016), (-150, h, 0.06, 0.016))):
        x, y = math.cos(R(a)) * (r + 0.004), math.sin(R(a)) * (r + 0.004)
        drip = empty(f'drip{k}', root, (x, y, top - ln / 2), (0, 0, a + 90))
        ball(drip, ln / 2 + 0.01, (0, 0, 0), scale=(w / (ln / 2 + 0.01), 0.35, 1.0), m=goo, name=f'drip{k}')
        ball(drip, w * 0.8, (0, 0, -ln / 2), m=goo, name=f'drop{k}')


def crate(parent, s, loc, rot, name='crate'):
    """A wooden crate s units on a side: planked faces, edge boards, diagonal braces."""
    c = empty(name, parent, loc, rot)
    core = mat('crate_gap', (0.13, 0.065, 0.022), 0.0, 0.9, spec=0.2)
    planks = [mat('crate_plank_a', (0.5, 0.31, 0.13), 0.0, 0.7, spec=0.2), mat('crate_plank_b', (0.42, 0.25, 0.1), 0.0, 0.7, spec=0.2)]
    frame = mat('crate_frame', (0.19, 0.095, 0.032), 0.0, 0.75, spec=0.2)
    box(c, (s * 0.95, s * 0.95, s * 0.95), (0, 0, s / 2), m=core, bev=0, name=f'{name}_core')
    t = s * 0.14
    n = 3
    # Faces: an empty whose local -Y is the face's outward normal.
    for k, frot in enumerate(((0, 0, 0), (0, 0, 90), (0, 0, 180), (0, 0, 270), (-90, 0, 0))):
        f = empty(f'{name}_face{k}', c, (0, 0, s / 2), frot)
        ph = s / n
        for i in range(n):
            z = -s / 2 + ph * (i + 0.5)
            box(f, (s * 0.96, 0.01, ph - 0.006), (0, -s * 0.48, z), m=planks[(i + k) % 2], bev=0.002, name=f'{name}_plank{k}{i}')
        if k < 4:
            inner = s - 2 * t
            box(f, (math.sqrt(2) * inner, 0.01, t * 0.85), (0, -s * 0.485, 0), (0, 45 if k % 2 else -45, 0), frame, bev=0.003, name=f'{name}_brace{k}')
    # Edge boards: corner posts a hair proud, rails only between them, so no two
    # boards share a face (shared faces render as black patches).
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(c, (t + 0.004, t + 0.004, s), (sx * (s - t) / 2, sy * (s - t) / 2, s / 2), m=frame, bev=0.004, name=f'{name}_post')
    for z in (t / 2, s - t / 2):
        for sy in (-1, 1):
            box(c, (s - 2 * t - 0.002, t, t), (0, sy * (s - t) / 2, z), m=frame, bev=0.004, name=f'{name}_rail')
        for sx in (-1, 1):
            box(c, (t, s - 2 * t - 0.002, t), (sx * (s - t) / 2, 0, z), m=frame, bev=0.004, name=f'{name}_rail')
    return c


def build_deco_crate(root):
    crate(root, 0.4, (0, 0, 0), (0, 0, 0))


def build_deco_crates(root):
    crate(root, 0.42, (0, 0, 0), (0, 0, 0), 'crate_low')
    crate(root, 0.32, (0.025, 0.02, 0.42), (0, 0, 17), 'crate_high')


def build_deco_lamp(root):
    metal = mat('lamp_bronze', (0.16, 0.09, 0.035), 0.8, 0.35)
    cyl(root, 0.09, 0.024, (0, 0, 0.012), r2=0.075, m=metal, seg=28, axis='Z', bev=0.004, name='base')
    cyl(root, 0.03, 0.02, (0, 0, 0.032), r2=0.02, m=metal, seg=16, axis='Z', name='foot')
    cyl(root, 0.013, 0.64, (0, 0, 0.36), m=metal, seg=12, axis='Z', name='pole')
    for z in (0.26, 0.5):
        cyl(root, 0.02, 0.025, (0, 0, z), m=metal, seg=14, axis='Z', bev=0.004, name=f'knuckle{z}')
    cyl(root, 0.022, 0.04, (0, 0, 0.69), m=metal, seg=14, axis='Z', name='socket')
    bulb = mat('bulb', (1.0, 0.9, 0.7), 0.0, 0.2, emit=(1.0, 0.85, 0.55), strength=12.0)
    ball(root, 0.03, (0, 0, 0.735), m=bulb, name='bulb')
    shade = mat('lamp_shade', (0.85, 0.62, 0.36), 0.0, 0.8, emit=(1.0, 0.6, 0.25), strength=1.4)
    tube(root, 0.125, 0.08, 0.006, 0.17, (0, 0, 0.755), m=shade, seg=36, name='shade')
    tube(root, 0.128, 0.122, 0.008, 0.012, (0, 0, 0.676), m=metal, seg=36, name='shade_trim')
    point_light('lamp_glow', root, (0, 0, 0.72), 3.0)


def build_deco_street_light(root):
    iron = mat('iron_green', (0.035, 0.075, 0.055), 0.6, 0.42)
    glass = mat('lantern_glass', (1.0, 0.85, 0.55), 0.0, 0.2, emit=(1.0, 0.78, 0.4), strength=3.0)
    flat(cyl(root, 0.085, 0.03, (0, 0, 0.015), m=iron, seg=8, axis='Z', bev=0.003, name='plinth'))
    flat(cyl(root, 0.068, 0.1, (0, 0, 0.08), r2=0.048, m=iron, seg=8, axis='Z', bev=0.003, name='base'))
    cyl(root, 0.034, 0.03, (0, 0, 0.145), m=iron, seg=16, axis='Z', bev=0.004, name='collar')
    cyl(root, 0.021, 0.6, (0, 0, 0.44), r2=0.016, m=iron, seg=14, axis='Z', name='pole')
    cyl(root, 0.027, 0.02, (0, 0, 0.36), m=iron, seg=16, axis='Z', bev=0.004, name='ring')
    cyl(root, 0.018, 0.05, (0, 0, 0.75), r2=0.05, m=iron, seg=16, axis='Z', name='bracket')
    lantern = empty('lantern', root, (0, 0, 0.775), (0, 0, 45))
    flat(cyl(lantern, 0.075, 0.014, (0, 0, 0.007), m=iron, seg=4, axis='Z', bev=0.002, name='floor'))
    flat(cyl(lantern, 0.062, 0.1, (0, 0, 0.064), r2=0.08, m=glass, seg=4, axis='Z', name='glass'))
    for i in range(4):
        a = R(i * 90)
        cyl(lantern, 0.007, 0.104, (math.cos(a) * 0.071, math.sin(a) * 0.071, 0.064), m=iron, seg=8, axis='Z', name=f'post{i}')
    flat(cyl(lantern, 0.095, 0.014, (0, 0, 0.12), m=iron, seg=4, axis='Z', bev=0.002, name='top_frame'))
    flat(cyl(lantern, 0.105, 0.04, (0, 0, 0.147), r2=0.02, m=iron, seg=4, axis='Z', bev=0.002, name='roof'))
    ball(lantern, 0.012, (0, 0, 0.172), m=iron, name='finial')
    point_light('lantern_glow', lantern, (0, 0, 0.06), 2.0)


def build_deco_plant(root):
    import random
    rnd = random.Random(5)
    pot = mat('terracotta', (0.42, 0.13, 0.05), 0.0, 0.8)
    pot_rim = mat('terracotta_rim', (0.5, 0.17, 0.07), 0.0, 0.75)
    cyl(root, 0.08, 0.16, (0, 0, 0.08), r2=0.1, m=pot, seg=28, axis='Z', bev=0.003, name='pot')
    tube(root, 0.112, 0.112, 0.02, 0.035, (0, 0, 0.165), m=pot_rim, seg=28, name='pot_rim')
    cyl(root, 0.095, 0.012, (0, 0, 0.172), m=mat('soil', (0.06, 0.035, 0.02), 0.0, 1.0), seg=28, axis='Z', name='soil')
    leaves = [mat('leaf_a', (0.05, 0.22, 0.04), 0.0, 0.55), mat('leaf_b', (0.1, 0.32, 0.05), 0.0, 0.55)]
    n = 15
    for i in range(n):
        f = i / (n - 1)
        az = i * 137.5 + rnd.uniform(-10, 10)
        tilt = 8 + 62 * f + rnd.uniform(-5, 5)
        ln = 0.33 - 0.12 * f + rnd.uniform(-0.02, 0.02)
        stem = empty(f'leaf{i}', root, (0, 0, 0.17), (tilt, 0, az))
        ball(stem, ln / 2, (0, 0, ln / 2), scale=(0.3, 0.09, 1.0), m=leaves[i % 2], name=f'leaf{i}')


def build_deco_tree(root):
    import random
    rnd = random.Random(31)
    bark = mat('bark', (0.17, 0.13, 0.1), 0.0, 0.9)

    def limb(parent, length, r, depth, name):
        r2 = r * 0.7
        cyl(parent, r, length, (0, 0, length / 2), m=bark, r2=r2, seg=10, axis='Z', name=name)
        if depth == 0:
            return
        ball(parent, r2 * 1.04, (0, 0, length), m=bark, name=f'{name}_knot')
        n = 3 if depth == 3 else 2
        start = rnd.uniform(0, 360)
        for i in range(n):
            az = start + i * 360 / n + rnd.uniform(-30, 30)
            tilt = rnd.uniform(28, 48) if i else rnd.uniform(8, 22)
            e = empty(f'{name}_{i}', parent, (0, 0, length * 0.97), (tilt, 0, az))
            limb(e, length * rnd.uniform(0.6, 0.78) * (1.0 if i else 1.08), r2 * (0.92 if i == 0 else 0.8), depth - 1, f'{name}_{i}')

    trunk = empty('trunk', root, (0, 0, 0), (5, 0, 30))
    limb(trunk, 0.37, 0.064, 3, 'limb')
    for k in range(5):
        a = k * 72 + 20
        e = empty(f'root{k}', root, (0, 0, 0.035), (0, 0, a))
        cyl(e, 0.03, 0.12, (0.045, 0, -0.012), (0, 108, 0), m=bark, r2=0.008, seg=8, axis='Z', name=f'root{k}')


def build_deco_rock(root):
    stone = mat('stone', (0.2, 0.19, 0.17), 0.0, 0.9)
    stone2 = mat('stone_dark', (0.15, 0.14, 0.125), 0.0, 0.92)
    rock(root, (0.24, 0.2, 0.24), (-0.04, 0.03, 0), (0, 0, 20), stone, seed=3, name='boulder')
    rock(root, (0.1, 0.09, 0.1), (0.19, -0.07, 0), (0, 0, 60), stone2, seed=8, name='stone')


def build_deco_chair(root):
    fabric = mat('chair_fabric', (0.07, 0.09, 0.16), 0.0, 0.85)
    plastic = mat('chair_plastic', (0.035, 0.035, 0.04), 0.1, 0.5)
    chrome = mat('chrome', (0.55, 0.57, 0.6), 0.9, 0.28)
    for i in range(5):
        arm = empty(f'leg{i}', root, (0, 0, 0.045), (0, 0, i * 72 + 18))
        box(arm, (0.026, 0.155, 0.022), (0, 0.075, -0.008), (-8, 0, 0), plastic, bev=0.006, name=f'leg{i}')
        cyl(arm, 0.019, 0.016, (0, 0.148, -0.026), m=plastic, seg=14, axis='X', name=f'wheel{i}')
    cyl(root, 0.034, 0.035, (0, 0, 0.05), m=plastic, seg=16, axis='Z', bev=0.006, name='hub')
    cyl(root, 0.023, 0.07, (0, 0, 0.09), m=plastic, seg=16, axis='Z', name='shroud')
    cyl(root, 0.015, 0.09, (0, 0, 0.16), m=chrome, seg=14, axis='Z', name='gas_lift')
    box(root, (0.11, 0.11, 0.025), (0, 0.01, 0.205), m=plastic, bev=0.005, name='mechanism')
    box(root, (0.24, 0.23, 0.05), (0, 0, 0.24), m=fabric, bev=0.02, name='seat')
    box(root, (0.05, 0.02, 0.16), (0, 0.125, 0.27), (-6, 0, 0), plastic, bev=0.005, name='back_bar')
    box(root, (0.22, 0.045, 0.23), (0, 0.14, 0.39), (-9, 0, 0), fabric, bev=0.02, name='back')
    for sx in (-1, 1):
        box(root, (0.022, 0.03, 0.09), (sx * 0.12, 0.03, 0.295), m=plastic, bev=0.005, name=f'arm_post{sx}')
        box(root, (0.035, 0.13, 0.022), (sx * 0.12, 0.015, 0.345), m=plastic, bev=0.008, name=f'arm_pad{sx}')


def build_deco_table(root):
    top = mat('table_top', (0.3, 0.14, 0.05), 0.0, 0.6, spec=0.15)
    leg = mat('table_leg', (0.17, 0.075, 0.028), 0.0, 0.6, spec=0.3)
    box(root, (0.6, 0.38, 0.032), (0, 0, 0.324), m=top, bev=0.007, name='top')
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(root, (0.036, 0.036, 0.31), (sx * 0.26, sy * 0.15, 0.155), m=leg, bev=0.004, name=f'leg{sx}{sy}')
        box(root, (0.016, 0.27, 0.05), (sx * 0.26, 0, 0.283), m=leg, bev=0.003, name=f'apron_side{sx}')
    for sy in (-1, 1):
        box(root, (0.49, 0.016, 0.05), (0, sy * 0.15, 0.283), m=leg, bev=0.003, name=f'apron{sy}')


def build_deco_cabinet(root):
    steel = mat('cabinet_steel', (0.17, 0.2, 0.18), 0.5, 0.45)
    face = mat('cabinet_face', (0.21, 0.245, 0.22), 0.5, 0.4)
    card = mat('cabinet_card', (0.72, 0.68, 0.56), 0.0, 0.6)
    W, D, H = 0.22, 0.28, 0.6
    box(root, (W, D, H), (0, 0, H / 2), m=steel, bev=0.005, name='body')
    box(root, (W - 0.03, 0.006, 0.02), (0, -D / 2 - 0.001, 0.012), m=mat('cabinet_kick', (0.04, 0.045, 0.04), 0.3, 0.6), bev=0, name='kick')
    dh = (H - 0.035) / 4
    for i in range(4):
        z = 0.025 + dh * (i + 0.5)
        out = 0.06 if i == 2 else 0.0
        dr = empty(f'drawer{i}', root, (0, -D / 2 - out, z))
        box(dr, (W - 0.018, 0.014, dh - 0.012), (0, -0.007, 0), m=face, bev=0.003, name=f'front{i}')
        if out:
            for sx in (-1, 1):
                box(dr, (0.008, out + 0.01, dh - 0.04), (sx * (W / 2 - 0.02), out / 2, -0.005), m=steel, bev=0, name=f'side{i}{sx}')
            box(dr, (W - 0.04, out + 0.01, 0.008), (0, out / 2, -dh / 2 + 0.03), m=steel, bev=0, name=f'bottom{i}')
            box(dr, (W - 0.05, out, 0.02), (0, out / 2, dh / 2 - 0.035), m=card, bev=0.002, name=f'files{i}')
        box(dr, (0.08, 0.016, 0.02), (0, -0.018, -0.012), m=chrome_mat(), bev=0.004, name=f'handle{i}')
        box(dr, (0.055, 0.004, 0.028), (0, -0.015, 0.03), m=card, bev=0.001, name=f'label{i}')


def chrome_mat():
    return mat('chrome', (0.55, 0.57, 0.6), 0.9, 0.28)


def build_deco_desk(root):
    top = mat('desk_top', (0.36, 0.25, 0.14), 0.0, 0.45)
    side = mat('desk_side', (0.24, 0.16, 0.085), 0.0, 0.55)
    beige = mat('crt_beige', (0.52, 0.47, 0.36), 0.0, 0.5)
    beige_dark = mat('crt_beige_dark', (0.36, 0.32, 0.24), 0.0, 0.55)
    box(root, (0.64, 0.32, 0.026), (0, 0, 0.327), m=top, bev=0.005, name='top')
    box(root, (0.022, 0.3, 0.314), (-0.3, 0, 0.157), m=side, bev=0.003, name='end_panel')
    box(root, (0.19, 0.3, 0.314), (0.215, 0, 0.157), m=side, bev=0.003, name='pedestal')
    for i in range(3):
        z = 0.06 + i * 0.1
        box(root, (0.17, 0.012, 0.088), (0.215, -0.152, z), m=top, bev=0.003, name=f'drawer{i}')
        box(root, (0.05, 0.012, 0.012), (0.215, -0.162, z + 0.022), m=chrome_mat(), bev=0.003, name=f'pull{i}')
    box(root, (0.4, 0.014, 0.2), (0.0 - 0.09, 0.135, 0.21), m=side, bev=0.002, name='modesty')
    # The old CRT monitor: a deep box with a tapering back on a little swivel foot.
    mon = empty('monitor', root, (-0.07, 0.035, 0.34), (0, 0, 8))
    cyl(mon, 0.055, 0.012, (0, 0.0, 0.006), m=beige_dark, seg=20, axis='Z', name='foot')
    box(mon, (0.06, 0.05, 0.025), (0, 0.0, 0.02), m=beige_dark, bev=0.005, name='neck')
    box(mon, (0.2, 0.06, 0.175), (0, -0.04, 0.12), m=beige, bev=0.012, name='bezel')
    flat(cyl(mon, 0.12, 0.13, (0, 0.05, 0.118), (0, 45, 0), beige, r2=0.07, seg=4, axis='Y', name='hood'))
    screen = mat('crt_screen', (0.05, 0.2, 0.13), 0.0, 0.15, emit=(0.15, 0.55, 0.32), strength=1.2)
    box(mon, (0.155, 0.006, 0.125), (0, -0.071, 0.125), m=screen, bev=0.004, name='screen')
    text = mat('crt_text', (0.5, 1.0, 0.6), 0.0, 0.3, emit=(0.55, 1.0, 0.6), strength=3.0)
    for k, (w, z) in enumerate(((0.1, 0.165), (0.07, 0.14), (0.11, 0.115), (0.05, 0.09))):
        box(mon, (w, 0.004, 0.011), (-0.06 + w / 2, -0.0745, z), m=text, bev=0, name=f'text{k}')
    box(mon, (0.02, 0.006, 0.01), (0.07, -0.0715, 0.047), m=mat('led', (0.1, 1.0, 0.2), 0.0, 0.3, emit=(0.1, 1.0, 0.2), strength=4.0), bev=0, name='power_led')
    box(root, (0.19, 0.065, 0.014), (-0.07, -0.1, 0.347), (4, 0, 2), beige, bev=0.004, name='keyboard')
    box(root, (0.17, 0.045, 0.004), (-0.07, -0.1, 0.355), (4, 0, 2), beige_dark, bev=0, name='keys')


def build_deco_trash(root):
    galv = mat('galvanized', (0.3, 0.31, 0.31), 0.6, 0.42)
    galv_dark = mat('galvanized_dark', (0.18, 0.19, 0.19), 0.6, 0.5)
    cyl(root, 0.1, 0.27, (0, 0, 0.135), r2=0.112, m=galv, seg=32, axis='Z', name='can')
    for z in (0.075, 0.195):
        rz = 0.1 + 0.012 * z / 0.27
        cyl(root, rz + 0.006, 0.02, (0, 0, z), m=galv_dark, seg=32, axis='Z', bev=0.004, name=f'band{z}')
    cyl(root, 0.105, 0.014, (0, 0, 0.007), m=galv_dark, seg=32, axis='Z', name='foot')
    cyl(root, 0.124, 0.022, (0, 0, 0.281), r2=0.12, m=galv, seg=32, axis='Z', bev=0.004, name='lid_rim')
    ball(root, 0.112, (0, 0, 0.29), scale=(1.0, 1.0, 0.27), m=galv, name='lid_dome')
    box(root, (0.08, 0.018, 0.016), (0, 0, 0.338), m=galv_dark, bev=0.005, name='handle')
    for sx in (-1, 1):
        box(root, (0.014, 0.02, 0.03), (sx * 0.035, 0, 0.323), m=galv_dark, bev=0.003, name=f'handle_post{sx}')
        box(root, (0.022, 0.06, 0.016), (sx * 0.12, 0, 0.235), m=galv_dark, bev=0.005, name=f'side_handle{sx}')


def build_deco_cone(root):
    orange = mat('cone_orange', (0.85, 0.15, 0.012), 0.0, 0.45)
    base = mat('cone_base', (0.4, 0.07, 0.008), 0.0, 0.6)
    white = mat('cone_white', (0.82, 0.82, 0.8), 0.0, 0.3)
    box(root, (0.18, 0.18, 0.024), (0, 0, 0.012), m=base, bev=0.008, name='base')
    z0, h, r0, r1 = 0.024, 0.3, 0.072, 0.014

    def rad(z):
        return r0 + (r1 - r0) * (z - z0) / h
    cyl(root, r0, h, (0, 0, z0 + h / 2), r2=r1, m=orange, seg=28, axis='Z', name='cone')
    for zc, bh in ((0.215, 0.05), (0.125, 0.035)):
        cyl(root, rad(zc - bh / 2) + 0.003, bh, (0, 0, zc), r2=rad(zc + bh / 2) + 0.003, m=white, seg=28, axis='Z', name=f'band{zc}')


def build_deco_sandbags(root):
    import random
    rnd = random.Random(11)
    cloth = [mat('burlap_a', (0.36, 0.28, 0.15), 0.0, 1.0), mat('burlap_b', (0.3, 0.23, 0.12), 0.0, 1.0), mat('burlap_c', (0.4, 0.32, 0.18), 0.0, 1.0)]
    L, D, H = 0.2, 0.13, 0.088
    k = 0
    for row in range(4):
        z = H / 2 + row * (H - 0.004)
        if row % 2 == 0:
            bags = [(x, L) for x in (-0.3, -0.1, 0.1, 0.3)]
        else:
            bags = [(-0.35, L / 2), (-0.2, L), (0.0, L), (0.2, L), (0.35, L / 2)]
        for x, ln in bags:
            jitter = (rnd.uniform(-3, 3), rnd.uniform(-2, 2), rnd.uniform(-4, 4))
            box(root, (ln - 0.006, D + rnd.uniform(-0.01, 0.01), H), (x, rnd.uniform(-0.012, 0.012), z), jitter, cloth[k % 3], bev=0.034, name=f'bag{row}{x}')
            k += 1


def build_deco_gurney(root):
    chrome = chrome_mat()
    rubber = mat('rubber', (0.025, 0.025, 0.025), 0.0, 0.7)
    tray = mat('gurney_tray', (0.12, 0.13, 0.14), 0.6, 0.45)
    vinyl = mat('mattress', (0.18, 0.36, 0.4), 0.0, 0.5, spec=0.3)
    sheet = mat('sheet', (0.6, 0.62, 0.6), 0.0, 0.75, spec=0.25)
    L, W, tr = 0.8, 0.28, 0.016  # tubes kept thick enough to survive at 64 pixels
    for sy in (-1, 1):
        cyl(root, tr, L - 0.04, (0, sy * (W / 2 - 0.02), 0.268), m=chrome, seg=12, axis='X', name=f'rail{sy}')
    for sx in (-1, 1):
        cyl(root, tr, W - 0.04, (sx * (L / 2 - 0.04), 0, 0.268), m=chrome, seg=12, axis='Y', name=f'end{sx}')
    box(root, (L - 0.1, W - 0.03, 0.014), (0, 0, 0.1), m=tray, bev=0.004, name='tray')
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (L / 2 - 0.04), sy * (W / 2 - 0.02)
            cyl(root, tr, 0.2, (x, y, 0.18), m=chrome, seg=12, axis='Z', name=f'leg{sx}{sy}')
            box(root, (0.03, 0.03, 0.03), (x, y, 0.07), m=chrome, bev=0.005, name=f'fork{sx}{sy}')
            cyl(root, 0.03, 0.02, (x, y, 0.03), m=rubber, seg=18, axis='Y', name=f'wheel{sx}{sy}')
    box(root, (L - 0.02, W, 0.05), (0, 0, 0.305), m=vinyl, bev=0.016, name='mattress')
    box(root, (L * 0.62, W + 0.012, 0.054), (0.11, 0, 0.307), m=sheet, bev=0.016, name='sheet')
    box(root, (0.13, W * 0.78, 0.035), (-L / 2 + 0.1, 0, 0.345), m=sheet, bev=0.015, name='pillow')
    # A push bar at the head end and a raised side rail.
    for sy in (-1, 1):
        cyl(root, 0.014, 0.15, (-L / 2 + 0.005, sy * (W / 2 - 0.03), 0.34), m=chrome, seg=12, axis='Z', name=f'push_post{sy}')
    cyl(root, 0.015, W - 0.04, (-L / 2 + 0.005, 0, 0.415), m=chrome, seg=12, axis='Y', name='push_bar')
    cyl(root, 0.013, 0.46, (0.02, -W / 2 - 0.014, 0.37), m=chrome, seg=12, axis='X', name='side_rail')
    for x in (-0.18, 0.22):
        cyl(root, 0.011, 0.09, (x, -W / 2 - 0.014, 0.33), m=chrome, seg=12, axis='Z', name=f'side_post{x}')


def build_deco_pillar(root):
    stone = mat('pillar_stone', (0.4, 0.38, 0.34), 0.0, 0.8)
    stone_dark = mat('pillar_stone_dark', (0.25, 0.235, 0.21), 0.0, 0.85)
    H = 0.96
    box(root, (0.42, 0.42, 0.07), (0, 0, 0.035), m=stone, bev=0.006, name='plinth')
    box(root, (0.37, 0.37, 0.035), (0, 0, 0.0875), m=stone_dark, bev=0.006, name='base_step')
    cyl(root, 0.165, 0.03, (0, 0, 0.12), m=stone, seg=32, axis='Z', bev=0.008, name='torus')
    # A many-sided shaft, flat shaded, so its faces read as flutes.
    flat(cyl(root, 0.15, H - 0.26, (0, 0, 0.135 + (H - 0.26) / 2), r2=0.14, m=stone, seg=16, axis='Z', name='shaft'))
    cyl(root, 0.16, 0.03, (0, 0, H - 0.11), m=stone, seg=32, axis='Z', bev=0.008, name='neck')
    cyl(root, 0.2, 0.04, (0, 0, H - 0.075), r2=0.23, m=stone, seg=32, axis='Z', name='echinus')
    box(root, (0.44, 0.44, 0.055), (0, 0, H - 0.0275), m=stone, bev=0.006, name='abacus')


def build_deco_bones(root):
    bone = mat('bone', (0.56, 0.5, 0.37), 0.0, 0.6)
    old = mat('bone_old', (0.4, 0.35, 0.24), 0.0, 0.7)
    dark = mat('bone_hollow', (0.04, 0.03, 0.02), 0.0, 1.0)
    # Drawn larger than life (as the view weapons are) so the pile still reads at 64 pixels.
    pile = empty('pile', root)
    pile.scale = (1.6, 1.6, 1.6)

    def long_bone(loc, rz, length, r=0.014, tilt=0.0, m=bone, name='bone'):
        e = empty(name, pile, loc, (0, tilt, rz))
        cyl(e, r, length, (0, 0, 0), m=m, seg=12, axis='X', name=name)
        for sx in (-1, 1):
            for dy in (-1, 1):
                ball(e, r * 1.45, (sx * length / 2, dy * r * 0.85, 0), m=m, name=f'{name}_knob')

    long_bone((-0.06, 0.04, 0.021), 25, 0.24, m=old, name='femur')
    long_bone((0.08, 0.07, 0.021), -40, 0.2, name='shin')
    long_bone((-0.02, -0.03, 0.05), -8, 0.2, 0.013, -6, name='arm')
    long_bone((0.15, -0.04, 0.018), 70, 0.14, 0.012, m=old, name='rib_bone')
    long_bone((-0.15, -0.06, 0.016), -65, 0.13, 0.011, m=old, name='small_bone')
    # Ribs: a few curved arcs lying on the pile.
    for k in range(3):
        e = empty(f'rib{k}', pile, (0.04 + k * 0.035, 0.1, 0.009), (0, 0, 15))
        for s in range(5):
            a = R(-60 + s * 30)
            cyl(e, 0.008, 0.035, (math.sin(a) * 0.06, math.cos(a) * 0.06 - 0.06, 0.0), (0, 0, -math.degrees(a)), bone, seg=8, axis='X', name=f'rib{k}{s}')
    # The skull rests tipped back, face turned up towards the viewer.
    skull = empty('skull', pile, (0.0, -0.07, 0.016), (-24, 0, -16))
    ball(skull, 0.058, (0, 0.012, 0.062), scale=(0.88, 1.0, 0.9), m=bone, name='cranium')
    box(skull, (0.072, 0.05, 0.05), (0, -0.03, 0.03), m=bone, bev=0.016, name='face')
    box(skull, (0.055, 0.035, 0.02), (0, -0.03, 0.009), m=bone, bev=0.008, name='jaw')
    for sx in (-1, 1):
        ball(skull, 0.018, (sx * 0.021, -0.044, 0.046), m=dark, name=f'eye{sx}')
    ball(skull, 0.009, (0, -0.05, 0.025), scale=(0.8, 1.0, 1.2), m=dark, name='nose')


DECOR = {
    # id: (builder, turn about the vertical axis in degrees, camera elevation in degrees)
    'deco_barrel': (build_deco_barrel, 0, 12),
    'deco_barrel_toxic': (build_deco_barrel_toxic, 0, 12),
    'deco_crate': (build_deco_crate, 30, 12),
    'deco_crates': (build_deco_crates, 28, 12),
    'deco_lamp': (build_deco_lamp, 0, 6),
    'deco_street_light': (build_deco_street_light, 0, 4),
    'deco_plant': (build_deco_plant, 0, 12),
    'deco_tree': (build_deco_tree, 0, 5),
    'deco_rock': (build_deco_rock, 0, 14),
    'deco_chair': (build_deco_chair, 32, 12),
    'deco_table': (build_deco_table, 24, 12),
    'deco_cabinet': (build_deco_cabinet, 26, 10),
    'deco_desk': (build_deco_desk, -18, 12),
    'deco_trash': (build_deco_trash, 0, 12),
    'deco_cone': (build_deco_cone, 22, 12),
    'deco_sandbags': (build_deco_sandbags, 12, 12),
    'deco_gurney': (build_deco_gurney, 24, 14),
    'deco_pillar': (build_deco_pillar, 0, 0),
    'deco_bones': (build_deco_bones, 0, 22),
}


def lights_decor(height):
    """The pickup lights, moved out round the taller props so they fall off the same way."""
    centre = Vector((0, 0, height / 2))
    k = 1.6

    def area(name, off, power, size):
        l = bpy.data.lights.new(name, 'AREA')
        l.energy = power * k * k
        l.size = size * k
        ob = bpy.data.objects.new(name, l)
        COLL.objects.link(ob)
        ob.location = centre + Vector(off) * k
        ob.rotation_euler = (-Vector(off)).to_track_quat('-Z', 'Y').to_euler()
    area('key', (-1.2, -1.6, 2.0), 75, 1.5)
    area('fill', (1.6, -0.8, 0.8), 14, 2.0)
    area('rim', (0.5, 1.8, 1.4), 45, 1.0)


def mesh_points():
    deps = bpy.context.evaluated_depsgraph_get()
    pts = []
    for ob in COLL.objects:
        if ob.type != 'MESH':
            continue
        ev = ob.evaluated_get(deps)
        me = ev.to_mesh()
        pts.extend(ev.matrix_world @ v.co for v in me.vertices)
        ev.to_mesh_clear()
    return pts


def render_decor(did, meta):
    clear_scene()
    build, turn, elev = DECOR[did]
    root = empty('item', None, (0, 0, 0), (0, 0, turn))
    build(root)
    bpy.context.view_layer.update()
    e = R(elev)
    right = Vector((1, 0, 0))
    up = Vector((0, math.sin(e), math.cos(e)))
    fwd = Vector((0, math.cos(e), -math.sin(e)))
    pts = mesh_points()
    us = [p.dot(right) for p in pts]
    vs = [p.dot(up) for p in pts]
    room = DECOR_UNITS - 2 * DECOR_MARGIN
    w, h = max(us) - min(us), max(vs) - min(vs)
    if w > room or h > room:
        print(f'WARNING {did}: {w:.3f} x {h:.3f} units does not fit in {room:.3f}')
    top = max(p.z for p in pts)
    lights_decor(top)
    cam = bpy.data.cameras.new('decor')
    cam.type = 'ORTHO'
    cam.ortho_scale = DECOR_UNITS
    ob = bpy.data.objects.new('decor', cam)
    COLL.objects.link(ob)
    # Centred across; the lowest point of the object one sprite pixel above the bottom edge.
    a = (min(us) + max(us)) / 2
    b = min(vs) - DECOR_MARGIN + DECOR_UNITS / 2
    ob.location = right * a + up * b - fwd * 6.0
    ob.rotation_euler = Euler((R(90) - e, 0, 0), 'XYZ')
    scene.camera = ob
    scene.render.resolution_x = DECOR_PX
    scene.render.resolution_y = DECOR_PX
    render(os.path.join(OUT, f'{did}.png'))
    meta[did] = {'units': DECOR_UNITS, 'elevation': elev, 'width': round(w, 4), 'height': round(h, 4), 'top': round(top, 4)}


# --------------------------------------------------------------------- main


def main():
    meta = {'view': {}, 'pickups': {}, 'wall': {}, 'decor': {}}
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
    for did in DECOR:
        # 'deco' (or 'decor') in the list renders every decoration.
        if ONLY and did not in ONLY and 'deco' not in ONLY and 'decor' not in ONLY:
            continue
        render_decor(did, meta['decor'])
    meta_path = os.path.join(OUT, 'renders.json')
    old = {}
    if os.path.exists(meta_path):
        with open(meta_path) as f:
            old = json.load(f)
    for k in ('view', 'pickups', 'wall', 'decor'):
        old.setdefault(k, {}).update(meta[k])
    with open(meta_path, 'w') as f:
        json.dump(old, f, indent=1)
    print('MODELS DONE', OUT)


# enemies.py imports this file for its shape helpers; it sets SFM_ART_LIB so nothing renders here.
if os.environ.get('SFM_ART_LIB') != '1':
    main()
