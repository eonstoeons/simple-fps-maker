"""
Original enemies for Simple FPS Maker: an armed soldier, a hospital zombie, a
fireball-throwing demon, the Skitter and the Warlord (a boss), creatures made
for this project; and the multiplayer player character, an armoured operative.

Each one is built in code from simple shapes (boxes, cylinders, spheres) on a
skeleton of joints, posed for every animation frame, and rendered with Blender.
Walking and standing frames are rendered from five angles (front, front-side,
side, back-side, back); the game mirrors them for the other three directions.
No downloaded models, asset libraries, reference images or AI tools are used.

  blender --background --factory-startup --python tools/art/enemies.py -- <outDir> [soldier,zombie|enemies|players]

tools/art/sprites.py turns the renders into the game's sprite sheets.
"""
import json
import math
import os
import sys

os.environ['SFM_ART_LIB'] = '1'
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Euler, Matrix, Vector  # noqa: E402

import models as M  # noqa: E402  (shape helpers and the rifle; renders nothing on import)

R = math.radians
OUT = M.OUT
ONLY = M.ONLY
PX = int(os.environ.get('SFM_ENEMY_PX', 256))
ANGLES = (0, 45, 90, 135, 180)
ELEV = 9  # degrees the camera looks down
M.scene.cycles.samples = int(os.environ.get('SFM_SAMPLES', 32))
mat, box, cyl, ball, prism, empty = M.mat, M.box, M.cyl, M.ball, M.prism, M.empty


# --------------------------------------------------------------------- rig


class Rig:
    """Joints (empties) with rest positions; a pose sets rotations relative to rest."""

    def __init__(self):
        self.turn = empty('turn')  # spins the whole figure for each view angle
        self.root = empty('root', self.turn)  # tips over in death frames
        self.joints = {}
        self.rest = {}
        self.parts = {}  # optional pieces shown only in some frames
        self.named = {}  # other objects poses refer to (e.g. the rifle)
        self.lengths = {}

    def joint(self, name, parent, loc, rot=(0, 0, 0)):
        e = empty(name, parent, loc, rot)
        self.joints[name] = e
        self.rest[name] = (Vector(loc), Vector(rot))
        return e

    def apply(self, pose):
        for name, e in self.joints.items():
            loc, rot = self.rest[name]
            d = Vector(pose.get(name, (0, 0, 0)))
            e.rotation_euler = Euler([R(a) for a in rot + d], 'XYZ')
            e.location = loc + Vector(pose.get('@' + name, (0, 0, 0)))
        self.root.rotation_euler = Euler([R(a) for a in pose.get('root', (0, 0, 0))], 'XYZ')
        self.root.location = Vector(pose.get('@root', (0, 0, 0)))
        shown = pose.get('show', ())
        for name, ob in self.parts.items():
            for o in [ob, *ob.children_recursive]:
                o.hide_render = name not in shown
        bpy.context.view_layer.update()
        for spec in pose.get('ik', ()):
            self.solve(*spec)

    def where(self, ref):
        """A point given as (object name, local point) in world space."""
        name, p = ref
        if name == 'ground':
            ob = self.turn
        elif name in self.joints:
            ob = self.joints[name]
        else:
            ob = self.named[name]
        return ob.matrix_world @ Vector(p)

    def solve(self, upper, lower, target, pole):
        """Two-joint reach: bend `upper` and `lower` so the limb's end touches `target`."""
        j1, j2 = self.joints[upper], self.joints[lower]
        L1, L2 = self.lengths[upper], self.lengths[lower]
        bpy.context.view_layer.update()
        S = j1.matrix_world.translation.copy()
        T = self.where(target)
        P = S + self.root.matrix_world.to_3x3().normalized() @ Vector(pole)
        d = T - S
        dist = min(max(d.length, 1e-4), (L1 + L2) * 0.999)
        dn = d.normalized()
        cos_a = (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)
        a = math.acos(max(-1.0, min(1.0, cos_a)))
        n = dn.cross(P - S)
        if n.length < 1e-6:
            n = Vector((1, 0, 0))
        n.normalize()
        point(j1, Matrix.Rotation(a, 3, n) @ dn)
        bpy.context.view_layer.update()
        E = j2.matrix_world.translation.copy()
        point(j2, (T - E).normalized())
        bpy.context.view_layer.update()


def point(ob, direction):
    """Turn a joint so its limb (along local -Z) points along `direction` in world space."""
    loc, _, sc = ob.matrix_world.decompose()
    q = (-direction).to_track_quat('Z', 'Y')
    ob.matrix_world = Matrix.Translation(loc) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((*sc, 1))


def limb(parent, length, r_top, r_bot, m, name):
    """A tapered limb hanging from its joint along -Z."""
    return cyl(parent, r_bot, length, (0, 0, -length / 2), m=m, r2=r_top, seg=12, name=name, axis='Z')


def mirror(pose):
    """The same pose with left and right swapped."""
    out = {}
    for k, v in pose.items():
        if k in ('show', 'ik', 'root', '@root'):
            out[k] = v
            continue
        at = k.startswith('@')
        base = k[1:] if at else k
        if base.endswith('R'):
            base = base[:-1] + 'L'
        elif base.endswith('L'):
            base = base[:-1] + 'R'
        key = ('@' if at else '') + base
        out[key] = (-v[0], v[1], v[2]) if at else (v[0], -v[1], -v[2])
    return out


def merge(*poses):
    out = {}
    for p in poses:
        for k, v in p.items():
            if k == 'show':
                out[k] = tuple(out.get(k, ())) + tuple(v)
            elif k == 'ik':
                out[k] = list(out.get(k, [])) + list(v)
            else:
                out[k] = v
    return out


# --------------------------------------------------------------------- humanoids
# Facing -Y (towards the camera at angle 0). The figure's right side is -X.

UPPER, FORE, THIGH, SHIN = 0.3, 0.28, 0.44, 0.42


