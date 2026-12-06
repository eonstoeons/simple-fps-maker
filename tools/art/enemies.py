"""
Original enemies for Simple FPS Maker: an armed soldier, a hospital zombie, a
fireball-throwing demon, the Skitter and the Warlord (a boss), the Stalker (a tall
alien with an energy emitter), a heavy gunner, the Hellhound and the Bloater,
creatures made for this project; and the multiplayer player character, an
armoured operative.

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
import random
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
        for name, spec in pose.get('legs', {}).items():
            self.leg(name, *spec)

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

    def leg(self, name, paw, curl=0.0, fold=0.0):
        """
        A three-part animal leg (leg<name>, knee<name>, wrist<name>, then the paw) set so the
        paw rests at `paw` (ground space). The wrist (front legs) or hock (hind legs) sits
        above and a little behind the paw, folded further back by `fold` degrees; the paw
        stays level, or tips its toes down by `curl` degrees.
        """
        wr, pw = self.joints['wrist' + name], self.joints['paw' + name]
        front = name[0] == 'F'
        sx = -1 if name[1] == 'R' else 1
        a = R((12 if front else 20) + fold)
        hock = Vector(paw) + Vector((0, math.sin(a), math.cos(a))) * self.lengths['wrist' + name]
        self.solve('leg' + name, 'knee' + name, ('ground', tuple(hock)), (sx * 0.1, 0.5 if front else -0.5, 0))
        T = self.where(('ground', paw))
        point(wr, (T - wr.matrix_world.translation).normalized())
        bpy.context.view_layer.update()
        loc, _, sc = pw.matrix_world.decompose()
        q = self.turn.matrix_world.to_quaternion() @ Euler((R(curl), 0, 0)).to_quaternion()
        pw.matrix_world = Matrix.Translation(loc) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((*sc, 1))
        bpy.context.view_layer.update()
        miss = (pw.matrix_world.translation - T).length
        if miss > 0.005:
            print(f'WARNING leg {name} misses its spot by {miss:.3f} in {getattr(self, "label", "?")}')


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


def humanoid(rig, m, chest=(0.4, 0.23, 0.3), arm_r=0.068, leg_r=0.1, hip_w=0.1):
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
        hp = j('hip' + side, hips, (sx * hip_w, 0, -0.04))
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


# --------------------------------------------------------------------- helpers for the 0.9 enemies


def add(*poses):
    """Poses added together: joint angles and offsets sum; shown parts, IK and legs collect."""
    out = {}
    for p in poses:
        for k, v in p.items():
            if k == 'show':
                out[k] = tuple(out.get(k, ())) + tuple(v)
            elif k == 'ik':
                out[k] = list(out.get(k, [])) + list(v)
            elif k == 'legs':
                out[k] = {**out.get(k, {}), **v}
            elif k in out:
                out[k] = tuple(a + b for a, b in zip(out[k], v))
            else:
                out[k] = tuple(v)
    return out


def star(n, size, inner=0.38):
    pts = []
    for i in range(n * 2):
        a = i / (n * 2) * math.tau
        rr = size if i % 2 == 0 else size * inner
        pts.append((math.cos(a) * rr, math.sin(a) * rr))
    return pts


def energy_flash(parent, loc, size, rot=(0, 0, 0), name='zap'):
    """A burst of cyan-green energy pointing along +Y, like the muzzle flashes, with a star facing forwards too."""
    outer = mat('zap_outer', (0.04, 0.25, 0.17), 0.0, 1.0, emit=(0.2, 1.0, 0.68), strength=1.6)
    core = mat('zap_core', (0.3, 0.4, 0.38), 0.0, 1.0, emit=(0.75, 1.0, 0.9), strength=2.6)
    root = empty(name, parent, loc, rot)
    for k in range(3):
        prof = [(y * 0.9 + size * 0.55, z) for y, z in star(7, size)]
        prism(root, prof, 0.002, (0, 0, 0), (0, k * 60, 0), outer, bev=0, name=f'{name}_blade{k}')
    prism(root, star(8, size * 0.85, 0.32), 0.002, (0, size * 0.25, 0), (0, 0, 90), outer, bev=0, name=f'{name}_face')
    cyl(root, size * 0.32, size * 1.4, (0, size * 0.6, 0), m=core, r2=size * 0.05, name=f'{name}_core')
    ball(root, size * 0.4, (0, size * 0.1, 0), m=core, name=f'{name}_ball')
    return root


def blob(parent, r, loc, scale=(1, 1, 1), rot=(0, 0, 0), m=None, name='blob'):
    """A ball turned by `rot` (ball() alone cannot turn)."""
    e = empty(name + '_at', parent, loc, rot)
    return ball(e, r, (0, 0, 0), scale=scale, m=m, name=name)


def on_ellipsoid(c, r, d):
    """The point on an ellipsoid (centre c, radii r) in direction d from its centre."""
    d = Vector(d).normalized()
    k = 1 / math.sqrt(sum((d[i] / r[i]) ** 2 for i in range(3)))
    return Vector(c) + d * k


# --------------------------------------------------------------------- stalker (alien)
# Our own creature: a tall, thin grey being with long arms, a long skull swept back,
# big dark eyes with a cyan-green glint, ribbed chest plates and a forked energy
# emitter in its right hand. It keeps its distance and fires cyan-green bolts.

AL_UP, AL_FORE, AL_THIGH, AL_SHIN = 0.4, 0.45, 0.5, 0.5


def build_alien(rig):
    skin = mat('alien_skin', (0.33, 0.35, 0.37), 0.0, 0.42)
    skin_dark = mat('alien_skin_dark', (0.15, 0.16, 0.18), 0.0, 0.5)
    ridge = mat('alien_ridge', (0.06, 0.065, 0.08), 0.15, 0.32)
    eye = mat('alien_eye', (0.01, 0.02, 0.02), 0.0, 0.05, emit=(0.15, 1.0, 0.7), strength=1.6)
    glow = mat('alien_glow', (0.04, 0.25, 0.17), 0.0, 0.5, emit=(0.2, 1.0, 0.68), strength=1.5)
    hot = mat('alien_hot', (0.3, 0.4, 0.38), 0.0, 0.5, emit=(0.75, 1.0, 0.9), strength=2.5)
    metal = mat('alien_metal', (0.1, 0.11, 0.13), 0.85, 0.3)
    j = rig.joint
    hips = j('hips', rig.root, (0, 0, 1.1))
    ball(hips, 0.12, (0, 0.0, -0.01), scale=(1.15, 0.78, 0.75), m=skin_dark, name='pelvis')
    box(hips, (0.26, 0.17, 0.05), (0, 0, 0.03), m=ridge, bev=0.015, name='girdle')
    spine = j('spine', hips, (0, 0, 0.06))
    cyl(spine, 0.07, 0.22, (0, 0.01, 0.1), m=skin, r2=0.095, seg=14, name='waist', axis='Z')
    ball(spine, 0.15, (0, 0.01, 0.38), scale=(1.0, 0.72, 1.3), m=skin, name='ribcage')
    for k, z in enumerate((0.27, 0.34, 0.41, 0.48)):
        dz = (z - 0.38) / (0.15 * 1.3)
        r = 0.15 * math.sqrt(max(0.0, 1 - dz * dz)) + 0.012
        ball(spine, r, (0, 0.0, z), scale=(1.0, 0.74, 0.12), m=ridge, name=f'rib{k}')
    # A dark ridged mantle over the shoulders and a row of bumps down the back.
    ball(spine, 0.19, (0, 0.03, 0.53), scale=(1.2, 0.78, 0.32), m=ridge, name='mantle')
    for k, z in enumerate((0.44, 0.34, 0.24, 0.14)):
        ball(spine, 0.03 - k * 0.003, (0, 0.105 - k * 0.012, z), scale=(1.0, 0.8, 0.7), m=ridge, name=f'vertebra{k}')
    for side, sx in (('R', -1), ('L', 1)):
        sh = j('sh' + side, spine, (sx * 0.17, 0, 0.52))
        ball(sh, 0.055, (sx * 0.01, 0, 0.0), scale=(1.0, 1.0, 0.9), m=ridge, name='shoulder' + side)
        limb(sh, AL_UP, 0.04, 0.031, skin, 'upper' + side)
        el = j('el' + side, sh, (0, 0, -AL_UP))
        ball(el, 0.033, (0, 0, 0), m=skin, name='elbow' + side)
        limb(el, AL_FORE, 0.031, 0.022, skin, 'fore' + side)
        hand = j('hand' + side, el, (0, 0, -AL_FORE))
        box(hand, (0.035, 0.06, 0.07), (0, 0, -0.03), m=skin, bev=0.014, name='palm' + side)
        if side == 'L':
            for k, (y, tilt) in enumerate(((-0.022, 10), (0.0, 0), (0.022, -10))):
                cyl(hand, 0.01, 0.17, (0, y, -0.145), rot=(tilt, 0, 0), m=skin, r2=0.004, seg=8, name=f'finger{side}{k}', axis='Z')
            cyl(hand, 0.009, 0.08, (sx * -0.02, -0.03, -0.07), rot=(30, 0, 0), m=skin, r2=0.004, seg=8, name='thumb' + side, axis='Z')
        else:
            box(hand, (0.04, 0.055, 0.05), (0, -0.01, -0.07), m=skin, bev=0.016, name='fist' + side)
        hp = j('hip' + side, hips, (sx * 0.085, 0, -0.04))
        limb(hp, AL_THIGH, 0.055, 0.038, skin, 'thigh' + side)
        kn = j('kn' + side, hp, (0, 0, -AL_THIGH))
        ball(kn, 0.04, (0, 0, 0), m=skin_dark, name='knee' + side)
        limb(kn, AL_SHIN, 0.038, 0.025, skin, 'shin' + side)
        an = j('an' + side, kn, (0, 0, -AL_SHIN))
        box(an, (0.06, 0.17, 0.04), (0, -0.05, -0.025), m=skin_dark, bev=0.015, name='foot' + side)
        for k, x in enumerate((-0.02, 0.0, 0.02)):
            cyl(an, 0.004, 0.08, (x, -0.16, -0.032), rot=(8, 0, 0), m=skin_dark, r2=0.012, seg=8, name=f'toe{side}{k}', axis='Y')
    # A long neck and a long skull swept back, a narrow face, big slanted eyes.
    neck = j('neck', spine, (0, 0, 0.58))
    cyl(neck, 0.034, 0.17, (0, 0, 0.075), m=skin, r2=0.03, seg=12, name='neck', axis='Z')
    head = j('head', neck, (0, 0, 0.15))
    blob(head, 0.125, (0, 0.06, 0.14), scale=(1.0, 1.0, 1.55), rot=(-40, 0, 0), m=skin, name='skull')
    blob(head, 0.035, (0, 0.13, 0.23), scale=(0.45, 1.0, 2.8), rot=(-48, 0, 0), m=ridge, name='crest')
    ball(head, 0.082, (0, -0.035, 0.06), scale=(0.95, 0.9, 1.15), m=skin, name='face')
    ball(head, 0.038, (0, -0.065, -0.012), scale=(0.8, 0.8, 0.9), m=skin, name='chin')
    for sx in (-1, 1):
        blob(head, 0.04, (sx * 0.044, -0.098, 0.085), scale=(1.4, 0.55, 0.78), rot=(0, sx * -28, sx * 18), m=eye, name=f'eye{sx}')
    box(head, (0.032, 0.01, 0.004), (0, -0.1, 0.0), m=ridge, bev=0.001, name='mouth')
    # The emitter, held like a rod in the right fist: a grip, a collar and two prongs
    # round a glowing core. It points along the forearm.
    em = empty('emitter', rig.joints['handR'], (0, -0.01, -0.07))
    cyl(em, 0.024, 0.14, (0, 0, -0.02), m=metal, seg=12, name='em_grip', axis='Z')
    cyl(em, 0.046, 0.05, (0, 0, -0.11), m=metal, seg=14, bev=0.005, name='em_collar')
    cyl(em, 0.05, 0.016, (0, 0, -0.09), m=glow, seg=14, name='em_band')
    for sx in (-1, 1):
        cyl(em, 0.016, 0.24, (sx * 0.042, 0, -0.24), rot=(0, sx * -9, 0), m=metal, r2=0.007, seg=8, name=f'em_prong{sx}', axis='Z')
    ball(em, 0.036, (0, 0, -0.22), m=glow, name='em_core')
    ball(em, 0.018, (0, -0.012, -0.22), m=hot, name='em_spark')
    charge = empty('charge', em, (0, 0, -0.28))
    ball(charge, 0.08, (0, 0, 0), m=glow, name='charge_glow')
    ball(charge, 0.032, (0, -0.06, 0), m=hot, name='charge_core')
    for k in range(3):
        blob(charge, 0.11, (0, 0, 0), scale=(1.0, 1.0, 0.05), rot=(k * 60, 0, 30), m=glow, name=f'charge_ring{k}')
    rig.parts['charge'] = charge
    rig.parts['flash'] = energy_flash(em, (0, 0, -0.32), 0.28, rot=(-90, 0, 0))


def alien_frames():
    stance = {'spine': (9, 0, 0), 'neck': (12, 0, 0), 'head': (-16, 0, 0),
              'shR': (-20, 0, -6), 'elR': (-42, 0, 0), 'handR': (-14, 0, 0),
              'shL': (4, 0, 9), 'elL': (-14, 0, 0),
              'hipR': (-6, 0, -2), 'hipL': (-6, 0, 2), 'knR': (14, 0, 0), 'knL': (14, 0, 0), 'anR': (-8, 0, 0), 'anL': (-8, 0, 0)}
    frames = {'idle': stance}
    upper = {key: v for key, v in stance.items() if not key.startswith(('hip', 'kn', 'an'))}
    for k, w in enumerate(walk(swing=26, knee=48, arm=0)):
        swing = 16 * (1 if k == 0 else -1 if k == 2 else 0)
        # Keep the foot on the ground flat: its ankle undoes the hip and knee.
        feet = {}
        for side in ('R', 'L'):
            planted = (side == 'R') == (k < 2)
            h, kn = w.get('hip' + side, (0, 0, 0))[0], w.get('kn' + side, (0, 0, 0))[0]
            feet['an' + side] = (-(h + kn) * (1.0 if planted else 0.4), 0, 0)
        frames[f'walk{k}'] = add(upper, w, feet, {'shL': (-swing, 0, 0), 'shR': (swing * 0.4, 0, 0), 'spine': (3, 0, 0)})
    frames['attack0'] = add(stance, {'shR': (-105, 0, -24), 'elR': (22, 0, 0), 'handR': (4, 0, 0), 'spine': (-6, 6, 0), 'head': (4, 0, 0),
                                     'shL': (-24, 0, 22), 'elL': (-10, 0, 0), 'show': ('charge',)})
    frames['attack1'] = add(stance, {'shR': (-72, 0, -6), 'elR': (36, 0, 0), 'handR': (8, 0, 0), 'spine': (-12, -4, 0), 'head': (8, 0, 0),
                                     'shL': (-6, 0, 30), 'show': ('flash',)})
    frames['pain'] = add(stance, {'spine': (-18, 0, 0), 'head': (-24, 8, 0), 'neck': (-8, 0, 0), 'shR': (12, 0, -28), 'shL': (6, 0, 34),
                                  'elL': (-20, 0, 0), 'knR': (10, 0, 0), 'knL': (10, 0, 0)})
    deaths = death_humanoid(side=1)
    # Hit: thrown back, head up, long arms flung up and out, knees giving.
    deaths[0] = {'spine': (-14, 0, 0), 'neck': (-16, 0, 0), 'head': (-30, 0, 0), 'shR': (-100, 0, -50), 'shL': (-92, 0, 52),
                 'elR': (-30, 0, 0), 'elL': (-36, 0, 0), 'hipR': (-12, 0, 0), 'hipL': (-6, 0, 0), 'knR': (24, 0, 0), 'knL': (18, 0, 0)}
    for k, p in enumerate(deaths):
        frames[f'death{k}'] = p
    return frames


# --------------------------------------------------------------------- heavy gunner
# A big armoured soldier in dark gear with a heavy machine gun carried at the hip, a
# red visor slit, an ammunition pack and a brass belt. Slow and tough.


def build_hmg(root):
    """A heavy machine gun along +Y: receiver, cooling jacket, carry handle, grips and an ammunition box."""
    gm, bl, poly = mat('hmg_steel', (0.26, 0.27, 0.28), 0.8, 0.33), M.BLUED(), mat('hmg_grip', (0.09, 0.09, 0.085), 0.0, 0.6)
    dark = mat('hmg_dark', (0.07, 0.072, 0.076), 0.6, 0.45)
    olive = mat('hmg_box', (0.08, 0.085, 0.06), 0.2, 0.6)
    box(root, (0.08, 0.42, 0.11), (0, 0.0, 0.03), m=gm, bev=0.008, name='receiver')
    box(root, (0.084, 0.14, 0.03), (0, 0.06, 0.095), m=dark, bev=0.006, name='feed_cover')
    cyl(root, 0.038, 0.4, (0, 0.41, 0.04), m=dark, seg=16, name='jacket')
    for i in range(5):
        cyl(root, 0.041, 0.02, (0, 0.25 + i * 0.08, 0.04), m=gm, seg=16, name=f'jacket_ring{i}')
    cyl(root, 0.015, 0.1, (0, 0.65, 0.04), m=bl, seg=12, name='barrel')
    cyl(root, 0.029, 0.07, (0, 0.71, 0.04), m=gm, seg=14, bev=0.003, name='muzzle_brake')
    box(root, (0.022, 0.22, 0.022), (0, 0.05, 0.17), m=poly, bev=0.006, name='carry_bar')
    for y in (-0.04, 0.14):
        box(root, (0.022, 0.022, 0.07), (0, y, 0.13), m=poly, bev=0.004, name=f'carry_post{y}')
    prism(root, [(-0.1, -0.02), (-0.06, -0.02), (-0.09, -0.15), (-0.13, -0.15)], 0.04, m=poly, bev=0.006, name='grip')
    box(root, (0.07, 0.12, 0.13), (0, -0.26, 0.01), m=poly, bev=0.012, name='stock')
    box(root, (0.04, 0.05, 0.12), (0, 0.32, -0.04), m=poly, bev=0.008, name='fore_grip')
    box(root, (0.1, 0.15, 0.13), (0.085, 0.04, -0.06), m=olive, bev=0.01, name='ammo_box')
    for i in range(5):
        box(root, (0.05, 0.03, 0.025), (0.07 - i * 0.012, 0.04, -0.0 + i * 0.012), (0, 30 - i * 10, 0), M.BRASS(), bev=0.004, name=f'belt{i}')
    return {'muzzle': (0, 0.75, 0.04), 'grip': (0, -0.11, -0.09), 'fore': (0, 0.32, -0.08)}


def build_gunner(rig):
    armor = mat('gunner_armor', (0.065, 0.068, 0.074), 0.35, 0.5)
    plate = mat('gunner_plate', (0.24, 0.245, 0.25), 0.7, 0.34)
    suit = mat('gunner_suit', (0.026, 0.027, 0.03), 0.0, 0.85)
    black = mat('gunner_black', (0.012, 0.012, 0.014), 0.0, 0.6)
    strap = mat('gunner_strap', (0.06, 0.05, 0.04), 0.0, 0.9)
    stripe = mat('gunner_stripe', (0.45, 0.06, 0.035), 0.0, 0.55)
    visor = mat('gunner_visor', (0.12, 0.01, 0.005), 0.0, 0.5, emit=(1.0, 0.1, 0.02), strength=2.6)
    m = {'legs': suit, 'torso': suit, 'skin': black, 'arm': suit, 'forearm': suit, 'hand': black, 'shin': suit, 'feet': black}
    hips, spine, head = humanoid(rig, m, chest=(0.5, 0.3, 0.34), arm_r=0.085, leg_r=0.125, hip_w=0.12)
    # Heavy chest armour, belly plates, a collar, a big pack with an ammunition drum.
    box(spine, (0.58, 0.38, 0.36), (0, -0.005, 0.37), m=armor, bev=0.06, name='cuirass')
    box(spine, (0.4, 0.04, 0.22), (0, -0.19, 0.39), m=plate, bev=0.02, name='chest_plate')
    for k, z in enumerate((0.1, 0.19)):
        box(spine, (0.46 - k * 0.02, 0.34, 0.085), (0, -0.005, z), m=armor if k else plate, bev=0.03, name=f'belly_plate{k}')
    cyl(spine, 0.13, 0.08, (0, 0, 0.55), m=armor, seg=16, name='gorget', axis='Z')
    box(spine, (0.44, 0.22, 0.44), (0, 0.27, 0.33), m=armor, bev=0.05, name='pack')
    cyl(spine, 0.13, 0.36, (0, 0.33, 0.14), m=plate, seg=20, name='drum', axis='X')
    box(spine, (0.08, 0.06, 0.3), (-0.2, 0.2, 0.32), m=strap, bev=0.01, name='pack_strapR')
    box(hips, (0.42, 0.26, 0.07), (0, 0, 0.05), m=strap, bev=0.015, name='belt')
    for x in (-0.15, 0.0, 0.15):
        box(hips, (0.09, 0.07, 0.09), (x, -0.15, 0.03), m=strap, bev=0.015, name=f'pouch{x}')
    box(hips, (0.2, 0.07, 0.16), (0, -0.12, -0.06), m=armor, bev=0.025, name='groin')
    for side, sx in (('R', -1), ('L', 1)):
        jj = rig.joints
        ball(jj['sh' + side], 0.15, (sx * 0.02, 0, 0.01), scale=(1.2, 1.1, 0.82), m=armor, name='pad' + side)
        ball(jj['sh' + side], 0.153, (sx * 0.02, 0, -0.005), scale=(1.21, 1.11, 0.22), m=stripe, name='pad_band' + side)
        box(jj['el' + side], (0.14, 0.13, 0.2), (0, 0, -0.13), m=armor, bev=0.035, name='bracer' + side)
        box(jj['hip' + side], (0.2, 0.2, 0.28), (0, -0.02, -0.19), m=armor, bev=0.045, name='thigh_plate' + side)
        box(jj['kn' + side], (0.15, 0.1, 0.12), (0, -0.08, 0.0), m=plate, bev=0.035, name='knee' + side)
        box(jj['kn' + side], (0.16, 0.1, 0.26), (0, -0.05, -0.18), m=armor, bev=0.035, name='greave' + side)
        box(jj['an' + side], (0.16, 0.29, 0.12), (0, -0.05, -0.035), m=black, bev=0.035, name='boot' + side)
    # A rounded helmet with a full face plate, a red visor slit and a breathing filter.
    ball(head, 0.112, (0, 0, 0.1), scale=(0.95, 1.0, 1.05), m=black, name='face')
    ball(head, 0.155, (0, 0.012, 0.13), scale=(1.0, 1.08, 0.88), m=armor, name='helmet')
    box(head, (0.22, 0.07, 0.19), (0, -0.115, 0.08), m=plate, bev=0.035, name='face_plate')
    box(head, (0.18, 0.026, 0.042), (0, -0.152, 0.125), m=visor, bev=0.006, name='visor')
    blob(head, 0.155, (0, 0.012, 0.135), scale=(0.18, 1.1, 0.9), m=stripe, name='helmet_stripe')
    cyl(head, 0.04, 0.05, (0, -0.16, 0.02), m=black, seg=14, name='filter', axis='Y')
    gun = rig.joint('gun', spine, (-0.07, -0.3, 0.1), (-4, 0, 197))
    hmg = empty('hmg', gun)
    parts = build_hmg(hmg)
    rig.named['hmg'] = hmg
    rig.parts['flash'] = M.flash_star(hmg, parts['muzzle'], 0.28)


GUNNER_GRIPS = {'ik': [('shR', 'elR', ('hmg', (0, -0.11, -0.09)), (-0.45, 0.2, -0.3)),
                       ('shL', 'elL', ('hmg', (0, 0.32, -0.08)), (0.45, 0.05, -0.35))]}


def gunner_frames():
    stance = {'hipR': (0, 0, -5), 'hipL': (0, 0, 5), 'knR': (6, 0, 0), 'knL': (6, 0, 0)}
    frames = {'idle': add(stance, GUNNER_GRIPS)}
    for k, w in enumerate(walk(swing=18, knee=32, arm=0)):
        frames[f'walk{k}'] = add(w, {'spine': (3, 0, 0)}, GUNNER_GRIPS)
    aim = {'@gun': (0.0, -0.04, 0.05), 'gun': (5, 0, -8), 'spine': (-5, 4, 0), 'head': (-4, 0, -4),
           'hipR': (-6, 0, -9), 'hipL': (8, 0, 9), 'knR': (8, 0, 0), 'knL': (10, 0, 0)}
    frames['attack0'] = add(aim, GUNNER_GRIPS)
    frames['attack1'] = add(aim, {'@gun': (0.0, 0.035, 0.0), 'spine': (-4, 0, 0)}, GUNNER_GRIPS, {'show': ('flash',)})
    frames['pain'] = add(stance, {'spine': (14, 0, 0), 'head': (20, 0, 0), 'gun': (-16, 0, 0)}, GUNNER_GRIPS)
    for k, p in enumerate(death_humanoid(side=1, extra={'gun': (-30, 0, 0)})):
        frames[f'death{k}'] = p
    return frames


# --------------------------------------------------------------------- hellhound
# Our own beast: a lean four-legged demon with charcoal hide split by glowing ember
# cracks, a ridge of bone spikes, two swept-back horns, burning eyes and a fiery maw.
# Fast; it pounces.

HOUND_FRONT = (0.25, 0.25, 0.1)  # upper leg, lower leg, foot
HOUND_HIND = (0.27, 0.27, 0.17)
HOUND_PAWS = {'FR': (-0.15, -0.3), 'FL': (0.15, -0.3), 'HR': (-0.14, 0.4), 'HL': (0.14, 0.4)}
PAW_Z = 0.045  # the paw's joint stands this high when the paw is on the ground


def build_hound(rig):
    hide = mat('hound_hide', (0.075, 0.036, 0.03), 0.0, 0.5)
    hide_dark = mat('hound_hide_dark', (0.03, 0.018, 0.016), 0.0, 0.55)
    ember = mat('hound_ember', (1.0, 0.35, 0.05), 0.0, 0.4, emit=(1.0, 0.3, 0.03), strength=2.2)
    eye = mat('hound_eye', (1.0, 0.8, 0.2), 0.0, 0.2, emit=(1.0, 0.7, 0.1), strength=6.0)
    bone = mat('hound_horn', (0.5, 0.44, 0.34), 0.0, 0.45)
    maw = mat('hound_maw', (0.6, 0.12, 0.03), 0.0, 0.5, emit=(1.0, 0.25, 0.03), strength=1.6)
    j = rig.joint
    body = j('body', rig.root, (0, 0, 0.66))
    chest = j('chest', body, (0, -0.2, 0))
    rump = j('rump', body, (0, 0.22, 0))
    shapes = [(chest, (0, -0.06, -0.01), (0.2, 0.26, 0.22)), (body, (0, 0.04, 0.02), (0.14, 0.22, 0.13)), (rump, (0, 0.06, 0.0), (0.16, 0.17, 0.16))]
    for k, (parent, c, r) in enumerate(shapes):
        ball(parent, 1.0, c, scale=r, m=hide, name=f'torso{k}')
    # Shoulder and haunch muscles.
    for sx in (-1, 1):
        ball(chest, 0.12, (sx * 0.13, -0.1, -0.04), scale=(0.75, 1.0, 1.2), m=hide, name=f'shoulder{sx}')
        ball(rump, 0.13, (sx * 0.1, 0.1, -0.02), scale=(0.75, 1.15, 1.2), m=hide, name=f'haunch{sx}')
    # Ember cracks: thin glowing strokes along the ribs, shoulders and haunches.
    cracks = [(chest, shapes[0][1], shapes[0][2], [(1, -0.05, 0.25, 35), (1, 0.12, 0.05, 30), (1, 0.28, -0.15, 25), (0.9, -0.35, -0.05, -40)]),
              (rump, shapes[2][1], shapes[2][2], [(1, 0.05, 0.3, -35), (1, 0.3, 0.0, 40)])]
    for parent, c, r, strokes in cracks:
        for k, (dx, dy, dz, tilt) in enumerate(strokes):
            for sx in (-1, 1):
                p = on_ellipsoid(c, r, (sx * dx, dy, dz))
                blob(parent, 0.009, tuple(p), scale=(0.8, 6.5, 0.9), rot=(tilt * sx, 0, 0), m=ember, name=f'crack{k}')
    blob(chest, 0.009, (0, -0.02, 0.215), scale=(0.9, 7.0, 0.8), rot=(0, 0, 20), m=ember, name='back_crack0')
    blob(body, 0.009, (0, 0.1, 0.148), scale=(0.9, 6.0, 0.8), rot=(0, 0, -25), m=ember, name='back_crack1')
    # A ridge of bone spikes down the neck and back.
    for k, (parent, y, z, h) in enumerate(((chest, -0.2, 0.2, 0.13), (chest, -0.06, 0.22, 0.15), (chest, 0.08, 0.21, 0.12),
                                           (body, 0.08, 0.14, 0.1), (rump, 0.0, 0.16, 0.09), (rump, 0.12, 0.14, 0.07))):
        cyl(parent, 0.03, h, (0, y, z + h * 0.3), rot=(-38, 0, 0), m=bone, r2=0.003, seg=8, name=f'spike{k}', axis='Z')
    # Neck and head: a broad wedge of a skull, heavy brow, horns sweeping out and back, a jaw that opens on fire.
    neck = j('neck', chest, (0, -0.24, 0.07))
    ball(neck, 0.12, (0, -0.07, 0.05), scale=(1.0, 1.35, 1.0), m=hide, name='neck')
    for k in range(3):
        cyl(neck, 0.026, 0.11, (0, -0.0 - k * 0.07, 0.17 - k * 0.012), rot=(-45, 0, 0), m=bone, r2=0.003, seg=8, name=f'mane{k}', axis='Z')
    head = j('head', neck, (0, -0.17, 0.12))
    ball(head, 0.11, (0, 0.0, 0.02), scale=(1.05, 1.05, 0.85), m=hide, name='skull')
    box(head, (0.11, 0.2, 0.07), (0, -0.16, -0.005), m=hide_dark, bev=0.03, name='snout')
    box(head, (0.2, 0.08, 0.045), (0, -0.08, 0.07), m=hide_dark, bev=0.018, name='brow')
    box(head, (0.055, 0.022, 0.03), (0, -0.262, 0.01), m=mat('hound_nose', (0.01, 0.01, 0.01), 0.0, 0.3), bev=0.009, name='nose')
    for sx in (-1, 1):
        ball(head, 0.022, (sx * 0.052, -0.118, 0.048), scale=(1.25, 0.8, 0.8), m=eye, name=f'eye{sx}')
        p0 = Vector((sx * 0.075, -0.02, 0.075))
        p1 = p0 + Vector((sx * 0.11, 0.05, 0.04))
        p2 = p1 + Vector((sx * 0.05, 0.08, 0.08))
        p3 = p2 + Vector((sx * -0.005, 0.07, 0.1))
        M.rod(head, p0, p1, 0.034, m=bone, r2=0.027, seg=10, name=f'horn_a{sx}')
        M.rod(head, p1, p2, 0.027, m=bone, r2=0.018, seg=10, name=f'horn_b{sx}')
        M.rod(head, p2, p3, 0.018, m=bone, r2=0.003, seg=10, name=f'horn_c{sx}')
        ball(head, 0.027, tuple(p1), m=bone, name=f'horn_knot{sx}')
        cyl(head, 0.004, 0.06, (sx * 0.085, 0.02, 0.05), rot=(-70, sx * 30, 0), m=hide_dark, r2=0.024, seg=8, name=f'ear{sx}', axis='Z')
        for k in range(3):
            cyl(head, 0.005, 0.04, (sx * 0.04, -0.23 + k * 0.04, -0.045), rot=(180, 0, 0), m=bone, r2=0.011, seg=6, name=f'fang{sx}{k}', axis='Z')
    box(head, (0.09, 0.17, 0.012), (0, -0.15, -0.035), m=maw, bev=0.004, name='palate')
    jaw = j('jaw', head, (0, -0.04, -0.045))
    box(jaw, (0.1, 0.2, 0.04), (0, -0.1, -0.017), m=hide_dark, bev=0.016, name='jaw')
    box(jaw, (0.07, 0.17, 0.01), (0, -0.1, 0.005), m=maw, bev=0.003, name='tongue')
    for sx in (-1, 1):
        for k in range(2):
            cyl(jaw, 0.005, 0.035, (sx * 0.037, -0.18 + k * 0.06, 0.014), m=bone, r2=0.011, seg=6, name=f'tooth{sx}{k}', axis='Z')
    # A long tail ending in a spike.
    t0 = j('tail0', rump, (0, 0.2, 0.06), (62, 0, 0))
    limb(t0, 0.24, 0.045, 0.026, hide, 'tail0')
    t1 = j('tail1', t0, (0, 0, -0.24), (-25, 0, 0))
    limb(t1, 0.2, 0.026, 0.014, hide, 'tail1')
    cyl(t1, 0.024, 0.08, (0, 0, -0.235), m=bone, r2=0.002, seg=8, name='tail_spike', axis='Z')
    # Legs: shoulder/hip, elbow/knee, wrist/hock, then the paw with three claws.
    for name in ('FR', 'FL', 'HR', 'HL'):
        front = name[0] == 'F'
        sx = -1 if name[1] == 'R' else 1
        L1, L2, L3 = HOUND_FRONT if front else HOUND_HIND
        up = j('leg' + name, chest if front else rump, (sx * (0.14 if front else 0.12), -0.08 if front else 0.09, -0.08 if front else -0.04))
        limb(up, L1, 0.065 if front else 0.075, 0.045, hide, 'upper' + name)
        kn = j('knee' + name, up, (0, 0, -L1))
        ball(kn, 0.042, (0, 0, 0), m=hide, name='kneecap' + name)
        limb(kn, L2, 0.04, 0.03, hide_dark, 'lower' + name)
        wr = j('wrist' + name, kn, (0, 0, -L2))
        ball(wr, 0.03, (0, 0, 0), m=hide_dark, name='wristball' + name)
        limb(wr, L3, 0.029, 0.025, hide_dark, 'foot' + name)
        pw = j('paw' + name, wr, (0, 0, -L3))
        box(pw, (0.08, 0.1, 0.05), (0, -0.024, -0.02), m=hide_dark, bev=0.018, name='paw' + name)
        for k, x in enumerate((-0.025, 0.0, 0.025)):
            cyl(pw, 0.003, 0.05, (x, -0.085, -0.027), rot=(25, 0, 0), m=bone, r2=0.011, seg=6, name=f'claw{name}{k}', axis='Y')
        rig.lengths['leg' + name] = L1
        rig.lengths['knee' + name] = L2
        rig.lengths['wrist' + name] = L3


def hound_paws(shift=None, spread=1.0, z=None, curl=None, fold=None):
    """Leg placement: each paw at its resting spot, moved by shift[(dx, dy)], raised by z, spread sideways."""
    out = {}
    for name, (x, y) in HOUND_PAWS.items():
        dx, dy = (shift or {}).get(name, (0, 0))
        out[name] = ((x * spread + dx, y + dy, PAW_Z + (z or {}).get(name, 0)), (curl or {}).get(name, 0), (fold or {}).get(name, 0))
    return {'legs': out}


HOUND_STRIDE = 0.34  # how far a paw travels back while it is on the ground (two walk frames)


def gallop(k):
    """Walk frame k of a bounding gallop: the front pair, then the hind pair half a cycle later."""
    shift, z, curl, fold = {}, {}, {}, {}
    for name, ph in (('FL', 0.0), ('FR', 0.1), ('HL', 0.5), ('HR', 0.6)):
        front = name[0] == 'F'
        t = (k / 4 + ph) % 1.0
        S = HOUND_STRIDE
        if t < 0.5:  # on the ground, moving back under the body
            shift[name] = (0, -S / 2 + S * t / 0.5)
        else:  # lifted, swinging forwards
            u = (t - 0.5) / 0.5
            s = math.sin(math.pi * u)
            shift[name] = (0, S / 2 - S * u)
            z[name] = (0.15 if front else 0.11) * s
            curl[name] = (70 if front else 40) * s
            fold[name] = (55 if front else 25) * s
    return hound_paws(shift, z=z, curl=curl, fold=fold)


def hound_frames():
    stance = {'neck': (-6, 0, 0), 'head': (8, 0, 0), 'jaw': (6, 0, 0), 'tail0': (-6, 0, 0), 'tail1': (10, 0, 0)}
    frames = {'idle': add(stance, hound_paws())}
    # Body: stretched, nose down, gathered (back arched), rising.
    flex = [{'@body': (0, 0, -0.03), 'chest': (-5, 0, 0), 'rump': (5, 0, 0), 'neck': (6, 0, 0), 'head': (-4, 0, 0)},
            {'@body': (0, 0, -0.05), 'body': (5, 0, 0), 'neck': (-4, 0, 0), 'head': (2, 0, 0)},
            {'@body': (0, 0, 0.0), 'chest': (9, 0, 0), 'rump': (-10, 0, 0), 'neck': (-10, 0, 0), 'head': (6, 0, 0)},
            {'@body': (0, 0, 0.01), 'body': (-5, 0, 0), 'neck': (2, 0, 0), 'head': (-2, 0, 0)}]
    for k in range(4):
        frames[f'walk{k}'] = add(stance, flex[k], gallop(k), {'tail0': (24 + 6 * (k % 2), 0, 0), 'jaw': (10, 0, 0)})
    # Pounce: crouched, leaping with the jaws wide open, landing.
    frames['attack0'] = add(stance, {'@body': (0, 0.03, -0.16), 'body': (6, 0, 0), 'rump': (-8, 0, 0), 'neck': (22, 0, 0), 'head': (-30, 0, 0), 'jaw': (10, 0, 0),
                                     'tail0': (40, 0, 0)},
                            hound_paws({'FR': (-0.03, -0.12), 'FL': (0.03, -0.12), 'HR': (0, -0.16), 'HL': (0, -0.16)}, spread=1.1))
    frames['attack1'] = add(stance, {'@body': (0, -0.05, 0.04), 'body': (-16, 0, 0), 'neck': (-4, 0, 0), 'head': (10, 0, 0), 'jaw': (44, 0, 0),
                                     'tail0': (50, 0, 0), 'tail1': (-10, 0, 0)},
                            hound_paws({'FR': (-0.06, -0.26), 'FL': (0.06, -0.26), 'HR': (0, 0.2), 'HL': (0, 0.22)},
                                       z={'FR': 0.36, 'FL': 0.36, 'HR': 0.02}, curl={'FR': -20, 'FL': -20, 'HR': 50, 'HL': 60}, fold={'HR': 20, 'HL': 25}))
    frames['attack2'] = add(stance, {'@body': (0, -0.04, -0.08), 'body': (12, 0, 0), 'neck': (10, 0, 0), 'head': (-6, 0, 0), 'jaw': (22, 0, 0), 'tail0': (20, 0, 0)},
                            hound_paws({'FR': (-0.06, -0.2), 'FL': (0.06, -0.2), 'HR': (0, 0.06), 'HL': (0, 0.06)}, z={'HR': 0.1, 'HL': 0.08},
                                       curl={'HR': 30, 'HL': 30}, fold={'HR': 15, 'HL': 15}))
    frames['pain'] = add(stance, {'@body': (0, 0.05, -0.04), 'body': (-8, 6, 0), 'neck': (-22, 0, 14), 'head': (-10, 0, 0), 'jaw': (34, 0, 0), 'tail0': (-10, 0, 0)},
                         hound_paws({'FR': (-0.03, 0.04), 'FL': (0.03, 0.06)}, spread=1.25, z={'FL': 0.06}))
    # Death: rears back, drops and rolls over onto its side.
    frames['death0'] = add(stance, {'@body': (0, 0.06, 0.02), 'body': (-14, 0, 0), 'neck': (-32, 0, 0), 'head': (-14, 0, 0), 'jaw': (40, 0, 0), 'tail0': (-20, 0, 0)},
                           hound_paws({'FR': (0, 0.12), 'FL': (0, 0.1)}, z={'FR': 0.12, 'FL': 0.08}, curl={'FR': 40, 'FL': 40}))
    slump = {'legFR': (30, 0, -20), 'kneeFR': (-40, 0, 0), 'legFL': (10, 0, 10), 'kneeFL': (-60, 0, 0),
             'legHR': (-30, 0, -15), 'kneeHR': (50, 0, 0), 'legHL': (-10, 0, 10), 'kneeHL': (70, 0, 0)}
    frames['death1'] = add({'root': (0, 35, 30), '@body': (0, 0, -0.12), 'neck': (14, 0, 0), 'head': (10, 0, 0), 'jaw': (30, 0, 0), 'tail0': (-10, 0, 0)}, slump)
    frames['death2'] = add({'root': (0, 70, 60), '@body': (0, 0, -0.1), 'neck': (20, 0, 8), 'head': (6, 0, 0), 'jaw': (24, 0, 0)}, slump)
    lie = {'legFR': (-20, 0, -10), 'kneeFR': (-20, 0, 0), 'legFL': (30, 0, 15), 'kneeFL': (-35, 0, 0),
           'legHR': (20, 0, -10), 'kneeHR': (30, 0, 0), 'legHL': (-25, 0, 10), 'kneeHL': (40, 0, 0)}
    frames['death3'] = add({'root': (0, 88, 75), '@body': (0, 0, -0.08), 'neck': (24, 0, 10), 'head': (4, 0, 0), 'jaw': (22, 0, 0), 'tail0': (20, 0, 0), 'show': ('pool',)}, lie)
    frames['death4'] = add({'root': (0, 90, 78), '@body': (0, 0, -0.08), 'neck': (26, 0, 12), 'head': (4, 0, 0), 'jaw': (18, 0, 0), 'tail0': (22, 0, 0), 'show': ('pool',)}, lie)
    return frames


# --------------------------------------------------------------------- bloater
# A swollen, pale zombie with a huge belly glowing green through its stretched skin.
# It lumbers up and slams with both fists; when it dies it swells and bursts in a
# cloud of green gas.


def build_bloater(rig):
    skin = mat('bloater_skin', (0.36, 0.38, 0.29), 0.0, 0.55)
    skin_dark = mat('bloater_skin_dark', (0.2, 0.22, 0.14), 0.0, 0.65)
    rag = mat('bloater_rag', (0.13, 0.12, 0.095), 0.0, 0.9)
    gut = mat('bloater_belly', (0.4, 0.55, 0.22), 0.0, 0.4, emit=(0.25, 1.0, 0.1), strength=0.45)
    gut_hot = mat('bloater_belly_hot', (0.45, 0.65, 0.25), 0.0, 0.35, emit=(0.35, 1.0, 0.12), strength=0.9)
    pus = mat('bloater_pus', (0.6, 1.0, 0.3), 0.0, 0.3, emit=(0.45, 1.0, 0.15), strength=1.3)
    gas = mat('bloater_gas', (0.35, 0.75, 0.15), 0.0, 0.8, emit=(0.3, 0.9, 0.08), strength=0.9)
    gas_core = mat('bloater_gas_core', (0.6, 1.0, 0.35), 0.0, 0.8, emit=(0.55, 1.0, 0.25), strength=1.6)
    cavity = mat('bloater_cavity', (0.05, 0.08, 0.025), 0.0, 0.5, emit=(0.2, 0.6, 0.05), strength=0.4)
    socket = mat('bloater_socket', (0.03, 0.03, 0.02), 0.0, 0.9)
    eye = mat('bloater_eye', (0.6, 1.0, 0.4), 0.0, 0.3, emit=(0.5, 1.0, 0.25), strength=1.3)
    m = {'legs': rag, 'torso': skin, 'skin': skin, 'arm': skin, 'forearm': skin, 'hand': skin_dark, 'shin': skin, 'feet': skin_dark}
    hips, spine, head = humanoid(rig, m, chest=(0.48, 0.3, 0.32), arm_r=0.092, leg_r=0.13, hip_w=0.13)
    # Fat: a heavy chest and shoulders, folds over the belt, thick upper arms.
    ball(spine, 0.25, (0, 0.02, 0.33), scale=(1.05, 0.8, 0.7), m=skin, name='chest_fat')
    ball(spine, 0.22, (0, 0.06, 0.12), scale=(1.15, 0.9, 0.7), m=skin, name='back_fat')
    box(hips, (0.44, 0.3, 0.07), (0, 0.0, 0.03), m=mat('bloater_rope', (0.22, 0.18, 0.11), 0.0, 0.9), bev=0.02, name='rope')
    for side, sx in (('R', -1), ('L', 1)):
        ball(rig.joints['sh' + side], 0.12, (0, 0, -0.08), scale=(1.0, 1.0, 1.3), m=skin, name='arm_fat' + side)
        ball(rig.joints['hip' + side], 0.15, (0, 0, -0.12), scale=(1.0, 1.0, 1.3), m=rag, name='thigh_fat' + side)
        ball(rig.joints['sh' + side], 0.03, (sx * 0.05, -0.08, 0.05), m=pus, name='sore' + side)
    # The belly, normal and (in the first death frame) swollen further.
    belly = empty('belly', spine, (0, -0.1, 0.1))
    ball(belly, 0.3, (0, -0.03, 0), scale=(1.0, 0.95, 0.92), m=gut, name='belly')
    for k, (x, z) in enumerate(((-0.1, 0.08), (0.12, -0.05), (0.02, -0.14), (-0.13, -0.1))):
        p = on_ellipsoid((0, -0.03, 0), (0.3, 0.285, 0.276), (x, -0.23, z))
        ball(belly, 0.028, tuple(p), m=pus, name=f'blister{k}')
    ball(belly, 0.02, tuple(on_ellipsoid((0, -0.03, 0), (0.3, 0.285, 0.276), (0, -1, -0.05))), m=skin_dark, name='navel')
    rig.parts['belly'] = belly
    big = empty('belly_big', spine, (0, -0.13, 0.1))
    ball(big, 0.37, (0, -0.04, 0), scale=(1.0, 0.95, 0.93), m=gut_hot, name='belly_big')
    for k, (x, z) in enumerate(((-0.12, 0.1), (0.14, -0.06), (0.03, -0.17), (-0.16, -0.12), (0.1, 0.16))):
        p = on_ellipsoid((0, -0.04, 0), (0.37, 0.352, 0.344), (x, -0.3, z))
        ball(big, 0.04, tuple(p), m=pus, name=f'big_blister{k}')
    rig.parts['belly_big'] = big
    # Burst open: a hollow where the belly was, torn skin round it.
    hollow = empty('hollow', spine, (0, -0.12, 0.13))
    ball(hollow, 0.17, (0, 0.02, 0), scale=(1.0, 0.45, 1.0), m=cavity, name='cavity')
    for k in range(7):
        a = k / 7 * math.tau + 0.3
        blob(hollow, 0.06, (math.cos(a) * 0.17, -0.03, math.sin(a) * 0.17), scale=(0.6, 0.25, 1.0), rot=(0, -math.degrees(a) + 90, 0), m=skin, name=f'flap{k}')
    rig.parts['hollow'] = hollow
    # The burst: a cloud of glowing green gas with drops flung out.
    rnd = random.Random(31)
    burst = empty('burst', spine, (0, -0.22, 0.14))
    ball(burst, 0.24, (0, -0.04, 0), m=gas_core, name='gas_core')
    for k in range(18):
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 0.3), rnd.uniform(-0.6, 1))).normalized()
        ball(burst, rnd.uniform(0.12, 0.2), tuple(d * rnd.uniform(0.24, 0.42)), m=gas, name=f'gas{k}')
    for k in range(12):
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 0.2), rnd.uniform(-0.4, 1))).normalized()
        ball(burst, rnd.uniform(0.03, 0.045), tuple(d * rnd.uniform(0.6, 0.8)), m=pus, name=f'drop{k}')
    rig.parts['burst'] = burst
    # What is left of the gas a moment later.
    mist = empty('mist', spine, (0, -0.15, 0.2))
    for k in range(7):
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 0.5), rnd.uniform(-0.2, 1))).normalized()
        ball(mist, rnd.uniform(0.06, 0.11), tuple(d * rnd.uniform(0.15, 0.35)), m=gas, name=f'mist{k}')
    rig.parts['mist'] = mist
    # Head: small, puffy and bald, sunk between the shoulders; dim green eyes.
    ball(head, 0.125, (0, 0, 0.1), scale=(1.0, 1.0, 1.0), m=skin, name='skull')
    ball(head, 0.1, (0, -0.03, 0.03), scale=(1.15, 0.9, 0.8), m=skin, name='jowls')
    for x in (-0.042, 0.042):
        ball(head, 0.024, (x, -0.095, 0.11), m=socket, name=f'socket{x}')
        ball(head, 0.01, (x, -0.113, 0.11), m=eye, name=f'eye{x}')
    box(head, (0.07, 0.03, 0.03), (0, -0.1, 0.03), m=socket, bev=0.01, name='mouth')
    for x, z in ((-0.07, 0.16), (0.06, 0.18)):
        ball(head, 0.022, (x, -0.04, z), m=skin_dark, name=f'blotch{x}')


def bloater_goo(pool, color):
    """Splashes of the green gut round the pool the Bloater leaves."""
    goo = mat('bloater_goo', (0.2, 0.5, 0.08), 0.0, 0.2, emit=(0.2, 0.7, 0.05), strength=0.5)
    for k, (x, y, r) in enumerate(((0.36, 0.1, 0.07), (-0.38, -0.05, 0.06), (0.1, -0.42, 0.05), (-0.2, 0.38, 0.05), (0.42, -0.3, 0.04))):
        cyl(pool, r, 0.004, (x, y, 0.003), m=goo, seg=12, name=f'goo{k}', axis='Z')


def bloater_frames():
    keep = {'@neck': (0, -0.03, -0.015)}
    stance = {'spine': (10, 0, 0), 'neck': (8, 0, 0), 'head': (-16, 0, 0),
              'shR': (-14, 0, -18), 'shL': (-14, 0, 18), 'elR': (-26, 0, 0), 'elL': (-26, 0, 0),
              'hipR': (-2, 0, -6), 'hipL': (-2, 0, 6), 'knR': (8, 0, 0), 'knL': (8, 0, 0), 'show': ('belly',)}
    frames = {'idle': add(keep, stance)}
    upper = {key: v for key, v in stance.items() if not key.startswith(('hip', 'kn'))}
    for k, w in enumerate(walk(swing=15, knee=28, arm=10)):
        sway = (0, 6 * (1 if k == 0 else -1 if k == 2 else 0), 0)
        frames[f'walk{k}'] = add(keep, upper, w, {'spine': sway, 'head': (0, -sway[1], 0), 'hipR': (0, 0, -6), 'hipL': (0, 0, 6)})
    frames['attack0'] = add(keep, stance, {'shR': (-150, 0, 4), 'shL': (-150, 0, -4), 'elR': (-14, 0, 0), 'elL': (-14, 0, 0),
                                           'spine': (-16, 0, 0), 'head': (-4, 0, 0), 'knR': (4, 0, 0), 'knL': (4, 0, 0)})
    frames['attack1'] = add(keep, stance, {'shR': (-62, 0, 16), 'shL': (-62, 0, -16), 'elR': (8, 0, 0), 'elL': (8, 0, 0),
                                           'spine': (28, 0, 0), 'neck': (-12, 0, 0), 'head': (-32, 0, 0), 'hipR': (-22, 0, 0), 'hipL': (-22, 0, 0), 'knR': (30, 0, 0), 'knL': (30, 0, 0)})
    frames['pain'] = add(keep, stance, {'spine': (-12, 0, 6), 'head': (-20, 10, 0), 'shR': (20, 0, -20), 'shL': (16, 0, 24)})
    frames['death0'] = add(keep, {'spine': (-8, 0, 0), 'head': (-30, 0, 0), 'shR': (-20, 0, -45), 'shL': (-20, 0, 45), 'elR': (-20, 0, 0), 'elL': (-20, 0, 0),
                                  'hipR': (0, 0, -8), 'hipL': (0, 0, 8), 'show': ('belly_big',)})
    frames['death1'] = add(keep, {'spine': (-16, 0, 0), 'head': (-36, 0, 0), 'shR': (-120, 0, -40), 'shL': (-120, 0, 40), 'elR': (-30, 0, 0), 'elL': (-30, 0, 0),
                                  'hipR': (-20, 0, -6), 'hipL': (-16, 0, 6), 'knR': (34, 0, 0), 'knL': (30, 0, 0), 'show': ('hollow', 'burst')})
    deaths = death_humanoid(side=1)
    frames['death2'] = add(keep, deaths[2], {'show': ('hollow', 'mist')})
    frames['death3'] = add(keep, deaths[3], {'show': ('hollow',)})
    frames['death4'] = add(keep, deaths[4], {'show': ('hollow',)})
    return frames


# --------------------------------------------------------------------- the table

ENEMIES = {
    # id: builder, frames, standing height in map units, canvas size in map units, pool colour
    'soldier': (build_soldier, soldier_frames, 0.8, 1.0, (0.16, 0.01, 0.01)),
    'zombie': (build_zombie, zombie_frames, 0.78, 1.0, (0.12, 0.02, 0.01)),
    'demon': (build_demon, demon_frames, 0.98, 1.25, (0.14, 0.01, 0.01)),
    'skitter': (build_skitter, skitter_frames, 0.36, 1.0, (0.16, 0.17, 0.03)),
    'boss': (build_boss, boss_frames, 1.62, 2.0, (0.16, 0.01, 0.01)),
    'alien': (build_alien, alien_frames, 1.0, 1.25, (0.04, 0.17, 0.06)),
    'gunner': (build_gunner, gunner_frames, 0.9, 1.15, (0.16, 0.01, 0.01)),
    'hound': (build_hound, hound_frames, 0.5, 1.25, (0.13, 0.015, 0.01)),
    'bloater': (build_bloater, bloater_frames, 0.82, 1.25, (0.08, 0.2, 0.03)),
}
# A bigger pool under some bodies, and things lying round it.
POOL_SCALE = {'bloater': 1.35}
POOL_EXTRA = {'bloater': bloater_goo}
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
    ps = POOL_SCALE.get(eid, 1)
    pool.scale = (1.2 * ps, 0.6 * ps, 1)
    if eid in POOL_EXTRA:
        POOL_EXTRA[eid](pool, pool_color)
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
            rig.label = f'{fname} r{k}'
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
