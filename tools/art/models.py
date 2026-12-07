"""
Original weapon, hand, pickup, decoration, document, artifact and terminal models for
Simple FPS Maker, built from simple shapes in code and rendered with Blender (no
downloaded models, no asset libraries, no reference images). Run with:

  blender --background --factory-startup --python tools/art/models.py -- <outDir> [only]

[only] is a comma-separated list of ids, or family words: deco, doc, artifact, terminal,
and for the environment packs: industrial, military, scifi, horror, lights, supplies,
stations, or packs for all of those. A weapon's id makes all its first-person pictures;
<weapon>_hip only the idle, firing and reload ones, <weapon>_aim only the aim-down-sights
ones, <weapon>_reload only the reload ones, and 'aim' every weapon's sight pictures.

Each first-person render comes with a body-part map (<name>_id.png): flat colours saying
which pixels are the weapon and which are the player's skin, nails, fingertips, wrist and
sleeve. The hands are bare and neutral grey, so the game can colour them (skin tones,
gloves, robot hands).

It writes full-size renders to <outDir>; tools/art/sprites.py turns them into
the game's pixel-art sprites. See ASSET_LICENSES.md.
"""
import bpy
import bmesh
import json
import math
import os
import random
import sys
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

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
if os.environ.get('SFM_GPU'):  # optional: SFM_GPU=1 renders on an NVIDIA card (faster, nearly the same pictures)
    _prefs = bpy.context.preferences.addons['cycles'].preferences
    for _kind in ('OPTIX', 'CUDA'):
        try:
            _prefs.compute_device_type = _kind
            _prefs.get_devices()
            _gpus = [d for d in _prefs.devices if d.type == _kind]
            if _gpus:
                for d in _prefs.devices:
                    d.use = d.type == _kind
                scene.cycles.device = 'GPU'
                try:
                    scene.cycles.denoising_use_gpu = True  # the denoiser on the card too (else it takes most of the time)
                except AttributeError:
                    pass
                break
        except TypeError:
            continue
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
# The player's hands and sleeves are drawn in neutral grey (shading only): the game colours
# them at run time (skin, gloves, robot steel...) from the code each part gets in the
# picture's alpha channel (HAND_CODES; see tools/art/sprites.py). Each code has its own
# material, so the body-part map can be rendered by swapping materials.
HAND_CODES = {'skin': 254, 'nail': 253, 'skin_tip': 252, 'skin_wrist': 251, 'sleeve': 250, 'sleeve_cuff': 250}


def body_mat(name, grey, rough, spec, sss=0.0, bump=0.0, bump_scale=900.0):
    """A neutral grey surface for a part of the player's body: skin (a little light under the
    surface, a fine bumpy grain), nails, or the cloth of a sleeve."""
    if name in MATS:
        return MATS[name]
    m = mat(name, (grey, grey, grey), 0.0, rough, spec=spec)
    MATS[name] = m
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    if sss:
        try:
            _input(b, 'Subsurface Weight', 'Subsurface').default_value = sss
            _input(b, 'Subsurface Radius').default_value = (1.0, 1.0, 1.0)
            _input(b, 'Subsurface Scale').default_value = 0.0025
        except KeyError:
            pass
    if bump:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        nz = nt.nodes.new('ShaderNodeTexNoise')
        _input(nz, 'Scale').default_value = bump_scale
        _input(nz, 'Detail').default_value = 4.0
        bp = nt.nodes.new('ShaderNodeBump')
        _input(bp, 'Strength').default_value = bump
        _input(bp, 'Distance').default_value = 0.0003
        nt.links.new(tc.outputs['Object'], _input(nz, 'Vector'))
        nt.links.new(nz.outputs['Fac'], _input(bp, 'Height'))
        nt.links.new(bp.outputs['Normal'], _input(b, 'Normal'))
    return m


SKIN = lambda: body_mat('skin', 0.5, 0.5, 0.32, sss=0.22, bump=0.12)  # hand, palm and fingers
SKIN_TIP = lambda: body_mat('skin_tip', 0.5, 0.5, 0.32, sss=0.22, bump=0.12)  # the last segment of each finger and thumb
SKIN_WRIST = lambda: body_mat('skin_wrist', 0.5, 0.5, 0.32, sss=0.22, bump=0.12)  # the wrist, where a glove's cuff would be
NAIL = lambda: body_mat('nail', 0.62, 0.3, 0.5, sss=0.05)
SLEEVE = lambda: body_mat('sleeve', 0.5, 0.92, 0.18, bump=0.25, bump_scale=420.0)
SLEEVE_CUFF = lambda: body_mat('sleeve_cuff', 0.44, 0.94, 0.16, bump=0.25, bump_scale=420.0)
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
# The second set of weapons (axe, magnum, double, smg, grenade, sniper, plasma).
STAINLESS = lambda: mat('stainless', (0.4, 0.41, 0.43), 1.0, 0.3)
AXE_RED = lambda: mat('axe_red', (0.5, 0.035, 0.025), 0.1, 0.38)
RUBBER = lambda: mat('rubber', (0.035, 0.033, 0.032), 0.0, 0.85)
DRUM = lambda: mat('drum_green', (0.1, 0.12, 0.075), 0.15, 0.55)
STOCK_GREEN = lambda: mat('stock_green', (0.075, 0.09, 0.06), 0.0, 0.62)
SCI_WHITE = lambda: mat('sci_white', (0.15, 0.16, 0.18), 0.0, 0.78, spec=0.22)
SCI_DARK = lambda: mat('sci_dark', (0.05, 0.055, 0.065), 0.6, 0.35)
LENS = lambda: mat('lens', (0.1, 0.2, 0.25), 0.2, 0.05)
SHELL = lambda: mat('shell_hull', (0.55, 0.05, 0.04), 0.0, 0.35)
SIGHT_RED = lambda: mat('sight_red', (0.9, 0.08, 0.04), 0.0, 0.4, emit=(1.0, 0.1, 0.04), strength=1.5)
SIGHT_DOT = lambda: mat('sight_dot', (1.0, 0.1, 0.05), 0.0, 0.5, emit=(1.0, 0.12, 0.05), strength=12.0)
PLASMA_CELL = lambda: mat('plasma_cell', (0.2, 0.6, 1.0), 0.0, 0.3, emit=(0.2, 0.6, 1.0), strength=2.5)
PLASMA_FLASH = lambda: mat('plasma_flash', (0.5, 0.8, 1.0), 0.0, 1.0, emit=(0.35, 0.7, 1.0), strength=5.0)
PLASMA_CORE = lambda: mat('plasma_core', (0.9, 0.97, 1.0), 0.0, 1.0, emit=(0.85, 0.95, 1.0), strength=10.0)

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


def flash_star(parent, loc, size, rot=(0, 0, 0), name='flash', m=None, core=None):
    """A muzzle flash: crossed star-shaped blades plus a bright core, pointing along +Y."""
    m, core = m or FLASH(), core or FLASH_CORE()
    root = empty(name, parent, loc, rot)
    pts = []
    n = 7
    for i in range(n * 2):
        a = i / (n * 2) * math.tau
        rr = size if i % 2 == 0 else size * 0.38
        pts.append((math.cos(a) * rr, math.sin(a) * rr))
    for k in range(3):
        prof = [(y * 0.9 + size * 0.55, z) for y, z in pts]
        prism(root, prof, 0.002, (0, 0, 0), (0, k * 60, 0), m, bev=0, name=f'{name}_blade{k}')
    cyl(root, size * 0.32, size * 1.4, (0, size * 0.6, 0), m=core, r2=size * 0.05, name=f'{name}_core')
    ball(root, size * 0.35, (0, size * 0.1, 0), m=core, name=f'{name}_ball')
    return root


def flash_burst(parent, loc, size, name='flash', m=None, core=None, points=8, spin=0.0):
    """A muzzle flash seen from behind the gun (the sight pictures): a flat star facing back
    along the barrel, a smaller one turned between its points, the side blades and a hot core."""
    m, core = m or FLASH(), core or FLASH_CORE()
    root = empty(name, parent, loc)
    for k, (scale, turn, y) in enumerate(((1.0, 0.0, size * 0.5), (0.62, 0.5, size * 0.25))):
        pts = []
        for i in range(points * 2):
            a = (i + turn * 2 + spin) / (points * 2) * math.tau
            rr = size * scale * (1.0 if i % 2 == 0 else 0.34) * (1.0 if i % 4 else 0.8)
            pts.append((math.cos(a) * rr, math.sin(a) * rr))
        slab(root, pts, 0.002, (0, y, 0), (90, 0, 0), m if k == 0 else core, name=f'{name}_star{k}')
    flash_star(root, (0, 0, 0), size * 0.8, name=f'{name}_side', m=m, core=core)
    ball(root, size * 0.3, (0, size * 0.15, 0), m=core, name=f'{name}_hot')
    return root


def smoke_puff(parent, loc, size, seed=3, name='puff'):
    """A low-pressure discharge: a few grey smoke balls round a small hot core (the grenade launcher)."""
    root = empty(name, parent, loc)
    rnd = random.Random(seed)
    smoke = mat('smoke', (0.42, 0.41, 0.39), 0.0, 1.0)
    smoke_dark = mat('smoke_dark', (0.25, 0.24, 0.23), 0.0, 1.0)
    for k in range(9):
        a = k / 9 * math.tau + rnd.uniform(-0.3, 0.3)
        rr = size * rnd.uniform(0.35, 0.75)
        s = size * rnd.uniform(0.28, 0.45)
        ball(root, s, (math.cos(a) * rr, size * rnd.uniform(0.3, 1.1), math.sin(a) * rr), m=smoke if k % 3 else smoke_dark, name=f'{name}_ball{k}')
    ball(root, size * 0.5, (0, size * 1.3, 0), m=smoke, name=f'{name}_front')
    flash_star(root, (0, 0, 0), size * 0.55, name=f'{name}_fire')
    return root


def torus(parent, R, r, loc=(0, 0, 0), rot=(0, 0, 0), m=None, seg=28, seg2=10, name='ring'):
    """A ring round local Y (a sight aperture, a scope ring), major radius R, tube radius r."""
    verts, faces = [], []
    for i in range(seg):
        a = math.tau * i / seg
        for j in range(seg2):
            b = math.tau * j / seg2
            rr = R + r * math.cos(b)
            verts.append((rr * math.cos(a), r * math.sin(b), rr * math.sin(a)))
    for i in range(seg):
        for j in range(seg2):
            i2, j2 = (i + 1) % seg, (j + 1) % seg2
            faces.append((i * seg2 + j, i2 * seg2 + j, i2 * seg2 + j2, i * seg2 + j2))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    for p in me.polygons:
        p.use_smooth = True
    return link(name, me, m, parent, loc, rot)


# --------------------------------------------------------------------- hands
# First-person gloved hands, built in code like a small rig: a shaped palm and back of
# the hand (a subdivided cage), four fingers of three segments with knuckles, a thumb
# of two segments on its padded base, the wrist, the glove's cuff and strap, and a
# sleeve with a cuff and folds. A hand is set on a grip and pressed against it, then
# each finger curls joint by joint until it touches the gun (or the other hand), so it
# wraps round what it holds without passing through it. The trigger finger reaches for
# the trigger. Everything is worked out for a right hand ("hand space": the wrist at the
# origin, fingers along +Y, the back of the hand +Z, the thumb towards -X) and mirrored
# for the left one.


def _rx(a):
    return Matrix.Rotation(R(a), 4, 'X')


def _ry(a):
    return Matrix.Rotation(R(a), 4, 'Y')


def _rz(a):
    return Matrix.Rotation(R(a), 4, 'Z')


def _tr(x, y, z):
    return Matrix.Translation(Vector((x, y, z)))


def _lerp(a, b, t):
    return a + (b - a) * t


def _smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def solid(name, verts, faces, mats, parent, subsurf=0, face_mats=None):
    """A smooth mesh from points (already in the parent's space) and faces, normals outwards."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()
    mats = mats if isinstance(mats, (list, tuple)) else [mats]
    ob = link(name, me, mats[0], parent, (0, 0, 0), (0, 0, 0))
    for m in mats[1:]:
        ob.data.materials.append(m)
    if face_mats:
        for p, k in zip(ob.data.polygons, face_mats):
            p.material_index = k
    if subsurf:
        mod = ob.modifiers.new('subsurf', 'SUBSURF')
        mod.levels = subsurf
        mod.render_levels = subsurf
    return ob


def capsule_geo(G, length, r0, r1, flat=0.86, seg=14, cap=4, mid=4, knuckle=0.0):
    """A rounded finger segment from the joint at G's origin along G's +Y, slightly flat (back +Z).
    `knuckle` swells the back of the joint end."""
    rings = [(-r0 * math.sin(math.pi / 2 * i / cap), r0 * math.cos(math.pi / 2 * i / cap)) for i in range(cap - 1, -1, -1)]
    rings += [(length * j / mid, _lerp(r0, r1, j / mid)) for j in range(1, mid)]
    rings += [(length + r1 * math.sin(math.pi / 2 * i / cap), r1 * math.cos(math.pi / 2 * i / cap)) for i in range(cap)]
    verts = [G @ Vector((0, -r0, 0))]
    for y, r in rings:
        for k in range(seg):
            th = math.tau * k / seg
            s, c = math.sin(th), math.cos(th)
            bump = 1 + knuckle * max(0.0, s) ** 2 * math.exp(-((y / (0.75 * r0)) ** 2))
            verts.append(G @ Vector((r * c * bump, y, r * s * flat * bump)))
    verts.append(G @ Vector((0, length + r1, 0)))
    n, last = len(rings), len(verts) - 1
    faces = [(0, 1 + (k + 1) % seg, 1 + k) for k in range(seg)]
    for i in range(n - 1):
        for k in range(seg):
            a, b = 1 + i * seg + k, 1 + i * seg + (k + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    base = 1 + (n - 1) * seg
    faces += [(base + k, base + (k + 1) % seg, last) for k in range(seg)]
    return verts, faces


def blob_geo(G, rx, ry, rz, seg=16, rings=9):
    """An ellipsoid at G's origin."""
    verts = [G @ Vector((0, 0, -rz))]
    for i in range(1, rings):
        ph = -math.pi / 2 + math.pi * i / rings
        for k in range(seg):
            th = math.tau * k / seg
            verts.append(G @ Vector((rx * math.cos(ph) * math.cos(th), ry * math.cos(ph) * math.sin(th), rz * math.sin(ph))))
    verts.append(G @ Vector((0, 0, rz)))
    last = len(verts) - 1
    faces = [(0, 1 + (k + 1) % seg, 1 + k) for k in range(seg)]
    for i in range(rings - 2):
        for k in range(seg):
            a, b = 1 + i * seg + k, 1 + i * seg + (k + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    base = 1 + (rings - 2) * seg
    faces += [(base + k, base + (k + 1) % seg, last) for k in range(seg)]
    return verts, faces


def cage_geo(fn, cuts=3):
    """A box cage (cube [-1, 1]^3 cut into a grid) bent into shape by fn(u, v, w) -> point.
    Returns points, faces and each face's centre in cube coordinates."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    bm.verts.index_update()
    verts = [fn(v.co.x, v.co.y, v.co.z) for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    centres = [f.calc_center_median() for f in bm.faces]
    bm.free()
    return verts, faces, centres


def loft_geo(G, rings, seg=24, caps=(True, True)):
    """A tube along G's Y axis: rings [(s, rx, rz, offset(theta, s) or None)]."""
    verts, faces = [], []
    for s, rx, rz, off in rings:
        for k in range(seg):
            th = math.tau * k / seg
            d = off(th, s) if off else 0.0
            verts.append(G @ Vector(((rx + d) * math.cos(th), s, (rz + d) * math.sin(th))))
    n = len(rings)
    for i in range(n - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    if caps[0]:
        faces.append(tuple(range(seg)))
    if caps[1]:
        faces.append(tuple(range((n - 1) * seg, n * seg)))
    return verts, faces


def tube_geo(pts, r, seg=6):
    """A thin round tube along a list of points (for stitching)."""
    verts, faces = [], []
    n = len(pts)
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        a = t.orthogonal().normalized()
        b = t.cross(a)
        for k in range(seg):
            th = math.tau * k / seg
            verts.append(p + (a * math.cos(th) + b * math.sin(th)) * r)
    for i in range(n - 1):
        for k in range(seg):
            a0, b0 = i * seg + k, i * seg + (k + 1) % seg
            faces.append((a0, b0, b0 + seg, a0 + seg))
    faces.append(tuple(range(seg)))
    faces.append(tuple(range((n - 1) * seg, n * seg)))
    return verts, faces


class Obstacles:
    """Solid parts a hand must not pass through, in the gun's space, for signed-distance tests."""

    def __init__(self, objects, space):
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        inv = space.matrix_world.inverted()
        self.items = []
        for ob in objects:
            if ob.type != 'MESH' or ob.hide_render:
                continue
            ev = ob.evaluated_get(dg)
            me = ev.to_mesh()
            mw = inv @ ob.matrix_world
            vs = [mw @ v.co for v in me.vertices]
            polys = [tuple(p.vertices) for p in me.polygons]
            ev.to_mesh_clear()
            if not polys:
                continue
            lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
            hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
            self.items.append((BVHTree.FromPolygons(vs, polys), lo, hi))
            self.names = getattr(self, 'names', []) + [ob.name]

    def sd(self, p, reach=0.03):
        """Signed distance from p to the nearest solid (negative inside), capped at `reach`."""
        best = reach
        for bvh, lo, hi in self.items:
            if p.x < lo.x - best or p.y < lo.y - best or p.z < lo.z - best or p.x > hi.x + best or p.y > hi.y + best or p.z > hi.z + best:
                continue
            loc, nor, _, dist = bvh.find_nearest(p)
            if loc is None:
                continue
            best = min(best, dist if (p - loc).dot(nor) >= 0 else -dist)
        return best

    def ray(self, origin, direction):
        best = None
        for bvh, _, _ in self.items:
            loc, nor, _, dist = bvh.ray_cast(origin, direction)
            if loc is not None and (best is None or dist < best[2]):
                best = (loc, nor, dist)
        return best


class WithCapsules:
    """Obstacles plus round capsules (a, b, radius), e.g. the hand's own fingers."""

    def __init__(self, obst, caps):
        self.obst, self.caps = obst, caps

    def sd(self, p, reach=0.03):
        best = self.obst.sd(p, reach)
        for a, b, r in self.caps:
            ab = b - a
            t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-12)))
            best = min(best, (p - (a + ab * t)).length - r)
        return best


# Knuckle (MCP) joint (x, y, z), splay (degrees, + towards the little finger), the three
# segment lengths, and the radius, for the index, middle, ring and little fingers.
FINGERS = (
    ((-0.0292, 0.090, 0.0), -4, (0.043, 0.026, 0.021), 0.0098),
    ((-0.0097, 0.094, 0.0005), -1, (0.047, 0.029, 0.022), 0.0101),
    ((0.0098, 0.090, -0.0005), 2, (0.044, 0.028, 0.021), 0.0096),
    ((0.0283, 0.080, -0.003), 6, (0.035, 0.022, 0.019), 0.0086),
)
THUMB_CMC = Vector((-0.021, 0.022, -0.009))
THUMB_LEN = (0.04, 0.032, 0.027)  # metacarpal (inside the thumb pad), then the two segments
THUMB_R = (0.0112, 0.0104)
GRIP_C = Vector((0.0, 0.068, -0.03))  # where the axis of a held handle crosses the hand
GRIP_D = Vector((-1.0, 0.34, 0.0)).normalized()  # the handle's direction across the palm, towards the thumb


def knuckle_y(x):
    pts = [(f[0][0], f[0][1]) for f in FINGERS]
    if x <= pts[0][0]:
        return pts[0][1] - (pts[0][0] - x) * 0.25
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x <= x1:
            return _lerp(y0, y1, (x - x0) / (x1 - x0))
    return pts[-1][1] - (x - pts[-1][0]) * 0.7


def palm_point(u, v, w, cup=0.0):
    """The palm cage: u across (thumb side -1), v along (wrist -1, knuckles +1), w through (palm -1, back +1)."""
    t = (v + 1) / 2
    hw = _lerp(0.027, 0.0405, _smooth(t * 1.25))
    x = u * hw
    y = _lerp(-0.008, knuckle_y(x) + 0.002, t)
    # The back of the hand slopes down a little from the wrist to the knuckles, domed across, thinner on the little finger's side.
    back = _lerp(0.0138, 0.0098, max(0.0, t) ** 1.1) + 0.003 * (1 - u * u) - 0.002 * max(0.0, u) ** 2
    thenar = 0.006 * _smooth(-u * 1.4) * math.exp(-(((t - 0.3) / 0.3) ** 2))
    hypo = 0.0035 * _smooth(u * 1.6 - 0.3) * math.exp(-(((t - 0.4) / 0.35) ** 2))
    front = -_lerp(0.0125, 0.0115, t) - thenar - hypo
    z = _lerp(front, back, (w + 1) / 2)
    z -= cup * u * u * hw * (0.4 + 0.6 * t)
    return Vector((x, y, z))


def palm_geo(G, cup, n=2.5, rings=26, seg=40):
    """The palm and the back of the hand as one rounded body: each cross-section a rounded
    rectangle (a superellipse) between palm_point's palm side and back, closed with rounded ends."""
    def section(v, k):
        out = []
        for j in range(seg):
            a = math.tau * j / seg
            c, sn = math.cos(a), math.sin(a)
            u = math.copysign(abs(c) ** (2 / n), c) * k
            w = math.copysign(abs(sn) ** (2 / n), sn) * k
            out.append(G @ palm_point(u, v, w, cup))
        return out

    vs = [-1.0 - 0.06 * math.sin(math.pi / 2 * (1 - i / 4)) for i in range(4)] + [-1 + 2 * i / rings for i in range(rings + 1)] +          [1.0 + 0.05 * math.sin(math.pi / 2 * i / 5) for i in range(1, 6)]
    ks = [math.cos(math.pi / 2 * (1 - i / 4) * 0.9) for i in range(4)] + [1.0] * (rings + 1) + [math.cos(math.pi / 2 * i / 5 * 0.9) for i in range(1, 6)]
    verts, faces = [], []
    for v, k in zip(vs, ks):
        verts += section(v, k)
    nr = len(vs)
    for i in range(nr - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    faces.append(tuple(range(seg)))
    faces.append(tuple(range((nr - 1) * seg, nr * seg)))
    return verts, faces


def sleeve_folds(seed):
    """Radial offsets that crease a sleeve: bunched rings near the cuff and a few long creases."""
    rnd = random.Random(seed)
    # Each fold: where it is along the arm, the side it bulges on, how far round it goes,
    # its slant and its height. Folds crowd together near the cuff and thin out further up.
    folds = []
    d = 0.082
    while d < 0.34:
        folds.append((d, rnd.uniform(0, math.tau), rnd.uniform(0.9, 1.8), rnd.uniform(-0.02, 0.02), rnd.uniform(0.0018, 0.0032) * (1.25 if d < 0.2 else 0.8)))
        d += rnd.uniform(0.018, 0.03) * (1.0 if d < 0.2 else 1.8)
    ph = [rnd.random() * math.tau for _ in range(3)]

    def off(th, s):
        d = -s
        f = 0.0
        for d0, c, width, slant, amp in folds:
            ang = math.atan2(math.sin(th - c), math.cos(th - c))
            arc = math.cos(min(math.pi / 2, abs(ang) / width * math.pi / 2)) ** 2
            if arc <= 0:
                continue
            x = d - d0 - slant * math.sin(ang)
            f += amp * arc * (math.exp(-((x / 0.0065) ** 2)) - 0.35 * math.exp(-((x / 0.014) ** 2)))
        f += 0.0012 * math.sin(3 * th + ph[0] + d * 9) * min(1.0, d / 0.15)
        f += 0.0007 * math.sin(5 * th + ph[1] - d * 14)
        return f

    return off


def subdivided(verts, faces, levels):
    """Points and faces of a mesh after `levels` of smooth subdivision."""
    if not levels:
        return verts, faces
    me = bpy.data.meshes.new('tmp_sub')
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    ob = bpy.data.objects.new('tmp_sub', me)
    COLL.objects.link(ob)
    mod = ob.modifiers.new('subsurf', 'SUBSURF')
    mod.levels = mod.render_levels = levels
    bpy.context.view_layer.update()
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    m2 = ev.to_mesh()
    out = ([v.co.copy() for v in m2.vertices], [tuple(p.vertices) for p in m2.polygons])
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)
    return out


def melted(parts, voxel=0.0006, smooth=(0.9, 10)):
    """One smooth skin over overlapping closed parts [(points, faces)]: joined, rebuilt on a fine
    voxel grid (so they become one surface, meeting in soft folds instead of seams) and smoothed."""
    verts, faces = [], []
    for v, f in parts:
        off = len(verts)
        verts += [tuple(x) for x in v]
        faces += [tuple(i + off for i in face) for face in f]
    me = bpy.data.meshes.new('tmp_melt')
    me.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('tmp_melt', me)
    COLL.objects.link(ob)
    rm = ob.modifiers.new('remesh', 'REMESH')
    rm.mode = 'VOXEL'
    rm.voxel_size = voxel
    rm.adaptivity = 0.0
    rm.use_smooth_shade = True
    sm = ob.modifiers.new('smooth', 'SMOOTH')
    sm.factor, sm.iterations = smooth
    bpy.context.view_layer.update()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)
    return out


class Chain:
    """A finger or thumb as one smooth tube of skin along its bent joints: a little wider at each
    joint, flatter on the back, a fleshy pad under each segment, a crease across the palm side of
    each joint, the knuckle standing out on the back as the joint bends, and a rounded tip with a
    nail. segs: [(frame, length)] in hand space, each frame at its joint (+Y along the segment,
    +Z the back of the finger); radii: [(r0, r1)] for each segment. The last segment is the tip
    (its skin has a material of its own: a fingerless glove leaves it bare)."""

    def __init__(self, segs, radii, knuckle=0.3, back=0.8, tip_back=0.7):
        self.frames = [f for f, _ in segs]
        self.lens = [l for _, l in segs]
        self.radii = radii
        self.starts = []
        s = 0.0
        for _, l in segs:
            self.starts.append(s)
            s += l
        self.end = s
        self.quats = [f.to_quaternion() for f in self.frames]
        self.joints = self.starts[1:]
        self.bend = [self.quats[j].rotation_difference(self.quats[j + 1]).angle for j in range(len(segs) - 1)]
        self.win = [1.25 * radii[j + 1][0] for j in range(len(segs) - 1)]
        self.tip_len = radii[-1][1] * 0.95
        self.knuckle, self.back, self.tip_back = knuckle, back, tip_back

    def seg(self, s):
        k = 0
        while k + 1 < len(self.starts) and s >= self.starts[k + 1]:
            k += 1
        return k

    def frame_at(self, s):
        """A ring's centre (on its segment's axis) and turn (blended smoothly across each joint)."""
        k = self.seg(s)
        p = self.frames[k] @ Vector((0, s - self.starts[k], 0))
        q = self.quats[k]
        for j, sj in enumerate(self.joints):
            w = self.win[j]
            if abs(s - sj) < w:
                q = self.quats[j].slerp(self.quats[j + 1], _smooth((s - sj + w) / (2 * w)))
        return p, q.to_matrix()

    def offset(self, th, s):
        """Where the skin is at angle th round the ring at s (x across, z towards the back)."""
        sc = min(s, self.end)
        k = self.seg(sc)
        r0, r1 = self.radii[k]
        t = max(0.0, min(1.0, (sc - self.starts[k]) / self.lens[k]))
        r = _lerp(r0, r1, t)
        for sj in self.joints:
            r *= 1 + 0.035 * math.exp(-((sc - sj) / (1.1 * r0)) ** 2)
        c, sn = math.cos(th), math.sin(th)
        last = k == len(self.lens) - 1
        if sn >= 0:
            zf = self.tip_back if last else self.back
        else:  # a fleshy pad under each segment, the tip's the fullest
            pad = math.exp(-((t - (0.6 if last else 0.5)) / 0.3) ** 2)
            zf = 0.86 + (0.14 if last else 0.08) * pad
        x, z = r * c, r * sn * zf
        extra = 0.0
        for j, sj in enumerate(self.joints):
            d = s - sj
            extra += self.knuckle * r * math.sin(self.bend[j] / 2) * math.exp(-(d / (0.7 * r)) ** 2) * max(0.0, sn) ** 3
            extra -= 0.13 * r * math.exp(-(d / (0.12 * r)) ** 2) * max(0.0, -sn) ** 2
        f = math.sqrt(max(0.0, 1 - ((s - self.end) / self.tip_len) ** 2)) if s > self.end else 1.0
        rr = math.hypot(x, z) or 1e-9
        k2 = (1 + extra / rr) * f
        return x * k2, z * k2

    def point(self, s, th, lift=0.0, frame=None):
        p, Rm = frame or self.frame_at(s)
        x, z = self.offset(th, s)
        if lift:
            n = math.hypot(x, z) or 1e-9
            x, z = x + x / n * lift, z + z / n * lift
        return p + Rm @ Vector((x, 0, z))

    def stations(self):
        ss = list(self.joints) + [self.end]
        s = 0.0
        while s < self.end:
            ss.append(s)
            near = any(abs(s - sj) < 1.4 * w for sj, w in zip(self.joints, self.win))
            s += 0.0007 if near else 0.0015
        ss += [self.end + self.tip_len * math.sin(math.pi / 2 * k / 8) for k in range(1, 8)]
        return sorted(set(round(v, 7) for v in ss))

    def geo(self, G, seg=20, s_to=None):
        """Points, faces and each face's material (0 skin, 1 the tip segment's skin); with s_to,
        only the piece up to there, closed flat (the root of a finger, melted into the palm)."""
        ss = self.stations()
        if s_to is not None:
            ss = [s for s in ss if s < s_to - 1e-6] + [s_to]
        verts = [G @ self.frame_at(ss[0])[0]]
        for s in ss:
            fr = self.frame_at(s)
            for k in range(seg):
                verts.append(G @ self.point(s, math.tau * k / seg, frame=fr))
        verts.append(G @ (self.frame_at(ss[-1])[0] if s_to is not None else self.frame_at(self.end + self.tip_len)[0]))
        n, last = len(ss), len(verts) - 1
        faces = [(0, 1 + (k + 1) % seg, 1 + k) for k in range(seg)]
        mats = [0] * seg
        dip = self.joints[-1]
        for i in range(n - 1):
            m = 1 if ss[i] >= dip - 1e-7 else 0
            for k in range(seg):
                a, b = 1 + i * seg + k, 1 + i * seg + (k + 1) % seg
                faces.append((a, b, b + seg, a + seg))
                mats.append(m)
        base = 1 + (n - 1) * seg
        faces += [(base + k, base + (k + 1) % seg, last) for k in range(seg)]
        mats += [1] * seg
        return verts, faces, mats

    def nail_geo(self, G, nu=6, nv=8, half=50, lift=0.00045, sink=0.0003):
        """A nail: a thin curved plate on the back of the tip segment, its root and free edge rounded."""
        L, S0 = self.lens[-1], self.starts[-1]
        a = math.radians(half)

        def grid(off):
            pts = []
            for j in range(nv + 1):
                for i in range(nu + 1):
                    u = -1 + 2 * i / nu
                    t0 = S0 + L * (0.36 + 0.12 * u * u)
                    t1 = self.end + self.tip_len * (0.32 - 0.4 * u ** 4)
                    s = _lerp(t0, t1, j / nv)
                    pts.append(G @ self.point(s, math.pi / 2 + u * a, off))
            return pts

        top, bot = grid(lift), grid(-sink)
        verts, nb, W = top + bot, len(top), nu + 1
        faces = []
        for j in range(nv):
            for i in range(nu):
                a0 = j * W + i
                faces.append((a0, a0 + 1, a0 + W + 1, a0 + W))
                faces.append((nb + a0, nb + a0 + W, nb + a0 + W + 1, nb + a0 + 1))
        ring = [(0, i) for i in range(nu)] + [(j, nu) for j in range(nv)] + [(nv, i) for i in range(nu, 0, -1)] + [(j, 0) for j in range(nv, 0, -1)]
        idx = [j * W + i for j, i in ring]
        for k in range(len(idx)):
            p0, p1 = idx[k], idx[(k + 1) % len(idx)]
            faces.append((p0, p1, nb + p1, nb + p0))
        return verts, faces


class Hand:
    def __init__(self, side, name, parent, cup=0.25):
        self.side, self.name, self.parent, self.cup = side, name, parent, cup
        self.S = Matrix.Diagonal((-1.0 if side == 'L' else 1.0, 1.0, 1.0, 1.0))
        self.M = self.S.copy()  # hand space -> gun space (mirrored for the left hand)
        self.back = Vector((0, 0, 1))  # the back of the hand's direction, in gun space
        self.fingers = [[0.0, 0.0, 0.0] for _ in FINGERS]
        self.spread = [0.0] * 4
        self.thumb = {'yaw': 40, 'pitch': -25, 'roll': -70, 'a': [0.0, 0.0]}
        self.objects = []

    # ---- placing
    def place(self, P, U, N):
        """Put the hand so a handle through P along U lies across its palm, the back of the hand towards N."""
        e1 = (self.S.to_3x3() @ GRIP_D).normalized()
        z = Vector((0, 0, 1))
        e2 = (z - z.dot(e1) * e1).normalized()
        U = Vector(U).normalized()
        N = Vector(N)
        f2 = (N - N.dot(U) * U).normalized()
        A = Matrix((e1, e2, e1.cross(e2))).transposed()
        B = Matrix((U, f2, U.cross(f2))).transposed()
        Q = (B @ A.transposed()).to_4x4()
        self.M = Matrix.Translation(Vector(P)) @ Q @ self.S @ Matrix.Translation(-GRIP_C)
        self.back = f2
        self.U, self.P = U, Vector(P)

    def turn(self, axis, deg, pivot=None):
        """Rotate the placed hand about an axis in gun space."""
        pivot = Vector(pivot) if pivot is not None else self.M @ GRIP_C
        rot = Matrix.Rotation(R(deg), 4, Vector(axis))
        self.M = Matrix.Translation(pivot) @ rot @ Matrix.Translation(-pivot) @ self.M
        self.back = (rot.to_3x3() @ self.back).normalized()

    def palm_side(self):
        pts = [palm_point(u, v, -1, self.cup) for u in (-0.85, -0.5, -0.15, 0.2, 0.55, 0.85) for v in (-0.7, -0.3, 0.1, 0.5, 0.85)]
        return pts + [self.thumb_frames()[0] @ Vector((0.002, THUMB_LEN[0] * f, -0.01)) for f in (0.3, 0.6, 0.9)]

    def press(self, obst, gap=-0.0008):
        """Slide the hand along its palm normal until the palm just touches the obstacles."""
        pts = self.palm_side()
        for _ in range(10):
            m = min(obst.sd(self.M @ p, 0.08) for p in pts)
            d = m - gap
            if abs(d) < 0.0002:
                break
            self.M = Matrix.Translation(-self.back * d) @ self.M

    def hug(self, obst, gap=-0.0008, span=30):
        """Roll the hand round the handle, pressing it on each time, and keep the roll where the
        palm (mostly under the knuckles) lies closest along the handle."""
        pts = [palm_point(u, v, -1, self.cup) for u in (-0.7, -0.25, 0.2, 0.65) for v in (0.0, 0.45, 0.85)]
        M0, back0 = self.M.copy(), self.back.copy()
        best = None
        for deg in range(-span, span + 1, 3):
            self.M, self.back = M0.copy(), back0.copy()
            self.turn(self.U, deg, self.P)
            self.press(obst, gap)
            score = sum(min(0.02, max(0.0, obst.sd(self.M @ p, 0.05))) for p in pts)
            if best is None or score < best[0] - 1e-6:
                best = (score, deg, self.M.copy(), self.back.copy())
        _, self.hug_deg, self.M, self.back = best

    # ---- fingers
    def finger_frames(self, i, a=None, spread=None):
        (mx, my, mz), splay, lens, _ = FINGERS[i]
        a = self.fingers[i] if a is None else a
        F = _tr(mx, my, mz) @ _rz(-(splay + (self.spread[i] if spread is None else spread)))
        out = []
        for k in range(3):
            F = F @ _rx(-a[k])
            out.append(F)
            F = F @ _tr(0, lens[k], 0)
        return out

    @staticmethod
    def finger_radii(i):
        r = FINGERS[i][3]
        return ((r, r * 0.96), (r * 0.95, r * 0.9), (r * 0.9, r * 0.8))

    def thumb_frames(self, t=None):
        t = t or self.thumb
        F = Matrix.Translation(THUMB_CMC) @ _rz(t['yaw']) @ _rx(t['pitch']) @ _ry(t['roll'])
        out = [F]
        for k in range(2):
            F = F @ _tr(0, THUMB_LEN[k], 0) @ _rx(-t['a'][k])
            out.append(F)
        return out

    @staticmethod
    def thumb_radii():
        return ((0.013, 0.0118), (THUMB_R[0], THUMB_R[0] * 0.96), (THUMB_R[1], THUMB_R[1] * 0.8))

    def pens(self, frames, lens, radii, obst, skip=0):
        """How far each segment sinks into the obstacles (metres; negative = clear)."""
        out = []
        for k, F in enumerate(frames):
            if k < skip:
                out.append(-1.0)
                continue
            G = self.M @ F
            L = lens[k]
            r0, r1 = radii[k]
            n = max(3, int(L / 0.0025))
            ys = [L * j / n for j in range(n + 1)] + ([L + r1 * 0.5] if k == len(frames) - 1 else [])
            worst = -1.0
            for y in ys:
                r = _lerp(r0, r1, min(1.0, y / L)) * 0.88
                worst = max(worst, r - obst.sd(G @ Vector((0, y, 0))))
            out.append(worst)
        return out

    def _curl(self, frames_of, a, lens, radii, obst, top, w, tol, skip=0):
        a = list(a)
        base = self.pens(frames_of(a), lens, radii, obst, skip)
        active = [a[j] < top[j] for j in range(len(a))]
        while any(active):
            trial = [min(top[j], a[j] + (w[j] if active[j] else 0.0)) for j in range(len(a))]
            pens = self.pens(frames_of(trial), lens, radii, obst, skip)
            hit = [k - skip for k in range(skip, len(pens)) if pens[k] > max(tol, base[k] + 1e-4)]
            if hit:
                for j in range(min(hit) + 1):
                    active[j] = False
                continue
            a = trial
            active = [active[j] and a[j] < top[j] for j in range(len(a))]
        return a

    def curl(self, i, obst, top=(92, 100, 70), w=(1.0, 1.2, 0.8), tol=0.0009):
        """Close finger i as far as the obstacles allow: the most closed clear pose along a natural
        curl, then each joint on its own until each part rests on what it holds."""
        lens, radii = FINGERS[i][2], self.finger_radii(i)
        start = [0.0, 0.0, 0.0]
        for k in range(40, -1, -1):
            a = [top[j] * k / 40 for j in range(3)]
            if max(self.pens(self.finger_frames(i, a), lens, radii, obst)) <= tol:
                start = a
                break
        self.fingers[i] = self._curl(lambda a: self.finger_frames(i, a), start, lens, radii, obst, top, w, tol)

    def curl_thumb(self, obst, top=(55, 70), w=(1.0, 1.0), tol=0.0009):
        def frames_of(a):
            return self.thumb_frames(dict(self.thumb, a=a))

        self.thumb['a'] = self._curl(frames_of, self.thumb['a'], THUMB_LEN, self.thumb_radii(), obst, top, w, tol, skip=1)

    def reach(self, i, target, obst, tol=0.0012, spreads=range(-24, 25, 2), a0s=range(0, 84, 4), a1s=range(0, 104, 4), dip=0.6):
        """Bend finger i so its fingertip pad rests on `target` (gun space), e.g. a trigger."""
        lens, radii = FINGERS[i][2], self.finger_radii(i)
        T = Vector(target)
        best = [1e9, None]

        def consider(a0, a1, sp):
            a = (a0, a1, a1 * dip)
            fr = self.finger_frames(i, a, sp)
            d = (self.M @ fr[2] @ Vector((0, lens[2] * 0.55, -radii[2][1] * 0.8)) - T).length
            if d < best[0] and max(self.pens(fr, lens, radii, obst)) <= tol:
                best[0], best[1] = d, (a, sp)

        for sp in spreads:
            for a0 in a0s:
                for a1 in a1s:
                    consider(a0, a1, sp)
        if best[1]:
            (a0, a1, _), sp = best[1]
            for dsp in (-1.5, 0, 1.5):
                for d0 in range(-3, 4):
                    for d1 in range(-3, 4):
                        consider(a0 + d0, a1 + d1, sp + dsp)
            self.fingers[i], self.spread[i] = list(best[1][0]), best[1][1]
        return best[0]

    def aim_thumb(self, target, obst, direction=None, tol=0.0012):
        """Swing, twist and bend the thumb so its pad rests on `target` (gun space), clear of the
        obstacles; with `direction`, its tip also points that way (e.g. forward along the frame)."""
        lens, radii = THUMB_LEN, self.thumb_radii()
        T = Vector(target)
        D = Vector(direction).normalized() if direction else None
        R3 = self.M.to_3x3()
        best = [1e9, None]

        def consider(yaw, pitch, roll, a1, a2):
            t = dict(self.thumb, yaw=yaw, pitch=pitch, roll=roll, a=[a1, a2])
            fr = self.thumb_frames(t)
            cost = (self.M @ fr[2] @ Vector((0, lens[2] * 0.6, -radii[2][1] * 0.6)) - T).length
            if D is not None:
                cost += 0.012 * (1 - (R3 @ fr[2].col[1].xyz).normalized().dot(D))
            if cost < best[0] and max(self.pens(fr, lens, radii, obst)) <= tol:
                best[0], best[1] = cost, (yaw, pitch, roll, a1, a2)

        rolls = (self.thumb['roll'],) if D is None else (-100, -85, -70, -55, -40)
        for roll in rolls:
            for yaw in range(-10, 91, 8):
                for pitch in range(-80, 21, 8):
                    for a1 in range(0, 61, 10):
                        for a2 in range(0, 71, 10):
                            consider(yaw, pitch, roll, a1, a2)
        if best[1]:
            for step in (4, 2):
                y0, p0, r0, b1, b2 = best[1]
                for dr in ((-step, 0, step) if D is not None else (0,)):
                    for dy in (-step, 0, step):
                        for dp in (-step, 0, step):
                            for d1 in (-step * 1.5, 0, step * 1.5):
                                for d2 in (-step * 1.5, 0, step * 1.5):
                                    consider(y0 + dy, p0 + dp, r0 + dr, b1 + d1, b2 + d2)
            y0, p0, r0, b1, b2 = best[1]
            self.thumb.update(yaw=y0, pitch=p0, roll=r0, a=[b1, b2])
        return best[0]

    def fist_point(self):
        """Where a thumb rests across the fingers of a closed fist (gun space)."""
        fr = self.finger_frames(0)
        return self.M @ fr[1] @ Vector((0, FINGERS[0][2][1] * 0.45, FINGERS[0][3] * 1.9))

    def finger_capsules(self):
        """The fingers as capsules (gun space), so the thumb can rest on them without sinking in."""
        caps = []
        for i in range(4):
            fr = self.finger_frames(i)
            for k, (L, (r0, r1)) in enumerate(zip(FINGERS[i][2], self.finger_radii(i))):
                caps.append((self.M @ fr[k].translation, self.M @ (fr[k] @ Vector((0, L, 0))), (r0 + r1) / 2 * 0.92))
        return caps

    # ---- building
    def finger_chain(self, i):
        """Finger i as a Chain: a short piece inside the palm, then its three segments."""
        (mx, my, mz), splay, lens, r = FINGERS[i]
        fr = self.finger_frames(i)
        B = _tr(mx, my, mz) @ _rz(-(splay + self.spread[i])) @ _tr(0, -0.02, 0)
        return Chain([(B, 0.02)] + [(fr[k], lens[k]) for k in range(3)], [(r * 1.02, r)] + list(self.finger_radii(i)))

    def thumb_chain(self):
        tf = self.thumb_frames()
        segs = [(tf[0] @ _tr(0, -0.004, 0), THUMB_LEN[0] + 0.004), (tf[1], THUMB_LEN[1]), (tf[2], THUMB_LEN[2])]
        return Chain(segs, list(self.thumb_radii()), knuckle=0.25, back=0.78, tip_back=0.64)

    def obstacle(self):
        return Obstacles(self.objects, self.parent)

    def _add(self, name, geo, mats, subsurf=0, face_mats=None, parent=None):
        verts, faces = geo[0], geo[1]
        ob = solid(f'{self.name}_{name}', verts, faces, mats, parent or self.parent, subsurf, face_mats)
        self.objects.append(ob)
        return ob

    def build(self, elbow, sleeve_extra=0.22, seed=1):
        """A bare hand in neutral grey: the body of the hand (palm, knuckles, the ball of the thumb,
        the roots of the fingers, the wrist) melted into one skin, the thumb and four fingers with
        nails, and a sleeve with a hemmed cuff and folds. Each part's material says what it is
        (HAND_CODES): the game colours them."""
        M = self.M
        skin, tip = SKIN(), SKIN_TIP()
        chains = [('thumb', self.thumb_chain())] + [(f'finger{i}', self.finger_chain(i)) for i in range(4)]
        # The forearm runs from the wrist towards the elbow.
        e = M.inverted() @ Vector(elbow)
        yf = (-e).normalized()
        zf = Vector((0, 0, 1))
        zf = (zf - zf.dot(yf) * yf).normalized()
        Fa = Matrix((yf.cross(zf), yf, zf)).transposed().to_4x4()
        G = M @ Fa
        self.wrist_bend = math.degrees(yf.angle(Vector((0, 1, 0))))

        def ulna(th, s):  # the knob of the wrist bone on the little finger's side
            d = math.atan2(math.sin(th - R(145)), math.cos(th - R(145)))
            return 0.0016 * math.exp(-((s + 0.016) / 0.008) ** 2) * math.exp(-(d / 0.5) ** 2)

        wrist = [(0.01, 0.0236, 0.0138), (0.0, 0.0254, 0.0158), (-0.012, 0.0266, 0.0172), (-0.024, 0.0276, 0.0182), (-0.038, 0.0289, 0.0196),
                 (-0.052, 0.0302, 0.021), (-0.066, 0.0315, 0.0224), (-0.082, 0.0328, 0.0236)]
        wrist = subdivided(*loft_geo(G, [(s, rx, rz, ulna) for s, rx, rz in wrist], seg=40), 1)
        # The body of the hand.
        body = [palm_geo(M, self.cup)]
        for i, ((mx, my, mz), splay, _, r) in enumerate(FINGERS):
            # The head of each hand bone: a knuckle that stands out on the back as its finger bends.
            flex = math.sin(R(max(0.0, min(90.0, self.fingers[i][0]))))
            K = _tr(mx, my - 0.007 + 0.002 * flex, mz + 0.004 + 0.003 * flex) @ _rz(-(splay + self.spread[i]))
            body.append(blob_geo(M @ K, r * 0.78, 0.011, r * 0.72, seg=24, rings=14))
        tf = self.thumb_frames()
        body.append(blob_geo(M @ tf[0] @ _tr(0.002, THUMB_LEN[0] * 0.45, -0.001), 0.0172, 0.029, 0.0132, seg=28, rings=16))  # the ball of the thumb
        body.append(blob_geo(M @ _tr(-0.001, 0.079, -0.0068), 0.031, 0.0105, 0.0062, seg=28, rings=14))  # the pad across the base of the fingers
        # The web between the thumb and the index finger.
        a = (tf[0] @ Vector((0, THUMB_LEN[0] * 0.8, 0.002))).to_3d()
        b = Vector((FINGERS[0][0][0] + 0.004, FINGERS[0][0][1] - 0.022, 0.001))
        yw = (b - a).normalized()
        zw = Vector((0, 0, 1))
        zw = (zw - zw.dot(yw) * yw).normalized()
        W = Matrix.Translation((a + b) / 2) @ Matrix((yw.cross(zw), yw, zw)).transposed().to_4x4()
        body.append(blob_geo(M @ W, 0.0075, (b - a).length * 0.5, 0.0085, seg=24, rings=14))
        for nm, ch in chains:  # the roots of the thumb and fingers, so they grow out of the hand
            body.append(ch.geo(M, seg=28, s_to=ch.joints[0] + (0.003 if nm == 'thumb' else 0.007))[:2])
        me = melted(body + [wrist[:2]])
        # Its skin is the hand's, or the wrist's (where a glove's cuff would be): whichever part it lies nearest.
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.faces.ensure_lookup_table()
        near_wrist = BVHTree.FromPolygons([Vector(v) for v in wrist[0]], wrist[1])
        vs, fs = [], []
        for v, f in body:
            off = len(vs)
            vs += [Vector(x) for x in v]
            fs += [tuple(i + off for i in face) for face in f]
        near_body = BVHTree.FromPolygons(vs, fs)
        for f in bm.faces:
            c = f.calc_center_median()
            f.material_index = 1 if near_wrist.find_nearest(c)[3] < near_body.find_nearest(c)[3] else 0
            f.smooth = True
        bm.to_mesh(me)
        bm.free()
        ob = link(f'{self.name}_body', me, skin, self.parent, (0, 0, 0), (0, 0, 0))
        ob.data.materials.append(SKIN_WRIST())
        self.objects.append(ob)
        for nm, ch in chains:
            v, f, m = ch.geo(M)
            self._add(nm, (v, f), [skin, tip], 0, m)
            self._add(f'{nm}_nail', ch.nail_geo(M), NAIL())
        # The sleeve: a hemmed cuff just above the wrist, then folds to the elbow and beyond.
        cuff = [(-0.0535, 0.0316, 0.0228), (-0.0552, 0.0346, 0.0258), (-0.0585, 0.0362, 0.0274), (-0.066, 0.0368, 0.028), (-0.073, 0.0366, 0.0278),
                (-0.0755, 0.0358, 0.027)]
        self._add('sleeve_cuff', loft_geo(G, [(s, rx, rz, None) for s, rx, rz in cuff], seg=28), SLEEVE_CUFF(), 1)
        length = e.length + sleeve_extra
        folds = sleeve_folds(seed)
        rings = []
        s = -0.072
        while s > -length:
            t = min(1.0, (-s - 0.07) / 0.33)
            rings.append((s, _lerp(0.0362, 0.05, _smooth(t)), _lerp(0.0276, 0.043, _smooth(t)), folds))
            s -= 0.0035 if s > -0.36 else 0.03
        rings.append((-length, 0.05, 0.043, folds))
        self._add('sleeve', loft_geo(G, rings, seg=28), SLEEVE(), 1)
        return self

    # ---- poses
    def grip(self, obst, trigger=None, thumb=None, thumb_dir=None, top=None):
        """Wrap the fingers round a handle; with `trigger`, the index finger rests on it instead.
        `thumb` is where the thumb's pad goes (gun space), or 'fist' to fold it over the fingers."""
        for i in range(4):
            if i == 0 and trigger is not None:
                continue
            self.curl(i, obst, top=top or (92, 100, 70))
        if trigger is not None:
            self.reach(0, trigger, obst)
        if thumb is not None:
            self.thumb_miss = self.aim_thumb(self.fist_point() if thumb == 'fist' else thumb, WithCapsules(obst, self.finger_capsules()), thumb_dir)
        if trigger is not None:
            lens, r = FINGERS[0][2], self.finger_radii(0)[2][1]
            self.trigger_miss = (self.M @ self.finger_frames(0)[2] @ Vector((0, lens[2] * 0.55, -r * 0.8)) - Vector(trigger)).length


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


# The second set (0.9). Same rules: +Y to the muzzle, +Z up, the main grip near the origin.
# Each returns its moving parts, the muzzle, and for the sight pictures `sight`: the top of
# the front sight, and `rear`: the rear sight's notch (or the middle of its aperture).


def notch_sight(parent, y, base, top, gap=0.006, ear=0.007, length=0.012, m=None, name='rear_sight'):
    """A rear sight: a base and two ears with a square notch between them, the ears' tops at `top`."""
    m = m or BLUED()
    box(parent, (gap + ear * 2, length, 0.004), (0, y, base + 0.002), m=m, bev=0.0008, name=f'{name}_base')
    for s in (-1, 1):
        box(parent, (ear, length, top - base), (s * (gap + ear) / 2, y, (top + base) / 2), m=m, bev=0.0008, name=f'{name}_ear{s}')


def build_axe(root):
    """A fire axe: wooden handle with a rubber grip, red head with a steel edge and a pick.
    Built standing up: the handle along +Z, the hand's grip at the origin, the edge towards +Y."""
    cyl(root, 0.0155, 0.6, (0, 0, 0.245), m=WOOD(), seg=16, bev=0.002, name='handle', axis='Z').scale = (0.85, 1.12, 1)
    cyl(root, 0.0175, 0.15, (0, 0, 0.01), m=RUBBER(), seg=16, bev=0.003, name='grip', axis='Z').scale = (0.88, 1.12, 1)
    for i in range(6):
        cyl(root, 0.0182, 0.006, (0, 0, -0.05 + i * 0.024), m=RUBBER(), seg=16, name=f'grip_ridge{i}', axis='Z').scale = (0.88, 1.12, 1)
    cyl(root, 0.021, 0.026, (0, 0, -0.072), m=RUBBER(), r2=0.0165, seg=16, bev=0.003, name='knob', axis='Z').scale = (0.88, 1.12, 1)
    head = empty('head', root, (0, 0, 0.5))
    # The eye round the handle, then the blade and the pick as thick outlines, the edge in bright steel.
    box(head, (0.034, 0.056, 0.092), (0, 0, 0.0), m=AXE_RED(), bev=0.007, name='eye')
    blade = [(0.02, -0.04), (0.07, -0.032), (0.105, -0.056), (0.134, -0.08), (0.146, -0.035), (0.15, 0.01), (0.146, 0.055), (0.134, 0.093),
             (0.105, 0.072), (0.07, 0.045), (0.02, 0.045)]
    prism(head, blade, 0.016, m=AXE_RED(), bev=0.004, name='blade')
    edge = [(0.118, -0.067), (0.134, -0.08), (0.146, -0.035), (0.15, 0.01), (0.146, 0.055), (0.134, 0.093), (0.118, 0.081), (0.128, 0.05), (0.132, 0.01),
            (0.128, -0.03)]
    prism(head, edge, 0.0168, m=STEEL(), bev=0.0, name='edge')
    pick = [(-0.02, 0.04), (-0.08, 0.026), (-0.152, 0.004), (-0.08, -0.014), (-0.02, -0.034)]
    prism(head, pick, 0.015, m=AXE_RED(), bev=0.004, name='pick')
    prism(head, [(-0.12, 0.013), (-0.152, 0.004), (-0.12, -0.005)], 0.0155, m=STEEL(), bev=0.0, name='pick_tip')
    box(head, (0.0345, 0.03, 0.006), (0, 0, 0.044), m=STEEL(), bev=0.001, name='wedge')
    return {'muzzle': (0, 0.15, 0.5), 'head': head}


def build_magnum(root):
    """A heavy six-shot revolver: stainless frame, fluted cylinder, barrel with a full underlug, wooden grip."""
    frame = [(-0.045, 0.022), (-0.04, 0.046), (-0.026, 0.062), (0.066, 0.066), (0.072, 0.046), (0.07, 0.012), (0.04, 0.006), (0.006, 0.004),
             (-0.02, 0.004), (-0.03, -0.002)]
    prism(root, frame, 0.026, m=STAINLESS(), bev=0.003, name='frame')
    cylinder = empty('cylinder', root, (0, 0.035, 0.0375))
    cyl(cylinder, 0.024, 0.046, (0, 0, 0), m=STAINLESS(), seg=30, bev=0.002, name='cylinder_body')
    dark = mat('bore', (0.005, 0.005, 0.005), 0.0, 1.0)
    for k in range(6):
        a = math.radians(120 + k * 60)
        box(cylinder, (0.004, 0.03, 0.0075), (math.cos(a) * 0.0232, 0, math.sin(a) * 0.0232), (0, -math.degrees(a), 0), BLUED(), bev=0.0015, name=f'flute{k}')
        a = math.radians(90 + k * 60)
        cyl(cylinder, 0.0062, 0.003, (math.cos(a) * 0.0145, 0.0225, math.sin(a) * 0.0145), m=dark, seg=12, name=f'chamber{k}')
    cyl(root, 0.0115, 0.18, (0, 0.156, 0.052), m=STAINLESS(), seg=20, name='barrel')
    cyl(root, 0.0068, 0.004, (0, 0.2465, 0.052), m=dark, seg=14, name='bore_mouth')
    box(root, (0.019, 0.176, 0.024), (0, 0.155, 0.034), m=STAINLESS(), bev=0.004, name='underlug')
    box(root, (0.013, 0.18, 0.008), (0, 0.155, 0.063), m=STAINLESS(), bev=0.0015, name='rib')
    for i in range(7):
        box(root, (0.0135, 0.008, 0.003), (0, 0.083 + i * 0.022, 0.066), m=BLUED(), bev=0, name=f'rib_vent{i}')
    prism(root, [(0.212, 0.067), (0.24, 0.067), (0.239, 0.08), (0.229, 0.08)], 0.0055, m=STAINLESS(), bev=0.0006, name='front_sight')
    box(root, (0.0058, 0.0025, 0.006), (0, 0.2284, 0.0765), m=SIGHT_RED(), bev=0.0004, name='front_insert')
    notch_sight(root, -0.014, 0.066, 0.08, gap=0.0062, ear=0.0068, m=BLUED())
    prism(root, [(-0.045, 0.03), (-0.036, 0.034), (-0.042, 0.058), (-0.056, 0.064), (-0.06, 0.058), (-0.05, 0.05)], 0.009, m=BLUED(), bev=0.001, name='hammer')
    box(root, (0.004, 0.012, 0.008), (-0.0145, 0.004, 0.036), m=BLUED(), bev=0.001, name='latch')
    cyl(root, 0.004, 0.003, (0.0135, -0.01, 0.024), m=BLUED(), seg=10, name='screw', axis='X')
    grip = [(-0.032, 0.004), (0.004, 0.004), (0.008, -0.016), (-0.002, -0.06), (-0.008, -0.088), (-0.046, -0.092), (-0.056, -0.072), (-0.05, -0.03), (-0.047, 0.016)]
    prism(root, grip, 0.033, m=WOOD_DARK(), bev=0.007, name='grip')
    prism(root, [(0.006, 0.006), (0.04, 0.006), (0.042, -0.014), (0.032, -0.022), (0.006, -0.02)], 0.014, m=STAINLESS(), bev=0.002, name='trigger_guard')
    box(root, (0.004, 0.006, 0.016), (0, 0.02, -0.006), (15, 0, 0), BLUED(), bev=0.001, name='trigger')
    return {'muzzle': (0, 0.25, 0.052), 'cylinder': cylinder, 'sight': (0, 0.2295, 0.08), 'rear': (0, -0.014, 0.08)}


def build_double(root):
    """A side-by-side double-barrel shotgun that breaks open: barrels, rib and forend hinge on a pin."""
    barrels = empty('barrels', root, (0, 0, 0))
    dark = mat('bore', (0.005, 0.005, 0.005), 0.0, 1.0)
    for s in (-1, 1):
        cyl(barrels, 0.0125, 0.615, (s * 0.0125, 0.3525, 0.035), m=BLUED(), seg=22, name=f'barrel{s}')
        cyl(barrels, 0.009, 0.004, (s * 0.0125, 0.6605, 0.035), m=dark, seg=16, name=f'bore{s}')
        cyl(barrels, 0.0095, 0.003, (s * 0.0125, 0.0445, 0.035), m=dark, seg=16, name=f'chamber{s}')
        cyl(barrels, 0.0135, 0.012, (s * 0.0125, 0.052, 0.035), m=GUNMETAL(), seg=22, name=f'breech{s}')
    box(barrels, (0.009, 0.6, 0.008), (0, 0.352, 0.0455), m=GUNMETAL(), bev=0.001, name='rib')
    ball(barrels, 0.0032, (0, 0.648, 0.0525), m=BRASS(), name='bead')
    box(barrels, (0.014, 0.6, 0.008), (0, 0.352, 0.0245), m=BLUED(), bev=0.001, name='under_rib')
    box(barrels, (0.016, 0.05, 0.022), (0, 0.075, 0.012), m=GUNMETAL(), bev=0.003, name='lump')
    box(barrels, (0.044, 0.2, 0.026), (0, 0.2, 0.012), m=WOOD(), bev=0.009, name='forend')
    box(barrels, (0.02, 0.014, 0.008), (0, 0.297, 0.0), m=GUNMETAL(), bev=0.002, name='forend_tip')
    # Two shells half out of the chambers, shown while reloading.
    shells = empty('shells', barrels, (0, 0, 0))
    for s in (-1, 1):
        cyl(shells, 0.0102, 0.05, (s * 0.0125, 0.03, 0.035), m=SHELL(), seg=16, name=f'shell{s}')
        cyl(shells, 0.0108, 0.012, (s * 0.0125, 0.0, 0.035), m=BRASS(), seg=16, name=f'shell_base{s}')
    box(root, (0.05, 0.1, 0.05), (0, -0.005, 0.03), m=GUNMETAL(), bev=0.004, name='action')
    box(root, (0.051, 0.055, 0.03), (0, -0.01, 0.024), m=mat('case_steel', (0.26, 0.25, 0.24), 1.0, 0.38), bev=0.003, name='side_plates')
    box(root, (0.046, 0.05, 0.016), (0, 0.065, 0.006), m=GUNMETAL(), bev=0.003, name='action_bar')
    cyl(root, 0.006, 0.052, (0, 0.045, 0.012), m=BLUED(), seg=12, name='hinge_pin', axis='X')
    box(root, (0.016, 0.06, 0.005), (0, -0.07, 0.057), m=BLUED(), bev=0.0015, name='tang')
    box(root, (0.008, 0.012, 0.005), (0, -0.075, 0.061), m=GUNMETAL(), bev=0.001, name='safety')
    box(root, (0.012, 0.034, 0.006), (0.008, -0.04, 0.058), (0, 0, 18), BLUED(), bev=0.0015, name='top_lever')
    stock = [(-0.055, 0.052), (-0.055, 0.008), (-0.085, -0.002), (-0.112, -0.044), (-0.15, -0.066), (-0.178, -0.062), (-0.4, -0.07), (-0.408, 0.044),
             (-0.2, 0.046), (-0.12, 0.05)]
    prism(root, stock, 0.037, m=WOOD(), bev=0.007, name='stock')
    box(root, (0.039, 0.016, 0.118), (0, -0.412, -0.013), (4, 0, 0), RUBBER(), bev=0.005, name='butt_pad')
    prism(root, [(-0.06, 0.004), (-0.004, 0.004), (-0.004, -0.02), (-0.056, -0.022)], 0.016, m=BLUED(), bev=0.002, name='trigger_guard')
    box(root, (0.004, 0.006, 0.016), (0, -0.03, -0.005), (15, 0, 0), BLUED(), bev=0.001, name='trigger')
    return {'muzzle': (0, 0.665, 0.035), 'barrels': barrels, 'shells': shells, 'hinge': (0, 0.045, 0.012),
            'muzzles': [(-0.0125, 0.665, 0.035), (0.0125, 0.665, 0.035)], 'sight': (0, 0.648, 0.0557), 'rear': (0, -0.03, 0.0555)}


def build_smg(root):
    """A compact submachine gun: boxy receiver, perforated barrel jacket, straight magazine,
    front grip and a folding wire stock."""
    box(root, (0.034, 0.22, 0.05), (0, 0.04, 0.035), m=GUNMETAL(), bev=0.004, name='receiver')
    box(root, (0.024, 0.2, 0.008), (0, 0.04, 0.062), m=BLUED(), bev=0.0015, name='top_cover')
    cyl(root, 0.017, 0.13, (0, 0.215, 0.04), m=GUNMETAL(), seg=22, bev=0.002, name='jacket')
    dark = mat('bore', (0.005, 0.005, 0.005), 0.0, 1.0)
    for i in range(4):
        for s in (-1, 1):
            cyl(root, 0.0042, 0.006, (s * 0.0158, 0.175 + i * 0.024, 0.04), m=dark, seg=10, name=f'hole{s}{i}', axis='X')
        cyl(root, 0.0042, 0.006, (0, 0.175 + i * 0.024, 0.0558), m=dark, seg=10, name=f'hole_top{i}', axis='Z')
    cyl(root, 0.0095, 0.024, (0, 0.29, 0.04), m=BLUED(), seg=16, bev=0.0015, name='muzzle')
    cyl(root, 0.0055, 0.004, (0, 0.3005, 0.04), m=dark, seg=12, name='bore_mouth')
    # Hooded front post, rear aperture with guard ears.
    box(root, (0.014, 0.014, 0.012), (0, 0.262, 0.0605), m=BLUED(), bev=0.001, name='front_base')
    for s in (-1, 1):
        box(root, (0.003, 0.012, 0.016), (s * 0.0072, 0.262, 0.074), m=BLUED(), bev=0.0006, name=f'front_ear{s}')
        box(root, (0.003, 0.014, 0.022), (s * 0.0115, -0.058, 0.074), m=BLUED(), bev=0.0006, name=f'rear_ear{s}')
    box(root, (0.0028, 0.006, 0.014), (0, 0.262, 0.07), m=BLUED(), bev=0.0004, name='front_post')
    box(root, (0.02, 0.014, 0.008), (0, -0.058, 0.066), m=BLUED(), bev=0.001, name='rear_base')
    box(root, (0.004, 0.006, 0.006), (0, -0.058, 0.071), m=BLUED(), bev=0.0005, name='rear_stem')
    torus(root, 0.0062, 0.0019, (0, -0.058, 0.0795), m=BLUED(), seg=24, seg2=8, name='rear_ring')
    box(root, (0.008, 0.016, 0.01), (-0.019, 0.11, 0.05), m=BLUED(), bev=0.0015, name='cocking_handle')
    box(root, (0.0345, 0.045, 0.022), (0, 0.07, 0.0), m=GUNMETAL(), bev=0.003, name='mag_well')
    prism(root, [(0.05, 0.0), (0.088, 0.0), (0.1, -0.14), (0.062, -0.142)], 0.022, m=POLY_LIGHT(), bev=0.003, name='magazine')
    box(root, (0.026, 0.044, 0.008), (0, 0.081, -0.145), (-5, 0, 0), POLY(), bev=0.002, name='mag_base')
    prism(root, [(-0.035, 0.012), (0.0, 0.012), (-0.012, -0.075), (-0.046, -0.08)], 0.028, m=POLY(), bev=0.004, name='grip')
    box(root, (0.022, 0.06, 0.012), (0, 0.205, 0.019), m=BLUED(), bev=0.002, name='grip_mount')
    prism(root, [(0.183, 0.015), (0.222, 0.015), (0.218, -0.078), (0.188, -0.078)], 0.026, m=POLY(), bev=0.005, name='front_grip')
    for s in (-1, 1):
        rod(root, (s * 0.014, -0.07, 0.04), (s * 0.014, -0.3, 0.03), 0.0042, m=BLUED(), name=f'stock_top{s}')
        rod(root, (s * 0.014, -0.07, 0.016), (s * 0.014, -0.3, -0.03), 0.0042, m=BLUED(), name=f'stock_low{s}')
    box(root, (0.036, 0.012, 0.09), (0, -0.302, 0.0), m=RUBBER(), bev=0.004, name='butt_plate')
    prism(root, [(0.002, 0.012), (0.045, 0.012), (0.045, -0.014), (0.004, -0.016)], 0.014, m=POLY(), bev=0.002, name='trigger_guard')
    box(root, (0.004, 0.006, 0.016), (0, 0.022, 0.002), (15, 0, 0), BLUED(), bev=0.001, name='trigger')
    return {'muzzle': (0, 0.302, 0.04), 'sight': (0, 0.262, 0.077), 'rear': (0, -0.058, 0.0795)}


def build_grenade(root):
    """A stubby grenade launcher with a six-round revolving drum, a fat barrel, two grips and a leaf sight."""
    drum = empty('drum', root, (0, 0.11, 0.0))
    cyl(drum, 0.055, 0.13, (0, 0, 0), m=DRUM(), seg=30, bev=0.003, name='drum_core')
    for k in range(6):
        a = math.radians(90 + k * 60)
        cyl(drum, 0.025, 0.124, (math.cos(a) * 0.043, 0, math.sin(a) * 0.043), m=DRUM(), seg=18, bev=0.003, name=f'drum_chamber{k}')
    for y in (-0.05, 0.05):
        cyl(drum, 0.0695, 0.008, (0, y, 0), m=YELLOW() if y > 0 else STRAP(), seg=30, name=f'drum_band{y}')
    cyl(root, 0.014, 0.18, (0, 0.11, 0), m=GUNMETAL(), seg=14, name='axle')
    box(root, (0.052, 0.07, 0.094), (0, 0.012, 0.012), m=GUNMETAL(), bev=0.005, name='rear_frame')
    box(root, (0.052, 0.022, 0.1), (0, 0.186, 0.012), m=GUNMETAL(), bev=0.004, name='front_plate')
    box(root, (0.03, 0.2, 0.014), (0, 0.1, 0.079), m=GUNMETAL(), bev=0.003, name='top_strap')
    box(root, (0.03, 0.2, 0.014), (0, 0.1, -0.063), m=GUNMETAL(), bev=0.003, name='bottom_strap')
    cyl(root, 0.0275, 0.25, (0, 0.31, 0.043), m=BLUED(), seg=24, bev=0.002, name='barrel')
    for y in (0.24, 0.32, 0.4):
        cyl(root, 0.0295, 0.012, (0, y, 0.043), m=GUNMETAL(), seg=24, bev=0.002, name=f'barrel_ring{y}')
    dark = mat('bore', (0.005, 0.005, 0.005), 0.0, 1.0)
    cyl(root, 0.021, 0.004, (0, 0.4355, 0.043), m=dark, seg=20, name='bore_mouth')
    # Leaf rear sight with a notch, tall front post between guard ears.
    box(root, (0.026, 0.016, 0.008), (0, 0.02, 0.09), m=BLUED(), bev=0.001, name='leaf_base')
    for s in (-1, 1):
        box(root, (0.008, 0.003, 0.02), (s * 0.0075, 0.02, 0.104), m=BLUED(), bev=0.0005, name=f'leaf_ear{s}')
        box(root, (0.003, 0.012, 0.03), (s * 0.0085, 0.41, 0.085), m=BLUED(), bev=0.0006, name=f'front_ear{s}')
    box(root, (0.023, 0.003, 0.006), (0, 0.02, 0.097), m=BLUED(), bev=0.0005, name='leaf_bar')
    box(root, (0.003, 0.005, 0.036), (0, 0.41, 0.086), m=BLUED(), bev=0.0005, name='front_post')
    box(root, (0.02, 0.016, 0.008), (0, 0.41, 0.072), m=BLUED(), bev=0.001, name='front_base')
    prism(root, [(-0.03, -0.034), (0.008, -0.034), (-0.006, -0.12), (-0.042, -0.125)], 0.03, m=POLY(), bev=0.005, name='grip')
    box(root, (0.022, 0.07, 0.014), (0, 0.31, 0.012), m=GUNMETAL(), bev=0.003, name='grip_mount')
    prism(root, [(0.29, 0.008), (0.33, 0.008), (0.325, -0.088), (0.295, -0.088)], 0.028, m=POLY(), bev=0.005, name='front_grip')
    prism(root, [(-0.02, 0.055), (-0.02, -0.025), (-0.24, -0.05), (-0.265, -0.06), (-0.265, 0.055), (-0.24, 0.06)], 0.022, m=POLY(), bev=0.005, name='stock')
    box(root, (0.03, 0.016, 0.12), (0, -0.272, 0.0), m=RUBBER(), bev=0.005, name='butt_pad')
    prism(root, [(0.004, -0.034), (0.045, -0.034), (0.045, -0.054), (0.006, -0.056)], 0.014, m=POLY(), bev=0.002, name='trigger_guard')
    box(root, (0.004, 0.006, 0.016), (0, 0.022, -0.043), (15, 0, 0), BLUED(), bev=0.001, name='trigger')
    return {'muzzle': (0, 0.44, 0.043), 'drum': drum, 'sight': (0, 0.41, 0.104), 'rear': (0, 0.02, 0.114)}


def build_sniper(root):
    """A bolt-action sniper rifle: long tapered barrel with a brake, scope in rings, polymer stock,
    box magazine, a bolt with a ball knob, and a folded bipod."""
    cyl(root, 0.0165, 0.2, (0, 0.02, 0.04), m=BLUED(), seg=22, name='receiver')
    box(root, (0.028, 0.2, 0.02), (0, 0.02, 0.028), m=BLUED(), bev=0.002, name='receiver_base')
    box(root, (0.004, 0.05, 0.014), (0.0158, 0.04, 0.046), m=mat('bore', (0.005, 0.005, 0.005), 0.0, 1.0), bev=0.0005, name='port')
    cyl(root, 0.0115, 0.62, (0, 0.43, 0.04), m=BLUED(), r2=0.0088, seg=20, name='barrel')
    cyl(root, 0.0135, 0.05, (0, 0.76, 0.04), m=GUNMETAL(), seg=20, bev=0.002, name='brake')
    for i in range(3):
        box(root, (0.028, 0.005, 0.007), (0, 0.748 + i * 0.012, 0.04), m=BLUED(), bev=0, name=f'brake_port{i}')
    bolt = empty('bolt', root, (0, 0.0, 0.04))
    cyl(bolt, 0.0095, 0.13, (0, -0.03, 0), m=STEEL(), seg=16, name='bolt_body')
    cyl(bolt, 0.0125, 0.03, (0, -0.1, 0), m=BLUED(), r2=0.011, seg=16, bev=0.002, name='bolt_shroud')
    rod(bolt, (0.006, -0.045, 0), (0.044, -0.052, -0.026), 0.0042, m=BLUED(), name='bolt_handle')
    ball(bolt, 0.0095, (0.047, -0.053, -0.028), m=BLUED(), name='bolt_knob')
    # Scope.
    cyl(root, 0.0145, 0.2, (0, 0.07, 0.1), m=POLY(), seg=24, name='scope_tube')
    cyl(root, 0.0145, 0.04, (0, 0.19, 0.1), m=POLY(), r2=0.023, seg=24, name='scope_cone')
    cyl(root, 0.0235, 0.055, (0, 0.235, 0.1), m=POLY(), seg=24, bev=0.002, name='scope_bell')
    cyl(root, 0.02, 0.004, (0, 0.2635, 0.1), m=LENS(), seg=24, name='scope_lens')
    cyl(root, 0.0145, 0.026, (0, -0.043, 0.1), m=POLY(), r2=0.0175, seg=24, name='scope_ocular_cone')
    cyl(root, 0.0178, 0.032, (0, -0.072, 0.1), m=POLY(), seg=24, bev=0.002, name='scope_ocular')
    cyl(root, 0.0182, 0.008, (0, -0.091, 0.1), m=RUBBER(), seg=24, name='scope_eyecup')
    cyl(root, 0.0105, 0.022, (0, 0.08, 0.122), m=POLY(), seg=16, bev=0.002, name='turret_top', axis='Z')
    cyl(root, 0.0105, 0.022, (0.022, 0.08, 0.1), m=POLY(), seg=16, bev=0.002, name='turret_side', axis='X')
    for y in (0.0, 0.13):
        cyl(root, 0.0175, 0.014, (0, y, 0.1), m=BLUED(), seg=24, name=f'scope_ring{y}')
        box(root, (0.02, 0.014, 0.03), (0, y, 0.07), m=BLUED(), bev=0.002, name=f'ring_base{y}')
    box(root, (0.016, 0.22, 0.006), (0, 0.06, 0.06), m=BLUED(), bev=0.001, name='scope_rail')
    stock = [(0.34, 0.031), (0.34, 0.002), (0.3, -0.008), (0.08, -0.012), (0.04, -0.02), (-0.03, -0.02), (-0.06, -0.088), (-0.112, -0.092),
             (-0.088, -0.03), (-0.14, -0.04), (-0.42, -0.07), (-0.43, -0.07), (-0.43, 0.062), (-0.2, 0.074), (-0.13, 0.072), (-0.1, 0.044), (-0.08, 0.032)]
    prism(root, stock, 0.038, m=STOCK_GREEN(), bev=0.006, name='stock')
    box(root, (0.04, 0.016, 0.136), (0, -0.438, -0.004), m=RUBBER(), bev=0.005, name='butt_pad')
    box(root, (0.024, 0.065, 0.032), (0, 0.06, -0.022), m=BLUED(), bev=0.003, name='magazine')
    box(root, (0.02, 0.02, 0.014), (0, 0.33, -0.006), m=BLUED(), bev=0.002, name='bipod_mount')
    for s in (-1, 1):
        rod(root, (s * 0.012, 0.335, -0.008), (s * 0.012, 0.5, 0.016), 0.0048, m=BLUED(), name=f'bipod_leg{s}')
        ball(root, 0.006, (s * 0.012, 0.502, 0.016), m=RUBBER(), name=f'bipod_foot{s}')
    prism(root, [(-0.033, -0.02), (0.022, -0.02), (0.022, -0.044), (-0.03, -0.046)], 0.016, m=BLUED(), bev=0.002, name='trigger_guard')
    box(root, (0.004, 0.006, 0.016), (0, -0.006, -0.026), (15, 0, 0), BLUED(), bev=0.001, name='trigger')
    return {'muzzle': (0, 0.787, 0.04), 'bolt': bolt}


def build_plasma(root):
    """A plasma rifle: pale armoured body, a glowing energy cell on the right side, twin emitter
    prongs round a glowing coil, glowing ring sight."""
    body = [(-0.085, 0.074), (0.11, 0.074), (0.14, 0.064), (0.14, 0.0), (0.1, -0.012), (0.0, -0.012), (-0.085, 0.004)]
    prism(root, body, 0.05, m=SCI_WHITE(), bev=0.006, name='body')
    box(root, (0.052, 0.18, 0.012), (0, 0.03, 0.006), m=SCI_DARK(), bev=0.002, name='body_base')
    box(root, (0.046, 0.15, 0.05), (0, 0.205, 0.036), m=SCI_DARK(), bev=0.006, name='handguard')
    for i in range(5):
        box(root, (0.047, 0.012, 0.03), (0, 0.15 + i * 0.026, 0.038), m=SCI_WHITE(), bev=0.002, name=f'guard_rib{i}')
    # The energy cell, half out of the body's right side, with dark end caps and clamps.
    cyl(root, 0.0135, 0.13, (0.022, 0.035, 0.066), m=PLASMA_CELL(), seg=20, name='cell')
    for y in (-0.034, 0.104):
        cyl(root, 0.0158, 0.014, (0.022, y, 0.066), m=SCI_DARK(), seg=20, bev=0.002, name=f'cell_cap{y}')
    for y in (0.015, 0.055):
        cyl(root, 0.0148, 0.006, (0.022, y, 0.066), m=SCI_DARK(), seg=20, name=f'cell_clamp{y}')
    for k in range(3):
        box(root, (0.026, 0.045, 0.004), (-0.008, 0.05, 0.077 + k * 0.007), m=SCI_DARK() if k % 2 == 0 else SCI_WHITE(), bev=0.001, name=f'fin{k}')
    strip = mat('plasma_strip', (0.2, 0.55, 0.9), 0.0, 0.4, emit=(0.25, 0.65, 1.0), strength=1.2)
    for s in (-1, 1):
        box(root, (0.0512, 0.004, 0.012), (0, 0.15 + s * 0.012, 0.05), m=strip, bev=0.0, name=f'glow_strip{s}')
    # Emitter: two prongs round a glowing core and coil.
    for z, n in ((0.064, 'upper'), (0.008, 'lower')):
        box(root, (0.024, 0.17, 0.012), (0, 0.355, z), m=SCI_DARK(), bev=0.003, name=f'prong_{n}')
        box(root, (0.026, 0.03, 0.014), (0, 0.44, z), m=SCI_WHITE(), bev=0.003, name=f'prong_tip_{n}')
    cyl(root, 0.0085, 0.17, (0, 0.36, 0.036), m=PLASMA_CELL(), seg=16, name='core')
    for i in range(5):
        torus(root, 0.0135, 0.0028, (0, 0.3 + i * 0.03, 0.036), m=SCI_WHITE(), seg=20, seg2=8, name=f'coil{i}')
    cyl(root, 0.017, 0.02, (0, 0.285, 0.036), m=SCI_DARK(), seg=20, bev=0.002, name='emitter_base')
    # Sights: a glowing rear ring on a post, a front post with a glowing tip.
    box(root, (0.006, 0.01, 0.014), (0, -0.05, 0.081), m=SCI_DARK(), bev=0.001, name='rear_post')
    torus(root, 0.0085, 0.0021, (0, -0.05, 0.0965), m=PLASMA_CELL(), seg=24, seg2=8, name='rear_ring')
    box(root, (0.004, 0.008, 0.024), (0, 0.13, 0.084), m=SCI_DARK(), bev=0.0008, name='front_post')
    ball(root, 0.0026, (0, 0.13, 0.0965), m=PLASMA_CELL(), name='front_tip')
    prism(root, [(-0.035, -0.005), (0.0, -0.005), (-0.012, -0.085), (-0.046, -0.09)], 0.03, m=SCI_DARK(), bev=0.005, name='grip')
    stock = [(-0.085, 0.072), (-0.085, 0.004), (-0.27, -0.035), (-0.29, -0.035), (-0.29, 0.068), (-0.2, 0.074)]
    prism(root, stock, 0.042, m=SCI_WHITE(), bev=0.006, name='stock')
    box(root, (0.044, 0.014, 0.106), (0, -0.295, 0.017), m=SCI_DARK(), bev=0.004, name='butt_pad')
    prism(root, [(0.002, -0.005), (0.045, -0.005), (0.045, -0.03), (0.004, -0.032)], 0.016, m=SCI_DARK(), bev=0.002, name='trigger_guard')
    box(root, (0.004, 0.006, 0.016), (0, 0.022, -0.014), (15, 0, 0), BLUED(), bev=0.001, name='trigger')
    return {'muzzle': (0, 0.45, 0.036), 'sight': (0, 0.13, 0.0965), 'rear': (0, -0.05, 0.0965)}


BUILDERS = {
    'knife': build_knife,
    'pistol': build_pistol,
    'shotgun': build_shotgun,
    'rifle': build_rifle,
    'minigun': build_minigun,
    'rocket': build_rocket,
    'axe': build_axe,
    'magnum': build_magnum,
    'double': build_double,
    'smg': build_smg,
    'grenade': build_grenade,
    'sniper': build_sniper,
    'plasma': build_plasma,
}


def bar(parent, a, b, w, h, m, name):
    """A rectangular bar from a to b, points (y, z) on the weapon's centre line, w across, h thick."""
    a, b = Vector((0, *a)), Vector((0, *b))
    d = b - a
    return box(parent, (w, d.length + h, h), (a + b) / 2, (math.degrees(math.atan2(d.z, d.y)), 0, 0), m, bev=0.0015, name=name)


def view_parts(name, root, parts=None):
    """Parts only the first-person view needs: an open trigger guard with a trigger the finger
    can rest on (the pickups keep their simpler shapes), and the minigun's front handle."""
    guards = {
        # guard loop points (y, z), trigger (y, top z, bottom z)
        'pistol': ([(0.004, -0.005), (0.042, -0.005), (0.047, 0.004), (0.045, 0.021)], (0.023, 0.02, 0.002)),
        'shotgun': ([(-0.068, 0.002), (-0.068, -0.024), (-0.012, -0.024), (-0.009, 0.002)], (-0.04, 0.001, -0.017)),
        'rifle': ([(0.0, -0.024), (0.042, -0.024), (0.047, -0.013), (0.047, 0.005)], (0.021, 0.004, -0.015)),
        'rocket': ([(0.012, -0.028), (0.06, -0.028), (0.064, -0.014), (0.062, 0.012)], (0.035, 0.01, -0.016)),
        'magnum': ([(0.005, -0.019), (0.034, -0.021), (0.042, -0.011), (0.042, 0.007)], (0.019, 0.004, -0.014)),
        'double': ([(-0.062, 0.004), (-0.062, -0.021), (-0.006, -0.021), (-0.003, 0.004)], (-0.044, 0.003, -0.014)),
        'smg': ([(0.002, -0.015), (0.037, -0.015), (0.043, -0.005), (0.044, 0.011)], (0.019, 0.01, -0.008)),
        'grenade': ([(0.004, -0.052), (0.039, -0.052), (0.045, -0.042), (0.046, -0.034)], (0.021, -0.035, -0.051)),
        'sniper': ([(-0.033, -0.026), (-0.033, -0.045), (0.017, -0.045), (0.021, -0.019)], (-0.007, -0.02, -0.037)),
        'plasma': ([(0.002, -0.027), (0.039, -0.027), (0.045, -0.017), (0.045, -0.006)], (0.02, -0.007, -0.025)),
    }
    guard_mat = {'shotgun': BLUED, 'double': BLUED, 'sniper': BLUED, 'magnum': STAINLESS, 'plasma': SCI_DARK}
    if name in guards:
        for ob in list(root.children_recursive):
            if ob.name.split('.')[0] in ('trigger_guard', 'trigger'):
                bpy.data.objects.remove(ob, do_unlink=True)
        guard, (y, zt, zb) = guards[name]
        for k, (a, b) in enumerate(zip(guard, guard[1:])):
            bar(root, a, b, 0.012, 0.0045, guard_mat.get(name, POLY)(), f'guard{k}')
        for k, ty in enumerate((y, y + 0.017) if name == 'double' else (y,)):  # the double has two triggers
            mid = (zt + zb) / 2
            prof = [(ty - 0.0025, zt), (ty + 0.0025, zt), (ty + 0.003, mid), (ty + 0.0055, zb), (ty + 0.002, zb), (ty - 0.0015, mid)]
            prism(root, prof, 0.006, m=BLUED(), bev=0.0008, name='trigger' if k == 0 else 'trigger_front')
    if name == 'minigun':
        # A side handle on the left of the barrel housing for the left hand.
        box(root, (0.026, 0.05, 0.036), (-0.064, 0.075, -0.004), m=GUNMETAL(), bev=0.005, name='side_mount')
        cyl(root, 0.0145, 0.1, (-0.125, 0.075, -0.004), m=POLY(), seg=18, bev=0.003, name='side_handle', axis='X')
        cyl(root, 0.0175, 0.01, (-0.177, 0.075, -0.004), m=POLY(), seg=18, bev=0.003, name='side_handle_cap', axis='X')
    if name == 'rifle' and parts is not None:
        # A charging handle on the left of the receiver, in a slot, for the reload.
        box(root, (0.002, 0.08, 0.008), (-0.0185, 0.12, 0.042), m=mat('bore', (0.005, 0.005, 0.005), 0.0, 1.0), bev=0, name='charger_slot')
        ch = empty('charger', root, (-0.018, 0.155, 0.042))
        cyl(ch, 0.006, 0.03, (-0.015, 0, 0), m=BLUED(), seg=14, bev=0.0015, name='charger_rod', axis='X')
        cyl(ch, 0.0085, 0.01, (-0.032, 0, 0), m=POLY(), seg=16, bev=0.002, name='charger_knob', axis='X')
        parts['charger'] = ch


def aim_parts(name, root, parts):
    """Sights for the sight pictures only (the other frames and pickups keep their shapes): the
    pistol's rear sight gets a notch and three white dots, the rifle's sight becomes an open
    red-dot sight, and the rocket launcher gets an aperture and a post on its sight box."""
    def drop(*names):
        for ob in list(root.children_recursive):
            if ob.name.split('.')[0] in names:
                bpy.data.objects.remove(ob, do_unlink=True)

    white = mat('sight_white', (0.85, 0.85, 0.8), 0.0, 0.4, emit=(1.0, 1.0, 0.92), strength=0.6)
    if name == 'pistol':
        drop('rear_sight')
        notch_sight(parts['slide'], -0.028, 0.069, 0.0785, gap=0.0085, ear=0.0068)
        for x, y, z in ((0, 0.1448, 0.0752), (-0.0076, -0.0342, 0.0748), (0.0076, -0.0342, 0.0748)):
            ball(parts['slide'], 0.0017, (x, y, z), (1, 0.4, 1), m=white, name='sight_dot')
    elif name == 'rifle':
        drop('sight_body', 'sight_lens')
        box(root, (0.03, 0.06, 0.008), (0, 0.0, 0.074), m=POLY(), bev=0.002, name='dot_base')
        for s in (-1, 1):
            box(root, (0.004, 0.06, 0.04), (s * 0.013, 0.0, 0.094), m=POLY(), bev=0.0015, name=f'dot_wall{s}')
        box(root, (0.03, 0.06, 0.004), (0, 0.0, 0.112), m=POLY(), bev=0.0015, name='dot_roof')
        box(root, (0.024, 0.004, 0.004), (0, 0.028, 0.107), m=LENS(), bev=0, name='dot_glass_top')
        ball(root, 0.0017, (0, 0.026, 0.0965), (1, 0.4, 1), m=SIGHT_DOT(), name='red_dot')
    elif name == 'rocket':
        x = -0.065
        box(root, (0.02, 0.014, 0.012), (x, 0.168, 0.131), m=POLY(), bev=0.002, name='aperture_post')
        torus(root, 0.0085, 0.0024, (x, 0.168, 0.1455), m=POLY(), seg=24, seg2=8, name='aperture')
        box(root, (0.018, 0.014, 0.008), (x, 0.236, 0.129), m=POLY(), bev=0.002, name='front_base')
        box(root, (0.0035, 0.006, 0.014), (x, 0.236, 0.139), m=POLY(), bev=0.0005, name='front_post')
        for s in (-1, 1):
            box(root, (0.003, 0.012, 0.022), (x + s * 0.0085, 0.236, 0.14), m=POLY(), bev=0.0005, name=f'front_ear{s}')


# How the hands hold each weapon, in the weapon's own frame (+Y to the muzzle, +Z up):
# at: a point on the handle's axis, up: the handle's direction (towards the thumb), back:
# where the back of the hand faces, elbow: where the forearm goes, trigger: where the
# index fingertip rests (None: it wraps round the handle too), thumb: where the thumb's
# pad rests ('fist': folded over the fingers), roll: the thumb's twist, turn: extra twists
# of the hand (axis, degrees), parent: a moving part the hand follows (the shotgun's pump).
HOLDS = {
    'knife': [
        # A fist round the handle, the blade up out of it; the forearm comes up from the lower right
        # (its elbow given in the camera's space), so the knife is held out in front, ready to stab or slash.
        dict(side='R', hug=0, at=(0, 0, -0.004), up=(0, 0, 1), back=(1, -0.15, 0), elbow=(0.3, 0.02, -0.42), view_elbow=True, thumb='fist', cup=0.35),
    ],
    'pistol': [
        dict(side='R', hug=0, at=(0, -0.017, -0.031), up=(0, 0.131, 0.991), back=(1, -0.3, 0), elbow=(0.08, -0.3, -0.22),
             trigger=(0, 0.019, 0.008), thumb=(-0.025, 0.004, 0.023), thumb_dir=(0, 1, 0.15)),
        dict(side='L', at=(-0.012, 0.0, -0.052), up=(0, 0.2, 0.98), back=(-1, -0.2, -0.15), elbow=(-0.12, -0.26, -0.24),
             thumb=(-0.028, 0.032, 0.004), thumb_dir=(0, 1, 0.05)),
    ],
    'shotgun': [
        dict(side='R', hug=0, at=(0, -0.117, -0.008), up=(0, 0.5, 0.866), back=(1, -0.3, 0.15), elbow=(0.08, -0.38, -0.2),
             trigger=(0, -0.043, -0.007), thumb=(-0.006, -0.124, 0.05), thumb_dir=(-0.9, 0.3, -0.3)),
        dict(side='L', at=(0, 0.25, 0.012), up=(-0.4, 0.92, 0), back=(0.1, 0, -1), elbow=(-0.2, 0.06, -0.2), parent='pump',
             thumb=(-0.032, 0.3, 0.02), thumb_dir=(0, 1, 0.1), cup=0.3),
    ],
    'rifle': [
        dict(side='R', hug=0, at=(0, -0.024, -0.057), up=(0, 0.169, 0.986), back=(1, -0.3, 0), elbow=(0.08, -0.3, -0.26),
             trigger=(0, 0.017, -0.006), thumb=(-0.026, -0.012, 0.004), thumb_dir=(0, 1, 0.1)),
        dict(side='L', at=(0, 0.3, 0.032), up=(-0.4, 0.92, 0), back=(0.1, 0, -1), elbow=(-0.2, 0.1, -0.2),
             thumb=(-0.031, 0.35, 0.032), thumb_dir=(0, 1, 0.1), cup=0.3),
    ],
    'minigun': [
        dict(side='R', hug=0, at=(0, -0.164, -0.1), up=(0, 0.179, 0.984), back=(1, -0.3, 0), elbow=(0.08, -0.45, -0.26),
             thumb=(-0.027, -0.142, -0.062)),
        dict(side='L', hug=10, at=(-0.132, 0.075, -0.004), up=(1, 0, 0), back=(0, 0.45, 1), elbow=(-0.22, -0.2, -0.22),
             thumb='fist', cup=0.35),
    ],
    'rocket': [
        dict(side='R', hug=0, at=(0, -0.017, -0.057), up=(0, 0.157, 0.988), back=(1, -0.3, 0), elbow=(0.08, -0.3, -0.26),
             trigger=(0, 0.031, -0.004), thumb=(-0.026, 0.002, -0.012)),
        dict(side='L', at=(0, 0.217, -0.045), up=(0, 0.055, 0.998), back=(-1, -0.3, 0), elbow=(-0.12, -0.02, -0.28),
             thumb=(-0.026, 0.234, -0.012)),
    ],
    # The axe's arm is given per frame (POSES), as it swings.
    'axe': [
        dict(side='R', hug=0, at=(0, 0, 0.0), up=(0, 0, 1), back=(1, -0.15, 0), elbow=(0.06, -0.26, -0.24), thumb='fist', cup=0.35),
    ],
    'magnum': [
        dict(side='R', hug=0, at=(0, -0.0226, -0.03), up=(0, 0.177, 0.984), back=(1, -0.3, 0), elbow=(0.08, -0.3, -0.22),
             trigger=(0, 0.015, -0.006), thumb=(-0.025, 0.004, 0.01), thumb_dir=(0, 1, 0.15)),
        dict(side='L', at=(-0.012, -0.004, -0.058), up=(0, 0.2, 0.98), back=(-1, -0.2, -0.15), elbow=(-0.12, -0.26, -0.24),
             thumb=(-0.027, 0.032, -0.006), thumb_dir=(0, 1, 0.05)),
    ],
    'double': [
        dict(side='R', hug=0, at=(0, -0.118, -0.01), up=(0, 0.55, 0.835), back=(1, -0.3, 0.15), elbow=(0.08, -0.38, -0.2),
             trigger=(0, -0.047, -0.006), thumb=(-0.006, -0.112, 0.054), thumb_dir=(-0.9, 0.3, -0.3)),
        dict(side='L', at=(0, 0.2, 0.012), up=(-0.4, 0.92, 0), back=(0.1, 0, -1), elbow=(-0.2, 0.04, -0.2), parent='barrels',
             thumb=(-0.031, 0.24, 0.026), thumb_dir=(0, 1, 0.1), cup=0.3),
    ],
    'smg': [
        dict(side='R', hug=0, at=(0, -0.025, -0.045), up=(0, 0.127, 0.992), back=(1, -0.3, 0), elbow=(0.08, -0.3, -0.26),
             trigger=(0, 0.016, 0.001), thumb=(-0.026, -0.012, 0.016), thumb_dir=(0, 1, 0.1)),
        dict(side='L', at=(0, 0.203, -0.03), up=(0, 0.043, 0.999), back=(-1, -0.3, 0), elbow=(-0.12, -0.02, -0.28),
             thumb=(-0.025, 0.214, -0.004)),
    ],
    'grenade': [
        dict(side='R', hug=0, at=(0, -0.0163, -0.07), up=(0, 0.145, 0.989), back=(1, -0.3, 0), elbow=(0.08, -0.3, -0.27),
             trigger=(0, 0.018, -0.043), thumb=(-0.034, -0.006, -0.022), thumb_dir=(0, 1, 0.1)),
        dict(side='L', at=(0, 0.31, -0.038), up=(0, 0.052, 0.999), back=(-1, -0.3, 0), elbow=(-0.12, 0.08, -0.3),
             thumb=(-0.026, 0.323, -0.004)),
    ],
    'sniper': [
        dict(side='R', hug=0, at=(0, -0.0695, -0.05), up=(0, 0.385, 0.923), back=(1, -0.3, 0.1), elbow=(0.08, -0.36, -0.22),
             trigger=(0, -0.01, -0.028), thumb=(-0.027, -0.072, 0.02), thumb_dir=(0, 1, 0.2)),
        dict(side='L', at=(0, 0.22, 0.01), up=(-0.4, 0.92, 0), back=(0.1, 0, -1), elbow=(-0.2, 0.06, -0.2),
             thumb=(-0.03, 0.26, 0.026), thumb_dir=(0, 1, 0.1), cup=0.3),
    ],
    'plasma': [
        dict(side='R', hug=0, at=(0, -0.0245, -0.055), up=(0, 0.138, 0.99), back=(1, -0.3, 0), elbow=(0.08, -0.3, -0.26),
             trigger=(0, 0.017, -0.016), thumb=(-0.034, -0.01, 0.006), thumb_dir=(0, 1, 0.1)),
        dict(side='L', at=(0, 0.2, 0.036), up=(-0.4, 0.92, 0), back=(0.1, 0, -1), elbow=(-0.2, 0.1, -0.2),
             thumb=(-0.034, 0.24, 0.042), thumb_dir=(0, 1, 0.1), cup=0.3),
    ],
}


def add_hands(name, root, parts, holds=None):
    """Build the weapon's hands: each one placed, pressed onto its handle, its fingers closed round it.
    `holds` replaces HOLDS[name] (a pose of its own); a hold with view_elbow gives its elbow in the
    camera's space instead of the weapon's, for arms that must come in from below the picture."""
    gun = [ob for ob in root.children_recursive if ob.type == 'MESH' and not ob.hide_render]
    hands = []
    for k, h in enumerate(holds or HOLDS[name]):
        parent = parts[h['parent']] if h.get('parent') else root
        if h.get('view_elbow'):
            bpy.context.view_layer.update()
            h = dict(h, elbow=tuple(parent.matrix_world.inverted() @ Vector(h['elbow'])))
        hand = Hand(h['side'], f"hand_{h['side'].lower()}", parent, cup=h.get('cup', 0.25))
        hand.place(h['at'], h['up'], h['back'])
        for axis, deg in h.get('turn', ()):
            hand.turn(axis, deg)
        hand.thumb['roll'] = h.get('roll', -70)
        # own_space: the obstacles measured in the space of the part the hand follows (right when that
        # part has been moved or sits away from the gun's origin; the first weapons keep the gun's space).
        obst = Obstacles(gun + [o for other in hands for o in other.objects], parent if h.get('own_space') else root)
        hand.hug_deg = 0
        if h.get('hug', 30):
            hand.hug(obst, h.get('gap', -0.0008), h.get('hug', 30))
        else:
            hand.press(obst, h.get('gap', -0.0008))
        hand.grip(obst, trigger=h.get('trigger'), thumb=h.get('thumb'), thumb_dir=h.get('thumb_dir'))
        hand.build(h['elbow'], seed=k + 1)
        t = hand.thumb
        print(f"hand {name} {h['side']}: roll {hand.hug_deg} fingers {[[round(a) for a in f] for f in hand.fingers]} thumb {round(t['yaw'])} {round(t['pitch'])} {round(t['roll'])} {[round(a) for a in t['a']]}"
              f" misses: thumb {getattr(hand, 'thumb_miss', 0) * 1000:.0f} mm, trigger {getattr(hand, 'trigger_miss', 0) * 1000:.0f} mm; wrist bend {hand.wrist_bend:.0f}")
        hands.append(hand)
    return hands


# How each weapon sits in front of the camera: (x, forward, z), (rx, ry, rz), plus frames.
VIEW = {
    'knife': ((0.085, 0.24, -0.15), (-50, -15, 18)),
    'pistol': ((0.045, 0.24, -0.1), (6, -12, 13)),
    'shotgun': ((0.06, 0.33, -0.16), (5, -10, 9)),
    'rifle': ((0.06, 0.32, -0.155), (5, -10, 9)),
    'minigun': ((0.09, 0.42, -0.2), (6, -10, 9)),
    'rocket': ((0.1, 0.3, -0.17), (4, -8, 5)),
    'axe': ((0, 0, 0), (0, 0, 0)),  # placed per frame by AXE_SWING
    'magnum': ((0.045, 0.255, -0.1), (6, -12, 19)),
    'double': ((0.06, 0.33, -0.16), (5, -10, 9)),
    'smg': ((0.06, 0.3, -0.13), (6, -11, 11)),
    'grenade': ((0.1, 0.36, -0.14), (7, -9, 20)),
    'sniper': ((0.075, 0.37, -0.165), (5, -9, 10)),
    'plasma': ((0.06, 0.32, -0.155), (5, -10, 9)),
}

VIEW_SCALE = {
    'pistol': (1.25, 1.0, 1.1),
    'shotgun': (1.35, 1.0, 1.2),
    'rifle': (1.35, 1.0, 1.2),
    'minigun': (1.2, 1.0, 1.15),
    'rocket': (1.0, 1.0, 1.0),
    'knife': (1.2, 1.2, 1.2),
    'axe': (1.15, 1.15, 1.15),
    'magnum': (1.25, 1.0, 1.1),
    'double': (1.35, 1.0, 1.2),
    'smg': (1.3, 1.0, 1.15),
    'grenade': (1.2, 1.0, 1.1),
    'sniper': (1.35, 1.0, 1.2),
    'plasma': (1.3, 1.0, 1.15),
}

# Frames per weapon: name -> (offset (x, y, z), extra rotation (deg), flash on?, special)
FRAMES = {
    'knife': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        # the slash: across to the left, kept high enough that the hand stays in the picture
        'fire1': ((-0.05, 0.05, 0.06), (-20, 0, 25), False, None),
        'fire2': ((-0.1, 0.06, 0.07), (-32, 0, 40), False, None),
    },
    'pistol': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.02, 0.012), (-8, 0, 0), True, ('slide', -0.02)),
        'fire2': ((0, -0.01, 0.006), (-4, 0, 0), False, ('slide', -0.01)),
    },
    'shotgun': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.03, 0.012), (-7, 0, 0), True, None),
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
    # The second set: the flash is True, False or 'alt' (a smaller flash turned between the
    # first one's points); special is one (kind, ...) or a list of them (see pose_parts).
    'magnum': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.012, 0.006), (3, 0, 0), True, None),
        'fire2': ((0, -0.03, 0.026), (15, 0, 0), False, None),
    },
    'double': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.03, 0.012), (4, 0, 0), True, None),
        'fire2': ((0, -0.035, 0.028), (9, 0, 0), False, None),
        'fire3': ((-0.02, 0.0, 0.04), (28, 0, 12), False, [('pivot', 'barrels', 'hinge', (-38, 0, 0)), ('show', 'shells')]),
    },
    'smg': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.012, 0.006), (2, 0, 0), True, None),
        'fire2': ((0, -0.007, 0.003), (1, 0, 0), 'alt', None),
    },
    'grenade': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.02, 0.01), (3, 0, 0), True, None),
        'fire2': ((0, -0.035, 0.025), (8, 0, 0), False, [('turn', 'drum', (0, 30, 0))]),
    },
    'sniper': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.025, 0.01), (3, 0, 0), True, None),
        'fire2': ((0, -0.045, 0.03), (8, 0, 0), False, None),
        'fire3': ((-0.05, 0.02, 0.02), (4, -8, 22), False, [('move', 'bolt', (0, -0.075, 0), (0, -62, 0))]),
    },
    'plasma': {
        'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.014, 0.006), (2, 0, 0), True, [('glow', 'plasma_cell', 9.0)]),
        'fire2': ((0, -0.02, 0.012), (4, 0, 0), 'alt', [('glow', 'plasma_cell', 5.0)]),
    },
}

FLASH_SIZE = {'pistol': 0.05, 'shotgun': 0.085, 'rifle': 0.06, 'minigun': 0.07, 'rocket': 0.11,
              'magnum': 0.065, 'double': 0.07, 'smg': 0.05, 'grenade': 0.09, 'sniper': 0.08, 'plasma': 0.07}


def orient(handle, edge):
    """Euler angles (degrees) that turn local +Z along `handle` and local +Y as near `edge` as it can."""
    z = Vector(handle).normalized()
    y = Vector(edge)
    y = (y - y.dot(z) * z).normalized()
    return tuple(math.degrees(a) for a in Matrix((y.cross(z), y, z)).transposed().to_euler('XYZ'))


# The axe swings one-handed: per frame, where the hand is (camera space: +X right, +Y ahead,
# +Z up), where the handle and the edge point, and where the elbow is, so the arm comes in
# from the lower right in every frame.
AXE_SWING = {
    'idle': ((0.22, 0.36, -0.2), (-0.15, 0.62, 0.77), (-1, 0.1, 0.1), (0.34, 0.16, -0.42)),
    'fire1': ((0.22, 0.36, -0.12), (0.28, 0.68, 0.67), (-1, 0, 0.2), (0.36, 0.16, -0.34)),
    'fire2': ((0.16, 0.4, -0.17), (-0.756, 0.588, 0.286), (-0.2, -0.1, -1), (0.32, 0.2, -0.42)),
    'fire3': ((0.06, 0.4, -0.2), (-0.84, 0.54, -0.09), (-0.1, 0.1, -1), (0.26, 0.22, -0.44)),
}
_k = VIEW_SCALE['axe'][0]
FRAMES['axe'] = {f: (tuple(c / _k for c in hand), orient(handle, edge), False, None) for f, (hand, handle, edge, _) in AXE_SWING.items()}

# Frames that need their own hand pose: the axe's arm moves with each swing. frame: place the
# weapon for that frame before fitting the hands; holds replaces HOLDS[name]; set moves parts first.
POSES = {('axe', f): {'frame': f, 'holds': [dict(HOLDS['axe'][0], elbow=elbow, view_elbow=True)]} for f, (_, _, _, elbow) in AXE_SWING.items()}

# The sight pictures (frames aim and aimfire): the weapon is raised so that its rear and front
# sights (rear, sight: points in the weapon's frame; the builders of the second set return
# them) lie on the camera's centre line, the rear sight `eye` metres ahead. elbows: one per
# hold, in camera space; holds: changes to each hold (the shotguns' thumbs move off the top of the
# wrist, out of the line of sight). kick: the aimfire frame's offset and turn (degrees, + is muzzle
# up); special: parts moved in aimfire. The shotguns' rear point is above the receiver: the eye
# looks down the rib at the bead, as a shotgun is aimed.
AIM = {
    'pistol': dict(rear=(0, -0.028, 0.0785), sight=(0, 0.15, 0.078), eye=0.33,
                   elbows=((0.15, 0.12, -0.36), (-0.15, 0.12, -0.36)), kick=((0, -0.012, 0.004), (4, 0, 0)), special=('slide', -0.02)),
    'magnum': dict(eye=0.35, elbows=((0.15, 0.12, -0.36), (-0.15, 0.12, -0.36)), kick=((0, -0.016, 0.006), (6, 0, 0))),
    'shotgun': dict(rear=(0, -0.09, 0.1), sight=(0, 0.64, 0.055), eye=0.22, elbows=((0.22, -0.02, -0.28), (-0.16, 0.16, -0.32)),
                    kick=((0, -0.02, 0.006), (3, 0, 0)), holds=(dict(thumb=(-0.028, -0.1, 0.022), thumb_dir=(0, 1, 0.2)), None)),
    'double': dict(rear=(0, -0.09, 0.1), eye=0.22, elbows=((0.22, -0.02, -0.28), (-0.16, 0.16, -0.32)),
                   kick=((0, -0.022, 0.007), (3.5, 0, 0)), holds=(dict(thumb=(-0.028, -0.1, 0.022), thumb_dir=(0, 1, 0.2)), None)),
    'rifle': dict(rear=(0, -0.03, 0.0965), sight=(0, 0.026, 0.0965), eye=0.2,
                  elbows=((0.22, -0.02, -0.3), (-0.16, 0.16, -0.32)), kick=((0, -0.01, 0.003), (1.5, 0, 0))),
    'smg': dict(eye=0.13, elbows=((0.22, -0.02, -0.3), (-0.16, 0.12, -0.32)), kick=((0, -0.008, 0.002), (1.5, 0, 0))),
    'grenade': dict(eye=0.16, elbows=((0.22, -0.02, -0.3), (-0.16, 0.12, -0.34)), kick=((0, -0.02, 0.006), (3, 0, 0))),
    'plasma': dict(eye=0.2, elbows=((0.22, -0.02, -0.3), (-0.16, 0.16, -0.32)), kick=((0, -0.01, 0.003), (1.5, 0, 0)),
                   special=[('glow', 'plasma_cell', 9.0)]),
    'rocket': dict(rear=(-0.065, 0.168, 0.1455), sight=(-0.065, 0.236, 0.146), eye=0.13,
                   elbows=((0.2, -0.02, -0.32), (-0.1, 0.12, -0.36)), kick=((0, -0.025, 0.006), (2.5, 0, 0))),
    # The minigun has no sights: it is raised and braced, centred, and aimed over its carrying bar
    # along the barrels to the top of the front clamp; the barrels spin as it fires.
    'minigun': dict(rear=(0, -0.06, 0.16), sight=(0, 0.61, 0.046), eye=0.3,
                    elbows=((0.2, -0.14, -0.42), (-0.3, 0.0, -0.38)), kick=((0, -0.008, 0.002), (0.8, 0, 0)), special=('spin', 30)),
}


# --------------------------------------------------------------------- reloads
# Reload frames (reload1, reload2, ...): the weapon moved and turned as it is reloaded, its moving
# parts placed (the magazine out, the slide back, a fresh shell or rocket in the hand) and the
# hands doing the work. Parts only these frames need come from reload_parts. Each frame gives
#   off, rot: the weapon's offset and turn (degrees), as in FRAMES
#   set: the parts moved, shown or hidden (see pose_parts)
#   holds: the hands, as in HOLDS, with their elbows in the camera's space
# Parts that only some frames show (they start hidden):
SOMETIMES = ('shells', 'load_shell', 'new_rocket', 'new_belt', 'speedloader', 'new_shells')


def regroup(root, parts, key, names, loc=(0, 0, 0)):
    """Gather the weapon's pieces called `names` (a name ending in * : every name it starts) under a
    new empty, so they move as one part."""
    grp = empty(key, root, loc)
    bpy.context.view_layer.update()

    def wanted(nm):
        return any(nm.startswith(n[:-1]) if n.endswith('*') else nm.split('.')[0] == n for n in names)

    for ob in list(root.children):
        if ob is not grp and wanted(ob.name):
            mw = ob.matrix_world.copy()
            ob.parent = grp
            ob.matrix_world = mw
    parts[key] = grp
    return grp


def cartridge(parent, loc, r, length, axis='Y', case=None, tip=None, name='round'):
    """A cartridge along `axis`: brass case, and a bullet (or a shotshell's hull) at the + end."""
    d = Vector({'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}[axis])
    c = Vector(loc)
    cyl(parent, r, length * 0.62, tuple(c - d * length * 0.19), m=(case or BRASS)(), seg=14, name=f'{name}_case', axis=axis)
    cyl(parent, r * 0.92, length * 0.38, tuple(c + d * length * 0.31), m=(tip or BRASS)(), r2=r * 0.55, seg=14, name=f'{name}_tip', axis=axis)


def reload_parts(name, root, parts):
    """The parts the reload frames move or show (the other pictures and the pickups keep their shapes)."""
    up = Vector((0, math.sin(R(12)), math.cos(R(12))))
    if name == 'pistol':
        # The magazine: its base plate and a body (inside the grip until it comes out) topped by a round.
        mag = regroup(root, parts, 'mag', ('mag_base',))
        base = Vector((0, -0.022, -0.076))
        box(mag, (0.02, 0.03, 0.1), tuple(base + up * 0.052), (-12, 0, 0), BLUED(), bev=0.002, name='mag_body')
        cyl(mag, 0.0045, 0.018, tuple(base + up * 0.104 + Vector((0, 0.004, 0))), m=BRASS(), seg=12, name='mag_round')
    elif name in ('rifle', 'smg'):
        regroup(root, parts, 'mag', ('magazine', 'mag_base'))
        if name == 'smg':
            regroup(root, parts, 'cocker', ('cocking_handle',))
    elif name == 'shotgun':
        # A shell for the loading port under the receiver.
        sh = empty('load_shell', root, (0, 0.0, -0.016))
        cyl(sh, 0.0108, 0.052, (0, 0.02, 0), m=SHELL(), seg=16, name='load_shell_hull')
        cyl(sh, 0.0113, 0.012, (0, -0.012, 0), m=BRASS(), seg=16, name='load_shell_base')
        parts['load_shell'] = sh
    elif name == 'rocket':
        # The rocket in the tube's mouth (hidden while a fresh one goes in), and the fresh one.
        regroup(root, parts, 'warhead_in', ('warhead',))
        rk = empty('new_rocket', root, (0, 0.6, 0.06))
        cyl(rk, 0.03, 0.26, (0, -0.1, 0), m=mat('rocket_body', (0.12, 0.13, 0.1), 0.3, 0.5), seg=20, bev=0.002, name='rocket_body')
        cyl(rk, 0.034, 0.03, (0, 0.035, 0), m=RED(), r2=0.034, seg=20, bev=0.002, name='rocket_neck')
        cyl(rk, 0.033, 0.07, (0, 0.085, 0), m=RED(), r2=0.002, seg=20, name='rocket_cone')
        cyl(rk, 0.031, 0.012, (0, -0.05, 0), m=STRAP(), seg=20, name='rocket_band')
        for k in range(4):
            box(rk, (0.004, 0.04, 0.03), (0, -0.21, 0), (0, k * 45, 0), mat('rocket_fin', (0.1, 0.1, 0.09), 0.4, 0.5), bev=0.001, name=f'rocket_fin{k}')
        parts['new_rocket'] = rk
    elif name == 'minigun':
        # The belt hanging from the feed, and a fresh end of belt to feed in.
        regroup(root, parts, 'belt', ('belt*',))
        nb = empty('new_belt', root, (0.07, -0.06, -0.07))
        for i in range(4):
            box(nb, (0.05, 0.035, 0.03), (0.0, -i * 0.036, -i * 0.004), (8, 0, -10), BRASS(), bev=0.004, name=f'new_link{i}')
        parts['new_belt'] = nb
    elif name == 'magnum':
        # Six rounds in a speedloader, lined up behind the swung-out cylinder.
        sl = empty('speedloader', parts['cylinder'], (0, -0.04, 0))
        cyl(sl, 0.02, 0.014, (0, -0.02, 0), m=POLY(), seg=24, bev=0.002, name='loader_body')
        cyl(sl, 0.007, 0.016, (0, -0.034, 0), m=POLY(), seg=14, bev=0.002, name='loader_knob')
        for k in range(6):
            a = math.radians(90 + k * 60)
            cartridge(sl, (math.cos(a) * 0.0145, 0.01, math.sin(a) * 0.0145), 0.0055, 0.04, name=f'loader_round{k}')
        parts['speedloader'] = sl
    elif name == 'double':
        ns = empty('new_shells', parts['barrels'], (0, 0.03, 0.035))
        for s in (-1, 1):
            cyl(ns, 0.0102, 0.06, (s * 0.0125, 0.0, 0.0), m=SHELL(), seg=16, name=f'new_shell{s}')
            cyl(ns, 0.0108, 0.012, (s * 0.0125, -0.036, 0.0), m=BRASS(), seg=16, name=f'new_shell_base{s}')
        parts['new_shells'] = ns
    elif name == 'plasma':
        cell = regroup(root, parts, 'cell', ('cell', 'cell_c*'))
        parts['cell'] = cell


def hold(name, side, **changes):
    """The weapon's own hold for one hand, changed; elbows are in the camera's space."""
    base = next(h for h in HOLDS[name] if h['side'] == side)
    return dict(base, view_elbow=True, **changes)


UP12 = (0, math.sin(R(12)), math.cos(R(12)))  # the pistol's magazine axis, up into the grip
RIFLE_MAG = Vector((0, -0.222, 0.975))  # the rifle's magazine axis, up into the gun (it leans forward)

RELOADS = {
    'pistol': [
        # Magazine out: the gun raised and canted, the old magazine dropping from the grip.
        dict(off=(-0.03, 0.06, 0.09), rot=(12, 26, 12), set=[('move', 'mag', (0, -0.208 * 0.09, -0.978 * 0.09), (0, 0, 0))],
             holds=[hold('pistol', 'R', elbow=(0.17, -0.05, -0.4))]),
        # Magazine in: the left hand pushes a fresh one up into the grip.
        dict(off=(-0.03, 0.06, 0.11), rot=(12, 26, 12), set=[('move', 'mag', (0, -0.208 * 0.03, -0.978 * 0.03), (0, 0, 0))],
             holds=[hold('pistol', 'R', elbow=(0.17, -0.05, -0.4)),
                    # palm up under the base plate, the fingers round it
                    dict(side='L', parent='mag', hug=0, at=(0, -0.0245, -0.0877), up=(0, 0.978, -0.208), back=(0, -0.208, -0.978),
                         elbow=(-0.15, 0.0, -0.45), view_elbow=True, thumb='fist', cup=0.4)]),
        # The slide racked: the gun turned on its side, the left hand pulls the slide back over the top.
        dict(off=(-0.03, 0.14, 0.03), rot=(10, -30, 22), set=[('slide', -0.034)],
             holds=[hold('pistol', 'R', elbow=(0.17, -0.05, -0.4)),
                    dict(side='L', parent='slide', hug=0, at=(0, -0.018, 0.057), up=(0, -1, 0.1), back=(-0.6, 0.1, 1), elbow=(-0.26, -0.02, -0.3),
                         view_elbow=True, thumb=(-0.016, -0.024, 0.05), thumb_dir=(0, 1, 0), cup=0.3)]),
    ],
    'shotgun': [
        # A shell to the loading port: the gun rolled to show its underside, the left hand under it.
        dict(off=(-0.04, 0.02, 0.07), rot=(10, 50, 10), set=[('show', 'load_shell'), ('move', 'load_shell', (0, -0.02, -0.022), (0, 0, 0))],
             holds=[hold('shotgun', 'R', elbow=(0.22, -0.05, -0.3)),
                    dict(side='L', parent='load_shell', hug=0, at=(0, -0.04, 0), up=(0, -1, 0), back=(-0.3, 0, -1), elbow=(-0.15, 0.0, -0.45),
                         view_elbow=True, thumb=(0, -0.022, 0.004), thumb_dir=(0, 1, 0), cup=0.35)]),
        # The thumb pushes it home into the magazine tube.
        dict(off=(-0.04, 0.02, 0.07), rot=(10, 50, 10), set=[('show', 'load_shell'), ('move', 'load_shell', (0, 0.03, 0.012), (0, 0, 0))],
             holds=[hold('shotgun', 'R', elbow=(0.22, -0.05, -0.3)),
                    dict(side='L', parent='load_shell', hug=0, at=(0, -0.042, -0.004), up=(0, -1, 0), back=(-0.3, 0, -1), elbow=(-0.15, 0.0, -0.45),
                         view_elbow=True, thumb=(0, -0.022, 0.0), thumb_dir=(0, 1, 0), cup=0.35)]),
        # Pumped: the fore-end racked back.
        dict(off=(-0.01, 0.0, 0.02), rot=(4, 10, 4), set=[('pump', -0.085)],
             holds=[hold('shotgun', 'R', elbow=(0.22, -0.05, -0.3)), hold('shotgun', 'L', elbow=(-0.16, 0.1, -0.34))]),
    ],
    'rifle': [
        # The old magazine pulled out by the left hand, the rifle canted.
        dict(off=(-0.03, 0.06, 0.12), rot=(8, 30, 8), set=[('move', 'mag', tuple(-RIFLE_MAG * 0.055), (-8, 0, 0))],
             holds=[hold('rifle', 'R', elbow=(0.22, -0.02, -0.3)),
                    dict(side='L', parent='mag', hug=0, at=(0, 0.088, -0.1), up=tuple(RIFLE_MAG), back=(-1, 0.25, 0), elbow=(-0.18, 0.05, -0.42),
                         view_elbow=True, thumb=(-0.014, 0.075, -0.07), thumb_dir=tuple(RIFLE_MAG), cup=0.3)]),
        # A fresh one pushed up into the well.
        dict(off=(-0.03, 0.06, 0.12), rot=(8, 30, 8), set=[('move', 'mag', tuple(-RIFLE_MAG * 0.018), (0, 0, 0))],
             holds=[hold('rifle', 'R', elbow=(0.22, -0.02, -0.3)),
                    dict(side='L', parent='mag', hug=0, at=(0, 0.096, -0.12), up=tuple(RIFLE_MAG), back=(-1, 0.25, 0), elbow=(-0.18, 0.05, -0.42),
                         view_elbow=True, thumb=(-0.014, 0.085, -0.09), thumb_dir=tuple(RIFLE_MAG), cup=0.3)]),
        # The charging handle on the left of the receiver pulled back.
        dict(off=(-0.02, 0.0, 0.03), rot=(6, 18, 12), set=[('move', 'charger', (0, -0.055, 0), (0, 0, 0))],
             holds=[hold('rifle', 'R', elbow=(0.22, -0.02, -0.3)),
                    dict(side='L', parent='charger', hug=0, at=(-0.05, 0.0, 0.0), up=(1, 0, 0), back=(-0.2, -0.4, 1), elbow=(-0.2, -0.05, -0.42),
                         view_elbow=True, thumb='fist', cup=0.35)]),
    ],
    'minigun': [
        # The belt run out: the left hand on the carry handle tips the gun to show the feed, a fresh belt going in.
        dict(off=(-0.02, 0.0, 0.07), rot=(10, 16, 2), set=[('hide', 'belt'), ('show', 'new_belt'), ('move', 'new_belt', (0.02, 0.0, 0.0), (0, 0, 0))],
             holds=[hold('minigun', 'R', elbow=(0.24, -0.1, -0.4)),
                    dict(side='L', hug=0, at=(0, 0.03, 0.085), up=(0, -1, 0), back=(-0.2, 0, 1), elbow=(-0.2, 0.1, -0.3),
                         view_elbow=True, thumb='fist', cup=0.35)]),
        # Fed: the belt in, the left hand on the carry handle steadies the gun.
        dict(off=(-0.02, 0.0, 0.03), rot=(4, 6, -2), set=None,
             holds=[hold('minigun', 'R', elbow=(0.24, -0.1, -0.4)),
                    dict(side='L', hug=0, at=(0, 0.03, 0.085), up=(0, -1, 0), back=(-0.2, 0, 1), elbow=(-0.2, 0.1, -0.3),
                         view_elbow=True, thumb='fist', cup=0.35)]),
    ],
    'rocket': [
        # Off the shoulder and swung round to the left, muzzle up: a fresh rocket lined up with the tube's mouth.
        dict(off=(0.08, 0.08, -0.12), rot=(25, 0, 55), set=[('hide', 'warhead_in'), ('show', 'new_rocket'), ('move', 'new_rocket', (0, 0.26, 0), (0, 0, 0))],
             holds=[hold('rocket', 'R', elbow=(0.24, -0.08, -0.45)),
                    dict(side='L', parent='new_rocket', hug=0, at=(0, -0.12, 0), up=(0, 1, 0), back=(-1, 0, 0.3), elbow=(-0.35, 0.35, -0.4),
                         view_elbow=True, thumb='fist', cup=0.2)]),
        # Pushed in: the warhead still in the hand.
        dict(off=(0.08, 0.08, -0.12), rot=(25, 0, 55), set=[('hide', 'warhead_in'), ('show', 'new_rocket'), ('move', 'new_rocket', (0, 0.1, 0), (0, 0, 0))],
             holds=[hold('rocket', 'R', elbow=(0.24, -0.08, -0.45)),
                    dict(side='L', parent='new_rocket', hug=0, at=(0, -0.01, 0), up=(0, 1, 0), back=(-1, 0, 0.3), elbow=(-0.35, 0.35, -0.4),
                         view_elbow=True, thumb='fist', cup=0.2)]),
        # Back up onto the shoulder.
        dict(off=(0, -0.04, -0.05), rot=(14, 0, 12), set=None,
             holds=[hold('rocket', 'R', elbow=(0.24, -0.08, -0.45)), hold('rocket', 'L', elbow=(-0.14, 0.0, -0.4))]),
    ],
    'magnum': [
        # The cylinder swung out to the left, the muzzle up, the left hand's fingers round it.
        dict(off=(-0.03, 0.04, 0.08), rot=(45, 0, 10), set=[('pivot', 'cylinder', (-0.013, 0.035, 0.012), (0, -90, 0))],
             holds=[hold('magnum', 'R', elbow=(0.17, -0.05, -0.4)),
                    dict(side='L', parent='cylinder', hug=0, at=(-0.03, 0.0, 0.0), up=(0, 1, 0), back=(-1, 0, -0.3), elbow=(-0.18, 0.0, -0.42),
                         view_elbow=True, thumb='fist', cup=0.35)]),
        # Six fresh rounds in a speedloader, lined up with the chambers.
        dict(off=(-0.03, 0.04, 0.08), rot=(45, 0, 10), set=[('pivot', 'cylinder', (-0.013, 0.035, 0.012), (0, -90, 0)), ('show', 'speedloader'),
                                                            ('move', 'speedloader', (0, 0.015, 0), (0, 0, 0))],
             holds=[hold('magnum', 'R', elbow=(0.17, -0.05, -0.4)),
                    dict(side='L', parent='speedloader', hug=0, at=(0, -0.03, 0.0), up=(1, 0, 0), back=(0, -1, 0.2), elbow=(-0.18, -0.05, -0.38),
                         view_elbow=True, thumb='fist', cup=0.4)]),
        # Closed again, the left hand back under the grip.
        dict(off=(-0.015, 0.02, 0.03), rot=(18, 0, 6), set=None,
             holds=[hold('magnum', 'R', elbow=(0.17, -0.05, -0.4)), hold('magnum', 'L', elbow=(-0.15, 0.1, -0.38))]),
    ],
    'double': [
        # Broken open, the spent shells gone, the left hand holding the barrels down.
        dict(off=(-0.02, 0.0, 0.04), rot=(28, 0, 12), set=[('pivot', 'barrels', 'hinge', (-38, 0, 0))],
             holds=[hold('double', 'R', elbow=(0.22, -0.05, -0.3)), hold('double', 'L', elbow=(-0.16, 0.12, -0.3))]),
        # Two fresh shells pushed into the chambers.
        dict(off=(-0.02, 0.1, 0.0), rot=(28, 0, 12), set=[('pivot', 'barrels', 'hinge', (-38, 0, 0)), ('show', 'new_shells')],
             holds=[hold('double', 'R', elbow=(0.22, -0.05, -0.3)),
                    # a loose fist round the two shells' bases, the shells' noses out of it into the chambers
                    dict(side='L', parent='new_shells', hug=30, at=(0, -0.03, 0.0), up=(0, 1, 0), back=(-0.4, 0, 1), elbow=(-0.45, 0.2, -0.1),
                         view_elbow=True, thumb='fist', cup=0.4)]),
        # Loaded: the left hand back on the fore-end, about to snap it shut.
        dict(off=(-0.02, 0.0, 0.03), rot=(20, 0, 10), set=[('pivot', 'barrels', 'hinge', (-20, 0, 0)), ('show', 'shells')],
             holds=[hold('double', 'R', elbow=(0.22, -0.05, -0.3)), hold('double', 'L', elbow=(-0.16, 0.12, -0.3))]),
    ],
    'smg': [
        dict(off=(-0.03, 0.06, 0.11), rot=(8, 30, 8), set=[('move', 'mag', (0, 0.005, -0.06), (-6, 0, 0))],
             holds=[hold('smg', 'R', elbow=(0.22, -0.02, -0.3)),
                    dict(side='L', parent='mag', hug=0, at=(0, 0.082, -0.11), up=(0, -0.085, 0.996), back=(-1, 0.25, 0), elbow=(-0.18, 0.05, -0.42),
                         view_elbow=True, thumb=(-0.013, 0.075, -0.08), thumb_dir=(0, -0.085, 0.996), cup=0.3)]),
        dict(off=(-0.03, 0.06, 0.11), rot=(8, 30, 8), set=[('move', 'mag', (0, 0.0017, -0.02), (0, 0, 0))],
             holds=[hold('smg', 'R', elbow=(0.22, -0.02, -0.3)),
                    dict(side='L', parent='mag', hug=0, at=(0, 0.084, -0.125), up=(0, -0.085, 0.996), back=(-1, 0.25, 0), elbow=(-0.18, 0.05, -0.42),
                         view_elbow=True, thumb=(-0.013, 0.078, -0.095), thumb_dir=(0, -0.085, 0.996), cup=0.3)]),
        dict(off=(-0.02, 0.0, 0.03), rot=(6, 18, 12), set=[('move', 'cocker', (0, -0.05, 0), (0, 0, 0))],
             holds=[hold('smg', 'R', elbow=(0.22, -0.02, -0.3)),
                    dict(side='L', parent='cocker', hug=0, at=(-0.05, 0.11, 0.05), up=(1, 0, 0), back=(-0.2, -0.4, 1), elbow=(-0.2, 0.0, -0.42),
                         view_elbow=True, thumb='fist', cup=0.35)]),
    ],
    'sniper': [
        # Bolt up and back: the right hand leaves the grip for the bolt's knob.
        dict(off=(-0.03, 0.08, 0.02), rot=(4, -12, 16), set=[('move', 'bolt', (0, -0.075, 0), (0, -62, 0))],
             holds=[dict(side='R', parent='bolt', hug=0, at=(0.05, -0.053, -0.03), up=(0, 1, 0), back=(1, -0.3, 0.5), elbow=(0.16, 0.15, -0.5),
                         view_elbow=True, thumb='fist', cup=0.4),
                    hold('sniper', 'L', elbow=(-0.16, 0.12, -0.3))]),
        # Bolt forward, about to be turned down.
        dict(off=(-0.03, 0.08, 0.02), rot=(4, -12, 16), set=[('move', 'bolt', (0, 0, 0), (0, -62, 0))],
             holds=[dict(side='R', parent='bolt', hug=0, at=(0.05, -0.053, -0.03), up=(0, 1, 0), back=(1, -0.3, 0.5), elbow=(0.16, 0.15, -0.5),
                         view_elbow=True, thumb='fist', cup=0.4),
                    hold('sniper', 'L', elbow=(-0.16, 0.12, -0.3))]),
    ],
    'grenade': [
        # The left hand turns the drum round to the next loaded chamber.
        dict(off=(-0.03, 0.0, 0.05), rot=(10, 30, 8), set=[('turn', 'drum', (0, 25, 0))],
             holds=[hold('grenade', 'R', elbow=(0.22, -0.02, -0.3)),
                    dict(side='L', parent='drum', hug=0, at=(-0.03, 0.0, -0.03), up=(0, 1, 0), back=(-0.7, 0, -0.7), elbow=(-0.16, 0.05, -0.42),
                         view_elbow=True, thumb='fist', cup=0.2)]),
        dict(off=(-0.03, 0.0, 0.05), rot=(10, 30, 8), set=[('turn', 'drum', (0, 45, 0))],
             holds=[hold('grenade', 'R', elbow=(0.22, -0.02, -0.3)),
                    dict(side='L', parent='drum', hug=0, at=(-0.018, 0.0, -0.0385), up=(0, 1, 0), back=(-0.42, 0, -0.9), elbow=(-0.16, 0.05, -0.45),
                         view_elbow=True, thumb='fist', cup=0.2)]),
        dict(off=(-0.015, 0.0, 0.02), rot=(5, 12, 4), set=None,
             holds=[hold('grenade', 'R', elbow=(0.22, -0.02, -0.3)), hold('grenade', 'L', elbow=(-0.14, 0.12, -0.36))]),
    ],
    'plasma': [
        # The spent cell lifted out of its cradle by the left hand.
        dict(off=(-0.02, 0.16, -0.03), rot=(8, -35, 20), set=[('move', 'cell', (0.03, 0.0, 0.05), (0, 0, 0)), ('glow', 'plasma_cell', 0.6)],
             holds=[hold('plasma', 'R', elbow=(0.22, -0.02, -0.3)),
                    dict(side='L', parent='cell', hug=0, at=(0.022, 0.035, 0.066), up=(0, 1, 0), back=(-0.2, 0, 1), elbow=(-0.45, 0.25, -0.12),
                         view_elbow=True, thumb='fist', cup=0.3)]),
        # A charged one pressed in.
        dict(off=(-0.02, 0.16, -0.03), rot=(8, -35, 20), set=[('move', 'cell', (0.008, 0.0, 0.014), (0, 0, 0))],
             holds=[hold('plasma', 'R', elbow=(0.22, -0.02, -0.3)),
                    dict(side='L', parent='cell', hug=0, at=(0.022, 0.035, 0.066), up=(0, 1, 0), back=(-0.2, 0, 1), elbow=(-0.45, 0.25, -0.12),
                         view_elbow=True, thumb='fist', cup=0.3)]),
    ],
}


def add_reloads():
    """RELOADS into FRAMES (the pictures) and POSES (their hands)."""
    for name, frames in RELOADS.items():
        for k, fr in enumerate(frames, 1):
            f = f'reload{k}'
            FRAMES[name][f] = (fr['off'], fr['rot'], False, fr.get('set'))
            POSES[(name, f)] = {'frame': f, 'set': fr.get('set'), 'holds': fr['holds'], 'reload': True}


add_reloads()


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


# The body-part map rendered with each first-person picture (<name>_id.png): every surface
# flat in one colour, the weapon's ID_WEAPON and each part of the player's body its code's
# (HAND_CODES), one sample at each pixel's centre so no colours blend.
ID_COLOURS = {255: (0, 1, 1), 254: (1, 0, 0), 253: (0, 1, 0), 252: (0, 0, 1), 251: (1, 1, 0), 250: (1, 0, 1)}


def id_material(code):
    name = f'id_{code}'
    if name not in MATS:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        for n in list(nt.nodes):
            nt.nodes.remove(n)
        em = nt.nodes.new('ShaderNodeEmission')
        _input(em, 'Color').default_value = (*ID_COLOURS[code], 1)
        _input(em, 'Strength').default_value = 1.0
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(em.outputs[0], _input(out, 'Surface'))
        MATS[name] = m
    return MATS[name]


def render_with_ids(path):
    """Render the picture, then its body-part map next to it (path ending _id.png)."""
    render(path)
    swapped = []
    for ob in scene.objects:
        if ob.type != 'MESH' or ob.hide_render:
            continue
        if not ob.material_slots:
            ob.data.materials.append(None)
        for slot in ob.material_slots:
            m = slot.material
            swapped.append((slot, m))
            slot.material = id_material(HAND_CODES.get(m.name if m else '', 255))
    c, r = scene.cycles, scene.render
    keep = (c.samples, c.use_denoising, c.max_bounces, c.filter_width, r.dither_intensity, c.use_adaptive_sampling)
    c.samples, c.use_denoising, c.max_bounces, c.filter_width, r.dither_intensity, c.use_adaptive_sampling = 1, False, 0, 0.01, 0.0, False
    render(path[:-4] + '_id.png')
    c.samples, c.use_denoising, c.max_bounces, c.filter_width, r.dither_intensity, c.use_adaptive_sampling = keep
    for slot, m in swapped:
        slot.material = m


def setup_view(name, pose=None):
    """The first-person scene for one weapon: lights, camera, the weapon, its hands, its flash.
    pose: None for the ordinary frames, 'aim' for the sight pictures, or a POSES entry."""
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
    parts = build_knife(root, upright=True) if name == 'knife' else (BUILDERS[name] if name in BUILDERS else FA[name]['build'])(root)
    view_parts(name, root, parts)
    aim = pose == 'aim'
    if aim:
        aim_parts(name, root, parts)
        aim_at(name, holder, parts)
    # Where each moving part rests, so every frame starts from there; parts shown only in some frames start hidden.
    if isinstance(pose, dict) and pose.get('reload'):
        reload_parts(name, root, parts)
    parts['_rest'] = {k: (v.location.copy(), v.rotation_euler.copy()) for k, v in parts.items() if isinstance(v, bpy.types.Object)}
    parts['_hidden'] = []
    for k in SOMETIMES:
        if k in parts:
            show_part(parts[k], False)
    holds = None
    if aim:
        a = AIM[name]
        changes = a.get('holds') or [None] * len(a['elbows'])
        holds = [dict(h, **(c or {}), elbow=e, view_elbow=True) for h, e, c in zip(HOLDS[name], a['elbows'], changes)]
    elif pose:
        if pose.get('frame'):
            off, drot = FRAMES[name][pose['frame']][:2]
            root.location = off
            root.rotation_euler = Euler([R(a) for a in drot], 'XYZ')
        pose_parts(parts, pose.get('set'))
        holds = pose.get('holds')
    add_hands(name, root, parts, holds)
    flash = None
    if name in FLASH_SIZE:
        flash = make_flash(name, root, parts, aim)
    return cam, root, parts, flash


def make_flash(name, root, parts, aim):
    """The muzzle flash (a burst seen from behind for the sight pictures), at each muzzle:
    {'main': [...], 'alt': [...]}. The existing weapons keep their one plain flash."""
    size = FLASH_SIZE[name]
    if name in ('pistol', 'shotgun', 'rifle', 'minigun', 'rocket') and not aim:
        return {'main': [flash_star(root, parts['muzzle'], size)], 'alt': []}
    m, core = (PLASMA_FLASH(), PLASMA_CORE()) if name == 'plasma' else (None, None)
    out = {'main': [], 'alt': []}
    for k, muzzle in enumerate(parts.get('muzzles', [parts['muzzle']])):
        if name == 'grenade' or name in FA_PUFF:
            out['main'].append(smoke_puff(root, muzzle, size, name=f'flash{k}'))
            continue
        if aim:
            out['main'].append(flash_burst(root, muzzle, size, name=f'flash{k}', m=m, core=core))
            out['alt'].append(flash_burst(root, muzzle, size * 0.7, name=f'flash_alt{k}', m=m, core=core, spin=0.5))
        else:
            out['main'].append(flash_star(root, muzzle, size, name=f'flash{k}', m=m, core=core))
            out['alt'].append(flash_star(root, muzzle, size * 0.72, (0, 25, 0), name=f'flash_alt{k}', m=m, core=core))
    return out


def aim_at(name, holder, parts):
    """Turn and move the weapon so its rear sight and front sight lie on the camera's centre line,
    the rear sight AIM[name]['eye'] metres ahead. Records the front sight's place for weapons.json."""
    a = AIM[name]
    S = Vector(VIEW_SCALE.get(name, (1, 1, 1)))
    rear = Vector(a.get('rear') or parts['rear'])
    sight = Vector(a.get('sight') or parts['sight'])
    r, f = rear * S, sight * S
    v = f - r
    assert abs(v.x) < 1e-9, 'the sights must share x'
    holder.rotation_euler = Euler((-math.atan2(v.z, v.y), 0, 0), 'XYZ')
    holder.location = Vector((0, a['eye'], 0)) - holder.rotation_euler.to_matrix() @ r
    bpy.context.view_layer.update()
    parts['_aim_point'] = holder.matrix_world @ sight


def show_part(ob, on):
    for o in [ob, *ob.children_recursive]:
        o.hide_render = not on


GLOW_BASE = {}


def pose_parts(parts, special):
    """Move parts for one frame: ('slide'|'pump', y), ('spin', deg) for the minigun's barrels,
    ('move', part, offset, rot), ('turn', part, rot), ('pivot', part, pivot, rot) to swing a part
    round a pin (a point, or the name of one the builder returned), ('show', part), ('hide', part)
    and ('glow', material, strength)."""
    if not special:
        return
    for sp in ([special] if isinstance(special[0], str) else special):
        kind = sp[0]
        if kind in ('slide', 'pump'):
            parts[kind].location = (0, sp[1], 0)
        elif kind == 'spin':
            parts['barrels'].rotation_euler = Euler((0, R(sp[1]), 0), 'XYZ')
        elif kind in ('move', 'turn'):
            ob = parts[sp[1]]
            loc0, _ = parts['_rest'][sp[1]]
            if kind == 'move':
                ob.location = loc0 + Vector(sp[2])
            ob.rotation_euler = Euler([R(a) for a in sp[-1]], 'XYZ')
        elif kind == 'pivot':
            ob = parts[sp[1]]
            p = Vector(parts[sp[2]] if isinstance(sp[2], str) else sp[2])
            rot = Euler([R(a) for a in sp[3]], 'XYZ')
            ob.rotation_euler = rot
            ob.location = p + rot.to_matrix() @ (parts['_rest'][sp[1]][0] - p)
        elif kind == 'show':
            show_part(parts[sp[1]], True)
        elif kind == 'hide':
            show_part(parts[sp[1]], False)
            parts.setdefault('_hidden', []).append(sp[1])
        elif kind == 'glow':
            node = next(n for n in MATS[sp[1]].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            inp = _input(node, 'Emission Strength')
            GLOW_BASE.setdefault(sp[1], inp.default_value)
            inp.default_value = sp[2]


def reset_parts(parts):
    for k, (loc, rot) in parts['_rest'].items():
        parts[k].location = loc
        parts[k].rotation_euler = rot
    for k in parts.get('_hidden', ()):
        show_part(parts[k], True)
    parts['_hidden'] = []
    for k in SOMETIMES:
        if k in parts:
            show_part(parts[k], False)
    for name, strength in GLOW_BASE.items():
        node = next(n for n in MATS[name].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        _input(node, 'Emission Strength').default_value = strength


def view_frames(name, which=('hip', 'aim')):
    """(frame, (offset, rotation, flash, special), pose) for each picture to render, in order."""
    jobs = []
    for frame, spec in FRAMES[name].items():
        if 'hip' in which or ('reload' in which and frame.startswith('reload')):
            jobs.append((frame, spec, POSES.get((name, frame))))
    if 'aim' in which and name in AIM:
        a = AIM[name]
        jobs.append(('aim', ((0, 0, 0), (0, 0, 0), False, None), 'aim'))
        jobs.append(('aimfire', (a['kick'][0], a['kick'][1], True, a.get('special')), 'aim'))
    return jobs


def render_view(name, meta, which=('hip', 'aim')):
    info = meta.setdefault(name, {})
    current = cam = root = parts = flash = None
    for frame, (off, drot, show_flash, special), pose in view_frames(name, which):
        if cam is None or pose != current:
            cam, root, parts, flash = setup_view(name, pose)
            current = pose
        root.location = off
        root.rotation_euler = Euler([R(a) for a in drot], 'XYZ')
        reset_parts(parts)
        pose_parts(parts, special)
        if flash is not None:
            for key in ('main', 'alt'):
                for f in flash[key]:
                    show_part(f, show_flash is True if key == 'main' else show_flash == 'alt')
        bpy.context.view_layer.update()
        muzzle_world = root.matrix_world @ Vector(parts['muzzle'])
        info[frame] = {'muzzle': project(cam, muzzle_world)}
        if pose == 'aim':
            # Where the sights line up, at rest: the engine puts this point on the screen's centre
            # (in aimfire too, so the kick shows).
            info[frame]['aim'] = project(cam, parts['_aim_point'])
        render_with_ids(os.path.join(OUT, f'view_{name}_{frame}.png'))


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
    'pickup_axe': ('axe', (0, 0, 0), (0, 90, 30), 1.0),
    'pickup_magnum': ('magnum', (0, 0, 0.015), (0, 90, 30), 0.9),
    'pickup_double': ('double_open', (0, 0, 0.02), (0, 90, 30), 1.0),
    'pickup_smg': ('smg', (0, 0, 0.02), (0, 90, 30), 1.0),
    'pickup_grenade': ('grenade', (0, 0, 0.03), (0, 90, 30), 1.0),
    'pickup_sniper': ('sniper', (0, 0, 0.03), (0, 90, 30), 1.0),
    'pickup_plasma': ('plasma', (0, 0, 0.03), (0, 90, 30), 1.0),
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
    'double_open': lambda root: pose_parts(build_double(root), [('pivot', 'barrels', 'hinge', (-34, 0, 0))]),
}


def lights_pickup(tilt=0):
    """Key, fill and rim. tilt (degrees) swings them up over the item with a camera that looks
    down more steeply, so they stay where they are seen from the camera."""
    turn = Matrix.Rotation(R(-tilt), 3, 'X')

    def area(name, loc, power, size):
        l = bpy.data.lights.new(name, 'AREA')
        l.energy = power
        l.size = size
        ob = bpy.data.objects.new(name, l)
        COLL.objects.link(ob)
        loc = turn @ Vector(loc)
        ob.location = loc
        direction = -Vector(loc)
        ob.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    area('key', (-1.2, -1.6, 2.0), 75, 1.5)
    area('fill', (1.6, -0.8, 0.8), 14, 2.0)
    area('rim', (0.5, 1.8, 1.4), 45, 1.0)


# Camera elevation (degrees) for pickups that read badly from the usual 14.
# Camera elevation of pickups that need more than the usual 14 degrees: the axe lies flat, so
# its head shows only from higher up.
PICKUP_ELEV = {'pickup_axe': 40}


def render_pickup(pid, meta):
    kind, loc, rot, _ = PICKUPS[pid]
    build = PICKUP_BUILDERS[kind] if kind in PICKUP_BUILDERS else BUILDERS[kind]
    shoot_pickup(pid, meta, build, loc, rot, PICKUP_ELEV.get(pid, 14))


def shoot_pickup(pid, meta, build, loc, rot, elevation=14):
    """Builds one pickup-sized item and renders it framed tight, seen from the front and above."""
    clear_scene()
    lights_pickup(elevation - 14)
    root = empty('item', None, loc, rot)
    build(root)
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
    elev = R(elevation)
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


def render_wall_item(wid, meta, build=None):
    clear_scene()
    lights_pickup()
    root = empty('item', None, (0, 0, 0), (0, 0, 0))
    (build or WALL_ITEMS[wid])(root)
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


def render_decor(did, meta, spec=None):
    clear_scene()
    # Small props can be drawn on a picture fewer map units across (units), so they get more pixels.
    build, turn, elev, *size = spec or DECOR[did]
    units = size[0] if size else DECOR_UNITS
    margin = DECOR_MARGIN * units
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
    room = units - 2 * margin
    w, h = max(us) - min(us), max(vs) - min(vs)
    if w > room or h > room:
        print(f'WARNING {did}: {w:.3f} x {h:.3f} units does not fit in {room:.3f}')
    top = max(p.z for p in pts)
    lights_decor(top)
    cam = bpy.data.cameras.new('decor')
    cam.type = 'ORTHO'
    cam.ortho_scale = units
    ob = bpy.data.objects.new('decor', cam)
    COLL.objects.link(ob)
    # Centred across; the lowest point of the object one sprite pixel above the bottom edge.
    a = (min(us) + max(us)) / 2
    b = min(vs) - margin + units / 2
    ob.location = right * a + up * b - fwd * 6.0
    ob.rotation_euler = Euler((R(90) - e, 0, 0), 'XYZ')
    scene.camera = ob
    scene.render.resolution_x = DECOR_PX
    scene.render.resolution_y = DECOR_PX
    render(os.path.join(OUT, f'{did}.png'))
    meta[did] = {'units': units, 'elevation': elev, 'width': round(w, 4), 'height': round(h, 4), 'top': round(top, 4)}


# --------------------------------------------------------------------- story items
# Documents (notes, files, tapes, data pads) and artifacts (relics to collect) for the
# stories, drawn at the pickups' scale. Things that lie flat on the floor are seen from
# higher up than the other pickups (the camera elevation is set per item) so they read
# at 64 pixels. All writing, stamps and glyphs are made-up marks: nothing can be read.
# Then the terminals: a standing computer console (a decoration) and a wall screen
# (drawn like the switches).


def slab(parent, pts, thick, loc=(0, 0, 0), rot=(0, 0, 0), m=None, bev=0.0, name='slab'):
    """A flat outline [(x, y), ...] (counter-clockwise seen from above) raised thick up local Z."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, y, 0.0)) for x, y in pts]
    face = bm.faces.new(vs)
    res = bmesh.ops.extrude_face_region(bm, geom=[face])
    moved = [e for e in res['geom'] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=moved, vec=(0, 0, thick))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return bevel(link(name, me, m, parent, loc, rot), bev)


def rod(parent, a, b, r, m=None, r2=None, seg=12, name='rod'):
    """A cylinder (a cone with r2) from point a to point b, in the parent's space."""
    a, b = Vector(a), Vector(b)
    d = b - a
    ob = cyl(parent, r, d.length, (a + b) / 2, m=m, r2=r2, seg=seg, axis='Z', name=name)
    ob.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    return ob


def writing(parent, x0, top, width, rows, pitch, stroke, m, seed, depth=0.0, upright=False, words=(0.012, 0.034), gap=(0.005, 0.009), last=0.5, name='ink'):
    """
    Rows of made-up word marks, left-aligned at x0, the first row at `top`, each row ragged
    and the last one shorter. Flat (a page lying down): rows go down local Y, the marks sit
    on top of z = depth. Upright (a screen facing -Y): rows go down local Z, the marks stand
    in front of y = depth.
    """
    import random
    rnd = random.Random(seed)
    for i in range(rows):
        v = top - i * pitch
        ln = width * (last if i == rows - 1 else rnd.uniform(0.68, 1.0))
        x, k = x0, 0
        while x < x0 + ln - 0.006:
            w = min(rnd.uniform(*words), x0 + ln - x)
            if upright:
                box(parent, (w, 0.0012, stroke), (x + w / 2, depth - 0.0006, v), m=m, bev=0, name=f'{name}{i}_{k}')
            else:
                box(parent, (w, stroke, 0.0012), (x + w / 2, v, depth + 0.0006), m=m, bev=0, name=f'{name}{i}_{k}')
            x += w + rnd.uniform(*gap)
            k += 1


def ink_blue():
    return mat('ink_blue', (0.02, 0.04, 0.17), 0.0, 0.6, spec=0.2)


def paper_white():
    return mat('paper_white', (0.78, 0.78, 0.74), 0.0, 0.7, spec=0.25)


def build_doc_paper(root):
    """Two handwritten sheets: one flat, one on top that was folded in three and opened again."""
    old = mat('paper_old', (0.62, 0.56, 0.4), 0.0, 0.8, spec=0.2)
    aged = mat('paper_aged', (0.76, 0.71, 0.55), 0.0, 0.8, spec=0.2)
    ink = ink_blue()
    W, D, T = 0.15, 0.2, 0.002
    under = empty('under', root, (0.04, 0.035, 0), (0, 0, 27))
    box(under, (W, D, T), (0, 0, T / 2), m=old, bev=0, name='under_sheet')
    writing(under, -W / 2 + 0.015, D / 2 - 0.022, W - 0.035, 9, 0.019, 0.0045, ink, 3, depth=T, name='under_ink')
    top = empty('top', root, (-0.02, -0.012, 0.004), (0, 0, -8))
    ph = D / 3
    for k, (hinge, tilt) in enumerate(((0.0, 0), (ph / 2, 12), (-ph / 2, -8))):
        p = empty(f'panel{k}', top, (0, hinge, 0), (tilt, 0, 0))
        yc = 0.0 if k == 0 else (ph / 2 if hinge > 0 else -ph / 2)
        box(p, (W, ph, T), (0, yc, T / 2), m=aged, bev=0, name=f'panel{k}')
        writing(p, -W / 2 + 0.015, yc + ph / 2 - 0.014, W - 0.035, 3, 0.019, 0.0045, ink, 10 + k, depth=T, last=0.45 if k == 2 else 0.9, name=f'ink{k}')


def build_doc_notebook(root):
    """A closed leather journal: page edges, a strap round it with a brass clasp, a ribbon marker."""
    leather = mat('journal_leather', (0.19, 0.07, 0.025), 0.0, 0.55, spec=0.3)
    strap = mat('journal_strap', (0.075, 0.028, 0.012), 0.0, 0.55, spec=0.35)
    pages = mat('journal_pages', (0.74, 0.67, 0.5), 0.0, 0.85, spec=0.2)
    ribbon = mat('journal_ribbon', (0.55, 0.04, 0.04), 0.0, 0.5)
    W, D, T, c = 0.14, 0.19, 0.036, 0.0055
    box(root, (W - 0.008, D - 0.012, T - 2 * c + 0.002), (0.003, 0, T / 2), m=pages, bev=0.001, name='pages')
    for z, nm in ((c / 2, 'back'), (T - c / 2, 'front')):
        box(root, (W, D, c), (0, 0, z), m=leather, bev=0.003, name=f'{nm}_cover')
    cyl(root, T / 2, D, (-W / 2 + 0.003, 0, T / 2), m=leather, seg=16, name='spine', axis='Y')
    # A tooled frame on the cover.
    for sy in (-1, 1):
        box(root, (W - 0.034, 0.005, 0.0012), (0.006, sy * (D / 2 - 0.018), T + 0.0006), m=strap, bev=0, name=f'tool_h{sy}')
    for sx in (-1, 1):
        box(root, (0.005, D - 0.036, 0.0012), (0.006 + sx * (W / 2 - 0.022), 0, T + 0.0006), m=strap, bev=0, name=f'tool_v{sx}')
    # The strap: across the cover, round the fore-edge, held by a clasp.
    ys, sw = -0.012, 0.026
    box(root, (W + 0.006, sw, 0.004), (0.003, ys, T + 0.002), m=strap, bev=0.001, name='strap_cover')
    box(root, (0.005, sw, T + 0.008), (W / 2 + 0.0055, ys, T / 2), m=strap, bev=0.001, name='strap_edge')
    clasp = mat('journal_clasp', (0.72, 0.5, 0.15), 0.5, 0.4)
    box(root, (0.03, 0.04, 0.007), (W / 2 - 0.03, ys, T + 0.0055), m=clasp, bev=0.002, name='clasp')
    box(root, (0.012, 0.016, 0.002), (W / 2 - 0.03, ys, T + 0.0095), m=strap, bev=0, name='clasp_hole')
    rib = empty('ribbon', root, (0.03, -D / 2 + 0.004, 0.0008), (0, 0, 14))
    box(rib, (0.009, 0.05, 0.0015), (0, -0.022, 0), m=ribbon, bev=0, name='ribbon')


def build_doc_folder(root):
    """A manila folder, the cover lifted a little by the papers sticking out of it."""
    manila = mat('manila', (0.6, 0.43, 0.18), 0.0, 0.7, spec=0.25)
    manila_back = mat('manila_back', (0.46, 0.32, 0.12), 0.0, 0.75, spec=0.2)
    white = paper_white()
    ink = mat('ink_print', (0.12, 0.12, 0.13), 0.0, 0.7)
    W, D, T = 0.21, 0.16, 0.002
    box(root, (W, D, T), (0, 0, T / 2), m=manila_back, bev=0, name='back')
    for k, (dx, dy, rz) in enumerate(((0.05, 0.006, 5), (0.016, -0.03, -6), (0.034, 0.016, 11))):
        s = empty(f'paper{k}', root, (dx, dy, 0.0025 + k * 0.0024), (0, 0, rz))
        box(s, (W - 0.03, D - 0.02, 0.0015), (0, 0, 0.00075), m=white, bev=0, name=f'paper{k}')
        writing(s, -0.02, (D - 0.02) / 2 - 0.016, W / 2 - 0.01, 7, 0.016, 0.004, ink, 40 + k, depth=0.0015, words=(0.01, 0.026), name=f'print{k}')
    cover = empty('cover', root, (-W / 2, 0, 0.0105), (0, -3, 0))
    box(cover, (W, D, T), (W / 2, 0, T / 2), m=manila, bev=0, name='cover')
    box(cover, (0.07, 0.022, T), (W * 0.66, D / 2 + 0.01, T / 2), m=manila, bev=0, name='tab')
    box(cover, (0.05, 0.011, 0.0012), (W * 0.66, D / 2 + 0.01, T + 0.0006), m=white, bev=0, name='tab_label')
    box(cover, (0.09, 0.04, 0.0012), (W * 0.42, D / 2 - 0.045, T + 0.0006), m=white, bev=0, name='label')
    writing(cover, W * 0.42 - 0.037, D / 2 - 0.035, 0.07, 2, 0.017, 0.0045, ink_blue(), 7, depth=T + 0.0012, name='label_ink')


def build_doc_classified(root):
    """A thick dark file: a red stamp band across it, a stamped box, a label and a tie-string closure."""
    dark = mat('file_dark', (0.045, 0.05, 0.06), 0.0, 0.6, spec=0.3)
    dark_edge = mat('file_dark_edge', (0.03, 0.035, 0.04), 0.1, 0.6)
    pages = mat('file_pages', (0.6, 0.59, 0.55), 0.0, 0.8, spec=0.2)
    red = mat('stamp_red', (0.66, 0.04, 0.03), 0.0, 0.5)
    pale = mat('stamp_pale', (0.85, 0.79, 0.7), 0.0, 0.6)
    W, D = 0.21, 0.16
    box(root, (W - 0.006, D - 0.006, 0.012), (0.002, 0, 0.007), m=pages, bev=0.001, name='pages')
    box(root, (W, D, 0.003), (0, 0, 0.0015), m=dark_edge, bev=0.001, name='back')
    z = 0.0145
    box(root, (W, D, 0.003), (0, 0, z - 0.0015), m=dark, bev=0.001, name='cover')
    band = empty('band', root, (0, 0.012, z), (0, 0, -5))
    box(band, (W - 0.01, 0.038, 0.0015), (0, 0, 0.00075), m=red, bev=0, name='band')
    for i in range(8):
        box(band, (0.012, 0.018, 0.001), (-0.0665 + i * 0.019, 0, 0.002), m=pale, bev=0, name=f'mark{i}')
    stamp = empty('stamp', root, (0.048, -0.048, z), (0, 0, 9))
    for k, (sz, loc) in enumerate((((0.07, 0.005), (0, 0.014)), ((0.07, 0.005), (0, -0.014)), ((0.005, 0.033), (-0.0325, 0)), ((0.005, 0.033), (0.0325, 0)))):
        box(stamp, (*sz, 0.001), (*loc, 0.0005), m=red, bev=0, name=f'stamp_frame{k}')
    for i in range(4):
        box(stamp, (0.01, 0.012, 0.001), (-0.021 + i * 0.014, 0, 0.0005), m=red, bev=0, name=f'stamp_mark{i}')
    box(root, (0.075, 0.026, 0.001), (-0.055, 0.058, z + 0.0005), m=pale, bev=0, name='label')
    writing(root, -0.088, 0.063, 0.06, 2, 0.011, 0.0035, dark_edge, 21, depth=z + 0.001, words=(0.01, 0.022), name='label_ink')
    # Tie-string closure on the right: two buttons and the string wound between them.
    string = mat('file_string', (0.55, 0.45, 0.3), 0.0, 0.8)
    for k, y in enumerate((0.025, -0.02)):
        cyl(root, 0.009, 0.003, (W / 2 - 0.02, y, z + 0.0015), m=red, seg=16, axis='Z', bev=0.001, name=f'button{k}')
    rod(root, (W / 2 - 0.02, 0.025, z + 0.0035), (W / 2 - 0.02, -0.02, z + 0.0035), 0.0018, m=string, seg=6, name='string')
    rod(root, (W / 2 - 0.02, -0.02, z + 0.0035), (W / 2 + 0.012, -0.05, 0.002), 0.0018, m=string, seg=6, name='string_end')


def build_doc_clipboard(root):
    """A clipboard with a patient form: a header with a cross, ruled fields, tick boxes; a pen across it."""
    board = mat('clipboard_board', (0.36, 0.2, 0.085), 0.0, 0.55, spec=0.3)
    header = mat('form_header', (0.04, 0.3, 0.36), 0.0, 0.5)
    rule = mat('form_rule', (0.36, 0.42, 0.48), 0.0, 0.7)
    white = paper_white()
    ink = ink_blue()
    W, D = 0.155, 0.215
    box(root, (W, D, 0.006), (0, 0, 0.003), m=board, bev=0.004, name='board')
    box(root, (W - 0.024, D - 0.03, 0.0015), (0, -0.009, 0.00675), m=white, bev=0, name='form')
    z = 0.0075
    hy = D / 2 - 0.053
    box(root, (W - 0.036, 0.026, 0.001), (0, hy, z + 0.0005), m=header, bev=0, name='header')
    box(root, (0.016, 0.005, 0.0012), (-W / 2 + 0.034, hy, z + 0.0012), m=white, bev=0, name='cross_h')
    box(root, (0.005, 0.016, 0.0012), (-W / 2 + 0.034, hy, z + 0.0012), m=white, bev=0, name='cross_v')
    writing(root, -W / 2 + 0.05, hy + 0.004, 0.07, 2, 0.008, 0.003, white, 5, depth=z + 0.0006, words=(0.008, 0.02), last=0.7, name='header_text')
    for i in range(6):
        y = hy - 0.03 - i * 0.02
        box(root, (0.008, 0.008, 0.001), (-W / 2 + 0.024, y, z + 0.0005), m=rule, bev=0, name=f'tick{i}')
        box(root, (W - 0.07, 0.0028, 0.001), (0.012, y - 0.004, z + 0.0005), m=rule, bev=0, name=f'field{i}')
        if i in (0, 1, 3):
            writing(root, -W / 2 + 0.04, y + 0.002, 0.075, 1, 0.01, 0.004, ink, 60 + i, depth=z + 0.001, last=0.9, name=f'entry{i}')
    # The clip at the top.
    cm = chrome_mat()
    box(root, (0.08, 0.032, 0.006), (0, D / 2 - 0.022, 0.009), m=cm, bev=0.002, name='clip_plate')
    cyl(root, 0.006, 0.07, (0, D / 2 - 0.012, 0.015), m=cm, seg=12, axis='X', name='clip_roll')
    box(root, (0.05, 0.02, 0.004), (0, D / 2 - 0.03, 0.016), (-12, 0, 0), cm, bev=0.002, name='clip_jaw')
    for sx in (-1, 1):
        cyl(root, 0.004, 0.003, (sx * 0.03, D / 2 - 0.026, 0.0125), m=GUNMETAL(), seg=10, axis='Z', name=f'rivet{sx}')
    # A pen lying across the form.
    pen = empty('pen', root, (0.012, -0.035, 0.0135), (0, 0, 28))
    cyl(pen, 0.0055, 0.11, (0, 0, 0), m=mat('pen_body', (0.03, 0.05, 0.14), 0.2, 0.35), seg=12, axis='X', name='pen_body')
    cyl(pen, 0.0055, 0.018, (0.064, 0, 0), m=cm, r2=0.0015, seg=12, axis='X', name='pen_tip')
    box(pen, (0.035, 0.003, 0.003), (-0.03, 0, 0.006), m=cm, bev=0, name='pen_clip')


def build_doc_envelope(root):
    """A sealed envelope seen from the back: the flap closed with a red wax seal."""
    paper = mat('envelope_paper', (0.8, 0.74, 0.58), 0.0, 0.7, spec=0.25)
    flap = mat('envelope_flap', (0.7, 0.63, 0.47), 0.0, 0.7, spec=0.25)
    crease = mat('envelope_crease', (0.5, 0.44, 0.32), 0.0, 0.8)
    wax = mat('wax_red', (0.4, 0.015, 0.015), 0.0, 0.45, spec=0.35)
    wax_light = mat('wax_red_light', (0.58, 0.05, 0.035), 0.0, 0.4, spec=0.35)
    W, D, T = 0.21, 0.13, 0.006
    box(root, (W, D, T), (0, 0, T / 2), m=paper, bev=0.0015, name='body')
    tip = (0.0, -0.014)
    for sx in (-1, 1):  # the side folds, from the bottom corners up to the middle
        a = Vector((sx * W / 2, -D / 2, 0))
        b = Vector((sx * 0.02, -0.004, 0))
        d = b - a
        box(root, (d.length, 0.003, 0.0008), ((a + b) / 2 + Vector((0, 0, T + 0.0004))), (0, 0, math.degrees(math.atan2(d.y, d.x))), crease, bev=0, name=f'fold{sx}')
    slab(root, [(-W / 2, D / 2), tip, (W / 2, D / 2)], 0.0012, (0, 0, T), m=flap, name='flap')
    for sx in (-1, 1):  # the flap's edges catch a shadow
        a = Vector((sx * W / 2, D / 2, 0))
        b = Vector((*tip, 0))
        d = b - a
        box(root, (d.length, 0.0025, 0.0008), ((a + b) / 2 + Vector((0, -0.0015, T + 0.0012))), (0, 0, math.degrees(math.atan2(d.y, d.x))), crease, bev=0, name=f'flap_edge{sx}')
    cyl(root, 0.02, 0.005, (0, tip[1] + 0.004, T + 0.0035), m=wax, seg=20, axis='Z', bev=0.0015, name='seal')
    for k, (dx, dy, r) in enumerate(((0.017, -0.008, 0.007), (-0.016, 0.01, 0.006), (0.004, -0.019, 0.006))):
        ball(root, r, (dx, tip[1] + 0.004 + dy, T + 0.002), scale=(1, 1, 0.45), m=wax, name=f'seal_drip{k}')
    cyl(root, 0.011, 0.002, (0, tip[1] + 0.004, T + 0.0065), m=wax_light, seg=16, axis='Z', name='seal_emblem')
    ball(root, 0.005, (0, tip[1] + 0.004, T + 0.0075), scale=(1, 1, 0.5), m=wax, name='seal_dot')


def build_doc_newspaper(root):
    """A newspaper folded in half: masthead, headline, a photo and columns of print."""
    news = mat('newsprint', (0.64, 0.63, 0.58), 0.0, 0.85, spec=0.2)
    black = mat('print_black', (0.03, 0.03, 0.03), 0.0, 0.7)
    grey = mat('print_grey', (0.25, 0.25, 0.24), 0.0, 0.8)
    photo = mat('print_photo', (0.16, 0.16, 0.15), 0.0, 0.8)
    photo_light = mat('print_photo_light', (0.42, 0.42, 0.4), 0.0, 0.8)
    W, D, T = 0.19, 0.25, 0.012
    box(root, (W, D, T), (0, 0, T / 2), m=news, bev=0.003, name='body')
    cyl(root, T / 2, W, (0, -D / 2, T / 2), m=news, seg=12, axis='X', name='fold')
    for k in range(3):  # the loose page edges along the open side
        box(root, (W - 0.004 * k, 0.004, 0.0025), (0.002 * k, D / 2 + 0.001 + k * 0.0015, 0.002 + k * 0.004), (0, 0, -0.6 * k), news, bev=0, name=f'edge{k}')
    z = T
    top = D / 2 - 0.012
    box(root, (W - 0.03, 0.028, 0.0012), (0, top - 0.016, z + 0.0006), m=black, bev=0, name='masthead')
    box(root, (W - 0.03, 0.0035, 0.0012), (0, top - 0.037, z + 0.0006), m=black, bev=0, name='rule')
    writing(root, -W / 2 + 0.015, top - 0.05, W - 0.03, 2, 0.015, 0.009, black, 33, depth=z, words=(0.02, 0.045), gap=(0.007, 0.01), last=0.6, name='headline')
    # A photo with a pale shape in it, on the right.
    px, py = 0.035, top - 0.11
    box(root, (0.09, 0.07, 0.0012), (px, py, z + 0.0006), m=photo, bev=0, name='photo')
    ball(root, 0.014, (px + 0.008, py + 0.012, z + 0.0012), scale=(1, 1, 0.1), m=photo_light, name='photo_head')
    box(root, (0.04, 0.025, 0.0012), (px + 0.008, py - 0.016, z + 0.0012), m=photo_light, bev=0, name='photo_body')
    # Columns of print.
    writing(root, -W / 2 + 0.015, top - 0.082, 0.05, 13, 0.0105, 0.0042, grey, 34, depth=z, words=(0.008, 0.02), gap=(0.003, 0.005), last=0.9, name='col_a')
    writing(root, px - 0.045, py - 0.05, 0.09, 6, 0.0105, 0.0042, grey, 35, depth=z, words=(0.008, 0.02), gap=(0.003, 0.005), last=0.9, name='col_b')


def build_doc_recorder(root):
    """A pocket tape recorder lying on its back: a cassette behind the window, piano keys, a speaker."""
    body = mat('recorder_body', (0.06, 0.06, 0.065), 0.15, 0.4)
    trim = mat('recorder_trim', (0.42, 0.43, 0.45), 0.8, 0.32)
    window = mat('recorder_window', (0.015, 0.018, 0.022), 0.0, 0.08)
    label = mat('cassette_label', (0.8, 0.75, 0.62), 0.0, 0.6)
    stripe = mat('cassette_stripe', (0.65, 0.13, 0.05), 0.0, 0.5)
    tape = mat('tape_brown', (0.17, 0.08, 0.03), 0.2, 0.5)
    hub = mat('cassette_hub', (0.88, 0.88, 0.85), 0.0, 0.4)
    W, D, H = 0.17, 0.11, 0.036
    box(root, (W, D, H), (0, 0, H / 2), m=body, bev=0.008, name='body')
    box(root, (W + 0.002, D + 0.002, 0.005), (0, 0, H * 0.45), m=trim, bev=0.0015, name='side_trim')
    z = H
    cx, cy = -0.022, 0.012
    box(root, (0.108, 0.07, 0.003), (cx, cy, z + 0.0005), m=trim, bev=0.001, name='window_frame')
    box(root, (0.098, 0.06, 0.002), (cx, cy, z + 0.002), m=label, bev=0, name='cassette')
    box(root, (0.098, 0.009, 0.001), (cx, cy + 0.02, z + 0.0033), m=stripe, bev=0, name='cassette_stripe')
    box(root, (0.064, 0.024, 0.001), (cx, cy - 0.004, z + 0.0033), m=window, bev=0, name='reel_window')
    for sx in (-1, 1):
        cyl(root, 0.0105, 0.001, (cx + sx * 0.02, cy - 0.004, z + 0.0042), m=tape, seg=20, axis='Z', name=f'tape{sx}')
        cyl(root, 0.0062, 0.0015, (cx + sx * 0.02, cy - 0.004, z + 0.005), m=hub, seg=12, axis='Z', name=f'hub{sx}')
    # Speaker grille.
    gx = 0.056
    box(root, (0.042, 0.07, 0.0015), (gx, cy, z + 0.0004), m=trim, bev=0, name='grille')
    for i in range(6):
        box(root, (0.032, 0.004, 0.001), (gx, cy - 0.026 + i * 0.0105, z + 0.0015), m=window, bev=0, name=f'slot{i}')
    box(root, (0.008, 0.008, 0.002), (gx + 0.012, -D / 2 + 0.012, z + 0.001), m=mat('rec_led', (1.0, 0.1, 0.05), 0.0, 0.3, emit=(1.0, 0.1, 0.04), strength=5.0), bev=0, name='led')
    # Piano keys along the front edge; the record key is red.
    for i in range(5):
        m = RED() if i == 0 else trim
        box(root, (0.02, 0.018, 0.008), (-0.07 + i * 0.024, -D / 2 + 0.006, z + 0.001), (-8, 0, 0), m, bev=0.0015, name=f'key{i}')


def build_doc_tablet(root):
    """A rugged data pad, its screen glowing softly with lines of text."""
    shell = mat('pad_shell', (0.08, 0.085, 0.095), 0.35, 0.4)
    bumper = mat('pad_bumper', (0.025, 0.025, 0.028), 0.0, 0.7)
    screen = mat('pad_screen', (0.02, 0.07, 0.13), 0.0, 0.45, emit=(0.12, 0.42, 0.85), strength=0.7, spec=0.3)
    text = mat('pad_text', (0.6, 0.88, 1.0), 0.0, 0.4, emit=(0.6, 0.9, 1.0), strength=2.0)
    W, D, T = 0.15, 0.2, 0.014
    box(root, (W, D, T), (0, 0, T / 2), m=shell, bev=0.006, name='shell')
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(root, (0.03, 0.03, T + 0.004), (sx * (W / 2 - 0.011), sy * (D / 2 - 0.011), T / 2), m=bumper, bev=0.006, name=f'bumper{sx}{sy}')
    z = T + 0.0005
    sy0 = 0.008
    box(root, (W - 0.034, D - 0.06, 0.002), (0, sy0, z), m=screen, bev=0, name='screen')
    sw, sh = W - 0.034, D - 0.06
    box(root, (sw - 0.014, 0.012, 0.001), (0, sy0 + sh / 2 - 0.013, z + 0.0012), m=text, bev=0, name='header')
    box(root, (0.022, 0.022, 0.001), (-sw / 2 + 0.018, sy0 + sh / 2 - 0.04, z + 0.0012), m=text, bev=0, name='icon')
    writing(root, -sw / 2 + 0.034, sy0 + sh / 2 - 0.032, sw - 0.044, 2, 0.013, 0.0045, text, 81, depth=z + 0.001, words=(0.01, 0.025), last=0.7, name='title')
    writing(root, -sw / 2 + 0.008, sy0 + sh / 2 - 0.062, sw - 0.016, 5, 0.014, 0.0045, text, 82, depth=z + 0.001, words=(0.01, 0.028), name='text')
    cyl(root, 0.008, 0.002, (0, -D / 2 + 0.017, T + 0.0005), m=bumper, seg=16, axis='Z', name='home')
    cyl(root, 0.0025, 0.002, (W / 2 - 0.024, -D / 2 + 0.017, T + 0.0008), m=mat('pad_led', (0.2, 1.0, 0.4), 0.0, 0.3, emit=(0.2, 1.0, 0.4), strength=5.0), seg=10, axis='Z', name='led')


def gold_mat():
    return mat('relic_gold', (0.83, 0.58, 0.16), 1.0, 0.32)


def gold_dark_mat():
    return mat('relic_gold_dark', (0.45, 0.28, 0.06), 1.0, 0.42)


def build_artifact_idol(root):
    """A small golden idol: a squat crowned figure with its hands on its belly, red gem eyes, a stepped base."""
    gold, dark = gold_mat(), gold_dark_mat()
    eye = mat('idol_eye', (0.7, 0.04, 0.03), 0.0, 0.2, emit=(1.0, 0.1, 0.05), strength=1.5)
    box(root, (0.13, 0.11, 0.026), (0, 0, 0.013), m=dark, bev=0.004, name='base')
    box(root, (0.104, 0.088, 0.018), (0, 0, 0.035), m=gold, bev=0.004, name='step')
    for sx in (-1, 1):
        ball(root, 0.03, (sx * 0.024, -0.012, 0.056), scale=(1.3, 1.0, 0.55), m=gold, name=f'leg{sx}')
    ball(root, 0.042, (0, 0.004, 0.097), scale=(1.0, 0.85, 1.1), m=gold, name='body')
    for sx in (-1, 1):
        sh, el, hd = (sx * 0.036, 0.0, 0.122), (sx * 0.046, -0.016, 0.09), (sx * 0.01, -0.036, 0.094)
        rod(root, sh, el, 0.011, m=gold, name=f'upper_arm{sx}')
        ball(root, 0.011, el, m=gold, name=f'elbow{sx}')
        rod(root, el, hd, 0.01, m=gold, name=f'forearm{sx}')
        ball(root, 0.011, hd, m=gold, name=f'hand{sx}')
    ball(root, 0.036, (0, -0.004, 0.163), scale=(1.06, 0.95, 1.0), m=gold, name='head')
    for sx in (-1, 1):
        cyl(root, 0.013, 0.008, (sx * 0.039, -0.002, 0.16), m=dark, seg=16, axis='X', name=f'ear{sx}')
        ball(root, 0.0075, (sx * 0.014, -0.036, 0.168), m=eye, name=f'eye{sx}')
    box(root, (0.05, 0.01, 0.008), (0, -0.033, 0.181), m=dark, bev=0.003, name='brow')
    box(root, (0.022, 0.006, 0.005), (0, -0.035, 0.146), m=dark, bev=0.002, name='mouth')
    cyl(root, 0.031, 0.016, (0, -0.002, 0.194), m=dark, seg=24, axis='Z', bev=0.003, name='crown_band')
    for i, a in enumerate((-56, -28, 0, 28, 56)):
        ca, sa = math.cos(R(a)), math.sin(R(a))
        rod(root, (sa * 0.02, -0.004, 0.2), (sa * 0.058, -0.004, 0.2 + ca * 0.048), 0.009, m=gold, r2=0.002, name=f'ray{i}')


def build_artifact_orb(root):
    """A glowing blue orb resting in a cup on a short bronze stand."""
    bronze = mat('stand_bronze', (0.24, 0.14, 0.055), 0.85, 0.35)
    bronze_dark = mat('stand_bronze_dark', (0.11, 0.065, 0.025), 0.8, 0.45)
    orb = mat('orb_blue', (0.03, 0.12, 0.5), 0.0, 0.12, emit=(0.1, 0.32, 1.0), strength=0.9)
    cyl(root, 0.06, 0.016, (0, 0, 0.008), r2=0.054, m=bronze_dark, seg=32, axis='Z', bev=0.003, name='foot')
    cyl(root, 0.046, 0.014, (0, 0, 0.023), r2=0.028, m=bronze, seg=32, axis='Z', name='foot_top')
    cyl(root, 0.011, 0.05, (0, 0, 0.055), m=bronze, seg=16, axis='Z', name='stem')
    ball(root, 0.018, (0, 0, 0.052), m=bronze, name='knop')
    cyl(root, 0.014, 0.026, (0, 0, 0.088), r2=0.044, m=bronze, seg=28, axis='Z', name='cup')
    tube(root, 0.047, 0.047, 0.007, 0.008, (0, 0, 0.102), m=bronze_dark, name='cup_rim')
    ball(root, 0.056, (0, 0, 0.152), m=orb, name='orb')
    point_light('orb_glow', root, (0, -0.1, 0.1), 0.25, color=(0.3, 0.55, 1.0), radius=0.03)


def build_artifact_crystal(root):
    """A cluster of violet crystals growing out of a dark rock, glowing faintly."""
    stone = mat('crystal_rock', (0.11, 0.1, 0.1), 0.0, 0.9)
    shards = [mat('crystal_violet', (0.4, 0.12, 0.75), 0.0, 0.15, emit=(0.5, 0.18, 1.0), strength=0.55),
              mat('crystal_violet_light', (0.62, 0.32, 0.92), 0.0, 0.12, emit=(0.7, 0.4, 1.0), strength=0.7)]
    rock(root, (0.1, 0.075, 0.045), (0, 0.01, 0), (0, 0, 15), stone, seed=4, name='rock')
    spec = (
        # x, y, lean, towards (degrees about Z), length, radius
        (0.0, 0.012, 6, 180, 0.15, 0.022),
        (0.03, 0.004, 34, 90, 0.1, 0.017),
        (-0.032, 0.002, 38, -90, 0.11, 0.017),
        (0.014, -0.02, 30, 25, 0.075, 0.014),
        (-0.016, -0.022, 44, -35, 0.065, 0.012),
        (0.012, 0.034, 26, 160, 0.085, 0.014),
        (0.05, 0.02, 58, 115, 0.05, 0.01),
        (-0.05, 0.018, 60, -120, 0.045, 0.01),
    )
    for k, (x, y, lean, az, ln, r) in enumerate(spec):
        e = empty(f'shard{k}', root, (x, y, 0.022), (lean, 0, az))
        flat(cyl(e, r, ln, (0, 0, ln / 2), m=shards[k % 2], seg=6, axis='Z', name=f'shard{k}'))
        flat(cyl(e, r, r * 2.4, (0, 0, ln + r * 1.2), r2=0.0008, m=shards[k % 2], seg=6, axis='Z', name=f'tip{k}'))
    point_light('crystal_glow', root, (0, -0.1, 0.06), 0.25, (0.7, 0.35, 1.0), radius=0.03)


# Made-up glyphs: strokes (x0, y0, x1, y1) on a unit square, dots as (x, y).
GLYPHS = (
    ([(0.5, 0, 0.5, 1), (0.5, 1, 1, 0.75), (0.5, 0.5, 0, 0.3)], []),
    ([(0, 1, 0.5, 0.5), (0.5, 0.5, 0, 0), (0.5, 0.5, 1, 0.9)], [(0.85, 0.15)]),
    ([(0, 0, 1, 0), (1, 0, 1, 1), (1, 1, 0.3, 1), (0.3, 1, 0.3, 0.45)], []),
    ([(0, 0.5, 0.5, 1), (0.5, 1, 1, 0.5), (1, 0.5, 0.5, 0), (0.5, 0, 0, 0.5)], [(0.5, 0.5)]),
    ([(0, 0.3, 0.33, 0.75), (0.33, 0.75, 0.66, 0.3), (0.66, 0.3, 1, 0.75)], [(0.5, 0.05)]),
    ([(0.2, 0, 0.2, 1), (0.8, 0, 0.8, 1), (0.2, 0.55, 0.8, 0.3)], []),
    ([(0, 1, 1, 1), (0.5, 1, 0.5, 0.2)], [(0.15, 0.1), (0.85, 0.1)]),
    ([(0, 0, 0.5, 1), (0.5, 1, 1, 0)], [(0.5, 0.25)]),
    ([(0.1, 0.9, 0.9, 0.9), (0.9, 0.9, 0.1, 0.1), (0.1, 0.1, 0.9, 0.1)], []),
    ([(0, 0.6, 1, 0.6), (0.3, 0.6, 0.3, 0), (0.7, 0.6, 0.7, 1)], []),
    ([(0.5, 0, 0.5, 0.7), (0.15, 0.7, 0.85, 0.7)], [(0.5, 0.95)]),
    ([(0, 0, 0, 1), (0, 1, 0.7, 0.7), (0.7, 0.7, 0, 0.45), (0, 0.45, 1, 0.1)], []),
)


def glyph(parent, k, cx, cz, size, stroke, m, name='glyph'):
    """One made-up glyph carved on a face that looks along -Y (x across, z up)."""
    strokes, dots = GLYPHS[k % len(GLYPHS)]
    for i, (x0, y0, x1, y1) in enumerate(strokes):
        a = Vector((cx + (x0 - 0.5) * size, 0, cz + (y0 - 0.5) * size))
        b = Vector((cx + (x1 - 0.5) * size, 0, cz + (y1 - 0.5) * size))
        d = b - a
        ang = math.degrees(math.atan2(d.z, d.x))
        box(parent, (d.length + stroke, 0.0016, stroke), (a + b) / 2, (0, -ang, 0), m, bev=0, name=f'{name}_s{i}')
    for i, (x, y) in enumerate(dots):
        box(parent, (stroke * 1.2, 0.0016, stroke * 1.2), (cx + (x - 0.5) * size, 0, cz + (y - 0.5) * size), m=m, bev=0, name=f'{name}_d{i}')


def build_artifact_tablet(root):
    """An old stone tablet with a round top and a broken shoulder, carved with made-up glyphs, set in a stone foot."""
    stone = mat('tablet_stone', (0.36, 0.33, 0.27), 0.0, 0.85)
    stone_dark = mat('tablet_stone_dark', (0.22, 0.2, 0.16), 0.0, 0.9)
    carve = mat('tablet_carve', (0.06, 0.05, 0.04), 0.0, 1.0)
    W, H, T = 0.18, 0.24, 0.036
    cz, r = H - W / 2, W / 2
    pts = [(-W / 2, 0.0), (W / 2, 0.0), (W / 2, cz - 0.03), (W / 2 - 0.014, cz - 0.016), (W / 2 - 0.008, cz + 0.006),
           (W / 2 - 0.026, cz + 0.022), (W / 2 - 0.022, cz + 0.045)]
    for i in range(7, 19):
        a = R(i * 10)
        pts.append((math.cos(a) * r, cz + math.sin(a) * r))
    box(root, (W + 0.04, T + 0.05, 0.035), (0, 0.004, 0.0175), m=stone_dark, bev=0.006, name='foot')
    # The outline drawn in x and y, stood up: local y becomes height, the thickness comes out towards -Y.
    slab(root, pts, T, (0, T / 2, 0.03), (90, 0, 0), stone, bev=0.004, name='tablet')
    face = empty('face', root, (0, -T / 2 - 0.0002, 0.03))
    # A carved frame, then four rows of three glyphs.
    fx, fz0, fz1, s = W / 2 - 0.014, 0.012, H - 0.06, 0.006
    for k, (a, b) in enumerate((((-fx, fz0), (fx, fz0)), ((-fx, fz0), (-fx, fz1)), ((fx, fz0), (fx, cz - 0.04)))):
        d = Vector((b[0] - a[0], 0, b[1] - a[1]))
        box(face, (abs(d.x) + s, 0.0016, abs(d.z) + s), ((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2), m=carve, bev=0, name=f'frame{k}')
    order = (0, 3, 7, 1, 9, 4, 2, 10, 5, 8, 6, 11)
    for row in range(4):
        for col in range(3):
            n = row * 3 + col
            glyph(face, order[n], (col - 1) * 0.045, 0.04 + (3 - row) * 0.04, 0.026, 0.0065, carve, name=f'glyph{n}')
    ball(face, 0.012, (0, 0, cz + 0.045), scale=(1, 0.12, 1), m=carve, name='top_mark')


def build_artifact_skull(root):
    """A strange relic skull: three eye sockets, a red gem in the third, long dark horns sweeping up."""
    bone = mat('relic_bone', (0.62, 0.54, 0.4), 0.0, 0.55)
    bone_dark = mat('relic_bone_dark', (0.42, 0.35, 0.23), 0.0, 0.65)
    horn = mat('relic_horn', (0.12, 0.09, 0.07), 0.0, 0.4)
    horn_tip = mat('relic_horn_tip', (0.32, 0.27, 0.2), 0.0, 0.4)
    hollow = mat('relic_hollow', (0.03, 0.02, 0.015), 0.0, 1.0)
    gem = mat('relic_gem', (0.45, 0.0, 0.0), 0.0, 0.3, emit=(1.0, 0.02, 0.01), strength=1.6, spec=0.2)
    ball(root, 0.07, (0, 0.018, 0.078), scale=(0.92, 1.05, 0.88), m=bone, name='cranium')
    box(root, (0.084, 0.06, 0.06), (0, -0.028, 0.05), m=bone, bev=0.018, name='face')
    box(root, (0.064, 0.046, 0.024), (0, -0.03, 0.013), m=bone_dark, bev=0.009, name='jaw')
    for i in range(6):
        box(root, (0.0075, 0.008, 0.012), (-0.0225 + i * 0.009, -0.055, 0.025), m=bone, bev=0.002, name=f'tooth{i}')
    box(root, (0.092, 0.02, 0.014), (0, -0.05, 0.074), m=bone, bev=0.006, name='brow')
    for sx in (-1, 1):
        ball(root, 0.0155, (sx * 0.022, -0.056, 0.059), m=hollow, name=f'eye{sx}')
    ball(root, 0.009, (0, -0.06, 0.037), scale=(0.75, 1, 1.25), m=hollow, name='nose')
    ball(root, 0.015, (0, -0.045, 0.102), m=hollow, name='third_eye')
    ball(root, 0.011, (0, -0.053, 0.102), m=gem, name='gem')
    for sx in (-1, 1):
        pts = [(0.048, 0.004, 0.1), (0.078, -0.004, 0.112), (0.102, -0.006, 0.134), (0.118, -0.002, 0.162),
               (0.124, 0.006, 0.19), (0.118, 0.014, 0.214), (0.104, 0.02, 0.232)]
        radii = (0.019, 0.016, 0.0135, 0.011, 0.0085, 0.006, 0.0025)
        for k in range(len(pts) - 1):
            a = (sx * pts[k][0], pts[k][1], pts[k][2])
            b = (sx * pts[k + 1][0], pts[k + 1][1], pts[k + 1][2])
            m = horn_tip if k >= 4 else horn
            rod(root, a, b, radii[k], m=m, r2=radii[k + 1], seg=14, name=f'horn{sx}_{k}')
            if k:
                ball(root, radii[k] * 1.06, a, m=m, name=f'horn{sx}_joint{k}')
        ball(root, 0.021, (sx * 0.05, 0.004, 0.1), m=bone_dark, name=f'horn_root{sx}')


def build_artifact_amulet(root):
    """A gold amulet lying on the floor: a red gem in a rayed setting, its chain in a loose loop."""
    # Seen from high up, flat polished metal mirrors only the dark room: a softer gold keeps it golden.
    gold = mat('amulet_gold', (0.85, 0.6, 0.17), 0.55, 0.42)
    dark = mat('amulet_gold_dark', (0.55, 0.36, 0.08), 0.55, 0.5)
    gem = mat('amulet_gem', (0.4, 0.005, 0.02), 0.0, 0.25, emit=(1.0, 0.03, 0.06), strength=0.7, spec=0.3)
    md = empty('medallion', root, (0, -0.025, 0))
    cyl(md, 0.05, 0.008, (0, 0, 0.004), m=dark, seg=32, axis='Z', bev=0.002, name='disc')
    tube(md, 0.052, 0.052, 0.009, 0.007, (0, 0, 0.0075), m=gold, seg=32, name='rim')
    cyl(md, 0.034, 0.004, (0, 0, 0.0095), m=gold, seg=32, axis='Z', name='inner')
    for i in range(12):
        a = R(i * 30 + 15)
        rod(md, (math.cos(a) * 0.05, math.sin(a) * 0.05, 0.004), (math.cos(a) * 0.069, math.sin(a) * 0.069, 0.003), 0.0075, m=gold, r2=0.0012, seg=8, name=f'ray{i}')
    flat(cyl(md, 0.024, 0.012, (0, 0, 0.017), r2=0.013, m=gem, seg=8, axis='Z', name='gem'))
    tube(md, 0.012, 0.012, 0.0045, 0.006, (0, 0.066, 0.003), m=gold, seg=16, name='bail')
    # The chain: a loose loop of little links behind the medallion, from the bail and back.
    # The loop is bent out of round and turned, so it lies like a dropped chain.
    rx, ry = 0.074, 0.044
    loop = empty('chain', root, (0, -0.025 + 0.076, 0), (0, 0, 24))
    n = 30
    for i in range(n):
        a = R(-90 + 360 * (i + 0.5) / n)
        wob = 1 + 0.16 * math.sin(2 * a + 1.1)
        x = math.cos(a) * rx * wob
        y = ry + math.sin(a) * ry * wob
        heading = math.degrees(math.atan2(math.cos(a) * ry, -math.sin(a) * rx))
        e = empty(f'link{i}', loop, (x, y, 0.0035), (0, 0, heading))
        ball(e, 0.0045, (0, 0, 0), scale=(1.6, 1.0, 0.7 if i % 2 else 1.0), m=gold, name=f'link{i}')


def build_artifact_chip(root):
    """A data key: a chunky dark drive with a metal plug, gold contacts and a glowing amber light strip."""
    body = mat('chip_body', (0.035, 0.038, 0.048), 0.2, 0.5, spec=0.3)
    rim = mat('chip_rim', (0.012, 0.012, 0.015), 0.0, 0.7)
    cm = chrome_mat()
    contacts = gold_mat()
    light = mat('chip_light', (0.9, 0.3, 0.03), 0.0, 0.4, emit=(1.0, 0.38, 0.04), strength=1.8)
    L, Wd, T, c = 0.11, 0.062, 0.022, 0.013
    pts = [(-L / 2, -Wd / 2 + c), (-L / 2 + c, -Wd / 2), (L / 2, -Wd / 2), (L / 2, Wd / 2), (-L / 2 + c, Wd / 2), (-L / 2, Wd / 2 - c)]
    slab(root, pts, T, (0, 0, 0), m=body, bev=0.003, name='body')
    box(root, (0.034, 0.036, 0.01), (L / 2 + 0.017, 0, 0.009), m=cm, bev=0.0015, name='plug')
    for i in range(4):
        box(root, (0.02, 0.005, 0.001), (L / 2 + 0.019, -0.0115 + i * 0.0077, 0.0145), m=contacts, bev=0, name=f'contact{i}')
    # A glowing window along the top in a dark surround, and a status light by the plug.
    box(root, (0.074, 0.026, 0.0016), (-0.004, 0.0, T + 0.0006), m=rim, bev=0, name='light_rim')
    box(root, (0.066, 0.017, 0.002), (-0.004, 0.0, T + 0.0012), m=light, bev=0, name='light_strip')
    box(root, (0.008, 0.008, 0.002), (L / 2 - 0.009, Wd / 2 - 0.01, T + 0.0008), m=light, bev=0, name='light_dot')
    tube(root, 0.016, 0.016, 0.0045, 0.006, (-L / 2 - 0.011, 0.0, 0.003), m=cm, seg=20, name='key_ring')


def build_artifact_device(root):
    """A strange alien device: a dark shell on three legs, a glowing seam, three curved prongs round a glowing core."""
    shell = mat('alien_shell', (0.1, 0.055, 0.12), 0.6, 0.3)
    shell_dark = mat('alien_shell_dark', (0.04, 0.02, 0.05), 0.6, 0.4)
    glow = mat('alien_glow', (0.25, 0.8, 0.08), 0.0, 0.3, emit=(0.3, 1.0, 0.1), strength=1.6)
    core = mat('alien_core', (0.4, 1.0, 0.2), 0.0, 0.2, emit=(0.45, 1.0, 0.15), strength=2.4)
    for i in range(3):
        a = R(-30 + i * 120)
        ca, sa = math.cos(a), math.sin(a)
        rod(root, (ca * 0.035, sa * 0.035, 0.05), (ca * 0.088, sa * 0.088, 0.004), 0.011, m=shell_dark, r2=0.005, name=f'leg{i}')
        ball(root, 0.007, (ca * 0.088, sa * 0.088, 0.005), m=glow, name=f'foot{i}')
    ball(root, 0.072, (0, 0, 0.058), scale=(1, 1, 0.48), m=shell, name='shell')
    tube(root, 0.074, 0.074, 0.006, 0.008, (0, 0, 0.058), m=glow, seg=40, name='seam')
    for i in range(6):
        a = R(i * 60 + 30)
        e = empty(f'rib{i}', root, (math.cos(a) * 0.05, math.sin(a) * 0.05, 0.078), (0, 0, i * 60 + 30))
        box(e, (0.03, 0.007, 0.01), (0, 0, 0), (0, 32, 0), shell_dark, bev=0.002, name=f'rib{i}')
    cyl(root, 0.032, 0.02, (0, 0, 0.088), r2=0.024, m=shell_dark, seg=24, axis='Z', name='collar')
    ball(root, 0.022, (0, 0, 0.118), m=core, name='core')
    for i in range(3):
        a = R(-90 + i * 120)
        ca, sa = math.cos(a), math.sin(a)
        pts = [(0.028, 0.092), (0.052, 0.118), (0.046, 0.15), (0.022, 0.168)]
        radii = (0.0085, 0.0075, 0.006, 0.0035)
        for k in range(3):
            a3 = (ca * pts[k][0], sa * pts[k][0], pts[k][1])
            b3 = (ca * pts[k + 1][0], sa * pts[k + 1][0], pts[k + 1][1])
            rod(root, a3, b3, radii[k], m=shell, r2=radii[k + 1], name=f'prong{i}_{k}')
            if k:
                ball(root, radii[k], a3, m=shell, name=f'prong{i}_joint{k}')
        ball(root, 0.0055, (ca * pts[-1][0], sa * pts[-1][0], pts[-1][1]), m=glow, name=f'prong_tip{i}')
    point_light('device_glow', root, (0, -0.08, 0.12), 0.25, (0.5, 1.0, 0.3), radius=0.03)


# --------------------------------------------------------------------- power-ups
# Twelve pickups that change the player for a while (or give a lot at once).
# Each has its own shape and colour so it reads at 64 x 64: three glowing orbs
# in different colours, and real objects for the rest.


def orb(root, color, core, ring=None, base=True, name='orb'):
    """A glowing orb floating over a small dark plinth, with an optional ring round it."""
    glass = mat(f'{name}_glass', color, 0.0, 0.08, emit=color, strength=1.4)
    glow = mat(f'{name}_core', core, 0.0, 0.2, emit=core, strength=5.0)
    if base:
        plinth = mat('orb_plinth', (0.06, 0.06, 0.07), 0.6, 0.4)
        cyl(root, 0.07, 0.03, (0, 0, 0.015), m=plinth, r2=0.055, seg=24, axis='Z', name=f'{name}_plinth')
    ball(root, 0.095, (0, 0, 0.14), m=glass, name=f'{name}_shell')
    ball(root, 0.045, (0, -0.02, 0.15), m=glow, name=f'{name}_inner')
    if ring:
        rm = mat(f'{name}_ring', ring, 0.8, 0.25, emit=ring, strength=1.2)
        tube(root, 0.125, 0.125, 0.012, 0.012, (0, 0, 0.14), (70, 0, 20), m=rm, seg=40, name=f'{name}_ring')
    point_light(f'{name}_light', root, (0, -0.15, 0.16), 0.4, core, radius=0.04)


def build_power_invuln(root):
    orb(root, (0.2, 0.9, 0.25), (0.85, 1.0, 0.8), ring=(0.9, 0.95, 0.9), name='invuln')


def build_power_mega(root):
    orb(root, (0.1, 0.35, 1.0), (0.75, 0.9, 1.0), ring=(0.95, 0.8, 0.2), name='mega')


def build_power_invis(root):
    """A dark smoky orb with violet wisps."""
    orb(root, (0.08, 0.03, 0.14), (0.55, 0.2, 0.95), name='invis')
    wisp = mat('invis_wisp', (0.5, 0.25, 0.9), 0.0, 0.3, emit=(0.55, 0.25, 1.0), strength=2.5)
    for k in range(3):
        a = R(k * 120 + 15)
        tube(root, 0.11 + k * 0.012, 0.11 + k * 0.012, 0.005, 0.006, (0, 0, 0.12 + k * 0.035), (25 - k * 20, 15 * k, k * 60), m=wisp, seg=36, name=f'wisp{k}')


def build_power_damage(root):
    """A violet crystal, sharp at both ends, floating over a steel cradle."""
    crystal = mat('dmg_crystal', (0.5, 0.1, 0.9), 0.0, 0.05, emit=(0.6, 0.15, 1.0), strength=2.2)
    edge = mat('dmg_edge', (0.9, 0.7, 1.0), 0.0, 0.1, emit=(0.95, 0.8, 1.0), strength=4.0)
    steel = mat('dmg_cradle', (0.18, 0.18, 0.2), 0.8, 0.35)
    cyl(root, 0.075, 0.025, (0, 0, 0.0125), m=steel, r2=0.06, seg=6, axis='Z', name='cradle')
    for k in range(3):
        a = R(k * 120)
        rod(root, (math.cos(a) * 0.05, math.sin(a) * 0.05, 0.02), (math.cos(a) * 0.035, math.sin(a) * 0.035, 0.07), 0.008, m=steel, name=f'prong{k}')
    cyl(root, 0.06, 0.1, (0, 0, 0.18), m=crystal, r2=0.0, seg=6, axis='Z', name='top')
    cyl(root, 0.06, 0.07, (0, 0, 0.095), (180, 0, 0), m=crystal, r2=0.0, seg=6, axis='Z', name='bottom')
    cyl(root, 0.062, 0.012, (0, 0, 0.131), m=edge, seg=6, axis='Z', name='girdle')
    point_light('dmg_light', root, (0, -0.15, 0.15), 0.35, (0.7, 0.3, 1.0), radius=0.04)


def build_power_berserk(root):
    """A red medical case with a black clenched-fist badge (shapes only)."""
    red = mat('berserk_red', (0.55, 0.02, 0.02), 0.1, 0.4)
    dark = mat('berserk_dark', (0.03, 0.03, 0.03), 0.2, 0.5)
    white = mat('berserk_white', (0.85, 0.83, 0.8), 0.0, 0.5)
    box(root, (0.3, 0.16, 0.2), (0, 0, 0.1), m=red, bev=0.02, name='case')
    box(root, (0.305, 0.165, 0.014), (0, 0, 0.14), m=dark, bev=0.004, name='seam')
    box(root, (0.12, 0.004, 0.12), (0, -0.081, 0.085), m=white, bev=0.01, name='badge')
    # A fist: four knuckle blocks over a palm, and a thumb.
    for k in range(4):
        box(root, (0.022, 0.006, 0.026), (-0.033 + k * 0.022, -0.085, 0.112), m=dark, bev=0.005, name=f'knuckle{k}')
    box(root, (0.088, 0.006, 0.05), (0, -0.085, 0.073), m=dark, bev=0.008, name='palm')
    box(root, (0.04, 0.007, 0.018), (0.012, -0.087, 0.09), (0, 0, 0), m=dark, bev=0.004, name='thumb')
    box(root, (0.12, 0.03, 0.025), (0, 0, 0.215), m=dark, bev=0.01, name='handle')


def build_power_speed(root):
    """A pair of running boots with glowing blue stripes."""
    leather = mat('boot_leather', (0.1, 0.1, 0.12), 0.0, 0.55)
    sole = mat('boot_sole', (0.03, 0.03, 0.03), 0.0, 0.7)
    glow = mat('boot_glow', (0.1, 0.6, 1.0), 0.0, 0.2, emit=(0.2, 0.7, 1.0), strength=3.5)
    for k, x in enumerate((-0.055, 0.055)):
        b = empty(f'boot{k}', root, (x, 0.01 * k, 0), (0, 0, -8 + k * 16))
        box(b, (0.08, 0.2, 0.03), (0, -0.02, 0.015), m=sole, bev=0.01, name=f'sole{k}')
        box(b, (0.075, 0.17, 0.05), (0, -0.025, 0.055), m=leather, bev=0.02, name=f'foot{k}')
        box(b, (0.075, 0.08, 0.13), (0, 0.035, 0.12), m=leather, bev=0.02, name=f'shaft{k}')
        for j in range(3):
            box(b, (0.078, 0.012, 0.01), (0, -0.04 + j * 0.035, 0.07 + j * 0.035), (-30, 0, 0), m=glow, bev=0.002, name=f'stripe{k}{j}')
        box(b, (0.08, 0.085, 0.015), (0, 0.035, 0.19), m=glow, bev=0.004, name=f'cuff{k}')


def build_power_suit(root):
    """A yellow hazard-suit helmet with a dark visor and a breathing filter."""
    yellow = mat('suit_yellow', (0.75, 0.55, 0.03), 0.0, 0.45)
    black = mat('suit_black', (0.03, 0.03, 0.03), 0.2, 0.5)
    visor = mat('suit_visor', (0.05, 0.25, 0.2), 0.3, 0.05, emit=(0.1, 0.6, 0.35), strength=0.6)
    ball(root, 0.11, (0, 0, 0.13), scale=(1.0, 1.0, 1.1), m=yellow, name='hood')
    ball(root, 0.08, (0, -0.07, 0.15), scale=(1.0, 0.55, 0.72), m=visor, name='visor')
    tube(root, 0.082, 0.082, 0.012, 0.014, (0, -0.085, 0.15), (90, 0, 0), m=black, seg=32, name='visor_rim')
    cyl(root, 0.03, 0.04, (0, -0.105, 0.06), m=black, seg=16, axis='Y', name='filter')
    cyl(root, 0.1, 0.04, (0, 0, 0.02), m=black, seg=24, axis='Z', name='collar')
    box(root, (0.06, 0.004, 0.03), (0.0, -0.002, 0.24), m=black, bev=0.002, name='badge')


def build_power_goggles(root):
    """Night-vision goggles: two green lenses on a black body, a head strap behind."""
    body = mat('goggle_body', (0.05, 0.05, 0.055), 0.3, 0.45)
    lens = mat('goggle_lens', (0.1, 0.8, 0.2), 0.0, 0.05, emit=(0.2, 1.0, 0.3), strength=3.0)
    strap = mat('goggle_strap', (0.12, 0.1, 0.07), 0.0, 0.8)
    box(root, (0.2, 0.06, 0.06), (0, 0.02, 0.06), m=body, bev=0.02, name='bridge')
    for x in (-0.06, 0.06):
        cyl(root, 0.042, 0.08, (x, -0.03, 0.07), m=body, seg=20, axis='Y', name=f'tube{x}')
        cyl(root, 0.034, 0.006, (x, -0.072, 0.07), m=lens, seg=20, axis='Y', name=f'lens{x}')
    tube(root, 0.11, 0.11, 0.008, 0.025, (0, 0.06, 0.06), (0, 0, 0), m=strap, seg=32, name='strap')


def build_power_map(root):
    """A handheld map computer: a steel case with a glowing green screen showing a plan."""
    steel = mat('map_case', (0.2, 0.22, 0.24), 0.6, 0.4)
    screen = mat('map_screen', (0.02, 0.15, 0.06), 0.0, 0.2, emit=(0.05, 0.45, 0.15), strength=1.6)
    lines = mat('map_lines', (0.5, 1.0, 0.55), 0.0, 0.3, emit=(0.5, 1.0, 0.55), strength=4.0)
    dev = empty('device', root, (0, 0, 0.0), (-20, 0, 0))
    box(dev, (0.22, 0.03, 0.16), (0, 0, 0.09), m=steel, bev=0.012, name='case')
    box(dev, (0.17, 0.004, 0.11), (0, -0.016, 0.095), m=screen, bev=0.003, name='screen')
    # A little floor plan: rooms and corridors drawn as glowing lines.
    for (x, z, w, h) in ((-0.05, 0.12, 0.05, 0.004), (-0.05, 0.08, 0.05, 0.004), (-0.075, 0.1, 0.004, 0.04), (-0.025, 0.1, 0.004, 0.04),
                         (0.0, 0.1, 0.05, 0.004), (0.045, 0.085, 0.004, 0.05), (0.045, 0.06, 0.06, 0.004), (0.02, 0.045, 0.004, 0.03)):
        box(dev, (w, 0.002, h), (x, -0.019, z), m=lines, bev=0, name=f'line{x}{z}')
    box(dev, (0.012, 0.003, 0.012), (0.05, -0.0195, 0.12), m=mat('map_dot', (1, 0.3, 0.2), 0, 0.3, emit=(1, 0.3, 0.2), strength=5), bev=0.002, name='you')
    for k in range(3):
        cyl(dev, 0.008, 0.006, (-0.06 + k * 0.03, -0.016, 0.025), m=lines, seg=10, axis='Y', name=f'key{k}')


def build_power_backpack(root):
    """A canvas backpack with a top flap, a front pocket and straps."""
    canvas = mat('pack_canvas', (0.2, 0.17, 0.09), 0.0, 0.85)
    dark = mat('pack_dark', (0.1, 0.08, 0.05), 0.0, 0.85)
    buckle = mat('pack_buckle', (0.5, 0.45, 0.3), 0.8, 0.3)
    box(root, (0.24, 0.13, 0.28), (0, 0, 0.14), m=canvas, bev=0.04, name='body')
    box(root, (0.25, 0.14, 0.07), (0, -0.005, 0.27), m=dark, bev=0.03, name='flap')
    box(root, (0.17, 0.05, 0.11), (0, -0.08, 0.1), m=canvas, bev=0.02, name='pocket')
    box(root, (0.17, 0.054, 0.03), (0, -0.081, 0.15), m=dark, bev=0.01, name='pocket_flap')
    for x in (-0.06, 0.06):
        box(root, (0.025, 0.01, 0.16), (x, -0.07, 0.21), m=dark, bev=0.003, name=f'strap{x}')
        box(root, (0.03, 0.012, 0.02), (x, -0.074, 0.15), m=buckle, bev=0.003, name=f'buckle{x}')
    tube(root, 0.04, 0.04, 0.012, 0.03, (0, 0.06, 0.25), (0, 90, 0), m=dark, seg=16, name='loop')


def build_power_health_bonus(root):
    """A small glass bottle of glowing blue tonic with a cork."""
    glass = mat('tonic_glass', (0.6, 0.8, 0.9), 0.0, 0.05)
    tonic = mat('tonic', (0.1, 0.4, 1.0), 0.0, 0.1, emit=(0.15, 0.5, 1.0), strength=2.5)
    cork = mat('tonic_cork', (0.4, 0.28, 0.15), 0.0, 0.8)
    ball(root, 0.06, (0, 0, 0.06), scale=(1, 1, 0.95), m=tonic, name='belly')
    cyl(root, 0.022, 0.06, (0, 0, 0.13), m=glass, seg=16, axis='Z', name='neck')
    cyl(root, 0.025, 0.025, (0, 0, 0.17), m=cork, seg=16, axis='Z', name='cork')
    tube(root, 0.062, 0.062, 0.004, 0.012, (0, 0, 0.07), m=glass, seg=32, name='band')


def build_power_armor_bonus(root):
    """A small green combat helmet."""
    green = mat('helm_green', (0.1, 0.25, 0.1), 0.3, 0.45)
    dark = mat('helm_dark', (0.03, 0.04, 0.03), 0.3, 0.5)
    ball(root, 0.085, (0, 0, 0.03), scale=(1.0, 1.1, 0.85), m=green, name='dome')
    cyl(root, 0.095, 0.012, (0, 0, 0.03), m=dark, seg=32, axis='Z', name='rim')
    box(root, (0.1, 0.006, 0.02), (0, -0.085, 0.06), m=mat('helm_visor', (0.2, 0.9, 0.3), 0, 0.2, emit=(0.2, 1, 0.3), strength=2), bev=0.004, name='stripe')


POWERUPS = {
    # id: (builder, turn about the vertical axis in degrees, camera elevation in degrees)
    'power_invuln': (build_power_invuln, 0, 12),
    'power_berserk': (build_power_berserk, -18, 16),
    'power_damage': (build_power_damage, 0, 12),
    'power_speed': (build_power_speed, -25, 18),
    'power_suit': (build_power_suit, -15, 10),
    'power_invis': (build_power_invis, 0, 12),
    'power_goggles': (build_power_goggles, -20, 22),
    'power_map': (build_power_map, -10, 18),
    'power_mega': (build_power_mega, 0, 12),
    'power_backpack': (build_power_backpack, -25, 14),
    'power_health_bonus': (build_power_health_bonus, 0, 12),
    'power_armor_bonus': (build_power_armor_bonus, -20, 18),
}


def build_barrel(root):
    """An explosive barrel: red steel, black hoops, a hazard diamond and a warning band."""
    body = mat('xdrum_red', (0.45, 0.04, 0.02), 0.4, 0.45)
    band = mat('xdrum_black', (0.03, 0.03, 0.03), 0.45, 0.45)
    lid = mat('xdrum_lid', (0.32, 0.03, 0.02), 0.4, 0.5)
    r, h = drum(root, body, band, lid, 'xdrum')
    yellow = mat('xdrum_yellow', (0.85, 0.6, 0.03), 0.1, 0.5)
    for k in range(10):                                  # a yellow and black warning band
        a = R(-160 + k * 14)
        e = empty(f'xband{k}', root, (math.cos(a) * (r + 0.003), math.sin(a) * (r + 0.003), 0.3), (0, 0, math.degrees(a) + 90))
        box(e, (0.024, 0.004, 0.03), (0, 0, 0), (0, 30, 0), m=yellow if k % 2 == 0 else band, bev=0, name=f'xband{k}')
    d = empty('diamond', root, (0, -(r + 0.004), 0.19), (0, 45, 0))
    box(d, (0.08, 0.004, 0.08), m=yellow, bev=0.003, name='diamond')
    box(d, (0.06, 0.005, 0.06), m=band, bev=0.002, name='diamond_in')
    f = empty('flame', root, (0, -(r + 0.007), 0.185), (0, 0, 0))
    ball(f, 0.016, (0, 0, 0), scale=(1, 0.3, 1.4), m=yellow, name='flame')


OBJECTS = {'barrel': (build_barrel, 0, 12)}


def screen_mats():
    screen = mat('crt_green', (0.02, 0.14, 0.05), 0.0, 0.15, emit=(0.06, 0.5, 0.16), strength=1.5)
    text = mat('crt_green_text', (0.5, 1.0, 0.55), 0.0, 0.3, emit=(0.45, 1.0, 0.5), strength=4.0)
    return screen, text


def build_terminal_console(root):
    """A standing computer console: a steel cabinet with lamps and vents, a sloping keyboard, a green CRT."""
    steel = mat('console_steel', (0.2, 0.23, 0.25), 0.55, 0.42)
    steel_dark = mat('console_steel_dark', (0.07, 0.08, 0.09), 0.5, 0.5)
    keys = mat('console_keys', (0.55, 0.53, 0.47), 0.0, 0.5)
    keys_dark = mat('console_keys_dark', (0.3, 0.29, 0.26), 0.0, 0.55)
    screen, text = screen_mats()
    W, D, H = 0.42, 0.26, 0.38
    box(root, (W - 0.03, D - 0.03, 0.03), (0, 0.02, 0.015), m=steel_dark, bev=0.003, name='plinth')
    box(root, (W, D, H - 0.03), (0, 0.02, 0.03 + (H - 0.03) / 2), m=steel, bev=0.008, name='cabinet')
    fy = 0.02 - D / 2 - 0.002
    for i in range(5):
        box(root, (0.22, 0.006, 0.01), (-0.04, fy, 0.08 + i * 0.024), m=steel_dark, bev=0, name=f'vent{i}')
    box(root, (0.1, 0.006, 0.12), (0.13, fy, 0.15), m=steel_dark, bev=0.002, name='door')
    box(root, (0.012, 0.01, 0.03), (0.095, fy - 0.004, 0.15), m=chrome_mat(), bev=0.003, name='door_handle')
    for i, c in enumerate(((1.0, 0.1, 0.05), (1.0, 0.6, 0.05), (0.15, 1.0, 0.25), (0.15, 1.0, 0.25))):
        lm = mat(f'console_lamp{i}', c, 0.0, 0.3, emit=c, strength=1.8)
        cyl(root, 0.014, 0.008, (-0.15 + i * 0.038, fy - 0.003, 0.3), m=lm, seg=12, name=f'lamp{i}')
    box(root, (0.08, 0.006, 0.025), (0.12, fy, 0.3), m=steel_dark, bev=0.002, name='plate')
    # The keyboard shelf, sloping up towards the screen.
    deck = empty('deck', root, (0, 0.02 - D / 2 - 0.06, H + 0.012), (14, 0, 0))
    box(deck, (W - 0.02, 0.17, 0.024), (0, 0.06, 0), m=steel, bev=0.006, name='deck')
    box(deck, (W - 0.09, 0.11, 0.008), (0, 0.055, 0.015), m=keys_dark, bev=0.002, name='keyboard')
    for r in range(4):
        box(deck, (W - 0.1 - (0.02 if r == 3 else 0), 0.016, 0.006), (0, 0.016 + r * 0.026, 0.021), m=keys, bev=0.002, name=f'keys{r}')
    # The monitor on top: a deep CRT with a tapering back.
    mon = empty('monitor', root, (0, 0.06, H + 0.01))
    box(mon, (0.34, 0.12, 0.28), (0, -0.04, 0.14), m=steel, bev=0.015, name='bezel')
    flat(cyl(mon, 0.2, 0.14, (0, 0.09, 0.14), (0, 45, 0), steel_dark, r2=0.1, seg=4, axis='Y', name='hood'))
    box(mon, (0.28, 0.008, 0.21), (0, -0.101, 0.15), m=steel_dark, bev=0.004, name='frame')
    box(mon, (0.25, 0.006, 0.18), (0, -0.106, 0.15), m=screen, bev=0.006, name='screen')
    writing(mon, -0.105, 0.215, 0.2, 6, 0.024, 0.011, text, 91, depth=-0.109, upright=True, words=(0.02, 0.06), gap=(0.012, 0.018), last=0.3, name='text')
    point_light('screen_glow', mon, (0, -0.25, 0.1), 0.5, (0.3, 1.0, 0.45), radius=0.08)


def build_wall_terminal(root):
    """A computer screen panel on the wall: a steel frame, a green screen with lines of text, keys, a lamp."""
    frame = mat('terminal_frame', (0.25, 0.26, 0.27), 0.7, 0.38)
    bezel = mat('terminal_bezel', (0.035, 0.038, 0.042), 0.2, 0.6)
    keys = mat('terminal_keys', (0.5, 0.49, 0.45), 0.0, 0.5)
    screen, text = screen_mats()
    W, H = 0.42, 0.34
    box(root, (W, 0.03, H), (0, 0, 0), m=frame, bev=0.012, name='frame')
    for x in (-W / 2 + 0.02, W / 2 - 0.02):
        for z in (-H / 2 + 0.02, H / 2 - 0.02):
            cyl(root, 0.009, 0.008, (x, -0.017, z), m=GUNMETAL(), seg=10, name=f'screw{x}{z}', axis='Y')
    box(root, (0.35, 0.012, 0.235), (0, -0.016, 0.032), m=bezel, bev=0.008, name='bezel')
    box(root, (0.31, 0.006, 0.195), (0, -0.022, 0.032), m=screen, bev=0.004, name='screen')
    writing(root, -0.135, 0.1, 0.27, 6, 0.027, 0.012, text, 7, depth=-0.025, upright=True, words=(0.018, 0.05), gap=(0.01, 0.016), last=0.25, name='text')
    box(root, (0.014, 0.0012, 0.016), (-0.135 + 0.27 * 0.25 + 0.016, -0.0256, 0.1 - 5 * 0.027), m=text, bev=0, name='cursor')
    for i in range(4):
        box(root, (0.04, 0.012, 0.026), (-0.12 + i * 0.054, -0.019, -0.128), m=keys, bev=0.004, name=f'key{i}')
    lamp(root, True, (0.16, -0.02, -0.128))
    box(root, (0.16, 0.004, 0.012), (0, -0.016, H / 2 - 0.022), m=YELLOW(), bev=0.001, name='hazard')


STORY_ITEMS = {
    # id: (builder, family, turn about the vertical axis in degrees, camera elevation in degrees)
    'doc_paper': (build_doc_paper, 'doc', 0, 42),
    'doc_notebook': (build_doc_notebook, 'doc', -24, 38),
    'doc_folder': (build_doc_folder, 'doc', 8, 42),
    'doc_classified': (build_doc_classified, 'doc', -10, 42),
    'doc_clipboard': (build_doc_clipboard, 'doc', 10, 42),
    'doc_envelope': (build_doc_envelope, 'doc', -12, 42),
    'doc_newspaper': (build_doc_newspaper, 'doc', 14, 42),
    'doc_recorder': (build_doc_recorder, 'doc', -18, 36),
    'doc_tablet': (build_doc_tablet, 'doc', 12, 42),
    'artifact_idol': (build_artifact_idol, 'artifact', -14, 14),
    'artifact_orb': (build_artifact_orb, 'artifact', 0, 14),
    'artifact_crystal': (build_artifact_crystal, 'artifact', 0, 16),
    'artifact_tablet': (build_artifact_tablet, 'artifact', -16, 12),
    'artifact_skull': (build_artifact_skull, 'artifact', -14, 16),
    'artifact_amulet': (build_artifact_amulet, 'artifact', 0, 46),
    'artifact_chip': (build_artifact_chip, 'artifact', 24, 40),
    'artifact_device': (build_artifact_device, 'artifact', 0, 18),
}
STORY_WALL = {'wall_terminal': build_wall_terminal}
STORY_DECOR = {'terminal_console': (build_terminal_console, -24, 12)}
FAMILIES = {
    # Words that pick a whole family: npm run art:models -- doc (or artifact, terminal)
    'doc': ('doc', 'docs', 'document', 'documents'),
    'artifact': ('artifact', 'artifacts'),
    'terminal': ('terminal', 'terminals'),
}


def wanted(item_id, family):
    """No list given, the item's own id, or a word for its family."""
    return not ONLY or item_id in ONLY or any(w in ONLY for w in FAMILIES[family])


# --------------------------------------------------------------------- environment packs (0.8)
# Props for four environment packs (industrial, military, sci-fi, horror: an abandoned
# hospital), five lights, more pickups and two wall stations. Built and drawn like the
# decorations, pickups and switches above: simple shapes, our own materials, 1 m in
# Blender = 1 map unit. Each prop's packs, search tags, size and glow are listed in
# tools/art/sprites.py, which writes them into sprites.json.


def torus(parent, R_, r, loc=(0, 0, 0), rot=(0, 0, 0), m=None, seg=32, seg2=10, name='torus'):
    """A ring lying in local XY: R_ to the middle of the tube, r the tube's radius."""
    bm = bmesh.new()
    rings = []
    for i in range(seg):
        a = i / seg * math.tau
        rings.append([bm.verts.new(((R_ + r * math.cos(j / seg2 * math.tau)) * math.cos(a), (R_ + r * math.cos(j / seg2 * math.tau)) * math.sin(a), r * math.sin(j / seg2 * math.tau))) for j in range(seg2)])
    for i in range(seg):
        p, q = rings[i], rings[(i + 1) % seg]
        for j in range(seg2):
            k = (j + 1) % seg2
            bm.faces.new((p[j], q[j], q[k], p[k])).smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(name, me, m, parent, loc, rot)


def dome(parent, r, loc=(0, 0, 0), scale=(1, 1, 1), m=None, name='dome'):
    """The top half of a sphere, open underneath."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=r)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-5], context='VERTS')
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


def see_through(name, color, cover, emit=None, strength=0.0, rough=0.1):
    """Glass, frost or liquid: `cover` of what is seen comes from the surface, the rest from what is behind it."""
    if name in MATS:
        return MATS[name]
    m = mat(name, color, 0.0, rough, emit=emit, strength=strength)
    nt = m.node_tree
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    clear = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    mix.inputs[0].default_value = cover
    nt.links.new(clear.outputs[0], mix.inputs[1])
    nt.links.new(bsdf.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])
    return m


def glow(name, color, strength):
    """A material that gives off light (bulbs, flames, screens)."""
    return mat(name, color, 0.0, 0.3, emit=color, strength=strength)


def angle_iron(parent, a, b, w, t, m, roll=0, name='angle'):
    """A steel angle (an L section, flanges w wide and t thick) from a to b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    e = empty(name, parent, (a + b) / 2)
    e.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    s = empty(f'{name}_roll', e, (0, 0, 0), (0, 0, roll))
    box(s, (w, t, d.length), (w / 2 - t / 2, 0, 0), m=m, bev=0.002, name=f'{name}_a')
    box(s, (t, w - t, d.length - 0.002), (0, w / 2, 0), m=m, bev=0.002, name=f'{name}_b')
    return e


def front_plate(parent, pts, thick, loc, m, name='plate'):
    """A flat outline [(x, z), ...] standing up and facing -Y: its back at loc, `thick` deep."""
    area = sum(x0 * z1 - x1 * z0 for (x0, z0), (x1, z1) in zip(pts, pts[1:] + pts[:1]))
    return slab(parent, pts if area > 0 else list(reversed(pts)), thick, loc, (90, 0, 0), m=m, name=name)


def clip_x(pts, lo, hi):
    """A polygon cut to lo <= x <= hi."""
    def cut(poly, inside, edge):
        out = []
        for i, p in enumerate(poly):
            q = poly[(i + 1) % len(poly)]
            if inside(p):
                out.append(p)
            if inside(p) != inside(q):
                t = (edge - p[0]) / (q[0] - p[0])
                out.append((edge, p[1] + t * (q[1] - p[1])))
        return out
    pts = cut(pts, lambda p: p[0] >= lo, lo)
    pts = cut(pts, lambda p: p[0] <= hi, hi) if pts else pts
    clean = []
    for p in pts:
        if not clean or abs(p[0] - clean[-1][0]) + abs(p[1] - clean[-1][1]) > 1e-6:
            clean.append(p)
    if len(clean) > 1 and abs(clean[0][0] - clean[-1][0]) + abs(clean[0][1] - clean[-1][1]) < 1e-6:
        clean.pop()
    return clean


def hazard_band(parent, x0, x1, z0, h, y, name='hazard'):
    """Yellow and black diagonal stripes on a face that looks along -Y (its surface at y)."""
    black = mat('hazard_black', (0.02, 0.02, 0.022), 0.2, 0.6)
    box(parent, (x1 - x0, 0.004, h), ((x0 + x1) / 2, y - 0.002, z0 + h / 2), m=black, bev=0, name=f'{name}_black')
    w, x, k = h * 0.75, x0 - h, 0
    while x < x1:
        pts = clip_x([(x, 0), (x + w, 0), (x + w + h, h), (x + h, h)], x0, x1)
        if len(pts) >= 3:
            front_plate(parent, pts, 0.002, (0, y - 0.004, z0), YELLOW(), name=f'{name}{k}')
        x += 2 * w
        k += 1


def handwheel(parent, R_, loc, m, name='wheel'):
    """A valve handwheel facing -Y: a rim, three spokes and a hub."""
    w = empty(name, parent, loc)
    torus(w, R_, R_ * 0.17, (0, 0, 0), (90, 0, 0), m=m, seg=28, seg2=8, name=f'{name}_rim')
    for k in range(3):
        a = k / 3 * math.tau + R(90)
        rod(w, (0, 0, 0), (math.cos(a) * R_, 0, math.sin(a) * R_), R_ * 0.12, m=m, seg=8, name=f'{name}_spoke{k}')
    cyl(w, R_ * 0.26, R_ * 0.45, (0, 0, 0), m=m, seg=12, axis='Y', name=f'{name}_hub')
    return w


def marks(parent, x0, top, width, rows, m, seed, y, h=0.008, name='marks'):
    """Made-up stencilled marks on a face that looks along -Y (nothing can be read)."""
    writing(parent, x0, top, width, rows, h * 1.9, h, m, seed, depth=y, upright=True, words=(0.012, 0.032), gap=(0.008, 0.012), last=0.6, name=name)


# ---- industrial


def build_deco_generator(root):
    """A diesel generator on a skid: louvred yellow canopy, radiator grille, control panel, exhaust."""
    yellow = mat('gen_yellow', (0.6, 0.37, 0.03), 0.3, 0.45)
    yellow_dark = mat('gen_yellow_dark', (0.36, 0.21, 0.02), 0.3, 0.5)
    steel = mat('gen_steel', (0.05, 0.055, 0.06), 0.6, 0.5)
    grille = mat('gen_grille', (0.02, 0.02, 0.022), 0.4, 0.6)
    L, W, H0, H1 = 0.74, 0.34, 0.12, 0.44
    for sy in (-1, 1):
        box(root, (L + 0.06, 0.045, 0.05), (0, sy * (W / 2 - 0.012), 0.025), m=steel, bev=0.004, name=f'skid{sy}')
    box(root, (L - 0.02, W - 0.05, 0.07), (0, 0, 0.085), m=steel, bev=0.008, name='tank')
    cyl(root, 0.022, 0.03, (-0.24, -0.07, 0.125), m=yellow_dark, seg=14, axis='Z', bev=0.003, name='fuel_cap')
    box(root, (L - 0.06, W - 0.02, H1 - H0), (0.02, 0, (H0 + H1) / 2), m=yellow, bev=0.012, name='housing')
    box(root, (L - 0.04, W + 0.01, 0.025), (0.02, 0, H1 + 0.01), m=yellow_dark, bev=0.008, name='roof')
    fy = -(W - 0.02) / 2
    for k, x0 in enumerate((-0.19, 0.03)):
        box(root, (0.19, 0.008, 0.23), (x0, fy - 0.003, 0.29), m=yellow_dark, bev=0.004, name=f'door{k}')
        for i in range(6):
            box(root, (0.16, 0.014, 0.012), (x0, fy - 0.009, 0.205 + i * 0.033), (-35, 0, 0), grille, bev=0, name=f'louvre{k}{i}')
        box(root, (0.012, 0.012, 0.04), (x0 + 0.08, fy - 0.01, 0.3), m=steel, bev=0.003, name=f'latch{k}')
    panel = empty('panel', root, (0.25, fy - 0.014, 0.3))
    box(panel, (0.13, 0.022, 0.2), m=steel, bev=0.006, name='panel')
    face = mat('gauge_face', (0.8, 0.78, 0.7), 0.0, 0.4)
    for k, x in enumerate((-0.032, 0.032)):
        cyl(panel, 0.024, 0.01, (x, -0.013, 0.05), m=face, seg=20, name=f'gauge{k}')
        box(panel, (0.004, 0.004, 0.02), (x + 0.004, -0.019, 0.054), (0, 35 - 70 * k, 0), STRAP(), bev=0, name=f'needle{k}')
    cyl(panel, 0.02, 0.018, (-0.025, -0.016, -0.045), m=mat('stop_red', (0.6, 0.03, 0.02), 0.1, 0.35), seg=16, bev=0.004, name='stop')
    ball(panel, 0.011, (0.035, -0.012, -0.04), m=glow('gen_lamp', (0.2, 1.0, 0.3), 5.0), name='lamp')
    ex = -L / 2 + 0.03
    box(root, (0.05, W - 0.02, 0.31), (ex, 0, 0.28), m=yellow_dark, bev=0.008, name='rad_frame')
    for i in range(8):
        box(root, (0.014, W - 0.08, 0.014), (ex - 0.027, 0, 0.165 + i * 0.033), m=grille, bev=0, name=f'rad_slat{i}')
    cyl(root, 0.042, 0.26, (0.1, 0.06, H1 + 0.065), m=steel, seg=20, axis='X', bev=0.004, name='silencer')
    for x in (0.0, 0.2):
        box(root, (0.02, 0.06, 0.04), (x, 0.06, H1 + 0.03), m=steel, bev=0.003, name=f'silencer_foot{x}')
    cyl(root, 0.02, 0.15, (0.24, 0.06, H1 + 0.13), m=steel, seg=14, axis='Z', name='stack')
    cyl(root, 0.03, 0.01, (0.245, 0.06, H1 + 0.21), (0, -25, 0), steel, seg=14, axis='Z', name='rain_cap')
    for x in (-0.26, 0.32):
        torus(root, 0.022, 0.007, (x, 0, H1 + 0.045), (90, 0, 0), m=steel, seg=16, seg2=6, name=f'eye{x}')
    hazard_band(root, -0.32, 0.38, 0.125, 0.032, fy - 0.001, 'gen_hazard')
    cable = mat('cable_black', (0.02, 0.02, 0.02), 0.0, 0.5)
    rod(root, (0.29, fy - 0.03, 0.2), (0.33, fy - 0.07, 0.05), 0.012, m=cable, name='cable0')
    rod(root, (0.33, fy - 0.07, 0.05), (0.39, fy - 0.1, 0.012), 0.012, m=cable, name='cable1')


def build_deco_pipes(root):
    """A cluster of pipes rising to the ceiling: flanged joints, two red handwheel valves, a gauge."""
    green = mat('pipe_green', (0.06, 0.17, 0.09), 0.35, 0.45)
    grey = mat('pipe_grey', (0.24, 0.25, 0.26), 0.55, 0.4)
    rusty = mat('pipe_rust', (0.27, 0.1, 0.035), 0.3, 0.75)
    steel = mat('pipe_steel', (0.09, 0.095, 0.1), 0.7, 0.4)
    red = mat('valve_red', (0.55, 0.04, 0.03), 0.2, 0.4)
    concrete = mat('plinth_concrete', (0.3, 0.29, 0.27), 0.0, 0.9)
    TOP = 0.92
    box(root, (0.58, 0.26, 0.04), (0.03, 0.02, 0.02), m=concrete, bev=0.006, name='plinth')
    pipes = ((-0.15, 0.0, 0.066, green), (0.03, 0.05, 0.05, grey), (0.165, -0.01, 0.038, rusty), (0.25, 0.07, 0.022, steel))
    for k, (x, y, r, m) in enumerate(pipes):
        cyl(root, r, TOP - 0.04, (x, y, 0.04 + (TOP - 0.04) / 2), m=m, seg=24, axis='Z', name=f'pipe{k}')
        cyl(root, r + 0.014, 0.03, (x, y, 0.055), m=steel, seg=24, axis='Z', bev=0.003, name=f'foot{k}')
    for k, z in ((0, 0.64), (1, 0.28), (2, 0.74), (0, 0.16)):
        x, y, r, m = pipes[k]
        for dz in (-0.013, 0.013):
            cyl(root, r + 0.016, 0.024, (x, y, z + dz), m=m, seg=24, axis='Z', bev=0.004, name=f'flange{k}{z}{dz}')
    # A gate valve on the big pipe, its red handwheel turned to the front.
    x, y, r, _ = pipes[0]
    box(root, (0.11, 0.1, 0.1), (x, y - 0.02, 0.4), m=steel, bev=0.02, name='valve_body')
    cyl(root, 0.012, 0.08, (x, y - 0.1, 0.4), m=steel, seg=10, axis='Y', name='valve_stem')
    handwheel(root, 0.06, (x, y - 0.14, 0.4), red, 'wheel0')
    # A ball valve on the grey pipe.
    x, y, r, _ = pipes[1]
    ball(root, 0.062, (x, y - 0.01, 0.52), scale=(1, 1, 1.1), m=steel, name='valve2_body')
    cyl(root, 0.01, 0.07, (x, y - 0.08, 0.52), m=steel, seg=10, axis='Y', name='valve2_stem')
    handwheel(root, 0.042, (x, y - 0.115, 0.52), red, 'wheel1')
    # A crossover from the rusty pipe into the grey one, near the top.
    cyl(root, 0.028, 0.15, (0.1, 0.02, 0.82), m=grey, seg=18, axis='X', name='cross')
    for x in (0.03, 0.165):
        ball(root, 0.036, (x, 0.02, 0.82), m=grey, name=f'tee{x}')
    # A pressure gauge on the thin pipe.
    x, y, r, _ = pipes[3]
    cyl(root, 0.01, 0.05, (x, y - 0.04, 0.44), m=steel, seg=10, axis='Y', name='gauge_stub')
    cyl(root, 0.04, 0.025, (x, y - 0.07, 0.44), m=steel, seg=24, axis='Y', bev=0.004, name='gauge_case')
    cyl(root, 0.033, 0.004, (x, y - 0.084, 0.44), m=mat('gauge_face', (0.8, 0.78, 0.7), 0.0, 0.4), seg=24, axis='Y', name='gauge_face')
    box(root, (0.004, 0.003, 0.028), (x + 0.006, y - 0.088, 0.448), (0, 40, 0), STRAP(), bev=0, name='gauge_needle')
    # Paint bands, a bracket holding the pipes, rust running from the joints.
    x, y, r, _ = pipes[0]
    cyl(root, r + 0.002, 0.05, (x, y, 0.27), m=YELLOW(), seg=24, axis='Z', name='band')
    cyl(root, r + 0.002, 0.03, (x, y, 0.75), m=YELLOW(), seg=24, axis='Z', name='band2')
    box(root, (0.5, 0.03, 0.04), (0.05, 0.1, 0.88), m=steel, bev=0.004, name='bracket')
    rust = mat('rust', (0.22, 0.07, 0.02), 0.2, 0.9)
    for x, z, ln in ((0.165, 0.66, 0.1), (0.03, 0.2, 0.07), (-0.13, 0.56, 0.06)):
        box(root, (0.012, 0.004, ln), (x, -0.07 if x < 0 else -0.045 + (0.02 if x > 0.1 else 0), z), m=rust, bev=0, name=f'rust{x}')


def gas_bottle(parent, loc, body, shoulder, name):
    """A tall gas cylinder: painted body, coloured shoulder, a valve under a steel cap."""
    r, h = 0.056, 0.5
    x, y, z = loc
    brass = BRASS()
    steel = mat('bottle_cap', (0.2, 0.21, 0.22), 0.8, 0.35)
    cyl(parent, r, h, (x, y, z + h / 2), m=body, seg=28, axis='Z', name=f'{name}_body')
    cyl(parent, r + 0.003, 0.025, (x, y, z + 0.0125), m=steel, seg=28, axis='Z', name=f'{name}_foot')
    dome(parent, r, (x, y, z + h), scale=(1, 1, 0.7), m=shoulder, name=f'{name}_shoulder')
    cyl(parent, r + 0.002, 0.03, (x, y, z + h - 0.03), m=shoulder, seg=28, axis='Z', name=f'{name}_band')
    cyl(parent, 0.018, 0.03, (x, y, z + h + 0.045), m=brass, seg=12, axis='Z', name=f'{name}_neck')
    cyl(parent, 0.03, 0.06, (x, y, z + h + 0.085), m=steel, r2=0.026, seg=20, axis='Z', bev=0.004, name=f'{name}_cap')
    box(parent, (0.04, 0.008, 0.06), (x, y - r - 0.001, z + h * 0.7), m=mat('bottle_label', (0.75, 0.74, 0.7), 0.0, 0.6), bev=0.002, name=f'{name}_label')


def build_deco_gas_tanks(root):
    """Three gas cylinders chained in a steel rack, a flammable diamond on its kick plate."""
    rack = mat('rack_blue', (0.08, 0.12, 0.18), 0.5, 0.45)
    dark = mat('rack_dark', (0.03, 0.03, 0.035), 0.5, 0.5)
    box(root, (0.48, 0.2, 0.03), (0, 0.02, 0.015), m=rack, bev=0.005, name='floor')
    box(root, (0.48, 0.012, 0.07), (0, -0.075, 0.035), m=rack, bev=0.003, name='kick')
    for sx in (-1, 1):
        box(root, (0.03, 0.03, 0.56), (sx * 0.225, 0.1, 0.28), m=rack, bev=0.004, name=f'post{sx}')
        box(root, (0.03, 0.16, 0.025), (sx * 0.225, 0.03, 0.4), m=rack, bev=0.003, name=f'arm{sx}')
    box(root, (0.48, 0.025, 0.03), (0, 0.1, 0.55), m=rack, bev=0.004, name='top_rail')
    box(root, (0.48, 0.025, 0.03), (0, 0.1, 0.2), m=rack, bev=0.004, name='low_rail')
    colours = (((0.04, 0.2, 0.08), (0.75, 0.74, 0.7)), ((0.12, 0.14, 0.17), (0.65, 0.48, 0.04)), ((0.38, 0.05, 0.035), (0.38, 0.05, 0.035)))
    for k, (x, (b, s)) in enumerate(zip((-0.142, 0.0, 0.142), colours)):
        gas_bottle(root, (x, 0.03, 0.03), mat(f'bottle_body{k}', b, 0.3, 0.4), mat(f'bottle_shoulder{k}', s, 0.3, 0.4), f'bottle{k}')
    # The chain across the front, at the height of the arms.
    for i in range(16):
        x = -0.21 + i * 0.028
        torus(root, 0.011, 0.0045, (x, -0.035, 0.4 - 0.012 * math.sin(i / 15 * math.pi)), (0, 0, 0) if i % 2 else (90, 0, 0), m=dark, seg=12, seg2=6, name=f'link{i}')
    d = empty('diamond', root, (0.16, -0.0815, 0.035), (0, 45, 0))
    box(d, (0.036, 0.004, 0.036), m=mat('sign_white', (0.8, 0.8, 0.77), 0.0, 0.5), bev=0.002, name='diamond_white')
    box(d, (0.03, 0.006, 0.03), m=mat('sign_red', (0.62, 0.04, 0.03), 0.0, 0.5), bev=0.001, name='diamond_red')


def build_deco_workbench(root):
    """A heavy workbench: wooden top on steel legs, a vice, a pegboard of tools, a toolbox."""
    top = mat('bench_top', (0.36, 0.22, 0.1), 0.0, 0.6, spec=0.25)
    edge = mat('bench_edge', (0.24, 0.14, 0.06), 0.0, 0.6, spec=0.25)
    leg = mat('bench_leg', (0.1, 0.16, 0.18), 0.55, 0.45)
    board = mat('pegboard', (0.48, 0.36, 0.2), 0.0, 0.85, spec=0.2)
    steel = STEEL()
    W, D, TZ = 0.72, 0.3, 0.4
    box(root, (W, D, 0.04), (0, 0, TZ - 0.02), m=top, bev=0.005, name='top')
    box(root, (W + 0.004, 0.012, 0.042), (0, -D / 2, TZ - 0.02), m=edge, bev=0.003, name='top_edge')
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(root, (0.035, 0.035, TZ - 0.04), (sx * (W / 2 - 0.04), sy * (D / 2 - 0.035), (TZ - 0.04) / 2), m=leg, bev=0.003, name=f'leg{sx}{sy}')
        box(root, (0.025, D - 0.08, 0.025), (sx * (W / 2 - 0.04), 0, 0.09), m=leg, bev=0.003, name=f'brace{sx}')
    box(root, (W - 0.06, D - 0.04, 0.02), (0, 0, 0.11), m=edge, bev=0.003, name='shelf')
    # Pegboard at the back with tools hanging on it.
    box(root, (W - 0.02, 0.014, 0.34), (0, D / 2 - 0.01, TZ + 0.17), m=board, bev=0.003, name='pegboard')
    box(root, (W, 0.02, 0.025), (0, D / 2 - 0.01, TZ + 0.34), m=edge, bev=0.003, name='peg_top')
    for sx in (-1, 1):
        box(root, (0.025, 0.025, 0.36), (sx * (W / 2 - 0.0125), D / 2 - 0.01, TZ + 0.17), m=leg, bev=0.003, name=f'peg_post{sx}')
    py = D / 2 - 0.022
    wood = WOOD()
    # A hammer, two spanners, a saw and pliers.
    box(root, (0.016, 0.012, 0.13), (-0.27, py, TZ + 0.15), m=wood, bev=0.004, name='hammer_handle')
    box(root, (0.07, 0.02, 0.026), (-0.27, py - 0.004, TZ + 0.225), m=GUNMETAL(), bev=0.004, name='hammer_head')
    for k, (x, ln) in enumerate(((-0.19, 0.15), (-0.15, 0.12))):
        box(root, (0.014, 0.006, ln), (x, py, TZ + 0.24 - ln / 2), m=steel, bev=0.002, name=f'spanner{k}')
        for dz in (0, -ln):
            box(root, (0.032, 0.006, 0.022), (x, py, TZ + 0.24 + dz), m=steel, bev=0.004, name=f'spanner_end{k}{dz}')
    saw = empty('saw', root, (0.02, py, TZ + 0.2))
    front_plate(saw, [(-0.12, -0.03), (0.08, -0.05), (0.08, 0.035), (-0.12, 0.02)], 0.004, (0, 0.002, 0), steel, name='saw_blade')
    box(saw, (0.06, 0.012, 0.075), (0.1, 0, -0.008), m=WOOD_DARK(), bev=0.01, name='saw_handle')
    plier = empty('pliers', root, (0.22, py, TZ + 0.16))
    red_grip = mat('grip_red', (0.5, 0.04, 0.03), 0.0, 0.5)
    for k, a in enumerate((-12, 12)):
        box(plier, (0.012, 0.006, 0.1), (math.sin(R(a)) * 0.04, 0, 0), (0, a, 0), red_grip, bev=0.003, name=f'plier_grip{k}')
    box(plier, (0.02, 0.008, 0.045), (0, 0, 0.065), m=steel, bev=0.004, name='plier_jaw')
    # A coil of hose on a hook.
    torus(root, 0.045, 0.011, (0.3, py - 0.01, TZ + 0.2), (90, 0, 0), m=mat('hose_green', (0.05, 0.22, 0.06), 0.0, 0.5), seg=24, seg2=8, name='hose')
    # The vice clamped to the front right corner.
    vb = mat('vice_blue', (0.08, 0.16, 0.26), 0.5, 0.4)
    vice = empty('vice', root, (0.25, -D / 2 + 0.06, TZ))
    box(vice, (0.09, 0.09, 0.02), (0, 0.01, 0.01), m=vb, bev=0.004, name='vice_base')
    box(vice, (0.075, 0.05, 0.06), (0, 0.03, 0.045), m=vb, bev=0.008, name='vice_back')
    box(vice, (0.075, 0.04, 0.05), (0, -0.045, 0.05), m=vb, bev=0.008, name='vice_front')
    for y in (0.003, -0.022):
        box(vice, (0.08, 0.008, 0.02), (0, y, 0.085), m=steel, bev=0.002, name=f'vice_jaw{y}')
    cyl(vice, 0.008, 0.07, (0, -0.09, 0.04), m=steel, seg=10, axis='Y', name='vice_screw')
    cyl(vice, 0.006, 0.09, (0, -0.125, 0.04), m=steel, seg=10, axis='X', name='vice_bar')
    for sx in (-1, 1):
        ball(vice, 0.01, (sx * 0.045, -0.125, 0.04), m=steel, name=f'vice_knob{sx}')
    # A red toolbox on the bench and paint tins on the shelf.
    tb = mat('toolbox_red', (0.5, 0.04, 0.03), 0.4, 0.35)
    box(root, (0.18, 0.09, 0.07), (-0.2, -0.02, TZ + 0.035), (0, 0, 8), tb, bev=0.006, name='toolbox')
    box(root, (0.08, 0.016, 0.016), (-0.2, -0.02, TZ + 0.085), (0, 0, 8), STRAP(), bev=0.005, name='toolbox_handle')
    tin = mat('paint_tin', (0.5, 0.5, 0.48), 0.8, 0.35)
    for k, x in enumerate((-0.22, -0.13)):
        cyl(root, 0.04, 0.07, (x, -0.02, 0.155), m=tin, seg=20, axis='Z', name=f'tin{k}')
        cyl(root, 0.041, 0.025, (x, -0.02, 0.15), m=mat(f'tin_label{k}', ((0.1, 0.25, 0.5), (0.6, 0.3, 0.05))[k], 0.0, 0.6), seg=20, axis='Z', name=f'tin_label{k}')
    box(root, (0.2, 0.16, 0.09), (0.15, 0.02, 0.165), m=mat('carton_a', (0.42, 0.28, 0.14), 0.0, 0.9, spec=0.2), bev=0.004, name='box')


def build_deco_oil_drum(root):
    """A black oil drum with an orange band, a hand pump in the bung, drips and a spill."""
    body = mat('oil_black', (0.025, 0.027, 0.03), 0.5, 0.32)
    band = mat('oil_band', (0.055, 0.058, 0.06), 0.55, 0.38)
    lid = mat('oil_lid', (0.035, 0.035, 0.038), 0.5, 0.4)
    r, h = drum(root, body, band, lid, 'oil')
    stripe = mat('oil_stripe', (0.68, 0.3, 0.03), 0.2, 0.5)
    cyl(root, r + 0.0015, 0.06, (0, 0, 0.2), m=stripe, seg=32, axis='Z', name='stripe')
    box(root, (0.085, 0.006, 0.045), (0.0, -r - 0.002, 0.2), m=mat('drum_label', (0.55, 0.55, 0.5), 0.0, 0.6), bev=0.002, name='label')
    marks(root, -0.035, 0.212, 0.07, 3, STRAP(), 61, -r - 0.0055, h=0.005, name='label_marks')
    # Hand pump: a red barrel in the big bung, a lever and a spout.
    pump = mat('pump_red', (0.48, 0.05, 0.03), 0.4, 0.4)
    cyl(root, 0.022, 0.12, (0.06, 0.035, h + 0.06), m=pump, seg=16, axis='Z', name='pump')
    cyl(root, 0.026, 0.015, (0.06, 0.035, h + 0.125), m=GUNMETAL(), seg=16, axis='Z', name='pump_cap')
    rod(root, (0.06, 0.035, h + 0.13), (-0.04, 0.0, h + 0.18), 0.008, m=GUNMETAL(), name='lever')
    ball(root, 0.014, (-0.04, 0.0, h + 0.18), m=STRAP(), name='lever_grip')
    rod(root, (0.06, 0.02, h + 0.1), (0.06, -0.06, h + 0.07), 0.01, m=pump, name='spout')
    # Oil running down the front and a spill on the floor.
    oil = mat('oil_wet', (0.004, 0.004, 0.005), 0.0, 0.05)
    for k, (a, top, ln, w) in enumerate(((-96, h, 0.2, 0.02), (-78, h, 0.12, 0.016), (-112, h - 0.1, 0.1, 0.016))):
        x, y = math.cos(R(a)) * (r + 0.003), math.sin(R(a)) * (r + 0.003)
        e = empty(f'oil_drip{k}', root, (x, y, top - ln / 2), (0, 0, a + 90))
        ball(e, ln / 2, (0, 0, 0), scale=(w / ln * 2, 0.08, 1.0), m=oil, name=f'oil_drip{k}')
    ball(root, 1.0, (0.03, -0.11, 0.0), scale=(0.2, 0.1, 0.004), m=oil, name='spill')


def build_deco_electric_cabinet(root):
    """A grey switchgear cabinet: two doors, a high-voltage sign, lamps, louvres, conduits to the ceiling."""
    grey = mat('elec_grey', (0.33, 0.35, 0.34), 0.45, 0.45)
    grey_dark = mat('elec_grey_dark', (0.17, 0.18, 0.18), 0.45, 0.5)
    black = mat('elec_black', (0.02, 0.02, 0.022), 0.3, 0.6)
    W, D, H = 0.46, 0.2, 0.78
    box(root, (W - 0.02, D - 0.02, 0.05), (0, 0, 0.025), m=black, bev=0.004, name='plinth')
    box(root, (W, D, H - 0.05), (0, 0, 0.05 + (H - 0.05) / 2), m=grey, bev=0.006, name='body')
    box(root, (W + 0.03, D + 0.04, 0.02), (0, -0.005, H + 0.01), m=grey_dark, bev=0.005, name='hood')
    fy = -D / 2
    for k, sx in enumerate((-1, 1)):
        x = sx * (W / 4 - 0.002)
        box(root, (W / 2 - 0.02, 0.008, H - 0.12), (x, fy - 0.004, 0.06 + (H - 0.12) / 2 + 0.01), m=grey, bev=0.004, name=f'door{k}')
        box(root, (0.016, 0.018, 0.07), (sx * 0.035, fy - 0.012, 0.42), m=chrome_mat(), bev=0.005, name=f'handle{k}')
        for i in range(4):
            box(root, (0.13, 0.012, 0.012), (x, fy - 0.01, 0.12 + i * 0.026), (-30, 0, 0), black, bev=0, name=f'louvre{k}{i}')
    # A high-voltage warning: a yellow triangle with a black border and a lightning bolt.
    sign = empty('sign', root, (-W / 4, fy - 0.009, 0.6))
    s = 0.11
    front_plate(sign, [(-s / 2, -s * 0.43), (s / 2, -s * 0.43), (0, s * 0.5)], 0.002, (0, 0, 0), black, name='sign_border')
    s2 = s * 0.78
    front_plate(sign, [(-s2 / 2, -s2 * 0.43 + 0.004), (s2 / 2, -s2 * 0.43 + 0.004), (0, s2 * 0.5 + 0.004)], 0.002, (0, -0.002, -0.002), YELLOW(), name='sign_yellow')
    bolt = [(0.004, 0.03), (-0.012, -0.002), (0.0, -0.002), (-0.008, -0.03), (0.014, 0.006), (0.002, 0.006), (0.012, 0.03)]
    front_plate(sign, bolt, 0.002, (0, -0.004, -0.004), black, name='sign_bolt')
    # Lamps and a meter on the right door.
    for i, c in enumerate(((0.15, 1.0, 0.25), (1.0, 0.08, 0.04), (1.0, 0.6, 0.05))):
        cyl(root, 0.013, 0.012, (W / 4 - 0.06 + i * 0.04, fy - 0.012, 0.66), m=glow(f'elec_lamp{i}', c, 4.0 if i == 0 else 1.2), seg=14, axis='Y', name=f'lamp{i}')
    box(root, (0.08, 0.008, 0.06), (W / 4, fy - 0.011, 0.57), m=black, bev=0.003, name='meter')
    box(root, (0.066, 0.004, 0.044), (W / 4, fy - 0.015, 0.572), m=mat('gauge_face', (0.8, 0.78, 0.7), 0.0, 0.4), bev=0.002, name='meter_face')
    box(root, (0.004, 0.003, 0.03), (W / 4 + 0.006, fy - 0.018, 0.575), (0, 30, 0), STRAP(), bev=0, name='meter_needle')
    marks(root, W / 4 - 0.07, 0.5, 0.14, 2, black, 77, fy - 0.0085, h=0.007, name='door_marks')
    # Conduits up to the ceiling.
    for k, (x, rr) in enumerate(((-0.13, 0.025), (0.02, 0.02), (0.14, 0.03))):
        cyl(root, rr, 0.14, (x, 0.02, H + 0.07), m=grey_dark, seg=16, axis='Z', name=f'conduit{k}')
        cyl(root, rr + 0.007, 0.025, (x, 0.02, H + 0.035), m=grey, seg=16, axis='Z', bev=0.003, name=f'gland{k}')
    rust = mat('rust', (0.22, 0.07, 0.02), 0.2, 0.9)
    for x, ln in ((-0.17, 0.07), (0.08, 0.05), (0.19, 0.09)):
        box(root, (0.014, 0.004, ln), (x, fy - 0.009, 0.06 + ln / 2), m=rust, bev=0, name=f'rust{x}')


def build_deco_tool_cart(root):
    """A red rolling tool chest: six drawers, a lid with tools on top, a push handle, casters."""
    red = mat('cart_red', (0.46, 0.035, 0.025), 0.45, 0.35)
    black = mat('cart_black', (0.025, 0.025, 0.028), 0.3, 0.5)
    rubber = mat('rubber', (0.025, 0.025, 0.025), 0.0, 0.7)
    W, D, Z0, H = 0.36, 0.22, 0.06, 0.4
    box(root, (W, D, H), (0, 0, Z0 + H / 2), m=red, bev=0.008, name='body')
    box(root, (W + 0.012, D + 0.012, 0.025), (0, 0, Z0 + H + 0.012), m=black, bev=0.006, name='lid')
    box(root, (W + 0.006, D + 0.006, 0.012), (0, 0, Z0 + 0.006), m=black, bev=0.003, name='base_trim')
    dh = (H - 0.03) / 6
    for i in range(6):
        z = Z0 + 0.015 + dh * (i + 0.5)
        hh = dh - 0.008
        box(root, (W - 0.03, 0.008, hh), (0, -D / 2 - 0.003, z), m=red, bev=0.003, name=f'drawer{i}')
        box(root, (W - 0.07, 0.014, 0.01), (0, -D / 2 - 0.009, z + hh / 2 - 0.012), m=chrome_mat(), bev=0.003, name=f'pull{i}')
    # Push handle on the right side.
    for z in (Z0 + 0.1, Z0 + H - 0.05):
        cyl(root, 0.009, 0.05, (W / 2 + 0.025, 0, z), m=chrome_mat(), seg=10, axis='X', name=f'handle_arm{z}')
    cyl(root, 0.012, H - 0.15 + 0.024, (W / 2 + 0.05, 0, Z0 + 0.05 + (H - 0.15) / 2 + 0.025), m=chrome_mat(), seg=12, axis='Z', name='handle')
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (W / 2 - 0.04), sy * (D / 2 - 0.04)
            box(root, (0.03, 0.03, 0.02), (x, y, Z0 - 0.01), m=black, bev=0.003, name=f'fork{sx}{sy}')
            cyl(root, 0.025, 0.02, (x, y, 0.025), m=rubber, seg=16, axis='X', name=f'caster{sx}{sy}')
    # On the lid: a big spanner and a spray can.
    tz = Z0 + H + 0.025
    box(root, (0.18, 0.02, 0.008), (-0.03, -0.02, tz + 0.004), (0, 0, 12), STEEL(), bev=0.002, name='spanner')
    can = mat('spray_can', (0.1, 0.25, 0.55), 0.6, 0.35)
    cyl(root, 0.025, 0.1, (0.11, 0.03, tz + 0.05), m=can, seg=16, axis='Z', name='can')
    cyl(root, 0.018, 0.02, (0.11, 0.03, tz + 0.11), m=mat('can_cap', (0.8, 0.8, 0.78), 0.0, 0.4), seg=16, axis='Z', name='can_cap')
    box(root, (0.1, 0.06, 0.012), (-0.08, 0.04, tz + 0.006), (0, 0, -20), mat('rag', (0.45, 0.42, 0.33), 0.0, 1.0), bev=0.006, name='rag')


def build_deco_pallet_boxes(root):
    """A wooden pallet stacked with taped cardboard boxes, held by two black straps."""
    import random
    rnd = random.Random(8)
    pine = mat('pallet_pine', (0.46, 0.32, 0.16), 0.0, 0.8, spec=0.2)
    pine_dark = mat('pallet_pine_dark', (0.28, 0.18, 0.08), 0.0, 0.85, spec=0.2)
    cards = [mat('carton_a', (0.42, 0.28, 0.14), 0.0, 0.9, spec=0.2), mat('carton_b', (0.35, 0.23, 0.11), 0.0, 0.9, spec=0.2)]
    tape = mat('carton_tape', (0.58, 0.45, 0.26), 0.0, 0.45)
    label = mat('carton_label', (0.75, 0.74, 0.7), 0.0, 0.6)
    PX, PY = 0.56, 0.46
    for k, y in enumerate((-PY / 2 + 0.03, 0, PY / 2 - 0.03)):
        box(root, (PX, 0.06, 0.05), (0, y, 0.025), m=pine_dark, bev=0.003, name=f'stringer{k}')
    for i in range(6):
        x = -PX / 2 + 0.04 + i * (PX - 0.08) / 5
        box(root, (0.075, PY, 0.016), (x, 0, 0.058), m=pine, bev=0.003, name=f'deck{i}')
    z = 0.066
    k = 0

    def carton(loc, size, rot, label_on=True):
        nonlocal k
        c = empty(f'carton{k}', root, loc, (0, 0, rot))
        box(c, size, (0, 0, size[2] / 2), m=cards[k % 2], bev=0.004, name=f'carton{k}')
        box(c, (0.05, size[1] + 0.002, 0.004), (0, 0, size[2]), m=tape, bev=0, name=f'tape{k}')
        box(c, (0.05, 0.004, 0.04), (0, -size[1] / 2 - 0.001, size[2] - 0.02), m=tape, bev=0, name=f'tape_front{k}')
        if label_on:
            box(c, (0.07, 0.004, 0.045), (size[0] * 0.22, -size[1] / 2 - 0.001, size[2] * 0.45), m=label, bev=0.001, name=f'label{k}')
            marks(c, size[0] * 0.22 - 0.028, size[2] * 0.45 + 0.012, 0.056, 3, STRAP(), 30 + k, -size[1] / 2 - 0.0032, h=0.005, name=f'label_marks{k}')
        k += 1

    for sx in (-1, 1):
        for sy in (-1, 1):
            carton((sx * 0.138, sy * 0.112, z), (0.27, 0.22, 0.16), rnd.uniform(-2, 2), label_on=sy < 0 and sx > 0)
    z += 0.16
    for sx in (-1, 1):
        carton((sx * 0.138, 0.0, z), (0.265, 0.43, 0.15), rnd.uniform(-2, 2), label_on=sx < 0)
    z += 0.15
    carton((-0.03, 0.02, z), (0.3, 0.26, 0.13), 9)
    strap = mat('strap_black', (0.02, 0.02, 0.02), 0.0, 0.45)
    for x in (-0.15, 0.13):
        box(root, (0.014, 0.004, 0.32), (x, -0.224, 0.066 + 0.155), m=strap, bev=0, name=f'strap{x}')
        box(root, (0.014, 0.46, 0.004), (x, -0.003, 0.066 + 0.31 + 0.002), m=strap, bev=0, name=f'strap_top{x}')


# ---- military


def rifle(parent, loc, wood, name, lean=0):
    """A rifle standing on its butt, side on to the front, muzzle up (leaning back by lean degrees)."""
    stock = mat('rack_wood', (0.36, 0.16, 0.06), 0.0, 0.45) if wood else POLY()
    metal = GUNMETAL()
    r = empty(name, parent, loc, (-lean, -3, 0))
    p = empty(f'{name}_side', r, (0, 0, 0), (0, 0, 90))  # local Y across the rifle, X its thickness
    prism(p, [(-0.032, 0.012), (0.026, 0.012), (0.017, 0.17), (-0.012, 0.17)], 0.026, m=stock, bev=0.004, name=f'{name}_stock')
    box(p, (0.028, 0.062, 0.014), (0, -0.003, 0.007), m=POLY(), bev=0.003, name=f'{name}_pad')
    box(p, (0.03, 0.036, 0.15), (0, 0.0, 0.245), m=metal, bev=0.004, name=f'{name}_receiver')
    box(p, (0.024, 0.024, 0.06), (0, 0.03, 0.19), (-28, 0, 0), POLY(), bev=0.004, name=f'{name}_grip')
    box(p, (0.022, 0.03, 0.085), (0, 0.042, 0.27), (12, 0, 0), POLY_LIGHT() if wood else metal, bev=0.004, name=f'{name}_mag')
    box(p, (0.03, 0.032, 0.12), (0, 0.0, 0.38), m=stock, bev=0.006, name=f'{name}_handguard')
    cyl(p, 0.008, 0.1, (0, -0.004, 0.49), m=BLUED(), seg=10, axis='Z', name=f'{name}_barrel')
    box(p, (0.006, 0.014, 0.022), (0, -0.016, 0.52), m=BLUED(), bev=0.001, name=f'{name}_sight')
    box(p, (0.006, 0.012, 0.2), (0, -0.024, 0.26), m=STRAP(), bev=0.001, name=f'{name}_sling')


def build_deco_weapon_rack(root):
    """An olive rack of four rifles against a pale back board, a chain and padlock across the front."""
    olive = mat('rack_olive', (0.14, 0.17, 0.08), 0.35, 0.55)
    olive_dark = mat('rack_olive_dark', (0.06, 0.075, 0.035), 0.35, 0.6)
    board = mat('rack_board', (0.62, 0.56, 0.4), 0.0, 0.85, spec=0.2)
    W = 0.6
    box(root, (W, 0.22, 0.05), (0, 0.0, 0.025), m=olive_dark, bev=0.004, name='base')
    box(root, (W - 0.03, 0.14, 0.04), (0, -0.01, 0.07), m=olive, bev=0.004, name='butt_tray')
    for sx in (-1, 1):
        box(root, (0.035, 0.06, 0.6), (sx * (W / 2 - 0.0175), 0.08, 0.3), m=olive, bev=0.004, name=f'side{sx}')
    box(root, (W - 0.07, 0.014, 0.48), (0, 0.1, 0.33), m=board, bev=0.003, name='board')
    box(root, (W, 0.06, 0.035), (0, 0.08, 0.6), m=olive, bev=0.004, name='top_bar')
    box(root, (W - 0.07, 0.03, 0.03), (0, 0.075, 0.5), m=olive, bev=0.003, name='rest')
    for i, x in enumerate((-0.2, -0.067, 0.067, 0.2)):
        rifle(root, (x, -0.01, 0.09), i % 2 == 0, f'rifle{i}', lean=9)
    dark = mat('chain_dark', (0.05, 0.05, 0.055), 0.8, 0.4)
    for i in range(18):
        x = -0.27 + i * 0.0318
        torus(root, 0.011, 0.0045, (x, -0.06, 0.24 - 0.03 * math.sin(i / 17 * math.pi)), (0, 0, 0) if i % 2 else (90, 0, 0), m=dark, seg=12, seg2=6, name=f'link{i}')
    lock = empty('padlock', root, (0.02, -0.065, 0.175))
    box(lock, (0.04, 0.016, 0.036), m=BRASS(), bev=0.005, name='lock_body')
    torus(lock, 0.013, 0.004, (0, 0, 0.02), (90, 0, 0), m=STEEL(), seg=14, seg2=6, name='lock_shackle')
    marks(root, -0.25, 0.034, 0.2, 1, mat('stencil_pale', (0.6, 0.6, 0.5), 0.0, 0.7), 12, -0.111, h=0.01, name='rack_marks')


def ammo_box(parent, size, loc, rot, name):
    """An olive ammunition box: lid, rope handles, latches and a yellow stencil band."""
    body = mat('ammo_box', (0.13, 0.16, 0.07), 0.15, 0.7)
    lid = mat('ammo_box_lid', (0.15, 0.185, 0.08), 0.15, 0.65)
    rope = mat('rope', (0.42, 0.34, 0.2), 0.0, 0.95)
    W, D, H = size
    b = empty(name, parent, loc, (0, 0, rot))
    box(b, (W, D, H * 0.76), (0, 0, H * 0.38), m=body, bev=0.006, name=f'{name}_body')
    box(b, (W + 0.008, D + 0.008, H * 0.24), (0, 0, H * 0.88), m=lid, bev=0.007, name=f'{name}_lid')
    for sx in (-1, 1):
        torus(b, 0.03, 0.007, (sx * (W / 2 + 0.002), 0, H * 0.52), (0, 90, 0), m=rope, seg=20, seg2=6, name=f'{name}_rope{sx}')
        box(b, (0.022, 0.012, 0.05), (sx * W * 0.3, -D / 2 - 0.006, H * 0.74), m=GUNMETAL(), bev=0.003, name=f'{name}_latch{sx}')
    box(b, (W * 0.5, 0.004, 0.018), (-W * 0.1, -D / 2 - 0.002, H * 0.42), m=YELLOW(), bev=0, name=f'{name}_band')
    marks(b, -W * 0.35, H * 0.3, W * 0.5, 1, mat('stencil_pale', (0.6, 0.6, 0.5), 0.0, 0.7), len(name), -D / 2 - 0.003, h=0.009, name=f'{name}_marks')


def build_deco_ammo_crates(root):
    """Olive ammunition boxes stacked three high, a steel ammo can on top."""
    ammo_box(root, (0.5, 0.26, 0.16), (0, 0, 0), 0, 'crate_low')
    ammo_box(root, (0.44, 0.24, 0.14), (-0.02, 0.01, 0.16), 6, 'crate_mid')
    can = mat('ammo_can', (0.12, 0.15, 0.06), 0.35, 0.55)
    top = empty('can', root, (0.06, -0.01, 0.3), (0, 0, -10))
    box(top, (0.24, 0.11, 0.15), (0, 0, 0.075), m=can, bev=0.01, name='can')
    box(top, (0.245, 0.115, 0.022), (0, 0, 0.145), m=mat('ammo_lid', (0.1, 0.12, 0.05), 0.4, 0.5), bev=0.006, name='can_lid')
    box(top, (0.17, 0.004, 0.026), (0, -0.057, 0.09), m=YELLOW(), bev=0.001, name='can_stencil')
    box(top, (0.08, 0.02, 0.012), (0, 0, 0.178), m=GUNMETAL(), bev=0.004, name='can_handle')
    for x in (-0.035, 0.035):
        box(top, (0.012, 0.02, 0.026), (x, 0, 0.164), m=GUNMETAL(), bev=0.003, name=f'can_post{x}')


def build_deco_radio_set(root):
    """A field radio on a folding table: dials, a lit display, a whip antenna, the handset, a map."""
    olive = mat('radio_olive', (0.11, 0.13, 0.06), 0.2, 0.6)
    panel = mat('radio_panel', (0.035, 0.037, 0.035), 0.3, 0.55)
    table_m = mat('field_table', (0.15, 0.16, 0.1), 0.4, 0.5)
    face = mat('gauge_face', (0.8, 0.78, 0.7), 0.0, 0.4)
    TZ = 0.32
    box(root, (0.52, 0.3, 0.02), (0, 0, TZ), m=table_m, bev=0.004, name='table_top')
    box(root, (0.5, 0.28, 0.03), (0, 0, TZ - 0.02), m=table_m, bev=0.003, name='table_apron')
    for sx in (-1, 1):
        x = sx * 0.22
        rod(root, (x, -0.12, 0.0), (x, 0.12, TZ - 0.03), 0.011, m=GUNMETAL(), name=f'leg_a{sx}')
        rod(root, (x, 0.12, 0.0), (x, -0.12, TZ - 0.03), 0.011, m=GUNMETAL(), name=f'leg_b{sx}')
    rad = empty('radio', root, (-0.06, 0.03, TZ + 0.01))
    rad.scale = (1.12, 1.12, 1.12)
    box(rad, (0.26, 0.15, 0.15), (0, 0, 0.075), m=olive, bev=0.01, name='case')
    box(rad, (0.24, 0.008, 0.13), (0, -0.076, 0.075), m=panel, bev=0.003, name='panel')
    cyl(rad, 0.032, 0.012, (-0.065, -0.083, 0.08), m=face, seg=24, axis='Y', name='dial')
    box(rad, (0.004, 0.004, 0.028), (-0.065, -0.09, 0.088), (0, 25, 0), STRAP(), bev=0, name='dial_needle')
    box(rad, (0.07, 0.006, 0.028), (0.045, -0.082, 0.115), m=glow('radio_display', (1.0, 0.55, 0.1), 3.0), bev=0.002, name='display')
    for i, (x, z) in enumerate(((0.01, 0.045), (0.05, 0.045), (0.09, 0.045), (0.09, 0.08))):
        cyl(rad, 0.012, 0.016, (x, -0.086, z), m=POLY(), seg=14, axis='Y', bev=0.003, name=f'knob{i}')
        box(rad, (0.003, 0.004, 0.01), (x, -0.095, z + 0.006), m=face, bev=0, name=f'knob_mark{i}')
    ball(rad, 0.008, (0.0, -0.08, 0.115), m=glow('radio_led', (1.0, 0.1, 0.05), 5.0), name='led')
    for sx in (-1, 1):
        box(rad, (0.012, 0.1, 0.016), (sx * 0.136, 0, 0.12), m=GUNMETAL(), bev=0.004, name=f'grab{sx}')
    cyl(rad, 0.012, 0.03, (0.1, 0.04, 0.165), m=GUNMETAL(), seg=12, axis='Z', name='antenna_base')
    rod(rad, (0.1, 0.04, 0.17), (0.13, 0.08, 0.5), 0.0075, m=STRAP(), name='antenna')
    ball(rad, 0.011, (0.13, 0.08, 0.5), m=STRAP(), name='antenna_tip')
    # Handset lying on the table, its cord running to the radio.
    hs = empty('handset', root, (0.16, -0.04, TZ + 0.022), (0, 0, 25))
    box(hs, (0.03, 0.12, 0.022), (0, 0, 0), m=POLY(), bev=0.008, name='handset')
    for sy in (-1, 1):
        cyl(hs, 0.022, 0.022, (0, sy * 0.06, 0.004), m=POLY(), seg=16, axis='Z', name=f'handset_cup{sy}')
    cord = mat('cord_black', (0.02, 0.02, 0.02), 0.0, 0.5)
    rod(root, (0.14, 0.0, TZ + 0.015), (0.1, 0.06, TZ + 0.015), 0.007, m=cord, name='cord0')
    rod(root, (0.1, 0.06, TZ + 0.015), (0.07, 0.07, TZ + 0.05), 0.007, m=cord, name='cord1')
    # A folded map with marks on it.
    mp = empty('map', root, (-0.12, -0.1, TZ + 0.011), (0, 0, -6))
    box(mp, (0.13, 0.085, 0.003), m=mat('map_paper', (0.62, 0.6, 0.45), 0.0, 0.8, spec=0.2), bev=0, name='map')
    for i in range(3):
        box(mp, (0.11, 0.004, 0.002), (0, -0.03 + i * 0.03, 0.002), (0, 0, 10 * (i - 1)), mat('map_ink', (0.15, 0.25, 0.4), 0.0, 0.7), bev=0, name=f'map_line{i}')
    # The battery box under the table.
    box(root, (0.17, 0.11, 0.1), (-0.08, 0.02, 0.05), m=olive, bev=0.008, name='battery')
    rod(root, (-0.02, 0.02, 0.09), (0.0, 0.08, TZ - 0.02), 0.008, m=cord, name='battery_cable')


def build_deco_army_cot(root):
    """A folding canvas cot: X legs, a rolled sleeping bag, a folded blanket and a helmet."""
    canvas = mat('cot_canvas', (0.15, 0.17, 0.085), 0.0, 0.9)
    frame = mat('cot_frame', (0.26, 0.19, 0.1), 0.0, 0.6, spec=0.3)
    leg = mat('cot_leg', (0.2, 0.2, 0.18), 0.6, 0.45)
    L, W, Z = 0.88, 0.3, 0.19
    for sy in (-1, 1):
        cyl(root, 0.014, L, (0, sy * W / 2, Z), m=frame, seg=12, axis='X', name=f'rail{sy}')
    for sx in (-1, 1):
        cyl(root, 0.012, W, (sx * (L / 2 - 0.02), 0, Z), m=frame, seg=12, axis='Y', name=f'end{sx}')
    box(root, (L - 0.03, W - 0.004, 0.014), (0, 0, Z - 0.002), m=canvas, bev=0.004, name='canvas')
    for x in (-0.36, 0.0, 0.36):
        rod(root, (x, -W / 2 + 0.005, 0.005), (x, W / 2 - 0.005, Z - 0.012), 0.01, m=leg, name=f'leg_a{x}')
        rod(root, (x, W / 2 - 0.005, 0.005), (x, -W / 2 + 0.005, Z - 0.012), 0.01, m=leg, name=f'leg_b{x}')
    bag = mat('sleeping_bag', (0.09, 0.11, 0.06), 0.0, 0.85)
    cyl(root, 0.055, 0.27, (-0.33, 0, Z + 0.06), m=bag, seg=24, axis='Y', bev=0.01, name='sleeping_bag')
    for y in (-0.08, 0.08):
        cyl(root, 0.057, 0.014, (-0.33, y, Z + 0.06), m=STRAP(), seg=24, axis='Y', name=f'bag_strap{y}')
    wool = mat('blanket_wool', (0.3, 0.27, 0.22), 0.0, 1.0)
    box(root, (0.22, 0.28, 0.04), (0.27, 0.0, Z + 0.025), m=wool, bev=0.014, name='blanket')
    box(root, (0.02, 0.284, 0.042), (0.2, 0.0, Z + 0.025), m=mat('blanket_stripe', (0.1, 0.12, 0.22), 0.0, 1.0), bev=0.006, name='blanket_stripe')
    helmet = mat('helmet_olive', (0.1, 0.12, 0.06), 0.1, 0.6)
    dome(root, 0.06, (0.25, -0.02, Z + 0.045), scale=(1.0, 1.1, 0.9), m=helmet, name='helmet')
    tube(root, 0.064, 0.064, 0.008, 0.008, (0.25, -0.02, Z + 0.047), m=helmet, name='helmet_rim')


def build_deco_hedgehog(root):
    """A steel anti-tank obstacle: three rusty angle beams crossing in the middle."""
    steel = mat('hedgehog_steel', (0.09, 0.06, 0.045), 0.55, 0.65)
    rust = mat('hedgehog_rust', (0.3, 0.12, 0.04), 0.2, 0.85)
    L = 0.95
    h = empty('hedgehog', root)
    up = Vector((1, 1, 1)).normalized()
    h.rotation_euler = up.rotation_difference(Vector((0, 0, 1))).to_euler()
    h.location = (0, 0, L / 2 / math.sqrt(3) + 0.02)
    for k, (a, b, roll) in enumerate((((-L / 2, 0, 0), (L / 2, 0, 0), 45), ((0, -L / 2, 0), (0, L / 2, 0), 165), ((0, 0, -L / 2), (0, 0, L / 2), 285))):
        angle_iron(h, a, b, 0.075, 0.014, steel if k != 1 else mat('hedgehog_steel_b', (0.11, 0.065, 0.045), 0.5, 0.7), roll, f'beam{k}')
    box(h, (0.09, 0.09, 0.09), m=steel, bev=0.01, name='joint')
    for k, (x, y, z) in enumerate(((0.3, 0, 0), (0, -0.25, 0), (0, 0, 0.32), (-0.2, 0, 0), (0, 0, -0.28))):
        ball(h, 0.04, (x, y, z), scale=(1.4 if x else 0.5, 1.4 if y else 0.5, 1.4 if z else 0.5), m=rust, name=f'rust{k}')


def build_deco_searchlight(root):
    """A big searchlight on a yoke over a three-legged stand, its lens lit."""
    olive = mat('light_olive', (0.11, 0.13, 0.065), 0.35, 0.5)
    dark = mat('light_dark', (0.03, 0.033, 0.03), 0.5, 0.5)
    lens = mat('search_lens', (0.9, 0.95, 1.0), 0.0, 0.1, emit=(0.85, 0.92, 1.0), strength=7.0)
    for k in range(3):
        a = R(k * 120 + 90)
        rod(root, (0, 0, 0.2), (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.012), 0.014, m=dark, name=f'leg{k}')
        ball(root, 0.018, (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.012), m=dark, name=f'foot{k}')
    cyl(root, 0.035, 0.18, (0, 0, 0.27), m=olive, seg=16, axis='Z', name='column')
    cyl(root, 0.06, 0.04, (0, 0, 0.36), m=dark, seg=20, axis='Z', bev=0.005, name='turntable')
    box(root, (0.36, 0.05, 0.025), (0, 0, 0.385), m=olive, bev=0.005, name='yoke_base')
    for sx in (-1, 1):
        box(root, (0.025, 0.05, 0.17), (sx * 0.17, 0, 0.47), m=olive, bev=0.005, name=f'yoke{sx}')
        cyl(root, 0.03, 0.03, (sx * 0.15, 0, 0.52), m=dark, seg=16, axis='X', name=f'pivot{sx}')
    head = empty('head', root, (0, 0, 0.52), (14, 0, 0))
    cyl(head, 0.145, 0.24, (0, 0.0, 0), m=olive, seg=36, axis='Y', bev=0.006, name='drum')
    cyl(head, 0.1, 0.06, (0, 0.15, 0), r2=0.06, m=olive, seg=28, axis='Y', name='back')
    for i in range(4):
        cyl(head, 0.15, 0.012, (0, 0.06 - i * 0.04, 0), m=dark, seg=36, axis='Y', name=f'fin{i}')
    cyl(head, 0.13, 0.006, (0, -0.122, 0), m=lens, seg=36, axis='Y', name='lens')
    torus(head, 0.14, 0.012, (0, -0.124, 0), (90, 0, 0), m=dark, seg=36, seg2=8, name='bezel')
    for z in (-0.06, 0.0, 0.06):
        box(head, (0.26 - abs(z) * 1.2, 0.008, 0.008), (0, -0.13, z), m=dark, bev=0, name=f'grille{z}')
    rod(head, (-0.07, 0.0, 0.15), (0.07, 0.0, 0.15), 0.01, m=dark, name='handle')
    for sx in (-1, 1):
        rod(head, (sx * 0.07, 0.0, 0.15), (sx * 0.07, 0.0, 0.13), 0.01, m=dark, name=f'handle_post{sx}')
    point_light('search_glow', head, (0, -0.2, 0), 1.0, (0.85, 0.92, 1.0), radius=0.05)


def jerry_can(parent, loc, rot, body, name):
    """A jerry can: a flat steel can with a raised X, three handles on top and a spout."""
    j = empty(name, parent, loc, rot)
    W, D, H = 0.16, 0.075, 0.21
    box(j, (W, D, H), (0, 0, H / 2), m=body, bev=0.012, name=f'{name}_body')
    box(j, (W + 0.006, 0.012, H + 0.004), (0, 0, H / 2), m=body, bev=0.004, name=f'{name}_rim')
    for sy in (-1, 1):
        for a in (37, -37):
            box(j, (0.014, 0.006, 0.2), (0, sy * (D / 2 + 0.001), H / 2 - 0.004), (0, a, 0), body, bev=0.003, name=f'{name}_x{sy}{a}')
    box(j, (0.11, 0.016, 0.014), (0.02, 0, H + 0.026), m=body, bev=0.004, name=f'{name}_handles')
    for x in (-0.035, 0.005, 0.035, 0.075):
        box(j, (0.012, 0.016, 0.026), (x, 0, H + 0.01), m=body, bev=0.003, name=f'{name}_post{x}')
    cyl(j, 0.017, 0.03, (-W / 2 + 0.03, 0, H + 0.01), (0, -20, 0), GUNMETAL(), seg=14, axis='Z', bev=0.003, name=f'{name}_spout')
    return j


def build_deco_jerry_cans(root):
    """Three jerry cans: two standing, a red one lying in front."""
    olive = mat('jerry_olive', (0.12, 0.15, 0.06), 0.3, 0.5)
    sand = mat('jerry_sand', (0.34, 0.28, 0.15), 0.3, 0.55)
    red = mat('jerry_red', (0.45, 0.05, 0.03), 0.3, 0.45)
    jerry_can(root, (-0.085, 0.03, 0), (0, 0, -6), olive, 'can0')
    jerry_can(root, (0.09, 0.05, 0), (0, 0, 9), sand, 'can1')
    jerry_can(root, (0.02, -0.1, 0.08), (0, 90, 14), red, 'can2')


def build_deco_footlocker(root):
    """An olive footlocker: steel corners and trim, brass hasps, a padlock, side handles, stencils."""
    paint = mat('locker_olive', (0.13, 0.155, 0.075), 0.1, 0.75)
    trim = mat('locker_trim', (0.07, 0.07, 0.065), 0.7, 0.4)
    W, D, H = 0.42, 0.22, 0.16
    box(root, (W, D, H), (0, 0, H / 2), m=paint, bev=0.006, name='body')
    box(root, (W + 0.006, D + 0.006, 0.055), (0, 0, H + 0.027), m=paint, bev=0.008, name='lid')
    for z in (0.012, H - 0.004, H + 0.05):
        box(root, (W + 0.01, D + 0.01, 0.014), (0, 0, z), m=trim, bev=0.003, name=f'trim{z}')
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(root, (0.022, 0.022, H + 0.06), (sx * (W / 2 - 0.006), sy * (D / 2 - 0.006), (H + 0.06) / 2), m=trim, bev=0.004, name=f'corner{sx}{sy}')
        box(root, (0.012, 0.07, 0.016), (sx * (W / 2 + 0.008), 0, H * 0.6), m=STRAP(), bev=0.005, name=f'handle{sx}')
        box(root, (0.03, 0.01, 0.05), (sx * 0.1, -D / 2 - 0.006, H + 0.005), m=BRASS(), bev=0.003, name=f'hasp{sx}')
    lock = empty('padlock', root, (0.0, -D / 2 - 0.012, H - 0.02))
    box(lock, (0.04, 0.014, 0.036), m=BRASS(), bev=0.005, name='lock_body')
    torus(lock, 0.012, 0.004, (0, 0, 0.022), (90, 0, 0), m=STEEL(), seg=14, seg2=6, name='lock_shackle')
    box(root, (0.06, 0.01, 0.03), (0, -D / 2 - 0.005, H + 0.015), m=BRASS(), bev=0.003, name='lock_plate')
    pale = mat('stencil_pale', (0.6, 0.6, 0.5), 0.0, 0.7)
    marks(root, -0.17, 0.11, 0.13, 2, pale, 5, -D / 2 - 0.0005, h=0.011, name='marks')
    marks(root, 0.06, 0.06, 0.1, 1, pale, 9, -D / 2 - 0.0005, h=0.011, name='marks2')


# ---- sci-fi


def scifi_mats():
    white = mat('scifi_white', (0.58, 0.6, 0.62), 0.2, 0.35)
    grey = mat('scifi_grey', (0.12, 0.13, 0.15), 0.6, 0.4)
    dark = mat('scifi_dark', (0.03, 0.034, 0.04), 0.5, 0.5)
    cyan = glow('scifi_cyan', (0.25, 0.85, 1.0), 5.0)
    return white, grey, dark, cyan


def build_deco_cryo_pod(root):
    """An upright cryo pod leaning back on its base: a frosted window with a sleeper behind it."""
    white, grey, dark, cyan = scifi_mats()
    frost = see_through('cryo_frost', (0.72, 0.86, 0.95), 0.6, emit=(0.5, 0.75, 1.0), strength=0.6, rough=0.5)
    inside = glow('cryo_inside', (0.35, 0.62, 0.85), 1.4)
    sleeper = mat('cryo_sleeper', (0.03, 0.05, 0.08), 0.0, 0.7)
    ice = mat('cryo_ice', (0.82, 0.9, 0.97), 0.0, 0.5)
    box(root, (0.44, 0.34, 0.07), (0, 0.03, 0.035), m=grey, bev=0.01, name='base')
    box(root, (0.3, 0.006, 0.012), (-0.03, 0.03 - 0.172, 0.04), m=cyan, bev=0, name='base_light')
    for i, c in enumerate(((0.15, 1.0, 0.3), (0.15, 1.0, 0.3), (1.0, 0.6, 0.05))):
        box(root, (0.014, 0.006, 0.014), (0.15 + i * 0.022, 0.03 - 0.172, 0.04), m=glow(f'pod_lamp{i}', c, 4.0), bev=0, name=f'base_lamp{i}')
    pod = empty('pod', root, (0, 0.03, 0.07), (-11, 0, 0))
    W, D, H = 0.34, 0.24, 0.8
    box(pod, (W, D, H), (0, 0, H / 2), m=white, bev=0.07, name='shell')
    box(pod, (W + 0.012, D + 0.012, 0.05), (0, 0, 0.05), m=grey, bev=0.012, name='foot_band')
    box(pod, (W + 0.012, D + 0.012, 0.05), (0, 0, H - 0.07), m=grey, bev=0.012, name='head_band')
    fy = -D / 2
    box(pod, (0.26, 0.006, 0.58), (0, fy - 0.001, 0.42), m=dark, bev=0.02, name='window_frame')
    box(pod, (0.2, 0.004, 0.52), (0, fy - 0.005, 0.42), m=inside, bev=0.015, name='window_inside')
    ball(pod, 0.042, (0, fy - 0.009, 0.6), scale=(0.85, 0.08, 1.12), m=sleeper, name='sleeper_head')
    ball(pod, 0.1, (0, fy - 0.009, 0.4), scale=(0.95, 0.04, 1.5), m=sleeper, name='sleeper_body')
    box(pod, (0.22, 0.008, 0.54), (0, fy - 0.015, 0.42), m=frost, bev=0.02, name='window')
    for k, (x, w, h) in enumerate(((-0.06, 0.09, 0.05), (0.03, 0.12, 0.035), (0.08, 0.06, 0.07), (-0.09, 0.04, 0.09))):
        box(pod, (w, 0.006, h), (x, fy - 0.02, 0.17 + h / 2), m=ice, bev=0.008, name=f'ice{k}')
    box(pod, (0.2, 0.006, 0.014), (0, fy - 0.004, H - 0.04), m=cyan, bev=0, name='top_light')
    for sx in (-1, 1):
        box(pod, (0.012, 0.03, 0.4), (sx * (W / 2 + 0.004), -0.03, 0.42), m=grey, bev=0.004, name=f'side_rail{sx}')
        rod(root, (sx * 0.2, 0.08, 0.06), (sx * 0.175, 0.07, 0.25), 0.016, m=dark, name=f'hose{sx}')
    point_light('pod_glow', pod, (0, fy - 0.15, 0.45), 0.4, (0.5, 0.75, 1.0), radius=0.05)


def build_deco_reactor_core(root):
    """A glowing reactor column inside a cage of steel ribs and rings, on a heavy base."""
    white, grey, dark, cyan = scifi_mats()
    core = mat('reactor_core', (0.45, 0.9, 1.0), 0.0, 0.2, emit=(0.35, 0.85, 1.0), strength=6.0)
    core_band = glow('reactor_band', (0.85, 1.0, 1.0), 10.0)
    cyl(root, 0.21, 0.06, (0, 0, 0.03), m=dark, seg=40, axis='Z', bev=0.006, name='base')
    cyl(root, 0.18, 0.05, (0, 0, 0.085), r2=0.15, m=grey, seg=40, axis='Z', bev=0.005, name='base_step')
    hazard = mat('reactor_hazard', (0.75, 0.55, 0.05), 0.2, 0.5)
    for k in range(12):
        a = R(k * 30)
        e = empty(f'stripe{k}', root, (math.cos(a) * 0.211, math.sin(a) * 0.211, 0.03), (0, 0, math.degrees(a) + 90))
        if k % 2 == 0:
            box(e, (0.05, 0.004, 0.04), (0, 0, 0), (0, 30, 0), hazard, bev=0, name=f'stripe{k}')
    Z0, Z1 = 0.11, 0.76
    cyl(root, 0.075, Z1 - Z0, (0, 0, (Z0 + Z1) / 2), m=core, seg=32, axis='Z', name='core')
    for z in (0.24, 0.43, 0.62):
        cyl(root, 0.077, 0.025, (0, 0, z), m=core_band, seg=32, axis='Z', name=f'core_band{z}')
    for k in range(8):
        a = R(k * 45 + 22.5)
        box(root, (0.022, 0.022, Z1 - Z0), (math.cos(a) * 0.115, math.sin(a) * 0.115, (Z0 + Z1) / 2), (0, 0, math.degrees(a)), grey, bev=0.004, name=f'rib{k}')
    for z in (0.16, 0.34, 0.52, 0.7):
        torus(root, 0.118, 0.014, (0, 0, z), m=dark, seg=40, seg2=8, name=f'ring{z}')
    cyl(root, 0.17, 0.07, (0, 0, Z1 + 0.035), r2=0.15, m=grey, seg=40, axis='Z', bev=0.006, name='cap')
    cyl(root, 0.12, 0.04, (0, 0, Z1 + 0.09), m=dark, seg=32, axis='Z', bev=0.004, name='cap_top')
    for k, x in enumerate((-0.07, 0.07)):
        cyl(root, 0.022, 0.05, (x, 0.02, Z1 + 0.125), m=grey, seg=14, axis='Z', name=f'conduit{k}')
    box(root, (0.12, 0.006, 0.012), (0, -0.172, Z1 + 0.035), m=cyan, bev=0, name='cap_light')
    point_light('core_glow', root, (0, -0.2, 0.45), 2.0, (0.35, 0.85, 1.0), radius=0.08)


def build_deco_holo_terminal(root):
    """A standing console with a sloping keyboard and a holographic screen projected above it."""
    white, grey, dark, cyan = scifi_mats()
    holo = mat('holo_fill', (0.05, 0.4, 0.5), 0.0, 0.3, emit=(0.05, 0.45, 0.6), strength=1.6)
    holo_line = glow('holo_line', (0.5, 1.0, 1.0), 6.0)
    box(root, (0.3, 0.24, 0.03), (0, 0.02, 0.015), m=dark, bev=0.006, name='base')
    flat(cyl(root, 0.1, 0.36, (0, 0.03, 0.21), r2=0.07, m=grey, seg=4, axis='Z', rot=(0, 0, 45), name='column'))
    box(root, (0.01, 0.004, 0.25), (0, 0.03 - 0.064, 0.2), m=cyan, bev=0, name='column_light')
    deck = empty('deck', root, (0, 0.0, 0.42), (28, 0, 0))
    box(deck, (0.3, 0.18, 0.03), (0, 0, 0), m=white, bev=0.01, name='deck')
    box(deck, (0.24, 0.12, 0.006), (0, -0.01, 0.016), m=dark, bev=0.003, name='keys_bed')
    for r_ in range(3):
        for c in range(6):
            lit = (r_ * 6 + c) % 4 == 1
            box(deck, (0.03, 0.026, 0.006), (-0.1 + c * 0.04, -0.05 + r_ * 0.035, 0.021), m=cyan if lit else grey, bev=0.002, name=f'key{r_}{c}')
    box(deck, (0.02, 0.02, 0.02), (0, 0.075, 0.025), m=dark, bev=0.004, name='emitter')
    ball(deck, 0.012, (0, 0.075, 0.04), m=holo_line, name='emitter_lens')
    # The hologram: a glowing pane with a frame, lines of made-up text and a little chart.
    hz, hw, hh = 0.68, 0.36, 0.22
    holo_root = empty('holo', root, (0, 0.06, hz), (-6, 0, 0))
    box(holo_root, (hw, 0.004, hh), (0, 0, 0), m=holo, bev=0, name='holo_pane')
    for sz in (-1, 1):
        box(holo_root, (hw, 0.006, 0.008), (0, -0.002, sz * hh / 2), m=holo_line, bev=0, name=f'holo_edge{sz}')
    for sx in (-1, 1):
        box(holo_root, (0.008, 0.006, hh), (sx * hw / 2, -0.002, 0), m=holo_line, bev=0, name=f'holo_side{sx}')
    writing(holo_root, -hw / 2 + 0.025, hh / 2 - 0.03, 0.17, 5, 0.032, 0.012, holo_line, 44, depth=-0.002, upright=True, words=(0.02, 0.05), gap=(0.012, 0.016), last=0.4, name='holo_text')
    pts = [(0.04, -0.07), (0.07, -0.02), (0.1, -0.04), (0.13, 0.04), (0.16, 0.0)]
    for k in range(len(pts) - 1):
        (x0, z0), (x1, z1) = pts[k], pts[k + 1]
        rod(holo_root, (x0, -0.003, z0), (x1, -0.003, z1), 0.005, m=holo_line, name=f'holo_chart{k}')
    for sx in (-1, 1):
        rod(root, (0, 0.06, 0.47), (sx * hw / 2, 0.06, hz - hh / 2 + 0.01), 0.004, m=holo_line, name=f'beam{sx}')
    point_light('holo_glow', root, (0, -0.12, hz), 0.6, (0.3, 0.9, 1.0), radius=0.06)


def build_deco_server_rack(root):
    """A black server rack: stacked servers with rows of little lights, vents, cables to the ceiling."""
    import random
    rnd = random.Random(19)
    white, grey, dark, cyan = scifi_mats()
    black = mat('rack_black', (0.05, 0.052, 0.06), 0.55, 0.4)
    face = mat('server_face', (0.11, 0.115, 0.13), 0.6, 0.38)
    bay = mat('server_bay', (0.24, 0.25, 0.27), 0.5, 0.42)
    leds = [glow('led_green', (0.15, 1.0, 0.3), 6.0), glow('led_amber', (1.0, 0.6, 0.05), 6.0), glow('led_blue', (0.2, 0.5, 1.0), 6.0), mat('led_off', (0.04, 0.05, 0.04), 0.0, 0.4)]
    W, D, H = 0.32, 0.32, 0.82
    box(root, (W, D, H), (0, 0, H / 2 + 0.02), m=black, bev=0.006, name='cabinet')
    box(root, (W - 0.02, D - 0.02, 0.02), (0, 0, 0.01), m=dark, bev=0.003, name='plinth')
    fy = -D / 2
    for sx in (-1, 1):
        box(root, (0.02, 0.01, H - 0.04), (sx * (W / 2 - 0.014), fy - 0.004, H / 2 + 0.02), m=grey, bev=0.003, name=f'rail{sx}')
    z = 0.07
    k = 0
    while z < H - 0.04:
        hh = 0.055 if k % 3 else 0.085
        box(root, (W - 0.05, 0.01, hh - 0.006), (0, fy - 0.004, z + hh / 2), m=face, bev=0.003, name=f'server{k}')
        if hh > 0.06:
            for i in range(4):
                box(root, (0.045, 0.006, hh - 0.022), (-0.085 + i * 0.05, fy - 0.01, z + hh / 2), m=bay, bev=0.002, name=f'bay{k}{i}')
        else:
            for i in range(5):
                box(root, (0.03, 0.006, 0.008), (-0.1 + i * 0.024, fy - 0.01, z + hh / 2), m=bay, bev=0, name=f'vent{k}{i}')
        for i in range(3):
            m = leds[rnd.choice((0, 0, 0, 1, 2, 3))]
            box(root, (0.02, 0.006, 0.02), (0.07 + i * 0.028, fy - 0.011, z + hh / 2), m=m, bev=0, name=f'led{k}{i}')
        z += hh
        k += 1
    for k, (x, rr) in enumerate(((-0.08, 0.02), (0.0, 0.018), (0.07, 0.024))):
        cyl(root, rr, 0.08, (x, 0.08, H + 0.06), m=dark, seg=12, axis='Z', name=f'cable{k}')
    box(root, (0.06, 0.006, 0.02), (0, fy - 0.004, H + 0.005), m=cyan, bev=0, name='top_light')


def build_deco_specimen_tank(root):
    """A glass tank of glowing green liquid with a dark curled shape floating inside."""
    white, grey, dark, cyan = scifi_mats()
    liquid = see_through('tank_liquid', (0.25, 0.95, 0.4), 0.55, emit=(0.2, 0.9, 0.35), strength=1.6, rough=0.2)
    shape = mat('tank_shape', (0.02, 0.05, 0.03), 0.0, 0.6)
    bubble = glow('tank_bubble', (0.75, 1.0, 0.8), 3.0)
    green = glow('tank_light', (0.3, 1.0, 0.45), 5.0)
    cyl(root, 0.18, 0.1, (0, 0, 0.05), m=dark, seg=40, axis='Z', bev=0.008, name='base')
    cyl(root, 0.165, 0.04, (0, 0, 0.12), m=grey, seg=40, axis='Z', bev=0.004, name='base_ring')
    torus(root, 0.181, 0.006, (0, 0, 0.075), m=green, seg=40, seg2=6, name='base_light')
    Z0, Z1 = 0.14, 0.72
    cyl(root, 0.14, Z1 - Z0, (0, 0, (Z0 + Z1) / 2), m=liquid, seg=40, axis='Z', name='liquid')
    s = empty('shape', root, (0, 0, 0.45), (0, 10, 25))
    ball(s, 0.06, (0, 0, 0), scale=(0.9, 0.8, 1.3), m=shape, name='body')
    ball(s, 0.045, (0.02, -0.01, 0.1), m=shape, name='head')
    for k, (a, b) in enumerate((((0.03, -0.03, 0.02), (0.06, -0.05, -0.06)), ((-0.03, -0.03, 0.03), (-0.05, -0.06, -0.04)), ((0.02, 0.0, -0.07), (0.05, -0.04, -0.13)), ((-0.02, 0.0, -0.07), (-0.03, -0.05, -0.14)))):
        rod(s, a, b, 0.014, m=shape, name=f'limb{k}')
    for k, (x, z, rr) in enumerate(((-0.07, 0.62, 0.012), (-0.05, 0.68, 0.009), (0.08, 0.56, 0.01), (0.06, 0.66, 0.007), (-0.09, 0.5, 0.008))):
        ball(root, rr, (x, -0.12, z), m=bubble, name=f'bubble{k}')
    box(root, (0.02, 0.004, 0.5), (-0.085, -0.115, 0.45), (0, 0, -35), mat('glass_shine', (0.9, 1.0, 0.95), 0.0, 0.1, emit=(0.8, 1.0, 0.9), strength=0.8), bev=0, name='shine')
    for k in range(4):
        a = R(k * 90 + 45)
        cyl(root, 0.012, Z1 - Z0, (math.cos(a) * 0.15, math.sin(a) * 0.15, (Z0 + Z1) / 2), m=grey, seg=10, axis='Z', name=f'strut{k}')
    cyl(root, 0.17, 0.08, (0, 0, Z1 + 0.04), m=dark, seg=40, axis='Z', bev=0.008, name='cap')
    cyl(root, 0.11, 0.03, (0, 0, Z1 + 0.095), m=grey, seg=32, axis='Z', bev=0.004, name='cap_top')
    for k, x in enumerate((-0.06, 0.06)):
        cyl(root, 0.02, 0.08, (x, 0.02, Z1 + 0.14), m=grey, seg=14, axis='Z', name=f'pipe{k}')
    hazard_band(root, -0.09, 0.09, 0.03, 0.03, -0.18, 'tank_hazard')
    point_light('tank_glow', root, (0, -0.25, 0.45), 1.2, (0.3, 1.0, 0.45), radius=0.08)


def build_deco_energy_pylon(root):
    """A slender pylon: a finned base, glowing coils up the mast and a floating orb crackling at the top."""
    white, grey, dark, cyan = scifi_mats()
    coil = glow('pylon_coil', (0.35, 0.6, 1.0), 6.0)
    orb_m = mat('pylon_orb', (0.8, 0.9, 1.0), 0.0, 0.1, emit=(0.6, 0.8, 1.0), strength=8.0)
    arc = glow('pylon_arc', (0.75, 0.85, 1.0), 8.0)
    flat(cyl(root, 0.17, 0.05, (0, 0, 0.025), r2=0.15, m=dark, seg=6, axis='Z', bev=0.004, name='plinth'))
    for k in range(3):
        a = k * 120 + 90
        fin = empty(f'fin{k}', root, (0, 0, 0.05), (0, 0, a))
        prism(fin, [(0.03, 0.0), (0.15, 0.0), (0.04, 0.26)], 0.024, m=grey, bev=0.004, name=f'fin{k}')
    cyl(root, 0.035, 0.6, (0, 0, 0.35), m=grey, seg=16, axis='Z', name='mast')
    for k, z in enumerate((0.3, 0.38, 0.46, 0.54)):
        torus(root, 0.055 - k * 0.004, 0.012, (0, 0, z), m=coil, seg=28, seg2=8, name=f'coil{k}')
    cyl(root, 0.05, 0.03, (0, 0, 0.62), m=dark, seg=20, axis='Z', bev=0.004, name='crown_base')
    for k in range(3):
        a = R(k * 120 + 90)
        rod(root, (math.cos(a) * 0.03, math.sin(a) * 0.03, 0.63), (math.cos(a) * 0.08, math.sin(a) * 0.08, 0.78), 0.011, m=grey, name=f'prong{k}')
        ball(root, 0.016, (math.cos(a) * 0.08, math.sin(a) * 0.08, 0.78), m=coil, name=f'prong_tip{k}')
    ball(root, 0.06, (0, 0, 0.74), m=orb_m, name='orb')
    for k, pts in enumerate((((-0.07, -0.04, 0.78), (-0.05, -0.05, 0.75), (-0.055, -0.05, 0.72), (-0.03, -0.05, 0.71)),
                             ((0.07, -0.04, 0.78), (0.08, -0.05, 0.74), (0.06, -0.05, 0.73), (0.05, -0.05, 0.69)))):
        for i in range(len(pts) - 1):
            rod(root, pts[i], pts[i + 1], 0.005, m=arc, name=f'arc{k}{i}')
    point_light('pylon_glow', root, (0, -0.15, 0.6), 1.2, (0.5, 0.7, 1.0), radius=0.06)


def build_deco_alien_pod(root):
    """An alien egg on a bed of roots and slime: veined, wet, its lips parting on a glow inside."""
    skin = mat('pod_skin', (0.2, 0.08, 0.1), 0.0, 0.35)
    skin_dark = mat('pod_skin_dark', (0.1, 0.035, 0.05), 0.0, 0.4)
    vein = mat('pod_vein', (0.36, 0.08, 0.12), 0.0, 0.35)
    slime = mat('pod_slime', (0.25, 0.35, 0.08), 0.0, 0.05)
    inner = glow('pod_inner', (0.7, 1.0, 0.3), 5.0)
    root = empty('pod', root, (0, 0, 0))
    root.scale = (1.25, 1.25, 1.25)
    ball(root, 1.0, (0, 0, 0.0), scale=(0.22, 0.16, 0.015), m=slime, name='slime')
    for k in range(7):
        a = k * 51 + 10
        e = empty(f'root{k}', root, (0, 0, 0.03), (0, 0, a))
        cyl(e, 0.025, 0.2, (0.12, 0, -0.012), (0, 100, 0), m=skin_dark, r2=0.006, seg=8, axis='Z', name=f'root{k}')
    ball(root, 0.15, (0, 0, 0.18), scale=(1.0, 1.0, 1.25), m=skin, name='egg')
    ball(root, 0.11, (0, 0, 0.07), scale=(1.3, 1.3, 0.6), m=skin_dark, name='egg_base')
    for k in range(9):
        a = k * 40 + 5
        e = empty(f'vein{k}', root, (0, 0, 0.18), (0, 0, a))
        for i in range(4):
            t = -0.6 + i * 0.4
            x = math.cos(t) * 0.151
            z = math.sin(t) * 0.188
            ball(e, 0.03, (x, 0, z), scale=(0.25, 0.25 + 0.15 * (i % 2), 1.0), m=vein, name=f'vein{k}{i}')
    ball(root, 0.065, (0, 0, 0.37), scale=(1.0, 1.0, 0.6), m=inner, name='inner')
    for k in range(4):
        a = k * 90 + 45
        e = empty(f'lip{k}', root, (0, 0, 0.35), (0, 0, a))
        lip = empty(f'lip{k}_tilt', e, (0.045, 0, 0), (0, 55, 0))
        ball(lip, 0.06, (0, 0, 0.02), scale=(0.5, 0.9, 0.9), m=skin, name=f'lip{k}')
    for k, (x, z) in enumerate(((-0.08, 0.3), (0.06, 0.12), (0.1, 0.26))):
        ball(root, 0.01, (x, -0.135 + abs(x) * 0.3, z), scale=(1, 1, 2.2), m=slime, name=f'drip{k}')
    point_light('pod_light', root, (0, -0.05, 0.45), 0.5, (0.7, 1.0, 0.3), radius=0.04)


def build_deco_cargo_container(root):
    """A hard-shell sci-fi cargo case: chamfered panels, corner guards, an orange band, status lights."""
    white, grey, dark, cyan = scifi_mats()
    shell = mat('cargo_shell', (0.42, 0.44, 0.46), 0.3, 0.4)
    orange = mat('cargo_orange', (0.8, 0.28, 0.02), 0.2, 0.45)
    W, D, H = 0.56, 0.4, 0.36
    b = box(root, (W, D, H), (0, 0, H / 2), m=shell, bev=0.03, name='shell')
    b.modifiers[0].segments = 1
    box(root, (W + 0.004, D + 0.004, 0.012), (0, 0, H * 0.66), m=dark, bev=0.002, name='seam')
    for sx in (-1, 1):
        box(root, (0.16, 0.008, 0.16), (sx * 0.15, -D / 2 - 0.002, H * 0.37), m=grey, bev=0.01, name=f'panel{sx}')
        box(root, (0.008, 0.18, 0.16), (sx * (W / 2 + 0.002), 0, H * 0.37), m=grey, bev=0.01, name=f'side_panel{sx}')
        box(root, (0.014, 0.12, 0.03), (sx * (W / 2 + 0.012), 0, H * 0.78), m=dark, bev=0.006, name=f'handle{sx}')
        for sy in (-1, 1):
            for z in (0.035, H - 0.035):
                box(root, (0.07, 0.07, 0.07), (sx * (W / 2 - 0.025), sy * (D / 2 - 0.025), z), m=dark, bev=0.012, name=f'guard{sx}{sy}{z}')
    box(root, (W - 0.1, 0.006, 0.035), (0, -D / 2 - 0.001, H * 0.66), m=orange, bev=0, name='band')
    box(root, (0.03, 0.006, 0.08), (0, -D / 2 - 0.003, H * 0.37), m=dark, bev=0.003, name='latch')
    box(root, (0.06, 0.006, 0.012), (0, -D / 2 - 0.006, H * 0.47), m=cyan, bev=0, name='status')
    for k in range(3):
        box(root, (0.012, 0.006, 0.012), (0.12 + k * 0.02, -D / 2 - 0.006, H * 0.86), m=glow(f'cargo_led{k}', ((0.15, 1.0, 0.3), (0.15, 1.0, 0.3), (1.0, 0.6, 0.05))[k], 5.0), bev=0, name=f'led{k}')
    marks(root, -W / 2 + 0.05, H * 0.88, 0.16, 1, dark, 23, -D / 2 - 0.0005, h=0.012, name='marks')
    for sx in (-1, 1):
        flat(cyl(root, 0.03, 0.01, (sx * 0.15, -D / 2 - 0.007, H * 0.37), m=orange, seg=3, axis='Y', rot=(0, 30 if sx > 0 else 90, 0), name=f'chevron{sx}'))


# ---- horror (an abandoned hospital)


def build_deco_hospital_bed(root):
    """An old iron hospital bed: barred head and foot ends, a stained mattress, a strap, a crumpled sheet."""
    enamel = mat('bed_enamel', (0.5, 0.5, 0.46), 0.3, 0.5)
    rust = mat('rust', (0.22, 0.07, 0.02), 0.2, 0.9)
    tick = mat('mattress_old', (0.42, 0.4, 0.31), 0.0, 0.85, spec=0.25)
    stain = mat('stain_brown', (0.17, 0.08, 0.03), 0.0, 0.7, spec=0.2)
    sheet = mat('sheet_dirty', (0.55, 0.54, 0.48), 0.0, 0.8, spec=0.25)
    leather = mat('strap_leather', (0.2, 0.1, 0.04), 0.0, 0.55)
    L, W = 0.82, 0.38
    for sy in (-1, 1):
        box(root, (L, 0.022, 0.03), (0, sy * W / 2, 0.21), m=enamel, bev=0.003, name=f'side{sy}')
    for k, (x, top) in enumerate(((-L / 2, 0.52), (L / 2, 0.36))):
        for sy in (-1, 1):
            cyl(root, 0.016, top - 0.04, (x, sy * W / 2, 0.04 + (top - 0.04) / 2), m=enamel, seg=12, axis='Z', name=f'post{k}{sy}')
            ball(root, 0.022, (x, sy * W / 2, top + 0.005), m=enamel, name=f'knob{k}{sy}')
            cyl(root, 0.025, 0.02, (x, sy * W / 2, 0.025), m=STRAP(), seg=14, axis='Y', name=f'wheel{k}{sy}')
        for z in (0.25, top - 0.01):
            cyl(root, 0.013, W, (x, 0, z), m=enamel, seg=12, axis='Y', name=f'bar{k}{z}')
        for i in range(5):
            y = -W / 2 + W * (i + 1) / 6
            cyl(root, 0.009, top - 0.26, (x, y, 0.25 + (top - 0.26) / 2), m=enamel, seg=10, axis='Z', name=f'spindle{k}{i}')
    for k, (x, y, z, h) in enumerate(((-L / 2, -W / 2, 0.32, 0.06), (L / 2, W / 2, 0.15, 0.05), (-L / 2, W / 2, 0.42, 0.04), (0.1, -W / 2, 0.21, 0.03))):
        box(root, (0.04, 0.036, h), (x, y, z), m=rust, bev=0.006, name=f'rust{k}')
    box(root, (L - 0.04, W - 0.02, 0.08), (0, 0, 0.265), m=tick, bev=0.025, name='mattress')
    for k, (x, y, sx, sy) in enumerate(((0.05, 0.03, 0.12, 0.08), (-0.18, -0.06, 0.07, 0.05), (0.25, -0.1, 0.05, 0.04))):
        ball(root, 1.0, (x, y, 0.304), scale=(sx, sy, 0.004), m=stain, name=f'stain{k}')
    ball(root, 1.0, (0.15, -W / 2 + 0.006, 0.255), scale=(0.08, 0.004, 0.025), m=stain, name='stain_side')
    pillow = empty('pillow', root, (-0.34, 0.02, 0.32), (0, -8, 6))
    box(pillow, (0.13, 0.26, 0.045), m=sheet, bev=0.02, name='pillow')
    sh = empty('sheet', root, (0.18, 0.04, 0.31), (0, 0, -4))
    box(sh, (0.32, W - 0.02, 0.025), m=sheet, bev=0.012, name='sheet_top')
    box(sh, (0.28, 0.018, 0.15), (0.01, -W / 2 - 0.005, -0.075), (0, 0, 0), sheet, bev=0.008, name='sheet_hang')
    box(root, (0.06, W + 0.012, 0.086), (-0.05, 0, 0.268), m=leather, bev=0.006, name='strap')
    box(root, (0.04, 0.008, 0.04), (-0.05, -W / 2 - 0.009, 0.27), m=STEEL(), bev=0.004, name='buckle')


def build_deco_wheelchair(root):
    """An old wheelchair: big spoked wheels, small casters, cracked dark vinyl, push handles."""
    chrome = mat('chrome_dull', (0.42, 0.43, 0.44), 0.85, 0.4)
    vinyl = mat('vinyl_old', (0.07, 0.04, 0.03), 0.0, 0.5)
    tyre = mat('rubber', (0.025, 0.025, 0.025), 0.0, 0.7)
    for sx in (-1, 1):
        x = sx * 0.145
        torus(root, 0.13, 0.013, (x, 0.04, 0.143), (0, 90, 0), m=tyre, seg=36, seg2=8, name=f'tyre{sx}')
        torus(root, 0.115, 0.006, (x, 0.04, 0.143), (0, 90, 0), m=chrome, seg=36, seg2=6, name=f'rim{sx}')
        torus(root, 0.11, 0.0055, (x + sx * 0.022, 0.04, 0.143), (0, 90, 0), m=chrome, seg=36, seg2=6, name=f'handrim{sx}')
        cyl(root, 0.02, 0.03, (x, 0.04, 0.143), m=chrome, seg=14, axis='X', name=f'hub{sx}')
        for k in range(6):
            a = R(k * 60 + 15)
            rod(root, (x, 0.04, 0.143), (x, 0.04 + math.cos(a) * 0.113, 0.143 + math.sin(a) * 0.113), 0.0045, m=chrome, seg=6, name=f'spoke{sx}{k}')
        cx = sx * 0.11
        cyl(root, 0.035, 0.016, (cx, -0.17, 0.035), m=tyre, seg=18, axis='X', name=f'caster{sx}')
        rod(root, (cx, -0.17, 0.035), (cx, -0.15, 0.1), 0.008, m=chrome, name=f'fork{sx}')
        rod(root, (cx, -0.15, 0.1), (cx, -0.15, 0.22), 0.01, m=chrome, name=f'front_post{sx}')
        rod(root, (cx, -0.15, 0.22), (cx, 0.12, 0.22), 0.01, m=chrome, name=f'seat_rail{sx}')
        rod(root, (cx, 0.12, 0.12), (cx, 0.14, 0.44), 0.011, m=chrome, name=f'back_post{sx}')
        rod(root, (cx, 0.14, 0.44), (cx, 0.2, 0.45), 0.011, m=chrome, name=f'push{sx}')
        cyl(root, 0.015, 0.05, (cx, 0.21, 0.452), (0, 90, 0), vinyl, seg=10, axis='Y', name=f'grip{sx}')
        rod(root, (cx, -0.12, 0.22), (cx, -0.12, 0.3), 0.009, m=chrome, name=f'arm_front{sx}')
        rod(root, (cx, 0.08, 0.22), (cx, 0.08, 0.3), 0.009, m=chrome, name=f'arm_back{sx}')
        box(root, (0.03, 0.22, 0.018), (cx, -0.02, 0.305), m=vinyl, bev=0.007, name=f'arm_pad{sx}')
        rod(root, (cx, -0.15, 0.12), (cx * 0.7, -0.22, 0.06), 0.008, m=chrome, name=f'foot_bar{sx}')
        box(root, (0.08, 0.06, 0.008), (cx * 0.62, -0.235, 0.055), (8, 0, 0), STRAP(), bev=0.003, name=f'foot_plate{sx}')
    box(root, (0.23, 0.24, 0.022), (0, -0.015, 0.225), (-3, 0, 0), vinyl, bev=0.008, name='seat')
    box(root, (0.23, 0.018, 0.17), (0, 0.13, 0.35), (-6, 0, 0), vinyl, bev=0.006, name='back')
    box(root, (0.06, 0.004, 0.04), (0.03, 0.12, 0.38), (-6, 0, 20), mat('vinyl_crack', (0.22, 0.17, 0.12), 0.0, 0.8), bev=0, name='crack')


def build_deco_iv_stand(root):
    """An IV drip stand: five-legged base on casters, a tall pole, a hanging bag and its tube."""
    chrome = mat('chrome_dull', (0.42, 0.43, 0.44), 0.85, 0.4)
    bag_m = mat('iv_bag', (0.78, 0.76, 0.6), 0.0, 0.25, spec=0.5)
    fluid = mat('iv_fluid', (0.65, 0.55, 0.2), 0.0, 0.2)
    tube_m = mat('iv_tube', (0.7, 0.72, 0.72), 0.0, 0.3)
    for k in range(5):
        a = R(k * 72 + 18)
        rod(root, (0, 0, 0.05), (math.cos(a) * 0.14, math.sin(a) * 0.14, 0.035), 0.012, m=chrome, name=f'leg{k}')
        cyl(root, 0.017, 0.016, (math.cos(a) * 0.14, math.sin(a) * 0.14, 0.017), m=STRAP(), seg=12, axis='X', rot=(0, 0, math.degrees(a)), name=f'caster{k}')
    cyl(root, 0.026, 0.04, (0, 0, 0.05), m=chrome, seg=16, axis='Z', name='hub')
    cyl(root, 0.012, 0.8, (0, 0, 0.45), m=chrome, seg=12, axis='Z', name='pole')
    cyl(root, 0.017, 0.03, (0, 0, 0.5), m=chrome, seg=12, axis='Z', name='collar')
    cyl(root, 0.012, 0.03, (0.022, 0, 0.5), m=STRAP(), seg=10, axis='X', name='knob')
    rod(root, (-0.09, 0, 0.84), (0.09, 0, 0.84), 0.009, m=chrome, name='arms')
    for sx in (-1, 1):
        rod(root, (sx * 0.09, 0, 0.84), (sx * 0.1, 0, 0.87), 0.007, m=chrome, name=f'hook{sx}')
    ball(root, 0.014, (0, 0, 0.855), m=chrome, name='top')
    bag = empty('bag', root, (-0.085, 0, 0.75), (0, 0, 0))
    box(bag, (0.075, 0.022, 0.12), (0, 0, 0), m=bag_m, bev=0.014, name='bag')
    box(bag, (0.06, 0.024, 0.05), (0, 0, -0.03), m=fluid, bev=0.01, name='fluid')
    box(bag, (0.04, 0.026, 0.025), (0, 0, 0.025), m=mat('iv_label', (0.85, 0.85, 0.82), 0.0, 0.5), bev=0.002, name='label')
    rod(bag, (0, 0, 0.06), (-0.003, 0, 0.09), 0.005, m=chrome, name='bag_loop')
    cyl(bag, 0.012, 0.04, (0, 0, -0.085), m=tube_m, seg=10, axis='Z', name='drip_chamber')
    pts = [(-0.085, 0.0, 0.645), (-0.09, -0.01, 0.55), (-0.07, -0.02, 0.45), (-0.03, -0.02, 0.41), (0.0, -0.015, 0.43)]
    for k in range(len(pts) - 1):
        rod(root, pts[k], pts[k + 1], 0.0075, m=tube_m, seg=8, name=f'tube{k}')


def build_deco_body_bag(root):
    """A zipped black body bag lying on the floor, a paper tag tied at the feet."""
    vinyl = mat('bag_vinyl', (0.03, 0.033, 0.036), 0.0, 0.7, spec=0.25)
    zip_m = mat('bag_zip', (0.45, 0.45, 0.42), 0.8, 0.35)
    bag = empty('bag', root, (0, 0, 0))
    box(bag, (0.8, 0.24, 0.05), (0, 0, 0.025), m=vinyl, bev=0.022, name='base')
    forms = ((-0.32, 0.06, 0.85, 1.1), (-0.19, 0.11, 0.95, 0.62), (-0.04, 0.12, 0.85, 0.58), (0.12, 0.1, 0.8, 0.55), (0.27, 0.085, 0.7, 0.5), (0.37, 0.05, 1.3, 1.0))
    for k, (x, rr, sy, sz) in enumerate(forms):
        ball(bag, rr, (x, 0, 0.035), scale=(1.0, sy, sz), m=vinyl, name=f'form{k}')
    for k in range(10):
        x = -0.36 + k * 0.08
        top = max(rr * sz * math.exp(-((x - fx) / (rr * 1.1)) ** 2) for fx, rr, _, sz in forms)
        box(bag, (0.08, 0.01, 0.008), (x, 0.0, 0.035 + max(top, 0.025) + 0.002), m=zip_m, bev=0, name=f'zip{k}')
    box(bag, (0.025, 0.01, 0.006), (-0.36, -0.012, 0.09), (0, 0, 20), zip_m, bev=0.002, name='pull')
    for sy in (-1, 1):
        for x in (-0.2, 0.15):
            box(bag, (0.06, 0.012, 0.03), (x, sy * 0.12, 0.03), m=STRAP(), bev=0.006, name=f'handle{sy}{x}')
    tag = empty('tag', root, (0.43, -0.05, 0.004), (0, 0, -20))
    box(tag, (0.05, 0.03, 0.004), m=mat('tag_paper', (0.78, 0.74, 0.6), 0.0, 0.7), bev=0.001, name='tag')
    rod(root, (0.4, -0.01, 0.03), (0.42, -0.04, 0.006), 0.003, m=mat('string', (0.6, 0.55, 0.45), 0.0, 0.9), name='string')


def build_deco_medicine_cabinet(root):
    """An old enamel medicine cabinet: glass doors (one ajar) over shelves of bottles, drawers below."""
    import random
    rnd = random.Random(14)
    enamel = mat('cabinet_enamel', (0.55, 0.55, 0.5), 0.3, 0.45)
    inside = mat('cabinet_inside', (0.3, 0.33, 0.3), 0.0, 0.7)
    glass = see_through('cabinet_glass', (0.6, 0.75, 0.75), 0.18, rough=0.05)
    rust = mat('rust', (0.22, 0.07, 0.02), 0.2, 0.9)
    W, D, H = 0.34, 0.17, 0.78
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(root, 0.012, 0.05, (sx * (W / 2 - 0.02), sy * (D / 2 - 0.02), 0.025), m=enamel, seg=10, axis='Z', name=f'leg{sx}{sy}')
    Z0 = 0.05
    box(root, (W, D, 0.3), (0, 0, Z0 + 0.15), m=enamel, bev=0.006, name='lower')
    for k, z in enumerate((Z0 + 0.075, Z0 + 0.225)):
        box(root, (W - 0.03, 0.008, 0.13), (0, -D / 2 - 0.003, z), m=enamel, bev=0.004, name=f'drawer{k}')
        box(root, (0.07, 0.012, 0.014), (0, -D / 2 - 0.01, z + 0.03), m=chrome_mat(), bev=0.004, name=f'pull{k}')
    U0, U1 = Z0 + 0.3, Z0 + H - 0.05
    box(root, (W, 0.012, U1 - U0), (0, D / 2 - 0.006, (U0 + U1) / 2), m=inside, bev=0.002, name='upper_back')
    for sx in (-1, 1):
        box(root, (0.016, D, U1 - U0), (sx * (W / 2 - 0.008), 0, (U0 + U1) / 2), m=enamel, bev=0.003, name=f'upper_side{sx}')
    box(root, (W, D, 0.03), (0, 0, U1 + 0.015), m=enamel, bev=0.004, name='top')
    box(root, (W + 0.01, D + 0.01, 0.012), (0, 0, U1 + 0.035), m=enamel, bev=0.003, name='cornice')
    bottles = [mat('bottle_brown', (0.32, 0.1, 0.015), 0.0, 0.2), mat('bottle_blue', (0.05, 0.14, 0.45), 0.0, 0.2), mat('bottle_white', (0.75, 0.75, 0.7), 0.0, 0.4), mat('bottle_green', (0.08, 0.3, 0.1), 0.0, 0.2)]
    caps = mat('bottle_caps', (0.08, 0.08, 0.08), 0.2, 0.5)
    shelves = (U0 + 0.005, U0 + 0.15, U0 + 0.29)
    for i, z in enumerate(shelves):
        box(root, (W - 0.03, D - 0.04, 0.01), (0, 0.0, z), m=enamel, bev=0.002, name=f'shelf{i}')
        x = -W / 2 + 0.04
        k = 0
        while x < W / 2 - 0.04:
            rr = rnd.uniform(0.015, 0.024)
            hh = rnd.uniform(0.05, 0.1)
            m = bottles[rnd.randrange(4)]
            if not (i == 1 and k == 2):  # a gap where one was taken
                cyl(root, rr, hh, (x + rr, rnd.uniform(-0.03, 0.0), z + 0.005 + hh / 2), m=m, seg=14, axis='Z', name=f'bottle{i}{k}')
                cyl(root, rr * 0.6, 0.014, (x + rr, -0.015, z + 0.005 + hh + 0.007), m=caps, seg=12, axis='Z', name=f'cap{i}{k}')
            x += rr * 2 + 0.012
            k += 1
    # Glass doors: the left one shut, the right one ajar.
    dw, dh = W / 2 - 0.012, U1 - U0 - 0.01
    for k, sx in enumerate((-1, 1)):
        hinge = empty(f'door{k}', root, (sx * (W / 2 - 0.006), -D / 2 - 0.006, U0 + 0.005), (0, 0, 0 if sx < 0 else 40))
        dx = -sx * dw / 2
        for zz, hh2 in ((0.01, 0.02), (dh - 0.01, 0.02)):
            box(hinge, (dw, 0.012, hh2), (dx, 0, zz), m=enamel, bev=0.002, name=f'door_rail{k}{zz}')
        for xx in (0.006 * -sx, -sx * (dw - 0.006)):
            box(hinge, (0.016, 0.012, dh), (xx, 0, dh / 2), m=enamel, bev=0.002, name=f'door_stile{k}{xx}')
        box(hinge, (dw - 0.02, 0.004, dh - 0.03), (dx, 0, dh / 2), m=glass, bev=0, name=f'glass{k}')
        box(hinge, (0.01, 0.014, 0.04), (-sx * (dw - 0.012), -0.008, dh / 2), m=chrome_mat(), bev=0.003, name=f'knob{k}')
    # A green first-aid cross on the cornice.
    sign = empty('sign', root, (0, -D / 2 - 0.004, U1 + 0.012))
    box(sign, (0.08, 0.004, 0.05), (0, 0, 0.0), m=mat('first_aid_green', (0.03, 0.42, 0.16), 0.0, 0.45), bev=0.003, name='sign')
    box(sign, (0.04, 0.006, 0.012), (0, -0.001, 0.0), m=WHITE_CASE(), bev=0, name='cross_h')
    box(sign, (0.012, 0.006, 0.04), (0, -0.001, 0.0), m=WHITE_CASE(), bev=0, name='cross_v')
    for k, (x, z, h) in enumerate(((-0.14, Z0 + 0.02, 0.06), (0.1, Z0 + 0.01, 0.05), (0.15, U1 - 0.05, 0.04))):
        box(root, (0.025, 0.004, h), (x, -D / 2 - 0.008, z + h / 2), m=rust, bev=0, name=f'rust{k}')


def build_deco_operating_table(root):
    """A stained operating table: padded top on a steel column, leather restraints, rust and dark stains."""
    steel = mat('or_steel', (0.32, 0.33, 0.34), 0.8, 0.4)
    base_m = mat('or_base', (0.15, 0.16, 0.17), 0.6, 0.45)
    pad = mat('or_pad', (0.12, 0.17, 0.15), 0.0, 0.5, spec=0.35)
    stain = mat('stain_dark', (0.14, 0.03, 0.015), 0.0, 0.35, spec=0.4)
    old = mat('stain_brown', (0.17, 0.08, 0.03), 0.0, 0.7, spec=0.2)
    leather = mat('strap_leather', (0.2, 0.1, 0.04), 0.0, 0.55)
    rust = mat('rust', (0.22, 0.07, 0.02), 0.2, 0.9)
    box(root, (0.42, 0.24, 0.035), (0, 0, 0.0175), m=base_m, bev=0.01, name='foot')
    box(root, (0.16, 0.12, 0.12), (0, 0, 0.09), m=base_m, bev=0.01, name='shroud')
    cyl(root, 0.045, 0.2, (0, 0, 0.24), m=steel, seg=20, axis='Z', name='column')
    box(root, (0.6, 0.18, 0.03), (0, 0, 0.35), m=base_m, bev=0.006, name='frame')
    TZ = 0.39
    for k, (x, ln) in enumerate(((-0.33, 0.16), (-0.08, 0.32), (0.26, 0.34))):
        box(root, (ln - 0.008, 0.27, 0.05), (x, 0, TZ), m=pad, bev=0.012, name=f'pad{k}')
    for sy in (-1, 1):
        box(root, (0.8, 0.012, 0.022), (0, sy * 0.142, TZ - 0.012), m=steel, bev=0.003, name=f'rail{sy}')
    for k, x in enumerate((-0.12, 0.24)):
        box(root, (0.05, 0.295, 0.054), (x, 0, TZ + 0.002), m=leather, bev=0.006, name=f'strap{k}')
        box(root, (0.035, 0.008, 0.035), (x, -0.15, TZ), m=STEEL(), bev=0.004, name=f'buckle{k}')
    for k, (x, y, sx, sy) in enumerate(((-0.05, 0.02, 0.13, 0.07), (0.16, -0.05, 0.08, 0.06), (-0.28, 0.06, 0.05, 0.05), (0.34, 0.05, 0.05, 0.035))):
        ball(root, 1.0, (x, y, TZ + 0.026), scale=(sx, sy, 0.004), m=stain if k % 2 == 0 else old, name=f'stain{k}')
    for k, (x, ln) in enumerate(((-0.02, 0.07), (0.05, 0.045), (0.17, 0.06))):
        box(root, (0.014, 0.004, ln), (x, -0.137, TZ - ln / 2 + 0.01), m=stain, bev=0, name=f'drip{k}')
    ball(root, 1.0, (0.03, -0.12, 0.0), scale=(0.1, 0.05, 0.003), m=old, name='floor_stain')
    for k, (x, h) in enumerate(((-0.16, 0.025), (0.12, 0.02))):
        box(root, (0.05, 0.004, h), (x, -0.121, 0.018), m=rust, bev=0, name=f'rust{k}')


def build_deco_rusty_cage(root):
    """A tall rusty cage of iron bars, its door hanging open with a padlock, a chain inside."""
    rust_a = mat('cage_rust', (0.26, 0.1, 0.04), 0.35, 0.75)
    rust_b = mat('cage_rust_b', (0.13, 0.065, 0.04), 0.5, 0.6)
    plate = mat('cage_floor', (0.1, 0.06, 0.04), 0.5, 0.75)
    S, H = 0.46, 0.76
    box(root, (S, S, 0.02), (0, 0, 0.01), m=plate, bev=0.003, name='floor')
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(root, (0.03, 0.03, H), (sx * (S / 2 - 0.015), sy * (S / 2 - 0.015), H / 2), m=rust_b, bev=0.003, name=f'post{sx}{sy}')
    for z in (0.03, H - 0.012):
        for sy in (-1, 1):
            box(root, (S - 0.03, 0.022, 0.024), (0, sy * (S / 2 - 0.015), z), m=rust_b, bev=0.003, name=f'rail_x{z}{sy}')
        for sx in (-1, 1):
            box(root, (0.022, S - 0.03, 0.024), (sx * (S / 2 - 0.015), 0, z), m=rust_b, bev=0.003, name=f'rail_y{z}{sx}')
    n = 4
    for i in range(n):
        t = -S / 2 + 0.015 + (S - 0.03) * (i + 1) / (n + 1)
        cyl(root, 0.01, H - 0.03, (t, S / 2 - 0.015, H / 2), m=rust_b, seg=8, axis='Z', name=f'bar_back{i}')
        for sx in (-1, 1):
            cyl(root, 0.01, H - 0.03, (sx * (S / 2 - 0.015), t, H / 2), m=rust_a, seg=8, axis='Z', name=f'bar_side{sx}{i}')
    for sy in (-1, 1):
        box(root, (S - 0.03, 0.018, 0.02), (0, sy * (S / 2 - 0.015), H * 0.5), m=rust_b, bev=0.003, name=f'mid_x{sy}')
    for sx in (-1, 1):
        box(root, (0.018, S - 0.03, 0.02), (sx * (S / 2 - 0.015), 0, H * 0.5), m=rust_b, bev=0.003, name=f'mid_y{sx}')
    # Front: one fixed bar by the far post, then the door swung open towards the viewer.
    fy = -(S / 2 - 0.015)
    cyl(root, 0.01, H - 0.03, (-S / 2 + 0.015 + (S - 0.03) / 5, fy, H / 2), m=rust_a, seg=8, axis='Z', name='bar_front')
    dw = S * 0.66
    door = empty('door', root, (S / 2 - 0.03, fy, 0.05), (0, 0, 58))
    for z in (0.0, H * 0.45 - 0.05, H - 0.1):
        box(door, (dw, 0.02, 0.022), (-dw / 2, 0, z), m=rust_b, bev=0.003, name=f'door_rail{z}')
    box(door, (0.022, 0.02, H - 0.1), (-dw, 0, (H - 0.1) / 2), m=rust_b, bev=0.003, name='door_stile')
    for i in range(3):
        cyl(door, 0.01, H - 0.1, (-0.02 - (i + 1) * (dw - 0.02) / 4, 0, (H - 0.1) / 2), m=rust_a, seg=8, axis='Z', name=f'door_bar{i}')
    lock = empty('padlock', door, (-dw + 0.01, -0.02, H * 0.45 - 0.04))
    box(lock, (0.035, 0.014, 0.032), m=mat('lock_rust', (0.3, 0.2, 0.06), 0.7, 0.6), bev=0.004, name='lock_body')
    torus(lock, 0.011, 0.004, (0, 0, 0.02), (90, 0, 0), m=rust_b, seg=14, seg2=6, name='lock_shackle')
    for i in range(10):
        torus(root, 0.013, 0.0045, (-0.05, 0.08, H - 0.04 - i * 0.024), (90, 0, 90 * (i % 2)), m=rust_b, seg=12, seg2=6, name=f'chain{i}')
    torus(root, 0.035, 0.008, (-0.05, 0.08, H - 0.3), (90, 0, 0), m=rust_b, seg=18, seg2=6, name='shackle')
    box(root, (0.16, 0.12, 0.014), (0.03, 0.05, 0.027), (0, 0, 20), mat('rag', (0.45, 0.42, 0.33), 0.0, 1.0), bev=0.006, name='rag')


def build_deco_broken_doll(root):
    """A large old porcelain doll slumped against nothing: cracked face, one eye gone, an arm fallen off."""
    porcelain = mat('porcelain', (0.78, 0.7, 0.62), 0.0, 0.3, spec=0.6)
    dress = mat('doll_dress', (0.55, 0.52, 0.45), 0.0, 0.9)
    dress_dark = mat('doll_dress_dark', (0.35, 0.32, 0.27), 0.0, 0.95)
    hair = mat('doll_hair', (0.13, 0.07, 0.035), 0.0, 0.7)
    eye = mat('doll_eye', (0.02, 0.05, 0.1), 0.0, 0.08, spec=0.8)
    hole = mat('doll_hole', (0.01, 0.008, 0.008), 0.0, 1.0)
    crack = mat('doll_crack', (0.12, 0.09, 0.08), 0.0, 0.8)
    cheek = mat('doll_cheek', (0.62, 0.38, 0.33), 0.0, 0.5)
    lip = mat('doll_lip', (0.38, 0.08, 0.07), 0.0, 0.5)
    shoe = mat('doll_shoe', (0.03, 0.025, 0.025), 0.0, 0.35)
    ribbon = mat('doll_ribbon', (0.32, 0.05, 0.05), 0.0, 0.6)
    d = empty('doll', root, (0, 0.02, 0), (0, 0, 0))
    # Sitting: skirt spread on the floor, legs out in front.
    cyl(d, 0.095, 0.06, (0, 0.0, 0.03), r2=0.06, m=dress, seg=28, axis='Z', name='skirt')
    torus(d, 0.092, 0.008, (0, 0, 0.008), m=dress_dark, seg=28, seg2=6, name='hem')
    for k, x in enumerate((-0.03, 0.035)):
        leg = empty(f'leg{k}', d, (x, -0.04, 0.025), (0, 0, -10 + 25 * k))
        cyl(leg, 0.017, 0.1, (0, -0.05, 0), m=WHITE_CASE(), seg=12, axis='Y', name=f'leg{k}')
        ball(leg, 0.022, (0, -0.105, 0.006), scale=(0.9, 1.4, 0.9), m=shoe, name=f'shoe{k}')
    body = empty('body', d, (0, 0.01, 0.06), (-14, 8, 0))
    ball(body, 0.05, (0, 0, 0.05), scale=(1.0, 0.8, 1.2), m=dress, name='torso')
    torus(body, 0.035, 0.008, (0, 0, 0.11), m=dress_dark, seg=20, seg2=6, name='collar')
    # One arm on the lap, the other fallen on the floor beside her (an empty socket at the shoulder).
    rod(body, (0.045, 0, 0.09), (0.04, -0.05, 0.03), 0.014, m=dress, name='sleeve')
    rod(body, (0.04, -0.05, 0.03), (0.0, -0.07, 0.02), 0.011, m=porcelain, name='forearm')
    ball(body, 0.013, (-0.005, -0.072, 0.02), m=porcelain, name='hand')
    ball(body, 0.014, (-0.047, 0, 0.09), m=hole, name='socket')
    arm = empty('arm', root, (-0.13, -0.05, 0.01), (0, 90, 35))
    cyl(arm, 0.011, 0.08, (0, 0, 0), m=porcelain, seg=12, axis='Z', name='lost_arm')
    ball(arm, 0.013, (0, 0, -0.045), m=porcelain, name='lost_hand')
    ball(arm, 0.013, (0, 0, 0.042), m=dress, name='lost_sleeve')
    head = empty('head', body, (0, 0.0, 0.16), (8, -22, 6))
    ball(head, 0.052, (0, 0, 0), scale=(1.0, 0.95, 1.05), m=porcelain, name='head')
    ball(head, 0.012, (-0.02, -0.044, 0.01), m=eye, name='eye')
    ball(head, 0.013, (0.021, -0.042, 0.01), scale=(1, 0.8, 1.1), m=hole, name='empty_eye')
    for k, x in enumerate((-0.026, 0.026)):
        ball(head, 0.012, (x, -0.042, -0.014), scale=(1, 0.4, 0.8), m=cheek, name=f'cheek{k}')
    box(head, (0.014, 0.006, 0.005), (0, -0.05, -0.027), m=lip, bev=0.002, name='mouth')
    for k, (a, b) in enumerate((((0.01, -0.047, 0.045), (0.018, -0.05, 0.025)), ((0.018, -0.05, 0.025), (0.012, -0.05, 0.016)), ((0.025, -0.045, 0.0), (0.035, -0.035, -0.022)))):
        rod(head, a, b, 0.0025, m=crack, seg=6, name=f'crack{k}')
    ball(head, 0.056, (0, 0.012, 0.018), scale=(1.02, 0.95, 0.9), m=hair, name='hair')
    for k, (x, ln, a) in enumerate(((-0.05, 0.1, 6), (-0.04, 0.08, -4), (0.05, 0.11, -8), (0.042, 0.075, 4), (0.0, 0.07, 0))):
        e = empty(f'lock{k}', head, (x, 0.02 if x else 0.045, -0.0), (a, 0, 0))
        ball(e, ln / 2, (0, 0, -ln / 2 + 0.01), scale=(0.28, 0.35, 1.0), m=hair, name=f'lock{k}')
    ball(head, 0.016, (0.035, 0.0, 0.05), scale=(1.4, 0.6, 0.8), m=ribbon, name='bow0')
    ball(head, 0.016, (0.052, 0.01, 0.042), scale=(1.4, 0.6, 0.8), m=ribbon, name='bow1')


# ---- lights


def build_deco_emergency_light(root):
    """A red rotating beacon on a short pole and a weighted, striped base."""
    dark = mat('beacon_dark', (0.04, 0.04, 0.045), 0.5, 0.5)
    dome_m = mat('beacon_red', (1.0, 0.1, 0.05), 0.0, 0.15, emit=(1.0, 0.06, 0.02), strength=1.8)
    beam = glow('beacon_beam', (1.0, 0.4, 0.25), 6.0)
    cyl(root, 0.11, 0.035, (0, 0, 0.0175), r2=0.1, m=dark, seg=28, axis='Z', bev=0.004, name='base')
    hazard = mat('reactor_hazard', (0.75, 0.55, 0.05), 0.2, 0.5)
    for k in range(10):
        a = R(k * 36)
        if k % 2 == 0:
            e = empty(f'stripe{k}', root, (math.cos(a) * 0.106, math.sin(a) * 0.106, 0.018), (0, 0, math.degrees(a) + 90))
            box(e, (0.04, 0.004, 0.03), (0, 0, 0), (0, 35, 0), hazard, bev=0, name=f'stripe{k}')
    cyl(root, 0.014, 0.4, (0, 0, 0.23), m=chrome_mat(), seg=12, axis='Z', name='pole')
    cyl(root, 0.05, 0.045, (0, 0, 0.45), r2=0.045, m=dark, seg=24, axis='Z', bev=0.004, name='housing')
    ball(root, 0.048, (0, 0, 0.475), scale=(1.0, 1.0, 1.25), m=dome_m, name='dome')
    box(root, (0.038, 0.004, 0.07), (0.008, -0.05, 0.5), (0, 0, 15), beam, bev=0.01, name='flash')
    for k in range(4):
        a = R(k * 90 + 45)
        rod(root, (math.cos(a) * 0.05, math.sin(a) * 0.05, 0.47), (math.cos(a) * 0.012, math.sin(a) * 0.012, 0.545), 0.0055, m=dark, seg=6, name=f'cage{k}')
    cyl(root, 0.018, 0.012, (0, 0, 0.55), m=dark, seg=14, axis='Z', name='cap')
    point_light('beacon_glow', root, (0, -0.1, 0.48), 0.6, (1.0, 0.15, 0.08), radius=0.04)


def build_deco_work_light(root):
    """A tripod work light: two halogen floodlights on a T-bar, a yellow mast, a black cable."""
    yellow = mat('work_yellow', (0.62, 0.42, 0.03), 0.3, 0.45)
    dark = mat('work_dark', (0.03, 0.03, 0.033), 0.5, 0.5)
    lens = mat('halogen', (1.0, 0.95, 0.8), 0.0, 0.1, emit=(1.0, 0.92, 0.72), strength=12.0)
    cable = mat('cable_black', (0.02, 0.02, 0.02), 0.0, 0.5)
    for k in range(3):
        a = R(k * 120 + 90)
        rod(root, (0, 0, 0.3), (math.cos(a) * 0.22, math.sin(a) * 0.22, 0.01), 0.011, m=yellow, name=f'leg{k}')
        box(root, (0.03, 0.03, 0.012), (math.cos(a) * 0.22, math.sin(a) * 0.22, 0.006), m=dark, bev=0.004, name=f'foot{k}')
    cyl(root, 0.02, 0.06, (0, 0, 0.3), m=dark, seg=14, axis='Z', name='hub')
    cyl(root, 0.015, 0.3, (0, 0, 0.45), m=yellow, seg=12, axis='Z', name='mast')
    cyl(root, 0.011, 0.18, (0, 0, 0.68), m=chrome_mat(), seg=12, axis='Z', name='mast_top')
    cyl(root, 0.02, 0.025, (0, 0, 0.61), m=dark, seg=14, axis='Z', name='clamp')
    cyl(root, 0.006, 0.04, (0.025, 0, 0.61), m=dark, seg=8, axis='X', name='clamp_knob')
    rod(root, (-0.17, 0, 0.77), (0.17, 0, 0.77), 0.011, m=dark, name='t_bar')
    for k, sx in enumerate((-1, 1)):
        h = empty(f'head{k}', root, (sx * 0.12, -0.01, 0.82), (-12, 0, sx * -6))
        box(h, (0.13, 0.06, 0.1), (0, 0.0, 0), m=dark, bev=0.01, name=f'housing{k}')
        box(h, (0.11, 0.006, 0.08), (0, -0.031, 0), m=lens, bev=0.004, name=f'lens{k}')
        for z in (-0.02, 0.02):
            box(h, (0.12, 0.006, 0.006), (0, -0.036, z), m=dark, bev=0, name=f'guard{k}{z}')
        for x in (-0.03, 0.03):
            box(h, (0.006, 0.006, 0.09), (x, -0.036, 0), m=dark, bev=0, name=f'guard_v{k}{x}')
        rod(h, (-0.04, 0.0, 0.05), (0.04, 0.0, 0.05), 0.007, m=dark, name=f'handle{k}')
        rod(root, (sx * 0.12, 0.0, 0.77), (sx * 0.12, 0.0, 0.79), 0.012, m=dark, name=f'mount{k}')
        point_light(f'flood{k}', h, (0, -0.12, 0), 0.5, (1.0, 0.92, 0.72), radius=0.04)
    for k, (a, b) in enumerate((((0.0, 0.016, 0.74), (0.0, 0.018, 0.35)), ((0.0, 0.018, 0.35), (0.05, 0.06, 0.012)), ((0.05, 0.06, 0.012), (0.2, 0.0, 0.01)))):
        rod(root, a, b, 0.007, m=cable, name=f'cable{k}')


def build_deco_light_pillar(root):
    """A sci-fi light pillar: an eight-sided dark column with glowing light strips, a lit cap."""
    white, grey, dark, cyan = scifi_mats()
    strip = glow('pillar_light', (0.45, 0.92, 1.0), 6.0)
    H = 0.94
    box(root, (0.32, 0.32, 0.05), (0, 0, 0.025), m=dark, bev=0.006, name='plinth')
    flat(cyl(root, 0.15, 0.05, (0, 0, 0.075), r2=0.13, m=grey, seg=8, axis='Z', rot=(0, 0, 22.5), name='base'))
    flat(cyl(root, 0.11, H - 0.2, (0, 0, 0.1 + (H - 0.2) / 2), m=grey, seg=8, axis='Z', rot=(0, 0, 22.5), name='shaft'))
    for k in range(8):
        a = R(k * 45)
        e = empty(f'strip{k}', root, (math.cos(a) * 0.1, math.sin(a) * 0.1, 0.1 + (H - 0.2) / 2), (0, 0, math.degrees(a) + 90))
        box(e, (0.026, 0.012, H - 0.26), (0, 0.0, 0), m=strip, bev=0.003, name=f'strip{k}')
    for z in (0.33, 0.6):
        flat(cyl(root, 0.122, 0.03, (0, 0, z), m=dark, seg=8, axis='Z', rot=(0, 0, 22.5), bev=0.003, name=f'band{z}'))
    flat(cyl(root, 0.13, 0.05, (0, 0, H - 0.075), r2=0.15, m=grey, seg=8, axis='Z', rot=(0, 0, 22.5), name='capital'))
    torus(root, 0.135, 0.008, (0, 0, H - 0.1), m=strip, seg=32, seg2=6, name='cap_ring')
    box(root, (0.32, 0.32, 0.05), (0, 0, H - 0.025), m=dark, bev=0.006, name='cap')
    point_light('pillar_glow', root, (0, -0.25, 0.5), 1.5, (0.45, 0.9, 1.0), radius=0.1)


def build_deco_candelabra(root):
    """A tall wrought-iron candelabra: curled feet, five dripping candles, small flames."""
    iron = mat('iron_black', (0.03, 0.028, 0.026), 0.6, 0.5)
    wax = mat('wax', (0.78, 0.74, 0.6), 0.0, 0.5, spec=0.4)
    flame = mat('candle_flame', (1.0, 0.5, 0.1), 0.0, 1.0, emit=(1.0, 0.45, 0.08), strength=3.0)
    core = mat('candle_core', (1.0, 0.85, 0.5), 0.0, 1.0, emit=(1.0, 0.85, 0.45), strength=6.0)
    for k in range(3):
        a = R(k * 120 + 90)
        rod(root, (0, 0, 0.08), (math.cos(a) * 0.11, math.sin(a) * 0.11, 0.015), 0.011, m=iron, name=f'foot{k}')
        torus(root, 0.018, 0.006, (math.cos(a) * 0.12, math.sin(a) * 0.12, 0.02), (90, 0, math.degrees(a) + 90), m=iron, seg=14, seg2=6, name=f'curl{k}')
    cyl(root, 0.012, 0.5, (0, 0, 0.33), m=iron, seg=12, axis='Z', name='stem')
    for z in (0.09, 0.3, 0.5):
        ball(root, 0.024, (0, 0, z), scale=(1, 1, 0.8), m=iron, name=f'knop{z}')
    rod(root, (-0.19, 0, 0.6), (0.19, 0, 0.6), 0.01, m=iron, name='arm')
    for sx in (-1, 1):
        rod(root, (sx * 0.04, 0, 0.6), (sx * 0.1, 0, 0.56), 0.008, m=iron, name=f'brace{sx}')
    cups = ((-0.19, 0.6, 0.09), (-0.1, 0.6, 0.12), (0.0, 0.62, 0.15), (0.1, 0.6, 0.11), (0.19, 0.6, 0.08))
    for k, (x, z, ln) in enumerate(cups):
        if x not in (-0.19, 0.19):
            rod(root, (x, 0, 0.6), (x, 0, z), 0.008, m=iron, name=f'riser{k}')
        else:
            rod(root, (x, 0, 0.6), (x, 0, z + 0.005), 0.009, m=iron, name=f'riser{k}')
        cyl(root, 0.03, 0.012, (x, 0, z + 0.006), r2=0.024, m=iron, seg=20, axis='Z', name=f'cup{k}')
        cyl(root, 0.016, ln, (x, 0, z + 0.012 + ln / 2), m=wax, seg=14, axis='Z', name=f'candle{k}')
        for j in range(2):
            ball(root, 0.006, (x + (0.012 if j else -0.008), -0.012, z + 0.012 + ln * (0.75 - j * 0.35)), scale=(1, 1, 2.2), m=wax, name=f'drip{k}{j}')
        top = z + 0.012 + ln
        cyl(root, 0.0025, 0.012, (x, 0, top + 0.006), m=STRAP(), seg=6, axis='Z', name=f'wick{k}')
        ball(root, 0.021, (x, 0, top + 0.034), scale=(0.75, 0.75, 1.7), m=flame, name=f'flame{k}')
        ball(root, 0.011, (x, -0.012, top + 0.026), scale=(0.8, 0.8, 1.6), m=core, name=f'flame_core{k}')
    point_light('candle_glow', root, (0, -0.12, 0.78), 0.6, (1.0, 0.65, 0.3), radius=0.05)


def build_deco_brazier(root):
    """An iron fire bowl on three legs, heaped with glowing coals and flames."""
    iron = mat('iron_black', (0.03, 0.028, 0.026), 0.6, 0.5)
    iron_hot = mat('iron_hot', (0.08, 0.04, 0.025), 0.6, 0.5)
    coal = mat('coal', (0.03, 0.025, 0.022), 0.0, 0.9)
    ember = mat('ember', (1.0, 0.3, 0.05), 0.0, 0.6, emit=(1.0, 0.28, 0.04), strength=3.0)
    flame = mat('fire_outer', (1.0, 0.32, 0.04), 0.0, 1.0, emit=(1.0, 0.3, 0.03), strength=2.6)
    flame_mid = mat('fire_mid', (1.0, 0.6, 0.12), 0.0, 1.0, emit=(1.0, 0.58, 0.1), strength=3.5)
    core = mat('fire_core', (1.0, 0.85, 0.5), 0.0, 1.0, emit=(1.0, 0.85, 0.45), strength=6.0)
    BZ = 0.3
    for k in range(3):
        a = R(k * 120 + 90)
        rod(root, (math.cos(a) * 0.1, math.sin(a) * 0.1, BZ + 0.02), (math.cos(a) * 0.17, math.sin(a) * 0.17, 0.02), 0.013, m=iron, name=f'leg{k}')
        ball(root, 0.02, (math.cos(a) * 0.17, math.sin(a) * 0.17, 0.016), m=iron, name=f'foot{k}')
    torus(root, 0.125, 0.008, (0, 0, 0.14), m=iron, seg=32, seg2=6, name='brace')
    tube(root, 0.09, 0.17, 0.012, 0.11, (0, 0, BZ + 0.055), m=iron, seg=36, name='bowl')
    cyl(root, 0.09, 0.012, (0, 0, BZ + 0.006), m=iron, seg=32, axis='Z', name='bowl_floor')
    torus(root, 0.17, 0.012, (0, 0, BZ + 0.11), m=iron_hot, seg=36, seg2=8, name='rim')
    import random
    rnd = random.Random(4)
    for k in range(16):
        a = rnd.uniform(0, math.tau)
        rr = rnd.uniform(0.0, 0.13)
        ball(root, rnd.uniform(0.025, 0.04), (math.cos(a) * rr, math.sin(a) * rr, BZ + 0.1 + rnd.uniform(0, 0.02)), scale=(1, 1, 0.7), m=ember if k % 3 else coal, name=f'coal{k}')
    for k, (x, y, hgt, tilt) in enumerate(((0.0, 0.0, 0.2, 0), (-0.07, 0.01, 0.14, -14), (0.07, -0.01, 0.15, 12), (-0.02, -0.06, 0.11, -6), (0.04, 0.05, 0.12, 8))):
        e = empty(f'flame{k}', root, (x, y, BZ + 0.11), (0, tilt, 0))
        ball(e, hgt / 2, (0, 0, hgt / 2), scale=(0.42, 0.42, 1.0), m=flame, name=f'flame{k}')
        ball(e, hgt / 3, (0, -0.012, hgt / 3), scale=(0.4, 0.4, 1.0), m=flame_mid, name=f'flame_mid{k}')
        if k == 0:
            ball(e, hgt / 5, (0, -0.02, hgt / 4), scale=(0.45, 0.45, 1.0), m=core, name='flame_core')
    for k, (x, z) in enumerate(((-0.05, 0.62), (0.04, 0.66), (0.09, 0.57), (-0.1, 0.55))):
        ball(root, 0.007, (x, -0.04, z), m=core, name=f'spark{k}')
    point_light('fire_glow', root, (0, -0.15, BZ + 0.15), 1.6, (1.0, 0.5, 0.15), radius=0.06)


# ---- pickups


def build_pickup_battery(root):
    """A chunky flashlight battery standing up, its charge band glowing green."""
    body = mat('battery_body', (0.04, 0.04, 0.045), 0.3, 0.4)
    cap = mat('battery_cap', (0.6, 0.45, 0.2), 1.0, 0.3)
    charge = glow('battery_charge', (0.2, 1.0, 0.3), 3.5)
    cyl(root, 0.04, 0.12, (0, 0, 0.06), m=body, seg=28, axis='Z', name='body')
    cyl(root, 0.039, 0.012, (0, 0, 0.126), m=cap, seg=28, axis='Z', name='top')
    cyl(root, 0.013, 0.012, (0, 0, 0.138), m=cap, seg=16, axis='Z', name='nub')
    cyl(root, 0.039, 0.008, (0, 0, 0.004), m=cap, seg=28, axis='Z', name='bottom')
    cyl(root, 0.0415, 0.045, (0, 0, 0.065), m=charge, seg=28, axis='Z', name='charge')
    for k in range(4):
        e = empty(f'gap{k}', root, (0, 0, 0.065), (0, 0, k * 45 - 112))
        box(e, (0.006, 0.086, 0.047), (0, 0, 0), m=body, bev=0, name=f'gap{k}')
    cyl(root, 0.0412, 0.012, (0, 0, 0.105), m=YELLOW(), seg=28, axis='Z', name='stripe')


def build_pickup_vial(root):
    """A small glass vial of bright red medicine with a rubber stopper and a crimped cap."""
    glass = see_through('vial_glass', (0.75, 0.85, 0.85), 0.3, rough=0.05)
    liquid = mat('vial_red', (0.8, 0.05, 0.08), 0.0, 0.15, emit=(0.9, 0.06, 0.1), strength=0.9)
    cyl(root, 0.017, 0.06, (0, 0, 0.032), m=liquid, seg=20, axis='Z', name='liquid')
    cyl(root, 0.02, 0.085, (0, 0, 0.0425), m=glass, seg=20, axis='Z', name='glass')
    cyl(root, 0.021, 0.018, (0, 0, 0.094), m=mat('vial_cap', (0.6, 0.62, 0.64), 0.9, 0.3), seg=20, axis='Z', name='cap')
    cyl(root, 0.012, 0.01, (0, 0, 0.107), m=mat('vial_stopper', (0.5, 0.05, 0.04), 0.0, 0.6), seg=16, axis='Z', name='stopper')
    box(root, (0.026, 0.004, 0.026), (0, -0.0205, 0.045), m=WHITE_CASE(), bev=0.001, name='label')
    box(root, (0.016, 0.006, 0.005), (0, -0.021, 0.045), m=GREEN(), bev=0, name='cross_h')
    box(root, (0.005, 0.006, 0.016), (0, -0.021, 0.045), m=GREEN(), bev=0, name='cross_v')


def build_pickup_medkit(root):
    """A large medkit: a white case with a green lid band, a big cross, two handles and a side pouch."""
    box(root, (0.42, 0.24, 0.17), (0, 0, 0.085), m=WHITE_CASE(), bev=0.02, name='case')
    box(root, (0.425, 0.245, 0.05), (0, 0, 0.15), m=GREEN(), bev=0.012, name='lid_band')
    box(root, (0.425, 0.245, 0.012), (0, 0, 0.12), m=mat('case_seam', (0.35, 0.35, 0.33), 0, 0.6), bev=0.004, name='seam')
    box(root, (0.16, 0.006, 0.12), (0, -0.122, 0.07), m=GREEN(), bev=0.004, name='front_label')
    box(root, (0.11, 0.008, 0.032), (0, -0.125, 0.07), m=WHITE_CASE(), bev=0.002, name='cross_h')
    box(root, (0.032, 0.008, 0.1), (0, -0.125, 0.07), m=WHITE_CASE(), bev=0.002, name='cross_v')
    for x in (-0.16, 0.16):
        box(root, (0.035, 0.012, 0.035), (x, -0.125, 0.12), m=GUNMETAL(), bev=0.004, name=f'latch{x}')
    box(root, (0.15, 0.025, 0.024), (0, 0, 0.215), m=POLY(), bev=0.01, name='handle')
    for x in (-0.065, 0.065):
        box(root, (0.02, 0.025, 0.04), (x, 0, 0.195), m=POLY(), bev=0.007, name=f'handle_post{x}')
    box(root, (0.04, 0.16, 0.1), (0.228, 0, 0.065), m=mat('pouch_green', (0.04, 0.3, 0.12), 0.0, 0.8), bev=0.014, name='pouch')
    box(root, (0.044, 0.16, 0.025), (0.229, 0, 0.11), m=STRAP(), bev=0.006, name='pouch_flap')


def build_pickup_helmet(root):
    """A light armour helmet in the armour's blue: a dome, a rim, side rails, a mount and a chin strap."""
    shell = ARMOR_BLUE()
    plate = ARMOR_PLATE()
    dome(root, 0.1, (0, 0, 0.02), scale=(0.95, 1.08, 0.88), m=shell, name='dome')
    tube(root, 0.098, 0.096, 0.01, 0.024, (0, 0, 0.02), m=shell, seg=40, name='rim')
    for sx in (-1, 1):
        e = empty(f'rail{sx}', root, (sx * 0.088, 0.0, 0.055), (0, sx * 30, 0))
        box(e, (0.012, 0.08, 0.018), m=plate, bev=0.003, name=f'rail{sx}')
        rod(root, (sx * 0.085, -0.02, 0.02), (sx * 0.05, -0.07, -0.02), 0.006, m=STRAP(), name=f'chin{sx}')
    rod(root, (-0.05, -0.07, -0.02), (0.05, -0.07, -0.02), 0.006, m=STRAP(), name='chin')
    box(root, (0.05, 0.016, 0.03), (0, -0.098, 0.065), (-25, 0, 0), plate, bev=0.005, name='mount')
    box(root, (0.12, 0.006, 0.014), (0, -0.098, 0.03), (-10, 0, 0), YELLOW(), bev=0.002, name='stripe')


def build_ammo_heavy(root):
    """A black box of heavy rounds, lid open: long brass cases with copper points standing in rows."""
    black = mat('heavy_box', (0.05, 0.05, 0.055), 0.2, 0.55)
    copper = mat('copper', (0.55, 0.25, 0.1), 1.0, 0.35)
    box(root, (0.2, 0.12, 0.07), (0, 0, 0.035), m=black, bev=0.004, name='box')
    box(root, (0.2, 0.012, 0.11), (0, 0.068, 0.12), rot=(-16, 0, 0), m=black, bev=0.003, name='lid')
    box(root, (0.14, 0.004, 0.025), (0, -0.0605, 0.04), m=YELLOW(), bev=0.001, name='band')
    for row in range(2):
        for col in range(4):
            x = -0.066 + col * 0.044
            y = -0.025 + row * 0.045
            cyl(root, 0.0135, 0.075, (x, y, 0.08), m=BRASS(), seg=14, axis='Z', name=f'case{row}{col}')
            cyl(root, 0.0125, 0.04, (x, y, 0.1375), m=copper, r2=0.003, seg=14, axis='Z', name=f'tip{row}{col}')
    for k, x in enumerate((-0.03, 0.02)):
        cyl(root, 0.0135, 0.075, (x, -0.1 - k * 0.005, 0.0135), (0, 0, 8 - 20 * k), BRASS(), seg=14, axis='X', name=f'loose{k}')
        cyl(root, 0.0125, 0.04, (x + 0.057, -0.1 - k * 0.005 + (0.008 - 0.02 * k), 0.0135), (0, 0, 8 - 20 * k), copper, r2=0.003, seg=14, axis='X', name=f'loose_tip{k}')


def build_ammo_grenades(root):
    """An open olive crate of four fat grenade rounds, one more lying in front."""
    olive = mat('grenade_crate', (0.14, 0.17, 0.08), 0.1, 0.7)
    head = mat('grenade_head', (0.12, 0.14, 0.07), 0.3, 0.45)
    alu = mat('grenade_case', (0.5, 0.5, 0.48), 0.9, 0.35)
    box(root, (0.26, 0.11, 0.06), (0, 0, 0.03), m=olive, bev=0.005, name='crate')
    box(root, (0.26, 0.012, 0.1), (0, 0.065, 0.1), rot=(-20, 0, 0), m=olive, bev=0.004, name='lid')
    box(root, (0.1, 0.004, 0.02), (-0.05, -0.0565, 0.03), m=YELLOW(), bev=0.001, name='stencil')

    def round_(parent, loc, rot, name):
        e = empty(name, parent, loc, rot)
        cyl(e, 0.024, 0.045, (0, 0, 0.0225), m=alu, seg=20, axis='Z', name=f'{name}_case')
        cyl(e, 0.0255, 0.006, (0, 0, 0.003), m=alu, seg=20, axis='Z', name=f'{name}_rim')
        cyl(e, 0.024, 0.02, (0, 0, 0.055), m=head, seg=20, axis='Z', name=f'{name}_head')
        cyl(e, 0.0245, 0.01, (0, 0, 0.068), m=YELLOW(), seg=20, axis='Z', name=f'{name}_band')
        dome(e, 0.024, (0, 0, 0.073), scale=(1, 1, 0.9), m=head, name=f'{name}_nose')
        cyl(e, 0.008, 0.008, (0, 0, 0.097), m=BRASS(), seg=12, axis='Z', name=f'{name}_fuse')

    for k in range(4):
        round_(root, (-0.09 + k * 0.06, 0.0, 0.02), (0, 0, 0), f'round{k}')
    round_(root, (-0.04, -0.1, 0.024), (0, 90, 14), 'loose')


def build_ammo_cells(root):
    """An energy cell pack: three glowing cells between steel plates, a carry handle."""
    frame = mat('cell_frame', (0.1, 0.105, 0.115), 0.7, 0.35)
    cell = mat('cell_glow', (0.25, 0.9, 1.0), 0.0, 0.2, emit=(0.2, 0.85, 1.0), strength=3.5)
    band = mat('cell_band', (0.03, 0.06, 0.08), 0.5, 0.4)
    box(root, (0.22, 0.09, 0.025), (0, 0, 0.0125), m=frame, bev=0.006, name='bottom')
    box(root, (0.22, 0.09, 0.025), (0, 0, 0.152), m=frame, bev=0.006, name='top')
    for k, x in enumerate((-0.065, 0.0, 0.065)):
        cyl(root, 0.027, 0.115, (x, 0, 0.0825), m=cell, seg=20, axis='Z', name=f'cell{k}')
        for z in (0.045, 0.12):
            cyl(root, 0.0285, 0.01, (x, 0, z), m=band, seg=20, axis='Z', name=f'cell_band{k}{z}')
    for sx in (-1, 1):
        box(root, (0.012, 0.09, 0.13), (sx * 0.104, 0, 0.0825), m=frame, bev=0.003, name=f'side{sx}')
    box(root, (0.1, 0.02, 0.016), (0, 0, 0.195), m=POLY(), bev=0.007, name='handle')
    for x in (-0.04, 0.04):
        box(root, (0.014, 0.02, 0.03), (x, 0, 0.178), m=POLY(), bev=0.004, name=f'handle_post{x}')
    point_light('cell_glow', root, (0, -0.12, 0.08), 0.15, (0.2, 0.85, 1.0), radius=0.03)


# ---- wall stations (drawn like the switches: flat on, 0.5 m across the picture)


def build_charger(root, on):
    """A flashlight charging station: a flashlight in its cradle, a bolt sign, charge bars and a lamp."""
    plate = mat('charger_plate', (0.22, 0.25, 0.29), 0.6, 0.38)
    dark = mat('charger_dark', (0.03, 0.035, 0.04), 0.3, 0.55)
    W, H = 0.3, 0.4
    box(root, (W, 0.03, H), (0, 0, 0), m=plate, bev=0.012, name='plate')
    for x in (-W / 2 + 0.022, W / 2 - 0.022):
        for z in (-H / 2 + 0.022, H / 2 - 0.022):
            cyl(root, 0.009, 0.008, (x, -0.017, z), m=GUNMETAL(), seg=10, name=f'screw{x}{z}', axis='Y')
    box(root, (0.22, 0.004, 0.014), (0, -0.016, -H / 2 + 0.045), m=YELLOW(), bev=0.001, name='hazard')
    # The bolt sign at the top.
    cyl(root, 0.045, 0.01, (0, -0.018, 0.13), m=dark, seg=28, axis='Y', name='sign_disc')
    bolt = [(0.008, 0.032), (-0.014, -0.002), (0.0, -0.002), (-0.01, -0.032), (0.016, 0.006), (0.002, 0.006), (0.014, 0.032)]
    bolt_m = glow('bolt_lit', (1.0, 0.8, 0.15), 4.0) if on else mat('bolt_dim', (0.2, 0.18, 0.12), 0.2, 0.5)
    front_plate(root, [(x * 1.2, z * 1.2) for x, z in bolt], 0.004, (0, -0.023, 0.13), bolt_m, name='bolt')
    # The cradle and the flashlight standing in it.
    box(root, (0.085, 0.012, 0.21), (-0.04, -0.019, -0.03), m=dark, bev=0.008, name='cradle')
    if on:
        box(root, (0.095, 0.006, 0.006), (-0.04, -0.026, -0.13), m=glow('charger_strip', (0.2, 0.9, 1.0), 4.0), bev=0, name='cradle_light')
    fl = mat('flashlight_body', (0.55, 0.4, 0.03), 0.2, 0.45)
    cyl(root, 0.021, 0.13, (-0.04, -0.045, -0.06), m=fl, seg=18, axis='Z', name='torch_body')
    cyl(root, 0.03, 0.045, (-0.04, -0.045, 0.025), r2=0.033, m=fl, seg=20, axis='Z', name='torch_head')
    cyl(root, 0.034, 0.008, (-0.04, -0.045, 0.05), m=chrome_mat(), seg=20, axis='Z', name='torch_bezel')
    for k, z in enumerate((-0.1, -0.06, -0.02)):
        cyl(root, 0.0215, 0.008, (-0.04, -0.045, z), m=STRAP(), seg=18, axis='Z', name=f'torch_grip{k}')
    box(root, (0.012, 0.012, 0.02), (-0.04, -0.068, -0.02), m=chrome_mat(), bev=0.003, name='torch_switch')
    for z in (-0.1, 0.0):
        box(root, (0.07, 0.014, 0.014), (-0.04, -0.06, z), m=GUNMETAL(), bev=0.003, name=f'clamp{z}')
    # Charge bars: lit from the bottom up when charging, all dark when spent.
    lit = ((0.2, 1.0, 0.3), (0.2, 1.0, 0.3), (0.2, 1.0, 0.3), (1.0, 0.75, 0.1), None)
    for i in range(5):
        c = lit[i] if on else None
        m = glow(f'bar_lit{i}', c, 4.0) if c else mat('bar_off', (0.05, 0.06, 0.05), 0.0, 0.4)
        box(root, (0.045, 0.008, 0.02), (0.075, -0.019, -0.11 + i * 0.032), m=m, bev=0.002, name=f'bar{i}')
    box(root, (0.06, 0.006, 0.17), (0.075, -0.016, -0.046), m=dark, bev=0.004, name='bar_frame')
    lamp(root, on, (0.105, -0.02, 0.145))


def build_medic(root, on):
    """A wall health station: an enamel cabinet, a big cross panel, a nozzle, a charge gauge, a lamp."""
    enamel = mat('medic_enamel', (0.6, 0.61, 0.58), 0.3, 0.4)
    frame = mat('medic_frame', (0.18, 0.2, 0.2), 0.6, 0.4)
    dark = mat('medic_dark', (0.03, 0.035, 0.035), 0.3, 0.55)
    W, H = 0.32, 0.4
    box(root, (W + 0.02, 0.025, H + 0.02), (0, 0.012, 0), m=frame, bev=0.008, name='back')
    box(root, (W, 0.05, H), (0, -0.01, 0), m=enamel, bev=0.016, name='cabinet')
    for x in (-W / 2 + 0.022, W / 2 - 0.022):
        for z in (-H / 2 + 0.022, H / 2 - 0.022):
            cyl(root, 0.008, 0.008, (x, -0.037, z), m=GUNMETAL(), seg=10, name=f'screw{x}{z}', axis='Y')
    # The cross panel: glowing green with a white cross when it has charge, dark when empty.
    panel = glow('medic_panel_on', (0.05, 0.75, 0.3), 2.2) if on else mat('medic_panel_off', (0.04, 0.08, 0.06), 0.1, 0.35)
    cross = glow('medic_cross_on', (0.9, 1.0, 0.95), 3.0) if on else mat('medic_cross_off', (0.22, 0.24, 0.23), 0.1, 0.4)
    box(root, (0.21, 0.012, 0.19), (0, -0.038, 0.075), m=dark, bev=0.008, name='panel_frame')
    box(root, (0.19, 0.008, 0.17), (0, -0.043, 0.075), m=panel, bev=0.004, name='panel')
    box(root, (0.13, 0.008, 0.042), (0, -0.047, 0.075), m=cross, bev=0.002, name='cross_h')
    box(root, (0.042, 0.008, 0.13), (0, -0.047, 0.075), m=cross, bev=0.002, name='cross_v')
    # The dispenser: a dark slot with a chrome nozzle.
    box(root, (0.12, 0.01, 0.05), (-0.04, -0.038, -0.09), m=dark, bev=0.006, name='slot')
    cyl(root, 0.012, 0.03, (-0.04, -0.045, -0.075), m=chrome_mat(), seg=12, axis='Z', name='nozzle')
    ball(root, 0.012, (-0.04, -0.045, -0.092), m=chrome_mat(), name='nozzle_tip')
    # Charge gauge: five bars, full or empty.
    for i in range(5):
        m = glow('medic_bar_on', (0.2, 1.0, 0.35), 4.0) if on else mat('bar_off', (0.05, 0.06, 0.05), 0.0, 0.4)
        box(root, (0.014, 0.008, 0.026), (0.065 + i * 0.019, -0.038, -0.09), m=m, bev=0.002, name=f'gauge{i}')
    box(root, (0.11, 0.006, 0.04), (0.103, -0.035, -0.09), m=dark, bev=0.003, name='gauge_frame')
    lamp(root, on, (0.12, -0.04, -0.15))
    box(root, (0.16, 0.004, 0.012), (-0.04, -0.036, -0.155), m=YELLOW(), bev=0.001, name='hazard')


PACK_DECOR = {
    # id: (builder, turn about the vertical axis, camera elevation, map units across the picture)
    'deco_generator': (build_deco_generator, 28, 12, 1.0),
    'deco_pipes': (build_deco_pipes, 18, 8, 1.0),
    'deco_gas_tanks': (build_deco_gas_tanks, 14, 12, 1.0),
    'deco_workbench': (build_deco_workbench, -22, 14, 1.0),
    'deco_oil_drum': (build_deco_oil_drum, 0, 14, 1.0),
    'deco_electric_cabinet': (build_deco_electric_cabinet, 22, 8, 1.0),
    'deco_tool_cart': (build_deco_tool_cart, -26, 14, 1.0),
    'deco_pallet_boxes': (build_deco_pallet_boxes, 28, 14, 1.0),
    'deco_weapon_rack': (build_deco_weapon_rack, 16, 10, 1.0),
    'deco_ammo_crates': (build_deco_ammo_crates, -22, 12, 1.0),
    'deco_radio_set': (build_deco_radio_set, 20, 14, 1.0),
    'deco_army_cot': (build_deco_army_cot, 20, 18, 1.0),
    'deco_hedgehog': (build_deco_hedgehog, 15, 12, 1.0),
    'deco_searchlight': (build_deco_searchlight, -35, 12, 1.0),
    'deco_jerry_cans': (build_deco_jerry_cans, 12, 14, 0.5),
    'deco_footlocker': (build_deco_footlocker, -20, 18, 1.0),
    'deco_cryo_pod': (build_deco_cryo_pod, 16, 8, 1.0),
    'deco_reactor_core': (build_deco_reactor_core, 0, 8, 1.0),
    'deco_holo_terminal': (build_deco_holo_terminal, -18, 10, 1.0),
    'deco_server_rack': (build_deco_server_rack, 20, 8, 1.0),
    'deco_specimen_tank': (build_deco_specimen_tank, 0, 8, 1.0),
    'deco_energy_pylon': (build_deco_energy_pylon, 0, 8, 1.0),
    'deco_alien_pod': (build_deco_alien_pod, 0, 14, 1.0),
    'deco_cargo_container': (build_deco_cargo_container, 28, 12, 1.0),
    'deco_hospital_bed': (build_deco_hospital_bed, 24, 14, 1.0),
    'deco_wheelchair': (build_deco_wheelchair, -38, 12, 1.0),
    'deco_iv_stand': (build_deco_iv_stand, 0, 8, 1.0),
    'deco_body_bag': (build_deco_body_bag, 14, 26, 1.0),
    'deco_medicine_cabinet': (build_deco_medicine_cabinet, 20, 8, 1.0),
    'deco_operating_table': (build_deco_operating_table, 22, 16, 1.0),
    'deco_rusty_cage': (build_deco_rusty_cage, 24, 10, 1.0),
    'deco_broken_doll': (build_deco_broken_doll, -14, 14, 0.5),
    'deco_emergency_light': (build_deco_emergency_light, 0, 8, 1.0),
    'deco_work_light': (build_deco_work_light, -15, 8, 1.0),
    'deco_light_pillar': (build_deco_light_pillar, 0, 4, 1.0),
    'deco_candelabra': (build_deco_candelabra, 0, 8, 1.0),
    'deco_brazier': (build_deco_brazier, 0, 14, 1.0),
}
PACK_PICKUPS = {
    # id: (builder, turn about the vertical axis, camera elevation)
    'pickup_battery': (build_pickup_battery, -20, 16),
    'pickup_vial': (build_pickup_vial, -10, 14),
    'pickup_medkit': (build_pickup_medkit, -22, 16),
    'pickup_helmet': (build_pickup_helmet, -25, 18),
    'ammo_heavy': (build_ammo_heavy, -18, 20),
    'ammo_grenades': (build_ammo_grenades, -15, 20),
    'ammo_cells': (build_ammo_cells, -20, 16),
}
PACK_WALL = {
    'wall_charger_off': lambda root: build_charger(root, False),
    'wall_charger_on': lambda root: build_charger(root, True),
    'wall_medic_off': lambda root: build_medic(root, False),
    'wall_medic_on': lambda root: build_medic(root, True),
}
PACK_OF = {
    # Words that pick a group: npm run art:models -- military (or industrial, scifi, horror,
    # lights, supplies, stations); 'packs' picks all of them.
    'industrial': ('deco_generator', 'deco_pipes', 'deco_gas_tanks', 'deco_workbench', 'deco_oil_drum', 'deco_electric_cabinet', 'deco_tool_cart', 'deco_pallet_boxes'),
    'military': ('deco_weapon_rack', 'deco_ammo_crates', 'deco_radio_set', 'deco_army_cot', 'deco_hedgehog', 'deco_searchlight', 'deco_jerry_cans', 'deco_footlocker'),
    'scifi': ('deco_cryo_pod', 'deco_reactor_core', 'deco_holo_terminal', 'deco_server_rack', 'deco_specimen_tank', 'deco_energy_pylon', 'deco_alien_pod', 'deco_cargo_container'),
    'horror': ('deco_hospital_bed', 'deco_wheelchair', 'deco_iv_stand', 'deco_body_bag', 'deco_medicine_cabinet', 'deco_operating_table', 'deco_rusty_cage', 'deco_broken_doll'),
    'lights': ('deco_emergency_light', 'deco_work_light', 'deco_light_pillar', 'deco_candelabra', 'deco_brazier'),
    'supplies': tuple(PACK_PICKUPS),
    'stations': tuple(PACK_WALL),
}


def pack_wanted(item_id, deco=False):
    """No list given, the item's own id, its group's word, 'packs', or 'deco' for a decoration."""
    if not ONLY or item_id in ONLY or 'packs' in ONLY or (deco and ('deco' in ONLY or 'decor' in ONLY)):
        return True
    return any(word in ONLY and item_id in ids for word, ids in PACK_OF.items())


# --------------------------------------------------------------------- firearms (weapon packs)
# The firearms of the weapon packs (src/assets/builtin/weapons/packs/firearms-*): real-world types,
# each a variant of one of the game's guns (its `base`) with a model, hands, firing, reload and sight
# pictures and a pickup of its own. They are not part of the default run: ask for them by id, or by a
# group word (fa-pistols, fa-shotguns, fa-rifles, fa-smgs, fa-precision, fa-heavy, fa-ammo, or
# firearms for all), rendered into their own folder:
#   node tools/art/blender-queue.mjs tools/art/models.py -- tools/art/out/firearms compact_pistol,fa-shotguns
# <id>_hip: the pictures but not the sight ones, <id>_aim: only the sight pictures, <id>_reload: only
# the reloads, <id>_pickup: only the pickup, <id>@<frame>: one picture.
# tools/art/firearm_sprites.py turns the renders into the packs.
#
# Each family keeps its grip, trigger and magazine where the game's own gun of that kind has them, so
# that gun's holds and reloads fit (fa_hold moves a hold along the gun). Moving parts are empties at
# the gun's origin (so a hold on them is given in the gun's space), except those that turn on a pin.

FA = {}  # id -> {'build', 'group', 'pickup': (loc, rot, camera elevation)}
FA_PUFF = set()  # weapons whose discharge is a puff of smoke (grenade launchers, mortars)
FA_AMMO = {}  # ammunition pickups: id -> (builder, turn, camera elevation)
FA_GROUPS = ('pistols', 'shotguns', 'rifles', 'smgs', 'precision', 'heavy')
SOMETIMES = SOMETIMES + ('new_round', 'cartridge', 'smoke', 'new_mag', 'new_clip', 'spent', 'new_tube', 'new_box', 'new_drum', 'new_mag_l')
FA_TAN = lambda: mat('fa_tan', (0.3, 0.22, 0.13), 0.0, 0.62)
FA_OD = lambda: mat('fa_od', (0.11, 0.125, 0.07), 0.0, 0.62)
FA_GREY = lambda: mat('fa_grey', (0.15, 0.155, 0.16), 0.0, 0.6)
FA_PARK = lambda: mat('fa_parkerized', (0.1, 0.105, 0.1), 0.5, 0.55)
FA_WALNUT = lambda: mat('fa_walnut', (0.2, 0.08, 0.03), 0.0, 0.4)
FA_BEECH = lambda: mat('fa_beech', (0.4, 0.2, 0.07), 0.0, 0.5)
FA_ORANGE = lambda: mat('fa_orange', (0.85, 0.2, 0.02), 0.0, 0.42)
FA_NICKEL = lambda: mat('fa_nickel', (0.6, 0.6, 0.58), 1.0, 0.22)
FA_CASE = lambda: mat('case_steel', (0.26, 0.25, 0.24), 1.0, 0.38)
FA_BORE = lambda: mat('bore', (0.005, 0.005, 0.005), 0.0, 1.0)
FA_PAPER = lambda: mat('fa_paper', (0.72, 0.68, 0.56), 0.0, 0.8)
FA_SMOKE = lambda: mat('smoke', (0.42, 0.41, 0.39), 0.0, 1.0)
FA_UP12 = Vector(UP12)
PISTOL_GUARD = ([(0.004, -0.005), (0.042, -0.005), (0.047, 0.004), (0.045, 0.021)], (0.023, 0.02, 0.002))
REV_GUARD = ([(0.005, -0.019), (0.034, -0.021), (0.042, -0.011), (0.042, 0.007)], (0.019, 0.004, -0.014))


def fa_add(wid, group, build, view, scale, holds, frames, reloads, flash, aim=None, pickup=((0, 0, 0.015), (0, 90, 30), 14)):
    """Register a pack firearm: its builder, how it sits in view (as VIEW, VIEW_SCALE), its hands (as
    HOLDS), firing frames (as FRAMES), reloads (as RELOADS, or a function of the id giving them), muzzle
    flash size and sight pictures (as AIM; the rear and front sight points come from the builder)."""
    FA[wid] = {'build': build, 'group': group, 'pickup': pickup}
    VIEW[wid], VIEW_SCALE[wid], HOLDS[wid], FLASH_SIZE[wid] = view, scale, holds, flash
    FRAMES[wid] = dict(frames)
    if aim:
        AIM[wid] = aim
    for k, fr in enumerate(reloads(wid) if callable(reloads) else reloads, 1):
        f = f'reload{k}'
        FRAMES[wid][f] = (fr['off'], fr['rot'], False, fr.get('set'))
        POSES[(wid, f)] = {'frame': f, 'set': fr.get('set'), 'holds': fr['holds'], 'reload': True}


def fa_hold(h, dy=0.0, dz=0.0, dx=0.0, **changes):
    """A hold moved along the gun by (dx, dy, dz) (its handle, trigger and thumb points), then changed."""
    out = dict(h)
    for k in ('at', 'trigger', 'thumb'):
        v = out.get(k)
        if isinstance(v, tuple):
            out[k] = (v[0] + dx, v[1] + dy, v[2] + dz)
    out.update(changes)
    return out


def fa_shift(pts, dy=0.0, dz=0.0):
    return [(y + dy, z + dz) for y, z in pts]


def fa_inset(pts, ky=0.8, kz=0.8, dy=0.0, dz=0.0):
    """An outline shrunk towards its middle (a grip panel inside a grip)."""
    cy, cz = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
    return [(cy + (y - cy) * ky + dy, cz + (z - cz) * kz + dz) for y, z in pts]


def fa_guard(root, loop, trig, m=None, name='guard'):
    """An open trigger guard (bars along `loop`) and a trigger (y, top z, bottom z) the finger can rest on."""
    m = m or POLY()
    for k, (a, b) in enumerate(zip(loop, loop[1:])):
        bar(root, a, b, 0.012, 0.0045, m, f'{name}{k}')
    y, zt, zb = trig
    mid = (zt + zb) / 2
    prof = [(y - 0.0025, zt), (y + 0.0025, zt), (y + 0.003, mid), (y + 0.0055, zb), (y + 0.002, zb), (y - 0.0015, mid)]
    prism(root, prof, 0.006, m=BLUED(), bev=0.0008, name='trigger')


def fa_reddot(parent, y, z, length=0.05, width=0.028, height=0.032, m=None, name='dot'):
    """An open red-dot sight on a base at height z, centred at y: walls, roof, a glass edge and the dot.
    Returns (rear, sight): the points the eye lines up in the sight pictures."""
    m = m or POLY()
    wall = 0.004
    box(parent, (width, length, 0.007), (0, y, z + 0.0035), m=m, bev=0.002, name=f'{name}_base')
    zc = z + 0.007 + (height - 0.011) / 2
    for s in (-1, 1):
        box(parent, (wall, length, height - 0.007), (s * (width - wall) / 2, y, z + 0.007 + (height - 0.007) / 2), m=m, bev=0.0015, name=f'{name}_wall{s}')
    box(parent, (width, length, 0.004), (0, y, z + height - 0.002), m=m, bev=0.0015, name=f'{name}_roof')
    box(parent, (width - 2 * wall, 0.003, 0.004), (0, y + length * 0.4, z + height - 0.006), m=LENS(), bev=0, name=f'{name}_glass')
    ball(parent, 0.0017, (0, y + length * 0.35, zc), (1, 0.4, 1), m=SIGHT_DOT(), name=f'{name}_red')
    return (0, y - length / 2, zc), (0, y + length * 0.35, zc)


def fa_smoke(parent, loc, size, seed=5, name='smoke'):
    """A cloud of powder smoke (no fire), as a part shown in some frames."""
    root = empty(name, parent)
    rnd = random.Random(seed)
    dark = mat('smoke_dark', (0.25, 0.24, 0.23), 0.0, 1.0)
    for k in range(11):
        a = k / 11 * math.tau + rnd.uniform(-0.3, 0.3)
        rr = size * rnd.uniform(0.2, 0.7)
        ball(root, size * rnd.uniform(0.3, 0.5), (loc[0] + math.cos(a) * rr, loc[1] + size * rnd.uniform(0.2, 1.4), loc[2] + math.sin(a) * rr * 0.8 + size * 0.15),
             m=FA_SMOKE() if k % 3 else dark, name=f'{name}_ball{k}')
    return root


# ---- pistols


def fa_pistol(root, s):
    """A semi-automatic pistol on the game pistol's frame (grip, trigger and magazine where the pistol
    has them, so its hands fit): slide, barrel and fittings from the spec s."""
    front = s.get('front', 0.155)
    back = front - s.get('slide_len', 0.19)
    sh, sw = s.get('slide_h', 0.03), s.get('slide_w', 0.026)
    smat, fmat = s.get('slide_m', GUNMETAL)(), s.get('frame_m', POLY)()
    gmat = s.get('grip_m', s.get('frame_m', POLY))()
    z0 = 0.04
    top = z0 + sh
    bz = 0.058
    mid, L = (front + back) / 2, front - back
    nose = s.get('nose', 0.0)
    slide = empty('slide', root)
    if s.get('round_top'):
        box(slide, (sw, L, sh - sw / 2), (0, mid, z0 + (sh - sw / 2) / 2), m=smat, bev=0.002, name='slide_body')
        cyl(slide, sw / 2, L, (0, mid, top - sw / 2), m=smat, seg=20, bev=0.0015, name='slide_top')
    else:
        prism(slide, [(back, z0), (front, z0), (front, top - nose), (front - nose * 1.4, top), (back, top)], sw, m=smat, bev=0.003, name='slide_body')
    for i in range(s.get('serr', 7)):
        box(slide, (sw + 0.0015, 0.003, sh * 0.6), (0, back + 0.01 + i * 0.006, z0 + sh * 0.45), m=BLUED(), bev=0, name=f'serration{i}')
    for i in range(s.get('front_serr', 0)):
        box(slide, (sw + 0.0015, 0.003, sh * 0.5), (0, front - 0.03 - nose - i * 0.006, z0 + sh * 0.4), m=BLUED(), bev=0, name=f'serration_f{i}')
    box(slide, (0.0125, 0.034, 0.003), (0, back + L * 0.56, top + 0.0002), m=BLUED(), bev=0.0008, name='port')
    # Sights: a front post and a notched rear sight, with white dots.
    tall = 0.006 if s.get('tall_sights') else 0.0
    fy = front - 0.007 - nose * 1.4
    sm = s.get('sight_m', BLUED)
    box(slide, (0.0055, 0.01, 0.009 + tall), (0, fy, top + (0.009 + tall) / 2), m=sm(), bev=0.001, name='front_sight')
    notch_sight(slide, back + 0.008, top - 0.001, top + 0.0085 + tall, gap=0.0085, ear=0.0068, m=sm())
    white = mat('sight_white', (0.85, 0.85, 0.8), 0.0, 0.4, emit=(1.0, 1.0, 0.92), strength=0.6)
    for x, y, z in ((0, fy - 0.0052, top + 0.005 + tall), (-0.0076, back + 0.0018, top + 0.0048 + tall), (0.0076, back + 0.0018, top + 0.0048 + tall)):
        ball(slide, 0.0017, (x, y, z), (1, 0.4, 1), m=white, name='sight_dot')
    sight, rear = (0, fy, top + 0.009 + tall), (0, back + 0.008, top + 0.0085 + tall)
    cyl(root, 0.007, 0.012, (0, front + 0.002 - nose * 0.5, bz), m=BLUED(), seg=16, name='barrel_tip')
    cyl(root, 0.0046, 0.003, (0, front + 0.0075 - nose * 0.5, bz), m=FA_BORE(), seg=12, name='bore_mouth')
    muzzle = front + 0.01
    # Frame, dust cover rail, grip (its bottom at grip_bottom), beavertail, hammer.
    fy1 = s.get('frame_front', front - 0.015)
    box(root, (0.024, fy1 + 0.01, 0.022), (0, (fy1 - 0.01) / 2, 0.03), m=fmat, bev=0.003, name='frame')
    if s.get('rail', True):
        box(root, (0.022, 0.032, 0.01), (0, fy1 - 0.025, 0.016), m=fmat, bev=0.002, name='rail')
    b = s.get('grip_bottom', -0.075)
    grip = [(-0.03, 0.022), (0.01, 0.022), (0.01 + (b - 0.017) * 0.1087, b + 0.005), (-0.03 + (b - 0.022) * 0.1546, b)]
    prism(root, grip, 0.028, m=gmat, bev=0.004, name='grip')
    if s.get('panels'):
        pan = fa_inset(grip, 0.74, 0.7, 0.0, -0.004)
        for x in (-1, 1):
            prism(root, pan, 0.004, (x * 0.0136, 0, 0), m=s['panels'](), bev=0.0012, name=f'grip_panel{x}')
    if s.get('beaver'):
        prism(root, [(-0.028, 0.014), (-0.028, 0.034), (-0.044, 0.033), (-0.053, 0.026), (-0.04, 0.012)], 0.022, m=fmat, bev=0.003, name='beavertail')
    if s.get('hammer'):
        prism(root, fa_shift([(-0.032, 0.04), (-0.026, 0.046), (-0.033, 0.064), (-0.046, 0.071), (-0.05, 0.066), (-0.04, 0.054)], back + 0.035), 0.008,
              m=BLUED(), bev=0.001, name='hammer')
    box(root, (0.003, 0.016, 0.005), (-0.0135, 0.03, 0.036), m=BLUED(), bev=0.001, name='slide_stop')
    if s.get('safety'):
        box(root, (0.003, 0.013, 0.007), (-0.0135, -0.022, 0.037), m=BLUED(), bev=0.001, name='safety')
    if s.get('selector'):
        box(root, (0.003, 0.01, 0.012), (-0.0135, 0.0, 0.03), (20, 0, 0), RED(), bev=0.001, name='selector')
    if s.get('lanyard'):
        torus(root, 0.0055, 0.0014, (0, -0.03 + (b - 0.022) * 0.1546 + 0.006, b - 0.004), (0, 90, 0), m=STEEL(), seg=16, seg2=6, name='lanyard')
    # The magazine: base plate, body (in the grip until it comes out), a round on top.
    drop = s.get('mag_drop', 0.0)
    bzm = b - 0.001 - drop
    base = Vector((0, -0.022 + (bzm + 0.076) * 0.2126, bzm))
    mag = empty('mag', root)
    box(mag, (0.03, 0.05, 0.01), tuple(base), (-12, 0, 0), s.get('mag_m', POLY_LIGHT)(), bev=0.003, name='mag_base')
    ml = (0.02 - bzm) / 0.978
    box(mag, (0.02, 0.03, ml), tuple(base + FA_UP12 * (ml / 2)), (-12, 0, 0), BLUED(), bev=0.002, name='mag_body')
    cyl(mag, 0.0045, 0.018, tuple(base + FA_UP12 * (ml + 0.003) + Vector((0, 0.004, 0))), m=BRASS(), seg=12, name='mag_round')
    fa_guard(root, *PISTOL_GUARD, m=fmat)
    # Fittings.
    if s.get('comp'):
        box(root, (sw, 0.03, sh - 0.002), (0, front + 0.015, z0 + (sh - 0.002) / 2), m=smat, bev=0.003, name='comp')
        for i in range(3):
            box(root, (0.012, 0.005, 0.003), (0, front + 0.007 + i * 0.008, top - 0.0015), m=FA_BORE(), bev=0, name=f'comp_port{i}')
        cyl(root, 0.0046, 0.003, (0, front + 0.0305, bz), m=FA_BORE(), seg=12, name='comp_mouth')
        muzzle = front + 0.033
    if s.get('supp'):
        Ls = s['supp']
        cyl(root, 0.0068, 0.012, (0, front + 0.004, bz), m=BLUED(), seg=14, name='thread')
        cyl(root, 0.0165, Ls, (0, front + 0.008 + Ls / 2, bz), m=POLY(), seg=24, bev=0.002, name='suppressor')
        for k, y in enumerate((front + 0.011, front + 0.005 + Ls)):
            cyl(root, 0.0172, 0.006, (0, y, bz), m=GUNMETAL(), seg=24, bev=0.001, name=f'supp_ring{k}')
        cyl(root, 0.005, 0.003, (0, front + 0.0095 + Ls, bz), m=FA_BORE(), seg=12, name='supp_mouth')
        muzzle = front + 0.012 + Ls
    if s.get('light'):
        ly = fy1 - 0.026
        box(root, (0.028, 0.05, 0.026), (0, ly, 0.0), m=POLY(), bev=0.004, name='light')
        cyl(root, 0.0105, 0.006, (0, ly + 0.026, 0.0), m=STEEL(), seg=18, name='light_bezel')
        cyl(root, 0.0088, 0.002, (0, ly + 0.0292, 0.0), m=mat('fa_light_lens', (0.85, 0.85, 0.8), 0.0, 0.05, emit=(1, 1, 0.9), strength=0.3), seg=18, name='light_lens')
    if s.get('dot'):
        rear, sight = fa_reddot(slide, back + 0.047, top, length=0.034, width=0.024, height=0.027, name='dot')
    if s.get('foregrip'):
        gy = fy1 - 0.04
        box(root, (0.02, 0.034, 0.008), (0, gy, 0.016), m=BLUED(), bev=0.002, name='foregrip_mount')
        prism(root, [(gy - 0.017, 0.014), (gy + 0.015, 0.014), (gy + 0.012, -0.07), (gy - 0.014, -0.07)], 0.026, m=POLY(), bev=0.005, name='foregrip')
    return {'muzzle': (0, muzzle, bz), 'slide': slide, 'mag': mag, 'sight': sight, 'rear': rear}


FA_PISTOL_FRAMES = {
    'idle': ((0, 0, 0), (0, 0, 0), False, None),
    'fire1': ((0, -0.016, 0.008), (4, 0, 0), True, ('slide', -0.02)),
    'fire2': ((0, -0.022, 0.016), (9, 0, 0), False, ('slide', -0.008)),
}
FA_AUTO_PISTOL_FRAMES = {
    'idle': ((0, 0, 0), (0, 0, 0), False, None),
    'fire1': ((0, -0.012, 0.006), (2.5, 0, 0), True, ('slide', -0.02)),
    'fire2': ((0, -0.008, 0.004), (1.5, 0, 0), 'alt', ('slide', -0.012)),
}
FA_PISTOL_AIM = dict(eye=0.33, elbows=((0.15, 0.12, -0.36), (-0.15, 0.12, -0.36)), kick=((0, -0.012, 0.004), (4, 0, 0)), special=('slide', -0.02))


def fa_pistol_reloads(wid, s):
    """The pistol's reload for a pistol of spec s: magazine out, a fresh one pushed in by the left
    hand, the slide racked over the top."""
    dz = s.get('grip_bottom', -0.075) + 0.075 - s.get('mag_drop', 0.0)
    under = Vector((0, -0.0245, -0.0877)) + FA_UP12 * (dz / 0.978)
    front = s.get('front', 0.155)
    back, top = front - s.get('slide_len', 0.19), 0.04 + s.get('slide_h', 0.03)
    grab = 0.045 if s.get('hammer') or s.get('beaver') else 0.017  # where the fingers take the slide (ahead of a hammer)
    right = lambda: hold(wid, 'R', elbow=(0.17, -0.05, -0.4))
    return [
        dict(off=(-0.03, 0.06, 0.09), rot=(12, 26, 12), set=[('move', 'mag', tuple(-FA_UP12 * 0.092), (0, 0, 0))], holds=[right()]),
        dict(off=(-0.03, 0.06, 0.11), rot=(12, 26, 12), set=[('move', 'mag', tuple(-FA_UP12 * 0.03), (0, 0, 0))],
             holds=[right(), dict(side='L', parent='mag', own_space=True, hug=0, at=tuple(under), up=(0, 0.978, -0.208), back=(0, -0.208, -0.978),
                                  elbow=(-0.15, 0.0, -0.45), view_elbow=True, thumb='fist', cup=0.4)]),
        dict(off=(-0.03, 0.14, 0.03), rot=(10, -30, 22), set=[('slide', -0.034)],
             holds=[right(), dict(side='L', parent='slide', own_space=True, hug=0, at=(0, back + grab, top - 0.013), up=(0, -1, 0.1), back=(-0.6, 0.1, 1),
                                  elbow=(-0.26, -0.02, -0.3), view_elbow=True, thumb=(-0.016, back + grab - 0.006, top - 0.02), thumb_dir=(0, 1, 0), cup=0.3)]),
    ]


def fa_add_pistol(wid, s, flash=0.05, auto=False):
    s = dict(s)
    left = HOLDS['pistol'][1]
    aim = FA_PISTOL_AIM
    if s.get('foregrip'):
        gy = s.get('frame_front', s.get('front', 0.155) - 0.015) - 0.04
        left = fa_hold(HOLDS['smg'][1], dy=gy - 0.203, dz=0.006, elbow=(-0.12, -0.06, -0.26))
        aim = dict(FA_PISTOL_AIM, elbows=((0.15, 0.12, -0.36), (-0.14, 0.22, -0.34)))
    fa_add(wid, 'pistols', lambda root: fa_pistol(root, s), VIEW['pistol'], VIEW_SCALE['pistol'], [dict(HOLDS['pistol'][0]), dict(left)],
           FA_AUTO_PISTOL_FRAMES if auto else FA_PISTOL_FRAMES, lambda w: fa_pistol_reloads(w, s), flash, aim=aim)


fa_add_pistol('compact_pistol', dict(front=0.128, slide_len=0.16, frame_front=0.114, grip_bottom=-0.056, nose=0.006, serr=6))
fa_add_pistol('heavy_pistol', dict(front=0.19, slide_len=0.225, slide_h=0.035, slide_w=0.03, frame_front=0.172, slide_m=STAINLESS, comp=True, beaver=True,
                                   hammer=True, front_serr=4, mag_drop=0.006, mag_m=STAINLESS, serr=8), flash=0.07)
fa_add_pistol('classic_pistol', dict(front=0.165, slide_len=0.2, round_top=True, slide_m=BLUED, frame_m=BLUED, grip_m=BLUED, panels=FA_WALNUT, hammer=True,
                                     beaver=True, rail=False, lanyard=True, serr=9, mag_m=BLUED, safety=True))
fa_add_pistol('military_pistol', dict(front=0.162, slide_len=0.196, frame_front=0.15, slide_m=FA_PARK, frame_m=FA_TAN, hammer=True, nose=0.008, front_serr=4,
                                      safety=True, mag_drop=0.005, mag_m=FA_TAN))
fa_add_pistol('tactical_pistol', dict(front=0.162, slide_len=0.196, frame_front=0.15, nose=0.006, front_serr=5, dot=True, light=True, mag_drop=0.014,
                                      mag_m=POLY, frame_m=FA_GREY))
fa_add_pistol('suppressed_pistol', dict(supp=0.14, tall_sights=True, frame_m=FA_OD, nose=0.004), flash=0.025)
fa_add_pistol('machine_pistol', dict(front=0.165, slide_len=0.195, frame_front=0.158, foregrip=True, mag_drop=0.055, comp=True, selector=True, slide_m=BLUED,
                                     serr=6), flash=0.055, auto=True)


# ---- revolvers (on the magnum's frame)


def fa_revolver(root, s):
    """A double-action revolver on the magnum's frame (so its hands and reload fit): barrel length,
    underlug, rib, compensator, cylinder, grip and finish from the spec s."""
    fm = s.get('frame_m', STAINLESS)()
    cm = s.get('cyl_m', s.get('frame_m', STAINLESS))()
    bmat = s.get('barrel_m', s.get('frame_m', STAINLESS))()
    frame = [(-0.045, 0.022), (-0.04, 0.046), (-0.026, 0.062), (0.066, 0.066), (0.072, 0.046), (0.07, 0.012), (0.04, 0.006), (0.006, 0.004),
             (-0.02, 0.004), (-0.03, -0.002)]
    prism(root, frame, 0.026, m=fm, bev=0.003, name='frame')
    cylinder = empty('cylinder', root, (0, 0.035, 0.0375))
    n = s.get('shots', 6)
    cyl(cylinder, 0.024, 0.046, (0, 0, 0), m=cm, seg=30, bev=0.002, name='cylinder_body')
    cr, rr = (0.0145, 0.0062) if n == 6 else (0.0138, 0.0074)
    for k in range(n):
        a = math.radians(90 + (k + 0.5) * 360 / n)
        if s.get('flutes', True):
            box(cylinder, (0.004, 0.03, 0.0075 if n == 6 else 0.0088), (math.cos(a) * 0.0232, 0, math.sin(a) * 0.0232), (0, -math.degrees(a), 0), BLUED(),
                bev=0.0015, name=f'flute{k}')
        a = math.radians(90 + k * 360 / n)
        cyl(cylinder, rr, 0.003, (math.cos(a) * cr, 0.0225, math.sin(a) * cr), m=FA_BORE(), seg=12, name=f'chamber{k}')
    Lb = s.get('barrel', 0.18)
    y1 = 0.066 + Lb
    cyl(root, s.get('barrel_r', 0.0115), Lb, (0, 0.066 + Lb / 2, 0.052), m=bmat, seg=20, name='barrel')
    cyl(root, 0.0068, 0.004, (0, y1 + 0.0005, 0.052), m=FA_BORE(), seg=14, name='bore_mouth')
    lug = s.get('lug', 'full')
    if lug == 'full':
        box(root, (0.019, Lb - 0.004, 0.024), (0, 0.066 + Lb / 2 - 0.001, 0.034), m=bmat, bev=0.004, name='underlug')
    elif lug == 'half':
        ll = min(Lb * 0.8, 0.09)
        box(root, (0.016, ll, 0.02), (0, 0.066 + ll / 2, 0.036), m=bmat, bev=0.004, name='underlug')
    else:
        rod(root, (0, 0.06, 0.038), (0, 0.066 + Lb * 0.55, 0.038), 0.0032, m=bmat, name='ejector_rod')
        cyl(root, 0.0045, 0.008, (0, 0.066 + Lb * 0.55, 0.038), m=bmat, seg=12, name='ejector_knob')
    rib = s.get('rib', 'vent')
    if rib:
        box(root, (0.013, Lb, 0.008), (0, 0.066 + Lb / 2 - 0.001, 0.063), m=bmat, bev=0.0015, name='rib')
        if rib == 'vent':
            for i in range(int((Lb - 0.03) / 0.022)):
                box(root, (0.0135, 0.008, 0.003), (0, 0.083 + i * 0.022, 0.066), m=BLUED(), bev=0, name=f'rib_vent{i}')
    dy, dz = y1 - 0.246, (0.0 if rib else -0.0035)
    prism(root, fa_shift([(0.212, 0.067), (0.24, 0.067), (0.239, 0.08), (0.229, 0.08)], dy, dz), 0.0055, m=bmat, bev=0.0006, name='front_sight')
    if s.get('red_insert', True):
        box(root, (0.0058, 0.0025, 0.006), (0, 0.2284 + dy, 0.0765 + dz), m=SIGHT_RED(), bev=0.0004, name='front_insert')
    notch_sight(root, -0.014, 0.066, 0.08, gap=0.0062, ear=0.0068, m=BLUED())
    muzzle = y1 + 0.004
    if s.get('comp'):
        box(root, (0.022, 0.03, 0.03), (0, y1 + 0.014, 0.05), m=bmat, bev=0.004, name='comp')
        for i in range(3):
            box(root, (0.011, 0.005, 0.003), (0, y1 + 0.006 + i * 0.008, 0.0652), m=FA_BORE(), bev=0, name=f'comp_port{i}')
        cyl(root, 0.0068, 0.003, (0, y1 + 0.0295, 0.052), m=FA_BORE(), seg=14, name='comp_mouth')
        muzzle = y1 + 0.032
    hp = [(-0.045, 0.03), (-0.036, 0.034), (-0.042, 0.058), (-0.056, 0.064), (-0.06, 0.058), (-0.05, 0.05)]
    if s.get('bobbed'):
        hp = [(-0.045, 0.03), (-0.036, 0.034), (-0.04, 0.05), (-0.05, 0.053), (-0.052, 0.045)]
    prism(root, hp, 0.009, m=BLUED(), bev=0.001, name='hammer')
    box(root, (0.004, 0.012, 0.008), (-0.0145, 0.004, 0.036), m=BLUED(), bev=0.001, name='latch')
    cyl(root, 0.004, 0.003, (0.0135, -0.01, 0.024), m=BLUED(), seg=10, name='screw', axis='X')
    if s.get('grip') == 'round':
        grip = [(-0.032, 0.004), (0.004, 0.004), (0.008, -0.016), (0.0, -0.05), (-0.008, -0.068), (-0.036, -0.074), (-0.05, -0.06), (-0.05, -0.03), (-0.047, 0.016)]
    else:
        grip = [(-0.032, 0.004), (0.004, 0.004), (0.008, -0.016), (-0.002, -0.06), (-0.008, -0.088), (-0.046, -0.092), (-0.056, -0.072), (-0.05, -0.03), (-0.047, 0.016)]
    prism(root, grip, 0.033, m=s.get('grip_m', WOOD_DARK)(), bev=0.007, name='grip')
    if s.get('grip') == 'rubber':
        for i, z in enumerate((-0.03, -0.055)):
            box(root, (0.034, 0.006, 0.006), (0, 0.004 - (z + 0.016) * 0.11 - 0.002, z), m=RUBBER(), bev=0.002, name=f'grip_groove{i}')
    fa_guard(root, *REV_GUARD, m=fm)
    sl = empty('speedloader', cylinder, (0, -0.04, 0))
    cyl(sl, 0.02, 0.014, (0, -0.02, 0), m=POLY(), seg=24, bev=0.002, name='loader_body')
    cyl(sl, 0.007, 0.016, (0, -0.034, 0), m=POLY(), seg=14, bev=0.002, name='loader_knob')
    for k in range(n):
        a = math.radians(90 + k * 360 / n)
        cartridge(sl, (math.cos(a) * cr, 0.01, math.sin(a) * cr), rr - 0.0007, 0.04, name=f'loader_round{k}')
    return {'muzzle': (0, muzzle, 0.052), 'cylinder': cylinder, 'speedloader': sl, 'sight': (0, 0.2295 + dy, 0.08 + dz), 'rear': (0, -0.014, 0.08)}


FA_REVOLVER_FRAMES = {
    'idle': ((0, 0, 0), (0, 0, 0), False, None),
    'fire1': ((0, -0.012, 0.006), (3, 0, 0), True, None),
    'fire2': ((0, -0.03, 0.026), (15, 0, 0), False, None),
}


def fa_add_revolver(wid, s, flash=0.065):
    s = dict(s)
    fa_add(wid, 'pistols', lambda root: fa_revolver(root, s), VIEW['magnum'], VIEW_SCALE['magnum'], [dict(h) for h in HOLDS['magnum']], FA_REVOLVER_FRAMES,
           RELOADS['magnum'], flash, aim=AIM['magnum'], pickup=((0, 0, 0.015), (0, 90, 30), 14))


fa_add_revolver('service_revolver', dict(barrel=0.11, lug='half', rib='solid', frame_m=BLUED, grip_m=FA_WALNUT, red_insert=False), flash=0.055)
fa_add_revolver('heavy_revolver', dict(barrel=0.2, barrel_r=0.0128, lug='full', rib='vent', comp=True, frame_m=GUNMETAL, grip='rubber', grip_m=RUBBER, shots=5),
                flash=0.08)


def fa_antique_revolver(root):
    """A single-action frontier revolver: case-coloured frame, long round barrel with the ejector rod in
    its housing on the right, a loading gate behind the cylinder, a long-spurred hammer, a brass
    trigger guard and backstrap and a one-piece walnut grip."""
    case, blue, brass = FA_CASE(), BLUED(), BRASS()
    frame = [(-0.04, 0.026), (-0.033, 0.05), (-0.024, 0.06), (0.062, 0.062), (0.068, 0.046), (0.066, 0.014), (0.04, 0.007), (0.006, 0.004),
             (-0.02, 0.004), (-0.03, -0.002)]
    prism(root, frame, 0.025, m=case, bev=0.003, name='frame')
    cylinder = empty('cylinder', root, (0, 0.035, 0.0375))
    cyl(cylinder, 0.0228, 0.044, (0, 0, 0), m=blue, seg=30, bev=0.002, name='cylinder_body')
    for k in range(6):
        a = math.radians(120 + k * 60)
        box(cylinder, (0.0035, 0.024, 0.0065), (math.cos(a) * 0.0222, 0, math.sin(a) * 0.0222), (0, -math.degrees(a), 0), GUNMETAL(), bev=0.0012, name=f'flute{k}')
        a = math.radians(90 + k * 60)
        cyl(cylinder, 0.0058, 0.003, (math.cos(a) * 0.014, 0.0215, math.sin(a) * 0.014), m=FA_BORE(), seg=12, name=f'chamber{k}')
    cyl(root, 0.0102, 0.205, (0, 0.062 + 0.1025, 0.051), m=blue, seg=20, name='barrel')
    cyl(root, 0.0065, 0.004, (0, 0.2675, 0.051), m=FA_BORE(), seg=14, name='bore_mouth')
    box(root, (0.006, 0.006, 0.008), (0, 0.258, 0.064), m=blue, bev=0.001, name='front_sight')
    # The ejector rod's housing along the barrel's right, its thumb-piece at the front.
    cyl(root, 0.0048, 0.1, (0.0088, 0.117, 0.04), m=blue, seg=14, name='ejector_housing')
    cyl(root, 0.0045, 0.008, (0.0088, 0.169, 0.04), m=case, seg=12, name='ejector_tip')
    notch_sight(root, -0.02, 0.059, 0.065, gap=0.004, ear=0.0045, length=0.01, m=case)
    hammer = empty('hammer', root, (0, -0.036, 0.034))
    prism(hammer, [(-0.004, -0.004), (0.004, 0.0), (-0.002, 0.024), (-0.012, 0.036), (-0.026, 0.042), (-0.03, 0.036), (-0.014, 0.026), (-0.008, 0.012)], 0.009,
          m=case, bev=0.001, name='hammer_body')
    gate = empty('gate', root, (0.0125, 0.008, 0.026))
    box(gate, (0.003, 0.013, 0.02), (0, 0, 0.01), m=case, bev=0.001, name='gate_plate')
    cyl(root, 0.004, 0.003, (-0.0135, 0.0, 0.024), m=blue, seg=10, name='screw', axis='X')
    grip = [(-0.032, 0.004), (0.004, 0.004), (0.006, -0.02), (-0.004, -0.06), (-0.004, -0.085), (-0.04, -0.09), (-0.06, -0.074), (-0.054, -0.03), (-0.046, 0.016)]
    prism(root, grip, 0.032, m=FA_WALNUT(), bev=0.008, name='grip')
    for a, b in zip([(-0.046, 0.016), (-0.054, -0.03), (-0.06, -0.074)], [(-0.054, -0.03), (-0.06, -0.074), (-0.04, -0.091)]):
        bar(root, (a[0] - 0.002, a[1]), (b[0] - 0.002, b[1]), 0.012, 0.004, brass, 'backstrap')
    fa_guard(root, *REV_GUARD, m=brass)
    # A fresh round to push in at the gate, and a spent case falling out.
    nr = empty('new_round', root)
    cartridge(nr, (0.02, -0.004, 0.033), 0.0056, 0.04, name='new_round')
    sp = empty('spent', root)
    cyl(sp, 0.0058, 0.025, (0.026, -0.016, 0.012), (40, 0, 20), m=BRASS(), seg=12, name='spent_case')
    return {'muzzle': (0, 0.27, 0.051), 'cylinder': cylinder, 'hammer': hammer, 'gate': gate, 'new_round': nr, 'spent': sp,
            'sight': (0, 0.258, 0.068), 'rear': (0, -0.02, 0.065)}


def fa_antique_reloads(wid):
    right = lambda **k: hold(wid, 'R', elbow=(0.17, -0.05, -0.4), **k)
    side = (16, -62, 18)  # rolled to the left: the gate side up
    return [
        # The gate open, a spent case dropping out.
        dict(off=(-0.02, 0.05, 0.08), rot=side, set=[('turn', 'gate', (0, 75, 0)), ('show', 'spent')], holds=[right()]),
        # A fresh round pushed into the gate by the left hand's fingertips.
        dict(off=(-0.02, 0.12, 0.04), rot=side, set=[('turn', 'gate', (0, 75, 0)), ('show', 'new_round')],
             holds=[right(), dict(side='L', parent='new_round', own_space=True, hug=30, at=(0.02, -0.026, 0.033), up=(0, 1, 0), back=(0.9, 0, 0.4),
                                  elbow=(-0.45, 0.2, -0.1), view_elbow=True, thumb='fist', cup=0.4)]),
        # Gate shut, the thumb draws the hammer back.
        dict(off=(-0.01, 0.02, 0.03), rot=(10, -8, 10), set=[('turn', 'hammer', (28, 0, 0))],
             holds=[right(thumb=(-0.006, -0.066, 0.06), thumb_dir=(0, -0.5, -1)), hold(wid, 'L', elbow=(-0.15, 0.1, -0.38))]),
    ]


fa_add('antique_revolver', 'pistols', fa_antique_revolver, VIEW['magnum'], VIEW_SCALE['magnum'], [dict(h) for h in HOLDS['magnum']],
       dict(FA_REVOLVER_FRAMES, fire2=((0, -0.03, 0.026), (15, 0, 0), False, ('turn', 'hammer', (28, 0, 0)))), fa_antique_reloads, 0.07, aim=AIM['magnum'])


def fa_flintlock(root):
    """A flintlock pistol: an eight-sided barrel half sunk in a walnut stock, the lock on the right (plate,
    pan, frizzen, the cock holding its flint), a ramrod in brass pipes, a brass butt cap and guard."""
    wood, brass, blue, case = FA_WALNUT(), BRASS(), BLUED(), FA_CASE()
    bz = 0.046
    flat(cyl(root, 0.0105, 0.27, (0, 0.155, bz), m=blue, seg=8, name='barrel'))
    cyl(root, 0.0066, 0.003, (0, 0.2905, bz), m=FA_BORE(), seg=14, name='bore_mouth')
    stock = [(0.255, 0.044), (0.255, 0.031), (0.07, 0.027), (0.045, 0.008), (0.006, 0.004), (-0.002, -0.06), (-0.01, -0.084), (-0.048, -0.092),
             (-0.062, -0.074), (-0.053, -0.03), (-0.036, 0.02), (-0.02, 0.047), (0.02, 0.05)]
    prism(root, stock, 0.026, m=wood, bev=0.005, name='stock')
    ball(root, 0.017, (0, -0.034, -0.086), (0.95, 1.3, 0.75), m=brass, name='butt_cap')
    box(root, (0.027, 0.007, 0.017), (0, 0.256, 0.0375), m=brass, bev=0.002, name='nose_cap')
    box(root, (0.01, 0.05, 0.004), (0, -0.01, 0.0505), m=blue, bev=0.001, name='tang')
    box(root, (0.003, 0.008, 0.006), (0, 0.283, bz + 0.0125), m=brass, bev=0.0008, name='front_sight')
    notch_sight(root, 0.012, bz + 0.0095, bz + 0.0145, gap=0.003, ear=0.0032, length=0.008, m=blue)
    # Lock on the right, side plate on the left.
    prism(root, [(-0.02, 0.03), (0.046, 0.032), (0.05, 0.042), (-0.016, 0.046)], 0.003, (0.0145, 0, 0), m=case, bev=0.0008, name='lock_plate')
    box(root, (0.01, 0.016, 0.005), (0.018, 0.033, 0.051), m=case, bev=0.001, name='pan')
    prism(root, [(0.027, 0.052), (0.037, 0.052), (0.037, 0.077), (0.032, 0.08), (0.028, 0.075)], 0.008, (0.019, 0, 0), m=case, bev=0.001, name='frizzen')
    cock = empty('cock', root, (0.019, -0.006, 0.044))
    prism(cock, [(-0.004, -0.004), (0.005, 0.0), (0.004, 0.016), (0.012, 0.027), (0.022, 0.029), (0.021, 0.035), (0.008, 0.035), (-0.003, 0.024), (-0.007, 0.006)],
          0.007, m=case, bev=0.001, name='cock_body')
    box(cock, (0.008, 0.009, 0.005), (0, 0.022, 0.031), m=mat('flint', (0.2, 0.19, 0.17), 0.0, 0.6), bev=0.001, name='flint')
    prism(root, [(-0.015, 0.03), (0.04, 0.034), (0.034, 0.04), (-0.012, 0.039)], 0.002, (-0.0135, 0, 0), m=brass, bev=0.0005, name='side_plate')
    fa_guard(root, *REV_GUARD, m=brass)
    ramrod = empty('ramrod', root)
    cyl(ramrod, 0.0032, 0.24, (0, 0.15, 0.0225), m=WOOD_DARK(), seg=10, name='ramrod_body')
    cyl(ramrod, 0.0042, 0.012, (0, 0.273, 0.0225), m=brass, seg=10, name='ramrod_tip')
    for y in (0.14, 0.215):
        cyl(root, 0.0052, 0.012, (0, y, 0.0225), m=brass, seg=12, name=f'pipe{y}')
    cart = empty('cartridge', root)
    cyl(cart, 0.0075, 0.05, (0, 0.33, bz), m=FA_PAPER(), seg=12, name='paper')
    cyl(cart, 0.0075, 0.014, (0, 0.362, bz), m=FA_PAPER(), r2=0.002, seg=12, name='paper_twist')
    smoke = fa_smoke(root, (0, 0.3, bz), 0.05, name='smoke')
    return {'muzzle': (0, 0.295, bz), 'cock': cock, 'ramrod': ramrod, 'cartridge': cart, 'smoke': smoke, 'sight': (0, 0.283, bz + 0.0155),
            'rear': (0, 0.012, bz + 0.0145)}


def fa_flintlock_reloads(wid):
    right = lambda **k: hold(wid, 'R', elbow=(0.2, -0.02, -0.42), **k)
    up = (0.0, 0.1, -0.07), (35, 0, 25)  # muzzle up, turned in, held low
    return [
        # A paper cartridge torn open over the muzzle.
        dict(off=up[0], rot=up[1], set=[('show', 'cartridge'), ('turn', 'cock', (14, 0, 0))],
             holds=[right(), dict(side='L', parent='cartridge', own_space=True, hug=0, at=(0, 0.334, 0.046), up=(0, 1, 0), back=(-1, 0, 0.2),
                                  elbow=(-0.32, 0.15, -0.38), view_elbow=True, thumb='fist', cup=0.35)]),
        # The ramrod drawn and pushed down the barrel.
        dict(off=up[0], rot=up[1], set=[('move', 'ramrod', (0, 0.11, 0.0235), (0, 0, 0)), ('turn', 'cock', (14, 0, 0))],
             holds=[right(), dict(side='L', parent='ramrod', own_space=True, hug=0, at=(0, 0.25, 0.0225), up=(0, -1, 0), back=(-1, 0, 0.2),
                                  elbow=(-0.32, 0.15, -0.38), view_elbow=True, thumb='fist', cup=0.35)]),
        # Back down, the thumb drawing the cock to full cock.
        dict(off=(0, 0.01, 0.03), rot=(10, -14, 12), set=[('turn', 'cock', (22, 0, 0))],
             holds=[right(thumb=(0.012, -0.022, 0.078), thumb_dir=(0.3, -0.4, -1))]),
    ]


fa_add('flintlock_pistol', 'pistols', fa_flintlock, ((0.05, 0.25, -0.105), (6, -10, 14)), VIEW_SCALE['magnum'], [dict(HOLDS['magnum'][0], elbow=(0.1, -0.32, -0.2))],
       {'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.014, 0.008), (4, 0, 0), True, ('turn', 'cock', (-38, 0, 0))),
        'fire2': ((0, -0.03, 0.026), (14, 0, 0), False, [('turn', 'cock', (-38, 0, 0)), ('show', 'smoke')])},
       fa_flintlock_reloads, 0.075, aim=dict(eye=0.36, elbows=((0.18, 0.12, -0.36),), kick=((0, -0.016, 0.006), (6, 0, 0))))


def fa_flare(root):
    """A break-open flare pistol: a big-bored orange barrel that tips down on a hinge, a squat frame
    with a hammer, an orange grip with dark panels; the spent flare case and a fresh one for reloads."""
    orange, dark = FA_ORANGE(), POLY()
    grip = [(-0.03, 0.022), (0.01, 0.022), (0.0, -0.07), (-0.046, -0.075)]
    prism(root, grip, 0.029, m=orange, bev=0.005, name='grip')
    for x in (-1, 1):
        prism(root, fa_inset(grip, 0.72, 0.7, 0.0, -0.006), 0.004, (x * 0.0142, 0, 0), m=dark, bev=0.0012, name=f'grip_panel{x}')
    box(root, (0.026, 0.075, 0.03), (0, 0.0, 0.035), m=orange, bev=0.004, name='frame')
    box(root, (0.038, 0.014, 0.05), (0, -0.03, 0.058), m=orange, bev=0.004, name='breech_shield')
    prism(root, [(-0.038, 0.06), (-0.032, 0.066), (-0.038, 0.088), (-0.05, 0.094), (-0.054, 0.088), (-0.044, 0.074)], 0.008, m=dark, bev=0.001, name='hammer')
    notch_sight(root, -0.03, 0.082, 0.089, gap=0.005, ear=0.005, length=0.01, m=dark)
    barrels = empty('barrels', root)
    cyl(barrels, 0.019, 0.157, (0, 0.0565, 0.058), m=orange, seg=24, bev=0.002, name='barrel')
    cyl(barrels, 0.0205, 0.012, (0, 0.129, 0.058), m=dark, seg=24, bev=0.0015, name='muzzle_ring')
    cyl(barrels, 0.0155, 0.004, (0, 0.1355, 0.058), m=FA_BORE(), seg=20, name='bore_mouth')
    cyl(barrels, 0.0155, 0.003, (0, -0.0215, 0.058), m=FA_BORE(), seg=20, name='chamber')
    box(barrels, (0.006, 0.12, 0.004), (0, 0.06, 0.078), m=orange, bev=0.001, name='rib')
    box(barrels, (0.004, 0.006, 0.007), (0, 0.124, 0.0835), m=dark, bev=0.0008, name='front_sight')
    box(barrels, (0.016, 0.022, 0.014), (0, 0.03, 0.038), m=dark, bev=0.002, name='lug')
    shells = empty('shells', barrels)
    cyl(shells, 0.0158, 0.04, (0, -0.005, 0.058), m=FA_ORANGE(), seg=20, name='spent_hull')
    cyl(shells, 0.018, 0.004, (0, -0.026, 0.058), m=BRASS(), seg=20, name='spent_rim')
    ns = empty('new_shells', barrels)
    cyl(ns, 0.0158, 0.05, (0, -0.05, 0.058), m=mat('flare_red', (0.6, 0.03, 0.02), 0.0, 0.4), seg=20, name='flare_hull')
    cyl(ns, 0.018, 0.005, (0, -0.0775, 0.058), m=BRASS(), seg=20, name='flare_rim')
    cyl(root, 0.004, 0.03, (0, 0.033, 0.036), m=STEEL(), seg=10, name='hinge_pin', axis='X')
    fa_guard(root, *PISTOL_GUARD, m=dark)
    return {'muzzle': (0, 0.137, 0.058), 'barrels': barrels, 'hinge': (0, 0.033, 0.036), 'shells': shells, 'new_shells': ns,
            'sight': (0, 0.124, 0.087), 'rear': (0, -0.03, 0.089)}


def fa_flare_reloads(wid):
    right = lambda: hold(wid, 'R', elbow=(0.17, -0.05, -0.4))
    opened = ('pivot', 'barrels', 'hinge', (-42, 0, 0))
    fist = lambda part, y: dict(side='L', parent=part, own_space=True, hug=30, at=(0, y, 0.058), up=(0, 1, 0), back=(-0.4, 0, 1), elbow=(-0.45, 0.2, -0.1),
                                view_elbow=True, thumb='fist', cup=0.4)
    return [
        # Broken open: the left hand draws the spent case.
        dict(off=(-0.02, 0.12, 0.0), rot=(28, 0, 12), set=[opened, ('show', 'shells'), ('move', 'shells', (0, -0.03, 0), (0, 0, 0))],
             holds=[right(), fist('shells', -0.03)]),
        # A fresh flare pushed in.
        dict(off=(-0.02, 0.12, 0.0), rot=(28, 0, 12), set=[opened, ('show', 'new_shells'), ('move', 'new_shells', (0, 0.03, 0), (0, 0, 0))],
             holds=[right(), fist('new_shells', -0.075)]),
        # Snapped shut.
        dict(off=(-0.015, 0.02, 0.03), rot=(14, 6, 6), set=None, holds=[right(), hold(wid, 'L', elbow=(-0.15, 0.1, -0.38))]),
    ]


fa_add('flare_pistol', 'pistols', fa_flare, VIEW['pistol'], VIEW_SCALE['pistol'], [dict(h) for h in HOLDS['pistol']],
       {'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.02, 0.012), (6, 0, 0), True, None),
        'fire2': ((0, -0.03, 0.024), (13, 0, 0), False, None)},
       fa_flare_reloads, 0.075, aim=dict(FA_PISTOL_AIM, special=None, kick=((0, -0.016, 0.006), (6, 0, 0))))


DUAL_X = 0.105


def fa_dual(root, s):
    """Two pistols, one in each hand."""
    gr, gl = empty('gun_r', root, (DUAL_X, 0, 0)), empty('gun_l', root, (-DUAL_X, 0, 0))
    pr, pl = fa_pistol(gr, s), fa_pistol(gl, s)
    m = lambda p, dx: (p[0] + dx, p[1], p[2])
    return {'gun_r': gr, 'gun_l': gl, 'slide': pr['slide'], 'slide_l': pl['slide'], 'mag': pr['mag'], 'mag_l': pl['mag'],
            'muzzle': m(pr['muzzle'], DUAL_X), 'muzzles': [m(pr['muzzle'], DUAL_X), m(pl['muzzle'], -DUAL_X)], 'sight': pr['sight'], 'rear': pr['rear']}


def fa_dual_holds(base_r, parents=('gun_r', 'gun_l'), elbows=((0.26, 0.0, -0.42), (-0.26, 0.0, -0.42))):
    """A right hand on the right gun and the same grip mirrored for the left hand on the left one."""
    r = dict(base_r, parent=parents[0], own_space=True, view_elbow=True, elbow=elbows[0])
    l = dict(r, side='L', parent=parents[1], back=(-r['back'][0], r['back'][1], r['back'][2]), elbow=elbows[1])
    if isinstance(r.get('thumb'), tuple):
        l['thumb'] = (-r['thumb'][0], r['thumb'][1], r['thumb'][2])
    return [r, l]


DUAL_SPEC = dict(front=0.15, slide_len=0.185, frame_front=0.136, nose=0.006, front_serr=4, frame_m=POLY, slide_m=STAINLESS)


def fa_dual_reloads(wid, base_r, slide_y=-0.034):
    tip = lambda a: [('move', 'gun_r', (0, 0, 0), (a, -20, 14)), ('move', 'gun_l', (0, 0, 0), (a, 20, -14))]
    return [
        # Both tipped up and in, the magazines dropping out.
        dict(off=(0, 0.08, 0.02), rot=(0, 0, 0), set=tip(28) + [('move', 'mag', tuple(-FA_UP12 * 0.09), (0, 0, 0)), ('move', 'mag_l', tuple(-FA_UP12 * 0.09), (0, 0, 0))],
             holds=fa_dual_holds(base_r, elbows=((0.24, 0.05, -0.42), (-0.24, 0.05, -0.42)))),
        # Fresh magazines going in, the slides locked back.
        dict(off=(0, 0.08, 0.0), rot=(0, 0, 0), set=tip(40) + [('slide', slide_y), ('move', 'slide_l', (0, slide_y, 0), (0, 0, 0)),
                                                              ('move', 'mag', tuple(-FA_UP12 * 0.025), (0, 0, 0)), ('move', 'mag_l', tuple(-FA_UP12 * 0.025), (0, 0, 0))],
             holds=fa_dual_holds(base_r, elbows=((0.24, 0.0, -0.44), (-0.24, 0.0, -0.44)))),
        # Up again, the slides running forward.
        dict(off=(0, 0.0, 0.02), rot=(6, 0, 0), set=[('slide', slide_y * 0.4), ('move', 'slide_l', (0, slide_y * 0.4, 0), (0, 0, 0))], holds=fa_dual_holds(base_r)),
    ]


fa_add('dual_pistols', 'pistols', lambda root: fa_dual(root, DUAL_SPEC), ((0.0, 0.25, -0.115), (5, 0, 0)), (1.2, 1.0, 1.1), fa_dual_holds(HOLDS['pistol'][0]),
       {'idle': ((0, 0, 0), (0, 0, 0), False, None),
        'fire1': ((0, -0.01, 0.006), (3, 0, 0), 0, ('slide', -0.02)),
        'fire2': ((0, -0.01, 0.006), (3, 0, 0), 1, ('move', 'slide_l', (0, -0.02, 0), (0, 0, 0)))},
       lambda w: fa_dual_reloads(w, HOLDS['pistol'][0]), 0.05,
       aim=dict(eye=0.34, elbows=((0.24, 0.1, -0.38), (-0.24, 0.1, -0.38)), kick=((0, -0.01, 0.004), (3, 0, 0)), special=('slide', -0.02)),
       pickup=((0, 0, 0.015), (0, 90, 30), 14))


# ---- shotguns


SG_GUARD = ([(-0.068, 0.002), (-0.068, -0.024), (-0.012, -0.024), (-0.009, 0.002)], (-0.04, 0.001, -0.017))
RIFLE_GUARD = ([(0.0, -0.024), (0.042, -0.024), (0.047, -0.013), (0.047, 0.005)], (0.021, 0.004, -0.015))
RIFLE_GRIP = [(-0.03, 0.005), (0.005, 0.005), (-0.01, -0.08), (-0.045, -0.085)]
SG_PG = (-0.061, -0.003)  # where a shotgun's pistol grip sits: the rifle's grip moved so its trigger is the shotgun's


def fa_pistol_grip(root, dy, dz, m, guard_m=None):
    """The rifle's pistol grip, trigger guard and trigger, moved along the gun by (dy, dz)."""
    prism(root, fa_shift(RIFLE_GRIP, dy, dz), 0.028, m=m, bev=0.004, name='grip')
    loop, (y, zt, zb) = RIFLE_GUARD
    fa_guard(root, fa_shift(loop, dy, dz), (y + dy, zt + dz, zb + dz), m=guard_m or m)


def fa_rifle_right(dy, dz, elbow=(0.08, -0.3, -0.26)):
    """The rifle's right hand on a pistol grip moved by (dy, dz)."""
    return fa_hold(HOLDS['rifle'][0], dy=dy, dz=dz, elbow=(elbow[0], elbow[1] + dy, elbow[2] + dz))


def fa_stock(root, kind, y0, z0, m, pad_m=None):
    """A stock behind a receiver whose back is at y0, its top line at height z0: 'tube' (a buffer tube
    and a sliding polymer stock), 'skeleton' (a folding stock of steel struts), 'sniper' (a thumbhole)."""
    pad_m = pad_m or RUBBER()
    if kind == 'tube':
        cyl(root, 0.012, 0.2, (0, y0 - 0.1, z0 - 0.002), m=BLUED(), seg=16, name='buffer_tube')
        prism(root, fa_shift([(-0.06, 0.02), (-0.06, -0.012), (-0.2, -0.05), (-0.235, -0.056), (-0.235, 0.024), (-0.12, 0.03)], y0, z0 - 0.02), 0.034, m=m,
              bev=0.005, name='stock')
        box(root, (0.036, 0.014, 0.092), (0, y0 - 0.24, z0 - 0.034), m=pad_m, bev=0.004, name='butt_pad')
        return y0 - 0.247
    if kind == 'skeleton':
        for s in (-1, 1):
            rod(root, (s * 0.013, y0, z0), (s * 0.013, y0 - 0.23, z0 - 0.01), 0.0045, m=BLUED(), name=f'strut_top{s}')
            rod(root, (s * 0.013, y0, z0 - 0.04), (s * 0.013, y0 - 0.23, z0 - 0.07), 0.0045, m=BLUED(), name=f'strut_low{s}')
        box(root, (0.036, 0.012, 0.085), (0, y0 - 0.232, z0 - 0.04), m=pad_m, bev=0.004, name='butt_plate')
        return y0 - 0.238
    if kind == 'fixed':  # a solid polymer stock, a hollow in its middle, a cheek rest on top
        prism(root, fa_shift([(0.0, 0.016), (0.0, -0.034), (-0.08, -0.05), (-0.24, -0.07), (-0.27, -0.075), (-0.27, 0.03), (-0.1, 0.03)], y0, z0 - 0.02), 0.034,
              m=m, bev=0.006, name='stock')
        prism(root, fa_shift([(-0.07, -0.022), (-0.2, -0.045), (-0.2, 0.0), (-0.09, 0.0)], y0, z0 - 0.02), 0.036, m=FA_BORE(), bev=0.003, name='stock_hollow')
        box(root, (0.036, 0.016, 0.11), (0, y0 - 0.277, z0 - 0.042), m=pad_m, bev=0.005, name='butt_pad')
        return y0 - 0.285
    return y0


def fa_pump(root, s):
    """A pump-action or semi-automatic shotgun on the game shotgun's receiver (so its hands and
    shell-loading reload fit): barrel, magazine tube, fore-end, stock, sights and fittings from s."""
    rm, bm_, fm = s.get('receiver_m', BLUED)(), s.get('barrel_m', BLUED)(), s.get('fore_m', WOOD)()
    stm = s.get('stock_m', s.get('fore_m', WOOD))()
    Lb, Lt = s.get('barrel', 0.62), s.get('tube', 0.5)
    y1 = 0.03 + Lb
    br = s.get('bore_r', 0.012)
    cyl(root, br, Lb, (0, 0.03 + Lb / 2, 0.035), m=bm_, seg=20, name='barrel')
    cyl(root, br * 0.72, 0.004, (0, y1 + 0.0005, 0.035), m=FA_BORE(), seg=16, name='bore_mouth')
    if s.get('box_mag'):
        Lt = 0.0
    if Lt:
        cyl(root, 0.0115, Lt, (0, 0.03 + Lt / 2, 0.008), m=s.get('tube_m', BLUED)(), seg=20, name='mag_tube')
        cyl(root, 0.0125, 0.012, (0, 0.03 + Lt, 0.008), m=GUNMETAL(), seg=20, name='tube_cap')
        if Lt < Lb - 0.04:
            box(root, (0.012, 0.03, 0.045), (0, 0.03 + Lt - 0.01, 0.022), m=GUNMETAL(), bev=0.002, name='barrel_clamp')
    # The receiver (a sloped back on the semi-automatics).
    if s.get('action') == 'semi':
        prism(root, [(-0.1, 0.0), (0.105, 0.0), (0.105, 0.062), (-0.06, 0.062), (-0.1, 0.044)], 0.035, m=rm, bev=0.004, name='receiver')
    else:
        box(root, (0.034, 0.2, 0.06), (0, 0.0, 0.03), m=rm, bev=0.004, name='receiver')
    box(root, (0.0352, 0.05, 0.018), (0.0, 0.03, 0.036), m=GUNMETAL(), bev=0.002, name='ejection')
    if s.get('rib'):
        box(root, (0.008, Lb - 0.03, 0.004), (0, 0.03 + Lb / 2, 0.0495), m=bm_, bev=0.001, name='vent_rib')
        for i in range(int(Lb / 0.05)):
            box(root, (0.004, 0.006, 0.004), (0, 0.06 + i * 0.05, 0.0465), m=bm_, bev=0, name=f'rib_post{i}')
    sights = s.get('sights', 'bead')
    zt = 0.0475 + (0.004 if s.get('rib') else 0) + br - 0.012
    if sights == 'ghost':
        # A rear aperture between guard ears on the receiver, a post between ears at the muzzle.
        box(root, (0.024, 0.018, 0.01), (0, -0.075, 0.065), m=BLUED(), bev=0.0015, name='ghost_base')
        for k in (-1, 1):
            box(root, (0.004, 0.016, 0.026), (k * 0.012, -0.075, 0.078), m=BLUED(), bev=0.0006, name=f'ghost_ear{k}')
            box(root, (0.003, 0.012, 0.022), (k * 0.0085, y1 - 0.012, zt + 0.012), m=BLUED(), bev=0.0006, name=f'front_ear{k}')
        box(root, (0.005, 0.008, 0.008), (0, -0.075, 0.074), m=BLUED(), bev=0.0006, name='ghost_stem')
        torus(root, 0.0068, 0.0022, (0, -0.075, 0.084), (90, 0, 0), m=BLUED(), seg=24, seg2=8, name='ghost_ring')
        box(root, (0.016, 0.014, 0.008), (0, y1 - 0.012, zt + 0.002), m=BLUED(), bev=0.001, name='front_base')
        box(root, (0.0032, 0.006, 0.018), (0, y1 - 0.012, zt + 0.011), m=BLUED(), bev=0.0005, name='front_post')
        sight, rear = (0, y1 - 0.012, zt + 0.02), (0, -0.075, 0.084)
    elif sights == 'rifle':
        box(root, (0.022, 0.016, 0.008), (0, 0.06, zt + 0.002), m=BLUED(), bev=0.001, name='leaf_base')
        notch_sight(root, 0.06, zt + 0.006, zt + 0.016, gap=0.005, ear=0.006, length=0.008, m=BLUED())
        box(root, (0.014, 0.018, 0.012), (0, y1 - 0.015, zt + 0.004), m=BLUED(), bev=0.001, name='front_base')
        box(root, (0.003, 0.008, 0.012), (0, y1 - 0.015, zt + 0.014), m=BLUED(), bev=0.0005, name='front_post')
        box(root, (0.003, 0.002, 0.003), (0, y1 - 0.019, zt + 0.019), m=SIGHT_RED(), bev=0.0003, name='front_glow')
        cyl(root, 0.012, 0.02, (0, y1 - 0.015, zt + 0.014), m=BLUED(), seg=16, name='front_hood').scale = (1, 1, 0.9)
        sight, rear = (0, y1 - 0.015, zt + 0.02), (0, 0.06, zt + 0.016)
    else:
        ball(root, 0.0035, (0, y1 - 0.008, zt + 0.002), m=BRASS(), name='bead')
        sight, rear = (0, y1 - 0.008, zt + 0.0055), (0, -0.09, zt + 0.05)
    if s.get('rail'):
        box(root, (0.022, 0.12, 0.007), (0, -0.005, 0.0635), m=BLUED(), bev=0.001, name='top_rail')
        for i in range(8):
            box(root, (0.024, 0.006, 0.003), (0, -0.06 + i * 0.016, 0.0675), m=GUNMETAL(), bev=0, name=f'rail_tooth{i}')
    if s.get('shield'):
        Ls = s['shield']
        box(root, (0.03, Ls, 0.012), (0, 0.11 + Ls / 2, 0.05), m=POLY(), bev=0.003, name='heat_shield')
        for i in range(int(Ls / 0.03)):
            box(root, (0.012, 0.014, 0.003), (0, 0.13 + i * 0.03, 0.0565), m=FA_BORE(), bev=0, name=f'shield_hole{i}')
            box(root, (0.003, 0.014, 0.006), (-0.0152, 0.13 + i * 0.03, 0.05), m=FA_BORE(), bev=0, name=f'shield_hole_l{i}')
    if s.get('saddle'):
        box(root, (0.006, 0.09, 0.032), (-0.02, -0.025, 0.032), m=POLY(), bev=0.002, name='side_saddle')
        for i in range(s['saddle']):
            cyl(root, 0.0102, 0.048, (-0.0285, -0.06 + i * 0.0215, 0.022), m=SHELL(), seg=14, name=f'saddle_shell{i}', axis='Z')
            cyl(root, 0.0108, 0.012, (-0.0285, -0.06 + i * 0.0215, 0.051), m=BRASS(), seg=14, name=f'saddle_base{i}', axis='Z')
    if s.get('brake'):
        cyl(root, br + 0.004, 0.05, (0, y1 + 0.02, 0.035), m=GUNMETAL(), seg=20, bev=0.002, name='muzzle_brake')
        for i in range(3):
            box(root, (br * 2 + 0.01, 0.006, 0.012), (0, y1 + 0.006 + i * 0.013, 0.035), m=FA_BORE(), bev=0, name=f'brake_port{i}')
        y1 += 0.045
    # The fore-end on its slide (a fixed one on the semi-automatics), round or a ribbed polymer one.
    pump = empty('pump', root)
    pc = s.get('pump_y', 0.24)
    fore = s.get('fore', 'wood')
    if fore == 'poly':
        cyl(pump, 0.023, 0.15, (0, pc, 0.012), m=fm, seg=18, bev=0.004, name='forend')
        for i in range(7):
            box(pump, (0.048, 0.006, 0.01), (0, pc - 0.06 + i * 0.02, -0.006), m=POLY_LIGHT(), bev=0.001, name=f'forend_groove{i}')
    elif fore == 'light':
        cyl(pump, 0.024, 0.16, (0, pc, 0.012), m=fm, seg=18, bev=0.004, name='forend')
        cyl(pump, 0.016, 0.03, (0, pc + 0.095, 0.0), m=fm, seg=18, bev=0.002, name='light_head')
        cyl(pump, 0.013, 0.002, (0, pc + 0.111, 0.0), m=mat('fa_light_lens', (0.85, 0.85, 0.8), 0.0, 0.05, emit=(1, 1, 0.9), strength=0.3), seg=18, name='light_lens')
    elif fore == 'slab':  # a long semi-automatic fore-end round the tube
        prism(pump, [(pc - 0.1, 0.03), (pc + 0.1, 0.03), (pc + 0.11, 0.012), (pc + 0.1, -0.012), (pc - 0.1, -0.014)], 0.036, m=fm, bev=0.006, name='forend')
    else:
        cyl(pump, 0.022, 0.16, (0, pc, 0.012), m=fm, seg=18, bev=0.004, name='forend')
        for i in range(6):
            cyl(pump, 0.0228, 0.008, (0, pc - 0.06 + i * 0.022, 0.012), m=WOOD_DARK(), seg=18, name=f'forend_rib{i}')
    # The stock and grip.
    stock = s.get('stock', 'wood')
    if stock == 'wood':
        prism(root, [(-0.1, 0.05), (-0.09, 0.0), (-0.12, -0.05), (-0.17, -0.07), (-0.42, -0.06), (-0.42, 0.05)], 0.036, m=stm, bev=0.006, name='stock')
        box(root, (0.038, 0.02, 0.12), (0, -0.43, -0.005), m=RUBBER() if s.get('pad', True) else stm, bev=0.004, name='butt_pad')
        if not s.get('lever'):  # a lever-action's guard is its lever (fa_lever)
            fa_guard(root, *SG_GUARD, m=rm)
    else:
        fa_pistol_grip(root, *SG_PG, m=s.get('grip_m', POLY)(), guard_m=rm)
        if stock in ('tube', 'skeleton', 'fixed'):
            fa_stock(root, stock, -0.1, 0.045, stm)
        else:
            box(root, (0.03, 0.03, 0.03), (0, -0.105, 0.03), m=rm, bev=0.004, name='end_cap')
    # The magazine: a shell for the loading port (tube), or a box magazine.
    parts = {}
    if s.get('box_mag'):
        mag = empty('mag', root)
        if s.get('drum'):
            # A round drum on a short neck, its winding key on the left.
            box(mag, (0.034, 0.05, 0.03), (0, 0.042, -0.01), m=s.get('mag_m', POLY)(), bev=0.003, name='mag_neck')
            cyl(mag, 0.062, 0.05, (0, 0.045, -0.078), m=s.get('mag_m', POLY)(), seg=32, bev=0.006, name='drum', axis='X')
            cyl(mag, 0.05, 0.054, (0, 0.045, -0.078), m=GUNMETAL(), seg=32, bev=0.002, name='drum_face', axis='X')
            cyl(mag, 0.012, 0.012, (-0.031, 0.045, -0.078), m=STEEL(), seg=16, bev=0.002, name='drum_key', axis='X')
            box(mag, (0.006, 0.03, 0.006), (-0.038, 0.045, -0.078), m=STEEL(), bev=0.001, name='drum_wing')
        else:
            prism(mag, [(0.005, 0.0), (0.075, 0.0), (0.08, -0.12), (0.012, -0.126)], 0.034, m=s.get('mag_m', POLY)(), bev=0.004, name='magazine')
            box(mag, (0.038, 0.072, 0.012), (0, 0.046, -0.128), (-3, 0, 0), POLY(), bev=0.003, name='mag_base')
        box(root, (0.038, 0.08, 0.016), (0, 0.042, 0.004), m=rm, bev=0.003, name='mag_well')
        parts['mag'] = mag
    else:
        sh = empty('load_shell', root, (0, 0.0, -0.016))
        if s.get('rifle'):  # a rifle cartridge (lever-action rifle)
            cartridge(sh, (0, 0.012, 0), 0.0055, 0.06, axis='Y', tip=FA_LEAD, name='load_shell_round')
        else:
            cyl(sh, 0.0108, 0.052, (0, 0.02, 0), m=SHELL(), seg=16, name='load_shell_hull')
            cyl(sh, 0.0113, 0.012, (0, -0.012, 0), m=BRASS(), seg=16, name='load_shell_base')
        parts['load_shell'] = sh
    if s.get('action') == 'semi':
        box(root, (0.002, 0.07, 0.008), (-0.0178, 0.04, 0.042), m=FA_BORE(), bev=0, name='charger_slot')
        ch = empty('charger', root, (-0.018, 0.065, 0.042))
        cyl(ch, 0.005, 0.022, (-0.011, 0, 0), m=STEEL(), seg=14, bev=0.0015, name='charger_rod', axis='X')
        cyl(ch, 0.0075, 0.008, (-0.024, 0, 0), m=STEEL(), seg=16, bev=0.002, name='charger_knob', axis='X')
        parts['charger'] = ch
    parts.update({'muzzle': (0, y1 + 0.005, 0.035), 'pump': pump, 'sight': sight, 'rear': rear})
    return parts


SG_FRAMES = {
    'idle': ((0, 0, 0), (0, 0, 0), False, None),
    'fire1': ((0, -0.03, 0.012), (4, 0, 0), True, None),
    'fire2': ((0, -0.024, 0.01), (3, 0, 0), False, ('pump', -0.08)),
    'fire3': ((0, -0.01, 0.0), (1, 0, 0), False, ('pump', -0.04)),
}
SG_SEMI_FRAMES = {
    'idle': ((0, 0, 0), (0, 0, 0), False, None),
    'fire1': ((0, -0.03, 0.012), (4, 0, 0), True, None),
    'fire2': ((0, -0.022, 0.012), (3.5, 0, 0), False, ('move', 'charger', (0, -0.05, 0), (0, 0, 0))),
    'fire3': ((0, -0.01, 0.004), (1.5, 0, 0), False, None),
}
SG_AIM = AIM['shotgun']


def fa_shotgun_reloads(wid, s):
    """Shells pushed into the tube under the receiver, then the pump racked or (semi-automatics) the
    bolt handle pulled; or, for a box magazine, the magazine changed and the action worked."""
    right = lambda: hold(wid, 'R', elbow=(0.22, -0.05, -0.3))
    pump = s.get('pump_y', 0.24) - 0.24
    if s.get('box_mag'):
        if s.get('drum'):  # the hand round the drum's front edge
            grab = lambda dz: dict(side='L', parent='mag', own_space=True, hug=0, at=(0, 0.1, -0.078 + dz), up=(0, 0, 1), back=(-1, 0.4, 0),
                                   elbow=(-0.18, 0.05, -0.42), view_elbow=True, thumb=(-0.03, 0.07, -0.06 + dz), thumb_dir=(0, -1, 0), cup=0.15)
        else:
            grab = lambda dz: dict(side='L', parent='mag', own_space=True, hug=0, at=(0, 0.048, -0.1 + dz), up=(0, 0, 1), back=(-1, 0.25, 0),
                                   elbow=(-0.18, 0.05, -0.42), view_elbow=True, thumb=(-0.016, 0.04, -0.07 + dz), thumb_dir=(0, 0, 1), cup=0.3)
        out = [
            dict(off=(-0.03, 0.05, 0.1), rot=(8, 30, 8), set=[('move', 'mag', (0, 0.0, -0.07), (-6, 0, 0))], holds=[right(), grab(0)]),
            dict(off=(-0.03, 0.05, 0.1), rot=(8, 30, 8), set=[('move', 'mag', (0, 0.0, -0.02), (0, 0, 0))], holds=[right(), grab(-0.015)]),
        ]
    else:
        out = [dict(fr, holds=[right()] + fr['holds'][1:]) for fr in RELOADS['shotgun'][:2]]
        if s.get('stock', 'wood') != 'wood':  # the shell (and the hand behind it) further forward, clear of the pistol grip
            fwd = lambda sp: (sp[0], sp[1], (sp[2][0], sp[2][1] + 0.06, sp[2][2]), sp[3]) if sp[0] == 'move' else sp
            out = [dict(fr, set=[fwd(sp) for sp in fr['set']]) for fr in out]
    if s.get('action') == 'semi':
        # The gun held further out, so the hand on the bolt handle does not fill the picture.
        out.append(dict(off=(-0.02, 0.1, 0.0), rot=(6, 18, 12), set=[('move', 'charger', (0, -0.05, 0), (0, 0, 0))],
                        holds=[right(), dict(side='L', parent='charger', hug=0, at=(-0.045, 0.0, 0.0), up=(1, 0, 0), back=(-0.2, -0.4, 1), elbow=(-0.2, -0.05, -0.42),
                                             view_elbow=True, thumb='fist', cup=0.35)]))
    else:
        out.append(dict(off=(-0.01, 0.0, 0.02), rot=(4, 10, 4), set=[('pump', -0.085)], holds=[right(), hold(wid, 'L', elbow=(-0.16, 0.1 + pump, -0.34))]))
    return out


def fa_add_shotgun(wid, s, flash=0.085):
    s = dict(s)
    pump = s.get('pump_y', 0.24) - 0.24
    if s.get('stock', 'wood') == 'wood':
        right = dict(HOLDS['shotgun'][0])
        aim = SG_AIM
    else:
        right = fa_rifle_right(*SG_PG, elbow=(0.08, -0.32, -0.26))
        aim = dict(SG_AIM, holds=None)
    left = fa_hold(HOLDS['shotgun'][1], dy=pump, elbow=(-0.2, 0.06 + pump, -0.2))
    if s.get('fore') == 'slab':
        left = fa_hold(left, dz=0.004)
    # The sights are the builder's (barrels differ in length); the eye a little nearer for aperture sights.
    aim = {k: v for k, v in aim.items() if k not in ('rear', 'sight')}
    if s.get('sights', 'bead') != 'bead':
        aim['eye'] = 0.34 if s.get('sights') == 'rifle' else 0.2  # a rifle rear sight sits well forward of the receiver
    view = s.get('view', VIEW['shotgun'])
    fa_add(wid, 'shotguns', lambda root: fa_pump(root, s), view, VIEW_SCALE['shotgun'], [right, left], SG_SEMI_FRAMES if s.get('action') == 'semi' else SG_FRAMES,
           lambda w: fa_shotgun_reloads(w, s), flash, aim=aim, pickup=((0, 0, 0.02), (0, 90, 30), 14))


fa_add_shotgun('tactical_shotgun', dict(barrel=0.5, tube=0.44, pump_y=0.22, stock='tube', receiver_m=BLUED, barrel_m=BLUED, fore='poly', fore_m=POLY, stock_m=POLY,
                                        sights='ghost', rail=True))  # no side saddle: its shells foul the loading hand
fa_add_shotgun('long_tactical_shotgun', dict(barrel=0.6, tube=0.57, stock='wood', stock_m=FA_OD, fore='light', fore_m=FA_OD, receiver_m=FA_PARK, sights='ghost',
                                             shield=0.24, rail=True))
fa_add_shotgun('riot_shotgun', dict(barrel=0.42, tube=0.38, pump_y=0.2, stock='skeleton', fore='poly', fore_m=POLY, receiver_m=FA_PARK, barrel_m=FA_PARK,
                                    sights='bead', grip_m=POLY), flash=0.09)
fa_add_shotgun('combat_shotgun', dict(action='semi', barrel=0.52, tube=0.48, pump_y=0.23, stock='tube', stock_m=FA_TAN, fore='slab', fore_m=FA_TAN, grip_m=FA_TAN,
                                      receiver_m=BLUED, sights='ghost', shield=0.2, rail=True))
fa_add_shotgun('semi_shotgun', dict(action='semi', barrel=0.68, tube=0.46, stock='wood', stock_m=FA_WALNUT, fore='slab', fore_m=FA_WALNUT, receiver_m=GUNMETAL,
                                    rib=True, pump_y=0.22), flash=0.08)
fa_add_shotgun('heavy_shotgun', dict(box_mag=True, barrel=0.54, bore_r=0.0145, pump_y=0.25, stock='tube', stock_m=POLY, fore='poly', fore_m=POLY, receiver_m=GUNMETAL,
                                     brake=True, sights='ghost', rail=True, mag_m=POLY), flash=0.11)
fa_add_shotgun('drum_shotgun', dict(action='semi', box_mag=True, drum=True, barrel=0.46, pump_y=0.23, stock='fixed', stock_m=FA_OD, fore='poly',
                                    fore_m=FA_OD, grip_m=POLY, receiver_m=FA_PARK, mag_m=FA_OD, sights='ghost', shield=0.16), flash=0.095)
fa_add_shotgun('slug_shotgun',dict(barrel=0.52, tube=0.42, pump_y=0.22, stock='wood', stock_m=STOCK_GREEN, fore='poly', fore_m=STOCK_GREEN, receiver_m=BLUED,
                                    sights='ghost'), flash=0.08)  # a ghost ring: rifle sights sit too low over a wooden stock to aim through


# ---- lever-action rifle and shotgun: the pump gun's body with a lever for a trigger guard, loaded through a gate on the right


def fa_lever(root, s):
    """A lever-action gun: the straight-stocked pump gun's barrel, tube and fore-end, a lever whose
    front is the trigger guard and whose loop runs under the wrist, an outside hammer and a loading
    gate on the right of the receiver (with a round for the reload)."""
    parts = fa_pump(root, dict(s, stock='wood', lever=True))
    rm = s.get('receiver_m', BLUED)()
    lever = empty('lever', root)
    loop = [(-0.009, 0.002), (-0.012, -0.024), (-0.068, -0.024), (-0.08, -0.062), (-0.102, -0.092), (-0.15, -0.098), (-0.168, -0.077)]
    for k, (a, b) in enumerate(zip(loop, loop[1:])):
        bar(lever, a, b, 0.012, 0.0045, s.get('lever_m', BLUED)(), f'lever{k}')
    y, zt, zb = SG_GUARD[1]
    mid = (zt + zb) / 2
    prism(root, [(y - 0.0025, zt), (y + 0.0025, zt), (y + 0.003, mid), (y + 0.0055, zb), (y + 0.002, zb), (y - 0.0015, mid)], 0.006, m=BLUED(), bev=0.0008,
          name='trigger')
    box(root, (0.008, 0.014, 0.022), (0, -0.092, 0.066), (-25, 0, 0), BLUED(), bev=0.002, name='hammer')
    box(root, (0.008, 0.008, 0.006), (0, -0.1, 0.079), m=BLUED(), bev=0.001, name='hammer_spur')
    box(root, (0.0025, 0.03, 0.016), (0.0175, 0.035, 0.014), m=s.get('gate_m', GUNMETAL)(), bev=0.001, name='loading_gate')
    nr = empty('new_round', root)
    if s.get('rifle'):
        cartridge(nr, (0.03, -0.01, 0.016), 0.0055, 0.06, axis='Y', tip=FA_LEAD, name='load_round')
    else:
        cyl(nr, 0.0108, 0.052, (0.03, -0.006, 0.016), m=SHELL(), seg=16, name='load_round_hull')
        cyl(nr, 0.0113, 0.012, (0.03, -0.038, 0.016), m=BRASS(), seg=16, name='load_round_base')
    parts.update(lever=lever, lever_pin=(0, -0.009, 0.0), new_round=nr, round_base=(0.03, -0.044, 0.016))
    return parts


LEVER_FRAMES = {
    'idle': ((0, 0, 0), (0, 0, 0), False, None),
    'fire1': ((0, -0.03, 0.012), (4, 0, 0), True, None),
    'fire2': ((0, -0.022, 0.008), (3, 0, 0), False, ('pivot', 'lever', 'lever_pin', (40, 0, 0))),
    'fire3': ((0, -0.01, 0.0), (1, 0, 0), False, ('pivot', 'lever', 'lever_pin', (14, 0, 0))),
}


def fa_lever_reloads(wid, s):
    """Rounds pushed in under the receiver (the gun rolled to show its underside), then the lever worked."""
    right = lambda: hold(wid, 'R', elbow=(0.22, -0.05, -0.3))
    # Rounds pushed in under the receiver as on the pump guns (the round and the hand moved forward, clear of the lever).
    fwd = lambda sp: (sp[0], sp[1], (sp[2][0], sp[2][1] + 0.06, sp[2][2]), sp[3]) if sp[0] == 'move' else sp
    return [
        dict(fr, set=[fwd(sp) for sp in fr['set']], holds=[right()] + fr['holds'][1:]) for fr in RELOADS['shotgun'][:2]
    ] + [
        dict(off=(-0.01, 0.0, 0.02), rot=(4, 10, 4), set=[('pivot', 'lever', 'lever_pin', (40, 0, 0))],
             holds=[right(), hold(wid, 'L', elbow=(-0.16, 0.1 + s.get('pump_y', 0.24) - 0.24, -0.34))]),
    ]


def fa_add_lever(wid, group, s, flash=0.08):
    s = dict(s)
    pump = s.get('pump_y', 0.24) - 0.24
    left = fa_hold(HOLDS['shotgun'][1], dy=pump, dz=0.004 if s.get('fore') == 'slab' else 0.0, elbow=(-0.2, 0.06 + pump, -0.2))
    aim = {k: v for k, v in SG_AIM.items() if k not in ('rear', 'sight')}
    if s.get('sights', 'bead') != 'bead':
        aim['eye'] = 0.34 if s.get('sights') == 'rifle' else 0.2
    fa_add(wid, group, lambda root: fa_lever(root, s), VIEW['shotgun'], VIEW_SCALE['shotgun'], [dict(HOLDS['shotgun'][0]), left], LEVER_FRAMES,
           lambda w: fa_lever_reloads(w, s), flash, aim=aim, pickup=((0, 0, 0.02), (0, 90, 30), 14))


fa_add_lever('lever_shotgun', 'shotguns', dict(barrel=0.56, tube=0.5, pump_y=0.2, fore='slab', fore_m=FA_WALNUT, stock_m=FA_WALNUT, receiver_m=BLUED,
                                               barrel_m=BLUED, sights='bead'), flash=0.085)
fa_add_lever('lever_rifle', 'precision', dict(rifle=True, barrel=0.56, tube=0.5, bore_r=0.0085, pump_y=0.2, fore='slab', fore_m=FA_WALNUT, stock_m=FA_WALNUT,
                                              receiver_m=FA_CASE, barrel_m=BLUED, lever_m=FA_CASE, sights='ghost'), flash=0.06)  # a peep sight on the receiver, clear of the hammer

def fa_break(root, s):
    """A break-action shotgun on the double's action (so its hands and reload fit): barrels side by
    side ('sbs') or over-and-under ('ou'), their length, outside hammers, and a full stock or one
    cut down to a pistol grip ('sawn')."""
    barrels = empty('barrels', root)
    Lb = s.get('barrel', 0.615)
    y1 = 0.045 + Lb
    ou = s.get('layout', 'sbs') == 'ou'
    bm_, wood = s.get('barrel_m', BLUED)(), s.get('wood_m', WOOD)()
    pos = [(0, 0.047), (0, 0.022)] if ou else [(-0.0125, 0.035), (0.0125, 0.035)]
    for k, (x, z) in enumerate(pos):
        cyl(barrels, 0.0125, Lb, (x, 0.045 + Lb / 2, z), m=bm_, seg=22, name=f'barrel{k}')
        cyl(barrels, 0.009, 0.004, (x, y1 + 0.0005, z), m=FA_BORE(), seg=16, name=f'bore{k}')
        cyl(barrels, 0.0095, 0.003, (x, 0.0445, z), m=FA_BORE(), seg=16, name=f'chamber{k}')
        cyl(barrels, 0.0135, 0.012, (x, 0.052, z), m=GUNMETAL(), seg=22, name=f'breech{k}')
    top = pos[0][1] + 0.0125
    box(barrels, (0.009, Lb - 0.015, 0.006), (0, 0.045 + Lb / 2, top + 0.002), m=GUNMETAL(), bev=0.001, name='rib')
    ball(barrels, 0.0032, (0, y1 - 0.012, top + 0.0072), m=BRASS(), name='bead')
    if ou:
        for i in range(int(Lb / 0.06)):
            box(barrels, (0.006, 0.02, 0.006), (0, 0.09 + i * 0.06, 0.0345), m=GUNMETAL(), bev=0, name=f'side_rib{i}')
        fz = 0.002
    else:
        box(barrels, (0.014, Lb - 0.015, 0.008), (0, 0.045 + Lb / 2, 0.0245), m=bm_, bev=0.001, name='under_rib')
        fz = 0.012
    box(barrels, (0.016, 0.05, 0.022), (0, 0.075, fz), m=GUNMETAL(), bev=0.003, name='lump')
    fl = min(0.2, Lb * 0.5)
    fy = 0.1 + fl / 2
    box(barrels, (0.044, fl, 0.026), (0, fy, fz), m=wood, bev=0.009, name='forend')
    box(barrels, (0.02, 0.014, 0.008), (0, fy + fl / 2 - 0.003, fz - 0.012), m=GUNMETAL(), bev=0.002, name='forend_tip')
    shells = empty('shells', barrels)
    ns = empty('new_shells', barrels, (0, 0.03, 0.035))
    for k, (x, z) in enumerate(pos):
        cyl(shells, 0.0102, 0.05, (x, 0.03, z), m=SHELL(), seg=16, name=f'shell{k}')
        cyl(shells, 0.0108, 0.012, (x, 0.0, z), m=BRASS(), seg=16, name=f'shell_base{k}')
        cyl(ns, 0.0102, 0.06, (x, 0.0, z - 0.035), m=SHELL(), seg=16, name=f'new_shell{k}')
        cyl(ns, 0.0108, 0.012, (x, -0.036, z - 0.035), m=BRASS(), seg=16, name=f'new_shell_base{k}')
    act = 0.062 if ou else 0.05
    box(root, (0.05, 0.1, act), (0, -0.005, 0.03 + (act - 0.05) / 2), m=GUNMETAL(), bev=0.004, name='action')
    box(root, (0.051, 0.055, 0.03), (0, -0.01, 0.024), m=s.get('plate_m', FA_CASE)(), bev=0.003, name='side_plates')
    box(root, (0.046, 0.05, 0.016), (0, 0.065, 0.006), m=GUNMETAL(), bev=0.003, name='action_bar')
    cyl(root, 0.006, 0.052, (0, 0.045, 0.012), m=BLUED(), seg=12, name='hinge_pin', axis='X')
    tz = 0.057 + (act - 0.05)
    box(root, (0.016, 0.06, 0.005), (0, -0.07, tz), m=BLUED(), bev=0.0015, name='tang')
    box(root, (0.012, 0.034, 0.006), (0.008, -0.04, tz + 0.001), (0, 0, 18), BLUED(), bev=0.0015, name='top_lever')
    if s.get('hammers'):
        for x in (-1, 1):
            prism(root, [(-0.04, 0.04), (-0.03, 0.046), (-0.036, 0.066), (-0.05, 0.074), (-0.054, 0.068), (-0.044, 0.056)], 0.007, (x * 0.019, 0, 0), m=FA_CASE(),
                  bev=0.001, name=f'hammer{x}')
    if s.get('stock', 'full') == 'sawn':
        grip = [(-0.055, 0.052), (-0.055, 0.008), (-0.085, -0.002), (-0.112, -0.044), (-0.136, -0.074), (-0.164, -0.07), (-0.162, -0.036), (-0.135, 0.02),
                (-0.12, 0.05)]
        prism(root, grip, 0.037, m=wood, bev=0.008, name='stock')
    else:
        stock = [(-0.055, 0.052), (-0.055, 0.008), (-0.085, -0.002), (-0.112, -0.044), (-0.15, -0.066), (-0.178, -0.062), (-0.4, -0.07), (-0.408, 0.044),
                 (-0.2, 0.046), (-0.12, 0.05)]
        prism(root, stock, 0.037, m=wood, bev=0.007, name='stock')
        box(root, (0.039, 0.016, 0.118), (0, -0.412, -0.013), (4, 0, 0), RUBBER(), bev=0.005, name='butt_pad')
    loop, (y, zt, zb) = HOLDS_DOUBLE_GUARD
    fa_guard(root, loop, (y, zt, zb), m=BLUED())
    prism(root, [(y + 0.0145, zt), (y + 0.0195, zt), (y + 0.02, (zt + zb) / 2), (y + 0.0225, zb), (y + 0.019, zb), (y + 0.0155, (zt + zb) / 2)], 0.006, m=BLUED(),
          bev=0.0008, name='trigger_front')
    muzzles = [(x, y1 + 0.004, z) for x, z in pos]
    return {'muzzle': muzzles[0], 'muzzles': muzzles, 'barrels': barrels, 'shells': shells, 'new_shells': ns, 'hinge': (0, 0.045, 0.012),
            'sight': (0, y1 - 0.012, top + 0.0104), 'rear': (0, -0.03, top + 0.0205)}


HOLDS_DOUBLE_GUARD = ([(-0.062, 0.004), (-0.062, -0.021), (-0.006, -0.021), (-0.003, 0.004)], (-0.044, 0.003, -0.014))


def fa_add_break(wid, s, flash=0.07, view=None):
    s = dict(s)
    Lb = s.get('barrel', 0.615)
    fl = min(0.2, Lb * 0.5)
    dy = (0.1 + fl / 2) - 0.2
    dz = -0.01 if s.get('layout') == 'ou' else 0.0
    left = fa_hold(HOLDS['double'][1], dy=dy, dz=dz, elbow=(-0.2, 0.04 + dy, -0.2))
    right = dict(HOLDS['double'][0])
    if s.get('stock') == 'sawn':
        right['elbow'] = (0.1, -0.34, -0.26)

    def reloads(wid):  # the double's reload with this gun's hands (called once its holds are registered)
        out = []
        for k, fr in enumerate(RELOADS['double']):
            hs = [hold(wid, 'R', elbow=(0.22, -0.05, -0.3))] + [fa_hold(h, dy=dy, dz=dz) if h.get('parent') == 'barrels' else h for h in fr['holds'][1:]]
            if k in (0, 2):
                hs = [hs[0], hold(wid, 'L', elbow=(-0.16, 0.12 + dy, -0.3))]
            out.append(dict(fr, holds=hs))
        return out
    # The eye above the rib as on the double (lower on the short gun, so it does not tip up steeply).
    top = 0.0595 if s.get('layout') == 'ou' else 0.0475
    aim = dict(AIM['double'], rear=(0, -0.09, top + (0.032 if s.get('stock') == 'sawn' else 0.0525)))
    fa_add(wid, 'shotguns', lambda root: fa_break(root, s), view or VIEW['double'], VIEW_SCALE['double'], [right, left], FRAMES['double'], reloads, flash, aim=aim,
           pickup=((0, 0, 0.02), (0, 90, 30), 14))


fa_add_break('sawed_off', dict(barrel=0.3, stock='sawn', wood_m=WOOD_DARK), flash=0.1, view=((0.07, 0.3, -0.15), (5, -10, 11)))
fa_add_break('over_under', dict(layout='ou', barrel=0.64, wood_m=FA_WALNUT, plate_m=FA_NICKEL), flash=0.07)
fa_add_break('hammer_double', dict(barrel=0.66, hammers=True, wood_m=FA_BEECH, barrel_m=GUNMETAL), flash=0.075)


# ---- rifles, carbines, submachine guns, light machine guns, marksman rifles
# All on the game rifle's pistol grip and trigger (so its right hand fits) with the magazine where
# the rifle has it (or, on a bullpup, behind the grip), built from the spec s.

RIFLE_RAKE = 0.228  # how far forward a magazine's bottom sits for each unit of its length (the rifle's magazine lean)


def fa_muzzle(root, kind, y, z, r, m=None, supp=0.16):
    """A muzzle device from y forward, on a barrel of radius r at height z. Returns where the muzzle is."""
    m = m or BLUED()
    if kind == 'brake':
        cyl(root, r + 0.0055, 0.05, (0, y + 0.025, z), m=m, seg=18, bev=0.002, name='muzzle_brake')
        for i in range(3):
            box(root, (2 * r + 0.014, 0.005, r * 1.5), (0, y + 0.012 + i * 0.012, z), m=FA_BORE(), bev=0, name=f'brake_slot{i}')
        end = y + 0.05
    elif kind == 'flash':
        cyl(root, r + 0.0025, 0.045, (0, y + 0.0225, z), m=m, seg=16, bev=0.0015, name='flash_hider')
        for k in range(4):
            a = math.radians(45 + k * 90)
            box(root, (0.0032, 0.028, 0.0032), (math.cos(a) * (r + 0.0025), y + 0.027, z + math.sin(a) * (r + 0.0025)), (0, -math.degrees(a), 0), FA_BORE(),
                bev=0, name=f'flash_slot{k}')
        end = y + 0.045
    elif kind == 'supp':
        cyl(root, 0.0195, supp, (0, y + supp / 2, z), m=POLY(), seg=24, bev=0.003, name='suppressor')
        for k, yy in enumerate((y + 0.006, y + supp - 0.005)):
            cyl(root, 0.0202, 0.008, (0, yy, z), m=GUNMETAL(), seg=24, bev=0.001, name=f'supp_ring{k}')
        end = y + supp
    elif kind == 'comp':
        cyl(root, r + 0.004, 0.03, (0, y + 0.015, z), m=m, seg=16, bev=0.0015, name='comp')
        for i in range(2):
            box(root, (0.008, 0.005, 0.004), (0, y + 0.009 + i * 0.011, z + r + 0.003), m=FA_BORE(), bev=0, name=f'comp_port{i}')
        end = y + 0.03
    else:
        end = y
    cyl(root, r * 0.55, 0.003, (0, end + 0.0005, z), m=FA_BORE(), seg=12, name='bore_mouth')
    return end


def fa_rail(root, y0, y1, z, name='top_rail'):
    """A toothed rail on top from y0 to y1, its base at z. Returns the height of its top."""
    box(root, (0.022, y1 - y0, 0.008), (0, (y0 + y1) / 2, z + 0.004), m=BLUED(), bev=0.001, name=name)
    for i in range(int((y1 - y0) / 0.03)):
        box(root, (0.024, 0.006, 0.004), (0, y0 + 0.012 + i * 0.03, z + 0.009), m=GUNMETAL(), bev=0, name=f'{name}_tooth{i}')
    return z + 0.011


def fa_scope(root, y, z, length=0.26, obj=0.024, m=None, base_z=None):
    """A telescopic sight centred at y, its tube at height z, on two rings down to base_z."""
    m = m or POLY()
    tube = length * 0.55
    cyl(root, 0.0145, tube, (0, y, z), m=m, seg=24, name='scope_tube')
    cyl(root, 0.0145, 0.03, (0, y + tube / 2 + 0.015, z), m=m, r2=obj, seg=24, name='scope_cone')
    cyl(root, obj, length * 0.2, (0, y + tube / 2 + 0.03 + length * 0.1, z), m=m, seg=24, bev=0.002, name='scope_bell')
    cyl(root, obj - 0.0035, 0.004, (0, y + tube / 2 + 0.03 + length * 0.2, z), m=LENS(), seg=24, name='scope_lens')
    cyl(root, 0.0145, 0.022, (0, y - tube / 2 - 0.011, z), m=m, r2=0.0175, seg=24, name='scope_ocular_cone')
    cyl(root, 0.0178, length * 0.12, (0, y - tube / 2 - 0.022 - length * 0.06, z), m=m, seg=24, bev=0.002, name='scope_ocular')
    cyl(root, 0.0105, 0.02, (0, y + 0.01, z + 0.022), m=m, seg=16, bev=0.002, name='turret_top', axis='Z')
    cyl(root, 0.0105, 0.02, (-0.022, y + 0.01, z), m=m, seg=16, bev=0.002, name='turret_side', axis='X')
    base_z = z - 0.03 if base_z is None else base_z
    for k, yy in enumerate((y - tube * 0.35, y + tube * 0.35)):
        cyl(root, 0.0175, 0.014, (0, yy, z), m=BLUED(), seg=24, name=f'scope_ring{k}')
        box(root, (0.02, 0.014, z - base_z), (0, yy, (z + base_z) / 2), m=BLUED(), bev=0.002, name=f'ring_base{k}')


def fa_sights(root, kind, ry0, ry1, fy, top, bz=0.035):
    """Sights for a receiver whose top is at `top`, from ry0 to ry1, the front sight (if any) at fy.
    Returns (rear, sight): the points lined up in the sight pictures (None for a telescopic sight)."""
    if kind == 'scope':
        rt = fa_rail(root, ry0 + 0.01, ry1 - 0.005, top)
        fa_scope(root, (ry0 + ry1) / 2 + 0.01, rt + 0.03, base_z=rt)
        return None, None
    if kind == 'carry':
        # A carrying handle with an aperture at its back; a tall front post on the gas block.
        for k, yy in enumerate((ry0 + 0.03, ry1 - 0.03)):
            box(root, (0.016, 0.02, 0.03), (0, yy, top + 0.015), m=BLUED(), bev=0.003, name=f'carry_post{k}')
        box(root, (0.018, ry1 - ry0 - 0.04, 0.012), (0, (ry0 + ry1) / 2, top + 0.034), m=BLUED(), bev=0.003, name='carry_bar')
        zc = top + 0.048
        for k in (-1, 1):
            box(root, (0.004, 0.014, 0.012), (k * 0.008, ry0 + 0.03, zc - 0.002), m=BLUED(), bev=0.0006, name=f'rear_ear{k}')
        torus(root, 0.0045, 0.0016, (0, ry0 + 0.03, zc), (90, 0, 0), m=BLUED(), seg=20, seg2=6, name='rear_ring')
        prism(root, [(fy - 0.016, bz), (fy + 0.016, bz), (fy + 0.007, zc - 0.012), (fy - 0.007, zc - 0.012)], 0.014, m=BLUED(), bev=0.002, name='front_base')
        for k in (-1, 1):
            box(root, (0.003, 0.01, 0.014), (k * 0.0075, fy, zc - 0.006), m=BLUED(), bev=0.0006, name=f'front_ear{k}')
        box(root, (0.003, 0.004, 0.014), (0, fy, zc - 0.007), m=BLUED(), bev=0.0004, name='front_post')
        return (0, ry0 + 0.03, zc), (0, fy, zc)
    rt = fa_rail(root, ry0 + 0.01, ry1 - 0.005, top)
    if kind == 'dot':
        return fa_reddot(root, ry0 + 0.08, rt, length=0.056, width=0.03, height=0.042)
    if kind == 'holo':
        y = ry0 + 0.085
        box(root, (0.03, 0.08, 0.012), (0, y, rt + 0.006), m=POLY(), bev=0.003, name='holo_base')
        box(root, (0.026, 0.03, 0.008), (0, y - 0.03, rt + 0.016), m=POLY(), bev=0.002, name='holo_buttons')
        h = 0.034
        for k in (-1, 1):
            box(root, (0.005, 0.04, h), (k * 0.0155, y + 0.014, rt + 0.012 + h / 2), m=POLY(), bev=0.0015, name=f'holo_side{k}')
        box(root, (0.036, 0.04, 0.005), (0, y + 0.014, rt + 0.012 + h + 0.0025), m=POLY(), bev=0.0015, name='holo_hood')
        box(root, (0.026, 0.003, h - 0.004), (0, y + 0.03, rt + 0.012 + h / 2), m=LENS(), bev=0, name='holo_glass')
        zc = rt + 0.012 + h * 0.5
        torus(root, 0.0055, 0.0007, (0, y + 0.028, zc), (90, 0, 0), m=SIGHT_DOT(), seg=24, seg2=5, name='holo_ring')
        ball(root, 0.0013, (0, y + 0.028, zc), (1, 0.4, 1), m=SIGHT_DOT(), name='holo_dot')
        return (0, y - 0.006, zc), (0, y + 0.028, zc)
    # Iron sights: an aperture between ears at the back of the rail, a post between ears at fy.
    zc = rt + 0.022
    box(root, (0.024, 0.016, 0.01), (0, ry0 + 0.025, rt + 0.005), m=BLUED(), bev=0.0015, name='rear_base')
    for k in (-1, 1):
        box(root, (0.004, 0.014, 0.026), (k * 0.011, ry0 + 0.025, rt + 0.017), m=BLUED(), bev=0.0006, name=f'rear_ear{k}')
    box(root, (0.005, 0.006, 0.01), (0, ry0 + 0.025, rt + 0.013), m=BLUED(), bev=0.0005, name='rear_stem')
    torus(root, 0.0055, 0.0018, (0, ry0 + 0.025, zc), (90, 0, 0), m=BLUED(), seg=20, seg2=6, name='rear_ring')
    prism(root, [(fy - 0.014, bz), (fy + 0.014, bz), (fy + 0.006, zc - 0.012), (fy - 0.006, zc - 0.012)], 0.016, m=BLUED(), bev=0.002, name='front_base')
    for k in (-1, 1):
        box(root, (0.003, 0.01, 0.016), (k * 0.0078, fy, zc - 0.005), m=BLUED(), bev=0.0006, name=f'front_ear{k}')
    box(root, (0.003, 0.004, 0.015), (0, fy, zc - 0.0075), m=BLUED(), bev=0.0004, name='front_post')
    return (0, ry0 + 0.025, zc), (0, fy, zc)


# Magazines: (y of the middle of its top, length, width, shape). The magazine leans as the rifle's does.
RIFLE_MAGS = {
    'curved': (0.0675, 0.15, 0.024, 'curved'), 'long': (0.0675, 0.21, 0.024, 'curved'), 'straight': (0.067, 0.13, 0.026, 'box'),
    'short': (0.067, 0.085, 0.026, 'box'), 'box_big': (0.07, 0.1, 0.03, 'box'), 'pistol': (0.062, 0.16, 0.022, 'box'),
    'drum': (0.07, 0.15, 0.06, 'drum'), 'belt_box': (0.06, 0.12, 0.07, 'belt'),
}


def fa_rifle_mag(root, kind, m, dy=0.0):
    """The magazine, in a part 'mag' (at the gun's origin) that the reload moves."""
    mid, L, w, shape = RIFLE_MAGS[kind]
    mag = empty('mag', root)
    mid += dy
    if shape == 'curved':
        k = L / 0.15
        front = [(mid + 0.0225 + 0.035 * k * math.sin(t / 6 * 0.9), -L * t / 6) for t in range(7)]
        back = [(mid - 0.0225 + 0.055 * k * math.sin(t / 6 * 0.9), -(L - 0.01) * t / 6) for t in range(7)]
        prism(mag, [*reversed(back), *front], w, m=m, bev=0.003, name='magazine')
        (yb, zb), (yf, zf) = back[-1], front[-1]
        box(mag, (w + 0.004, 0.05, 0.008), (0, (yb + yf) / 2, (zb + zf) / 2 - 0.004), (math.degrees(math.atan2(zf - zb, yf - yb)), 0, 0), POLY(), bev=0.002,
            name='mag_base')
    elif shape == 'box':
        s = RIFLE_RAKE * L
        prism(mag, [(mid - 0.022, 0.0), (mid + 0.022, 0.0), (mid + 0.022 + s, -L), (mid - 0.022 + s, -L)], w, m=m, bev=0.003, name='magazine')
        box(mag, (w + 0.004, 0.05, 0.008), (0, mid + s, -L - 0.003), (12.8, 0, 0), POLY(), bev=0.002, name='mag_base')
        for i in range(2):
            box(mag, (w + 0.0008, 0.024, 0.0025), (0, mid + s * (0.3 + 0.3 * i), -L * (0.3 + 0.3 * i)), (12.8, 0, 0), BLUED(), bev=0, name=f'mag_rib{i}')
    elif shape == 'drum':
        box(mag, (0.026, 0.045, 0.04), (0, mid + 0.004, -0.018), (12.8, 0, 0), m=m, bev=0.003, name='mag_neck')
        cyl(mag, 0.06, w, (0, mid + 0.025, -0.085), m=m, seg=32, bev=0.006, name='drum', axis='X')
        cyl(mag, 0.047, w + 0.004, (0, mid + 0.025, -0.085), m=GUNMETAL(), seg=32, bev=0.002, name='drum_face', axis='X')
        cyl(mag, 0.01, 0.012, (-w / 2 - 0.005, mid + 0.025, -0.085), m=STEEL(), seg=16, bev=0.002, name='drum_key', axis='X')
    else:  # a belt box hanging under the left of the receiver, the belt running up into the feed
        box(mag, (w, 0.11, L), (-0.012, mid + 0.02, -L / 2 - 0.004), m=m, bev=0.005, name='belt_box')
        box(mag, (w + 0.002, 0.07, 0.01), (-0.012, mid + 0.02, -0.03), m=GUNMETAL(), bev=0.002, name='belt_box_latch')
        for i in range(3):
            box(mag, (0.042, 0.012, 0.01), (-0.03 - i * 0.004, mid + 0.02, 0.006 + i * 0.009), (0, 30, 0), BRASS(), bev=0.002, name=f'belt_link{i}')
    return mag


def fa_mag_grip(kind, dy=0.0, dz=0.0):
    """The left hand's hold on a magazine part (in its space): (frame one, frame two) when it comes
    out and goes in. dz: how far into the gun it is."""
    mid, L, w, shape = RIFLE_MAGS[kind]
    mid += dy
    if shape == 'drum':
        g = lambda z: dict(side='L', parent='mag', own_space=True, hug=0, at=(0, mid + 0.088, z), up=(0, 0, 1), back=(-1, 0.4, 0), elbow=(-0.18, 0.05, -0.42),
                           view_elbow=True, thumb=(-0.034, mid + 0.06, z + 0.02), thumb_dir=(0, -1, 0), cup=0.15)
        return g(-0.085), g(-0.1)
    if shape == 'belt':
        g = lambda z: dict(side='L', parent='mag', own_space=True, hug=0, at=(-0.012, mid + 0.02, z), up=(0, 1, 0), back=(0, 0, -1), elbow=(-0.18, 0.05, -0.42),
                           view_elbow=True, thumb='fist', cup=0.35)
        return g(-L - 0.012), g(-L - 0.016)

    def g(z):
        y = mid + RIFLE_RAKE * -z
        return dict(side='L', parent='mag', own_space=True, hug=0, at=(0, y, z), up=tuple(RIFLE_MAG), back=(-1, 0.25, 0), elbow=(-0.18, 0.05, -0.42),
                    view_elbow=True, thumb=(-0.014, y - 0.013, z + 0.03), thumb_dir=tuple(RIFLE_MAG), cup=0.3)
    return g(-L + 0.05), g(-L + 0.03)


def fa_rifle(root, s):
    """A rifle, carbine, submachine gun, light machine gun or marksman rifle on the rifle's grip."""
    rm = s.get('receiver_m', GUNMETAL)()
    fm = s.get('furn_m', POLY)
    hm, stm = s.get('hg_m', fm)(), s.get('stock_m', fm)()
    bz, br = 0.035, s.get('barrel_r', 0.009)
    bp = s.get('bullpup')
    ry0, ry1 = s.get('rec', (-0.08, 0.18))
    hl = s.get('hg_len', 0.22)
    parts = {}
    if bp:
        # One long body from the butt to the fore-end, the action and magazine behind the grip.
        ry0, ry1 = -0.1, 0.2
        prism(root, [(0.2, 0.058), (0.21, 0.03), (0.2, 0.004), (-0.052, 0.004), (-0.064, -0.03), (-0.3, -0.036), (-0.345, -0.07), (-0.36, -0.07), (-0.36, 0.062),
                     (-0.2, 0.064), (0.0, 0.062)], 0.044, m=hm, bev=0.006, name='body')
        box(root, (0.046, 0.016, 0.13), (0, -0.366, -0.004), m=RUBBER(), bev=0.005, name='butt_pad')
        box(root, (0.045, 0.09, 0.02), (0, -0.16, 0.035), m=rm, bev=0.003, name='ejection_cover')
        hg0, hg1, top = 0.2, 0.2, 0.062
    else:
        top = 0.0575
        box(root, (0.036, ry1 - ry0, 0.055), (0, (ry0 + ry1) / 2, 0.03), m=rm, bev=0.004, name='receiver')
        box(root, (0.0365, 0.05, 0.016), (0, ry0 + 0.15, 0.036), m=BLUED(), bev=0.002, name='ejection_port')
        box(root, (0.0345, 0.045, 0.024), (0, 0.068, 0.0), m=rm, bev=0.003, name='mag_well')
        hg0, hg1 = ry1, ry1 + hl
        kind = s.get('hg', 'vent')
        zc = 0.032
        if kind == 'rail':
            box(root, (0.044, hl, 0.05), (0, hg0 + hl / 2, zc), m=hm, bev=0.004, name='handguard')
            for k, (x, z, sx, sz) in enumerate(((-0.023, zc, 0.006, 0.014), (0, zc - 0.026, 0.014, 0.006))):
                box(root, (sx, hl - 0.02, sz), (x, hg0 + hl / 2, z), m=BLUED(), bev=0.001, name=f'side_rail{k}')
                for i in range(int((hl - 0.02) / 0.022)):
                    box(root, (sx + 0.003 if x else sx * 0.6, 0.005, sz * 0.6 if x else sz + 0.003), (x - 0.0015 if x else 0, hg0 + 0.015 + i * 0.022, z), m=GUNMETAL(),
                        bev=0, name=f'side_tooth{k}{i}')
        elif kind == 'round':
            cyl(root, 0.024, hl, (0, hg0 + hl / 2, bz), m=hm, seg=22, bev=0.003, name='handguard')
            for i in range(int(hl / 0.026)):
                box(root, (0.05, 0.012, 0.006), (0, hg0 + 0.016 + i * 0.026, bz + 0.01), m=FA_BORE(), bev=0, name=f'hg_slot{i}')
            cyl(root, 0.026, 0.012, (0, hg0 + 0.006, bz), m=GUNMETAL(), seg=22, bev=0.002, name='hg_cap')
        elif kind == 'wood':
            box(root, (0.04, hl, 0.044), (0, hg0 + hl / 2, zc - 0.002), m=hm, bev=0.01, name='handguard')
            cyl(root, 0.011, hl * 0.85, (0, hg0 + hl * 0.42, bz + 0.026), m=hm, seg=16, bev=0.002, name='gas_cover')
        elif kind == 'slim':
            box(root, (0.038, hl, 0.044), (0, hg0 + hl / 2, zc + 0.002), m=hm, bev=0.008, name='handguard')
            for i in range(int(hl / 0.04)):
                box(root, (0.0392, 0.022, 0.007), (0, hg0 + 0.02 + i * 0.04, zc), m=FA_BORE(), bev=0.002, name=f'hg_slot{i}')
        elif kind == 'jacket':  # a perforated barrel jacket (submachine guns, machine guns)
            cyl(root, 0.018, hl, (0, hg0 + hl / 2, bz + 0.004), m=hm, seg=22, bev=0.002, name='jacket')
            for i in range(int(hl / 0.026)):
                for x in (-1, 1):
                    cyl(root, 0.0045, 0.006, (x * 0.0168, hg0 + 0.016 + i * 0.026, bz + 0.004), m=FA_BORE(), seg=10, name=f'hole{x}{i}', axis='X')
                cyl(root, 0.0045, 0.006, (0, hg0 + 0.016 + i * 0.026, bz + 0.0215), m=FA_BORE(), seg=10, name=f'hole_top{i}', axis='Z')
        else:
            box(root, (0.04, hl, 0.05), (0, hg0 + hl / 2, zc), m=hm, bev=0.006, name='handguard')
            for i in range(int(hl / 0.034)):
                box(root, (0.041, 0.016, 0.008), (0, hg0 + 0.025 + i * 0.034, zc + 0.006), m=POLY_LIGHT(), bev=0, name=f'vent{i}')
    lb = s.get('barrel', 0.16)
    y1 = hg1 + lb
    cyl(root, br, lb + 0.02, (0, hg1 + lb / 2 - 0.01, bz), m=BLUED(), seg=16, name='barrel')
    fy = s.get('front_y', hg1 - 0.012 if not bp else hg1 + 0.03)
    if s.get('gas_block', s.get('sights') in ('iron', 'carry')) and not bp:
        box(root, (0.022, 0.024, 0.026), (0, fy, bz + 0.004), m=BLUED(), bev=0.002, name='gas_block')
    muzzle = fa_muzzle(root, s.get('muzzle'), y1, bz, br, supp=s.get('supp', 0.16))
    rear, sight = fa_sights(root, s.get('sights', 'dot'), ry0, ry1 if not bp else 0.16, fy, top)
    # Grip, trigger, magazine, charging handle, stock.
    fa_pistol_grip(root, 0, 0, s.get('grip_m', fm)(), guard_m=rm)
    mk = s.get('mag', 'curved')
    parts['mag'] = fa_rifle_mag(root, mk, s.get('mag_m', POLY_LIGHT)(), dy=-0.19 if bp else 0.0)
    cy = s.get('charger_y', 0.12 if bp else ry1 - 0.025)
    box(root, (0.002, 0.08, 0.008), (-0.0185 - (0.004 if bp else 0), cy - 0.035, 0.042), m=FA_BORE(), bev=0, name='charger_slot')
    ch = empty('charger', root, (-0.018 - (0.004 if bp else 0), cy, 0.042))
    cyl(ch, 0.006, 0.03, (-0.015, 0, 0), m=BLUED(), seg=14, bev=0.0015, name='charger_rod', axis='X')
    cyl(ch, 0.0085, 0.01, (-0.032, 0, 0), m=POLY(), seg=16, bev=0.002, name='charger_knob', axis='X')
    parts['charger'] = ch
    if not bp:
        stock = s.get('stock', 'tube')
        if stock == 'wood':
            prism(root, fa_shift([(0.0, 0.055), (0.0, -0.005), (-0.06, -0.03), (-0.28, -0.06), (-0.29, -0.065), (-0.29, 0.052), (-0.1, 0.058)], ry0), 0.034, m=stm,
                  bev=0.008, name='stock')
            box(root, (0.036, 0.012, 0.118), (0, ry0 - 0.295, -0.006), m=FA_BORE(), bev=0.004, name='butt_plate')
        elif stock == 'side_folded':
            for k, z in enumerate((0.045, 0.01)):
                rod(root, (-0.024, ry0 + 0.01, z), (-0.024, ry0 + 0.22, z + 0.004), 0.004, m=BLUED(), name=f'folded_strut{k}')
            box(root, (0.012, 0.012, 0.06), (-0.024, ry0 + 0.225, 0.03), m=RUBBER(), bev=0.003, name='folded_plate')
            box(root, (0.03, 0.02, 0.04), (0, ry0 - 0.008, 0.035), m=rm, bev=0.004, name='end_cap')
        elif stock != 'none':
            fa_stock(root, stock, ry0, 0.045, stm)
    # Fittings.
    if s.get('foregrip'):
        gy = s['foregrip'] + hg0
        box(root, (0.02, 0.03, 0.008), (0, gy, 0.004), m=BLUED(), bev=0.002, name='foregrip_mount')
        prism(root, [(gy - 0.018, 0.003), (gy + 0.016, 0.003), (gy + 0.012, -0.072), (gy - 0.015, -0.074)], 0.026, m=POLY(), bev=0.005, name='foregrip')
    if s.get('bipod'):
        by = hg1 - 0.025
        box(root, (0.022, 0.024, 0.012), (0, by, 0.002), m=BLUED(), bev=0.002, name='bipod_mount')
        for k in (-1, 1):
            rod(root, (k * 0.009, by - 0.005, -0.004), (k * 0.009, by - 0.17, -0.002), 0.0045, m=BLUED(), name=f'bipod_leg{k}')
            ball(root, 0.0058, (k * 0.009, by - 0.172, -0.002), m=RUBBER(), name=f'bipod_foot{k}')
    if s.get('light'):
        ly = hg1 - 0.05
        cyl(root, 0.0115, 0.06, (-0.034, ly, 0.03), m=POLY(), seg=16, bev=0.002, name='light')
        cyl(root, 0.0125, 0.008, (-0.034, ly + 0.03, 0.03), m=STEEL(), seg=16, name='light_bezel')
        cyl(root, 0.0105, 0.002, (-0.034, ly + 0.0345, 0.03), m=mat('fa_light_lens', (0.85, 0.85, 0.8), 0.0, 0.05, emit=(1, 1, 0.9), strength=0.3), seg=16,
            name='light_lens')
    if s.get('carry_handle'):  # a machine gun's carrying handle on the barrel
        hy = hg1 + 0.02
        box(root, (0.014, 0.014, 0.05), (0.0, hy, bz + 0.03), m=BLUED(), bev=0.003, name='carry_post')
        box(root, (0.016, 0.1, 0.014), (-0.0, hy - 0.04, bz + 0.058), m=POLY(), bev=0.004, name='carry_grip')
    if s.get('feed_cover'):  # a belt feed: a hinged cover on top of the receiver
        cov = empty('cover', root, (0, ry0 + 0.03, top))
        box(cov, (0.04, 0.14, 0.014), (0, 0.07, 0.007), m=rm, bev=0.003, name='feed_cover')
        box(cov, (0.02, 0.012, 0.01), (0, 0.004, 0.015), m=BLUED(), bev=0.002, name='cover_latch')
        parts['cover'] = cov
        parts['cover_pin'] = (0, ry0 + 0.03, top)
    parts.update({'muzzle': (0, muzzle + 0.004, bz), 'rear': rear, 'sight': sight, 'hg': (hg0, hg1)})
    if rear is None:
        del parts['rear'], parts['sight']
    return parts


FA_RIFLE_FRAMES = {
    'idle': ((0, 0, 0), (0, 0, 0), False, None),
    'fire1': ((0, -0.016, 0.006), (1.5, 0, 0), True, None),
    'fire2': ((0, -0.009, 0.003), (0.8, 0, 0), 'alt', None),
}
FA_BATTLE_FRAMES = {
    'idle': ((0, 0, 0), (0, 0, 0), False, None),
    'fire1': ((0, -0.024, 0.01), (3, 0, 0), True, None),
    'fire2': ((0, -0.016, 0.008), (2, 0, 0), False, None),
}


def fa_rifle_reloads(wid, s):
    """Magazine out, a fresh one in (the left hand on it), the charging handle pulled back."""
    bp = s.get('bullpup')
    mk = s.get('mag', 'curved')
    a, b = fa_mag_grip(mk, dy=-0.19 if bp else 0.0)
    right = lambda: hold(wid, 'R', elbow=(0.22, -0.02, -0.3))
    axis = RIFLE_MAG if RIFLE_MAGS[mk][3] != 'belt' else Vector((0, 0, 1))
    turn = (8, 30, 8) if not bp else (10, 40, 4)
    out = [
        dict(off=(-0.03, 0.06, 0.12), rot=turn, set=[('move', 'mag', tuple(-axis * 0.055), (-8, 0, 0))], holds=[right(), a]),
        dict(off=(-0.03, 0.06, 0.12), rot=turn, set=[('move', 'mag', tuple(-axis * 0.018), (0, 0, 0))], holds=[right(), b]),
    ]
    if s.get('feed_cover'):
        # The feed cover lifted and the belt laid in: the left hand on the cover.
        out.append(dict(off=(-0.02, 0.02, 0.05), rot=(10, 16, 10), set=[('pivot', 'cover', 'cover_pin', (70, 0, 0))],
                        holds=[right(), dict(side='L', parent='cover', own_space=True, hug=0, at=(0, 0.13, 0.016), up=(1, 0, 0), back=(0, -0.3, 1), elbow=(-0.2, 0.0, -0.4),
                                             view_elbow=True, thumb='fist', cup=0.35)]))
    else:
        out.append(dict(off=(-0.02, 0.0, 0.03), rot=(6, 18, 12), set=[('move', 'charger', (0, -0.055, 0), (0, 0, 0))],
                        holds=[right(), dict(side='L', parent='charger', hug=0, at=(-0.05, 0.0, 0.0), up=(1, 0, 0), back=(-0.2, -0.4, 1), elbow=(-0.2, -0.05, -0.42),
                                             view_elbow=True, thumb='fist', cup=0.35)]))
    return out


def fa_add_rifle(wid, group, s, flash=0.06, frames=None, view=None, scale=None, aim_eye=0.2, pickup_elev=14):
    s = dict(s)
    right = dict(HOLDS['rifle'][0])
    hl = s.get('hg_len', 0.22)
    hg0 = 0.2 if s.get('bullpup') else s.get('rec', (-0.08, 0.18))[1]
    if s.get('foregrip'):
        gy = hg0 + s['foregrip']
        left = fa_hold(HOLDS['smg'][1], dy=gy - 0.203, dz=-0.007, elbow=(-0.12, gy - 0.22, -0.28))
        aim_l = (-0.14, 0.14, -0.34)
    else:
        ly = hg0 + (min(0.12, hl * 0.55) if not s.get('bullpup') else -0.07)
        dz = {'round': 0.003, 'jacket': 0.007}.get(s.get('hg'), 0.0)
        left = fa_hold(HOLDS['rifle'][1], dy=ly - 0.3, dz=dz, elbow=(-0.2, ly - 0.2, -0.2))
        aim_l = (-0.16, 0.16, -0.32)
    aim = None
    if s.get('sights', 'dot') != 'scope':
        aim = dict(eye=aim_eye, elbows=((0.22, -0.02, -0.3), aim_l), kick=((0, -0.01, 0.003), (1.5, 0, 0)))
    fa_add(wid, group, lambda root: fa_rifle(root, s), view or VIEW['rifle'], scale or VIEW_SCALE['rifle'], [right, left], frames or FA_RIFLE_FRAMES,
           lambda w: fa_rifle_reloads(w, s), flash, aim=aim, pickup=((0, 0, 0.02), (0, 90, 30), pickup_elev))


# Rifles and carbines.
fa_add_rifle('military_rifle', 'rifles', dict(hg='rail', hg_len=0.22, sights='holo', mag='straight', muzzle='flash', foregrip=0.1, receiver_m=FA_TAN, furn_m=FA_TAN,
                                              mag_m=FA_TAN, hg_m=FA_TAN))
fa_add_rifle('compact_rifle', 'rifles', dict(hg='slim', hg_len=0.15, barrel=0.07, sights='dot', mag='curved', muzzle='comp', stock='skeleton', receiver_m=GUNMETAL,
                                             furn_m=POLY, mag_m=POLY), flash=0.07)
fa_add_rifle('bullpup_rifle', 'rifles', dict(bullpup=True, barrel=0.2, sights='holo', mag='straight', muzzle='flash', furn_m=STOCK_GREEN, receiver_m=POLY,
                                             mag_m=POLY_LIGHT))
fa_add_rifle('burst_rifle', 'rifles', dict(hg='round', hg_len=0.2, barrel=0.18, sights='carry', mag='straight', muzzle='flash', stock='fixed', receiver_m=BLUED,
                                           furn_m=POLY, mag_m=BLUED), frames=dict(FA_RIFLE_FRAMES, fire3=((0, -0.004, 0.001), (0.4, 0, 0), True, None)))
fa_add_rifle('heavy_rifle', 'rifles', dict(hg='rail', hg_len=0.25, barrel=0.18, barrel_r=0.011, sights='dot', mag='box_big', muzzle='brake', stock='fixed', bipod=True,
                                           receiver_m=GUNMETAL, furn_m=FA_GREY, mag_m=GUNMETAL), flash=0.075, frames=FA_BATTLE_FRAMES)
fa_add_rifle('tactical_rifle', 'rifles', dict(hg='slim', hg_len=0.27, barrel=0.1, sights='holo', mag='straight', muzzle='flash', light=True, foregrip=0.15,
                                              receiver_m=POLY, furn_m=FA_GREY, mag_m=POLY))
fa_add_rifle('battle_rifle', 'rifles', dict(rec=(-0.08, 0.2), hg='wood', hg_len=0.2, barrel=0.2, barrel_r=0.01, sights='iron', mag='box_big', muzzle='flash',
                                            stock='wood', receiver_m=BLUED, furn_m=WOOD, mag_m=BLUED, grip_m=WOOD), flash=0.075, frames=FA_BATTLE_FRAMES)
fa_add_rifle('carbine', 'rifles', dict(hg='round', hg_len=0.17, barrel=0.1, sights='iron', mag='curved', muzzle='flash', receiver_m=FA_PARK, furn_m=FA_OD,
                                       mag_m=FA_PARK))
fa_add_rifle('drum_rifle', 'rifles', dict(hg='vent', hg_len=0.22, sights='dot', mag='drum', muzzle='brake', stock='fixed', receiver_m=GUNMETAL, furn_m=POLY,
                                          mag_m=POLY))
fa_add_rifle('suppressed_rifle', 'rifles', dict(hg='slim', hg_len=0.2, barrel=0.04, sights='holo', mag='straight', muzzle='supp', supp=0.17, receiver_m=FA_OD,
                                                furn_m=FA_OD, mag_m=POLY), flash=0.025)
fa_add_rifle('sporting_rifle', 'rifles', dict(hg='wood', hg_len=0.2, barrel=0.18, sights='iron', mag='short', stock='wood', receiver_m=BLUED, furn_m=FA_BEECH,
                                              grip_m=FA_BEECH, mag_m=BLUED), frames=FA_BATTLE_FRAMES)

# Submachine guns (the rifle's grip, a shorter gun, the SMG's place in view).
SMG_VIEW, SMG_SCALE = VIEW['smg'], VIEW_SCALE['smg']
FA_SMG_FRAMES = {
    'idle': ((0, 0, 0), (0, 0, 0), False, None),
    'fire1': ((0, -0.012, 0.006), (2, 0, 0), True, None),
    'fire2': ((0, -0.007, 0.003), (1, 0, 0), 'alt', None),
}
fa_add_rifle('military_smg', 'smgs', dict(rec=(-0.06, 0.15), hg='rail', hg_len=0.1, barrel=0.04, sights='holo', mag='pistol', muzzle='flash', stock='side_folded',
                                          foregrip=0.05, receiver_m=FA_OD, furn_m=POLY, mag_m=POLY), flash=0.05, frames=FA_SMG_FRAMES, view=SMG_VIEW, scale=SMG_SCALE)
fa_add_rifle('tactical_smg', 'smgs', dict(rec=(-0.06, 0.15), hg='slim', hg_len=0.12, barrel=0.04, sights='dot', mag='pistol', muzzle='flash', stock='tube', light=True,
                                          receiver_m=POLY, furn_m=FA_GREY, mag_m=POLY), flash=0.05, frames=FA_SMG_FRAMES, view=SMG_VIEW, scale=SMG_SCALE)
fa_add_rifle('heavy_smg', 'smgs', dict(rec=(-0.06, 0.17), hg='rail', hg_len=0.12, barrel=0.05, barrel_r=0.011, sights='iron', mag='straight', muzzle='brake',
                                       stock='fixed', receiver_m=FA_TAN, furn_m=FA_TAN, mag_m=POLY), flash=0.06, frames=FA_SMG_FRAMES, view=SMG_VIEW, scale=SMG_SCALE)
fa_add_rifle('suppressed_smg', 'smgs', dict(rec=(-0.06, 0.12), hg='round', hg_len=0.13, barrel=0.0, sights='iron', mag='pistol', muzzle='supp', supp=0.1,
                                            stock='skeleton', receiver_m=BLUED, furn_m=POLY, mag_m=BLUED), flash=0.02, frames=FA_SMG_FRAMES,
             view=SMG_VIEW, scale=SMG_SCALE)
fa_add_rifle('classic_smg', 'smgs', dict(rec=(-0.06, 0.14), hg='wood', hg_len=0.14, barrel=0.06, sights='iron', mag='pistol', muzzle='comp', stock='wood',
                                         receiver_m=BLUED, furn_m=WOOD, grip_m=WOOD, mag_m=BLUED), flash=0.055, frames=FA_SMG_FRAMES, view=SMG_VIEW, scale=SMG_SCALE)
fa_add_rifle('drum_smg', 'smgs', dict(rec=(-0.06, 0.14), hg='jacket', hg_len=0.12, barrel=0.03, sights='iron', mag='drum', muzzle='comp', stock='fixed',
                                      receiver_m=GUNMETAL, furn_m=POLY, mag_m=GUNMETAL), flash=0.055, frames=FA_SMG_FRAMES, view=SMG_VIEW, scale=SMG_SCALE)
fa_add_rifle('light_smg', 'smgs', dict(rec=(-0.06, 0.12), hg='jacket', hg_len=0.08, barrel=0.03, sights='iron', mag='short', stock='skeleton',
                                       receiver_m=STAINLESS, furn_m=POLY, mag_m=POLY), flash=0.045, frames=FA_SMG_FRAMES, view=SMG_VIEW, scale=SMG_SCALE)

DUAL_SMG_SPEC = dict(rec=(-0.06, 0.12), hg='jacket', hg_len=0.08, barrel=0.03, sights='iron', mag='pistol', stock='none', receiver_m=GUNMETAL, furn_m=POLY,
                     mag_m=POLY)


def fa_dual_smg(root, s, x=0.11):
    """Two stockless submachine guns, one in each hand."""
    gr, gl = empty('gun_r', root, (x, 0, 0)), empty('gun_l', root, (-x, 0, 0))
    pr, pl = fa_rifle(gr, s), fa_rifle(gl, s)
    m = lambda p, dx: (p[0] + dx, p[1], p[2])
    return {'gun_r': gr, 'gun_l': gl, 'mag': pr['mag'], 'mag_l': pl['mag'], 'muzzle': m(pr['muzzle'], x), 'muzzles': [m(pr['muzzle'], x), m(pl['muzzle'], -x)],
            'sight': pr['sight'], 'rear': pr['rear']}


def fa_dual_smg_reloads(wid):
    base_r = HOLDS['rifle'][0]
    tip = lambda a: [('move', 'gun_r', (0, 0, 0), (a, -20, 14)), ('move', 'gun_l', (0, 0, 0), (a, 20, -14))]
    out = lambda d: [('move', 'mag', tuple(-RIFLE_MAG * d), (0, 0, 0)), ('move', 'mag_l', tuple(-RIFLE_MAG * d), (0, 0, 0))]
    return [
        dict(off=(0, 0.08, 0.02), rot=(0, 0, 0), set=tip(28) + out(0.1), holds=fa_dual_holds(base_r, elbows=((0.24, 0.05, -0.42), (-0.24, 0.05, -0.42)))),
        dict(off=(0, 0.08, 0.0), rot=(0, 0, 0), set=tip(40) + out(0.025), holds=fa_dual_holds(base_r, elbows=((0.24, 0.0, -0.44), (-0.24, 0.0, -0.44)))),
        dict(off=(0, 0.0, 0.02), rot=(6, 0, 0), set=None, holds=fa_dual_holds(base_r)),
    ]


fa_add('dual_smgs', 'smgs', lambda root: fa_dual_smg(root, DUAL_SMG_SPEC), ((0.0, 0.28, -0.115), (5, 0, 0)), (1.2, 1.0, 1.1), fa_dual_holds(HOLDS['rifle'][0]),
       {'idle': ((0, 0, 0), (0, 0, 0), False, None), 'fire1': ((0, -0.008, 0.004), (1.5, 0, 0), 0, None), 'fire2': ((0, -0.008, 0.004), (1.5, 0, 0), 1, None)},
       fa_dual_smg_reloads, 0.045, aim=dict(eye=0.34, elbows=((0.24, 0.1, -0.38), (-0.24, 0.1, -0.38)), kick=((0, -0.008, 0.003), (1.5, 0, 0))))

# Light and general-purpose machine guns (belt-fed: the feed cover opened to reload).
fa_add_rifle('lmg', 'heavy', dict(rec=(-0.08, 0.2), hg='rail', hg_len=0.17, barrel=0.24, barrel_r=0.0115, sights='iron', mag='belt_box', muzzle='flash', stock='fixed',
                                  bipod=True, carry_handle=True, feed_cover=True, receiver_m=GUNMETAL, furn_m=POLY, mag_m=FA_OD), flash=0.07)
fa_add_rifle('gpmg', 'heavy', dict(rec=(-0.08, 0.24), hg='jacket', hg_len=0.18, barrel=0.2, barrel_r=0.012, sights='iron', mag='belt_box', muzzle='flash',
                                   stock='wood', bipod=True, carry_handle=True, feed_cover=True, receiver_m=FA_PARK, furn_m=WOOD, grip_m=POLY, mag_m=FA_OD,
                                   front_y=0.6), flash=0.08, view=VIEW['sniper'])

# Marksman and semi-automatic precision rifles (telescopic sights: the game's sniper scope).
fa_add_rifle('marksman_rifle', 'precision', dict(hg='slim', hg_len=0.26, barrel=0.18, barrel_r=0.01, sights='scope', mag='straight', muzzle='brake', stock='fixed',
                                                 receiver_m=FA_TAN, furn_m=FA_TAN, mag_m=POLY), flash=0.07, frames=FA_BATTLE_FRAMES, view=VIEW['sniper'])
fa_add_rifle('semi_sniper', 'precision', dict(rec=(-0.08, 0.2), hg='rail', hg_len=0.26, barrel=0.26, barrel_r=0.011, sights='scope', mag='box_big', muzzle='brake',
                                              stock='fixed', bipod=True, receiver_m=GUNMETAL, furn_m=POLY, mag_m=GUNMETAL), flash=0.08, frames=FA_BATTLE_FRAMES,
             view=VIEW['sniper'])


# ---- bolt-action rifles (on the game sniper's grip and bolt, so its hands and bolt reload fit)

SNIPER_GRIP = [(-0.03, -0.02), (-0.06, -0.088), (-0.112, -0.092), (-0.088, -0.03)]  # the pistol grip inside the sniper's stock


def fa_bolt(root, s):
    """A bolt-action rifle: receiver, barrel (its length and weight), the bolt with its handle and
    knob, a stock ('sporter' wood, 'military' full-length wood, 'chassis', 'heavy', 'sniper'),
    sights ('scope' or 'iron'), magazine ('box', 'internal') and fittings from s."""
    bm_, wm = s.get('barrel_m', BLUED)(), s.get('stock_m', WOOD)()
    rr = s.get('rec_r', 0.0165)
    cyl(root, rr, 0.2, (0, 0.02, 0.04), m=bm_, seg=22, name='receiver')
    box(root, (0.028, 0.2, 0.02), (0, 0.02, 0.028), m=bm_, bev=0.002, name='receiver_base')
    box(root, (0.004, 0.05, 0.014), (0.0158, 0.04, 0.046), m=FA_BORE(), bev=0.0005, name='port')
    lb, r0, r1 = s.get('barrel', 0.62), s.get('barrel_r', 0.0115), s.get('barrel_r1', 0.0088)
    cyl(root, r0, lb, (0, 0.12 + lb / 2, 0.04), m=bm_, r2=r1, seg=20, name='barrel')
    y1 = 0.12 + lb
    if s.get('fluted'):
        for k in range(6):
            a = math.radians(30 + k * 60)
            box(root, (0.003, lb * 0.5, 0.003), (math.cos(a) * (r0 * 0.9), 0.12 + lb * 0.35, 0.04 + math.sin(a) * (r0 * 0.9)), (0, -math.degrees(a), 0), FA_BORE(),
                bev=0, name=f'flute{k}')
    muzzle = fa_muzzle(root, s.get('muzzle'), y1, 0.04, r1, m=GUNMETAL(), supp=s.get('supp', 0.2))
    bolt = empty('bolt', root, (0, 0.0, 0.04))
    cyl(bolt, 0.0095, 0.13, (0, -0.03, 0), m=STEEL(), seg=16, name='bolt_body')
    cyl(bolt, 0.0125, 0.03, (0, -0.1, 0), m=bm_, r2=0.011, seg=16, bev=0.002, name='bolt_shroud')
    if s.get('bent_bolt', True):
        rod(bolt, (0.006, -0.045, 0), (0.044, -0.052, -0.026), 0.0042, m=bm_, name='bolt_handle')
        ball(bolt, 0.0095, (0.047, -0.053, -0.028), m=s.get('knob_m', BLUED)(), name='bolt_knob')
    else:  # a straight handle out to the side, a round knob
        rod(bolt, (0.006, -0.045, 0), (0.046, -0.05, -0.004), 0.0042, m=bm_, name='bolt_handle')
        ball(bolt, 0.0095, (0.049, -0.051, -0.006), m=s.get('knob_m', BLUED)(), name='bolt_knob')
    # The stock, its pistol grip where the sniper's is; a detachable magazine in a part the reload moves.
    kind = s.get('stock', 'sporter')
    mag = empty('mag', root)
    g = SNIPER_GRIP
    if kind == 'military':
        fore = s.get('fore', 0.5)
        stock = [(fore, 0.03), (fore, 0.004), (0.3, -0.01), (0.08, -0.014), (0.04, -0.02), g[0], (-0.07, -0.05), (-0.42, -0.08), (-0.43, -0.08), (-0.43, 0.05),
                 (-0.2, 0.052), (-0.1, 0.044), (-0.08, 0.032)]
        prism(root, stock, 0.036, m=wm, bev=0.006, name='stock')
        box(root, (0.03, fore - 0.14, 0.014), (0, 0.14 + (fore - 0.14) / 2, 0.055), m=wm, bev=0.005, name='handguard')
        for y in (0.28, fore - 0.02):
            cyl(root, 0.022, 0.012, (0, y, 0.035), m=bm_, seg=20, name=f'band{y}').scale = (0.85, 1, 1.15)
        box(root, (0.038, 0.012, 0.13), (0, -0.436, -0.015), m=bm_, bev=0.004, name='butt_plate')
        if s.get('internal_mag', True):
            box(root, (0.022, 0.07, 0.024), (0, 0.06, -0.02), m=bm_, bev=0.003, name='magazine_well')
    elif kind == 'chassis':
        box(root, (0.04, 0.26, 0.032), (0, 0.04, 0.02), m=s.get('chassis_m', FA_TAN)(), bev=0.004, name='chassis')
        hl = s.get('hg_len', 0.3)
        box(root, (0.044, hl, 0.044), (0, 0.17 + hl / 2, 0.034), m=s.get('chassis_m', FA_TAN)(), bev=0.006, name='handguard')
        for i in range(int(hl / 0.04)):
            box(root, (0.0452, 0.022, 0.008), (0, 0.19 + i * 0.04, 0.03), m=FA_BORE(), bev=0.002, name=f'hg_slot{i}')
        prism(root, [g[0], (0.03, -0.02), (0.03, 0.004), (-0.08, 0.004), g[3], g[2], g[1]], 0.03, m=POLY(), bev=0.005, name='grip')
        for k, z in enumerate((0.03, -0.012)):
            box(root, (0.022, 0.24, 0.01), (0, -0.2, z), (0 if k == 0 else -3, 0, 0), BLUED(), bev=0.002, name=f'stock_bar{k}')
        box(root, (0.03, 0.03, 0.07), (0, -0.08, 0.008), m=BLUED(), bev=0.004, name='stock_hinge')
        box(root, (0.04, 0.03, 0.045), (0, -0.26, 0.06), m=POLY(), bev=0.006, name='cheek_rest')
        box(root, (0.04, 0.02, 0.14), (0, -0.33, 0.005), m=RUBBER(), bev=0.005, name='butt_pad')
        box(mag, (0.024, 0.065, 0.034), (0, 0.06, -0.026), m=POLY(), bev=0.003, name='magazine')
    elif kind == 'heavy':
        box(root, (0.05, 0.34, 0.05), (0, 0.06, 0.02), m=s.get('chassis_m', GUNMETAL)(), bev=0.006, name='upper')
        box(root, (0.044, 0.3, 0.05), (0, 0.38, 0.034), m=s.get('chassis_m', GUNMETAL)(), bev=0.006, name='handguard')
        prism(root, [g[0], (0.03, -0.02), (0.03, 0.004), (-0.08, 0.004), g[3], g[2], g[1]], 0.032, m=POLY(), bev=0.005, name='grip')
        box(root, (0.044, 0.3, 0.06), (0, -0.25, 0.03), m=s.get('chassis_m', GUNMETAL)(), bev=0.008, name='stock_body')
        box(root, (0.05, 0.03, 0.16), (0, -0.41, 0.01), m=RUBBER(), bev=0.008, name='butt_pad')
        box(root, (0.034, 0.1, 0.04), (0, -0.25, 0.075), m=POLY(), bev=0.006, name='cheek_rest')
        box(mag, (0.034, 0.08, 0.06), (0, 0.06, -0.035), m=GUNMETAL(), bev=0.004, name='magazine')
        box(root, (0.03, 0.03, 0.08), (0, -0.33, -0.05), m=BLUED(), bev=0.004, name='monopod')
    else:
        # A sporting stock: a pistol grip, a raised cheek piece, a slim fore-end with a dark tip.
        stock = [(0.34, 0.031), (0.34, 0.002), (0.3, -0.008), (0.08, -0.012), (0.04, -0.02), g[0], g[1], g[2], g[3], (-0.14, -0.044), (-0.42, -0.07),
                 (-0.43, -0.07), (-0.43, 0.064), (-0.2, 0.07), (-0.13, 0.07), (-0.1, 0.044), (-0.08, 0.032)]
        if kind == 'sniper':
            stock = [(0.34, 0.031), (0.34, 0.002), (0.3, -0.008), (0.08, -0.012), (0.04, -0.02), g[0], g[1], g[2], g[3], (-0.14, -0.04), (-0.42, -0.07),
                     (-0.43, -0.07), (-0.43, 0.062), (-0.2, 0.074), (-0.13, 0.072), (-0.1, 0.044), (-0.08, 0.032)]
        prism(root, stock, 0.038, m=wm, bev=0.006, name='stock')
        if kind == 'sporter':
            box(root, (0.039, 0.02, 0.038), (0, 0.33, 0.016), m=FA_BORE() if s.get('tip_dark', True) else wm, bev=0.006, name='fore_tip')
        box(root, (0.04, 0.016, 0.136), (0, -0.438, -0.004), m=RUBBER(), bev=0.005, name='butt_pad')
        if s.get('internal_mag', False):
            box(root, (0.024, 0.07, 0.006), (0, 0.06, -0.012), m=bm_, bev=0.002, name='floor_plate')
        else:
            box(mag, (0.024, 0.065, 0.032), (0, 0.06, -0.022), m=bm_, bev=0.003, name='magazine')
    fa_guard(root, [(-0.033, -0.026), (-0.033, -0.045), (0.017, -0.045), (0.021, -0.019)], (-0.007, -0.02, -0.037), m=bm_)
    if s.get('bipod'):
        by = s.get('bipod_y', 0.33)
        box(root, (0.02, 0.02, 0.014), (0, by, -0.006), m=BLUED(), bev=0.002, name='bipod_mount')
        for k in (-1, 1):
            if s.get('bipod_down'):
                rod(root, (k * 0.012, by, -0.01), (k * 0.06, by + 0.03, -0.2), 0.0055, m=BLUED(), name=f'bipod_leg{k}')
                ball(root, 0.008, (k * 0.06, by + 0.03, -0.2), m=RUBBER(), name=f'bipod_foot{k}')
            else:
                rod(root, (k * 0.012, by + 0.005, -0.008), (k * 0.012, by + 0.17, 0.016), 0.0048, m=BLUED(), name=f'bipod_leg{k}')
                ball(root, 0.006, (k * 0.012, by + 0.172, 0.016), m=RUBBER(), name=f'bipod_foot{k}')
    parts = {'muzzle': (0, muzzle + 0.004, 0.04), 'bolt': bolt, 'mag': mag}
    sights = s.get('sights', 'scope')
    if sights == 'scope':
        box(root, (0.016, 0.22, 0.006), (0, 0.06, 0.06), m=BLUED(), bev=0.001, name='scope_rail')
        fa_scope(root, s.get('scope_y', 0.07), 0.1, length=s.get('scope_len', 0.36), obj=s.get('scope_obj', 0.0235), m=s.get('scope_m', POLY)(), base_z=0.063)
    else:
        # A tangent rear sight on the barrel, a hooded post at the muzzle (sight pictures through them).
        ry = 0.16
        box(root, (0.022, 0.04, 0.01), (0, ry, 0.056), m=bm_, bev=0.002, name='rear_base')
        notch_sight(root, ry + 0.01, 0.061, 0.072, gap=0.004, ear=0.006, length=0.008, m=bm_)
        fy = y1 - 0.015
        box(root, (0.012, 0.02, 0.012), (0, fy, 0.054), m=bm_, bev=0.002, name='front_base')
        box(root, (0.003, 0.006, 0.014), (0, fy, 0.065), m=bm_, bev=0.0004, name='front_post')
        for k in (-1, 1):
            box(root, (0.003, 0.014, 0.018), (k * 0.008, fy, 0.067), m=bm_, bev=0.0006, name=f'front_ear{k}')
        parts.update({'rear': (0, ry + 0.01, 0.072), 'sight': (0, fy, 0.072)})
    # A stripper clip of rounds for the loading frame (internal magazines), or a fresh magazine.
    clip = empty('new_clip', root, (0, 0.03, 0.075))
    box(clip, (0.004, 0.04, 0.008), (0.0115, 0, -0.008), m=STEEL(), bev=0.001, name='clip_side_r')
    box(clip, (0.004, 0.04, 0.008), (-0.0115, 0, -0.008), m=STEEL(), bev=0.001, name='clip_side_l')
    for i in range(5):
        cartridge(clip, (0, -0.016 + i * 0.008, 0.02), 0.0055, 0.065, axis='Z', name=f'clip_round{i}')
    parts['new_clip'] = clip
    return parts


def fa_bolt_reloads(wid, s):
    """Rounds in: the bolt drawn back, rounds pushed in from a clip (or a magazine changed), the bolt
    run home. The right hand works the bolt as the sniper's does."""
    on_bolt = lambda: dict(side='R', parent='bolt', hug=0, at=(0.05, -0.053, -0.03), up=(0, 1, 0), back=(1, -0.3, 0.5), elbow=(0.16, 0.15, -0.5),
                           view_elbow=True, thumb='fist', cup=0.4)
    left = lambda: hold(wid, 'L', elbow=(-0.16, 0.12, -0.3))
    back = ('move', 'bolt', (0, -0.075, 0), (0, -62, 0))
    if s.get('internal_mag', s.get('stock') == 'military'):
        thumb_in = dict(side='L', parent='new_clip', own_space=True, hug=0, at=(-0.012, 0.0, 0.07), up=(0, 1, 0), back=(-1, 0, 0.4), elbow=(-0.25, 0.15, -0.3),
                        view_elbow=True, thumb=(0.0, 0.0, 0.06), thumb_dir=(0, 0, -1), cup=0.5)
        return [
            dict(off=(-0.03, 0.08, 0.02), rot=(4, -12, 16), set=[back], holds=[on_bolt(), left()]),
            dict(off=(-0.03, 0.08, 0.03), rot=(4, -12, 16), set=[back, ('show', 'new_clip'), ('move', 'new_clip', (0, -0.03, -0.012), (0, 0, 0))],
                 holds=[on_bolt(), thumb_in]),
            dict(off=(-0.03, 0.08, 0.02), rot=(4, -12, 16), set=[('move', 'bolt', (0, 0, 0), (0, -62, 0))], holds=[on_bolt(), left()]),
        ]
    right = lambda: hold(wid, 'R', elbow=(0.22, -0.05, -0.3))
    bottom = {'chassis': -0.043, 'heavy': -0.065}.get(s.get('stock'), -0.038)
    mag = dict(side='L', parent='mag', own_space=True, hug=0, at=(0, 0.06, bottom - 0.004), up=(0, 1, 0), back=(0, 0, -1), elbow=(-0.18, 0.05, -0.42),
               view_elbow=True, thumb='fist', cup=0.4)
    return [
        dict(off=(-0.03, 0.06, 0.1), rot=(8, 30, 8), set=[('move', 'mag', (0, 0.004, -0.06), (-5, 0, 0))], holds=[right(), mag]),
        dict(off=(-0.03, 0.08, 0.02), rot=(4, -12, 16), set=[back], holds=[on_bolt(), left()]),
        dict(off=(-0.03, 0.08, 0.02), rot=(4, -12, 16), set=[('move', 'bolt', (0, 0, 0), (0, -62, 0))], holds=[on_bolt(), left()]),
    ]


def fa_add_bolt(wid, s, flash=0.08, aim_eye=0.24):
    s = dict(s)
    kind = s.get('stock', 'sporter')
    right, left = dict(HOLDS['sniper'][0]), dict(HOLDS['sniper'][1])
    if kind == 'chassis':
        left = fa_hold(left, dy=0.04, dz=0.026)
    elif kind == 'heavy':
        left = fa_hold(left, dy=0.14, dz=0.026)
    elif kind == 'military':
        left = fa_hold(left, dy=0.02, dz=0.004)
    aim = None
    if s.get('sights', 'scope') == 'iron':
        aim = dict(eye=aim_eye, elbows=((0.22, -0.02, -0.3), (-0.16, 0.16, -0.32)), kick=((0, -0.016, 0.006), (3, 0, 0)))
    fa_add(wid, 'precision', lambda root: fa_bolt(root, s), s.get('view', VIEW['sniper']), VIEW_SCALE['sniper'], [right, left], FRAMES['sniper'],
           lambda w: fa_bolt_reloads(w, s), flash, aim=aim, pickup=((0, 0, 0.02), (0, 90, 30), 14))


fa_add_bolt('classic_rifle', dict(stock='military', sights='iron', barrel=0.56, barrel_r=0.011, barrel_r1=0.0085, stock_m=FA_WALNUT, bent_bolt=False, fore=0.6),
            aim_eye=0.34)
fa_add_bolt('hunting_rifle', dict(stock='sporter', barrel=0.5, stock_m=FA_WALNUT, internal_mag=True, scope_len=0.32, scope_m=BLUED, knob_m=BLUED))
fa_add_bolt('scoped_classic', dict(stock='military', barrel=0.5, barrel_r=0.011, stock_m=FA_BEECH, bent_bolt=True, fore=0.46, scope_len=0.26, scope_obj=0.019,
                                   scope_m=BLUED, scope_y=0.05))
fa_add_bolt('precision_rifle', dict(stock='chassis', barrel=0.56, barrel_r=0.013, barrel_r1=0.012, fluted=True, muzzle='brake', bipod=True, bipod_y=0.43,
                                    chassis_m=FA_TAN, scope_len=0.4, scope_obj=0.027, hg_len=0.3))
fa_add_bolt('suppressed_sniper', dict(stock='chassis', barrel=0.4, barrel_r=0.013, barrel_r1=0.012, muzzle='supp', supp=0.22, bipod=True, bipod_y=0.43,
                                      chassis_m=FA_OD, scope_len=0.38, scope_obj=0.025, hg_len=0.3), flash=0.03)
fa_add_bolt('anti_materiel', dict(stock='heavy', barrel=0.66, barrel_r=0.017, barrel_r1=0.015, rec_r=0.021, muzzle='brake', bipod=True, bipod_y=0.5,
                                  chassis_m=GUNMETAL, scope_len=0.42, scope_obj=0.03, view=((0.08, 0.4, -0.175), (5, -9, 10))), flash=0.12)


# ---- launchers (on the rocket launcher's two grips, so its hands and reload fit)


def fa_side_sight(root, x, y, z, m=None):
    """A sight box on the launcher's left: an aperture at its back, a post at its front. Returns (rear, sight)."""
    m = m or POLY()
    box(root, (0.022, 0.09, 0.03), (x, y, z - 0.03), m=m, bev=0.004, name='sight_box')
    box(root, (0.018, 0.012, 0.012), (x, y - 0.034, z - 0.012), m=m, bev=0.002, name='aperture_post')
    torus(root, 0.008, 0.0024, (x, y - 0.034, z), (90, 0, 0), m=m, seg=24, seg2=8, name='aperture')
    box(root, (0.016, 0.012, 0.008), (x, y + 0.034, z - 0.014), m=m, bev=0.002, name='front_base')
    box(root, (0.0035, 0.006, 0.016), (x, y + 0.034, z - 0.006), m=m, bev=0.0005, name='front_post')
    for k in (-1, 1):
        box(root, (0.003, 0.012, 0.02), (x + k * 0.008, y + 0.034, z - 0.004), m=m, bev=0.0006, name=f'front_ear{k}')
    return (x, y - 0.034, z), (x, y + 0.034, z + 0.002)


def fa_rocket_round(parent, r, length, body_m, nose_m, name='new_rocket', loc=(0, 0, 0)):
    """A rocket (or a launcher's round) along +Y, its nose at local y 0.12."""
    rk = empty(name, parent, loc)
    cyl(rk, r * 0.9, length, (0, 0.03 - length / 2, 0), m=body_m, seg=20, bev=0.002, name=f'{name}_body')
    cyl(rk, r, 0.03, (0, 0.035, 0), m=nose_m, seg=20, bev=0.002, name=f'{name}_neck')
    cyl(rk, r, 0.07, (0, 0.085, 0), m=nose_m, r2=0.002, seg=20, name=f'{name}_cone')
    cyl(rk, r * 0.94, 0.012, (0, -0.05, 0), m=STRAP(), seg=20, name=f'{name}_band')
    for k in range(4):
        box(rk, (0.004, 0.04, r * 1.8), (0, 0.04 - length, 0), (0, k * 45, 0), mat('rocket_fin', (0.1, 0.1, 0.09), 0.4, 0.5), bev=0.001, name=f'{name}_fin{k}')
    return rk


def fa_launcher(root, s):
    """A shoulder-fired launcher: a single tube ('tube', 'recoilless', 'guided', 'disposable') or a
    four-tube pack ('multi'), on the rocket launcher's grip and front grip."""
    kind = s.get('kind', 'tube')
    tm = s.get('tube_m', OLIVE)()
    tz, r = 0.06, s.get('tube_r', 0.052)
    y0, y1 = s.get('ends', (-0.24, 0.6))
    parts = {}
    mouths = [(0, tz)]
    if kind == 'multi':
        mouths = [(-0.032, tz + 0.032), (0.032, tz + 0.032), (-0.032, tz - 0.026), (0.032, tz - 0.026)]
        box(root, (0.13, y1 - y0, 0.118), (0, (y0 + y1) / 2, tz + 0.003), m=tm, bev=0.008, name='pod')
        for k, (x, z) in enumerate(mouths):
            cyl(root, 0.028, 0.012, (x, y1 + 0.004, z), m=GUNMETAL(), seg=22, name=f'tube_ring{k}')
            cyl(root, 0.024, 0.006, (x, y1 + 0.008, z), m=FA_BORE(), seg=22, name=f'tube_mouth{k}')
            cyl(root, 0.024, 0.006, (x, y0 - 0.002, z), m=FA_BORE(), seg=22, name=f'tube_back{k}')
        for y in (y0 + 0.08, y1 - 0.08):
            box(root, (0.134, 0.03, 0.122), (0, y, tz + 0.003), m=STRAP(), bev=0.004, name=f'pod_band{y}')
        box(root, (0.05, 0.16, 0.03), (0, -0.04, tz - 0.07), m=GUNMETAL(), bev=0.004, name='pod_mount')
        mz = [(x, y1 + 0.03, z) for x, z in mouths]
        parts.update({'muzzle': mz[0], 'muzzles': mz})
        rnd_r, rnd_at = 0.022, (mouths[2][0], y1 - 0.03, mouths[2][1])
    else:
        cyl(root, r, y1 - y0, (0, (y0 + y1) / 2, tz), m=tm, seg=28, bev=0.003, name='tube')
        cyl(root, r * 0.86, 0.01, (0, y1 + 0.032, tz), m=FA_BORE(), seg=28, name='tube_mouth')
        if kind == 'recoilless':
            cyl(root, r + 0.006, 0.05, (0, y1 + 0.006, tz), m=GUNMETAL(), seg=28, bev=0.003, name='muzzle_ring')
            cyl(root, r + 0.008, 0.06, (0, y0 + 0.02, tz), m=GUNMETAL(), seg=28, bev=0.003, name='breech_ring')
            cyl(root, r, 0.12, (0, y0 - 0.07, tz), m=GUNMETAL(), r2=r + 0.03, seg=28, bev=0.003, name='venturi')
            cyl(root, r + 0.026, 0.008, (0, y0 - 0.13, tz), m=FA_BORE(), seg=28, name='venturi_mouth')
            box(root, (0.03, 0.12, 0.03), (0, -0.12, tz - r - 0.01), m=RUBBER(), bev=0.008, name='shoulder_pad')
            for y in (0.1, 0.38):
                cyl(root, r + 0.004, 0.02, (0, y, tz), m=GUNMETAL(), seg=28, name=f'band{y}')
        elif kind == 'disposable':
            inner = empty('inner', root)
            cyl(inner, r - 0.004, 0.2, (0, y1 + 0.09, tz), m=s.get('inner_m', OLIVE)(), seg=24, bev=0.002, name='inner_tube')
            cyl(inner, r + 0.002, 0.02, (0, y1 + 0.185, tz), m=RUBBER(), seg=24, bev=0.003, name='end_cap_front')
            cyl(inner, r * 0.8, 0.006, (0, y1 + 0.196, tz), m=FA_BORE(), seg=24, name='inner_mouth')
            cyl(root, r + 0.003, 0.02, (0, y0 + 0.005, tz), m=RUBBER(), seg=24, bev=0.003, name='end_cap_back')
            box(root, (0.014, 0.4, 0.006), (0, (y0 + y1) / 2, tz + r), m=YELLOW(), bev=0.001, name='band_stripe')
            parts['inner'] = inner
            y1 += 0.19
        else:
            cyl(root, r + 0.008, 0.06, (0, y1, tz), m=tm, r2=r + 0.014, seg=28, bev=0.002, name='front_flare')
            cyl(root, r + 0.006, 0.05, (0, y0, tz), m=tm, r2=r + 0.018, seg=28, bev=0.002, name='rear_flare')
            for y in (0.4, 0.0):
                cyl(root, r + 0.004, 0.03, (0, y, tz), m=STRAP(), seg=28, name=f'band{y}')
        parts['muzzle'] = (0, y1 + 0.06, tz)
        rnd_r, rnd_at = r * 0.64, (0, y1 - 0.03, tz)
    if kind == 'guided':
        # A command unit on the left: a box with two lenses at the front and an eyepiece at the back.
        cu = s.get('unit_m', FA_GREY)()
        box(root, (0.07, 0.16, 0.1), (-0.11, 0.12, tz + 0.01), m=cu, bev=0.01, name='command_unit')
        for k, z in enumerate((tz + 0.03, tz - 0.012)):
            cyl(root, 0.017, 0.012, (-0.11, 0.205, z), m=GUNMETAL(), seg=20, name=f'unit_lens_ring{k}')
            cyl(root, 0.013, 0.004, (-0.11, 0.212, z), m=LENS(), seg=20, name=f'unit_lens{k}')
        cyl(root, 0.018, 0.04, (-0.11, 0.02, tz + 0.03), m=RUBBER(), seg=20, bev=0.003, name='eyecup')
        for k in (-1, 1):
            box(root, (0.012, 0.05, 0.02), (-0.11 + k * 0.03, 0.12, tz - 0.05), m=POLY(), bev=0.004, name=f'unit_handle{k}')
        box(root, (0.04, 0.05, 0.03), (-0.06, 0.12, tz), m=cu, bev=0.004, name='unit_mount')
    # The rocket in the mouth (hidden while a fresh one goes in), and the fresh one.
    wh = empty('warhead_in', root)
    if kind not in ('multi', 'disposable'):
        cyl(wh, min(0.033, r * 0.64), 0.07, (0, y1, tz), m=s.get('nose_m', RED)(), r2=0.002, seg=20, name='warhead')
    parts['warhead_in'] = wh
    parts['new_rocket'] = fa_rocket_round(root, rnd_r, s.get('round_len', 0.26), mat('rocket_body', (0.12, 0.13, 0.1), 0.3, 0.5), s.get('nose_m', RED)(),
                                          loc=rnd_at)
    # The grips (the rocket launcher's), a trigger guard and the sights.
    gm = s.get('grip_m', POLY)()
    prism(root, [(-0.03, 0.02), (0.02, 0.02), (0.0, -0.09), (-0.045, -0.09)], 0.03, m=gm, bev=0.005, name='grip')
    prism(root, [(0.2, 0.02), (0.24, 0.02), (0.23, -0.07), (0.2, -0.07)], 0.028, m=gm, bev=0.005, name='front_grip')
    if kind != 'multi':
        for y, h in ((0.0, 0.03), (0.22, 0.03)):
            box(root, (0.024, 0.05, tz - r + 0.006 - 0.012), (0, y, (tz - r + 0.006 + 0.012) / 2 + 0.003), m=GUNMETAL(), bev=0.003, name=f'grip_mount{y}')
    fa_guard(root, [(0.012, -0.028), (0.06, -0.028), (0.064, -0.014), (0.062, 0.012)], (0.035, 0.01, -0.016), m=gm)
    sx = -(r + 0.016) if kind != 'multi' else -0.081
    if kind == 'guided':
        sx = -0.155
    if kind == 'disposable':
        # Flip-up sights on top of the tube.
        sight = empty('flip_sight', root, (0, 0.02, tz + r))
        box(sight, (0.02, 0.008, 0.03), (0, 0, 0.015), m=POLY(), bev=0.002, name='flip_rear')
        torus(sight, 0.005, 0.0018, (0, 0, 0.026), (90, 0, 0), m=POLY(), seg=20, seg2=6, name='flip_ring')
        box(root, (0.018, 0.01, 0.024), (0, 0.3, tz + r + 0.012), m=POLY(), bev=0.002, name='front_frame')
        box(root, (0.003, 0.004, 0.012), (0, 0.3, tz + r + 0.02), m=POLY(), bev=0.0004, name='front_post')
        parts.update({'flip_sight': sight, 'rear': (0, 0.02, tz + r + 0.026), 'sight': (0, 0.3, tz + r + 0.026)})
    else:
        rear, sight = fa_side_sight(root, sx, 0.2, tz + 0.05)
        box(root, (abs(sx) - r + 0.004, 0.04, 0.012), (sx / 2 - r / 2 + 0.004 if kind != 'multi' else -0.07, 0.2, tz + 0.01), m=POLY(), bev=0.002, name='sight_arm')
        parts.update({'rear': rear, 'sight': sight})
    return parts


def fa_launcher_reloads(wid, s):
    kind = s.get('kind', 'tube')
    right = lambda: hold(wid, 'R', elbow=(0.24, -0.08, -0.45))
    cap = s.get('ends', (-0.24, 0.6))[1] + 0.175  # the inner tube's front cap
    if kind == 'disposable':
        return [
            # A fresh launcher, still shut: the left hand on its front cap.
            dict(off=(0.04, 0.02, -0.06), rot=(8, 0, 20), set=[('move', 'inner', (0, -0.19, 0), (0, 0, 0)), ('turn', 'flip_sight', (-90, 0, 0))],
                 holds=[right(), dict(side='L', parent='inner', own_space=True, hug=0, at=(0, cap, 0.06), up=(-1, 0, 0), back=(0, 0, 1), elbow=(-0.2, 0.25, -0.35),
                                      view_elbow=True, thumb='fist', cup=0.25)]),
            # Pulled open.
            dict(off=(0.04, 0.02, -0.06), rot=(8, 0, 20), set=[('move', 'inner', (0, -0.06, 0), (0, 0, 0)), ('turn', 'flip_sight', (-90, 0, 0))],
                 holds=[right(), dict(side='L', parent='inner', own_space=True, hug=0, at=(0, cap, 0.06), up=(-1, 0, 0), back=(0, 0, 1), elbow=(-0.2, 0.3, -0.3),
                                      view_elbow=True, thumb='fist', cup=0.25)]),
            # The sight flipped up, back on the shoulder.
            dict(off=(0, -0.02, -0.03), rot=(6, 0, 8), set=[('turn', 'flip_sight', (-40, 0, 0))],
                 holds=[right(), dict(side='L', parent='flip_sight', own_space=True, hug=0, at=(-0.012, 0.0, 0.02), up=(0, 0, 1), back=(-1, -0.3, 0), elbow=(-0.2, -0.05, -0.4),
                                      view_elbow=True, thumb='fist', cup=0.3)]),
        ]
    out = [dict(fr, holds=[right()] + fr['holds'][1:]) for fr in RELOADS['rocket'][:2]]
    if kind == 'multi':
        # The pack's rounds go in one by one: the fresh round lined up with the lower-left tube.
        out = [dict(fr, rot=(25, 0, 40)) for fr in out]
    out.append(dict(RELOADS['rocket'][2], holds=[right(), hold(wid, 'L', elbow=(-0.14, 0.0, -0.4))]))
    return out


def fa_add_launcher(wid, s, flash=0.11):
    s = dict(s)
    frames = {'idle': ((0, 0, 0), (0, 0, 0), False, None), 'fire1': ((0, -0.05, 0.02), (4, 0, 0), True, None), 'fire2': ((0, -0.025, 0.01), (2, 0, 0), False, None)}
    if s.get('kind') == 'multi':
        frames = {'idle': ((0, 0, 0), (0, 0, 0), False, None), 'fire1': ((0, -0.04, 0.016), (3, 0, 0), 0, None),
                  'fire2': ((0, -0.04, 0.016), (3, 0, 0), 1, None)}
    aim = dict(eye=0.13 if s.get('kind') != 'disposable' else 0.2, elbows=AIM['rocket']['elbows'], kick=((0, -0.025, 0.006), (2.5, 0, 0)))
    fa_add(wid, 'heavy', lambda root: fa_launcher(root, s), s.get('view', VIEW['rocket']), VIEW_SCALE['rocket'], [dict(h) for h in HOLDS['rocket']], frames,
           lambda w: fa_launcher_reloads(w, s), flash, aim=aim, pickup=((0, 0, 0.06), (0, 90, 30), 14))


fa_add_launcher('recoilless', dict(kind='recoilless', tube_r=0.045, ends=(-0.3, 0.62), tube_m=FA_GREY, nose_m=FA_OD, round_len=0.3), flash=0.13)
fa_add_launcher('disposable_launcher', dict(kind='disposable', tube_r=0.038, ends=(-0.26, 0.4), tube_m=FA_OD, inner_m=FA_TAN, nose_m=FA_OD, round_len=0.2),
                flash=0.1)
fa_add_launcher('multi_rocket', dict(kind='multi', ends=(-0.2, 0.5), tube_m=FA_OD, nose_m=RED, round_len=0.2,
                                     view=((0.11, 0.32, -0.19), (4, -8, 5))), flash=0.09)
fa_add_launcher('guided_launcher', dict(kind='guided', tube_r=0.06, ends=(-0.3, 0.6), tube_m=STOCK_GREEN, nose_m=FA_GREY, round_len=0.3,
                                        view=((0.1, 0.3, -0.18), (4, -8, 5))), flash=0.12)


# ---- grenade launchers (on the grenade launcher's grip and front grip, so its hands fit)

GL_GUARD = ([(0.004, -0.052), (0.039, -0.052), (0.045, -0.042), (0.046, -0.034)], (0.021, -0.035, -0.051))


def fa_gl_round(parent, name, loc, length=0.1, spent=False):
    """A fat grenade round along +Y, its base at loc."""
    e = empty(name, parent, loc)
    alu = mat('grenade_case', (0.5, 0.5, 0.48), 0.9, 0.35)
    cyl(e, 0.024, 0.045, (0, 0.0225, 0), m=alu, seg=20, name=f'{name}_case')
    cyl(e, 0.0255, 0.006, (0, 0.003, 0), m=alu, seg=20, name=f'{name}_rim')
    if not spent:
        cyl(e, 0.024, 0.02, (0, 0.055, 0), m=mat('grenade_head', (0.12, 0.14, 0.07), 0.3, 0.45), seg=20, name=f'{name}_head')
        cyl(e, 0.0245, 0.01, (0, 0.068, 0), m=YELLOW(), seg=20, name=f'{name}_band')
        cyl(e, 0.024, 0.024, (0, 0.085, 0), m=mat('grenade_head', (0.12, 0.14, 0.07), 0.3, 0.45), r2=0.01, seg=20, name=f'{name}_nose')
    else:
        cyl(e, 0.019, 0.003, (0, 0.046, 0), m=FA_BORE(), seg=20, name=f'{name}_mouth')
    return e


def fa_gl(root, s):
    """A grenade launcher: 'break' (a single shot, its barrel tipping down to load) or 'auto' (a
    self-loader fed from a box magazine)."""
    kind = s.get('kind', 'break')
    rm, bm_ = s.get('receiver_m', GUNMETAL)(), s.get('barrel_m', BLUED)()
    gm = s.get('grip_m', POLY)()
    parts = {}
    prism(root, [(-0.03, -0.034), (0.008, -0.034), (-0.006, -0.12), (-0.042, -0.125)], 0.03, m=gm, bev=0.005, name='grip')
    fa_guard(root, *GL_GUARD, m=gm)
    if kind == 'break':
        box(root, (0.052, 0.13, 0.07), (0, 0.005, 0.0), m=rm, bev=0.006, name='receiver')
        box(root, (0.05, 0.04, 0.016), (0, 0.06, -0.022), m=rm, bev=0.004, name='hinge_block')
        cyl(root, 0.006, 0.054, (0, 0.07, -0.02), m=STEEL(), seg=12, name='hinge_pin', axis='X')
        barrels = empty('barrels', root)
        bz = 0.012
        cyl(barrels, 0.03, 0.33, (0, 0.235, bz), m=bm_, seg=26, bev=0.003, name='barrel')
        cyl(barrels, 0.0225, 0.004, (0, 0.4015, bz), m=FA_BORE(), seg=22, name='bore_mouth')
        cyl(barrels, 0.0225, 0.003, (0, 0.0695, bz), m=FA_BORE(), seg=22, name='chamber')
        box(barrels, (0.022, 0.07, 0.016), (0, 0.31, -0.022), m=rm, bev=0.003, name='grip_mount')
        prism(barrels, [(0.29, -0.02), (0.33, -0.02), (0.325, -0.11), (0.295, -0.11)], 0.028, m=gm, bev=0.005, name='front_grip')
        for y in (0.15, 0.38):
            cyl(barrels, 0.0315, 0.012, (0, y, bz), m=GUNMETAL(), seg=26, bev=0.002, name=f'barrel_ring{y}')
        # Sights on the barrel: a leaf at the back, a post at the front.
        box(barrels, (0.026, 0.016, 0.008), (0, 0.1, bz + 0.033), m=BLUED(), bev=0.001, name='leaf_base')
        torus(barrels, 0.0075, 0.0022, (0, 0.1, bz + 0.05), (90, 0, 0), m=BLUED(), seg=20, seg2=6, name='leaf_ring')
        for k in (-1, 1):
            box(barrels, (0.003, 0.004, 0.02), (k * 0.0098, 0.1, bz + 0.045), m=BLUED(), bev=0.0005, name=f'leaf_side{k}')
            box(barrels, (0.003, 0.012, 0.02), (k * 0.008, 0.38, bz + 0.042), m=BLUED(), bev=0.0006, name=f'front_ear{k}')
        box(barrels, (0.003, 0.005, 0.02), (0, 0.38, bz + 0.04), m=BLUED(), bev=0.0005, name='front_post')
        parts['shells'] = fa_gl_round(barrels, 'shells', (0, 0.045, bz), spent=True)
        parts['new_shells'] = fa_gl_round(barrels, 'new_shells', (0, -0.04, bz))
        parts.update({'barrels': barrels, 'hinge': (0, 0.07, -0.02), 'muzzle': (0, 0.41, bz), 'rear': (0, 0.1, bz + 0.05), 'sight': (0, 0.38, bz + 0.05)})
        fa_stock(root, 'tube', -0.06, 0.03, gm)
    else:
        box(root, (0.056, 0.3, 0.08), (0, 0.07, 0.015), m=rm, bev=0.006, name='receiver')
        cyl(root, 0.026, 0.2, (0, 0.32, 0.025), m=bm_, seg=24, bev=0.002, name='barrel')
        cyl(root, 0.034, 0.14, (0, 0.29, 0.025), m=POLY(), seg=24, bev=0.004, name='heat_shield')
        for i in range(4):
            box(root, (0.07, 0.016, 0.01), (0, 0.24 + i * 0.03, 0.035), m=FA_BORE(), bev=0.002, name=f'shield_slot{i}')
        cyl(root, 0.03, 0.03, (0, 0.415, 0.025), m=GUNMETAL(), seg=24, bev=0.003, name='muzzle_ring')
        cyl(root, 0.021, 0.004, (0, 0.431, 0.025), m=FA_BORE(), seg=22, name='bore_mouth')
        box(root, (0.022, 0.07, 0.03), (0, 0.31, -0.008), m=rm, bev=0.003, name='grip_mount')
        prism(root, [(0.29, -0.018), (0.33, -0.018), (0.325, -0.108), (0.295, -0.108)], 0.028, m=gm, bev=0.005, name='front_grip')
        mag = empty('mag', root)
        box(mag, (0.056, 0.1, 0.15), (0, 0.13, -0.095), m=s.get('mag_m', FA_OD)(), bev=0.006, name='magazine')
        box(mag, (0.06, 0.104, 0.014), (0, 0.13, -0.17), m=POLY(), bev=0.004, name='mag_base')
        for i in range(3):
            box(mag, (0.0572, 0.06, 0.004), (0, 0.13, -0.04 - i * 0.04), m=BLUED(), bev=0, name=f'mag_rib{i}')
        parts['mag'] = mag
        box(root, (0.002, 0.08, 0.01), (-0.0285, 0.08, 0.035), m=FA_BORE(), bev=0, name='charger_slot')
        ch = empty('charger', root, (-0.028, 0.11, 0.035))
        cyl(ch, 0.006, 0.03, (-0.015, 0, 0), m=BLUED(), seg=14, bev=0.0015, name='charger_rod', axis='X')
        cyl(ch, 0.009, 0.012, (-0.032, 0, 0), m=POLY(), seg=16, bev=0.002, name='charger_knob', axis='X')
        parts['charger'] = ch
        rear, sight = fa_sights(root, 'holo', -0.07, 0.2, 0.2, 0.055)
        fa_stock(root, 'fixed', -0.08, 0.04, gm)
        parts.update({'muzzle': (0, 0.435, 0.025), 'rear': rear, 'sight': sight})
    return parts


def fa_gl_reloads(wid, s):
    right = lambda: hold(wid, 'R', elbow=(0.22, -0.02, -0.3))
    if s.get('kind', 'break') == 'break':
        opened = ('pivot', 'barrels', 'hinge', (-35, 0, 0))
        on = lambda part, y: dict(side='L', parent=part, own_space=True, hug=0, at=(0, y, 0), up=(0, 1, 0), back=(-0.6, 0, 1), elbow=(-0.3, 0.1, -0.35),
                                  view_elbow=True, thumb='fist', cup=0.3)
        return [
            dict(off=(-0.03, 0.04, 0.08), rot=(26, 18, 10), set=[opened, ('show', 'shells'), ('move', 'shells', (0, -0.05, 0), (0, 0, 0))],
                 holds=[right(), on('shells', 0.025)]),
            dict(off=(-0.03, 0.04, 0.08), rot=(26, 18, 10), set=[opened, ('show', 'new_shells'), ('move', 'new_shells', (0, 0.04, 0), (0, 0, 0))],
                 holds=[right(), on('new_shells', 0.03)]),
            dict(off=(-0.015, 0.02, 0.03), rot=(12, 6, 6), set=None, holds=[right(), hold(wid, 'L', elbow=(-0.14, 0.12, -0.36))]),
        ]
    grab = lambda dz: dict(side='L', parent='mag', hug=0, at=(0, 0.13, -0.17 + dz), up=(0, 1, 0), back=(0, 0, -1), elbow=(-0.18, 0.05, -0.42), view_elbow=True,
                           thumb='fist', cup=0.35)
    return [
        dict(off=(-0.03, 0.05, 0.1), rot=(8, 30, 8), set=[('move', 'mag', (0, 0.0, -0.08), (-5, 0, 0))], holds=[right(), grab(-0.012)]),
        dict(off=(-0.03, 0.05, 0.1), rot=(8, 30, 8), set=[('move', 'mag', (0, 0.0, -0.025), (0, 0, 0))], holds=[right(), grab(-0.012)]),
        dict(off=(-0.02, 0.0, 0.03), rot=(6, 18, 12), set=[('move', 'charger', (0, -0.05, 0), (0, 0, 0))],
             holds=[right(), dict(side='L', parent='charger', hug=0, at=(-0.05, 0.0, 0.0), up=(1, 0, 0), back=(-0.2, -0.4, 1), elbow=(-0.2, -0.05, -0.42),
                                  view_elbow=True, thumb='fist', cup=0.35)]),
    ]


def fa_add_gl(wid, s, flash=0.09):
    s = dict(s)
    left = dict(HOLDS['grenade'][1])
    if s.get('kind', 'break') == 'break':
        left = fa_hold(left, dz=-0.026, parent='barrels')
    else:
        left = fa_hold(left, dz=-0.02)
    aim = dict(eye=0.16, elbows=AIM['grenade']['elbows'], kick=((0, -0.02, 0.006), (3, 0, 0)))
    FA_PUFF.add(wid)
    fa_add(wid, 'heavy', lambda root: fa_gl(root, s), s.get('view', VIEW['grenade']), VIEW_SCALE['grenade'], [dict(HOLDS['grenade'][0]), left],
           {'idle': ((0, 0, 0), (0, 0, 0), False, None), 'fire1': ((0, -0.02, 0.01), (3, 0, 0), True, None),
            'fire2': ((0, -0.035, 0.025), (8, 0, 0), False, None)},
           lambda w: fa_gl_reloads(w, s), flash, aim=aim, pickup=((0, 0, 0.03), (0, 90, 30), 14))


fa_add_gl('single_grenade', dict(kind='break', receiver_m=FA_PARK, barrel_m=FA_PARK, grip_m=POLY))
fa_add_gl('auto_grenade', dict(kind='auto', receiver_m=FA_GREY, barrel_m=BLUED, grip_m=POLY, mag_m=FA_OD), flash=0.1)


# ---- rotary guns (on the minigun's rear grip and side handle, so its hands and belt reload fit)


def fa_rotary(root, s):
    """A rotary machine gun or cannon: n barrels round a spindle, a housing, a drive, a belt on the right."""
    n, rb, rc, Lb = s.get('n', 6), s.get('barrel_r', 0.0105), s.get('cluster_r', 0.03), s.get('barrel_len', 0.55)
    bm_, hm = s.get('barrel_m', BLUED)(), s.get('housing_m', GUNMETAL)()
    barrels = empty('barrels', root, (0, 0.25, 0.0))
    for i in range(n):
        a = i / n * math.tau
        cyl(barrels, rb, Lb, (math.cos(a) * rc, -0.155 + Lb / 2, math.sin(a) * rc), m=bm_, seg=14, name=f'barrel{i}')
        cyl(barrels, rb * 0.6, 0.012, (math.cos(a) * rc, -0.155 + Lb + 0.002, math.sin(a) * rc), m=FA_BORE(), seg=10, name=f'bore{i}')
    clamp_r = rc + rb + 0.006
    for y in s.get('clamps', (-0.08, 0.2, 0.36)):
        cyl(barrels, clamp_r, 0.022, (0, y, 0), m=GUNMETAL(), seg=24, bev=0.003, name=f'clamp{y}')
    if s.get('shroud'):
        cyl(barrels, clamp_r + 0.004, 0.07, (0, -0.155 + Lb - 0.03, 0), m=hm, seg=24, bev=0.003, name='muzzle_shroud')
    cyl(barrels, 0.014, Lb, (0, -0.155 + Lb / 2, 0), m=GUNMETAL(), seg=12, name='spindle')
    cyl(root, clamp_r + 0.012, 0.2, (0, 0.06, 0), m=hm, seg=28, bev=0.006, name='housing')
    box(root, s.get('motor', (0.12, 0.16, 0.1)), (0, -0.09, 0.0), m=s.get('motor_m', OLIVE)(), bev=0.01, name='motor')
    box(root, (s.get('motor', (0.12,))[0] + 0.005, 0.04, 0.03), (0, -0.04, 0.0), m=s.get('stripe_m', YELLOW)(), bev=0.003, name='stripe')
    box(root, (0.02, 0.16, 0.02), (0, 0.02, 0.085), m=POLY(), bev=0.005, name='carry_bar')
    box(root, (0.02, 0.02, 0.06), (0, -0.06, 0.06), m=POLY(), bev=0.004, name='carry_post_back')
    box(root, (0.02, 0.02, 0.06), (0, 0.09, 0.06), m=POLY(), bev=0.004, name='carry_post_front')
    prism(root, [(-0.17, -0.02), (-0.13, -0.02), (-0.15, -0.13), (-0.19, -0.13)], 0.034, m=POLY(), bev=0.005, name='rear_grip')
    box(root, (0.026, 0.05, 0.036), (-0.064, 0.075, -0.004), m=GUNMETAL(), bev=0.005, name='side_mount')
    cyl(root, 0.0145, 0.1, (-0.125, 0.075, -0.004), m=POLY(), seg=18, bev=0.003, name='side_handle', axis='X')
    cyl(root, 0.0175, 0.01, (-0.177, 0.075, -0.004), m=POLY(), seg=18, bev=0.003, name='side_handle_cap', axis='X')
    if s.get('box'):  # an ammunition box on the right, the belt running up out of it
        box(root, (0.08, 0.14, 0.12), (0.12, -0.08, -0.11), m=s.get('box_m', FA_OD)(), bev=0.008, name='ammo_box')
    link = s.get('link', (0.05, 0.035, 0.03))
    belt = empty('belt', root)
    for i in range(5):
        box(belt, link, (0.07 + i * 0.006, -0.06 - i * 0.03, -0.07 - i * 0.045), (25 + i * 6, 0, -10), BRASS(), bev=0.004, name=f'belt{i}')
    nb = empty('new_belt', root, (0.07, -0.06, -0.07))
    for i in range(4):
        box(nb, link, (0.0, -i * 0.036, -i * 0.004), (8, 0, -10), BRASS(), bev=0.004, name=f'new_link{i}')
    return {'muzzle': (0, 0.25 - 0.155 + Lb + 0.015, 0.0), 'barrels': barrels, 'belt': belt, 'new_belt': nb, 'rear': s.get('rear'), 'sight': s.get('sight')}


def fa_add_rotary(wid, s, flash=0.07):
    s = dict(s)
    # Sight pictures as the minigun's: braced, the eye over the carrying bar, the barrel cluster centred.
    n, top = s.get('n', 6), s.get('cluster_r', 0.03) + s.get('barrel_r', 0.0105)
    aim = dict(AIM['minigun'], rear=(0, -0.06, 0.16), sight=(0, 0.25 - 0.155 + s.get('barrel_len', 0.55) - 0.02, top), special=('spin', 360 / n / 2))
    fa_add(wid, 'heavy', lambda root: fa_rotary(root, s), s.get('view', VIEW['minigun']), VIEW_SCALE['minigun'], [dict(h) for h in HOLDS['minigun']],
           {'idle': ((0, 0, 0), (0, 0, 0), False, None), 'fire1': ((0, -0.012, 0.004), (1.5, 0, 0), True, ('spin', 360 / n / 2)),
            'fire2': ((0, -0.006, 0.002), (0.8, 0, 0), 'alt', ('spin', 360 / n))},
           RELOADS['minigun'], flash, aim=aim, pickup=((0, 0, 0.05), (0, 90, 30), 14))


fa_add_rotary('rotary_cannon', dict(n=3, barrel_r=0.017, cluster_r=0.026, barrel_len=0.56, shroud=True, housing_m=FA_GREY, motor_m=FA_GREY, stripe_m=FA_ORANGE,
                                    barrel_m=GUNMETAL, motor=(0.13, 0.17, 0.11), link=(0.06, 0.042, 0.036), box=True, clamps=(-0.08, 0.2)), flash=0.1)


# ---- a heavy machine gun on a mount (spade grips) and a hand-cranked Gatling gun


def fa_hmg(root, s):
    """A heavy machine gun on a pintle mount: two spade grips with a thumb trigger between them, a
    long receiver with a top cover hinged at its front, a perforated barrel jacket, a belt from a box
    on the left, an aperture rear sight and a post on the jacket."""
    rm, bm_ = s.get('receiver_m', FA_PARK)(), s.get('barrel_m', BLUED)()
    for x in (-1, 1):
        cyl(root, 0.0135, 0.09, (x * 0.05, -0.075, 0.0), m=s.get('grip_m', WOOD_DARK)(), seg=16, bev=0.003, name=f'spade_grip{x}', axis='Z')
        for z in (-0.048, 0.048):
            box(root, (0.05, 0.016, 0.012), (x * 0.03, -0.065, z), m=rm, bev=0.003, name=f'spade_arm{x}{z}')
    box(root, (0.1, 0.02, 0.11), (0, -0.04, 0.0), m=rm, bev=0.005, name='back_plate')
    box(root, (0.05, 0.006, 0.022), (0, -0.06, 0.03), (20, 0, 0), BLUED(), bev=0.002, name='thumb_trigger')
    box(root, (0.08, 0.34, 0.1), (0, 0.145, 0.0), m=rm, bev=0.006, name='receiver')
    for i in range(5):
        box(root, (0.0812, 0.008, 0.06), (0, 0.04 + i * 0.05, -0.005), m=BLUED(), bev=0, name=f'receiver_rib{i}')
    cover = empty('cover', root)
    box(cover, (0.082, 0.24, 0.014), (0, 0.18, 0.057), m=rm, bev=0.003, name='top_cover')
    box(cover, (0.03, 0.02, 0.012), (0, 0.07, 0.068), m=BLUED(), bev=0.002, name='cover_latch')
    # Sights: an aperture on a leaf behind the cover, a post on the jacket.
    box(root, (0.03, 0.02, 0.012), (0, 0.025, 0.056), m=BLUED(), bev=0.002, name='rear_base')
    box(root, (0.008, 0.006, 0.03), (0, 0.025, 0.072), m=BLUED(), bev=0.001, name='rear_leaf')
    torus(root, 0.0075, 0.0022, (0, 0.025, 0.09), (90, 0, 0), m=BLUED(), seg=20, seg2=6, name='rear_ring')
    cyl(root, 0.032, 0.29, (0, 0.46, 0.0), m=bm_, seg=26, bev=0.003, name='jacket')
    for i in range(7):
        for x in (-1, 1):
            cyl(root, 0.007, 0.006, (x * 0.0305, 0.34 + i * 0.035, 0.0), m=FA_BORE(), seg=12, name=f'jacket_hole{x}{i}', axis='X')
        cyl(root, 0.007, 0.006, (0, 0.34 + i * 0.035, 0.0305), m=FA_BORE(), seg=12, name=f'jacket_hole_top{i}', axis='Z')
    cyl(root, 0.0165, 0.36, (0, 0.78, 0.0), m=bm_, seg=18, name='barrel')
    cyl(root, 0.022, 0.06, (0, 0.98, 0.0), m=bm_, r2=0.03, seg=20, bev=0.002, name='flash_cone')
    cyl(root, 0.022, 0.004, (0, 1.0105, 0.0), m=FA_BORE(), seg=20, name='bore_mouth')
    box(root, (0.016, 0.02, 0.05), (0, 0.585, 0.055), m=BLUED(), bev=0.002, name='front_base')
    box(root, (0.004, 0.006, 0.012), (0, 0.585, 0.083), m=BLUED(), bev=0.0005, name='front_post')
    # The belt from a box on the left, and a fresh end of belt for the reload.
    box(root, (0.07, 0.15, 0.12), (-0.095, 0.15, -0.1), m=s.get('box_m', FA_OD)(), bev=0.008, name='ammo_box')
    box(root, (0.03, 0.06, 0.02), (-0.05, 0.15, 0.0), m=BLUED(), bev=0.003, name='feed_tray')
    for i in range(4):
        cartridge(root, (-0.07 - i * 0.004, 0.15 - 0.015, -0.03 + i * 0.018 if i < 2 else 0.006 + (i - 2) * 0.003), 0.0095, 0.1, axis='Y', tip=FA_COPPER,
                  name=f'belt_round{i}')
    nb = empty('new_belt', root)
    for i in range(4):
        cartridge(nb, (-0.06 + i * 0.024, 0.15, 0.06), 0.0095, 0.1, axis='Y', tip=FA_COPPER, name=f'new_round{i}')
        box(nb, (0.02, 0.03, 0.022), (-0.06 + i * 0.024, 0.13, 0.06), m=GUNMETAL(), bev=0.002, name=f'new_link{i}')
    ch = empty('charger', root, (-0.042, 0.24, -0.02))
    box(ch, (0.02, 0.012, 0.012), (-0.01, 0, 0), m=BLUED(), bev=0.002, name='charger_stem')
    cyl(ch, 0.007, 0.04, (-0.022, 0, 0), m=BLUED(), seg=12, name='charger_t', axis='Z')
    mount = empty('mount', root)
    box(mount, (0.07, 0.14, 0.03), (0, 0.2, -0.065), m=GUNMETAL(), bev=0.004, name='cradle')
    cyl(mount, 0.022, 0.28, (0, 0.2, -0.22), m=GUNMETAL(), seg=18, name='pintle', axis='Z')
    return {'muzzle': (0, 1.02, 0.0), 'cover': cover, 'cover_pin': (0, 0.3, 0.057), 'new_belt': nb, 'charger': ch, 'mount': mount,
            'rear': (0, 0.025, 0.09), 'sight': (0, 0.585, 0.089)}


def fa_hmg_reloads(wid):
    right = lambda: hold(wid, 'R', elbow=(0.24, -0.05, -0.42))
    opened = ('pivot', 'cover', 'cover_pin', (-65, 0, 0))
    flat_hand = lambda part, at: dict(side='L', parent=part, own_space=True, hug=0, at=at, up=(1, 0, 0), back=(0, -0.3, 1), elbow=(-0.24, 0.05, -0.38),
                                      view_elbow=True, thumb='fist', cup=0.3)
    return [
        # The cover lifted by its back edge.
        dict(off=(0.0, 0.02, -0.02), rot=(6, 0, 8), set=[opened], holds=[right(), flat_hand('cover', (-0.012, 0.075, 0.07))]),
        # A fresh belt laid in the feed tray.
        dict(off=(0.0, 0.02, -0.02), rot=(6, 0, 8), set=[opened, ('show', 'new_belt')], holds=[right(), flat_hand('new_belt', (-0.02, 0.15, 0.072))]),
        # Shut, the charging handle drawn back.
        dict(off=(0.0, 0.0, -0.01), rot=(3, 0, 10), set=[('move', 'charger', (0, -0.06, 0), (0, 0, 0))],
             holds=[right(), dict(side='L', parent='charger', hug=0, at=(-0.022, 0.0, 0.0), up=(0, 0, 1), back=(-1, -0.3, 0), elbow=(-0.24, -0.05, -0.4),
                                  view_elbow=True, thumb='fist', cup=0.35)]),
    ]


fa_add('hmg', 'heavy', lambda root: fa_hmg(root, {}), ((0.0, 0.3, -0.14), (3, 0, 0)), (1.15, 1.0, 1.1),
       [dict(side='R', hug=0, at=(0.05, -0.075, 0.0), up=(0, 0, 1), back=(1, -0.25, 0), elbow=(0.22, -0.4, -0.22), thumb='fist', cup=0.35),
        dict(side='L', hug=0, at=(-0.05, -0.075, 0.0), up=(0, 0, 1), back=(-1, -0.25, 0), elbow=(-0.22, -0.4, -0.22), thumb='fist', cup=0.35)],
       {'idle': ((0, 0, 0), (0, 0, 0), False, None), 'fire1': ((0, -0.012, 0.004), (1, 0, 0), True, None),
        'fire2': ((0, -0.006, 0.002), (0.5, 0, 0), 'alt', None)},
       fa_hmg_reloads, 0.09, aim=dict(eye=0.32, elbows=((0.24, -0.05, -0.38), (-0.24, -0.05, -0.38)), kick=((0, -0.01, 0.003), (1, 0, 0))),
       pickup=((0, 0, 0.06), (0, 90, 30), 14))
FA['hmg']['pickup_drop'] = ('mount',)


def fa_gatling(root):
    """A hand-cranked Gatling gun: eight barrels in brass rings round a spindle, a brass breech
    housing, a gravity magazine standing on top, a crank on the right, a side handle on the left and
    sights offset to the left of the magazine."""
    brass, blue = BRASS(), BLUED()
    barrels = empty('barrels', root, (0, 0.25, 0.0))
    for i in range(8):
        a = i / 8 * math.tau
        cyl(barrels, 0.0085, 0.6, (math.cos(a) * 0.033, 0.145, math.sin(a) * 0.033), m=blue, seg=12, name=f'barrel{i}')
        cyl(barrels, 0.005, 0.012, (math.cos(a) * 0.033, 0.4455, math.sin(a) * 0.033), m=FA_BORE(), seg=10, name=f'bore{i}')
    for y in (-0.08, 0.17, 0.4):
        cyl(barrels, 0.048, 0.018, (0, y, 0), m=brass, seg=28, bev=0.002, name=f'ring{y}')
    cyl(barrels, 0.012, 0.6, (0, 0.145, 0), m=GUNMETAL(), seg=12, name='spindle')
    cyl(root, 0.062, 0.24, (0, 0.03, 0.0), m=brass, seg=30, bev=0.006, name='housing')
    box(root, (0.11, 0.13, 0.12), (0, -0.15, 0.0), m=blue, bev=0.008, name='breech_case')
    ball(root, 0.022, (0, -0.225, 0.0), m=brass, name='cascabel')
    box(root, (0.115, 0.02, 0.125), (0, -0.09, 0.0), m=brass, bev=0.004, name='case_band')
    # The gravity magazine standing in its hopper on top.
    box(root, (0.05, 0.08, 0.02), (0, -0.01, 0.07), m=brass, bev=0.004, name='hopper')
    mag = empty('mag', root)
    box(mag, (0.03, 0.07, 0.17), (0, -0.01, 0.165), m=s_mag(), bev=0.004, name='magazine')
    cartridge(mag, (0, -0.01, 0.258), 0.0095, 0.07, axis='Y', tip=FA_COPPER, name='mag_round')
    # The crank on the right.
    crank = empty('crank', root, (0.06, -0.15, 0.0))
    box(crank, (0.012, 0.016, 0.08), (0.008, 0, -0.035), m=blue, bev=0.003, name='crank_arm')
    cyl(crank, 0.011, 0.05, (0.035, 0, -0.072), m=WOOD_DARK(), seg=14, bev=0.002, name='crank_handle', axis='X')
    cyl(crank, 0.014, 0.012, (0.002, 0, 0), m=brass, seg=16, name='crank_hub', axis='X')
    # The side handle on the left (where the minigun has its own).
    box(root, (0.026, 0.05, 0.036), (-0.069, 0.075, -0.004), m=GUNMETAL(), bev=0.005, name='side_mount')
    cyl(root, 0.0145, 0.1, (-0.125, 0.075, -0.004), m=WOOD_DARK(), seg=18, bev=0.003, name='side_handle', axis='X')
    cyl(root, 0.0175, 0.01, (-0.177, 0.075, -0.004), m=brass, seg=18, bev=0.003, name='side_handle_cap', axis='X')
    # Sights on the left of the magazine: a notch on the breech case, a blade on an arm off the front ring.
    sx = -0.045
    box(root, (0.014, 0.012, 0.03), (sx, -0.17, 0.075), m=blue, bev=0.002, name='rear_post')
    notch_sight(root, -0.17, 0.088, 0.1, gap=0.005, ear=0.006, length=0.01, m=blue)
    for ob in root.children:
        if ob.name.startswith('rear_sight'):
            ob.location.x += sx
    box(root, (0.012, 0.014, 0.058), (sx, 0.13, 0.071), m=blue, bev=0.002, name='front_blade')
    mount = empty('mount', root)
    box(mount, (0.09, 0.1, 0.03), (0, 0.03, -0.075), m=GUNMETAL(), bev=0.004, name='yoke')
    cyl(mount, 0.022, 0.25, (0, 0.03, -0.21), m=GUNMETAL(), seg=18, name='pintle', axis='Z')
    return {'muzzle': (0, 0.71, 0.0), 'barrels': barrels, 'mag': mag, 'crank': crank, 'mount': mount, 'rear': (sx, -0.17, 0.1), 'sight': (sx, 0.13, 0.1)}


def s_mag():
    return mat('fa_bronze', (0.42, 0.3, 0.12), 1.0, 0.35)


def fa_gatling_reloads(wid):
    left = lambda: hold(wid, 'L', elbow=(-0.3, 0.0, -0.38))
    crank = hold(wid, 'R', elbow=(0.26, -0.05, -0.42))
    top = dict(side='L', parent='mag', hug=0, at=(0, -0.01, 0.235), up=(0, 1, 0), back=(-0.3, 0, 1), elbow=(-0.4, 0.15, -0.25), view_elbow=True,
               thumb='fist', cup=0.35)
    return [
        dict(off=(0.0, 0.03, -0.02), rot=(8, 0, 10), set=[('move', 'mag', (0, 0, 0.05), (0, 0, 0))], holds=[crank, top]),
        dict(off=(0.0, 0.03, -0.02), rot=(8, 0, 10), set=[('move', 'mag', (0, 0, 0.025), (0, 0, 0))], holds=[crank, top]),
        dict(off=(0.0, 0.0, -0.01), rot=(3, 0, 6), set=[('turn', 'crank', (60, 0, 0))], holds=[crank, left()]),
    ]


fa_add('gatling', 'heavy', fa_gatling, ((0.07, 0.5, -0.2), (5, -8, 8)), (1.15, 1.0, 1.1),
       [dict(side='R', parent='crank', own_space=True, hug=10, at=(0.032, 0.0, -0.072), up=(-1, 0, 0), back=(0, 0.45, 1), elbow=(0.26, -0.2, -0.3),
             thumb='fist', cup=0.35),  # the minigun's left hand on its side handle, mirrored
        dict(HOLDS['minigun'][1])],
       {'idle': ((0, 0, 0), (0, 0, 0), False, None), 'fire1': ((0, -0.01, 0.004), (1, 0, 0), True, [('spin', 15), ('turn', 'crank', (40, 0, 0))]),
        'fire2': ((0, -0.005, 0.002), (0.5, 0, 0), 'alt', [('spin', 30), ('turn', 'crank', (80, 0, 0))])},
       fa_gatling_reloads, 0.075, aim=dict(eye=0.3, elbows=((0.26, -0.05, -0.42), (-0.3, 0.0, -0.38)), kick=((0, -0.008, 0.002), (0.8, 0, 0)),
                                           special=[('spin', 15), ('turn', 'crank', (40, 0, 0))]),
       pickup=((0, 0, 0.05), (0, 90, 30), 14))
FA['gatling']['pickup_drop'] = ('mount',)


# ---- ammunition pickups for the new kinds of gun (each refills one of the game's ammunition types)

FA_COPPER = lambda: mat('copper', (0.55, 0.25, 0.1), 1.0, 0.35)
FA_LEAD = lambda: mat('fa_lead', (0.32, 0.32, 0.34), 0.6, 0.5)


def build_ammo_revolver(root):
    """Two loaded speedloaders and a small open box of revolver rounds."""
    card = mat('fa_box_blue', (0.08, 0.14, 0.35), 0.0, 0.6)
    box(root, (0.12, 0.08, 0.05), (0.05, 0.02, 0.025), m=card, bev=0.003, name='box')
    box(root, (0.12, 0.008, 0.07), (0.05, 0.064, 0.075), (-20, 0, 0), card, bev=0.002, name='lid')
    for i in range(3):
        for j in range(2):
            cartridge(root, (0.015 + i * 0.03, 0.0 + j * 0.03, 0.06), 0.0085, 0.04, axis='Z', tip=FA_LEAD, name=f'box_round{i}{j}')
    for k, (x, y) in enumerate(((-0.07, -0.02), (-0.03, -0.075))):
        sl = empty(f'loader{k}', root, (x, y, 0.0))
        cyl(sl, 0.032, 0.022, (0, 0, 0.011), m=POLY(), seg=24, bev=0.003, axis='Z', name=f'loader_body{k}')
        cyl(sl, 0.011, 0.024, (0, 0, -0.0), m=POLY(), seg=14, bev=0.002, axis='Z', name=f'loader_knob{k}')
        for i in range(6):
            a = i / 6 * math.tau
            cartridge(sl, (math.cos(a) * 0.022, math.sin(a) * 0.022, 0.042), 0.0085, 0.04, axis='Z', tip=FA_LEAD, name=f'loader_round{k}{i}')


def build_ammo_smg(root):
    """Three straight submachine gun magazines held together with tape, and a small box of rounds."""
    card = mat('fa_box_tan', (0.45, 0.33, 0.16), 0.0, 0.7)
    for k in range(3):
        x = -0.06 + k * 0.03
        box(root, (0.026, 0.05, 0.2), (x, 0.0, 0.1), (0, 0, 0), BLUED(), bev=0.003, name=f'mag{k}')
        box(root, (0.03, 0.056, 0.012), (x, 0.0, 0.006), m=POLY(), bev=0.003, name=f'mag_base{k}')
        cartridge(root, (x, 0.004, 0.205), 0.0062, 0.026, axis='Y', tip=FA_COPPER, name=f'mag_top{k}')
    box(root, (0.096, 0.058, 0.03), (-0.03, 0.0, 0.13), m=mat('fa_tape', (0.08, 0.08, 0.07), 0.0, 0.5), bev=0.003, name='tape')
    box(root, (0.1, 0.07, 0.045), (0.07, -0.03, 0.0225), m=card, bev=0.003, name='box')
    box(root, (0.07, 0.004, 0.02), (0.07, -0.066, 0.025), m=WHITE_CASE(), bev=0.001, name='label')


def build_ammo_sniper(root):
    """A long dark box of rifle rounds, lid off, and a five-round clip lying on top."""
    dark = mat('fa_box_dark', (0.06, 0.07, 0.05), 0.1, 0.6)
    box(root, (0.22, 0.09, 0.045), (0, 0, 0.0225), m=dark, bev=0.004, name='box')
    box(root, (0.18, 0.004, 0.018), (0, -0.046, 0.024), m=FA_ORANGE(), bev=0.001, name='band')
    for i in range(6):
        cartridge(root, (-0.08 + i * 0.03, 0.0, 0.05), 0.0085, 0.1, axis='Y', tip=FA_COPPER, name=f'box_round{i}')
    clip = empty('clip', root, (0.0, -0.01, 0.07), (0, 0, 12))
    box(clip, (0.064, 0.012, 0.004), (0, -0.04, 0.0), m=STEEL(), bev=0.001, name='clip_back')
    for i in range(5):
        cartridge(clip, (-0.024 + i * 0.012, 0.0, 0.006), 0.0058, 0.09, axis='Y', tip=FA_COPPER, name=f'clip_round{i}')


def build_ammo_hmg(root):
    """An olive ammunition can, its lid open, a belt of big linked rounds running out over the edge."""
    can = mat('ammo_can', (0.12, 0.15, 0.06), 0.35, 0.55)
    box(root, (0.3, 0.14, 0.18), (0, 0, 0.09), m=can, bev=0.01, name='can')
    box(root, (0.3, 0.012, 0.14), (0, 0.075, 0.24), (-30, 0, 0), m=mat('ammo_lid', (0.1, 0.12, 0.05), 0.4, 0.5), bev=0.006, name='lid')
    box(root, (0.2, 0.004, 0.03), (0, -0.071, 0.1), m=YELLOW(), bev=0.001, name='stencil')
    for i in range(9):
        a = min(i, 4) * 0.42
        x = -0.12 + i * 0.03
        z = 0.19 - (max(0, i - 3) ** 1.3) * 0.03
        y = -0.03 - max(0, i - 3) * 0.012
        cartridge(root, (x, y, z), 0.011, 0.11, axis='Y', tip=FA_COPPER, name=f'belt_round{i}')
        box(root, (0.024, 0.03, 0.026), (x, y - 0.01, z), m=GUNMETAL(), bev=0.002, name=f'belt_link{i}')


def build_ammo_slugs(root):
    """A green card box of shotgun slugs, lid open: shells standing with their lead slugs showing."""
    card = mat('fa_box_green', (0.1, 0.28, 0.1), 0.0, 0.7)
    hull = mat('fa_hull_green', (0.08, 0.3, 0.1), 0.0, 0.35)
    box(root, (0.2, 0.12, 0.09), (0, 0, 0.045), m=card, bev=0.004, name='box')
    box(root, (0.2, 0.012, 0.11), (0, 0.066, 0.14), (-18, 0, 0), m=card, bev=0.003, name='lid')
    box(root, (0.12, 0.004, 0.035), (0, -0.061, 0.05), m=WHITE_CASE(), bev=0.001, name='label')
    for row in range(2):
        for col in range(4):
            x, y = -0.066 + col * 0.044, -0.025 + row * 0.045
            cyl(root, 0.016, 0.06, (x, y, 0.105), m=hull, seg=12, axis='Z', name=f'hull{row}{col}')
            cyl(root, 0.0165, 0.018, (x, y, 0.082), m=BRASS(), seg=12, axis='Z', name=f'base{row}{col}')
            ball(root, 0.0125, (x, y, 0.136), (1, 1, 0.8), m=FA_LEAD(), name=f'slug{row}{col}')


def build_ammo_missiles(root):
    """A sealed launch tube for a guided missile on two wooden blocks, its front cap showing the seeker."""
    cyl(root, 0.06, 0.48, (0, 0, 0.08), m=STOCK_GREEN(), seg=24, bev=0.004, axis='Y', name='tube')
    for y in (-0.24, 0.24):
        cyl(root, 0.066, 0.03, (0, y, 0.08), m=RUBBER(), seg=24, bev=0.004, axis='Y', name=f'cap{y}')
    cyl(root, 0.03, 0.006, (0, -0.258, 0.08), m=LENS(), seg=20, axis='Y', name='seeker')
    box(root, (0.014, 0.3, 0.006), (0, 0.0, 0.142), m=YELLOW(), bev=0.001, name='stripe')
    for y in (-0.14, 0.14):
        box(root, (0.18, 0.05, 0.03), (0, y, 0.015), m=WOOD(), bev=0.004, name=f'block{y}')


def build_ammo_flares(root):
    """A small orange case of flare cartridges, lid open, the red-topped cartridges in a row."""
    box(root, (0.16, 0.08, 0.05), (0, 0, 0.025), m=FA_ORANGE(), bev=0.005, name='case')
    box(root, (0.16, 0.01, 0.06), (0, 0.044, 0.075), (-25, 0, 0), m=FA_ORANGE(), bev=0.004, name='lid')
    red = mat('flare_red', (0.6, 0.03, 0.02), 0.0, 0.4)
    for i in range(4):
        x = -0.054 + i * 0.036
        cyl(root, 0.0158, 0.05, (x, 0.0, 0.07), m=red, seg=18, axis='Z', name=f'flare{i}')
        cyl(root, 0.018, 0.006, (x, 0.0, 0.044), m=BRASS(), seg=18, axis='Z', name=f'flare_rim{i}')


FA_AMMO.update({
    'ammo_revolver': (build_ammo_revolver, -20, 20),
    'ammo_smg': (build_ammo_smg, -25, 20),
    'ammo_sniper': (build_ammo_sniper, -15, 22),
    'ammo_hmg': (build_ammo_hmg, -20, 20),
    'ammo_slugs': (build_ammo_slugs, -15, 20),
    'ammo_missiles': (build_ammo_missiles, 70, 18),
    'ammo_flares': (build_ammo_flares, -15, 22),
})


# ---- rendering


def fa_jobs():
    """What the ids asked for want made: ({id: (pictures wanted, pickup?)}, [ammunition pickups])."""
    jobs, ammo = {}, []
    words = tuple(f'fa-{g}' for g in FA_GROUPS)
    for word in ONLY or ():
        if word in ('firearms',) + words:
            for wid, f in FA.items():
                if word == 'firearms' or word == f"fa-{f['group']}":
                    jobs[wid] = ({'all'}, True)
            if word == 'firearms':
                ammo += list(FA_AMMO)
            continue
        if word == 'fa-ammo':
            ammo += list(FA_AMMO)
            continue
        if word in FA_AMMO:
            ammo.append(word)
            continue
        wid, _, frame = word.partition('@')
        kind = 'frame' if frame else 'all'
        for suffix in ('_hip', '_aim', '_reload', '_pickup'):
            if wid.endswith(suffix) and wid[:-len(suffix)] in FA:
                wid, kind = wid[:-len(suffix)], suffix[1:]
                break
        if wid not in FA:
            continue
        want, pick = jobs.get(wid, (set(), False))
        if kind in ('all', 'pickup'):
            pick = True
        if kind == 'frame':
            want.add(frame)
        elif kind != 'pickup':
            want.add(kind)
        jobs[wid] = (want, pick)
    return jobs, ammo


def fa_frame_wanted(frame, want):
    aim = frame in ('aim', 'aimfire')
    return 'all' in want or frame in want or ('aim' in want and aim) or ('hip' in want and not aim) or ('reload' in want and frame.startswith('reload'))


def fa_render_view(wid, meta, want):
    """Like render_view, for a pack firearm: only the pictures wanted; a frame's flash may be the index
    of the one muzzle that fires (two-gun weapons)."""
    info = meta.setdefault(wid, {})
    jobs = [(f, spec, POSES.get((wid, f))) for f, spec in FRAMES[wid].items()]
    if wid in AIM:
        a = AIM[wid]
        jobs += [('aim', ((0, 0, 0), (0, 0, 0), False, None), 'aim'), ('aimfire', (a['kick'][0], a['kick'][1], True, a.get('special')), 'aim')]
    cam, current = None, 'none'
    for frame, (off, drot, show_flash, special), pose in jobs:
        if not fa_frame_wanted(frame, want):
            continue
        if cam is None or pose != current:
            cam, root, parts, flash = setup_view(wid, pose)
            current = pose
        root.location = off
        root.rotation_euler = Euler([R(a) for a in drot], 'XYZ')
        reset_parts(parts)
        pose_parts(parts, special)
        one = None if isinstance(show_flash, bool) or not isinstance(show_flash, int) else show_flash
        if flash is not None:
            for key in ('main', 'alt'):
                for k, f in enumerate(flash[key]):
                    if one is not None:
                        on = key == 'main' and k == one
                    else:
                        on = (show_flash is True) if key == 'main' else show_flash == 'alt'
                    show_part(f, on)
        bpy.context.view_layer.update()
        mz = parts.get('muzzles', [parts['muzzle']])[one] if one is not None else parts['muzzle']
        info[frame] = {'muzzle': project(cam, root.matrix_world @ Vector(mz))}
        if pose == 'aim':
            info[frame]['aim'] = project(cam, parts['_aim_point'])
        render_with_ids(os.path.join(OUT, f'view_{wid}_{frame}.png'))


def fa_pickup(wid, meta):
    """The firearm lying on the floor: its model without the parts only the reloads show."""
    loc, rot, elev = FA[wid]['pickup']

    def build(root):
        parts = FA[wid]['build'](root)
        for k in SOMETIMES + tuple(FA[wid].get('pickup_drop', ())):
            if k in parts:
                for ob in [parts[k], *parts[k].children_recursive]:
                    bpy.data.objects.remove(ob, do_unlink=True)
        if FA[wid].get('pickup_pose'):
            parts['_rest'] = {k: (v.location.copy(), v.rotation_euler.copy()) for k, v in parts.items() if isinstance(v, bpy.types.Object)}
            pose_parts(parts, FA[wid]['pickup_pose'])

    shoot_pickup(wid, meta, build, loc, rot, elev)


def fa_save_meta(meta):
    """Merge what has been made so far into renders.json (after every weapon, so a later failure loses nothing)."""
    meta_path = os.path.join(OUT, 'renders.json')
    old = {}
    if os.path.exists(meta_path):
        with open(meta_path) as f:
            old = json.load(f)
    old.setdefault('pickups', {}).update(meta['pickups'])
    for name, frames in meta['view'].items():
        old.setdefault('view', {}).setdefault(name, {}).update(frames)
    with open(meta_path, 'w') as f:
        json.dump(old, f, indent=1)


def main_firearms():
    import traceback
    jobs, ammo = fa_jobs()
    meta = {'view': {}, 'pickups': {}}
    failed = []

    def attempt(what, fn):
        try:
            fn()
        except Exception:
            traceback.print_exc()
            print('FIREARM FAILED', what, flush=True)
            failed.append(what)
        fa_save_meta(meta)

    for wid, (want, pick) in jobs.items():
        if want:
            attempt(wid, lambda: fa_render_view(wid, meta['view'], want))
    scene.cycles.samples = int(os.environ.get('SFM_SAMPLES', 64))
    for wid, (want, pick) in jobs.items():
        if pick:
            attempt(f'{wid} pickup', lambda: fa_pickup(wid, meta['pickups']))
    for aid in dict.fromkeys(ammo):
        build, turn, elev = FA_AMMO[aid]
        attempt(aid, lambda: shoot_pickup(aid, meta['pickups'], build, (0, 0, 0), (0, 0, turn), elev))
    print('FIREARMS DONE', OUT, ('FAILED: ' + ', '.join(failed)) if failed else '')


# --------------------------------------------------------------------- main


def view_which(name):
    """Which of a weapon's first-person pictures to make: 'hip' (idle and firing) and 'aim' (the
    sight pictures). Its name (or view_<name>) gives both; <name>_hip or <name>_aim one; <name>_reload
    only its reload frames (which 'hip' includes); 'aim' every weapon's sight pictures."""
    if not ONLY:
        return ('hip', 'aim')
    which = []
    if name in ONLY or f'view_{name}' in ONLY:
        which += ['hip', 'aim']
    if f'{name}_hip' in ONLY:
        which.append('hip')
    if f'{name}_aim' in ONLY or 'aim' in ONLY:
        which.append('aim')
    if f'{name}_reload' in ONLY:
        which.append('reload')
    return tuple(dict.fromkeys(which))


def main():
    if ONLY and any(fa_jobs()):  # the firearms of the weapon packs, only when asked for
        return main_firearms()
    meta = {'view': {}, 'pickups': {}, 'wall': {}, 'decor': {}}
    for name in BUILDERS:
        which = view_which(name)
        if which:
            render_view(name, meta['view'], which)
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
    for pid, (build, turn, elev) in POWERUPS.items():
        # 'power' (or 'powerups') in the list renders every power-up.
        if ONLY and pid not in ONLY and 'power' not in ONLY and 'powerups' not in ONLY:
            continue
        shoot_pickup(pid, meta['pickups'], build, (0, 0, 0), (0, 0, turn), elev)
    for oid, spec in OBJECTS.items():
        if ONLY and oid not in ONLY:
            continue
        render_decor(oid, meta['decor'], spec)
    for sid, (build, family, turn, elev) in STORY_ITEMS.items():
        if wanted(sid, family):
            shoot_pickup(sid, meta['pickups'], build, (0, 0, 0), (0, 0, turn), elev)
    for wid, build in STORY_WALL.items():
        if wanted(wid, 'terminal'):
            render_wall_item(wid, meta['wall'], build)
    for did, spec in STORY_DECOR.items():
        if wanted(did, 'terminal'):
            render_decor(did, meta['decor'], spec)
    for did, spec in PACK_DECOR.items():
        if pack_wanted(did, deco=True):
            render_decor(did, meta['decor'], spec)
    for pid, (build, turn, elev) in PACK_PICKUPS.items():
        if pack_wanted(pid):
            shoot_pickup(pid, meta['pickups'], build, (0, 0, 0), (0, 0, turn), elev)
    for wid, build in PACK_WALL.items():
        if pack_wanted(wid):
            render_wall_item(wid, meta['wall'], build)
    meta_path = os.path.join(OUT, 'renders.json')
    old = {}
    if os.path.exists(meta_path):
        with open(meta_path) as f:
            old = json.load(f)
    for k in ('pickups', 'wall', 'decor'):
        old.setdefault(k, {}).update(meta[k])
    for name, frames in meta['view'].items():  # frame by frame: the sight pictures can be made on their own
        old.setdefault('view', {}).setdefault(name, {}).update(frames)
    with open(meta_path, 'w') as f:
        json.dump(old, f, indent=1)
    print('MODELS DONE', OUT)


# enemies.py imports this file for its shape helpers; it sets SFM_ART_LIB so nothing renders here.
if os.environ.get('SFM_ART_LIB') != '1':
    main()