def humanoid(rig, m, chest=(0.4, 0.23, 0.3), arm_r=0.068, leg_r=0.1):
    j = rig.joint
    hips = j('hips', rig.root, (0, 0, 0.97))
    box(hips, (0.3, 0.18, 0.14), (0, 0, 0), m=m['legs'], bev=0.03, name='pelvis')
    spine = j('spine', hips, (0, 0, 0.06))
    box(spine, (chest[0] * 0.82, chest[1] * 0.9, 0.22), (0, 0, 0.11), m=m['torso'], bev=0.035, name='belly')
    box(spine, chest, (0, 0, 0.36), m=m['torso'], bev=0.045, name='chest')
    neck = j('neck', spine, (0, 0, 0.52))
    cyl(neck, 0.05, 0.09, (0, 0, 0.04), m=m['skin'], seg=12, name='neck', axis='Z')
    head = j('head', neck, (0, 0, 0.08))
    for side, sx in (('R', -1), ('L', 1)):
        sh = j('sh' + side, spine, (sx * (chest[0] / 2 + 0.035), 0, 0.47))
        ball(sh, arm_r * 1.3, (0, 0, -0.01), m=m['torso'], name='shoulder' + side)
        limb(sh, UPPER, arm_r * 1.1, arm_r * 0.9, m['arm'], 'upper' + side)
        el = j('el' + side, sh, (0, 0, -UPPER))
        limb(el, FORE, arm_r * 0.9, arm_r * 0.7, m['forearm'], 'fore' + side)
        hand = j('hand' + side, el, (0, 0, -FORE))
        box(hand, (0.055, 0.085, 0.1), (0, 0, -0.035), m=m['hand'], bev=0.02, name='hand' + side)
        hp = j('hip' + side, hips, (sx * 0.1, 0, -0.04))
        limb(hp, THIGH, leg_r, leg_r * 0.75, m['legs'], 'thigh' + side)
        kn = j('kn' + side, hp, (0, 0, -THIGH))
        limb(kn, SHIN, leg_r * 0.8, leg_r * 0.62, m['shin'], 'shin' + side)
        an = j('an' + side, kn, (0, 0, -SHIN))
        box(an, (0.12, 0.24, 0.08), (0, -0.05, -0.04), m=m['feet'], bev=0.02, name='foot' + side)
        rig.lengths['sh' + side] = UPPER
        rig.lengths['el' + side] = FORE
    return hips, spine, head


def walk(swing=22, knee=38, arm=18, lean=0):
    """Four walking poses: right foot forward, passing, left foot forward, passing."""
    a = {'hipR': (-swing, 0, 0), 'knR': (knee * 0.2, 0, 0), 'hipL': (swing * 0.8, 0, 0), 'knL': (knee, 0, 0),
         'shR': (arm, 0, 0), 'shL': (-arm, 0, 0), 'spine': (-lean, 0, 0)}
    b = {'hipR': (3, 0, 0), 'knR': (4, 0, 0), 'hipL': (-swing * 0.5, 0, 0), 'knL': (knee * 1.3, 0, 0),
         'spine': (-lean, 0, 0)}
    return [a, b, mirror(a), mirror(b)]


def death_humanoid(side=1, extra=None):
    """Hit, knees go, falling sideways, down, still. `side` 1 falls to its left."""
    extra = extra or {}
    f = [
        {'spine': (18, 0, 0), 'head': (25, 0, 0), 'shR': (30, 0, -25), 'shL': (30, 0, 25), 'knR': (15, 0, 0), 'knL': (15, 0, 0)},
        {'spine': (25, 8 * side, 0), 'head': (30, 0, 0), 'hipR': (-55, 0, 0), 'knR': (100, 0, 0), 'hipL': (-40, 0, 0), 'knL': (90, 0, 0),
         'shR': (20, 0, -40), 'shL': (20, 0, 40)},
        {'root': (0, 45 * side, 0), 'spine': (15, 0, 0), 'head': (20, 0, 0), 'hipR': (-35, 0, 0), 'knR': (60, 0, 0), 'hipL': (-20, 0, 0), 'knL': (40, 0, 0),
         'shR': (-40, 0, -60), 'shL': (-30, 0, 70)},
        {'root': (0, 82 * side, 0), 'spine': (8, 0, 0), 'head': (-15, 0, 0), 'hipR': (-15, 0, 0), 'knR': (25, 0, 0), 'knL': (15, 0, 0),
         'shR': (-60, 0, -8), 'shL': (-30, 0, 8), 'elR': (-30, 0, 0), 'show': ('pool',)},
        {'root': (0, 90 * side, 0), 'head': (-20, 0, 0), 'hipR': (-10, 0, 0), 'knR': (15, 0, 0), 'knL': (8, 0, 0),
         'shR': (-72, 0, -4), 'shL': (-40, 0, 4), 'elR': (-35, 0, 0), 'elL': (-10, 0, 0), 'show': ('pool',)},
    ]
    return [merge(p, extra) for p in f]


# --------------------------------------------------------------------- soldier

def build_soldier(rig):
    uni = mat('soldier_uniform', (0.085, 0.1, 0.075), 0.0, 0.9)
    uni_dark = mat('soldier_uniform_dark', (0.06, 0.07, 0.055), 0.0, 0.92)
    vest = mat('soldier_vest', (0.17, 0.155, 0.1), 0.0, 0.8)
    black = mat('soldier_black', (0.025, 0.025, 0.028), 0.0, 0.7)
    helmet = mat('soldier_helmet', (0.1, 0.11, 0.085), 0.1, 0.6)
    lens = mat('soldier_lens', (0.9, 0.12, 0.05), 0.0, 0.2, emit=(1.0, 0.15, 0.05), strength=3.0)
    m = {'legs': uni, 'torso': uni, 'skin': black, 'arm': uni, 'forearm': uni, 'hand': black, 'shin': uni_dark, 'feet': black}
    hips, spine, head = humanoid(rig, m, chest=(0.4, 0.23, 0.3))
    # Vest with pouches.
    box(spine, (0.44, 0.28, 0.34), (0, 0, 0.35), m=vest, bev=0.04, name='vest')
    for x in (-0.11, 0.0, 0.11):
        box(spine, (0.08, 0.05, 0.1), (x, -0.15, 0.26), m=vest, bev=0.015, name=f'pouch{x}')
    box(hips, (0.34, 0.2, 0.05), (0, 0, 0.04), m=black, bev=0.01, name='belt')
    # Helmet, gas mask with red lenses and a filter.
    ball(head, 0.112, (0, 0, 0.1), scale=(0.92, 1.0, 1.1), m=black, name='face')
    ball(head, 0.13, (0, 0.01, 0.16), scale=(1.0, 1.05, 0.78), m=helmet, name='helmet')
    box(head, (0.27, 0.27, 0.03), (0, 0.01, 0.12), m=helmet, bev=0.012, name='brim')
    box(head, (0.13, 0.08, 0.09), (0, -0.09, 0.06), m=black, bev=0.03, name='mask')
    for x in (-0.042, 0.042):
        cyl(head, 0.028, 0.02, (x, -0.11, 0.115), m=lens, seg=14, name=f'lens{x}', axis='Y')
    cyl(head, 0.035, 0.06, (0, -0.15, 0.03), m=M.GUNMETAL(), seg=14, name='filter', axis='Y')
    # The rifle, carried in both hands.
    gun = rig.joint('gun', spine, (-0.07, -0.17, 0.17), (-22, 0, 195))
    rifle = empty('rifle', gun)
    parts = M.build_rifle(rifle)
    rig.named['rifle'] = rifle
    rig.parts['flash'] = M.flash_star(rifle, parts['muzzle'], 0.14)


