"""
The built-in monster library of Simple FPS Maker: undead, demons, giant insects and
spiders, aliens, mutants, robots and machines, fantasy creatures and bosses, all
designed for this project.

Each monster is a short recipe on a few reusable bodies built in code from simple
shapes (boxes, cylinders, spheres, cones, flat outlines) on a skeleton of joints:
two-legged figures, many-legged arthropods with legs that reach for the ground,
four-legged beasts, serpents and tentacles, winged fliers, and wheeled, tracked and
legged machines. They are posed for every animation frame and rendered with Blender
in the same light, camera and scale as the enemies in tools/art/enemies.py, whose
helpers this file reuses. No downloaded models, asset libraries, reference images or
AI tools are used.

Two steps:

  node tools/art/blender-queue.mjs tools/art/monsters.py -- tools/art/out/monsters [ids|packs]
      renders the frames (ids: comma-separated monster ids, or pack names such as
      undead, demons, insects, aliens, mutants, robots, fantasy, bosses)

  python tools/art/monsters.py --sheets [ids|packs]
      turns the renders into pixel-art sprite sheets (src/assets/builtin/creatures/
      monsters-<pack>/<id>.png), writes the pack files (monsters-<pack>.json) and the
      review sheets (tools/art/out/monsters/review_*.png).
"""
import json
import math
import os
import random
import sys

try:
    import bpy  # noqa: F401
    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT_DIR = os.path.join(ROOT, 'tools', 'art', 'out', 'monsters')
CREATURE_DIR = os.path.join(ROOT, 'src', 'assets', 'builtin', 'creatures')
R = math.radians

# --------------------------------------------------------------------- packs and the table
# Every monster: how it is built and rendered, and what the game needs to know about it.

PACKS = {
    'undead': 'Undead', 'demons': 'Demons and hellspawn', 'insects': 'Insects and arachnids', 'aliens': 'Alien creatures',
    'mutants': 'Mutants and experiments', 'robots': 'Robots and machines', 'fantasy': 'Fantasy creatures', 'bosses': 'Bosses',
}
BLOOD, ICHOR, GREEN, OIL, NONE = (0.14, 0.01, 0.01), (0.16, 0.17, 0.03), (0.04, 0.17, 0.06), (0.018, 0.017, 0.016), None
PLAYER_RADIUS = 0.24
REG = {}


def creature(mid, pack, name, family, build, frames, height, size, *, tiles=1, pool=BLOOD, blood='blood', tags=(), packs=(),
             radius=0.3, hit=None, stride=0.35, pain=0.4, keep=0, attacks=(), stats=None, temper='hostile', moves='walk', fly=None,
             voice=None, boss=False, notes='', extra=None, icon='idle_r0', burst=None, swims=False, flier=False):
    """Register a monster. height: how tall it stands (map units); size: map units the picture covers."""
    REG[mid] = dict(pack=pack, name=name, family=family, build=build, frames=frames, height=height, size=size, tiles=tiles, pool=pool,
                    blood=blood, tags=list(tags), packs=list(packs), radius=radius, hit=hit or round(height * 8, 1), stride=stride,
                    pain=pain, keep=keep, attacks=list(attacks), stats=stats or {}, temper=temper, moves=moves, fly=fly,
                    voice=voice or {'preset': 'generic', 'pitch': 1.0}, boss=boss, notes=notes, extra=extra or {}, icon=icon,
                    burst=burst, swims=swims, flier=flier or moves == 'fly')


def steps(*seq):
    """('attack0', 0.3), ('attack1', 0.12, True) ... -> the game's attack steps."""
    out = []
    for s in seq:
        st = {'frame': s[0], 'time': s[1]}
        if len(s) > 2 and s[2]:
            st['act'] = True
        out.append(st)
    return out


def melee(radius, reach, seq, cooldown=0.8):
    return {'kind': 'melee', 'steps': steps(*seq), 'minRange': 0, 'maxRange': round(radius + PLAYER_RADIUS + reach, 2), 'cooldown': cooldown}


def shoot(kind, seq, lo=1.2, hi=100, cooldown=1.8, missile=None):
    a = {'kind': kind, 'steps': steps(*seq), 'minRange': lo, 'maxRange': hi, 'cooldown': cooldown}
    if missile:
        a['missile'] = missile
    return a


def leap(seq, lo=0, hi=3.6, cooldown=1.2):
    return {'kind': 'leap', 'steps': steps(*seq), 'minRange': lo, 'maxRange': hi, 'cooldown': cooldown}


def st(health, damage, speed, aggression=60, sight=18):
    return {'health': health, 'damage': damage, 'speed': speed, 'aggression': aggression, 'sight': sight}


# Common attack patterns (frames attack0..attack2 as each recipe draws them).
def swipe(radius, reach=0.45, cd=0.8, t=(0.3, 0.14, 0.3)):
    return melee(radius, reach, [('attack0', t[0]), ('attack1', t[1], True), ('attack2', t[2])], cd)


def fire(missile='fire', cd=2.0, lo=1.6, t=(0.5, 0.16, 0.3), last='attack2'):
    return shoot('fireball', [('attack0', t[0]), ('attack1', t[1], True), (last, t[2])], lo=lo, cooldown=cd, missile=missile)


def gunfire(n=3, cd=1.8, aim='attack0', flash='attack1', lo=0, t0=0.45):
    seq = [(aim, t0)]
    for _ in range(n):
        seq += [(flash, 0.07, True), (aim, 0.11)]
    seq[-1] = (aim, 0.3)
    return shoot('burst', seq, lo=lo, cooldown=cd)


def rockets(n=3, cd=2.6, aim='attack0', flash='attack1', lo=2):
    seq = [(aim, 0.55)]
    for _ in range(n):
        seq += [(flash, 0.14, True), (aim, 0.3)]
    return shoot('volley', seq, lo=lo, cooldown=cd)


def pounce(hi=3.6, cd=1.2, lo=0, t=(0.3, 0.42, 0.3), last='attack2'):
    return leap([('attack0', t[0]), ('attack1', t[1], True), (last, t[2])], lo=lo, hi=hi, cooldown=cd)


# --------------------------------------------------------------------- Blender: shared helpers

if IN_BLENDER:
    os.environ['SFM_ART_LIB'] = '1'
    sys.path.insert(0, HERE)
    import bpy  # noqa: E402,F811
    from mathutils import Euler, Matrix, Vector  # noqa: E402
    import importlib.util

    def _lib(name):
        """Import a sibling art script. Its helpers come first in the file; if something near its end
        fails (another script being edited at the same moment), keep what loaded and carry on."""
        spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, name + '.py'))
        mod = importlib.util.module_from_spec(spec)
        sys.modules[name] = mod
        try:
            spec.loader.exec_module(mod)
        except Exception as e:  # noqa: BLE001
            print(f'monsters.py: {name}.py stopped loading part-way ({type(e).__name__}: {e}); using what loaded', flush=True)
        return mod

    M = _lib('models')
    _only = M.ONLY
    M.ONLY = ['__monsters__']  # enemies.py renders nothing for an id it does not know
    E = _lib('enemies')
    M.ONLY = _only
    OUT = M.OUT
    ARG_ONLY = M.ONLY
    M.scene.cycles.samples = int(os.environ.get('SFM_SAMPLES', 32))
    box, cyl, ball, prism, empty, slab, rod, torus = M.box, M.cyl, M.ball, M.prism, M.empty, M.slab, M.rod, M.torus
    blob, limb, add, merge, mirror, walk = E.blob, E.limb, E.add, E.merge, E.mirror, E.walk

CUR = {'id': ''}


def mt(name, color, metal=0.0, rough=0.55, emit=None, strength=0.0, spec=None):
    """A material of the monster being built (names are kept apart per monster)."""
    return M.mat(f"{CUR['id']}:{name}", color, metal, rough, emit, strength, spec)


def glow(name, color, strength=3.0, base=None):
    return mt(name, base or color, 0.0, 0.4, emit=color, strength=strength)


def flash(parent, loc, size, rot=(0, 0, 0), name='flash'):
    return M.flash_star(parent, loc, size, rot=rot, name=name)


def orb(parent, loc, r, outer, core, name='orb', rings=True):
    """A glowing ball of energy or fire (shown in some frames)."""
    o = empty(name, parent, loc)
    ball(o, r, (0, 0, 0), m=outer, name=name + '_glow')
    ball(o, r * 0.45, (0, -r * 0.5, 0), m=core, name=name + '_core')
    if rings:
        for k in range(3):
            blob(o, r * 1.35, (0, 0, 0), scale=(1.0, 1.0, 0.05), rot=(k * 60, 0, 30), m=outer, name=f'{name}_ring{k}')
    return o


def burst_cloud(parent, loc, size, mats, n=14, seed=5, name='burst', spread=(1, 1, 1)):
    """A cloud of balls flung outwards (gore, gas, fire, sparks)."""
    rnd = random.Random(seed)
    o = empty(name, parent, loc)
    for k in range(n):
        d = Vector((rnd.uniform(-1, 1) * spread[0], rnd.uniform(-1, 0.4) * spread[1], rnd.uniform(-0.5, 1) * spread[2])).normalized()
        ball(o, size * rnd.uniform(0.25, 0.5), tuple(d * size * rnd.uniform(0.3, 1.1)), m=mats[k % len(mats)], name=f'{name}{k}')
    return o


def fire_burst(parent, loc, size, name='boom', seed=7):
    """An explosion: hot core, orange balls of fire, dark smoke."""
    hot = mt('boom_hot', (1.0, 0.8, 0.4), emit=(1.0, 0.75, 0.35), strength=4.0)
    fire_m = mt('boom_fire', (1.0, 0.4, 0.06), emit=(1.0, 0.35, 0.05), strength=2.2)
    smoke = mt('boom_smoke', (0.09, 0.085, 0.08), 0.0, 1.0)
    o = burst_cloud(parent, loc, size, [fire_m, fire_m, smoke, hot], n=16, seed=seed, name=name)
    ball(o, size * 0.45, (0, 0, 0), m=hot, name=name + '_core')
    return o


def sparks(parent, loc, size, name='sparks', seed=3):
    hot = mt('spark_hot', (1.0, 0.9, 0.6), emit=(1.0, 0.85, 0.5), strength=4.0)
    rnd = random.Random(seed)
    o = empty(name, parent, loc)
    for k in range(9):
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 0.3), rnd.uniform(-0.2, 1))).normalized()
        rod(o, d * size * 0.15, d * size * rnd.uniform(0.6, 1.0), size * 0.035, m=hot, name=f'{name}{k}')
    return o


def ring_wave(parent, loc, r, m, name='wave', n=3):
    """Rings spreading forwards (a scream, a shock wave)."""
    o = empty(name, parent, loc)
    for k in range(n):
        torus(o, r * (0.6 + k * 0.45), r * 0.06, (0, -k * r * 0.5, 0), rot=(90, 0, 0), m=m, seg=24, seg2=6, name=f'{name}{k}')
    return o


# --------------------------------------------------------------------- the two-legged body
# Joint names as in enemies.py (hips, spine, neck, head, shR/elR/handR, hipR/knR/anR and
# the left side), so its walks, deaths and mirroring work unchanged. Faces -Y; right is -X.

def biped(rig, m, chest=(0.4, 0.23, 0.3), arm_r=0.068, leg_r=0.1, hip_w=0.1, upper=0.3, fore=0.28, thigh=0.44, shin=0.42,
          torso=1.0, digi=False, hands='box', feet='box', body=True, foot=(0.12, 0.24, 0.08)):
    """
    A two-legged body. torso scales the trunk's height. digi: legs bent like a beast's
    (thigh forward, shin back, standing on long toes). hands: box | claw | none; feet: box |
    claw | hoof | none. body False leaves out the pelvis, belly and chest (skeletons, robots).
    """
    j = rig.joint
    if digi:
        hips_z = (thigh * math.cos(R(28)) + shin * math.cos(R(34)) + 0.1)
    else:
        hips_z = thigh + shin + 0.11
    hips = j('hips', rig.root, (0, 0, hips_z))
    spine = j('spine', hips, (0, 0, 0.06))
    if body:
        box(hips, (2 * hip_w + 0.1, chest[1] * 0.78, 0.14), (0, 0, 0), m=m['legs'], bev=0.03, name='pelvis')
        box(spine, (chest[0] * 0.82, chest[1] * 0.9, 0.22 * torso), (0, 0, 0.11 * torso), m=m['torso'], bev=0.035, name='belly')
        box(spine, chest, (0, 0, 0.36 * torso), m=m['torso'], bev=0.045, name='chest')
    neck = j('neck', spine, (0, 0, 0.36 * torso + chest[2] / 2 + 0.01))
    if body:
        cyl(neck, arm_r * 0.75, 0.09, (0, 0, 0.04), m=m['skin'], seg=12, name='neck', axis='Z')
    j('head', neck, (0, 0, 0.08))
    for side, sx in (('R', -1), ('L', 1)):
        sh = j('sh' + side, spine, (sx * (chest[0] / 2 + arm_r * 0.5), 0, 0.36 * torso + chest[2] / 2 - 0.04))
        if body:
            ball(sh, arm_r * 1.3, (0, 0, -0.01), m=m['torso'], name='shoulder' + side)
        limb(sh, upper, arm_r * 1.1, arm_r * 0.9, m['arm'], 'upper' + side)
        el = j('el' + side, sh, (0, 0, -upper))
        limb(el, fore, arm_r * 0.9, arm_r * 0.7, m['forearm'], 'fore' + side)
        hand = j('hand' + side, el, (0, 0, -fore))
        if hands in ('box', 'claw'):
            hs = arm_r / 0.068
            box(hand, (0.055 * hs, 0.085 * hs, 0.1 * hs), (0, 0, -0.035 * hs), m=m['hand'], bev=0.02 * hs, name='hand' + side)
        if hands == 'claw':
            hs = arm_r / 0.068
            for k, x in enumerate((-0.024, 0.0, 0.024)):
                cyl(hand, 0.012 * hs, 0.07 * hs, (x * hs, -0.025 * hs, -0.11 * hs), rot=(22, 0, 0), m=m.get('claw', m['hand']), r2=0.002, seg=8,
                    name=f'claw{side}{k}', axis='Z')
        hp = j('hip' + side, hips, (sx * hip_w, 0, -0.04), (-28, 0, 0) if digi else (0, 0, 0))
        limb(hp, thigh, leg_r, leg_r * 0.75, m['legs'], 'thigh' + side)
        kn = j('kn' + side, hp, (0, 0, -thigh), (62, 0, 0) if digi else (0, 0, 0))
        if digi:
            ball(kn, leg_r * 0.8, (0, 0, 0), m=m['legs'], name='knee' + side)
        limb(kn, shin, leg_r * 0.8, leg_r * 0.6, m['shin'], 'shin' + side)
        an = j('an' + side, kn, (0, 0, -shin), (-34, 0, 0) if digi else (0, 0, 0))
        fs = leg_r / 0.1
        if feet == 'box':
            box(an, (foot[0] * fs, foot[1] * fs, foot[2] * fs), (0, -0.05 * fs, -0.04 * fs), m=m['feet'], bev=0.02, name='foot' + side)
        elif feet == 'claw':
            box(an, (0.1 * fs, 0.14 * fs, 0.06 * fs), (0, -0.03 * fs, -0.03 * fs), m=m['feet'], bev=0.02, name='foot' + side)
            for k, x in enumerate((-0.035, 0.0, 0.035)):
                cyl(an, 0.014 * fs, 0.11 * fs, (x * fs, -0.14 * fs, -0.045 * fs), rot=(10, 0, 0), m=m.get('claw', m['feet']), r2=0.003, seg=8,
                    name=f'toe{side}{k}', axis='Y')
        elif feet == 'hoof':
            cyl(an, 0.07 * fs, 0.1 * fs, (0, -0.01, -0.05 * fs), m=m['feet'], r2=0.055 * fs, seg=12, name='hoof' + side, axis='Z')
        rig.lengths['sh' + side] = upper
        rig.lengths['el' + side] = fore
        rig.lengths['hip' + side] = thigh
        rig.lengths['kn' + side] = shin
    return hips, spine, rig.joints['head']


def skin_set(skin, dark=None, cloth=None, cloth2=None, feet=None, hand=None, claw=None):
    """The materials a body takes, from a skin and (optional) clothes."""
    dark = dark or skin
    cloth = cloth or skin
    return {'legs': cloth2 or cloth, 'torso': cloth, 'skin': skin, 'arm': skin, 'forearm': skin, 'hand': hand or dark,
            'shin': cloth2 or cloth if cloth is not skin else skin, 'feet': feet or dark, 'claw': claw or dark}


# --------------------------------------------------------------------- heads

def eyes(head, m, y=-0.1, z=0.12, dx=0.042, r=0.016, name='eye', socket=None, scale=(1, 1, 1)):
    for sx in (-1, 1):
        if socket is not None:
            ball(head, r * 1.7, (sx * dx, y + r * 0.9, z), m=socket, name=f'{name}_socket{sx}')
        ball(head, r, (sx * dx, y, z), scale=scale, m=m, name=f'{name}{sx}')


def head_human(head, skin, eye, socket=None, mouth=None, r=0.11, jaw=False):
    ball(head, r, (0, 0, 0.1), scale=(0.9, 1.0, 1.12), m=skin, name='skull')
    eyes(head, eye, y=-r * 0.9, z=0.12, dx=r * 0.37, r=r * 0.09, socket=socket)
    if mouth is not None:
        box(head, (0.06, 0.04, 0.035 if not jaw else 0.06), (0, -r * 0.83, 0.035), m=mouth, bev=0.012, name='mouth')


def head_skull(head, bone, socket, eye, r=0.1, jaw=True):
    """A bare skull: cranium, cheekbones, dark sockets with a glint, teeth and a jaw on its own joint."""
    ball(head, r, (0, 0.01, 0.12), scale=(0.92, 1.05, 1.0), m=bone, name='cranium')
    box(head, (r * 1.3, r * 0.9, r * 0.55), (0, -r * 0.35, 0.05), m=bone, bev=0.02, name='face')
    for sx in (-1, 1):
        ball(head, r * 0.28, (sx * r * 0.38, -r * 0.78, 0.1), scale=(1.0, 0.6, 0.9), m=socket, name=f'socket{sx}')
        ball(head, r * 0.09, (sx * r * 0.38, -r * 0.92, 0.1), m=eye, name=f'glint{sx}')
    prism(head, [(-r * 0.86, 0.06), (-r * 0.92, 0.035), (-r * 0.8, 0.035)], r * 0.25, m=socket, bev=0, name='nose')
    box(head, (r * 0.9, 0.01, r * 0.12), (0, -r * 0.8, 0.012), m=mt('teeth', (0.62, 0.58, 0.48)), bev=0.004, name='teeth')
    if jaw:
        jw = empty('jaw_at', head, (0, -0.01, 0.02))
        box(jw, (r * 1.05, r * 0.85, r * 0.3), (0, -r * 0.4, -0.02), m=bone, bev=0.02, name='jaw')
        return jw


def horns(head, m, at=(0.08, 0.0, 0.18), rot=(-15, -55, 0), seg=((0.045, 0.16, 0.03), (0.03, 0.16, 0.004)), bend=(0, 55, 0), name='horn'):
    """Two curved horns: each a chain of tapered pieces."""
    for sx in (-1, 1):
        parent = empty(f'{name}{sx}', head, (sx * at[0], at[1], at[2]), (rot[0], sx * rot[1], sx * rot[2]))
        for k, (r0, ln, r1) in enumerate(seg):
            cyl(parent, r0, ln, (0, 0, ln / 2), m=m, r2=r1, seg=10, name=f'{name}{sx}_{k}', axis='Z')
            if k + 1 < len(seg):
                parent = empty(f'{name}{sx}_j{k}', parent, (0, 0, ln), (bend[0], sx * bend[1], sx * bend[2]))


def spikes(parent, m, pts, r=0.03, h=0.12, tilt=(-40, 0, 0), name='spike'):
    for k, p in enumerate(pts):
        cyl(parent, r, h, (p[0], p[1], p[2] + h * 0.3), rot=tilt, m=m, r2=0.003, seg=8, name=f'{name}{k}', axis='Z')


# --------------------------------------------------------------------- held things
# A held thing hangs from a joint on the hand (posable) and points along its -Y, which
# is forwards when the arm hangs down.

def held(rig, side, name='wpn', rot=(0, 0, 0), at=(0, 0, -0.07)):
    return rig.joint(name, rig.joints['hand' + side], at, rot)


def sword(p, length=0.6, blade=None, hilt=None, guard=None, width=0.05):
    blade = blade or mt('steel', (0.5, 0.5, 0.52), 0.9, 0.3)
    hilt = hilt or mt('hilt', (0.12, 0.07, 0.04))
    guard = guard or mt('guard', (0.35, 0.28, 0.12), 0.8, 0.4)
    cyl(p, 0.017, 0.15, (0, 0.0, 0), m=hilt, seg=10, name='grip')
    ball(p, 0.025, (0, 0.08, 0), m=guard, name='pommel')
    box(p, (0.16, 0.025, 0.035), (0, -0.08, 0), m=guard, bev=0.008, name='guard')
    w = width / 2
    prism(p, [(-0.09, -w), (-0.09 - length, -w), (-0.13 - length, 0), (-0.09 - length, w), (-0.09, w)], 0.012, m=blade, bev=0.002, name='blade')


def axe(p, length=0.7, head_m=None, haft=None, size=1.0, double=False):
    head_m = head_m or mt('axe_head', (0.3, 0.3, 0.32), 0.85, 0.4)
    haft = haft or mt('haft', (0.22, 0.12, 0.06))
    cyl(p, 0.022, length, (0, -length / 2 + 0.12, 0), m=haft, seg=10, name='haft')
    y0 = -length + 0.18
    s = size
    prism(p, [(y0 + 0.05 * s, 0.0), (y0 - 0.06 * s, 0.0), (y0 - 0.1 * s, -0.2 * s), (y0 + 0.11 * s, -0.2 * s)], 0.02, m=head_m, bev=0.003, name='axe_blade')
    if double:
        prism(p, [(y0 + 0.05 * s, 0.0), (y0 - 0.06 * s, 0.0), (y0 - 0.1 * s, 0.2 * s), (y0 + 0.11 * s, 0.2 * s)], 0.02, m=head_m, bev=0.003, name='axe_blade2')
    box(p, (0.05, 0.13 * s, 0.06), (0, y0, 0.0), m=head_m, bev=0.008, name='axe_socket')


def club(p, length=0.6, r=(0.03, 0.08), m=None, studs=None):
    m = m or mt('club', (0.25, 0.15, 0.08))
    cyl(p, r[0], length, (0, -length / 2 + 0.1, 0), m=m, r2=r[1], seg=10, name='club', axis='Y')
    if studs is not None:
        rnd = random.Random(4)
        for k in range(7):
            a = rnd.uniform(0, math.tau)
            y = -length + 0.1 + rnd.uniform(0.02, 0.2)
            rr = r[1] * 0.95
            cyl(p, 0.012, 0.06, (math.cos(a) * rr, y, math.sin(a) * rr), rot=(0, math.degrees(a) - 90, 0), m=studs, r2=0.002, seg=6,
                name=f'stud{k}', axis='X')


def staff(p, length=1.5, top=0.6, m=None):
    m = m or mt('staff', (0.2, 0.12, 0.07))
    cyl(p, 0.02, length, (0, top - length / 2, 0), m=m, seg=10, name='staff')
    return top


def spear(p, length=1.6, m=None, tip=None, back=0.5):
    m = m or mt('shaft', (0.25, 0.15, 0.08))
    tip = tip or mt('tip', (0.45, 0.45, 0.47), 0.9, 0.3)
    cyl(p, 0.016, length, (0, back - length / 2, 0), m=m, seg=8, name='shaft')
    y = back - length
    prism(p, [(y + 0.02, -0.035), (y - 0.16, 0.0), (y + 0.02, 0.035)], 0.012, m=tip, bev=0.002, name='spear_tip')


def shield_round(rig, side='L', r=0.22, m=None, rim=None, boss_m=None, at=(0, -0.09, -0.14)):
    m = m or mt('shield', (0.25, 0.15, 0.08))
    rim = rim or mt('shield_rim', (0.3, 0.3, 0.3), 0.8, 0.4)
    sj = rig.joint('shield', rig.joints['el' + side], at)
    cyl(sj, r, 0.03, (0, 0, 0), m=m, seg=20, name='shield', axis='Y')
    torus(sj, r, 0.014, (0, 0, 0), rot=(90, 0, 0), m=rim, seg=24, seg2=6, name='shield_rim')
    ball(sj, r * 0.22, (0, -0.02, 0), scale=(1, 0.6, 1), m=boss_m or rim, name='shield_boss')
    return sj


def bow(rig, side='L', m=None, string=None, size=1.0):
    """A bow held upright in the fist, its back towards the target."""
    m = m or mt('bow', (0.22, 0.12, 0.05))
    string = string or mt('string', (0.6, 0.58, 0.5))
    bj = rig.joint('bow', rig.joints['hand' + side], (0, 0, -0.06), (90, 0, 0))
    s = size
    for sy, nm in ((1, 'up'), (-1, 'down')):
        rod(bj, (0, 0, 0), (0, sy * 0.28 * s, -0.08 * s), 0.016, m=m, r2=0.012, seg=8, name='limb_' + nm + '0')
        rod(bj, (0, sy * 0.28 * s, -0.08 * s), (0, sy * 0.5 * s, 0.0), 0.012, m=m, r2=0.007, seg=8, name='limb_' + nm + '1')
    rod(bj, (0, 0.5 * s, 0.0), (0, -0.5 * s, 0.0), 0.003, m=string, seg=4, name='string')
    return bj


# --------------------------------------------------------------------- poses for two-legged bodies

def legs_still(spread=4, knee=6):
    return {'hipR': (-2, 0, -spread), 'hipL': (-2, 0, spread), 'knR': (knee, 0, 0), 'knL': (knee, 0, 0)}


def death_fall(side=1, extra=None, back=False):
    """The enemies' fall: hit, knees go, down sideways, still (a pool shows in the last two)."""
    return E.death_humanoid(side=side, extra=extra)


def death_back(extra=None, pool=True):
    """Thrown backwards: arms up, knees buckle, falls flat on its back."""
    f = [
        {'spine': (-16, 0, 0), 'head': (-25, 0, 0), 'shR': (-60, 0, -40), 'shL': (-60, 0, 40), 'knR': (12, 0, 0), 'knL': (12, 0, 0)},
        {'spine': (-20, 0, 0), 'head': (-20, 0, 0), 'hipR': (-40, 0, 0), 'knR': (85, 0, 0), 'hipL': (-30, 0, 0), 'knL': (80, 0, 0),
         'shR': (-120, 0, -40), 'shL': (-110, 0, 40)},
        {'root': (-50, 0, -40), 'spine': (-10, 0, 0), 'head': (-15, 0, 0), 'hipR': (-30, 0, 0), 'knR': (50, 0, 0), 'hipL': (-20, 0, 0),
         'knL': (35, 0, 0), 'shR': (-150, 0, -50), 'shL': (-140, 0, 55)},
        {'root': (-86, 0, -80), 'head': (8, 0, 0), 'hipR': (-10, 0, 0), 'knR': (20, 0, 0), 'knL': (10, 0, 0),
         'shR': (-160, 0, -70), 'shL': (-150, 0, 75), 'show': ('pool',) if pool else ()},
        {'root': (-90, 0, -84), 'head': (12, 8, 0), 'hipR': (-6, 0, -4), 'knR': (12, 0, 0), 'knL': (6, 0, 0),
         'shR': (-165, 0, -75), 'shL': (-150, 0, 80), 'elR': (-20, 0, 0), 'show': ('pool',) if pool else ()},
    ]
    return [merge(p, extra or {}) for p in f]


def death_kneel(extra=None, pool=True):
    """Drops to its knees, then falls forwards on its face."""
    f = [
        {'spine': (20, 0, 0), 'head': (30, 0, 0), 'shR': (25, 0, -20), 'shL': (25, 0, 20), 'knR': (20, 0, 0), 'knL': (20, 0, 0)},
        {'@root': (0, 0, -0.32), 'hipR': (-80, 0, 0), 'knR': (150, 0, 0), 'hipL': (-80, 0, 0), 'knL': (150, 0, 0), 'spine': (25, 0, 0),
         'head': (25, 0, 0), 'shR': (10, 0, -15), 'shL': (10, 0, 15)},
        {'@root': (0, 0, -0.3), 'root': (40, 0, 40), 'hipR': (-60, 0, 0), 'knR': (120, 0, 0), 'hipL': (-60, 0, 0), 'knL': (120, 0, 0),
         'spine': (20, 0, 0), 'shR': (-50, 0, -20), 'shL': (-50, 0, 20)},
        {'root': (86, 0, 80), 'hipR': (-10, 0, 0), 'knR': (30, 0, 0), 'knL': (20, 0, 0), 'head': (-20, 10, 0),
         'shR': (-160, 0, -30), 'shL': (-150, 0, 30), 'show': ('pool',) if pool else ()},
        {'root': (90, 0, 84), 'hipR': (-6, 0, 0), 'knR': (16, 0, 0), 'knL': (10, 0, 0), 'head': (-22, 20, 0),
         'shR': (-165, 0, -38), 'shL': (-150, 0, 35), 'show': ('pool',) if pool else ()},
    ]
    return [merge(p, extra or {}) for p in f]


def run_cycle(swing=34, knee=70, arm=40, lean=18, elbow=70):
    """Four running poses: long strides, knees high, arms pumping, leaning in."""
    a = {'hipR': (-swing, 0, 0), 'knR': (knee * 0.25, 0, 0), 'hipL': (swing * 0.9, 0, 0), 'knL': (knee, 0, 0),
         'shR': (arm, 0, -6), 'shL': (-arm, 0, 6), 'elR': (-elbow, 0, 0), 'elL': (-elbow, 0, 0), 'spine': (lean, 0, 0), '@root': (0, 0, 0.02)}
    b = {'hipR': (6, 0, 0), 'knR': (10, 0, 0), 'hipL': (-swing * 0.7, 0, 0), 'knL': (knee * 1.4, 0, 0),
         'shR': (4, 0, -6), 'shL': (-4, 0, 6), 'elR': (-elbow, 0, 0), 'elL': (-elbow, 0, 0), 'spine': (lean, 0, 0), '@root': (0, 0, -0.01)}
    return [a, b, mirror(a), mirror(b)]


def humanoid_set(stance, walks, attacks, pain, deaths):
    """A frame table: idle (the stance), walk0-3, attack frames, pain, death0-4."""
    frames = {'idle': stance}
    for k, w in enumerate(walks):
        frames[f'walk{k}'] = w
    for k, a in enumerate(attacks):
        frames[f'attack{k}'] = a
    frames['pain'] = pain
    for k, d in enumerate(deaths):
        frames[f'death{k}'] = d
    return frames


# ===================================================================== UNDEAD

# --------------------------------------------------------------------- runner (fast zombie)
# A lean, fresh corpse in a torn tank top and jeans that sprints on all fours' worth of
# strength: hunched, twitchy, it pounces from a few cells away and claws up close.

def build_undead_runner(rig):
    skin = mt('skin', (0.3, 0.31, 0.26), rough=0.7)
    dark = mt('skin_dark', (0.16, 0.16, 0.13), rough=0.8)
    shirt = mt('shirt', (0.3, 0.07, 0.05), rough=0.9)
    jeans = mt('jeans', (0.08, 0.1, 0.15), rough=0.9)
    gore = mt('gore', (0.25, 0.015, 0.012), rough=0.35)
    socket = mt('socket', (0.03, 0.02, 0.02))
    eye = glow('eye', (1.0, 0.88, 0.55), 1.4)
    m = skin_set(skin, dark, cloth=shirt, cloth2=jeans, feet=mt('shoe', (0.05, 0.04, 0.035)))
    hips, spine, head = biped(rig, m, chest=(0.35, 0.2, 0.28), arm_r=0.055, leg_r=0.085, hip_w=0.09, upper=0.31, fore=0.3)
    # Rips in the shirt (skin showing), blood down the front, a torn sleeve stump.
    for k, (x, z, s) in enumerate(((-0.08, 0.42, 0.07), (0.09, 0.22, 0.09), (-0.05, 0.08, 0.06))):
        box(spine, (s, 0.012, s * 0.7), (x, -0.105, z), m=skin if k != 1 else gore, bev=0.004, name=f'rip{k}')
    box(spine, (0.12, 0.012, 0.2), (0.02, -0.106, 0.33), m=gore, bev=0.004, name='blood_bib')
    box(hips, (0.27, 0.19, 0.05), (0, 0, 0.05), m=mt('belt', (0.05, 0.04, 0.03)), bev=0.01, name='belt')
    for side in ('R', 'L'):
        box(rig.joints['el' + side], (0.08, 0.08, 0.06), (0, 0, -0.12), m=gore, bev=0.02, name='wound' + side)
    head_human(head, skin, eye, socket=socket, mouth=gore, r=0.1, jaw=True)
    box(head, (0.08, 0.02, 0.06), (0, -0.088, -0.005), m=gore, bev=0.008, name='chin_blood')
    for x, z in ((-0.05, 0.17), (0.04, 0.19)):
        ball(head, 0.03, (x, 0.03, z), m=dark, name=f'scab{x}')


def frames_undead_runner():
    stance = {'spine': (24, 0, 0), 'neck': (-6, 0, 0), 'head': (-24, 8, 0), 'shR': (-24, 0, -10), 'shL': (-14, 0, 12), 'elR': (-30, 0, 0),
              'elL': (-40, 0, 0), 'hipR': (-22, 0, -4), 'hipL': (-14, 0, 6), 'knR': (34, 0, 0), 'knL': (28, 0, 0), 'anR': (-10, 0, 0), 'anL': (-12, 0, 0)}
    walks = [add(w, {'head': (-30, 0, 0), 'neck': (-6, 0, 0)}) for w in run_cycle(swing=36, knee=80, arm=46, lean=28, elbow=60)]
    frames = {'idle': stance}
    for k, w in enumerate(walks):
        frames[f'walk{k}'] = w
    frames['attack0'] = {'@root': (0, 0, -0.14), 'spine': (40, 0, 0), 'head': (-40, 0, 0), 'hipR': (-60, 0, -6), 'hipL': (-60, 0, 6),
                         'knR': (110, 0, 0), 'knL': (110, 0, 0), 'anR': (-40, 0, 0), 'anL': (-40, 0, 0), 'shR': (40, 0, -14), 'shL': (40, 0, 14),
                         'elR': (-30, 0, 0), 'elL': (-30, 0, 0)}
    frames['attack1'] = {'@root': (0, -0.06, 0.16), 'spine': (26, 0, 0), 'head': (-30, 0, 0), 'shR': (-110, 0, 12), 'shL': (-110, 0, -12),
                         'elR': (-20, 0, 0), 'elL': (-20, 0, 0), 'hipR': (20, 0, 0), 'knR': (80, 0, 0), 'hipL': (-30, 0, 0), 'knL': (100, 0, 0)}
    frames['attack2'] = add(stance, {'spine': (10, -24, 0), 'shR': (-80, 0, 50), 'elR': (-10, 0, 0), 'shL': (10, 0, 20), 'head': (8, 10, 0)})
    frames['pain'] = add(stance, {'spine': (-30, 0, 8), 'head': (-20, -16, 0), 'shR': (30, 0, -30), 'shL': (20, 0, 30), 'knR': (-10, 0, 0)})
    for k, d in enumerate(death_kneel()):
        frames[f'death{k}'] = d
    return frames


creature('undead_runner', 'undead', 'Runner', 'Zombies', build_undead_runner, frames_undead_runner, 0.74, 1.0,
         tags=['zombie', 'fast', 'sprinter', 'infected'], packs=['horror', 'urban', 'survival'], radius=0.27, hit=6.0, stride=0.5, pain=0.45,
         attacks=[melee(0.27, 0.4, [('attack2', 0.12, True), ('idle_r0', 0.22)], 0.45), pounce(hi=3.8, cd=1.6, lo=1.4)],
         stats=st(40, 10, 4.4, 90, 16), voice={'preset': 'screamer', 'pitch': 1.1},
         notes='A fresh corpse that sprints, pounces from a few cells away and claws up close. Fragile.')


# ===================================================================== FANTASY

# --------------------------------------------------------------------- orc
# A broad grey-green brute with jutting tusks, a top-knot, leather harness and a heavy
# iron axe. Chops up close; tough.

def head_orc(head, skin, dark, tusk, eye, hair):
    ball(head, 0.12, (0, 0.01, 0.1), scale=(1.0, 1.0, 0.98), m=skin, name='skull')
    box(head, (0.21, 0.07, 0.045), (0, -0.085, 0.14), m=dark, bev=0.018, name='brow')
    box(head, (0.19, 0.12, 0.08), (0, -0.065, 0.02), m=skin, bev=0.03, name='jaw')
    box(head, (0.05, 0.05, 0.05), (0, -0.115, 0.085), m=dark, bev=0.015, name='nose')
    box(head, (0.11, 0.012, 0.02), (0, -0.127, 0.035), m=mt('mouth', (0.04, 0.02, 0.015)), bev=0.004, name='mouth')
    eyes(head, eye, y=-0.11, z=0.11, dx=0.045, r=0.014)
    for sx in (-1, 1):
        cyl(head, 0.017, 0.07, (sx * 0.055, -0.12, 0.06), rot=(-8, sx * 12, 0), m=tusk, r2=0.003, seg=8, name=f'tusk{sx}', axis='Z')
        cyl(head, 0.03, 0.09, (sx * 0.13, 0.0, 0.12), rot=(0, sx * 70, 0), m=skin, r2=0.004, seg=8, name=f'ear{sx}', axis='Z')
    ball(head, 0.045, (0, 0.06, 0.21), m=hair, name='topknot')
    cyl(head, 0.022, 0.16, (0, 0.11, 0.17), rot=(-55, 0, 0), m=hair, r2=0.01, seg=8, name='tail', axis='Z')


def build_fantasy_orc(rig):
    skin = mt('skin', (0.14, 0.19, 0.08), rough=0.6)
    dark = mt('skin_dark', (0.07, 0.1, 0.04), rough=0.7)
    leather = mt('leather', (0.16, 0.09, 0.045), rough=0.75)
    leather2 = mt('leather_dark', (0.07, 0.045, 0.025), rough=0.8)
    iron = mt('iron', (0.2, 0.2, 0.21), 0.8, 0.45)
    tusk = mt('tusk', (0.62, 0.56, 0.42), rough=0.5)
    eye = glow('eye', (1.0, 0.45, 0.08), 3.0)
    m = skin_set(skin, dark, cloth=skin, cloth2=leather2, feet=leather2)
    m['torso'] = skin
    hips, spine, head = biped(rig, m, chest=(0.52, 0.3, 0.34), arm_r=0.085, leg_r=0.12, hip_w=0.12, upper=0.31, fore=0.3, thigh=0.4, shin=0.38)
    for x in (-0.11, 0.11):
        ball(spine, 0.12, (x, -0.11, 0.42), scale=(1.0, 0.45, 0.75), m=skin, name=f'pec{x}')
    # A crossed harness, a wide belt with an iron buckle, a hide kilt front and back.
    for sx in (-1, 1):
        box(spine, (0.06, 0.34, 0.5), (0, 0, 0.32), rot=(0, sx * 32, 0), m=leather, bev=0.01, name=f'strap{sx}')
    box(hips, (0.4, 0.31, 0.09), (0, 0, 0.05), m=leather, bev=0.02, name='belt')
    box(hips, (0.12, 0.03, 0.08), (0, -0.165, 0.05), m=iron, bev=0.01, name='buckle')
    for y, nm in ((-0.12, 'front'), (0.12, 'back')):
        box(hips, (0.26, 0.03, 0.3), (0, y, -0.13), m=leather2, bev=0.012, name='kilt_' + nm)
    # An iron pauldron on the left shoulder, a bracer on each wrist.
    sl = rig.joints['shL']
    ball(sl, 0.13, (0.02, 0, 0.02), scale=(1.1, 1.05, 0.8), m=iron, name='pauldron')
    spikes(sl, tusk, [(0.04, -0.03, 0.08), (0.08, 0.03, 0.06)], r=0.02, h=0.08, tilt=(0, 25, 0), name='pspike')
    for side in ('R', 'L'):
        box(rig.joints['el' + side], (0.13, 0.13, 0.13), (0, 0, -0.17), m=leather, bev=0.02, name='bracer' + side)
    head_orc(head, skin, dark, tusk, eye, mt('hair', (0.03, 0.025, 0.02)))
    axe(held(rig, 'R', rot=(-14, 0, 0)), length=0.78, head_m=iron, size=1.25)


def frames_fantasy_orc():
    stance = {'spine': (10, 0, 0), 'head': (-12, 0, 0), 'shR': (-16, 0, -12), 'elR': (-55, 0, 0), 'shL': (4, 0, 16), 'elL': (-28, 0, 0),
              'hipR': (-6, 0, -7), 'hipL': (-2, 0, 7), 'knR': (14, 0, 0), 'knL': (10, 0, 0)}
    up = {k: v for k, v in stance.items() if not k.startswith(('hip', 'kn'))}
    walks = [add(up, w, {'shR': (-w.get('shR', (0, 0, 0))[0], 0, 0)}) for w in walk(swing=22, knee=40, arm=20, lean=0)]
    wind = add(stance, {'shR': (-150, 0, 6), 'elR': (-30, 0, 0), 'spine': (-18, 18, 0), 'head': (10, -10, 0), 'shL': (-40, 0, 24), 'elL': (-30, 0, 0)})
    chop = add(stance, {'shR': (-60, 0, 14), 'elR': (40, 0, 0), 'spine': (22, -16, 0), 'head': (-6, 8, 0), 'shL': (12, 0, 20), 'hipR': (-14, 0, 0), 'knR': (16, 0, 0)})
    follow = add(stance, {'shR': (-10, 0, 20), 'elR': (40, 0, 0), 'spine': (30, -22, 0), 'head': (-14, 10, 0), 'shL': (20, 0, 18), 'knR': (22, 0, 0), 'knL': (18, 0, 0)})
    pain = add(stance, {'spine': (-26, 0, 0), 'head': (-24, 0, 0), 'shR': (20, 0, -20), 'shL': (16, 0, 30)})
    deaths = death_fall(side=1, extra={'wpn': (40, 0, 0)})
    deaths[0] = merge(deaths[0], {'head': (-35, 0, 0), 'shR': (-120, 0, -20), 'shL': (-140, 0, 20)})
    return humanoid_set(stance, walks, [wind, chop, follow], pain, deaths)


creature('fantasy_orc', 'fantasy', 'Orc', 'Orcs and goblins', build_fantasy_orc, frames_fantasy_orc, 0.86, 1.15,
         tags=['orc', 'brute', 'axe', 'tusks'], packs=['fantasy'], radius=0.34, hit=7.0, stride=0.4, pain=0.3,
         attacks=[swipe(0.34, 0.55, 0.9, t=(0.4, 0.14, 0.32))], stats=st(130, 22, 1.9, 70, 16), voice={'preset': 'orc', 'pitch': 1.0},
         notes='Broad, tusked, leather harness and a heavy iron axe. Chops up close.')


# --------------------------------------------------------------------- skeletons
# A bare skeleton on the same two-legged rig: bone limbs, a ribcage of rings, a jaw that
# drops. It does not bleed; when it dies it falls into a heap.

def skeleton_body(rig, bone, socket, eye, scale=1.0, arm_r=0.03, leg_r=0.034, thick=1.0):
    m = {'legs': bone, 'torso': bone, 'skin': bone, 'arm': bone, 'forearm': bone, 'hand': bone, 'shin': bone, 'feet': bone, 'claw': bone}
    hips, spine, head = biped(rig, m, chest=(0.36, 0.2, 0.3), arm_r=arm_r * thick, leg_r=leg_r * thick, hip_w=0.09, body=False,
                              foot=(0.09, 0.2, 0.05))
    ball(hips, 0.12, (0, 0, -0.01), scale=(1.15, 0.65, 0.55), m=bone, name='pelvis')
    cyl(spine, 0.03 * thick, 0.56, (0, 0.05, 0.26), m=bone, seg=8, name='backbone', axis='Z')
    for k in range(5):
        z = 0.24 + k * 0.065
        w = 0.13 + 0.035 * math.sin(math.pi * (k + 0.5) / 5.6)
        ring = torus(spine, w, 0.013 * thick, (0, 0.0, z), m=bone, seg=18, seg2=6, name=f'rib{k}')
        ring.scale = (1.0, 0.72, 1.0)
    box(spine, (0.04, 0.03, 0.22), (0, -0.12, 0.42), m=bone, bev=0.01, name='sternum')
    box(spine, (0.4, 0.04, 0.035), (0, 0.0, 0.6), m=bone, bev=0.012, name='collar')
    cyl(rig.joints['neck'], 0.022 * thick, 0.1, (0, 0, 0.04), m=bone, seg=8, name='neck', axis='Z')
    for side in ('R', 'L'):
        for jn in ('el', 'kn'):
            ball(rig.joints[jn + side], (0.034 if jn == 'el' else 0.042) * thick, (0, 0, 0), m=bone, name=f'{jn}ball{side}')
        ball(rig.joints['sh' + side], 0.04 * thick, (0, 0, 0), m=bone, name='shball' + side)
    jaw = head_skull(head, bone, socket, eye, r=0.1)
    rig.joints['jaw'] = jaw
    rig.rest['jaw'] = (Vector(jaw.location), Vector((0, 0, 0)))
    return hips, spine, head


def build_undead_skeleton_warrior(rig):
    bone = mt('bone', (0.55, 0.5, 0.4), rough=0.6)
    socket = mt('socket', (0.02, 0.015, 0.012))
    eye = glow('eye', (0.35, 0.9, 1.0), 2.2)
    rust = mt('rust', (0.22, 0.12, 0.07), 0.6, 0.65)
    cloth = mt('rag', (0.16, 0.05, 0.05), rough=0.95)
    hips, spine, head = skeleton_body(rig, bone, socket, eye)
    box(hips, (0.3, 0.2, 0.05), (0, 0, 0.04), m=mt('belt', (0.08, 0.05, 0.03)), bev=0.01, name='belt')
    box(hips, (0.16, 0.02, 0.3), (0, -0.1, -0.14), m=cloth, bev=0.005, name='tabard')
    # A dented helm with a nose guard, rusted.
    ball(head, 0.112, (0, 0.012, 0.19), scale=(1.03, 1.08, 0.66), m=rust, name='helm')
    box(head, (0.022, 0.016, 0.09), (0, -0.108, 0.13), m=rust, bev=0.006, name='nasal')
    box(spine, (0.3, 0.22, 0.04), (0, 0, 0.62), m=rust, bev=0.012, name='gorget')
    ball(rig.joints['shR'], 0.08, (0, 0, 0.02), scale=(1.1, 1.0, 0.7), m=rust, name='spaulder')
    sword(held(rig, 'R', rot=(-8, 0, 0)), length=0.55, blade=mt('blade', (0.45, 0.42, 0.38), 0.75, 0.45), hilt=mt('hilt', (0.1, 0.06, 0.04)), guard=rust)
    shield_round(rig, 'L', r=0.2, m=mt('wood', (0.2, 0.12, 0.06)), rim=rust, at=(0.02, -0.08, -0.15))


def frames_undead_skeleton_warrior():
    stance = {'spine': (6, 0, 0), 'head': (-6, 6, 0), 'shR': (-20, 0, -10), 'elR': (-55, 0, 0), 'shL': (-30, 0, 14), 'elL': (-70, 0, 0),
              'hipR': (-4, 0, -5), 'hipL': (-2, 0, 5), 'knR': (8, 0, 0), 'knL': (6, 0, 0), 'jaw': (8, 0, 0)}
    up = {k: v for k, v in stance.items() if not k.startswith(('hip', 'kn'))}
    walks = []
    for k, w in enumerate(walk(swing=22, knee=36, arm=0, lean=0)):
        jerk = (0, 8 * (1 if k == 0 else -1 if k == 2 else 0), 0)
        walks.append(add(up, w, {'head': jerk, 'jaw': (6 * (k % 2), 0, 0)}))
    wind = add(stance, {'shR': (-140, 0, -30), 'elR': (-40, 0, 0), 'spine': (-8, 20, 0), 'shL': (-50, 0, 10), 'jaw': (14, 0, 0)})
    slash = add(stance, {'shR': (-70, 0, 40), 'elR': (10, 0, 0), 'spine': (14, -20, 0), 'shL': (-10, 0, 10), 'jaw': (20, 0, 0)})
    follow = add(stance, {'shR': (-20, 0, 50), 'elR': (10, 0, 0), 'spine': (18, -26, 0), 'shL': (0, 0, 10)})
    pain = add(stance, {'spine': (-20, 0, 8), 'head': (-30, 20, 0), 'jaw': (28, 0, 0), 'shL': (10, 0, 30), 'shR': (20, 0, -30)})
    # Death: rattles, the knees fold, it drops in a heap and the skull tips off.
    d = [add(stance, {'spine': (20, 0, 0), 'head': (30, 0, 0), 'jaw': (30, 0, 0), 'shR': (30, 0, -20), 'shL': (20, 0, 30)})]
    d.append({'@root': (0, 0, -0.3), 'hipR': (-80, 0, -10), 'knR': (150, 0, 0), 'hipL': (-80, 0, 10), 'knL': (150, 0, 0), 'spine': (30, 0, 0),
              'head': (35, 0, 0), 'jaw': (30, 0, 0), 'shR': (20, 0, -30), 'shL': (20, 0, 30)})
    d.append({'@root': (0, 0, -0.42), 'root': (30, 0, 10), 'hipR': (-90, 0, -30), 'knR': (160, 0, 0), 'hipL': (-90, 0, 30), 'knL': (160, 0, 0),
              'spine': (40, 0, 0), 'head': (40, 30, 0), 'jaw': (35, 0, 0), 'shR': (-30, 0, -60), 'shL': (-30, 0, 60)})
    heap = {'@root': (0, 0, -0.52), 'root': (70, 0, 20), 'hipR': (-100, 0, -40), 'knR': (165, 0, 0), 'hipL': (-100, 0, 40), 'knL': (165, 0, 0),
            'spine': (40, 0, 20), '@head': (0.18, -0.05, -0.12), 'head': (60, 40, 0), 'jaw': (40, 0, 0), 'shR': (-60, 0, -80), 'shL': (-40, 0, 80)}
    d.append(heap)
    d.append(add(heap, {'head': (20, 30, 0), 'jaw': (-10, 0, 0)}))
    return humanoid_set(stance, walks, [wind, slash, follow], pain, d)


creature('undead_skeleton_warrior', 'undead', 'Skeleton warrior', 'Skeletons', build_undead_skeleton_warrior, frames_undead_skeleton_warrior, 0.78, 1.0,
         pool=None, blood='none', tags=['skeleton', 'sword', 'shield', 'bones'], packs=['fantasy', 'horror'], radius=0.27, hit=6.2, stride=0.38,
         pain=0.35, attacks=[swipe(0.27, 0.5, 0.8, t=(0.34, 0.13, 0.28))], stats=st(70, 14, 1.8, 65, 16), voice={'preset': 'skeleton', 'pitch': 1.0},
         notes='Rusted helm, sword and round shield; cold blue eyes. Falls into a heap of bones.')


# ===================================================================== ARTHROPODS
# Many-legged bodies. Each leg is two parts (leg<side><i>, knee<side><i>) that reach for
# a spot on the ground (two-joint IK, as the Skitter's do); a table lists where each leg
# joins the body and where its foot rests. Legs step in two alternating groups.

def leg_table(pairs, attach, feet):
    """pairs legs per side: attach[i] = (x, y, z) on the body (left side), feet[i] = (x, y) foot rest (left side)."""
    out = []
    for side, sx in (('R', -1), ('L', 1)):
        for i in range(pairs):
            ax, ay, az = attach[i]
            fx, fy = feet[i]
            out.append((side, sx, i, (sx * ax, ay, az), (sx * fx, fy)))
    return out


def arthro_legs(rig, parent, table, up, down, r, m, knee_m=None, tip_m=None, prefix=''):
    for side, sx, i, at, foot in table:
        nm = f'{prefix}leg{side}{i}'
        u = rig.joint(nm, parent, at)
        ball(u, r * 1.1, (0, 0, 0), m=knee_m or m, name=nm + '_hip')
        limb(u, up, r, r * 0.78, m, nm + '_up')
        k = rig.joint(f'{prefix}knee{side}{i}', u, (0, 0, -up))
        ball(k, r * 0.9, (0, 0, 0), m=knee_m or m, name=nm + '_kn')
        limb(k, down * 0.72, r * 0.78, r * 0.45, m, nm + '_down')
        cyl(k, r * 0.45, down * 0.3, (0, 0, -down * 0.86), m=tip_m or m, r2=r * 0.12, seg=8, name=nm + '_tip', axis='Z')
        rig.lengths[nm] = up
        rig.lengths[f'{prefix}knee{side}{i}'] = down


GAIT = [(-1, 1.0, 1, 0.0), (0, 0.0, 0, 0.7), (1, 0.0, -1, 1.0), (0, 0.7, 0, 0.0)]  # (dy A, lift A, dy B, lift B)


def feet_at(table, k=None, stride=0.18, lift=0.08, spread=1.0, move=None, raise_=None):
    """Foot spots for walk frame k (None: standing). move[(side, i)] = (dx, dy); raise_[(side, i)] = dz."""
    feet = {}
    for side, sx, i, at, (fx, fy) in table:
        dy = dz = 0.0
        if k is not None:
            ya, za, yb, zb = GAIT[k]
            a = (i + (0 if side == 'L' else 1)) % 2 == 0
            dy, dz = ((ya, za) if a else (yb, zb))
            dy *= stride / 2
            dz *= lift
        mx, my = (move or {}).get((side, i), (0, 0))
        feet[(side, i)] = (fx * spread + mx, fy + dy + my, dz + (raise_ or {}).get((side, i), 0))
    return feet


def legs_reach(table, feet, pole=(0.3, 0.0, 0.7), prefix=''):
    return [(f'{prefix}leg{side}{i}', f'{prefix}knee{side}{i}', ('ground', feet[(side, i)]), (sx * pole[0], pole[1], pole[2]))
            for side, sx, i, at, f in table]


def legs_fk(table, out=30, fold=60, yaw=(-45, -15, 15, 45), up=0, prefix='', over=False):
    """Legs set by angle (no reaching): spread out by `out`, knees folded by `fold` (down, or with over
    curling on up and in over the body), fanned by yaw."""
    pose = {}
    n = len(table) // 2
    for side, sx, i, at, f in table:
        yw = yaw[min(i, len(yaw) - 1)] if n == len(yaw) else (-40 + 80 * i / max(1, n - 1))
        pose[f'{prefix}leg{side}{i}'] = (up, -sx * out, sx * yw)
        pose[f'{prefix}knee{side}{i}'] = (0, (-sx if over else sx) * fold, 0)
    return pose


def bug_death(table, curl_on_back=True, extra=None, body='body', drop=0.15, fan=(-45, -15, 15, 45)):
    """Flinch, drop with legs splayed, roll over, lie on its back with the legs curled up."""
    e = extra or {}
    d0 = add({f'@{body}': (0, 0, -0.03), body: (8, 0, 6)}, e.get(0, {}), {'ik': legs_reach(table, feet_at(table, spread=1.2))})
    d1 = add({f'@{body}': (0, 0, -drop), body: (0, 0, 8)}, legs_fk(table, out=88, fold=10, yaw=fan), e.get(1, {}))
    d2 = add({body: (4, 6, 10)}, legs_fk(table, out=112, fold=55, yaw=fan, over=True), e.get(2, {}))
    d3 = add({body: (6, 8, 12)}, legs_fk(table, out=128, fold=92, yaw=fan, over=True), e.get(3, {}), {'show': ('pool',)})
    d4 = add({body: (6, 8, 12)}, legs_fk(table, out=132, fold=104, yaw=fan, over=True), e.get(4, {}), {'show': ('pool',)})
    return [d0, d1, d2, d3, d4] if curl_on_back else [d0, d1, d1, d1, d1]


def bug_frames(table, stance=None, walk_extra=None, attacks=(), pain=None, deaths=None, stride=0.18, lift=0.08, spread=1.0, pole=(0.3, 0.0, 0.7)):
    stance = stance or {}
    frames = {'idle': add(stance, {'ik': legs_reach(table, feet_at(table, spread=spread), pole)})}
    for k in range(4):
        bob = {'@body': (0, 0, 0.012 * (k % 2))}
        frames[f'walk{k}'] = add(stance, bob, (walk_extra or (lambda k: {}))(k), {'ik': legs_reach(table, feet_at(table, k, stride, lift, spread), pole)})
    for k, a in enumerate(attacks):
        frames[f'attack{k}'] = a
    frames['pain'] = pain
    for k, d in enumerate(deaths):
        frames[f'death{k}'] = d
    return frames


# --------------------------------------------------------------------- spiders
# One spider body, several kinds: a round front body with a cluster of eyes and two
# fangs, a big abdomen, eight long legs with high knees.

SPIDERS = {
    #           scale, leg up, leg down, abdomen, body h, colours: body, abdomen, legs, knees, marking, eyes
    'giant': dict(s=1.0, up=0.4, down=0.5, abd=1.0, h=0.3, body=(0.12, 0.08, 0.05), abdc=(0.14, 0.09, 0.055), leg=(0.1, 0.065, 0.04),
                  knee=(0.3, 0.2, 0.12), mark=(0.42, 0.3, 0.16), eye=(1.0, 0.15, 0.05), hair=True),
    'armored': dict(s=1.0, up=0.4, down=0.48, abd=0.9, h=0.32, body=(0.12, 0.035, 0.025), abdc=(0.1, 0.03, 0.02), leg=(0.08, 0.025, 0.02),
                    knee=(0.5, 0.46, 0.38), mark=(0.52, 0.48, 0.4), eye=(1.0, 0.6, 0.1), plates=True),
    'venom': dict(s=0.85, up=0.38, down=0.48, abd=1.1, h=0.28, body=(0.025, 0.025, 0.03), abdc=(0.02, 0.02, 0.025), leg=(0.03, 0.03, 0.035),
                  knee=(0.6, 0.03, 0.02), mark=(0.8, 0.04, 0.02), eye=(0.6, 1.0, 0.2), venom=True),
    'jumper': dict(s=0.62, up=0.3, down=0.3, abd=0.85, h=0.24, body=(0.035, 0.035, 0.04), abdc=(0.03, 0.03, 0.035), leg=(0.04, 0.04, 0.045),
                   knee=(0.7, 0.7, 0.66), mark=(0.75, 0.74, 0.7), eye=(0.1, 0.8, 0.7), big_eyes=True, hair=True, thick=1.6),
    'spiderling': dict(s=0.42, up=0.36, down=0.46, abd=1.0, h=0.3, body=(0.32, 0.27, 0.22), abdc=(0.36, 0.3, 0.24), leg=(0.22, 0.18, 0.14),
                       knee=(0.45, 0.4, 0.33), mark=(0.12, 0.08, 0.06), eye=(1.0, 0.1, 0.05)),
}


def spider_table(s):
    return leg_table(4, [(0.08 * s, -0.11 * s, 0.0), (0.1 * s, -0.04 * s, 0.0), (0.1 * s, 0.03 * s, 0.0), (0.08 * s, 0.09 * s, 0.0)],
                     [(0.4 * s, -0.55 * s), (0.62 * s, -0.2 * s), (0.62 * s, 0.16 * s), (0.42 * s, 0.5 * s)])


def spider_parts(rig, P, prefix=''):
    """The spider's body on joint body (and abdomen, head, jawR/jawL)."""
    s = P['s']
    shell = mt('shell', P['body'], 0.1, 0.45)
    abd_m = mt('abdomen', P['abdc'], 0.05, 0.5)
    leg_m = mt('leg', P['leg'], 0.05, 0.5)
    knee_m = mt('knee', P['knee'], 0.05, 0.5)
    mark = mt('mark', P['mark'], 0.0, 0.45)
    eye = glow('eye', P['eye'], 2.2)
    fang = mt('fang', (0.05, 0.04, 0.035), 0.2, 0.3)
    body = rig.joint(prefix + 'body', rig.root, (0, 0, P['h'] * s))
    ball(body, 1.0, (0, -0.04 * s, 0.0), scale=(0.15 * s, 0.19 * s, 0.11 * s), m=shell, name='ceph')
    a = P['abd']
    abd = rig.joint(prefix + 'abdomen', body, (0, 0.12 * s, 0.04 * s))
    c = (0, 0.2 * s * a, 0.06 * s)
    rr = (0.23 * s * a, 0.29 * s * a, 0.2 * s * a)
    ball(abd, 1.0, c, scale=rr, m=abd_m, name='abdomen')
    if P.get('venom'):  # an hourglass-like red mark on the belly and a red band on top
        for k, (dy, w) in enumerate(((-0.08, 0.6), (0.08, 0.6))):
            p = E.on_ellipsoid(c, rr, (0, dy * 4, -1))
            blob(abd, 0.07 * s * a, tuple(p), scale=(w, 1.0, 0.3), m=mark, name=f'hour{k}')
        for k in range(3):
            p = E.on_ellipsoid(c, rr, (0, -0.55 + k * 0.5, 1))
            blob(abd, 0.075 * s, tuple(p), scale=(1.3, 0.75, 0.35), m=mark, name=f'dot{k}')
        for sx in (-1, 1):
            p = E.on_ellipsoid(c, rr, (sx, 0.1, 0.25))
            blob(abd, 0.06 * s, tuple(p), scale=(0.35, 1.6, 0.8), m=mark, name=f'flank{sx}')
    elif P.get('plates'):
        for k in range(4):
            p = E.on_ellipsoid(c, rr, (0, -0.6 + k * 0.45, 1))
            ball(abd, 0.16 * s * a, tuple(p), scale=(1.2, 0.55, 0.4), m=mark, name=f'plate{k}')
        ball(body, 0.13 * s, (0, -0.05 * s, 0.06 * s), scale=(1.1, 1.2, 0.5), m=mark, name='ceph_plate')
        spikes(abd, knee_m, [tuple(E.on_ellipsoid(c, rr, (sx * 0.7, -0.2 + k * 0.5, 0.7))) for sx in (-1, 1) for k in range(2)],
               r=0.04 * s, h=0.16 * s, tilt=(0, 0, 0), name='aspike')
        spikes(body, knee_m, [(sx * 0.07 * s, -0.04 * s, 0.07 * s) for sx in (-1, 1)], r=0.03 * s, h=0.1 * s, tilt=(0, 0, 0), name='cspike')
    elif P.get('big_eyes'):  # pale bands across the abdomen and a spot on the front body
        for k in range(3):
            p = E.on_ellipsoid(c, rr, (0, -0.55 + k * 0.5, 1))
            blob(abd, 0.1 * s * a, tuple(p), scale=(2.0 - k * 0.4, 0.45, 0.35), m=mark, name=f'band{k}')
        ball(body, 0.06 * s, (0, -0.02 * s, 0.09 * s), scale=(1.4, 1.0, 0.4), m=mark, name='spot')
    else:  # a pale chevron pattern down the back
        for k in range(3):
            p = E.on_ellipsoid(c, rr, (0, -0.5 + k * 0.5, 1))
            blob(abd, 0.07 * s * a, tuple(p), scale=(1.6 - k * 0.3, 0.5, 0.3), m=mark, name=f'chev{k}')
    if P.get('hair'):
        rnd = random.Random(2)
        for k in range(14):
            d = (rnd.uniform(-1, 1), rnd.uniform(-0.6, 1), rnd.uniform(0.0, 1))
            p = E.on_ellipsoid(c, rr, d)
            cyl(abd, 0.012 * s, 0.06 * s, tuple(p), rot=(rnd.uniform(-40, 40), rnd.uniform(-40, 40), 0), m=leg_m, r2=0.002, seg=5, name=f'hair{k}', axis='Z')
    head = rig.joint(prefix + 'head', body, (0, -0.19 * s, 0.01 * s))
    if P.get('big_eyes'):
        for sx in (-1, 1):
            ball(head, 0.045 * s, (sx * 0.037 * s, -0.035 * s, 0.035 * s), m=mt('eye_dark', (0.01, 0.015, 0.015), 0.3, 0.1), name=f'big_eye{sx}')
            ball(head, 0.014 * s, (sx * 0.03 * s, -0.075 * s, 0.05 * s), m=eye, name=f'glint{sx}')
        eyes(head, eye, y=-0.01 * s, z=0.075 * s, dx=0.07 * s, r=0.016 * s)
    else:
        for x, z, r in ((-0.03, 0.045, 0.022), (0.03, 0.045, 0.022), (-0.06, 0.03, 0.015), (0.06, 0.03, 0.015),
                        (-0.02, 0.075, 0.013), (0.02, 0.075, 0.013), (-0.065, 0.065, 0.012), (0.065, 0.065, 0.012)):
            ball(head, r * s, (x * s, -0.02 * s, z * s), m=eye, name=f'eye{x}{z}')
    for side, sx in (('R', -1), ('L', 1)):
        jw = rig.joint(prefix + 'jaw' + side, head, (sx * 0.035 * s, -0.03 * s, -0.02 * s))
        cyl(jw, 0.028 * s, 0.09 * s, (0, -0.01 * s, -0.04 * s), m=shell, r2=0.02 * s, seg=10, name='chelicera' + side, axis='Z')
        cyl(jw, 0.014 * s, 0.07 * s, (sx * -0.008 * s, -0.025 * s, -0.11 * s), rot=(-30, 0, sx * -20), m=fang, r2=0.002, seg=8, name='fang' + side, axis='Z')
        palp = rig.joint(prefix + 'palp' + side, head, (sx * 0.06 * s, -0.02 * s, -0.01 * s), (-70, 0, sx * -10))
        limb(palp, 0.1 * s, 0.018 * s, 0.014 * s, leg_m, 'palp' + side)
        cyl(palp, 0.016 * s, 0.08 * s, (0, -0.03 * s, -0.12 * s), rot=(50, 0, 0), m=knee_m, r2=0.008 * s, seg=8, name='palp_end' + side, axis='Z')
    arthro_legs(rig, body, spider_table(s), P['up'] * s, P['down'] * s, 0.028 * s * P.get('thick', 1.25 if P.get('plates') else 1.0), leg_m, knee_m, prefix=prefix)
    return body, head


def make_spider(kind):
    P = SPIDERS[kind]
    s = P['s']
    table = spider_table(s)
    st_ = s * 0.36

    def build(rig):
        spider_parts(rig, P)
        if P.get('venom'):
            spit = orb(rig.joints['head'], (0, -0.12 * s, -0.08 * s), 0.07 * s, glow('venom', (0.35, 1.0, 0.1), 1.2), glow('venom_hot', (0.7, 1.0, 0.4), 2.0), name='spit')
            rig.parts['spit'] = spit

    def frames():
        stance = {'abdomen': (-6, 0, 0), 'palpR': (-10, 0, 0), 'palpL': (-10, 0, 0)}
        open_ = {'jawR': (0, 0, -30), 'jawL': (0, 0, 30), 'palpR': (-50, 0, -20), 'palpL': (-50, 0, 20)}
        front = {('R', 0): (0.05 * s, -0.05 * s), ('L', 0): (-0.05 * s, -0.05 * s)}
        rear = add(stance, open_, {'body': (-30, 0, 0), '@body': (0, 0.06 * s, 0.14 * s), 'abdomen': (22, 0, 0),
                                   'ik': legs_reach(table, feet_at(table, move={**front, ('R', 1): (0, 0.05 * s), ('L', 1): (0, 0.05 * s)},
                                                                     raise_={('R', 0): 0.5 * s, ('L', 0): 0.5 * s}))})
        strike = add(stance, {'body': (14, 0, 0), '@body': (0, -0.14 * s, -0.06 * s), 'jawR': (0, 0, 10), 'jawL': (0, 0, -10), 'head': (12, 0, 0),
                              'ik': legs_reach(table, feet_at(table, spread=1.05, move={('R', 0): (0.08 * s, -0.25 * s), ('L', 0): (-0.08 * s, -0.25 * s)}))})
        recover = add(stance, open_, {'body': (-8, 0, 0), '@body': (0, 0.0, 0.04 * s), 'ik': legs_reach(table, feet_at(table, spread=1.05))})
        attacks = [rear, strike, recover]
        if P.get('venom'):
            spit = add(rear, {'show': ('spit',)})
            attacks = [rear, strike, recover, spit]
        if kind in ('jumper', 'spiderling'):
            crouch = add(stance, open_, {'@body': (0, 0.04 * s, -0.12 * s), 'body': (-10, 0, 0), 'ik': legs_reach(table, feet_at(table, spread=0.9))})
            jump = add(stance, open_, {'@body': (0, -0.1 * s, 0.22 * s), 'body': (-14, 0, 0),
                                       'ik': legs_reach(table, feet_at(table, spread=0.85, move={('R', 0): (0.1 * s, -0.3 * s), ('L', 0): (-0.1 * s, -0.3 * s),
                                                                                                 ('R', 3): (0.05 * s, 0.25 * s), ('L', 3): (-0.05 * s, 0.25 * s)},
                                                                       raise_={(sd, i): 0.12 * s for sd in 'RL' for i in range(4)}))})
            attacks = [crouch, jump, strike]
        pain = add(stance, open_, {'@body': (0, 0.04 * s, -0.06 * s), 'body': (8, 0, 8), 'abdomen': (-14, 0, 10),
                                   'ik': legs_reach(table, feet_at(table, spread=1.15))})
        deaths = bug_death(table, extra={0: open_, 1: {'jawR': (0, 0, -30), 'jawL': (0, 0, 30)}})
        return bug_frames(table, stance, lambda k: {'abdomen': (0, 0, 4 * (1 if k < 2 else -1))}, attacks, pain, deaths, stride=st_, lift=0.09 * s)

    return build, frames


b, f = make_spider('giant')
creature('bug_giant_spider', 'insects', 'Giant spider', 'Spiders', b, f, 0.48, 1.6, pool=ICHOR, blood='ichor',
         tags=['spider', 'giant', 'arachnid', 'cave'], packs=['horror', 'fantasy', 'survival'], radius=0.45, hit=3.8, stride=0.32, pain=0.35,
         attacks=[swipe(0.45, 0.45, 0.9, t=(0.34, 0.14, 0.3))], stats=st(110, 18, 3.0, 75, 16), voice={'preset': 'spider', 'pitch': 0.8},
         extra={'pool_at': 'body', 'pool_scale': 1.5}, notes='Hairy brown giant spider with a chevron-marked abdomen and red eyes. Rears and bites.')
b, f = make_spider('armored')
creature('bug_armored_spider', 'insects', 'Armoured spider', 'Spiders', b, f, 0.5, 1.6, pool=ICHOR, blood='ichor',
         tags=['spider', 'armored', 'plated', 'arachnid'], packs=['horror', 'fantasy', 'scifi'], radius=0.45, hit=4.0, stride=0.32, pain=0.15,
         attacks=[swipe(0.45, 0.45, 1.0, t=(0.4, 0.14, 0.34))], stats=st(220, 20, 2.2, 60, 16), voice={'preset': 'spider', 'pitch': 0.65},
         extra={'pool_at': 'body', 'pool_scale': 1.5}, notes='A dark red-brown spider armoured in pale bone plates, with spikes on its back and abdomen. Slow and very tough.')
b, f = make_spider('venom')
creature('bug_venom_spider', 'insects', 'Venomous spider', 'Spiders', b, f, 0.42, 1.4, pool=ICHOR, blood='ichor',
         tags=['spider', 'venom', 'poison', 'black', 'arachnid'], packs=['horror', 'survival', 'fantasy'], radius=0.4, hit=3.4, stride=0.3, pain=0.4,
         attacks=[swipe(0.4, 0.4, 0.9, t=(0.3, 0.14, 0.3)),
                  shoot('fireball', [('attack0', 0.3), ('attack3', 0.2, True), ('attack2', 0.3)], lo=1.6, cooldown=2.2, missile='bolt')],
         stats=st(70, 14, 3.2, 70, 18), voice={'preset': 'spider', 'pitch': 1.0}, extra={'pool_at': 'body', 'pool_scale': 1.3},
         notes='Glossy black spider with red marks and green eyes. Bites, and spits venom from a distance.')
b, f = make_spider('jumper')
creature('bug_jumping_spider', 'insects', 'Jumping spider', 'Spiders', b, f, 0.3, 1.0, pool=ICHOR, blood='ichor',
         tags=['spider', 'jumping', 'fast', 'arachnid'], packs=['horror', 'survival', 'fantasy'], radius=0.3, hit=2.6, stride=0.24, pain=0.5,
         attacks=[pounce(hi=4.0, cd=1.0, t=(0.26, 0.4, 0.25))], stats=st(35, 9, 4.6, 90, 16), voice={'preset': 'spider', 'pitch': 1.4},
         extra={'pool_at': 'body', 'pool_scale': 0.7}, notes='A stocky black jumping spider banded in white, with two big dark front eyes that glint teal. Leaps at you.')
b, f = make_spider('spiderling')
creature('bug_spiderling', 'insects', 'Skittering spider', 'Spiders', b, f, 0.22, 0.75, pool=ICHOR, blood='ichor',
         tags=['spider', 'small', 'fast', 'arachnid'], packs=['horror', 'survival', 'fantasy'], radius=0.2, hit=1.8, stride=0.18, pain=0.6,
         attacks=[pounce(hi=2.6, cd=0.8, t=(0.2, 0.34, 0.2))], stats=st(12, 5, 4.8, 95, 12), voice={'preset': 'spider', 'pitch': 1.8},
         extra={'pool_at': 'body', 'pool_scale': 0.5}, notes='A small pale spider that skitters in fast and leaps. Weak alone; comes in numbers.')


# --------------------------------------------------------------------- giant scorpion
# Eight legs, two big pincers on arms, a segmented tail curled over the back with a
# glowing stinger. Snaps with the pincers and strikes with the tail.

SCORP_TABLE = leg_table(4, [(0.11, -0.12, 0.0), (0.12, -0.04, 0.0), (0.12, 0.04, 0.0), (0.11, 0.12, 0.0)],
                        [(0.42, -0.32), (0.5, -0.08), (0.5, 0.16), (0.44, 0.4)])


def build_bug_scorpion(rig):
    shell = mt('shell', (0.24, 0.14, 0.06), 0.15, 0.4)
    dark = mt('shell_dark', (0.1, 0.06, 0.03), 0.15, 0.45)
    pale = mt('pale', (0.42, 0.3, 0.15), 0.1, 0.45)
    eye = glow('eye', (1.0, 0.2, 0.05), 2.5)
    sting = glow('sting', (1.0, 0.5, 0.1), 1.2, base=(0.5, 0.25, 0.05))
    body = rig.joint('body', rig.root, (0, 0, 0.24))
    ball(body, 1.0, (0, -0.05, 0.0), scale=(0.17, 0.2, 0.09), m=shell, name='carapace')
    for k in range(4):
        ball(body, 1.0, (0, 0.1 + k * 0.08, 0.0), scale=(0.17 - k * 0.012, 0.06, 0.08), m=shell if k % 2 else dark, name=f'seg{k}')
    head = rig.joint('head', body, (0, -0.22, 0.0))
    eyes(head, eye, y=-0.02, z=0.06, dx=0.03, r=0.016)
    for side, sx in (('R', -1), ('L', 1)):
        arm = rig.joint('arm' + side, head, (sx * 0.08, -0.0, -0.01), (-80, 0, sx * 30))
        limb(arm, 0.2, 0.035, 0.03, shell, 'arm' + side)
        fore = rig.joint('fore' + side, arm, (0, 0, -0.2), (0, sx * 70, 0))
        limb(fore, 0.16, 0.032, 0.04, shell, 'fore' + side)
        claw = rig.joint('claw' + side, fore, (0, 0, -0.16), (0, sx * -40, 0))
        ball(claw, 0.07, (0, 0, -0.06), scale=(0.8, 0.7, 1.3), m=shell, name='palm' + side)
        cyl(claw, 0.03, 0.14, (sx * 0.02, 0, -0.17), m=dark, r2=0.005, seg=8, name='finger' + side, axis='Z')
        pin = rig.joint('pin' + side, claw, (sx * -0.03, 0, -0.08))
        cyl(pin, 0.024, 0.13, (0, 0, -0.06), rot=(0, sx * 10, 0), m=pale, r2=0.004, seg=8, name='thumb' + side, axis='Z')
    # The tail: six segments from the back end, each tipped further up and forwards.
    parent, ln = body, 0.1
    tail_at = (0, 0.4, 0.02)
    for k in range(6):
        t = rig.joint(f'tail{k}', parent, tail_at if k == 0 else (0, 0, ln), (-50 if k == 0 else 30, 0, 0))
        ball(t, 0.055 - k * 0.004, (0, 0, ln * 0.5), scale=(1.0, 1.0, 1.25), m=shell if k % 2 == 0 else dark, name=f'tail{k}')
        parent = t
    stinger = rig.joint('stinger', parent, (0, 0, 0.1), (20, 0, 0))
    ball(stinger, 0.05, (0, 0, 0.02), m=sting, name='bulb')
    cyl(stinger, 0.018, 0.09, (0, 0, 0.08), rot=(30, 0, 0), m=dark, r2=0.002, seg=8, name='barb', axis='Z')
    arthro_legs(rig, body, SCORP_TABLE, 0.24, 0.3, 0.022, dark, shell)


def frames_bug_scorpion():
    t = SCORP_TABLE
    stance = {'armR': (0, 0, 0), 'pinR': (0, -8, 0), 'pinL': (0, 8, 0)}
    snap_open = {'pinR': (0, -30, 0), 'pinL': (0, 30, 0)}
    tail_up = {f'tail{k}': (-8, 0, 0) for k in range(1, 6)}
    a0 = add(stance, snap_open, tail_up, {'armR': (-30, 0, 20), 'armL': (-30, 0, -20), 'body': (-10, 0, 0), '@body': (0, 0.04, 0.05),
                                          'ik': legs_reach(t, feet_at(t, spread=1.08))})
    strike = {f'tail{k}': (14, 0, 0) for k in range(1, 6)}
    a1 = add(stance, strike, {'tail0': (25, 0, 0), 'armR': (20, 0, 10), 'armL': (20, 0, -10), 'body': (8, 0, 0), '@body': (0, -0.08, -0.02),
                              'ik': legs_reach(t, feet_at(t, spread=1.05))})
    a2 = add(stance, {'armR': (-50, 0, 30), 'armL': (-50, 0, -30), 'pinR': (0, 10, 0), 'pinL': (0, -10, 0), '@body': (0, -0.05, 0.0),
                      'ik': legs_reach(t, feet_at(t))})
    pain = add(stance, snap_open, {'body': (-6, 0, 10), '@body': (0, 0.04, -0.03), 'tail1': (15, 0, 0), 'ik': legs_reach(t, feet_at(t, spread=1.15))})
    # the tail (rest: tilted up and back, each piece curling forward) drops flat, straightens out and swings off to one side,
    # so the death frames (seen from above) show it lying on the ground instead of pointing away from the camera
    flop = {'tail0': (-40, 0, 62), **{f'tail{k}': (-30, 0, 0) for k in range(1, 6)}}
    deaths = bug_death(t, extra={0: snap_open, 2: {'tail0': (-22, 0, 35), **{f'tail{k}': (-18, 0, 0) for k in range(1, 6)}}, 3: flop, 4: flop},
                       fan=(-55, -20, 20, 55))
    return bug_frames(t, stance, lambda k: {'tail3': (0, 0, 5 * (1 if k < 2 else -1)), 'armR': (5 * (k % 2), 0, 0), 'armL': (-5 * (k % 2), 0, 0)},
                      [a0, a1, a2], pain, deaths, stride=0.2, lift=0.06, pole=(0.3, 0.0, 0.6))


creature('bug_giant_scorpion', 'insects', 'Giant scorpion', 'Scorpions', build_bug_scorpion, frames_bug_scorpion, 0.5, 1.7, pool=ICHOR, blood='ichor',
         tags=['scorpion', 'giant', 'desert', 'arachnid', 'stinger'], packs=['survival', 'fantasy', 'ancient', 'horror'], radius=0.45, hit=4.0, stride=0.3,
         pain=0.3, attacks=[melee(0.45, 0.5, [('attack0', 0.34), ('attack1', 0.14, True), ('attack0', 0.25)], 1.0),
                            melee(0.45, 0.3, [('attack2', 0.14, True), ('idle_r0', 0.2)], 0.6)],
         stats=st(150, 20, 2.4, 70, 16), voice={'preset': 'insect', 'pitch': 0.7}, extra={'pool_at': 'body', 'pool_scale': 1.5},
         notes='Amber shell, two big pincers, a curled tail with a glowing stinger. Snaps up close and strikes with the tail.')


# --------------------------------------------------------------------- six-legged insects
# Ants, beetles and roaches share a body: head, thorax, a rear part, six legs.

INSECT_TABLE = leg_table(3, [(0.06, -0.06, -0.02), (0.07, 0.0, -0.02), (0.06, 0.06, -0.02)], [(0.4, -0.36), (0.48, 0.02), (0.42, 0.4)])


def insect_table(s):
    return leg_table(3, [(0.06 * s, -0.06 * s, -0.02 * s), (0.07 * s, 0.0, -0.02 * s), (0.06 * s, 0.06 * s, -0.02 * s)],
                     [(0.4 * s, -0.36 * s), (0.48 * s, 0.02 * s), (0.42 * s, 0.4 * s)])


def antennae(rig, head, m, at=(0.03, -0.06, 0.05), length=0.25, s=1.0, droop=-40):
    for side, sx in (('R', -1), ('L', 1)):
        a = rig.joint('ant' + side, head, (sx * at[0] * s, at[1] * s, at[2] * s), (droop, 0, sx * -25))
        cyl(a, 0.012 * s, length * 0.5 * s, (0, 0, length * 0.25 * s), m=m, seg=6, name='ant_a' + side, axis='Z')
        b = rig.joint('antb' + side, a, (0, 0, length * 0.5 * s), (60, 0, 0))
        cyl(b, 0.01 * s, length * 0.5 * s, (0, 0, length * 0.25 * s), m=m, r2=0.005, seg=6, name='ant_b' + side, axis='Z')


def make_insect(kind):
    s = {'ant': 1.0, 'soldier_ant': 1.15, 'guardian_ant': 1.45, 'beetle': 1.1, 'bomb_beetle': 0.85, 'roach': 1.3}[kind]
    stout = kind in ('beetle', 'bomb_beetle')
    table = insect_table(s) if not stout else leg_table(3, [(0.09 * s, -0.07 * s, -0.03 * s), (0.1 * s, 0.0, -0.03 * s), (0.09 * s, 0.07 * s, -0.03 * s)],
                                                       [(0.34 * s, -0.3 * s), (0.4 * s, 0.02 * s), (0.36 * s, 0.32 * s)])

    def build(rig):
        if kind in ('ant', 'soldier_ant', 'guardian_ant'):
            soldier = kind in ('soldier_ant', 'guardian_ant')
            guard = kind == 'guardian_ant'
            shell = mt('shell', (0.2, 0.05, 0.03) if not soldier else (0.3, 0.13, 0.03) if guard else (0.05, 0.045, 0.04), 0.35 if guard else 0.1, 0.35)
            dark = mt('dark', (0.08, 0.02, 0.015) if not soldier else (0.05, 0.025, 0.01) if guard else (0.02, 0.02, 0.02), 0.1, 0.4)
            jaw_m = mt('mandible', (0.12, 0.05, 0.02), 0.2, 0.35)
            eye = glow('eye', (1.0, 0.8, 0.1) if not soldier else (1.0, 0.55, 0.05) if guard else (1.0, 0.2, 0.05), 3.0)
            body = rig.joint('body', rig.root, (0, 0, 0.3 * s))
            ball(body, 1.0, (0, 0.0, 0.02 * s), scale=(0.08 * s, 0.14 * s, 0.07 * s), m=shell, name='thorax')
            gas = rig.joint('abdomen', body, (0, 0.13 * s, 0.02 * s))
            ball(gas, 0.03 * s, (0, 0.0, 0), m=dark, name='petiole')
            ball(gas, 1.0, (0, 0.17 * s, 0.04 * s), scale=(0.13 * s, 0.18 * s, 0.12 * s), m=shell, name='gaster')
            for k in range(3):
                ball(gas, 1.0, (0, 0.08 * s + k * 0.08 * s, 0.07 * s + 0.03 * s * math.sin(k)), scale=(0.135 * s, 0.03 * s, 0.1 * s), m=dark, name=f'band{k}')
            head = rig.joint('head', body, (0, -0.15 * s, 0.05 * s))
            hs = 1.35 if soldier else 1.0
            ball(head, 1.0, (0, -0.05 * s, 0.0), scale=(0.1 * s * hs, 0.09 * s * hs, 0.08 * s * hs), m=shell, name='head')
            eyes(head, eye, y=-0.06 * s, z=0.03 * s, dx=0.075 * s * hs, r=0.018 * s, scale=(0.7, 1.0, 1.2))
            for side, sx in (('R', -1), ('L', 1)):
                jw = rig.joint('jaw' + side, head, (sx * 0.05 * s * hs, -0.12 * s * hs, -0.02 * s), (0, 0, sx * 20))
                rod(jw, (0, 0, 0), (sx * 0.02 * s, -0.1 * s * hs, -0.01 * s), 0.02 * s * hs, m=jaw_m, r2=0.016 * s * hs, name='mandible' + side)
                rod(jw, (sx * 0.02 * s, -0.1 * s * hs, -0.01 * s), (sx * -0.05 * s * hs, -0.15 * s * hs, -0.02 * s), 0.016 * s * hs, m=jaw_m, r2=0.003,
                    name='mandible_tip' + side)
            antennae(rig, head, dark, at=(0.04, -0.1, 0.06), length=0.3, s=s)
            if soldier:
                for k, y in enumerate((-0.04, 0.04)):
                    cyl(body, 0.02 * s, 0.08 * s, (0, y * s, 0.08 * s), rot=(-20, 0, 0), m=dark, r2=0.003, seg=8, name=f'tspike{k}', axis='Z')
            if guard:  # the nest's guardian: a crest of armour over the head, bone spikes down the thorax and the gaster
                bone = mt('bone', (0.75, 0.66, 0.48), rough=0.5)
                ball(head, 1.0, (0, 0.0, 0.05 * s), scale=(0.15 * s, 0.11 * s, 0.05 * s), m=dark, name='crest')
                for sx in (-1, 1):
                    cyl(head, 0.022 * s, 0.11 * s, (sx * 0.1 * s, 0.03 * s, 0.08 * s), rot=(30, sx * -40, 0), m=bone, r2=0.003, seg=8, name=f'crest_horn{sx}', axis='Z')
                for k in range(4):
                    cyl(gas, 0.022 * s, 0.09 * s, (0, 0.06 * s + k * 0.075 * s, 0.15 * s + 0.02 * s * math.sin(k + 1)), rot=(-25, 0, 0), m=bone, r2=0.003, seg=8,
                        name=f'gspike{k}', axis='Z')
                for k, y in enumerate((-0.07, 0.07)):
                    box(body, (0.13 * s, 0.07 * s, 0.03 * s), (0, y * s, 0.075 * s), m=dark, bev=0.01 * s, name=f'tplate{k}')
            arthro_legs(rig, body, table, 0.3 * s, 0.38 * s, 0.02 * s, dark, shell)
        elif kind in ('beetle', 'bomb_beetle'):
            bomb = kind == 'bomb_beetle'
            shell = mt('shell', (0.04, 0.12, 0.08) if not bomb else (0.2, 0.08, 0.02), 0.6, 0.3)
            dark = mt('dark', (0.02, 0.03, 0.03), 0.3, 0.4)
            eye = glow('eye', (1.0, 0.85, 0.2), 3.0)
            body = rig.joint('body', rig.root, (0, 0, 0.22 * s))
            ball(body, 1.0, (0, -0.04 * s, 0.0), scale=(0.11 * s, 0.08 * s, 0.07 * s), m=dark, name='pronotum_base')
            ball(body, 1.0, (0, -0.06 * s, 0.03 * s), scale=(0.13 * s, 0.09 * s, 0.07 * s), m=shell, name='pronotum')
            el = rig.joint('abdomen', body, (0, 0.03 * s, 0.02 * s))
            if bomb:
                ball(el, 1.0, (0, 0.17 * s, 0.05 * s), scale=(0.2 * s, 0.24 * s, 0.17 * s), m=glow('sac', (1.0, 0.45, 0.05), 1.6, base=(0.9, 0.4, 0.05)), name='sac')
                for sx in (-1, 1):
                    ball(el, 1.0, (sx * 0.08 * s, 0.15 * s, 0.09 * s), scale=(0.1 * s, 0.2 * s, 0.13 * s), rot=None, m=shell, name=f'wingcase{sx}') if False else \
                        blob(el, 1.0, (sx * 0.09 * s, 0.14 * s, 0.1 * s), scale=(0.08 * s, 0.17 * s, 0.1 * s), rot=(0, sx * 25, 0), m=shell, name=f'wingcase{sx}')
            else:
                ball(el, 1.0, (0, 0.17 * s, 0.03 * s), scale=(0.17 * s, 0.24 * s, 0.15 * s), m=shell, name='elytra')
                box(el, (0.008 * s, 0.4 * s, 0.02 * s), (0, 0.17 * s, 0.175 * s), m=dark, bev=0.003, name='seam')
            head = rig.joint('head', body, (0, -0.15 * s, 0.0))
            ball(head, 1.0, (0, -0.03 * s, 0.0), scale=(0.075 * s, 0.06 * s, 0.055 * s), m=dark, name='head')
            eyes(head, eye, y=-0.06 * s, z=0.02 * s, dx=0.06 * s, r=0.013 * s)
            if not bomb:  # a forward horn
                hj = rig.joint('horn', head, (0, -0.07 * s, 0.04 * s), (48, 0, 0))
                cyl(hj, 0.035 * s, 0.22 * s, (0, 0, 0.1 * s), m=shell, r2=0.008 * s, seg=10, name='horn', axis='Z')
                cyl(hj, 0.016 * s, 0.1 * s, (0, 0.03 * s, 0.22 * s), rot=(-45, 0, 0), m=shell, r2=0.003, seg=8, name='horn_tip', axis='Z')
            for side, sx in (('R', -1), ('L', 1)):
                jw = rig.joint('jaw' + side, head, (sx * 0.035 * s, -0.08 * s, -0.02 * s), (0, 0, sx * 20))
                cyl(jw, 0.014 * s, 0.07 * s, (0, -0.03 * s, 0), rot=(0, 0, sx * -30), m=dark, r2=0.003, seg=8, name='mandible' + side)
            antennae(rig, head, dark, at=(0.04, -0.06, 0.03), length=0.16, s=s)
            arthro_legs(rig, body, table, 0.2 * s, 0.24 * s, 0.034 * s, dark, shell)
            if bomb:
                rig.parts['boom'] = fire_burst(el, (0, 0.17 * s, 0.05 * s), 0.35 * s)
        else:  # roach
            shell = mt('shell', (0.2, 0.08, 0.025), 0.2, 0.25)
            dark = mt('dark', (0.08, 0.035, 0.015), 0.1, 0.35)
            pale = mt('pale', (0.35, 0.22, 0.1), 0.1, 0.4)
            sore = mt('sore', (0.45, 0.4, 0.12), 0.0, 0.4)
            eye = glow('eye', (0.9, 1.0, 0.4), 1.5)
            body = rig.joint('body', rig.root, (0, 0, 0.2 * s))
            ball(body, 1.0, (0, -0.1 * s, 0.02 * s), scale=(0.15 * s, 0.1 * s, 0.05 * s), m=pale, name='pronotum')
            ball(body, 1.0, (0, -0.1 * s, 0.035 * s), scale=(0.12 * s, 0.075 * s, 0.045 * s), m=shell, name='pronotum_mark')
            ab = rig.joint('abdomen', body, (0, 0.0, 0.0))
            for sx in (-1, 1):
                blob(ab, 1.0, (sx * 0.06 * s, 0.14 * s, 0.03 * s), scale=(0.09 * s, 0.25 * s, 0.05 * s), rot=(0, sx * 6, sx * 4), m=shell, name=f'wing{sx}')
            ball(ab, 1.0, (0, 0.13 * s, -0.01 * s), scale=(0.13 * s, 0.24 * s, 0.05 * s), m=dark, name='belly')
            for k, (x, y) in enumerate(((-0.05, 0.05), (0.06, 0.18), (-0.02, 0.26))):
                ball(ab, 0.03 * s, (x * s, y * s, 0.075 * s), scale=(1.0, 1.2, 0.5), m=sore, name=f'growth{k}')
            for sx in (-1, 1):
                cyl(ab, 0.012 * s, 0.12 * s, (sx * 0.04 * s, 0.4 * s, 0.0), rot=(-80, 0, sx * 15), m=dark, r2=0.002, seg=6, name=f'cercus{sx}', axis='Z')
            head = rig.joint('head', body, (0, -0.2 * s, -0.01 * s))
            ball(head, 1.0, (0, -0.02 * s, 0.0), scale=(0.06 * s, 0.05 * s, 0.045 * s), m=dark, name='head')
            eyes(head, eye, y=-0.04 * s, z=0.02 * s, dx=0.045 * s, r=0.013 * s)
            antennae(rig, head, dark, at=(0.02, -0.05, 0.03), length=0.6, s=s, droop=-70)
            arthro_legs(rig, body, table, 0.26 * s, 0.34 * s, 0.018 * s, dark, pale)

    def frames():
        stance = {}
        if kind in ('ant', 'soldier_ant', 'guardian_ant', 'beetle', 'bomb_beetle'):
            open_ = {'jawR': (0, 0, -25), 'jawL': (0, 0, 25)}
            shut = {'jawR': (0, 0, 15), 'jawL': (0, 0, -15)}
        else:
            open_, shut = {}, {}
        a0 = add(open_, {'body': (-12, 0, 0), '@body': (0, 0.04 * s, 0.05 * s), 'head': (-10, 0, 0), 'ik': legs_reach(table, feet_at(table, spread=1.05))})
        a1 = add(shut, {'body': (10, 0, 0), '@body': (0, -0.1 * s, -0.02 * s), 'head': (15, 0, 0),
                        'ik': legs_reach(table, feet_at(table, spread=1.05, move={('R', 0): (0.04 * s, -0.12 * s), ('L', 0): (-0.04 * s, -0.12 * s)}))})
        a2 = add(open_, {'body': (-4, 0, 0), 'ik': legs_reach(table, feet_at(table))})
        if kind == 'beetle':
            a0 = add(a0, {'horn': (-20, 0, 0)})
            a1 = add(a1, {'horn': (25, 0, 0), 'body': (6, 0, 0)})
        if kind in ('ant', 'soldier_ant', 'guardian_ant'):
            a0 = add(a0, {'abdomen': (-20, 0, 0)})
        pain = add(open_, {'@body': (0, 0.03 * s, -0.04 * s), 'body': (6, 0, 8), 'head': (-12, 0, 0), 'ik': legs_reach(table, feet_at(table, spread=1.15))})
        extra = {0: open_}
        if kind == 'bomb_beetle':
            extra = {1: {'show': ('boom',)}}
        deaths = bug_death(table, extra=extra, fan=(-45, 0, 45))
        if kind == 'bomb_beetle':
            deaths[0] = add(deaths[0], {'@body': (0, 0, 0.06)})
        wx = (lambda k: {'antR': (6 * (k % 2), 0, 0), 'antL': (-6 * (k % 2), 0, 0)}) if kind != 'beetle' else (lambda k: {})
        return bug_frames(table, stance, wx, [a0, a1, a2], pain, deaths, stride=0.26 * s, lift=0.07 * s)

    return build, frames


b, f = make_insect('ant')
creature('bug_giant_ant', 'insects', 'Giant ant', 'Ants and beetles', b, f, 0.42, 1.3, pool=ICHOR, blood='ichor',
         tags=['ant', 'giant', 'hive', 'worker'], packs=['survival', 'horror', 'scifi'], radius=0.38, hit=3.4, stride=0.3, pain=0.4,
         attacks=[swipe(0.38, 0.4, 0.7, t=(0.26, 0.12, 0.24))], stats=st(60, 12, 3.6, 80, 16), voice={'preset': 'insect', 'pitch': 1.1},
         extra={'pool_at': 'body', 'pool_scale': 1.3}, notes='A dog-sized red-brown worker ant with gold eyes. Fast; bites with its mandibles.')
b, f = make_insect('soldier_ant')
creature('bug_soldier_ant', 'insects', 'Soldier ant', 'Ants and beetles', b, f, 0.5, 1.45, pool=ICHOR, blood='ichor',
         tags=['ant', 'soldier', 'hive', 'guardian', 'armored'], packs=['survival', 'horror', 'scifi'], radius=0.42, hit=4.0, stride=0.32, pain=0.2,
         attacks=[swipe(0.42, 0.45, 0.8, t=(0.3, 0.13, 0.26))], stats=st(140, 18, 3.0, 75, 16), voice={'preset': 'insect', 'pitch': 0.85},
         extra={'pool_at': 'body', 'pool_scale': 1.4}, notes='A black soldier ant with a huge head, crushing jaws and red eyes. Guards the nest.')
b, f = make_insect('beetle')
creature('bug_giant_beetle', 'insects', 'Giant beetle', 'Ants and beetles', b, f, 0.48, 1.4, pool=ICHOR, blood='ichor',
         tags=['beetle', 'giant', 'horn', 'armored'], packs=['survival', 'fantasy', 'horror'], radius=0.42, hit=3.8, stride=0.28, pain=0.15,
         attacks=[swipe(0.42, 0.45, 1.0, t=(0.36, 0.14, 0.3)), pounce(hi=4.0, cd=2.4, lo=1.5, t=(0.4, 0.4, 0.3))],
         stats=st(180, 20, 2.4, 60, 14), voice={'preset': 'insect', 'pitch': 0.7}, extra={'pool_at': 'body', 'pool_scale': 1.4},
         notes='Metallic green shell and a long horn. Slow, very tough; rams you from a few cells away.')
b, f = make_insect('bomb_beetle')
creature('bug_bomb_beetle', 'insects', 'Exploding beetle', 'Ants and beetles', b, f, 0.36, 1.25, pool=ICHOR, blood='ichor',
         tags=['beetle', 'explode', 'burst', 'fire'], packs=['survival', 'fantasy', 'horror'], radius=0.34, hit=3.0, stride=0.26, pain=0.3,
         attacks=[swipe(0.34, 0.35, 0.8, t=(0.3, 0.12, 0.26))], stats=st(30, 10, 3.2, 85, 14), voice={'preset': 'insect', 'pitch': 1.2},
         burst={'damage': 3.0, 'radius': 2.2}, extra={'pool_at': 'body'},
         notes='Its abdomen glows like a coal; it bursts in flame when killed. Shoot it from a distance.')
b, f = make_insect('roach')
creature('bug_mutant_roach', 'insects', 'Mutated cockroach', 'Ants and beetles', b, f, 0.36, 1.25, pool=ICHOR, blood='ichor',
         tags=['cockroach', 'roach', 'mutant', 'sewer'], packs=['horror', 'urban', 'survival'], radius=0.36, hit=2.4, stride=0.3, pain=0.5,
         attacks=[swipe(0.36, 0.35, 0.6, t=(0.24, 0.12, 0.22))], stats=st(30, 8, 4.4, 85, 14), voice={'preset': 'insect', 'pitch': 1.4},
         extra={'pool_at': 'body', 'pool_scale': 1.3}, notes='A cockroach the size of a dog, with long feelers and pale growths. Very fast.')


# ===================================================================== FOUR-LEGGED BEASTS
# The Hellhound's body made general: chest, middle and rump on a spine, a neck and head,
# a tail, and legs of three parts that set their paws on chosen spots (Rig.leg). Legs
# are named FR FL HR HL (and MR ML for a middle pair, which bend like hind legs).

def quad_table(P):
    s = P['s']
    names = ['FR', 'FL', 'HR', 'HL'] + (['MR', 'ML'] if P.get('six') else [])
    return {n: (P['paws'][n[0]][0] * s * (-1 if n[1] == 'R' else 1), P['paws'][n[0]][1] * s) for n in names}


def quad_body(rig, P, hide, dark, belly=None, leg_m=None, paw_m=None, claw_m=None):
    s = P['s']
    j = rig.joint
    body = j('body', rig.root, (0, 0, P['h'] * s))
    chest = j('chest', body, (0, P['cy'] * s, 0))
    rump = j('rump', body, (0, P['ry'] * s, 0))
    cr, mr, rr = P['chest'], P['mid'], P['rump']
    ball(chest, 1.0, (0, -0.06 * s, -0.01 * s), scale=tuple(v * s for v in cr), m=hide, name='torso_chest')
    ball(body, 1.0, (0, 0.03 * s, 0.01 * s), scale=tuple(v * s for v in mr), m=belly or hide, name='torso_mid')
    ball(rump, 1.0, (0, 0.06 * s, 0.0), scale=tuple(v * s for v in rr), m=hide, name='torso_rump')
    for sx in (-1, 1):
        ball(chest, 1.0, (sx * cr[0] * 0.62 * s, -0.1 * s, -0.04 * s), scale=(cr[0] * 0.55 * s, cr[1] * 0.45 * s, cr[2] * 0.6 * s), m=hide, name=f'shoulder{sx}')
        ball(rump, 1.0, (sx * rr[0] * 0.6 * s, 0.1 * s, -0.02 * s), scale=(rr[0] * 0.55 * s, rr[1] * 0.65 * s, rr[2] * 0.75 * s), m=hide, name=f'haunch{sx}')
    neck = j('neck', chest, (0, (P['cy'] - 0.04) * s, P.get('neck_z', 0.07) * s))
    ball(neck, 1.0, (0, -0.07 * s, 0.05 * s), scale=(cr[0] * 0.55 * s, cr[1] * 0.5 * s, cr[2] * 0.5 * s), m=hide, name='neck')
    head = j('head', neck, (0, -0.17 * s, 0.12 * s))
    names = ['FR', 'FL', 'HR', 'HL'] + (['MR', 'ML'] if P.get('six') else [])
    for name in names:
        front = name[0] == 'F'
        sx = -1 if name[1] == 'R' else 1
        L1, L2, L3 = (v * s for v in P['front' if front else 'hind'])
        r0 = P['leg_r'][0 if front else 1] * s
        if name[0] == 'M':
            parent, at = body, (sx * mr[0] * 0.8 * s, 0.03 * s, -0.04 * s)
        elif front:
            parent, at = chest, (sx * cr[0] * 0.7 * s, -0.08 * s, -0.08 * s)
        else:
            parent, at = rump, (sx * rr[0] * 0.75 * s, 0.09 * s, -0.04 * s)
        up = j('leg' + name, parent, at)
        limb(up, L1, r0, r0 * 0.7, leg_m or hide, 'upper' + name)
        kn = j('knee' + name, up, (0, 0, -L1))
        ball(kn, r0 * 0.65, (0, 0, 0), m=leg_m or hide, name='kneecap' + name)
        limb(kn, L2, r0 * 0.62, r0 * 0.46, dark, 'lower' + name)
        wr = j('wrist' + name, kn, (0, 0, -L2))
        ball(wr, r0 * 0.47, (0, 0, 0), m=dark, name='wristball' + name)
        limb(wr, L3, r0 * 0.45, r0 * 0.4, dark, 'foot' + name)
        pw = j('paw' + name, wr, (0, 0, -L3))
        pr = P.get('paw', 1.0)
        box(pw, (r0 * 1.25 * pr, r0 * 1.55 * pr, P['paw_z'] * s * 1.1), (0, -r0 * 0.37, -P['paw_z'] * s * 0.45), m=paw_m or dark, bev=r0 * 0.25, name='paw' + name)
        if claw_m is not None:
            for k, x in enumerate((-0.4, 0.0, 0.4)):
                cyl(pw, r0 * 0.05, r0 * 0.8, (x * r0, -r0 * 1.3, -P['paw_z'] * s * 0.6), rot=(25, 0, 0), m=claw_m, r2=r0 * 0.17, seg=6,
                    name=f'claw{name}{k}', axis='Y')
        rig.lengths['leg' + name] = L1
        rig.lengths['knee' + name] = L2
        rig.lengths['wrist' + name] = L3
    return body, chest, rump, neck, head


def quad_tail(rig, P, m, n=2, length=0.22, r=0.04, up=62, tip=None):
    s = P['s']
    parent, at = rig.joints['rump'], (0, (P['rump'][1] + 0.04) * s, 0.06 * s)
    for k in range(n):
        t = rig.joint(f'tail{k}', parent, at, (up if k == 0 else -20, 0, 0))
        limb(t, length * s, r * s * (1 - k / (n + 1)), r * s * (1 - (k + 1) / (n + 1)), m, f'tail{k}')
        parent, at = t, (0, 0, -length * s)
    if tip is not None:
        cyl(parent, r * 0.6 * s, 0.08 * s, (0, 0, -0.02 * s), m=tip, r2=0.002, seg=8, name='tail_tip', axis='Z')


def quad_paws(P, shift=None, spread=1.0, z=None, curl=None, fold=None):
    out = {}
    for name, (x, y) in quad_table(P).items():
        dx, dy = (shift or {}).get(name, (0, 0))
        out[name] = ((x * spread + dx, y + dy, P['paw_z'] * P['s'] + (z or {}).get(name, 0)), (curl or {}).get(name, 0), (fold or {}).get(name, 0))
    return {'legs': out}


def quad_gait(P, k, kind='gallop'):
    """Walk frame k: 'gallop' (front pair, then the hind pair half a beat later) or 'walk' (one foot up at a time)."""
    s = P['s']
    S = P['stride'] * s
    shift, z, curl, fold = {}, {}, {}, {}
    names = list(quad_table(P))
    if kind == 'gallop':
        phases = {'FL': 0.0, 'FR': 0.1, 'HL': 0.5, 'HR': 0.6, 'ML': 0.25, 'MR': 0.35}
        for name in names:
            front = name[0] == 'F'
            t = (k / 4 + phases[name]) % 1.0
            if t < 0.5:
                shift[name] = (0, -S / 2 + S * t / 0.5)
            else:
                u = (t - 0.5) / 0.5
                sn = math.sin(math.pi * u)
                shift[name] = (0, S / 2 - S * u)
                z[name] = (0.15 if front else 0.11) * sn * s * P.get('lift', 1.0)
                curl[name] = (70 if front else 40) * sn
                fold[name] = (55 if front else 25) * sn
    else:
        order = {'HL': 0, 'FL': 1, 'HR': 2, 'FR': 3, 'ML': 1, 'MR': 3}
        for name in names:
            p = (k + order[name]) % 4
            if p == 3:
                shift[name] = (0, 0)
                z[name] = 0.1 * s * P.get('lift', 1.0)
                curl[name] = 35
                fold[name] = 25 if name[0] == 'F' else 10
            else:
                shift[name] = (0, (-0.5 + 0.5 * p) * S)
    return quad_paws(P, shift, z=z, curl=curl, fold=fold)


def quad_death(P, extra=None):
    e = extra or {}
    slump = {'legFR': (30, 0, -20), 'kneeFR': (-40, 0, 0), 'legFL': (10, 0, 10), 'kneeFL': (-60, 0, 0),
             'legHR': (-30, 0, -15), 'kneeHR': (50, 0, 0), 'legHL': (-10, 0, 10), 'kneeHL': (70, 0, 0)}
    lie = {'legFR': (-20, 0, -10), 'kneeFR': (-20, 0, 0), 'legFL': (30, 0, 15), 'kneeFL': (-35, 0, 0),
           'legHR': (20, 0, -10), 'kneeHR': (30, 0, 0), 'legHL': (-25, 0, 10), 'kneeHL': (40, 0, 0)}
    if P.get('six'):
        slump.update({'legMR': (0, 0, -20), 'kneeMR': (30, 0, 0), 'legML': (0, 0, 15), 'kneeML': (45, 0, 0)})
        lie.update({'legMR': (0, 0, -10), 'kneeMR': (20, 0, 0), 'legML': (5, 0, 10), 'kneeML': (30, 0, 0)})
    s = P['s']
    d = [add({'@body': (0, 0.06 * s, 0.02 * s), 'body': (-14, 0, 0), 'neck': (-32, 0, 0), 'head': (-14, 0, 0), 'jaw': (40, 0, 0)},
             quad_paws(P, {'FR': (0, 0.12 * s), 'FL': (0, 0.1 * s)}, z={'FR': 0.12 * s, 'FL': 0.08 * s}, curl={'FR': 40, 'FL': 40}), e.get(0, {})),
         add({'root': (0, 35, 30), '@body': (0, 0, -0.12 * s), 'neck': (14, 0, 0), 'head': (10, 0, 0), 'jaw': (30, 0, 0)}, slump, e.get(1, {})),
         add({'root': (0, 70, 60), '@body': (0, 0, -0.1 * s), 'neck': (20, 0, 8), 'head': (6, 0, 0), 'jaw': (24, 0, 0)}, slump, e.get(2, {})),
         add({'root': (0, 88, 75), '@body': (0, 0, -0.08 * s), 'neck': (24, 0, 10), 'head': (4, 0, 0), 'jaw': (22, 0, 0), 'show': ('pool',)}, lie, e.get(3, {})),
         add({'root': (0, 90, 78), '@body': (0, 0, -0.08 * s), 'neck': (26, 0, 12), 'head': (4, 0, 0), 'jaw': (18, 0, 0), 'show': ('pool',)}, lie, e.get(4, {}))]
    return d


def quad_frames(P, stance, gait='gallop', attacks=None, pain=None, deaths=None, flex=True, walk_extra=None):
    s = P['s']
    frames = {'idle': add(stance, quad_paws(P))}
    bends = [{'@body': (0, 0, -0.03 * s), 'chest': (-5, 0, 0), 'rump': (5, 0, 0), 'neck': (6, 0, 0)},
             {'@body': (0, 0, -0.05 * s), 'body': (5, 0, 0), 'neck': (-4, 0, 0)},
             {'@body': (0, 0, 0.0), 'chest': (9, 0, 0), 'rump': (-10, 0, 0), 'neck': (-10, 0, 0)},
             {'@body': (0, 0, 0.01 * s), 'body': (-5, 0, 0), 'neck': (2, 0, 0)}] if gait == 'gallop' and flex else \
            [{'@body': (0, 0, 0.01 * s * (k % 2)), 'chest': (0, 0, 3 * (1 if k < 2 else -1)), 'neck': (2 * (k % 2), 0, 0)} for k in range(4)]
    for k in range(4):
        frames[f'walk{k}'] = add(stance, bends[k], quad_gait(P, k, gait), (walk_extra or (lambda k: {}))(k))
    for k, a in enumerate(attacks):
        frames[f'attack{k}'] = a
    frames['pain'] = pain
    for k, d in enumerate(deaths or quad_death(P)):
        frames[f'death{k}'] = d
    return frames


def quad_bite_attacks(P, stance, extra=(None, None, None)):
    """Crouch, lunge with jaws open (front paws up), land: a pounce and a bite."""
    s = P['s']
    e = [x or {} for x in extra]
    a0 = add(stance, {'@body': (0, 0.03 * s, -0.14 * s), 'body': (6, 0, 0), 'rump': (-8, 0, 0), 'neck': (22, 0, 0), 'head': (-30, 0, 0), 'jaw': (10, 0, 0)},
             quad_paws(P, {'FR': (-0.03 * s, -0.12 * s), 'FL': (0.03 * s, -0.12 * s), 'HR': (0, -0.16 * s), 'HL': (0, -0.16 * s)}, spread=1.1), e[0])
    a1 = add(stance, {'@body': (0, -0.05 * s, 0.04 * s), 'body': (-16, 0, 0), 'neck': (-4, 0, 0), 'head': (10, 0, 0), 'jaw': (44, 0, 0)},
             quad_paws(P, {'FR': (-0.06 * s, -0.26 * s), 'FL': (0.06 * s, -0.26 * s), 'HR': (0, 0.2 * s), 'HL': (0, 0.22 * s)},
                       z={'FR': 0.34 * s, 'FL': 0.34 * s, 'HR': 0.02 * s}, curl={'FR': -20, 'FL': -20, 'HR': 50, 'HL': 60}, fold={'HR': 20, 'HL': 25}), e[1])
    a2 = add(stance, {'@body': (0, -0.04 * s, -0.08 * s), 'body': (12, 0, 0), 'neck': (10, 0, 0), 'head': (-6, 0, 0), 'jaw': (22, 0, 0)},
             quad_paws(P, {'FR': (-0.06 * s, -0.2 * s), 'FL': (0.06 * s, -0.2 * s), 'HR': (0, 0.06 * s), 'HL': (0, 0.06 * s)}, z={'HR': 0.1 * s, 'HL': 0.08 * s},
                       curl={'HR': 30, 'HL': 30}, fold={'HR': 15, 'HL': 15}), e[2])
    pain = add(stance, {'@body': (0, 0.05 * s, -0.04 * s), 'body': (-8, 6, 0), 'neck': (-22, 0, 14), 'head': (-10, 0, 0), 'jaw': (34, 0, 0)},
               quad_paws(P, {'FR': (-0.03 * s, 0.04 * s), 'FL': (0.03 * s, 0.06 * s)}, spread=1.2, z={'FL': 0.06 * s}))
    return [a0, a1, a2], pain


def dog_head(rig, head, s, hide, dark, eye, tooth, nose=None, ears=True, snout=1.0, maw=None):
    ball(head, 0.11 * s, (0, 0.0, 0.02 * s), scale=(1.0, 1.05, 0.88), m=hide, name='skull')
    box(head, (0.1 * s, 0.2 * s * snout, 0.07 * s), (0, -0.15 * s * snout, -0.005 * s), m=dark, bev=0.03 * s, name='snout')
    box(head, (0.05 * s, 0.022 * s, 0.03 * s), (0, -0.25 * s * snout, 0.01 * s), m=nose or mt('nose', (0.01, 0.01, 0.01), 0.0, 0.3), bev=0.008 * s, name='nose')
    for sx in (-1, 1):
        ball(head, 0.02 * s, (sx * 0.05 * s, -0.115 * s, 0.045 * s), scale=(1.2, 0.8, 0.8), m=eye, name=f'eye{sx}')
        if ears:
            cyl(head, 0.035 * s, 0.09 * s, (sx * 0.065 * s, 0.03 * s, 0.1 * s), rot=(-20, sx * 25, 0), m=hide, r2=0.004, seg=8, name=f'ear{sx}', axis='Z')
        for k in range(2):
            cyl(head, 0.006 * s, 0.04 * s, (sx * 0.036 * s, (-0.22 + k * 0.05) * s * snout, -0.045 * s), rot=(180, 0, 0), m=tooth, r2=0.012 * s, seg=6,
                name=f'fang{sx}{k}', axis='Z')
    if maw is not None:
        box(head, (0.08 * s, 0.16 * s * snout, 0.012 * s), (0, -0.15 * s * snout, -0.035 * s), m=maw, bev=0.004, name='palate')
    jaw = rig.joint('jaw', head, (0, -0.04 * s, -0.045 * s))
    box(jaw, (0.09 * s, 0.19 * s * snout, 0.04 * s), (0, -0.1 * s * snout, -0.017 * s), m=dark, bev=0.014 * s, name='jaw')
    if maw is not None:
        box(jaw, (0.065 * s, 0.16 * s * snout, 0.01 * s), (0, -0.1 * s * snout, 0.005 * s), m=maw, bev=0.003, name='tongue')
    for sx in (-1, 1):
        cyl(jaw, 0.005 * s, 0.035 * s, (sx * 0.034 * s, -0.17 * s * snout, 0.014 * s), m=tooth, r2=0.011 * s, seg=6, name=f'tooth{sx}', axis='Z')
    return jaw


# --------------------------------------------------------------------- zombie dog
DOG_P = dict(s=1.0, h=0.6, cy=-0.2, ry=0.22, chest=(0.15, 0.24, 0.19), mid=(0.11, 0.2, 0.11), rump=(0.13, 0.16, 0.14),
             front=(0.24, 0.23, 0.09), hind=(0.25, 0.25, 0.15), leg_r=(0.055, 0.065), paws={'F': (0.13, -0.3), 'H': (0.12, 0.38)}, paw_z=0.04, stride=0.34)


def build_undead_dog(rig):
    P = DOG_P
    hide = mt('hide', (0.2, 0.17, 0.13), rough=0.8)
    dark = mt('hide_dark', (0.09, 0.075, 0.06), rough=0.85)
    raw = mt('raw', (0.3, 0.05, 0.04), rough=0.4)
    bone = mt('bone', (0.55, 0.5, 0.4), rough=0.6)
    eye = glow('eye', (0.95, 0.9, 0.5), 2.0)
    body, chest, rump, neck, head = quad_body(rig, P, hide, dark, belly=raw)
    # Rotted through: bare ribs on one flank, raw patches, the spine showing.
    for k in range(4):
        ring = torus(body, 0.1, 0.009, (0.045, -0.04 + k * 0.045, 0.0), rot=(90, 0, 0), m=bone, seg=16, seg2=5, name=f'rib{k}')
        ring.scale = (1.0, 0.8, 1.05)
    for k, (par, y, z) in enumerate(((chest, -0.12, 0.17), (chest, 0.0, 0.18), (body, 0.06, 0.11), (rump, 0.02, 0.13))):
        ball(par, 0.025, (0, y, z), m=bone, name=f'vert{k}')
    ball(rump, 0.06, (-0.1, 0.05, 0.06), scale=(0.5, 1.0, 0.8), m=raw, name='sore')
    ball(chest, 0.05, (0.1, -0.15, -0.02), scale=(0.5, 1.0, 0.8), m=raw, name='sore2')
    jaw = dog_head(rig, head, 1.0, hide, dark, eye, bone, maw=raw)
    ball(head, 0.035, (0.05, 0.0, 0.08), m=raw, name='torn_ear')
    quad_tail(rig, P, dark, n=2, length=0.16, r=0.03, up=40)


def frames_undead_dog():
    P = DOG_P
    stance = {'neck': (4, 0, 0), 'head': (12, 0, -10), 'jaw': (14, 0, 0), 'tail0': (20, 0, 0)}
    attacks, pain = quad_bite_attacks(P, stance)
    return quad_frames(P, stance, 'gallop', attacks, pain, walk_extra=lambda k: {'jaw': (8 * (k % 2), 0, 0), 'tail0': (6 * (k % 2), 0, 0)})


creature('undead_dog', 'undead', 'Zombie dog', 'Undead beasts', build_undead_dog, frames_undead_dog, 0.46, 1.25,
         tags=['zombie', 'dog', 'hound', 'undead', 'animal', 'infected'], packs=['horror', 'survival', 'urban'], radius=0.3, hit=3.6, stride=0.2,
         pain=0.4, attacks=[melee(0.3, 0.4, [('attack1', 0.14, True), ('attack2', 0.24)], 0.5), pounce(hi=4.0, cd=1.4, lo=1.4, t=(0.28, 0.4, 0.3))],
         stats=st(45, 12, 4.8, 90, 16), voice={'preset': 'hellhound', 'pitch': 1.0}, icon='idle_r2', extra={'pool_at': 'body'},
         notes='A rotting dog with bare ribs and dull glowing eyes. Fast; bites and pounces.')


# --------------------------------------------------------------------- mutated bear
BEAR_P = dict(s=1.0, h=0.72, cy=-0.24, ry=0.26, chest=(0.28, 0.32, 0.3), mid=(0.25, 0.26, 0.25), rump=(0.25, 0.24, 0.25),
              front=(0.25, 0.22, 0.09), hind=(0.28, 0.22, 0.14), leg_r=(0.11, 0.12), paws={'F': (0.2, -0.36), 'H': (0.18, 0.45)}, paw_z=0.06,
              stride=0.3, neck_z=0.12, paw=1.2)


def build_mutant_bear(rig):
    P = BEAR_P
    fur = mt('fur', (0.13, 0.08, 0.05), rough=0.95)
    dark = mt('fur_dark', (0.06, 0.04, 0.03), rough=0.95)
    raw = mt('raw', (0.42, 0.12, 0.1), rough=0.45)
    lump = mt('lump', (0.5, 0.35, 0.3), rough=0.5)
    bone = mt('bone', (0.6, 0.55, 0.42), rough=0.5)
    eye = glow('eye', (1.0, 0.3, 0.1), 3.5)
    body, chest, rump, neck, head = quad_body(rig, P, fur, dark, claw_m=bone)
    # Mutations: a swollen hump of raw flesh, tumours, bone spurs through the back, a second eye.
    ball(chest, 0.2, (0.02, 0.02, 0.24), scale=(1.1, 1.2, 0.8), m=raw, name='hump')
    for k, (par, p, r) in enumerate(((chest, (-0.18, -0.05, 0.12), 0.07), (rump, (0.16, 0.05, 0.1), 0.08), (body, (-0.2, 0.05, -0.05), 0.06),
                                     (chest, (0.12, -0.12, 0.2), 0.05))):
        ball(par, r, p, m=lump if k % 2 else raw, name=f'tumour{k}')
    spikes(chest, bone, [(0.0, 0.05, 0.36), (0.06, -0.06, 0.33), (-0.07, 0.12, 0.3)], r=0.035, h=0.18, tilt=(-30, 0, 0), name='spur')
    spikes(rump, bone, [(0.0, 0.0, 0.22), (0.05, 0.12, 0.18)], r=0.03, h=0.14, tilt=(-40, 0, 0), name='rspur')
    # Head: broad, small rounded ears, short heavy snout, three eyes.
    ball(head, 0.15, (0, 0.0, 0.02), scale=(1.0, 1.0, 0.9), m=fur, name='skull')
    box(head, (0.13, 0.17, 0.1), (0, -0.15, -0.02), m=dark, bev=0.04, name='snout')
    box(head, (0.06, 0.03, 0.04), (0, -0.235, 0.01), m=mt('nose', (0.02, 0.015, 0.015)), bev=0.012, name='nose')
    for sx in (-1, 1):
        ball(head, 0.04, (sx * 0.11, 0.03, 0.13), scale=(1.0, 0.6, 1.0), m=fur, name=f'ear{sx}')
        ball(head, 0.02, (sx * 0.06, -0.12, 0.07), m=eye, name=f'eye{sx}')
    ball(head, 0.028, (0.03, -0.1, 0.13), m=eye, name='eye3')
    ball(head, 0.05, (-0.08, -0.06, 0.12), m=lump, name='head_lump')
    jaw = rig.joint('jaw', head, (0, -0.06, -0.07))
    box(jaw, (0.12, 0.15, 0.05), (0, -0.08, -0.02), m=dark, bev=0.02, name='jaw')
    box(jaw, (0.1, 0.13, 0.01), (0, -0.08, 0.008), m=raw, bev=0.003, name='tongue')
    for sx in (-1, 1):
        cyl(jaw, 0.01, 0.05, (sx * 0.045, -0.14, 0.02), m=bone, r2=0.002, seg=6, name=f'tusk{sx}', axis='Z')
        cyl(head, 0.01, 0.05, (sx * 0.045, -0.2, -0.065), rot=(180, 0, 0), m=bone, r2=0.002, seg=6, name=f'fang{sx}', axis='Z')


def frames_mutant_bear():
    P = BEAR_P
    s = 1.0
    stance = {'neck': (8, 0, 0), 'head': (4, 0, 0), 'jaw': (12, 0, 0)}
    # Rears up on its hind legs, crashes down with both paws, swipes.
    rear = add(stance, {'root': (-38, 0, 0), '@body': (0, 0.0, 0.05), 'neck': (-10, 0, 0), 'head': (20, 0, 0), 'jaw': (40, 0, 0),
                        'legFR': (-60, 0, -10), 'kneeFR': (-50, 0, 0), 'legFL': (-70, 0, 10), 'kneeFL': (-40, 0, 0)},
               {'legs': {n: v for n, v in quad_paws(P, {'HR': (0, -0.12), 'HL': (0, -0.12)})['legs'].items() if n[0] == 'H'}})
    slam = add(stance, {'@body': (0, -0.08, -0.1), 'body': (14, 0, 0), 'neck': (20, 0, 0), 'head': (-20, 0, 0), 'jaw': (36, 0, 0)},
               quad_paws(P, {'FR': (-0.04, -0.28), 'FL': (0.04, -0.28)}, spread=1.15))
    swipe_ = add(stance, {'body': (0, 0, 10), 'neck': (10, 0, -10), 'jaw': (30, 0, 0)},
                 quad_paws(P, {'FR': (-0.14, -0.2)}, z={'FR': 0.2}, curl={'FR': 60}, fold={'FR': 40}))
    pain = add(stance, {'@body': (0, 0.05, -0.04), 'body': (-8, 6, 0), 'neck': (-22, 0, 14), 'jaw': (34, 0, 0)}, quad_paws(P, spread=1.15))
    return quad_frames(P, stance, 'walk', [rear, slam, swipe_], pain, walk_extra=lambda k: {'head': (0, 0, 4 * (1 if k < 2 else -1))})


creature('mutant_bear', 'mutants', 'Mutated bear', 'Mutated animals', build_mutant_bear, frames_mutant_bear, 0.78, 1.6,
         tags=['bear', 'mutant', 'beast', 'animal', 'radiation'], packs=['survival', 'horror'], radius=0.5, hit=6.0, stride=0.28, pain=0.15,
         attacks=[melee(0.5, 0.55, [('attack0', 0.4), ('attack1', 0.16, True), ('attack0', 0.2), ('idle_r0', 0.2)], 1.2),
                  melee(0.5, 0.45, [('attack2', 0.16, True), ('idle_r0', 0.22)], 0.7)],
         stats=st(320, 30, 2.6, 75, 18), voice={'preset': 'bear', 'pitch': 0.7}, icon='idle_r1', extra={'pool_at': 'body', 'pool_scale': 1.6},
         notes='A huge bear swollen with tumours and bone spurs, with a third eye. Rears up and crashes down; swipes.')


# --------------------------------------------------------------------- alien hound
AHOUND_P = dict(s=1.0, h=0.56, cy=-0.22, ry=0.24, chest=(0.14, 0.24, 0.16), mid=(0.11, 0.24, 0.1), rump=(0.12, 0.16, 0.12),
                front=(0.25, 0.25, 0.08), hind=(0.25, 0.25, 0.12), leg_r=(0.045, 0.05), paws={'F': (0.17, -0.34), 'H': (0.15, 0.42), 'M': (0.2, 0.04)},
                paw_z=0.035, stride=0.36, six=True)


def build_alien_hound(rig):
    P = AHOUND_P
    skin = mt('skin', (0.08, 0.2, 0.2), 0.1, 0.35)
    dark = mt('dark', (0.03, 0.07, 0.08), 0.1, 0.4)
    belly = mt('belly', (0.3, 0.38, 0.32), 0.0, 0.5)
    lum = glow('lum', (0.3, 1.0, 0.8), 2.5)
    maw = glow('maw', (0.9, 0.3, 0.6), 1.2, base=(0.5, 0.1, 0.3))
    tooth = mt('tooth', (0.75, 0.75, 0.65))
    body, chest, rump, neck, head = quad_body(rig, P, skin, dark, belly=belly)
    # Glowing spots along the flanks and a ridge of fins down the back.
    for par, ys in ((chest, (-0.15, -0.02)), (body, (0.0, 0.12)), (rump, (0.05,))):
        for y in ys:
            for sx in (-1, 1):
                ball(par, 0.018, (sx * 0.11, y, 0.06), m=lum, name=f'spot{sx}{y}')
    for k, (par, y) in enumerate(((chest, -0.12), (chest, 0.0), (body, 0.08), (rump, 0.02))):
        prism(par, [(y - 0.05, 0.12), (y + 0.06, 0.12), (y + 0.09, 0.22), (y - 0.01, 0.18)], 0.012, m=dark, name=f'fin{k}')
    # An eyeless wedge of a head that splits four ways to bite, a glowing mouth.
    blob(head, 0.1, (0, -0.08, 0.02), scale=(0.9, 1.9, 0.7), rot=(-8, 0, 0), m=skin, name='skull')
    ball(head, 0.03, (0, -0.03, 0.08), m=lum, name='sense')
    box(head, (0.07, 0.12, 0.012), (0, -0.16, -0.035), m=maw, bev=0.004, name='palate')
    jaw = rig.joint('jaw', head, (0, -0.04, -0.04))
    blob(jaw, 0.07, (0, -0.12, -0.012), scale=(0.9, 1.8, 0.45), m=dark, name='jaw')
    for sx in (-1, 1):
        for k in range(3):
            cyl(jaw, 0.004, 0.035, (sx * 0.032, -0.08 - k * 0.045, 0.012), m=tooth, r2=0.01, seg=6, name=f'tooth{sx}{k}', axis='Z')
            cyl(head, 0.004, 0.035, (sx * 0.035, -0.1 - k * 0.045, -0.05), rot=(180, 0, 0), m=tooth, r2=0.01, seg=6, name=f'utooth{sx}{k}', axis='Z')
        mand = rig.joint('mand' + ('R' if sx < 0 else 'L'), head, (sx * 0.07, -0.12, -0.01), (0, 0, sx * 15))
        cyl(mand, 0.014, 0.12, (0, -0.06, 0), rot=(0, 0, sx * -20), m=dark, r2=0.003, seg=8, name=f'mandible{sx}')
    quad_tail(rig, P, skin, n=3, length=0.15, r=0.03, up=50, tip=lum)


def frames_alien_hound():
    P = AHOUND_P
    stance = {'neck': (0, 0, 0), 'head': (6, 0, 0), 'jaw': (8, 0, 0), 'tail0': (10, 0, 0), 'tail1': (-10, 0, 0)}
    attacks, pain = quad_bite_attacks(P, stance, extra=({'mandR': (0, 0, -20), 'mandL': (0, 0, 20)}, {'mandR': (0, 0, -35), 'mandL': (0, 0, 35)}, None))
    return quad_frames(P, stance, 'gallop', attacks, pain, walk_extra=lambda k: {'tail1': (0, 0, 15 * (1 if k < 2 else -1))})


creature('alien_hound', 'aliens', 'Alien hound', 'Alien beasts', build_alien_hound, frames_alien_hound, 0.42, 1.3, pool=GREEN, blood='ichor',
         tags=['alien', 'hound', 'beast', 'six legs', 'fast'], packs=['scifi', 'horror'], radius=0.3, hit=3.4, stride=0.2, pain=0.35,
         attacks=[melee(0.3, 0.4, [('attack1', 0.14, True), ('attack2', 0.24)], 0.5), pounce(hi=4.2, cd=1.4, lo=1.4, t=(0.26, 0.4, 0.3))],
         stats=st(55, 13, 5.2, 90, 18), voice={'preset': 'xeno', 'pitch': 1.2}, icon='idle_r2', extra={'pool_at': 'body'},
         notes='A sleek, eyeless six-legged hunter of teal hide with glowing spots. Very fast; bites and pounces.')


# ===================================================================== WINGS
# A wing is two flat panels on two joints (wing<side>, wtip<side>) along the arm and the
# hand of the wing. Up and down is a roll of the wing joint.

def wing(rig, parent, side, at, span, chord, mem, bone_m=None, kind='bat', name='wing'):
    sx = -1 if side == 'R' else 1
    w = rig.joint(name + side, parent, (sx * at[0], at[1], at[2]))
    a = span * 0.45
    if kind == 'insect':
        pts = [(sx * x, y) for x, y in ((0.0, -chord * 0.12), (a, -chord * 0.2), (a, chord * 0.42), (a * 0.4, chord * 0.5), (0.0, chord * 0.18))]
    elif kind == 'feather':
        pts = [(sx * x, y) for x, y in ((0.0, -chord * 0.2), (a, -chord * 0.25), (a, chord * 0.75), (a * 0.5, chord * 0.85), (0.0, chord * 0.7))]
    else:
        pts = [(sx * x, y) for x, y in ((0.0, -chord * 0.15), (a, -chord * 0.3), (a * 0.95, chord * 0.55), (a * 0.5, chord * 0.42), (a * 0.2, chord * 0.7),
                                        (0.0, chord * 0.55))]
    pl = slab(w, pts if sx > 0 else list(reversed(pts)), 0.01, (0, 0, -0.005), m=mem, name=name + 'in' + side)
    if bone_m is not None:
        rod(w, (0, 0, 0), (sx * a, -chord * 0.3, 0), span * 0.025, m=bone_m, r2=span * 0.018, seg=8, name=name + 'arm' + side)
    t = rig.joint(name + 'tip' + side, w, (sx * a, -chord * 0.3 if kind != 'insect' else -chord * 0.2, 0))
    b = span * 0.55
    if kind == 'insect':
        pts2 = [(sx * x, y) for x, y in ((0.0, 0.0), (b * 0.7, -chord * 0.05), (b, chord * 0.15), (b * 0.8, chord * 0.45), (0.0, chord * 0.62))]
    elif kind == 'feather':
        pts2 = [(sx * x, y) for x, y in ((0.0, 0.05 * chord), (b * 0.5, -chord * 0.05), (b, chord * 0.15), (b * 0.9, chord * 0.6), (b * 0.6, chord * 0.85),
                                         (0.0, chord * 1.0))]
    else:
        pts2 = [(sx * x, y) for x, y in ((0.0, 0.0), (b * 0.6, -chord * 0.12), (b, -chord * 0.02), (b * 0.72, chord * 0.42), (b * 0.42, chord * 0.5),
                                         (b * 0.25, chord * 0.85), (0.0, chord * 0.86))]
    slab(t, pts2 if sx > 0 else list(reversed(pts2)), 0.01, (0, 0, -0.005), m=mem, name=name + 'out' + side)
    if bone_m is not None and kind == 'bat':
        for k, (x, y) in enumerate(((b, -chord * 0.02), (b * 0.72, chord * 0.42), (b * 0.25, chord * 0.85))):
            rod(t, (0, 0, 0), (sx * x, y, 0), span * 0.016, m=bone_m, r2=span * 0.006, seg=6, name=f'{name}finger{side}{k}')
        cyl(t, span * 0.02, span * 0.1, (sx * span * 0.03, -span * 0.04, 0.0), rot=(0, 0, sx * 40), m=bone_m, r2=0.002, seg=6, name=name + 'thumb' + side, axis='Y')
    return w


def flap(k, up=50, down=-35, tip=(25, -20), name='wing'):
    """Wing angles for flap frame k of four: up, going down, down, coming up."""
    ang = [up, (up + down) / 2 - 8, down, (up + down) / 2 + 8][k]
    tp = [tip[0], 0, tip[1], 0][k]
    return {name + 'L': (0, -ang, 0), name + 'R': (0, ang, 0), name + 'tipL': (0, -tp, 0), name + 'tipR': (0, tp, 0)}


def fly_frames(stance, hover, attacks, pain, deaths, bob=0.03, flap_kw=None, extra=None):
    frames = {'idle': add(stance, hover, flap(1, **(flap_kw or {})))}
    for k in range(4):
        frames[f'walk{k}'] = add(stance, hover, flap(k, **(flap_kw or {})), {'@root': (0, 0, bob * [0, 0.5, 1, 0.5][k])}, (extra or (lambda k: {}))(k))
    for k, a in enumerate(attacks):
        frames[f'attack{k}'] = a
    frames['pain'] = pain
    for k, d in enumerate(deaths):
        frames[f'death{k}'] = d
    return frames


# --------------------------------------------------------------------- winged demon
def build_demon_winged(rig):
    skin = mt('skin', (0.22, 0.04, 0.05), rough=0.5)
    dark = mt('dark', (0.07, 0.015, 0.02), rough=0.6)
    mem = mt('membrane', (0.16, 0.03, 0.035), rough=0.6)
    bone = mt('horn', (0.5, 0.44, 0.34), rough=0.45)
    eye = glow('eye', (1.0, 0.75, 0.15), 2.5)
    fire_o = glow('fire', (1.0, 0.4, 0.06), 2.2)
    fire_c = glow('fire_core', (1.0, 0.8, 0.4), 3.5)
    m = {'legs': skin, 'torso': skin, 'skin': skin, 'arm': skin, 'forearm': dark, 'hand': dark, 'shin': dark, 'feet': dark, 'claw': bone}
    hips, spine, head = biped(rig, m, chest=(0.36, 0.22, 0.3), arm_r=0.06, leg_r=0.075, hip_w=0.08, upper=0.3, fore=0.3, thigh=0.36, shin=0.36,
                              digi=True, hands='claw', feet='claw')
    for x in (-0.08, 0.08):
        ball(spine, 0.08, (x, -0.08, 0.4), scale=(1.0, 0.45, 0.8), m=skin, name=f'pec{x}')
    for k in range(4):
        box(spine, (0.18 - k * 0.02, 0.012, 0.03), (0, -0.105, 0.24 - k * 0.05), m=dark, bev=0.006, name=f'ab{k}')
    ball(head, 0.1, (0, 0.0, 0.1), scale=(0.9, 1.05, 1.05), m=skin, name='skull')
    box(head, (0.16, 0.06, 0.035), (0, -0.075, 0.14), m=dark, bev=0.012, name='brow')
    eyes(head, eye, y=-0.095, z=0.115, dx=0.036, r=0.015)
    box(head, (0.11, 0.08, 0.05), (0, -0.06, 0.03), m=dark, bev=0.018, name='jaw')
    for sx in (-1, 1):
        cyl(head, 0.03, 0.09, (sx * 0.1, 0.0, 0.13), rot=(0, sx * 75, 0), m=skin, r2=0.004, seg=8, name=f'ear{sx}', axis='Z')
    horns(head, bone, at=(0.05, 0.02, 0.19), rot=(-40, -20, 0), seg=((0.03, 0.12, 0.02), (0.02, 0.12, 0.003)), bend=(-35, 0, 0))
    for side in ('R', 'L'):
        wing(rig, spine, side, (0.08, 0.1, 0.45), 1.3, 0.62, mem, bone, 'bat')
    t = rig.joint('tail0', hips, (0, 0.1, -0.02), (70, 0, 0))
    limb(t, 0.3, 0.035, 0.02, skin, 'tail0')
    t1 = rig.joint('tail1', t, (0, 0, -0.3), (-30, 0, 0))
    limb(t1, 0.28, 0.02, 0.01, skin, 'tail1')
    prism(t1, [(0.0, -0.27), (0.05, -0.33), (0.0, -0.4), (-0.05, -0.33)], 0.012, rot=(0, 0, 90), m=bone, name='tail_blade')
    rig.parts['fireball'] = orb(rig.joints['handR'], (0, -0.04, -0.13), 0.085, fire_o, fire_c, name='fireball', rings=False)


def frames_demon_winged():
    hover = {'hipR': (-20, 0, -6), 'hipL': (-6, 0, 6), 'knR': (30, 0, 0), 'knL': (24, 0, 0), 'spine': (14, 0, 0), 'head': (-14, 0, 0),
             'shR': (-10, 0, -20), 'shL': (-10, 0, 20), 'elR': (-40, 0, 0), 'elL': (-40, 0, 0), 'tail0': (-10, 0, 0), 'tail1': (-20, 0, 0)}
    a0 = add(hover, flap(0), {'shR': (30, 0, -30), 'elR': (-110, 0, 0), 'spine': (-6, 18, 0), 'show': ('fireball',)})
    a1 = add(hover, flap(2), {'shR': (-100, 0, 10), 'elR': (-10, 0, 0), 'spine': (20, -14, 0), 'head': (8, 0, 0)})
    a2 = add(hover, flap(1), {'shR': (-60, 0, 30), 'shL': (-70, 0, -30), 'elR': (-20, 0, 0), 'elL': (-20, 0, 0), 'spine': (28, 0, 0), '@root': (0, -0.06, -0.04)})
    pain = add(hover, flap(0, up=70), {'spine': (-20, 0, 0), 'head': (-25, 0, 0), 'shR': (20, 0, -40), 'shL': (20, 0, 40)})
    fold = {'wingL': (0, 30, 60), 'wingR': (0, -30, -60), 'wingtipL': (0, 60, 0), 'wingtipR': (0, -60, 0)}
    deaths = death_fall(side=1, extra={'wingL': (0, -10, 20), 'wingR': (0, 20, -10)})
    deaths[0] = add(hover, flap(0, up=80), {'spine': (-20, 0, 0), 'head': (-35, 0, 0), 'shR': (-140, 0, -20), 'shL': (-140, 0, 20)})
    deaths[1] = add(deaths[1], {'wingL': (0, -40, 0), 'wingR': (0, 40, 0)})
    for k in (2, 3, 4):  # wings folded against the body once it is down
        deaths[k] = add({kk: v for kk, v in deaths[k].items() if not kk.startswith('wing')}, fold)
    return fly_frames({}, hover, [a0, a1, a2], pain, deaths, flap_kw={}, extra=lambda k: {'tail1': (0, 0, 10 * (1 if k < 2 else -1))})


creature('demon_winged', 'demons', 'Winged demon', 'Demons', build_demon_winged, frames_demon_winged, 0.74, 1.55, moves='fly', fly={'height': 6},
         tags=['demon', 'winged', 'flying', 'fire', 'bat wings'], packs=['horror', 'boomer', 'fantasy'], radius=0.32, hit=6.0, stride=0.4, pain=0.35,
         keep=3, attacks=[fire('fire', cd=2.0, lo=1.6), melee(0.32, 0.45, [('attack2', 0.14, True), ('idle_r0', 0.25)], 0.8)],
         stats=st(80, 16, 3.2, 70, 22), voice={'preset': 'harpy', 'pitch': 0.9},
         notes='A lean crimson demon on bat wings, with a bladed tail. Hovers, hurls fire, swoops to claw.')


# ===================================================================== INSECT FLIERS
WASPS = {
    'wasp': dict(s=1.0, body=(0.65, 0.48, 0.05), band=(0.03, 0.025, 0.02), wing=(0.55, 0.6, 0.62), eye=(1.0, 0.25, 0.05)),
    'hornet': dict(s=1.3, body=(0.5, 0.22, 0.05), band=(0.12, 0.04, 0.02), wing=(0.48, 0.5, 0.5), eye=(1.0, 0.6, 0.1)),
}


def make_wasp(kind):
    P = WASPS[kind]
    s = P['s']
    legs6 = leg_table(3, [(0.03 * s, -0.04 * s, -0.04 * s), (0.035 * s, 0.0, -0.04 * s), (0.03 * s, 0.04 * s, -0.04 * s)],
                      [(0.2 * s, -0.1 * s), (0.22 * s, 0.05 * s), (0.2 * s, 0.2 * s)])

    def build(rig):
        yel = mt('body', P['body'], 0.1, 0.35)
        band = mt('band', P['band'], 0.1, 0.4)
        wing_m = mt('wing', tuple(c * 0.45 for c in P['wing']), 0.0, 0.5, spec=0.25)
        eye = glow('eye', P['eye'], 2.5)
        dark = mt('dark', (0.03, 0.025, 0.02), 0.1, 0.4)
        sting = mt('sting', (0.08, 0.06, 0.04), 0.3, 0.3)
        body = rig.joint('body', rig.root, (0, 0, 0.45 * s))
        ball(body, 1.0, (0, 0.0, 0.0), scale=(0.075 * s, 0.1 * s, 0.075 * s), m=band, name='thorax')
        ball(body, 1.0, (0, -0.02 * s, 0.045 * s), scale=(0.05 * s, 0.07 * s, 0.04 * s), m=yel, name='thorax_mark')
        ab = rig.joint('abdomen', body, (0, 0.09 * s, -0.01 * s), (-15, 0, 0))
        ball(ab, 0.025 * s, (0, 0.0, 0), m=dark, name='waist')
        for k in range(4):
            y = 0.05 * s + k * 0.045 * s
            r = (0.075 - abs(k - 1.2) * 0.012) * s
            ball(ab, 1.0, (0, y, 0.0), scale=(r, 0.035 * s, r * 0.9), m=yel if k % 2 == 0 else band, name=f'seg{k}')
        cyl(ab, 0.022 * s, 0.1 * s, (0, 0.24 * s, -0.01 * s), rot=(-95, 0, 0), m=sting, r2=0.002, seg=8, name='stinger', axis='Z')
        head = rig.joint('head', body, (0, -0.11 * s, 0.0))
        ball(head, 1.0, (0, -0.03 * s, 0.0), scale=(0.065 * s, 0.05 * s, 0.06 * s), m=yel, name='head')
        for sx in (-1, 1):
            ball(head, 1.0, (sx * 0.045 * s, -0.045 * s, 0.015 * s), scale=(0.025 * s, 0.03 * s, 0.04 * s), m=eye, name=f'eye{sx}')
            cyl(head, 0.01 * s, 0.05 * s, (sx * 0.02 * s, -0.08 * s, -0.035 * s), rot=(-30, 0, sx * 20), m=dark, r2=0.002, seg=6, name=f'jaw{sx}', axis='Z')
        antennae(rig, head, dark, at=(0.02, -0.06, 0.05), length=0.14, s=s, droop=-20)
        for side in ('R', 'L'):
            wing(rig, body, side, (0.04 * s, -0.03 * s, 0.06 * s), 0.46 * s, 0.18 * s, wing_m, None, 'insect')
            wing(rig, body, side, (0.035 * s, 0.02 * s, 0.055 * s), 0.32 * s, 0.12 * s, wing_m, None, 'insect', name='hwing')
        arthro_legs(rig, body, legs6, 0.12 * s, 0.16 * s, 0.01 * s, dark, yel)

    def frames():
        dangle = add(legs_fk(legs6, out=25, fold=-30, yaw=(-30, 0, 30)), {'body': (-8, 0, 0)})
        hover = add(dangle, {'abdomen': (10, 0, 0)})

        def wings(k, up=60, down=-30):
            return add(flap(k, up, down, tip=(10, -10)), flap((k + 1) % 4, up * 0.8, down * 0.8, tip=(5, -5), name='hwing'))
        frames_ = {'idle': add(hover, wings(1))}
        for k in range(4):
            frames_[f'walk{k}'] = add(hover, wings(k), {'@root': (0, 0, 0.015 * s * [0, 1, 2, 1][k]), 'abdomen': (4 * (k % 2), 0, 0)})
        frames_['attack0'] = add(hover, wings(0), {'abdomen': (55, 0, 0), 'body': (-20, 0, 0), '@root': (0, 0.05 * s, 0.04 * s)})
        frames_['attack1'] = add(hover, wings(2), {'abdomen': (85, 0, 0), 'body': (10, 0, 0), '@root': (0, -0.12 * s, -0.03 * s)})
        frames_['attack2'] = add(hover, wings(3), {'abdomen': (40, 0, 0)})
        frames_['pain'] = add(hover, wings(0, 80, 0), {'body': (-25, 0, 15), 'abdomen': (-20, 0, 0)})
        deaths = bug_death(legs6, extra={0: wings(0, 90, 20), 1: wings(2, -10, -40), 2: wings(2, 10, -10), 3: wings(2, 0, -5), 4: wings(2, 0, -5)},
                           fan=(-30, 0, 30), drop=0.0)
        deaths[0] = add(hover, wings(0, 90, 20), {'body': (-30, 0, 20), 'abdomen': (-30, 0, 0)})
        for k, d in enumerate(deaths):
            frames_[f'death{k}'] = d
        return frames_

    return build, frames


b, f = make_wasp('wasp')
creature('bug_giant_wasp', 'insects', 'Giant wasp', 'Flying insects', b, f, 0.36, 1.0, moves='fly', fly={'height': 5}, pool=ICHOR, blood='ichor',
         tags=['wasp', 'flying', 'insect', 'stinger'], packs=['survival', 'fantasy', 'horror'], radius=0.26, hit=2.8, stride=0.3, pain=0.5,
         attacks=[melee(0.26, 0.45, [('attack0', 0.26), ('attack1', 0.12, True), ('attack2', 0.24)], 0.7)],
         stats=st(25, 9, 4.6, 85, 18), voice={'preset': 'wasp', 'pitch': 1.0}, extra={'pool_at': 'body'},
         notes='A yellow-and-black wasp the size of a cat. Fast and fragile; dives in to sting.')
b, f = make_wasp('hornet')
creature('bug_giant_hornet', 'insects', 'Giant hornet', 'Flying insects', b, f, 0.48, 1.3, moves='fly', fly={'height': 5}, pool=ICHOR, blood='ichor',
         tags=['hornet', 'flying', 'insect', 'stinger', 'mutated'], packs=['survival', 'fantasy', 'horror'], radius=0.32, hit=3.6, stride=0.34, pain=0.35,
         attacks=[melee(0.32, 0.5, [('attack0', 0.3), ('attack1', 0.12, True), ('attack2', 0.26)], 0.8)],
         stats=st(55, 16, 4.0, 85, 18), voice={'preset': 'wasp', 'pitch': 0.85}, extra={'pool_at': 'body'},
         notes='A bigger, rust-and-brown hornet with a heavy sting. Tougher than the wasp; dives in to sting.')


# ===================================================================== ROBOTS AND MACHINES
# Machines bleed oil, throw sparks when hit and burst into flame when destroyed.

def robot_mats(plate=(0.42, 0.43, 0.45), dark=(0.05, 0.055, 0.06), accent=(0.75, 0.5, 0.04), light=(0.2, 0.6, 1.0), light_s=2.2):
    return {'plate': mt('plate', plate, 0.55, 0.42), 'dark': mt('dark', dark, 0.7, 0.4), 'accent': mt('accent', accent, 0.2, 0.5),
            'joint': mt('joint', (0.12, 0.12, 0.13), 0.85, 0.35), 'light': glow('light', light, light_s), 'black': mt('black', (0.01, 0.01, 0.012), 0.3, 0.5)}


def wreck_parts(rig, parent, loc, size, seed=3):
    """Sparks (pain), an explosion (dying) and smoke (wrecked) at one spot."""
    rig.parts['sparks'] = sparks(parent, loc, size, seed=seed)
    rig.parts['boom'] = fire_burst(parent, loc, size * 1.2, seed=seed + 1)
    smoke_m = mt('smoke', (0.1, 0.095, 0.09), 0.0, 1.0)
    ember = glow('ember', (1.0, 0.35, 0.05), 2.5)
    sm = empty('smoke', parent, loc)
    rnd = random.Random(seed + 2)
    for k in range(6):
        ball(sm, size * rnd.uniform(0.15, 0.28), (rnd.uniform(-0.3, 0.3) * size, rnd.uniform(-0.3, 0.3) * size, size * (0.2 + k * 0.22)), m=smoke_m, name=f'smoke{k}')
    ball(sm, size * 0.15, (0, 0, 0), m=ember, name='ember')
    rig.parts['smoke'] = sm


# --------------------------------------------------------------------- turrets (they do not move)
TURRETS = {
    'gun': dict(name='Sentry turret', plate=(0.36, 0.37, 0.33), accent=(0.75, 0.5, 0.04), light=(1.0, 0.12, 0.05)),
    'missile': dict(name='Missile turret', plate=(0.26, 0.29, 0.2), accent=(0.7, 0.08, 0.04), light=(1.0, 0.5, 0.05)),
    'laser': dict(name='Laser turret', plate=(0.5, 0.52, 0.56), accent=(0.1, 0.3, 0.6), light=(0.25, 0.85, 1.0)),
    'shield': dict(name='Shielded turret', plate=(0.2, 0.22, 0.25), accent=(0.75, 0.5, 0.04), light=(1.0, 0.12, 0.05)),
}


def make_turret(kind):
    T = TURRETS[kind]

    def build(rig):
        R_ = robot_mats(T['plate'], accent=T['accent'], light=T['light'])
        base = rig.joint('base', rig.root, (0, 0, 0))
        for k in range(3):
            a = k / 3 * math.tau + math.pi / 2
            rod(base, (0, 0, 0.34), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.02), 0.03, m=R_['dark'], name=f'leg{k}')
            box(base, (0.08, 0.08, 0.03), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.015), m=R_['joint'], bev=0.01, name=f'foot{k}')
        cyl(base, 0.075, 0.36, (0, 0, 0.3), m=R_['joint'], seg=16, name='post', axis='Z')
        cyl(base, 0.12, 0.05, (0, 0, 0.46), m=R_['dark'], seg=20, name='collar', axis='Z')
        yaw = rig.joint('yaw', base, (0, 0, 0.5))
        gun = rig.joint('gun', yaw, (0, 0, 0.13))
        box(yaw, (0.2, 0.2, 0.08), (0, 0.02, 0.03), m=R_['dark'], bev=0.02, name='yoke')
        if kind in ('gun', 'shield'):
            box(gun, (0.3, 0.34, 0.2), (0, 0.02, 0.0), m=R_['plate'], bev=0.035, name='housing')
            box(gun, (0.31, 0.06, 0.04), (0, -0.08, 0.07), m=R_['accent'], bev=0.01, name='stripe')
            for x in (-0.07, 0.07):
                cyl(gun, 0.03, 0.34, (x, -0.3, -0.02), m=R_['dark'], seg=12, name=f'barrel{x}')
                cyl(gun, 0.038, 0.06, (x, -0.43, -0.02), m=R_['joint'], seg=12, name=f'muzzle{x}')
            box(gun, (0.08, 0.16, 0.14), (0.19, 0.04, -0.02), m=R_['accent'] if kind == 'gun' else R_['dark'], bev=0.015, name='ammo')
            cyl(gun, 0.035, 0.02, (0, -0.15, 0.06), m=R_['light'], seg=14, name='eye')
            rig.parts['flash'] = flash(gun, (0, -0.48, -0.02), 0.2, rot=(0, 0, 180))
            if kind == 'shield':
                for sx in (-1, 1):
                    box(yaw, (0.2, 0.05, 0.38), (sx * 0.16, -0.24, 0.12), rot=(10, 0, sx * -18), m=R_['plate'], bev=0.02, name=f'shield{sx}')
                    box(yaw, (0.21, 0.052, 0.05), (sx * 0.16, -0.245, 0.24), rot=(10, 0, sx * -18), m=R_['accent'], bev=0.01, name=f'shield_band{sx}')
                box(yaw, (0.3, 0.05, 0.12), (0, -0.26, -0.03), rot=(10, 0, 0), m=R_['plate'], bev=0.02, name='shield_low')
        elif kind == 'missile':
            box(gun, (0.4, 0.34, 0.3), (0, 0.02, 0.04), m=R_['plate'], bev=0.03, name='pod')
            for k, (x, z) in enumerate(((-0.09, -0.03), (0.09, -0.03), (-0.09, 0.11), (0.09, 0.11))):
                cyl(gun, 0.055, 0.02, (x, -0.155, z), m=R_['black'], seg=14, name=f'tube{k}')
                cyl(gun, 0.035, 0.05, (x, -0.15, z), rot=(0, 0, 0), m=R_['accent'], r2=0.005, seg=10, name=f'rocket{k}')
            box(gun, (0.41, 0.05, 0.03), (0, 0.0, 0.2), m=R_['accent'], bev=0.01, name='band')
            box(gun, (0.06, 0.06, 0.06), (0.15, 0.08, 0.22), m=R_['dark'], bev=0.01, name='sensor')
            cyl(gun, 0.022, 0.02, (0.15, 0.045, 0.22), m=R_['light'], seg=12, name='eye')
            rig.parts['flash'] = flash(gun, (-0.09, -0.2, 0.11), 0.16, rot=(0, 0, 180))
        else:  # laser
            box(gun, (0.22, 0.3, 0.22), (0, 0.04, 0.0), m=R_['plate'], bev=0.04, name='housing')
            cyl(gun, 0.05, 0.4, (0, -0.28, 0.0), m=R_['dark'], seg=16, name='emitter')
            for k in range(4):
                cyl(gun, 0.07, 0.025, (0, -0.15 - k * 0.07, 0.0), m=R_['plate'] if k % 2 else R_['accent'], seg=16, name=f'coil{k}')
            cyl(gun, 0.04, 0.03, (0, -0.49, 0.0), m=R_['light'], seg=16, name='lens')
            for sx in (-1, 1):
                box(gun, (0.04, 0.2, 0.12), (sx * 0.13, 0.04, 0.0), m=R_['dark'], bev=0.01, name=f'fin{sx}')
            rig.parts['charge'] = orb(gun, (0, -0.53, 0.0), 0.06, glow('charge', T['light'], 1.8), glow('charge_hot', (0.8, 1.0, 1.0), 3.0), name='charge')
            rig.parts['flash'] = E.energy_flash(gun, (0, -0.55, 0.0), 0.22, rot=(0, 0, 180))
        wreck_parts(rig, gun, (0, 0.0, 0.1), 0.3)

    def frames():
        frames_ = {'idle': {}}
        for k in range(4):
            frames_[f'walk{k}'] = {'yaw': (0, 0, [-14, 0, 14, 0][k]), 'gun': (0, 0, 0)}
        frames_['attack0'] = {'gun': (-4, 0, 0), 'show': ('charge',) if kind == 'laser' else ()}
        frames_['attack1'] = {'gun': (-2, 0, 0), '@gun': (0, 0.04, 0), 'show': ('flash',)}
        frames_['pain'] = {'yaw': (0, 0, 12), 'gun': (12, 0, 0), 'show': ('sparks',)}
        frames_['death0'] = {'yaw': (0, 0, -15), 'gun': (-15, 0, 0), 'show': ('sparks', 'boom')}
        frames_['death1'] = {'yaw': (0, 8, -20), 'gun': (20, 10, 0), 'show': ('boom',)}
        frames_['death2'] = {'base': (0, 6, 0), 'yaw': (0, 14, -24), 'gun': (40, 12, 0), 'show': ('smoke',)}
        wreck = {'base': (4, 10, 0), 'yaw': (0, 16, -26), 'gun': (52, 14, 0), 'show': ('smoke', 'pool')}
        frames_['death3'] = wreck
        frames_['death4'] = add(wreck, {'show': ()})
        return frames_
    return build, frames


TURRET_INFO = {
    'gun': dict(attacks=[gunfire(4, 1.6, lo=0)], stats=st(120, 6, 0, 60, 22), notes='A tripod sentry gun with twin barrels. Stands still and fires bursts.'),
    'missile': dict(pitch=0.9, attacks=[rockets(3, 3.0, lo=2)], stats=st(150, 18, 0, 55, 26), notes='A tripod launcher with four rocket tubes. Fires volleys of rockets.'),
    'laser': dict(attacks=[fire('bolt', cd=1.8, lo=0, t=(0.5, 0.16, 0.25), last='attack0')], stats=st(110, 14, 0, 65, 26),
                  notes='A white tripod emitter that charges and fires energy bolts.'),
    'shield': dict(pitch=0.85, attacks=[gunfire(5, 2.0, lo=0)], stats=st(320, 6, 0, 55, 22), notes='A twin gun behind angled armour plates. Very tough; fires bursts.'),
}
for _k in TURRETS:
    b, f = make_turret(_k)
    creature(f'robot_{_k}_turret', 'robots', TURRETS[_k]['name'], 'Turrets', b, f, 0.6, 1.1, pool=OIL, blood='oil', moves='static',
             tags=['turret', 'sentry', 'machine', 'static', _k], packs=['scifi', 'military', 'boomer'], radius=0.32, hit=4.8, stride=0.3, pain=0.1,
             attacks=TURRET_INFO[_k]['attacks'], stats=TURRET_INFO[_k]['stats'], voice={'preset': 'turret', 'pitch': TURRET_INFO[_k].get('pitch', 1.0)}, notes=TURRET_INFO[_k]['notes'],
             extra={'pool_at': 'base'})


# --------------------------------------------------------------------- security robot
def robot_body(rig, R_, chest=(0.44, 0.28, 0.36), arm_r=0.05, leg_r=0.07, scale_parts=1.0):
    """A two-legged machine: dark limbs under armour plates, a boxy chest and pelvis."""
    m = {'legs': R_['joint'], 'torso': R_['plate'], 'skin': R_['joint'], 'arm': R_['joint'], 'forearm': R_['joint'], 'hand': R_['dark'],
         'shin': R_['joint'], 'feet': R_['dark']}
    hips, spine, head = biped(rig, m, chest=chest, arm_r=arm_r, leg_r=leg_r, hip_w=0.11, body=False, foot=(0.14, 0.26, 0.08))
    box(hips, (0.32, 0.22, 0.14), (0, 0, 0), m=R_['dark'], bev=0.03, name='pelvis')
    cyl(spine, 0.09, 0.2, (0, 0, 0.1), m=R_['joint'], seg=14, name='waist', axis='Z')
    box(spine, chest, (0, 0, 0.36), m=R_['plate'], bev=0.06, name='chest')
    box(spine, (chest[0] * 0.6, 0.03, chest[2] * 0.4), (0, -chest[1] / 2 - 0.005, 0.32), m=R_['dark'], bev=0.01, name='chest_panel')
    for k in range(3):
        box(spine, (chest[0] * 0.5, 0.012, 0.016), (0, -chest[1] / 2 - 0.022, 0.28 + k * 0.035), m=R_['joint'], bev=0.003, name=f'vent{k}')
    for side, sx in (('R', -1), ('L', 1)):
        jj = rig.joints
        box(jj['sh' + side], (0.17, 0.2, 0.14), (sx * 0.02, 0, 0.0), m=R_['plate'], bev=0.04, name='pad' + side)
        box(jj['el' + side], (0.11, 0.11, 0.2), (0, 0, -0.14), m=R_['plate'], bev=0.025, name='forearm' + side)
        box(jj['hip' + side], (0.15, 0.16, 0.26), (0, -0.01, -0.2), m=R_['plate'], bev=0.035, name='thigh' + side)
        box(jj['kn' + side], (0.13, 0.13, 0.28), (0, -0.02, -0.2), m=R_['plate'], bev=0.03, name='shin' + side)
        ball(jj['kn' + side], 0.06, (0, -0.02, 0), m=R_['dark'], name='knee' + side)
    return hips, spine, head


def build_robot_security(rig):
    R_ = robot_mats((0.55, 0.56, 0.58), accent=(0.75, 0.5, 0.04), light=(0.2, 0.65, 1.0))
    hips, spine, head = robot_body(rig, R_)
    for k in range(4):
        box(spine, (0.06, 0.012, 0.04), (-0.15 + k * 0.1, -0.147, 0.5), rot=(0, 35, 0), m=R_['accent'] if k % 2 == 0 else R_['black'], bev=0.003, name=f'hazard{k}')
    box(head, (0.2, 0.2, 0.17), (0, 0, 0.09), m=R_['plate'], bev=0.05, name='helm')
    box(head, (0.19, 0.04, 0.05), (0, -0.1, 0.1), m=R_['light'], bev=0.012, name='visor')
    box(head, (0.12, 0.05, 0.05), (0, -0.09, 0.03), m=R_['dark'], bev=0.015, name='grille')
    cyl(head, 0.008, 0.16, (0.07, 0.04, 0.24), m=R_['dark'], seg=6, name='antenna', axis='Z')
    ball(head, 0.015, (0.07, 0.04, 0.32), m=glow('tip', (1.0, 0.15, 0.05), 2.0), name='antenna_tip')
    # A stun baton in the right hand, a gun built into the left forearm.
    w = held(rig, 'R', rot=(-10, 0, 0))
    cyl(w, 0.022, 0.5, (0, -0.15, 0), m=R_['dark'], seg=10, name='baton')
    cyl(w, 0.03, 0.08, (0, -0.42, 0), m=R_['light'], seg=10, name='baton_tip')
    el = rig.joints['elL']
    cyl(el, 0.035, 0.22, (0.0, -0.05, -0.3), m=R_['dark'], seg=12, axis='Z', name='gun')
    rig.parts['flash'] = flash(el, (0.0, -0.05, -0.43), 0.14, rot=(-90, 0, 0))
    rig.parts['zap'] = sparks(w, (0, -0.44, 0), 0.25, name='zap', seed=9)
    wreck_parts(rig, spine, (0, -0.05, 0.4), 0.35)


def frames_robot_security():
    stance = {'shR': (-10, 0, -8), 'elR': (-40, 0, 0), 'shL': (0, 0, 8), 'elL': (-20, 0, 0), **legs_still(4, 4)}
    walks = []
    for k, w in enumerate(walk(swing=20, knee=34, arm=14)):
        walks.append(add({'shR': (-10, 0, -8), 'elR': (-40, 0, 0), 'shL': (0, 0, 8), 'elL': (-20, 0, 0)}, w, {'@root': (0, 0, 0.0)}))
    aim = add(stance, {'shL': (-88, 0, -6), 'elL': (0, 0, 0), 'spine': (0, -12, 0), 'head': (0, -8, 0)})
    fire_ = add(aim, {'show': ('flash',)})
    wind = add(stance, {'shR': (-150, 0, -10), 'elR': (-50, 0, 0), 'spine': (-6, 14, 0)})
    hit = add(stance, {'shR': (-60, 0, 16), 'elR': (-10, 0, 0), 'spine': (14, -14, 0), 'show': ('zap',)})
    pain = add(stance, {'spine': (-14, 0, 6), 'head': (-14, 12, 0), 'shR': (20, 0, -25), 'shL': (16, 0, 25), 'show': ('sparks',)})
    deaths = death_kneel(extra={})
    deaths[0] = add(deaths[0], {'show': ('sparks', 'boom')})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    deaths[2] = add(deaths[2], {'show': ('smoke',)})
    deaths[3] = add(deaths[3], {'show': ('smoke',)})
    return humanoid_set(stance, walks, [aim, fire_, wind, hit], pain, deaths)


creature('robot_security', 'robots', 'Security robot', 'Security robots', build_robot_security, frames_robot_security, 0.82, 1.1, pool=OIL, blood='oil',
         tags=['robot', 'security', 'guard', 'machine', 'stun baton'], packs=['scifi', 'urban'], radius=0.3, hit=6.6, stride=0.38, pain=0.25, keep=3,
         attacks=[gunfire(3, 1.8), melee(0.3, 0.5, [('attack2', 0.3), ('attack3', 0.14, True), ('attack2', 0.2)], 0.9)],
         stats=st(110, 9, 1.9, 60, 20), voice={'preset': 'robot', 'pitch': 1.0},
         notes='White-and-yellow guard robot with a blue visor, a stun baton and an arm gun. Fires bursts; zaps up close.')


# --------------------------------------------------------------------- attack drone (flies)
def build_robot_drone(rig):
    R_ = robot_mats((0.3, 0.32, 0.3), accent=(0.75, 0.15, 0.05), light=(1.0, 0.1, 0.05))
    body = rig.joint('body', rig.root, (0, 0, 0.3))
    ball(body, 1.0, (0, 0, 0), scale=(0.17, 0.2, 0.09), m=R_['plate'], name='hull')
    box(body, (0.2, 0.3, 0.04), (0, 0.02, 0.07), m=R_['dark'], bev=0.015, name='spine')
    ball(body, 0.05, (0, -0.17, 0.0), scale=(1.0, 0.6, 1.0), m=R_['black'], name='eye_socket')
    ball(body, 0.03, (0, -0.19, 0.0), m=R_['light'], name='eye')
    for k, (x, y) in enumerate(((-0.27, -0.24), (0.27, -0.24), (-0.27, 0.24), (0.27, 0.24))):
        rod(body, (0, 0, 0.02), (x, y, 0.05), 0.022, m=R_['dark'], name=f'arm{k}')
        cyl(body, 0.045, 0.06, (x, y, 0.05), m=R_['joint'], seg=12, name=f'hub{k}', axis='Z')
        torus(body, 0.15, 0.008, (x, y, 0.08), m=R_['accent'], seg=24, seg2=5, name=f'guard{k}')
        r = rig.joint(f'rotor{k}', body, (x, y, 0.09))
        for b in range(2):
            box(r, (0.26, 0.03, 0.006), (0, 0, 0), rot=(0, 0, b * 90), m=R_['black'], bev=0.002, name=f'blade{k}{b}')
    gun = rig.joint('gun', body, (0, -0.02, -0.09))
    box(gun, (0.09, 0.14, 0.08), (0, 0.0, 0), m=R_['dark'], bev=0.015, name='gun_body')
    cyl(gun, 0.018, 0.2, (0, -0.15, 0), m=R_['joint'], seg=10, name='gun_barrel')
    rig.parts['flash'] = flash(gun, (0, -0.26, 0), 0.12, rot=(0, 0, 180))
    for sx in (-1, 1):
        rod(body, (sx * 0.08, 0.05, -0.06), (sx * 0.12, 0.05, -0.17), 0.012, m=R_['dark'], name=f'skid_leg{sx}')
        box(body, (0.02, 0.2, 0.02), (sx * 0.12, 0.05, -0.17), m=R_['dark'], bev=0.005, name=f'skid{sx}')
    wreck_parts(rig, body, (0, 0, 0.05), 0.3)


def frames_robot_drone():
    def spin(k, tilt=(0, 0, 0)):
        return {**{f'rotor{i}': (0, 0, (k * 37 + i * 20) % 90) for i in range(4)}, 'body': tilt}
    frames_ = {'idle': spin(0)}
    for k in range(4):
        frames_[f'walk{k}'] = add(spin(k + 1, (10, 0, 0)), {'@root': (0, 0, 0.012 * [0, 1, 2, 1][k])})
    frames_['attack0'] = add(spin(1, (-4, 0, 0)), {'gun': (-6, 0, 0)})
    frames_['attack1'] = add(spin(2, (-4, 0, 0)), {'gun': (-6, 0, 0), '@gun': (0, 0.03, 0), 'show': ('flash',)})
    frames_['pain'] = add(spin(3, (-10, 18, 0)), {'show': ('sparks',)})
    frames_['death0'] = add(spin(0, (-15, 30, 20)), {'show': ('sparks', 'boom')})
    frames_['death1'] = add(spin(0, (20, 70, 60)), {'show': ('boom',)})
    frames_['death2'] = add(spin(0, (10, 25, 40)), {'show': ('smoke',)})
    wreck = {'body': (6, 18, 40), 'rotor0': (30, 0, 10), 'rotor3': (-25, 10, 0), 'gun': (40, 0, 0), 'show': ('smoke', 'pool')}
    frames_['death3'] = wreck
    frames_['death4'] = add(wreck, {'show': ()})
    return frames_


creature('robot_attack_drone', 'robots', 'Attack drone', 'Drones', build_robot_drone, frames_robot_drone, 0.26, 1.2, pool=OIL, blood='oil', moves='fly',
         fly={'height': 7}, tags=['drone', 'flying', 'quadcopter', 'machine', 'robot'], packs=['scifi', 'military', 'urban'], radius=0.28, hit=2.4,
         stride=0.3, pain=0.3, keep=4, attacks=[gunfire(3, 1.6)], stats=st(35, 6, 3.4, 65, 24), voice={'preset': 'drone', 'pitch': 1.0},
         extra={'pool_at': 'body'}, notes='A four-rotor gun drone with a red eye. Hovers out of reach and fires short bursts.')


# --------------------------------------------------------------------- spider robot
SPIDERBOT_T = leg_table(3, [(0.16, -0.12, 0.0), (0.18, 0.0, 0.0), (0.16, 0.12, 0.0)], [(0.5, -0.4), (0.6, 0.0), (0.5, 0.4)])


def build_robot_spider(rig):
    R_ = robot_mats((0.3, 0.3, 0.28), accent=(0.75, 0.5, 0.04), light=(1.0, 0.15, 0.05))
    body = rig.joint('body', rig.root, (0, 0, 0.38))
    cyl(body, 0.24, 0.12, (0, 0, 0), m=R_['plate'], seg=6, bev=0.02, name='hull', axis='Z')
    cyl(body, 0.2, 0.06, (0, 0, 0.08), m=R_['dark'], seg=6, name='deck', axis='Z')
    ball(body, 0.12, (0, 0.02, 0.1), scale=(1.0, 1.0, 0.65), m=R_['joint'], name='dome')
    for k in range(3):
        cyl(body, 0.025, 0.02, (-0.05 + k * 0.05, -0.1, 0.12), rot=(60, 0, 0), m=R_['light'], seg=10, name=f'eye{k}')
    box(body, (0.4, 0.04, 0.03), (0, -0.2, 0.03), m=R_['accent'], bev=0.006, name='bumper')
    gun = rig.joint('gun', body, (0, -0.2, -0.06))
    for x in (-0.09, 0.09):
        box(gun, (0.06, 0.12, 0.06), (x, 0.0, 0), m=R_['dark'], bev=0.01, name=f'gunbox{x}')
        cyl(gun, 0.016, 0.16, (x, -0.12, 0), m=R_['joint'], seg=10, name=f'barrel{x}')
    rig.parts['flash'] = empty('flashes', gun)
    for x in (-0.09, 0.09):
        flash(rig.parts['flash'], (x, -0.22, 0), 0.1, rot=(0, 0, 180), name=f'flash{x}')
    arthro_legs(rig, body, SPIDERBOT_T, 0.34, 0.42, 0.03, R_['dark'], R_['accent'], tip_m=R_['joint'])
    wreck_parts(rig, body, (0, 0, 0.1), 0.35)


def frames_robot_spider():
    t = SPIDERBOT_T
    a0 = {'body': (-6, 0, 0), 'gun': (-4, 0, 0), 'ik': legs_reach(t, feet_at(t, spread=1.05))}
    a1 = add(a0, {'@gun': (0, 0.03, 0), 'show': ('flash',)})
    pain = {'body': (6, 0, 10), '@body': (0, 0, -0.04), 'show': ('sparks',), 'ik': legs_reach(t, feet_at(t, spread=1.12))}
    deaths = bug_death(t, extra={0: {'show': ('sparks', 'boom')}, 1: {'show': ('boom',)}, 2: {'show': ('smoke',)}, 3: {'show': ('smoke',)}}, fan=(-40, 0, 40))
    return bug_frames(t, {}, lambda k: {'body': (0, 0, 3 * (1 if k < 2 else -1))}, [a0, a1], pain, deaths, stride=0.24, lift=0.1)


creature('robot_spider', 'robots', 'Spider robot', 'Walkers', build_robot_spider, frames_robot_spider, 0.52, 1.6, pool=OIL, blood='oil',
         tags=['robot', 'spider', 'six legs', 'walker', 'machine'], packs=['scifi', 'military'], radius=0.42, hit=4.2, stride=0.3, pain=0.15, keep=3,
         attacks=[gunfire(4, 1.8)], stats=st(140, 7, 2.6, 60, 22), voice={'preset': 'mech', 'pitch': 1.2}, extra={'pool_at': 'body', 'pool_scale': 1.4},
         notes='A six-legged hexagonal walker with three red eyes and twin guns underneath. Scuttles and fires bursts.')


# --------------------------------------------------------------------- autonomous tank
def build_robot_tank(rig):
    R_ = robot_mats((0.24, 0.27, 0.2), accent=(0.75, 0.5, 0.04), light=(1.0, 0.2, 0.05))
    body = rig.joint('body', rig.root, (0, 0, 0.22))
    for sx in (-1, 1):
        box(body, (0.18, 0.86, 0.22), (sx * 0.3, 0, -0.06), m=R_['black'], bev=0.08, name=f'track{sx}')
        for k in range(5):
            w = rig.joint(f'wheel{sx}{k}', body, (sx * 0.3, -0.32 + k * 0.16, -0.08))
            cyl(w, 0.07, 0.19, (0, 0, 0), m=R_['joint'], seg=14, name=f'wheel{sx}{k}', axis='X')
            box(w, (0.192, 0.11, 0.02), (0, 0, 0), m=R_['dark'], bev=0.004, name=f'spoke{sx}{k}')
        box(body, (0.2, 0.9, 0.05), (sx * 0.3, 0, 0.07), m=R_['plate'], bev=0.015, name=f'fender{sx}')
    box(body, (0.44, 0.78, 0.18), (0, 0, 0.05), m=R_['plate'], bev=0.04, name='hull')
    box(body, (0.45, 0.08, 0.05), (0, -0.39, 0.06), m=R_['accent'], bev=0.01, name='bumper')
    for sx in (-1, 1):
        cyl(body, 0.025, 0.02, (sx * 0.15, -0.4, 0.1), m=R_['light'], seg=10, name=f'lamp{sx}')
    tur = rig.joint('turret', body, (0, 0.04, 0.15))
    cyl(tur, 0.2, 0.14, (0, 0, 0.07), m=R_['plate'], seg=8, bev=0.02, name='turret', axis='Z')
    box(tur, (0.14, 0.12, 0.06), (0.1, 0.1, 0.17), m=R_['dark'], bev=0.015, name='sensor')
    cyl(tur, 0.025, 0.02, (0.1, 0.035, 0.17), m=R_['light'], seg=10, name='eye')
    gun = rig.joint('gun', tur, (0, -0.16, 0.08))
    cyl(gun, 0.045, 0.5, (0, -0.25, 0), m=R_['dark'], seg=14, name='cannon')
    cyl(gun, 0.06, 0.08, (0, -0.48, 0), m=R_['joint'], seg=14, name='brake')
    cyl(gun, 0.012, 0.18, (0.08, -0.08, 0.0), m=R_['dark'], seg=8, name='mg')
    rig.parts['flash'] = flash(gun, (0, -0.55, 0), 0.24, rot=(0, 0, 180))
    rig.parts['mgflash'] = flash(gun, (0.08, -0.19, 0.0), 0.08, rot=(0, 0, 180), name='mgflash')
    wreck_parts(rig, tur, (0, 0, 0.12), 0.4)


def frames_robot_tank():
    def roll(k, tilt=0):
        return {**{f'wheel{sx}{i}': (k * 30, 0, 0) for sx in (-1, 1) for i in range(5)}, 'body': (tilt, 0, 0)}
    frames_ = {'idle': roll(0)}
    for k in range(4):
        frames_[f'walk{k}'] = add(roll(k), {'@body': (0, 0, 0.008 * (k % 2)), 'turret': (0, 0, 2 * (1 if k < 2 else -1))})
    frames_['attack0'] = add(roll(0), {'gun': (-6, 0, 0)})
    frames_['attack1'] = add(roll(0, -3), {'gun': (-8, 0, 0), '@gun': (0, 0.06, 0), 'show': ('flash',)})
    frames_['attack2'] = add(roll(0), {'gun': (-4, 0, 0), 'show': ('mgflash',)})
    frames_['pain'] = add(roll(0, 4), {'turret': (0, 0, 10), 'show': ('sparks',)})
    frames_['death0'] = add(roll(0, -4), {'show': ('sparks', 'boom')})
    frames_['death1'] = add(roll(0, 6), {'turret': (8, 0, 30), '@turret': (0, 0, 0.12), 'show': ('boom',)})
    frames_['death2'] = add(roll(0), {'turret': (14, 6, 40), '@turret': (0.04, 0, 0.05), 'gun': (20, 0, 0), 'show': ('smoke',)})
    wreck = add(roll(0), {'turret': (10, 8, 42), '@turret': (0.06, 0, 0.0), 'gun': (24, 0, 0), 'show': ('smoke', 'pool')})
    frames_['death3'] = wreck
    frames_['death4'] = add(wreck, {'show': ()})
    return frames_


creature('robot_tank', 'robots', 'Autonomous tank', 'Vehicles', build_robot_tank, frames_robot_tank, 0.5, 1.5, pool=OIL, blood='oil',
         tags=['tank', 'tracked', 'vehicle', 'machine', 'cannon'], packs=['military', 'scifi'], radius=0.48, hit=4.0, stride=0.35, pain=0.05, keep=5,
         attacks=[shoot('fireball', [('attack0', 0.6), ('attack1', 0.16, True), ('attack0', 0.4)], lo=2, cooldown=3.0, missile='rocket'),
                  gunfire(5, 2.2, flash='attack2')],
         stats=st(420, 22, 1.6, 55, 28), voice={'preset': 'mech', 'pitch': 0.9}, icon='idle_r1', extra={'pool_at': 'body', 'pool_scale': 1.6},
         notes='A small driverless tank with a cannon and a machine gun. Shells burst on impact.')


# --------------------------------------------------------------------- strider (a walking turret)
def build_robot_strider(rig):
    R_ = robot_mats((0.5, 0.42, 0.3), accent=(0.1, 0.1, 0.1), light=(0.3, 1.0, 0.4))
    m = {'legs': R_['dark'], 'torso': R_['plate'], 'skin': R_['joint'], 'arm': R_['joint'], 'forearm': R_['joint'], 'hand': R_['dark'],
         'shin': R_['joint'], 'feet': R_['dark']}
    hips, spine, head = biped(rig, m, chest=(0.3, 0.3, 0.3), arm_r=0.03, leg_r=0.075, hip_w=0.16, thigh=0.42, shin=0.5, body=False, feet='none')
    # Legs that bend backwards at the knee, on wide splayed feet.
    for side, sx in (('R', -1), ('L', 1)):
        rig.rest['hip' + side] = (rig.rest['hip' + side][0], Vector((32, 0, 0)))
        rig.rest['kn' + side] = (rig.rest['kn' + side][0], Vector((-70, 0, 0)))
        rig.rest['an' + side] = (rig.rest['an' + side][0], Vector((38, 0, 0)))
        box(rig.joints['hip' + side], (0.14, 0.14, 0.32), (0, 0, -0.2), m=R_['plate'], bev=0.03, name='thigh' + side)
        ball(rig.joints['kn' + side], 0.07, (0, 0, 0), m=R_['dark'], name='knee' + side)
        an = rig.joints['an' + side]
        for k, a in enumerate((-30, 0, 30)):
            box(an, (0.05, 0.22, 0.04), (0, -0.08, -0.03), rot=(0, 0, a), m=R_['dark'], bev=0.01, name=f'toe{side}{k}')
        box(an, (0.06, 0.12, 0.04), (0, 0.08, -0.03), m=R_['dark'], bev=0.01, name='heel' + side)
    for jn in ('shR', 'shL', 'elR', 'elL', 'handR', 'handL'):
        for o in rig.joints[jn].children:
            o.hide_render = True
    # The body: a gun pod with a sensor strip, twin cannons on the sides.
    box(hips, (0.5, 0.56, 0.3), (0, -0.02, 0.18), m=R_['plate'], bev=0.06, name='pod')
    box(hips, (0.3, 0.06, 0.08), (0, -0.3, 0.24), m=R_['black'], bev=0.015, name='visor')
    box(hips, (0.22, 0.03, 0.03), (0, -0.33, 0.24), m=R_['light'], bev=0.008, name='sensor')
    box(hips, (0.52, 0.04, 0.05), (0, -0.25, 0.08), m=R_['accent'], bev=0.01, name='stripe')
    rig.parts['flash'] = empty('flashes', hips)
    for sx in (-1, 1):
        box(hips, (0.1, 0.3, 0.12), (sx * 0.31, -0.08, 0.16), m=R_['dark'], bev=0.02, name=f'gunpod{sx}')
        cyl(hips, 0.03, 0.3, (sx * 0.31, -0.36, 0.16), m=R_['joint'], seg=12, name=f'cannon{sx}')
        flash(rig.parts['flash'], (sx * 0.31, -0.52, 0.16), 0.16, rot=(0, 0, 180), name=f'flash{sx}')
    for k in range(2):
        cyl(hips, 0.008, 0.2, (0.15 - k * 0.05, 0.18, 0.42), m=R_['dark'], seg=6, name=f'antenna{k}', axis='Z')
    wreck_parts(rig, hips, (0, 0, 0.2), 0.4)


def frames_robot_strider():
    def step(k):
        a = {'hipR': (-26, 0, 0), 'knR': (-10, 0, 0), 'hipL': (16, 0, 0), 'knL': (-30, 0, 0), 'anL': (14, 0, 0), '@root': (0, 0, 0.0)}
        b = {'hipR': (0, 0, 0), 'knR': (0, 0, 0), 'hipL': (-14, 0, 0), 'knL': (-40, 0, 0), 'anL': (30, 0, 0), '@root': (0, 0, 0.02)}
        return [a, b, mirror(a), mirror(b)][k]
    stance = {'hipR': (0, 0, -3), 'hipL': (0, 0, 3)}
    frames_ = {'idle': stance}
    for k in range(4):
        frames_[f'walk{k}'] = add(step(k), {'hips': (0, 4 * (1 if k < 2 else -1), 0)})
    frames_['attack0'] = add(stance, {'hips': (-4, 0, 0), 'knR': (-10, 0, 0), 'knL': (-10, 0, 0)})
    frames_['attack1'] = add(frames_['attack0'], {'@hips': (0, 0.03, 0), 'show': ('flash',)})
    frames_['pain'] = add(stance, {'hips': (8, 0, 10), 'show': ('sparks',)})
    frames_['death0'] = add(stance, {'hips': (-10, 0, -10), 'show': ('sparks', 'boom')})
    frames_['death1'] = {'@root': (0, 0, -0.25), 'hipR': (-50, 0, -10), 'knR': (-60, 0, 0), 'hipL': (-40, 0, 10), 'knL': (-70, 0, 0), 'hips': (15, 0, 0),
                         'show': ('boom',)}
    frames_['death2'] = {'root': (0, 40, 30), 'hipR': (-60, 0, -10), 'knR': (-60, 0, 0), 'hipL': (-30, 0, 10), 'knL': (-50, 0, 0), 'hips': (20, 0, 0),
                         'show': ('smoke',)}
    wreck = {'root': (0, 82, 75), 'hipR': (-30, 0, -10), 'knR': (-40, 0, 0), 'hipL': (-10, 0, 10), 'knL': (-30, 0, 0), 'hips': (10, 0, 0),
             'show': ('smoke', 'pool')}
    frames_['death3'] = wreck
    frames_['death4'] = add(wreck, {'show': ()})
    return frames_


creature('robot_strider', 'robots', 'Walking turret', 'Walkers', build_robot_strider, frames_robot_strider, 0.9, 1.4, pool=OIL, blood='oil',
         tags=['robot', 'walker', 'turret', 'two legs', 'machine'], packs=['scifi', 'military'], radius=0.4, hit=7.0, stride=0.45, pain=0.1, keep=4,
         attacks=[gunfire(4, 1.8)], stats=st(200, 9, 1.8, 55, 24), voice={'preset': 'mech', 'pitch': 1.1}, icon='idle_r1', extra={'pool_at': 'hips'},
         notes='A gun pod on two backward-bending legs, with twin cannons and a green sensor strip. Fires long bursts.')


# --------------------------------------------------------------------- the zombie family
# One recipe for the walking dead: a skin, an outfit, a gait and an attack. The outfits
# are what the person wore (shirt and trousers, lab coat, hard hat and safety vest,
# soldier's kit, riot armour, hazmat suit, burial shroud), so each reads at a glance.

ZOMBIES = {
    'lost_clerk': dict(skin=(0.33, 0.34, 0.27), shirt=(0.28, 0.3, 0.36), pants=(0.16, 0.13, 0.1), outfit='civilian', gait='shamble', eye=(0.9, 0.85, 0.55)),
    'scientist': dict(skin=(0.36, 0.37, 0.31), shirt=(0.15, 0.2, 0.3), pants=(0.12, 0.12, 0.13), outfit='labcoat', gait='shamble', eye=(0.9, 0.85, 0.55)),
    'worker': dict(skin=(0.31, 0.3, 0.25), shirt=(0.12, 0.16, 0.24), pants=(0.12, 0.16, 0.24), outfit='worker', gait='lurch', eye=(0.9, 0.85, 0.55)),
    'soldier': dict(skin=(0.3, 0.31, 0.25), shirt=(0.1, 0.12, 0.08), pants=(0.1, 0.12, 0.08), outfit='soldier', gait='march', eye=(0.9, 0.3, 0.1)),
    'riot': dict(skin=(0.32, 0.33, 0.27), shirt=(0.05, 0.055, 0.06), pants=(0.05, 0.055, 0.06), outfit='riot', gait='lurch', eye=(0.9, 0.85, 0.55)),
    'hazmat': dict(skin=(0.3, 0.38, 0.22), shirt=(0.62, 0.5, 0.06), pants=(0.62, 0.5, 0.06), outfit='hazmat', gait='shamble', eye=(0.5, 1.0, 0.2)),
    'burned': dict(skin=(0.06, 0.045, 0.04), shirt=None, pants=(0.05, 0.04, 0.035), outfit='burned', gait='lurch', eye=(1.0, 0.5, 0.1)),
    'frozen': dict(skin=(0.42, 0.52, 0.6), shirt=(0.2, 0.26, 0.32), pants=(0.12, 0.15, 0.2), outfit='frozen', gait='shamble', eye=(0.5, 0.9, 1.0)),
    'spitter': dict(skin=(0.34, 0.36, 0.22), shirt=(0.3, 0.27, 0.2), pants=(0.15, 0.13, 0.1), outfit='spitter', gait='lurch', eye=(0.7, 1.0, 0.25)),
    'screamer': dict(skin=(0.46, 0.44, 0.4), shirt=None, pants=(0.18, 0.16, 0.14), outfit='screamer', gait='shamble', eye=(1.0, 0.95, 0.8)),
    'shroud': dict(skin=(0.3, 0.27, 0.22), shirt=(0.52, 0.48, 0.4), pants=(0.52, 0.48, 0.4), outfit='shroud', gait='jerk', eye=(1.0, 0.3, 0.15)),
    'patient': dict(skin=(0.4, 0.38, 0.33), shirt=(0.42, 0.55, 0.56), pants=(0.4, 0.38, 0.33), outfit='patient', gait='jerk', eye=(0.9, 0.85, 0.6)),
    'fungal': dict(skin=(0.4, 0.42, 0.28), shirt=(0.24, 0.2, 0.11), pants=(0.16, 0.11, 0.07), outfit='fungal', gait='shamble', eye=(0.95, 0.75, 0.3)),
    'clone': dict(skin=(0.66, 0.56, 0.54), shirt=None, pants=(0.26, 0.38, 0.4), outfit='clone', gait='jerk', eye=(0.4, 0.75, 0.9)),
    'host': dict(skin=(0.36, 0.4, 0.34), shirt=(0.3, 0.34, 0.38), pants=(0.22, 0.25, 0.28), outfit='host', gait='lurch', eye=(0.5, 1.0, 0.35)),
    'stitched': dict(skin=(0.5, 0.42, 0.37), shirt=None, pants=(0.2, 0.17, 0.14), outfit='stitched', gait='lurch', eye=(0.95, 0.85, 0.5)),
    'bioweapon': dict(skin=(0.46, 0.42, 0.24), shirt=None, pants=(0.14, 0.14, 0.15), outfit='bioweapon', gait='lurch', eye=(0.9, 1.0, 0.3)),
}


def zombie_head(head, skin, dark, eye, socket, gore, r=0.1, jaw=0.0):
    ball(head, r, (0, 0, 0.1), scale=(0.9, 1.0, 1.12), m=skin, name='skull')
    eyes(head, eye, y=-r * 0.86, z=0.12, dx=r * 0.38, r=r * 0.085, socket=socket)
    box(head, (0.065, 0.04, 0.035 + jaw), (0, -r * 0.82, 0.04 - jaw / 2), m=gore, bev=0.012, name='mouth')
    for x, z in ((-0.05, 0.17), (0.04, 0.19), (0.0, 0.21)):
        ball(head, r * 0.24, (x, 0.02, z), m=dark, name=f'patch{x}')


def make_zombie(kind):
    Z = ZOMBIES[kind]
    big = kind in ('riot', 'stitched')

    def build(rig):
        skin = mt('skin', Z['skin'], rough=0.7)
        dark = mt('skin_dark', tuple(c * 0.55 for c in Z['skin']), rough=0.8)
        gore = mt('gore', (0.24, 0.015, 0.012), rough=0.35)
        socket = mt('socket', (0.03, 0.02, 0.02))
        eye = glow('eye', Z['eye'], 1.4)
        shirt = mt('shirt', Z['shirt'], rough=0.9) if Z['shirt'] else skin
        pants = mt('pants', Z['pants'], rough=0.9)
        shoe = mt('shoe', (0.05, 0.04, 0.035), rough=0.7)
        m = skin_set(skin, dark, cloth=shirt, cloth2=pants, feet=shoe)
        if kind in ('hazmat', 'riot', 'soldier', 'worker', 'frozen'):
            m['arm'] = m['forearm'] = shirt
        if kind == 'hazmat':
            m['hand'] = m['feet'] = mt('glove', (0.05, 0.05, 0.05), rough=0.6)
        if kind == 'patient':
            m['arm'] = m['forearm'] = m['feet'] = skin
        hips, spine, head = biped(rig, m, chest=(0.38, 0.22, 0.3) if not big else (0.42, 0.25, 0.32), arm_r=0.06, leg_r=0.088,
                                  hip_w=0.095, upper=0.3, fore=0.29)
        o = Z['outfit']
        if o == 'stitched':
            rig.root.scale = (1.22, 1.22, 1.22)
        if o in ('civilian', 'spitter'):
            for k, (x, z, s_) in enumerate(((-0.08, 0.3, 0.09), (0.1, 0.06, 0.1), (0.04, 0.42, 0.06))):
                box(spine, (s_, 0.012, s_ * 0.8), (x, -0.115, z), m=gore if k != 1 else skin, bev=0.004, name=f'stain{k}')
            box(spine, (0.06, 0.014, 0.18), (0.0, -0.116, 0.36), m=mt('tie', (0.35, 0.06, 0.05)), bev=0.004, name='tie') if kind == 'lost_clerk' else None
            for side in ('R', 'L'):
                cyl(rig.joints['sh' + side], 0.075, 0.18, (0, 0, -0.07), m=shirt, seg=12, name='sleeve' + side, axis='Z')
        if o == 'labcoat':
            coat = mt('coat', (0.62, 0.62, 0.6), rough=0.85)
            c = cyl(spine, 0.25, 0.95, (0, 0.01, 0.12), m=coat, r2=0.21, seg=20, name='coat', axis='Z')
            c.scale = (1.0, 0.75, 1.0)
            box(spine, (0.09, 0.02, 0.6), (0, -0.16, 0.25), m=shirt, bev=0.005, name='coat_gap')
            for side in ('R', 'L'):
                cyl(rig.joints['sh' + side], 0.07, 0.42, (0, 0, -0.2), m=coat, seg=12, name='coat_sleeve' + side, axis='Z')
                cyl(rig.joints['el' + side], 0.066, 0.2, (0, 0, -0.06), m=coat, seg=12, name='coat_cuff' + side, axis='Z')
            for k, (x, z) in enumerate(((0.09, 0.05), (-0.11, 0.3), (0.05, -0.2))):
                box(spine, (0.08, 0.012, 0.07), (x, -0.17, z), m=gore, bev=0.004, name=f'coat_blood{k}')
            box(spine, (0.06, 0.012, 0.03), (-0.1, -0.165, 0.4), m=mt('badge', (0.2, 0.35, 0.6)), bev=0.003, name='badge')
            for sx in (-1, 1):
                torus(head, 0.022, 0.004, (sx * 0.038, -0.098, 0.12), rot=(90, 0, 0), m=mt('specs', (0.05, 0.05, 0.05), 0.6, 0.3), seg=12, seg2=4, name=f'glasses{sx}')
        if o == 'worker':
            vest = mt('vest', (0.9, 0.3, 0.02), rough=0.6)
            refl = mt('reflect', (0.75, 0.75, 0.6), 0.3, 0.3)
            box(spine, (0.42, 0.26, 0.32), (0, 0, 0.35), m=vest, bev=0.04, name='vest')
            for z in (0.26, 0.4):
                box(spine, (0.43, 0.262, 0.03), (0, 0, z), m=refl, bev=0.006, name=f'stripe{z}')
            hat = mt('hardhat', (0.85, 0.65, 0.05), 0.0, 0.35)
            ball(head, 0.122, (0, 0.0, 0.17), scale=(1.0, 1.08, 0.7), m=hat, name='hardhat')
            box(head, (0.24, 0.29, 0.015), (0, -0.02, 0.15), m=hat, bev=0.006, name='brim')
            box(hips, (0.34, 0.22, 0.06), (0, 0, 0.05), m=mt('toolbelt', (0.2, 0.12, 0.05)), bev=0.01, name='toolbelt')
        if o == 'soldier':
            vest = mt('vest', (0.15, 0.14, 0.09), rough=0.8)
            box(spine, (0.43, 0.27, 0.33), (0, 0, 0.35), m=vest, bev=0.04, name='vest')
            for x in (-0.11, 0.0, 0.11):
                box(spine, (0.08, 0.05, 0.1), (x, -0.155, 0.26), m=vest, bev=0.015, name=f'pouch{x}')
            helm = mt('helmet', (0.12, 0.13, 0.09), 0.1, 0.6)
            ball(head, 0.128, (0, 0.012, 0.17), scale=(1.0, 1.05, 0.72), m=helm, name='helmet')
            box(head, (0.012, 0.02, 0.09), (0.11, -0.04, 0.09), rot=(0, 0, 0), m=mt('strap', (0.04, 0.04, 0.03)), bev=0.002, name='chinstrap')
            box(spine, (0.1, 0.014, 0.12), (0.1, -0.18, 0.38), m=gore, bev=0.004, name='vest_blood')
            gun = rig.joint('gun', spine, (-0.07, -0.17, 0.17), (-22, 0, 195))
            rifle = empty('rifle', gun)
            parts = M.build_rifle(rifle)
            rig.named['rifle'] = rifle
            rig.parts['flash'] = M.flash_star(rifle, parts['muzzle'], 0.14)
        if o == 'riot':
            armor = mt('armor', (0.08, 0.085, 0.09), 0.3, 0.5)
            visor = mt('visor', (0.15, 0.2, 0.22), 0.3, 0.1)
            box(spine, (0.48, 0.3, 0.36), (0, 0, 0.36), m=armor, bev=0.05, name='plate')
            box(spine, (0.3, 0.02, 0.06), (0, -0.155, 0.45), m=mt('police', (0.75, 0.75, 0.7)), bev=0.005, name='label')
            ball(head, 0.135, (0, 0.012, 0.14), scale=(1.0, 1.05, 0.9), m=armor, name='helmet')
            box(head, (0.22, 0.05, 0.12), (0, -0.12, 0.1), rot=(-10, 0, 0), m=visor, bev=0.015, name='visor')
            box(head, (0.08, 0.052, 0.012), (0.03, -0.148, 0.1), rot=(-10, 0, 35), m=mt('crack', (0.6, 0.65, 0.65)), bev=0.002, name='crack')
            for side, sx in (('R', -1), ('L', 1)):
                ball(rig.joints['sh' + side], 0.11, (sx * 0.02, 0, 0.0), scale=(1.1, 1.05, 0.8), m=armor, name='pad' + side)
                box(rig.joints['kn' + side], (0.12, 0.1, 0.3), (0, -0.04, -0.15), m=armor, bev=0.03, name='greave' + side)
                box(rig.joints['el' + side], (0.1, 0.1, 0.18), (0, 0, -0.13), m=armor, bev=0.025, name='bracer' + side)
        if o == 'hazmat':
            ball(head, 0.135, (0, 0.0, 0.11), scale=(1.0, 1.05, 1.08), m=shirt, name='hood')
            box(head, (0.17, 0.05, 0.12), (0, -0.115, 0.12), m=mt('visor', (0.08, 0.12, 0.08), 0.2, 0.1), bev=0.02, name='visor')
            cyl(head, 0.04, 0.05, (0, -0.15, 0.03), m=mt('filter', (0.07, 0.07, 0.07), 0.3, 0.5), seg=12, name='filter', axis='Y')
            tox = glow('toxic', (0.45, 1.0, 0.1), 1.2, base=(0.3, 0.6, 0.05))
            box(head, (0.07, 0.054, 0.05), (0.03, -0.12, 0.13), m=tox, bev=0.01, name='torn_visor')
            for k, (x, z) in enumerate(((-0.1, 0.12), (0.12, 0.32), (0.0, 0.45), (-0.06, -0.05))):
                ball(spine, 0.05, (x, -0.11, z), scale=(1.0, 0.5, 1.0), m=tox, name=f'sore{k}')
            for side in ('R', 'L'):
                ball(rig.joints['sh' + side], 0.04, (0, -0.06, -0.12), m=tox, name='armsore' + side)
            rig.parts['gas'] = burst_cloud(spine, (0, -0.2, 0.3), 0.45, [glow('gas', (0.4, 0.8, 0.08), 0.8), glow('gas2', (0.6, 1.0, 0.3), 1.2)], n=16, seed=8, name='gas')
        if o == 'burned':
            ember = glow('ember', (1.0, 0.35, 0.05), 2.0)
            rnd = random.Random(5)
            for parent, rad, cz, n in ((spine, (0.19, 0.11, 0.25), 0.3, 10), (rig.joints['hipR'], (0.08, 0.08, 0.2), -0.2, 3),
                                       (rig.joints['hipL'], (0.08, 0.08, 0.2), -0.2, 3), (rig.joints['shR'], (0.06, 0.06, 0.15), -0.15, 2),
                                       (rig.joints['shL'], (0.06, 0.06, 0.15), -0.15, 2)):
                for k in range(n):
                    d = (rnd.uniform(-1, 1), rnd.uniform(-1, 0.6), rnd.uniform(-1, 1))
                    p = E.on_ellipsoid((0, 0, cz), rad, d)
                    blob(parent, 0.012, tuple(p), scale=(1.0, 1.0, rnd.uniform(2.5, 5)), rot=(rnd.uniform(-40, 40), rnd.uniform(-40, 40), 0), m=ember, name=f'crack{k}')
            box(hips, (0.3, 0.2, 0.14), (0, 0, -0.05), m=pants, bev=0.03, name='scorched_shorts')
            smoke = mt('smoke', (0.12, 0.11, 0.1), 0.0, 1.0)
            for k in range(3):
                ball(head, 0.05 + k * 0.015, (0.03 * k, 0.03, 0.26 + k * 0.08), m=smoke, name=f'smoke{k}')
        if o == 'frozen':
            ice = mt('ice', (0.6, 0.8, 0.95), 0.0, 0.08, spec=0.8)
            frost = mt('frost', (0.75, 0.82, 0.88), 0.0, 0.6)
            rnd = random.Random(7)
            for parent, pts in ((spine, [(-0.18, 0.0, 0.5), (0.16, 0.05, 0.48), (0.05, 0.1, 0.4)]), (head, [(-0.06, 0.0, 0.2), (0.05, 0.03, 0.22)]),
                                (rig.joints['shL'], [(0.03, 0, -0.1)]), (rig.joints['hipR'], [(-0.04, -0.03, -0.25)])):
                for k, p in enumerate(pts):
                    for c in range(3):
                        cyl(parent, 0.025, rnd.uniform(0.08, 0.15), p, rot=(rnd.uniform(-35, 35), rnd.uniform(-35, 35), 0), m=ice, r2=0.003, seg=5, name=f'shard{k}{c}', axis='Z')
            box(spine, (0.39, 0.23, 0.08), (0, 0, 0.52), m=frost, bev=0.03, name='frost_collar')
            ball(head, 0.1, (0, 0.01, 0.18), scale=(1.0, 1.0, 0.45), m=frost, name='frost_cap')
        if o == 'spitter':
            sac = mt('sac', (0.45, 0.5, 0.18), 0.0, 0.35)
            ball(rig.joints['neck'], 0.09, (0, -0.04, 0.04), scale=(1.2, 1.0, 0.9), m=sac, name='throat_sac')
            for sx in (-1, 1):
                ball(head, 0.045, (sx * 0.065, -0.06, 0.05), m=sac, name=f'cheek{sx}')
            rig.parts['spit'] = orb(head, (0, -0.2, 0.04), 0.07, glow('spit', (0.45, 1.0, 0.1), 1.3), glow('spit_hot', (0.75, 1.0, 0.45), 2.2), name='spit', rings=False)
        if o == 'screamer':
            rag = mt('rag', (0.2, 0.18, 0.16), rough=0.95)
            box(hips, (0.29, 0.2, 0.22), (0, 0, -0.06), m=rag, bev=0.02, name='rags')
            for k in range(5):
                torus(spine, 0.12 + 0.02 * math.sin(k), 0.008, (0, 0.0, 0.25 + k * 0.06), m=dark, seg=16, seg2=4, name=f'rib{k}').scale = (1.1, 0.75, 1.0)
            rig.parts['wave'] = ring_wave(head, (0, -0.25, 0.04), 0.09, glow('wave', (0.8, 0.85, 1.0), 1.4), n=3)
        if o == 'shroud':
            wrap = mt('wrap', Z['shirt'], rough=0.95)
            c = cyl(spine, 0.24, 0.8, (0, 0.0, 0.18), m=wrap, r2=0.2, seg=16, name='shroud', axis='Z')
            c.scale = (1.0, 0.7, 1.0)
            for k in range(6):
                torus(spine, 0.22, 0.012, (0, 0, -0.15 + k * 0.12), m=mt('binding', (0.3, 0.26, 0.2)), seg=18, seg2=4, name=f'band{k}').scale = (1.0, 0.72, 1.0)
            ball(head, 0.115, (0, 0.01, 0.12), scale=(0.95, 1.05, 1.1), m=wrap, name='hood')
            box(head, (0.13, 0.03, 0.05), (0, -0.105, 0.12), m=socket, bev=0.01, name='slit')
            rig.parts['aura'] = burst_cloud(spine, (0, 0.04, 0.3), 0.3, [glow('aura', (0.4, 0.04, 0.02), 0.5)], n=6, seed=4, name='aura', spread=(1.3, 0.8, 1.2))
        if o == 'patient':  # hospital gown to the knees, bare arms, legs and feet, an ID band and a drip line taped to the arm
            gown = mt('gown', Z['shirt'], rough=0.9)
            dots = mt('gown_dots', tuple(c * 0.7 for c in Z['shirt']), rough=0.9)
            c = cyl(spine, 0.235, 0.9, (0, 0.01, 0.08), m=gown, r2=0.25, seg=18, name='gown', axis='Z')
            c.scale = (1.0, 0.74, 1.0)
            for k, (x, z) in enumerate(((-0.1, 0.4), (0.08, 0.3), (-0.04, 0.12), (0.12, -0.05), (-0.12, -0.18), (0.03, -0.28))):
                ball(spine, 0.018, (x, -0.178, z), scale=(1, 0.3, 1), m=dots, name=f'dot{k}')
            for k, (x, z, s_) in enumerate(((0.07, 0.36, 0.1), (-0.09, 0.0, 0.12), (0.02, -0.25, 0.08))):
                box(spine, (s_, 0.012, s_ * 1.3), (x, -0.18, z), m=gore, bev=0.004, name=f'gown_blood{k}')
            for side in ('R', 'L'):
                cyl(rig.joints['sh' + side], 0.075, 0.14, (0, 0, -0.05), m=gown, seg=12, name='gown_sleeve' + side, axis='Z')
            torus(rig.joints['handL'], 0.058, 0.012, (0, 0, 0.05), m=mt('idband', (0.8, 0.8, 0.78)), seg=12, seg2=4, name='idband')
            box(rig.joints['elR'], (0.05, 0.08, 0.05), (0, -0.04, -0.14), m=mt('tape', (0.75, 0.72, 0.62)), bev=0.006, name='drip_tape')
            rod(rig.joints['elR'], (0, -0.07, -0.14), (0.02, -0.02, 0.12), 0.006, m=mt('tube', (0.6, 0.65, 0.66), 0.0, 0.2), name='drip_tube')
        if o == 'fungal':  # shelf fungus grown out of the shoulders, chest, back, hip and one side of the skull; small glowing caps; spores drift from the gills
            cap = mt('fungus', (0.62, 0.28, 0.08), rough=0.75)
            rim = mt('fungus_rim', (0.86, 0.74, 0.5), rough=0.8)
            gill = glow('gills', (0.95, 0.72, 0.3), 1.0, base=(0.6, 0.4, 0.14))
            thread = mt('mycelium', (0.82, 0.8, 0.7), rough=0.9)
            for k, (parent, at, r) in enumerate(((rig.joints['shL'], (0.05, 0.0, 0.07), 0.12), (rig.joints['shL'], (0.07, -0.02, -0.08), 0.09),
                                                 (spine, (-0.1, 0.12, 0.45), 0.13), (spine, (0.08, 0.13, 0.3), 0.11), (spine, (-0.05, 0.13, 0.15), 0.09),
                                                 (spine, (0.1, -0.11, 0.36), 0.1), (spine, (0.06, -0.12, 0.22), 0.075), (rig.joints['shR'], (-0.04, -0.03, 0.02), 0.07),
                                                 (head, (0.08, 0.0, 0.17), 0.12), (head, (0.1, -0.03, 0.07), 0.08), (hips, (-0.12, -0.04, -0.02), 0.09),
                                                 (rig.joints['knL'], (0.06, -0.04, 0.12), 0.07))):
                ball(parent, r, (at[0], at[1], at[2] + r * 0.12), scale=(1.0, 1.0, 0.34), m=cap, name=f'shelf{k}')
                torus(parent, r * 0.92, r * 0.12, (at[0], at[1], at[2] + r * 0.12), m=rim, seg=16, seg2=4, name=f'shelf_rim{k}')
                ball(parent, r * 0.82, (at[0], at[1], at[2]), scale=(1.0, 1.0, 0.2), m=gill, name=f'shelf_gills{k}')
            sprout = glow('sprout', (1.0, 0.8, 0.35), 1.6, base=(0.8, 0.55, 0.2))
            for k, (parent, at, h) in enumerate(((rig.joints['shL'], (0.0, 0.03, 0.12), 0.07), (rig.joints['shL'], (0.04, 0.05, 0.1), 0.05),
                                                 (rig.joints['shR'], (0.01, 0.03, 0.1), 0.06), (head, (-0.03, 0.04, 0.2), 0.06), (head, (0.0, 0.07, 0.19), 0.045))):
                cyl(parent, 0.011, h, (at[0], at[1], at[2] + h / 2), m=rim, seg=6, name=f'stalk{k}', axis='Z')
                ball(parent, 0.026, (at[0], at[1], at[2] + h), scale=(1.0, 1.0, 0.6), m=sprout, name=f'sprout{k}')
            for k, (parent, a_, b_) in enumerate(((rig.joints['elL'], (0.03, -0.02, -0.02), (0.02, -0.03, -0.2)), (rig.joints['elR'], (-0.03, -0.02, -0.04), (-0.01, -0.03, -0.18)),
                                                  (spine, (-0.12, -0.115, 0.42), (-0.04, -0.12, 0.12)), (head, (-0.06, -0.08, 0.15), (-0.03, -0.095, 0.05)))):
                rod(parent, a_, b_, 0.007, m=thread, name=f'thread{k}')
            for k, (x, z, s_) in enumerate(((-0.08, 0.3, 0.09), (0.1, 0.06, 0.1))):
                box(spine, (s_, 0.012, s_ * 0.8), (x, -0.115, z), m=gore, bev=0.004, name=f'stain{k}')
            for side in ('R', 'L'):
                cyl(rig.joints['sh' + side], 0.075, 0.18, (0, 0, -0.07), m=shirt, seg=12, name='sleeve' + side, axis='Z')
            rig.parts['spores'] = burst_cloud(spine, (0, -0.15, 0.45), 0.35, [glow('spore', (0.9, 0.75, 0.35), 0.9), mt('spore_dust', (0.5, 0.42, 0.3), rough=1.0)],
                                              n=12, seed=5, name='spores', spread=(1.2, 1.4, 0.8))
        if o == 'host':  # an alien brood has taken the body: glowing pods burst from its back and one shoulder, tendrils spread from a split chest
            growth = mt('growth', (0.07, 0.2, 0.18), rough=0.4)
            pod = glow('pod', (0.45, 1.0, 0.35), 1.4, base=(0.2, 0.5, 0.15))
            rnd_ = random.Random(12)
            for k, (j, at, r) in enumerate(((spine, (0.08, 0.13, 0.42), 0.12), (spine, (-0.1, 0.13, 0.3), 0.1), (rig.joints['shL'], (0.04, 0.02, 0.06), 0.1),
                                            (spine, (0.0, 0.14, 0.14), 0.08))):
                blob(j, r, at, scale=(1.0, 0.8, 0.9), m=growth, name=f'growth{k}')
                for i in range(3):
                    d = (rnd_.uniform(-1, 1), rnd_.uniform(0.2, 1), rnd_.uniform(-0.3, 1))
                    q = E.on_ellipsoid(at, (r, r * 0.8, r * 0.9), d)
                    ball(j, r * 0.45, tuple(q), scale=(0.9, 0.9, 1.15), m=pod, name=f'pod{k}{i}')
            box(spine, (0.07, 0.02, 0.17), (0.03, -0.118, 0.34), m=pod, bev=0.01, name='split')
            for k, (a_, b_) in enumerate((((0.03, -0.122, 0.42), (-0.16, -0.11, 0.48)), ((0.03, -0.122, 0.27), (0.17, -0.1, 0.17)),
                                          ((0.05, -0.122, 0.37), (0.2, -0.06, 0.5)), ((0.01, -0.122, 0.3), (-0.16, -0.1, 0.2)))):
                rod(spine, a_, b_, 0.016, m=growth, r2=0.006, name=f'tendril{k}')
            rod(rig.joints['elL'], (0.06, 0.0, 0.0), (0.0, -0.065, -0.26), 0.015, m=growth, r2=0.007, name='arm_tendril')
            rod(head, (0.07, 0.03, 0.04), (0.03, -0.09, 0.15), 0.012, m=growth, r2=0.005, name='face_tendril')
            for side in ('R', 'L'):
                cyl(rig.joints['sh' + side], 0.075, 0.18, (0, 0, -0.07), m=shirt, seg=12, name='sleeve' + side, axis='Z')
            rig.parts['spit'] = orb(spine, (0.03, -0.26, 0.36), 0.065, glow('acid', (0.5, 1.0, 0.2), 1.6), glow('acid_c', (0.85, 1.0, 0.6), 2.6), name='spit',
                                    rings=False)
            rig.parts['brood'] = burst_cloud(spine, (0, 0.1, 0.35), 0.32, [pod, growth], n=12, seed=4, name='brood')
        if o == 'bioweapon':  # a test subject made into a weapon: a rubber gas mask, two glowing canisters on its back piped into its chest, a numbered collar
            rubber = mt('rubber', (0.04, 0.04, 0.045), 0.1, 0.5)
            steel = mt('steel', (0.4, 0.42, 0.44), 0.85, 0.35)
            brew = glow('brew', (0.7, 1.0, 0.2), 1.6, base=(0.4, 0.6, 0.1))
            vein = glow('vein', (0.75, 0.9, 0.2), 0.7, base=(0.35, 0.4, 0.1))
            ball(head, 0.112, (0, -0.012, 0.1), scale=(0.98, 1.0, 1.05), m=rubber, name='mask')
            for sx in (-1, 1):
                cyl(head, 0.03, 0.02, (sx * 0.04, -0.105, 0.13), m=steel, seg=12, name=f'lens_rim{sx}', axis='Y')
                ball(head, 0.024, (sx * 0.04, -0.113, 0.13), scale=(1, 0.4, 1), m=brew, name=f'lens{sx}')
            cyl(head, 0.045, 0.07, (0, -0.14, 0.04), rot=(20, 0, 0), m=steel, seg=12, name='filter', axis='Y')
            torus(head, 0.08, 0.018, (0, 0.0, -0.02), m=steel, seg=16, seg2=5, name='collar')
            box(head, (0.04, 0.008, 0.03), (0, -0.09, -0.05), m=mt('tag', (0.7, 0.62, 0.2), 0.8, 0.4), bev=0.003, name='collar_tag')
            for sx in (-1, 1):
                cyl(spine, 0.06, 0.3, (sx * 0.09, 0.16, 0.36), m=brew, seg=14, name=f'canister{sx}', axis='Z')
                for z in (0.21, 0.51):
                    cyl(spine, 0.066, 0.025, (sx * 0.09, 0.16, z), m=steel, seg=14, name=f'canister_cap{sx}{z}', axis='Z')
                rod(spine, (sx * 0.09, 0.16, 0.53), (sx * 0.12, -0.08, 0.5), 0.012, m=rubber, name=f'tube{sx}')
                rod(spine, (sx * 0.12, -0.08, 0.5), (sx * 0.05, -0.12, 0.4), 0.012, m=rubber, name=f'tube_b{sx}')
            box(spine, (0.3, 0.3, 0.05), (0, 0.04, 0.44), m=rubber, bev=0.01, name='harness_band')
            for k, (a_, b_) in enumerate((((0.05, -0.122, 0.4), (-0.1, -0.11, 0.2)), ((0.05, -0.122, 0.4), (0.15, -0.1, 0.25)), ((-0.05, -0.122, 0.4), (-0.15, -0.09, 0.52)))):
                rod(spine, a_, b_, 0.008, m=vein, name=f'vein{k}')
            for side in ('R', 'L'):
                rod(rig.joints['sh' + side], (0, -0.06, -0.02), (0, -0.065, -0.26), 0.008, m=vein, name='armvein' + side)
            rig.parts['gas'] = burst_cloud(spine, (0, 0, 0.35), 0.5, [glow('gas', (0.65, 0.9, 0.1), 0.8), glow('gas2', (0.85, 1.0, 0.35), 1.2)], n=16, seed=6,
                                           name='gas')
        if o == 'stitched':  # sewn together from several bodies: patches of other skin, black stitches and staples, a riveted plate on the skull
            stitch = mt('stitch', (0.03, 0.025, 0.02), rough=0.6)
            pa = mt('patch_a', (0.34, 0.37, 0.28), rough=0.7)
            pb = mt('patch_b', (0.58, 0.36, 0.31), rough=0.7)
            steel = mt('plate', (0.36, 0.34, 0.31), 0.8, 0.45)
            strap = mt('strap', (0.12, 0.07, 0.04), rough=0.7)

            def seam(parent, a, b, y, name, n=6):
                ax, az = a
                bx, bz = b
                ln = math.hypot(bx - ax, bz - az)
                ang = math.degrees(math.atan2(bz - az, bx - ax))
                box(parent, (ln, 0.006, 0.007), ((ax + bx) / 2, y, (az + bz) / 2), rot=(0, -ang, 0), m=stitch, bev=0.001, name=name)
                for i in range(n):
                    t_ = (i + 0.5) / n
                    box(parent, (0.006, 0.007, 0.03), (ax + (bx - ax) * t_, y, az + (bz - az) * t_), rot=(0, -ang, 0), m=stitch, bev=0.001, name=f'{name}_t{i}')
            box(spine, (0.2, 0.02, 0.17), (0.1, -0.124, 0.42), m=pa, bev=0.01, name='patch_chest')
            box(spine, (0.22, 0.02, 0.15), (-0.06, -0.124, 0.13), m=pb, bev=0.01, name='patch_belly')
            seam(spine, (0.0, 0.33), (0.0, 0.51), -0.136, 'seam0')
            seam(spine, (0.0, 0.335), (0.2, 0.335), -0.136, 'seam1')
            seam(spine, (-0.17, 0.205), (0.05, 0.205), -0.136, 'seam2')
            seam(spine, (-0.17, 0.06), (0.05, 0.06), -0.136, 'seam3', n=5)
            seam(spine, (-0.15, 0.5), (-0.02, 0.27), -0.128, 'seam4', n=5)
            cyl(rig.joints['shL'], 0.075, 0.26, (0, 0, -0.14), m=pa, seg=12, name='arm_patchL', axis='Z')  # a bigger arm from another body
            cyl(rig.joints['elL'], 0.07, 0.24, (0, 0, -0.12), m=pa, r2=0.06, seg=12, name='fore_patchL', axis='Z')
            torus(rig.joints['shL'], 0.077, 0.008, (0, 0, -0.02), m=stitch, seg=16, seg2=4, name='arm_seamL')
            torus(rig.joints['elR'], 0.06, 0.008, (0, 0, -0.1), m=stitch, seg=16, seg2=4, name='fore_seamR')
            for k, (rx_, x_) in enumerate(((25, -0.12), (-25, 0.12))):
                box(spine, (0.05, 0.27, 0.012), (x_ * 0.5, 0, 0.33), rot=(0, rx_, 0), m=strap, bev=0.004, name=f'strap{k}')
            box(hips, (0.36, 0.24, 0.05), (0, 0, 0.06), m=strap, bev=0.01, name='belt')
            ball(head, 0.075, (0.035, 0.02, 0.19), scale=(1.0, 1.05, 0.32), m=steel, name='skull_plate')
            for k, (x_, y_) in enumerate(((-0.02, -0.04), (0.09, -0.03), (-0.02, 0.07), (0.09, 0.07))):
                ball(head, 0.009, (x_, y_, 0.205), m=steel, name=f'rivet{k}')
            box(head, (0.006, 0.008, 0.09), (-0.05, -0.098, 0.12), rot=(0, 20, 0), m=stitch, bev=0.001, name='face_seam')
            for k in range(4):
                box(head, (0.026, 0.008, 0.005), (-0.05 + (k - 1.5) * 0.008, -0.1, 0.09 + k * 0.022), m=stitch, bev=0.001, name=f'face_seam_t{k}')
        if o == 'clone':  # a pale, hairless body grown in a tank: a grey wrap at the hips, ports in the chest, a code on the brow, a lopsided skull
            port = mt('port', (0.2, 0.22, 0.24), 0.8, 0.35)
            vein = mt('vein', (0.42, 0.22, 0.45), rough=0.6)
            lump = mt('lump', (0.6, 0.42, 0.42), rough=0.5)
            box(hips, (0.3, 0.21, 0.16), (0, 0, -0.04), m=pants, bev=0.03, name='wrap')
            for k, (j, at, r) in enumerate((('shL', (0.03, 0.0, -0.06), 0.085), ('shL', (0.02, -0.02, -0.17), 0.075), ('elL', (0.01, -0.01, -0.06), 0.07),
                                            ('elL', (0.0, 0.0, -0.17), 0.08), (None, (0.12, 0.02, 0.44), 0.08), (None, (0.15, -0.06, 0.3), 0.055))):
                ball(rig.joints[j] if j else spine, r, at, scale=(1.0, 0.95, 1.1), m=lump, name=f'growth{k}')  # one arm and shoulder overgrown
            for k, (x, z) in enumerate(((-0.08, 0.4), (0.08, 0.4), (0.0, 0.22))):
                torus(spine, 0.028, 0.009, (x, -0.113, z), rot=(90, 0, 0), m=port, seg=12, seg2=4, name=f'port{k}')
                ball(spine, 0.018, (x, -0.11, z), m=mt('port_hole', (0.03, 0.02, 0.02)), name=f'port_hole{k}')
            rod(spine, (0.08, -0.12, 0.4), (0.16, 0.05, 0.05), 0.008, m=mt('tube', (0.6, 0.65, 0.66), 0.0, 0.2), name='torn_tube')
            for k, (x, z) in enumerate(((-0.12, 0.3), (0.13, 0.15), (-0.05, 0.05))):
                box(spine, (0.012, 0.012, 0.12), (x, -0.112, z), rot=(0, 25 * (1 if k % 2 else -1), 0), m=vein, bev=0.002, name=f'vein{k}')
            ball(head, 0.105, (0, 0, 0.1), scale=(0.9, 1.0, 1.12), m=skin, name='skull')
            ball(head, 0.075, (0.05, 0.02, 0.17), scale=(1.0, 1.0, 0.9), m=skin, name='skull_swell')
            ball(head, 0.017, (-0.038, -0.093, 0.12), m=eye, name='eye_big')
            ball(head, 0.009, (0.04, -0.097, 0.105), m=eye, name='eye_small')
            ball(head, 0.029, (-0.038, -0.078, 0.12), m=socket, name='socket_big')
            box(head, (0.05, 0.03, 0.02), (0, -0.09, 0.04), m=gore, bev=0.008, name='mouth')
            for k in range(5):
                box(head, (0.005, 0.01, 0.022 if k % 2 else 0.016), (-0.02 + k * 0.01, -0.079, 0.18), m=mt('code', (0.05, 0.05, 0.06)), bev=0.001, name=f'code{k}')
        if o not in ('hazmat', 'riot', 'shroud', 'clone', 'bioweapon'):
            zombie_head(head, skin, dark, eye, socket, gore, jaw=0.03 if kind in ('screamer', 'spitter') else 0.0)
            if kind == 'screamer':
                jw = rig.joint('jaw', head, (0, -0.06, 0.04))
                box(jw, (0.09, 0.08, 0.04), (0, -0.03, -0.03), m=skin, bev=0.015, name='jaw')
        elif o == 'riot':
            zombie_head(head, skin, dark, eye, socket, gore)
        elif o == 'shroud':
            eyes(head, eye, y=-0.12, z=0.125, dx=0.036, r=0.013)

    def frames():
        reach = {'shR': (-80, 0, 8), 'shL': (-76, 0, -8), 'elR': (-12, 0, 0), 'elL': (-8, 0, 0), 'head': (8, 14, 0)}
        hang = {'shR': (-12, 0, -6), 'shL': (-24, 0, 8), 'elR': (-10, 0, 0), 'elL': (-30, 0, 0), 'spine': (16, 0, 0), 'head': (12, -16, 0), 'neck': (10, 0, 0)}
        gait = Z['gait']
        if kind == 'soldier':
            hold = {'ik': [('shR', 'elR', ('rifle', (0, -0.03, -0.05)), (-0.35, 0.25, -0.3)), ('shL', 'elL', ('rifle', (0, 0.27, -0.01)), (0.35, 0.1, -0.35))]}
            stance = add(hold, {'spine': (8, 0, 0), 'head': (10, 12, 0), 'gun': (12, 0, 0)}, legs_still(4, 10))
            walks = [add(hold, w, {'spine': (8, 0, 0), 'head': (10, 12 + 6 * (k % 2), 0), 'gun': (12, 0, 0)}) for k, w in enumerate(walk(swing=18, knee=30, arm=0))]
            aim = add(hold, {'@gun': (-0.05, -0.12, 0.22), 'gun': (14, 0, -15), 'head': (0, 8, -6), 'spine': (0, 0, 0)}, legs_still(6, 8))
            attacks = [aim, add(aim, {'@gun': (-0.05, -0.09, 0.23), 'show': ('flash',)})]
            pain = add(hold, {'spine': (14, 0, 0), 'head': (25, 0, 0), 'gun': (-10, 0, 0)})
            deaths = death_fall(side=-1, extra={'gun': (-30, 0, 0)})
            return humanoid_set(stance, walks, attacks, pain, deaths)
        if gait in ('shamble', 'jerk'):
            stance = add(reach, {'spine': (-8, 0, 0), 'shR': (10, 0, 0)}) if gait == 'shamble' else add(hang, {'shR': (-70, 0, 10), 'shL': (-50, 0, -14)})
            walks = []
            for k, w in enumerate(walk(swing=15, knee=28, arm=0, lean=0)):
                bob = {'shR': (6 * math.sin(k * math.pi / 2), 0, 0), 'shL': (-6 * math.sin(k * math.pi / 2), 0, 0)}
                if gait == 'jerk':
                    bob = {'head': (0, 18 * (1 if k % 2 else -1), 10 * (k % 2)), 'spine': (0, 0, 6 * (1 if k < 2 else -1))}
                walks.append(add(stance, {k_: v for k_, v in w.items() if k_ != 'spine'}, {'spine': (w['spine'][0] * 0.4, 0, 0)}, bob))
        else:  # lurch: arms hanging, dragging the right leg
            stance = hang
            walks = []
            for k, w in enumerate(walk(swing=14, knee=26, arm=10, lean=0)):
                drag = {'knR': (-w.get('knR', (0, 0, 0))[0] * 0.7, 0, 0), 'anR': (20, 0, 0), 'spine': (0, 0, 8 * (1 if k < 2 else -1))}
                walks.append(add(hang, w, drag))
        claw0 = add(stance, {'shR': (-165, 0, 10), 'shL': (-160, 0, -10), 'elR': (-25, 0, 0), 'elL': (-25, 0, 0), 'spine': (-6, 0, 0), 'head': (-10, 0, 0)})
        claw0 = {k_: v for k_, v in claw0.items()}
        claw0.update({'shR': (-165, 0, 10), 'shL': (-160, 0, -10), 'elR': (-25, 0, 0), 'elL': (-25, 0, 0)})
        claw1 = dict(stance)
        claw1.update({'shR': (-60, 0, 14), 'shL': (-55, 0, -14), 'elR': (-15, 0, 0), 'elL': (-15, 0, 0), 'spine': (24, 0, 0)})
        claw2 = dict(stance)
        claw2.update({'shR': (-20, 0, 18), 'shL': (-18, 0, -18), 'elR': (-5, 0, 0), 'elL': (-5, 0, 0), 'spine': (28, 0, 0)})
        attacks = [claw0, claw1, claw2]
        if kind == 'spitter':
            sp0 = dict(stance)
            sp0.update({'spine': (-18, 0, 0), 'neck': (-20, 0, 0), 'head': (-20, 0, 0), 'shR': (20, 0, -20), 'shL': (20, 0, 20)})
            sp1 = dict(stance)
            sp1.update({'spine': (22, 0, 0), 'neck': (14, 0, 0), 'head': (6, 0, 0), 'shR': (20, 0, -30), 'shL': (20, 0, 30), 'show': ('spit',)})
            attacks += [sp0, sp1]
        if kind == 'screamer':
            sc0 = dict(stance)
            sc0.update({'spine': (-14, 0, 0), 'head': (-24, 0, 0), 'jaw': (10, 0, 0), 'shR': (10, 0, -40), 'shL': (10, 0, 40), 'elR': (-60, 0, 0), 'elL': (-60, 0, 0)})
            sc1 = dict(stance)
            sc1.update({'spine': (14, 0, 0), 'head': (-6, 0, 0), 'jaw': (45, 0, 0), 'shR': (20, 0, -60), 'shL': (20, 0, 60), 'elR': (-20, 0, 0), 'elL': (-20, 0, 0),
                        'show': ('wave',)})
            attacks += [sc0, sc1]
        if kind == 'fungal':  # it hunches, then shakes out a cloud of spores
            fu0 = dict(stance)
            fu0.update({'spine': (-10, 0, 0), 'head': (-16, 0, 0), 'shR': (10, 0, -30), 'shL': (10, 0, 30), 'elR': (-40, 0, 0), 'elL': (-40, 0, 0)})
            fu1 = dict(stance)
            fu1.update({'spine': (26, 0, 0), 'head': (10, 0, 0), 'shR': (20, 0, -40), 'shL': (20, 0, 40), 'show': ('spores',)})
            attacks += [fu0, fu1]
        if kind == 'host':  # it arches back, then the split in its chest spits
            ho0 = dict(stance)
            ho0.update({'spine': (-20, 0, 0), 'head': (-24, 0, 0), 'shR': (30, 0, -40), 'shL': (30, 0, 40), 'elR': (-30, 0, 0), 'elL': (-30, 0, 0)})
            ho1 = dict(stance)
            ho1.update({'spine': (18, 0, 0), 'head': (16, 0, 0), 'shR': (20, 0, -50), 'shL': (20, 0, 50), 'show': ('spit',)})
            attacks += [ho0, ho1]
        pain = dict(stance)
        pain.update({'spine': (14, 0, 0), 'head': (25, -10, 0), 'shR': (-40, 0, -20), 'shL': (-35, 0, 20)})
        deaths = death_fall(side=1) if kind not in ('worker', 'riot', 'stitched') else death_kneel()
        if kind == 'host':
            deaths[1] = add(deaths[1], {'show': ('brood',)})
            deaths[2] = add(deaths[2], {'show': ('brood',)})
        if kind in ('hazmat', 'fungal', 'bioweapon'):
            deaths[1] = add(deaths[1], {'show': ('spores' if kind == 'fungal' else 'gas',)})
            deaths[2] = add(deaths[2], {'show': ('spores' if kind == 'fungal' else 'gas',)})
        return humanoid_set(stance, walks, attacks, pain, deaths)

    return build, frames


CLAW = lambda r=0.3, cd=0.6: melee(r, 0.42, [('attack0', 0.32), ('attack1', 0.14, True), ('attack2', 0.34)], cd)
ZOMBIE_INFO = {
    'lost_clerk': dict(name='Lost clerk', tags=['zombie', 'slow', 'civilian', 'office'], packs=['horror', 'urban', 'survival'], attacks=[CLAW()],
                     stats=st(60, 14, 1.1, 65, 12), notes='A slow office-worker zombie in a blood-stained shirt and tie. Reaches and claws.'),
    'scientist': dict(name='Zombie scientist', tags=['zombie', 'scientist', 'lab', 'lab coat'], packs=['horror', 'scifi'], attacks=[CLAW()],
                      stats=st(55, 13, 1.3, 65, 12), notes='A zombie in a bloodied lab coat, glasses and an ID badge.'),
    'worker': dict(name='Zombie worker', tags=['zombie', 'worker', 'hard hat', 'industrial'], packs=['horror', 'urban', 'survival'], attacks=[CLAW()],
                   stats=st(70, 15, 1.3, 65, 12), notes='A zombie in overalls, a hard hat and a high-visibility vest, dragging one leg.'),
    'soldier': dict(name='Zombie soldier', tags=['zombie', 'soldier', 'rifle', 'military'], packs=['horror', 'military'], attacks=[gunfire(2, 2.4)],
                    keep=3, stats=st(65, 6, 1.4, 55, 16), notes='A dead soldier in helmet and vest who still fires his rifle, badly.'),
    'riot': dict(name='Armoured zombie', tags=['zombie', 'armored', 'riot police', 'helmet'], packs=['horror', 'urban'], attacks=[CLAW(0.32, 0.8)],
                 stats=st(160, 16, 1.2, 60, 12), voice={'preset': 'zombie', 'pitch': 0.9}, notes='A zombie in black riot armour and a cracked visor helmet. Slow, and takes a lot of shooting.'),
    'hazmat': dict(name='Toxic zombie', tags=['zombie', 'toxic', 'hazmat', 'gas', 'plague'], packs=['horror', 'scifi', 'survival'], attacks=[CLAW()],
                   stats=st(70, 14, 1.2, 65, 12), burst={'damage': 1.5, 'radius': 1.8}, pool=GREEN,
                   notes='A zombie in a torn yellow hazmat suit, glowing green sores. Bursts in a cloud of toxic gas when killed.'),
    'burned': dict(name='Burned zombie', tags=['zombie', 'burned', 'charred', 'fire', 'embers'], packs=['horror', 'boomer'], attacks=[CLAW(0.3, 0.5)],
                   stats=st(55, 16, 1.6, 75, 12), notes='A charred black corpse still smouldering, ember cracks glowing in its skin.'),
    'frozen': dict(name='Frozen zombie', tags=['zombie', 'frozen', 'ice', 'cold', 'arctic'], packs=['horror', 'survival'], attacks=[CLAW(0.3, 0.8)],
                   stats=st(90, 15, 1.0, 60, 12), notes='A blue-grey corpse crusted with frost and ice shards. Slow and hard to put down.'),
    'spitter': dict(name='Spitter', tags=['zombie', 'spitter', 'acid', 'ranged'], packs=['horror', 'survival'], keep=3,
                    attacks=[CLAW(), shoot('fireball', [('attack3', 0.5), ('attack4', 0.16, True), ('attack3', 0.2)], lo=1.5, cooldown=2.2, missile='bolt')],
                    stats=st(50, 12, 1.4, 65, 16), voice={'preset': 'bloater', 'pitch': 1.15}, notes='A zombie with a swollen throat sac that spits glowing acid from a distance.'),
    'screamer': dict(name='Screamer', tags=['zombie', 'screamer', 'scream', 'emaciated'], packs=['horror', 'survival'], keep=4,
                     attacks=[CLAW(), shoot('fireball', [('attack3', 0.55), ('attack4', 0.2, True), ('attack4', 0.3)], lo=1.5, cooldown=2.8, missile='bolt')],
                     stats=st(40, 10, 1.6, 70, 18), voice={'preset': 'screamer', 'pitch': 1.0}, notes='A starved, grey zombie whose jaw drops open to let out a shrieking blast of sound.'),
    'patient': dict(name='Zombie patient', tags=['zombie', 'patient', 'hospital', 'gown', 'asylum'], packs=['horror', 'survival', 'urban'], attacks=[CLAW(0.3, 0.55)],
                    stats=st(55, 13, 1.7, 75, 12), notes='A barefoot zombie in a stained, spotted hospital gown, still wearing its ID band and drip line. Twitchy and quick.'),
    'shroud': dict(name='Cursed corpse', tags=['corpse', 'possessed', 'cursed', 'shroud', 'undead'], packs=['horror', 'fantasy', 'ancient'], attacks=[CLAW(0.3, 0.7)],
                   stats=st(80, 15, 1.5, 70, 14), notes='A corpse in its burial wrappings, moved by something else: jerky and red-eyed, with a dark slit for a face.'),
}
for _k, _i in ZOMBIE_INFO.items():
    b, f = make_zombie(_k)
    creature(f'undead_{_k}', 'undead', _i['name'], 'Zombies', b, f, 0.79 if _k != 'riot' else 0.82, 1.0, pool=_i.get('pool', BLOOD),
             blood='ichor' if _i.get('pool') is GREEN else 'blood', tags=_i['tags'], packs=_i['packs'], radius=0.3, hit=6.3, stride=0.3 if _k != 'soldier' else 0.36,
             pain=0.3, keep=_i.get('keep', 0), attacks=_i['attacks'], stats=_i['stats'], burst=_i.get('burst'), voice=_i.get('voice', {'preset': 'zombie', 'pitch': 1.0}),
             notes=_i['notes'])


# ===================================================================== FIGHTERS AND CASTERS
# Frame tables shared by armed two-legged monsters.

def upper(p):
    return {k: v for k, v in p.items() if not k.startswith(('hip', 'kn', 'an'))}


def brawler(stance, wind, strike, follow, walk_kw=None, keep=('shR',), pain=None, deaths=None, extra=(), walks=None):
    """Idle, a walk that keeps the weapon arm steady, a wind-up / strike / follow-through, pain and death."""
    if walks is None:
        walks = []
        for w in walk(**(walk_kw or dict(swing=22, knee=38, arm=18))):
            walks.append(add(upper(stance), {k: v for k, v in w.items() if k not in keep}))
    pain = pain or add(stance, {'spine': (-22, 0, 0), 'head': (-22, 0, 0), 'shL': (16, 0, 30)})
    deaths = deaths or death_fall(side=1, extra={'wpn': (40, 0, 0)})
    return humanoid_set(stance, walks, [add(stance, wind), add(stance, strike), add(stance, follow), *extra], pain, deaths)


def caster(stance, raise_, cast, walk_kw=None, keep=(), pain=None, deaths=None, extra=()):
    """A caster: raises its hand or staff with a charge showing, then casts (the bolt leaves)."""
    walks = []
    for w in walk(**(walk_kw or dict(swing=18, knee=30, arm=10))):
        walks.append(add(upper(stance), {k: v for k, v in w.items() if k not in keep}))
    pain = pain or add(stance, {'spine': (-20, 0, 0), 'head': (-24, 0, 0), 'shL': (20, 0, 30)})
    deaths = deaths or death_fall(side=-1)
    return humanoid_set(stance, walks, [add(stance, raise_), add(stance, cast), *extra], pain, deaths)


def robe(spine, m, top=0.21, bottom=0.3, length=1.0, z=-0.36, name='robe'):
    c = cyl(spine, bottom, length, (0, 0.01, z), m=m, r2=top, seg=20, name=name, axis='Z')
    c.scale = (1.0, 0.78, 1.0)
    return c


def hood(head, m, inner, r=0.135, eye=None, deep=True):
    ball(head, r, (0, 0.01, 0.12), scale=(1.0, 1.1, 1.1), m=m, name='hood')
    cyl(head, r * 0.85, 0.1, (0, 0.03, 0.19), rot=(-30, 0, 0), m=m, r2=0.01, seg=12, name='hood_peak', axis='Z')
    if deep:
        ball(head, r * 0.72, (0, -0.06, 0.1), scale=(0.95, 0.6, 1.0), m=inner, name='hood_dark')
    if eye is not None:
        eyes(head, eye, y=-r * 0.86, z=0.11, dx=0.035, r=0.014)


def charge_orb(rig, joint, at, color, core=(1.0, 1.0, 0.9), r=0.07, name='charge'):
    o = orb(rig.joints[joint], at, r, glow(name + '_o', color, 2.0), glow(name + '_c', core, 3.5), name=name)
    rig.parts[name] = o
    return o


# --------------------------------------------------------------------- goblin
def build_fantasy_goblin(rig):
    skin = mt('skin', (0.25, 0.3, 0.08), rough=0.6)
    dark = mt('skin_dark', (0.12, 0.15, 0.04), rough=0.7)
    rag = mt('rag', (0.22, 0.13, 0.06), rough=0.95)
    belt = mt('belt', (0.08, 0.05, 0.03))
    eye = glow('eye', (1.0, 0.85, 0.1), 2.5)
    m = skin_set(skin, dark, cloth=rag, cloth2=rag, feet=dark)
    m['arm'] = m['forearm'] = skin
    m['shin'] = skin
    hips, spine, head = biped(rig, m, chest=(0.3, 0.19, 0.24), arm_r=0.048, leg_r=0.065, hip_w=0.08, upper=0.24, fore=0.24, thigh=0.28, shin=0.28,
                              torso=0.85, hands='claw', feet='box')
    box(hips, (0.26, 0.17, 0.05), (0, 0, 0.03), m=belt, bev=0.01, name='belt')
    box(spine, (0.22, 0.05, 0.12), (0.0, 0.11, 0.22), m=mt('pouch', (0.15, 0.1, 0.05)), bev=0.02, name='satchel')
    ball(head, 0.11, (0, 0.0, 0.1), scale=(1.05, 1.0, 0.9), m=skin, name='skull')
    cyl(head, 0.03, 0.12, (0, -0.13, 0.08), rot=(80, 0, 0), m=skin, r2=0.012, seg=10, name='nose', axis='Z')
    eyes(head, eye, y=-0.095, z=0.12, dx=0.045, r=0.017)
    box(head, (0.1, 0.02, 0.02), (0, -0.1, 0.035), m=mt('mouth', (0.05, 0.02, 0.02)), bev=0.005, name='mouth')
    for sx in (-1, 1):
        cyl(head, 0.022, 0.04, (sx * 0.03, -0.09, 0.035), rot=(-10, 0, 0), m=mt('tooth', (0.7, 0.66, 0.5)), r2=0.003, seg=6, name=f'tooth{sx}', axis='Z')
        e_ = empty(f'ear{sx}', head, (sx * 0.1, 0.0, 0.12), (0, sx * 80, sx * 15))
        prism(e_, [(-0.04, 0.0), (0.05, 0.0), (0.12, 0.2), (0.0, 0.12)], 0.012, rot=(0, 0, 0), m=skin, name=f'ear_blade{sx}')
    w = held(rig, 'R', rot=(-20, 0, 0))
    sword(w, length=0.22, blade=mt('blade', (0.45, 0.42, 0.36), 0.7, 0.45), width=0.04)
    bomb = empty('bomb', rig.joints['handL'], (0, -0.03, -0.1))
    ball(bomb, 0.055, (0, 0, 0), m=mt('pot', (0.25, 0.15, 0.08)), name='pot')
    cyl(bomb, 0.012, 0.05, (0, 0, 0.06), m=rag, seg=6, name='wick', axis='Z')
    ball(bomb, 0.025, (0, 0, 0.09), m=glow('spark', (1.0, 0.6, 0.1), 2.5), name='spark')
    rig.parts['bomb'] = bomb


def frames_fantasy_goblin():
    stance = {'spine': (18, 0, 0), 'head': (-18, 0, 0), 'shR': (-20, 0, -14), 'elR': (-50, 0, 0), 'shL': (-10, 0, 18), 'elL': (-40, 0, 0),
              'hipR': (-14, 0, -8), 'hipL': (-8, 0, 8), 'knR': (26, 0, 0), 'knL': (22, 0, 0)}
    walks = [add(upper(stance), w) for w in run_cycle(swing=30, knee=60, arm=30, lean=10, elbow=40)]
    stab0 = {'shR': (30, 0, -10), 'elR': (-80, 0, 0), 'spine': (0, 14, 0)}
    stab1 = {'shR': (-80, 0, 6), 'elR': (-4, 0, 0), 'spine': (10, -16, 0), 'hipR': (-20, 0, 0), 'knR': (10, 0, 0)}
    stab2 = {'shR': (-50, 0, 6), 'elR': (-20, 0, 0), 'spine': (6, -8, 0)}
    throw0 = {'shL': (40, 0, 30), 'elL': (-90, 0, 0), 'spine': (-8, -20, 0), 'show': ('bomb',)}
    throw1 = {'shL': (-120, 0, 0), 'elL': (-10, 0, 0), 'spine': (16, 18, 0)}
    return humanoid_set(stance, walks, [add(stance, stab0), add(stance, stab1), add(stance, stab2), add(stance, throw0), add(stance, throw1)],
                        add(stance, {'spine': (-12, 0, 0), 'head': (-30, 0, 0), 'shR': (20, 0, -30), 'shL': (20, 0, 30)}),
                        death_back(extra={'wpn': (40, 0, 0)}))


creature('fantasy_goblin', 'fantasy', 'Goblin', 'Orcs and goblins', build_fantasy_goblin, frames_fantasy_goblin, 0.6, 0.9,
         tags=['goblin', 'small', 'knife', 'firebomb'], packs=['fantasy'], radius=0.24, hit=4.8, stride=0.34, pain=0.6, keep=2,
         attacks=[melee(0.24, 0.4, [('attack0', 0.22), ('attack1', 0.12, True), ('attack2', 0.2)], 0.6),
                  shoot('fireball', [('attack3', 0.4), ('attack4', 0.16, True), ('attack4', 0.2)], lo=2.0, cooldown=2.6, missile='fire')],
         stats=st(35, 9, 3.4, 80, 16), voice={'preset': 'goblin', 'pitch': 1.4},
         notes='A small, quick, yellow-green goblin with long ears, a short blade and fire pots it throws.')


# --------------------------------------------------------------------- troll
def build_fantasy_troll(rig):
    skin = mt('skin', (0.2, 0.22, 0.17), rough=0.8)
    dark = mt('skin_dark', (0.09, 0.1, 0.08), rough=0.85)
    moss = mt('moss', (0.1, 0.18, 0.04), rough=0.95)
    hide = mt('hide', (0.15, 0.11, 0.07), rough=0.9)
    eye = glow('eye', (1.0, 0.7, 0.2), 2.5)
    m = skin_set(skin, dark, cloth=skin, cloth2=hide, feet=dark)
    m['torso'] = skin
    m['shin'] = skin
    hips, spine, head = biped(rig, m, chest=(0.46, 0.28, 0.36), arm_r=0.075, leg_r=0.1, hip_w=0.11, upper=0.44, fore=0.44, thigh=0.42, shin=0.42,
                              torso=1.05, hands='claw', feet='claw')
    ball(spine, 0.22, (0, 0.08, 0.5), scale=(1.1, 0.8, 0.7), m=skin, name='hunch')
    box(hips, (0.36, 0.26, 0.24), (0, 0, -0.06), m=hide, bev=0.04, name='loincloth')
    rnd = random.Random(11)
    for k in range(7):
        ball(spine, rnd.uniform(0.04, 0.07), (rnd.uniform(-0.18, 0.18), rnd.uniform(0.0, 0.16), rnd.uniform(0.3, 0.62)), scale=(1.0, 1.0, 0.5), m=moss, name=f'moss{k}')
    ball(head, 0.11, (0, 0.0, 0.08), scale=(1.0, 1.05, 0.95), m=skin, name='skull')
    box(head, (0.2, 0.08, 0.05), (0, -0.07, 0.12), m=dark, bev=0.02, name='brow')
    cyl(head, 0.045, 0.14, (0, -0.15, 0.07), rot=(70, 0, 0), m=skin, r2=0.025, seg=10, name='nose', axis='Z')
    box(head, (0.17, 0.11, 0.07), (0, -0.06, -0.01), m=skin, bev=0.025, name='jaw')
    eyes(head, eye, y=-0.1, z=0.1, dx=0.045, r=0.014)
    for sx in (-1, 1):
        cyl(head, 0.016, 0.06, (sx * 0.05, -0.11, 0.03), rot=(-10, 0, 0), m=mt('tusk', (0.6, 0.55, 0.42)), r2=0.003, seg=6, name=f'tusk{sx}', axis='Z')
        cyl(head, 0.03, 0.12, (sx * 0.11, 0.02, 0.11), rot=(0, sx * 70, 0), m=skin, r2=0.004, seg=8, name=f'ear{sx}', axis='Z')
    for k in range(4):
        cyl(head, 0.012, 0.12, (-0.05 + k * 0.035, 0.05, 0.17), rot=(-30, 0, 0), m=moss, r2=0.003, seg=6, name=f'hair{k}', axis='Z')
    club(held(rig, 'R', rot=(-10, 0, 0)), length=0.9, r=(0.035, 0.1), m=mt('wood', (0.2, 0.13, 0.07)))


def frames_fantasy_troll():
    stance = {'spine': (22, 0, 0), 'neck': (-10, 0, 0), 'head': (-14, 0, 0), 'shR': (-14, 0, -10), 'elR': (-30, 0, 0), 'shL': (0, 0, 14), 'elL': (-20, 0, 0),
              'hipR': (-14, 0, -6), 'hipL': (-10, 0, 6), 'knR': (24, 0, 0), 'knL': (20, 0, 0)}
    return brawler(stance, {'shR': (-170, 0, 0), 'elR': (-40, 0, 0), 'spine': (-30, 10, 0), 'head': (10, 0, 0)},
                   {'shR': (-60, 0, 10), 'elR': (20, 0, 0), 'spine': (14, -10, 0)},
                   {'shR': (-10, 0, 14), 'elR': (10, 0, 0), 'spine': (24, -14, 0)}, walk_kw=dict(swing=20, knee=36, arm=16, lean=0),
                   deaths=death_fall(side=1, extra={'wpn': (50, 0, 0)}))


creature('fantasy_troll', 'fantasy', 'Troll', 'Giants and trolls', build_fantasy_troll, frames_fantasy_troll, 1.05, 1.45,
         tags=['troll', 'big', 'club', 'moss', 'regenerating'], packs=['fantasy'], radius=0.4, hit=8.4, stride=0.45, pain=0.2,
         attacks=[swipe(0.4, 0.7, 1.1, t=(0.45, 0.16, 0.35))], stats=st(260, 28, 1.7, 65, 16), voice={'preset': 'ogre', 'pitch': 1.05},
         notes='A tall, hunched, long-armed troll of grey-green hide grown over with moss, swinging a log club.')


# --------------------------------------------------------------------- ogre
def build_fantasy_ogre(rig):
    skin = mt('skin', (0.35, 0.24, 0.16), rough=0.7)
    dark = mt('skin_dark', (0.18, 0.12, 0.08), rough=0.8)
    hide = mt('hide', (0.2, 0.16, 0.1), rough=0.9)
    iron = mt('iron', (0.22, 0.22, 0.23), 0.8, 0.45)
    eye = glow('eye', (1.0, 0.4, 0.1), 2.5)
    m = skin_set(skin, dark, cloth=skin, cloth2=hide, feet=dark)
    m['torso'] = skin
    m['shin'] = skin
    hips, spine, head = biped(rig, m, chest=(0.56, 0.36, 0.36), arm_r=0.1, leg_r=0.14, hip_w=0.14, upper=0.34, fore=0.32, thigh=0.38, shin=0.36)
    ball(spine, 0.3, (0, -0.09, 0.16), scale=(1.0, 0.95, 0.85), m=skin, name='belly')
    ball(spine, 0.03, (0, -0.37, 0.14), m=dark, name='navel')
    box(hips, (0.48, 0.34, 0.1), (0, 0, 0.06), m=mt('belt', (0.1, 0.06, 0.03)), bev=0.02, name='belt')
    box(hips, (0.44, 0.3, 0.26), (0, 0.0, -0.1), m=hide, bev=0.05, name='loincloth')
    ball(rig.joints['shL'], 0.14, (0.02, 0, 0.02), scale=(1.1, 1.05, 0.75), m=iron, name='pauldron')
    ball(head, 0.11, (0, 0.0, 0.08), m=skin, name='skull')
    box(head, (0.2, 0.13, 0.08), (0, -0.05, 0.0), m=skin, bev=0.03, name='jowls')
    box(head, (0.17, 0.05, 0.03), (0, -0.09, 0.12), m=dark, bev=0.012, name='brow')
    eyes(head, eye, y=-0.1, z=0.095, dx=0.04, r=0.013)
    box(head, (0.11, 0.02, 0.02), (0, -0.12, 0.02), m=mt('mouth', (0.05, 0.02, 0.02)), bev=0.005, name='mouth')
    for sx in (-1, 1):
        cyl(head, 0.014, 0.05, (sx * 0.045, -0.12, 0.04), m=mt('tooth', (0.65, 0.6, 0.45)), r2=0.003, seg=6, name=f'tooth{sx}', axis='Z')
    club(held(rig, 'R', rot=(-10, 0, 0)), length=0.85, r=(0.04, 0.13), m=mt('wood', (0.22, 0.14, 0.07)), studs=iron)


def frames_fantasy_ogre():
    stance = {'spine': (-4, 0, 0), 'head': (4, 0, 0), 'shR': (-16, 0, -18), 'elR': (-40, 0, 0), 'shL': (0, 0, 22), 'elL': (-20, 0, 0),
              'hipR': (-4, 0, -9), 'hipL': (-4, 0, 9), 'knR': (10, 0, 0), 'knL': (10, 0, 0)}
    wind = {'shR': (-165, 0, -10), 'elR': (-30, 0, 0), 'spine': (-18, 0, 0), 'shL': (-40, 0, 30)}
    hit = {'shR': (-55, 0, 6), 'elR': (10, 0, 0), 'spine': (20, 0, 0), 'head': (10, 0, 0), 'knR': (14, 0, 0), 'knL': (14, 0, 0)}
    follow = {'shR': (-15, 0, 8), 'elR': (10, 0, 0), 'spine': (26, 0, 0), 'knR': (20, 0, 0), 'knL': (20, 0, 0)}
    return brawler(stance, wind, hit, follow, walk_kw=dict(swing=16, knee=30, arm=14, lean=0),
                   walks=[add(upper(stance), {k: v for k, v in w.items() if k != 'shR'}, {'spine': (0, 0, 6 * (1 if k < 2 else -1))})
                          for k, w in enumerate(walk(swing=16, knee=30, arm=14))],
                   deaths=death_back(extra={'wpn': (40, 0, 0)}))


creature('fantasy_ogre', 'fantasy', 'Ogre', 'Giants and trolls', build_fantasy_ogre, frames_fantasy_ogre, 1.0, 1.62,
         tags=['ogre', 'big', 'fat', 'club'], packs=['fantasy'], radius=0.46, hit=8.0, stride=0.4, pain=0.15,
         attacks=[melee(0.46, 0.65, [('attack0', 0.5), ('attack1', 0.16, True), ('attack2', 0.4)], 1.2)], stats=st(320, 34, 1.4, 60, 14),
         voice={'preset': 'ogre', 'pitch': 0.95}, extra={'pool_scale': 1.4},
         notes='A huge pot-bellied ogre with a studded club. Slow, hits very hard.')


# --------------------------------------------------------------------- minotaur
def head_bull(head, fur, dark, horn, eye, nose_ring=None):
    ball(head, 0.13, (0, 0.0, 0.1), scale=(1.0, 1.0, 0.9), m=fur, name='skull')
    box(head, (0.13, 0.2, 0.12), (0, -0.14, 0.03), m=fur, bev=0.04, name='muzzle')
    box(head, (0.12, 0.04, 0.09), (0, -0.24, 0.025), m=dark, bev=0.03, name='nose')
    eyes(head, eye, y=-0.09, z=0.13, dx=0.085, r=0.016)
    for sx in (-1, 1):
        cyl(head, 0.03, 0.1, (sx * 0.14, 0.0, 0.1), rot=(0, sx * 80, 0), m=fur, r2=0.01, seg=8, name=f'ear{sx}', axis='Z')
    horns(head, horn, at=(0.09, 0.0, 0.17), rot=(0, -80, 0), seg=((0.04, 0.14, 0.032), (0.032, 0.14, 0.02), (0.02, 0.1, 0.004)), bend=(-25, 35, 0))
    if nose_ring is not None:
        torus(head, 0.03, 0.006, (0, -0.255, -0.01), rot=(90, 0, 0), m=nose_ring, seg=16, seg2=4, name='ring')


def build_fantasy_minotaur(rig):
    fur = mt('fur', (0.18, 0.1, 0.06), rough=0.95)
    dark = mt('fur_dark', (0.06, 0.035, 0.025), rough=0.95)
    skin = mt('skin', (0.3, 0.17, 0.11), rough=0.7)
    horn = mt('horn', (0.6, 0.55, 0.42), rough=0.45)
    bronze = mt('bronze', (0.45, 0.3, 0.1), 0.85, 0.35)
    eye = glow('eye', (1.0, 0.2, 0.05), 3.5)
    m = {'legs': fur, 'torso': skin, 'skin': fur, 'arm': skin, 'forearm': skin, 'hand': dark, 'shin': fur, 'feet': dark}
    hips, spine, head = biped(rig, m, chest=(0.54, 0.32, 0.36), arm_r=0.09, leg_r=0.12, hip_w=0.12, upper=0.33, fore=0.32, thigh=0.4, shin=0.42,
                              digi=True, feet='hoof')
    for x in (-0.12, 0.12):
        ball(spine, 0.13, (x, -0.12, 0.42), scale=(1.0, 0.45, 0.75), m=skin, name=f'pec{x}')
    ball(spine, 0.24, (0, 0.06, 0.52), scale=(1.15, 0.8, 0.6), m=fur, name='mane')
    box(hips, (0.42, 0.3, 0.1), (0, 0, 0.04), m=bronze, bev=0.02, name='belt')
    for k, x in enumerate((-0.12, 0.0, 0.12)):
        box(hips, (0.1, 0.03, 0.26), (x, -0.15, -0.13), m=mt('leather', (0.2, 0.12, 0.06)), bev=0.01, name=f'flap{k}')
    head_bull(head, fur, dark, horn, eye, nose_ring=bronze)
    axe(held(rig, 'R', rot=(-10, 0, 0)), length=1.0, head_m=mt('axe_head', (0.3, 0.3, 0.32), 0.85, 0.4), size=1.4, double=True)
    t = rig.joint('tail0', hips, (0, 0.14, 0.0), (40, 0, 0))
    limb(t, 0.36, 0.02, 0.012, fur, 'tail')
    ball(t, 0.035, (0, 0, -0.37), scale=(1.0, 1.0, 1.6), m=dark, name='tail_tuft')


def frames_fantasy_minotaur():
    stance = {'spine': (14, 0, 0), 'neck': (6, 0, 0), 'head': (-4, 0, 0), 'shR': (-20, 0, -14), 'elR': (-50, 0, 0), 'shL': (-6, 0, 18), 'elL': (-30, 0, 0),
              'hipR': (-6, 0, -6), 'hipL': (0, 0, 6)}
    charge0 = {'spine': (36, 0, 0), 'neck': (24, 0, 0), 'head': (24, 0, 0), '@root': (0, 0, -0.06), 'shR': (20, 0, -20), 'shL': (20, 0, 20),
               'hipR': (-30, 0, 0), 'knR': (40, 0, 0), 'hipL': (10, 0, 0)}
    charge1 = {'spine': (44, 0, 0), 'neck': (26, 0, 0), 'head': (30, 0, 0), '@root': (0, -0.08, 0.06), 'shR': (40, 0, -20), 'shL': (40, 0, 20),
               'hipR': (20, 0, 0), 'knR': (40, 0, 0), 'hipL': (-40, 0, 0), 'knL': (10, 0, 0)}
    return brawler(stance, {'shR': (-160, 0, 0), 'elR': (-30, 0, 0), 'spine': (-20, 14, 0)},
                   {'shR': (-60, 0, 14), 'elR': (30, 0, 0), 'spine': (24, -12, 0)},
                   {'shR': (-10, 0, 18), 'elR': (30, 0, 0), 'spine': (30, -18, 0)},
                   walk_kw=dict(swing=24, knee=30, arm=18), extra=(add(stance, charge0), add(stance, charge1)),
                   deaths=death_fall(side=1, extra={'wpn': (40, 0, 0)}))


creature('fantasy_minotaur', 'fantasy', 'Minotaur', 'Beastmen', build_fantasy_minotaur, frames_fantasy_minotaur, 1.05, 1.5,
         tags=['minotaur', 'bull', 'axe', 'labyrinth', 'charge'], packs=['fantasy', 'ancient'], radius=0.42, hit=8.4, stride=0.5, pain=0.2,
         attacks=[swipe(0.42, 0.65, 1.0, t=(0.42, 0.14, 0.32)), leap([('attack3', 0.4), ('attack4', 0.45, True), ('attack2', 0.3)], lo=2.0, hi=5.0, cooldown=2.6)],
         stats=st(280, 30, 2.2, 75, 18), voice={'preset': 'ogre', 'pitch': 0.9},
         notes='A bull-headed giant on hoofed legs with a double-bladed axe. Charges horns-first from a distance.')


# --------------------------------------------------------------------- werewolf
def build_fantasy_werewolf(rig):
    fur = mt('fur', (0.24, 0.2, 0.16), rough=0.95)
    pale = mt('fur_pale', (0.42, 0.38, 0.32), rough=0.95)
    dark = mt('fur_dark', (0.05, 0.045, 0.04), rough=0.95)
    claw = mt('claw', (0.55, 0.5, 0.42), rough=0.45)
    eye = glow('eye', (1.0, 0.8, 0.15), 2.4)
    rag = mt('rag', (0.15, 0.15, 0.2), rough=0.95)
    m = {'legs': fur, 'torso': fur, 'skin': fur, 'arm': fur, 'forearm': fur, 'hand': dark, 'shin': fur, 'feet': dark, 'claw': claw}
    hips, spine, head = biped(rig, m, chest=(0.48, 0.3, 0.36), arm_r=0.08, leg_r=0.1, hip_w=0.1, upper=0.35, fore=0.35, thigh=0.38, shin=0.42,
                              digi=True, hands='claw', feet='claw')
    ball(spine, 0.22, (0, 0.04, 0.48), scale=(1.15, 0.9, 0.75), m=fur, name='shoulders')
    ball(spine, 0.14, (0, -0.1, 0.36), scale=(1.1, 0.5, 0.9), m=pale, name='chest_fur')
    box(hips, (0.3, 0.22, 0.2), (0, 0, -0.04), m=rag, bev=0.03, name='torn_trousers')
    for k in range(5):
        cyl(spine, 0.03, 0.14, (-0.12 + k * 0.06, 0.12, 0.56), rot=(-50, 0, 0), m=fur, r2=0.004, seg=6, name=f'ruff{k}', axis='Z')
    ball(head, 0.11, (0, 0.0, 0.08), scale=(1.0, 1.05, 0.9), m=fur, name='skull')
    box(head, (0.09, 0.19, 0.07), (0, -0.15, 0.04), m=fur, bev=0.03, name='snout')
    box(head, (0.045, 0.02, 0.03), (0, -0.245, 0.06), m=mt('nose', (0.01, 0.01, 0.01)), bev=0.008, name='nose')
    eyes(head, eye, y=-0.095, z=0.11, dx=0.045, r=0.014)
    jaw = rig.joint('jaw', head, (0, -0.06, 0.0))
    box(jaw, (0.08, 0.16, 0.035), (0, -0.08, -0.01), m=pale, bev=0.012, name='jaw')
    for sx in (-1, 1):
        cyl(head, 0.035, 0.1, (sx * 0.06, 0.02, 0.17), rot=(-15, sx * 15, 0), m=fur, r2=0.004, seg=8, name=f'ear{sx}', axis='Z')
        cyl(head, 0.006, 0.04, (sx * 0.03, -0.2, 0.0), rot=(180, 0, 0), m=claw, r2=0.012, seg=6, name=f'fang{sx}', axis='Z')
    t = rig.joint('tail0', hips, (0, 0.12, 0.0), (50, 0, 0))
    limb(t, 0.3, 0.05, 0.02, fur, 'tail')


def frames_fantasy_werewolf():
    stance = {'spine': (24, 0, 0), 'neck': (-8, 0, 0), 'head': (-16, 0, 0), 'shR': (-20, 0, -18), 'shL': (-20, 0, 18), 'elR': (-40, 0, 0), 'elL': (-40, 0, 0),
              'jaw': (10, 0, 0), 'tail0': (0, 0, 0)}
    walks = [add(upper(stance), w, {'jaw': (8 * (k % 2), 0, 0)}) for k, w in enumerate(run_cycle(swing=30, knee=40, arm=40, lean=6, elbow=40))]
    a0 = {'shR': (-150, 0, -30), 'elR': (-40, 0, 0), 'shL': (-60, 0, 30), 'spine': (0, 20, 0), 'jaw': (30, 0, 0), 'head': (-20, 0, 0)}
    a1 = {'shR': (-40, 0, 40), 'elR': (-10, 0, 0), 'spine': (30, -20, 0), 'jaw': (40, 0, 0)}
    a2 = {'shL': (-140, 0, 30), 'elL': (-30, 0, 0), 'shR': (-20, 0, 20), 'spine': (20, -10, 0), 'jaw': (20, 0, 0)}
    leap0 = {'@root': (0, 0, -0.14), 'spine': (40, 0, 0), 'hipR': (-50, 0, 0), 'hipL': (-50, 0, 0), 'knR': (40, 0, 0), 'knL': (40, 0, 0), 'shR': (40, 0, -20),
             'shL': (40, 0, 20), 'jaw': (20, 0, 0)}
    leap1 = {'@root': (0, -0.1, 0.18), 'spine': (20, 0, 0), 'shR': (-120, 0, -10), 'shL': (-120, 0, 10), 'elR': (-10, 0, 0), 'elL': (-10, 0, 0),
             'hipR': (30, 0, 0), 'knR': (30, 0, 0), 'hipL': (10, 0, 0), 'knL': (50, 0, 0), 'jaw': (45, 0, 0)}
    return humanoid_set(stance, walks, [add(stance, a0), add(stance, a1), add(stance, a2), add(stance, leap0), add(stance, leap1)],
                        add(stance, {'spine': (-20, 0, 0), 'head': (-30, 0, 0), 'jaw': (40, 0, 0), 'shR': (20, 0, -30), 'shL': (20, 0, 30)}),
                        death_back())


creature('fantasy_werewolf', 'fantasy', 'Werewolf', 'Beastmen', build_fantasy_werewolf, frames_fantasy_werewolf, 0.95, 1.35,
         tags=['werewolf', 'wolf', 'beast', 'claws', 'night'], packs=['fantasy', 'horror'], radius=0.34, hit=7.6, stride=0.5, pain=0.3,
         attacks=[melee(0.34, 0.5, [('attack0', 0.22), ('attack1', 0.1, True), ('attack2', 0.12, True), ('idle_r0', 0.2)], 0.7),
                  leap([('attack3', 0.3), ('attack4', 0.42, True), ('attack1', 0.25)], lo=1.5, hi=4.5, cooldown=1.6)],
         stats=st(150, 20, 4.2, 85, 20), voice={'preset': 'werewolf', 'pitch': 1.0},
         notes='A hunched wolf-man on bent legs with long claws and torn trousers. Very fast; slashes and pounces.')


# ===================================================================== MORE UNDEAD

def bone_mats(bone=(0.55, 0.5, 0.4), eye=(0.35, 0.9, 1.0), eye_s=2.2):
    return mt('bone', bone, rough=0.6), mt('socket', (0.02, 0.015, 0.012)), glow('eye', eye, eye_s)


def bony_claws(rig, bone):
    for side in ('R', 'L'):
        h = rig.joints['hand' + side]
        for k, x in enumerate((-0.02, 0.0, 0.02)):
            cyl(h, 0.008, 0.11, (x, -0.01, -0.09), rot=(14, 0, 0), m=bone, r2=0.003, seg=6, name=f'finger{side}{k}', axis='Z')


def skeleton_death():
    """Rattles, the knees fold, it drops in a heap and the skull tips off."""
    d = [{'spine': (20, 0, 0), 'head': (30, 0, 0), 'jaw': (30, 0, 0), 'shR': (30, 0, -20), 'shL': (20, 0, 30)}]
    d.append({'@root': (0, 0, -0.3), 'hipR': (-80, 0, -10), 'knR': (150, 0, 0), 'hipL': (-80, 0, 10), 'knL': (150, 0, 0), 'spine': (30, 0, 0),
              'head': (35, 0, 0), 'jaw': (30, 0, 0), 'shR': (20, 0, -30), 'shL': (20, 0, 30)})
    d.append({'@root': (0, 0, -0.42), 'root': (30, 0, 10), 'hipR': (-90, 0, -30), 'knR': (160, 0, 0), 'hipL': (-90, 0, 30), 'knL': (160, 0, 0),
              'spine': (40, 0, 0), 'head': (40, 30, 0), 'jaw': (35, 0, 0), 'shR': (-30, 0, -60), 'shL': (-30, 0, 60)})
    heap = {'@root': (0, 0, -0.52), 'root': (70, 0, 20), 'hipR': (-100, 0, -40), 'knR': (165, 0, 0), 'hipL': (-100, 0, 40), 'knL': (165, 0, 0),
            'spine': (40, 0, 20), '@head': (0.18, -0.05, -0.12), 'head': (60, 40, 0), 'jaw': (40, 0, 0), 'shR': (-60, 0, -80), 'shL': (-40, 0, 80)}
    d.append(heap)
    d.append(add(heap, {'head': (20, 30, 0), 'jaw': (-10, 0, 0)}))
    return d


def skeleton_walks(stance, swing=22, knee=36):
    up = upper(stance)
    return [add(up, w, {'head': (0, 8 * (1 if k == 0 else -1 if k == 2 else 0), 0), 'jaw': (6 * (k % 2), 0, 0)})
            for k, w in enumerate(walk(swing=swing, knee=knee, arm=0, lean=0))]


# --------------------------------------------------------------------- skeleton (bare)
def build_undead_skeleton(rig):
    bone, socket, eye = bone_mats(eye=(1.0, 0.35, 0.1))
    hips, spine, head = skeleton_body(rig, bone, socket, eye)
    bony_claws(rig, bone)
    box(hips, (0.26, 0.19, 0.16), (0, 0, -0.06), m=mt('rag', (0.17, 0.14, 0.1), rough=0.95), bev=0.02, name='loin_rag')


def frames_undead_skeleton():
    stance = {'spine': (10, 0, 0), 'head': (-8, 6, 0), 'shR': (-40, 0, -10), 'elR': (-40, 0, 0), 'shL': (-30, 0, 14), 'elL': (-50, 0, 0),
              'hipR': (-4, 0, -5), 'hipL': (-2, 0, 5), 'knR': (8, 0, 0), 'knL': (6, 0, 0), 'jaw': (12, 0, 0)}
    walks = skeleton_walks(stance)
    a0 = add(stance, {'shR': (-160, 0, -10), 'shL': (-150, 0, 10), 'elR': (-30, 0, 0), 'elL': (-30, 0, 0), 'spine': (-8, 0, 0), 'jaw': (30, 0, 0)})
    a1 = add(stance, {'shR': (-70, 0, 14), 'shL': (-60, 0, -14), 'elR': (-10, 0, 0), 'elL': (-10, 0, 0), 'spine': (24, 0, 0), 'jaw': (25, 0, 0)})
    a2 = add(stance, {'shR': (-20, 0, 18), 'shL': (-20, 0, -18), 'spine': (28, 0, 0)})
    pain = add(stance, {'spine': (-20, 0, 8), 'head': (-30, 20, 0), 'jaw': (28, 0, 0), 'shL': (10, 0, 30), 'shR': (20, 0, -30)})
    return humanoid_set(stance, walks, [a0, a1, a2], pain, skeleton_death())


creature('undead_skeleton', 'undead', 'Skeleton', 'Skeletons', build_undead_skeleton, frames_undead_skeleton, 0.77, 1.0, pool=None, blood='none',
         tags=['skeleton', 'bones', 'claws'], packs=['fantasy', 'horror', 'ancient'], radius=0.26, hit=6.1, stride=0.36, pain=0.4,
         attacks=[CLAW(0.26, 0.6)], stats=st(45, 10, 2.0, 70, 16), voice={'preset': 'skeleton', 'pitch': 1.05},
         notes='A bare walking skeleton with a scrap of cloth, ember-red eyes and grasping bony fingers.')


# --------------------------------------------------------------------- skeleton archer
def build_undead_skeleton_archer(rig):
    bone, socket, eye = bone_mats(eye=(0.6, 1.0, 0.3))
    hips, spine, head = skeleton_body(rig, bone, socket, eye)
    hoodm = mt('hood', (0.12, 0.14, 0.1), rough=0.95)
    hood(head, hoodm, socket, deep=False)
    box(spine, (0.38, 0.22, 0.12), (0, 0.02, 0.58), m=hoodm, bev=0.03, name='mantle')
    box(hips, (0.26, 0.19, 0.2), (0, 0, -0.08), m=hoodm, bev=0.02, name='skirt')
    q = empty('quiver', spine, (0.08, 0.14, 0.36), (0, -20, 0))
    cyl(q, 0.05, 0.36, (0, 0, 0), m=mt('leather', (0.22, 0.12, 0.06)), seg=10, name='quiver', axis='Z')
    for k in range(4):
        cyl(q, 0.006, 0.12, (-0.02 + k * 0.014, 0.0, 0.22), m=mt('fletch', (0.5, 0.1, 0.06)), seg=4, name=f'arrow{k}', axis='Z')
    bow(rig, 'L', m=mt('bow', (0.2, 0.12, 0.06)), size=0.9)
    ar = held(rig, 'R', name='arrow', rot=(0, 0, 0))
    cyl(ar, 0.006, 0.5, (0, -0.22, 0), m=mt('shaft', (0.4, 0.3, 0.15)), seg=6, name='arrow_shaft')
    prism(ar, [(-0.46, -0.02), (-0.52, 0.0), (-0.46, 0.02)], 0.01, m=mt('tip', (0.4, 0.4, 0.42), 0.8, 0.4), name='arrow_tip')
    rig.parts['arrow'] = ar


def frames_undead_skeleton_archer():
    stance = {'spine': (6, 0, 0), 'head': (-6, 6, 0), 'shR': (-10, 0, -8), 'elR': (-20, 0, 0), 'shL': (-20, 0, 10), 'elL': (-30, 0, 0),
              'hipR': (-4, 0, -5), 'hipL': (-2, 0, 5), 'knR': (8, 0, 0), 'knL': (6, 0, 0), 'jaw': (8, 0, 0)}
    walks = skeleton_walks(stance)
    draw = add(stance, {'shL': (-88, 0, 0), 'elL': (0, 0, 0), 'shR': (-80, 0, 40), 'elR': (-120, 0, 0), 'spine': (0, -30, 0), 'head': (0, 26, 0),
                        'show': ('arrow',), 'hipR': (-4, 0, -14), 'hipL': (0, 0, 14)})
    loose = {**draw, 'shR': (-75, 0, 62), 'elR': (-40, 0, 0), 'show': ()}
    pain = add(stance, {'spine': (-20, 0, 8), 'head': (-30, 20, 0), 'jaw': (28, 0, 0), 'shL': (10, 0, 30), 'shR': (20, 0, -30)})
    return humanoid_set(stance, walks, [draw, loose, draw], pain, skeleton_death())


creature('undead_skeleton_archer', 'undead', 'Skeleton archer', 'Skeletons', build_undead_skeleton_archer, frames_undead_skeleton_archer, 0.79, 1.0,
         pool=None, blood='none', tags=['skeleton', 'archer', 'bow', 'ranged', 'hood'], packs=['fantasy', 'horror', 'ancient'], radius=0.26, hit=6.2,
         stride=0.36, pain=0.4, keep=5, attacks=[shoot('fireball', [('attack0', 0.6), ('attack1', 0.14, True), ('attack1', 0.3)], lo=2, cooldown=2.2, missile='bolt')],
         stats=st(45, 12, 1.8, 55, 24), voice={'preset': 'skeleton', 'pitch': 1.0},
         notes='A hooded skeleton with a bow and quiver and green eye-lights; keeps its distance and looses shots (an energy bolt until there is an arrow missile).')


# --------------------------------------------------------------------- skeleton mage
def build_undead_skeleton_mage(rig):
    bone, socket, eye = bone_mats(eye=(0.6, 0.3, 1.0))
    hips, spine, head = skeleton_body(rig, bone, socket, eye)
    bony_claws(rig, bone)
    rb = mt('robe', (0.14, 0.06, 0.18), rough=0.9)
    trim = mt('trim', (0.5, 0.38, 0.12), 0.8, 0.4)
    robe(spine, rb, top=0.17, bottom=0.27, length=0.95, z=-0.3)
    box(spine, (0.36, 0.21, 0.12), (0, 0.0, 0.57), m=rb, bev=0.03, name='mantle')
    box(spine, (0.05, 0.012, 0.8), (0, -0.2, -0.1), m=trim, bev=0.004, name='robe_trim')
    hood(head, rb, socket, deep=False)
    w = held(rig, 'R', rot=(90, 0, 0))
    staff(w, length=1.2, top=0.55, m=mt('wood', (0.15, 0.1, 0.06)))
    ball(w, 0.06, (0, 0.6, 0), m=bone, name='staff_skull')
    charge_orb(rig, 'wpn', (0, 0.66, 0), (0.6, 0.2, 1.0), core=(0.9, 0.75, 1.0), r=0.08)
    for side in ('R', 'L'):
        cyl(rig.joints['sh' + side], 0.06, 0.25, (0, 0, -0.12), m=rb, r2=0.08, seg=10, name='sleeve' + side, axis='Z')


def frames_undead_skeleton_mage():
    stance = {'spine': (6, 0, 0), 'head': (-6, 6, 0), 'shR': (-20, 0, -10), 'elR': (-60, 0, 0), 'shL': (-10, 0, 10), 'elL': (-20, 0, 0),
              'wpn': (70, 0, 0), 'jaw': (8, 0, 0)}  # staff upright
    raise_ = {'shR': (-150, 0, -14), 'elR': (-20, 0, 0), 'wpn': (-110, 0, 0), 'shL': (-60, 0, 30), 'elL': (-40, 0, 0), 'spine': (-8, 0, 0), 'jaw': (25, 0, 0),
              'show': ('charge',)}
    cast = {'shR': (-90, 0, -4), 'elR': (0, 0, 0), 'wpn': (-70, 0, 0), 'shL': (-80, 0, 20), 'elL': (0, 0, 0), 'spine': (14, 0, 0), 'jaw': (30, 0, 0)}
    deaths = death_back(extra={'jaw': (30, 0, 0), 'wpn': (40, 0, 0)}, pool=False)  # the stiff robe would stick up if it folded into a heap
    return caster(stance, raise_, cast, walk_kw=dict(swing=16, knee=24, arm=0), keep=('shR', 'shL'), deaths=deaths)


creature('undead_skeleton_mage', 'undead', 'Skeleton mage', 'Skeletons', build_undead_skeleton_mage, frames_undead_skeleton_mage, 0.79, 1.1,
         pool=None, blood='none', tags=['skeleton', 'mage', 'staff', 'magic', 'caster', 'robe'], packs=['fantasy', 'horror', 'ancient'], radius=0.27,
         hit=6.3, stride=0.32, pain=0.45, keep=5, attacks=[fire('bolt', cd=2.4, lo=1.5, t=(0.55, 0.16, 0.3), last='attack1')],
         stats=st(50, 16, 1.6, 55, 22), voice={'preset': 'lich', 'pitch': 1.15},
         notes='A skeleton in a purple robe and hood with a skull-topped staff; raises it and hurls violet bolts.')


# --------------------------------------------------------------------- lich
def build_undead_lich(rig):
    bone, socket, eye = bone_mats(bone=(0.5, 0.48, 0.42), eye=(0.3, 1.0, 0.6), eye_s=2.6)
    hips, spine, head = skeleton_body(rig, bone, socket, eye, scale=1.0, thick=1.1)
    bony_claws(rig, bone)
    rb = mt('robe', (0.04, 0.05, 0.05), rough=0.85)
    inner = mt('robe_in', (0.08, 0.22, 0.14), rough=0.8)
    gold = mt('gold', (0.65, 0.48, 0.12), 0.9, 0.35)
    robe(spine, rb, top=0.2, bottom=0.34, length=1.0, z=-0.32)
    box(spine, (0.09, 0.02, 0.85), (0, -0.25, -0.12), m=inner, bev=0.005, name='robe_split')
    for sx in (-1, 1):
        box(spine, (0.2, 0.3, 0.32), (sx * 0.24, 0.0, 0.6), rot=(0, sx * -20, 0), m=rb, bev=0.05, name=f'collar{sx}')
        cyl(rig.joints['sh' + ('R' if sx < 0 else 'L')], 0.06, 0.3, (0, 0, -0.16), m=rb, r2=0.1, seg=10, name=f'sleeve{sx}', axis='Z')
    for k in range(5):
        a = (k - 2) * 0.35
        cyl(head, 0.016, 0.1 + 0.04 * (k == 2), (math.sin(a) * 0.1, -math.cos(a) * 0.06, 0.22), rot=(-math.cos(a) * 12, math.sin(a) * 20, 0), m=gold,
            r2=0.004, seg=6, name=f'crown{k}', axis='Z')
    torus(head, 0.095, 0.014, (0, 0.0, 0.2), m=gold, seg=20, seg2=5, name='crown_band').scale = (1.0, 0.95, 1.0)
    ball(spine, 0.05, (0, -0.13, 0.44), m=glow('phylactery', (0.3, 1.0, 0.6), 2.0), name='amulet')
    w = held(rig, 'R', rot=(90, 0, 0))
    staff(w, length=1.5, top=0.7, m=mt('wood', (0.12, 0.1, 0.09)))
    for k in range(3):
        a = k / 3 * math.tau
        cyl(w, 0.012, 0.16, (math.cos(a) * 0.05, 0.75, math.sin(a) * 0.05), rot=(0, 0, 0), m=gold, r2=0.003, seg=6, name=f'prong{k}', axis='Y')
    charge_orb(rig, 'wpn', (0, 0.8, 0), (0.3, 1.0, 0.55), core=(0.85, 1.0, 0.9), r=0.09)
    rig.parts['ring'] = ring_wave(spine, (0, -0.3, 0.3), 0.18, glow('wave', (0.3, 1.0, 0.6), 1.6), n=3)


def frames_undead_lich():
    stance = {'spine': (4, 0, 0), 'head': (-4, 0, 0), 'shR': (-20, 0, -12), 'elR': (-60, 0, 0), 'shL': (-30, 0, 20), 'elL': (-60, 0, 0),
              'wpn': (70, 0, 0), 'jaw': (6, 0, 0)}  # staff upright
    raise_ = {'shR': (-160, 0, -10), 'elR': (-10, 0, 0), 'wpn': (-120, 0, 0), 'shL': (-90, 0, 40), 'elL': (-30, 0, 0), 'spine': (-10, 0, 0),
              'jaw': (25, 0, 0), 'show': ('charge',)}
    cast = {'shR': (-100, 0, -4), 'elR': (0, 0, 0), 'wpn': (-70, 0, 0), 'shL': (-90, 0, 10), 'elL': (0, 0, 0), 'spine': (14, 0, 0), 'jaw': (30, 0, 0)}
    nova0 = {'shR': (-130, 0, -40), 'shL': (-130, 0, 40), 'elR': (-20, 0, 0), 'elL': (-20, 0, 0), 'spine': (-14, 0, 0), 'head': (-20, 0, 0),
             'jaw': (35, 0, 0), 'show': ('charge',)}
    nova1 = {'shR': (-70, 0, -60), 'shL': (-70, 0, 60), 'elR': (0, 0, 0), 'elL': (0, 0, 0), 'spine': (10, 0, 0), 'jaw': (40, 0, 0), 'show': ('ring',)}
    return caster(stance, raise_, cast, walk_kw=dict(swing=12, knee=20, arm=0), keep=('shR', 'shL'), deaths=death_back(extra={'jaw': (30, 0, 0)}, pool=False),
                  extra=(add(stance, nova0), add(stance, nova1)))


creature('undead_lich', 'undead', 'Lich', 'Liches and casters', build_undead_lich, frames_undead_lich, 0.86, 1.2, pool=None, blood='none',
         tags=['lich', 'undead', 'sorcerer', 'crown', 'staff', 'magic'], packs=['fantasy', 'horror', 'ancient'], radius=0.3, hit=6.9, stride=0.3,
         pain=0.2, keep=6, attacks=[fire('bolt', cd=2.0, lo=1.5, t=(0.5, 0.16, 0.3), last='attack1'),
                                    shoot('fireball', [('attack2', 0.6), ('attack3', 0.12, True), ('attack2', 0.16), ('attack3', 0.12, True), ('attack2', 0.16),
                                                       ('attack3', 0.12, True), ('attack2', 0.3)], lo=2, cooldown=4.0, missile='bolt')],
         stats=st(400, 18, 1.5, 60, 26), voice={'preset': 'lich', 'pitch': 1.0},
         notes='A crowned skeleton sorcerer in black robes with a green amulet and a three-pronged staff. Throws bolts, or spreads its arms and looses three in a row.')


# --------------------------------------------------------------------- undead knight
def build_undead_knight(rig, kind='black'):
    if kind == 'paladin':  # tarnished silver and gold, a stained white tabard, sickly green light
        steel, edge = mt('steel', (0.42, 0.42, 0.4), 0.85, 0.4), mt('edge', (0.5, 0.36, 0.1), 0.85, 0.35)
        cloth, soul = mt('cloth', (0.5, 0.48, 0.4), rough=0.95), (0.5, 1.0, 0.3)
    elif kind == 'ghost':  # all of it pale, faintly lit and see-through-looking
        steel = mt('steel', (0.45, 0.58, 0.64), rough=0.5, emit=(0.35, 0.55, 0.65), strength=0.3)
        edge = mt('edge', (0.6, 0.74, 0.8), rough=0.5, emit=(0.45, 0.65, 0.75), strength=0.35)
        cloth, soul = mt('cloth', (0.3, 0.38, 0.44), rough=0.8, emit=(0.2, 0.32, 0.4), strength=0.2), (0.6, 0.9, 1.0)
    elif kind == 'rustbound':  # rusted plate on a dead body, a bare skull under an open helm, red eye-lights
        steel, edge = mt('steel', (0.26, 0.15, 0.08), 0.5, 0.75), mt('edge', (0.16, 0.12, 0.09), 0.6, 0.6)
        cloth, soul = mt('cloth', (0.12, 0.11, 0.08), rough=0.95), (1.0, 0.25, 0.08)
    elif kind == 'warden':  # verdigris bronze gone green with age, a grey hood over the helm, a grave lantern and a scythe
        steel, edge = mt('steel', (0.22, 0.36, 0.3), 0.6, 0.6), mt('edge', (0.42, 0.32, 0.14), 0.8, 0.45)
        cloth, soul = mt('cloth', (0.16, 0.16, 0.15), rough=0.95), (0.45, 1.0, 0.5)
    else:
        steel, edge = mt('steel', (0.16, 0.17, 0.19), 0.85, 0.4), mt('edge', (0.32, 0.3, 0.28), 0.8, 0.35)
        cloth, soul = mt('cloth', (0.18, 0.03, 0.04), rough=0.95), (0.4, 0.9, 1.0)
    eye = glow('eye', soul, 2.4) if kind != 'ghost' else mt('hollow', (0.02, 0.03, 0.05), rough=0.9)
    m = {'legs': steel, 'torso': steel, 'skin': steel, 'arm': steel, 'forearm': steel, 'hand': steel, 'shin': steel, 'feet': steel}
    hips, spine, head = biped(rig, m, chest=(0.44, 0.27, 0.34), arm_r=0.07, leg_r=0.09, hip_w=0.1, upper=0.32, fore=0.3, thigh=0.44, shin=0.44)
    box(spine, (0.46, 0.29, 0.2), (0, -0.01, 0.42), m=steel, bev=0.06, name='breastplate')
    box(spine, (0.04, 0.012, 0.22), (0, -0.155, 0.4), m=edge, bev=0.004, name='ridge')
    for side, sx in (('R', -1), ('L', 1)):
        ball(rig.joints['sh' + side], 0.12, (sx * 0.02, 0, 0.02), scale=(1.15, 1.05, 0.8), m=steel, name='pauldron' + side)
        for k in range(3):
            box(rig.joints['sh' + side], (0.2, 0.2, 0.02), (sx * 0.03, 0, -0.03 - k * 0.04), rot=(0, sx * -10, 0), m=edge, bev=0.01, name=f'lame{side}{k}')
        box(rig.joints['kn' + side], (0.14, 0.13, 0.3), (0, -0.02, -0.18), m=steel, bev=0.03, name='greave' + side)
        ball(rig.joints['kn' + side], 0.07, (0, -0.03, 0), m=edge, name='kneecop' + side)
        box(rig.joints['el' + side], (0.11, 0.11, 0.2), (0, 0, -0.14), m=steel, bev=0.03, name='vambrace' + side)
    box(hips, (0.36, 0.24, 0.24), (0, 0, -0.08), m=steel, bev=0.04, name='tassets')
    box(hips, (0.18, 0.03, 0.46), (0, -0.13, -0.24), m=cloth, bev=0.005, name='tabard')
    box(spine, (0.36, 0.04, 0.7), (0, 0.16, 0.1), rot=(8, 0, 0), m=cloth, bev=0.01, name='cape')
    if kind == 'rustbound':  # an open, dented helm over a bare skull
        head_skull(head, mt('bone', (0.55, 0.5, 0.4), rough=0.6), mt('socket', (0.02, 0.01, 0.01)), eye, r=0.1)
        ball(head, 0.112, (0, 0.012, 0.17), scale=(1.0, 1.05, 0.68), m=steel, name='open_helm')
        box(head, (0.022, 0.03, 0.075), (0, -0.112, 0.135), m=steel, bev=0.006, name='nasal')
        for k in range(4):
            box(spine, (0.08, 0.04, 0.16), (-0.13 + k * 0.09, 0.18, -0.3 - (k % 2) * 0.06), rot=(8, 0, 0), m=cloth, bev=0.005, name=f'cape_rag{k}')
    else:  # a closed great helm with a T-shaped slit, eye-light inside, and a crest
        box(head, (0.2, 0.22, 0.26), (0, 0.0, 0.12), m=steel, bev=0.05, name='helm')
        box(head, (0.15, 0.02, 0.025), (0, -0.112, 0.15), m=mt('slit', (0.01, 0.01, 0.01)), bev=0.004, name='slit')
        box(head, (0.025, 0.02, 0.09), (0, -0.112, 0.1), m=mt('slit', (0.01, 0.01, 0.01)), bev=0.004, name='slit_v')
        eyes(head, eye, y=-0.104, z=0.15, dx=0.035, r=0.012)
        if kind == 'warden':  # a cowl over the helm instead of a crest
            ball(head, 0.15, (0, 0.03, 0.15), scale=(0.95, 1.05, 1.0), m=cloth, name='cowl')
            box(head, (0.24, 0.06, 0.04), (0, -0.1, 0.27), m=cloth, bev=0.015, name='cowl_brim')
            ball(spine, 0.24, (0, 0.02, 0.56), scale=(1.15, 0.9, 0.4), m=cloth, name='mantle')
        else:
            box(head, (0.02, 0.2, 0.08), (0, 0.02, 0.28), m=edge, bev=0.008, name='crest')
    w = held(rig, 'R', rot=(-8, 0, 0))
    if kind == 'warden':  # a long-handled scythe
        wood = mt('haft', (0.16, 0.11, 0.07), rough=0.85)
        cyl(w, 0.022, 1.45, (0, -0.375, 0), m=wood, seg=8, name='haft', axis='Y')  # along -Y like the other weapons
        prism(w, [(-1.04, 0.03), (-1.13, -0.1), (-1.11, -0.32), (-0.99, -0.56), (-1.03, -0.3), (-1.0, -0.08)], 0.014,
              m=mt('blade', (0.3, 0.32, 0.3), 0.85, 0.4), name='scythe_blade')
        lt = rig.joint('lantern', rig.joints['handL'], (0, 0, -0.06))
        rod(lt, (0, 0, 0), (0, 0, -0.12), 0.006, m=edge, name='lantern_chain')
        box(lt, (0.1, 0.1, 0.15), (0, 0, -0.2), m=mt('glass', (0.3, 0.6, 0.35), rough=0.2, emit=soul, strength=1.6), bev=0.01, name='lantern_glass')
        for sx in (-1, 1):
            for sy in (-1, 1):
                box(lt, (0.014, 0.014, 0.16), (sx * 0.05, sy * 0.05, -0.2), m=edge, bev=0.003, name=f'lantern_bar{sx}{sy}')
        box(lt, (0.12, 0.12, 0.025), (0, 0, -0.12), m=edge, bev=0.006, name='lantern_top')
        box(lt, (0.12, 0.12, 0.025), (0, 0, -0.28), m=edge, bev=0.006, name='lantern_base')
        rig.root.scale = (1.15, 1.15, 1.15)
    else:
        sword(w, length=0.85, blade=mt('blade', (0.3, 0.32, 0.34), 0.85, 0.35), guard=edge, width=0.075)
    rig.parts['glow'] = burst_cloud(w, (0, -0.55, 0), 0.25, [glow('soulfire', soul, 1.4)], n=8, seed=6, name='glow', spread=(0.4, 1.5, 0.4))
    if kind == 'paladin':  # a sun badge on the tabard and a kite shield
        for k in range(8):
            a = k / 8 * math.tau
            box(hips, (0.012, 0.012, 0.06), (math.cos(a) * 0.045, -0.15, -0.16 + math.sin(a) * 0.045), rot=(0, -math.degrees(a) + 90, 0), m=edge, bev=0.002, name=f'ray{k}')
        ball(hips, 0.03, (0, -0.15, -0.16), scale=(1, 0.4, 1), m=edge, name='sun')
        sj = rig.joint('shield', rig.joints['elL'], (0.06, -0.05, -0.16), (0, 0, 0))
        prism(sj, [(-0.25, 0.0), (-0.24, 0.12), (0.0, 0.16), (0.24, 0.12), (0.25, 0.0), (0.0, -0.32)][::-1], 0.03, loc=(0.0, 0.0, 0.0), rot=(0, 0, 90), m=steel, name='kite')
        prism(sj, [(-0.2, 0.0), (-0.19, 0.1), (0.0, 0.13), (0.19, 0.1), (0.2, 0.0), (0.0, -0.26)][::-1], 0.034, loc=(0.0, 0.0, 0.0), rot=(0, 0, 90), m=cloth, name='kite_face')
    if kind == 'ghost':
        spirit_fx(rig, hips, glow('mist', (0.5, 0.8, 0.9), 0.9))


def frames_undead_knight():
    stance = {'spine': (4, 0, 0), 'shR': (-30, 0, -10), 'elR': (-50, 0, 0), 'wpn': (20, 0, 0), 'shL': (-6, 0, 12), 'elL': (-20, 0, 0),
              'hipR': (-6, 0, -6), 'hipL': (2, 0, 6), 'knR': (10, 0, 0), 'knL': (6, 0, 0)}
    wind = {'shR': (-170, 0, -20), 'elR': (-30, 0, 0), 'wpn': (0, 0, 0), 'shL': (-60, 0, 20), 'elL': (-60, 0, 0), 'spine': (-10, 20, 0), 'show': ('glow',)}
    strike = {'shR': (-70, 0, 30), 'elR': (0, 0, 0), 'wpn': (10, 0, 0), 'spine': (16, -20, 0), 'shL': (-20, 0, 20), 'show': ('glow',)}
    follow = {'shR': (-20, 0, 40), 'elR': (0, 0, 0), 'wpn': (20, 0, 0), 'spine': (20, -24, 0), 'knR': (20, 0, 0)}
    deaths = death_kneel(extra={'wpn': (40, 0, 0)})
    return brawler(stance, wind, strike, follow, walk_kw=dict(swing=18, knee=30, arm=12), deaths=deaths)


creature('undead_knight', 'undead', 'Undead knight', 'Knights', build_undead_knight, frames_undead_knight, 0.88, 1.15,
         tags=['knight', 'undead', 'armor', 'greatsword', 'cursed'], packs=['fantasy', 'horror', 'ancient'], radius=0.32, hit=7.0, stride=0.4, pain=0.15,
         attacks=[swipe(0.32, 0.75, 1.0, t=(0.45, 0.14, 0.32))], stats=st(240, 26, 1.7, 65, 18), voice={'preset': 'skeleton', 'pitch': 0.8},
         notes='Black plate armour, a crested great helm with pale blue light in the slit, a tattered red tabard and cape and a long sword.')


# --------------------------------------------------------------------- ghost and wraith (fliers, no legs)
def spirit_body(rig, robe_m, dark_m, length=0.75, top=0.17, bottom=0.26):
    """A floating spirit: a body that tapers into rags at the bottom (no legs), arms, a head."""
    hips = rig.joint('hips', rig.root, (0, 0, length + 0.05))
    spine = rig.joint('spine', hips, (0, 0, 0.06))
    neck = rig.joint('neck', spine, (0, 0, 0.55))
    head = rig.joint('head', neck, (0, 0, 0.06))
    c = cyl(hips, top, length, (0, 0, -length / 2 + 0.05), m=robe_m, r2=bottom * 0.5, seg=16, name='skirt', axis='Z')
    c.scale = (1.0, 0.8, 1.0)
    rnd = random.Random(12)
    for k in range(9):
        a = k / 9 * math.tau
        ln = rnd.uniform(0.15, 0.3)
        cyl(hips, 0.05, ln, (math.cos(a) * bottom * 0.4, math.sin(a) * bottom * 0.35, -length + 0.06 - ln * 0.3), rot=(math.sin(a) * 18, -math.cos(a) * 18, 0),
            m=robe_m if k % 3 else dark_m, r2=0.006, seg=5, name=f'tatter{k}', axis='Z')
    torso = cyl(spine, top * 0.95, 0.56, (0, 0, 0.26), m=robe_m, r2=top * 1.2, seg=16, name='torso', axis='Z')
    torso.scale = (1.0, 0.75, 1.0)
    for side, sx in (('R', -1), ('L', 1)):
        sh = rig.joint('sh' + side, spine, (sx * 0.19, 0, 0.48))
        cyl(sh, 0.05, 0.3, (0, 0, -0.14), m=robe_m, r2=0.085, seg=10, name='sleeve' + side, axis='Z')
        el = rig.joint('el' + side, sh, (0, 0, -0.28))
        cyl(el, 0.06, 0.26, (0, 0, -0.12), m=robe_m, r2=0.08, seg=10, name='cuff' + side, axis='Z')
        rig.joint('hand' + side, el, (0, 0, -0.26))
        rig.lengths['sh' + side] = 0.28
        rig.lengths['el' + side] = 0.26
    return hips, spine, head


def spirit_frames(stance, attacks, pain):
    frames = {'idle': stance}
    for k in range(4):
        frames[f'walk{k}'] = add(stance, {'@root': (0, 0, 0.025 * [0, 1, 2, 1][k]), 'hips': (6, 0, 4 * [0, 1, 0, -1][k]),
                                          'shR': (8 * [1, 0, -1, 0][k], 0, 0), 'shL': (-8 * [1, 0, -1, 0][k], 0, 0)})
    for k, a in enumerate(attacks):
        frames[f'attack{k}'] = add(stance, a)
    frames['pain'] = add(stance, pain)
    # Death: it shrieks, twists, sinks and fades into a dark stain (nothing is left lying).
    frames['death0'] = add(stance, {'spine': (-20, 0, 0), 'head': (-30, 0, 0), 'shR': (-150, 0, -30), 'shL': (-150, 0, 30), 'show': ('fade',)})
    frames['death1'] = add(stance, {'hips': (0, 0, 40), 'spine': (-10, 0, 30), 'shR': (-160, 0, -10), 'shL': (-160, 0, 10), 'show': ('fade',)})
    frames['death2'] = {'@root': (0, 0, -0.4), 'hips': (20, 0, 80), 'spine': (30, 0, 30), 'head': (40, 0, 0), 'shR': (-60, 0, -40), 'shL': (-60, 0, 40),
                        'show': ('fade',)}
    frames['death3'] = {'show': ('wisp', 'pool'), 'hide': True}
    frames['death4'] = {'show': ('pool',), 'hide': True}
    return frames


def spirit_fx(rig, hips, glow_m):
    rig.parts['fade'] = burst_cloud(hips, (0, 0, 0.2), 0.32, [glow_m], n=10, seed=3, name='fade', spread=(1, 0.8, 1.5))
    rig.parts['wisp'] = burst_cloud(rig.root, (0, 0, 0.12), 0.22, [glow_m], n=7, seed=8, name='wisp', spread=(1, 1, 0.5))


def build_undead_ghost(rig):
    pale = mt('pale', (0.55, 0.66, 0.7), rough=0.6, emit=(0.4, 0.6, 0.7), strength=0.25)
    dim = mt('dim', (0.32, 0.4, 0.46), rough=0.7, emit=(0.25, 0.4, 0.5), strength=0.15)
    eye = mt('hollow', (0.02, 0.04, 0.06), rough=0.9)
    hips, spine, head = spirit_body(rig, pale, dim, length=0.7, top=0.16, bottom=0.24)
    ball(head, 0.105, (0, 0, 0.1), scale=(0.92, 1.0, 1.15), m=pale, name='head')
    for sx in (-1, 1):
        ball(head, 0.03, (sx * 0.04, -0.088, 0.12), scale=(1.0, 0.5, 1.3), m=eye, name=f'eye{sx}')
    ball(head, 0.032, (0, -0.09, 0.04), scale=(0.9, 0.5, 1.5), m=eye, name='mouth')
    for k in range(5):
        cyl(head, 0.03, 0.3, (-0.06 + k * 0.03, 0.06, 0.02), rot=(16, 0, 0), m=dim, r2=0.008, seg=6, name=f'hair{k}', axis='Z')
    for side in ('R', 'L'):
        cyl(rig.joints['hand' + side], 0.03, 0.1, (0, 0, -0.03), m=pale, r2=0.012, seg=8, name='hand' + side, axis='Z')
    spirit_fx(rig, hips, glow('mist', (0.5, 0.8, 0.9), 0.9))
    rig.parts['wail'] = ring_wave(head, (0, -0.2, 0.05), 0.08, glow('wail', (0.6, 0.9, 1.0), 1.2), n=3)


def frames_undead_ghost():
    stance = {'spine': (6, 0, 0), 'head': (8, 10, 0), 'shR': (-50, 0, -6), 'shL': (-40, 0, 6), 'elR': (-20, 0, 0), 'elL': (-30, 0, 0)}
    wail0 = {'spine': (-14, 0, 0), 'head': (-24, 0, 0), 'shR': (-20, 0, -50), 'shL': (-20, 0, 50)}
    wail1 = {'spine': (10, 0, 0), 'head': (4, 0, 0), 'shR': (-30, 0, -70), 'shL': (-30, 0, 70), 'show': ('wail',)}
    touch0 = {'shR': (-150, 0, -10), 'shL': (-140, 0, 10), 'spine': (-6, 0, 0)}
    touch1 = {'shR': (-80, 0, 10), 'shL': (-75, 0, -10), 'elR': (0, 0, 0), 'elL': (0, 0, 0), 'spine': (22, 0, 0), '@root': (0, -0.08, 0)}
    return spirit_frames(stance, [touch0, touch1, wail0, wail1], {'spine': (-20, 0, 10), 'head': (-30, 0, 0), 'shR': (-20, 0, -40), 'shL': (-20, 0, 40)})


creature('undead_ghost', 'undead', 'Ghost', 'Spirits', build_undead_ghost, frames_undead_ghost, 0.8, 1.05, pool=(0.18, 0.24, 0.28), blood='none',
         moves='fly', fly={'height': 2}, tags=['ghost', 'spirit', 'specter', 'floating', 'pale'], packs=['horror', 'fantasy'], radius=0.26, hit=6.2,
         stride=0.3, pain=0.5, keep=0, attacks=[melee(0.26, 0.45, [('attack0', 0.4), ('attack1', 0.16, True), ('attack0', 0.2)], 1.0),
                                                 shoot('fireball', [('attack2', 0.6), ('attack3', 0.18, True), ('attack3', 0.3)], lo=2.0, cooldown=3.0, missile='bolt')],
         stats=st(60, 12, 2.2, 60, 20), voice={'preset': 'ghost', 'pitch': 1.0}, extra={'pool_at': 'root', 'pool_scale': 0.8},
         notes='A pale floating woman-shape with hollow eyes and long trailing hair, fading into rags at the bottom. Reaches with cold hands, '
               'or wails a ring of sound. Fades away when destroyed.')


def build_undead_wraith(rig):
    rb = mt('robe', (0.05, 0.06, 0.07), rough=0.9)
    dark = mt('robe_dark', (0.02, 0.025, 0.03), rough=0.95)
    bone = mt('bone', (0.42, 0.44, 0.42), rough=0.6)
    eye = glow('eye', (0.4, 1.0, 0.8), 2.4)
    hips, spine, head = spirit_body(rig, rb, dark, length=0.75)
    hood(head, rb, mt('void', (0.0, 0.0, 0.0), rough=1.0), r=0.14, eye=eye)
    for k in range(4):
        cyl(spine, 0.04, 0.4, (-0.12 + k * 0.08, 0.13, 0.35), rot=(-14, 0, 0), m=dark, r2=0.01, seg=5, name=f'shroud{k}', axis='Z')
    for side in ('R', 'L'):
        h = rig.joints['hand' + side]
        box(h, (0.05, 0.06, 0.06), (0, 0, -0.02), m=bone, bev=0.01, name='palm' + side)
        for k, x in enumerate((-0.022, 0.0, 0.022)):
            cyl(h, 0.008, 0.16, (x, -0.02, -0.11), rot=(18, 0, 0), m=bone, r2=0.002, seg=6, name=f'talon{side}{k}', axis='Z')
    spirit_fx(rig, hips, glow('mist', (0.25, 0.9, 0.7), 1.0))
    rig.parts['charge'] = orb(rig.joints['handR'], (0, -0.04, -0.15), 0.07, glow('soul', (0.3, 1.0, 0.7), 1.6), glow('soul_c', (0.8, 1.0, 0.9), 2.6),
                              name='charge')


def frames_undead_wraith():
    stance = {'spine': (16, 0, 0), 'head': (4, 0, 0), 'shR': (-30, 0, -14), 'shL': (-30, 0, 14), 'elR': (-40, 0, 0), 'elL': (-40, 0, 0)}
    slash0 = {'shR': (-160, 0, -40), 'elR': (-30, 0, 0), 'shL': (-60, 0, 20), 'spine': (-4, 16, 0)}
    slash1 = {'shR': (-50, 0, 40), 'elR': (0, 0, 0), 'spine': (26, -20, 0), '@root': (0, -0.08, 0)}
    cast0 = {'shR': (-120, 0, -20), 'elR': (-40, 0, 0), 'spine': (-6, 0, 0), 'show': ('charge',)}
    cast1 = {'shR': (-90, 0, 0), 'elR': (0, 0, 0), 'spine': (16, 0, 0)}
    return spirit_frames(stance, [slash0, slash1, cast0, cast1], {'spine': (-20, 0, 10), 'head': (-30, 0, 0), 'shR': (-20, 0, -40), 'shL': (-20, 0, 40)})


creature('undead_wraith', 'undead', 'Wraith', 'Spirits', build_undead_wraith, frames_undead_wraith, 0.86, 1.15, pool=(0.03, 0.08, 0.06), blood='none',
         moves='fly', fly={'height': 3}, tags=['wraith', 'spirit', 'hooded', 'floating', 'reaper'], packs=['horror', 'fantasy'], radius=0.28, hit=6.6,
         stride=0.35, pain=0.3, keep=2, attacks=[swipe(0.28, 0.55, 0.9, t=(0.4, 0.14, 0.3)),
                                                   shoot('fireball', [('attack2', 0.5), ('attack3', 0.16, True), ('attack3', 0.25)], lo=2.0, cooldown=2.6, missile='bolt')],
         stats=st(110, 18, 3.0, 75, 22), voice={'preset': 'ghost', 'pitch': 0.8}, extra={'pool_at': 'root', 'pool_scale': 0.8},
         notes='A hooded black shroud with green eye-lights and long bone talons, floating over the floor. Slashes, or throws a green soul bolt.')


# --------------------------------------------------------------------- crawler (legless zombie)
def build_undead_crawler(rig):
    skin = mt('skin', (0.3, 0.31, 0.25), rough=0.7)
    dark = mt('skin_dark', (0.16, 0.17, 0.13), rough=0.8)
    gore = mt('gore', (0.25, 0.02, 0.015), rough=0.35)
    rag = mt('rag', (0.2, 0.18, 0.15), rough=0.95)
    eye = glow('eye', (0.9, 0.85, 0.55), 1.6)
    m = skin_set(skin, dark, cloth=rag, cloth2=rag)
    m['arm'] = m['forearm'] = skin
    hips, spine, head = biped(rig, m, chest=(0.36, 0.21, 0.28), arm_r=0.058, leg_r=0.085, hip_w=0.09, upper=0.31, fore=0.3, hands='claw')
    for side in ('R', 'L'):  # the legs end in ragged stumps above the knee
        for o in list(rig.joints['kn' + side].children_recursive):
            o.hide_render = True
        for o in rig.joints['hip' + side].children:
            if o.name.startswith('thigh'):
                o.scale = (1, 1, 0.55)
        ball(rig.joints['hip' + side], 0.08, (0, 0, -0.25), scale=(1.0, 1.0, 0.6), m=gore, name='stump' + side)
    for k in range(4):
        rod(spine, (-0.05 + k * 0.035, 0.0, -0.08), (-0.08 + k * 0.05, 0.1, -0.35 - k * 0.04), 0.018, m=gore if k % 2 else dark, r2=0.008, name=f'entrail{k}')
    zombie_head(head, skin, dark, eye, mt('socket', (0.03, 0.02, 0.02)), gore, jaw=0.02)
    for k, (x, z) in enumerate(((-0.1, 0.3), (0.08, 0.45))):
        box(spine, (0.09, 0.012, 0.08), (x, -0.11, z), m=gore, bev=0.004, name=f'stain{k}')


def frames_undead_crawler():
    # Lying face down (root turned 88 degrees), head raised, the stumps trailing; the arms
    # reach ahead and drag (kept above the floor so the body stays on it).
    prone = {'root': (88, 0, 0), '@root': (0, 1.1, 0), 'neck': (-40, 0, 0), 'head': (-40, 0, 0), 'hipR': (10, 0, -8), 'hipL': (6, 0, 8)}  # centred on its length

    def arms(r, l):
        return {'shR': (r[0], 0, -10), 'elR': (r[1], 0, 0), 'shL': (l[0], 0, 10), 'elL': (l[1], 0, 0)}
    reach, pull, mid = (-185, -5), (-152, -60), (-170, -25)
    stance = add(prone, arms((-170, -20), (-162, -30)))
    walks = [add(prone, arms(reach, pull), {'spine': (0, 8, 0)}), add(prone, arms(mid, mid)),
             add(prone, arms(pull, reach), {'spine': (0, -8, 0)}), add(prone, arms(mid, mid), {'@root': (0, 0, 0.0)})]
    a0 = add(prone, arms((-215, -30), (-210, -30)), {'spine': (-16, 0, 0), 'neck': (-50, 0, 0), 'head': (-30, 0, 0)})
    a1 = add(prone, arms((-180, 0), (-176, 0)), {'neck': (-25, 0, 0), '@root': (0, -0.12, 0)})
    a2 = add(prone, arms((-168, -10), (-165, -10)), {'neck': (-30, 0, 0)})
    pain = add(prone, arms((-165, -70), (-160, -70)), {'neck': (-60, 0, 0), 'head': (-20, 0, 0), 'spine': (-10, 0, 0)})
    d0 = add(prone, arms((-200, -40), (-170, -70)), {'neck': (-60, 0, 0), 'head': (-30, 20, 0), 'spine': (-12, 0, 0)})
    d1 = add(prone, arms((-175, -50), (-168, -30)), {'neck': (-10, 0, 0), 'head': (0, 20, 0)})
    d2 = add(prone, arms((-172, -20), (-178, -10)), {'neck': (5, 0, 0), 'head': (10, 30, 0)})
    d3 = add(d2, {'show': ('pool',)})
    deaths = [add(d, {'root': (0, 0, yaw)}) for d, yaw in zip((d0, d1, d2, d3, add(d3, {'head': (14, 34, 0)})), (0, 30, 65, 80, 80))]
    return humanoid_set(stance, walks, [a0, a1, a2], pain, deaths)


creature('undead_crawler', 'undead', 'Crawler', 'Zombies', build_undead_crawler, frames_undead_crawler, 0.3, 1.65,
         tags=['zombie', 'crawler', 'legless', 'crawling'], packs=['horror', 'survival'], radius=0.3, hit=2.6, stride=0.3, pain=0.4,
         attacks=[CLAW(0.3, 0.7)], stats=st(35, 12, 1.0, 70, 12), voice={'preset': 'zombie', 'pitch': 1.1}, icon='idle_r1',
         notes='A legless zombie dragging itself along the floor by its arms. Low to the ground and easy to miss.')


# --------------------------------------------------------------------- zombie brute
def build_undead_brute(rig):
    skin = mt('skin', (0.3, 0.32, 0.25), rough=0.7)
    dark = mt('skin_dark', (0.15, 0.16, 0.12), rough=0.8)
    gore = mt('gore', (0.26, 0.02, 0.015), rough=0.35)
    pants = mt('pants', (0.12, 0.12, 0.15), rough=0.9)
    bone = mt('bone', (0.55, 0.5, 0.4), rough=0.6)
    eye = glow('eye', (0.95, 0.8, 0.4), 1.8)
    m = skin_set(skin, dark, cloth=skin, cloth2=pants, feet=dark)
    m['torso'] = skin
    hips, spine, head = biped(rig, m, chest=(0.58, 0.36, 0.38), arm_r=0.1, leg_r=0.13, hip_w=0.13, upper=0.36, fore=0.36, thigh=0.4, shin=0.4, hands='claw')
    ball(spine, 0.25, (0, 0.06, 0.5), scale=(1.2, 0.9, 0.7), m=skin, name='hump')
    # The right arm has swollen into a club of meat and bone.
    el = rig.joints['elR']
    ball(el, 0.17, (0, 0, -0.2), scale=(1.0, 1.0, 1.4), m=skin, name='mass')
    ball(el, 0.12, (0.05, -0.08, -0.26), m=gore, name='mass_raw')
    for k in range(4):
        cyl(el, 0.025, 0.14, (math.cos(k * 1.6) * 0.14, math.sin(k * 1.6) * 0.14, -0.2 - 0.06 * k), rot=(math.sin(k * 1.6) * -70, math.cos(k * 1.6) * 70, 0),
            m=bone, r2=0.004, seg=6, name=f'bone_spike{k}', axis='Z')
    ball(rig.joints['shR'], 0.15, (0, 0, 0), m=skin, name='shoulder_mass')
    for k, (x, z) in enumerate(((-0.15, 0.3), (0.12, 0.45), (0.05, 0.18))):
        ball(spine, 0.06, (x, -0.17, z), scale=(1.0, 0.4, 1.0), m=gore, name=f'wound{k}')
    box(hips, (0.44, 0.3, 0.1), (0, 0, 0.05), m=mt('belt', (0.08, 0.05, 0.03)), bev=0.02, name='belt')
    ball(head, 0.1, (0, -0.02, 0.06), scale=(1.0, 1.0, 0.9), m=skin, name='skull')
    box(head, (0.14, 0.1, 0.06), (0, -0.07, -0.01), m=dark, bev=0.02, name='jaw')
    eyes(head, eye, y=-0.11, z=0.08, dx=0.04, r=0.013)
    box(head, (0.08, 0.02, 0.03), (0, -0.12, 0.0), m=gore, bev=0.008, name='mouth')


def frames_undead_brute():
    stance = {'spine': (24, 0, 0), 'neck': (-18, 0, 0), 'head': (-10, 0, 0), 'shR': (-10, 0, -14), 'elR': (-20, 0, 0), 'shL': (-6, 0, 16), 'elL': (-30, 0, 0),
              'hipR': (-10, 0, -8), 'hipL': (-8, 0, 8), 'knR': (18, 0, 0), 'knL': (16, 0, 0)}
    walks = [add(upper(stance), w, {'spine': (24, 0, 8 * (1 if k < 2 else -1))}) for k, w in enumerate(walk(swing=16, knee=30, arm=10))]
    wind = add(stance, {'shR': (-175, 0, -10), 'elR': (-20, 0, 0), 'shL': (-150, 0, 10), 'elL': (-30, 0, 0), 'spine': (-6, 0, 0), 'head': (-20, 0, 0)})
    slam = add(stance, {'shR': (-80, 0, 0), 'elR': (0, 0, 0), 'shL': (-70, 0, 0), 'elL': (0, 0, 0), 'spine': (40, 0, 0), 'knR': (30, 0, 0), 'knL': (30, 0, 0),
                        '@root': (0, 0, -0.05)})
    follow = add(stance, {'shR': (-40, 0, 0), 'shL': (-35, 0, 0), 'spine': (44, 0, 0), 'knR': (30, 0, 0), 'knL': (30, 0, 0), '@root': (0, 0, -0.05)})
    pain = add(stance, {'spine': (6, 0, 0), 'head': (-30, 0, 0), 'shR': (10, 0, -30)})
    return humanoid_set(stance, walks, [wind, slam, follow], pain, death_kneel())


creature('undead_brute', 'undead', 'Zombie brute', 'Zombies', build_undead_brute, frames_undead_brute, 1.05, 1.6, tags=['zombie', 'brute', 'big', 'mutated'],
         packs=['horror', 'survival'], radius=0.44, hit=8.4, stride=0.42, pain=0.1, attacks=[melee(0.44, 0.6, [('attack0', 0.55), ('attack1', 0.16, True), ('attack2', 0.45)], 1.4)],
         stats=st(380, 32, 1.4, 70, 14), voice={'preset': 'zombie', 'pitch': 0.75}, extra={'pool_scale': 1.5},
         notes='A huge hunched zombie whose right arm has swollen into a club of flesh and bone spurs. Slams with both arms.')


# ===================================================================== DEMONS

def demon_head(rig, head, skin, dark, horn_m, eye, r=0.1, horn=((0.03, 0.12, 0.02), (0.02, 0.12, 0.003)), horn_rot=(-40, -20, 0), horn_bend=(-35, 0, 0),
               ears=True, maw=None):
    ball(head, r, (0, 0.0, 0.1), scale=(0.9, 1.05, 1.05), m=skin, name='skull')
    box(head, (r * 1.6, r * 0.6, r * 0.35), (0, -r * 0.75, r * 1.4), m=dark, bev=0.012, name='brow')
    eyes(head, eye, y=-r * 0.95, z=r * 1.15, dx=r * 0.36, r=r * 0.15)
    jw = rig.joint('jaw', head, (0, -r * 0.3, r * 0.4))
    box(jw, (r * 1.1, r * 0.9, r * 0.45), (0, -r * 0.35, -r * 0.1), m=dark, bev=0.015, name='jaw')
    if maw is not None:
        box(head, (r * 0.9, r * 0.2, r * 0.25), (0, -r * 0.8, r * 0.45), m=maw, bev=0.008, name='maw')
    for sx in (-1, 1):
        cyl(jw, r * 0.08, r * 0.35, (sx * r * 0.35, -r * 0.75, r * 0.12), m=horn_m, r2=0.002, seg=6, name=f'fang{sx}', axis='Z')
        if ears:
            cyl(head, r * 0.3, r * 0.9, (sx * r, 0.0, r * 1.3), rot=(0, sx * 75, 0), m=skin, r2=0.004, seg=8, name=f'ear{sx}', axis='Z')
    if horn:
        horns(head, horn_m, at=(r * 0.5, r * 0.2, r * 1.9), rot=horn_rot, seg=horn, bend=horn_bend)
    return jw


def demon_tail(rig, hips, m, tip_m, length=0.3, r=0.035):
    t = rig.joint('tail0', hips, (0, 0.1, -0.02), (70, 0, 0))
    limb(t, length, r, r * 0.6, m, 'tail0')
    t1 = rig.joint('tail1', t, (0, 0, -length), (-30, 0, 0))
    limb(t1, length * 0.9, r * 0.6, r * 0.3, m, 'tail1')
    prism(t1, [(0.0, -length * 0.9), (0.05, -length * 1.1), (0.0, -length * 1.35), (-0.05, -length * 1.1)], 0.012, rot=(0, 0, 90), m=tip_m, name='tail_tip')


# --------------------------------------------------------------------- cinderling (and the exploding cinderling)
def make_cinderling(kind):
    bomb = kind == 'bomb'

    def build(rig):
        skin = mt('skin', (0.5, 0.14, 0.05) if not bomb else (0.42, 0.2, 0.06), rough=0.5)
        dark = mt('dark', (0.2, 0.04, 0.02), rough=0.6)
        horn = mt('horn', (0.2, 0.15, 0.1), rough=0.5)
        eye = glow('eye', (1.0, 0.85, 0.1), 2.5)
        fire_o, fire_c = glow('fire', (1.0, 0.4, 0.06), 2.2), glow('fire_core', (1.0, 0.8, 0.4), 3.5)
        m = {'legs': skin, 'torso': skin, 'skin': skin, 'arm': skin, 'forearm': skin, 'hand': dark, 'shin': dark, 'feet': dark, 'claw': horn}
        hips, spine, head = biped(rig, m, chest=(0.26, 0.17, 0.2), arm_r=0.045, leg_r=0.055, hip_w=0.07, upper=0.22, fore=0.22, thigh=0.24, shin=0.26,
                                  torso=0.75, digi=True, hands='claw', feet='claw')
        for k in range(3):
            box(spine, (0.12, 0.012, 0.025), (0, -0.085, 0.13 - k * 0.04), m=dark, bev=0.005, name=f'ab{k}')
        spikes(spine, horn, [(0, 0.08, 0.36 - k * 0.08) for k in range(3)], r=0.02, h=0.07, tilt=(50, 0, 0), name='back_spike')
        demon_head(rig, head, skin, dark, horn, eye, r=0.1, horn=((0.025, 0.08, 0.015), (0.015, 0.07, 0.002)), maw=mt('maw', (0.9, 0.35, 0.05)))
        demon_tail(rig, rig.joints['hips'], skin, horn, length=0.22, r=0.025)
        if bomb:  # a swollen, glowing belly that bursts
            belly = glow('belly', (1.0, 0.45, 0.05), 1.4, base=(0.8, 0.3, 0.05))
            ball(spine, 0.2, (0, -0.06, 0.16), scale=(1.0, 1.0, 1.05), m=skin, name='belly_skin')
            for k in range(6):
                a = k / 6 * math.tau
                blob(spine, 0.05, (math.cos(a) * 0.12, -0.15 - abs(math.sin(a)) * 0.04, 0.16 + math.sin(a) * 0.12), scale=(0.4, 0.3, 1.8),
                     rot=(0, 0, math.degrees(a)), m=belly, name=f'crack{k}')
            ball(spine, 0.08, (0, -0.24, 0.16), scale=(1.0, 0.4, 1.0), m=belly, name='core')
            rig.parts['boom'] = fire_burst(spine, (0, -0.05, 0.2), 0.45)
        else:
            rig.parts['fireball'] = orb(rig.joints['handR'], (0, -0.03, -0.12), 0.07, fire_o, fire_c, name='fireball', rings=False)

    def frames():
        stance = {'spine': (16, 0, 0), 'head': (-16, 0, 0), 'shR': (-20, 0, -20), 'shL': (-20, 0, 20), 'elR': (-50, 0, 0), 'elL': (-50, 0, 0),
                  'jaw': (8, 0, 0), 'tail0': (-10, 0, 0)}
        walks = [add(upper(stance), w, {'jaw': (10 * (k % 2), 0, 0), 'tail1': (0, 0, 15 * (1 if k < 2 else -1))})
                 for k, w in enumerate(run_cycle(swing=30, knee=50, arm=30, lean=8, elbow=50))]
        if bomb:
            a0 = add(stance, {'shR': (-150, 0, -30), 'shL': (-150, 0, 30), 'elR': (-20, 0, 0), 'elL': (-20, 0, 0), 'spine': (-14, 0, 0), 'head': (-30, 0, 0),
                              'jaw': (35, 0, 0)})
            a1 = add(a0, {'show': ('boom',), 'spine': (-20, 0, 0)})
            deaths = death_back(extra={})
            deaths[0] = add(deaths[0], {'show': ('boom',)})
            deaths[1] = add(deaths[1], {'show': ('boom',)})
            return humanoid_set(stance, walks, [a0, a1, add(stance, {'shR': (-80, 0, 0), 'shL': (-80, 0, 0), 'spine': (30, 0, 0)})],
                                add(stance, {'spine': (-20, 0, 0), 'head': (-30, 0, 0)}), deaths)
        a0 = add(stance, {'shR': (30, 0, -40), 'elR': (-110, 0, 0), 'spine': (-6, 20, 0), 'show': ('fireball',), 'jaw': (25, 0, 0)})
        a1 = add(stance, {'shR': (-110, 0, 10), 'elR': (-10, 0, 0), 'spine': (24, -16, 0), 'jaw': (30, 0, 0)})
        a2 = add(stance, {'shL': (-150, 0, 20), 'elL': (-30, 0, 0), 'spine': (4, 14, 0), 'jaw': (30, 0, 0)})
        a3 = add(stance, {'shL': (-50, 0, -30), 'elL': (-10, 0, 0), 'spine': (26, -12, 0), 'jaw': (20, 0, 0)})
        return humanoid_set(stance, walks, [a0, a1, a2, a3], add(stance, {'spine': (-20, 0, 0), 'head': (-30, 0, 0), 'jaw': (40, 0, 0)}),
                            death_back())
    return build, frames


b, f = make_cinderling('cinderling')
creature('demon_cinderling', 'demons', 'Cinderling', 'Lesser demons', b, f, 0.55, 0.85, tags=['cinderling', 'demon', 'small', 'fire', 'lesser demon'],
         packs=['horror', 'boomer', 'fantasy'], radius=0.22, hit=4.4, stride=0.32, pain=0.6, keep=2,
         attacks=[fire('fire', cd=1.8, lo=1.4, t=(0.4, 0.14, 0.25), last='attack1'),
                  melee(0.22, 0.4, [('attack2', 0.2), ('attack3', 0.12, True), ('idle_r0', 0.2)], 0.6)],
         stats=st(40, 10, 3.6, 85, 18), voice={'preset': 'cinderling', 'pitch': 1.0},
         notes='A small orange-red demon with big ears, stubby horns, spines and a barbed tail. Quick; throws fireballs and claws.')
b, f = make_cinderling('bomb')
creature('demon_bomb_cinderling', 'demons', 'Exploding demon', 'Lesser demons', b, f, 0.58, 0.9, tags=['demon', 'exploding', 'kamikaze', 'cinderling', 'fire'],
         packs=['horror', 'boomer'], radius=0.26, hit=4.6, stride=0.32, pain=0.2, burst={'damage': 3.0, 'radius': 2.4},
         attacks=[melee(0.26, 0.2, [('attack0', 0.5), ('attack1', 0.1, True)], 0.5)], stats=st(30, 14, 3.8, 100, 18), voice={'preset': 'cinderling', 'pitch': 0.9},
         notes='A cinderling swollen with fire, its belly cracked and glowing. Runs straight at you and bursts; shoot it from a distance.')


# --------------------------------------------------------------------- hell knight
def build_demon_knight(rig):
    skin = mt('skin', (0.3, 0.06, 0.04), rough=0.5)
    plate = mt('plate', (0.07, 0.06, 0.06), 0.8, 0.45)
    edge = mt('edge', (0.25, 0.08, 0.04), 0.8, 0.4)
    horn = mt('horn', (0.45, 0.4, 0.32), rough=0.45)
    lava = glow('lava', (1.0, 0.35, 0.04), 1.8, base=(0.8, 0.2, 0.02))
    eye = glow('eye', (1.0, 0.6, 0.05), 2.6)
    m = {'legs': skin, 'torso': plate, 'skin': skin, 'arm': skin, 'forearm': plate, 'hand': plate, 'shin': plate, 'feet': plate, 'claw': horn}
    hips, spine, head = biped(rig, m, chest=(0.5, 0.3, 0.36), arm_r=0.085, leg_r=0.1, hip_w=0.11, upper=0.34, fore=0.32, thigh=0.4, shin=0.44,
                              digi=True, hands='claw', feet='hoof')
    box(spine, (0.52, 0.32, 0.22), (0, -0.01, 0.42), m=plate, bev=0.06, name='breastplate')
    for k in range(3):
        box(spine, (0.3 - k * 0.06, 0.012, 0.018), (0, -0.172, 0.48 - k * 0.07), m=lava, bev=0.004, name=f'seam{k}')
    for side, sx in (('R', -1), ('L', 1)):
        sh = rig.joints['sh' + side]
        ball(sh, 0.14, (sx * 0.02, 0, 0.02), scale=(1.15, 1.05, 0.8), m=plate, name='pauldron' + side)
        spikes(sh, horn, [(sx * 0.05, 0.0, 0.08), (sx * 0.1, 0.0, 0.04)], r=0.025, h=0.12, tilt=(0, sx * 30, 0), name='pspike' + side)
        box(rig.joints['kn' + side], (0.13, 0.12, 0.34), (0, -0.02, -0.2), m=plate, bev=0.03, name='greave' + side)
    box(hips, (0.4, 0.26, 0.22), (0, 0, -0.06), m=plate, bev=0.04, name='tassets')
    box(hips, (0.36, 0.02, 0.012), (0, -0.135, -0.06), m=lava, bev=0.003, name='belt_seam')
    jaw = demon_head(rig, head, skin, plate, horn, eye, r=0.11, horn=((0.045, 0.16, 0.032), (0.032, 0.16, 0.018), (0.018, 0.12, 0.003)),
                     horn_rot=(-15, -60, 0), horn_bend=(0, 40, 0), ears=False, maw=lava)
    w = held(rig, 'R', rot=(-8, 0, 0))
    blade = mt('blade', (0.12, 0.1, 0.1), 0.85, 0.35)
    cyl(w, 0.022, 0.24, (0, 0.03, 0), m=mt('grip', (0.08, 0.04, 0.03)), seg=8, name='grip')
    prism(w, [(-0.08, -0.05), (-0.85, -0.08), (-1.0, 0.0), (-0.95, 0.09), (-0.6, 0.12), (-0.5, 0.06), (-0.3, 0.07), (-0.08, 0.05)], 0.025, m=blade,
          bev=0.003, name='cleaver')
    prism(w, [(-0.15, -0.012), (-0.85, -0.03), (-0.9, 0.0), (-0.15, 0.012)], 0.03, m=lava, name='cleaver_edge')
    rig.parts['fireball'] = orb(rig.joints['handL'], (0, -0.03, -0.14), 0.09, glow('fire', (1.0, 0.4, 0.06), 2.2), glow('fire_core', (1.0, 0.8, 0.4), 3.5),
                                name='fireball', rings=False)


def frames_demon_knight():
    stance = {'spine': (8, 0, 0), 'head': (-6, 0, 0), 'shR': (-24, 0, -14), 'elR': (-40, 0, 0), 'wpn': (20, 0, 0), 'shL': (-10, 0, 18), 'elL': (-30, 0, 0),
              'jaw': (6, 0, 0)}
    wind = {'shR': (-170, 0, -20), 'elR': (-30, 0, 0), 'wpn': (0, 0, 0), 'spine': (-12, 22, 0), 'jaw': (20, 0, 0)}
    strike = {'shR': (-60, 0, 30), 'elR': (0, 0, 0), 'wpn': (10, 0, 0), 'spine': (20, -22, 0), 'jaw': (30, 0, 0)}
    follow = {'shR': (-15, 0, 40), 'elR': (0, 0, 0), 'spine': (24, -26, 0)}
    throw0 = {'shL': (30, 0, 30), 'elL': (-110, 0, 0), 'spine': (-6, -20, 0), 'show': ('fireball',), 'jaw': (25, 0, 0)}
    throw1 = {'shL': (-110, 0, -10), 'elL': (-10, 0, 0), 'spine': (20, 16, 0), 'jaw': (30, 0, 0)}
    return brawler(stance, wind, strike, follow, walk_kw=dict(swing=22, knee=30, arm=14), extra=(add(stance, throw0), add(stance, throw1)),
                   deaths=death_kneel(extra={'wpn': (40, 0, 0)}))


creature('demon_knight', 'demons', 'Hell knight', 'Demon warriors', build_demon_knight, frames_demon_knight, 1.02, 1.45,
         tags=['demon', 'knight', 'armored', 'cleaver', 'fire', 'hell'], packs=['horror', 'boomer', 'fantasy'], radius=0.38, hit=8.2, stride=0.46, pain=0.15,
         attacks=[swipe(0.38, 0.75, 1.0, t=(0.42, 0.14, 0.32)), shoot('fireball', [('attack3', 0.45), ('attack4', 0.16, True), ('attack4', 0.25)], lo=2.0,
                                                                         cooldown=2.4, missile='fire')],
         stats=st(300, 28, 2.0, 70, 22), voice={'preset': 'demon', 'pitch': 0.85},
         notes='A towering horned demon in black plate split by glowing seams, on hoofed legs, with a huge jagged cleaver. Hacks up close, hurls fire from afar.')


# --------------------------------------------------------------------- demon brute (knuckle-walker)
def build_demon_brute(rig):
    skin = mt('skin', (0.38, 0.1, 0.06), rough=0.55)
    dark = mt('dark', (0.12, 0.03, 0.02), rough=0.6)
    horn = mt('horn', (0.2, 0.16, 0.12), rough=0.45)
    eye = glow('eye', (1.0, 0.8, 0.1), 2.5)
    m = {'legs': skin, 'torso': skin, 'skin': skin, 'arm': skin, 'forearm': skin, 'hand': dark, 'shin': dark, 'feet': dark, 'claw': horn}
    hips, spine, head = biped(rig, m, chest=(0.6, 0.4, 0.4), arm_r=0.12, leg_r=0.12, hip_w=0.12, upper=0.42, fore=0.44, thigh=0.32, shin=0.32,
                              torso=0.9, hands='claw', feet='claw')
    ball(spine, 0.3, (0, 0.04, 0.42), scale=(1.15, 0.95, 0.8), m=skin, name='hump')
    for side, sx in (('R', -1), ('L', 1)):
        ball(rig.joints['el' + side], 0.15, (0, 0, -0.22), scale=(1.0, 1.0, 1.5), m=skin, name='forearm_mass' + side)
        box(rig.joints['hand' + side], (0.16, 0.18, 0.12), (0, 0, -0.06), m=dark, bev=0.04, name='fist' + side)
    spikes(spine, horn, [(sx * 0.12, 0.2, 0.45 + k * 0.08) for sx in (-1, 1) for k in range(3)], r=0.035, h=0.16, tilt=(55, 0, 0), name='back_spike')
    spikes(spine, horn, [(0, 0.22, 0.38 + k * 0.1) for k in range(3)], r=0.04, h=0.2, tilt=(50, 0, 0), name='ridge')
    for k in range(4):
        box(spine, (0.3, 0.015, 0.03), (0, -0.2, 0.15 + k * 0.07), m=dark, bev=0.006, name=f'ab{k}')
    demon_head(rig, head, skin, dark, horn, eye, r=0.1, horn=((0.04, 0.12, 0.025), (0.025, 0.1, 0.003)), horn_rot=(-10, -80, 0), horn_bend=(30, 30, 0),
               ears=False, maw=mt('maw', (0.9, 0.3, 0.05)))


def frames_demon_brute():
    stance = {'spine': (40, 0, 0), 'neck': (-30, 0, 0), 'head': (-20, 0, 0), 'shR': (-30, 0, -14), 'shL': (-30, 0, 14), 'elR': (-14, 0, 0), 'elL': (-14, 0, 0),
              'hipR': (-20, 0, -12), 'hipL': (-20, 0, 12), 'knR': (34, 0, 0), 'knL': (34, 0, 0), 'jaw': (14, 0, 0)}
    walks = []
    for k in range(4):
        sw = [1, 0, -1, 0][k]
        walks.append(add(stance, {'shR': (-30 - 26 * sw, 0, -14), 'shL': (-30 + 26 * sw, 0, 14), 'hipR': (-20 + 20 * sw, 0, -12), 'hipL': (-20 - 20 * sw, 0, 12),
                                  'knR': (34 + 20 * max(0, -sw), 0, 0), 'knL': (34 + 20 * max(0, sw), 0, 0), 'spine': (40, 0, 8 * sw), '@root': (0, 0, 0.02 * (k % 2))}))
    wind = add(stance, {'spine': (0, 0, 0), 'neck': (-10, 0, 0), 'shR': (-175, 0, -10), 'shL': (-170, 0, 10), 'elR': (-30, 0, 0), 'elL': (-30, 0, 0), 'jaw': (40, 0, 0)})
    smash = add(stance, {'spine': (60, 0, 0), 'shR': (-70, 0, 0), 'shL': (-70, 0, 0), 'elR': (0, 0, 0), 'elL': (0, 0, 0), 'jaw': (30, 0, 0)})
    follow = add(stance, {'spine': (56, 0, 0), 'shR': (-50, 0, -10), 'shL': (-50, 0, 10), 'jaw': (20, 0, 0)})
    charge = add(stance, {'spine': (55, 0, 0), 'neck': (-10, 0, 0), 'head': (10, 0, 0), 'shR': (10, 0, -20), 'shL': (10, 0, 20), 'hipR': (-50, 0, -10),
                          'knR': (60, 0, 0), 'hipL': (20, 0, 10), 'jaw': (40, 0, 0)})
    pain = add(stance, {'spine': (20, 0, 0), 'neck': (-40, 0, 0), 'jaw': (40, 0, 0)})
    return humanoid_set(stance, walks, [wind, smash, follow, charge], pain, death_fall(side=1))


creature('demon_brute', 'demons', 'Demon brute', 'Demon beasts', build_demon_brute, frames_demon_brute, 0.95, 1.55,
         tags=['demon', 'brute', 'big', 'charger', 'spikes'], packs=['horror', 'boomer'], radius=0.48, hit=7.6, stride=0.5, pain=0.1,
         attacks=[melee(0.48, 0.55, [('attack0', 0.5), ('attack1', 0.16, True), ('attack2', 0.4)], 1.2),
                  leap([('attack3', 0.3), ('attack3', 0.45, True), ('attack1', 0.3)], lo=2.0, hi=6.0, cooldown=3.0)],
         stats=st(450, 34, 2.4, 80, 18), voice={'preset': 'demon', 'pitch': 0.7}, icon='idle_r1', extra={'pool_scale': 1.6},
         notes='A hulking red demon that walks on its knuckles, with a spiked back and a fanged maw. Charges, then smashes down with both fists.')


# --------------------------------------------------------------------- shadow creature
def build_demon_shadow(rig):
    body_m = mt('shadow', (0.025, 0.018, 0.035), rough=0.9)
    rim = mt('rim', (0.18, 0.08, 0.3), rough=0.6, emit=(0.35, 0.12, 0.6), strength=0.5)
    eye = glow('eye', (0.95, 0.95, 1.0), 2.6)
    m = {'legs': body_m, 'torso': body_m, 'skin': body_m, 'arm': body_m, 'forearm': body_m, 'hand': body_m, 'shin': body_m, 'feet': body_m, 'claw': rim}
    hips, spine, head = biped(rig, m, chest=(0.32, 0.18, 0.32), arm_r=0.045, leg_r=0.06, hip_w=0.08, upper=0.44, fore=0.46, thigh=0.5, shin=0.5,
                              torso=1.2, hands='claw', feet='box', foot=(0.08, 0.2, 0.05))
    ball(head, 0.09, (0, 0.0, 0.12), scale=(0.85, 1.0, 1.5), m=body_m, name='head')
    eyes(head, eye, y=-0.075, z=0.15, dx=0.03, r=0.014, scale=(1.4, 1.0, 0.6))
    rnd = random.Random(21)
    for parent, n, rad, cz in ((spine, 12, (0.17, 0.1, 0.32), 0.36), (head, 6, (0.08, 0.09, 0.14), 0.12), (hips, 6, (0.13, 0.1, 0.1), -0.05)):
        for k in range(n):
            d = (rnd.uniform(-1, 1), rnd.uniform(-0.3, 1), rnd.uniform(-0.6, 1))
            p = E.on_ellipsoid((0, 0, cz), rad, d)
            cyl(parent, rnd.uniform(0.02, 0.04), rnd.uniform(0.1, 0.2), tuple(p), rot=(rnd.uniform(-60, 60) + 30, rnd.uniform(-60, 60), 0), m=body_m if k % 3 else rim,
                r2=0.003, seg=5, name=f'wisp{k}', axis='Z')
    for side in ('R', 'L'):
        for k in range(3):
            cyl(rig.joints['hand' + side], 0.01, 0.18, (-0.02 + k * 0.02, -0.02, -0.14), rot=(16, 0, 0), m=rim, r2=0.002, seg=6, name=f'finger{side}{k}', axis='Z')
    spirit_fx(rig, spine, mt('mist', (0.1, 0.05, 0.14), rough=0.9, emit=(0.3, 0.1, 0.45), strength=0.45))  # dark smoke, not a bright cloud


def frames_demon_shadow():
    stance = {'spine': (14, 0, 0), 'head': (10, 18, 0), 'shR': (-10, 0, -14), 'shL': (-8, 0, 14), 'elR': (-20, 0, 0), 'elL': (-24, 0, 0),
              'hipR': (-4, 0, -4), 'hipL': (0, 0, 4), 'knR': (10, 0, 0), 'knL': (8, 0, 0)}
    walks = [add(upper(stance), w, {'head': (10, 18 - 8 * (k % 2), 0)}) for k, w in enumerate(walk(swing=26, knee=40, arm=8))]
    a0 = add(stance, {'shR': (-160, 0, -40), 'shL': (-150, 0, 40), 'elR': (-30, 0, 0), 'elL': (-30, 0, 0), 'spine': (-10, 0, 0), 'head': (-10, 0, 0)})
    a1 = add(stance, {'shR': (-60, 0, 30), 'shL': (-60, 0, -30), 'elR': (0, 0, 0), 'elL': (0, 0, 0), 'spine': (30, 0, 0), '@root': (0, -0.1, 0)})
    a2 = add(stance, {'shR': (-20, 0, 30), 'shL': (-20, 0, -30), 'spine': (34, 0, 0)})
    deaths = [add(stance, {'spine': (-20, 0, 0), 'head': (-30, 0, 0), 'shR': (-150, 0, -30), 'shL': (-150, 0, 30), 'show': ('fade',)}),
              {'@root': (0, 0, -0.3), 'hipR': (-80, 0, -10), 'knR': (150, 0, 0), 'hipL': (-80, 0, 10), 'knL': (150, 0, 0), 'spine': (30, 0, 0),
               'shR': (-150, 0, -30), 'shL': (-150, 0, 30), 'show': ('fade',)},
              {'@root': (0, 0, -0.5), 'root': (40, 0, 0), 'hipR': (-90, 0, -10), 'knR': (160, 0, 0), 'hipL': (-90, 0, 10), 'knL': (160, 0, 0),
               'spine': (40, 0, 0), 'show': ('fade',)},
              {'show': ('wisp', 'pool'), 'hide': True}, {'show': ('pool',), 'hide': True}]
    return humanoid_set(stance, walks, [a0, a1, a2], add(stance, {'spine': (-14, 0, 0), 'head': (-30, 0, 0)}), deaths)


creature('demon_shadow', 'demons', 'Shadow creature', 'Shadows', build_demon_shadow, frames_demon_shadow, 1.05, 1.42, pool=(0.03, 0.01, 0.05), blood='none',
         tags=['shadow', 'demon', 'dark', 'stalker', 'tall', 'thin'], packs=['horror'], radius=0.28, hit=8.4, stride=0.5, pain=0.3,
         attacks=[CLAW(0.28, 0.6)], stats=st(90, 20, 3.4, 85, 22), voice={'preset': 'shadow', 'pitch': 1.0}, extra={'pool_at': 'root'},
         notes='A tall, thin figure of living darkness with a violet glow at its edges and two white slits for eyes. Long reaching fingers; '
               'dissolves into smoke when killed.')


# --------------------------------------------------------------------- possessed person
def build_demon_possessed(rig):
    skin = mt('skin', (0.42, 0.36, 0.32), rough=0.6)
    vein = mt('vein', (0.05, 0.03, 0.04), rough=0.6)
    gown = mt('gown', (0.5, 0.48, 0.44), rough=0.9)
    eye = glow('eye', (1.0, 0.45, 0.05), 2.4)
    m = skin_set(skin, skin, cloth=gown, cloth2=gown, feet=skin)
    hips, spine, head = biped(rig, m, chest=(0.36, 0.21, 0.28), arm_r=0.055, leg_r=0.08, hip_w=0.09, upper=0.3, fore=0.29)
    c = cyl(spine, 0.22, 0.75, (0, 0.0, 0.06), m=gown, r2=0.19, seg=18, name='gown', axis='Z')
    c.scale = (1.0, 0.75, 1.0)
    head_human(head, skin, eye, socket=mt('socket', (0.02, 0.0, 0.0)), mouth=mt('mouth', (0.05, 0.0, 0.0)), jaw=True)
    for k in range(7):
        cyl(head, 0.025, 0.34, (-0.09 + k * 0.03, 0.06, 0.08), rot=(14, 0, 0), m=mt('hair', (0.04, 0.03, 0.025), rough=0.9), r2=0.01, seg=6, name=f'hair{k}',
            axis='Z')
    rnd = random.Random(4)
    for parent, n in ((head, 5), (rig.joints['neck'], 3), (rig.joints['shR'], 3), (rig.joints['shL'], 3)):
        for k in range(n):
            rod(parent, (rnd.uniform(-0.05, 0.05), -0.08, rnd.uniform(0.0, 0.15)), (rnd.uniform(-0.06, 0.06), -0.085, rnd.uniform(-0.1, 0.1)), 0.006, m=vein,
                name=f'vein{k}')
    rig.parts['fireball'] = orb(rig.joints['handR'], (0, -0.03, -0.12), 0.07, glow('fire', (1.0, 0.35, 0.05), 2.0), glow('fire_core', (1.0, 0.75, 0.35), 3.2),
                                name='fireball', rings=False)


def frames_demon_possessed():
    stance = {'spine': (-6, 0, 0), 'neck': (0, 0, 0), 'head': (-10, 34, 0), 'shR': (-10, 0, -40), 'shL': (-10, 0, 40), 'elR': (-10, 0, 0), 'elL': (-10, 0, 0),
              'hipR': (0, 0, -3), 'hipL': (0, 0, 3), 'knR': (4, 0, 0), 'knL': (4, 0, 0)}
    walks = [add(upper(stance), w, {'head': (-10, 34 * (1 if k < 2 else -1), 0), 'spine': (-6, 0, 10 * [1, 0, -1, 0][k])})
             for k, w in enumerate(walk(swing=14, knee=22, arm=0))]
    a0 = add(stance, {'shR': (-170, 0, -10), 'elR': (-40, 0, 0), 'head': (-30, 0, 0), 'spine': (-16, 0, 0), 'show': ('fireball',)})
    a1 = add(stance, {'shR': (-90, 0, 0), 'elR': (0, 0, 0), 'head': (10, 0, 0), 'spine': (14, 0, 0)})
    a2 = add(stance, {'shR': (-70, 0, 10), 'shL': (-70, 0, -10), 'elR': (0, 0, 0), 'elL': (0, 0, 0), 'head': (10, 0, 0), 'spine': (20, 0, 0)})
    pain = add(stance, {'spine': (-24, 0, 0), 'head': (-40, 0, 0), 'shR': (-20, 0, -60), 'shL': (-20, 0, 60)})
    return humanoid_set(stance, walks, [a0, a1, a2], pain, death_back())


creature('demon_possessed', 'demons', 'Possessed', 'Possessed', build_demon_possessed, frames_demon_possessed, 0.8, 1.0,
         tags=['possessed', 'human', 'demon', 'civilian', 'nightgown', 'fire'], packs=['horror'], radius=0.27, hit=6.4, stride=0.3, pain=0.35, keep=2,
         attacks=[fire('fire', cd=2.4, lo=1.6, t=(0.55, 0.16, 0.3), last='attack1'), melee(0.27, 0.4, [('attack2', 0.16, True), ('idle_r0', 0.3)], 0.8)],
         stats=st(70, 14, 1.6, 70, 20), voice={'preset': 'shadow', 'pitch': 1.2},
         notes='A person in a pale nightgown with black veins under grey skin, burning orange eyes and the head cocked at a wrong angle. '
               'Walks with arms spread; calls up fire in one hand.')


# --------------------------------------------------------------------- tentacles (shared)
def tentacle(rig, parent, name, at, rot, n, length, r0, r1, m, tip_m=None, suckers=None):
    """A chain of n tapering pieces on joints name0..name{n-1}; bend it by posing each joint."""
    seg = length / n
    p = parent
    for k in range(n):
        j = rig.joint(f'{name}{k}', p, at if k == 0 else (0, 0, seg), rot if k == 0 else (0, 0, 0))
        ra = r0 + (r1 - r0) * k / n
        rb = r0 + (r1 - r0) * (k + 1) / n
        cyl(j, ra, seg * 1.08, (0, 0, seg / 2), m=m if (k < n - 1 or tip_m is None) else tip_m, r2=rb, seg=10, name=f'{name}_seg{k}', axis='Z')
        if suckers is not None and k % 2 == 0:
            ball(j, ra * 0.4, (0, -ra * 0.85, seg / 2), scale=(1, 0.5, 1), m=suckers, name=f'{name}_sucker{k}')
        p = j
    return p


def curl(name, n, bend, twist=0.0, start=0):
    return {f'{name}{k}': (bend, twist, 0) for k in range(start, n)}


# --------------------------------------------------------------------- tentacled horror
def build_demon_tentacle(rig):
    flesh = mt('flesh', (0.3, 0.2, 0.22), rough=0.5)
    dark = mt('flesh_dark', (0.12, 0.06, 0.08), rough=0.55)
    under = mt('under', (0.55, 0.32, 0.3), rough=0.45)
    eye = glow('eye', (1.0, 0.9, 0.3), 2.2)
    body = rig.joint('body', rig.root, (0, 0, 0.5))
    ball(body, 0.36, (0, 0.04, 0.12), scale=(1.0, 0.95, 1.05), m=flesh, name='mass')
    ball(body, 0.26, (0, 0.12, 0.42), scale=(1.0, 0.9, 0.8), m=flesh, name='crown')
    rnd = random.Random(9)
    for k in range(9):
        d = (rnd.uniform(-1, 1), rnd.uniform(-0.2, 1), rnd.uniform(-0.3, 1))
        ball(body, rnd.uniform(0.06, 0.1), tuple(E.on_ellipsoid((0, 0.04, 0.12), (0.36, 0.34, 0.38), d)), m=dark, name=f'lump{k}')
    # A ring of eyes and a vertical maw full of teeth.
    for k in range(5):
        a = math.radians(-60 + k * 30)
        p = (math.sin(a) * 0.26, -math.cos(a) * 0.3, 0.32 + 0.04 * (k % 2))
        ball(body, 0.05, p, m=mt('eyeball', (0.75, 0.7, 0.55)), name=f'eyeball{k}')
        ball(body, 0.024, (p[0] * 1.1, p[1] * 1.12, p[2]), m=eye, name=f'pupil{k}')
    mw = rig.joint('maw', body, (0, -0.33, 0.06))
    ball(mw, 0.12, (0, 0, 0), scale=(0.6, 0.3, 1.3), m=mt('maw', (0.12, 0.0, 0.01)), name='maw')
    for k in range(6):
        z = -0.12 + k * 0.05
        for sx in (-1, 1):
            cyl(mw, 0.012, 0.05, (sx * 0.05, -0.02, z), rot=(0, sx * -80, 0), m=mt('tooth', (0.75, 0.7, 0.55)), r2=0.002, seg=5, name=f'tooth{k}{sx}', axis='Z')
    # Eight tentacles: six it stands and moves on, two long ones it whips with.
    for k in range(6):
        a = k / 6 * math.tau + math.pi / 6
        tentacle(rig, body, f'leg{k}_', (math.cos(a) * 0.26, math.sin(a) * 0.24, -0.12), (0, 128, math.degrees(a)),
                 4, 0.6, 0.09, 0.03, flesh, suckers=under)
    for side, sx in (('R', -1), ('L', 1)):
        tentacle(rig, body, f'arm{side}', (sx * 0.3, -0.12, 0.3), (-20, sx * 50, 0), 6, 1.0, 0.07, 0.015, flesh, suckers=under)
    rig.parts['spit'] = orb(mw, (0, -0.12, 0.0), 0.08, glow('bile', (0.6, 1.0, 0.15), 1.4), glow('bile_c', (0.85, 1.0, 0.5), 2.4), name='spit', rings=False)


def frames_demon_tentacle():
    def legs(k, droop=0):
        p = {}
        for i in range(6):
            ph = math.sin((k + i) * math.pi / 2)
            p.update({f'leg{i}_0': (0, 0, 0), f'leg{i}_1': (0, 0, 0)})
            for s in range(1, 4):  # each leg's own Y bends its tip down towards the floor
                p[f'leg{i}_{s}'] = (0, (14 + 8 * ph + droop) * (1 if s > 1 else 0.5), 0)
        return p
    def arms(bR, bL, tR=0, tL=0):
        return {**curl('armR', 6, bR, tR, 1), **curl('armL', 6, bL, tL, 1)}
    stance = add(legs(0), arms(14, 14))
    walks = [add(legs(k), arms(14 + 6 * math.sin(k * math.pi / 2), 14 - 6 * math.sin(k * math.pi / 2)), {'body': (0, 0, 6 * math.sin(k * math.pi / 2)),
             '@body': (0, 0, 0.02 * (k % 2))}) for k in range(4)]
    a0 = add(legs(0), {'armR0': (-60, 0, 0), 'armL0': (-50, 0, 0)}, arms(-16, -14), {'body': (-8, 0, 0)})
    a1 = add(legs(0), {'armR0': (40, 0, 0), 'armL0': (36, 0, 0)}, arms(10, 12), {'body': (10, 0, 0)})
    a2 = add(legs(0), {'armR0': (60, 0, 0), 'armL0': (56, 0, 0)}, arms(20, 22), {'body': (12, 0, 0)})
    sp0 = add(stance, {'body': (-14, 0, 0), 'maw': (0, 0, 0)})
    sp1 = add(stance, {'body': (12, 0, 0), 'show': ('spit',)})
    pain = add(legs(0, 10), arms(30, 30), {'body': (-10, 0, 10)})
    deaths = [add(legs(0, 10), arms(40, 40), {'body': (-16, 0, 0)}), add(legs(0, 30), arms(50, 50), {'@body': (0, 0, -0.15), 'body': (10, 0, 0)}),
              add(legs(0, 40), arms(60, 70), {'@body': (0, 0, -0.3), 'body': (20, 10, 0)}),
              add(legs(0, 50), arms(70, 80), {'@body': (0, 0, -0.38), 'body': (24, 12, 0), 'show': ('pool',)})]
    deaths.append(add(deaths[3], {}))
    return humanoid_set(stance, walks, [a0, a1, a2, sp0, sp1], pain, deaths)


creature('demon_tentacle', 'demons', 'Tentacled horror', 'Eldritch horrors', build_demon_tentacle, frames_demon_tentacle, 0.95, 1.7, pool=ICHOR, blood='ichor',
         tags=['tentacles', 'eldritch', 'horror', 'eyes', 'maw', 'demon'], packs=['horror'], radius=0.5, hit=7.6, stride=0.3, pain=0.15,
         attacks=[melee(0.5, 0.8, [('attack0', 0.4), ('attack1', 0.14, True), ('attack2', 0.3)], 1.0),
                  shoot('fireball', [('attack3', 0.5), ('attack4', 0.16, True), ('attack4', 0.25)], lo=2.0, cooldown=2.6, missile='bolt')],
         stats=st(350, 24, 1.3, 70, 20), voice={'preset': 'eldritch', 'pitch': 1.0}, icon='idle_r0', extra={'pool_at': 'body', 'pool_scale': 1.6},
         notes='A lumpy mass of flesh on six tentacles, with a row of yellow eyes over an upright toothed maw and two long whipping tentacles. '
               'Lashes out, or spits bile.')


# ===================================================================== ALIENS

def alien_head(rig, head, skin, dark, eye, r=0.1, crest=None, eyes3=True):
    """A long head swept back into a crest, a small mouth, three eyes in a row."""
    ball(head, r, (0, 0.02, 0.1), scale=(0.85, 1.25, 0.95), m=skin, name='skull')
    if crest is not None:
        prism(head, [(-0.02, 0.1), (0.24, 0.32), (0.2, 0.2), (0.12, 0.06)], 0.05, m=crest, name='crest')
    box(head, (r * 0.9, r * 0.7, r * 0.4), (0, -r * 0.75, 0.02), m=dark, bev=0.015, name='mouthplate')
    xs = (-0.045, 0.0, 0.045) if eyes3 else (-0.04, 0.04)
    for k, x in enumerate(xs):
        ball(head, r * 0.16, (x, -r * 1.12 + abs(x) * 0.5, 0.12 + (0.015 if x == 0 else 0)), scale=(1.3, 0.7, 0.8), m=eye, name=f'eye{k}')


# --------------------------------------------------------------------- alien trooper
def build_alien_trooper(rig):
    skin = mt('skin', (0.3, 0.38, 0.42), rough=0.5)
    dark = mt('dark', (0.1, 0.13, 0.16), rough=0.6)
    shell = mt('shell', (0.42, 0.26, 0.12), 0.3, 0.4)
    eye = glow('eye', (1.0, 0.85, 0.2), 2.2)
    energy = glow('energy', (0.4, 1.0, 0.5), 2.0)
    m = {'legs': dark, 'torso': shell, 'skin': skin, 'arm': skin, 'forearm': skin, 'hand': dark, 'shin': skin, 'feet': dark}
    hips, spine, head = biped(rig, m, chest=(0.36, 0.22, 0.32), arm_r=0.05, leg_r=0.07, hip_w=0.09, upper=0.33, fore=0.33, thigh=0.42, shin=0.46,
                              torso=1.05, digi=True, hands='claw', feet='claw')
    for k in range(4):
        box(spine, (0.3 - k * 0.03, 0.24, 0.05), (0, 0.0, 0.2 + k * 0.08), m=shell if k % 2 == 0 else dark, bev=0.02, name=f'segment{k}')
    for side, sx in (('R', -1), ('L', 1)):
        ball(rig.joints['sh' + side], 0.09, (sx * 0.02, 0, 0.02), scale=(1.2, 1.1, 0.8), m=shell, name='pad' + side)
    alien_head(rig, head, skin, dark, eye, crest=shell)
    # A bulbous rifle grown from shell, with a green energy cell.
    gun = rig.joint('gun', rig.joints['handR'], (0, 0, -0.06), (90, 0, 0))
    ball(gun, 0.08, (0, -0.02, 0.0), scale=(0.9, 1.6, 0.9), m=shell, name='gun_body')
    cyl(gun, 0.03, 0.28, (0, -0.24, 0.0), m=dark, seg=10, name='gun_barrel')
    ball(gun, 0.045, (0, 0.06, 0.06), m=energy, name='gun_cell')
    for k in range(3):
        torus(gun, 0.04, 0.008, (0, -0.15 - k * 0.07, 0.0), rot=(90, 0, 0), m=energy, seg=14, seg2=4, name=f'gun_ring{k}')
    rig.parts['flash'] = E.energy_flash(gun, (0, -0.42, 0.0), 0.2, rot=(0, 0, 180))


def frames_alien_trooper():
    stance = {'spine': (8, 0, 0), 'head': (-4, 0, 0), 'shR': (-40, 0, -10), 'elR': (-50, 0, 0), 'gun': (40, 0, 0), 'shL': (-10, 0, 14), 'elL': (-30, 0, 0)}
    walks = [add(upper(stance), w) for w in walk(swing=24, knee=34, arm=14)]
    aim = {**stance, 'shR': (-88, 0, 6), 'elR': (-4, 0, 0), 'gun': (2, 0, 0), 'shL': (-70, 0, -24), 'elL': (-40, 0, 0), 'spine': (4, -10, 0), 'head': (-4, 8, 0)}
    shot = add(aim, {'show': ('flash',)})
    pain = add(stance, {'spine': (-20, 0, 0), 'head': (-25, 0, 0), 'shL': (20, 0, 30)})
    return humanoid_set(stance, walks, [aim, shot], pain, death_fall(side=-1, extra={'gun': (40, 0, 0)}))


creature('alien_trooper', 'aliens', 'Alien trooper', 'Alien soldiers', build_alien_trooper, frames_alien_trooper, 0.92, 1.15, pool=GREEN, blood='ichor',
         tags=['alien', 'soldier', 'infantry', 'energy rifle', 'armored'], packs=['scifi'], radius=0.28, hit=7.4, stride=0.42, pain=0.35, keep=4,
         attacks=[shoot('fireball', [('attack0', 0.45), ('attack1', 0.12, True), ('attack0', 0.14), ('attack1', 0.12, True), ('attack0', 0.3)], lo=0,
                        cooldown=2.0, missile='bolt')],
         stats=st(90, 12, 2.2, 60, 26), voice={'preset': 'alien', 'pitch': 1.0},
         notes='A tall blue-grey alien in rust-brown shell armour, its long head swept back into a crest, three yellow eyes, on backward-bent legs. '
               'Fires pairs of green energy bolts from a grown rifle.')


# --------------------------------------------------------------------- alien brute
def build_alien_brute(rig):
    skin = mt('skin', (0.22, 0.28, 0.3), rough=0.5)
    dark = mt('dark', (0.08, 0.1, 0.12), rough=0.6)
    shell = mt('shell', (0.4, 0.24, 0.1), 0.3, 0.4)
    eye = glow('eye', (1.0, 0.85, 0.2), 2.2)
    m = {'legs': skin, 'torso': skin, 'skin': skin, 'arm': skin, 'forearm': shell, 'hand': dark, 'shin': shell, 'feet': dark, 'claw': shell}
    hips, spine, head = biped(rig, m, chest=(0.62, 0.38, 0.42), arm_r=0.12, leg_r=0.13, hip_w=0.13, upper=0.38, fore=0.4, thigh=0.4, shin=0.44,
                              digi=True, hands='claw', feet='claw')
    for k in range(4):
        box(spine, (0.5 - k * 0.06, 0.12, 0.1), (0, 0.18, 0.3 + k * 0.09), rot=(-15, 0, 0), m=shell, bev=0.03, name=f'back_plate{k}')
    for side, sx in (('R', -1), ('L', 1)):
        ball(rig.joints['sh' + side], 0.17, (sx * 0.03, 0, 0.04), scale=(1.2, 1.1, 0.9), m=shell, name='pad' + side)
        spikes(rig.joints['el' + side], shell, [(sx * 0.08, 0.06, -0.1), (sx * 0.08, 0.06, -0.22)], r=0.03, h=0.12, tilt=(0, sx * 70, 0), name='elbow_spike' + side)
        ball(rig.joints['el' + side], 0.14, (0, 0, -0.26), scale=(1.0, 1.0, 1.4), m=shell, name='forearm_plate' + side)
    alien_head(rig, head, skin, dark, eye, r=0.11, crest=shell)
    box(head, (0.2, 0.06, 0.1), (0, -0.05, 0.2), m=shell, bev=0.02, name='brow_plate')


def frames_alien_brute():
    stance = {'spine': (16, 0, 0), 'head': (-12, 0, 0), 'shR': (-14, 0, -20), 'shL': (-14, 0, 20), 'elR': (-30, 0, 0), 'elL': (-30, 0, 0)}
    walks = [add(upper(stance), w, {'spine': (16, 0, 8 * (1 if k < 2 else -1))}) for k, w in enumerate(walk(swing=20, knee=30, arm=16))]
    wind = add(stance, {'shR': (-170, 0, -20), 'shL': (-60, 0, 30), 'elR': (-40, 0, 0), 'spine': (-6, 20, 0)})
    hit = add(stance, {'shR': (-60, 0, 30), 'elR': (0, 0, 0), 'spine': (26, -20, 0)})
    follow = add(stance, {'shR': (-20, 0, 40), 'spine': (30, -24, 0)})
    roar = add(stance, {'spine': (-14, 0, 0), 'head': (-30, 0, 0), 'shR': (-30, 0, -60), 'shL': (-30, 0, 60), 'elR': (-80, 0, 0), 'elL': (-80, 0, 0)})
    charge = add(stance, {'spine': (40, 0, 0), 'head': (10, 0, 0), 'shR': (-30, 0, -10), 'shL': (-30, 0, 10), 'hipR': (-50, 0, 0), 'knR': (50, 0, 0)})
    return humanoid_set(stance, walks, [wind, hit, follow, roar, charge], add(stance, {'spine': (-16, 0, 0), 'head': (-30, 0, 0)}), death_fall(side=1))


creature('alien_brute', 'aliens', 'Alien brute', 'Alien beasts', build_alien_brute, frames_alien_brute, 1.1, 1.55, pool=GREEN, blood='ichor',
         tags=['alien', 'brute', 'big', 'armored', 'charger'], packs=['scifi'], radius=0.46, hit=8.8, stride=0.5, pain=0.1,
         attacks=[swipe(0.46, 0.65, 1.1, t=(0.45, 0.16, 0.35)), leap([('attack3', 0.5), ('attack4', 0.4, True), ('attack2', 0.3)], lo=2.5, hi=6.0, cooldown=3.0)],
         stats=st(420, 30, 2.2, 75, 20), voice={'preset': 'alien-brute', 'pitch': 1.0}, extra={'pool_scale': 1.5},
         notes='A huge armoured alien with shell plates down its back, spiked forearms and a crested head. Roars and charges, then swings.')


# --------------------------------------------------------------------- alien crawler (six legs, flat)
CRAWL_T = leg_table(3, [(0.1, -0.16, 0.0), (0.12, 0.0, 0.0), (0.1, 0.16, 0.0)], [(0.36, -0.36), (0.42, 0.0), (0.36, 0.38)])


def build_alien_crawler(rig):
    skin = mt('skin', (0.25, 0.3, 0.22), rough=0.5)
    shell = mt('shell', (0.2, 0.12, 0.06), 0.2, 0.4)
    dark = mt('dark', (0.06, 0.07, 0.05), rough=0.6)
    eye = glow('eye', (1.0, 0.85, 0.2), 2.2)
    body = rig.joint('body', rig.root, (0, 0, 0.2))
    for k in range(4):
        ball(body, 0.13 - k * 0.01, (0, -0.18 + k * 0.13, 0.0), scale=(1.15, 0.8, 0.55), m=skin, name=f'seg{k}')
        box(body, (0.26 - k * 0.03, 0.12, 0.04), (0, -0.18 + k * 0.13, 0.065), rot=(-8, 0, 0), m=shell, bev=0.015, name=f'plate{k}')
    head = rig.joint('head', body, (0, -0.3, 0.02))
    ball(head, 0.09, (0, -0.07, 0.0), scale=(1.0, 1.4, 0.6), m=shell, name='headplate')
    for k, x in enumerate((-0.04, 0.0, 0.04)):
        ball(head, 0.016, (x, -0.18, 0.035), m=eye, name=f'eye{k}')
    for side, sx in (('R', -1), ('L', 1)):
        jw = rig.joint('mand' + side, head, (sx * 0.05, -0.17, -0.02))
        rod(jw, (0, 0, 0), (sx * 0.03, -0.1, 0.0), 0.016, m=dark, r2=0.005, name='mand' + side)
    t = rig.joint('tail0', body, (0, 0.24, 0.0), (90, 0, 0))
    limb(t, 0.3, 0.05, 0.015, skin, 'tail')
    arthro_legs(rig, body, CRAWL_T, 0.24, 0.3, 0.028, skin, shell, tip_m=dark)


def frames_alien_crawler():
    t = CRAWL_T
    a0 = {'body': (-14, 0, 0), '@body': (0, 0.06, 0.04), 'head': (-20, 0, 0), 'mandR': (0, 0, 30), 'mandL': (0, 0, -30), 'ik': legs_reach(t, feet_at(t, spread=1.05))}
    a1 = {'body': (6, 0, 0), '@body': (0, -0.14, -0.02), 'head': (10, 0, 0), 'mandR': (0, 0, -10), 'mandL': (0, 0, 10), 'ik': legs_reach(t, feet_at(t, spread=1.1))}
    pain = {'body': (8, 0, 10), 'head': (-20, 0, 0), 'ik': legs_reach(t, feet_at(t, spread=1.12))}
    deaths = bug_death(t, extra={0: {'head': (-30, 0, 0)}, 3: {'head': (20, 0, 0)}, 4: {'head': (25, 0, 0)}}, fan=(-40, 0, 40))
    return bug_frames(t, {'tail0': (-6, 0, 0)}, lambda k: {'head': (0, 0, 6 * (1 if k < 2 else -1)), 'tail0': (0, 0, 10 * (1 if k < 2 else -1))},
                      [a0, a1, a1], pain, deaths, stride=0.22, lift=0.08)


creature('alien_crawler', 'aliens', 'Alien crawler', 'Alien crawlers', build_alien_crawler, frames_alien_crawler, 0.28, 1.22, pool=GREEN, blood='ichor',
         tags=['alien', 'crawler', 'six legs', 'ambusher', 'low'], packs=['scifi', 'horror'], radius=0.3, hit=2.4, stride=0.25, pain=0.4,
         attacks=[melee(0.3, 0.35, [('attack0', 0.22), ('attack1', 0.12, True), ('attack2', 0.2)], 0.6), pounce(hi=3.5, cd=1.4, lo=1.2, t=(0.3, 0.4, 0.25))],
         stats=st(40, 11, 4.4, 90, 16), voice={'preset': 'xeno', 'pitch': 1.2}, extra={'pool_at': 'body'},
         notes='A flat, six-legged alien with shell plates on a segmented back, a wedge head with three eyes and hooked mandibles. Fast and low; lunges.')


# --------------------------------------------------------------------- parasite (leaping leech-worm)
def build_alien_parasite(rig):
    skin = mt('skin', (0.55, 0.42, 0.36), rough=0.35)
    rings = mt('rings', (0.32, 0.2, 0.2), rough=0.4)
    maw = mt('maw', (0.35, 0.03, 0.05), rough=0.3)
    tooth = mt('tooth', (0.8, 0.75, 0.6))
    body = rig.joint('body', rig.root, (0, 0, 0.1))
    tentacle(rig, body, 'seg', (0, -0.05, 0), (-90, 0, 0), 5, 0.42, 0.085, 0.03, skin, suckers=rings)
    front = rig.joint('front', body, (0, -0.05, 0))
    cyl(front, 0.09, 0.08, (0, -0.04, 0), m=skin, r2=0.1, seg=14, name='lip')
    cyl(front, 0.065, 0.02, (0, -0.085, 0), m=maw, seg=14, name='maw')
    for k in range(8):
        a = k / 8 * math.tau
        cyl(front, 0.008, 0.035, (math.cos(a) * 0.055, -0.09, math.sin(a) * 0.055), rot=(90, 0, 0), m=tooth, r2=0.002, seg=5, name=f'tooth{k}')
    for k in range(4):  # little hooked legs under the front
        for sx in (-1, 1):
            rod(body, (sx * 0.05, 0.03 + k * 0.06, -0.04), (sx * 0.1, 0.03 + k * 0.06, -0.09), 0.008, m=rings, r2=0.003, name=f'hook{k}{sx}')


def frames_alien_parasite():
    def wave(k, amp=12):
        return {f'seg{i}': (0, amp * math.sin(k * math.pi / 2 + i), 0) for i in range(5)}
    stance = {**wave(0, 6), 'front': (-10, 0, 0)}
    walks = [add(wave(k), {'front': (-8, 0, 6 * math.sin(k * math.pi / 2)), '@body': (0, 0, 0.01 * (k % 2))}) for k in range(4)]
    a0 = add(curl('seg', 5, 12), {'front': (-30, 0, 0), '@body': (0, 0.04, 0)})
    a1 = add(curl('seg', 5, -4), {'front': (10, 0, 0), '@body': (0, -0.1, 0.25), 'body': (-20, 0, 0)})
    a2 = add(wave(1), {'front': (0, 0, 0)})
    pain = add(curl('seg', 5, 14, 8), {'front': (-30, 0, 0)})
    deaths = [add(curl('seg', 5, 20, 10), {'front': (-40, 0, 0)}), add(curl('seg', 5, 15, 20), {'body': (0, 60, 0)}),
              add(curl('seg', 5, 4, 14), {'body': (0, 150, 0)}), add(curl('seg', 5, 0, 20), {'body': (0, 180, 0), 'show': ('pool',)})]  # on its back, the tail curled sideways along the floor
    deaths.append(add(deaths[3], {}))
    deaths = [add(d, {'root': (0, 0, yaw)}) for d, yaw in zip(deaths, (0, 30, 65, 80, 80))]  # rolls round to lie across the picture (the last frames are seen from above)
    return humanoid_set(stance, walks, [a0, a1, a2], pain, deaths)


creature('alien_parasite', 'aliens', 'Alien parasite', 'Parasites', build_alien_parasite, frames_alien_parasite, 0.18, 0.75, pool=GREEN, blood='ichor',
         tags=['alien', 'parasite', 'worm', 'leech', 'small', 'leaper'], packs=['scifi', 'horror'], radius=0.18, hit=1.6, stride=0.2, pain=0.5,
         attacks=[leap([('attack0', 0.3), ('attack1', 0.35, True), ('attack2', 0.25)], lo=0, hi=3.0, cooldown=1.0)], stats=st(14, 7, 3.6, 95, 12),
         voice={'preset': 'parasite', 'pitch': 1.0}, icon='idle_r2', extra={'pool_at': 'body', 'pool_scale': 0.6},
         notes='A pale, ringed leech-worm the length of a forearm, with a round mouth full of teeth. Wriggles close, then springs at your face.')


# --------------------------------------------------------------------- acid spitter (four legs, a sac on its back)
SPIT_P = dict(s=1.0, h=0.5, cy=-0.18, ry=0.2, chest=(0.17, 0.2, 0.17), mid=(0.15, 0.2, 0.14), rump=(0.17, 0.18, 0.16),
              front=(0.2, 0.2, 0.08), hind=(0.22, 0.2, 0.12), leg_r=(0.05, 0.06), paws={'F': (0.18, -0.28), 'H': (0.18, 0.34)}, paw_z=0.04, stride=0.24)


def build_alien_spitter(rig):
    P = SPIT_P
    skin = mt('skin', (0.26, 0.3, 0.2), rough=0.5)
    dark = mt('dark', (0.1, 0.12, 0.08), rough=0.6)
    sac_m = glow('sac', (0.55, 1.0, 0.12), 0.7, base=(0.35, 0.55, 0.08))
    eye = glow('eye', (1.0, 0.85, 0.2), 2.2)
    body, chest, rump, neck, head = quad_body(rig, P, skin, dark)
    sac = rig.joint('sac', body, (0, 0.06, 0.16))
    ball(sac, 0.2, (0, 0, 0.08), scale=(1.0, 1.2, 0.85), m=sac_m, name='sac')
    for k in range(5):
        torus(sac, 0.17 + 0.02 * math.sin(k), 0.01, (0, -0.16 + k * 0.08, 0.08), rot=(90, 0, 0), m=dark, seg=16, seg2=4, name=f'vein{k}').scale = (1.1, 1, 0.85)
    ball(head, 0.07, (0, -0.06, 0.0), scale=(1.0, 1.2, 0.8), m=skin, name='skull')
    cyl(head, 0.04, 0.14, (0, -0.16, -0.01), rot=(0, 0, 0), m=dark, r2=0.05, seg=10, name='spout')
    for k, x in enumerate((-0.035, 0.0, 0.035)):
        ball(head, 0.013, (x, -0.11, 0.05), m=eye, name=f'eye{k}')
    quad_tail(rig, P, skin, n=2, length=0.12, r=0.03, up=30)
    rig.parts['spit'] = orb(head, (0, -0.28, -0.01), 0.07, glow('acid', (0.5, 1.0, 0.1), 1.3), glow('acid_c', (0.8, 1.0, 0.45), 2.2), name='spit', rings=False)


def frames_alien_spitter():
    P = SPIT_P
    stance = {'neck': (0, 0, 0), 'head': (6, 0, 0)}
    pw = quad_paws(P)
    s0 = add(stance, pw, {'neck': (-30, 0, 0), 'head': (-20, 0, 0), 'sac': (0, 0, 0), 'body': (-6, 0, 0)})
    s1 = add(stance, pw, {'neck': (10, 0, 0), 'head': (10, 0, 0), 'body': (6, 0, 0), 'show': ('spit',)})
    bite0 = add(stance, pw, {'neck': (-10, 0, 0), 'head': (-14, 0, 0)})
    pain = add(stance, pw, {'neck': (-30, 0, 10), 'head': (-20, 0, 0)})
    return quad_frames(P, stance, 'walk', [s0, s1, bite0], pain, walk_extra=lambda k: {'sac': (0, 0, 4 * (1 if k < 2 else -1))})


creature('alien_spitter', 'aliens', 'Acid spitter', 'Alien beasts', build_alien_spitter, frames_alien_spitter, 0.6, 1.2, pool=GREEN, blood='ichor',
         tags=['alien', 'spitter', 'acid', 'ranged', 'sac'], packs=['scifi', 'horror'], radius=0.34, hit=4.8, stride=0.26, pain=0.35, keep=4,
         attacks=[shoot('fireball', [('attack0', 0.55), ('attack1', 0.16, True), ('attack1', 0.25)], lo=1.5, cooldown=2.2, missile='bolt')],
         stats=st(70, 14, 1.8, 60, 22), burst={'damage': 1.2, 'radius': 1.6}, voice={'preset': 'xeno', 'pitch': 1.0}, icon='idle_r1', extra={'pool_at': 'body'},
         notes='A four-legged alien carrying a great glowing acid sac on its back; it rears and spits acid through a tube mouth. The sac bursts when it dies.')


# --------------------------------------------------------------------- sky ray (flier)
def build_alien_flyer(rig):
    skin = mt('skin', (0.2, 0.18, 0.3), rough=0.45)
    belly = mt('belly', (0.5, 0.45, 0.55), rough=0.5)
    mem = mt('membrane', (0.16, 0.12, 0.26), rough=0.55)
    glow_m = glow('spots', (0.3, 0.9, 1.0), 1.6)
    eye = glow('eye', (1.0, 0.85, 0.2), 2.2)
    body = rig.joint('body', rig.root, (0, 0, 0.4))
    ball(body, 0.16, (0, 0.0, 0.0), scale=(1.0, 1.9, 0.75), m=skin, name='body')
    ball(body, 0.13, (0, 0.0, -0.05), scale=(0.9, 1.7, 0.55), m=belly, name='belly')
    for k in range(4):
        ball(body, 0.02, (0, -0.15 + k * 0.1, 0.112), m=glow_m, name=f'spot{k}')
    ball(body, 0.09, (0, -0.3, 0.0), scale=(1.0, 0.8, 0.6), m=skin, name='head')
    for sx in (-1, 1):
        ball(body, 0.018, (sx * 0.05, -0.37, 0.02), m=eye, name=f'eye{sx}')
        cyl(body, 0.012, 0.12, (sx * 0.03, -0.38, -0.06), rot=(30, 0, 0), m=belly, r2=0.003, seg=6, name=f'feeler{sx}', axis='Z')
    for side in ('R', 'L'):
        wing(rig, body, side, (0.1, -0.05, 0.0), 0.85, 0.45, mem, skin, 'insect')  # (kept short enough to stay inside the picture when flapping)
    tentacle(rig, body, 'tail', (0, 0.28, 0.0), (-90, 0, 0), 4, 0.5, 0.04, 0.01, skin, tip_m=glow_m)
    rig.parts['charge'] = orb(body, (0, -0.42, -0.04), 0.06, glow('zap', (0.3, 0.9, 1.0), 1.6), glow('zap_c', (0.8, 1.0, 1.0), 2.6), name='charge', rings=False)


def frames_alien_flyer():
    hover = {'body': (16, 0, 0)}  # nose down a little, so the back and its glowing spots face the camera
    tail = lambda k: curl('tail', 4, 10 * math.sin(k * math.pi / 2))
    a0 = add(hover, flap(1, up=40, down=-20), {'body': (-10, 0, 0), 'show': ('charge',)})
    a1 = add(hover, flap(2, up=40, down=-20), {'body': (12, 0, 0)})
    a2 = add(hover, flap(0, up=40, down=-20), {'body': (24, 0, 0), '@root': (0, -0.08, -0.05)})
    pain = add(hover, flap(0, up=60), {'body': (-14, 0, 16)})
    d = [add(flap(0, up=70), {'body': (-20, 20, 0)}), add(flap(2, up=40, down=-40), {'body': (30, 50, 0)}),
         add(flap(2, up=40, down=-20), {'body': (10, 80, 0)}), add({'wingL': (0, 10, 0), 'wingR': (0, -10, 0)}, {'body': (4, 6, 0), 'show': ('pool',)})]
    d.append(add(d[3], {}))
    frames = fly_frames({}, hover, [a0, a1, a2], pain, d, flap_kw=dict(up=40, down=-25, tip=(18, -14)), extra=tail)
    frames['idle'] = add(hover, flap(0, up=18, tip=(10, 0)), curl('tail', 4, 8))  # a shallow V glide, not a flat line
    return frames


creature('alien_flyer', 'aliens', 'Sky ray', 'Alien fliers', build_alien_flyer, frames_alien_flyer, 0.3, 1.45, pool=GREEN, blood='ichor', moves='fly',
         fly={'height': 6}, tags=['alien', 'flying', 'ray', 'flier', 'shock'], packs=['scifi'], radius=0.34, hit=2.8, stride=0.4, pain=0.4, keep=3,
         attacks=[fire('bolt', cd=2.2, lo=1.6, t=(0.45, 0.14, 0.25), last='attack1'), melee(0.34, 0.4, [('attack2', 0.16, True), ('idle_r0', 0.25)], 0.8)],
         stats=st(45, 10, 3.6, 70, 24), voice={'preset': 'alien', 'pitch': 1.2}, icon='idle_r1', extra={'pool_at': 'body'},
         notes='A violet, manta-shaped alien gliding on four clear wings, glowing spots down its back and a glowing tail tip. Fires shock bolts, then swoops.')


# --------------------------------------------------------------------- hive drone (floating biomech)
def build_alien_drone(rig):
    shell = mt('shell', (0.3, 0.2, 0.12), 0.3, 0.35)
    flesh = mt('flesh', (0.4, 0.3, 0.32), rough=0.4)
    eye = glow('eye', (1.0, 0.3, 0.6), 2.2)
    body = rig.joint('body', rig.root, (0, 0, 0.5))
    ball(body, 0.16, (0, 0, 0), m=flesh, name='core')
    for k in range(4):  # shell petals around the core
        e = empty(f'petal{k}', body, (0, 0, 0), (0, 0, k * 90 + 45))
        ball(e, 0.12, (0.1, 0, 0.02), scale=(0.7, 1.2, 1.1), m=shell, name=f'petal_shell{k}')
    ball(body, 0.06, (0, -0.15, 0.0), scale=(1.0, 0.5, 1.0), m=eye, name='eye')
    for k in range(4):
        a = k / 4 * math.tau + math.pi / 4
        tentacle(rig, body, f'tend{k}_', (math.cos(a) * 0.08, math.sin(a) * 0.08, -0.12), (0, 160, math.degrees(a)), 3, 0.3, 0.025, 0.008, flesh)
    rig.parts['charge'] = orb(body, (0, -0.24, 0.0), 0.06, glow('zap', (1.0, 0.3, 0.6), 1.6), glow('zap_c', (1.0, 0.8, 0.9), 2.6), name='charge', rings=False)


def frames_alien_drone():
    def tend(k):
        return {f'tend{i}_{s}': (0, 10 * math.sin(k * math.pi / 2 + i), 0) for i in range(4) for s in range(1, 3)}
    frames = {'idle': tend(0)}
    for k in range(4):
        frames[f'walk{k}'] = add(tend(k), {'@root': (0, 0, 0.02 * [0, 1, 2, 1][k]), 'body': (6, 0, 0)})
    frames['attack0'] = add(tend(1), {'body': (-8, 0, 0), 'show': ('charge',)})
    frames['attack1'] = add(tend(2), {'body': (8, 0, 0)})
    frames['pain'] = add(tend(3), {'body': (-16, 0, 20)})
    frames['death0'] = add(tend(0), {'body': (-30, 20, 30)})
    frames['death1'] = add(tend(2), {'body': (40, 60, 60)})
    frames['death2'] = add(tend(1), {'body': (70, 80, 80)})
    frames['death3'] = add(tend(0), {'body': (80, 90, 90), 'show': ('pool',)})
    frames['death4'] = add(frames['death3'], {})
    return frames


creature('alien_drone', 'aliens', 'Hive drone', 'Alien fliers', build_alien_drone, frames_alien_drone, 0.55, 1.12, pool=GREEN, blood='ichor', moves='fly',
         fly={'height': 5}, tags=['alien', 'drone', 'flying', 'hive', 'biomech'], packs=['scifi', 'horror'], radius=0.26, hit=4.4, stride=0.3, pain=0.3, keep=3,
         attacks=[fire('bolt', cd=2.0, lo=1.0, t=(0.45, 0.14, 0.2), last='attack1')], stats=st(40, 9, 3.0, 65, 22), voice={'preset': 'xeno', 'pitch': 1.4},
         extra={'pool_at': 'body'}, notes='A floating pod of flesh in four shell petals, with one pink eye and dangling tendrils. Drifts about and fires pink bolts.')


# ===================================================================== MUTANTS AND EXPERIMENTS

def lumps(parent, m, centre, radii, n, size=(0.03, 0.06), seed=1, back_only=False):
    rnd = random.Random(seed)
    for k in range(n):
        d = (rnd.uniform(-1, 1), rnd.uniform(-0.2 if back_only else -1, 1), rnd.uniform(-1, 1))
        ball(parent, rnd.uniform(*size), tuple(E.on_ellipsoid(centre, radii, d)), m=m, name=f'lump{seed}_{k}')


# --------------------------------------------------------------------- mutated human and radioactive mutant
def make_mutant(kind):
    rad = kind == 'radioactive'

    def build(rig):
        skin = mt('skin', (0.48, 0.36, 0.32) if not rad else (0.32, 0.36, 0.26), rough=0.55)
        dark = mt('skin_dark', (0.25, 0.15, 0.13) if not rad else (0.12, 0.16, 0.08), rough=0.6)
        boil = mt('boil', (0.6, 0.35, 0.3), rough=0.35) if not rad else glow('boil', (0.5, 1.0, 0.15), 1.3, base=(0.3, 0.6, 0.05))
        pants = mt('pants', (0.2, 0.22, 0.26) if not rad else (0.36, 0.3, 0.12), rough=0.9)
        eye = glow('eye', (1.0, 0.85, 0.3) if not rad else (0.5, 1.0, 0.2), 2.0)
        m = skin_set(skin, dark, cloth=skin, cloth2=pants, feet=dark)
        m['torso'] = skin
        hips, spine, head = biped(rig, m, chest=(0.4, 0.24, 0.3), arm_r=0.065, leg_r=0.09, hip_w=0.095, upper=0.31, fore=0.3, hands='claw')
        lumps(spine, boil, (0, 0, 0.36), (0.2, 0.12, 0.16), 9, seed=3)
        lumps(head, boil, (0, 0, 0.1), (0.1, 0.1, 0.11), 3, size=(0.02, 0.04), seed=5)
        head_human(head, skin, eye, socket=mt('socket', (0.05, 0.02, 0.02)), mouth=mt('mouth', (0.1, 0.02, 0.02)), jaw=True)
        ball(head, 0.06, (0.05, -0.07, 0.14), scale=(1.0, 0.8, 1.0), m=dark, name='swollen_eye')
        # A third arm grown out of the left side of the ribs.
        x = rig.joint('xsh', spine, (0.17, -0.02, 0.24), (0, 0, 30))
        limb(x, 0.26, 0.05, 0.04, skin, 'xupper')
        xe = rig.joint('xel', x, (0, 0, -0.26), (-40, 0, 0))
        limb(xe, 0.24, 0.04, 0.03, skin, 'xfore')
        for k, xx in enumerate((-0.015, 0.0, 0.015)):
            cyl(xe, 0.01, 0.08, (xx, -0.01, -0.28), rot=(14, 0, 0), m=dark, r2=0.003, seg=6, name=f'xclaw{k}', axis='Z')
        if rad:
            box(spine, (0.42, 0.26, 0.4), (0, -0.01, 0.2), m=mt('apron', (0.25, 0.26, 0.22), 0.3, 0.6), bev=0.03, name='apron')
            for k in range(3):
                a = k / 3 * math.tau - math.pi / 2
                prism(spine, [(0.0, 0.0), (math.cos(a - 0.5) * 0.08, math.sin(a - 0.5) * 0.08), (math.cos(a + 0.5) * 0.08, math.sin(a + 0.5) * 0.08)], 0.01,
                      loc=(0, -0.14, 0.3), rot=(0, 0, 90), m=mt('sign', (0.8, 0.65, 0.05)), name=f'trefoil{k}')
            rig.parts['glowup'] = burst_cloud(spine, (0, -0.1, 0.3), 0.35, [boil], n=10, seed=2, name='glowup')
        elif kind == 'scientist':  # the lab coat split open by the swelling, one sleeve torn away, glasses still on
            coat = mt('coat', (0.6, 0.6, 0.57), rough=0.85)
            gore = mt('gore', (0.3, 0.03, 0.02), rough=0.4)
            box(spine, (0.46, 0.05, 0.66), (0, 0.13, 0.26), m=coat, bev=0.02, name='coat_back')
            for sx in (-1, 1):
                box(spine, (0.06, 0.27, 0.66), (sx * 0.215, 0.0, 0.26), m=coat, bev=0.02, name=f'coat_side{sx}')
                box(spine, (0.07, 0.03, 0.6), (sx * 0.17, -0.135, 0.28), rot=(0, 0, sx * 12), m=coat, bev=0.01, name=f'coat_flap{sx}')
            c = cyl(spine, 0.24, 0.42, (0, 0.01, -0.12), m=coat, r2=0.28, seg=16, name='coat_skirt', axis='Z')
            c.scale = (1.0, 0.75, 1.0)
            cyl(rig.joints['shR'], 0.075, 0.4, (0, 0, -0.18), m=coat, seg=12, name='coat_sleeveR', axis='Z')
            for k, (x, y, z) in enumerate(((0.17, -0.155, 0.32), (-0.17, -0.155, 0.12), (0.1, -0.205, -0.2))):
                box(spine, (0.07, 0.012, 0.08), (x, y, z), m=gore, bev=0.004, name=f'coat_blood{k}')
            for sx in (-1, 1):
                torus(head, 0.024, 0.004, (sx * 0.04, -0.106, 0.12), rot=(90, 0, 0), m=mt('specs', (0.05, 0.05, 0.05), 0.6, 0.3), seg=12, seg2=4, name=f'glasses{sx}')
        else:
            box(spine, (0.4, 0.24, 0.12), (0, 0, 0.04), m=mt('shirt', (0.3, 0.27, 0.22), rough=0.9), bev=0.02, name='torn_shirt')

    def frames():
        stance = {'spine': (14, 0, 6), 'head': (-6, 20, 0), 'shR': (-20, 0, -14), 'shL': (-14, 0, 14), 'elR': (-40, 0, 0), 'elL': (-30, 0, 0),
                  'xsh': (-30, 0, 0), 'xel': (-20, 0, 0), 'hipR': (-6, 0, -6), 'hipL': (-2, 0, 6), 'knR': (14, 0, 0), 'knL': (10, 0, 0)}
        walks = [add(upper(stance), w, {'xsh': (-30 + 20 * math.sin(k * math.pi / 2), 0, 0)}) for k, w in enumerate(walk(swing=20, knee=36, arm=20, lean=0))]
        a0 = add(stance, {'shR': (-160, 0, -20), 'xsh': (-100, 0, 0), 'xel': (-60, 0, 0), 'spine': (-4, 14, 0)})
        a1 = add(stance, {'shR': (-60, 0, 20), 'xsh': (-80, 0, 0), 'xel': (0, 0, 0), 'spine': (24, -14, 0)})
        a2 = add(stance, {'shR': (-20, 0, 20), 'xsh': (-40, 0, 0), 'spine': (26, -10, 0)})
        extra = []
        if rad:
            extra = [add(stance, {'spine': (-16, 0, 0), 'head': (-30, 0, 0), 'shR': (-40, 0, -60), 'shL': (-40, 0, 60), 'show': ('glowup',)})]
        pain = add(stance, {'spine': (-14, 0, 0), 'head': (-30, 0, 0), 'shR': (20, 0, -30)})
        return humanoid_set(stance, walks, [a0, a1, a2, *extra], pain, death_fall(side=1, extra={'xsh': (-20, 0, 20)}))
    return build, frames


b, f = make_mutant('human')
creature('mutant_human', 'mutants', 'Mutated human', 'Mutated humans', b, f, 0.8, 1.05, tags=['mutant', 'human', 'mutated', 'extra arm', 'boils'],
         packs=['horror', 'scifi', 'survival'], radius=0.3, hit=6.4, stride=0.36, pain=0.35, attacks=[CLAW(0.3, 0.6)], stats=st(75, 15, 2.2, 75, 16),
         voice={'preset': 'mutant', 'pitch': 1.0}, notes='A person bent and swollen by mutation, boils across the chest, one eye swollen shut and a third arm '
                                                         'growing from the ribs. Claws with all three.')
b, f = make_mutant('radioactive')
creature('mutant_radioactive', 'mutants', 'Radioactive mutant', 'Mutated humans', b, f, 0.8, 1.05, pool=GREEN, blood='ichor',
         tags=['mutant', 'radioactive', 'toxic', 'glowing', 'nuclear'], packs=['scifi', 'survival', 'military'], radius=0.3, hit=6.4, stride=0.36, pain=0.3,
         attacks=[CLAW(0.3, 0.6), shoot('fireball', [('attack3', 0.5), ('attack3', 0.16, True), ('attack2', 0.25)], lo=1.5, cooldown=2.8, missile='bolt')],
         burst={'damage': 1.5, 'radius': 2.0}, stats=st(85, 15, 2.0, 75, 18), voice={'preset': 'mutant', 'pitch': 0.95},
         notes='A grey-green mutant in a torn lead apron, glowing green sores all over. Claws, flares out a burst of radiation, and bursts when killed.')


# --------------------------------------------------------------------- failed experiment
def build_mutant_experiment(rig):
    skin = mt('skin', (0.55, 0.47, 0.44), rough=0.5)
    dark = mt('skin_dark', (0.3, 0.2, 0.2), rough=0.6)
    gown = mt('gown', (0.32, 0.45, 0.48), rough=0.9)
    strap = mt('strap', (0.12, 0.1, 0.08), rough=0.7)
    steel = mt('steel', (0.5, 0.5, 0.52), 0.9, 0.3)
    eye = glow('eye', (0.9, 0.9, 0.7), 1.6)
    m = skin_set(skin, dark, cloth=gown, cloth2=skin, feet=skin)
    hips, spine, head = biped(rig, m, chest=(0.36, 0.21, 0.28), arm_r=0.055, leg_r=0.075, hip_w=0.085, upper=0.3, fore=0.29, hands='claw')
    c = cyl(spine, 0.22, 0.8, (0, 0.01, 0.12), m=gown, r2=0.2, seg=18, name='gown', axis='Z')
    c.scale = (1.0, 0.75, 1.0)
    # An over-grown, lopsided head with a stapled scalp line.
    ball(head, 0.14, (0.03, 0.02, 0.14), scale=(1.1, 1.0, 1.05), m=skin, name='cranium')
    ball(head, 0.09, (-0.06, -0.05, 0.08), m=skin, name='face')
    eyes(head, eye, y=-0.13, z=0.1, dx=0.035, r=0.012)
    ball(head, 0.035, (0.07, -0.11, 0.16), m=eye, name='third_eye')
    box(head, (0.05, 0.02, 0.02), (-0.06, -0.135, 0.04), m=dark, bev=0.005, name='mouth')
    for k in range(7):
        a = math.radians(-60 + k * 20)
        box(head, (0.012, 0.03, 0.006), (0.03 + math.sin(a) * 0.15, 0.02 - math.cos(a) * 0.02, 0.14 + math.cos(a) * 0.15), rot=(0, math.degrees(a), 0), m=steel,
            bev=0.002, name=f'staple{k}')
    torus(head, 0.15, 0.006, (0.03, 0.02, 0.18), rot=(0, 90, 0), m=dark, seg=24, seg2=4, name='scar')
    # Broken restraints at the wrists and ankles, an IV line still taped to the arm.
    for side in ('R', 'L'):
        torus(rig.joints['el' + side], 0.05, 0.012, (0, 0, -0.24), m=strap, seg=14, seg2=4, name='cuff' + side)
        rod(rig.joints['el' + side], (0.04, 0, -0.24), (0.06, 0.02, -0.38), 0.008, m=strap, name='strap_end' + side)
        torus(rig.joints['kn' + side], 0.06, 0.012, (0, 0, -0.36), m=strap, seg=14, seg2=4, name='ankle_cuff' + side)
    rod(rig.joints['elL'], (0.04, -0.03, -0.1), (0.1, 0.05, -0.5), 0.006, m=mt('tube', (0.7, 0.7, 0.65), rough=0.3), name='iv_line')
    box(rig.joints['shR'], (0.06, 0.01, 0.03), (-0.06, -0.03, -0.12), m=mt('tag', (0.9, 0.9, 0.85)), bev=0.002, name='barcode')


def frames_mutant_experiment():
    stance = {'spine': (18, 0, -8), 'head': (10, -24, 16), 'shR': (-30, 0, -10), 'shL': (-6, 0, 20), 'elR': (-60, 0, 0), 'elL': (-14, 0, 0),
              'hipR': (-8, 0, -8), 'hipL': (0, 0, 8), 'knR': (20, 0, 0), 'knL': (10, 0, 0)}
    walks = []
    for k, w in enumerate(walk(swing=18, knee=34, arm=0, lean=0)):
        walks.append(add(upper(stance), w, {'head': (10, -24 + 14 * (k % 2), 16), 'spine': (18, 0, -8 + 8 * [1, 0, -1, 0][k])}))
    a0 = add(stance, {'shR': (-170, 0, -10), 'shL': (-160, 0, 20), 'elR': (-30, 0, 0), 'spine': (-4, 0, 0), 'head': (-20, 0, 0)})
    a1 = add(stance, {'shR': (-70, 0, 20), 'shL': (-60, 0, -10), 'elR': (0, 0, 0), 'spine': (30, 0, 0), 'head': (10, 0, 0)})
    a2 = add(stance, {'shR': (-20, 0, 20), 'shL': (-20, 0, -10), 'spine': (34, 0, 0)})
    pain = add(stance, {'spine': (-10, 0, 0), 'head': (-30, 30, 0), 'shR': (20, 0, -40), 'shL': (20, 0, 40)})
    return humanoid_set(stance, walks, [a0, a1, a2], pain, death_fall(side=-1))


creature('mutant_experiment', 'mutants', 'Failed experiment', 'Lab horrors', build_mutant_experiment, frames_mutant_experiment, 0.8, 1.05,
         tags=['experiment', 'lab', 'patient', 'mutant', 'escaped', 'hospital gown'], packs=['horror', 'scifi'], radius=0.27, hit=6.4, stride=0.34, pain=0.4,
         attacks=[CLAW(0.27, 0.6)], stats=st(65, 14, 2.4, 80, 16), voice={'preset': 'mutant', 'pitch': 1.1},
         notes='An escaped test subject in a blue-grey gown: a swollen, lopsided head stapled across the scalp, a third eye, broken restraint cuffs '
               'and an IV line still taped on. Lurches and claws.')


# --------------------------------------------------------------------- mutant brute
def build_mutant_brute(rig):
    skin = mt('skin', (0.55, 0.42, 0.4), rough=0.5)
    dark = mt('skin_dark', (0.3, 0.2, 0.2), rough=0.6)
    raw = mt('raw', (0.45, 0.1, 0.1), rough=0.4)
    pants = mt('pants', (0.25, 0.28, 0.3), rough=0.9)
    iron = mt('iron', (0.2, 0.2, 0.21), 0.85, 0.45)
    eye = glow('eye', (1.0, 0.7, 0.2), 2.0)
    m = skin_set(skin, dark, cloth=skin, cloth2=pants, feet=dark)
    m['torso'] = skin
    hips, spine, head = biped(rig, m, chest=(0.7, 0.42, 0.44), arm_r=0.13, leg_r=0.13, hip_w=0.13, upper=0.36, fore=0.38, thigh=0.38, shin=0.38, hands='box')
    ball(spine, 0.3, (0, 0.02, 0.56), scale=(1.4, 0.95, 0.65), m=skin, name='shoulders')
    for side, sx in (('R', -1), ('L', 1)):
        ball(rig.joints['el' + side], 0.16, (0, 0, -0.18), scale=(1.0, 1.0, 1.4), m=skin, name='forearm_mass' + side)
        box(rig.joints['hand' + side], (0.17, 0.19, 0.16), (0, 0, -0.06), m=skin, bev=0.05, name='fist' + side)
        torus(rig.joints['el' + side], 0.14, 0.03, (0, 0, -0.3), m=iron, seg=16, seg2=6, name='shackle' + side)
        for k in range(3):
            torus(rig.joints['el' + side], 0.035, 0.012, (sx * 0.02, 0.0, -0.36 - k * 0.06), rot=(90 * (k % 2), 0, 0), m=iron, seg=10, seg2=4, name=f'chain{side}{k}')
    lumps(spine, raw, (0, 0, 0.4), (0.3, 0.2, 0.2), 6, size=(0.04, 0.07), seed=7, back_only=True)
    for k in range(4):
        rod(spine, (-0.2 + k * 0.12, 0.2, 0.62), (-0.24 + k * 0.14, 0.26, 0.4), 0.02, m=dark, r2=0.012, name=f'vein{k}')
    ball(head, 0.09, (0, -0.06, 0.02), scale=(1.0, 1.0, 0.9), m=skin, name='skull')
    eyes(head, eye, y=-0.14, z=0.04, dx=0.035, r=0.011)
    box(head, (0.1, 0.03, 0.03), (0, -0.14, -0.02), m=dark, bev=0.008, name='mouth')
    box(hips, (0.5, 0.32, 0.1), (0, 0, 0.05), m=mt('belt', (0.1, 0.08, 0.06)), bev=0.02, name='belt')


def frames_mutant_brute():
    stance = {'spine': (10, 0, 0), 'neck': (20, 0, 0), 'head': (-24, 0, 0), 'shR': (-10, 0, -20), 'shL': (-10, 0, 20), 'elR': (-26, 0, 0), 'elL': (-26, 0, 0),
              'hipR': (-6, 0, -10), 'hipL': (-6, 0, 10), 'knR': (14, 0, 0), 'knL': (14, 0, 0)}
    walks = [add(upper(stance), w, {'spine': (10, 0, 10 * [1, 0, -1, 0][k])}) for k, w in enumerate(walk(swing=16, knee=30, arm=16))]
    wind = add(stance, {'shR': (-170, 0, -6), 'shL': (-165, 0, 6), 'elR': (-50, 0, 0), 'elL': (-50, 0, 0), 'spine': (-12, 0, 0)})
    slam = add(stance, {'shR': (-80, 0, 0), 'shL': (-80, 0, 0), 'elR': (0, 0, 0), 'elL': (0, 0, 0), 'spine': (40, 0, 0), 'knR': (34, 0, 0), 'knL': (34, 0, 0),
                        '@root': (0, 0, -0.06)})
    follow = {**slam, 'shR': (-55, 0, -20), 'shL': (-55, 0, 20), 'spine': (54, 0, 0)}
    jump0 = add(stance, {'@root': (0, 0, -0.12), 'knR': (60, 0, 0), 'knL': (60, 0, 0), 'hipR': (-50, 0, -10), 'hipL': (-50, 0, 10), 'spine': (30, 0, 0)})
    jump1 = add(wind, {'@root': (0, -0.1, 0.2), 'hipR': (-30, 0, -10), 'hipL': (-10, 0, 10), 'knR': (40, 0, 0), 'knL': (30, 0, 0)})
    pain = add(stance, {'spine': (-6, 0, 0), 'head': (-30, 0, 0), 'shR': (10, 0, -30), 'shL': (10, 0, 30)})
    return humanoid_set(stance, walks, [wind, slam, follow, jump0, jump1], pain, death_kneel())


creature('mutant_brute', 'mutants', 'Mutant brute', 'Brutes', build_mutant_brute, frames_mutant_brute, 1.12, 1.9, tags=['mutant', 'brute', 'big', 'shackles'],
         packs=['horror', 'scifi', 'survival'], radius=0.48, hit=9.0, stride=0.45, pain=0.1,
         attacks=[melee(0.48, 0.55, [('attack0', 0.5), ('attack1', 0.16, True), ('attack2', 0.4)], 1.2),
                  leap([('attack3', 0.35), ('attack4', 0.45, True), ('attack1', 0.3)], lo=2.0, hi=6.0, cooldown=3.2)],
         stats=st(500, 32, 1.8, 75, 16), voice={'preset': 'mutant', 'pitch': 0.75}, extra={'pool_scale': 1.6},
         notes='A towering pink-grey hulk with a tiny head sunk between massive shoulders, broken shackles and chains on both wrists. '
               'Leaps in and smashes the floor with both fists.')


# --------------------------------------------------------------------- mutant hound and giant rat (four legs)
RAT_P = dict(s=1.0, h=0.28, cy=-0.12, ry=0.14, chest=(0.1, 0.13, 0.1), mid=(0.11, 0.14, 0.1), rump=(0.12, 0.13, 0.11),
             front=(0.1, 0.1, 0.05), hind=(0.13, 0.12, 0.08), leg_r=(0.03, 0.04), paws={'F': (0.08, -0.2), 'H': (0.09, 0.22)}, paw_z=0.02, stride=0.18,
             neck_z=0.03)


def build_mutant_rat(rig):
    P = RAT_P
    fur = mt('fur', (0.2, 0.17, 0.14), rough=0.95)
    dark = mt('fur_dark', (0.09, 0.08, 0.07), rough=0.95)
    pink = mt('pink', (0.6, 0.4, 0.38), rough=0.5)
    raw = mt('raw', (0.4, 0.12, 0.1), rough=0.4)
    eye = glow('eye', (1.0, 0.2, 0.1), 2.2)
    body, chest, rump, neck, head = quad_body(rig, P, fur, dark, belly=fur, paw_m=pink)
    lumps(rump, raw, (0, 0.06, 0), (0.12, 0.13, 0.11), 4, size=(0.025, 0.045), seed=8, back_only=True)
    ball(head, 0.07, (0, -0.06, 0.0), scale=(0.9, 1.5, 0.8), m=fur, name='skull')
    ball(head, 0.025, (0, -0.17, -0.005), m=pink, name='nose')
    for sx in (-1, 1):
        ball(head, 0.035, (sx * 0.05, 0.0, 0.06), scale=(1.0, 0.4, 1.0), m=pink, name=f'ear{sx}')
        ball(head, 0.013, (sx * 0.035, -0.1, 0.03), m=eye, name=f'eye{sx}')
    for sx in (-1, 1):
        box(head, (0.012, 0.012, 0.045), (sx * 0.008, -0.16, -0.04), m=mt('tooth', (0.8, 0.65, 0.3)), bev=0.003, name=f'incisor{sx}')
    t = rig.joint('tail0', rump, (0, 0.18, 0.0), (100, 0, 0))
    limb(t, 0.24, 0.022, 0.014, pink, 'tail0')
    t1 = rig.joint('tail1', t, (0, 0, -0.24), (-20, 0, 0))
    limb(t1, 0.24, 0.014, 0.004, pink, 'tail1')


def frames_mutant_rat():
    P = RAT_P
    stance = {'neck': (6, 0, 0), 'head': (8, 0, 0)}
    attacks, pain = quad_bite_attacks(P, stance)
    return quad_frames(P, stance, 'gallop', attacks, pain, walk_extra=lambda k: {'tail1': (0, 0, 15 * (1 if k < 2 else -1))})


creature('mutant_rat', 'mutants', 'Giant rat', 'Mutated animals', build_mutant_rat, frames_mutant_rat, 0.24, 0.8, tags=['rat', 'giant', 'rodent', 'mutant', 'sewer'],
         packs=['horror', 'urban', 'survival'], radius=0.22, hit=2.0, stride=0.14, pain=0.5,
         attacks=[melee(0.22, 0.3, [('attack1', 0.12, True), ('attack2', 0.2)], 0.5), pounce(hi=2.6, cd=1.0, lo=1.0, t=(0.22, 0.32, 0.2))],
         stats=st(18, 6, 4.6, 85, 12), voice={'preset': 'rodent', 'pitch': 0.7}, icon='idle_r2', extra={'pool_at': 'body', 'pool_scale': 0.7},
         notes='A dog-sized sewer rat with tumours on its back, red eyes, yellow incisors and a long naked tail. Darts in and bites.')


def build_mutant_hound(rig):
    P = DOG_P
    skin = mt('skin', (0.5, 0.36, 0.34), rough=0.5)
    dark = mt('skin_dark', (0.24, 0.14, 0.13), rough=0.6)
    raw = mt('raw', (0.45, 0.1, 0.1), rough=0.4)
    bone = mt('bone', (0.62, 0.56, 0.44), rough=0.5)
    eye = glow('eye', (1.0, 0.85, 0.2), 2.2)
    body, chest, rump, neck, head = quad_body(rig, P, skin, dark)
    spikes(chest, bone, [(0, -0.1 + k * 0.08, 0.17) for k in range(3)], r=0.025, h=0.1, tilt=(40, 0, 0), name='spur')
    spikes(body, bone, [(0, -0.02 + k * 0.08, 0.11) for k in range(2)], r=0.022, h=0.09, tilt=(40, 0, 0), name='spur2')
    lumps(rump, raw, (0, 0.06, 0), (0.13, 0.16, 0.14), 4, size=(0.03, 0.05), seed=9, back_only=True)
    dog_head(rig, head, 1.0, skin, dark, eye, bone, maw=raw, ears=False, snout=1.15)
    quad_tail(rig, P, skin, n=2, length=0.14, r=0.025, up=20)


def frames_mutant_hound():
    P = DOG_P
    stance = {'neck': (8, 0, 0), 'head': (14, 0, 0), 'jaw': (22, 0, 0)}
    attacks, pain = quad_bite_attacks(P, stance)
    return quad_frames(P, stance, 'gallop', attacks, pain, walk_extra=lambda k: {'jaw': (10 * (k % 2), 0, 0)})


creature('mutant_hound', 'mutants', 'Mutant hound', 'Mutated animals', build_mutant_hound, frames_mutant_hound, 0.46, 1.25,
         tags=['dog', 'hound', 'mutant', 'hairless', 'bone spurs'], packs=['horror', 'scifi', 'survival'], radius=0.3, hit=3.6, stride=0.2, pain=0.35,
         attacks=[melee(0.3, 0.4, [('attack1', 0.14, True), ('attack2', 0.24)], 0.5), pounce(hi=4.2, cd=1.4, lo=1.4, t=(0.28, 0.4, 0.3))],
         stats=st(55, 14, 5.0, 90, 18), voice={'preset': 'dog', 'pitch': 0.9}, icon='idle_r2', extra={'pool_at': 'body'},
         notes='A hairless pink-grey dog with bone spurs along its spine, tumours on its haunches and a long, raw-gummed jaw. Very fast; bites and leaps.')


# --------------------------------------------------------------------- sludge (living biomass)
def build_mutant_sludge(rig):
    goo = mt('goo', (0.2, 0.3, 0.06), 0.0, 0.2, spec=0.6)
    dark = mt('goo_dark', (0.08, 0.12, 0.02), 0.0, 0.25)
    bits = glow('bits', (0.7, 1.0, 0.2), 1.2, base=(0.4, 0.6, 0.1))
    bone = mt('bone', (0.6, 0.55, 0.45), rough=0.6)
    body = rig.joint('body', rig.root, (0, 0, 0.0))
    ball(body, 0.42, (0, 0, 0.12), scale=(1.0, 1.0, 0.55), m=goo, name='base')
    top = rig.joint('top', body, (0, 0, 0.2))
    ball(top, 0.3, (0, 0, 0.18), scale=(1.0, 1.0, 1.1), m=goo, name='mound')
    ball(top, 0.18, (0, -0.06, 0.46), m=goo, name='crown')
    lumps(top, bits, (0, 0, 0.2), (0.3, 0.3, 0.33), 8, size=(0.02, 0.04), seed=12)
    lumps(body, dark, (0, 0, 0.12), (0.42, 0.42, 0.23), 7, size=(0.06, 0.1), seed=13)
    ball(top, 0.06, (0.12, -0.24, 0.3), m=bone, name='skull_inside')
    for sx in (-1, 1):
        ball(top, 0.02, (0.12 + sx * 0.025, -0.29, 0.31), m=mt('socket', (0.02, 0.02, 0.0)), name=f'skull_eye{sx}')
    rod(top, (-0.1, -0.2, 0.1), (-0.22, -0.2, -0.05), 0.02, m=bone, name='rib_inside')
    for side, sx in (('R', -1), ('L', 1)):
        tentacle(rig, top, 'pod' + side, (sx * 0.22, -0.08, 0.3), (-30, sx * 70, 0), 4, 0.5, 0.08, 0.04, goo)
    rig.parts['spit'] = orb(top, (0, -0.34, 0.4), 0.08, glow('slime', (0.6, 1.0, 0.15), 1.3), glow('slime_c', (0.85, 1.0, 0.5), 2.0), name='spit', rings=False)


def frames_mutant_sludge():
    def pods(bR, bL):
        return {**curl('podR', 4, bR, 0, 1), **curl('podL', 4, bL, 0, 1)}
    stance = add(pods(18, 18), {'top': (0, 0, 0)})
    frames = {'idle': stance}
    for k in range(4):
        sq = [0, 1, 0, -1][k]
        frames[f'walk{k}'] = add(pods(18 + 6 * sq, 18 - 6 * sq), {'top': (6 * sq, 0, 0), '@top': (0, -0.02 * sq, -0.03 * abs(sq)), 'body': (0, 0, 4 * sq)})
    frames['attack0'] = add(pods(-10, -10), {'podR0': (-50, 0, 0), 'podL0': (-50, 0, 0), 'top': (-14, 0, 0)})
    frames['attack1'] = add(pods(30, 30), {'podR0': (40, 0, 0), 'podL0': (40, 0, 0), 'top': (16, 0, 0)})
    frames['attack2'] = add(pods(20, 20), {'top': (-14, 0, 0), '@top': (0, 0, 0.04)})
    frames['attack3'] = add(pods(20, 20), {'top': (14, 0, 0), 'show': ('spit',)})
    frames['pain'] = add(pods(40, 40), {'top': (-10, 0, 10), '@top': (0, 0, -0.04)})
    frames['death0'] = add(pods(50, 50), {'top': (-16, 0, 0), '@top': (0, 0, -0.05)})
    frames['death1'] = add(pods(60, 60), {'top': (10, 0, 0), '@top': (0, 0, -0.18)})
    frames['death2'] = add(pods(70, 70), {'top': (20, 0, 0), '@top': (0, 0, -0.3)})
    frames['death3'] = add(pods(80, 80), {'top': (24, 0, 0), '@top': (0, 0, -0.4), 'show': ('pool',)})
    frames['death4'] = add(frames['death3'], {})
    return frames


creature('mutant_sludge', 'mutants', 'Sludge creature', 'Biomass', build_mutant_sludge, frames_mutant_sludge, 0.7, 1.35, pool=GREEN, blood='ichor',
         tags=['sludge', 'slime', 'biomass', 'blob', 'toxic', 'ooze'], packs=['horror', 'scifi'], radius=0.44, hit=5.6, stride=0.25, pain=0.2,
         attacks=[melee(0.44, 0.5, [('attack0', 0.45), ('attack1', 0.16, True), ('attack1', 0.3)], 1.0),
                  shoot('fireball', [('attack2', 0.5), ('attack3', 0.16, True), ('attack3', 0.25)], lo=1.5, cooldown=2.4, missile='bolt')],
         stats=st(220, 16, 1.1, 65, 16), voice={'preset': 'sludge', 'pitch': 1.0}, extra={'pool_at': 'body', 'pool_scale': 1.5},
         notes='A heap of glistening green slime with glowing specks and a half-digested skull inside, two pseudopods for arms. '
               'Oozes slowly, slaps, and spits slime.')


# --------------------------------------------------------------------- abomination (a flesh mass on human arms)
ABOM_T = leg_table(3, [(0.2, -0.18, -0.06), (0.24, 0.0, -0.06), (0.2, 0.18, -0.06)], [(0.5, -0.4), (0.58, 0.0), (0.5, 0.42)])


def build_mutant_abomination(rig):
    skin = mt('skin', (0.55, 0.4, 0.37), rough=0.5)
    raw = mt('raw', (0.45, 0.1, 0.1), rough=0.35)
    dark = mt('skin_dark', (0.28, 0.17, 0.16), rough=0.6)
    eye = glow('eye', (1.0, 0.85, 0.5), 1.6)
    body = rig.joint('body', rig.root, (0, 0, 0.55))
    ball(body, 0.38, (0, 0.04, 0.0), scale=(1.0, 1.1, 0.75), m=skin, name='mass')
    lumps(body, raw, (0, 0.04, 0.0), (0.38, 0.42, 0.28), 9, size=(0.05, 0.09), seed=15)
    # Faces pressed out of the flesh, and one head on a neck in front.
    for k, (x, z) in enumerate(((-0.2, 0.12), (0.18, 0.18), (0.0, 0.25))):
        f = empty(f'face{k}', body, E.on_ellipsoid((0, 0.04, 0.0), (0.38, 0.42, 0.28), (x * 4, -1, z * 3)))
        ball(f, 0.075, (0, 0, 0), scale=(0.9, 0.6, 1.1), m=skin, name=f'face_skin{k}')
        for sx in (-1, 1):
            ball(f, 0.014, (sx * 0.025, -0.04, 0.02), m=eye, name=f'face_eye{k}{sx}')
        ball(f, 0.018, (0, -0.045, -0.03), scale=(1.4, 0.5, 1.0), m=mt('mouth', (0.1, 0.0, 0.0)), name=f'face_mouth{k}')
    neck = rig.joint('neck', body, (0, -0.32, 0.08), (-30, 0, 0))
    limb(neck, 0.2, 0.06, 0.05, skin, 'neck')
    neck.rotation_euler = Euler((R(-120), 0, 0), 'XYZ')
    rig.rest['neck'] = (Vector(neck.location), Vector((-120, 0, 0)))
    head = rig.joint('head', neck, (0, 0, -0.22), (120, 0, 0))
    head_human(head, skin, eye, socket=mt('socket', (0.05, 0.02, 0.02)), mouth=mt('mouth', (0.1, 0.0, 0.0)), jaw=True)
    arthro_legs(rig, body, ABOM_T, 0.34, 0.42, 0.05, skin, skin, tip_m=dark)
    for side, sx, i, at, foot in ABOM_T:  # each leg ends in a hand, palm down
        box(rig.joints[f'knee{side}{i}'], (0.09, 0.12, 0.05), (0, -0.03, -0.4), m=skin, bev=0.02, name=f'hand{side}{i}')
    rig.parts['burst'] = burst_cloud(body, (0, -0.1, 0.1), 0.5, [raw, skin], n=14, seed=4, name='burst')


def frames_mutant_abomination():
    t = ABOM_T
    a0 = {'body': (-12, 0, 0), 'neck': (-30, 0, 0), 'ik': legs_reach(t, feet_at(t, spread=1.05, raise_={('R', 0): 0.35, ('L', 0): 0.35}))}
    a1 = {'body': (10, 0, 0), '@body': (0, -0.08, -0.03), 'neck': (20, 0, 0), 'ik': legs_reach(t, feet_at(t, spread=1.05, move={('R', 0): (0, -0.2), ('L', 0): (0, -0.2)}))}
    pain = {'body': (-8, 0, 10), 'neck': (-40, 0, 0), 'ik': legs_reach(t, feet_at(t, spread=1.12))}
    deaths = bug_death(t, extra={0: {'neck': (-40, 0, 0)}, 1: {'show': ('burst',)}, 3: {'neck': (40, 0, 0)}, 4: {'neck': (45, 0, 0)}}, fan=(-40, 0, 40))
    return bug_frames(t, {}, lambda k: {'neck': (0, 0, 8 * (1 if k < 2 else -1)), 'body': (0, 4 * (1 if k % 2 else -1), 0)}, [a0, a1, a1], pain, deaths,
                      stride=0.26, lift=0.12)


creature('mutant_abomination', 'mutants', 'Abomination', 'Abominations', build_mutant_abomination, frames_mutant_abomination, 0.95, 1.85,
         tags=['abomination', 'flesh', 'many arms', 'faces', 'mutant', 'horror'], packs=['horror', 'scifi'], radius=0.5, hit=7.6, stride=0.3, pain=0.1,
         attacks=[melee(0.5, 0.5, [('attack0', 0.45), ('attack1', 0.16, True), ('attack2', 0.35)], 1.0)], stats=st(420, 26, 1.8, 75, 16),
         voice={'preset': 'eldritch', 'pitch': 0.85}, extra={'pool_at': 'body', 'pool_scale': 1.6},
         notes='A mound of fused flesh with faces pressed out of it and a human head on a long neck, scuttling on six human arms. '
               'Rears up and slams down with its front hands.')


# --------------------------------------------------------------------- cyborg
def build_mutant_cyborg(rig):
    skin = mt('skin', (0.46, 0.36, 0.32), rough=0.55)
    steel = mt('steel', (0.3, 0.31, 0.33), 0.85, 0.35)
    dark = mt('dark', (0.06, 0.06, 0.07), 0.6, 0.45)
    suit = mt('suit', (0.12, 0.13, 0.12), rough=0.8)
    tube = mt('tube', (0.25, 0.05, 0.04), rough=0.4)
    red = glow('red', (1.0, 0.1, 0.05), 2.4)
    m = {'legs': suit, 'torso': suit, 'skin': skin, 'arm': suit, 'forearm': skin, 'hand': skin, 'shin': steel, 'feet': dark}
    hips, spine, head = biped(rig, m, chest=(0.42, 0.25, 0.32), arm_r=0.065, leg_r=0.09, hip_w=0.1, upper=0.31, fore=0.3)
    box(spine, (0.3, 0.27, 0.24), (0.04, 0.0, 0.4), m=steel, bev=0.04, name='chest_plate')
    for k in range(3):
        rod(spine, (-0.12 + k * 0.05, -0.13, 0.32), (-0.18 + k * 0.05, -0.12, 0.08), 0.014, m=tube, name=f'tube{k}')
    box(spine, (0.2, 0.12, 0.3), (0, 0.17, 0.38), m=dark, bev=0.03, name='backpack')
    cyl(spine, 0.04, 0.2, (0.06, 0.24, 0.56), m=steel, seg=10, name='exhaust', axis='Z')
    head_human(head, skin, red, r=0.105)
    box(head, (0.13, 0.11, 0.12), (0.04, -0.01, 0.14), m=steel, bev=0.02, name='skull_plate')
    ball(head, 0.025, (-0.04, -0.1, 0.12), m=red, name='implant_eye')
    box(head, (0.12, 0.07, 0.05), (0, -0.07, 0.02), m=steel, bev=0.015, name='jaw_plate')
    # The right arm is a machine with a rotary gun.
    for o in list(rig.joints['elR'].children):
        if o.type == 'MESH':
            o.hide_render = True
    for o in list(rig.joints['handR'].children):
        if o.type == 'MESH':
            o.hide_render = True
    el = rig.joints['elR']
    cyl(el, 0.07, 0.3, (0, 0, -0.14), m=steel, seg=12, name='gun_housing', axis='Z')
    for k in range(4):
        a = k / 4 * math.tau
        cyl(el, 0.015, 0.22, (math.cos(a) * 0.035, math.sin(a) * 0.035, -0.36), m=dark, seg=8, name=f'barrel{k}', axis='Z')
    ball(rig.joints['shR'], 0.1, (0, 0, 0), m=steel, name='shoulder_joint')
    rig.parts['flash'] = flash(el, (0, 0, -0.5), 0.16, rot=(-90, 0, 0))


def frames_mutant_cyborg():
    stance = {'shR': (-40, 0, -8), 'elR': (-40, 0, 0), 'shL': (-6, 0, 12), 'elL': (-20, 0, 0), **legs_still(4, 8)}
    walks = [add(upper(stance), w) for w in walk(swing=22, knee=36, arm=14)]
    aim = add(stance, {'shR': (-88, 0, 4), 'elR': (0, 0, 0), 'spine': (0, -12, 0), 'head': (0, 8, 0), 'shL': (-20, 0, 20)})
    fire_ = add(aim, {'show': ('flash',)})
    pain = add(stance, {'spine': (-16, 0, 0), 'head': (-20, 0, 0), 'shL': (20, 0, 30)})
    return humanoid_set(stance, walks, [aim, fire_], pain, death_fall(side=1))


creature('mutant_cyborg', 'mutants', 'Cyborg', 'Cybernetic experiments', build_mutant_cyborg, frames_mutant_cyborg, 0.82, 1.1, pool=BLOOD, blood='blood',
         tags=['cyborg', 'cybernetic', 'super soldier', 'minigun', 'implants'], packs=['scifi', 'military'], radius=0.3, hit=6.6, stride=0.38, pain=0.25, keep=3,
         attacks=[gunfire(5, 2.2)], stats=st(140, 7, 1.9, 60, 22), voice={'preset': 'biomech', 'pitch': 1.0},
         notes='A soldier rebuilt by machines: a steel skull plate and jaw, red implant eyes, tubes into a chest plate, and a rotary gun in place of the right arm. '
               'Fires long bursts.')


# ===================================================================== MORE FANTASY

# --------------------------------------------------------------------- vampire
def build_fantasy_vampire(rig):
    skin = mt('skin', (0.62, 0.6, 0.6), rough=0.45)
    coat = mt('coat', (0.04, 0.035, 0.05), rough=0.7)
    lining = mt('lining', (0.4, 0.02, 0.04), rough=0.6)
    vest = mt('vest', (0.22, 0.03, 0.05), rough=0.6)
    hair = mt('hair', (0.03, 0.03, 0.035), rough=0.6)
    eye = glow('eye', (1.0, 0.1, 0.1), 2.4)
    m = skin_set(skin, skin, cloth=vest, cloth2=coat, feet=coat)
    m['arm'] = m['forearm'] = coat
    m['hand'] = skin
    hips, spine, head = biped(rig, m, chest=(0.36, 0.21, 0.3), arm_r=0.055, leg_r=0.075, hip_w=0.085, upper=0.31, fore=0.3, hands='claw')
    c = cyl(spine, 0.24, 0.95, (0, 0.02, 0.02), m=coat, r2=0.2, seg=18, name='coat', axis='Z')
    c.scale = (1.0, 0.78, 1.0)
    box(spine, (0.12, 0.02, 0.5), (0, -0.165, 0.22), m=vest, bev=0.005, name='vest_front')
    for sx in (-1, 1):  # a high collar
        box(spine, (0.16, 0.03, 0.26), (sx * 0.12, 0.0, 0.72), rot=(-20, 0, sx * 30), m=lining, bev=0.01, name=f'collar{sx}')
    cape = rig.joint('cape', spine, (0, 0.13, 0.62))
    prism(cape, [(0.0, 0.0), (0.06, -0.4), (0.18, -1.0), (0.0, -1.05), (-0.04, -0.4)], 0.5, m=coat, name='cape')
    prism(cape, [(-0.005, 0.0), (0.055, -0.4), (0.17, -0.98), (-0.01, -1.02), (-0.045, -0.4)], 0.46, loc=(0, -0.012, 0), m=lining, name='cape_lining')
    head_human(head, skin, eye, socket=mt('socket', (0.1, 0.05, 0.06)), r=0.1)
    ball(head, 0.105, (0, 0.02, 0.15), scale=(0.95, 1.05, 0.75), m=hair, name='hair')
    prism(head, [(-0.1, 0.2), (-0.05, 0.15), (0.0, 0.22)], 0.04, m=hair, name='widows_peak')
    for sx in (-1, 1):
        cyl(head, 0.007, 0.03, (sx * 0.02, -0.095, 0.03), rot=(180, 0, 0), m=mt('fang', (0.9, 0.88, 0.8)), r2=0.001, seg=5, name=f'fang{sx}', axis='Z')
    rig.parts['bats'] = burst_cloud(spine, (0, -0.1, 0.4), 0.55, [coat], n=9, seed=6, name='bats', spread=(1.2, 0.6, 0.8))
    rig.parts['drain'] = orb(rig.joints['handR'], (0, -0.04, -0.12), 0.06, glow('blood_orb', (0.9, 0.05, 0.08), 1.6), glow('blood_c', (1.0, 0.5, 0.5), 2.6),
                             name='drain', rings=True)


def frames_fantasy_vampire():
    stance = {'spine': (4, 0, 0), 'head': (6, 0, 0), 'shR': (-20, 0, -10), 'elR': (-60, 0, 0), 'shL': (-14, 0, 12), 'elL': (-40, 0, 0),
              'cape': (6, 0, 0), **legs_still(3, 4)}
    walks = [add(upper(stance), w, {'cape': (14, 0, 0)}) for w in walk(swing=24, knee=36, arm=10)]
    a0 = add(stance, {'shR': (-150, 0, -40), 'shL': (-140, 0, 40), 'elR': (-30, 0, 0), 'elL': (-30, 0, 0), 'spine': (-10, 0, 0), 'cape': (40, 0, 0)})
    a1 = add(stance, {'shR': (-60, 0, 30), 'elR': (0, 0, 0), 'shL': (-50, 0, -30), 'spine': (24, 0, 0), '@root': (0, -0.1, 0), 'cape': (30, 0, 0)})
    a2 = add(stance, {'shR': (-20, 0, 30), 'shL': (-20, 0, -30), 'spine': (26, 0, 0)})
    c0 = add(stance, {'shR': (-100, 0, -10), 'elR': (-50, 0, 0), 'head': (-10, 0, 0), 'show': ('drain',)})
    c1 = add(stance, {'shR': (-90, 0, 0), 'elR': (0, 0, 0), 'spine': (10, 0, 0)})
    pain = add(stance, {'spine': (-20, 0, 0), 'head': (-25, 0, 0), 'shR': (10, 0, -30), 'cape': (20, 0, 0)})
    deaths = death_back(extra={'cape': (-10, 0, 0)})
    deaths[0] = add(deaths[0], {'show': ('bats',)})
    deaths[1] = add(deaths[1], {'show': ('bats',)})
    return humanoid_set(stance, walks, [a0, a1, a2, c0, c1], pain, deaths)


creature('fantasy_vampire', 'fantasy', 'Vampire', 'Vampires', build_fantasy_vampire, frames_fantasy_vampire, 0.84, 1.1,
         tags=['vampire', 'undead', 'cape', 'noble', 'blood', 'night'], packs=['fantasy', 'horror'], radius=0.28, hit=6.7, stride=0.4, pain=0.3, keep=2,
         attacks=[melee(0.28, 0.5, [('attack0', 0.3), ('attack1', 0.14, True), ('attack2', 0.25)], 0.8),
                  shoot('fireball', [('attack3', 0.45), ('attack4', 0.16, True), ('attack4', 0.25)], lo=2.0, cooldown=2.4, missile='bolt')],
         stats=st(160, 18, 3.0, 75, 22), voice={'preset': 'vampire', 'pitch': 1.0},
         notes='A pale noble in a long black coat with a red-lined cape and high collar, slicked hair, red eyes and fangs. '
               'Lunges with clawed hands or casts a bolt of blood; bursts into bats when slain.')


# --------------------------------------------------------------------- harpy
def build_fantasy_harpy(rig):
    skin = mt('skin', (0.52, 0.4, 0.33), rough=0.5)
    feather = mt('feather', (0.25, 0.18, 0.12), rough=0.85)
    dark = mt('feather_dark', (0.1, 0.07, 0.05), rough=0.9)
    talon = mt('talon', (0.15, 0.12, 0.08), rough=0.45)
    hair = mt('hair', (0.12, 0.08, 0.06), rough=0.9)
    eye = glow('eye', (1.0, 0.8, 0.1), 2.4)
    m = {'legs': feather, 'torso': skin, 'skin': skin, 'arm': skin, 'forearm': skin, 'hand': talon, 'shin': mt('scale', (0.45, 0.35, 0.15), rough=0.5),
         'feet': talon, 'claw': talon}
    hips, spine, head = biped(rig, m, chest=(0.3, 0.19, 0.26), arm_r=0.04, leg_r=0.065, hip_w=0.08, upper=0.24, fore=0.24, thigh=0.3, shin=0.32,
                              digi=True, hands='claw', feet='claw')
    box(spine, (0.31, 0.2, 0.14), (0, 0, 0.42), m=feather, bev=0.04, name='feather_wrap')
    box(hips, (0.3, 0.22, 0.22), (0, 0, -0.08), m=feather, bev=0.04, name='feather_skirt')
    head_human(head, skin, eye, socket=mt('socket', (0.08, 0.04, 0.03)), mouth=mt('mouth', (0.2, 0.04, 0.03)), r=0.095, jaw=True)
    for k in range(7):
        cyl(head, 0.022, 0.32, (-0.075 + k * 0.025, 0.05, 0.1), rot=(22 + 3 * (k % 3), (k - 3) * 6, 0), m=hair, r2=0.006, seg=6, name=f'hair{k}', axis='Z')
    for side in ('R', 'L'):
        wing(rig, spine, side, (0.12, 0.08, 0.44), 1.4, 0.55, feather, dark, 'feather')
    t = rig.joint('tail0', hips, (0, 0.1, -0.05), (60, 0, 0))
    for k in range(5):
        box(t, (0.05, 0.02, 0.32), ((k - 2) * 0.035, 0, -0.16), rot=(0, (k - 2) * 12, 0), m=dark if k % 2 else feather, bev=0.008, name=f'tailfeather{k}')


def frames_fantasy_harpy():
    hover = {'hipR': (-30, 0, -6), 'hipL': (-16, 0, 6), 'knR': (30, 0, 0), 'knL': (24, 0, 0), 'spine': (20, 0, 0), 'head': (-18, 0, 0),
             'shR': (-20, 0, -30), 'shL': (-20, 0, 30), 'elR': (-50, 0, 0), 'elL': (-50, 0, 0), 'tail0': (10, 0, 0)}
    a0 = add(hover, flap(0, up=70), {'hipR': (-80, 0, -10), 'hipL': (-70, 0, 10), 'knR': (10, 0, 0), 'knL': (10, 0, 0), 'spine': (-10, 0, 0)})
    a1 = add(hover, flap(2), {'hipR': (-60, 0, -10), 'hipL': (-50, 0, 10), 'knR': (40, 0, 0), 'knL': (40, 0, 0), 'spine': (30, 0, 0), '@root': (0, -0.1, -0.06)})
    a2 = add(hover, flap(1), {'spine': (14, 0, 0)})
    s0 = add(hover, flap(0, up=60), {'head': (-30, 0, 0), 'jaw': (0, 0, 0), 'spine': (-6, 0, 0)})
    pain = add(hover, flap(0, up=75), {'spine': (-20, 0, 0), 'head': (-30, 0, 0)})
    deaths = death_fall(side=1, extra={'wingL': (0, -10, 20), 'wingR': (0, 20, -10)})
    deaths[0] = add(hover, flap(0, up=85), {'spine': (-24, 0, 0), 'head': (-35, 0, 0)})
    return fly_frames({}, hover, [a0, a1, a2, s0], pain, deaths, flap_kw=dict(up=55, down=-35, tip=(20, -20)))


creature('fantasy_harpy', 'fantasy', 'Harpy', 'Winged beasts', build_fantasy_harpy, frames_fantasy_harpy, 0.72, 1.6, moves='fly', fly={'height': 6},
         tags=['harpy', 'flying', 'bird woman', 'talons', 'feathers'], packs=['fantasy', 'ancient'], radius=0.3, hit=5.8, stride=0.4, pain=0.4,
         attacks=[melee(0.3, 0.45, [('attack0', 0.32), ('attack1', 0.14, True), ('attack2', 0.25)], 0.8)], stats=st(55, 13, 3.8, 85, 22),
         voice={'preset': 'harpy', 'pitch': 1.0},
         notes='A wild-haired woman with great brown feathered wings, a feather skirt and tail, and the scaled legs and talons of a bird of prey. '
               'Swoops down feet-first to rake you.')


# --------------------------------------------------------------------- stone golem
def build_fantasy_golem(rig, kind='stone'):
    iron = kind == 'iron'
    stone = mt('stone', (0.34, 0.33, 0.3), rough=0.9) if not iron else mt('iron', (0.2, 0.19, 0.18), 0.85, 0.5)
    dark = mt('stone_dark', (0.18, 0.17, 0.16), rough=0.95) if not iron else mt('iron_dark', (0.09, 0.085, 0.08), 0.7, 0.6)
    moss = mt('moss', (0.15, 0.22, 0.07), rough=0.95) if not iron else mt('rust', (0.3, 0.13, 0.05), 0.4, 0.8)
    rune = glow('rune', (0.3, 0.8, 1.0), 2.0) if not iron else glow('furnace', (1.0, 0.42, 0.06), 2.2)
    m = {'legs': dark, 'torso': stone, 'skin': stone, 'arm': dark, 'forearm': stone, 'hand': stone, 'shin': stone, 'feet': stone}
    hips, spine, head = biped(rig, m, chest=(0.62, 0.4, 0.46), arm_r=0.11, leg_r=0.13, hip_w=0.14, upper=0.36, fore=0.4, thigh=0.36, shin=0.38,
                              body=False, foot=(0.16, 0.26, 0.1))
    rnd = random.Random(31)
    box(hips, (0.44, 0.3, 0.2), (0, 0, 0), rot=(0, 0, 4), m=stone, bev=0.04, name='pelvis_stone')
    box(spine, (0.3, 0.26, 0.2), (0, 0, 0.12), rot=(0, 4, 0), m=dark, bev=0.04, name='waist_stone')
    box(spine, (0.66, 0.42, 0.44), (0, 0, 0.42), rot=(3, -3, 2), m=stone, bev=0.06, name='chest_stone')
    for k in range(5):
        box(spine, (rnd.uniform(0.1, 0.2), 0.05, rnd.uniform(0.08, 0.16)), (rnd.uniform(-0.25, 0.25), 0.2, rnd.uniform(0.3, 0.6)), rot=(0, rnd.uniform(-20, 20), 0),
            m=moss if k % 2 else dark, bev=0.02, name=f'back_stone{k}')
    for k, (x, z) in enumerate(((0.0, 0.48), (-0.12, 0.38), (0.12, 0.38))):
        box(spine, (0.08, 0.012, 0.02) if k else (0.02, 0.012, 0.14), (x, -0.215, z), m=rune, bev=0.003, name=f'rune{k}')
    for side, sx in (('R', -1), ('L', 1)):
        box(rig.joints['sh' + side], (0.26, 0.28, 0.24), (sx * 0.04, 0, 0.0), rot=(0, 0, sx * 8), m=stone, bev=0.05, name='shoulder_stone' + side)
        box(rig.joints['sh' + side], (0.16, 0.16, 0.26), (0, 0, -0.18), m=stone, bev=0.04, name='upper_stone' + side)
        box(rig.joints['el' + side], (0.2, 0.2, 0.3), (0, 0, -0.18), rot=(0, 0, sx * 5), m=stone, bev=0.05, name='fore_stone' + side)
        box(rig.joints['hand' + side], (0.22, 0.22, 0.18), (0, 0, -0.08), m=stone, bev=0.05, name='fist_stone' + side)
        box(rig.joints['hip' + side], (0.2, 0.2, 0.3), (0, 0, -0.18), m=stone, bev=0.05, name='thigh_stone' + side)
        box(rig.joints['kn' + side], (0.19, 0.19, 0.32), (0, 0, -0.17), m=stone, bev=0.05, name='shin_stone' + side)
    box(head, (0.2, 0.18, 0.16), (0, -0.04, 0.02), rot=(0, 0, 3), m=stone, bev=0.04, name='head_stone')
    box(head, (0.14, 0.012, 0.025), (0, -0.135, 0.04), m=rune, bev=0.004, name='eye_slit')
    if iron:  # rivet rows, a grilled furnace door in the chest and a short chimney on the back
        stud = mt('rivet', (0.32, 0.3, 0.28), 0.9, 0.35)
        for k in range(5):
            for sx in (-1, 1):
                ball(spine, 0.016, (sx * 0.3, -0.21, 0.26 + k * 0.08), m=stud, name=f'rivet{sx}{k}')
        box(spine, (0.24, 0.02, 0.18), (0, -0.22, 0.4), m=rune, bev=0.01, name='furnace')
        for k in range(4):
            box(spine, (0.02, 0.03, 0.2), (-0.09 + k * 0.06, -0.235, 0.4), m=dark, bev=0.003, name=f'grill{k}')
        cyl(spine, 0.05, 0.3, (0.12, 0.2, 0.7), m=dark, seg=10, name='chimney', axis='Z')
        rig.parts['smoke'] = burst_cloud(spine, (0.12, 0.2, 0.95), 0.2, [mt('smoke', (0.1, 0.1, 0.1), rough=1.0)], n=6, seed=3, name='smoke', spread=(0.6, 0.6, 1.4))
    rig.parts['dust'] = burst_cloud(rig.root, (0, -0.3, 0.05), 0.5, [mt('dust', (0.4, 0.38, 0.33), rough=1.0)], n=12, seed=5, name='dust', spread=(1.4, 0.8, 0.3))
    rig.parts['rubble'] = burst_cloud(spine, (0, 0, 0.3), 0.7, [stone, dark], n=14, seed=8, name='rubble')


def frames_fantasy_golem():
    stance = {'spine': (6, 0, 0), 'head': (8, 0, 0), 'shR': (-8, 0, -14), 'shL': (-8, 0, 14), 'elR': (-14, 0, 0), 'elL': (-14, 0, 0),
              'hipR': (-4, 0, -6), 'hipL': (-4, 0, 6), 'knR': (8, 0, 0), 'knL': (8, 0, 0)}
    walks = [add(upper(stance), w, {'spine': (6, 0, 8 * [1, 0, -1, 0][k])}) for k, w in enumerate(walk(swing=14, knee=26, arm=12))]
    wind = add(stance, {'shR': (-170, 0, -6), 'shL': (-165, 0, 6), 'elR': (-30, 0, 0), 'elL': (-30, 0, 0), 'spine': (-10, 0, 0)})
    slam = add(stance, {'shR': (-80, 0, 0), 'shL': (-80, 0, 0), 'elR': (0, 0, 0), 'elL': (0, 0, 0), 'spine': (36, 0, 0), 'knR': (30, 0, 0), 'knL': (30, 0, 0),
                        '@root': (0, 0, -0.05), 'show': ('dust',)})
    follow = {**slam, 'shR': (-60, 0, -14), 'shL': (-60, 0, 14), 'show': ()}
    pain = add(stance, {'spine': (-8, 0, 0), 'head': (-14, 0, 0)})
    deaths = death_kneel(pool=False)
    deaths[1] = add(deaths[1], {'show': ('smoke',)})
    deaths[2] = add(deaths[2], {'show': ('rubble',)})
    deaths[3] = add(deaths[3], {'show': ('dust',)})
    return humanoid_set(stance, walks, [wind, slam, follow], pain, deaths)


creature('fantasy_golem', 'fantasy', 'Stone golem', 'Golems', build_fantasy_golem, frames_fantasy_golem, 1.15, 2.0, pool=None, blood='none',
         tags=['golem', 'stone', 'construct', 'runes', 'guardian'], packs=['fantasy', 'ancient'], radius=0.48, hit=9.2, stride=0.4, pain=0.05,
         attacks=[melee(0.48, 0.55, [('attack0', 0.6), ('attack1', 0.18, True), ('attack2', 0.45)], 1.5)], stats=st(600, 34, 1.2, 55, 16),
         voice={'preset': 'golem', 'pitch': 1.0}, extra={'pool_scale': 1.6},
         notes='A walking heap of cut stone blocks bound by glowing blue runes, moss on its back. Very slow and very tough; slams both fists down.')


# --------------------------------------------------------------------- lizardman
def build_fantasy_lizardman(rig):
    scale = mt('scale', (0.2, 0.3, 0.14), rough=0.5)
    belly = mt('belly', (0.55, 0.5, 0.3), rough=0.55)
    dark = mt('scale_dark', (0.08, 0.13, 0.06), rough=0.6)
    bone = mt('bone', (0.6, 0.55, 0.42), rough=0.5)
    eye = glow('eye', (1.0, 0.8, 0.1), 2.2)
    leather = mt('leather', (0.25, 0.15, 0.07), rough=0.8)
    m = {'legs': scale, 'torso': scale, 'skin': scale, 'arm': scale, 'forearm': scale, 'hand': dark, 'shin': scale, 'feet': dark, 'claw': bone}
    hips, spine, head = biped(rig, m, chest=(0.38, 0.24, 0.32), arm_r=0.06, leg_r=0.085, hip_w=0.095, upper=0.3, fore=0.3, thigh=0.38, shin=0.4,
                              digi=True, hands='claw', feet='claw')
    box(spine, (0.26, 0.02, 0.4), (0, -0.125, 0.3), m=belly, bev=0.01, name='belly_scales')
    spikes(spine, dark, [(0, 0.12, 0.2 + k * 0.1) for k in range(5)], r=0.02, h=0.08, tilt=(50, 0, 0), name='crest')
    box(hips, (0.3, 0.24, 0.16), (0, 0, -0.04), m=leather, bev=0.03, name='loincloth')
    rod(spine, (-0.2, -0.13, 0.6), (0.2, -0.12, 0.12), 0.02, m=leather, name='baldric')
    ball(head, 0.09, (0, 0.0, 0.08), scale=(0.9, 1.1, 0.85), m=scale, name='skull')
    box(head, (0.09, 0.2, 0.06), (0, -0.14, 0.06), m=scale, bev=0.025, name='snout')
    jaw = rig.joint('jaw', head, (0, -0.04, 0.02))
    box(jaw, (0.08, 0.18, 0.035), (0, -0.1, 0.0), m=belly, bev=0.012, name='jaw')
    eyes(head, eye, y=-0.06, z=0.12, dx=0.055, r=0.016)
    spikes(head, dark, [(0, 0.02 + k * 0.05, 0.15 - k * 0.02) for k in range(3)], r=0.018, h=0.07, tilt=(40, 0, 0), name='head_crest')
    t = rig.joint('tail0', hips, (0, 0.12, -0.04), (60, 0, 0))
    limb(t, 0.4, 0.07, 0.04, scale, 'tail0')
    t1 = rig.joint('tail1', t, (0, 0, -0.4), (20, 0, 0))
    limb(t1, 0.36, 0.04, 0.01, scale, 'tail1')
    spear(held(rig, 'R', rot=(-8, 0, 0)), length=1.5, m=mt('shaft', (0.3, 0.2, 0.1)), tip=bone, back=0.5)
    shield_round(rig, 'L', r=0.2, m=mt('hide', (0.4, 0.3, 0.16)), rim=bone, at=(0.02, -0.08, -0.15))


def frames_fantasy_lizardman():
    stance = {'spine': (14, 0, 0), 'head': (-12, 0, 0), 'shR': (-30, 0, -10), 'elR': (-60, 0, 0), 'wpn': (10, 0, 0), 'shL': (-30, 0, 14), 'elL': (-70, 0, 0),
              'tail0': (-10, 0, 0)}
    walks = [add(upper(stance), w, {'tail1': (0, 0, 14 * (1 if k < 2 else -1))}) for k, w in enumerate(walk(swing=24, knee=34, arm=0))]
    wind = add(stance, {'shR': (20, 0, -20), 'elR': (-90, 0, 0), 'wpn': (-10, 0, 0), 'spine': (4, 16, 0)})
    thrust = add(stance, {'shR': (-85, 0, 4), 'elR': (-5, 0, 0), 'wpn': (-4, 0, 0), 'spine': (20, -10, 0), 'hipR': (-24, 0, 0), 'knR': (16, 0, 0), 'jaw': (25, 0, 0)})
    back = add(stance, {'shR': (-50, 0, 0), 'elR': (-40, 0, 0), 'spine': (14, -4, 0)})
    pain = add(stance, {'spine': (-12, 0, 0), 'head': (-30, 0, 0), 'jaw': (30, 0, 0)})
    return humanoid_set(stance, walks, [wind, thrust, back], pain, death_fall(side=1, extra={'wpn': (40, 0, 0)}))


creature('fantasy_lizardman', 'fantasy', 'Lizard warrior', 'Beastmen', build_fantasy_lizardman, frames_fantasy_lizardman, 0.9, 1.3,
         tags=['lizardman', 'reptile', 'spear', 'shield', 'swamp'], packs=['fantasy', 'ancient'], radius=0.3, hit=7.2, stride=0.42, pain=0.3,
         attacks=[melee(0.3, 0.9, [('attack0', 0.35), ('attack1', 0.12, True), ('attack2', 0.3)], 0.9)], stats=st(110, 18, 2.6, 70, 18),
         voice={'preset': 'orc', 'pitch': 1.1}, notes='A green-scaled reptile warrior with a crested back, a long tail, a bone-tipped spear and a hide shield. Thrusts from reach.')


# --------------------------------------------------------------------- cultist
def build_fantasy_cultist(rig):
    skin = mt('skin', (0.48, 0.36, 0.3), rough=0.6)
    rb = mt('robe', (0.3, 0.03, 0.04), rough=0.9)
    dark = mt('robe_dark', (0.08, 0.02, 0.02), rough=0.9)
    gold = mt('gold', (0.65, 0.48, 0.12), 0.9, 0.35)
    m = skin_set(skin, skin, cloth=rb, cloth2=rb, feet=dark)
    m['arm'] = m['forearm'] = rb
    m['hand'] = skin
    hips, spine, head = biped(rig, m, chest=(0.36, 0.22, 0.3), arm_r=0.06, leg_r=0.08, hip_w=0.085, upper=0.3, fore=0.29)
    robe(spine, rb, top=0.2, bottom=0.3, length=1.0, z=-0.32)
    rod(spine, (0, -0.2, 0.6), (0, -0.25, -0.3), 0.03, m=dark, r2=0.05, name='stole')
    hood(head, rb, mt('void', (0.01, 0.0, 0.0), rough=1.0), eye=glow('eye', (1.0, 0.6, 0.1), 2.0))
    ball(spine, 0.035, (0, -0.135, 0.44), m=gold, name='amulet')
    for side in ('R', 'L'):
        cyl(rig.joints['sh' + side], 0.065, 0.3, (0, 0, -0.16), m=rb, r2=0.1, seg=10, name='sleeve' + side, axis='Z')
    w = held(rig, 'R', rot=(-10, 0, 0))
    prism(w, [(-0.05, -0.02), (-0.28, -0.012), (-0.34, 0.01), (-0.28, 0.025), (-0.05, 0.02)], 0.012, m=mt('blade', (0.5, 0.5, 0.52), 0.9, 0.3), name='dagger')
    box(w, (0.08, 0.02, 0.02), (0, -0.05, 0), m=gold, bev=0.004, name='dagger_guard')
    rig.parts['fireball'] = orb(rig.joints['handL'], (0, -0.04, -0.12), 0.07, glow('fire', (1.0, 0.4, 0.06), 2.2), glow('fire_core', (1.0, 0.8, 0.4), 3.5),
                                name='fireball', rings=False)


def frames_fantasy_cultist():
    stance = {'spine': (8, 0, 0), 'head': (6, 0, 0), 'shR': (-20, 0, -10), 'elR': (-50, 0, 0), 'shL': (-24, 0, 14), 'elL': (-60, 0, 0)}
    walks = [add(upper(stance), w) for w in walk(swing=18, knee=28, arm=10)]
    c0 = add(stance, {'shL': (-160, 0, 20), 'elL': (-20, 0, 0), 'spine': (-10, 0, 0), 'head': (-14, 0, 0), 'show': ('fireball',)})
    c1 = add(stance, {'shL': (-90, 0, -6), 'elL': (0, 0, 0), 'spine': (16, 0, 0)})
    s0 = add(stance, {'shR': (-150, 0, -10), 'elR': (-60, 0, 0), 'wpn': (60, 0, 0), 'spine': (-6, 0, 0)})
    s1 = add(stance, {'shR': (-60, 0, 10), 'elR': (-20, 0, 0), 'wpn': (60, 0, 0), 'spine': (24, 0, 0)})
    pain = add(stance, {'spine': (-20, 0, 0), 'head': (-25, 0, 0)})
    return humanoid_set(stance, walks, [c0, c1, s0, s1], pain, death_fall(side=-1))


creature('fantasy_cultist', 'fantasy', 'Cultist', 'Cultists', build_fantasy_cultist, frames_fantasy_cultist, 0.8, 1.05,
         tags=['cultist', 'robe', 'hood', 'dagger', 'fire', 'sorcerer'], packs=['fantasy', 'horror', 'ancient'], radius=0.27, hit=6.4, stride=0.34, pain=0.5, keep=4,
         attacks=[fire('fire', cd=2.2, lo=1.8, t=(0.5, 0.16, 0.3), last='attack1'), melee(0.27, 0.4, [('attack2', 0.3), ('attack3', 0.12, True), ('idle_r0', 0.25)], 0.8)],
         stats=st(50, 12, 2.2, 65, 20), voice={'preset': 'cultist', 'pitch': 1.0},
         notes='A hooded cultist in blood-red robes with a gold amulet and a curved dagger; only two embers show inside the hood. Throws fire, stabs up close.')


# --------------------------------------------------------------------- fire elemental
def build_fantasy_fire_elemental(rig):
    core = glow('core', (1.0, 0.7, 0.25), 1.5, base=(0.8, 0.4, 0.1))  # (strong glows here turned the whole body into one flat yellow shape)
    flame = glow('flame', (1.0, 0.33, 0.04), 0.9, base=(0.45, 0.09, 0.02))
    dark = mt('char', (0.12, 0.05, 0.03), rough=0.9)
    hips, spine, head = spirit_body(rig, flame, dark, length=0.6, top=0.17, bottom=0.22)
    ball(spine, 0.16, (0, -0.02, 0.32), scale=(1.0, 0.8, 1.2), m=core, name='heart')
    rnd = random.Random(17)
    for parent, n, rad, cz in ((spine, 14, (0.2, 0.15, 0.3), 0.3), (hips, 8, (0.16, 0.14, 0.2), -0.2)):
        for k in range(n):
            d = (rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.4, 1))
            cyl(parent, rnd.uniform(0.03, 0.06), rnd.uniform(0.12, 0.26), tuple(E.on_ellipsoid((0, 0, cz), rad, d)), rot=(rnd.uniform(-25, 25), rnd.uniform(-25, 25), 0),
                m=flame if k % 3 else core, r2=0.004, seg=6, name=f'tongue{k}', axis='Z')
    for k in range(4):
        blob(spine, 0.07, (rnd.uniform(-0.15, 0.15), rnd.uniform(-0.12, 0.12), 0.1 + k * 0.12), scale=(1.0, 1.0, 0.6), m=dark, name=f'cinder{k}')
    ball(head, 0.1, (0, 0, 0.1), scale=(0.9, 0.9, 1.2), m=flame, name='head')
    for k in range(5):
        cyl(head, 0.05, 0.22, ((k - 2) * 0.04, 0.02, 0.22), rot=(-10 + (k % 2) * 20, (k - 2) * 10, 0), m=flame if k % 2 else core, r2=0.004, seg=6, name=f'crown{k}', axis='Z')
    eyes(head, mt('eyes', (0.05, 0.01, 0.0), rough=1.0), y=-0.085, z=0.12, dx=0.035, r=0.018)
    for side in ('R', 'L'):
        ball(rig.joints['hand' + side], 0.06, (0, 0, -0.04), m=core, name='hand' + side)
    spirit_fx(rig, hips, glow('ember', (1.0, 0.4, 0.05), 0.8, base=(0.4, 0.1, 0.02)))
    rig.parts['charge'] = orb(rig.joints['handR'], (0, -0.04, -0.12), 0.08, glow('fire', (1.0, 0.4, 0.06), 2.2), glow('fire_c', (1.0, 0.85, 0.5), 3.5), name='charge')


def frames_fantasy_fire_elemental():
    stance = {'spine': (6, 0, 0), 'shR': (-30, 0, -20), 'shL': (-30, 0, 20), 'elR': (-40, 0, 0), 'elL': (-40, 0, 0)}
    c0 = {'shR': (-150, 0, -20), 'elR': (-30, 0, 0), 'spine': (-10, 0, 0), 'show': ('charge',)}
    c1 = {'shR': (-90, 0, 0), 'elR': (0, 0, 0), 'spine': (16, 0, 0)}
    s0 = {'shR': (-160, 0, -40), 'shL': (-60, 0, 30), 'spine': (-6, 14, 0)}
    s1 = {'shR': (-50, 0, 40), 'spine': (24, -16, 0), '@root': (0, -0.08, 0)}
    return spirit_frames(stance, [c0, c1, s0, s1], {'spine': (-20, 0, 10), 'shR': (-20, 0, -40), 'shL': (-20, 0, 40)})


creature('fantasy_fire_elemental', 'fantasy', 'Fire elemental', 'Elementals', build_fantasy_fire_elemental, frames_fantasy_fire_elemental, 0.95, 1.2,
         pool=(0.06, 0.03, 0.02), blood='none', moves='fly', fly={'height': 1},
         tags=['elemental', 'fire', 'flame', 'burning', 'spirit'], packs=['fantasy', 'boomer'], radius=0.3, hit=7.6, stride=0.35, pain=0.25, keep=3,
         attacks=[fire('fire', cd=1.8, lo=1.5, t=(0.45, 0.14, 0.25), last='attack1'), melee(0.3, 0.45, [('attack2', 0.3), ('attack3', 0.14, True), ('idle_r0', 0.25)], 0.8)],
         stats=st(160, 18, 2.4, 70, 22), voice={'preset': 'fire-elemental', 'pitch': 1.0}, extra={'pool_at': 'root', 'pool_scale': 0.9},
         notes='A drifting pillar of living flame with a white-hot heart, black cinders and a crown of fire; its eyes are two dark holes. '
               'Throws fireballs and lashes with burning arms; gutters out when destroyed.')


# ===================================================================== BOSSES
# Big (two- or three-tile sheets), several attacks each, and a long, loud death.

def boss_death_fire(deaths, joint_parts=('boom',), smoke='smoke'):
    """Add explosions to the first death frames and smoke to the wreck."""
    deaths[0] = add(deaths[0], {'show': joint_parts})
    deaths[1] = add(deaths[1], {'show': joint_parts})
    deaths[2] = add(deaths[2], {'show': (smoke,)})
    deaths[3] = add(deaths[3], {'show': (smoke, 'pool')})
    return deaths


# --------------------------------------------------------------------- demon lord
def build_boss_demon_lord(rig):
    skin = mt('skin', (0.32, 0.05, 0.04), rough=0.5)
    dark = mt('dark', (0.08, 0.015, 0.015), rough=0.6)
    plate = mt('plate', (0.06, 0.05, 0.05), 0.8, 0.45)
    horn = mt('horn', (0.12, 0.1, 0.08), rough=0.45)
    lava = glow('lava', (1.0, 0.35, 0.04), 1.8, base=(0.8, 0.2, 0.02))
    eye = glow('eye', (1.0, 0.75, 0.1), 2.6)
    mem = mt('membrane', (0.14, 0.02, 0.02), rough=0.6)
    m = {'legs': skin, 'torso': skin, 'skin': skin, 'arm': skin, 'forearm': skin, 'hand': dark, 'shin': dark, 'feet': dark, 'claw': horn}
    hips, spine, head = biped(rig, m, chest=(0.78, 0.46, 0.56), arm_r=0.14, leg_r=0.16, hip_w=0.16, upper=0.5, fore=0.5, thigh=0.62, shin=0.66,
                              torso=1.4, digi=True, hands='claw', feet='hoof')
    for x in (-0.18, 0.18):
        ball(spine, 0.2, (x, -0.2, 0.62), scale=(1.0, 0.45, 0.75), m=skin, name=f'pec{x}')
    for k in range(4):
        box(spine, (0.36 - k * 0.03, 0.02, 0.04), (0, -0.24, 0.36 - k * 0.08), m=dark, bev=0.008, name=f'ab{k}')
    ball(spine, 0.07, (0, -0.27, 0.48), m=lava, name='heart_glow')
    for side, sx in (('R', -1), ('L', 1)):
        sh = rig.joints['sh' + side]
        ball(sh, 0.22, (sx * 0.03, 0, 0.04), scale=(1.2, 1.1, 0.8), m=plate, name='pauldron' + side)
        spikes(sh, horn, [(sx * 0.08, 0.0, 0.14), (sx * 0.16, 0.02, 0.08), (sx * 0.02, 0.05, 0.16)], r=0.04, h=0.22, tilt=(0, sx * 25, 0), name='pspike' + side)
        box(rig.joints['el' + side], (0.2, 0.2, 0.36), (0, 0, -0.24), m=plate, bev=0.04, name='bracer' + side)
        box(rig.joints['el' + side], (0.21, 0.012, 0.3), (0, -0.1, -0.24), m=lava, bev=0.003, name='bracer_seam' + side)
        wing(rig, spine, side, (0.18, 0.2, 0.7), 2.6, 1.0, mem, horn, 'bat', name='wing')
    box(hips, (0.6, 0.42, 0.3), (0, 0, -0.1), m=plate, bev=0.05, name='war_skirt')
    for k in range(5):
        box(hips, (0.1, 0.03, 0.45), ((k - 2) * 0.12, -0.21, -0.32), m=dark, bev=0.01, name=f'skirt_strip{k}')
    jaw = demon_head(rig, head, skin, dark, horn, eye, r=0.17, horn=((0.07, 0.3, 0.05), (0.05, 0.3, 0.03), (0.03, 0.24, 0.004)), horn_rot=(-10, -70, 0),
                     horn_bend=(-10, 40, 0), ears=False, maw=lava)
    w = held(rig, 'R', rot=(-6, 0, 0))
    blade = mt('blade', (0.1, 0.08, 0.08), 0.85, 0.35)
    cyl(w, 0.035, 0.4, (0, 0.06, 0), m=mt('grip', (0.08, 0.04, 0.03)), seg=8, name='grip')
    box(w, (0.4, 0.06, 0.08), (0, -0.14, 0), m=horn, bev=0.02, name='crossguard')
    prism(w, [(-0.16, -0.09), (-1.6, -0.07), (-1.85, 0.0), (-1.6, 0.07), (-0.16, 0.09)], 0.04, m=blade, bev=0.004, name='greatsword')
    prism(w, [(-0.2, -0.02), (-1.6, -0.015), (-1.75, 0.0), (-1.6, 0.015), (-0.2, 0.02)], 0.045, m=lava, name='greatsword_fire')
    rig.parts['fire'] = burst_cloud(w, (0, -1.0, 0), 0.4, [glow('flame', (1.0, 0.4, 0.05), 2.0), glow('flame_c', (1.0, 0.8, 0.4), 3.0)], n=12, seed=3, name='fire',
                                    spread=(0.4, 2.2, 0.4))
    rig.parts['fireball'] = orb(rig.joints['handL'], (0, -0.05, -0.18), 0.16, glow('fireball', (1.0, 0.4, 0.06), 2.2), glow('fireball_c', (1.0, 0.8, 0.4), 3.5),
                                name='fireball', rings=False)
    rig.parts['quake'] = burst_cloud(rig.root, (0, -0.6, 0.05), 0.8, [glow('quake', (1.0, 0.4, 0.05), 1.6), mt('rock', (0.12, 0.1, 0.09))], n=16, seed=6,
                                     name='quake', spread=(1.5, 0.8, 0.3))
    rig.parts['boom'] = fire_burst(spine, (0, -0.1, 0.5), 1.1, seed=11)
    rig.parts['smoke'] = burst_cloud(spine, (0, 0, 0.3), 0.8, [mt('smoke', (0.1, 0.09, 0.08), rough=1.0), glow('ember', (1.0, 0.35, 0.05), 1.6)], n=12, seed=9,
                                     name='smoke', spread=(1, 1, 1.5))


def frames_boss_demon_lord():
    wings = {'wingL': (0, -20, 10), 'wingR': (0, 20, -10), 'wingtipL': (0, 40, 0), 'wingtipR': (0, -40, 0)}
    stance = add(wings, {'spine': (8, 0, 0), 'head': (-8, 0, 0), 'shR': (-30, 0, -14), 'elR': (-50, 0, 0), 'wpn': (30, 0, 0), 'shL': (-10, 0, 20),
                         'elL': (-40, 0, 0), 'jaw': (8, 0, 0)})
    walks = [add(upper(stance), w, {'spine': (8, 0, 6 * [1, 0, -1, 0][k])}) for k, w in enumerate(walk(swing=20, knee=28, arm=12))]
    wind = add(stance, {'shR': (-175, 0, -20), 'elR': (-30, 0, 0), 'wpn': (10, 0, 0), 'spine': (-14, 24, 0), 'jaw': (30, 0, 0), 'show': ('fire',)})
    cleave = add(stance, {'shR': (-60, 0, 30), 'elR': (0, 0, 0), 'wpn': (10, 0, 0), 'spine': (24, -24, 0), 'jaw': (35, 0, 0), 'show': ('fire',)})
    follow = add(stance, {'shR': (-15, 0, 40), 'elR': (0, 0, 0), 'spine': (28, -28, 0)})
    throw0 = add(stance, {'shL': (30, 0, 40), 'elL': (-110, 0, 0), 'spine': (-6, -20, 0), 'show': ('fireball',), 'jaw': (30, 0, 0),
                          'wingL': (0, -50, 0), 'wingR': (0, 50, 0)})
    throw1 = add(stance, {'shL': (-110, 0, -10), 'elL': (-10, 0, 0), 'spine': (20, 16, 0), 'jaw': (35, 0, 0)})
    stomp0 = add(stance, {'hipR': (-70, 0, -10), 'knR': (60, 0, 0), 'spine': (-10, 0, 0), 'shL': (-60, 0, 40), 'jaw': (40, 0, 0),
                          'wingL': (0, -60, 0), 'wingR': (0, 60, 0), 'wingtipL': (0, -20, 0), 'wingtipR': (0, 20, 0)})
    stomp1 = add(stance, {'hipR': (-10, 0, -10), 'knR': (20, 0, 0), 'spine': (16, 0, 0), 'show': ('quake',), 'jaw': (40, 0, 0)})
    pain = add(stance, {'spine': (-16, 0, 0), 'head': (-25, 0, 0), 'jaw': (40, 0, 0), 'shL': (20, 0, 40)})
    deaths = boss_death_fire(death_kneel(extra={'wpn': (40, 0, 0), 'jaw': (40, 0, 0), 'wingL': (0, 20, 30), 'wingR': (0, -20, -30)}))
    deaths[0] = add(deaths[0], {'head': (-40, 0, 0), 'spine': (-20, 0, 0), 'shR': (-150, 0, -40), 'shL': (-150, 0, 40)})
    return humanoid_set(stance, walks, [wind, cleave, follow, throw0, throw1, stomp0, stomp1], pain, deaths)


creature('boss_demon_lord', 'bosses', 'Demon lord', 'Demon bosses', build_boss_demon_lord, frames_boss_demon_lord, 2.3, 4.2, tiles=2,
         tags=['boss', 'demon', 'lord', 'giant', 'wings', 'flaming sword', 'hell'], packs=['horror', 'boomer', 'fantasy'], radius=0.85, hit=18.0, stride=0.9,
         pain=0.05, boss=True, keep=4,
         attacks=[melee(0.85, 1.4, [('attack0', 0.6), ('attack1', 0.16, True), ('attack2', 0.45)], 1.4),
                  shoot('volley', [('attack3', 0.6), ('attack4', 0.14, True), ('attack3', 0.25), ('attack4', 0.14, True), ('attack3', 0.25),
                                   ('attack4', 0.14, True), ('attack3', 0.4)], lo=3, cooldown=4.0),
                  melee(0.85, 2.0, [('attack5', 0.6), ('attack6', 0.2, True), ('attack6', 0.5)], 5.0)],
         stats=st(2500, 30, 1.6, 80, 32), voice={'preset': 'demon-lord', 'pitch': 1.0}, extra={'pool_scale': 2.6},
         notes='A towering crimson demon with great horns, bat wings, black war-plate split by glowing seams and a burning greatsword. '
               'Cleaves up close, hurls volleys of hellfire, and stomps the ground to send out a shock of fire. Falls to its knees and bursts into flame.')


# --------------------------------------------------------------------- spider queen
SPIDERS['queen'] = dict(s=2.1, up=0.42, down=0.52, abd=1.35, h=0.3, body=(0.06, 0.03, 0.06), abdc=(0.07, 0.035, 0.07), leg=(0.05, 0.025, 0.05),
                        knee=(0.55, 0.5, 0.4), mark=(0.75, 0.62, 0.15), eye=(1.0, 0.15, 0.05), venom=True, plates=True)
_qb, _qf = make_spider('queen')


def build_boss_spider_queen(rig):
    _qb(rig)
    s = SPIDERS['queen']['s']
    bone = mt('crown', (0.55, 0.5, 0.4), rough=0.5)
    head = rig.joints['head']
    spikes(head, bone, [(math.sin(a) * 0.08 * s, 0.02 * s - math.cos(a) * 0.03 * s, 0.07 * s) for a in (-0.9, -0.45, 0, 0.45, 0.9)], r=0.03 * s, h=0.12 * s,
           tilt=(-20, 0, 0), name='crown')
    sac = mt('eggs', (0.75, 0.72, 0.6), rough=0.6)
    abd = rig.joints['abdomen']
    for k in range(7):
        a = k / 7 * math.tau
        ball(abd, 0.05 * s, (math.cos(a) * 0.12 * s, 0.3 * s + math.sin(a) * 0.05 * s, -0.08 * s + math.sin(a) * 0.08 * s), m=sac, name=f'egg{k}')
    rig.parts['burst'] = burst_cloud(rig.joints['body'], (0, 0.1 * s, 0.1 * s), 0.5 * s, [mt('gore', (0.2, 0.22, 0.04), rough=0.4), sac], n=16, seed=5,
                                     name='burst')


def frames_boss_spider_queen():
    f = _qf()
    f['death1'] = add(f['death1'], {'show': ('burst',)})
    f['death2'] = add(f['death2'], {'show': ('burst',)})
    return f


creature('boss_spider_queen', 'bosses', 'Spider queen', 'Insect bosses', build_boss_spider_queen, frames_boss_spider_queen, 1.0, 3.3, tiles=2, pool=ICHOR,
         blood='ichor', tags=['boss', 'spider', 'queen', 'giant', 'venom', 'eggs'], packs=['horror', 'fantasy', 'survival'], radius=0.95, hit=8.0, stride=0.7,
         pain=0.05, boss=True, keep=2,
         attacks=[swipe(0.95, 0.8, 1.0, t=(0.4, 0.16, 0.35)),
                  shoot('fireball', [('attack0', 0.4), ('attack3', 0.14, True), ('attack0', 0.2), ('attack3', 0.14, True), ('attack0', 0.2),
                                     ('attack3', 0.14, True), ('attack2', 0.3)], lo=2, cooldown=3.5, missile='bolt'),
                  leap([('attack0', 0.45), ('attack1', 0.4, True), ('attack2', 0.3)], lo=3.0, hi=7.0, cooldown=4.0)],
         stats=st(2000, 26, 2.6, 80, 26), voice={'preset': 'spider', 'pitch': 0.7}, extra={'pool_at': 'body', 'pool_scale': 2.8},
         notes='A spider the size of a truck, near-black with bone-white plates, gold markings, a crown of spikes and egg sacs clinging to her abdomen. '
               'Bites, spits strings of venom, and leaps across the room. Bursts open when she dies.')


# --------------------------------------------------------------------- giant mech
def build_boss_mech(rig):
    R_ = robot_mats((0.36, 0.38, 0.33), accent=(0.75, 0.5, 0.04), light=(1.0, 0.15, 0.05))
    m = {'legs': R_['joint'], 'torso': R_['plate'], 'skin': R_['joint'], 'arm': R_['joint'], 'forearm': R_['joint'], 'hand': R_['dark'],
         'shin': R_['joint'], 'feet': R_['dark']}
    hips, spine, head = biped(rig, m, chest=(1.0, 0.7, 0.7), arm_r=0.12, leg_r=0.17, hip_w=0.26, upper=0.5, fore=0.5, thigh=0.7, shin=0.72,
                              torso=1.3, body=False, foot=(0.36, 0.6, 0.18))
    box(hips, (0.7, 0.5, 0.3), (0, 0, 0), m=R_['dark'], bev=0.05, name='pelvis')
    cyl(spine, 0.2, 0.36, (0, 0, 0.18), m=R_['joint'], seg=16, name='waist', axis='Z')
    box(spine, (1.1, 0.8, 0.7), (0, 0.04, 0.66), m=R_['plate'], bev=0.1, name='hull')
    box(spine, (0.5, 0.06, 0.16), (0, -0.37, 0.72), m=R_['black'], bev=0.03, name='cockpit')
    box(spine, (0.44, 0.04, 0.05), (0, -0.4, 0.72), m=R_['light'], bev=0.01, name='sensor_strip')
    for k in range(5):
        box(spine, (0.12, 0.02, 0.06), (-0.4 + k * 0.2, -0.37, 0.98), rot=(0, 35, 0), m=R_['accent'] if k % 2 == 0 else R_['black'], bev=0.005, name=f'hazard{k}')
    # Rocket pods on the shoulders.
    for sx in (-1, 1):
        pod = empty(f'pod{sx}', spine, (sx * 0.4, 0.15, 1.12))
        box(pod, (0.32, 0.4, 0.26), (0, 0, 0), m=R_['plate'], bev=0.04, name=f'pod_box{sx}')
        for r in range(2):
            for c in range(3):
                cyl(pod, 0.035, 0.02, ((c - 1) * 0.09, -0.21, -0.05 + r * 0.1), m=R_['black'], seg=10, name=f'tube{sx}{r}{c}')
    rig.parts['rockets'] = empty('rockets', spine)
    for sx in (-1, 1):
        flash(rig.parts['rockets'], (sx * 0.4, -0.15, 1.12), 0.26, rot=(0, 0, 180), name=f'rocketflash{sx}')
    for side, sx in (('R', -1), ('L', 1)):
        jj = rig.joints
        box(jj['sh' + side], (0.34, 0.38, 0.3), (sx * 0.05, 0, 0.0), m=R_['plate'], bev=0.05, name='shoulder' + side)
        box(jj['hip' + side], (0.3, 0.32, 0.5), (0, -0.02, -0.3), m=R_['plate'], bev=0.05, name='thigh' + side)
        box(jj['kn' + side], (0.28, 0.3, 0.56), (0, -0.04, -0.3), m=R_['plate'], bev=0.05, name='shin' + side)
        ball(jj['kn' + side], 0.13, (0, -0.06, 0), m=R_['dark'], name='knee' + side)
        el = jj['el' + side]
        box(el, (0.3, 0.3, 0.5), (0, 0, -0.28), m=R_['plate'], bev=0.05, name='gunarm' + side)
        for k in range(3):
            a = k / 3 * math.tau
            cyl(el, 0.03, 0.4, (math.cos(a) * 0.06, math.sin(a) * 0.06, -0.7), m=R_['dark'], seg=8, name=f'barrel{side}{k}', axis='Z')
        for o in jj['hand' + side].children:
            o.hide_render = True
    for side in ('R', 'L'):
        rig.parts['gunflash' + side] = flash(rig.joints['el' + side], (0, 0, -0.95), 0.24, rot=(-90, 0, 0), name='gunflash' + side)
    rig.parts['boom'] = fire_burst(spine, (0, -0.1, 0.7), 1.2, seed=13)
    rig.parts['smoke'] = burst_cloud(spine, (0, 0, 0.9), 0.9, [mt('smoke', (0.1, 0.095, 0.09), rough=1.0), glow('ember', (1.0, 0.35, 0.05), 1.6)], n=12, seed=4,
                                     name='smoke', spread=(1, 1, 1.5))
    rig.parts['sparks'] = sparks(spine, (0, -0.4, 0.7), 0.6)


def frames_boss_mech():
    stance = {'shR': (-20, 0, -6), 'elR': (-50, 0, 0), 'shL': (-20, 0, 6), 'elL': (-50, 0, 0), 'hipR': (-6, 0, -4), 'hipL': (-6, 0, 4), 'knR': (14, 0, 0),
              'knL': (14, 0, 0), '@root': (0, 0, -0.02)}
    walks = []
    for k, w in enumerate(walk(swing=18, knee=30, arm=0)):
        walks.append(add(upper(stance), w, {'spine': (0, 0, 6 * [1, 0, -1, 0][k]), '@root': (0, 0, -0.03 * (k % 2))}))
    aim = add(stance, {'shR': (-80, 0, 0), 'elR': (-10, 0, 0), 'shL': (-80, 0, 0), 'elL': (-10, 0, 0)})
    fire_ = add(aim, {'show': ('gunflashR', 'gunflashL')})
    pods = add(stance, {'spine': (-8, 0, 0)})
    launch = add(pods, {'show': ('rockets',)})
    stomp0 = add(stance, {'hipR': (-60, 0, -6), 'knR': (60, 0, 0), 'spine': (-6, 0, 0)})
    stomp1 = add(stance, {'hipR': (-10, 0, -6), 'knR': (16, 0, 0), 'spine': (8, 0, 0), 'show': ('sparks',)})
    pain = add(stance, {'spine': (-10, 0, 8), 'show': ('sparks',)})
    deaths = boss_death_fire(death_kneel(pool=True))
    deaths[0] = add(deaths[0], {'show': ('sparks', 'boom')})
    return humanoid_set(stance, walks, [aim, fire_, pods, launch, stomp0, stomp1], pain, deaths)


creature('boss_giant_mech', 'bosses', 'Giant mech', 'Machine bosses', build_boss_mech, frames_boss_mech, 2.4, 3.2, tiles=2, pool=OIL, blood='oil',
         tags=['boss', 'mech', 'robot', 'giant', 'rockets', 'gatling', 'walker'], packs=['scifi', 'military'], radius=0.95, hit=19.0, stride=0.9, pain=0.05,
         boss=True, keep=5,
         attacks=[gunfire(6, 2.4), rockets(4, 4.0, aim='attack2', flash='attack3', lo=3),
                  melee(0.95, 0.9, [('attack4', 0.5), ('attack5', 0.16, True), ('attack5', 0.4)], 3.0)],
         stats=st(3000, 12, 1.4, 70, 34), voice={'preset': 'mech', 'pitch': 0.8}, icon='idle_r1', extra={'pool_scale': 2.6, 'pool_at': 'hips'},
         notes='A two-storey walking war machine in olive plate with hazard stripes, a red sensor strip, three-barrel guns for forearms and rocket pods '
               'on both shoulders. Sprays bullets, launches rocket volleys and stamps anyone close. Explodes and crashes to its knees.')


# --------------------------------------------------------------------- mutant titan
def build_boss_mutant_titan(rig):
    skin = mt('skin', (0.55, 0.42, 0.4), rough=0.5)
    dark = mt('skin_dark', (0.3, 0.2, 0.2), rough=0.6)
    raw = mt('raw', (0.45, 0.1, 0.1), rough=0.35)
    bone = mt('bone', (0.65, 0.6, 0.48), rough=0.5)
    steel = mt('steel', (0.3, 0.31, 0.33), 0.85, 0.35)
    tox = glow('tox', (0.5, 1.0, 0.15), 1.6, base=(0.3, 0.6, 0.05))
    eye = glow('eye', (1.0, 0.7, 0.2), 2.2)
    m = skin_set(skin, dark, cloth=skin, cloth2=mt('pants', (0.22, 0.24, 0.26), rough=0.9), feet=dark)
    m['torso'] = skin
    hips, spine, head = biped(rig, m, chest=(0.9, 0.56, 0.6), arm_r=0.15, leg_r=0.18, hip_w=0.18, upper=0.5, fore=0.52, thigh=0.56, shin=0.58, torso=1.3,
                              hands='box')
    ball(spine, 0.4, (0.1, 0.06, 0.78), scale=(1.3, 0.95, 0.7), m=skin, name='shoulders')
    lumps(spine, raw, (0, 0.05, 0.6), (0.45, 0.3, 0.35), 10, size=(0.06, 0.1), seed=21, back_only=True)
    # A second, smaller head grown out of the left shoulder.
    h2 = rig.joint('head2', spine, (0.34, -0.02, 0.95), (0, 20, -10))
    ball(h2, 0.1, (0, 0, 0.08), scale=(0.9, 1.0, 1.1), m=skin, name='head2')
    eyes(h2, eye, y=-0.09, z=0.1, dx=0.035, r=0.012)
    box(h2, (0.06, 0.03, 0.03), (0, -0.09, 0.03), m=dark, bev=0.008, name='mouth2')
    # The right arm has become a huge bone blade.
    el = rig.joints['elR']
    ball(el, 0.24, (0, 0, -0.24), scale=(1.0, 1.0, 1.4), m=skin, name='arm_mass')
    for o in rig.joints['handR'].children:
        o.hide_render = True
    prism(el, [(0.0, -0.4), (-0.08, -0.6), (-0.04, -1.25), (0.06, -1.0), (0.1, -0.4)], 0.05, m=bone, name='bone_blade')
    # Tanks and tubes plugged into its back.
    for sx in (-1, 1):
        t = empty(f'tank{sx}', spine, (sx * 0.2, 0.34, 0.62))
        cyl(t, 0.1, 0.4, (0, 0, 0), m=steel, seg=14, name=f'tank{sx}', axis='Z')
        cyl(t, 0.085, 0.3, (0, -0.02, 0), m=tox, seg=14, name=f'tank_glass{sx}', axis='Z')
        rod(spine, (sx * 0.2, 0.3, 0.84), (sx * 0.1, 0.2, 1.0), 0.03, m=dark, name=f'hose{sx}')
    ball(head, 0.13, (0, -0.04, 0.06), m=skin, name='skull')
    box(head, (0.16, 0.1, 0.08), (0, -0.1, -0.02), m=dark, bev=0.02, name='jaw')
    eyes(head, eye, y=-0.16, z=0.08, dx=0.045, r=0.016)
    box(head, (0.1, 0.03, 0.03), (0, -0.16, -0.01), m=raw, bev=0.008, name='mouth')
    rig.parts['tox'] = orb(rig.joints['handL'], (0, -0.06, -0.16), 0.13, glow('toxball', (0.5, 1.0, 0.15), 1.6), glow('toxball_c', (0.85, 1.0, 0.5), 2.6),
                           name='tox', rings=False)
    rig.parts['quake'] = burst_cloud(rig.root, (0, -0.6, 0.05), 0.8, [mt('rock', (0.2, 0.18, 0.16)), mt('dust', (0.4, 0.38, 0.33), rough=1.0)], n=16, seed=6,
                                     name='quake', spread=(1.5, 0.8, 0.3))
    rig.parts['gore'] = burst_cloud(spine, (0, -0.1, 0.6), 1.0, [raw, skin, tox], n=18, seed=3, name='gore')


def frames_boss_mutant_titan():
    stance = {'spine': (12, 0, 0), 'neck': (14, 0, 0), 'head': (-20, 0, 0), 'shR': (-20, 0, -18), 'elR': (-30, 0, 0), 'shL': (-10, 0, 20), 'elL': (-30, 0, 0),
              'hipR': (-6, 0, -8), 'hipL': (-6, 0, 8), 'knR': (14, 0, 0), 'knL': (14, 0, 0), 'head2': (0, 0, 0)}
    walks = [add(upper(stance), w, {'spine': (12, 0, 8 * [1, 0, -1, 0][k]), 'head2': (0, 10 * [1, 0, -1, 0][k], 0)})
             for k, w in enumerate(walk(swing=16, knee=28, arm=14))]
    wind = add(stance, {'shR': (-170, 0, -30), 'elR': (-30, 0, 0), 'spine': (-10, 24, 0)})
    slash = add(stance, {'shR': (-60, 0, 30), 'elR': (0, 0, 0), 'spine': (26, -24, 0)})
    follow = add(stance, {'shR': (-20, 0, 40), 'spine': (30, -26, 0)})
    throw0 = add(stance, {'shL': (30, 0, 30), 'elL': (-110, 0, 0), 'spine': (-6, -20, 0), 'show': ('tox',)})
    throw1 = add(stance, {'shL': (-110, 0, -10), 'elL': (-10, 0, 0), 'spine': (20, 16, 0)})
    leap0 = add(stance, {'@root': (0, 0, -0.18), 'knR': (60, 0, 0), 'knL': (60, 0, 0), 'hipR': (-50, 0, -10), 'hipL': (-50, 0, 10), 'spine': (30, 0, 0)})
    land = add(stance, {'knR': (40, 0, 0), 'knL': (40, 0, 0), 'hipR': (-40, 0, -10), 'hipL': (-40, 0, 10), 'spine': (40, 0, 0), 'shR': (-80, 0, 0),
                        'shL': (-80, 0, 0), '@root': (0, 0, -0.12), 'show': ('quake',)})
    pain = add(stance, {'spine': (-6, 0, 0), 'head': (-35, 0, 0), 'head2': (-30, 0, 20)})
    deaths = death_fall(side=1)
    deaths[0] = add(deaths[0], {'head': (-40, 0, 0), 'show': ('gore',)})
    deaths[1] = add(deaths[1], {'show': ('gore',)})
    return humanoid_set(stance, walks, [wind, slash, follow, throw0, throw1, leap0, land], pain, deaths)


creature('boss_mutant_titan', 'bosses', 'Mutant titan', 'Mutant bosses', build_boss_mutant_titan, frames_boss_mutant_titan, 2.2, 3.1, tiles=2,
         tags=['boss', 'mutant', 'giant', 'two heads', 'bone blade', 'toxic'], packs=['horror', 'scifi', 'survival'], radius=0.85, hit=17.6, stride=0.8,
         pain=0.05, boss=True, keep=3,
         attacks=[melee(0.85, 1.2, [('attack0', 0.55), ('attack1', 0.16, True), ('attack2', 0.4)], 1.4),
                  shoot('fireball', [('attack3', 0.6), ('attack4', 0.18, True), ('attack4', 0.35)], lo=3, cooldown=3.2, missile='bolt'),
                  leap([('attack5', 0.5), ('attack6', 0.45, True), ('attack6', 0.5)], lo=4, hi=10, cooldown=6.0)],
         stats=st(2400, 32, 1.7, 80, 28), voice={'preset': 'mutant', 'pitch': 0.6}, extra={'pool_scale': 2.6},
         notes='A lab-grown giant: a second head grows from its shoulder, its right arm ends in a great bone blade and glowing green tanks feed '
               'tubes into its back. Slashes, hurls toxic globs and leaps to crash down on you. Bursts apart when it falls.')


# --------------------------------------------------------------------- dragon
DRAGON_P = dict(s=2.3, h=0.6, cy=-0.26, ry=0.3, chest=(0.22, 0.3, 0.24), mid=(0.2, 0.3, 0.2), rump=(0.2, 0.24, 0.2), front=(0.24, 0.22, 0.09),
                hind=(0.28, 0.24, 0.14), leg_r=(0.075, 0.09), paws={'F': (0.2, -0.4), 'H': (0.19, 0.5)}, paw_z=0.05, stride=0.32, neck_z=0.16, paw=1.2)


def build_boss_dragon(rig):
    P = DRAGON_P
    s = P['s']
    scale = mt('scale', (0.12, 0.24, 0.1), rough=0.45)
    belly = mt('belly', (0.55, 0.48, 0.3), rough=0.55)
    dark = mt('scale_dark', (0.04, 0.08, 0.035), rough=0.5)
    horn = mt('horn', (0.5, 0.45, 0.35), rough=0.45)
    mem = mt('membrane', (0.2, 0.12, 0.06), rough=0.6)
    eye = glow('eye', (1.0, 0.75, 0.1), 2.4)
    body, chest, rump, neck, head = quad_body(rig, P, scale, dark, belly=belly, claw_m=horn)
    spikes(body, horn, [(0, -0.3 * s + k * 0.12 * s, 0.2 * s) for k in range(6)], r=0.03 * s, h=0.1 * s, tilt=(40, 0, 0), name='ridge')
    # A long neck: the head joint moved out and up, with segments in between.
    hp = Vector((0, -0.34 * s, 0.34 * s))
    head.location = hp
    rig.rest['head'] = (hp.copy(), Vector((0, 0, 0)))
    for k in range(4):
        t = (k + 0.5) / 4
        ball(neck, 0.075 * s * (1.1 - t * 0.3), tuple(hp * t), m=scale, name=f'neckseg{k}')
        cyl(neck, 0.014 * s, 0.07 * s, tuple(hp * t + Vector((0, 0.02 * s, 0.07 * s))), rot=(40, 0, 0), m=horn, r2=0.002, seg=6, name=f'neckspike{k}', axis='Z')
    ball(head, 0.1 * s, (0, -0.02 * s, 0.02 * s), scale=(0.85, 1.2, 0.8), m=scale, name='skull')
    box(head, (0.11 * s, 0.2 * s, 0.07 * s), (0, -0.17 * s, 0.0), m=scale, bev=0.02 * s, name='snout')
    jaw = rig.joint('jaw', head, (0, -0.04 * s, -0.04 * s))
    box(jaw, (0.1 * s, 0.22 * s, 0.035 * s), (0, -0.12 * s, -0.01 * s), m=belly, bev=0.01 * s, name='jaw')
    for sx in (-1, 1):
        ball(head, 0.016 * s, (sx * 0.06 * s, -0.08 * s, 0.05 * s), m=eye, name=f'eye{sx}')
        for k in range(4):
            cyl(jaw, 0.006 * s, 0.03 * s, (sx * 0.04 * s, -0.06 * s - k * 0.04 * s, 0.015 * s), m=horn, r2=0.001, seg=5, name=f'tooth{sx}{k}', axis='Z')
    horns(head, horn, at=(0.05 * s, 0.04 * s, 0.06 * s), rot=(-70, -15, 0), seg=((0.025 * s, 0.14 * s, 0.016 * s), (0.016 * s, 0.12 * s, 0.002)), bend=(-25, 0, 0))
    for side in ('R', 'L'):
        wing(rig, chest, side, (0.12 * s, 0.05 * s, 0.16 * s), 1.4 * s, 0.6 * s, mem, horn, 'bat')
    tail = tentacle(rig, rump, 'tail', (0, 0.2 * s, 0.02 * s), (-100, 0, 0), 6, 0.9 * s, 0.09 * s, 0.015 * s, scale)
    prism(tail, [(0.0, 0.0), (0.06 * s, 0.1 * s), (0.0, 0.22 * s), (-0.06 * s, 0.1 * s)], 0.012 * s, loc=(0, 0, 0.1 * s), m=horn, name='tail_blade')
    rig.parts['breath'] = burst_cloud(jaw, (0, -0.5 * s, 0.0), 0.25 * s, [glow('flame', (1.0, 0.4, 0.05), 2.0), glow('flame_c', (1.0, 0.8, 0.4), 3.0)], n=16,
                                      seed=2, name='breath', spread=(0.5, 2.2, 0.5))
    rig.parts['boom'] = fire_burst(body, (0, 0, 0.1 * s), 0.6 * s, seed=8)


def frames_boss_dragon():
    P = DRAGON_P
    fold = {'wingL': (0, -20, 30), 'wingR': (0, 20, -30), 'wingtipL': (0, 80, 0), 'wingtipR': (0, -80, 0)}
    stance = add(fold, {'neck': (-10, 0, 0), 'head': (20, 0, 0), 'jaw': (8, 0, 0), **curl('tail', 6, 6)})
    pw = quad_paws(P)
    breathe0 = add(stance, pw, {'neck': (-30, 0, 0), 'head': (-10, 0, 0), 'jaw': (10, 0, 0), 'wingL': (0, -50, 0), 'wingR': (0, 50, 0)})
    breathe1 = add(stance, pw, {'neck': (6, 0, 0), 'head': (30, 0, 0), 'jaw': (40, 0, 0), 'show': ('breath',)})
    bite0 = add(stance, pw, {'neck': (-20, 0, 0), 'head': (0, 0, 0), 'jaw': (40, 0, 0)})
    bite1 = add(stance, pw, {'neck': (20, 0, 0), 'head': (30, 0, 0), 'jaw': (5, 0, 0), '@body': (0, -0.15, -0.05)})
    tail0 = add(stance, pw, {**curl('tail', 6, 0, 20), 'body': (0, 0, 20), 'neck': (0, 0, -20)})
    tail1 = add(stance, pw, {**curl('tail', 6, 0, -25), 'body': (0, 0, -20), 'neck': (0, 0, 20)})
    pain = add(stance, pw, {'neck': (-40, 0, 0), 'jaw': (40, 0, 0), 'wingL': (0, -40, 0), 'wingR': (0, 40, 0)})
    deaths = quad_death(P, extra={'jaw': (30, 0, 0), 'wingL': (0, 10, 10), 'wingR': (0, -10, -10)})
    deaths[0] = add(deaths[0], {'neck': (-40, 0, 0), 'jaw': (45, 0, 0), 'wingL': (0, -70, 0), 'wingR': (0, 70, 0), 'show': ('boom',)})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    return quad_frames(P, stance, 'walk', [breathe0, breathe1, bite0, bite1, tail0, tail1], pain, deaths,
                       walk_extra=lambda k: {**curl('tail', 6, 6, 8 * [1, 0, -1, 0][k]), 'neck': (0, 0, 4 * [1, 0, -1, 0][k])})


creature('boss_dragon', 'bosses', 'Dragon', 'Dragons', build_boss_dragon, frames_boss_dragon, 2.0, 5.2, tiles=3, pool=BLOOD,
         tags=['boss', 'dragon', 'wings', 'fire breath', 'giant', 'scales'], packs=['fantasy', 'ancient'], radius=1.2, hit=16.0, stride=0.9, pain=0.05,
         boss=True, keep=4,
         attacks=[shoot('fireball', [('attack0', 0.6), ('attack1', 0.12, True), ('attack1', 0.12, True), ('attack1', 0.12, True), ('attack1', 0.12, True),
                                     ('attack0', 0.4)], lo=2.5, cooldown=3.5, missile='fire'),
                  melee(1.2, 0.9, [('attack2', 0.4), ('attack3', 0.16, True), ('attack2', 0.3)], 1.2),
                  melee(1.2, 1.8, [('attack4', 0.4), ('attack5', 0.2, True), ('attack4', 0.3)], 3.0)],
         stats=st(3500, 30, 1.8, 75, 34), voice={'preset': 'dragon', 'pitch': 1.0}, icon='idle_r1', extra={'pool_at': 'body', 'pool_scale': 3.0},
         notes='A green-scaled dragon with folded bat wings, a long spiked neck and tail, swept-back horns and a pale belly. Breathes long streams of fire, '
               'bites, and sweeps its bladed tail at anyone beside it. Collapses in a burst of flame.')


# ===================================================================== SWARMS
# Many small creatures drawn as one: they mill about, surge forward to bite, and
# scatter dead when the swarm is destroyed.

SWARMS = {
    'spiders': dict(n=14, r=0.035, legs=True, body=(0.08, 0.06, 0.05), eye=(1.0, 0.15, 0.05), spread=0.42, fly=False),
    'flies': dict(n=26, r=0.02, legs=False, body=(0.05, 0.06, 0.03), eye=(0.6, 0.1, 0.05), spread=0.45, fly=True),
    'ticks': dict(n=16, r=0.03, legs=True, body=(0.3, 0.12, 0.1), eye=None, spread=0.4, fly=False),
    'scorpions': dict(n=12, r=0.034, legs=True, body=(0.22, 0.14, 0.06), eye=None, spread=0.42, fly=False, extra='tail'),
    'larvae': dict(n=16, r=0.03, legs=False, body=(0.62, 0.56, 0.45), eye=None, spread=0.4, fly=False, extra='grub'),
    'aliens': dict(n=12, r=0.036, legs=True, body=(0.12, 0.25, 0.24), eye=(0.4, 1.0, 0.3), spread=0.42, fly=False, extra='spine'),
    'cinders': dict(n=12, r=0.036, legs=True, body=(0.4, 0.08, 0.05), eye=(1.0, 0.7, 0.1), spread=0.42, fly=False, extra='horns'),
    'hands': dict(n=11, r=0.05, legs=False, body=(0.4, 0.39, 0.31), eye=None, spread=0.42, fly=False, extra='hand'),
}


def make_swarm(kind):
    W = SWARMS[kind]
    rnd = random.Random(5)
    lay = []  # (x, y, z, turn, size) for each small creature, shared by the build and the poses
    for k in range(W['n']):
        a = rnd.uniform(0, math.tau)
        d = W['spread'] * math.sqrt(rnd.uniform(0.05, 1))
        z = rnd.uniform(0.15, 0.7) if W['fly'] else W['r'] * 0.8
        lay.append((math.cos(a) * d, math.sin(a) * d * 0.8, z, rnd.uniform(-40, 40) + 180 * (rnd.random() < 0.15), W['r'] * rnd.uniform(0.8, 1.25)))

    def build(rig):
        body_m = mt('body', W['body'], rough=0.5)
        leg_m = mt('legs', tuple(c * 0.6 for c in W['body']), rough=0.6)
        wing_m = mt('wing', (0.3, 0.32, 0.32), 0.0, 0.4, spec=0.3)
        eye = glow('eye', W['eye'], 1.6) if W['eye'] else None
        rig.joint('body', rig.root, (0, 0, 0))
        for k, (x, y, z, turn, r) in enumerate(lay):
            j = rig.joint(f'bug{k}', rig.joints['body'], (x, y, z), (0, 0, turn))
            if W.get('extra') != 'hand':
                ball(j, r, (0, 0.2 * r, 0), scale=(0.85, 1.3, 0.7), m=body_m, name=f'b{k}')
                ball(j, r * 0.6, (0, -r * 1.1, 0), m=body_m, name=f'h{k}')
            if eye is not None:
                ball(j, r * 0.25, (0, -r * 1.6, r * 0.2), m=eye, name=f'e{k}')
            if W['legs']:
                for sx in (-1, 1):
                    for i in range(3 if kind == 'ticks' else 4):
                        rod(j, (sx * r * 0.5, (i - 1.5) * r * 0.5, 0), (sx * r * 2.0, (i - 1.5) * r * 0.9, -r * 0.8), r * 0.12, m=leg_m, name=f'l{k}{sx}{i}')
            elif W['fly']:
                for sx in (-1, 1):
                    blob(j, r * 1.1, (sx * r * 0.9, 0.3 * r, r * 0.5), scale=(1.0, 0.5, 0.08), rot=(0, sx * -25, 0), m=wing_m, name=f'w{k}{sx}')
            ex = W.get('extra')
            if ex == 'tail':  # a tail curled up over the back, and two pincers
                for i, (yy, zz, rr) in enumerate(((1.3, 0.5, 0.5), (1.9, 1.2, 0.42), (1.7, 1.9, 0.35))):
                    ball(j, r * rr, (0, r * yy, r * zz), m=body_m, name=f't{k}{i}')
                for sx in (-1, 1):
                    ball(j, r * 0.45, (sx * r * 0.75, -r * 1.75, 0), scale=(1, 1.4, 0.6), m=body_m, name=f'c{k}{sx}')
            elif ex == 'grub':  # a fat segmented maggot with a red mouth
                for i in range(3):
                    ball(j, r * (0.85 - i * 0.15), (0, r * (0.9 + i * 0.8), -r * 0.05 * i), scale=(1, 0.9, 0.85), m=body_m, name=f'g{k}{i}')
                ball(j, r * 0.3, (0, -r * 1.55, 0), m=mt('maw', (0.45, 0.04, 0.03), rough=0.4), name=f'm{k}')
            elif ex == 'horns':
                for sx in (-1, 1):
                    cyl(j, r * 0.18, r * 0.9, (sx * r * 0.3, -r * 1.1, r * 0.6), rot=(-30, sx * 20, 0), m=leg_m, r2=r * 0.02, seg=5, name=f'hn{k}{sx}', axis='Z')
            elif ex == 'spine':
                for i in range(3):
                    cyl(j, r * 0.12, r * 0.8, (0, r * (0.6 - i * 0.6), r * 0.6), rot=(30, 0, 0), m=leg_m, r2=r * 0.02, seg=5, name=f'sp{k}{i}', axis='Z')
            elif ex == 'hand':  # a severed hand walking on its fingertips, a raw stump at the wrist
                box(j, (r * 1.5, r * 1.7, r * 0.55), (0, 0, r * 1.0), rot=(-10, 0, 0), m=body_m, bev=r * 0.2, name=f'palm{k}')
                for i in range(4):
                    x_ = (i - 1.5) * r * 0.42
                    rod(j, (x_, -r * 0.8, r * 1.05), (x_ * 1.25, -r * 1.5, r * 1.35), r * 0.17, m=body_m, name=f'fa{k}{i}')
                    rod(j, (x_ * 1.25, -r * 1.5, r * 1.35), (x_ * 1.4, -r * 2.0, 0.0), r * 0.15, m=body_m, r2=r * 0.1, name=f'fb{k}{i}')
                    ball(j, r * 0.11, (x_ * 1.4, -r * 2.0, r * 0.06), m=leg_m, name=f'nail{k}{i}')
                rod(j, (r * 0.7, -r * 0.2, r * 0.95), (r * 1.6, -r * 0.9, 0.0), r * 0.18, m=body_m, r2=r * 0.12, name=f'th{k}')
                cyl(j, r * 0.45, r * 0.55, (0, r * 1.05, r * 1.0), m=body_m, seg=8, name=f'wr{k}', axis='Y')
                cyl(j, r * 0.4, r * 0.06, (0, r * 1.34, r * 1.0), m=mt('stump', (0.38, 0.04, 0.03), rough=0.4), seg=8, name=f'st{k}', axis='Y')
                ball(j, r * 0.14, (0, r * 1.38, r * 1.0), m=mt('bone', (0.8, 0.75, 0.62), rough=0.5), name=f'bn{k}')

    def frames():
        rnd = random.Random(9)
        jit = [[(rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-30, 30)) for _ in range(W['n'])] for _ in range(8)]

        def mill(f, amt=0.05, fwd=0.0, gather=1.0, drop=False):
            p = {'body': (0, 0, 0), '@body': (0, -fwd, 0)}
            for k in range(W['n']):
                dx, dy, dz, rz = jit[f][k]
                p[f'@bug{k}'] = (dx * amt, dy * amt - fwd * 0.3 * (k % 3), (dz * amt * (1.5 if W['fly'] else 0)))
                p[f'bug{k}'] = (0, 0, rz) if not drop else (0, 180, rz)
            return p
        frames = {'idle': mill(0)}
        for k in range(4):
            frames[f'walk{k}'] = mill(k + 1, 0.06, 0.03 * (k % 2))
        frames['attack0'] = mill(5, 0.04, 0.06)
        frames['attack1'] = mill(6, 0.08, 0.18)
        frames['attack2'] = mill(7, 0.05, 0.08)
        frames['pain'] = mill(3, 0.08)  # (a small scatter: wider and the outermost ones leave the picture)
        frames['death0'] = mill(2, 0.1)
        frames['death1'] = mill(4, 0.15, drop=not W['fly'])
        # dead ones lie on the floor, belly up (flies drop out of the air first)
        fall = {f'@bug{k}': (jit[0][k][0] * 0.2, jit[0][k][1] * 0.2, (lay[k][4] * 0.8 - lay[k][2]) if W['fly'] else 0) for k in range(W['n'])}
        frames['death2'] = add(mill(1, 0.0, drop=True), fall)
        frames['death3'] = add(mill(1, 0.0, drop=True), fall, {'show': ('pool',)})
        frames['death4'] = frames['death3']
        return frames
    return build, frames


SWARM_INFO = {
    'spiders': dict(id='bug_spider_swarm', name='Spider swarm', fam='Swarms', tags=['spiders', 'swarm', 'small', 'many'], packs=['horror', 'survival', 'fantasy'],
                    stats=st(40, 6, 2.6, 90, 12), voice=('swarm', 1.0), notes='A carpet of small dark spiders with red eyes, scuttling as one. Surges over you and bites.'),
    'flies': dict(id='bug_fly_swarm', name='Insect swarm', fam='Swarms', tags=['flies', 'insects', 'swarm', 'flying', 'cloud'], packs=['horror', 'survival'],
                  stats=st(30, 4, 3.0, 90, 14), voice=('swarm', 1.2), notes='A buzzing cloud of fat black flies. Flies at you and stings; hard to hit, easy to kill.'),
    'scorpions': dict(id='bug_scorpion_swarm', name='Scorpion swarm', fam='Swarms', tags=['scorpions', 'swarm', 'small', 'many', 'desert'],
                      packs=['survival', 'ancient', 'horror'], stats=st(45, 7, 2.4, 90, 12), voice=('swarm', 0.9),
                      notes='A scuttling carpet of small dark brown scorpions, tails raised. Swarms over you and stings.'),
    'larvae': dict(id='bug_larva_swarm', name='Flesh-eating larvae', fam='Swarms', tags=['larvae', 'maggots', 'grubs', 'swarm', 'gore'],
                   packs=['horror', 'survival'], stats=st(30, 5, 1.6, 95, 10), voice=('swarm', 0.7),
                   notes='A writhing heap of fat pale maggots with red mouths, as big as fingers. Slow, but they eat whatever they reach.'),
    'aliens': dict(id='alien_swarm', name='Alien swarm', fam='Swarms', tags=['alien', 'swarm', 'small', 'many', 'glowing eyes'], packs=['scifi', 'horror'],
                   stats=st(45, 7, 2.8, 95, 14), voice=('swarm', 1.1), pack='aliens', pool=GREEN,
                   notes='A pack of hand-sized teal alien crawlers with spiny backs and glowing green eyes, moving as one.'),
    'cinders': dict(id='demon_cinder_swarm', name='Hellspawn swarm', fam='Swarms', tags=['demon', 'hellspawn', 'swarm', 'small', 'horns'], packs=['horror', 'boomer'],
                 stats=st(50, 7, 2.6, 95, 14), voice=('swarm', 0.8), pack='demons', pool=BLOOD,
                 notes='A scurrying mob of tiny red horned hell-crawlers with yellow eyes. Pours over you, biting.'),
    'ticks': dict(id='bug_tick_swarm', name='Parasite swarm', fam='Swarms', tags=['ticks', 'parasites', 'swarm', 'blood'], packs=['horror', 'survival', 'scifi'],
                  stats=st(35, 5, 2.4, 95, 12), voice=('swarm', 0.9), notes='A crawling mass of swollen red-brown ticks that latch on and feed.'),
}
for _k, _i in SWARM_INFO.items():
    b, f = make_swarm(_k)
    fly_ = SWARMS[_k]['fly']
    creature(_i['id'], _i.get('pack', 'insects'), _i['name'], _i['fam'], b, f, 0.75 if fly_ else 0.12, 1.6, pool=_i.get('pool', ICHOR),
             blood='blood' if _i.get('pool') is BLOOD else 'ichor', moves='fly' if fly_ else 'walk',
             fly={'height': 2} if fly_ else None, tags=_i['tags'], packs=_i['packs'], radius=0.42, hit=4.0 if fly_ else 1.2, stride=0.2, pain=0.2,
             attacks=[melee(0.42, 0.2, [('attack0', 0.25), ('attack1', 0.14, True), ('attack2', 0.25)], 0.5)], stats=_i['stats'],
             voice={'preset': _i['voice'][0], 'pitch': _i['voice'][1]}, extra={'pool_at': 'body', 'pool_scale': 0.8, **({} if fly_ else {'ortho': 1.15})},
             notes=_i['notes'])


# --------------------------------------------------------------------- skeleton brute
def build_undead_skeleton_brute(rig):
    bone, socket, eye = bone_mats(bone=(0.5, 0.46, 0.36), eye=(1.0, 0.35, 0.1))
    hips, spine, head = skeleton_body(rig, bone, socket, eye, thick=1.8)
    rust = mt('rust', (0.22, 0.12, 0.07), 0.6, 0.65)
    for side in ('R', 'L'):
        ball(rig.joints['sh' + side], 0.1, (0, 0, 0.02), scale=(1.2, 1.1, 0.8), m=rust, name='spaulder' + side)
    spikes(rig.joints['shL'], rust, [(0.03, 0, 0.08)], r=0.03, h=0.14, tilt=(0, 20, 0), name='pspike')
    box(hips, (0.34, 0.24, 0.24), (0, 0, -0.08), m=mt('rag', (0.14, 0.1, 0.07), rough=0.95), bev=0.03, name='loin_rag')
    horns(head, bone, at=(0.07, 0.0, 0.19), rot=(-10, -60, 0), seg=((0.03, 0.12, 0.02), (0.02, 0.1, 0.003)), bend=(0, 50, 0))
    club(held(rig, 'R', rot=(-10, 0, 0)), length=0.8, r=(0.035, 0.11), m=mt('bonewood', (0.4, 0.36, 0.28)), studs=rust)


def frames_undead_skeleton_brute():
    stance = {'spine': (14, 0, 0), 'head': (-12, 6, 0), 'shR': (-20, 0, -14), 'elR': (-40, 0, 0), 'shL': (-6, 0, 18), 'elL': (-30, 0, 0),
              'hipR': (-6, 0, -8), 'hipL': (-4, 0, 8), 'knR': (12, 0, 0), 'knL': (10, 0, 0), 'jaw': (14, 0, 0)}
    walks = skeleton_walks(stance, swing=18, knee=30)
    return humanoid_set(stance, walks, [add(stance, {'shR': (-150, 0, -10), 'elR': (-40, 0, 0), 'spine': (-20, 10, 0), 'jaw': (30, 0, 0)}),
                                        add(stance, {'shR': (-60, 0, 10), 'elR': (10, 0, 0), 'spine': (20, -10, 0), 'jaw': (30, 0, 0)}),
                                        add(stance, {'shR': (-10, 0, 14), 'spine': (28, -14, 0)})],
                        add(stance, {'spine': (-14, 0, 0), 'head': (-30, 20, 0), 'jaw': (30, 0, 0)}), skeleton_death())


creature('undead_skeleton_brute', 'undead', 'Skeleton brute', 'Skeletons', build_undead_skeleton_brute, frames_undead_skeleton_brute, 0.92, 1.2,
         pool=None, blood='none', tags=['skeleton', 'brute', 'big', 'club', 'horned'], packs=['fantasy', 'horror', 'ancient'], radius=0.34, hit=7.4, stride=0.4,
         pain=0.15, attacks=[swipe(0.34, 0.65, 1.1, t=(0.45, 0.16, 0.35))], stats=st(200, 26, 1.6, 65, 16), voice={'preset': 'skeleton', 'pitch': 0.8},
         notes='A big, thick-boned horned skeleton in rusted shoulder plates with a studded bone club. Slow, heavy blows.')


# ===================================================================== VARIANTS OF EARLIER BODIES
# New outfits and materials on bodies made above; each is still its own look.

b, f = make_mutant('scientist')
creature('mutant_scientist', 'mutants', 'Mutated scientist', 'Mutated humans', b, f, 0.8, 1.05, tags=['mutant', 'scientist', 'lab coat', 'extra arm', 'lab'],
         packs=['horror', 'scifi'], radius=0.3, hit=6.4, stride=0.36, pain=0.35, attacks=[CLAW(0.3, 0.6)], stats=st(70, 15, 2.0, 75, 16),
         voice={'preset': 'mutant', 'pitch': 1.1}, notes='A scientist whose own experiment got him: lab coat split open over a swollen, boil-covered chest, '
                                                         'one sleeve gone, a third arm out of the ribs, glasses still on.')

creature('fantasy_iron_golem', 'fantasy', 'Iron golem', 'Golems', lambda rig: build_fantasy_golem(rig, 'iron'), frames_fantasy_golem, 1.15, 2.0, pool=OIL,
         blood='oil', tags=['golem', 'iron', 'construct', 'furnace', 'guardian', 'steampunk'], packs=['fantasy', 'ancient'], radius=0.48, hit=9.2, stride=0.4,
         pain=0.04, attacks=[melee(0.48, 0.55, [('attack0', 0.6), ('attack1', 0.18, True), ('attack2', 0.45)], 1.5)], stats=st(800, 38, 1.1, 55, 16),
         voice={'preset': 'golem', 'pitch': 0.8}, extra={'pool_scale': 1.4},
         notes='A riveted iron giant with a glowing furnace grille in its chest and a smoking chimney on its back. Even slower and tougher than the stone golem.')

creature('undead_paladin', 'undead', 'Undead paladin', 'Knights', lambda rig: build_undead_knight(rig, 'paladin'), frames_undead_knight, 0.88, 1.35,
         tags=['knight', 'paladin', 'undead', 'armor', 'shield', 'holy', 'fallen'], packs=['fantasy', 'horror', 'ancient'], radius=0.34, hit=7.0, stride=0.4, pain=0.12,
         attacks=[swipe(0.34, 0.75, 1.0, t=(0.45, 0.14, 0.32))], stats=st(280, 26, 1.6, 65, 18), voice={'preset': 'skeleton', 'pitch': 0.75},
         notes='A fallen holy knight: tarnished silver plate with gold trim, a stained white tabard with a sun badge, a kite shield, and green light in the helm.')

creature('undead_ghost_knight', 'undead', 'Ghost knight', 'Knights', lambda rig: build_undead_knight(rig, 'ghost'), frames_undead_knight, 0.88, 1.35, pool=None,
         blood='none', tags=['knight', 'ghost', 'spirit', 'undead', 'armor', 'pale'], packs=['fantasy', 'horror', 'ancient'], radius=0.32, hit=7.0, stride=0.4,
         pain=0.2, attacks=[swipe(0.32, 0.75, 1.0, t=(0.45, 0.14, 0.32))], stats=st(160, 24, 2.0, 70, 18), voice={'preset': 'ghost', 'pitch': 0.7},
         notes='The ghost of a knight: the same great helm and long sword, but all pale, faintly glowing blue-white with mist trailing off it.')
creature('undead_rustbound_knight', 'undead', 'Rustbound knight', 'Knights', lambda rig: build_undead_knight(rig, 'rustbound'), frames_undead_knight, 0.88, 1.35,
         tags=['rustbound', 'undead', 'knight', 'skull', 'rusted armor', 'sword'], packs=['fantasy', 'horror', 'ancient'], radius=0.32, hit=7.0, stride=0.4,
         pain=0.2, attacks=[swipe(0.32, 0.75, 0.9, t=(0.4, 0.14, 0.3))], stats=st(180, 24, 2.3, 85, 18), voice={'preset': 'skeleton', 'pitch': 0.7},
         notes='A dead knight that will not stay down: rusted, dented plate and a rotted cape over a bare skull with red eye-lights, under an open helm. '
               'Faster and angrier than the black knight; cuts with a long sword.')


# --------------------------------------------------------------------- possessed soldier and scientist
def make_possessed(kind):
    def build(rig):
        skin = mt('skin', (0.42, 0.36, 0.32), rough=0.6)
        vein = mt('vein', (0.05, 0.03, 0.04), rough=0.6)
        eye = glow('eye', (1.0, 0.45, 0.05), 2.4)
        gore = mt('gore', (0.25, 0.02, 0.015), rough=0.4)
        if kind == 'soldier':
            cloth = mt('fatigues', (0.16, 0.18, 0.11), rough=0.9)
            m = skin_set(skin, skin, cloth=cloth, cloth2=cloth, feet=mt('boots', (0.05, 0.045, 0.04), rough=0.7))
            m['arm'] = m['forearm'] = cloth
        else:
            m = skin_set(skin, skin, cloth=mt('shirt', (0.35, 0.42, 0.5), rough=0.9), cloth2=mt('slacks', (0.14, 0.14, 0.15), rough=0.9),
                         feet=mt('shoe', (0.06, 0.05, 0.04), rough=0.6))
        hips, spine, head = biped(rig, m, chest=(0.38, 0.22, 0.3), arm_r=0.058, leg_r=0.085, hip_w=0.09, upper=0.3, fore=0.29)
        head_human(head, skin, eye, socket=mt('socket', (0.02, 0.0, 0.0)), mouth=mt('mouth', (0.05, 0.0, 0.0)), jaw=True)
        if kind == 'soldier':
            vest = mt('vest', (0.1, 0.1, 0.07), rough=0.8)
            box(spine, (0.44, 0.28, 0.32), (0, 0, 0.36), m=vest, bev=0.04, name='vest')
            for x in (-0.11, 0.0, 0.11):
                box(spine, (0.08, 0.05, 0.1), (x, -0.16, 0.26), m=vest, bev=0.015, name=f'pouch{x}')
            ball(head, 0.112, (0, 0.012, 0.15), scale=(1.0, 1.05, 0.7), m=mt('scalp', (0.08, 0.07, 0.06), rough=0.9), name='buzzcut')
            rod(spine, (-0.05, -0.15, 0.54), (0.0, -0.17, 0.42), 0.004, m=mt('chain', (0.5, 0.5, 0.5), 0.9, 0.3), name='tagchain')
            box(spine, (0.03, 0.006, 0.045), (0.0, -0.172, 0.4), m=mt('tag', (0.6, 0.6, 0.6), 0.9, 0.3), bev=0.003, name='dogtag')
            box(spine, (0.12, 0.014, 0.12), (0.12, -0.19, 0.4), m=gore, bev=0.004, name='vest_blood')
        else:
            coat = mt('coat', (0.62, 0.62, 0.6), rough=0.85)
            c = cyl(spine, 0.25, 0.95, (0, 0.01, 0.12), m=coat, r2=0.21, seg=20, name='coat', axis='Z')
            c.scale = (1.0, 0.75, 1.0)
            box(spine, (0.09, 0.02, 0.6), (0, -0.16, 0.25), m=mt('shirt2', (0.35, 0.42, 0.5), rough=0.9), bev=0.005, name='coat_gap')
            for side in ('R', 'L'):
                cyl(rig.joints['sh' + side], 0.07, 0.42, (0, 0, -0.2), m=coat, seg=12, name='coat_sleeve' + side, axis='Z')
            for k, (x, z) in enumerate(((0.1, 0.42), (-0.1, 0.1))):
                box(spine, (0.08, 0.012, 0.09), (x, -0.17, z), m=gore, bev=0.004, name=f'coat_blood{k}')
            for sx in (-1, 1):
                torus(head, 0.022, 0.004, (sx * 0.038, -0.1, 0.12), rot=(90, 0, 0), m=mt('specs', (0.05, 0.05, 0.05), 0.6, 0.3), seg=12, seg2=4, name=f'glasses{sx}')
            for k in range(6):  # thinning grey hair
                cyl(head, 0.022, 0.16, (-0.075 + k * 0.03, 0.05, 0.13), rot=(30, 0, 0), m=mt('hair', (0.4, 0.4, 0.38), rough=0.9), r2=0.01, seg=6, name=f'hair{k}',
                    axis='Z')
        rnd = random.Random(4)
        for parent, n in ((head, 5), (rig.joints['neck'], 3)):
            for k in range(n):
                rod(parent, (rnd.uniform(-0.05, 0.05), -0.08, rnd.uniform(0.0, 0.15)), (rnd.uniform(-0.06, 0.06), -0.085, rnd.uniform(-0.1, 0.1)), 0.006, m=vein,
                    name=f'vein{k}')
        rig.parts['fireball'] = orb(rig.joints['handR'], (0, -0.03, -0.12), 0.07, glow('fire', (1.0, 0.35, 0.05), 2.0), glow('fire_core', (1.0, 0.75, 0.35), 3.2),
                                    name='fireball', rings=False)
    return build


for _k, _n, _t, _note in (('soldier', 'Possessed soldier', ['soldier', 'military', 'vest'],
                           'A soldier in fatigues and a plate vest, gone limp-headed and grey with black veins and burning eyes. Calls up fire in one hand.'),
                          ('scientist', 'Possessed scientist', ['scientist', 'lab coat', 'lab'],
                           'A grey-haired scientist in a bloodied lab coat and glasses, head lolling, black veins and burning eyes. Calls up fire in one hand.')):
    creature(f'demon_possessed_{_k}', 'demons', _n, 'Possessed', make_possessed(_k), frames_demon_possessed, 0.8, 1.0,
             tags=['possessed', 'human', 'demon', 'fire', *_t], packs=['horror', 'scifi' if _k == 'scientist' else 'military'], radius=0.28, hit=6.4, stride=0.3,
             pain=0.35, keep=2, attacks=[fire('fire', cd=2.4, lo=1.6, t=(0.55, 0.16, 0.3), last='attack1'),
                                         melee(0.28, 0.4, [('attack2', 0.16, True), ('idle_r0', 0.3)], 0.8)],
             stats=st(80 if _k == 'soldier' else 65, 14, 1.6, 70, 20), voice={'preset': 'shadow', 'pitch': 1.0 if _k == 'soldier' else 1.15}, notes=_note)


# --------------------------------------------------------------------- ice and shadow elementals
def make_elemental(kind):
    ice = kind == 'ice'

    def build(rig):
        if ice:
            body = mt('ice', (0.5, 0.72, 0.85), 0.0, 0.15, emit=(0.35, 0.6, 0.8), strength=0.35, spec=0.8)
            deep = mt('ice_deep', (0.18, 0.32, 0.45), 0.0, 0.2, spec=0.7)
            core = glow('core', (0.55, 0.9, 1.0), 2.2)
            eye_m = glow('eye', (0.75, 1.0, 1.0), 2.6)
            fx = glow('frost', (0.5, 0.75, 0.95), 0.6)
        else:
            body = mt('shade', (0.1, 0.05, 0.14), rough=0.8, emit=(0.22, 0.08, 0.3), strength=0.35)
            deep = mt('shade_deep', (0.03, 0.015, 0.05), rough=0.9)
            core = glow('core', (0.55, 0.15, 0.85), 1.6)
            eye_m = glow('eye', (0.85, 0.4, 1.0), 2.6)
            fx = mt('smoke', (0.1, 0.05, 0.14), rough=0.9, emit=(0.3, 0.1, 0.45), strength=0.45)
        hips, spine, head = spirit_body(rig, body, deep, length=0.62, top=0.18, bottom=0.22)
        rnd = random.Random(23 if ice else 29)
        if ice:  # a heart of light inside a body of jagged crystals
            ball(spine, 0.14, (0, -0.06, 0.32), scale=(1.0, 0.8, 1.2), m=core, name='heart')
            for parent, n, rad, cz in ((spine, 16, (0.21, 0.16, 0.3), 0.32), (hips, 8, (0.17, 0.15, 0.2), -0.2)):
                for k in range(n):
                    d = (rnd.uniform(-1, 1), rnd.uniform(-0.6, 1), rnd.uniform(-0.3, 1))
                    cyl(parent, rnd.uniform(0.03, 0.06), rnd.uniform(0.12, 0.3), tuple(E.on_ellipsoid((0, 0, cz), rad, d)),
                        rot=(rnd.uniform(-35, 35), rnd.uniform(-35, 35), 0), m=body if k % 3 else deep, r2=0.003, seg=4, name=f'shard{k}', axis='Z')
            ball(head, 0.1, (0, 0, 0.1), scale=(0.85, 0.9, 1.15), m=body, name='head')
            for k in range(5):
                cyl(head, 0.035, 0.24, ((k - 2) * 0.04, 0.03, 0.22), rot=(-12 + (k % 2) * 24, (k - 2) * 12, 0), m=body, r2=0.003, seg=4, name=f'crown{k}', axis='Z')
            for side, sx in (('R', -1), ('L', 1)):
                for k in range(3):
                    cyl(rig.joints['hand' + side], 0.022, 0.16, ((k - 1) * 0.025, -0.01, -0.1), rot=(10, sx * (k - 1) * 12, 0), m=body, r2=0.002, seg=4,
                        name=f'icicle{side}{k}', axis='Z')
        else:  # a hunched shape of smoke with long claws and violet eyes
            ball(spine, 0.12, (0, -0.04, 0.32), scale=(1.0, 0.8, 1.2), m=core, name='heart')
            for parent, n, rad, cz in ((spine, 12, (0.21, 0.17, 0.3), 0.32), (hips, 8, (0.17, 0.15, 0.2), -0.2)):
                for k in range(n):
                    d = (rnd.uniform(-1, 1), rnd.uniform(-0.2, 1), rnd.uniform(-0.3, 1))
                    blob(parent, rnd.uniform(0.07, 0.12), tuple(E.on_ellipsoid((0, 0, cz), rad, d)), scale=(1.0, 1.0, 1.4), m=body if k % 2 else deep, name=f'wisp{k}')
            ball(head, 0.1, (0, 0, 0.1), scale=(0.9, 1.0, 1.1), m=deep, name='head')
            for k in range(4):
                cyl(head, 0.04, 0.26, ((k - 1.5) * 0.04, 0.06, 0.16), rot=(40, (k - 1.5) * 10, 0), m=body, r2=0.004, seg=6, name=f'trail{k}', axis='Z')
            for side, sx in (('R', -1), ('L', 1)):
                for k in range(3):
                    cyl(rig.joints['hand' + side], 0.012, 0.22, ((k - 1) * 0.025, -0.02, -0.12), rot=(18, sx * (k - 1) * 10, 0), m=deep, r2=0.002, seg=5,
                        name=f'talon{side}{k}', axis='Z')
        eyes(head, eye_m, y=-0.09, z=0.12, dx=0.036, r=0.02, scale=(1.3, 1, 0.7))
        spirit_fx(rig, hips, fx)
        rig.parts['charge'] = orb(rig.joints['handR'], (0, -0.04, -0.12), 0.08, glow('ch', (0.5, 0.85, 1.0) if ice else (0.6, 0.2, 0.9), 2.2),
                                  glow('ch_c', (0.9, 1.0, 1.0) if ice else (0.95, 0.75, 1.0), 3.2), name='charge')
    return build


for _k, _n, _note, _voice in (('ice', 'Ice elemental', 'A drifting figure of jagged pale-blue ice crystals round a cold white heart, with icicle fingers. '
                               'Throws ice bolts and slashes; shatters into mist when destroyed.', 'ice-elemental'),
                              ('shadow', 'Shadow elemental', 'A hunched, drifting shape of black-violet smoke with a dim purple heart, long talons and '
                               'slanted violet eyes. Throws shadow bolts and claws.', 'shadow')):
    creature(f'fantasy_{_k}_elemental', 'fantasy', _n, 'Elementals', make_elemental(_k), frames_fantasy_fire_elemental, 0.95, 1.2,
             pool=(0.3, 0.42, 0.5) if _k == 'ice' else (0.05, 0.03, 0.07), blood='none', moves='fly', fly={'height': 1},
             extra={'pool_at': 'root', 'pool_scale': 0.9}, tags=['elemental', _k, 'spirit', 'magic'] + (['frost', 'cold'] if _k == 'ice' else ['dark', 'smoke']),
             packs=['fantasy'] + (['survival'] if _k == 'ice' else ['horror']), radius=0.3, hit=7.6, stride=0.35, pain=0.25, keep=3,
             attacks=[fire('bolt', cd=1.9, lo=1.5, t=(0.45, 0.14, 0.25), last='attack1'),
                      melee(0.3, 0.45, [('attack2', 0.3), ('attack3', 0.14, True), ('idle_r0', 0.25)], 0.8)],
             stats=st(170 if _k == 'ice' else 120, 16, 2.0 if _k == 'ice' else 2.8, 70, 22), voice={'preset': _voice, 'pitch': 1.0}, notes=_note)


# --------------------------------------------------------------------- robed casters
CASTERS = {
    'necromancer': dict(robe=(0.06, 0.08, 0.06), trim=(0.3, 0.45, 0.2), skin=(0.36, 0.38, 0.33), orb=(0.4, 1.0, 0.35), head='skullmask', top='skull',
                        name='Necromancer', fam='Sorcerers', tags=['necromancer', 'death', 'skull', 'staff', 'green'], voice=('lich', 1.2),
                        stats=st(70, 16, 1.6, 60, 22), note='A gaunt sorcerer in black-green robes behind a bone skull mask, with a staff topped by a skull. '
                                                             'Throws green death bolts.'),
    'warlock': dict(robe=(0.16, 0.05, 0.22), trim=(0.55, 0.42, 0.12), skin=(0.42, 0.33, 0.3), orb=(0.75, 0.25, 1.0), head='horned_hood', top='crystal',
                    name='Warlock', fam='Sorcerers', tags=['warlock', 'sorcerer', 'dark magic', 'horns', 'purple'], voice=('cultist', 0.85),
                    stats=st(75, 18, 1.8, 65, 22), note='A sorcerer in deep purple robes with gold trim and a spiked collar, a horned hood hiding all but two '
                                                         'violet eyes, and a staff with a violet crystal. Throws dark bolts.'),
    'wizard': dict(robe=(0.14, 0.17, 0.26), trim=(0.4, 0.4, 0.42), skin=(0.4, 0.42, 0.36), orb=(0.35, 0.85, 1.0), head='hat_beard', top='crook',
                   name='Cursed wizard', fam='Sorcerers', tags=['wizard', 'cursed', 'pointed hat', 'beard', 'staff'], voice=('lich', 1.0),
                   stats=st(65, 18, 1.5, 60, 24), note='An old wizard gone wrong: grey-green skin, a long grey beard, a battered pointed hat, tattered blue robes '
                                                        'and a crooked staff with a pale blue light. Throws cold bolts.'),
    'demon': dict(robe=(0.1, 0.03, 0.02), trim=(0.6, 0.3, 0.05), skin=(0.5, 0.12, 0.07), orb=(1.0, 0.45, 0.05), head='demon', top='brazier',
                  name='Demon sorcerer', fam='Sorcerers', tags=['demon', 'sorcerer', 'caster', 'horns', 'fire', 'robe'], voice=('demon', 1.1),
                  stats=st(110, 20, 1.8, 70, 22), note='A red-skinned horned demon in black and orange robes, with a staff carrying a burning iron brazier. '
                                                       'Throws fireballs and burns anyone close.'),
    'priest': dict(robe=(0.06, 0.05, 0.05), trim=(0.6, 0.46, 0.12), skin=(0.48, 0.36, 0.3), orb=(1.0, 0.35, 0.1), head='mitre', top='censer',
                   name='Cultist priest', fam='Cultists', tags=['cultist', 'priest', 'robe', 'mitre', 'fire', 'leader'], voice=('cultist', 0.8),
                   stats=st(90, 16, 1.7, 60, 22), note='A cult priest in black robes with heavy gold trim and a tall pointed hat with a red eye on it, swinging a '
                                                       'smoking censer on his staff. Throws fire.'),
}


def make_caster(kind):
    C = CASTERS[kind]

    def build(rig):
        skin = mt('skin', C['skin'], rough=0.6)
        rb = mt('robe', C['robe'], rough=0.9)
        trim = mt('trim', C['trim'], 0.8 if kind in ('warlock', 'priest', 'demon') else 0.0, 0.45)
        dark = mt('dark', tuple(c * 0.45 for c in C['robe']), rough=0.9)
        void = mt('void', (0.01, 0.0, 0.0), rough=1.0)
        m = skin_set(skin, skin, cloth=rb, cloth2=rb, feet=dark)
        m['arm'] = m['forearm'] = rb
        hips, spine, head = biped(rig, m, chest=(0.36, 0.22, 0.3) if kind != 'demon' else (0.42, 0.25, 0.32), arm_r=0.058, leg_r=0.08, hip_w=0.085, upper=0.3,
                                  fore=0.29, hands='claw' if kind == 'demon' else 'box')
        robe(spine, rb, top=0.2, bottom=0.31, length=1.0, z=-0.32)
        box(spine, (0.05, 0.012, 0.9), (0, -0.215, -0.1), m=trim, bev=0.004, name='robe_trim')
        box(spine, (0.38, 0.23, 0.12), (0, 0.0, 0.57), m=rb, bev=0.03, name='mantle')
        for side in ('R', 'L'):
            cyl(rig.joints['sh' + side], 0.065, 0.3, (0, 0, -0.16), m=rb, r2=0.105, seg=10, name='sleeve' + side, axis='Z')
            torus(rig.joints['el' + side], 0.1, 0.012, (0, 0, -0.16), m=trim, seg=12, seg2=4, name='cuff' + side)
        eye = glow('eye', C['orb'], 2.4)
        hd = C['head']
        if hd == 'skullmask':
            head_human(head, skin, eye, socket=void, r=0.105)
            hood(head, rb, void, deep=False)
            ball(head, 0.09, (0, -0.045, 0.1), scale=(0.95, 0.75, 1.1), m=mt('bone', (0.62, 0.58, 0.48), rough=0.6), name='mask')
            eyes(head, eye, y=-0.112, z=0.12, dx=0.034, r=0.017, socket=void)
            box(head, (0.06, 0.01, 0.018), (0, -0.112, 0.05), m=void, bev=0.003, name='mask_teeth')
        elif hd == 'horned_hood':
            hood(head, rb, void, eye=eye)
            horns(head, trim, at=(0.08, 0.02, 0.2), rot=(-30, -50, 0), seg=((0.025, 0.12, 0.015), (0.015, 0.1, 0.002)), bend=(0, 45, 0))
            for k in range(7):
                a = (k - 3) / 3 * 1.1
                cyl(spine, 0.018, 0.14, (math.sin(a) * 0.18, math.cos(a) * 0.08 - 0.02, 0.66), rot=(-25 * math.cos(a), 25 * math.sin(a), 0), m=trim, r2=0.002,
                    seg=6, name=f'collar{k}', axis='Z')
        elif hd == 'hat_beard':
            head_human(head, skin, eye, socket=void)
            hat = mt('hat', tuple(c * 0.8 for c in C['robe']), rough=0.95)
            cyl(head, 0.2, 0.02, (0, 0.0, 0.2), m=hat, seg=16, name='brim', axis='Z')
            cyl(head, 0.11, 0.36, (0.0, 0.03, 0.38), rot=(-14, 8, 0), m=hat, r2=0.008, seg=12, name='hat_cone', axis='Z')
            beard = mt('beard', (0.5, 0.5, 0.48), rough=0.95)
            cyl(head, 0.075, 0.34, (0, -0.075, -0.08), rot=(10, 0, 0), m=beard, r2=0.02, seg=10, name='beard', axis='Z')
            for sx in (-1, 1):
                cyl(head, 0.03, 0.22, (sx * 0.085, -0.02, 0.06), rot=(0, sx * 10, 0), m=beard, r2=0.012, seg=6, name=f'hairside{sx}', axis='Z')
        elif hd == 'demon':
            demon_head(rig, head, skin, mt('skin_dark', (0.2, 0.04, 0.03), rough=0.6), mt('horn', (0.12, 0.1, 0.08), rough=0.5), eye)
        elif hd == 'mitre':
            hood(head, rb, void, eye=eye)
            prism(head, [(-0.11, 0.17), (0.11, 0.17), (0.08, 0.4), (0.0, 0.5), (-0.08, 0.4)], 0.12, loc=(0, 0.02, 0.0), rot=(0, 0, 90), m=trim, name='mitre')
            ball(head, 0.03, (0, -0.075, 0.33), scale=(1.3, 0.4, 0.8), m=mt('mitre_eye', (0.6, 0.04, 0.03), rough=0.3), name='mitre_eye')
            for k in range(3):
                box(spine, (0.3 - k * 0.06, 0.012, 0.03), (0, -0.145, 0.5 - k * 0.12), m=trim, bev=0.004, name=f'chain{k}')
        w = held(rig, 'R', rot=(90, 0, 0))
        staff(w, length=1.3, top=0.6, m=mt('wood', (0.14, 0.09, 0.05)) if kind != 'warlock' else dark)
        t = C['top']
        if t == 'skull':
            ball(w, 0.065, (0, 0.65, 0), scale=(0.9, 1.0, 1.05), m=mt('bone', (0.62, 0.58, 0.48), rough=0.6), name='staff_skull')
        elif t == 'crystal':
            for k in range(3):
                cyl(w, 0.035, 0.16, ((k - 1) * 0.03, 0.66, 0.0), rot=((k - 1) * 18, 0, 0), m=glow('crystal', C['orb'], 1.6), r2=0.003, seg=4, name=f'crystal{k}', axis='Y')
        elif t == 'crook':
            torus(w, 0.07, 0.018, (0, 0.62, 0.065), rot=(0, 90, 0), m=mt('wood', (0.14, 0.09, 0.05)), seg=12, seg2=5, name='crook')
        elif t == 'brazier':
            cyl(w, 0.07, 0.1, (0, 0.62, 0), m=mt('iron', (0.1, 0.09, 0.08), 0.8, 0.5), r2=0.04, seg=8, name='brazier', axis='Y')
            for k in range(4):
                cyl(w, 0.025, 0.12, ((k - 1.5) * 0.025, 0.72, 0.0), m=glow('flame', (1.0, 0.45, 0.05), 2.0), r2=0.003, seg=6, name=f'flame{k}', axis='Y')
        elif t == 'censer':
            rod(w, (0, 0.6, 0), (0, 0.5, -0.12), 0.004, m=trim, name='censer_chain')
            ball(w, 0.05, (0, 0.5, -0.16), scale=(1, 1, 0.8), m=trim, name='censer')
            rig.parts['incense'] = burst_cloud(w, (0, 0.5, -0.1), 0.15, [mt('incense', (0.4, 0.38, 0.36), rough=1.0)], n=5, seed=4, name='incense', spread=(0.6, 0.6, 1.5))
        charge_orb(rig, 'handL', (0, -0.04, -0.12), C['orb'], r=0.075)
    return build


def frames_robed_caster(kind):
    def frames():
        stance = {'spine': (8, 0, 0), 'head': (6, 0, 0), 'shR': (-20, 0, -10), 'elR': (-60, 0, 0), 'wpn': (70, 0, 0), 'shL': (-20, 0, 12), 'elL': (-40, 0, 0)}  # staff upright
        raise_ = {'shL': (-160, 0, 20), 'elL': (-20, 0, 0), 'shR': (-40, 0, -14), 'spine': (-10, 0, 0), 'head': (-14, 0, 0), 'show': ('charge',)}
        cast = {'shL': (-90, 0, -6), 'elL': (0, 0, 0), 'shR': (-30, 0, -10), 'spine': (16, 0, 0)}
        jab = add(stance, {'shR': (-80, 0, 0), 'elR': (-10, 0, 0), 'wpn': (-80, 0, 0), 'spine': (20, 0, 0)})
        if kind == 'priest':
            stance = add(stance, {'show': ('incense',)})
        return caster(stance, raise_, cast, walk_kw=dict(swing=16, knee=26, arm=8), keep=('shR',), extra=[jab])
    return frames


for _k, C in CASTERS.items():
    creature(f'fantasy_{_k}' if _k not in ('demon', 'priest') else {'demon': 'demon_sorcerer', 'priest': 'fantasy_cult_priest'}[_k],
             'fantasy' if _k != 'demon' else 'demons', C['name'], C['fam'], make_caster(_k), frames_robed_caster(_k), 0.82 if _k != 'demon' else 0.9, 1.05,
             tags=C['tags'], packs=['fantasy', 'horror', 'ancient'] if _k != 'demon' else ['horror', 'fantasy', 'hell'], radius=0.28, hit=6.6, stride=0.32, pain=0.45,
             keep=4, attacks=[fire('fire' if _k in ('demon', 'priest') else 'bolt', cd=2.0, lo=1.8, t=(0.5, 0.16, 0.3), last='attack1'),
                              melee(0.28, 0.45, [('attack2', 0.14, True), ('idle_r0', 0.3)], 0.9)],
             stats=C['stats'], voice={'preset': C['voice'][0], 'pitch': C['voice'][1]}, notes=C['note'])


# --------------------------------------------------------------------- cultist archer
def build_fantasy_cult_archer(rig):
    skin = mt('skin', (0.48, 0.36, 0.3), rough=0.6)
    rb = mt('robe', (0.3, 0.03, 0.04), rough=0.9)
    dark = mt('robe_dark', (0.08, 0.02, 0.02), rough=0.9)
    leather = mt('leather', (0.2, 0.12, 0.06), rough=0.7)
    m = skin_set(skin, skin, cloth=rb, cloth2=dark, feet=dark)
    m['arm'] = m['forearm'] = dark
    m['hand'] = skin
    hips, spine, head = biped(rig, m, chest=(0.36, 0.22, 0.3), arm_r=0.055, leg_r=0.08, hip_w=0.085, upper=0.3, fore=0.29)
    box(hips, (0.34, 0.22, 0.4), (0, 0, -0.18), m=rb, bev=0.03, name='tunic_skirt')  # a short tunic to move in, not a full robe
    box(spine, (0.06, 0.24, 0.5), (0, 0, 0.3), rot=(0, 40, 0), m=leather, bev=0.01, name='baldric')
    hood(head, rb, mt('void', (0.01, 0.0, 0.0), rough=1.0), eye=glow('eye', (1.0, 0.6, 0.1), 2.0))
    box(spine, (0.38, 0.23, 0.12), (0, 0.0, 0.57), m=rb, bev=0.03, name='mantle')
    q = empty('quiver', spine, (0.08, 0.15, 0.36), (0, -20, 0))
    cyl(q, 0.05, 0.38, (0, 0, 0), m=leather, seg=10, name='quiver', axis='Z')
    for k in range(4):
        cyl(q, 0.006, 0.12, (-0.02 + k * 0.014, 0.0, 0.23), m=mt('fletch', (0.08, 0.06, 0.06)), seg=4, name=f'arrow{k}', axis='Z')
    bow(rig, 'L', m=mt('bow', (0.12, 0.06, 0.04)), size=0.95)
    ar = held(rig, 'R', name='arrow', rot=(0, 0, 0))
    cyl(ar, 0.006, 0.5, (0, -0.22, 0), m=mt('shaft', (0.4, 0.3, 0.15)), seg=6, name='arrow_shaft')
    prism(ar, [(-0.46, -0.02), (-0.52, 0.0), (-0.46, 0.02)], 0.01, m=mt('tip', (0.4, 0.4, 0.42), 0.8, 0.4), name='arrow_tip')
    rig.parts['arrow'] = ar


def frames_fantasy_cult_archer():
    stance = {'spine': (6, 0, 0), 'head': (4, 6, 0), 'shR': (-10, 0, -8), 'elR': (-20, 0, 0), 'shL': (-20, 0, 10), 'elL': (-30, 0, 0)}
    walks = [add(upper(stance), w) for w in walk(swing=20, knee=34, arm=12)]
    draw = add(stance, {'shL': (-88, 0, 0), 'elL': (0, 0, 0), 'shR': (-80, 0, 40), 'elR': (-120, 0, 0), 'spine': (0, -30, 0), 'head': (0, 26, 0),
                        'show': ('arrow',), 'hipR': (-4, 0, -14), 'hipL': (0, 0, 14)})
    loose = {**draw, 'shR': (-75, 0, 62), 'elR': (-40, 0, 0), 'show': ()}
    pain = add(stance, {'spine': (-20, 0, 8), 'head': (-30, 20, 0), 'shL': (10, 0, 30), 'shR': (20, 0, -30)})
    return humanoid_set(stance, walks, [draw, loose, draw], pain, death_fall(side=1))


creature('fantasy_cult_archer', 'fantasy', 'Cultist archer', 'Cultists', build_fantasy_cult_archer, frames_fantasy_cult_archer, 0.8, 1.05,
         tags=['cultist', 'archer', 'bow', 'ranged', 'hood'], packs=['fantasy', 'horror', 'ancient'], radius=0.27, hit=6.4, stride=0.36, pain=0.5, keep=5,
         attacks=[shoot('fireball', [('attack0', 0.6), ('attack1', 0.14, True), ('attack1', 0.3)], lo=2, cooldown=2.2, missile='bolt')],
         stats=st(45, 12, 2.2, 55, 24), voice={'preset': 'cultist', 'pitch': 1.1},
         notes='A hooded cultist in a short blood-red tunic with a bow and quiver; keeps its distance and shoots (an energy bolt until there is an arrow missile).')


# ===================================================================== MORE MACHINES

# --------------------------------------------------------------------- android (a machine passing for a person) and android trooper
def build_robot_android(rig):
    synth = mt('synth', (0.62, 0.55, 0.5), rough=0.45)
    suit = mt('suit', (0.12, 0.13, 0.15), rough=0.7)
    metal = mt('endo', (0.4, 0.42, 0.45), 0.85, 0.35)
    eye = glow('eye', (1.0, 0.12, 0.05), 2.6)
    m = skin_set(synth, synth, cloth=suit, cloth2=suit, feet=mt('shoe', (0.03, 0.03, 0.035), 0.2, 0.4))
    m['arm'] = m['forearm'] = suit
    hips, spine, head = biped(rig, m, chest=(0.38, 0.22, 0.31), arm_r=0.056, leg_r=0.08, hip_w=0.09, upper=0.3, fore=0.29)
    head_human(head, synth, glow('eye_l', (0.5, 0.8, 1.0), 1.6), socket=mt('socket', (0.05, 0.04, 0.04)))
    # the right side of the face torn open over a metal skull and a red eye
    ball(head, 0.07, (-0.045, -0.055, 0.13), scale=(0.7, 0.75, 0.9), m=metal, name='endoskull')
    ball(head, 0.02, (-0.045, -0.106, 0.125), m=eye, name='red_eye')
    box(head, (0.2, 0.2, 0.05), (0, 0.0, 0.2), m=mt('hair', (0.06, 0.05, 0.04), rough=0.9), bev=0.025, name='hair')
    box(spine, (0.16, 0.02, 0.34), (0, -0.115, 0.38), m=mt('shirt', (0.65, 0.65, 0.66), rough=0.8), bev=0.005, name='shirt')
    box(spine, (0.04, 0.012, 0.22), (0, -0.128, 0.38), m=mt('tie', (0.05, 0.05, 0.06)), bev=0.003, name='tie')
    rod(spine, (0.1, -0.12, 0.3), (0.16, -0.12, 0.42), 0.014, m=metal, name='torn_wire')  # a rip in the jacket shows the machine
    box(spine, (0.1, 0.014, 0.12), (0.12, -0.118, 0.36), m=metal, bev=0.006, name='torn_patch')
    g = held(rig, 'R', rot=(-80, 0, 0))
    box(g, (0.045, 0.2, 0.07), (0, -0.07, 0.0), m=mt('pistol', (0.1, 0.1, 0.11), 0.6, 0.4), bev=0.012, name='pistol')
    box(g, (0.04, 0.05, 0.1), (0, 0.0, -0.05), m=mt('pistol', (0.1, 0.1, 0.11), 0.6, 0.4), bev=0.01, name='grip')
    box(g, (0.03, 0.03, 0.03), (0, -0.18, 0.0), m=glow('coil', (1.0, 0.2, 0.08), 1.8), bev=0.006, name='coil')
    rig.parts['flash'] = E.energy_flash(g, (0, -0.24, 0.0), 0.14, rot=(0, 0, 180))
    wreck_parts(rig, spine, (0, -0.05, 0.4), 0.3)


def frames_robot_android():
    stance = {'shR': (-14, 0, -8), 'elR': (-30, 0, 0), 'shL': (-4, 0, 8), 'elL': (-14, 0, 0), **legs_still(2, 2)}
    walks = [add(upper(stance), {k: v for k, v in w.items() if k not in ('shR', 'elR')}) for w in walk(swing=22, knee=36, arm=16)]
    aim = add(stance, {'shR': (-88, 0, 0), 'elR': (0, 0, 0), 'wpn': (80, 0, 0), 'head': (0, 0, 0), 'spine': (0, 10, 0)})
    shot = add(aim, {'show': ('flash',)})
    pain = add(stance, {'spine': (-14, 0, 6), 'head': (-20, 16, 0), 'shL': (20, 0, 30), 'show': ('sparks',)})
    deaths = death_fall(side=-1)
    deaths[0] = add(deaths[0], {'show': ('sparks',)})
    deaths[1] = add(deaths[1], {'show': ('sparks',)})
    deaths[3] = add(deaths[3], {'show': ('smoke',)})
    return humanoid_set(stance, walks, [aim, shot], pain, deaths)


creature('robot_android', 'robots', 'Android', 'Androids', build_robot_android, frames_robot_android, 0.8, 1.05, pool=OIL, blood='oil',
         tags=['android', 'robot', 'infiltrator', 'humanoid', 'suit', 'pistol'], packs=['scifi', 'urban'], radius=0.28, hit=6.4, stride=0.36, pain=0.2, keep=4,
         attacks=[shoot('fireball', [('attack0', 0.4), ('attack1', 0.12, True), ('attack0', 0.25)], lo=1.5, cooldown=1.6, missile='bolt')],
         stats=st(90, 14, 2.4, 70, 22), voice={'preset': 'android', 'pitch': 1.0},
         notes='A machine made to pass for a man in a dark suit and tie, until you see the torn cheek over a metal skull and the red eye. '
               'Walks steadily and fires red energy shots from a pistol.')


def build_robot_trooper(rig):
    R_ = robot_mats((0.2, 0.22, 0.24), dark=(0.04, 0.045, 0.05), accent=(0.8, 0.1, 0.05), light=(1.0, 0.15, 0.05))
    hips, spine, head = robot_body(rig, R_, chest=(0.46, 0.28, 0.38))
    box(head, (0.17, 0.2, 0.2), (0, 0, 0.1), m=R_['plate'], bev=0.06, name='helm')
    box(head, (0.15, 0.04, 0.035), (0, -0.1, 0.12), m=R_['light'], bev=0.01, name='visor')
    for sx in (-1, 1):
        box(head, (0.02, 0.12, 0.08), (sx * 0.09, 0.0, 0.12), m=R_['accent'], bev=0.008, name=f'earfin{sx}')
    box(spine, (0.1, 0.03, 0.1), (-0.12, -0.15, 0.46), m=R_['accent'], bev=0.01, name='unit_mark')
    box(spine, (0.3, 0.14, 0.34), (0, 0.18, 0.36), m=R_['dark'], bev=0.04, name='power_pack')
    gun = rig.joint('gun', spine, (-0.07, -0.17, 0.17), (-22, 0, 195))
    rifle = empty('rifle', gun)
    parts = M.build_rifle(rifle)
    rig.named['rifle'] = rifle
    rig.parts['flash'] = M.flash_star(rifle, parts['muzzle'], 0.14)
    wreck_parts(rig, spine, (0, -0.05, 0.4), 0.35)


def frames_robot_trooper():
    hold = {'ik': [('shR', 'elR', ('rifle', (0, -0.03, -0.05)), (-0.35, 0.25, -0.3)), ('shL', 'elL', ('rifle', (0, 0.27, -0.01)), (0.35, 0.1, -0.35))]}
    stance = add(hold, {'gun': (12, 0, 0)}, legs_still(4, 6))
    walks = [add(hold, w, {'gun': (12, 0, 0), 'spine': (4, 0, 0)}) for w in walk(swing=20, knee=32, arm=0)]
    aim = add(hold, {'@gun': (-0.05, -0.12, 0.22), 'gun': (14, 0, -15), 'head': (0, 8, -6)}, legs_still(8, 8))
    pain = add(hold, {'spine': (-14, 0, 0), 'head': (-20, 0, 0), 'gun': (-10, 0, 0), 'show': ('sparks',)})
    deaths = death_kneel(extra={'gun': (-30, 0, 0)})
    deaths[0] = add(deaths[0], {'show': ('sparks', 'boom')})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    deaths[2] = add(deaths[2], {'show': ('smoke',)})
    deaths[3] = add(deaths[3], {'show': ('smoke',)})
    return humanoid_set(stance, walks, [aim, add(aim, {'@gun': (-0.05, -0.09, 0.23), 'show': ('flash',)})], pain, deaths)


creature('robot_trooper', 'robots', 'Android trooper', 'Androids', build_robot_trooper, frames_robot_trooper, 0.84, 1.1, pool=OIL, blood='oil',
         tags=['android', 'robot', 'soldier', 'rifle', 'combat', 'military'], packs=['scifi', 'military'], radius=0.3, hit=6.6, stride=0.38, pain=0.2, keep=3,
         attacks=[gunfire(3, 1.6)], stats=st(120, 8, 2.0, 65, 24), voice={'preset': 'robot', 'pitch': 0.9},
         notes='A gunmetal combat robot with a red visor slit, red unit marks and a power pack on its back, carrying a rifle like a soldier. Fires bursts.')


# --------------------------------------------------------------------- heavy combat robot
def build_robot_heavy(rig):
    R_ = robot_mats((0.36, 0.34, 0.24), dark=(0.06, 0.06, 0.05), accent=(0.8, 0.5, 0.05), light=(1.0, 0.5, 0.05))
    hips, spine, head = robot_body(rig, R_, chest=(0.66, 0.44, 0.46), arm_r=0.075, leg_r=0.1)
    for side, sx in (('R', -1), ('L', 1)):
        box(rig.joints['sh' + side], (0.26, 0.3, 0.2), (sx * 0.05, 0, 0.02), m=R_['plate'], bev=0.05, name='bigpad' + side)
        box(rig.joints['kn' + side], (0.2, 0.26, 0.1), (0, -0.04, -0.4), m=R_['dark'], bev=0.03, name='bigfoot' + side)
    box(head, (0.2, 0.16, 0.12), (0, -0.04, 0.05), m=R_['plate'], bev=0.04, name='sensor_head')
    for sx in (-1, 0, 1):
        ball(head, 0.022, (sx * 0.05, -0.125, 0.06), m=R_['light'], name=f'lens{sx}')
    for k in range(4):
        box(spine, (0.07, 0.012, 0.05), (-0.24 + k * 0.16, -0.225, 0.62), rot=(0, 35, 0), m=R_['accent'] if k % 2 == 0 else R_['black'], bev=0.003, name=f'hazard{k}')
    # a rotary cannon for a right forearm and a missile box on the left shoulder
    el = rig.joints['elR']
    cyl(el, 0.08, 0.16, (0, 0, -0.16), m=R_['dark'], seg=12, axis='Z', name='cannon_drum')
    for k in range(6):
        a = k / 6 * math.tau
        cyl(el, 0.016, 0.3, (math.cos(a) * 0.045, math.sin(a) * 0.045, -0.36), m=R_['joint'], seg=6, axis='Z', name=f'barrel{k}')
    rig.parts['flash'] = flash(el, (0.0, 0.0, -0.55), 0.2, rot=(-90, 0, 0))
    pod = rig.joint('pod', spine, (0.26, 0.04, 0.68), (0, 0, 0))
    box(pod, (0.22, 0.3, 0.2), (0, 0, 0.1), m=R_['plate'], bev=0.03, name='pod')
    for i in range(2):
        for k in range(2):
            ball(pod, 0.03, (-0.05 + i * 0.1, -0.15, 0.05 + k * 0.1), scale=(1, 0.4, 1), m=glow('tube', (1.0, 0.3, 0.05), 1.6), name=f'tube{i}{k}')
    rig.parts['launch'] = flash(pod, (0.0, -0.2, 0.1), 0.22, rot=(-90, 0, 0), name='launch')
    wreck_parts(rig, spine, (0, -0.05, 0.45), 0.5)


def frames_robot_heavy():
    stance = {'shR': (-30, 0, -10), 'elR': (-50, 0, 0), 'shL': (-6, 0, 12), 'elL': (-20, 0, 0), 'spine': (4, 0, 0), **legs_still(6, 8)}
    walks = [add(upper(stance), {k: v for k, v in w.items() if k not in ('shR', 'elR')}, {'spine': (4, 0, 6 * [1, 0, -1, 0][k])})
             for k, w in enumerate(walk(swing=14, knee=24, arm=8))]
    aim = add(stance, {'shR': (-84, 0, 6), 'elR': (-6, 0, 0), 'spine': (0, -10, 0)})
    fire_ = add(aim, {'show': ('flash',)})
    lean = add(stance, {'spine': (-12, 0, 0), 'head': (-10, 0, 0)})
    launch = add(lean, {'show': ('launch',)})
    pain = add(stance, {'spine': (-10, 0, 6), 'head': (-14, 10, 0), 'show': ('sparks',)})
    deaths = death_kneel(extra={}, pool=True)
    deaths[0] = add(deaths[0], {'show': ('sparks', 'boom')})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    deaths[2] = add(deaths[2], {'show': ('boom', 'smoke')})
    deaths[3] = add(deaths[3], {'show': ('smoke',)})
    deaths[4] = add(deaths[4], {'show': ('smoke',)})
    return humanoid_set(stance, walks, [aim, fire_, lean, launch], pain, deaths)


creature('robot_heavy', 'robots', 'Heavy combat robot', 'Combat robots', build_robot_heavy, frames_robot_heavy, 1.2, 1.55, pool=OIL, blood='oil',
         tags=['robot', 'heavy', 'combat', 'minigun', 'missiles', 'industrial'], packs=['scifi', 'military'], radius=0.48, hit=9.0, stride=0.45, pain=0.08, keep=5,
         attacks=[gunfire(5, 2.4), rockets(2, 3.2, aim='attack2', flash='attack3')], stats=st(500, 10, 1.2, 60, 24), voice={'preset': 'mech', 'pitch': 1.0},
         notes='A hulking khaki combat robot with three orange lenses, hazard stripes, a rotary cannon for a right arm and a missile box on its shoulder. '
               'Slow and very tough; sprays bullets and launches missiles; blows up when destroyed.')


# --------------------------------------------------------------------- robot dog
def build_robot_dog(rig):
    P = DOG_P
    R_ = robot_mats((0.6, 0.6, 0.6), dark=(0.06, 0.065, 0.07), accent=(0.1, 0.55, 0.9), light=(0.25, 0.75, 1.0))
    body, chest, rump, neck, head = quad_body(rig, P, R_['plate'], R_['dark'], leg_m=R_['joint'], paw_m=R_['dark'], claw_m=R_['dark'])
    box(body, (0.2, 0.36, 0.05), (0, 0.0, 0.11), m=R_['dark'], bev=0.012, name='spine_rail')
    for k in range(3):
        box(body, (0.21, 0.02, 0.012), (0, -0.12 + k * 0.12, 0.14), m=R_['accent'], bev=0.003, name=f'stripe{k}')
    ball(head, 0.1, (0, 0.0, 0.02), scale=(0.9, 1.1, 0.75), m=R_['plate'], name='headshell')
    box(head, (0.13, 0.04, 0.05), (0, -0.1, 0.03), m=R_['light'], bev=0.012, name='visor')
    jaw = rig.joint('jaw', head, (0, -0.04, -0.045))
    box(jaw, (0.1, 0.14, 0.03), (0, -0.07, -0.01), m=R_['dark'], bev=0.01, name='jawplate')
    for sx in (-1, 1):
        box(head, (0.015, 0.05, 0.1), (sx * 0.07, 0.05, 0.08), rot=(-20, 0, 0), m=R_['dark'], bev=0.006, name=f'antenna{sx}')
    gun = rig.joint('gun', body, (0, -0.06, 0.16), (0, 0, 0))
    box(gun, (0.06, 0.08, 0.06), (0, 0, 0.03), m=R_['dark'], bev=0.012, name='gun_mount')
    cyl(gun, 0.02, 0.24, (0, -0.12, 0.05), m=R_['joint'], seg=8, name='gun_barrel')
    rig.parts['flash'] = flash(gun, (0, -0.26, 0.05), 0.12, rot=(-90, 0, 0))
    wreck_parts(rig, body, (0, 0, 0.1), 0.3)


def frames_robot_dog():
    P = DOG_P
    stance = {'neck': (8, 0, 0), 'head': (10, 0, 0)}
    attacks, pain = quad_bite_attacks(P, stance)
    aim = add(stance, quad_paws(P), {'gun': (-4, 0, 0)})
    attacks = list(attacks) + [aim, add(aim, {'show': ('flash',)})]
    pain = add(pain, {'show': ('sparks',)})
    deaths = quad_death(P)
    deaths[0] = add(deaths[0], {'show': ('sparks', 'boom')})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    deaths[2] = add(deaths[2], {'show': ('smoke',)})
    deaths[3] = add(deaths[3], {'show': ('smoke',)})
    return quad_frames(P, stance, 'trot', attacks, pain, deaths)


creature('robot_dog', 'robots', 'Robot dog', 'Robot animals', build_robot_dog, frames_robot_dog, 0.5, 1.25, pool=OIL, blood='oil',
         tags=['robot', 'dog', 'quadruped', 'machine', 'gun'], packs=['scifi', 'military', 'urban'], radius=0.3, hit=3.8, stride=0.22, pain=0.25, keep=3,
         attacks=[melee(0.3, 0.4, [('attack1', 0.14, True), ('attack2', 0.24)], 0.6), gunfire(2, 1.8, aim='attack3', flash='attack4', lo=2)],
         stats=st(70, 12, 4.4, 80, 22), voice={'preset': 'robot', 'pitch': 1.3}, icon='idle_r2', extra={'pool_at': 'body'},
         notes='A grey four-legged robot with a blue visor and a small gun on its back. Trots fast, bites with a steel jaw and fires short bursts.')


# --------------------------------------------------------------------- hell beast (boss)
HELL_P = dict(BEAR_P, s=2.3)


def build_boss_hell_beast(rig):
    P = HELL_P
    s = P['s']
    hide = mt('hide', (0.16, 0.05, 0.035), rough=0.6)
    dark = mt('dark', (0.05, 0.02, 0.015), rough=0.7)
    horn = mt('horn', (0.14, 0.12, 0.1), rough=0.45)
    lava = glow('lava', (1.0, 0.38, 0.04), 1.8, base=(0.8, 0.2, 0.02))
    eye = glow('eye', (1.0, 0.8, 0.15), 2.6)
    body, chest, rump, neck, head = quad_body(rig, P, hide, dark, leg_m=hide, paw_m=dark, claw_m=horn)
    rnd = random.Random(41)
    for parent, c, rad, n in ((chest, (0, -0.06 * s, 0.0), tuple(v * s for v in P['chest']), 7), (body, (0, 0.03 * s, 0.01 * s), tuple(v * s for v in P['mid']), 5),
                              (rump, (0, 0.06 * s, 0.0), tuple(v * s for v in P['rump']), 5)):
        for k in range(n):  # glowing cracks in the hide
            d = (rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.2, 1))
            p = E.on_ellipsoid(c, rad, d)
            box(parent, (0.03 * s, 0.11 * s, 0.012 * s), tuple(p), rot=(rnd.uniform(-30, 30), rnd.uniform(-30, 30), rnd.uniform(0, 180)), m=lava, bev=0.004 * s,
                name=f'crack{k}')
    spikes(body, horn, [(0, -0.2 * s + k * 0.1 * s, 0.28 * s - abs(k - 3) * 0.02 * s) for k in range(7)], r=0.04 * s, h=0.2 * s, tilt=(30, 0, 0), name='backspike')
    # a heavy, low head with a lava maw and two great forward horns
    ball(head, 0.16 * s, (0, 0.0, 0.02 * s), scale=(1.0, 1.0, 0.8), m=hide, name='skull')
    box(head, (0.17 * s, 0.22 * s, 0.1 * s), (0, -0.15 * s, -0.01 * s), m=dark, bev=0.04 * s, name='snout')
    jaw = rig.joint('jaw', head, (0, -0.04 * s, -0.06 * s))
    box(jaw, (0.15 * s, 0.22 * s, 0.05 * s), (0, -0.11 * s, -0.02 * s), m=dark, bev=0.02 * s, name='jawbone')
    box(jaw, (0.11 * s, 0.18 * s, 0.02 * s), (0, -0.11 * s, 0.01 * s), m=lava, bev=0.006 * s, name='maw')
    for sx in (-1, 1):
        for k in range(3):
            cyl(jaw, 0.012 * s, 0.05 * s, (sx * 0.06 * s, -0.17 * s + k * 0.05 * s, 0.03 * s), m=horn, r2=0.002 * s, seg=6, name=f'fang{sx}{k}', axis='Z')
        eyes(head, eye, y=-0.12 * s, z=0.07 * s, dx=0.07 * s, r=0.02 * s, name=f'eye{sx}') if sx > 0 else None
        hj = rig.joint(f'horn{sx}', head, (sx * 0.12 * s, -0.04 * s, 0.1 * s), (0, 0, 0))
        rod(hj, (0, 0, 0), (sx * 0.16 * s, -0.08 * s, 0.06 * s), 0.05 * s, m=horn, r2=0.035 * s, name=f'hornA{sx}')
        rod(hj, (sx * 0.16 * s, -0.08 * s, 0.06 * s), (sx * 0.2 * s, -0.3 * s, 0.12 * s), 0.035 * s, m=horn, r2=0.004 * s, name=f'hornB{sx}')
    quad_tail(rig, P, hide, n=3, length=0.3, r=0.06, up=30, tip=lava)
    rig.parts['breath'] = fire_burst(jaw, (0, -0.55 * s, 0.0), 0.35 * s, name='breath', seed=5)
    rig.parts['boom'] = fire_burst(body, (0, 0, 0.1 * s), 0.6 * s, name='boom', seed=9)
    rig.parts['smoke'] = burst_cloud(body, (0, 0, 0.3 * s), 0.4 * s, [mt('smoke', (0.08, 0.07, 0.07), rough=1.0)], n=10, seed=6, name='smoke', spread=(1, 1, 1.5))


def frames_boss_hell_beast():
    P = HELL_P
    s = P['s']
    stance = {'neck': (4, 0, 0), 'head': (16, 0, 0), 'jaw': (14, 0, 0)}
    attacks, pain = quad_bite_attacks(P, stance)  # attack0..2: crouch, lunge, land
    rear = add(stance, {'@body': (0, 0.02 * s, 0.04 * s), 'body': (-10, 0, 0), 'neck': (-24, 0, 0), 'head': (-20, 0, 0), 'jaw': (30, 0, 0)}, quad_paws(P))
    breathe = add(stance, {'neck': (14, 0, 0), 'head': (6, 0, 0), 'jaw': (50, 0, 0), 'show': ('breath',)}, quad_paws(P))
    attacks = list(attacks) + [rear, breathe]
    deaths = quad_death(P)
    deaths[0] = add(deaths[0], {'show': ('boom',)})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    deaths[2] = add(deaths[2], {'show': ('smoke',)})
    deaths[3] = add(deaths[3], {'show': ('smoke',)})
    return quad_frames(P, stance, 'gallop', attacks, pain, deaths, walk_extra=lambda k: {'jaw': (8 * (k % 2), 0, 0)})


creature('boss_hell_beast', 'bosses', 'Hell beast', 'Demon bosses', build_boss_hell_beast, frames_boss_hell_beast, 1.2, 2.2, tiles=2,
         tags=['boss', 'demon', 'beast', 'giant', 'horns', 'lava', 'fire breath', 'hell'], packs=['horror', 'boomer', 'fantasy'], radius=1.0, hit=12.0, stride=0.9,
         pain=0.05, boss=True, keep=3,
         attacks=[melee(1.0, 1.0, [('attack1', 0.16, True), ('attack2', 0.4)], 1.2), pounce(hi=9, cd=4.0, lo=3, t=(0.6, 0.5, 0.4)),
                  shoot('fireball', [('attack3', 0.6), ('attack4', 0.12, True), ('attack4', 0.12, True), ('attack4', 0.12, True), ('attack3', 0.3)], lo=2,
                        cooldown=3.5, missile='fire')],
         stats=st(2200, 34, 3.2, 90, 30), voice={'preset': 'demon-lord', 'pitch': 0.7}, icon='idle_r1', extra={'pool_scale': 2.4, 'pool_at': 'body'},
         notes='A bull-sized hell hound gone huge: black-red hide split by glowing lava cracks, a row of back spikes, two great forward horns and a molten maw. '
               'Bites, charges from a distance and breathes a stream of fire; erupts in flame when it dies.')


# --------------------------------------------------------------------- corrupted AI core (boss, does not move)
def build_boss_ai_core(rig):
    R_ = robot_mats((0.3, 0.31, 0.33), dark=(0.05, 0.05, 0.06), accent=(0.75, 0.08, 0.05), light=(1.0, 0.1, 0.05), light_s=2.4)
    base = rig.joint('base', rig.root, (0, 0, 0))
    box(base, (1.5, 1.0, 0.3), (0, 0, 0.15), m=R_['dark'], bev=0.06, name='plinth')
    box(base, (1.1, 0.8, 1.7), (0, 0.05, 1.1), m=R_['plate'], bev=0.08, name='tower')
    for k in range(5):  # server-rack lights down both sides
        for sx in (-1, 1):
            box(base, (0.12, 0.02, 0.05), (sx * 0.4, -0.36, 0.5 + k * 0.2), m=R_['light'] if (k + (sx > 0)) % 2 else glow('green', (0.2, 1.0, 0.3), 1.6), bev=0.008,
                name=f'led{sx}{k}')
    for k in range(6):
        rod(base, (-0.5 + k * 0.2, 0.2, 0.3), (-0.6 + k * 0.24, -0.3, 0.0), 0.04, m=R_['black'], name=f'cable{k}')
    head = rig.joint('head', base, (0, -0.1, 2.0))
    box(head, (0.9, 0.7, 0.6), (0, 0.05, 0.2), m=R_['plate'], bev=0.1, name='dome_box')
    ball(head, 0.42, (0, 0.05, 0.42), scale=(1.0, 0.85, 0.5), m=R_['dark'], name='dome')
    eyej = rig.joint('eye', head, (0, -0.31, 0.2))
    cyl(eyej, 0.26, 0.08, (0, 0, 0), m=R_['dark'], seg=24, name='eye_ring')
    torus(eyej, 0.22, 0.03, (0, -0.04, 0), rot=(90, 0, 0), m=R_['accent'], seg=24, seg2=6, name='eye_rim')
    ball(eyej, 0.16, (0, -0.02, 0), scale=(1, 0.5, 1), m=R_['light'], name='lens')
    ball(eyej, 0.06, (0, -0.09, 0), scale=(1, 0.5, 1), m=glow('pupil', (1.0, 0.8, 0.6), 3.0), name='pupil')
    for k, x in enumerate((-0.3, 0.3)):  # cracked screens either side of the eye
        box(head, (0.18, 0.02, 0.14), (x * 1.15, -0.31, 0.3), m=glow('screen', (0.9, 0.15, 0.1), 1.2), bev=0.01, name=f'screen{k}')
    for side, sx in (('R', -1), ('L', 1)):
        arm = rig.joint('arm' + side, base, (sx * 0.72, -0.05, 1.5), (0, 0, 0))
        box(arm, (0.26, 0.3, 0.3), (sx * 0.1, 0, 0), m=R_['plate'], bev=0.05, name='mount' + side)
        cyl(arm, 0.09, 0.5, (sx * 0.12, -0.3, 0), m=R_['dark'], seg=12, name='gun' + side)
        cyl(arm, 0.035, 0.2, (sx * 0.12, -0.62, 0), m=R_['joint'], seg=8, name='muzzle' + side)
        rig.parts['flash' + side] = flash(arm, (sx * 0.12, -0.75, 0), 0.25, rot=(-90, 0, 0), name='flash' + side)
    pod = rig.joint('pod', head, (0, 0.2, 0.55))
    box(pod, (0.6, 0.3, 0.2), (0, 0, 0.1), m=R_['plate'], bev=0.04, name='pod')
    for k in range(4):
        ball(pod, 0.04, (-0.21 + k * 0.14, -0.15, 0.1), scale=(1, 0.4, 1), m=glow('tube', (1.0, 0.35, 0.05), 1.6), name=f'tube{k}')
    rig.parts['launch'] = flash(pod, (0, -0.25, 0.1), 0.35, rot=(-90, 0, 0), name='launch')
    rig.parts['beam'] = orb(eyej, (0, -0.25, 0), 0.16, glow('beam', (1.0, 0.2, 0.05), 2.4), glow('beam_c', (1.0, 0.85, 0.7), 3.2), name='beam')
    rig.parts['sparks'] = sparks(head, (0.2, -0.35, 0.1), 0.5, seed=4)
    rig.parts['boom'] = fire_burst(head, (0, -0.2, 0.2), 1.0, name='boom', seed=7)
    rig.parts['boom2'] = fire_burst(base, (0.2, -0.4, 0.9), 0.8, name='boom2', seed=12)
    rig.parts['smoke'] = burst_cloud(base, (0, -0.1, 2.3), 0.6, [mt('smoke', (0.08, 0.08, 0.08), rough=1.0)], n=12, seed=3, name='smoke', spread=(1.2, 1, 1.6))


def frames_boss_ai_core():
    idle = {'eye': (0, 0, 0)}
    f = {'idle': idle}
    for k in range(4):  # it does not walk; the eye sweeps and the guns track
        f[f'walk{k}'] = {'eye': (0, 0, [-12, 0, 12, 0][k]), 'head': (0, 0, [-6, 0, 6, 0][k]), 'armR': ([0, -6, 0, 6][k], 0, 0), 'armL': ([0, 6, 0, -6][k], 0, 0)}
    aim = {'armR': (-4, 0, 6), 'armL': (-4, 0, -6), 'eye': (-4, 0, 0)}
    f['attack0'] = aim
    f['attack1'] = add(aim, {'show': ('flashR', 'flashL')})
    f['attack2'] = {'eye': (-6, 0, 0), 'show': ('beam',)}
    f['attack3'] = {'head': (-8, 0, 0)}
    f['attack4'] = {'head': (-8, 0, 0), 'show': ('launch',)}
    f['pain'] = {'head': (6, 0, 8), 'eye': (0, 0, 20), 'show': ('sparks',)}
    f['death0'] = {'head': (8, 0, 10), 'show': ('sparks', 'boom')}
    f['death1'] = {'head': (20, 10, 16), 'armR': (40, 0, 0), 'show': ('boom', 'boom2')}
    f['death2'] = {'head': (34, 16, 20), 'armR': (60, 0, -10), 'armL': (50, 0, 10), 'show': ('boom2', 'smoke')}
    wreck = {'head': (45, 20, 24), '@head': (0, -0.1, -0.15), 'armR': (80, 0, -20), 'armL': (70, 0, 20), 'eye': (30, 0, 0), 'show': ('smoke', 'pool')}
    f['death3'] = wreck
    f['death4'] = {**wreck, 'show': ('pool',)}
    return f


creature('boss_ai_core', 'bosses', 'Corrupted AI core', 'Machine bosses', build_boss_ai_core, frames_boss_ai_core, 1.45, 2.0, tiles=2, pool=OIL, blood='oil',
         moves='static', tags=['boss', 'ai', 'computer', 'machine', 'turret', 'eye', 'core'], packs=['scifi', 'military'], radius=1.0, hit=26.0, stride=0.9,
         pain=0.05, boss=True, keep=6,
         attacks=[gunfire(6, 2.2), shoot('fireball', [('attack2', 0.5), ('attack2', 0.12, True), ('attack2', 0.12, True), ('attack0', 0.3)], lo=2, cooldown=3.0,
                                         missile='bolt'), rockets(4, 4.5, aim='attack3', flash='attack4', lo=3)],
         stats=st(3200, 12, 0.0, 80, 40), voice={'preset': 'turret', 'pitch': 0.6}, icon='idle_r0', extra={'pool_scale': 2.6, 'pool_at': 'base'},
         notes='A computer that has turned on its makers: a grey tower of server lights and cables with a great red eye in its head, cracked red screens, '
               'a gun turret on each side and a missile pod on top. It never moves; it sprays bullets, fires bolts from its eye and launches missiles. '
               'Explodes and slumps when destroyed.')


# --------------------------------------------------------------------- bone colossus (boss)
def build_boss_bone_colossus(rig):
    bone, socket, eye = bone_mats(bone=(0.44, 0.39, 0.29), eye=(0.4, 1.0, 0.45), eye_s=2.6)
    old = mt('old_bone', (0.27, 0.23, 0.16), rough=0.7)
    soul = glow('soul', (0.35, 1.0, 0.4), 2.2)
    hips, spine, head = skeleton_body(rig, bone, socket, eye, thick=2.8)
    cloak = mt('cloak', (0.07, 0.08, 0.07), rough=0.95)  # a torn grave-cloth hanging from the shoulders gives it a solid shape
    box(spine, (0.5, 0.05, 0.85), (0, 0.15, 0.2), rot=(6, 0, 0), m=cloak, bev=0.02, name='cloak')
    for k in range(5):
        box(spine, (0.08, 0.05, 0.18), (-0.2 + k * 0.1, 0.16, -0.27 - (k % 2) * 0.06), m=cloak, bev=0.01, name=f'rag{k}')
    for side, sx in (('R', -1), ('L', 1)):
        ball(rig.joints['sh' + side], 0.08, (sx * 0.02, 0.0, 0.03), scale=(1.2, 1.1, 0.8), m=old, name='bonepad' + side)
        spikes(rig.joints['sh' + side], old, [(sx * 0.03, 0.0, 0.09)], r=0.025, h=0.12, tilt=(0, sx * -25, 0), name='padspike' + side)
    rig.root.scale = (2.2, 2.2, 2.2)  # the same bones as a skeleton, made huge
    rnd = random.Random(13)
    for k in range(7):  # skulls fused into the shoulders and back
        side = 'R' if k % 2 else 'L'
        parent = rig.joints['sh' + side] if k < 4 else spine
        at = (rnd.uniform(-0.06, 0.06), rnd.uniform(0.0, 0.08), rnd.uniform(0.02, 0.08)) if k < 4 else (rnd.uniform(-0.12, 0.12), 0.13, 0.25 + k * 0.08)
        ball(parent, 0.045, at, scale=(0.9, 1.0, 1.05), m=old, name=f'fused{k}')
        for sx in (-1, 1):
            ball(parent, 0.011, (at[0] + sx * 0.016, at[1] - 0.04, at[2] + 0.005), m=soul, name=f'fused_eye{k}{sx}')
    ball(spine, 0.13, (0, 0.0, 0.38), scale=(1.0, 0.8, 1.1), m=soul, name='soul_core')  # green fire inside the ribs
    horns(head, old, at=(0.07, 0.0, 0.19), rot=(-10, -60, 0), seg=((0.03, 0.14, 0.02), (0.02, 0.12, 0.003)), bend=(0, 50, 0))
    for k in range(5):
        cyl(head, 0.015, 0.1, (-0.06 + k * 0.03, 0.0, 0.22), rot=(-10 + k * 5, 0, 0), m=old, r2=0.002, seg=6, name=f'crown{k}', axis='Z')
    w = held(rig, 'R', rot=(-10, 0, 0))
    cyl(w, 0.04, 0.85, (0, -0.3, 0), m=old, seg=8, name='femur_club')
    ball(w, 0.1, (0, -0.72, 0), scale=(1.0, 0.8, 0.8), m=old, name='club_knob')
    ball(w, 0.06, (0, 0.1, 0), m=old, name='club_end')
    charge_orb(rig, 'handL', (0, -0.03, -0.1), (0.35, 1.0, 0.4), core=(0.85, 1.0, 0.85), r=0.07)
    rig.parts['quake'] = burst_cloud(rig.root, (0, -0.35, 0.03), 0.3, [mt('dust', (0.35, 0.33, 0.28), rough=1.0)], n=12, seed=5, name='quake', spread=(1.6, 0.8, 0.3))
    rig.parts['bones'] = burst_cloud(spine, (0, 0, 0.3), 0.4, [bone, old], n=16, seed=8, name='bones')
    rig.parts['soulburst'] = burst_cloud(spine, (0, 0, 0.4), 0.3, [glow('soulb', (0.3, 0.9, 0.35), 1.2)], n=10, seed=2, name='soulburst')


def frames_boss_bone_colossus():
    stance = {'spine': (18, 0, 0), 'head': (-14, 0, 0), 'shR': (-20, 0, -14), 'elR': (-40, 0, 0), 'shL': (-10, 0, 20), 'elL': (-40, 0, 0),
              'hipR': (-8, 0, -8), 'hipL': (-4, 0, 8), 'knR': (14, 0, 0), 'knL': (12, 0, 0), 'jaw': (12, 0, 0)}
    walks = skeleton_walks(stance, swing=14, knee=26)
    wind = add(stance, {'shR': (-160, 0, -10), 'elR': (-40, 0, 0), 'spine': (-10, 10, 0), 'jaw': (30, 0, 0)})
    smash = add(stance, {'shR': (-60, 0, 10), 'elR': (0, 0, 0), 'spine': (30, -10, 0), 'jaw': (30, 0, 0), 'show': ('quake',)})
    follow = add(stance, {'shR': (-10, 0, 14), 'spine': (32, -14, 0)})
    raise_ = add(stance, {'shL': (-160, 0, 24), 'elL': (-20, 0, 0), 'spine': (-14, 0, 0), 'head': (-30, 0, 0), 'jaw': (40, 0, 0), 'show': ('charge',)})
    cast = add(stance, {'shL': (-90, 0, -4), 'elL': (0, 0, 0), 'spine': (20, 0, 0), 'jaw': (40, 0, 0)})
    stomp = add(stance, {'hipR': (-60, 0, -8), 'knR': (70, 0, 0), 'spine': (-6, 0, 0), 'shR': (-40, 0, -40), 'shL': (-40, 0, 40)})
    stomp2 = add(stance, {'hipR': (-10, 0, -8), 'knR': (10, 0, 0), 'spine': (24, 0, 0), 'shR': (-30, 0, -50), 'shL': (-30, 0, 50), 'show': ('quake',)})
    pain = add(stance, {'spine': (-6, 0, 0), 'head': (-30, 20, 0), 'jaw': (30, 0, 0)})
    deaths = death_kneel(extra={'jaw': (35, 0, 0)}, pool=False)  # the soul-fire bursts out, it drops to its knees and crashes down on its face
    for k, sh in enumerate((('soulburst',), ('soulburst', 'bones'), ('bones',), ('bones', 'quake'), ())):
        deaths[k] = {**deaths[k], 'show': sh}
    return humanoid_set(stance, walks, [wind, smash, follow, raise_, cast, stomp, stomp2], pain, deaths)


creature('boss_bone_colossus', 'bosses', 'Bone colossus', 'Undead bosses', build_boss_bone_colossus, frames_boss_bone_colossus, 1.9, 2.8, tiles=2, pool=None,
         blood='none', tags=['boss', 'undead', 'skeleton', 'giant', 'colossus', 'necromancy'], packs=['fantasy', 'horror', 'ancient'], radius=1.0, hit=26.0,
         stride=1.0, pain=0.04, boss=True, keep=5,
         attacks=[melee(1.0, 1.5, [('attack0', 0.7), ('attack1', 0.18, True), ('attack2', 0.5)], 1.6),
                  shoot('fireball', [('attack3', 0.6), ('attack4', 0.14, True), ('attack3', 0.3), ('attack4', 0.14, True), ('attack3', 0.3), ('attack4', 0.14, True)],
                        lo=2, cooldown=4.0, missile='bolt'),
                  melee(1.0, 2.6, [('attack5', 0.6), ('attack6', 0.2, True), ('attack6', 0.5)], 5.0)],
         stats=st(2800, 34, 1.3, 75, 32), voice={'preset': 'lich', 'pitch': 0.6}, icon='idle_r0',
         notes='A skeleton three times the height of a man, horned and crowned, with skulls fused into its shoulders and back and green soul-fire burning '
               'inside its ribs. Smashes with a giant femur, throws volleys of green bolts and stomps the ground. Its soul-fire bursts out and it crashes to the ground, shedding bones.')


# --------------------------------------------------------------------- small hovering drones: surveillance eye and repair drone
def make_orb_drone(kind):
    repair = kind == 'repair'

    def build(rig):
        R_ = robot_mats((0.72, 0.72, 0.7) if not repair else (0.75, 0.6, 0.12), dark=(0.05, 0.055, 0.06), accent=(0.1, 0.5, 0.9) if not repair else (0.08, 0.08, 0.08),
                        light=(1.0, 0.15, 0.05) if not repair else (0.3, 1.0, 0.4))
        body = rig.joint('body', rig.root, (0, 0, 0.3))
        ball(body, 0.17, (0, 0, 0), scale=(1.0, 1.0, 0.95), m=R_['plate'], name='shell')
        torus(body, 0.17, 0.025, (0, 0, 0), m=R_['dark'], seg=24, seg2=5, name='belt')
        lens = rig.joint('lens', body, (0, -0.15, 0.02))
        cyl(lens, 0.08, 0.06, (0, 0, 0), m=R_['dark'], seg=16, name='lens_ring')
        ball(lens, 0.06, (0, -0.03, 0), scale=(1, 0.5, 1), m=R_['light'], name='lens')
        for sx in (-1, 1):  # side thrusters with a faint glow
            cyl(body, 0.045, 0.1, (sx * 0.19, 0.02, -0.02), m=R_['dark'], seg=10, name=f'pod{sx}', axis='X')
            ball(body, 0.03, (sx * 0.19, 0.02, -0.08), scale=(1, 1, 0.5), m=glow('jet', (0.4, 0.7, 1.0), 1.4), name=f'jet{sx}')
        cyl(body, 0.008, 0.16, (0.04, 0.04, 0.22), m=R_['dark'], seg=6, name='antenna', axis='Z')
        ball(body, 0.014, (0.04, 0.04, 0.3), m=R_['light'], name='antenna_tip')
        if repair:  # two folding arms: a gripper and a welding torch
            for side, sx in (('R', -1), ('L', 1)):
                arm = rig.joint('arm' + side, body, (sx * 0.09, -0.08, -0.12), (0, 0, 0))
                rod(arm, (0, 0, 0), (0, -0.1, -0.08), 0.014, m=R_['joint'], name='upper' + side)
                rod(arm, (0, -0.1, -0.08), (0, -0.2, -0.02), 0.012, m=R_['joint'], name='fore' + side)
                if side == 'R':
                    cyl(arm, 0.018, 0.06, (0, -0.22, -0.01), m=R_['dark'], seg=8, name='torch')
                    rig.parts['weld'] = sparks(arm, (0, -0.27, 0.0), 0.16, name='weld', seed=5)
                else:
                    for k in (-1, 1):
                        rod(arm, (0, -0.2, -0.02), (k * 0.02, -0.25, -0.02), 0.007, m=R_['dark'], name=f'grip{k}')
            for k in range(3):
                box(body, (0.06, 0.012, 0.03), (-0.06 + k * 0.06, -0.15, 0.1), rot=(-30, 30, 0), m=R_['accent'], bev=0.003, name=f'stripe{k}')
        else:
            for k in range(4):  # a ring of fins round the eye
                a = k / 4 * math.tau + math.pi / 4
                box(body, (0.012, 0.08, 0.1), (math.cos(a) * 0.16, 0.06, math.sin(a) * 0.16), rot=(0, -math.degrees(a), 0), m=R_['accent'], bev=0.004, name=f'fin{k}')
            rig.parts['beam'] = orb(lens, (0, -0.1, 0), 0.05, glow('beam', (1.0, 0.25, 0.08), 2.2), glow('beam_c', (1.0, 0.9, 0.8), 3.0), name='beam', rings=False)
        rig.parts['sparks'] = sparks(body, (0, -0.1, 0.05), 0.25, seed=3)
        rig.parts['boom'] = fire_burst(body, (0, 0, 0), 0.3, name='boom', seed=4)
        rig.parts['smoke'] = burst_cloud(body, (0, 0, 0.12), 0.15, [mt('smoke', (0.1, 0.1, 0.1), rough=1.0)], n=6, seed=2, name='smoke', spread=(1, 1, 1.5))

    def frames():
        f = {'idle': {'body': (0, 0, 0)}}
        for k in range(4):
            f[f'walk{k}'] = {'body': (8, 0, [6, 0, -6, 0][k]), '@root': (0, 0, 0.015 * [0, 1, 2, 1][k])}
        if repair:
            f['attack0'] = {'body': (-6, 0, 0), 'armR': (-30, 0, 0), 'armL': (-20, 0, 0)}
            f['attack1'] = {'body': (10, 0, 0), 'armR': (20, 0, 0), '@body': (0, -0.06, 0), 'show': ('weld',)}
            f['attack2'] = {'body': (4, 0, 0), 'armR': (10, 0, 0), 'show': ('weld',)}
        else:
            f['attack0'] = {'body': (-4, 0, 0), 'lens': (-6, 0, 0)}
            f['attack1'] = {'body': (-4, 0, 0), 'lens': (-6, 0, 0), 'show': ('beam',)}
        f['pain'] = {'body': (-14, 20, 10), 'show': ('sparks',)}
        f['death0'] = {'body': (-20, 30, 20), 'show': ('sparks', 'boom')}
        f['death1'] = {'body': (30, 80, 50), 'show': ('boom',)}
        f['death2'] = {'body': (20, 100, 60), 'show': ('smoke',)}
        f['death3'] = {'body': (10, 110, 70), 'show': ('smoke', 'pool')}
        f['death4'] = {'body': (10, 110, 70), 'show': ('pool',)}
        return f
    return build, frames


b, f = make_orb_drone('eye')
creature('robot_eye_drone', 'robots', 'Surveillance drone', 'Drones', b, f, 0.22, 0.8, pool=OIL, blood='oil', moves='fly', fly={'height': 6},
         tags=['drone', 'flying', 'surveillance', 'scanner', 'camera', 'eye'], packs=['scifi', 'urban', 'military'], radius=0.2, hit=2.2, stride=0.25, pain=0.4,
         keep=5, attacks=[fire('bolt', cd=2.4, lo=2, t=(0.6, 0.14, 0.25), last='attack1')], stats=st(25, 5, 2.8, 50, 28),
         voice={'preset': 'drone', 'pitch': 1.4}, extra={'pool_at': 'body', 'pool_scale': 0.6},
         notes='A white ball-shaped camera drone with a red lens and blue fins. Hangs back watching, and zaps you with small red bolts.')
b, f = make_orb_drone('repair')
creature('robot_repair_drone', 'robots', 'Repair drone', 'Drones', b, f, 0.24, 0.8, pool=OIL, blood='oil', moves='fly', fly={'height': 3},
         tags=['drone', 'flying', 'repair', 'welder', 'utility'], packs=['scifi', 'urban'], radius=0.2, hit=2.2, stride=0.25, pain=0.5,
         attacks=[melee(0.2, 0.35, [('attack0', 0.4), ('attack1', 0.14, True), ('attack2', 0.25)], 0.8)], stats=st(30, 6, 2.4, 55, 18),
         voice={'preset': 'drone', 'pitch': 1.6}, extra={'pool_at': 'body', 'pool_scale': 0.6},
         notes='A yellow utility drone with a green lens, a gripper and a welding torch on folding arms. Not built to fight, but it will weld you.')


# ===================================================================== ROUND 18: more people of the dark, more machines, a cult boss

# --------------------------------------------------------------------- undead executioner
def build_undead_executioner(rig):
    skin = mt('skin', (0.24, 0.24, 0.21), rough=0.7)
    dark = mt('skin_dark', (0.12, 0.115, 0.1), rough=0.8)
    hide = mt('hood', (0.045, 0.035, 0.03), rough=0.7)
    leather = mt('leather', (0.17, 0.1, 0.05), rough=0.7)
    stitch = mt('stitch', (0.05, 0.025, 0.02), rough=0.9)
    gore = mt('gore', (0.26, 0.02, 0.015), rough=0.35)
    iron = mt('iron', (0.22, 0.21, 0.2), 0.8, 0.45)
    eye = glow('eye', (1.0, 0.25, 0.08), 2.4)
    m = skin_set(skin, dark, cloth=skin, cloth2=mt('breeches', (0.09, 0.08, 0.07), rough=0.9), feet=hide)
    m['torso'] = skin
    hips, spine, head = biped(rig, m, chest=(0.54, 0.34, 0.38), arm_r=0.095, leg_r=0.12, hip_w=0.12, upper=0.34, fore=0.32, thigh=0.4, shin=0.4)
    ball(spine, 0.24, (0, -0.05, 0.13), scale=(1.1, 0.95, 0.9), m=skin, name='gut')
    # a long cut stitched shut down the belly
    for k in range(6):
        z = 0.0 + k * 0.05
        dz = (z - 0.13) / 0.216
        y = -0.05 - 0.228 * math.sqrt(max(0.0, 1 - dz * dz)) - 0.004
        box(spine, (0.07, 0.014, 0.014), (0, y, z), m=stitch, bev=0.003, name=f'stitch{k}')
    box(spine, (0.016, 0.014, 0.2), (0, -0.27, 0.13), m=stitch, bev=0.004, name='seam')
    for k, (x, z) in enumerate(((0.16, 0.42), (-0.14, 0.3))):
        ball(spine, 0.05, (x, -0.17, z), scale=(1.0, 0.4, 1.0), m=gore, name=f'wound{k}')
    box(hips, (0.46, 0.32, 0.08), (0, 0, 0.05), m=leather, bev=0.02, name='belt')
    box(hips, (0.34, 0.025, 0.32), (0, -0.215, -0.13), m=leather, bev=0.01, name='apron')
    # the black hood: over the whole head, a peak, a short cape over the shoulders, two eye holes with a red glint
    ball(head, 0.125, (0, 0.0, 0.1), scale=(0.95, 1.0, 1.12), m=hide, name='hood')
    cyl(head, 0.1, 0.16, (0, 0.025, 0.25), rot=(-12, 0, 0), m=hide, r2=0.012, seg=12, name='hood_peak', axis='Z')
    cyl(spine, 0.3, 0.14, (0, 0.0, 0.6), m=hide, r2=0.12, seg=16, name='hood_cape', axis='Z')
    eyes(head, eye, y=-0.118, z=0.12, dx=0.042, r=0.016, socket=mt('void', (0.01, 0.0, 0.0), rough=1.0))
    for side in ('R', 'L'):  # broken shackles on both wrists
        el = rig.joints['el' + side]
        torus(el, 0.085, 0.02, (0, 0, -0.26), m=iron, seg=14, seg2=5, name='shackle' + side)
        for k in range(3):
            torus(el, 0.028, 0.008, (0.0, -0.06, -0.3 - k * 0.045), rot=(0, 90 * (k % 2), 0), m=iron, seg=10, seg2=4, name=f'link{side}{k}')
    axe(held(rig, 'R', rot=(-14, 0, 0)), length=1.15, head_m=iron, haft=mt('haft', (0.14, 0.08, 0.04)), size=2.0)


def frames_undead_executioner():
    # (the axe is turned on its haft so its broad blade shows from the front: edge-on it is only a stick in the picture)
    stance = {'spine': (14, 0, 0), 'neck': (-8, 0, 0), 'head': (-8, 0, 0), 'shR': (-18, 0, -12), 'elR': (-50, 0, 0), 'wpn': (0, 70, 0), 'shL': (0, 0, 16),
              'elL': (-24, 0, 0), 'hipR': (-6, 0, -8), 'hipL': (-2, 0, 8), 'knR': (14, 0, 0), 'knL': (10, 0, 0)}
    up = {k: v for k, v in stance.items() if not k.startswith(('hip', 'kn'))}
    walks = [add(up, w, {'shR': (-w.get('shR', (0, 0, 0))[0], 0, 0)}) for w in walk(swing=16, knee=30, arm=12, lean=0)]
    # two-handed: the axe goes up behind the head, comes down in front, and bites into the floor
    wind = add(stance, {'shR': (-150, 0, 8), 'elR': (-30, 0, 0), 'shL': (-150, 0, -20), 'elL': (-40, 0, 0), 'spine': (-22, 0, 0), 'head': (12, 0, 0)})
    chop = add(stance, {'shR': (-62, 0, 14), 'elR': (40, 0, 0), 'shL': (-62, 0, -24), 'elL': (14, 0, 0), 'spine': (26, 0, 0), 'knR': (18, 0, 0), 'knL': (14, 0, 0),
                        '@root': (0, 0, -0.03)})
    follow = add(stance, {'shR': (-20, 0, 18), 'elR': (40, 0, 0), 'shL': (-24, 0, -24), 'elL': (14, 0, 0), 'spine': (34, 0, 0), 'knR': (24, 0, 0),
                          'knL': (20, 0, 0), '@root': (0, 0, -0.05)})
    pain = add(stance, {'spine': (-20, 0, 0), 'head': (-24, 0, 0), 'shL': (16, 0, 30)})
    return humanoid_set(stance, walks, [wind, chop, follow], pain, death_kneel(extra={'wpn': (40, 70, 0)}))


creature('undead_executioner', 'undead', 'Undead executioner', 'Zombies', build_undead_executioner, frames_undead_executioner, 1.02, 1.75,
         tags=['zombie', 'executioner', 'hood', 'axe', 'big', 'brute'], packs=['horror', 'fantasy', 'ancient'], radius=0.4, hit=8.0, stride=0.4, pain=0.12,
         attacks=[melee(0.4, 0.65, [('attack0', 0.7), ('attack1', 0.16, True), ('attack2', 0.5)], 1.6)], stats=st(420, 45, 1.3, 75, 16),
         voice={'preset': 'zombie', 'pitch': 0.7}, extra={'pool_scale': 1.4},
         notes='A huge dead executioner: grey bloated skin stitched shut down the belly, a black hood with two red eye holes, a leather apron, '
               'broken shackles on both wrists and a giant axe. Slow; its two-handed overhead chop hits very hard.')


# --------------------------------------------------------------------- gargoyle
def build_fantasy_gargoyle(rig):
    stone = mt('stone', (0.34, 0.34, 0.32), rough=0.85)
    dark = mt('stone_dark', (0.16, 0.16, 0.15), rough=0.9)
    wing_m = mt('stone_wing', (0.25, 0.25, 0.24), rough=0.9)
    moss = mt('moss', (0.14, 0.2, 0.07), rough=0.95)
    eye = glow('eye', (1.0, 0.55, 0.1), 2.6)
    m = {'legs': stone, 'torso': stone, 'skin': stone, 'arm': stone, 'forearm': stone, 'hand': dark, 'shin': stone, 'feet': dark, 'claw': dark}
    hips, spine, head = biped(rig, m, chest=(0.42, 0.26, 0.32), arm_r=0.07, leg_r=0.085, hip_w=0.09, upper=0.3, fore=0.3, thigh=0.34, shin=0.36,
                              digi=True, hands='claw', feet='claw')
    ball(spine, 0.15, (0, 0.07, 0.52), scale=(1.4, 0.9, 0.7), m=stone, name='hunch')
    for x in (-0.09, 0.09):
        ball(spine, 0.085, (x, -0.1, 0.42), scale=(1.0, 0.45, 0.8), m=stone, name=f'pec{x}')
    for k, (x, z, a) in enumerate(((-0.1, 0.3, 30), (0.08, 0.45, -40), (0.05, 0.2, 60))):  # cracks in the stone
        box(spine, (0.1, 0.012, 0.012), (x, -0.137, z), rot=(0, a, 0), m=dark, bev=0.002, name=f'crack{k}')
    blob(spine, 0.09, (0.12, 0.08, 0.6), scale=(1.3, 1.0, 0.35), m=moss, name='moss0')
    blob(spine, 0.07, (-0.1, 0.12, 0.45), scale=(1.2, 0.8, 0.4), m=moss, name='moss1')
    ball(head, 0.105, (0, 0.0, 0.1), scale=(1.0, 1.0, 0.95), m=stone, name='skull')
    box(head, (0.19, 0.07, 0.045), (0, -0.08, 0.15), m=dark, bev=0.015, name='brow')
    box(head, (0.12, 0.12, 0.08), (0, -0.11, 0.06), m=stone, bev=0.03, name='muzzle')
    ball(head, 0.025, (0, -0.17, 0.08), scale=(1.4, 0.8, 0.8), m=dark, name='nose')
    jaw = rig.joint('jaw', head, (0, -0.04, 0.02))
    box(jaw, (0.11, 0.12, 0.04), (0, -0.07, -0.01), m=dark, bev=0.012, name='jaw')
    fang = mt('fang', (0.6, 0.58, 0.52), rough=0.6)
    for sx in (-1, 1):
        cyl(jaw, 0.012, 0.05, (sx * 0.04, -0.12, 0.02), m=fang, r2=0.002, seg=6, name=f'fang{sx}', axis='Z')
        cyl(head, 0.035, 0.13, (sx * 0.1, 0.02, 0.16), rot=(-20, sx * 65, 0), m=stone, r2=0.004, seg=8, name=f'ear{sx}', axis='Z')
    eyes(head, eye, y=-0.095, z=0.12, dx=0.04, r=0.016)
    horns(head, dark, at=(0.05, 0.02, 0.18), rot=(-55, -25, 0), seg=((0.028, 0.09, 0.018), (0.018, 0.08, 0.003)), bend=(-50, 0, 0))
    for side in ('R', 'L'):
        wing(rig, spine, side, (0.08, 0.12, 0.47), 1.15, 0.55, wing_m, dark, 'bat')
    demon_tail(rig, hips, stone, dark, length=0.26, r=0.04)
    rig.parts['rubble'] = burst_cloud(spine, (0, 0, 0.3), 0.4, [stone, dark, moss], n=14, seed=6, name='rubble')
    rig.parts['dust'] = burst_cloud(rig.root, (0, 0, 0.05), 0.35, [mt('dust', (0.4, 0.39, 0.36), rough=1.0)], n=8, seed=2, name='dust', spread=(1.4, 1.0, 0.3))


def frames_fantasy_gargoyle():
    hover = {'hipR': (-30, 0, -6), 'hipL': (-20, 0, 6), 'knR': (40, 0, 0), 'knL': (36, 0, 0), 'spine': (22, 0, 0), 'head': (-22, 0, 0),
             'shR': (-20, 0, -24), 'shL': (-20, 0, 24), 'elR': (-50, 0, 0), 'elL': (-50, 0, 0), 'tail0': (-10, 0, 0), 'tail1': (-20, 0, 0)}
    a0 = add(hover, flap(0, up=26, tip=(10, 0)), {'shR': (-150, 0, -20), 'shL': (-150, 0, 20), 'elR': (30, 0, 0), 'elL': (30, 0, 0), 'spine': (-12, 0, 0), 'jaw': (25, 0, 0)})
    a1 = add(hover, flap(2), {'shR': (-60, 0, 20), 'shL': (-60, 0, -20), 'elR': (40, 0, 0), 'elL': (40, 0, 0), 'spine': (20, 0, 0), '@root': (0, -0.08, -0.05),
                              'jaw': (30, 0, 0)})
    a2 = add(hover, flap(1), {'shR': (-20, 0, 30), 'shL': (-20, 0, -30), 'spine': (26, 0, 0)})
    a3 = add(hover, flap(3), {'shR': (-110, 0, -10), 'elR': (10, 0, 0), 'spine': (6, 16, 0), 'jaw': (20, 0, 0)})
    a4 = add(hover, flap(1), {'shR': (-40, 0, 30), 'elR': (40, 0, 0), 'spine': (20, -16, 0)})
    pain = add(hover, flap(0, up=30, tip=(12, 0)), {'spine': (-20, 0, 0), 'head': (-25, 0, 0), 'shR': (20, 0, -40), 'shL': (20, 0, 40)})
    fold = {'wingL': (0, 30, 60), 'wingR': (0, -30, -60), 'wingtipL': (0, 60, 0), 'wingtipR': (0, -60, 0)}
    deaths = death_fall(side=1)
    deaths[0] = add(hover, flap(0, up=34, tip=(12, 0)), {'spine': (-20, 0, 0), 'head': (-35, 0, 0), 'shR': (-140, 0, -20), 'shL': (-140, 0, 20), 'show': ('rubble',)})
    deaths[1] = add(deaths[1], {'wingL': (0, -40, 0), 'wingR': (0, 40, 0), 'show': ('rubble',)})
    for k in (2, 3, 4):  # down, wings folded, a cloud of stone dust as it cracks apart
        deaths[k] = add({kk: v for kk, v in deaths[k].items() if not kk.startswith('wing')}, fold)
    deaths[2] = add(deaths[2], {'show': ('dust',)})
    return fly_frames({}, hover, [a0, a1, a2, a3, a4], pain, deaths, flap_kw={'up': 38, 'tip': (14, -20)}, extra=lambda k: {'tail1': (0, 0, 10 * (1 if k < 2 else -1))})


creature('fantasy_gargoyle', 'fantasy', 'Gargoyle', 'Gargoyles', build_fantasy_gargoyle, frames_fantasy_gargoyle, 0.72, 1.5, pool=None, blood='none',
         moves='fly', fly={'height': 5}, tags=['gargoyle', 'stone', 'winged', 'flying', 'statue', 'horns'], packs=['fantasy', 'horror', 'ancient'], radius=0.32,
         hit=5.8, stride=0.4, pain=0.15, keep=3,
         attacks=[melee(0.32, 0.45, [('attack3', 0.3), ('attack4', 0.14, True), ('idle_r0', 0.2)], 0.8),
                  melee(0.32, 0.5, [('attack0', 0.45), ('attack1', 0.16, True), ('attack2', 0.3)], 2.4)],
         stats=st(220, 18, 2.8, 70, 20), voice={'preset': 'golem', 'pitch': 1.5},
         notes='A grey stone gargoyle come to life: hunched, cracked and mossy, with pointed ears, swept-back horns, glowing orange eyes, stone bat wings '
               'and a bladed tail. Swoops down to claw; cracks apart into rubble when destroyed.')


# --------------------------------------------------------------------- dwarf warrior
def build_fantasy_dwarf(rig):
    skin = mt('skin', (0.55, 0.37, 0.28), rough=0.6)
    beard = mt('beard', (0.4, 0.17, 0.06), rough=0.95)
    mail = mt('mail', (0.3, 0.3, 0.32), 0.85, 0.5)
    iron = mt('iron', (0.24, 0.24, 0.26), 0.85, 0.4)
    leather = mt('leather', (0.2, 0.12, 0.06), rough=0.7)
    tunic = mt('tunic', (0.1, 0.16, 0.28), rough=0.9)
    gold = mt('gold', (0.7, 0.5, 0.15), 0.9, 0.35)
    m = skin_set(skin, skin, cloth=mail, cloth2=tunic, feet=leather)
    m['arm'] = mail
    m['forearm'] = m['hand'] = leather
    hips, spine, head = biped(rig, m, chest=(0.5, 0.32, 0.32), arm_r=0.08, leg_r=0.11, hip_w=0.11, upper=0.25, fore=0.23, thigh=0.25, shin=0.23,
                              torso=0.85, foot=(0.14, 0.24, 0.08))
    sk = cyl(hips, 0.22, 0.26, (0, 0.0, -0.1), m=mail, r2=0.19, seg=16, name='mail_skirt', axis='Z')
    sk.scale = (1.0, 0.82, 1.0)
    box(hips, (0.46, 0.32, 0.08), (0, 0, 0.05), m=leather, bev=0.02, name='belt')
    box(hips, (0.1, 0.03, 0.08), (0, -0.17, 0.05), m=gold, bev=0.01, name='buckle')
    for side, sx in (('R', -1), ('L', 1)):
        ball(rig.joints['sh' + side], 0.12, (sx * 0.02, 0, 0.02), scale=(1.15, 1.1, 0.8), m=iron, name='pauldron' + side)
    # a broad face, a big nose, a long red beard in two braids, and a round helm with a nose guard and a gold crest
    head_human(head, skin, mt('eye', (0.04, 0.03, 0.03), rough=0.4), r=0.12)
    ball(head, 0.035, (0, -0.125, 0.09), scale=(1.0, 0.9, 1.1), m=skin, name='nose')
    ball(head, 0.135, (0, 0.005, 0.19), scale=(1.0, 1.05, 0.7), m=iron, name='helm')
    torus(head, 0.128, 0.014, (0, 0.005, 0.14), m=gold, seg=20, seg2=5, name='helm_rim')
    box(head, (0.025, 0.03, 0.1), (0, -0.138, 0.1), m=iron, bev=0.006, name='nose_guard')
    box(head, (0.025, 0.24, 0.05), (0, 0.0, 0.28), m=gold, bev=0.01, name='crest')
    cyl(head, 0.05, 0.26, (0, -0.085, -0.05), rot=(12, 0, 0), m=beard, r2=0.1, seg=12, name='beard', axis='Z')
    box(head, (0.13, 0.03, 0.03), (0, -0.122, 0.055), m=beard, bev=0.01, name='moustache')
    for sx in (-1, 1):
        cyl(head, 0.018, 0.12, (sx * 0.025, -0.115, -0.22), rot=(12, 0, 0), m=beard, r2=0.012, seg=6, name=f'braid{sx}', axis='Z')
        ball(head, 0.016, (sx * 0.025, -0.13, -0.28), m=gold, name=f'bead{sx}')
    axe(held(rig, 'R', rot=(-14, 0, 0)), length=0.62, head_m=iron, size=1.1, double=True)
    shield_round(rig, 'L', r=0.2, m=mt('shield', (0.22, 0.13, 0.06)), rim=iron, boss_m=gold, at=(0, -0.09, -0.12))


creature('fantasy_dwarf', 'fantasy', 'Dwarf warrior', 'Dwarves', build_fantasy_dwarf, frames_fantasy_orc, 0.62, 0.95,
         tags=['dwarf', 'warrior', 'axe', 'shield', 'beard', 'helmet'], packs=['fantasy', 'ancient'], radius=0.28, hit=5.0, stride=0.3, pain=0.25,
         attacks=[swipe(0.28, 0.5, 0.9, t=(0.36, 0.14, 0.3))], stats=st(160, 20, 1.9, 70, 16), voice={'preset': 'soldier', 'pitch': 0.75},
         notes='A short, broad warrior in mail and a dark blue tunic, with a long red beard in two braids under a round iron helm with a nose guard and a '
               'gold crest, a double-bladed axe and a round shield. Tough; chops up close.')


# --------------------------------------------------------------------- dark elf archer
def build_fantasy_dark_elf(rig):
    skin = mt('skin', (0.24, 0.27, 0.34), rough=0.5)
    hair = mt('hair', (0.78, 0.8, 0.84), rough=0.75)
    leather = mt('leather', (0.05, 0.05, 0.06), rough=0.6)
    teal = mt('trim', (0.05, 0.28, 0.3), 0.3, 0.5)
    silver = mt('silver', (0.6, 0.62, 0.66), 0.9, 0.3)
    m = skin_set(skin, skin, cloth=leather, cloth2=leather, feet=leather)
    m['arm'] = m['hand'] = leather
    hips, spine, head = biped(rig, m, chest=(0.32, 0.2, 0.3), arm_r=0.05, leg_r=0.075, hip_w=0.08, upper=0.31, fore=0.3, thigh=0.46, shin=0.45)
    box(spine, (0.33, 0.21, 0.04), (0, 0, 0.3), m=teal, bev=0.01, name='sash')
    box(hips, (0.3, 0.21, 0.26), (0, 0, -0.1), m=leather, bev=0.03, name='tasset')
    box(hips, (0.08, 0.02, 0.24), (0, -0.11, -0.1), m=teal, bev=0.005, name='tasset_trim')
    box(spine, (0.34, 0.03, 0.78), (0, 0.13, 0.08), rot=(8, 0, 0), m=mt('cloak', (0.03, 0.06, 0.07), rough=0.9), bev=0.01, name='cloak')
    for side, sx in (('R', -1), ('L', 1)):
        box(rig.joints['sh' + side], (0.12, 0.14, 0.06), (sx * 0.02, 0, 0.04), rot=(0, sx * -20, 0), m=silver, bev=0.02, name='spaulder' + side)
    head_human(head, skin, glow('eye', (0.75, 0.35, 1.0), 2.4), r=0.1)
    box(head, (0.19, 0.2, 0.05), (0, 0.01, 0.2), m=hair, bev=0.02, name='hair_top')
    cyl(head, 0.03, 0.42, (0, 0.11, -0.02), rot=(10, 0, 0), m=hair, r2=0.05, seg=8, name='braid', axis='Z')
    torus(head, 0.098, 0.008, (0, 0.0, 0.17), m=silver, seg=18, seg2=4, name='circlet')
    for sx in (-1, 1):
        cyl(head, 0.022, 0.14, (sx * 0.085, 0.01, 0.12), rot=(-35, sx * 70, 0), m=skin, r2=0.003, seg=8, name=f'ear{sx}', axis='Z')
    q = empty('quiver', spine, (0.08, 0.15, 0.36), (0, -20, 0))
    cyl(q, 0.045, 0.38, (0, 0, 0), m=leather, seg=10, name='quiver', axis='Z')
    for k in range(4):
        cyl(q, 0.006, 0.12, (-0.02 + k * 0.014, 0.0, 0.23), m=teal, seg=4, name=f'arrow{k}', axis='Z')
    bow(rig, 'L', m=mt('bow', (0.08, 0.07, 0.09)), string=silver, size=1.0)
    ar = held(rig, 'R', name='arrow', rot=(0, 0, 0))
    cyl(ar, 0.006, 0.5, (0, -0.22, 0), m=mt('shaft', (0.1, 0.09, 0.1)), seg=6, name='arrow_shaft')
    prism(ar, [(-0.46, -0.02), (-0.52, 0.0), (-0.46, 0.02)], 0.01, m=silver, name='arrow_tip')
    rig.parts['arrow'] = ar


creature('fantasy_dark_elf', 'fantasy', 'Dark elf', 'Elves', build_fantasy_dark_elf, frames_fantasy_cult_archer, 0.86, 1.1,
         tags=['elf', 'dark elf', 'archer', 'bow', 'ranged'], packs=['fantasy'], radius=0.26, hit=6.8, stride=0.38, pain=0.45, keep=5,
         attacks=[shoot('fireball', [('attack0', 0.5), ('attack1', 0.12, True), ('attack1', 0.25)], lo=2, cooldown=1.8, missile='bolt')],
         stats=st(60, 14, 2.8, 65, 28), voice={'preset': 'human', 'pitch': 1.25},
         notes='A tall, slender elf with slate-blue skin, a long silver-white braid, swept-back pointed ears and glowing violet eyes, in black leathers '
               'with teal trim, silver shoulder guards and a dark cloak. Keeps its distance and shoots fast (an energy bolt until there is an arrow missile).')


# --------------------------------------------------------------------- forest spirit
def build_fantasy_forest_spirit(rig):
    bark = mt('bark', (0.2, 0.14, 0.08), rough=0.9)
    bark_d = mt('bark_dark', (0.08, 0.055, 0.035), rough=0.95)
    moss = mt('moss', (0.15, 0.24, 0.07), rough=0.95)
    leaf = mt('leaf', (0.2, 0.38, 0.1), rough=0.8)
    leaf2 = mt('leaf_dark', (0.1, 0.22, 0.06), rough=0.85)
    hips, spine, head = spirit_body(rig, bark, bark_d, length=0.62, top=0.16, bottom=0.24)
    ball(spine, 0.1, (0, -0.07, 0.32), scale=(1.0, 0.8, 1.2), m=glow('heart', (0.55, 1.0, 0.3), 1.6), name='heart')
    for k, a in enumerate((0, 40, 90, 140, 180, 220, 320)):  # twisted roots round the trunk, open at the front over the heart
        r = math.radians(a)
        cyl(spine, 0.028, 0.56, (math.cos(r) * 0.15, math.sin(r) * 0.11, 0.27), rot=(math.sin(r) * 10, -math.cos(r) * 10, 0), m=bark_d, r2=0.018, seg=6,
            name=f'root{k}', axis='Z')
    for side, sx in (('R', -1), ('L', 1)):
        blob(rig.joints['sh' + side], 0.08, (sx * 0.02, 0, 0.04), scale=(1.3, 1.2, 0.7), m=leaf if side == 'R' else leaf2, name='leaves' + side)
        for k in range(3):
            cyl(rig.joints['hand' + side], 0.012, 0.2, ((k - 1) * 0.025, -0.02, -0.11), rot=(16, sx * (k - 1) * 10, 0), m=bark_d, r2=0.002, seg=5,
                name=f'twig{side}{k}', axis='Z')
    blob(spine, 0.1, (0.05, 0.1, 0.5), scale=(1.4, 1.0, 0.4), m=moss, name='moss')
    ball(head, 0.1, (0, 0, 0.1), scale=(0.85, 0.9, 1.2), m=bark, name='head')
    box(head, (0.13, 0.04, 0.035), (0, -0.075, 0.15), m=bark_d, bev=0.01, name='brow')
    eyes(head, glow('eye', (0.75, 1.0, 0.4), 2.6), y=-0.085, z=0.115, dx=0.032, r=0.017, scale=(1.2, 1, 0.8))
    ball(head, 0.022, (0, -0.088, 0.04), scale=(1.6, 0.5, 0.8), m=bark_d, name='mouth')
    for k in range(6):  # a crown of twigs, each with a tuft of leaves
        c = empty(f'twig{k}', head, ((k - 2.5) * 0.032, 0.02, 0.2), (-12 + (k % 2) * 16, (k - 2.5) * 13, 0))
        cyl(c, 0.014, 0.2, (0, 0, 0.1), m=bark_d, r2=0.004, seg=6, name=f'twig_wood{k}', axis='Z')
        blob(c, 0.05, (0, 0, 0.2), scale=(1.3, 1.0, 0.8), m=leaf if k % 2 else leaf2, name=f'crown_leaves{k}')
    spirit_fx(rig, hips, glow('spore', (0.55, 0.95, 0.35), 0.7))
    rig.parts['charge'] = orb(rig.joints['handR'], (0, -0.04, -0.12), 0.08, glow('ch', (0.5, 1.0, 0.3), 2.2), glow('ch_c', (0.9, 1.0, 0.8), 3.2), name='charge')


creature('fantasy_forest_spirit', 'fantasy', 'Forest spirit', 'Spirits', build_fantasy_forest_spirit, frames_fantasy_fire_elemental, 0.95, 1.25,
         pool=(0.07, 0.1, 0.03), blood='none', moves='fly', fly={'height': 1}, extra={'pool_at': 'root', 'pool_scale': 0.9},
         tags=['spirit', 'forest', 'nature', 'tree', 'magic', 'roots'], packs=['fantasy', 'survival'], radius=0.3, hit=7.6, stride=0.35, pain=0.3, keep=3,
         attacks=[fire('bolt', cd=2.0, lo=1.5, t=(0.45, 0.14, 0.25), last='attack1'), melee(0.3, 0.5, [('attack2', 0.3), ('attack3', 0.14, True), ('idle_r0', 0.25)], 0.9)],
         stats=st(140, 14, 2.0, 55, 22), voice={'preset': 'spirit', 'pitch': 0.9},
         notes='A drifting figure of bark and twisted roots with a glowing green heart, green eyes in a wooden face and a crown of leafy twigs. '
               'Throws green bolts and lashes with twig claws; crumbles into drifting spores when destroyed.')


# --------------------------------------------------------------------- alien sniper, commander and sentinel (the trooper's kin)
ALIEN_SOLDIERS = {
    'sniper': dict(skin=(0.33, 0.38, 0.32), dark=(0.09, 0.11, 0.08), shell=(0.2, 0.24, 0.13), eye=(1.0, 0.3, 0.1), energy=(1.0, 0.35, 0.15)),
    'commander': dict(skin=(0.3, 0.3, 0.42), dark=(0.08, 0.08, 0.12), shell=(0.55, 0.42, 0.14), eye=(0.4, 1.0, 1.0), energy=(0.3, 0.9, 1.0)),
    'sentinel': dict(skin=(0.36, 0.3, 0.3), dark=(0.12, 0.08, 0.08), shell=(0.42, 0.12, 0.08), eye=(1.0, 0.85, 0.2), energy=(1.0, 0.6, 0.1)),
    'scout': dict(skin=(0.5, 0.45, 0.3), dark=(0.14, 0.12, 0.08), shell=(0.18, 0.34, 0.36), eye=(0.5, 1.0, 0.4), energy=(0.6, 1.0, 0.3)),
    'hunter': dict(skin=(0.44, 0.33, 0.22), dark=(0.12, 0.08, 0.05), shell=(0.3, 0.2, 0.1), eye=(1.0, 0.3, 0.1), energy=(1.0, 0.5, 0.15)),
    'infiltrator': dict(skin=(0.26, 0.23, 0.34), dark=(0.06, 0.05, 0.08), shell=(0.14, 0.12, 0.18), eye=(0.85, 0.6, 1.0), energy=(0.75, 0.4, 1.0)),
}


def make_alien_soldier(kind):
    A = ALIEN_SOLDIERS[kind]
    big = kind == 'sentinel'

    def build(rig):
        skin = mt('skin', A['skin'], rough=0.5)
        dark = mt('dark', A['dark'], rough=0.6)
        shell = mt('shell', A['shell'], 0.55 if kind == 'commander' else 0.3, 0.4)
        eye = glow('eye', A['eye'], 2.2)
        energy = glow('energy', A['energy'], 2.0)
        m = {'legs': dark, 'torso': shell, 'skin': skin, 'arm': skin, 'forearm': skin, 'hand': dark, 'shin': skin, 'feet': dark}
        small = kind == 'scout'
        hips, spine, head = biped(rig, m, chest=(0.44, 0.28, 0.36) if big else (0.3, 0.19, 0.28) if small else (0.34, 0.21, 0.32),
                                  arm_r=0.06 if big else 0.042 if small else 0.048, leg_r=0.08 if big else 0.058 if small else 0.066,
                                  hip_w=0.1 if big else 0.08 if small else 0.09, upper=0.33, fore=0.33, thigh=0.42, shin=0.46, torso=1.0 if small else 1.05,
                                  digi=True, hands='claw', feet='claw')
        for k in range(4):
            box(spine, ((0.38 if big else 0.28) - k * 0.03, 0.3 if big else 0.23, 0.05), (0, 0.0, 0.2 + k * 0.08), m=shell if k % 2 == 0 else dark, bev=0.02,
                name=f'segment{k}')
        for side, sx in (('R', -1), ('L', 1)):
            ball(rig.joints['sh' + side], 0.12 if big else 0.085, (sx * 0.02, 0, 0.02), scale=(1.2, 1.1, 0.8), m=shell, name='pad' + side)
        alien_head(rig, head, skin, dark, eye, crest=None if kind in ('sniper', 'infiltrator') else shell, eyes3=kind != 'sniper')
        gun = rig.joint('gun', rig.joints['handR'], (0, 0, -0.06), (90, 0, 0))
        if kind == 'sniper':
            # a ragged camouflage cape, a lens over one eye, and a long rifle with a scope
            box(spine, (0.36, 0.03, 0.72), (0, 0.13, 0.15), rot=(10, 0, 0), m=mt('cape', (0.12, 0.14, 0.08), rough=0.95), bev=0.01, name='cape')
            for k in range(4):
                box(spine, (0.07, 0.03, 0.14), (-0.13 + k * 0.085, 0.16, -0.24 - (k % 2) * 0.05), rot=(10, 0, 0), m=mt('cape', (0.12, 0.14, 0.08), rough=0.95),
                    bev=0.005, name=f'cape_rag{k}')
            cyl(head, 0.026, 0.05, (-0.04, -0.105, 0.12), m=dark, seg=10, name='eyepiece')
            ball(head, 0.022, (-0.04, -0.13, 0.12), scale=(1, 0.4, 1), m=energy, name='eyepiece_lens')
            ball(gun, 0.06, (0, 0.0, 0.0), scale=(0.9, 1.8, 0.9), m=shell, name='gun_body')
            cyl(gun, 0.018, 0.6, (0, -0.38, 0.0), m=dark, seg=8, name='gun_barrel')
            cyl(gun, 0.025, 0.16, (0, -0.06, 0.07), m=dark, seg=10, name='scope')
            ball(gun, 0.022, (0, -0.14, 0.07), scale=(1, 0.4, 1), m=energy, name='scope_lens')
            ball(gun, 0.04, (0, 0.1, 0.03), m=energy, name='gun_cell')
            torus(gun, 0.03, 0.007, (0, -0.66, 0.0), rot=(90, 0, 0), m=energy, seg=12, seg2=4, name='muzzle_ring')
            rig.parts['flash'] = E.energy_flash(gun, (0, -0.72, 0.0), 0.22, rot=(0, 0, 180))
            return
        if kind == 'hunter':
            # no gun: long bone blades along both forearms, quills down the back, a harness of hide
            bone = mt('bone', (0.82, 0.75, 0.58), rough=0.45)
            for side, sx in (('R', -1), ('L', 1)):
                prism(rig.joints['el' + side], [(0.02, 0.02), (-0.02, -0.1), (-0.07, -0.4), (-0.02, -0.5), (0.03, -0.22)], 0.014, (sx * 0.05, 0, 0.0),
                      m=bone, name='blade' + side)
            for k in range(4):
                cyl(spine, 0.016, 0.2 - k * 0.02, (-0.06 + 0.04 * k, 0.12, 0.55 - k * 0.1), rot=(-50, 0, -20 + 13 * k), m=bone, r2=0.002, seg=6,
                    name=f'quill{k}', axis='Z')
            box(spine, (0.05, 0.22, 0.46), (0, 0, 0.3), rot=(0, 38, 0), m=dark, bev=0.01, name='harness')
            rig.parts['slash'] = sparks(rig.joints['handR'], (0, -0.1, -0.2), 0.16, name='slash', seed=6)
            return
        if kind == 'infiltrator':
            # a hooded dark cloak; three pale eyes glowing in the hood; a small pistol
            cloak = mt('cloak', (0.09, 0.08, 0.12), rough=0.9)
            ball(head, 0.13, (0, 0.03, 0.12), scale=(1.0, 1.15, 1.05), m=cloak, name='hood')
            box(head, (0.2, 0.05, 0.03), (0, -0.1, 0.22), m=cloak, bev=0.012, name='hood_brim')
            box(spine, (0.42, 0.03, 0.95), (0, 0.14, 0.06), rot=(8, 0, 0), m=cloak, bev=0.01, name='cloak')
            for sx in (-1, 1):
                box(spine, (0.06, 0.2, 0.9), (sx * 0.2, 0.02, 0.06), rot=(4, 0, sx * -4), m=cloak, bev=0.01, name=f'cloak_side{sx}')
            ball(spine, 0.2, (0, 0.0, 0.55), scale=(1.25, 0.9, 0.4), m=cloak, name='mantle')
            ball(gun, 0.04, (0, -0.01, 0.0), scale=(0.9, 1.5, 0.9), m=shell, name='gun_body')
            cyl(gun, 0.016, 0.1, (0, -0.09, 0.0), m=dark, seg=8, name='gun_barrel')
            ball(gun, 0.02, (0, 0.03, 0.03), m=energy, name='gun_cell')
            rig.parts['flash'] = E.energy_flash(gun, (0, -0.17, 0.0), 0.13, rot=(0, 0, 180))
            return
        if kind == 'scout':
            # a short carbine, a tall feeler-like antenna, a satchel on a strap
            ball(gun, 0.06, (0, -0.02, 0.0), scale=(0.9, 1.4, 0.9), m=shell, name='gun_body')
            cyl(gun, 0.024, 0.16, (0, -0.16, 0.0), m=dark, seg=10, name='gun_barrel')
            torus(gun, 0.032, 0.007, (0, -0.16, 0.0), rot=(90, 0, 0), m=energy, seg=12, seg2=4, name='gun_ring')
            rig.parts['flash'] = E.energy_flash(gun, (0, -0.28, 0.0), 0.16, rot=(0, 0, 180))
            for sx in (-1, 1):
                cyl(head, 0.007, 0.22, (sx * 0.035, 0.04, 0.24), rot=(-25, sx * 12, 0), m=dark, r2=0.003, seg=6, name=f'antenna{sx}', axis='Z')
                ball(head, 0.014, (sx * 0.056, 0.086, 0.338), m=energy, name=f'antenna_tip{sx}')
            box(spine, (0.05, 0.22, 0.46), (0, 0, 0.3), rot=(0, -38, 0), m=dark, bev=0.01, name='strap')
            box(hips, (0.14, 0.08, 0.12), (0.15, 0.02, 0.0), m=mt('satchel', (0.28, 0.22, 0.14), rough=0.8), bev=0.02, name='satchel')
            return
        ball(gun, 0.08, (0, -0.02, 0.0), scale=(0.9, 1.6, 0.9), m=shell, name='gun_body')
        cyl(gun, 0.03, 0.28, (0, -0.24, 0.0), m=dark, seg=10, name='gun_barrel')
        ball(gun, 0.045, (0, 0.06, 0.06), m=energy, name='gun_cell')
        for k in range(3):
            torus(gun, 0.04, 0.008, (0, -0.15 - k * 0.07, 0.0), rot=(90, 0, 0), m=energy, seg=14, seg2=4, name=f'gun_ring{k}')
        rig.parts['flash'] = E.energy_flash(gun, (0, -0.42, 0.0), 0.2, rot=(0, 0, 180))
        if kind == 'commander':
            # a red cape, a second, taller crest, spikes at the collar, and an energy blade along the left forearm
            box(spine, (0.4, 0.03, 0.95), (0, 0.14, 0.08), rot=(8, 0, 0), m=mt('cape', (0.32, 0.04, 0.06), rough=0.85), bev=0.01, name='cape')
            prism(head, [(0.0, 0.16), (0.3, 0.45), (0.26, 0.3), (0.12, 0.12)], 0.025, m=energy, name='crest_fin')
            spikes(spine, shell, [(-0.12, 0.05, 0.62), (0.12, 0.05, 0.62)], r=0.03, h=0.16, tilt=(20, 0, 0), name='collar_spike')
            cyl(rig.joints['elL'], 0.014, 0.46, (0.05, -0.02, -0.4), m=energy, r2=0.003, seg=4, name='blade', axis='Z')
            box(rig.joints['elL'], (0.06, 0.06, 0.16), (0.04, -0.02, -0.18), m=shell, bev=0.015, name='blade_mount')
        else:
            # a tall shell shield on the left arm with a glowing seam, and heavy horn plates on the head
            sj = rig.joint('shield', rig.joints['elL'], (0.0, -0.1, -0.16))
            box(sj, (0.34, 0.05, 0.62), (0, 0, 0), m=shell, bev=0.04, name='shield')
            box(sj, (0.04, 0.055, 0.5), (0, -0.003, 0), m=energy, bev=0.008, name='shield_seam')
            spikes(sj, dark, [(-0.12, 0.0, 0.28), (0.12, 0.0, 0.28)], r=0.025, h=0.12, tilt=(0, 0, 0), name='shield_spike')
            for sx in (-1, 1):
                box(head, (0.04, 0.16, 0.08), (sx * 0.08, 0.04, 0.17), rot=(-20, 0, sx * -10), m=shell, bev=0.015, name=f'horn_plate{sx}')
    return build


def frames_alien_soldier(kind):
    def frames():
        if kind == 'hunter':  # runs hunched, leaps in and slashes with its bone blades
            st_ = {'spine': (24, 0, 0), 'head': (-22, 0, 0), 'shR': (-40, 0, -14), 'elR': (-56, 0, 0), 'shL': (-34, 0, 16), 'elL': (-60, 0, 0),
                   'hipR': (-24, 0, -6), 'hipL': (-16, 0, 6), 'knR': (26, 0, 0), 'knL': (22, 0, 0), '@root': (0, 0, -0.04)}
            walks = [add(w, {'head': (-26, 0, 0)}) for w in run_cycle(swing=32, knee=70, arm=34, lean=26, elbow=70)]
            crouch = {'@root': (0, 0, -0.14), 'spine': (36, 0, 0), 'head': (-34, 0, 0), 'hipR': (-60, 0, -6), 'hipL': (-60, 0, 6), 'knR': (90, 0, 0),
                      'knL': (90, 0, 0), 'shR': (20, 0, -20), 'shL': (20, 0, 20), 'elR': (-60, 0, 0), 'elL': (-60, 0, 0)}
            slash = {'@root': (0, -0.08, 0.1), 'spine': (24, -16, 0), 'head': (-24, 0, 0), 'shR': (-120, 0, 30), 'elR': (-10, 0, 0), 'shL': (-60, 0, -10),
                     'elL': (-40, 0, 0), 'hipR': (10, 0, 0), 'knR': (50, 0, 0), 'hipL': (-30, 0, 0), 'knL': (70, 0, 0), 'show': ('slash',)}
            follow = add(st_, {'spine': (14, 22, 0), 'shR': (-40, 0, 60), 'elR': (-10, 0, 0), 'shL': (-50, 0, -20)})
            pain = add(st_, {'spine': (-16, 0, 8), 'head': (-20, -12, 0)})
            return humanoid_set(st_, walks, [crouch, slash, follow], pain, death_fall(side=-1))
        stance = {'spine': (8, 0, 0), 'head': (-4, 0, 0), 'shR': (-40, 0, -10), 'elR': (-50, 0, 0), 'gun': (40, 0, 0), 'shL': (-10, 0, 14), 'elL': (-30, 0, 0)}
        if kind == 'sentinel':
            stance = add(stance, {'shL': (-16, 0, -6), 'elL': (-10, 0, 0)})  # the shield carried in front
        heavy = kind == 'sentinel'
        walks = [add(upper(stance), w) for w in walk(swing=16 if heavy else 24, knee=26 if heavy else 34, arm=6 if heavy else 14)]
        aim = {**stance, 'shR': (-88, 0, 6), 'elR': (-4, 0, 0), 'gun': (2, 0, 0), 'spine': (4, -10, 0), 'head': (-4, 8, 0)}  # the rifle level, pointing ahead
        if kind != 'sentinel':  # (the sentinel keeps its shield in front)
            aim.update({'shL': (-70, 0, -24), 'elL': (-40, 0, 0)})
        if kind == 'sniper':
            aim.update({'head': (6, 10, 0), 'spine': (8, -10, 0)})  # head down to the scope
        shot = add(aim, {'show': ('flash',)})
        attacks = [aim, shot]
        if kind == 'commander':
            attacks += [add(stance, {'shL': (-150, 0, 30), 'elL': (-40, 0, 0), 'spine': (-6, -20, 0)}),
                        add(stance, {'shL': (-60, 0, -30), 'elL': (20, 0, 0), 'spine': (20, 24, 0), '@root': (0, -0.06, 0)})]
        pain = add(stance, {'spine': (-20, 0, 0), 'head': (-25, 0, 0), 'shL': (20, 0, 30)})
        return humanoid_set(stance, walks, attacks, pain, death_fall(side=-1, extra={'gun': (40, 0, 0)}))
    return frames


creature('alien_sniper', 'aliens', 'Alien sniper', 'Alien soldiers', make_alien_soldier('sniper'), frames_alien_soldier('sniper'), 0.9, 1.42, pool=GREEN,
         blood='ichor', tags=['alien', 'sniper', 'rifle', 'scope', 'ranged', 'camouflage'], packs=['scifi'], radius=0.27, hit=7.2, stride=0.42, pain=0.4, keep=4,
         attacks=[shoot('fireball', [('attack0', 0.9), ('attack1', 0.12, True), ('attack0', 0.5)], lo=4, cooldown=3.0, missile='bolt')],
         stats=st(60, 30, 2.0, 45, 36), voice={'preset': 'alien', 'pitch': 1.1},
         notes='A lean grey-green alien under a ragged camouflage cape, a glowing lens over one eye, with a long scoped rifle. Stays far back and fires '
               'one slow, hard-hitting bolt at a time.')
creature('alien_commander', 'aliens', 'Alien commander', 'Alien soldiers', make_alien_soldier('commander'), frames_alien_soldier('commander'), 0.95, 1.25,
         pool=GREEN, blood='ichor', tags=['alien', 'commander', 'officer', 'cape', 'energy blade', 'rifle'], packs=['scifi'], radius=0.28, hit=7.6, stride=0.42,
         pain=0.25, keep=4,
         attacks=[shoot('fireball', [('attack0', 0.4), ('attack1', 0.1, True), ('attack0', 0.12), ('attack1', 0.1, True), ('attack0', 0.12), ('attack1', 0.1, True),
                                     ('attack0', 0.3)], lo=1.5, cooldown=2.2, missile='bolt'),
                  melee(0.28, 0.55, [('attack2', 0.3), ('attack3', 0.14, True), ('attack3', 0.2)], 1.0)],
         stats=st(220, 18, 2.3, 75, 28), voice={'preset': 'alien', 'pitch': 0.85},
         notes='An alien officer in gold-bronze shell armour with a red cape, a tall glowing crest and three cyan eyes. Fires bursts of three bolts and '
               'cuts with an energy blade on its left arm.')
creature('alien_sentinel', 'aliens', 'Alien sentinel', 'Alien soldiers', make_alien_soldier('sentinel'), frames_alien_soldier('sentinel'), 1.0, 1.3,
         pool=GREEN, blood='ichor', tags=['alien', 'sentinel', 'guard', 'shield', 'armored', 'heavy'], packs=['scifi'], radius=0.32, hit=8.0, stride=0.4, pain=0.1,
         keep=4,
         attacks=[shoot('fireball', [('attack0', 0.5), ('attack1', 0.12, True), ('attack0', 0.2), ('attack1', 0.12, True), ('attack0', 0.35)], lo=0, cooldown=2.4,
                        missile='bolt')],
         stats=st(320, 12, 1.5, 55, 24), voice={'preset': 'alien-brute', 'pitch': 1.1},
         notes='A heavy alien guard in blood-red shell armour with horn plates on its head, carrying a tall shell shield with a glowing orange seam. '
               'Slow and hard to put down; fires pairs of orange bolts.')


# --------------------------------------------------------------------- mining robot
def build_robot_miner(rig):
    R_ = robot_mats((0.62, 0.42, 0.1), dark=(0.06, 0.055, 0.05), accent=(0.05, 0.05, 0.05), light=(1.0, 0.95, 0.7))
    hips, spine, head = robot_body(rig, R_, chest=(0.56, 0.38, 0.42), arm_r=0.065, leg_r=0.09)
    rust = mt('rust', (0.25, 0.1, 0.04), rough=0.9)
    steel = mt('drill_steel', (0.45, 0.45, 0.47), 0.9, 0.3)
    for k, (x, z) in enumerate(((0.16, 0.25), (-0.18, 0.45), (0.1, 0.52))):
        box(spine, (0.08, 0.01, 0.06), (x, -0.193, z), m=rust, bev=0.003, name=f'rust{k}')
    for k in range(4):
        box(spine, (0.07, 0.012, 0.05), (-0.21 + k * 0.14, -0.196, 0.6), rot=(0, 35, 0), m=R_['accent'], bev=0.003, name=f'hazard{k}')
    # a cab for a head: dark glass, a roll bar and a headlamp
    box(head, (0.2, 0.18, 0.14), (0, -0.02, 0.06), m=R_['plate'], bev=0.04, name='cab')
    box(head, (0.16, 0.02, 0.05), (0, -0.112, 0.07), m=R_['black'], bev=0.01, name='glass')
    rod(head, (-0.1, 0.06, 0.12), (-0.1, -0.08, 0.16), 0.012, m=R_['dark'], name='rollbar0')
    rod(head, (0.1, 0.06, 0.12), (0.1, -0.08, 0.16), 0.012, m=R_['dark'], name='rollbar1')
    rod(head, (-0.1, -0.08, 0.16), (0.1, -0.08, 0.16), 0.012, m=R_['dark'], name='rollbar2')
    cyl(head, 0.04, 0.06, (0, -0.07, 0.17), m=R_['dark'], seg=10, name='lamp_housing')
    ball(head, 0.032, (0, -0.1, 0.17), scale=(1, 0.4, 1), m=R_['light'], name='lamp')
    # a spinning drill for a right forearm, a three-pronged scoop on the left hand
    el = rig.joints['elR']
    cyl(el, 0.09, 0.14, (0, 0, -0.14), m=R_['dark'], seg=12, axis='Z', name='drill_motor')
    d = rig.joint('drill', el, (0, 0, -0.21))
    cyl(d, 0.008, 0.38, (0, 0, -0.19), m=steel, r2=0.085, seg=12, axis='Z', name='drill_bit')
    for k in range(4):
        torus(d, 0.075 - k * 0.017, 0.011, (0.0, 0.006 * (k % 2), -0.05 - k * 0.08), rot=(8, 0, 0), m=steel, seg=12, seg2=4, name=f'drill_flute{k}')
    rig.parts['grind'] = sparks(d, (0, 0, -0.4), 0.3, name='grind', seed=7)
    for k in (-1, 0, 1):
        cyl(rig.joints['handL'], 0.016, 0.15, (k * 0.03, -0.03, -0.1), rot=(20, k * 8, 0), m=R_['dark'], r2=0.004, seg=6, name=f'prong{k}', axis='Z')
    box(spine, (0.36, 0.16, 0.3), (0, 0.24, 0.4), m=R_['dark'], bev=0.03, name='engine')
    for sx in (-1, 1):
        cyl(spine, 0.03, 0.26, (sx * 0.12, 0.26, 0.66), m=R_['joint'], seg=8, name=f'stack{sx}', axis='Z')
    wreck_parts(rig, spine, (0, -0.05, 0.4), 0.42)


def frames_robot_miner():
    stance = {'shR': (-40, 0, -10), 'elR': (-40, 0, 0), 'shL': (-10, 0, 12), 'elL': (-30, 0, 0), 'spine': (8, 0, 0), **legs_still(6, 8)}
    walks = [add(upper(stance), {k: v for k, v in w.items() if k not in ('shR', 'elR')}, {'spine': (8, 0, 6 * [1, 0, -1, 0][k]), 'drill': (0, 0, 30 * k)})
             for k, w in enumerate(walk(swing=16, knee=26, arm=8))]
    wind = add(stance, {'shR': (-20, 0, -20), 'elR': (-70, 0, 0), 'spine': (-6, 16, 0), 'drill': (0, 0, 40)})
    thrust = add(stance, {'shR': (-60, 0, 10), 'elR': (30, 0, 0), 'spine': (24, -14, 0), 'drill': (0, 0, 120), '@root': (0, -0.08, 0), 'show': ('grind',)})
    grind = add(stance, {'shR': (-56, 0, 8), 'elR': (28, 0, 0), 'spine': (20, -10, 0), 'drill': (0, 0, 200), '@root': (0, -0.06, 0), 'show': ('grind',)})
    pain = add(stance, {'spine': (-10, 0, 6), 'head': (-14, 10, 0), 'show': ('sparks',)})
    deaths = death_kneel(extra={}, pool=True)
    deaths[0] = add(deaths[0], {'show': ('sparks', 'boom')})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    deaths[2] = add(deaths[2], {'show': ('boom', 'smoke')})
    deaths[3] = add(deaths[3], {'show': ('smoke',)})
    deaths[4] = add(deaths[4], {'show': ('smoke',)})
    return humanoid_set(stance, walks, [wind, thrust, grind], pain, deaths)


creature('robot_miner', 'robots', 'Mining robot', 'Industrial robots', build_robot_miner, frames_robot_miner, 1.05, 1.45, pool=OIL, blood='oil',
         tags=['robot', 'mining', 'drill', 'industrial', 'machine', 'headlamp'], packs=['scifi', 'urban', 'survival'], radius=0.42, hit=8.0, stride=0.42, pain=0.12,
         keep=5, attacks=[melee(0.42, 0.6, [('attack0', 0.5), ('attack1', 0.16, True), ('attack2', 0.2, True), ('attack0', 0.3)], 1.4)],
         stats=st(320, 24, 1.4, 70, 18), voice={'preset': 'mech', 'pitch': 1.2},
         notes='A squat, scuffed yellow mining robot with a cab for a head, a headlamp and a roll bar, a big spinning drill for a right arm and a '
               'three-pronged scoop for a left hand. Slow; drills into anything in front of it. Blows up when destroyed.')


# --------------------------------------------------------------------- malfunctioning robot (a broken service robot)
def build_robot_broken(rig):
    R_ = robot_mats((0.7, 0.7, 0.66), dark=(0.05, 0.055, 0.06), accent=(0.1, 0.45, 0.75), light=(0.35, 0.8, 1.0))
    hips, spine, head = robot_body(rig, R_, chest=(0.4, 0.26, 0.34))
    soot = mt('soot', (0.04, 0.035, 0.03), rough=1.0)
    wires = (mt('wire_r', (0.6, 0.12, 0.05), rough=0.5), mt('wire_y', (0.7, 0.6, 0.1), rough=0.5), mt('wire_b', (0.1, 0.3, 0.7), rough=0.5))
    ball(head, 0.11, (0, 0, 0.08), scale=(1.0, 0.95, 0.85), m=R_['plate'], name='dome')
    box(head, (0.15, 0.04, 0.05), (0, -0.095, 0.07), m=R_['black'], bev=0.012, name='visor')
    ball(head, 0.018, (-0.035, -0.117, 0.07), m=R_['light'], name='eye_ok')
    ball(head, 0.015, (0.035, -0.117, 0.07), m=glow('eye_bad', (1.0, 0.3, 0.05), 2.0), name='eye_bad')
    box(head, (0.07, 0.012, 0.008), (0.02, -0.12, 0.085), rot=(0, 35, 0), m=soot, bev=0.002, name='visor_crack')
    ball(head, 0.045, (0.08, 0.0, 0.13), scale=(1, 1, 0.5), m=soot, name='scorch_head')
    for k in range(3):
        box(spine, (0.1, 0.012, 0.025), (-0.08 + k * 0.08, -0.137, 0.5), m=R_['accent'], bev=0.003, name=f'stripe{k}')
    # a panel torn off the chest shows its wiring; scorch marks; the left forearm is gone, wires hang from the elbow
    box(spine, (0.16, 0.02, 0.15), (0.08, -0.135, 0.36), m=R_['black'], bev=0.01, name='torn_hole')
    for k in range(5):
        rod(spine, (0.04 + k * 0.025, -0.14, 0.34 + (k % 2) * 0.05), (0.05 + k * 0.03, -0.2 - (k % 3) * 0.03, 0.3 - k * 0.03), 0.009, m=wires[k % 3],
            name=f'wire{k}')
    ball(spine, 0.07, (-0.12, -0.13, 0.3), scale=(1, 0.3, 1), m=soot, name='scorch0')
    for o in list(rig.joints['elL'].children_recursive):
        if o.type == 'MESH':
            o.hide_render = True
    el = rig.joints['elL']
    ball(el, 0.055, (0, 0, -0.02), m=R_['dark'], name='stump')
    for k in range(4):
        rod(el, ((k - 1.5) * 0.02, 0, -0.04), ((k - 1.5) * 0.04, -0.02 * (k % 2), -0.16 - 0.03 * (k % 3)), 0.008, m=wires[k % 3], name=f'stump_wire{k}')
    rig.parts['arc'] = sparks(el, (0, 0, -0.14), 0.22, name='arc', seed=9)
    # its one good hand holds a welding arc it uses as a weapon
    rig.parts['zap'] = orb(rig.joints['handR'], (0, -0.03, -0.1), 0.06, glow('zap', (0.4, 0.8, 1.0), 2.0), glow('zap_c', (0.9, 1.0, 1.0), 3.0), name='zap',
                           rings=False)
    wreck_parts(rig, spine, (0, -0.05, 0.4), 0.3)


def frames_robot_broken():
    stance = {'head': (10, 18, 14), 'spine': (6, 0, 8), 'shR': (-14, 0, -8), 'elR': (-30, 0, 0), 'shL': (6, 0, 20), **legs_still(4, 6)}
    walks = []
    for k, w in enumerate(walk(swing=18, knee=30, arm=10)):  # a lurching walk, twitching, sparking every other step
        walks.append(add(upper(stance), {kk: v for kk, v in w.items() if kk not in ('shL',)},
                         {'head': (0, 0, 10 * [1, 0, -1, 0][k]), 'spine': (0, 0, 6 * [1, 0, -1, 0][k]), 'show': ('arc',) if k % 2 == 0 else ()}))
    raise_ = add(stance, {'shR': (-120, 0, -20), 'elR': (-30, 0, 0), 'head': (-10, -10, 0), 'show': ('zap', 'arc')})
    cast = add(stance, {'shR': (-88, 0, 0), 'elR': (0, 0, 0), 'spine': (14, 0, 0), 'show': ('zap',)})
    flail0 = add(stance, {'shR': (-150, 0, 20), 'elR': (-50, 0, 0), 'spine': (-6, 20, 0), 'show': ('arc',)})
    flail1 = add(stance, {'shR': (-50, 0, 40), 'elR': (-10, 0, 0), 'spine': (20, -20, 0), '@root': (0, -0.05, 0), 'show': ('zap',)})
    pain = add(stance, {'spine': (-14, 0, 6), 'head': (-20, 16, 0), 'show': ('sparks', 'arc')})
    deaths = death_fall(side=1)
    deaths[0] = add(deaths[0], {'show': ('sparks', 'arc')})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    deaths[2] = add(deaths[2], {'show': ('smoke',)})
    deaths[3] = add(deaths[3], {'show': ('smoke',)})
    return humanoid_set(stance, walks, [raise_, cast, flail0, flail1], pain, deaths)


creature('robot_broken', 'robots', 'Malfunctioning robot', 'Androids', build_robot_broken, frames_robot_broken, 0.84, 1.15, pool=OIL, blood='oil',
         tags=['robot', 'malfunctioning', 'broken', 'service', 'sparks', 'electric'], packs=['scifi', 'urban', 'horror'], radius=0.28, hit=6.6, stride=0.36,
         pain=0.5, keep=3,
         attacks=[fire('bolt', cd=2.2, lo=1.5, t=(0.5, 0.14, 0.3), last='attack0'), melee(0.28, 0.45, [('attack2', 0.3), ('attack3', 0.14, True), ('idle_r0', 0.3)], 0.9)],
         stats=st(80, 12, 1.8, 80, 18), voice={'preset': 'android', 'pitch': 0.8},
         notes='A white service robot gone wrong: head cocked to one side, one eye flickering red, a cracked visor, a chest panel torn open over its '
               'wiring and a left arm ripped off at the elbow, spitting sparks. Lurches about, throws electric bolts and flails with a welding arc.')


# --------------------------------------------------------------------- hovering combat platform
def build_robot_platform(rig):
    R_ = robot_mats((0.32, 0.34, 0.32), dark=(0.05, 0.055, 0.06), accent=(0.8, 0.5, 0.05), light=(1.0, 0.2, 0.05))
    body = rig.joint('body', rig.root, (0, 0, 0.45))
    deck = cyl(body, 0.42, 0.1, (0, 0, 0), rot=(0, 0, 30), m=R_['plate'], seg=6, name='deck', axis='Z')
    cyl(body, 0.34, 0.08, (0, 0, -0.08), rot=(0, 0, 30), m=R_['dark'], seg=6, name='underside', axis='Z')
    for k in range(6):
        a = k / 6 * math.tau
        box(body, (0.12, 0.02, 0.05), (math.cos(a) * 0.365, math.sin(a) * 0.365, 0.0), rot=(0, 0, math.degrees(a) + 90), m=R_['accent'] if k % 2 else R_['black'],
            bev=0.004, name=f'edge{k}')
    ball(body, 0.17, (0, 0.06, 0.06), scale=(1.0, 1.0, 0.6), m=R_['plate'], name='dome')
    box(body, (0.18, 0.04, 0.05), (0, -0.09, 0.1), m=R_['black'], bev=0.012, name='sensor_band')
    for sx in (-1, 0, 1):
        ball(body, 0.018, (sx * 0.05, -0.112, 0.1), m=R_['light'], name=f'sensor{sx}')
    # a twin gun on a turret ring under the front, rocket pods on both sides, four glowing lift jets
    gun = rig.joint('gun', body, (0, -0.2, -0.1))
    box(gun, (0.14, 0.14, 0.09), (0, 0, 0), m=R_['dark'], bev=0.02, name='gun_mount')
    for sx in (-1, 1):
        cyl(gun, 0.018, 0.26, (sx * 0.035, -0.16, 0.0), m=R_['joint'], seg=8, name=f'gun_barrel{sx}')
    rig.parts['flash'] = flash(gun, (0, -0.3, 0.0), 0.15, rot=(0, 0, 180))
    for sx in (-1, 1):
        box(body, (0.12, 0.26, 0.12), (sx * 0.42, -0.02, 0.0), m=R_['plate'], bev=0.02, name=f'pod{sx}')
        for i in range(2):
            ball(body, 0.026, (sx * 0.42 + (i - 0.5) * 0.05, -0.15, 0.0), scale=(1, 0.4, 1), m=glow('tube', (1.0, 0.3, 0.05), 1.6), name=f'tube{sx}{i}')
    rig.parts['launch'] = empty('launch', body)
    for sx in (-1, 1):
        flash(rig.parts['launch'], (sx * 0.42, -0.22, 0.0), 0.16, rot=(0, 0, 180), name=f'launch{sx}')
    jet = glow('jet', (0.4, 0.7, 1.0), 1.6)
    for k in range(4):
        a = k / 4 * math.tau + math.pi / 4
        cyl(body, 0.05, 0.08, (math.cos(a) * 0.24, math.sin(a) * 0.24, -0.12), m=R_['joint'], seg=10, name=f'nozzle{k}', axis='Z')
        ball(body, 0.04, (math.cos(a) * 0.24, math.sin(a) * 0.24, -0.17), scale=(1, 1, 0.6), m=jet, name=f'jet{k}')
    cyl(body, 0.008, 0.2, (0.12, 0.12, 0.2), m=R_['dark'], seg=6, name='antenna', axis='Z')
    wreck_parts(rig, body, (0, 0, 0.05), 0.45)


def frames_robot_platform():
    f = {'idle': {'body': (0, 0, 0)}}
    for k in range(4):
        f[f'walk{k}'] = {'body': (6, 0, [4, 0, -4, 0][k]), '@root': (0, 0, 0.015 * [0, 1, 2, 1][k])}
    f['attack0'] = {'body': (-4, 0, 0), 'gun': (-6, 0, 0)}
    f['attack1'] = {'body': (-4, 0, 0), 'gun': (-6, 0, 0), 'show': ('flash',)}
    f['attack2'] = {'body': (-8, 0, 0)}
    f['attack3'] = {'body': (-6, 0, 0), 'show': ('launch',)}
    f['pain'] = {'body': (-12, 16, 0), 'show': ('sparks',)}
    f['death0'] = {'body': (-16, 24, 10), 'show': ('sparks', 'boom')}
    f['death1'] = {'body': (16, 40, 30), 'show': ('boom',)}
    f['death2'] = {'body': (10, 20, 40), 'show': ('smoke',)}
    wreck = {'body': (6, 14, 40), 'gun': (30, 0, 0), 'show': ('smoke', 'pool')}
    f['death3'] = wreck
    f['death4'] = add(wreck, {'show': ()})
    return f


creature('robot_platform', 'robots', 'Combat platform', 'Drones', build_robot_platform, frames_robot_platform, 0.45, 1.35, pool=OIL, blood='oil', moves='fly',
         fly={'height': 5}, tags=['drone', 'flying', 'hover', 'platform', 'gun', 'rockets', 'machine'], packs=['scifi', 'military'], radius=0.45, hit=3.6,
         stride=0.35, pain=0.15, keep=5, attacks=[gunfire(4, 1.8), rockets(2, 3.6, aim='attack2', flash='attack3')], stats=st(260, 8, 1.6, 65, 26),
         voice={'preset': 'mech', 'pitch': 1.4}, extra={'pool_at': 'body'},
         notes='A flat six-sided gunmetal hover platform with hazard-striped edges, a sensor dome with three red lights, four glowing lift jets, a twin '
               'gun underneath and a rocket pod on each side. Floats slowly, sprays bullets and fires pairs of rockets.')


# --------------------------------------------------------------------- cult leader (boss)
def build_boss_cult_leader(rig):
    skin = mt('skin', (0.5, 0.38, 0.32), rough=0.6)
    rb = mt('robe', (0.32, 0.03, 0.03), rough=0.85)
    dark = mt('robe_dark', (0.07, 0.02, 0.02), rough=0.9)
    gold = mt('gold', (0.75, 0.55, 0.15), 0.9, 0.35)
    void = mt('void', (0.01, 0.0, 0.0), rough=1.0)
    fire_o = glow('fire', (1.0, 0.4, 0.06), 2.2)
    fire_c = glow('fire_c', (1.0, 0.8, 0.4), 3.5)
    eye = glow('eye', (1.0, 0.3, 0.05), 2.6)
    m = skin_set(skin, skin, cloth=rb, cloth2=rb, feet=dark)
    m['arm'] = m['forearm'] = rb
    hips, spine, head = biped(rig, m, chest=(0.42, 0.25, 0.32), arm_r=0.06, leg_r=0.085, hip_w=0.09, upper=0.32, fore=0.3)
    robe(spine, rb, top=0.22, bottom=0.36, length=1.05, z=-0.34)
    for x in (-0.06, 0.06):
        box(spine, (0.04, 0.012, 0.95), (x, -0.228, -0.12), m=gold, bev=0.004, name=f'robe_trim{x}')
    box(spine, (0.42, 0.26, 0.12), (0, 0.0, 0.57), m=dark, bev=0.03, name='mantle')
    for side in ('R', 'L'):
        cyl(rig.joints['sh' + side], 0.07, 0.32, (0, 0, -0.17), m=rb, r2=0.12, seg=10, name='sleeve' + side, axis='Z')
        torus(rig.joints['el' + side], 0.115, 0.014, (0, 0, -0.17), m=gold, seg=12, seg2=4, name='cuff' + side)
    # a tall fan of gold spikes behind the head like a burning sun, a smooth gold mask with three red eyes, a hood
    halo = empty('halo', spine, (0, 0.1, 0.78), (90, 0, 0))
    torus(halo, 0.24, 0.02, (0, 0, 0), m=gold, seg=28, seg2=5, name='halo_ring')
    for k in range(11):
        a = math.pi * (k / 10)
        cyl(halo, 0.025, 0.2, (math.cos(a) * 0.33, math.sin(a) * 0.33, 0), rot=(0, 0, math.degrees(a)), m=gold, r2=0.003, seg=6, name=f'halo_ray{k}', axis='X')
    hood(head, rb, void, deep=False)
    ball(head, 0.09, (0, -0.045, 0.1), scale=(0.95, 0.75, 1.15), m=gold, name='mask')
    for x, z in ((-0.032, 0.12), (0.032, 0.12), (0.0, 0.165)):
        ball(head, 0.014, (x, -0.113, z), scale=(1.3, 0.5, 0.8), m=eye, name=f'mask_eye{x}{z}')
    for k in range(3):
        box(spine, (0.3 - k * 0.06, 0.012, 0.03), (0, -0.14, 0.5 - k * 0.12), m=gold, bev=0.004, name=f'chain{k}')
    # a tall staff with a gold ring holding a ball of fire
    w = held(rig, 'R', rot=(90, 0, 0))
    staff(w, length=1.6, top=0.8, m=dark)
    torus(w, 0.11, 0.016, (0, 0.92, 0), rot=(0, 90, 0), m=gold, seg=20, seg2=5, name='staff_ring')
    orb(w, (0, 0.92, 0), 0.06, fire_o, fire_c, name='staff_fire', rings=False)
    charge_orb(rig, 'handL', (0, -0.05, -0.14), (1.0, 0.4, 0.06), core=(1.0, 0.85, 0.5), r=0.09, name='fireball')
    ring = empty('ring', spine, (0, 0, 0.45))  # fireballs gathering in a ring round him before a volley
    for k in range(6):
        a = k / 6 * math.tau
        orb(ring, (math.cos(a) * 0.45, math.sin(a) * 0.45, 0.1 * math.sin(3 * a)), 0.07, fire_o, fire_c, name=f'ringfire{k}', rings=False)
    rig.parts['ring'] = ring
    rig.parts['pillar'] = burst_cloud(rig.root, (0, -0.5, 0.08), 0.55, [fire_o, fire_c, mt('ash', (0.1, 0.08, 0.07), rough=1.0)], n=16, seed=6, name='pillar',
                                      spread=(1.4, 0.8, 0.9))
    rig.root.scale = (1.6, 1.6, 1.6)
    rig.parts['boom'] = fire_burst(spine, (0, -0.1, 0.4), 0.6, seed=11)
    rig.parts['smoke'] = burst_cloud(spine, (0, 0, 0.3), 0.45, [mt('smoke', (0.1, 0.09, 0.08), rough=1.0), glow('ember', (1.0, 0.35, 0.05), 1.6)], n=12, seed=9,
                                     name='smoke', spread=(1, 1, 1.5))


def frames_boss_cult_leader():
    stance = {'spine': (4, 0, 0), 'head': (4, 0, 0), 'shR': (-20, 0, -10), 'elR': (-60, 0, 0), 'wpn': (70, 0, 0), 'shL': (-16, 0, 14), 'elL': (-40, 0, 0)}
    walks = [add(upper(stance), {k: v for k, v in w.items() if k not in ('shR', 'elR')}) for w in walk(swing=14, knee=22, arm=8)]
    raise_ = add(stance, {'shL': (-160, 0, 20), 'elL': (-20, 0, 0), 'spine': (-12, 0, 0), 'head': (-16, 0, 0), 'show': ('fireball', 'ring')})
    cast = add(stance, {'shL': (-90, 0, -6), 'elL': (0, 0, 0), 'spine': (14, 0, 0), 'show': ('ring',)})
    lift = add(stance, {'shR': (-150, 0, -10), 'elR': (-10, 0, 0), 'wpn': (-60, 0, 0), 'spine': (-10, 0, 0), 'head': (-10, 0, 0)})
    smite = add(stance, {'shR': (-70, 0, 10), 'elR': (0, 0, 0), 'wpn': (-110, 0, 0), 'spine': (26, 0, 0), 'show': ('pillar',)})
    arms_up = add(stance, {'shR': (-160, 0, -20), 'elR': (-10, 0, 0), 'wpn': (-60, 0, 0), 'shL': (-160, 0, 20), 'elL': (-20, 0, 0), 'spine': (-16, 0, 0),
                           'head': (-24, 0, 0), 'show': ('ring',)})
    burst = add(stance, {'shR': (-60, 0, -40), 'shL': (-60, 0, 40), 'elR': (0, 0, 0), 'elL': (0, 0, 0), 'spine': (20, 0, 0), 'show': ('pillar', 'ring')})
    pain = add(stance, {'spine': (-20, 0, 0), 'head': (-24, 0, 0), 'shL': (20, 0, 30)})
    deaths = boss_death_fire(death_kneel(extra={'wpn': (40, 0, 0)}))
    deaths[0] = add(deaths[0], {'head': (-40, 0, 0), 'spine': (-20, 0, 0), 'shR': (-150, 0, -40), 'shL': (-150, 0, 40)})
    return humanoid_set(stance, walks, [raise_, cast, lift, smite, arms_up, burst], pain, deaths)


creature('boss_cult_leader', 'bosses', 'Cult leader', 'Cult bosses', build_boss_cult_leader, frames_boss_cult_leader, 1.45, 2.4, tiles=2,
         tags=['boss', 'cultist', 'cult leader', 'priest', 'fire', 'mask', 'staff'], packs=['horror', 'fantasy', 'ancient'], radius=0.5, hit=11.6, stride=0.5,
         pain=0.08, boss=True, keep=5,
         attacks=[shoot('fireball', [('attack0', 0.6), ('attack1', 0.14, True), ('attack0', 0.25), ('attack1', 0.14, True), ('attack0', 0.25), ('attack1', 0.14, True),
                                     ('attack0', 0.25), ('attack1', 0.14, True)], lo=2, cooldown=3.6, missile='fire'),
                  melee(0.5, 0.8, [('attack2', 0.5), ('attack3', 0.18, True), ('attack3', 0.35)], 1.4),
                  melee(0.5, 2.0, [('attack4', 0.7), ('attack5', 0.2, True), ('attack5', 0.5)], 5.0)],
         stats=st(1800, 24, 1.5, 70, 30), voice={'preset': 'cultist', 'pitch': 0.65},
         notes='The high priest of the cult, half again as tall as a man: crimson robes with gold trim, a smooth gold mask with three red eyes, a fan of '
               'gold spikes behind his head like a burning sun, and a tall staff holding a ball of fire in a gold ring. Throws streams of fireballs, '
               'smites with the staff, and calls up a ring of fire around him. Burns up when he dies.')


# ===================================================================== ROUND 19: alien scout, fungal and cloned bodies, the hive mind (boss)

creature('alien_scout', 'aliens', 'Alien scout', 'Alien soldiers', make_alien_soldier('scout'), frames_alien_soldier('scout'), 0.84, 1.1, pool=GREEN,
         blood='ichor', tags=['alien', 'scout', 'fast', 'carbine', 'antennae'], packs=['scifi'], radius=0.26, hit=6.6, stride=0.44, pain=0.5, keep=4,
         attacks=[shoot('fireball', [('attack0', 0.3), ('attack1', 0.1, True), ('attack0', 0.12), ('attack1', 0.1, True), ('attack0', 0.25)], lo=0, cooldown=1.6,
                        missile='bolt')],
         stats=st(45, 8, 3.4, 70, 30), voice={'preset': 'alien', 'pitch': 1.35},
         notes='A small, quick alien with sandy skin, teal shell plates, two feelers on its head, a satchel and a short carbine. Runs in, fires quick '
               'pairs of bolts, and goes down easily.')

b, f = make_zombie('fungal')
creature('mutant_fungal', 'mutants', 'Fungal humanoid', 'Infected', b, f, 0.79, 1.0, pool=(0.16, 0.12, 0.06), blood='ichor',
         tags=['fungus', 'infected', 'spores', 'zombie', 'mushroom'], packs=['horror', 'survival'], radius=0.3, hit=6.3, stride=0.3, pain=0.3, keep=3,
         attacks=[CLAW(0.3, 0.6), shoot('fireball', [('attack3', 0.5), ('attack4', 0.16, True), ('attack3', 0.25)], lo=1.2, cooldown=2.6, missile='bolt')],
         burst={'damage': 1.2, 'radius': 1.6}, stats=st(80, 14, 1.3, 65, 14), voice={'preset': 'zombie', 'pitch': 0.85},
         notes='A shambling body overgrown with brown shelf fungus at the shoulders, back, hip and one side of the head, glowing gills underneath. '
               'Claws, shakes out spores at range, and bursts into a spore cloud when killed.')

b, f = make_zombie('clone')
creature('mutant_clone', 'mutants', 'Failed clone', 'Experiments', b, f, 0.8, 1.0, tags=['clone', 'experiment', 'laboratory', 'pale', 'tubes'],
         packs=['horror', 'scifi'], radius=0.3, hit=6.3, stride=0.3, pain=0.4, attacks=[CLAW(0.3, 0.55)], stats=st(60, 13, 1.9, 80, 14),
         voice={'preset': 'mutant', 'pitch': 1.2},
         notes='A pale, hairless body grown in a tank and let out too soon: a lopsided swollen skull, one big eye and one small, a code on its brow, '
               'ports in its chest and a torn feeding tube. Twitchy and quick.')


# --------------------------------------------------------------------- hive mind (boss): a huge brain on a fleshy stalk
def build_boss_hive_mind(rig):
    flesh = mt('flesh', (0.4, 0.26, 0.28), rough=0.45)
    dark = mt('flesh_dark', (0.2, 0.1, 0.12), rough=0.5)
    brain_m = mt('brain', (0.62, 0.42, 0.46), rough=0.4)
    fold = mt('brain_fold', (0.3, 0.13, 0.18), rough=0.45)
    vein = glow('vein', (0.65, 0.35, 1.0), 1.6, base=(0.3, 0.1, 0.5))
    white = mt('eye_white', (0.75, 0.7, 0.6), rough=0.3)
    iris = glow('iris', (1.0, 0.8, 0.25), 2.4)
    body = rig.joint('body', rig.root, (0, 0, 0.0))
    ball(body, 0.62, (0, 0, 0.12), scale=(1.25, 1.15, 0.42), m=flesh, name='mound')
    rnd = random.Random(31)
    for k in range(7):  # roots spreading on the floor
        a = k / 7 * math.tau + 0.3
        rod(body, (math.cos(a) * 0.55, math.sin(a) * 0.5, 0.06), (math.cos(a + 0.2) * 1.0, math.sin(a + 0.2) * 0.92, 0.02), 0.05, m=dark, r2=0.012, seg=8, name=f'root{k}')
    cyl(body, 0.24, 0.62, (0, 0.04, 0.5), m=flesh, r2=0.15, seg=14, name='stalk', axis='Z')
    for k in range(4):
        a = k / 4 * math.tau
        rod(body, (math.cos(a) * 0.22, math.sin(a) * 0.2 + 0.04, 0.22), (math.cos(a) * 0.12, math.sin(a) * 0.1 + 0.04, 0.78), 0.02, m=vein, seg=6, name=f'stalk_vein{k}')
    br = rig.joint('brain', body, (0, 0.04, 0.95), (28, 0, 0))  # tipped towards you, so the folded top shows
    for sx in (-1, 1):
        ball(br, 0.4, (sx * 0.19, 0, 0.2), scale=(0.62, 1.12, 0.82), m=brain_m, name=f'hemisphere{sx}')
    for k in range(46):  # folds on the surface
        sx = 1 if k % 2 else -1
        d = (sx * rnd.uniform(0.2, 1.0), rnd.uniform(-1, 1), rnd.uniform(-0.3, 1))
        p = E.on_ellipsoid((sx * 0.19, 0, 0.2), (0.248, 0.448, 0.328), d)
        blob(br, 0.045, tuple(p), scale=(0.7, 2.6, 0.55), rot=(rnd.uniform(-40, 40), 0, rnd.uniform(-60, 60)), m=fold, name=f'fold{k}')
    box(br, (0.03, 0.8, 0.5), (0, 0, 0.22), m=dark, bev=0.01, name='cleft')
    for k in range(5):  # glowing veins over the top
        rod(br, ((k - 2) * 0.08, -0.38, 0.1), ((k - 2) * 0.1, 0.3, 0.3), 0.012, m=vein, seg=6, name=f'vein{k}')
    for k, (dx, dz, r) in enumerate(((-0.5, 0.6, 0.07), (0.0, 0.9, 0.09), (0.5, 0.6, 0.07), (-0.25, 0.2, 0.055), (0.25, 0.2, 0.055))):  # eyes set in the mound
        p = E.on_ellipsoid((0, 0, 0.12), (0.775, 0.713, 0.26), (dx, -1.0, dz))
        ball(body, r, tuple(p), m=white, name=f'eyeball{k}')
        ball(body, r * 0.5, (p.x, p.y - r * 0.78, p.z), scale=(1, 0.5, 1), m=iris, name=f'iris{k}')
    for k in range(4):  # four long tentacles from the mound
        a = k / 4 * math.tau + math.pi / 4
        tentacle(rig, body, f'tent{k}_', (math.cos(a) * 0.5, math.sin(a) * 0.45, 0.2), (0, 0, 0), 5, 1.0, 0.08, 0.02, flesh, tip_m=dark, suckers=fold)
    rig.parts['psi'] = orb(br, (0, -0.55, 0.2), 0.1, glow('psi', (0.7, 0.35, 1.0), 2.2), glow('psi_c', (0.95, 0.85, 1.0), 3.2), name='psi')
    rig.parts['wave'] = ring_wave(br, (0, -0.6, 0.2), 0.14, glow('wave', (0.7, 0.4, 1.0), 1.4), n=3)
    rig.parts['quake'] = burst_cloud(rig.root, (0, -0.7, 0.05), 0.55, [mt('dust', (0.3, 0.26, 0.24), rough=1.0), flesh], n=14, seed=6, name='quake',
                                     spread=(1.6, 0.8, 0.3))
    gore = mt('gore', (0.3, 0.03, 0.04), rough=0.35)
    rig.parts['burst'] = burst_cloud(br, (0, 0, 0.2), 0.6, [gore, brain_m, vein], n=18, seed=4, name='burst')
    rig.parts['smoke'] = burst_cloud(body, (0, 0, 0.6), 0.4, [glow('mist', (0.5, 0.25, 0.8), 0.6), mt('smoke', (0.12, 0.08, 0.12), rough=1.0)], n=10, seed=9,
                                     name='smoke', spread=(1, 1, 1.5))


def frames_boss_hive_mind():
    def sway(k, amp=12, lift=0):
        out = {}
        for i in range(4):
            a = k * math.pi / 2 + i * 1.3
            for s in range(5):
                out[f'tent{i}_{s}'] = (lift / 5 + amp * math.sin(a + s * 0.6) * 0.5, amp * math.cos(a + s * 0.5) * 0.5, 0)
        return out
    base = {f'tent{i}_0': (0, 0, 0) for i in range(4)}
    rest = {}
    for i in range(4):  # the tentacles stand up and curl outwards a little
        a = i / 4 * math.tau + math.pi / 4
        rest[f'tent{i}_0'] = (math.sin(a) * -30, math.cos(a) * 30, 0)
    f = {'idle': add(base, rest, sway(0))}
    for k in range(4):
        f[f'walk{k}'] = add(rest, sway(k + 1), {'brain': (3 * math.sin(k * math.pi / 2), 0, 3 * math.cos(k * math.pi / 2))})
    f['attack0'] = add(rest, sway(1, 6), {'brain': (-8, 0, 0), 'show': ('psi',)})
    f['attack1'] = add(rest, sway(2, 6), {'brain': (10, 0, 0), 'show': ('wave',)})
    f['attack2'] = add(rest, sway(1, 20, lift=-60), {'brain': (-6, 0, 0)})
    f['attack3'] = add(rest, sway(3, 10, lift=60), {'brain': (8, 0, 0), 'show': ('quake',)})
    f['pain'] = add(rest, sway(2, 24), {'brain': (-12, 10, 0)})
    f['death0'] = add(rest, sway(0, 30), {'brain': (-16, 14, 0), 'show': ('wave', 'burst')})
    f['death1'] = add(rest, sway(1, 30, lift=40), {'brain': (20, -20, 10), '@brain': (0, 0, -0.1), 'show': ('burst',)})
    f['death2'] = add(rest, sway(2, 10, lift=80), {'brain': (40, -30, 20), '@brain': (0, -0.1, -0.35), 'show': ('smoke',)})
    limp = {f'tent{i}_{s}': (30 if s else 50, 0, 0) for i in range(4) for s in range(5)}
    f['death3'] = add(limp, {'brain': (60, -30, 20), '@brain': (0, -0.2, -0.55), 'show': ('smoke', 'pool')})
    f['death4'] = add(limp, {'brain': (64, -30, 20), '@brain': (0, -0.22, -0.6), 'show': ('pool',)})
    return f


creature('boss_hive_mind', 'bosses', 'Hive mind', 'Alien bosses', build_boss_hive_mind, frames_boss_hive_mind, 1.6, 2.8, tiles=2, pool=(0.22, 0.06, 0.12),
         blood='ichor', moves='static', tags=['boss', 'alien', 'brain', 'hive mind', 'psychic', 'tentacles', 'eyes'], packs=['scifi', 'horror'], radius=0.9,
         hit=12.8, stride=0.5, pain=0.05, boss=True, keep=5,
         attacks=[shoot('fireball', [('attack0', 0.6), ('attack1', 0.14, True), ('attack0', 0.25), ('attack1', 0.14, True), ('attack0', 0.25), ('attack1', 0.14, True)],
                        lo=1.5, cooldown=3.0, missile='bolt'),
                  melee(0.9, 1.6, [('attack2', 0.6), ('attack3', 0.2, True), ('attack3', 0.4)], 2.0)],
         stats=st(2400, 26, 0.0, 80, 30), voice={'preset': 'eldritch', 'pitch': 0.7}, extra={'pool_at': 'body', 'pool_scale': 2.4},
         notes='A huge pink brain on a fleshy stalk, veined with violet light, rooted in a mound of flesh with five yellow eyes and four long tentacles. '
               'It cannot move, but it fires streams of psychic bolts and slams the floor with its tentacles. Its brain bursts and slumps when it dies.')


# ===================================================================== ROUND 20: long bodies - giant serpent, basilisk, cave centipede, hell crawler, alien worm
# One reusable body: a chain of segments lying along the floor behind a raised neck and a head. Snakes and worms slither on it;
# centipedes get a pair of legs on every segment.

LONG = {
    'serpent': dict(n=12, L=0.15, r0=0.13, tail=0.14, sz=0.8, neck=3, nl=0.2, nr=0.11, legs=False, wave=17, s=1.0, y0=-0.66),
    'basilisk': dict(n=11, L=0.16, r0=0.14, tail=0.16, sz=0.8, neck=3, nl=0.21, nr=0.12, legs=False, wave=15, s=1.08, y0=-0.62),
    'centipede': dict(n=12, L=0.12, r0=0.08, tail=0.55, sz=0.5, neck=2, nl=0.11, nr=0.075, legs=True, wave=6, s=0.75, y0=-0.55),
    'crawler': dict(n=11, L=0.15, r0=0.1, tail=0.5, sz=0.55, neck=2, nl=0.14, nr=0.095, legs=True, wave=6, s=0.95, y0=-0.65),
    'worm': dict(n=8, L=0.22, r0=0.16, tail=0.42, sz=0.92, neck=3, nl=0.2, nr=0.16, legs=False, wave=12, s=1.0, y0=-0.55),
}


def long_body(rig, P, skin, belly, leg=None, plate=None, ring=None, spots=None, spike=None):
    """Segments seg0.. lying back along the floor from 'body', a neck (neck0..) rising forwards to 'head'."""
    n, L, r0, sz = P['n'], P['L'], P['r0'], P['sz']
    z0 = r0 * sz
    body = rig.joint('body', rig.root, (0, P['y0'], z0))

    def legs_on(j, k, r, zc, y, tag):
        for side, sx in (('R', -1), ('L', 1)):
            lj = rig.joint(f'lg{tag}{k}{side}', j, (sx * r * 0.8, y, zc - r * sz * 0.2))
            hz = z0 + zc - r * sz * 0.2  # the hip's height over the floor
            knee = (sx * r * 1.5, -0.005, hz * 0.6)
            foot = (sx * r * 2.7, -0.015, -hz)
            rod(lj, (0, 0, 0), knee, r * 0.2, m=leg, name=f'lg_up{tag}{k}{side}')
            rod(lj, knee, foot, r * 0.17, m=leg, r2=r * 0.07, name=f'lg_lo{tag}{k}{side}')

    p = body
    for k in range(n):
        j = rig.joint(f'seg{k}', p, (0, 0, 0) if k == 0 else (0, L, 0))
        r = r0 * (1 - (1 - P['tail']) * (k / (n - 1)) ** 1.3)
        zc = (r - r0) * sz  # thinner segments sit lower, so the whole length lies on the floor
        ball(j, r, (0, L / 2, zc), scale=(1, 0.64 * L / r, sz), m=skin, name=f'seg_skin{k}')
        ball(j, r * 0.92, (0, L / 2, zc - r * sz * 0.3), scale=(0.97, 0.62 * L / r, sz * 0.6), m=belly, name=f'seg_belly{k}')
        if plate is not None:  # a hard plate over the back of each segment
            box(j, (r * 2.15, L * 0.86, r * sz * 0.42), (0, L * 0.52, zc + r * sz * 0.66), m=plate, bev=r * 0.14, name=f'plate{k}')
        if ring is not None:
            torus(j, r * 1.0, r * 0.13, (0, L * 0.06, zc), rot=(90, 0, 0), m=ring, seg=18, seg2=5, name=f'ring{k}')
        if spots is not None and k % 2 == 0:
            ball(j, r * 0.55, (0, L / 2, zc + r * sz * 0.74), scale=(0.95, 0.42 * L / (r * 0.55), 0.32), m=spots, name=f'spot{k}')
        if spike is not None and k < n - 2:
            h = 0.09 * r / r0
            rod(j, (0, L * 0.45, zc + r * sz * 0.85), (0, L * 0.7, zc + r * sz * 0.85 + h), r * 0.2, m=spike, r2=0.003, seg=6, name=f'spike{k}')
        if P['legs']:
            legs_on(j, k, r, zc, L / 2, 's')
        p = j
    p = body
    for k in range(P['neck']):
        j = rig.joint(f'neck{k}', p, (0, 0, 0) if k == 0 else (0, -P['nl'], 0))
        r = P['nr'] * (1 - 0.1 * k / P['neck'])
        ball(j, r, (0, -P['nl'] / 2, 0), scale=(1, 0.66 * P['nl'] / r, sz), m=skin, name=f'neck_skin{k}')
        ball(j, r * 0.9, (0, -P['nl'] / 2, -r * sz * 0.3), scale=(0.96, 0.62 * P['nl'] / r, sz * 0.6), m=belly, name=f'neck_belly{k}')
        if plate is not None:
            box(j, (r * 2.15, P['nl'] * 0.86, r * sz * 0.42), (0, -P['nl'] * 0.5, r * sz * 0.66), m=plate, bev=r * 0.14, name=f'neck_plate{k}')
        if ring is not None:
            torus(j, r * 1.0, r * 0.13, (0, -P['nl'] * 0.94, 0), rot=(90, 0, 0), m=ring, seg=18, seg2=5, name=f'neck_ring{k}')
        if spots is not None and k % 2 == 1:
            ball(j, r * 0.55, (0, -P['nl'] / 2, r * sz * 0.74), scale=(0.95, 0.42 * P['nl'] / (r * 0.55), 0.32), m=spots, name=f'neck_spot{k}')
        if spike is not None:
            rod(j, (0, -P['nl'] * 0.45, r * sz * 0.85), (0, -P['nl'] * 0.2, r * sz * 0.85 + 0.09), r * 0.2, m=spike, r2=0.003, seg=6, name=f'neck_spike{k}')
        if P['legs']:
            legs_on(j, k, r, 0, -P['nl'] / 2, 'n')
        p = j
    head = rig.joint('head', p, (0, -P['nl'], 0))
    return body, head


def snake_head(rig, head, s, skin, belly, dark, eye_m):
    ball(head, 0.1 * s, (0, -0.1 * s, 0.0), scale=(1.0, 1.5, 0.62), m=skin, name='skull')
    ball(head, 0.075 * s, (0, -0.2 * s, -0.004 * s), scale=(0.85, 1.15, 0.55), m=skin, name='snout')
    for sx in (-1, 1):
        ball(head, 0.032 * s, (sx * 0.066 * s, -0.12 * s, 0.045 * s), scale=(1.0, 1.7, 0.55), m=dark, name=f'brow{sx}')
        ball(head, 0.02 * s, (sx * 0.077 * s, -0.14 * s, 0.024 * s), m=eye_m, name=f'eye{sx}')
        ball(head, 0.008 * s, (sx * 0.034 * s, -0.268 * s, 0.018 * s), m=dark, name=f'nostril{sx}')
    jaw = rig.joint('jaw', head, (0, -0.03 * s, -0.035 * s))
    ball(jaw, 0.085 * s, (0, -0.1 * s, -0.004 * s), scale=(0.9, 1.75, 0.32), m=belly, name='jaw')
    ball(jaw, 0.07 * s, (0, -0.105 * s, 0.014 * s), scale=(0.8, 1.6, 0.18), m=mt('mouth', (0.42, 0.06, 0.08), rough=0.4), name='mouth')
    for sx in (-1, 1):
        cyl(head, 0.012 * s, 0.075 * s, (sx * 0.038 * s, -0.235 * s, -0.06 * s), rot=(180, 0, 0), m=mt('fang', (0.9, 0.88, 0.8), rough=0.3),
            r2=0.002 * s, seg=6, name=f'fang{sx}', axis='Z')
    t = empty('tongue', jaw, (0, -0.24 * s, 0.012 * s))
    tm = mt('tongue', (0.75, 0.1, 0.14), rough=0.4)
    rod(t, (0, 0.04 * s, 0), (0, -0.05 * s, 0), 0.007 * s, m=tm, name='tongue')
    for sx in (-1, 1):
        rod(t, (0, -0.05 * s, 0), (sx * 0.025 * s, -0.1 * s, 0.008 * s), 0.006 * s, m=tm, r2=0.002 * s, name=f'tongue{sx}')
    rig.parts['tongue'] = t
    return jaw


def make_long(kind):
    P = LONG[kind]
    s = P['s']

    def build(rig):
        if kind == 'serpent':  # olive green with dark diamond blotches and a cream belly
            skin = mt('scales', (0.22, 0.3, 0.1), rough=0.45)
            belly = mt('belly', (0.72, 0.64, 0.38), rough=0.5)
            dark = mt('scales_dark', (0.07, 0.09, 0.04), rough=0.5)
            body, head = long_body(rig, P, skin, belly, spots=dark)
            snake_head(rig, head, s, skin, belly, dark, glow('eye', (1.0, 0.75, 0.1), 2.2))
            rig.parts['bite'] = sparks(head, (0, -0.32, -0.02), 0.12, name='bite')
        elif kind == 'basilisk':  # the king of serpents: slate-green scales, a crown of bone spikes, a red frill and a burning yellow stare
            skin = mt('scales', (0.15, 0.2, 0.15), rough=0.45)
            belly = mt('belly', (0.55, 0.45, 0.22), rough=0.5)
            dark = mt('scales_dark', (0.05, 0.06, 0.05), rough=0.5)
            bone = mt('crown', (0.84, 0.76, 0.54), rough=0.5)
            body, head = long_body(rig, P, skin, belly, spike=bone)
            snake_head(rig, head, s, skin, belly, dark, glow('eye', (1.0, 0.9, 0.2), 3.2))
            for k in range(7):  # the crown: a ring of spikes round the back of the skull
                a = math.radians(-78 + k * 26)
                base = (math.sin(a) * 0.075 * s, (-0.07 + math.cos(a) * 0.05) * s, 0.04 * s)
                h = (0.13 if k == 3 else 0.1 if k in (2, 4) else 0.075) * s
                rod(head, base, (base[0] * 1.9, base[1] + math.cos(a) * 0.04 * s, base[2] + h), 0.014 * s, m=bone, r2=0.002, seg=6, name=f'crown{k}')
            mem = mt('frill', (0.55, 0.12, 0.06), rough=0.6)
            for sx in (-1, 1):  # a fan of skin behind each jaw
                prism(head, [(0.0, -0.03), (0.06, 0.1), (0.14, 0.12), (0.16, 0.02), (0.12, -0.06)], 0.012 * s, (sx * 0.08 * s, -0.02 * s, 0.0),
                      rot=(0, 0, sx * 32), m=mem, name=f'frill{sx}')
            charge_orb(rig, 'head', (0, -0.34 * s, 0.03 * s), (0.9, 1.0, 0.3), core=(1.0, 1.0, 0.85), r=0.07, name='gaze')
            rig.parts['bite'] = sparks(head, (0, -0.34, -0.02), 0.12, name='bite')
        elif kind in ('centipede', 'crawler'):
            hell = kind == 'crawler'
            shell = mt('shell', (0.2, 0.05, 0.04) if hell else (0.42, 0.17, 0.06), 0.1, 0.35)
            soft = mt('soft', (0.1, 0.03, 0.03) if hell else (0.55, 0.38, 0.16), rough=0.55)
            leg = mt('legs', (0.72, 0.62, 0.48) if hell else (0.78, 0.6, 0.22), rough=0.45)
            tip = mt('tips', (0.06, 0.04, 0.03), rough=0.4)
            ember = glow('ember', (1.0, 0.4, 0.05), 2.4) if hell else None
            body, head = long_body(rig, P, soft, soft, leg=leg, plate=shell, ring=ember, spike=leg if hell else None)
            last = rig.joints[f"seg{P['n'] - 1}"]
            rl = P['r0'] * P['tail']
            for sx in (-1, 1):  # two long feelers trailing behind
                rod(last, (sx * rl * 0.6, P['L'] * 0.8, 0), (sx * rl * 2.2, P['L'] * 2.6, 0.03), rl * 0.25, m=leg, r2=rl * 0.08, name=f'tail_feeler{sx}')
            if hell:  # a horned skull of bone, ember eyes, a glowing gullet
                bone = mt('bone', (0.78, 0.7, 0.55), rough=0.5)
                ball(head, 0.09 * s, (0, -0.07 * s, 0.01 * s), scale=(1.1, 1.15, 0.7), m=bone, name='skull')
                ball(head, 0.06 * s, (0, -0.15 * s, -0.01 * s), scale=(0.9, 0.9, 0.6), m=bone, name='snout')
                for sx in (-1, 1):
                    ball(head, 0.026 * s, (sx * 0.045 * s, -0.135 * s, 0.03 * s), m=mt('socket', (0.03, 0.01, 0.01)), name=f'socket{sx}')
                    ball(head, 0.014 * s, (sx * 0.047 * s, -0.152 * s, 0.03 * s), m=glow('eye', (1.0, 0.45, 0.05), 3.0), name=f'eye{sx}')
                    rod(head, (sx * 0.06 * s, -0.04 * s, 0.05 * s), (sx * 0.14 * s, 0.06 * s, 0.13 * s), 0.02 * s, m=bone, r2=0.004, seg=7, name=f'horn{sx}')
                ball(head, 0.04 * s, (0, -0.17 * s, -0.04 * s), m=glow('gullet', (1.0, 0.5, 0.1), 2.2), name='gullet')
            else:  # a flat round head, long antennae, small amber eyes
                ball(head, 0.075 * s, (0, -0.06 * s, 0), scale=(1.15, 1.0, 0.5), m=shell, name='head_plate')
                for sx in (-1, 1):
                    ball(head, 0.012 * s, (sx * 0.06 * s, -0.09 * s, 0.015 * s), m=glow('eye', (1.0, 0.65, 0.1), 1.6), name=f'eye{sx}')
                    rod(head, (sx * 0.03 * s, -0.1 * s, 0.02 * s), (sx * 0.12 * s, -0.27 * s, 0.13 * s), 0.008 * s, m=leg, name=f'antenna_a{sx}')
                    rod(head, (sx * 0.12 * s, -0.27 * s, 0.13 * s), (sx * 0.22 * s, -0.4 * s, 0.08 * s), 0.007 * s, m=leg, r2=0.002, name=f'antenna_b{sx}')
            for side, sx in (('R', -1), ('L', 1)):  # the poison claws (or bone mandibles) under the head close like pincers
                pj = rig.joint('pin' + side, head, (sx * 0.05 * s, -0.08 * s, -0.03 * s))
                m_ = mt('bone', (0.78, 0.7, 0.55), rough=0.5) if hell else soft
                rod(pj, (0, 0, 0), (sx * 0.035 * s, -0.08 * s, -0.005 * s), 0.016 * s, m=m_, name=f'pin_a{side}')
                rod(pj, (sx * 0.035 * s, -0.08 * s, -0.005 * s), (-sx * 0.02 * s, -0.13 * s, -0.01 * s), 0.013 * s, m=tip, r2=0.002, name=f'pin_b{side}')
            if hell:
                rig.parts['spit'] = fire_burst(head, (0, -0.25 * s, -0.02), 0.16, name='spit')
            rig.parts['bite'] = sparks(head, (0, -0.2 * s, -0.03), 0.1, name='bite')
        elif kind == 'worm':  # a fat violet worm ringed with ridges, rows of green lights, a round mouth lined with teeth
            skin = mt('skin', (0.46, 0.36, 0.48), rough=0.45)
            belly = mt('belly', (0.68, 0.56, 0.6), rough=0.5)
            ridge = mt('ridge', (0.3, 0.22, 0.32), rough=0.5)
            light = glow('light', (0.45, 1.0, 0.35), 2.2)
            body, head = long_body(rig, P, skin, belly, ring=ridge)
            for k in range(P['n']):
                j = rig.joints[f'seg{k}']
                r = P['r0'] * (1 - (1 - P['tail']) * (k / (P['n'] - 1)) ** 1.3)
                zc = (r - P['r0']) * P['sz']
                for sx in (-1, 1):
                    ball(j, r * 0.13, (sx * r * 0.55, P['L'] * 0.5, zc + r * P['sz'] * 0.78), m=light, name=f'light{k}{sx}')
            r = P['nr'] * 0.9
            cyl(head, r * 1.0, 0.1, (0, -0.03, 0), m=skin, r2=r * 1.08, seg=20, name='mouth_tube', axis='Y')
            torus(head, r * 0.9, r * 0.22, (0, -0.085, 0), rot=(90, 0, 0), m=belly, seg=24, seg2=6, name='lip')
            cyl(head, r * 0.78, 0.01, (0, -0.05, 0), m=glow('throat', (0.5, 1.0, 0.3), 1.4, base=(0.2, 0.4, 0.1)), seg=20, name='throat', axis='Y')
            tooth = mt('tooth', (0.9, 0.86, 0.72), rough=0.3)
            for i in range(12):
                a = i / 12 * math.tau
                rod(head, (math.cos(a) * r * 0.86, -0.09, math.sin(a) * r * 0.86), (math.cos(a) * r * 0.32, -0.06, math.sin(a) * r * 0.32), 0.022,
                    m=tooth, r2=0.002, seg=5, name=f'tooth{i}')
            rig.parts['spit'] = orb(head, (0, -0.2, 0), 0.08, glow('acid', (0.5, 1.0, 0.2), 1.6), glow('acid_c', (0.85, 1.0, 0.6), 2.6), name='spit', rings=False)
            rig.parts['bite'] = sparks(head, (0, -0.2, 0), 0.12, name='bite')
    return build, lambda: long_frames(kind)


def long_frames(kind):
    P = LONG[kind]
    n, A = P['n'], P['wave']
    legs = P['legs']
    snake = kind in ('serpent', 'basilisk')
    worm = kind == 'worm'

    def wave(phase, amp=1.0):
        # a travelling S: each segment bends a little against the one before it
        return {f'seg{k}': (0, 0, A * amp * math.sin(phase + k * 0.75) * (1.6 if k == 0 else 1.0)) for k in range(n)}

    def neck(raise_, mid, head, yaw=0.0):
        p = {}
        nn = P['neck']
        for k in range(nn):
            p[f'neck{k}'] = (raise_ if k == 0 else mid if k < nn - 1 else -raise_ * 0.4 - mid * 0.6, 0, yaw / nn)
        p['head'] = (head, 0, 0)
        return p

    def leg_swing(phase, amt=24, lift=0):
        if not legs:
            return {}
        p = {}
        for tag, cnt in (('s', n), ('n', P['neck'])):
            for k in range(cnt):
                kk = k if tag == 's' else -1 - k
                for side, sgn in (('R', 1), ('L', -1)):
                    p[f'lg{tag}{k}{side}'] = (0, -sgn * lift, amt * math.sin(phase + kk * 1.1 + (math.pi if side == 'L' else 0)))
        return p

    def legs_curl(amt):
        if not legs:
            return {}
        p = {}
        for tag, cnt in (('s', n), ('n', P['neck'])):
            for k in range(cnt):
                p[f'lg{tag}{k}R'] = (0, amt, 0)
                p[f'lg{tag}{k}L'] = (0, -amt, 0)
        return p

    if snake:
        up = neck(-38, -16, 34)
    elif worm:
        up = neck(-46, -12, 30)
    else:
        up = neck(-14, 4, 10)
    stance = add(wave(0.6), up, leg_swing(0, 0), {'show': ('tongue',)} if snake else {})
    walks = []
    for k in range(4):
        ph = k * math.pi / 2
        w = add(wave(0.6 + ph), up, {'neck0': (0, 0, 6 * math.sin(ph + 1.0))}, leg_swing(ph), {'@body': (0, 0, 0.01 * (k % 2))})
        if snake and k % 2:
            w = add(w, {'show': ('tongue',)})
        walks.append(w)
    if snake or worm:
        cock = add(wave(0.6, 0.6), neck(-62, 18, 52), {'jaw': (10, 0, 0)})
        strike = add(wave(0.6, 0.4), neck(-12, -6, 14), {'jaw': (50, 0, 0), '@body': (0, -0.2, 0), 'show': ('bite',)})
        back = add(wave(0.6, 0.7), neck(-34, -4, 28), {'jaw': (20, 0, 0)})
    else:
        cock = add(wave(0.6, 0.5), neck(-40, 8, 20), leg_swing(0, 10, 20), {'pinR': (0, 0, 30), 'pinL': (0, 0, -30)})
        strike = add(wave(0.6, 0.3), neck(-6, 6, 8), leg_swing(1, 10), {'pinR': (0, 0, -18), 'pinL': (0, 0, 18), '@body': (0, -0.14, 0), 'show': ('bite',)})
        back = add(wave(0.6, 0.6), neck(-20, 4, 12), leg_swing(2, 10), {'pinR': (0, 0, 10), 'pinL': (0, 0, -10)})
    attacks = [cock, strike, back]
    if kind == 'basilisk':  # it rears and stares: a ball of light gathers before its eyes
        stare = add(wave(0.6, 0.5), neck(-58, -6, 30), {'jaw': (16, 0, 0), 'show': ('gaze',)})
        attacks += [add(wave(0.6, 0.5), neck(-58, -6, 30), {'jaw': (6, 0, 0)}), stare]
    elif kind in ('worm', 'crawler'):  # it rears and spits
        rear = add(wave(0.6, 0.5), neck(-64, 6, 40), leg_swing(0, 8, 20), {'jaw': (0, 0, 0)} if worm else {'pinR': (0, 0, 30), 'pinL': (0, 0, -30)})
        spit = add(wave(0.6, 0.5), neck(-40, -4, 18), leg_swing(0, 8, 20), {'show': ('spit',)})
        attacks += [rear, spit]
    pain = add(wave(1.4, 1.4), neck(-52, 10, -18 if snake else -10, yaw=26), leg_swing(1, 30, 30), {'jaw': (30, 0, 0)} if snake else {})
    d0 = add(wave(2.0, 1.6), neck(-62, 14, -24, yaw=-30), leg_swing(2, 40, 40), {'jaw': (40, 0, 0)} if snake else {})
    d1 = add(wave(2.6, 2.0), neck(-24, 20, 6, yaw=40), legs_curl(40), {'jaw': (30, 0, 0)} if snake else {})
    down = {f'neck{k}': (6 if k == 0 else 3, 0, 14) for k in range(P['neck'])}
    d2 = add(wave(3.2, 1.7), down, {'head': (8, 0, 0)}, {'head': (0, 50, 0)} if snake else {}, legs_curl(70), {'jaw': (44, 0, 0)} if snake else {})
    d3 = add(wave(3.2, 1.5), down, {'head': (8, 60, 0)}, legs_curl(95), {'jaw': (44, 0, 0)} if snake else {}, {'show': ('pool',)})
    d4 = add(d3, {'show': ('tongue',)} if snake else {})
    # The last death frames are seen from higher up; a body lying straight back from the camera would show as a tall
    # streak, so as it dies it rolls round to lie across the picture.
    deaths = [add(d, {'root': (0, 0, yaw)}) for d, yaw in zip((d0, d1, d2, d3, d4), (20, 45, 72, 80, 80))]
    return humanoid_set(stance, walks, attacks, pain, deaths)


b, f = make_long('serpent')
creature('fantasy_serpent', 'fantasy', 'Giant serpent', 'Serpents', b, f, 0.5, 2.65, tiles=2, tags=['snake', 'serpent', 'giant', 'reptile', 'venom'],
         packs=['fantasy', 'ancient', 'survival'], radius=0.5, hit=5.0, stride=0.3, pain=0.25, keep=4,
         attacks=[melee(0.5, 0.75, [('attack0', 0.45), ('attack1', 0.14, True), ('attack2', 0.3)], 1.0)],
         stats=st(260, 26, 2.4, 70, 18), voice={'preset': 'snake', 'pitch': 0.7}, extra={'pool_at': 'seg3', 'pool_scale': 1.6},
         notes='A huge olive-green snake with dark blotches down its back, a cream belly and gold eyes, its head raised high over its coils. '
               'Flicks its tongue, draws back and strikes with long fangs.')

b, f = make_long('basilisk')
creature('fantasy_basilisk', 'fantasy', 'Basilisk', 'Serpents', b, f, 0.55, 2.45, tiles=2, tags=['basilisk', 'serpent', 'snake', 'crown', 'gaze', 'reptile'],
         packs=['fantasy', 'ancient'], radius=0.5, hit=5.4, stride=0.3, pain=0.2, keep=4,
         attacks=[melee(0.5, 0.75, [('attack0', 0.45), ('attack1', 0.14, True), ('attack2', 0.3)], 1.0),
                  shoot('fireball', [('attack3', 0.5), ('attack4', 0.2, True), ('attack3', 0.3)], lo=2.0, cooldown=3.0, missile='bolt')],
         stats=st(340, 28, 2.0, 75, 22), voice={'preset': 'snake', 'pitch': 0.55}, extra={'pool_at': 'seg3', 'pool_scale': 1.6},
         notes='The king of serpents: a great slate-green snake with a crown of bone spikes round its head, a ridge of spikes down its back, red frills '
               'behind its jaws and burning yellow eyes. Bites, or rears up and stares a bolt of light at you.')

b, f = make_long('centipede')
creature('bug_centipede', 'insects', 'Cave centipede', 'Centipedes', b, f, 0.14, 1.85, pool=ICHOR, blood='ichor',
         tags=['centipede', 'cave', 'many legs', 'venom', 'insect'], packs=['horror', 'survival', 'ancient'], radius=0.35, hit=1.8, stride=0.3, pain=0.3,
         attacks=[melee(0.35, 0.5, [('attack0', 0.3), ('attack1', 0.12, True), ('attack2', 0.25)], 0.7)],
         stats=st(90, 14, 3.4, 80, 14), voice={'preset': 'insect', 'pitch': 0.8}, extra={'pool_at': 'seg4', 'pool_scale': 1.0},
         notes='A rust-brown centipede as long as a man, plated on top, with a pair of yellow legs on every segment, long feelers, small amber eyes '
               'and poison claws under its head. Very fast; rears and bites.')

b, f = make_long('crawler')
creature('demon_hell_crawler', 'demons', 'Hell crawler', 'Hell crawlers', b, f, 0.2, 1.75, pool=BLOOD,
         tags=['demon', 'centipede', 'crawler', 'bone', 'fire', 'hellspawn'], packs=['horror', 'boomer'], radius=0.4, hit=2.4, stride=0.3, pain=0.25, keep=3,
         attacks=[melee(0.4, 0.55, [('attack0', 0.3), ('attack1', 0.12, True), ('attack2', 0.25)], 0.8),
                  shoot('fireball', [('attack3', 0.45), ('attack4', 0.16, True), ('attack3', 0.25)], lo=1.6, cooldown=2.4, missile='fire')],
         stats=st(160, 18, 3.0, 80, 18), voice={'preset': 'demon', 'pitch': 1.3}, extra={'pool_at': 'seg4', 'pool_scale': 1.1},
         notes='A demonic centipede: black-red armour plates with fire glowing between them, bone legs, a spiked back and a horned skull for a head with '
               'ember eyes and bone mandibles. Bites, or rears and spits fire.')

b, f = make_long('worm')
creature('alien_worm', 'aliens', 'Alien worm', 'Alien worms', b, f, 0.45, 1.75, pool=GREEN, blood='ichor',
         tags=['alien', 'worm', 'teeth', 'acid', 'glowing'], packs=['scifi', 'horror'], radius=0.45, hit=4.6, stride=0.3, pain=0.3, keep=3,
         attacks=[melee(0.45, 0.6, [('attack0', 0.4), ('attack1', 0.14, True), ('attack2', 0.3)], 1.0),
                  shoot('fireball', [('attack3', 0.5), ('attack4', 0.16, True), ('attack3', 0.3)], lo=1.6, cooldown=2.6, missile='bolt')],
         stats=st(220, 20, 1.6, 75, 16), voice={'preset': 'parasite', 'pitch': 0.6}, extra={'pool_at': 'seg2', 'pool_scale': 1.5},
         notes='A fat violet alien worm ringed with dark ridges and dotted with green lights, rearing up on its front end. Its round mouth is lined '
               'with teeth and glows green inside. Lunges to bite, or spits acid.')


# ===================================================================== ROUND 21: parasite host, stitched monster, crawling hands, nest guardian, crate mimic, giant

b, f = make_zombie('host')
creature('alien_parasite_host', 'aliens', 'Parasite host', 'Infected', b, f, 0.79, 1.0, pool=GREEN, blood='ichor',
         tags=['host', 'parasite', 'alien', 'infected', 'pods', 'zombie'], packs=['scifi', 'horror'], radius=0.3, hit=6.3, stride=0.3, pain=0.3, keep=3,
         attacks=[CLAW(0.3, 0.6), shoot('fireball', [('attack3', 0.5), ('attack4', 0.16, True), ('attack3', 0.25)], lo=1.4, cooldown=2.4, missile='bolt')],
         burst={'damage': 1.0, 'radius': 1.4}, stats=st(90, 14, 1.4, 70, 16), voice={'preset': 'parasite', 'pitch': 0.8},
         notes='A crewman in a grey jumpsuit taken over by an alien brood: clusters of glowing green pods burst from his back and shoulder, and dark '
               'tendrils spread from a glowing split in his chest. Claws, or spits from the split; the pods burst when he dies.')

b, f = make_zombie('stitched')
creature('mutant_stitched', 'mutants', 'Stitched monster', 'Experiments', b, f, 0.97, 1.25, tags=['stitched', 'patchwork', 'experiment', 'big', 'brute'],
         packs=['horror', 'gothic', 'scifi'], radius=0.36, hit=7.8, stride=0.36, pain=0.15, keep=3,
         attacks=[melee(0.36, 0.55, [('attack0', 0.4), ('attack1', 0.16, True), ('attack2', 0.36)], 1.0)], stats=st(240, 26, 1.5, 70, 14),
         voice={'preset': 'mutant', 'pitch': 0.75},
         notes='A big body sewn together from several: patches of other skin held with black stitches, one arm thicker than the other, leather straps, '
               'and a riveted steel plate on its skull. Slow, strong, hard to stop.')

b, f = make_swarm('hands')
creature('undead_hand_swarm', 'undead', 'Crawling hands', 'Swarms', b, f, 0.12, 1.6, pool=BLOOD, tags=['hands', 'severed', 'swarm', 'corpse', 'crawling'],
         packs=['horror', 'gothic'], radius=0.42, hit=1.2, stride=0.2, pain=0.2,
         attacks=[melee(0.42, 0.2, [('attack0', 0.25), ('attack1', 0.14, True), ('attack2', 0.25)], 0.5)], stats=st(45, 6, 2.2, 95, 12),
         voice={'preset': 'swarm', 'pitch': 0.8}, extra={'pool_at': 'body', 'pool_scale': 0.8, 'ortho': 1.2},
         notes='A scuttling pack of severed grey hands walking on their fingertips, raw stumps at the wrists. Swarms over you and claws.')

b, f = make_insect('guardian_ant')
creature('bug_nest_guardian', 'insects', 'Nest guardian', 'Ants and beetles', b, f, 0.62, 1.7, pool=ICHOR, blood='ichor',
         tags=['ant', 'guardian', 'hive', 'nest', 'armored', 'big'], packs=['survival', 'horror', 'scifi', 'fantasy'], radius=0.5, hit=5.0, stride=0.36, pain=0.12,
         attacks=[swipe(0.5, 0.5, 0.9, t=(0.34, 0.14, 0.3))], stats=st(300, 24, 2.4, 70, 16), voice={'preset': 'insect', 'pitch': 0.65},
         extra={'pool_at': 'body', 'pool_scale': 1.7},
         notes='The largest ant of the nest, as big as a pony: bronze-brown armour, a horned crest over its head, bone spikes down its back, orange eyes '
               'and crushing jaws. Stands at the nest and bites.')


# --------------------------------------------------------------------- crate mimic: a supply crate that grows legs and bites
def build_alien_mimic(rig):
    paint = mt('paint', (0.24, 0.27, 0.17), 0.3, 0.6)
    frame = mt('frame', (0.13, 0.14, 0.1), 0.6, 0.45)
    stripe = mt('stripe', (0.85, 0.6, 0.05), rough=0.6)
    flesh = mt('flesh', (0.38, 0.1, 0.12), rough=0.45)
    maw = mt('maw', (0.16, 0.02, 0.03), rough=0.4)
    tooth = mt('tooth', (0.88, 0.84, 0.7), rough=0.3)
    leg_m = mt('leg', (0.3, 0.12, 0.14), rough=0.5)
    eye = glow('eye', (1.0, 0.85, 0.2), 3.0)
    W, D, H = 0.56, 0.42, 0.32
    body = rig.joint('body', rig.root, (0, 0, 0.3))
    box(body, (W, D, H), (0, 0, 0), m=paint, bev=0.02, name='crate')
    for sx in (-1, 1):  # steel edges and corners
        box(body, (0.04, D + 0.01, 0.04), (sx * W / 2, 0, -H / 2 + 0.02), m=frame, bev=0.008, name=f'edge_lo{sx}')
        for sy in (-1, 1):
            box(body, (0.045, 0.045, H + 0.01), (sx * W / 2, sy * D / 2, 0), m=frame, bev=0.008, name=f'corner{sx}{sy}')
    box(body, (W * 0.5, 0.01, 0.05), (0.06, -D / 2 - 0.004, -0.06), m=stripe, bev=0.003, name='stripe')
    for k in range(4):
        box(body, (0.03, 0.012, 0.05), (-0.18 + k * 0.045, -D / 2 - 0.005, 0.04), m=frame, bev=0.002, name=f'stencil{k}')
    box(body, (W - 0.06, D - 0.06, 0.02), (0, 0, H / 2 - 0.005), m=maw, bev=0.005, name='inside')
    for k in range(9):  # lower teeth along the front and sides of the opening
        x = -W / 2 + 0.05 + k * (W - 0.1) / 8
        cyl(body, 0.018, 0.07, (x, -D / 2 + 0.035, H / 2 + 0.02), m=tooth, r2=0.002, seg=6, name=f'tooth_lo{k}', axis='Z')
    for sx in (-1, 1):
        for k in range(3):
            cyl(body, 0.016, 0.06, (sx * (W / 2 - 0.035), -D / 2 + 0.11 + k * 0.1, H / 2 + 0.018), m=tooth, r2=0.002, seg=6, name=f'tooth_side{sx}{k}', axis='Z')
        ball(body, 0.03, (sx * 0.12, -D / 2 + 0.07, H / 2 + 0.005), m=eye, name=f'eye{sx}')
    lid = rig.joint('lid', body, (0, D / 2, H / 2))  # hinged at the back
    box(lid, (W + 0.02, D + 0.02, 0.06), (0, -D / 2, 0.03), m=paint, bev=0.015, name='lid')
    box(lid, (W + 0.03, 0.045, 0.065), (0, -D, 0.03), m=frame, bev=0.008, name='lid_edge')
    for sx in (-1, 1):
        box(lid, (0.045, D + 0.03, 0.065), (sx * W / 2, -D / 2, 0.03), m=frame, bev=0.008, name=f'lid_side{sx}')
    box(lid, (0.16, 0.12, 0.012), (-0.1, -D * 0.55, 0.064), m=stripe, bev=0.003, name='label')
    for k in range(9):  # upper teeth under the front of the lid
        x = -W / 2 + 0.07 + k * (W - 0.14) / 8
        cyl(lid, 0.018, 0.075, (x, -D + 0.035, -0.03), rot=(180, 0, 0), m=tooth, r2=0.002, seg=6, name=f'tooth_up{k}', axis='Z')
    tg = rig.joint('tongue', body, (0, -0.02, H / 2 - 0.02))
    tentacle(rig, tg, 'tng', (0, 0, 0), (50, 0, 0), 4, 0.42, 0.04, 0.012, flesh)
    rig.parts['tongue'] = tg  # out only when the lid is open
    for k in range(6):  # six fleshy legs from underneath
        a = k / 6 * math.tau + math.pi / 6
        tentacle(rig, body, f'leg{k}_', (math.cos(a) * 0.2, math.sin(a) * 0.15, -H / 2 + 0.02), (0, 130, math.degrees(a)), 4, 0.48, 0.05, 0.018, leg_m)
    rig.parts['bite'] = sparks(body, (0, -D / 2 - 0.1, H / 2 + 0.05), 0.14, name='bite')


def frames_alien_mimic():
    def legs(k, droop=0, splay=0):
        p = {}
        for i in range(6):
            ph = math.sin((k + i * 1.5) * math.pi / 2)
            p[f'leg{i}_0'] = (0, splay, 0)
            for s_ in range(1, 4):
                p[f'leg{i}_{s_}'] = (0, (16 + 10 * ph + droop) * (1 if s_ > 1 else 0.5), 0)
        return p
    stance = add(legs(0), {'lid': (-14, 0, 0)})
    walks = [add(legs(k), {'lid': (-8 - 10 * (k % 2), 0, 0), 'body': (0, 4 * math.sin(k * math.pi / 2), 3 * math.cos(k * math.pi / 2)),
                           '@body': (0, 0, 0.02 * (k % 2))}) for k in range(4)]
    gape = add(legs(0, -6), {'lid': (-78, 0, 0), 'body': (-12, 0, 0), '@body': (0, 0.03, 0.04), 'tng1': (14, 0, 0), 'tng2': (18, 0, 0), 'show': ('tongue',)})
    snap = add(legs(1, 6), {'lid': (-4, 0, 0), 'body': (14, 0, 0), '@body': (0, -0.16, -0.02), 'show': ('bite',)})
    after = add(legs(2), {'lid': (-24, 0, 0), 'body': (6, 0, 0)})
    pain = add(legs(3, 14), {'lid': (-40, 0, 0), 'body': (-10, 0, 12), 'tng0': (-20, 0, 0), 'tng1': (20, 0, 0), 'show': ('tongue',)})
    d0 = add(legs(0, 20), {'lid': (-60, 0, 0), 'body': (-16, 0, -10), 'tng0': (-30, 0, 0), 'tng1': (30, 0, 0), 'show': ('tongue',)})
    d1 = add(legs(0, 40, 20), {'lid': (-90, 0, 0), '@body': (0, 0, -0.12), 'body': (8, 10, 0), 'tng0': (20, 0, 0), 'tng1': (30, 0, 0), 'show': ('tongue',)})
    d2 = add(legs(0, 60, 40), {'lid': (-105, 0, 0), '@body': (0, 0, -0.24), 'body': (12, 16, 0), 'tng0': (50, 0, 0), 'tng1': (40, 0, 0), 'tng2': (30, 0, 0),
                                'show': ('tongue',)})
    d3 = add(d2, {'lid': (-5, 0, 0), 'show': ('pool',)})
    return humanoid_set(stance, walks, [gape, snap, after], pain, [d0, d1, d2, d3, add(d3, {})])


creature('alien_mimic', 'aliens', 'Crate mimic', 'Mimics', build_alien_mimic, frames_alien_mimic, 0.5, 1.3, pool=GREEN, blood='ichor',
         tags=['mimic', 'crate', 'disguise', 'ambush', 'alien', 'teeth'], packs=['scifi', 'horror'], radius=0.4, hit=4.2, stride=0.3, pain=0.25, keep=3,
         attacks=[melee(0.4, 0.5, [('attack0', 0.4), ('attack1', 0.14, True), ('attack2', 0.3)], 0.9), pounce(hi=3.2, cd=3.0, lo=1.4, t=(0.4, 0.4, 0.3))],
         stats=st(150, 22, 2.6, 80, 10), voice={'preset': 'alien', 'pitch': 0.7}, extra={'pool_at': 'body', 'pool_scale': 1.3},
         notes='Something alien that passes for a green supply crate until you come close: the lid opens on rows of teeth, two yellow eyes and a long '
               'tongue, and it scuttles at you on six fleshy legs. Bites, and springs from a few cells away.')


# --------------------------------------------------------------------- giant: a towering hill giant with a tree for a club
def build_fantasy_giant(rig):
    skin = mt('skin', (0.55, 0.38, 0.28), rough=0.65)
    dark = mt('skin_dark', (0.3, 0.2, 0.14), rough=0.75)
    hair = mt('hair', (0.48, 0.46, 0.42), rough=0.95)
    hide = mt('hide', (0.32, 0.22, 0.12), rough=0.9)
    fur = mt('fur', (0.2, 0.15, 0.1), rough=0.95)
    rope = mt('rope', (0.45, 0.38, 0.22), rough=0.9)
    wood = mt('wood', (0.25, 0.17, 0.09), rough=0.9)
    bark = mt('bark', (0.15, 0.1, 0.06), rough=0.95)
    eye = glow('eye', (0.55, 0.8, 1.0), 1.2, base=(0.7, 0.8, 0.9))
    m = skin_set(skin, dark, cloth=skin, cloth2=hide, feet=dark)
    m['shin'] = skin
    hips, spine, head = biped(rig, m, chest=(0.44, 0.26, 0.34), arm_r=0.072, leg_r=0.1, hip_w=0.11, upper=0.33, fore=0.31, thigh=0.46, shin=0.44)
    rig.root.scale = (1.75, 1.75, 1.75)
    box(hips, (0.4, 0.3, 0.32), (0, 0, -0.12), m=hide, bev=0.05, name='kilt')
    for k, x in enumerate((-0.15, -0.05, 0.05, 0.15)):
        box(hips, (0.09, 0.02, 0.1), (x, -0.155, -0.29 - 0.02 * (k % 2)), m=hide, bev=0.01, name=f'kilt_tatter{k}')
    box(hips, (0.42, 0.29, 0.05), (0, 0, 0.05), m=rope, bev=0.015, name='belt')
    ball(spine, 0.25, (0, 0.03, 0.5), scale=(1.15, 0.9, 0.42), m=fur, name='fur_mantle')
    box(spine, (0.06, 0.28, 0.02), (0.08, 0, 0.36), rot=(0, 30, 0), m=rope, bev=0.005, name='sling')
    ball(spine, 0.1, (-0.13, 0.17, 0.2), scale=(1.0, 0.8, 1.1), m=hide, name='sack')
    ball(head, 0.105, (0, 0, 0.1), scale=(0.95, 1.0, 1.1), m=skin, name='skull')
    box(head, (0.16, 0.05, 0.03), (0, -0.09, 0.14), m=dark, bev=0.012, name='brow')
    eyes(head, eye, y=-0.097, z=0.115, dx=0.038, r=0.012)
    box(head, (0.035, 0.05, 0.06), (0, -0.115, 0.08), m=skin, bev=0.012, name='nose')
    ball(head, 0.1, (0, -0.05, 0.0), scale=(1.0, 0.75, 1.1), m=hair, name='beard')
    cyl(head, 0.05, 0.16, (0, -0.07, -0.1), m=hair, r2=0.015, seg=10, name='beard_tip', axis='Z', rot=(180, 0, 0))
    ball(head, 0.112, (0, 0.03, 0.14), scale=(1.0, 1.0, 0.9), m=hair, name='hair')
    for sx in (-1, 1):
        cyl(head, 0.035, 0.16, (sx * 0.08, 0.06, 0.04), rot=(16, sx * -12, 0), m=hair, r2=0.012, seg=8, name=f'hair_lock{sx}', axis='Z')
        cyl(rig.joints['el' + ('L' if sx > 0 else 'R')], 0.07, 0.12, (0, 0, -0.2), m=hide, seg=10, name=f'bracer{sx}', axis='Z')
        cyl(rig.joints['an' + ('L' if sx > 0 else 'R')], 0.085, 0.1, (0, 0, 0.04), m=hide, seg=10, name=f'wrap{sx}', axis='Z')
    w = held(rig, 'R', rot=(-10, 0, 0))  # a young tree, roots still on
    cyl(w, 0.05, 1.05, (0, 0, 0.45), m=wood, r2=0.035, seg=10, name='trunk', axis='Z')
    for k in range(5):
        a = k / 5 * math.tau
        rod(w, (0, 0, 0.92), (math.cos(a) * 0.12, math.sin(a) * 0.12, 1.08 + 0.04 * (k % 2)), 0.03, m=bark, r2=0.008, name=f'root{k}')
    ball(w, 0.09, (0, 0, 0.94), scale=(1.0, 1.0, 0.8), m=bark, name='root_ball')
    rig.parts['quake'] = burst_cloud(rig.root, (0, -0.35, 0.03), 0.24, [mt('dust', (0.36, 0.32, 0.26), rough=1.0)], n=12, seed=5, name='quake',
                                     spread=(1.6, 0.8, 0.3))


def frames_fantasy_giant():
    stance = {'spine': (6, 0, 0), 'head': (4, 0, 0), 'shR': (-14, 0, -12), 'elR': (-30, 0, 0), 'shL': (4, 0, 16), 'elL': (-14, 0, 0),
              'hipR': (-4, 0, -6), 'hipL': (-4, 0, 6), 'knR': (8, 0, 0), 'knL': (8, 0, 0)}
    wind = {'shR': (-170, 0, -8), 'elR': (-30, 0, 0), 'spine': (-16, 0, 0), 'shL': (-30, 0, 30)}
    hit = {'shR': (-50, 0, 6), 'elR': (10, 0, 0), 'spine': (24, 0, 0), 'head': (8, 0, 0), 'knR': (16, 0, 0), 'knL': (16, 0, 0), 'show': ('quake',)}
    follow = {'shR': (-12, 0, 8), 'elR': (10, 0, 0), 'spine': (28, 0, 0), 'knR': (22, 0, 0), 'knL': (22, 0, 0)}
    stomp0 = add(stance, {'hipL': (-62, 0, 6), 'knL': (70, 0, 0), 'spine': (-8, 0, 0), 'shL': (-40, 0, 40), 'shR': (-30, 0, -30)})
    stomp1 = add(stance, {'hipL': (-8, 0, 6), 'knL': (8, 0, 0), 'spine': (20, 0, 0), 'shL': (-20, 0, 50), 'shR': (-20, 0, -40), 'show': ('quake',)})
    return brawler(stance, wind, hit, follow, walk_kw=dict(swing=18, knee=30, arm=14, lean=0), extra=(stomp0, stomp1),
                   walks=[add(upper(stance), {k: v for k, v in w.items() if k != 'shR'}, {'spine': (0, 0, 5 * (1 if k < 2 else -1))})
                          for k, w in enumerate(walk(swing=18, knee=30, arm=14))],
                   deaths=death_kneel(extra={'wpn': (40, 0, 0)}, pool=True))


creature('fantasy_giant', 'fantasy', 'Giant', 'Giants and trolls', build_fantasy_giant, frames_fantasy_giant, 1.4, 2.0, tiles=2,
         tags=['giant', 'huge', 'club', 'tree', 'bearded'], packs=['fantasy', 'ancient'], radius=0.55, hit=11.0, stride=0.6, pain=0.1, keep=4,
         attacks=[melee(0.55, 0.9, [('attack0', 0.6), ('attack1', 0.18, True), ('attack2', 0.45)], 1.4),
                  melee(0.55, 1.4, [('attack3', 0.5), ('attack4', 0.18, True), ('attack4', 0.35)], 3.0)],
         stats=st(600, 38, 1.5, 60, 20), voice={'preset': 'ogre', 'pitch': 0.65}, extra={'pool_scale': 1.8},
         notes='A towering hill giant, twice the height of a man: grey-bearded and wild-haired, in a hide kilt and fur mantle, swinging a young tree '
               'with its roots still on. Clubs you, or stamps the ground hard enough to knock you about.')


# ===================================================================== ROUND 22: factory robot, cybernetic hunter, alien queen (boss)

# --------------------------------------------------------------------- factory robot: an assembly-line robot with a welding torch and a clamp
def build_robot_factory(rig):
    R_ = robot_mats((0.8, 0.79, 0.76), dark=(0.07, 0.07, 0.075), accent=(0.9, 0.38, 0.05), light=(0.3, 1.0, 0.45))
    hips, spine, head = robot_body(rig, R_, chest=(0.46, 0.3, 0.38), arm_r=0.055, leg_r=0.075)
    grime = mt('grime', (0.2, 0.18, 0.15), rough=0.95)
    for side in ('R', 'L'):  # orange arm housings
        box(rig.joints['sh' + side], (0.18, 0.21, 0.15), (0, 0, 0.0), m=R_['accent'], bev=0.04, name='pad_paint' + side)
    for k in range(5):
        box(spine, (0.06, 0.012, 0.045), (-0.18 + k * 0.09, -0.156, 0.53), rot=(0, 40, 0), m=R_['accent'] if k % 2 else R_['black'], bev=0.003, name=f'hazard{k}')
    for k in range(7):  # a barcode
        box(spine, (0.006 + 0.004 * (k % 3), 0.01, 0.05), (0.1 + k * 0.014, -0.152, 0.38), m=R_['black'], bev=0.001, name=f'code{k}')
    for k, (x, z) in enumerate(((-0.15, 0.24), (0.17, 0.46))):
        box(spine, (0.07, 0.01, 0.04), (x, -0.153, z), m=grime, bev=0.003, name=f'grime{k}')
    # a sensor head: a squat box with a camera cluster and a work light
    box(head, (0.2, 0.17, 0.12), (0, -0.01, 0.06), m=R_['plate'], bev=0.035, name='sensor_head')
    box(head, (0.17, 0.02, 0.07), (0, -0.098, 0.065), m=R_['black'], bev=0.01, name='lens_band')
    for k, (x, r) in enumerate(((-0.05, 0.026), (0.03, 0.018), (0.065, 0.012))):
        cyl(head, r, 0.03, (x, -0.11, 0.065), m=R_['dark'], seg=12, name=f'lens{k}', axis='Y')
        ball(head, r * 0.6, (x, -0.125, 0.065), scale=(1, 0.4, 1), m=R_['light'], name=f'lens_glow{k}')
    cyl(head, 0.01, 0.1, (0.07, 0.03, 0.16), m=R_['dark'], seg=6, name='antenna', axis='Z')
    ball(head, 0.016, (0.07, 0.03, 0.215), m=glow('beacon', (1.0, 0.55, 0.05), 3.0), name='beacon')
    # right forearm: a welding torch; left hand: a two-jawed clamp
    el = rig.joints['elR']
    cyl(el, 0.05, 0.12, (0, 0, -0.26), m=R_['dark'], seg=10, axis='Z', name='torch_body')
    cyl(el, 0.022, 0.12, (0, -0.01, -0.37), m=mt('copper', (0.6, 0.32, 0.15), 0.85, 0.35), r2=0.012, seg=10, axis='Z', name='torch_nozzle', rot=(180, 0, 0))
    rod(spine, (-0.18, 0.12, 0.3), (-0.26, 0.04, 0.12), 0.014, m=R_['black'], name='torch_hose')
    w = empty('weld', el, (0, -0.01, -0.46))
    cyl(w, 0.03, 0.12, (0, 0, -0.04), m=glow('weld_flame', (0.55, 0.75, 1.0), 4.0), r2=0.004, seg=10, axis='Z', name='weld_flame', rot=(180, 0, 0))
    ball(w, 0.05, (0, 0, 0.0), m=glow('weld_core', (0.9, 0.95, 1.0), 5.0), name='weld_core')
    sparks(w, (0, 0, -0.05), 0.2, name='weld_sparks', seed=4)
    rig.parts['weld'] = w
    for side, sx in (('a', -1), ('b', 1)):
        cj = rig.joint('clamp_' + side, rig.joints['handL'], (sx * 0.035, 0, -0.06), (0, sx * -12, 0))
        box(cj, (0.025, 0.06, 0.16), (sx * 0.0, 0, -0.08), m=R_['dark'], bev=0.006, name='clamp_jaw_' + side)
        box(cj, (0.04, 0.06, 0.025), (-sx * 0.012, 0, -0.16), m=R_['accent'], bev=0.005, name='clamp_tip_' + side)
    box(spine, (0.3, 0.14, 0.26), (0, 0.22, 0.38), m=R_['dark'], bev=0.03, name='power_pack')
    for k in range(3):
        rod(spine, (-0.1 + k * 0.1, 0.3, 0.46), (-0.12 + k * 0.1, 0.36, 0.12), 0.013, m=(R_['accent'], R_['black'], R_['joint'])[k], name=f'cable{k}')
    wreck_parts(rig, spine, (0, -0.05, 0.4), 0.4)


def frames_robot_factory():
    stance = {'shR': (-36, 0, -10), 'elR': (-46, 0, 0), 'shL': (-24, 0, 12), 'elL': (-40, 0, 0), 'spine': (6, 0, 0), 'clamp_a': (0, -10, 0),
              'clamp_b': (0, 10, 0), **legs_still(5, 8)}
    walks = [add(upper(stance), {k: v for k, v in w.items() if k not in ('shR', 'elR', 'shL', 'elL')}, {'spine': (6, 0, 5 * [1, 0, -1, 0][k])})
             for k, w in enumerate(walk(swing=16, knee=26, arm=8))]
    wind = add(stance, {'shR': (-10, 0, -24), 'elR': (-80, 0, 0), 'spine': (-4, 14, 0)})
    weld = add(stance, {'shR': (-70, 0, 8), 'elR': (-10, 0, 0), 'spine': (16, -12, 0), '@root': (0, -0.06, 0), 'show': ('weld',)})
    weld2 = add(stance, {'shR': (-64, 0, 4), 'elR': (-16, 0, 0), 'spine': (14, -8, 0), '@root': (0, -0.05, 0), 'show': ('weld',)})
    reach = add(stance, {'shL': (-80, 0, -4), 'elL': (-10, 0, 0), 'spine': (10, 12, 0), 'clamp_a': (0, 22, 0), 'clamp_b': (0, -22, 0)})
    grab = add(stance, {'shL': (-70, 0, -8), 'elL': (-20, 0, 0), 'spine': (14, 10, 0), '@root': (0, -0.05, 0), 'clamp_a': (0, -12, 0), 'clamp_b': (0, 12, 0)})
    pain = add(stance, {'spine': (-10, 0, 6), 'head': (-14, 10, 0), 'show': ('sparks',)})
    deaths = death_back(pool=True)
    deaths[0] = add(deaths[0], {'show': ('sparks', 'boom')})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    deaths[2] = add(deaths[2], {'show': ('boom', 'smoke')})
    deaths[3] = add(deaths[3], {'show': ('smoke',)})
    deaths[4] = add(deaths[4], {'show': ('smoke',)})
    return humanoid_set(stance, walks, [wind, weld, weld2, reach, grab], pain, deaths)


creature('robot_factory', 'robots', 'Factory robot', 'Industrial robots', build_robot_factory, frames_robot_factory, 0.98, 1.4, pool=OIL, blood='oil',
         tags=['robot', 'factory', 'industrial', 'welder', 'clamp', 'machine'], packs=['scifi', 'urban'], radius=0.38, hit=7.6, stride=0.4, pain=0.15, keep=4,
         attacks=[melee(0.38, 0.55, [('attack0', 0.4), ('attack1', 0.14, True), ('attack2', 0.14, True), ('attack0', 0.25)], 1.2),
                  melee(0.38, 0.5, [('attack3', 0.35), ('attack4', 0.16, True), ('attack3', 0.25)], 1.0)],
         stats=st(220, 20, 1.6, 70, 16), voice={'preset': 'robot', 'pitch': 0.9},
         notes='An assembly-line robot gone wrong: white and orange plates with hazard stripes and a barcode, a camera-cluster head with an orange '
               'beacon, a welding torch for a right forearm and a clamp for a left hand. Welds whatever it reaches, or grabs and crushes. Blows up when destroyed.')


# --------------------------------------------------------------------- cybernetic hunter: a lean hunting machine with wrist blades
def build_robot_hunter(rig):
    R_ = robot_mats((0.15, 0.16, 0.18), dark=(0.04, 0.04, 0.045), accent=(0.85, 0.32, 0.04), light=(0.35, 1.0, 0.4), light_s=3.0)
    hips, spine, head = robot_body(rig, R_, chest=(0.38, 0.24, 0.32), arm_r=0.045, leg_r=0.065)
    blade = mt('blade', (0.7, 0.72, 0.75), 0.95, 0.2)
    for k in range(2):
        box(spine, (0.3, 0.012, 0.018), (0, -0.126, 0.27 + k * 0.05), m=R_['accent'], bev=0.003, name=f'stripe{k}')
    for sx in (-1, 1):  # swept fins on the shoulders
        prism(rig.joints['sh' + ('L' if sx > 0 else 'R')], [(0.08, -0.04), (0.14, 0.14), (0.02, 0.06), (-0.06, 0.0)], 0.02, (sx * 0.06, 0, 0.04),
              m=R_['plate'], name=f'fin{sx}')
    # a wedge head with three green sensors in a triangle
    prism(head, [(-0.12, -0.02), (0.06, -0.03), (0.08, 0.1), (-0.02, 0.12), (-0.13, 0.05)], 0.15, (0, 0.0, 0.04), m=R_['plate'], name='wedge')
    for k, (x, z) in enumerate(((-0.025, 0.095), (0.025, 0.095), (0.0, 0.06))):
        ball(head, 0.014, (x, -0.13, z), m=R_['light'], name=f'sensor{k}')
    box(head, (0.1, 0.012, 0.012), (0, -0.124, 0.12), m=R_['accent'], bev=0.003, name='brow_stripe')
    for side, sx in (('R', -1), ('L', 1)):  # blades along both forearms, reaching past the hands
        prism(rig.joints['el' + side], [(0.02, 0.0), (-0.02, -0.12), (-0.05, -0.42), (0.0, -0.46), (0.03, -0.2)], 0.012, (sx * 0.06, 0, 0.0),
              m=blade, name='blade' + side)
    gun = rig.joint('gun', spine, (-0.15, 0.04, 0.57))  # on top of the right shoulder
    cyl(gun, 0.035, 0.18, (0, -0.06, 0), m=R_['dark'], seg=10, axis='Y', name='emitter')
    cyl(gun, 0.022, 0.04, (0, -0.16, 0), m=R_['accent'], seg=10, axis='Y', name='emitter_tip')
    rig.parts['charge'] = orb(gun, (0, -0.22, 0), 0.05, glow('charge_o', (0.35, 1.0, 0.4), 2.0), glow('charge_c', (0.9, 1.0, 0.9), 3.5), name='charge', rings=False)
    rig.parts['slash'] = sparks(rig.joints['handR'], (0, -0.1, -0.2), 0.16, name='slash', seed=6)
    wreck_parts(rig, spine, (0, -0.05, 0.38), 0.36)


def frames_robot_hunter():
    stance = {'spine': (22, 0, 0), 'head': (-20, 0, 0), 'shR': (-40, 0, -14), 'elR': (-50, 0, 0), 'shL': (-34, 0, 16), 'elL': (-56, 0, 0),
              'hipR': (-26, 0, -6), 'hipL': (-18, 0, 6), 'knR': (40, 0, 0), 'knL': (34, 0, 0), 'anR': (-12, 0, 0), 'anL': (-14, 0, 0), '@root': (0, 0, -0.05)}
    walks = [add(w, {'head': (-26, 0, 0)}) for w in run_cycle(swing=34, knee=76, arm=36, lean=26, elbow=70)]
    crouch = {'@root': (0, 0, -0.16), 'spine': (36, 0, 0), 'head': (-34, 0, 0), 'hipR': (-62, 0, -6), 'hipL': (-62, 0, 6), 'knR': (108, 0, 0),
              'knL': (108, 0, 0), 'anR': (-40, 0, 0), 'anL': (-40, 0, 0), 'shR': (20, 0, -20), 'shL': (20, 0, 20), 'elR': (-60, 0, 0), 'elL': (-60, 0, 0)}
    slash = {'@root': (0, -0.08, 0.1), 'spine': (24, -16, 0), 'head': (-24, 0, 0), 'shR': (-120, 0, 30), 'elR': (-10, 0, 0), 'shL': (-60, 0, -10),
             'elL': (-40, 0, 0), 'hipR': (10, 0, 0), 'knR': (60, 0, 0), 'hipL': (-30, 0, 0), 'knL': (80, 0, 0), 'show': ('slash',)}
    follow = add(stance, {'spine': (14, 22, 0), 'shR': (-40, 0, 60), 'elR': (-10, 0, 0), 'shL': (-50, 0, -20)})
    aim = {**stance, 'spine': (8, 0, 0), 'head': (-4, 0, 0), 'gun': (-6, 0, 0), 'show': ('charge',)}
    shot = {**stance, 'spine': (4, 0, 0), 'head': (-4, 0, 0), 'gun': (-12, 0, 0)}
    pain = add(stance, {'spine': (-16, 0, 8), 'head': (-20, -12, 0), 'show': ('sparks',)})
    deaths = death_fall(side=-1, extra={})
    deaths[0] = add(deaths[0], {'show': ('sparks',)})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    deaths[2] = add(deaths[2], {'show': ('smoke',)})
    deaths[3] = add(deaths[3], {'show': ('smoke',)})
    return humanoid_set(stance, walks, [crouch, slash, follow, aim, shot], pain, deaths)


creature('robot_hunter', 'robots', 'Cybernetic hunter', 'Hunter machines', build_robot_hunter, frames_robot_hunter, 0.8, 1.2, pool=OIL, blood='oil',
         tags=['robot', 'hunter', 'cybernetic', 'blades', 'fast', 'killer'], packs=['scifi'], radius=0.3, hit=6.4, stride=0.5, pain=0.3, keep=3,
         attacks=[melee(0.3, 0.5, [('attack0', 0.22), ('attack1', 0.14, True), ('attack2', 0.25)], 0.7), pounce(hi=4.2, cd=2.2, lo=1.6),
                  shoot('fireball', [('attack3', 0.45), ('attack4', 0.12, True), ('attack3', 0.2)], lo=3.0, cooldown=3.2, missile='bolt')],
         stats=st(150, 18, 3.8, 90, 26), voice={'preset': 'android', 'pitch': 0.8},
         notes='A lean graphite hunting machine that runs hunched like an animal: a wedge-shaped head with three green sensors, swept shoulder fins, '
               'long blades along both forearms and a bolt emitter on its shoulder. Leaps in to slash; shoots when you keep your distance.')


# --------------------------------------------------------------------- alien queen (boss): an armoured queen on a huge glowing egg sac
def build_boss_alien_queen(rig):
    shell = mt('shell', (0.1, 0.17, 0.21), 0.3, 0.4)
    plate = mt('plate', (0.42, 0.26, 0.12), 0.3, 0.4)  # the bronze of the alien troopers' armour
    skin = mt('skin', (0.3, 0.38, 0.42), rough=0.5)
    dark = mt('dark', (0.06, 0.08, 0.1), rough=0.6)
    sac_m = glow('sac', (0.5, 0.62, 0.3), 0.35, base=(0.5, 0.58, 0.34))
    band = mt('sac_band', (0.2, 0.26, 0.18), rough=0.5)
    egg = glow('egg', (0.75, 1.0, 0.4), 1.4, base=(0.6, 0.75, 0.35))
    vein = mt('vein', (0.25, 0.12, 0.3), rough=0.5)
    eye = glow('eye', (1.0, 0.85, 0.2), 3.0)
    claw = mt('claw', (0.75, 0.7, 0.55), rough=0.35)
    body = rig.joint('body', rig.root, (0, -0.25, 0.6))
    ball(body, 0.34, (0, 0.0, 0.0), scale=(1.0, 1.2, 0.72), m=shell, name='thorax')
    for k in range(3):
        box(body, (0.5 - k * 0.06, 0.16, 0.06), (0, -0.2 + k * 0.17, 0.22 - 0.02 * k), rot=(10 - k * 10, 0, 0), m=plate, bev=0.03, name=f'thorax_plate{k}')
    # the egg sac, lying on the floor behind
    sac = rig.joint('sac', body, (0, 0.34, -0.08))
    C, A = (0, 0.72, 0.0), (0.62, 0.86, 0.52)
    ball(sac, 1.0, C, scale=A, m=sac_m, name='sac')
    for k in range(5):
        t = -0.7 + k * 0.35
        f = math.sqrt(max(0.05, 1 - t * t))
        o = torus(sac, A[0] * f * 1.0, 0.025, (0, C[1] + t * A[1], 0), rot=(90, 0, 0), m=band, seg=28, seg2=5, name=f'sac_band{k}')
        o.scale = (1, A[2] / A[0], 1)
    rnd = random.Random(21)
    for k in range(16):
        d = (rnd.uniform(-1, 1), rnd.uniform(-0.6, 1), rnd.uniform(-0.1, 1))
        q = E.on_ellipsoid(C, A, d)
        ball(sac, rnd.uniform(0.07, 0.11), tuple(q), scale=(1, 1, 1.2), m=egg, name=f'egg{k}')
    for k in range(5):
        a_ = (-0.3 + k * 0.15, C[1] - 0.6, 0.42)
        rod(sac, a_, (a_[0] * 1.6, C[1] + 0.55, 0.4 - 0.05 * (k % 2)), 0.018, m=vein, r2=0.008, name=f'sac_vein{k}')
    cyl(sac, 0.14, 0.24, (0, C[1] + A[1] + 0.05, -0.1), rot=(-20, 0, 0), m=shell, r2=0.05, seg=12, name='ovipositor', axis='Y')
    # four legs under the thorax
    for side, sx in (('R', -1), ('L', 1)):
        for fb, y in (('F', -0.22), ('B', 0.2)):
            lg = rig.joint(f'leg{fb}{side}', body, (sx * 0.26, y, -0.08))
            knee = (sx * 0.32, -0.04 if fb == 'F' else 0.04, 0.2)
            foot = (sx * 0.52, -0.12 if fb == 'F' else 0.14, -0.52)
            rod(lg, (0, 0, 0), knee, 0.06, m=shell, r2=0.05, name=f'thigh{fb}{side}')
            rod(lg, knee, foot, 0.05, m=shell, r2=0.02, name=f'shin{fb}{side}')
            ball(lg, 0.06, knee, m=plate, name=f'kneecap{fb}{side}')
    # the upright upper body
    torso = rig.joint('torso', body, (0, -0.28, 0.16))
    ball(torso, 0.25, (0, 0, 0.3), scale=(1.15, 0.85, 1.25), m=skin, name='chest')
    for k in range(3):
        box(torso, (0.38 - k * 0.05, 0.08, 0.07), (0, -0.19, 0.42 - k * 0.12), m=plate, bev=0.025, name=f'chest_plate{k}')
    for sx in (-1, 1):
        ball(torso, 0.12, (sx * 0.27, 0.0, 0.55), scale=(1.1, 1.0, 0.8), m=plate, name=f'pauldron{sx}')
        cyl(torso, 0.035, 0.22, (sx * 0.3, 0.05, 0.68), rot=(20, sx * -30, 0), m=plate, r2=0.004, seg=8, name=f'shoulder_spike{sx}', axis='Z')
    head = rig.joint('head', torso, (0, -0.04, 0.62))
    hr = 0.17
    ball(head, hr, (0, 0.04, 0.1), scale=(0.85, 1.3, 0.9), m=skin, name='skull')
    box(head, (hr * 0.85, hr * 0.65, hr * 0.4), (0, -hr * 0.82, 0.02), m=dark, bev=0.02, name='mouthplate')
    for k, x in enumerate((-0.07, 0.0, 0.07)):
        ball(head, hr * 0.16, (x, -hr * 1.08 + abs(x) * 0.5, 0.13 + (0.02 if x == 0 else 0)), scale=(1.3, 0.7, 0.8), m=eye, name=f'eye{k}')
    for k in range(7):  # a crown of plates fanning out behind the head
        a = math.radians(-60 + k * 20)
        base = (math.sin(a) * 0.1, 0.12, 0.18)
        tip = (math.sin(a) * 0.32, 0.3 + 0.05 * math.cos(a), 0.36 + 0.18 * math.cos(a))
        rod(head, base, tip, 0.04 if k == 3 else 0.032, m=plate if k % 2 == 0 else shell, r2=0.006, seg=8, name=f'crown{k}')
    jaw = rig.joint('jaw', head, (0, -hr * 0.8, -0.02))
    box(jaw, (hr * 0.6, hr * 0.5, 0.04), (0, -0.02, -0.03), m=dark, bev=0.012, name='jaw')
    for side, sx in (('R', -1), ('L', 1)):  # two great scythe arms
        sh = rig.joint('sh' + side, torso, (sx * 0.32, 0.0, 0.5), (0, 0, 0))
        cyl(sh, 0.075, 0.46, (0, 0, -0.22), m=skin, r2=0.06, seg=12, name='upper' + side, axis='Z')
        ball(sh, 0.085, (0, 0, 0), m=plate, name='shoulder' + side)
        el = rig.joint('el' + side, sh, (0, 0, -0.45))
        ball(el, 0.065, (0, 0, 0), m=plate, name='elbow' + side)
        cyl(el, 0.06, 0.42, (0, 0, -0.2), m=shell, r2=0.05, seg=12, name='fore' + side, axis='Z')
        prism(el, [(0.03, -0.36), (-0.06, -0.42), (-0.3, -0.5), (-0.52, -0.42), (-0.62, -0.3), (-0.38, -0.4), (-0.06, -0.33)], 0.03, (0, 0, 0),
              m=claw, name='scythe' + side)
        sa = rig.joint('sa' + side, torso, (sx * 0.2, -0.12, 0.2))  # and two small arms below
        cyl(sa, 0.035, 0.24, (0, 0, -0.11), m=skin, r2=0.03, seg=8, name='small_arm' + side, axis='Z')
        for k in (-1, 1):
            cyl(sa, 0.012, 0.08, (k * 0.015, -0.01, -0.26), rot=(20, 0, 0), m=claw, r2=0.002, seg=6, name=f'small_claw{side}{k}', axis='Z')
    rig.parts['slash'] = sparks(rig.joints['elR'], (0, -0.4, -0.45), 0.25, name='slash', seed=5)
    rig.parts['charge'] = orb(head, (0, -0.32, 0.0), 0.09, glow('acid_o', (0.5, 1.0, 0.25), 2.0), glow('acid_c', (0.9, 1.0, 0.7), 3.2), name='charge')
    rig.parts['wave'] = ring_wave(rig.root, (0, -0.5, 0.05), 0.5, glow('acid_wave', (0.5, 1.0, 0.25), 1.6), n=3)
    rig.parts['wave'].rotation_euler = (math.radians(-90), 0, 0)  # flat on the floor
    gore = mt('gore', (0.25, 0.4, 0.1), rough=0.35)
    rig.parts['burst'] = burst_cloud(sac, C, 0.9, [egg, gore, sac_m], n=20, seed=8, name='burst', spread=(1.0, 1.3, 0.8))
    rig.parts['smoke'] = burst_cloud(body, (0, 0.4, 0.4), 0.5, [mt('mist', (0.3, 0.38, 0.2), rough=1.0)], n=10, seed=3, name='smoke', spread=(1.2, 1.6, 1.0))


def frames_boss_alien_queen():
    def legs(k, amt=10):
        p = {}
        for i, (fb, side) in enumerate((('F', 'R'), ('B', 'L'), ('F', 'L'), ('B', 'R'))):
            p[f'leg{fb}{side}'] = (amt * math.sin(k * math.pi / 2 + i * math.pi / 2), 0, amt * 0.6 * math.cos(k * math.pi / 2 + i * math.pi / 2))
        return p
    arms_up = {'shR': (-60, 0, -20), 'elR': (-70, 0, 0), 'shL': (-60, 0, 20), 'elL': (-70, 0, 0), 'saR': (-30, 0, -10), 'saL': (-30, 0, 10)}
    stance = add({'torso': (-6, 0, 0), 'head': (8, 0, 0)}, arms_up)
    walks = [add(stance, legs(k), {'torso': (0, 0, 5 * math.sin(k * math.pi / 2)), 'body': (2 * math.cos(k * math.pi / 2), 0, 0),
                                   'sac': (0, 0, -3 * math.sin(k * math.pi / 2))}) for k in range(4)]
    wind = {**stance, 'torso': (-20, 0, 0), 'head': (-10, 0, 0), 'shR': (-160, 0, -20), 'elR': (-40, 0, 0), 'shL': (-150, 0, 20), 'elL': (-40, 0, 0),
            'jaw': (20, 0, 0)}
    slash = {**stance, 'torso': (24, 0, 0), 'head': (10, 0, 0), 'shR': (-40, 0, 10), 'elR': (-10, 0, 0), 'shL': (-50, 0, -10), 'elL': (-10, 0, 0),
             'jaw': (30, 0, 0), '@body': (0, -0.15, 0), 'show': ('slash',)}
    follow = {**stance, 'torso': (16, 0, 0), 'shR': (-20, 0, 20), 'elR': (-20, 0, 0), 'shL': (-26, 0, -20), 'elL': (-20, 0, 0)}
    rear = add(stance, {'torso': (-18, 0, 0), 'head': (-26, 0, 0), 'jaw': (35, 0, 0), 'show': ('charge',)})
    spit = add(stance, {'torso': (12, 0, 0), 'head': (16, 0, 0), 'jaw': (40, 0, 0)})
    heave = add(stance, {'torso': (-24, 0, 0), 'head': (-20, 0, 0), 'body': (-6, 0, 0), 'sac': (6, 0, 0), 'saR': (-80, 0, 0), 'saL': (-80, 0, 0),
                         'jaw': (30, 0, 0), '@body': (0, 0, 0.08)})
    slam = add(stance, {'torso': (30, 0, 0), 'head': (16, 0, 0), 'body': (6, 0, 0), 'shR': (40, 0, -20), 'shL': (40, 0, 20), 'jaw': (40, 0, 0),
                        'show': ('wave',)})
    pain = add(stance, {'torso': (-22, 0, 14), 'head': (-30, 16, 0), 'jaw': (30, 0, 0)}, legs(1, 14))
    d0 = add(stance, {'torso': (-30, 0, 0), 'head': (-40, 0, 0), 'jaw': (45, 0, 0), 'shR': (-80, 0, -30), 'shL': (-80, 0, 30), 'show': ('burst',)})
    d1 = add(stance, {'torso': (10, 0, 20), 'head': (20, 20, 0), 'jaw': (40, 0, 0), 'shR': (40, 0, -10), 'shL': (30, 0, 10), '@body': (0, 0, -0.18),
                      'show': ('burst', 'smoke')})
    limp = {'shR': (60, 0, -30), 'elR': (-30, 0, 0), 'shL': (50, 0, 30), 'elL': (-20, 0, 0), 'saR': (30, 0, 0), 'saL': (30, 0, 0), 'jaw': (40, 0, 0)}
    fold = {f'leg{fb}{side}': (0, (40 if side == 'R' else -40), 0) for fb in 'FB' for side in 'RL'}
    d2 = add(limp, fold, {'torso': (55, 0, 20), 'head': (30, 30, 0), '@body': (0, 0, -0.34), 'body': (6, 0, 0), 'show': ('smoke',)})
    d3 = add(limp, fold, {'torso': (70, 0, 24), 'head': (30, 40, 0), '@body': (0, 0, -0.42), 'body': (8, 0, 0), 'show': ('pool',)})
    return humanoid_set(stance, walks, [wind, slash, follow, rear, spit, heave, slam], pain, [d0, d1, d2, d3, add(d3, {})])


creature('boss_alien_queen', 'bosses', 'Alien queen', 'Alien bosses', build_boss_alien_queen, frames_boss_alien_queen, 1.5, 2.9, tiles=2, pool=GREEN,
         blood='ichor', tags=['boss', 'alien', 'queen', 'broodmother', 'egg sac', 'scythes'], packs=['scifi', 'horror'], radius=1.0, hit=16.0, stride=0.6,
         pain=0.05, boss=True, keep=6,
         attacks=[melee(1.0, 1.2, [('attack0', 0.55), ('attack1', 0.16, True), ('attack2', 0.4)], 1.4),
                  shoot('fireball', [('attack3', 0.5), ('attack4', 0.12, True), ('attack3', 0.2), ('attack4', 0.12, True), ('attack3', 0.2),
                                     ('attack4', 0.12, True), ('attack3', 0.3)], lo=2.0, cooldown=3.6, missile='bolt'),
                  melee(1.0, 2.2, [('attack5', 0.6), ('attack6', 0.2, True), ('attack6', 0.45)], 5.0)],
         stats=st(2600, 30, 0.9, 80, 30), voice={'preset': 'xeno', 'pitch': 0.6}, icon='idle_r1', extra={'pool_at': 'body', 'pool_scale': 2.6},
         notes='The mother of the alien hive: an armoured upper body with a crown of bronze plates, three yellow eyes and two great scythe arms, '
               'set on four legs and dragging a huge glowing egg sac. Slashes with her scythes, spits streams of acid, and heaves her bulk down to send '
               'a ring of acid across the floor. Her sac bursts when she dies.')


# ===================================================================== ROUND 23: alien hunter and infiltrator, graveyard warden, demonic parasite, ancient beast

creature('alien_hunter', 'aliens', 'Alien hunter', 'Alien soldiers', make_alien_soldier('hunter'), frames_alien_soldier('hunter'), 0.82, 1.2, pool=GREEN,
         blood='ichor', tags=['alien', 'hunter', 'blades', 'fast', 'leaper', 'melee'], packs=['scifi', 'horror'], radius=0.28, hit=6.6, stride=0.5, pain=0.35, keep=3,
         attacks=[melee(0.28, 0.5, [('attack0', 0.22), ('attack1', 0.14, True), ('attack2', 0.25)], 0.7), pounce(hi=4.2, cd=2.0, lo=1.5)],
         stats=st(110, 20, 3.8, 90, 24), voice={'preset': 'alien', 'pitch': 0.9},
         notes='A tawny alien that hunts without a gun: it runs hunched, quills along its back and long bone blades on both forearms, and leaps in '
               'from a distance to slash.')
creature('alien_infiltrator', 'aliens', 'Alien infiltrator', 'Alien soldiers', make_alien_soldier('infiltrator'), frames_alien_soldier('infiltrator'), 0.9,
         1.25, pool=GREEN, blood='ichor', tags=['alien', 'infiltrator', 'hooded', 'cloak', 'pistol', 'stealth'], packs=['scifi', 'horror'], radius=0.27, hit=7.0,
         stride=0.42, pain=0.4, keep=3,
         attacks=[shoot('fireball', [('attack0', 0.35), ('attack1', 0.1, True), ('attack0', 0.15), ('attack1', 0.1, True), ('attack0', 0.3)], lo=0, cooldown=1.8,
                        missile='bolt')],
         stats=st(70, 12, 2.8, 70, 26), voice={'preset': 'alien', 'pitch': 1.2},
         notes='A slim violet alien wrapped in a dark hooded cloak, three pale eyes glowing in the hood, with a small pistol. Moves quickly and fires '
               'pairs of violet bolts.')

creature('undead_warden', 'undead', 'Graveyard warden', 'Knights', lambda rig: build_undead_knight(rig, 'warden'), frames_undead_knight, 1.01, 1.75,
         pool=None, blood='none', tags=['undead', 'guardian', 'graveyard', 'scythe', 'lantern', 'armor'], packs=['fantasy', 'horror', 'gothic'], radius=0.36,
         hit=8.0, stride=0.42, pain=0.1, keep=3, attacks=[swipe(0.36, 0.95, 1.2, t=(0.5, 0.14, 0.35))], stats=st(300, 28, 1.4, 60, 18),
         voice={'preset': 'skeleton', 'pitch': 0.6},
         notes='A tall guardian of the dead in green-bronze armour gone to verdigris, a grey cowl over its helm, green light in the slit, a grave lantern '
               'in one hand and a long scythe in the other. Slow; sweeps the scythe wide.')


# --------------------------------------------------------------------- demonic parasite: a small horned leech of hell that springs at you
def build_demon_parasite(rig):
    skin = mt('skin', (0.3, 0.05, 0.04), rough=0.4)
    plate = mt('plate', (0.08, 0.03, 0.03), rough=0.45)
    bone = mt('bone', (0.75, 0.66, 0.5), rough=0.5)
    ember = glow('ember', (1.0, 0.45, 0.05), 2.6)
    maw = glow('maw', (1.0, 0.35, 0.05), 1.6, base=(0.4, 0.05, 0.02))
    body = rig.joint('body', rig.root, (0, 0, 0.1))
    tentacle(rig, body, 'seg', (0, -0.05, 0), (-90, 0, 0), 5, 0.42, 0.085, 0.03, skin, suckers=plate)
    for k in range(5):  # a row of bone spikes, one on each segment, and ember slits between
        sj = rig.joints[f'seg{k}']
        r_ = 0.085 + (0.03 - 0.085) * k / 5
        cyl(sj, r_ * 0.3, r_ * 1.2, (0, -r_ * 0.6, 0.05), rot=(-90, 0, 0), m=bone, r2=0.002, seg=6, name=f'spike{k}', axis='Z')
        ball(sj, r_ * 0.3, (0, -r_ * 0.2, 0.01), scale=(2.6, 0.5, 0.4), m=ember, name=f'slit{k}')
    front = rig.joint('front', body, (0, -0.05, 0))
    cyl(front, 0.09, 0.08, (0, -0.04, 0), m=skin, r2=0.1, seg=14, name='lip')
    cyl(front, 0.065, 0.02, (0, -0.085, 0), m=maw, seg=14, name='maw')
    for k in range(8):
        a = k / 8 * math.tau
        cyl(front, 0.008, 0.035, (math.cos(a) * 0.055, -0.09, math.sin(a) * 0.055), rot=(90, 0, 0), m=bone, r2=0.002, seg=5, name=f'tooth{k}')
    for sx in (-1, 1):  # two curled horns and a pair of ember eyes over the mouth
        rod(front, (sx * 0.05, -0.02, 0.07), (sx * 0.1, 0.06, 0.14), 0.016, m=bone, r2=0.004, name=f'horn{sx}')
        ball(front, 0.016, (sx * 0.04, -0.075, 0.07), m=ember, name=f'eye{sx}')
    for k in range(4):  # hooked legs under the front
        for sx in (-1, 1):
            rod(body, (sx * 0.05, 0.03 + k * 0.06, -0.04), (sx * 0.11, 0.03 + k * 0.06, -0.09), 0.009, m=plate, r2=0.003, name=f'hook{k}{sx}')


creature('demon_parasite', 'demons', 'Demonic parasite', 'Parasites', build_demon_parasite, frames_alien_parasite, 0.2, 0.75, pool=BLOOD,
         tags=['demon', 'parasite', 'leech', 'small', 'leaper', 'horns'], packs=['horror', 'boomer'], radius=0.18, hit=1.6, stride=0.2, pain=0.5,
         attacks=[leap([('attack0', 0.3), ('attack1', 0.35, True), ('attack2', 0.25)], lo=0, hi=3.0, cooldown=1.0)], stats=st(18, 8, 3.6, 95, 12),
         voice={'preset': 'cinderling', 'pitch': 1.5}, icon='idle_r2', extra={'pool_at': 'body', 'pool_scale': 0.6},
         notes='A blood-red leech of hell the length of a forearm: bone spikes down its back with embers glowing between its plates, two curled horns, '
               'ember eyes and a burning round mouth full of teeth. Wriggles close, then springs at you.')


# --------------------------------------------------------------------- ancient beast: a giant shaggy horned beast, moss and old runes on its hide
BEAST_P = dict(s=1.45, h=0.72, cy=-0.26, ry=0.28, chest=(0.3, 0.34, 0.33), mid=(0.26, 0.28, 0.27), rump=(0.24, 0.24, 0.25),
               front=(0.26, 0.22, 0.1), hind=(0.28, 0.22, 0.13), leg_r=(0.1, 0.1), paws={'F': (0.2, -0.38), 'H': (0.18, 0.46)}, paw_z=0.06,
               stride=0.3, neck_z=0.06, paw=1.15)


def build_fantasy_ancient_beast(rig):
    P = BEAST_P
    s = P['s']
    fur = mt('fur', (0.24, 0.18, 0.12), rough=0.95)
    dark = mt('fur_dark', (0.09, 0.07, 0.05), rough=0.95)
    moss = mt('moss', (0.18, 0.26, 0.08), rough=0.95)
    horn = mt('horn', (0.62, 0.56, 0.44), rough=0.45)
    rune = glow('rune', (0.4, 0.85, 1.0), 2.2)
    eye = glow('eye', (0.5, 0.9, 1.0), 3.0)
    body, chest, rump, neck, head = quad_body(rig, P, fur, dark, paw_m=dark)
    ball(chest, 0.27 * s, (0, 0.02 * s, 0.2 * s), scale=(1.05, 1.15, 0.85), m=fur, name='hump')  # a high shaggy hump over the shoulders
    for k in range(9):  # long shaggy fur hanging from the flanks and the neck
        sx = -1 if k % 2 else 1
        par = (chest, body, rump)[k % 3]
        cyl(par, 0.06 * s, 0.26 * s, (sx * 0.24 * s, (-0.04 + 0.05 * (k % 3)) * s, -0.16 * s), rot=(0, sx * -10, 0), m=dark, r2=0.012 * s, seg=7,
            name=f'shag{k}', axis='Z')
    for k, (par, p, r) in enumerate(((chest, (0.1, 0.0, 0.36), 0.08), (body, (-0.1, 0.05, 0.25), 0.07), (rump, (0.05, 0.08, 0.24), 0.08))):
        ball(par, r * s, tuple(v * s for v in p), scale=(1.4, 1.2, 0.4), m=moss, name=f'moss{k}')
    for k, (x, y) in enumerate(((-0.29, -0.12), (-0.27, 0.05), (0.29, -0.08))):  # old carved runes, glowing on the shoulder and flank
        box(chest if k != 1 else body, (0.012 * s, 0.07 * s, 0.012 * s), (x * s, y * s, 0.06 * s), rot=(0, 0, 0), m=rune, bev=0.002, name=f'rune_v{k}')
        box(chest if k != 1 else body, (0.012 * s, 0.012 * s, 0.07 * s), (x * s, y * s, 0.06 * s), rot=(30, 0, 0), m=rune, bev=0.002, name=f'rune_d{k}')
    # a heavy head with a broad brow, two great curling horns and two tusks
    ball(head, 0.17 * s, (0, 0.0, 0.02 * s), scale=(1.0, 1.0, 0.85), m=fur, name='skull')
    box(head, (0.16 * s, 0.2 * s, 0.13 * s), (0, -0.16 * s, -0.04 * s), m=dark, bev=0.05 * s, name='muzzle')
    box(head, (0.2 * s, 0.06 * s, 0.05 * s), (0, -0.1 * s, 0.1 * s), m=horn, bev=0.02 * s, name='brow_plate')
    for sx in (-1, 1):
        ball(head, 0.024 * s, (sx * 0.08 * s, -0.13 * s, 0.06 * s), m=eye, name=f'eye{sx}')
        h1 = rig.joint(f'horn{sx}', head, (sx * 0.13 * s, -0.02 * s, 0.12 * s), (0, sx * 70, 0))
        cyl(h1, 0.06 * s, 0.24 * s, (0, 0, 0.1 * s), m=horn, r2=0.045 * s, seg=10, name=f'horn_a{sx}', axis='Z')
        h2 = rig.joint(f'horn2{sx}', h1, (0, 0, 0.22 * s), (-60, 0, 0))
        cyl(h2, 0.045 * s, 0.22 * s, (0, 0, 0.1 * s), m=horn, r2=0.025 * s, seg=10, name=f'horn_b{sx}', axis='Z')
        h3 = rig.joint(f'horn3{sx}', h2, (0, 0, 0.2 * s), (-70, 0, 0))
        cyl(h3, 0.025 * s, 0.16 * s, (0, 0, 0.07 * s), m=horn, r2=0.004 * s, seg=8, name=f'horn_c{sx}', axis='Z')
        cyl(head, 0.022 * s, 0.14 * s, (sx * 0.07 * s, -0.25 * s, -0.08 * s), rot=(-60, sx * 20, 0), m=horn, r2=0.004 * s, seg=8, name=f'tusk{sx}', axis='Z')
    jaw = rig.joint('jaw', head, (0, -0.08 * s, -0.1 * s))
    box(jaw, (0.13 * s, 0.17 * s, 0.05 * s), (0, -0.07 * s, -0.02 * s), m=dark, bev=0.02 * s, name='jaw')
    ball(head, 0.1 * s, (0, -0.02 * s, -0.12 * s), scale=(1.0, 0.8, 1.2), m=dark, name='beard')
    quad_tail(rig, P, dark, n=2, length=0.2, r=0.035)
    rig.parts['quake'] = burst_cloud(rig.root, (0, -0.6 * s, 0.04), 0.3 * s, [mt('dust', (0.36, 0.32, 0.26), rough=1.0)], n=12, seed=5, name='quake',
                                     spread=(1.6, 0.8, 0.3))


def frames_fantasy_ancient_beast():
    P = BEAST_P
    stance = {'neck': (10, 0, 0), 'head': (6, 0, 0), 'jaw': (6, 0, 0)}
    lower = add(stance, {'neck': (34, 0, 0), 'head': (24, 0, 0), '@body': (0, 0.06, -0.04), 'body': (6, 0, 0)}, quad_paws(P, spread=1.1))
    gore = add(stance, {'neck': (6, 0, 0), 'head': (-30, 0, 0), '@body': (0, -0.2, 0.02), 'body': (-4, 0, 0), 'jaw': (20, 0, 0)},
               quad_paws(P, {'FR': (-0.04, -0.2), 'FL': (0.04, -0.2)}))
    toss = add(stance, {'neck': (-16, 0, 10), 'head': (-20, 0, 0), 'jaw': (24, 0, 0)}, quad_paws(P))
    rear = add(stance, {'root': (-32, 0, 0), '@body': (0, 0.0, 0.06), 'neck': (-14, 0, 0), 'head': (20, 0, 0), 'jaw': (36, 0, 0),
                        'legFR': (-60, 0, -10), 'kneeFR': (-50, 0, 0), 'legFL': (-70, 0, 10), 'kneeFL': (-40, 0, 0)},
               {'legs': {n: v for n, v in quad_paws(P, {'HR': (0, -0.12), 'HL': (0, -0.12)})['legs'].items() if n[0] == 'H'}})
    stomp = add(stance, {'@body': (0, -0.08, -0.1), 'body': (12, 0, 0), 'neck': (20, 0, 0), 'head': (-14, 0, 0), 'jaw': (30, 0, 0), 'show': ('quake',)},
                quad_paws(P, {'FR': (-0.04, -0.3), 'FL': (0.04, -0.3)}, spread=1.15))
    pain = add(stance, {'@body': (0, 0.05, -0.04), 'body': (-8, 6, 0), 'neck': (-22, 0, 14), 'jaw': (30, 0, 0)}, quad_paws(P, spread=1.15))
    return quad_frames(P, stance, 'walk', [lower, gore, toss, rear, stomp], pain, walk_extra=lambda k: {'head': (0, 0, 4 * (1 if k < 2 else -1))})


creature('fantasy_ancient_beast', 'fantasy', 'Ancient beast', 'Great beasts', build_fantasy_ancient_beast, frames_fantasy_ancient_beast, 1.1, 2.3, tiles=2,
         tags=['beast', 'giant', 'horns', 'ancient', 'shaggy', 'runes'], packs=['fantasy', 'ancient', 'survival'], radius=0.7, hit=8.5, stride=0.4, pain=0.08,
         keep=4,
         attacks=[melee(0.7, 0.6, [('attack0', 0.4), ('attack1', 0.16, True), ('attack2', 0.3)], 1.2),
                  leap([('attack0', 0.5), ('attack1', 0.5, True), ('attack2', 0.3)], lo=2.0, hi=5.0, cooldown=3.0),
                  melee(0.7, 1.3, [('attack3', 0.5), ('attack4', 0.18, True), ('attack4', 0.35)], 3.2)],
         stats=st(700, 36, 2.2, 65, 20), voice={'preset': 'bear', 'pitch': 0.5}, icon='idle_r1', extra={'pool_at': 'body', 'pool_scale': 2.2},
         notes='A huge shaggy beast older than the hills: a high humped back, long dark fur hanging from its flanks, moss on its hide, old runes glowing '
               'pale blue on its shoulders, two great curling horns, tusks and pale glowing eyes. Gores, charges from a distance, and rears up to stamp '
               'the ground.')


# ===================================================================== ROUND 24: biological weapon, crawling mutant

b, f = make_zombie('bioweapon')
creature('mutant_bioweapon', 'mutants', 'Biological weapon', 'Experiments', b, f, 0.79, 1.0, pool=GREEN, blood='ichor',
         tags=['bioweapon', 'experiment', 'gas mask', 'toxic', 'canisters', 'explodes'], packs=['horror', 'scifi', 'military'], radius=0.3, hit=6.3, stride=0.3,
         pain=0.3, attacks=[CLAW(0.3, 0.6)], burst={'damage': 2.0, 'radius': 2.0}, stats=st(80, 14, 1.6, 85, 14), voice={'preset': 'mutant', 'pitch': 0.9},
         notes='A test subject turned into a weapon: a black rubber gas mask with glowing lenses, a numbered steel collar, and two canisters of glowing '
               'yellow-green brew on its back piped into its chest, its veins lit the same colour. Claws, and bursts into a toxic cloud when it dies.')


# --------------------------------------------------------------------- crawling mutant: legless, dragging itself on long overgrown arms
def build_mutant_crawler(rig):
    skin = mt('skin', (0.55, 0.42, 0.38), rough=0.55)
    dark = mt('skin_dark', (0.3, 0.2, 0.18), rough=0.7)
    raw = mt('raw', (0.45, 0.12, 0.1), rough=0.45)
    lump = mt('lump', (0.62, 0.48, 0.42), rough=0.5)
    sore = glow('sore', (0.6, 1.0, 0.25), 1.4, base=(0.35, 0.5, 0.12))
    rag = mt('rag', (0.26, 0.3, 0.32), rough=0.95)
    eye = glow('eye', (1.0, 0.85, 0.3), 1.8)
    m = skin_set(skin, dark, cloth=skin, cloth2=rag)
    m['arm'] = m['forearm'] = skin
    hips, spine, head = biped(rig, m, chest=(0.38, 0.23, 0.3), arm_r=0.075, leg_r=0.085, hip_w=0.09, upper=0.36, fore=0.36, hands='claw')
    for side in ('R', 'L'):  # no legs below the hip: knotted stumps
        for o in list(rig.joints['kn' + side].children_recursive):
            o.hide_render = True
        for o in rig.joints['hip' + side].children:
            if o.name.startswith('thigh'):
                o.scale = (1, 1, 0.4)
        ball(rig.joints['hip' + side], 0.085, (0, 0, -0.18), scale=(1.0, 1.0, 0.7), m=lump, name='stump' + side)
    ball(spine, 0.2, (0.05, 0.1, 0.42), scale=(1.1, 0.9, 0.8), m=lump, name='back_swell')  # a swollen back, tumours, a third arm from the ribs
    for k, (p, r) in enumerate((((-0.14, 0.12, 0.5), 0.07), ((0.16, 0.08, 0.26), 0.06), ((0.0, 0.16, 0.2), 0.08))):
        ball(spine, r, p, m=lump if k % 2 else raw, name=f'tumour{k}')
    for k, (x, z) in enumerate(((-0.1, 0.36), (0.1, 0.2), (0.04, 0.47), (-0.05, 0.1))):
        ball(spine, 0.035, (x, -0.11, z), scale=(1.0, 0.5, 1.0), m=sore, name=f'sore{k}')
    ta = rig.joint('third', spine, (0.18, -0.06, 0.2), (-60, 0, 30))
    cyl(ta, 0.035, 0.22, (0, 0, -0.1), m=skin, r2=0.028, seg=8, name='third_arm', axis='Z')
    for k in (-1, 0, 1):
        cyl(ta, 0.008, 0.06, (k * 0.015, -0.01, -0.24), rot=(20, 0, 0), m=dark, r2=0.002, seg=6, name=f'third_claw{k}', axis='Z')
    for k in range(3):
        cyl(spine, 0.018, 0.12, (-0.05 + 0.05 * k, 0.14, 0.52 - 0.12 * k), rot=(-50, 0, 0), m=mt('bone', (0.75, 0.7, 0.55), rough=0.5), r2=0.003, seg=6,
            name=f'spur{k}', axis='Z')
    ball(head, 0.1, (0, 0, 0.1), scale=(0.95, 1.0, 1.05), m=skin, name='skull')
    ball(head, 0.055, (0.06, 0.02, 0.17), m=lump, name='head_lump')
    eyes(head, eye, y=-0.088, z=0.11, dx=0.038, r=0.014, socket=mt('socket', (0.05, 0.02, 0.02)))
    jaw = rig.joint('jaw', head, (0, -0.05, 0.03))
    box(jaw, (0.08, 0.06, 0.03), (0, -0.04, -0.01), m=raw, bev=0.01, name='mouth')


def frames_mutant_crawler():
    # the crawler's frames, the body moved back a little more: its overgrown arms reach further ahead
    return {k: (v if k.startswith('death') else add(v, {'@root': (0, 0.16, 0)})) for k, v in frames_undead_crawler().items()}


creature('mutant_crawler', 'mutants', 'Crawling mutant', 'Mutated humans', build_mutant_crawler, frames_mutant_crawler, 0.32, 1.75,
         tags=['mutant', 'crawler', 'legless', 'crawling', 'tumours', 'three arms'], packs=['horror', 'survival', 'scifi'], radius=0.32, hit=2.8, stride=0.32,
         pain=0.35, attacks=[CLAW(0.32, 0.7)], stats=st(60, 14, 1.3, 75, 12), voice={'preset': 'mutant', 'pitch': 1.1}, icon='idle_r1',
         notes='A legless mutant dragging itself along on long, overgrown arms: a swollen back with tumours and bone spurs, glowing green sores, '
               'a lumpy head and a small third arm growing from its ribs. Low to the ground and easy to miss.')


# ===================================================================== ROUND 25: bone demon, soul eater, telepathic creature, mutated mantis

# --------------------------------------------------------------------- bone demon: a tall horned skeleton of hell with a fire burning in its ribs
def build_demon_bone(rig):
    bone, socket, eye = bone_mats(bone=(0.44, 0.36, 0.28), eye=(1.0, 0.45, 0.08), eye_s=3.2)
    char = mt('char', (0.12, 0.08, 0.06), rough=0.85)
    fire = glow('fire', (1.0, 0.42, 0.05), 3.0)
    flame = glow('flame', (1.0, 0.78, 0.3), 4.0)
    hips, spine, head = skeleton_body(rig, bone, socket, eye, thick=1.45)
    bony_claws(rig, bone)
    ball(spine, 0.1, (0, 0.0, 0.38), scale=(1.0, 0.8, 1.1), m=fire, name='heart_fire')  # the fire inside the ribcage
    for k, (x, y, h) in enumerate(((-0.05, 0.0, 0.16), (0.04, 0.02, 0.2), (0.0, -0.03, 0.13), (0.07, -0.01, 0.1), (-0.08, 0.02, 0.11))):
        cyl(spine, 0.035, h, (x, y, 0.44 + h * 0.4), m=flame, r2=0.003, seg=8, name=f'rib_flame{k}', axis='Z')
    horns(head, bone, at=(0.075, 0.0, 0.16), rot=(-20, 60, 0), seg=((0.045, 0.15, 0.034), (0.034, 0.16, 0.02), (0.02, 0.13, 0.003)), bend=(-30, -35, 0),
          name='horn')
    for k, x in enumerate((-0.05, 0.0, 0.05)):  # a burning crown on the skull
        cyl(head, 0.03, 0.12, (x, 0.03, 0.22), rot=(-10, 0, 0), m=flame if k == 1 else fire, r2=0.003, seg=8, name=f'crown_flame{k}', axis='Z')
    spikes(spine, bone, [(0, 0.08, 0.2 + 0.1 * k) for k in range(4)], r=0.025, h=0.13, name='back_spike')
    for side in ('R', 'L'):
        spikes(rig.joints['sh' + side], bone, [(0, 0.02, 0.04)], r=0.028, h=0.14, tilt=(0, 30 if side == 'L' else -30, 0), name='sh_spike' + side)
        box(rig.joints['el' + side], (0.07, 0.07, 0.14), (0, 0, -0.12), m=char, bev=0.02, name='bracer' + side)
    box(hips, (0.3, 0.22, 0.2), (0, 0, -0.06), m=char, bev=0.03, name='loin_char')
    tentacle(rig, hips, 'tail', (0, 0.08, -0.06), (-130, 0, 0), 5, 0.65, 0.04, 0.012, bone)
    for k in range(5):
        cyl(rig.joints[f'tail{k}'], 0.012, 0.06, (0, 0.03, 0.06), rot=(-50, 0, 0), m=bone, r2=0.002, seg=6, name=f'tail_spike{k}', axis='Z')
    rig.parts['charge'] = orb(rig.joints['handR'], (0, -0.04, -0.14), 0.08, fire, flame, name='charge')
    rig.parts['flare'] = fire_burst(spine, (0, -0.05, 0.4), 0.4, name='flare', seed=4)


def frames_demon_bone():
    stance = {'spine': (10, 0, 0), 'head': (-8, 0, 0), 'shR': (-30, 0, -18), 'elR': (-40, 0, 0), 'shL': (-24, 0, 18), 'elL': (-40, 0, 0),
              'hipR': (-6, 0, -6), 'hipL': (-4, 0, 6), 'knR': (10, 0, 0), 'knL': (8, 0, 0), 'jaw': (10, 0, 0),
              'tail0': (-10, 0, 0), 'tail1': (12, 0, 0), 'tail2': (14, 0, 0), 'tail3': (14, 0, 0)}
    walks = [add(w, {'tail1': (0, 0, 10 * [1, 0, -1, 0][k]), 'tail3': (0, 0, -12 * [1, 0, -1, 0][k])}) for k, w in enumerate(skeleton_walks(stance, 20, 32))]
    claw0 = add(stance, {'shR': (-150, 0, -20), 'elR': (-30, 0, 0), 'spine': (-14, 10, 0), 'jaw': (30, 0, 0)})
    claw1 = add(stance, {'shR': (-50, 0, 20), 'elR': (0, 0, 0), 'spine': (20, -14, 0), 'jaw': (30, 0, 0)})
    claw2 = add(stance, {'shR': (-20, 0, 10), 'spine': (12, -8, 0)})
    cast0 = add(stance, {'shR': (-170, 0, -10), 'elR': (-50, 0, 0), 'spine': (-16, 0, 0), 'head': (-16, 0, 0), 'jaw': (40, 0, 0), 'show': ('charge',)})
    cast1 = add(stance, {'shR': (-80, 0, 0), 'elR': (0, 0, 0), 'spine': (16, 0, 0), 'jaw': (30, 0, 0)})
    pain = add(stance, {'spine': (-16, 0, 0), 'head': (-30, 16, 0), 'jaw': (30, 0, 0)})
    deaths = skeleton_death()
    deaths[0] = add(deaths[0], {'show': ('flare',)})
    deaths[1] = add(deaths[1], {'show': ('flare',)})
    return humanoid_set(stance, walks, [claw0, claw1, claw2, cast0, cast1], pain, deaths)


creature('demon_bone', 'demons', 'Bone demon', 'Greater demons', build_demon_bone, frames_demon_bone, 1.0, 1.35, pool=None, blood='none',
         tags=['demon', 'skeleton', 'bones', 'horns', 'fire', 'tail'], packs=['horror', 'boomer', 'fantasy'], radius=0.32, hit=8.0, stride=0.4, pain=0.2,
         keep=3, attacks=[melee(0.32, 0.6, [('attack0', 0.38), ('attack1', 0.15, True), ('attack2', 0.3)], 1.0),
                          shoot('fireball', [('attack3', 0.55), ('attack4', 0.16, True), ('attack4', 0.3)], lo=2.0, cooldown=2.6, missile='fire')],
         stats=st(220, 24, 1.8, 70, 18), voice={'preset': 'demon', 'pitch': 0.7},
         notes='A tall demon of scorched bone: great curling horns, a burning crown on its skull, spines down its back, a bony tail, and a fire roaring '
               'inside its ribcage. Rakes with its claws and hurls balls of fire. Collapses in a burst of flame, still smouldering.')


# --------------------------------------------------------------------- soul eater: a floating demon with a ringed maw in its chest, souls drifting about it
def build_demon_soul_eater(rig):
    hide = mt('hide', (0.13, 0.03, 0.04), rough=0.8)
    dark = mt('hide_dark', (0.045, 0.012, 0.018), rough=0.9)
    bone = mt('bone', (0.66, 0.6, 0.5), rough=0.5)
    gum = mt('gum', (0.4, 0.06, 0.07), rough=0.4)
    soul = glow('soul', (0.5, 0.82, 1.0), 2.2)
    soul2 = glow('soul2', (0.85, 0.95, 1.0), 3.4)
    hips, spine, head = spirit_body(rig, hide, dark, length=0.8, top=0.2, bottom=0.3)
    # the maw: a tall ring of lips and teeth in the chest, souls glowing in its throat
    ball(spine, 0.12, (0, -0.1, 0.3), scale=(0.75, 0.5, 1.25), m=soul, name='throat')
    lips = torus(spine, 0.12, 0.032, (0, -0.16, 0.3), rot=(90, 0, 0), m=gum, seg=24, seg2=8, name='lips')
    lips.scale = (0.78, 1.32, 1.0)
    for k in range(14):
        a = k / 14 * math.tau
        p = (math.cos(a) * 0.094, -0.17, 0.3 + math.sin(a) * 0.158)
        q = (math.cos(a) * 0.04, -0.15, 0.3 + math.sin(a) * 0.08)
        rod(spine, p, q, 0.014, m=bone, r2=0.002, seg=6, name=f'tooth{k}')
    for k, sx in enumerate((-1, 1, -1, 1)):  # ribs gripping the maw like fingers
        z = 0.42 if k < 2 else 0.18
        rod(spine, (sx * 0.2, -0.05, z + 0.04), (sx * 0.13, -0.17, z), 0.016, m=bone, r2=0.006, seg=6, name=f'maw_rib{k}')
    # a long eyeless head, backswept horns
    ball(head, 0.09, (0, 0.0, 0.1), scale=(0.8, 1.25, 1.2), m=dark, name='skull')
    box(head, (0.1, 0.05, 0.02), (0, -0.1, 0.05), m=gum, bev=0.006, name='mouth_slit')
    for sx in (-1, 1):
        rod(head, (sx * 0.05, 0.0, 0.17), (sx * 0.12, 0.2, 0.3), 0.024, m=bone, r2=0.012, seg=8, name=f'horn_a{sx}')
        rod(head, (sx * 0.12, 0.2, 0.3), (sx * 0.14, 0.36, 0.24), 0.012, m=bone, r2=0.002, seg=8, name=f'horn_b{sx}')
        ball(head, 0.012, (sx * 0.035, -0.105, 0.12), m=soul2, name=f'pin_eye{sx}')
    for side in ('R', 'L'):  # long bony fingers
        h = rig.joints['hand' + side]
        box(h, (0.06, 0.05, 0.05), (0, 0, -0.01), m=dark, bev=0.01, name='palm' + side)
        for k, x in enumerate((-0.025, -0.008, 0.008, 0.025)):
            cyl(h, 0.008, 0.2, (x, -0.02, -0.12), rot=(14, 0, 0), m=bone, r2=0.002, seg=6, name=f'finger{side}{k}', axis='Z')
    rnd = random.Random(9)
    for k in range(5):  # captured souls drifting around it
        a = k / 5 * math.tau + 0.4
        p = (math.cos(a) * 0.36, math.sin(a) * 0.3, 0.05 + rnd.uniform(0, 0.55))
        ball(spine, 0.032, p, m=soul2, name=f'drift{k}')
        cyl(spine, 0.026, 0.12, (p[0], p[1], p[2] - 0.06), m=soul, r2=0.003, seg=6, name=f'drift_tail{k}', axis='Z')
    spirit_fx(rig, hips, soul)
    rig.parts['suck'] = burst_cloud(spine, (0, -0.5, 0.3), 0.25, [soul, soul2], n=12, seed=4, name='suck', spread=(1.0, 2.2, 1.0))
    rig.parts['charge'] = orb(spine, (0, -0.2, 0.3), 0.08, soul, soul2, name='charge')


def frames_demon_soul_eater():
    stance = {'spine': (8, 0, 0), 'head': (-6, 0, 0), 'shR': (-40, 0, -24), 'shL': (-40, 0, 24), 'elR': (-50, 0, 0), 'elL': (-50, 0, 0)}
    grab0 = {'shR': (-110, 0, -30), 'shL': (-110, 0, 30), 'elR': (30, 0, 0), 'elL': (30, 0, 0), 'spine': (-10, 0, 0)}
    grab1 = {'shR': (-30, 0, 20), 'shL': (-30, 0, -20), 'elR': (-20, 0, 0), 'elL': (-20, 0, 0), 'spine': (20, 0, 0), '@root': (0, -0.1, 0)}
    inhale = {'spine': (-14, 0, 0), 'head': (-24, 0, 0), 'shR': (-10, 0, -60), 'shL': (-10, 0, 60), 'show': ('suck',)}
    spit0 = {'spine': (-10, 0, 0), 'shR': (0, 0, -50), 'shL': (0, 0, 50), 'show': ('charge',)}
    spit1 = {'spine': (18, 0, 0), 'head': (10, 0, 0), 'shR': (10, 0, -30), 'shL': (10, 0, 30)}
    return spirit_frames(stance, [grab0, grab1, inhale, spit0, spit1], {'spine': (-20, 0, 10), 'head': (-30, 0, 0), 'shR': (-20, 0, -40), 'shL': (-20, 0, 40)})


creature('demon_soul_eater', 'demons', 'Soul eater', 'Spirits of hell', build_demon_soul_eater, frames_demon_soul_eater, 1.0, 1.3, pool=(0.05, 0.08, 0.12),
         blood='none', moves='fly', fly={'height': 2}, tags=['demon', 'spirit', 'souls', 'maw', 'floating', 'drain'], packs=['horror', 'fantasy', 'boomer'],
         radius=0.3, hit=8.0, stride=0.3, pain=0.3, keep=2,
         attacks=[melee(0.3, 0.5, [('attack0', 0.38), ('attack1', 0.16, True), ('attack0', 0.2)], 1.0),
                  shoot('fireball', [('attack2', 0.5), ('attack3', 0.3), ('attack4', 0.14, True), ('attack4', 0.3)], lo=2.0, cooldown=3.0, missile='bolt')],
         stats=st(160, 18, 1.8, 65, 20), voice={'preset': 'ghost', 'pitch': 0.6}, extra={'pool_at': 'root', 'pool_scale': 0.9},
         notes='A floating demon of dark red hide, tapering into rags below. It has no eyes to speak of; instead a ring of lips and teeth gapes in its '
               'chest with stolen souls glowing pale blue in its throat, and more souls drift around it. Grabs with long bony fingers, or breathes in '
               'and spits a soul bolt.')


# --------------------------------------------------------------------- telepathic creature: a frail floating alien carried by its mind
def build_alien_telepath(rig):
    skin = mt('skin', (0.56, 0.52, 0.62), rough=0.45)
    dark = mt('skin_dark', (0.3, 0.26, 0.36), rough=0.6)
    robe = mt('robe', (0.12, 0.1, 0.16), rough=0.8)
    trim = mt('trim', (0.55, 0.45, 0.22), 0.8, 0.35)
    vein = glow('vein', (0.75, 0.45, 1.0), 1.4, base=(0.4, 0.25, 0.5))
    brain = glow('brain', (0.85, 0.6, 1.0), 1.1, base=(0.55, 0.4, 0.65))
    eye = glow('eye', (0.8, 0.65, 1.0), 2.6)
    stone = mt('stone', (0.18, 0.17, 0.2), rough=0.7)
    m = skin_set(skin, dark, cloth=robe, cloth2=robe)
    m['arm'] = m['forearm'] = m['hand'] = skin
    hips, spine, head = biped(rig, m, chest=(0.26, 0.17, 0.24), arm_r=0.032, leg_r=0.04, hip_w=0.07, upper=0.27, fore=0.26, thigh=0.3, shin=0.3,
                              hands='claw', feet='none')
    # a long robe-like wrap over a frail body, a high ribbed collar holding up the head
    cyl(spine, 0.14, 0.45, (0, 0, 0.2), m=robe, r2=0.12, seg=14, name='wrap', axis='Z').scale = (1.0, 0.8, 1.0)
    cyl(hips, 0.13, 0.36, (0, 0, -0.18), m=robe, r2=0.2, seg=14, name='skirt', axis='Z').scale = (1.0, 0.8, 1.0)
    for k in range(5):
        a = math.radians(-70 + k * 35)
        rod(spine, (math.sin(a) * 0.1, math.cos(a) * 0.06, 0.48), (math.sin(a) * 0.16, math.cos(a) * 0.1 + 0.02, 0.7), 0.016, m=trim, r2=0.008, seg=6,
            name=f'collar_rib{k}')
    torus(spine, 0.11, 0.018, (0, 0.0, 0.5), m=trim, seg=18, seg2=5, name='collar_ring')
    # the huge cranium with the brain showing through on top, a small face below
    ball(head, 0.2, (0, 0.04, 0.24), scale=(1.0, 1.1, 1.0), m=skin, name='cranium')
    for k in range(14):
        a = k / 14 * math.tau
        rod(head, (math.cos(a) * 0.12, 0.04 + math.sin(a) * 0.13, 0.34), (math.cos(a) * 0.19, 0.04 + math.sin(a) * 0.2, 0.2), 0.008, m=vein, seg=5,
            name=f'vein{k}')
    rnd = random.Random(14)
    for k in range(22):
        d = (rnd.uniform(-1, 1), rnd.uniform(-0.6, 1), rnd.uniform(0.55, 1))
        q = E.on_ellipsoid((0, 0.04, 0.24), (0.2, 0.22, 0.2), d)
        ball(head, 0.035, tuple(q), scale=(0.7, 2.0, 0.55), m=brain, name=f'fold{k}')
    ball(head, 0.085, (0, -0.06, 0.06), scale=(0.85, 0.8, 1.05), m=skin, name='face')
    for sx in (-1, 1):
        ball(head, 0.032, (sx * 0.04, -0.115, 0.1), scale=(1.2, 0.5, 0.75), m=eye, name=f'eye{sx}')
    ball(head, 0.018, (0, -0.135, 0.15), scale=(1, 0.5, 1), m=eye, name='eye_mid')
    box(head, (0.03, 0.01, 0.006), (0, -0.13, 0.02), m=dark, bev=0.002, name='mouth')
    # a ring of stones held floating behind it by thought
    for k in range(7):
        a = k / 7 * math.tau
        box(spine, (0.06, 0.05, 0.07), (math.cos(a) * 0.42, 0.28, 0.75 + math.sin(a) * 0.42), rot=(k * 30, k * 20, k * 40), m=stone, bev=0.012,
            name=f'stone{k}')
        ball(spine, 0.018, (math.cos(a) * 0.42, 0.24, 0.75 + math.sin(a) * 0.42), m=vein, name=f'stone_glow{k}')
    rig.parts['wave'] = ring_wave(head, (0, -0.25, 0.2), 0.1, glow('psi', (0.8, 0.55, 1.0), 1.6), n=3)
    rig.parts['charge'] = orb(head, (0, -0.28, 0.2), 0.07, glow('psi_o', (0.75, 0.5, 1.0), 2.0), glow('psi_c', (1.0, 0.9, 1.0), 3.4), name='charge')
    rig.parts['fade'] = burst_cloud(head, (0, 0.04, 0.3), 0.35, [brain, vein], n=12, seed=6, name='fade', spread=(1.2, 1.2, 1.0))


def frames_alien_telepath():
    dangle = {'hipR': (-20, 0, -4), 'knR': (40, 0, 0), 'hipL': (-10, 0, 4), 'knL': (34, 0, 0)}
    stance = {**dangle, 'spine': (4, 0, 0), 'head': (-6, 0, 0), 'shR': (-30, 0, -20), 'elR': (-60, 0, 0), 'shL': (-30, 0, 20), 'elL': (-60, 0, 0)}
    walks = [add(stance, {'@root': (0, 0, 0.03 * [0, 1, 2, 1][k]), 'hipR': (6 * [1, 0, -1, 0][k], 0, 0), 'hipL': (-6 * [1, 0, -1, 0][k], 0, 0),
                          'head': (0, 0, 3 * [1, 0, -1, 0][k])}) for k in range(4)]
    focus = {**stance, 'head': (-18, 0, 0), 'spine': (-6, 0, 0), 'shR': (-70, 0, -30), 'elR': (-80, 0, 0), 'shL': (-70, 0, 30), 'elL': (-80, 0, 0),
             'show': ('charge',)}
    loose = {**stance, 'head': (8, 0, 0), 'spine': (10, 0, 0), 'shR': (-90, 0, -10), 'elR': (-10, 0, 0), 'shL': (-90, 0, 10), 'elL': (-10, 0, 0)}
    blast = {**stance, 'head': (-10, 0, 0), 'spine': (-12, 0, 0), 'shR': (-40, 0, -70), 'elR': (-20, 0, 0), 'shL': (-40, 0, 70), 'elL': (-20, 0, 0),
             'show': ('wave',)}
    pain = {**stance, 'head': (-30, 20, 0), 'spine': (-14, 0, 8), 'shR': (-20, 0, -40), 'shL': (-60, 0, 40)}
    d0 = {**stance, 'head': (-36, 0, 0), 'spine': (-16, 0, 0), 'shR': (-150, 0, -30), 'shL': (-150, 0, 30), 'show': ('fade',)}
    deaths = [d0] + death_fall(1)[1:]
    deaths[1] = add(deaths[1], {'show': ('fade',)})
    return humanoid_set(stance, walks, [focus, loose, blast], pain, deaths)


creature('alien_telepath', 'aliens', 'Telepathic creature', 'Alien minds', build_alien_telepath, frames_alien_telepath, 1.05, 1.4, pool=GREEN,
         blood='ichor', moves='fly', fly={'height': 1}, tags=['alien', 'telepath', 'psychic', 'brain', 'floating', 'caster'], packs=['scifi', 'horror'],
         radius=0.28, hit=8.4, stride=0.3, pain=0.45, keep=2,
         attacks=[shoot('fireball', [('attack0', 0.6), ('attack1', 0.16, True), ('attack1', 0.3)], lo=0, cooldown=2.0, missile='bolt'),
                  melee(0.28, 1.6, [('attack2', 0.4), ('attack2', 0.12, True), ('attack1', 0.3)], 4.0)],
         stats=st(90, 16, 1.4, 60, 24), voice={'preset': 'alien', 'pitch': 1.4},
         notes='A frail violet alien that floats with its legs hanging, carried by its own mind: a huge cranium with the glowing brain showing through, '
               'three small glowing eyes, a high gold collar holding up its head and a ring of stones floating behind it. Throws bolts of thought, and '
               'lets off a psychic ring when you come close.')


# --------------------------------------------------------------------- mutated mantis: a man-sized praying mantis gone wrong
def build_bug_mantis(rig):
    chit = mt('chitin', (0.36, 0.46, 0.18), rough=0.45)
    dark = mt('chitin_dark', (0.17, 0.22, 0.08), rough=0.55)
    wing = mt('wing', (0.3, 0.38, 0.16), rough=0.5)
    sore = mt('sore', (0.45, 0.16, 0.24), rough=0.4)
    pus = glow('pus', (0.95, 0.75, 0.2), 1.6, base=(0.6, 0.45, 0.1))
    claw = mt('claw', (0.62, 0.58, 0.4), rough=0.35)
    eye = glow('eye', (1.0, 0.35, 0.1), 2.6)
    body = rig.joint('body', rig.root, (0, 0.05, 0.42))
    ball(body, 0.1, (0, 0.0, 0.0), scale=(0.9, 1.5, 0.8), m=chit, name='thorax')
    abd = rig.joint('abd', body, (0, 0.1, 0.0), (10, 0, 0))
    ball(abd, 0.16, (0, 0.38, 0.0), scale=(0.9, 2.6, 0.75), m=chit, name='abdomen')
    for k in range(6):
        t = -0.6 + k * 0.24
        f = math.sqrt(max(0.05, 1 - t * t))
        ball(abd, 0.162 * f, (0, 0.38 + t * 0.416, 0.0), scale=(0.92, 0.1, 0.78), m=dark, name=f'abd_band{k}')
    for sx in (-1, 1):  # folded wing covers lying on the back, one torn
        w = ball(abd, 0.12, (sx * 0.05, 0.3, 0.1), scale=(0.75, 3.2 if sx < 0 else 2.2, 0.12), m=wing, name=f'wing{sx}')
        w.rotation_euler = (math.radians(-4), 0, math.radians(sx * 5))
    for k, (p, r) in enumerate((((0.1, 0.25, 0.06), 0.05), ((-0.09, 0.45, 0.04), 0.06), ((0.06, 0.62, 0.0), 0.045))):
        ball(abd, r, p, scale=(1.0, 1.0, 0.7), m=sore, name=f'sore{k}')
        ball(abd, r * 0.5, (p[0] * 1.15, p[1], p[2] + r * 0.4), m=pus, name=f'pus{k}')
    for side, sx in (('R', -1), ('L', 1)):  # four long walking legs, knees high
        for fb, y, knee, foot in (('M', -0.04, (0.3, -0.04, 0.1), (0.48, -0.16, -0.42)), ('B', 0.08, (0.32, 0.18, 0.1), (0.46, 0.46, -0.42))):
            lg = rig.joint(f'leg{fb}{side}', body, (sx * 0.06, y, -0.03))
            kn = (sx * knee[0], knee[1] - y, knee[2])
            ft = (sx * foot[0], foot[1] - y, foot[2] + 0.03)
            rod(lg, (0, 0, 0), kn, 0.026, m=chit, r2=0.02, seg=8, name=f'femur{fb}{side}')
            rod(lg, kn, ft, 0.018, m=dark, r2=0.008, seg=8, name=f'tibia{fb}{side}')
            ball(lg, 0.026, kn, m=dark, name=f'knee{fb}{side}')
    torso = rig.joint('torso', body, (0, -0.1, 0.03), (25, 0, 0))  # the long neck-like front of the thorax, raised
    cyl(torso, 0.05, 0.44, (0, 0, 0.2), m=chit, r2=0.07, seg=12, name='prothorax', axis='Z')
    for k in range(3):
        cyl(torso, 0.012, 0.07, (0, 0.05, 0.12 + k * 0.1), rot=(-50, 0, 0), m=claw, r2=0.002, seg=6, name=f'neck_spine{k}', axis='Z')
    ball(torso, 0.04, (0.04, -0.05, 0.18), m=sore, name='neck_sore')
    head = rig.joint('head', torso, (0, 0, 0.45))
    ball(head, 0.085, (0, -0.02, 0.04), scale=(1.55, 0.8, 1.0), m=chit, name='head')
    cyl(head, 0.05, 0.11, (0, -0.07, -0.04), rot=(-20, 0, 0), m=chit, r2=0.018, seg=10, name='face', axis='Z')
    for sx in (-1, 1):
        ball(head, 0.05, (sx * 0.12, -0.03, 0.07), scale=(0.9, 1.0, 1.2), m=eye, name=f'eye{sx}')
        rod(head, (sx * 0.03, -0.08, 0.1), (sx * 0.16, -0.2, 0.42), 0.006, m=dark, r2=0.003, seg=5, name=f'antenna{sx}')
        rod(head, (sx * 0.025, -0.1, -0.08), (sx * -0.005, -0.13, -0.13), 0.01, m=claw, r2=0.003, seg=6, name=f'mandible{sx}')
    for k, x in enumerate((-0.03, 0.0, 0.03)):
        ball(head, 0.012, (x, -0.07, 0.12), m=eye, name=f'ocellus{k}')
    for side, sx in (('R', -1), ('L', 1)):  # the two raptorial forelegs: a spined femur and a toothed, hooked blade
        sh = rig.joint('sh' + side, torso, (sx * 0.06, -0.04, 0.34))
        ball(sh, 0.04, (0, 0, 0), m=chit, name='coxa' + side)
        cyl(sh, 0.04, 0.4, (0, 0, -0.19), m=chit, r2=0.032, seg=10, name='femur' + side, axis='Z')
        for k in range(5):
            cyl(sh, 0.008, 0.05, (0, -0.03, -0.08 - k * 0.06), rot=(70, 0, 0), m=claw, r2=0.002, seg=5, name=f'fspine{side}{k}', axis='Z')
        el = rig.joint('el' + side, sh, (0, 0, -0.4))
        ball(el, 0.032, (0, 0, 0), m=dark, name='elbow' + side)
        prism(el, [(0.02, 0.0), (0.03, -0.32), (-0.03, -0.42), (-0.045, -0.36), (-0.025, -0.31), (-0.045, -0.26), (-0.025, -0.21), (-0.045, -0.16),
                   (-0.025, -0.11), (-0.045, -0.06), (-0.02, 0.0)], 0.024, (0, 0, 0), m=claw, name='blade' + side)
    rig.parts['slash'] = sparks(rig.joints['elR'], (0, -0.1, -0.35), 0.2, name='slash', seed=8)
    rig.parts['spray'] = burst_cloud(abd, (0, 0.4, 0.05), 0.3, [pus, sore], n=12, seed=3, name='spray', spread=(1.2, 1.6, 1.0))


def frames_bug_mantis():
    def legs(k, amt=12):
        p = {}
        for i, (fb, side) in enumerate((('M', 'R'), ('B', 'L'), ('M', 'L'), ('B', 'R'))):
            p[f'leg{fb}{side}'] = (amt * math.sin(k * math.pi / 2 + i * math.pi / 2), 0, amt * 0.6 * math.cos(k * math.pi / 2 + i * math.pi / 2))
        return p
    fold = {'shR': (-125, 0, -6), 'elR': (135, 0, 0), 'shL': (-125, 0, 6), 'elL': (135, 0, 0)}
    stance = {**fold, 'head': (-20, 0, 0)}
    walks = [add(stance, legs(k), {'torso': (0, 0, 4 * math.sin(k * math.pi / 2)), 'head': (0, 0, -6 * math.sin(k * math.pi / 2)),
                                   'abd': (2 * math.cos(k * math.pi / 2), 0, 0)}) for k in range(4)]
    raise_ = {**stance, 'torso': (-18, 0, 0), 'head': (-8, 0, 0), 'shR': (-175, 0, -24), 'elR': (60, 0, 0), 'shL': (-175, 0, 24), 'elL': (60, 0, 0)}
    strike = {**stance, 'torso': (16, 0, 0), 'head': (-30, 0, 0), 'shR': (-120, 0, -8), 'elR': (-10, 0, 0), 'shL': (-125, 0, 8), 'elL': (-10, 0, 0),
              '@body': (0, -0.12, -0.03), 'show': ('slash',)}
    pull = {**stance, 'torso': (8, 0, 0), 'shR': (-100, 0, -4), 'elR': (110, 0, 0), 'shL': (-100, 0, 4), 'elL': (110, 0, 0)}
    crouch = add(stance, {'@body': (0, 0.06, -0.1), 'torso': (10, 0, 0)}, {f'leg{fb}{s}': (0, (14 if s == 'R' else -14), 0) for fb in 'MB' for s in 'RL'})
    pain = add(stance, {'torso': (-24, 0, 10), 'head': (-10, 20, 0), 'shR': (-30, 0, -20), 'shL': (-20, 0, 20)}, legs(1, 14))
    spread = {f'leg{fb}{s}': (0, (40 if s == 'R' else -40), 0) for fb in 'MB' for s in 'RL'}
    d0 = {**stance, 'torso': (-34, 0, 0), 'head': (-20, 0, 0), 'shR': (-170, 0, -40), 'elR': (40, 0, 0), 'shL': (-160, 0, 40), 'elL': (50, 0, 0)}
    d1 = add({**stance, 'torso': (20, 0, 20), 'head': (20, 20, 0), 'shR': (-60, 0, -30), 'shL': (-40, 0, 30)}, spread,
             {'@body': (0, 0, -0.16), 'show': ('spray',)})
    limp = {'torso': (60, 0, 24), 'head': (30, 30, 0), 'shR': (-20, 0, -40), 'elR': (60, 0, 0), 'shL': (-10, 0, 40), 'elL': (40, 0, 0), 'abd': (-8, 0, 0)}
    d2 = add(limp, spread, {'@body': (0, 0, -0.3)})
    d3 = add(d2, {'show': ('pool',)})
    deaths = [add(d, {'root': (0, 0, yaw)}) for d, yaw in zip((d0, d1, d2, d3, add(d3, {'head': (6, 6, 0)})), (0, 20, 50, 65, 65))]
    return humanoid_set(stance, walks, [raise_, strike, pull, crouch], pain, deaths)


creature('bug_mantis', 'insects', 'Mutated mantis', 'Mantises', build_bug_mantis, frames_bug_mantis, 1.0, 1.55, pool=GREEN, blood='ichor',
         tags=['insect', 'mantis', 'mutant', 'blades', 'fast', 'leaper'], packs=['horror', 'survival', 'scifi'], radius=0.34, hit=8.0, stride=0.45, pain=0.3,
         keep=3, attacks=[melee(0.34, 0.65, [('attack0', 0.35), ('attack1', 0.14, True), ('attack2', 0.3)], 0.9),
                          leap([('attack3', 0.4), ('attack1', 0.3, True), ('attack2', 0.25)], lo=1.5, hi=4.5, cooldown=2.5)],
         stats=st(140, 22, 3.0, 85, 20), voice={'preset': 'insect', 'pitch': 0.7}, icon='idle_r1', extra={'pool_at': 'body', 'pool_scale': 1.2},
         notes='A praying mantis as tall as a man, sick green and gone wrong: weeping sores on its long abdomen, one wing cover torn short, burning '
               'orange eyes, and two huge toothed and hooked forelegs held folded in front of it. Strikes fast with both blades, and springs at you '
               'from a distance.')


# ===================================================================== ROUND 26: bosses: living reactor, giant tentacle creature, corrupted guardian

# --------------------------------------------------------------------- living reactor: a walking reactor that has grown alive
def build_boss_reactor(rig):
    steel = mt('steel', (0.32, 0.34, 0.36), 0.85, 0.4)
    dark = mt('steel_dark', (0.09, 0.1, 0.11), 0.8, 0.5)
    paint = mt('paint', (0.78, 0.56, 0.06), 0.2, 0.5)
    black = mt('stripe', (0.03, 0.03, 0.03), 0.2, 0.6)
    flesh = mt('flesh', (0.42, 0.3, 0.3), rough=0.45)
    core = glow('core', (0.35, 1.0, 0.5), 3.0)
    core2 = glow('core_hot', (0.85, 1.0, 0.8), 4.5)
    vein = glow('vein', (0.4, 1.0, 0.45), 1.2, base=(0.3, 0.45, 0.3))
    body = rig.joint('body', rig.root, (0, 0, 1.05))
    # the core: a glowing column inside a cage of ribs, a domed lid and a heavy base
    cyl(body, 0.3, 0.8, (0, 0, 0.45), m=core, seg=20, name='core', axis='Z')
    cyl(body, 0.14, 0.82, (0, 0, 0.45), m=core2, seg=12, name='core_heart', axis='Z')
    for k in range(10):
        a = k / 10 * math.tau
        rod(body, (math.cos(a) * 0.34, math.sin(a) * 0.34, 0.06), (math.cos(a) * 0.34, math.sin(a) * 0.34, 0.86), 0.035, m=steel, seg=8, name=f'cage{k}')
    for z in (0.3, 0.6):
        torus(body, 0.34, 0.025, (0, 0, z), m=dark, seg=28, seg2=6, name=f'cage_ring{z}')
    cyl(body, 0.52, 0.34, (0, 0, -0.1), m=dark, r2=0.4, seg=24, name='base', axis='Z')
    cyl(body, 0.53, 0.1, (0, 0, -0.06), m=paint, seg=24, name='base_band', axis='Z')
    for k in range(12):  # hazard stripes on the band
        a = k / 12 * math.tau
        box(body, (0.06, 0.02, 0.1), (math.cos(a) * 0.53, math.sin(a) * 0.53, -0.06), rot=(0, 25, math.degrees(a) + 90), m=black, bev=0.004,
            name=f'hazard{k}')
    ball(body, 0.42, (0, 0, 0.9), scale=(1.0, 1.0, 0.42), m=dark, name='lid')
    cyl(body, 0.12, 0.5, (0.1, 0.22, 1.18), m=steel, r2=0.1, seg=14, name='stack', axis='Z')
    cyl(body, 0.13, 0.05, (0.1, 0.22, 1.42), m=dark, seg=14, name='stack_rim', axis='Z')
    for k in range(6):
        a = k / 6 * math.tau
        box(body, (0.03, 0.22, 0.12), (math.cos(a) * 0.32, math.sin(a) * 0.32, 0.98), rot=(0, 0, math.degrees(a) + 90), m=steel, bev=0.006, name=f'fin{k}')
    # it has grown alive: pale flesh creeping over the cage, green veins, cables of meat into the base
    rnd = random.Random(31)
    for k in range(9):
        a = rnd.uniform(0, math.tau)
        z = rnd.uniform(0.1, 0.8)
        ball(body, rnd.uniform(0.07, 0.12), (math.cos(a) * 0.36, math.sin(a) * 0.36, z), scale=(1.0, 1.0, 1.6), m=flesh, name=f'growth{k}')
        rod(body, (math.cos(a) * 0.37, math.sin(a) * 0.37, z + 0.12), (math.cos(a + 0.4) * 0.37, math.sin(a + 0.4) * 0.37, z - 0.2), 0.012, m=vein, seg=5,
            name=f'gvein{k}')
    for k, a in enumerate((0.6, 2.2, 3.8, 5.0)):
        rod(body, (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.86), (math.cos(a) * 0.5, math.sin(a) * 0.5, 0.0), 0.04, m=flesh, r2=0.05, seg=8, name=f'meat_cable{k}')
    # four short mech legs
    for side, sx in (('R', -1), ('L', 1)):
        for fb, sy in (('F', -1), ('B', 1)):
            lg = rig.joint(f'leg{fb}{side}', body, (sx * 0.4, sy * 0.32, -0.2))
            kn = (sx * 0.34, sy * 0.28, -0.05)
            ft = (sx * 0.3, sy * 0.26, -0.8)
            box(lg, (0.2, 0.2, 0.2), (0, 0, 0), m=dark, bev=0.03, name=f'hip{fb}{side}')
            rod(lg, (0, 0, 0), kn, 0.09, m=steel, r2=0.08, seg=10, name=f'thigh{fb}{side}')
            ball(lg, 0.1, kn, m=paint, name=f'knee{fb}{side}')
            rod(lg, kn, ft, 0.08, m=dark, r2=0.07, seg=10, name=f'shin{fb}{side}')
            box(lg, (0.3, 0.36, 0.1), (ft[0], ft[1], ft[2] - 0.02), m=steel, bev=0.03, name=f'foot{fb}{side}')
            rod(lg, (sx * 0.08, sy * 0.06, -0.05), (ft[0] - sx * 0.08, ft[1], ft[2] + 0.1), 0.025, m=black, seg=6, name=f'piston{fb}{side}')
    # two vent cannons on the shoulders
    for side, sx in (('R', -1), ('L', 1)):
        g = rig.joint('gun' + side, body, (sx * 0.56, -0.05, 0.5))
        box(g, (0.18, 0.3, 0.22), (0, 0.05, 0), m=dark, bev=0.03, name='gun_mount' + side)
        cyl(g, 0.11, 0.6, (0, -0.28, 0), m=steel, r2=0.09, seg=16, name='gun_barrel' + side, axis='Y')
        torus(g, 0.085, 0.02, (0, -0.58, 0), rot=(90, 0, 0), m=core, seg=16, seg2=5, name='gun_glow' + side)
        cyl(g, 0.07, 0.03, (0, -0.58, 0), m=core2, seg=14, name='gun_mouth' + side, axis='Y')
        rod(g, (0, 0.1, -0.1), (-sx * 0.2, 0.15, -0.5), 0.03, m=flesh, r2=0.04, seg=6, name='gun_cable' + side)
        rig.parts['flash' + side] = orb(g, (0, -0.7, 0), 0.12, core, core2, name='flash' + side)
    rig.parts['quake'] = burst_cloud(rig.root, (0, -0.8, 0.06), 0.35, [mt('dust', (0.34, 0.32, 0.28), rough=1.0)], n=12, seed=5, name='quake',
                                     spread=(1.8, 0.8, 0.3))
    rig.parts['pulse'] = ring_wave(rig.root, (0, 0, 0.08), 0.7, glow('pulse', (0.4, 1.0, 0.5), 1.8), n=3)
    rig.parts['pulse'].rotation_euler = (math.radians(-90), 0, 0)
    rig.parts['flare'] = orb(body, (0, 0, 0.45), 0.5, core, core2, name='flare')
    rig.parts['meltdown'] = fire_burst(body, (0, 0, 0.5), 1.0, name='meltdown', seed=9)
    rig.parts['smoke'] = burst_cloud(body, (0, 0, 1.1), 0.45, [mt('smoke', (0.12, 0.13, 0.12), rough=1.0), mt('smoke2', (0.25, 0.27, 0.24), rough=1.0)],
                                     n=14, seed=7, name='smoke', spread=(1.3, 1.3, 1.6))


def frames_boss_reactor():
    def legs(k, amt=10):
        p = {}
        for i, (fb, side) in enumerate((('F', 'R'), ('B', 'L'), ('F', 'L'), ('B', 'R'))):
            p[f'leg{fb}{side}'] = (amt * math.sin(k * math.pi / 2 + i * math.pi / 2), 0, 0)
        return p
    stance = {'gunR': (-4, 0, 0), 'gunL': (-4, 0, 0)}
    walks = [add(stance, legs(k), {'body': (0, 3 * math.sin(k * math.pi / 2), 0), '@body': (0, 0, -0.03 * abs(math.cos(k * math.pi / 2)))})
             for k in range(4)]
    aim = add(stance, {'gunR': (-6, 0, 6), 'gunL': (-6, 0, -6), 'body': (4, 0, 0)})
    shot = add(aim, {'gunR': (4, 0, 0), 'gunL': (4, 0, 0), '@body': (0, 0.04, 0), 'show': ('flashR', 'flashL')})
    rear = add(stance, {'body': (-12, 0, 0), 'legFR': (-40, 0, 0), 'legFL': (-40, 0, 0), '@body': (0, 0.06, 0.08), 'gunR': (-20, 0, 0), 'gunL': (-20, 0, 0)})
    stomp = add(stance, {'body': (8, 0, 0), 'legFR': (10, 0, 0), 'legFL': (10, 0, 0), '@body': (0, -0.1, -0.06), 'show': ('quake',)})
    crouch = add(stance, {'@body': (0, 0, -0.16), 'gunR': (30, 0, 0), 'gunL': (30, 0, 0)},
                 {f'leg{fb}{s}': (0, (16 if s == 'R' else -16), 0) for fb in 'FB' for s in 'RL'})
    vent = add(stance, {'@body': (0, 0, 0.06), 'gunR': (-40, 0, 10), 'gunL': (-40, 0, -10), 'show': ('pulse',)})
    pain = add(stance, {'body': (-6, 0, 6), 'gunR': (-30, 0, 10), 'gunL': (20, 0, -10)}, legs(1, 12))
    spread = {f'leg{fb}{s}': (0, (40 if s == 'R' else -40), 0) for fb in 'FB' for s in 'RL'}
    d0 = add(stance, {'body': (-6, 6, 0), 'gunR': (-40, 0, 20), 'gunL': (-30, 0, -20), 'show': ('flare',)})
    d1 = add(stance, {'body': (4, -8, 0), 'gunR': (30, 0, 20), 'gunL': (20, 0, -20), 'show': ('meltdown', 'flare')})
    d2 = add(spread, {'body': (8, 0, 10), '@body': (0, 0, -0.38), 'gunR': (50, 0, 0), 'gunL': (40, 0, 0), 'show': ('meltdown', 'smoke')})
    d3 = add(spread, {'body': (10, 0, 12), '@body': (0, 0, -0.5), 'gunR': (60, 0, 0), 'gunL': (50, 0, 0), 'show': ('smoke', 'pool')})
    return humanoid_set(stance, walks, [aim, shot, rear, stomp, crouch, vent], pain, [d0, d1, d2, d3, add(d3, {'show': ()})])


creature('boss_reactor', 'bosses', 'Living reactor', 'Machine bosses', build_boss_reactor, frames_boss_reactor, 2.5, 3.2, tiles=2, pool=OIL, blood='oil',
         tags=['boss', 'reactor', 'machine', 'radiation', 'flesh', 'walker'], packs=['scifi', 'military', 'horror'], radius=0.95, hit=20.0, stride=0.7,
         pain=0.04, boss=True, keep=6,
         attacks=[shoot('volley', [('attack0', 0.6), ('attack1', 0.14, True), ('attack0', 0.25), ('attack1', 0.14, True), ('attack0', 0.25),
                                   ('attack1', 0.14, True), ('attack0', 0.4)], lo=2.5, cooldown=3.4, missile='bolt'),
                  melee(0.95, 1.1, [('attack2', 0.55), ('attack3', 0.18, True), ('attack3', 0.4)], 1.8),
                  melee(0.95, 2.4, [('attack4', 0.7), ('attack5', 0.2, True), ('attack5', 0.5)], 5.0)],
         stats=st(3000, 32, 0.8, 70, 30), voice={'preset': 'mech', 'pitch': 0.5}, icon='idle_r1', extra={'pool_at': 'body', 'pool_scale': 2.6},
         notes='A reactor that got up and walked: a column of green fire in a steel cage on four short legs, hazard stripes round its base, a smoking '
               'stack, two vent cannons on its shoulders, and pale flesh growing over the metal with veins glowing the same green. Fires volleys of '
               'green bolts, stamps anything close, and crouches to let off a ring of radiation. When it dies the core flares and melts down.')


# --------------------------------------------------------------------- giant tentacle creature: rooted in a black pool, a beaked crown and six great arms
def build_boss_tentacle(rig):
    hide = mt('hide', (0.2, 0.24, 0.22), rough=0.5)
    belly = mt('belly', (0.5, 0.44, 0.36), rough=0.5)
    dark = mt('hide_dark', (0.07, 0.09, 0.08), rough=0.6)
    sucker = mt('sucker', (0.62, 0.5, 0.42), rough=0.45)
    beak = mt('beak', (0.12, 0.1, 0.08), 0.1, 0.3)
    throat = glow('throat', (1.0, 0.55, 0.15), 2.4)
    eye = glow('eye', (1.0, 0.85, 0.3), 3.0)
    bog = mt('bog', (0.03, 0.035, 0.03), 0.1, 0.12)
    barn = mt('barnacle', (0.55, 0.53, 0.46), rough=0.8)
    # the black pool it rises from
    cyl(rig.root, 1.1, 0.04, (0, 0, 0.02), m=bog, seg=32, name='bog', axis='Z')
    for k, r in enumerate((0.7, 0.95)):
        torus(rig.root, r, 0.02, (0, 0, 0.045), m=dark, seg=32, seg2=5, name=f'ripple{k}')
    body = rig.joint('body', rig.root, (0, 0, 0.04))
    upper = rig.joint('upper', body, (0, 0, 0.75))
    cyl(body, 0.5, 0.8, (0, 0, 0.4), m=hide, r2=0.43, seg=20, name='column', axis='Z')
    cyl(upper, 0.43, 0.76, (0, 0, 0.36), m=hide, r2=0.36, seg=20, name='column_top', axis='Z')
    ball(body, 0.4, (0, -0.12, 0.42), scale=(1.0, 0.75, 1.0), m=belly, name='underside')
    ball(upper, 0.34, (0, -0.1, 0.3), scale=(1.0, 0.75, 1.1), m=belly, name='underside_top')
    for k in range(5):
        torus(body if k < 2 else upper, 0.47 - k * 0.025, 0.035, (0, 0, 0.25 + k * 0.26 - (0 if k < 2 else 0.75)), m=dark, seg=24, seg2=6, name=f'band{k}')
    rnd = random.Random(17)
    for k in range(14):
        a = rnd.uniform(0, math.tau)
        z = rnd.uniform(0.1, 1.3)
        rr = 0.5 - 0.1 * z
        ball(body if z < 0.75 else upper, rnd.uniform(0.04, 0.07), (math.cos(a) * rr, math.sin(a) * rr, z if z < 0.75 else z - 0.75), scale=(1, 1, 0.7),
             m=barn, name=f'barnacle{k}')
    head = rig.joint('head', upper, (0, 0, 0.7))
    ball(head, 0.42, (0, 0, 0.12), scale=(1.0, 1.0, 0.75), m=hide, name='crown')
    ball(head, 0.24, (0, -0.32, 0.12), scale=(1.0, 0.5, 1.0), m=throat, name='throat')
    for k in range(4):  # a four-part beak around the mouth
        a = k / 4 * math.tau + math.pi / 4
        j = rig.joint(f'beak{k}', head, (math.cos(a) * 0.16, -0.32, 0.12 + math.sin(a) * 0.16), (0, 0, 0))
        rod(j, (0, 0, 0), (math.cos(a) * 0.08, -0.32, math.sin(a) * 0.08), 0.09, m=beak, r2=0.01, seg=10, name=f'beak_plate{k}')
    for k in range(10):  # a ring of small eyes round the crown
        a = math.radians(-160 + k * 35.5)
        ball(head, 0.035, (math.sin(a) * 0.4, -math.cos(a) * 0.4, 0.22), m=eye, name=f'eye{k}')
    for k in range(10):  # a fringe of feelers on top
        a = k / 10 * math.tau
        rod(head, (math.cos(a) * 0.25, math.sin(a) * 0.25, 0.38), (math.cos(a) * 0.4, math.sin(a) * 0.4, 0.62), 0.03, m=dark, r2=0.006, seg=6,
            name=f'feeler{k}')
    # six great tentacles: two raised in front, four lying out across the floor
    T = [(40, 34, 0.55), (40, -34, 0.55), (100, 85, 0.3), (100, -85, 0.3), (100, 145, 0.25), (100, -145, 0.25)]
    for i, (tilt, turn, z) in enumerate(T):
        a = math.radians(turn)
        tentacle(rig, body, f't{i}_', (math.sin(a) * 0.4, -math.cos(a) * 0.4, z), (tilt, 0, turn), 6, 2.0 if i < 2 else 1.45, 0.15, 0.03, hide,
                 tip_m=dark, suckers=sucker)
    rig.parts['charge'] = orb(head, (0, -0.55, 0.12), 0.14, throat, glow('throat_c', (1.0, 0.9, 0.6), 3.6), name='charge')
    rig.parts['splash'] = burst_cloud(rig.root, (0, -1.8, 0.1), 0.4, [bog, dark], n=14, seed=4, name='splash', spread=(1.6, 1.0, 0.8))
    rig.parts['wave'] = ring_wave(rig.root, (0, 0, 0.08), 1.0, glow('wave', (1.0, 0.6, 0.2), 1.6), n=3)
    rig.parts['wave'].rotation_euler = (math.radians(-90), 0, 0)
    rig.parts['wave'].scale = (1, 0.3, 1)  # the rings spread on the floor, not stacked up the column
    rig.parts['burst'] = burst_cloud(head, (0, 0, 0.2), 0.6, [hide, belly, glow('ichor', (1.0, 0.6, 0.2), 1.2)], n=18, seed=6, name='burst',
                                     spread=(1.2, 1.2, 1.0))


def frames_boss_tentacle():
    def tc(i, bend, twist=0.0, start=0):
        return curl(f't{i}_', 6, bend, twist, start)

    def lying(k=0):
        return add(*[add(tc(i, 2 * math.sin(k * math.pi / 2 + i), 4 * math.cos(k * math.pi / 2 + i)), tc(i, -14, 0, 4)) for i in range(2, 6)])
    raised = add(tc(0, 10, 0, 1), tc(1, 10, 0, 1))
    stance = add(raised, lying(), {'head': (6, 0, 0)})
    walks = [add(raised, lying(k), tc(0, 4 * math.sin(k * math.pi / 2), 0, 2), tc(1, -4 * math.sin(k * math.pi / 2), 0, 2),
                 {'head': (6, 0, 5 * math.sin(k * math.pi / 2)), 'upper': (2 * math.cos(k * math.pi / 2), 0, 2 * math.sin(k * math.pi / 2))}) for k in range(4)]
    lift = add(lying(), tc(0, -22, 0, 0), tc(1, -22, 0, 0), {'head': (-10, 0, 0), 'upper': (-6, 0, 0)})
    slam = add(lying(), tc(0, 18, 0, 0), tc(1, 18, 0, 0), {'head': (14, 0, 0), 'upper': (8, 0, 0), 'show': ('splash',)})
    rear = add(raised, lying(), {'head': (-24, 0, 0), 'upper': (-6, 0, 0), 'show': ('charge',)})
    spit = add(raised, lying(), {'head': (14, 0, 0), 'upper': (4, 0, 0)})
    heave = add(tc(0, -20), tc(1, -20), *[tc(i, -12) for i in range(2, 6)], {'head': (-16, 0, 0), 'upper': (-6, 0, 0)})
    crash = add(tc(0, 16), tc(1, 16), lying(2), {'head': (16, 0, 0), 'upper': (8, 0, 0), 'show': ('wave', 'splash')})
    pain = add(raised, lying(1), {'head': (-18, 14, 0), 'upper': (-8, 0, 6)}, tc(0, -12, 0, 2))
    d0 = add(tc(0, -24), tc(1, -24), *[tc(i, -10) for i in range(2, 6)], {'head': (-34, 0, 0), 'upper': (-10, 0, 0)})
    d1 = add(tc(0, -6, 8), tc(1, -6, -8), lying(1), {'head': (10, 20, 0), 'upper': (14, 0, 6), 'show': ('burst',)})
    flop = add(tc(0, 10, 0, 1), tc(1, 10, 0, 1), *[tc(i, 0, 3) for i in range(2, 6)])
    d2 = add(flop, {'upper': (50, 0, 10), 'head': (30, 0, 0), 'show': ('burst',)})
    d3 = add(flop, {'upper': (80, 0, 12), 'head': (40, 10, 0), 'show': ('pool',)})
    return humanoid_set(stance, walks, [lift, slam, rear, spit, heave, crash], pain, [d0, d1, d2, d3, add(d3, {'head': (6, 6, 0)})])


creature('boss_tentacle', 'bosses', 'Giant tentacle creature', 'Deep bosses', build_boss_tentacle, frames_boss_tentacle, 2.5, 4.9, tiles=3, pool=GREEN,
         blood='ichor', moves='static', tags=['boss', 'tentacles', 'eldritch', 'deep', 'beak', 'rooted'], packs=['horror', 'fantasy', 'ancient'], radius=1.1,
         hit=20.0, stride=0.9, pain=0.04, boss=True, keep=6,
         attacks=[melee(1.1, 2.4, [('attack0', 0.6), ('attack1', 0.2, True), ('attack1', 0.4)], 1.6),
                  shoot('fireball', [('attack2', 0.55), ('attack3', 0.15, True), ('attack2', 0.2), ('attack3', 0.15, True), ('attack3', 0.3)], lo=2.5,
                        cooldown=3.2, missile='fire'),
                  melee(1.1, 3.0, [('attack4', 0.7), ('attack5', 0.2, True), ('attack5', 0.5)], 5.5)],
         stats=st(3200, 30, 0.0, 80, 30), voice={'preset': 'eldritch', 'pitch': 0.5}, icon='idle_r1', extra={'pool_at': 'head', 'pool_scale': 2.8},
         notes='A huge thing rooted in a black pool: a barnacled column of grey-green hide crowned with a four-part beak, a burning throat and a ring of '
               'small yellow eyes, and six great tentacles, two raised and four lying out across the floor. It cannot move, but it slams its raised '
               'arms down at long reach, spits burning bile, and heaves all six arms up to send a wave across the floor. Bursts and topples when killed.')


# --------------------------------------------------------------------- corrupted guardian: an ancient stone and gold temple guardian taken over by a dark growth
def build_boss_corrupted_guardian(rig):
    stone = mt('stone', (0.56, 0.53, 0.47), rough=0.85)
    stone_d = mt('stone_dark', (0.34, 0.32, 0.29), rough=0.9)
    gold = mt('gold', (0.78, 0.6, 0.24), 0.9, 0.3)
    rot_m = mt('corruption', (0.1, 0.03, 0.12), rough=0.4)
    crack = glow('crack', (0.8, 0.3, 1.0), 2.6)
    m = skin_set(stone, stone_d, cloth=stone, cloth2=stone_d, feet=stone_d, hand=stone)
    hips, spine, head = biped(rig, m, chest=(0.48, 0.27, 0.34), arm_r=0.078, leg_r=0.1, hip_w=0.11, upper=0.32, fore=0.3, hands='box', feet='box')
    # armour carved in stone with gold edges
    box(spine, (0.5, 0.26, 0.34), (0, -0.02, 0.4), m=stone, bev=0.05, name='breastplate')
    box(spine, (0.52, 0.04, 0.04), (0, -0.15, 0.57), m=gold, bev=0.01, name='plate_edge')
    for k in range(3):
        box(spine, (0.4 - k * 0.05, 0.03, 0.03), (0, -0.15, 0.42 - k * 0.1), m=gold, bev=0.008, name=f'plate_line{k}')
    cyl(hips, 0.24, 0.36, (0, 0, -0.14), m=stone_d, r2=0.2, seg=16, name='kilt', axis='Z').scale = (1.0, 0.8, 1.0)
    torus(hips, 0.235, 0.02, (0, 0, -0.3), m=gold, seg=20, seg2=5, name='kilt_rim').scale = (1.0, 0.8, 1.0)
    ball(rig.joints['shR'], 0.13, (0, 0, 0.03), scale=(1.2, 1.1, 0.8), m=stone, name='pauldronR')
    torus(rig.joints['shR'], 0.11, 0.015, (0, 0, -0.02), m=gold, seg=18, seg2=5, name='pauldron_rimR')
    # the face: a calm stone mask, the eyes cracked open on violet light
    ball(head, 0.12, (0, 0, 0.1), scale=(0.95, 1.0, 1.15), m=stone, name='helm')
    box(head, (0.16, 0.04, 0.18), (0, -0.105, 0.09), m=stone, bev=0.03, name='mask')
    for sx in (-1, 1):
        box(head, (0.035, 0.01, 0.012), (sx * 0.035, -0.128, 0.12), m=crack, bev=0.003, name=f'eye{sx}')
    box(head, (0.012, 0.008, 0.12), (0.02, -0.128, 0.08), rot=(0, 12, 0), m=crack, bev=0.002, name='face_crack')
    cyl(head, 0.05, 0.18, (0, 0.02, 0.27), m=gold, r2=0.01, seg=10, name='helm_crest', axis='Z')
    for k in range(13):  # a gold halo behind the head, broken on one side
        if k in (8, 9, 10):
            continue
        a = k / 13 * math.tau
        box(head, (0.07, 0.025, 0.025), (math.cos(a) * 0.26, 0.12, 0.12 + math.sin(a) * 0.26), rot=(0, -math.degrees(a) + 90, 0), m=gold, bev=0.006,
            name=f'halo{k}')
    # the corruption: a black-violet growth over the left side, glowing cracks, the left arm become a mass of tendrils
    rnd = random.Random(23)
    for k in range(10):
        p = (rnd.uniform(0.0, 0.24), rnd.uniform(-0.14, 0.12), rnd.uniform(0.2, 0.62))
        ball(spine, rnd.uniform(0.05, 0.1), p, scale=(1.0, 0.8, 1.2), m=rot_m, name=f'growth{k}')
    for k in range(5):
        a_ = (rnd.uniform(-0.18, 0.1), -0.155, rnd.uniform(0.25, 0.55))
        rod(spine, a_, (a_[0] + rnd.uniform(-0.1, 0.1), -0.155, a_[2] + rnd.uniform(-0.12, 0.12)), 0.008, m=crack, seg=5, name=f'crack{k}')
    ball(rig.joints['shL'], 0.15, (0, 0, 0.0), scale=(1.2, 1.1, 1.0), m=rot_m, name='rot_shoulder')
    for k in range(3):
        ball(rig.joints['shL'], 0.07, (0.04 * (k - 1), -0.04, -0.12 - 0.08 * k), m=rot_m, name=f'rot_arm{k}')
    hl = rig.joints['handL']
    for k in range(4):
        a = math.radians(-50 + k * 33)
        tentacle(rig, hl, f'tl{k}_', (math.sin(a) * 0.04, 0, -0.02), (math.degrees(a) * 0.4 + 170, 0, k * 20 - 30), 4, 0.5, 0.035, 0.008, rot_m,
                 tip_m=crack)
    # the great stone sword, cracked through
    w = held(rig, 'R', rot=(-10, 0, 0))
    box(w, (0.05, 0.2, 0.05), (0, 0.0, 0), m=gold, bev=0.01, name='grip')
    box(w, (0.34, 0.06, 0.07), (0, -0.12, 0), m=gold, bev=0.015, name='guard')
    prism(w, [(-0.14, -0.07), (-1.1, -0.06), (-1.22, 0.0), (-1.1, 0.06), (-0.14, 0.07)], 0.04, m=stone, bev=0.006, name='blade')
    rod(w, (0, -0.5, -0.01), (0, -0.8, 0.02), 0.009, m=crack, seg=5, name='blade_crack')
    rig.parts['charge'] = orb(hl, (0, -0.06, -0.3), 0.09, crack, glow('void', (1.0, 0.8, 1.0), 3.4), name='charge')
    rig.parts['quake'] = ring_wave(rig.root, (0, -0.9, 0.05), 0.4, glow('quake', (0.8, 0.3, 1.0), 1.6), n=3)
    rig.parts['quake'].rotation_euler = (math.radians(-90), 0, 0)
    rig.parts['rubble'] = burst_cloud(spine, (0, 0, 0.2), 0.5, [stone, stone_d, gold], n=18, seed=4, name='rubble', spread=(1.3, 1.1, 1.3))
    rig.parts['release'] = burst_cloud(spine, (0, -0.1, 0.5), 0.45, [rot_m, crack], n=14, seed=8, name='release', spread=(1.2, 1.2, 1.6))


def frames_boss_corrupted_guardian():
    stance = {'spine': (6, 0, 0), 'head': (-4, 0, 0), 'shR': (-24, 0, -10), 'elR': (-40, 0, 0), 'wpn': (-20, 0, 0), 'shL': (-10, 0, 24), 'elL': (-20, 0, 0),
              'hipR': (-4, 0, -6), 'hipL': (-2, 0, 6), 'knR': (6, 0, 0), 'knL': (6, 0, 0), **curl('tl1_', 4, 12), **curl('tl2_', 4, -10)}
    wind = {'shR': (-130, 0, -30), 'elR': (-50, 0, 0), 'spine': (-10, 20, 0), 'wpn': (10, 0, 0)}
    strike = {'shR': (-60, 0, 30), 'elR': (0, 0, 0), 'spine': (18, -20, 0), 'wpn': (20, 0, 0)}
    follow = {'shR': (-10, 0, 20), 'elR': (-10, 0, 0), 'spine': (14, -12, 0)}
    cast0 = {'shL': (-130, 0, 20), 'elL': (-30, 0, 0), 'spine': (-8, -10, 0), 'head': (-10, 0, 0), 'show': ('charge',), **curl('tl0_', 4, -20),
             **curl('tl3_', 4, 20)}
    cast1 = {'shL': (-80, 0, 0), 'elL': (0, 0, 0), 'spine': (10, 10, 0)}
    over = {'shR': (-170, 0, -10), 'elR': (-60, 0, 0), 'shL': (-150, 0, 10), 'elL': (-40, 0, 0), 'spine': (-18, 0, 0), 'head': (-14, 0, 0),
            'knR': (20, 0, 0), 'knL': (20, 0, 0), '@root': (0, 0, -0.04)}
    smash = {'shR': (-70, 0, 0), 'elR': (0, 0, 0), 'wpn': (30, 0, 0), 'shL': (-60, 0, 0), 'spine': (30, 0, 0), 'head': (10, 0, 0),
             'hipR': (-40, 0, 0), 'knR': (60, 0, 0), 'hipL': (20, 0, 0), 'knL': (20, 0, 0), '@root': (0, -0.12, -0.12), 'show': ('quake',)}
    deaths = death_kneel(extra={'wpn': (40, 0, 0)}, pool=False)
    for k, sh in enumerate((('release',), ('release', 'rubble'), ('rubble',), (), ())):
        deaths[k] = {**deaths[k], 'show': sh}
    return brawler(stance, wind, strike, follow, extra=(add(stance, cast0), add(stance, cast1), add(stance, over), add(stance, smash)),
                   walk_kw=dict(swing=16, knee=26, arm=10), keep=('shR', 'elR', 'wpn', 'shL', 'elL'),
                   pain=add(stance, {'spine': (-16, 0, 0), 'head': (-20, 14, 0), 'shL': (10, 0, 30)}), deaths=deaths)


creature('boss_corrupted_guardian', 'bosses', 'Corrupted guardian', 'Fallen guardians', build_boss_corrupted_guardian, frames_boss_corrupted_guardian, 2.6,
         4.2, tiles=2, pool=None, blood='none', tags=['boss', 'guardian', 'statue', 'stone', 'corrupted', 'sword', 'halo'],
         packs=['fantasy', 'ancient', 'horror'], radius=0.8, hit=20.8, stride=0.8, pain=0.04, boss=True, keep=6,
         attacks=[melee(0.8, 1.4, [('attack0', 0.6), ('attack1', 0.18, True), ('attack2', 0.4)], 1.4),
                  shoot('fireball', [('attack3', 0.55), ('attack4', 0.16, True), ('attack4', 0.3)], lo=2.5, cooldown=2.8, missile='bolt'),
                  leap([('attack5', 0.6), ('attack6', 0.5, True), ('attack6', 0.4)], lo=3.0, hi=7.0, cooldown=5.0)],
         stats=st(2800, 34, 1.2, 75, 30), voice={'preset': 'golem', 'pitch': 0.6}, icon='idle_r1', extra={'pool_scale': 2.4},
         notes='A towering temple guardian of stone and gold, its halo broken, its calm face cracked open on violet light. A black-violet growth has '
               'taken its left side and turned that arm into a mass of tendrils. Cuts with a great stone sword, throws bolts of corruption, and leaps '
               'to smash the ground. When it falls the corruption bursts out of it and it crumbles to rubble.')


# ===================================================================== ROUND 27: wyvern, insectoid hunter, giant insect boss

# --------------------------------------------------------------------- wyvern: two legs, bat wings, a long neck and a stinging tail
def build_fantasy_wyvern(rig):
    scale = mt('scale', (0.3, 0.15, 0.07), rough=0.5)
    belly = mt('belly', (0.62, 0.52, 0.34), rough=0.55)
    dark = mt('scale_dark', (0.1, 0.05, 0.03), rough=0.55)
    mem = mt('membrane', (0.36, 0.13, 0.06), rough=0.6)
    horn = mt('horn', (0.6, 0.54, 0.42), rough=0.45)
    venom = glow('venom', (0.55, 1.0, 0.2), 2.2)
    eye = glow('eye', (1.0, 0.8, 0.15), 2.6)
    body = rig.joint('body', rig.root, (0, 0.05, 0.75))
    ball(body, 0.2, (0, 0, 0), scale=(0.95, 1.6, 0.9), m=scale, name='torso')
    ball(body, 0.17, (0, -0.02, -0.06), scale=(0.85, 1.45, 0.75), m=belly, name='belly_plate')
    spikes(body, horn, [(0, -0.2 + k * 0.1, 0.17) for k in range(5)], r=0.02, h=0.08, tilt=(-40, 0, 0), name='ridge')
    neck = rig.joint('neck', body, (0, -0.26, 0.06))
    hp = Vector((0, -0.26, 0.28))
    for k in range(4):
        t = (k + 0.5) / 4
        ball(neck, 0.075 * (1.1 - t * 0.35), tuple(hp * t), m=scale, name=f'neckseg{k}')
        cyl(neck, 0.012, 0.06, tuple(hp * t + Vector((0, 0.02, 0.06))), rot=(-30, 0, 0), m=horn, r2=0.002, seg=6, name=f'neckspike{k}', axis='Z')
    head = rig.joint('head', neck, tuple(hp))
    ball(head, 0.085, (0, -0.02, 0.02), scale=(0.85, 1.2, 0.8), m=scale, name='skull')
    box(head, (0.09, 0.17, 0.06), (0, -0.15, 0.0), m=scale, bev=0.02, name='snout')
    jaw = rig.joint('jaw', head, (0, -0.04, -0.035))
    box(jaw, (0.08, 0.18, 0.03), (0, -0.1, -0.01), m=belly, bev=0.01, name='jaw')
    for sx in (-1, 1):
        ball(head, 0.015, (sx * 0.05, -0.08, 0.05), m=eye, name=f'eye{sx}')
        rod(head, (sx * 0.04, 0.02, 0.06), (sx * 0.08, 0.18, 0.12), 0.02, m=horn, r2=0.003, seg=8, name=f'horn{sx}')
        rod(head, (sx * 0.06, 0.0, 0.0), (sx * 0.13, 0.08, 0.04), 0.012, m=horn, r2=0.002, seg=6, name=f'frill{sx}')
        for k in range(3):
            cyl(jaw, 0.005, 0.026, (sx * 0.032, -0.06 - k * 0.04, 0.012), m=horn, r2=0.001, seg=5, name=f'tooth{sx}{k}', axis='Z')
    tail = tentacle(rig, body, 'tail', (0, 0.3, 0.0), (-95, 0, 0), 7, 1.15, 0.09, 0.02, scale)
    cyl(tail, 0.03, 0.16, (0, 0, 0.22), m=horn, r2=0.003, seg=8, name='stinger', axis='Z')
    ball(tail, 0.035, (0, 0, 0.18), scale=(1, 1, 1.2), m=dark, name='venom_sac')
    ball(tail, 0.014, (0, -0.02, 0.29), m=venom, name='venom_tip')
    for side, sx in (('R', -1), ('L', 1)):  # two strong hind legs with three-toed claws
        lg = rig.joint('leg' + side, body, (sx * 0.12, 0.12, -0.08))
        kn, an = (sx * 0.05, -0.12, -0.2), (sx * 0.05, 0.02, -0.4)
        rod(lg, (0, 0, 0), kn, 0.06, m=scale, r2=0.045, seg=10, name='thigh' + side)
        rod(lg, kn, an, 0.035, m=dark, r2=0.03, seg=8, name='shin' + side)
        for k in (-1, 0, 1):
            rod(lg, an, (an[0] + k * 0.05, an[1] - 0.1, an[2] - 0.03), 0.014, m=horn, r2=0.003, seg=6, name=f'toe{side}{k}')
        wing(rig, body, side, (0.15, -0.08, 0.12), 1.5, 0.66, mem, horn, 'bat')
    rig.parts['charge'] = orb(jaw, (0, -0.24, 0.0), 0.06, venom, glow('venom_c', (0.9, 1.0, 0.6), 3.2), name='charge')
    rig.parts['drip'] = sparks(tail, (0, -0.04, 0.32), 0.12, name='drip', seed=6)


def frames_fantasy_wyvern():
    hover = {'neck': (-12, 0, 0), 'head': (22, 0, 0), 'jaw': (8, 0, 0), 'legR': (40, 0, 0), 'legL': (46, 0, 0), **curl('tail', 7, 5)}
    bite0 = add(hover, flap(0, up=60), {'neck': (-30, 0, 0), 'head': (-10, 0, 0), 'jaw': (32, 0, 0)})
    bite1 = add(hover, flap(2), {'neck': (24, 0, 0), 'head': (28, 0, 0), 'jaw': (-4, 0, 0), '@root': (0, -0.15, -0.05)})
    sting0 = add(hover, flap(1), {**curl('tail', 7, 22), 'body': (-12, 0, 0), 'neck': (10, 0, 0), 'legR': (-20, 0, 0), 'legL': (-16, 0, 0)})
    sting1 = add(hover, flap(2), {**curl('tail', 7, 30), 'body': (8, 0, 0), '@root': (0, -0.08, 0), 'show': ('drip',)})
    spit0 = add(hover, flap(0, up=55), {'neck': (-34, 0, 0), 'head': (-20, 0, 0), 'jaw': (24, 0, 0), 'show': ('charge',)})
    spit1 = add(hover, flap(2), {'neck': (10, 0, 0), 'head': (20, 0, 0), 'jaw': (40, 0, 0)})
    pain = add(hover, flap(0, up=75), {'neck': (-40, 0, 0), 'jaw': (40, 0, 0), 'body': (-8, 0, 0)})
    d0 = add(hover, flap(0, up=85), {'neck': (-44, 0, 0), 'head': (-30, 0, 0), 'jaw': (45, 0, 0), 'body': (-10, 0, 0)})
    d1 = add(hover, {'wingL': (0, -60, 20), 'wingR': (0, 60, -20), 'body': (20, 30, 0), 'neck': (20, 0, 20), 'jaw': (40, 0, 0), '@root': (0, 0, -0.3)})
    down = {'@root': (0, 0, -0.55), 'body': (4, 12, 0), 'wingL': (0, 8, 10), 'wingR': (0, -14, -10), 'wingtipL': (0, -30, 0), 'wingtipR': (0, 40, 0),
            'neck': (40, 0, 30), 'head': (30, 10, 0), 'jaw': (30, 0, 0), 'legR': (-70, 0, -30), 'legL': (-50, 0, 30), **curl('tail', 7, -2, 6)}
    d3 = add(down, {'show': ('pool',)})
    return fly_frames({}, hover, [bite0, bite1, sting0, sting1, spit0, spit1], pain, [d0, d1, down, d3, add(d3, {'head': (6, 6, 0)})],
                      flap_kw=dict(up=55, down=-35, tip=(20, -20)), extra=lambda k: curl('tail', 7, 0, 6 * [1, 0, -1, 0][k]))


creature('fantasy_wyvern', 'fantasy', 'Wyvern', 'Dragons', build_fantasy_wyvern, frames_fantasy_wyvern, 1.0, 3.55, tiles=2, moves='fly', fly={'height': 4},
         tags=['wyvern', 'dragon', 'flying', 'wings', 'stinger', 'venom'], packs=['fantasy', 'ancient'], radius=0.5, hit=8.0, stride=0.5, pain=0.25, keep=3,
         attacks=[melee(0.5, 0.5, [('attack0', 0.35), ('attack1', 0.14, True), ('attack0', 0.2)], 1.0),
                  melee(0.5, 0.9, [('attack2', 0.45), ('attack3', 0.16, True), ('attack2', 0.25)], 2.2),
                  shoot('fireball', [('attack4', 0.5), ('attack5', 0.14, True), ('attack5', 0.25)], lo=2.0, cooldown=3.0, missile='bolt')],
         stats=st(260, 22, 3.0, 75, 26), voice={'preset': 'dragon', 'pitch': 1.4}, icon='idle_r1', extra={'pool_at': 'body', 'pool_scale': 1.4},
         notes='A rust-brown wyvern: bat wings for arms, two strong clawed legs, a long spiked neck, swept horns, and a long tail ending in a stinger '
               'swollen with green venom. Bites, stabs over its back with the stinger, and spits venom.')


# --------------------------------------------------------------------- insectoid hunter: a four-armed insect warrior with a bone spear
def build_bug_insectoid(rig):
    chit = mt('chitin', (0.22, 0.2, 0.1), rough=0.4)
    plate = mt('plate', (0.5, 0.36, 0.12), 0.3, 0.4)
    dark = mt('chitin_dark', (0.06, 0.06, 0.03), rough=0.5)
    bone = mt('bone', (0.74, 0.68, 0.52), rough=0.5)
    wing_m = mt('wing_case', (0.3, 0.24, 0.08), 0.2, 0.35)
    eye = glow('eye', (0.3, 1.0, 0.4), 2.4)
    m = skin_set(chit, dark, cloth=chit, cloth2=dark, feet=dark, hand=dark, claw=bone)
    hips, spine, head = biped(rig, m, chest=(0.34, 0.2, 0.3), arm_r=0.045, leg_r=0.06, hip_w=0.09, upper=0.3, fore=0.3, thigh=0.38, shin=0.4,
                              digi=True, hands='claw', feet='claw')
    for k in range(4):  # banded armour plates on chest and belly
        box(spine, (0.3 - k * 0.03, 0.05, 0.08), (0, -0.1, 0.5 - k * 0.11), m=plate, bev=0.02, name=f'plate{k}')
    ball(hips, 0.13, (0, 0.14, -0.06), scale=(0.9, 1.5, 0.8), m=chit, name='gaster')  # a short abdomen behind the hips
    for sx in (-1, 1):  # wing cases folded on the back
        w = ball(spine, 0.1, (sx * 0.07, 0.12, 0.34), scale=(0.7, 0.4, 2.2), m=wing_m, name=f'wing_case{sx}')
        w.rotation_euler = (math.radians(-12), 0, math.radians(sx * 6))
        ball(rig.joints['sh' + ('L' if sx > 0 else 'R')], 0.07, (0, 0, 0.02), scale=(1.2, 1.1, 0.8), m=plate, name=f'shoulder_plate{sx}')
    # a long insect head: compound eyes, side mandibles, antennae, a crest
    ball(head, 0.09, (0, -0.02, 0.1), scale=(0.85, 1.35, 0.9), m=chit, name='head')
    box(head, (0.1, 0.12, 0.03), (0, -0.04, 0.17), m=plate, bev=0.012, name='head_plate')
    for sx in (-1, 1):
        ball(head, 0.04, (sx * 0.065, -0.07, 0.12), scale=(0.8, 1.1, 1.0), m=eye, name=f'eye{sx}')
        rod(head, (sx * 0.035, -0.13, 0.04), (sx * 0.06, -0.2, 0.02), 0.016, m=bone, r2=0.006, seg=6, name=f'mandible_a{sx}')
        rod(head, (sx * 0.06, -0.2, 0.02), (sx * 0.02, -0.23, 0.0), 0.008, m=bone, r2=0.002, seg=6, name=f'mandible_b{sx}')
        rod(head, (sx * 0.03, -0.1, 0.17), (sx * 0.13, -0.05, 0.42), 0.006, m=dark, r2=0.003, seg=5, name=f'antenna{sx}')
    for k in range(3):
        cyl(head, 0.014, 0.1, (0, 0.04 + k * 0.04, 0.2 - k * 0.01), rot=(-40, 0, 0), m=bone, r2=0.002, seg=6, name=f'crest{k}', axis='Z')
    for side, sx in (('R', -1), ('L', 1)):  # a second, smaller pair of clawed arms under the first
        sa = rig.joint('sa' + side, spine, (sx * 0.15, -0.04, 0.3))
        cyl(sa, 0.03, 0.22, (0, 0, -0.1), m=chit, r2=0.025, seg=8, name='small_arm' + side, axis='Z')
        for k in (-1, 1):
            cyl(sa, 0.01, 0.08, (k * 0.014, -0.01, -0.24), rot=(20, 0, 0), m=bone, r2=0.002, seg=6, name=f'small_claw{side}{k}', axis='Z')
    w = held(rig, 'R', rot=(0, 0, 0))  # a long bone spear with a jagged head
    cyl(w, 0.016, 1.3, (0, -0.25, 0), m=mt('shaft', (0.3, 0.22, 0.12), rough=0.7), seg=8, name='shaft', axis='Y')
    prism(w, [(-0.88, -0.04), (-1.08, -0.035), (-1.16, 0.0), (-1.08, 0.035), (-0.88, 0.04), (-0.94, 0.0)], 0.014, m=bone, name='spearhead')
    for k in range(2):
        rod(w, (0, -0.86 + k * 0.05, 0.0), (0.02, -0.82 + k * 0.05, -0.08), 0.006, m=dark, seg=5, name=f'binding{k}')
    rig.parts['slash'] = sparks(w, (0, -1.15, 0), 0.15, name='slash', seed=5)


def frames_bug_insectoid():
    stance = {'spine': (10, 0, 0), 'head': (-8, 0, 0), 'shR': (-40, 0, -10), 'elR': (-50, 0, 0), 'wpn': (-30, 0, 0), 'shL': (-50, 0, 20), 'elL': (-40, 0, 0),
              'saR': (-30, 0, -10), 'saL': (-30, 0, 10)}
    wind = {'shR': (-10, 0, -20), 'elR': (-80, 0, 0), 'wpn': (10, 0, 0), 'spine': (-6, 16, 0), 'saR': (-30, 0, 0), 'saL': (-30, 0, 0)}
    thrust = {'shR': (-80, 0, 10), 'elR': (40, 0, 0), 'wpn': (0, 0, 0), 'spine': (14, -14, 0), '@root': (0, -0.1, 0), 'show': ('slash',)}
    follow = {'shR': (-60, 0, 0), 'elR': (10, 0, 0), 'spine': (10, -6, 0)}
    crouch = {'spine': (24, 0, 0), 'head': (-20, 0, 0), 'hipR': (-50, 0, 0), 'knR': (70, 0, 0), 'hipL': (-40, 0, 0), 'knL': (60, 0, 0), '@root': (0, 0, -0.12),
              'saR': (-80, 0, -20), 'saL': (-80, 0, 20)}
    spring = {'spine': (-6, 0, 0), 'head': (-14, 0, 0), 'hipR': (-60, 0, 0), 'knR': (40, 0, 0), 'hipL': (20, 0, 0), 'knL': (30, 0, 0), '@root': (0, -0.1, 0.12),
              'shR': (-90, 0, 0), 'elR': (10, 0, 0), 'saR': (-110, 0, -20), 'saL': (-110, 0, 20)}
    return brawler(stance, wind, thrust, follow, extra=(add(stance, crouch), add(stance, spring)), keep=('shR', 'elR', 'wpn', 'saR', 'saL'),
                   walk_kw=dict(swing=26, knee=40, arm=16), deaths=death_fall(side=1, extra={'wpn': (40, 0, 0)}))


creature('bug_insectoid', 'insects', 'Insectoid hunter', 'Insect warriors', build_bug_insectoid, frames_bug_insectoid, 1.0, 1.4, pool=GREEN, blood='ichor',
         tags=['insect', 'insectoid', 'hunter', 'spear', 'four arms', 'mandibles'], packs=['scifi', 'fantasy', 'horror'], radius=0.3, hit=8.0, stride=0.5,
         pain=0.3, keep=3,
         attacks=[melee(0.3, 0.9, [('attack0', 0.4), ('attack1', 0.14, True), ('attack2', 0.3)], 1.0),
                  leap([('attack3', 0.35), ('attack4', 0.4, True), ('attack2', 0.3)], lo=1.5, hi=4.5, cooldown=2.4)],
         stats=st(120, 20, 3.2, 85, 24), voice={'preset': 'insect', 'pitch': 0.9},
         notes='An insect warrior on two bent legs, in banded bronze-brown shell: compound green eyes, hooked mandibles, long antennae, wing cases '
               'folded on its back, a second small pair of clawed arms, and a long bone spear. Stabs from beyond arm\'s reach, and springs in from a '
               'distance.')


# --------------------------------------------------------------------- giant insect boss: a horned titan beetle with a glowing acid gland under its wing cases
def build_boss_titan_beetle(rig):
    shell = mt('shell', (0.05, 0.12, 0.1), 0.6, 0.25)
    shell2 = mt('shell_edge', (0.12, 0.26, 0.2), 0.7, 0.25)
    under = mt('under', (0.1, 0.06, 0.04), rough=0.5)
    leg_m = mt('leg', (0.04, 0.05, 0.04), 0.3, 0.4)
    horn = mt('horn', (0.08, 0.06, 0.05), 0.2, 0.3)
    gland = glow('gland', (1.0, 0.6, 0.1), 2.2, base=(0.7, 0.4, 0.08))
    eye = glow('eye', (1.0, 0.75, 0.1), 3.0)
    body = rig.joint('body', rig.root, (0, 0.1, 0.72))
    ball(body, 0.6, (0, 0.2, 0.0), scale=(1.0, 1.45, 0.62), m=under, name='abdomen')
    ball(body, 0.5, (0, 0.25, 0.08), scale=(0.95, 1.3, 0.7), m=gland, name='gland')  # glowing under the wing cases
    ball(body, 0.52, (0, -0.45, 0.06), scale=(1.05, 0.75, 0.68), m=shell, name='pronotum')
    torus(body, 0.5, 0.03, (0, -0.46, 0.07), rot=(0, 0, 0), m=shell2, seg=28, seg2=6, name='pronotum_rim').scale = (1.08, 0.75, 1.0)
    rod(body, (0, -0.55, 0.36), (0, -0.85, 0.7), 0.1, m=horn, r2=0.05, seg=12, name='thorax_horn')  # a horn rising off the shield
    rod(body, (0, -0.85, 0.7), (0, -1.02, 0.66), 0.05, m=horn, r2=0.008, seg=10, name='thorax_horn_tip')
    for side, sx in (('R', -1), ('L', 1)):  # the wing cases, hinged at the front so they can lift open
        e = rig.joint('elytron' + side, body, (sx * 0.04, -0.12, 0.3))
        ball(e, 0.5, (sx * 0.3, 0.45, -0.02), scale=(0.62, 1.3, 0.45), m=shell, name='elytron' + side)
        rod(e, (sx * 0.02, 0.0, 0.16), (sx * 0.02, 1.0, 0.04), 0.025, m=shell2, seg=6, name='elytron_edge' + side)
        for k in range(3):
            rod(e, (sx * (0.15 + k * 0.12), 0.1, 0.17 - k * 0.03), (sx * (0.15 + k * 0.12), 0.85, 0.02), 0.012, m=shell2, seg=5, name=f'elytron_ridge{side}{k}')
    head = rig.joint('head', body, (0, -0.85, -0.12))
    ball(head, 0.24, (0, -0.05, 0.0), scale=(1.1, 0.9, 0.75), m=shell, name='head')
    rod(head, (0, -0.15, 0.06), (0, -0.55, 0.3), 0.08, m=horn, r2=0.05, seg=12, name='horn_a')  # the great head horn, curving up
    rod(head, (0, -0.55, 0.3), (0, -0.68, 0.62), 0.05, m=horn, r2=0.015, seg=10, name='horn_b')
    for k in range(2):
        cyl(head, 0.02, 0.07, (0, -0.32 - k * 0.12, 0.24 + k * 0.08), rot=(30, 0, 0), m=horn, r2=0.003, seg=6, name=f'horn_tooth{k}', axis='Z')
    for side, sx in (('R', -1), ('L', 1)):
        ball(head, 0.05, (sx * 0.2, -0.15, 0.06), m=eye, name='eye' + side)
        mj = rig.joint('mand' + side, head, (sx * 0.12, -0.18, -0.08))
        rod(mj, (0, 0, 0), (sx * 0.12, -0.2, 0.0), 0.04, m=horn, r2=0.03, seg=8, name='mandible' + side)
        rod(mj, (sx * 0.12, -0.2, 0.0), (sx * 0.02, -0.34, 0.0), 0.03, m=horn, r2=0.006, seg=8, name='mandible_tip' + side)
        rod(head, (sx * 0.1, -0.2, 0.05), (sx * 0.24, -0.4, 0.2), 0.012, m=leg_m, r2=0.005, seg=5, name='antenna' + side)
    for side, sx in (('R', -1), ('L', 1)):  # six spined legs
        for fb, y, reach in (('F', -0.5, -0.4), ('M', -0.05, 0.0), ('B', 0.4, 0.42)):
            lg = rig.joint(f'leg{fb}{side}', body, (sx * 0.42, y, -0.16))
            kn = (sx * 0.42, reach * 0.5, 0.2)
            ft = (sx * 0.72, reach, -0.56)
            rod(lg, (0, 0, 0), kn, 0.07, m=leg_m, r2=0.055, seg=8, name=f'femur{fb}{side}')
            rod(lg, kn, ft, 0.05, m=leg_m, r2=0.02, seg=8, name=f'tibia{fb}{side}')
            ball(lg, 0.06, kn, m=shell2, name=f'knee{fb}{side}')
            for k in range(3):
                t = 0.25 + k * 0.22
                p = tuple(kn[i] + (ft[i] - kn[i]) * t for i in range(3))
                cyl(lg, 0.015, 0.08, (p[0], p[1], p[2] + 0.02), rot=(0, sx * -50, 0), m=horn, r2=0.002, seg=5, name=f'leg_spine{fb}{side}{k}', axis='Z')
    rig.parts['spray'] = burst_cloud(body, (0, 0.2, 0.7), 0.45, [gland, glow('acid', (1.0, 0.85, 0.3), 2.6)], n=16, seed=5, name='spray', spread=(1.2, 1.0, 1.6))
    rig.parts['quake'] = burst_cloud(rig.root, (0, -1.6, 0.06), 0.4, [mt('dust', (0.34, 0.31, 0.26), rough=1.0)], n=12, seed=4, name='quake',
                                     spread=(1.8, 0.8, 0.3))
    rig.parts['burst'] = burst_cloud(body, (0, 0.2, 0.3), 0.8, [gland, under, shell], n=20, seed=9, name='burst', spread=(1.3, 1.4, 1.0))


def frames_boss_titan_beetle():
    tri = (('F', 'R'), ('M', 'L'), ('B', 'R'))

    def legs(k, amt=12):
        p = {}
        for fb in 'FMB':
            for s in 'RL':
                ph = 0 if (fb, s) in tri else math.pi
                p[f'leg{fb}{s}'] = (amt * math.sin(k * math.pi / 2 + ph), 0, 0)
        return p
    stance = {'mandR': (0, 0, -6), 'mandL': (0, 0, 6)}
    walks = [add(stance, legs(k), {'body': (0, 2 * math.sin(k * math.pi / 2), 0), 'head': (0, 0, 3 * math.sin(k * math.pi / 2))}) for k in range(4)]
    lower = add(stance, {'head': (16, 0, 0), 'body': (6, 0, 0), '@body': (0, 0.06, -0.05), 'mandR': (0, 0, -24), 'mandL': (0, 0, 24)})
    gore = add(stance, {'head': (-26, 0, 0), 'body': (-6, 0, 0), '@body': (0, -0.25, 0.04), 'mandR': (0, 0, 14), 'mandL': (0, 0, -14)})
    charge = add(stance, legs(1, 20), {'head': (10, 0, 0), 'body': (4, 0, 0), '@body': (0, -0.15, -0.02)})
    ram = add(stance, legs(3, 20), {'head': (-14, 0, 0), '@body': (0, -0.3, 0.0), 'show': ('quake',)})
    lift = add(stance, {'elytronR': (30, 40, 0), 'elytronL': (30, -40, 0), 'body': (-6, 0, 0), 'head': (-8, 0, 0)})
    spray = add(lift, {'elytronR': (10, 10, 0), 'elytronL': (10, -10, 0), 'show': ('spray',)})
    pain = add(stance, legs(1, 14), {'head': (-18, 0, 10), 'body': (-4, 0, 6), 'mandR': (0, 0, -30), 'mandL': (0, 0, 30)})
    spread = {f'leg{fb}{s}': (0, (40 if s == 'R' else -40), 0) for fb in 'FMB' for s in 'RL'}
    d0 = add(stance, {'head': (-30, 0, 0), 'body': (-8, 0, 0), 'mandR': (0, 0, -34), 'mandL': (0, 0, 34), 'elytronR': (20, 20, 0), 'elytronL': (20, -20, 0)},
             legs(1, 24))
    d1 = add(stance, {'head': (10, 0, 10), 'body': (4, 0, 8), '@body': (0, 0, -0.2), 'elytronR': (30, 30, 0), 'elytronL': (16, -16, 0), 'show': ('burst',)},
             {k: (v[0] * 0.5, v[1] * 0.5, 0) for k, v in spread.items()})
    d2 = add(spread, {'head': (24, 0, 14), 'body': (6, 0, 10), '@body': (0, 0, -0.42), 'elytronR': (24, 30, 0), 'elytronL': (6, -8, 0),
                      'mandR': (0, 0, -20), 'mandL': (0, 0, 10), 'show': ('burst',)})
    d3 = add(spread, {'head': (28, 0, 14), 'body': (6, 0, 10), '@body': (0, 0, -0.48), 'elytronR': (24, 30, 0), 'elytronL': (6, -8, 0),
                      'mandR': (0, 0, -20), 'mandL': (0, 0, 10), 'show': ('pool',)})
    return humanoid_set(stance, walks, [lower, gore, charge, ram, lift, spray], pain, [d0, d1, d2, d3, add(d3, {})])


creature('boss_titan_beetle', 'bosses', 'Giant insect', 'Insect bosses', build_boss_titan_beetle, frames_boss_titan_beetle, 1.9, 4.2, tiles=3, pool=GREEN,
         blood='ichor', tags=['boss', 'insect', 'beetle', 'horns', 'acid', 'armoured'], packs=['horror', 'survival', 'fantasy'], radius=1.1, hit=15.2,
         stride=0.8, pain=0.04, boss=True, keep=6,
         attacks=[melee(1.1, 1.0, [('attack0', 0.5), ('attack1', 0.16, True), ('attack0', 0.35)], 1.4),
                  leap([('attack2', 0.5), ('attack3', 0.5, True), ('attack0', 0.4)], lo=2.5, hi=7.0, cooldown=4.0),
                  shoot('volley', [('attack4', 0.6), ('attack5', 0.14, True), ('attack4', 0.2), ('attack5', 0.14, True), ('attack4', 0.2),
                                   ('attack5', 0.14, True), ('attack4', 0.4)], lo=2.0, cooldown=4.0, missile='bolt')],
         stats=st(3000, 32, 1.4, 75, 28), voice={'preset': 'insect', 'pitch': 0.4}, icon='idle_r1', extra={'pool_at': 'body', 'pool_scale': 2.8},
         notes='A beetle the size of a truck in dark green armour with a sheen like oil: a great curved horn on its head and another off its shield, '
               'crushing mandibles, amber eyes and six spined legs. It gores, charges from across the room, and lifts its wing cases to spray glowing '
               'acid from the gland beneath. Bursts open when it dies.')


# ===================================================================== ROUND 28: experimental hybrid

# --------------------------------------------------------------------- experimental hybrid: a test subject spliced with a crab
def build_mutant_hybrid(rig):
    skin = mt('skin', (0.6, 0.45, 0.4), rough=0.55)
    dark = mt('skin_dark', (0.35, 0.22, 0.2), rough=0.65)
    gown = mt('gown', (0.5, 0.58, 0.6), rough=0.9)
    pants = mt('pants', (0.3, 0.33, 0.36), rough=0.9)
    shell = mt('shell', (0.62, 0.2, 0.1), 0.1, 0.35)
    shell_d = mt('shell_dark', (0.3, 0.08, 0.05), 0.1, 0.4)
    steel = mt('steel', (0.5, 0.52, 0.54), 0.85, 0.35)
    eye = glow('eye', (1.0, 0.8, 0.4), 1.8)
    m = skin_set(skin, dark, cloth=gown, cloth2=pants, feet=dark)
    m['forearm'] = skin
    hips, spine, head = biped(rig, m, chest=(0.38, 0.22, 0.3), arm_r=0.06, leg_r=0.085, hip_w=0.1, upper=0.3, fore=0.28, hands='claw')
    # a torn lab gown, a steel collar with a tag
    box(spine, (0.36, 0.24, 0.22), (0.02, 0.0, 0.2), m=gown, bev=0.04, name='gown')
    torus(head, 0.075, 0.016, (0, 0.0, -0.03), m=steel, seg=16, seg2=5, name='collar')
    box(head, (0.035, 0.008, 0.028), (0, -0.08, -0.06), m=mt('tag', (0.75, 0.75, 0.7), 0.6, 0.4), bev=0.003, name='collar_tag')
    # shell growing over the back and the left shoulder, in overlapping plates with spines
    for k in range(4):
        ball(spine, 0.2 - k * 0.02, (0.02, 0.1, 0.52 - k * 0.12), scale=(1.1, 0.55, 0.5), m=shell if k % 2 == 0 else shell_d, name=f'back_plate{k}')
        cyl(spine, 0.02, 0.1, (0.1 - k * 0.04, 0.18, 0.55 - k * 0.12), rot=(-50, 0, 0), m=shell_d, r2=0.003, seg=6, name=f'back_spine{k}', axis='Z')
    ball(rig.joints['shL'], 0.11, (0, 0.0, 0.0), scale=(1.2, 1.1, 0.9), m=shell, name='shell_shoulder')
    for k in range(3):
        ball(rig.joints['shL'], 0.08 - k * 0.005, (0, 0, -0.08 - k * 0.08), scale=(1.1, 1.1, 0.7), m=shell if k % 2 else shell_d, name=f'arm_plate{k}')
    # the left forearm is a great pincer
    el = rig.joints['elL']
    for o in list(rig.joints['handL'].children_recursive):
        o.hide_render = True
    for o in el.children:
        if o.name.startswith('forearm') or o.name.startswith('fore'):
            o.hide_render = True
    cyl(el, 0.075, 0.26, (0, 0, -0.12), m=shell, r2=0.1, seg=12, name='claw_base', axis='Z')
    ball(el, 0.12, (0, -0.02, -0.3), scale=(0.75, 1.0, 1.05), m=shell, name='claw_palm')
    prism(el, [(0.02, -0.36), (-0.02, -0.56), (-0.1, -0.66), (-0.07, -0.55), (-0.08, -0.45), (-0.05, -0.36)], 0.07, (0, 0, 0), m=shell_d, name='claw_fixed')
    pj = rig.joint('pinch', el, (0, 0.06, -0.36))
    prism(pj, [(0.0, 0.0), (0.02, -0.2), (-0.04, -0.34), (-0.05, -0.22), (-0.08, -0.12), (-0.05, 0.0)], 0.06, (0, 0, 0), m=shell, name='claw_finger')
    # half the face under shell, one eye pushed up on a short stalk, the other human
    ball(head, 0.1, (0, 0, 0.1), scale=(0.9, 1.0, 1.1), m=skin, name='skull')
    ball(head, 0.09, (0.04, -0.02, 0.13), scale=(0.8, 1.0, 1.0), m=shell, name='face_shell')
    eyes(head, eye, y=-0.09, z=0.11, dx=0.035, r=0.012, socket=mt('socket', (0.06, 0.02, 0.02)))
    rod(head, (0.05, -0.07, 0.18), (0.07, -0.1, 0.27), 0.012, m=shell_d, name='eye_stalk')
    ball(head, 0.022, (0.07, -0.1, 0.28), m=eye, name='stalk_eye')
    for k in range(3):
        rod(head, (-0.02 + k * 0.02, -0.09, 0.03), (-0.025 + k * 0.025, -0.11, -0.02), 0.006, m=shell_d, r2=0.002, seg=5, name=f'mouth_part{k}')
    rig.parts['snap'] = sparks(el, (0, -0.2, -0.6), 0.16, name='snap', seed=4)


def frames_mutant_hybrid():
    stance = {'spine': (12, 4, 0), 'head': (-10, -6, 0), 'shR': (-20, 0, -12), 'elR': (-40, 0, 0), 'shL': (-40, 0, 30), 'elL': (-60, 0, 0), 'pinch': (-20, 0, 0),
              'hipR': (-6, 0, -6), 'hipL': (-4, 0, 6), 'knR': (10, 0, 0), 'knL': (10, 0, 0)}
    wind = {'shL': (-110, 0, 10), 'elL': (-20, 0, 0), 'pinch': (-30, 0, 0), 'spine': (-10, -18, 0)}
    snap = {'shL': (-50, 0, -20), 'elL': (20, 0, 0), 'pinch': (20, 0, 0), 'spine': (20, 18, 0), '@root': (0, -0.08, 0), 'show': ('snap',)}
    follow = {'shL': (-20, 0, -10), 'elL': (30, 0, 0), 'pinch': (20, 0, 0), 'spine': (14, 10, 0)}
    claw0 = {'shR': (-150, 0, -20), 'elR': (-30, 0, 0), 'spine': (-10, 10, 0)}
    claw1 = {'shR': (-50, 0, 20), 'elR': (0, 0, 0), 'spine': (20, -14, 0)}
    return brawler(stance, wind, snap, follow, extra=(add(stance, claw0), add(stance, claw1)), keep=('shL', 'elL', 'pinch'),
                   walk_kw=dict(swing=24, knee=40, arm=16), deaths=death_fall(side=-1))


creature('mutant_hybrid', 'mutants', 'Experimental hybrid', 'Lab horrors', build_mutant_hybrid, frames_mutant_hybrid, 0.95, 1.25, tags=['mutant', 'hybrid',
         'experiment', 'crab', 'pincer', 'shell', 'lab'], packs=['horror', 'scifi'], radius=0.32, hit=7.6, stride=0.38, pain=0.25, keep=3,
         attacks=[melee(0.32, 0.65, [('attack0', 0.4), ('attack1', 0.16, True), ('attack2', 0.3)], 1.2),
                  melee(0.32, 0.45, [('attack3', 0.28), ('attack4', 0.14, True), ('attack3', 0.2)], 0.7)],
         stats=st(150, 24, 1.8, 75, 16), voice={'preset': 'mutant', 'pitch': 0.8},
         notes='A test subject spliced with a crab: red shell grown over its back, its left shoulder and half its face, spines down its spine, one eye '
               'pushed up on a stalk, and its whole left forearm turned into a great pincer. Still in a torn lab gown and a steel collar with a tag. '
               'Crushes with the pincer and rakes with its good hand.')


# ===================================================================== ROUND 29: biomechanical monster, colossal alien

# --------------------------------------------------------------------- biomechanical monster: an alien beast with machinery bolted into it
BIOMECH_P = dict(s=1.15, h=0.66, cy=-0.24, ry=0.26, chest=(0.24, 0.3, 0.26), mid=(0.2, 0.26, 0.2), rump=(0.21, 0.22, 0.22),
                 front=(0.25, 0.22, 0.09), hind=(0.28, 0.22, 0.13), leg_r=(0.08, 0.09), paws={'F': (0.2, -0.36), 'H': (0.18, 0.45)}, paw_z=0.05,
                 stride=0.32, neck_z=0.1, paw=1.1)


def build_alien_biomech(rig):
    P = BIOMECH_P
    s = P['s']
    hide = mt('hide', (0.42, 0.36, 0.38), rough=0.45)
    dark = mt('hide_dark', (0.16, 0.12, 0.15), rough=0.55)
    steel = mt('steel', (0.3, 0.32, 0.34), 0.85, 0.4)
    steel_d = mt('steel_dark', (0.08, 0.09, 0.1), 0.8, 0.5)
    raw = mt('raw', (0.5, 0.16, 0.16), rough=0.4)
    lens = glow('lens', (0.3, 0.8, 1.0), 3.0)
    energy = glow('energy', (0.35, 0.75, 1.0), 2.2)
    body, chest, rump, neck, head = quad_body(rig, P, hide, dark, paw_m=steel_d, claw_m=steel)
    # steel plates bolted into the flesh, the skin raw where they go in
    for k, (par, y, w) in enumerate(((chest, -0.05, 0.26), (body, 0.04, 0.22), (rump, 0.04, 0.22))):
        box(par, (w * s, 0.16 * s, 0.05 * s), (0, y * s, 0.2 * s), rot=(0, 0, 0), m=steel, bev=0.012 * s, name=f'back_plate{k}')
        for sx in (-1, 1):
            ball(par, 0.03 * s, (sx * w * 0.5 * s, y * s, 0.18 * s), scale=(1, 1.4, 0.6), m=raw, name=f'wound{k}{sx}')
            cyl(par, 0.012 * s, 0.03 * s, (sx * w * 0.4 * s, (y - 0.05) * s, 0.23 * s), m=steel_d, seg=6, name=f'bolt{k}{sx}', axis='Z')
    for sx in (-1, 1):  # armoured shoulder guards, cables running back into the flanks
        box(chest, (0.06 * s, 0.22 * s, 0.18 * s), (sx * 0.27 * s, -0.04 * s, 0.03 * s), m=steel, bev=0.015 * s, name=f'shoulder_guard{sx}')
        rod(chest, (sx * 0.12 * s, 0.0, 0.24 * s), (sx * 0.2 * s, 0.3 * s, 0.12 * s), 0.016 * s, m=steel_d, seg=6, name=f'cable_a{sx}')
        rod(body, (sx * 0.2 * s, 0.06 * s, 0.12 * s), (sx * 0.22 * s, 0.34 * s, 0.04 * s), 0.016 * s, m=steel_d, seg=6, name=f'cable_b{sx}')
    # the cannon grown into its back: a ribbed flesh barrel with steel rings, glowing at the mouth
    g = rig.joint('cannon', chest, (0, 0.02 * s, 0.26 * s))
    box(g, (0.16 * s, 0.2 * s, 0.08 * s), (0, 0.04 * s, 0.0), m=steel_d, bev=0.02 * s, name='cannon_mount')
    cyl(g, 0.065 * s, 0.5 * s, (0, -0.18 * s, 0.08 * s), m=dark, r2=0.05 * s, seg=14, name='cannon_barrel', axis='Y')
    for k in range(3):
        cyl(g, 0.072 * s, 0.03 * s, (0, (-0.02 - k * 0.12) * s, 0.08 * s), m=steel, seg=14, name=f'cannon_ring{k}', axis='Y')
    cyl(g, 0.045 * s, 0.02 * s, (0, -0.43 * s, 0.08 * s), m=energy, seg=12, name='cannon_mouth', axis='Y')
    # a head half under a steel mask, three lenses, a long jaw of steel teeth
    ball(head, 0.1 * s, (0, -0.02 * s, 0.02 * s), scale=(0.95, 1.4, 0.8), m=hide, name='skull')
    box(head, (0.16 * s, 0.14 * s, 0.08 * s), (0, -0.06 * s, 0.06 * s), m=steel, bev=0.02 * s, name='mask')
    for k, x in enumerate((-0.04, 0.0, 0.04)):
        cyl(head, 0.018 * s, 0.02 * s, (x * s, -0.135 * s, 0.07 * s), m=lens, seg=10, name=f'lens{k}', axis='Y')
    jaw = rig.joint('jaw', head, (0, -0.04 * s, -0.04 * s))
    box(jaw, (0.1 * s, 0.2 * s, 0.035 * s), (0, -0.11 * s, -0.01 * s), m=dark, bev=0.012 * s, name='jaw')
    for sx in (-1, 1):
        for k in range(4):
            cyl(jaw, 0.006 * s, 0.03 * s, (sx * 0.04 * s, (-0.05 - k * 0.045) * s, 0.012 * s), m=steel, r2=0.001, seg=5, name=f'tooth{sx}{k}', axis='Z')
    tail = quad_tail(rig, P, dark, n=3, length=0.18, r=0.035)
    rig.parts['charge'] = orb(g, (0, -0.52 * s, 0.08 * s), 0.07 * s, energy, glow('energy_c', (0.9, 1.0, 1.0), 3.5), name='charge')
    rig.parts['boom'] = burst_cloud(body, (0, 0, 0.2 * s), 0.35 * s, [steel, raw, mt('smoke', (0.12, 0.12, 0.13), rough=1.0)], n=14, seed=6, name='boom',
                                    spread=(1.3, 1.4, 1.2))


def frames_alien_biomech():
    P = BIOMECH_P
    stance = {'neck': (4, 0, 0), 'head': (6, 0, 0), 'jaw': (8, 0, 0), 'cannon': (-4, 0, 0)}
    attacks, pain = quad_bite_attacks(P, stance)
    aim = add(stance, quad_paws(P, spread=1.15), {'@body': (0, 0.04, -0.06), 'cannon': (-10, 0, 0), 'neck': (16, 0, 0), 'head': (-8, 0, 0),
                                                  'show': ('charge',)})
    shot = add(stance, quad_paws(P, spread=1.15), {'@body': (0, 0.08, -0.06), 'cannon': (-4, 0, 0), 'neck': (16, 0, 0), 'head': (-8, 0, 0)})
    deaths = quad_death(P, extra={'jaw': (30, 0, 0)})
    deaths[1] = add(deaths[1], {'show': ('boom',)})
    return quad_frames(P, stance, 'gallop', attacks + [aim, shot], pain, deaths)


creature('alien_biomech', 'aliens', 'Biomechanical monster', 'Alien beasts', build_alien_biomech, frames_alien_biomech, 0.85, 1.6, pool=GREEN,
         blood='ichor', tags=['alien', 'beast', 'biomechanical', 'cyborg', 'cannon', 'armour'], packs=['scifi', 'horror'], radius=0.4, hit=6.8, stride=0.34,
         pain=0.2, keep=3,
         attacks=[melee(0.4, 0.45, [('attack1', 0.16, True), ('attack2', 0.26)], 0.7), pounce(hi=4.0, cd=2.0, lo=1.6, t=(0.3, 0.42, 0.3)),
                  shoot('fireball', [('attack3', 0.5), ('attack4', 0.14, True), ('attack3', 0.2), ('attack4', 0.14, True), ('attack3', 0.3)], lo=2.5,
                        cooldown=3.0, missile='bolt')],
         stats=st(200, 22, 2.6, 80, 24), voice={'preset': 'xeno', 'pitch': 0.9}, icon='idle_r1', extra={'pool_at': 'body', 'pool_scale': 1.2},
         notes='An alien beast someone rebuilt into a weapon: grey-mauve flesh with steel plates bolted into it, raw where they go in, cables running '
               'along its flanks, a steel mask with three blue lenses, steel teeth, and a cannon grown into its back. Pounces and bites, or stops to '
               'fire blue bolts from the cannon.')


# --------------------------------------------------------------------- colossal alien: a towering long-limbed alien that strides over everything
def build_alien_colossus(rig):
    skin = mt('skin', (0.5, 0.46, 0.3), rough=0.45)
    dark = mt('skin_dark', (0.2, 0.17, 0.1), rough=0.55)
    shell = mt('shell', (0.12, 0.1, 0.08), 0.2, 0.35)
    vent = glow('vent', (1.0, 0.5, 0.15), 2.2, base=(0.6, 0.25, 0.05))
    eye = glow('eye', (1.0, 0.6, 0.15), 3.0)
    m = skin_set(skin, dark, cloth=skin, cloth2=dark, feet=dark, hand=dark, claw=shell)
    hips, spine, head = biped(rig, m, chest=(0.36, 0.22, 0.3), arm_r=0.05, leg_r=0.07, hip_w=0.08, upper=0.46, fore=0.5, thigh=0.56, shin=0.6,
                              torso=1.1, digi=True, hands='claw', feet='claw')
    # a ribbed back carapace and glowing vents along the chest
    for k in range(5):
        ball(spine, 0.2 - k * 0.012, (0, 0.06, 0.62 - k * 0.12), scale=(1.1, 0.6, 0.42), m=shell, name=f'back_shell{k}')
    for k in range(3):
        for sx in (-1, 1):
            box(spine, (0.07, 0.02, 0.018), (sx * 0.1, -0.115, 0.48 - k * 0.07), rot=(0, sx * 18, 0), m=vent, bev=0.004, name=f'vent{k}{sx}')
    for sx in (-1, 1):  # tall shoulder spines
        cyl(rig.joints['sh' + ('L' if sx > 0 else 'R')], 0.04, 0.34, (0, 0.04, 0.16), rot=(-15, sx * 12, 0), m=shell, r2=0.004, seg=8, name=f'sh_spine{sx}',
            axis='Z')
    for side in ('R', 'L'):  # long three-fingered hands
        h = rig.joints['hand' + side]
        for k, x in enumerate((-0.03, 0.0, 0.03)):
            cyl(h, 0.014, 0.24, (x, -0.02, -0.14), rot=(14, 0, 0), m=dark, r2=0.004, seg=6, name=f'finger{side}{k}', axis='Z')
    # a long crescent head, swept back, with a slit of eyes
    blob(head, 0.11, (0, 0.06, 0.12), scale=(0.75, 2.2, 0.8), rot=(-28, 0, 0), m=skin, name='skull')
    blob(head, 0.06, (0, 0.28, 0.25), scale=(0.6, 1.8, 0.5), rot=(-35, 0, 0), m=shell, name='crest')
    box(head, (0.11, 0.02, 0.02), (0, -0.085, 0.12), m=eye, bev=0.006, name='eye_slit')
    for sx in (-1, 1):
        ball(head, 0.016, (sx * 0.04, -0.08, 0.15), m=eye, name=f'eye_up{sx}')
    jaw = rig.joint('jaw', head, (0, -0.05, 0.04))
    blob(jaw, 0.05, (0, -0.03, -0.03), scale=(1.0, 1.2, 0.7), m=dark, name='jaw')
    rig.parts['charge'] = orb(spine, (0, -0.25, 0.42), 0.09, vent, glow('vent_c', (1.0, 0.9, 0.6), 3.4), name='charge')
    rig.parts['quake'] = burst_cloud(rig.root, (0, -0.6, 0.05), 0.35, [mt('dust', (0.36, 0.33, 0.28), rough=1.0)], n=12, seed=3, name='quake',
                                     spread=(1.6, 0.8, 0.3))


def frames_alien_colossus():
    stance = {'spine': (14, 0, 0), 'head': (-14, 0, 0), 'shR': (-10, 0, -14), 'elR': (-20, 0, 0), 'shL': (-10, 0, 14), 'elL': (-20, 0, 0), 'jaw': (6, 0, 0)}
    wind = {'shR': (-150, 0, -30), 'elR': (-40, 0, 0), 'spine': (-10, 14, 0), 'jaw': (20, 0, 0)}
    sweep = {'shR': (-60, 0, 40), 'elR': (0, 0, 0), 'spine': (20, -18, 0), 'jaw': (24, 0, 0)}
    follow = {'shR': (-10, 0, 24), 'elR': (-10, 0, 0), 'spine': (16, -12, 0)}
    brace = {'spine': (-16, 0, 0), 'head': (-10, 0, 0), 'shR': (-20, 0, -50), 'shL': (-20, 0, 50), 'jaw': (30, 0, 0), 'show': ('charge',)}
    blast = {'spine': (18, 0, 0), 'head': (4, 0, 0), 'shR': (10, 0, -40), 'shL': (10, 0, 40), 'jaw': (36, 0, 0)}
    stomp0 = {'hipR': (-70, 0, 0), 'knR': (60, 0, 0), 'spine': (-6, 0, 0), 'shR': (-30, 0, -40), 'shL': (-30, 0, 40)}
    stomp1 = {'hipR': (-20, 0, 0), 'knR': (10, 0, 0), 'spine': (14, 0, 0), '@root': (0, -0.06, -0.04), 'show': ('quake',)}
    return brawler(stance, wind, sweep, follow, extra=tuple(add(stance, x) for x in (brace, blast, stomp0, stomp1)), keep=('shR', 'elR'),
                   walk_kw=dict(swing=20, knee=34, arm=14), deaths=death_fall(side=1, extra={'jaw': (30, 0, 0)}))


creature('alien_colossus', 'aliens', 'Colossal alien', 'Alien beasts', build_alien_colossus, frames_alien_colossus, 2.4, 3.3, tiles=2, pool=GREEN,
         blood='ichor', tags=['alien', 'giant', 'colossal', 'tall', 'long limbs'], packs=['scifi', 'horror'], radius=0.55, hit=19.2, stride=0.8, pain=0.1,
         keep=4,
         attacks=[melee(0.55, 1.3, [('attack0', 0.5), ('attack1', 0.16, True), ('attack2', 0.35)], 1.3),
                  shoot('fireball', [('attack3', 0.6), ('attack4', 0.16, True), ('attack4', 0.3)], lo=2.5, cooldown=3.2, missile='fire'),
                  melee(0.55, 1.0, [('attack5', 0.5), ('attack6', 0.18, True), ('attack6', 0.35)], 2.6)],
         stats=st(900, 32, 1.6, 70, 30), voice={'preset': 'xeno', 'pitch': 0.5}, icon='idle_r1', extra={'pool_scale': 2.0},
         notes='A sand-coloured alien two storeys tall on long bent legs: a ribbed dark carapace on its back, tall spines on its shoulders, glowing '
               'orange vents down its chest, three-fingered hands that reach a long way, and a long swept-back head with a slit of eyes. Sweeps with '
               'its long arms, breathes fire from its chest vents, and stamps.')


# ===================================================================== recipes go above this line

# --------------------------------------------------------------------- rendering

def render_monster(mid):
    spec = REG[mid]
    CUR['id'] = mid
    M.clear_scene()
    E.lights()
    rig = E.Rig()
    spec['build'](rig)
    pool = empty('pool')
    if spec['pool'] is not None:
        cyl(pool, 0.36, 0.004, (0, 0, 0.002), m=mt('pool', tuple(c * 0.55 for c in spec['pool']), 0.0, 0.6, spec=0.1), seg=24, name='pool_disc', axis='Z')
    ps = spec['extra'].get('pool_scale', 1.0)
    pool.scale = (1.2 * ps, 0.6 * ps, 1)
    frames = spec['frames']()
    rig.apply(frames['idle'])
    E.snap(rig)
    pts = [(o.matrix_world @ Vector(c)).z for o in E.meshes(rig) for c in o.bound_box]
    ortho = spec['size'] * (max(pts) - min(pts)) / spec['height']
    ortho = spec['extra'].get('ortho', ortho)  # flat things (swarms on the floor) give the picture's width outright: their height says little
    fixed = None
    if spec['flier']:
        fixed = rig.turn.location.z  # fliers keep one height while alive, so flapping does not bob them about
    tiles = spec['tiles']
    M.scene.render.resolution_x = E.PX * tiles
    M.scene.render.resolution_y = E.PX * tiles
    cams, names = {}, []
    only_frames = os.environ.get('SFM_MON_FRAMES')
    static = spec['moves'] == 'static'
    for fname, pose in frames.items():
        turning = fname == 'idle' or fname.startswith('walk')
        for k, angle in enumerate(E.ANGLES if turning else (0,)):
            name = f'{fname}_r{k}' if turning else fname
            names.append(name)
            if only_frames and fname not in only_frames.split(','):
                continue
            rig.turn.location = (0, 0, 0)
            rig.turn.rotation_euler = Euler((0, 0, R(angle)), 'XYZ')
            rig.label = f'{mid} {name}'
            rig.apply(pose)
            hidden = []
            if pose.get('hide'):  # the body is gone (a spirit fading away): only the parts shown stay
                keep = set()
                for n in pose.get('show', ()):
                    if n in rig.parts:
                        keep |= {rig.parts[n], *rig.parts[n].children_recursive}
                hidden = [o for o in E.meshes(rig) if o not in keep]
                for o in hidden:
                    o.hide_render = True
            if fixed is not None and not fname.startswith('death'):
                rig.turn.location.z = fixed
                bpy.context.view_layer.update()
            elif E.meshes(rig):
                E.snap(rig)
            elev = E.DEATH_ELEV.get(fname, E.ELEV)
            if elev not in cams:
                cams[elev] = E.camera(ortho, elev)
            M.scene.camera = cams[elev]
            if fname.startswith('death') and not static and E.meshes(rig):
                # centred across and in depth, so a body that falls towards the camera does not slide off the bottom of the picture
                pts = [o.matrix_world @ Vector(c) for o in E.meshes(rig) for c in o.bound_box]
                rig.turn.location.x -= (min(p.x for p in pts) + max(p.x for p in pts)) / 2
                rig.turn.location.y -= (min(p.y for p in pts) + max(p.y for p in pts)) / 2
                bpy.context.view_layer.update()
            show_pool = 'pool' in pose.get('show', ()) and spec['pool'] is not None
            for o in [pool, *pool.children_recursive]:
                o.hide_render = not show_pool
            if show_pool:
                at = rig.joints.get(spec['extra'].get('pool_at', 'spine')) or rig.joints.get('body') or rig.root
                c = at.matrix_world.translation
                pool.location = (c.x, c.y, 0)
            M.render(os.path.join(OUT, f'mon_{mid}_{name}.png'))
            for o in hidden:
                o.hide_render = False
    return {'height': spec['height'], 'size': spec['size'], 'frames': names, 'tiles': tiles}


def blender_main():
    want = ARG_ONLY or []
    ids = [m for m in REG if not want or m in want or REG[m]['pack'] in want]
    ids.sort(key=lambda m: want.index(m) if m in want else len(want))  # ids named first, in the order given
    meta_path = os.path.join(OUT, 'meta.json')
    failed = []
    for mid in ids:
        try:
            info = render_monster(mid)
        except Exception:  # one broken recipe should not stop the rest
            import traceback
            traceback.print_exc()
            print('MONSTER FAILED', mid, flush=True)
            failed.append(mid)
            continue
        meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
        meta[mid] = info
        with open(meta_path, 'w') as f:
            json.dump(meta, f, indent=1)
        print('MONSTER DONE', mid, flush=True)
    print('MONSTERS DONE', len(ids) - len(failed), OUT, 'failed:', failed)


# --------------------------------------------------------------------- sprite sheets (plain Python)

def sheets_main(want):
    import numpy as np
    from PIL import Image, ImageDraw

    COLS, CANVAS = 8, 64
    DEATH_ELEV = {'death2': 20, 'death3': 38, 'death4': 38}

    def harden(im, threshold=100):
        a = np.array(im.getchannel('A'))
        out = im.convert('RGB').convert('RGBA')
        out.putalpha(Image.fromarray(((a >= threshold) * 255).astype(np.uint8)))
        return out

    def outline(im, color=(10, 8, 8, 255)):
        a = np.array(im.getchannel('A')) > 0
        g = a.copy()
        g[1:, :] |= a[:-1, :]
        g[:-1, :] |= a[1:, :]
        g[:, 1:] |= a[:, :-1]
        g[:, :-1] |= a[:, 1:]
        arr = np.array(im)
        arr[g & ~a] = color
        return Image.fromarray(arr)

    def accent_split(im):
        rgb = np.array(im)[:, :, :3].astype(np.float32) / 255
        mx, mn = rgb.max(axis=2), rgb.min(axis=2)
        sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
        return np.where(((sat >= 0.4) & (mx >= 0.4)) | (mx >= 0.88), 0, 1)

    def save_png(im, path):
        if os.path.exists(path):
            with Image.open(path) as old:
                if old.size == im.size and np.array_equal(np.array(old.convert('RGBA')), np.array(im.convert('RGBA'))):
                    return
        im.save(path, optimize=True)

    meta = json.load(open(os.path.join(OUT_DIR, 'meta.json')))
    hold = set(HOLD)
    done = {}
    problems = []
    for mid, spec in REG.items():
        if mid not in meta:
            continue
        if want and mid not in want and spec['pack'] not in want and 'all' not in want:
            continue
        info = meta[mid]
        tiles = info.get('tiles', 1)
        cell = CANVAS * tiles
        smalls = []
        for name in info['frames']:
            src = Image.open(os.path.join(OUT_DIR, f'mon_{mid}_{name}.png')).convert('RGBA')
            a = np.array(src.getchannel('A'))
            edge = max(a[0, :].max(), a[:, 0].max(), a[:, -1].max())
            if edge > 100:
                problems.append(f'{mid} {name}: touches the edge of the picture')
            smalls.append(harden(src.resize((cell, cell), Image.Resampling.BOX)))
        strip = Image.new('RGBA', (cell * len(smalls), cell))
        for k, im in enumerate(smalls):
            strip.paste(im, (k * cell, 0))
        vis = np.array(strip)[:, :, 3] > 0
        which = accent_split(strip)
        pals = []
        for g, n in enumerate((16, 36)):
            px = np.array(strip)[:, :, :3][vis & (which == g)]
            if g == 0 and len(px):  # bright accents: every distinct colour counts once, so a small glow is not averaged into a big red cloak
                px = np.unique(px, axis=0)
            pals.append(Image.fromarray(px.reshape(1, -1, 3).astype(np.uint8), 'RGB').quantize(colors=n, method=Image.Quantize.MEDIANCUT) if len(px) else None)
        rows = math.ceil(len(smalls) / COLS)
        atlas = Image.new('RGBA', (COLS * cell, rows * cell), (0, 0, 0, 0))
        for k, im in enumerate(smalls):
            w = accent_split(im)
            q = np.zeros((cell, cell, 4), np.uint8)
            for g, pal in enumerate(pals):
                if pal is not None:
                    part = np.array(im.convert('RGB').quantize(palette=pal, dither=Image.Dither.NONE).convert('RGBA'))
                    q[w == g] = part[w == g]
            q[:, :, 3] = np.array(im.getchannel('A'))
            q[q[:, :, 3] == 0, :3] = 0
            atlas.paste(outline(Image.fromarray(q)), ((k % COLS) * cell, (k // COLS) * cell))
        pack_dir = os.path.join(CREATURE_DIR, f"monsters-{spec['pack']}")
        os.makedirs(pack_dir, exist_ok=True)
        save_png(atlas, os.path.join(pack_dir, f'{mid}.png'))
        done[mid] = (info, atlas)
        # Review: the sheet on a mid-grey floor, frame names under each frame.
        sc = 2 if tiles == 1 else 1
        lab = 12
        rv = Image.new('RGBA', (atlas.width * sc, rows * (cell * sc + lab) + 18), (92, 90, 86, 255))
        d = ImageDraw.Draw(rv)
        d.text((4, 3), f"{mid}  {spec['name']}  ({spec['pack']}, tiles {tiles}, size {spec['size']}, height {spec['height']})", fill=(255, 255, 230, 255))
        big = atlas.resize((atlas.width * sc, atlas.height * sc), Image.Resampling.NEAREST)
        for k, name in enumerate(info['frames']):
            x, y = (k % COLS) * cell * sc, (k // COLS) * cell
            rv.alpha_composite(big.crop((x, y * sc, x + cell * sc, y * sc + cell * sc)), (x, 18 + (k // COLS) * (cell * sc + lab)))
            d.text((x + 2, 18 + (k // COLS) * (cell * sc + lab) + cell * sc), name, fill=(235, 235, 220, 255))
        rv.save(os.path.join(OUT_DIR, f'review_{mid}.png'))
    for p in problems:
        print('WARNING', p)
    # The pack files: every finished monster of each pack.
    allmeta = meta
    for pack in PACKS:
        out = {'pack': f'monsters-{pack}', 'creatures': {}}
        for mid, spec in REG.items():
            if spec['pack'] != pack or mid not in allmeta or mid in hold:
                continue
            if not os.path.exists(os.path.join(CREATURE_DIR, f'monsters-{pack}', f'{mid}.png')):
                continue
            info = allmeta[mid]
            names = info['frames']
            sheet = {'file': f'{mid}.png', 'cols': COLS, 'tiles': info.get('tiles', 1), 'size': info['size'], 'height': info['height'],
                     'frames': names,
                     'ground': [round(1.5 + 7 * math.sin(math.radians(DEATH_ELEV[n])), 2) if n in DEATH_ELEV else 1.5 for n in names]}
            if spec['icon'] != 'idle_r0':
                sheet['icon'] = spec['icon']
            df = {'radius': spec['radius'], 'height': spec['hit'], 'stride': spec['stride'], 'painChance': spec['pain'],
                  'keepAway': spec['keep'], 'blood': spec['blood'], 'attacks': spec['attacks']}
            if spec['burst']:
                df['burst'] = spec['burst']
            if spec['swims']:
                df['swims'] = True
            for a in spec['attacks']:
                for s in a['steps']:
                    assert s['frame'] in names, f"{mid}: attack frame {s['frame']} is not in the sheet"
            entry = {'name': spec['name'], 'group': 'bosses' if spec['boss'] else pack, 'family': spec['family'], 'tags': spec['tags'],
                     'packs': spec['packs'], 'sheet': sheet, 'def': df, 'stats': spec['stats'], 'temper': spec['temper'], 'moves': spec['moves']}
            if spec['fly']:
                entry['fly'] = spec['fly']
            entry.update({'voice': spec['voice'], 'boss': spec['boss'], 'notes': spec['notes']})
            out['creatures'][mid] = entry
        path = os.path.join(CREATURE_DIR, f'monsters-{pack}.json')
        if out['creatures']:
            with open(path, 'w', newline='\n') as f:
                f.write(json.dumps(out, indent=1) + '\n')
    # A line-up of every finished monster at its true size next to the old enemies, to check scale.
    lineup = [m for m in REG if m in allmeta and m not in hold and (not want or m in want or REG[m]['pack'] in want or 'all' in want)]
    if lineup:
        ref = Image.open(os.path.join(ROOT, 'src', 'assets', 'builtin', 'enemies', 'zombie.png')).convert('RGBA').crop((0, 0, 64, 64))
        tiles_px = []
        for mid in lineup:
            info = allmeta[mid]
            t = info.get('tiles', 1)
            at = Image.open(os.path.join(CREATURE_DIR, f"monsters-{REG[mid]['pack']}", f'{mid}.png')).convert('RGBA')
            k = info['frames'].index(REG[mid]['icon'])
            cell = 64 * t
            fr = at.crop(((k % 8) * cell, (k // 8) * cell, (k % 8 + 1) * cell, (k // 8 + 1) * cell))
            px = max(1, round(cell * info['size'] / t))  # 64 px per map unit
            tiles_px.append((mid, fr.resize((px, px), Image.Resampling.NEAREST)))
        per = 12
        rows = [tiles_px[i:i + per] for i in range(0, len(tiles_px), per)]
        H = [max(64, max(im.height for _, im in r)) + 14 for r in rows]
        W = max(sum(im.width + 6 for _, im in r) + 70 for r in rows)
        img = Image.new('RGBA', (W, sum(H)), (92, 90, 86, 255))
        d = ImageDraw.Draw(img)
        y = 0
        for r, h in zip(rows, H):
            img.alpha_composite(ref, (2, y + h - 14 - 64))
            x = 70
            for mid, im in r:
                img.alpha_composite(im, (x, y + h - 14 - im.height))
                d.text((x, y + h - 12), mid[:14], fill=(240, 240, 220, 255))
                x += im.width + 6
            y += h
        img = img.resize((img.width * 2, img.height * 2), Image.Resampling.NEAREST)
        img.save(os.path.join(OUT_DIR, 'review_lineup.png'))
    print('SHEETS DONE', len(done))


HOLD = ()  # monsters left out of the pack files (not finished)

if __name__ == '__main__' or IN_BLENDER:
    if IN_BLENDER:
        blender_main()
    elif '--sheets' in sys.argv:
        args = [a for a in sys.argv[1:] if not a.startswith('--')]
        sheets_main(args[0].split(',') if args else [])
