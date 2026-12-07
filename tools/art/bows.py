"""
Original bows, crossbows, arrows and bolts for Simple FPS Maker, built from simple shapes in
code and rendered with Blender like the other weapons (no downloaded models, no asset
libraries, no reference images, no AI tools). It uses the shape helpers, lights, camera and
gloved hands of tools/art/models.py. Run with:

  blender --background --factory-startup --python tools/art/bows.py -- <outDir> [only]

[only] is a comma-separated list of weapon ids (shortbow, crossbow...), or the words bows,
crossbows, arrows (the arrows, bolts, quiver and bolt bundle), pickups (every lying item).
It writes full-size renders and bows.json to <outDir>; tools/art/bow_sprites.py turns them
into the game's pictures. See ASSET_LICENSES.md.

Bows are built in "bow space": the left hand's grip at the origin, +Y the way the arrow
flies, +Z up the upper limb, the arrow on the left (-X) side of the bow. The limbs are bent
by integrating a curvature along them; for a draw, the bend is solved so the string keeps
its length. Crossbows are built like the guns (+Y to the front, +Z up, the grip near the
origin), with the prod bent the same way.
"""
import json
import math
import os
import sys

os.environ['SFM_ART_LIB'] = '1'
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Euler, Matrix, Vector  # noqa: E402

import models as M  # noqa: E402  (shapes, lights, camera and hands; renders nothing on import)

R = math.radians
OUT, ONLY = M.OUT, M.ONLY
scene = M.scene
mat, box, cyl, ball, prism, empty, rod = M.mat, M.box, M.cyl, M.ball, M.prism, M.empty, M.rod
PREVIEW = os.environ.get('SFM_PREVIEW')  # quick low-resolution test renders
VIEW_SAMPLES = int(os.environ.get('SFM_SAMPLES', 48))

# --------------------------------------------------------------------- materials

WOOD_LIGHT = lambda: mat('bow_wood_light', (0.42, 0.24, 0.1), 0.0, 0.5)
WOOD_ASH = lambda: mat('bow_wood_ash', (0.55, 0.4, 0.22), 0.0, 0.55)
WOOD_MID = lambda: mat('bow_wood_mid', (0.3, 0.14, 0.055), 0.0, 0.45)
WOOD_DARKER = lambda: mat('bow_wood_darker', (0.12, 0.05, 0.02), 0.0, 0.45)
WOOD_RED = lambda: mat('bow_wood_red', (0.32, 0.07, 0.035), 0.0, 0.35)
YEW_HEART = lambda: mat('bow_yew_heart', (0.5, 0.2, 0.06), 0.0, 0.42)
YEW_SAP = lambda: mat('bow_yew_sap', (0.7, 0.55, 0.32), 0.0, 0.5)
HORN = lambda: mat('bow_horn', (0.62, 0.56, 0.44), 0.0, 0.3)
LEATHER = lambda: mat('bow_leather', (0.2, 0.085, 0.03), 0.0, 0.7)
LEATHER_DARK = lambda: mat('bow_leather_dark', (0.07, 0.035, 0.015), 0.0, 0.6)
CORD = lambda: mat('bow_cord', (0.55, 0.46, 0.32), 0.0, 0.85)
STRING = lambda: mat('bow_string', (0.82, 0.78, 0.68), 0.0, 0.6)
STRING_DARK = lambda: mat('bow_string_dark', (0.03, 0.035, 0.03), 0.0, 0.5)
SERVING = lambda: mat('bow_serving', (0.04, 0.04, 0.045), 0.0, 0.5)
CARBON = lambda: mat('bow_carbon', (0.018, 0.018, 0.02), 0.2, 0.35)
ANODIZED = lambda: mat('bow_anodized', (0.05, 0.055, 0.06), 0.7, 0.35)
ALU = lambda: mat('bow_alu', (0.5, 0.52, 0.55), 1.0, 0.3)
OLIVE_D = lambda: mat('bow_olive', (0.11, 0.13, 0.045), 0.0, 0.7)
CAMO_BROWN = lambda: mat('bow_camo_brown', (0.13, 0.075, 0.03), 0.0, 0.75)
CAMO_TAN = lambda: mat('bow_camo_tan', (0.36, 0.3, 0.15), 0.0, 0.75)
FUR = lambda: mat('bow_fur', (0.16, 0.11, 0.07), 0.0, 1.0)
PEARL = lambda: mat('bow_pearl', (0.72, 0.74, 0.82), 0.35, 0.28)
SILVER = lambda: mat('bow_silver', (0.75, 0.77, 0.82), 1.0, 0.18)
GOLD = lambda: mat('bow_gold', (0.85, 0.6, 0.2), 1.0, 0.25)
GLOW_BLUE = lambda: mat('bow_glow_blue', (0.45, 0.7, 1.0), 0.0, 0.4, emit=(0.45, 0.72, 1.0), strength=6.0)
GLOW_VIOLET = lambda: mat('bow_glow_violet', (0.6, 0.4, 1.0), 0.0, 0.4, emit=(0.62, 0.38, 1.0), strength=5.0)
GLOW_STRING = lambda: mat('bow_glow_string', (0.7, 0.85, 1.0), 0.0, 0.4, emit=(0.55, 0.75, 1.0), strength=2.5)
PIPE = lambda: mat('bow_pipe', (0.34, 0.35, 0.35), 0.85, 0.45)
RUST = lambda: mat('bow_rust', (0.2, 0.075, 0.03), 0.4, 0.85)
REBAR = lambda: mat('bow_rebar', (0.1, 0.07, 0.055), 0.6, 0.7)
TAPE = lambda: mat('bow_tape', (0.42, 0.43, 0.44), 0.3, 0.5)
TAPE_BLACK = lambda: mat('bow_tape_black', (0.03, 0.03, 0.03), 0.0, 0.55)
STEEL_B = lambda: mat('bow_steel', (0.55, 0.57, 0.6), 1.0, 0.25)
STEEL_DARK = lambda: mat('bow_steel_dark', (0.12, 0.125, 0.13), 0.9, 0.35)
BRASS_B = lambda: mat('bow_brass', (0.62, 0.44, 0.14), 1.0, 0.32)
BONE = lambda: mat('bow_bone', (0.75, 0.7, 0.58), 0.0, 0.45)
FEATHER_W = lambda: mat('bow_feather_white', (0.78, 0.76, 0.7), 0.0, 0.8)
FEATHER_G = lambda: mat('bow_feather_grey', (0.25, 0.25, 0.26), 0.0, 0.8)
FEATHER_R = lambda: mat('bow_feather_red', (0.55, 0.06, 0.03), 0.0, 0.7)
FEATHER_B = lambda: mat('bow_feather_brown', (0.3, 0.16, 0.06), 0.0, 0.8)
VANE_O = lambda: mat('bow_vane_orange', (0.85, 0.22, 0.02), 0.0, 0.45)
VANE_Y = lambda: mat('bow_vane_yellow', (0.8, 0.65, 0.05), 0.0, 0.45)
VANE_G = lambda: mat('bow_vane_green', (0.2, 0.45, 0.05), 0.0, 0.45)
VANE_W = lambda: mat('bow_vane_white', (0.85, 0.85, 0.82), 0.0, 0.45)
PIN_G = lambda: mat('bow_pin_green', (0.2, 1.0, 0.2), 0.0, 0.3, emit=(0.2, 1.0, 0.2), strength=5.0)
PIN_Y = lambda: mat('bow_pin_yellow', (1.0, 0.85, 0.1), 0.0, 0.3, emit=(1.0, 0.85, 0.1), strength=5.0)
PIN_R = lambda: mat('bow_pin_red', (1.0, 0.15, 0.05), 0.0, 0.3, emit=(1.0, 0.15, 0.05), strength=5.0)
LENS = lambda: mat('bow_lens', (0.05, 0.1, 0.14), 0.3, 0.05)

# --------------------------------------------------------------------- shapes


def sweep_geo(pts, side, widths, thicks, seg=12, power=2.6):
    """A tube round a 3-D centreline: `widths` across `side`, `thicks` across the other way.
    power > 2 squares the section off (2 = an ellipse)."""
    verts, faces = [], []
    n = len(pts)
    side = Vector(side).normalized()
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        nrm = t.cross(side)
        if nrm.length < 1e-6:
            nrm = t.orthogonal()
        nrm.normalize()
        sd = nrm.cross(t).normalized()
        for k in range(seg):
            th = math.tau * k / seg
            c, s = math.cos(th), math.sin(th)
            cx = math.copysign(abs(c) ** (2 / power), c)
            cz = math.copysign(abs(s) ** (2 / power), s)
            verts.append(p + sd * (widths[i] / 2 * cx) + nrm * (thicks[i] / 2 * cz))
    for i in range(n - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    faces.append(tuple(range(seg)))
    faces.append(tuple(range((n - 1) * seg, n * seg)))
    return verts, faces


def sweep(parent, pts, side, widths, thicks, m, seg=12, power=2.6, name='sweep', subsurf=0):
    n = len(pts)
    widths = widths if isinstance(widths, (list, tuple)) else [widths] * n
    thicks = thicks if isinstance(thicks, (list, tuple)) else [thicks] * n
    v, f = sweep_geo([Vector(p) for p in pts], side, widths, thicks, seg, power)
    return M.solid(name, v, f, m, parent, subsurf)


def wire(parent, pts, r, m, seg=8, name='wire'):
    """A round cord through points (string, cable, binding)."""
    pts = [Vector(p) for p in pts]
    d = pts[-1] - pts[0]
    d = d.normalized() if d.length > 1e-9 else Vector((0, 0, 1))
    side = min((Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))), key=lambda a: abs(a.dot(d)))
    return sweep(parent, pts, side, 2 * r, 2 * r, m, seg, 2.0, name)


def seg_line(a, b, n=2):
    a, b = Vector(a), Vector(b)
    return [a.lerp(b, i / (n - 1)) for i in range(n)]


def wrap_band(parent, centre, axis, r, width, m, seg=20, name='band'):
    """A band round a round part (tape, binding): a short wide cylinder along `axis`."""
    axis = Vector(axis).normalized()
    a, b = Vector(centre) - axis * width / 2, Vector(centre) + axis * width / 2
    return rod(parent, a, b, r, m=m, seg=seg, name=name)


def degrees_to(d, up='Z'):
    """The Euler angles, in degrees as the shape helpers take them, that turn +Y towards d."""
    return tuple(math.degrees(a) for a in Vector(d).to_track_quat('Y', up).to_euler())


def lerp3(a, b, t):
    return Vector(a).lerp(Vector(b), t)


# --------------------------------------------------------------------- limbs
# A limb is a curve in a plane: u forward (towards the target), v along the limb. It leaves
# its root at angle phi0 (degrees, + leaning back towards the archer) and turns by the
# curvature kappa(t) (1/m, + bends back; t = 0 at the root, 1 at the tip) plus b times the
# flex profile, b being how hard the string pulls.


def limb_uv(root, phi0, length, kappa, flex, b, n=28):
    u, v = root
    phi = R(phi0)
    ds = length / n
    pts = [(u, v)]
    for i in range(n):
        t = (i + 0.5) / n
        k = kappa(t) + b * flex(t)
        phi += k * ds / 2
        u -= math.sin(phi) * ds
        v += math.cos(phi) * ds
        phi += k * ds / 2
        pts.append((u, v))
    return pts


def solve_bend(tips_of, nock, length, step=0.25, hi=80.0):
    """The least bend b at which the string from tip to nock to tip has its braced length."""
    def total(b):
        up, lo = tips_of(b)
        return (up - nock).length + (lo - nock).length
    if total(0.0) <= length:
        return 0.0
    b = 0.0
    while b < hi and total(b + step) > length:
        b += step
    lo_b, hi_b = b, b + step
    for _ in range(30):
        mid = (lo_b + hi_b) / 2
        if total(mid) > length:
            lo_b = mid
        else:
            hi_b = mid
    return (lo_b + hi_b) / 2


# --------------------------------------------------------------------- arrows and bolts

ARROWS = {
    # shaft material, radius, head kind, head material, fletching materials (cock vane first), nock material
    'wood': dict(shaft=WOOD_ASH, r=0.0042, head='broad', headm=STEEL_B, fletch=(FEATHER_R, FEATHER_W, FEATHER_W), nock=HORN, vane='feather'),
    'yew': dict(shaft=WOOD_LIGHT, r=0.0045, head='bodkin', headm=STEEL_DARK, fletch=(FEATHER_W, FEATHER_G, FEATHER_G), nock=HORN, vane='feather'),
    'hunt': dict(shaft=WOOD_MID, r=0.0044, head='broad', headm=STEEL_B, fletch=(FEATHER_B, FEATHER_B, FEATHER_W), nock=LEATHER_DARK, vane='feather'),
    'carbon': dict(shaft=CARBON, r=0.0038, head='field', headm=ALU, fletch=(VANE_O, VANE_O, VANE_W), nock=VANE_O, vane='vane'),
    'fantasy': dict(shaft=PEARL, r=0.0042, head='leaf', headm=GLOW_BLUE, fletch=(GLOW_VIOLET, PEARL, PEARL), nock=SILVER, vane='feather'),
    'crude': dict(shaft=REBAR, r=0.0045, head='nail', headm=STEEL_DARK, fletch=(TAPE, TAPE, TAPE), nock=TAPE_BLACK, vane='tape'),
    'bolt': dict(shaft=WOOD_ASH, r=0.0062, head='bodkin', headm=STEEL_DARK, fletch=(FEATHER_R, FEATHER_R), nock=WOOD_DARKER, vane='bolt'),
    'bolt_heavy': dict(shaft=WOOD_LIGHT, r=0.0072, head='bodkin', headm=STEEL_B, fletch=(LEATHER, LEATHER), nock=STEEL_DARK, vane='bolt'),
    'bolt_steel': dict(shaft=ALU, r=0.0058, head='field', headm=STEEL_B, fletch=(VANE_G, VANE_G, VANE_W), nock=VANE_G, vane='vane'),
    'bolt_hunt': dict(shaft=CARBON, r=0.0055, head='broad', headm=STEEL_B, fletch=(VANE_O, VANE_O, VANE_Y), nock=VANE_O, vane='vane'),
    'bolt_fantasy': dict(shaft=SILVER, r=0.006, head='leaf', headm=GLOW_VIOLET, fletch=(GLOW_BLUE, PEARL), nock=GOLD, vane='bolt'),
    'bolt_crude': dict(shaft=REBAR, r=0.0065, head='nail', headm=STEEL_DARK, fletch=(TAPE, TAPE), nock=TAPE_BLACK, vane='tape'),
    'bolt_medieval': dict(shaft=WOOD_LIGHT, r=0.0065, head='bodkin', headm=STEEL_DARK, fletch=(WOOD_ASH, WOOD_ASH), nock=WOOD_DARKER, vane='bolt'),
    # the military bow's and the energy bow's arrows (added with those bows, tools/art/arms.py's pack)
    'military': dict(shaft=CARBON, r=0.0038, head='broad', headm=STEEL_DARK, fletch=(OLIVE_D, TAPE_BLACK, TAPE_BLACK), nock=OLIVE_D, vane='vane'),
    'energy': dict(shaft=lambda: mat('bow_energy_shaft', (0.75, 0.77, 0.8), 0.6, 0.3), r=0.004, head='leaf', headm=lambda: GLOW_CYAN(),
                   fletch=(lambda: GLOW_CYAN(), ALU, ALU), nock=lambda: GLOW_CYAN(), vane='vane'),
}