def soldier_frames():
    hold = {'ik': [('shR', 'elR', ('rifle', (0, -0.03, -0.05)), (-0.35, 0.25, -0.3)),
                   ('shL', 'elL', ('rifle', (0, 0.27, -0.01)), (0.35, 0.1, -0.35))]}
    aim = {'@gun': (-0.05, -0.13, 0.25), 'gun': (22, 0, -15), 'head': (-8, 0, -6), 'spine': (-4, 0, 0)}
    frames = {'idle': hold}
    for k, w in enumerate(walk(swing=24, knee=40, arm=0)):
        frames[f'walk{k}'] = merge(w, hold)
    frames['attack0'] = merge(aim, hold)
    frames['attack1'] = merge(aim, {'@gun': (-0.05, -0.1, 0.26)}, hold, {'show': ('flash',)})
    frames['pain'] = merge({'spine': (14, 0, 0), 'head': (22, 0, 0), 'gun': (-18, 0, 0)}, hold)
    for k, p in enumerate(death_humanoid(side=-1, extra={'gun': (-30, 0, 0)})):
        frames[f'death{k}'] = p
    return frames


# --------------------------------------------------------------------- operative
# The multiplayer player character: an armoured operative. Its armour panels are
# one strongly saturated pure green (hue 120) and nothing else on it is green, so
# the game can recolour the panels per player while keeping their shading.

TEAM_GREEN = (0.006, 0.4, 0.006)


def build_operative(rig):
    team = mat('op_team', TEAM_GREEN, 0.0, 0.5, spec=0.3)
    team_dark = mat('op_team_dark', (0.003, 0.17, 0.003), 0.0, 0.6, spec=0.2)  # the same hue, darker
    suit = mat('op_suit', (0.03, 0.031, 0.036), 0.0, 0.85)
    suit_dark = mat('op_suit_dark', (0.017, 0.017, 0.02), 0.0, 0.9)
    black = mat('op_black', (0.012, 0.012, 0.014), 0.0, 0.55)
    trim = mat('op_trim', (0.1, 0.1, 0.105), 0.7, 0.4)
    webbing = mat('op_webbing', (0.07, 0.06, 0.05), 0.0, 0.9)
    visor = mat('op_visor', (0.9, 0.2, 0.02), 0.0, 0.15, emit=(1.0, 0.22, 0.02), strength=2.4)
    m = {'legs': suit, 'torso': suit, 'skin': suit_dark, 'arm': suit, 'forearm': suit, 'hand': black, 'shin': suit, 'feet': black}
    hips, spine, head = humanoid(rig, m, chest=(0.4, 0.24, 0.3), arm_r=0.066, leg_r=0.1)
    # Chest and back plates, a collar, belt and pouches, a small pack.
    box(spine, (0.44, 0.28, 0.27), (0, 0, 0.385), m=team, bev=0.05, name='plate')
    box(spine, (0.2, 0.06, 0.05), (0, -0.125, 0.3), m=trim, bev=0.012, name='plate_vent')
    box(spine, (0.36, 0.26, 0.14), (0, 0, 0.15), m=suit_dark, bev=0.04, name='abdomen')
    box(spine, (0.46, 0.05, 0.06), (0, -0.13, 0.475), m=webbing, bev=0.015, name='strap_top')
    cyl(spine, 0.085, 0.06, (0, 0, 0.52), m=suit_dark, seg=14, name='collar', axis='Z')
    box(spine, (0.3, 0.13, 0.28), (0, 0.18, 0.32), m=suit_dark, bev=0.035, name='pack')
    box(spine, (0.22, 0.03, 0.1), (0, 0.25, 0.36), m=trim, bev=0.01, name='pack_lid')
    cyl(spine, 0.008, 0.22, (0.1, 0.2, 0.55), m=black, seg=6, name='antenna', axis='Z')
    box(hips, (0.35, 0.21, 0.06), (0, 0, 0.05), m=webbing, bev=0.012, name='belt')
    for x in (-0.12, 0.12):
        box(hips, (0.07, 0.06, 0.08), (x, -0.12, 0.03), m=webbing, bev=0.015, name=f'pouch{x}')
    box(hips, (0.16, 0.06, 0.12), (0, -0.1, -0.04), m=team_dark, bev=0.02, name='groin')
    for side, sx in (('R', -1), ('L', 1)):
        j = rig.joints
        # Shoulder pads, forearm guards, thigh plates, knee pads, shin guards.
        ball(j['sh' + side], 0.1, (sx * 0.015, 0, 0.0), scale=(1.15, 1.05, 0.85), m=team, name='pad' + side)
        box(j['sh' + side], (0.15, 0.15, 0.03), (sx * 0.015, 0, -0.07), m=trim, bev=0.01, name='pad_rim' + side)
        box(j['el' + side], (0.11, 0.1, 0.17), (0, 0, -0.13), m=team, bev=0.03, name='bracer' + side)
        box(j['hip' + side], (0.17, 0.16, 0.26), (0, -0.025, -0.19), m=team, bev=0.04, name='thigh_plate' + side)
        box(j['kn' + side], (0.12, 0.08, 0.1), (0, -0.07, 0.0), m=trim, bev=0.03, name='knee' + side)
        box(j['kn' + side], (0.13, 0.08, 0.24), (0, -0.045, -0.17), m=team, bev=0.03, name='shin_plate' + side)
        box(j['an' + side], (0.14, 0.27, 0.1), (0, -0.05, -0.035), m=black, bev=0.03, name='boot' + side)
        box(j['an' + side], (0.13, 0.12, 0.035), (0, -0.09, -0.075), m=trim, bev=0.01, name='sole' + side)
    # Helmet with an amber visor and a dark jaw guard.
    ball(head, 0.112, (0, 0, 0.1), scale=(0.92, 1.0, 1.08), m=suit_dark, name='face')
    ball(head, 0.135, (0, 0.012, 0.15), scale=(0.98, 1.06, 0.86), m=team, name='helmet')
    box(head, (0.035, 0.25, 0.03), (0, 0.01, 0.262), m=team_dark, bev=0.012, name='crest')
    box(head, (0.2, 0.08, 0.06), (0, -0.095, 0.12), m=black, bev=0.02, name='visor_frame')
    box(head, (0.18, 0.04, 0.05), (0, -0.128, 0.122), m=visor, bev=0.012, name='visor')
    box(head, (0.15, 0.1, 0.07), (0, -0.075, 0.035), m=trim, bev=0.025, name='jaw')
    for sx in (-1, 1):
        cyl(head, 0.03, 0.03, (sx * 0.125, 0.0, 0.11), m=trim, seg=12, name=f'ear{sx}', axis='X')
    # The rifle, carried in both hands.
    gun = rig.joint('gun', spine, (-0.07, -0.18, 0.17), (-22, 0, 195))
    rifle = empty('rifle', gun)
    parts = M.build_rifle(rifle)
    rig.named['rifle'] = rifle
    rig.parts['flash'] = M.flash_star(rifle, parts['muzzle'], 0.1)


