#!/usr/bin/env python3
"""
Simple FPS Maker's built-in prop library: furniture, medical and lab gear, industrial,
military, sci-fi, fantasy and ancient props, home and office things, street furniture,
nature props, trees and plants, vehicles, light fixtures, signs, decals and loot.
Everything is original and made here, in code: 3D props from Blender primitives (boxes,
cylinders, spheres, cones, bevels) rendered by Cycles, flat props (signs and decals)
painted pixel by pixel in Python with this file's own pixel font. No downloaded models,
textures, photos, fonts, asset libraries, reference images or AI tools.

One file, two halves:

  Blender, through the queue (renders the 3D props, several views where they need them):
    node tools/art/blender-queue.mjs tools/art/props.py -- tools/art/out/props/renders [ids or packs]

  Plain Python (turns the renders into the game's pixel-art pictures, paints the flat
  props, writes the packs, the review sheets, the catalog claims and the licence lines):
    python tools/art/props.py finish [ids or packs]

[ids or packs] is a comma-separated list of prop ids and/or pack words (furniture,
medical, horror, industrial, military, scifi, fantasy, ancient, home, urban, nature,
trees, plants, vehicles, lights, signs, decals, loot). Nothing given: everything.

Scale: 1 map unit (one cell, one wall high) is about 2.2 real metres; the player is
0.75 units tall. Builders work in real metres (the root is scaled by 1 / 2.2). A picture
is 64 x 64 pixels (128 x 128 with tiles 2) and covers `size` x `size` map units.

Writes:
  tools/art/out/props/renders/<id>.png (and <id>_r0..r4.png)   the Blender renders
  src/assets/builtin/props/props-<pack>.json                   the packs
  src/assets/builtin/props/props-<pack>/<id>.png               the pictures
  tools/art/out/props/review_<pack>.png                        review sheets
  docs/catalog/claims/props.json, docs/licenses/props.md
"""
import json
import math
import os
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT_DIR = ROOT / 'tools' / 'art' / 'out' / 'props'
RENDERS = OUT_DIR / 'renders'
PROPS_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'props'
CATALOG = ROOT / 'docs' / 'catalog' / 'catalog.json'
CLAIMS = ROOT / 'docs' / 'catalog' / 'claims' / 'props.json'
LICENSES = ROOT / 'docs' / 'licenses' / 'props.md'

try:
    import bpy  # noqa: F401
    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False

U = 1 / 2.2  # map units per real metre
CANVAS = 64
ANGLES = (0, 45, 90, 135, 180)  # front, front-side, side, back-side, back (the game mirrors the rest)
RPX = 256  # render pixels per 64-pixel tile (4x)
PI = math.pi
R = math.radians

# --------------------------------------------------------------------- registry

PACK_GROUP = {
    # pack word: the heading the library shows
    'furniture': 'Furniture',
    'home': 'Home and office',
    'medical': 'Medical and lab',
    'horror': 'Horror and abandoned',
    'industrial': 'Industrial',
    'military': 'Military',
    'scifi': 'Sci-fi',
    'fantasy': 'Fantasy and medieval',
    'ancient': 'Ancient and Bronze Age',
    'urban': 'Street and urban',
    'nature': 'Nature props',
    'trees': 'Trees',
    'plants': 'Plants',
    'vehicles': 'Vehicles',
    'lights': 'Lights',
    'signs': 'Signs',
    'decals': 'Decals',
    'loot': 'Loot and collectibles',
}
GENRES = ('horror', 'boomer', 'military', 'scifi', 'fantasy', 'survival', 'ancient', 'prehistoric', 'urban')
SUBS = {
    # short codes for the catalog's (cat, sub)
    'ind': ('Props and decorations', 'Industrial and factory'),
    'mil': ('Props and decorations', 'Military and tactical'),
    'hor': ('Props and decorations', 'Horror, medical and abandoned'),
    'sci': ('Props and decorations', 'Sci-fi and futuristic'),
    'fan': ('Props and decorations', 'Fantasy and medieval'),
    'urb': ('Props and decorations', 'Urban and contemporary'),
    'home': ('Props and decorations', 'Home, office and commercial interiors'),
    'nat': ('Props and decorations', 'Nature and outdoor props'),
    'anc': ('Props and decorations', 'Bronze Age and ancient civilization props'),
    'tree': ('Nature, biomes and weather', 'Trees and vegetation'),
    'sign': ('Signs, lights and decals', 'Signs and graphic details'),
    'light': ('Signs, lights and decals', 'Lighting fixtures'),
    'decal': ('Signs, lights and decals', 'Decals and surface details'),
    'veh': ('Vehicles', 'Vehicles and large machinery'),
    'loot': ('Pickups and items', 'Loot and collectibles'),
}
PROPS = {}


def L(color, radius=3, flicker=False):
    """The light a prop gives off in the game."""
    return {'color': color, 'radius': radius, 'flicker': flicker}


def prop(pid, name, pack, tags, packs, size=1.0, views=1, tiles=1, mount='stand', solid=None, light=None,
         turn=0, elev=12, cat='', notes='', paint=False, outline=None, fit=False):
    """Register a prop. tags and packs are space-separated words (an underscore makes a space);
    cat lists the catalog entries it fulfils as 'code:Entry name;code:Entry name'."""
    assert pid not in PROPS, pid
    assert mount in ('stand', 'wall', 'floor', 'ceiling'), pid
    assert views in (1, 5) and tiles in (1, 2), pid
    gen = list(dict.fromkeys({'industrial': 'urban'}.get(g, g) for g in packs.split()))  # factories belong to the urban genre
    assert gen and all(g in GENRES for g in gen), (pid, packs)

    def deco(fn):
        PROPS[pid] = {
            'id': pid, 'name': name, 'pack': pack, 'group': PACK_GROUP[pack],
            'tags': [t.replace('_', ' ') for t in tags.split()], 'packs': gen,
            'size': size, 'views': views, 'tiles': tiles, 'mount': mount,
            'solid': (mount == 'stand') if solid is None else solid, 'light': light,
            'turn': turn, 'elev': elev, 'notes': notes, 'paint': paint, 'fit': fit,
            'outline': (not paint) if outline is None else outline,
            'cat': [tuple(c.strip().split(':', 1)) for c in cat.split(';') if c.strip()],
            'build': fn,
        }
        return fn
    return deco


# ===================================================================== Blender side

def _shapes():
    """
    The Blender shape and material helpers this file uses, copied from tools/art/models.py (same
    project, same licence) so that a half-finished edit of that big shared file cannot stop the
    props from rendering. Called once, inside Blender.
    """
    import bmesh
    from mathutils import Matrix, Vector
    R = math.radians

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

    def rod(parent, a, b, r, m=None, r2=None, seg=12, name='rod'):
        """A cylinder (a cone with r2) from point a to point b, in the parent's space."""
        a, b = Vector(a), Vector(b)
        d = b - a
        ob = cyl(parent, r, d.length, (a + b) / 2, m=m, r2=r2, seg=seg, axis='Z', name=name)
        ob.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        return ob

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

    def front_plate(parent, pts, thick, loc, m, name='plate'):
        """A flat outline [(x, z), ...] standing up and facing -Y: its back at loc, `thick` deep."""
        area = sum(x0 * z1 - x1 * z0 for (x0, z0), (x1, z1) in zip(pts, pts[1:] + pts[:1]))
        return slab(parent, pts if area > 0 else list(reversed(pts)), thick, loc, (90, 0, 0), m=m, name=name)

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

    def marks(parent, x0, top, width, rows, m, seed, y, h=0.008, name='marks'):
        """Made-up stencilled marks on a face that looks along -Y (nothing can be read)."""
        writing(parent, x0, top, width, rows, h * 1.9, h, m, seed, depth=y, upright=True, words=(0.012, 0.032), gap=(0.008, 0.012), last=0.6, name=name)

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

    def render(path):
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)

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

    return dict(clear_scene=clear_scene, scene=scene, mat=mat, see_through=see_through, glow=glow, COLL=COLL, link=link, bevel=bevel, empty=empty, box=box, cyl=cyl, ball=ball, rod=rod, tube=tube, torus=torus, dome=dome, slab=slab, front_plate=front_plate, flat=flat, rock=rock, writing=writing, marks=marks, point_light=point_light, render=render, mesh_points=mesh_points)


if IN_BLENDER:
    import types
    from mathutils import Euler, Vector  # noqa: E402
    M = types.SimpleNamespace(**_shapes())


def pm(rgb, metal=0.0, rough=0.6, spec=None):
    """A plain material of one colour (linear RGB)."""
    key = 'pm_%.3f_%.3f_%.3f_%.2f_%.2f_%s' % (*rgb, metal, rough, spec)
    return M.mat(key, tuple(rgb), metal, rough, spec=spec)


def gm(rgb, strength=4.0):
    """A material that gives off light."""
    return M.glow('gm_%.3f_%.3f_%.3f_%.1f' % (*rgb, strength), tuple(rgb), strength)


def glass(rgb=(0.45, 0.55, 0.6), cover=0.35, emit=None, strength=0.0):
    key = 'gl_%.3f_%.3f_%.3f_%.2f_%s_%.1f' % (*rgb, cover, emit, strength)
    return M.see_through(key, tuple(rgb), cover, emit=emit, strength=strength)


def E(p, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=None):
    """An empty (a joint to hang parts on), rotated in degrees, optionally scaled."""
    e = M.empty('e', p, (x, y, z), (rx, ry, rz))
    if s is not None:
        e.scale = (s, s, s) if isinstance(s, (int, float)) else s
    return e


def bx(p, w, d, h, x=0, y=0, z=0, m=None, rot=(0, 0, 0), bev=0.008):
    """A box w wide (X), d deep (Y), h tall, its bottom at z."""
    return M.box(p, (w, d, h), (x, y, z + h / 2), rot, m, bev, 'b')


def bc(p, w, d, h, x=0, y=0, z=0, m=None, rot=(0, 0, 0), bev=0.008):
    """A box centred on (x, y, z)."""
    return M.box(p, (w, d, h), (x, y, z), rot, m, bev, 'b')


def cy(p, r, h, x=0, y=0, z=0, m=None, r2=None, seg=20, bev=0.0):
    """An upright cylinder (a cone with r2), its bottom at z."""
    return M.cyl(p, r, h, (x, y, z + h / 2), m=m, r2=r2, seg=seg, axis='Z', bev=bev, name='c')


def cx(p, r, ln, x=0, y=0, z=0, m=None, r2=None, seg=20, bev=0.0, axis='X'):
    """A cylinder lying along X (or Y), centred on (x, y, z)."""
    return M.cyl(p, r, ln, (x, y, z), m=m, r2=r2, seg=seg, axis=axis, bev=bev, name='c')


def rd(p, a, b, r, m, r2=None, seg=10):
    """A rod from a to b."""
    return M.rod(p, a, b, r, m=m, r2=r2, seg=seg, name='r')


def bl(p, r, x=0, y=0, z=0, m=None, s=(1, 1, 1)):
    return M.ball(p, r, (x, y, z), s, m, 'ball')


def tb(p, rb, rt, thick, h, x=0, y=0, z=0, m=None, seg=28):
    """An open tube (rim, shade, bowl wall), its bottom at z."""
    return M.tube(p, rb, rt, thick, h, (x, y, z + h / 2), m=m, seg=seg, name='t')


def tor(p, R_, r, x=0, y=0, z=0, m=None, rot=(0, 0, 0), seg=28, seg2=8):
    return M.torus(p, R_, r, (x, y, z), rot, m=m, seg=seg, seg2=seg2, name='ring')


def plate(p, pts, thick, x=0, y=0, z=0, m=None):
    """A flat outline [(x, z)...] standing up and facing -Y, its back at y."""
    return M.front_plate(p, pts, thick, (x, y, z), m, 'plate')


def slab(p, pts, thick, x=0, y=0, z=0, m=None, rot=(0, 0, 0), bev=0.0):
    """A flat outline [(x, y)...] lying down, raised `thick` up from z."""
    return M.slab(p, pts, thick, (x, y, z), rot, m=m, bev=bev, name='slab')


def lamp_light(p, x, y, z, power, color, radius=0.05):
    return M.point_light('pl', p, (x, y, z), power, color, radius)


def units(p):
    """An empty at p's origin in which the old decoration helpers (sized in map units) can be used."""
    return E(p, s=2.2)


def ngon(n, r, a0=0.0, sx=1.0, sy=1.0):
    return [(math.cos(a0 + i * math.tau / n) * r * sx, math.sin(a0 + i * math.tau / n) * r * sy) for i in range(n)]


# Common materials (linear colours).
def WOOD():
    return pm((0.30, 0.14, 0.05), 0.0, 0.55, 0.3)


def WOOD_D():
    return pm((0.15, 0.065, 0.025), 0.0, 0.6, 0.3)


def WOOD_L():
    return pm((0.5, 0.32, 0.15), 0.0, 0.6, 0.3)


def WOOD_OLD():
    return pm((0.22, 0.16, 0.1), 0.0, 0.85, 0.2)


def STEEL():
    return pm((0.2, 0.21, 0.22), 0.6, 0.45)


def STEEL_D():
    return pm((0.06, 0.065, 0.07), 0.6, 0.5)


def CHROME():
    return pm((0.55, 0.57, 0.6), 0.9, 0.28)


def BLACK():
    return pm((0.025, 0.025, 0.028), 0.1, 0.55)


def WHITE():
    return pm((0.7, 0.7, 0.67), 0.0, 0.5)


def RUBBER():
    return pm((0.03, 0.03, 0.03), 0.0, 0.85)


def RUST():
    return pm((0.22, 0.07, 0.02), 0.2, 0.9)


def BRASS():
    return pm((0.6, 0.42, 0.12), 1.0, 0.3)


def GOLD():
    return pm((0.85, 0.55, 0.12), 1.0, 0.25)


def STONE():
    return pm((0.3, 0.28, 0.25), 0.0, 0.9)


def CLOTH(rgb):
    return pm(rgb, 0.0, 0.95, 0.2)


def PAPER():
    return pm((0.75, 0.74, 0.68), 0.0, 0.75, 0.25)


def SCREEN(rgb=(0.15, 0.55, 0.32), s=1.4):
    return M.mat('scr_%.2f_%.2f_%.2f_%.1f' % (*rgb, s), tuple(c * 0.3 for c in rgb), 0.0, 0.15, emit=tuple(rgb), strength=s)


# --------------------------------------------------------------------- rendering

def mesh_points():
    return M.mesh_points()


def light_rig(centre, k, mount):
    rigs = {
        'stand': (('key', (-1.2, -1.6, 2.0), 75, 1.5), ('fill', (1.6, -0.8, 0.8), 14, 2.0), ('rim', (0.5, 1.8, 1.4), 45, 1.0)),
        'ceiling': (('key', (-1.2, -1.6, 1.2), 75, 1.5), ('fill', (1.6, -0.8, 0.2), 14, 2.0), ('rim', (0.5, 1.8, 1.0), 45, 1.0)),
        'wall': (('key', (-1.1, -2.2, 1.3), 80, 1.5), ('fill', (1.5, -1.8, 0.1), 16, 2.0), ('top', (0.2, -0.7, 2.0), 22, 1.0)),
        'floor': (('key', (-0.9, -1.1, 2.6), 80, 1.5), ('fill', (1.3, 0.5, 2.0), 18, 2.0), ('rim', (0.5, 1.7, 1.1), 25, 1.0)),
    }
    for name, off, power, size in rigs[mount]:
        l = bpy.data.lights.new(name, 'AREA')
        l.energy = power * k * k
        l.size = size * k
        ob = bpy.data.objects.new(name, l)
        M.COLL.objects.link(ob)
        ob.location = centre + Vector(off) * k
        ob.rotation_euler = (-Vector(off)).to_track_quat('-Z', 'Y').to_euler()


def render_prop(spec, out, meta):
    pid = spec['id']
    M.clear_scene()
    top = M.empty('item', None)
    root = M.empty('metres', top)
    root.scale = (U, U, U)
    spec['build'](root)
    views = ANGLES if spec['views'] == 5 else (0,)
    mount, size, tiles = spec['mount'], spec['size'], spec['tiles']
    margin = size / (CANVAS * tiles)  # one sprite pixel
    elev = {'floor': 90, 'wall': 0}.get(mount, spec['elev'])
    e = R(elev)
    right = Vector((1, 0, 0))
    up = Vector((0, math.sin(e), math.cos(e)))
    fwd = Vector((0, math.cos(e), -math.sin(e)))
    def measure():
        us, vs, zs, allp = [], [], [], []
        for a in views:
            top.rotation_euler = Euler((0, 0, R(spec['turn'] + a)), 'XYZ')
            bpy.context.view_layer.update()
            pts = mesh_points()
            allp += pts
            us += [p.dot(right) for p in pts]
            vs += [p.dot(up) for p in pts]
            zs += [p.z for p in pts]
        w, h = max(us) - min(us), max(vs) - min(vs)
        if len(views) == 5:
            w = 2 * max(abs(min(us)), abs(max(us)))
        return us, vs, zs, allp, w, h
    us, vs, zs, allp, w, h = measure()
    room = size - 2 * margin
    k = 1.0
    if spec.get('fit') and (w > room or h > room):
        k = room / max(w, h) * 0.995  # big things (trees) are shrunk to fit their picture; the notes say so
        root.scale = (U * k, U * k, U * k)
        print(f'FIT {pid}: shrunk to {k:.2f}')
        us, vs, zs, allp, w, h = measure()
    a_u = 0.0 if len(views) == 5 else (min(us) + max(us)) / 2
    if w > room or h > room:
        print(f'WARNING {pid}: {w:.3f} x {h:.3f} units does not fit in {room:.3f}')
    if mount == 'stand':
        b_v = min(vs) - margin + size / 2
    elif mount == 'ceiling':
        b_v = max(vs) + margin - size / 2
    else:
        b_v = (min(vs) + max(vs)) / 2
    xs = [p.x for p in allp]
    ys = [p.y for p in allp]
    centre = Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2))
    light_rig(centre, 1.6 * max(1.0, size), mount)
    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    cam.ortho_scale = size
    cam.clip_start = 0.01
    cam.clip_end = 100
    ob = bpy.data.objects.new('cam', cam)
    M.COLL.objects.link(ob)
    ob.location = right * a_u + up * b_v - fwd * 30.0
    ob.rotation_euler = Euler((R(90) - e, 0, 0), 'XYZ')
    M.scene.camera = ob
    M.scene.render.resolution_x = RPX * tiles
    M.scene.render.resolution_y = RPX * tiles
    for k, a in enumerate(views):
        top.rotation_euler = Euler((0, 0, R(spec['turn'] + a)), 'XYZ')
        bpy.context.view_layer.update()
        M.render(str(out / (f'{pid}_r{k}.png' if len(views) == 5 else f'{pid}.png')))
    meta[pid] = {'size': size, 'views': len(views), 'tiles': tiles, 'mount': mount, 'width': round(w, 3), 'height': round(h, 3), 'shrink': round(k, 2)}


def blender_main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    out = Path(args[0]).resolve() if args else RENDERS  # absolute: Blender reads relative paths its own way
    out.mkdir(parents=True, exist_ok=True)
    chosen = select(args[1] if len(args) > 1 else '')
    meta_path = out / 'renders.json'
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
    done = 0
    for pid in chosen:
        spec = PROPS[pid]
        if spec['paint']:
            continue
        try:
            render_prop(spec, out, meta)
            done += 1
        except Exception as ex:  # keep going; the log says which one failed
            import traceback
            traceback.print_exc()
            print(f'FAILED {pid}: {ex}')
        meta_path.write_text(json.dumps(meta, indent=1))
    print('PROPS RENDERED', done)


def select(arg):
    if not arg or arg == 'all':
        return list(PROPS)
    out = []
    for w in arg.split(','):
        w = w.strip()
        if w in PROPS:
            out.append(w)
        elif w in PACK_GROUP:
            out += [p for p, s in PROPS.items() if s['pack'] == w]
        elif w:
            raise SystemExit(f'unknown prop or pack: {w}')
    return list(dict.fromkeys(out))


# ===================================================================== BUILDERS
# (sections below, one per pack)

# --------------------------------------------------------------------- furniture

def books(p, x0, x1, y, z, depth=0.2, seed=1, hmin=0.17, hmax=0.27, lean_end=True):
    """A row of books standing on a shelf from x0 to x1, their spines facing -Y at y."""
    rnd = random.Random(seed)
    cols = [(0.3, 0.04, 0.03), (0.05, 0.1, 0.25), (0.06, 0.16, 0.06), (0.4, 0.3, 0.1), (0.12, 0.05, 0.02), (0.45, 0.42, 0.35), (0.2, 0.05, 0.15), (0.03, 0.03, 0.03)]
    x = x0
    while x < x1 - 0.03:
        w = rnd.uniform(0.025, 0.055)
        h = rnd.uniform(hmin, hmax)
        if x + w > x1:
            break
        m = pm(rnd.choice(cols), 0.0, 0.7, 0.3)
        bx(p, w - 0.003, depth, h, x=x + w / 2, y=y + depth / 2, z=z, m=m, bev=0.003)
        if rnd.random() < 0.3:
            bx(p, w - 0.002, 0.004, 0.02, x=x + w / 2, y=y - 0.001, z=z + h * 0.7, m=GOLD(), bev=0)
        x += w
    if lean_end and x < x1 - 0.08:
        bx(p, 0.04, depth, 0.22, x=x + 0.08, y=y + depth / 2, z=z, m=pm(cols[1], 0, 0.7), rot=(0, -28, 0), bev=0.003)


def drawer(p, w, h, x, y, z, front, knob, ko=0.0):
    """A drawer front (facing -Y, its face at y) with a pull, bottom at z."""
    bx(p, w, 0.025, h, x=x, y=y - 0.0125 - ko, z=z, m=front, bev=0.006)
    bx(p, min(0.12, w * 0.4), 0.03, 0.025, x=x, y=y - 0.035 - ko, z=z + h * 0.6, m=knob, bev=0.008)


@prop('desk_wood', 'Wooden office desk', 'furniture', 'desk office wood drawers furniture', 'urban horror', views=5, elev=14,
      cat='home:Desks')
def b_desk_wood(r):
    top, side, felt = WOOD(), WOOD_D(), pm((0.06, 0.1, 0.05), 0, 0.85)
    W, D, H = 1.5, 0.75, 0.76
    bx(r, W, D, 0.045, z=H - 0.045, m=top, bev=0.012)
    bx(r, 0.44, D - 0.06, H - 0.045, x=-W / 2 + 0.25, m=side)
    for i in range(3):
        drawer(r, 0.4, 0.2, -W / 2 + 0.25, -D / 2 + 0.03, 0.06 + i * 0.22, top, BRASS())
    bx(r, 0.06, D - 0.06, H - 0.045, x=W / 2 - 0.05, m=side)
    bx(r, W - 0.55, 0.03, 0.42, x=0.2, y=D / 2 - 0.07, z=0.28, m=side)
    drawer(r, 0.55, 0.09, 0.22, -D / 2 + 0.04, H - 0.14, top, BRASS())
    bx(r, 0.55, 0.38, 0.006, x=0.12, y=-0.04, z=H, m=felt, bev=0)
    bx(r, 0.21, 0.29, 0.012, x=0.05, y=-0.08, z=H + 0.006, m=PAPER(), rot=(0, 0, 12), bev=0)
    cy(r, 0.045, 0.1, x=0.55, y=0.12, z=H, m=pm((0.55, 0.08, 0.05)))
    for i in range(3):
        bx(r, 0.24, 0.3, 0.035, x=-0.5, y=0.08, z=H + i * 0.035, m=pm([(0.1, 0.12, 0.3), (0.4, 0.35, 0.2), (0.25, 0.05, 0.03)][i], 0, 0.7), rot=(0, 0, i * 7 - 5), bev=0.004)


@prop('desk_metal', 'Steel office desk', 'furniture', 'desk office steel metal grey drawers', 'urban military horror', views=5, elev=14)
def b_desk_metal(r):
    body, top, dark = pm((0.16, 0.19, 0.17), 0.45, 0.5), pm((0.2, 0.2, 0.18), 0.0, 0.4), STEEL_D()
    W, D, H = 1.4, 0.72, 0.75
    bx(r, W, D, 0.04, z=H - 0.04, m=top, bev=0.01)
    for sx in (-1, 1):
        bx(r, 0.42, D - 0.05, H - 0.04, x=sx * (W / 2 - 0.22), m=body, bev=0.01)
        for i in range(2 if sx < 0 else 3):
            hh = 0.31 if sx < 0 else 0.2
            drawer(r, 0.38, hh, sx * (W / 2 - 0.22), -D / 2 + 0.025, 0.05 + i * (hh + 0.02), body, CHROME())
    bx(r, W - 0.86, 0.025, 0.45, y=D / 2 - 0.05, z=0.26, m=body)
    bx(r, 0.22, 0.3, 0.012, x=-0.1, y=-0.05, z=H, m=PAPER(), rot=(0, 0, -8), bev=0)
    phone(E(r, 0.45, 0.05, H, rz=-15))
    cy(r, 0.04, 0.11, x=-0.45, y=0.15, z=H, m=dark)
    for k in range(4):
        rd(r, (-0.45, 0.15, H + 0.1), (-0.45 + (k - 1.5) * 0.02, 0.15, H + 0.2), 0.006, pm((0.6, 0.5, 0.1)))


def phone(p):
    """A desk telephone, its front to -Y."""
    beige, dark = pm((0.45, 0.4, 0.3), 0, 0.5), BLACK()
    bx(p, 0.2, 0.22, 0.05, m=beige, rot=(-8, 0, 0), bev=0.02)
    bx(p, 0.21, 0.06, 0.05, y=0.03, z=0.05, m=dark, bev=0.02)
    for sx in (-1, 1):
        bl(p, 0.035, sx * 0.08, 0.03, 0.08, m=dark)
    for i in range(3):
        for j in range(3):
            bx(p, 0.025, 0.025, 0.01, x=(i - 1) * 0.035, y=-0.06 + j * 0.03, z=0.045 + j * 0.004, m=WHITE(), bev=0)


@prop('dining_table', 'Dining table', 'furniture', 'table dining wood kitchen furniture', 'urban horror survival', views=5, elev=14,
      cat='home:Dining tables')
def b_dining_table(r):
    top, leg = WOOD(), WOOD_D()
    W, D, H = 1.8, 0.9, 0.76
    bx(r, W, D, 0.05, z=H - 0.05, m=top, bev=0.014)
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (W / 2 - 0.1), sy * (D / 2 - 0.1)
            cy(r, 0.04, H - 0.05, x=x, y=y, m=leg, r2=0.03, seg=12)
            bl(r, 0.05, x, y, 0.45, m=leg, s=(1, 1, 1.4))
        bx(r, 0.04, D - 0.26, 0.1, x=sx * (W / 2 - 0.1), z=H - 0.15, m=leg)
    for sy in (-1, 1):
        bx(r, W - 0.26, 0.04, 0.1, y=sy * (D / 2 - 0.1), z=H - 0.15, m=leg)
    bx(r, 0.5, D + 0.02, 0.004, z=H, m=CLOTH((0.6, 0.58, 0.5)), bev=0)
    cy(r, 0.16, 0.06, z=H, m=pm((0.5, 0.48, 0.42), 0.0, 0.3), r2=0.2)
    for k, c in enumerate(((0.5, 0.06, 0.02), (0.5, 0.35, 0.02), (0.15, 0.35, 0.03))):
        bl(r, 0.05, -0.05 + k * 0.05, -0.02 + (k % 2) * 0.05, H + 0.08, m=pm(c, 0, 0.4))
    for sx in (-1, 1):
        cy(r, 0.035, 0.03, x=sx * 0.55, z=H, m=BRASS())
        cy(r, 0.02, 0.22, x=sx * 0.55, z=H + 0.03, m=pm((0.75, 0.72, 0.6), 0, 0.5))


@prop('coffee_table', 'Coffee table', 'furniture', 'table coffee low lounge living_room', 'urban', turn=25, elev=18,
      cat='home:Coffee tables')
def b_coffee_table(r):
    top, leg = WOOD_L(), WOOD_D()
    W, D, H = 1.1, 0.6, 0.42
    bx(r, W, D, 0.04, z=H - 0.04, m=top, bev=0.012)
    bx(r, W - 0.12, D - 0.12, 0.025, z=0.1, m=top)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.05, 0.05, H - 0.04, x=sx * (W / 2 - 0.05), y=sy * (D / 2 - 0.05), m=leg)
    for k in range(3):
        bx(r, 0.22, 0.29, 0.008, x=-0.2 + k * 0.07, y=-0.03 + k * 0.02, z=H + k * 0.008, m=pm([(0.6, 0.1, 0.08), (0.1, 0.3, 0.5), (0.7, 0.65, 0.4)][k], 0, 0.5), rot=(0, 0, k * 15 - 10), bev=0)
    cy(r, 0.045, 0.09, x=0.3, y=0.1, z=H, m=WHITE())
    bx(r, 0.3, 0.2, 0.06, x=0.1, z=0.125, m=pm((0.2, 0.08, 0.05), 0, 0.6))


def chair(p, seat, frame, back='slats'):
    """A wooden chair facing -Y: legs, seat, a back of slats (or a solid panel)."""
    S, H = 0.44, 0.45
    for sx in (-1, 1):
        for sy in (-1, 1):
            hh = H if sy < 0 else 0.95
            bx(p, 0.045, 0.045, hh, x=sx * (S / 2 - 0.03), y=sy * (S / 2 - 0.03), m=frame, bev=0.006)
        bx(p, 0.03, S - 0.08, 0.04, x=sx * (S / 2 - 0.03), z=0.15, m=frame)
    bx(p, S + 0.02, S + 0.02, 0.045, z=H - 0.02, m=seat, bev=0.01)
    if back == 'slats':
        for z in (0.88, 0.72):
            bx(p, S - 0.04, 0.03, 0.07, y=S / 2 - 0.03, z=z, m=frame)
        for x in (-0.09, 0.0, 0.09):
            bx(p, 0.04, 0.02, 0.18, x=x, y=S / 2 - 0.03, z=0.55, m=seat)
    else:
        bx(p, S - 0.04, 0.03, 0.42, y=S / 2 - 0.03, z=0.5, m=seat)


@prop('chair_wood', 'Wooden chair', 'furniture', 'chair wood seat kitchen dining furniture', 'urban horror fantasy survival', turn=32, elev=12,
      cat='fan:Chairs')
def b_chair_wood(r):
    chair(r, WOOD(), WOOD_D())


@prop('stool_bar', 'Bar stool', 'furniture', 'stool bar seat kitchen pub', 'urban', turn=20, elev=12, cat='home:Stools')
def b_stool_bar(r):
    steel, seat = CHROME(), pm((0.2, 0.03, 0.02), 0, 0.5)
    for k in range(4):
        a = R(45 + k * 90)
        rd(r, (math.cos(a) * 0.13, math.sin(a) * 0.13, 0.72), (math.cos(a) * 0.22, math.sin(a) * 0.22, 0.0), 0.022, steel)
    tor(r, 0.17, 0.016, z=0.28, m=steel)
    cy(r, 0.2, 0.08, z=0.72, m=seat, bev=0.02, seg=28)
    cy(r, 0.12, 0.03, z=0.7, m=steel)


def sofa(p, W, fabric, dark, cushions=3):
    D = 0.9
    bx(p, W, D - 0.1, 0.3, y=0.03, z=0.08, m=fabric, bev=0.03)
    for sx in (-1, 1):
        bx(p, 0.2, D, 0.62, x=sx * (W / 2 - 0.1), z=0.08, m=fabric, bev=0.05)
        for sy in (-1, 1):
            bx(p, 0.05, 0.05, 0.08, x=sx * (W / 2 - 0.08), y=sy * (D / 2 - 0.08), m=dark, bev=0.005)
    bx(p, W - 0.1, 0.25, 0.85 - 0.08, y=D / 2 - 0.125, z=0.08, m=fabric, bev=0.05)
    cw = (W - 0.4) / cushions
    for i in range(cushions):
        x = -W / 2 + 0.2 + cw * (i + 0.5)
        bx(p, cw - 0.015, D - 0.32, 0.14, x=x, y=-0.07, z=0.38, m=fabric, bev=0.04)
        bx(p, cw - 0.03, 0.16, 0.36, x=x, y=0.2, z=0.45, m=fabric, rot=(-10, 0, 0), bev=0.05)


@prop('sofa', 'Sofa', 'furniture', 'sofa couch settee living_room lounge furniture', 'urban horror', views=5, elev=12,
      cat='home:Sofas')
def b_sofa(r):
    sofa(r, 2.0, CLOTH((0.1, 0.14, 0.09)), WOOD_D())


@prop('armchair', 'Armchair', 'furniture', 'armchair chair lounge living_room seat', 'urban horror', turn=28, elev=12,
      cat='home:Armchairs')
def b_armchair(r):
    sofa(r, 0.95, CLOTH((0.24, 0.05, 0.035)), WOOD_D(), cushions=1)


def bed(p, W, L, frame, sheet, blanket, pillows=1, head=1.0, foot=0.55, legs=True):
    """A bed with its head at +Y (seen from the foot end in the front view)."""
    Hm = 0.3
    for sy, hh in ((1, head), (-1, foot)):
        bx(p, W + 0.06, 0.06, hh, y=sy * (L / 2 + 0.03), m=frame, bev=0.01)
        bx(p, W + 0.1, 0.08, 0.05, y=sy * (L / 2 + 0.03), z=hh, m=frame, bev=0.01)
    for sx in (-1, 1):
        bx(p, 0.05, L, 0.18, x=sx * (W / 2), z=0.15, m=frame)
    bx(p, W - 0.02, L - 0.02, 0.2, z=Hm, m=sheet, bev=0.04)
    bx(p, W + 0.03, L * 0.62, 0.22, y=-L * 0.19, z=Hm + 0.0, m=blanket, bev=0.05)
    bx(p, W + 0.04, 0.2, 0.235, y=L * 0.12 - 0.02, z=Hm, m=sheet, bev=0.05)
    pw = (W - 0.1) / pillows
    for i in range(pillows):
        bx(p, pw - 0.06, 0.34, 0.12, x=-W / 2 + 0.05 + pw * (i + 0.5), y=L / 2 - 0.25, z=Hm + 0.19, m=sheet, bev=0.05)


@prop('bed_single', 'Single bed', 'furniture', 'bed single bedroom sleep furniture', 'urban horror survival', views=5, size=1.1, elev=14,
      cat='home:Beds')
def b_bed_single(r):
    bed(r, 0.95, 2.0, WOOD(), CLOTH((0.65, 0.65, 0.6)), CLOTH((0.08, 0.15, 0.28)))


@prop('bed_double', 'Double bed', 'furniture', 'bed double bedroom sleep furniture', 'urban horror', views=5, tiles=2, size=2.0, elev=14,
      cat='home:Beds')
def b_bed_double(r):
    bed(r, 1.6, 2.05, WOOD_D(), CLOTH((0.7, 0.68, 0.62)), CLOTH((0.3, 0.06, 0.05)), pillows=2, head=1.15, foot=0.5)


@prop('bunk_bed', 'Bunk bed', 'military', 'bunk bed barracks dormitory steel cot', 'military horror survival', views=5, elev=12,
      cat='mil:Barracks furniture')
def b_bunk_bed(r):
    steel, mattress, blanket = pm((0.12, 0.14, 0.1), 0.5, 0.5), CLOTH((0.55, 0.55, 0.5)), CLOTH((0.12, 0.14, 0.07))
    W, L, H = 0.9, 1.95, 1.6
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.045, 0.045, H, x=sx * W / 2, y=sy * L / 2, m=steel, bev=0.005)
        for z in (0.32, 1.12):
            bx(r, 0.04, L, 0.06, x=sx * W / 2, z=z, m=steel)
    for sy in (-1, 1):
        for z in (0.32, 0.55, 1.12, 1.4):
            bx(r, W, 0.04, 0.04, y=sy * L / 2, z=z, m=steel)
    for z in (0.38, 1.18):
        bx(r, W - 0.06, L - 0.06, 0.14, z=z, m=mattress, bev=0.04)
        bx(r, W - 0.02, L * 0.55, 0.15, y=-L * 0.2, z=z + 0.005, m=blanket, bev=0.04)
        bx(r, W - 0.25, 0.3, 0.1, y=L / 2 - 0.22, z=z + 0.13, m=mattress, bev=0.04)
    for z in (0.5, 0.75, 1.0):
        bx(r, 0.04, 0.3, 0.035, x=W / 2 + 0.02, y=-L / 2 + 0.25, z=z, m=steel)
    bx(r, 0.04, 0.04, 1.2, x=W / 2 + 0.02, y=-L / 2 + 0.4, z=0.2, m=steel)


@prop('mattress', 'Mattress', 'furniture', 'mattress bed sleep floor', 'urban horror survival', turn=20, elev=24, solid=False,
      cat='home:Mattresses')
def b_mattress(r):
    base, stripe = CLOTH((0.6, 0.6, 0.56)), CLOTH((0.16, 0.25, 0.4))
    W, L, T = 0.95, 1.95, 0.18
    m = E(r, rz=80)
    bx(m, W, L, T, m=base, bev=0.05)
    for k in range(7):
        bx(m, W + 0.004, 0.05, T - 0.04, y=-L / 2 + 0.2 + k * 0.26, z=0.02, m=stripe, bev=0.01)
    for k in range(6):
        bx(m, 0.025, 0.025, 0.01, x=(k % 2 - 0.5) * 0.4, y=-0.6 + k * 0.25, z=T, m=stripe, bev=0)


@prop('lockers', 'Steel lockers', 'furniture', 'lockers locker changing_room gym school steel', 'urban military horror', turn=16, elev=10,
      cat='mil:Military lockers')
def b_lockers(r):
    paint, dark, card = pm((0.1, 0.14, 0.2), 0.45, 0.45), STEEL_D(), PAPER()
    W, D, H = 0.32, 0.5, 1.85
    for i in range(3):
        x = (i - 1) * W
        bx(r, W - 0.004, D, H, x=x, m=paint, bev=0.006)
        bx(r, W - 0.05, 0.02, H - 0.12, x=x, y=-D / 2 - 0.005, z=0.08, m=paint, bev=0.006)
        for k in range(4):
            bx(r, W - 0.14, 0.01, 0.018, x=x, y=-D / 2 - 0.016, z=H - 0.2 - k * 0.04, m=dark, bev=0)
            bx(r, W - 0.14, 0.01, 0.018, x=x, y=-D / 2 - 0.016, z=0.3 - k * 0.04, m=dark, bev=0)
        bx(r, 0.03, 0.04, 0.16, x=x + W / 2 - 0.06, y=-D / 2 - 0.03, z=0.95, m=CHROME(), bev=0.006)
        bx(r, 0.08, 0.008, 0.05, x=x, y=-D / 2 - 0.016, z=1.45, m=card, bev=0)
    bx(r, 3 * W + 0.02, D + 0.02, 0.06, z=H, m=paint, bev=0.01)


@prop('wardrobe', 'Wardrobe', 'furniture', 'wardrobe closet armoire bedroom wood', 'urban horror fantasy', turn=20, elev=10,
      cat='home:Wardrobes')
def b_wardrobe(r):
    wood, dark = WOOD(), WOOD_D()
    W, D, H = 1.05, 0.6, 1.82
    bx(r, W, D, H - 0.1, z=0.1, m=wood, bev=0.01)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.08, 0.08, 0.1, x=sx * (W / 2 - 0.06), y=sy * (D / 2 - 0.06), m=dark, bev=0.01)
        bx(r, W / 2 - 0.05, 0.03, H - 0.45, x=sx * W / 4, y=-D / 2 - 0.01, z=0.35, m=wood, bev=0.01)
        bx(r, W / 2 - 0.15, 0.02, H - 0.62, x=sx * W / 4, y=-D / 2 - 0.025, z=0.43, m=dark, bev=0.01)
        bx(r, 0.025, 0.04, 0.12, x=sx * 0.05, y=-D / 2 - 0.04, z=1.1, m=BRASS(), bev=0.005)
    drawer(r, W - 0.1, 0.18, 0, -D / 2, 0.14, wood, BRASS())
    bx(r, W + 0.08, D + 0.06, 0.08, z=H, m=dark, bev=0.02)


@prop('dresser', 'Chest of drawers', 'furniture', 'dresser drawers chest bedroom wood', 'urban horror', turn=22, elev=12,
      cat='home:Dressers')
def b_dresser(r):
    wood, dark = WOOD_L(), WOOD()
    W, D, H = 1.0, 0.5, 0.88
    bx(r, W, D, H - 0.08, z=0.08, m=dark, bev=0.01)
    bx(r, W + 0.04, D + 0.03, 0.04, z=H, m=wood, bev=0.01)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cy(r, 0.03, 0.08, x=sx * (W / 2 - 0.06), y=sy * (D / 2 - 0.06), m=dark, r2=0.02)
    for i in range(3):
        drawer(r, W - 0.06, 0.2, 0, -D / 2, 0.11 + i * 0.22, wood, BRASS())
    for sx in (-1, 1):
        drawer(r, W / 2 - 0.05, 0.1, sx * W / 4, -D / 2, 0.77, wood, BRASS())
    cy(r, 0.07, 0.03, x=0.3, z=H + 0.04, m=BRASS())
    cy(r, 0.02, 0.3, x=0.3, z=H + 0.07, m=BRASS())
    cy(r, 0.13, 0.14, x=0.3, z=H + 0.3, m=CLOTH((0.7, 0.6, 0.4)), r2=0.08)
    for k in range(2):
        bx(r, 0.12, 0.02, 0.16, x=-0.25 + k * 0.15, y=0.1, z=H + 0.04, m=WOOD_D(), rot=(-12, 0, k * 10 - 5), bev=0.004)


@prop('bookcase', 'Bookcase', 'furniture', 'bookcase bookshelf books library shelf study', 'urban horror fantasy', turn=16, elev=10,
      cat='home:Shelves')
def b_bookcase(r):
    wood = WOOD()
    W, D, H = 0.95, 0.32, 1.9
    for sx in (-1, 1):
        bx(r, 0.04, D, H, x=sx * (W / 2 - 0.02), m=wood)
    bx(r, W, 0.02, H, y=D / 2 - 0.01, m=WOOD_D())
    for k in range(6):
        z = 0.05 + k * 0.36
        bx(r, W - 0.06, D - 0.02, 0.03, z=z, m=wood, bev=0.004)
        if k < 5:
            books(r, -W / 2 + 0.05, W / 2 - 0.05, -D / 2 + 0.05, z + 0.03, depth=0.22, seed=k + 3)
    bx(r, W + 0.06, D + 0.04, 0.05, z=H, m=wood, bev=0.01)


@prop('counter', 'Shop counter', 'furniture', 'counter shop store till bar service', 'urban horror', views=5, elev=14)
def b_counter(r):
    top, panel, kick = pm((0.25, 0.27, 0.27), 0.1, 0.35), WOOD(), BLACK()
    W, D, H = 1.8, 0.65, 1.0
    bx(r, W, D - 0.05, H - 0.04, m=panel, bev=0.008)
    bx(r, W + 0.05, D + 0.05, 0.04, z=H - 0.04, m=top, bev=0.01)
    bx(r, W - 0.04, 0.03, 0.1, y=-D / 2 + 0.03, m=kick, bev=0.004)
    for i in range(4):
        bx(r, W / 4 - 0.06, 0.02, H - 0.3, x=-W / 2 + W / 8 + i * W / 4, y=-D / 2 + 0.015, z=0.16, m=WOOD_L(), bev=0.006)
    for i in range(3):
        bx(r, 0.5, 0.02, 0.06, x=(i - 1) * 0.55, y=D / 2 - 0.02, z=H - 0.2, m=WOOD_D(), bev=0)
    till(E(r, 0.45, 0.05, H, rz=180))
    bx(r, 0.3, 0.2, 0.012, x=-0.4, z=H, m=pm((0.6, 0.12, 0.05), 0, 0.5), bev=0)


def till(p):
    body, dark, keys = pm((0.35, 0.33, 0.3), 0.3, 0.45), BLACK(), WHITE()
    bx(p, 0.38, 0.4, 0.1, m=body, bev=0.012)
    bx(p, 0.36, 0.2, 0.08, y=0.06, z=0.1, m=body, rot=(-25, 0, 0), bev=0.01)
    for i in range(4):
        for j in range(3):
            bx(p, 0.035, 0.03, 0.02, x=-0.1 + i * 0.05, y=0.0 + j * 0.035, z=0.15 + j * 0.016, m=keys if (i + j) % 3 else dark, bev=0.004)
    bx(p, 0.2, 0.06, 0.08, y=0.15, z=0.2, m=dark, bev=0.01)
    bx(p, 0.16, 0.01, 0.04, y=0.115, z=0.22, m=SCREEN((0.2, 0.9, 0.4), 2.0), bev=0)


@prop('reception_desk', 'Reception desk', 'furniture', 'reception desk lobby front_desk office hotel hospital', 'urban horror scifi', views=5, elev=14,
      cat='home:Reception desks')
def b_reception_desk(r):
    front, top, dark = pm((0.38, 0.36, 0.33), 0.0, 0.5), pm((0.12, 0.06, 0.03), 0, 0.35), STEEL_D()
    W, D = 2.0, 0.8
    bx(r, W, 0.08, 1.1, y=-D / 2 + 0.04, m=front, bev=0.01)
    for sx in (-1, 1):
        bx(r, 0.08, D, 1.1, x=sx * (W / 2 - 0.04), m=front, bev=0.01)
    bx(r, W + 0.06, 0.3, 0.04, y=-D / 2 + 0.08, z=1.1, m=top, bev=0.01)
    bx(r, W - 0.16, D - 0.1, 0.04, y=0.05, z=0.74, m=top, bev=0.01)
    bx(r, W - 0.3, 0.02, 0.12, y=-D / 2 - 0.005, z=0.75, m=pm((0.6, 0.5, 0.2), 0.8, 0.3), bev=0)
    for k in range(3):
        bx(r, 0.4, 0.02, 0.06, x=(k - 1) * 0.5, y=-D / 2 - 0.012, z=0.25 + 0.0 * k, m=dark, bev=0)
    mon = E(r, -0.3, 0.1, 0.78, rz=180)
    bx(mon, 0.06, 0.06, 0.15, m=dark)
    bx(mon, 0.5, 0.04, 0.32, y=0.0, z=0.15, m=dark, bev=0.01)
    bx(mon, 0.45, 0.01, 0.27, y=-0.02, z=0.175, m=SCREEN((0.2, 0.4, 0.8), 1.4), bev=0)
    cy(r, 0.04, 0.02, x=0.6, y=-D / 2 + 0.1, z=1.14, m=BRASS())
    bl(r, 0.035, 0.6, -D / 2 + 0.1, 1.16, m=BRASS(), s=(1, 1, 0.8))


@prop('bench_wood', 'Wooden bench', 'furniture', 'bench wood seat plank hall church tavern', 'fantasy horror survival ancient urban', turn=24, elev=14,
      cat='fan:Benches')
def b_bench_wood(r):
    wood, dark = WOOD_OLD(), WOOD_D()
    L = 1.6
    bx(r, L, 0.36, 0.06, z=0.4, m=wood, bev=0.01)
    for sx in (-1, 1):
        x = sx * (L / 2 - 0.2)
        bx(r, 0.07, 0.3, 0.4, x=x, m=dark, bev=0.01)
        bx(r, 0.09, 0.4, 0.06, x=x, m=dark, bev=0.01)
    bx(r, L - 0.5, 0.06, 0.08, z=0.15, m=dark)


@prop('cabinet_steel', 'Steel storage cabinet', 'furniture', 'cabinet steel storage locker cupboard office workshop', 'urban military horror scifi', turn=20, elev=10)
def b_cabinet_steel(r):
    paint, dark = pm((0.3, 0.3, 0.26), 0.45, 0.5), STEEL_D()
    W, D, H = 0.92, 0.46, 1.85
    bx(r, W, D, H, m=paint, bev=0.01)
    for sx in (-1, 1):
        bx(r, W / 2 - 0.03, 0.02, H - 0.08, x=sx * W / 4, y=-D / 2 - 0.005, z=0.04, m=paint, bev=0.008)
        for k in range(5):
            bx(r, W / 2 - 0.16, 0.012, 0.02, x=sx * W / 4, y=-D / 2 - 0.018, z=H - 0.15 - k * 0.04, m=dark, bev=0)
    bx(r, 0.004, 0.025, H - 0.1, y=-D / 2 - 0.02, z=0.05, m=dark, bev=0)
    for sx in (-1, 1):
        bx(r, 0.03, 0.04, 0.18, x=sx * 0.05, y=-D / 2 - 0.035, z=0.9, m=CHROME(), bev=0.006)
    cy(r, 0.022, 0.02, x=0.0, y=-D / 2 - 0.02, z=1.05, m=BRASS())
    bx(r, 0.14, 0.008, 0.08, x=-W / 4, y=-D / 2 - 0.02, z=1.5, m=pm((0.65, 0.5, 0.05), 0, 0.5), bev=0)


@prop('coat_rack', 'Coat rack', 'furniture', 'coat rack stand hat hall hooks', 'urban horror', elev=8, solid=False,
      cat='home:Coat racks')
def b_coat_rack(r):
    wood = WOOD_D()
    for k in range(4):
        a = R(k * 90 + 45)
        rd(r, (0, 0, 0.3), (math.cos(a) * 0.28, math.sin(a) * 0.28, 0.02), 0.025, wood)
    cy(r, 0.03, 1.75, z=0.0, m=wood, r2=0.025)
    bl(r, 0.045, 0, 0, 1.78, m=wood)
    for k in range(4):
        a = R(k * 90)
        rd(r, (0, 0, 1.6), (math.cos(a) * 0.2, math.sin(a) * 0.2, 1.72), 0.018, wood)
    coat = CLOTH((0.25, 0.2, 0.13))
    c = E(r, -0.16, -0.02, 1.68)
    bx(c, 0.34, 0.16, 0.75, z=-0.75, m=coat, rot=(0, 4, 0), bev=0.06)
    bx(c, 0.18, 0.18, 0.12, z=-0.12, m=coat, bev=0.04)
    for sx in (-1, 1):
        bx(c, 0.1, 0.12, 0.6, x=sx * 0.2, z=-0.72, m=coat, rot=(0, sx * -6, 0), bev=0.04)
    h = E(r, 0.18, 0.0, 1.71, ry=-20)
    cy(h, 0.17, 0.015, m=pm((0.05, 0.05, 0.06), 0, 0.8))
    cy(h, 0.1, 0.12, z=0.015, m=pm((0.05, 0.05, 0.06), 0, 0.8), r2=0.095)
    cy(h, 0.102, 0.03, z=0.02, m=pm((0.2, 0.03, 0.02), 0, 0.8))


@prop('display_shelves', 'Shop shelves', 'furniture', 'shelves shop store supermarket display products gondola', 'urban horror survival', turn=12, elev=10,
      cat='home:Display shelves;urb:Store displays')
def b_display_shelves(r):
    steel, dark = pm((0.55, 0.55, 0.52), 0.4, 0.45), STEEL_D()
    W, D, H = 1.3, 0.55, 1.55
    bx(r, W, 0.04, H, y=0.0, m=steel)
    for sx in (-1, 1):
        bx(r, 0.04, D, H, x=sx * (W / 2 - 0.02), y=-D / 2 + 0.02, m=dark)
    rnd = random.Random(7)
    cols = [(0.6, 0.06, 0.03), (0.05, 0.2, 0.5), (0.7, 0.5, 0.05), (0.08, 0.35, 0.1), (0.7, 0.68, 0.6), (0.45, 0.1, 0.35)]
    for k in range(4):
        z = 0.12 + k * 0.36
        bx(r, W - 0.06, D - 0.04, 0.03, y=-D / 2 + 0.02, z=z, m=steel)
        bx(r, W - 0.06, 0.02, 0.05, y=-D + 0.05, z=z - 0.01, m=pm((0.7, 0.7, 0.66), 0, 0.5), bev=0)
        x = -W / 2 + 0.07
        while x < W / 2 - 0.12:
            kind = rnd.random()
            c = pm(rnd.choice(cols), 0.1, 0.5)
            if kind < 0.45:
                w, h = rnd.uniform(0.1, 0.16), rnd.uniform(0.16, 0.26)
                bx(r, w - 0.01, 0.2, h, x=x + w / 2, y=-D / 2 + 0.06, z=z + 0.03, m=c, bev=0.006)
            elif kind < 0.8:
                w, h = 0.09, rnd.choice((0.12, 0.13))
                for j in range(2):
                    cy(r, 0.04, h, x=x + w / 2, y=-D / 2 + 0.0 + j * 0.1, z=z + 0.03, m=c)
            else:
                w, h = 0.08, 0.26
                cy(r, 0.035, h - 0.06, x=x + w / 2, y=-D / 2 + 0.03, z=z + 0.03, m=c)
                cy(r, 0.015, 0.06, x=x + w / 2, y=-D / 2 + 0.03, z=z + 0.03 + h - 0.06, m=c, r2=0.012)
            x += w + 0.01
    bx(r, W + 0.02, D, 0.12, y=-D / 2 + 0.02, m=dark)


@prop('cafe_table', 'Cafe table and chairs', 'furniture', 'table restaurant cafe bistro chairs dining tablecloth', 'urban horror', turn=10, elev=14,
      cat='home:Restaurant tables')
def b_cafe_table(r):
    cloth, iron = CLOTH((0.62, 0.62, 0.58)), pm((0.03, 0.03, 0.03), 0.6, 0.45)
    cy(r, 0.22, 0.03, m=iron, seg=24)
    cy(r, 0.035, 0.72, m=iron)
    cy(r, 0.42, 0.04, z=0.72, m=WOOD(), seg=32)
    tb(r, 0.47, 0.43, 0.01, 0.22, z=0.54, m=cloth, seg=32)
    cy(r, 0.43, 0.012, z=0.76, m=cloth, seg=32)
    cy(r, 0.035, 0.12, x=0.1, y=-0.05, z=0.77, m=glass((0.6, 0.7, 0.7), 0.5))
    cy(r, 0.08, 0.01, x=-0.15, y=0.05, z=0.772, m=WHITE())
    for sx in (-1, 1):
        c = E(r, sx * 0.62, 0.08, 0, rz=sx * 90 + 180)
        chair(c, pm((0.08, 0.04, 0.02), 0, 0.5), iron, back='panel')


@prop('picnic_table', 'Picnic table', 'urban', 'picnic table bench park camp outdoor wood', 'urban survival', tiles=2, size=2.0, turn=22, elev=16,
      cat='urb:Picnic benches;urb:Outdoor tables')
def b_picnic_table(r):
    wood, dark = WOOD_L(), WOOD()
    L = 1.8
    for k in range(4):
        bx(r, L, 0.17, 0.04, y=-0.27 + k * 0.18, z=0.74, m=wood, bev=0.006)
    for sy in (-1, 1):
        for k in range(2):
            bx(r, L, 0.15, 0.04, y=sy * (0.6 + k * 0.16), z=0.44, m=wood, bev=0.006)
    for sx in (-1, 1):
        x = sx * (L / 2 - 0.3)
        for sy in (-1, 1):
            rd(r, (x, sy * 0.1, 0.74), (x, sy * 0.75, 0.0), 0.035, dark)
        bx(r, 0.07, 1.6, 0.07, x=x, z=0.37, m=dark)
        bx(r, 0.07, 0.7, 0.07, x=x, z=0.67, m=dark)


# --------------------------------------------------------------------- home and office

@prop('tv_flat', 'Flat-screen television', 'home', 'television tv screen living_room media cabinet', 'urban', turn=14, elev=10,
      cat='home:Televisions')
def b_tv_flat(r):
    cab, dark = WOOD_D(), BLACK()
    bx(r, 1.3, 0.42, 0.45, m=cab, bev=0.01)
    for sx in (-1, 1):
        bx(r, 0.6, 0.02, 0.32, x=sx * 0.32, y=-0.215, z=0.06, m=WOOD(), bev=0.006)
    bx(r, 0.3, 0.2, 0.025, z=0.45, m=dark)
    bx(r, 0.05, 0.05, 0.12, z=0.47, m=dark)
    bx(r, 1.15, 0.06, 0.68, z=0.56, m=dark, bev=0.01)
    bx(r, 1.09, 0.01, 0.62, y=-0.031, z=0.59, m=SCREEN((0.12, 0.25, 0.5), 1.6), bev=0)
    for k, (x, z, w, h, c) in enumerate(((-0.3, 0.95, 0.4, 0.18, (0.3, 0.55, 0.9)), (0.2, 0.7, 0.55, 0.18, (0.2, 0.5, 0.15)), (0.25, 0.95, 0.15, 0.12, (0.95, 0.85, 0.4)))):
        bx(r, w, 0.01, h, x=x, y=-0.037, z=z, m=SCREEN(c, 1.5), bev=0)
    bx(r, 0.3, 0.16, 0.08, x=0.35, z=0.45, m=dark, bev=0.01)


def crt(p, case, screen_m, w=0.6, h=0.5, d=0.5):
    """A CRT television facing -Y, its bottom at 0."""
    bx(p, w, d * 0.45, h, y=-d * 0.27, m=case, bev=0.03)
    M.flat(M.cyl(p, w * 0.52, d * 0.6, (0, d * 0.2, h * 0.5), (0, 45, 0), case, r2=w * 0.25, seg=4, axis='Y', name='hood'))
    bx(p, w * 0.72, 0.02, h * 0.76, x=-w * 0.08, y=-d * 0.5, z=h * 0.12, m=screen_m, bev=0.02)
    for k in range(3):
        cx(p, 0.022, 0.03, x=w * 0.39, y=-d * 0.5, z=h * (0.7 - k * 0.2), m=pm((0.2, 0.2, 0.2), 0.6, 0.4), axis='Y')


def static_screen(p, x0, x1, z0, z1, y, seed):
    """TV snow: little grey glowing bits on a dark screen."""
    rnd = random.Random(seed)
    for k in range(70):
        x = rnd.uniform(x0, x1)
        z = rnd.uniform(z0, z1)
        g = rnd.choice((0.3, 0.55, 0.8, 1.0))
        bx(p, 0.03, 0.006, 0.018, x=x, y=y, z=z, m=gm((g, g, g * 1.05), 1.5 + g * 2), bev=0)


@prop('tv_crt', 'Old television', 'horror', 'television tv old crt static antenna', 'horror urban survival', turn=18, elev=10,
      cat='hor:Old televisions')
def b_tv_crt(r):
    case = pm((0.22, 0.12, 0.06), 0.0, 0.5)
    for sx in (-1, 1):
        for sy in (-1, 1):
            rd(r, (sx * 0.25, sy * 0.15, 0.3), (sx * 0.3, sy * 0.2, 0.0), 0.02, WOOD_D())
    bx(r, 0.66, 0.46, 0.04, z=0.3, m=WOOD_D())
    t = E(r, 0, 0, 0.34)
    crt(t, case, pm((0.06, 0.07, 0.07), 0, 0.2), 0.62, 0.5, 0.48)
    static_screen(t, -0.25, 0.12, 0.1, 0.42, -0.255, 3)
    for sx in (-1, 1):
        rd(t, (0, 0.05, 0.5), (sx * 0.22, 0.1, 0.9), 0.008, CHROME())
    bl(t, 0.04, 0, 0.05, 0.51, m=BLACK())


@prop('tv_broken', 'Broken television', 'horror', 'television tv broken smashed crt wreck', 'horror survival urban', turn=-24, elev=16, solid=False,
      cat='hor:Broken televisions')
def b_tv_broken(r):
    case = pm((0.12, 0.11, 0.1), 0.0, 0.55)
    t = E(r, 0, 0, 0.0, rx=-8, rz=0)
    crt(t, case, pm((0.01, 0.01, 0.01), 0, 0.9), 0.6, 0.5, 0.48)
    shard = glass((0.5, 0.6, 0.6), 0.6)
    rnd = random.Random(4)
    for k in range(7):
        a = k / 7 * math.tau
        pts = [(math.cos(a) * 0.2, math.sin(a) * 0.17), (math.cos(a + 0.4) * 0.2, math.sin(a + 0.4) * 0.17), (math.cos(a + 0.2) * 0.07, math.sin(a + 0.2) * 0.06)]
        plate(t, [(x - 0.05, z + 0.26) for x, z in pts], 0.004, y=-0.24, m=shard)
    for k in range(6):
        slab(r, ngon(3, rnd.uniform(0.03, 0.06), rnd.random() * 6), 0.004, x=rnd.uniform(-0.4, 0.4), y=rnd.uniform(-0.45, -0.25), m=shard)
    rd(r, (0.25, 0.1, 0.05), (0.55, -0.2, 0.0), 0.01, BLACK())


@prop('computer_pc', 'Desktop computer', 'home', 'computer pc monitor keyboard tower office', 'urban horror scifi', size=0.5, turn=-12, elev=16, solid=False,
      cat='home:Computers')
def b_computer_pc(r):
    case, dark = pm((0.4, 0.38, 0.34), 0.1, 0.5), BLACK()
    bx(r, 0.2, 0.45, 0.42, x=0.38, y=0.05, m=case, bev=0.01)
    bx(r, 0.16, 0.01, 0.04, x=0.38, y=-0.18, z=0.33, m=dark, bev=0)
    bx(r, 0.02, 0.01, 0.01, x=0.42, y=-0.18, z=0.08, m=gm((0.2, 1.0, 0.3), 5), bev=0)
    bx(r, 0.22, 0.16, 0.02, x=-0.08, y=0.1, m=dark)
    bx(r, 0.05, 0.05, 0.2, x=-0.08, y=0.12, z=0.02, m=dark)
    bx(r, 0.55, 0.04, 0.34, x=-0.08, y=0.1, z=0.16, m=dark, bev=0.01)
    bx(r, 0.51, 0.01, 0.3, x=-0.08, y=0.078, z=0.18, m=SCREEN((0.2, 0.45, 0.85), 1.6), bev=0)
    bx(r, 0.3, 0.01, 0.04, x=-0.15, y=0.07, z=0.4, m=SCREEN((0.9, 0.9, 0.9), 2.0), bev=0)
    keyboard(E(r, -0.08, -0.2, 0))
    bx(r, 0.06, 0.1, 0.03, x=0.22, y=-0.2, m=dark, bev=0.012)


def keyboard(p):
    bx(p, 0.45, 0.16, 0.025, m=pm((0.08, 0.08, 0.09), 0, 0.5), rot=(5, 0, 0), bev=0.006)
    for j in range(4):
        bx(p, 0.41, 0.025, 0.012, y=-0.055 + j * 0.035, z=0.022 + j * 0.003, m=pm((0.25, 0.25, 0.26), 0, 0.5), bev=0)


@prop('keyboard', 'Keyboard', 'home', 'keyboard computer office typing', 'urban scifi', size=0.5, elev=34, solid=False,
      cat='home:Keyboards')
def b_keyboard(r):
    k = E(r, rz=8)
    bx(k, 0.46, 0.17, 0.03, m=pm((0.45, 0.43, 0.38), 0, 0.5), bev=0.008)
    for j in range(5):
        for i in range(14):
            bx(k, 0.024, 0.024, 0.012, x=-0.2 + i * 0.03, y=-0.06 + j * 0.03, z=0.03, m=pm((0.2, 0.2, 0.2), 0, 0.5) if (i + j * 3) % 7 else WHITE(), bev=0.003)
    bx(k, 0.2, 0.024, 0.012, x=-0.02, y=-0.09, z=0.03, m=WHITE(), bev=0.003)
    rd(r, (0.0, 0.1, 0.01), (0.15, 0.3, 0.01), 0.006, BLACK())


@prop('printer', 'Printer', 'home', 'printer office paper laser', 'urban', size=0.5, turn=-20, elev=18, solid=False,
      cat='home:Printers')
def b_printer(r):
    case, dark = pm((0.55, 0.54, 0.5), 0.0, 0.5), pm((0.12, 0.12, 0.13), 0, 0.5)
    bx(r, 0.42, 0.4, 0.22, m=case, bev=0.015)
    bx(r, 0.36, 0.3, 0.04, y=0.02, z=0.22, m=dark, rot=(4, 0, 0), bev=0.01)
    bx(r, 0.3, 0.12, 0.012, y=-0.24, z=0.08, m=dark, bev=0.003)
    bx(r, 0.21, 0.15, 0.008, y=-0.24, z=0.09, m=PAPER(), bev=0)
    bx(r, 0.1, 0.01, 0.05, x=0.12, y=-0.2, z=0.14, m=dark, bev=0)
    bx(r, 0.02, 0.01, 0.01, x=0.15, y=-0.205, z=0.17, m=gm((0.2, 1.0, 0.3), 5), bev=0)


@prop('copier', 'Office copier', 'home', 'copier photocopier office machine', 'urban horror', turn=-18, elev=12,
      cat='home:Copiers')
def b_copier(r):
    case, dark = pm((0.5, 0.49, 0.46), 0.0, 0.5), pm((0.12, 0.12, 0.13), 0, 0.5)
    bx(r, 0.62, 0.62, 0.85, m=case, bev=0.015)
    for k in range(3):
        bx(r, 0.56, 0.02, 0.2, y=-0.315, z=0.06 + k * 0.24, m=case, bev=0.006)
        bx(r, 0.18, 0.03, 0.03, y=-0.33, z=0.2 + k * 0.24, m=dark, bev=0.006)
    bx(r, 0.62, 0.6, 0.18, z=0.85, m=case, bev=0.015)
    bx(r, 0.6, 0.52, 0.05, y=0.02, z=1.03, m=dark, bev=0.01)
    bx(r, 0.25, 0.12, 0.05, x=0.15, y=-0.32, z=0.98, m=dark, rot=(20, 0, 0), bev=0.01)
    bx(r, 0.12, 0.01, 0.05, x=0.12, y=-0.36, z=1.0, m=SCREEN((0.3, 0.8, 0.4), 2.0), rot=(20, 0, 0), bev=0)
    bx(r, 0.3, 0.25, 0.01, x=-0.4, z=0.88, m=dark, bev=0)
    bx(r, 0.21, 0.25, 0.006, x=-0.4, z=0.9, m=PAPER(), bev=0)


@prop('phone_desk', 'Desk telephone', 'home', 'phone telephone desk office landline', 'urban horror', size=0.5, turn=-15, elev=22, solid=False,
      cat='home:Phones')
def b_phone_desk(r):
    phone(E(r, s=1.3))
    rd(r, (0.12, 0.05, 0.05), (0.3, 0.2, 0.0), 0.008, BLACK())


@prop('clock_wall', 'Wall clock', 'home', 'clock wall time office school kitchen', 'urban horror', size=0.5, mount='wall',
      cat='home:Clocks')
def b_clock_wall(r):
    e = E(r, rx=90)
    cy(e, 0.18, 0.05, m=pm((0.05, 0.05, 0.05), 0.3, 0.4), seg=36)
    cy(e, 0.16, 0.052, m=WHITE(), seg=36)
    for k in range(12):
        a = R(k * 30)
        bc(r, 0.012, 0.01, 0.035 if k % 3 else 0.05, x=math.sin(a) * 0.13, y=-0.055, z=math.cos(a) * 0.13, m=BLACK(), rot=(0, -k * 30, 0), bev=0)
    bc(r, 0.016, 0.01, 0.09, x=0.03, y=-0.06, z=0.025, m=BLACK(), rot=(0, 55, 0), bev=0)
    bc(r, 0.012, 0.01, 0.13, x=-0.025, y=-0.062, z=0.055, m=BLACK(), rot=(0, -25, 0), bev=0)
    bc(r, 0.006, 0.01, 0.12, x=0.02, y=-0.064, z=-0.05, m=pm((0.7, 0.05, 0.03)), rot=(0, 160, 0), bev=0)


@prop('fridge', 'Refrigerator', 'home', 'fridge refrigerator kitchen appliance', 'urban horror survival', turn=-18, elev=10,
      cat='home:Refrigerators')
def b_fridge(r):
    body, dark = pm((0.62, 0.62, 0.6), 0.1, 0.35), STEEL()
    W, D, H = 0.7, 0.68, 1.8
    bx(r, W, D, H, m=body, bev=0.03)
    bx(r, W - 0.02, 0.02, 0.012, y=-D / 2 - 0.005, z=1.22, m=pm((0.2, 0.2, 0.2), 0, 0.5), bev=0)
    for z0, h in ((0.05, 0.4), (1.3, 0.35)):
        bx(r, 0.035, 0.05, h, x=-W / 2 + 0.07, y=-D / 2 - 0.035, z=z0 + 0.3 if h < 0.4 else 0.75, m=dark, bev=0.01)
    bx(r, W - 0.04, 0.02, 0.06, y=-D / 2, z=0.02, m=pm((0.1, 0.1, 0.1), 0, 0.5), bev=0)
    for k, (x, z, c) in enumerate(((0.1, 1.5, (0.7, 0.1, 0.05)), (0.2, 1.0, (0.1, 0.3, 0.7)), (-0.05, 0.85, (0.8, 0.7, 0.1)))):
        bx(r, 0.04, 0.015, 0.04, x=x, y=-D / 2 - 0.01, z=z, m=pm(c), bev=0.005)
    bx(r, 0.15, 0.006, 0.2, x=0.12, y=-D / 2 - 0.005, z=0.95, m=PAPER(), rot=(0, 6, 0), bev=0)


@prop('microwave', 'Microwave oven', 'home', 'microwave oven kitchen appliance', 'urban', size=0.5, turn=-16, elev=16, solid=False,
      cat='home:Microwaves')
def b_microwave(r):
    body, dark = pm((0.55, 0.55, 0.53), 0.2, 0.4), pm((0.04, 0.04, 0.045), 0.2, 0.3)
    bx(r, 0.52, 0.4, 0.3, m=body, bev=0.012)
    bx(r, 0.36, 0.02, 0.26, x=-0.07, y=-0.2, z=0.02, m=dark, bev=0.008)
    bx(r, 0.26, 0.01, 0.17, x=-0.08, y=-0.212, z=0.065, m=glass((0.5, 0.45, 0.3), 0.6, (0.6, 0.5, 0.25), 0.6), bev=0)
    bx(r, 0.11, 0.015, 0.26, x=0.19, y=-0.2, z=0.02, m=pm((0.15, 0.15, 0.16)), bev=0.006)
    bx(r, 0.08, 0.01, 0.03, x=0.19, y=-0.21, z=0.22, m=SCREEN((0.3, 1.0, 0.5), 3), bev=0)
    for i in range(3):
        for j in range(3):
            bx(r, 0.02, 0.01, 0.015, x=0.165 + i * 0.025, y=-0.21, z=0.08 + j * 0.03, m=WHITE(), bev=0)
    bx(r, 0.02, 0.03, 0.18, x=0.1, y=-0.22, z=0.06, m=pm((0.25, 0.25, 0.25)), bev=0.005)


@prop('stove', 'Kitchen stove', 'home', 'stove oven cooker range kitchen appliance', 'urban horror survival', turn=-18, elev=16,
      cat='home:Ovens')
def b_stove(r):
    body, dark, steel = pm((0.6, 0.6, 0.58), 0.1, 0.35), pm((0.03, 0.03, 0.035), 0.3, 0.4), STEEL()
    W, D, H = 0.76, 0.65, 0.9
    bx(r, W, D, H, m=body, bev=0.012)
    bx(r, W, D, 0.02, z=H, m=dark, bev=0.004)
    bx(r, W, 0.08, 0.2, y=D / 2 - 0.04, z=H, m=body, bev=0.01)
    for i in range(4):
        x, y = (-0.18, 0.18)[i % 2], (-0.12, 0.13)[i // 2]
        tor(r, 0.08, 0.012, x, y, H + 0.025, m=steel, seg=20)
        cy(r, 0.03, 0.01, x=x, y=y, z=H + 0.02, m=steel)
    for i in range(4):
        cx(r, 0.025, 0.03, x=-0.27 + i * 0.18, y=D / 2 - 0.085, z=H + 0.1, m=dark, axis='Y')
    bx(r, W - 0.08, 0.02, 0.5, y=-D / 2 - 0.005, z=0.18, m=body, bev=0.01)
    bx(r, W - 0.3, 0.01, 0.24, y=-D / 2 - 0.016, z=0.3, m=pm((0.05, 0.04, 0.03), 0.2, 0.15), bev=0)
    rd(r, (-0.3, -D / 2 - 0.05, 0.62), (0.3, -D / 2 - 0.05, 0.62), 0.014, steel)
    bx(r, W - 0.08, 0.02, 0.1, y=-D / 2 - 0.005, z=0.04, m=dark, bev=0.006)
    cy(r, 0.12, 0.13, x=-0.18, y=-0.12, z=H + 0.03, m=steel, seg=24)
    rd(r, (-0.06, -0.12, H + 0.14), (0.12, -0.15, H + 0.15), 0.012, BLACK())


@prop('sink_kitchen', 'Kitchen sink', 'home', 'sink kitchen tap faucet cabinet basin', 'urban horror', turn=-14, elev=16,
      cat='home:Sinks')
def b_sink_kitchen(r):
    cab, top, steel = pm((0.45, 0.42, 0.35), 0.0, 0.5), pm((0.2, 0.2, 0.2), 0.1, 0.3), STEEL()
    W, D, H = 1.0, 0.6, 0.9
    bx(r, W, D, H - 0.04, m=cab, bev=0.01)
    bx(r, W + 0.02, D + 0.02, 0.04, z=H - 0.04, m=top, bev=0.006)
    for sx in (-1, 1):
        bx(r, W / 2 - 0.04, 0.02, H - 0.2, x=sx * W / 4, y=-D / 2 - 0.005, z=0.08, m=cab, bev=0.008)
        bx(r, 0.02, 0.03, 0.1, x=sx * 0.06, y=-D / 2 - 0.02, z=0.65, m=CHROME(), bev=0.005)
    bx(r, 0.62, 0.42, 0.012, y=-0.02, z=H, m=steel, bev=0.004)
    bx(r, 0.52, 0.34, 0.004, y=-0.02, z=H + 0.012, m=pm((0.05, 0.05, 0.05), 0.6, 0.3), bev=0)
    cy(r, 0.02, 0.25, y=0.22, z=H, m=CHROME())
    rd(r, (0, 0.22, H + 0.25), (0, 0.06, H + 0.22), 0.016, CHROME())
    cx(r, 0.018, 0.12, y=0.22, z=H + 0.12, m=CHROME())
    bx(r, W + 0.02, 0.03, 0.4, y=D / 2 - 0.0, z=H, m=pm((0.6, 0.62, 0.6), 0, 0.3), bev=0.004)


@prop('toilet', 'Toilet', 'home', 'toilet wc bathroom restroom lavatory', 'urban horror', turn=-22, elev=16,
      cat='home:Toilets')
def b_toilet(r):
    china = pm((0.75, 0.75, 0.72), 0.0, 0.2)
    cy(r, 0.13, 0.3, y=-0.05, m=china, r2=0.18, seg=24)
    bl(r, 0.2, 0, -0.12, 0.33, m=china, s=(0.95, 1.25, 0.3))
    tor(r, 0.15, 0.025, 0, -0.12, 0.4, m=china, seg=24)
    bx(r, 0.38, 0.18, 0.4, y=0.2, z=0.38, m=china, bev=0.02)
    bx(r, 0.4, 0.2, 0.03, y=0.2, z=0.78, m=china, bev=0.01)
    bx(r, 0.36, 0.04, 0.38, y=0.06, z=0.42, m=china, rot=(-8, 0, 0), bev=0.02)
    bx(r, 0.05, 0.03, 0.02, x=-0.12, y=0.1, z=0.72, m=CHROME(), bev=0.005)


@prop('bathtub', 'Bathtub', 'home', 'bathtub bath tub bathroom clawfoot', 'urban horror', views=5, elev=18,
      cat='home:Bathtubs')
def b_bathtub(r):
    china, foot = pm((0.72, 0.72, 0.7), 0.0, 0.25), BRASS()
    L, W = 1.65, 0.75
    tb_ = M.tube(r, 0.5, 0.5, 0.05, 0.5, (0, 0, 0.42), m=china, seg=36, name='tub')
    tb_.scale = (L / 1.0, W / 1.0, 1.0)
    bl(r, 0.5, 0, 0, 0.32, m=china, s=(L / 1.02, W / 1.02, 0.3))
    tor(r, 0.5, 0.03, 0, 0, 0.67, m=china, seg=36).scale = (L, W, 1.0)
    cy(r, 0.48, 0.01, z=0.55, m=glass((0.4, 0.5, 0.5), 0.5)).scale = (L, W, 1.0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bl(r, 0.06, sx * 0.6, sy * 0.25, 0.08, m=foot, s=(1, 1, 1.4))
    cy(r, 0.02, 0.2, x=-L / 2 + 0.06, z=0.62, m=CHROME())
    rd(r, (-L / 2 + 0.06, 0, 0.82), (-L / 2 + 0.2, 0, 0.78), 0.02, CHROME())


@prop('shower', 'Shower cubicle', 'home', 'shower cubicle bathroom glass', 'urban horror', turn=-20, elev=10,
      cat='home:Showers')
def b_shower(r):
    tray, frame, pane = WHITE(), CHROME(), glass((0.55, 0.65, 0.7), 0.3)
    S, H = 0.9, 1.88
    bx(r, S, S, 0.12, m=tray, bev=0.02)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.03, 0.03, H - 0.12, x=sx * (S / 2 - 0.015), y=sy * (S / 2 - 0.015), z=0.12, m=frame, bev=0)
    for (x, y, w, d) in ((0, -S / 2 + 0.015, S - 0.04, 0.01), (-S / 2 + 0.015, 0, 0.01, S - 0.04)):
        bx(r, w, d, H - 0.2, x=x, y=y, z=0.14, m=pane, bev=0)
    bx(r, S, 0.03, H - 0.12, y=S / 2 - 0.015, z=0.12, m=pm((0.55, 0.58, 0.56), 0, 0.3), bev=0)
    bx(r, 0.03, S, H - 0.12, x=S / 2 - 0.015, z=0.12, m=pm((0.55, 0.58, 0.56), 0, 0.3), bev=0)
    for sy in (-1, 1):
        bx(r, S, 0.04, 0.04, y=sy * (S / 2 - 0.02), z=H - 0.04, m=frame, bev=0)
    rd(r, (0.1, S / 2 - 0.05, 1.8), (0.1, S / 2 - 0.25, 1.85), 0.016, frame)
    cy(r, 0.07, 0.03, x=0.1, y=S / 2 - 0.28, z=1.82, m=frame, r2=0.05)
    cx(r, 0.03, 0.08, x=0.1, y=S / 2 - 0.05, z=1.1, m=frame, axis='Y')


@prop('mirror_wall', 'Wall mirror', 'home', 'mirror wall bathroom glass frame', 'urban horror', size=0.5, mount='wall',
      cat='home:Mirrors')
def b_mirror_wall(r):
    frame = pm((0.5, 0.38, 0.14), 0.8, 0.35)
    bc(r, 0.52, 0.04, 0.72, y=-0.02, m=frame, bev=0.012)
    bc(r, 0.44, 0.01, 0.64, y=-0.042, m=pm((0.42, 0.5, 0.55), 1.0, 0.05), bev=0)
    for k in range(3):
        bc(r, 0.06, 0.008, 0.5, x=-0.1 + k * 0.08, y=-0.048, z=0.0, m=pm((0.7, 0.78, 0.82), 1.0, 0.05), rot=(0, 25, 0), bev=0)


@prop('curtains', 'Curtained window', 'home', 'curtains drapes window wall fabric', 'urban horror', mount='wall', size=1.0,
      cat='home:Curtains')
def b_curtains(r):
    fabric, rod_m = CLOTH((0.3, 0.06, 0.06)), BRASS()
    bc(r, 0.9, 0.04, 1.1, y=-0.02, m=pm((0.03, 0.04, 0.07), 0, 0.2), bev=0)
    bc(r, 0.05, 0.03, 1.1, y=-0.045, m=WHITE(), bev=0)
    bc(r, 0.9, 0.03, 0.05, y=-0.045, m=WHITE(), bev=0)
    cx(r, 0.02, 1.4, y=-0.12, z=0.62, m=rod_m)
    for sx in (-1, 1):
        bl(r, 0.035, sx * 0.71, -0.12, 0.62, m=rod_m)
        for k in range(5):
            x = sx * (0.42 + k * 0.06)
            cy(r, 0.04, 1.35, x=x, y=-0.12 + (k % 2) * 0.02, z=-0.75, m=fabric, r2=0.035 - k * 0.002, seg=10)
        cx(r, 0.025, 0.4, x=sx * 0.5, y=-0.16, z=-0.15, m=rod_m)


@prop('blinds', 'Window blinds', 'home', 'blinds window venetian office wall slats', 'urban horror', mount='wall', size=1.0,
      cat='home:Blinds')
def b_blinds(r):
    slat, light, frame = pm((0.36, 0.34, 0.3), 0.1, 0.6), gm((0.85, 0.9, 1.0), 2.5), pm((0.25, 0.25, 0.26), 0.2, 0.5)
    bc(r, 0.9, 0.02, 1.1, y=-0.01, m=light, bev=0)
    for sx in (-1, 1):
        bc(r, 0.06, 0.05, 1.24, x=sx * 0.5, y=-0.03, m=frame, bev=0.006)
    bc(r, 1.06, 0.05, 0.06, y=-0.03, z=-0.6, m=frame, bev=0.006)
    bc(r, 0.98, 0.07, 0.07, y=-0.045, z=0.58, m=frame, bev=0.01)
    for k in range(16):
        bc(r, 0.94, 0.05, 0.035, y=-0.06, z=0.5 - k * 0.064, m=slat, rot=(35, 0, 0), bev=0)
    bc(r, 0.96, 0.06, 0.03, y=-0.05, z=-0.58, m=slat, bev=0.005)
    rd(r, (0.4, -0.08, 0.55), (0.4, -0.08, -0.3), 0.006, slat)


@prop('carpet', 'Carpet', 'home', 'carpet rug floor runner patterned', 'urban horror fantasy', mount='floor', solid=False,
      cat='home:Carpets')
def b_carpet(r):
    red, gold, blue = CLOTH((0.3, 0.04, 0.03)), CLOTH((0.55, 0.38, 0.1)), CLOTH((0.05, 0.08, 0.2))
    bx(r, 1.3, 1.9, 0.01, m=gold, bev=0)
    bx(r, 1.2, 1.8, 0.012, m=red, bev=0)
    bx(r, 1.0, 1.6, 0.014, m=blue, bev=0)
    bx(r, 0.9, 1.5, 0.016, m=red, bev=0)
    slab(r, [(0, -0.55), (0.35, 0), (0, 0.55), (-0.35, 0)], 0.018, m=gold)
    slab(r, [(0, -0.38), (0.24, 0), (0, 0.38), (-0.24, 0)], 0.02, m=blue)
    for sx in (-1, 1):
        for sy in (-1, 1):
            slab(r, ngon(4, 0.1), 0.018, x=sx * 0.35, y=sy * 0.65, m=gold)
    for sy in (-1, 1):
        for k in range(12):
            bx(r, 0.02, 0.05, 0.008, x=-0.55 + k * 0.1, y=sy * 0.97, m=gold, bev=0)


@prop('rug', 'Round rug', 'home', 'rug round mat floor living_room', 'urban horror', mount='floor', solid=False, size=1.0,
      cat='home:Rugs')
def b_rug(r):
    for k, c in enumerate(((0.35, 0.28, 0.16), (0.12, 0.2, 0.1), (0.4, 0.32, 0.18), (0.25, 0.08, 0.05), (0.4, 0.32, 0.18))):
        cy(r, 0.85 - k * 0.17, 0.01 + k * 0.002, m=CLOTH(c), seg=40)


@prop('painting', 'Framed painting', 'home', 'painting picture art frame landscape wall', 'urban horror fantasy', size=0.5, mount='wall',
      cat='home:Paintings')
def b_painting(r):
    frame = pm((0.4, 0.26, 0.08), 0.7, 0.4)
    W, H = 0.9, 0.7
    bc(r, W, 0.05, H, y=-0.025, m=frame, bev=0.02)
    bc(r, W - 0.1, 0.01, H - 0.1, y=-0.052, m=pm((0.35, 0.5, 0.65), 0, 0.8), bev=0)
    bc(r, W - 0.1, 0.012, 0.2, y=-0.055, z=-0.15, m=pm((0.12, 0.25, 0.08), 0, 0.8), bev=0)
    plate(r, [(-0.4, -0.05), (-0.15, 0.15), (0.05, 0.0), (0.25, 0.18), (0.4, 0.02), (0.4, -0.1), (-0.4, -0.1)], 0.004, y=-0.054, m=pm((0.25, 0.3, 0.38), 0, 0.8))
    bc(r, 0.08, 0.012, 0.08, x=0.25, y=-0.058, z=0.2, m=pm((0.9, 0.75, 0.3), 0, 0.8), bev=0.03)
    cy(E(r, -0.25, -0.06, -0.22, rx=-90), 0.04, 0.004, m=pm((0.1, 0.18, 0.05), 0, 0.8))
    bc(r, 0.03, 0.01, 0.12, x=-0.25, y=-0.06, z=-0.2, m=pm((0.15, 0.08, 0.03), 0, 0.8), bev=0)
    bl(r, 0.08, -0.25, -0.06, -0.1, m=pm((0.08, 0.2, 0.05), 0, 0.8), s=(1, 0.2, 1.2))


@prop('picture_frames', 'Picture frames', 'home', 'pictures photos frames family wall', 'urban horror', size=0.5, mount='wall',
      cat='home:Picture frames')
def b_picture_frames(r):
    for k, (x, z, w, h, fr, c) in enumerate(((-0.17, 0.1, 0.26, 0.32, (0.05, 0.04, 0.03), (0.55, 0.45, 0.35)), (0.15, 0.13, 0.3, 0.24, (0.5, 0.36, 0.1), (0.3, 0.4, 0.5)),
                                             (0.1, -0.16, 0.22, 0.2, (0.6, 0.6, 0.58), (0.5, 0.5, 0.45)), (-0.16, -0.2, 0.2, 0.16, (0.25, 0.1, 0.04), (0.6, 0.55, 0.4)))):
        bc(r, w, 0.03, h, x=x, z=z, y=-0.015, m=pm(fr, 0.3, 0.4), rot=(0, (k % 2) * 4 - 2, 0), bev=0.008)
        bc(r, w - 0.06, 0.01, h - 0.06, x=x, z=z, y=-0.032, m=pm(c, 0, 0.6), rot=(0, (k % 2) * 4 - 2, 0), bev=0)
        bl(r, (w - 0.06) * 0.22, x, -0.04, z + 0.02, m=pm((0.2, 0.15, 0.1), 0, 0.6), s=(1, 0.2, 1.3))
        bc(r, (w - 0.06) * 0.5, 0.01, (h - 0.06) * 0.3, x=x, z=z - (h - 0.06) * 0.32, y=-0.04, m=pm((0.15, 0.12, 0.1), 0, 0.6), bev=0.01)


@prop('wastebasket', 'Wastepaper basket', 'home', 'bin basket waste paper office trash', 'urban horror', size=0.5, elev=18, solid=False,
      cat='home:Trash bins')
def b_wastebasket(r):
    body, dark = pm((0.32, 0.34, 0.36), 0.6, 0.4), pm((0.08, 0.08, 0.09), 0.5, 0.5)
    cy(r, 0.12, 0.32, m=body, r2=0.15, seg=28)
    for k in range(3):
        tor(r, 0.13 + k * 0.009, 0.006, z=0.08 + k * 0.08, m=dark, seg=28)
    tor(r, 0.15, 0.014, z=0.32, m=body, seg=28)
    rnd = random.Random(5)
    for k in range(5):
        bl(r, 0.05, rnd.uniform(-0.06, 0.06), rnd.uniform(-0.06, 0.06), 0.3 + rnd.uniform(0, 0.05), m=PAPER(), s=(1, 0.9, 0.8))
    bx(r, 0.18, 0.12, 0.004, x=0.2, y=-0.12, m=PAPER(), rot=(0, 0, 30), bev=0)


@prop('paper_stack', 'Stack of paperwork', 'home', 'paperwork papers stack office files documents', 'urban horror', size=0.5, turn=10, elev=22, solid=False,
      cat='home:Paperwork')
def b_paper_stack(r):
    rnd = random.Random(2)
    z = 0
    for k in range(9):
        t = rnd.uniform(0.02, 0.05)
        c = (0.72, 0.71, 0.65) if k % 3 else (0.6, 0.55, 0.35)
        bx(r, 0.24, 0.31, t, x=rnd.uniform(-0.02, 0.02), y=rnd.uniform(-0.02, 0.02), z=z, m=pm(c, 0, 0.8), rot=(0, 0, rnd.uniform(-8, 8)), bev=0.003)
        z += t
    for k in range(2):
        bx(r, 0.28, 0.32, 0.05, x=0.32, y=0.02 + k * 0.03, z=k * 0.05, m=pm([(0.1, 0.15, 0.35), (0.35, 0.05, 0.04)][k], 0, 0.6), rot=(0, 0, 20 + k * 6), bev=0.006)
    bx(r, 0.21, 0.29, 0.004, x=-0.3, y=-0.1, m=PAPER(), rot=(0, 0, -30), bev=0)


@prop('folder_box', 'Box of files', 'home', 'folders files box archive office cardboard records', 'urban horror military', size=0.5, turn=-18, elev=18, solid=False,
      cat='home:Folders')
def b_folder_box(r):
    card = pm((0.45, 0.33, 0.18), 0, 0.85)
    bx(r, 0.4, 0.3, 0.26, m=card, bev=0.006)
    bx(r, 0.14, 0.008, 0.05, y=-0.152, z=0.15, m=PAPER(), bev=0)
    rnd = random.Random(3)
    cols = [(0.6, 0.45, 0.15), (0.15, 0.3, 0.55), (0.6, 0.1, 0.06), (0.55, 0.55, 0.45), (0.2, 0.45, 0.15)]
    for k in range(8):
        bx(r, 0.035, 0.26, 0.3 + rnd.uniform(-0.02, 0.04), x=-0.16 + k * 0.045, z=0.02, m=pm(rnd.choice(cols), 0, 0.7), rot=(0, rnd.uniform(-6, 6), 0), bev=0.003)
    bx(r, 0.3, 0.32, 0.04, x=0.38, y=-0.06, m=pm(cols[0], 0, 0.7), rot=(0, 0, 25), bev=0.004)


@prop('whiteboard', 'Whiteboard', 'home', 'whiteboard board office meeting school marker', 'urban scifi horror military', turn=-14, elev=10,
      cat='home:Whiteboards')
def b_whiteboard(r):
    frame, board = CHROME(), pm((0.8, 0.8, 0.78), 0.0, 0.25)
    for sx in (-1, 1):
        cy(r, 0.02, 1.8, x=sx * 0.68, z=0.05, m=frame)
        bx(r, 0.06, 0.6, 0.04, x=sx * 0.68, z=0.04, m=frame)
        for sy in (-1, 1):
            cx(r, 0.04, 0.03, x=sx * 0.68, y=sy * 0.27, z=0.04, m=BLACK())
    bc(r, 1.3, 0.03, 0.9, z=1.3, m=board, bev=0.005)
    bc(r, 1.34, 0.04, 0.03, z=1.76, m=frame, bev=0)
    bc(r, 1.34, 0.04, 0.03, z=0.84, m=frame, bev=0)
    bc(r, 1.1, 0.08, 0.02, y=-0.04, z=0.83, m=frame, bev=0)
    ink = [pm((0.05, 0.1, 0.4), 0, 0.6), pm((0.5, 0.05, 0.03), 0, 0.6), pm((0.05, 0.3, 0.08), 0, 0.6)]
    M.writing(r, -0.58, 1.65, 0.6, 5, 0.09, 0.025, ink[0], 5, depth=-0.016, upright=True, words=(0.05, 0.12), gap=(0.025, 0.04))
    for k in range(4):
        bc(r, 0.05 + k * 0.06, 0.004, 0.05, x=0.28, y=-0.018, z=1.15 + k * 0.08 + 0.0, m=ink[1], bev=0)
    rd(r, (0.12, -0.02, 1.1), (0.5, -0.02, 1.1), 0.008, ink[2])
    rd(r, (0.12, -0.02, 1.1), (0.12, -0.02, 1.6), 0.008, ink[2])
    for k in range(5):
        rd(r, (0.15 + k * 0.07, -0.02, 1.18 + (k % 3) * 0.1), (0.22 + k * 0.07, -0.02, 1.2 + ((k + 1) % 3) * 0.1), 0.008, ink[1])
    for k in range(2):
        cx(r, 0.01, 0.1, x=-0.3 + k * 0.15, y=-0.06, z=0.86, m=ink[k])


@prop('cash_register', 'Cash register', 'home', 'cash register till shop money checkout', 'urban horror', size=0.5, turn=-16, elev=16, solid=False,
      cat='home:Cash registers')
def b_cash_register(r):
    till(E(r, s=1.0))
    bx(r, 0.36, 0.38, 0.06, z=-0.0, m=pm((0.2, 0.2, 0.2), 0.4, 0.4), bev=0.01)


@prop('shopping_basket', 'Shopping basket', 'home', 'basket shopping shop supermarket groceries', 'urban survival', size=0.5, turn=10, elev=22, solid=False,
      cat='home:Shopping baskets')
def b_shopping_basket(r):
    red = pm((0.55, 0.04, 0.03), 0, 0.4)
    bx(r, 0.38, 0.26, 0.02, m=red, bev=0.004)
    for sy in (-1, 1):
        for k in range(4):
            bx(r, 0.42, 0.012, 0.025, y=sy * 0.14, z=0.03 + k * 0.055, m=red, bev=0)
    for sx in (-1, 1):
        for k in range(4):
            bx(r, 0.012, 0.3, 0.025, x=sx * 0.2, z=0.03 + k * 0.055, m=red, bev=0)
    for sy in (-1, 1):
        rd(r, (-0.12, sy * 0.13, 0.22), (-0.06, sy * 0.05, 0.36), 0.012, BLACK())
        rd(r, (0.12, sy * 0.13, 0.22), (0.06, sy * 0.05, 0.36), 0.012, BLACK())
        rd(r, (-0.06, sy * 0.05, 0.36), (0.06, sy * 0.05, 0.36), 0.014, BLACK())
    bx(r, 0.1, 0.07, 0.2, x=-0.1, z=0.02, m=pm((0.7, 0.6, 0.1)), bev=0.006)
    cy(r, 0.04, 0.12, x=0.08, y=0.05, z=0.02, m=pm((0.1, 0.3, 0.6)))
    bl(r, 0.045, 0.1, -0.05, 0.08, m=pm((0.6, 0.1, 0.03), 0, 0.3))


@prop('kitchen_commercial', 'Commercial kitchen station', 'home', 'kitchen commercial restaurant steel stove pots pans', 'urban horror', views=5, elev=16,
      cat='home:Kitchen equipment')
def b_kitchen_commercial(r):
    steel, dark = pm((0.45, 0.46, 0.47), 0.8, 0.35), pm((0.03, 0.03, 0.035), 0.4, 0.4)
    W, D, H = 1.5, 0.75, 0.9
    bx(r, W, D, H - 0.03, m=steel, bev=0.008)
    bx(r, W + 0.02, D + 0.02, 0.03, z=H - 0.03, m=steel, bev=0.004)
    bx(r, W - 0.1, D - 0.1, 0.02, z=0.15, m=dark)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.04, 0.04, 0.15, x=sx * (W / 2 - 0.04), y=sy * (D / 2 - 0.04), m=steel, bev=0)
    for k in range(3):
        bx(r, 0.25, 0.02, 0.4, x=-0.45 + k * 0.45, y=-D / 2 - 0.005, z=0.3, m=steel, bev=0.006)
        bx(r, 0.12, 0.03, 0.025, x=-0.45 + k * 0.45, y=-D / 2 - 0.02, z=0.62, m=dark, bev=0.006)
    for k in range(4):
        bx(r, 0.3, 0.3, 0.02, x=-0.5 + (k % 2) * 0.35, y=-0.15 + (k // 2) * 0.32, z=H, m=dark, bev=0)
    cy(r, 0.15, 0.25, x=-0.5, y=-0.15, z=H + 0.02, m=steel, seg=24)
    cy(r, 0.12, 0.06, x=-0.15, y=0.17, z=H + 0.02, m=dark, seg=24)
    rd(r, (-0.03, 0.17, H + 0.06), (0.15, 0.25, H + 0.07), 0.015, dark)
    bx(r, 0.4, 0.3, 0.04, x=0.45, z=H, m=pm((0.4, 0.25, 0.1), 0, 0.6), bev=0.006)
    bx(r, 0.18, 0.03, 0.008, x=0.45, y=-0.05, z=H + 0.04, m=CHROME(), rot=(0, 0, 20), bev=0)
    bx(r, W, 0.05, 0.05, y=D / 2 - 0.05, z=1.55, m=steel, bev=0)
    for sx in (-1, 1):
        bx(r, 0.04, 0.04, 0.65, x=sx * (W / 2 - 0.05), y=D / 2 - 0.05, z=H, m=steel, bev=0)
    for k in range(4):
        x = -0.45 + k * 0.3
        rd(r, (x, D / 2 - 0.05, 1.55), (x, D / 2 - 0.05, 1.42), 0.006, steel)
        cx(r, 0.08, 0.03, x=x, y=D / 2 - 0.05, z=1.33, m=dark if k % 2 else steel, axis='Y')


@prop('books_stack', 'Pile of books', 'home', 'books pile stack reading library old', 'urban horror fantasy', size=0.5, turn=8, elev=18, solid=False,
      cat='fan:Books')
def b_books_stack(r):
    rnd = random.Random(9)
    cols = [(0.4, 0.05, 0.03), (0.06, 0.12, 0.35), (0.08, 0.25, 0.08), (0.45, 0.33, 0.1), (0.2, 0.08, 0.03), (0.3, 0.08, 0.25)]
    z = 0
    for k in range(7):
        t = rnd.uniform(0.045, 0.075)
        w, d = rnd.uniform(0.2, 0.27), rnd.uniform(0.27, 0.33)
        b = E(r, rnd.uniform(-0.025, 0.025), 0, z, rz=rnd.uniform(-12, 12))
        bx(b, w, d, t, m=pm(cols[k % len(cols)], 0, 0.6), bev=0.005)
        bx(b, w - 0.03, 0.01, t - 0.016, y=-d / 2 - 0.001, z=0.008, m=pm((0.85, 0.82, 0.7), 0, 0.7), bev=0)
        z += t
    o = E(r, 0.36, -0.02, 0, rz=-10)
    for sx in (-1, 1):
        bx(o, 0.2, 0.28, 0.025, x=sx * 0.1, m=pm(cols[3], 0, 0.7), rot=(0, sx * -6, 0), bev=0.004)
        bx(o, 0.19, 0.26, 0.012, x=sx * 0.1, z=0.022, m=PAPER(), rot=(0, sx * -6, 0), bev=0.003)
    M.writing(o, -0.18, 0.1, 0.15, 6, 0.03, 0.008, BLACK(), 2, depth=0.037)
    M.writing(o, 0.03, 0.1, 0.15, 6, 0.03, 0.008, BLACK(), 4, depth=0.037)


@prop('desk_lamp', 'Desk lamp', 'lights', 'lamp desk light office reading angle', 'urban horror', size=0.5, turn=-30, elev=12, solid=False,
      light=L('#ffe2a8', 2),
      cat='light:Desk lamp')
def b_desk_lamp(r):
    metal, bulb = pm((0.04, 0.12, 0.06), 0.5, 0.4), gm((1.0, 0.9, 0.7), 10)
    cy(r, 0.1, 0.03, m=metal, seg=24, bev=0.006)
    rd(r, (0, 0, 0.03), (0.05, 0, 0.3), 0.012, metal)
    rd(r, (0.05, 0, 0.3), (-0.15, 0, 0.42), 0.012, metal)
    bl(r, 0.022, 0.05, 0, 0.3, m=metal)
    h = E(r, -0.15, 0, 0.42, ry=-50)
    tb(h, 0.1, 0.035, 0.008, 0.13, z=-0.13, m=metal, seg=24)
    bl(h, 0.04, 0, 0, -0.1, m=bulb)
    cy(h, 0.035, 0.04, z=-0.01, m=metal)
    lamp_light(r, -0.25, 0, 0.25, 0.4, (1.0, 0.85, 0.6))


# --------------------------------------------------------------------- painted props: helpers
# Signs and decals are painted straight at 64 x 64. Shapes are drawn 8 times larger and
# shrunk, so small pictograms keep their form; the result is hard-edged like every sprite.

def canvas(T=64):
    from PIL import Image
    return Image.new('RGBA', (T, T), (0, 0, 0, 0))


def cover(fn, box, T=64, ss=8):
    """Coverage (T x T, 0..1) of fn(d, P, s) drawn in box (x, y, w, h) sprite pixels; P(u, v) maps
    the unit box to the big canvas and s(f) turns a fraction of the box width into big pixels."""
    import numpy as np
    from PIL import Image, ImageDraw
    big = Image.new('L', (T * ss, T * ss), 0)
    d = ImageDraw.Draw(big)
    x, y, w, h = box

    def P(u, v):
        return ((x + u * w) * ss, (y + v * h) * ss)

    def s(f):
        return max(1, int(round(f * w * ss)))
    fn(d, P, s)
    return np.asarray(big.resize((T, T), Image.Resampling.BOX), dtype=float) / 255


def ink(im, mask, rgb, a=255):
    """Paint rgb where mask (bool or coverage > 0.45) is set."""
    import numpy as np
    from PIL import Image
    arr = np.array(im)
    m = mask if mask.dtype == bool else mask > 0.45
    arr[m, :3] = rgb
    arr[m, 3] = a
    im.paste(Image.fromarray(arr, 'RGBA'))
    return im


def circ(d, P, s, u, v, r, fill=255):
    (x0, y0), (x1, y1) = P(u - r, v - r * 0), P(u + r, v)
    rad = (x1 - x0) / 2
    cxp, cyp = P(u, v)
    d.ellipse([cxp - rad, cyp - rad, cxp + rad, cyp + rad], fill=fill)


def poly(d, P, pts, fill=255):
    d.polygon([P(u, v) for u, v in pts], fill=fill)


def line(d, P, s, pts, wf, fill=255):
    d.line([P(u, v) for u, v in pts], fill=fill, width=s(wf), joint='curve')
    for u, v in (pts[0], pts[-1]):
        circ(d, P, s, u, v, wf / 2, fill)


def plate_img(w, h, bg, rim=None, T=64, rnd_=1, screws=None, seed=1, wear=10, y0=None):
    """A sign plate w x h pixels centred on the canvas (or its top at y0): a light top-left edge,
    a dark bottom-right edge, an optional inner rim line, screws, a little wear."""
    from PIL import ImageDraw
    im = canvas(T)
    d = ImageDraw.Draw(im)
    x0 = (T - w) // 2
    y0 = (T - h) // 2 if y0 is None else y0
    x1, y1 = x0 + w - 1, y0 + h - 1
    d.rounded_rectangle([x0, y0, x1, y1], radius=rnd_, fill=bg)
    lt = tuple(min(255, c + 34) for c in bg)
    dk = tuple(max(0, c - 40) for c in bg)
    d.line([x0 + rnd_, y0, x1 - rnd_, y0], fill=lt)
    d.line([x0, y0 + rnd_, x0, y1 - rnd_], fill=lt)
    d.line([x0 + rnd_, y1, x1 - rnd_, y1], fill=dk)
    d.line([x1, y0 + rnd_, x1, y1 - rnd_], fill=dk)
    if rim:
        d.rounded_rectangle([x0 + 2, y0 + 2, x1 - 2, y1 - 2], radius=max(0, rnd_ - 1), outline=rim)
    if screws:
        for sx, sy in ((x0 + 2, y0 + 2), (x1 - 2, y0 + 2), (x0 + 2, y1 - 2), (x1 - 2, y1 - 2)):
            d.point((sx, sy), fill=screws)
    if wear:
        im = shade(im, seed, wear)
    return im, (x0, y0, x1, y1)


def text_c(im, cx, y, s, col, font=None, scale=1):
    draw_text(im, cx, y, s, col, font or FONT5, scale, center=True)


def fit_font(s, width):
    return FONT5 if text_width(s, FONT5) <= width else FONT3


# --------------------------------------------------------------------- pictograms (unit box)

def p_runner(d, P, s):
    circ(d, P, s, 0.62, 0.11, 0.1)
    line(d, P, s, [(0.57, 0.27), (0.44, 0.58)], 0.17)
    line(d, P, s, [(0.22, 0.28), (0.38, 0.38), (0.55, 0.3), (0.74, 0.44), (0.86, 0.33)], 0.11)
    line(d, P, s, [(0.44, 0.58), (0.66, 0.74), (0.6, 0.97)], 0.13)
    line(d, P, s, [(0.44, 0.58), (0.3, 0.79), (0.08, 0.82)], 0.13)


def p_arrow(d, P, s, left=False):
    pts = [(0.0, 0.38), (0.55, 0.38), (0.55, 0.12), (1.0, 0.5), (0.55, 0.88), (0.55, 0.62), (0.0, 0.62)]
    poly(d, P, [(1 - u, v) for u, v in pts] if left else pts)


def p_trefoil(d, P, s):
    cxp, cyp = P(0.5, 0.5)
    rr = (P(1, 0)[0] - P(0, 0)[0]) * 0.48
    for a in (-90, 30, 150):
        d.pieslice([cxp - rr, cyp - rr, cxp + rr, cyp + rr], a - 30, a + 30, fill=255)
    circ(d, P, s, 0.5, 0.5, 0.17, 0)
    circ(d, P, s, 0.5, 0.5, 0.1, 255)


def p_biohazard(d, P, s):
    for a in (-90, 30, 150):
        c, sn = math.cos(R(a)), math.sin(R(a))
        circ(d, P, s, 0.5 + c * 0.2, 0.5 + sn * 0.2, 0.27, 255)
    for a in (-90, 30, 150):
        c, sn = math.cos(R(a)), math.sin(R(a))
        circ(d, P, s, 0.5 + c * 0.27, 0.5 + sn * 0.27, 0.19, 0)
    circ(d, P, s, 0.5, 0.5, 0.075, 0)
    cxp, cyp = P(0.5, 0.5)
    rr = (P(1, 0)[0] - P(0, 0)[0]) * 0.2
    d.ellipse([cxp - rr, cyp - rr, cxp + rr, cyp + rr], outline=255, width=s(0.05))
    for a in (-30, 90, 210):
        c, sn = math.cos(R(a)), math.sin(R(a))
        circ(d, P, s, 0.5 + c * 0.21, 0.5 + sn * 0.21, 0.045, 0)


def p_bolt(d, P, s):
    poly(d, P, [(0.62, 0.0), (0.22, 0.55), (0.48, 0.55), (0.34, 1.0), (0.8, 0.4), (0.53, 0.4), (0.7, 0.0)])


def p_flame(d, P, s):
    poly(d, P, [(0.5, 0.0), (0.68, 0.3), (0.82, 0.55), (0.78, 0.82), (0.6, 1.0), (0.4, 1.0), (0.22, 0.82), (0.2, 0.55), (0.35, 0.35), (0.4, 0.55), (0.48, 0.3)])
    poly(d, P, [(0.5, 0.55), (0.62, 0.75), (0.56, 0.95), (0.44, 0.95), (0.38, 0.78)], 0)


def p_skull(d, P, s):
    circ(d, P, s, 0.5, 0.42, 0.36)
    poly(d, P, [(0.3, 0.6), (0.7, 0.6), (0.66, 0.92), (0.34, 0.92)])
    circ(d, P, s, 0.36, 0.45, 0.11, 0)
    circ(d, P, s, 0.64, 0.45, 0.11, 0)
    poly(d, P, [(0.5, 0.58), (0.45, 0.7), (0.55, 0.7)], 0)
    for u in (0.4, 0.5, 0.6):
        line(d, P, s, [(u, 0.8), (u, 0.92)], 0.04, 0)


def p_flask(d, P, s):
    poly(d, P, [(0.38, 0.0), (0.62, 0.0), (0.6, 0.38), (0.92, 0.95), (0.08, 0.95), (0.4, 0.38)])
    poly(d, P, [(0.45, 0.08), (0.55, 0.08), (0.53, 0.42), (0.78, 0.86), (0.22, 0.86), (0.47, 0.42)], 0)
    poly(d, P, [(0.3, 0.62), (0.7, 0.62), (0.78, 0.86), (0.22, 0.86)])


def p_wrench(d, P, s):
    line(d, P, s, [(0.3, 0.3), (0.82, 0.82)], 0.16)
    circ(d, P, s, 0.27, 0.27, 0.22)
    poly(d, P, [(0.18, 0.0), (0.36, 0.18), (0.18, 0.36), (0.0, 0.18)], 0)


def p_bed(d, P, s):
    poly(d, P, [(0.05, 0.3), (0.13, 0.3), (0.13, 0.62), (0.95, 0.62), (0.95, 0.85), (0.87, 0.85), (0.87, 0.75), (0.13, 0.75), (0.13, 0.85), (0.05, 0.85)])
    circ(d, P, s, 0.27, 0.5, 0.09)
    poly(d, P, [(0.4, 0.42), (0.9, 0.48), (0.9, 0.6), (0.4, 0.6)])


def p_cross(d, P, s):
    poly(d, P, [(0.35, 0.05), (0.65, 0.05), (0.65, 0.35), (0.95, 0.35), (0.95, 0.65), (0.65, 0.65), (0.65, 0.95), (0.35, 0.95), (0.35, 0.65), (0.05, 0.65), (0.05, 0.35), (0.35, 0.35)])


def p_stairs(d, P, s):
    poly(d, P, [(0.0, 1.0), (0.0, 0.8), (0.25, 0.8), (0.25, 0.6), (0.5, 0.6), (0.5, 0.4), (0.75, 0.4), (0.75, 0.2), (1.0, 0.2), (1.0, 1.0)])
    circ(d, P, s, 0.36, 0.08, 0.08)
    line(d, P, s, [(0.34, 0.2), (0.3, 0.4)], 0.1)
    line(d, P, s, [(0.3, 0.4), (0.42, 0.5)], 0.08)
    line(d, P, s, [(0.3, 0.4), (0.2, 0.55)], 0.08)


def p_lift(d, P, s):
    poly(d, P, [(0.5, 0.0), (0.85, 0.42), (0.15, 0.42)])
    poly(d, P, [(0.15, 0.58), (0.85, 0.58), (0.5, 1.0)])


def p_star(d, P, s, n=5, inner=0.4):
    pts = []
    for i in range(n * 2):
        a = -math.pi / 2 + i * math.pi / n
        rr = 0.5 if i % 2 == 0 else 0.5 * inner
        pts.append((0.5 + math.cos(a) * rr, 0.52 + math.sin(a) * rr))
    poly(d, P, pts)


def p_tri(d, P, s, inner=True):
    poly(d, P, [(0.5, 0.0), (1.0, 0.92), (0.0, 0.92)])
    if inner:
        poly(d, P, [(0.5, 0.17), (0.86, 0.83), (0.14, 0.83)], 0)


def p_rifle(d, P, s):
    poly(d, P, [(0.0, 0.45), (0.25, 0.4), (0.3, 0.35), (0.92, 0.35), (1.0, 0.4), (0.92, 0.45), (0.5, 0.45), (0.45, 0.65), (0.38, 0.65), (0.4, 0.5), (0.25, 0.55), (0.0, 0.62)])


def p_glass(d, P, s):
    poly(d, P, [(0.15, 0.0), (0.85, 0.0), (0.8, 0.35), (0.55, 0.55), (0.55, 0.85), (0.75, 0.95), (0.25, 0.95), (0.45, 0.85), (0.45, 0.55), (0.2, 0.35)])
    poly(d, P, [(0.25, 0.08), (0.75, 0.08), (0.72, 0.3), (0.28, 0.3)], 0)
    line(d, P, s, [(0.38, 0.12), (0.5, 0.22), (0.44, 0.3)], 0.05)


def p_eye(d, P, s):
    d.chord([*P(0.0, 0.1), *P(1.0, 1.1)], 200, 340, fill=255)
    d.chord([*P(0.0, -0.1), *P(1.0, 0.9)], 20, 160, fill=255)
    circ(d, P, s, 0.5, 0.5, 0.22, 0)
    circ(d, P, s, 0.5, 0.5, 0.13, 255)


def p_fist(d, P, s):
    poly(d, P, [(0.3, 0.3), (0.75, 0.3), (0.78, 0.55), (0.68, 0.62), (0.68, 1.0), (0.36, 1.0), (0.36, 0.62), (0.28, 0.55)])
    for k in range(4):
        circ(d, P, s, 0.36 + k * 0.12, 0.27, 0.075)
    poly(d, P, [(0.22, 0.38), (0.32, 0.36), (0.42, 0.5), (0.3, 0.55)])


def p_soldier(d, P, s):
    d.chord([*P(0.3, 0.0), *P(0.7, 0.36)], 180, 360, fill=255)
    poly(d, P, [(0.26, 0.16), (0.74, 0.16), (0.74, 0.2), (0.26, 0.2)])
    circ(d, P, s, 0.5, 0.28, 0.12)
    poly(d, P, [(0.18, 0.42), (0.82, 0.42), (0.9, 1.0), (0.1, 1.0)])
    line(d, P, s, [(0.25, 0.95), (0.9, 0.3)], 0.07, 0)
    line(d, P, s, [(0.3, 0.9), (0.95, 0.25)], 0.05)


def p_shield(d, P, s):
    poly(d, P, [(0.0, 0.0), (1.0, 0.0), (1.0, 0.45), (0.85, 0.75), (0.5, 1.0), (0.15, 0.75), (0.0, 0.45)])


# --------------------------------------------------------------------- signs

WHITE_I, BLACK_I = (238, 236, 228), (18, 18, 20)
YEL, RED_I, GRN, BLU = (232, 182, 22), (176, 26, 22), (24, 120, 60), (28, 66, 140)


def picto_sign(bg, fg, picto, text, tcol=None, pw=0.5, rim=None, w=50, h=56, seed=1, tfont=None):
    """A plate with a pictogram above one or two lines of text."""
    im, (x0, y0, x1, y1) = plate_img(w, h, bg, rim=rim, screws=tuple(max(0, c - 60) for c in bg), seed=seed)
    lines_ = text.split('\n') if text else []
    th = sum(font_h(tfont or fit_font(t, w - 6)) + 2 for t in lines_)
    ph = (h - 8 - th) if lines_ else h - 10
    sz = min(ph - 2, int(w * pw))
    if picto:
        mask = cover(picto, ((64 - sz) / 2, y0 + 4 + (ph - 2 - sz) / 2, sz, sz))
        ink(im, mask, fg)
    y = y1 - th - 2
    for t in lines_:
        f = tfont or fit_font(t, w - 6)
        text_c(im, 32, y, t, tcol or fg, f)
        y += font_h(f) + 2
    return im


def text_sign(bg, fg, text, w=56, h=None, rim=None, seed=1, head=None, y0=None):
    """A plate of text lines (FONT5 if it fits, else FONT3); head = (bg, fg, text) for a coloured top band."""
    from PIL import ImageDraw
    lines_ = text.split('\n')
    fonts = [fit_font(t, w - 6) for t in lines_]
    th = sum(font_h(f) + 2 for f in fonts) - 2
    hh = 0
    if head:
        hh = font_h(fit_font(head[2], w - 8)) + 5
    h = h or th + hh + 9
    im, (x0, y0_, x1, y1) = plate_img(w, h, bg, rim=rim, screws=tuple(max(0, c - 60) for c in bg), seed=seed, y0=y0)
    if head:
        d = ImageDraw.Draw(im)
        d.rectangle([x0 + 2, y0_ + 2, x1 - 2, y0_ + hh], fill=head[0])
        text_c(im, 32, y0_ + 4, head[2], head[1], fit_font(head[2], w - 8))
    y = y0_ + hh + (h - hh - th) // 2
    for t, f in zip(lines_, fonts):
        text_c(im, 32, y, t, fg, f)
        y += font_h(f) + 2
    return im


def sign(pid, name, tags, packs, cat='', size=0.5, mount='wall', light=None, notes=''):
    return prop(pid, name, 'signs', tags, packs, size=size, mount=mount, solid=False, light=light, cat=cat, notes=notes, paint=True)


@sign('sign_exit_pictogram', 'Exit sign (running figure)', 'sign exit escape running green arrow', 'horror urban military scifi boomer', cat='sign:Emergency exit')
def p_sign_exit_pictogram():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(58, 30, GRN, seed=3)
    ink(im, cover(p_runner, (x0 + 4, y0 + 4, 20, 22)), WHITE_I)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 + 26, y0 + 4, x0 + 36, y1 - 3], outline=WHITE_I)
    d.rectangle([x0 + 27, y0 + 5, x0 + 35, y1 - 4], fill=tuple(c - 30 for c in GRN))
    ink(im, cover(p_arrow, (x0 + 39, y0 + 8, 14, 14)), WHITE_I)
    return im


@sign('sign_emergency_exit', 'Emergency exit sign (lit)', 'sign exit emergency lit glowing red', 'horror urban military scifi boomer', light=L('#ff5a40', 1),
      cat='sign:Emergency exit')
def p_sign_emergency_exit():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(58, 28, (40, 40, 42), seed=4, wear=6)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 + 2, y0 + 2, x1 - 2, y1 - 2], fill=(255, 70, 46))
    d.rectangle([x0 + 3, y0 + 3, x1 - 3, y1 - 3], fill=(250, 238, 220))
    text_c(im, 32, y0 + 5, 'EMERGENCY', (210, 30, 20), FONT3)
    text_c(im, 32, y0 + 12, 'EXIT', (210, 30, 20), FONT5, 1)
    return im


@sign('sign_warning_triangle', 'Warning sign', 'sign warning caution hazard triangle yellow', 'horror urban military scifi boomer survival',
      cat='sign:Hazard symbols')
def p_sign_warning_triangle():
    im = picto_sign(YEL, BLACK_I, lambda d, P, s: (p_tri(d, P, s), line(d, P, s, [(0.5, 0.36), (0.5, 0.62)], 0.09), circ(d, P, s, 0.5, 0.74, 0.055)), 'WARNING', pw=0.75, seed=5)
    return im


@sign('sign_danger', 'Danger sign', 'sign danger keep_out red warning', 'horror urban military scifi survival')
def p_sign_danger():
    return text_sign(WHITE_I, BLACK_I, 'KEEP OUT', head=((190, 20, 18), WHITE_I, 'DANGER'), h=30, seed=6)


@sign('sign_radiation', 'Radiation sign', 'sign radiation nuclear hazard trefoil yellow', 'horror military scifi survival boomer', cat='sign:Radiation')
def p_sign_radiation():
    return picto_sign(YEL, BLACK_I, p_trefoil, 'RADIATION', pw=0.7, seed=7)


@sign('sign_biohazard', 'Biohazard sign', 'sign biohazard infection virus hazard', 'horror military scifi survival', cat='sign:Biohazard')
def p_sign_biohazard():
    return picto_sign(YEL, BLACK_I, p_biohazard, 'BIOHAZARD', pw=0.7, seed=8)


def p_corrosive(d, P, s):
    poly(d, P, [(0.1, 0.05), (0.3, 0.0), (0.55, 0.3), (0.42, 0.42)])
    for k, (u, v) in enumerate(((0.52, 0.5), (0.6, 0.62), (0.5, 0.7))):
        circ(d, P, s, u, v, 0.045)
    poly(d, P, [(0.05, 0.8), (0.95, 0.8), (0.95, 0.98), (0.05, 0.98)])
    circ(d, P, s, 0.55, 0.8, 0.1, 0)


@sign('sign_corrosive', 'Chemical hazard sign', 'sign chemical corrosive acid hazard lab', 'horror industrial scifi survival urban', cat='sign:Chemical hazard')
def p_sign_corrosive():
    im = picto_sign(WHITE_I, BLACK_I, p_corrosive, 'CORROSIVE', pw=0.6, rim=(180, 30, 20), seed=9)
    return im


@sign('sign_high_voltage', 'High voltage sign', 'sign electric voltage shock danger hazard', 'urban military scifi horror industrial', cat='sign:Hazard symbols')
def p_sign_high_voltage():
    return picto_sign(YEL, BLACK_I, lambda d, P, s: (p_tri(d, P, s), p_bolt(d, lambda u, v: P(0.3 + u * 0.4, 0.3 + v * 0.55), s)), 'HIGH\nVOLTAGE', pw=0.6, seed=10)


@sign('sign_flammable', 'Flammable sign', 'sign flammable fire fuel hazard', 'urban military industrial scifi survival', cat='sign:Hazard symbols')
def p_sign_flammable():
    from PIL import ImageDraw
    im = canvas()
    ink(im, cover(lambda d, P, s: poly(d, P, [(0.5, 0), (1, 0.5), (0.5, 1), (0, 0.5)]), (10, 6, 44, 44)), (200, 30, 22))
    ink(im, cover(lambda d, P, s: poly(d, P, [(0.5, 0.06), (0.94, 0.5), (0.5, 0.94), (0.06, 0.5)]), (10, 6, 44, 44)), (220, 40, 30))
    ink(im, cover(p_flame, (24, 13, 16, 20)), BLACK_I)
    text_c(im, 32, 37, 'FLAMMABLE', WHITE_I, FONT3)
    return shade(im, 11, 8)


@sign('sign_military_zone', 'Military zone sign', 'sign military restricted army base no_entry', 'military survival urban', cat='sign:Military;mil:Military signage')
def p_sign_military_zone():
    im = picto_sign((70, 80, 40), (230, 220, 180), lambda d, P, s: p_star(d, P, s), 'MILITARY\nZONE', pw=0.4, seed=12)
    return im


@sign('sign_authorized', 'Authorized personnel sign', 'sign authorized personnel staff only restricted', 'horror urban military scifi industrial', cat='sign:Authorized personnel')
def p_sign_authorized():
    return text_sign(BLU, WHITE_I, 'AUTHORIZED\nPERSONNEL\nONLY', seed=13)


@sign('sign_security_level', 'Security level sign', 'sign security level clearance keycard access', 'horror military scifi urban', cat='sign:Security level')
def p_sign_security_level():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(52, 34, (40, 42, 48), seed=14)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 + 3, y0 + 3, x0 + 15, y1 - 3], fill=(200, 40, 30))
    d.rectangle([x0 + 5, y0 + 6, x0 + 13, y0 + 11], fill=(240, 235, 220))
    d.rectangle([x0 + 5, y0 + 14, x0 + 13, y0 + 15], fill=(240, 200, 40))
    text_c(im, x0 + 34, y0 + 4, 'SECURITY', WHITE_I, FONT3)
    text_c(im, x0 + 34, y0 + 10, 'LEVEL', WHITE_I, FONT3)
    text_c(im, x0 + 34, y0 + 17, '3', (240, 60, 40), FONT5, 2)
    return im


@sign('sign_room_number', 'Room number plate', 'sign room number door plate label office', 'horror urban scifi military', cat='sign:Room number')
def p_sign_room_number():
    return text_sign((60, 60, 64), WHITE_I, 'ROOM\n104', w=30, seed=15, rim=(150, 150, 150))


@sign('sign_ward', 'Hospital ward sign', 'sign hospital ward department beds medical', 'horror urban', cat='sign:Hospital department;hor:Hospital signage')
def p_sign_ward():
    return picto_sign((235, 236, 238), BLU, p_bed, 'WARD B', pw=0.7, seed=16, rim=BLU)


@sign('sign_surgery', 'Surgery department sign', 'sign hospital surgery operating department medical green_cross', 'horror urban', cat='sign:Hospital department;hor:Hospital signage')
def p_sign_surgery():
    return picto_sign(GRN, WHITE_I, p_cross, 'SURGERY', pw=0.5, seed=17)


@sign('sign_lab', 'Laboratory sign', 'sign laboratory lab science research flask', 'horror scifi urban', cat='sign:Laboratory')
def p_sign_lab():
    return picto_sign((235, 236, 238), (110, 30, 140), p_flask, 'LAB 2', pw=0.6, seed=18, rim=(110, 30, 140))


@sign('sign_maintenance', 'Maintenance sign', 'sign maintenance service workshop wrench staff', 'industrial urban scifi horror', cat='sign:Maintenance')
def p_sign_maintenance():
    return picto_sign((50, 54, 60), (240, 200, 40), p_wrench, 'MAINTENANCE', tcol=WHITE_I, pw=0.6, seed=19, w=58)


@sign('sign_lift', 'Lift sign', 'sign lift elevator floor up down', 'urban horror scifi', cat='sign:Elevator')
def p_sign_lift():
    return picto_sign((50, 54, 60), WHITE_I, p_lift, 'LIFT', pw=0.45, seed=20)


@sign('sign_stairs', 'Stairs sign', 'sign stairs stairwell steps exit', 'urban horror scifi military', cat='sign:Stairwell')
def p_sign_stairs():
    return picto_sign(GRN, WHITE_I, p_stairs, 'STAIRS', pw=0.7, seed=21)


@sign('sign_directions', 'Direction sign', 'sign direction arrows wayfinding labs exit', 'urban horror scifi military', cat='sign:Directional arrows')
def p_sign_directions():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(58, 36, (30, 34, 40), seed=22)
    rows = (('LABS', False), ('EXIT', True), ('WARD', False))
    for k, (t, left) in enumerate(rows):
        y = y0 + 4 + k * 10
        ink(im, cover(lambda d, P, s, l=left: p_arrow(d, P, s, l), (x0 + 3, y, 8, 7)), (240, 200, 40))
        draw_text(im, x0 + 14, y, t, WHITE_I, FONT5)
    return im


@sign('sign_facility_map', 'Facility map board', 'sign map plan board facility you_are_here floor', 'urban horror scifi military', size=1.0, cat='sign:Facility maps')
def p_sign_facility_map():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(60, 44, (40, 46, 56), seed=23)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 + 3, y0 + 3, x1 - 3, y0 + 7], fill=(28, 32, 40))
    draw_text(im, x0 + 4, y0 + 3, 'LEVEL 2', (240, 200, 40), FONT3)
    rooms = ((4, 10, 20, 20), (21, 10, 34, 20), (35, 10, 55, 26), (4, 21, 20, 38), (21, 30, 55, 38))
    fills = ((70, 110, 160), (90, 150, 90), (160, 120, 70), (120, 90, 150), (80, 130, 140))
    for (a, b, c, e), f in zip(rooms, fills):
        d.rectangle([x0 + a, y0 + b, x0 + c, y0 + e], fill=f, outline=(230, 232, 235))
    d.rectangle([x0 + 21, y0 + 21, x0 + 34, y0 + 29], fill=(200, 200, 205), outline=(230, 232, 235))
    d.ellipse([x0 + 26, y0 + 23, x0 + 30, y0 + 27], fill=(230, 30, 20))
    return im


@sign('sign_directory', 'Building directory', 'sign directory list floors board lobby', 'urban horror scifi', cat='sign:Directories')
def p_sign_directory():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(52, 56, (25, 25, 28), seed=24, rim=(150, 120, 60))
    rows = (('LOBBY', '1'), ('OFFICES', '2'), ('ARCHIVE', '3'), ('LABS', '4'), ('ROOF', '5'))
    text_c(im, 32, y0 + 4, 'DIRECTORY', (220, 180, 90), FONT3)
    for k, (t, n) in enumerate(rows):
        y = y0 + 12 + k * 8
        draw_text(im, x0 + 5, y, t, WHITE_I, FONT3)
        draw_text(im, x1 - 8, y, n, (220, 180, 90), FONT3)
    return im


@sign('sign_weapon_label', 'Weapon rack label', 'sign label weapons rifles armory stencil', 'military urban scifi', cat='sign:Weapon labels')
def p_sign_weapon_label():
    im, (x0, y0, x1, y1) = plate_img(52, 22, (70, 80, 40), seed=25)
    ink(im, cover(p_rifle, (x0 + 3, y0 + 3, 20, 14)), (20, 22, 14))
    draw_text(im, x0 + 25, y0 + 4, 'RIFLES', (230, 220, 170), FONT3)
    draw_text(im, x0 + 25, y0 + 11, 'RACK 7', (230, 220, 170), FONT3)
    return im


@sign('sign_cargo_label', 'Cargo label', 'sign label cargo fragile this_way_up crate shipping', 'industrial military urban survival', cat='sign:Cargo labels')
def p_sign_cargo_label():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(44, 40, (210, 190, 140), seed=26, rnd_=0)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 + 2, y0 + 2, x1 - 2, y1 - 2], outline=(180, 30, 20))
    ink(im, cover(p_glass, (x0 + 5, y0 + 5, 13, 18)), (180, 30, 20))
    for k in range(2):
        ink(im, cover(lambda d, P, s: (poly(d, P, [(0.5, 0), (1, 0.45), (0.68, 0.45), (0.68, 1), (0.32, 1), (0.32, 0.45), (0, 0.45)])), (x0 + 22 + k * 9, y0 + 5, 8, 18)), BLACK_I)
    text_c(im, 32, y0 + 27, 'FRAGILE', (180, 30, 20), FONT3)
    return im


@sign('logo_omnivex', 'Company logo: Omnivex', 'logo company corporation brand made_up sign', 'scifi urban horror', cat='sign:Fictional company logos',
      notes='A made-up company.')
def p_logo_omnivex():
    from PIL import ImageDraw
    im = canvas()
    ink(im, cover(lambda d, P, s: (circ(d, P, s, 0.5, 0.5, 0.5), circ(d, P, s, 0.5, 0.5, 0.36, 0), poly(d, P, [(0.5, 0.05), (0.62, 0.5), (0.5, 0.95), (0.38, 0.5)])), (20, 8, 24, 24)), (40, 170, 200))
    text_c(im, 32, 36, 'OMNIVEX', (230, 232, 236), FONT5)
    im2, _ = plate_img(60, 50, (24, 30, 40), seed=27)
    im2.alpha_composite(im)
    return im2


@sign('logo_quorva', 'Company logo: Quorva Biotech', 'logo company biotech corporation made_up sign', 'scifi horror urban', cat='sign:Fictional company logos',
      notes='A made-up company.')
def p_logo_quorva():
    im, (x0, y0, x1, y1) = plate_img(58, 40, (232, 234, 236), seed=28)
    ink(im, cover(lambda d, P, s: [line(d, P, s, [(0.1 + k * 0.27, 0.9), (0.1 + k * 0.27, 0.9 - 0.25 * (k + 1))], 0.14) for k in range(3)] and circ(d, P, s, 0.86, 0.12, 0.1), (x0 + 3, y0 + 6, 13, 13)), (30, 140, 90))
    draw_text(im, x0 + 19, y0 + 7, 'QUORVA', (30, 40, 50), FONT5)
    text_c(im, 32, y0 + 28, 'BIOTECH', (30, 140, 90), FONT3)
    return im


@sign('logo_braxton', 'Company logo: Braxton-Hale', 'logo company industrial corporation made_up sign', 'industrial urban military', cat='sign:Fictional company logos',
      notes='A made-up company.')
def p_logo_braxton():
    im, (x0, y0, x1, y1) = plate_img(60, 34, (150, 30, 24), seed=29)
    ink(im, cover(lambda d, P, s: (poly(d, P, [(0, 1), (0.5, 0), (1, 1)]), poly(d, P, [(0.3, 1), (0.5, 0.55), (0.7, 1)], 0)), (x0 + 4, y0 + 6, 14, 14)), WHITE_I)
    draw_text(im, x0 + 21, y0 + 6, 'BRAXTON', WHITE_I, FONT3)
    draw_text(im, x0 + 21, y0 + 13, 'HALE CO', (240, 200, 160), FONT3)
    text_c(im, 32, y0 + 23, 'STEELWORKS', (240, 200, 160), FONT3)
    return im


@sign('insignia_chevrons', 'Rank chevrons', 'insignia rank chevrons military stripes emblem', 'military', cat='sign:Military insignia')
def p_insignia_chevrons():
    im = canvas()
    ink(im, cover(p_shield, (16, 6, 32, 42)), (40, 50, 30))
    for k in range(3):
        ink(im, cover(lambda d, P, s: line(d, P, s, [(0.05, 0.75), (0.5, 0.25), (0.95, 0.75)], 0.16), (21, 10 + k * 9, 22, 14)), (230, 190, 60))
    return shade(im, 30, 8)


@sign('insignia_wings', 'Winged badge', 'insignia badge wings military pilot emblem', 'military scifi', cat='sign:Military insignia')
def p_insignia_wings():
    im = canvas()

    def wings(d, P, s):
        for side in (-1, 1):
            for k in range(4):
                u0 = 0.5 + side * 0.12
                poly(d, P, [(u0, 0.35 + k * 0.1), (0.5 + side * (0.5 - k * 0.08), 0.2 + k * 0.12), (0.5 + side * (0.45 - k * 0.08), 0.32 + k * 0.12), (u0, 0.45 + k * 0.1)])
        circ(d, P, s, 0.5, 0.45, 0.14)
    ink(im, cover(wings, (6, 14, 52, 34)), (200, 160, 50))
    ink(im, cover(lambda d, P, s: p_star(d, P, s), (27, 23, 10, 10)), (150, 30, 24))
    return shade(im, 31, 8)


@sign('unit_emblem', 'Unit emblem (7th)', 'emblem unit patch military squad badge', 'military scifi', cat='sign:Unit emblems')
def p_unit_emblem():
    im = canvas()
    ink(im, cover(p_shield, (12, 4, 40, 54)), (30, 30, 34))
    ink(im, cover(p_shield, (14, 6, 36, 50)), (110, 30, 24))
    ink(im, cover(p_bolt, (24, 10, 16, 26)), (240, 200, 50))
    text_c(im, 32, 40, '7TH', WHITE_I, FONT5)
    return shade(im, 32, 8)


def clip_box(im, box):
    """Clear everything outside box (x0, y0, x1, y1), so art drawn past a poster's edge is cut off."""
    import numpy as np
    from PIL import Image
    arr = np.array(im)
    keep = np.zeros(arr.shape[:2], bool)
    keep[box[1]:box[3] + 1, box[0]:box[2] + 1] = True
    arr[~keep] = 0
    return Image.fromarray(arr, 'RGBA')


def poster_base(bg, seed, w=40, h=56):
    im, box = plate_img(w, h, bg, rnd_=0, seed=seed, wear=14)
    return im, box


@sign('poster_propaganda', 'Propaganda poster', 'poster propaganda regime unity fist wall', 'horror urban military scifi survival', cat='sign:Propaganda')
def p_poster_propaganda():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = poster_base((170, 30, 24), 33)
    d = ImageDraw.Draw(im)
    for k in range(8):
        a = math.radians(-90 + (k - 3.5) * 16)
        d.polygon([(32, y0 + 30), (32 + math.cos(a - 0.1) * 40, y0 + 30 + math.sin(a - 0.1) * 40), (32 + math.cos(a + 0.1) * 40, y0 + 30 + math.sin(a + 0.1) * 40)], fill=(200, 60, 40))
    im = ink(im, cover(p_fist, (22, y0 + 8, 20, 26)), (30, 26, 24))
    d = ImageDraw.Draw(im)
    d.rectangle([x0, y1 - 15, x1, y1], fill=(30, 26, 24))
    text_c(im, 32, y1 - 13, 'UNITY', (240, 220, 190), FONT5)
    text_c(im, 32, y1 - 5, 'WE ENDURE', (240, 200, 60), FONT3)
    return clip_box(im, (x0, y0, x1, y1))


@sign('poster_ad', 'Soda advertisement', 'poster advertisement ad soda drink made_up shop', 'urban horror', cat='sign:Advertisements', notes='A made-up drink.')
def p_poster_ad():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = poster_base((40, 120, 170), 34)
    d = ImageDraw.Draw(im)
    d.ellipse([x0 - 10, y0 + 12, x1 + 10, y0 + 50], fill=(240, 210, 60))
    ink(im, cover(lambda d, P, s: (poly(d, P, [(0.38, 0), (0.62, 0), (0.62, 0.2), (0.8, 0.35), (0.8, 1), (0.2, 1), (0.2, 0.35), (0.38, 0.2)])), (24, y0 + 8, 16, 34)), (190, 30, 30))
    ink(im, cover(lambda d, P, s: poly(d, P, [(0.2, 0.5), (0.8, 0.5), (0.8, 0.7), (0.2, 0.7)]), (24, y0 + 8, 16, 34)), WHITE_I)
    d = ImageDraw.Draw(im)
    text_c(im, 32, y0 + 2, 'BUBBLO', WHITE_I, FONT5)
    text_c(im, 32, y1 - 6, 'ICE COLD', (30, 40, 90), FONT3)
    return clip_box(im, (x0, y0, x1, y1))


@sign('poster_recruit', 'Recruitment poster', 'poster recruitment army enlist military', 'military urban scifi survival', cat='sign:Recruitment posters')
def p_poster_recruit():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = poster_base((220, 210, 180), 35)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 + 2, y0 + 2, x1 - 2, y0 + 30], fill=(40, 60, 100))
    ink(im, cover(p_soldier, (20, y0 + 6, 24, 25)), (210, 200, 170))
    text_c(im, 32, y0 + 33, 'ENLIST', (150, 30, 24), FONT5)
    text_c(im, 32, y0 + 42, 'DEFEND THE', (40, 60, 100), FONT3)
    text_c(im, 32, y0 + 48, 'COLONY', (40, 60, 100), FONT3)
    return im


@sign('poster_film', 'Film poster', 'poster film movie cinema night wall', 'urban horror', cat='sign:Posters', notes='A made-up film.')
def p_poster_film():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = poster_base((30, 16, 50), 36)
    d = ImageDraw.Draw(im)
    d.ellipse([20, y0 + 10, 44, y0 + 34], fill=(240, 120, 60))
    for k in range(4):
        d.rectangle([x0 + 1, y0 + 24 + k * 3, x1 - 1, y0 + 24 + k * 3], fill=(30, 16, 50))
    d.polygon([(x0, y0 + 40), (22, y0 + 30), (34, y0 + 36), (46, y0 + 28), (x1, y0 + 38), (x1, y0 + 44), (x0, y0 + 44)], fill=(12, 8, 20))
    text_c(im, 32, y0 + 3, 'NIGHT', (240, 80, 160), FONT5)
    text_c(im, 32, y1 - 9, 'DRIVE', (240, 80, 160), FONT5)
    return clip_box(im, (x0, y0, x1, y1))


def p_sun(d, P, s):
    circ(d, P, s, 0.5, 0.5, 0.24)
    for k in range(12):
        a = k * math.pi / 6
        poly(d, P, [(0.5 + math.cos(a - 0.12) * 0.3, 0.5 + math.sin(a - 0.12) * 0.3), (0.5 + math.cos(a) * 0.5, 0.5 + math.sin(a) * 0.5), (0.5 + math.cos(a + 0.12) * 0.3, 0.5 + math.sin(a + 0.12) * 0.3)])
    circ(d, P, s, 0.5, 0.5, 0.13, 0)
    circ(d, P, s, 0.5, 0.5, 0.06)


@sign('symbol_sun_disc', 'Sun disc symbol', 'symbol religious sun holy temple emblem', 'fantasy ancient horror', cat='sign:Religious symbols', notes='An invented sacred sign.')
def p_symbol_sun_disc():
    im = canvas()
    ink(im, cover(p_sun, (6, 6, 52, 52)), (210, 160, 40))
    ink(im, cover(lambda d, P, s: circ(d, P, s, 0.5, 0.5, 0.2), (6, 6, 52, 52)), (230, 190, 70))
    ink(im, cover(lambda d, P, s: (circ(d, P, s, 0.5, 0.5, 0.13), ), (6, 6, 52, 52)), (150, 40, 20))
    ink(im, cover(lambda d, P, s: circ(d, P, s, 0.5, 0.5, 0.06), (6, 6, 52, 52)), (240, 220, 150))
    return shade(im, 37, 10)


def p_sigil(d, P, s):
    cxp, cyp = P(0.5, 0.5)
    rr = (P(1, 0)[0] - P(0, 0)[0]) * 0.48
    d.ellipse([cxp - rr, cyp - rr, cxp + rr, cyp + rr], outline=255, width=s(0.05))
    rr2 = rr * 0.86
    d.ellipse([cxp - rr2, cyp - rr2, cxp + rr2, cyp + rr2], outline=255, width=s(0.03))
    pts = [(0.5 + math.cos(-math.pi / 2 + k * 4 * math.pi / 5) * 0.42, 0.5 + math.sin(-math.pi / 2 + k * 4 * math.pi / 5) * 0.42) for k in range(6)]
    line(d, P, s, pts, 0.045)
    for k in range(5):
        a = -math.pi / 2 + k * 2 * math.pi / 5 + math.pi / 5
        circ(d, P, s, 0.5 + math.cos(a) * 0.455, 0.5 + math.sin(a) * 0.455, 0.035)


@sign('symbol_cult', 'Cult sigil (painted)', 'symbol cult sigil occult ritual pentagram blood painted', 'horror fantasy', size=1.0, cat='sign:Cult symbols')
def p_symbol_cult():
    import numpy as np
    im = canvas()
    m = cover(p_sigil, (4, 4, 56, 56))
    n = fbm(64, 64, 38, (6, 3, 2))
    ink(im, (m > 0.35) & (n > 0.32), (120, 8, 6))
    ink(im, (m > 0.6) & (n > 0.55), (150, 14, 10))
    rnd = random.Random(38)
    arr = np.array(im)
    for k in range(9):
        x, y = rnd.randrange(8, 56), rnd.randrange(30, 50)
        if arr[y, x, 3]:
            ln = rnd.randrange(3, 9)
            arr[y:y + ln, x, :] = (110, 6, 4, 255)
    from PIL import Image
    return Image.fromarray(arr, 'RGBA')


def glyph_row(d, P, s, seed, n, h=1.0, alien=False):
    rnd = random.Random(seed)
    w = 1.0 / n
    for k in range(n):
        u0 = k * w + w * 0.15
        u1 = u0 + w * 0.7
        strokes = rnd.randint(2, 4)
        line(d, P, s, [(u0 + w * 0.35, 0.05), (u0 + w * 0.35, 0.95)], 0.025 if alien else 0.03) if not alien else None
        for j in range(strokes):
            a, b = (rnd.uniform(u0, u1), rnd.uniform(0.05, 0.95)), (rnd.uniform(u0, u1), rnd.uniform(0.05, 0.95))
            line(d, P, s, [a, b], 0.03)
        if alien:
            circ(d, P, s, rnd.uniform(u0, u1), rnd.uniform(0.2, 0.8), 0.03)


@sign('runes_stone', 'Rune stone panel', 'runes ancient stone carving glyphs fantasy', 'fantasy ancient horror', cat='sign:Ancient runes')
def p_runes_stone():
    im, (x0, y0, x1, y1) = plate_img(56, 40, (110, 106, 98), rnd_=3, seed=39, wear=22)
    for r_ in range(2):
        m = cover(lambda d, P, s, r_=r_: glyph_row(d, P, s, 40 + r_, 5), (x0 + 4, y0 + 5 + r_ * 16, 48, 12))
        ink(im, m > 0.35, (45, 42, 40))
    return im


@sign('alien_glyphs', 'Alien glyph panel', 'alien glyphs symbols writing glowing scifi', 'scifi horror', cat='sign:Alien symbols', light=L('#60ff9a', 1))
def p_alien_glyphs():
    im, (x0, y0, x1, y1) = plate_img(52, 52, (30, 26, 40), rnd_=6, seed=41, wear=10)
    for r_ in range(3):
        m = cover(lambda d, P, s, r_=r_: glyph_row(d, P, s, 50 + r_, 4, alien=True), (x0 + 5, y0 + 5 + r_ * 15, 42, 12))
        ink(im, m > 0.3, (70, 240, 140))
    return im


@sign('holo_label', 'Holographic label', 'hologram label scifi screen glowing sign', 'scifi', cat='sign:Holographic labels', light=L('#5ad8ff', 1))
def p_holo_label():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([5, 18, 58, 44], outline=(90, 220, 255))
    d.rectangle([7, 20, 56, 42], fill=(20, 60, 90))
    for y in range(21, 42, 3):
        d.line([7, y, 56, y], fill=(30, 85, 120))
    d.rectangle([5, 14, 24, 17], fill=(90, 220, 255))
    text_c(im, 32, 22, 'CARGO', (170, 240, 255), FONT5)
    text_c(im, 32, 32, 'BAY 03', (90, 220, 255), FONT3)
    d.line([10, 39, 30, 39], fill=(240, 200, 60))
    return im


@sign('heraldry_shield', 'Heraldic shield', 'heraldry shield crest coat_of_arms fantasy castle', 'fantasy', cat='sign:Fantasy heraldry;fan:Crests')
def p_heraldry_shield():
    im = canvas()
    ink(im, cover(p_shield, (10, 3, 44, 58)), (40, 30, 20))
    ink(im, cover(p_shield, (12, 5, 40, 54)), (30, 50, 120))
    ink(im, cover(lambda d, P, s: poly(d, P, [(0, 0.55), (0.5, 0.2), (1, 0.55), (1, 0.72), (0.5, 0.38), (0, 0.72)]), (12, 5, 40, 54)), (210, 170, 50))
    ink(im, cover(lambda d, P, s: p_star(d, P, s, 6, 0.5), (26, 36, 12, 12)), (210, 170, 50))
    ink(im, cover(lambda d, P, s: (poly(d, P, [(0.1, 1), (0.1, 0.3), (0.25, 0.3), (0.25, 0.45), (0.4, 0.45), (0.4, 0.3), (0.6, 0.3), (0.6, 0.45), (0.75, 0.45), (0.75, 0.3), (0.9, 0.3), (0.9, 1)])), (24, 8, 16, 14)), (210, 170, 50))
    return shade(im, 42, 10)


@sign('ancient_inscription', 'Ancient inscription', 'inscription ancient carved stone glyphs writing', 'ancient fantasy', cat='sign:Ancient inscriptions;anc:Stone inscriptions',
      size=1.0)
def p_ancient_inscription():
    im, (x0, y0, x1, y1) = plate_img(60, 54, (150, 130, 100), rnd_=1, seed=43, wear=24)
    for r_ in range(4):
        m = cover(lambda d, P, s, r_=r_: glyph_row(d, P, s, 60 + r_, 7), (x0 + 3, y0 + 4 + r_ * 12, 54, 9))
        ink(im, m > 0.35, (70, 58, 44))
    from PIL import ImageDraw
    d = ImageDraw.Draw(im)
    for r_ in range(1, 4):
        d.line([x0 + 3, y0 + 2 + r_ * 12, x1 - 3, y0 + 2 + r_ * 12], fill=(120, 104, 80))
    return im


def post(im, x, y0, y1, col=(70, 72, 76)):
    from PIL import ImageDraw
    d = ImageDraw.Draw(im)
    d.rectangle([x - 1, y0, x + 1, y1], fill=col)
    d.line([x - 1, y0, x - 1, y1], fill=tuple(min(255, c + 30) for c in col))
    d.line([x + 1, y0, x + 1, y1], fill=tuple(max(0, c - 30) for c in col))


def road_sign(face_fn, seed):
    im = canvas()
    post(im, 32, 20, 62)
    face = face_fn()
    im.alpha_composite(face)
    return shade(im, seed, 8)


def rsign(pid, name, tags, cat='sign:Road signs;urb:Traffic signs'):
    return prop(pid, name, 'signs', tags, 'urban survival horror', size=1.0, mount='stand', solid=False, cat=cat, paint=True)


@rsign('road_sign_stop', 'Stop sign', 'sign road stop traffic street octagon')
def p_road_sign_stop():
    def face():
        im = canvas()
        ink(im, cover(lambda d, P, s: poly(d, P, ngon_u(8, 0.5, math.pi / 8)), (19, 2, 26, 26)), (235, 235, 230))
        ink(im, cover(lambda d, P, s: poly(d, P, ngon_u(8, 0.45, math.pi / 8)), (19, 2, 26, 26)), (180, 22, 18))
        text_c(im, 32, 12, 'STOP', WHITE_I, FONT3)
        return im
    return road_sign(face, 44)


def ngon_u(n, r, a0=0.0):
    return [(0.5 + math.cos(a0 + i * math.tau / n) * r, 0.5 + math.sin(a0 + i * math.tau / n) * r) for i in range(n)]


@rsign('road_sign_no_entry', 'No entry sign', 'sign road no_entry traffic street round')
def p_road_sign_no_entry():
    def face():
        im = canvas()
        ink(im, cover(lambda d, P, s: circ(d, P, s, 0.5, 0.5, 0.5), (20, 3, 24, 24)), (235, 235, 230))
        ink(im, cover(lambda d, P, s: circ(d, P, s, 0.5, 0.5, 0.45), (20, 3, 24, 24)), (180, 22, 18))
        ink(im, cover(lambda d, P, s: poly(d, P, [(0.15, 0.4), (0.85, 0.4), (0.85, 0.6), (0.15, 0.6)]), (20, 3, 24, 24)), WHITE_I)
        return im
    return road_sign(face, 45)


@rsign('road_sign_curve', 'Curve warning sign', 'sign road curve bend warning traffic triangle')
def p_road_sign_curve():
    def face():
        im = canvas()
        ink(im, cover(lambda d, P, s: poly(d, P, [(0.5, 0), (1, 0.9), (0, 0.9)]), (18, 2, 28, 26)), (180, 22, 18))
        ink(im, cover(lambda d, P, s: poly(d, P, [(0.5, 0.17), (0.86, 0.82), (0.14, 0.82)]), (18, 2, 28, 26)), (240, 238, 230))
        ink(im, cover(lambda d, P, s: line(d, P, s, [(0.42, 0.95), (0.42, 0.65), (0.6, 0.45), (0.6, 0.2)], 0.14), (24, 9, 16, 15)), BLACK_I)
        return im
    return road_sign(face, 46)


@rsign('road_sign_speed', 'Speed limit sign', 'sign road speed limit traffic 30')
def p_road_sign_speed():
    def face():
        im = canvas()
        ink(im, cover(lambda d, P, s: circ(d, P, s, 0.5, 0.5, 0.5), (19, 2, 26, 26)), (180, 22, 18))
        ink(im, cover(lambda d, P, s: circ(d, P, s, 0.5, 0.5, 0.38), (19, 2, 26, 26)), (240, 238, 230))
        text_c(im, 32, 12, '30', BLACK_I, FONT5)
        return im
    return road_sign(face, 47)


@rsign('road_sign_parking', 'Parking sign', 'sign parking p street car', cat='urb:Parking signs')
def p_road_sign_parking():
    def face():
        im, _ = plate_img(22, 26, (30, 70, 170), rnd_=2, seed=48, y0=2)
        text_c(im, 32, 8, 'P', WHITE_I, FONT5, 2)
        return im
    return road_sign(face, 49)


@rsign('street_name_sign', 'Street name sign', 'sign street name road corner city', cat='')
def p_street_name_sign():
    def face():
        im, _ = plate_img(44, 11, (24, 110, 60), rnd_=1, seed=50, y0=6)
        text_c(im, 32, 8, 'ELM ST', WHITE_I, FONT5)
        im2, _ = plate_img(36, 11, (24, 110, 60), rnd_=1, seed=51, y0=18)
        text_c(im2, 32, 20, '5TH AV', WHITE_I, FONT5)
        im.alpha_composite(im2)
        return im
    return road_sign(face, 52)


@prop('trail_marker', 'Trail marker post', 'signs', 'trail marker post hiking path forest arrow', 'survival urban', size=1.0, solid=False, paint=True,
      cat='sign:Trail markers')
def p_trail_marker():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([28, 30, 35, 62], fill=(96, 66, 36))
    d.line([28, 30, 28, 62], fill=(120, 86, 50))
    d.line([35, 30, 35, 62], fill=(66, 44, 22))
    d.polygon([(28, 30), (31, 27), (35, 30)], fill=(110, 78, 44))
    d.rectangle([29, 34, 34, 39], fill=(230, 200, 40))
    ink(im, cover(lambda d, P, s: p_arrow(d, P, s), (29, 42, 6, 5)), WHITE_I)
    d.rectangle([29, 50, 34, 52], fill=(200, 40, 30))
    return shade(im, 53, 12)


@prop('park_sign', 'Park sign', 'signs', 'park sign wooden board welcome nature trail', 'survival urban', size=1.0, solid=False, paint=True,
      cat='sign:Park signs')
def p_park_sign():
    from PIL import ImageDraw
    im = canvas()
    for x in (14, 49):
        post(im, x, 30, 62, (90, 62, 34))
    board, (x0, y0, x1, y1) = plate_img(52, 22, (100, 66, 34), rnd_=1, seed=54, y0=16)
    im.alpha_composite(board)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 + 2, y0 + 2, x1 - 2, y1 - 2], outline=(70, 44, 20))
    text_c(im, 36, y0 + 4, 'PINE RIDGE', (230, 210, 160), FONT3)
    text_c(im, 36, y0 + 11, 'PARK', (230, 210, 160), FONT5)
    ink(im, cover(lambda d, P, s: poly(d, P, [(0.5, 0), (0.85, 0.6), (0.65, 0.6), (0.95, 1), (0.05, 1), (0.35, 0.6), (0.15, 0.6)]), (x0 + 2, y0 + 4, 7, 12)), (40, 90, 40))
    return shade(im, 55, 10)


@sign('plaque_historic', 'Historical plaque', 'plaque historical bronze memorial landmark', 'urban horror fantasy', cat='sign:Historical plaques')
def p_plaque_historic():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(52, 40, (120, 80, 30), rnd_=3, seed=56, wear=12, rim=(170, 125, 55))
    text_c(im, 32, y0 + 5, 'ASHWORTH', (220, 180, 100), FONT3)
    text_c(im, 32, y0 + 11, 'MILL', (220, 180, 100), FONT3)
    d = ImageDraw.Draw(im)
    for k in range(3):
        d.line([x0 + 6, y0 + 19 + k * 4, x1 - 6 - (k == 2) * 12, y0 + 19 + k * 4], fill=(90, 56, 20))
    text_c(im, 32, y1 - 8, 'EST 1887', (220, 180, 100), FONT3)
    return im


def shop_sign(text, bg, fg, seed, sub=None, w=60, h=None, rim=None, icon=None):
    im = text_sign(bg, fg, text if not sub else text + '\n' + sub, w=w, h=h, rim=rim, seed=seed)
    return im


@sign('shop_bakery', 'Shop sign: Bakery', 'sign shop bakery store town street', 'urban horror fantasy', size=1.0, cat='')
def p_shop_bakery():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(62, 24, (120, 40, 30), rnd_=2, seed=57, rim=(220, 190, 120))
    text_c(im, 32, y0 + 5, 'ROSA BAKERY', (240, 220, 170), FONT3)
    d = ImageDraw.Draw(im)
    d.line([x0 + 8, y0 + 12, x1 - 8, y0 + 12], fill=(220, 190, 120))
    text_c(im, 32, y0 + 15, 'BREAD CAKES', (220, 190, 120), FONT3)
    return im


@sign('shop_pawn', 'Shop sign: Pawn shop', 'sign shop pawn store money street', 'urban horror', size=1.0, cat='')
def p_shop_pawn():
    im = text_sign((24, 24, 26), (250, 200, 40), 'PAWN\nCASH 4 GOLD', w=60, seed=58, rim=(250, 200, 40))
    return im


@sign('shop_diner', "Shop sign: Molly's Diner", 'sign shop diner restaurant cafe food street', 'urban horror', size=1.0, cat='', light=L('#ff8ab0', 2))
def p_shop_diner():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(62, 26, (40, 30, 60), rnd_=4, seed=59)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([x0 + 2, y0 + 2, x1 - 2, y1 - 2], radius=3, outline=(255, 120, 170))
    text_c(im, 32, y0 + 5, "MOLLY'S", (120, 230, 255), FONT3)
    text_c(im, 32, y0 + 12, 'DINER', (255, 140, 190), FONT5)
    return im


@sign('shop_pharmacy', 'Shop sign: Pharmacy', 'sign shop pharmacy chemist medicine green_cross street', 'urban horror survival', size=1.0, cat='', light=L('#50ff80', 2))
def p_shop_pharmacy():
    im, (x0, y0, x1, y1) = plate_img(62, 22, (235, 238, 236), rnd_=1, seed=60)
    ink(im, cover(p_cross, (x0 + 3, y0 + 3, 16, 16)), (30, 170, 70))
    draw_text(im, x0 + 22, y0 + 8, 'PHARMACY', (30, 120, 60), FONT3)
    return im


@sign('shop_garage', 'Shop sign: Garage', 'sign shop garage mechanic repairs tyres street', 'urban survival', size=1.0, cat='')
def p_shop_garage():
    return text_sign((200, 150, 30), (30, 30, 30), 'KELLER GARAGE\nREPAIRS TYRES', w=62, seed=61, rim=(30, 30, 30))


@sign('number_plate_white', 'Number plate (white)', 'number plate licence car vehicle registration', 'urban survival horror', cat='')
def p_number_plate_white():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(48, 13, (232, 232, 226), rnd_=1, seed=62, wear=8)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 + 1, y0 + 1, x0 + 5, y1 - 1], fill=(30, 60, 140))
    draw_text(im, x0 + 8, y0 + 3, 'KRX 482', BLACK_I, FONT5)
    return im


@sign('number_plate_yellow', 'Number plate (yellow)', 'number plate licence car vehicle registration', 'urban survival horror', cat='')
def p_number_plate_yellow():
    im, (x0, y0, x1, y1) = plate_img(52, 13, (236, 196, 40), rnd_=1, seed=63, wear=8)
    text_c(im, 32, y0 + 3, 'TQ19 VEX', BLACK_I, FONT5)
    return im


@sign('scifi_deck_sign', 'Deck sign (sci-fi)', 'sign scifi deck station ship level glowing', 'scifi', light=L('#50d8ff', 1), cat='')
def p_scifi_deck_sign():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(56, 30, (26, 30, 38), rnd_=4, seed=64, wear=6)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 + 3, y0 + 3, x0 + 6, y1 - 3], fill=(80, 220, 255))
    draw_text(im, x0 + 10, y0 + 4, 'DECK', (150, 235, 255), FONT5)
    draw_text(im, x0 + 10, y0 + 13, '04', (80, 220, 255), FONT5, 2)
    d.line([x0 + 33, y0 + 14, x1 - 4, y0 + 14], fill=(240, 160, 40))
    draw_text(im, x0 + 34, y0 + 17, 'HAB', (240, 160, 40), FONT3)
    return im


@sign('scifi_airlock_sign', 'Airlock warning (sci-fi)', 'sign scifi airlock vacuum warning hazard station', 'scifi', cat='')
def p_scifi_airlock_sign():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(56, 32, (230, 170, 30), rnd_=2, seed=65)
    d = ImageDraw.Draw(im)
    for k in range(-2, 14):
        d.polygon([(x0 + k * 5, y1), (x0 + k * 5 + 3, y1), (x0 + k * 5 + 9, y1 - 7), (x0 + k * 5 + 6, y1 - 7)], fill=BLACK_I)
    d.rectangle([x0, y1 - 8, x0, y1], fill=(230, 170, 30))
    d.rectangle([x0 + 2, y0 + 2, x1 - 2, y1 - 9], fill=(30, 30, 32))
    text_c(im, 32, y0 + 4, 'AIRLOCK', (240, 190, 40), FONT5)
    text_c(im, 32, y0 + 13, 'CHECK SEAL', WHITE_I, FONT3)
    return im


# --------------------------------------------------------------------- decals (painted)

def grid(T=64):
    import numpy as np
    ys, xs = np.mgrid[0:T, 0:T].astype(float)
    return xs, ys


def blob(cx, cy, r, seed, rough=0.45, ry=None, cells=(10, 5, 2), T=64):
    """A ragged round field: > 0 inside the blob, higher towards its middle."""
    import numpy as np
    xs, ys = grid(T)
    d = np.sqrt(((xs - cx) / r) ** 2 + ((ys - cy) / (ry or r)) ** 2)
    return 1 - d + (fbm(T, T, seed, cells) - 0.5) * rough * 2


def layers(im, field, stops):
    """Paint rgb where field > threshold, for each (threshold, rgb) in turn."""
    for th, rgb in stops:
        ink(im, field > th, rgb)
    return im


def drops(im, seed, n, cx, cy, spread, rmin, rmax, rgb, T=64, ry_scale=1.0):
    import numpy as np
    rnd = random.Random(seed)
    xs, ys = grid(T)
    m = np.zeros((T, T), bool)
    for _ in range(n):
        a = rnd.uniform(0, math.tau)
        dd = spread * math.sqrt(rnd.random())
        x, y = cx + math.cos(a) * dd, cy + math.sin(a) * dd * ry_scale
        rr = rnd.uniform(rmin, rmax)
        m |= (xs - x) ** 2 + (ys - y) ** 2 <= rr * rr
    return ink(im, m, rgb)


def strokes(im, seed, n, region, length, width, rgb, angle=None, jitter=25, T=64):
    """Short straight marks (scratches, cracks pieces): n of them in region (x0, y0, x1, y1)."""
    from PIL import ImageDraw
    rnd = random.Random(seed)
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y = rnd.uniform(region[0], region[2]), rnd.uniform(region[1], region[3])
        a = math.radians((angle if angle is not None else rnd.uniform(0, 180)) + rnd.uniform(-jitter, jitter))
        ln = rnd.uniform(*length)
        d.line([x, y, x + math.cos(a) * ln, y + math.sin(a) * ln], fill=rgb, width=width)
    return im


def crack_path(im, seed, x, y, ang, steps, rgb, branch=0.25, T=64):
    from PIL import ImageDraw
    rnd = random.Random(seed)
    d = ImageDraw.Draw(im)
    stack = [(x, y, ang, steps)]
    while stack:
        x, y, ang, n = stack.pop()
        for _ in range(n):
            ang += rnd.uniform(-35, 35)
            ln = rnd.uniform(2.5, 5)
            nx, ny = x + math.cos(math.radians(ang)) * ln, y + math.sin(math.radians(ang)) * ln
            d.line([x, y, nx, ny], fill=rgb, width=1)
            if rnd.random() < branch and n > 2:
                stack.append((nx, ny, ang + rnd.choice((-1, 1)) * rnd.uniform(30, 60), n // 2))
            x, y = nx, ny
            if not (0 <= x < T and 0 <= y < T):
                break
    return im


def decal(pid, name, tags, packs, mount='floor', size=1.0, cat='', light=None, notes='', pack='decals'):
    return prop(pid, name, pack, tags, packs, size=size, mount=mount, solid=False, light=light, cat=cat, notes=notes, paint=True, outline=False)


BLOOD = ((0.0, (92, 6, 6)), (0.25, (120, 10, 8)), (0.55, (150, 18, 14)))


@decal('blood_pool', 'Pool of blood', 'blood pool gore floor stain dark red', 'horror boomer survival', cat='decal:Blood stains')
def p_blood_pool():
    im = canvas()
    f = blob(32, 34, 20, 101, 0.4, ry=15)
    layers(im, f, ((0.0, (70, 4, 4)), (0.12, (96, 8, 6)), (0.5, (110, 10, 8))))
    layers(im, blob(26, 28, 6, 102, 0.6, ry=3), ((0.2, (160, 40, 36)),))
    drops(im, 103, 8, 32, 34, 27, 0.8, 1.8, (90, 6, 6))
    return im


@decal('blood_splat', 'Blood splatter', 'blood splatter splash gore floor', 'horror boomer survival', cat='decal:Blood stains')
def p_blood_splat():
    import numpy as np
    im = canvas()
    f = blob(32, 32, 12, 104, 0.7)
    xs, ys = grid()
    ang = np.arctan2(ys - 32, xs - 32)
    spikes = np.maximum(0, np.cos(ang * 7 + 1.3)) ** 6 * 0.9
    f = np.maximum(f, 1 - np.sqrt((xs - 32) ** 2 + (ys - 32) ** 2) / (12 + spikes * 14) - 0.05)
    layers(im, f, BLOOD)
    drops(im, 105, 22, 32, 32, 28, 0.6, 2.0, (120, 10, 8))
    return im


@decal('blood_spray_wall', 'Blood spray (wall)', 'blood spray splatter wall drips gore', 'horror boomer survival', mount='wall', cat='decal:Blood stains')
def p_blood_spray_wall():
    import numpy as np
    from PIL import ImageDraw
    im = canvas()
    layers(im, blob(30, 24, 11, 106, 0.8, ry=8), BLOOD)
    drops(im, 107, 40, 30, 24, 26, 0.5, 1.6, (130, 12, 10), ry_scale=0.7)
    rnd = random.Random(108)
    d = ImageDraw.Draw(im)
    for _ in range(7):
        x = rnd.uniform(20, 42)
        y0 = rnd.uniform(24, 32)
        ln = rnd.uniform(8, 30)
        d.line([x, y0, x, y0 + ln], fill=(110, 8, 6), width=rnd.choice((1, 2)))
        d.ellipse([x - 1, y0 + ln - 1, x + 1, y0 + ln + 1], fill=(110, 8, 6))
    return im


@decal('blood_handprints', 'Bloody handprints', 'blood handprints hands smear wall horror', 'horror survival', mount='wall', size=0.5, cat='decal:Blood stains')
def p_blood_handprints():
    im = canvas()

    def hand(d, P, s):
        poly(d, P, [(0.25, 0.55), (0.75, 0.55), (0.8, 0.95), (0.2, 0.95)])
        for k, (u, ln, a) in enumerate(((0.28, 0.35, -8), (0.42, 0.45, -2), (0.56, 0.45, 3), (0.7, 0.38, 9))):
            line(d, P, s, [(u, 0.58), (u + math.sin(math.radians(a)) * ln, 0.58 - ln)], 0.12)
        line(d, P, s, [(0.2, 0.75), (0.02, 0.55)], 0.13)
    for k, (x, y, w) in enumerate(((8, 6, 22), (34, 20, 22), (14, 36, 18))):
        ink(im, cover(hand, (x, y, w, w)), ((120, 10, 8), (100, 6, 6), (130, 14, 10))[k])
    strokes(im, 109, 6, (30, 38, 44, 60), (6, 14), 2, (110, 8, 6), angle=95, jitter=8)
    return im


@decal('blood_drag', 'Blood drag marks', 'blood drag trail smear floor body', 'horror survival', cat='decal:Drag marks')
def p_blood_drag():
    import numpy as np
    im = canvas()
    xs, ys = grid()
    path = 32 + np.sin(ys / 12.0) * 6
    n = fbm(64, 64, 110, (12, 6, 3))
    f = 1 - np.abs(xs - path) / (6 + n * 4) - (1 - ys / 64) * 0.5 + (n - 0.5) * 0.6
    layers(im, f, ((0.0, (96, 8, 6)), (0.3, (120, 12, 10))))
    for k in (-3, 0, 3):
        ink(im, (np.abs(xs - path - k) < 0.7) & (f > 0.15) & (n > 0.45), (70, 4, 4))
    layers(im, blob(32 + math.sin(60 / 12) * 6, 58, 7, 111, 0.5), BLOOD)
    return im


def boot(d, P, s):
    poly(d, P, [(0.2, 0.0), (0.8, 0.0), (0.9, 0.2), (0.85, 0.55), (0.2, 0.55), (0.1, 0.2)])
    poly(d, P, [(0.25, 0.68), (0.8, 0.68), (0.78, 1.0), (0.27, 1.0)])
    for k in range(3):
        poly(d, P, [(0.25, 0.1 + k * 0.15), (0.75, 0.1 + k * 0.15), (0.75, 0.15 + k * 0.15), (0.25, 0.15 + k * 0.15)], 0)


def print_trail(im, shape, seed, rgb, w=7, h=14, n=4, sway=6):
    rnd = random.Random(seed)
    for k in range(n):
        x = 32 + (sway if k % 2 else -sway) - w / 2 + rnd.uniform(-1, 1)
        y = 60 - (k + 1) * (64 / (n + 0.4)) + rnd.uniform(-1, 1)
        ink(im, cover(shape, (x, y, w, h)), rgb)
    return im


@decal('footprints_mud', 'Muddy footprints', 'footprints boots mud tracks floor trail', 'horror survival urban military', cat='decal:Footprints;nat:Footprints')
def p_footprints_mud():
    return print_trail(canvas(), boot, 112, (70, 50, 30))


@decal('footprints_bloody', 'Bloody footprints', 'footprints blood boots tracks floor trail', 'horror survival', cat='decal:Footprints')
def p_footprints_bloody():
    return print_trail(canvas(), boot, 113, (110, 10, 8))


def paw(d, P, s):
    circ(d, P, s, 0.5, 0.68, 0.24)
    for u, v in ((0.2, 0.32), (0.4, 0.18), (0.6, 0.18), (0.8, 0.32)):
        circ(d, P, s, u, v, 0.11)


@decal('animal_tracks', 'Animal tracks', 'tracks paws prints animal wolf dog trail mud snow', 'survival prehistoric horror', cat='nat:Tracks')
def p_animal_tracks():
    return print_trail(canvas(), paw, 114, (64, 46, 30), w=7, h=7, n=6, sway=5)


@decal('tyre_tracks', 'Tyre tracks', 'tyre tire tracks tread vehicle mud road', 'urban military survival', cat='decal:Tire tracks')
def p_tyre_tracks():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    n = fbm(64, 64, 115, (8, 4))
    for x0 in (12, 42):
        for y in range(0, 64, 3):
            w = 9
            d.rectangle([x0, y, x0 + w, y + 1], fill=(56, 46, 36))
            d.line([x0 + 2, y + 2, x0 + 7, y + 2], fill=(76, 64, 50))
    import numpy as np
    arr = np.array(im)
    arr[(n < 0.33), 3] = 0
    from PIL import Image
    return Image.fromarray(arr, 'RGBA')


@decal('bullet_holes', 'Bullet holes', 'bullet holes impacts gunfire wall damage', 'military urban horror boomer survival', mount='wall', size=0.5, cat='decal:Bullet holes')
def p_bullet_holes():
    from PIL import ImageDraw
    im = canvas()
    rnd = random.Random(116)
    d = ImageDraw.Draw(im)
    for k in range(7):
        x, y = rnd.uniform(12, 52), rnd.uniform(12, 52)
        for j in range(5):
            a = rnd.uniform(0, math.tau)
            ln = rnd.uniform(3, 7)
            d.line([x, y, x + math.cos(a) * ln, y + math.sin(a) * ln], fill=(60, 58, 56), width=1)
        d.ellipse([x - 3, y - 3, x + 3, y + 3], fill=(110, 106, 100))
        d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=(30, 28, 26))
        d.point((x - 1, y - 1), fill=(10, 10, 10))
    return im


@decal('scorch_mark', 'Scorch mark', 'scorch burn explosion blast soot floor black', 'military boomer horror urban scifi', cat='decal:Scorch marks')
def p_scorch_mark():
    import numpy as np
    im = canvas()
    xs, ys = grid()
    ang = np.arctan2(ys - 32, xs - 32)
    rays = (np.cos(ang * 9) * 0.5 + 0.5) ** 3 * 0.35
    f = 1 - np.sqrt((xs - 32) ** 2 + (ys - 32) ** 2) / (26 * (0.75 + rays)) + (fbm(64, 64, 117, (8, 4, 2)) - 0.5) * 0.7
    layers(im, f, ((0.0, (40, 36, 32)), (0.25, (26, 23, 20)), (0.55, (14, 12, 11))))
    layers(im, blob(32, 32, 4, 118, 0.6), ((0.0, (50, 30, 20)),))
    return im


@decal('burn_marks_wall', 'Burn marks (wall)', 'burn soot fire marks charred wall black', 'horror military urban survival boomer', mount='wall', cat='decal:Burn marks')
def p_burn_marks_wall():
    import numpy as np
    im = canvas()
    xs, ys = grid()
    n = fbm(64, 64, 119, (10, 5, 2))
    width = 6 + (64 - ys) * 0.35
    f = 1 - np.abs(xs - 32 - np.sin(ys / 9) * 4) / width - (1 - ys / 64) * 0.55 + (n - 0.5) * 0.9
    layers(im, f, ((0.0, (46, 40, 34)), (0.2, (28, 25, 22)), (0.45, (16, 14, 12))))
    return im


@decal('scratches_metal', 'Scratches', 'scratches scrapes metal paint wall marks', 'industrial urban scifi horror military', mount='wall', size=0.5, cat='decal:Scratches')
def p_scratches_metal():
    im = canvas()
    strokes(im, 120, 14, (8, 8, 56, 56), (10, 26), 1, (190, 188, 180), angle=20, jitter=12)
    strokes(im, 121, 8, (8, 8, 56, 56), (8, 18), 1, (60, 58, 56), angle=20, jitter=12)
    return im


@decal('claw_marks', 'Claw marks', 'claw marks scratches monster beast wall gouges', 'horror prehistoric survival fantasy', mount='wall', size=0.5, cat='decal:Claw marks')
def p_claw_marks():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    for k in range(4):
        x0, y0 = 14 + k * 8, 8 + abs(k - 1.5) * 3
        pts = [(x0 + t * 10 + math.sin(t * 3) * 1.5, y0 + t * 44) for t in (0, 0.25, 0.5, 0.75, 1.0)]
        d.line(pts, fill=(20, 18, 16), width=3)
        d.line([(x + 2, y) for x, y in pts[1:4]], fill=(150, 145, 135), width=1)
    return im


@decal('dents', 'Dents', 'dents dent damage metal impact wall panel', 'industrial urban military scifi', mount='wall', size=0.5, cat='decal:Dents')
def p_dents():
    import numpy as np
    im = canvas()
    xs, ys = grid()
    for k, (cx_, cy_, r) in enumerate(((22, 24, 11), (42, 40, 8), (40, 18, 5))):
        dd = np.sqrt((xs - cx_) ** 2 + (ys - cy_) ** 2) / r
        inside = dd < 1
        light = ((xs - cx_) + (ys - cy_)) / r
        ink(im, inside & (light > 0.25), (150, 152, 156))
        ink(im, inside & (light < -0.25), (40, 42, 46))
        ink(im, inside & (np.abs(light) <= 0.25), (96, 98, 102))
    return im


@decal('rust_streaks', 'Rust streaks', 'rust streaks stains metal corrosion bolts wall', 'industrial horror survival military', mount='wall', cat='decal:Rust')
def p_rust_streaks():
    import numpy as np
    im = canvas()
    xs, ys = grid()
    n = fbm(64, 64, 122, (6, 3))
    rnd = random.Random(123)
    f = np.full((64, 64), -1.0)
    for k in range(5):
        x, y0 = rnd.uniform(8, 56), rnd.uniform(4, 20)
        ln = rnd.uniform(25, 55)
        w = rnd.uniform(2, 4.5)
        g = 1 - np.abs(xs - x) / (w * (1 + (ys - y0) / ln)) - np.clip((ys - y0) / ln, 0, 9) * 0.9
        g[ys < y0 - 2] = -1
        f = np.maximum(f, g + (n - 0.5) * 0.5)
        layers(im, blob(x, y0, 2.5, 124 + k, 0.3), ((0.0, (90, 40, 20)),))
    layers(im, f, ((0.0, (110, 52, 24)), (0.35, (140, 66, 28))))
    return im


@decal('corrosion', 'Corrosion', 'corrosion patina verdigris oxidised metal green crust', 'industrial horror ancient survival', mount='wall', size=0.5, cat='decal:Corrosion')
def p_corrosion():
    im = canvas()
    f = blob(32, 32, 24, 125, 0.9, cells=(8, 4, 2))
    layers(im, f, ((0.0, (70, 120, 100)), (0.2, (110, 160, 130)), (0.42, (60, 100, 84)), (0.6, (150, 190, 160))))
    drops(im, 126, 18, 32, 32, 28, 0.5, 1.4, (200, 210, 190))
    return im


@decal('cracks_wall', 'Wall cracks', 'cracks crack plaster concrete wall damage', 'horror urban survival military', mount='wall', cat='decal:Cracks')
def p_cracks_wall():
    im = canvas()
    crack_path(im, 127, 32, 4, 90, 16, (34, 32, 30), 0.35)
    crack_path(im, 128, 40, 30, 150, 8, (34, 32, 30), 0.3)
    return im


@decal('cracks_floor', 'Floor cracks', 'cracks crack floor concrete broken damage', 'horror urban survival military', cat='decal:Cracks')
def p_cracks_floor():
    im = canvas()
    for k, a in enumerate((0, 70, 140, 215, 290)):
        crack_path(im, 129 + k, 32, 32, a, 9, (30, 28, 26), 0.3)
    layers(im, blob(32, 32, 3, 134, 0.4), ((0.0, (40, 38, 34)),))
    return im


@decal('leak_stain', 'Leak stain', 'leak water stain wet drip pipe wall damp', 'horror urban industrial survival', mount='wall', cat='decal:Leaks')
def p_leak_stain():
    import numpy as np
    im = canvas()
    xs, ys = grid()
    n = fbm(64, 64, 135, (8, 4, 2))
    f = 1 - np.abs(xs - 32 - np.sin(ys / 7) * 2) / (4 + ys * 0.12) - (ys / 64) * 0.45 + (n - 0.5) * 0.6
    layers(im, f, ((0.0, (64, 66, 60)), (0.3, (48, 52, 48))))
    for x in (30, 34):
        strokes(im, 136 + x, 1, (x, 4, x + 1, 6), (40, 56), 1, (36, 40, 38), angle=90, jitter=2)
    return im


@decal('water_stain', 'Water stain', 'water stain damp ring brown ceiling wall', 'horror urban survival', mount='wall', cat='decal:Water stains')
def p_water_stain():
    import numpy as np
    im = canvas()
    f = blob(32, 30, 22, 137, 0.6, ry=18)
    ring = (f > 0) & (f < 0.12)
    ink(im, f > 0, (120, 100, 70))
    ink(im, ring, (84, 64, 40))
    g = blob(36, 34, 10, 138, 0.6)
    ink(im, (g > 0) & (g < 0.12), (90, 70, 46))
    return im


@decal('mold_patch', 'Black mould', 'mould mold fungus damp wall black patch', 'horror survival urban', mount='wall', cat='decal:Mold')
def p_mold_patch():
    im = canvas()
    f = blob(30, 40, 24, 139, 0.9, ry=20, cells=(6, 3, 2))
    n = fbm(64, 64, 140, (3, 2))
    import numpy as np
    layers(im, np.where(n > 0.45, f, f - 0.3), ((0.0, (40, 46, 34)), (0.2, (24, 28, 20)), (0.45, (12, 14, 10))))
    drops(im, 141, 30, 30, 40, 30, 0.5, 1.3, (30, 34, 26))
    return im


@decal('mildew_spots', 'Mildew', 'mildew spots fuzz damp wall white grey', 'horror survival', mount='wall', size=0.5, cat='decal:Mildew')
def p_mildew_spots():
    im = canvas()
    for k in range(6):
        rnd = random.Random(142 + k)
        layers(im, blob(rnd.uniform(14, 50), rnd.uniform(14, 50), rnd.uniform(4, 9), 150 + k, 0.8), ((0.0, (170, 172, 160)), (0.4, (200, 200, 190))))
    drops(im, 160, 40, 32, 32, 30, 0.4, 1.0, (190, 192, 182))
    return im


@decal('stickers', 'Stickers', 'stickers labels smiley star made_up wall', 'urban horror', mount='wall', size=0.5, cat='decal:Stickers')
def p_stickers():
    from PIL import ImageDraw
    im = canvas()
    ink(im, cover(lambda d, P, s: circ(d, P, s, 0.5, 0.5, 0.5), (6, 6, 20, 20)), (240, 200, 40))
    ink(im, cover(lambda d, P, s: (circ(d, P, s, 0.35, 0.38, 0.07), circ(d, P, s, 0.65, 0.38, 0.07), line(d, P, s, [(0.25, 0.6), (0.5, 0.78), (0.75, 0.6)], 0.08)), (6, 6, 20, 20)), BLACK_I)
    ink(im, cover(lambda d, P, s: p_star(d, P, s), (34, 8, 22, 22)), (200, 40, 160))
    d = ImageDraw.Draw(im)
    d.rectangle([10, 36, 40, 46], fill=(240, 240, 236))
    draw_text(im, 12, 39, 'NO WAY', (200, 30, 20), FONT3)
    d.rounded_rectangle([42, 34, 58, 56], radius=3, fill=(40, 140, 220))
    draw_text(im, 46, 41, 'Z', WHITE_I, FONT5)
    return shade(im, 161, 10)


@decal('warning_tape', 'Warning tape', 'tape warning caution crime_scene barrier yellow', 'horror urban military industrial', mount='wall', cat='decal:Warning tape')
def p_warning_tape():
    from PIL import ImageDraw
    im = canvas()
    for a, off in ((26, 0), (-24, 4)):
        band = canvas(96)
        d = ImageDraw.Draw(band)
        d.rectangle([0, 44, 95, 52], fill=(236, 200, 30))
        for x in range(0, 96, 12):
            d.polygon([(x, 44), (x + 5, 44), (x + 1, 52), (x - 4, 52)], fill=(20, 20, 20))
        band = band.rotate(a, resample=0)
        im.alpha_composite(band.crop((16, 16 + off, 80, 80 + off)))
    return im


@decal('hazard_floor', 'Hazard stripes (floor)', 'hazard stripes floor yellow black warning edge', 'industrial military scifi urban', cat='decal:Hazard stripes;sign:Loading-bay markings')
def p_hazard_floor():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([2, 2, 61, 61], fill=(230, 180, 20))
    for k in range(-8, 16):
        d.polygon([(k * 8, 2), (k * 8 + 4, 2), (k * 8 + 64, 62), (k * 8 + 60, 62)], fill=(24, 22, 20))
    d.rectangle([10, 10, 53, 53], fill=(0, 0, 0, 0))
    text_c(im, 32, 22, 'BAY', (230, 180, 20), FONT5)
    text_c(im, 32, 31, '3', (230, 180, 20), FONT5, 2)
    return shade(im, 162, 12)


@decal('parking_lines', 'Parking bay lines', 'parking lines bay car park floor markings white', 'urban', cat='sign:Parking lines;urb:Road markings')
def p_parking_lines():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    for x in (4, 58):
        d.rectangle([x, 2, x + 2, 61], fill=(230, 230, 220))
    d.rectangle([4, 59, 60, 61], fill=(230, 230, 220))
    text_c(im, 32, 26, 'P4', (230, 230, 220), FONT5, 2)
    return shade(im, 163, 16)


@decal('road_arrow', 'Road arrow marking', 'road marking arrow lane street floor white', 'urban', cat='urb:Road markings')
def p_road_arrow():
    im = canvas()
    ink(im, cover(lambda d, P, s: poly(d, P, [(0.4, 1), (0.4, 0.4), (0.15, 0.4), (0.5, 0.0), (0.85, 0.4), (0.6, 0.4), (0.6, 1)]), (16, 4, 32, 56)), (232, 230, 220))
    return shade(im, 164, 16)


@decal('keep_clear_marking', 'Keep clear marking', 'floor marking keep clear warning text yellow', 'industrial urban military scifi', cat='')
def p_keep_clear_marking():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([3, 14, 60, 49], outline=(230, 190, 30), width=2)
    text_c(im, 32, 20, 'KEEP', (230, 190, 30), FONT5)
    text_c(im, 32, 31, 'CLEAR', (230, 190, 30), FONT5)
    return shade(im, 165, 14)


@decal('dirt_patch', 'Dirt patch', 'dirt mud soil patch floor dirty', 'survival urban horror military', cat='decal:Dirt')
def p_dirt_patch():
    im = canvas()
    layers(im, blob(32, 32, 26, 166, 1.0, cells=(8, 4, 2)), ((0.0, (90, 70, 46)), (0.25, (70, 54, 36)), (0.5, (56, 42, 28))))
    drops(im, 167, 30, 32, 32, 30, 0.5, 1.5, (64, 48, 32))
    return im


@decal('dust_patch', 'Dust', 'dust dusty powder floor grey abandoned', 'horror survival urban', cat='decal:Dust')
def p_dust_patch():
    im = canvas()
    f = blob(32, 32, 28, 168, 1.1, cells=(10, 5, 2))
    n = fbm(64, 64, 169, (2,))
    import numpy as np
    ink(im, (f > 0) & (n > 0.42), (150, 146, 136))
    ink(im, (f > 0.3) & (n > 0.5), (172, 168, 158))
    return im


@decal('cobweb_corner', 'Cobweb (corner)', 'cobweb web spider corner dusty abandoned', 'horror fantasy survival', mount='wall', size=0.5, cat='decal:Cobwebs')
def p_cobweb_corner():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    for k in range(7):
        a = math.radians(k * 15)
        d.line([0, 0, math.cos(a) * 64, math.sin(a) * 64], fill=(206, 206, 200))
    for r_ in (10, 18, 27, 37, 48):
        pts = [(math.cos(math.radians(k * 15)) * r_ * (0.9 + 0.1 * (k % 2)), math.sin(math.radians(k * 15)) * r_ * (0.9 + 0.1 * (k % 2))) for k in range(7)]
        d.line(pts, fill=(190, 190, 184))
    return im


@decal('spider_web', 'Spider web', 'spider web cobweb cave forest horror', 'horror fantasy survival prehistoric', mount='wall', cat='nat:Spider webs;decal:Cobwebs')
def p_spider_web():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    n = 10
    for k in range(n):
        a = k * math.tau / n
        d.line([32, 32, 32 + math.cos(a) * 31, 32 + math.sin(a) * 31], fill=(214, 214, 206))
    rr = 4
    while rr < 30:
        pts = [(32 + math.cos(k * math.tau / n) * rr, 32 + math.sin(k * math.tau / n) * rr) for k in range(n + 1)]
        d.line(pts, fill=(196, 196, 190))
        rr *= 1.32
    d.ellipse([29, 34, 35, 40], fill=(30, 24, 20))
    d.ellipse([30, 31, 34, 35], fill=(40, 30, 24))
    for k in range(4):
        for sx in (-1, 1):
            d.line([32, 36, 32 + sx * (5 + k % 2), 31 + k * 3], fill=(30, 24, 20))
    return im


def moss_img(seed, wall=False):
    import numpy as np
    im = canvas()
    f = blob(32, 40 if wall else 32, 26, seed, 1.0, ry=20 if wall else 24, cells=(8, 4, 2))
    n = fbm(64, 64, seed + 1, (3, 2))
    layers(im, np.where(n > 0.5, f + 0.1, f), ((0.0, (40, 70, 24)), (0.2, (56, 96, 30)), (0.45, (76, 120, 40))))
    drops(im, seed + 2, 25, 32, 36, 30, 0.5, 1.2, (90, 130, 50))
    return im


@decal('moss_floor', 'Moss (floor)', 'moss green ground forest cave damp', 'survival fantasy prehistoric horror ancient', cat='decal:Moss;tree:Moss')
def p_moss_floor():
    return moss_img(170)


@decal('moss_wall', 'Moss (wall)', 'moss green wall stone damp ruin', 'survival fantasy prehistoric horror ancient', mount='wall', cat='decal:Moss;tree:Moss')
def p_moss_wall():
    return moss_img(173, wall=True)


@decal('ivy_wall', 'Ivy (wall)', 'ivy vines climbing plant wall leaves green ruin', 'survival fantasy horror ancient urban', mount='wall',
       cat='decal:Vines;tree:Vines;nat:Vines')
def p_ivy_wall():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    rnd = random.Random(176)
    leaves = []
    for k in range(5):
        x, y = rnd.uniform(14, 50), 63
        a = -90 + rnd.uniform(-20, 20)
        for j in range(16):
            a += rnd.uniform(-25, 25)
            a = max(-150, min(-30, a))
            nx, ny = x + math.cos(math.radians(a)) * 3.5, y + math.sin(math.radians(a)) * 3.5
            d.line([x, y, nx, ny], fill=(70, 50, 30))
            if j % 2 == 0:
                leaves.append((nx + rnd.uniform(-3, 3), ny + rnd.uniform(-2, 2)))
            x, y = nx, ny
            if y < 4:
                break
    for k, (x, y) in enumerate(leaves):
        c = ((40, 90, 30), (56, 116, 36), (30, 70, 24))[k % 3]
        d.polygon([(x, y - 3), (x + 3, y), (x, y + 3), (x - 3, y)], fill=c)
        d.point((x - 1, y - 1), fill=(90, 150, 60))
    return im


@decal('grime_wall', 'Grime', 'grime dirt filth wall bottom stains dirty', 'horror urban survival industrial', mount='wall', cat='decal:Grime')
def p_grime_wall():
    import numpy as np
    im = canvas()
    xs, ys = grid()
    n = fbm(64, 64, 177, (10, 5, 2))
    f = (ys / 64) * 1.2 - 0.55 + (n - 0.5) * 0.9
    layers(im, f, ((0.0, (66, 60, 48)), (0.25, (50, 46, 36)), (0.5, (38, 34, 26))))
    strokes(im, 178, 10, (4, 20, 60, 40), (6, 16), 1, (60, 54, 42), angle=90, jitter=4)
    return im


@decal('peeling_paint', 'Peeling paint', 'peeling paint flakes wall old damaged', 'horror urban survival', mount='wall', cat='decal:Peeling paint')
def p_peeling_paint():
    import numpy as np
    im = canvas()
    for k in range(5):
        rnd = random.Random(179 + k)
        cx_, cy_ = rnd.uniform(12, 52), rnd.uniform(12, 52)
        f = blob(cx_, cy_, rnd.uniform(6, 12), 185 + k, 0.9, cells=(4, 2))
        ink(im, (f > 0) & (f < 0.18), (210, 206, 190))
        ink(im, f >= 0.18, (120, 110, 96))
        ink(im, (f > 0.18) & (f < 0.26), (80, 72, 62))
    return im


@decal('broken_plaster', 'Broken plaster', 'broken plaster hole wall bricks lath damage', 'horror urban survival military', mount='wall', cat='decal:Broken plaster')
def p_broken_plaster():
    import numpy as np
    from PIL import ImageDraw
    im = canvas()
    f = blob(32, 32, 20, 190, 0.8, ry=16, cells=(6, 3))
    ink(im, (f > -0.06) & (f <= 0.05), (200, 196, 184))
    hole = f > 0.05
    brick = canvas()
    d = ImageDraw.Draw(brick)
    d.rectangle([0, 0, 63, 63], fill=(70, 64, 58))
    for row in range(8):
        y = row * 8
        off = 6 if row % 2 else 0
        for x in range(-12 + off, 64, 13):
            d.rectangle([x + 1, y + 1, x + 11, y + 6], fill=(140, 62, 40) if (x + row) % 3 else (120, 52, 34))
    arr = np.array(im)
    barr = np.array(brick)
    arr[hole] = barr[hole]
    ink2 = (f > 0.05) & (f < 0.1)
    arr[ink2, :3] = (40, 34, 30)
    from PIL import Image
    im = Image.fromarray(arr, 'RGBA')
    drops(im, 191, 10, 32, 56, 10, 0.8, 1.8, (190, 186, 174))
    return im


@decal('shattered_glass', 'Shattered glass', 'glass shards broken window floor', 'horror urban survival military', cat='decal:Shattered glass')
def p_shattered_glass():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    rnd = random.Random(192)
    for k in range(26):
        x, y = rnd.gauss(32, 12), rnd.gauss(32, 12)
        r_ = rnd.uniform(1.5, 5)
        a = rnd.uniform(0, math.tau)
        pts = [(x + math.cos(a + j * 2.1 + rnd.uniform(-0.4, 0.4)) * r_ * rnd.uniform(0.6, 1.2), y + math.sin(a + j * 2.1) * r_) for j in range(3)]
        d.polygon(pts, fill=(170, 200, 205))
        d.line(pts[:2], fill=(230, 245, 245))
    return im


@decal('shell_casings', 'Shell casings', 'shell casings brass bullets spent ammo floor', 'military urban boomer survival', size=0.5, cat='decal:Shell casings')
def p_shell_casings():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    rnd = random.Random(193)
    for k in range(18):
        x, y = rnd.gauss(32, 11), rnd.gauss(32, 11)
        a = rnd.uniform(0, math.pi)
        dx, dy = math.cos(a) * 3, math.sin(a) * 3
        d.line([x - dx, y - dy, x + dx, y + dy], fill=(176, 130, 40), width=2)
        d.point((x + dx, y + dy), fill=(110, 80, 24))
        d.point((x - dx * 0.5, y - dy * 0.5), fill=(230, 190, 90))
    return im


@decal('debris_scatter', 'Debris', 'debris rubble chunks concrete papers floor mess', 'horror urban military survival', cat='decal:Debris')
def p_debris_scatter():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    rnd = random.Random(194)
    for k in range(30):
        x, y = rnd.uniform(6, 58), rnd.uniform(6, 58)
        r_ = rnd.uniform(1, 4)
        g = rnd.choice(((120, 116, 108), (96, 92, 86), (140, 136, 126), (80, 70, 60)))
        d.polygon(ngon(rnd.choice((4, 5)), r_, rnd.random()) and [(x + px, y + py) for px, py in ngon(rnd.choice((4, 5)), r_, rnd.random())], fill=g)
    for k in range(3):
        x, y = rnd.uniform(10, 50), rnd.uniform(10, 50)
        d.polygon([(x, y), (x + 7, y + 2), (x + 5, y + 9), (x - 2, y + 7)], fill=(210, 206, 192))
    return im


@decal('carving_relief', 'Carved relief', 'carving relief ancient stone serpent sun temple wall', 'ancient fantasy', mount='wall', cat='decal:Ancient carvings;anc:Stone reliefs')
def p_carving_relief():
    im, (x0, y0, x1, y1) = plate_img(58, 58, (150, 132, 104), rnd_=2, seed=195, wear=20)
    shapes = (lambda d, P, s: p_sun(d, P, s), lambda d, P, s: line(d, P, s, [(0.05, 0.6), (0.2, 0.4), (0.35, 0.6), (0.5, 0.4), (0.65, 0.6), (0.8, 0.4), (0.92, 0.5)], 0.08))
    for k, (fn, box) in enumerate(((shapes[0], (x0 + 15, y0 + 4, 28, 28)), (shapes[1], (x0 + 5, y0 + 34, 48, 18)))):
        m = cover(fn, box)
        import numpy as np
        ink(im, np.roll(np.roll(m, 1, 0), 1, 1) > 0.45, (186, 170, 140))
        ink(im, m > 0.45, (96, 84, 64))
    return im


@decal('inscription_wall', 'Wall inscription', 'inscription carved letters glyphs wall ancient temple', 'ancient fantasy horror', mount='wall', cat='decal:Inscriptions')
def p_inscription_wall():
    im = canvas()
    for r_ in range(5):
        m = cover(lambda d, P, s, r_=r_: glyph_row(d, P, s, 200 + r_, 8), (4, 6 + r_ * 11, 56, 8))
        ink(im, m > 0.35, (60, 50, 40))
    return im


@decal('mural_hunt', 'Painted mural', 'mural painting wall ancient hunters animals ochre', 'ancient prehistoric fantasy', mount='wall', cat='decal:Murals;anc:Stone reliefs')
def p_mural_hunt():
    from PIL import ImageDraw
    im, (x0, y0, x1, y1) = plate_img(60, 44, (190, 160, 110), rnd_=0, seed=205, wear=18)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 + 2, y0 + 2, x1 - 2, y0 + 4], fill=(140, 50, 30))
    d.rectangle([x0 + 2, y1 - 4, x1 - 2, y1 - 2], fill=(140, 50, 30))

    def beast(d, P, s):
        poly(d, P, [(0.1, 0.35), (0.7, 0.3), (0.9, 0.15), (1.0, 0.25), (0.85, 0.45), (0.8, 0.7), (0.72, 1.0), (0.66, 0.7), (0.3, 0.7), (0.25, 1.0), (0.18, 0.7), (0.0, 0.5)])

    def man(d, P, s):
        circ(d, P, s, 0.5, 0.1, 0.12)
        line(d, P, s, [(0.5, 0.2), (0.5, 0.6)], 0.14)
        line(d, P, s, [(0.5, 0.6), (0.25, 1.0)], 0.12)
        line(d, P, s, [(0.5, 0.6), (0.75, 1.0)], 0.12)
        line(d, P, s, [(0.5, 0.3), (0.95, 0.15)], 0.1)
        line(d, P, s, [(0.0, 0.5), (1.4, -0.1)], 0.06)
    ink(im, cover(beast, (x0 + 26, y0 + 12, 28, 20)), (120, 40, 24))
    for k in range(2):
        ink(im, cover(man, (x0 + 5 + k * 10, y0 + 13 + k * 2, 9, 20)), (40, 28, 20))
    ink(im, cover(lambda d, P, s: p_sun(d, P, s), (x0 + 6, y0 + 6, 8, 8)), (140, 50, 30))
    return im


@decal('mosaic_fragment', 'Mosaic fragment', 'mosaic tiles floor ancient roman pattern broken', 'ancient fantasy', cat='decal:Mosaic fragments')
def p_mosaic_fragment():
    import numpy as np
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 63, 63], fill=(118, 110, 96))
    cols = ((200, 190, 160), (40, 80, 120), (150, 50, 30), (210, 170, 60), (60, 60, 56))
    for y in range(0, 64, 3):
        for x in range(0, 64, 3):
            u, v = (x - 32) / 32, (y - 32) / 32
            r_ = math.sqrt(u * u + v * v)
            if r_ < 0.3:
                c = cols[3]
            elif r_ < 0.42:
                c = cols[2]
            elif r_ < 0.7 and int((math.atan2(v, u) + math.pi) / (math.pi / 6)) % 2:
                c = cols[1]
            elif abs(u) > 0.82 or abs(v) > 0.82:
                c = cols[4]
            else:
                c = cols[0]
            d.rectangle([x, y, x + 1, y + 1], fill=c)
    f = blob(28, 30, 34, 206, 0.6, cells=(8, 4))
    arr = np.array(im)
    arr[f < 0, 3] = 0
    from PIL import Image
    return Image.fromarray(arr, 'RGBA')


@decal('fossil_imprint', 'Fossil imprint', 'fossil ammonite imprint rock stone prehistoric', 'prehistoric ancient survival', mount='wall', size=0.5, cat='decal:Fossils;nat:Fossils')
def p_fossil_imprint():
    from PIL import ImageDraw
    im = canvas()
    layers(im, blob(32, 32, 27, 207, 0.4), ((0.0, (150, 136, 110)), (0.2, (166, 152, 124))))
    d = ImageDraw.Draw(im)
    pts = []
    for k in range(60):
        t = k / 59 * 3.2 * math.pi
        rr = 2 + t * 1.8
        pts.append((30 + math.cos(t) * rr, 30 + math.sin(t) * rr))
    d.line(pts, fill=(90, 76, 56), width=2)
    for k in range(0, 60, 4):
        x, y = pts[k]
        d.line([x, y, 30 + (x - 30) * 0.75, 30 + (y - 30) * 0.75], fill=(110, 96, 72))
    return im


@decal('puddle', 'Puddle', 'puddle water wet floor rain reflection', 'horror urban survival', cat='')
def p_puddle():
    im = canvas()
    f = blob(32, 32, 24, 208, 0.5, ry=17)
    layers(im, f, ((0.0, (60, 74, 84)), (0.1, (72, 90, 104)), (0.45, (84, 104, 120))))
    layers(im, blob(24, 27, 8, 209, 0.6, ry=2.5), ((0.0, (150, 170, 184)),))
    return im


@decal('oil_stain', 'Oil stain', 'oil stain spill garage black floor slick', 'urban industrial military survival', cat='')
def p_oil_stain():
    im = canvas()
    f = blob(32, 32, 20, 210, 0.6, ry=16)
    layers(im, f, ((0.0, (24, 24, 26)), (0.2, (14, 14, 16))))
    layers(im, blob(28, 29, 5, 211, 0.6, ry=2), ((0.0, (60, 44, 80)),))
    layers(im, blob(36, 34, 4, 212, 0.6, ry=2), ((0.0, (40, 70, 70)),))
    drops(im, 213, 8, 32, 32, 25, 0.6, 1.6, (20, 20, 22))
    return im


@decal('toxic_slime', 'Toxic slime', 'slime toxic ooze acid glowing green floor', 'horror scifi boomer industrial', light=L('#7aff3a', 2), cat='')
def p_toxic_slime():
    im = canvas()
    f = blob(32, 32, 22, 214, 0.7, ry=18)
    layers(im, f, ((0.0, (40, 110, 20)), (0.12, (80, 180, 30)), (0.4, (140, 230, 60))))
    drops(im, 215, 14, 32, 32, 28, 0.8, 2.2, (90, 190, 40))
    drops(im, 216, 6, 32, 32, 14, 0.6, 1.2, (200, 255, 140))
    return im


def spray_text(im, text, x, y, col, scale=2, seed=1, font=None):
    """Hand-painted letters: the pixel font scaled up and roughened, with a few runs."""
    import numpy as np
    from PIL import ImageDraw
    layer = canvas()
    draw_text(layer, x, y, text, col, font or FONT5, scale)
    arr = np.array(layer)
    n = fbm(64, 64, seed, (2,))
    vis = arr[..., 3] > 0
    grow = vis.copy()
    grow[1:, :] |= vis[:-1, :] & (n[1:, :] > 0.6)
    grow[:, 1:] |= vis[:, :-1] & (n[:, 1:] > 0.62)
    arr[grow] = (*col, 255)
    from PIL import Image
    layer = Image.fromarray(arr, 'RGBA')
    d = ImageDraw.Draw(layer)
    rnd = random.Random(seed)
    for _ in range(5):
        cols_ = np.where(grow.any(axis=0))[0]
        if not len(cols_):
            break
        cx_ = int(rnd.choice(cols_))
        rows = np.where(grow[:, cx_])[0]
        y0 = rows.max()
        d.line([cx_, y0, cx_, y0 + rnd.randint(2, 8)], fill=col)
    im.alpha_composite(layer)
    return im


@decal('graffiti_tag', 'Graffiti tag', 'graffiti tag spray paint street wall urban made_up', 'urban horror survival', mount='wall', cat='sign:Graffiti')
def p_graffiti_tag():
    import numpy as np
    im = canvas()
    layer = canvas()
    draw_text(layer, 6, 18, 'ZEK', (40, 200, 230), FONT5, 3)
    arr = np.array(layer)
    vis = arr[..., 3] > 0
    out = vis.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            out |= np.roll(np.roll(vis, dy, 0), dx, 1)
    ink(im, out & ~vis, (20, 20, 30))
    ink(im, vis, (40, 200, 230))
    ink(im, vis & (np.indices((64, 64))[0] > 32), (220, 60, 160))
    ink(im, cover(lambda d, P, s: p_star(d, P, s), (48, 6, 12, 12)), (240, 220, 40))
    strokes(im, 217, 3, (8, 44, 56, 50), (20, 40), 2, (220, 60, 160), angle=-5, jitter=4)
    return im


@decal('graffiti_run', 'Scrawled warning: RUN', 'graffiti run warning scrawl blood horror wall paint', 'horror survival', mount='wall', cat='sign:Graffiti')
def p_graffiti_run():
    im = canvas()
    spray_text(im, 'RUN', 6, 20, (150, 16, 12), 3, 218)
    return im


@decal('graffiti_skull', 'Stencil skull graffiti', 'graffiti skull stencil spray wall urban gang', 'urban horror survival', mount='wall', cat='sign:Graffiti')
def p_graffiti_skull():
    im = canvas()
    ink(im, cover(p_skull, (14, 6, 36, 40)), (236, 234, 226))
    ink(im, cover(lambda d, P, s: (line(d, P, s, [(0.0, 0.0), (1.0, 1.0)], 0.12), line(d, P, s, [(1.0, 0.0), (0.0, 1.0)], 0.12)), (10, 40, 44, 18)), (236, 234, 226))
    import numpy as np
    arr = np.array(im)
    n = fbm(64, 64, 219, (2,))
    arr[(arr[..., 3] > 0) & (n < 0.3), 3] = 0
    from PIL import Image
    return Image.fromarray(arr, 'RGBA')


@decal('ancient_symbols', 'Painted ancient symbols', 'symbols ancient spiral sun painted ochre cave wall', 'ancient prehistoric fantasy', mount='wall', size=0.5, cat='')
def p_ancient_symbols():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    pts = [(20 + math.cos(t / 10) * t / 3.2, 22 + math.sin(t / 10) * t / 3.2) for t in range(0, 60)]
    d.line(pts, fill=(160, 70, 30), width=2)
    ink(im, cover(lambda d, P, s: p_sun(d, P, s), (34, 8, 24, 24)), (180, 120, 40))
    for k in range(5):
        d.ellipse([10 + k * 10, 46, 14 + k * 10, 50], fill=(160, 70, 30))
    d.line([8, 56, 56, 56], fill=(120, 50, 24), width=2)
    return shade(im, 220, 12)


@decal('military_stencil', 'Military stencil marking', 'military stencil marking sector number wall army', 'military scifi industrial', mount='wall', cat='')
def p_military_stencil():
    from PIL import ImageDraw
    im = canvas()
    text_c(im, 32, 12, 'SECTOR', (220, 210, 170), FONT5)
    text_c(im, 32, 22, '7', (220, 210, 170), FONT5, 3)
    ink(im, cover(lambda d, P, s: p_arrow(d, P, s), (18, 46, 28, 12)), (220, 210, 170))
    import numpy as np
    arr = np.array(im)
    n = fbm(64, 64, 221, (2,))
    arr[(arr[..., 3] > 0) & (n < 0.2), 3] = 0
    from PIL import Image
    return Image.fromarray(arr, 'RGBA')


@decal('leaves_scatter', 'Fallen leaves', 'leaves fallen autumn ground forest floor', 'survival horror fantasy urban', cat='nat:Fallen leaves', pack='nature')
def p_leaves_scatter():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    rnd = random.Random(222)
    cols = ((150, 70, 20), (180, 110, 30), (120, 40, 16), (160, 130, 40), (90, 60, 26))
    for k in range(60):
        x, y = rnd.uniform(4, 60), rnd.uniform(4, 60)
        a = rnd.uniform(0, math.tau)
        L_ = rnd.uniform(2.5, 4.5)
        dx, dy = math.cos(a) * L_, math.sin(a) * L_
        pts = [(x - dx, y - dy), (x - dy * 0.5, y + dx * 0.5), (x + dx, y + dy), (x + dy * 0.5, y - dx * 0.5)]
        c = rnd.choice(cols)
        d.polygon(pts, fill=c)
        d.line([pts[0], pts[2]], fill=tuple(max(0, v - 40) for v in c))
    return im


@decal('feathers', 'Feathers', 'feathers bird nest ground scattered white', 'survival horror prehistoric', size=0.5, cat='nat:Feathers', pack='nature')
def p_feathers():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    rnd = random.Random(223)
    for k in range(7):
        x, y = rnd.uniform(14, 50), rnd.uniform(14, 50)
        a = rnd.uniform(0, math.tau)
        ln = rnd.uniform(10, 18)
        dx, dy = math.cos(a), math.sin(a)
        c = rnd.choice(((220, 216, 206), (140, 120, 100), (60, 56, 52)))
        for t in range(int(ln)):
            w = math.sin(t / ln * math.pi) * 3.2
            px, py = x + dx * t, y + dy * t
            d.line([px - dy * w, py + dx * w, px + dy * w, py - dx * w], fill=c)
        d.line([x - dx * 3, y - dy * 3, x + dx * ln, y + dy * ln], fill=(240, 236, 226))
    return im


@decal('pebbles', 'Pebbles', 'pebbles gravel stones small ground beach river', 'survival prehistoric ancient', cat='nat:Pebbles', pack='nature')
def p_pebbles():
    from PIL import ImageDraw
    im = canvas()
    d = ImageDraw.Draw(im)
    rnd = random.Random(224)
    for k in range(70):
        x, y = rnd.gauss(32, 13), rnd.gauss(32, 13)
        rx, ry = rnd.uniform(1.2, 3.2), rnd.uniform(1.0, 2.4)
        g = rnd.choice(((130, 126, 118), (110, 104, 96), (150, 140, 124), (90, 86, 80), (160, 156, 150)))
        d.ellipse([x - rx, y - ry, x + rx, y + ry], fill=g)
        d.point((x - rx * 0.4, y - ry * 0.4), fill=tuple(min(255, v + 40) for v in g))
    return im


@decal('grass_patch', 'Grass patch (ground cover)', 'grass ground cover lawn patch green floor', 'survival urban fantasy prehistoric', cat='tree:Grasses and ground cover', pack='plants')
def p_grass_patch():
    import numpy as np
    from PIL import ImageDraw
    im = canvas()
    f = blob(32, 32, 28, 225, 1.0, cells=(8, 4, 2))
    layers(im, f, ((0.0, (50, 90, 30)), (0.3, (60, 110, 36))))
    d = ImageDraw.Draw(im)
    rnd = random.Random(226)
    for k in range(160):
        x, y = rnd.uniform(2, 62), rnd.uniform(2, 62)
        if f[int(y), int(x)] > 0.05:
            d.line([x, y, x + rnd.uniform(-1, 1), y - rnd.uniform(1, 3)], fill=rnd.choice(((80, 140, 46), (40, 80, 24), (100, 160, 60))))
    return im


@decal('water_lilies', 'Water lilies', 'water lilies lily pads pond flowers floating', 'survival fantasy prehistoric ancient', cat='tree:Water lilies', pack='plants')
def p_water_lilies():
    im = canvas()
    rnd = random.Random(227)
    for k in range(7):
        x, y, rr = rnd.uniform(10, 54), rnd.uniform(10, 54), rnd.uniform(5, 9)
        a = rnd.uniform(0, 360)
        ink(im, cover(lambda d, P, s, a=a: d.pieslice([*P(0, 0), *P(1, 1)], a + 25, a + 360, fill=255), (x - rr, y - rr, rr * 2, rr * 2)), (50, 110, 40))
        ink(im, cover(lambda d, P, s, a=a: d.pieslice([*P(0.15, 0.15), *P(0.85, 0.85)], a + 25, a + 360, fill=255), (x - rr, y - rr, rr * 2, rr * 2)), (64, 132, 48))
        if k % 3 == 0:
            ink(im, cover(lambda d, P, s: p_star(d, P, s, 6, 0.45), (x - 3, y - 4, 7, 7)), (236, 200, 220))
            ink(im, cover(lambda d, P, s: circ(d, P, s, 0.5, 0.5, 0.15), (x - 3, y - 4, 7, 7)), (240, 210, 60))
    return im


# --------------------------------------------------------------------- medical and lab

def MED_STEEL():
    return pm((0.5, 0.52, 0.54), 0.85, 0.3)


def caster(p, x, y, r=0.035):
    bx(p, 0.03, 0.03, 0.05, x=x, y=y, z=r * 1.4, m=MED_STEEL(), bev=0.004)
    cx(p, r, 0.025, x=x, y=y, z=r, m=RUBBER(), axis='X')


@prop('medical_cart', 'Medical cart', 'medical', 'cart trolley medical hospital drawers supplies', 'horror urban', turn=-22, elev=14,
      cat='hor:Medical carts')
def b_medical_cart(r):
    body, drawer_m, steel = pm((0.55, 0.6, 0.62), 0.2, 0.4), pm((0.2, 0.4, 0.6), 0.1, 0.45), MED_STEEL()
    W, D = 0.7, 0.5
    for sx in (-1, 1):
        for sy in (-1, 1):
            caster(r, sx * (W / 2 - 0.05), sy * (D / 2 - 0.05))
    bx(r, W, D, 0.82, z=0.1, m=body, bev=0.012)
    for i in range(4):
        bx(r, W - 0.06, 0.02, 0.15, y=-D / 2 - 0.005, z=0.14 + i * 0.18, m=drawer_m, bev=0.006)
        bx(r, 0.25, 0.03, 0.025, y=-D / 2 - 0.02, z=0.25 + i * 0.18, m=steel, bev=0.006)
    bx(r, W + 0.06, D + 0.06, 0.03, z=0.92, m=steel, bev=0.006)
    for sx in (-1, 1):
        rd(r, (sx * (W / 2 + 0.03), -D / 2, 0.98), (sx * (W / 2 + 0.03), D / 2, 0.98), 0.012, steel)
    rd(r, (-W / 2 - 0.05, -0.15, 0.85), (-W / 2 - 0.05, 0.15, 0.85), 0.015, steel)
    for k, (x, y, c) in enumerate(((-0.2, -0.1, (0.6, 0.5, 0.3)), (-0.1, 0.05, (0.3, 0.12, 0.05)), (0.0, -0.08, (0.6, 0.62, 0.62)))):
        cy(r, 0.03, 0.12, x=x, y=y, z=0.95, m=glass(c, 0.7))
        cy(r, 0.02, 0.025, x=x, y=y, z=1.07, m=WHITE())
    bx(r, 0.22, 0.16, 0.06, x=0.18, y=0.0, z=0.95, m=pm((0.6, 0.05, 0.05), 0, 0.5), bev=0.01)
    cy(r, 0.09, 0.05, x=0.2, y=0.15, z=0.95, m=steel, r2=0.1)


@prop('exam_table', 'Examination table', 'medical', 'exam table examination clinic doctor medical couch', 'horror urban', views=5, elev=14,
      cat='hor:Examination tables', fit=True)
def b_exam_table(r):
    base, pad, paper, steel = pm((0.55, 0.55, 0.52), 0.1, 0.4), pm((0.12, 0.3, 0.32), 0, 0.45), PAPER(), MED_STEEL()
    L, W = 1.72, 0.66
    bx(r, L - 0.3, W - 0.08, 0.55, m=base, bev=0.02)
    for i in range(3):
        bx(r, 0.4, 0.02, 0.18, x=-0.5 + i * 0.5, y=-W / 2 + 0.035, z=0.22, m=base, bev=0.006)
        bx(r, 0.12, 0.03, 0.02, x=-0.5 + i * 0.5, y=-W / 2 + 0.02, z=0.35, m=steel, bev=0.004)
    bx(r, L, W, 0.1, z=0.55, m=pad, bev=0.03)
    h = E(r, L / 2 - 0.3, 0, 0.6, ry=-28)
    bx(h, 0.62, W, 0.1, x=0.3, z=0.0, m=pad, bev=0.03)
    bx(r, L - 0.62, W - 0.18, 0.005, x=-0.31, z=0.65, m=paper, bev=0)
    cx(r, 0.06, W - 0.1, x=-L / 2 + 0.06, z=0.68, m=paper, axis='Y')
    bx(r, 0.32, 0.26, 0.18, x=-0.3, y=-W / 2 - 0.13, m=steel, bev=0.01)


@prop('stretcher_field', 'Field stretcher', 'military', 'stretcher litter field medic army canvas', 'military survival horror', turn=18, elev=22, solid=False,
      cat='mil:Field stretchers')
def b_stretcher_field(r):
    pole, canvas_m = pm((0.2, 0.15, 0.08), 0.0, 0.6), CLOTH((0.2, 0.24, 0.12))
    L = 2.0
    for sy in (-1, 1):
        cx(r, 0.025, L, y=sy * 0.29, z=0.12, m=pole)
        for x in (-0.6, 0.6):
            rd(r, (x, sy * 0.28, 0.1), (x + 0.05, sy * 0.28, 0.0), 0.02, STEEL_D())
    bx(r, L - 0.5, 0.56, 0.02, z=0.11, m=canvas_m, bev=0.005)
    for x in (-0.6, 0.6):
        cx(r, 0.015, 0.58, x=x, z=0.1, m=STEEL_D(), axis='Y')
    bx(r, 0.4, 0.5, 0.06, x=-0.6, z=0.13, m=CLOTH((0.3, 0.3, 0.26)), rot=(0, 0, 8), bev=0.02)
    for k in range(2):
        bx(r, 0.06, 0.6, 0.012, x=-0.1 + k * 0.5, z=0.13, m=pm((0.05, 0.05, 0.05), 0, 0.8), bev=0)


@prop('vitals_monitor', 'Patient monitor', 'medical', 'monitor vitals heart ecg hospital screen stand', 'horror urban scifi', turn=-16, elev=10, solid=False,
      cat='hor:Monitors')
def b_vitals_monitor(r):
    steel, case = MED_STEEL(), pm((0.5, 0.52, 0.5), 0.0, 0.45)
    for k in range(5):
        a = R(k * 72 + 18)
        rd(r, (0, 0, 0.08), (math.cos(a) * 0.28, math.sin(a) * 0.28, 0.06), 0.02, steel)
        caster(r, math.cos(a) * 0.28, math.sin(a) * 0.28, 0.03)
    cy(r, 0.022, 1.05, z=0.08, m=steel)
    bx(r, 0.42, 0.18, 0.34, z=1.1, m=case, bev=0.02)
    bx(r, 0.34, 0.01, 0.24, x=-0.02, y=-0.092, z=1.15, m=pm((0.01, 0.02, 0.02), 0, 0.2), bev=0)
    g, y_ = gm((0.2, 1.0, 0.35), 5), -0.1
    pts = [(-0.17, 1.3), (-0.1, 1.3), (-0.08, 1.36), (-0.06, 1.22), (-0.04, 1.3), (0.15, 1.3)]
    for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
        rd(r, (x0, y_, z0), (x1, y_, z1), 0.008, g)
    for k, c in enumerate(((1.0, 0.85, 0.2), (0.3, 0.7, 1.0))):
        rd(r, (-0.17, y_, 1.21 - k * 0.04), (0.08 - k * 0.06, y_, 1.21 - k * 0.04), 0.008, gm(c, 4))
    bx(r, 0.05, 0.01, 0.04, x=0.14, y=y_, z=1.17, m=gm((1.0, 0.2, 0.1), 5), bev=0)
    rd(r, (0.21, 0, 1.2), (0.3, 0.05, 0.9), 0.008, pm((0.5, 0.5, 0.45)))


@prop('oxygen_tanks', 'Oxygen tanks on a trolley', 'medical', 'oxygen tanks cylinders gas medical trolley hospital', 'horror urban military', turn=-12, elev=12,
      cat='hor:Oxygen tanks')
def b_oxygen_tanks(r):
    green, white, steel = pm((0.08, 0.3, 0.12), 0.3, 0.45), WHITE(), STEEL()
    bx(r, 0.48, 0.32, 0.03, z=0.04, m=steel, bev=0.006)
    for sx in (-1, 1):
        cx(r, 0.07, 0.04, x=sx * 0.24, y=0.12, z=0.07, m=RUBBER(), axis='X')
        rd(r, (sx * 0.22, 0.14, 0.05), (sx * 0.22, 0.16, 1.1), 0.016, steel)
    rd(r, (-0.22, 0.16, 1.1), (0.22, 0.16, 1.1), 0.016, steel)
    for k, x in enumerate((-0.11, 0.11)):
        cy(r, 0.1, 0.9, x=x, z=0.07, m=green, seg=24)
        M.dome(r, 0.1, (x, 0, 0.97), (1, 1, 0.6), white, 'dome')
        cy(r, 0.025, 0.06, x=x, z=1.03, m=BRASS())
        cx(r, 0.03, 0.03, x=x, y=-0.03, z=1.07, m=steel, axis='Y')
    rd(r, (-0.11, -0.04, 1.08), (0.25, -0.15, 0.7), 0.01, pm((0.2, 0.5, 0.25), 0, 0.5))
    tor(r, 0.11, 0.012, -0.11, 0, 0.6, m=steel, seg=20)


@prop('surgical_tray', 'Instrument tray stand', 'medical', 'surgical tray instruments scalpel operating mayo stand', 'horror urban', turn=-10, elev=22, solid=False,
      cat='hor:Medical trays')
def b_surgical_tray(r):
    steel = MED_STEEL()
    for k in range(3):
        a = R(k * 120 + 30)
        rd(r, (0, 0, 0.06), (math.cos(a) * 0.25, math.sin(a) * 0.25, 0.03), 0.018, steel)
        caster(r, math.cos(a) * 0.25, math.sin(a) * 0.25, 0.03)
    cy(r, 0.02, 0.85, z=0.05, m=steel)
    rd(r, (0, 0, 0.88), (0, -0.1, 0.9), 0.02, steel)
    bx(r, 0.55, 0.38, 0.03, y=-0.12, z=0.9, m=steel, bev=0.006)
    for sy in (-1, 1):
        bx(r, 0.55, 0.012, 0.03, y=-0.12 + sy * 0.19, z=0.92, m=steel, bev=0)
    bx(r, 0.45, 0.28, 0.004, y=-0.12, z=0.93, m=pm((0.1, 0.3, 0.35), 0, 0.8), bev=0)
    for k in range(7):
        x = -0.18 + k * 0.06
        bx(r, 0.018, 0.2 - (k % 3) * 0.03, 0.01, x=x, y=-0.12, z=0.935, m=CHROME(), rot=(0, 0, (k % 2) * 6), bev=0)
    bl(r, 0.04, 0.2, -0.05, 0.95, m=pm((0.5, 0.05, 0.04), 0, 0.3), s=(1.4, 1, 0.4))


@prop('surgical_lamp', 'Surgical lamp', 'medical', 'lamp surgical operating light theatre hospital', 'horror urban scifi', turn=-20, elev=10, solid=False,
      light=L('#f2f6ff', 3), cat='hor:Surgical lights')
def b_surgical_lamp(r):
    steel, white = MED_STEEL(), pm((0.7, 0.72, 0.72), 0.1, 0.35)
    for k in range(4):
        a = R(k * 90 + 45)
        rd(r, (0, 0, 0.06), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.04), 0.02, steel)
        caster(r, math.cos(a) * 0.3, math.sin(a) * 0.3, 0.03)
    cy(r, 0.03, 1.5, z=0.05, m=steel)
    rd(r, (0, 0, 1.55), (-0.45, 0, 1.75), 0.025, steel)
    rd(r, (-0.45, 0, 1.75), (-0.5, 0, 1.6), 0.02, steel)
    h = E(r, -0.5, 0, 1.55, rx=-25)
    M.dome(h, 0.3, (0, 0, 0), (1, 1, 0.35), white, 'dome')
    cy(h, 0.3, 0.03, z=-0.03, m=white, seg=32)
    for k in range(6):
        a = k * math.tau / 6
        cy(h, 0.06, 0.012, x=math.cos(a) * 0.18, y=math.sin(a) * 0.18, z=-0.04, m=gm((1, 1, 0.95), 12))
    cy(h, 0.07, 0.012, z=-0.04, m=gm((1, 1, 0.95), 12))
    lamp_light(r, -0.5, -0.1, 1.3, 0.5, (0.95, 0.97, 1.0))


@prop('privacy_screen', 'Privacy screen', 'medical', 'screen privacy curtain hospital ward folding divider', 'horror urban', turn=-8, elev=8, solid=False,
      cat='hor:Privacy curtains')
def b_privacy_screen(r):
    steel, cloth = MED_STEEL(), CLOTH((0.42, 0.55, 0.5))
    for k, (x, a) in enumerate(((-0.6, 25), (0.0, 0), (0.6, -25))):
        p = E(r, x, (abs(k - 1)) * -0.12, 0, rz=a)
        for sx in (-1, 1):
            cy(p, 0.015, 1.7, x=sx * 0.28, z=0.06, m=steel)
            caster(p, sx * 0.28, 0, 0.03)
        rd(p, (-0.28, 0, 1.76), (0.28, 0, 1.76), 0.015, steel)
        for j in range(6):
            cy(p, 0.035, 1.35, x=-0.23 + j * 0.092, y=(j % 2) * 0.02, z=0.35, m=cloth, seg=10)


@prop('medical_waste_bin', 'Medical waste bin', 'medical', 'bin waste clinical sharps hospital yellow', 'horror urban', size=0.5, turn=-15, elev=16, solid=False,
      cat='hor:Medical waste bins')
def b_medical_waste_bin(r):
    yel, red = pm((0.75, 0.55, 0.03), 0, 0.45), pm((0.55, 0.05, 0.03), 0, 0.45)
    bx(r, 0.38, 0.32, 0.5, m=yel, bev=0.02)
    bx(r, 0.4, 0.34, 0.06, z=0.5, m=red, bev=0.015)
    bx(r, 0.2, 0.02, 0.12, y=-0.165, z=0.25, m=WHITE(), bev=0)
    bx(r, 0.16, 0.01, 0.015, y=-0.176, z=0.33, m=BLACK(), bev=0)
    bx(r, 0.12, 0.01, 0.015, y=-0.176, z=0.29, m=BLACK(), bev=0)
    bx(r, 0.36, 0.04, 0.03, y=-0.17, z=0.02, m=BLACK(), bev=0.006)


def jar(p, x, y, z, r_, h, liquid, thing=None, lid=None):
    cy(p, r_, h, x=x, y=y, z=z, m=glass(liquid, 0.6, liquid, 1.1))
    cy(p, r_ + 0.008, 0.03, x=x, y=y, z=z + h, m=lid or pm((0.3, 0.3, 0.32), 0.7, 0.4))
    if thing:
        bl(p, r_ * 0.6, x, y, z + h * 0.45, m=thing, s=(1, 0.8, 1.2))


@prop('specimen_jars', 'Specimen jar shelf', 'medical', 'specimen jars shelf lab preserved organs formaldehyde', 'horror scifi', turn=12, elev=10,
      cat='hor:Specimen jars;loot:Research samples;loot:Animal specimens')
def b_specimen_jars(r):
    wood, flesh = WOOD_D(), pm((0.5, 0.3, 0.25), 0, 0.5)
    W, D, H = 1.0, 0.32, 1.6
    for sx in (-1, 1):
        bx(r, 0.04, D, H, x=sx * (W / 2 - 0.02), m=wood)
    bx(r, W, 0.02, H, y=D / 2 - 0.01, m=wood)
    rnd = random.Random(12)
    liquids = [(0.75, 0.8, 0.35), (0.6, 0.85, 0.5), (0.85, 0.75, 0.35)]
    things = [flesh, pm((0.6, 0.55, 0.45)), pm((0.3, 0.25, 0.3)), None]
    for k in range(4):
        z = 0.05 + k * 0.4
        bx(r, W - 0.06, D - 0.02, 0.03, z=z, m=wood)
        x = -W / 2 + 0.1
        while x < W / 2 - 0.1:
            rr = rnd.uniform(0.05, 0.09)
            jar(r, x + rr, -0.02, z + 0.03, rr, rnd.uniform(0.16, 0.3), rnd.choice(liquids), rnd.choice(things))
            x += rr * 2 + 0.03


@prop('test_tube_rack', 'Test tube rack', 'medical', 'test tubes rack lab chemistry samples', 'horror scifi urban', size=0.5, turn=-14, elev=18, solid=False,
      cat='')
def b_test_tube_rack(r):
    rack = pm((0.6, 0.6, 0.58), 0.1, 0.5)
    bx(r, 0.36, 0.12, 0.02, m=rack)
    bx(r, 0.36, 0.12, 0.02, z=0.12, m=rack)
    for sx in (-1, 1):
        bx(r, 0.02, 0.12, 0.14, x=sx * 0.17, m=rack)
    cols = [(0.9, 0.2, 0.1), (0.2, 0.8, 0.3), (0.2, 0.4, 1.0), (0.9, 0.8, 0.1), (0.8, 0.3, 0.9), (0.3, 0.9, 0.9)]
    for k in range(6):
        x = -0.14 + k * 0.056
        cy(r, 0.017, 0.22, x=x, z=0.02, m=glass((0.7, 0.8, 0.8), 0.4))
        cy(r, 0.015, 0.09 + (k % 3) * 0.03, x=x, z=0.03, m=gm(cols[k], 2.0))
    fl = E(r, 0.32, 0.0, 0)
    bl(fl, 0.08, 0, 0, 0.08, m=glass((0.7, 0.8, 0.8), 0.4))
    bl(fl, 0.07, 0, 0, 0.065, m=gm((0.4, 0.2, 1.0), 2.0), s=(1, 1, 0.6))
    cy(fl, 0.025, 0.12, z=0.14, m=glass((0.7, 0.8, 0.8), 0.4))


@prop('microscope', 'Microscope', 'medical', 'microscope lab science research biology', 'horror scifi urban', size=0.5, turn=-30, elev=12, solid=False,
      cat='')
def b_microscope(r):
    body, black, chrome = pm((0.75, 0.75, 0.72), 0.1, 0.4), BLACK(), CHROME()
    bx(r, 0.22, 0.28, 0.04, m=body, bev=0.01)
    rd(r, (0, 0.1, 0.04), (0, 0.06, 0.32), 0.035, body)
    bx(r, 0.16, 0.14, 0.02, y=-0.02, z=0.14, m=black, bev=0.004)
    bx(r, 0.08, 0.03, 0.004, y=-0.02, z=0.16, m=glass((0.8, 0.85, 0.9), 0.6), bev=0)
    e = E(r, 0, 0.02, 0.38, rx=-25)
    cy(e, 0.035, 0.12, z=-0.12, m=chrome)
    cy(e, 0.028, 0.16, z=0.0, m=body)
    cy(e, 0.02, 0.07, z=0.16, m=black)
    for k in range(3):
        rd(r, (0, -0.02, 0.27), (math.cos(R(k * 50 - 50)) * 0.04, -0.02 - 0.03, 0.22), 0.012, chrome)
    cx(r, 0.035, 0.12, y=0.08, z=0.2, m=black)


def flask(p, x, y, z, r_, liquid, neck=0.1):
    bl(p, r_, x, y, z + r_, m=glass((0.7, 0.8, 0.8), 0.4))
    bl(p, r_ * 0.9, x, y, z + r_ * 0.8, m=gm(liquid, 1.6), s=(1, 1, 0.6))
    cy(p, r_ * 0.3, neck, x=x, y=y, z=z + r_ * 1.8, m=glass((0.7, 0.8, 0.8), 0.4))


@prop('lab_bench', 'Laboratory bench', 'medical', 'lab bench laboratory chemistry glassware science research', 'horror scifi urban', views=5, elev=16,
      cat='')
def b_lab_bench(r):
    top, cab, steel = pm((0.06, 0.06, 0.07), 0.1, 0.25), pm((0.6, 0.62, 0.6), 0.1, 0.45), MED_STEEL()
    W, D, H = 1.8, 0.75, 0.9
    bx(r, W, D - 0.05, H - 0.04, m=cab, bev=0.008)
    bx(r, W + 0.04, D + 0.02, 0.04, z=H - 0.04, m=top, bev=0.006)
    for i in range(3):
        bx(r, W / 3 - 0.05, 0.02, H - 0.2, x=-W / 3 + i * W / 3, y=-D / 2 + 0.02, z=0.1, m=cab, bev=0.006)
        bx(r, 0.2, 0.03, 0.025, x=-W / 3 + i * W / 3, y=-D / 2, z=0.7, m=steel, bev=0.004)
    bx(r, W, 0.25, 0.04, y=D / 2 - 0.12, z=H + 0.45, m=top, bev=0.006)
    for sx in (-1, 1):
        bx(r, 0.04, 0.04, 0.45, x=sx * (W / 2 - 0.05), y=D / 2 - 0.05, z=H, m=steel, bev=0)
    for k, (x, c) in enumerate(((-0.7, (0.2, 0.5, 1.0)), (-0.45, (0.3, 1.0, 0.4)), (-0.2, (1.0, 0.4, 0.1)))):
        flask(r, x, 0.2, H + 0.49, 0.06 + k * 0.01, c)
    flask(r, -0.3, -0.05, H, 0.1, (0.3, 0.9, 0.5), 0.14)
    flask(r, 0.0, 0.05, H, 0.07, (0.9, 0.3, 0.7), 0.1)
    for k in range(5):
        cy(r, 0.02, 0.18, x=0.25 + k * 0.05, y=-0.1, z=H + 0.04, m=glass((0.7, 0.8, 0.8), 0.4))
        cy(r, 0.018, 0.07, x=0.25 + k * 0.05, y=-0.1, z=H + 0.05, m=gm(((1, 0.3, 0.2), (0.3, 1, 0.4), (0.3, 0.5, 1))[k % 3], 2))
    bx(r, 0.32, 0.08, 0.04, x=0.35, y=-0.1, z=H, m=steel, bev=0.004)
    cy(r, 0.05, 0.03, x=0.65, y=0.0, z=H, m=steel)
    cy(r, 0.018, 0.12, x=0.65, y=0.0, z=H + 0.03, m=steel)
    bl(r, 0.03, 0.65, 0, H + 0.18, m=gm((0.3, 0.5, 1.0), 6), s=(0.6, 0.6, 1.4))
    bx(r, 0.25, 0.2, 0.18, x=0.55, y=0.22, z=H, m=pm((0.6, 0.6, 0.58), 0.2, 0.4), bev=0.01)
    bx(r, 0.12, 0.01, 0.06, x=0.55, y=0.115, z=H + 0.08, m=SCREEN((0.3, 1.0, 0.5), 2.5), bev=0)


@prop('containment_chamber', 'Containment chamber', 'medical', 'containment chamber cell glass lab specimen quarantine', 'scifi horror', turn=8, elev=8,
      light=L('#7ad0ff', 2), cat='sci:Stasis pods;sci:Specimen containers')
def b_containment_chamber(r):
    frame, dark, mist = pm((0.25, 0.27, 0.3), 0.7, 0.35), STEEL_D(), glass((0.4, 0.7, 0.9), 0.3, (0.3, 0.6, 0.9), 0.8)
    M.flat(cy(r, 0.55, 0.22, m=frame, seg=6, bev=0.01))
    M.flat(cy(r, 0.47, 1.4, z=0.22, m=mist, seg=6))
    M.flat(cy(r, 0.55, 0.28, z=1.62, m=frame, seg=6, bev=0.01))
    for k in range(6):
        a = k * math.tau / 6
        cy(r, 0.03, 1.4, x=math.cos(a) * 0.5, y=math.sin(a) * 0.5, z=0.22, m=dark)
    bx(r, 0.34, 0.08, 0.16, y=-0.56, z=0.03, m=dark, bev=0.01)
    for k, c in enumerate(((1.0, 0.25, 0.1), (0.3, 1.0, 0.4), (1.0, 0.8, 0.1))):
        bx(r, 0.05, 0.01, 0.04, x=-0.1 + k * 0.1, y=-0.605, z=0.09, m=gm(c, 4), bev=0)
    for k in range(3):
        cy(r, 0.04, 0.12, x=-0.25 + k * 0.25, y=0, z=1.9, m=dark)
    rd(r, (0.25, 0, 2.0), (0.6, 0.0, 2.0), 0.03, dark)
    bl(r, 0.18, 0, 0, 0.9, m=pm((0.08, 0.1, 0.1), 0, 0.6), s=(0.8, 0.6, 1.6))
    bl(r, 0.1, 0, 0, 1.25, m=pm((0.08, 0.1, 0.1), 0, 0.6))
    lamp_light(r, 0, -0.2, 0.9, 0.6, (0.5, 0.8, 1.0))


# --------------------------------------------------------------------- horror and abandoned

@prop('chair_broken', 'Broken chair', 'horror', 'chair broken toppled wood wreck abandoned', 'horror survival fantasy', turn=-30, elev=20, solid=False,
      cat='hor:Broken furniture')
def b_chair_broken(r):
    p = E(r, 0, -0.47, 0.2125, rx=-90)
    chair(p, WOOD_OLD(), WOOD_D())
    leg = E(r, 0.42, -0.25, 0.0225, rz=35)
    bx(leg, 0.045, 0.32, 0.045, z=-0.0225, m=WOOD_D(), bev=0.006)
    bx(r, 0.1, 0.03, 0.02, x=0.25, y=-0.55, m=WOOD_OLD(), rot=(0, 0, 40), bev=0)


@prop('table_overturned', 'Overturned table', 'horror', 'table overturned toppled barricade wood abandoned cover', 'horror survival urban military', turn=-52, elev=16,
      cat='hor:Overturned furniture')
def b_table_overturned(r):
    top, leg = WOOD_OLD(), WOOD_D()
    p = E(r, 0, 0.2, 0, rx=90)
    bx(p, 1.4, 0.8, 0.04, z=0.0, m=top, bev=0.01)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(p, 0.05, 0.05, 0.7, x=sx * 0.62, y=sy * 0.33, z=-0.7, m=leg, bev=0.006)
    p.location = (0, 0.2, 0.4)
    bx(r, 0.21, 0.29, 0.005, x=-0.3, y=-0.3, m=PAPER(), rot=(0, 0, 25), bev=0)
    cy(r, 0.04, 0.1, x=0.4, y=-0.35, m=WHITE())


@prop('desk_abandoned', 'Abandoned desk', 'horror', 'desk abandoned messy papers office drawer ruined', 'horror survival urban', turn=-20, elev=16,
      cat='hor:Abandoned desks')
def b_desk_abandoned(r):
    top, side = WOOD_OLD(), pm((0.12, 0.08, 0.05), 0, 0.85)
    W, D, H = 1.4, 0.7, 0.76
    bx(r, W, D, 0.04, z=H - 0.04, m=top, rot=(0, 2, 0), bev=0.01)
    bx(r, 0.42, D - 0.06, H - 0.04, x=-W / 2 + 0.24, m=side)
    bx(r, 0.05, D - 0.06, H - 0.06, x=W / 2 - 0.05, m=side)
    drawer(r, 0.38, 0.2, -W / 2 + 0.24, -D / 2 + 0.03, 0.06, top, STEEL_D())
    drawer(r, 0.38, 0.2, -W / 2 + 0.24, -D / 2 + 0.03, 0.5, top, STEEL_D(), ko=0.25)
    bx(r, 0.36, 0.25, 0.12, x=-W / 2 + 0.24, y=-D / 2 - 0.1, z=0.52, m=PAPER(), bev=0.004)
    rnd = random.Random(21)
    for k in range(9):
        bx(r, 0.21, 0.29, 0.004, x=rnd.uniform(-0.6, 0.6), y=rnd.uniform(-0.7, -0.35), m=pm((0.62, 0.6, 0.5), 0, 0.8), rot=(0, 0, rnd.uniform(0, 180)), bev=0)
    for k in range(4):
        bx(r, 0.21, 0.29, 0.004, x=rnd.uniform(-0.3, 0.5), y=rnd.uniform(-0.2, 0.2), z=H, m=pm((0.6, 0.58, 0.48), 0, 0.8), rot=(0, 0, rnd.uniform(0, 180)), bev=0)
    t = E(r, 0.3, 0.05, H, rz=-20)
    bx(t, 0.3, 0.25, 0.08, m=pm((0.12, 0.12, 0.11), 0.4, 0.5), bev=0.01)
    bx(t, 0.3, 0.06, 0.1, y=0.1, z=0.06, m=pm((0.12, 0.12, 0.11), 0.4, 0.5), rot=(-20, 0, 0), bev=0.01)
    bx(t, 0.21, 0.01, 0.12, y=0.14, z=0.12, m=PAPER(), rot=(-15, 0, 0), bev=0)
    cy(r, 0.04, 0.1, x=-0.55, y=0.1, z=H, m=pm((0.4, 0.4, 0.38)), r2=0.035)


def armchair_worn(r, fabric, stain=None, rot_=False):
    sofa(r, 0.95, fabric, WOOD_D(), cushions=1)
    rnd = random.Random(31)
    if stain:
        for k in range(6):
            bl(r, rnd.uniform(0.06, 0.12), rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.1), rnd.uniform(0.45, 0.85), m=stain, s=(1, 0.3, 1))
    if rot_:
        stuffing = pm((0.6, 0.58, 0.5), 0, 0.95)
        for k in range(5):
            bl(r, rnd.uniform(0.04, 0.07), rnd.uniform(-0.3, 0.3), -0.42, rnd.uniform(0.2, 0.7), m=stuffing)
        for k in range(4):
            bl(r, rnd.uniform(0.07, 0.12), rnd.uniform(-0.3, 0.3), rnd.uniform(-0.45, 0.2), rnd.uniform(0.3, 0.8), m=pm((0.05, 0.06, 0.04), 0, 1.0), s=(1, 0.25, 1))


@prop('armchair_rotting', 'Rotting armchair', 'horror', 'armchair rotting mouldy torn abandoned chair', 'horror survival', turn=24, elev=12,
      cat='hor:Rotting chairs')
def b_armchair_rotting(r):
    armchair_worn(r, CLOTH((0.14, 0.15, 0.09)), rot_=True)


@prop('armchair_bloody', 'Bloodstained armchair', 'horror', 'armchair blood bloodstained chair gore', 'horror survival', turn=-24, elev=12,
      cat='hor:Bloodstained furniture')
def b_armchair_bloody(r):
    armchair_worn(r, CLOTH((0.35, 0.32, 0.25)), stain=pm((0.28, 0.01, 0.01), 0, 0.5))


@prop('mattress_dirty', 'Dirty mattress', 'horror', 'mattress dirty stained filthy abandoned bed', 'horror survival urban', turn=24, elev=26, solid=False,
      cat='hor:Dirty mattresses;home:Mattresses')
def b_mattress_dirty(r):
    base = CLOTH((0.45, 0.42, 0.34))
    m = E(r, rz=75)
    bx(m, 0.95, 1.95, 0.16, m=base, bev=0.05)
    rnd = random.Random(41)
    for k in range(7):
        c = rnd.choice(((0.25, 0.18, 0.08), (0.3, 0.25, 0.1), (0.2, 0.05, 0.03)))
        bl(m, rnd.uniform(0.1, 0.25), rnd.uniform(-0.3, 0.3), rnd.uniform(-0.8, 0.8), 0.15, m=pm(c, 0, 0.95), s=(1, 1.3, 0.08))
    for k in range(3):
        bl(m, 0.05, rnd.uniform(-0.3, 0.3), rnd.uniform(-0.8, 0.8), 0.16, m=pm((0.03, 0.03, 0.03), 0, 1), s=(1, 1.5, 0.1))


@prop('toys_abandoned', 'Abandoned toys', 'horror', 'toys teddy bear blocks ball abandoned child nursery', 'horror survival urban', size=0.5, turn=10, elev=16, solid=False,
      cat='hor:Abandoned toys')
def b_toys_abandoned(r):
    fur, dark = pm((0.4, 0.25, 0.12), 0, 0.95), BLACK()
    t = E(r, -0.12, 0.05, 0, rz=15, rx=-10)
    bl(t, 0.12, 0, 0, 0.12, m=fur, s=(1, 0.85, 1.1))
    bl(t, 0.085, 0, -0.01, 0.31, m=fur)
    for sx in (-1, 1):
        bl(t, 0.035, sx * 0.07, 0, 0.39, m=fur)
        bl(t, 0.045, sx * 0.13, -0.03, 0.15, m=fur, s=(1, 1, 1.5))
        bl(t, 0.05, sx * 0.07, -0.08, 0.04, m=fur, s=(1, 1.4, 0.9))
        bl(t, 0.012, sx * 0.03, -0.08, 0.33, m=dark)
    bl(t, 0.025, 0, -0.09, 0.29, m=pm((0.6, 0.45, 0.3)))
    for k, (x, y, c) in enumerate(((0.15, -0.1, (0.6, 0.06, 0.04)), (0.24, 0.0, (0.06, 0.2, 0.6)), (0.19, 0.08, (0.7, 0.6, 0.05)))):
        bx(r, 0.07, 0.07, 0.07, x=x, y=y, z=0.0 if k < 2 else 0.07, m=pm(c, 0, 0.5), rot=(0, 0, k * 20), bev=0.006)
    bl(r, 0.06, -0.3, -0.12, 0.06, m=pm((0.7, 0.1, 0.1), 0, 0.4))
    c = E(r, 0.1, -0.22, 0, rz=-30)
    bx(c, 0.12, 0.06, 0.04, z=0.02, m=pm((0.1, 0.3, 0.6), 0.3, 0.4), bev=0.01)
    for sx in (-1, 1):
        cx(c, 0.018, 0.07, x=sx * 0.04, z=0.018, m=dark, axis='Y')


@prop('mannequin', 'Mannequin', 'horror', 'mannequin dummy shop display figure creepy', 'horror urban', elev=8, turn=-10,
      cat='hor:Mannequins')
def b_mannequin(r):
    skin, steel = pm((0.62, 0.58, 0.52), 0.0, 0.35), CHROME()
    cy(r, 0.2, 0.025, m=steel, seg=24)
    cy(r, 0.015, 0.78, z=0.02, m=steel)
    bl(r, 0.13, 0, 0, 0.9, m=skin, s=(1.3, 0.8, 0.8))
    bl(r, 0.13, 0, 0, 1.15, m=skin, s=(1.05, 0.7, 1.4))
    bl(r, 0.15, 0, 0, 1.38, m=skin, s=(1.25, 0.75, 0.7))
    cy(r, 0.045, 0.1, z=1.45, m=skin)
    bl(r, 0.09, 0, 0, 1.63, m=skin, s=(0.85, 0.95, 1.15))
    for sx in (-1, 1):
        rd(r, (sx * 0.19, 0, 1.42), (sx * 0.24, 0.02, 1.15), 0.045, skin)
        rd(r, (sx * 0.24, 0.02, 1.15), (sx * 0.2 + 0.03 * sx, -0.08, 0.95), 0.038, skin)
    bx(r, 0.24, 0.02, 0.06, y=-0.11, z=1.22, m=pm((0.25, 0.02, 0.02), 0, 0.5), rot=(0, 25, 0), bev=0)


def coffin_shape(p, L=2.0, W=0.62, H=0.45, m=None, lid=None):
    pts = [(-L / 2, -W / 2 * 0.72), (-L / 2 + 0.45, -W / 2), (L / 2, -W / 2 * 0.62), (L / 2, W / 2 * 0.62), (-L / 2 + 0.45, W / 2), (-L / 2, W / 2 * 0.72)]
    slab(p, pts, H, m=m, bev=0.01)
    if lid:
        slab(p, [(x * 1.03, y * 1.05) for x, y in pts], 0.06, z=H, m=lid, bev=0.015)


@prop('coffin', 'Coffin', 'horror', 'coffin casket funeral wood vampire crypt', 'horror fantasy', views=5, elev=16, cat='hor:Coffins')
def b_coffin(r):
    p = E(r)
    coffin_shape(p, m=pm((0.15, 0.06, 0.03), 0, 0.45), lid=pm((0.2, 0.08, 0.035), 0, 0.4))
    brass = BRASS()
    for x in (-0.5, 0.1, 0.6):
        for sy in (-1, 1):
            bx(p, 0.12, 0.03, 0.03, x=x, y=sy * 0.27 * (1 if x < 0 else 0.85), z=0.25, m=brass, bev=0.006)
    bx(p, 0.4, 0.05, 0.012, x=0.0, z=0.51, m=brass, bev=0)
    bx(p, 0.06, 0.22, 0.012, x=-0.05, z=0.51, m=brass, bev=0)


@prop('coffin_open', 'Open coffin', 'horror', 'coffin open casket skeleton funeral crypt', 'horror fantasy', turn=20, elev=42, cat='hor:Coffins', fit=True)
def b_coffin_open(r):
    wood, satin = pm((0.15, 0.06, 0.03), 0, 0.45), CLOTH((0.45, 0.06, 0.06))
    coffin_shape(r, m=wood)
    coffin_shape(E(r, 0, 0, 0.06, s=(0.94, 0.88, 1.0)), H=0.37, m=satin)
    lid = E(r, 0, 0.5, 0.3, rx=-72)
    coffin_shape(lid, H=0.05, m=pm((0.2, 0.08, 0.035), 0, 0.4))
    bone = pm((0.6, 0.55, 0.42), 0, 0.6)
    bl(r, 0.1, -0.72, 0, 0.5, m=bone, s=(1, 0.9, 0.9))
    for sx in (-1, 1):
        bl(r, 0.025, -0.78, sx * 0.035, 0.53, m=BLACK())
    for k in range(6):
        cx(r, 0.012, 0.32, x=-0.45 + k * 0.06, z=0.47, m=bone, axis='Y')
    cx(r, 0.03, 0.5, x=-0.3, z=0.46, m=bone)
    for sy in (-1, 1):
        cx(r, 0.02, 0.75, x=0.35, y=sy * 0.08, z=0.46, m=bone)


@prop('tombstone', 'Tombstone', 'horror', 'tombstone gravestone grave headstone cemetery', 'horror fantasy survival', turn=12, elev=10,
      cat='hor:Tombstones')
def b_tombstone(r):
    stone, dark = pm((0.32, 0.31, 0.29), 0, 0.9), pm((0.12, 0.12, 0.11), 0, 0.9)
    bx(r, 0.75, 0.32, 0.12, m=stone, bev=0.02)
    pts = [(-0.28, 0)] + [(math.cos(a) * 0.28, 0.75 + math.sin(a) * 0.28) for a in [i * math.pi / 10 for i in range(11)]][::-1] + [(0.28, 0)]
    pts = [(-0.28, 0), (0.28, 0)] + [(math.cos(i * math.pi / 10) * 0.28, 0.72 + math.sin(i * math.pi / 10) * 0.28) for i in range(11)]
    pl = plate(r, pts, 0.14, y=0.07, z=0.12, m=stone)
    M.bevel(pl, 0.015)
    bx(r, 0.3, 0.01, 0.04, y=-0.075, z=0.75, m=dark, bev=0)
    for k in range(3):
        bx(r, 0.36 - k * 0.06, 0.01, 0.025, y=-0.075, z=0.6 - k * 0.07, m=dark, bev=0)
    cy(E(r, 0, -0.075, 0.92, rx=90), 0.05, 0.01, m=dark)
    bl(r, 0.5, 0, -0.55, 0.04, m=pm((0.12, 0.09, 0.05), 0, 1.0), s=(0.9, 1.1, 0.08))
    bl(r, 0.07, 0.25, -0.2, 0.12, m=pm((0.1, 0.25, 0.06), 0, 0.9), s=(1.5, 1, 0.6))


@prop('grave_cross', 'Grave cross', 'horror', 'grave cross tombstone cemetery stone memorial', 'horror fantasy survival', turn=-14, elev=10,
      cat='hor:Tombstones')
def b_grave_cross(r):
    stone = pm((0.36, 0.35, 0.32), 0, 0.85)
    bx(r, 0.5, 0.4, 0.2, m=stone, bev=0.02)
    bx(r, 0.16, 0.14, 1.1, z=0.2, m=stone, bev=0.015)
    bx(r, 0.6, 0.14, 0.15, z=0.95, m=stone, bev=0.015)
    bl(r, 0.08, 0.12, -0.2, 0.2, m=pm((0.1, 0.25, 0.06), 0, 0.9), s=(1.4, 1, 0.7))
    for k in range(3):
        bl(r, 0.035, -0.1 + k * 0.05, -0.22, 0.04, m=pm(((0.6, 0.05, 0.05), (0.7, 0.6, 0.1), (0.6, 0.6, 0.6))[k], 0, 0.5))


@prop('sarcophagus', 'Stone sarcophagus', 'horror', 'sarcophagus tomb stone crypt coffin ancient', 'horror fantasy ancient', views=5, elev=16,
      cat='hor:Sarcophagi')
def b_sarcophagus(r):
    stone, dark = pm((0.38, 0.35, 0.3), 0, 0.85), pm((0.2, 0.18, 0.15), 0, 0.9)
    r = E(r, rz=90)
    L, W = 0.85, 1.95
    bx(r, L + 0.1, W + 0.1, 0.12, m=dark, bev=0.02)
    bx(r, L, W, 0.6, z=0.12, m=stone, bev=0.02)
    for sx in (-1, 1):
        for k in range(4):
            bx(r, 0.02, 0.34, 0.34, x=sx * L / 2, y=-0.69 + k * 0.46, z=0.24, m=dark, bev=0.006)
    bx(r, L + 0.08, W + 0.08, 0.1, z=0.72, m=stone, bev=0.02)
    bx(r, L - 0.2, W - 0.3, 0.08, z=0.82, m=stone, bev=0.03)
    bl(r, 0.14, 0, -0.68, 0.92, m=stone, s=(1, 1.1, 0.5))
    bx(r, 0.36, 1.1, 0.1, y=0.1, z=0.88, m=stone, bev=0.04)
    for sx in (-1, 1):
        bx(r, 0.08, 0.45, 0.06, x=sx * 0.1, y=-0.22, z=0.95, m=stone, rot=(0, 0, sx * 10), bev=0.02)


def candle(p, x, y, z, h, r_=0.025, lit=True, wax=None):
    cy(p, r_, h, x=x, y=y, z=z, m=wax or pm((0.75, 0.72, 0.6), 0, 0.5))
    if lit:
        bl(p, r_ * 0.7, x, y, z + h + r_ * 1.4, m=gm((1.0, 0.55, 0.12), 4), s=(0.7, 0.7, 1.8))
        bl(p, r_ * 0.35, x, y - r_ * 0.3, z + h + r_ * 1.0, m=gm((1.0, 0.9, 0.6), 8), s=(0.8, 0.8, 1.6))


@prop('candles_floor', 'Candles', 'horror', 'candles floor ritual vigil wax flames light', 'horror fantasy ancient', size=0.5, elev=14, solid=False,
      light=L('#ffb060', 2, True), cat='hor:Candles;light:Candle')
def b_candles_floor(r):
    rnd = random.Random(51)
    wax = [pm((0.75, 0.72, 0.6), 0, 0.5), pm((0.6, 0.1, 0.06), 0, 0.5), pm((0.1, 0.08, 0.07), 0, 0.5)]
    for k in range(9):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0.0, 0.28)
        candle(r, math.cos(a) * d, math.sin(a) * d * 0.7, 0, rnd.uniform(0.06, 0.25), rnd.uniform(0.025, 0.04), rnd.random() < 0.8, wax[k % 3])
    bl(r, 0.18, 0, 0, 0.0, m=pm((0.7, 0.66, 0.55), 0, 0.5), s=(2.0, 1.4, 0.06))
    lamp_light(r, 0, -0.15, 0.3, 0.3, (1.0, 0.65, 0.3))


@prop('ritual_altar', 'Ritual altar', 'horror', 'altar ritual cult sacrifice stone candles skull blood', 'horror fantasy', turn=14, elev=14,
      light=L('#ff9a50', 2, True), cat='hor:Ritual altars')
def b_ritual_altar(r):
    stone, cloth, blood = pm((0.2, 0.19, 0.18), 0, 0.9), CLOTH((0.25, 0.02, 0.03)), pm((0.3, 0.01, 0.01), 0, 0.3)
    bx(r, 1.3, 0.7, 0.18, m=stone, bev=0.02)
    bx(r, 1.1, 0.6, 0.62, z=0.18, m=stone, bev=0.02)
    bx(r, 1.2, 0.66, 0.08, z=0.8, m=stone, bev=0.02)
    bx(r, 0.4, 0.68, 0.006, z=0.88, m=cloth, bev=0)
    bx(r, 0.4, 0.01, 0.5, y=-0.335, z=0.38, m=cloth, bev=0)
    bone = pm((0.6, 0.55, 0.42), 0, 0.6)
    bl(r, 0.1, 0, 0, 0.98, m=bone, s=(1, 1.1, 0.9))
    for sx in (-1, 1):
        bl(r, 0.028, sx * 0.04, -0.09, 1.0, m=BLACK())
    bx(r, 0.12, 0.1, 0.05, y=-0.06, z=0.89, m=bone, bev=0.02)
    for k, (x, h) in enumerate(((-0.5, 0.18), (-0.38, 0.12), (0.4, 0.22), (0.52, 0.14))):
        candle(r, x, -0.15 + (k % 2) * 0.25, 0.88, h, 0.03)
    bl(r, 0.15, 0.2, -0.33, 0.6, m=blood, s=(0.8, 0.05, 1.4))
    bl(r, 0.2, 0.0, -0.4, 0.0, m=blood, s=(1.8, 1.2, 0.03))
    cy(r, 0.08, 0.04, x=0.25, y=0.1, z=0.88, m=BRASS(), r2=0.1)
    lamp_light(r, 0, -0.3, 1.2, 0.4, (1.0, 0.6, 0.3))


@prop('corpse_covered', 'Covered body', 'horror', 'body corpse sheet covered dead morgue victim', 'horror survival military', turn=15, elev=20, solid=False,
      cat='hor:Corpse props')
def b_corpse_covered(r):
    sheet, blood = CLOTH((0.62, 0.62, 0.58)), pm((0.3, 0.02, 0.02), 0, 0.6)
    p = E(r, rz=12)
    bl(p, 0.14, -0.75, 0, 0.1, m=sheet, s=(0.9, 0.8, 0.8))
    bl(p, 0.24, -0.35, 0, 0.1, m=sheet, s=(1.2, 1.0, 0.55))
    bl(p, 0.22, 0.05, 0, 0.09, m=sheet, s=(1.1, 0.9, 0.5))
    for sy in (-1, 1):
        rd(p, (0.15, sy * 0.1, 0.07), (0.75, sy * 0.1, 0.07), 0.08, sheet)
        bl(p, 0.07, 0.8, sy * 0.1, 0.12, m=sheet, s=(0.7, 0.7, 1.4))
    bx(p, 1.95, 0.7, 0.02, x=0.0, m=sheet, bev=0.01)
    bl(p, 0.12, -0.3, 0.1, 0.18, m=blood, s=(1.4, 1, 0.3))
    bl(p, 0.18, -0.6, 0.35, 0.0, m=blood, s=(1.5, 0.8, 0.04))


def mushroom(p, x, y, z, h, rcap, stem, cap, glow_=None, tilt=0):
    e = E(p, x, y, z, ry=tilt)
    cy(e, rcap * 0.28, h, m=stem, r2=rcap * 0.22)
    M.dome(e, rcap, (0, 0, h - rcap * 0.1), (1, 1, 0.55), cap, 'cap')
    cy(e, rcap * 0.97, 0.01, z=h - rcap * 0.1 - 0.005, m=glow_ or stem)


@prop('fungal_growth', 'Fungal growth', 'horror', 'fungus mushrooms growth glowing cave spores infection', 'horror scifi fantasy survival', size=0.5, elev=14, solid=False,
      light=L('#9cff8a', 2), cat='hor:Fungal growths')
def b_fungal_growth(r):
    rnd = random.Random(61)
    stem, cap, gl = pm((0.6, 0.6, 0.5), 0, 0.6), pm((0.35, 0.45, 0.3), 0, 0.5), gm((0.6, 1.0, 0.5), 3)
    bl(r, 0.3, 0, 0, 0.045, m=pm((0.15, 0.13, 0.1), 0, 1), s=(1.1, 0.9, 0.15))
    for k in range(11):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.25)
        h = rnd.uniform(0.08, 0.32)
        mushroom(r, math.cos(a) * d, math.sin(a) * d * 0.7, 0.03, h, h * rnd.uniform(0.35, 0.6), stem, cap if k % 3 else gl, gl, rnd.uniform(-15, 15))
    for k in range(10):
        bl(r, 0.015, rnd.uniform(-0.25, 0.25), rnd.uniform(-0.2, 0.1), rnd.uniform(0.05, 0.15), m=gl)


@prop('organic_growth', 'Organic growth', 'horror', 'flesh growth organic tumour biomass infection veins pustules', 'horror scifi', elev=12,
      cat='hor:Organic growths')
def b_organic_growth(r):
    rnd = random.Random(62)
    flesh, dark, vein = pm((0.45, 0.16, 0.16), 0, 0.35, 0.6), pm((0.2, 0.04, 0.06), 0, 0.4), pm((0.15, 0.05, 0.2), 0, 0.4)
    pus = pm((0.7, 0.62, 0.25), 0, 0.2, 0.8)
    for k in range(9):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.3)
        s_, sz = rnd.uniform(0.15, 0.32), rnd.uniform(0.8, 1.3)
        bl(r, s_, math.cos(a) * d, math.sin(a) * d * 0.7, s_ * sz * 0.95 + rnd.uniform(0, 0.25), m=flesh if k % 3 else dark, s=(1, 0.9, sz))
    for k in range(8):
        a = rnd.uniform(0, math.tau)
        rd(r, (0, 0, rnd.uniform(0.3, 0.7)), (math.cos(a) * 0.5, math.sin(a) * 0.4, 0.02), 0.025, vein, r2=0.01)
    for k in range(7):
        bl(r, rnd.uniform(0.04, 0.07), rnd.uniform(-0.3, 0.3), rnd.uniform(-0.35, -0.15), rnd.uniform(0.2, 0.7), m=pus)


@prop('creature_nest', 'Creature nest', 'horror', 'nest creature eggs bones twigs lair monster', 'horror prehistoric fantasy survival scifi', elev=22,
      cat='hor:Creature nests')
def b_creature_nest(r):
    rnd = random.Random(63)
    twig, bone, egg = WOOD_OLD(), pm((0.6, 0.55, 0.42), 0, 0.6), pm((0.55, 0.52, 0.4), 0, 0.35, 0.6)
    for k in range(40):
        a = rnd.uniform(0, math.tau)
        rr = rnd.uniform(0.35, 0.6)
        z = rnd.uniform(0.0, 0.2)
        a2 = a + rnd.uniform(0.6, 1.4)
        rd(r, (math.cos(a) * rr, math.sin(a) * rr, z), (math.cos(a2) * rr, math.sin(a2) * rr, z + rnd.uniform(-0.05, 0.08)), 0.02, twig if k % 5 else bone)
    bl(r, 0.45, 0, 0, 0.07, m=pm((0.15, 0.12, 0.08), 0, 1), s=(1, 1, 0.16))
    for k in range(5):
        a = k * math.tau / 5
        bl(r, 0.11, math.cos(a) * 0.15, math.sin(a) * 0.15, 0.13, m=egg, s=(1, 1, 1.3))
    bl(r, 0.11, 0, 0, 0.2, m=egg, s=(1, 1, 1.3))
    bl(r, 0.08, 0.3, -0.3, 0.12, m=bone, s=(1, 0.9, 0.85))


@prop('belongings', 'Abandoned belongings', 'horror', 'belongings backpack shoes bag personal items abandoned', 'horror survival urban', size=0.5, turn=10, elev=18, solid=False,
      cat='hor:Abandoned personal belongings')
def b_belongings(r):
    bag, dark = CLOTH((0.15, 0.2, 0.3)), BLACK()
    b = E(r, -0.12, 0.05, 0, rx=-12, rz=20)
    bx(b, 0.32, 0.18, 0.42, m=bag, bev=0.06)
    bx(b, 0.24, 0.06, 0.18, y=-0.11, z=0.08, m=bag, bev=0.03)
    bx(b, 0.3, 0.2, 0.08, z=0.38, m=CLOTH((0.1, 0.14, 0.22)), bev=0.03)
    for sx in (-1, 1):
        s = E(r, 0.22 + sx * 0.07, -0.12, 0, rz=sx * 15 + 80)
        bx(s, 0.1, 0.26, 0.06, m=pm((0.25, 0.12, 0.05), 0, 0.6), bev=0.03)
        bx(s, 0.09, 0.1, 0.08, y=0.08, z=0.04, m=pm((0.25, 0.12, 0.05), 0, 0.6), bev=0.03)
    bx(r, 0.09, 0.12, 0.004, x=0.05, y=-0.25, m=pm((0.7, 0.65, 0.5), 0, 0.5), rot=(0, 0, 18), bev=0)
    cy(r, 0.12, 0.012, x=0.3, y=0.15, m=pm((0.08, 0.08, 0.1), 0, 0.8))
    cy(r, 0.08, 0.08, x=0.3, y=0.15, z=0.012, m=pm((0.08, 0.08, 0.1), 0, 0.8))


@prop('clock_broken', 'Broken grandfather clock', 'horror', 'clock grandfather broken stopped pendulum antique', 'horror fantasy', turn=-14, elev=8,
      cat='hor:Broken clocks')
def b_clock_broken(r):
    wood, dark = pm((0.16, 0.06, 0.025), 0, 0.45), WOOD_D()
    bx(r, 0.55, 0.36, 0.3, m=dark, bev=0.01)
    bx(r, 0.45, 0.3, 1.0, z=0.3, m=wood, bev=0.01)
    bx(r, 0.55, 0.36, 0.48, z=1.3, m=wood, bev=0.01)
    bx(r, 0.6, 0.4, 0.06, z=1.78, m=dark, bev=0.01)
    pts = [(-0.3, 0), (0.3, 0), (0, 0.13)]
    plate(r, pts, 0.38, y=0.19, z=1.84, m=dark)
    cy(E(r, 0, -0.185, 1.54, rx=90), 0.18, 0.02, m=pm((0.6, 0.55, 0.4), 0, 0.5), seg=28)
    for k in range(12):
        a = R(k * 30)
        bc(r, 0.012, 0.01, 0.03, x=math.sin(a) * 0.14, y=-0.21, z=1.54 + math.cos(a) * 0.14, m=BLACK(), rot=(0, -k * 30, 0), bev=0)
    bc(r, 0.015, 0.01, 0.12, x=-0.03, y=-0.214, z=1.49, m=BLACK(), rot=(0, 160, 0), bev=0)
    bx(r, 0.3, 0.01, 0.75, y=-0.156, z=0.45, m=pm((0.02, 0.02, 0.02), 0, 0.5), bev=0)
    rd(r, (0, -0.166, 1.12), (0.08, -0.166, 0.65), 0.008, BRASS())
    cy(E(r, 0.09, -0.17, 0.62, rx=90), 0.07, 0.01, m=BRASS())
    shard = glass((0.6, 0.7, 0.7), 0.6)
    for k in range(5):
        slab(r, ngon(3, 0.05 + k * 0.01, k), 0.004, x=-0.2 + k * 0.1, y=-0.35 - (k % 2) * 0.08, m=shard)
    plate(r, [(-0.15, 0), (0.0, 0.2), (0.14, 0.05), (0.15, 0.4), (-0.15, 0.4)], 0.004, y=-0.165, z=0.7, m=shard)


@prop('curtain_torn', 'Torn curtains', 'horror', 'curtains torn ragged window abandoned wall', 'horror survival', mount='wall', cat='hor:Torn curtains')
def b_curtain_torn(r):
    fabric, rod_m = CLOTH((0.22, 0.18, 0.12)), pm((0.2, 0.15, 0.08), 0.6, 0.5)
    bc(r, 0.9, 0.04, 1.1, y=-0.02, m=pm((0.02, 0.02, 0.03), 0, 0.2), bev=0)
    for k in range(3):
        bc(r, 0.04, 0.03, 1.1, x=-0.3 + k * 0.3, y=-0.045, m=pm((0.3, 0.28, 0.25)), bev=0)
    rd(r, (-0.7, -0.12, 0.62), (0.7, -0.12, 0.5), 0.02, rod_m)
    rnd = random.Random(71)
    for sx in (-1, 1):
        for k in range(5):
            x = sx * (0.35 + k * 0.07)
            ln = rnd.uniform(0.6, 1.3)
            cy(r, 0.04, ln, x=x, y=-0.12 + (k % 2) * 0.02, z=0.6 - ln, m=fabric, r2=0.03, seg=8)
    for k in range(3):
        rd(r, (-0.2 + k * 0.15, -0.12, 0.6), (-0.15 + k * 0.17, -0.13, 0.25 - k * 0.1), 0.03, fabric, r2=0.01)


@prop('boarded_window', 'Boarded-up window', 'horror', 'window boarded planks nailed barricade abandoned', 'horror survival urban', mount='wall', cat='hor:Boarded windows')
def b_boarded_window(r):
    frame, glass_m = pm((0.35, 0.33, 0.28), 0, 0.7), pm((0.02, 0.02, 0.03), 0, 0.2)
    bc(r, 0.9, 0.04, 1.1, y=-0.02, m=glass_m, bev=0)
    for sx in (-1, 1):
        bc(r, 0.08, 0.06, 1.2, x=sx * 0.48, y=-0.03, m=frame, bev=0.01)
    for sz in (-1, 1):
        bc(r, 1.04, 0.06, 0.08, z=sz * 0.58, y=-0.03, m=frame, bev=0.01)
    rnd = random.Random(72)
    planks = [WOOD_OLD(), pm((0.3, 0.2, 0.12), 0, 0.85), pm((0.25, 0.22, 0.18), 0, 0.85)]
    for k, (z, a) in enumerate(((0.35, 6), (0.05, -8), (-0.25, 4), (-0.45, -3), (0.1, 38))):
        p_ = bc(r, 1.25, 0.03, 0.14, z=z, y=-0.08 - k * 0.012, m=planks[k % 3], rot=(0, a, 0), bev=0.008)
        for sx in (-1, 1):
            bc(r, 0.02, 0.01, 0.02, x=sx * 0.5, z=z + sx * math.tan(R(-a)) * 0.5, y=-0.1 - k * 0.012, m=STEEL_D(), bev=0)


@prop('scattered_papers', 'Scattered papers', 'horror', 'papers scattered floor documents mess office abandoned', 'horror survival urban', mount='floor', cat='hor:Scattered papers')
def b_scattered_papers(r):
    rnd = random.Random(73)
    for k in range(16):
        c = rnd.choice(((0.72, 0.71, 0.65), (0.65, 0.6, 0.45), (0.7, 0.7, 0.68)))
        x, y = rnd.uniform(-0.75, 0.75), rnd.uniform(-0.75, 0.75)
        a = rnd.uniform(0, 180)
        bx(r, 0.21, 0.29, 0.004, x=x, y=y, z=k * 0.003, m=pm(c, 0, 0.8), rot=(0, 0, a), bev=0)
        p = E(r, x, y, k * 0.003 + 0.005, rz=a)
        for j in range(3):
            bx(p, 0.14 - j * 0.02, 0.01, 0.002, x=-0.01, y=0.08 - j * 0.03, m=pm((0.15, 0.15, 0.2), 0, 0.8), bev=0)


@prop('door_broken', 'Broken door', 'horror', 'door broken hanging smashed hinge abandoned damaged', 'horror survival urban', mount='wall', cat='hor:Damaged doors')
def b_door_broken(r):
    dark, wood = pm((0.02, 0.02, 0.02), 0, 0.5), pm((0.28, 0.18, 0.1), 0, 0.7)
    bc(r, 0.9, 0.02, 1.95, y=-0.01, m=dark, bev=0)
    for sx in (-1, 1):
        bc(r, 0.08, 0.05, 2.0, x=sx * 0.49, y=-0.03, m=pm((0.4, 0.38, 0.34), 0, 0.7), bev=0.01)
    bc(r, 1.06, 0.05, 0.08, z=1.0, y=-0.03, m=pm((0.4, 0.38, 0.34), 0, 0.7), bev=0.01)
    d = E(r, -0.45, -0.07, 0.95, ry=-12)
    bc(d, 0.82, 0.04, 1.9, x=0.42, z=-0.95, m=wood, bev=0.01)
    for k in range(2):
        bc(d, 0.6, 0.012, 0.65, x=0.42, y=-0.025, z=-0.5 - k * 0.85, m=pm((0.22, 0.14, 0.08), 0, 0.7), bev=0.006)
    bl(d, 0.12, 0.55, -0.02, -0.55, m=dark, s=(1, 0.3, 1.3))
    cx(d, 0.03, 0.05, x=0.75, y=-0.04, z=-0.95, m=BRASS(), axis='Y')
    for k in range(4):
        bc(d, 0.05, 0.02, 0.18, x=0.55 + (k % 2) * 0.05, y=-0.03, z=-0.35 - k * 0.12, m=WOOD_L(), rot=(0, 30 * k, 0), bev=0)


@prop('ceiling_debris', 'Collapsed ceiling debris', 'horror', 'debris rubble collapsed ceiling plaster tiles rebar ruin', 'horror survival urban military', turn=10, elev=16,
      cat='hor:Collapsed ceiling pieces')
def b_ceiling_debris(r):
    rnd = random.Random(74)
    tile, conc, rebar = pm((0.6, 0.58, 0.52), 0, 0.9), pm((0.38, 0.37, 0.35), 0, 0.9), RUST()
    for k in range(10):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.5)
        M.rock(r, (rnd.uniform(0.08, 0.2), rnd.uniform(0.08, 0.18), rnd.uniform(0.06, 0.16)), (math.cos(a) * d, math.sin(a) * d * 0.7, 0), (0, 0, rnd.uniform(0, 90)), conc, seed=k + 80)
    for k in range(6):
        bx(r, 0.55, 0.55, 0.025, x=rnd.uniform(-0.4, 0.4), y=rnd.uniform(-0.3, 0.3), z=rnd.uniform(0.1, 0.2), m=tile, rot=(rnd.uniform(-20, 20), rnd.uniform(-15, 15), rnd.uniform(0, 90)), bev=0.004)
    for k in range(4):
        rd(r, (rnd.uniform(-0.4, 0.4), rnd.uniform(-0.3, 0.3), 0.05), (rnd.uniform(-0.5, 0.5), rnd.uniform(-0.3, 0.3), rnd.uniform(0.3, 0.7)), 0.012, rebar)
    rd(r, (0.25, 0.1, 0.0), (0.0, 0.2, 0.5), 0.05, STEEL(), r2=0.04)


def suitcase(p, x, y, z, w, h, d, col, rz=0, rx=0):
    e = E(p, x, y, z, rx=rx, rz=rz)
    bx(e, w, d, h, m=col, bev=0.025)
    bx(e, w + 0.01, d + 0.01, 0.025, z=h * 0.5, m=pm((0.1, 0.08, 0.05), 0, 0.6), bev=0.006)
    for sx in (-1, 1):
        bx(e, 0.04, d + 0.02, 0.06, x=sx * w * 0.3, z=h * 0.48, m=BRASS(), bev=0.006)
    rd(e, (-0.06, 0, h), (-0.06, 0, h + 0.04), 0.01, BLACK())
    rd(e, (0.06, 0, h), (0.06, 0, h + 0.04), 0.01, BLACK())
    rd(e, (-0.06, 0, h + 0.04), (0.06, 0, h + 0.04), 0.012, BLACK())


@prop('suitcase', 'Old suitcase', 'horror', 'suitcase luggage case travel leather', 'horror urban survival', size=0.5, turn=-20, elev=12, solid=False,
      cat='hor:Suitcases')
def b_suitcase(r):
    suitcase(r, 0, 0, 0, 0.55, 0.42, 0.2, pm((0.3, 0.14, 0.06), 0, 0.55))


@prop('luggage_pile', 'Pile of luggage', 'horror', 'luggage suitcases bags pile abandoned travel station', 'horror urban survival', turn=10, elev=14,
      cat='hor:Abandoned luggage')
def b_luggage_pile(r):
    suitcase(r, -0.2, 0.05, 0, 0.7, 0.24, 0.48, pm((0.3, 0.14, 0.06), 0, 0.55), rx=0)
    suitcase(r, 0.25, 0.0, 0, 0.5, 0.4, 0.2, pm((0.12, 0.2, 0.3), 0, 0.5), rz=-15)
    suitcase(r, -0.2, 0.05, 0.24, 0.55, 0.2, 0.38, pm((0.4, 0.38, 0.3), 0, 0.6), rz=10)
    b = E(r, -0.15, -0.05, 0.44, rz=-10)
    bx(b, 0.45, 0.25, 0.25, m=CLOTH((0.2, 0.25, 0.12)), bev=0.08)
    rd(b, (-0.12, 0, 0.25), (0.12, 0, 0.25), 0.02, BLACK())
    bl(r, 0.1, 0.45, -0.25, 0.08, m=CLOTH((0.35, 0.1, 0.08)), s=(1.6, 1, 0.8))


@prop('quarantine_barrier', 'Quarantine barrier', 'horror', 'quarantine barrier plastic sheeting hazard containment outbreak', 'horror scifi military urban', turn=-10, elev=8,
      cat='hor:Quarantine barriers')
def b_quarantine_barrier(r):
    steel, sheet = pm((0.6, 0.6, 0.6), 0.6, 0.4), glass((0.7, 0.8, 0.75), 0.45)
    W = 1.6
    for sx in (-1, 1):
        cy(r, 0.03, 1.9, x=sx * W / 2, m=steel)
        bx(r, 0.3, 0.4, 0.05, x=sx * W / 2, m=steel, bev=0.01)
    rd(r, (-W / 2, 0, 1.9), (W / 2, 0, 1.9), 0.03, steel)
    for k in range(8):
        x = -W / 2 + 0.1 + (k + 0.5) * (W - 0.2) / 8
        bc(r, (W - 0.2) / 8 + 0.03, 0.01, 1.82, x=x, y=0.0, z=0.95, m=sheet, rot=(0, 0, 25 if k % 2 else -25), bev=0)
    for z in (0.95, 1.25):
        bx(r, W + 0.04, 0.02, 0.1, y=-0.06, z=z, m=pm((0.8, 0.6, 0.04), 0, 0.5), bev=0)
        for k in range(8):
            bx(r, 0.06, 0.02, 0.1, x=-W / 2 + 0.1 + k * 0.2, y=-0.065, z=z, m=BLACK(), rot=(0, 30, 0), bev=0)
    bx(r, 0.3, 0.02, 0.3, y=-0.07, z=0.45, m=pm((0.8, 0.6, 0.04), 0, 0.5), bev=0.006)
    cy(E(r, 0, -0.085, 0.6, rx=90), 0.08, 0.01, m=BLACK())


@prop('cracked_mirror', 'Cracked mirror', 'horror', 'mirror cracked broken shattered bathroom wall', 'horror survival', size=0.5, mount='wall', cat='hor:Cracked mirrors')
def b_cracked_mirror(r):
    frame = pm((0.3, 0.2, 0.08), 0.6, 0.45)
    bc(r, 0.52, 0.04, 0.72, y=-0.02, m=frame, bev=0.012)
    bc(r, 0.44, 0.01, 0.64, y=-0.042, m=pm((0.36, 0.42, 0.45), 1.0, 0.08), bev=0)
    dark = pm((0.03, 0.03, 0.03), 0, 0.5)
    cx_, cz_ = 0.06, 0.08
    rnd = random.Random(75)
    for k in range(8):
        a = k * math.tau / 8 + rnd.uniform(-0.2, 0.2)
        ln = rnd.uniform(0.18, 0.4)
        x1, z1 = cx_ + math.cos(a) * ln, cz_ + math.sin(a) * ln
        x1, z1 = max(-0.21, min(0.21, x1)), max(-0.31, min(0.31, z1))
        rd(r, (cx_, -0.05, cz_), (x1, -0.05, z1), 0.006, dark)
    bl(r, 0.03, cx_, -0.05, cz_, m=dark, s=(1, 0.2, 1))
    bc(r, 0.12, 0.012, 0.2, x=-0.12, y=-0.05, z=-0.15, m=pm((0.6, 0.66, 0.7), 1.0, 0.05), rot=(0, 25, 0), bev=0)


@prop('meat_hooks', 'Meat hooks and chains', 'horror', 'hooks chains meat butcher hanging slaughter ceiling', 'horror survival', mount='ceiling', solid=False, cat='')
def b_meat_hooks(r):
    steel = pm((0.25, 0.22, 0.2), 0.8, 0.5)
    rd(r, (-0.6, 0, 0), (0.6, 0, 0), 0.03, steel)
    for k, (x, ln) in enumerate(((-0.4, 0.9), (0.0, 1.3), (0.4, 0.7))):
        for j in range(int(ln / 0.09)):
            tor(r, 0.035, 0.011, x, 0, -0.05 - j * 0.09, m=steel, rot=(90, 0, (j % 2) * 90), seg=10, seg2=5)
        z = -0.05 - int(ln / 0.09) * 0.09
        rd(r, (x, 0, z), (x, 0, z - 0.12), 0.012, steel)
        tor(r, 0.06, 0.012, x + 0.06, 0, z - 0.14, m=steel, rot=(90, 0, 0), seg=16, seg2=6)
    rd(r, (0.06, 0, -1.41), (0.06, 0, -1.48), 0.015, steel)


# --------------------------------------------------------------------- industrial

def OLIVE():
    return pm((0.11, 0.13, 0.06), 0.15, 0.7)


def YELLOW_P():
    return pm((0.72, 0.5, 0.02), 0.25, 0.5)


def CONCRETE():
    return pm((0.4, 0.39, 0.36), 0, 0.92)


def mk(p, x0, top, w, rows, m, seed, y, h=0.02):
    """Made-up stencil marks on a face looking along -Y (sizes in metres; nothing can be read)."""
    M.marks(units(p), x0 / 2.2, top / 2.2, w / 2.2, rows, m, seed, y / 2.2, h / 2.2)


def gauge(p, x, y, z, r=0.06):
    """A round dial facing -Y, its glass at y."""
    cx(p, r, 0.03, x=x, y=y + 0.015, z=z, m=CHROME(), axis='Y')
    cx(p, r * 0.8, 0.004, x=x, y=y - 0.001, z=z, m=pm((0.85, 0.85, 0.8), 0, 0.5), axis='Y')
    bc(p, r * 0.5, 0.003, r * 0.12, x=x + r * 0.35, y=y - 0.004, z=z + r * 0.45, m=pm((0.6, 0.05, 0.03), 0, 0.5), rot=(0, -40, 0), bev=0)
    bc(p, r * 0.1, 0.004, r * 0.7, x=x + r * 0.15, y=y - 0.006, z=z + r * 0.15, m=BLACK(), rot=(0, 35, 0), bev=0)


def flange(p, x, y, z, r, axis='Z', m=None, bolts=6):
    m = m or STEEL_D()
    if axis == 'Z':
        cy(p, r * 1.45, 0.04, x=x, y=y, z=z - 0.02, m=m)
        for k in range(bolts):
            a = k * math.tau / bolts
            cy(p, r * 0.12, 0.06, x=x + math.cos(a) * r * 1.25, y=y + math.sin(a) * r * 1.25, z=z - 0.03, m=STEEL())
    else:
        cx(p, r * 1.45, 0.04, x=x, y=y, z=z, m=m, axis=axis)


def handwheel(p, x, y, z, R_, m=None):
    """A valve wheel facing -Y."""
    m = m or pm((0.5, 0.05, 0.03), 0.3, 0.5)
    tor(p, R_, R_ * 0.13, x, y, z, m=m, rot=(90, 0, 0), seg=24, seg2=6)
    for k in range(3):
        a = R(90 + k * 120)
        rd(p, (x, y, z), (x + math.cos(a) * R_, y, z + math.sin(a) * R_), R_ * 0.09, m)
    cx(p, R_ * 0.22, R_ * 0.3, x=x, y=y, z=z, m=m, axis='Y')


def bend(p, c, R_, r, m, plane='XZ', a0=0, a1=90, n=6):
    """A pipe bend: an arc of radius R_ around c in the plane given, from a0 to a1 degrees."""
    pts = []
    for i in range(n + 1):
        a = R(a0 + (a1 - a0) * i / n)
        u, v = math.cos(a) * R_, math.sin(a) * R_
        pts.append((c[0] + u, c[1], c[2] + v) if plane == 'XZ' else (c[0] + u, c[1] + v, c[2]) if plane == 'XY' else (c[0], c[1] + u, c[2] + v))
    for a_, b_ in zip(pts, pts[1:]):
        rd(p, a_, b_, r, m, seg=16)
    for q in pts[1:-1]:
        bl(p, r, *q, m=m)
    return pts


def wheel(p, x, y, z, r, w=0.05, axis='X', hub=None):
    cx(p, r, w, x=x, y=y, z=z, m=RUBBER(), axis=axis, seg=20)
    cx(p, r * 0.55, w + 0.01, x=x, y=y, z=z, m=hub or STEEL(), axis=axis, seg=16)


@prop('fuel_tank', 'Fuel tank', 'industrial', 'fuel tank diesel storage horizontal cylinder ladder', 'urban military survival', turn=-24, elev=14,
      cat='ind:Fuel tanks')
def b_fuel_tank(r):
    body, steel, red = pm((0.55, 0.52, 0.45), 0.4, 0.5), STEEL_D(), pm((0.55, 0.06, 0.03), 0.1, 0.5)
    L_, rr = 1.6, 0.48
    for x in (-0.5, 0.5):
        bx(r, 0.12, 0.8, 0.42, x=x, m=steel)
        bx(r, 0.2, 0.9, 0.04, x=x, m=steel)
    cx(r, rr, L_, z=0.42 + rr, m=body, seg=32)
    for sx in (-1, 1):
        bl(r, rr, sx * L_ / 2, 0, 0.42 + rr, m=body, s=(0.25, 1, 1))
    for x in (-0.6, 0.6):
        tor(r, rr + 0.012, 0.015, x, 0, 0.42 + rr, m=steel, rot=(0, 90, 0), seg=32)
    cy(r, 0.12, 0.08, x=0.2, z=0.42 + rr * 2 - 0.02, m=steel)
    cy(r, 0.04, 0.12, x=-0.3, z=0.42 + rr * 2 - 0.02, m=steel)
    bx(r, 0.8, 0.012, 0.16, y=-rr - 0.004, z=0.82, m=red, bev=0)
    mk(r, -0.35, 0.92, 0.7, 1, WHITE(), 3, -rr - 0.012, 0.03)
    rd(r, (-0.45, -0.3, 0.6), (-0.55, -0.45, 0.25), 0.03, BLACK())
    bend(r, (-0.45, -0.45, 0.25), 0.12, 0.03, BLACK(), 'XZ', 180, 300)
    cx(r, 0.05, 0.12, x=-0.42, y=-0.45, z=0.55, m=pm((0.6, 0.45, 0.05), 0.4, 0.4), axis='Y')
    for sy in (-1, 1):
        rd(r, (0.88, sy * 0.18, 0), (0.88, sy * 0.18, 1.35), 0.015, steel)
    for k in range(6):
        rd(r, (0.88, -0.18, 0.2 + k * 0.2), (0.88, 0.18, 0.2 + k * 0.2), 0.012, steel)


@prop('pressure_tank', 'Pressure tank', 'industrial', 'pressure tank vessel air gas gauge valve boiler', 'urban scifi military survival', turn=-14, elev=10,
      cat='ind:Pressure tanks')
def b_pressure_tank(r):
    body, steel = pm((0.15, 0.25, 0.4), 0.4, 0.45), STEEL_D()
    for k in range(3):
        a = R(k * 120 + 30)
        rd(r, (math.cos(a) * 0.32, math.sin(a) * 0.32, 0), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.45), 0.03, steel)
        cy(r, 0.07, 0.02, x=math.cos(a) * 0.32, y=math.sin(a) * 0.32, m=steel)
    cy(r, 0.4, 1.05, z=0.35, m=body, seg=32)
    bl(r, 0.4, 0, 0, 1.4, m=body, s=(1, 1, 0.45))
    bl(r, 0.4, 0, 0, 0.35, m=body, s=(1, 1, 0.3))
    bx(r, 0.36, 0.012, 0.22, y=-0.39, z=0.85, m=pm((0.75, 0.72, 0.6), 0.1, 0.5), bev=0)
    mk(r, -0.14, 1.02, 0.28, 3, BLACK(), 5, -0.398, 0.018)
    cy(r, 0.04, 0.25, z=1.55, m=steel)
    cx(r, 0.06, 0.1, y=-0.0, z=1.72, m=steel, axis='Y')
    gauge(r, 0.0, -0.06, 1.72, 0.07)
    rd(r, (0.38, 0, 0.6), (0.6, 0, 0.6), 0.04, steel)
    bend(r, (0.6, 0, 0.45), 0.15, 0.04, steel, 'XZ', 90, 0)
    rd(r, (0.75, 0, 0.45), (0.75, 0, 0.0), 0.04, steel)
    flange(r, 0.75, 0, 0.3, 0.04, 'Z')
    handwheel(r, 0.6, -0.09, 0.6, 0.08)
    cx(r, 0.06, 0.12, x=0.6, y=-0.02, z=0.6, m=steel, axis='Y')
    for sx in (-1, 1):
        bx(r, 0.1, 0.03, 0.03, x=sx * 0.2, y=-0.39, z=1.42, m=YELLOW_P(), bev=0)


@prop('storage_tank', 'Storage tank', 'industrial', 'storage tank silo large vertical ladder chemical water', 'urban survival scifi military', size=2.0, tiles=2, turn=-10, elev=10,
      cat='ind:Storage tanks')
def b_storage_tank(r):
    body, steel, conc = pm((0.55, 0.56, 0.55), 0.5, 0.45), STEEL_D(), CONCRETE()
    cy(r, 1.15, 0.15, m=conc, seg=40)
    cy(r, 1.0, 2.4, z=0.15, m=body, seg=40)
    cy(r, 1.03, 0.1, z=2.5, m=body, seg=40, r2=0.3)
    for k in range(5):
        tor(r, 1.005, 0.012, 0, 0, 0.6 + k * 0.45, m=steel, seg=40)
    for k in range(10):
        a = R(k * 36)
        rd(r, (math.cos(a) * 1.0, math.sin(a) * 1.0, 2.5), (math.cos(a) * 1.0, math.sin(a) * 1.0, 2.75), 0.012, YELLOW_P())
    tor(r, 1.0, 0.015, 0, 0, 2.75, m=YELLOW_P(), seg=40)
    lx = E(r, rz=-35)
    for sx in (-1, 1):
        rd(lx, (sx * 0.2, -1.06, 0.15), (sx * 0.2, -1.06, 2.75), 0.018, YELLOW_P())
    for k in range(12):
        rd(lx, (-0.2, -1.06, 0.3 + k * 0.2), (0.2, -1.06, 0.3 + k * 0.2), 0.012, YELLOW_P())
    bx(r, 0.7, 0.01, 0.4, x=0.2, y=-1.0, z=1.2, m=pm((0.08, 0.2, 0.45), 0.1, 0.5), bev=0)
    mk(r, -0.08, 1.52, 0.56, 2, WHITE(), 9, -1.012, 0.04)
    rd(r, (0.7, -0.7, 0.35), (1.2, -0.95, 0.35), 0.06, steel)
    flange(r, 1.2, -0.95, 0.35, 0.06, 'X')
    handwheel(r, 0.95, -0.9, 0.5, 0.09)


@prop('pipe_elbow', 'Pipe elbow', 'industrial', 'pipe elbow bend industrial flange plumbing', 'urban scifi military survival', turn=-20, elev=14,
      cat='ind:Pipe elbows')
def b_pipe_elbow(r):
    pipe, steel = pm((0.18, 0.3, 0.2), 0.4, 0.5), STEEL_D()
    rr = 0.11
    flange(r, -0.45, 0, 0.02, rr, 'Z')
    rd(r, (-0.45, 0, 0), (-0.45, 0, 0.85), rr, pipe, seg=20)
    pts = bend(r, (-0.15, 0, 0.85), 0.3, rr, pipe, 'XZ', 180, 90, 8)
    rd(r, (-0.15, 0, 1.15), (0.55, 0, 1.15), rr, pipe, seg=20)
    cx(r, rr * 1.45, 0.04, x=0.2, z=1.15, m=steel)
    cx(r, rr * 1.45, 0.04, x=0.57, z=1.15, m=steel)
    cy(r, rr * 1.45, 0.04, x=-0.45, z=0.6, m=steel)
    bx(r, 0.08, 0.3, 1.0, x=0.35, m=steel)
    bx(r, 0.3, 0.3, 0.04, x=0.35, m=steel)
    tor(r, rr + 0.02, 0.012, 0.35, 0, 1.15, m=steel, rot=(0, 90, 0))
    bx(r, 0.12, 0.01, 0.06, x=-0.45, y=-rr - 0.002, z=0.3, m=YELLOW_P(), bev=0)
    plate(r, [(0, 0), (0.08, 0.04), (0, 0.08)], 0.005, x=0.0, y=-rr + 0.01, z=1.11, m=WHITE())


@prop('pipe_junction', 'Pipe junction', 'industrial', 'pipe junction tee valve wheel plumbing', 'urban scifi military survival', turn=-22, elev=14,
      cat='ind:Pipe junctions;ind:Valves')
def b_pipe_junction(r):
    pipe, steel = pm((0.5, 0.35, 0.08), 0.4, 0.5), STEEL_D()
    rr, z0 = 0.09, 0.45
    rd(r, (-0.8, 0, z0), (0.8, 0, z0), rr, pipe, seg=20)
    for x in (-0.6, 0.6):
        bx(r, 0.06, 0.25, z0 - rr, x=x, m=steel)
        bx(r, 0.25, 0.25, 0.03, x=x, m=steel)
        tor(r, rr + 0.015, 0.012, x, 0, z0, m=steel, rot=(0, 90, 0))
    bl(r, rr * 1.25, 0, 0, z0, m=pipe)
    rd(r, (0, 0, z0), (0, 0, 1.6), rr, pipe, seg=20)
    for z in (0.75, 1.25):
        cy(r, rr * 1.45, 0.04, z=z - 0.02, m=steel)
    bx(r, 0.24, 0.18, 0.2, z=0.9, m=steel, bev=0.02)
    cy(r, 0.02, 0.25, z=1.1, m=CHROME())
    tor(r, 0.13, 0.016, 0, 0, 1.35, m=pm((0.5, 0.05, 0.03), 0.3, 0.5), seg=24)
    for k in range(3):
        a = R(k * 120)
        rd(r, (0, 0, 1.35), (math.cos(a) * 0.13, math.sin(a) * 0.13, 1.35), 0.012, pm((0.5, 0.05, 0.03), 0.3, 0.5))
    for x in (-0.3, 0.3):
        cx(r, rr * 1.45, 0.04, x=x, z=z0, m=steel)
    gauge(r, -0.42, -0.06, z0 + 0.22, 0.05)
    rd(r, (-0.42, 0, z0), (-0.42, 0, z0 + 0.17), 0.015, steel)
    bx(r, 0.2, 0.01, 0.05, x=0.45, y=-rr - 0.004, z=z0 - 0.025, m=pm((0.05, 0.2, 0.6), 0, 0.5), bev=0)
    plate(r, [(0, 0), (0.06, 0.025), (0, 0.05)], 0.005, x=0.55, y=-rr - 0.006, z=z0 - 0.025, m=WHITE())


@prop('pump', 'Industrial pump', 'industrial', 'pump motor water industrial pipes machine', 'urban survival military scifi', turn=-28, elev=16,
      cat='ind:Pumps')
def b_pump(r):
    base, motor, pumpc, steel = STEEL_D(), pm((0.08, 0.2, 0.35), 0.3, 0.45), pm((0.5, 0.08, 0.04), 0.3, 0.5), STEEL()
    bx(r, 1.3, 0.55, 0.1, m=base, bev=0.01)
    cx(r, 0.22, 0.6, x=-0.3, z=0.38, m=motor, seg=28)
    for k in range(8):
        cx(r, 0.235, 0.02, x=-0.55 + k * 0.07, z=0.38, m=motor, seg=28)
    bx(r, 0.45, 0.3, 0.16, x=-0.3, z=0.1, m=motor)
    bx(r, 0.15, 0.12, 0.1, x=-0.3, y=-0.02, z=0.6, m=motor)
    cx(r, 0.08, 0.2, x=0.1, z=0.38, m=steel)
    cx(r, 0.24, 0.2, x=0.35, z=0.38, m=pumpc, axis='X', seg=28)
    bl(r, 0.24, 0.42, 0, 0.38, m=pumpc, s=(0.4, 1, 1))
    bx(r, 0.3, 0.3, 0.16, x=0.35, z=0.1, m=pumpc)
    rd(r, (0.5, 0, 0.38), (0.75, 0, 0.38), 0.09, pumpc, seg=18)
    flange(r, 0.7, 0, 0.38, 0.09, 'X')
    rd(r, (0.35, 0, 0.6), (0.35, 0, 1.05), 0.08, pumpc, seg=18)
    cy(r, 0.12, 0.04, x=0.35, z=0.8, m=STEEL_D())
    bend(r, (0.6, 0, 1.05), 0.25, 0.08, pumpc, 'XZ', 180, 90, 6)
    rd(r, (0.6, 0, 1.3), (0.75, 0, 1.3), 0.08, pumpc, seg=18)
    gauge(r, 0.35, -0.12, 0.9, 0.05)
    rd(r, (0.35, -0.08, 0.9), (0.35, 0, 0.9), 0.012, steel)
    plate(r, [(0, 0), (0.1, 0.04), (0, 0.08)], 0.005, x=0.15, y=-0.29, z=0.04, m=YELLOW_P())


@prop('transformer', 'Transformer', 'industrial', 'transformer electrical substation power high voltage insulators', 'urban survival military', turn=-22, elev=12,
      cat='ind:Transformers;urb:Electrical transformers')
def b_transformer(r):
    body, dark, porc = pm((0.25, 0.3, 0.26), 0.3, 0.55), STEEL_D(), pm((0.45, 0.25, 0.12), 0.1, 0.25)
    bx(r, 1.1, 0.8, 0.12, m=CONCRETE())
    bx(r, 0.8, 0.6, 1.0, z=0.12, m=body, bev=0.015)
    for sx in (-1, 1):
        for k in range(7):
            bx(r, 0.12, 0.025, 0.8, x=sx * 0.46, y=-0.24 + k * 0.08, z=0.2, m=body, bev=0)
    bx(r, 0.84, 0.64, 0.05, z=1.12, m=body, bev=0.01)
    for k in range(3):
        x = -0.25 + k * 0.25
        cy(r, 0.05, 0.05, x=x, z=1.17, m=dark)
        for j in range(5):
            cy(r, 0.07 - (j % 2) * 0.02, 0.04, x=x, z=1.22 + j * 0.04, m=porc, seg=16)
        cy(r, 0.015, 0.08, x=x, z=1.42, m=BRASS())
    plate(r, [(0, 0), (0.18, 0), (0.09, 0.16)], 0.005, x=-0.09, y=-0.3, z=0.75, m=YELLOW_P())
    plate(r, [(0.075, 0.03), (0.105, 0.03), (0.1, 0.07), (0.115, 0.07), (0.08, 0.13), (0.085, 0.09), (0.07, 0.09)], 0.004, x=-0.09, y=-0.306, z=0.75, m=BLACK())
    mk(r, -0.25, 0.55, 0.5, 2, pm((0.8, 0.8, 0.75)), 7, -0.302, 0.02)
    rd(r, (0.25, -0.3, 0.12), (0.25, -0.3, 0.0), 0.02, dark)


@prop('breaker_panel', 'Circuit breaker panel', 'industrial', 'breaker panel fuse box electrical circuit switches wall', 'urban horror military scifi survival', mount='wall',
      cat='ind:Circuit breakers')
def b_breaker_panel(r):
    box, inner = pm((0.5, 0.52, 0.5), 0.3, 0.5), pm((0.2, 0.2, 0.21), 0.2, 0.6)
    bc(r, 0.7, 0.16, 1.0, y=-0.08, m=box, bev=0.01)
    bc(r, 0.62, 0.01, 0.92, y=-0.162, m=inner, bev=0)
    for row in range(4):
        z = 0.32 - row * 0.2
        bc(r, 0.52, 0.02, 0.05, y=-0.172, z=z, m=STEEL_D(), bev=0)
        for k in range(9):
            x = -0.22 + k * 0.055
            bc(r, 0.04, 0.03, 0.1, x=x, y=-0.18, z=z, m=pm((0.1, 0.1, 0.1), 0, 0.5), bev=0.004)
            bc(r, 0.016, 0.03, 0.03, x=x, y=-0.2, z=z + (0.02 if (k + row) % 4 else -0.02), m=WHITE() if (k + row * 3) % 7 else pm((0.6, 0.05, 0.03)), bev=0)
    for k in range(4):
        bc(r, 0.4, 0.004, 0.02, x=-0.05, y=-0.17, z=0.42 - k * 0.2 - 0.07 + 0.2, m=PAPER(), bev=0) if k == 0 else None
    d = E(r, 0.35, -0.16, 0, rz=160)
    bc(d, 0.7, 0.025, 1.0, x=-0.35, m=box, bev=0.01)
    bc(d, 0.3, 0.004, 0.2, x=-0.35, y=0.016, z=0.2, m=PAPER(), bev=0)
    plate(d, [(0, 0), (0.16, 0), (0.08, 0.14)], 0.005, x=-0.43, y=-0.012, z=0.25, m=YELLOW_P())
    cx(d, 0.02, 0.04, x=-0.62, y=-0.03, z=0.0, m=CHROME(), axis='Y')
    rd(r, (-0.2, -0.05, 0.5), (-0.2, -0.05, 0.75), 0.03, STEEL_D())
    rd(r, (0.15, -0.05, 0.5), (0.15, -0.05, 0.75), 0.03, STEEL_D())


@prop('welding_cart', 'Welding cart', 'industrial', 'welding welder cart gas bottles torch mask workshop', 'urban survival military', turn=-25, elev=14,
      cat='ind:Welding equipment')
def b_welding_cart(r):
    frame, unit = pm((0.15, 0.15, 0.15), 0.4, 0.5), pm((0.12, 0.3, 0.6), 0.2, 0.45)
    bx(r, 0.7, 0.5, 0.04, z=0.12, m=frame)
    for sx in (-1, 1):
        wheel(r, sx * 0.3, 0.18, 0.12, 0.12, 0.05)
        rd(r, (sx * 0.33, 0.24, 0.12), (sx * 0.33, 0.24, 1.15), 0.016, frame)
        cy(r, 0.03, 0.08, x=sx * 0.3, y=-0.2, m=RUBBER())
    rd(r, (-0.33, 0.24, 1.15), (0.33, 0.24, 1.15), 0.016, frame)
    for k, (x, c, cap) in enumerate(((-0.17, (0.06, 0.06, 0.06), (0.3, 0.3, 0.3)), (0.17, (0.08, 0.25, 0.1), (0.7, 0.7, 0.7)))):
        cy(r, 0.11, 0.95, x=x, y=0.12, z=0.16, m=pm(c, 0.3, 0.45), seg=24)
        bl(r, 0.11, x, 0.12, 1.11, m=pm(cap, 0.3, 0.45), s=(1, 1, 0.6))
        cy(r, 0.03, 0.08, x=x, y=0.12, z=1.16, m=BRASS())
        gauge(r, x + 0.04, 0.04, 1.2, 0.035)
    rd(r, (-0.33, 0.12, 0.8), (0.33, 0.12, 0.8), 0.014, frame)
    bx(r, 0.45, 0.35, 0.3, y=-0.07, z=0.16, m=unit, bev=0.015)
    bx(r, 0.3, 0.01, 0.12, y=-0.25, z=0.3, m=pm((0.1, 0.1, 0.1)), bev=0)
    for k in range(2):
        cx(r, 0.025, 0.02, x=-0.08 + k * 0.08, y=-0.26, z=0.36, m=BLACK(), axis='Y')
    for k in range(3):
        tor(r, 0.12 - k * 0.01, 0.012, 0.0, -0.08, 0.48 + k * 0.025, m=pm((0.6, 0.05, 0.03), 0, 0.6), seg=20)
    m_ = E(r, -0.36, -0.05, 0.9, rz=90, rx=-10)
    bx(m_, 0.22, 0.12, 0.28, m=pm((0.08, 0.08, 0.08), 0, 0.6), bev=0.04)
    bx(m_, 0.12, 0.01, 0.06, y=-0.065, z=0.16, m=pm((0.05, 0.25, 0.1), 0.4, 0.2), bev=0)


@prop('machine_lathe', 'Lathe', 'industrial', 'lathe machine tool workshop factory metalwork industrial', 'urban survival military', turn=-18, elev=14,
      cat='ind:Industrial machinery')
def b_machine_lathe(r):
    paint, dark, steel = pm((0.2, 0.3, 0.25), 0.2, 0.5), STEEL_D(), CHROME()
    for x in (-0.6, 0.55):
        bx(r, 0.35, 0.5, 0.75, x=x, m=paint, bev=0.015)
    bx(r, 0.4, 0.02, 0.4, x=-0.6, y=-0.255, z=0.15, m=paint, bev=0.006)
    bx(r, 1.6, 0.6, 0.05, z=0.75, m=dark, bev=0.01)
    bx(r, 1.5, 0.3, 0.12, z=0.8, m=paint, bev=0.01)
    bx(r, 0.45, 0.45, 0.42, x=-0.5, z=0.92, m=paint, bev=0.02)
    for k in range(3):
        cx(r, 0.025, 0.04, x=-0.6 + k * 0.1, y=-0.24, z=1.2, m=BLACK(), axis='Y')
    cx(r, 0.13, 0.1, x=-0.22, z=1.08, m=steel, seg=24)
    for k in range(3):
        bc(r, 0.04, 0.03, 0.06, x=-0.17, y=math.cos(R(k * 120)) * 0.1, z=1.08 + math.sin(R(k * 120)) * 0.1, m=dark, bev=0)
    cx(r, 0.03, 0.4, x=0.05, z=1.08, m=steel)
    bx(r, 0.25, 0.4, 0.12, x=0.1, y=-0.05, z=0.92, m=paint, bev=0.01)
    bx(r, 0.12, 0.12, 0.08, x=0.1, z=1.04, m=dark, bev=0.006)
    bx(r, 0.25, 0.25, 0.2, x=0.55, z=0.92, m=paint, bev=0.015)
    cx(r, 0.04, 0.15, x=0.4, z=1.08, m=steel)
    cx(r, 0.05, 0.08, x=0.72, z=1.02, m=dark)
    rd(r, (-0.7, -0.22, 0.88), (0.7, -0.22, 0.88), 0.012, steel)
    tor(r, 0.06, 0.01, 0.1, -0.28, 0.95, m=steel, rot=(90, 0, 0), seg=16)
    bx(r, 0.14, 0.01, 0.14, x=-0.5, y=-0.23, z=1.0, m=pm((0.75, 0.6, 0.1)), bev=0)
    bx(r, 1.0, 0.45, 0.02, x=0.0, y=0.0, z=0.3, m=dark, bev=0)


@prop('conveyor', 'Conveyor belt', 'industrial', 'conveyor belt rollers factory warehouse boxes line', 'urban scifi', views=5, elev=16,
      cat='ind:Conveyor belts')
def b_conveyor(r):
    frame, belt, steel = pm((0.25, 0.27, 0.3), 0.4, 0.5), pm((0.03, 0.03, 0.03), 0, 0.7), STEEL()
    L_, W, H = 2.0, 0.6, 0.8
    for x in (-0.85, 0.0, 0.85):
        for sy in (-1, 1):
            bx(r, 0.05, 0.05, H - 0.06, x=x, y=sy * (W / 2 - 0.02), m=frame, bev=0.004)
            bx(r, 0.1, 0.1, 0.02, x=x, y=sy * (W / 2 - 0.02), m=frame, bev=0)
        bx(r, 0.04, W - 0.04, 0.04, x=x, z=0.2, m=frame, bev=0)
    for sy in (-1, 1):
        bx(r, L_, 0.04, 0.14, y=sy * (W / 2), z=H - 0.12, m=YELLOW_P(), bev=0.006)
    bx(r, L_ - 0.06, W - 0.06, 0.03, z=H - 0.06, m=belt, bev=0.004)
    for sx in (-1, 1):
        cx(r, 0.05, W - 0.04, x=sx * (L_ / 2 - 0.04), z=H - 0.07, m=steel, axis='Y')
    for k in range(9):
        cx(r, 0.02, W + 0.02, x=-0.8 + k * 0.2, z=0.5, m=steel, axis='Y')
    for k, (x, s_) in enumerate(((-0.55, 0.36), (0.2, 0.3), (0.7, 0.26))):
        bx(r, s_, s_ * 0.8, s_ * 0.7, x=x, z=H - 0.03, m=pm((0.45, 0.32, 0.16), 0, 0.85), rot=(0, 0, k * 8 - 6), bev=0.006)
        bx(r, s_ + 0.004, 0.05, 0.004, x=x, z=H - 0.03 + s_ * 0.7, m=pm((0.6, 0.55, 0.4), 0, 0.5), rot=(0, 0, k * 8 - 6), bev=0)
    bx(r, 0.18, 0.12, 0.25, x=-0.95, y=-W / 2 - 0.08, z=0.6, m=pm((0.55, 0.56, 0.55), 0.3, 0.5), bev=0.01)
    cx(r, 0.03, 0.02, x=-0.95, y=-W / 2 - 0.145, z=0.78, m=pm((0.7, 0.05, 0.03), 0, 0.4), axis='Y')
    cx(r, 0.025, 0.02, x=-0.95, y=-W / 2 - 0.145, z=0.68, m=pm((0.1, 0.5, 0.1), 0, 0.4), axis='Y')


@prop('industrial_fan', 'Industrial fan', 'industrial', 'fan industrial drum cooling ventilation floor caged', 'urban survival military horror', turn=-18, elev=10,
      cat='ind:Industrial fans')
def b_industrial_fan(r):
    frame, blade, guard = STEEL_D(), pm((0.45, 0.47, 0.5), 0.6, 0.4), pm((0.12, 0.12, 0.13), 0.5, 0.5)
    for sx in (-1, 1):
        rd(r, (sx * 0.42, 0, 0.1), (sx * 0.5, 0, 0.62), 0.025, frame)
        wheel(r, sx * 0.42, 0, 0.07, 0.07, 0.04)
    rd(r, (-0.42, 0, 0.1), (0.42, 0, 0.1), 0.025, frame)
    c = E(r, 0, 0, 0.62, rx=-5)
    tb(E(c, rx=90), 0.48, 0.48, 0.03, 0.3, z=-0.15, m=frame, seg=36)
    cx(c, 0.46, 0.01, y=0.1, m=pm((0.02, 0.02, 0.02), 0, 0.5), axis='Y', seg=36)
    for k in range(5):
        a = k * 72
        b = E(c, 0, -0.02, 0, ry=a)
        bc(b, 0.12, 0.015, 0.38, z=0.2, m=blade, rot=(0, 0, 0), bev=0.02)
    cx(c, 0.08, 0.12, y=-0.05, m=guard, axis='Y')
    for k in range(4):
        tor(c, 0.12 + k * 0.11, 0.008, 0, -0.17, 0, m=guard, rot=(90, 0, 0), seg=32)
    for k in range(8):
        a = R(k * 45)
        rd(c, (0, -0.17, 0), (math.cos(a) * 0.47, -0.17, math.sin(a) * 0.47), 0.008, guard)
    cx(c, 0.16, 0.25, y=0.25, m=frame, axis='Y')
    bx(r, 0.12, 0.06, 0.08, x=0.3, y=-0.05, z=0.12, m=pm((0.6, 0.05, 0.03)), bev=0.006)


@prop('vent_unit', 'Ventilation unit', 'industrial', 'ventilation hvac air conditioning unit duct rooftop fan', 'urban scifi military survival', turn=-24, elev=18,
      cat='ind:Ventilation units')
def b_vent_unit(r):
    body, dark, duct = pm((0.55, 0.56, 0.55), 0.4, 0.45), pm((0.05, 0.05, 0.05), 0, 0.6), pm((0.6, 0.62, 0.62), 0.8, 0.35)
    bx(r, 1.3, 0.85, 0.08, m=STEEL_D())
    bx(r, 1.2, 0.8, 0.9, z=0.08, m=body, bev=0.015)
    bx(r, 0.55, 0.01, 0.7, x=-0.28, y=-0.405, z=0.18, m=dark, bev=0)
    for k in range(12):
        bx(r, 0.53, 0.03, 0.025, x=-0.28, y=-0.415, z=0.2 + k * 0.055, m=body, rot=(30, 0, 0), bev=0)
    bx(r, 0.45, 0.01, 0.6, x=0.3, y=-0.405, z=0.2, m=body, bev=0.006)
    for k in range(4):
        cy(E(r, 0.3 + (k % 2) * 0.35 - 0.17, -0.41, 0.25 + (k // 2) * 0.5, rx=90), 0.012, 0.01, m=CHROME())
    cy(r, 0.3, 0.015, x=-0.2, z=0.98, m=dark, seg=32)
    for k in range(3):
        tor(r, 0.1 + k * 0.1, 0.008, -0.2, 0, 1.0, m=STEEL_D(), seg=32)
    for k in range(4):
        a = R(k * 45)
        rd(r, (-0.2 - math.cos(a) * 0.3, -math.sin(a) * 0.3, 1.0), (-0.2 + math.cos(a) * 0.3, math.sin(a) * 0.3, 1.0), 0.008, STEEL_D())
    bx(r, 0.4, 0.4, 0.3, x=0.35, y=0.1, z=0.98, m=duct, bev=0.01)
    bx(r, 0.35, 0.35, 0.6, x=0.35, y=0.1, z=1.28, m=duct, bev=0.01)
    for z in (1.28, 1.58):
        bx(r, 0.38, 0.38, 0.025, x=0.35, y=0.1, z=z, m=STEEL_D(), bev=0)
    plate(r, [(0, 0), (0.12, 0.05), (0, 0.1)], 0.005, x=0.6, y=-0.41, z=0.85, m=pm((0.05, 0.3, 0.7)))


@prop('air_compressor', 'Air compressor', 'industrial', 'compressor air tank pump workshop wheels hose', 'urban survival military', turn=-26, elev=14,
      cat='ind:Compressors')
def b_air_compressor(r):
    tank, red, steel = pm((0.55, 0.06, 0.03), 0.3, 0.45), pm((0.12, 0.12, 0.13), 0.4, 0.5), STEEL_D()
    cx(r, 0.22, 1.0, z=0.32, m=tank, seg=28)
    for sx in (-1, 1):
        bl(r, 0.22, sx * 0.5, 0, 0.32, m=tank, s=(0.35, 1, 1))
    wheel(r, -0.4, -0.2, 0.1, 0.1, 0.05)
    wheel(r, -0.4, 0.2, 0.1, 0.1, 0.05)
    bx(r, 0.06, 0.25, 0.12, x=0.45, m=RUBBER())
    bx(r, 0.75, 0.38, 0.03, x=0.0, z=0.54, m=steel)
    cy(r, 0.12, 0.3, x=0.18, z=0.57, m=red, seg=20)
    for k in range(5):
        cy(r, 0.14, 0.015, x=0.18, z=0.6 + k * 0.05, m=red, seg=20)
    cx(r, 0.13, 0.3, x=-0.18, z=0.7, m=pm((0.1, 0.25, 0.45), 0.3, 0.45), seg=24)
    bx(r, 0.06, 0.32, 0.3, x=0.0, z=0.57, m=pm((0.6, 0.6, 0.58), 0.3, 0.5), bev=0.01)
    rd(r, (0.5, 0, 0.55), (0.5, 0, 0.95), 0.016, steel)
    rd(r, (0.5, 0, 0.95), (0.62, 0, 0.95), 0.016, steel)
    gauge(r, 0.3, -0.24, 0.42, 0.04)
    for k in range(4):
        tor(r, 0.13, 0.01, 0.5, -0.32, 0.03 + k * 0.022, m=pm((0.6, 0.5, 0.05), 0, 0.5), seg=20)


@prop('hydraulic_press', 'Hydraulic press', 'industrial', 'press hydraulic machine factory workshop piston', 'urban survival military scifi', turn=-14, elev=12,
      cat='ind:Hydraulic equipment')
def b_hydraulic_press(r):
    paint, dark, steel = pm((0.65, 0.42, 0.03), 0.3, 0.5), STEEL_D(), CHROME()
    bx(r, 1.1, 0.7, 0.12, m=dark)
    for sx in (-1, 1):
        bx(r, 0.16, 0.25, 1.55, x=sx * 0.42, z=0.12, m=paint, bev=0.01)
    bx(r, 1.0, 0.4, 0.28, z=1.67, m=paint, bev=0.015)
    bx(r, 0.7, 0.4, 0.15, z=0.35, m=dark, bev=0.01)
    cy(r, 0.14, 0.25, z=1.8, m=dark)
    cy(r, 0.07, 0.52, z=1.15, m=steel)
    bx(r, 0.6, 0.32, 0.1, z=1.05, m=paint, bev=0.01)
    bx(r, 0.35, 0.3, 0.2, z=0.5, m=pm((0.35, 0.34, 0.32), 0.7, 0.4), bev=0.02)
    bx(r, 0.25, 0.15, 0.4, x=0.65, y=-0.1, z=0.7, m=pm((0.5, 0.52, 0.5), 0.3, 0.5), bev=0.01)
    for k, c in enumerate(((0.1, 0.6, 0.15), (0.7, 0.05, 0.03))):
        cx(r, 0.03, 0.02, x=0.65, y=-0.18, z=0.98 - k * 0.1, m=pm(c), axis='Y')
    hz = E(r)
    for sx in (-1, 1):
        for k in range(5):
            bx(hz, 0.16, 0.005, 0.05, x=sx * 0.42, y=-0.128, z=0.3 + k * 0.1, m=BLACK() if k % 2 else YELLOW_P(), bev=0)
    rd(r, (0.55, 0.0, 1.0), (0.42, 0.1, 1.6), 0.02, BLACK())


@prop('jib_crane', 'Jib crane', 'industrial', 'crane jib hoist workshop lifting chain hook', 'urban survival military', turn=-30, elev=10,
      cat='ind:Cranes')
def b_jib_crane(r):
    paint, dark = YELLOW_P(), STEEL_D()
    bx(r, 0.6, 0.6, 0.06, m=CONCRETE())
    cy(r, 0.09, 2.0, z=0.06, m=paint, seg=20)
    for k in range(4):
        a = R(k * 90 + 45)
        rd(r, (math.cos(a) * 0.25, math.sin(a) * 0.25, 0.06), (0, 0, 0.5), 0.02, paint)
    bx(r, 1.5, 0.1, 0.14, x=0.65, z=1.85, m=paint, bev=0.006)
    rd(r, (0.0, 0, 1.5), (0.9, 0, 1.86), 0.03, paint)
    bx(r, 0.14, 0.16, 0.1, x=1.0, z=1.75, m=dark, bev=0.01)
    for k in range(9):
        tor(r, 0.022, 0.006, 1.0, 0, 1.68 - k * 0.06, m=dark, rot=(90, 0, (k % 2) * 90), seg=10, seg2=5)
    bx(r, 0.1, 0.07, 0.12, x=1.0, z=1.06, m=paint, bev=0.01)
    bend(r, (1.0, 0, 0.98), 0.05, 0.014, dark, 'XZ', 90, 330, 8)
    bx(r, 0.25, 0.16, 0.2, x=0.0, y=-0.12, z=1.0, m=pm((0.5, 0.5, 0.48), 0.3, 0.5), bev=0.01)


@prop('chain_hoist', 'Chain hoist', 'industrial', 'hoist chain block hook ceiling beam lifting', 'urban horror survival military', mount='ceiling', solid=False,
      cat='ind:Hoists')
def b_chain_hoist(r):
    beam, paint, chain = STEEL_D(), YELLOW_P(), pm((0.2, 0.2, 0.2), 0.8, 0.5)
    bc(r, 1.6, 0.18, 0.025, z=-0.0125, m=beam, bev=0)
    bc(r, 1.6, 0.02, 0.25, z=-0.15, m=beam, bev=0)
    bc(r, 1.6, 0.18, 0.025, z=-0.29, m=beam, bev=0)
    bc(r, 0.3, 0.24, 0.08, z=-0.34, m=paint, bev=0.01)
    for sx in (-1, 1):
        cx(r, 0.05, 0.03, x=sx * 0.1, y=-0.11, z=-0.27, m=beam, axis='Y')
    cy(r, 0.12, 0.25, z=-0.66, m=paint, seg=20)
    cx(r, 0.13, 0.24, z=-0.55, m=paint, axis='Y', seg=20)
    cx(r, 0.15, 0.03, y=-0.13, z=-0.55, m=beam, axis='Y', seg=20)
    for k in range(10):
        tor(r, 0.022, 0.006, 0.04, 0, -0.7 - k * 0.06, m=chain, rot=(90, 0, (k % 2) * 90), seg=10, seg2=5)
    for k in range(13):
        tor(r, 0.018, 0.005, -0.08, -0.14, -0.6 - k * 0.05, m=chain, rot=(90, 0, (k % 2) * 90), seg=10, seg2=5)
    bx(r, 0.12, 0.08, 0.14, x=0.04, z=-1.42, m=paint, bev=0.01)
    bend(r, (0.04, 0, -1.48), 0.06, 0.016, beam, 'XZ', 90, 330, 8)


@prop('warning_beacon', 'Warning beacon', 'industrial', 'beacon warning light rotating amber alarm flashing', 'urban scifi military horror survival', size=0.5, mount='wall',
      light=L('#ffa020', 2, True), cat='ind:Warning lights;light:Warning beacon')
def b_warning_beacon(r):
    base = pm((0.12, 0.12, 0.13), 0.4, 0.5)
    bc(r, 0.12, 0.04, 0.16, y=-0.02, m=base, bev=0.006)
    bc(r, 0.08, 0.14, 0.04, y=-0.1, z=-0.04, m=base, bev=0.006)
    cy(r, 0.08, 0.04, y=-0.16, z=-0.04, m=base, seg=20)
    cy(r, 0.07, 0.14, y=-0.16, z=0.0, m=glass((1.0, 0.55, 0.05), 0.75, (1.0, 0.55, 0.05), 6), seg=20)
    bl(r, 0.07, 0, -0.16, 0.14, m=glass((1.0, 0.55, 0.05), 0.75, (1.0, 0.55, 0.05), 6), s=(1, 1, 0.5))
    bc(r, 0.03, 0.09, 0.08, y=-0.16, z=0.06, m=gm((1.0, 0.85, 0.5), 10), bev=0)
    lamp_light(r, 0, -0.3, 0.05, 0.3, (1.0, 0.6, 0.15))


@prop('gauge_panel', 'Gauge panel', 'industrial', 'gauges dials pressure panel pipes meters wall control', 'urban scifi military horror survival', mount='wall',
      cat='ind:Pressure gauges')
def b_gauge_panel(r):
    panel, pipe = pm((0.3, 0.33, 0.3), 0.3, 0.5), STEEL_D()
    bc(r, 0.85, 0.04, 0.6, y=-0.02, m=panel, bev=0.01)
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx(r, 0.015, 0.01, x=sx * 0.39, y=-0.045, z=sz * 0.26, m=CHROME(), axis='Y')
    for k, x in enumerate((-0.26, 0.0, 0.26)):
        gauge(r, x, -0.075, 0.1, 0.085 if k == 1 else 0.07)
        rd(r, (x, -0.05, 0.0), (x, -0.05, -0.32 - k * 0.0), 0.018, pipe)
        cx(r, 0.03, 0.04, x=x, y=-0.05, z=-0.18, m=pm((0.55, 0.06, 0.03), 0.3, 0.5), axis='Y')
    for k in range(3):
        bc(r, 0.12, 0.004, 0.03, x=-0.26 + k * 0.26, y=-0.042, z=-0.04, m=PAPER(), bev=0)
    rd(r, (-0.42, -0.05, -0.12), (0.42, -0.05, -0.12), 0.02, pipe)


@prop('electric_meter', 'Electricity meter', 'industrial', 'meter electricity power dial wall box utility', 'urban horror survival', size=0.5, mount='wall',
      cat='ind:Meters')
def b_electric_meter(r):
    box, dark = pm((0.5, 0.52, 0.5), 0.2, 0.5), pm((0.1, 0.1, 0.1), 0, 0.5)
    bc(r, 0.32, 0.14, 0.44, y=-0.07, m=box, bev=0.012)
    cx(r, 0.11, 0.05, y=-0.16, z=0.07, m=glass((0.7, 0.75, 0.75), 0.35), axis='Y', seg=28)
    cx(r, 0.095, 0.01, y=-0.145, z=0.07, m=pm((0.8, 0.8, 0.76)), axis='Y', seg=28)
    bc(r, 0.12, 0.012, 0.035, y=-0.152, z=0.1, m=dark, bev=0)
    for k in range(5):
        bc(r, 0.018, 0.004, 0.025, x=-0.044 + k * 0.022, y=-0.159, z=0.1, m=WHITE(), bev=0)
    cx(r, 0.06, 0.004, y=-0.152, z=0.03, m=pm((0.3, 0.3, 0.3), 0.8, 0.3), axis='Y')
    bc(r, 0.2, 0.01, 0.06, y=-0.143, z=-0.13, m=dark, bev=0)
    for x in (-0.08, 0.0, 0.08):
        rd(r, (x, -0.06, -0.22), (x, -0.06, -0.5), 0.016, STEEL_D())


@prop('pallet_rack', 'Pallet racking', 'industrial', 'shelving racking pallet warehouse storage shelves industrial', 'urban survival military', turn=-16, elev=12,
      cat='ind:Industrial shelving', fit=True)
def b_pallet_rack(r):
    up, beam, wood = pm((0.08, 0.2, 0.5), 0.3, 0.5), pm((0.75, 0.35, 0.03), 0.3, 0.5), WOOD_L()
    W, D, H = 1.8, 0.8, 1.85
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.06, 0.06, H, x=sx * W / 2, y=sy * D / 2, m=up, bev=0.004)
        for k in range(6):
            rd(r, (sx * W / 2, -D / 2, 0.1 + k * 0.33), (sx * W / 2, D / 2, 0.27 + k * 0.33), 0.012, up)
    rnd = random.Random(14)
    for lv, z in enumerate((0.1, 0.66, 1.22)):
        for sy in (-1, 1):
            bx(r, W, 0.05, 0.1, y=sy * D / 2, z=z, m=beam, bev=0.004)
        for sx in (-1, 1):
            x = sx * 0.42
            bx(r, 0.75, 0.7, 0.12, x=x, z=z + 0.1, m=wood, bev=0.006)
            kind = rnd.random()
            if kind < 0.5:
                bx(r, 0.7, 0.62, rnd.uniform(0.28, 0.4), x=x, z=z + 0.22, m=pm((0.45, 0.32, 0.16), 0, 0.85), bev=0.008)
                bx(r, 0.7, 0.63, 0.04, x=x, z=z + 0.4, m=pm((0.5, 0.42, 0.25), 0, 0.5), bev=0) if lv < 2 else None
            elif kind < 0.8:
                for k in range(2):
                    cy(r, 0.16, 0.4, x=x - 0.17 + k * 0.34, z=z + 0.22, m=pm(((0.1, 0.2, 0.5), (0.5, 0.1, 0.05))[lv % 2], 0.4, 0.45), seg=20)
            else:
                for k in range(4):
                    bx(r, 0.32, 0.28, 0.22, x=x - 0.17 + (k % 2) * 0.34, y=-0.15 + (k // 2) * 0.3, z=z + 0.22, m=pm((0.5, 0.36, 0.18), 0, 0.85), bev=0.006)


@prop('cable_spool', 'Cable spool', 'industrial', 'cable spool drum reel wooden wire construction', 'urban survival military', turn=-34, elev=14,
      cat='ind:Cable spools')
def b_cable_spool(r):
    wood, cable = WOOD_L(), pm((0.05, 0.05, 0.05), 0, 0.5)
    rr = 0.5
    for sx in (-1, 1):
        cx(r, rr, 0.05, x=sx * 0.3, z=rr, m=wood, seg=32)
        cx(r, 0.09, 0.06, x=sx * 0.33, z=rr, m=STEEL_D())
    cx(r, 0.34, 0.55, z=rr, m=cable, seg=28)
    for k in range(6):
        tor(r, 0.345, 0.018, -0.23 + k * 0.09, 0, rr, m=cable, rot=(0, 90, 0), seg=28)
    rd(r, (0.1, -0.3, 0.75), (0.25, -0.6, 0.05), 0.02, cable)
    rd(r, (0.25, -0.6, 0.02), (0.6, -0.55, 0.02), 0.02, cable)


@prop('hose_reel', 'Hose reel', 'industrial', 'hose reel fire water wall coiled nozzle', 'urban horror survival military', mount='wall', size=0.5,
      cat='ind:Hoses')
def b_hose_reel(r):
    red, hose = pm((0.55, 0.04, 0.03), 0.3, 0.45), pm((0.6, 0.06, 0.04), 0, 0.6)
    bc(r, 0.12, 0.04, 0.12, y=-0.02, m=red, bev=0.006)
    cx(r, 0.03, 0.12, y=-0.08, m=STEEL(), axis='Y')
    cx(r, 0.32, 0.015, y=-0.06, m=red, axis='Y', seg=32)
    tor(r, 0.32, 0.014, 0, -0.22, 0, m=red, rot=(90, 0, 0), seg=32)
    for k in range(3):
        a = R(90 + k * 120)
        rd(r, (0, -0.22, 0), (math.cos(a) * 0.32, -0.22, math.sin(a) * 0.32), 0.012, red)
    for k in range(4):
        tor(r, 0.15 + k * 0.035, 0.028, 0, -0.14, 0, m=hose, rot=(90, 0, 0), seg=32)
    rd(r, (0.28, -0.14, -0.05), (0.2, -0.2, -0.4), 0.028, hose)
    cy(r, 0.03, 0.12, x=0.2, y=-0.2, z=-0.52, m=BRASS(), r2=0.015)


@prop('machine_guard', 'Machine guard fence', 'industrial', 'guard fence mesh safety cage panel barrier machinery', 'urban scifi military', turn=-14, elev=10,
      cat='ind:Machinery guards')
def b_machine_guard(r):
    frame, mesh = YELLOW_P(), pm((0.12, 0.12, 0.12), 0.5, 0.5)
    W, H = 1.8, 1.9
    for x in (-W / 2, 0, W / 2):
        bx(r, 0.06, 0.06, H, x=x, m=frame, bev=0.004)
        bx(r, 0.16, 0.16, 0.02, x=x, m=frame, bev=0)
    for z in (0.12, H - 0.03):
        rd(r, (-W / 2, 0, z), (W / 2, 0, z), 0.018, frame)
    for k in range(1, 18):
        x = -W / 2 + k * W / 18
        if abs(x) > 0.04:
            rd(r, (x, 0, 0.12), (x, 0, H - 0.03), 0.005, mesh, seg=4)
    for k in range(1, 18):
        z = 0.12 + k * (H - 0.15) / 18
        rd(r, (-W / 2, 0, z), (W / 2, 0, z), 0.005, mesh, seg=4)
    bc(r, 0.3, 0.008, 0.2, x=-0.45, y=-0.035, z=1.25, m=pm((0.8, 0.8, 0.78)), bev=0)
    bc(r, 0.3, 0.009, 0.06, x=-0.45, y=-0.037, z=1.32, m=pm((0.6, 0.04, 0.03)), bev=0)
    mk(r, -0.57, 1.24, 0.24, 2, BLACK(), 21, -0.04, 0.02)


@prop('maintenance_cart', 'Maintenance cart', 'industrial', 'cart maintenance tools utility trolley janitor workshop', 'urban horror survival military', turn=-24, elev=14,
      cat='ind:Maintenance carts')
def b_maintenance_cart(r):
    body, steel = pm((0.15, 0.3, 0.55), 0.2, 0.5), STEEL()
    W, D = 0.9, 0.5
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.03, 0.03, 0.9, x=sx * (W / 2 - 0.02), y=sy * (D / 2 - 0.02), z=0.1, m=steel, bev=0)
            caster(r, sx * (W / 2 - 0.04), sy * (D / 2 - 0.04))
    for z in (0.14, 0.52, 0.94):
        bx(r, W, D, 0.04, z=z, m=body, bev=0.006)
        bx(r, W, 0.01, 0.06, y=-D / 2, z=z, m=body, bev=0)
    rd(r, (W / 2 + 0.06, -0.15, 0.98), (W / 2 + 0.06, 0.15, 0.98), 0.016, steel)
    for sy in (-1, 1):
        rd(r, (W / 2, sy * 0.15, 0.98), (W / 2 + 0.06, sy * 0.15, 0.98), 0.016, steel)
    bx(r, 0.45, 0.22, 0.16, x=-0.15, z=0.98, m=pm((0.6, 0.06, 0.03), 0.3, 0.45), bev=0.01)
    rd(r, (-0.3, 0, 1.18), (0.0, 0, 1.18), 0.012, BLACK())
    for k in range(3):
        cy(r, 0.05, 0.16, x=0.2 + k * 0.1, y=0.05, z=0.98, m=pm(((0.6, 0.45, 0.05), (0.1, 0.3, 0.1), (0.5, 0.5, 0.5))[k], 0.3, 0.45))
    bx(r, 0.3, 0.25, 0.22, x=-0.2, z=0.56, m=pm((0.45, 0.32, 0.16), 0, 0.85), bev=0.006)
    cy(r, 0.13, 0.26, x=0.2, z=0.56, m=pm((0.65, 0.5, 0.03), 0.1, 0.5), r2=0.15)
    rd(r, (0.2, 0.05, 0.6), (0.3, 0.1, 1.5), 0.012, WOOD_L())
    bx(r, 0.4, 0.3, 0.12, x=0.0, z=0.18, m=pm((0.3, 0.3, 0.3), 0.3, 0.5), bev=0.01)


@prop('shipping_crate', 'Shipping crate', 'industrial', 'crate shipping wooden cargo freight stencil box large', 'urban military survival', turn=-24, elev=14,
      cat='ind:Shipping crates')
def b_shipping_crate(r):
    wood, frame = pm((0.45, 0.32, 0.17), 0, 0.85), pm((0.32, 0.22, 0.11), 0, 0.85)
    W, D, H = 1.3, 0.9, 0.95
    bx(r, W, D, H, m=wood, bev=0.006)
    for k in range(1, 5):
        bx(r, W + 0.004, D + 0.004, 0.006, z=k * H / 5, m=pm((0.3, 0.2, 0.1), 0, 0.9), bev=0)
    for sy in (-1, 1):
        for sx in (-1, 1):
            bx(r, 0.1, 0.03, H, x=sx * (W / 2 - 0.05), y=sy * (D / 2 + 0.01), m=frame, bev=0.004)
            bx(r, 0.03, 0.1, H, x=sx * (W / 2 + 0.01), y=sy * (D / 2 - 0.05), m=frame, bev=0.004)
        for z in (0.0, H - 0.1):
            bx(r, W, 0.03, 0.1, y=sy * (D / 2 + 0.01), z=z, m=frame, bev=0.004)
        rd(r, (-W / 2 + 0.1, sy * (D / 2 + 0.012), 0.1), (W / 2 - 0.1, sy * (D / 2 + 0.012), H - 0.1), 0.035, frame, seg=4)
    bx(r, W - 0.1, D - 0.1, 0.02, z=H, m=frame, bev=0)
    mk(r, -0.42, 0.75, 0.3, 2, BLACK(), 33, -D / 2 - 0.03, 0.04)
    plate(r, [(0, 0), (0.04, 0), (0.04, 0.12), (0.08, 0.12), (0.02, 0.2), (-0.04, 0.12), (0, 0.12)], 0.004, x=0.35, y=-D / 2 - 0.03, z=0.45, m=BLACK())
    plate(r, [(0, 0), (0.04, 0), (0.04, 0.12), (0.08, 0.12), (0.02, 0.2), (-0.04, 0.12), (0, 0.12)], 0.004, x=0.47, y=-D / 2 - 0.03, z=0.45, m=BLACK())


# --------------------------------------------------------------------- military

@prop('jersey_barrier', 'Concrete barrier', 'military', 'barrier concrete jersey road block wall checkpoint', 'military urban survival', turn=-26, elev=14,
      cat='mil:Barricades;urb:Road barriers;urb:Construction barriers')
def b_jersey_barrier(r):
    conc = CONCRETE()
    pts = [(-0.3, 0), (0.3, 0), (0.3, 0.08), (0.18, 0.3), (0.08, 0.81), (-0.08, 0.81), (-0.18, 0.3), (-0.3, 0.08)]
    e = E(r, rz=90)
    pl = plate(e, pts, 2.0, y=1.0, m=conc)
    M.bevel(pl, 0.012)
    for x in (-0.6, 0.6):
        bx(r, 0.18, 0.62, 0.08, x=x, y=0, z=0.0, m=pm((0.12, 0.12, 0.11), 0, 0.9), bev=0)
    for k in range(5):
        bx(r, 0.2, 0.01, 0.12, x=-0.8 + k * 0.4, y=-0.137, z=0.55, m=pm((0.7, 0.05, 0.03), 0, 0.6) if k % 2 else WHITE(), rot=(-11, 0, 0), bev=0)
    bx(r, 0.2, 0.01, 0.12, x=0.3, y=-0.15, z=0.15, m=pm((0.25, 0.24, 0.22), 0, 0.9), rot=(-40, 0, 0), bev=0)


@prop('roadblock', 'Striped roadblock', 'military', 'roadblock barrier striped sawhorse checkpoint warning lamp', 'military urban survival', turn=-20, elev=12,
      light=L('#ff9a20', 2, True), cat='mil:Roadblocks;urb:Construction barriers')
def b_roadblock(r):
    wood, red, white = WOOD_L(), pm((0.6, 0.05, 0.03), 0, 0.5), pm((0.75, 0.75, 0.72), 0, 0.5)
    for x in (-0.75, 0.75):
        for sy in (-1, 1):
            rd(r, (x, sy * 0.28, 0), (x, sy * 0.03, 1.0), 0.03, wood, seg=6)
        rd(r, (x, -0.17, 0.4), (x, 0.17, 0.4), 0.02, wood, seg=6)
    for z in (0.95, 0.6):
        for k in range(8):
            bx(r, 0.25, 0.03, 0.18, x=-0.875 + k * 0.25, y=-0.04, z=z - 0.09, m=red if k % 2 else white, bev=0)
    cy(r, 0.07, 0.05, x=-0.75, y=0, z=1.04, m=BLACK())
    cy(r, 0.06, 0.08, x=-0.75, z=1.09, m=glass((1.0, 0.55, 0.05), 0.75, (1.0, 0.55, 0.05), 6))
    lamp_light(r, -0.75, -0.2, 1.15, 0.3, (1.0, 0.6, 0.15))


@prop('weapon_case', 'Weapon case', 'military', 'weapon case rifle hard case open foam gun storage', 'military urban scifi survival', turn=-10, elev=34, solid=False,
      cat='mil:Weapon cases;loot:Weapon cases')
def b_weapon_case(r):
    shell, foam, gun = pm((0.1, 0.11, 0.08), 0.1, 0.6), pm((0.16, 0.16, 0.17), 0, 0.95), pm((0.02, 0.02, 0.022), 0.4, 0.45)
    L_, W = 1.2, 0.4
    bx(r, L_, W, 0.12, m=shell, bev=0.02)
    bx(r, L_ - 0.06, W - 0.06, 0.005, z=0.12, m=foam, bev=0)
    lid = E(r, 0, W / 2, 0.12, rx=-100)
    bx(lid, L_, W, 0.1, y=-W / 2, m=shell, bev=0.02)
    g = E(r, -0.05, -0.02, 0.125)
    bx(g, 0.5, 0.06, 0.02, x=0.12, m=gun, bev=0)
    bx(g, 0.28, 0.06, 0.03, x=0.1, y=0, m=gun, bev=0.006)
    rd(g, (0.35, 0, 0.015), (0.55, 0, 0.015), 0.012, gun)
    bx(g, 0.05, 0.1, 0.02, x=0.0, y=-0.07, m=gun, rot=(0, 0, 12), bev=0)
    slab(g, [(-0.42, -0.04), (-0.1, -0.03), (-0.1, 0.04), (-0.42, 0.06)], 0.025, m=gun)
    bx(g, 0.04, 0.12, 0.022, x=-0.06, y=0.06, m=gun, rot=(0, 0, -10), bev=0)
    for sx in (-1, 1):
        bx(r, 0.06, 0.03, 0.05, x=sx * 0.35, y=-W / 2 - 0.01, z=0.05, m=STEEL(), bev=0.006)
    bx(r, 0.2, 0.04, 0.03, y=-W / 2 - 0.02, z=0.06, m=BLACK(), bev=0.01)
    cx(r, 0.025, 0.2, x=0.38, y=0.08, z=0.15, m=OLIVE())
    for k in range(3):
        bx(r, 0.03, 0.07, 0.015, x=0.32 + k * 0.035, y=-0.08, z=0.125, m=BRASS(), bev=0)


def supply(p, w, d, h, x=0, y=0, z=0, rz=0, seed=1, col=None):
    e = E(p, x, y, z, rz=rz)
    col = col or OLIVE()
    bx(e, w, d, h, m=col, bev=0.012)
    for sx in (-1, 1):
        bx(e, 0.04, d + 0.02, h + 0.02, x=sx * (w / 2 - 0.06), z=-0.01, m=pm((0.08, 0.09, 0.04), 0.1, 0.7), bev=0.004)
    bx(e, w + 0.02, d + 0.02, 0.03, z=h * 0.7, m=pm((0.08, 0.09, 0.04), 0.1, 0.7), bev=0.004)
    for sx in (-1, 1):
        bx(e, 0.03, 0.1, 0.04, x=sx * (w / 2 + 0.01), z=h * 0.5, m=BLACK(), bev=0.004)
    mk(e, -w / 2 + 0.1, h * 0.55, w * 0.55, 2, pm((0.75, 0.7, 0.55)), seed, -d / 2 - 0.004, 0.025)
    bx(e, w * 0.18, 0.006, h * 0.25, x=w * 0.3, y=-d / 2 - 0.002, z=h * 0.2, m=pm((0.6, 0.5, 0.05), 0.1, 0.5), bev=0)
    return e


@prop('supply_crates', 'Military supply crates', 'military', 'supply crates boxes military olive stencil stack', 'military survival scifi', turn=-20, elev=14,
      cat='mil:Supply boxes;loot:Supply crates')
def b_supply_crates(r):
    supply(r, 1.0, 0.6, 0.55, x=-0.1, seed=41)
    supply(r, 0.8, 0.5, 0.42, x=-0.15, y=0.04, z=0.55, rz=6, seed=42)
    supply(r, 0.5, 0.4, 0.35, x=0.6, y=-0.2, rz=-15, seed=43)


@prop('tent_military', 'Military tent', 'military', 'tent military camp canvas ridge shelter bivouac', 'military survival', views=5, tiles=2, size=2.0, elev=16,
      cat='mil:Tents')
def b_tent_military(r):
    canvas_m, dark, rope = CLOTH((0.16, 0.18, 0.09)), pm((0.03, 0.03, 0.02), 0, 0.9), pm((0.5, 0.45, 0.32), 0, 0.9)
    L_, W, H = 2.6, 2.2, 1.75
    for sx in (-1, 1):
        e = E(r, sx * W / 4, 0, (H + 0.3) / 2, ry=sx * math.degrees(math.atan2(H - 0.3, W / 2)))
        bc(e, math.hypot(W / 2, H - 0.3) + 0.06, L_, 0.03, m=canvas_m, bev=0.01)
        bx(r, 0.02, L_, 0.3, x=sx * W / 2, z=0.0, m=canvas_m, bev=0)
    back = [(-W / 2, 0), (W / 2, 0), (W / 2, 0.3), (0, H), (-W / 2, 0.3)]
    plate(r, back, 0.03, y=L_ / 2 + 0.03, m=canvas_m)
    plate(r, [(-W / 2, 0), (-0.3, 0), (-0.05, H * 0.93), (-W / 2, 0.3)], 0.03, y=-L_ / 2 + 0.03, m=canvas_m)
    plate(r, [(0.3, 0), (W / 2, 0), (W / 2, 0.3), (0.05, H * 0.93)], 0.03, y=-L_ / 2 + 0.03, m=canvas_m)
    plate(r, [(-0.3, 0), (0.3, 0), (0.0, H * 0.9)], 0.01, y=-L_ / 2 + 0.2, m=dark)
    bl(r, 0.12, -0.5, -L_ / 2 - 0.02, 1.0, m=canvas_m, s=(1.6, 0.6, 0.6))
    for sy in (-1, 1):
        cy(r, 0.03, H + 0.2, y=sy * (L_ / 2 + 0.05), m=WOOD_D())
        rd(r, (0, sy * (L_ / 2 + 0.05), H + 0.15), (0, sy * (L_ / 2 + 0.35), 0.0), 0.01, rope)
        cy(r, 0.02, 0.1, y=sy * (L_ / 2 + 0.35), m=WOOD_D())
    for sx in (-1, 1):
        for y in (-0.8, 0.0, 0.8):
            rd(r, (sx * W / 2 * 0.72, y, 0.6), (sx * (W / 2 + 0.25), y, 0.0), 0.008, rope)


@prop('field_kit', 'Field kit', 'military', 'backpack helmet canteen bedroll gear field equipment kit soldier', 'military survival', size=0.5, turn=12, elev=18, solid=False,
      cat='mil:Field equipment')
def b_field_kit(r):
    ol, strap = OLIVE(), pm((0.08, 0.09, 0.05), 0, 0.8)
    b = E(r, -0.12, 0.05, 0, rx=-8)
    bx(b, 0.36, 0.2, 0.5, m=CLOTH((0.15, 0.17, 0.08)), bev=0.06)
    bx(b, 0.3, 0.08, 0.22, y=-0.12, z=0.06, m=CLOTH((0.13, 0.15, 0.07)), bev=0.03)
    bx(b, 0.34, 0.22, 0.12, z=0.46, m=CLOTH((0.13, 0.15, 0.07)), bev=0.04)
    for sx in (-1, 1):
        bx(b, 0.04, 0.01, 0.4, x=sx * 0.1, y=-0.11, z=0.12, m=strap, bev=0)
    cx(b, 0.08, 0.45, y=0.0, z=0.62, m=CLOTH((0.25, 0.22, 0.14)))
    h = E(r, 0.2, -0.12, 0)
    M.dome(h, 0.14, (0, 0, 0.0), (1.05, 1.2, 0.95), ol, 'dome')
    cy(r, 0.06, 0.18, x=0.3, y=0.12, m=pm((0.1, 0.12, 0.06), 0.3, 0.5), seg=16)
    cy(r, 0.025, 0.03, x=0.3, y=0.12, z=0.18, m=BLACK())
    bx(r, 0.14, 0.08, 0.1, x=0.05, y=-0.25, m=CLOTH((0.13, 0.15, 0.07)), rot=(0, 0, 20), bev=0.02)


@prop('radar_dish', 'Radar dish', 'military', 'radar dish antenna satellite tracking mount base', 'military scifi survival', turn=-20, elev=12,
      cat='mil:Radar equipment')
def b_radar_dish(r):
    body, dish, dark = pm((0.25, 0.28, 0.2), 0.3, 0.5), pm((0.55, 0.56, 0.52), 0.4, 0.45), STEEL_D()
    bx(r, 0.9, 0.9, 0.5, m=body, bev=0.02)
    bx(r, 0.4, 0.01, 0.25, x=-0.15, y=-0.455, z=0.12, m=dark, bev=0)
    for k in range(4):
        a = R(k * 90 + 45)
        rd(r, (math.cos(a) * 0.4, math.sin(a) * 0.4, 0.2), (math.cos(a) * 0.62, math.sin(a) * 0.62, 0.0), 0.025, dark)
        cy(r, 0.06, 0.02, x=math.cos(a) * 0.62, y=math.sin(a) * 0.62, m=dark)
    cy(r, 0.12, 0.35, z=0.5, m=dark)
    cy(r, 0.18, 0.1, z=0.85, m=body)
    for sx in (-1, 1):
        bx(r, 0.06, 0.12, 0.3, x=sx * 0.12, z=0.9, m=body)
    d = E(r, 0, 0.0, 1.25, rx=-120)
    M.dome(d, 0.62, (0, 0, -0.15), (1, 1, 0.32), dish, 'dome')
    tor(d, 0.62, 0.02, 0, 0, -0.15, m=dish, seg=36)
    for k in range(3):
        a = R(k * 120 + 90)
        rd(d, (math.cos(a) * 0.58, math.sin(a) * 0.58, -0.14), (0, 0, -0.62), 0.012, dark)
    cy(d, 0.05, 0.1, z=-0.7, m=dark)
    cy(d, 0.12, 0.08, z=0.04, m=dark)


@prop('comms_station', 'Field radio station', 'military', 'radio station communications field table antenna handset signals', 'military survival scifi', turn=-18, elev=14,
      light=L('#ffcf6a', 1), cat='mil:Communications equipment')
def b_comms_station(r):
    ol, dark, wood = OLIVE(), pm((0.05, 0.05, 0.05), 0, 0.5), WOOD_L()
    for sx in (-1, 1):
        for sy in (-1, 1):
            rd(r, (sx * 0.55, sy * 0.25, 0), (sx * 0.52, sy * 0.22, 0.72), 0.018, STEEL_D())
    bx(r, 1.2, 0.6, 0.035, z=0.72, m=wood, bev=0.006)
    for k, (w, h) in enumerate(((0.45, 0.22), (0.42, 0.2))):
        z = 0.755 + k * 0.22
        bx(r, w, 0.3, h, x=-0.25, y=0.05, z=z, m=ol, bev=0.01)
        bx(r, w - 0.06, 0.01, h - 0.06, x=-0.25, y=-0.1, z=z + 0.03, m=dark, bev=0)
        for j in range(3):
            cx(r, 0.022, 0.03, x=-0.4 + j * 0.08, y=-0.11, z=z + h * 0.45, m=pm((0.3, 0.3, 0.3), 0.6, 0.4), axis='Y')
        bx(r, 0.08, 0.01, 0.04, x=-0.12, y=-0.112, z=z + h * 0.6, m=gm((1.0, 0.75, 0.3), 3), bev=0)
    rd(r, (-0.4, 0.15, 1.19), (-0.48, 0.2, 1.9), 0.008, dark)
    bx(r, 0.06, 0.12, 0.04, x=0.2, y=-0.1, z=0.755, m=dark, rot=(0, 0, 20), bev=0.01)
    rd(r, (0.2, -0.05, 0.78), (-0.05, 0.0, 0.8), 0.006, dark)
    bx(r, 0.25, 0.18, 0.12, x=0.38, y=0.05, z=0.755, m=ol, bev=0.01)
    cx(r, 0.04, 0.04, x=0.48, y=-0.04, z=0.85, m=dark, axis='Y')
    bx(r, 0.21, 0.29, 0.004, x=0.1, y=-0.15, z=0.755, m=PAPER(), rot=(0, 0, -10), bev=0)
    bx(r, 0.4, 0.3, 0.35, x=0.3, y=0.05, m=ol, bev=0.01)
    lamp_light(r, -0.12, -0.3, 1.0, 0.15, (1.0, 0.75, 0.3))


@prop('tactical_table', 'Tactical map table', 'military', 'map table tactical briefing planning military markers lamp', 'military survival scifi', turn=-14, elev=30,
      cat='mil:Tactical desks')
def b_tactical_table(r):
    wood, ol = WOOD_D(), OLIVE()
    W, D, H = 1.6, 1.0, 0.85
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.06, 0.06, H, x=sx * (W / 2 - 0.05), y=sy * (D / 2 - 0.05), m=wood, bev=0.005)
    bx(r, W, D, 0.04, z=H, m=wood, bev=0.01)
    mp = E(r, 0, 0, H + 0.04)
    bx(mp, W - 0.15, D - 0.12, 0.004, m=pm((0.6, 0.58, 0.46), 0, 0.8), bev=0)
    rnd = random.Random(55)
    for k in range(7):
        bx(mp, rnd.uniform(0.15, 0.4), rnd.uniform(0.1, 0.3), 0.002, x=rnd.uniform(-0.5, 0.5), y=rnd.uniform(-0.3, 0.3), z=0.004, m=pm((0.3, 0.45, 0.2), 0, 0.8), rot=(0, 0, rnd.uniform(0, 90)), bev=0)
    rd(mp, (-0.7, 0.1, 0.006), (0.7, -0.15, 0.006), 0.012, pm((0.2, 0.35, 0.6), 0, 0.6))
    for k in range(5):
        x, y = rnd.uniform(-0.55, 0.55), rnd.uniform(-0.3, 0.3)
        cy(mp, 0.008, 0.05, x=x, y=y, m=STEEL())
        bl(mp, 0.018, x, y, 0.055, m=pm(((0.7, 0.05, 0.03), (0.1, 0.2, 0.6))[k % 2], 0, 0.4))
    for k in range(3):
        bx(mp, 0.06, 0.04, 0.04, x=-0.3 + k * 0.12, y=0.2, m=pm((0.6, 0.06, 0.03)), rot=(0, 0, k * 15), bev=0.006)
    slab(mp, [(0.0, -0.05), (0.18, 0.0), (0.0, 0.05)], 0.006, x=0.15, y=-0.15, m=pm((0.7, 0.05, 0.03)))
    cy(r, 0.08, 0.02, x=0.6, y=0.32, z=H + 0.04, m=BLACK())
    rd(r, (0.6, 0.32, H + 0.06), (0.55, 0.25, H + 0.4), 0.012, BLACK())
    bl(r, 0.07, 0.5, 0.2, H + 0.38, m=pm((0.15, 0.2, 0.1), 0.4, 0.4), s=(1, 1, 0.8))
    cy(r, 0.04, 0.12, x=-0.6, y=0.3, z=H + 0.04, m=pm((0.6, 0.6, 0.58), 0.2, 0.5))


@prop('command_console', 'Command console', 'military', 'console command control screens military operator desk monitor', 'military scifi', turn=-16, elev=12,
      light=L('#7ad6a8', 2), cat='mil:Command consoles;sci:Data consoles')
def b_command_console(r):
    body, dark = pm((0.22, 0.24, 0.22), 0.3, 0.5), pm((0.04, 0.04, 0.045), 0.2, 0.5)
    W = 1.5
    bx(r, W, 0.7, 0.75, m=body, bev=0.012)
    k_ = E(r, 0, -0.2, 0.75, rx=12)
    bx(k_, W - 0.05, 0.35, 0.04, m=dark, bev=0.006)
    rnd = random.Random(66)
    for k in range(18):
        bx(k_, 0.04, 0.03, 0.012, x=-0.6 + (k % 9) * 0.15, y=-0.08 + (k // 9) * 0.1, z=0.04, m=gm(rnd.choice(((1, 0.3, 0.1), (0.3, 1, 0.4), (1, 0.8, 0.2), (0.3, 0.6, 1))), 3) if k % 3 == 0 else pm((0.4, 0.4, 0.4)), bev=0)
    bx(r, W, 0.3, 0.75, y=0.2, z=0.75, m=body, bev=0.012)
    for k, x in enumerate((-0.48, 0.0, 0.48)):
        s = E(r, x, 0.04, 1.1, rx=-8)
        bc(s, 0.44, 0.04, 0.32, m=dark, bev=0.01)
        bc(s, 0.38, 0.01, 0.26, y=-0.022, m=SCREEN(((0.15, 0.65, 0.35), (0.2, 0.55, 0.75), (0.15, 0.65, 0.35))[k], 2.2), bev=0)
        for j in range(3):
            bc(s, 0.25 - j * 0.05, 0.004, 0.015, x=-0.04, y=-0.03, z=0.08 - j * 0.05, m=gm((0.6, 1.0, 0.7), 3), bev=0)
    bx(r, W - 0.2, 0.01, 0.5, y=-0.355, z=0.1, m=dark, bev=0)
    for k in range(4):
        bx(r, 0.25, 0.012, 0.02, x=-0.5 + k * 0.33, y=-0.362, z=0.5, m=pm((0.5, 0.5, 0.48), 0.6, 0.4), bev=0)


@prop('boom_barrier', 'Checkpoint boom barrier', 'military', 'boom barrier checkpoint gate arm striped booth', 'military urban', turn=-18, elev=12,
      cat='mil:Checkpoint barriers;urb:Parking barriers;urb:Gates')
def b_boom_barrier(r):
    box_m, red, white = pm((0.65, 0.5, 0.05), 0.2, 0.5), pm((0.62, 0.05, 0.03), 0, 0.5), pm((0.78, 0.78, 0.75), 0, 0.5)
    bx(r, 0.4, 0.4, 0.08, x=-0.75, m=CONCRETE())
    bx(r, 0.3, 0.3, 1.0, x=-0.75, z=0.08, m=box_m, bev=0.015)
    bx(r, 0.32, 0.32, 0.04, x=-0.75, z=1.08, m=STEEL_D(), bev=0.006)
    bx(r, 0.2, 0.14, 0.18, x=-0.95, y=0, z=0.85, m=STEEL_D(), bev=0.01)
    for k in range(6):
        bx(r, 0.25, 0.08, 0.08, x=-0.53 + k * 0.25, z=0.88, m=red if k % 2 else white, bev=0.01)
    bx(r, 0.06, 0.06, 0.82, x=0.9, m=STEEL_D())
    bx(r, 0.15, 0.1, 0.06, x=0.9, z=0.82, m=STEEL_D())
    cx(r, 0.04, 0.02, x=-0.75, y=-0.16, z=0.7, m=gm((1, 0.2, 0.1), 4), axis='Y')
    plate(r, [(0, 0), (0.16, 0), (0.16, 0.16), (0, 0.16)], 0.004, x=-0.83, y=-0.152, z=0.35, m=pm((0.75, 0.75, 0.72)))
    cx(r, 0.06, 0.006, x=-0.75, y=-0.157, z=0.43, m=pm((0.6, 0.05, 0.03)), axis='Y')


@prop('camo_net', 'Camouflage net', 'military', 'camouflage net camo cover canopy poles hide', 'military survival', tiles=2, size=2.0, turn=-14, elev=18,
      cat='mil:Camouflage netting')
def b_camo_net(r):
    pole = WOOD_D()
    cols = [pm(c, 0, 0.95) for c in ((0.1, 0.13, 0.05), (0.16, 0.18, 0.07), (0.2, 0.15, 0.07), (0.06, 0.08, 0.04))]
    W, D, H = 2.8, 2.0, 1.85
    for sx in (-1, 1):
        for sy in (-1, 1):
            cy(r, 0.035, H, x=sx * W / 2 * 0.8, y=sy * D / 2 * 0.8, m=pole)
    cy(r, 0.035, H + 0.25, m=pole)
    rnd = random.Random(77)
    for i in range(14):
        for j in range(10):
            u, v = -W / 2 + (i + 0.5) * W / 14, -D / 2 + (j + 0.5) * D / 10
            sag = 0.25 * (abs(u) / (W / 2)) ** 2 + 0.2 * (abs(v) / (D / 2)) ** 2
            peak = 0.25 * max(0, 1 - math.hypot(u, v) / 0.9)
            bc(r, W / 14 + 0.08, D / 10 + 0.08, 0.03, x=u + rnd.uniform(-0.04, 0.04), y=v + rnd.uniform(-0.04, 0.04), z=H + peak - sag + rnd.uniform(-0.03, 0.03),
               m=rnd.choice(cols), rot=(rnd.uniform(-12, 12), rnd.uniform(-12, 12), rnd.uniform(-20, 20)), bev=0)
    for k in range(18):
        x = -W / 2 + rnd.uniform(0, W)
        ln = rnd.uniform(0.3, 0.9)
        bc(r, rnd.uniform(0.12, 0.3), 0.02, ln, x=x, y=-D / 2 - 0.02, z=H - 0.45 - ln / 2 + 0.3, m=rnd.choice(cols), rot=(0, rnd.uniform(-8, 8), 0), bev=0)
    for k in range(8):
        y = -D / 2 + rnd.uniform(0, D)
        ln = rnd.uniform(0.3, 0.8)
        for sx in (-1, 1):
            bc(r, 0.02, rnd.uniform(0.12, 0.3), ln, x=sx * (W / 2 + 0.02), y=y, z=H - 0.5 - ln / 2 + 0.3, m=rnd.choice(cols), bev=0)


@prop('security_camera', 'Security camera', 'military', 'security camera cctv surveillance wall bracket', 'military urban scifi horror', size=0.5, mount='wall',
      cat='mil:Security equipment')
def b_security_camera(r):
    body, dark = pm((0.75, 0.75, 0.72), 0.2, 0.4), pm((0.06, 0.06, 0.07), 0.3, 0.4)
    bc(r, 0.12, 0.03, 0.16, y=-0.015, z=0.05, m=body, bev=0.006)
    rd(r, (0, -0.03, 0.08), (0, -0.2, 0.14), 0.02, body)
    c = E(r, 0, -0.26, 0.1, rx=-18, rz=-25)
    bc(c, 0.11, 0.3, 0.11, m=body, bev=0.015)
    bc(c, 0.14, 0.32, 0.015, z=0.065, m=body, bev=0.004)
    cx(c, 0.04, 0.02, y=-0.155, m=dark, axis='Y')
    cx(c, 0.025, 0.01, y=-0.165, m=glass((0.1, 0.2, 0.3), 0.8), axis='Y')
    cx(c, 0.008, 0.01, x=0.04, y=-0.155, z=-0.03, m=gm((1.0, 0.1, 0.05), 6), axis='Y')
    rd(r, (0.04, -0.02, -0.03), (0.04, -0.02, -0.25), 0.008, dark)


@prop('spotting_scope', 'Tripod binoculars', 'military', 'binoculars tripod spotting scope observation lookout', 'military survival', turn=-34, elev=10, solid=False,
      cat='mil:Observation equipment')
def b_spotting_scope(r):
    leg, body = STEEL_D(), OLIVE()
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (0, 0, 1.2), (math.cos(a) * 0.4, math.sin(a) * 0.4, 0), 0.016, leg)
    cy(r, 0.03, 0.15, z=1.15, m=leg)
    b = E(r, 0, 0, 1.38, rx=4)
    for sx in (-1, 1):
        cx(b, 0.055, 0.42, x=sx * 0.07, m=body, axis='Y')
        cx(b, 0.065, 0.06, x=sx * 0.07, y=-0.22, m=BLACK(), axis='Y')
        cx(b, 0.035, 0.05, x=sx * 0.07, y=0.23, m=BLACK(), axis='Y')
    bc(b, 0.12, 0.2, 0.06, z=-0.03, m=body, bev=0.01)
    rd(r, (0, 0.05, 1.3), (0.05, 0.35, 1.1), 0.01, BLACK())


@prop('target_dummy', 'Shooting target', 'military', 'target shooting range practice silhouette training stand', 'military urban survival', turn=-12, elev=8,
      cat='mil:Training equipment')
def b_target_dummy(r):
    wood, paper, dark = WOOD_L(), pm((0.75, 0.72, 0.6), 0, 0.8), pm((0.08, 0.08, 0.08), 0, 0.7)
    for sx in (-1, 1):
        bx(r, 0.06, 0.06, 1.7, x=sx * 0.35, m=wood, bev=0.004)
        rd(r, (sx * 0.35, -0.35, 0.0), (sx * 0.35, 0.0, 0.6), 0.025, wood, seg=6)
        rd(r, (sx * 0.35, 0.35, 0.0), (sx * 0.35, 0.0, 0.6), 0.025, wood, seg=6)
    bx(r, 0.76, 0.06, 0.06, z=0.45, m=wood)
    bx(r, 0.76, 0.06, 0.06, z=1.64, m=wood)
    bc(r, 0.64, 0.01, 1.15, y=-0.035, z=1.07, m=pm((0.5, 0.4, 0.25), 0, 0.85), bev=0)
    sil = [(-0.26, 0.0), (0.26, 0.0), (0.26, 0.55), (0.14, 0.7), (0.07, 0.72), (0.09, 0.86), (0.07, 0.98), (0.0, 1.02), (-0.07, 0.98), (-0.09, 0.86), (-0.07, 0.72), (-0.14, 0.7), (-0.26, 0.55)]
    plate(r, [(x, z) for x, z in sil], 0.006, y=-0.04, z=0.5, m=dark)
    for k, rr in enumerate((0.2, 0.14, 0.08, 0.03)):
        cx(r, rr, 0.004, y=-0.048 - k * 0.002, z=0.88, m=paper if k % 2 == 0 else dark, axis='Y', seg=28)
    cx(r, 0.06, 0.004, y=-0.054, z=1.42, m=paper, axis='Y', seg=20)
    rnd = random.Random(88)
    for k in range(9):
        cx(r, 0.012, 0.004, x=rnd.gauss(0, 0.07), y=-0.058, z=0.88 + rnd.gauss(0, 0.1), m=pm((0.02, 0.02, 0.02)), axis='Y', seg=8)


@prop('ration_boxes', 'Ration boxes', 'military', 'rations boxes food supplies cardboard stack meals', 'military survival urban', size=0.5, turn=-20, elev=18, solid=False,
      cat='mil:Ration boxes')
def b_ration_boxes(r):
    card, tape = pm((0.42, 0.33, 0.18), 0, 0.85), pm((0.5, 0.45, 0.3), 0, 0.5)
    for k, (x, y, z, rz) in enumerate(((-0.12, 0.05, 0, 0), (0.18, 0.0, 0, 10), (-0.08, 0.05, 0.22, -8))):
        e = E(r, x, y, z, rz=rz)
        bx(e, 0.32, 0.24, 0.22, m=card, bev=0.004)
        bx(e, 0.33, 0.06, 0.004, z=0.22, m=tape, bev=0)
        mk(e, -0.13, 0.17, 0.2, 2, pm((0.1, 0.1, 0.08)), 90 + k, -0.122, 0.015)
        bx(e, 0.08, 0.004, 0.06, x=0.09, y=-0.122, z=0.05, m=OLIVE(), bev=0)
    for k in range(3):
        bx(r, 0.12, 0.08, 0.03, x=0.38, y=-0.15 + k * 0.03, z=k * 0.03, m=pm((0.25, 0.2, 0.12), 0.2, 0.6), rot=(0, 0, k * 25), bev=0.01)


@prop('map_board', 'Map board', 'military', 'map board easel briefing pins plan strategy', 'military survival urban', turn=-10, elev=8,
      cat='mil:Map boards')
def b_map_board(r):
    wood = WOOD_D()
    for sx in (-1, 1):
        rd(r, (sx * 0.45, -0.1, 0), (sx * 0.4, 0.05, 1.8), 0.025, wood, seg=6)
    rd(r, (0, 0.5, 0), (0, 0.05, 1.6), 0.025, wood, seg=6)
    b = E(r, 0, 0.0, 0.6, rx=-6)
    bx(b, 1.0, 0.03, 0.85, m=pm((0.5, 0.36, 0.2), 0, 0.85), bev=0.006)
    bx(b, 0.92, 0.004, 0.77, y=-0.017, z=0.04, m=pm((0.62, 0.6, 0.5), 0, 0.8), bev=0)
    rnd = random.Random(99)
    for k in range(6):
        bx(b, rnd.uniform(0.15, 0.35), 0.003, rnd.uniform(0.1, 0.25), x=rnd.uniform(-0.3, 0.3), y=-0.02, z=rnd.uniform(0.1, 0.6), m=pm((0.3, 0.45, 0.2), 0, 0.8), bev=0)
    rd(b, (-0.45, -0.022, 0.5), (0.45, -0.022, 0.3), 0.01, pm((0.2, 0.35, 0.6), 0, 0.6))
    for k in range(6):
        cx(b, 0.018, 0.02, x=rnd.uniform(-0.38, 0.38), y=-0.03, z=rnd.uniform(0.12, 0.72), m=pm(((0.7, 0.05, 0.03), (0.1, 0.2, 0.6))[k % 2]), axis='Y')
    plate(b, [(0, 0), (0.2, 0.06), (0.18, 0.1), (0.3, 0.06), (0.17, -0.03), (0.17, 0.02)], 0.004, x=-0.15, y=-0.023, z=0.35, m=pm((0.7, 0.05, 0.03)))
    bx(r, 1.0, 0.08, 0.03, y=-0.06, z=0.57, m=wood)


@prop('generator_portable', 'Portable generator', 'military', 'generator portable fuel engine power frame', 'military survival urban', size=0.5, turn=-26, elev=16,
      cat='mil:Portable generators')
def b_generator_portable(r):
    frame, tank, eng = pm((0.06, 0.06, 0.06), 0.3, 0.5), pm((0.65, 0.48, 0.03), 0.2, 0.45), pm((0.25, 0.25, 0.25), 0.5, 0.45)
    W, D, H = 0.66, 0.46, 0.5
    for sx in (-1, 1):
        for sy in (-1, 1):
            rd(r, (sx * W / 2, sy * D / 2, 0.02), (sx * W / 2, sy * D / 2, H), 0.016, frame)
        rd(r, (sx * W / 2, -D / 2, H), (sx * W / 2, D / 2, H), 0.016, frame)
        rd(r, (sx * W / 2, -D / 2, 0.02), (sx * W / 2, D / 2, 0.02), 0.016, frame)
    rd(r, (-W / 2, 0, H + 0.02), (W / 2, 0, H + 0.02), 0.016, frame)
    bx(r, 0.5, 0.36, 0.14, z=H - 0.15, m=tank, bev=0.04)
    cy(r, 0.03, 0.03, x=0.15, z=H - 0.02, m=BLACK())
    bx(r, 0.3, 0.3, 0.28, x=-0.1, z=0.05, m=eng, bev=0.02)
    cx(r, 0.1, 0.12, x=0.17, y=0.0, z=0.18, m=tank, seg=20)
    bx(r, 0.16, 0.02, 0.14, x=0.18, y=-D / 2 + 0.05, z=0.1, m=pm((0.15, 0.15, 0.15)), bev=0.006)
    for k in range(2):
        cx(r, 0.018, 0.02, x=0.14 + k * 0.08, y=-D / 2 + 0.035, z=0.16, m=pm((0.6, 0.6, 0.6)), axis='Y')
    cx(r, 0.04, 0.12, x=-0.3, y=0.1, z=0.25, m=STEEL(), axis='X')


@prop('antenna_mast', 'Antenna mast', 'military', 'antenna mast radio aerial guyed tripod signal array', 'military survival scifi', turn=-14, elev=10, solid=False,
      cat='mil:Antenna arrays')
def b_antenna_mast(r):
    mast, wire = STEEL_D(), pm((0.15, 0.15, 0.15), 0.5, 0.5)
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (0, 0, 0.5), (math.cos(a) * 0.35, math.sin(a) * 0.35, 0), 0.018, mast)
        rd(r, (0, 0, 1.5), (math.cos(a + 0.5) * 0.7, math.sin(a + 0.5) * 0.7, 0), 0.006, wire, seg=4)
        cy(r, 0.015, 0.06, x=math.cos(a + 0.5) * 0.7, y=math.sin(a + 0.5) * 0.7, m=mast)
    cy(r, 0.035, 1.1, m=OLIVE())
    cy(r, 0.025, 0.85, z=1.1, m=OLIVE())
    for z, ln in ((1.85, 0.7), (1.65, 0.6)):
        rd(r, (-ln / 2, 0, z), (ln / 2, 0, z), 0.012, mast)
        for k in range(5):
            x = -ln / 2 + 0.05 + k * (ln - 0.1) / 4
            rd(r, (x, -0.15 + k * 0.01, z), (x, 0.15 - k * 0.01, z), 0.007, mast)
    rd(r, (0, 0, 1.94), (0, 0, 1.96), 0.03, mast)
    bx(r, 0.25, 0.15, 0.2, x=0.25, y=-0.15, m=OLIVE(), bev=0.01)
    rd(r, (0.15, -0.15, 0.15), (0.0, -0.03, 0.4), 0.008, BLACK())


@prop('field_toilet', 'Portable toilet', 'military', 'portable toilet latrine portaloo field camp site cabin', 'military urban survival', turn=-24, elev=12,
      cat='mil:Field toilets')
def b_field_toilet(r):
    body, roof, dark = pm((0.12, 0.25, 0.15), 0.0, 0.5), pm((0.65, 0.66, 0.62), 0, 0.5), pm((0.05, 0.08, 0.05), 0, 0.6)
    W, D, H = 1.05, 1.05, 1.85
    bx(r, W + 0.04, D + 0.04, 0.08, m=dark, bev=0.01)
    bx(r, W, D, H - 0.1, z=0.08, m=body, bev=0.02)
    for sx in (-1, 1):
        for k in range(4):
            bx(r, 0.005, D - 0.1, 0.05, x=sx * W / 2, z=0.3 + k * 0.4, m=dark, bev=0)
    bx(r, W + 0.06, D + 0.06, 0.06, z=H - 0.04, m=roof, bev=0.02)
    bl(r, 0.6, 0, 0, H + 0.02, m=roof, s=(0.95, 0.95, 0.12))
    bx(r, 0.8, 0.02, 1.6, y=-D / 2 - 0.005, z=0.12, m=body, bev=0.01)
    for k in range(5):
        bx(r, 0.5, 0.025, 0.02, y=-D / 2 - 0.02, z=1.45 + k * 0.045, m=dark, bev=0)
    bx(r, 0.12, 0.02, 0.05, x=0.25, y=-D / 2 - 0.025, z=1.0, m=pm((0.5, 0.05, 0.03)), bev=0.004)
    bx(r, 0.04, 0.04, 0.2, x=0.3, y=-D / 2 - 0.035, z=0.85, m=STEEL_D(), bev=0.006)
    bx(r, 0.25, 0.006, 0.12, y=-D / 2 - 0.02, z=1.25, m=pm((0.75, 0.75, 0.72)), bev=0)
    cx(r, 0.04, 0.006, y=-D / 2 - 0.025, z=1.31, m=pm((0.1, 0.3, 0.6)), axis='Y')


# --------------------------------------------------------------------- sci-fi

def SF_WHITE():
    return pm((0.58, 0.6, 0.63), 0.2, 0.35)


def SF_GREY():
    return pm((0.13, 0.14, 0.16), 0.6, 0.4)


def SF_DARK():
    return pm((0.035, 0.04, 0.05), 0.5, 0.5)


CYAN = (0.3, 0.85, 1.0)
AMBER = (1.0, 0.6, 0.15)
VIOLET = (0.7, 0.3, 1.0)


def holo(rgb, s=1.0):
    """See-through glowing hologram stuff."""
    return glass(rgb, 0.5, rgb, s)


def strip(p, w, h, x=0, y=0, z=0, rgb=CYAN, s=2.5, rot=(0, 0, 0)):
    """A glowing strip on a face that looks along -Y, centred."""
    return bc(p, w, 0.01, h, x=x, y=y, z=z, m=gm(rgb, s), rot=rot, bev=0)


def sf_screen(p, w, h, x, y, z, rgb=CYAN, seed=1, rx=0):
    """A screen facing -Y: dark frame, glowing panel and a few lines of made-up readout."""
    e = E(p, x, y, z, rx=rx)
    bc(e, w + 0.04, 0.03, h + 0.04, m=SF_DARK(), bev=0.006)
    bc(e, w, 0.01, h, y=-0.016, m=SCREEN(tuple(c * 0.35 for c in rgb), 1.5), bev=0)
    rnd = random.Random(seed)
    for k in range(int(h / 0.05)):
        ln = rnd.uniform(0.3, 0.85) * w
        bc(e, ln, 0.004, 0.012, x=-w / 2 + 0.03 + ln / 2, y=-0.023, z=h / 2 - 0.04 - k * 0.05, m=gm(rgb, 3), bev=0)
    return e


@prop('scifi_terminal', 'Computer terminal', 'scifi', 'terminal computer console screen keyboard station sci-fi', 'scifi military', turn=-18, elev=12,
      light=L('#6ad8ff', 2), cat='sci:Computer terminals')
def b_scifi_terminal(r):
    white, grey = SF_WHITE(), SF_GREY()
    bx(r, 0.5, 0.45, 0.06, m=grey, bev=0.01)
    bx(r, 0.3, 0.3, 0.75, y=0.03, z=0.06, m=white, bev=0.02)
    strip(r, 0.02, 0.5, x=0, y=-0.125, z=0.4)
    k = E(r, 0, -0.12, 0.85, rx=20)
    bx(k, 0.6, 0.3, 0.05, m=grey, bev=0.01)
    for j in range(12):
        bx(k, 0.08, 0.06, 0.012, x=-0.24 + (j % 6) * 0.095, y=-0.06 + (j // 6) * 0.09, z=0.05, m=gm(CYAN, 2) if j in (3, 8) else pm((0.3, 0.32, 0.35)), bev=0)
    bx(r, 0.6, 0.12, 0.08, y=0.08, z=0.81, m=white, bev=0.01)
    sf_screen(r, 0.56, 0.38, 0, 0.12, 1.15, seed=3, rx=-12)
    lamp_light(r, 0, -0.35, 1.1, 0.25, (0.4, 0.8, 1.0))


@prop('ai_terminal', 'AI terminal', 'scifi', 'ai terminal artificial intelligence eye core console computer', 'scifi horror', turn=-10, elev=8,
      light=L('#ff3a2a', 2), cat='sci:AI terminals')
def b_ai_terminal(r):
    white, dark = SF_WHITE(), SF_DARK()
    bx(r, 0.8, 0.5, 0.1, m=SF_GREY(), bev=0.01)
    bx(r, 0.7, 0.4, 1.7, z=0.1, m=white, bev=0.03)
    bx(r, 0.56, 0.02, 1.4, y=-0.2, z=0.25, m=dark, bev=0.006)
    cx(r, 0.2, 0.04, y=-0.21, z=1.4, m=SF_GREY(), axis='Y', seg=32)
    cx(r, 0.16, 0.04, y=-0.23, z=1.4, m=dark, axis='Y', seg=32)
    bl(r, 0.11, 0, -0.2, 1.4, m=gm((1.0, 0.12, 0.06), 6), s=(1, 0.6, 1))
    bl(r, 0.04, 0, -0.27, 1.4, m=gm((1.0, 0.85, 0.6), 10))
    for k in range(6):
        strip(r, 0.4 - k * 0.05, 0.015, y=-0.215, z=1.05 - k * 0.07, rgb=(1.0, 0.25, 0.15), s=3)
    for k in range(3):
        bx(r, 0.12, 0.02, 0.2, x=-0.18 + k * 0.18, y=-0.22, z=0.35, m=SF_GREY(), bev=0.004)
        strip(r, 0.06, 0.012, x=-0.18 + k * 0.18, y=-0.235, z=0.5, rgb=CYAN, s=3)
    lamp_light(r, 0, -0.4, 1.4, 0.3, (1.0, 0.2, 0.1))


@prop('holo_table', 'Hologram map table', 'scifi', 'hologram table map projector tactical planet terrain holographic', 'scifi military', turn=-10, elev=16,
      light=L('#5ad0ff', 3), cat='sci:Hologram tables;sci:Holographic maps')
def b_holo_table(r):
    white, grey = SF_WHITE(), SF_GREY()
    cy(r, 0.5, 0.08, m=grey, seg=36)
    cy(r, 0.28, 0.75, z=0.08, m=white, r2=0.4, seg=36)
    cy(r, 0.72, 0.08, z=0.83, m=grey, seg=48, bev=0.02)
    tor(r, 0.68, 0.015, 0, 0, 0.92, m=gm(CYAN, 2.5), seg=48)
    cy(r, 0.55, 0.01, z=0.91, m=gm((0.1, 0.3, 0.4), 1.5), seg=48)
    h = holo((0.2, 0.7, 1.0), 0.8)
    rnd = random.Random(13)
    for i in range(-4, 5):
        for j in range(-4, 5):
            d = math.hypot(i, j)
            if d <= 4.3:
                hh = 0.04 + max(0, 0.22 * math.cos(i * 0.7) * math.sin(j * 0.6 + 1)) + rnd.uniform(0, 0.04)
                bx(r, 0.1, 0.1, hh, x=i * 0.11, y=j * 0.11, z=0.95, m=h, bev=0)
    bl(r, 0.06, 0.25, -0.2, 1.35, m=gm((1.0, 0.3, 0.2), 4))
    rd(r, (0.25, -0.2, 0.95), (0.25, -0.2, 1.3), 0.008, gm((1.0, 0.3, 0.2), 4))
    lamp_light(r, 0, -0.4, 1.2, 0.5, (0.4, 0.8, 1.0))


@prop('research_hologram', 'Research hologram', 'scifi', 'hologram dna helix molecule research projector lab science', 'scifi', turn=0, elev=8,
      light=L('#6affc0', 2), cat='sci:Research holograms')
def b_research_hologram(r):
    grey, white = SF_GREY(), SF_WHITE()
    cy(r, 0.3, 0.1, m=grey, seg=32, bev=0.01)
    cy(r, 0.22, 0.12, z=0.1, m=white, seg=32, r2=0.18)
    cy(r, 0.16, 0.015, z=0.22, m=gm((0.4, 1.0, 0.75), 5), seg=32)
    cy(r, 0.18, 1.2, z=0.23, m=glass((0.4, 1.0, 0.75), 0.12, (0.4, 1.0, 0.75), 0.6), seg=24, r2=0.12)
    g1, g2 = gm((0.3, 1.0, 0.6), 2.2), gm((0.4, 0.6, 1.0), 2.2)
    for k in range(22):
        t = k / 21
        a = t * math.tau * 2.2
        z = 0.32 + t * 1.0
        p1 = (math.cos(a) * 0.12, math.sin(a) * 0.12, z)
        p2 = (-math.cos(a) * 0.12, -math.sin(a) * 0.12, z)
        bl(r, 0.025, *p1, m=g1)
        bl(r, 0.025, *p2, m=g2)
        if k % 2 == 0:
            rd(r, p1, p2, 0.008, holo((0.5, 1.0, 0.8), 1.0))
    lamp_light(r, 0, -0.3, 0.8, 0.3, (0.4, 1.0, 0.7))


@prop('scifi_generator', 'Power generator (sci-fi)', 'scifi', 'generator power plasma energy core rings sci-fi machine', 'scifi', turn=-14, elev=12,
      light=L('#59c8ff', 3), cat='sci:Power generators')
def b_scifi_generator(r):
    grey, white, dark = SF_GREY(), SF_WHITE(), SF_DARK()
    bx(r, 1.2, 1.2, 0.12, m=grey, bev=0.02)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.22, 0.22, 1.45, x=sx * 0.45, y=sy * 0.45, z=0.12, m=white, bev=0.02)
            strip(r, 0.03, 1.1, x=sx * 0.45, y=sy * 0.45 - 0.115, z=0.75)
    bx(r, 1.2, 1.2, 0.16, z=1.57, m=grey, bev=0.02)
    cy(r, 0.3, 1.45, z=0.12, m=glass(CYAN, 0.45, CYAN, 0.9), seg=28)
    cy(r, 0.12, 1.45, z=0.12, m=gm((0.5, 0.85, 1.0), 4), seg=16)
    for k in range(4):
        tor(r, 0.34, 0.035, 0, 0, 0.35 + k * 0.35, m=dark, seg=28)
    for sx in (-1, 1):
        rd(r, (sx * 0.56, -0.2, 0.3), (sx * 0.56, -0.2, 1.5), 0.04, dark)
    lamp_light(r, 0, -0.5, 1.0, 1.0, (0.4, 0.8, 1.0))


def cell(p, x, y, z, h=0.45, r_=0.09, rgb=CYAN):
    cy(p, r_ + 0.02, 0.06, x=x, y=y, z=z, m=SF_GREY(), seg=20)
    cy(p, r_, h - 0.12, x=x, y=y, z=z + 0.06, m=glass(rgb, 0.45, rgb, 2.5), seg=20)
    cy(p, r_ * 0.45, h - 0.12, x=x, y=y, z=z + 0.06, m=gm(rgb, 6), seg=12)
    cy(p, r_ + 0.02, 0.06, x=x, y=y, z=z + h - 0.06, m=SF_GREY(), seg=20)
    cy(p, r_ * 0.5, 0.04, x=x, y=y, z=z + h, m=SF_WHITE(), seg=12)


@prop('energy_cells', 'Energy cell rack', 'scifi', 'energy cells batteries power storage rack glowing canisters', 'scifi military', turn=-16, elev=12,
      light=L('#7affb0', 2), cat='sci:Energy storage cells')
def b_energy_cells(r):
    white, grey = SF_WHITE(), SF_GREY()
    W = 1.1
    for sx in (-1, 1):
        bx(r, 0.08, 0.4, 1.5, x=sx * W / 2, m=white, bev=0.01)
    bx(r, W, 0.04, 1.5, y=0.18, m=grey, bev=0.006)
    green = (0.45, 1.0, 0.6)
    for lv, z in enumerate((0.05, 0.75)):
        bx(r, W, 0.4, 0.05, z=z, m=grey, bev=0.006)
        for k in range(4):
            cell(r, -0.36 + k * 0.24, 0, z + 0.05, 0.55, 0.08, green if (k + lv) % 4 else AMBER)
    bx(r, W, 0.4, 0.05, z=1.45, m=grey, bev=0.006)
    strip(r, W - 0.1, 0.02, y=-0.205, z=1.47, rgb=green)
    lamp_light(r, 0, -0.4, 0.8, 0.4, (0.5, 1.0, 0.6))


@prop('power_cell', 'Power cell', 'scifi', 'power cell battery canister energy core fuel glowing portable', 'scifi military', size=0.5, turn=-20, elev=12,
      light=L('#59c8ff', 1), cat='sci:Power cells')
def b_power_cell(r):
    cell(r, 0, 0, 0, 0.55, 0.12)
    for sx in (-1, 1):
        rd(r, (sx * 0.15, 0, 0.42), (sx * 0.15, 0, 0.6), 0.015, SF_GREY())
    rd(r, (-0.15, 0, 0.6), (0.15, 0, 0.6), 0.015, SF_GREY())
    bx(r, 0.06, 0.02, 0.08, y=-0.14, z=0.25, m=pm((0.75, 0.5, 0.05), 0.2, 0.5), bev=0)


@prop('teleporter_pad', 'Teleporter pad', 'scifi', 'teleporter pad transporter platform beam ring portal device', 'scifi', turn=0, elev=20,
      light=L('#8ab8ff', 3, True), cat='sci:Teleportation devices')
def b_teleporter_pad(r):
    grey, white = SF_GREY(), SF_WHITE()
    M.flat(cy(r, 0.95, 0.12, m=grey, seg=8, bev=0.01))
    M.flat(cy(r, 0.82, 0.06, z=0.12, m=white, seg=8))
    cy(r, 0.65, 0.01, z=0.18, m=gm((0.45, 0.65, 1.0), 2.5), seg=40)
    for k in range(3):
        tor(r, 0.2 + k * 0.17, 0.012, 0, 0, 0.19, m=SF_DARK(), seg=40)
    cy(r, 0.6, 1.2, z=0.19, m=glass((0.45, 0.65, 1.0), 0.15, (0.45, 0.65, 1.0), 0.7), seg=32, r2=0.5)
    for k in range(3):
        a = R(k * 120 + 90)
        x, y = math.cos(a) * 0.88, math.sin(a) * 0.88
        bx(r, 0.12, 0.12, 1.15, x=x, y=y, z=0.12, m=white, bev=0.02)
        strip(r, 0.03, 0.8, x=x, y=y - 0.065, z=0.7, rgb=(0.5, 0.7, 1.0)) if y < 0.5 else None
    tor(r, 0.88, 0.05, 0, 0, 1.32, m=white, seg=40)
    tor(r, 0.86, 0.02, 0, 0, 1.27, m=gm((0.5, 0.7, 1.0), 3), seg=40)
    lamp_light(r, 0, -0.3, 0.6, 0.8, (0.6, 0.8, 1.0))


@prop('transport_pod', 'Transport pod', 'scifi', 'pod capsule transport travel seat cabin hatch', 'scifi', turn=-24, elev=12,
      light=L('#9fd8ff', 2), cat='sci:Transport pods')
def b_transport_pod(r):
    white, grey, dark = SF_WHITE(), SF_GREY(), SF_DARK()
    bx(r, 1.0, 1.0, 0.15, m=grey, bev=0.02)
    bl(r, 0.6, 0, 0, 1.05, m=white, s=(1, 1, 1.45))
    bl(r, 0.565, 0, -0.06, 1.05, m=dark, s=(0.86, 0.96, 1.3))
    d = E(r, 0.42, -0.3, 0.2, rz=-70)
    plate(d, [(-0.38, 0), (0.38, 0), (0.42, 0.6), (0.3, 1.25), (0, 1.4), (-0.3, 1.25), (-0.42, 0.6)], 0.04, m=white)
    plate(d, [(-0.25, 0.75), (0.25, 0.75), (0.2, 1.15), (-0.2, 1.15)], 0.01, y=-0.04, m=glass((0.4, 0.6, 0.8), 0.6))
    bx(r, 0.5, 0.45, 0.4, y=0.1, z=0.15, m=grey, bev=0.04)
    bx(r, 0.5, 0.12, 0.8, y=0.32, z=0.5, m=CLOTH((0.15, 0.2, 0.3)), rot=(-10, 0, 0), bev=0.04)
    bx(r, 0.46, 0.4, 0.1, y=0.05, z=0.55, m=CLOTH((0.15, 0.2, 0.3)), bev=0.04)
    tor(r, 0.6, 0.02, 0, 0, 1.05, m=gm((0.6, 0.85, 1.0), 4), rot=(90, 0, 0), seg=40)
    lamp_light(r, 0, -0.1, 1.5, 0.3, (0.6, 0.85, 1.0))


@prop('alien_artifact', 'Alien artifact', 'scifi', 'alien artifact relic monolith glowing floating shard pedestal xeno', 'scifi horror fantasy', turn=0, elev=10,
      light=L('#b070ff', 2, True), cat='sci:Alien artifacts')
def b_alien_artifact(r):
    stone, glow_ = pm((0.08, 0.07, 0.1), 0.4, 0.35), gm(VIOLET, 5)
    M.flat(cy(r, 0.4, 0.15, m=stone, seg=5))
    M.flat(cy(r, 0.3, 0.45, z=0.15, m=stone, seg=5, r2=0.22))
    for k in range(5):
        a = R(k * 72 + 36)
        bc(r, 0.03, 0.02, 0.3, x=math.cos(a) * 0.26, y=math.sin(a) * 0.26, z=0.37, m=glow_, rot=(0, 0, k * 72 + 36 + 90), bev=0)
    s = E(r, 0, 0, 1.05, rz=20)
    M.flat(cy(s, 0.16, 0.4, z=-0.0, m=stone, seg=4, r2=0.02))
    M.flat(cy(E(s, rx=180), 0.16, 0.3, m=stone, seg=4, r2=0.02))
    for k in range(4):
        a = k * math.tau / 4
        bc(s, 0.02, 0.02, 0.5, x=math.cos(a) * 0.08, y=math.sin(a) * 0.08, z=0.0, m=glow_, rot=(0, 0, 0), bev=0)
    for k in range(3):
        tor(r, 0.26 + k * 0.06, 0.008, 0, 0, 0.95 + k * 0.1, m=glow_, rot=(15 - k * 15, k * 20, 0), seg=40)
    bl(r, 0.06, 0, 0, 1.05, m=gm((1.0, 0.85, 1.0), 10))
    lamp_light(r, 0, -0.3, 1.0, 0.4, (0.7, 0.35, 1.0))


@prop('robot_arm', 'Robot arm workstation', 'scifi', 'robot arm industrial robotic assembly workstation factory', 'scifi urban', turn=-30, elev=12,
      cat='sci:Robotic workstations')
def b_robot_arm(r):
    orange, grey, dark = pm((0.75, 0.32, 0.03), 0.3, 0.4), SF_GREY(), SF_DARK()
    bx(r, 1.4, 0.8, 0.8, x=0.25, y=0.1, m=grey, bev=0.015)
    bx(r, 1.4, 0.8, 0.04, x=0.25, y=0.1, z=0.8, m=pm((0.4, 0.42, 0.44), 0.7, 0.3), bev=0.006)
    cy(r, 0.2, 0.15, x=-0.2, y=0.1, z=0.84, m=dark, seg=24)
    cy(r, 0.15, 0.2, x=-0.2, y=0.1, z=0.99, m=orange, seg=24)
    a = (-0.2, 0.1, 1.15)
    b = (-0.05, 0.1, 1.75)
    c = (0.45, 0.0, 1.55)
    d = (0.55, -0.05, 1.05)
    for p1, p2, rr in ((a, b, 0.09), (b, c, 0.07), (c, d, 0.05)):
        rd(r, p1, p2, rr, orange, seg=14)
    for q, rr in ((a, 0.12), (b, 0.1), (c, 0.08)):
        cx(r, rr, 0.22, x=q[0], y=q[1], z=q[2], m=dark, axis='Y', seg=18)
    cy(r, 0.05, 0.1, x=d[0], y=d[1], z=d[2] - 0.1, m=dark)
    for sx in (-1, 1):
        bx(r, 0.02, 0.04, 0.12, x=d[0] + sx * 0.04, y=d[1], z=d[2] - 0.22, m=CHROME(), bev=0)
    bx(r, 0.3, 0.3, 0.12, x=0.55, y=-0.05, z=0.84, m=pm((0.45, 0.48, 0.5), 0.7, 0.3), bev=0.01)
    hz = E(r)
    for k in range(9):
        bx(hz, 0.16, 0.006, 0.06, x=-0.4 + k * 0.16, y=-0.305, z=0.7, m=BLACK() if k % 2 else YELLOW_P(), bev=0)
    strip(r, 0.15, 0.03, x=0.75, y=-0.31, z=0.5, rgb=(0.3, 1.0, 0.4))


def android(p, x=0, y=0, z=0, pose=0.0, glow_rgb=CYAN):
    """A standing humanoid robot, 1.7 m, arms down."""
    white, dark = SF_WHITE(), SF_DARK()
    e = E(p, x, y, z, s=0.94)
    for sx in (-1, 1):
        rd(e, (sx * 0.1, 0, 0.05), (sx * 0.1, 0, 0.5), 0.05, white)
        rd(e, (sx * 0.1, 0, 0.5), (sx * 0.1, 0, 0.92), 0.06, dark)
        bx(e, 0.1, 0.2, 0.06, x=sx * 0.1, y=-0.04, m=dark, bev=0.02)
        bl(e, 0.055, sx * 0.1, 0, 0.5, m=dark)
        rd(e, (sx * 0.24, 0, 1.42), (sx * 0.27, -0.03 * pose, 1.12), 0.045, white)
        rd(e, (sx * 0.27, -0.03 * pose, 1.12), (sx * 0.27, -0.1 * pose, 0.85), 0.04, dark)
        bl(e, 0.05, sx * 0.24, 0, 1.43, m=dark)
    bx(e, 0.34, 0.2, 0.3, z=0.9, m=dark, bev=0.05)
    bx(e, 0.42, 0.24, 0.35, z=1.15, m=white, bev=0.06)
    strip(e, 0.12, 0.02, y=-0.125, z=1.35, rgb=glow_rgb)
    cy(e, 0.04, 0.1, z=1.5, m=dark)
    bl(e, 0.12, 0, 0, 1.68, m=white, s=(0.9, 1, 1.1))
    bc(e, 0.16, 0.02, 0.04, y=-0.11, z=1.7, m=gm(glow_rgb, 6), bev=0)
    return e


@prop('android_charger', 'Android charging station', 'scifi', 'android robot charging station dock alcove synthetic humanoid', 'scifi horror', turn=-14, elev=8,
      light=L('#6ad8ff', 2), cat='sci:Android charging stations')
def b_android_charger(r):
    grey, white = SF_GREY(), SF_WHITE()
    bx(r, 0.95, 0.7, 0.1, m=grey, bev=0.01)
    bx(r, 0.95, 0.12, 1.8, y=0.29, z=0.1, m=white, bev=0.02)
    for sx in (-1, 1):
        bx(r, 0.12, 0.7, 1.8, x=sx * 0.42, z=0.1, m=white, bev=0.02)
        strip(r, 0.03, 1.5, x=sx * 0.42, y=-0.355, z=0.95)
    bx(r, 0.95, 0.7, 0.08, z=1.88, m=grey, bev=0.01)
    android(r, 0, 0.05, 0.1)
    for sx in (-1, 1):
        rd(r, (sx * 0.15, 0.25, 1.3), (sx * 0.08, 0.1, 1.2), 0.02, SF_DARK())
    lamp_light(r, 0, -0.3, 1.2, 0.3, (0.4, 0.8, 1.0))


@prop('drone_dock', 'Drone charging station', 'scifi', 'drone dock charging pad station quadcopter robot', 'scifi military urban', turn=-18, elev=20,
      light=L('#6ad8ff', 1), cat='sci:Drone charging stations')
def b_drone_dock(r):
    grey, white = SF_GREY(), SF_WHITE()
    bx(r, 0.8, 0.8, 0.5, m=white, bev=0.02)
    bx(r, 0.7, 0.7, 0.03, z=0.5, m=grey, bev=0.006)
    cy(r, 0.25, 0.006, z=0.53, m=gm(CYAN, 3), seg=32)
    cy(r, 0.2, 0.008, z=0.533, m=grey, seg=32)
    strip(r, 0.5, 0.03, y=-0.405, z=0.4)
    d = E(r, 0, 0, 0.56)
    bx(d, 0.18, 0.24, 0.08, z=0.03, m=SF_DARK(), bev=0.02)
    for sx in (-1, 1):
        for sy in (-1, 1):
            rd(d, (sx * 0.06, sy * 0.08, 0.07), (sx * 0.2, sy * 0.2, 0.09), 0.012, SF_DARK())
            tor(d, 0.08, 0.008, sx * 0.2, sy * 0.2, 0.1, m=SF_DARK(), seg=20)
            cy(d, 0.07, 0.004, x=sx * 0.2, y=sy * 0.2, z=0.1, m=glass((0.3, 0.3, 0.3), 0.3), seg=20)
        rd(d, (sx * 0.06, 0, 0.0), (sx * 0.08, 0, -0.03), 0.008, SF_DARK())
    bc(d, 0.04, 0.01, 0.02, y=-0.125, z=0.07, m=gm((1.0, 0.2, 0.1), 5), bev=0)
    lamp_light(r, 0, -0.3, 0.6, 0.15, (0.4, 0.8, 1.0))


@prop('med_pod', 'Medical pod', 'scifi', 'medical pod healing bed capsule sci-fi hospital regeneration', 'scifi horror', views=5, elev=16,
      light=L('#7affd0', 2), cat='sci:Futuristic medical pods')
def b_med_pod(r):
    white, grey = SF_WHITE(), SF_GREY()
    L_ = 2.1
    bx(r, 0.7, L_ - 0.3, 0.45, m=grey, bev=0.04)
    bx(r, 0.85, L_, 0.18, z=0.45, m=white, bev=0.05)
    bx(r, 0.6, L_ - 0.4, 0.04, y=0.05, z=0.63, m=CLOTH((0.2, 0.35, 0.35)), bev=0.02)
    lid = E(r, 0, 0, 0.62)
    bl(lid, 0.42, 0, 0, 0, m=glass((0.5, 1.0, 0.85), 0.3, (0.5, 1.0, 0.85), 0.5), s=(1, 2.35, 0.75))
    for k in range(3):
        tor(lid, 0.43, 0.02, 0, -0.6 + k * 0.6, 0, m=white, rot=(90, 0, 0), seg=32)
    bx(r, 0.4, 0.05, 0.5, y=L_ / 2 - 0.05, z=0.6, m=white, bev=0.02)
    for sx in (-1, 1):
        strip(r, 0.02, 1.5, x=sx * 0.43, y=0, z=0.54, rgb=(0.5, 1.0, 0.85), rot=(0, 0, 90))
    bx(r, 0.3, 0.01, 0.15, y=-L_ / 2 - 0.005, z=0.47, m=SCREEN((0.3, 0.9, 0.6), 2.5), bev=0)
    lamp_light(r, 0, 0, 1.2, 0.3, (0.5, 1.0, 0.85))


@prop('body_scanner', 'Scanner arch', 'scifi', 'scanner arch body scan security checkpoint station sci-fi', 'scifi military', turn=-16, elev=10,
      light=L('#ff5a3a', 2, True), cat='sci:Scanner stations;mil:Security equipment')
def b_body_scanner(r):
    white, grey = SF_WHITE(), SF_GREY()
    bx(r, 1.2, 0.9, 0.08, m=grey, bev=0.01)
    for sx in (-1, 1):
        bx(r, 0.18, 0.5, 1.75, x=sx * 0.5, z=0.08, m=white, bev=0.03)
        strip(r, 0.012, 1.5, x=sx * 0.41, y=0, z=0.95, rgb=(1.0, 0.35, 0.2), rot=(0, 0, 90))
    bx(r, 1.18, 0.5, 0.13, z=1.8, m=white, bev=0.03)
    bc(r, 0.82, 0.4, 0.015, z=1.1, m=gm((1.0, 0.3, 0.2), 4), bev=0)
    bc(r, 0.82, 0.4, 0.5, z=1.1, m=glass((1.0, 0.3, 0.2), 0.12, (1.0, 0.3, 0.2), 0.6), bev=0)
    bx(r, 0.2, 0.01, 0.12, x=0.5, y=-0.255, z=1.5, m=SCREEN((1.0, 0.4, 0.2), 2), bev=0)
    lamp_light(r, 0, -0.3, 1.1, 0.4, (1.0, 0.35, 0.2))


@prop('energy_barrier', 'Energy barrier', 'scifi', 'energy barrier force field shield wall emitter posts', 'scifi', turn=-12, elev=8,
      light=L('#5ab4ff', 3, True), cat='sci:Energy barriers;sci:Force-field generators')
def b_energy_barrier(r):
    white, grey = SF_WHITE(), SF_GREY()
    W = 1.7
    for sx in (-1, 1):
        bx(r, 0.3, 0.3, 0.1, x=sx * W / 2, m=grey, bev=0.01)
        bx(r, 0.16, 0.2, 1.8, x=sx * W / 2, z=0.1, m=white, bev=0.03)
        for k in range(5):
            bx(r, 0.04, 0.12, 0.08, x=sx * (W / 2 - 0.09), z=0.25 + k * 0.36, m=gm((0.5, 0.75, 1.0), 3), bev=0)
    bc(r, W - 0.16, 0.02, 1.75, z=1.0, m=glass((0.25, 0.5, 1.0), 0.3, (0.25, 0.5, 1.0), 0.7), bev=0)
    rnd = random.Random(17)
    for k in range(7):
        z = 0.2 + k * 0.27
        pts = [(-W / 2 + 0.1, z)] + [(-W / 2 + 0.1 + j * (W - 0.2) / 6, z + rnd.uniform(-0.06, 0.06)) for j in range(1, 6)] + [(W / 2 - 0.1, z)]
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            rd(r, (x0, -0.015, z0), (x1, -0.015, z1), 0.008, gm((0.6, 0.8, 1.0), 4), seg=4)
    lamp_light(r, 0, -0.4, 1.0, 0.6, (0.5, 0.75, 1.0))


@prop('comm_array', 'Communication array', 'scifi', 'communication array antenna dish transmitter sci-fi relay', 'scifi military', turn=-18, elev=10,
      light=L('#ff4030', 1, True), cat='sci:Communication arrays')
def b_comm_array(r):
    white, grey = SF_WHITE(), SF_GREY()
    M.flat(cy(r, 0.45, 0.2, m=grey, seg=6, bev=0.01))
    cy(r, 0.12, 1.5, z=0.2, m=white, seg=16)
    for k in range(3):
        a = R(k * 120)
        rd(r, (math.cos(a) * 0.4, math.sin(a) * 0.4, 0.2), (0, 0, 1.0), 0.03, grey)
    for k, (a, z, s_) in enumerate(((0, 1.45, 0.35), (130, 1.2, 0.25), (250, 1.55, 0.2))):
        d = E(r, math.cos(R(a)) * 0.2, math.sin(R(a)) * 0.2, z, rz=a + 90, rx=-110)
        M.dome(d, s_, (0, 0, -0.05), (1, 1, 0.3), white, 'dome')
        rd(d, (0, 0, -0.05), (0, 0, -s_ - 0.05), 0.01, grey)
        bl(d, 0.025, 0, 0, -s_ - 0.06, m=grey)
        rd(r, (0, 0, z), (math.cos(R(a)) * 0.2, math.sin(R(a)) * 0.2, z), 0.03, grey)
    rd(r, (0, 0, 1.7), (0, 0, 2.0), 0.012, grey)
    bl(r, 0.035, 0, 0, 2.0, m=gm((1.0, 0.2, 0.1), 8))


@prop('nav_console', 'Navigation console', 'scifi', 'navigation console star map helm pilot ship bridge hologram', 'scifi', turn=-12, elev=16,
      light=L('#6ab8ff', 2), cat='sci:Navigation consoles;sci:Ship consoles')
def b_nav_console(r):
    white, grey, dark = SF_WHITE(), SF_GREY(), SF_DARK()
    pts = [(-0.7, -0.15), (0.7, -0.15), (0.55, 0.4), (-0.55, 0.4)]
    slab(r, pts, 0.8, m=grey)
    k = E(r, 0, -0.1, 0.8, rx=18)
    slab(k, [(-0.75, -0.2), (0.75, -0.2), (0.6, 0.35), (-0.6, 0.35)], 0.05, m=white)
    rnd = random.Random(19)
    for j in range(16):
        x = -0.55 + (j % 8) * 0.155
        y = -0.12 + (j // 8) * 0.15
        bx(k, 0.1, 0.08, 0.012, x=x, y=y, z=0.05, m=gm(rnd.choice((CYAN, AMBER, (0.4, 1.0, 0.5))), 2.5) if rnd.random() < 0.5 else pm((0.25, 0.27, 0.3)), bev=0)
    cy(r, 0.18, 0.04, y=0.25, z=0.85, m=dark, seg=24)
    h = holo((0.45, 0.7, 1.0), 2.0)
    bl(r, 0.16, 0, 0.25, 1.15, m=h)
    for k_ in range(3):
        tor(r, 0.2 + k_ * 0.06, 0.006, 0, 0.25, 1.15, m=gm((0.6, 0.85, 1.0), 4), rot=(70, k_ * 30, 0), seg=40)
    for k_ in range(6):
        bl(r, 0.015, rnd.uniform(-0.25, 0.25), 0.25 + rnd.uniform(-0.25, 0.25), 1.1 + rnd.uniform(-0.2, 0.3), m=gm((1.0, 0.9, 0.6), 8))
    bx(r, 1.2, 0.01, 0.6, y=-0.155, z=0.1, m=dark, bev=0)


@prop('space_rack', 'Space suit rack', 'scifi', 'space suit rack helmets eva equipment locker astronaut gear', 'scifi military survival', turn=-12, elev=10,
      cat='sci:Space equipment racks')
def b_space_rack(r):
    grey, white, suit = SF_GREY(), SF_WHITE(), pm((0.62, 0.6, 0.55), 0.0, 0.7)
    W = 1.6
    bx(r, W, 0.6, 0.08, m=grey, bev=0.01)
    bx(r, W, 0.08, 1.8, y=0.26, z=0.08, m=grey, bev=0.01)
    for sx in (-1, 1):
        bx(r, 0.06, 0.6, 1.8, x=sx * (W / 2 - 0.03), z=0.08, m=white, bev=0.01)
    for k, x in enumerate((-0.4, 0.4)):
        e = E(r, x, 0.0, 0.1, s=0.9)
        for sx in (-1, 1):
            rd(e, (sx * 0.1, 0, 0.1), (sx * 0.11, 0, 0.85), 0.075, suit)
            bx(e, 0.13, 0.22, 0.1, x=sx * 0.1, y=-0.03, m=pm((0.15, 0.15, 0.16), 0.3, 0.5), bev=0.03)
            rd(e, (sx * 0.24, 0, 1.4), (sx * 0.28, 0, 0.95), 0.065, suit)
            bl(e, 0.07, sx * 0.28, 0, 0.92, m=pm((0.15, 0.15, 0.16), 0.3, 0.5))
        bx(e, 0.46, 0.3, 0.6, z=0.85, m=suit, bev=0.08)
        bx(e, 0.4, 0.2, 0.5, y=0.22, z=0.9, m=white, bev=0.04)
        bx(e, 0.18, 0.03, 0.12, y=-0.16, z=1.15, m=pm((0.6, 0.06, 0.03) if k else (0.08, 0.25, 0.6), 0.1, 0.5), bev=0.01)
        tor(e, 0.13, 0.03, 0, 0, 1.47, m=CHROME(), seg=24)
    bx(r, W - 0.1, 0.35, 0.03, y=0.06, z=1.6, m=grey, bev=0.004)
    for k, x in enumerate((-0.4, 0.4)):
        bl(r, 0.15, x, 0.05, 1.78, m=white)
        bl(r, 0.12, x, -0.02, 1.78, m=glass((0.8, 0.55, 0.2), 0.8), s=(1, 0.9, 0.8))


@prop('scifi_crate', 'Sci-fi storage container', 'scifi', 'container crate storage case sci-fi cargo hardshell glowing', 'scifi military', turn=-22, elev=16,
      light=L('#6ad8ff', 1), cat='sci:Futuristic storage containers')
def b_scifi_crate(r):
    white, grey = SF_WHITE(), SF_GREY()
    for k, (x, y, z, w, h, rz) in enumerate(((-0.15, 0.05, 0, 0.95, 0.5, 0), (-0.15, 0.08, 0.5, 0.7, 0.4, 8), (0.55, -0.12, 0, 0.5, 0.42, -18))):
        e = E(r, x, y, z, rz=rz)
        d = w * 0.65
        bx(e, w, d, h, m=white, bev=0.04)
        for sx in (-1, 1):
            bx(e, 0.08, d + 0.02, h + 0.01, x=sx * (w / 2 - 0.08), m=grey, bev=0.015)
        bx(e, w + 0.01, d + 0.01, 0.05, z=h * 0.62, m=grey, bev=0.01)
        strip(e, w * 0.4, 0.02, y=-d / 2 - 0.006, z=h * 0.4, rgb=CYAN if k != 1 else AMBER)
        bx(e, 0.06, 0.01, 0.04, x=w * 0.25, y=-d / 2 - 0.004, z=h * 0.8, m=gm((0.4, 1.0, 0.5), 4), bev=0)


@prop('hover_sled', 'Hover cargo sled', 'scifi', 'hover sled cargo floating antigravity platform drone pallet', 'scifi', turn=-24, elev=14,
      light=L('#6ad8ff', 2), cat='sci:Hover devices')
def b_hover_sled(r):
    white, grey = SF_WHITE(), SF_GREY()
    e = E(r, 0, 0, 0.3)
    bx(e, 1.3, 0.8, 0.14, m=white, bev=0.04)
    bx(e, 1.2, 0.7, 0.04, z=-0.04, m=grey, bev=0.01)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cy(e, 0.09, 0.03, x=sx * 0.45, y=sy * 0.22, z=-0.07, m=gm(CYAN, 6), seg=20)
            cy(e, 0.12, 0.25, x=sx * 0.45, y=sy * 0.22, z=-0.3, m=glass(CYAN, 0.15, CYAN, 1.0), seg=20, r2=0.09)
    bx(e, 0.1, 0.5, 0.45, x=0.6, z=0.14, m=grey, bev=0.02)
    rd(e, (0.65, -0.2, 0.6), (0.65, 0.2, 0.6), 0.02, grey)
    bx(e, 0.5, 0.5, 0.35, x=-0.25, z=0.14, m=pm((0.45, 0.32, 0.16), 0, 0.85), bev=0.006)
    cy(e, 0.18, 0.5, x=0.25, y=0.05, z=0.14, m=pm((0.55, 0.08, 0.04), 0.3, 0.4), seg=20)
    strip(e, 0.8, 0.02, y=-0.405, z=0.07)


@prop('alien_machine', 'Alien machine', 'scifi', 'alien machine xeno device organic tech purple glowing unknown', 'scifi horror', turn=-14, elev=12,
      light=L('#c060ff', 2, True), cat='sci:Alien machinery')
def b_alien_machine(r):
    shell, glow_ = pm((0.07, 0.06, 0.09), 0.5, 0.3), gm(VIOLET, 5)
    bl(r, 0.55, 0, 0, 0.35, m=shell, s=(1.2, 0.9, 0.7))
    for k in range(5):
        a = R(k * 72)
        rd(r, (math.cos(a) * 0.5, math.sin(a) * 0.38, 0.35), (math.cos(a) * 0.85, math.sin(a) * 0.6, 0.0), 0.06, shell, r2=0.02)
    bl(r, 0.3, 0, 0, 0.95, m=shell, s=(1, 0.9, 1.6))
    for k in range(4):
        tor(r, 0.28 - k * 0.02, 0.02, 0, 0, 0.75 + k * 0.15, m=glow_, rot=(0, 0, 0), seg=24)
    bl(r, 0.1, 0, -0.25, 1.0, m=gm((1.0, 0.75, 1.0), 9), s=(1, 0.5, 1.4))
    for sx in (-1, 1):
        rd(r, (sx * 0.25, 0, 1.2), (sx * 0.55, -0.1, 1.55), 0.04, shell, r2=0.015)
        bl(r, 0.04, sx * 0.55, -0.1, 1.57, m=glow_)
    for k in range(6):
        a = R(k * 60 + 30)
        bl(r, 0.04, math.cos(a) * 0.62, math.sin(a) * 0.46 - 0.05, 0.4, m=glow_)
    lamp_light(r, 0, -0.5, 0.9, 0.4, (0.7, 0.35, 1.0))


@prop('biomech_pillar', 'Biomechanical pillar', 'scifi', 'biomechanical pillar organic ribs tubes alien structure column flesh', 'scifi horror', turn=0, elev=8,
      cat='sci:Biomechanical structures')
def b_biomech_pillar(r):
    bone, flesh, tube_m = pm((0.35, 0.32, 0.27), 0.2, 0.4), pm((0.3, 0.12, 0.12), 0, 0.35), pm((0.12, 0.1, 0.12), 0.6, 0.3)
    cy(r, 0.4, 0.15, m=tube_m, seg=24, r2=0.3)
    cy(r, 0.22, 1.75, z=0.1, m=flesh, seg=20, r2=0.25)
    for k in range(8):
        z = 0.25 + k * 0.2
        tor(r, 0.26 + 0.03 * math.sin(k), 0.035, 0, 0, z, m=bone, seg=20)
    for k in range(4):
        a = R(k * 90 + 45)
        pts = [(math.cos(a) * (0.3 + 0.05 * math.sin(j)), math.sin(a) * (0.3 + 0.05 * math.sin(j)), j * 0.3) for j in range(7)]
        for p1, p2 in zip(pts, pts[1:]):
            rd(r, p1, p2, 0.035, tube_m)
    for sx in (-1, 1):
        rd(r, (sx * 0.2, -0.1, 1.45), (sx * 0.5, -0.05, 1.82), 0.06, bone, r2=0.03)
        rd(r, (sx * 0.2, -0.1, 0.4), (sx * 0.5, -0.2, 0.0), 0.05, bone, r2=0.03)
    bl(r, 0.08, 0, -0.22, 1.1, m=pm((0.6, 0.55, 0.2), 0, 0.2, 0.8), s=(1, 0.6, 1.3))


@prop('tesla_device', 'Experimental device', 'scifi', 'experimental device tesla coil arcs lightning lab energy prototype', 'scifi horror urban', turn=-10, elev=10,
      light=L('#9ad0ff', 3, True), cat='sci:Experimental devices')
def b_tesla_device(r):
    base, copper = SF_GREY(), pm((0.6, 0.3, 0.12), 0.9, 0.35)
    bx(r, 0.8, 0.8, 0.25, m=base, bev=0.02)
    cy(r, 0.12, 1.1, z=0.25, m=copper, seg=20)
    for k in range(18):
        tor(r, 0.13, 0.012, 0, 0, 0.3 + k * 0.055, m=copper, seg=20)
    tor(r, 0.3, 0.09, 0, 0, 1.45, m=CHROME(), seg=32)
    cy(r, 0.05, 0.12, z=1.35, m=CHROME())
    rnd = random.Random(23)
    arc = gm((0.75, 0.85, 1.0), 10)
    for k in range(4):
        a = rnd.uniform(0, math.tau)
        pts = [(math.cos(a) * 0.38, math.sin(a) * 0.38, 1.45)]
        for j in range(4):
            x, y, z = pts[-1]
            pts.append((x * 1.25 + rnd.uniform(-0.08, 0.08), y * 1.15 + rnd.uniform(-0.08, 0.08), z + rnd.uniform(-0.15, 0.12)))
        for p1, p2 in zip(pts, pts[1:]):
            rd(r, p1, p2, 0.008, arc, seg=4)
    for sx in (-1, 1):
        bx(r, 0.12, 0.01, 0.08, x=sx * 0.25, y=-0.405, z=0.1, m=gm((0.4, 1.0, 0.5) if sx < 0 else (1.0, 0.3, 0.1), 4), bev=0)
    lamp_light(r, 0, -0.4, 1.4, 0.5, (0.6, 0.75, 1.0))


@prop('quantum_core', 'Quantum device', 'scifi', 'quantum core sphere rings device equipment levitating physics lab', 'scifi', turn=0, elev=10,
      light=L('#ffffff', 2, True), cat='sci:Quantum equipment')
def b_quantum_core(r):
    white, grey = SF_WHITE(), SF_GREY()
    M.flat(cy(r, 0.5, 0.15, m=grey, seg=8, bev=0.01))
    cy(r, 0.35, 0.1, z=0.15, m=white, seg=32)
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (math.cos(a) * 0.32, math.sin(a) * 0.32, 0.25), (math.cos(a) * 0.42, math.sin(a) * 0.42, 1.25), 0.03, white)
    tor(r, 0.42, 0.03, 0, 0, 1.25, m=white, seg=36)
    tor(r, 0.32, 0.02, 0, 0, 0.75, m=gm((0.6, 0.8, 1.0), 4), rot=(60, 0, 0), seg=36)
    tor(r, 0.28, 0.02, 0, 0, 0.75, m=gm((1.0, 0.7, 0.9), 4), rot=(-30, 50, 0), seg=36)
    bl(r, 0.14, 0, 0, 0.75, m=gm((1.0, 1.0, 1.0), 12))
    bl(r, 0.2, 0, 0, 0.75, m=glass((0.7, 0.8, 1.0), 0.2, (0.7, 0.8, 1.0), 1.0))
    lamp_light(r, 0, -0.3, 0.75, 0.4, (0.85, 0.9, 1.0))


@prop('repair_station', 'Robot maintenance station', 'scifi', 'robot maintenance repair station arms frame service bay drone', 'scifi military', turn=-18, elev=14,
      light=L('#ffb050', 2), cat='sci:Robotic maintenance stations', fit=True)
def b_repair_station(r):
    grey, white, orange = SF_GREY(), SF_WHITE(), pm((0.75, 0.32, 0.03), 0.3, 0.4)
    bx(r, 1.3, 1.2, 0.1, m=grey, bev=0.01)
    hz = E(r)
    for k in range(8):
        bx(hz, 0.16, 0.005, 0.05, x=-0.56 + k * 0.16, y=-0.6, z=0.025, m=BLACK() if k % 2 else YELLOW_P(), bev=0)
    for sx in (-1, 1):
        bx(r, 0.1, 0.1, 1.75, x=sx * 0.6, y=0.5, z=0.1, m=white, bev=0.01)
    bx(r, 1.3, 0.1, 0.1, y=0.5, z=1.75, m=white, bev=0.01)
    bx(r, 0.1, 1.1, 0.08, y=-0.05, z=1.77, m=white, bev=0.01)
    for sx in (-1, 1):
        a = (sx * 0.1, -0.1, 1.75)
        b = (sx * 0.42, -0.25, 1.4)
        c = (sx * 0.32, -0.15, 1.05)
        rd(r, a, b, 0.04, orange)
        rd(r, b, c, 0.03, orange)
        bl(r, 0.05, *b, m=grey)
        cy(r, 0.02, 0.08, x=c[0], y=c[1], z=c[2] - 0.08, m=CHROME())
        bl(r, 0.02, c[0], c[1], c[2] - 0.1, m=gm((1.0, 0.7, 0.3), 8))
    android(E(r, 0, 0.05, 0.1, s=0.92), glow_rgb=AMBER)
    sf_screen(r, 0.3, 0.2, 0.75, 0.3, 1.2, rgb=AMBER, seed=7)
    lamp_light(r, 0, -0.4, 1.4, 0.3, (1.0, 0.7, 0.3))


@prop('life_support', 'Life-support unit', 'scifi', 'life support oxygen recycler tanks tubes unit machine sci-fi station', 'scifi survival', turn=-14, elev=10,
      light=L('#6affb0', 2), cat='sci:Life-support units')
def b_life_support(r):
    white, grey, dark = SF_WHITE(), SF_GREY(), SF_DARK()
    bx(r, 1.1, 0.6, 0.1, m=grey, bev=0.01)
    bx(r, 0.55, 0.55, 1.7, x=-0.25, z=0.1, m=white, bev=0.03)
    sf_screen(r, 0.36, 0.25, -0.25, -0.28, 1.4, rgb=(0.4, 1.0, 0.6), seed=11)
    for k in range(4):
        bx(r, 0.35, 0.01, 0.04, x=-0.25, y=-0.28, z=0.5 + k * 0.08, m=dark, bev=0)
    for k, z in enumerate((0.15, 0.9)):
        cy(r, 0.18, 0.62, x=0.3, y=-0.02, z=z + 0.02, m=pm((0.15, 0.4, 0.6), 0.3, 0.4), seg=24)
        bl(r, 0.18, 0.3, -0.02, z + 0.64, m=pm((0.15, 0.4, 0.6), 0.3, 0.4), s=(1, 1, 0.4))
        strip(r, 0.02, 0.5, x=0.3, y=-0.205, z=z + 0.38, rgb=(0.4, 1.0, 0.6))
    for k in range(3):
        z = 0.4 + k * 0.45
        bend(r, (0.03, -0.15 + k * 0.08, z + 0.12), 0.12, 0.025, dark, 'XZ', 180, 360, 6)
    cy(r, 0.06, 0.1, x=-0.25, y=0, z=1.8, m=grey)


@prop('observation_screen', 'Observation screen', 'scifi', 'screen observation display large monitor planet view wall bridge', 'scifi military', mount='wall', size=1.0,
      light=L('#7ab8ff', 2), cat='sci:Observation screens')
def b_observation_screen(r):
    frame, dark = SF_GREY(), SF_DARK()
    bc(r, 1.9, 0.08, 1.15, y=-0.04, m=frame, bev=0.02)
    bc(r, 1.78, 0.01, 1.03, y=-0.085, m=pm((0.01, 0.01, 0.03), 0, 0.3), bev=0)
    sp = gm((0.4, 0.6, 1.0), 2.5)
    e = E(r, 0.35, -0.09, -0.15)
    bl(e, 0.42, 0, 0, 0, m=gm((0.25, 0.45, 0.8), 2.0), s=(1, 0.05, 1))
    bl(e, 0.2, -0.1, -0.005, 0.12, m=gm((0.3, 0.6, 0.35), 2.2), s=(1, 0.05, 0.6))
    bl(e, 0.12, 0.15, -0.006, -0.15, m=gm((0.75, 0.65, 0.45), 2.2), s=(1, 0.05, 0.6))
    rnd = random.Random(25)
    for k in range(30):
        x, z = rnd.uniform(-0.85, 0.85), rnd.uniform(-0.48, 0.48)
        if math.hypot(x - 0.35, z + 0.15) > 0.47:
            bc(r, 0.015, 0.004, 0.015, x=x, y=-0.092, z=z, m=gm((1, 1, 1), 6), bev=0)
    for k in range(4):
        bc(r, 0.35 - k * 0.06, 0.004, 0.02, x=-0.6, y=-0.093, z=0.4 - k * 0.06, m=sp, bev=0)
    bc(r, 0.5, 0.004, 0.005, x=-0.55, y=-0.093, z=0.12, m=sp, bev=0)


# --------------------------------------------------------------------- fantasy and medieval

def IRON():
    return pm((0.07, 0.07, 0.075), 0.75, 0.5)


def barrel(p, x=0, y=0, z=0, r_=0.28, h=0.85, wood=None, hoop=None, lid=True):
    wood = wood or pm((0.32, 0.17, 0.07), 0, 0.7)
    hoop = hoop or IRON()
    e = E(p, x, y, z)
    cy(e, r_ * 0.84, h / 2, m=wood, r2=r_, seg=24)
    cy(e, r_, h / 2, z=h / 2, m=wood, r2=r_ * 0.84, seg=24)
    for k in range(14):
        a = k * math.tau / 14
        rd(e, (math.cos(a) * r_ * 0.845, math.sin(a) * r_ * 0.845, 0.0), (math.cos(a) * r_ * 1.004, math.sin(a) * r_ * 1.004, h / 2), 0.004, pm((0.12, 0.06, 0.02), 0, 0.9), seg=4)
        rd(e, (math.cos(a) * r_ * 1.004, math.sin(a) * r_ * 1.004, h / 2), (math.cos(a) * r_ * 0.845, math.sin(a) * r_ * 0.845, h), 0.004, pm((0.12, 0.06, 0.02), 0, 0.9), seg=4)
    for zz, rr in ((0.06, 0.86), (0.28, 0.96), (h - 0.28, 0.96), (h - 0.06, 0.86)):
        tor(e, r_ * rr + 0.006, 0.012, 0, 0, zz, m=hoop, seg=28)
    if lid:
        cy(e, r_ * 0.8, 0.01, z=h - 0.03, m=pm((0.25, 0.13, 0.05), 0, 0.75), seg=24)
    return e


@prop('barrel_wood', 'Wooden barrel', 'fantasy', 'barrel wooden cask keg ale wine storage', 'fantasy ancient survival horror urban', size=0.5, turn=0, elev=14,
      cat='fan:Wooden barrels')
def b_barrel_wood(r):
    barrel(r)


@prop('barrels_stack', 'Stacked barrels', 'fantasy', 'barrels stacked casks cellar tavern storage wood', 'fantasy survival ancient horror', turn=-12, elev=12,
      cat='fan:Wooden barrels')
def b_barrels_stack(r):
    for x in (-0.31, 0.31):
        barrel(r, x, 0.05)
    e = E(r, 0, 0.05, 0.85 + 0.28, rx=90)
    barrel(e, 0, -0.0, -0.42, lid=True)
    bx(r, 0.15, 0.6, 0.06, x=0, y=0.05, z=0.82, m=WOOD_D(), bev=0)


def chest(p, W=0.9, D=0.55, H=0.42, wood=None, iron=None, open_=0):
    wood, iron = wood or pm((0.3, 0.15, 0.06), 0, 0.65), iron or IRON()
    bx(p, W, D, H, m=wood, bev=0.01)
    for k in range(1, 3):
        bx(p, W + 0.004, D + 0.004, 0.006, z=k * H / 3, m=pm((0.12, 0.06, 0.02), 0, 0.9), bev=0)
    for sx in (-1, 1):
        bx(p, 0.06, D + 0.02, H + 0.01, x=sx * (W / 2 - 0.12), m=iron, bev=0.004)
        bx(p, 0.04, D + 0.02, 0.04, x=sx * (W / 2 + 0.005), z=H * 0.5, m=iron, bev=0.004) if True else None
    lid = E(p, 0, D / 2, H, rx=-open_)
    bx(lid, W + 0.02, D + 0.02, 0.06, y=-D / 2, m=wood, bev=0.01)
    for sx in (-1, 1):
        bx(lid, 0.065, D + 0.03, 0.07, x=sx * (W / 2 - 0.12), y=-D / 2, m=iron, bev=0.004)
    e = E(lid, 0, -D / 2, 0.06)
    bc(e, W + 0.02, D + 0.02, 0.001, m=wood, bev=0)
    sl = E(e, rx=0)
    cx(sl, D / 2 * 0.9, W + 0.01, z=0, m=wood, seg=24)
    for sx in (-1, 1):
        cx(sl, D / 2 * 0.9 + 0.01, 0.065, x=sx * (W / 2 - 0.12), m=iron, seg=24)
    bx(lid, 0.12, 0.03, 0.14, y=-D - 0.01, z=-0.08, m=pm((0.55, 0.42, 0.12), 0.8, 0.4), bev=0.006)
    return lid


@prop('chest_wood', 'Wooden chest', 'fantasy', 'chest wooden trunk iron bands lock storage', 'fantasy ancient survival horror', turn=-22, elev=16,
      cat='fan:Treasure chests')
def b_chest_wood(r):
    chest(r)
    # rounded lid cut in half by the body (only the upper half shows)
    bx(r, 0.92, 0.57, 0.004, z=0.42, m=pm((0.12, 0.06, 0.02), 0, 0.9), bev=0)


@prop('treasure_chest', 'Open treasure chest', 'fantasy', 'treasure chest open gold coins gems loot pirate', 'fantasy ancient', turn=-14, elev=24,
      light=L('#ffd060', 1), cat='fan:Treasure chests;fan:Treasure piles')
def b_treasure_chest(r):
    W, D, H = 0.9, 0.55, 0.42
    wood, iron = pm((0.3, 0.15, 0.06), 0, 0.65), IRON()
    bx(r, W, D, H, m=wood, bev=0.01)
    bx(r, W - 0.06, D - 0.06, 0.02, z=H - 0.02, m=pm((0.1, 0.04, 0.02)), bev=0)
    for sx in (-1, 1):
        bx(r, 0.06, D + 0.02, H + 0.01, x=sx * (W / 2 - 0.12), m=iron, bev=0.004)
    lid = E(r, 0, D / 2, H, rx=-105)
    bx(lid, W + 0.02, D + 0.02, 0.06, y=-D / 2, m=wood, bev=0.01)
    cx(lid, D / 2 * 0.9, W + 0.01, y=-D / 2, z=0.06, m=wood, seg=24)
    for sx in (-1, 1):
        cx(lid, D / 2 * 0.9 + 0.01, 0.065, x=sx * (W / 2 - 0.12), y=-D / 2, z=0.06, m=iron, seg=24)
    gold = GOLD()
    bl(r, 0.4, 0, 0, H - 0.04, m=gold, s=(1.05, 0.62, 0.35))
    rnd = random.Random(31)
    for k in range(40):
        x, y = rnd.uniform(-0.4, 0.4), rnd.uniform(-0.24, 0.24)
        zz = H + 0.1 * max(0, 1 - (x / 0.42) ** 2 - (y / 0.26) ** 2) ** 0.5 + 0.02
        c = E(r, x, y, zz, rx=rnd.uniform(-40, 40), ry=rnd.uniform(-40, 40))
        cy(c, 0.03, 0.008, m=gold, seg=12)
    for k, c in enumerate(((0.8, 0.05, 0.1), (0.1, 0.3, 0.9), (0.1, 0.7, 0.2))):
        bl(r, 0.035, -0.2 + k * 0.2, -0.1, H + 0.1, m=glass(c, 0.8, c, 1.0))
    for k in range(9):
        a = rnd.uniform(0, math.tau)
        cy(r, 0.03, 0.008, x=0.3 + math.cos(a) * rnd.uniform(0.2, 0.45), y=-0.4 + math.sin(a) * 0.15, m=gold, seg=12)
    cy(r, 0.05, 0.15, x=-0.25, y=0.05, z=H + 0.05, m=gold, r2=0.07)


@prop('armor_stand', 'Armour stand', 'fantasy', 'armour armor stand knight plate suit display helmet', 'fantasy horror', turn=-18, elev=8,
      cat='fan:Armor stands;fan:Armor displays')
def b_armor_stand(r):
    steel, dark, wood = pm((0.55, 0.56, 0.58), 0.9, 0.3), pm((0.15, 0.15, 0.16), 0.8, 0.45), WOOD_D()
    bx(r, 0.6, 0.45, 0.08, m=wood, bev=0.01)
    cy(r, 0.03, 0.7, z=0.08, m=wood)
    for sx in (-1, 1):
        rd(r, (sx * 0.1, 0, 0.1), (sx * 0.1, 0, 0.82), 0.065, steel, r2=0.08)
        bl(r, 0.065, sx * 0.1, -0.02, 0.48, m=steel)
        bx(r, 0.12, 0.24, 0.07, x=sx * 0.1, y=-0.05, z=0.08, m=steel, bev=0.03)
        rd(r, (sx * 0.27, 0, 1.38), (sx * 0.31, -0.02, 1.08), 0.06, steel)
        rd(r, (sx * 0.31, -0.02, 1.08), (sx * 0.3, -0.1, 0.85), 0.05, steel)
        bl(r, 0.06, sx * 0.31, -0.02, 1.08, m=dark)
        bl(r, 0.11, sx * 0.25, 0, 1.4, m=steel, s=(1.1, 1, 0.75))
        bl(r, 0.055, sx * 0.3, -0.12, 0.82, m=dark, s=(0.9, 1.2, 1.2))
    bl(r, 0.19, 0, 0, 0.85, m=dark, s=(1.15, 0.85, 0.6))
    bl(r, 0.2, 0, 0, 1.17, m=steel, s=(1.1, 0.75, 1.25))
    bx(r, 0.36, 0.2, 0.08, z=0.88, m=pm((0.3, 0.14, 0.06), 0, 0.6), bev=0.02)
    cy(r, 0.05, 0.08, z=1.43, m=dark)
    cy(r, 0.12, 0.24, z=1.5, m=steel, seg=24, r2=0.11)
    bl(r, 0.11, 0, 0, 1.74, m=steel, s=(1, 1, 0.9))
    bx(r, 0.18, 0.01, 0.02, y=-0.12, z=1.64, m=pm((0.01, 0.01, 0.01)), bev=0)
    bx(r, 0.02, 0.01, 0.1, y=-0.12, z=1.56, m=pm((0.01, 0.01, 0.01)), bev=0)
    rd(r, (0, 0, 1.84), (0, 0.15, 1.95), 0.025, pm((0.55, 0.05, 0.05), 0, 0.8), r2=0.01)


def sword(p, x, y, z, length=0.95, rx=0, ry=0, rz=0):
    e = E(p, x, y, z, rx=rx, ry=ry, rz=rz)
    bx(e, 0.045, 0.008, length * 0.75, z=length * 0.25, m=pm((0.6, 0.62, 0.65), 0.95, 0.2), bev=0.002)
    bx(e, 0.2, 0.03, 0.025, z=length * 0.23, m=BRASS(), bev=0.004)
    cy(e, 0.016, length * 0.2, z=length * 0.03, m=pm((0.2, 0.1, 0.05), 0, 0.7))
    bl(e, 0.025, 0, 0, length * 0.02, m=BRASS())
    return e


def spear(p, x, y, z, length=1.9, rx=0, ry=0):
    e = E(p, x, y, z, rx=rx, ry=ry)
    cy(e, 0.016, length, m=WOOD_D())
    plate(e, [(-0.035, 0), (0.035, 0), (0.0, 0.22)], 0.012, y=0.006, z=length, m=pm((0.55, 0.56, 0.58), 0.9, 0.3))
    return e


@prop('weapon_rack_medieval', 'Medieval weapon rack', 'fantasy', 'weapon rack swords spears axe medieval armoury', 'fantasy ancient', turn=-14, elev=10,
      cat='fan:Swords;fan:Spears', fit=True)
def b_weapon_rack_medieval(r):
    wood = WOOD_D()
    for sx in (-1, 1):
        bx(r, 0.08, 0.4, 0.06, x=sx * 0.6, m=wood)
        bx(r, 0.06, 0.06, 1.6, x=sx * 0.6, m=wood)
    for z, d in ((0.15, 0.3), (1.0, 0.12)):
        bx(r, 1.26, d, 0.06, z=z, m=wood)
    bx(r, 1.26, 0.06, 0.06, z=1.55, m=wood)
    for k in range(3):
        spear(r, -0.45 + k * 0.12, 0, 0.21, 1.95 - k * 0.12)
    for k in range(3):
        sword(r, 0.05 + k * 0.17, -0.02, 0.21, 0.95)
    a = E(r, 0.5, -0.02, 0.21)
    cy(a, 0.018, 1.1, m=WOOD_L())
    plate(a, [(0.0, 0.0), (0.16, -0.06), (0.2, 0.06), (0.16, 0.18), (0.0, 0.12)], 0.012, y=0.006, z=0.9, m=pm((0.5, 0.5, 0.52), 0.9, 0.35))


@prop('shield_swords', 'Shield and crossed swords', 'fantasy', 'shield swords crossed wall display heraldic castle hall', 'fantasy', mount='wall',
      cat='fan:Shields;fan:Swords')
def b_shield_swords(r):
    for a in (-38, 38):
        e = E(r, 0, -0.03, 0.0, ry=a)
        sword(e, 0, 0, -0.5, 1.0)
    pts = [(-0.3, 0.3), (0.3, 0.3), (0.3, 0.0), (0.2, -0.3), (0.0, -0.45), (-0.2, -0.3), (-0.3, 0.0)]
    plate(r, pts, 0.05, y=-0.04, m=pm((0.1, 0.18, 0.45), 0.1, 0.5))
    plate(r, [(x * 1.08, z * 1.06) for x, z in pts], 0.03, y=-0.035, m=BRASS())
    plate(r, [(-0.06, 0.3), (0.06, 0.3), (0.06, -0.42), (-0.06, -0.42)], 0.01, y=-0.09, m=pm((0.6, 0.48, 0.1), 0.7, 0.4))
    plate(r, [(-0.3, 0.06), (0.3, 0.06), (0.3, -0.06), (-0.3, -0.06)], 0.01, y=-0.09, z=0.08, m=pm((0.6, 0.48, 0.1), 0.7, 0.4))


@prop('shield_round', 'Round wooden shield', 'fantasy', 'shield round wooden boss viking painted wall', 'fantasy ancient', size=0.5, mount='wall',
      cat='fan:Shields')
def b_shield_round(r):
    wood = pm((0.35, 0.18, 0.07), 0, 0.7)
    cx(r, 0.4, 0.04, y=-0.02, m=wood, axis='Y', seg=36)
    for k in range(6):
        a = k * 60
        pl = E(r, 0, -0.041, 0, ry=a)
        bc(pl, 0.34, 0.004, 0.1 if k % 2 else 0.0001, x=0.2, m=pm((0.55, 0.06, 0.03), 0, 0.6), bev=0)
    tor(r, 0.4, 0.018, 0, -0.03, 0, m=IRON(), rot=(90, 0, 0), seg=36)
    bl(r, 0.09, 0, -0.04, 0, m=IRON(), s=(1, 0.6, 1))


@prop('banner_wall', 'Wall banner', 'fantasy', 'banner hanging cloth heraldic castle hall flag emblem', 'fantasy ancient horror', mount='wall',
      cat='fan:Banners')
def b_banner_wall(r):
    cloth, gold = CLOTH((0.4, 0.03, 0.04)), pm((0.6, 0.45, 0.1), 0.7, 0.4)
    rd(r, (-0.38, -0.06, 0.88), (0.38, -0.06, 0.88), 0.02, WOOD_D())
    for sx in (-1, 1):
        bl(r, 0.03, sx * 0.4, -0.06, 0.88, m=gold)
    plate(r, [(-0.3, 0.85), (0.3, 0.85), (0.3, -0.75), (0.0, -0.55), (-0.3, -0.75)], 0.015, y=-0.04, m=cloth)
    plate(r, [(-0.3, 0.85), (0.3, 0.85), (0.3, 0.8), (-0.3, 0.8)], 0.004, y=-0.055, m=gold)
    plate(r, [(-0.28, -0.6), (-0.24, -0.6), (0.0, -0.45), (0.24, -0.6), (0.28, -0.6), (0.0, -0.4)], 0.004, y=-0.055, m=gold)
    e = E(r, 0, -0.056, 0.15)
    plate(e, [(0, 0.3), (0.08, 0.1), (0.25, 0.1), (0.11, -0.02), (0.17, -0.22), (0, -0.1), (-0.17, -0.22), (-0.11, -0.02), (-0.25, 0.1), (-0.08, 0.1)], 0.004, m=gold)
    for sx in (-1, 1):
        rd(r, (sx * 0.38, -0.06, 0.88), (sx * 0.42, -0.07, 0.6), 0.008, gold)
        bl(r, 0.03, sx * 0.42, -0.07, 0.57, m=gold, s=(1, 1, 1.6))


@prop('banner_pole', 'Standard banner', 'fantasy', 'banner standard flag pole war camp heraldic', 'fantasy ancient military', turn=-20, elev=8, solid=False,
      cat='fan:Banners;anc:Royal standards')
def b_banner_pole(r):
    cloth, gold = CLOTH((0.08, 0.15, 0.42)), pm((0.6, 0.45, 0.1), 0.7, 0.4)
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (0, 0, 0.35), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0), 0.025, WOOD_D())
    cy(r, 0.025, 2.0, m=WOOD_D())
    bl(r, 0.04, 0, 0, 2.02, m=gold)
    rd(r, (-0.03, 0, 1.85), (0.6, 0, 1.85), 0.018, WOOD_D())
    plate(r, [(0.0, 1.85), (0.6, 1.85), (0.6, 0.95), (0.45, 1.05), (0.3, 0.9), (0.15, 1.05), (0.0, 0.95)], 0.012, y=0.006, m=cloth)
    plate(r, [(0.22, 1.6), (0.3, 1.72), (0.38, 1.6), (0.3, 1.36)], 0.004, y=-0.008, m=gold)


@prop('throne', 'Throne', 'fantasy', 'throne king royal seat gold velvet castle hall', 'fantasy ancient horror', turn=-14, elev=10,
      cat='fan:Thrones', fit=True)
def b_throne(r):
    wood, gold, velvet = pm((0.2, 0.08, 0.03), 0, 0.45), GOLD(), CLOTH((0.35, 0.02, 0.04))
    bx(r, 1.2, 1.0, 0.15, m=STONE(), bev=0.02)
    bx(r, 0.9, 0.7, 0.45, z=0.15, m=wood, bev=0.02)
    bx(r, 0.78, 0.62, 0.1, y=-0.02, z=0.6, m=velvet, bev=0.04)
    pts = [(-0.45, 0), (0.45, 0), (0.45, 1.3), (0.3, 1.5), (0.15, 1.42), (0, 1.62), (-0.15, 1.42), (-0.3, 1.5), (-0.45, 1.3)]
    plate(r, pts, 0.1, y=0.35, z=0.6, m=wood)
    plate(r, [(-0.32, 0.1), (0.32, 0.1), (0.32, 1.15), (-0.32, 1.15)], 0.02, y=0.26, z=0.6, m=velvet)
    for sx in (-1, 1):
        bx(r, 0.1, 0.7, 0.35, x=sx * 0.45, z=0.6, m=wood, bev=0.02)
        bl(r, 0.07, sx * 0.45, -0.33, 0.95, m=gold)
        bl(r, 0.05, sx * 0.3, 0.3, 2.1, m=gold)
    bl(r, 0.06, 0, 0.3, 2.22, m=gold)
    cy(E(r, 0, 0.24, 1.75, rx=90), 0.1, 0.02, m=gold, seg=24)
    bl(r, 0.04, 0, 0.21, 1.75, m=glass((0.8, 0.05, 0.1), 0.8, (0.8, 0.05, 0.1), 1.0))


@prop('bookshelf_old', 'Old bookshelf', 'fantasy', 'bookshelf books library old wooden scrolls candles study wizard', 'fantasy horror ancient', turn=-14, elev=10,
      cat='fan:Bookshelves', fit=True)
def b_bookshelf_old(r):
    wood = pm((0.18, 0.08, 0.03), 0, 0.6)
    W, D, H = 1.1, 0.38, 2.0
    for sx in (-1, 1):
        bx(r, 0.06, D, H, x=sx * (W / 2 - 0.03), m=wood, bev=0.006)
    bx(r, W, 0.03, H, y=D / 2 - 0.015, m=wood)
    bx(r, W + 0.08, D + 0.06, 0.06, z=H, m=wood, bev=0.01)
    for k, z in enumerate((0.05, 0.5, 0.95, 1.4)):
        bx(r, W - 0.1, D - 0.04, 0.04, z=z, m=wood)
        books(r, -W / 2 + 0.07, W / 2 - 0.07 - (0.25 if k == 2 else 0), -0.03, z + 0.04, depth=0.25, seed=40 + k, hmin=0.2, hmax=0.36)
    for k in range(3):
        cx(r, 0.04, 0.3, x=0.3 + (k % 2) * 0.02, y=-0.04, z=1.04 + k * 0.08, m=PAPER(), axis='Y')
    bx(r, W - 0.1, D - 0.04, 0.04, z=1.85, m=wood)
    candle(r, -0.3, -0.05, 1.89, 0.1, 0.025, lit=False)
    bl(r, 0.08, 0.2, 0.0, 1.97, m=pm((0.6, 0.55, 0.42), 0, 0.6))
    bl(r, 0.02, 0.17, -0.07, 1.98, m=BLACK())
    bl(r, 0.02, 0.23, -0.07, 1.98, m=BLACK())


@prop('scroll_rack', 'Scroll rack', 'fantasy', 'scroll rack scrolls library pigeonholes parchment archive', 'fantasy ancient', turn=-12, elev=10,
      cat='fan:Scroll racks;anc:Scrolls;loot:Scrolls')
def b_scroll_rack(r):
    wood = pm((0.25, 0.12, 0.05), 0, 0.6)
    W, D, H = 1.0, 0.4, 1.6
    bx(r, W, D, H, y=0.0, m=pm((0.08, 0.04, 0.02), 0, 0.9), bev=0)
    for k in range(6):
        bx(r, 0.04, D + 0.01, H, x=-W / 2 + k * W / 5, m=wood, bev=0.004)
    for k in range(6):
        bx(r, W, D + 0.01, 0.04, z=k * (H - 0.04) / 5, m=wood, bev=0.004)
    rnd = random.Random(45)
    for i in range(5):
        for j in range(5):
            cx_ = -W / 2 + (i + 0.5) * W / 5
            cz = (j + 0.5) * (H - 0.04) / 5 + 0.02
            for k in range(rnd.randint(2, 5)):
                cx(r, rnd.uniform(0.022, 0.035), D - 0.02 + rnd.uniform(-0.02, 0.06), x=cx_ + rnd.uniform(-0.06, 0.06), y=-0.02, z=cz - 0.1 + rnd.uniform(0.03, 0.08) + (k // 3) * 0.06, m=pm((0.65, 0.58, 0.42), 0, 0.8), axis='Y')


@prop('spellbook_lectern', 'Spell book on lectern', 'fantasy', 'spellbook lectern magic book open glowing runes wizard tome', 'fantasy horror', turn=-14, elev=14,
      light=L('#a070ff', 2, True), cat='fan:Spell books')
def b_spellbook_lectern(r):
    wood = pm((0.2, 0.09, 0.03), 0, 0.55)
    bx(r, 0.5, 0.45, 0.06, m=wood, bev=0.01)
    cy(r, 0.06, 0.95, z=0.06, m=wood, r2=0.05, seg=12)
    t = E(r, 0, 0, 1.0, rx=25)
    bx(t, 0.6, 0.45, 0.05, m=wood, bev=0.01)
    bx(t, 0.6, 0.03, 0.04, y=-0.23, z=0.05, m=wood)
    for sx in (-1, 1):
        p_ = E(t, sx * 0.13, 0, 0.06, ry=-sx * 8)
        bx(p_, 0.25, 0.34, 0.03, m=pm((0.65, 0.58, 0.42), 0, 0.8), bev=0)
        for k in range(5):
            bx(p_, 0.17, 0.012, 0.004, x=0.0, y=-0.12 + k * 0.06, z=0.03, m=gm((0.7, 0.45, 1.0), 4), bev=0)
    bx(t, 0.56, 0.37, 0.02, z=0.045, m=pm((0.2, 0.03, 0.05), 0.1, 0.5), bev=0.006)
    for k in range(5):
        bl(r, 0.012, -0.2 + k * 0.1, -0.1, 1.4 + (k % 2) * 0.1, m=gm((0.75, 0.5, 1.0), 8))
    lamp_light(r, 0, -0.2, 1.3, 0.25, (0.7, 0.45, 1.0))


def bottle(p, x, y, z, r_, h, rgb, glow_s=1.5, kind=0, cover=0.65):
    if glow_s < 0.5:
        cover = 0.92
    if kind == 0:
        bl(p, r_, x, y, z + r_, m=glass(rgb, cover, rgb, glow_s))
    else:
        cy(p, r_, h * 0.6, x=x, y=y, z=z, m=glass(rgb, cover, rgb, glow_s), seg=12)
    cy(p, r_ * 0.35, h * 0.4, x=x, y=y, z=z + (r_ * 1.8 if kind == 0 else h * 0.6), m=glass(rgb, cover, rgb, glow_s), seg=10)
    cy(p, r_ * 0.38, 0.03, x=x, y=y, z=z + (r_ * 1.8 if kind == 0 else h * 0.6) + h * 0.4, m=pm((0.3, 0.18, 0.08), 0, 0.8), seg=10)


@prop('potions', 'Potion bottles', 'fantasy', 'potions bottles flasks magic glowing alchemy elixir', 'fantasy horror', size=0.5, turn=-10, elev=16, solid=False,
      light=L('#ff60c0', 1), cat='fan:Potions')
def b_potions(r):
    rnd = random.Random(47)
    cols = [(1.0, 0.2, 0.3), (0.3, 0.6, 1.0), (0.3, 1.0, 0.4), (1.0, 0.75, 0.2), (0.8, 0.3, 1.0)]
    for k in range(7):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.2)
        bottle(r, math.cos(a) * d, math.sin(a) * d * 0.7, 0.04, rnd.uniform(0.06, 0.09), rnd.uniform(0.22, 0.34), cols[k % 5], 0.3, k % 2)
    bx(r, 0.55, 0.4, 0.04, m=pm((0.3, 0.17, 0.07), 0, 0.65), bev=0.008)


@prop('cauldron', 'Cauldron', 'fantasy', 'cauldron witch pot bubbling potion fire iron brew', 'fantasy horror ancient', turn=-10, elev=22,
      light=L('#7aff50', 2, True), cat='fan:Cauldrons')
def b_cauldron(r):
    iron = IRON()
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (math.cos(a) * 0.28, math.sin(a) * 0.28, 0.3), (math.cos(a) * 0.33, math.sin(a) * 0.33, 0.0), 0.03, iron)
    bl(r, 0.38, 0, 0, 0.45, m=iron, s=(1, 1, 0.85))
    tor(r, 0.33, 0.035, 0, 0, 0.73, m=iron, seg=32)
    cy(r, 0.31, 0.01, z=0.71, m=gm((0.35, 1.0, 0.25), 3), seg=32)
    for k in range(5):
        a = k * 1.3
        bl(r, 0.04 + (k % 2) * 0.02, math.cos(a) * 0.15, math.sin(a) * 0.12, 0.74, m=gm((0.6, 1.0, 0.45), 4))
    for sx in (-1, 1):
        tor(r, 0.06, 0.012, sx * 0.38, 0, 0.66, m=iron, rot=(90, 0, 0), seg=16)
    rnd = random.Random(48)
    for k in range(6):
        a = k * math.tau / 6
        rd(r, (math.cos(a) * 0.25, math.sin(a) * 0.25, 0.02), (math.cos(a + 1.2) * 0.12, math.sin(a + 1.2) * 0.12, 0.06), 0.035, WOOD_D())
    for k in range(4):
        bl(r, 0.06, rnd.uniform(-0.1, 0.1), rnd.uniform(-0.1, 0.1), 0.12, m=gm((1.0, 0.45, 0.1), 5), s=(1, 1, 1.8))
    for k in range(3):
        bl(r, 0.05 + k * 0.02, 0.05 * k, -0.05, 0.95 + k * 0.18, m=glass((0.6, 1.0, 0.5), 0.15, (0.6, 1.0, 0.5), 0.5))
    lamp_light(r, 0, -0.2, 0.9, 0.35, (0.5, 1.0, 0.4))


@prop('alchemy_table', 'Alchemy table', 'fantasy', 'alchemy table potions flasks retort mortar books candles wizard lab', 'fantasy horror', turn=-16, elev=18,
      light=L('#9aff70', 2, True), cat='fan:Alchemy tables')
def b_alchemy_table(r):
    wood = pm((0.25, 0.12, 0.05), 0, 0.65)
    W, D, H = 1.5, 0.75, 0.82
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.08, 0.08, H, x=sx * (W / 2 - 0.06), y=sy * (D / 2 - 0.06), m=wood, bev=0.006)
    bx(r, W, D, 0.06, z=H, m=wood, bev=0.01)
    bx(r, W - 0.2, 0.05, 0.08, y=D / 2 - 0.06, z=0.2, m=wood)
    z = H + 0.06
    flask(r, -0.5, 0.1, z, 0.1, (0.35, 1.0, 0.4), 0.15)
    bottle(r, -0.3, 0.2, z, 0.05, 0.22, (1.0, 0.3, 0.3), 1.6, 1)
    bottle(r, -0.2, 0.18, z, 0.04, 0.18, (0.3, 0.5, 1.0), 1.6, 0)
    ret = E(r, 0.05, 0.1, z)
    cy(ret, 0.06, 0.15, m=IRON(), seg=6)
    bl(ret, 0.09, 0, 0, 0.24, m=glass((0.9, 0.6, 0.2), 0.5, (0.9, 0.6, 0.2), 1.0))
    rd(ret, (0.05, 0, 0.3), (0.35, -0.05, 0.12), 0.012, glass((0.7, 0.8, 0.8), 0.4))
    bl(r, 0.012, 0.05, 0.1, z + 0.08, m=gm((1.0, 0.5, 0.1), 6))
    cy(r, 0.07, 0.07, x=0.45, y=-0.05, z=z, m=STONE(), r2=0.09)
    rd(r, (0.45, -0.05, z + 0.05), (0.52, -0.1, z + 0.18), 0.012, STONE())
    for k in range(3):
        bx(r, 0.22, 0.3, 0.05, x=0.4, y=0.2, z=z + k * 0.05, m=pm(((0.35, 0.05, 0.03), (0.1, 0.2, 0.08), (0.25, 0.15, 0.05))[k], 0, 0.6), rot=(0, 0, k * 12 - 10), bev=0.006)
    candle(r, -0.65, -0.25, z, 0.12)
    bx(r, 0.3, 0.22, 0.004, x=-0.1, y=-0.2, z=z, m=pm((0.65, 0.58, 0.42), 0, 0.8), rot=(0, 0, 10), bev=0)
    bl(r, 0.06, 0.1, -0.25, z + 0.06, m=pm((0.6, 0.55, 0.42), 0, 0.6))
    lamp_light(r, -0.2, -0.3, 1.2, 0.3, (0.6, 1.0, 0.5))


@prop('crystal_cluster', 'Magic crystals', 'fantasy', 'crystals magic glowing cluster gem mana cave arcane', 'fantasy scifi prehistoric', turn=0, elev=12,
      light=L('#60c8ff', 3), cat='fan:Magic crystals')
def b_crystal_cluster(r):
    rnd = random.Random(50)
    M.rock(r, (0.5, 0.4, 0.18), (0, 0, 0), (0, 0, 20), STONE(), seed=51)
    for k in range(9):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.25)
        h = rnd.uniform(0.3, 1.0) * (1.2 - d * 2)
        e = E(r, math.cos(a) * d, math.sin(a) * d * 0.7, 0.05, rx=rnd.uniform(-25, 25), ry=rnd.uniform(-25, 25))
        rgb = (0.35, 0.75, 1.0) if k % 3 else (0.7, 0.45, 1.0)
        M.flat(cy(e, h * 0.12, h * 0.8, m=glass(rgb, 0.8, rgb, 0.9), seg=6))
        M.flat(cy(e, h * 0.12, h * 0.25, z=h * 0.8, m=glass(rgb, 0.8, rgb, 0.9), seg=6, r2=0.0))
    lamp_light(r, 0, -0.4, 0.6, 0.5, (0.4, 0.7, 1.0))


@prop('pedestal', 'Stone pedestal', 'fantasy', 'pedestal plinth stone column display base museum', 'fantasy ancient horror urban', size=0.5, elev=10,
      cat='fan:Pedestals')
def b_pedestal(r):
    st = pm((0.42, 0.4, 0.36), 0, 0.8)
    bx(r, 0.5, 0.5, 0.12, m=st, bev=0.015)
    bx(r, 0.42, 0.42, 0.06, z=0.12, m=st, bev=0.01)
    cy(r, 0.15, 0.6, z=0.18, m=st, seg=16)
    for k in range(8):
        a = k * math.tau / 8
        cy(r, 0.025, 0.6, x=math.cos(a) * 0.15, y=math.sin(a) * 0.15, z=0.18, m=st, seg=8)
    bx(r, 0.42, 0.42, 0.06, z=0.78, m=st, bev=0.01)
    bx(r, 0.48, 0.48, 0.08, z=0.84, m=st, bev=0.015)


def figure(p, m, x=0, y=0, z=0, arm=0.0, sword_=False):
    """A plain standing figure, 1.6 m, for statues."""
    e = E(p, x, y, z)
    for sx in (-1, 1):
        rd(e, (sx * 0.09, 0, 0.05), (sx * 0.1, 0, 0.75), 0.07, m)
        bx(e, 0.1, 0.2, 0.06, x=sx * 0.09, y=-0.04, m=m, bev=0.02)
    bl(e, 0.18, 0, 0, 0.8, m=m, s=(1.1, 0.75, 0.6))
    cy(e, 0.2, 0.5, z=0.55, m=m, r2=0.16)
    bl(e, 0.17, 0, 0, 1.15, m=m, s=(1.15, 0.75, 1.1))
    cy(e, 0.05, 0.1, z=1.3, m=m)
    bl(e, 0.1, 0, 0, 1.45, m=m, s=(0.9, 1, 1.15))
    rd(e, (-0.2, 0, 1.3), (-0.24, -0.04, 0.85), 0.045, m)
    rd(e, (0.2, 0, 1.3), (0.26, -0.1 - arm * 0.2, 1.3 - 0.45 + arm * 0.45), 0.045, m)
    if sword_:
        rd(e, (0.26, -0.15, 0.6), (0.26, -0.15, 1.5), 0.02, m)
        bx(e, 0.18, 0.04, 0.03, x=0.26, y=-0.15, z=0.75, m=m, bev=0)
    return e


@prop('statue_knight', 'Stone statue', 'fantasy', 'statue stone knight figure monument plinth sculpture', 'fantasy ancient horror urban', turn=-12, elev=8,
      cat='fan:Statues')
def b_statue_knight(r):
    st = pm((0.4, 0.39, 0.36), 0, 0.85)
    bx(r, 0.75, 0.75, 0.3, m=st, bev=0.02)
    bx(r, 0.65, 0.65, 0.08, z=0.3, m=st, bev=0.01)
    figure(r, st, 0, 0, 0.38, arm=0.0, sword_=True)
    bx(r, 0.4, 0.01, 0.1, y=-0.376, z=0.12, m=pm((0.2, 0.19, 0.17)), bev=0)


@prop('gargoyle', 'Gargoyle statue', 'fantasy', 'gargoyle statue stone demon winged crouching gothic', 'fantasy horror', turn=-25, elev=12,
      cat='fan:Gargoyle statues')
def b_gargoyle(r):
    st = pm((0.3, 0.3, 0.29), 0, 0.85)
    bx(r, 0.6, 0.6, 0.3, m=st, bev=0.02)
    bl(r, 0.22, 0, 0.02, 0.6, m=st, s=(1, 1.1, 1.2))
    bl(r, 0.14, 0, -0.12, 0.85, m=st, s=(1, 1.1, 0.9))
    for sx in (-1, 1):
        rd(r, (sx * 0.15, -0.1, 0.4), (sx * 0.15, -0.22, 0.31), 0.05, st)
        bl(r, 0.06, sx * 0.15, -0.25, 0.32, m=st, s=(1, 1.4, 0.6))
        rd(r, (sx * 0.12, 0.05, 0.32), (sx * 0.2, -0.05, 0.45), 0.07, st)
        rd(r, (sx * 0.05, -0.2, 0.93), (sx * 0.1, -0.15, 1.05), 0.02, st, r2=0.005)
        plate(E(r, sx * 0.15, 0.15, 0.7, rz=sx * -30), [(0, 0), (sx * 0.25, 0.35), (sx * 0.4, 0.2), (sx * 0.35, 0.0), (sx * 0.4, -0.2)], 0.03, m=st)
        bl(r, 0.022, sx * 0.05, -0.24, 0.87, m=gm((1.0, 0.25, 0.1), 3))
    bx(r, 0.1, 0.06, 0.04, y=-0.25, z=0.79, m=st, bev=0.01)


@prop('stone_altar', 'Stone altar', 'fantasy', 'altar stone temple offering carved sacrificial', 'fantasy ancient horror', turn=-12, elev=14,
      cat='fan:Stone altars;anc:Altars')
def b_stone_altar(r):
    st, dark = pm((0.4, 0.37, 0.32), 0, 0.85), pm((0.2, 0.18, 0.15), 0, 0.9)
    for k, (w, h) in enumerate(((1.5, 0.12), (1.35, 0.1))):
        bx(r, w, w * 0.6, h, z=k * 0.12, m=st, bev=0.015)
    bx(r, 1.1, 0.6, 0.65, z=0.22, m=st, bev=0.02)
    bx(r, 1.25, 0.72, 0.1, z=0.87, m=st, bev=0.02)
    for sx in (-1, 1):
        bx(r, 0.14, 0.02, 0.5, x=sx * 0.4, y=-0.305, z=0.28, m=dark, bev=0)
    for k in range(3):
        cy(E(r, -0.2 + k * 0.2, -0.305, 0.55, rx=90), 0.06, 0.01, m=dark)
    cy(r, 0.18, 0.06, z=0.97, m=BRASS(), r2=0.22, seg=24)
    cy(r, 0.16, 0.01, z=1.02, m=pm((0.3, 0.02, 0.02), 0, 0.3), seg=24)


@prop('reliquary', 'Reliquary', 'fantasy', 'reliquary relic gold box holy shrine casket jewels sacred', 'fantasy ancient', size=0.5, turn=-14, elev=12,
      cat='fan:Religious relics;anc:Religious objects')
def b_reliquary(r):
    gold, gem = GOLD(), glass((0.8, 0.05, 0.1), 0.8, (0.8, 0.05, 0.1), 0.6)
    bx(r, 0.4, 0.25, 0.05, m=gold, bev=0.01)
    bx(r, 0.34, 0.2, 0.22, z=0.05, m=gold, bev=0.01)
    pts = [(-0.18, 0), (0.18, 0), (0, 0.14)]
    plate(r, pts, 0.22, y=0.11, z=0.27, m=gold)
    for sx in (-1, 0, 1):
        bl(r, 0.022, sx * 0.1, -0.105, 0.16, m=gem)
    cy(r, 0.012, 0.12, z=0.41, m=gold)
    bc(r, 0.1, 0.012, 0.012, z=0.5, m=gold, bev=0)
    bl(r, 0.025, 0, 0, 0.55, m=glass((0.2, 0.4, 0.9), 0.8, (0.2, 0.4, 0.9), 0.6))


@prop('golden_idol', 'Golden idol', 'fantasy', 'idol golden statue artifact ancient treasure temple', 'fantasy ancient', size=0.5, turn=-10, elev=10,
      light=L('#ffd060', 1), cat='fan:Ancient artifacts;anc:Gold artifacts')
def b_golden_idol(r):
    gold, st = GOLD(), pm((0.4, 0.37, 0.32), 0, 0.85)
    M.flat(cy(r, 0.18, 0.3, m=st, seg=6, r2=0.14))
    bl(r, 0.1, 0, 0, 0.42, m=gold, s=(1, 0.8, 1.2))
    bl(r, 0.11, 0, 0, 0.6, m=gold, s=(1, 0.9, 1.05))
    for sx in (-1, 1):
        bl(r, 0.022, sx * 0.04, -0.09, 0.62, m=glass((0.1, 0.8, 0.3), 0.8, (0.1, 0.8, 0.3), 1.5))
        bl(r, 0.04, sx * 0.1, -0.04, 0.38, m=gold, s=(0.8, 1, 1.4))
        bl(r, 0.035, sx * 0.12, -0.02, 0.68, m=gold, s=(0.7, 0.6, 1.4))
    bx(r, 0.08, 0.02, 0.012, y=-0.1, z=0.55, m=pm((0.3, 0.2, 0.02), 0.8, 0.4), bev=0)


@prop('treasure_pile', 'Treasure pile', 'fantasy', 'treasure pile gold coins hoard goblets gems dragon loot', 'fantasy ancient', turn=-8, elev=20,
      light=L('#ffd060', 2), cat='fan:Treasure piles;fan:Gold coins;anc:Burial treasures')
def b_treasure_pile(r):
    gold = GOLD()
    coin = pm((0.95, 0.75, 0.25), 0.7, 0.35)
    rnd = random.Random(52)
    for k, (x, y, s) in enumerate(((0, 0, 0.42), (-0.32, 0.05, 0.3), (0.3, 0.08, 0.32), (0.05, -0.25, 0.28), (-0.15, 0.25, 0.28))):
        bl(r, s, x, y, 0.0, m=gold, s=(1.2, 1.0, 0.55))
    for k in range(110):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 1.0) ** 0.7
        x, y = math.cos(a) * d * 0.62, math.sin(a) * d * 0.48
        zz = 0.24 * max(0, 1 - d * d) ** 0.5 + 0.01
        c = E(r, x, y, zz, rx=rnd.uniform(-35, 35), ry=rnd.uniform(-35, 35))
        cy(c, 0.045, 0.01, m=coin, seg=10)
    for k, (x, y, c) in enumerate(((-0.25, -0.3, (0.85, 0.05, 0.1)), (0.15, -0.38, (0.1, 0.3, 0.95)), (0.38, -0.12, (0.1, 0.75, 0.2)), (-0.45, -0.08, (0.85, 0.05, 0.1)), (0.0, -0.2, (0.7, 0.2, 0.9)))):
        bl(r, 0.05, x, y, 0.1 + (k % 2) * 0.06, m=glass(c, 0.92, c, 0.5))
    cy(r, 0.07, 0.22, x=-0.15, y=0.05, z=0.24, m=gold, r2=0.1)
    cy(r, 0.025, 0.1, x=-0.15, y=0.05, z=0.16, m=gold)
    tb(r, 0.1, 0.12, 0.014, 0.09, x=0.18, y=-0.02, z=0.24, m=gold, seg=16)
    for k in range(5):
        a = R(k * 72)
        bl(r, 0.025, 0.18 + math.cos(a) * 0.11, -0.02 + math.sin(a) * 0.11, 0.34, m=glass((0.85, 0.05, 0.1), 0.92, (0.85, 0.05, 0.1), 0.4))
    bx(r, 0.32, 0.22, 0.16, x=0.35, y=0.28, z=0.0, m=pm((0.3, 0.15, 0.06), 0, 0.65), rot=(0, 0, 20), bev=0.01)
    sword(r, 0.4, -0.1, 0.2, 0.8, ry=70)


@prop('gold_coins', 'Gold coins', 'loot', 'gold coins money treasure pile currency', 'fantasy ancient survival', size=0.5, turn=0, elev=24, solid=False,
      cat='loot:Coins;fan:Gold coins')
def b_gold_coins(r):
    gold = GOLD()
    rnd = random.Random(53)
    for k, (x, y, n) in enumerate(((-0.1, 0.02, 6), (0.09, -0.03, 4), (0.0, 0.12, 8))):
        for j in range(n):
            cy(r, 0.035, 0.009, x=x + rnd.uniform(-0.004, 0.004), y=y + rnd.uniform(-0.004, 0.004), z=j * 0.009, m=gold, seg=14)
    for k in range(9):
        c = E(r, rnd.uniform(-0.22, 0.22), rnd.uniform(-0.2, 0.0), 0.004, rx=rnd.uniform(-10, 10))
        cy(c, 0.035, 0.009, m=gold, seg=14)


@prop('gemstones', 'Gemstones', 'loot', 'gems gemstones jewels rubies emeralds sapphires treasure', 'fantasy ancient survival', size=0.5, turn=0, elev=32, solid=False,
      cat='loot:Gemstones;fan:Gemstones')
def b_gemstones(r):
    rnd = random.Random(54)
    cols = [(0.85, 0.04, 0.1), (0.05, 0.65, 0.2), (0.1, 0.3, 0.95), (0.7, 0.2, 0.9), (0.95, 0.8, 0.15)]
    cy(r, 0.2, 0.012, m=CLOTH((0.05, 0.05, 0.1)), seg=24)
    bag = pm((0.4, 0.24, 0.1), 0, 0.8)
    bl(r, 0.09, 0.08, 0.1, 0.07, m=bag, s=(1.0, 0.9, 0.85))
    cy(r, 0.04, 0.05, x=0.08, y=0.1, z=0.13, m=bag, r2=0.06)
    tor(r, 0.045, 0.008, 0.08, 0.1, 0.14, m=pm((0.75, 0.6, 0.2), 0, 0.6), seg=16)
    spots = [(-0.1, -0.06, 0), (-0.02, -0.1, 0), (0.07, -0.08, 0), (-0.13, 0.04, 0), (-0.05, 0.0, 0),
             (0.02, -0.03, 0), (-0.08, -0.03, 0.04), (0.0, 0.07, 0), (0.12, -0.0, 0)]
    for k, (x, y, z) in enumerate(spots):
        c = cols[k % 5]
        s = rnd.uniform(0.045, 0.06)
        e = E(r, x, y, 0.012 + z, rz=rnd.uniform(0, 60))
        M.flat(cy(e, s * 0.55, s * 0.5, m=glass(c, 0.92, c, 0.5), seg=6, r2=s))
        M.flat(cy(e, s, s * 0.35, z=s * 0.5, m=glass(c, 0.92, c, 0.5), seg=6, r2=s * 0.6))


@prop('urn_ancient', 'Ancient urn', 'fantasy', 'urn ancient pottery vase clay decorated jar', 'fantasy ancient horror', size=0.5, turn=0, elev=10,
      cat='fan:Ancient urns;anc:Urns;anc:Pottery')
def b_urn_ancient(r):
    clay, dark = pm((0.45, 0.2, 0.08), 0, 0.7), pm((0.08, 0.05, 0.03), 0, 0.7)
    cy(r, 0.1, 0.05, m=clay, seg=24)
    cy(r, 0.08, 0.06, z=0.05, m=clay, r2=0.12, seg=24)
    bl(r, 0.2, 0, 0, 0.3, m=clay, s=(1, 1, 1.2))
    cy(r, 0.08, 0.15, z=0.5, m=clay, r2=0.07, seg=24)
    tor(r, 0.09, 0.02, 0, 0, 0.65, m=clay, seg=24)
    for z, rr in ((0.24, 0.198), (0.36, 0.198)):
        tor(r, rr, 0.008, 0, 0, z, m=dark, seg=32)
    for k in range(8):
        a = R(k * 45)
        bl(r, 0.018, math.cos(a) * 0.198, math.sin(a) * 0.198, 0.3, m=dark)
    for sx in (-1, 1):
        tor(r, 0.05, 0.012, sx * 0.13, 0, 0.5, m=clay, rot=(90, 0, 0), seg=16)


@prop('ritual_objects', 'Ritual objects', 'fantasy', 'ritual dagger bowl skull candles bones occult ceremony', 'fantasy horror ancient', size=0.5, turn=-10, elev=26, solid=False,
      light=L('#ffb060', 1, True), cat='fan:Ritual objects;anc:Ritual equipment')
def b_ritual_objects(r):
    bone = pm((0.6, 0.55, 0.42), 0, 0.6)
    bx(r, 0.5, 0.4, 0.004, m=CLOTH((0.3, 0.02, 0.03)), bev=0)
    bl(r, 0.07, -0.1, 0.06, 0.07, m=bone, s=(1, 1.15, 0.95))
    for sx in (-1, 1):
        bl(r, 0.018, -0.1 + sx * 0.03, -0.01, 0.08, m=BLACK())
    candle(r, -0.1, 0.06, 0.14, 0.06, 0.018)
    cy(r, 0.08, 0.04, x=0.12, y=0.08, m=BRASS(), r2=0.09, seg=20)
    cy(r, 0.07, 0.004, x=0.12, y=0.08, z=0.035, m=pm((0.3, 0.02, 0.02), 0, 0.3), seg=20)
    d = E(r, 0.08, -0.12, 0.01, rz=30)
    bx(d, 0.16, 0.03, 0.006, x=0.06, m=pm((0.6, 0.62, 0.65), 0.95, 0.2), bev=0)
    bx(d, 0.02, 0.07, 0.015, m=BRASS(), bev=0)
    cx(d, 0.012, 0.08, x=-0.05, m=pm((0.2, 0.1, 0.05), 0, 0.7))
    for k in range(3):
        candle(r, -0.2 + k * 0.2, -0.17, 0.004, 0.05 + k * 0.02, 0.016)


@prop('trophy_head', 'Mounted antlers', 'fantasy', 'trophy antlers stag head mounted wall hunting lodge', 'fantasy survival horror', mount='wall', size=0.5,
      cat='fan:Animal trophies;loot:Trophies')
def b_trophy_head(r):
    wood, fur, horn = WOOD_D(), pm((0.3, 0.18, 0.08), 0, 0.9), pm((0.55, 0.48, 0.35), 0, 0.6)
    pts = [(-0.14, 0.18), (0.14, 0.18), (0.18, 0.0), (0.1, -0.2), (-0.1, -0.2), (-0.18, 0.0)]
    plate(r, pts, 0.04, y=0.0, m=wood)
    bl(r, 0.09, 0, -0.1, 0.0, m=fur, s=(1, 1.1, 1.2))
    bl(r, 0.06, 0, -0.22, -0.05, m=fur, s=(0.9, 1.4, 0.9))
    bl(r, 0.025, 0, -0.3, -0.06, m=BLACK())
    for sx in (-1, 1):
        bl(r, 0.014, sx * 0.05, -0.2, 0.02, m=BLACK())
        bl(r, 0.035, sx * 0.08, -0.1, 0.1, m=fur, s=(1.4, 0.5, 0.8))
        a, b = (sx * 0.04, -0.12, 0.08), (sx * 0.15, -0.14, 0.25)
        c = (sx * 0.22, -0.12, 0.42)
        rd(r, a, b, 0.014, horn)
        rd(r, b, c, 0.012, horn, r2=0.006)
        rd(r, b, (sx * 0.24, -0.2, 0.28), 0.01, horn, r2=0.004)
        rd(r, (sx * 0.19, -0.13, 0.35), (sx * 0.14, -0.18, 0.46), 0.009, horn, r2=0.004)


@prop('anvil', 'Anvil', 'fantasy', 'anvil blacksmith iron forge smithy hammer', 'fantasy ancient survival urban', size=0.5, turn=-24, elev=14,
      cat='fan:Anvils')
def b_anvil(r):
    iron, wood = IRON(), WOOD_D()
    cy(r, 0.18, 0.35, m=wood, seg=18)
    bx(r, 0.2, 0.15, 0.08, z=0.35, m=iron, bev=0.01)
    bx(r, 0.12, 0.1, 0.08, z=0.43, m=iron, bev=0.01)
    bx(r, 0.3, 0.13, 0.07, x=0.02, z=0.51, m=iron, bev=0.01)
    e = E(r, -0.13, 0, 0.545, ry=90)
    cy(e, 0.035, 0.16, m=iron, r2=0.002, seg=12)
    h = E(r, 0.1, -0.05, 0.58, rz=30)
    cx(h, 0.012, 0.28, x=0.1, m=wood)
    bx(h, 0.04, 0.06, 0.04, x=-0.04, m=iron, bev=0.006)


@prop('forge', 'Blacksmith forge', 'fantasy', 'forge blacksmith fire coals bellows smithy hearth', 'fantasy ancient survival', turn=-18, elev=16,
      light=L('#ff8030', 3, True), cat='fan:Forges', fit=True)
def b_forge(r):
    st = pm((0.3, 0.28, 0.26), 0, 0.9)
    bx(r, 1.2, 0.9, 0.75, m=st, bev=0.02)
    bx(r, 0.8, 0.6, 0.06, z=0.75, m=pm((0.08, 0.06, 0.05), 0, 0.9), bev=0)
    rnd = random.Random(55)
    for k in range(25):
        bl(r, rnd.uniform(0.04, 0.07), rnd.uniform(-0.3, 0.3), rnd.uniform(-0.2, 0.2), 0.8, m=gm((1.0, rnd.uniform(0.25, 0.5), 0.05), rnd.uniform(2, 6)))
    for k in range(3):
        bl(r, 0.07 - k * 0.015, rnd.uniform(-0.1, 0.1), 0, 0.88 + k * 0.08, m=gm((1.0, 0.6, 0.15), 6), s=(1, 1, 1.8))
    bx(r, 0.9, 0.6, 0.1, y=0.15, z=1.55, m=st, bev=0.02)
    M.flat(cy(E(r, 0, 0.15, 1.05, rz=45), 0.62, 0.5, m=st, r2=0.25, seg=4))
    bx(r, 0.32, 0.32, 0.5, y=0.15, z=1.55, m=st, bev=0.02)
    b = E(r, 0.75, 0.0, 0.5, ry=-15)
    bx(b, 0.4, 0.3, 0.12, m=pm((0.25, 0.12, 0.05), 0, 0.7), bev=0.04)
    rd(b, (-0.2, 0, 0.06), (-0.4, 0, 0.06), 0.03, pm((0.4, 0.3, 0.1), 0.8, 0.4))
    rd(b, (0.2, 0, 0.1), (0.4, 0, 0.2), 0.02, WOOD_D())
    for sx in (-1, 1):
        rd(r, (0.6 + sx * 0.1, 0, 0), (0.75 + sx * 0.1, 0, 0.45), 0.025, WOOD_D())
    lamp_light(r, 0, -0.3, 1.0, 0.8, (1.0, 0.5, 0.2))


@prop('mine_cart', 'Mine cart', 'fantasy', 'mine cart minecart ore rail mining wagon coal', 'fantasy survival urban', turn=-26, elev=16,
      cat='fan:Mine carts')
def b_mine_cart(r):
    iron, wood = IRON(), WOOD_OLD()
    for sx in (-1, 1):
        rd(r, (-0.9, sx * 0.3, 0.03), (0.9, sx * 0.3, 0.03), 0.025, iron, seg=6)
    for k in range(5):
        bx(r, 0.12, 0.85, 0.04, x=-0.8 + k * 0.4, m=wood)
    for sx in (-1, 1):
        for sy in (-1, 1):
            wheel(r, sx * 0.3, sy * 0.3, 0.14, 0.11, 0.04, axis='Y', hub=iron)
    e = E(r, 0, 0, 0.2, rz=45)
    M.flat(cy(e, 0.48, 0.5, m=pm((0.3, 0.18, 0.1), 0.5, 0.6), r2=0.62, seg=4))
    tor(e, 0.62, 0.02, 0, 0, 0.5, m=iron, seg=4)
    rnd = random.Random(56)
    for k in range(10):
        M.rock(r, (rnd.uniform(0.08, 0.14),) * 3, (rnd.uniform(-0.25, 0.25), rnd.uniform(-0.2, 0.2), 0.58), (0, 0, rnd.uniform(0, 90)), pm((0.15, 0.14, 0.13), 0.2, 0.7) if k % 3 else pm((0.6, 0.45, 0.1), 0.8, 0.4), seed=60 + k)


@prop('hand_cart', 'Wooden hand cart', 'fantasy', 'cart wooden hand cart wheelbarrow two-wheel farm market', 'fantasy ancient survival', turn=-30, elev=16,
      cat='fan:Wooden carts;anc:Carts')
def b_hand_cart(r):
    wood, dark = WOOD_OLD(), WOOD_D()
    for sy in (-1, 1):
        e = E(r, 0, sy * 0.5, 0.4)
        tor(e, 0.38, 0.035, 0, 0, 0, m=dark, rot=(90, 0, 0), seg=24)
        cx(e, 0.07, 0.1, m=dark, axis='Y')
        for k in range(8):
            a = R(k * 45)
            rd(e, (0, 0, 0), (math.cos(a) * 0.37, 0, math.sin(a) * 0.37), 0.018, wood)
    cx(r, 0.03, 1.1, z=0.4, m=IRON(), axis='Y')
    bx(r, 1.1, 0.85, 0.05, x=0.05, z=0.45, m=wood)
    for sy in (-1, 1):
        bx(r, 1.1, 0.04, 0.3, x=0.05, y=sy * 0.42, z=0.5, m=wood)
    bx(r, 0.04, 0.85, 0.3, x=-0.5, z=0.5, m=wood)
    for sy in (-1, 1):
        rd(r, (0.55, sy * 0.3, 0.47), (1.25, sy * 0.25, 0.25), 0.025, dark)
    rd(r, (-0.45, 0, 0.47), (-0.5, 0, 0.0), 0.03, dark)
    for k in range(3):
        bl(r, 0.18, -0.2 + k * 0.25, -0.1 + (k % 2) * 0.2, 0.62, m=CLOTH((0.45, 0.38, 0.22)), s=(1.2, 0.9, 0.7))


@prop('runestone', 'Rune stone', 'fantasy', 'runestone standing stone runes carved glowing ancient megalith', 'fantasy ancient prehistoric', turn=-8, elev=8,
      light=L('#60b0ff', 1), cat='fan:Rune stones')
def b_runestone(r):
    st = pm((0.32, 0.32, 0.3), 0, 0.9)
    pts = [(-0.3, 0), (0.32, 0), (0.36, 0.7), (0.28, 1.35), (0.1, 1.6), (-0.12, 1.55), (-0.3, 1.25), (-0.36, 0.6)]
    pl = plate(r, pts, 0.28, y=0.14, m=st)
    M.bevel(pl, 0.04)
    rnd = random.Random(57)
    g = gm((0.45, 0.75, 1.0), 4)
    for row in range(6):
        z = 0.3 + row * 0.2
        x = -0.2
        for k in range(4):
            gx = x + k * 0.13
            kind = rnd.randint(0, 3)
            bc(r, 0.014, 0.01, 0.12, x=gx, y=-0.145, z=z, m=g, bev=0)
            if kind == 0:
                bc(r, 0.06, 0.01, 0.014, x=gx + 0.03, y=-0.145, z=z + 0.04, m=g, rot=(0, -40, 0), bev=0)
            elif kind == 1:
                bc(r, 0.06, 0.01, 0.014, x=gx + 0.025, y=-0.145, z=z, m=g, rot=(0, 40, 0), bev=0)
            elif kind == 2:
                bc(r, 0.014, 0.01, 0.12, x=gx + 0.05, y=-0.145, z=z, m=g, bev=0)
                bc(r, 0.06, 0.01, 0.014, x=gx + 0.025, y=-0.145, z=z + 0.02, m=g, rot=(0, 35, 0), bev=0)
    bl(r, 0.35, 0, -0.05, 0.02, m=pm((0.15, 0.25, 0.08), 0, 0.95), s=(1.3, 1, 0.08))


@prop('tapestry', 'Tapestry', 'fantasy', 'tapestry woven wall hanging castle scene cloth', 'fantasy ancient horror', mount='wall',
      cat='fan:Tapestries')
def b_tapestry(r):
    rd(r, (-0.62, -0.05, 0.62), (0.62, -0.05, 0.62), 0.02, WOOD_D())
    base = CLOTH((0.35, 0.22, 0.1))
    plate(r, [(-0.55, 0.6), (0.55, 0.6), (0.55, -0.6), (-0.55, -0.6)], 0.012, y=-0.03, m=base)
    plate(r, [(-0.5, 0.55), (0.5, 0.55), (0.5, -0.55), (-0.5, -0.55)], 0.004, y=-0.042, m=CLOTH((0.08, 0.15, 0.25)))
    plate(r, [(-0.5, -0.55), (0.5, -0.55), (0.5, -0.25), (0.2, -0.18), (-0.2, -0.28), (-0.5, -0.2)], 0.004, y=-0.046, m=CLOTH((0.12, 0.25, 0.08)))
    plate(r, [(-0.3, -0.28), (-0.3, 0.1), (-0.22, 0.1), (-0.22, 0.2), (-0.14, 0.2), (-0.14, 0.1), (-0.06, 0.1), (-0.06, 0.2), (0.02, 0.2), (0.02, 0.1), (0.1, 0.1), (0.1, -0.24)], 0.004, y=-0.05, m=CLOTH((0.4, 0.38, 0.32)))
    plate(r, [(-0.15, -0.24), (-0.15, -0.08), (-0.05, -0.08), (-0.05, -0.24)], 0.004, y=-0.054, m=CLOTH((0.1, 0.06, 0.03)))
    cx(r, 0.08, 0.004, x=0.3, y=-0.05, z=0.35, m=CLOTH((0.7, 0.55, 0.15)), axis='Y', seg=20)
    for k in range(12):
        x = -0.5 + k * 0.09
        bx(r, 0.02, 0.01, 0.1, x=x, y=-0.035, z=-0.7, m=CLOTH((0.6, 0.45, 0.1)), bev=0)
    plate(r, [(-0.55, 0.6), (0.55, 0.6), (0.55, 0.52), (-0.55, 0.52)], 0.004, y=-0.046, m=CLOTH((0.45, 0.06, 0.05)))


@prop('inn_sign', 'Hanging inn sign', 'fantasy', 'inn sign tavern hanging bracket shop signboard wooden', 'fantasy ancient urban', mount='wall',
      cat='fan:Heraldic signs')
def b_inn_sign(r):
    iron, wood = IRON(), pm((0.3, 0.15, 0.06), 0, 0.65)
    bc(r, 0.12, 0.03, 0.2, x=-0.4, y=-0.015, z=0.4, m=iron, bev=0.006)
    rd(r, (-0.4, -0.02, 0.42), (0.45, -0.02, 0.42), 0.018, iron)
    rd(r, (-0.4, -0.02, 0.32), (0.0, -0.02, 0.42), 0.012, iron)
    bend(r, (0.42, -0.02, 0.5), 0.07, 0.01, iron, 'XZ', 270, 450, 6)
    for x in (-0.25, 0.3):
        rd(r, (x, -0.02, 0.42), (x, -0.02, 0.3), 0.006, iron)
    e = E(r, 0.025, -0.02, 0.3)
    bc(e, 0.65, 0.04, 0.5, z=-0.25, m=wood, bev=0.01)
    bc(e, 0.6, 0.01, 0.45, y=-0.022, z=-0.25, m=pm((0.08, 0.15, 0.08), 0, 0.7), bev=0)
    bc(e, 0.6, 0.012, 0.03, y=-0.025, z=-0.04, m=pm((0.6, 0.45, 0.1), 0.6, 0.4), bev=0)
    cy(E(e, -0.0, -0.03, -0.25, rx=90), 0.11, 0.008, m=pm((0.6, 0.45, 0.1), 0.6, 0.4), seg=24)
    plate(e, [(-0.06, -0.33), (0.06, -0.33), (0.06, -0.2), (0.1, -0.2), (0.1, -0.16), (-0.1, -0.16), (-0.1, -0.2), (-0.06, -0.2)], 0.006, y=-0.032, m=pm((0.35, 0.2, 0.05), 0, 0.6))


@prop('grain_barrel', 'Barrel of grain', 'fantasy', 'barrel grain wheat sack farm storage food open', 'fantasy ancient survival', size=0.5, turn=-10, elev=26,
      cat='fan:Barrels of grain')
def b_grain_barrel(r):
    barrel(r, lid=False)
    cy(r, 0.235, 0.01, z=0.8, m=pm((0.65, 0.5, 0.22), 0, 0.9), seg=24)
    bl(r, 0.2, 0, 0, 0.8, m=pm((0.65, 0.5, 0.22), 0, 0.9), s=(1.1, 1.1, 0.35))
    rd(r, (0.08, -0.05, 0.82), (0.18, 0.05, 1.05), 0.015, WOOD_L())


@prop('basket_apples', 'Basket of apples', 'fantasy', 'basket wicker apples fruit food market', 'fantasy ancient survival urban', size=0.5, turn=-10, elev=26, solid=False,
      cat='fan:Baskets')
def b_basket_apples(r):
    wick = pm((0.45, 0.3, 0.12), 0, 0.85)
    tb(r, 0.16, 0.2, 0.015, 0.2, m=wick, seg=24)
    cy(r, 0.16, 0.01, m=wick, seg=24)
    for k in range(4):
        tor(r, 0.165 + k * 0.011, 0.008, 0, 0, 0.03 + k * 0.05, m=pm((0.35, 0.22, 0.08), 0, 0.85), seg=24)
    tor(r, 0.2, 0.014, 0, 0, 0.2, m=pm((0.35, 0.22, 0.08), 0, 0.85), seg=24)
    rnd = random.Random(58)
    for k in range(9):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.12)
        bl(r, 0.05, math.cos(a) * d, math.sin(a) * d, 0.18 + rnd.uniform(0, 0.05), m=pm(((0.6, 0.05, 0.03), (0.5, 0.45, 0.05))[k % 4 == 0], 0, 0.4))


@prop('market_stall', 'Market stall', 'fantasy', 'market stall vendor canopy produce crates medieval bazaar', 'fantasy ancient urban survival', tiles=2, size=2.0, turn=-16, elev=14,
      cat='fan:Market stalls')
def b_market_stall(r):
    wood, cloth1, cloth2 = WOOD_OLD(), CLOTH((0.5, 0.06, 0.04)), CLOTH((0.65, 0.6, 0.45))
    W, D = 2.0, 1.0
    for sx in (-1, 1):
        for sy in (-1, 1):
            cy(r, 0.04, 2.1 if sy > 0 else 1.75, x=sx * W / 2, y=sy * D / 2, m=wood, seg=8)
    bx(r, W, D * 0.8, 0.85, y=-0.05, m=wood, bev=0.01)
    bx(r, W + 0.1, D * 0.85, 0.05, y=-0.05, z=0.85, m=WOOD_L(), bev=0.01)
    ang = math.degrees(math.atan2(0.35, D))
    for k in range(8):
        e = E(r, -W / 2 + (k + 0.5) * W / 8, 0, 1.93, rx=-ang)
        bc(e, W / 8 + 0.002, D + 0.3, 0.02, m=cloth1 if k % 2 else cloth2, bev=0)
    for k in range(8):
        plate(r, [(-W / 2 + k * W / 8, 0.0), (-W / 2 + (k + 1) * W / 8, 0.0), (-W / 2 + (k + 0.5) * W / 8, -0.18)], 0.01, y=-(D + 0.3) / 2 - 0.0, z=1.93 - math.sin(R(ang)) * (D + 0.3) / 2, m=cloth1 if k % 2 else cloth2)
    rnd = random.Random(59)
    for k in range(3):
        x = -0.65 + k * 0.65
        bx(r, 0.55, 0.45, 0.14, x=x, y=-0.1, z=0.9, m=WOOD_L(), bev=0.006)
        c = ((0.6, 0.05, 0.03), (0.6, 0.45, 0.05), (0.15, 0.4, 0.08))[k]
        for j in range(12):
            bl(r, 0.055, x + rnd.uniform(-0.2, 0.2), -0.1 + rnd.uniform(-0.15, 0.15), 1.06 + rnd.uniform(0, 0.06), m=pm(c, 0, 0.45))
    barrel(r, -0.8, -0.75, 0, 0.22, 0.7)
    bx(r, 0.45, 0.35, 0.3, x=0.7, y=-0.75, m=WOOD_L(), rot=(0, 0, 10), bev=0.006)


@prop('hay_bales', 'Hay bales', 'fantasy', 'hay bales straw farm barn stack', 'fantasy survival ancient urban horror', turn=-18, elev=14,
      cat='fan:Hay bales')
def b_hay_bales(r):
    hay, string = pm((0.62, 0.5, 0.2), 0, 0.95), pm((0.35, 0.25, 0.12), 0, 0.9)
    for k, (x, y, z, rz) in enumerate(((-0.4, 0.05, 0, 0), (0.4, 0.0, 0, 6), (0.0, 0.08, 0.42, -8))):
        e = E(r, x, y, z, rz=rz)
        bx(e, 0.8, 0.5, 0.42, m=hay, bev=0.04)
        for sx in (-1, 1):
            bx(e, 0.02, 0.51, 0.43, x=sx * 0.2, m=string, bev=0.004)
        rnd = random.Random(70 + k)
        for j in range(12):
            rd(e, (rnd.uniform(-0.38, 0.38), -0.25, rnd.uniform(0.05, 0.4)), (rnd.uniform(-0.38, 0.38), -0.27, rnd.uniform(0.05, 0.4)), 0.005, pm((0.7, 0.6, 0.3), 0, 0.9), seg=4)
    for j in range(15):
        rnd = random.Random(80 + j)
        bx(r, 0.12, 0.008, 0.008, x=rnd.uniform(-0.8, 0.8), y=rnd.uniform(-0.6, -0.3), m=hay, rot=(0, 0, rnd.uniform(0, 180)), bev=0)


@prop('well', 'Stone well', 'fantasy', 'well stone water bucket rope roof village', 'fantasy ancient survival horror', turn=-16, elev=14,
      cat='fan:Wells', fit=True)
def b_well(r):
    st, wood = pm((0.38, 0.36, 0.33), 0, 0.85), WOOD_OLD()
    tb(r, 0.62, 0.62, 0.15, 0.75, m=st, seg=20)
    cy(r, 0.48, 0.01, z=0.5, m=pm((0.02, 0.03, 0.04), 0, 0.2), seg=20)
    rnd = random.Random(61)
    for row in range(4):
        for k in range(12):
            a = (k + 0.5 * (row % 2)) * math.tau / 12
            bc(r, 0.3, 0.015, 0.012, x=math.cos(a) * 0.625, y=math.sin(a) * 0.625, z=0.18 * (row + 1), m=pm((0.22, 0.21, 0.19), 0, 0.9), rot=(0, 0, math.degrees(a) + 90), bev=0)
    tor(r, 0.55, 0.08, 0, 0, 0.77, m=st, seg=20)
    for sx in (-1, 1):
        bx(r, 0.1, 0.1, 1.4, x=sx * 0.55, z=0.6, m=wood, bev=0.006)
    cx(r, 0.05, 1.2, z=1.6, m=wood)
    rd(r, (0.6, 0, 1.6), (0.7, -0.15, 1.6), 0.015, IRON())
    rd(r, (0.7, -0.15, 1.6), (0.7, -0.15, 1.45), 0.015, IRON())
    cx(r, 0.065, 0.3, z=1.6, m=pm((0.4, 0.35, 0.25), 0, 0.9))
    rd(r, (0, 0, 1.55), (0, 0, 1.0), 0.006, pm((0.45, 0.38, 0.25), 0, 0.9), seg=4)
    tb(r, 0.11, 0.12, 0.012, 0.18, z=0.82, m=WOOD_L(), seg=16)
    rd(r, (-0.11, 0, 1.0), (0.11, 0, 1.0), 0.006, IRON())
    ang = 32
    for sx in (-1, 1):
        e = E(r, sx * 0.38, 0, 2.05 - 0.0, ry=sx * ang)
        bc(e, 0.95, 1.2, 0.04, m=pm((0.25, 0.14, 0.06), 0, 0.8), bev=0.006)


@prop('water_trough', 'Water trough', 'fantasy', 'water trough horse animal farm wooden stone', 'fantasy ancient survival urban', turn=-22, elev=20,
      cat='fan:Water troughs')
def b_water_trough(r):
    wood = WOOD_OLD()
    L_, W, H = 1.7, 0.55, 0.5
    for sx in (-1, 1):
        bx(r, 0.12, W + 0.1, 0.15, x=sx * (L_ / 2 - 0.2), m=WOOD_D())
    bx(r, L_, W, 0.04, z=0.15, m=wood)
    for sy in (-1, 1):
        bx(r, L_, 0.05, H - 0.15, y=sy * (W / 2 - 0.025), z=0.15, m=wood, bev=0.006)
    for sx in (-1, 1):
        bx(r, 0.05, W, H - 0.15, x=sx * (L_ / 2 - 0.025), z=0.15, m=wood, bev=0.006)
        bx(r, 0.04, W + 0.02, 0.06, x=sx * (L_ / 2 - 0.2), z=0.25, m=IRON(), bev=0.004)
    bx(r, L_ - 0.1, W - 0.1, 0.01, z=H - 0.1, m=glass((0.2, 0.3, 0.3), 0.75), bev=0)


# --------------------------------------------------------------------- ancient and Bronze Age

def CLAY():
    return pm((0.48, 0.24, 0.1), 0, 0.75)


def BRONZE():
    return pm((0.45, 0.28, 0.1), 0.85, 0.4)


def SAND_ST():
    return pm((0.55, 0.47, 0.33), 0, 0.85)


def tablet(p, x, y, z, w=0.14, h=0.2, rx=0, rz=0, seed=1):
    e = E(p, x, y, z, rx=rx, rz=rz)
    bx(e, w, 0.035, h, m=pm((0.5, 0.38, 0.22), 0, 0.85), bev=0.01)
    rnd = random.Random(seed)
    for row in range(int(h / 0.03)):
        xx = -w / 2 + 0.02
        while xx < w / 2 - 0.025:
            ln = rnd.uniform(0.008, 0.02)
            bx(e, ln, 0.004, 0.006, x=xx + ln / 2, y=-0.019, z=h - 0.025 - row * 0.03, m=pm((0.25, 0.17, 0.09), 0, 0.9), rot=(0, rnd.choice((0, 30, -30)), 0), bev=0)
            xx += ln + 0.008
    return e


@prop('clay_tablets', 'Clay tablets', 'ancient', 'clay tablets cuneiform writing records ancient archive', 'ancient fantasy', size=0.5, turn=-12, elev=16, solid=False,
      cat='anc:Clay tablets;anc:Cuneiform tablets')
def b_clay_tablets(r):
    tablet(r, -0.12, 0.05, 0, rx=-12, seed=1)
    tablet(r, 0.08, 0.08, 0, 0.12, 0.17, rx=-8, rz=10, seed=2)
    for k in range(3):
        e = E(r, 0.12 - k * 0.02, -0.12, k * 0.036, rz=k * 12 - 10)
        bx(e, 0.13, 0.18, 0.035, m=pm((0.52, 0.4, 0.24), 0, 0.85), bev=0.01)
    bx(r, 0.06, 0.04, 0.02, x=-0.2, y=-0.15, m=pm((0.4, 0.3, 0.18), 0, 0.85), bev=0.008)


@prop('papyrus_table', 'Papyrus on a low table', 'ancient', 'papyrus scrolls sheets writing low table scribe', 'ancient fantasy', turn=-12, elev=24,
      cat='anc:Papyrus;anc:Writing tools')
def b_papyrus_table(r):
    wood, pap = pm((0.35, 0.2, 0.08), 0, 0.6), pm((0.72, 0.62, 0.4), 0, 0.85)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.06, 0.06, 0.38, x=sx * 0.45, y=sy * 0.22, m=wood, bev=0.006)
    bx(r, 1.05, 0.55, 0.04, z=0.38, m=wood, bev=0.01)
    bx(r, 0.5, 0.32, 0.004, x=-0.1, z=0.42, m=pap, rot=(0, 0, 4), bev=0)
    rnd = random.Random(5)
    for k in range(6):
        bx(r, 0.36, 0.008, 0.002, x=-0.12, y=-0.1 + k * 0.04, z=0.424, m=pm((0.15, 0.1, 0.06), 0, 0.9), rot=(0, 0, 4), bev=0)
    for k in range(2):
        cx(r, 0.025, 0.32, x=-0.37 + k * 0.53, y=0.0, z=0.445, m=pap, axis='Y')
    for k in range(3):
        cx(r, 0.022, 0.3, x=0.3 + k * 0.05, y=0.05, z=0.44 + (k == 1) * 0.04, m=pap, axis='Y')
    cy(r, 0.035, 0.05, x=0.38, y=-0.18, z=0.42, m=CLAY())
    rd(r, (0.38, -0.18, 0.44), (0.42, -0.1, 0.56), 0.005, pm((0.45, 0.4, 0.2)))
    bx(r, 0.12, 0.25, 0.012, x=0.2, y=-0.16, z=0.42, m=pm((0.3, 0.15, 0.05), 0, 0.6), rot=(0, 0, -20), bev=0.004)


@prop('pottery_group', 'Clay pots', 'ancient', 'pottery pots clay bowls jugs ancient storage kitchen', 'ancient fantasy survival', size=0.5, turn=0, elev=16, solid=False,
      cat='anc:Pottery')
def b_pottery_group(r):
    clay, dark = CLAY(), pm((0.12, 0.06, 0.03), 0, 0.8)
    bl(r, 0.13, -0.12, 0.06, 0.12, m=clay, s=(1, 1, 0.95))
    cy(r, 0.06, 0.1, x=-0.12, y=0.06, z=0.22, m=clay, r2=0.05)
    tor(r, 0.055, 0.012, -0.12, 0.06, 0.32, m=clay, seg=20)
    tor(r, 0.128, 0.006, -0.12, 0.06, 0.12, m=dark, seg=24)
    cy(r, 0.07, 0.08, x=0.15, y=0.05, m=clay, r2=0.12)
    tor(r, 0.12, 0.01, 0.15, 0.05, 0.08, m=clay, seg=24)
    bl(r, 0.07, 0.08, -0.14, 0.07, m=pm((0.55, 0.32, 0.15), 0, 0.75))
    cy(r, 0.025, 0.06, x=0.08, y=-0.14, z=0.13, m=pm((0.55, 0.32, 0.15), 0, 0.75))
    tor(r, 0.04, 0.01, 0.13, -0.14, 0.12, m=pm((0.55, 0.32, 0.15), 0, 0.75), rot=(90, 0, 0), seg=16)


@prop('amphorae', 'Amphorae', 'ancient', 'amphorae amphora jars wine oil rack trade storage pointed', 'ancient fantasy', turn=-14, elev=12,
      cat='anc:Amphorae;anc:Trade goods')
def b_amphorae(r):
    wood = pm((0.35, 0.2, 0.08), 0, 0.6)
    for sx in (-1, 1):
        bx(r, 0.06, 0.4, 0.06, x=sx * 0.6, z=0.35, m=wood)
        bx(r, 0.06, 0.06, 0.6, x=sx * 0.6, m=wood)
    bx(r, 1.26, 0.06, 0.06, y=-0.17, z=0.35, m=wood)
    bx(r, 1.26, 0.06, 0.06, y=0.17, z=0.35, m=wood)
    for k in range(4):
        x = -0.45 + k * 0.3
        e = E(r, x, 0, 0.02, rx=(k % 2) * 6)
        cy(e, 0.02, 0.12, m=CLAY(), r2=0.08)
        bl(e, 0.13, 0, 0, 0.36, m=CLAY() if k % 2 else pm((0.55, 0.3, 0.14), 0, 0.75), s=(1, 1, 1.9))
        cy(e, 0.04, 0.2, z=0.55, m=CLAY())
        tor(e, 0.045, 0.012, 0, 0, 0.75, m=CLAY(), seg=16)
        for sx in (-1, 1):
            tor(e, 0.05, 0.013, sx * 0.07, 0, 0.66, m=CLAY(), rot=(90, 0, 0), seg=14)
    for k in range(2):
        e = E(r, -0.15 + k * 0.4, -0.35, 0.13, rx=90, rz=20 - k * 40)
        bl(e, 0.12, 0, 0, 0, m=CLAY(), s=(1, 1, 1.9))
        cy(e, 0.04, 0.18, z=0.2, m=CLAY())


@prop('ceremonial_vessel', 'Bronze ceremonial vessel', 'ancient', 'bronze vessel ceremonial cauldron tripod ritual offering', 'ancient fantasy', size=0.5, turn=-10, elev=16,
      cat='anc:Ceremonial vessels')
def b_ceremonial_vessel(r):
    br = BRONZE()
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (math.cos(a) * 0.12, math.sin(a) * 0.12, 0.25), (math.cos(a) * 0.16, math.sin(a) * 0.16, 0.0), 0.022, br)
    bl(r, 0.2, 0, 0, 0.36, m=br, s=(1, 1, 0.7))
    cy(r, 0.19, 0.06, z=0.42, m=br, r2=0.2, seg=24)
    tor(r, 0.2, 0.015, 0, 0, 0.48, m=br, seg=24)
    for sx in (-1, 1):
        tor(r, 0.05, 0.012, sx * 0.17, 0, 0.53, m=br, rot=(0, 90 - sx * 10, 0), seg=16)
    for k in range(6):
        a = R(k * 60)
        bc(r, 0.04, 0.01, 0.05, x=math.cos(a) * 0.2, y=math.sin(a) * 0.2, z=0.33, m=pm((0.15, 0.3, 0.22), 0.6, 0.5), rot=(0, 0, k * 60 + 90), bev=0)
    cy(r, 0.18, 0.004, z=0.47, m=pm((0.05, 0.03, 0.02), 0, 0.4), seg=24)


@prop('jewelry', 'Jewellery', 'loot', 'jewellery jewelry necklace rings bracelet gold gems treasure', 'ancient fantasy', size=0.5, turn=0, elev=40, solid=False,
      cat='anc:Jewelry')
def b_jewelry(r):
    gold = GOLD()
    bx(r, 0.42, 0.3, 0.01, m=CLOTH((0.3, 0.04, 0.08)), bev=0)
    for k in range(16):
        a = R(200 + k * 9)
        bl(r, 0.012, math.cos(a) * 0.12, math.sin(a) * 0.08 + 0.05, 0.015, m=gold)
    bl(r, 0.025, math.cos(R(270)) * 0.12, math.sin(R(270)) * 0.08 + 0.02, 0.02, m=glass((0.1, 0.3, 0.9), 0.8, (0.1, 0.3, 0.9), 1.0))
    tor(r, 0.05, 0.012, -0.12, -0.08, 0.02, m=gold, seg=20)
    for k in range(2):
        tor(r, 0.022, 0.006, 0.1 + k * 0.05, -0.08, 0.012, m=gold, seg=14)
        bl(r, 0.012, 0.1 + k * 0.05, -0.1, 0.02, m=glass(((0.8, 0.05, 0.1), (0.1, 0.7, 0.2))[k], 0.8, ((0.8, 0.05, 0.1), (0.1, 0.7, 0.2))[k], 1.0))
    cy(r, 0.04, 0.004, x=0.14, y=0.08, z=0.01, m=gold, seg=16)


@prop('bronze_tools', 'Bronze tools', 'ancient', 'bronze tools axe sickle chisel adze hammer ancient workshop', 'ancient fantasy survival', size=0.5, turn=0, elev=40, solid=False,
      cat='anc:Bronze tools')
def b_bronze_tools(r):
    br, wood = BRONZE(), WOOD_L()
    bx(r, 0.45, 0.35, 0.01, m=pm((0.35, 0.3, 0.2), 0, 0.9), bev=0)
    a = E(r, -0.1, 0.05, 0.02, rz=20)
    cx(a, 0.014, 0.3, m=wood)
    slab(a, [(0.12, -0.02), (0.18, -0.06), (0.2, 0.06), (0.12, 0.02)], 0.02, x=0.0, z=-0.01, m=br)
    s = E(r, 0.1, 0.0, 0.015)
    cx(s, 0.014, 0.1, x=-0.05, m=wood)
    for k in range(8):
        aa = R(k * 20)
        rd(s, (math.cos(aa) * 0.08, math.sin(aa) * 0.08 + 0.0, 0), (math.cos(aa + R(20)) * 0.08, math.sin(aa + R(20)) * 0.08, 0), 0.008, br)
    for k in range(2):
        bx(r, 0.14, 0.018, 0.012, x=-0.05 + k * 0.1, y=-0.12, z=0.01, m=br, rot=(0, 0, k * 15), bev=0)


@prop('bronze_weapons', 'Bronze weapons rack', 'ancient', 'bronze weapons swords spears shield rack ancient armoury', 'ancient fantasy', turn=-14, elev=10,
      cat='anc:Bronze weapons')
def b_bronze_weapons(r):
    br, wood = BRONZE(), pm((0.35, 0.2, 0.08), 0, 0.6)
    for sx in (-1, 1):
        bx(r, 0.06, 0.35, 0.06, x=sx * 0.55, m=wood)
        bx(r, 0.06, 0.06, 1.4, x=sx * 0.55, m=wood)
    bx(r, 1.16, 0.06, 0.06, z=1.0, m=wood)
    bx(r, 1.16, 0.25, 0.06, z=0.15, m=wood)
    for k in range(2):
        e = E(r, -0.4 + k * 0.15, 0, 0.21)
        cy(e, 0.016, 1.6, m=WOOD_L())
        plate(e, [(-0.04, 0), (0.04, 0), (0.0, 0.25)], 0.012, y=0.006, z=1.6, m=br)
    for k in range(2):
        e = E(r, 0.0 + k * 0.15, -0.02, 0.21)
        plate(e, [(-0.02, 0.15), (0.02, 0.15), (0.035, 0.45), (0.025, 0.7), (0, 0.8), (-0.025, 0.7), (-0.035, 0.45)], 0.012, y=0.006, m=br)
        bx(e, 0.12, 0.03, 0.025, z=0.15, m=br, bev=0.004)
        cy(e, 0.016, 0.13, z=0.02, m=pm((0.25, 0.12, 0.05), 0, 0.7))
    cx(r, 0.3, 0.04, x=0.38, y=-0.06, z=0.55, m=br, axis='Y', seg=32)
    bl(r, 0.06, 0.38, -0.08, 0.55, m=br, s=(1, 0.5, 1))
    tor(r, 0.24, 0.012, 0.38, -0.085, 0.55, m=pm((0.25, 0.15, 0.06), 0.85, 0.4), rot=(90, 0, 0), seg=32)


@prop('bow_rack', 'Bows and quiver', 'ancient', 'bows quiver arrows archery rack hunting ancient', 'ancient fantasy prehistoric survival', turn=-10, elev=10,
      cat='anc:Bows')
def b_bow_rack(r):
    wood = pm((0.35, 0.2, 0.08), 0, 0.6)
    for sx in (-1, 1):
        bx(r, 0.05, 0.3, 0.05, x=sx * 0.45, m=wood)
        bx(r, 0.05, 0.05, 1.5, x=sx * 0.45, m=wood)
    bx(r, 0.95, 0.05, 0.05, z=1.2, m=wood)
    for k in range(3):
        e = E(r, -0.28 + k * 0.17, -0.02, 0.1)
        pts = [(0.0, 0.0), (0.05, 0.3), (0.06, 0.65), (0.05, 1.0), (0.0, 1.3)]
        for p1, p2 in zip(pts, pts[1:]):
            rd(e, (p1[0], 0, p1[1]), (p2[0], 0, p2[1]), 0.014, pm((0.3, 0.16, 0.06), 0, 0.5))
        rd(e, (0.0, 0, 0.0), (0.0, 0, 1.3), 0.003, pm((0.75, 0.72, 0.6)), seg=4)
    q = E(r, 0.28, -0.02, 0.1, ry=-8)
    cy(q, 0.07, 0.6, m=pm((0.3, 0.15, 0.06), 0, 0.75), r2=0.08)
    for k in range(7):
        a = k * math.tau / 7
        x, y = math.cos(a) * 0.04, math.sin(a) * 0.04
        rd(q, (x, y, 0.5), (x, y, 0.78), 0.006, WOOD_L())
        plate(q, [(x - 0.012, 0.74), (x + 0.012, 0.74), (x, 0.8)], 0.004, y=y, m=pm((0.75, 0.72, 0.65)))


@prop('chariot', 'Chariot', 'ancient', 'chariot war ancient two wheels bronze age vehicle', 'ancient fantasy', views=5, size=2.0, tiles=2, elev=16, fit=True,
      cat='anc:Chariots;veh:Chariot')
def b_chariot(r):
    wood, br = pm((0.35, 0.2, 0.08), 0, 0.6), BRONZE()
    for sx in (-1, 1):
        e = E(r, sx * 0.55, 0.1, 0.5)
        tor(e, 0.48, 0.04, 0, 0, 0, m=wood, rot=(0, 90, 0), seg=28)
        cx(e, 0.07, 0.14, m=br)
        for k in range(6):
            a = R(k * 60)
            rd(e, (0, 0, 0), (0, math.cos(a) * 0.47, math.sin(a) * 0.47), 0.016, wood)
    cx(r, 0.03, 1.25, y=0.1, z=0.5, m=wood)
    bx(r, 0.95, 0.65, 0.05, y=0.05, z=0.55, m=wood, bev=0.01)
    pts = [(-0.47, 0), (0.47, 0), (0.47, 0.45), (0.3, 0.55), (-0.3, 0.55), (-0.47, 0.45)]
    plate(r, pts, 0.03, y=-0.25, z=0.6, m=wood)
    plate(r, [(x * 0.92, z * 0.9 + 0.03) for x, z in pts], 0.006, y=-0.28, z=0.6, m=br)
    for sx in (-1, 1):
        plate(E(r, sx * 0.47, 0.05, 0.6, rz=90), [(-0.3, 0), (0.3, 0), (0.3, 0.3), (-0.3, 0.45)], 0.03, y=0.015, m=wood)
    rd(r, (0, -0.25, 0.6), (0, -1.45, 0.95), 0.035, wood)
    rd(r, (-0.45, -1.4, 0.95), (0.45, -1.4, 0.95), 0.03, wood)
    for sx in (-1, 1):
        tor(r, 0.1, 0.02, sx * 0.3, -1.4, 0.88, m=wood, rot=(90, 0, 0), seg=16)


@prop('ancient_chair', 'Carved chair', 'ancient', 'chair carved ancient royal seat furniture wood gold inlay', 'ancient fantasy', turn=-24, elev=12,
      cat='anc:Ancient furniture')
def b_ancient_chair(r):
    wood, gold = pm((0.28, 0.14, 0.05), 0, 0.5), GOLD()
    for sx in (-1, 1):
        for sy in (-1, 1):
            e = E(r, sx * 0.22, sy * 0.22, 0)
            cy(e, 0.035, 0.45, m=wood, r2=0.028)
            bl(e, 0.045, 0, -0.02, 0.03, m=gold, s=(1, 1.4, 0.7))
    bx(r, 0.55, 0.55, 0.05, z=0.45, m=wood, bev=0.01)
    bx(r, 0.5, 0.5, 0.03, z=0.5, m=CLOTH((0.15, 0.25, 0.45)), bev=0.01)
    b = E(r, 0, 0.25, 0.5, rx=-10)
    bx(b, 0.5, 0.05, 0.6, m=wood, bev=0.01)
    bx(b, 0.42, 0.01, 0.5, y=-0.03, z=0.05, m=gold, bev=0)
    bx(b, 0.34, 0.012, 0.42, y=-0.036, z=0.09, m=pm((0.1, 0.25, 0.5), 0.1, 0.5), bev=0)
    for sx in (-1, 1):
        bx(r, 0.05, 0.5, 0.22, x=sx * 0.27, z=0.5, m=wood, bev=0.01)
        bl(r, 0.04, sx * 0.27, -0.25, 0.72, m=gold)


@prop('mummy_case', 'Mummy in a case', 'ancient', 'mummy wrapped bandages coffin case tomb ancient undead', 'ancient horror fantasy', turn=-10, elev=8,
      cat='anc:Mummies')
def b_mummy_case(r):
    wood, gold, wrap = pm((0.3, 0.16, 0.06), 0, 0.6), GOLD(), pm((0.55, 0.5, 0.38), 0, 0.95)
    e = E(r, 0, 0.12, 0.0, rx=-8)
    pts = [(-0.28, 0.0), (0.28, 0.0), (0.3, 1.2), (0.34, 1.45), (0.25, 1.85), (0.0, 1.95), (-0.25, 1.85), (-0.34, 1.45), (-0.3, 1.2)]
    plate(e, pts, 0.3, y=0.15, m=wood)
    plate(e, [(x * 0.82, z * 0.95 + 0.04) for x, z in pts], 0.01, y=-0.15, m=pm((0.06, 0.03, 0.02), 0, 0.9))
    m_ = E(e, 0, -0.05, 0.05)
    for sx in (-1, 1):
        rd(m_, (sx * 0.08, 0, 0.0), (sx * 0.09, 0, 0.85), 0.075, wrap)
    bl(m_, 0.19, 0, 0, 1.15, m=wrap, s=(1.05, 0.6, 1.4))
    bl(m_, 0.11, 0, 0, 1.6, m=wrap, s=(0.9, 0.9, 1.15))
    for sx in (-1, 1):
        rd(m_, (sx * 0.2, 0, 1.4), (sx * 0.12, -0.08, 0.95), 0.05, wrap)
        bl(m_, 0.018, sx * 0.04, -0.09, 1.63, m=pm((0.05, 0.04, 0.03), 0, 0.9))
    for k in range(14):
        bc(m_, 0.24, 0.16, 0.012, z=0.1 + k * 0.1, m=pm((0.45, 0.4, 0.28), 0, 0.95), rot=(0, (k % 3 - 1) * 12, 0), bev=0)
    lid = E(r, 0.75, -0.1, 0.0, rz=-60)
    plate(lid, pts, 0.05, y=0.02, m=wood)
    plate(lid, [(-0.2, 1.45), (0.2, 1.45), (0.18, 1.8), (0.0, 1.9), (-0.18, 1.8)], 0.012, y=-0.03, m=gold)
    plate(lid, [(-0.25, 1.1), (0.25, 1.1), (0.25, 1.3), (-0.25, 1.3)], 0.012, y=-0.03, m=pm((0.1, 0.25, 0.5), 0.1, 0.5))


@prop('trade_goods', 'Trade goods', 'ancient', 'trade goods sacks bales cloth rolls spices market cargo', 'ancient fantasy survival', turn=-16, elev=16,
      cat='anc:Trade goods')
def b_trade_goods(r):
    sack = CLOTH((0.5, 0.42, 0.28))
    for k, (x, y) in enumerate(((-0.35, 0.05), (0.0, 0.1), (-0.15, -0.25))):
        bl(r, 0.25, x, y, 0.25, m=sack, s=(1, 0.85, 1.1))
        bl(r, 0.08, x, y, 0.55, m=sack, s=(1, 1, 0.8))
        tor(r, 0.06, 0.012, x, y, 0.5, m=pm((0.3, 0.2, 0.1), 0, 0.9), seg=14)
    for k, c in enumerate(((0.5, 0.06, 0.08), (0.08, 0.2, 0.5), (0.6, 0.45, 0.08))):
        cx(r, 0.08, 0.5, x=0.4, y=-0.15 + k * 0.17, z=0.08, m=CLOTH(c), axis='X')
    cx(r, 0.08, 0.5, x=0.4, y=-0.06, z=0.22, m=CLOTH((0.2, 0.4, 0.15)), axis='X')
    bx(r, 0.4, 0.3, 0.3, x=0.35, y=0.3, m=pm((0.35, 0.2, 0.08), 0, 0.65), rot=(0, 0, 10), bev=0.01)
    cy(r, 0.12, 0.06, x=0.15, y=-0.45, m=pm((0.6, 0.3, 0.05), 0, 0.9), seg=16)
    bl(r, 0.1, 0.15, -0.45, 0.06, m=pm((0.75, 0.35, 0.05), 0, 0.95), s=(1, 1, 0.5))


@prop('storage_jars', 'Storage jars', 'ancient', 'storage jars pithos big clay grain oil cellar', 'ancient fantasy', turn=-10, elev=12,
      cat='anc:Storage jars')
def b_storage_jars(r):
    for k, (x, y, s_) in enumerate(((-0.35, 0.1, 1.0), (0.3, 0.12, 0.9), (0.0, -0.25, 0.7))):
        e = E(r, x, y, 0, s=s_)
        clay = CLAY() if k % 2 == 0 else pm((0.55, 0.32, 0.15), 0, 0.75)
        cy(e, 0.12, 0.1, m=clay, r2=0.22)
        bl(e, 0.32, 0, 0, 0.5, m=clay, s=(1, 1, 1.25))
        cy(e, 0.16, 0.12, z=0.85, m=clay)
        tor(e, 0.17, 0.03, 0, 0, 0.97, m=clay, seg=24)
        for z in (0.35, 0.6):
            tor(e, 0.3 if z < 0.5 else 0.31, 0.02, 0, 0, z, m=clay, seg=28)
        for j in range(8):
            a = R(j * 45)
            bl(e, 0.025, math.cos(a) * 0.31, math.sin(a) * 0.31, 0.48, m=pm((0.15, 0.07, 0.03), 0, 0.8))


@prop('loom', 'Loom', 'ancient', 'loom weaving cloth textile frame warp weights ancient craft', 'ancient fantasy', turn=-12, elev=8,
      cat='anc:Looms')
def b_loom(r):
    wood = pm((0.35, 0.2, 0.08), 0, 0.6)
    for sx in (-1, 1):
        rd(r, (sx * 0.6, 0.2, 0.0), (sx * 0.6, 0.0, 1.85), 0.04, wood)
    rd(r, (-0.68, 0.0, 1.8), (0.68, 0.0, 1.8), 0.05, wood)
    rd(r, (-0.6, 0.05, 1.0), (0.6, 0.05, 1.0), 0.025, wood)
    cloth_ = CLOTH((0.55, 0.15, 0.1))
    plate(r, [(-0.52, 1.75), (0.52, 1.75), (0.52, 1.3), (-0.52, 1.3)], 0.01, y=0.0, m=cloth_)
    plate(r, [(-0.52, 1.5), (0.52, 1.5), (0.52, 1.44), (-0.52, 1.44)], 0.004, y=-0.012, m=CLOTH((0.8, 0.7, 0.3)))
    for k in range(24):
        x = -0.5 + k * (1.0 / 23)
        z1 = 0.35 + (k % 3) * 0.04
        rd(r, (x, 0.0, 1.3), (x, 0.06 if k % 2 else 0.0, z1), 0.004, pm((0.75, 0.7, 0.55)), seg=4)
        if k % 2 == 0:
            cy(r, 0.03, 0.06, x=x, y=0.03, z=z1 - 0.06, m=CLAY(), seg=8)


@prop('pottery_wheel', 'Potter\'s wheel', 'ancient', 'pottery wheel potter clay craft workshop spinning', 'ancient fantasy', size=0.5, turn=-20, elev=24,
      cat='anc:Pottery wheels')
def b_pottery_wheel(r):
    st, wood = pm((0.4, 0.38, 0.34), 0, 0.9), pm((0.35, 0.2, 0.08), 0, 0.6)
    cy(r, 0.22, 0.08, m=st, seg=24)
    cy(r, 0.03, 0.3, z=0.08, m=wood)
    cy(r, 0.2, 0.04, z=0.38, m=wood, seg=24)
    cy(r, 0.07, 0.06, z=0.42, m=CLAY(), r2=0.1)
    tb(r, 0.1, 0.09, 0.012, 0.09, z=0.48, m=CLAY())
    cy(r, 0.08, 0.15, x=0.3, y=0.0, m=pm((0.4, 0.25, 0.12), 0, 0.75), r2=0.07)


@prop('grinding_stone', 'Grinding stone', 'ancient', 'grinding stone quern millstone grain flour mortar', 'ancient prehistoric fantasy survival', size=0.5, turn=-20, elev=24,
      cat='anc:Grinding stones')
def b_grinding_stone(r):
    st = pm((0.38, 0.36, 0.33), 0, 0.9)
    cy(r, 0.25, 0.1, m=st, seg=24)
    cy(r, 0.22, 0.08, z=0.1, m=st, seg=24)
    cy(r, 0.04, 0.02, z=0.18, m=pm((0.15, 0.14, 0.13)), seg=12)
    rd(r, (0.15, 0, 0.18), (0.15, 0, 0.3), 0.018, WOOD_L())
    bl(r, 0.1, -0.3, 0.05, 0.04, m=pm((0.75, 0.7, 0.6), 0, 0.95), s=(1, 1, 0.4))
    bl(r, 0.12, 0.3, -0.05, 0.08, m=CLOTH((0.5, 0.42, 0.28)), s=(1, 0.9, 0.8))


@prop('grain_basket', 'Grain basket', 'ancient', 'grain basket wheat woven food harvest storage', 'ancient fantasy prehistoric survival', size=0.5, turn=0, elev=26, solid=False,
      cat='anc:Grain baskets')
def b_grain_basket(r):
    wick = pm((0.45, 0.32, 0.14), 0, 0.9)
    tb(r, 0.15, 0.2, 0.015, 0.25, m=wick, seg=24)
    cy(r, 0.15, 0.01, m=wick, seg=24)
    for k in range(5):
        tor(r, 0.155 + k * 0.01, 0.009, 0, 0, 0.03 + k * 0.05, m=pm((0.35, 0.24, 0.1), 0, 0.9), seg=24)
    cy(r, 0.19, 0.01, z=0.22, m=pm((0.7, 0.55, 0.25), 0, 0.95), seg=24)
    bl(r, 0.17, 0, 0, 0.22, m=pm((0.7, 0.55, 0.25), 0, 0.95), s=(1.1, 1.1, 0.3))
    for k in range(5):
        rd(r, (0.12, 0.02 * k, 0.1), (0.25, 0.03 * k - 0.05, 0.55), 0.006, pm((0.7, 0.55, 0.25), 0, 0.9))
        bl(r, 0.018, 0.25, 0.03 * k - 0.05, 0.57, m=pm((0.7, 0.55, 0.25), 0, 0.9), s=(1, 1, 2))


@prop('incense_burner', 'Incense burner', 'ancient', 'incense burner censer smoke temple bronze ritual', 'ancient fantasy horror', size=0.5, turn=0, elev=10, solid=False,
      light=L('#ffa050', 1, True), cat='anc:Incense burners', fit=True)
def b_incense_burner(r):
    br = BRONZE()
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (math.cos(a) * 0.08, math.sin(a) * 0.08, 0.3), (math.cos(a) * 0.15, math.sin(a) * 0.15, 0.0), 0.016, br)
    cy(r, 0.04, 0.35, z=0.0, m=br)
    cy(r, 0.12, 0.1, z=0.32, m=br, r2=0.15, seg=20)
    M.dome(r, 0.15, (0, 0, 0.42), (1, 1, 0.7), br, 'dome')
    for k in range(8):
        a = R(k * 45)
        bc(r, 0.02, 0.02, 0.02, x=math.cos(a) * 0.13, y=math.sin(a) * 0.13, z=0.47, m=gm((1.0, 0.5, 0.15), 4), bev=0)
    bl(r, 0.02, 0, 0, 0.55, m=br)


@prop('offering_table', 'Offering table', 'ancient', 'offering table altar food bread fruit bowls temple', 'ancient fantasy', turn=-12, elev=26,
      cat='anc:Offering tables')
def b_offering_table(r):
    st = SAND_ST()
    bx(r, 1.1, 0.6, 0.55, m=st, bev=0.02)
    bx(r, 1.2, 0.68, 0.06, z=0.55, m=st, bev=0.015)
    for k in range(3):
        bx(r, 0.25, 0.01, 0.3, x=-0.35 + k * 0.35, y=-0.305, z=0.12, m=pm((0.35, 0.28, 0.18), 0, 0.9), bev=0)
    z = 0.61
    cy(r, 0.12, 0.04, x=-0.35, y=0.0, z=z, m=CLAY(), r2=0.15)
    for k in range(5):
        bl(r, 0.045, -0.35 + math.cos(k) * 0.06, math.sin(k) * 0.06, z + 0.06, m=pm(((0.6, 0.05, 0.03), (0.5, 0.45, 0.05), (0.3, 0.05, 0.25))[k % 3], 0, 0.45))
    for k in range(2):
        bl(r, 0.09, 0.05 + k * 0.15, 0.05, z + 0.04, m=pm((0.6, 0.4, 0.15), 0, 0.85), s=(1.2, 0.8, 0.5))
    cy(r, 0.05, 0.15, x=0.38, y=0.05, z=z, m=CLAY(), r2=0.04)
    bl(r, 0.06, 0.38, 0.05, z + 0.12, m=CLAY())
    candle(r, 0.45, -0.2, z, 0.06, 0.02)
    for k in range(3):
        bl(r, 0.03, -0.1 + k * 0.12, -0.22, z + 0.02, m=pm((0.65, 0.55, 0.2), 0.2, 0.6), s=(1, 1, 0.6))


@prop('mask_wall', 'Ceremonial mask', 'ancient', 'mask ceremonial golden face ritual wall tribal funerary', 'ancient fantasy horror', size=0.5, mount='wall',
      cat='anc:Ceremonial masks')
def b_mask_wall(r):
    gold, dark = GOLD(), pm((0.04, 0.03, 0.02), 0, 0.8)
    bl(r, 0.18, 0, -0.04, 0.0, m=gold, s=(1, 0.35, 1.3))
    for sx in (-1, 1):
        bl(r, 0.04, sx * 0.07, -0.1, 0.06, m=dark, s=(1.3, 0.3, 0.7))
        bl(r, 0.035, sx * 0.19, -0.03, 0.05, m=gold, s=(0.5, 0.4, 1.4))
        plate(r, [(sx * 0.12, 0.22), (sx * 0.2, 0.32), (sx * 0.17, 0.18)], 0.02, y=-0.03, m=gold)
    bl(r, 0.03, 0, -0.12, -0.02, m=gold, s=(0.7, 0.8, 1.6))
    bc(r, 0.08, 0.01, 0.015, y=-0.1, z=-0.12, m=dark, bev=0)
    for k in range(5):
        bc(r, 0.04, 0.01, 0.012, x=-0.08 + k * 0.04, y=-0.105, z=0.17, m=glass((0.1, 0.35, 0.8), 0.8, (0.1, 0.35, 0.8), 0.8), bev=0)


@prop('cylinder_seals', 'Seals and stamps', 'ancient', 'seals cylinder seal stamps clay impressions signet ancient', 'ancient fantasy', size=0.5, turn=0, elev=34, solid=False,
      cat='anc:Seals')
def b_cylinder_seals(r):
    stone = pm((0.25, 0.3, 0.4), 0.1, 0.5)
    bx(r, 0.25, 0.15, 0.02, x=-0.05, y=0.05, m=pm((0.5, 0.38, 0.22), 0, 0.85), bev=0.008)
    for k in range(6):
        bx(r, 0.02, 0.006, 0.006, x=-0.14 + k * 0.035, y=0.05, z=0.02, m=pm((0.3, 0.2, 0.1), 0, 0.85), rot=(0, 0, k * 30), bev=0)
    for k, (x, y, c) in enumerate(((0.12, -0.08, (0.25, 0.3, 0.4)), (0.18, 0.05, (0.15, 0.12, 0.1)), (-0.1, -0.12, (0.45, 0.2, 0.12)))):
        cx(r, 0.022, 0.08, x=x, y=y, z=0.022, m=pm(c, 0.1, 0.5), axis='Y' if k % 2 else 'X')
    cy(r, 0.03, 0.05, x=0.0, y=-0.05, m=GOLD())
    cy(r, 0.02, 0.03, x=0.0, y=-0.05, z=0.05, m=GOLD())


@prop('balance_scale', 'Balance scale and weights', 'ancient', 'scale balance weights measuring trade merchant bronze', 'ancient fantasy', size=0.5, turn=0, elev=14, solid=False,
      cat='anc:Weights;anc:Measuring tools')
def b_balance_scale(r):
    br = BRONZE()
    bx(r, 0.3, 0.16, 0.03, m=WOOD_D(), bev=0.006)
    cy(r, 0.012, 0.5, z=0.03, m=br)
    rd(r, (-0.2, 0, 0.5), (0.2, 0, 0.48), 0.008, br)
    for sx, dz in ((-1, 0.0), (1, -0.03)):
        for k in range(3):
            a = R(k * 120)
            rd(r, (sx * 0.2, 0, 0.49 + dz / 2), (sx * 0.2 + math.cos(a) * 0.06, math.sin(a) * 0.06, 0.28 + dz), 0.002, br, seg=4)
        cy(r, 0.07, 0.015, x=sx * 0.2, z=0.27 + dz, m=br, r2=0.06)
    for k, s_ in enumerate((0.03, 0.022, 0.016, 0.012)):
        cy(r, s_, s_ * 1.2, x=-0.1 + k * 0.06, y=-0.12, m=br, r2=s_ * 0.8)


@prop('fishing_net', 'Fishing net', 'ancient', 'fishing net drying poles floats harbour fisherman rope', 'ancient fantasy survival', turn=-10, elev=8, solid=False,
      cat='anc:Fishing nets')
def b_fishing_net(r):
    wood, rope = WOOD_OLD(), pm((0.45, 0.4, 0.3), 0, 0.9)
    for x in (-0.75, 0.75):
        cy(r, 0.035, 1.6, x=x, m=wood)
    rd(r, (-0.75, 0, 1.5), (0.75, 0, 1.5), 0.012, rope)
    for k in range(8):
        x = -0.7 + k * 0.2
        rd(r, (x, 0, 1.5), (x + 0.04, -0.02, 0.45), 0.016, rope, seg=5)
    for j in range(6):
        z = 1.32 - j * 0.17
        pts = [(-0.7 + k * 0.2, 0, z - 0.04 * math.sin(k * 0.8 + j)) for k in range(8)]
        for p1, p2 in zip(pts, pts[1:]):
            rd(r, p1, p2, 0.016, rope, seg=5)
    for k in range(6):
        bl(r, 0.035, -0.6 + k * 0.24, -0.02, 1.45, m=pm((0.6, 0.35, 0.1), 0, 0.7), s=(1.2, 1, 0.8))
    for k in range(4):
        tor(r, 0.18 - k * 0.02, 0.012, 0.3, -0.35, 0.012 + k * 0.024, m=rope, seg=20)


@prop('anchor', 'Anchor', 'ancient', 'anchor ship iron stone harbour boat sea', 'ancient fantasy survival urban', turn=-20, elev=10,
      cat='anc:Anchors')
def b_anchor(r):
    iron = pm((0.12, 0.1, 0.09), 0.7, 0.6)
    e = E(r, 0, 0, 0.05, ry=12)
    cy(e, 0.04, 1.2, z=0.1, m=iron, seg=12)
    tor(e, 0.1, 0.025, 0, 0, 1.38, m=iron, rot=(90, 0, 0), seg=16)
    rd(e, (-0.32, 0, 1.12), (0.32, 0, 1.12), 0.035, iron)
    bend(e, (0, 0, 0.5), 0.42, 0.04, iron, 'XZ', 200, 340, 10)
    for sx in (-1, 1):
        plate(e, [(sx * 0.36, 0.33), (sx * 0.48, 0.48), (sx * 0.34, 0.45)], 0.04, y=0.02, m=iron)
    for k in range(6):
        tor(r, 0.05, 0.014, 0.3 + k * 0.07, -0.05, 0.03, m=iron, rot=(0, 0, (k % 2) * 90), seg=12)


@prop('ship_fittings', 'Oars and rope', 'ancient', 'oars rope coil ship fittings boat harbour dock steering oar', 'ancient fantasy survival', turn=-14, elev=16,
      cat='anc:Ship fittings')
def b_ship_fittings(r):
    wood, rope = pm((0.35, 0.22, 0.1), 0, 0.6), pm((0.5, 0.42, 0.28), 0, 0.9)
    for k in range(3):
        e = E(r, -0.6 + k * 0.08, 0.2, 0.0, ry=-18 + k * 3)
        cy(e, 0.025, 1.6, m=wood)
        bc(e, 0.14, 0.02, 0.45, z=0.25, m=wood, bev=0.01)
    for k in range(5):
        tor(r, 0.22 - k * 0.02, 0.025, 0.25, -0.1, 0.025 + k * 0.045, m=rope, seg=24)
    bl(r, 0.06, 0.25, -0.1, 0.2, m=rope)
    bx(r, 0.4, 0.3, 0.25, x=0.4, y=0.3, m=wood, bev=0.01)
    tor(r, 0.08, 0.02, 0.6, 0.3, 0.12, m=IRON(), rot=(0, 90, 0), seg=16)


@prop('ancient_instruments', 'Lyre and drum', 'ancient', 'lyre harp drum musical instruments ancient music', 'ancient fantasy', size=0.5, turn=-10, elev=12, solid=False,
      cat='anc:Ancient musical instruments')
def b_ancient_instruments(r):
    wood, skin = pm((0.4, 0.22, 0.08), 0, 0.5), pm((0.7, 0.6, 0.42), 0, 0.8)
    l = E(r, -0.12, 0.05, 0.0, rx=-12)
    bx(l, 0.22, 0.08, 0.14, m=wood, bev=0.03)
    for sx in (-1, 1):
        rd(l, (sx * 0.08, 0, 0.12), (sx * 0.14, 0, 0.42), 0.016, wood)
        rd(l, (sx * 0.14, 0, 0.42), (sx * 0.1, 0, 0.5), 0.014, wood)
    rd(l, (-0.12, 0, 0.47), (0.12, 0, 0.47), 0.014, wood)
    for k in range(6):
        rd(l, (-0.06 + k * 0.024, -0.045, 0.12), (-0.07 + k * 0.028, -0.01, 0.47), 0.002, pm((0.8, 0.75, 0.6)), seg=4)
    d = E(r, 0.17, -0.05, 0.0)
    cy(d, 0.11, 0.22, m=wood, r2=0.12, seg=20)
    cy(d, 0.122, 0.006, z=0.22, m=skin, seg=20)
    for k in range(10):
        a = R(k * 36)
        rd(d, (math.cos(a) * 0.112, math.sin(a) * 0.112, 0.02), (math.cos(a + 0.3) * 0.122, math.sin(a + 0.3) * 0.122, 0.21), 0.003, pm((0.3, 0.2, 0.1)), seg=4)


@prop('obelisk', 'Obelisk', 'ancient', 'obelisk stone monument pillar carved hieroglyphs tall', 'ancient fantasy', turn=-14, elev=8,
      cat='anc:Obelisks')
def b_obelisk(r):
    st = SAND_ST()
    bx(r, 0.75, 0.75, 0.2, m=st, bev=0.02)
    bx(r, 0.6, 0.6, 0.1, z=0.2, m=st, bev=0.01)
    M.flat(cy(E(r, rz=45), 0.3, 1.5, z=0.3, m=st, r2=0.21, seg=4))
    M.flat(cy(E(r, rz=45), 0.21, 0.2, z=1.8, m=GOLD(), r2=0.0, seg=4))
    for k in range(7):
        z = 0.45 + k * 0.18
        w = 0.22 - k * 0.012
        bc(r, w * 0.3, 0.01, 0.06, x=-w * 0.3, y=-0.21 + k * 0.0075 - 0.004, z=z, m=pm((0.32, 0.26, 0.17), 0, 0.9), rot=(-2.5, 0, 0), bev=0)
        bc(r, w * 0.2, 0.01, 0.03, x=w * 0.25, y=-0.21 + k * 0.0075 - 0.004, z=z + 0.015, m=pm((0.32, 0.26, 0.17), 0, 0.9), rot=(-2.5, 0, 0), bev=0)
        cy(E(r, w * 0.25, -0.21 + k * 0.0075 - 0.004, z - 0.02, rx=90), 0.012, 0.01, m=pm((0.32, 0.26, 0.17), 0, 0.9))


@prop('stele', 'Carved stele', 'ancient', 'stele stela stone slab carved inscription relief monument', 'ancient fantasy', turn=-10, elev=8,
      cat='anc:Stelae;anc:Stone reliefs')
def b_stele(r):
    st = pm((0.3, 0.29, 0.28), 0, 0.85)
    bx(r, 0.8, 0.45, 0.15, m=st, bev=0.02)
    pts = [(-0.3, 0), (0.3, 0), (0.3, 1.25)] + [(math.cos(R(a)) * 0.3, 1.25 + math.sin(R(a)) * 0.12) for a in range(10, 180, 20)] + [(-0.3, 1.25)]
    plate(r, pts, 0.18, y=0.09, z=0.15, m=st)
    dark = pm((0.12, 0.12, 0.11), 0, 0.9)
    cy(E(r, 0, -0.092, 1.28, rx=90), 0.08, 0.01, m=dark)
    for k in range(8):
        a = R(k * 45)
        bc(r, 0.06, 0.01, 0.012, x=math.cos(a) * 0.12, y=-0.093, z=1.28 + math.sin(a) * 0.12, m=dark, rot=(0, -k * 45, 0), bev=0)
    for row in range(7):
        rnd = random.Random(300 + row)
        x = -0.24
        while x < 0.22:
            w = rnd.uniform(0.02, 0.05)
            bc(r, w, 0.01, 0.045, x=x + w / 2, y=-0.093, z=1.02 - row * 0.11, m=dark, rot=(0, rnd.choice((0, 0, 20, -20)), 0), bev=0)
            x += w + 0.025


@prop('boundary_stone', 'Boundary stone', 'ancient', 'boundary stone marker milestone border carved short', 'ancient fantasy survival', size=0.5, turn=-14, elev=12,
      cat='anc:Boundary stones')
def b_boundary_stone(r):
    st = pm((0.42, 0.4, 0.36), 0, 0.85)
    pts = [(-0.14, 0), (0.14, 0), (0.15, 0.55), (0.1, 0.68), (0.0, 0.72), (-0.1, 0.68), (-0.15, 0.55)]
    pl = plate(r, pts, 0.18, y=0.09, m=st)
    M.bevel(pl, 0.02)
    dark = pm((0.15, 0.14, 0.12), 0, 0.9)
    bc(r, 0.18, 0.01, 0.016, y=-0.095, z=0.55, m=dark, bev=0)
    bc(r, 0.016, 0.01, 0.18, y=-0.095, z=0.44, m=dark, bev=0)
    for k in range(3):
        bc(r, 0.12 - k * 0.02, 0.01, 0.012, y=-0.095, z=0.25 - k * 0.05, m=dark, bev=0)
    bl(r, 0.2, 0, 0, 0.01, m=pm((0.15, 0.25, 0.08), 0, 0.95), s=(1.3, 1.1, 0.07))


# --------------------------------------------------------------------- nature, trees and plants

NMATS = {}


def nmat(c1, c2, scale=8.0, rough=0.85, detail=3.0, metal=0.0):
    """A material that mixes two colours with a noise pattern (bark, leaves, stone, sand)."""
    key = 'nm_%s_%s_%.1f_%.2f_%.1f_%.1f' % ('%.3f,%.3f,%.3f' % c1, '%.3f,%.3f,%.3f' % c2, scale, rough, detail, metal)
    if key in NMATS:
        return NMATS[key]
    m = M.mat(key, tuple(c1), metal, rough)
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nz = nt.nodes.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = scale
    nz.inputs['Detail'].default_value = detail
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = (*c1, 1)
    ramp.color_ramp.elements[1].position = 0.65
    ramp.color_ramp.elements[1].color = (*c2, 1)
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    nt.links.new(nz.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
    NMATS[key] = m
    return m


def BARK():
    return nmat((0.12, 0.08, 0.05), (0.24, 0.17, 0.1), 14)


def LEAF(c1=(0.06, 0.16, 0.04), c2=(0.16, 0.3, 0.07)):
    return nmat(c1, c2, 5)


def ROCKM():
    return nmat((0.22, 0.21, 0.2), (0.4, 0.39, 0.36), 6)


def clump(p, r_, x=0, y=0, z=0, s=(1, 1, 1), m=None, seed=1, rough=0.35, sub=2):
    """A lumpy, faceted ball (a bunch of leaves, a bush, a lump of snow or flesh)."""
    import bmesh
    from mathutils import noise as mnoise
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    off = Vector((seed * 1.37, seed * 2.11, seed * 0.73))
    for v in bm.verts:
        n = v.co.normalized()
        d = 1.0 + rough * mnoise.noise(v.co * 1.8 + off)
        v.co = Vector((n.x * d * r_ * s[0], n.y * d * r_ * s[1], n.z * d * r_ * s[2]))
    me = bpy.data.meshes.new('clump')
    bm.to_mesh(me)
    bm.free()
    return M.flat(M.link('clump', me, m, p, (x, y, z), (0, 0, 0)))


def limb(p, pts, r0, r1, m):
    """A tapering branch or trunk along a polyline of points."""
    n = len(pts) - 1
    for i in range(n):
        ra = r0 + (r1 - r0) * i / n
        rb = r0 + (r1 - r0) * (i + 1) / n
        rd(p, pts[i], pts[i + 1], ra, m, r2=rb, seg=10)
        if 0 < i:
            bl(p, ra, *pts[i], m=m)


def crown(p, cx_, cy_, cz, rx, rz, n, rmin, rmax, seed, m, ry=None, flat_=1.0):
    """Leaf clumps spread through an ellipsoid crown."""
    rnd = random.Random(seed)
    ry = ry or rx
    for k in range(n):
        a = rnd.uniform(0, math.tau)
        u = rnd.uniform(-1, 1)
        rr = rnd.uniform(0.35, 1.0)
        x = cx_ + math.cos(a) * math.sqrt(1 - u * u) * rr * rx
        y = cy_ + math.sin(a) * math.sqrt(1 - u * u) * rr * ry
        z = cz + u * rz * rr * flat_
        clump(p, rnd.uniform(rmin, rmax), x, y, z, s=(1, 1, 0.8), m=m, seed=seed * 31 + k)


def broadleaf(p, seed, H, cr, tr, bark, leaf, n=14, branches=4, crown_h=None, lean=0.0):
    rnd = random.Random(seed)
    top = H * 0.5
    limb(p, [(0, 0, 0), (lean * 0.3, 0, top * 0.5), (lean, 0, top)], tr, tr * 0.7, bark)
    for k in range(4):
        a = R(k * 90 + rnd.uniform(-20, 20))
        rd(p, (0, 0, 0.3), (math.cos(a) * tr * 2.2, math.sin(a) * tr * 2.2, 0.0), tr * 0.55, bark, r2=tr * 0.2)
    ch = crown_h or (H - top) * 0.55
    cz = H - ch
    for k in range(branches):
        a = R(k * 360 / branches + rnd.uniform(-25, 25))
        end = (lean + math.cos(a) * cr * 0.6, math.sin(a) * cr * 0.6, cz + rnd.uniform(-0.3, 0.4))
        mid = (lean + math.cos(a) * cr * 0.25, math.sin(a) * cr * 0.25, top + (cz - top) * 0.5)
        limb(p, [(lean, 0, top - 0.2), mid, end], tr * 0.55, tr * 0.2, bark)
    crown(p, lean, 0, cz, cr, ch, n, cr * 0.32, cr * 0.5, seed, leaf)


def TREE(pid, name, tags, packs, cat, size=3.0, turn=0, elev=8, notes=''):
    return prop(pid, name, 'trees', tags, packs, size=size, tiles=2, turn=turn, elev=elev, cat=cat, fit=True,
                notes=notes or 'A 128-pixel picture covering 3 map units (43 pixels per unit, coarser than most props) so a tree can stand about three walls tall.')


@TREE('tree_oak', 'Oak tree', 'tree oak broadleaf deciduous park forest green', 'survival urban fantasy horror', 'tree:Oak;urb:Trees')
def b_tree_oak(r):
    broadleaf(r, 101, 6.0, 2.5, 0.28, BARK(), LEAF(), n=22, branches=5)


@TREE('tree_maple', 'Maple tree (autumn)', 'tree maple autumn red orange leaves deciduous park', 'survival urban fantasy horror', 'tree:Maple;urb:Trees')
def b_tree_maple(r):
    broadleaf(r, 102, 5.8, 2.1, 0.22, BARK(), LEAF((0.45, 0.08, 0.02), (0.75, 0.3, 0.04)), n=20, branches=4)


@TREE('tree_beech', 'Beech tree', 'tree beech broadleaf smooth grey bark forest', 'survival fantasy horror', 'tree:Beech')
def b_tree_beech(r):
    broadleaf(r, 103, 6.1, 2.3, 0.24, nmat((0.22, 0.22, 0.2), (0.35, 0.34, 0.31), 10), LEAF((0.1, 0.2, 0.04), (0.22, 0.36, 0.08)), n=22, branches=4)


@TREE('tree_birch', 'Birch tree', 'tree birch white bark slender deciduous forest', 'survival fantasy horror urban', 'tree:Birch')
def b_tree_birch(r):
    white = nmat((0.62, 0.6, 0.55), (0.78, 0.76, 0.72), 10)
    rnd = random.Random(104)
    for k, (x, y, h, lean) in enumerate(((0, 0, 5.8, 0.15), (0.45, 0.2, 4.8, 0.5), (-0.35, -0.15, 5.2, -0.4))):
        limb(r, [(x, y, 0), (x + lean * 0.4, y, h * 0.5), (x + lean, y, h * 0.85)], 0.11, 0.05, white)
        for j in range(9):
            z = rnd.uniform(0.3, h * 0.7)
            t = z / (h * 0.85)
            bc(r, 0.08, 0.06, 0.03, x=x + lean * t * 0.9, y=y - 0.08, z=z, m=pm((0.04, 0.04, 0.04), 0, 0.8), rot=(0, rnd.uniform(-15, 15), 0), bev=0)
        crown(r, x + lean, y, h * 0.78, 1.0, 1.2, 8, 0.35, 0.55, 104 + k, LEAF((0.2, 0.32, 0.05), (0.42, 0.5, 0.1)))


@TREE('tree_willow', 'Weeping willow', 'tree willow weeping drooping river pond', 'survival fantasy horror', 'tree:Willow')
def b_tree_willow(r):
    bark, leaf = BARK(), LEAF((0.18, 0.3, 0.06), (0.35, 0.45, 0.12))
    limb(r, [(0, 0, 0), (0.15, 0, 1.4), (0.0, 0, 2.6)], 0.32, 0.2, bark)
    crown(r, 0, 0, 4.0, 1.7, 1.0, 12, 0.6, 0.9, 105, leaf, flat_=0.7)
    rnd = random.Random(106)
    for k in range(70):
        a = rnd.uniform(0, math.tau)
        rr = rnd.uniform(1.2, 2.5)
        x, y = math.cos(a) * rr, math.sin(a) * rr * 0.8
        z0 = 4.4 - (rr - 1.2) * 0.6
        ln = rnd.uniform(1.8, 3.2)
        bc(r, 0.16, 0.05, ln, x=x, y=y, z=max(0.6, z0 - ln / 2), m=leaf, rot=(rnd.uniform(-6, 6), rnd.uniform(-6, 6), math.degrees(a)), bev=0)


def conifer(p, seed, H, R0, layers, leaf, trunk_r=0.18, bare=0.6, snow=None, droop=0.55):
    rnd = random.Random(seed)
    cy(p, trunk_r, H * 0.95, m=BARK(), r2=trunk_r * 0.3, seg=10)
    z = bare
    for k in range(layers):
        t = k / max(1, layers - 1)
        rr = R0 * (1 - t * 0.85)
        h = (H - bare) / layers * 1.9
        e = E(p, 0, 0, z, rz=rnd.uniform(0, 60))
        M.flat(cy(e, rr, h * droop, m=leaf, r2=rr * 0.25, seg=9))
        M.flat(cy(e, rr * 0.25, h * (1 - droop) + 0.05, z=h * droop, m=leaf, r2=0.0, seg=9))
        if snow:
            M.flat(cy(e, rr * 0.8, h * 0.12, z=h * droop * 0.55, m=snow, r2=rr * 0.45, seg=9))
        z += (H - bare) / layers * 0.85


@TREE('tree_pine', 'Pine tree', 'tree pine conifer evergreen tall forest needles', 'survival fantasy horror military', 'tree:Pine')
def b_tree_pine(r):
    bark = nmat((0.25, 0.12, 0.06), (0.4, 0.22, 0.1), 12)
    limb(r, [(0, 0, 0), (0.1, 0, 2.5), (0.0, 0, 5.0)], 0.22, 0.08, bark)
    rnd = random.Random(107)
    leaf = LEAF((0.05, 0.13, 0.05), (0.12, 0.22, 0.08))
    for k in range(6):
        a = R(k * 60 + rnd.uniform(-20, 20))
        z = 3.4 + rnd.uniform(0, 1.6)
        end = (math.cos(a) * 1.2, math.sin(a) * 1.0, z + 0.3)
        rd(r, (0, 0, z - 0.4), end, 0.06, bark, r2=0.03)
        clump(r, rnd.uniform(0.55, 0.8), *end, s=(1.2, 1.2, 0.55), m=leaf, seed=200 + k)
    clump(r, 0.8, 0, 0, 5.4, s=(1.2, 1.2, 0.6), m=leaf, seed=210)


@TREE('tree_spruce', 'Spruce tree', 'tree spruce conifer evergreen christmas dark forest', 'survival fantasy horror military', 'tree:Spruce')
def b_tree_spruce(r):
    conifer(r, 108, 6.2, 1.8, 8, LEAF((0.03, 0.1, 0.05), (0.08, 0.18, 0.08)), bare=0.4)


@TREE('tree_fir', 'Fir tree', 'tree fir conifer evergreen blue green forest', 'survival fantasy horror military', 'tree:Fir')
def b_tree_fir(r):
    conifer(r, 109, 6.0, 1.6, 7, LEAF((0.04, 0.12, 0.1), (0.1, 0.2, 0.17)), bare=0.5, droop=0.6)


@TREE('tree_pine_snowy', 'Snowy pine', 'tree pine snow winter conifer evergreen frozen', 'survival fantasy horror military', 'tree:Spruce;tree:Fir;tree:Pine')
def b_tree_pine_snowy(r):
    conifer(r, 110, 6.0, 1.7, 7, LEAF((0.03, 0.1, 0.05), (0.08, 0.18, 0.08)), bare=0.4, snow=nmat((0.75, 0.78, 0.82), (0.9, 0.92, 0.95), 6))
    bl(r, 1.4, 0, 0, 0.0, m=nmat((0.75, 0.78, 0.82), (0.9, 0.92, 0.95), 6), s=(1, 1, 0.08))


@TREE('tree_cedar', 'Cedar tree', 'tree cedar conifer layered flat branches mountain', 'survival fantasy ancient', 'tree:Cedar')
def b_tree_cedar(r):
    bark, leaf = nmat((0.2, 0.12, 0.07), (0.32, 0.2, 0.12), 12), LEAF((0.06, 0.14, 0.08), (0.14, 0.25, 0.12))
    limb(r, [(0, 0, 0), (0.1, 0, 2.5), (0, 0, 5.4)], 0.34, 0.1, bark)
    rnd = random.Random(111)
    for k, (z, rr) in enumerate(((2.2, 2.4), (3.2, 2.0), (4.1, 1.5), (4.9, 1.0), (5.5, 0.6))):
        for j in range(3):
            a = R(j * 120 + k * 40)
            x, y = math.cos(a) * rr * 0.45, math.sin(a) * rr * 0.45
            rd(r, (0, 0, z - 0.2), (x, y, z), 0.07, bark, r2=0.04)
            clump(r, rr * 0.55, x, y, z + 0.1, s=(1.3, 1.3, 0.28), m=leaf, seed=300 + k * 3 + j)


@TREE('tree_redwood', 'Redwood tree', 'tree redwood giant tall conifer red bark forest', 'survival fantasy', 'tree:Redwood',
      notes='Shown about 6 m tall so it fits a 3-unit picture (43 pixels per unit); a real redwood is far taller.')
def b_tree_redwood(r):
    bark = nmat((0.3, 0.1, 0.05), (0.48, 0.2, 0.1), 16)
    cy(r, 0.55, 5.0, m=bark, r2=0.3, seg=14)
    for k in range(4):
        a = R(k * 90 + 20)
        rd(r, (0, 0, 0.5), (math.cos(a) * 0.95, math.sin(a) * 0.95, 0), 0.3, bark, r2=0.12)
    leaf = LEAF((0.04, 0.12, 0.05), (0.1, 0.2, 0.07))
    rnd = random.Random(112)
    for k in range(10):
        z = 2.8 + k * 0.33
        a = R(rnd.uniform(0, 360))
        rr = 1.3 - k * 0.09
        clump(r, rr * 0.55, math.cos(a) * rr * 0.5, math.sin(a) * rr * 0.5, z, s=(1.3, 1.3, 0.5), m=leaf, seed=320 + k)
    clump(r, 0.5, 0, 0, 6.1, s=(1, 1, 0.9), m=leaf, seed=335)


@TREE('tree_sequoia', 'Giant sequoia', 'tree sequoia giant huge trunk conifer red bark ancient', 'survival fantasy', 'tree:Giant sequoia',
      notes='Shown about 6 m tall with a very thick trunk, in a 3-unit picture (43 pixels per unit); a real giant sequoia is far taller.')
def b_tree_sequoia(r):
    bark = nmat((0.32, 0.1, 0.04), (0.5, 0.22, 0.1), 16)
    cy(r, 1.0, 4.6, m=bark, r2=0.55, seg=16)
    for k in range(6):
        a = R(k * 60 + 10)
        rd(r, (math.cos(a) * 0.6, math.sin(a) * 0.6, 0.8), (math.cos(a) * 1.5, math.sin(a) * 1.5, 0), 0.4, bark, r2=0.15)
    leaf = LEAF((0.05, 0.13, 0.05), (0.12, 0.22, 0.08))
    for k in range(9):
        a = R(k * 80)
        z = 3.6 + k * 0.28
        clump(r, 0.85 - k * 0.05, math.cos(a) * 0.8, math.sin(a) * 0.8, z, s=(1.4, 1.4, 0.55), m=leaf, seed=340 + k)
    clump(r, 0.6, 0, 0, 6.0, m=leaf, seed=350)


def frond(p, x, y, z, a, ln, w, droop, m, seed=1, ang0=30.0):
    """A palm or fern leaf: flat segments bending down along its length."""
    e = E(p, x, y, z, rz=a)
    pos = Vector((0, 0, 0))
    ang = ang0
    n = 6
    for i in range(n):
        seg_l = ln / n
        d = Vector((math.cos(R(ang)), 0, math.sin(R(ang))))
        mid = pos + d * seg_l / 2
        width = w * math.sin(math.pi * (i + 0.7) / (n + 0.4))
        bc(e, seg_l * 1.08, width, 0.015, x=mid.x, y=mid.y, z=mid.z, m=m, rot=(0, -ang, 0), bev=0)
        for sy in (-1, 1):
            bc(e, seg_l * 0.9, width * 0.5, 0.012, x=mid.x, y=sy * width * 0.45, z=mid.z - width * 0.12, m=m, rot=(sy * 25, -ang, 0), bev=0)
        pos = pos + d * seg_l
        ang -= droop


@TREE('tree_palm', 'Palm tree', 'tree palm tropical beach coconut island fronds', 'survival urban fantasy', 'tree:Palm;tree:Tropical vegetation')
def b_tree_palm(r):
    bark = nmat((0.3, 0.22, 0.12), (0.45, 0.35, 0.2), 10)
    pts = [(0, 0, 0)]
    for k in range(1, 9):
        t = k / 8
        pts.append((math.sin(t * 1.3) * 1.1, 0, t * 5.2))
    limb(r, pts, 0.22, 0.14, bark)
    for (x, y, z) in pts[1:]:
        tor(r, 0.17, 0.035, x, y, z - 0.25, m=pm((0.25, 0.18, 0.1), 0, 0.9), seg=12)
    tx, _, tz = pts[-1]
    leaf = LEAF((0.08, 0.22, 0.05), (0.2, 0.38, 0.08))
    for k in range(9):
        frond(r, tx, 0, tz, k * 40 + 10, 2.4, 0.45, 18 + (k % 3) * 4, leaf)
    for k in range(4):
        a = R(k * 90 + 45)
        bl(r, 0.13, tx + math.cos(a) * 0.18, math.sin(a) * 0.18, tz - 0.15, m=pm((0.25, 0.15, 0.05), 0, 0.6))


@TREE('tree_jungle', 'Jungle tree', 'tree jungle rainforest tropical buttress roots vines canopy', 'survival fantasy prehistoric military', 'tree:Jungle tree;tree:Tropical vegetation')
def b_tree_jungle(r):
    bark = nmat((0.2, 0.17, 0.12), (0.35, 0.32, 0.25), 12)
    cy(r, 0.4, 4.6, m=bark, r2=0.25, seg=12)
    for k in range(5):
        a = R(k * 72 + 15)
        plate(E(r, 0, 0, 0, rz=math.degrees(a) - 90), [(0.0, 0.0), (1.2, 0.0), (0.3, 0.7), (0.0, 2.0)], 0.12, y=0.06, m=bark)
    leaf = LEAF((0.04, 0.16, 0.05), (0.12, 0.32, 0.08))
    for k in range(5):
        a = R(k * 72 + 40)
        limb(r, [(0, 0, 4.2), (math.cos(a) * 1.2, math.sin(a) * 1.0, 4.9), (math.cos(a) * 2.0, math.sin(a) * 1.6, 5.1)], 0.16, 0.06, bark)
    crown(r, 0, 0, 5.2, 2.6, 0.6, 18, 0.6, 0.95, 113, leaf, flat_=0.8)
    rnd = random.Random(114)
    vine = pm((0.12, 0.2, 0.06), 0, 0.8)
    for k in range(12):
        x, y = rnd.uniform(-2.2, 2.2), rnd.uniform(-1.6, 1.6)
        rd(r, (x, y, 5.0), (x + rnd.uniform(-0.2, 0.2), y, rnd.uniform(1.0, 3.5)), 0.025, vine, seg=5)


@TREE('tree_baobab', 'Baobab tree', 'tree baobab savanna africa thick bottle trunk dry', 'survival fantasy prehistoric', 'tree:Baobab')
def b_tree_baobab(r):
    bark = nmat((0.4, 0.33, 0.27), (0.55, 0.48, 0.4), 8)
    cy(r, 1.0, 1.0, m=bark, r2=1.05, seg=16)
    cy(r, 1.05, 2.4, z=1.0, m=bark, r2=0.6, seg=16)
    cy(r, 0.6, 0.6, z=3.4, m=bark, r2=0.4, seg=16)
    rnd = random.Random(115)
    leaf = LEAF((0.15, 0.25, 0.06), (0.3, 0.38, 0.1))
    for k in range(7):
        a = R(k * 51)
        e1 = (math.cos(a) * 1.5, math.sin(a) * 1.1, 4.6 + rnd.uniform(-0.2, 0.4))
        limb(r, [(0, 0, 3.8), (math.cos(a) * 0.8, math.sin(a) * 0.6, 4.4), e1], 0.22, 0.06, bark)
        rd(r, e1, (e1[0] * 1.3, e1[1] * 1.3, e1[2] + 0.4), 0.05, bark, r2=0.02)
        clump(r, 0.5, e1[0] * 1.2, e1[1] * 1.2, e1[2] + 0.35, s=(1.3, 1.3, 0.5), m=leaf, seed=360 + k)


@TREE('tree_acacia', 'Acacia tree', 'tree acacia savanna umbrella flat canopy dry thorn', 'survival fantasy prehistoric', 'tree:Acacia')
def b_tree_acacia(r):
    bark = nmat((0.2, 0.14, 0.1), (0.32, 0.24, 0.17), 12)
    limb(r, [(0, 0, 0), (0.25, 0, 1.6), (0.9, 0, 3.4), (1.6, 0.2, 4.4)], 0.18, 0.08, bark)
    limb(r, [(0.25, 0, 1.6), (-0.4, 0.1, 3.2), (-1.4, -0.1, 4.3)], 0.13, 0.06, bark)
    limb(r, [(0.9, 0, 3.4), (0.4, 0.5, 4.3)], 0.09, 0.05, bark)
    leaf = LEAF((0.15, 0.22, 0.06), (0.28, 0.33, 0.1))
    rnd = random.Random(116)
    for k in range(16):
        a = rnd.uniform(0, math.tau)
        rr = rnd.uniform(0, 2.6)
        clump(r, rnd.uniform(0.6, 0.9), 0.1 + math.cos(a) * rr, math.sin(a) * rr * 0.6, 4.5 + rnd.uniform(-0.1, 0.25), s=(1.3, 1.3, 0.3), m=leaf, seed=380 + k)


@TREE('tree_mangrove', 'Mangrove tree', 'tree mangrove swamp roots water coast arching stilt', 'survival fantasy prehistoric', 'tree:Mangrove')
def b_tree_mangrove(r):
    bark = nmat((0.2, 0.16, 0.12), (0.32, 0.27, 0.2), 12)
    limb(r, [(0, 0, 1.2), (0.1, 0, 2.8), (0, 0, 3.8)], 0.22, 0.12, bark)
    rnd = random.Random(117)
    for k in range(9):
        a = R(k * 40 + rnd.uniform(-10, 10))
        rr = rnd.uniform(1.0, 1.8)
        h = rnd.uniform(1.0, 1.8)
        pts = [(math.cos(a) * rr * t, math.sin(a) * rr * t * 0.8, h * math.sin(math.pi * (0.5 + t * 0.5)) + (1 - t) * 0.2) for t in (0, 0.3, 0.6, 0.85, 1.0)]
        limb(r, pts, 0.09, 0.05, bark)
    crown(r, 0, 0, 4.4, 2.3, 0.9, 16, 0.55, 0.85, 118, LEAF((0.05, 0.16, 0.06), (0.12, 0.28, 0.1)))


@TREE('bamboo', 'Bamboo clump', 'bamboo canes grove asian tall green stalks', 'survival fantasy ancient military', 'tree:Bamboo', size=2.0,
      notes='Standard density: a 128-pixel picture covering 2 units.')
def b_bamboo(r):
    cane = nmat((0.3, 0.45, 0.12), (0.45, 0.55, 0.2), 6)
    node = pm((0.22, 0.3, 0.08), 0, 0.6)
    leaf = LEAF((0.12, 0.28, 0.06), (0.25, 0.4, 0.1))
    rnd = random.Random(119)
    for k in range(9):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.5)
        x, y = math.cos(a) * d, math.sin(a) * d
        h = rnd.uniform(3.2, 4.2)
        lean = rnd.uniform(-8, 8)
        e = E(r, x, y, 0, ry=lean, rx=rnd.uniform(-5, 5))
        cy(e, 0.045, h, m=cane, seg=10)
        for j in range(int(h / 0.35)):
            tor(e, 0.046, 0.01, 0, 0, 0.35 * (j + 1), m=node, seg=10, seg2=4)
        for j in range(5):
            z = h * 0.55 + j * h * 0.1
            aa = rnd.uniform(0, 360)
            bc(e, 0.45, 0.06, 0.01, x=math.cos(R(aa)) * 0.22, y=math.sin(R(aa)) * 0.22, z=z, m=leaf, rot=(0, 25, aa), bev=0)
            bc(e, 0.4, 0.05, 0.01, x=-math.cos(R(aa)) * 0.2, y=-math.sin(R(aa)) * 0.2, z=z + 0.1, m=leaf, rot=(0, -25, aa), bev=0)


@TREE('tree_ancient', 'Ancient tree', 'tree ancient huge gnarled old oak twisted roots enchanted', 'fantasy survival horror', 'tree:Ancient tree')
def b_tree_ancient(r):
    bark = nmat((0.14, 0.11, 0.08), (0.28, 0.23, 0.17), 10)
    rnd = random.Random(120)
    for k in range(5):
        a = R(k * 72)
        limb(r, [(math.cos(a) * 0.45, math.sin(a) * 0.45, 0), (math.cos(a + 0.6) * 0.35, math.sin(a + 0.6) * 0.35, 1.2), (math.cos(a + 1.2) * 0.3, math.sin(a + 1.2) * 0.3, 2.6)], 0.38, 0.25, bark)
        rd(r, (math.cos(a) * 0.6, math.sin(a) * 0.6, 0.5), (math.cos(a) * 1.7, math.sin(a) * 1.5, 0), 0.25, bark, r2=0.08)
    for k in range(6):
        a = R(k * 60 + 20)
        limb(r, [(0, 0, 2.5), (math.cos(a) * 1.1, math.sin(a) * 0.9, 3.4 + rnd.uniform(-0.2, 0.3)), (math.cos(a) * 2.2, math.sin(a) * 1.6, 3.8 + rnd.uniform(0, 0.6))], 0.28, 0.08, bark)
    crown(r, 0, 0, 4.6, 2.7, 1.0, 22, 0.6, 1.0, 121, LEAF((0.07, 0.15, 0.05), (0.18, 0.28, 0.08)))
    for k in range(4):
        bl(r, 0.18, rnd.uniform(-0.5, 0.5), -0.55, rnd.uniform(0.5, 2.2), m=pm((0.15, 0.25, 0.08), 0, 0.95), s=(1.4, 0.4, 1))


@TREE('tree_prehistoric', 'Prehistoric conifer', 'tree prehistoric araucaria monkey puzzle jurassic dinosaur conifer', 'prehistoric fantasy survival', 'tree:Ancient tree')
def b_tree_prehistoric(r):
    bark = nmat((0.25, 0.2, 0.15), (0.38, 0.32, 0.25), 12)
    cy(r, 0.25, 5.6, m=bark, r2=0.1, seg=12)
    leaf = LEAF((0.05, 0.15, 0.06), (0.12, 0.25, 0.08))
    for k, z in enumerate((3.4, 4.0, 4.6, 5.1, 5.5)):
        n = 6
        for j in range(n):
            a = R(j * 360 / n + k * 25)
            ln = 1.6 - k * 0.25
            end = (math.cos(a) * ln, math.sin(a) * ln, z + 0.35)
            rd(r, (0, 0, z), end, 0.05, bark)
            rd(r, end, (end[0] * 1.08, end[1] * 1.08, end[2] - 0.25), 0.04, bark)
            for t in (0.4, 0.7, 1.0):
                clump(r, 0.22, end[0] * t, end[1] * t, z + 0.35 * t + 0.05, s=(1.2, 1.2, 0.8), m=leaf, seed=400 + k * 10 + j)
    clump(r, 0.45, 0, 0, 5.8, m=leaf, seed=460)


@prop('fallen_tree', 'Fallen tree', 'trees', 'fallen tree log uprooted trunk roots forest storm', 'survival fantasy horror', size=3.0, tiles=2, turn=-20, elev=14, fit=True,
      cat='tree:Fallen tree;nat:Fallen trees')
def b_fallen_tree(r):
    bark = BARK()
    e = E(r, 0, 0, 0.35, ry=88, rz=0)
    cy(e, 0.36, 3.4, m=bark, r2=0.2, seg=12)
    for k in range(9):
        a = R(k * 40)
        rd(r, (-0.05, 0, 0.35), (-0.25, math.cos(a) * 0.9, 0.35 + math.sin(a) * 0.8), 0.07, bark, r2=0.02)
    cy(E(r, 0, 0, 0.35, ry=90), 0.36, 0.1, z=-0.05, m=pm((0.15, 0.1, 0.06), 0, 0.95), seg=12)
    bl(r, 0.6, -0.2, 0, 0.4, m=nmat((0.15, 0.1, 0.06), (0.25, 0.18, 0.1), 8), s=(0.3, 1.2, 1.1))
    for k, (x, a) in enumerate(((1.2, 40), (2.0, -35), (2.6, 60))):
        end = (x + 0.5, math.sin(R(a)) * 0.8, 0.35 + abs(math.cos(R(a))) * 0.7)
        rd(r, (x, 0, 0.4), end, 0.08, bark, r2=0.03)
    leaf = LEAF((0.08, 0.2, 0.06), (0.18, 0.32, 0.1))
    for k, (x, y, z) in enumerate(((2.9, 0.3, 0.7), (3.4, -0.3, 0.6), (2.3, -0.5, 0.75), (3.6, 0.4, 0.4))):
        clump(r, 0.38, x, y, z, s=(1.2, 1, 0.8), m=leaf, seed=1300 + k)


@prop('tree_stump', 'Tree stump', 'nature', 'stump tree cut wood rings forest', 'survival fantasy horror', size=1.0, turn=-15, elev=20,
      cat='nat:Stumps;tree:Stump')
def b_tree_stump(r):
    bark = BARK()
    cy(r, 0.4, 0.5, m=bark, r2=0.36, seg=14)
    for k in range(5):
        a = R(k * 72 + 10)
        rd(r, (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.15), (math.cos(a) * 0.65, math.sin(a) * 0.65, 0), 0.12, bark, r2=0.04)
    cy(r, 0.33, 0.012, z=0.5, m=pm((0.55, 0.4, 0.22), 0, 0.8), seg=14)
    for k in range(3):
        tor(r, 0.08 + k * 0.08, 0.006, 0, 0, 0.512, m=pm((0.4, 0.28, 0.14), 0, 0.8), seg=20)
    for k in range(3):
        mushroom(r, 0.3 + k * 0.08, -0.28, 0.0, 0.06 + k * 0.02, 0.04, pm((0.7, 0.65, 0.55)), pm((0.55, 0.3, 0.12), 0, 0.6))


@prop('log_fallen', 'Fallen log', 'nature', 'log fallen wood timber forest moss', 'survival fantasy horror', turn=-25, elev=16,
      cat='nat:Fallen logs')
def b_log_fallen(r):
    bark = BARK()
    cx(r, 0.24, 1.9, z=0.24, m=bark, seg=12)
    for sx in (-1, 1):
        cx(r, 0.22, 0.01, x=sx * 0.955, z=0.24, m=pm((0.55, 0.4, 0.22), 0, 0.8), seg=12)
        tor(r, 0.12, 0.006, sx * 0.96, 0, 0.24, m=pm((0.4, 0.28, 0.14), 0, 0.8), rot=(0, 90, 0), seg=16)
    clump(r, 0.25, -0.2, -0.05, 0.42, s=(2.0, 1.0, 0.3), m=LEAF((0.12, 0.25, 0.05), (0.22, 0.35, 0.08)), seed=470)
    rd(r, (0.4, 0, 0.35), (0.6, -0.4, 0.6), 0.04, bark, r2=0.02)


@prop('driftwood', 'Driftwood', 'nature', 'driftwood beach bleached wood log shore sea', 'survival fantasy', turn=-25, elev=18,
      cat='nat:Driftwood')
def b_driftwood(r):
    wood = nmat((0.42, 0.4, 0.36), (0.6, 0.58, 0.53), 12)
    limb(r, [(-0.9, 0.1, 0.12), (-0.2, 0.0, 0.14), (0.5, -0.1, 0.12), (0.9, 0.1, 0.18)], 0.13, 0.06, wood)
    rd(r, (-0.2, 0, 0.15), (-0.5, -0.4, 0.4), 0.05, wood, r2=0.02)
    rd(r, (0.5, -0.1, 0.12), (0.7, -0.4, 0.05), 0.05, wood, r2=0.02)
    for k in range(5):
        rd(r, (-0.95, 0.1, 0.12), (-1.0 - k * 0.04, 0.1 + math.cos(k) * 0.3, 0.1 + math.sin(k) * 0.25), 0.025, wood, r2=0.01)


@prop('branches_pile', 'Fallen branches', 'nature', 'branches sticks twigs pile forest deadwood kindling', 'survival fantasy horror', turn=-10, elev=22, solid=False,
      cat='nat:Branches')
def b_branches_pile(r):
    bark = BARK()
    rnd = random.Random(121)
    for k in range(14):
        a = rnd.uniform(0, math.pi)
        ln = rnd.uniform(0.6, 1.4)
        x, y = rnd.uniform(-0.3, 0.3), rnd.uniform(-0.25, 0.25)
        p1 = (x - math.cos(a) * ln / 2, y - math.sin(a) * ln / 2, rnd.uniform(0.03, 0.12))
        p2 = (x + math.cos(a) * ln / 2, y + math.sin(a) * ln / 2, rnd.uniform(0.03, 0.2))
        rd(r, p1, p2, rnd.uniform(0.02, 0.04), bark, r2=0.012)
        mid = ((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, (p1[2] + p2[2]) / 2)
        rd(r, mid, (mid[0] + rnd.uniform(-0.25, 0.25), mid[1] + rnd.uniform(-0.25, 0.25), mid[2] + 0.1), 0.012, bark, r2=0.005)
    for k in range(5):
        clump(r, 0.06, rnd.uniform(-0.4, 0.4), rnd.uniform(-0.3, 0.3), 0.05, s=(1.4, 1, 0.4), m=pm((0.4, 0.2, 0.05), 0, 0.9), seed=480 + k)


@prop('rocks_small', 'Rocks', 'nature', 'rocks stones cluster ground grey outdoor cave', 'survival fantasy prehistoric horror military urban', turn=0, elev=16,
      cat='nat:Rocks;nat:Stones')
def b_rocks_small(r):
    for k, (x, y, s_) in enumerate(((-0.25, 0.05, 0.3), (0.2, 0.1, 0.22), (0.05, -0.25, 0.16), (0.42, -0.2, 0.1), (-0.45, -0.25, 0.12))):
        M.rock(r, (s_, s_ * 0.9, s_ * 0.8), (x, y, 0), (0, 0, k * 37), ROCKM(), seed=490 + k)


@prop('cliff_face', 'Rock cliff', 'nature', 'cliff rock face crag outcrop mountain large boulder wall', 'survival fantasy prehistoric military', size=2.0, tiles=2, turn=-10, elev=10, fit=True,
      cat='nat:Cliffs')
def b_cliff_face(r):
    rm = nmat((0.25, 0.23, 0.21), (0.45, 0.42, 0.38), 4)
    M.rock(r, (1.6, 1.0, 2.2), (0, 0.2, 0), (0, 0, 10), rm, seed=500)
    M.rock(r, (1.0, 0.8, 1.4), (-1.1, -0.3, 0), (0, 0, 40), rm, seed=501)
    M.rock(r, (0.9, 0.7, 1.1), (1.2, -0.4, 0), (0, 0, -20), rm, seed=502)
    M.rock(r, (0.5, 0.4, 0.4), (0.3, -1.0, 0), (0, 0, 15), rm, seed=503)
    for k in range(5):
        clump(r, 0.3, -1.4 + k * 0.6, -0.6, 2.6 - abs(k - 2) * 0.6, s=(1.5, 1, 0.4), m=LEAF(), seed=505 + k)


@prop('rock_arch', 'Natural rock arch', 'nature', 'arch natural rock bridge formation desert canyon', 'survival fantasy prehistoric', size=2.0, tiles=2, turn=-15, elev=10, fit=True,
      cat='nat:Natural arches')
def b_rock_arch(r):
    rm = nmat((0.45, 0.28, 0.16), (0.62, 0.42, 0.26), 4)
    for sx in (-1, 1):
        M.rock(r, (0.6, 0.6, 1.9), (sx * 1.2, 0, 0), (0, 0, sx * 20), rm, seed=510 + sx)
    for k in range(7):
        t = k / 6
        x = -1.2 + t * 2.4
        z = 2.0 + math.sin(t * math.pi) * 0.9
        M.rock(r, (0.55, 0.5, 0.45), (x, 0, z), (0, 0, k * 30), rm, seed=520 + k)


@prop('stalagmites', 'Stalagmites', 'nature', 'stalagmites cave rock formation spikes underground', 'survival fantasy prehistoric horror', turn=0, elev=10,
      cat='nat:Stalagmites')
def b_stalagmites(r):
    rm = nmat((0.38, 0.33, 0.27), (0.55, 0.5, 0.42), 6)
    for k, (x, y, rr, h) in enumerate(((0, 0, 0.25, 1.6), (0.35, 0.15, 0.17, 1.0), (-0.3, 0.1, 0.15, 0.8), (0.15, -0.25, 0.1, 0.5), (-0.15, -0.3, 0.08, 0.35))):
        M.flat(cy(r, rr, h, x=x, y=y, m=rm, r2=0.015, seg=9))
        cy(r, rr * 1.3, 0.1, x=x, y=y, m=rm, r2=rr, seg=9)


@prop('stalactites', 'Stalactites', 'nature', 'stalactites cave ceiling hanging rock formation drip', 'survival fantasy prehistoric horror', mount='ceiling', solid=False,
      cat='nat:Stalactites')
def b_stalactites(r):
    rm = nmat((0.38, 0.33, 0.27), (0.55, 0.5, 0.42), 6)
    for k, (x, y, rr, h) in enumerate(((0, 0, 0.22, 1.3), (0.35, 0.1, 0.15, 0.8), (-0.32, 0.05, 0.14, 0.95), (0.15, -0.25, 0.1, 0.5), (-0.15, -0.3, 0.09, 0.6))):
        M.flat(cy(r, 0.015, h, x=x, y=y, z=-h, m=rm, r2=rr, seg=9))
    bl(r, 0.5, 0, 0, 0.0, m=rm, s=(1.1, 0.8, 0.12))


@prop('icicles', 'Icicles', 'nature', 'icicles ice frozen hanging winter ceiling cold', 'survival fantasy horror', mount='ceiling', solid=False,
      cat='nat:Icicles')
def b_icicles(r):
    ice = glass((0.7, 0.85, 1.0), 0.55, (0.5, 0.7, 0.9), 0.3)
    bc(r, 1.4, 0.2, 0.08, z=-0.04, m=nmat((0.78, 0.82, 0.88), (0.92, 0.95, 0.98), 6), bev=0.03)
    rnd = random.Random(530)
    for k in range(14):
        x = -0.65 + k * 0.1 + rnd.uniform(-0.02, 0.02)
        h = rnd.uniform(0.15, 0.7)
        cy(r, 0.004, h, x=x, y=-0.04, z=-0.08 - h, m=ice, r2=rnd.uniform(0.025, 0.045), seg=8)


@prop('ice_chunks', 'Ice chunks', 'nature', 'ice chunks blocks frozen glacier arctic cold', 'survival fantasy scifi', turn=-10, elev=16,
      cat='nat:Ice chunks')
def b_ice_chunks(r):
    ice = glass((0.6, 0.8, 0.95), 0.75, (0.45, 0.65, 0.85), 0.25)
    for k, (x, y, s_) in enumerate(((-0.25, 0.05, 0.35), (0.25, 0.1, 0.25), (0.05, -0.3, 0.18), (0.45, -0.25, 0.12))):
        M.rock(r, (s_, s_ * 0.8, s_ * 1.1), (x, y, 0), (0, 0, k * 40), ice, seed=540 + k)
    bl(r, 0.7, 0, 0, 0.0, m=nmat((0.78, 0.82, 0.88), (0.92, 0.95, 0.98), 6), s=(1, 0.8, 0.05))


@prop('snowdrift', 'Snowdrift', 'nature', 'snow drift pile winter mound white', 'survival fantasy horror military', turn=-10, elev=18,
      cat='nat:Snowdrifts')
def b_snowdrift(r):
    snow = nmat((0.74, 0.77, 0.83), (0.9, 0.92, 0.96), 5)
    clump(r, 0.7, 0, 0, 0.0, s=(1.3, 0.9, 0.55), m=snow, seed=550, rough=0.2)
    clump(r, 0.4, 0.55, -0.15, 0.0, s=(1.2, 1, 0.55), m=snow, seed=551, rough=0.2)
    clump(r, 0.35, -0.6, 0.1, 0.0, s=(1.2, 1, 0.5), m=snow, seed=552, rough=0.2)


@prop('crystals_natural', 'Quartz crystals', 'nature', 'crystals quartz minerals cave geode natural', 'survival fantasy prehistoric scifi', turn=0, elev=14,
      cat='nat:Crystals')
def b_crystals_natural(r):
    M.rock(r, (0.45, 0.35, 0.2), (0, 0, 0), (0, 0, 20), ROCKM(), seed=560)
    rnd = random.Random(561)
    q = glass((0.85, 0.8, 0.95), 0.7, (0.5, 0.45, 0.6), 0.15)
    for k in range(10):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.25)
        h = rnd.uniform(0.2, 0.65)
        e = E(r, math.cos(a) * d, math.sin(a) * d * 0.7, 0.1, rx=rnd.uniform(-30, 30), ry=rnd.uniform(-30, 30))
        M.flat(cy(e, h * 0.13, h * 0.8, m=q, seg=6))
        M.flat(cy(e, h * 0.13, h * 0.22, z=h * 0.8, m=q, seg=6, r2=0.0))


@prop('ore_vein', 'Mineral deposit', 'nature', 'mineral deposit ore vein gold copper rock mining', 'survival fantasy urban', turn=-10, elev=14,
      cat='nat:Mineral deposits')
def b_ore_vein(r):
    M.rock(r, (0.55, 0.45, 0.5), (0, 0, 0), (0, 0, 20), ROCKM(), seed=570)
    rnd = random.Random(571)
    for k in range(16):
        a = rnd.uniform(-1.2, 1.2)
        z = rnd.uniform(0.15, 0.6)
        x, y = math.sin(a) * 0.42, -math.cos(a) * 0.36
        M.flat(cy(E(r, x, y, z, rx=rnd.uniform(-60, 60), ry=rnd.uniform(-60, 60)), 0.07, 0.07, m=pm(((0.95, 0.72, 0.2), (0.85, 0.42, 0.15), (0.2, 0.7, 0.6))[k % 3], 0.3, 0.35), seg=5))
    for s in range(3):
        pts = []
        for k in range(7):
            a = -1.1 + k * 0.37
            z = 0.12 + s * 0.17 + 0.08 * math.sin(k * 1.7 + s)
            pts.append((math.sin(a) * 0.44, -math.cos(a) * 0.37, z))
        for a_, b_ in zip(pts, pts[1:]):
            rd(r, a_, b_, 0.022, pm((0.95, 0.72, 0.2), 0.3, 0.35), seg=5)


@prop('bird_nest', 'Bird nest', 'nature', 'nest bird eggs twigs tree', 'survival fantasy horror', size=0.5, turn=0, elev=30, solid=False,
      cat='nat:Nests;nat:Bird nests')
def b_bird_nest(r):
    twig = pm((0.3, 0.2, 0.1), 0, 0.9)
    rnd = random.Random(580)
    for k in range(40):
        a = rnd.uniform(0, math.tau)
        a2 = a + rnd.uniform(0.5, 1.4)
        z = rnd.uniform(0.02, 0.12)
        rd(r, (math.cos(a) * 0.16, math.sin(a) * 0.16, z), (math.cos(a2) * 0.17, math.sin(a2) * 0.17, z + rnd.uniform(-0.03, 0.03)), 0.01, twig, seg=4)
    cy(r, 0.14, 0.06, m=pm((0.22, 0.15, 0.08), 0, 0.95), seg=16)
    for k in range(3):
        a = R(k * 120)
        bl(r, 0.035, math.cos(a) * 0.05, math.sin(a) * 0.05, 0.09, m=pm((0.55, 0.65, 0.7), 0, 0.4), s=(1, 1, 1.3))


@prop('burrow', 'Burrow', 'nature', 'burrow hole mound rabbit animal ground den', 'survival fantasy horror prehistoric', turn=-10, elev=22,
      cat='nat:Burrows')
def b_burrow(r):
    soil = nmat((0.2, 0.13, 0.07), (0.32, 0.22, 0.12), 8)
    clump(r, 0.6, 0, 0.1, 0.0, s=(1.3, 1.0, 0.35), m=soil, seed=590, rough=0.25)
    cx(r, 0.18, 0.2, y=-0.4, z=0.12, m=pm((0.02, 0.015, 0.01), 0, 1), axis='Y', seg=16)
    tor(r, 0.2, 0.05, 0, -0.45, 0.12, m=soil, rot=(90, 0, 0), seg=16)
    for k in range(5):
        clump(r, 0.08, -0.3 + k * 0.15, -0.6, 0.0, s=(1, 1, 0.5), m=soil, seed=595 + k)


@prop('animal_den', 'Animal den', 'nature', 'den lair cave rocks animal wolf bear entrance bones', 'survival fantasy horror prehistoric', size=2.0, tiles=2, turn=-10, elev=12, fit=True,
      cat='nat:Animal dens')
def b_animal_den(r):
    rm = ROCKM()
    M.rock(r, (1.0, 0.9, 1.2), (-0.9, 0.2, 0), (0, 0, 20), rm, seed=600)
    M.rock(r, (0.9, 0.9, 1.0), (0.9, 0.2, 0), (0, 0, -30), rm, seed=601)
    M.rock(r, (1.4, 0.8, 0.6), (0, 0.3, 1.25), (0, 0, 5), rm, seed=602)
    bx(r, 1.0, 0.4, 1.3, y=-0.1, m=pm((0.01, 0.01, 0.01), 0, 1), bev=0.2)
    bone = pm((0.6, 0.55, 0.42), 0, 0.6)
    for k in range(4):
        rd(r, (-0.3 + k * 0.2, -0.7, 0.03), (-0.1 + k * 0.2, -0.9, 0.04), 0.025, bone)
    bl(r, 0.08, 0.35, -0.8, 0.06, m=bone)
    for k in range(5):
        clump(r, 0.25, -1.4 + k * 0.7, -0.5, 0.0, s=(1, 1, 0.4), m=LEAF(), seed=605 + k)


@prop('shells', 'Sea shells', 'nature', 'shells seashells beach conch scallop sea', 'survival fantasy', size=0.5, turn=0, elev=28, solid=False,
      cat='nat:Shells')
def b_shells(r):
    rnd = random.Random(610)
    for k in range(6):
        x, y = rnd.uniform(-0.18, 0.18), rnd.uniform(-0.15, 0.15)
        e = E(r, x, y, 0.0, rz=rnd.uniform(0, 360))
        c = rnd.choice(((0.85, 0.75, 0.65), (0.8, 0.55, 0.45), (0.9, 0.85, 0.8)))
        if k % 2:
            M.dome(e, 0.05, (0, 0, 0), (1, 1.1, 0.45), pm(c, 0, 0.4), 'dome')
            for j in range(5):
                rd(e, (0, -0.045, 0.0), ((j - 2) * 0.02, 0.05, 0.015), 0.004, pm(tuple(v * 0.7 for v in c), 0, 0.5), seg=4)
        else:
            for j in range(5):
                bl(e, 0.035 - j * 0.006, j * 0.02, 0, 0.03, m=pm(c, 0, 0.4), s=(1, 0.8, 0.8))
    e = E(r, 0.12, 0.08, 0.0, rz=40)
    cy(E(e, ry=90), 0.06, 0.16, m=pm((0.88, 0.7, 0.6), 0, 0.35), r2=0.01, seg=10)


@prop('coral', 'Coral', 'nature', 'coral reef underwater sea colourful branching', 'survival fantasy', turn=0, elev=12,
      cat='nat:Coral;tree:Coral')
def b_coral(r):
    rnd = random.Random(620)
    M.rock(r, (0.5, 0.4, 0.2), (0, 0, 0), (0, 0, 0), ROCKM(), seed=621)
    for k, c in enumerate(((0.8, 0.3, 0.35), (0.85, 0.5, 0.15), (0.6, 0.25, 0.6))):
        base = (-0.25 + k * 0.25, rnd.uniform(-0.1, 0.1), 0.2)
        for j in range(6):
            a = rnd.uniform(0, math.tau)
            p1 = (base[0] + math.cos(a) * 0.1, base[1] + math.sin(a) * 0.1, base[2] + rnd.uniform(0.25, 0.5))
            rd(r, base, p1, 0.035, pm(c, 0, 0.5), r2=0.025)
            p2 = (p1[0] + math.cos(a + 0.5) * 0.1, p1[1] + math.sin(a + 0.5) * 0.1, p1[2] + rnd.uniform(0.1, 0.25))
            rd(r, p1, p2, 0.025, pm(c, 0, 0.5), r2=0.015)
            bl(r, 0.025, *p2, m=pm(c, 0, 0.5))
    clump(r, 0.2, 0.3, -0.2, 0.15, s=(1, 1, 0.8), m=nmat((0.4, 0.45, 0.15), (0.6, 0.6, 0.25), 20), seed=625, rough=0.2)


@prop('kelp', 'Kelp', 'plants', 'kelp seaweed underwater tall swaying ocean', 'survival fantasy', turn=0, elev=8, solid=False,
      cat='tree:Kelp;nat:Kelp')
def b_kelp(r):
    leaf = nmat((0.2, 0.25, 0.06), (0.35, 0.35, 0.1), 6)
    rnd = random.Random(630)
    for k in range(6):
        x, y = rnd.uniform(-0.3, 0.3), rnd.uniform(-0.2, 0.2)
        h = rnd.uniform(1.4, 2.0)
        pts = [(x + math.sin(t * 4 + k) * 0.12, y, t * h) for t in (0, 0.25, 0.5, 0.75, 1.0)]
        limb(r, pts, 0.015, 0.01, leaf)
        for j in range(8):
            t = (j + 1) / 9
            px, py, pz = x + math.sin(t * 4 + k) * 0.12, y, t * h
            bc(r, 0.22, 0.01, 0.07, x=px + (0.1 if j % 2 else -0.1), y=py, z=pz, m=leaf, rot=(0, 30 if j % 2 else -30, 0), bev=0)


@prop('seaweed_pile', 'Seaweed', 'decals', 'seaweed washed up beach kelp pile shore', 'survival fantasy', mount='floor', solid=False,
      cat='tree:Seaweed;nat:Seaweed')
def b_seaweed_pile(r):
    leaf = nmat((0.16, 0.2, 0.05), (0.32, 0.3, 0.08), 6)
    rnd = random.Random(640)
    for k in range(22):
        a = rnd.uniform(0, math.pi)
        ln = rnd.uniform(0.3, 0.8)
        x, y = rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5)
        bc(r, ln, 0.06, 0.01, x=x, y=y, z=k * 0.003, m=leaf, rot=(0, 0, math.degrees(a)), bev=0)
    for k in range(6):
        bl(r, 0.025, rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), 0.02, m=pm((0.3, 0.28, 0.08), 0, 0.5))


@prop('beach_debris', 'Beach debris', 'nature', 'beach debris flotsam bottle rope crate driftwood shells shore junk', 'survival urban', turn=-10, elev=22,
      cat='nat:Beach debris')
def b_beach_debris(r):
    wood = nmat((0.42, 0.4, 0.36), (0.6, 0.58, 0.53), 12)
    rd(r, (-0.6, 0.1, 0.08), (0.3, 0.2, 0.08), 0.08, wood, r2=0.06)
    bx(r, 0.4, 0.3, 0.25, x=0.45, y=-0.05, m=pm((0.4, 0.3, 0.18), 0, 0.9), rot=(8, 0, 25), bev=0.01)
    cy(E(r, -0.2, -0.3, 0.05, ry=80, rz=20), 0.05, 0.22, m=glass((0.3, 0.6, 0.35), 0.6), seg=12)
    for k in range(4):
        tor(r, 0.12 - k * 0.015, 0.012, -0.45, -0.25, 0.012 + k * 0.022, m=pm((0.55, 0.45, 0.3), 0, 0.9), seg=16)
    for k in range(6):
        bc(r, 0.3, 0.05, 0.01, x=-0.1 + k * 0.08, y=0.3 - k * 0.05, z=0.01, m=nmat((0.16, 0.2, 0.05), (0.32, 0.3, 0.08), 6), rot=(0, 0, k * 30), bev=0)
    bl(r, 0.05, 0.1, -0.35, 0.03, m=pm((0.85, 0.75, 0.65), 0, 0.4), s=(1, 1.1, 0.45))
    bl(r, 0.06, 0.0, 0.05, 0.04, m=pm((0.7, 0.2, 0.1), 0, 0.5), s=(1.2, 1, 0.7))


@prop('beehive', 'Beehive', 'nature', 'beehive bees hive wild hanging honey nest', 'survival fantasy horror', size=0.5, mount='ceiling', solid=False,
      cat='nat:Beehives')
def b_beehive(r):
    comb = nmat((0.5, 0.35, 0.15), (0.7, 0.55, 0.25), 10)
    rd(r, (-0.25, 0, -0.02), (0.25, 0, -0.04), 0.035, BARK())
    bl(r, 0.18, 0, 0, -0.3, m=comb, s=(1, 1, 1.35))
    for k in range(4):
        tor(r, 0.17 - abs(k - 1.5) * 0.02, 0.012, 0, 0, -0.18 - k * 0.09, m=pm((0.4, 0.28, 0.12), 0, 0.8), seg=20)
    cx(r, 0.04, 0.02, y=-0.17, z=-0.38, m=pm((0.03, 0.02, 0.01), 0, 1), axis='Y')
    rnd = random.Random(650)
    for k in range(8):
        bl(r, 0.012, rnd.uniform(-0.3, 0.3), -0.25, rnd.uniform(-0.6, -0.1), m=pm((0.6, 0.45, 0.05), 0, 0.5), s=(1.4, 1, 1))


@prop('termite_mound', 'Termite mound', 'nature', 'termite mound savanna clay tower insects', 'survival fantasy prehistoric', turn=0, elev=10,
      cat='nat:Termite mounds')
def b_termite_mound(r):
    clay = nmat((0.42, 0.25, 0.12), (0.55, 0.36, 0.2), 6)
    clump(r, 0.5, 0, 0, 0.0, s=(1.1, 1, 0.5), m=clay, seed=660, rough=0.2)
    for k, (x, y, rr, h) in enumerate(((0, 0, 0.32, 1.7), (0.25, 0.1, 0.18, 1.1), (-0.22, 0.05, 0.16, 0.9))):
        M.flat(cy(r, rr, h, x=x, y=y, m=clay, r2=0.05, seg=8))
        clump(r, rr * 0.5, x, y, h * 0.5, s=(1, 1, 2.5), m=clay, seed=665 + k, rough=0.3)


@prop('anthill', 'Anthill', 'nature', 'anthill ant hill mound insects forest dirt', 'survival fantasy horror', size=0.5, turn=0, elev=20,
      cat='nat:Anthills')
def b_anthill(r):
    soil = nmat((0.25, 0.17, 0.09), (0.38, 0.27, 0.15), 18)
    clump(r, 0.3, 0, 0, 0.0, s=(1, 1, 0.75), m=soil, seed=670, rough=0.15, sub=3)
    rnd = random.Random(671)
    for k in range(20):
        bl(r, 0.006, rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.1), rnd.uniform(0.0, 0.18), m=pm((0.03, 0.02, 0.01)), s=(1.6, 1, 0.8))


@prop('mushrooms', 'Mushrooms', 'plants', 'mushrooms toadstools fungi forest red spotted brown', 'survival fantasy horror', size=0.5, turn=0, elev=14, solid=False,
      cat='nat:Mushrooms;tree:Mushrooms;tree:Fungi')
def b_mushrooms(r):
    rnd = random.Random(680)
    stem = pm((0.75, 0.72, 0.62), 0, 0.6)
    for k in range(7):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.2)
        h = rnd.uniform(0.06, 0.22)
        cap = pm((0.6, 0.05, 0.03), 0, 0.4) if k % 3 == 0 else pm((0.42, 0.25, 0.1), 0, 0.6)
        mushroom(r, math.cos(a) * d, math.sin(a) * d * 0.7, 0, h, h * rnd.uniform(0.4, 0.7), stem, cap, tilt=rnd.uniform(-12, 12))
        if k % 3 == 0:
            for j in range(4):
                aa = R(j * 90 + 30)
                bl(r, h * 0.06, math.cos(a) * d + math.cos(aa) * h * 0.3, math.sin(a) * d * 0.7 + math.sin(aa) * h * 0.3, h + h * 0.18, m=WHITE())
    bl(r, 0.25, 0, 0, 0.0, m=LEAF((0.12, 0.2, 0.05), (0.2, 0.3, 0.08)), s=(1, 0.8, 0.05))


def flower_head(p, x, y, z, rr, col, centre=(0.8, 0.65, 0.1)):
    for k in range(6):
        a = R(k * 60)
        bl(p, rr * 0.55, x + math.cos(a) * rr * 0.7, y + math.sin(a) * rr * 0.7, z, m=pm(col, 0, 0.5), s=(1, 1, 0.45))
    bl(p, rr * 0.4, x, y, z + rr * 0.15, m=pm(centre, 0, 0.6))


@prop('flowers', 'Wild flowers', 'plants', 'flowers wildflowers meadow colourful bloom garden', 'survival urban fantasy', size=0.5, turn=0, elev=16, solid=False,
      cat='nat:Flowers;tree:Flowers')
def b_flowers(r):
    rnd = random.Random(690)
    stem = pm((0.1, 0.3, 0.05), 0, 0.6)
    cols = [(0.75, 0.1, 0.1), (0.85, 0.75, 0.1), (0.5, 0.2, 0.7), (0.9, 0.9, 0.85), (0.9, 0.45, 0.6)]
    for k in range(14):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.25)
        x, y = math.cos(a) * d, math.sin(a) * d * 0.7
        h = rnd.uniform(0.15, 0.4)
        rd(r, (x, y, 0), (x + rnd.uniform(-0.03, 0.03), y, h), 0.006, stem, seg=4)
        flower_head(r, x, y, h, rnd.uniform(0.025, 0.04), cols[k % 5])
        bc(r, 0.06, 0.02, 0.005, x=x + 0.03, y=y, z=h * 0.4, m=stem, rot=(0, -30, rnd.uniform(0, 180)), bev=0)


@prop('flower_bed', 'Flower bed', 'urban', 'flower bed planter garden park flowers border', 'urban survival', turn=-15, elev=22,
      cat='urb:Flower beds;urb:Planters')
def b_flower_bed(r):
    st = pm((0.45, 0.42, 0.38), 0, 0.85)
    W, D = 1.6, 0.7
    for sy in (-1, 1):
        bx(r, W, 0.1, 0.35, y=sy * D / 2, m=st, bev=0.01)
    for sx in (-1, 1):
        bx(r, 0.1, D, 0.35, x=sx * W / 2, m=st, bev=0.01)
    bx(r, W, D, 0.28, m=nmat((0.15, 0.1, 0.06), (0.25, 0.17, 0.1), 10), bev=0)
    rnd = random.Random(700)
    cols = [(0.75, 0.1, 0.1), (0.85, 0.75, 0.1), (0.5, 0.2, 0.7), (0.9, 0.9, 0.85)]
    for k in range(26):
        x, y = rnd.uniform(-W / 2 + 0.12, W / 2 - 0.12), rnd.uniform(-D / 2 + 0.1, D / 2 - 0.1)
        clump(r, 0.08, x, y, 0.3, s=(1, 1, 0.8), m=LEAF(), seed=710 + k)
        flower_head(r, x, y, 0.4 + rnd.uniform(0, 0.08), 0.035, cols[(k // 3) % 4])


@prop('reeds', 'Reeds and cattails', 'plants', 'reeds cattails bulrush marsh pond riverbank swamp', 'survival fantasy prehistoric horror', turn=0, elev=10, solid=False,
      cat='nat:Reeds;nat:Cattails;tree:Reeds;tree:Cattails')
def b_reeds(r):
    rnd = random.Random(720)
    leaf = nmat((0.2, 0.3, 0.08), (0.35, 0.42, 0.15), 6)
    for k in range(30):
        x, y = rnd.uniform(-0.4, 0.4), rnd.uniform(-0.25, 0.25)
        h = rnd.uniform(0.8, 1.6)
        e = E(r, x, y, 0, ry=rnd.uniform(-10, 10), rx=rnd.uniform(-8, 8))
        bc(e, 0.025, 0.01, h, z=h / 2, m=leaf, rot=(0, 0, rnd.uniform(0, 180)), bev=0)
        if k % 4 == 0:
            cy(e, 0.025, 0.16, z=h - 0.05, m=pm((0.25, 0.14, 0.06), 0, 0.9), seg=8)
            cy(e, 0.004, 0.12, z=h + 0.11, m=leaf, seg=4)


@prop('roots_exposed', 'Tree roots', 'nature', 'roots tree exposed gnarled ground forest', 'survival fantasy horror', turn=-10, elev=22,
      cat='nat:Roots;nat:Tree roots;tree:Roots')
def b_roots_exposed(r):
    bark = BARK()
    rnd = random.Random(730)
    for k in range(9):
        a = R(k * 40 + rnd.uniform(-10, 10))
        pts = [(math.cos(a) * 0.1, math.sin(a) * 0.1, 0.25), (math.cos(a) * 0.4, math.sin(a) * 0.35, 0.18), (math.cos(a + 0.2) * 0.75, math.sin(a + 0.2) * 0.6, 0.06), (math.cos(a + 0.3) * 1.0, math.sin(a + 0.3) * 0.75, 0.0)]
        limb(r, pts, 0.1, 0.025, bark)
    cy(r, 0.3, 0.35, m=bark, r2=0.25, seg=12)
    cy(r, 0.26, 0.01, z=0.35, m=pm((0.45, 0.32, 0.18), 0, 0.8), seg=12)
    bl(r, 1.0, 0, 0, 0.0, m=nmat((0.15, 0.1, 0.06), (0.25, 0.17, 0.1), 10), s=(1, 0.8, 0.04))


@prop('hanging_moss', 'Hanging moss', 'plants', 'moss hanging spanish swamp beard ceiling branch drape', 'survival fantasy horror', mount='ceiling', solid=False,
      cat='nat:Hanging moss')
def b_hanging_moss(r):
    moss = nmat((0.3, 0.35, 0.22), (0.45, 0.5, 0.35), 8)
    rd(r, (-0.7, 0, -0.04), (0.7, 0, -0.06), 0.06, BARK())
    rnd = random.Random(740)
    for k in range(24):
        x = rnd.uniform(-0.65, 0.65)
        ln = rnd.uniform(0.4, 1.2)
        bc(r, rnd.uniform(0.05, 0.12), 0.03, ln, x=x, y=rnd.uniform(-0.05, 0.05), z=-0.06 - ln / 2, m=moss, rot=(0, rnd.uniform(-6, 6), rnd.uniform(0, 180)), bev=0)


@prop('hanging_vines', 'Hanging vines', 'plants', 'vines hanging jungle ceiling creepers leaves lianas', 'survival fantasy horror prehistoric', mount='ceiling', solid=False,
      cat='nat:Hanging vines;tree:Hanging vines')
def b_hanging_vines(r):
    vine, leaf = pm((0.15, 0.22, 0.07), 0, 0.8), LEAF((0.08, 0.22, 0.05), (0.2, 0.36, 0.08))
    rnd = random.Random(750)
    for k in range(10):
        x = -0.65 + k * 0.145 + rnd.uniform(-0.03, 0.03)
        ln = rnd.uniform(0.6, 1.6)
        pts = [(x + math.sin(t * 5 + k) * 0.04, 0, -t * ln) for t in (0, 0.33, 0.66, 1.0)]
        limb(r, pts, 0.012, 0.008, vine)
        for j in range(int(ln / 0.12)):
            z = -0.08 - j * 0.12
            bc(r, 0.07, 0.01, 0.05, x=x + (0.035 if j % 2 else -0.035), y=-0.005, z=z, m=leaf, rot=(0, 30 if j % 2 else -30, 0), bev=0)
    clump(r, 0.25, 0, 0, -0.05, s=(3, 0.5, 0.35), m=leaf, seed=755)


@prop('bush', 'Bush', 'plants', 'bush shrub green leafy garden hedge', 'survival urban fantasy horror military', turn=0, elev=12,
      cat='tree:Bushes;urb:Shrubs')
def b_bush(r):
    crown(r, 0, 0, 0.45, 0.6, 0.3, 9, 0.3, 0.45, 760, LEAF())


@prop('shrub_flowering', 'Flowering shrub', 'plants', 'shrub flowering bush garden pink blossom', 'survival urban fantasy', turn=0, elev=12,
      cat='tree:Shrubs;urb:Shrubs')
def b_shrub_flowering(r):
    leaf = LEAF((0.08, 0.2, 0.06), (0.18, 0.32, 0.1))
    for k in range(4):
        rd(r, (0, 0, 0), ((k - 1.5) * 0.12, 0, 0.4), 0.04, BARK())
    crown(r, 0, 0, 0.58, 0.5, 0.42, 9, 0.25, 0.38, 770, leaf)
    rnd = random.Random(771)
    for k in range(22):
        a = rnd.uniform(0, math.tau)
        u = rnd.uniform(-0.6, 0.9)
        rr = 0.64
        bl(r, 0.06, math.cos(a) * rr * math.sqrt(1 - u * u), math.sin(a) * rr * math.sqrt(1 - u * u) - 0.05, 0.58 + u * 0.5, m=pm((0.98, 0.5, 0.72), 0, 0.5))


@prop('ferns', 'Ferns', 'plants', 'ferns fronds forest floor green undergrowth', 'survival fantasy prehistoric horror', turn=0, elev=16, solid=False,
      cat='tree:Ferns')
def b_ferns(r):
    leaf = LEAF((0.06, 0.2, 0.05), (0.15, 0.35, 0.08))
    for k in range(8):
        frond(r, 0, 0, 0.02, k * 45, 0.95, 0.2, 9, leaf)
    for k in range(5):
        frond(r, 0, 0, 0.02, k * 72 + 20, 0.75, 0.17, 11, leaf, ang0=58)


@prop('tree_fern', 'Tree fern', 'plants', 'tree fern prehistoric jurassic fronds trunk tropical', 'prehistoric fantasy survival', turn=0, elev=10,
      cat='tree:Prehistoric ferns', fit=True)
def b_tree_fern(r):
    bark = nmat((0.15, 0.1, 0.06), (0.25, 0.18, 0.1), 16)
    cy(r, 0.14, 1.6, m=bark, r2=0.11, seg=10)
    leaf = LEAF((0.06, 0.2, 0.05), (0.15, 0.35, 0.08))
    for k in range(10):
        frond(r, 0, 0, 1.6, k * 36, 1.2, 0.26, 15, leaf)


@prop('cycad', 'Cycad', 'plants', 'cycad prehistoric palm-like stiff fronds jurassic', 'prehistoric fantasy survival', turn=0, elev=12,
      cat='tree:Cycads')
def b_cycad(r):
    bark = nmat((0.25, 0.2, 0.12), (0.38, 0.3, 0.18), 20)
    cy(r, 0.22, 0.7, m=bark, r2=0.18, seg=10)
    for k in range(6):
        tor(r, 0.2 - k * 0.006, 0.03, 0, 0, 0.08 + k * 0.11, m=bark, seg=10)
    leaf = LEAF((0.08, 0.18, 0.06), (0.16, 0.28, 0.1))
    for k in range(12):
        frond(r, 0, 0, 0.7, k * 30, 1.0, 0.2, 6, leaf)
    bl(r, 0.1, 0, 0, 0.78, m=pm((0.6, 0.4, 0.1), 0, 0.6), s=(1, 1, 1.4))


@prop('horsetails', 'Giant horsetails', 'plants', 'horsetails giant prehistoric equisetum jointed stems swamp', 'prehistoric fantasy survival', turn=0, elev=10, solid=False,
      cat='tree:Giant horsetails')
def b_horsetails(r):
    stem, node = nmat((0.22, 0.35, 0.1), (0.32, 0.45, 0.15), 6), pm((0.1, 0.12, 0.06), 0, 0.7)
    rnd = random.Random(780)
    for k in range(7):
        x, y = rnd.uniform(-0.35, 0.35), rnd.uniform(-0.25, 0.25)
        h = rnd.uniform(1.3, 2.0)
        e = E(r, x, y, 0, ry=rnd.uniform(-6, 6))
        cy(e, 0.04, h, m=stem, r2=0.02, seg=8)
        for j in range(int(h / 0.2)):
            z = 0.2 * (j + 1)
            tor(e, 0.042 - j * 0.002, 0.008, 0, 0, z, m=node, seg=8, seg2=4)
            if j > 1:
                for q in range(6):
                    a = R(q * 60 + j * 20)
                    rd(e, (0, 0, z), (math.cos(a) * 0.15, math.sin(a) * 0.15, z - 0.06), 0.004, stem, seg=4)
        cy(e, 0.03, 0.08, z=h, m=pm((0.3, 0.22, 0.1), 0, 0.8), r2=0.0, seg=8)


@prop('ancient_flower', 'Ancient flowering plant', 'plants', 'ancient flowering plant prehistoric magnolia early flower cretaceous', 'prehistoric fantasy survival', turn=0, elev=12,
      cat='tree:Ancient flowering plants')
def b_ancient_flower(r):
    bark = BARK()
    for k in range(3):
        a = R(k * 120)
        limb(r, [(0, 0, 0), (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.6), (math.cos(a) * 0.4, math.sin(a) * 0.35, 1.1)], 0.05, 0.02, bark)
        crown(r, math.cos(a) * 0.4, math.sin(a) * 0.35, 1.15, 0.3, 0.2, 4, 0.15, 0.22, 790 + k, LEAF((0.05, 0.15, 0.05), (0.12, 0.25, 0.08)))
        e = E(r, math.cos(a) * 0.45, math.sin(a) * 0.38 - 0.1, 1.3)
        for j in range(7):
            aa = R(j * 52)
            bc(e, 0.05, 0.14, 0.012, x=math.cos(aa) * 0.05, y=math.sin(aa) * 0.05, z=0.04, m=pm((0.9, 0.85, 0.8), 0, 0.5), rot=(40 * math.sin(aa), -40 * math.cos(aa), math.degrees(aa) + 90), bev=0.01)
        bl(e, 0.03, 0, 0, 0.05, m=pm((0.85, 0.6, 0.2), 0, 0.6), s=(1, 1, 1.6))


@prop('cactus', 'Cactus', 'plants', 'cactus saguaro desert spiny arms succulent', 'survival urban fantasy', turn=0, elev=10,
      cat='tree:Cacti')
def b_cactus(r):
    green = nmat((0.12, 0.28, 0.1), (0.2, 0.38, 0.15), 10)
    cy(r, 0.2, 1.7, m=green, seg=12)
    bl(r, 0.2, 0, 0, 1.7, m=green)
    for sx, z0, h in ((-1, 0.6, 0.7), (1, 0.9, 0.55)):
        rd(r, (0, 0, z0), (sx * 0.4, 0, z0 + 0.05), 0.12, green)
        bl(r, 0.12, sx * 0.4, 0, z0 + 0.05, m=green)
        cy(r, 0.12, h, x=sx * 0.4, z=z0 + 0.05, m=green, seg=10)
        bl(r, 0.12, sx * 0.4, 0, z0 + 0.05 + h, m=green)
    for k in range(12):
        a = R(k * 30)
        rd(r, (math.cos(a) * 0.2, math.sin(a) * 0.2, 0), (math.cos(a) * 0.2, math.sin(a) * 0.2, 1.7), 0.008, pm((0.08, 0.2, 0.06), 0, 0.7), seg=4)
    bl(r, 0.06, 0, 0, 1.92, m=pm((0.85, 0.75, 0.45), 0, 0.6))


@prop('succulents', 'Succulents', 'plants', 'succulents agave aloe desert plants rosette pot', 'survival urban fantasy', size=0.5, turn=0, elev=20,
      cat='tree:Desert plants')
def b_succulents(r):
    leaf = nmat((0.2, 0.35, 0.25), (0.35, 0.5, 0.38), 8)
    for k, (x, y, s_) in enumerate(((0, 0, 1.0), (0.2, 0.1, 0.6), (-0.18, 0.08, 0.7))):
        e = E(r, x, y, 0, s=s_)
        for j in range(10):
            a = j * 36 + (j % 2) * 18
            tilt = 25 + (j % 2) * 25
            bc(E(e, rz=a), 0.05, 0.03, 0.3, y=-0.08, z=0.13, m=leaf, rot=(tilt, 0, 0), bev=0.01)
    bl(r, 0.25, 0, 0, 0.0, m=nmat((0.55, 0.45, 0.3), (0.7, 0.6, 0.45), 10), s=(1.3, 1, 0.08))


@prop('tropical_plant', 'Tropical plant', 'plants', 'tropical plant big leaves jungle banana elephant ear', 'survival fantasy prehistoric urban', turn=0, elev=12,
      cat='tree:Tropical vegetation')
def b_tropical_plant(r):
    leaf = LEAF((0.06, 0.22, 0.06), (0.14, 0.36, 0.1))
    stem = pm((0.15, 0.3, 0.08), 0, 0.6)
    rnd = random.Random(800)
    for k in range(7):
        a = R(k * 51)
        h = rnd.uniform(0.6, 1.2)
        tip = (math.cos(a) * 0.35, math.sin(a) * 0.3, h)
        rd(r, (0, 0, 0), tip, 0.02, stem)
        e = E(r, *tip, rz=math.degrees(a))
        bl(e, 0.35, 0.3, 0, 0.0, m=leaf, s=(1, 0.5, 0.06))


@prop('aquatic_plants', 'Aquatic plants', 'plants', 'aquatic plants underwater weeds pond aquarium water', 'survival fantasy', size=0.5, turn=0, elev=10, solid=False,
      cat='tree:Aquatic plants')
def b_aquatic_plants(r):
    leaf = nmat((0.12, 0.35, 0.12), (0.25, 0.5, 0.2), 6)
    rnd = random.Random(810)
    for k in range(14):
        x, y = rnd.uniform(-0.2, 0.2), rnd.uniform(-0.12, 0.12)
        h = rnd.uniform(0.3, 0.8)
        pts = [(x + math.sin(t * 3 + k) * 0.05, y, t * h) for t in (0, 0.5, 1.0)]
        limb(r, pts, 0.01, 0.006, leaf)
        for j in range(4):
            bc(r, 0.06, 0.01, 0.02, x=pts[1][0] + (j % 2 - 0.5) * 0.05, y=y, z=h * (0.3 + j * 0.15), m=leaf, rot=(0, (j % 2 - 0.5) * 60, 0), bev=0)


@prop('lotus', 'Lotus', 'plants', 'lotus flower water pond pink pads sacred', 'ancient fantasy survival', size=0.5, turn=0, elev=24, solid=False,
      cat='tree:Lotus')
def b_lotus(r):
    pad = LEAF((0.1, 0.28, 0.1), (0.2, 0.4, 0.15))
    for k, (x, y, rr) in enumerate(((-0.12, 0.05, 0.12), (0.14, 0.1, 0.1), (0.05, -0.15, 0.08))):
        cy(r, rr, 0.01, x=x, y=y, m=pad, seg=20)
    e = E(r, 0.0, 0.0, 0.02)
    cy(e, 0.008, 0.12, m=pm((0.15, 0.3, 0.08), 0, 0.6))
    for ring, (n, tilt, ln) in enumerate(((8, 55, 0.09), (6, 30, 0.08))):
        for j in range(n):
            a = R(j * 360 / n + ring * 20)
            bc(E(e, 0, 0, 0.12, rz=math.degrees(a)), 0.04, 0.012, ln, y=-0.03, z=0.03, m=pm((0.9, 0.55, 0.7), 0, 0.5), rot=(tilt, 0, 0), bev=0.008)
    bl(e, 0.025, 0, 0, 0.15, m=pm((0.85, 0.75, 0.2), 0, 0.6))


@prop('grass_clump', 'Grass clump', 'plants', 'grass clump short tuft lawn green ground', 'survival urban fantasy horror military', size=0.5, turn=0, elev=12, solid=False,
      cat='tree:Short grass')
def b_grass_clump(r):
    rnd = random.Random(820)
    blades = [LEAF((0.12, 0.3, 0.06), (0.25, 0.45, 0.1)), pm((0.2, 0.38, 0.08), 0, 0.7), pm((0.3, 0.42, 0.1), 0, 0.7)]
    for k in range(40):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0, 0.2)
        h = rnd.uniform(0.12, 0.3)
        bc(E(r, math.cos(a) * d, math.sin(a) * d * 0.7, 0, rz=rnd.uniform(0, 180), ry=rnd.uniform(-20, 20)), 0.02, 0.006, h, z=h / 2, m=blades[k % 3], bev=0)


@prop('tall_grass', 'Tall grass', 'plants', 'tall grass meadow field wild long blades', 'survival fantasy horror military prehistoric', turn=0, elev=10, solid=False,
      cat='tree:Tall grass')
def b_tall_grass(r):
    rnd = random.Random(830)
    blades = [pm((0.25, 0.35, 0.08), 0, 0.7), pm((0.4, 0.42, 0.12), 0, 0.7), pm((0.18, 0.3, 0.06), 0, 0.7)]
    for k in range(70):
        x, y = rnd.uniform(-0.55, 0.55), rnd.uniform(-0.35, 0.35)
        h = rnd.uniform(0.6, 1.2)
        e = E(r, x, y, 0, rz=rnd.uniform(0, 180), ry=rnd.uniform(-15, 15))
        bc(e, 0.025, 0.008, h, z=h / 2, m=blades[k % 3], bev=0)
        if k % 6 == 0:
            cy(e, 0.012, 0.12, z=h, m=pm((0.55, 0.45, 0.2), 0, 0.8), seg=6)


# --------------------------------------------------------------------- lights

def flame(p, x, y, z, s=1.0, seed=1):
    """A fire: an orange outer flame, a yellow core and a few licks."""
    rnd = random.Random(seed)
    bl(p, 0.09 * s, x, y, z + 0.1 * s, m=gm((1.0, 0.42, 0.06), 3), s=(1, 1, 1.9))
    bl(p, 0.055 * s, x, y - 0.02 * s, z + 0.08 * s, m=gm((1.0, 0.78, 0.3), 4), s=(1, 1, 1.7))
    for k in range(4):
        a = rnd.uniform(0, math.tau)
        bl(p, 0.035 * s, x + math.cos(a) * 0.06 * s, y + math.sin(a) * 0.05 * s, z + rnd.uniform(0.15, 0.25) * s, m=gm((1.0, 0.5, 0.08), 3), s=(1, 1, 2.2))


def TUBE_GLOW(rgb=(0.85, 0.92, 1.0), s=2.5):
    return gm(rgb, s)


@prop('fluorescent_ceiling', 'Fluorescent light', 'lights', 'fluorescent tube light ceiling office corridor batten strip', 'horror urban scifi military', mount='ceiling', solid=False,
      light=L('#e6eeff', 4), cat='light:Fluorescent light;light:Ceiling light')
def b_fluorescent_ceiling(r):
    bc(r, 1.3, 0.3, 0.05, z=-0.025, m=SF_WHITE(), bev=0.006)
    for sy in (-1, 1):
        bc(r, 1.3, 0.02, 0.07, y=sy * 0.14, z=-0.08, m=SF_WHITE(), rot=(sy * 30, 0, 0), bev=0)
    for sx in (-1, 1):
        bc(r, 0.03, 0.26, 0.08, x=sx * 0.64, z=-0.08, m=pm((0.5, 0.5, 0.48), 0.3, 0.5), bev=0.004)
    for sy in (-1, 1):
        cx(r, 0.02, 1.24, y=sy * 0.06, z=-0.09, m=TUBE_GLOW(), seg=12)
    lamp_light(r, 0, -0.1, -0.25, 1.2, (0.9, 0.95, 1.0))


@prop('fluorescent_broken', 'Broken fluorescent light', 'lights', 'fluorescent broken hanging flickering tube damaged light chains', 'horror urban scifi', mount='ceiling', solid=False,
      light=L('#dfe8ff', 3, True), cat='light:Flickering fluorescent;light:Damaged light')
def b_fluorescent_broken(r):
    chain = pm((0.25, 0.25, 0.25), 0.8, 0.5)
    e = E(r, 0, 0, -0.55, ry=-22)
    rd(r, (-0.55, 0, 0), (-0.58, 0, -0.33), 0.006, chain, seg=4)
    rd(r, (0.55, 0, 0), (0.48, 0, -0.75), 0.006, chain, seg=4)
    rd(r, (0.1, 0, 0), (0.1, 0, -0.5), 0.008, BLACK(), seg=5)
    bc(e, 1.3, 0.3, 0.05, z=-0.025, m=pm((0.42, 0.42, 0.38), 0.2, 0.6), bev=0.006)
    for sy in (-1, 1):
        bc(e, 1.3, 0.02, 0.07, y=sy * 0.14, z=-0.08, m=pm((0.42, 0.42, 0.38), 0.2, 0.6), rot=(sy * 30, 0, 0), bev=0)
    for sx in (-1, 1):
        bc(e, 0.03, 0.26, 0.08, x=sx * 0.64, z=-0.08, m=RUST(), bev=0.004)
    cx(e, 0.02, 1.24, y=-0.06, z=-0.09, m=TUBE_GLOW((0.8, 0.88, 1.0), 2), seg=12)
    cx(e, 0.02, 0.45, x=-0.4, y=0.06, z=-0.09, m=glass((0.8, 0.8, 0.8), 0.5), seg=12)
    rnd = random.Random(900)
    for k in range(6):
        bc(e, 0.03, 0.02, 0.005, x=-0.1 + rnd.uniform(-0.05, 0.1), y=0.06 + rnd.uniform(-0.03, 0.03), z=-0.1, m=glass((0.8, 0.8, 0.8), 0.5), rot=(0, rnd.uniform(0, 90), rnd.uniform(0, 180)), bev=0)
    lamp_light(r, 0, -0.2, -0.8, 0.6, (0.85, 0.9, 1.0))


@prop('ceiling_dome_light', 'Ceiling light (dome)', 'lights', 'ceiling light dome round flush lamp room hallway', 'urban horror scifi', size=0.5, mount='ceiling', solid=False,
      light=L('#fff0d8', 3), cat='light:Ceiling light')
def b_ceiling_dome_light(r):
    cy(r, 0.2, 0.03, z=-0.03, m=WHITE(), seg=28)
    bl(r, 0.18, 0, 0, -0.03, m=gm((1.0, 0.94, 0.82), 2.2), s=(1, 1, -0.5))
    tor(r, 0.185, 0.012, 0, 0, -0.035, m=BRASS(), seg=28)
    bl(r, 0.015, 0, 0, -0.125, m=BRASS())
    lamp_light(r, 0, -0.1, -0.25, 0.5, (1.0, 0.92, 0.8))


@prop('scifi_ceiling_light', 'Ceiling light (sci-fi)', 'lights', 'ceiling light sci-fi hex panel glowing ring station spaceship', 'scifi', mount='ceiling', solid=False,
      light=L('#9fe6ff', 4), cat='light:Ceiling light')
def b_scifi_ceiling_light(r):
    M.flat(cy(r, 0.55, 0.06, z=-0.06, m=SF_GREY(), seg=6))
    M.flat(cy(r, 0.45, 0.03, z=-0.09, m=SF_DARK(), seg=6))
    tor(r, 0.35, 0.025, 0, 0, -0.095, m=gm((0.55, 0.9, 1.0), 2.5), seg=6, seg2=6)
    M.flat(cy(r, 0.22, 0.02, z=-0.11, m=gm((0.75, 0.95, 1.0), 2.2), seg=6))
    for k in range(6):
        a = R(k * 60 + 30)
        bc(r, 0.08, 0.04, 0.03, x=math.cos(a) * 0.5, y=math.sin(a) * 0.5, z=-0.07, m=SF_WHITE(), rot=(0, 0, k * 60 + 30))
    lamp_light(r, 0, -0.15, -0.35, 1.0, (0.6, 0.9, 1.0))


@prop('hanging_lamp', 'Hanging lamp', 'lights', 'hanging lamp pendant shade ceiling kitchen bar table', 'urban horror', mount='ceiling', solid=False,
      light=L('#ffd8a0', 3), cat='light:Hanging lamp')
def b_hanging_lamp(r):
    cy(r, 0.06, 0.03, z=-0.03, m=BLACK())
    rd(r, (0, 0, -0.03), (0, 0, -0.62), 0.005, BLACK(), seg=5)
    shade = pm((0.08, 0.22, 0.16), 0.3, 0.45)
    tb(r, 0.24, 0.07, 0.008, 0.24, z=-0.86, m=shade)
    cy(r, 0.07, 0.03, z=-0.65, m=shade, seg=20)
    bl(r, 0.06, 0, 0, -0.82, m=gm((1.0, 0.85, 0.55), 2.5), s=(1, 1, 1.2))
    tor(r, 0.24, 0.008, 0, 0, -0.86, m=BRASS(), seg=28)
    lamp_light(r, 0, -0.1, -0.95, 0.4, (1.0, 0.85, 0.6))


@prop('industrial_pendant', 'Industrial pendant lamp', 'lights', 'pendant lamp industrial metal shade warehouse factory hanging', 'urban horror military survival', mount='ceiling', solid=False,
      light=L('#ffe0b0', 4), cat='light:Hanging lamp')
def b_industrial_pendant(r):
    rd(r, (0, 0, 0), (0, 0, -0.7), 0.008, STEEL_D(), seg=5)
    cy(r, 0.05, 0.08, z=-0.78, m=STEEL_D())
    M.dome(r, 0.32, (0, 0, -0.96), (1, 1, 0.55), pm((0.15, 0.25, 0.2), 0.4, 0.45), 'dome')
    tor(r, 0.32, 0.01, 0, 0, -0.96, m=STEEL(), seg=28)
    bl(r, 0.08, 0, 0, -0.93, m=gm((1.0, 0.9, 0.7), 2.5), s=(1, 1, 1.1))
    for k in range(6):
        a = R(k * 60)
        rd(r, (math.cos(a) * 0.09, math.sin(a) * 0.09, -0.86), (math.cos(a) * 0.09, math.sin(a) * 0.09, -1.02), 0.005, STEEL_D(), seg=4)
    tor(r, 0.09, 0.006, 0, 0, -1.02, m=STEEL_D(), seg=12)
    lamp_light(r, 0, -0.1, -1.1, 0.8, (1.0, 0.9, 0.7))


@prop('bare_bulb', 'Bare bulb', 'lights', 'bulb bare hanging cord light cellar basement flickering', 'horror urban survival', size=0.5, mount='ceiling', solid=False,
      light=L('#ffcf80', 2, True), cat='light:Hanging lamp')
def b_bare_bulb(r):
    rd(r, (0, 0, 0), (0.02, 0, -0.65), 0.005, BLACK(), seg=5)
    cy(r, 0.02, 0.06, x=0.02, z=-0.71, m=pm((0.15, 0.13, 0.1), 0.5, 0.5), seg=12)
    bl(r, 0.045, 0.02, 0, -0.77, m=gm((1.0, 0.82, 0.45), 2.8), s=(1, 1, 1.25))
    bl(r, 0.02, 0.02, -0.03, -0.77, m=gm((1.0, 0.95, 0.75), 4))
    lamp_light(r, 0.02, -0.1, -0.8, 0.3, (1.0, 0.8, 0.5))


@prop('chandelier', 'Chandelier', 'lights', 'chandelier candles ceiling hanging iron gold castle hall manor', 'fantasy horror ancient', mount='ceiling', solid=False,
      light=L('#ffc070', 5, True), cat='light:Chandelier;fan:Chandeliers')
def b_chandelier(r):
    iron = IRON()
    for j in range(6):
        tor(r, 0.03, 0.009, 0, 0, -0.04 - j * 0.06, m=iron, rot=(90, 0, (j % 2) * 90), seg=10, seg2=5)
    rd(r, (0, 0, -0.36), (0, 0, -0.95), 0.025, iron)
    bl(r, 0.06, 0, 0, -0.62, m=iron)
    bl(r, 0.08, 0, 0, -0.95, m=iron, s=(1, 1, 0.7))
    tor(r, 0.55, 0.022, 0, 0, -0.9, m=iron, seg=36)
    tor(r, 0.3, 0.015, 0, 0, -0.7, m=iron, seg=28)
    for k in range(8):
        a = R(k * 45 + 22.5)
        x, y = math.cos(a) * 0.55, math.sin(a) * 0.55
        rd(r, (0, 0, -0.62), (x, y, -0.9), 0.012, iron)
        cy(r, 0.035, 0.02, x=x, y=y, z=-0.9, m=iron, seg=12)
        candle(r, x, y, -0.88, 0.12, 0.022, True)
    for k in range(4):
        a = R(k * 90)
        x, y = math.cos(a) * 0.3, math.sin(a) * 0.3
        rd(r, (0, 0, -0.95), (x, y, -0.7), 0.01, iron)
        candle(r, x, y, -0.69, 0.1, 0.02, True)
    lamp_light(r, 0, -0.3, -0.7, 1.5, (1.0, 0.7, 0.35))


@prop('wall_torch', 'Wall torch', 'lights', 'torch wall burning fire sconce dungeon castle flame', 'fantasy horror ancient survival', size=0.5, mount='wall', solid=False,
      light=L('#ff9a40', 3, True), cat='light:Torch;fan:Torches')
def b_wall_torch(r):
    iron = IRON()
    bc(r, 0.09, 0.02, 0.26, y=-0.01, z=-0.06, m=iron)
    for z in (-0.17, 0.05):
        bl(r, 0.012, 0, -0.022, z, m=iron)
    rd(r, (0, -0.02, -0.1), (0, -0.14, -0.06), 0.012, iron)
    tor(r, 0.04, 0.008, 0, -0.14, -0.05, m=iron, seg=14)
    e = E(r, 0, -0.14, -0.05, rx=18)
    cy(e, 0.022, 0.3, z=-0.18, m=pm((0.28, 0.16, 0.07), 0, 0.7), r2=0.03)
    cy(e, 0.04, 0.07, z=0.1, m=pm((0.15, 0.1, 0.06), 0, 0.95), r2=0.045)
    flame(e, 0, 0, 0.16, 0.85, seed=901)
    lamp_light(r, 0, -0.3, 0.15, 0.5, (1.0, 0.55, 0.2))


@prop('standing_torch', 'Standing torch', 'lights', 'torch standing pole fire basket iron outdoor camp temple', 'fantasy ancient survival horror prehistoric', turn=0, elev=10, solid=False,
      light=L('#ff9a40', 4, True), cat='light:Torch;fan:Torches')
def b_standing_torch(r):
    iron = IRON()
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (0, 0, 0.35), (math.cos(a) * 0.22, math.sin(a) * 0.22, 0), 0.016, iron)
    cy(r, 0.02, 1.45, m=iron)
    for k in range(8):
        a = R(k * 45)
        rd(r, (math.cos(a) * 0.05, math.sin(a) * 0.05, 1.42), (math.cos(a) * 0.14, math.sin(a) * 0.14, 1.65), 0.008, iron, seg=4)
    tor(r, 0.14, 0.01, 0, 0, 1.65, m=iron, seg=20)
    tor(r, 0.09, 0.008, 0, 0, 1.52, m=iron, seg=16)
    for k in range(5):
        a = R(k * 72)
        rd(r, (math.cos(a) * 0.08, math.sin(a) * 0.08, 1.5), (math.cos(a + 1) * 0.04, math.sin(a + 1) * 0.04, 1.62), 0.025, pm((0.15, 0.08, 0.04), 0, 0.9))
    flame(r, 0, 0, 1.6, 1.4, seed=902)
    lamp_light(r, 0, -0.3, 1.8, 0.8, (1.0, 0.55, 0.2))


@prop('lantern', 'Oil lantern', 'lights', 'lantern oil hurricane kerosene camping glass handle', 'survival horror fantasy urban', size=0.5, turn=-15, elev=14, solid=False,
      light=L('#ffb060', 2, True), cat='light:Lantern')
def b_lantern(r):
    metal = pm((0.18, 0.2, 0.17), 0.6, 0.5)
    cy(r, 0.09, 0.07, m=metal, r2=0.08, seg=20)
    bl(r, 0.075, 0, 0, 0.16, m=glass((1.0, 0.75, 0.4), 0.45, (1.0, 0.6, 0.25), 1.2), s=(1, 1, 1.25))
    bl(r, 0.015, 0, 0, 0.15, m=gm((1.0, 0.75, 0.3), 4), s=(1, 1, 2))
    for k in range(4):
        a = R(k * 90 + 45)
        rd(r, (math.cos(a) * 0.085, math.sin(a) * 0.085, 0.07), (math.cos(a) * 0.085, math.sin(a) * 0.085, 0.26), 0.006, metal, seg=4)
    cy(r, 0.07, 0.04, z=0.25, m=metal, r2=0.03, seg=20)
    cy(r, 0.03, 0.03, z=0.29, m=metal, seg=12)
    tor(r, 0.09, 0.006, 0, 0, 0.3, m=metal, rot=(90, 0, 0), seg=20)
    cx(r, 0.015, 0.04, x=0.1, z=0.05, m=BRASS(), seg=8)
    lamp_light(r, 0, -0.1, 0.17, 0.25, (1.0, 0.65, 0.3))


@prop('mine_lantern', 'Mine lantern', 'lights', 'mine lantern caged lamp hook tunnel miner wall', 'survival horror urban fantasy', size=0.5, mount='wall', solid=False,
      light=L('#ffc070', 2, True), cat='light:Mine lantern')
def b_mine_lantern(r):
    iron = IRON()
    bc(r, 0.06, 0.02, 0.06, y=-0.01, z=0.15, m=WOOD_OLD())
    rd(r, (0, -0.02, 0.15), (0, -0.12, 0.15), 0.008, iron, seg=6)
    rd(r, (0, -0.12, 0.15), (0, -0.12, 0.11), 0.008, iron, seg=6)
    tor(r, 0.03, 0.006, 0, -0.12, 0.09, m=iron, rot=(90, 0, 0), seg=10)
    e = E(r, 0, -0.12, -0.18)
    cy(e, 0.06, 0.04, m=pm((0.4, 0.25, 0.1), 0.7, 0.45), seg=16)
    cy(e, 0.045, 0.14, z=0.04, m=glass((1.0, 0.8, 0.5), 0.5, (1.0, 0.65, 0.3), 1.2), seg=16)
    cy(e, 0.012, 0.05, z=0.06, m=gm((1.0, 0.75, 0.3), 4), seg=8)
    for k in range(5):
        a = R(k * 72)
        rd(e, (math.cos(a) * 0.05, math.sin(a) * 0.05, 0.04), (math.cos(a) * 0.05, math.sin(a) * 0.05, 0.18), 0.005, iron, seg=4)
    cy(e, 0.06, 0.05, z=0.18, m=pm((0.4, 0.25, 0.1), 0.7, 0.45), r2=0.025, seg=16)
    tor(e, 0.035, 0.006, 0, 0, 0.25, m=iron, rot=(90, 0, 0), seg=12)
    lamp_light(r, 0, -0.25, -0.08, 0.25, (1.0, 0.7, 0.35))


@prop('gas_lamp', 'Gas street lamp', 'lights', 'gas lamp street lamppost victorian old town lantern cast iron', 'urban horror fantasy', size=2.0, tiles=2, turn=-10, elev=8, solid=True,
      light=L('#ffd090', 5, True), cat='light:Gas lamp;urb:Streetlights')
def b_gas_lamp(r):
    iron = pm((0.04, 0.06, 0.05), 0.5, 0.5)
    cy(r, 0.16, 0.12, m=iron, seg=8)
    cy(r, 0.12, 0.5, z=0.12, m=iron, r2=0.07, seg=8)
    cy(r, 0.05, 2.6, z=0.6, m=iron, r2=0.04, seg=12)
    for z in (0.6, 1.4, 3.15):
        tor(r, 0.06, 0.015, 0, 0, z, m=iron, seg=12)
    rd(r, (-0.25, 0, 2.75), (0.25, 0, 2.75), 0.015, iron)
    cy(r, 0.08, 0.06, z=3.2, m=iron, r2=0.13, seg=4)
    M.flat(cy(r, 0.14, 0.35, z=3.26, m=glass((1.0, 0.85, 0.6), 0.5, (1.0, 0.75, 0.4), 1.5), r2=0.18, seg=4))
    for k in range(4):
        a = R(k * 90 + 45)
        rd(r, (math.cos(a) * 0.14, math.sin(a) * 0.14, 3.26), (math.cos(a) * 0.18, math.sin(a) * 0.18, 3.61), 0.012, iron, seg=4)
    M.flat(cy(r, 0.24, 0.15, z=3.61, m=iron, r2=0.05, seg=4))
    bl(r, 0.04, 0, 0, 3.8, m=iron)
    flame(r, 0, 0, 3.32, 0.8, seed=903)
    lamp_light(r, 0, -0.3, 3.45, 1.2, (1.0, 0.75, 0.4))


@prop('street_lamp', 'Street light', 'lights', 'street light lamp post road highway modern city cobra head', 'urban horror military survival', size=3.0, tiles=2, turn=-25, elev=8,
      light=L('#ffe2b0', 6), cat='light:Streetlight;urb:Streetlights',
      notes='Drawn at 43 pixels per map unit (a 128-pixel picture covering 3 units) so the lamp stands about 5.8 m tall.')
def b_street_lamp(r):
    pole = pm((0.35, 0.37, 0.38), 0.7, 0.45)
    cy(r, 0.2, 0.08, m=CONCRETE(), seg=16)
    cy(r, 0.12, 0.6, z=0.08, m=pole, r2=0.1, seg=12)
    cy(r, 0.08, 4.6, z=0.68, m=pole, r2=0.06, seg=12)
    pts = [(0, 0, 5.2), (0.2, 0, 5.45), (0.6, 0, 5.6), (1.5, 0, 5.65)]
    limb(r, pts, 0.06, 0.045, pole)
    e = E(r, 1.75, 0, 5.6, ry=-5)
    bl(e, 0.3, 0, 0, 0, m=pole, s=(1.3, 0.6, 0.25))
    bl(e, 0.24, 0, 0, -0.04, m=gm((1.0, 0.9, 0.7), 2.5), s=(1.25, 0.55, 0.12))
    bx(r, 0.15, 0.12, 0.35, y=-0.08, z=0.25, m=pole, bev=0.01)
    lamp_light(r, 1.75, -0.2, 5.3, 3.0, (1.0, 0.88, 0.65))


@prop('oil_lamp', 'Clay oil lamp', 'lights', 'oil lamp clay ancient flame wick roman greek temple', 'ancient fantasy', size=0.5, turn=-30, elev=24, solid=False,
      light=L('#ffaa50', 2, True), cat='anc:Oil lamps;light:Candle')
def b_oil_lamp(r):
    clay = CLAY()
    cy(r, 0.06, 0.06, x=0.08, y=0.0, m=clay, r2=0.04, seg=16)
    bl(r, 0.13, 0, 0, 0.02, m=clay, s=(1, 1, 0.38))
    bl(r, 0.05, -0.14, 0, 0.04, m=clay, s=(1.3, 0.8, 0.45))
    cy(r, 0.04, 0.02, z=0.065, m=pm((0.1, 0.05, 0.02), 0, 0.5), seg=14)
    tor(r, 0.06, 0.01, 0, 0, 0.065, m=clay, seg=18)
    rd(r, (0.11, 0, 0.04), (0.16, 0, 0.1), 0.012, clay)
    flame(r, -0.18, 0, 0.05, 0.4, seed=904)
    cy(r, 0.2, 0.05, x=0.0, m=SAND_ST(), seg=20)
    lamp_light(r, -0.18, -0.12, 0.15, 0.2, (1.0, 0.6, 0.25))


@prop('wall_sconce', 'Wall sconce', 'lights', 'sconce wall lamp light hotel hallway manor uplighter', 'urban horror fantasy', size=0.5, mount='wall', solid=False,
      light=L('#ffd8a0', 3), cat='light:Wall sconce')
def b_wall_sconce(r):
    cx(r, 0.06, 0.02, y=-0.01, z=-0.05, m=BRASS(), axis='Y', seg=20)
    rd(r, (0, -0.02, -0.05), (0, -0.12, -0.02), 0.012, BRASS())
    cy(r, 0.03, 0.04, y=-0.13, z=-0.04, m=BRASS(), seg=14)
    tb(r, 0.05, 0.11, 0.006, 0.12, y=-0.13, z=0.0, m=glass((1.0, 0.92, 0.78), 0.7, (1.0, 0.85, 0.6), 1.6), seg=20)
    bl(r, 0.035, 0, -0.13, 0.05, m=gm((1.0, 0.85, 0.55), 2.5))
    lamp_light(r, 0, -0.2, 0.1, 0.3, (1.0, 0.85, 0.6))


@prop('alarm_light_red', 'Red alarm light', 'lights', 'alarm light red rotating siren lockdown warning wall', 'horror scifi military urban', size=0.5, mount='wall', solid=False,
      light=L('#ff3020', 3, True), cat='light:Red alarm light')
def b_alarm_light_red(r):
    bc(r, 0.16, 0.03, 0.12, y=-0.015, m=STEEL_D(), bev=0.006)
    cx(r, 0.065, 0.05, y=-0.055, m=STEEL_D(), axis='Y', seg=20)
    bl(r, 0.06, 0, -0.08, 0, m=glass((1.0, 0.15, 0.08), 0.65, (1.0, 0.1, 0.05), 2.2), s=(1, 1.1, 1))
    bl(r, 0.025, 0, -0.12, 0.0, m=gm((1.0, 0.5, 0.4), 3))
    for k in range(4):
        a = R(k * 45)
        rd(r, (0, -0.06, 0), (math.cos(a) * 0.07, -0.08 - 0.04 * abs(math.sin(a)), math.sin(a) * 0.07), 0.004, STEEL_D(), seg=4)
    lamp_light(r, 0, -0.25, 0, 0.3, (1.0, 0.15, 0.08))


@prop('security_light_blue', 'Blue security light', 'lights', 'security light blue bulkhead lamp wall police checkpoint lab', 'scifi military urban horror', size=0.5, mount='wall', solid=False,
      light=L('#3060ff', 3), cat='light:Blue security light')
def b_security_light_blue(r):
    bc(r, 0.3, 0.05, 0.14, y=-0.025, m=SF_GREY(), bev=0.01)
    bc(r, 0.26, 0.02, 0.1, y=-0.055, m=glass((0.2, 0.35, 1.0), 0.7, (0.15, 0.3, 1.0), 2.5), bev=0.006)
    for k in range(5):
        bc(r, 0.008, 0.012, 0.1, x=-0.1 + k * 0.05, y=-0.068, m=SF_DARK(), bev=0)
    lamp_light(r, 0, -0.2, 0, 0.35, (0.2, 0.35, 1.0))


@prop('indicator_panel', 'Indicator lights', 'lights', 'indicator green light status panel lamp ready go signal', 'scifi military urban', size=0.5, mount='wall', solid=False,
      light=L('#40ff70', 1), cat='light:Green indicator')
def b_indicator_panel(r):
    bc(r, 0.36, 0.03, 0.22, y=-0.015, m=SF_GREY(), bev=0.008)
    cx(r, 0.04, 0.03, x=-0.1, y=-0.04, z=0.02, m=CHROME(), axis='Y', seg=16)
    bl(r, 0.034, -0.1, -0.055, 0.02, m=gm((0.25, 1.0, 0.35), 2.6), s=(1, 0.6, 1))
    for k, c in enumerate(((0.25, 1.0, 0.35), (0.25, 1.0, 0.35), (0.12, 0.25, 0.12), (1.0, 0.6, 0.1))):
        cx(r, 0.016, 0.01, x=0.03 + k * 0.045, y=-0.035, z=0.05, m=gm(c, 2.4) if k != 2 else pm(c, 0, 0.4), axis='Y', seg=12)
    for k in range(3):
        bc(r, 0.12, 0.004, 0.012, x=0.08, y=-0.032, z=-0.01 - k * 0.025, m=pm((0.5, 0.52, 0.5), 0, 0.6), bev=0)
    lamp_light(r, -0.1, -0.15, 0.02, 0.15, (0.25, 1.0, 0.35))


@prop('floodlight_wall', 'Industrial floodlight', 'lights', 'floodlight flood lamp industrial yard wall bright halogen', 'urban military survival horror', size=0.5, mount='wall', solid=False,
      light=L('#f4f0e0', 5), cat='light:Industrial floodlight')
def b_floodlight_wall(r):
    bc(r, 0.08, 0.02, 0.1, y=-0.01, z=0.05, m=STEEL_D())
    rd(r, (0, -0.02, 0.05), (0, -0.1, 0.05), 0.015, STEEL_D())
    e = E(r, 0, -0.14, 0.02, rx=-25)
    for sx in (-1, 1):
        bc(e, 0.012, 0.08, 0.05, x=sx * 0.17, y=0.05, z=0.03, m=STEEL_D(), bev=0)
    bc(e, 0.32, 0.1, 0.24, z=-0.02, m=pm((0.12, 0.13, 0.14), 0.4, 0.5), bev=0.01)
    bc(e, 0.28, 0.012, 0.2, y=-0.052, z=-0.02, m=gm((1.0, 0.97, 0.88), 2.6), bev=0)
    for k in range(5):
        bc(e, 0.3, 0.008, 0.008, y=0.04, z=-0.12 + k * 0.05, m=STEEL_D(), bev=0)
    lamp_light(r, 0, -0.35, -0.1, 0.8, (1.0, 0.96, 0.88))


@prop('spotlight', 'Spotlight', 'lights', 'spotlight stage theatre tripod lamp studio beam', 'urban horror military', turn=-35, elev=10, solid=False,
      light=L('#fff4d0', 5), cat='light:Spotlight')
def b_spotlight(r):
    st = BLACK()
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (0, 0, 0.75), (math.cos(a) * 0.4, math.sin(a) * 0.4, 0), 0.016, st)
    cy(r, 0.02, 0.6, z=0.7, m=STEEL())
    rd(r, (-0.18, 0, 1.3), (0.18, 0, 1.3), 0.015, st)
    for sx in (-1, 1):
        rd(r, (sx * 0.18, 0, 1.3), (sx * 0.18, 0, 1.48), 0.015, st)
    e = E(r, 0, 0, 1.48, rx=-12)
    cx(e, 0.14, 0.45, y=0.05, m=st, axis='Y', seg=20)
    cx(e, 0.15, 0.04, y=-0.17, m=st, axis='Y', seg=20)
    cx(e, 0.12, 0.01, y=-0.19, m=gm((1.0, 0.96, 0.85), 2.8), axis='Y', seg=20)
    for sx in (-1, 1):
        bc(e, 0.01, 0.1, 0.22, x=sx * 0.16, y=-0.24, m=st, rot=(0, 0, sx * 20), bev=0)
    cy(e, 0.05, 0.05, y=0.3, z=0.12, m=st)
    lamp_light(r, 0, -0.5, 1.48, 1.0, (1.0, 0.95, 0.8))


@prop('neon_sign', 'Neon sign "OPEN"', 'lights', 'neon sign open glowing tubes shop bar diner night pink', 'urban horror', mount='wall', solid=False,
      light=L('#ff40a0', 3, True), cat='light:Neon sign')
def b_neon_sign(r):
    bc(r, 1.4, 0.03, 0.52, y=-0.015, m=pm((0.03, 0.03, 0.04), 0.2, 0.6), bev=0.01)
    pink, blue = gm((1.0, 0.2, 0.6), 2.6), gm((0.25, 0.8, 1.0), 2.6)
    y, t = -0.05, 0.016
    h = 0.32

    def seg(m, a, b):
        rd(r, (a[0], y, a[1]), (b[0], y, b[1]), t, m, seg=6)
        bl(r, t, a[0], y, a[1], m=m)
        bl(r, t, b[0], y, b[1], m=m)
    z0 = -h / 2
    x = -0.52
    tor(r, 0.13, t, x + 0.1, y, 0.0, m=pink, rot=(90, 0, 0), seg=24, seg2=6)
    x = -0.2
    seg(pink, (x, z0), (x, z0 + h))
    seg(pink, (x, z0 + h), (x + 0.12, z0 + h))
    seg(pink, (x + 0.12, z0 + h), (x + 0.17, z0 + h - 0.07))
    seg(pink, (x + 0.17, z0 + h - 0.07), (x + 0.12, z0 + h * 0.5))
    seg(pink, (x + 0.12, z0 + h * 0.5), (x, z0 + h * 0.5))
    x = 0.06
    seg(pink, (x, z0), (x, z0 + h))
    for zz in (z0, z0 + h * 0.5, z0 + h):
        seg(pink, (x, zz), (x + 0.16 - (zz == z0 + h * 0.5) * 0.04, zz))
    x = 0.33
    seg(pink, (x, z0), (x, z0 + h))
    seg(pink, (x, z0 + h), (x + 0.18, z0))
    seg(pink, (x + 0.18, z0), (x + 0.18, z0 + h))
    for sx in (-1, 1):
        seg(blue, (sx * 0.64, -0.22), (sx * 0.64, 0.22))
    seg(blue, (-0.64, 0.22), (0.64, 0.22))
    seg(blue, (-0.64, -0.22), (0.64, -0.22))
    lamp_light(r, 0, -0.3, 0, 0.6, (1.0, 0.3, 0.65))


@prop('led_strip', 'LED strip light', 'lights', 'led strip light wall glowing line modern sci-fi accent', 'scifi urban', mount='wall', solid=False,
      light=L('#60e0ff', 3), cat='light:LED strip')
def b_led_strip(r):
    bc(r, 1.8, 0.03, 0.06, y=-0.015, m=pm((0.6, 0.62, 0.64), 0.9, 0.3), bev=0.004)
    bc(r, 1.76, 0.012, 0.03, y=-0.034, m=gm((0.45, 0.9, 1.0), 2.6), bev=0)
    for sx in (-1, 1):
        bc(r, 0.02, 0.035, 0.07, x=sx * 0.9, y=-0.018, m=SF_GREY(), bev=0.004)
    lamp_light(r, 0, -0.15, 0, 0.5, (0.45, 0.9, 1.0))


@prop('reactor_light', 'Reactor light column', 'lights', 'reactor light column glowing energy tube core plasma sci-fi pillar', 'scifi', turn=0, elev=10,
      light=L('#50ff90', 5), cat='light:Reactor light;light:Energy light')
def b_reactor_light(r):
    M.flat(cy(r, 0.42, 0.22, m=SF_GREY(), r2=0.36, seg=8))
    M.flat(cy(r, 0.32, 0.08, z=0.22, m=SF_DARK(), seg=8))
    cy(r, 0.2, 1.3, z=0.3, m=glass((0.3, 1.0, 0.55), 0.5, (0.25, 1.0, 0.5), 2.2), seg=20)
    cy(r, 0.08, 1.3, z=0.3, m=gm((0.7, 1.0, 0.8), 3), seg=12)
    for z in (0.6, 0.95, 1.3):
        tor(r, 0.215, 0.03, 0, 0, z, m=SF_GREY(), seg=24, seg2=6)
    M.flat(cy(r, 0.32, 0.08, z=1.6, m=SF_DARK(), seg=8))
    M.flat(cy(r, 0.36, 0.2, z=1.68, m=SF_GREY(), r2=0.3, seg=8))
    for k in range(4):
        a = R(k * 90 + 45)
        rd(r, (math.cos(a) * 0.32, math.sin(a) * 0.32, 0.25), (math.cos(a) * 0.32, math.sin(a) * 0.32, 1.65), 0.03, SF_GREY())
    lamp_light(r, 0, -0.4, 1.0, 1.2, (0.3, 1.0, 0.55))


@prop('energy_lamp', 'Energy orb lamp', 'lights', 'energy orb lamp wall sci-fi plasma ring glowing violet', 'scifi fantasy', size=0.5, mount='wall', solid=False,
      light=L('#b070ff', 3, True), cat='light:Energy light')
def b_energy_lamp(r):
    M.flat(cx(r, 0.16, 0.03, y=-0.015, m=SF_GREY(), axis='Y', seg=6))
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (math.cos(a) * 0.13, -0.03, math.sin(a) * 0.13), (math.cos(a) * 0.12, -0.11, math.sin(a) * 0.12), 0.012, SF_GREY())
    tor(r, 0.13, 0.012, 0, -0.11, 0, m=SF_WHITE(), rot=(90, 0, 0), seg=24, seg2=6)
    bl(r, 0.075, 0, -0.11, 0, m=glass((0.7, 0.4, 1.0), 0.6, (0.65, 0.35, 1.0), 2.2))
    bl(r, 0.035, 0, -0.13, 0, m=gm((0.95, 0.85, 1.0), 3))
    lamp_light(r, 0, -0.25, 0, 0.35, (0.7, 0.4, 1.0))


@prop('bioluminescent_pods', 'Glowing alien pods', 'lights', 'bioluminescence alien glowing pods plants stalks cave organic light', 'scifi fantasy horror prehistoric', turn=0, elev=12, solid=False,
      light=L('#40ffd0', 3), cat='light:Alien bioluminescence')
def b_bioluminescent_pods(r):
    stalk = nmat((0.08, 0.12, 0.14), (0.15, 0.22, 0.25), 8)
    glowm = glass((0.3, 1.0, 0.85), 0.6, (0.25, 1.0, 0.8), 2.0)
    rnd = random.Random(905)
    clump(r, 0.35, 0, 0, 0.0, s=(1.3, 1, 0.25), m=stalk, seed=906, rough=0.25)
    for k in range(9):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0.05, 0.35)
        h = rnd.uniform(0.35, 1.3)
        x, y = math.cos(a) * d, math.sin(a) * d * 0.7
        pts = [(x, y, 0.05), (x + rnd.uniform(-0.08, 0.08), y, h * 0.5), (x + rnd.uniform(-0.12, 0.12), y, h)]
        limb(r, pts, 0.025, 0.012, stalk)
        bl(r, rnd.uniform(0.05, 0.09), *pts[-1], m=glowm, s=(1, 1, 1.4))
    for k in range(10):
        a = rnd.uniform(0, math.tau)
        bl(r, 0.025, math.cos(a) * 0.4, math.sin(a) * 0.3, 0.05, m=glowm)
    lamp_light(r, 0, -0.4, 0.8, 0.6, (0.3, 1.0, 0.85))


@prop('crystal_lamp', 'Floating magic crystal', 'lights', 'magic crystal floating glowing pedestal arcane mana light', 'fantasy scifi ancient', turn=-10, elev=12,
      light=L('#70b0ff', 4, True), cat='light:Magical crystal')
def b_crystal_lamp(r):
    st = pm((0.3, 0.29, 0.32), 0, 0.85)
    M.flat(cy(r, 0.3, 0.15, m=st, r2=0.26, seg=8))
    M.flat(cy(r, 0.16, 0.6, z=0.15, m=st, r2=0.13, seg=8))
    M.flat(cy(r, 0.22, 0.1, z=0.75, m=st, r2=0.26, seg=8))
    for k in range(4):
        a = R(k * 90 + 45)
        bc(r, 0.04, 0.04, 0.04, x=math.cos(a) * 0.2, y=math.sin(a) * 0.2, z=0.87, m=gm((0.45, 0.7, 1.0), 2.5), rot=(45, 0, k * 90), bev=0)
    cr = glass((0.35, 0.6, 1.0), 0.85, (0.35, 0.6, 1.0), 0.8)
    e = E(r, 0, 0, 1.15, rz=20)
    M.flat(cy(e, 0.1, 0.2, m=cr, seg=6))
    M.flat(cy(e, 0.1, 0.18, z=0.2, m=cr, r2=0.0, seg=6))
    M.flat(cy(E(e, rx=180), 0.1, 0.14, m=cr, r2=0.0, seg=6))
    bl(r, 0.03, 0, -0.06, 1.25, m=gm((0.8, 0.92, 1.0), 2.0))
    for k in range(6):
        a = R(k * 60)
        bl(r, 0.012, math.cos(a) * 0.2, math.sin(a) * 0.2, 1.1 + (k % 3) * 0.1, m=gm((0.5, 0.75, 1.0), 2.5))
    lamp_light(r, 0, -0.3, 1.25, 0.6, (0.4, 0.65, 1.0))


@prop('vehicle_headlight', 'Vehicle headlight lamp', 'lights', 'headlight vehicle lamp round chrome off-road truck jeep spotlight', 'urban military survival horror', size=0.5, mount='wall', solid=False,
      light=L('#fff8e8', 4), cat='light:Vehicle headlight')
def b_vehicle_headlight(r):
    bc(r, 0.1, 0.03, 0.04, y=-0.015, z=-0.13, m=STEEL_D())
    rd(r, (0, -0.03, -0.13), (0, -0.1, -0.1), 0.014, STEEL_D())
    shell = pm((0.1, 0.1, 0.11), 0.3, 0.5)
    cy(E(r, 0, -0.08, 0, rx=90), 0.11, 0.1, m=shell, r2=0.15, seg=24)
    cx(r, 0.125, 0.01, y=-0.185, m=pm((0.78, 0.74, 0.55), 0.1, 0.25), axis='Y', seg=24)
    tor(r, 0.14, 0.022, 0, -0.19, 0, m=pm((0.5, 0.5, 0.52), 0.6, 0.35), rot=(90, 0, 0), seg=24)
    for k in range(3):
        bc(r, 0.22, 0.004, 0.01, y=-0.198, z=-0.06 + k * 0.06, m=pm((0.55, 0.5, 0.4), 0.2, 0.5), bev=0)
    bl(r, 0.035, 0, -0.2, 0, m=gm((1.0, 0.95, 0.75), 1.6), s=(1, 0.4, 1))


@prop('strobe_light', 'Strobe light', 'lights', 'strobe light flashing xenon alarm white wall emergency', 'scifi military urban horror', size=0.5, mount='wall', solid=False,
      light=L('#ffffff', 3, True), cat='light:Flashing strobe')
def b_strobe_light(r):
    bc(r, 0.16, 0.04, 0.22, y=-0.02, m=pm((0.6, 0.06, 0.05), 0.2, 0.5), bev=0.01)
    bc(r, 0.13, 0.03, 0.1, y=-0.05, z=0.04, m=glass((1.0, 1.0, 1.0), 0.6, (1.0, 1.0, 1.0), 2.4), bev=0.01)
    bc(r, 0.1, 0.004, 0.03, y=-0.042, z=-0.06, m=WHITE(), bev=0)
    lamp_light(r, 0, -0.2, 0.04, 0.3, (1.0, 1.0, 1.0))


@prop('emergency_twin_light', 'Emergency twin-head light', 'lights', 'emergency light twin head battery lamp power cut exit wall', 'urban horror military scifi', size=0.5, mount='wall', solid=False,
      light=L('#fff2d0', 4), cat='light:Emergency light')
def b_emergency_twin_light(r):
    bc(r, 0.32, 0.08, 0.14, y=-0.04, z=-0.04, m=WHITE(), bev=0.012)
    bc(r, 0.06, 0.004, 0.02, x=-0.09, y=-0.081, z=-0.04, m=gm((1.0, 0.2, 0.1), 2.5), bev=0)
    bc(r, 0.12, 0.004, 0.015, x=0.06, y=-0.081, z=-0.06, m=pm((0.15, 0.15, 0.15), 0, 0.5), bev=0)
    for sx in (-1, 1):
        e = E(r, sx * 0.11, -0.07, 0.07, rz=sx * 25, rx=-15)
        rd(e, (0, 0, -0.04), (0, 0, 0.0), 0.012, WHITE())
        cy(E(e, 0, -0.04, 0.03, rx=90), 0.045, 0.08, m=WHITE(), r2=0.055, seg=16)
        cx(e, 0.05, 0.006, y=-0.123, z=0.03, m=gm((1.0, 0.96, 0.85), 2.6), axis='Y', seg=16)
    lamp_light(r, 0, -0.3, 0.05, 0.5, (1.0, 0.95, 0.82))


@prop('fire_pit', 'Fire pit', 'lights', 'fire pit stone ring burning logs outdoor camp hearth', 'survival fantasy ancient prehistoric horror', turn=0, elev=18,
      light=L('#ff9040', 5, True), cat='light:Fire pit')
def b_fire_pit(r):
    for k in range(12):
        a = R(k * 30)
        M.rock(r, (0.12, 0.1, 0.1), (math.cos(a) * 0.5, math.sin(a) * 0.5, 0), (0, 0, k * 40), ROCKM(), seed=910 + k)
    cy(r, 0.45, 0.03, m=pm((0.04, 0.03, 0.03), 0, 1), seg=24)
    for k in range(4):
        a = R(k * 45 + 10)
        rd(r, (-math.cos(a) * 0.3, -math.sin(a) * 0.3, 0.06), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.1), 0.05, pm((0.08, 0.05, 0.03), 0, 0.9))
    rnd = random.Random(911)
    for k in range(10):
        bl(r, 0.04, rnd.uniform(-0.25, 0.25), rnd.uniform(-0.2, 0.2), 0.05, m=gm((1.0, rnd.uniform(0.25, 0.45), 0.05), 2.5))
    flame(r, 0, 0, 0.08, 2.2, seed=912)
    lamp_light(r, 0, -0.4, 0.5, 1.2, (1.0, 0.55, 0.2))


@prop('campfire', 'Campfire', 'lights', 'campfire fire logs stones camp cooking outdoor', 'survival fantasy military prehistoric horror', size=0.5, turn=0, elev=18, solid=False,
      light=L('#ff9040', 4, True), cat='light:Campfire')
def b_campfire(r):
    for k in range(8):
        a = R(k * 45)
        M.rock(r, (0.06, 0.05, 0.05), (math.cos(a) * 0.22, math.sin(a) * 0.22, 0), (0, 0, k * 40), ROCKM(), seed=920 + k)
    for k in range(5):
        a = R(k * 72)
        rd(r, (math.cos(a) * 0.17, math.sin(a) * 0.17, 0.02), (0, 0, 0.25), 0.025, BARK())
    flame(r, 0, 0, 0.03, 1.2, seed=921)
    lamp_light(r, 0, -0.25, 0.3, 0.5, (1.0, 0.55, 0.2))


@prop('bonfire', 'Bonfire', 'lights', 'bonfire big fire pile burning logs festival beacon', 'survival fantasy ancient prehistoric horror', turn=0, elev=12, solid=True,
      light=L('#ff8030', 7, True), cat='light:Bonfire')
def b_bonfire(r):
    rnd = random.Random(930)
    for k in range(14):
        a = R(k * 360 / 14 + rnd.uniform(-8, 8))
        rd(r, (math.cos(a) * 0.55, math.sin(a) * 0.5, 0.02), (math.cos(a) * 0.05, math.sin(a) * 0.05, 1.0 + rnd.uniform(-0.1, 0.1)), 0.04, BARK())
    for k in range(8):
        a = rnd.uniform(0, math.pi)
        rd(r, (math.cos(a) * 0.6, math.sin(a) * 0.4 - 0.2, 0.05), (-math.cos(a) * 0.3, -math.sin(a) * 0.2, 0.08), 0.05, BARK())
    flame(r, 0, 0, 0.15, 3.6, seed=931)
    flame(r, -0.2, -0.1, 0.1, 2.2, seed=932)
    flame(r, 0.2, -0.05, 0.1, 2.0, seed=933)
    lamp_light(r, 0, -0.6, 0.8, 2.5, (1.0, 0.5, 0.18))


@prop('lava_rocks', 'Lava rocks', 'lights', 'lava rocks glowing magma cracks volcanic hot molten light', 'fantasy prehistoric scifi horror survival', turn=0, elev=16,
      light=L('#ff5010', 4), cat='light:Lava illumination')
def b_lava_rocks(r):
    cy(r, 0.6, 0.04, m=gm((1.0, 0.35, 0.04), 2.6), seg=24)
    cy(r, 0.4, 0.045, m=gm((1.0, 0.65, 0.15), 3), seg=20)
    dark = nmat((0.04, 0.035, 0.035), (0.12, 0.1, 0.09), 8)
    for k, (x, y, s_) in enumerate(((-0.35, 0.15, 0.28), (0.3, 0.2, 0.24), (0.05, -0.38, 0.18), (0.45, -0.25, 0.14), (-0.45, -0.25, 0.16), (0.0, 0.42, 0.2))):
        M.rock(r, (s_, s_ * 0.9, s_ * 0.8), (x, y, 0), (0, 0, k * 50), dark, seed=940 + k)
    lamp_light(r, 0, -0.3, 0.3, 1.0, (1.0, 0.4, 0.1))


@prop('underwater_light', 'Underwater lamp', 'lights', 'underwater light pool lamp sealed bulkhead submarine porthole aquarium', 'scifi survival urban', size=0.5, mount='wall', solid=False,
      light=L('#40c8ff', 4), cat='light:Underwater light')
def b_underwater_light(r):
    cx(r, 0.18, 0.04, y=-0.02, m=CHROME(), axis='Y', seg=24)
    cx(r, 0.14, 0.03, y=-0.05, m=glass((0.35, 0.8, 1.0), 0.6, (0.3, 0.75, 1.0), 2.4), axis='Y', seg=24)
    for k in range(8):
        a = R(k * 45)
        cx(r, 0.012, 0.02, x=math.cos(a) * 0.16, y=-0.045, z=math.sin(a) * 0.16, m=STEEL(), axis='Y', seg=8)
    for k in range(3):
        bc(r, 0.28, 0.012, 0.012, y=-0.07, z=-0.07 + k * 0.07, m=STEEL(), bev=0)
    lamp_light(r, 0, -0.25, 0, 0.5, (0.3, 0.75, 1.0))


@prop('holo_projector', 'Hologram light', 'lights', 'hologram projector light beam emitter sci-fi floating glowing icon', 'scifi', size=0.5, turn=0, elev=14, solid=False,
      light=L('#40e0ff', 3), cat='light:Holographic light')
def b_holo_projector(r):
    M.flat(cy(r, 0.2, 0.06, m=SF_GREY(), r2=0.17, seg=8))
    cy(r, 0.1, 0.012, z=0.06, m=gm(CYAN, 2.5), seg=16)
    cy(r, 0.09, 0.55, z=0.07, m=holo(CYAN, 0.8), r2=0.2, seg=20)
    e = E(r, 0, 0, 0.45, rz=30)
    M.flat(cy(e, 0.08, 0.1, m=holo(CYAN, 1.6), r2=0.0, seg=4))
    M.flat(cy(E(e, rx=180), 0.08, 0.1, m=holo(CYAN, 1.6), r2=0.0, seg=4))
    tor(r, 0.13, 0.006, 0, 0, 0.45, m=gm(CYAN, 2.5), seg=24, seg2=4)
    lamp_light(r, 0, -0.2, 0.4, 0.3, (0.3, 0.9, 1.0))


@prop('moonbeam', 'Moonlit window', 'lights', 'moonlight window night arched pale blue glow moon light source', 'horror fantasy survival ancient urban', mount='wall', solid=False,
      light=L('#9fb8ff', 4), cat='light:Moonlight source', notes='An arched window glowing with pale moonlight; pair it with a night sky.')
def b_moonbeam(r):
    stone = pm((0.32, 0.31, 0.3), 0, 0.85)
    lead = pm((0.08, 0.08, 0.09), 0.4, 0.6)
    pane = gm((0.32, 0.42, 0.8), 0.9)
    w, h = 0.8, 1.0
    bc(r, w, 0.02, h, y=-0.01, z=-0.2, m=pane, bev=0)
    cx(r, w / 2, 0.02, y=-0.01, z=0.3, m=pane, axis='Y', seg=24)
    bc(r, w + 0.2, 0.08, 0.1, y=-0.04, z=-0.75, m=stone, bev=0.01)
    for sx in (-1, 1):
        bc(r, 0.1, 0.06, h, x=sx * (w / 2 + 0.05), y=-0.03, z=-0.2, m=stone, bev=0.01)
    for k in range(13):
        a0, a1 = R(k * 15), R(k * 15 + 15)
        rr = w / 2 + 0.05
        rd(r, (math.cos(a0) * rr, -0.03, 0.3 + math.sin(a0) * rr), (math.cos(a1) * rr, -0.03, 0.3 + math.sin(a1) * rr), 0.05, stone, seg=6)
    bc(r, 0.04, 0.03, h + w / 2, y=-0.025, z=-0.2 + (w / 4), m=lead, bev=0)
    for k in range(4):
        bc(r, w, 0.03, 0.03, y=-0.025, z=-0.55 + k * 0.25, m=lead, bev=0)
    for sx in (-1, 1):
        bc(r, 0.025, 0.03, h, x=sx * w / 4, y=-0.025, z=-0.2, m=lead, bev=0)
    lamp_light(r, 0, -0.4, 0, 0.8, (0.65, 0.75, 1.0))

@prop('brazier_tripod', 'Tripod brazier', 'lights', 'brazier tripod fire bowl iron temple burning coals', 'ancient fantasy horror survival', turn=0, elev=12,
      light=L('#ff9040', 4, True), cat='anc:Braziers;light:Ancient brazier')
def b_brazier_tripod(r):
    br = BRONZE()
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (math.cos(a) * 0.1, math.sin(a) * 0.1, 0.75), (math.cos(a) * 0.32, math.sin(a) * 0.32, 0.0), 0.025, br)
        bl(r, 0.035, math.cos(a) * 0.32, math.sin(a) * 0.32, 0.02, m=br, s=(1, 1, 0.6))
    tor(r, 0.15, 0.012, 0, 0, 0.35, m=br, seg=20)
    tb(r, 0.12, 0.32, 0.015, 0.22, z=0.75, m=br, seg=24)
    cy(r, 0.12, 0.02, z=0.75, m=br, seg=20)
    tor(r, 0.32, 0.02, 0, 0, 0.97, m=br, seg=28)
    rnd = random.Random(960)
    for k in range(12):
        bl(r, 0.05, rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.2), 0.92, m=gm((1.0, rnd.uniform(0.25, 0.5), 0.05), 2.6))
    flame(r, 0, 0, 0.92, 2.0, seed=961)
    lamp_light(r, 0, -0.4, 1.3, 1.0, (1.0, 0.55, 0.2))


@prop('candlestick', 'Candlestick', 'lights', 'candlestick candle holder brass single light table', 'horror fantasy ancient urban', size=0.5, turn=0, elev=12, solid=False,
      light=L('#ffb060', 2, True), cat='light:Candle;hor:Candles')
def b_candlestick(r):
    br = BRASS()
    cy(r, 0.08, 0.02, m=br, seg=20)
    cy(r, 0.05, 0.03, z=0.02, m=br, r2=0.02, seg=16)
    cy(r, 0.015, 0.16, z=0.05, m=br, seg=12)
    bl(r, 0.03, 0, 0, 0.12, m=br, s=(1, 1, 0.6))
    tb(r, 0.03, 0.06, 0.006, 0.02, z=0.21, m=br, seg=16)
    candle(r, 0, 0, 0.22, 0.2, 0.022, True)
    for k in range(3):
        bl(r, 0.01, 0.018 * (k - 1), -0.015, 0.4 - k * 0.04, m=pm((0.8, 0.78, 0.7), 0, 0.5), s=(1, 1, 2))
    tor(r, 0.06, 0.008, 0.08, 0, 0.03, m=br, rot=(90, 0, 0), seg=14)
    lamp_light(r, 0, -0.1, 0.5, 0.15, (1.0, 0.65, 0.3))


# --------------------------------------------------------------------- street and urban

def PAINT(rgb, rough=0.45):
    return pm(rgb, 0.3, rough)


def GLASS_W():
    return glass((0.55, 0.68, 0.72), 0.3)


@prop('park_bench', 'Park bench', 'urban', 'bench park seat wooden slats cast iron street furniture', 'urban horror survival', turn=-22, elev=14,
      cat='urb:Park benches;urb:Street furniture')
def b_park_bench(r):
    iron, wood = pm((0.05, 0.07, 0.05), 0.5, 0.5), pm((0.4, 0.24, 0.1), 0, 0.6)
    for sx in (-1, 1):
        e = E(r, sx * 0.8, 0, 0)
        plate(E(e, rz=90), [(-0.28, 0), (-0.2, 0), (-0.18, 0.4), (0.18, 0.4), (0.22, 0), (0.3, 0), (0.25, 0.45), (0.3, 0.85), (0.24, 0.87), (0.17, 0.48), (-0.24, 0.48)], 0.04, y=0.02, m=iron)
        rd(e, (0, -0.25, 0.62), (0, 0.18, 0.62), 0.02, iron)
        rd(e, (0, -0.25, 0.62), (0, -0.25, 0.42), 0.02, iron)
    for k in range(4):
        bx(r, 1.75, 0.08, 0.035, y=-0.17 + k * 0.1, z=0.42, m=wood, bev=0.006)
    for k in range(3):
        e = E(r, 0, 0.2 + k * 0.015, 0.55 + k * 0.11, rx=-15)
        bx(e, 1.75, 0.035, 0.08, m=wood, bev=0.006)


@prop('traffic_light', 'Traffic lights', 'urban', 'traffic light signal stop go red amber green junction pole road', 'urban horror military', size=2.0, tiles=2, turn=-20, elev=8,
      light=L('#ff3020', 1), cat='urb:Traffic lights')
def b_traffic_light(r):
    pole, black = pm((0.25, 0.27, 0.27), 0.6, 0.45), pm((0.04, 0.04, 0.04), 0.2, 0.5)
    cy(r, 0.14, 0.1, m=CONCRETE(), seg=16)
    cy(r, 0.07, 3.2, z=0.1, m=pole, r2=0.055, seg=14)
    for z0 in (3.2, 1.9):
        e = E(r, 0, -0.08, z0 - 0.5 if z0 > 3 else z0 - 0.6)
        bx(e, 0.32, 0.26, 0.95 if z0 > 3 else 0.7, m=black, bev=0.02)
        lamps = ((1.0, 0.1, 0.05), (0.35, 0.22, 0.02), (0.05, 0.25, 0.08)) if z0 > 3 else ((1.0, 0.1, 0.05), (0.05, 0.25, 0.08))
        n = len(lamps)
        hh = 0.95 if z0 > 3 else 0.7
        for k, c in enumerate(lamps):
            z = hh - (k + 0.5) * hh / n
            lit = k == 0
            cx(e, 0.1, 0.02, y=-0.135, z=z, m=gm(c, 2.8) if lit else pm(c, 0, 0.3), axis='Y', seg=20)
            bc(e, 0.26, 0.12, 0.012, y=-0.19, z=z + 0.11, m=black, rot=(-10, 0, 0), bev=0)
    bx(r, 0.18, 0.12, 0.25, y=-0.09, z=1.0, m=pm((0.6, 0.55, 0.15), 0.3, 0.5), bev=0.01)


@prop('dumpster', 'Dumpster', 'urban', 'dumpster skip bin trash waste alley rubbish container green', 'urban horror survival', turn=-24, elev=16,
      cat='urb:Dumpsters', fit=True)
def b_dumpster(r):
    green, steel = PAINT((0.08, 0.22, 0.12)), STEEL_D()
    slab(r, [(-0.9, -0.5), (0.9, -0.5), (0.9, 0.55), (-0.9, 0.55)], 0.06, z=0.12, m=green)
    pts = [(-0.55, 0.0), (0.55, 0.0), (0.6, 1.25), (-0.6, 1.25)]
    for sx in (-1, 1):
        plate(E(r, sx * 0.9, 0, 0.12, rz=90), [(-0.5, 0), (0.55, 0), (0.6, 1.15), (-0.6, 1.05)], 0.05, y=0.025, m=green)
    plate(r, [(-0.9, 0), (0.9, 0), (0.9, 1.05), (-0.9, 1.05)], 0.05, y=-0.52, z=0.12, m=green)
    plate(r, [(-0.9, 0), (0.9, 0), (0.9, 1.15), (-0.9, 1.15)], 0.05, y=0.6, z=0.12, m=green)
    for k in range(4):
        bc(r, 1.84, 0.04, 0.06, y=-0.55, z=0.3 + k * 0.25, m=green, bev=0.005)
    for sx in (-1, 1):
        bx(r, 0.08, 0.06, 0.9, x=sx * 0.6, y=-0.56, z=0.2, m=green)
    for sx in (-1, 1):
        e = E(r, sx * 0.45, 0.6, 1.27, rx=-8 if sx < 0 else -70)
        bx(e, 0.88, 1.1, 0.04, y=-0.55, m=pm((0.08, 0.08, 0.08), 0, 0.6), bev=0.01)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cy(r, 0.03, 0.08, x=sx * 0.75, y=sy * 0.38, z=0.04, m=steel)
            cx(r, 0.05, 0.04, x=sx * 0.75, y=sy * 0.38, z=0.05, m=RUBBER(), axis='Y')
    mk(r, -0.4, 0.9, 0.8, 2, WHITE(), 960, -0.575)
    bl(r, 0.15, 0.6, 0.1, 1.25, m=pm((0.05, 0.05, 0.05), 0, 0.4), s=(1.2, 1, 0.7))


@prop('fire_hydrant', 'Fire hydrant', 'urban', 'fire hydrant red street pavement water pipe', 'urban horror survival', size=0.5, turn=-20, elev=14,
      cat='urb:Fire hydrants')
def b_fire_hydrant(r):
    red, br = PAINT((0.55, 0.05, 0.03)), BRASS()
    cy(r, 0.14, 0.05, m=red, seg=16)
    cy(r, 0.1, 0.45, z=0.05, m=red, seg=16)
    tor(r, 0.105, 0.015, 0, 0, 0.12, m=red, seg=16)
    tor(r, 0.105, 0.015, 0, 0, 0.45, m=red, seg=16)
    M.dome(r, 0.11, (0, 0, 0.5), (1, 1, 0.8), red, 'dome')
    cy(r, 0.03, 0.05, z=0.58, m=red, seg=5)
    for a in (0, 180):
        e = E(r, 0, 0, 0.36, rz=a)
        cx(e, 0.045, 0.08, x=0.13, m=red, seg=14)
        cx(e, 0.05, 0.015, x=0.175, m=red, seg=6)
    cx(r, 0.06, 0.08, y=-0.13, z=0.33, m=red, axis='Y', seg=14)
    cx(r, 0.065, 0.015, y=-0.175, z=0.33, m=red, axis='Y', seg=6)
    cy(r, 0.03, 0.02, z=0.6, m=br, seg=5)


@prop('mailbox', 'Post box', 'urban', 'mailbox post box letters street pillar mail', 'urban horror', turn=-20, elev=12,
      cat='urb:Mailboxes')
def b_mailbox(r):
    paint = PAINT((0.08, 0.16, 0.42))
    bx(r, 0.42, 0.4, 0.06, m=pm((0.05, 0.05, 0.05), 0.4, 0.5), bev=0.006)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.04, 0.04, 0.3, x=sx * 0.16, y=sy * 0.15, z=0.06, m=pm((0.05, 0.05, 0.05), 0.4, 0.5), bev=0)
    bx(r, 0.48, 0.46, 0.75, z=0.36, m=paint, bev=0.015)
    cx(r, 0.23, 0.48, y=0, z=1.11, m=paint, seg=24, bev=0.01)
    bc(r, 0.26, 0.01, 0.03, y=-0.236, z=0.98, m=pm((0.02, 0.02, 0.02), 0, 0.8), bev=0)
    bc(r, 0.3, 0.012, 0.06, y=-0.24, z=1.02, m=paint, rot=(-30, 0, 0), bev=0.004)
    bc(r, 0.26, 0.006, 0.16, y=-0.235, z=0.62, m=WHITE(), bev=0)
    for k in range(3):
        bc(r, 0.18, 0.004, 0.012, y=-0.24, z=0.66 - k * 0.035, m=pm((0.1, 0.1, 0.12), 0, 0.6), bev=0)
    plate(r, [(-0.08, 0.0), (0.08, 0.0), (0.08, 0.06), (0.0, 0.1), (-0.08, 0.06)], 0.004, y=-0.236, z=0.78, m=WHITE())


@prop('phone_booth', 'Telephone booth', 'urban', 'phone booth telephone box kiosk public call glass', 'urban horror', size=2.0, tiles=2, turn=-22, elev=10,
      cat='urb:Telephone booths;urb:Public phones')
def b_phone_booth(r):
    frame, roof = pm((0.55, 0.57, 0.6), 0.8, 0.35), PAINT((0.12, 0.32, 0.5))
    bx(r, 1.0, 1.0, 0.08, m=CONCRETE(), bev=0.01)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.07, 0.07, 2.2, x=sx * 0.46, y=sy * 0.46, z=0.08, m=frame, bev=0.008)
    for a in (0, 90, 180, 270):
        e = E(r, rz=a)
        bx(e, 0.86, 0.02, 1.5, y=-0.46, z=0.55, m=GLASS_W(), bev=0)
        bx(e, 0.86, 0.04, 0.05, y=-0.46, z=0.5, m=frame, bev=0)
        bx(e, 0.86, 0.04, 0.05, y=-0.46, z=2.05, m=frame, bev=0)
        bx(e, 0.86, 0.04, 0.42, y=-0.46, z=0.08, m=roof, bev=0.006)
    bx(r, 1.06, 1.06, 0.22, z=2.28, m=roof, bev=0.015)
    for a in (0, 90, 180, 270):
        e = E(r, rz=a)
        bx(e, 0.7, 0.01, 0.12, y=-0.535, z=2.33, m=gm((0.9, 0.95, 1.0), 2.2), bev=0)
        for k, x in enumerate((-0.24, -0.12, 0.0, 0.12, 0.24)):
            bx(e, 0.07, 0.012, 0.07, x=x, y=-0.542, z=2.355, m=roof, bev=0) if k % 2 else None
    bx(r, 0.3, 0.12, 0.5, y=0.38, z=1.1, m=pm((0.15, 0.15, 0.17), 0.5, 0.45), bev=0.02)
    bx(r, 0.18, 0.02, 0.1, y=0.315, z=1.45, m=gm((0.5, 0.85, 0.6), 1.8), bev=0)
    rd(r, (0.12, 0.3, 1.3), (0.12, 0.25, 0.95), 0.008, BLACK(), seg=5)
    bx(r, 0.06, 0.06, 0.2, x=0.12, y=0.27, z=1.32, m=BLACK(), bev=0.01)


@prop('payphone_wall', 'Wall payphone', 'urban', 'payphone public phone wall coin telephone handset', 'urban horror', size=0.5, mount='wall', solid=False,
      cat='urb:Public phones')
def b_payphone_wall(r):
    metal = pm((0.5, 0.52, 0.55), 0.85, 0.35)
    bc(r, 0.26, 0.1, 0.42, y=-0.05, m=metal, bev=0.015)
    bc(r, 0.32, 0.12, 0.06, y=-0.06, z=0.24, m=PAINT((0.12, 0.32, 0.5)), bev=0.01)
    for row in range(4):
        for col in range(3):
            bc(r, 0.035, 0.012, 0.03, x=-0.05 + col * 0.045, y=-0.105, z=0.02 - row * 0.042, m=CHROME(), bev=0.004)
    bc(r, 0.12, 0.01, 0.05, y=-0.103, z=0.13, m=gm((0.45, 0.8, 0.55), 1.8), bev=0)
    bc(r, 0.04, 0.012, 0.012, x=0.08, y=-0.104, z=0.13, m=STEEL_D(), bev=0)
    e = E(r, -0.15, -0.12, 0.0)
    bc(e, 0.05, 0.05, 0.3, m=BLACK(), bev=0.015)
    for sz in (-1, 1):
        bc(e, 0.06, 0.07, 0.07, y=-0.01, z=sz * 0.14, m=BLACK(), bev=0.02)
    pts = [(-0.15 + 0.01 * math.sin(k), -0.12 - 0.02 * k, -0.15 - 0.03 * k) for k in range(6)]
    for p1, p2 in zip(pts, pts[1:]):
        rd(r, p1, p2, 0.006, CHROME(), seg=5)


@prop('bus_stop_sign', 'Bus stop sign', 'urban', 'bus stop sign pole timetable street transit', 'urban horror', size=2.0, tiles=2, turn=-15, elev=8, solid=False,
      cat='urb:Bus stops')
def b_bus_stop_sign(r):
    pole = pm((0.3, 0.32, 0.33), 0.7, 0.4)
    cy(r, 0.04, 2.8, m=pole, seg=12)
    cy(r, 0.05, 0.05, z=2.8, m=pole, seg=12)
    e = E(r, 0, -0.05, 2.4)
    cx(e, 0.3, 0.03, axis='Y', m=WHITE(), seg=28)
    cx(e, 0.27, 0.034, axis='Y', m=PAINT((0.08, 0.35, 0.15)), seg=28)
    bus = E(e, 0, -0.022, 0)
    bc(bus, 0.3, 0.006, 0.18, z=0.01, m=WHITE(), bev=0.02)
    for k in range(3):
        bc(bus, 0.06, 0.004, 0.06, x=-0.09 + k * 0.08, y=-0.004, z=0.04, m=PAINT((0.08, 0.35, 0.15)), bev=0)
    for sx in (-1, 1):
        cx(bus, 0.025, 0.004, x=sx * 0.09, y=-0.004, z=-0.08, m=WHITE(), axis='Y', seg=12)
    bx(r, 0.32, 0.04, 0.5, y=-0.06, z=1.2, m=WHITE(), bev=0.008)
    for k in range(8):
        bc(r, 0.24 - (k % 3) * 0.04, 0.004, 0.015, y=-0.081, z=1.62 - k * 0.05, m=pm((0.1, 0.1, 0.12), 0, 0.6), bev=0)


@prop('bus_shelter', 'Bus shelter', 'urban', 'bus shelter stop glass roof bench poster street transit', 'urban horror', size=2.0, tiles=2, turn=-18, elev=12,
      cat='urb:Bus shelters;urb:Bus stops')
def b_bus_shelter(r):
    frame = pm((0.3, 0.32, 0.34), 0.75, 0.4)
    for x in (-1.6, 0, 1.6):
        bx(r, 0.07, 0.07, 2.3, x=x, y=0.6, m=frame, bev=0.006)
    for x in (-1.6, 1.6):
        bx(r, 0.07, 0.07, 2.3, x=x, y=-0.5, m=frame, bev=0.006)
    e = E(r, 0, 0.05, 2.32, rx=4)
    bx(e, 3.4, 1.35, 0.06, m=frame, bev=0.01)
    bx(e, 3.3, 1.25, 0.02, z=0.06, m=GLASS_W(), bev=0)
    for x in (-0.8, 0.8):
        bx(r, 1.5, 0.02, 2.0, x=x, y=0.6, z=0.2, m=GLASS_W(), bev=0)
    bx(r, 0.02, 1.0, 2.0, x=-1.6, y=0.05, z=0.2, m=GLASS_W(), bev=0)
    bx(r, 1.4, 0.06, 1.8, x=1.6, y=0.05, z=0.25, m=frame, rot=(0, 0, 90), bev=0.01)
    bx(r, 1.25, 0.02, 1.6, x=1.565, y=0.05, z=0.35, m=pm((0.75, 0.55, 0.2), 0, 0.5), rot=(0, 0, 90), bev=0)
    bx(r, 1.0, 0.02, 0.6, x=1.56, y=0.05, z=0.9, m=pm((0.15, 0.35, 0.6), 0, 0.5), rot=(0, 0, 90), bev=0)
    bx(r, 2.0, 0.3, 0.04, x=-0.4, y=0.42, z=0.48, m=pm((0.4, 0.24, 0.1), 0, 0.6), bev=0.006)
    for x in (-1.2, 0.4):
        bx(r, 0.05, 0.25, 0.48, x=x, y=0.42, m=frame, bev=0)
    bx(r, 3.4, 0.08, 0.2, y=-0.6, z=2.12, m=PAINT((0.08, 0.35, 0.15)), bev=0.01)
    bx(r, 1.0, 0.01, 0.1, x=-1.0, y=-0.645, z=2.17, m=WHITE(), bev=0)


@prop('parking_meter', 'Parking meter', 'urban', 'parking meter coin street kerb pole pay', 'urban horror', turn=-25, elev=12, solid=False,
      cat='urb:Parking meters')
def b_parking_meter(r):
    pole, head = pm((0.25, 0.27, 0.28), 0.7, 0.4), pm((0.4, 0.42, 0.44), 0.85, 0.35)
    cy(r, 0.04, 1.05, m=pole, seg=12)
    e = E(r, 0, 0, 1.05)
    bx(e, 0.2, 0.16, 0.28, m=head, bev=0.02)
    M.dome(e, 0.1, (0, 0, 0.28), (1, 0.8, 0.9), head, 'dome')
    cx(e, 0.07, 0.01, y=-0.08, z=0.29, m=glass((0.7, 0.75, 0.7), 0.5), axis='Y', seg=20)
    bc(e, 0.1, 0.005, 0.05, y=-0.082, z=0.3, m=pm((0.85, 0.85, 0.8), 0, 0.5), bev=0)
    bc(e, 0.01, 0.006, 0.04, x=0.02, y=-0.085, z=0.3, m=gm((1.0, 0.2, 0.1), 2.4), rot=(0, -40, 0), bev=0)
    bc(e, 0.04, 0.01, 0.008, y=-0.082, z=0.16, m=BLACK(), bev=0)
    cx(e, 0.025, 0.03, x=0.08, y=-0.07, z=0.12, m=CHROME(), axis='Y', seg=12)


@prop('newspaper_box', 'Newspaper box', 'urban', 'newspaper box vending dispenser street corner papers', 'urban horror', turn=-22, elev=14,
      cat='urb:Newspaper boxes')
def b_newspaper_box(r):
    paint = PAINT((0.55, 0.1, 0.06))
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx(r, 0.03, 0.03, 0.28, x=sx * 0.18, y=sy * 0.15, m=STEEL_D(), bev=0)
    bx(r, 0.45, 0.4, 0.75, z=0.28, m=paint, bev=0.015)
    M.dome(r, 0.24, (0, 0, 1.03), (1, 0.85, 0.3), paint, 'dome')
    bx(r, 0.36, 0.02, 0.28, y=-0.2, z=0.62, m=GLASS_W(), bev=0)
    bx(r, 0.32, 0.01, 0.24, y=-0.185, z=0.64, m=pm((0.82, 0.8, 0.72), 0, 0.7), bev=0)
    for k in range(5):
        bc(r, 0.26 if k else 0.28, 0.004, 0.02 if k else 0.04, y=-0.19, z=0.84 - k * 0.04 - (k > 0) * 0.02, m=pm((0.1, 0.1, 0.1), 0, 0.7), bev=0)
    bc(r, 0.12, 0.006, 0.08, x=-0.04, y=-0.19, z=0.67, m=pm((0.35, 0.35, 0.35), 0, 0.7), bev=0)
    bx(r, 0.4, 0.03, 0.04, y=-0.215, z=0.92, m=CHROME(), bev=0.006)
    bx(r, 0.12, 0.03, 0.14, x=0.12, y=-0.215, z=0.4, m=CHROME(), bev=0.006)
    bc(r, 0.04, 0.008, 0.008, x=0.12, y=-0.233, z=0.5, m=BLACK(), bev=0)


@prop('vending_machine', 'Vending machine', 'urban', 'vending machine drinks cans soda cold lit glass front', 'urban horror scifi survival', turn=-18, elev=12,
      light=L('#d8ecff', 2), cat='urb:Vending machines')
def b_vending_machine(r):
    body = PAINT((0.55, 0.06, 0.05))
    bx(r, 0.9, 0.8, 1.85, m=body, bev=0.02)
    bx(r, 0.56, 0.02, 1.2, x=-0.1, y=-0.405, z=0.5, m=glass((0.8, 0.9, 1.0), 0.25, (0.8, 0.9, 1.0), 0.5), bev=0)
    bx(r, 0.52, 0.3, 1.14, x=-0.1, y=-0.25, z=0.53, m=gm((0.75, 0.85, 1.0), 1.4), bev=0)
    rnd = random.Random(970)
    cols = [(0.7, 0.05, 0.05), (0.05, 0.3, 0.7), (0.9, 0.75, 0.1), (0.1, 0.55, 0.2), (0.95, 0.95, 0.95)]
    for row in range(5):
        bx(r, 0.52, 0.28, 0.012, x=-0.1, y=-0.25, z=0.58 + row * 0.22, m=CHROME(), bev=0)
        c = cols[row % 5]
        for col in range(6):
            cy(r, 0.032, 0.12, x=-0.32 + col * 0.085, y=-0.37, z=0.592 + row * 0.22, m=pm(c, 0.6, 0.35), seg=12)
            cy(r, 0.03, 0.01, x=-0.32 + col * 0.085, y=-0.37, z=0.712 + row * 0.22, m=CHROME(), seg=12)
    bx(r, 0.22, 0.03, 0.75, x=0.33, y=-0.405, z=0.85, m=pm((0.12, 0.12, 0.14), 0.4, 0.45), bev=0.008)
    bc(r, 0.12, 0.01, 0.05, x=0.33, y=-0.42, z=1.45, m=gm((0.3, 1.0, 0.4), 2), bev=0)
    for row in range(4):
        for col in range(3):
            bc(r, 0.04, 0.01, 0.03, x=0.29 + col * 0.04, y=-0.42, z=1.3 - row * 0.045, m=CHROME(), bev=0.004)
    bc(r, 0.05, 0.012, 0.06, x=0.33, y=-0.42, z=1.06, m=STEEL_D(), bev=0)
    bx(r, 0.56, 0.03, 0.18, x=-0.1, y=-0.405, z=0.18, m=STEEL_D(), bev=0.01)
    bx(r, 0.86, 0.03, 0.14, y=-0.405, z=1.68, m=WHITE(), bev=0.01)
    bc(r, 0.5, 0.006, 0.06, y=-0.422, z=1.75, m=body, bev=0)
    for k in range(4):
        bc(r, 0.06, 0.006, 0.06, x=-0.2 + k * 0.13, y=-0.423, z=1.75, m=WHITE(), rot=(0, 45, 0), bev=0)


@prop('utility_pole', 'Utility pole', 'urban', 'utility pole telegraph power line wooden crossarm insulators transformer', 'urban horror survival military', size=3.0, tiles=2, turn=-15, elev=8, solid=True,
      cat='urb:Utility poles;urb:Electrical transformers',
      notes='A 128-pixel picture covering 3 map units (43 pixels per unit) so the pole stands about 6.3 m tall.')
def b_utility_pole(r):
    wood = nmat((0.2, 0.14, 0.09), (0.3, 0.22, 0.14), 14)
    cy(r, 0.15, 6.3, m=wood, r2=0.11, seg=12)
    for z, w in ((6.0, 2.4), (5.4, 1.8)):
        bx(r, w, 0.1, 0.1, y=-0.12, z=z, m=wood, bev=0.01)
        rd(r, (-0.6, -0.12, z - 0.5), (0, -0.12, z), 0.02, STEEL_D()) if z > 5.5 else None
        for k in range(4 if w > 2 else 3):
            x = -w / 2 + 0.15 + k * (w - 0.3) / (3 if w > 2 else 2)
            cy(r, 0.012, 0.08, x=x, y=-0.12, z=z + 0.1, m=STEEL_D())
            for j in range(3):
                cy(r, 0.04 - j * 0.004, 0.025, x=x, y=-0.12, z=z + 0.15 + j * 0.03, m=pm((0.35, 0.5, 0.42), 0, 0.2), seg=12)
    e = E(r, 0, 0.32, 4.3)
    cy(e, 0.22, 0.75, m=pm((0.45, 0.47, 0.46), 0.5, 0.5), seg=16)
    cy(e, 0.23, 0.05, z=0.75, m=pm((0.45, 0.47, 0.46), 0.5, 0.5), seg=16)
    for k in range(2):
        cy(e, 0.03, 0.15, x=-0.08 + k * 0.16, z=0.8, m=pm((0.5, 0.35, 0.25), 0, 0.3))
    rd(r, (0, 0.1, 4.6), (0, 0.15, 4.6), 0.04, STEEL_D())
    for k in range(6):
        bc(r, 0.12, 0.02, 0.02, y=0.0, z=0.8 + k * 0.5, m=STEEL_D(), rot=(0, 0, (k % 2) * 90), bev=0)


@prop('cement_mixer', 'Cement mixer', 'urban', 'cement mixer concrete drum construction site building equipment', 'urban survival military', turn=-28, elev=14,
      cat='urb:Construction equipment')
def b_cement_mixer(r):
    orange, steel = PAINT((0.75, 0.35, 0.05)), STEEL_D()
    bx(r, 0.9, 0.08, 0.08, z=0.35, m=steel)
    for sx in (-1, 1):
        rd(r, (sx * 0.4, 0, 0.35), (sx * 0.35, 0, 0.0), 0.025, steel)
    wheel(r, 0.42, 0.2, 0.2, 0.2, 0.08, axis='Y')
    wheel(r, 0.42, -0.2, 0.2, 0.2, 0.08, axis='Y')
    cx(r, 0.02, 0.5, x=0.42, z=0.2, m=steel, axis='Y')
    bx(r, 0.06, 0.06, 0.75, x=-0.15, z=0.43, m=steel)
    rd(r, (-0.45, 0, 0.4), (-0.75, 0, 0.75), 0.02, steel)
    e = E(r, 0.05, 0, 1.0, ry=-35)
    cy(e, 0.32, 0.3, z=-0.25, m=orange, r2=0.38, seg=20)
    cy(e, 0.38, 0.25, z=0.05, m=orange, r2=0.18, seg=20)
    tb(e, 0.18, 0.18, 0.02, 0.06, z=0.3, m=orange, seg=20)
    tor(e, 0.39, 0.02, 0, 0, 0.05, m=steel, seg=28)
    cy(e, 0.15, 0.08, z=-0.33, m=steel, seg=16)
    bx(r, 0.3, 0.35, 0.25, x=-0.25, z=0.45, m=pm((0.2, 0.2, 0.22), 0.5, 0.5), bev=0.02)


@prop('wheelbarrow', 'Wheelbarrow', 'urban', 'wheelbarrow barrow construction garden builder sand', 'urban survival horror', size=1.0, turn=-30, elev=16, solid=False,
      cat='urb:Construction equipment')
def b_wheelbarrow(r):
    tub, steel = PAINT((0.1, 0.25, 0.4)), STEEL_D()
    slab(r, [(-0.3, -0.22), (0.25, -0.2), (0.25, 0.2), (-0.3, 0.22)], 0.02, z=0.32, m=tub)
    tb(r, 0.3, 0.42, 0.015, 0.28, x=-0.02, z=0.32, m=tub, seg=4)
    bl(r, 0.25, -0.02, 0, 0.5, m=pm((0.45, 0.4, 0.32), 0, 0.95), s=(1.4, 1.1, 0.25))
    wheel(r, 0.55, 0, 0.17, 0.17, 0.08, axis='Y')
    for sy in (-1, 1):
        rd(r, (0.55, sy * 0.05, 0.17), (-0.85, sy * 0.25, 0.5), 0.018, steel)
        rd(r, (-0.25, sy * 0.15, 0.32), (-0.3, sy * 0.18, 0.0), 0.015, steel)
        rd(r, (-0.82, sy * 0.25, 0.5), (-0.98, sy * 0.27, 0.53), 0.024, BLACK())


@prop('scaffolding', 'Scaffolding', 'urban', 'scaffolding scaffold poles planks construction site building ladder', 'urban survival horror military', size=2.0, tiles=2, turn=-20, elev=10,
      cat='urb:Scaffolding')
def b_scaffolding(r):
    pole, plank = pm((0.45, 0.47, 0.5), 0.8, 0.4), pm((0.55, 0.4, 0.2), 0, 0.75)
    W, D, H = 2.2, 0.9, 3.8
    for sx in (-1, 1):
        for sy in (-1, 1):
            cy(r, 0.025, H, x=sx * W / 2, y=sy * D / 2, m=pole, seg=10)
            bx(r, 0.12, 0.12, 0.02, x=sx * W / 2, y=sy * D / 2, m=pole, bev=0)
    for z in (0.2, 1.9, 3.6):
        for sy in (-1, 1):
            rd(r, (-W / 2, sy * D / 2, z), (W / 2, sy * D / 2, z), 0.022, pole)
        for sx in (-1, 1):
            rd(r, (sx * W / 2, -D / 2, z), (sx * W / 2, D / 2, z), 0.022, pole)
    for z in (1.0, 2.75):
        rd(r, (-W / 2, -D / 2, z), (W / 2, -D / 2, z), 0.022, pole)
    rd(r, (-W / 2, D / 2, 0.2), (W / 2, D / 2, 1.9), 0.02, pole)
    rd(r, (W / 2, D / 2, 1.9), (-W / 2, D / 2, 3.6), 0.02, pole)
    for z in (1.92, 3.62):
        for k in range(4):
            bx(r, W, 0.2, 0.04, y=-D / 2 + 0.12 + k * 0.22, z=z, m=plank, bev=0.005)
        bx(r, W, 0.03, 0.15, y=-D / 2 - 0.02, z=z + 0.04, m=plank, bev=0.004)
    e = E(r, 0.6, D / 2 - 0.15, 0.0, rx=-12)
    for sx in (-1, 1):
        rd(e, (sx * 0.2, 0, 0), (sx * 0.2, 0, 2.0), 0.02, pm((0.6, 0.6, 0.62), 0.8, 0.4))
    for k in range(7):
        rd(e, (-0.2, 0, 0.25 + k * 0.27), (0.2, 0, 0.25 + k * 0.27), 0.014, pm((0.6, 0.6, 0.62), 0.8, 0.4))


@prop('shopping_cart', 'Shopping cart', 'urban', 'shopping cart trolley supermarket wire basket wheels', 'urban horror survival', turn=-30, elev=16, solid=False,
      cat='urb:Shopping carts')
def b_shopping_cart(r):
    wire, red = CHROME(), PAINT((0.6, 0.06, 0.05))
    for sx in (-1, 1):
        rd(r, (-0.4, sx * 0.25, 0.12), (0.35, sx * 0.2, 0.12), 0.015, wire)
    for sx in (-1, 1):
        for x in (-0.38, 0.33):
            cy(r, 0.02, 0.06, x=x, y=sx * (0.24 if x < 0 else 0.19), z=0.04, m=STEEL_D())
            cx(r, 0.04, 0.025, x=x, y=sx * (0.24 if x < 0 else 0.19), z=0.04, m=pm((0.1, 0.1, 0.1), 0, 0.6), axis='Y', seg=12)
        rd(r, (-0.4, sx * 0.25, 0.12), (-0.42, sx * 0.27, 0.9), 0.012, wire)
        rd(r, (0.35, sx * 0.2, 0.12), (0.4, sx * 0.22, 0.45), 0.012, wire)
    top = [(-0.45, -0.28, 0.92), (0.45, -0.24, 0.92), (0.45, 0.24, 0.92), (-0.45, 0.28, 0.92)]
    bot = [(-0.38, -0.24, 0.45), (0.38, -0.2, 0.45), (0.38, 0.2, 0.45), (-0.38, 0.24, 0.45)]
    for i in range(4):
        rd(r, top[i], top[(i + 1) % 4], 0.008, wire, seg=5)
        rd(r, bot[i], bot[(i + 1) % 4], 0.008, wire, seg=5)
        rd(r, top[i], bot[i], 0.008, wire, seg=5)
    for k in range(1, 10):
        t = k / 10
        for side in (0, 2):
            a0, a1 = top[side], top[side + 1]
            b0, b1 = bot[side], bot[side + 1]
            pa = tuple(a0[j] + (a1[j] - a0[j]) * t for j in range(3))
            pb = tuple(b0[j] + (b1[j] - b0[j]) * t for j in range(3))
            rd(r, pa, pb, 0.004, wire, seg=4)
    for k in range(1, 6):
        t = k / 6
        for side in (1, 3):
            a0, a1 = top[side], top[(side + 1) % 4]
            b0, b1 = bot[side], bot[(side + 1) % 4]
            pa = tuple(a0[j] + (a1[j] - a0[j]) * t for j in range(3))
            pb = tuple(b0[j] + (b1[j] - b0[j]) * t for j in range(3))
            rd(r, pa, pb, 0.004, wire, seg=4)
    for z in (0.6, 0.76):
        for i in range(4):
            a, b = top[i], top[(i + 1) % 4]
            c, d = bot[i], bot[(i + 1) % 4]
            t = (0.92 - z) / 0.47
            pa = tuple(a[j] + (c[j] - a[j]) * t for j in range(3))
            pb = tuple(b[j] + (d[j] - b[j]) * t for j in range(3))
            rd(r, pa, pb, 0.004, wire, seg=4)
    rd(r, (-0.5, -0.3, 1.0), (-0.5, 0.3, 1.0), 0.022, red)
    for sx in (-1, 1):
        rd(r, (-0.45, sx * 0.28, 0.92), (-0.5, sx * 0.3, 1.0), 0.01, wire)


@prop('bike_rack', 'Bicycle rack', 'urban', 'bicycle rack bike stand cycle parking hoops street', 'urban horror survival', turn=-25, elev=16,
      cat='urb:Bicycle racks')
def b_bike_rack(r):
    steel = pm((0.5, 0.52, 0.55), 0.85, 0.35)
    for k in range(3):
        x = -0.6 + k * 0.6
        bend(r, (x, 0, 0.55), 0.3, 0.025, steel, 'YZ', 0, 180, 10)
        for sy in (-1, 1):
            rd(r, (x, sy * 0.3, 0.55), (x, sy * 0.3, 0.0), 0.025, steel)
    e = E(r, -0.3, -0.22, 0.0, rz=0)
    frame = PAINT((0.1, 0.35, 0.6))
    for wx in (-0.5, 0.5):
        tor(e, 0.33, 0.02, wx, 0, 0.35, m=BLACK(), rot=(90, 0, 0), seg=24)
        tor(e, 0.3, 0.006, wx, 0, 0.35, m=CHROME(), rot=(90, 0, 0), seg=24)
        for k in range(8):
            a = R(k * 45)
            rd(e, (wx, 0, 0.35), (wx + math.cos(a) * 0.3, 0, 0.35 + math.sin(a) * 0.3), 0.003, CHROME(), seg=4)
    pts = {'rear': (-0.5, 0.35), 'bb': (-0.05, 0.32), 'seat': (-0.15, 0.85), 'head': (0.38, 0.85), 'front': (0.5, 0.35)}
    for a, b in (('rear', 'bb'), ('bb', 'seat'), ('seat', 'rear'), ('bb', 'head'), ('seat', 'head'), ('head', 'front')):
        rd(e, (pts[a][0], 0, pts[a][1]), (pts[b][0], 0, pts[b][1]), 0.018, frame)
    bx(e, 0.2, 0.07, 0.04, x=-0.17, z=0.88, m=BLACK(), bev=0.015)
    rd(e, (0.38, 0, 0.85), (0.36, 0, 0.98), 0.014, CHROME())
    rd(e, (0.36, -0.22, 0.98), (0.36, 0.22, 0.98), 0.014, CHROME())
    tor(e, 0.08, 0.01, -0.05, 0, 0.32, m=CHROME(), rot=(90, 0, 0), seg=16)


def diamond_mesh(p, x0, x1, z0, z1, step, m, y):
    """Chain-link: two sets of diagonal wires clipped to a rectangle facing -Y."""
    for sgn in (1, -1):
        c = (z0 - sgn * x1) - (x1 - x0) - (z1 - z0)
        while c < (z1 - sgn * x0) + (x1 - x0) + (z1 - z0):
            pts = []
            for x in (x0, x1):
                z = sgn * x + c
                if z0 <= z <= z1:
                    pts.append((x, z))
            for z in (z0, z1):
                x = (z - c) * sgn
                if x0 <= x <= x1:
                    pts.append((x, z))
            pts = sorted(set((round(a, 5), round(b, 5)) for a, b in pts))
            if len(pts) >= 2 and (pts[0] != pts[-1]):
                (ax, az), (bx_, bz) = pts[0], pts[-1]
                rd(p, (ax, y, az), (bx_, y, bz), 0.011, m, seg=4)
            c += step


@prop('fence_chainlink', 'Chain-link fence', 'urban', 'fence chain link wire mesh security yard barrier posts', 'urban military horror survival', turn=-15, elev=10,
      cat='urb:Fences')
def b_fence_chainlink(r):
    post, mesh = pm((0.45, 0.47, 0.5), 0.8, 0.4), pm((0.5, 0.52, 0.55), 0.85, 0.4)
    for x in (-0.95, 0.95):
        cy(r, 0.03, 1.85, x=x, m=post, seg=10)
        bl(r, 0.035, x, 0, 1.85, m=post)
    rd(r, (-0.95, 0, 1.8), (0.95, 0, 1.8), 0.02, post)
    rd(r, (-0.95, 0, 0.1), (0.95, 0, 0.1), 0.012, post)
    diamond_mesh(r, -0.93, 0.93, 0.1, 1.8, 0.16, mesh, 0.0)
    for x in (-0.95, 0.95):
        for k in range(3):
            rd(r, (x, 0, 1.85), (x * 0.95, -0.25, 2.0), 0.008, post) if k == 0 else None
    for k in range(3):
        rd(r, (-0.95, -0.08 - k * 0.07, 1.88 + k * 0.035), (0.95, -0.08 - k * 0.07, 1.88 + k * 0.035), 0.004, mesh, seg=4)


@prop('fence_picket', 'Picket fence', 'urban', 'picket fence white wooden garden suburban yard', 'urban horror survival', turn=-15, elev=12,
      cat='urb:Fences')
def b_fence_picket(r):
    white = pm((0.72, 0.72, 0.68), 0, 0.7)
    for x in (-0.95, 0.95):
        bx(r, 0.09, 0.09, 1.1, x=x, m=white, bev=0.01)
        M.flat(cy(r, 0.07, 0.08, x=x, z=1.1, m=white, r2=0.0, seg=4))
    for z in (0.25, 0.8):
        bx(r, 1.9, 0.04, 0.08, y=0.04, z=z, m=white, bev=0.006)
    for k in range(13):
        x = -0.84 + k * 0.14
        plate(r, [(x - 0.04, 0.05), (x + 0.04, 0.05), (x + 0.04, 0.9), (x, 0.97), (x - 0.04, 0.9)], 0.02, y=0.0, m=white)


@prop('fence_iron', 'Wrought-iron fence', 'urban', 'fence wrought iron railings spikes cemetery park manor gate', 'urban horror fantasy', turn=-15, elev=12,
      cat='urb:Fences', fit=True)
def b_fence_iron(r):
    iron = pm((0.03, 0.03, 0.035), 0.6, 0.45)
    st = pm((0.35, 0.34, 0.32), 0, 0.85)
    bx(r, 2.0, 0.25, 0.3, m=st, bev=0.02)
    for x in (-0.92, 0.92):
        bx(r, 0.16, 0.16, 1.6, x=x, z=0.3, m=st, bev=0.015)
        bx(r, 0.2, 0.2, 0.06, x=x, z=1.9, m=st, bev=0.01)
        bl(r, 0.07, x, 0, 2.02, m=st)
    for z in (0.45, 1.5):
        bx(r, 1.7, 0.025, 0.025, z=z, m=iron, bev=0)
    for k in range(15):
        x = -0.78 + k * (1.56 / 14)
        cy(r, 0.01, 1.4, x=x, z=0.3, m=iron, seg=6)
        M.flat(cy(r, 0.025, 0.08, x=x, z=1.7, m=iron, r2=0.0, seg=4))
        if k % 2:
            tor(r, 0.04, 0.006, x + 0.055, 0, 1.6, m=iron, rot=(90, 0, 0), seg=12)


@prop('kiosk', 'Street kiosk', 'urban', 'kiosk booth newsstand snack stall street corner awning shutters', 'urban horror', size=2.0, tiles=2, turn=-20, elev=12,
      cat='urb:Kiosks;urb:Newspaper stands')
def b_kiosk(r):
    wall, awn = PAINT((0.12, 0.3, 0.25)), CLOTH((0.6, 0.12, 0.08))
    bx(r, 1.8, 1.4, 0.1, m=CONCRETE(), bev=0.01)
    bx(r, 1.7, 1.3, 2.3, z=0.1, m=wall, bev=0.02)
    bx(r, 1.4, 0.04, 0.9, y=-0.66, z=1.0, m=pm((0.04, 0.04, 0.05), 0, 0.8), bev=0)
    bx(r, 1.5, 0.25, 0.05, y=-0.75, z=0.98, m=pm((0.4, 0.24, 0.1), 0, 0.6), bev=0.008)
    rnd = random.Random(980)
    for k in range(12):
        c = rnd.choice(((0.8, 0.78, 0.7), (0.7, 0.1, 0.1), (0.1, 0.3, 0.6), (0.85, 0.7, 0.1)))
        bc(r, 0.1, 0.005, 0.13, x=-0.6 + (k % 6) * 0.24, y=-0.69, z=1.15 + (k // 6) * 0.35, m=pm(c, 0, 0.6), rot=(0, rnd.uniform(-8, 8), 0), bev=0)
    for k in range(5):
        bx(r, 0.12, 0.16, 0.06, x=-0.55 + k * 0.27, y=-0.75, z=1.03, m=pm(rnd.choice(((0.8, 0.78, 0.7), (0.6, 0.15, 0.1), (0.15, 0.3, 0.5))), 0, 0.7), bev=0.004)
    e = E(r, 0, -0.65, 2.05, rx=25)
    bx(e, 1.8, 0.6, 0.03, y=-0.3, m=awn, bev=0.004)
    for k in range(6):
        bx(e, 0.15, 0.6, 0.032, x=-0.75 + k * 0.3, y=-0.3, m=CLOTH((0.85, 0.82, 0.75)), bev=0)
    bx(r, 1.9, 1.5, 0.12, z=2.4, m=wall, bev=0.02)
    bx(r, 1.2, 0.03, 0.25, y=-0.76, z=2.42, m=WHITE(), bev=0.006)
    for k in range(5):
        bc(r, 0.16, 0.006, 0.14, x=-0.42 + k * 0.21, y=-0.78, z=2.545, m=pm((0.15, 0.15, 0.18), 0, 0.6), bev=0)


@prop('newspaper_stand', 'Newspaper rack', 'urban', 'newspaper rack magazines stand news papers shop street display', 'urban horror', turn=-18, elev=14,
      cat='urb:Newspaper stands;urb:Store displays')
def b_newspaper_stand(r):
    metal = pm((0.3, 0.32, 0.34), 0.75, 0.4)
    for sx in (-1, 1):
        rd(r, (sx * 0.45, 0.2, 0), (sx * 0.45, 0.05, 1.5), 0.018, metal)
        rd(r, (sx * 0.45, -0.3, 0), (sx * 0.45, 0.2, 0), 0.018, metal)
    rnd = random.Random(985)
    for k in range(4):
        z = 0.25 + k * 0.33
        y = 0.18 - k * 0.04
        e = E(r, 0, y - 0.15, z, rx=-20)
        bx(e, 0.9, 0.12, 0.012, m=metal, bev=0)
        bx(e, 0.9, 0.012, 0.06, y=-0.06, m=metal, bev=0)
        for j in range(4):
            c = rnd.choice(((0.82, 0.8, 0.72), (0.75, 0.1, 0.1), (0.1, 0.3, 0.6), (0.9, 0.75, 0.15), (0.2, 0.2, 0.22)))
            bx(e, 0.19, 0.012, 0.26, x=-0.33 + j * 0.22, y=-0.03, z=0.01, m=pm(c, 0, 0.6), rot=(-8, 0, rnd.uniform(-4, 4)), bev=0)
            bx(e, 0.15, 0.004, 0.04, x=-0.33 + j * 0.22, y=-0.04, z=0.21, m=pm((0.1, 0.1, 0.1) if c[0] > 0.5 else (0.9, 0.9, 0.88), 0, 0.6), rot=(-8, 0, 0), bev=0)
    bx(r, 0.95, 0.05, 0.16, y=0.0, z=1.48, m=PAINT((0.6, 0.08, 0.06)), bev=0.008)
    bx(r, 0.6, 0.01, 0.07, y=-0.03, z=1.525, m=WHITE(), bev=0)


@prop('atm', 'Cash machine (ATM)', 'urban', 'atm cash machine bank money withdraw screen keypad', 'urban horror scifi', turn=-20, elev=12,
      light=L('#9fd8ff', 1), cat='urb:ATM machines')
def b_atm(r):
    body, dark = pm((0.32, 0.34, 0.37), 0.7, 0.4), pm((0.06, 0.07, 0.08), 0.4, 0.5)
    bx(r, 0.7, 0.6, 1.0, m=body, bev=0.02)
    e = E(r, 0, -0.05, 1.0, rx=-25)
    bx(e, 0.7, 0.5, 0.06, m=body, bev=0.015)
    bx(r, 0.7, 0.4, 0.75, y=0.1, z=1.0, m=body, bev=0.02)
    bx(r, 0.66, 0.06, 0.18, y=-0.07, z=1.62, m=PAINT((0.1, 0.3, 0.55)), bev=0.01)
    bx(r, 0.4, 0.01, 0.06, y=-0.1, z=1.68, m=WHITE(), bev=0)
    sf_screen(r, 0.34, 0.26, 0, -0.13, 1.35, rgb=(0.4, 0.75, 1.0), seed=990, rx=-12)
    for row in range(4):
        for col in range(3):
            bc(e, 0.05, 0.03, 0.012, x=-0.08 + col * 0.06, y=-0.12 + row * 0.05, z=0.065, m=CHROME(), bev=0.004)
    for col in range(2):
        bc(e, 0.05, 0.03, 0.012, x=0.14, y=-0.12 + col * 0.06, z=0.065, m=pm(((0.6, 0.1, 0.1), (0.1, 0.5, 0.15))[col], 0, 0.5), bev=0.004)
    bc(r, 0.3, 0.02, 0.025, y=-0.305, z=0.92, m=dark, bev=0)
    bc(r, 0.12, 0.02, 0.01, x=0.2, y=-0.13, z=1.12, m=gm((0.3, 1.0, 0.4), 2), bev=0)
    bc(r, 0.1, 0.02, 0.018, x=0.2, y=-0.13, z=1.14, m=dark, bev=0)
    for k in range(3):
        bx(r, 0.6, 0.012, 0.012, y=-0.305, z=0.25 + k * 0.2, m=dark, bev=0)


@prop('manhole', 'Manhole cover', 'urban', 'manhole cover sewer iron road street drain round', 'urban horror survival', size=0.5, mount='floor', solid=False,
      cat='urb:Manholes')
def b_manhole(r):
    iron = pm((0.12, 0.11, 0.1), 0.7, 0.55)
    cy(r, 0.38, 0.01, m=pm((0.25, 0.25, 0.24), 0, 0.9), seg=36)
    cy(r, 0.33, 0.025, m=iron, seg=36)
    tor(r, 0.33, 0.012, 0, 0, 0.025, m=iron, seg=36)
    for k in range(4):
        tor(r, 0.06 + k * 0.065, 0.008, 0, 0, 0.026, m=pm((0.2, 0.19, 0.17), 0.7, 0.5), seg=32)
    for k in range(8):
        a = R(k * 22.5)
        rd(r, (math.cos(a) * 0.06, math.sin(a) * 0.06, 0.03), (math.cos(a) * 0.32, math.sin(a) * 0.32, 0.03), 0.007, pm((0.2, 0.19, 0.17), 0.7, 0.5), seg=4)
        rd(r, (-math.cos(a) * 0.06, -math.sin(a) * 0.06, 0.03), (-math.cos(a) * 0.32, -math.sin(a) * 0.32, 0.03), 0.007, pm((0.2, 0.19, 0.17), 0.7, 0.5), seg=4)
    for sx in (-1, 1):
        bc(r, 0.05, 0.015, 0.01, x=sx * 0.2, z=0.03, m=pm((0.03, 0.03, 0.03), 0, 0.9), bev=0)


@prop('drain_grate', 'Drain grate', 'urban', 'drain grate gutter storm sewer street floor grille', 'urban horror industrial survival', size=0.5, mount='floor', solid=False,
      cat='urb:Drain grates')
def b_drain_grate(r):
    iron = pm((0.12, 0.11, 0.1), 0.7, 0.55)
    bx(r, 0.75, 0.5, 0.01, m=pm((0.3, 0.3, 0.29), 0, 0.9), bev=0)
    bx(r, 0.62, 0.38, 0.012, m=pm((0.01, 0.01, 0.01), 0, 1), bev=0)
    for k in range(2):
        bx(r, 0.64, 0.03, 0.03, y=(k - 0.5) * 0.39, m=iron, bev=0.004)
    for k in range(2):
        bx(r, 0.03, 0.42, 0.03, x=(k - 0.5) * 0.63, m=iron, bev=0.004)
    for k in range(9):
        bx(r, 0.025, 0.36, 0.028, x=-0.27 + k * 0.0675, m=iron, bev=0.003)
    bl(r, 0.08, 0.22, -0.3, 0.0, m=pm((0.25, 0.18, 0.1), 0, 0.9), s=(1.8, 0.6, 0.06))


@prop('bollards', 'Bollards', 'urban', 'bollards posts traffic barrier pedestrian street steel', 'urban military horror', turn=-20, elev=14,
      cat='urb:Bollards')
def b_bollards(r):
    steel, band = pm((0.15, 0.16, 0.17), 0.7, 0.45), gm((0.9, 0.9, 0.85), 1.2)
    for k in range(3):
        x = -0.65 + k * 0.65
        cy(r, 0.09, 0.9, x=x, m=steel, seg=16)
        M.dome(r, 0.09, (x, 0, 0.9), (1, 1, 0.5), steel, 'dome')
        tor(r, 0.092, 0.012, x, 0, 0.78, m=pm((0.85, 0.85, 0.8), 0, 0.3), seg=16)
        tor(r, 0.092, 0.012, x, 0, 0.72, m=pm((0.85, 0.85, 0.8), 0, 0.3), seg=16)
        cy(r, 0.13, 0.02, x=x, m=steel, seg=16)


# --------------------------------------------------------------------- vehicles (5 views: front faces -Y, length along Y)

def VEH(pid, name, tags, packs, cat, size=3.0, notes='', elev=14, solid=True, light=None):
    ppu = round(128 / size)
    base = f'5 views. A 128-pixel picture covering {size:g} map units ({ppu} pixels per unit).'
    return prop(pid, name, 'vehicles', tags, packs, size=size, views=5, tiles=2, elev=elev, cat=cat, fit=True, solid=solid, light=light,
                notes=(base + ' ' + notes).strip())


def side(p, pts, width, m, x=0.0):
    """A side outline [(y, z)...] (front at -y) pushed out `width` across X, centred on x."""
    return plate(E(p, x, 0, 0, rz=90), pts, width, y=width / 2, m=m)


def tyre(p, x, y, z, r, w):
    cx(p, r, w, x=x, y=y, z=z, m=RUBBER(), seg=20)
    cx(p, r * 0.6, w + 0.01, x=x, y=y, z=z, m=STEEL(), seg=16)
    cx(p, r * 0.25, w + 0.03, x=x, y=y, z=z, m=STEEL_D(), seg=10)


def axle_pair(p, y, r, half, w=0.25):
    for sx in (-1, 1):
        tyre(p, sx * half, y, r, r, w)


def head_lamps(p, y, z, half, rgb=(1.0, 0.95, 0.8), r=0.09, s=2.2):
    for sx in (-1, 1):
        cx(p, r, 0.03, x=sx * half, y=y, z=z, m=gm(rgb, s), axis='Y', seg=16)


def tail_lamps(p, y, z, half, w=0.18, h=0.1):
    for sx in (-1, 1):
        bc(p, w, 0.03, h, x=sx * half, y=y, z=z, m=gm((0.9, 0.08, 0.05), 1.8), bev=0)


def track_unit(p, x, length, h, w, m, wheels=5):
    """A tank tread along Y: belt with rounded ends and road wheels."""
    e = E(p, x, 0, 0)
    r_ = h / 2
    bc(e, w, length - h, h, z=r_, m=m, bev=0.02)
    for sy in (-1, 1):
        cx(e, r_, w, y=sy * (length - h) / 2, z=r_, m=m, seg=16)
    for k in range(wheels):
        y = -(length - h) / 2 + k * (length - h) / (wheels - 1)
        cx(e, r_ * 0.75, w + 0.04, y=y, z=r_, m=STEEL_D(), seg=14)
    for k in range(int(length / 0.18)):
        bc(e, w + 0.02, 0.05, 0.03, y=-length / 2 + 0.1 + k * 0.18, z=h + 0.005, m=m, bev=0)


def glass_cab(p, pts, width, x=0.0):
    side(p, pts, width, glass((0.15, 0.2, 0.25), 0.75), x=x)


# --------------------------------------------------------------- cars and trucks

@VEH('jeep_military', 'Military jeep', 'jeep military 4x4 utility vehicle army olive open top', 'military survival urban', 'veh:Military jeep', size=2.5)
def b_jeep_military(r):
    ol = OLIVE()
    side(r, [(-2.0, 0.45), (-2.0, 0.95), (-0.8, 1.05), (-0.6, 1.05), (1.9, 1.05), (1.9, 0.45)], 1.7, ol)
    for sx in (-1, 1):
        side(r, [(-1.95, 0.5), (-1.95, 0.95), (-1.25, 1.0), (-1.1, 0.75), (-1.45, 0.55)], 0.22, ol, x=sx * 0.9)
        side(r, [(1.0, 0.5), (1.1, 0.95), (1.85, 1.0), (1.9, 0.5)], 0.22, ol, x=sx * 0.9)
    bc(r, 1.6, 0.06, 0.4, y=-0.6, z=1.3, m=glass((0.2, 0.25, 0.28), 0.7), rot=(-20, 0, 0), bev=0)
    bc(r, 1.66, 0.06, 0.06, y=-0.55, z=1.5, m=ol, rot=(-20, 0, 0), bev=0)
    for sx in (-1, 1):
        bc(r, 0.05, 0.06, 0.45, x=sx * 0.82, y=-0.62, z=1.28, m=ol, rot=(-20, 0, 0), bev=0)
    for k in range(5):
        bc(r, 0.04, 0.03, 0.3, x=-0.3 + k * 0.15, y=-2.02, z=0.75, m=STEEL_D(), bev=0)
    head_lamps(r, -2.02, 0.85, 0.6, r=0.08)
    for sx in (-1, 1):
        bx(r, 0.5, 0.5, 0.06, x=sx * 0.4, y=0.2, z=1.05, m=pm((0.08, 0.08, 0.06), 0, 0.8), bev=0.01)
        bx(r, 0.5, 0.08, 0.5, x=sx * 0.4, y=0.45, z=1.05, m=pm((0.08, 0.08, 0.06), 0, 0.8), bev=0.01)
    rd(r, (-0.85, 0.85, 1.05), (-0.85, 0.85, 1.9), 0.025, STEEL_D())
    rd(r, (0.85, 0.85, 1.05), (0.85, 0.85, 1.9), 0.025, STEEL_D())
    rd(r, (-0.85, 0.85, 1.9), (0.85, 0.85, 1.9), 0.025, STEEL_D())
    tyre(r, 0, 1.95, 0.75, 0.36, 0.22) if False else cx(r, 0.36, 0.22, y=1.98, z=0.85, m=RUBBER(), axis='Y', seg=20)
    cx(r, 0.2, 0.24, y=1.98, z=0.85, m=STEEL(), axis='Y', seg=16)
    for y in (-1.3, 1.3):
        axle_pair(r, y, 0.38, 0.8, 0.26)
    plate(r, [(-0.12, 0), (0.12, 0), (0.12, 0.18), (-0.12, 0.18)], 0.01, x=0.5, y=-2.0, z=0.95, m=WHITE())
    M.flat(cy(E(r, 0, -1.2, 1.06, rx=90), 0.18, 0.004, m=WHITE(), seg=5))


@VEH('pickup_truck', 'Pickup truck', 'pickup truck utility vehicle civilian farm work light truck', 'urban survival horror', 'veh:Utility vehicle', size=3.0)
def b_pickup_truck(r):
    paint = PAINT((0.45, 0.12, 0.08))
    side(r, [(-2.6, 0.4), (-2.6, 1.0), (-1.4, 1.1), (1.4, 1.1), (2.6, 1.1), (2.6, 0.4)], 1.85, paint)
    side(r, [(-1.25, 1.1), (-0.8, 1.75), (0.45, 1.75), (0.55, 1.1)], 1.7, paint)
    glass_cab(r, [(-1.2, 1.12), (-0.78, 1.7), (0.4, 1.7), (0.5, 1.12)], 1.74)
    bx(r, 1.75, 1.9, 0.02, y=1.55, z=0.98, m=pm((0.05, 0.05, 0.05), 0, 0.8), bev=0)
    bc(r, 1.86, 0.1, 0.2, y=-2.63, z=0.55, m=CHROME(), bev=0.02)
    bc(r, 1.3, 0.04, 0.3, y=-2.62, z=0.85, m=pm((0.08, 0.08, 0.08), 0.5, 0.5), bev=0)
    head_lamps(r, -2.62, 0.88, 0.75, r=0.08)
    tail_lamps(r, 2.62, 0.95, 0.85, 0.12, 0.25)
    bc(r, 1.86, 0.1, 0.18, y=2.63, z=0.5, m=CHROME(), bev=0.02)
    for y in (-1.65, 1.6):
        axle_pair(r, y, 0.4, 0.86, 0.26)
    bx(r, 0.6, 0.5, 0.35, x=0.3, y=1.4, z=1.0, m=pm((0.35, 0.25, 0.12), 0, 0.7), bev=0.02)


@VEH('sedan', 'Civilian car', 'car sedan civilian saloon family vehicle street parked', 'urban horror survival', 'veh:Civilian car', size=2.5)
def b_sedan(r):
    paint = PAINT((0.15, 0.3, 0.45), 0.35)
    side(r, [(-2.25, 0.35), (-2.25, 0.75), (-1.2, 0.9), (1.3, 0.92), (2.25, 0.85), (2.25, 0.35)], 1.78, paint)
    side(r, [(-1.2, 0.9), (-0.55, 1.42), (0.75, 1.42), (1.35, 0.92)], 1.6, paint)
    glass_cab(r, [(-1.12, 0.92), (-0.53, 1.37), (0.72, 1.37), (1.27, 0.94)], 1.64)
    for sx in (-1, 1):
        bc(r, 0.04, 0.06, 0.46, x=sx * 0.8, y=0.1, z=1.14, m=paint, bev=0)
    bc(r, 1.8, 0.1, 0.16, y=-2.27, z=0.45, m=pm((0.1, 0.1, 0.1), 0.3, 0.5), bev=0.02)
    bc(r, 1.8, 0.1, 0.16, y=2.27, z=0.45, m=pm((0.1, 0.1, 0.1), 0.3, 0.5), bev=0.02)
    head_lamps(r, -2.27, 0.65, 0.65, r=0.07)
    tail_lamps(r, 2.27, 0.72, 0.65, 0.25, 0.1)
    bc(r, 0.7, 0.03, 0.12, y=-2.27, z=0.65, m=pm((0.05, 0.05, 0.05), 0.5, 0.5), bev=0)
    plate(r, [(-0.22, 0), (0.22, 0), (0.22, 0.1), (-0.22, 0.1)], 0.01, y=2.33, z=0.48, m=pm((0.85, 0.85, 0.8), 0, 0.5)) if False else bc(r, 0.44, 0.01, 0.1, y=2.33, z=0.55, m=pm((0.85, 0.85, 0.8), 0, 0.5), bev=0)
    for y in (-1.45, 1.4):
        axle_pair(r, y, 0.33, 0.8, 0.22)


@VEH('police_car', 'Police car', 'police car cop patrol cruiser lightbar siren law', 'urban horror', 'veh:Police car', size=2.5, light=L('#4060ff', 2, True))
def b_police_car(r):
    black, white = PAINT((0.03, 0.03, 0.04), 0.35), PAINT((0.8, 0.8, 0.78), 0.35)
    side(r, [(-2.25, 0.35), (-2.25, 0.75), (-1.2, 0.9), (1.3, 0.92), (2.25, 0.85), (2.25, 0.35)], 1.78, black)
    side(r, [(-1.05, 0.45), (-1.05, 0.88), (0.95, 0.9), (0.95, 0.45)], 1.8, white)
    side(r, [(-1.2, 0.9), (-0.55, 1.42), (0.75, 1.42), (1.35, 0.92)], 1.6, white)
    glass_cab(r, [(-1.12, 0.92), (-0.53, 1.37), (0.72, 1.37), (1.27, 0.94)], 1.64)
    for sx in (-1, 1):
        bc(r, 0.04, 0.06, 0.46, x=sx * 0.8, y=0.1, z=1.14, m=white, bev=0)
    bx(r, 1.2, 0.3, 0.1, y=0.0, z=1.42, m=BLACK(), bev=0.02)
    bx(r, 0.55, 0.26, 0.1, x=-0.3, y=0.0, z=1.44, m=glass((1.0, 0.1, 0.05), 0.6, (1.0, 0.1, 0.05), 2.4), bev=0.02)
    bx(r, 0.55, 0.26, 0.1, x=0.3, y=0.0, z=1.44, m=glass((0.1, 0.2, 1.0), 0.6, (0.1, 0.2, 1.0), 2.4), bev=0.02)
    bc(r, 1.8, 0.14, 0.2, y=-2.3, z=0.45, m=BLACK(), bev=0.02)
    for k in range(4):
        bc(r, 0.05, 0.2, 0.3, x=-0.45 + k * 0.3, y=-2.38, z=0.55, m=STEEL_D(), bev=0)
    head_lamps(r, -2.27, 0.65, 0.65, r=0.07)
    tail_lamps(r, 2.27, 0.72, 0.65, 0.25, 0.1)
    for sx in (-1, 1):
        star = E(r, sx * 0.91, -0.05, 0.65, rz=sx * 90)
        M.flat(cy(E(star, rx=90), 0.12, 0.01, m=GOLD(), seg=5))
    for y in (-1.45, 1.4):
        axle_pair(r, y, 0.33, 0.8, 0.22)


@VEH('ambulance', 'Ambulance', 'ambulance emergency van medical paramedic hospital siren', 'urban horror survival', 'veh:Ambulance', size=3.0, light=L('#ff3030', 2, True))
def b_ambulance(r):
    white, red = PAINT((0.82, 0.82, 0.8), 0.35), PAINT((0.65, 0.06, 0.05), 0.4)
    side(r, [(-2.8, 0.4), (-2.8, 1.05), (-2.2, 1.25), (-1.6, 2.1), (-1.0, 2.15), (2.8, 2.15), (2.8, 0.4)], 2.0, white)
    glass_cab(r, [(-2.15, 1.27), (-1.6, 2.02), (-1.1, 2.05), (-1.1, 1.27)], 2.04)
    side(r, [(-2.8, 0.75), (2.8, 0.75), (2.8, 0.95), (-2.8, 0.95)], 2.04, red)
    for sx in (-1, 1):
        cr = E(r, sx * 1.03, 0.9, 1.5, rz=sx * 90)
        bc(cr, 0.5, 0.01, 0.14, m=red, bev=0)
        bc(cr, 0.14, 0.01, 0.5, m=red, bev=0)
    cr = E(r, 0, 2.82, 1.55)
    bc(cr, 0.5, 0.01, 0.14, m=red, bev=0)
    bc(cr, 0.14, 0.01, 0.5, m=red, bev=0)
    for sx in (-1, 1):
        bx(r, 0.3, 0.2, 0.15, x=sx * 0.75, y=-0.95, z=2.15, m=glass((1.0, 0.1, 0.05), 0.6, (1.0, 0.1, 0.05), 2.4), bev=0.02)
        bx(r, 0.3, 0.2, 0.15, x=sx * 0.75, y=2.7, z=2.15, m=glass((1.0, 0.1, 0.05), 0.6, (1.0, 0.1, 0.05), 2.4), bev=0.02)
    bc(r, 0.012, 2.6, 0.012, x=1.01, y=1.3, z=1.6, m=pm((0.5, 0.5, 0.5), 0, 0.6), bev=0)
    bc(r, 1.9, 0.12, 0.2, y=-2.85, z=0.5, m=pm((0.2, 0.2, 0.2), 0.3, 0.5), bev=0.02)
    head_lamps(r, -2.82, 0.95, 0.75, r=0.08)
    tail_lamps(r, 2.82, 1.0, 0.9, 0.12, 0.3)
    for y in (-1.75, 1.8):
        axle_pair(r, y, 0.38, 0.9, 0.26)


@VEH('cargo_truck', 'Cargo truck', 'truck cargo transport lorry military canvas covered army six wheels', 'military survival urban', 'veh:Transport truck;veh:Cargo truck', size=3.5)
def b_cargo_truck(r):
    ol, canvas = OLIVE(), CLOTH((0.22, 0.22, 0.13))
    side(r, [(-3.5, 0.6), (-3.5, 1.4), (-3.2, 1.55), (-2.2, 1.55), (-2.2, 0.6)], 2.3, ol)
    side(r, [(-2.2, 0.8), (-2.2, 2.5), (-1.2, 2.5), (-1.2, 0.8)], 2.3, ol)
    glass_cab(r, [(-2.25, 1.7), (-2.25, 2.35), (-1.6, 2.35), (-1.6, 1.7)], 2.34)
    bx(r, 2.3, 4.6, 0.25, y=1.15, z=0.75, m=STEEL_D(), bev=0.01)
    bx(r, 2.4, 4.5, 0.6, y=1.2, z=1.0, m=ol, bev=0.02)
    e = E(r, 0, 1.2, 1.6)
    side(e, [(-2.25, 0.0), (-2.25, 1.2), (-2.0, 1.45), (2.0, 1.45), (2.25, 1.2), (2.25, 0.0)], 2.38, canvas)
    for k in range(5):
        bc(e, 2.42, 0.05, 0.05, y=-1.8 + k * 0.9, z=1.44, m=CLOTH((0.18, 0.18, 0.1)), bev=0)
    bc(r, 2.3, 0.15, 0.25, y=-3.55, z=0.7, m=STEEL_D(), bev=0.01)
    for k in range(6):
        bc(r, 0.06, 0.04, 0.5, x=-0.4 + k * 0.16, y=-3.52, z=1.1, m=STEEL_D(), bev=0)
    head_lamps(r, -3.53, 1.15, 0.85, r=0.1)
    rd(r, (1.05, -1.5, 1.6), (1.05, -1.5, 2.7), 0.05, STEEL_D())
    for y in (-2.7, 1.6, 2.75):
        axle_pair(r, y, 0.5, 1.0, 0.32)


@VEH('fire_truck', 'Fire engine', 'fire truck engine ladder firefighters red emergency hose', 'urban horror survival', 'veh:Fire truck', size=4.0, light=L('#ff3020', 2, True))
def b_fire_truck(r):
    red, chrome = PAINT((0.6, 0.04, 0.03), 0.35), CHROME()
    side(r, [(-4.2, 0.55), (-4.2, 1.4), (-3.9, 2.6), (-2.2, 2.7), (-2.2, 0.55)], 2.4, red)
    glass_cab(r, [(-4.12, 1.6), (-3.88, 2.5), (-2.9, 2.55), (-2.9, 1.6)], 2.44)
    bx(r, 2.45, 6.3, 1.9, y=0.95, z=0.55, m=red, bev=0.03)
    for k in range(5):
        for sx in (-1, 1):
            bc(r, 0.02, 1.0, 1.4, x=sx * 1.23, y=-1.55 + k * 1.15, z=1.55, m=pm((0.5, 0.5, 0.52), 0.85, 0.35), bev=0)
    bc(r, 2.5, 6.3, 0.1, y=0.95, z=0.72, m=chrome, bev=0)
    for sx in (-1, 1):
        rd(r, (sx * 0.5, -1.5, 2.6), (sx * 0.5, 3.9, 2.85), 0.05, chrome)
        for k in range(14):
            y = -1.5 + k * 0.4
            rd(r, (-0.5, y, 2.6 + k * 0.018), (0.5, y, 2.6 + k * 0.018), 0.025, chrome)
    for sx in (-1, 1):
        bx(r, 0.35, 0.25, 0.18, x=sx * 0.7, y=-3.2, z=2.62, m=glass((1.0, 0.1, 0.05), 0.6, (1.0, 0.1, 0.05), 2.4), bev=0.02)
    bc(r, 2.4, 0.15, 0.3, y=-4.27, z=0.7, m=chrome, bev=0.02)
    head_lamps(r, -4.25, 1.15, 0.9, r=0.11)
    for y in (-3.0, 2.0, 3.2):
        axle_pair(r, y, 0.52, 1.05, 0.34)


@VEH('forklift', 'Forklift', 'forklift lift truck warehouse pallet forks loading dock', 'urban survival military', 'veh:Forklift;ind:Forklifts', size=2.5)
def b_forklift(r):
    yel, black = YELLOW_P(), BLACK()
    side(r, [(-0.6, 0.25), (-0.6, 1.0), (0.4, 1.0), (1.1, 1.15), (1.3, 0.9), (1.3, 0.25)], 1.15, yel)
    bx(r, 1.1, 0.6, 0.55, y=1.05, z=0.35, m=pm((0.15, 0.15, 0.15), 0.4, 0.5), bev=0.04)
    for sx in (-1, 1):
        for sy in (-1, 1):
            rd(r, (sx * 0.5, -0.5 if sy < 0 else 0.7, 1.0), (sx * 0.5, -0.35 if sy < 0 else 0.75, 2.15), 0.03, black)
    bx(r, 1.1, 1.3, 0.05, y=0.15, z=2.15, m=black, bev=0.01)
    for k in range(5):
        bc(r, 1.05, 0.04, 0.03, y=-0.4 + k * 0.28, z=2.18, m=black, bev=0)
    bx(r, 0.45, 0.4, 0.1, y=0.25, z=1.0, m=black, bev=0.03)
    bx(r, 0.45, 0.1, 0.45, y=0.42, z=1.05, m=black, bev=0.03)
    rd(r, (0, -0.35, 1.0), (0, -0.45, 1.35), 0.02, black)
    tor(r, 0.13, 0.015, 0, -0.45, 1.38, m=black, rot=(-30, 0, 0), seg=16)
    for sx in (-1, 1):
        bx(r, 0.08, 0.12, 2.1, x=sx * 0.35, y=-0.75, z=0.1, m=STEEL_D(), bev=0.01)
    bx(r, 0.8, 0.06, 0.08, y=-0.72, z=2.1, m=STEEL_D(), bev=0)
    e = E(r, 0, -0.85, 0.45)
    bx(e, 0.9, 0.06, 0.5, m=STEEL_D(), bev=0.01)
    for sx in (-1, 1):
        bx(e, 0.1, 1.1, 0.05, x=sx * 0.25, y=-0.58, m=STEEL_D(), bev=0.005)
        bx(e, 0.1, 0.05, 0.45, x=sx * 0.25, y=-0.03, m=STEEL_D(), bev=0.005)
    for sx in (-1, 1):
        tyre(r, sx * 0.5, -0.35, 0.33, 0.33, 0.25)
        tyre(r, sx * 0.48, 1.05, 0.27, 0.27, 0.22)
    bx(r, 0.25, 0.25, 0.08, x=0.3, y=0.15, z=2.2, m=gm((1.0, 0.6, 0.1), 2), bev=0.02)


@VEH('motorcycle', 'Motorcycle', 'motorcycle motorbike bike two wheels rider road', 'urban survival military horror', 'veh:Motorcycle', size=1.0, elev=12,
     solid=False)
def b_motorcycle(r):
    paint, chrome, black = PAINT((0.5, 0.06, 0.04), 0.3), CHROME(), BLACK()
    for y in (-0.72, 0.68):
        cx(r, 0.32, 0.12, y=y, z=0.32, m=RUBBER(), seg=24)
        cx(r, 0.2, 0.13, y=y, z=0.32, m=chrome, seg=16)
        cx(r, 0.05, 0.16, y=y, z=0.32, m=STEEL_D(), seg=10)
    for sx in (-1, 1):
        rd(r, (sx * 0.08, -0.72, 0.32), (sx * 0.08, -0.5, 0.95), 0.025, chrome)
    rd(r, (-0.3, -0.45, 1.02), (0.3, -0.45, 1.02), 0.018, black)
    bl(r, 0.12, 0, -0.45, 0.82, m=chrome, s=(1, 0.6, 1)) if False else cx(r, 0.09, 0.06, y=-0.58, z=0.88, m=chrome, axis='Y', seg=16)
    cx(r, 0.07, 0.01, y=-0.615, z=0.88, m=gm((1.0, 0.95, 0.8), 2.4), axis='Y', seg=16)
    bl(r, 0.18, 0, -0.15, 0.8, m=paint, s=(0.75, 1.5, 0.6))
    bx(r, 0.24, 0.55, 0.1, y=0.25, z=0.78, m=black, bev=0.04)
    bx(r, 0.26, 0.45, 0.3, y=-0.05, z=0.35, m=pm((0.25, 0.25, 0.27), 0.7, 0.4), bev=0.04)
    rd(r, (0.15, 0.0, 0.35), (0.16, 0.75, 0.42), 0.04, chrome)
    rd(r, (0, 0.2, 0.55), (0, 0.68, 0.32), 0.025, chrome)
    side(r, [(0.35, 0.5), (0.55, 0.75), (0.95, 0.7), (0.95, 0.55)], 0.2, paint)
    bc(r, 0.1, 0.03, 0.05, y=0.96, z=0.65, m=gm((0.9, 0.08, 0.05), 1.8), bev=0)


@VEH('helicopter', 'Helicopter', 'helicopter chopper military transport rotor aircraft gunship', 'military urban survival', 'veh:Helicopter', size=4.0)
def b_helicopter(r):
    ol = OLIVE()
    bl(r, 1.2, 0, -0.6, 1.5, m=ol, s=(1, 2.2, 0.95))
    glass_m = glass((0.15, 0.2, 0.25), 0.75)
    bl(r, 0.95, 0, -2.2, 1.55, m=glass_m, s=(0.95, 1.0, 0.8))
    rd(r, (0, 1.2, 1.9), (0, 7.0, 2.3), 0.35, ol, r2=0.15)
    side(r, [(6.4, 2.1), (7.2, 3.6), (7.5, 3.6), (7.1, 2.1)], 0.12, ol)
    bc(r, 1.8, 0.4, 0.06, y=6.6, z=2.2, m=ol, bev=0.01)
    cx(r, 0.7, 0.06, x=0.12, y=7.3, z=3.0, m=glass((0.2, 0.2, 0.2), 0.25), seg=20)
    cy(r, 0.35, 0.5, y=-0.4, z=2.6, m=ol, r2=0.25, seg=16)
    cy(r, 0.12, 0.4, y=-0.4, z=3.1, m=STEEL_D(), seg=12)
    for k in range(4):
        e = E(r, 0, -0.4, 3.45, rz=k * 90 + 20)
        bc(e, 0.35, 5.6, 0.04, y=2.8, m=pm((0.08, 0.08, 0.08), 0.3, 0.5), bev=0)
    for sx in (-1, 1):
        rd(r, (sx * 0.95, -2.2, 0.08), (sx * 0.95, 1.4, 0.08), 0.06, STEEL_D())
        for y in (-1.4, 0.6):
            rd(r, (sx * 0.95, y, 0.08), (sx * 0.6, y, 0.75), 0.05, STEEL_D())
        bx(r, 0.04, 1.3, 0.9, x=sx * 1.16, y=-0.4, z=1.0, m=pm((0.08, 0.09, 0.05), 0.15, 0.7), bev=0)
        bc(r, 0.04, 0.4, 0.35, x=sx * 1.17, y=-1.25, z=1.95, m=glass_m, bev=0)
    for sx in (-1, 1):
        bc(r, 1.0, 0.3, 0.06, x=sx * 1.6, y=-0.2, z=1.4, m=ol, bev=0.01)
        cy(E(r, sx * 1.95, -0.3, 1.3, rx=90), 0.14, 0.9, m=STEEL_D(), seg=10)


@VEH('fighter_jet', 'Fighter jet', 'fighter jet aircraft military plane air force wings', 'military scifi', 'veh:Fighter aircraft', size=4.0, elev=24)
def b_fighter_jet(r):
    grey = PAINT((0.3, 0.33, 0.36), 0.45)
    cy(E(r, 0, -4.5, 1.6, rx=90), 0.6, 2.8, m=grey, r2=0.03, seg=16)
    cx(r, 0.65, 9.0, y=0.0, z=1.6, m=grey, axis='Y', seg=16)
    bl(r, 0.45, 0, -3.6, 2.1, m=glass((0.6, 0.45, 0.15), 0.75, (0.3, 0.2, 0.05), 0.3), s=(0.9, 2.6, 0.75))
    slab(r, [(0, -2.5), (5.0, 2.5), (5.0, 3.6), (0, 3.2), (-5.0, 3.6), (-5.0, 2.5)], 0.12, z=1.45, m=grey)
    slab(r, [(0, 3.4), (2.3, 4.6), (2.3, 5.1), (0, 5.0), (-2.3, 5.1), (-2.3, 4.6)], 0.08, z=1.6, m=grey)
    for sx in (-1, 1):
        side(r, [(3.4, 2.0), (4.6, 4.0), (5.2, 4.0), (5.0, 2.0)], 0.1, grey, x=sx * 0.6)
        bc(r, 0.5, 1.6, 0.5, x=sx * 0.75, y=-1.6, z=1.4, m=grey, bev=0.05)
    cx(r, 0.55, 0.3, y=4.55, z=1.6, m=pm((0.1, 0.1, 0.1), 0.6, 0.5), axis='Y', seg=16)
    cx(r, 0.4, 0.32, y=4.57, z=1.6, m=gm((1.0, 0.45, 0.1), 2), axis='Y', seg=16)
    for y, h in ((-3.8, 1.1), (1.0, 1.1)):
        for sx in ((0,) if y < 0 else (-1.4, 1.4)):
            rd(r, (sx, y, 0.3), (sx, y, 1.3), 0.05, STEEL_D())
            cx(r, 0.3 if y > 0 else 0.22, 0.2, x=sx, y=y, z=0.3 if y > 0 else 0.22, m=RUBBER(), seg=16)


@VEH('transport_plane', 'Transport plane', 'cargo transport aircraft plane propeller twin engine airlift', 'military survival urban', 'veh:Cargo aircraft;veh:Transport aircraft', size=4.0, elev=24)
def b_transport_plane(r):
    grey = PAINT((0.35, 0.38, 0.33), 0.5)
    cx(r, 1.2, 10.0, y=0.0, z=2.0, m=grey, axis='Y', seg=20)
    bl(r, 1.2, 0, -5.0, 2.0, m=grey, s=(1, 1.3, 1))
    side(r, [(4.5, 1.5), (5.0, 1.3), (7.5, 2.6), (7.5, 3.0), (5.0, 3.2)], 2.1, grey)
    side(r, [(6.2, 3.0), (7.2, 5.2), (7.9, 5.2), (7.6, 3.0)], 0.15, grey)
    slab(r, [(-1.6, 6.6), (1.6, 6.6), (1.6, 7.6), (-1.6, 7.6)], 0.1, z=3.0, m=grey) if False else bx(r, 4.4, 1.1, 0.1, y=7.1, z=3.0, m=grey, bev=0.02)
    bx(r, 16.0, 2.0, 0.2, y=-0.8, z=3.1, m=grey, bev=0.05)
    bc(r, 1.3, 0.1, 0.35, y=-5.6, z=2.5, m=glass((0.15, 0.2, 0.25), 0.75), rot=(-30, 0, 0), bev=0)
    for sx in (-1, 1):
        cx(r, 0.45, 2.6, x=sx * 3.4, y=-1.2, z=2.9, m=grey, axis='Y', seg=16)
        cy(E(r, sx * 3.4, -2.55, 2.9, rx=90), 0.25, 0.25, m=STEEL_D(), r2=0.1, seg=12)
        for k in range(4):
            bc(E(r, sx * 3.4, -2.75, 2.9, ry=k * 45 + 15), 0.2, 0.04, 3.2, m=pm((0.08, 0.08, 0.08), 0.3, 0.5), bev=0)
        rd(r, (sx * 1.2, -0.5, 0.9), (sx * 1.0, -0.5, 1.4), 0.08, STEEL_D())
        cx(r, 0.45, 0.35, x=sx * 1.3, y=-0.5, z=0.45, m=RUBBER(), seg=16)
    cx(r, 0.3, 0.25, y=-4.2, z=0.3, m=RUBBER(), seg=14)
    rd(r, (0, -4.2, 0.3), (0, -4.2, 1.0), 0.06, STEEL_D())


@VEH('wheel_loader', 'Wheel loader', 'wheel loader front loader bucket construction mining earthmover yellow', 'urban survival military', 'veh:Industrial loader', size=4.0)
def b_wheel_loader(r):
    yel, black = YELLOW_P(), pm((0.06, 0.06, 0.06), 0.3, 0.6)
    bx(r, 2.0, 3.4, 1.0, y=0.5, z=0.8, m=yel, bev=0.05)
    bx(r, 2.1, 1.5, 1.2, y=1.8, z=0.8, m=yel, bev=0.06)
    for k in range(5):
        bc(r, 1.8, 0.04, 0.08, y=2.56, z=1.0 + k * 0.2, m=black, bev=0)
    bx(r, 1.4, 1.4, 1.5, y=0.3, z=1.8, m=yel, bev=0.03)
    glass_cab(r, [(-0.38, 1.9), (-0.38, 3.2), (0.95, 3.2), (0.95, 1.9)], 1.44)
    bx(r, 1.6, 1.6, 0.08, y=0.3, z=3.3, m=yel, bev=0.02)
    rd(r, (0.0, 1.6, 1.85), (0, 1.6, 2.6), 0.08, STEEL_D())
    for sx in (-1, 1):
        rd(r, (sx * 0.6, -0.8, 1.3), (sx * 0.65, -2.6, 0.95), 0.12, yel)
        rd(r, (sx * 0.35, -0.8, 1.8), (sx * 0.35, -2.4, 1.7), 0.09, STEEL_D())
    e = E(r, 0, -3.0, 0.2, rx=8)
    bx(e, 2.6, 1.0, 0.06, m=yel, bev=0.02)
    bx(e, 2.6, 0.06, 1.0, y=0.5, m=yel, bev=0.02)
    for sx in (-1, 1):
        side(e, [(-0.5, 0.0), (0.5, 0.0), (0.5, 1.0), (-0.1, 0.4)], 0.06, yel, x=sx * 1.3)
    for y in (-1.3, 1.6):
        axle_pair(r, y, 0.8, 1.05, 0.6)


@VEH('excavator', 'Excavator', 'excavator digger tracked construction arm bucket earthmover', 'urban survival military', 'veh:Excavator', size=4.0)
def b_excavator(r):
    yel, black = YELLOW_P(), pm((0.06, 0.06, 0.06), 0.3, 0.6)
    for sx in (-1, 1):
        track_unit(r, sx * 1.1, 4.2, 0.85, 0.6, black, 6)
    bx(r, 1.4, 1.8, 0.3, z=0.6, m=STEEL_D(), bev=0.02)
    cy(r, 0.7, 0.15, z=0.9, m=STEEL_D(), seg=20)
    e = E(r, 0, 0.3, 1.05)
    bx(e, 2.6, 3.0, 1.0, y=0.4, m=yel, bev=0.05)
    bx(e, 2.6, 0.9, 1.3, y=1.5, m=yel, bev=0.05)
    bx(e, 1.0, 1.2, 1.7, x=-0.75, y=-0.5, z=1.0, m=yel, bev=0.04)
    glass_cab(e, [(-1.1, 1.15), (-1.1, 2.6), (0.05, 2.6), (0.05, 1.15)], 1.04, x=-0.75)
    cy(e, 0.08, 0.6, x=0.8, y=1.3, z=1.0, m=STEEL_D())
    boom = [(0.35, -0.9, 0.9), (0.35, -2.6, 3.4), (0.35, -4.6, 2.6)]
    for p1, p2 in zip(boom, boom[1:]):
        rd(e, p1, p2, 0.22, yel)
    bl(e, 0.24, *boom[1], m=yel)
    rd(e, (0.35, -4.6, 2.6), (0.35, -5.0, 0.6), 0.14, yel)
    rd(e, (0.35, -1.1, 1.3), (0.35, -2.3, 3.0), 0.07, CHROME())
    b = E(e, 0.35, -5.0, 0.4, rx=-30)
    bx(b, 0.9, 0.7, 0.06, m=yel, bev=0.01)
    bx(b, 0.9, 0.06, 0.6, y=0.35, m=yel, bev=0.01)
    for sx in (-1, 1):
        side(b, [(-0.35, 0.0), (0.35, 0.0), (0.35, 0.6), (0.0, 0.3)], 0.05, yel, x=sx * 0.45)
    for k in range(4):
        bc(b, 0.08, 0.15, 0.06, x=-0.3 + k * 0.2, y=-0.4, z=0.02, m=STEEL_D(), bev=0)


@VEH('bulldozer', 'Bulldozer', 'bulldozer dozer tracked blade construction earthmover crawler', 'urban survival military', 'veh:Bulldozer', size=3.5)
def b_bulldozer(r):
    yel, black = YELLOW_P(), pm((0.06, 0.06, 0.06), 0.3, 0.6)
    for sx in (-1, 1):
        track_unit(r, sx * 1.05, 3.4, 0.9, 0.55, black, 5)
    bx(r, 1.6, 3.2, 0.9, y=0.0, z=0.7, m=yel, bev=0.04)
    bx(r, 1.6, 1.6, 0.5, y=-0.9, z=1.6, m=yel, bev=0.04)
    for k in range(5):
        bc(r, 1.3, 0.04, 0.06, x=0, y=-1.72, z=1.0 + k * 0.18, m=black, bev=0)
    rd(r, (0.5, -1.2, 2.1), (0.5, -1.2, 2.7), 0.07, STEEL_D())
    bx(r, 1.5, 1.4, 1.3, y=0.75, z=1.6, m=yel, bev=0.03)
    glass_cab(r, [(0.05, 1.75), (0.05, 2.8), (1.45, 2.8), (1.45, 1.75)], 1.54)
    bx(r, 1.7, 1.6, 0.08, y=0.75, z=2.9, m=yel, bev=0.02)
    e = E(r, 0, -2.4, 0.05)
    plate(e, [(-1.7, 0), (1.7, 0), (1.75, 1.3), (-1.75, 1.3)], 0.15, y=0.1, m=yel)
    bx(e, 3.4, 0.2, 0.1, y=-0.15, m=STEEL_D(), bev=0.01)
    for sx in (-1, 1):
        rd(r, (sx * 1.05, -2.3, 0.6), (sx * 1.05, -0.6, 0.6), 0.09, yel)
        rd(r, (sx * 0.5, -2.3, 1.2), (sx * 0.5, -1.2, 1.5), 0.06, CHROME())
    for k in range(3):
        rd(r, (-0.3 + k * 0.3, 1.6, 0.6), (-0.3 + k * 0.3, 2.3, 0.1), 0.05, STEEL_D())


@VEH('mining_vehicle', 'Mining shuttle car', 'mining vehicle shuttle car underground mine low profile haulage machine', 'urban survival horror', 'veh:Mining vehicle;veh:Mining machine', size=3.5)
def b_mining_vehicle(r):
    yel, black = YELLOW_P(), pm((0.06, 0.06, 0.06), 0.3, 0.6)
    bx(r, 2.4, 5.8, 0.6, z=0.5, m=yel, bev=0.04)
    side(r, [(-2.2, 1.1), (2.4, 1.1), (2.4, 1.6), (-2.2, 1.5)], 2.4, pm((0.25, 0.25, 0.25), 0.6, 0.5))
    bl(r, 1.0, 0, 0.3, 1.2, m=pm((0.18, 0.16, 0.15), 0, 0.95), s=(1.05, 2.0, 0.35))
    bx(r, 0.9, 1.0, 0.75, x=0.6, y=-2.6, z=1.1, m=yel, bev=0.03)
    for sx in (-1, 1):
        rd(r, (0.25 + sx * 0.0, -3.1, 1.1), (0.25, -3.1, 1.95), 0.04, black) if sx < 0 else rd(r, (0.95, -3.1, 1.1), (0.95, -3.1, 1.95), 0.04, black)
    bx(r, 1.0, 1.1, 0.06, x=0.6, y=-2.6, z=1.95, m=black, bev=0.01)
    head_lamps(r, -2.92, 0.85, 0.85, r=0.09)
    cx(r, 0.12, 0.08, x=-0.85, y=-2.88, z=1.0, m=gm((1.0, 0.6, 0.1), 2), axis='Y', seg=12)
    for y in (-1.8, 1.8):
        axle_pair(r, y, 0.5, 1.15, 0.45)


@VEH('mining_drill', 'Drill rig', 'mining drill rig tracked mast boring rock quarry jumbo', 'urban survival', 'veh:Mining drill', size=3.5)
def b_mining_drill(r):
    yel, black = YELLOW_P(), pm((0.06, 0.06, 0.06), 0.3, 0.6)
    for sx in (-1, 1):
        track_unit(r, sx * 0.9, 3.0, 0.7, 0.5, black, 5)
    bx(r, 1.8, 3.0, 0.9, y=0.3, z=0.6, m=yel, bev=0.04)
    bx(r, 1.1, 1.2, 1.4, x=0.35, y=0.7, z=1.5, m=yel, bev=0.03)
    glass_cab(r, [(0.15, 1.7), (0.15, 2.7), (1.25, 2.7), (1.25, 1.7)], 1.14, x=0.35)
    e = E(r, -0.5, -1.4, 0.7, rx=-8)
    bx(e, 0.35, 0.35, 4.6, m=pm((0.45, 0.45, 0.47), 0.7, 0.4), bev=0.02)
    for k in range(10):
        bc(e, 0.4, 0.04, 0.04, y=-0.17, z=0.3 + k * 0.45, m=STEEL_D(), rot=(0, 30 * (1 if k % 2 else -1), 0), bev=0)
    cy(e, 0.05, 4.0, y=-0.28, z=0.1, m=CHROME())
    cy(e, 0.12, 0.3, y=-0.28, z=-0.2, m=STEEL_D(), r2=0.04, seg=12)
    bx(e, 0.6, 0.5, 0.4, y=0.0, z=4.4, m=yel, bev=0.02)
    rd(r, (-0.5, -0.5, 1.4), (-0.5, -1.25, 3.0), 0.08, CHROME())


@VEH('boxcar', 'Freight wagon', 'train freight wagon boxcar railway cargo rail car', 'urban survival horror military', 'veh:Cargo train;veh:Freight train', size=4.0)
def b_boxcar(r):
    paint = PAINT((0.35, 0.12, 0.07), 0.6)
    bx(r, 2.9, 12.0, 2.8, z=1.2, m=paint, bev=0.04)
    for k in range(17):
        bc(r, 2.92, 0.06, 2.8, y=-5.6 + k * 0.7, z=2.6, m=pm((0.3, 0.1, 0.06), 0.5, 0.6), bev=0)
    cx(r, 1.45, 12.0, z=3.9, m=paint, axis='Y', seg=24, r2=None) if False else bx(r, 3.0, 12.1, 0.12, z=4.0, m=pm((0.25, 0.25, 0.26), 0.5, 0.6), bev=0.02)
    for sx in (-1, 1):
        bc(r, 0.06, 2.0, 2.4, x=sx * 1.47, y=0.0, z=2.4, m=pm((0.3, 0.1, 0.06), 0.5, 0.6), bev=0)
        bc(r, 0.08, 2.2, 0.08, x=sx * 1.5, y=0.0, z=3.65, m=STEEL_D(), bev=0)
    bx(r, 2.6, 12.4, 0.3, z=0.95, m=STEEL_D(), bev=0.02)
    for y in (-4.5, 4.5):
        bx(r, 2.0, 2.4, 0.5, y=y, z=0.45, m=STEEL_D(), bev=0.02)
        for dy in (-0.8, 0.8):
            for sx in (-1, 1):
                cx(r, 0.45, 0.15, x=sx * 0.72, y=y + dy, z=0.45, m=STEEL_D(), seg=16)
    for sy in (-1, 1):
        bx(r, 0.4, 0.5, 0.3, y=sy * 6.3, z=0.85, m=STEEL_D(), bev=0.02)
        rd(r, (1.2, sy * 6.0, 1.3), (1.2, sy * 6.0, 3.9), 0.03, STEEL_D())
    for sx in (-1, 1):
        bx(r, 0.1, 13.0, 0.12, x=sx * 0.72, m=STEEL(), bev=0)


@VEH('locomotive', 'Diesel locomotive', 'train locomotive diesel engine railway passenger cargo rail', 'urban survival horror military', 'veh:Passenger train;veh:Cargo train', size=4.0)
def b_locomotive(r):
    paint, dark = PAINT((0.1, 0.25, 0.4), 0.5), STEEL_D()
    bx(r, 3.0, 15.0, 0.35, z=1.1, m=dark, bev=0.02)
    side(r, [(-7.4, 1.45), (-7.4, 3.2), (-6.9, 4.1), (-4.5, 4.2), (-4.5, 1.45)], 3.0, paint)
    glass_cab(r, [(-7.3, 3.1), (-6.85, 3.95), (-5.6, 4.0), (-5.6, 3.1)], 3.04)
    bx(r, 2.6, 11.4, 2.6, y=1.4, z=1.45, m=paint, bev=0.05)
    side(r, [(-4.5, 1.6), (7.1, 1.6), (7.1, 2.0), (-4.5, 2.0)], 3.04, pm((0.75, 0.55, 0.1), 0.3, 0.5))
    for k in range(6):
        bc(r, 2.62, 0.9, 0.5, y=-3.5 + k * 1.8, z=3.7, m=dark, bev=0.02) if k % 2 == 0 else None
        for sx in (-1, 1):
            bc(r, 0.02, 1.2, 0.6, x=sx * 1.31, y=-3.0 + k * 1.8, z=3.0, m=pm((0.05, 0.08, 0.1), 0.6, 0.5), bev=0)
    head_lamps(r, -7.45, 3.5, 0.0, r=0.2)
    head_lamps(r, -7.45, 1.9, 1.1, r=0.12)
    for sy in (-1, 1):
        bx(r, 2.4, 3.6, 0.8, y=sy * 4.6, z=0.3, m=dark, bev=0.02)
        for dy in (-1.2, 0.0, 1.2):
            for sx in (-1, 1):
                cx(r, 0.5, 0.15, x=sx * 0.72, y=sy * 4.6 + dy, z=0.5, m=dark, seg=16)
    bc(r, 2.9, 0.4, 0.5, y=-7.6, z=0.85, m=dark, bev=0.02)
    for k in range(5):
        rd(r, (-1.3 + k * 0.65, -7.8, 0.5), (-1.0 + k * 0.5, -7.4, 1.1), 0.04, dark)


@VEH('subway_car', 'Subway car', 'subway metro underground train carriage commuter doors', 'urban horror survival scifi', 'veh:Subway train', size=4.0)
def b_subway_car(r):
    body, stripe, dark = pm((0.6, 0.62, 0.65), 0.85, 0.35), PAINT((0.65, 0.12, 0.08)), STEEL_D()
    bx(r, 2.8, 15.0, 2.9, z=0.9, m=body, bev=0.06)
    side(r, [(-7.52, 1.3), (7.52, 1.3), (7.52, 1.55), (-7.52, 1.55)], 2.84, stripe)
    for k in range(4):
        y = -5.4 + k * 3.6
        for sx in (-1, 1):
            bc(r, 0.03, 1.3, 2.0, x=sx * 1.41, y=y, z=2.0, m=pm((0.45, 0.47, 0.5), 0.85, 0.35), bev=0)
            bc(r, 0.035, 0.5, 1.1, x=sx * 1.41, y=y - 0.33, z=2.4, m=glass((0.15, 0.2, 0.25), 0.75), bev=0)
            bc(r, 0.035, 0.5, 1.1, x=sx * 1.41, y=y + 0.33, z=2.4, m=glass((0.15, 0.2, 0.25), 0.75), bev=0)
            if k < 3:
                bc(r, 0.035, 1.6, 0.8, x=sx * 1.41, y=y + 1.8, z=2.6, m=glass((0.15, 0.2, 0.25), 0.75), bev=0)
    bc(r, 2.0, 0.04, 1.0, y=-7.52, z=2.6, m=glass((0.15, 0.2, 0.25), 0.75), bev=0)
    bc(r, 0.8, 0.04, 0.3, y=-7.52, z=3.4, m=gm((0.95, 0.7, 0.2), 1.6), bev=0)
    head_lamps(r, -7.53, 1.25, 0.9, r=0.12)
    for sy in (-1, 1):
        bx(r, 2.2, 2.6, 0.6, y=sy * 5.3, z=0.25, m=dark, bev=0.02)
        for dy in (-0.8, 0.8):
            for sx in (-1, 1):
                cx(r, 0.4, 0.12, x=sx * 0.72, y=sy * 5.3 + dy, z=0.4, m=dark, seg=16)
    bx(r, 2.0, 12.0, 0.2, z=3.8, m=pm((0.35, 0.36, 0.38), 0.6, 0.5), bev=0.02)


@VEH('armored_train', 'Armoured railcar', 'armoured train railcar turret military rail armored war', 'military survival horror', 'veh:Armored train', size=4.0)
def b_armored_train(r):
    armor, dark = pm((0.18, 0.2, 0.17), 0.5, 0.6), STEEL_D()
    bx(r, 2.9, 12.0, 0.35, z=1.0, m=dark, bev=0.02)
    side(r, [(-6.0, 1.35), (-6.0, 2.6), (-5.4, 3.0), (5.4, 3.0), (6.0, 2.6), (6.0, 1.35)], 3.0, armor)
    for k in range(8):
        bc(r, 0.06, 0.3, 0.15, x=1.52, y=-4.5 + k * 1.3, z=2.4, m=pm((0.02, 0.02, 0.02), 0, 0.9), bev=0)
        bc(r, 0.06, 0.3, 0.15, x=-1.52, y=-4.5 + k * 1.3, z=2.4, m=pm((0.02, 0.02, 0.02), 0, 0.9), bev=0)
    for k in range(14):
        cx(r, 0.04, 3.05, y=-5.5 + k * 0.85, z=1.6, m=armor, seg=6)
    e = E(r, 0, -2.0, 3.0)
    cy(e, 1.1, 0.8, m=armor, r2=0.95, seg=16)
    cx(e, 0.12, 3.2, y=-2.0, z=0.4, m=dark, axis='Y', seg=12)
    cx(e, 0.18, 0.5, y=-0.8, z=0.4, m=armor, axis='Y', seg=12)
    e2 = E(r, 0, 3.0, 3.0)
    cy(e2, 0.8, 0.6, m=armor, r2=0.7, seg=16)
    for sx in (-1, 1):
        cx(e2, 0.06, 1.5, x=sx * 0.2, y=0.9, z=0.3, m=dark, axis='Y', seg=8)
    for sy in (-1, 1):
        bx(r, 2.2, 2.6, 0.6, y=sy * 4.3, z=0.25, m=dark, bev=0.02)
        for dy in (-0.8, 0.8):
            for sx in (-1, 1):
                cx(r, 0.45, 0.12, x=sx * 0.72, y=sy * 4.3 + dy, z=0.45, m=dark, seg=16)
        bc(r, 3.0, 0.3, 0.9, y=sy * 6.1, z=1.4, m=armor, rot=(sy * 20, 0, 0), bev=0.02)


@VEH('apc', 'Armoured personnel carrier', 'apc armored personnel carrier eight wheels military troop transport turret', 'military survival', 'veh:Armored personnel carrier', size=4.0)
def b_apc(r):
    armor = OLIVE()
    side(r, [(-3.4, 0.7), (-3.4, 1.1), (-2.6, 2.0), (3.2, 2.1), (3.4, 1.8), (3.4, 0.7)], 2.7, armor)
    for sx in (-1, 1):
        side(r, [(-3.0, 1.6), (3.1, 1.6), (3.1, 1.9), (-2.4, 2.0)], 0.3, armor, x=sx * 1.3)
    e = E(r, 0, -0.3, 2.05)
    cy(e, 0.7, 0.45, m=armor, r2=0.55, seg=8)
    cx(e, 0.07, 2.0, y=-1.4, z=0.28, m=STEEL_D(), axis='Y', seg=10)
    cx(e, 0.12, 0.5, y=-0.6, z=0.28, m=armor, axis='Y', seg=10)
    cy(r, 0.35, 0.15, x=0.6, y=1.2, z=2.08, m=armor, seg=12)
    for k in range(3):
        bc(r, 0.25, 0.04, 0.12, x=-0.9 + k * 0.4, y=-2.95, z=1.7, m=glass((0.15, 0.2, 0.25), 0.75), rot=(-48, 0, 0), bev=0)
    head_lamps(r, -3.42, 1.0, 1.1, r=0.09)
    for sx in (-1, 1):
        bc(r, 0.05, 1.0, 1.0, x=sx * 1.36, y=1.8, z=1.2, m=armor, bev=0.01)
        cx(r, 0.04, 0.06, x=sx * 1.4, y=1.5, z=1.2, m=STEEL_D(), seg=8)
    for y in (-2.1, -0.75, 0.75, 2.1):
        axle_pair(r, y, 0.55, 1.1, 0.42)


@VEH('tank', 'Battle tank', 'tank battle tank armour tracks turret cannon military war', 'military survival', 'veh:Tank', size=4.0)
def b_tank(r):
    armor, black = OLIVE(), pm((0.06, 0.06, 0.06), 0.3, 0.6)
    for sx in (-1, 1):
        track_unit(r, sx * 1.45, 7.0, 1.0, 0.7, black, 7)
        bx(r, 0.75, 7.0, 0.08, x=sx * 1.45, z=1.05, m=armor, bev=0.01)
    side(r, [(-3.6, 0.6), (-3.6, 0.9), (-2.8, 1.75), (3.4, 1.8), (3.6, 1.2), (3.6, 0.6)], 2.4, armor)
    e = E(r, 0, 0.4, 1.8)
    slab(e, [(-1.3, -1.6), (1.3, -1.6), (1.6, -0.6), (1.6, 1.8), (-1.6, 1.8), (-1.6, -0.6)], 0.8, m=armor, bev=0.05)
    cx(e, 0.2, 0.9, y=-2.0, z=0.4, m=armor, axis='Y', seg=12)
    cx(e, 0.11, 4.6, y=-4.6, z=0.42, m=armor, axis='Y', seg=12)
    cx(e, 0.16, 0.5, y=-5.5, z=0.42, m=armor, axis='Y', seg=12)
    cy(e, 0.45, 0.25, x=0.6, y=0.5, z=0.8, m=armor, seg=12)
    cy(e, 0.38, 0.06, x=0.6, y=0.5, z=1.05, m=armor, seg=12)
    rd(e, (0.6, 0.5, 1.1), (0.6, 0.9, 1.3), 0.03, STEEL_D())
    bx(e, 2.6, 0.8, 0.5, y=1.9, z=0.15, m=armor, bev=0.03)
    for sx in (-1, 1):
        for k in range(3):
            cx(e, 0.06, 0.2, x=sx * 1.45, y=-0.9 + k * 0.15, z=0.6, m=STEEL_D(), seg=8)
    head_lamps(r, -3.62, 1.2, 1.0, r=0.08)


@VEH('artillery_gun', 'Field artillery gun', 'artillery howitzer field gun cannon towed military emplacement', 'military survival', 'veh:Stationary artillery', size=4.0)
def b_artillery_gun(r):
    armor, dark = OLIVE(), STEEL_D()
    for sx in (-1, 1):
        tyre(r, sx * 0.95, 0.0, 0.6, 0.6, 0.3)
    cx(r, 0.08, 2.0, z=0.6, m=dark)
    plate(r, [(-0.9, 0.0), (0.9, 0.0), (0.8, 1.3), (-0.8, 1.3)], 0.06, y=-0.6, z=0.4, m=armor)
    bx(r, 0.7, 1.2, 0.5, y=-0.1, z=0.75, m=armor, bev=0.03)
    e = E(r, 0, 0.0, 1.15, rx=12)
    cx(e, 0.2, 2.0, y=-0.4, m=armor, axis='Y', seg=14)
    cx(e, 0.1, 3.2, y=-2.8, m=armor, axis='Y', seg=12)
    cx(e, 0.16, 0.45, y=-4.4, m=dark, axis='Y', seg=12)
    for sx in (-1, 1):
        rd(r, (sx * 0.3, 0.3, 0.6), (sx * 1.3, 3.6, 0.1), 0.09, armor)
        bx(r, 0.5, 0.3, 0.12, x=sx * 1.3, y=3.65, z=0.0, m=dark, bev=0.01)
    for k in range(4):
        bc(r, 0.35, 0.5, 0.25, x=-0.6 + k * 0.4, y=1.3, z=0.12, m=pm((0.2, 0.22, 0.12), 0.2, 0.6), bev=0.02) if k % 2 == 0 else None


@VEH('radar_truck', 'Radar installation', 'radar installation trailer dish rotating antenna military air defence', 'military scifi survival', 'veh:Radar installation', size=3.5)
def b_radar_truck(r):
    armor = OLIVE()
    bx(r, 2.3, 5.0, 0.3, z=0.75, m=STEEL_D(), bev=0.02)
    bx(r, 2.3, 3.0, 1.9, y=0.8, z=1.05, m=armor, bev=0.03)
    for k in range(4):
        bc(r, 0.02, 0.4, 0.2, x=1.16, y=-0.2 + k * 0.6, z=2.5, m=pm((0.05, 0.06, 0.04), 0.2, 0.6), bev=0)
    rd(r, (0, -1.5, 0.9), (0, -2.8, 0.55), 0.06, STEEL_D())
    tor(r, 0.12, 0.03, 0, -2.85, 0.55, m=STEEL_D(), seg=12)
    for sy in (-1.6, 1.8):
        for sx in (-1, 1):
            rd(r, (sx * 1.1, sy, 0.8), (sx * 1.6, sy * 1.05, 0.05), 0.05, STEEL_D())
            bx(r, 0.3, 0.3, 0.05, x=sx * 1.6, y=sy * 1.05, m=STEEL_D(), bev=0)
    for y in (-0.4, 1.8):
        axle_pair(r, y, 0.5, 1.0, 0.32)
    cy(r, 0.3, 0.6, y=0.8, z=2.95, m=armor, seg=12)
    e = E(r, 0, 0.8, 3.7, rz=25)
    rd(e, (0, 0, -0.2), (0, 0, 0.6), 0.08, STEEL_D())
    for k in range(9):
        z = -0.6 + k * 0.17
        w = 3.4 * math.sqrt(max(0.05, 1 - ((z - 0.08) / 0.75) ** 2))
        bc(e, w, 0.06, 0.15, y=-0.25 - 0.15 * (1 - w / 3.4), z=z + 0.8, m=pm((0.35, 0.38, 0.32), 0.5, 0.5), rot=(-8, 0, 0), bev=0)
    bc(e, 0.12, 1.0, 0.12, y=-0.7, z=0.85, m=STEEL_D(), bev=0)


@VEH('generator_trailer', 'Generator trailer', 'generator trailer industrial power diesel genset mobile big', 'urban military survival', 'veh:Industrial generator', size=3.0)
def b_generator_trailer(r):
    paint = PAINT((0.55, 0.45, 0.05))
    bx(r, 2.1, 4.4, 0.25, z=0.6, m=STEEL_D(), bev=0.02)
    bx(r, 2.0, 4.0, 1.9, z=0.85, m=paint, bev=0.04)
    for sx in (-1, 1):
        for k in range(4):
            bc(r, 0.02, 0.8, 1.5, x=sx * 1.01, y=-1.4 + k * 0.95, z=1.75, m=pm((0.45, 0.37, 0.04), 0.3, 0.5), bev=0)
        for k in range(8):
            bc(r, 0.025, 0.6, 0.03, x=sx * 1.012, y=1.4, z=1.2 + k * 0.12, m=STEEL_D(), bev=0)
    cy(r, 0.1, 0.6, x=0.6, y=1.4, z=2.75, m=STEEL_D(), seg=12)
    cy(r, 0.12, 0.04, x=0.6, y=1.4, z=3.35, m=STEEL_D(), seg=12)
    bx(r, 0.6, 0.05, 0.5, x=-0.4, y=-2.03, z=1.6, m=pm((0.2, 0.2, 0.22), 0.5, 0.5), bev=0.01)
    for k in range(3):
        bc(r, 0.08, 0.02, 0.08, x=-0.55 + k * 0.15, y=-2.06, z=1.95, m=gm(((0.2, 1.0, 0.3), (1.0, 0.6, 0.1), (1.0, 0.1, 0.1))[k], 2), bev=0)
    gauge(r, -0.25, -2.06, 1.75, 0.06)
    rd(r, (0, -2.2, 0.7), (0, -3.2, 0.5), 0.06, STEEL_D())
    tor(r, 0.12, 0.03, 0, -3.25, 0.5, m=STEEL_D(), seg=12)
    rd(r, (0, -2.9, 0.5), (0, -2.9, 0.0), 0.04, STEEL_D())
    axle_pair(r, 0.6, 0.45, 1.05, 0.3)
    axle_pair(r, 1.6, 0.45, 1.05, 0.3)


@VEH('mobile_crane', 'Mobile crane', 'crane mobile truck crane boom lifting construction industrial', 'urban survival military', 'veh:Industrial crane', size=4.0,
     notes='Shown with its boom lowered.')
def b_mobile_crane(r):
    yel, red = YELLOW_P(), PAINT((0.6, 0.08, 0.05))
    bx(r, 2.5, 9.0, 1.0, z=0.7, m=red, bev=0.04)
    side(r, [(-4.6, 1.7), (-4.6, 2.9), (-3.4, 2.9), (-3.4, 1.7)], 1.1, red, x=-0.65)
    glass_cab(r, [(-4.55, 2.0), (-4.55, 2.8), (-3.8, 2.8), (-3.8, 2.0)], 1.14, x=-0.65)
    e = E(r, 0, 1.2, 1.7)
    cy(e, 1.0, 0.25, m=STEEL_D(), seg=20)
    bx(e, 2.2, 2.6, 1.3, y=0.6, z=0.25, m=yel, bev=0.04)
    bx(e, 0.9, 1.0, 1.3, x=0.6, y=-0.9, z=0.25, m=yel, bev=0.03)
    glass_cab(e, [(-1.38, 0.6), (-1.38, 1.4), (-0.42, 1.4), (-0.42, 0.6)], 0.94, x=0.6)
    bx(e, 2.0, 0.8, 1.0, y=2.2, z=0.3, m=pm((0.25, 0.25, 0.27), 0.6, 0.5), bev=0.03)
    b = E(e, -0.3, -0.2, 1.2, rx=10)
    bx(b, 0.8, 7.8, 0.75, y=-3.9, m=yel, bev=0.04)
    bx(b, 0.65, 2.0, 0.6, y=-8.6, z=0.07, m=yel, bev=0.03)
    cx(b, 0.2, 0.7, y=-9.5, z=0.4, m=STEEL_D(), seg=12)
    rd(e, (-0.3, -0.2, 1.3), (-0.3, -2.6, 1.65), 0.12, CHROME())
    for sx in (-1, 1):
        for sy in (-1, 1):
            rd(r, (sx * 1.2, sy * 3.6, 0.9), (sx * 2.0, sy * 3.6, 0.9), 0.08, STEEL_D())
            cy(r, 0.05, 0.85, x=sx * 2.0, y=sy * 3.6, z=0.05, m=STEEL_D())
            cy(r, 0.25, 0.06, x=sx * 2.0, y=sy * 3.6, m=STEEL_D(), seg=12)
    for y in (-3.3, -1.9, 2.0, 3.4):
        axle_pair(r, y, 0.55, 1.05, 0.36)


@VEH('scissor_lift', 'Scissor lift', 'scissor lift cargo lift platform aerial work platform warehouse raised', 'urban survival scifi', 'veh:Cargo lift', size=2.5)
def b_scissor_lift(r):
    yel, steel = YELLOW_P(), STEEL_D()
    bx(r, 1.15, 2.4, 0.5, z=0.12, m=yel, bev=0.03)
    for sy in (-1, 1):
        for sx in (-1, 1):
            tyre(r, sx * 0.52, sy * 0.85, 0.15, 0.15, 0.14)
    for k in range(4):
        z0 = 0.62 + k * 0.45
        for sx in (-1, 1):
            rd(r, (sx * 0.5, -1.0, z0), (sx * 0.5, 1.0, z0 + 0.45), 0.04, steel)
            rd(r, (sx * 0.5, 1.0, z0), (sx * 0.5, -1.0, z0 + 0.45), 0.04, steel)
        cx(r, 0.03, 1.1, y=0, z=z0 + 0.225, m=steel)
    bx(r, 1.2, 2.5, 0.12, z=2.42, m=yel, bev=0.02)
    for sx in (-1, 1):
        rd(r, (sx * 0.58, -1.2, 2.54), (sx * 0.58, -1.2, 3.5), 0.025, yel)
        rd(r, (sx * 0.58, 1.2, 2.54), (sx * 0.58, 1.2, 3.5), 0.025, yel)
        rd(r, (sx * 0.58, -1.2, 3.5), (sx * 0.58, 1.2, 3.5), 0.025, yel)
        rd(r, (sx * 0.58, -1.2, 3.0), (sx * 0.58, 1.2, 3.0), 0.02, yel)
    for sy in (-1, 1):
        rd(r, (-0.58, sy * 1.2, 3.5), (0.58, sy * 1.2, 3.5), 0.025, yel)
    bx(r, 0.35, 0.2, 0.3, x=0.3, y=-1.0, z=3.1, m=pm((0.15, 0.15, 0.17), 0.4, 0.5), bev=0.02)
    for k in range(3):
        bx(r, 0.4, 0.4, 0.35, x=-0.2, y=0.2 + k * 0.45, z=2.54, m=pm((0.45, 0.32, 0.16), 0, 0.8), bev=0.01) if k < 2 else None


# --------------------------------------------------------------- boats and ships

def hull(p, L_, W, H, m, deck=None, bow=0.35, hollow=None):
    """A boat hull along Y (bow at -Y): plan outline lofted in a few slices."""
    rows = []
    n = 10
    for i in range(n + 1):
        t = i / n
        y = -L_ / 2 + t * L_
        w = W / 2 * (math.sin(min(1.0, t / bow) * math.pi / 2) if t < bow else (1.0 if t < 0.85 else 1 - (t - 0.85) * 1.2))
        rows.append((y, max(0.02, w)))
    pts_top = [(w, y) for y, w in rows] + [(-w, y) for y, w in reversed(rows)]
    slab(p, [(x * 0.55, y * 0.96) for x, y in pts_top], H * 0.4, m=m)
    slab(p, [(x * 0.85, y * 0.99) for x, y in pts_top], H * 0.35, z=H * 0.35, m=m)
    slab(p, pts_top, H * 0.32, z=H * 0.68, m=m)
    if deck:
        slab(p, [(x * 0.93, y * 0.97) for x, y in pts_top], 0.03, z=H * 0.97, m=deck)
    if hollow:
        slab(p, [(x * 0.86, y * 0.93) for x, y in pts_top], 0.01, z=H, m=hollow)


@VEH('river_boat', 'Rowing boat', 'boat rowing river small wooden oars dinghy fishing', 'survival urban fantasy horror ancient', 'veh:River boat', size=3.0)
def b_river_boat(r):
    wood = pm((0.38, 0.24, 0.12), 0, 0.65)
    hull(r, 4.2, 1.5, 0.65, wood, deck=None, hollow=pm((0.14, 0.08, 0.04), 0, 0.8))
    for y in (-0.8, 0.2, 1.2):
        bx(r, 1.2, 0.25, 0.04, y=y, z=0.64, m=WOOD_L(), bev=0.006)
    for sx in (-1, 1):
        e = E(r, sx * 0.7, 0.2, 0.62, rz=sx * 10, ry=sx * 15)
        cx(e, 0.025, 2.4, m=WOOD_L(), axis='Y') if False else rd(e, (0, -1.0, 0), (sx * 0.8, 1.3, -0.25), 0.025, WOOD_L())
        bc(e, 0.03, 0.5, 0.14, x=sx * 0.75, y=1.15, z=-0.24, m=WOOD_L(), bev=0.006)
    for k in range(3):
        tor(r, 0.2 - k * 0.03, 0.02, 0.1, 1.55, 0.25 + k * 0.04, m=pm((0.5, 0.42, 0.28), 0, 0.9), seg=16)


@VEH('patrol_boat', 'Patrol boat', 'naval vessel patrol boat warship gunboat navy military ship', 'military survival urban', 'veh:Naval vessel', size=4.0)
def b_patrol_boat(r):
    grey, dark = PAINT((0.35, 0.38, 0.42), 0.5), STEEL_D()
    hull(r, 14.0, 3.6, 1.8, grey, deck=pm((0.25, 0.27, 0.28), 0.2, 0.7))
    bx(r, 2.6, 4.0, 1.6, y=0.5, z=1.8, m=grey, bev=0.04)
    bx(r, 2.2, 2.0, 1.1, y=-0.3, z=3.4, m=grey, bev=0.04)
    bc(r, 2.0, 0.05, 0.4, y=-1.32, z=4.1, m=glass((0.15, 0.2, 0.25), 0.75), bev=0)
    cy(r, 0.08, 3.0, y=0.2, z=4.5, m=dark)
    rd(r, (-0.8, 0.2, 6.6), (0.8, 0.2, 6.6), 0.05, dark)
    bx(r, 0.5, 0.5, 0.3, y=0.2, z=6.7, m=dark, bev=0.02)
    e = E(r, 0, -4.2, 1.8)
    cy(e, 0.6, 0.5, m=grey, seg=12)
    bx(e, 0.8, 0.9, 0.5, z=0.5, m=grey, bev=0.05)
    cx(e, 0.08, 2.2, y=-1.3, z=0.75, m=dark, axis='Y', seg=10)
    for k in range(13):
        cy(r, 0.02, 0.6, x=-1.6, y=-5.5 + k * 1.0, z=1.75, m=dark, seg=5)
        cy(r, 0.02, 0.6, x=1.6, y=-5.5 + k * 1.0, z=1.75, m=dark, seg=5)
    side(r, [(-6.5, 1.0), (6.9, 1.0), (6.9, 1.15), (-6.5, 1.15)], 3.62, pm((0.08, 0.08, 0.1), 0, 0.6))
    for sx in (-1, 1):
        bc(r, 0.1, 0.2, 0.15, x=sx * 1.4, y=5.0, z=2.2, m=dark, bev=0)


@VEH('submarine', 'Small submarine', 'submarine sub underwater naval research midget conning tower', 'military scifi survival', 'veh:Submarine', size=4.0,
     notes='A small submarine.')
def b_submarine(r):
    hullm = pm((0.08, 0.09, 0.1), 0.4, 0.5)
    cx(r, 1.25, 8.0, z=1.3, m=hullm, axis='Y', seg=20)
    bl(r, 1.25, 0, -4.0, 1.3, m=hullm, s=(1, 1.6, 1))
    cy(E(r, 0, 4.0, 1.3, rx=-90), 1.25, 2.6, m=hullm, r2=0.15, seg=20)
    side(r, [(-1.6, 2.3), (-1.4, 3.6), (0.6, 3.6), (1.0, 2.3)], 0.9, hullm)
    cy(r, 0.06, 0.9, y=-0.6, z=3.6, m=STEEL())
    cy(r, 0.04, 0.6, y=-0.2, z=3.6, m=STEEL())
    for sx in (-1, 1):
        bc(r, 1.2, 0.5, 0.06, x=sx * 0.9, y=-0.6, z=3.0, m=hullm, bev=0.01)
        bc(r, 1.6, 0.8, 0.08, x=sx * 1.4, y=5.8, z=1.3, m=hullm, bev=0.01)
    side(r, [(5.4, 0.2), (6.4, 0.2), (6.6, 2.4), (5.8, 2.4)], 0.08, hullm)
    cx(r, 0.45, 0.15, y=6.7, z=1.3, m=BRASS(), axis='Y', seg=16)
    for k in range(4):
        bc(E(r, 0, 6.8, 1.3, ry=k * 45), 0.15, 0.05, 1.1, m=BRASS(), bev=0)
    for k in range(3):
        cx(r, 0.18, 0.06, x=-1.24, y=-2.5 + k * 0.9, z=1.6, m=glass((0.5, 0.8, 0.7), 0.6, (0.4, 0.8, 0.6), 0.8), seg=14)
        cx(r, 0.18, 0.06, x=1.24, y=-2.5 + k * 0.9, z=1.6, m=glass((0.5, 0.8, 0.7), 0.6, (0.4, 0.8, 0.6), 0.8), seg=14)
    side(r, [(-5.2, 0.5), (5.0, 0.5), (5.0, 0.65), (-5.2, 0.65)], 2.52, pm((0.35, 0.08, 0.06), 0.3, 0.6))
    for sy in (-2.5, 2.0):
        bx(r, 0.4, 0.6, 0.15, y=sy, z=0.0, m=STEEL_D(), bev=0.01)


def ship(p, L_, W, mast_h, sail, wood, flag=None):
    hull(p, L_, W, 1.6, wood, deck=pm((0.45, 0.32, 0.18), 0, 0.75))
    side(p, [(-L_ / 2 * 0.95, 1.5), (-L_ / 2 * 1.08, 2.4), (-L_ / 2 * 0.85, 2.0)], 0.3, wood)
    rd(p, (0, -L_ / 2 * 0.95, 1.9), (0, -L_ / 2 * 1.25, 2.6), 0.06, wood)
    bx(p, W * 0.85, L_ * 0.22, 1.0, y=L_ * 0.36, z=1.55, m=wood, bev=0.02)
    for k in range(5):
        bc(p, 0.04, 0.3, 0.25, x=W * 0.43, y=L_ * 0.3 + k * 0.35 - 0.6, z=2.05, m=gm((1.0, 0.7, 0.3), 1.2), bev=0) if k % 2 == 0 else None
    for sx in (-1, 1):
        for k in range(5):
            bc(p, 0.06, 0.25, 0.2, x=sx * W * 0.47, y=-L_ * 0.25 + k * L_ * 0.11, z=1.2, m=pm((0.03, 0.03, 0.03), 0, 0.8), bev=0)
    masts = ((-L_ * 0.18, mast_h), (L_ * 0.12, mast_h * 0.85))
    for y, h in masts:
        cy(p, 0.1, h, y=y, z=1.5, m=wood, r2=0.06, seg=10)
        e = E(p, 0, y, 1.5, rz=34)
        for j, (z, w_) in enumerate(((h * 0.45, W * 1.4), (h * 0.8, W * 1.1))):
            rd(e, (-w_ / 2, 0, z), (w_ / 2, 0, z), 0.04, wood)
            zb = h * 0.12 if j == 0 else h * 0.5
            pts = [(-w_ / 2 * 0.95, z), (w_ / 2 * 0.95, z), (w_ / 2 * 0.8, zb + 0.2), (-w_ / 2 * 0.8, zb + 0.2)]
            plate(e, pts, 0.04, y=0.17, m=sail)
        rd(p, (0, y, 1.5 + h), (0, -L_ / 2 * 1.2, 2.6), 0.012, pm((0.3, 0.25, 0.18), 0, 0.9), seg=4)
    if flag:
        plate(p, [(0, 0), (0.9, 0), (0.9, 0.55), (0, 0.55)], 0.02, x=0.0, y=-L_ * 0.18, z=1.5 + mast_h - 0.6, m=flag)


@VEH('sailing_ship', 'Sailing ship', 'sailing ship galleon tall ship masts sails wooden navy merchant', 'fantasy survival ancient', 'veh:Sailing ship', size=4.0)
def b_sailing_ship(r):
    ship(r, 14.0, 4.2, 9.0, CLOTH((0.78, 0.74, 0.62)), pm((0.32, 0.18, 0.08), 0, 0.65))


@VEH('pirate_ship', 'Pirate ship', 'pirate ship black sails skull flag galleon cannons sea', 'fantasy survival horror', 'veh:Pirate ship', size=4.0,
     notes='The flag is a plain made-up skull mark.')
def b_pirate_ship(r):
    ship(r, 14.0, 4.2, 9.0, CLOTH((0.08, 0.07, 0.07)), pm((0.2, 0.11, 0.05), 0, 0.65), flag=pm((0.03, 0.03, 0.03), 0, 0.8))
    e = E(r, 0.45, -14.0 * 0.18 - 0.03, 1.5 + 9.0 - 0.6 + 0.27)
    bl(e, 0.12, 0, 0, 0.0, m=WHITE(), s=(1, 0.2, 0.95))
    for sx in (-1, 1):
        bl(e, 0.03, sx * 0.05, -0.02, 0.01, m=pm((0.02, 0.02, 0.02)), s=(1, 0.5, 1))
        rd(e, (-0.2, -0.01, -0.15 * sx - 0.02), (0.2, -0.01, 0.15 * sx - 0.02), 0.025, WHITE(), seg=5)


@VEH('longship', 'Longship', 'longship viking norse dragon prow shields oars square sail raid', 'fantasy ancient survival', 'veh:Longship', size=4.0)
def b_longship(r):
    wood = pm((0.35, 0.2, 0.08), 0, 0.65)
    hull(r, 13.0, 3.0, 1.1, wood, deck=pm((0.42, 0.28, 0.14), 0, 0.75), bow=0.25)
    for sy in (-1, 1):
        pts = [(sy * 6.3, 1.0), (sy * 6.9, 1.8), (sy * 7.0, 2.6), (sy * 6.7, 3.0)]
        limb(r, [(0, y, z) for y, z in pts], 0.14, 0.08, wood)
    bl(r, 0.2, 0, -6.6, 3.05, m=wood, s=(0.7, 1.4, 0.8))
    for sx in (-1, 1):
        for k in range(8):
            y = -4.2 + k * 1.15
            cx(r, 0.32, 0.05, x=sx * 1.42, y=y, z=1.0, m=PAINT(((0.6, 0.08, 0.05), (0.75, 0.65, 0.3), (0.12, 0.25, 0.45))[k % 3]), seg=14)
            cx(r, 0.07, 0.08, x=sx * 1.45, y=y, z=1.0, m=pm((0.3, 0.3, 0.3), 0.8, 0.4), seg=8)
            rd(r, (sx * 1.2, y + 0.5, 0.95), (sx * 3.2, y + 0.9, -0.2), 0.03, WOOD_L()) if k % 2 == 0 else None
    cy(r, 0.12, 6.5, y=-0.3, z=1.1, m=wood, r2=0.08, seg=10)
    e = E(r, 0, -0.3, 1.1, rz=30)
    rd(e, (-2.2, 0, 5.5), (2.2, 0, 5.5), 0.06, wood)
    plate(e, [(-2.1, 5.4), (2.1, 5.4), (2.2, 2.0), (-2.2, 2.0)], 0.04, y=0.15, m=CLOTH((0.75, 0.7, 0.6)))
    for k in range(4):
        plate(e, [(-2.1 + k * 1.1, 5.4), (-1.6 + k * 1.1, 5.4), (-1.6 + k * 1.1, 2.0), (-2.1 + k * 1.1, 2.0)], 0.045, y=0.152, m=CLOTH((0.6, 0.1, 0.07)))


# --------------------------------------------------------------- sci-fi and fantasy vehicles

@VEH('shuttle_craft', 'Shuttle craft', 'space shuttle craft spaceplane delta wing orbiter landing gear sci-fi', 'scifi', 'veh:Space shuttle', size=4.0)
def b_shuttle_craft(r):
    white, dark = SF_WHITE(), SF_DARK()
    cx(r, 1.1, 7.0, y=0.5, z=1.9, m=white, axis='Y', seg=16)
    bl(r, 1.1, 0, -3.0, 1.9, m=white, s=(1, 2.0, 0.95))
    bc(r, 1.4, 0.06, 0.4, y=-3.3, z=2.55, m=glass((0.15, 0.2, 0.25), 0.75), rot=(-35, 0, 0), bev=0)
    slab(r, [(0, -2.5), (4.0, 3.2), (4.0, 3.9), (-4.0, 3.9), (-4.0, 3.2)], 0.2, z=1.15, m=white)
    slab(r, [(0, -2.0), (3.6, 3.3), (3.6, 3.8), (-3.6, 3.8), (-3.6, 3.3)], 0.04, z=1.1, m=dark)
    side(r, [(2.2, 2.9), (3.6, 5.2), (4.3, 5.2), (4.2, 2.9)], 0.18, white)
    for sx in (-1, 0, 1):
        cx(r, 0.42 if sx == 0 else 0.32, 0.6, x=sx * 0.6, y=4.2, z=1.9 + (sx == 0) * 0.35, m=dark, axis='Y', seg=14)
        cx(r, 0.3 if sx == 0 else 0.22, 0.62, x=sx * 0.6, y=4.21, z=1.9 + (sx == 0) * 0.35, m=gm((0.45, 0.7, 1.0), 2.2), axis='Y', seg=14)
    side(r, [(-1.0, 2.75), (2.5, 2.75), (2.5, 2.95), (-1.0, 2.95)], 1.6, dark)
    for y, xs in ((-2.4, (0,)), (1.8, (-1.6, 1.6))):
        for x in xs:
            rd(r, (x, y, 0.3), (x, y, 1.2), 0.06, STEEL_D())
            cx(r, 0.25, 0.18, x=x, y=y, z=0.25, m=RUBBER(), seg=14)


@VEH('spaceship', 'Starfighter', 'spaceship starfighter space fighter sci-fi ship wings engines cockpit', 'scifi', 'veh:Spaceship', size=4.0)
def b_spaceship(r):
    hullm, dark = pm((0.45, 0.47, 0.5), 0.7, 0.35), SF_DARK()
    cy(E(r, 0, -1.8, 1.5, rx=90), 0.7, 3.4, m=hullm, r2=0.12, seg=8)
    bx(r, 1.6, 3.6, 1.0, y=1.0, z=1.0, m=hullm, bev=0.1)
    bl(r, 0.5, 0, -1.4, 2.0, m=glass((0.2, 0.6, 0.9), 0.7, (0.1, 0.4, 0.7), 0.6), s=(0.9, 2.0, 0.7))
    for sx in (-1, 1):
        slab(r, [(sx * 0.7, -0.6), (sx * 4.2, 1.6), (sx * 4.2, 2.6), (sx * 0.7, 2.6)][::sx], 0.12, z=1.4, m=hullm)
        slab(r, [(sx * 0.7, -0.4), (sx * 3.4, 1.4), (sx * 3.4, 1.8), (sx * 0.7, 1.3)][::sx], 0.02, z=1.53, m=pm((0.6, 0.12, 0.08), 0.3, 0.5))
        cx(r, 0.4, 2.6, x=sx * 1.1, y=1.6, z=1.2, m=dark, axis='Y', seg=12)
        cx(r, 0.3, 0.1, x=sx * 1.1, y=2.95, z=1.2, m=gm((0.4, 0.7, 1.0), 2.6), axis='Y', seg=12)
        cx(r, 0.05, 2.0, x=sx * 4.2, y=0.8, z=1.48, m=dark, axis='Y', seg=8)
    side(r, [(0.8, 2.0), (2.4, 3.6), (2.9, 3.6), (2.6, 2.0)], 0.12, hullm)
    for y, xs in ((-2.5, (0,)), (1.5, (-1.1, 1.1))):
        for x in xs:
            rd(r, (x, y, 0.2), (x, y, 0.9), 0.05, STEEL_D())
            bx(r, 0.4, 0.5, 0.1, x=x, y=y, z=0.1, m=STEEL_D(), bev=0.02)


@VEH('escape_pod', 'Escape pod', 'escape pod capsule lifeboat space emergency hatch sci-fi landed', 'scifi survival', 'veh:Escape pod', size=2.5)
def b_escape_pod(r):
    white, dark = SF_WHITE(), SF_DARK()
    e = E(r, 0, 0, 0.0, rx=0)
    cy(e, 1.0, 1.0, z=0.3, m=white, r2=0.95, seg=16)
    M.dome(e, 0.95, (0, 0, 1.3), (1, 1, 0.75), white, 'dome')
    cy(e, 1.02, 0.3, m=pm((0.15, 0.1, 0.08), 0.4, 0.8), r2=1.0, seg=16)
    bc(e, 0.8, 0.08, 1.0, y=-0.98, z=0.95, m=dark, bev=0.04)
    bc(e, 0.5, 0.06, 0.35, y=-1.02, z=1.2, m=glass((0.2, 0.5, 0.7), 0.7, (0.2, 0.5, 0.7), 0.5), bev=0.03)
    for k in range(3):
        bc(e, 0.08, 0.06, 0.08, x=-0.25 + k * 0.25, y=-1.02, z=0.75, m=gm(((1.0, 0.3, 0.1), (1.0, 0.8, 0.1), (0.2, 1.0, 0.3))[k], 2), bev=0)
    for k in range(4):
        a = R(k * 90 + 45)
        rd(e, (math.cos(a) * 0.9, math.sin(a) * 0.9, 0.5), (math.cos(a) * 1.25, math.sin(a) * 1.25, 0.0), 0.06, STEEL_D())
        cy(e, 0.18, 0.05, x=math.cos(a) * 1.25, y=math.sin(a) * 1.25, m=STEEL_D(), seg=10)
    tor(e, 0.97, 0.05, 0, 0, 1.3, m=pm((0.6, 0.12, 0.08), 0.3, 0.5), seg=24)
    bl(e, 0.12, 0, 0, 2.0, m=gm((1.0, 0.3, 0.1), 2.4))
    for k in range(6):
        bl(r, 0.2, math.cos(k) * 1.3, math.sin(k) * 1.1, 0.0, m=pm((0.15, 0.12, 0.1), 0, 0.9), s=(1.5, 1, 0.3))


@VEH('hover_car', 'Hover car', 'hover car vehicle futuristic transport floating sci-fi speeder', 'scifi urban', 'veh:Hover vehicle;veh:Futuristic transport', size=3.0,
     light=L('#40d0ff', 2))
def b_hover_car(r):
    body, dark = pm((0.55, 0.57, 0.6), 0.8, 0.3), SF_DARK()
    e = E(r, 0, 0, 0.5)
    side(e, [(-2.4, 0.3), (-2.4, 0.55), (-1.2, 0.8), (1.6, 0.85), (2.4, 0.7), (2.4, 0.2), (1.8, 0.0), (-1.8, 0.0)], 1.9, body)
    side(e, [(-1.1, 0.8), (-0.4, 1.35), (1.0, 1.35), (1.6, 0.85)], 1.6, glass((0.2, 0.5, 0.7), 0.75, (0.1, 0.3, 0.5), 0.4))
    for sx in (-1, 1):
        for y in (-1.5, 1.5):
            cy(e, 0.4, 0.25, x=sx * 1.0, y=y, z=-0.1, m=dark, seg=16)
            cy(e, 0.3, 0.02, x=sx * 1.0, y=y, z=-0.12, m=gm((0.3, 0.8, 1.0), 2.6), seg=16)
    side(e, [(-2.4, 0.3), (2.4, 0.3), (2.4, 0.36), (-2.4, 0.36)], 1.94, gm((0.3, 0.8, 1.0), 2.2))
    head_lamps(e, -2.42, 0.45, 0.65, rgb=(0.85, 0.95, 1.0), r=0.08)
    tail_lamps(e, 2.42, 0.5, 0.7, 0.3, 0.06)


@VEH('hover_tank', 'Hover tank', 'futuristic tank hover tank sci-fi armour cannon floating', 'scifi military', 'veh:Futuristic tank', size=4.0)
def b_hover_tank(r):
    armor, dark = pm((0.25, 0.28, 0.3), 0.6, 0.45), SF_DARK()
    e = E(r, 0, 0, 0.7)
    slab(e, [(-1.4, -3.3), (1.4, -3.3), (1.8, -2.4), (1.8, 2.8), (1.4, 3.3), (-1.4, 3.3), (-1.8, 2.8), (-1.8, -2.4)], 0.9, m=armor, bev=0.06)
    slab(e, [(-1.1, -2.8), (1.1, -2.8), (1.5, -2.0), (1.5, 2.6), (-1.5, 2.6), (-1.5, -2.0)], 0.3, z=0.9, m=armor, bev=0.04)
    for sx in (-1, 1):
        for y in (-2.2, 0.0, 2.2):
            cy(e, 0.55, 0.2, x=sx * 1.2, y=y, z=-0.2, m=dark, seg=16)
            cy(e, 0.42, 0.02, x=sx * 1.2, y=y, z=-0.22, m=gm((0.5, 0.75, 1.0), 2.6), seg=16)
    t = E(e, 0, 0.4, 1.2)
    slab(t, [(-0.9, -1.2), (0.9, -1.2), (1.2, 0.0), (1.0, 1.4), (-1.0, 1.4), (-1.2, 0.0)], 0.7, m=armor, bev=0.05)
    for sx in (-1, 1):
        cx(t, 0.12, 3.0, x=sx * 0.25, y=-2.6, z=0.35, m=dark, axis='Y', seg=10)
        cx(t, 0.08, 0.1, x=sx * 0.25, y=-4.12, z=0.35, m=gm((0.5, 0.75, 1.0), 2.6), axis='Y', seg=10)
    bc(t, 1.0, 0.05, 0.15, y=-1.2, z=0.5, m=gm((1.0, 0.3, 0.1), 2.2), bev=0)
    side(e, [(-3.2, 0.5), (3.2, 0.5), (3.2, 0.58), (-3.2, 0.58)], 3.62, gm((0.5, 0.75, 1.0), 2))


@VEH('mech', 'Mech walker', 'mech robot walker bipedal combat machine armoured legs cannons sci-fi', 'scifi military', 'veh:Mech', size=3.0)
def b_mech(r):
    armor, dark = pm((0.32, 0.34, 0.3), 0.6, 0.45), SF_DARK()
    for sx in (-1, 1):
        e = E(r, sx * 0.75, 0, 0)
        bx(e, 0.6, 1.0, 0.25, y=-0.1, m=dark, bev=0.04)
        rd(e, (0, 0, 0.25), (0, 0.4, 1.2), 0.18, armor)
        bl(e, 0.22, 0, 0.4, 1.2, m=dark)
        rd(e, (0, 0.4, 1.2), (0, -0.2, 2.2), 0.2, armor)
        bx(e, 0.4, 0.5, 0.7, y=-0.1, z=1.4, m=armor, rot=(25, 0, 0), bev=0.04)
        bl(e, 0.25, 0, -0.2, 2.25, m=dark)
    bx(r, 1.4, 1.0, 0.5, z=2.2, m=dark, bev=0.05)
    slab(r, [(-1.0, -0.9), (1.0, -0.9), (1.2, 0.2), (1.0, 0.8), (-1.0, 0.8), (-1.2, 0.2)], 1.1, z=2.6, m=armor, bev=0.06)
    bc(r, 1.0, 0.06, 0.25, y=-0.92, z=3.3, m=gm((1.0, 0.4, 0.1), 2.4), rot=(-15, 0, 0), bev=0)
    for sx in (-1, 1):
        e = E(r, sx * 1.4, -0.1, 3.2)
        bx(e, 0.5, 0.8, 0.6, z=-0.3, m=armor, bev=0.04)
        cx(e, 0.12, 1.5, y=-0.9, z=-0.1, m=dark, axis='Y', seg=10)
        cx(e, 0.18, 0.4, y=-0.3, z=-0.1, m=armor, axis='Y', seg=10)
    bx(r, 1.0, 0.6, 0.6, y=0.6, z=3.5, m=armor, bev=0.04)
    for k in range(3):
        cy(r, 0.04, 0.4 + k * 0.15, x=-0.3 + k * 0.3, y=0.7, z=4.1, m=dark)


@VEH('walker_quad', 'Four-legged walker', 'walking machine walker quadruped legs sci-fi cargo mech spider', 'scifi military', 'veh:Walking machine', size=4.0)
def b_walker_quad(r):
    armor, dark = pm((0.4, 0.38, 0.32), 0.5, 0.5), SF_DARK()
    bl(r, 1.6, 0, 0, 3.2, m=armor, s=(1, 1.5, 0.6))
    bx(r, 1.4, 0.8, 0.6, y=-2.5, z=3.0, m=armor, bev=0.06)
    bc(r, 1.1, 0.05, 0.2, y=-2.92, z=3.2, m=gm((1.0, 0.7, 0.2), 2.2), bev=0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            hip = (sx * 1.0, sy * 1.5, 3.0)
            knee = (sx * 2.2, sy * 2.2, 3.4)
            foot = (sx * 2.5, sy * 2.6, 0.2)
            bl(r, 0.3, *hip, m=dark)
            rd(r, hip, knee, 0.2, armor)
            bl(r, 0.28, *knee, m=dark)
            rd(r, knee, foot, 0.17, armor, r2=0.12)
            cy(r, 0.4, 0.2, x=foot[0], y=foot[1], m=dark, r2=0.3, seg=12)
    cx(r, 0.1, 2.0, x=0.0, y=-3.6, z=2.8, m=dark, axis='Y', seg=10)


@VEH('alien_craft', 'Alien craft', 'alien vehicle saucer craft ufo hovering otherworldly ship organic', 'scifi horror', 'veh:Alien vehicle', size=3.5,
     light=L('#80ff60', 3))
def b_alien_craft(r):
    hullm = pm((0.3, 0.35, 0.28), 0.8, 0.3)
    e = E(r, 0, 0, 1.0)
    bl(e, 2.8, 0, 0, 0.3, m=hullm, s=(1, 1, 0.18))
    M.dome(e, 1.1, (0, 0, 0.6), (1, 1, 0.7), glass((0.5, 1.0, 0.4), 0.6, (0.4, 1.0, 0.3), 1.2), 'dome')
    tor(e, 2.7, 0.08, 0, 0, 0.3, m=pm((0.15, 0.18, 0.13), 0.8, 0.35), seg=40)
    for k in range(12):
        a = R(k * 30)
        bl(e, 0.12, math.cos(a) * 2.2, math.sin(a) * 2.2, 0.15, m=gm((0.5, 1.0, 0.35), 2.6))
    cy(e, 0.8, 0.3, z=-0.25, m=hullm, r2=1.2, seg=20)
    cy(e, 0.6, 0.02, z=-0.27, m=gm((0.5, 1.0, 0.35), 2.4), seg=20)
    for k in range(3):
        a = R(k * 120 + 90)
        rd(r, (math.cos(a) * 1.2, math.sin(a) * 1.2, 0.9), (math.cos(a) * 1.8, math.sin(a) * 1.8, 0.0), 0.07, hullm)
        bl(r, 0.18, math.cos(a) * 1.8, math.sin(a) * 1.8, 0.05, m=hullm, s=(1, 1, 0.4))


@VEH('catapult', 'Siege catapult', 'catapult siege engine mangonel medieval war machine fantasy throwing arm', 'fantasy ancient', 'veh:Fantasy siege machine', size=3.5)
def b_catapult(r):
    wood, iron = pm((0.35, 0.2, 0.08), 0, 0.65), IRON()
    for sx in (-1, 1):
        bx(r, 0.18, 4.0, 0.2, x=sx * 0.9, z=0.45, m=wood, bev=0.01)
        for y in (-1.4, 1.4):
            cx(r, 0.45, 0.14, x=sx * 1.1, y=y, z=0.45, m=wood, seg=16)
            cx(r, 0.12, 0.18, x=sx * 1.1, y=y, z=0.45, m=iron, seg=10)
        rd(r, (sx * 0.9, -0.8, 0.6), (sx * 0.9, 0.0, 2.0), 0.08, wood)
        rd(r, (sx * 0.9, 0.8, 0.6), (sx * 0.9, 0.0, 2.0), 0.08, wood)
    for y in (-1.8, -0.6, 0.6, 1.8):
        bx(r, 1.9, 0.18, 0.15, y=y, z=0.5, m=wood, bev=0.01)
    rd(r, (-1.0, 0.0, 2.0), (1.0, 0.0, 2.0), 0.1, wood)
    cx(r, 0.25, 1.4, y=0.9, z=0.9, m=pm((0.5, 0.42, 0.28), 0, 0.9), seg=16)
    e = E(r, 0, 0.9, 0.9, rx=-55)
    bx(e, 0.18, 0.18, 2.8, m=wood, bev=0.01)
    tb(e, 0.25, 0.32, 0.04, 0.2, z=2.75, m=wood, seg=12)
    M.rock(e, (0.25, 0.25, 0.22), (0, 0, 2.85), (0, 0, 0), ROCKM(), seed=995)
    for k in range(3):
        M.rock(r, (0.22, 0.22, 0.2), (-0.4 + k * 0.4, 2.3, 0), (0, 0, k * 40), ROCKM(), seed=996 + k)


def horse(p, coat, mane):
    """A blocky horse standing along Y, head toward -Y, hooves on z=0."""
    bl(p, 0.42, 0, 0, 1.3, m=coat, s=(0.8, 1.8, 0.85))
    for sx in (-1, 1):
        for sy in (-1, 1):
            y = sy * 0.55
            rd(p, (sx * 0.2, y, 1.15), (sx * 0.2, y + 0.03, 0.55), 0.09, coat, r2=0.06)
            rd(p, (sx * 0.2, y + 0.03, 0.55), (sx * 0.2, y, 0.08), 0.05, coat)
            cy(p, 0.065, 0.08, x=sx * 0.2, y=y, m=pm((0.08, 0.06, 0.05), 0, 0.6), seg=10)
    rd(p, (0, -0.6, 1.45), (0, -0.85, 1.95), 0.17, coat, r2=0.13)
    e = E(p, 0, -0.95, 1.95, rx=-60)
    bl(e, 0.13, 0, 0, 0.0, m=coat, s=(0.85, 1, 1.1))
    rd(e, (0, 0, 0), (0, 0.0, -0.45), 0.11, coat, r2=0.08)
    for sx in (-1, 1):
        M.flat(cy(e, 0.035, 0.12, x=sx * 0.07, y=0.08, z=0.1, m=coat, r2=0.0, seg=4))
        bl(e, 0.02, sx * 0.1, -0.05, -0.08, m=pm((0.02, 0.02, 0.02), 0, 0.4))
    for k in range(6):
        bc(p, 0.04, 0.12, 0.16, y=-0.6 - k * 0.06, z=1.55 + k * 0.08, m=mane, rot=(-30, 0, 0), bev=0)
    rd(p, (0, 0.75, 1.4), (0, 0.95, 0.8), 0.07, mane, r2=0.04)


@VEH('horse_cart', 'Horse-drawn cart', 'horse cart wagon drawn wooden farm medieval hay carriage', 'fantasy ancient survival horror', 'veh:Horse-drawn cart', size=3.5)
def b_horse_cart(r):
    wood = pm((0.35, 0.2, 0.08), 0, 0.65)
    e = E(r, 0, -1.6, 0)
    horse(e, pm((0.3, 0.17, 0.08), 0, 0.7), pm((0.08, 0.05, 0.03), 0, 0.8))
    c = E(r, 0, 1.2, 0)
    bx(c, 1.5, 2.2, 0.08, z=0.7, m=wood, bev=0.01)
    for sx in (-1, 1):
        bx(c, 0.06, 2.2, 0.45, x=sx * 0.75, z=0.78, m=wood, bev=0.006)
    for sy in (-1, 1):
        bx(c, 1.5, 0.06, 0.45, y=sy * 1.1, z=0.78, m=wood, bev=0.006)
    for sx in (-1, 1):
        cx(c, 0.55, 0.08, x=sx * 0.88, y=0.2, z=0.55, m=wood, seg=20)
        tor(c, 0.55, 0.03, sx * 0.88, 0.2, 0.55, m=IRON(), rot=(0, 90, 0), seg=24)
        for k in range(6):
            a = R(k * 60)
            rd(c, (sx * 0.88, 0.2, 0.55), (sx * 0.88, 0.2 + math.cos(a) * 0.5, 0.55 + math.sin(a) * 0.5), 0.025, wood)
        rd(c, (sx * 0.5, -1.1, 0.75), (sx * 0.35, -3.6, 1.15), 0.04, wood)
    cx(c, 0.04, 1.9, y=0.2, z=0.55, m=wood)
    bx(c, 1.2, 1.6, 0.5, y=0.3, z=0.8, m=pm((0.75, 0.62, 0.3), 0, 0.95), bev=0.08)
    for k in range(3):
        bl(c, 0.22, -0.3 + k * 0.3, -0.6, 1.0, m=CLOTH((0.5, 0.42, 0.28)), s=(1, 0.9, 1.1))


@prop('cargo_container', 'Shipping container', 'industrial', 'shipping container cargo intermodal corrugated steel box docks port yard', 'urban military survival horror', size=3.5, views=5, tiles=2, elev=14, fit=True,
      cat='ind:Cargo containers', notes='5 views. A 128-pixel picture covering 3.5 map units (37 pixels per unit), so a full 6 m container fits.')
def b_cargo_container(r):
    paint, dark = PAINT((0.12, 0.28, 0.42), 0.6), pm((0.08, 0.17, 0.26), 0.4, 0.6)
    W, L_, H = 2.44, 6.06, 2.59
    bx(r, W, L_, H, m=paint, bev=0.03)
    for k in range(34):
        y = -L_ / 2 + 0.2 + k * (L_ - 0.4) / 33
        for sx in (-1, 1):
            bc(r, 0.05, 0.08, H - 0.3, x=sx * W / 2, y=y, z=H / 2, m=dark, bev=0)
    for k in range(10):
        bc(r, 0.08, 0.05, H - 0.3, x=-W / 2 + 0.2 + k * (W - 0.4) / 9, y=-L_ / 2, z=H / 2, m=dark, bev=0)
    bc(r, 0.02, 0.04, H - 0.2, x=0, y=L_ / 2 + 0.01, z=H / 2, m=pm((0.03, 0.03, 0.03), 0, 0.8), bev=0)
    for sx in (-1, 1):
        for k in range(2):
            x = sx * (0.35 + k * 0.5)
            rd(r, (x, L_ / 2 + 0.05, 0.1), (x, L_ / 2 + 0.05, H - 0.1), 0.025, STEEL_D())
            bc(r, 0.1, 0.06, 0.2, x=x + sx * 0.06, y=L_ / 2 + 0.06, z=1.1, m=STEEL_D(), bev=0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for z in (0.08, H - 0.08):
                bx(r, 0.18, 0.18, 0.16, x=sx * (W / 2 - 0.09), y=sy * (L_ / 2 - 0.09), z=z - 0.08, m=dark, bev=0.01)
    bc(r, 0.9, 0.01, 0.35, x=-0.65, y=-L_ / 2 - 0.03, z=2.2, m=WHITE(), bev=0)
    for k in range(4):
        bc(r, 0.15, 0.012, 0.22, x=-0.98 + k * 0.22, y=-L_ / 2 - 0.035, z=2.2, m=paint, bev=0)


# --------------------------------------------------------------------- loot and water

def WATER():
    return glass((0.2, 0.38, 0.42), 0.55)


def NOTE():
    return nmat((0.16, 0.34, 0.16), (0.3, 0.48, 0.26), 30)


def note_stack(p, x, y, z, n=1, rz=0, band=None):
    e = E(p, x, y, z, rz=rz)
    bx(e, 0.16, 0.07, 0.012 * n, m=NOTE(), bev=0.002)
    bx(e, 0.035, 0.072, 0.012 * n + 0.002, m=band or pm((0.85, 0.8, 0.62), 0, 0.6), bev=0)
    return e


@prop('cash_bundles', 'Cash bundles', 'loot', 'cash money banknotes bundles stacks loot heist reward', 'urban horror military survival', size=0.5, turn=-15, elev=34, solid=False,
      cat='loot:Cash', notes='Made-up banknotes: plain green paper with a band, no real currency.')
def b_cash_bundles(r):
    band = pm((0.85, 0.68, 0.25), 0, 0.6)
    for k in range(3):
        for i in range(2):
            for j in range(2):
                note_stack(r, -0.085 + i * 0.17, -0.04 + j * 0.075, k * 0.026, 2, band=band)
    note_stack(r, 0.12, -0.14, 0.0, 2, rz=-25, band=band)
    note_stack(r, -0.16, -0.15, 0.0, 2, rz=15, band=band)
    for k in range(3):
        bc(r, 0.16, 0.07, 0.003, x=0.18 - k * 0.05, y=0.12 - k * 0.02, z=0.003 + k * 0.002, m=NOTE(), rot=(0, 0, 20 + k * 35), bev=0)


@prop('cash_briefcase', 'Briefcase of cash', 'loot', 'briefcase cash money case open bribe ransom loot', 'urban horror military', size=0.5, turn=-20, elev=24, solid=False,
      cat='loot:Cash')
def b_cash_briefcase(r):
    shell = pm((0.15, 0.15, 0.16), 0.75, 0.35)
    bx(r, 0.46, 0.32, 0.06, m=shell, bev=0.012)
    bx(r, 0.43, 0.29, 0.01, z=0.05, m=pm((0.08, 0.08, 0.1), 0, 0.9), bev=0)
    for row in range(3):
        for col in range(2):
            note_stack(r, -0.1 + col * 0.2, -0.09 + row * 0.09, 0.055, 2)
    e = E(r, 0, 0.16, 0.06, rx=-100)
    bx(e, 0.46, 0.32, 0.06, y=-0.16, z=-0.03, m=shell, bev=0.012) if False else bx(e, 0.46, 0.06, 0.32, y=0.0, z=0.0, m=shell, bev=0.012)
    for sx in (-1, 1):
        bc(r, 0.04, 0.02, 0.03, x=sx * 0.14, y=-0.165, z=0.04, m=CHROME(), bev=0)


@prop('gold_bars', 'Gold bars', 'loot', 'gold bars bullion ingots treasure vault heist reward', 'urban fantasy military survival boomer', size=0.5, turn=-20, elev=30, solid=False,
      cat='loot:Gold bars')
def b_gold_bars(r):
    gold = GOLD()

    def bar(x, y, z, rz=0):
        e = E(r, x, y, z, rz=rz)
        bx(e, 0.24, 0.085, 0.032, m=gold, bev=0.008)
        bx(e, 0.2, 0.062, 0.042, m=gold, bev=0.008)
        bc(e, 0.08, 0.03, 0.003, z=0.042, m=pm((0.6, 0.42, 0.08), 0.9, 0.35), bev=0)
        return e
    for j in range(3):
        bar(0.0, -0.095 + j * 0.095, 0.0)
    for i in range(2):
        bar(-0.055 + i * 0.11, 0.0, 0.042, rz=90)
    bar(0.0, 0.0, 0.084)
    bar(0.24, -0.12, 0.0, rz=35)


@prop('relic_chalice', 'Relic chalice', 'loot', 'relic chalice goblet holy cup golden jewelled artefact sacred', 'fantasy ancient horror', size=0.5, turn=0, elev=12, solid=False,
      cat='loot:Relics')
def b_relic_chalice(r):
    gold = GOLD()
    cy(r, 0.08, 0.02, m=gold, seg=20)
    cy(r, 0.03, 0.12, z=0.02, m=gold, r2=0.018, seg=14)
    bl(r, 0.035, 0, 0, 0.1, m=gold)
    for k in range(4):
        a = R(k * 90)
        bl(r, 0.012, math.cos(a) * 0.035, math.sin(a) * 0.035, 0.1, m=glass(((0.8, 0.05, 0.1), (0.1, 0.3, 0.9))[k % 2], 0.8, ((0.8, 0.05, 0.1), (0.1, 0.3, 0.9))[k % 2], 1.0))
    tb(r, 0.03, 0.09, 0.006, 0.14, z=0.14, m=gold, seg=24)
    cy(r, 0.03, 0.01, z=0.14, m=gold, seg=14)
    tor(r, 0.09, 0.007, 0, 0, 0.28, m=gold, seg=24)
    for k in range(6):
        a = R(k * 60)
        bl(r, 0.01, math.cos(a) * 0.075, math.sin(a) * 0.075, 0.22, m=glass((0.8, 0.05, 0.1), 0.8, (0.8, 0.05, 0.1), 1.0))
    cy(r, 0.08, 0.004, z=0.26, m=gm((1.0, 0.85, 0.5), 1.5), seg=20)


@prop('ammo_cache', 'Ammunition cache', 'loot', 'ammunition cache ammo boxes cans bullets shells stash supply', 'military boomer survival horror urban', size=1.0, turn=-20, elev=18, solid=False,
      cat='loot:Ammunition caches')
def b_ammo_cache(r):
    can, brass = OLIVE(), BRASS()
    for k, (x, y, z, rz) in enumerate(((-0.25, 0.05, 0, 0), (-0.25, 0.05, 0.2, 5), (0.05, 0.1, 0, 90), (0.3, -0.05, 0, 10))):
        e = E(r, x, y, z, rz=rz)
        bx(e, 0.3, 0.15, 0.2, m=can, bev=0.01)
        bx(e, 0.31, 0.16, 0.03, z=0.2, m=can, bev=0.006)
        rd(e, (-0.06, 0, 0.24), (0.06, 0, 0.24), 0.008, STEEL_D())
        bc(e, 0.12, 0.003, 0.04, y=-0.077, z=0.1, m=pm((0.75, 0.65, 0.15), 0, 0.6), bev=0)
    e = E(r, 0.05, -0.25, 0.0, rz=-15)
    bx(e, 0.3, 0.15, 0.18, m=can, bev=0.01)
    bx(E(e, 0, 0.075, 0.18, rx=-110), 0.31, 0.03, 0.16, y=0.0, m=can, bev=0.006) if False else bx(E(e, 0, 0.08, 0.18, rx=110), 0.31, 0.16, 0.03, y=-0.08, m=can, bev=0.006)
    for k in range(10):
        cy(e, 0.012, 0.07, x=-0.12 + k * 0.026, y=0.0, z=0.15, m=brass, seg=8)
        cy(e, 0.008, 0.02, x=-0.12 + k * 0.026, y=0.0, z=0.22, m=pm((0.5, 0.3, 0.15), 0.9, 0.4), r2=0.002, seg=8)
    rnd = random.Random(1001)
    for k in range(14):
        cx(r, 0.01, 0.06, x=rnd.uniform(-0.45, 0.45), y=rnd.uniform(-0.45, -0.25), z=0.01, m=brass, seg=8) if k % 2 else cy(E(r, rnd.uniform(-0.45, 0.45), rnd.uniform(-0.45, -0.25), 0.0, rz=rnd.uniform(0, 180), rx=90), 0.01, 0.06, m=brass, seg=8)
    cx(r, 0.05, 0.12, x=0.38, y=0.25, z=0.05, m=pm((0.6, 0.12, 0.05), 0.3, 0.5), seg=12)


@prop('armor_vest', 'Armour vest and helmet', 'loot', 'armour vest body armor helmet tactical kevlar plate carrier pickup', 'military urban survival boomer horror', size=0.5, turn=-15, elev=36, solid=False,
      cat='loot:Armor pieces')
def b_armor_vest(r):
    tan = nmat((0.42, 0.35, 0.22), (0.52, 0.44, 0.3), 20)
    strap = pm((0.08, 0.08, 0.07), 0, 0.85)
    slab(r, [(-0.2, -0.28), (0.2, -0.28), (0.21, 0.06), (0.14, 0.13), (0.12, 0.26), (0.05, 0.26), (0.04, 0.15), (-0.04, 0.15),
             (-0.05, 0.26), (-0.12, 0.26), (-0.14, 0.13), (-0.21, 0.06)], 0.05, m=tan, bev=0.012)
    for k in range(3):
        bx(r, 0.075, 0.06, 0.05, x=-0.09 + k * 0.09, y=-0.21, z=0.05, m=tan, bev=0.01)
        bx(r, 0.06, 0.015, 0.012, x=-0.09 + k * 0.09, y=-0.235, z=0.1, m=strap, bev=0)
    bx(r, 0.16, 0.08, 0.035, y=-0.08, z=0.05, m=tan, bev=0.01)
    bx(r, 0.44, 0.04, 0.012, y=0.0, z=0.05, m=strap, bev=0)
    for sx in (-1, 1):
        bx(r, 0.06, 0.12, 0.012, x=sx * 0.085, y=0.2, z=0.05, m=strap, bev=0)
    h = E(r, 0.3, -0.18, 0.0, rz=-30)
    hm = pm((0.2, 0.23, 0.14), 0, 0.7)
    M.dome(h, 0.11, (0, 0, 0.0), (1, 1.15, 0.95), hm, 'dome')
    cy(h, 0.11, 0.02, m=hm, seg=24)
    bx(h, 0.05, 0.03, 0.04, y=-0.12, z=0.06, m=strap, bev=0.005)
    rd(h, (-0.1, 0.02, 0.05), (0.1, 0.02, 0.05), 0.008, strap)


@prop('armor_plate', 'Plate armour pieces', 'loot', 'armour plate breastplate helm knight medieval steel pickup armor', 'fantasy ancient boomer', size=0.5, turn=-20, elev=30, solid=False,
      cat='loot:Armor pieces')
def b_armor_plate(r):
    steel = pm((0.6, 0.62, 0.66), 0.75, 0.35)
    brass = BRASS()
    e = E(r, -0.08, 0.05, 0.0, rz=10)
    M.dome(e, 0.16, (0, 0, 0), (1.0, 1.4, 0.5), steel, 'dome')
    pts = []
    for k in range(9):
        y = -0.2 + k * 0.05
        pts.append((0, y, 0.082 * max(0.0, 1 - (y / 0.224) ** 2) ** 0.5 + 0.004))
    for a, b in zip(pts, pts[1:]):
        rd(e, a, b, 0.007, steel)
    tor(e, 0.16, 0.01, 0, 0, 0.005, m=brass, seg=28)
    for sx in (-1, 1):
        M.dome(e, 0.075, (sx * 0.19, 0.17, 0.0), (1.0, 1.1, 0.7), steel, 'dome')
        tor(e, 0.075, 0.007, sx * 0.19, 0.17, 0.004, m=brass, seg=20)
    h = E(r, 0.2, -0.12, 0.0, rz=-15)
    cy(h, 0.095, 0.16, m=steel, seg=24)
    M.dome(h, 0.095, (0, 0, 0.16), (1, 1, 0.55), steel, 'dome')
    bc(h, 0.13, 0.03, 0.016, y=-0.085, z=0.11, m=pm((0.02, 0.02, 0.02), 0, 0.9), bev=0)
    bc(h, 0.018, 0.02, 0.15, y=-0.094, z=0.08, m=brass, bev=0)
    for k in range(3):
        for sx in (-1, 1):
            bl(h, 0.006, sx * (0.03 + k * 0.012), -0.094, 0.05 - k * 0.012, m=pm((0.02, 0.02, 0.02), 0, 0.9))


@prop('photographs', 'Photographs', 'loot', 'photographs photos pictures prints polaroid evidence clue memories', 'horror urban survival', size=0.5, turn=0, elev=50, solid=False,
      cat='loot:Photographs')
def b_photographs(r):
    rnd = random.Random(1010)
    for k in range(6):
        e = E(r, rnd.uniform(-0.12, 0.12), rnd.uniform(-0.1, 0.1), k * 0.003, rz=rnd.uniform(-35, 35))
        bc(e, 0.12, 0.14, 0.002, m=pm((0.9, 0.9, 0.86), 0, 0.5), bev=0)
        c1 = rnd.choice(((0.3, 0.35, 0.2), (0.35, 0.25, 0.2), (0.2, 0.25, 0.35), (0.15, 0.15, 0.15)))
        bc(e, 0.1, 0.1, 0.002, y=0.01, z=0.0015, m=pm(c1, 0, 0.3), bev=0)
        bl(e, 0.02, rnd.uniform(-0.02, 0.02), 0.015, 0.003, m=pm(tuple(min(1, v * 2.2) for v in c1), 0, 0.3), s=(1, 1.4, 0.05))
        bc(e, 0.1, 0.03, 0.002, y=0.045, z=0.002, m=pm(tuple(v * 1.6 for v in c1), 0, 0.3), bev=0)


@prop('video_tapes', 'Video tapes', 'loot', 'video tapes cassettes vhs recordings evidence tape footage', 'horror urban', size=0.5, turn=-20, elev=30, solid=False,
      cat='loot:Video tapes', notes='Plain made-up cassettes with blank handwritten labels.')
def b_video_tapes(r):
    shell = pm((0.05, 0.05, 0.055), 0.0, 0.8)
    label = pm((0.97, 0.95, 0.88), 0, 0.6)
    ink = pm((0.1, 0.15, 0.55), 0, 0.6)
    rnd = random.Random(1020)
    for k in range(4):
        e = E(r, -0.06 + rnd.uniform(-0.015, 0.015), 0, k * 0.027, rz=rnd.uniform(-8, 8))
        bx(e, 0.19, 0.1, 0.026, m=shell, bev=0.003)
        bc(e, 0.15, 0.004, 0.018, y=-0.051, z=0.013, m=label, bev=0)
        bc(e, 0.08, 0.002, 0.004, x=-0.02, y=-0.054, z=0.014, m=ink, bev=0)
    e = E(r, 0.15, -0.05, 0.0, rz=35)
    bx(e, 0.19, 0.1, 0.026, m=shell, bev=0.003)
    bx(e, 0.11, 0.045, 0.003, z=0.026, m=pm((0.6, 0.6, 0.62), 0, 0.5), bev=0)
    for sx in (-1, 1):
        cy(e, 0.02, 0.004, x=sx * 0.035, z=0.026, m=label, seg=12)
    bc(e, 0.15, 0.03, 0.003, y=0.03, z=0.027, m=label, bev=0)


@prop('dino_fossil', 'Dinosaur skull fossil', 'loot', 'dinosaur fossil skull bones prehistoric museum specimen teeth', 'prehistoric fantasy survival horror', turn=-25, elev=12,
      cat='loot:Dinosaur fossils;nat:Fossils')
def b_dino_fossil(r):
    bone = nmat((0.76, 0.68, 0.52), (0.88, 0.8, 0.64), 12)
    dark = pm((0.05, 0.04, 0.03), 0, 0.9)
    tooth = pm((0.95, 0.92, 0.82), 0, 0.5)
    M.rock(r, (0.7, 0.45, 0.08), (0, 0.08, 0), (0, 0, 0), nmat((0.28, 0.25, 0.22), (0.36, 0.32, 0.27), 6), seed=1030)
    e = E(r, 0, 0, 0.12)
    bl(e, 0.2, 0.28, 0, 0.18, m=bone, s=(1.1, 0.75, 1.0))
    rd(e, (0.2, 0, 0.16), (-0.45, 0, 0.1), 0.12, bone, r2=0.065)
    rd(e, (0.28, 0, 0.0), (-0.42, 0, 0.0), 0.06, bone, r2=0.035)
    bc(e, 0.62, 0.08, 0.03, x=-0.08, y=0, z=0.045, m=dark, bev=0)
    for sx in (-1, 1):
        bl(e, 0.07, 0.3, sx * 0.14, 0.24, m=dark, s=(1.0, 0.45, 1.1))
        bl(e, 0.06, 0.02, sx * 0.095, 0.14, m=dark, s=(1.6, 0.45, 0.8))
        bl(e, 0.03, -0.4, sx * 0.055, 0.12, m=dark, s=(1.3, 0.6, 1.0))
        for k in range(9):
            x = -0.42 + k * 0.07
            M.flat(cy(E(e, x, sx * 0.07, 0.09, rx=180), 0.02, 0.075, m=tooth, r2=0.0, seg=4))
    for k in range(5):
        rd(r, (-0.5 + k * 0.13, 0.32, 0.06), (-0.44 + k * 0.13, 0.2, 0.1), 0.025, bone)


@prop('mission_token', 'Mission token', 'loot', 'mission token medallion objective collectible coin emblem glowing pickup', 'military scifi fantasy boomer urban', size=0.5, turn=0, elev=12, solid=False,
      light=L('#ffd040', 1), cat='loot:Mission tokens')
def b_mission_token(r):
    gold = GOLD()
    e = E(r, 0, 0, 0.22, rx=90)
    M.flat(cy(e, 0.14, 0.03, y=0, m=gold, seg=6))
    M.flat(cy(e, 0.11, 0.034, m=pm((0.08, 0.12, 0.25), 0.3, 0.4), seg=6))
    star = [(math.cos(R(90 + k * 36)) * (0.08 if k % 2 == 0 else 0.035), math.sin(R(90 + k * 36)) * (0.08 if k % 2 == 0 else 0.035)) for k in range(10)]
    slab(e, star, 0.04, z=-0.003, m=gold)
    cy(r, 0.12, 0.02, m=gm((1.0, 0.8, 0.25), 1.6), seg=20)
    for k in range(4):
        bl(r, 0.012, math.cos(R(k * 90 + 45)) * 0.18, math.sin(R(k * 90 + 45)) * 0.1, 0.25 + (k % 2) * 0.06, m=gm((1.0, 0.85, 0.3), 2.2))


@prop('dog_tags', 'Dog tags', 'loot', 'dog tags identity tags chain soldier military collectible memento', 'military horror survival urban', size=0.5, turn=0, elev=42, solid=False,
      cat='loot:Mission tokens;mil:Field equipment')
def b_dog_tags(r):
    steel = pm((0.55, 0.57, 0.6), 0.2, 0.5)
    stamp = pm((0.25, 0.26, 0.28), 0.6, 0.5)
    for n, (cx, cy_, rot) in enumerate(((-0.06, 0.0, 10), (0.07, 0.04, -30), (0.0, -0.08, 55))):
        for k in range(2):
            e = E(r, cx + k * 0.025, cy_ + k * 0.015, 0.004 + k * 0.004, rz=rot + k * 25)
            bc(e, 0.05, 0.08, 0.004, m=steel, bev=0.003)
            for j in range(4):
                bc(e, 0.03 - (j % 2) * 0.008, 0.005, 0.0015, y=0.02 - j * 0.013, z=0.0025, m=stamp, bev=0)
        for k in range(22):
            a = R(k * 360 / 22)
            x = cx + 0.015 + math.cos(a) * 0.07
            y = cy_ + 0.08 + math.sin(a) * 0.045
            bl(r, 0.007, x, y, 0.006, m=steel)


@prop('pond', 'Pond', 'nature', 'pond water small lake reeds lily pads bank mud', 'survival fantasy horror prehistoric urban', size=2.0, tiles=2, mount='floor', solid=False,
      cat='nat:Ponds;nat:Pools')
def b_pond(r):
    mud = nmat((0.2, 0.16, 0.1), (0.3, 0.25, 0.15), 8)
    grass = LEAF((0.12, 0.25, 0.06), (0.22, 0.36, 0.1))
    clump(r, 1.95, 0, 0, -0.1, s=(1.05, 0.95, 0.06), m=grass, seed=1040, rough=0.2)
    clump(r, 1.7, 0, 0, -0.08, s=(1.0, 0.9, 0.06), m=mud, seed=1041, rough=0.15)
    clump(r, 1.5, 0, 0, -0.1, s=(1.0, 0.9, 0.05), m=pm((0.04, 0.07, 0.07), 0, 0.9), seed=1042, rough=0.12)
    cy(r, 1.55, 0.02, z=0.0, m=WATER(), seg=40)
    rnd = random.Random(1043)
    for k in range(6):
        a = rnd.uniform(0, math.tau)
        d = rnd.uniform(0.2, 1.0)
        cy(r, rnd.uniform(0.1, 0.16), 0.01, x=math.cos(a) * d, y=math.sin(a) * d * 0.85, z=0.025, m=LEAF((0.1, 0.28, 0.1), (0.2, 0.4, 0.15)), seg=16)
    for k in range(10):
        a = R(k * 36 + rnd.uniform(-10, 10))
        M.rock(r, (0.12, 0.1, 0.08), (math.cos(a) * 1.62, math.sin(a) * 1.45, 0), (0, 0, k * 30), ROCKM(), seed=1044 + k)
    for k in range(3):
        a = R(200 + k * 25)
        for j in range(8):
            x, y = math.cos(a) * 1.65 + rnd.uniform(-0.1, 0.1), math.sin(a) * 1.5 + rnd.uniform(-0.1, 0.1)
            bc(r, 0.03, 0.01, 0.5, x=x, y=y, z=0.25, m=pm((0.22, 0.32, 0.08), 0, 0.7), bev=0)


@prop('rock_pool', 'Rock pool', 'nature', 'rock pool water stones small natural spring basin', 'survival fantasy prehistoric', size=1.0, mount='floor', solid=False,
      cat='nat:Pools')
def b_rock_pool(r):
    cy(r, 0.4, 0.02, z=-0.03, m=pm((0.08, 0.12, 0.12), 0, 0.9), seg=24)
    cy(r, 0.42, 0.02, z=0.0, m=WATER(), seg=24)
    for k in range(12):
        a = R(k * 30)
        M.rock(r, (0.12, 0.1, 0.1), (math.cos(a) * 0.48, math.sin(a) * 0.44, -0.02), (0, 0, k * 33), ROCKM(), seed=1060 + k)
    bl(r, 0.06, 0.15, 0.1, 0.0, m=ROCKM(), s=(1, 1, 0.3))


@prop('stream', 'Stream', 'nature', 'stream brook creek water flowing pebbles narrow river', 'survival fantasy prehistoric horror', size=2.0, tiles=2, mount='floor', solid=False,
      cat='nat:Streams', fit=True)
def b_stream(r):
    bank = nmat((0.2, 0.16, 0.1), (0.3, 0.25, 0.15), 8)
    water = pm((0.2, 0.4, 0.46), 0.0, 0.15)
    for k in range(40):
        t = k / 39
        y = -2.2 + t * 4.4
        x = math.sin(t * math.pi * 1.5) * 0.4
        bl(r, 0.7, x, y, -0.1, m=bank, s=(1.0, 0.5, 0.12))
        bl(r, 0.44, x, y, -0.03, m=water, s=(1.0, 0.5, 0.06))
    rnd = random.Random(1080)
    for k in range(18):
        t = rnd.uniform(0, 1)
        x = math.sin(t * math.pi * 1.5) * 0.4 + rnd.choice((-1, 1)) * rnd.uniform(0.35, 0.6)
        M.rock(r, (0.06, 0.05, 0.04), (x, -2.1 + t * 4.2, -0.02), (0, 0, k * 40), ROCKM(), seed=1081 + k)
    for k in range(6):
        t = rnd.uniform(0, 1)
        x = math.sin(t * math.pi * 1.5) * 0.4 + rnd.uniform(-0.2, 0.2)
        bl(r, 0.03, x, -2.1 + t * 4.2, 0.0, m=pm((0.75, 0.8, 0.82), 0, 0.3), s=(2.5, 1, 0.2))


@prop('riverbank', 'Riverbank', 'nature', 'riverbank river bank edge water shore reeds mud', 'survival fantasy prehistoric horror', size=2.0, tiles=2, mount='floor', solid=False,
      cat='nat:Riverbanks', fit=True)
def b_riverbank(r):
    grass = LEAF((0.12, 0.25, 0.06), (0.22, 0.36, 0.1))
    mud = nmat((0.2, 0.16, 0.1), (0.3, 0.25, 0.15), 8)
    bx(r, 4.4, 4.4, 0.02, x=0, y=0, z=-0.06, m=pm((0.04, 0.08, 0.08), 0, 0.9), bev=0)
    bx(r, 4.4, 4.4, 0.02, z=-0.02, m=WATER(), bev=0)
    for k in range(10):
        x = -2.2 + k * 0.49
        bl(r, 0.6, x, 1.4 + math.sin(k * 1.3) * 0.15, -0.05, m=grass, s=(1, 1.4, 0.12))
        bl(r, 0.45, x, 0.6 + math.sin(k * 1.3) * 0.12, -0.05, m=mud, s=(1, 0.8, 0.1))
    rnd = random.Random(1100)
    for k in range(5):
        x0 = rnd.uniform(-1.8, 1.8)
        for j in range(9):
            bc(r, 0.03, 0.01, 0.55, x=x0 + rnd.uniform(-0.15, 0.15), y=0.55 + rnd.uniform(-0.1, 0.15), z=0.25, m=pm((0.22, 0.32, 0.08), 0, 0.7), rot=(rnd.uniform(-15, 15), rnd.uniform(-15, 15), rnd.uniform(0, 180)), bev=0)
    for k in range(8):
        M.rock(r, (0.1, 0.08, 0.06), (rnd.uniform(-2.0, 2.0), rnd.uniform(0.1, 0.5), -0.03), (0, 0, k * 40), ROCKM(), seed=1101 + k)


@prop('waterfall', 'Waterfall', 'nature', 'waterfall cascade falls cliff water spray pool rocks', 'survival fantasy prehistoric', size=2.0, tiles=2, turn=-5, elev=8, fit=True,
      cat='nat:Waterfalls')
def b_waterfall(r):
    rm = nmat((0.25, 0.23, 0.21), (0.42, 0.4, 0.37), 5)
    M.rock(r, (1.6, 0.9, 1.7), (-1.2, 0.5, 0), (0, 0, 10), rm, seed=1120)
    M.rock(r, (1.5, 0.9, 1.8), (1.2, 0.5, 0), (0, 0, -10), rm, seed=1121)
    M.rock(r, (2.0, 0.8, 1.0), (0, 0.9, 2.9), (0, 0, 0), rm, seed=1122)
    bx(r, 1.6, 1.0, 3.6, y=0.9, z=0.0, m=rm, bev=0.2)
    fall = glass((0.75, 0.85, 0.9), 0.55, (0.55, 0.7, 0.8), 0.6)
    bx(r, 1.1, 0.25, 3.6, y=0.35, z=0.15, m=fall, bev=0.08)
    for k in range(7):
        bc(r, 0.06, 0.28, 3.4, x=-0.45 + k * 0.15, y=0.32, z=1.85, m=glass((0.9, 0.95, 1.0), 0.6, (0.8, 0.9, 1.0), 0.8), bev=0)
    cy(r, 1.5, 0.04, y=-0.6, m=WATER(), seg=28)
    for k in range(6):
        bl(r, 0.22 - k * 0.02, -0.4 + k * 0.16, 0.0, 0.2, m=glass((0.95, 0.97, 1.0), 0.55, (0.85, 0.9, 1.0), 0.8), s=(1, 1, 0.6))
    for k in range(9):
        a = R(180 + k * 22.5)
        M.rock(r, (0.22, 0.18, 0.18), (math.cos(a) * 1.55, -0.6 + math.sin(a) * 1.5, 0), (0, 0, k * 30), rm, seed=1130 + k)


# ===================================================================== END OF BUILDERS


# ===================================================================== painting (plain Python)
# Flat props (signs, decals) are painted straight at the game's size with these helpers:
# PIL's aliased shapes, a little value noise for wear, and this file's own pixel fonts.

FONT5 = {
    # 5 x 7 capitals and digits, drawn for this project (one string per row, '#' = ink)
    'A': ' ### |#   #|#   #|#####|#   #|#   #|#   #', 'B': '#### |#   #|#   #|#### |#   #|#   #|#### ',
    'C': ' ### |#   #|#    |#    |#    |#   #| ### ', 'D': '#### |#   #|#   #|#   #|#   #|#   #|#### ',
    'E': '#####|#    |#    |#### |#    |#    |#####', 'F': '#####|#    |#    |#### |#    |#    |#    ',
    'G': ' ### |#   #|#    |# ###|#   #|#   #| ####', 'H': '#   #|#   #|#   #|#####|#   #|#   #|#   #',
    'I': '#####|  #  |  #  |  #  |  #  |  #  |#####', 'J': '  ###|   # |   # |   # |#  # |#  # | ##  ',
    'K': '#   #|#  # |# #  |##   |# #  |#  # |#   #', 'L': '#    |#    |#    |#    |#    |#    |#####',
    'M': '#   #|## ##|# # #|# # #|#   #|#   #|#   #', 'N': '#   #|##  #|# # #|#  ##|#   #|#   #|#   #',
    'O': ' ### |#   #|#   #|#   #|#   #|#   #| ### ', 'P': '#### |#   #|#   #|#### |#    |#    |#    ',
    'Q': ' ### |#   #|#   #|#   #|# # #|#  # | ## #', 'R': '#### |#   #|#   #|#### |# #  |#  # |#   #',
    'S': ' ####|#    |#    | ### |    #|    #|#### ', 'T': '#####|  #  |  #  |  #  |  #  |  #  |  #  ',
    'U': '#   #|#   #|#   #|#   #|#   #|#   #| ### ', 'V': '#   #|#   #|#   #|#   #|#   #| # # |  #  ',
    'W': '#   #|#   #|#   #|# # #|# # #|## ##|#   #', 'X': '#   #|#   #| # # |  #  | # # |#   #|#   #',
    'Y': '#   #|#   #| # # |  #  |  #  |  #  |  #  ', 'Z': '#####|    #|   # |  #  | #   |#    |#####',
    '0': ' ### |#   #|#  ##|# # #|##  #|#   #| ### ', '1': '  #  | ##  |  #  |  #  |  #  |  #  | ### ',
    '2': ' ### |#   #|    #|   # |  #  | #   |#####', '3': '#####|   # |  #  |   # |    #|#   #| ### ',
    '4': '   # |  ## | # # |#  # |#####|   # |   # ', '5': '#####|#    |#### |    #|    #|#   #| ### ',
    '6': '  ## | #   |#    |#### |#   #|#   #| ### ', '7': '#####|    #|   # |  #  | #   | #   | #   ',
    '8': ' ### |#   #|#   #| ### |#   #|#   #| ### ', '9': ' ### |#   #|#   #| ####|    #|   # | ##  ',
    '-': '     |     |     | ### |     |     |     ', '.': '     |     |     |     |     | ##  | ##  ',
    '!': '  #  |  #  |  #  |  #  |  #  |     |  #  ', ':': '     | ##  | ##  |     | ##  | ##  |     ',
    '/': '    #|    #|   # |  #  | #   |#    |#    ', "'": '  #  |  #  |     |     |     |     |     ',
    '&': ' ##  |#  # |# #  | #   |# # #|#  # | ## #', '+': '     |  #  |  #  |#####|  #  |  #  |     ',
    ' ': '     |     |     |     |     |     |     ',
}
FONT3 = {
    # 3 x 5 small capitals and digits (M, N, W and Q are 5 wide)
    'A': '###|# #|###|# #|# #', 'B': '## |# #|## |# #|## ', 'C': '###|#  |#  |#  |###', 'D': '## |# #|# #|# #|## ',
    'E': '###|#  |## |#  |###', 'F': '###|#  |## |#  |#  ', 'G': '###|#  |# #|# #|###', 'H': '# #|# #|###|# #|# #',
    'I': '###| # | # | # |###', 'J': '  #|  #|  #|# #|###', 'K': '# #|# #|## |# #|# #', 'L': '#  |#  |#  |#  |###',
    'M': '#   #|## ##|# # #|#   #|#   #', 'N': '#   #|##  #|# # #|#  ##|#   #', 'O': '###|# #|# #|# #|###',
    'P': '###|# #|###|#  |#  ', 'Q': '#### |#  # |#  # |# ## |#####', 'R': '###|# #|## |# #|# #', 'S': '###|#  |###|  #|###',
    'T': '###| # | # | # | # ', 'U': '# #|# #|# #|# #|###', 'V': '# #|# #|# #|# #| # ',
    'W': '#   #|#   #|# # #|# # #| # # ', 'X': '# #|# #| # |# #|# #', 'Y': '# #|# #| # | # | # ', 'Z': '###|  #| # |#  |###',
    '0': '###|# #|# #|# #|###', '1': ' # |## | # | # |###', '2': '###|  #|###|#  |###', '3': '###|  #|###|  #|###',
    '4': '# #|# #|###|  #|  #', '5': '###|#  |###|  #|###', '6': '###|#  |###|# #|###', '7': '###|  #| # | # | # ',
    '8': '###|# #|###|# #|###', '9': '###|# #|###|  #|###', '-': '   |   |###|   |   ', '.': '   |   |   |   | # ',
    '!': ' # | # | # |   | # ', ':': '   | # |   | # |   ', '/': '  #|  #| # |#  |#  ', "'": ' # | # |   |   |   ',
    '&': ' # |# #| # |# #| ##', '+': '   | # |###| # |   ', ' ': '   |   |   |   |   ',
}


def glyph_rows(font, ch):
    return font.get(ch, font[' ']).split('|')


def text_width(s, font=FONT5, scale=1):
    return sum((len(glyph_rows(font, c)[0]) + 1) * scale for c in s) - scale if s else 0


def draw_text(img, x, y, s, col, font=FONT5, scale=1, center=False):
    """Draw text into a PIL RGBA image with the pixel font; centre=True centres it on x."""
    from PIL import ImageDraw
    d = ImageDraw.Draw(img)
    if center:
        x = x - text_width(s, font, scale) // 2
    for c in s:
        rows = glyph_rows(font, c)
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch == '#':
                    d.rectangle([x + i * scale, y + j * scale, x + i * scale + scale - 1, y + j * scale + scale - 1], fill=col)
        x += (len(rows[0]) + 1) * scale
    return x


def font_h(font):
    return len(font['A'].split('|'))


def vnoise(w, h, cell, seed):
    """Smooth value noise in 0..1, w x h, features about `cell` pixels across."""
    import numpy as np
    rnd = np.random.default_rng(seed)
    gw, gh = w // cell + 2, h // cell + 2
    g = rnd.random((gh, gw))
    ys, xs = np.mgrid[0:h, 0:w] / cell
    x0, y0 = xs.astype(int), ys.astype(int)
    fx, fy = xs - x0, ys - y0
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a, b = g[y0, x0], g[y0, x0 + 1]
    c, d = g[y0 + 1, x0], g[y0 + 1, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(w, h, seed, cells=(16, 8, 4, 2)):
    import numpy as np
    out = np.zeros((h, w))
    amp, tot = 1.0, 0.0
    for k, c in enumerate(cells):
        out += vnoise(w, h, c, seed + k * 101) * amp
        tot += amp
        amp *= 0.5
    return out / tot


def hexc(s):
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def shade(img, seed, amount=18, cell=(8, 4, 2)):
    """Wear: darken and lighten the visible pixels a little with noise (keeps the alpha)."""
    import numpy as np
    from PIL import Image
    a = np.array(img).astype(np.int32)
    n = fbm(img.width, img.height, seed, cell) - 0.5
    a[..., :3] = np.clip(a[..., :3] + (n[..., None] * amount * 2).astype(np.int32), 0, 255)
    return Image.fromarray(a.astype(np.uint8), 'RGBA')


# ===================================================================== finishing (plain Python)

def finish_render(spec):
    """The renders of one prop -> its picture (views side by side), or None if not rendered yet."""
    import numpy as np
    from PIL import Image
    pid, n, tiles = spec['id'], spec['views'], spec['tiles']
    T = CANVAS * tiles
    smalls = []
    for k in range(n):
        path = RENDERS / (f'{pid}_r{k}.png' if n == 5 else f'{pid}.png')
        if not path.exists():
            return None
        src = Image.open(path).convert('RGBA')
        small = src.resize((T, T), Image.Resampling.BOX)
        a = np.array(small)
        a[..., 3] = np.where(a[..., 3] >= 100, 255, 0)
        smalls.append(Image.fromarray(a, 'RGBA'))
    boxes = [s.getchannel('A').getbbox() for s in smalls]
    if any(b is None for b in boxes):
        print(f'WARNING {pid}: rendered empty, left out')
        return None
    mount = spec['mount']
    strip = Image.new('RGBA', (T * n, T), (0, 0, 0, 0))
    for k, (s, b) in enumerate(zip(smalls, boxes)):
        if n == 1:
            dx = (T - b[0] - b[2]) // 2
        else:
            dx = 0
        if mount == 'stand':
            dy = (T - 1) - max(bb[3] for bb in boxes)
        elif mount == 'ceiling':
            dy = 1 - min(bb[1] for bb in boxes)
        else:
            dy = (T - b[1] - b[3]) // 2 if n == 1 else 0
        if b[0] + dx < 1 or b[2] + dx > T - 1 or b[1] + dy < 1 or b[3] + dy > T - 1:
            print(f'WARNING {pid}: view {k} has no room for its outline', b, dx, dy)
        strip.paste(s, (k * T + dx, dy))
    return pixel_finish(strip, spec, 40 if n == 1 else 56)


def pixel_finish(im, spec, colors=40):
    import numpy as np
    from PIL import Image
    a = im.getchannel('A')
    q = im.convert('RGB').quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGBA')
    q.putalpha(a)
    arr = np.array(q)
    arr[arr[..., 3] == 0, :3] = 0
    if spec['outline']:
        vis = arr[..., 3] > 0
        g = vis.copy()
        g[1:, :] |= vis[:-1, :]
        g[:-1, :] |= vis[1:, :]
        g[:, 1:] |= vis[:, :-1]
        g[:, :-1] |= vis[:, 1:]
        arr[g & ~vis] = (14, 12, 10, 255)
    return Image.fromarray(arr, 'RGBA')


def save_png(im, path):
    import numpy as np
    from PIL import Image
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        with Image.open(path) as old:
            if old.size == im.size and np.array_equal(np.array(old.convert('RGBA')), np.array(im.convert('RGBA'))):
                return
    im.save(path, optimize=True)


def picture_path(spec):
    return PROPS_DIR / f"props-{spec['pack']}" / f"{spec['id']}.png"


def entry(spec):
    e = {
        'name': spec['name'], 'group': spec['group'], 'tags': spec['tags'], 'packs': spec['packs'],
        'file': f"{spec['id']}.png", 'views': spec['views'], 'tiles': spec['tiles'], 'mount': spec['mount'],
        'size': spec['size'], 'solid': spec['solid'], 'light': spec['light'],
    }
    notes = spec['notes']
    shrink = render_meta().get(spec['id'], {}).get('shrink', 1.0)
    if shrink < 0.97:
        notes = (notes + ' ' if notes else '') + f'Shown at about {round(shrink * 100 / 5) * 5}% of real size so it fits its picture.'
    e['notes'] = notes
    return e


_META = {}


def render_meta():
    if not _META:
        f = RENDERS / 'renders.json'
        _META.update(json.loads(f.read_text()) if f.exists() else {})
    return _META


def write_packs():
    by_pack = {}
    for pid, spec in PROPS.items():
        if picture_path(spec).exists():
            by_pack.setdefault(spec['pack'], {})[pid] = entry(spec)
    for pack, props in by_pack.items():
        doc = {'pack': f'props-{pack}', 'props': props}
        (PROPS_DIR / f'props-{pack}.json').write_text(json.dumps(doc, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    return by_pack


def review_sheet(pack, ids, path, scale=2, width=1800):
    """Every finished picture of a pack at `scale`, on mid grey, with its id; stand-up props get a
    blue bar the player's height (0.75 units) and a tick at one wall (1 unit) on their left."""
    from PIL import Image, ImageDraw
    items = []
    for pid in ids:
        spec = PROPS[pid]
        p = picture_path(spec)
        if p.exists():
            items.append((spec, Image.open(p).convert('RGBA')))
    if not items:
        return None
    pad, label = 10, 24
    x = y = pad
    rowh = 0
    place = []
    for spec, im in items:
        w, h = im.width * scale + 8, im.height * scale + label
        if x + w > width - pad and x > pad:
            x, y = pad, y + rowh + pad
            rowh = 0
        place.append((spec, im, x, y))
        x += w + pad
        rowh = max(rowh, h)
    sheet = Image.new('RGB', (width, y + rowh + pad), (128, 128, 128))
    d = ImageDraw.Draw(sheet)
    for spec, im, x, y in place:
        T = CANVAS * spec['tiles']
        big = im.resize((im.width * scale, im.height * scale), Image.Resampling.NEAREST)
        d.rectangle([x + 7, y - 1, x + 8 + big.width, y + big.height], outline=(108, 108, 108))
        sheet.paste(big, (x + 8, y), big)
        if spec['mount'] == 'stand':
            ppu = T / spec['size'] * scale
            ph = min(int(0.75 * ppu), big.height)
            d.rectangle([x + 2, y + big.height - ph, x + 4, y + big.height - 1], fill=(40, 70, 200))
            wh = int(1.0 * ppu)
            if wh <= big.height:
                d.line([x, y + big.height - wh, x + 6, y + big.height - wh], fill=(200, 40, 40), width=2)
        d.text((x + 8, y + big.height + 2), f"{spec['id']}", fill=(10, 10, 10))
        d.text((x + 8, y + big.height + 12), f"{spec['name']}  s{spec['size']}" + (' L' if spec['light'] else ''), fill=(40, 40, 60))
    sheet.save(path)
    return path


# --------------------------------------------------------------------- claims and licences

REVIEWED = {
    # prop id: the review pass it was last looked at and passed on (review sheets in tools/art/out/props)
}


def _seen(n, ids):
    words = ' '.join(l for l in ids.splitlines() if not l.strip().startswith('#')).split()
    for pid in words:
        assert pid in PROPS, pid
        REVIEWED[pid] = n


_seen(2, '''  # furniture
    desk_wood desk_metal dining_table coffee_table chair_wood stool_bar sofa armchair bed_single bed_double mattress lockers wardrobe dresser bookcase
    counter reception_desk bench_wood cabinet_steel coat_rack display_shelves cafe_table
''')
_seen(2, '''  # home
    tv_flat computer_pc keyboard printer copier phone_desk clock_wall fridge microwave stove sink_kitchen toilet bathtub shower mirror_wall curtains
    blinds carpet rug painting picture_frames wastebasket paper_stack folder_box whiteboard cash_register shopping_basket kitchen_commercial
    books_stack
''')
_seen(2, '''  # signs
    sign_exit_pictogram sign_emergency_exit sign_warning_triangle sign_danger sign_radiation sign_biohazard sign_corrosive sign_high_voltage
    sign_flammable sign_military_zone sign_authorized sign_security_level sign_room_number sign_ward sign_surgery sign_lab sign_maintenance sign_lift
    sign_stairs sign_directions sign_facility_map sign_directory sign_weapon_label sign_cargo_label logo_omnivex logo_quorva logo_braxton
    insignia_chevrons insignia_wings unit_emblem poster_propaganda poster_ad poster_recruit poster_film symbol_sun_disc symbol_cult runes_stone
    alien_glyphs holo_label heraldry_shield ancient_inscription road_sign_stop road_sign_no_entry road_sign_curve road_sign_speed road_sign_parking
    street_name_sign trail_marker park_sign plaque_historic shop_bakery shop_pawn shop_diner shop_pharmacy shop_garage number_plate_white
    number_plate_yellow scifi_deck_sign scifi_airlock_sign
''')
_seen(2, '''  # decals
    blood_pool blood_splat blood_spray_wall blood_handprints blood_drag footprints_mud footprints_bloody animal_tracks tyre_tracks bullet_holes
    scorch_mark burn_marks_wall scratches_metal claw_marks dents rust_streaks corrosion cracks_wall cracks_floor leak_stain water_stain mold_patch
    mildew_spots stickers warning_tape hazard_floor parking_lines road_arrow keep_clear_marking dirt_patch dust_patch cobweb_corner spider_web
    moss_floor moss_wall ivy_wall grime_wall peeling_paint broken_plaster shattered_glass shell_casings debris_scatter carving_relief inscription_wall
    mural_hunt mosaic_fragment fossil_imprint puddle oil_stain toxic_slime graffiti_tag graffiti_run graffiti_skull ancient_symbols military_stencil
''')
_seen(2, '''  # industrial
    fuel_tank pressure_tank storage_tank pipe_elbow pipe_junction pump transformer breaker_panel welding_cart machine_lathe conveyor industrial_fan
    vent_unit air_compressor hydraulic_press jib_crane chain_hoist warning_beacon gauge_panel electric_meter cable_spool hose_reel machine_guard
    maintenance_cart shipping_crate cargo_container
''')
_seen(2, '''  # medical
    medical_cart vitals_monitor oxygen_tanks surgical_tray surgical_lamp privacy_screen medical_waste_bin specimen_jars test_tube_rack microscope
    lab_bench containment_chamber
''')
_seen(2, '''  # military
    bunk_bed stretcher_field jersey_barrier roadblock weapon_case supply_crates tent_military field_kit radar_dish comms_station tactical_table
    command_console boom_barrier camo_net security_camera spotting_scope target_dummy ration_boxes map_board generator_portable antenna_mast
    field_toilet
''')
_seen(2, '''  # horror
    tv_crt tv_broken chair_broken table_overturned desk_abandoned armchair_rotting armchair_bloody mattress_dirty toys_abandoned mannequin coffin
    tombstone grave_cross sarcophagus candles_floor ritual_altar corpse_covered fungal_growth organic_growth creature_nest belongings clock_broken
    curtain_torn boarded_window scattered_papers door_broken ceiling_debris suitcase luggage_pile quarantine_barrier cracked_mirror meat_hooks
''')
_seen(2, '''  # scifi
    scifi_terminal ai_terminal holo_table research_hologram scifi_generator energy_cells power_cell teleporter_pad transport_pod alien_artifact
    robot_arm android_charger drone_dock med_pod body_scanner energy_barrier comm_array nav_console space_rack scifi_crate hover_sled alien_machine
    biomech_pillar tesla_device quantum_core life_support observation_screen
''')
_seen(2, '''  # fantasy
    barrel_wood barrels_stack chest_wood treasure_chest armor_stand shield_swords shield_round banner_wall banner_pole scroll_rack spellbook_lectern
    cauldron alchemy_table pedestal statue_knight gargoyle stone_altar reliquary golden_idol urn_ancient ritual_objects trophy_head anvil mine_cart
    hand_cart runestone tapestry inn_sign grain_barrel basket_apples market_stall hay_bales water_trough
''')
_seen(2, '''  # ancient
    clay_tablets papyrus_table pottery_group amphorae ceremonial_vessel bronze_tools bronze_weapons bow_rack ancient_chair mummy_case trade_goods
    storage_jars loom pottery_wheel grinding_stone grain_basket offering_table mask_wall cylinder_seals balance_scale anchor ship_fittings
    ancient_instruments obelisk stele boundary_stone
''')
_seen(2, '''  # lights
    desk_lamp fluorescent_ceiling fluorescent_broken ceiling_dome_light scifi_ceiling_light hanging_lamp industrial_pendant bare_bulb chandelier
    wall_torch standing_torch lantern mine_lantern gas_lamp street_lamp oil_lamp wall_sconce alarm_light_red security_light_blue indicator_panel
    floodlight_wall spotlight neon_sign led_strip reactor_light energy_lamp bioluminescent_pods strobe_light emergency_twin_light fire_pit campfire
    bonfire lava_rocks underwater_light holo_projector brazier_tripod candlestick
''')
_seen(2, '''  # urban
    picnic_table flower_bed park_bench traffic_light fire_hydrant mailbox phone_booth payphone_wall bus_stop_sign bus_shelter parking_meter
    newspaper_box vending_machine utility_pole cement_mixer wheelbarrow scaffolding shopping_cart bike_rack fence_picket kiosk newspaper_stand atm
    manhole drain_grate bollards
''')
_seen(2, '''  # nature
    leaves_scatter feathers pebbles tree_stump log_fallen driftwood branches_pile rocks_small cliff_face rock_arch stalagmites stalactites icicles
    ice_chunks snowdrift crystals_natural bird_nest burrow animal_den shells coral beach_debris beehive termite_mound anthill roots_exposed pond
    rock_pool waterfall
''')
_seen(2, '''  # plants
    grass_patch water_lilies kelp mushrooms flowers reeds hanging_moss hanging_vines bush cycad horsetails ancient_flower cactus succulents
    tropical_plant aquatic_plants lotus grass_clump tall_grass
''')
_seen(2, '''  # trees
    tree_oak tree_maple tree_beech tree_birch tree_willow tree_pine tree_spruce tree_fir tree_pine_snowy tree_cedar tree_redwood tree_sequoia
    tree_palm tree_jungle tree_baobab tree_acacia tree_mangrove bamboo tree_ancient tree_prehistoric
''')
_seen(2, '''  # vehicles
    jeep_military pickup_truck sedan police_car ambulance cargo_truck fire_truck forklift motorcycle helicopter fighter_jet transport_plane
    wheel_loader excavator bulldozer mining_vehicle mining_drill boxcar locomotive subway_car armored_train apc tank artillery_gun radar_truck
    generator_trailer mobile_crane scissor_lift patrol_boat submarine shuttle_craft spaceship escape_pod hover_car hover_tank mech walker_quad
    alien_craft catapult horse_cart
''')
_seen(3, '''  # fixed after pass 2 and looked at again
    coffin_open exam_table pallet_rack repair_station weapon_rack_medieval throne bookshelf_old forge well incense_burner dumpster fence_iron stream
    riverbank tree_fern chariot crystal_cluster fishing_net crystal_lamp fence_chainlink ore_vein ferns river_boat gold_coins gemstones jewelry
    cash_bundles cash_briefcase gold_bars relic_chalice ammo_cache armor_vest armor_plate photographs mission_token
''')
# Pass 4: the final pictures (48 samples) of every pack, looked at again on all the review sheets.
_LATER = {'vehicle_headlight', 'shrub_flowering'}  # fixed once more after pass 4 (see pass 5)
for _p in PROPS:
    if _p not in _LATER:
        REVIEWED[_p] = 4
_seen(5, 'vehicle_headlight shrub_flowering')
EXISTING = {
    # (sub code, catalog entry): refs to assets that already exist and cover it
}
BLOCKED = {
    # (sub code, catalog entry): the reason it cannot be made
}


def catalog_entries():
    c = json.loads(CATALOG.read_text(encoding='utf-8'))
    mine = {v: k for k, v in SUBS.items()}
    return [e for e in c['entries'] if (e['cat'], e.get('sub')) in mine], mine


def write_claims(report=True):
    entries, mine = catalog_entries()
    names = {(mine[(e['cat'], e['sub'])], e['name']): e for e in entries}
    covers = {}
    for pid, spec in PROPS.items():
        for key in spec['cat']:
            if key not in names:
                raise SystemExit(f'{pid}: no catalog entry {key}')
            if pid in REVIEWED and picture_path(spec).exists():
                covers.setdefault(key, []).append(pid)
    for key in list(EXISTING) + list(BLOCKED):
        if key not in names:
            raise SystemExit(f'no catalog entry {key}')
    claims, todo = [], []
    for e in entries:
        key = (mine[(e['cat'], e['sub'])], e['name'])
        # the catalog's own `covers` are assets the project already has (deco sprites checked on
        # tools/art/out/props/existing_deco_check.png; textures, sign templates and things checked in src/)
        old_refs = list(dict.fromkeys(list(EXISTING.get(key, ())) + list(e.get('covers', []))))
        refs = [f'prop:{p}' for p in covers.get(key, [])] + old_refs
        c = {'name': e['name'], 'cat': e['cat'], 'sub': e['sub']}
        if refs:
            c['covers'] = refs
            made = covers.get(key, [])
            notes = []
            if made:
                notes.append('Checked on review pass %d.' % max(REVIEWED[p] for p in made))
            if old_refs:
                notes.append('Existing asset%s: %s.' % ('s' if len(old_refs) > 1 else '', ', '.join(old_refs)))
            c['notes'] = ' '.join(notes)
            claims.append(c)
        elif key in BLOCKED:
            c['blocked'] = BLOCKED[key]
            claims.append(c)
        else:
            todo.append(key)
    CLAIMS.parent.mkdir(parents=True, exist_ok=True)
    CLAIMS.write_text(json.dumps(claims, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    if report:
        done = sum(1 for c in claims if 'covers' in c)
        blocked = sum(1 for c in claims if 'blocked' in c)
        print(f'claims: {done} covered, {blocked} blocked, {len(todo)} still open of {len(entries)}')
    return todo


LICENCE_LINES = {
    'furniture': 'Furniture (desks, tables, chairs, sofas, beds, lockers, cabinets, shelves, counters, benches)',
    'home': 'Home and office props (televisions, computers, kitchen and bathroom fittings, office supplies)',
    'medical': 'Medical and lab props (carts, tables, monitors, lab benches, glassware, containment chambers)',
    'horror': 'Horror and abandoned props (broken furniture, coffins, tombstones, ritual objects, debris)',
    'industrial': 'Industrial props (tanks, pipes, pumps, machinery, cable spools, shelving, containers)',
    'military': 'Military props (cases, tents, field gear, radar, barriers, consoles, bunks)',
    'scifi': 'Sci-fi props (consoles, holograms, pods, energy cells, alien and robotic machinery)',
    'fantasy': 'Fantasy and medieval props (barrels, chests, armour stands, thrones, alchemy, market stalls)',
    'ancient': 'Ancient and Bronze Age props (pottery, tablets, altars, obelisks, tools, looms)',
    'urban': 'Street and urban props (benches, hydrants, booths, barriers, fences, street furniture)',
    'nature': 'Nature props (rocks, logs, stumps, shells, coral, ice, crystals, cave formations)',
    'trees': 'Trees (broadleaf, conifers, palms, tropical, dead, ancient, prehistoric, snowy)',
    'plants': 'Plants (bushes, grasses, ferns, flowers, reeds, cacti, vines, mushrooms, water plants)',
    'vehicles': 'Vehicles and large machinery (cars, trucks, military, construction, trains, boats, aircraft, sci-fi, ancient)',
    'lights': 'Light fixtures (ceiling, wall, desk, flood, street, industrial, sci-fi, torches, candles, fires)',
    'signs': 'Signs (safety, hazard, room and direction signs, street signs, emblems, inscriptions), lettered with this project\'s own pixel fonts',
    'decals': 'Decals (blood, footprints, tyre marks, cracks, scorch marks, stains, graffiti, markings)',
    'loot': 'Loot and collectibles (coins, cash, gold, gems, relics, ammunition, armour, photographs, tapes, fossils, tokens)',
}


def write_licences(packs):
    lines = ['# Props, decorations, plants, vehicles, signs, lights and decals', '']
    for pack in PACK_GROUP:
        if pack in packs:
            how = 'painted in Python' if all(PROPS[p]['paint'] for p in packs[pack]) else 'modelled from Blender primitives and rendered with Cycles'
            if pack in ('signs', 'decals', 'lights', 'nature', 'plants', 'horror') and any(PROPS[p]['paint'] for p in packs[pack]) and not all(PROPS[p]['paint'] for p in packs[pack]):
                how = 'modelled from Blender primitives and rendered with Cycles, or painted in Python'
            lines.append(f'- {LICENCE_LINES[pack]}: `src/assets/builtin/props/props-{pack}/` ({len(packs[pack])} pictures), '
                         f'{how}; made for Simple FPS Maker by its own scripts (tools/art/props.py). MIT.')
    LICENSES.parent.mkdir(parents=True, exist_ok=True)
    LICENSES.write_text('\n'.join(lines) + '\n', encoding='utf-8')


def finish_main(arg):
    chosen = select(arg)
    made = 0
    for pid in chosen:
        spec = PROPS[pid]
        im = spec['build']() if spec['paint'] else finish_render(spec)
        if im is None:
            continue
        if spec['paint']:
            im = pixel_finish(im, spec, 48)
        T = CANVAS * spec['tiles']
        assert im.size == (T * spec['views'], T), (pid, im.size)
        save_png(im, picture_path(spec))
        made += 1
    packs = write_packs()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    touched = {PROPS[p]['pack'] for p in chosen}
    for pack in touched:
        ids = [p for p, s in PROPS.items() if s['pack'] == pack]
        review_sheet(pack, ids, OUT_DIR / f'review_{pack}.png')
    write_licences({k: list(v) for k, v in packs.items()})
    todo = write_claims()
    print(f'FINISHED {made} pictures; packs: ' + ', '.join(f'{k} {len(v)}' for k, v in packs.items()))
    return todo


if __name__ == '__main__':
    if IN_BLENDER:
        blender_main()
    elif len(sys.argv) > 1 and sys.argv[1] == 'finish':
        finish_main(sys.argv[2] if len(sys.argv) > 2 else '')
    elif len(sys.argv) > 1 and sys.argv[1] == 'todo':
        for k in write_claims(False):
            print(k)
    else:
        print(__doc__)