def build_arrow(parent, style, length, loc=(0, 0, 0), rot=(0, 0, 0), roll=0.0, name='arrow'):
    """An arrow (or bolt) from its nock at the origin along +Y, `length` to the tip."""
    s = ARROWS[style]
    root = empty(name, parent, loc, rot)
    spin = empty(name + '_spin', root, (0, 0, 0), (0, roll, 0))
    r = s['r']
    head_len = {'broad': 0.05, 'bodkin': 0.04, 'field': 0.025, 'leaf': 0.055, 'nail': 0.035}[s['head']]
    if s['vane'] in ('bolt', 'tape'):
        head_len *= 0.85
    shaft_end = length - head_len
    rod(spin, (0, 0.008, 0), (0, shaft_end + 0.004, 0), r, m=s['shaft'](), seg=10, name=name + '_shaft')
    # Nock: a short collar with a slot.
    rod(spin, (0, -0.002, 0), (0, 0.012, 0), r * 1.12, m=s['nock'](), seg=10, name=name + '_nock')
    hm = s['headm']()
    if s['head'] == 'broad':
        rod(spin, (0, shaft_end - 0.004, 0), (0, shaft_end + 0.014, 0), r * 1.1, m=hm, r2=r * 0.8, seg=10, name=name + '_ferrule')
        prof = [(shaft_end + 0.008, -0.011), (shaft_end + head_len, 0.0), (shaft_end + 0.008, 0.011), (shaft_end + 0.002, 0.007), (shaft_end + 0.002, -0.007)]
        for k in (0, 90):
            pr = prism(spin, prof, 0.0015, m=hm, bev=0, name=name + f'_blade{k}')
            pr.rotation_euler = Euler((0, R(k), 0), 'XYZ')
            # prism extrudes across X with the profile in (y, z): turn the second blade upright.
    elif s['head'] == 'bodkin':
        rod(spin, (0, shaft_end - 0.004, 0), (0, shaft_end + head_len, 0), r * 1.25, m=hm, r2=0.0004, seg=4, name=name + '_head')
    elif s['head'] == 'field':
        rod(spin, (0, shaft_end - 0.004, 0), (0, shaft_end + head_len * 0.7, 0), r * 1.05, m=hm, seg=12, name=name + '_point')
        rod(spin, (0, shaft_end + head_len * 0.7, 0), (0, shaft_end + head_len, 0), r * 1.05, m=hm, r2=0.0005, seg=12, name=name + '_tip')
    elif s['head'] == 'leaf':
        prof = [(shaft_end, -0.006), (shaft_end + head_len * 0.45, -0.011), (shaft_end + head_len, 0.0), (shaft_end + head_len * 0.45, 0.011), (shaft_end, 0.006)]
        for k in (0, 90):
            pr = prism(spin, prof, 0.002, m=hm, bev=0, name=name + f'_leaf{k}')
            pr.rotation_euler = Euler((0, R(k), 0), 'XYZ')
        rod(spin, (0, shaft_end - 0.006, 0), (0, shaft_end + 0.01, 0), r * 1.3, m=GOLD() if 'bolt' in style else SILVER(), seg=10, name=name + '_collar')
    elif s['head'] == 'nail':
        rod(spin, (0, shaft_end - 0.006, 0), (0, shaft_end + head_len, 0), r * 0.75, m=hm, r2=0.0003, seg=6, name=name + '_nail')
        rod(spin, (0, shaft_end - 0.016, 0), (0, shaft_end + 0.002, 0), r * 1.35, m=TAPE(), seg=10, name=name + '_wrap')
    # Fletching: two or three vanes round the back of the shaft, the first one (the cock vane) pointing -X.
    fl = s['fletch']
    n = len(fl)
    vlen = {'feather': 0.075, 'vane': 0.05, 'bolt': 0.05, 'tape': 0.06}[s['vane']] * (length / 0.5 if 'bolt' not in style and s['vane'] != 'tape' else 1.0)
    vlen = min(vlen, 0.09)
    h = {'feather': 0.013, 'vane': 0.011, 'bolt': 0.012, 'tape': 0.014}[s['vane']]
    y0 = 0.016
    for k, fm in enumerate(fl):
        ang = -90 + k * 360 / n
        if s['vane'] == 'feather':
            prof = [(y0, 0), (y0 + vlen, 0), (y0 + vlen * 0.9, h * 0.55), (y0 + vlen * 0.35, h), (y0 + vlen * 0.05, h * 0.85)]
        elif s['vane'] == 'vane':
            prof = [(y0, 0), (y0 + vlen, 0), (y0 + vlen * 0.75, h), (y0 + vlen * 0.2, h * 0.9)]
        elif s['vane'] == 'tape':
            prof = [(y0, 0), (y0 + vlen, 0), (y0 + vlen, h), (y0 + vlen * 0.1, h)]
        else:  # bolt: short stiff triangular vanes
            prof = [(y0, 0), (y0 + vlen, 0), (y0 + vlen * 0.15, h)]
        holder = empty(name + f'_vh{k}', spin, (0, 0, 0), (0, ang, 0))
        prism(holder, [(y, z + r * 0.8) for y, z in prof], 0.0012, m=fm(), bev=0, name=name + f'_vane{k}')
    return root


# --------------------------------------------------------------------- hands


def place_at(hand, P, U, N, C, D):
    """Like Hand.place, but the hand-space point C (and line D through it) goes to P (along U)."""
    e1 = (hand.S.to_3x3() @ Vector(D)).normalized()
    z = Vector((0, 0, 1))
    e2 = (z - z.dot(e1) * e1).normalized()
    U = Vector(U).normalized()
    N = Vector(N)
    f2 = (N - N.dot(U) * U).normalized()
    A = Matrix((e1, e2, e1.cross(e2))).transposed()
    B = Matrix((U, f2, U.cross(f2))).transposed()
    Q = (B @ A.transposed()).to_4x4()
    hand.M = Matrix.Translation(Vector(P)) @ Q @ hand.S @ Matrix.Translation(-Vector(C))
    hand.back = f2
    hand.U, hand.P = U, Vector(P)


HOOK = dict(fingers=[[4, 30, 62], [4, 32, 62], [6, 36, 60], [40, 80, 58]], spread=[-9, 2, 7, 11],
            thumb={'yaw': 18, 'pitch': -42, 'roll': -78, 'a': [12, 18]})
RELEASE = dict(fingers=[[2, 8, 6], [4, 12, 8], [8, 16, 10], [22, 34, 20]], spread=[-10, -2, 6, 12],
               thumb={'yaw': 30, 'pitch': -30, 'roll': -72, 'a': [6, 8]})


def hook_pose(hand, pose=HOOK):
    hand.fingers = [list(f) for f in pose['fingers']]
    hand.spread = list(pose['spread'])
    hand.thumb = dict(pose['thumb'], a=list(pose['thumb']['a']))


def hook_line(hand):
    """Where a string lies in the hooked fingers (hand space): the nock point between the index
    and middle fingers, and the line through the first-joint creases (towards the index)."""
    creases = []
    for i in range(3):
        fr = hand.finger_frames(i)
        r = hand.finger_radii(i)[2][0]
        creases.append(fr[2] @ Vector((0, -0.003, -r * 0.95)))
    C = (creases[0] + creases[1]) / 2
    D = (creases[0] - creases[2]).normalized()
    return C, D


def hook_string(hand, nock, up_dir, back, pose=HOOK):
    """Hook the string with three fingers, the arrow's nock between the index and middle finger;
    the thumb tucks in along the index finger."""
    hook_pose(hand, HOOK)
    C, D = hook_line(hand)
    place_at(hand, nock, up_dir, back, C, D)
    if pose is not HOOK:
        hook_pose(hand, pose)
    fr = hand.finger_frames(0)
    r = hand.finger_radii(0)[1][0]
    target = hand.M @ (fr[1] @ Vector((-r * 0.9, M.FINGERS[0][2][1] * (0.2 if pose is HOOK else 0.6), -r * 1.3)))
    hand.aim_thumb(target, M.WithCapsules(M.Obstacles([], hand.parent), hand.finger_capsules()))


def grip_hand(side, name, parent, obj_list, at, up, back, thumb=None, thumb_dir=None, trigger=None, cup=0.25, hug=30, gap=-0.0008, top=None):
    hand = M.Hand(side, name, parent, cup=cup)
    hand.place(at, up, back)
    obst = M.Obstacles(obj_list, parent)
    hand.hug_deg = 0
    if hug:
        hand.hug(obst, gap, hug)
    else:
        hand.press(obst, gap)
    hand.grip(obst, trigger=trigger, thumb=thumb, thumb_dir=thumb_dir, top=top)
    return hand


def hand_points(hand):
    """Points along the fingers and thumb (parent space) with their radii."""
    out = []
    for i in range(4):
        fr = hand.finger_frames(i)
        for k, (L, (r0, r1)) in enumerate(zip(M.FINGERS[i][2], hand.finger_radii(i))):
            for j in range(4):
                out.append((hand.M @ (fr[k] @ Vector((0, L * j / 3, 0))), _l(r0, r1, j / 3)))
    tf = hand.thumb_frames()
    for k in (1, 2):
        L = M.THUMB_LEN[k]
        r0, r1 = hand.thumb_radii()[k]
        for j in range(4):
            out.append((hand.M @ (tf[k] @ Vector((0, L * j / 3, 0))), _l(r0, r1, j / 3)))
    return out


def _l(a, b, t):
    return a + (b - a) * t


# --------------------------------------------------------------------- view helpers

BOW_SCALE = (1.25, 1.0, 1.15)  # chunkier than life, like the guns (models.py VIEW_SCALE)
X_R = -0.0185  # the arrow's line on the left of the bow


def start_view():
    M.clear_scene()
    M.lights_view()
    cam = M.camera_view()
    scene.render.resolution_x = M.VIEW_W
    scene.render.resolution_y = M.VIEW_H
    scene.render.resolution_percentage = 50 if PREVIEW else 100
    scene.cycles.samples = 12 if PREVIEW else VIEW_SAMPLES
    return cam


def frame_matrix(T, a, cant):
    """A bow-space frame whose +Y is a, its +Z up (turned by `cant` degrees, + top to the left)."""
    a = Vector(a).normalized()
    up = Vector((0, 0, 1))
    up = (up - up.dot(a) * a).normalized()
    up = Matrix.Rotation(R(-cant), 3, a) @ up
    x = a.cross(up)
    return Matrix((x, a, up)).transposed()


def cam_turn(yaw, pitch, roll=0.0):
    """A turn about the eye: yaw + to the left, pitch + up, roll + clockwise."""
    return (Matrix.Rotation(R(yaw), 4, 'Z') @ Matrix.Rotation(R(pitch), 4, 'X') @ Matrix.Rotation(R(roll), 4, 'Y'))


def set_matrix(ob, W):
    ob.matrix_basis = W
    bpy.context.view_layer.update()


def project(cam, ob, p):
    return M.project(cam, ob.matrix_world @ Vector(p))


def render_to(name):
    M.render(os.path.join(OUT, name))


# --------------------------------------------------------------------- bows
# Each bow: its handle, limb curve and taper, draw, arrow, and a function for its own parts.
# Sizes are a little smaller than life so a bow fits the view, as old shooters drew them.


def smooth_step(a, b, t):
    return M._smooth((t - a) / (b - a))


def k_const(k):
    return lambda t: k


def k_recurve(k, curl, start=0.62, end=0.9):
    """Bends back along the limb, then curls forwards near the tip."""
    return lambda t: k * (1 - smooth_step(start - 0.08, start + 0.08, t)) + curl * smooth_step(start, end, t)


def taper(a, b, n, power=1.0):
    return [a + (b - a) * (i / (n - 1)) ** power for i in range(n)]


def belly_of(d):
    """The in-plane side of a limb (direction d) that faces the archer (-Y)."""
    b = Vector((0, -d.z, d.y)).normalized()
    return -b if b.y > 0 else b


def bow_limbs(spec, b):
    """Upper and lower limb centrelines in bow space for bend b."""
    uv = limb_uv((spec.get('root_u', 0.0), spec['half']), spec['phi0'], spec['limb'], spec['rest'], spec['flex'], b)
    return [Vector((0, u, v)) for u, v in uv], [Vector((0, u, -v)) for u, v in uv]


def string_ends(spec, up, lo):
    """Where the string leaves each limb (on the belly near the tip, or round the cam)."""
    out = []
    for pts in (up, lo):
        if spec.get('cam'):
            t = pts[-1]
            out.append(t + Vector((0, -spec['cam'] * 0.95, 0)))
            continue
        i = len(pts) - 2
        d = (pts[i + 1] - pts[i - 1]).normalized()
        out.append(pts[i] + belly_of(d) * spec['th'][1] * 0.6)
    return out


def limb_mesh(parent, spec, pts, name):
    n = len(pts)
    w = taper(spec['w'][0], spec['w'][1], n, spec.get('w_pow', 1.0))
    t = taper(spec['th'][0], spec['th'][1], n)
    ob = sweep(parent, pts, (1, 0, 0), w, t, spec['limb_m'](), seg=12, power=spec.get('power', 2.6), name=name)
    for k, (m, off, scale) in enumerate(spec.get('layers', ())):
        # Laminations: a thinner copy of the limb, a little wider, showing on the edges.
        lp = []
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
            lp.append(p - belly_of(d) * t[i] * off)
        sweep(parent, lp, (1, 0, 0), [x * scale[0] for x in w], [x * scale[1] for x in t], m(), seg=12, power=spec.get('power', 2.6), name=f'{name}_layer{k}')
    return ob


def grip_mesh(parent, h, w, d, m, z0=0.0, back_bulge=0.004, name='grip'):
    """A rounded handle along Z (bow space), deeper front to back, fuller at the back."""
    G = Matrix.Translation((0, 0, z0)) @ Matrix.Rotation(R(90), 4, 'X')
    rings = []
    n = 14
    for i in range(n + 1):
        s = -h + 2 * h * i / n
        e = math.sqrt(max(0.0, 1 - (abs(s) / h) ** 6))
        k = 0.55 + 0.45 * e
        bulge = back_bulge * math.exp(-((s + 0.006) / (h * 0.55)) ** 2)
        rings.append((s, w / 2 * k, d / 2 * k, (lambda bb: (lambda th, s_: bb * max(0.0, math.sin(th)) ** 2))(bulge)))
    v, f = M.loft_geo(G, rings, seg=20)
    return M.solid(name, v, f, m, parent, 1)


def nock_tip(parent, pts, m, r=0.007, length=0.03, name='tipcap'):
    a = pts[-1]
    d = (pts[-1] - pts[-3]).normalized()
    return rod(parent, a - d * length * 0.7, a + d * length * 0.3, r, m=m, r2=r * 0.45, seg=10, name=name)


def stave(root, spec, up, lo, w_handle, t_handle, m, power=2.4, name='stave', seg=12):
    """A one-piece bow: the lower limb, the handle and the upper limb as one tapering piece."""
    whole = list(reversed(lo)) + up
    w, t = [], []
    for p in whole:
        a = (abs(p.z) - spec['half']) / spec['limb']
        if a < 0:
            w.append(w_handle)
            t.append(t_handle)
        else:
            w.append(_l(spec['w'][0], spec['w'][1], a ** spec.get('w_pow', 1.0)))
            t.append(_l(spec['th'][0], spec['th'][1], a))
    sweep(root, whole, (1, 0, 0), w, t, m, seg=seg, power=power, name=name)
    return whole, w, t