def operative_frames():
    hold = {'ik': [('shR', 'elR', ('rifle', (0, -0.03, -0.05)), (-0.35, 0.25, -0.3)),
                   ('shL', 'elL', ('rifle', (0, 0.27, -0.01)), (0.35, 0.1, -0.35))]}
    aim = {'@gun': (-0.05, -0.13, 0.25), 'gun': (22, 0, -12), 'head': (-6, 0, -5), 'spine': (-4, 0, 0), 'hipR': (-8, 0, 0), 'hipL': (6, 0, 0)}
    frames = {'idle': hold}
    for k, w in enumerate(walk(swing=24, knee=40, arm=0)):
        frames[f'walk{k}'] = merge(w, hold)
    frames['attack0'] = merge(aim, hold)
    frames['attack1'] = merge(aim, {'@gun': (-0.05, -0.105, 0.26), 'spine': (-6, 0, 0)}, hold, {'show': ('flash',)})
    frames['pain'] = merge({'spine': (14, 0, 0), 'head': (22, 0, 0), 'gun': (-18, 0, 0)}, hold)
    for k, p in enumerate(death_humanoid(side=-1, extra={'gun': (-30, 0, 0)})):
        frames[f'death{k}'] = p
    return frames


# --------------------------------------------------------------------- zombie

def build_zombie(rig):
    skin = mat('zombie_skin', (0.32, 0.36, 0.26), 0.0, 0.75)
    skin_dark = mat('zombie_skin_dark', (0.2, 0.22, 0.15), 0.0, 0.8)
    gown = mat('zombie_gown', (0.42, 0.5, 0.55), 0.0, 0.85)
    stain = mat('zombie_stain', (0.22, 0.06, 0.04), 0.0, 0.6)
    socket = mat('zombie_socket', (0.03, 0.02, 0.02), 0.0, 0.9)
    eye = mat('zombie_eye', (0.8, 0.8, 0.55), 0.0, 0.3, emit=(0.9, 0.85, 0.5), strength=1.2)
    m = {'legs': skin, 'torso': gown, 'skin': skin, 'arm': skin, 'forearm': skin, 'hand': skin_dark, 'shin': skin, 'feet': skin_dark}
    hips, spine, head = humanoid(rig, m, chest=(0.38, 0.22, 0.3), arm_r=0.06, leg_r=0.085)
    # A hospital gown down to the thighs, flaring a little, with short sleeves and stains.
    gown_ob = cyl(spine, 0.27, 0.86, (0, 0.005, 0.12), m=gown, r2=0.22, seg=20, name='gown', axis='Z')
    gown_ob.scale = (1.0, 0.68, 1.0)
    for x, z, s in ((-0.08, 0.3, 0.09), (0.1, 0.05, 0.12), (-0.05, -0.18, 0.08), (0.12, 0.38, 0.05)):
        box(spine, (s, 0.01, s * 0.8), (x, -0.165 + abs(x) * 0.25, z), m=stain, bev=0.004, name=f'stain{x}{z}')
    for side in ('R', 'L'):
        cyl(rig.joints['sh' + side], 0.08, 0.14, (0, 0, -0.05), m=gown, seg=12, name='sleeve' + side, axis='Z')
    # Head: bald, sunken eyes, open mouth.
    ball(head, 0.11, (0, 0, 0.1), scale=(0.9, 1.0, 1.15), m=skin, name='skull')
    for x in (-0.04, 0.04):
        ball(head, 0.026, (x, -0.085, 0.12), m=socket, name=f'socket{x}')
        ball(head, 0.009, (x, -0.105, 0.12), m=eye, name=f'eye{x}')
    box(head, (0.06, 0.04, 0.04), (0, -0.09, 0.04), m=socket, bev=0.012, name='mouth')
    for x, z in ((-0.06, 0.18), (0.05, 0.2), (0.0, 0.21)):
        ball(head, 0.025, (x, 0.02, z), m=skin_dark, name=f'patch{x}')


def zombie_frames():
    reach = {'shR': (-80, 0, 8), 'shL': (-78, 0, -8), 'elR': (-12, 0, 0), 'elL': (-8, 0, 0), 'head': (8, 14, 0)}
    frames = {'idle': merge(reach, {'spine': (-8, 0, 0), 'shR': (-70, 0, 8)})}
    for k, w in enumerate(walk(swing=16, knee=30, arm=0, lean=12)):
        bob = {'shR': (-82 + 6 * math.sin(k * math.pi / 2), 0, 8), 'shL': (-76 - 6 * math.sin(k * math.pi / 2), 0, -8)}
        frames[f'walk{k}'] = merge(reach, w, bob)
    frames['attack0'] = merge(reach, {'shR': (-165, 0, 10), 'shL': (-160, 0, -10), 'elR': (-25, 0, 0), 'elL': (-25, 0, 0), 'spine': (6, 0, 0), 'head': (-10, 0, 0)})
    frames['attack1'] = merge(reach, {'shR': (-60, 0, 14), 'shL': (-55, 0, -14), 'elR': (-15, 0, 0), 'elL': (-15, 0, 0), 'spine': (-22, 0, 0)})
    frames['attack2'] = merge(reach, {'shR': (-20, 0, 18), 'shL': (-18, 0, -18), 'elR': (-5, 0, 0), 'elL': (-5, 0, 0), 'spine': (-26, 0, 0)})
    frames['pain'] = merge(reach, {'spine': (14, 0, 0), 'head': (25, -10, 0), 'shR': (-40, 0, -20), 'shL': (-35, 0, 20)})
    for k, p in enumerate(death_humanoid(side=1)):
        frames[f'death{k}'] = p
    return frames


# --------------------------------------------------------------------- demon

def build_demon(rig):
    skin = mat('demon_skin', (0.3, 0.06, 0.035), 0.0, 0.55)
    dark = mat('demon_dark', (0.11, 0.025, 0.02), 0.0, 0.6)
    bone = mat('demon_horn', (0.55, 0.48, 0.36), 0.0, 0.45)
    hide = mat('demon_hide', (0.08, 0.05, 0.04), 0.0, 0.8)
    eye = mat('demon_eye', (1.0, 0.75, 0.1), 0.0, 0.2, emit=(1.0, 0.7, 0.1), strength=7.0)
    fire = mat('demon_fire', (1.0, 0.5, 0.1), 0.0, 0.5, emit=(1.0, 0.45, 0.08), strength=9.0)
    fire_core = mat('demon_fire_core', (1.0, 0.9, 0.5), 0.0, 0.5, emit=(1.0, 0.9, 0.5), strength=14.0)
    rig.root.scale = (1.15, 1.15, 1.15)
    m = {'legs': skin, 'torso': skin, 'skin': skin, 'arm': skin, 'forearm': dark, 'hand': dark, 'shin': dark, 'feet': hide}
    hips, spine, head = humanoid(rig, m, chest=(0.5, 0.27, 0.34), arm_r=0.08, leg_r=0.11)
    box(hips, (0.34, 0.22, 0.2), (0, 0, -0.04), m=hide, bev=0.03, name='loincloth')
    for k, z in enumerate((0.18, 0.32, 0.46)):
        cyl(spine, 0.035, 0.09, (0, 0.13, z), rot=(-50, 0, 0), m=bone, r2=0.004, seg=10, name=f'spike{k}', axis='Z')
    # Muscle bumps on the chest.
    for x in (-0.1, 0.1):
        ball(spine, 0.1, (x, -0.1, 0.4), scale=(1.0, 0.45, 0.8), m=skin, name=f'pec{x}')
    # Head: heavy brow, glowing eyes, jaw, two curved horns.
    ball(head, 0.12, (0, 0, 0.1), scale=(1.0, 1.0, 1.05), m=skin, name='skull')
    box(head, (0.2, 0.08, 0.04), (0, -0.08, 0.15), m=dark, bev=0.015, name='brow')
    for x in (-0.045, 0.045):
        ball(head, 0.018, (x, -0.11, 0.12), m=eye, name=f'eye{x}')
    box(head, (0.14, 0.09, 0.06), (0, -0.07, 0.02), m=dark, bev=0.02, name='jaw')
    box(head, (0.08, 0.01, 0.02), (0, -0.117, 0.04), m=fire, bev=0.004, name='mouth_glow')
    for sx in (-1, 1):
        h1 = empty('horn', head, (sx * 0.085, 0.0, 0.18), (-15, sx * -55, 0))
        cyl(h1, 0.045, 0.16, (0, 0, 0.08), m=bone, r2=0.03, seg=10, name='horn_a', axis='Z')
        h2 = empty('horn2', h1, (0, 0, 0.16), (0, sx * 55, 0))
        cyl(h2, 0.03, 0.16, (0, 0, 0.08), m=bone, r2=0.004, seg=10, name='horn_b', axis='Z')
    for side in ('R', 'L'):
        hand = rig.joints['hand' + side]
        for k, x in enumerate((-0.022, 0.0, 0.022)):
            cyl(hand, 0.012, 0.06, (x, -0.025, -0.1), rot=(20, 0, 0), m=bone, r2=0.002, seg=8, name=f'claw{side}{k}', axis='Z')
    ball_root = empty('fireball', rig.joints['handR'], (0, -0.05, -0.13))
    ball(ball_root, 0.085, (0, 0, 0), m=fire, name='fire_outer')
    ball(ball_root, 0.05, (0, -0.02, 0), m=fire_core, name='fire_core')
    rig.parts['fireball'] = ball_root


def demon_frames():
    stance = {'hipR': (-4, 0, -6), 'hipL': (-4, 0, 6), 'knR': (8, 0, 0), 'knL': (8, 0, 0), 'shR': (5, 0, -12), 'shL': (5, 0, 12),
              'elR': (-25, 0, 0), 'elL': (-25, 0, 0), 'spine': (-6, 0, 0)}
    frames = {'idle': stance}
    for k, w in enumerate(walk(swing=22, knee=40, arm=26, lean=8)):
        frames[f'walk{k}'] = merge(stance, w, {'elR': (-30, 0, 0), 'elL': (-30, 0, 0), 'spine': (-8, 6 * (1 - k % 2) * (1 if k < 2 else -1), 0)})
    frames['attack0'] = merge(stance, {'shR': (40, 0, -20), 'elR': (-115, 0, 0), 'spine': (-4, 18, 0), 'head': (-5, 0, 0), 'show': ('fireball',)})
    frames['attack1'] = merge(stance, {'shR': (-105, 0, 10), 'elR': (-15, 0, 0), 'spine': (-14, -16, 0), 'shL': (20, 0, 20)})
    frames['attack2'] = merge(stance, {'shR': (-65, 0, 10), 'elR': (-20, 0, 0), 'spine': (-10, -8, 0)})
    frames['pain'] = merge(stance, {'spine': (16, 0, 0), 'head': (28, 0, 0), 'shR': (20, 0, -45), 'shL': (20, 0, 45)})
    roar = {'head': (-35, 0, 0), 'shR': (-150, 0, -20), 'shL': (-150, 0, 20)}
    deaths = death_humanoid(side=-1)
    deaths[0] = merge(deaths[0], roar)
    for k, p in enumerate(deaths):
        frames[f'death{k}'] = p
    return frames


# --------------------------------------------------------------------- skitter
# Our own creature: a pale, low, six-legged thing with a split jaw and a cluster
# of red eyes. Fast and fragile; it leaps at the player.

LEG_UP, LEG_DOWN = 0.36, 0.5
LEGS = [(side, sx, i, y) for side, sx in (('R', -1), ('L', 1)) for i, y in enumerate((-0.12, 0.02, 0.16))]