# ---- each bow's own parts: given (root, spec, upper limb, lower limb, draw), returns its handle


def parts_shortbow(root, spec, up, lo, f):
    stave(root, spec, up, lo, 0.026, 0.03, WOOD_LIGHT())
    grip = grip_mesh(root, 0.05, 0.03, 0.037, LEATHER(), name='grip')
    for z in (-0.052, 0.052):
        wrap_band(root, (0, 0, z), (0, 0, 1), 0.0172, 0.006, CORD(), name=f'whip{z}')
    for pts, nm in ((up, 'u'), (lo, 'l')):
        nock_tip(root, pts, WOOD_DARKER(), 0.0065, 0.025, name=f'tip_{nm}')
    return [grip]


def parts_longbow(root, spec, up, lo, f):
    whole, w, t = stave(root, spec, up, lo, 0.028, 0.036, YEW_HEART(), power=2.2, seg=14)
    # The pale sapwood on the back of the yew stave shows along its edges.
    back = []
    for i, p in enumerate(whole):
        d = (whole[min(i + 1, len(whole) - 1)] - whole[max(i - 1, 0)]).normalized()
        back.append(p - belly_of(d) * t[i] * 0.3)
    sweep(root, back, (1, 0, 0), [x * 1.04 for x in w], [x * 0.5 for x in t], YEW_SAP(), seg=14, power=2.2, name='sapwood')
    grip = grip_mesh(root, 0.055, 0.032, 0.04, mat('bow_grip_green', (0.07, 0.1, 0.05), 0.0, 0.8), name='grip')
    wrap_band(root, (0, 0, 0.058), (0, 0, 1), 0.0185, 0.004, CORD(), name='grip_top')
    for pts, nm in ((up, 'u'), (lo, 'l')):
        nock_tip(root, pts, HORN(), 0.0075, 0.045, name=f'horn_{nm}')
    return [grip]


def parts_recurve(root, spec, up, lo, f):
    # Laminated riser: dark wood, a pale stripe and a red stripe, with a shelf for the arrow.
    h = spec['half'] + 0.012
    prof = [(-0.018, -h), (0.01, -h + 0.02), (0.018, -0.06), (0.02, 0.0), (0.024, 0.05), (0.022, 0.12), (0.01, h), (-0.006, h), (-0.016, 0.13),
            (-0.022, 0.07), (-0.022, -0.07)]
    for k, (x, wdt, m) in enumerate(((-0.006, 0.009, WOOD_DARKER), (0.0, 0.004, WOOD_ASH), (0.0035, 0.003, WOOD_RED), (0.0075, 0.006, WOOD_DARKER))):
        prism(root, prof, wdt, (x, 0, 0), m=m(), bev=0.002, name=f'riser{k}')
    grip = grip_mesh(root, 0.05, 0.03, 0.038, WOOD_DARKER(), z0=-0.01, name='grip')
    box(root, (0.012, 0.03, 0.006), (X_R + 0.002, 0.004, 0.043), m=LEATHER_DARK(), bev=0.001, name='shelf')
    for pts, nm in ((up, 'u'), (lo, 'l')):
        cyl(root, 0.0075, 0.03, pts[1] + Vector((0, 0.002, 0)), m=STEEL_B(), seg=12, axis='X', name=f'limb_bolt_{nm}')
        limb_mesh(root, spec, pts, f'limb_{nm}')
    return [grip]


def parts_compound(root, spec, up, lo, f):
    # A machined riser: front and back bars joined by braces, with cut-outs between them.
    h = spec['half']
    m = ANODIZED()
    zs = [(-h + 2 * h * i / 16) for i in range(17)]
    sweep(root, [Vector((0, 0.012 + 0.03 * (1 - (z / h) ** 2), z)) for z in zs], (1, 0, 0), 0.022, 0.014, m, seg=8, power=4, name='riser_front')
    sweep(root, [Vector((0, -0.035 + 0.012 * (z / h) ** 2, z)) for z in zs], (1, 0, 0), 0.02, 0.012, m, seg=8, power=4, name='riser_back')
    for z0, z1 in ((0.08, 0.15), (-0.08, -0.15), (0.14, 0.19), (-0.14, -0.19)):
        p0 = Vector((0, 0.012 + 0.03 * (1 - (z0 / h) ** 2), z0))
        p1 = Vector((0, -0.035 + 0.012 * (z1 / h) ** 2, z1))
        sweep(root, [p0, p1], (1, 0, 0), 0.018, 0.009, m, seg=8, power=4, name=f'brace{z0}')
    for z in (h, -h):
        box(root, (0.03, 0.06, 0.024), (0, -0.02, z), m=m, bev=0.004, name=f'pocket{z}')
    grip = grip_mesh(root, 0.05, 0.03, 0.04, mat('bow_grip_rubber', (0.025, 0.025, 0.027), 0.0, 0.8), name='grip')
    box(root, (0.024, 0.07, 0.07), (0.0, -0.005, 0.088), m=m, bev=0.004, name='window_block')
    # Split limbs, cams on axles, the cables and the rod that holds them aside.
    for pts, nm in ((up, 'u'), (lo, 'l')):
        sgn = 1 if nm == 'u' else -1
        for x in (-0.011, 0.011):
            sweep(root, [p + Vector((x, 0, 0)) for p in pts], (1, 0, 0), taper(0.016, 0.011, len(pts)), taper(0.013, 0.009, len(pts)), CARBON(), seg=8, power=3, name=f'limb_{nm}{x}')
        cam = empty(f'cam_{nm}', root, pts[-1], (sgn * f * 150, 0, 0))
        prof = [(math.cos(a) * spec['cam'] * (1 + 0.22 * math.cos(a)), math.sin(a) * spec['cam'] * (1 + 0.12 * math.sin(a))) for a in [i / 16 * math.tau for i in range(16)]]
        prism(cam, prof, 0.008, m=ALU(), bev=0.0015, name=f'cam_disc_{nm}')
        prism(cam, [(y * 0.55, z * 0.55) for y, z in prof], 0.0095, m=STEEL_DARK(), bev=0.001, name=f'cam_hub_{nm}')
        cyl(cam, 0.0055, 0.032, (0, 0, 0), m=STEEL_DARK(), seg=10, axis='X', name=f'axle_{nm}')
    gx = 0.032
    rod(root, (0.004, -0.03, 0.03), (gx, -0.085, 0.03), 0.0035, m=CARBON(), seg=8, name='cable_guard')
    for a, b in ((up[-1], lo[-1]), (lo[-1], up[-1])):
        mid = Vector((gx, -0.085, 0.03 if a.z > 0 else -0.03))
        wire(root, [a + Vector((0.006, 0.006, 0)), mid, b + Vector((0.006, 0.016, 0))], 0.0012, STRING_DARK(), name='cable')
    # A stabiliser forward from the riser; a sight with three lit pins on the arrow side.
    rod(root, (0, 0.03, -0.065), (0, 0.24, -0.075), 0.008, m=CARBON(), seg=12, name='stabiliser')
    rod(root, (0, 0.24, -0.075), (0, 0.275, -0.076), 0.014, m=ANODIZED(), seg=14, name='stab_weight')
    sight = empty('sight', root, (-0.05, 0.065, 0.1))
    box(root, (0.05, 0.012, 0.012), (-0.024, 0.03, 0.1), m=m, bev=0.002, name='sight_arm')
    box(root, (0.008, 0.04, 0.012), (-0.048, 0.05, 0.1), m=m, bev=0.002, name='sight_bar')
    M.tube(sight, 0.021, 0.021, 0.005, 0.012, rot=(90, 0, 0), m=ANODIZED(), seg=20, name='pin_guard')
    for k, (z, pm) in enumerate(((0.009, PIN_G), (0.0, PIN_Y), (-0.009, PIN_R))):
        rod(sight, (0.019, 0, z), (0.002, 0, z), 0.0011, m=STEEL_DARK(), seg=6, name=f'pin{k}')
        ball(sight, 0.0024, (0.0015, 0, z), m=pm(), name=f'pin_dot{k}')
    box(root, (0.006, 0.022, 0.018), (X_R + 0.002, 0.0, 0.05), m=CARBON(), bev=0.001, name='rest')
    return [grip]


def parts_huntbow(root, spec, up, lo, f):
    stave(root, spec, up, lo, 0.027, 0.034, WOOD_DARKER(), power=2.5)
    # Camouflage patches painted on the limbs, olive tips.
    import random
    rnd = random.Random(7)
    for pts, nm in ((up, 'u'), (lo, 'l')):
        n = len(pts)
        for k in range(8):
            i = min(n - 3, int(2 + (n - 5) * (k + rnd.random() * 0.5) / 8))
            frac = i / (n - 1)
            wi = _l(spec['w'][0], spec['w'][1], frac) * 1.05
            ti = _l(spec['th'][0], spec['th'][1], frac) * 1.08
            m = (OLIVE_D, CAMO_TAN, CAMO_BROWN)[k % 3]()
            sweep(root, pts[i - 1:i + 2], (1, 0, 0), wi * rnd.uniform(0.75, 1.0), ti, m, seg=10, power=2.5, name=f'camo_{nm}{k}')
        sweep(root, pts[-5:], (1, 0, 0), taper(0.016, 0.0145, 5), taper(0.0122, 0.011, 5), OLIVE_D(), seg=10, name=f'tip_overlay_{nm}')
    grip = grip_mesh(root, 0.058, 0.032, 0.04, LEATHER(), name='grip')
    for k in range(5):
        z = -0.045 + k * 0.022
        for s in (-1, 1):
            rod(root, (-0.012, 0.0195, z - 0.008 * s), (0.012, 0.0195, z + 0.008 * s), 0.0014, m=LEATHER_DARK(), seg=6, name=f'lace{k}{s}')
    return [grip]


def parts_fantasybow(root, spec, up, lo, f):
    h = spec['half'] + 0.014
    prof = [(-0.016, -h), (0.008, -h + 0.03), (0.03, -0.05), (0.036, 0.0), (0.03, 0.06), (0.01, h - 0.02), (-0.016, h), (-0.022, 0.06), (-0.024, -0.06)]
    prism(root, prof, 0.02, m=PEARL(), bev=0.004, name='riser')
    for x in (-0.0105, 0.0105):
        sweep(root, [Vector((x, y, z)) for y, z in prof[:7]], (0, 0, 1), 0.003, 0.004, GOLD(), seg=6, power=2, name=f'riser_trim{x}')
    grip = grip_mesh(root, 0.05, 0.029, 0.037, mat('bow_grip_violet', (0.12, 0.05, 0.2), 0.0, 0.55), name='grip')
    gem = empty('gem', root, (0, 0.036, 0.085))
    M.flat(cyl(gem, 0.011, 0.016, (0, 0.006, 0), m=GLOW_VIOLET(), r2=0.002, seg=6, axis='Y', name='gem_front'))
    M.flat(cyl(gem, 0.011, 0.008, (0, -0.006, 0), m=GLOW_VIOLET(), r2=0.006, seg=6, axis='Y', name='gem_back'))
    M.point_light('gem_glow', root, (0, 0.06, 0.09), 0.25, (0.65, 0.45, 1.0), radius=0.02)
    for pts, nm in ((up, 'u'), (lo, 'l')):
        limb_mesh(root, spec, pts, f'limb_{nm}')
        n = len(pts)
        for x in (-1, 1):
            edge = [p + Vector((x * _l(spec['w'][0], spec['w'][1], i / (n - 1)) * 0.5, 0, 0)) for i, p in enumerate(pts)]
            sweep(root, edge[1:-1], (0, 1, 0), 0.003, 0.0038, GLOW_BLUE(), seg=6, power=2, name=f'edge_{nm}{x}')
        for k, i in enumerate((6, 11, 16, 21)):
            d = (pts[i + 1] - pts[i - 1]).normalized()
            b = belly_of(d)
            tt = _l(spec['th'][0], spec['th'][1], i / (n - 1))
            e = empty(f'rune_{nm}{k}', root, pts[i] + b * (tt * 0.5 + 0.0006))
            e.rotation_euler = Matrix(((-b).cross(d), -b, d)).transposed().to_euler()
            M.glyph(e, (k * 5 + (0 if nm == 'u' else 3)) % 12, 0, 0, 0.013, 0.0022, GLOW_BLUE(), name=f'rune_{nm}{k}')
        nock_tip(root, pts, SILVER(), 0.006, 0.04, name=f'tip_{nm}')
    return [grip]