def build_skitter(rig):
    flesh = mat('skitter_flesh', (0.5, 0.38, 0.35), 0.0, 0.5)
    shell = mat('skitter_shell', (0.16, 0.09, 0.08), 0.1, 0.35)
    leg_m = mat('skitter_leg', (0.1, 0.065, 0.055), 0.0, 0.5)
    eye = mat('skitter_eye', (1.0, 0.05, 0.03), 0.0, 0.2, emit=(1.0, 0.06, 0.03), strength=8.0)
    j = rig.joint
    body = j('body', rig.root, (0, 0, 0.44))
    ball(body, 0.2, (0, 0.24, 0.02), scale=(1.0, 1.45, 0.72), m=flesh, name='abdomen')
    for k, y in enumerate((0.12, 0.26, 0.4)):
        ball(body, 0.13 - k * 0.025, (0, y, 0.13 - k * 0.02), scale=(1.1, 0.6, 0.45), m=shell, name=f'plate{k}')
    ball(body, 0.14, (0, -0.04, 0.0), scale=(1.05, 1.15, 0.75), m=flesh, name='thorax')
    ball(body, 0.1, (0, -0.04, 0.07), scale=(1.1, 1.0, 0.5), m=shell, name='thorax_plate')
    head = j('head', body, (0, -0.19, 0.0))
    ball(head, 0.1, (0, -0.06, 0.0), scale=(1.15, 1.1, 0.8), m=flesh, name='head')
    for x, z in ((-0.035, 0.045), (0.035, 0.045), (-0.065, 0.02), (0.065, 0.02), (-0.02, 0.07), (0.02, 0.07)):
        ball(head, 0.014, (x, -0.15, z), m=eye, name=f'eye{x}{z}')
    for side, sx in (('R', -1), ('L', 1)):
        jaw = j('jaw' + side, head, (sx * 0.045, -0.13, -0.03))
        cyl(jaw, 0.022, 0.13, (0, -0.06, -0.01), rot=(0, 0, sx * -12), m=shell, r2=0.003, seg=10, name='mandible' + side, axis='Y')
    for side, sx, i, y in LEGS:
        name = f'leg{side}{i}'
        up = j(name, body, (sx * 0.1, y, 0.0))
        limb(up, LEG_UP, 0.03, 0.022, leg_m, name + '_up')
        kn = j('knee' + name[3:], up, (0, 0, -LEG_UP))
        ball(kn, 0.026, (0, 0, 0), m=leg_m, name=name + '_knee')
        limb(kn, LEG_DOWN, 0.022, 0.006, leg_m, name + '_down')
        rig.lengths[name] = LEG_UP
        rig.lengths['knee' + name[3:]] = LEG_DOWN


def legs_ik(feet, ref='ground', lift=None, pole_z=0.6):
    """IK for all six legs: feet[(side, i)] = (x, y, z) in `ref` space."""
    out = []
    for side, sx, i, y in LEGS:
        name = f'leg{side}{i}'
        out.append((name, 'knee' + name[3:], (ref, feet[(side, i)]), (sx * 0.35, 0.0, pole_z)))
    return out


def skitter_feet(dy=None, dz=None, spread=1.0):
    feet = {}
    for side, sx, i, y in LEGS:
        k = (side, i)
        feet[k] = (sx * 0.56 * spread, y * 2.3 - 0.04 + (dy or {}).get(k, 0), (dz or {}).get(k, 0))
    return feet


def skitter_frames():
    A = [('L', 0), ('R', 1), ('L', 2)]
    B = [('R', 0), ('L', 1), ('R', 2)]
    frames = {'idle': {'ik': legs_ik(skitter_feet()), 'head': (6, 0, 0)}}
    steps = [(-0.09, 0.07, 0.09, 0.0), (0.0, 0.0, 0.0, 0.05), (0.09, 0.0, -0.09, 0.07), (0.0, 0.05, 0.0, 0.0)]
    for k, (ya, za, yb, zb) in enumerate(steps):
        dy = {**{l: ya for l in A}, **{l: yb for l in B}}
        dz = {**{l: za for l in A}, **{l: zb for l in B}}
        frames[f'walk{k}'] = {'ik': legs_ik(skitter_feet(dy, dz)), '@body': (0, 0, 0.015 * (k % 2)), 'head': (4, 0, 6 * (1 - k % 2) * (1 if k < 2 else -1))}
    frames['attack0'] = {'body': (-24, 0, 0), '@body': (0, 0.04, 0.1), 'head': (-12, 0, 0), 'jawR': (0, 0, 35), 'jawL': (0, 0, -35),
                         'ik': legs_ik(skitter_feet(spread=1.08))}
    frames['attack1'] = {'body': (6, 0, 0), '@body': (0, -0.16, -0.04), 'head': (10, 0, 0), 'jawR': (0, 0, -8), 'jawL': (0, 0, 8),
                         'ik': legs_ik(skitter_feet({l: -0.08 for l in A + B}))}
    frames['pain'] = {'@body': (0, 0.03, -0.07), 'body': (8, 0, 6), 'jawR': (0, 0, 30), 'jawL': (0, 0, -30), 'ik': legs_ik(skitter_feet(spread=1.18))}
    flat = {}
    curl = {}
    for side, sx, i, y in LEGS:
        flat[(side, i)] = (sx * 0.7, y * 2.6 - 0.04, 0.0)
        curl[(side, i)] = (sx * 0.3, y * 1.4, 0.0)
    frames['death0'] = {'@body': (0, 0, -0.06), 'body': (12, 0, 0), 'jawR': (0, 0, 40), 'jawL': (0, 0, -40), 'head': (-25, 0, 0),
                        'ik': legs_ik(skitter_feet(spread=1.25))}
    frames['death1'] = {'@body': (0, 0, -0.2), 'body': (6, 0, 8), 'jawR': (0, 0, 30), 'jawL': (0, 0, -30), 'head': (15, 0, 0),
                        'ik': legs_ik(flat, pole_z=0.35)}
    frames['death2'] = {'@body': (0, 0, -0.3), 'body': (0, 0, 10), 'head': (25, 0, 0), 'ik': legs_ik(flat, pole_z=0.25)}
    frames['death3'] = {'@body': (0, 0, -0.32), 'body': (0, 4, 10), 'head': (30, 0, 0), 'ik': legs_ik(curl, pole_z=0.3), 'show': ('pool',)}
    frames['death4'] = {'@body': (0, 0, -0.33), 'body': (0, 6, 10), 'head': (32, 0, 0), 'ik': legs_ik(curl, pole_z=0.28), 'show': ('pool',)}
    return frames


# --------------------------------------------------------------------- warlord (boss)
# Our own boss: a hulking armoured brute with a cannon for a right arm, small
# horned head, glowing vents. Fires volleys of rockets; stamps up close.

def build_boss(rig):
    plate = mat('boss_plate', (0.17, 0.16, 0.15), 0.75, 0.38)
    plate_dark = mat('boss_plate_dark', (0.055, 0.05, 0.05), 0.6, 0.5)
    skin = mat('boss_skin', (0.34, 0.13, 0.08), 0.0, 0.6)
    muscle = mat('boss_muscle', (0.24, 0.08, 0.05), 0.0, 0.62)
    bone = mat('boss_horn', (0.62, 0.56, 0.45), 0.0, 0.45)
    eye = mat('boss_eye', (1.0, 0.3, 0.05), 0.0, 0.2, emit=(1.0, 0.25, 0.05), strength=8.0)
    vent = mat('boss_vent', (1.0, 0.4, 0.05), 0.0, 0.4, emit=(1.0, 0.45, 0.08), strength=5.0)
    m = {'legs': plate_dark, 'torso': skin, 'skin': skin, 'arm': muscle, 'forearm': plate, 'hand': plate_dark, 'shin': plate, 'feet': plate_dark}
    hips, spine, head = humanoid(rig, m, chest=(0.62, 0.34, 0.42), arm_r=0.1, leg_r=0.15)
    # Armour: breastplate with a glowing grille, belly plates, a heavy belt.
    box(spine, (0.68, 0.4, 0.3), (0, -0.02, 0.4), m=plate, bev=0.05, name='breastplate')
    for k in range(3):
        box(spine, (0.26, 0.014, 0.022), (0, -0.226, 0.34 + k * 0.045), m=vent, bev=0.004, name=f'grille{k}')
    for k, z in enumerate((0.1, 0.2)):
        box(spine, (0.5 - k * 0.04, 0.32, 0.08), (0, -0.01, z), m=plate_dark, bev=0.03, name=f'belly_plate{k}')
    box(hips, (0.46, 0.3, 0.12), (0, 0, 0.03), m=plate_dark, bev=0.03, name='belt')
    box(hips, (0.14, 0.04, 0.09), (0, -0.16, 0.03), m=bone, bev=0.02, name='buckle')
    # Exhaust stacks on the back, glowing at the top.
    for x in (-0.15, 0.15):
        cyl(spine, 0.055, 0.34, (x, 0.22, 0.5), m=plate_dark, seg=14, axis='Z', name=f'stack{x}')
        cyl(spine, 0.045, 0.02, (x, 0.22, 0.675), m=vent, seg=14, axis='Z', name=f'stack_glow{x}')
    # Huge shoulder pads with spikes.
    for side, sx in (('R', -1), ('L', 1)):
        sh = rig.joints['sh' + side]
        ball(sh, 0.19, (sx * 0.03, 0, 0.03), scale=(1.1, 1.0, 0.75), m=plate, name='pad' + side)
        for k in range(3):
            cyl(sh, 0.035, 0.14, (sx * (0.02 + k * 0.06), 0.0, 0.17), rot=(0, sx * -20, 0), m=bone, r2=0.003, seg=10, axis='Z', name=f'spike{side}{k}')
    # A small head sunk between the shoulders: horns, glowing eyes, a steel jaw.
    ball(head, 0.13, (0, 0, 0.09), scale=(1.0, 1.0, 1.0), m=skin, name='skull')
    box(head, (0.22, 0.1, 0.05), (0, -0.08, 0.13), m=plate_dark, bev=0.02, name='brow')
    for x in (-0.05, 0.05):
        ball(head, 0.022, (x, -0.12, 0.1), m=eye, name=f'eye{x}')
    box(head, (0.18, 0.12, 0.08), (0, -0.07, 0.0), m=plate, bev=0.025, name='jaw')
    for sx in (-1, 1):
        h1 = empty('horn', head, (sx * 0.1, 0.0, 0.15), (-25, sx * -70, 0))
        cyl(h1, 0.055, 0.2, (0, 0, 0.1), m=bone, r2=0.035, seg=10, name='horn_a', axis='Z')
        h2 = empty('horn2', h1, (0, 0, 0.2), (40, sx * 40, 0))
        cyl(h2, 0.035, 0.18, (0, 0, 0.09), m=bone, r2=0.004, seg=10, name='horn_b', axis='Z')
    # The cannon arm: a thick barrel along the right forearm, with glowing bands and a muzzle.
    el = rig.joints['elR']
    cyl(el, 0.12, 0.5, (0, 0, -0.26), m=plate, seg=18, axis='Z', name='cannon')
    for k in range(3):
        cyl(el, 0.126, 0.025, (0, 0, -0.1 - k * 0.12), m=vent if k == 1 else plate_dark, seg=18, axis='Z', name=f'cannon_band{k}')
    cyl(el, 0.09, 0.08, (0, 0, -0.53), m=plate_dark, seg=18, axis='Z', name='muzzle')
    cyl(el, 0.06, 0.01, (0, 0, -0.575), m=mat('boss_bore', (0.01, 0.01, 0.01), 0, 0.9), seg=18, axis='Z', name='bore')
    rig.parts['flash'] = M.flash_star(el, (0, 0, -0.6), 0.3, rot=(-90, 0, 0))
    # The left hand: three heavy claws.
    hand = rig.joints['handL']
    for k, x in enumerate((-0.03, 0.0, 0.03)):
        cyl(hand, 0.016, 0.1, (x, -0.03, -0.12), rot=(25, 0, 0), m=bone, r2=0.003, seg=8, name=f'claw{k}', axis='Z')


def boss_frames():
    stance = {'hipR': (-4, 0, -8), 'hipL': (-4, 0, 8), 'knR': (10, 0, 0), 'knL': (10, 0, 0), 'shR': (-25, 0, -12), 'elR': (-35, 0, 0),
              'shL': (5, 0, 16), 'elL': (-25, 0, 0), 'spine': (-6, 0, 0)}
    frames = {'idle': stance}
    for k, w in enumerate(walk(swing=20, knee=36, arm=14, lean=6)):
        frames[f'walk{k}'] = merge(stance, w, {'shR': (-25 + (6 if k == 0 else -6 if k == 2 else 0), 0, -12), 'elR': (-35, 0, 0)})
    aim = {'shR': (-82, 0, -4), 'elR': (-6, 0, 0), 'spine': (-4, 12, 0), 'head': (-6, 0, 0)}
    frames['attack0'] = merge(stance, aim)
    frames['attack1'] = merge(stance, aim, {'shR': (-72, 0, -4), 'spine': (4, 12, 0), 'show': ('flash',)})
    frames['attack2'] = merge(stance, {'hipL': (-65, 0, 6), 'knL': (75, 0, 0), 'spine': (-12, 0, 0), 'shL': (-35, 0, 30), 'shR': (-10, 0, -30)})
    frames['attack3'] = merge(stance, {'hipL': (-12, 0, 6), 'knL': (18, 0, 0), 'knR': (25, 0, 0), 'hipR': (-15, 0, -8), 'spine': (12, 0, 0),
                                       'shL': (20, 0, 40), 'shR': (5, 0, -40), '@root': (0, 0, -0.05)})
    frames['pain'] = merge(stance, {'spine': (14, 0, 0), 'head': (25, 0, 0), 'shL': (20, 0, 45), 'shR': (10, 0, -40)})
    roar = {'head': (-35, 0, 0), 'shR': (-140, 0, -20), 'shL': (-150, 0, 20)}
    deaths = death_humanoid(side=1)
    deaths[0] = merge(deaths[0], roar)
    for k, p in enumerate(deaths):
        frames[f'death{k}'] = p
    return frames