def parts_crudebow(root, spec, up, lo, f):
    # Scrap timber for a handle, steel pipes for limbs with rebar strapped along them, all held
    # with duct tape and hose clamps; bent rebar hooks hold the cord.
    box(root, (0.034, 0.05, 0.22), (0, 0.006, 0), m=mat('bow_scrap_wood', (0.32, 0.22, 0.12), 0.0, 0.85), bev=0.003, name='block')
    grip = grip_mesh(root, 0.055, 0.036, 0.046, TAPE(), name='grip')
    for z in (-0.045, -0.015, 0.015, 0.045):
        wrap_band(root, (0, 0.0, z), (0, 0, 1), 0.0228, 0.005, TAPE_BLACK(), name=f'tape_ring{z}')
    for pts, nm in ((up, 'u'), (lo, 'l')):
        sweep(root, pts, (1, 0, 0), 0.024, 0.024, PIPE(), seg=14, power=2.0, name=f'pipe_{nm}')
        rebar = [p + Vector((0.016, 0.004, 0)) for p in pts[2:-3]]
        sweep(root, rebar, (0, 1, 0), 0.009, 0.009, REBAR(), seg=8, power=2.0, name=f'rebar_{nm}')
        for k in range(0, len(rebar) - 1, 3):
            q = rebar[k]
            d = (rebar[k + 1] - rebar[k]).normalized()
            wrap_band(root, q, d, 0.0055, 0.003, REBAR(), seg=8, name=f'rib_{nm}{k}')
        for k, i in enumerate((2, len(pts) // 2)):
            d = (pts[i + 1] - pts[i - 1]).normalized()
            wrap_band(root, pts[i] + Vector((0.006, 0, 0)), d, 0.021, 0.03, TAPE(), name=f'tape_{nm}{k}')
        tip = pts[-1]
        d = (pts[-1] - pts[-3]).normalized()
        b = belly_of(d)
        wire(root, [tip - d * 0.012, tip + d * 0.012, tip + d * 0.02 + b * 0.012, tip + d * 0.01 + b * 0.022], 0.0035, REBAR(), name=f'hook_{nm}')
        wrap_band(root, pts[1], d, 0.0148, 0.01, STEEL_B(), name=f'clamp_{nm}')
    return [grip]


# ---- the military bow and the sci-fi energy bow (added for tools/art/arms.py's arms-bows pack)
MIL_OLIVE = lambda: mat('bow_mil_olive', (0.085, 0.095, 0.05), 0.35, 0.5)
MIL_BLACK = lambda: mat('bow_mil_black', (0.025, 0.026, 0.024), 0.4, 0.45)
SCI_WHITE = lambda: mat('bow_sci_white', (0.72, 0.74, 0.77), 0.1, 0.35)
SCI_GREY = lambda: mat('bow_sci_grey', (0.12, 0.13, 0.15), 0.6, 0.35)
GLOW_CYAN = lambda: mat('bow_glow_cyan', (0.05, 0.6, 1.0), 0.0, 0.4, emit=(0.05, 0.62, 1.0), strength=2.6)
CYAN_STRING = lambda: mat('bow_cyan_string', (0.1, 0.7, 1.0), 0.0, 0.4, emit=(0.1, 0.7, 1.0), strength=2.2)


def parts_militarybow(root, spec, up, lo, f):
    """A take-down field bow: a machined olive riser with windows, a sight ring with one glowing pin,
    a short stabiliser, olive limbs bolted on, black tips."""
    h = spec['half'] + 0.012
    prof = [(-0.02, -h), (0.012, -h + 0.02), (0.02, -0.07), (0.022, 0.0), (0.026, 0.06), (0.022, 0.13), (0.01, h), (-0.008, h), (-0.018, 0.12),
            (-0.024, 0.06), (-0.024, -0.07)]
    prism(root, prof, 0.02, m=MIL_OLIVE(), bev=0.003, name='riser')
    for k, (z0, z1) in enumerate(((0.075, 0.12), (-0.12, -0.075))):
        box(root, (0.021, 0.018, z1 - z0), (0, 0.004, (z0 + z1) / 2), m=MIL_BLACK(), bev=0.002, name=f'window{k}')
    grip = grip_mesh(root, 0.05, 0.03, 0.038, MIL_BLACK(), z0=-0.01, name='grip')
    box(root, (0.012, 0.03, 0.006), (X_R + 0.002, 0.004, 0.043), m=MIL_BLACK(), bev=0.001, name='shelf')
    # the sight: a bar forward from the riser, a ring and one glowing pin
    box(root, (0.008, 0.08, 0.012), (0.012, 0.05, 0.085), m=MIL_BLACK(), bev=0.002, name='sight_bar')
    M.torus(root, 0.016, 0.0035, (0.014, 0.095, 0.085), (90, 0, 0), m=MIL_BLACK(), seg=20, seg2=8, name='sight_ring')
    rod(root, (0.03, 0.095, 0.085), (0.016, 0.095, 0.085), 0.0012, m=STEEL_B(), seg=6, name='sight_pin')
    ball(root, 0.0022, (0.0155, 0.095, 0.085), m=PIN_G(), name='sight_dot')
    # a short stabiliser forward from the lower riser
    rod(root, (0, 0.022, -0.05), (0, 0.2, -0.06), 0.0075, m=MIL_BLACK(), seg=10, name='stabiliser')
    rod(root, (0, 0.2, -0.06), (0, 0.23, -0.062), 0.012, m=MIL_BLACK(), seg=12, name='stabiliser_weight')
    for pts, nm in ((up, 'u'), (lo, 'l')):
        cyl(root, 0.0075, 0.03, pts[1] + Vector((0, 0.002, 0)), m=STEEL_DARK(), seg=12, axis='X', name=f'limb_bolt_{nm}')
        limb_mesh(root, spec, pts, f'limb_{nm}')
        nock_tip(root, pts, MIL_BLACK(), 0.0068, 0.04, name=f'tip_{nm}')
    return [grip]


def parts_energybow(root, spec, up, lo, f):
    """A science-fiction bow: a white angular riser round a glowing core, thin white limbs with glowing
    edges, emitter caps at the tips and a string of light."""
    h = spec['half'] + 0.014
    prof = [(-0.018, -h), (0.006, -h + 0.03), (0.034, -0.06), (0.04, 0.0), (0.034, 0.06), (0.006, h - 0.03), (-0.018, h), (-0.026, 0.05), (-0.026, -0.05)]
    prism(root, prof, 0.022, m=SCI_GREY(), bev=0.003, name='riser')
    for x in (-0.0112, 0.0112):
        sweep(root, [Vector((x, y * 0.92 + 0.004, z * 0.92)) for y, z in prof[:7]], (0, 0, 1), 0.0024, 0.004, GLOW_CYAN(), seg=6, power=2, name=f'riser_glow{x}')
    box(root, (0.024, 0.012, 0.05), (0, 0.028, 0.085), m=SCI_WHITE(), bev=0.002, name='core_housing')
    box(root, (0.0245, 0.006, 0.034), (0, 0.035, 0.085), m=GLOW_CYAN(), bev=0.001, name='core')
    grip = grip_mesh(root, 0.05, 0.029, 0.037, SCI_GREY(), name='grip')
    box(root, (0.012, 0.03, 0.006), (X_R + 0.002, 0.004, 0.045), m=SCI_GREY(), bev=0.001, name='shelf')
    M.point_light('core_glow', root, (0, 0.06, 0.09), 0.3, (0.35, 0.85, 1.0), radius=0.02)
    for pts, nm in ((up, 'u'), (lo, 'l')):
        limb_mesh(root, spec, pts, f'limb_{nm}')
        n = len(pts)
        for x in (-1, 1):
            edge = [p + Vector((x * _l(spec['w'][0], spec['w'][1], i / (n - 1)) * 0.5, 0, 0)) for i, p in enumerate(pts)]
            sweep(root, edge[2:-2], (0, 1, 0), 0.0026, 0.0036, GLOW_CYAN(), seg=6, power=2, name=f'edge_{nm}{x}')
        a = pts[-1]
        d = (pts[-1] - pts[-3]).normalized()
        rod(root, a - d * 0.03, a + d * 0.006, 0.008, m=SCI_GREY(), r2=0.006, seg=10, name=f'emitter_{nm}')
        ball(root, 0.0055, a + d * 0.008, m=GLOW_CYAN(), name=f'emitter_glow_{nm}')
    return [grip]


BOWS = {
    'shortbow': dict(name='Shortbow', parts=parts_shortbow, half=0.05, limb=0.29, phi0=8, rest=k_const(1.7), flex=lambda t: 1 - 0.45 * t,
                     w=(0.03, 0.012), th=(0.017, 0.009), draw=0.34, arrow=0.44, arrow_style='wood', string=STRING, string_r=0.0017),
    'longbow': dict(name='Longbow', parts=parts_longbow, half=0.06, limb=0.52, phi0=5, rest=k_const(1.0), flex=lambda t: 1 - 0.35 * t,
                    w=(0.031, 0.011), th=(0.024, 0.01), w_pow=1.2, draw=0.4, arrow=0.5, arrow_style='yew', string=STRING, string_r=0.0018),
    'recurve': dict(name='Recurve bow', parts=parts_recurve, half=0.17, limb=0.25, phi0=2, root_u=-0.008, rest=k_recurve(4.6, -13, 0.62, 0.95),
                    flex=lambda t: (1 - 0.5 * t) * (1 - smooth_step(0.6, 0.85, t)), limb_m=lambda: mat('bow_limb_black', (0.03, 0.028, 0.026), 0.0, 0.28),
                    layers=((WOOD_ASH, 0.0, (1.07, 0.45)),), w=(0.036, 0.016), th=(0.012, 0.008), draw=0.38, arrow=0.47, arrow_style='wood',
                    string=STRING_DARK, string_r=0.0016, shelf=0.047),
    'compound': dict(name='Compound bow', parts=parts_compound, half=0.2, limb=0.14, phi0=58, root_u=-0.02, rest=k_const(0.6), flex=lambda t: 1.0,
                     w=(0.03, 0.02), th=(0.013, 0.009), cam=0.026, let=0.2, draw=0.36, arrow=0.45, arrow_style='carbon', string=STRING_DARK,
                     string_r=0.0016, shelf=0.06, peep=True),
    'huntbow': dict(name='Hunting bow', parts=parts_huntbow, half=0.058, limb=0.33, phi0=-6, rest=k_recurve(2.8, -7, 0.72, 0.98),
                    flex=lambda t: (1 - 0.4 * t) * (1 - 0.7 * smooth_step(0.7, 0.9, t)), w=(0.03, 0.013), th=(0.018, 0.01), draw=0.37, arrow=0.46,
                    arrow_style='hunt', string=STRING_DARK, string_r=0.0017, silencers=True),
    'fantasybow': dict(name='Fantasy bow', parts=parts_fantasybow, half=0.13, limb=0.32, phi0=-14, root_u=0.004,
                       rest=lambda t: 0.5 + 7.5 * smooth_step(0.05, 0.25, t) * (1 - smooth_step(0.55, 0.7, t)) - 8 * smooth_step(0.72, 0.97, t),
                       flex=lambda t: (1 - 0.4 * t) * (1 - 0.6 * smooth_step(0.7, 0.9, t)), limb_m=PEARL, w=(0.03, 0.01), th=(0.014, 0.007),
                       draw=0.38, arrow=0.47, arrow_style='fantasy', string=GLOW_STRING, string_r=0.0015, shelf=0.05),
    'crudebow': dict(name='Improvised bow', parts=parts_crudebow, half=0.1, limb=0.27, phi0=18, root_u=-0.004, rest=k_const(0.15),
                     flex=lambda t: 2.2 * (1 - smooth_step(0.1, 0.6, t)) + 0.2, w=(0.024, 0.024), th=(0.024, 0.024), draw=0.34, arrow=0.44,
                     arrow_style='crude', string=CORD, string_r=0.0026),
    'militarybow': dict(name='Military bow', parts=parts_militarybow, half=0.16, limb=0.26, phi0=3, root_u=-0.008, rest=k_recurve(4.2, -12, 0.6, 0.95),
                        flex=lambda t: (1 - 0.5 * t) * (1 - smooth_step(0.6, 0.85, t)), limb_m=MIL_OLIVE, w=(0.036, 0.016), th=(0.012, 0.008),
                        draw=0.38, arrow=0.47, arrow_style='military', string=STRING_DARK, string_r=0.0016, shelf=0.047, frames='arms'),
    'energybow': dict(name='Sci-fi energy bow', parts=parts_energybow, half=0.14, limb=0.3, phi0=-4, root_u=0.002, rest=k_const(1.2),
                      flex=lambda t: 1 - 0.4 * t, limb_m=SCI_WHITE, w=(0.034, 0.012), th=(0.014, 0.008), draw=0.38, arrow=0.47, arrow_style='energy',
                      string=CYAN_STRING, string_r=0.0017, shelf=0.05, frames='arms'),
}

# How the bows sit in view. 'aim': the full-draw arrow tip at depth d on the screen centre,
# the arrow running back to the lower right (ax, az), the bow canted `cant` degrees to the
# left. 'low': the same turned down and left about the eye (drawn, not raised). 'rest': the
# bow held low on the left, seen from its right side, the grip at `grip`, the arrow along
# `dir`. A bow can change any of these with its own 'view'.
BOW_VIEW = {
    'aim': dict(d=0.8, ax=0.13, az=0.2, cant=9),
    'low': dict(d=0.8, ax=0.13, az=0.2, cant=15, yaw=5, pitch=-7),
    'rest': dict(grip=(-0.075, 0.56, -0.165), dir=(0.3, 1, 0.1), cant=20),
}
BOW_FRAMES = {
    # frame: (draw 0..1, arrow on the string?, string snapping forward?, pose (or two poses and a mix))
    'idle': (0.0, True, False, 'rest'),
    'draw1': (0.5, True, False, ('rest', 'low', 0.55)),
    'draw2': (1.0, True, False, 'low'),
    'fire1': (0.0, False, True, 'low'),
    'aim': (1.0, True, False, 'aim'),
}
# The bows added for tools/art/arms.py also have 'aimfire': the string just loosed while aiming.
ARMS_BOW_FRAMES = dict(BOW_FRAMES, aimfire=(0.0, False, True, 'aim'))


def frames_of_bow(spec):
    return ARMS_BOW_FRAMES if spec.get('frames') == 'arms' else BOW_FRAMES


def bow_pose(spec, name, tip_full):
    v = dict(BOW_VIEW[name], **spec.get('view', {}).get(name, {}))
    if name == 'rest':
        Rm = frame_matrix(None, Vector(v['dir']), v['cant'])
        return Matrix.Translation(Vector(v['grip'])) @ Rm.to_4x4()
    a = Vector((-v['ax'], 1.0, v['az'])).normalized()
    Rm = frame_matrix(None, a, v['cant'])
    W = Matrix.Translation(Vector((0, v['d'], 0)) - Rm @ tip_full) @ Rm.to_4x4()
    if 'yaw' in v:
        W = cam_turn(v['yaw'], v['pitch']) @ W
    return W


def mix_pose(W0, W1, t):
    l0, q0, _ = W0.decompose()
    l1, q1, _ = W1.decompose()
    return Matrix.LocRotScale(l0.lerp(l1, t), q0.slerp(q1, t), None)


LEFT_SHOULDER = Vector((-0.15, 0.08, -0.45))
RIGHT_FULL_ELBOW = Vector((0.34, -0.2, -0.12))  # out to the right and back past the cheek
HOOK_BACK = Vector((1, -0.45, -0.1))  # the back of the drawing hand, in bow space


def clear_children(ob):
    for c in list(ob.children_recursive):
        bpy.data.objects.remove(c, do_unlink=True)


def bow_left_hand(root, spec, up0, lo0):
    """Solve the left hand on the bow's handle (built at rest), then take the bow down again."""
    spec['parts'](root, spec, up0, lo0, 0.0)
    bpy.context.view_layer.update()
    hand = M.Hand('L', 'hand_l', root, cup=0.25)
    hand.place((0, 0, 0), (0, 0, 1), spec.get('lback', (-1, 0.3, 0)))
    obst = M.Obstacles([o for o in root.children_recursive if o.type == 'MESH'], root)
    hand.hug(obst, -0.0008, 30)
    hand.grip(obst, thumb='fist')
    clear_children(root)
    return hand


def arrow_line(spec, nock_y, z_r):
    """The nock point, the arrow's direction (it rests on the left of the bow) and its tip."""
    N = Vector((0, nock_y, z_r))
    d = (Vector((X_R, 0.0, z_r)) - N).normalized()
    return N, d, N + d * spec['arrow']


def place_arrow(root, style, length, N, d, name='arrow'):
    a = build_arrow(root, style, length, name=name)
    a.location = N
    a.rotation_euler = d.to_track_quat('Y', 'Z').to_euler()
    return a


def bow_string(root, spec, tu, tl, N, f):
    sm, r = spec['string'](), spec['string_r']
    wire(root, [tu, N], r, sm, name='string_up')
    wire(root, [N, tl], r, sm, name='string_down')
    for a, nm in ((tu, 'u'), (tl, 'l')):
        d = (a - N).normalized()
        wire(root, [N, N + d * 0.035], r * 1.6, SERVING(), name=f'serving_{nm}')
    if spec.get('peep'):
        d = (tu - N).normalized()
        p = N + d * 0.075
        peep = empty('peep', root, p)
        peep.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        M.tube(peep, 0.0065, 0.0065, 0.0028, 0.004, rot=(90, 0, 0), m=STRING_DARK(), seg=14, name='peep_ring')
    if spec.get('silencers'):
        for a, nm in ((tu, 'u'), (tl, 'l')):
            p = a + (N - a).normalized() * 0.09
            ball(root, 0.0095, p, scale=(1.2, 1.0, 1.25), m=FUR(), name=f'silencer_{nm}')


def bow_scene(bid, frame):
    """Builds one frame of a bow in first person. Returns (camera, root, muzzle, aim or None)."""
    spec = BOWS[bid]
    f, with_arrow, snap, pose = frames_of_bow(spec)[frame]
    raised = pose == 'aim'
    cam = start_view()
    holder = empty('holder', None, (0, 0, 0))
    holder.scale = BOW_SCALE
    root = empty('bow', holder)
    up0, lo0 = bow_limbs(spec, 0.0)
    tu0, tl0 = string_ends(spec, up0, lo0)
    left = bow_left_hand(root, spec, up0, lo0)
    # The arrow lies on the shelf, or on the top of the bow hand.
    style = spec['arrow_style']
    top = max((p.z + r for p, r in hand_points(left) if abs(p.x - X_R) < r + 0.007 and -0.035 < p.y < 0.035), default=0.0)
    z_r = max(spec.get('shelf', 0.0), top + ARROWS[style]['r'] + 0.0006)
    brace_y = tu0.y + (tl0.y - tu0.y) * (tu0.z - z_r) / (tu0.z - tl0.z)
    nock_y = brace_y + (-spec['draw'] - brace_y) * f
    N, d, tip = arrow_line(spec, nock_y, z_r)
    Nf, df, tip_full = arrow_line(spec, -spec['draw'], z_r)
    # Bend the limbs until the string, pulled to the nock, keeps its length.
    length = (tu0 - tl0).length + spec.get('let', 0.0) * f

    def tips_of(b):
        u, l = bow_limbs(spec, b)
        return string_ends(spec, u, l)

    b = solve_bend(tips_of, N, length) if f > 0 else 0.0
    up, lo = bow_limbs(spec, b)
    tu, tl = string_ends(spec, up, lo)
    spec['parts'](root, spec, up, lo, f)
    if snap:  # just loosed: the string flies forward past its rest
        bow_string(root, spec, tu, tl, Vector((0, brace_y + 0.028, z_r * 0.5)), 0.0)
    else:
        bow_string(root, spec, tu, tl, N, f)
    if with_arrow:
        place_arrow(root, style, spec['arrow'], N, d)
    # Where the bow sits in view.
    if isinstance(pose, tuple):
        W = mix_pose(bow_pose(spec, pose[0], tip_full), bow_pose(spec, pose[1], tip_full), pose[2])
    else:
        W = bow_pose(spec, pose, tip_full)
    if snap:  # the bow tips forward a little as the string goes
        W = W @ Matrix.Rotation(R(-4), 4, 'X')
    set_matrix(root, W)
    Wi = W.inverted()
    # The drawing hand: three fingers hooked on the string round the nock.
    right = M.Hand('R', 'hand_r', root)
    if snap:
        su, sd = (tu0 - Nf).normalized(), (tl0 - Nf).normalized()
        hook_string(right, Nf, (su - sd).normalized(), HOOK_BACK, RELEASE)
        right.M = Matrix.Translation(Vector((0.012, -0.03, -0.01))) @ right.M
        fe = 1.0
    else:
        su, sd = (tu - N).normalized(), (tl - N).normalized()
        hook_string(right, N, (su - sd).normalized(), HOOK_BACK)
        fe = f
    Nh = W @ (Nf if snap else N)
    elbow = (Nh + Vector((0.1, -0.3, -0.24))).lerp(RIGHT_FULL_ELBOW, fe)
    right.build(Wi @ elbow, seed=2)
    g = W @ Vector((0, 0, 0))
    left.build(Wi @ (g + (LEFT_SHOULDER - g).normalized() * 0.3), seed=1)
    bpy.context.view_layer.update()
    muzzle = project(cam, root, tip if with_arrow else tip_full)
    return cam, root, muzzle, (project(cam, root, tip_full if snap else tip) if raised else None)


def render_bow(bid, meta):
    info = {}
    for frame in frames_of_bow(BOWS[bid]):
        if ONLY and any(o.startswith(bid + ':') for o in ONLY) and f'{bid}:{frame}' not in ONLY:
            continue
        cam, root, muzzle, aim = bow_scene(bid, frame)
        info[frame] = {'muzzle': muzzle}
        if aim is not None:
            info[frame]['aim'] = aim
        M.render_with_ids(os.path.join(OUT, f'view_{bid}_{frame}.png'))
        print(f'BOW {bid} {frame} muzzle {[round(v, 3) for v in muzzle]}' + (f' aim {[round(v, 3) for v in aim]}' if aim else ''))
    meta.setdefault(bid, {}).update(info)  # a partial run keeps the other frames


# --------------------------------------------------------------------- crossbows
# Built like the guns: +Y to the front, +Z up, the pistol grip under the origin. The prod is
# a pair of limbs bent in the flat (X, Y) plane by the same curvature model as the bows; the
# string runs at the height of the bolt, `z_s`, from tip to tip, or back to the nut when
# cocked. Every crossbow has a grip and trigger where the rifle has them, and a fore-stock
# where the rifle's handguard is, so the rifle's way of holding it fits.

RIFLE_GRIP = [(-0.03, 0.005), (0.005, 0.005), (-0.01, -0.08), (-0.045, -0.085)]
RIFLE_GUARD = [(0.0, -0.024), (0.042, -0.024), (0.047, -0.013), (0.047, 0.005)]
PISTOL_GRIP = [(-0.03, 0.022), (0.01, 0.022), (0.0, -0.07), (-0.045, -0.075)]
PISTOL_GUARD = [(0.004, -0.005), (0.042, -0.005), (0.047, 0.004), (0.045, 0.021)]
HOLD_R = dict(at=(0, -0.024, -0.057), up=(0, 0.169, 0.986), back=(1, -0.3, 0), elbow=(0.08, -0.3, -0.26), trigger=(0, 0.017, -0.006),
              thumb=(-0.026, -0.012, 0.004), thumb_dir=(0, 1, 0.1), hug=0)
HOLD_L = dict(at=(0, 0.3, 0.032), up=(-0.4, 0.92, 0), back=(0.1, 0, -1), elbow=(-0.2, 0.1, -0.2), thumb=(-0.031, 0.35, 0.032), thumb_dir=(0, 1, 0.1), cup=0.3)
HOLD_PISTOL = dict(at=(0, -0.017, -0.031), up=(0, 0.131, 0.991), back=(1, -0.3, 0), elbow=(0.08, -0.3, -0.22), trigger=(0, 0.019, 0.008),
                   thumb=(-0.025, 0.004, 0.023), thumb_dir=(0, 1, 0.15), hug=0)


def xb_grip(root, m, guard_m=None, grip=RIFLE_GRIP, guard=RIFLE_GUARD, trig=(0.021, 0.004, -0.015), thick=0.028, trigger=True):
    prism(root, grip, thick, m=m, bev=0.004, name='grip')
    if not trigger:
        return
    for k, (a, b) in enumerate(zip(guard, guard[1:])):
        M.bar(root, a, b, 0.012, 0.0045, guard_m or m, f'guard{k}')
    y, zt, zb = trig
    mid = (zt + zb) / 2
    prism(root, [(y - 0.0025, zt), (y + 0.0025, zt), (y + 0.003, mid), (y + 0.0055, zb), (y + 0.002, zb), (y - 0.0015, mid)], 0.006, m=STEEL_DARK(),
          bev=0.0008, name='trigger')


def prod_limbs(spec, b):
    """The right and left prod limbs (gun space) for bend b."""
    uv = limb_uv((spec['prod_y'], spec['prod_root']), spec['prod_phi'], spec['prod_len'], spec['prod_k'], spec['prod_flex'], b)
    z = spec['z_s'] + spec.get('prod_dz', 0.0)
    return [Vector((v, u, z)) for u, v in uv], [Vector((-v, u, z)) for u, v in uv]


def prod_ends(spec, right, left):
    out = []
    for pts in (right, left):
        if spec.get('cam'):
            out.append(pts[-1] + Vector((0, -spec['cam'] * 0.95, -spec.get('prod_dz', 0.0))))
            continue
        i = len(pts) - 2
        d = (pts[i + 1] - pts[i - 1]).normalized()
        n = Vector((-d.y, d.x, 0)).normalized()
        if n.y > 0:
            n = -n
        out.append(pts[i] + n * spec['prod_th'][1] * 0.6 - Vector((0, 0, spec.get('prod_dz', 0.0))))
    return out


def prod_path(spec, draw, ends):
    """The string's corners between the two tips for a draw state."""
    tr, tl = ends
    z = spec['z_s']
    if draw == 'cocked':
        return [tl, Vector((0, spec['nut_y'], z)), tr]
    if isinstance(draw, tuple):  # pulled back at one point by a hand or a claw: (x, y)
        x, y = draw
        if abs(x) < 0.01:
            return [tl, Vector((0, y, z)), tr]
        return [tl, Vector((-0.022, y, z)), Vector((x, y, z)), tr]
    return [tl, tr]


def path_len(pts):
    return sum((b - a).length for a, b in zip(pts, pts[1:]))


def xb_prod(root, spec, draw):
    """Bend the prod until the string, drawn as `draw` says, keeps its length; build both."""
    r0, l0 = prod_limbs(spec, 0.0)
    e0 = prod_ends(spec, r0, l0)
    length = (e0[0] - e0[1]).length
    f = 0.0 if draw == 'brace' else (1.0 if draw == 'cocked' else 0.55)
    length += spec.get('let', 0.0) * f
    b = 0.0
    if draw != 'brace':
        def total(bb):
            r, l = prod_limbs(spec, bb)
            return path_len(prod_path(spec, draw, prod_ends(spec, r, l)))
        if total(0.0) > length:
            while b < 80 and total(b + 0.25) > length:
                b += 0.25
            lo_b, hi_b = b, b + 0.25
            for _ in range(30):
                mid = (lo_b + hi_b) / 2
                if total(mid) > length:
                    lo_b = mid
                else:
                    hi_b = mid
            b = (lo_b + hi_b) / 2
    right, left = prod_limbs(spec, b)
    ends = prod_ends(spec, right, left)
    n = len(right)
    w = taper(spec['prod_w'][0], spec['prod_w'][1], n)
    t = taper(spec['prod_th'][0], spec['prod_th'][1], n)
    for pts, nm in ((right, 'r'), (left, 'l')):
        if spec.get('prod_build'):
            spec['prod_build'](root, spec, pts, nm, f)
        else:
            sweep(root, pts, (0, 0, 1), w, t, spec['prod_m'](), seg=12, power=3.0, name=f'prod_{nm}')
    path = prod_path(spec, draw, ends)
    sm, r = spec['string'](), spec['string_r']
    for k, (a, c) in enumerate(zip(path, path[1:])):
        wire(root, [a, c], r, sm, name=f'string{k}')
    return right, left, path, f


def xb_bolt(root, spec, y=None, name='bolt'):
    y = spec['nut_y'] - 0.004 if y is None else y
    style = spec['bolt_style']
    roll = 0.0 if len(ARROWS[style]['fletch']) == 2 else -90.0
    return build_arrow(root, style, spec['bolt_len'], loc=(0, y, spec['z_s']), roll=roll, name=name)


def bolt_tip(spec):
    return Vector((0, spec['nut_y'] - 0.004 + spec['bolt_len'], spec['z_s']))


def nut(root, spec, m=None, cocked=True):
    """The latch that holds the string: a round nut in a block on top of the stock."""
    y, z = spec['nut_y'], spec['z_s']
    box(root, (0.034, 0.034, 0.012), (0, y - 0.016, z - 0.012), m=m or STEEL_DARK(), bev=0.002, name='nut_block')
    cyl(root, 0.009, 0.026, (0, y - 0.006, z - 0.002), m=BONE() if spec.get('bone_nut') else STEEL_B(), seg=14, axis='X', name='nut')


def groove(root, spec, y0, y1, m=None):
    box(root, (0.008, y1 - y0, 0.003), (0, (y0 + y1) / 2, spec['z_s'] - spec.get('bolt_r', 0.006) - 0.0005), m=m or mat('bow_groove', (0.02, 0.02, 0.02), 0.0, 0.6), bev=0, name='groove')


def side_profile(root, pts, thick, m, name, x=0.0, bev=0.004):
    return prism(root, pts, thick, (x, 0, 0), m=m, bev=bev, name=name)


# ---- each crossbow's body: (root, spec, state) -> anchors it adds (crank knob, lever handle...)


def body_crossbow(root, spec, st):
    wood = mat('bow_walnut', (0.19, 0.085, 0.035), 0.0, 0.42)
    # Butt, wrist and fore-stock in one walnut profile; the top is flat at the bolt's groove.
    side_profile(root, [(-0.33, 0.05), (-0.33, -0.065), (-0.29, -0.068), (-0.08, 0.0), (-0.03, 0.005), (0.42, 0.007), (0.44, 0.02), (0.44, 0.058),
                        (0.08, 0.058), (-0.05, 0.062), (-0.2, 0.062)], 0.038, wood, 'stock')
    box(root, (0.042, 0.24, 0.05), (0, 0.3, 0.032), m=wood, bev=0.006, name='fore')
    box(root, (0.04, 0.02, 0.12), (0, -0.335, -0.004), m=LEATHER_DARK(), bev=0.004, name='butt_pad')
    xb_grip(root, wood, STEEL_DARK())
    groove(root, spec, spec['nut_y'], 0.44)
    nut(root, spec)
    # Steel bridle holding the prod, a rear peep and a front post.
    box(root, (0.05, 0.03, 0.05), (0, spec['prod_y'] - 0.005, spec['z_s'] - 0.01), m=STEEL_DARK(), bev=0.003, name='bridle')
    box(root, (0.006, 0.012, 0.03), (0, 0.0, 0.085), m=STEEL_DARK(), bev=0.001, name='rear_post')
    M.tube(root, 0.008, 0.008, 0.003, 0.004, (0, 0.0, spec['sight'][0][1]), rot=(90, 0, 0), m=STEEL_DARK(), seg=16, name='peep')
    box(root, (0.004, 0.008, 0.032), (0, 0.43, spec['sight'][1][1] - 0.014), m=STEEL_DARK(), bev=0.001, name='front_post')
    return {}


def body_heavyxbow(root, spec, st):
    wood = WOOD_DARKER()
    side_profile(root, [(-0.34, 0.055), (-0.34, -0.075), (-0.3, -0.078), (-0.08, 0.0), (-0.03, 0.005), (0.46, 0.006), (0.5, 0.02), (0.5, 0.06),
                        (0.08, 0.06), (-0.05, 0.068), (-0.2, 0.068)], 0.046, wood, 'stock')
    box(root, (0.042, 0.24, 0.05), (0, 0.3, 0.032), m=wood, bev=0.006, name='fore')
    for y in (-0.25, 0.16, 0.44):
        box(root, (0.05, 0.012, 0.062), (0, y, 0.03), m=STEEL_DARK(), bev=0.002, name=f'band{y}')
    xb_grip(root, wood, STEEL_DARK())
    groove(root, spec, spec['nut_y'], 0.5)
    nut(root, spec)
    box(root, (0.07, 0.05, 0.07), (0, spec['prod_y'] - 0.01, spec['z_s'] - 0.012), m=STEEL_DARK(), bev=0.004, name='bridle')
    for x in (-0.03, 0.03):
        cyl(root, 0.007, 0.08, (x, spec['prod_y'] - 0.01, spec['z_s'] - 0.012), m=STEEL_B(), seg=8, axis='Z', name=f'bridle_pin{x}')
    # The cranequin: a gear case on the right of the stock, a crank with a knob, a toothed rack on top.
    case = (0.04, 0.13, 0.03)
    cyl(root, 0.034, 0.03, case, m=STEEL_DARK(), seg=24, axis='X', bev=0.003, name='gear_case')
    cyl(root, 0.022, 0.034, case, m=BRASS_B(), seg=16, axis='X', name='gear_hub')
    ang = R(st.get('crank', 0.0) * 300)
    arm_end = Vector(case) + Vector((0.024, -math.sin(ang) * 0.07, math.cos(ang) * 0.07 * -1))
    rod(root, Vector(case) + Vector((0.022, 0, 0)), arm_end, 0.006, m=STEEL_DARK(), seg=10, name='crank_arm')
    knob_c = arm_end + Vector((0.035, 0, 0))
    rod(root, arm_end, knob_c + Vector((0.025, 0, 0)), 0.004, m=STEEL_DARK(), seg=8, name='crank_axle')
    cyl(root, 0.0105, 0.05, knob_c, m=WOOD_MID(), seg=14, axis='X', bev=0.003, name='crank_knob')
    # The rack runs from the gear case along the right of the stock; its claw reaches over to the string.
    rack_y = st.get('rack', spec['nut_y'] + 0.012)
    rack_len = 0.17
    xr = 0.03
    box(root, (0.012, rack_len, 0.012), (xr, rack_y - rack_len / 2, spec['z_s'] + 0.002), m=STEEL_B(), bev=0.001, name='rack')
    for k in range(9):
        box(root, (0.008, 0.006, 0.006), (xr + 0.002, rack_y - 0.012 - k * 0.017, spec['z_s'] + 0.01), m=STEEL_DARK(), bev=0, name=f'rack_tooth{k}')
    box(root, (xr + 0.012, 0.012, 0.01), (xr / 2 - 0.004, rack_y + 0.004, spec['z_s'] + 0.006), m=STEEL_DARK(), bev=0.001, name='claw')
    box(root, (0.008, 0.014, 0.05), (0, -0.02, spec['sight'][0][1] - 0.02), m=STEEL_DARK(), bev=0.001, name='rear_sight')
    box(root, (0.005, 0.01, 0.05), (0, 0.48, spec['sight'][1][1] - 0.022), m=STEEL_DARK(), bev=0.001, name='front_post')
    return {'knob': knob_c}


def body_repeater(root, spec, st):
    lac = mat('bow_lacquer', (0.28, 0.05, 0.03), 0.0, 0.28)
    z = spec['z_s']
    side_profile(root, [(-0.3, 0.05), (-0.3, -0.05), (-0.1, -0.004), (-0.03, 0.005), (0.4, 0.007), (0.42, 0.02), (0.42, 0.058), (-0.2, 0.06)],
                 0.036, lac, 'stock')
    box(root, (0.042, 0.24, 0.05), (0, 0.29, 0.032), m=lac, bev=0.006, name='fore')
    xb_grip(root, lac, STEEL_DARK())
    groove(root, spec, spec['nut_y'], 0.42)
    box(root, (0.046, 0.03, 0.05), (0, spec['prod_y'] - 0.005, z - 0.012), m=STEEL_DARK(), bev=0.003, name='bridle')
    # The magazine: a box on top holding a stack of short bolts; it slides forward with the lever
    # to catch the string, and its back holds the string when drawn.
    lv = st.get('lever', 0.0)
    slide = empty('magazine', root, (0, lv * 0.1, 0))
    y0, y1, zt = spec['nut_y'], spec['nut_y'] + 0.25, z + 0.07
    box(slide, (0.036, y1 - y0, zt - z - 0.004), (0, (y0 + y1) / 2, (zt + z + 0.004) / 2), m=lac, bev=0.003, name='mag_box')
    box(slide, (0.016, y1 - y0 - 0.03, 0.004), (0, (y0 + y1) / 2 + 0.01, zt + 0.0005), m=mat('bow_mag_dark', (0.03, 0.02, 0.02), 0.0, 0.8), bev=0.0, name='mag_mouth')
    for y in (y0 + 0.02, y1 - 0.02):
        box(slide, (0.04, 0.012, zt - z), (0, y, (zt + z) / 2 + 0.001), m=BRASS_B(), bev=0.0015, name=f'mag_band{y}')
    build_arrow(slide, spec['bolt_style'], spec['bolt_len'] * 0.95, loc=(0, y0 + 0.012, zt - 0.004), roll=0, name='mag_bolt')
    # Sights on the magazine's top: a notch at the back, a bead at the front.
    (ys0, zs), (ys1, _) = spec['sight']
    for x in (-0.0055, 0.0055):
        box(slide, (0.004, 0.006, zs - zt + 0.004), (x, ys0, (zs + zt) / 2), m=BRASS_B(), bev=0.0, name=f'notch{x}')
    box(slide, (0.003, 0.006, zs - zt), (0, ys1, (zs + zt) / 2 - 0.002), m=BRASS_B(), bev=0.0, name='bead_post')
    ball(slide, 0.0032, (0, ys1, zs - 0.002), m=BRASS_B(), name='bead')
    # The lever: pivots under the front of the stock, two arms up either side to a cross handle
    # just behind the magazine.
    pivot = Vector((0, 0.36, -0.002))
    lever = empty('lever', root, pivot, (-lv * 24, 0, 0))
    handle = Vector((0, y0 - 0.03 - pivot.y, z + 0.004 - pivot.z))
    for x in (-0.026, 0.026):
        M.bar(lever, (0.0, 0.0), (handle.y, handle.z), 0.006, 0.01, STEEL_DARK(), f'lever_side{x}').location.x = x
    cyl(lever, 0.0095, 0.062, handle, m=WOOD_DARKER(), seg=14, axis='X', bev=0.003, name='lever_handle')
    bpy.context.view_layer.update()
    return {'lever_handle': lever.matrix_local @ handle, 'mag_top': Vector((0, (y0 + y1) / 2 + lv * 0.1, zt))}


def body_handxbow(root, spec, st):
    poly = POLY_D()
    box(root, (0.024, 0.22, 0.022), (0, 0.08, 0.03), m=poly, bev=0.003, name='frame')
    box(root, (0.03, 0.2, 0.018), (0, 0.1, 0.05), m=STEEL_DARK(), bev=0.002, name='rail')
    xb_grip(root, poly, poly, PISTOL_GRIP, PISTOL_GUARD, (0.023, 0.02, 0.002))
    groove(root, spec, spec['nut_y'], 0.2)
    nut(root, spec)
    box(root, (0.04, 0.026, 0.034), (0, spec['prod_y'] - 0.004, spec['z_s'] - 0.012), m=poly, bev=0.003, name='bridle')
    box(root, (0.016, 0.012, 0.012), (0, -0.005, spec['sight'][0][1] - 0.005), m=STEEL_DARK(), bev=0.001, name='rear_sight')
    box(root, (0.004, 0.008, 0.016), (0, 0.19, spec['sight'][1][1] - 0.006), m=PIN_G(), bev=0.0, name='front_sight')
    return {}


def body_medievalxbow(root, spec, st):
    ash = WOOD_ASH()
    # A long, slim tiller with dark inlaid lines, bone plaques and brass studs.
    side_profile(root, [(-0.36, 0.045), (-0.36, -0.03), (-0.2, -0.02), (-0.08, 0.0), (-0.03, 0.005), (0.44, 0.012), (0.46, 0.025), (0.46, 0.058),
                        (-0.04, 0.06), (-0.2, 0.058)], 0.036, ash, 'tiller')
    box(root, (0.042, 0.24, 0.05), (0, 0.3, 0.032), m=ash, bev=0.006, name='fore')
    xb_grip(root, ash, trigger=False)
    for x in (-0.0185, 0.0185):
        for k, (a, b) in enumerate((((-0.34, 0.03), (-0.06, 0.03)), ((0.05, 0.045), (0.42, 0.045)), ((0.05, 0.02), (0.42, 0.02)))):
            M.bar(root, a, b, 0.0015, 0.0025, WOOD_DARKER(), f'inlay{x}{k}').location.x = x
        box(root, (0.0016, 0.07, 0.03), (x * 1.04, -0.22, 0.02), m=BONE(), bev=0.0, name=f'plaque{x}')
        box(root, (0.0016, 0.05, 0.014), (x * 1.04, 0.24, 0.032), m=BONE(), bev=0.0, name=f'plaque_f{x}')
        for y in (-0.3, -0.14, 0.15, 0.35):
            ball(root, 0.0035, (x * 1.1, y, 0.032), m=BRASS_B(), name=f'stud{x}{y}')
    groove(root, spec, spec['nut_y'], 0.46)
    nut(root, spec, m=BRASS_B())
    # The long trigger lever under the tiller, the prod's cord binding and the stirrup.
    M.bar(root, (0.07, -0.0), (-0.16, -0.06), 0.008, 0.008, STEEL_DARK(), 'tiller_lever')
    rod(root, (0, 0.07, 0.006), (0, 0.07, -0.004), 0.004, m=STEEL_DARK(), seg=8, name='lever_pin')
    y, z = spec['prod_y'], spec['z_s']
    for k in range(5):
        a = k / 4
        wrap_band(root, (0, y + 0.004 - a * 0.008, z - 0.012), (0, 0.0, 1), 0.026 - 0.002 * (k % 2), 0.012, CORD(), seg=16, name=f'binding{k}')
    st_pts = [Vector((-0.03, y + 0.02, z - 0.02)), Vector((-0.045, y + 0.08, z - 0.03)), Vector((-0.03, y + 0.12, z - 0.035)),
              Vector((0.0, y + 0.13, z - 0.036)), Vector((0.03, y + 0.12, z - 0.035)), Vector((0.045, y + 0.08, z - 0.03)), Vector((0.03, y + 0.02, z - 0.02))]
    sweep(root, st_pts, (0, 0, 1), 0.012, 0.008, STEEL_DARK(), seg=8, power=3, name='stirrup')
    return {}


def body_huntxbow(root, spec, st):
    poly = OLIVE_D()
    blk = POLY_D()
    # Skeleton stock with a cheek rest, AR-style grip, a foregrip with a finger flange.
    side_profile(root, [(-0.32, 0.07), (-0.32, -0.06), (-0.28, -0.065), (-0.2, -0.03), (-0.08, 0.0), (-0.03, 0.005), (0.42, 0.008), (0.44, 0.02),
                        (0.44, 0.058), (-0.04, 0.06), (-0.16, 0.075), (-0.24, 0.078)], 0.034, poly, 'stock')
    box(root, (0.042, 0.24, 0.05), (0, 0.3, 0.032), m=blk, bev=0.006, name='fore')
    box(root, (0.05, 0.012, 0.03), (0, 0.18, 0.0), m=blk, bev=0.003, name='flange')
    for k in range(5):
        box(root, (0.044, 0.018, 0.004), (0, 0.22 + k * 0.035, 0.058), m=OLIVE_D(), bev=0, name=f'grip_rib{k}')
    xb_grip(root, blk, blk)
    groove(root, spec, spec['nut_y'], 0.44)
    nut(root, spec, m=blk)
    box(root, (0.06, 0.04, 0.05), (0, spec['prod_y'] - 0.01, spec['z_s'] - 0.012), m=blk, bev=0.004, name='riser_block')
    # A cocking stirrup at the front, the scope on its rings.
    st_pts = [Vector((-0.025, spec['prod_y'] + 0.01, -0.0)), Vector((-0.035, spec['prod_y'] + 0.07, -0.005)), Vector((0.0, spec['prod_y'] + 0.09, -0.006)),
              Vector((0.035, spec['prod_y'] + 0.07, -0.005)), Vector((0.025, spec['prod_y'] + 0.01, -0.0))]
    sweep(root, st_pts, (0, 0, 1), 0.01, 0.008, blk, seg=8, power=3, name='stirrup')
    zs = spec['sight'][0][1]
    sc = spec['scope']
    rod(root, (0, sc[0], zs), (0, sc[1], zs), 0.0155, m=blk, seg=24, name='scope_tube')
    rod(root, (0, sc[1], zs), (0, sc[1] + 0.03, zs), 0.0155, m=blk, r2=0.022, seg=24, name='scope_bell')
    rod(root, (0, sc[1] + 0.03, zs), (0, sc[1] + 0.07, zs), 0.022, m=blk, seg=24, name='scope_objective')
    M.tube(root, 0.022, 0.022, 0.004, 0.035, (0, sc[0] - 0.012, zs), rot=(90, 0, 0), m=blk, seg=24, name='scope_eyepiece')
    cyl(root, 0.006, 0.014, (0.018, (sc[0] + sc[1]) / 2 + 0.03, zs), m=blk, seg=12, axis='X', name='turret_r')
    cyl(root, 0.006, 0.014, (0, (sc[0] + sc[1]) / 2 + 0.03, zs + 0.018), m=blk, seg=12, axis='Z', name='turret_t')
    for y in (sc[0] + 0.03, sc[1] - 0.02):
        box(root, (0.014, 0.014, zs - spec['z_s'] - 0.004), (0, y, (zs + spec['z_s']) / 2 + 0.004), m=blk, bev=0.001, name=f'ring_post{y}')
    # Reticle inside the objective end: fine cross wires and a lit dot, seen down the tube.
    yr = sc[1] + 0.066
    for k, (a, b) in enumerate((((-0.02, 0), (0.02, 0)), ((0, -0.02), (0, 0.02)))):
        rod(root, (a[0], yr, zs + a[1]), (b[0], yr, zs + b[1]), 0.0011, m=STRING_DARK(), seg=4, name=f'reticle{k}')
    ball(root, 0.0022, (0, yr, zs), m=PIN_R(), name='reticle_dot')
    return {}


def body_fantasyxbow(root, spec, st):
    pearl = PEARL()
    side_profile(root, [(-0.3, 0.05), (-0.33, 0.02), (-0.31, -0.05), (-0.22, -0.055), (-0.08, 0.0), (-0.03, 0.005), (0.4, 0.01), (0.45, 0.03),
                        (0.45, 0.058), (-0.04, 0.06), (-0.18, 0.07)], 0.036, pearl, 'stock')
    box(root, (0.042, 0.24, 0.05), (0, 0.3, 0.032), m=pearl, bev=0.006, name='fore')
    xb_grip(root, mat('bow_grip_violet', (0.12, 0.05, 0.2), 0.0, 0.55), GOLD())
    groove(root, spec, spec['nut_y'], 0.45)
    nut(root, spec, m=GOLD())
    for x in (-0.019, 0.019):
        sweep(root, [Vector((x, y, z)) for y, z in ((-0.3, 0.048), (-0.18, 0.066), (-0.04, 0.058), (0.42, 0.056))], (0, 0, 1), 0.0035, 0.003, GOLD(), seg=6, power=2, name=f'trim{x}')
        e = empty(f'runes{x}', root, (x * 1.06, 0, 0.032), (0, 0, 90 if x > 0 else -90))
        for k, y in enumerate((-0.22, -0.16, 0.2, 0.26, 0.32)):
            M.glyph(e, (k * 7 + (2 if x > 0 else 0)) % 12, y * (1 if x > 0 else -1), 0.0, 0.016, 0.0024, GLOW_BLUE(), name=f'rune{x}{k}')
    # A crystal on a gold mount at the front, glowing.
    y, z = spec['prod_y'], spec['z_s']
    box(root, (0.05, 0.04, 0.05), (0, y - 0.01, z - 0.012), m=GOLD(), bev=0.006, name='mount')
    gem = empty('gem', root, (0, y + 0.01, z + 0.03))
    M.flat(cyl(gem, 0.012, 0.022, (0, 0, 0.011), m=GLOW_VIOLET(), r2=0.002, seg=6, axis='Z', name='gem_top'))
    M.flat(cyl(gem, 0.012, 0.01, (0, 0, -0.005), m=GLOW_VIOLET(), r2=0.005, seg=6, axis='Z', name='gem_bottom'))
    M.point_light('gem_glow', root, (0, y + 0.02, z + 0.05), 0.35, (0.65, 0.45, 1.0), radius=0.02)
    M.tube(root, 0.011, 0.011, 0.0025, 0.004, (0, -0.01, spec['sight'][0][1]), rot=(90, 0, 0), m=GOLD(), seg=16, name='rear_ring')
    box(root, (0.004, 0.006, 0.014), (0, -0.01, spec['sight'][0][1] - 0.017), m=GOLD(), bev=0, name='rear_ring_post')
    return {}


def body_crudexbow(root, spec, st):
    plank_a = mat('bow_plank_a', (0.33, 0.24, 0.14), 0.0, 0.9)
    plank_b = mat('bow_plank_b', (0.2, 0.12, 0.07), 0.0, 0.9)
    # Two mismatched planks screwed together, a taped grip, a pipe-clamp holding the leaf spring.
    side_profile(root, [(-0.32, 0.055), (-0.32, -0.045), (-0.08, 0.0), (-0.03, 0.005), (0.44, 0.006), (0.44, 0.03), (-0.32, 0.03)], 0.036, plank_b, 'plank_low')
    side_profile(root, [(-0.25, 0.06), (-0.25, 0.03), (0.44, 0.03), (0.44, 0.058), (-0.05, 0.058)], 0.034, plank_a, 'plank_top', bev=0.002)
    box(root, (0.042, 0.24, 0.05), (0, 0.3, 0.032), m=plank_a, bev=0.002, name='fore')
    xb_grip(root, TAPE(), STEEL_DARK())
    for y in (-0.03, -0.055):
        wrap_band(root, (0, y, -0.035), (0, 0.25, 1), 0.024, 0.008, TAPE_BLACK(), name=f'grip_tape{y}')
    for y in (-0.28, -0.18, -0.1, 0.05, 0.2, 0.38):
        for x in (-0.019, 0.019):
            cyl(root, 0.004, 0.003, (x, y, 0.042), m=STEEL_B(), seg=6, axis='X', name=f'screw{x}{y}')
    for y in (0.12, 0.25):
        wrap_band(root, (0, y, 0.032), (0, 1, 0), 0.031, 0.025, TAPE(), seg=8, name=f'tape{y}')
    groove(root, spec, spec['nut_y'], 0.44)
    nut(root, spec, m=RUST())
    y, z = spec['prod_y'], spec['z_s']
    box(root, (0.05, 0.05, 0.06), (0, y - 0.012, z - 0.015), m=RUST(), bev=0.002, name='clamp_block')
    for x in (-0.03, 0.03):
        sweep(root, [Vector((x, y - 0.02, z - 0.045)), Vector((x, y - 0.02, z + 0.012)), Vector((x, y + 0.012, z + 0.016)), Vector((x, y + 0.016, z - 0.045))],
              (1, 0, 0), 0.007, 0.007, STEEL_B(), seg=8, power=2, name=f'ubolt{x}')
        cyl(root, 0.007, 0.006, (x, y - 0.02, z - 0.048), m=STEEL_B(), seg=6, axis='Z', name=f'ubolt_nut{x}')
    box(root, (0.004, 0.004, 0.034), (0, 0.42, spec['sight'][1][1] - 0.016), m=STEEL_B(), bev=0, name='nail_sight')
    M.tube(root, 0.008, 0.008, 0.004, 0.003, (0, -0.02, spec['sight'][0][1]), rot=(90, 0, 0), m=STEEL_B(), seg=12, name='washer_sight')
    box(root, (0.004, 0.004, 0.03), (0, -0.02, spec['sight'][0][1] - 0.02), m=STEEL_B(), bev=0, name='washer_post')
    return {}


POLY_D = lambda: mat('bow_polymer', (0.03, 0.032, 0.03), 0.0, 0.55)


def leaf_prod(root, spec, pts, nm, f):
    """A car leaf spring: stacked steel leaves, each shorter, held by clips; a rolled eye at the tip."""
    n = len(pts)
    for k, frac in enumerate((1.0, 0.72, 0.45)):
        m = min(n, max(3, int(n * frac)))
        off = Vector((0, 0.009 * k, 0))
        sweep(root, [p + off for p in pts[:m]], (0, 0, 1), 0.034 - k * 0.002, 0.007, (PIPE, RUST, STEEL_DARK)[k](), seg=8, power=4, name=f'leaf_{nm}{k}')
    for i in (n // 3, int(n * 0.62)):
        d = (pts[i + 1] - pts[i - 1]).normalized()
        wrap_band(root, pts[i] + Vector((0, 0.008, 0)), d, 0.024, 0.008, STEEL_B(), seg=6, name=f'leaf_clip_{nm}{i}')
    d = (pts[-1] - pts[-2]).normalized()
    cyl(root, 0.008, 0.036, pts[-1] + d * 0.004, m=STEEL_DARK(), seg=12, axis='Z', name=f'leaf_eye_{nm}')


def compound_prod(root, spec, pts, nm, f):
    for z in (-0.011, 0.011):
        sweep(root, [p + Vector((0, 0, z)) for p in pts], (0, 0, 1), taper(0.016, 0.012, len(pts)), taper(0.013, 0.009, len(pts)), CARBON(), seg=8, power=3, name=f'limb_{nm}{z}')
    cam = empty(f'cam_{nm}', root, pts[-1], (0, 0, (1 if nm == 'r' else -1) * f * 150))
    prof = [(math.cos(a) * spec['cam'] * (1 + 0.22 * math.cos(a)), math.sin(a) * spec['cam'] * (1 + 0.12 * math.sin(a))) for a in [i / 16 * math.tau for i in range(16)]]
    c2 = empty(f'cam_axis_{nm}', cam, (0, 0, 0), (0, 90, 0))  # prism profiles lie in (y, z): turn them flat
    prism(c2, prof, 0.008, m=ALU(), bev=0.0015, name=f'cam_disc_{nm}')
    prism(c2, [(y * 0.55, z * 0.55) for y, z in prof], 0.0095, m=STEEL_DARK(), bev=0.001, name=f'cam_hub_{nm}')
    cyl(cam, 0.0055, 0.032, (0, 0, 0), m=STEEL_DARK(), seg=10, axis='Z', name=f'axle_{nm}')


def wing_prod(root, spec, pts, nm, f):
    n = len(pts)
    w = taper(spec['prod_w'][0], spec['prod_w'][1], n)
    t = taper(spec['prod_th'][0], spec['prod_th'][1], n)
    sweep(root, pts, (0, 0, 1), w, t, SILVER(), seg=12, power=3.0, name=f'prod_{nm}')
    for z in (-1, 1):
        edge = [p + Vector((0, 0, z * w[i] * 0.5)) for i, p in enumerate(pts)]
        sweep(root, edge[1:-1], (1, 0, 0), 0.0035, 0.0035, GLOW_BLUE(), seg=6, power=2, name=f'prod_edge_{nm}{z}')
    nock_tip(root, pts, GOLD(), 0.007, 0.04, name=f'prod_tip_{nm}')


def medieval_prod(root, spec, pts, nm, f):
    n = len(pts)
    sweep(root, pts, (0, 0, 1), taper(0.034, 0.016, n), taper(0.012, 0.008, n), STEEL_B(), seg=12, power=3.0, name=f'prod_{nm}')
    nock_tip(root, pts, STEEL_DARK(), 0.006, 0.02, name=f'prod_tip_{nm}')


def steel_prod(root, spec, pts, nm, f):
    n = len(pts)
    w = taper(spec['prod_w'][0], spec['prod_w'][1], n)
    t = taper(spec['prod_th'][0], spec['prod_th'][1], n)
    sweep(root, pts, (0, 0, 1), w, t, spec['prod_m'](), seg=12, power=3.2, name=f'prod_{nm}')
    nock_tip(root, pts, spec.get('tip_m', STEEL_DARK)(), 0.0065, 0.022, name=f'prod_tip_{nm}')


XBOWS = {
    'crossbow': dict(name='Crossbow', body=body_crossbow, prod_build=steel_prod, prod_m=STEEL_B, prod_y=0.45, prod_root=0.025, prod_phi=6, prod_len=0.25,
                     prod_k=k_const(1.4), prod_flex=lambda t: 1 - 0.5 * t, prod_w=(0.03, 0.018), prod_th=(0.011, 0.007), z_s=0.065, nut_y=0.1,
                     bolt_len=0.34, bolt_style='bolt', string=STRING, string_r=0.0021, sight=((0.0, 0.1), (0.43, 0.1)), cock='hook'),
    'heavyxbow': dict(name='Heavy crossbow', body=body_heavyxbow, prod_build=steel_prod, prod_m=STEEL_DARK, prod_y=0.49, prod_root=0.035, prod_phi=4,
                      prod_len=0.3, prod_k=k_const(1.1), prod_flex=lambda t: 1 - 0.4 * t, prod_w=(0.044, 0.024), prod_th=(0.016, 0.01), z_s=0.072,
                      nut_y=0.08, bolt_len=0.36, bolt_style='bolt_heavy', string=STRING_DARK, string_r=0.003, sight=((-0.02, 0.115), (0.48, 0.115)),
                      cock='crank'),
    'repeater': dict(name='Repeating crossbow', body=body_repeater, prod_build=steel_prod, prod_m=lambda: mat('bow_bamboo', (0.45, 0.33, 0.14), 0.0, 0.5),
                     tip_m=BRASS_B, prod_y=0.4, prod_root=0.024, prod_phi=8, prod_len=0.24, prod_k=k_const(1.8), prod_flex=lambda t: 1 - 0.5 * t,
                     prod_w=(0.03, 0.018), prod_th=(0.015, 0.009), z_s=0.065, nut_y=0.1, bolt_len=0.24, bolt_style='bolt', string=CORD,
                     string_r=0.0022, sight=((0.12, 0.147), (0.33, 0.147)), cock='lever',
                     turns={'reload1': ((-0.02, 0.0, -0.02), (4, 3, -12))}),
    'handxbow': dict(name='Compact crossbow', body=body_handxbow, prod_build=steel_prod, prod_m=STEEL_DARK, prod_y=0.2, prod_root=0.02, prod_phi=10,
                     prod_len=0.12, prod_k=k_const(2.6), prod_flex=lambda t: 1 - 0.5 * t, prod_w=(0.02, 0.012), prod_th=(0.008, 0.005), z_s=0.065,
                     nut_y=0.035, bolt_len=0.17, bolt_style='bolt_steel', string=STRING_DARK, string_r=0.0016, sight=((-0.005, 0.077), (0.19, 0.077)),
                     cock='hook', one_hand=True,
                     # held further out while reloading, so the free hand is not right in front of the eye
                     turns={'reload1': ((-0.01, 0.1, 0.01), (14, 2, -14)), 'reload2': ((-0.01, 0.09, -0.01), (12, 0, -10))}),
    'medievalxbow': dict(name='Medieval crossbow', body=body_medievalxbow, prod_build=medieval_prod, prod_y=0.47, prod_root=0.024, prod_phi=4,
                         prod_len=0.28, prod_k=k_const(1.0), prod_flex=lambda t: 1 - 0.4 * t, prod_w=(0.034, 0.016), prod_th=(0.012, 0.008), z_s=0.066,
                         nut_y=0.1, bolt_len=0.34, bolt_style='bolt_medieval', string=CORD, string_r=0.0028, sight=((0.06, 0.098), (0.46, 0.098)),
                         cock='hook', bone_nut=True),
    'huntxbow': dict(name='Hunting crossbow', body=body_huntxbow, prod_build=compound_prod, prod_y=0.44, prod_root=0.036, prod_phi=58, prod_len=0.16,
                     prod_k=k_const(0.5), prod_flex=lambda t: 1.0, prod_w=(0.03, 0.02), prod_th=(0.013, 0.009), cam=0.024, let=0.16, z_s=0.066,
                     nut_y=0.09, bolt_len=0.34, bolt_style='bolt_hunt', string=STRING_DARK, string_r=0.0017, sight=((0.07, 0.125), (0.34, 0.125)),
                     scope=(0.08, 0.24), cock='hook'),
    'fantasyxbow': dict(name='Fantasy crossbow', body=body_fantasyxbow, prod_build=wing_prod, prod_y=0.44, prod_root=0.03, prod_phi=-22, prod_len=0.27,
                        prod_k=lambda t: 0.5 + 8 * smooth_step(0.05, 0.3, t) * (1 - smooth_step(0.5, 0.65, t)) - 9 * smooth_step(0.7, 0.97, t),
                        prod_flex=lambda t: (1 - 0.4 * t) * (1 - 0.6 * smooth_step(0.7, 0.9, t)), prod_w=(0.032, 0.012), prod_th=(0.012, 0.007),
                        z_s=0.066, nut_y=0.1, bolt_len=0.33, bolt_style='bolt_fantasy', string=GLOW_STRING, string_r=0.0018,
                        sight=((-0.01, 0.112), (0.45, 0.112)), cock='hook'),
    'crudexbow': dict(name='Improvised crossbow', body=body_crudexbow, prod_build=leaf_prod, prod_y=0.44, prod_root=0.02, prod_phi=3, prod_len=0.27,
                      prod_k=k_const(0.7), prod_flex=lambda t: 1 - 0.5 * t, prod_w=(0.034, 0.034), prod_th=(0.007, 0.007), z_s=0.066, nut_y=0.1,
                      bolt_len=0.34, bolt_style='bolt_crude', string=lambda: mat('bow_cable', (0.4, 0.41, 0.42), 1.0, 0.35), string_r=0.0019,
                      sight=((-0.02, 0.094), (0.42, 0.094)), cock='hook'),
}

XB_VIEW = {
    # holder (location, rotation, scale) for the frames held low, like the rifle's
    'hip': ((0.075, 0.3, -0.148), (5, -10, 9), (1.35, 1.0, 1.2)),
    'hip_pistol': ((0.05, 0.24, -0.105), (6, -12, 13), (1.25, 1.0, 1.1)),
}
XB_FRAMES = {
    # frame: string, bolt, pose; reload frames turn the crossbow (offset, rotation in degrees)
    'idle': dict(draw='cocked', bolt='groove'),
    'fire1': dict(draw='brace', bolt=None, kick=((0, -0.03, 0.012), (-6, 0, 0))),
    'reload1': dict(draw='pull', bolt=None, turn=((-0.03, 0.0, 0.03), (16, 4, -16))),
    'reload2': dict(draw='cocked', bolt='held', turn=((-0.02, 0.02, -0.02), (14, 0, -10))),
    'aim': dict(draw='cocked', bolt='groove', aim=True),
    'aimfire': dict(draw='brace', bolt=None, aim=True, kick=((0, -0.012, 0.004), (-2.5, 0, 0))),
}
AIM_EYE = 0.2  # how far in front of the eye the rear sight is when aiming


def hold_hand(side, name, root, objs, h, parent=None):
    hand = grip_hand(side, name, parent or root, objs, h['at'], h['up'], h['back'], thumb=h.get('thumb'), thumb_dir=h.get('thumb_dir'),
                     trigger=h.get('trigger'), cup=h.get('cup', 0.25), hug=h.get('hug', 30))
    hand.build(h['elbow'], seed=1 if side == 'L' else 2)
    if os.environ.get('SFM_DEBUG'):
        print('HAND', side, [round(v, 3) for v in hand.M @ M.GRIP_C], 'misses', getattr(hand, 'thumb_miss', 0), getattr(hand, 'trigger_miss', 0))
    return hand


def hold_bolt(side, root, nock_at, axis, bolt):
    """A fist round the back of a new bolt, held point forward over the stock, the forearm
    going down and out to the side."""
    k = 1 if side == 'R' else -1
    shaft = [o for o in bolt.children_recursive if o.type == 'MESH' and o.name.split('.')[0].endswith('_shaft')]
    g = nock_at + axis * 0.085
    hand = grip_hand(side, f'hand_{side.lower()}', root, shaft, g, axis, (0.55 * k, -0.35, 0.75), thumb='fist', hug=0)
    hand.build(g + Vector((0.15 * k, -0.05, -0.33)), seed=2 if side == 'R' else 1)
    return hand


def xb_scene(xid, frame):
    spec = XBOWS[xid]
    fr = XB_FRAMES[frame]
    cam = start_view()
    one = spec.get('one_hand')
    loc, rot, scale = XB_VIEW['hip_pistol' if one else 'hip']
    holder = empty('holder', None, loc, rot)
    holder.scale = scale
    root = empty('xbow', holder)
    st = {}
    draw = fr['draw']
    brace_y = prod_ends(spec, *prod_limbs(spec, 0.0))[0].y
    pull_y = _l(brace_y, spec['nut_y'], 0.55)
    if draw == 'pull':
        if spec['cock'] == 'crank':
            draw = (0.0, pull_y)
            st['rack'] = pull_y - 0.004
            st['crank'] = 0.4
        elif spec['cock'] == 'lever':
            draw = 'brace'
            st['lever'] = 1.0
        else:
            draw = (0.035 if not one else -0.035, pull_y)
    anchors = spec['body'](root, spec, st) or {}
    xb_prod(root, spec, draw)
    bpy.context.view_layer.update()
    # The hands close on the stock, grip and prod; the thin bolts and strings would confuse them.
    gun = [o for o in root.children_recursive if o.type == 'MESH' and not o.name.startswith(('string', 'mag_bolt'))]
    if fr['bolt'] == 'groove':
        xb_bolt(root, spec)
    held = None
    if fr['bolt'] == 'held':
        # Brought in from the side of the free hand, about to be laid in the groove (or the magazine).
        k = -1 if one else 1
        if spec['cock'] == 'lever':
            top = anchors['mag_top']
            held = (top + Vector((0.03, -0.1, 0.05)), Vector((-0.1, 1, -0.45)).normalized())
        else:
            g = Vector((0.06 * k, spec['nut_y'] + 0.05, spec['z_s'] + 0.03))
            held = (g, Vector((-0.7 * k, 1, -0.1)).normalized())
        nock_at = held[0] - held[1] * spec['bolt_len'] * 0.14
        hb = build_arrow(root, spec['bolt_style'], spec['bolt_len'], loc=nock_at, rot=degrees_to(held[1]), name='held_bolt')
        held = (nock_at, held[1], hb)
    bpy.context.view_layer.update()
    # Where it sits.
    if fr.get('aim'):
        (yr, zs), _ = spec['sight']
        holder.rotation_euler = Euler((0, 0, 0), 'XYZ')
        holder.location = (0, AIM_EYE - yr * scale[1], -zs * scale[2])
    if fr.get('turn'):
        off, r = spec.get('turns', {}).get(frame, fr['turn'])
        root.location = off
        root.rotation_euler = Euler([R(a) for a in r], 'XYZ')
    if fr.get('kick'):
        off, r = fr['kick']
        root.location = Vector(root.location) + Vector(off)
        root.rotation_euler = Euler([R(a) for a in r], 'XYZ')
    bpy.context.view_layer.update()
    # Hands.
    hold_r = HOLD_PISTOL if one else HOLD_R
    if frame in ('reload1', 'reload2') and not one:
        hold_hand('L', 'hand_l', root, gun, HOLD_L)
        right = M.Hand('R', 'hand_r', root)
        if frame == 'reload1':
            if spec['cock'] == 'crank':
                k = anchors['knob']
                right = grip_hand('R', 'hand_r', root, gun, k, (1, 0, 0), (0.2, -0.3, 1), thumb='fist', hug=30)
                right.build(k + Vector((0.18, -0.12, -0.28)), seed=2)
            elif spec['cock'] == 'lever':
                hdl = anchors['lever_handle']
                right = grip_hand('R', 'hand_r', root, gun, hdl, (-1, 0, 0), (0.0, -0.5, 1), thumb='fist', hug=30)
                right.build(hdl + Vector((0.22, -0.12, -0.25)), seed=2)
            else:
                p = Vector((draw[0], draw[1], spec['z_s']))
                hook_string(right, p, (-1, 0, 0), (0.25, -0.2, 1))
                right.build(p + Vector((0.18, -0.2, -0.2)), seed=2)
        else:
            hold_bolt('R', root, *held)
    else:
        hold_hand('R', 'hand_r', root, gun, hold_r)
        if one and frame in ('reload1', 'reload2'):
            left = M.Hand('L', 'hand_l', root)
            if frame == 'reload1':
                p = Vector((draw[0], draw[1], spec['z_s']))
                hook_string(left, p, (1, 0, 0), (-0.25, -0.2, 1))
                left.build(p + Vector((-0.2, -0.1, -0.3)), seed=1)
            else:
                hold_bolt('L', root, *held)
        elif not one:
            hold_hand('L', 'hand_l', root, gun, HOLD_L)
    bpy.context.view_layer.update()
    muzzle = project(cam, root, bolt_tip(spec))
    aim = None
    if fr.get('aim'):
        aim = project(cam, root, Vector((0, spec['sight'][1][0], spec['sight'][1][1])))
    return cam, root, muzzle, aim


def render_xbow(xid, meta):
    info = {}
    for frame in XB_FRAMES:
        if ONLY and any(o.startswith(xid + ':') for o in ONLY) and f'{xid}:{frame}' not in ONLY:
            continue
        cam, root, muzzle, aim = xb_scene(xid, frame)
        info[frame] = {'muzzle': muzzle}
        if aim is not None:
            info[frame]['aim'] = aim
        M.render_with_ids(os.path.join(OUT, f'view_{xid}_{frame}.png'))
        print(f'XBOW {xid} {frame} muzzle {[round(v, 3) for v in muzzle]}' + (f' aim {[round(v, 3) for v in aim]}' if aim else ''))
    meta.setdefault(xid, {}).update(info)


# --------------------------------------------------------------------- lying items and projectiles
# Weapons lying on the floor (the pickups), a quiver of arrows, a bundle of bolts, an arrow and
# a bolt stuck in the ground, and both in flight (drawn at a fixed scale: 1 m = 1 map unit).


def build_bow_lying(root, bid):
    spec = BOWS[bid]
    up, lo = bow_limbs(spec, 0.0)
    tu, tl = string_ends(spec, up, lo)
    spec['parts'](root, spec, up, lo, 0.0)
    z_r = spec.get('shelf', 0.045)
    # The string is drawn thicker than life, or it vanishes in a 64-pixel picture.
    bow_string(root, dict(spec, string_r=spec['string_r'] * 2.6), tu, tl, tu.lerp(tl, (tu.z - z_r) / (tu.z - tl.z)), 0.0)


def build_xbow_lying(root, xid):
    spec = XBOWS[xid]
    spec['body'](root, spec, {})
    xb_prod(root, spec, 'cocked')
    xb_bolt(root, spec)


def build_quiver(root):
    """A leather quiver lying on its side, the mouth a little raised, six arrows in it."""
    q = empty('quiver', root, (0, 0, 0.034), (0, 0, 0))
    axis = Vector((1, 0.0, 0.12)).normalized()
    a, b = Vector((-0.17, 0, 0)), Vector((0.1, 0, 0.0)) + axis * 0.02
    rod(q, a, b, 0.034, m=LEATHER(), seg=20, name='quiver_body')
    rod(q, a - axis * 0.012, a + axis * 0.004, 0.036, m=LEATHER_DARK(), seg=20, name='quiver_base')
    for t in (0.25, 0.75):
        p = a.lerp(b, t)
        rod(q, p - axis * 0.006, p + axis * 0.006, 0.0355, m=LEATHER_DARK(), seg=20, name=f'quiver_band{t}')
    rod(q, b - axis * 0.012, b + axis * 0.002, 0.037, m=LEATHER_DARK(), seg=20, name='quiver_rim')
    wire(q, [a.lerp(b, 0.2) + Vector((0, -0.035, 0.0)), a.lerp(b, 0.5) + Vector((0, -0.06, -0.025)), a.lerp(b, 0.8) + Vector((0, -0.035, 0.0))], 0.004, LEATHER_DARK(), name='strap')
    styles = ('wood', 'wood', 'hunt', 'wood', 'yew', 'wood')
    for k in range(6):
        # Head first into the quiver, the fletching standing out of its mouth, fanned a little.
        ang = k / 6 * math.tau + 0.3
        off = Vector((0, math.cos(ang), math.sin(ang)))
        d = (-axis - off * 0.07).normalized()
        build_arrow(q, styles[k], 0.39, loc=b + off * 0.02 + axis * 0.12, rot=degrees_to(d), roll=k * 23, name=f'q_arrow{k}')
    return root


def build_bolt_bundle(root):
    """Six bolts tied in a bundle with cord, lying on the floor."""
    for k, (y, z) in enumerate(((-0.009, 0.009), (0.009, 0.009), (0.0, 0.024), (-0.018, 0.024), (0.018, 0.024), (0.0, 0.039))):
        build_arrow(root, 'bolt', 0.3, loc=(-0.15 + (k % 2) * 0.01, y, z - 0.002), rot=(0, 0, -90), roll=(k * 37) % 90, name=f'b_bolt{k}')
    for x in (-0.04, 0.08):
        wrap_band(root, (x, 0, 0.024), (1, 0, 0), 0.027, 0.008, CORD(), seg=16, name=f'tie{x}')


def cut_below(root, z=0.0):
    """Cut away every part of the meshes under `root` that lies below the height z (world)."""
    bpy.context.view_layer.update()
    for ob in [root] + list(root.children_recursive):
        if ob.type != 'MESH':
            continue
        mw = ob.matrix_world
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        co = mw.inverted() @ Vector((0, 0, z))
        no = (mw.to_3x3().transposed() @ Vector((0, 0, 1))).normalized()
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_inner=True)
        bm.to_mesh(ob.data)
        bm.free()


def build_stuck(root, style, length, buried, tilt=48, scale=1.0):
    """An arrow (or bolt) stuck in the floor at an angle: the part above ground, a little torn earth."""
    d = Vector((math.cos(R(tilt)), 0, -math.sin(R(tilt))))  # nock to tip, into the ground
    nock = -d * length * (1 - buried)
    arr = build_arrow(root, style, length, loc=nock, rot=degrees_to(d), roll=20, name='stuck')
    for ob in arr.children:
        ob.scale = (scale, 1, scale)
    cut_below(arr, 0.0)
    earth = mat('bow_earth', (0.12, 0.085, 0.05), 0.0, 0.95)
    for k, (x, y, s) in enumerate(((0.012, 0.0, 0.016), (-0.012, 0.012, 0.011), (0.0, -0.014, 0.012), (0.024, 0.012, 0.008))):
        M.rock(root, (s, s, s * 0.5), (x, y, -0.002), (0, 0, k * 40), m=earth, seed=31 + k, name=f'clod{k}')


def render_flying(fid, meta, style, length, thick):
    """A projectile seen from the side, flying right, a little turned to show its fletching."""
    M.clear_scene()
    M.lights_pickup()
    root = empty('item', None, (0, 0, 0), (0, 0, 0))
    turn = empty('turn', root, (0, 0, 0), (0, 0, -72))  # pointing right, a little towards the viewer
    build_arrow(turn, style, length, loc=(0, -length / 2, 0), roll=30, name='fly')
    turn.scale = (thick, 1, thick)
    cam = bpy.data.cameras.new('fly')
    cam.type = 'ORTHO'
    cam.ortho_scale = M.WALL_SCALE
    ob = bpy.data.objects.new('fly', cam)
    M.COLL.objects.link(ob)
    ob.location = (0, -2.0, 0)
    ob.rotation_euler = Euler((R(90), 0, 0), 'XYZ')
    scene.camera = ob
    scene.render.resolution_x = M.WALL_PX
    scene.render.resolution_y = M.WALL_PX
    scene.render.resolution_percentage = 100
    render_to(f'{fid}.png')
    meta[fid] = {'scale_m': M.WALL_SCALE, 'length_m': length}


BOW_PICKUPS = {
    # id: (builder, rotation (degrees), camera elevation)
    **{f'pickup_{b}': ((lambda bb: lambda r: build_bow_lying(r, bb))(b), (0, 90, -14), 72) for b in BOWS},
    **{f'pickup_{x}': ((lambda xx: lambda r: build_xbow_lying(r, xx))(x), (0, 0, -35), 45) for x in XBOWS},
    'ammo_arrows': (build_quiver, (0, 0, -22), 26),
    'ammo_bolts': (build_bolt_bundle, (0, 0, 24), 30),
    'fx_arrow_stuck': (lambda r: build_stuck(r, 'wood', 0.44, 0.35, 50, 1.15), (0, 0, -28), 12),
    'fx_quarrel_stuck': (lambda r: build_stuck(r, 'bolt', 0.3, 0.3, 42, 1.15), (0, 0, -28), 12),
}
FLYING = {'fx_arrow': ('wood', 0.4, 1.7), 'fx_quarrel': ('bolt', 0.27, 1.6)}


def wants(item, family):
    if not ONLY:
        return True
    words = {o.split(':')[0] for o in ONLY}
    return item in words or family in words


def wants_whole(*names):
    """Lying items: wanted when no list is given, or one of `names` is in it (not just one frame)."""
    return not ONLY or any(n in ONLY for n in names)


def main():
    meta_path = os.path.join(OUT, 'bows.json')
    meta = {'view': {}, 'pickups': {}}
    if os.path.exists(meta_path):
        with open(meta_path) as fh:
            old = json.load(fh)
        for k in meta:
            meta[k] = old.get(k, {})
    def save():
        with open(meta_path, 'w') as fh:
            json.dump(meta, fh, indent=1)

    for bid in BOWS:
        if wants(bid, 'bows'):
            render_bow(bid, meta['view'])
            save()
    for xid in XBOWS:
        if wants(xid, 'crossbows'):
            render_xbow(xid, meta['view'])
            save()
    for pid, (build, rot, elevation) in BOW_PICKUPS.items():
        weapon = pid[len('pickup_'):] if pid.startswith('pickup_') else None
        if wants_whole(pid, 'pickups', *((weapon,) if weapon else ('arrows',))):
            M.shoot_pickup(pid, meta['pickups'], build, (0, 0, 0), rot, elevation)
            save()
    for fid, (style, length, thick) in FLYING.items():
        if wants_whole(fid, 'arrows', 'pickups'):
            render_flying(fid, meta['pickups'], style, length, thick)
            save()
    save()
    print('BOWS DONE', OUT)


main()