# --------------------------------------------------------------------- the five

ENEMIES = {
    # id: builder, frames, standing height in map units, canvas size in map units, pool colour
    'soldier': (build_soldier, soldier_frames, 0.8, 1.0, (0.16, 0.01, 0.01)),
    'zombie': (build_zombie, zombie_frames, 0.78, 1.0, (0.12, 0.02, 0.01)),
    'demon': (build_demon, demon_frames, 0.98, 1.25, (0.14, 0.01, 0.01)),
    'skitter': (build_skitter, skitter_frames, 0.36, 1.0, (0.16, 0.17, 0.03)),
    'boss': (build_boss, boss_frames, 1.62, 2.0, (0.16, 0.01, 0.01)),
}
# Enemies drawn from bigger pictures (tiles x tiles game textures per frame), so a big one stays sharp.
TILES = {'boss': 2}
# Multiplayer player characters: the same kind of sheet, kept apart from the enemies
# (src/assets/builtin/players). Their attack frames are seen from all five angles too.
PLAYERS = {
    'operative': (build_operative, operative_frames, 0.8, 1.0, (0.16, 0.01, 0.01)),
}


def lights():
    def area(name, loc, power, size, color=(1, 1, 1)):
        light = bpy.data.lights.new(name, 'AREA')
        light.energy = power
        light.size = size
        light.color = color
        ob = bpy.data.objects.new(name, light)
        M.COLL.objects.link(ob)
        ob.location = loc
        ob.rotation_euler = (Vector((0, 0, 0.8)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    area('key', (-2.6, -3.4, 3.6), 340, 2.5, (1.0, 0.95, 0.88))
    area('fill', (3.2, -2.0, 1.6), 70, 3.0, (0.8, 0.86, 1.0))
    area('rim', (1.2, 3.6, 2.8), 220, 2.0)


DEATH_ELEV = {'death2': 20, 'death3': 38, 'death4': 38}


def camera(ortho, elev=ELEV):
    cam = bpy.data.cameras.new('enemy')
    cam.type = 'ORTHO'
    cam.ortho_scale = ortho
    ob = bpy.data.objects.new('enemy', cam)
    M.COLL.objects.link(ob)
    e = R(elev)
    # Seen from higher up, the ground in front of the spot shows: leave room for it.
    margin = ortho * (1.5 + 7 * math.sin(e) * (elev > ELEV)) / 64
    target = Vector((0, 0, (ortho / 2 - margin) / math.cos(e)))
    look = Vector((0, math.cos(e), -math.sin(e)))
    ob.location = target - look * 10
    ob.rotation_euler = look.to_track_quat('-Z', 'Y').to_euler()
    M.scene.camera = ob
    return ob


def meshes(rig):
    return [o for o in rig.turn.children_recursive if o.type == 'MESH' and not o.hide_render]


def snap(rig):
    """Stand the figure on the ground: its lowest visible point at height 0."""
    bpy.context.view_layer.update()
    low = min((o.matrix_world @ Vector(c)).z for o in meshes(rig) for c in o.bound_box)
    rig.turn.location.z -= low
    bpy.context.view_layer.update()


def render_enemy(eid):
    player = eid in PLAYERS
    build, frames_fn, height_units, size_units, pool_color = PLAYERS[eid] if player else ENEMIES[eid]
    M.clear_scene()
    lights()
    rig = Rig()
    build(rig)
    pool = empty('pool')
    cyl(pool, 0.36, 0.004, (0, 0, 0.002), m=mat(f'pool_{eid}', pool_color, 0.0, 0.15), seg=24, name='pool_disc', axis='Z')
    pool.scale = (1.2, 0.6, 1)
    frames = frames_fn()
    # Scale: measure the standing figure, then size the camera so it is `height_units` tall.
    rig.apply(frames['idle'])
    snap(rig)
    pts = [(o.matrix_world @ Vector(c)).z for o in meshes(rig) for c in o.bound_box]
    ortho = size_units * (max(pts) - min(pts)) / height_units
    cams = {}
    M.scene.render.resolution_x = PX * TILES.get(eid, 1)
    M.scene.render.resolution_y = PX * TILES.get(eid, 1)
    names = []
    only_frames = os.environ.get('SFM_ENEMY_FRAMES')  # for quick test renders
    for fname, pose in frames.items():
        if only_frames and fname not in only_frames.split(','):
            continue
        turning = fname == 'idle' or fname.startswith('walk') or (player and fname.startswith('attack'))
        for k, angle in enumerate(ANGLES if turning else (0,)):
            rig.turn.location = (0, 0, 0)
            rig.turn.rotation_euler = Euler((0, 0, R(angle)), 'XYZ')
            rig.apply(pose)
            snap(rig)
            elev = DEATH_ELEV.get(fname, ELEV)
            if elev not in cams:
                cams[elev] = camera(ortho, elev)
            M.scene.camera = cams[elev]
            if fname.startswith('death'):
                # A fallen body lies centred on the spot where the enemy stood.
                xs = [(o.matrix_world @ Vector(c)).x for o in meshes(rig) for c in o.bound_box]
                rig.turn.location.x -= (min(xs) + max(xs)) / 2
                bpy.context.view_layer.update()
            show_pool = 'pool' in pose.get('show', ())
            for o in [pool, *pool.children_recursive]:
                o.hide_render = not show_pool
            if show_pool:
                chest = rig.joints.get('spine') or rig.joints.get('body')
                c = chest.matrix_world.translation
                pool.location = (c.x, c.y, 0)
            name = f'{fname}_r{k}' if turning else fname
            M.render(os.path.join(OUT, f"{'player' if player else 'enemy'}_{eid}_{name}.png"))
            names.append(name)
    return {'height': height_units, 'size': size_units, 'frames': names, 'tiles': TILES.get(eid, 1)}


def main():
    # ONLY lists enemy or player ids; 'enemies' means every enemy, 'players' every player character.
    for table, group in ((ENEMIES, 'enemies'), (PLAYERS, 'players')):
        meta_path = os.path.join(OUT, f'{group}.json')
        meta = {}
        if os.path.exists(meta_path):
            with open(meta_path) as f:
                meta = json.load(f)
        for eid in table:
            if ONLY and eid not in ONLY and group not in ONLY:
                continue
            meta[eid] = render_enemy(eid)
            with open(meta_path, 'w') as f:
                json.dump(meta, f, indent=1)
    print('ENEMIES DONE', OUT)


main()
