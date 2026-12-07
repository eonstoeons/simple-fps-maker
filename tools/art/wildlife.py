"""
Wildlife for Simple FPS Maker: birds, reptiles and amphibians, sea life, insects, spiders
and other small creatures. Every one is built in code from simple shapes (balls, cones,
boxes, flat outlines) on a skeleton of joints, posed for each frame and rendered with
Blender, then turned into pixel-art sheets laid out like the enemies'. Bodies are
parametric: one bird body makes the crow, the eagle and the ostrich from different numbers.
No downloaded models, asset libraries, reference images or AI tools are used.

Render (Blender, through the queue; ids or pack words birds, reptiles, marine, insects):
  node tools/art/blender-queue.mjs tools/art/wildlife.py -- tools/art/out/wildlife <ids|packs>
Sheets, packs and review pictures (plain Python, after rendering):
  python tools/art/wildlife.py --sheets [ids|packs]

Writes renders to tools/art/out/wildlife/, sheets to
src/assets/builtin/creatures/wildlife-<pack>/<id>.png, the packs to
src/assets/builtin/creatures/wildlife-<pack>.json and review sheets to
tools/art/out/wildlife/review_*.png.
"""
import json
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
try:
    import bpy  # noqa: F401
    BLENDER = True
except ImportError:
    BLENDER = False

R = math.radians
U_PER_M = 1 / 2.25  # map units per metre (a person, 1.8 m, stands 0.8 units)


def lin(h):
    """'#rrggbb' (sRGB) -> linear RGB, as Blender's colours want."""
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


# ===================================================================== pose helpers (pure Python)

def flip(v, at=False):
    return (-v[0], v[1], v[2]) if at else (v[0], -v[1], -v[2])


def sym(d):
    """A pose given for the left side (keys ending in L) plus the same for the right side."""
    out = dict(d)
    for k, v in d.items():
        if k in ('show', 'ik', 'feet', 'root', '@root', 'post'):
            continue
        at = k.startswith('@')
        sc = k.startswith('%')
        base = k[1:] if (at or sc) else k
        if base.endswith('L'):
            rk = k[:-1] + 'R'
            out[rk] = v if sc else flip(v, at)
    return out


def padd(*poses):
    """Poses added together: angles and offsets sum, scales multiply, shown parts, IK and feet collect."""
    out = {}
    for p in poses:
        for k, v in p.items():
            if k == 'show':
                out[k] = tuple(out.get(k, ())) + tuple(v)
            elif k in ('ik', 'post'):
                out[k] = list(out.get(k, [])) + list(v)
            elif k == 'feet':
                out[k] = {**out.get(k, {}), **v}
            elif k == 'root' or k == '@root':
                out[k] = tuple(a + b for a, b in zip(out[k], v)) if k in out else tuple(v)
            elif k.startswith('%'):
                out[k] = tuple(a * b for a, b in zip(out[k], v)) if k in out else tuple(v)
            elif k in out:
                out[k] = tuple(a + b for a, b in zip(out[k], v))
            else:
                out[k] = tuple(v)
    return out


def lerp_pose(a, b, t):
    """Joint angles and offsets blended from pose a to pose b (shown parts, IK and feet from b)."""
    out = {}
    for k in set(a) | set(b):
        if k in ('show', 'ik', 'feet', 'post'):
            out[k] = b.get(k, a.get(k))
            continue
        va = a.get(k, (1, 1, 1) if k.startswith('%') else (0, 0, 0))
        vb = b.get(k, (1, 1, 1) if k.startswith('%') else (0, 0, 0))
        out[k] = tuple(x + (y - x) * t for x, y in zip(va, vb))
    return out


# ===================================================================== Blender side

if BLENDER:
    _args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    _out = _args[0] if _args else os.path.join(ROOT, 'tools', 'art', 'out', 'wildlife')
    _want = _args[1].split(',') if len(_args) > 1 else []
    # models.py reads its list of ids from the command line; enemies.py (imported for its rig)
    # renders every enemy unless that list is given, so it always gets our own ids.
    sys.argv = sys.argv[:sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv + ['--']
    sys.argv += [_out, ','.join(_want or ['wildlife'])]
    os.environ['SFM_ART_LIB'] = '1'
    sys.path.insert(0, HERE)
    from mathutils import Euler, Matrix, Vector  # noqa: E402
    import models as M  # noqa: E402
    import enemies as E  # noqa: E402  (Rig, lights, camera; renders nothing for our ids)

    OUT = M.OUT
    M.scene.cycles.samples = int(os.environ.get('SFM_SAMPLES', 32))
    box, cyl, ball, prism, empty, slab, rod = M.box, M.cyl, M.ball, M.prism, M.empty, M.slab, M.rod
    limb, blob = E.limb, E.blob


class Paint:
    """The species' materials by part: paint('belly', 'body') is the belly colour, else the body's."""

    def __init__(self, sid, cols):
        self.sid, self.cols = sid, cols

    def has(self, key):
        return key in self.cols

    def __call__(self, *keys):
        for k in keys:
            if k in self.cols:
                break
        else:
            raise KeyError(f'{self.sid}: none of {keys}')
        spec = self.cols[k]
        if isinstance(spec, str):
            spec = {'c': spec}
        name = f'wl_{self.sid}_{k}'
        emit = spec.get('glow')
        return M.mat(name, lin(spec['c']), spec.get('metal', 0.0), spec.get('rough', 0.62),
                     emit=lin(emit) if emit else None, strength=spec.get('power', 0.0), spec=spec.get('spec'))


def V(*a):
    return Vector(a)


def shape(parent, pts, thick, loc=(0, 0, 0), rot=(0, 0, 0), m=None, name='shape', mirror=False):
    """A flat outline [(x, y)] raised `thick` along local Z and centred on it; mirror flips x."""
    if mirror:
        pts = [(-x, y) for x, y in pts][::-1]
    return slab(parent, pts, thick, (loc[0], loc[1], loc[2] - thick / 2), rot, m=m, bev=0.0, name=name)


def oval(parent, r, loc, scale=(1, 1, 1), rot=(0, 0, 0), m=None, name='oval'):
    """A ball, stretched and then turned (ball() alone cannot turn)."""
    if rot == (0, 0, 0):
        return ball(parent, r, loc, scale=scale, m=m, name=name)
    return blob(parent, r, loc, scale=scale, rot=rot, m=m, name=name)


def tube(parent, rings, m=None, seg=16, name='tube'):
    """A smooth body lofted through elliptical rings [(y, half_width, half_height, z_centre)]."""
    import bmesh
    bm = bmesh.new()
    loops = []
    for y, hw, hh, zc in rings:
        loops.append([bm.verts.new((math.cos(math.tau * k / seg) * hw, y, zc + math.sin(math.tau * k / seg) * hh)) for k in range(seg)])
    for a, b in zip(loops, loops[1:]):
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    bm.faces.new(loops[0])
    bm.faces.new(loops[-1][::-1])
    for f in bm.faces:
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return M.link(name, me, m, parent, (0, 0, 0), (0, 0, 0))


def cone_to(parent, a, b, r, r2=None, m=None, seg=10, name='cone'):
    return rod(parent, a, b, r, m=m, r2=r if r2 is None else r2, seg=seg, name=name)


def level(rig, jn, curl=0.0, yaw=0.0):
    """Turn a joint so it sits level with the ground (toes flat), tipped by curl degrees."""
    pw = rig.joints[jn]
    loc, _, sc = pw.matrix_world.decompose()
    q = rig.turn.matrix_world.to_quaternion() @ Euler((R(curl), 0, R(yaw))).to_quaternion()
    pw.matrix_world = Matrix.Translation(loc) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((*sc, 1))
    bpy.context.view_layer.update()


def pose_rig(rig, pose):
    for name, e in rig.joints.items():
        e.scale = pose.get('%' + name, (1, 1, 1))
    rig.apply(pose)
    for fn in pose.get('post', ()):
        fn(rig)
    for name, spec in pose.get('feet', {}).items():
        upper, lower, end, target, pole = spec[:5]
        curl = spec[5] if len(spec) > 5 else 0.0
        rig.solve(upper, lower, ('ground', tuple(target)), pole)
        if end:
            level(rig, end, curl, spec[6] if len(spec) > 6 else 0.0)


def wpos(rig, name, p=(0, 0, 0)):
    """A joint's (or named object's) point in turn space."""
    ob = rig.joints.get(name) or rig.named[name]
    return rig.turn.matrix_world.inverted() @ (ob.matrix_world @ Vector(p))


def meshes(rig):
    return [o for o in rig.turn.children_recursive if o.type == 'MESH' and not o.hide_render]


def corners(rig):
    out = []
    for o in meshes(rig):
        mw = o.matrix_world
        out.extend(mw @ Vector(c) for c in o.bound_box)
    return out


def solve_t(rig, make, measure, target, lo=0.0, hi=1.0, steps=18):
    """The t in [lo, hi] for which measure(rig) after posing make(t) is nearest `target` (bisection; measure falls as t grows)."""
    for _ in range(steps):
        mid = (lo + hi) / 2
        pose_rig(rig, make(mid))
        if measure(rig) > target:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


# ===================================================================== birds
# Facing -Y. Body joint at the body's centre, pitched head-up by `tilt`. Neck segments rise
# along their local +Z, each given as (length, radius, angle from upright, + leans forward).
# Wings: open (jointed flat outlines, span along X) or folded (shapes along the body sides),
# shown as parts. Legs: drumstick and shank solved onto the ground, toes kept level.

BIRD = dict(
    body=(0.11, 0.2, 0.11), tilt=25, hip_y=0.12, hip_z=0.55, stance=0.05,
    legs=(0.09, 0.09), leg_r=0.011, toe=0.055, toes=4, talons=False, web=False, crouch=0.8, thigh='body',
    neck=[(0.05, 0.055, 15)], head=0.065, head_scale=(0.9, 1.1, 0.95), eye=0.011,
    beak=('cone', 0.07, 0.02), beak_drop=0.0,
    wing=(0.24, 0.16, 0.3), tip='point', wing_t=0.012, fold=1.0,
    tail=('fan', 0.15, 0.12), tail_angle=-12,
    flap=1.0, fly_pitch=0.0, fly_neck=None, attack='peck', death=None, stride=0.7,
)


def bird_build(rig, P, c):
    j = rig.joint
    rx, ry, rz = P['body']
    tilt = P['tilt']
    up, low = P['legs']
    lr = P['leg_r']
    hip_off = V(0, ry * P['hip_y'], -rz * P['hip_z'])
    hip_world = Euler((R(-tilt), 0, 0)).to_matrix() @ hip_off
    hip_h = (up + low) * P['crouch'] + lr * 0.7
    body = j('body', rig.root, (0, 0, hip_h - hip_world.z), (-tilt, 0, 0))
    ball(body, 1.0, (0, 0, 0), scale=(rx, ry, rz), m=c('body'), name='torso')
    if c.has('belly'):
        ball(body, 1.0, (0, -ry * 0.12, -rz * 0.28), scale=(rx * 0.9, ry * 0.78, rz * 0.74), m=c('belly'), name='belly')
    if c.has('breast'):
        ball(body, 1.0, (0, -ry * 0.55, -rz * 0.05), scale=(rx * 0.82, ry * 0.45, rz * 0.78), m=c('breast'), name='breast')
    if c.has('back'):
        ball(body, 1.0, (0, ry * 0.05, rz * 0.22), scale=(rx * 0.86, ry * 0.86, rz * 0.8), m=c('back'), name='back')
    for fn in P.get('extras_body', ()):
        fn(rig, P, c, body)
    # Neck and head.
    parent, prev = body, -tilt
    base = (0, -ry * P.get('neck_y', 0.72), rz * P.get('neck_z', 0.3))
    for i, (ln, r, ang) in enumerate(P['neck']):
        nj = j(f'neck{i}', parent, base if i == 0 else (0, 0, P['neck'][i - 1][0]), (ang - prev, 0, 0))
        ball(nj, r, (0, 0, 0), m=c('neck', 'head', 'body'), name=f'neckball{i}')
        cyl(nj, r * 0.92, ln, (0, 0, ln / 2), m=c('neck', 'head', 'body'), r2=r * 0.85, seg=12, axis='Z', name=f'neck{i}')
        parent, prev = nj, ang
    head = j('head', parent, (0, 0, P['neck'][-1][0]), (-prev, 0, 0))
    hr = P['head']
    hc = V(0, -hr * 0.2, hr * 0.5)
    ball(head, hr, tuple(hc), scale=P['head_scale'], m=c('head', 'body'), name='head')
    P['_hc'] = hc
    # Eyes (and a ring round them); never more than about a quarter of the head across.
    er = min(P['eye'], P['head'] * 0.27)
    for sx in (-1, 1):
        if P.get('owl'):
            ep = hc + V(sx * hr * 0.4, -hr * 0.92, hr * 0.12)
            out = V(0, -er * 0.5, 0)
        else:
            ep = hc + V(sx * hr * 0.74, -hr * 0.4, hr * 0.18)
            out = V(sx * er * 0.35, 0, 0)
        if c.has('ring'):
            ball(head, er * 1.6, tuple(ep), m=c('ring'), name=f'ring{sx}')
        ball(head, er, tuple(ep + out), m=c('eye'), name=f'eye{sx}')
    bird_beak(rig, P, c, head, hc, hr)
    for fn in P.get('extras_head', ()):
        fn(rig, P, c, head, hc, hr)
    # Wings: open and folded.
    a, cw, b = P['wing']
    for side, sx in (('R', -1), ('L', 1)):
        w = j('wing' + side, body, (sx * rx * 0.62, -ry * P.get('wing_y', 0.22), rz * P.get('wing_z', 0.42)))
        bird_wing(rig, P, c, w, side, sx, a, cw, b)
        fold = j('fold' + side, body, (0, 0, 0))
        f = P['fold']
        oval(fold, 1.0, (sx * rx * 0.78, ry * 0.12, rz * 0.12), scale=(rx * 0.32, ry * 0.82 * f, rz * 0.62), rot=(-6, 0, 0), m=c('wing'), name='fold' + side)
        if c.has('covert'):
            oval(fold, 1.0, (sx * rx * 0.86, -ry * 0.12, rz * 0.24), scale=(rx * 0.22, ry * 0.45 * f, rz * 0.42), rot=(-6, 0, 0), m=c('covert'), name='fold_cov' + side)
        tl = ry * 0.75 * f * P.get('fold_tip', 1.0)
        oval(fold, 1.0, (sx * rx * 0.56, ry * 0.62 + tl * 0.45, rz * 0.06 + ry * 0.03), scale=(rx * 0.28, tl * 0.62, rz * 0.2), rot=(8, 0, 0), m=c('tip', 'wing'), name='fold_tip' + side)
        rig.parts['open' + side] = w
        rig.parts['fold' + side] = fold
    # Tail.
    tail = j('tail', body, (0, ry * 0.85, rz * P.get('tail_z', 0.08)), (P['tail_angle'], 0, 0))
    bird_tail(rig, P, c, tail)
    for fn in P.get('extras_tail', ()):
        fn(rig, P, c, tail)
    # Legs.
    for side, sx in (('R', -1), ('L', 1)):
        hip = j('leg' + side, body, (sx * P['stance'] * 0.7, ry * P['hip_y'], -rz * P['hip_z']))
        if P['thigh'] == 'body':
            limb(hip, up, lr * 3.2, lr * 1.4, c('thighs', 'belly', 'body'), 'thigh' + side)
        else:
            limb(hip, up, lr * 1.6, lr * 1.1, c('leg'), 'thigh' + side)
        kn = j('shin' + side, hip, (0, 0, -up))
        ball(kn, lr * 1.2, (0, 0, 0), m=c('leg'), name='ankle' + side)
        limb(kn, low, lr, lr * 0.85, c('leg'), 'shank' + side)
        ft = j('foot' + side, kn, (0, 0, -low))
        bird_foot(P, c, ft, side, sx)
        rig.lengths['leg' + side] = up
        rig.lengths['shin' + side] = low


def bird_beak(rig, P, c, head, hc, hr):
    kind, bl, br = P['beak']
    base = hc + V(0, -hr * 0.88, -hr * 0.12 + P.get('beak_z', 0.0))
    bm, tip_m = c('beak'), c('beak_tip', 'beak')
    jaw = rig.joint('jaw', head, tuple(base + V(0, 0, -br * 0.35)))
    if kind in ('cone', 'long'):
        drop = P['beak_drop']
        tip = base + V(0, -bl, -drop)
        cone_to(head, base + V(0, br * 0.4, br * 0.15), tip, br, br * 0.1, m=bm, name='beak_up')
        cone_to(jaw, V(0, br * 0.4, 0), V(0, -bl * 0.92, -drop * 0.8 + br * 0.3), br * 0.72, br * 0.08, m=c('beak_low', 'beak'), name='beak_low')
        if c.has('beak_tip'):
            cone_to(head, base + (tip - base) * 0.7, tip, br * 0.32, br * 0.08, m=tip_m, name='beak_tipc')
    elif kind == 'hook':
        tip = base + V(0, -bl * 0.8, -bl * 0.05)
        cone_to(head, base + V(0, br * 0.5, br * 0.2), tip, br, br * 0.45, m=bm, name='beak_up')
        hook_end = tip + V(0, -bl * 0.18, -bl * 0.42)
        cone_to(head, tip + V(0, br * 0.1, 0), hook_end, br * 0.45, br * 0.06, m=tip_m, name='beak_hook')
        cone_to(jaw, V(0, br * 0.4, 0), V(0, -bl * 0.62, br * 0.15), br * 0.6, br * 0.12, m=c('beak_low', 'beak'), name='beak_low')
        if c.has('cere'):
            ball(head, br * 1.05, tuple(base + V(0, br * 0.3, br * 0.25)), scale=(0.9, 0.8, 0.9), m=c('cere'), name='cere')
        tip = hook_end
    elif kind == 'parrot':
        ball(head, br, tuple(base + V(0, -br * 0.3, br * 0.1)), scale=(0.75, 0.9, 1.0), m=bm, name='beak_up')
        tip = base + V(0, -bl * 0.95, -bl * 0.55)
        cone_to(head, base + V(0, -br * 0.6, br * 0.2), tip, br * 0.62, br * 0.08, m=tip_m, name='beak_hook')
        ball(jaw, br * 0.65, (0, -br * 0.5, -br * 0.2), scale=(0.7, 0.9, 0.8), m=c('beak_low', 'beak'), name='beak_low')
    elif kind == 'bent':  # flamingo: thick, bent down half way, dark tip
        mid = base + V(0, -bl * 0.45, br * 0.1)
        tip = mid + V(0, -bl * 0.3, -bl * 0.45)
        cone_to(head, base + V(0, br * 0.3, 0), mid, br, br * 0.8, m=bm, name='beak_a')
        ball(head, br * 0.8, tuple(mid), m=bm, name='beak_knee')
        cone_to(head, mid, tip, br * 0.8, br * 0.25, m=tip_m, name='beak_b')
        ball(jaw, br * 0.3, (0, 0, 0), m=bm, name='jaw_stub')
    elif kind == 'pouch':  # pelican: long flat bill, pouch under it
        tip = base + V(0, -bl, -bl * 0.05)
        up_ob = cone_to(head, base + V(0, br * 0.3, br * 0.2), tip, br, br * 0.35, m=bm, name='beak_up')
        up_ob.scale = (1.0, 1.0, 1.0)
        cone_to(head, tip + V(0, br * 0.2, 0), tip + V(0, -br * 0.15, -br * 0.6), br * 0.35, br * 0.1, m=tip_m, name='beak_hook')
        pouch = ball(jaw, 1.0, (0, -bl * 0.45, -br * 0.9), scale=(br * 1.1, bl * 0.48, br * 1.4), m=c('pouch', 'beak'), name='pouch')
        pouch.rotation_euler = (R(-4), 0, 0)
    elif kind == 'toucan':
        tip = base + V(0, -bl, -bl * 0.12)
        o = cone_to(head, base + V(0, br * 0.4, br * 0.1), tip, br, br * 0.25, m=bm, name='beak_up')
        o.scale = (0.55, 1.0, 1.0)
        o2 = cone_to(head, base + (tip - base) * 0.62, tip, br * 0.6, br * 0.24, m=tip_m, name='beak_tipc')
        o2.scale = (0.6, 1.0, 1.0)
        o3 = cone_to(jaw, V(0, br * 0.3, 0), V(0, -bl * 0.92, -bl * 0.05 + br * 0.4), br * 0.6, br * 0.15, m=c('beak_low', 'beak'), name='beak_low')
        o3.scale = (0.55, 1.0, 1.0)
    elif kind == 'puffin':
        prof = [(0.0, br * 0.9), (-bl, -br * 0.05), (-bl * 0.95, -br * 0.3), (0.0, -br * 0.95)]
        prism(head, [(y, z) for y, z in prof], br * 0.7, tuple(base + V(0, br * 0.2, 0)), m=bm, bev=0.002, name='beak_up')
        prof2 = [(0.0, br * 0.95), (-bl * 0.35, br * 0.6), (-bl * 0.35, -br * 0.65), (0.0, -br * 1.0)]
        prism(head, prof2, br * 0.74, tuple(base + V(0, br * 0.2, 0)), m=c('beak_base', 'beak'), bev=0.002, name='beak_base')
        tip = base + V(0, -bl, 0)
        ball(jaw, br * 0.2, (0, 0, 0), m=bm, name='jaw_stub')
    else:
        raise ValueError(kind)
    rig.named['beak_tip'] = empty('beak_tip', head, tuple(tip))
    rig.lengths['beak'] = bl


def bird_wing(rig, P, c, w, side, sx, a, cw, b):
    t = P['wing_t']
    mir = sx < 0
    inner = [(0, -0.35 * cw), (a, -0.32 * cw), (a, 0.6 * cw), (a * 0.5, 0.72 * cw), (0, 0.62 * cw)]
    shape(w, inner, t, (0, 0, 0), m=c('wing'), name='inner' + side, mirror=mir)
    if c.has('covert'):
        cov = [(0, -0.36 * cw), (a, -0.33 * cw), (a, 0.12 * cw), (0, 0.18 * cw)]
        shape(w, cov, t * 0.6, (0, 0, t * 0.55), m=c('covert'), name='covert' + side, mirror=mir)
    if c.has('under'):
        shape(w, inner, t * 0.5, (0, 0, -t * 0.6), m=c('under'), name='under' + side, mirror=mir)
    h = rig.joint('hand' + side, w, (sx * a, 0, 0))
    tip = P['tip']
    tm = c('tip', 'wing')
    if tip == 'point':
        outer = [(0, -0.32 * cw), (b * 0.55, -0.24 * cw), (b, 0.05 * cw), (b * 0.75, 0.32 * cw), (0, 0.6 * cw)]
        shape(h, outer, t * 0.85, (0, 0, 0), m=tm, name='outer' + side, mirror=mir)
    elif tip == 'round':
        outer = [(0, -0.32 * cw), (b * 0.62, -0.27 * cw), (b * 0.95, -0.05 * cw), (b, 0.2 * cw), (b * 0.82, 0.48 * cw), (0, 0.6 * cw)]
        shape(h, outer, t * 0.85, (0, 0, 0), m=tm, name='outer' + side, mirror=mir)
    elif tip == 'flipper':
        outer = [(0, -0.32 * cw), (b * 0.7, -0.2 * cw), (b, 0.15 * cw), (b * 0.6, 0.45 * cw), (0, 0.55 * cw)]
        shape(h, outer, t, (0, 0, 0), m=tm, name='outer' + side, mirror=mir)
    elif tip == 'finger':
        base_pts = [(0, -0.32 * cw), (b * 0.5, -0.3 * cw), (b * 0.56, 0.58 * cw), (0, 0.6 * cw)]
        shape(h, base_pts, t * 0.85, (0, 0, 0), m=tm, name='outer' + side, mirror=mir)
        n = P.get('fingers', 5)
        for i in range(n):
            f = i / (n - 1)
            y0 = -0.28 * cw + f * 0.75 * cw
            ln = b * (0.52 - 0.22 * f)
            ang = -10 + f * 45
            wd = cw * 0.075
            pts = [(0, -wd), (ln, -wd * 0.6), (ln * 1.04, 0), (ln, wd * 0.6), (0, wd)]
            shape(h, pts, t * 0.7, (sx * b * 0.46, y0, 0), rot=(0, 0, sx * ang), m=tm, name=f'finger{side}{i}', mirror=mir)
    rig.lengths['wing'] = a + b


def bird_tail(rig, P, c, tail):
    kind, tl, w = P['tail']
    t = P['wing_t'] * 0.9
    m = c('tail', 'wing')
    if kind == 'fan':
        pts = [(-w * 0.22, 0), (w * 0.22, 0), (w * 0.5, tl * 0.88), (w * 0.28, tl), (-w * 0.28, tl), (-w * 0.5, tl * 0.88)]
    elif kind == 'wedge':
        pts = [(-w * 0.22, 0), (w * 0.22, 0), (w * 0.46, tl * 0.72), (0, tl), (-w * 0.46, tl * 0.72)]
    elif kind == 'long':
        pts = [(-w * 0.25, 0), (w * 0.25, 0), (w * 0.2, tl * 0.8), (0, tl), (-w * 0.2, tl * 0.8)]
    elif kind == 'fork':
        pts = [(-w * 0.2, 0), (w * 0.2, 0), (w * 0.5, tl), (0, tl * 0.62), (-w * 0.5, tl)]
    elif kind == 'square':
        pts = [(-w * 0.25, 0), (w * 0.25, 0), (w * 0.42, tl), (-w * 0.42, tl)]
    elif kind == 'stub':
        pts = [(-w * 0.3, 0), (w * 0.3, 0), (w * 0.3, tl * 0.8), (0, tl), (-w * 0.3, tl * 0.8)]
    elif kind == 'plume':  # ostrich and emu: a soft tuft
        ball(tail, 1.0, (0, tl * 0.4, 0), scale=(w * 0.5, tl * 0.6, w * 0.45), m=m, name='plume')
        return
    else:
        raise ValueError(kind)
    shape(tail, pts, t, (0, 0, 0), m=m, name='tail')
    rz = P['body'][2]
    oval(tail, 1.0, (0, tl * 0.22, -t * 0.5), scale=(w * 0.28, tl * 0.4, min(rz * 0.28, w * 0.18)), m=m, name='tail_base')
    if c.has('tail_tip'):
        band = [(x, y) for x, y in pts if y > tl * 0.7] or pts
        tip_pts = [(-w * 0.45, tl * 0.78), (w * 0.45, tl * 0.78)] + [(x, y) for x, y in pts if y > tl * 0.8][::-1]
        if len(tip_pts) >= 3:
            shape(tail, [(x, y) for x, y in tip_pts], t * 1.1, (0, 0, 0), m=c('tail_tip'), name='tail_tip')
    if kind == 'long' and P.get('streamers'):
        for sx in (-1, 1):
            shape(tail, [(-w * 0.08, 0), (w * 0.08, 0), (w * 0.04, tl * 1.25), (-w * 0.04, tl * 1.25)], t, (sx * w * 0.12, 0, t), m=m, name=f'streamer{sx}')


def bird_foot(P, c, ft, side, sx):
    toe, lr = P['toe'], P['leg_r']
    tm, cm = c('toes', 'leg'), c('claw', 'beak')
    z = -lr * 0.5
    fronts = (-26, 0, 26) if P['toes'] >= 3 else ((-12, 14) if P['toes'] == 2 else (0,))
    tips = []
    for k, ang in enumerate(fronts):
        ln = toe * (1.0 if ang == 0 or P['toes'] == 2 else 0.82)
        if P['toes'] == 2 and ang < 0:
            ln *= 0.55
        tip = V(math.sin(R(ang * sx)) * ln, -math.cos(R(ang)) * ln, z * 1.4)
        cone_to(ft, V(0, 0, z), tip, lr * 0.75, lr * 0.5, m=tm, name=f'toe{side}{k}')
        tips.append(tip)
        if P['talons']:
            cone_to(ft, tip, tip + V(0, -lr * 1.2, -lr * 1.2), lr * 0.55, lr * 0.08, m=cm, name=f'talon{side}{k}')
    if P['toes'] >= 4:
        back = V(0, toe * 0.42, z * 1.4)
        cone_to(ft, V(0, 0, z), back, lr * 0.7, lr * 0.5, m=tm, name=f'toe{side}b')
        if P['talons']:
            cone_to(ft, back, back + V(0, lr * 1.0, -lr * 1.1), lr * 0.5, lr * 0.08, m=cm, name=f'talon{side}b')
    if P['web'] and len(tips) >= 3:
        pts = [(0.0, 0.0)] + sorted(((t.x, t.y * 0.92) for t in tips), key=lambda p: p[0])
        shape(ft, pts, lr * 0.3, (0, 0, z * 1.2), m=c('web', 'toes', 'leg'), name='web' + side)


# --------------------------------------------------------------------- bird poses

def bird_posture(P, pitch=None, neck=None, head=0.0):
    """Joint changes that set the body's pitch (degrees head-up), each neck segment's angle from upright and the head's tilt (+ nose down)."""
    tilt = P['tilt']
    pitch = tilt if pitch is None else pitch
    neck = neck or [a for _, _, a in P['neck']]
    out = {'body': (tilt - pitch, 0, 0)}
    prev_rest, prev_new = -tilt, -pitch
    for i, ((_, _, a), n) in enumerate(zip(P['neck'], neck)):
        out[f'neck{i}'] = ((n - prev_new) - (a - prev_rest), 0, 0)
        prev_rest, prev_new = a, n
    out['head'] = ((head - prev_new) - (-prev_rest), 0, 0)
    return out


def wing_pose(roll=0.0, sweep=0.0, hroll=0.0, hsweep=0.0, twist=0.0):
    """Left wing: roll + raises the tip, sweep + takes it back; the hand joint likewise. Mirrored for the right."""
    return sym({'wingL': (twist, -roll, sweep), 'handL': (0, -hroll, hsweep)})


FOLDED = {'show': ('foldL', 'foldR')}
OPEN = {'show': ('openL', 'openR')}


def bird_rest(rig, P):
    """Where the hips and feet sit when the bird stands."""
    pose_rig(rig, padd(bird_posture(P), FOLDED))
    hips = {s: wpos(rig, 'leg' + s) for s in 'LR'}
    return hips


def bird_feet(P, hips, shift=None, lift=None, curl=None, spread=1.0):
    out = {}
    for s, sx in (('L', 1), ('R', -1)):
        h = hips[s]
        dy = (shift or {}).get(s, 0.0)
        dz = (lift or {}).get(s, 0.0)
        target = (sx * P['stance'] * spread, h.y + dy - P['toe'] * 0.15, P['leg_r'] * 0.75 + dz)
        out[s] = ('leg' + s, 'shin' + s, 'foot' + s, target, (0, 1.0, 0.0), (curl or {}).get(s, 0.0))
    return {'feet': out}


def tucked(curl=70):
    return sym({'legL': (78, 0, 0), 'shinL': (55, 0, 0), 'footL': (curl, 0, 0)})


def bird_frames(rig, P):
    hips = bird_rest(rig, P)
    stand = padd(bird_posture(P), FOLDED)
    F = {}
    flier = P['moves'] == 'fly'
    up, low = P['legs']
    if flier:
        fp = P['fly_pitch']
        fneck = P['fly_neck'] or [min(80, a + 55) for _, _, a in P['neck']]
        fly = padd(bird_posture(P, pitch=fp, neck=fneck, head=0), OPEN, tucked(), {'tail': (P['tail_angle'] * -0.6, 0, 0)})
        amp = P['flap']
        F['idle'] = padd(fly, wing_pose(14 * amp ** 0.5, -4, 6, 4))
        strokes = [(52, 18, -4, 0, -0.01), (6, -12, -8, -4, 0.012), (-40, -16, -6, -4, 0.02), (-8, 24, 12, 38, 0.0)]
        for k, (r, hr, sw, hs, bob) in enumerate(strokes):
            F[f'walk{k}'] = padd(fly, wing_pose(r * amp, sw, hr * amp, hs), {'@body': (0, 0, bob * P['body'][2] * 5)}, {'tail': (4 * (k % 2), 0, 0)})
    else:
        F['idle'] = padd(stand, bird_feet(P, hips))
        S = (up + low) * P['stride']
        lift = (up + low) * 0.22
        bobs = [-0.04, 0.02, -0.04, 0.02]
        heads = P.get('head_bob', 0.0)
        steps = [({'L': -S / 2, 'R': S / 2}, {}, {}),
                 ({'L': 0.0, 'R': 0.0}, {'R': lift}, {'R': 55}),
                 ({'L': S / 2, 'R': -S / 2}, {}, {}),
                 ({'L': 0.0, 'R': 0.0}, {'L': lift}, {'L': 55})]
        for k, (sh, lf, cu) in enumerate(steps):
            nk = [a + heads * (1 if k % 2 == 0 else -0.6) for _, _, a in P['neck']]
            sway = P.get('waddle', 0.0) * (1 if k == 1 else -1 if k == 3 else 0)
            F[f'walk{k}'] = padd(bird_posture(P, neck=nk), FOLDED, {'@body': (0, 0, bobs[k] * (up + low) * 0.25), 'root': (0, sway, 0)},
                                 bird_feet(P, hips, sh, lf, cu), {'tail': (0, 0, 4 * (1 if k < 2 else -1))})
        # Pecking at the ground: bend the body and neck until the beak touches it.
        down = bird_posture(P, pitch=P['tilt'] - P.get('graze_pitch', 30), neck=[min(150, a + P.get('graze_bend', 70)) for _, _, a in P['neck']], head=60)
        base = padd(stand, bird_feet(P, hips))

        def make(t):
            return padd(lerp_pose(base, padd(down, FOLDED, bird_feet(P, hips)), t))
        t = solve_t(rig, make, lambda r: wpos(r, 'beak_tip').z, 0.005, 0.0, 1.6)
        F['graze0'] = make(t)
        F['graze1'] = padd(make(t * 0.72), {'head': (-12, 0, 0), 'jaw': (14, 0, 0)})
    # Attacks, pain, death.
    if P['attack'] == 'talon':
        F['attack0'] = padd(bird_posture(P, pitch=40, neck=[a - 10 for _, _, a in P['neck']], head=-10), OPEN, wing_pose(70, 28, 30, 20),
                            sym({'legL': (-55, 0, 0), 'shinL': (-30, 0, 0), 'footL': (-50, 0, 0)}), {'tail': (25, 0, 0)})
        F['attack1'] = padd(bird_posture(P, pitch=28, neck=[a + 25 for _, _, a in P['neck']], head=10), OPEN, wing_pose(-15, -20, -10, -10),
                            sym({'legL': (-85, 0, 0), 'shinL': (-20, 0, 0), 'footL': (-80, 0, 0)}), {'jaw': (25, 0, 0), 'tail': (15, 0, 0)})
        if flier:
            F['attack0'] = padd(F['attack0'], {'@body': (0, 0, 0)})
    else:
        base_feet = {} if flier else bird_feet(P, hips)
        wings = padd(OPEN, wing_pose(45, 30, 10, 30)) if flier or P.get('wing_threat') else FOLDED
        legs = tucked() if flier else {}
        F['attack0'] = padd(bird_posture(P, pitch=P['tilt'] + 14, neck=[a - 20 for _, _, a in P['neck']], head=-15), wings, base_feet, legs, {'jaw': (20, 0, 0)})
        wings1 = padd(OPEN, wing_pose(10, -10, -10, 0)) if flier or P.get('wing_threat') else FOLDED
        F['attack1'] = padd(bird_posture(P, pitch=P['tilt'] - 18, neck=[a + 40 for _, _, a in P['neck']], head=25), wings1, base_feet, legs, {'jaw': (30, 0, 0)})
    feet = {} if flier else bird_feet(P, hips)
    flail = 55 if flier else 74
    F['pain'] = padd(bird_posture(P, pitch=P['tilt'] + 18, neck=[a - 25 for _, _, a in P['neck']], head=-25), OPEN, wing_pose(flail, 10, 25, 25),
                     feet, tucked() if flier else {}, {'jaw': (25, 0, 0), 'tail': (20, 0, 0)})
    if (P['death'] or ('back' if flier else 'side')) == 'side':
        limp = [a + 70 for _, _, a in P['neck']]
        F['death0'] = padd(bird_posture(P, pitch=P['tilt'] + 25, neck=[a - 35 for _, _, a in P['neck']], head=-35), OPEN, wing_pose(flail, 10, 20, 20), feet, {'jaw': (30, 0, 0)})
        F['death1'] = padd(bird_posture(P, pitch=P['tilt'] - 10, neck=[a + 30 for _, _, a in P['neck']], head=20), FOLDED,
                           sym({'legL': (-20, 0, 0), 'shinL': (30, 0, 0)}), {'root': (0, 50, 40)})
        lie = padd(bird_posture(P, pitch=0, neck=limp, head=40), FOLDED, sym({'legL': (-30, 0, 0), 'shinL': (25, 0, 0), 'footL': (40, 0, 0)}))
        F['death2'] = padd(lie, {'root': (0, 82, 65)})
        F['death3'] = padd(lie, {'root': (0, 90, 72), 'show': ('pool',)})
        F['death4'] = padd(lie, {'root': (0, 90, 72), 'jaw': (12, 0, 0), 'show': ('pool',)})
    else:
        curled = sym({'legL': (-30, 0, 10), 'shinL': (60, 0, 0), 'footL': (80, 0, 0)})
        F['death0'] = padd(bird_posture(P, pitch=P['tilt'] + 40, neck=[a - 40 for _, _, a in P['neck']], head=-40), OPEN, wing_pose(65, -5, 30, 10),
                           curled, {'jaw': (30, 0, 0)})
        F['death1'] = padd(bird_posture(P, pitch=10, neck=[a + 20 for _, _, a in P['neck']], head=20), OPEN, wing_pose(35, 20, 20, 30), curled,
                           {'root': (0, 75, 20), 'jaw': (20, 0, 0)})
        lie = padd(bird_posture(P, pitch=0, neck=[min(95, a + 50) for _, _, a in P['neck']], head=30), OPEN, curled, {'tail': (-P['tail_angle'], 0, 0)})
        F['death2'] = padd(lie, wing_pose(20, 15, 10, 15), {'root': (0, 160, 25), 'neck0': (0, 0, 20)})
        F['death3'] = padd(lie, wing_pose(-8, 10, -4, 10), {'root': (0, 178, 28), 'neck0': (0, 0, 30), 'show': ('pool',)})
        F['death4'] = padd(lie, wing_pose(-10, 12, -6, 12), {'root': (0, 180, 28), 'neck0': (0, 0, 34), 'jaw': (14, 0, 0), 'show': ('pool',)})
    for name, parts in P.get('show_extra', {}).items():
        for k in [k for k in F if k == name or k.startswith(name + '*')] or ([name] if name in F else []):
            F[k]['show'] = tuple(F[k].get('show', ())) + tuple(parts)
    for name, extra in P.get('pose_extra', {}).items():
        if name in F:
            F[name] = padd(F[name], extra)
    return F


# ===================================================================== snakes, eels, worms, caecilians, centipedes
# A chain of round segments laid along a path worked out for each frame: the path's heading
# swings from side to side (slithering, swimming), its pitch lifts the front (a raised cobra,
# a strike) and a twist about it rolls segments belly-up. Segment 0 is behind the head; the
# body runs back along +Y. Lengths in the numbers are fractions of the body's length.

SNAKE = dict(length=1.0, segs=22, girth=0.03, neck=0.1, tailf=0.32, flat=0.86, head=('oval', 2.7, 1.3, 0.9), eye=0.24,
             wave=(0.46, 54), idle_raise=14, pattern=None, period=2, hood=False, rattle=False, fins=None, legs=0, leg_len=2.4,
             attack='strike', tongue=True, belly=True, blunt_tail=False, antennae=0.0, fangs=True, worm=False)


def snake_radius(P, u):
    R_ = P['girth'] * P['length']
    n = P['neck']
    neck = 0.72 + 0.28 * min(1.0, u / n) if n > 0 else 1.0
    tf = P['tailf']
    if P['blunt_tail']:
        tail = 1.0 if u < 1 - tf else max(0.55, 1 - (u - (1 - tf)) / tf * 0.45)
    else:
        tail = 1.0 if u < 1 - tf else max(0.1, 1 - ((u - (1 - tf)) / tf) ** 1.3 * 0.9)
    return R_ * neck * tail


def snake_build(rig, P, c):
    j = rig.joint
    L, N = P['length'], P['segs']
    P['_len'] = L
    ds = L / N
    flat = P['flat']
    body = j('body', rig.root, (0, 0, 0))
    rnd = random.Random(hash(P.get('seed', 3)))
    marks = P['pattern']
    for i in range(N):
        u = (i + 0.5) / N
        r = snake_radius(P, u)
        seg = j(f'seg{i}', body, (0, (i + 0.5) * ds, r))
        stretch = max(1.0, 1.12 * ds / r)
        bm = c('body')
        if marks == 'bands' and (i // P['period']) % 2 == 1:
            bm = c('mark')
        if marks == 'rings3' and i % 4 == 0:
            bm = c('mark')
        if P.get('extras_seg', {}).get(i) == 'band':
            bm = c('band')
        sx_, sz_ = (0.5, 1.75) if P.get('paddle') and u > 0.76 else (1.0, 1.0)
        ball(seg, r, (0, 0, 0), scale=(sx_, stretch, flat * sz_), m=bm, name=f'seg{i}')
        if P['belly']:
            ball(seg, r * 0.94, (0, 0, -r * flat * 0.2), scale=(0.92 * sx_, stretch, flat * 0.78 * sz_), m=c('belly', 'body'), name=f'belly{i}')
        top = r * flat * 0.9
        if marks == 'saddles' and i % P['period'] == 0 and 0.06 < u < 0.97:
            ball(seg, r * 0.8, (0, 0, top * 0.55), scale=(1.1, stretch * 0.75, 0.55), m=c('mark'), name=f'saddle{i}')
            if c.has('mark2'):
                ball(seg, r * 0.42, (0, 0, top * 0.72), scale=(1.1, stretch * 0.7, 0.5), m=c('mark2'), name=f'saddle2{i}')
        elif marks == 'diamonds' and i % P['period'] == 0 and 0.05 < u < 0.9:
            box(seg, (r * 1.15, r * 1.15, r * 0.25), (0, 0, top * 0.8), (0, 0, 45), m=c('mark'), bev=0.0, name=f'diamond{i}')
            box(seg, (r * 0.6, r * 0.6, r * 0.27), (0, 0, top * 0.82), (0, 0, 45), m=c('mark2', 'belly'), bev=0.0, name=f'diamond_in{i}')
        elif marks == 'stripe':
            box(seg, (r * 0.32, ds * 1.05, r * 0.2), (0, 0, top * 0.92), m=c('mark'), bev=0.0, name=f'stripe{i}')
        elif marks == 'spots' and 0.05 < u < 0.95:
            for k in range(2):
                a = rnd.uniform(-1.1, 1.1)
                ball(seg, r * 0.28, (math.sin(a) * r * 0.92, rnd.uniform(-0.3, 0.3) * ds, math.cos(a) * r * flat * 0.92), scale=(1, 1, 0.5), m=c('mark'), name=f'spot{i}{k}')
        elif marks == 'rings':
            cyl(seg, r * 1.03, ds * 0.14, (0, ds * 0.45, 0), m=c('mark'), seg=14, axis='Y', name=f'ring{i}').scale = (1, 1, flat)
        if P['fins'] and u > 0.08:
            fh = P['fins'] * L * (1.0 if u < 0.9 else max(0.3, (1 - u) / 0.1))
            box(seg, (r * 0.12, ds * 1.08, fh), (0, 0, r * flat * 0.8 + fh * 0.45), m=c('fin', 'body'), bev=0.0, name=f'fin{i}')
            if u > 0.45:
                box(seg, (r * 0.12, ds * 1.08, fh * 0.8), (0, 0, -r * flat * 0.8 - fh * 0.35), m=c('fin', 'body'), bev=0.0, name=f'anal{i}')
        if P['legs'] and 0 < i < N - 1:
            pairs = P['legs']
            for q in range(pairs):
                for side, sx in (('L', 1), ('R', -1)):
                    lj = j(f'cl{i}_{q}{side}', seg, (sx * r * 0.7, (q - (pairs - 1) / 2) * ds * 0.45, -r * 0.1))
                    ll = P['leg_len'] * r
                    kneep = V(sx * ll * 0.55, -ll * 0.1, r * 0.25)
                    tip = V(sx * ll * 0.85, -ll * 0.15, -r * 0.92)
                    cone_to(lj, V(0, 0, 0), kneep, r * 0.16, r * 0.12, m=c('leg'), seg=6, name=f'legA{i}{q}{side}')
                    cone_to(lj, kneep, tip, r * 0.12, r * 0.05, m=c('leg'), seg=6, name=f'legB{i}{q}{side}')
    if P['rattle']:
        last = rig.joints[f'seg{N - 1}']
        r = snake_radius(P, 1.0) * 1.4
        for k in range(5):
            ball(last, r * (1.25 - k * 0.12), (0, ds * 0.4 + k * r * 1.05, 0), scale=(0.75, 0.55, 1.0), m=c('rattle'), name=f'rattle{k}')
    # The head on segment 0, pointing -Y.
    R_ = P['girth'] * L
    kind, hl, hw, hh = P['head']
    hl, hw, hh = hl * R_, hw * R_, hh * R_
    head = j('head', rig.joints['seg0'], (0, -ds * 0.35, 0))
    hm = c('head', 'body')
    if kind == 'tri':
        ball(head, 1.0, (0, -hl * 0.38, hh * 0.05), scale=(hw * 0.62, hl * 0.42, hh * 0.5), m=hm, name='jowls')
        ball(head, 1.0, (0, -hl * 0.72, hh * 0.0), scale=(hw * 0.36, hl * 0.4, hh * 0.42), m=hm, name='snout')
    elif kind == 'blunt':
        ball(head, 1.0, (0, -hl * 0.35, 0), scale=(hw * 0.5, hl * 0.5, hh * 0.5), m=hm, name='skull')
    else:
        ball(head, 1.0, (0, -hl * 0.45, hh * 0.05), scale=(hw * 0.5, hl * 0.5, hh * 0.5), m=hm, name='skull')
        ball(head, 1.0, (0, -hl * 0.75, 0), scale=(hw * 0.36, hl * 0.3, hh * 0.4), m=hm, name='snout')
    if c.has('head_mark'):
        ball(head, 1.0, (0, -hl * 0.3, hh * 0.2), scale=(hw * 0.4, hl * 0.32, hh * 0.32), m=c('head_mark'), name='head_mark')
    if c.has('collar'):
        ball(rig.joints['seg0'], R_ * 0.98, (0, 0, R_ * 0.1), scale=(1.03, 1.0, P['flat'] * 1.02), m=c('collar'), name='collar')
    if kind != 'blunt' or P['eye'] > 0:
        er = P['eye'] * R_
        for sx in (-1, 1):
            ball(head, er, (sx * hw * 0.42, -hl * 0.62, hh * 0.22), m=c('eye'), name=f'eye{sx}')
    jaw = j('jaw', head, (0, -hl * 0.12, -hh * 0.22))
    ball(jaw, 1.0, (0, -hl * 0.42, -hh * 0.03), scale=(hw * 0.42, hl * 0.46, hh * 0.18), m=c('belly', 'body') if kind != 'blunt' else hm, name='jaw')
    if kind != 'blunt':
        ball(head, 1.0, (0, -hl * 0.52, -hh * 0.2), scale=(hw * 0.36, hl * 0.4, hh * 0.12), m=c('mouth'), name='mouth')
    if P['fangs']:
        fangs = empty('fangs', head)
        for sx in (-1, 1):
            cone_to(fangs, V(sx * hw * 0.2, -hl * 0.85, -hh * 0.18), V(sx * hw * 0.2, -hl * 0.88, -hh * 0.62), hh * 0.09, hh * 0.015, m=c('fang'), name=f'fang{sx}')
        rig.parts['fangs'] = fangs
    if P['tongue']:
        tongue = empty('tongue', head)
        base = V(0, -hl * 0.95, -hh * 0.2)
        mid = base + V(0, -hl * 0.45, -hh * 0.05)
        cone_to(tongue, base, mid, hh * 0.06, hh * 0.05, m=c('tongue'), seg=6, name='tongue')
        for sx in (-1, 1):
            cone_to(tongue, mid, mid + V(sx * hw * 0.16, -hl * 0.22, -hh * 0.05), hh * 0.05, hh * 0.02, m=c('tongue'), seg=6, name=f'fork{sx}')
        rig.parts['tongue'] = tongue
    if P['antennae']:
        for sx in (-1, 1):
            cone_to(head, V(sx * hw * 0.2, -hl * 0.8, hh * 0.15), V(sx * hw * 1.4, -hl * 0.8 - P['antennae'] * L, hh * 0.9), hh * 0.08, hh * 0.03, m=c('leg'), seg=6, name=f'antenna{sx}')
    if P['legs'] and P.get('forcipules'):
        for sx in (-1, 1):
            cone_to(head, V(sx * hw * 0.3, -hl * 0.6, -hh * 0.3), V(sx * hw * 0.15, -hl * 1.15, -hh * 0.35), hh * 0.14, hh * 0.03, m=c('fang', 'leg'), seg=6, name=f'forcipule{sx}')
    if P.get('stalks'):
        for sx in (-1, 1):
            for k, (ln, rr) in enumerate(((P['stalks'], 0.07), (P['stalks'] * 0.35, 0.05))):
                a = V(sx * hw * (0.35 if k == 0 else 0.4), -hl * (0.55 if k == 0 else 0.95), hh * (0.4 if k == 0 else -0.1))
                b = a + V(sx * ln * L * 0.3, -ln * L * 0.45, ln * L * (0.85 if k == 0 else 0.3))
                cone_to(head, a, b, hh * rr * 2.2, hh * rr * 1.6, m=c('head', 'body'), seg=6, name=f'stalk{sx}{k}')
                if k == 0:
                    ball(head, hh * 0.2, tuple(b), m=c('eye'), name=f'stalkeye{sx}')
    if P.get('shell'):
        si = int(P['shell'][0] * N)
        sj = rig.joints[f'seg{si}']
        rr = P['shell'][1] * L
        r0 = snake_radius(P, P['shell'][0])
        sh = empty('shell', sj, (0, 0, r0 * flat * 0.6 + rr * 0.8))
        for k in range(30):
            a = k * 0.36
            r = rr * math.exp(-0.085 * a)
            ball(sh, r * 0.62, (0, math.cos(a) * r * 0.55 + rr * 0.1, math.sin(a) * r * 0.55), scale=(0.88, 1.0, 1.0),
                 m=c('shell') if (k // 3) % 2 == 0 else c('shell2', 'shell'), name=f'whorl{k}')
        ball(sh, rr * 0.9, (0, rr * 0.1, 0), scale=(0.82, 1.0, 1.0), m=c('shell'), name='shell_body')
        ball(sh, rr * 0.22, (0, rr * 0.1, 0), scale=(1.15, 1.0, 1.0), m=c('shell2', 'shell'), name='umbilicus')
    if P['hood']:
        hood = empty('hood', rig.joints['seg1'])
        ball(hood, 1.0, (0, ds * 0.6, R_ * 0.1), scale=(R_ * 3.1, ds * 2.6, R_ * 0.32), m=c('hood', 'body'), name='hood_back')
        ball(hood, 1.0, (0, ds * 0.6, -R_ * 0.05), scale=(R_ * 2.9, ds * 2.4, R_ * 0.3), m=c('hood_front', 'belly', 'body'), name='hood_front')
        if c.has('hood_mark'):
            for sx in (-1, 1):
                ball(hood, R_ * 0.55, (sx * R_ * 1.3, ds * 0.4, R_ * 0.16), scale=(1, 1, 0.35), m=c('hood_mark'), name=f'spectacle{sx}')
        rig.parts['hood'] = hood
    rig.named['beak_tip'] = empty('mouth_tip', head, (0, -hl, 0))


def snake_place(rig, P, yaw, pitch=None, twist=None, anchor=(0.0, 1.0), lift=0.0):
    """Lay the segments along the path whose heading is yaw(u) and pitch pitch(u) (radians, u = 0 at the head, + lifts the front)."""
    L, N = P['_len'], P['segs']
    steps = N * 8
    ds = L / steps
    p = Vector((0.0, 0.0, 0.0))
    samples = []
    for i in range(steps + 1):
        u = i / steps
        th, ps = yaw(u), (pitch(u) if pitch else 0.0)
        d = Vector((math.sin(th) * math.cos(ps), math.cos(th) * math.cos(ps), -math.sin(ps)))
        samples.append((p.copy(), d))
        p = p + d * ds
    segs = []
    for i in range(N):
        u = (i + 0.5) / N
        k = min(steps, int(round(u * steps)))
        pos, d = samples[k]
        segs.append((u, pos, d))
    zmin = min(pos.z for u, pos, _ in segs if u <= P.get('ground_until', 1.0))
    sel = [pos for u, pos, _ in segs if anchor[0] <= u <= anchor[1]]
    cx = sum(q.x for q in sel) / len(sel)
    cy = sum(q.y for q in sel) / len(sel)
    for i, (u, pos, d) in enumerate(segs):
        r = snake_radius(P, u)
        e = rig.joints[f'seg{i}']
        q = (-d).to_track_quat('-Y', 'Z')
        if twist:
            q = q @ Euler((0, R(twist(u)), 0)).to_quaternion()
        e.rotation_euler = q.to_euler()
        e.location = (pos.x - cx, pos.y - cy, pos.z - zmin + r * P['flat'] + lift)
    bpy.context.view_layer.update()


def wave(P, phase, amp=None, lam=None, ramp=0.16, front=None):
    lam_, amp_ = P['wave']
    lam, amp = lam or lam_, R(amp if amp is not None else amp_)
    k = math.tau / lam

    def f(u):
        g = min(1.0, u / ramp) if ramp > 0 else 1.0
        g = g * g * (3 - 2 * g)
        out = amp * g * math.sin(k * u - phase)
        if front:
            out += front(u)
        return out
    return f


def raise_front(deg, until, ease=0.1, tail=None):
    """Pitch: the front up at `deg` to u = until, easing to flat by until + ease; optionally the tail tip raised too."""
    def f(u):
        if u < until:
            out = R(deg)
        elif u < until + ease:
            t = (u - until) / ease
            out = R(deg) * (1 - t * t * (3 - 2 * t))
        else:
            out = 0.0
        if tail and u > 1 - tail[1]:
            t = (u - (1 - tail[1])) / tail[1]
            out -= R(tail[0]) * t
        return out
    return f


def snake_leg_gait(P, phase, amp=28):
    out = {}
    if not P['legs']:
        return out
    N = P['segs']
    for i in range(1, N - 1):
        for q in range(P['legs']):
            a = amp * math.sin(i * 0.9 + q * 0.45 - phase)
            out[f'cl{i}_{q}L'] = (0, 0, a)
            out[f'cl{i}_{q}R'] = (0, 0, a)
    return out


def snake_frames(rig, P):
    F = {}
    raise_idle = P['idle_raise']
    sh = ('tongue',) if P['tongue'] else ()

    def pose(yaw, pitch=None, twist=None, anchor=(0.0, 1.0), head=0.0, jaw=0.0, show=(), extra=None, lift=0.0, turn=0.0):
        p0 = pitch(0.0) if pitch else 0.0
        d = {'head': (math.degrees(p0) + head, 0, 0), 'jaw': (jaw, 0, 0), 'show': tuple(show), 'root': (0, 0, turn),
             'post': [lambda r, y=yaw, pi=pitch, tw=twist, an=anchor, li=lift: snake_place(r, P, y, pi, tw, an, li)]}
        if extra:
            d = padd(d, extra)
        return d
    tail_up = (55, 0.14) if P['rattle'] else None
    rest_pitch = raise_front(raise_idle, 0.05, 0.12, tail_up)
    F['idle'] = pose(wave(P, 0.9, amp=P['wave'][1] * P.get('idle_amp', 1.45), lam=P['wave'][0] * 0.72), rest_pitch, show=sh, extra=snake_leg_gait(P, 0, 0))
    for k in range(4):
        ph = k * math.pi / 2
        F[f'walk{k}'] = pose(wave(P, ph), raise_front(raise_idle * 0.6, 0.04, 0.1, tail_up), show=sh if k % 2 else (), extra=snake_leg_gait(P, ph))
    att = P['attack']
    if P['hood']:
        up = raise_front(84, 0.2, 0.14)
        F['attack0'] = pose(wave(P, 0.5, amp=30, front=lambda u: 0.0), up, anchor=(0.4, 1.0), head=8, jaw=18, show=('hood', 'fangs'))
        F['attack1'] = pose(wave(P, 0.5, amp=30), raise_front(38, 0.16, 0.16), anchor=(0.4, 1.0), head=12, jaw=55, show=('hood', 'fangs'))
        F['pain'] = pose(wave(P, 2.0, amp=55, lam=0.32), raise_front(60, 0.14, 0.12), anchor=(0.4, 1.0), head=-25, jaw=40, show=('hood',))
    elif att == 'bite':  # worms, caecilians and millipedes: a lunge with the front end
        F['attack0'] = pose(wave(P, 0.5, amp=30), raise_front(22, 0.12, 0.1), anchor=(0.4, 1.0), head=-10, jaw=10, extra=snake_leg_gait(P, 1))
        F['attack1'] = pose(wave(P, 0.5, amp=8), raise_front(5, 0.1, 0.1), anchor=(0.4, 1.0), head=8, jaw=35, extra=snake_leg_gait(P, 2), show=('fangs',) if P['fangs'] else ())
        F['pain'] = pose(wave(P, 2.0, amp=55, lam=0.32), raise_front(25, 0.12, 0.1), anchor=(0.3, 1.0), head=-20, jaw=30, extra=snake_leg_gait(P, 3))
    else:
        coil = lambda u: (R(70) * math.sin(math.tau * u / 0.26) if u < 0.26 else 0.0)
        F['attack0'] = pose(wave(P, 0.6, amp=28, front=coil), raise_front(40, 0.18, 0.12, tail_up), anchor=(0.4, 1.0), head=6, jaw=12)
        F['attack1'] = pose(wave(P, 0.6, amp=28, ramp=0.4), raise_front(14, 0.12, 0.12, tail_up), anchor=(0.4, 1.0), head=10, jaw=58, show=('fangs',) if P['fangs'] else ())
        F['pain'] = pose(wave(P, 2.0, amp=58, lam=0.3), raise_front(30, 0.12, 0.1), anchor=(0.3, 1.0), head=-25, jaw=40)
    F['death0'] = pose(wave(P, 1.2, amp=62, lam=0.34), raise_front(28, 0.1, 0.1), head=-20, jaw=45, extra=snake_leg_gait(P, 2, 40), turn=35)
    F['death1'] = pose(wave(P, 2.2, amp=45, lam=0.42), raise_front(8, 0.08, 0.08), twist=lambda u: 90 * min(1, u * 2), jaw=35, extra=snake_leg_gait(P, 3, 30), turn=60)
    F['death2'] = pose(wave(P, 2.6, amp=34, lam=0.5), twist=lambda u: 150, jaw=30, extra=snake_leg_gait(P, 0, 15), turn=75)
    F['death3'] = pose(wave(P, 2.8, amp=30, lam=0.55), twist=lambda u: 180, jaw=25, show=('pool',), extra=snake_leg_gait(P, 0, 5), turn=80)
    F['death4'] = pose(wave(P, 2.8, amp=30, lam=0.55), twist=lambda u: 180, jaw=20, show=('pool',), turn=80)
    if P.get('shell'):  # a snail does not roll over: it sags flat behind its shell, head down
        for k, (amp, turn) in zip(('death0', 'death1', 'death2', 'death3', 'death4'), ((14, 20), (10, 35), (8, 45), (6, 50), (6, 50))):
            F[k] = pose(wave(P, 1.0, amp=amp, lam=0.5), head=-30, show=('pool',) if k in ('death3', 'death4') else (), turn=turn)
    return F


# ===================================================================== lizards, crocodilians, salamanders
# The snake's spine with four sprawling legs: each leg's upper part reaches out sideways,
# the elbow or knee sits above the line to the foot, and the foot is planted flat. Walking
# is a trot (front-left with hind-right) with the spine bending from side to side.

SPRAWL = dict(length=1.0, segs=18, girth=0.055, neck=0.06, tailf=0.58, flat=0.62, blunt_tail=False, head=('lizard', 3.0, 1.6, 0.9),
              eye=0.2, snout=0.4, teeth=0, legs=(0.1, 0.38, 0.075, 0.07, 0.04, 0.011), hind_scale=1.15, toes=5, stand=0.5, splay=0.95,
              wave=(1.3, 16), idle_raise=10, scutes=False, spines=0.0, pattern=None, period=2, dewlap=None, gills=False, casque=False,
              attack='bite', tongue=False, belly=True, curl_tail=False, tail_fin=0.0, stride=0.85, leg_root=0.8)


def flat_cone(parent, a, b, r, r2, flatten, m, name):
    ob = cone_to(parent, a, b, r, r2, m=m, seg=14, name=name)
    ob.scale = (1.0, flatten, 1.0)
    return ob


def sprawl_build(rig, P, c):
    j = rig.joint
    L, N = P['length'], P['segs']
    P['_len'] = L
    ds = L / N
    flat = P['flat']
    body = j('body', rig.root, (0, 0, 0))
    rnd = random.Random(7)
    tail0 = 1 - P['tailf']
    for i in range(N):
        u = (i + 0.5) / N
        r = snake_radius(P, u)
        seg = j(f'seg{i}', body, (0, (i + 0.5) * ds, r * flat))
        stretch = max(1.0, 1.12 * ds / r)
        bm = c('body')
        pat = P['pattern']
        if pat == 'tailbands' and u > tail0 + 0.05 and (i // P['period']) % 2 == 1:
            bm = c('mark')
        if pat == 'crossbands' and i % 3 == 1 and u > 0.15:
            bm = c('mark')
        if P.get('blue_tail') and u > tail0 + 0.04:
            bm = c('tail')
        ball(seg, r, (0, 0, 0), scale=(1.0, stretch, flat), m=bm, name=f'seg{i}')
        if P['belly']:
            ball(seg, r * 0.95, (0, 0, -r * flat * 0.22), scale=(0.94, stretch, flat * 0.72), m=c('belly', 'body'), name=f'belly{i}')
        top = r * flat
        if P['scutes'] and 0.05 < u < 0.97:
            if u < tail0 + 0.25:
                for sx in (-1, 1):
                    box(seg, (r * 0.22, ds * 0.62, r * 0.16), (sx * r * 0.32, 0, top * 0.93), m=c('scute', 'body'), bev=0.0, name=f'scute{i}{sx}')
                if u > tail0:
                    for sx in (-1, 1):
                        h = r * 0.5
                        box(seg, (r * 0.07, ds * 0.7, h), (sx * r * 0.3, 0, top * 0.85 + h * 0.4), m=c('scute', 'body'), bev=0.0, name=f'crest{i}{sx}')
            else:
                h = r * 0.9
                box(seg, (r * 0.09, ds * 0.75, h), (0, 0, top * 0.8 + h * 0.4), m=c('scute', 'body'), bev=0.0, name=f'crest{i}')
        if P['spines'] and u < tail0 + 0.3 and u > 0.02:
            h = P['spines'] * L * (1.0 if u < tail0 else max(0.2, 1 - (u - tail0) / 0.3))
            cone_to(seg, V(0, 0, top * 0.8), V(0, ds * 0.4, top * 0.8 + h), r * 0.12, r * 0.02, m=c('spine', 'body'), seg=6, name=f'spine{i}')
        if P['tail_fin'] and u > tail0:
            h = P['tail_fin'] * L
            box(seg, (r * 0.08, ds * 1.08, h), (0, 0, top * 0.6 + h * 0.4), m=c('fin', 'body'), bev=0.0, name=f'tfin{i}')
            box(seg, (r * 0.08, ds * 1.08, h * 0.7), (0, 0, -top * 0.6 - h * 0.25), m=c('fin', 'body'), bev=0.0, name=f'tfinb{i}')
        if pat == 'spots' and 0.04 < u < 0.92:
            for k in range(2):
                a = rnd.uniform(-1.2, 1.2)
                ball(seg, r * 0.24, (math.sin(a) * r * 0.9, rnd.uniform(-0.35, 0.35) * ds, math.cos(a) * top * 0.92), scale=(1, 1, 0.45), m=c('mark'), name=f'spot{i}{k}')
        if pat == 'stripes' and u < tail0 + 0.2:
            for sx in (-1, 1):
                box(seg, (r * 0.16, ds * 1.05, r * 0.12), (sx * r * 0.45, 0, top * 0.86), m=c('mark'), bev=0.0, name=f'stripe{i}{sx}')
    # Legs.
    up, low, foot, lr = (x * L for x in P['legs'][2:6])
    for nm0, u0, sc in (('F', P['legs'][0], 1.0), ('H', P['legs'][1], P['hind_scale'])):
        i = min(N - 1, int(u0 * N))
        seg = rig.joints[f'seg{i}']
        r = snake_radius(P, (i + 0.5) / N)
        for side, sx in (('L', 1), ('R', -1)):
            nm = nm0 + side
            a = j('ul' + nm, seg, (sx * r * P['leg_root'], 0, -r * flat * 0.15))
            ball(a, lr * 1.6 * sc, (0, 0, 0), m=c('leg', 'body'), name='shoulder' + nm)
            limb(a, up * sc, lr * 1.5 * sc, lr * 1.05 * sc, c('leg', 'body'), 'upper' + nm)
            b = j('ll' + nm, a, (0, 0, -up * sc))
            ball(b, lr * 1.1 * sc, (0, 0, 0), m=c('leg', 'body'), name='elbow' + nm)
            limb(b, low * sc, lr * 1.0 * sc, lr * 0.8 * sc, c('leg', 'body'), 'lower' + nm)
            f = j('ft' + nm, b, (0, 0, -low * sc))
            n = P['toes']
            fl = foot * sc * (1.0 if nm0 == 'F' else 1.25)
            ball(f, lr * 1.1 * sc, (0, -fl * 0.1, -lr * 0.3), scale=(1.3, 1.3, 0.6), m=c('foot', 'leg', 'body'), name='pad' + nm)
            for k in range(n):
                ang = (-50 + 95 * k / max(1, n - 1)) if n > 1 else 0
                ln = fl * (0.65 + 0.35 * math.sin(math.pi * (k + 0.5) / n))
                tip = V(sx * math.sin(R(ang)) * ln, -math.cos(R(ang)) * ln, -lr * 0.35)
                cone_to(f, V(0, 0, -lr * 0.3), tip, lr * 0.45 * sc, lr * 0.25 * sc, m=c('foot', 'leg', 'body'), seg=6, name=f'toe{nm}{k}')
                if P.get('toe_pads'):
                    ball(f, lr * 0.5 * sc, tuple(tip), scale=(1, 1, 0.5), m=c('foot', 'leg', 'body'), name=f'tpad{nm}{k}')
                elif P.get('claws', True):
                    cone_to(f, tip, tip + V(sx * math.sin(R(ang)), -math.cos(R(ang)), -0.4) * lr * 1.1, lr * 0.25 * sc, lr * 0.04, m=c('claw', 'foot', 'leg', 'body'), seg=6, name=f'claw{nm}{k}')
            rig.lengths['ul' + nm] = up * sc
            rig.lengths['ll' + nm] = low * sc
    # Head on segment 0, pointing -Y, and the lower jaw.
    R_ = P['girth'] * L
    kind, hl, hw, hh = P['head']
    hl, hw, hh = hl * R_, hw * R_, hh * R_
    head = j('head', rig.joints['seg0'], (0, -ds * 0.45, 0))
    hm = c('head', 'body')
    jaw = j('jaw', head, (0, -hl * 0.16, -hh * 0.26))
    sn = P['snout']
    if kind in ('croc', 'gharial'):
        ball(head, 1.0, (0, -hl * 0.12, hh * 0.08), scale=(hw * 0.5, hl * 0.2, hh * 0.5), m=hm, name='skull')
        if kind == 'gharial':
            flat_cone(head, V(0, -hl * 0.22, -hh * 0.05), V(0, -hl, -hh * 0.12), hw * 0.2, hw * 0.12, 0.7, hm, 'snout')
            ball(head, hw * 0.2, (0, -hl * 0.97, -hh * 0.08), scale=(1.1, 1.0, 0.8), m=hm, name='bulb')
            flat_cone(jaw, V(0, 0, 0), V(0, -hl * 0.82, 0.0), hw * 0.17, hw * 0.1, 0.5, c('belly', 'body'), 'jaw')
        else:
            flat_cone(head, V(0, -hl * 0.2, -hh * 0.04), V(0, -hl, -hh * 0.12), hw * 0.44, hw * sn, 0.42, hm, 'snout')
            ball(head, hw * sn * 0.9, (0, -hl * 0.97, -hh * 0.06), scale=(1.0, 0.8, 0.55), m=hm, name='snout_tip')
            ball(head, hw * 0.1, (0, -hl * 0.96, hh * 0.02), scale=(1.4, 1.0, 0.7), m=hm, name='nostrils')
            flat_cone(jaw, V(0, 0.02 * hl, 0), V(0, -hl * 0.82, 0.0), hw * 0.42, hw * sn * 0.95, 0.3, c('belly', 'body'), 'jaw')
        for sx in (-1, 1):
            ball(head, hw * 0.13, (sx * hw * 0.24, -hl * 0.14, hh * 0.42), m=hm, name=f'eyebump{sx}')
        ball(jaw, 1.0, (0, -hl * 0.4, hh * 0.06), scale=(hw * 0.3, hl * 0.34, hh * 0.08), m=c('mouth'), name='tongue_bed')
        nt = P['teeth']
        for k in range(nt):
            t = k / max(1, nt - 1)
            y = -hl * (0.28 + 0.66 * t)
            wdt = (hw * 0.44 + (hw * (0.12 if kind == 'gharial' else sn) - hw * 0.44) * ((-y / hl - 0.2) / 0.8)) * (0.45 if kind == 'gharial' else 1.0)
            for sx in (-1, 1):
                cone_to(head, V(sx * wdt * 0.85, y, -hh * 0.16), V(sx * wdt * 0.9, y, -hh * 0.36), hh * 0.05, hh * 0.01, m=c('tooth'), seg=5, name=f'tooth{k}{sx}')
    else:
        if kind == 'round':
            ball(head, 1.0, (0, -hl * 0.45, 0), scale=(hw * 0.5, hl * 0.5, hh * 0.5), m=hm, name='skull')
            ball(jaw, 1.0, (0, -hl * 0.3, -hh * 0.02), scale=(hw * 0.45, hl * 0.32, hh * 0.18), m=c('belly', 'body'), name='jaw')
        else:
            ball(head, 1.0, (0, -hl * 0.3, hh * 0.08), scale=(hw * 0.5, hl * 0.36, hh * 0.5), m=hm, name='skull')
            flat_cone(head, V(0, -hl * 0.38, 0.0), V(0, -hl, -hh * 0.1), hw * 0.4, hw * 0.16, 0.6, hm, 'snout')
            flat_cone(jaw, V(0, 0, 0), V(0, -hl * 0.8, -hh * 0.0), hw * 0.38, hw * 0.13, 0.35, c('belly', 'body'), 'jaw')
        ball(jaw, 1.0, (0, -hl * 0.35, hh * 0.05), scale=(hw * 0.3, hl * 0.3, hh * 0.06), m=c('mouth'), name='tongue_bed')
        er = P['eye'] * R_
        for sx in (-1, 1):
            ep = V(sx * hw * 0.42, -hl * (0.5 if kind == 'round' else 0.38), hh * 0.3)
            if kind == 'chameleon':
                ball(head, er * 1.35, tuple(ep), m=hm, name=f'turret{sx}')
                ball(head, er * 0.45, tuple(ep + V(sx * er * 1.05, -er * 0.3, 0)), m=c('eye'), name=f'eye{sx}')
            else:
                if c.has('eye_ring'):
                    ball(head, er * 1.3, tuple(ep), m=c('eye_ring'), name=f'ring{sx}')
                ball(head, er, tuple(ep + V(sx * er * 0.3, 0, 0)), m=c('eye'), name=f'eye{sx}')
    if P['casque']:
        flat_cone(head, V(0, -hl * 0.3, hh * 0.3), V(0, hl * 0.25, hh * 1.35), hw * 0.35, hw * 0.06, 0.35, hm, 'casque').scale = (0.35, 1.0, 1.0)
    if P['dewlap']:
        dl = empty('dewlap', head)
        sc = P['dewlap']
        ball(dl, 1.0, (0, -hl * 0.1, -hh * 0.75 * sc), scale=(hw * 0.06, hl * 0.38 * sc, hh * 0.65 * sc), m=c('dewlap'), name='dewlap')
        if P.get('dewlap_part'):
            rig.parts['dewlap'] = dl
    if P['gills']:
        for sx in (-1, 1):
            for k in range(3):
                a0 = V(sx * hw * 0.4, -hl * 0.12, hh * (0.25 - k * 0.22))
                a1 = a0 + V(sx * hw * 0.38, hl * 0.25, hh * (0.4 - k * 0.32))
                cone_to(head, a0, a1, hw * 0.05, hw * 0.035, m=c('gill'), seg=6, name=f'gill{sx}{k}')
                for q in range(3):
                    ball(head, hw * 0.06, tuple(a0 + (a1 - a0) * (0.45 + q * 0.27)), scale=(1.2, 0.8, 1.2), m=c('gill'), name=f'fringe{sx}{k}{q}')
    if P['tongue'] == 'fork':
        tongue = empty('tongue', head)
        base = V(0, -hl * 0.95, -hh * 0.18)
        mid = base + V(0, -hl * 0.4, -hh * 0.05)
        cone_to(tongue, base, mid, hh * 0.06, hh * 0.05, m=c('tongue'), seg=6, name='tongue')
        for sx in (-1, 1):
            cone_to(tongue, mid, mid + V(sx * hw * 0.14, -hl * 0.2, -hh * 0.04), hh * 0.05, hh * 0.02, m=c('tongue'), seg=6, name=f'fork{sx}')
        rig.parts['tongue'] = tongue
    elif P['tongue'] == 'long':
        for nm, ln in (('tongue_short', 0.6), ('tongue', 2.6)):
            t = empty(nm, head, (0, -hl * 0.9, -hh * 0.1))
            cone_to(t, V(0, 0, 0), V(0, -hl * ln, hh * 0.15 * ln), hh * 0.1, hh * 0.09, m=c('tongue'), seg=8, name=nm + '_rod')
            ball(t, hh * 0.24, (0, -hl * ln, hh * 0.15 * ln), m=c('tongue'), name=nm + '_tip')
            rig.parts[nm] = t
    rig.named['beak_tip'] = empty('mouth_tip', head, (0, -hl, 0))


def sprawl_frames(rig, P):
    L = P['_len']
    up, low, foot, lr = (x * L for x in P['legs'][2:6])
    hs = P['hind_scale']
    lift0 = P['stand'] * low
    lam, amp = P['wave']
    def place_fn(yaw, pitch=None, twist=None, anchor=(0.0, 1.0), lift=lift0, curl=True):
        def f(r):
            snake_place(r, P, yaw, pitch, twist, anchor, lift)
        return f

    def yaw_of(phase, a=None, l=None, front=None):
        return wave(P, phase, amp=amp if a is None else a, lam=l or lam, ramp=0.05, front=front)

    def pitch_of(deg, until=0.05, ease=0.12):
        rf = raise_front(deg, until, ease)
        if not P['curl_tail']:
            return rf
        return lambda u: rf(u) + R(380) * max(0.0, (u - 0.66) / 0.34) ** 1.5

    rest = {'post': [place_fn(yaw_of(0.5, a=4), pitch_of(P['idle_raise']))]}
    pose_rig(rig, rest)
    homes = {}
    for nm in ('FL', 'FR', 'HL', 'HR'):
        a = wpos(rig, 'ul' + nm)
        sx = 1 if nm[1] == 'L' else -1
        sc = 1.0 if nm[0] == 'F' else hs
        homes[nm] = V(a.x + sx * up * sc * P['splay'], a.y + (-0.3 if nm[0] == 'F' else 0.15) * up * sc, lr * 0.4)

    def feet(dy=None, dz=None, spread=1.0, curl=None):
        out = {}
        for nm, h in homes.items():
            sx = 1 if nm[1] == 'L' else -1
            front = nm[0] == 'F'
            t = V(h.x * spread, h.y + (dy or {}).get(nm, 0.0), h.z + (dz or {}).get(nm, 0.0))
            out[nm] = ('ul' + nm, 'll' + nm, 'ft' + nm, tuple(t), (sx * 0.5, 0.35 if front else -0.35, 1.0), (curl or {}).get(nm, 0.0), sx * (12 if front else 4))
        return {'feet': out}

    show_idle = ('tongue',) if P['tongue'] == 'fork' else ()
    show_idle += ('dewlap',) if P.get('dewlap_part') else ()
    F = {}
    F['idle'] = padd(rest, feet(), {'show': show_idle})
    S = up * P['stride']
    zl = low * 0.4
    A, B = ('FL', 'HR'), ('FR', 'HL')
    plan = [({**{n: -S / 2 for n in A}, **{n: S / 2 for n in B}}, {}),
            ({}, {n: zl for n in B}),
            ({**{n: S / 2 for n in A}, **{n: -S / 2 for n in B}}, {}),
            ({}, {n: zl for n in A})]
    for k, (dy, dz) in enumerate(plan):
        curl = {n: 35 for n in dz}
        sh = ('tongue',) if (P['tongue'] == 'fork' and k % 2) else ()
        F[f'walk{k}'] = padd({'post': [place_fn(yaw_of(k * math.pi / 2 + 1.2), pitch_of(P['idle_raise'] * 0.7), lift=lift0 * (1.0 + 0.06 * (k % 2)))]},
                             feet(dy, dz, curl=curl), {'show': sh})
    if P['attack'] == 'tongue':
        F['attack0'] = padd({'post': [place_fn(yaw_of(0.5, a=4), pitch_of(P['idle_raise'] + 8))]}, feet(), {'jaw': (30, 0, 0), 'show': ('tongue_short',)})
        F['attack1'] = padd({'post': [place_fn(yaw_of(0.5, a=4), pitch_of(P['idle_raise'] + 4))]}, feet(), {'jaw': (38, 0, 0), 'show': ('tongue',)})
    else:
        gape = P.get('gape', 42)
        F['attack0'] = padd({'post': [place_fn(yaw_of(0.4, a=8), pitch_of(P['idle_raise'] + 18, 0.08, 0.14), anchor=(0.3, 1.0), lift=lift0 * 1.15)]},
                            feet({'FL': -S * 0.2, 'FR': -S * 0.2}), {'jaw': (gape, 0, 0), 'head': (-8, 0, 0), 'show': ('dewlap',) if P.get('dewlap_part') else ()})
        F['attack1'] = padd({'post': [place_fn(yaw_of(0.4, a=3), pitch_of(4, 0.05, 0.1), anchor=(0.55, 1.0), lift=lift0 * 1.05)]},
                            feet({'FL': -S * 0.5, 'FR': -S * 0.5, 'HL': -S * 0.15, 'HR': -S * 0.15}), {'jaw': (6, 0, 0), 'head': (6, 0, 0)})
    F['pain'] = padd({'post': [place_fn(yaw_of(1.8, a=26, l=0.6), pitch_of(P['idle_raise'] + 22, 0.06, 0.12), lift=lift0)]}, feet(spread=1.12),
                     {'jaw': (32, 0, 0), 'head': (-14, 0, 0)})
    splay = sym({'ulFL': (10, -55, 0), 'llFL': (0, 0, 0), 'ulHL': (-10, -55, 0), 'llHL': (0, 0, 0)})
    legs_up = sym({'ulFL': (25, -35, 0), 'llFL': (-45, 0, 0), 'ulHL': (-25, -35, 0), 'llHL': (45, 0, 0)})
    F['death0'] = padd({'post': [place_fn(yaw_of(1.0, a=28, l=0.7), pitch_of(28, 0.06, 0.14), lift=lift0 * 0.6)]}, splay, {'jaw': (45, 0, 0), 'head': (-20, 0, 0), 'root': (0, 0, 25)})
    F['death1'] = padd({'post': [place_fn(yaw_of(2.0, a=22, l=0.8), None, twist=lambda u: 95, lift=0.0)]}, splay, {'jaw': (35, 0, 0), 'root': (0, 0, 55)})
    F['death2'] = padd({'post': [place_fn(yaw_of(2.4, a=18, l=0.9), None, twist=lambda u: 160, lift=0.0)]}, legs_up, {'jaw': (30, 0, 0), 'root': (0, 0, 70)})
    F['death3'] = padd({'post': [place_fn(yaw_of(2.6, a=16, l=0.9), None, twist=lambda u: 180, lift=0.0)]}, legs_up, {'jaw': (26, 0, 0), 'root': (0, 0, 75), 'show': ('pool',)})
    F['death4'] = padd({'post': [place_fn(yaw_of(2.6, a=16, l=0.9), None, twist=lambda u: 180, lift=0.0)]}, legs_up, {'jaw': (20, 0, 0), 'root': (0, 0, 75), 'show': ('pool',)})
    return F


# ===================================================================== fish and sharks
# A short chain of oval segments (cross-sections from a profile: half-width, half-height and
# centre height along the body), a tail fin on the last one and fins on the others. Swimming
# is a wave that grows towards the tail; dying fish roll belly-up.

FISH = dict(length=1.0, segs=7, tailf=0.2, prof=((0.0, 0.02, 0.03, -0.004), (0.08, 0.06, 0.09, 0.0), (0.3, 0.085, 0.14, 0.01), (0.55, 0.075, 0.12, 0.005),
                                                  (0.8, 0.04, 0.06, 0.0), (1.0, 0.022, 0.035, 0.0)),
            tail=('fork', 0.22), dorsal=((0.28, 0.62, 0.11, 'round'),), anal=((0.62, 0.8, 0.06, 'tri'),), pectoral=(0.24, 0.12, 0.05, 30), pelvic=(0.42, 0.06),
            eye=(0.1, 0.05), mouth='terminal', gills=0, bill=0.0, lure=0.0, hammer=0.0, spines=0, pattern=None, swim_amp=20, belly=True,
            fin_t=0.008, gape=30, bands=(), shark=False, teeth=0, flat_head=False)


def fish_prof(P, u):
    pr = P['prof']
    for (u0, w0, h0, z0), (u1, w1, h1, z1) in zip(pr, pr[1:]):
        if u0 <= u <= u1:
            t = (u - u0) / (u1 - u0) if u1 > u0 else 0
            return w0 + (w1 - w0) * t, h0 + (h1 - h0) * t, z0 + (z1 - z0) * t
    return pr[-1][1:]


def fish_build(rig, P, c):
    j = rig.joint
    L = P['length']
    P['_len'] = L
    Lb = L * (1 - P['tailf'])
    N = P['segs']
    ds = Lb / N
    body = j('body', rig.root, (0, 0, 0))
    segs = []
    for i in range(N):
        u = (i + 0.5) / N
        hw, hh, zc = (x * L for x in fish_prof(P, u))
        seg = j(f'seg{i}', body, (0, (i + 0.5) * ds - Lb / 2, 0))
        bm = c('body')
        for (b0, b1) in P['bands']:
            if b0 <= u <= b1:
                bm = c('band')
        # A smooth loft through the profile over this segment, overlapping its neighbours a little
        # so bends never open a gap; the nose and tail ends are rounded off with small caps.
        ext = 0.18 if 0 < i < N - 1 else 0.0
        us = [min(1.0, max(0.0, (i - ext + t * (1 + 2 * ext)) / N)) for t in (0.0, 0.25, 0.5, 0.75, 1.0)]
        rings = []
        for uu in us:
            w_, h_, z_ = (x * L for x in fish_prof(P, uu))
            rings.append((uu * Lb - Lb / 2 - (i + 0.5) * ds + Lb / 2, w_, h_, z_))
        tube(seg, rings, m=bm, name=f'seg{i}')
        if P['belly']:
            tube(seg, [(y, w_ * 0.965, h_ * 0.7, z_ - h_ * 0.31) for y, w_, h_, z_ in rings], m=c('belly', 'body'), name=f'belly{i}')
        if i == 0:
            y0, w0, h0, z0 = rings[0]
            ball(seg, 1.0, (0, y0, z0), scale=(w0, max(w0, h0) * 0.9, h0), m=bm, name='nose')
        if i < N - 1:
            y1, w1, h1, z1 = rings[-1]
            ball(seg, 1.0, (0, ds / 2, z1), scale=(w1 * 0.99, ds * 0.12, h1 * 0.99), m=bm, name=f'knot{i}')
        if P['pattern'] == 'spots' and 0.1 < u < 0.95:
            rnd = random.Random(i * 7 + 1)
            for k in range(3):
                a = rnd.uniform(-1.3, 1.3)
                ball(seg, max(hw, hh) * 0.13, (math.sin(a) * hw * 0.98, rnd.uniform(-0.4, 0.4) * ds, zc + math.cos(a) * hh * 0.98), m=c('mark'), name=f'spot{i}{k}')
        if P['pattern'] == 'bars' and i % 2 == 1 and 0.15 < u < 0.92:
            ball(seg, 1.0, (0, 0, zc + hh * 0.25), scale=(hw * 1.02, ds * 0.28, hh * 0.8), m=c('mark'), name=f'bar{i}')
        if P['pattern'] == 'stripe':
            for sx in (-1, 1):
                ball(seg, 1.0, (sx * hw * 0.55, 0, zc + hh * 0.05), scale=(hw * 0.5, ds * 0.8, hh * 0.12), m=c('mark'), name=f'stripe{i}{sx}')
        if P['pattern'] == 'glow' and 0.1 < u < 0.9:
            for sx in (-1, 1):
                ball(seg, hh * 0.12, (sx * hw * 0.85, 0, zc - hh * 0.45), m=c('glow'), name=f'photophore{i}{sx}')
        segs.append((seg, u, hw, hh, zc))
        rig.lengths[f'seg{i}'] = ds

    def at(u):
        k = min(N - 1, max(0, int(u * N)))
        seg, uu, hw, hh, zc = segs[k]
        return seg, (u - uu) * Lb, hw, hh, zc
    ft = P['fin_t'] * L
    # Tail fin.
    last, _, hw, hh, zc = segs[-1]
    tail = j('tail', last, (0, ds * 0.55, zc))
    kind, ts = P['tail']
    tl = ts * L
    if kind == 'fork':
        prof = [(0, hh * 0.6), (tl * 0.95, tl * 0.75), (tl * 0.45, 0), (tl * 0.95, -tl * 0.75), (0, -hh * 0.6)]
    elif kind == 'lunate':
        prof = [(0, hh * 0.5), (tl * 0.6, tl * 0.55), (tl, tl * 1.0), (tl * 0.55, 0), (tl, -tl * 1.0), (tl * 0.6, -tl * 0.55), (0, -hh * 0.5)]
    elif kind == 'shark':
        prof = [(0, hh * 0.6), (tl * 0.75, tl * 0.95), (tl, tl * 1.05), (tl * 0.55, tl * 0.2), (tl * 0.4, -tl * 0.45), (0.0, -hh * 0.6)]
    elif kind == 'round':
        prof = [(0, hh * 0.6), (tl * 0.6, tl * 0.5), (tl, tl * 0.25), (tl, -tl * 0.25), (tl * 0.6, -tl * 0.5), (0, -hh * 0.6)]
    elif kind == 'square':
        prof = [(0, hh * 0.6), (tl, tl * 0.55), (tl * 0.92, 0), (tl, -tl * 0.55), (0, -hh * 0.6)]
    else:
        raise ValueError(kind)
    prism(tail, [(y, z) for y, z in prof][::-1], ft, (0, 0, 0), m=c('tailfin', 'fin', 'body'), bev=0.0, name='tailfin')
    # Dorsal and anal fins.
    for name, fins, sgn in (('dorsal', P['dorsal'], 1), ('anal', P['anal'], -1)):
        for k, (u0, u1, h, shp) in enumerate(fins):
            seg, dy, hw, hh, zc = at((u0 + u1) / 2)
            fl = (u1 - u0) * Lb
            fh = h * L
            if shp == 'tri':
                prof = [(-fl / 2, 0), (fl / 2, 0), (-fl * 0.1, fh)]
            elif shp == 'shark':
                prof = [(-fl / 2, 0), (fl / 2, 0), (fl * 0.25, fh * 0.15), (fl * 0.12, fh)]
            elif shp == 'sail':
                prof = [(-fl / 2, 0), (fl / 2, 0), (fl * 0.4, fh * 0.5), (-fl * 0.2, fh), (-fl * 0.45, fh * 0.85)]
            else:
                prof = [(-fl / 2, 0), (fl / 2, 0), (fl * 0.35, fh * 0.8), (-fl * 0.1, fh), (-fl * 0.45, fh * 0.6)]
            prof = [(y, z * sgn) for y, z in prof]
            if sgn < 0:
                prof = prof[::-1]
            prism(seg, prof[::-1], ft, (0, dy, zc + sgn * hh * 0.85), m=c('fin', 'body'), bev=0.0, name=f'{name}{k}')
    # Paired fins.
    if P['pectoral']:
        u, fl, fw, ang = P['pectoral']
        seg, dy, hw, hh, zc = at(u)
        for sx in (-1, 1):
            oval(seg, 1.0, (sx * (hw * 0.9 + fl * L * 0.42), dy + fl * L * 0.2, zc - hh * 0.35), scale=(fl * L * 0.5, fw * L * 0.5, ft * 0.6),
                 rot=(0, sx * -ang * 0.6, sx * ang), m=c('fin', 'body'), name=f'pectoral{sx}')
    if P['pelvic']:
        u, fl = P['pelvic']
        seg, dy, hw, hh, zc = at(u)
        for sx in (-1, 1):
            oval(seg, 1.0, (sx * hw * 0.45, dy + fl * L * 0.3, zc - hh * 0.95), scale=(ft * 0.6, fl * L * 0.5, fl * L * 0.25), rot=(-30, 0, sx * 10),
                 m=c('fin', 'body'), name=f'pelvic{sx}')
    # Head: eyes, mouth and jaw on the first segment.
    seg0, _, hw0, hh0, zc0 = segs[0]
    eu, er = P['eye']
    er *= 0.78
    seg, dy, hw, hh, zc = at(eu)
    w_e, h_e, z_e = (x * L for x in fish_prof(P, eu))
    for sx in (-1, 1):
        ep = V(sx * w_e * 0.84, dy, z_e + h_e * 0.28)
        ball(seg, er * L * 1.2, tuple(ep), m=c('eye_ring', 'body'), name=f'ring{sx}')
        ball(seg, er * L, tuple(ep + V(sx * er * L * 0.4, 0, 0)), m=c('eye'), name=f'eye{sx}')
    front = -ds * 0.78
    if P['shark']:
        jaw = j('jaw', seg0, (0, front * 0.1, zc0 - hh0 * 0.7))
        ball(jaw, 1.0, (0, -ds * 0.35, -hh0 * 0.05), scale=(hw0 * 0.75, ds * 0.45, hh0 * 0.22), m=c('belly', 'body'), name='jaw')
        ball(seg0, 1.0, (0, -ds * 0.35, zc0 - hh0 * 0.62), scale=(hw0 * 0.7, ds * 0.42, hh0 * 0.15), m=c('mouth'), name='mouth')
        teeth = empty('teeth', seg0)
        for k in range(P['teeth']):
            a = (k + 0.5) / P['teeth'] * math.pi
            x, y = math.cos(a) * hw0 * 0.6, -ds * 0.15 - math.sin(a) * ds * 0.45
            cone_to(teeth, V(x, y, zc0 - hh0 * 0.62), V(x, y, zc0 - hh0 * 0.9), hh0 * 0.06, hh0 * 0.01, m=c('tooth'), seg=5, name=f'tooth{k}')
        rig.parts['teeth'] = teeth
        for g in range(P['gills']):
            gs, gdy, ghw, ghh, gzc = at(0.2 + g * 0.035)
            for sx in (-1, 1):
                box(gs, (0.004 * L, 0.006 * L, ghh * 0.8), (sx * ghw * 0.95, gdy, gzc - ghh * 0.05), (0, sx * -10, 0), m=c('gill', 'mark', 'body'), bev=0.0, name=f'gill{g}{sx}')
    else:
        jaw = j('jaw', seg0, (0, front * 0.5, zc0 - hh0 * 0.15))
        ball(jaw, 1.0, (0, front * 0.55, -hh0 * 0.06), scale=(hw0 * 0.55, ds * 0.32, hh0 * 0.16), m=c('belly', 'body'), name='jaw')
        ball(seg0, 1.0, (0, front * 0.78, zc0 - hh0 * 0.12), scale=(hw0 * 0.45, ds * 0.22, hh0 * 0.1), m=c('mouth'), name='mouth')
        if P['teeth']:
            teeth = empty('teeth', seg0)
            for k in range(P['teeth']):
                x = (k / max(1, P['teeth'] - 1) - 0.5) * hw0 * 0.8
                cone_to(teeth, V(x, front * 1.02, zc0 - hh0 * 0.1), V(x, front * 1.04, zc0 - hh0 * 0.3), hh0 * 0.06, hh0 * 0.01, m=c('tooth'), seg=5, name=f'tooth{k}')
            rig.parts['teeth'] = teeth
    if P['bill']:
        cone_to(seg0, V(0, front * 0.6, zc0 + hh0 * 0.1), V(0, front - P['bill'] * L, zc0 + hh0 * 0.05), hh0 * 0.22, hh0 * 0.03, m=c('bill', 'body'), seg=8, name='bill')
    if P['hammer']:
        hm = P['hammer'] * L
        hy = front * 0.8
        ball(seg0, 1.0, (0, hy, zc0 + hh0 * 0.1), scale=(hm / 2, ds * 0.26, hh0 * 0.26), m=c('body'), name='hammer')
        for sx in (-1, 1):
            ball(seg0, 1.0, (sx * hm * 0.47, hy, zc0 + hh0 * 0.1), scale=(hh0 * 0.2, ds * 0.2, hh0 * 0.3), m=c('body'), name=f'hlobe{sx}')
            ball(seg0, er * L, (sx * hm * 0.5, hy, zc0 + hh0 * 0.14), m=c('eye'), name=f'heye{sx}')
    if P['lure']:
        a = V(0, front * 0.7, zc0 + hh0 * 0.95)
        b = a + V(0, -P['lure'] * L * 0.6, P['lure'] * L * 0.6)
        cone_to(seg0, a, b, hh0 * 0.04, hh0 * 0.025, m=c('fin', 'body'), seg=6, name='lure_rod')
        ball(seg0, hh0 * 0.14, tuple(b + V(0, -hh0 * 0.08, 0)), m=c('glow'), name='lure')
    if P['spines']:
        for k in range(P['spines']):
            u = 0.25 + 0.5 * k / max(1, P['spines'] - 1)
            seg, dy, hw, hh, zc = at(u)
            h = P.get('spine_len', 0.22) * L
            cone_to(seg, V(0, dy, zc + hh * 0.8), V(0, dy + h * 0.25, zc + hh * 0.8 + h), hh * 0.05, hh * 0.01, m=c('spine', 'fin'), seg=5, name=f'spine{k}')
            for sx in (-1, 1):
                if k % 2 == 0:
                    pass
    if P.get('fan_fins'):
        seg, dy, hw, hh, zc = at(0.3)
        for sx in (-1, 1):
            for k in range(6):
                a = R(-30 + k * 22)
                tip = V(sx * (hw + P['fan_fins'] * L * math.cos(a)), dy + P['fan_fins'] * L * 0.6, zc - hh * 0.2 - P['fan_fins'] * L * math.sin(a))
                cone_to(seg, V(sx * hw * 0.8, dy, zc - hh * 0.2), tip, hh * 0.05, hh * 0.015, m=c('spine', 'fin'), seg=5, name=f'fan{sx}{k}')
    if P.get('puff'):
        pf = empty('puffed', rig.joints['seg3'] if N > 3 else seg0)
        rr = P['puff'] * L
        ball(pf, rr, (0, 0, 0), m=c('body'), name='puff_body')
        ball(pf, rr * 0.97, (0, 0, -rr * 0.25), scale=(0.98, 0.98, 0.75), m=c('belly', 'body'), name='puff_belly')
        for k in range(40):
            a = random.Random(k).uniform(0, math.tau)
            b = math.acos(random.Random(k + 99).uniform(-1, 1))
            d = V(math.sin(b) * math.cos(a), math.sin(b) * math.sin(a), math.cos(b))
            cone_to(pf, d * rr * 0.92, d * rr * 1.22, rr * 0.05, rr * 0.006, m=c('spine', 'fin'), seg=5, name=f'pspine{k}')
        for sx in (-1, 1):
            ball(pf, rr * 0.2, (sx * rr * 0.55, -rr * 0.72, rr * 0.25), m=c('eye_ring', 'body'), name=f'peye_ring{sx}')
            ball(pf, rr * 0.14, (sx * rr * 0.62, -rr * 0.78, rr * 0.27), m=c('eye'), name=f'peye{sx}')
        rig.parts['puffed'] = pf
    rig.named['beak_tip'] = empty('mouth_tip', seg0, (0, front, zc0))


def fish_place(rig, P, yaw, pitch=0.0):
    """Bend the chain: segment i turned by yaw(u) - yaw(previous) about Z, all of it pitched by `pitch` degrees."""
    N = P['segs']
    Lb = P['_len'] * (1 - P['tailf'])
    ds = Lb / N
    pos = Vector((0.0, -Lb / 2, 0.0))
    pts = []
    for i in range(N):
        u = (i + 0.5) / N
        th = yaw(u)
        d = Vector((math.sin(th), math.cos(th), 0.0))
        p = pos + d * (ds * (0.5 if i == 0 else 1.0))
        pts.append((p, th))
        pos = p
    cx = sum(p.x for p, _ in pts) / N
    cy = sum(p.y for p, _ in pts) / N
    pm = Matrix.Rotation(R(-pitch), 4, 'X')
    for i, (p, th) in enumerate(pts):
        e = rig.joints[f'seg{i}']
        q = Vector((p.x - cx, p.y - cy, 0.0))
        e.location = (pm @ q)
        e.rotation_euler = (pm @ Matrix.Rotation(-th, 4, 'Z')).to_euler()
    bpy.context.view_layer.update()


def fish_frames(rig, P):
    A = P['swim_amp']

    def swim(phase, amp=A, k=3.4, base=0.15):
        return lambda u: R(amp) * (base + u) ** 2 * math.sin(phase - k * u)

    def pose(yaw, pitch=0.0, tail=0.0, jaw=0.0, show=(), root=(0, 0, 0)):
        d = {'post': [lambda r, y=yaw, p=pitch: fish_place(r, P, y, p)], 'tail': (0, 0, tail), 'jaw': (jaw, 0, 0), 'root': root}
        d['show'] = tuple(show)
        return d
    F = {}
    F['idle'] = pose(swim(0.8, A * 0.35), tail=-6)
    for k in range(4):
        ph = k * math.pi / 2
        F[f'walk{k}'] = pose(swim(ph), tail=-22 * math.sin(ph - 3.4))
    teeth = ('teeth',) if P['teeth'] else ()
    if P.get('puff'):
        F['attack0'] = pose(swim(0.5, A * 0.3), jaw=10, show=('puffed',))
        F['attack1'] = pose(swim(0.5, A * 0.3), pitch=-8, jaw=25, show=('puffed',))
    else:
        F['attack0'] = pose(swim(1.0, A * 0.8), pitch=12, jaw=P['gape'] * 0.8, show=teeth)
        F['attack1'] = pose(swim(2.5, A * 1.1), pitch=-6, jaw=P['gape'] * 0.25, show=teeth, tail=18)
    F['pain'] = pose(lambda u: R(A * 1.6) * u * math.sin(1.4), pitch=10, jaw=P['gape'] * 0.6, tail=25)
    belly_up = lambda u: R(18) * u * math.sin(2.0)
    F['death0'] = pose(lambda u: R(A * 2.0) * u * math.sin(1.6), pitch=14, jaw=P['gape'] * 0.7, tail=30, root=(0, 30, 20))
    F['death1'] = pose(lambda u: R(A * 1.2) * u * math.sin(2.2), pitch=4, jaw=P['gape'] * 0.5, tail=10, root=(0, 100, 45))
    F['death2'] = pose(belly_up, jaw=P['gape'] * 0.4, root=(0, 160, 62))
    F['death3'] = pose(belly_up, jaw=P['gape'] * 0.35, root=(0, 180, 70))
    F['death4'] = pose(belly_up, jaw=P['gape'] * 0.3, root=(0, 180, 70), tail=4)
    if P.get('puff'):
        for k in ('pain', 'death1', 'death2', 'death3', 'death4'):
            F[k]['show'] = tuple(F[k]['show']) + ('puffed',)
    return F


# ===================================================================== rays
# A flat disc in three jointed strips a side that flap (manta) or ripple (stingray), a thin
# tail (with a barb, or a stout finned tail for the electric ray) and belly-white underneath.

RAY = dict(length=1.0, span=1.5, disc='manta', thick=0.07, pieces=3, tail=(0.5, 0.012), barb=False, horns=0.0, tail_fins=False,
           flap=(26, 0.9), ripple=False, eye=0.03, zap=False)


def ray_outline(P, x):
    """Front and back edge (y) of the disc at x from the middle (0..1 of the half-span)."""
    L = P['length']
    if P['disc'] == 'manta':
        yf = -L * 0.45 + L * 0.62 * x ** 0.9
        yb = L * 0.42 - L * 0.32 * x ** 0.7
        return yf, max(yf + L * 0.02, yb)
    if P['disc'] == 'diamond':
        return -L * 0.5 * (1 - x) + L * 0.05 * x, L * 0.48 * (1 - x) + L * 0.05 * x
    k = math.sqrt(max(0.0, 1 - x * x))
    return -L * 0.5 * k, L * 0.5 * k


def ray_build(rig, P, c):
    j = rig.joint
    L = P['length']
    P['_len'] = L
    W = P['span'] * L / 2
    t = P['thick'] * L
    body = j('body', rig.root, (0, 0, t * 0.8))
    yf, yb = ray_outline(P, 0.0)
    ball(body, 1.0, (0, (yf + yb) / 2, t * 0.15), scale=(W * 0.24, (yb - yf) * 0.5, t * 0.9), m=c('body'), name='core')
    ball(body, 1.0, (0, (yf + yb) / 2, -t * 0.2), scale=(W * 0.23, (yb - yf) * 0.48, t * 0.6), m=c('belly', 'body'), name='core_belly')
    n = P['pieces']
    x0 = 0.18
    for side, sx in (('L', 1), ('R', -1)):
        parent = body
        for k in range(n):
            xa = x0 + (1 - x0) * k / n
            xb = x0 + (1 - x0) * (k + 1) / n
            jn = f'w{k}{side}'
            wj = j(jn, parent, (sx * W * (xa if k == 0 else (1 - x0) / n), 0, 0))
            fa, ba = ray_outline(P, xa)
            fb, bb = ray_outline(P, xb)
            dx = W * (xb - xa)
            th = t * (1 - xa * 0.75)
            pts = [(0, fa), (dx, fb), (dx, bb), (0, ba)]
            shape(wj, pts, th * 0.55, (0, 0, th * 0.22), m=c('body'), name=f'top{k}{side}', mirror=sx < 0)
            shape(wj, pts, th * 0.4, (0, 0, -th * 0.22), m=c('belly', 'body'), name=f'under{k}{side}', mirror=sx < 0)
            if c.has('mark') and k > 0:
                ball(wj, W * 0.07, (sx * dx * 0.5, (fa + ba) / 2, th * 0.45), scale=(1.2, 1.0, 0.25), m=c('mark'), name=f'mark{k}{side}')
            parent = wj
    # Head: eyes, horns (manta), mouth.
    for sx in (-1, 1):
        ball(body, P['eye'] * L, (sx * W * (0.2 if P['disc'] == 'manta' else 0.08), yf * 0.65, t * (0.25 if P['disc'] == 'manta' else 0.75)), m=c('eye'), name=f'eye{sx}')
        if P['horns']:
            oval(body, 1.0, (sx * W * 0.16, yf - P['horns'] * L * 0.35, 0), scale=(L * 0.03, P['horns'] * L * 0.5, t * 0.25), rot=(0, 0, sx * -12), m=c('body'), name=f'horn{sx}')
    if P['disc'] == 'manta':
        box(body, (W * 0.28, L * 0.02, t * 0.25), (0, yf + L * 0.01, -t * 0.1), m=c('mouth'), bev=0.0, name='mouth')
    # Tail.
    tl, tr = P['tail']
    tl *= L
    tr *= L
    t0 = j('tail0', body, (0, yb + 0.0, 0), (90, 0, 0))
    seglen = tl / 3
    parent = t0
    for k in range(3):
        if k:
            parent = j(f'tail{k}', parent, (0, 0, -seglen))
        limb(parent, seglen, tr * (1 - k * 0.3), tr * (0.7 - k * 0.22), c('tail', 'body'), f'tailseg{k}')
        rig.lengths[f'tail{k}'] = seglen
    if P['barb']:
        cone_to(rig.joints['tail0'], V(0, 0, -seglen * 0.9), V(0, -tr * 2, -seglen * 1.35), tr * 0.7, tr * 0.1, m=c('barb', 'tail', 'body'), seg=6, name='barb')
    if P['tail_fins']:
        for k, zz in ((0, -seglen * 0.5), (1, -seglen * 0.2)):
            prism(rig.joints[f'tail{k}'] if k else t0, [(tr * 0.8, zz - seglen * 0.2), (tr * 0.8, zz + seglen * 0.2), (tr * 5, zz + seglen * 0.05)], tr * 0.6, (0, 0, 0), m=c('body'), bev=0.0, name=f'dfin{k}')
        prism(rig.joints['tail2'], [(0, -seglen * 0.6), (tr * 4, -seglen * 1.0), (-tr * 4, -seglen * 1.0)], tr * 0.6, (0, 0, 0), m=c('body'), bev=0.0, name='caudal')
    if P['zap']:
        zap = empty('zap', body, (0, 0, t))
        zm = M.mat(f'wl_{rig.label}_zap', (0.3, 0.8, 1.0), 0.0, 1.0, emit=(0.4, 0.85, 1.0), strength=6.0)
        rnd = random.Random(5)
        for k in range(9):
            a = rnd.uniform(0, math.tau)
            p0 = V(0, 0, 0)
            for q in range(3):
                p1 = p0 + V(math.cos(a) * W * 0.3, math.sin(a) * W * 0.3, rnd.uniform(-0.2, 0.6) * W * 0.3)
                cone_to(zap, p0, p1, L * 0.008, L * 0.006, m=zm, seg=5, name=f'arc{k}{q}')
                p0 = p1
                a += rnd.uniform(-0.8, 0.8)
        rig.parts['zap'] = zap
    rig.named['beak_tip'] = empty('mouth_tip', body, (0, yf, 0))


def ray_frames(rig, P):
    amp, lag = P['flap']
    n = P['pieces']

    def wings(phase, a=amp, pitch=0.0, tail=0.0, show=(), root=(0, 0, 0), zz=0.0):
        d = {'body': (pitch, 0, 0), 'tail0': (tail, 0, 0), 'show': tuple(show), 'root': root, '@body': (0, 0, zz)}
        for k in range(n):
            ang = a * (0.55 + 0.45 * k / max(1, n - 1)) * math.sin(phase - lag * k)
            if k:
                ang *= 0.8
            d.update(sym({f'w{k}L': (0, -ang, 0)}))
        return d
    F = {}
    F['idle'] = wings(0.6, amp * 0.25, tail=4)
    lift = P['span'] * P['length'] * 0.5 * math.sin(R(amp)) * 1.2
    for k in range(4):
        ph = k * math.pi / 2
        F[f'walk{k}'] = wings(ph, tail=6 * math.sin(ph), zz=lift * 0.1 * math.sin(ph + 1.5))
    if P['barb']:
        F['attack0'] = wings(1.0, amp * 0.4, pitch=-10, tail=-70)
        F['attack1'] = wings(2.0, amp * 0.5, pitch=6, tail=-150)
    elif P['zap']:
        F['attack0'] = wings(1.0, amp * 0.5, pitch=-6, tail=-10)
        F['attack1'] = wings(1.5, amp * 0.3, pitch=-4, tail=-14, show=('zap',))
    else:
        F['attack0'] = wings(0.0, amp * 1.2, pitch=-14, tail=-10)
        F['attack1'] = wings(math.pi, amp * 1.2, pitch=6, tail=8)
    F['pain'] = wings(0.4, amp * 1.4, pitch=-18, tail=-30)
    F['death0'] = wings(0.2, amp * 1.5, pitch=-25, tail=-40, root=(0, 30, 10))
    F['death1'] = wings(1.2, amp * 0.8, pitch=-10, tail=-20, root=(0, 110, 30))
    F['death2'] = wings(2.0, amp * 0.4, tail=-8, root=(0, 165, 40))
    F['death3'] = wings(2.0, amp * 0.25, tail=-5, root=(0, 180, 45))
    F['death4'] = wings(2.0, amp * 0.2, tail=-4, root=(0, 180, 45))
    return F


# ===================================================================== octopus, squid, cuttlefish, nautilus
# A mantle and a head with eyes; arms are chains of tapered segments that curl joint by
# joint. Swimming pulls the arms together behind the mantle and spreads them again.

CEPH = dict(kind='octopus', mantle=(0.16, 0.2, 0.16), head=0.11, arms=8, arm_len=0.7, arm_r=0.035, arm_segs=6, tentacles=0, tent_len=1.2,
            fins=0.0, skirt=False, eye=0.032, shell=False)


def ceph_build(rig, P, c):
    j = rig.joint
    mx, my, mz = P['mantle']
    hr = P['head']
    kind = P['kind']
    P['_len'] = my * 2 + hr * 2 + P['arm_len'] * 0.5
    body = j('body', rig.root, (0, 0, hr * 1.4))
    # The body joint is the head; the mantle is behind it (+Y) and up.
    if kind == 'octopus':
        mantle = j('mantle', body, (0, hr * 0.3, hr * 0.5), (-35, 0, 0))
        ball(mantle, 1.0, (0, 0, my * 0.85), scale=(mx, mz, my), m=c('body'), name='mantle')
    else:
        mantle = j('mantle', body, (0, hr * 0.8, 0), (-90, 0, 0))
        ball(mantle, 1.0, (0, 0, my * 0.95), scale=(mx, mz, my), m=c('body'), name='mantle')
        ball(mantle, 1.0, (0, mz * 0.25, my * 0.95), scale=(mx * 0.96, mz * 0.8, my * 0.98), m=c('belly', 'body'), name='mantle_belly')
        if c.has('mark'):
            for k in range(5):
                ball(mantle, 1.0, (0, -mz * 0.55, my * (0.3 + k * 0.32)), scale=(mx * 0.85, mz * 0.5, my * 0.08), m=c('mark'), name=f'stripe{k}')
    if P['fins']:
        fl = P['fins']
        for sx in (-1, 1):
            oval(mantle, 1.0, (sx * mx * 0.9, 0, my * 1.6), scale=(fl * 0.55, 0.006, my * 0.45), rot=(0, sx * -25, 0), m=c('fin', 'body'), name=f'fin{sx}')
    if P['skirt']:
        for sx in (-1, 1):
            for k in range(4):
                jn = f'skirt{k}' + ('L' if sx > 0 else 'R')
                sj = j(jn, mantle, (sx * mx * 0.95, 0, my * (0.35 + k * 0.42)))
                oval(sj, 1.0, (sx * mx * 0.12, 0, 0), scale=(mx * 0.2, 0.006, my * 0.25), m=c('fin', 'body'), name=f'skirtp{k}{sx}')
    ball(body, hr, (0, 0, 0), scale=(1.0, 0.95, 0.9), m=c('head', 'body'), name='head')
    for sx in (-1, 1):
        ep = V(sx * hr * 0.75, -hr * 0.25, hr * 0.25)
        ball(body, P['eye'] * 1.3, tuple(ep), m=c('eye_ring', 'head', 'body'), name=f'eyeball{sx}')
        ball(body, P['eye'] * 0.75, tuple(ep + V(sx * P['eye'] * 0.7, -P['eye'] * 0.2, 0)), m=c('eye'), name=f'eye{sx}')
    # Arms: chains hanging from under the head, pointing forward and down at rest.
    na = P['arms']
    al = P['arm_len'] / P['arm_segs']
    for a in range(na + P['tentacles']):
        tent = a >= na
        ang = (a + 0.5) / na * 360 if not tent else (0 + (a - na) * 2 - 1) * 14
        name = f'arm{a}'
        base = j(name + '_0', body, (math.sin(R(ang)) * hr * 0.5, -math.cos(R(ang)) * hr * 0.5 - hr * 0.2, -hr * 0.55), (0, 0, 0))
        parent = base
        ln = al * (P['tent_len'] / P['arm_len'] if tent else 1.0)
        for k in range(P['arm_segs']):
            if k:
                parent = j(f'{name}_{k}', parent, (0, 0, -ln))
            r0 = P['arm_r'] * (1 - k / P['arm_segs'] * 0.8) * (0.55 if tent else 1.0)
            r1 = P['arm_r'] * (1 - (k + 1) / P['arm_segs'] * 0.8) * (0.55 if tent else 1.0)
            limb(parent, ln, r0, r1, c('arm', 'body'), f'{name}seg{k}')
            if c.has('sucker') and not tent and k < P['arm_segs'] - 1:
                ball(parent, r0 * 0.55, (0, -r0 * 0.6, -ln * 0.5), scale=(1, 0.6, 1), m=c('sucker'), name=f'{name}suck{k}')
            ball(parent, r0, (0, 0, 0), m=c('arm', 'body'), name=f'{name}knot{k}')
        if tent:
            ball(parent, P['arm_r'] * 0.9, (0, 0, -ln), scale=(1.0, 0.6, 1.8), m=c('arm', 'body'), name=f'{name}club')
    if P['shell']:
        sh = j('shell', body, (0, hr * 1.2, hr * 0.4))
        rr = hr * 1.9
        # A smooth coiled shell: flattened sideways, with tiger stripes radiating from the coil's
        # centre over the back and top, a dark navel at the centre of each side.
        ball(sh, 1.0, (0, rr * 0.05, 0), scale=(rr * 0.55, rr * 1.0, rr * 0.95), m=c('shell'), name='shell_body')
        for k in range(8):
            a = R(-40 + k * 26)
            for sx in (-1, 1):
                oval(sh, 1.0, (sx * rr * 0.43, rr * 0.05 + math.cos(a) * rr * 0.55, math.sin(a) * rr * 0.52), scale=(rr * 0.09, rr * 0.075, rr * 0.34),
                     rot=(math.degrees(a) - 90, 0, 0), m=c('mark'), name=f'stripe{k}{sx}')
        for sx in (-1, 1):
            ball(sh, rr * 0.13, (sx * rr * 0.5, rr * 0.05, 0), scale=(0.5, 1.0, 1.0), m=c('mark'), name=f'navel{sx}')
        ball(body, hr * 0.9, (0, -hr * 0.1, hr * 0.55), scale=(1.0, 0.8, 0.5), m=c('hood', 'body'), name='hood')
    rig.named['beak_tip'] = empty('mouth_tip', body, (0, -hr, -hr * 0.5))


def ceph_arm_pose(P, spread, droop, curl, wave=0.0, phase=0.0, reach=None):
    """Each arm: turned out by `spread` (degrees from straight down-forward), drooping, and curled tip-wards by curl per joint."""
    d = {}
    na = P['arms']
    for a in range(na + P['tentacles']):
        tent = a >= na
        ang = (a + 0.5) / na * 360 if not tent else 0
        out = spread if not tent else spread * 0.3
        # Lean the arm out along its own direction round the head.
        dx, dy = math.sin(R(ang)), -math.cos(R(ang))
        d[f'arm{a}_0'] = (dy * out + droop, -dx * out, 0)
        for k in range(1, P['arm_segs']):
            w = wave * math.sin(phase + k * 0.9 + a)
            d[f'arm{a}_{k}'] = (dy * curl + w, -dx * curl, 0)
        if reach is not None and (tent or reach == 'all'):
            d[f'arm{a}_0'] = (-90 + droop * 0.2, 0, 0)
            for k in range(1, P['arm_segs']):
                d[f'arm{a}_{k}'] = (2.0, 0, 0)
    return d


def ceph_frames(rig, P):
    F = {}
    swimmer = P['kind'] != 'octopus'
    # The swimming body leans forward: mantle first for octopus/squid, arms first for cuttlefish and nautilus.
    if P['kind'] == 'octopus':
        rest = {'body': (0, 0, 0)}
        F['idle'] = padd(rest, ceph_arm_pose(P, 55, 0, -14, 6, 0.3))
        strokes = [(65, -10), (30, 10), (8, 4), (40, -6)]
        for k, (sp, cu) in enumerate(strokes):
            F[f'walk{k}'] = padd({'body': (60, 0, 0), '@body': (0, 0, P['head'] * 0.8)}, ceph_arm_pose(P, sp * 0.5, 0, cu, 8, k * 1.5))
        F['attack0'] = padd({'body': (-15, 0, 0)}, ceph_arm_pose(P, 75, -40, -8, 10, 0.5))
        F['attack1'] = padd({'body': (8, 0, 0)}, ceph_arm_pose(P, 45, -70, 16, 6, 1.5))
        F['pain'] = padd({'body': (-25, 0, 0)}, ceph_arm_pose(P, 30, 10, 25, 10, 2.0))
        F['death0'] = padd({'body': (-20, 0, 0)}, ceph_arm_pose(P, 40, 0, 30, 14, 1.0))
        F['death1'] = padd({'body': (10, 0, 0), '%mantle': (1.0, 1.0, 0.8)}, ceph_arm_pose(P, 70, 0, -5, 10, 2.0))
        flat = ceph_arm_pose(P, 82, 0, -3, 6, 3.0)
        F['death2'] = padd({'body': (15, 0, 0), '%mantle': (1.05, 1.0, 0.65), 'mantle': (40, 0, 0)}, flat)
        F['death3'] = padd({'body': (15, 0, 0), '%mantle': (1.08, 1.0, 0.55), 'mantle': (50, 0, 0), 'show': ('pool',)}, flat)
        F['death4'] = padd({'body': (15, 0, 0), '%mantle': (1.08, 1.0, 0.55), 'mantle': (52, 0, 0), 'show': ('pool',)}, flat)
        for k in F:
            F[k].setdefault('show', ())
        return F
    lead = 0
    trail = False
    reach_down = {'squid': -78, 'cuttle': -55, 'nautilus': -45}[P['kind']]
    base = {'body': (lead, 0, 0)} if trail else {}
    if trail:
        F['idle'] = padd(base, ceph_arm_pose(P, 18, 0, 4, 6, 0.0))
        for k, sp in enumerate((26, 10, 3, 14)):
            F[f'walk{k}'] = padd(base, ceph_arm_pose(P, sp, 0, 3, 5, k * 1.4), {'@body': (0, 0, 0.0)})
        F['attack0'] = padd({'body': (-30, 0, 0)}, ceph_arm_pose(P, 40, -30, -6, 6, 0.5))
        F['attack1'] = padd({'body': (-20, 0, 0)}, ceph_arm_pose(P, 30, -50, 4, 4, 1.0, reach='tent'))
    else:
        skirt = lambda ph, a: {**sym({f'skirt{k}L': (0, -a * math.sin(ph - k * 1.2), 0) for k in range(4)})} if P['skirt'] else {}
        F['idle'] = padd(ceph_arm_pose(P, 10, reach_down + 10, 6, 4, 0.0), skirt(0.4, 12))
        for k in range(4):
            F[f'walk{k}'] = padd(ceph_arm_pose(P, 6 + 8 * (k % 2), reach_down, 3, 6, k * 1.4), skirt(k * math.pi / 2, 28))
        F['attack0'] = padd({'body': (-10, 0, 0)}, ceph_arm_pose(P, 30, reach_down - 5, -4, 6, 0.5), skirt(1.0, 20))
        F['attack1'] = padd({'body': (5, 0, 0)}, ceph_arm_pose(P, 20, reach_down - 10, 4, 4, 1.0, reach='tent'), skirt(2.0, 20))
    F['pain'] = padd(base, ceph_arm_pose(P, 40, reach_down * 0.5, 20, 10, 2.0), {'body': (-25, 0, 0)})
    F['death0'] = padd(base, ceph_arm_pose(P, 45, reach_down * 0.4, 25, 12, 1.0), {'root': (0, 30, 15)})
    F['death1'] = padd(base, ceph_arm_pose(P, 50, reach_down * 0.6, 8, 10, 2.0), {'root': (0, 100, 35)})
    for k in ('death2', 'death3', 'death4'):
        F[k] = padd(base, ceph_arm_pose(P, 55, reach_down * 0.7, 5, 8, 3.0), {'root': (0, 175, 50)})
    for k in F:
        F[k].setdefault('show', ())
    return F


# ===================================================================== jellyfish
JELLY = dict(bell=0.25, height=0.6, tentacles=14, tent_len=0.9, oral=4, oral_len=0.5, segs=6)


def jelly_build(rig, P, c):
    j = rig.joint
    r = P['bell']
    P['_len'] = r * 2
    body = j('body', rig.root, (0, 0, P['tent_len'] * 0.85 + r * 0.2))
    bell = j('bell', body, (0, 0, 0))
    ball(bell, r, (0, 0, 0), scale=(1.0, 1.0, P['height']), m=c('body'), name='bell')
    ball(bell, r * 0.7, (0, 0, -r * 0.05), scale=(1.0, 1.0, P['height'] * 0.75), m=c('inner', 'body'), name='inner')
    for k in range(4):
        a = k * math.pi / 2 + 0.4
        ball(bell, r * 0.16, (math.cos(a) * r * 0.35, math.sin(a) * r * 0.35, r * P['height'] * 0.55), scale=(1, 1, 0.5), m=c('mark', 'inner'), name=f'gonad{k}')
    for k in range(16):
        a = k / 16 * math.tau
        ball(bell, r * 0.12, (math.cos(a) * r * 0.97, math.sin(a) * r * 0.97, -r * 0.02), scale=(1.0, 1.0, 0.6), m=c('rim', 'body'), name=f'rim{k}')
    n, tl = P['tentacles'], P['tent_len'] / P['segs']
    for t in range(n + P['oral']):
        oral = t >= n
        if oral:
            a = (t - n) / P['oral'] * math.tau + 0.3
            rr = r * 0.18
            ln = P['oral_len'] / P['segs']
        else:
            a = t / n * math.tau
            rr = r * 0.92
            ln = tl
        parent = j(f'tent{t}_0', bell, (math.cos(a) * rr, math.sin(a) * rr, -r * 0.05))
        for k in range(P['segs']):
            if k:
                parent = j(f'tent{t}_{k}', parent, (0, 0, -ln))
            w = (r * 0.08 if oral else r * 0.018) * (1 - k / P['segs'] * 0.6)
            limb(parent, ln, w, w * 0.85, c('oral' if oral else 'tentacle', 'body'), f'tseg{t}{k}')
            if oral:
                ball(parent, w * 1.6, (0, 0, -ln * 0.5), scale=(1.4, 0.5, 1.0), m=c('oral', 'body'), name=f'frill{t}{k}')
    rig.named['beak_tip'] = empty('mouth_tip', body, (0, 0, -r))


def jelly_frames(rig, P):
    n = P['tentacles'] + P['oral']

    def pose(pulse, sway, phase, flare=0.0, root=(0, 0, 0), droop=0.0, zz=0.0):
        d = {'%bell': (1.0 + 0.18 * pulse, 1.0 + 0.18 * pulse, 1.0 - 0.28 * pulse), 'root': root, '@body': (0, 0, zz), 'show': ()}
        for t in range(n):
            a = t / max(1, n) * math.tau
            for k in range(P['segs']):
                w = sway * math.sin(phase + k * 0.8 + t * 0.7)
                out = flare if k == 0 else 0.0
                d[f'tent{t}_{k}'] = (math.sin(a) * (w + out) + droop * (k == 0), -math.cos(a) * (w + out), 0)
        return d
    F = {'idle': pose(0.1, 6, 0.0)}
    for k, pu in enumerate((0.9, 0.3, -0.5, 0.0)):
        F[f'walk{k}'] = pose(pu, 9, k * 1.4, flare=-10 * pu, zz=P['bell'] * 0.15 * (k in (1, 2)))
    F['attack0'] = pose(-0.4, 10, 0.5, flare=-25, root=(-25, 0, 0))
    F['attack1'] = pose(0.9, 14, 1.5, flare=-40, root=(-35, 0, 0))
    F['pain'] = pose(1.0, 16, 2.0, flare=20)
    F['death0'] = pose(1.0, 18, 1.0, flare=30, root=(15, 0, 0))
    F['death1'] = pose(0.6, 12, 2.0, flare=45, root=(40, 0, 10))
    for k, ang in (('death2', 70), ('death3', 85), ('death4', 88)):
        F[k] = pose(0.8, 8, 3.0, flare=55, root=(ang, 0, 20))
    return F


# ===================================================================== frogs and toads
# A squat body pitched head-up, a wide head with eyes on top, short arms and long folded
# hind legs (thigh, shin, a long ankle and a webbed foot). Moving is a hop: crouch, push off
# with the legs straightening behind, fly, land on the hands.

FROG = dict(length=1.0, body=(0.3, 0.46, 0.22), head=(0.33, 0.3, 0.17), eye=0.085, arms=(0.2, 0.18, 0.04), legs=(0.42, 0.42, 0.26, 0.3, 0.045),
            pitch=22, warts=0, pads=False, web=True, glands=False, throat=None, pattern=None, hop=1.0, tympanum=True)


def frog_build(rig, P, c):
    j = rig.joint
    L = P['length']
    P['_len'] = L
    bx, by, bz = (x * L for x in P['body'])
    body = j('body', rig.root, (0, 0, bz * 1.1), (-P['pitch'], 0, 0))
    ball(body, 1.0, (0, by * 0.15, 0), scale=(bx, by, bz), m=c('body'), name='torso')
    ball(body, 1.0, (0, by * 0.1, -bz * 0.3), scale=(bx * 0.95, by * 0.92, bz * 0.72), m=c('belly', 'body'), name='belly')
    rnd = random.Random(3)
    if P['pattern'] == 'spots':
        for k in range(16):
            a, b = rnd.uniform(-1.3, 1.3), rnd.uniform(-0.7, 0.9)
            ball(body, bx * 0.17, (math.sin(a) * bx * 0.96, by * 0.15 + b * by * 0.85, math.cos(a) * bz * 0.96), scale=(1, 1, 0.4), m=c('mark'), name=f'spot{k}')
    if P['pattern'] == 'stripes':
        for sx in (-1, 1):
            ball(body, 1.0, (sx * bx * 0.8, by * 0.15, -bz * 0.05), scale=(bx * 0.22, by * 0.82, bz * 0.42), m=c('mark'), name=f'stripe{sx}')
    for k in range(P['warts']):
        a, b = rnd.uniform(-1.4, 1.4), rnd.uniform(-0.8, 0.9)
        ball(body, bx * rnd.uniform(0.06, 0.1), (math.sin(a) * bx * 0.98, by * 0.15 + b * by * 0.88, math.cos(a) * bz * 0.97), m=c('wart', 'body'), name=f'wart{k}')
    # Head.
    hx, hy, hz = (x * L for x in P['head'])
    head = j('head', body, (0, -by * 0.75, bz * 0.12), (P['pitch'] * 0.6, 0, 0))
    ball(head, 1.0, (0, -hy * 0.45, 0), scale=(hx, hy, hz), m=c('head', 'body'), name='skull')
    jaw = j('jaw', head, (0, -hy * 0.0, -hz * 0.3))
    ball(jaw, 1.0, (0, -hy * 0.45, -hz * 0.15), scale=(hx * 0.96, hy * 0.92, hz * 0.55), m=c('throat', 'belly', 'body'), name='jaw')
    ball(jaw, 1.0, (0, -hy * 0.5, hz * 0.2), scale=(hx * 0.8, hy * 0.75, hz * 0.12), m=c('mouth'), name='mouth')
    if P['throat']:
        th = empty('throat', jaw)
        ball(th, 1.0, (0, -hy * 0.2, -hz * 0.75), scale=(hx * 0.62, hy * 0.6, hz * 0.85), m=c('sac', 'throat', 'belly'), name='sac')
        rig.parts['sac'] = th
    er = P['eye'] * L
    for sx in (-1, 1):
        ep = V(sx * hx * 0.55, -hy * 0.55, hz * 0.7)
        ball(head, er * 1.12, tuple(ep), m=c('lid', 'head', 'body'), name=f'lid{sx}')
        ball(head, er, tuple(ep + V(sx * er * 0.3, -er * 0.25, er * 0.15)), m=c('eye'), name=f'eye{sx}')
        ball(head, er * 0.55, tuple(ep + V(sx * er * 0.7, -er * 0.55, er * 0.2)), scale=(0.4, 1.0, 0.8), m=c('pupil'), name=f'pupil{sx}')
        if P['tympanum']:
            ball(head, er * 0.75, (sx * hx * 0.82, -hy * 0.05, hz * 0.2), scale=(0.3, 1, 1), m=c('ear', 'head', 'body'), name=f'tymp{sx}')
        if P['glands']:
            ball(head, 1.0, (sx * hx * 0.6, hy * 0.25, hz * 0.55), scale=(hx * 0.22, hy * 0.38, hz * 0.3), m=c('gland', 'body'), name=f'gland{sx}')
    # Arms.
    au, al, ar = (x * L for x in P['arms'])
    al_hand = ar * 2.4
    for side, sx in (('L', 1), ('R', -1)):
        a = j('arm' + side, body, (sx * bx * 0.62, -by * 0.55, -bz * 0.35))
        ball(a, ar * 1.3, (0, 0, 0), m=c('leg', 'body'), name='shoulder' + side)
        limb(a, au, ar * 1.2, ar * 0.95, c('leg', 'body'), 'uparm' + side)
        b = j('fore' + side, a, (0, 0, -au))
        ball(b, ar, (0, 0, 0), m=c('leg', 'body'), name='elbow' + side)
        limb(b, al, ar * 0.95, ar * 0.8, c('leg', 'body'), 'forearm' + side)
        h = j('hand' + side, b, (0, 0, -al))
        for k in range(4):
            ang = R(-40 + 26 * k) * sx
            tip = V(math.sin(ang) * al_hand, -math.cos(ang) * al_hand, -ar * 0.4)
            cone_to(h, V(0, 0, -ar * 0.3), tip, ar * 0.5, ar * 0.35, m=c('foot', 'leg', 'body'), seg=6, name=f'finger{side}{k}')
            if P['pads']:
                ball(h, ar * 0.75, tuple(tip), scale=(1, 1, 0.6), m=c('pad', 'foot', 'leg', 'body'), name=f'fpad{side}{k}')
        rig.lengths['arm' + side] = au
        rig.lengths['fore' + side] = al
    # Hind legs.
    tl, sl, al2, fl, lr = (x * L for x in P['legs'])
    for side, sx in (('L', 1), ('R', -1)):
        t = j('thigh' + side, body, (sx * bx * 0.55, by * 0.85, -bz * 0.15))
        ball(t, lr * 1.7, (0, 0, -lr * 0.4), m=c('leg', 'body'), name='hip' + side)
        limb(t, tl, lr * 1.7, lr * 1.05, c('leg', 'body'), 'thighm' + side)
        if P['pattern'] == 'legbars' or c.has('legbar'):
            for k in range(2):
                ball(t, lr * 1.45, (0, 0, -tl * (0.35 + 0.3 * k)), scale=(1.0, 1.0, 0.3), m=c('legbar', 'mark'), name=f'tbar{side}{k}')
        sh = j('shin' + side, t, (0, 0, -tl))
        ball(sh, lr * 1.05, (0, 0, 0), m=c('leg', 'body'), name='knee' + side)
        limb(sh, sl, lr * 1.05, lr * 0.75, c('leg', 'body'), 'shinm' + side)
        an = j('ankle' + side, sh, (0, 0, -sl))
        ball(an, lr * 0.75, (0, 0, 0), m=c('leg', 'body'), name='heel' + side)
        limb(an, al2, lr * 0.75, lr * 0.55, c('leg', 'body'), 'tarsus' + side)
        ft = j('foot' + side, an, (0, 0, -al2))
        toes = []
        for k in range(5):
            ang = R(-34 + 17 * k) * sx
            ln = fl * (0.55 + 0.45 * math.sin(math.pi * (k + 0.6) / 5.4))
            tip = V(math.sin(ang) * ln, -math.cos(ang) * ln, -lr * 0.25)
            toes.append(tip)
            cone_to(ft, V(0, 0, -lr * 0.2), tip, lr * 0.45, lr * 0.25, m=c('foot', 'leg', 'body'), seg=6, name=f'toe{side}{k}')
            if P['pads']:
                ball(ft, lr * 0.5, tuple(tip), scale=(1, 1, 0.6), m=c('pad', 'foot', 'leg', 'body'), name=f'tpad{side}{k}')
        if P['web']:
            pts = [(0.0, 0.0)] + [(tp.x * 0.85, tp.y * 0.85) for tp in toes]
            if sx < 0:
                pts = [pts[0]] + pts[1:][::-1]
            slab(ft, pts, lr * 0.15, (0, 0, -lr * 0.32), m=c('web', 'foot', 'leg', 'body'), bev=0.0, name='web' + side)
        rig.lengths['thigh' + side] = tl
        rig.lengths['shin' + side] = sl
    rig.named['beak_tip'] = empty('mouth_tip', head, (0, -hy, 0))


def frog_leg(rig, P, side, paw, curl=0.0, ankle=None, pole=None, yaw=0.0):
    """Hind leg: the foot flat at `paw` (turn space), the ankle at `ankle` (default: behind and above it), knee towards `pole`."""
    L = P['_len']
    al2 = P['legs'][2] * L
    sx = 1 if side == 'L' else -1
    paw = V(*paw)
    if ankle is None:
        ankle = paw + V(-sx * al2 * 0.15, al2 * 0.96, al2 * 0.2)
    rig.solve('thigh' + side, 'shin' + side, ('ground', tuple(ankle)), pole or (sx * 0.8, -0.7, 0.4))
    an = rig.joints['ankle' + side]
    T = rig.turn.matrix_world @ paw
    E.point(an, (T - an.matrix_world.translation).normalized())
    bpy.context.view_layer.update()
    level(rig, 'foot' + side, curl, yaw)


def frog_frames(rig, P):
    L = P['_len']
    bx, by, bz = (x * L for x in P['body'])
    tl, sl, al2, fl, lr = (x * L for x in P['legs'])
    au, al, ar = (x * L for x in P['arms'])
    reach = tl + sl + al2
    hop = P['hop']

    def pose(pitch, z, hands, hind, head=0.0, jaw=0.0, show=(), root=(0, 0, 0), dy=0.0):
        """hands: (dy, dz, curl); hind: ('sit', dy, dz) or ('ext', direction (x, y, z), curl)."""
        def post(r):
            for side, sx in (('L', 1), ('R', -1)):
                hy, hz, hc = hands
                r.solve('arm' + side, 'fore' + side, ('ground', (sx * (bx * 0.85), -by * 0.85 + hy, hz + ar * 0.4)), (sx * 0.3, 0.6, 0.2))
                level(r, 'hand' + side, hc, sx * 10)
                if hind[0] == 'sit':
                    _, dy2, dz2 = hind
                    paw = V(sx * bx * 1.25, -by * 0.45 + dy2, dz2 + lr * 0.3)
                    frog_leg(r, P, side, paw, 0.0, yaw=sx * 25)
                else:
                    _, d, cu = hind
                    hip = wpos(r, 'thigh' + side)
                    dd = V(sx * d[0], d[1], d[2]).normalized()
                    paw = hip + dd * reach * 0.97
                    ank = hip + dd * (tl + sl) * 0.985
                    frog_leg(r, P, side, paw, cu, ankle=ank, pole=(sx * 0.6, -0.3, 0.8), yaw=180 + sx * 10)
        return {'body': (-pitch + P['pitch'], 0, 0), '@body': (0, dy, z), 'head': (head, 0, 0), 'jaw': (jaw, 0, 0), 'post': [post], 'show': show, 'root': root}
    F = {}
    F['idle'] = pose(P['pitch'], 0.0, (0, 0, 0), ('sit', 0, 0), show=('sac',) if P['throat'] else ())
    H = reach * 0.45 * hop
    F['walk0'] = pose(P['pitch'] - 6, -bz * 0.15, (0.0, 0, 0), ('sit', by * 0.05, 0))
    F['walk1'] = pose(P['pitch'] - 22, H * 0.45, (-by * 0.5, H * 0.45, -30), ('ext', (0.25, 1.0, -0.62), -60), dy=-by * 0.3)
    F['walk2'] = pose(P['pitch'] - 18, H, (-by * 0.7, H * 0.7, -40), ('ext', (0.2, 1.0, -0.1), -20), dy=-by * 0.5)
    F['walk3'] = pose(P['pitch'] - 36, H * 0.3, (-by * 0.7, 0.0, 0), ('ext', (0.45, 1.0, 0.25), -10), head=10, dy=-by * 0.4)
    if P.get('attack') == 'tongue':
        pass
    F['attack0'] = pose(P['pitch'] + 10, bz * 0.1, (0, 0, 0), ('sit', 0, 0), head=-14, jaw=30)
    F['attack1'] = pose(P['pitch'] - 10, H * 0.3, (-by * 0.6, H * 0.2, -20), ('ext', (0.25, 1.0, -0.5), -40), jaw=40, dy=-by * 0.4)
    F['pain'] = pose(P['pitch'] + 18, bz * 0.2, (0.0, bz * 0.3, 20), ('sit', -by * 0.1, bz * 0.2), head=-20, jaw=20)
    sprawl = ('ext', (0.7, 0.75, -0.05), 30)
    F['death0'] = pose(P['pitch'] + 30, bz * 0.1, (0.0, bz * 0.4, 30), ('sit', 0, bz * 0.2), head=-20, jaw=25, root=(0, 25, 15))
    F['death1'] = pose(0, 0, (-by * 0.2, 0, 0), sprawl, jaw=20, root=(0, 120, 35))
    for k in ('death2', 'death3', 'death4'):
        F[k] = pose(0, 0, (-by * 0.3, 0, 0), sprawl, jaw=15, root=(0, 180, 45), show=('pool',) if k != 'death2' else ())
    return F


# ===================================================================== turtles and tortoises
# A domed shell with plates, a plastron underneath, a head on a neck that pokes out of the
# front and four legs: pillar legs that step (tortoises), short legs (pond turtles) or
# paddle flippers that row (sea turtles).

TURTLE = dict(length=1.0, shell=(0.36, 0.5, 0.26), legs='walk', leg=(0.16, 0.055), neck=(0.16, 0.05, 0.04), head=(0.075, 0.12, 0.07),
              plates=True, ridges=0, tail=(0.1, 0.03), beak='plain', head_stripes=False, flipper=(0.42, 0.13), rim=0.04)


def turtle_build(rig, P, c):
    j = rig.joint
    L = P['length']
    P['_len'] = L
    sw, sl, sh = (x * L for x in P['shell'])
    lh, lr = (x * L for x in P['leg'])
    sea = P['legs'] == 'flipper'
    z0 = lh * 0.8 if not sea else sh * 0.4
    body = j('body', rig.root, (0, 0, z0))
    M.dome(body, 1.0, (0, 0, -sh * 0.04), scale=(sw, sl, sh), m=c('shell'), name='carapace')
    ball(body, 1.0, (0, 0, -sh * 0.04), scale=(sw * 1.03, sl * 1.02, sh * 0.11), m=c('rim', 'shell'), name='rim')
    ball(body, 1.0, (0, 0, -sh * 0.1), scale=(sw * 0.93, sl * 0.95, sh * 0.2), m=c('plastron', 'belly'), name='plastron')

    def on_dome(fx, fy, size, nm, m):
        x, y = fx * sw, fy * sl
        rr = fx * fx + fy * fy
        if rr >= 0.92:
            return
        z = sh * math.sqrt(1 - rr) - sh * 0.04
        n = V(x / sw ** 2, y / sl ** 2, (z + sh * 0.04) / sh ** 2).normalized()
        rx = -math.degrees(math.asin(max(-1, min(1, n.y))))
        ry = math.degrees(math.asin(max(-1, min(1, n.x / max(1e-6, math.cos(math.radians(rx)))))))
        oval(body, 1.0, (x, y, z), scale=(size[0] * sw, size[1] * sl, sh * 0.07), rot=(rx, ry, 0), m=m, name=nm)
    if P['plates']:
        for k, fy in enumerate((-0.6, -0.3, 0.0, 0.3, 0.6)):
            on_dome(0.0, fy, (0.25, 0.135), f'vert{k}', c('plate', 'shell'))
        for k, fy in enumerate((-0.45, -0.15, 0.15, 0.45)):
            for sx in (-1, 1):
                on_dome(sx * 0.5, fy * 1.05, (0.22, 0.135), f'cost{k}{sx}', c('plate', 'shell'))
    for k in range(P['ridges']):
        for sx in (-1, 0, 1):
            fy = -0.6 + 1.2 * k / max(1, P['ridges'] - 1)
            fx = sx * 0.42
            rr = fx * fx + fy * fy
            if rr >= 0.95:
                continue
            x, y = fx * sw, fy * sl
            z = sh * math.sqrt(1 - rr) - sh * 0.04
            cone_to(body, V(x, y, z * 0.92), V(x, y + sl * 0.08, z + sh * 0.22), sw * 0.09, sw * 0.015, m=c('shell'), seg=5, name=f'ridge{k}{sx}')
    # Legs.
    for nm, fy in (('F', -0.62), ('H', 0.62)):
        for side, sx in (('L', 1), ('R', -1)):
            n = nm + side
            if sea:
                fl, fw = (x * L for x in P['flipper'])
                if nm == 'H':
                    fl, fw = fl * 0.45, fw * 1.1
                fj = j('leg' + n, body, (sx * sw * 0.75, fy * sl * (0.85 if nm == 'F' else 0.95), -sh * 0.1))
                oval(fj, 1.0, (sx * fl * 0.5, fl * 0.12, 0), scale=(fl * 0.5, fw * 0.5, lr * 0.45), rot=(0, 0, sx * (-12 if nm == 'F' else 25)), m=c('skin'), name='flipper' + n)
                if c.has('scale'):
                    ball(fj, 1.0, (sx * fl * 0.55, fl * 0.12, lr * 0.25), scale=(fl * 0.2, fw * 0.2, lr * 0.2), m=c('scale'), name='fscale' + n)
            else:
                lj = j('leg' + n, body, (sx * sw * 0.62, fy * sl * 0.8, -sh * 0.1))
                ball(lj, lr * 1.3, (0, 0, 0), m=c('skin'), name='shoulder' + n)
                limb(lj, lh, lr * 1.25, lr * 1.1, c('skin'), 'leg' + n)
                ball(lj, lr * 1.25, (0, -lr * 0.25, -lh), scale=(1.1, 1.3, 0.55), m=c('skin'), name='foot' + n)
                for k in range(4 if P['legs'] == 'walk' else 5):
                    a = R(-45 + 30 * k)
                    ball(lj, lr * 0.3, (math.sin(a) * lr * 1.05, -math.cos(a) * lr * 1.25, -lh - lr * 0.2), m=c('claw', 'skin'), name=f'claw{n}{k}')
    # Neck and head.
    nl, nr, nz = (x * L for x in P['neck'])
    hr, hl, hh = (x * L for x in P['head'])
    neck = j('neck', body, (0, -sl * 0.78, 0.0))
    cone_to(neck, V(0, sl * 0.15, 0), V(0, -nl, nz), nr * 1.15, nr, m=c('skin'), seg=12, name='neckm')
    if c.has('scale'):
        ball(neck, nr * 1.1, (0, -nl * 0.4, nz * 0.5 + nr * 0.4), scale=(1.0, 1.4, 0.4), m=c('scale'), name='neckscale')
    head = j('head', neck, (0, -nl, nz))
    ball(head, 1.0, (0, -hl * 0.4, 0), scale=(hr, hl * 0.6, hh), m=c('head', 'skin'), name='skull')
    if P['head_stripes']:
        for sx in (-1, 1):
            for k in range(2):
                ball(head, 1.0, (sx * hr * 0.75, -hl * 0.35, hh * (0.3 - 0.45 * k)), scale=(hr * 0.3, hl * 0.62, hh * 0.1), m=c('stripe'), name=f'hstripe{sx}{k}')
    jaw = j('jaw', head, (0, -hl * 0.1, -hh * 0.35))
    ball(jaw, 1.0, (0, -hl * 0.4, -hh * 0.1), scale=(hr * 0.85, hl * 0.5, hh * 0.45), m=c('jaw', 'head', 'skin'), name='jawm')
    if P['beak'] == 'hook':
        cone_to(head, V(0, -hl * 0.82, hh * 0.25), V(0, -hl * 1.06, -hh * 0.45), hh * 0.3, hh * 0.05, m=c('beak', 'head', 'skin'), seg=8, name='hook')
    for sx in (-1, 1):
        ball(head, hh * 0.25, (sx * hr * 0.72, -hl * 0.6, hh * 0.35), m=c('eye'), name=f'eye{sx}')
    # Tail.
    tl, tr = (x * L for x in P['tail'])
    tail = j('tail', body, (0, sl * 0.88, -sh * 0.05))
    cone_to(tail, V(0, 0, 0), V(0, tl, -tl * 0.3), tr, tr * 0.15, m=c('skin'), seg=8, name='tailm')
    if P['ridges']:
        for k in range(4):
            t = k / 4
            cone_to(tail, V(0, tl * t, -tl * 0.3 * t + tr * 0.6), V(0, tl * (t + 0.08), -tl * 0.3 * t + tr * 1.5), tr * 0.35, tr * 0.05, m=c('shell'), seg=5, name=f'tridge{k}')
    rig.named['beak_tip'] = empty('mouth_tip', head, (0, -hl, 0))


def turtle_frames(rig, P):
    sea = P['legs'] == 'flipper'
    nl = P['neck'][0] * P['_len']
    F = {}

    def legs(phase, amp, lift=0.0):
        d = {}
        for n, ph in (('FL', 0.0), ('HR', 0.0), ('FR', math.pi), ('HL', math.pi)):
            sx = 1 if n[1] == 'L' else -1
            a = math.sin(phase + ph)
            if sea:
                front = n[0] == 'F'
                d['leg' + n] = (0, sx * (amp if front else amp * 0.3) * math.sin(phase), sx * (16 if front else 8) * math.cos(phase))
            else:
                up = max(0.0, math.cos(phase + ph)) * lift
                d['leg' + n] = (amp * a, -sx * up, 0)
        return d

    def pose(lg, neck=0.0, head=0.0, jaw=0.0, out=0.0, root=(0, 0, 0), z=0.0, show=()):
        return padd(lg, {'neck': (neck, 0, 0), '@neck': (0, -out * nl, 0), 'head': (head, 0, 0), 'jaw': (jaw, 0, 0), 'root': root, '@body': (0, 0, z), 'show': show})
    if sea:
        F['idle'] = pose(legs(0.5, 14), neck=-4)
        for k in range(4):
            F[f'walk{k}'] = pose(legs(k * math.pi / 2, 42), neck=-6 + 4 * math.sin(k * math.pi / 2))
    else:
        F['idle'] = pose(legs(0.0, 0), neck=-8)
        for k in range(4):
            ph = k * math.pi / 2
            F[f'walk{k}'] = pose(legs(ph, 22, 24), neck=-6 + 3 * math.sin(ph * 2), z=0.006 * P['_len'] * abs(math.sin(ph)))
    F['attack0'] = pose(legs(0.0, 0), neck=-20, head=8, out=-0.35, jaw=0)
    F['attack1'] = pose(legs(0.0, 0), neck=6, head=-10, out=0.35, jaw=P.get('gape', 38))
    F['pain'] = pose(legs(0.6, 10), neck=-25, head=10, out=-0.6, jaw=10)
    F['death0'] = pose(legs(0.3, 8), neck=24, head=20, out=-0.2, jaw=20, root=(0, 0, 0))
    dead_legs = {n: (0, 0, 0) for n in ('legFL', 'legFR', 'legHL', 'legHR')}
    if sea:
        F['death1'] = pose({}, neck=30, head=10, jaw=15, root=(0, 60, 25))
        for k in ('death2', 'death3', 'death4'):
            F[k] = pose({}, neck=30, head=20, jaw=18, root=(0, 175, 40), show=('pool',) if k != 'death2' else ())
    else:
        splay = sym({'legFL': (-30, -40, 0), 'legHL': (30, -40, 0)})
        F['death1'] = pose(splay, neck=-10, head=10, out=-0.3, jaw=10, root=(0, 80, 25))
        for k in ('death2', 'death3', 'death4'):
            F[k] = pose(splay, neck=-30, head=-20, out=-0.1, jaw=20, root=(0, 175, 40), show=('pool',) if k != 'death2' else ())
    return F


# ===================================================================== crabs, lobsters, shrimp, horseshoe crab
# A carapace with eyes on stalks, two clawed arms and four walking legs a side solved onto
# the ground. Crabs scuttle sideways (the walk frames turn the body across), lobsters and
# shrimp walk forward with a segmented tail behind.

CRUST = dict(length=1.0, kind='crab', shell=(0.5, 0.36, 0.16), legs=(0.34, 0.36, 0.022), claw=(0.22, 0.2, 0.27, 0.095), stand=0.55,
             spikes=0, tail=(0, 0.0, 0.0), tail_fan=True, antennae=0.0, eyes=0.12, rostrum=0.0, swim=False, side_walk=True, horseshoe=False)


def crust_build(rig, P, c):
    j = rig.joint
    L = P['length']
    P['_len'] = L
    sw, sl, sh = (x * L for x in P['shell'])
    lu, ll, lr = (x * L for x in P['legs'])
    z0 = P['stand'] * ll
    body = j('body', rig.root, (0, 0, z0))
    if P['horseshoe']:
        ball(body, 1.0, (0, -sl * 0.2, 0), scale=(sw, sl * 0.75, sh), m=c('shell'), name='prosoma')
        ball(body, 1.0, (0, -sl * 0.2, -sh * 0.1), scale=(sw * 1.03, sl * 0.77, sh * 0.25), m=c('rim', 'shell'), name='rim')
        ball(body, 1.0, (0, sl * 0.55, -sh * 0.1), scale=(sw * 0.62, sl * 0.4, sh * 0.6), m=c('shell'), name='opisthosoma')
        for sx in (-1, 1):
            for k in range(5):
                cone_to(body, V(sx * sw * 0.55, sl * (0.35 + k * 0.08), -sh * 0.05), V(sx * sw * 0.72, sl * (0.4 + k * 0.08), -sh * 0.12), lr * 0.5, lr * 0.1,
                        m=c('shell'), seg=5, name=f'edge{sx}{k}')
            ball(body, sh * 0.16, (sx * sw * 0.42, -sl * 0.35, sh * 0.62), scale=(1, 1.4, 0.6), m=c('eye'), name=f'eye{sx}')
        ridge = j('tail0', body, (0, sl * 0.9, -sh * 0.05))
        cone_to(ridge, V(0, 0, 0), V(0, L * 0.75, 0), lr * 1.4, lr * 0.25, m=c('tail', 'shell'), seg=6, name='telson')
        ball(body, 1.0, (0, -sl * 0.25, sh * 0.15), scale=(sw * 0.1, sl * 0.6, sh * 0.9), m=c('shell'), name='keel')
        rig.named['beak_tip'] = empty('mouth_tip', body, (0, -sl * 0.9, 0))
        for side, sx in (('L', 1), ('R', -1)):
            for k in range(5):
                n = f'{k}{side}'
                a = j('lu' + n, body, (sx * sw * 0.25, -sl * (0.5 - k * 0.15), -sh * 0.2))
                limb(a, lu, lr, lr * 0.8, c('leg'), 'upper' + n)
                b = j('ll' + n, a, (0, 0, -lu))
                limb(b, ll, lr * 0.8, lr * 0.5, c('leg'), 'lower' + n)
                rig.lengths['lu' + n] = lu
                rig.lengths['ll' + n] = ll
        P['_legs'] = 5
        return
    # Carapace.
    ball(body, 1.0, (0, 0, 0), scale=(sw, sl, sh), m=c('shell'), name='carapace')
    ball(body, 1.0, (0, 0, -sh * 0.35), scale=(sw * 0.92, sl * 0.9, sh * 0.6), m=c('belly', 'shell'), name='underside')
    if P['kind'] == 'crab':
        for sx in (-1, 1):
            for k in range(4):
                a = R(-70 + k * 22)
                cone_to(body, V(sx * math.cos(a) * sw * 0.95, math.sin(a) * sl * 0.95, 0), V(sx * math.cos(a) * sw * 1.08, math.sin(a) * sl * 1.08 - sl * 0.04, sh * 0.1),
                        sh * 0.12, sh * 0.02, m=c('shell'), seg=5, name=f'notch{sx}{k}')
    rnd = random.Random(11)
    for k in range(P['spikes']):
        a, b = rnd.uniform(-1.2, 1.2), rnd.uniform(-0.9, 0.9)
        p0 = V(math.sin(a) * sw * 0.9 * math.cos(b * 0.6), b * sl * 0.85, math.cos(a) * sh * 0.92)
        cone_to(body, p0, p0 * 1.18, sh * 0.1, sh * 0.01, m=c('spike', 'shell'), seg=5, name=f'spike{k}')
    if P['rostrum']:
        cone_to(body, V(0, -sl * 0.8, sh * 0.2), V(0, -sl - P['rostrum'] * L, sh * 0.35), sh * 0.15, sh * 0.02, m=c('shell'), seg=6, name='rostrum')
    # Eyes on stalks, antennae.
    es = P['eyes'] * L
    for sx in (-1, 1):
        a = V(sx * sw * 0.22, -sl * 0.85, sh * 0.35)
        b = a + V(sx * es * 0.25, -es * 0.4, es * 0.8)
        cone_to(body, a, b, es * 0.12, es * 0.1, m=c('stalk', 'shell'), seg=6, name=f'stalk{sx}')
        ball(body, es * 0.22, tuple(b), m=c('eye'), name=f'eye{sx}')
        if P['antennae']:
            an = P['antennae'] * L
            p0 = V(sx * sw * 0.12, -sl * 0.92, sh * 0.15)
            p1 = p0 + V(sx * an * 0.25, -an * 0.45, an * 0.2)
            p2 = p1 + V(sx * an * 0.45, an * 0.2, an * 0.15)
            cone_to(body, p0, p1, lr * 0.45, lr * 0.3, m=c('antenna', 'leg'), seg=5, name=f'ant{sx}a')
            cone_to(body, p1, p2, lr * 0.3, lr * 0.08, m=c('antenna', 'leg'), seg=5, name=f'ant{sx}b')
    # Tail (lobster, shrimp).
    nt, tlen, tr = P['tail']
    parent = body
    for k in range(nt):
        tj = j(f'tail{k}', parent, (0, (sl * 0.92 if k == 0 else tlen * L / nt), (-sh * 0.1 if k == 0 else 0)))
        w = tr * L * (1 - 0.35 * k / max(1, nt))
        ball(tj, 1.0, (0, tlen * L / nt * 0.5, 0), scale=(w, tlen * L / nt * 0.62, w * 0.62), m=c('tail', 'shell'), name=f'tseg{k}')
        parent = tj
    if nt and P['tail_fan']:
        fw = tr * L
        for k, ang in enumerate((-40, -15, 0, 15, 40)):
            oval(parent, 1.0, (math.sin(R(ang)) * fw * 0.6, tlen * L / nt * 1.0 + math.cos(R(ang)) * fw * 0.55, 0), scale=(fw * 0.3, fw * 0.62, fw * 0.08),
                 rot=(0, 0, -ang), m=c('fan', 'tail', 'shell'), name=f'fan{k}')
    # Claws: arm (upper, fore), hand with a fixed and a moving finger.
    cu, cf, ch, cr = P['claw']
    cu, cf, ch, cr = cu * L, cf * L, ch * L, cr * L
    for side, sx in (('L', 1), ('R', -1)):
        big = 1.0
        a = j('cl' + side, body, (sx * sw * 0.55, -sl * 0.62, -sh * 0.1))
        limb(a, cu, lr * 1.3 * big, lr * 1.1 * big, c('claw_arm', 'leg', 'shell'), 'clarm' + side)
        b = j('cf' + side, a, (0, 0, -cu))
        ball(b, lr * 1.2 * big, (0, 0, 0), m=c('claw_arm', 'leg', 'shell'), name='clelbow' + side)
        limb(b, cf, lr * 1.2 * big, lr * 1.4 * big, c('claw_arm', 'leg', 'shell'), 'clfore' + side)
        h = j('ch' + side, b, (0, 0, -cf))
        ball(h, 1.0, (0, 0, -ch * 0.35), scale=(cr * 0.7, cr * 0.9, ch * 0.5), m=c('claw', 'shell'), name='palm' + side)
        cone_to(h, V(-sx * cr * 0.15, 0, -ch * 0.7), V(-sx * cr * 0.1, 0, -ch * 1.35), cr * 0.38, cr * 0.06, m=c('claw', 'shell'), seg=8, name='finger' + side)
        if c.has('claw_tip'):
            cone_to(h, V(-sx * cr * 0.1, 0, -ch * 1.15), V(-sx * cr * 0.1, 0, -ch * 1.36), cr * 0.12, cr * 0.03, m=c('claw_tip'), seg=6, name='ftip' + side)
        d = j('dac' + side, h, (sx * cr * 0.3, 0, -ch * 0.65))
        cone_to(d, V(0, 0, 0), V(-sx * cr * 0.05, 0, -ch * 0.65), cr * 0.28, cr * 0.05, m=c('claw', 'shell'), seg=8, name='dactyl' + side)
        rig.lengths['cl' + side] = cu
        rig.lengths['cf' + side] = cf
    # Walking legs.
    for side, sx in (('L', 1), ('R', -1)):
        for k in range(4):
            n = f'{k}{side}'
            fy = -0.35 + k * 0.32
            a = j('lu' + n, body, (sx * sw * 0.8 * math.sqrt(max(0.1, 1 - fy * fy)), fy * sl, -sh * 0.2))
            ball(a, lr * 1.1, (0, 0, 0), m=c('leg', 'shell'), name='coxa' + n)
            limb(a, lu, lr, lr * 0.85, c('leg', 'shell'), 'upper' + n)
            if c.has('legband'):
                ball(a, lr * 1.02, (0, 0, -lu * 0.5), scale=(1, 1, 2.5), m=c('legband'), name='band' + n)
            b = j('ll' + n, a, (0, 0, -lu))
            ball(b, lr * 0.9, (0, 0, 0), m=c('leg', 'shell'), name='knee' + n)
            limb(b, ll, lr * 0.85, lr * 0.25, c('leg', 'shell'), 'lower' + n)
            if P['spikes']:
                cone_to(b, V(0, 0, -ll * 0.3), V(sx * lr * 1.5, 0, -ll * 0.25), lr * 0.3, lr * 0.05, m=c('spike', 'leg'), seg=5, name=f'lspike{n}')
            rig.lengths['lu' + n] = lu
            rig.lengths['ll' + n] = ll
    P['_legs'] = 4
    rig.named['beak_tip'] = empty('mouth_tip', body, (0, -sl, 0))


def crust_frames(rig, P):
    L = P['_len']
    sw, sl, sh = (x * L for x in P['shell'])
    lu, ll, lr = (x * L for x in P['legs'])
    n = P['_legs']
    side_walk = P['side_walk'] and P['kind'] == 'crab'
    pose_rig(rig, {})
    homes = {}
    for side, sx in (('L', 1), ('R', -1)):
        for k in range(n):
            a = wpos(rig, f'lu{k}{side}')
            reach = (lu + ll) * 0.62
            homes[f'{k}{side}'] = V(a.x + sx * reach, a.y * 1.25 + (0.0 if n == 5 else (k - 1.5) * 0.05 * L), lr * 0.2)

    def feet(phase=None, amp=0.0, lift=0.0, spread=1.0, z=0.0, turn=0.0):
        # Foot targets are in the turntable's space, so a body turned by the root (a crab
        # walking sideways) needs its targets turned the same way.
        ca, sa = math.cos(R(turn)), math.sin(R(turn))
        rot = lambda x, y: (x * ca - y * sa, x * sa + y * ca)
        out = {}
        for key, h in homes.items():
            k, side = int(key[0]), key[1]
            sx = 1 if side == 'L' else -1
            t = V(h.x * spread, h.y, h.z + z)
            if phase is not None:
                ph = phase + (k % 2) * math.pi + (math.pi if side == 'R' else 0)
                if side_walk:
                    t.x += sx * amp * math.sin(ph)
                else:
                    t.y += amp * math.sin(ph)
                t.z += max(0.0, math.cos(ph)) * lift
            tx, ty = rot(t.x, t.y)
            px_, py_ = rot(sx * 0.3, 0.0)
            out[key] = ('lu' + key, 'll' + key, None, (tx, ty, t.z), (px_, py_, 1.0))
        return {'feet': out}

    def claws(up=0.0, out=0.0, open_=10.0, fwd=0.0):
        d = {}
        for side, sx in (('L', 1), ('R', -1)):
            d['cl' + side] = (-60 - up - fwd, -sx * (35 + out), 0)
            d['cf' + side] = (-70 + up * 0.4, sx * 20, sx * 10)
            d['ch' + side] = (-30, 0, 0)
            d['dac' + side] = (0, -sx * open_, 0)
        return d
    if P['horseshoe']:
        claws = lambda **kw: {}
    yaw = 75 if side_walk else 0
    tail_curl = lambda a: {f'tail{k}': (a, 0, 0) for k in range(P['tail'][0])}
    F = {}
    F['idle'] = padd(feet(), claws(), tail_curl(4), {'root': (0, 0, 0)})
    for k in range(4):
        ph = k * math.pi / 2
        F[f'walk{k}'] = padd(feet(ph, L * 0.06, ll * 0.25, turn=yaw), claws(up=6 * math.sin(ph)), tail_curl(4 + 3 * math.sin(ph)),
                             {'root': (0, 0, yaw), '@body': (0, 0, lr * 0.4 * abs(math.sin(ph)))})
    F['attack0'] = padd(feet(spread=1.05), claws(up=70, out=25, open_=45), tail_curl(-8), {'body': (-12, 0, 0)})
    F['attack1'] = padd(feet(spread=1.05), claws(up=20, out=-25, open_=0, fwd=-10), tail_curl(10), {'body': (6, 0, 0)})
    F['pain'] = padd(feet(spread=1.1, z=lr), claws(up=50, out=40, open_=30), tail_curl(-25), {'body': (-14, 0, 6)})
    curled = {}
    for key in homes:
        curled['lu' + key] = (0, 50 if key[1] == 'L' else -50, 0)
        curled['ll' + key] = (60, 0, 0)
    F['death0'] = padd(feet(spread=1.2, z=lr * 2), claws(up=60, out=40, open_=40), tail_curl(-30), {'body': (-18, 0, 12)})
    F['death1'] = padd(curled, claws(up=30, out=30, open_=20), tail_curl(20), {'root': (0, 100, 30)})
    for k in ('death2', 'death3', 'death4'):
        F[k] = padd(curled, claws(up=40, out=30, open_=20), tail_curl(30), {'root': (0, 180, 40), 'show': ('pool',) if k != 'death2' else ()})
    return F


# ===================================================================== insects and arachnids
# Head, thorax and abdomen in a row along Y; six legs (insects) or eight (arachnids) whose
# upper parts rise out from the body and lower parts reach the ground, walked in a tripod
# (or alternating) gait. Wings: hard wing cases (beetles), big patterned wings (butterflies,
# moths), clear wings (bees, flies, dragonflies). Scorpions carry claws and a curled sting.

BUG = dict(length=1.0, arach=False, head=(0.08, 0.07, 0.07), thorax=(0.1, 0.13, 0.08), abdomen=(0.12, 0.28, 0.09), abd_tilt=0.0, abd_gap=0.0,
           legs=((-0.6, 0.22, 0.3, 50), (0.0, 0.24, 0.32, 5), (0.6, 0.28, 0.36, -40)), leg_r=0.012, stand=0.45, splay=1.0,
           antennae=(0.3, 'thread'), mandibles=0.0, horns=None, wings=None, eyes=0.035, eye_kind='compound', stripes=0, spots=(),
           sting=0.0, scorp=None, palps=0.0, fuzz=0, hind_jump=False, raptor=False, cerci=0.0, wing_flap=(60, 0.0), pattern_wing=(),
           neck=0.0, body_pitch=0.0, leaf=False, dewdrops=False, glow=None)


def bug_build(rig, P, c):
    j = rig.joint
    L = P['length']
    P['_len'] = L
    tx, ty, tz = (x * L for x in P['thorax'])
    ax, ay, az = (x * L for x in P['abdomen'])
    lr = P['leg_r'] * L
    low = max(l[2] for l in P['legs']) * L
    z0 = P['stand'] * low
    body = j('body', rig.root, (0, 0, z0), (P['body_pitch'], 0, 0))
    ball(body, 1.0, (0, 0, 0), scale=(tx, ty, tz), m=c('thorax', 'body'), name='thorax')
    if c.has('thorax_mark'):
        ball(body, 1.0, (0, 0, tz * 0.35), scale=(tx * 0.7, ty * 0.7, tz * 0.7), m=c('thorax_mark'), name='thorax_mark')
    # Abdomen on its own joint so it can curl and bob.
    ab = j('abdomen', body, (0, ty * 0.85 + P['abd_gap'] * L, 0), (P['abd_tilt'], 0, 0))
    if P['abd_gap']:
        cone_to(body, V(0, ty * 0.7, 0), V(0, ty * 0.9 + P['abd_gap'] * L, 0), tx * 0.25, tx * 0.2, m=c('body'), seg=6, name='waist')
    ball(ab, 1.0, (0, ay, 0), scale=(ax, ay, az), m=c('abdomen', 'body'), name='abdomen')
    for k in range(P['stripes']):
        t = (k + 0.8) / (P['stripes'] + 0.6)
        y = ay * (0.25 + 1.5 * t)
        rr = 1 - ((y - ay) / ay) ** 2
        if rr <= 0.05:
            continue
        ball(ab, 1.0, (0, y, 0), scale=(ax * math.sqrt(rr) * 1.03, ay * 0.12, az * math.sqrt(rr) * 1.03), m=c('stripe'), name=f'stripe{k}')
    for k, (fx, fy, fr) in enumerate(P['spots']):
        rr = 1 - fx * fx - fy * fy
        ball(ab, ax * fr, (fx * ax, ay + fy * ay, az * math.sqrt(max(0.05, rr)) * 0.98), scale=(1, 1, 0.35), m=c('spot'), name=f'spot{k}')
    if P['glow']:
        ball(ab, 1.0, (0, ay * 1.6, -az * 0.1), scale=(ax * 0.85, ay * 0.42, az * 0.85), m=c('glow'), name='lantern')
    if P['sting']:
        cone_to(ab, V(0, ay * 1.9, 0), V(0, ay * 2.0 + P['sting'] * L, -az * 0.2), lr * 0.8, lr * 0.1, m=c('sting', 'leg'), seg=6, name='sting')
    if P['cerci']:
        for sx in (-1, 1):
            cone_to(ab, V(sx * ax * 0.3, ay * 1.9, 0), V(sx * ax * 0.8, ay * 2 + P['cerci'] * L, az * 0.2), lr * 0.6, lr * 0.2, m=c('leg'), seg=5, name=f'cercus{sx}')
    if P['leaf']:
        pts = [(0, -ay * 0.2), (ax * 2.6, ay * 0.6), (ax * 2.4, ay * 1.6), (0, ay * 2.3)]
        for sx in (-1, 1):
            shape(ab, pts, az * 0.18, (0, 0, az * 0.1), m=c('abdomen', 'body'), name=f'leafside{sx}', mirror=sx < 0)
        cone_to(ab, V(0, -ay * 0.1, az * 0.25), V(0, ay * 2.2, az * 0.25), lr * 0.6, lr * 0.3, m=c('vein', 'leg'), seg=5, name='midrib')
    # Head (arachnids have none: the eyes sit on the front of the cephalothorax).
    hx, hy, hz = (x * L for x in P['head'])
    if not P['arach']:
        head = j('head', body, (0, -ty * 0.95 - P['neck'] * L - hy * 0.6, tz * 0.1))
        if P['neck']:
            cone_to(body, V(0, -ty * 0.8, 0), V(0, -ty * 0.95 - P['neck'] * L, tz * 0.1), tx * 0.3, tx * 0.25, m=c('thorax', 'body'), seg=6, name='neck')
        ball(head, 1.0, (0, 0, 0), scale=(hx, hy, hz), m=c('head', 'body'), name='headm')
        er = P['eyes'] * L
        for sx in (-1, 1):
            if P['eye_kind'] == 'compound':
                ball(head, er, (sx * hx * 0.78, -hy * 0.15, hz * 0.3), scale=(0.8, 1.0, 1.1), m=c('eye'), name=f'eye{sx}')
            elif P['eye_kind'] == 'dragon':
                ball(head, er, (sx * hx * 0.5, -hy * 0.05, hz * 0.35), m=c('eye'), name=f'eye{sx}')
            else:
                ball(head, er, (sx * hx * 0.7, -hy * 0.55, hz * 0.4), m=c('eye'), name=f'eye{sx}')
        an, kind = P['antennae']
        if an:
            an *= L
            for sx in (-1, 1):
                p0 = V(sx * hx * 0.35, -hy * 0.75, hz * 0.45)
                if kind == 'elbow':
                    p1 = p0 + V(sx * an * 0.15, -an * 0.15, an * 0.38)
                    p2 = p1 + V(sx * an * 0.2, -an * 0.45, -an * 0.05)
                else:
                    p1 = p0 + V(sx * an * 0.25, -an * 0.45, an * 0.35)
                    p2 = p1 + V(sx * an * 0.25, -an * 0.35, -an * (0.02 if kind != 'thread' else 0.1))
                cone_to(head, p0, p1, lr * 0.45, lr * 0.35, m=c('antenna', 'leg'), seg=5, name=f'antA{sx}')
                cone_to(head, p1, p2, lr * 0.35, lr * 0.22, m=c('antenna', 'leg'), seg=5, name=f'antB{sx}')
                if kind == 'club':
                    ball(head, lr * 1.3, tuple(p2), scale=(1, 1.5, 1), m=c('antenna', 'leg'), name=f'club{sx}')
                if kind == 'feather':
                    oval(head, 1.0, tuple((p1 + p2) / 2), scale=(an * 0.15, (p2 - p1).length * 0.55, lr * 0.3), rot=(0, 0, sx * -25), m=c('antenna', 'leg'), name=f'plume{sx}')
        if P['mandibles']:
            ml = P['mandibles'] * L
            for sx in (-1, 1):
                mj = j('mand' + ('L' if sx > 0 else 'R'), head, (sx * hx * 0.4, -hy * 0.8, -hz * 0.2))
                p1 = V(sx * ml * 0.35, -ml * 0.55, ml * 0.12)
                p2 = V(-sx * ml * 0.05, -ml * 1.0, ml * 0.15)
                cone_to(mj, V(0, 0, 0), p1, lr * 1.6, lr * 1.2, m=c('mandible', 'head', 'body'), seg=6, name=f'mandA{sx}')
                cone_to(mj, p1, p2, lr * 1.2, lr * 0.3, m=c('mandible', 'head', 'body'), seg=6, name=f'mandB{sx}')
                if ml > hy * 2:
                    cone_to(mj, p1 * 0.9, p1 * 0.9 + V(-sx * ml * 0.2, 0, ml * 0.12), lr * 0.7, lr * 0.1, m=c('mandible', 'head', 'body'), seg=5, name=f'mtooth{sx}')
        if P['horns']:
            hl_, hc = P['horns'][0] * L, P['horns'][1]
            cone_to(head, V(0, -hy * 0.6, hz * 0.3), V(0, -hy * 0.6 - hl_ * 0.45, hz * 0.3 + hl_ * 0.9), hx * 0.45, hx * 0.08, m=c('horn', 'head'), seg=8, name='horn')
            if hc:
                cone_to(body, V(0, -ty * 0.6, tz * 0.7), V(0, -ty * 0.6 - hl_ * 0.6, tz * 0.75 + hl_ * 0.25), tx * 0.22, tx * 0.05, m=c('horn', 'thorax', 'body'), seg=8, name='horn2')
        if P['raptor'] or P.get('proboscis'):
            pass
        if P.get('proboscis'):
            cone_to(head, V(0, -hy * 0.7, -hz * 0.2), V(0, -hy * 0.7 - P['proboscis'] * L * 0.5, -hz * 0.2 - P['proboscis'] * L), lr * 0.5, lr * 0.2, m=c('leg'), seg=5, name='proboscis')
        rig.named['beak_tip'] = empty('mouth_tip', head, (0, -hy, 0))
    else:
        er = P['eyes'] * L
        for k, (fx, fz) in enumerate(((-0.25, 0.75), (0.25, 0.75), (-0.5, 0.55), (0.5, 0.55))):
            ball(body, er * (1.0 if k < 2 else 0.7), (fx * tx, -ty * 0.82, fz * tz), m=c('eye'), name=f'eye{k}')
        if P['palps']:
            pl = P['palps'] * L
            for sx in (-1, 1):
                p0 = V(sx * tx * 0.3, -ty * 0.9, -tz * 0.2)
                p1 = p0 + V(sx * pl * 0.3, -pl * 0.5, pl * 0.2)
                p2 = p1 + V(0, -pl * 0.3, -pl * 0.35)
                cone_to(body, p0, p1, lr * 1.0, lr * 0.85, m=c('leg'), seg=6, name=f'palpA{sx}')
                cone_to(body, p1, p2, lr * 0.85, lr * 0.7, m=c('leg'), seg=6, name=f'palpB{sx}')
                cone_to(body, V(sx * tx * 0.15, -ty * 0.9, -tz * 0.1), V(sx * tx * 0.12, -ty * 1.05, -tz * 0.55), lr * 1.1, lr * 0.3, m=c('fang', 'leg'), seg=6, name=f'chel{sx}')
        rig.named['beak_tip'] = empty('mouth_tip', body, (0, -ty, 0))
    # Scorpion claws and tail.
    if P['scorp']:
        cu, cf, ch, cr, tn, tl, tr = P['scorp']
        cu, cf, ch, cr, tl, tr = cu * L, cf * L, ch * L, cr * L, tl * L, tr * L
        for side, sx in (('L', 1), ('R', -1)):
            a = j('cl' + side, body, (sx * tx * 0.5, -ty * 0.85, 0))
            limb(a, cu, lr * 1.3, lr * 1.2, c('claw', 'leg'), 'clarm' + side)
            b = j('cf' + side, a, (0, 0, -cu))
            ball(b, lr * 1.2, (0, 0, 0), m=c('claw', 'leg'), name='clelbow' + side)
            limb(b, cf, lr * 1.2, lr * 1.5, c('claw', 'leg'), 'clfore' + side)
            h = j('ch' + side, b, (0, 0, -cf))
            ball(h, 1.0, (0, 0, -ch * 0.35), scale=(cr * 0.75, cr * 0.6, ch * 0.5), m=c('claw', 'leg'), name='palm' + side)
            cone_to(h, V(-sx * cr * 0.18, 0, -ch * 0.7), V(-sx * cr * 0.1, 0, -ch * 1.3), cr * 0.3, cr * 0.05, m=c('claw', 'leg'), seg=8, name='finger' + side)
            d = j('dac' + side, h, (sx * cr * 0.28, 0, -ch * 0.65))
            cone_to(d, V(0, 0, 0), V(-sx * cr * 0.05, 0, -ch * 0.6), cr * 0.25, cr * 0.05, m=c('claw', 'leg'), seg=8, name='dactyl' + side)
            rig.lengths['cl' + side] = cu
            rig.lengths['cf' + side] = cf
        parent = ab
        sl = tl / tn
        for k in range(tn):
            tj = j(f'tail{k}', parent, ((0, ay * 1.85, 0) if k == 0 else (0, 0, -sl)), ((90, 0, 0) if k == 0 else (0, 0, 0)))
            limb(tj, sl, tr * (1 - 0.12 * k), tr * (1 - 0.12 * (k + 1)), c('tail', 'abdomen', 'body'), f'tseg{k}')
            ball(tj, tr * (1 - 0.12 * k), (0, 0, 0), m=c('tail', 'abdomen', 'body'), name=f'tknot{k}')
            parent = tj
        st = j('stinger', parent, (0, 0, -sl))
        ball(st, tr * 0.9, (0, 0, -tr * 0.6), scale=(1, 1, 1.4), m=c('tail', 'abdomen', 'body'), name='vesicle')
        cone_to(st, V(0, 0, -tr * 1.5), V(0, tr * 1.8, -tr * 2.6), tr * 0.35, tr * 0.05, m=c('sting', 'leg'), seg=6, name='aculeus')
        rig.lengths['tailn'] = tn
    # Wings.
    w = P['wings']
    if w:
        kind = w[0]
        for side, sx in (('L', 1), ('R', -1)):
            if kind == 'elytra':
                e = j('w' + side, body, (sx * tx * 0.08, ty * 0.75, tz * 0.55))
                ball(e, 1.0, (sx * ax * 0.5, ay * 0.95, -tz * 0.25), scale=(ax * 0.55, ay * 1.02, az * 0.92), m=c('elytra', 'abdomen', 'body'), name='elytron' + side)
                for k, (fx, fy, fr) in enumerate(P['pattern_wing']):
                    ball(e, ax * fr, (sx * ax * (0.5 + fx * 0.5), ay * (0.95 + fy), az * 0.62 * math.sqrt(max(0.1, 1 - fx * fx - fy * fy)) - tz * 0.2),
                         scale=(1, 1, 0.3), m=c('spot'), name=f'espot{side}{k}')
                hw = j('hw' + side, body, (sx * tx * 0.5, ty * 0.2, tz * 0.5))
                hwm = empty('hind' + side, hw)
                shape(hwm, [(0, -ay * 0.2), (ax * 3.2, ay * 0.1), (ax * 3.0, ay * 0.6), (0, ay * 0.5)], lr * 0.25, (0, 0, 0), m=c('wing'), name='hwing' + side, mirror=sx < 0)
                rig.parts['hind' + side] = hwm
            else:
                fl, fw, hl2, hw2 = (x * L for x in w[1:5])
                wj = j('w' + side, body, (sx * tx * 0.55, -ty * 0.2, tz * 0.6))
                if kind == 'butterfly':
                    fore = [(0, -fw * 0.15), (fl * 0.55, -fw * 0.55), (fl, -fw * 0.65), (fl * 0.95, -fw * 0.05), (fl * 0.5, fw * 0.25), (0, fw * 0.2)]
                    hind = [(0, fw * 0.1), (hl2 * 0.65, fw * 0.1), (hl2, hw2 * 0.6), (hl2 * 0.6, hw2), (hl2 * 0.15, hw2 * 0.9), (0, hw2 * 0.4)]
                elif kind == 'dragon':
                    fore = [(0, -fw * 0.3), (fl * 0.5, -fw * 0.55), (fl, -fw * 0.35), (fl * 0.98, fw * 0.1), (fl * 0.5, fw * 0.3), (0, fw * 0.25)]
                    hind = [(0, fw * 0.4), (hl2 * 0.5, fw * 0.35), (hl2, fw * 0.6), (hl2 * 0.95, fw * 0.6 + hw2 * 0.9), (hl2 * 0.4, hw2 * 1.4), (0, hw2 * 1.2)]
                else:
                    fore = [(0, -fw * 0.2), (fl * 0.6, -fw * 0.45), (fl, -fw * 0.2), (fl * 0.9, fw * 0.3), (fl * 0.3, fw * 0.45), (0, fw * 0.3)]
                    hind = [(0, fw * 0.3), (hl2 * 0.6, fw * 0.35), (hl2, fw * 0.5), (hl2 * 0.8, fw * 0.5 + hw2 * 0.6), (0, fw * 0.4 + hw2 * 0.3)]
                shape(wj, fore, lr * 0.3, (0, 0, lr * 0.15), m=c('wing'), name='fore' + side, mirror=sx < 0)
                if hl2:
                    shape(wj, hind, lr * 0.3, (0, 0, -lr * 0.15), m=c('hindwing', 'wing'), name='hindw' + side, mirror=sx < 0)
                for k, (fx, fy, fr, key) in enumerate(P['pattern_wing']):
                    ball(wj, fl * fr, (sx * fl * fx, fw * fy, lr * 0.35), scale=(1, 1, 0.2), m=c(key), name=f'wspot{side}{k}')
                    ball(wj, fl * fr, (sx * fl * fx, fw * fy, -lr * 0.35), scale=(1, 1, 0.2), m=c(key), name=f'wspotb{side}{k}')
    # Legs.
    legs = P['legs']
    for k, (fy, up, lo, ang) in enumerate(legs):
        for side, sx in (('L', 1), ('R', -1)):
            n = f'{k}{side}'
            up_, lo_ = up * L, lo * L
            jump = P['hind_jump'] and k == len(legs) - 1
            rap = P['raptor'] and k == 0
            r_ = lr * (1.8 if jump else 1.4 if rap else 1.0)
            a = j('lu' + n, body, (sx * tx * 0.7, fy * ty, -tz * 0.35))
            ball(a, r_ * 1.1, (0, 0, 0), m=c('leg'), name='coxa' + n)
            limb(a, up_, r_ * (1.6 if jump else 1.0), r_ * 0.85, c('femur', 'leg'), 'femur' + n)
            b = j('ll' + n, a, (0, 0, -up_))
            ball(b, r_ * 0.9, (0, 0, 0), m=c('leg'), name='knee' + n)
            limb(b, lo_, r_ * 0.8, r_ * 0.45, c('leg'), 'tibia' + n)
            if rap:
                for q in range(3):
                    cone_to(b, V(0, 0, -lo_ * (0.25 + q * 0.25)), V(0, -r_ * 2.2, -lo_ * (0.25 + q * 0.25) + r_), r_ * 0.4, r_ * 0.05, m=c('leg'), seg=5, name=f'rspine{n}{q}')
            if P['fuzz']:
                for q in range(P['fuzz']):
                    t = (q + 0.5) / P['fuzz']
                    cone_to(b, V(0, 0, -lo_ * t), V(sx * r_ * 2.0, r_ * 0.5, -lo_ * t - r_ * 1.2), r_ * 0.25, r_ * 0.05, m=c('hair', 'leg'), seg=4, name=f'hair{n}{q}')
            if c.has('legband'):
                ball(b, r_ * 0.95, (0, 0, -lo_ * 0.05), scale=(1, 1, 2.0), m=c('legband'), name='band' + n)
            if P['leaf']:
                oval(a, 1.0, (0, 0, -up_ * 0.5), scale=(up_ * 0.25, up_ * 0.12, up_ * 0.45), m=c('abdomen', 'body'), name='leafleg' + n)
            rig.lengths['lu' + n] = up_
            rig.lengths['ll' + n] = lo_
    # A fur coat (bumblebees, tarantulas, moths): little tufts over body parts.
    if P.get('coat'):
        rnd = random.Random(21)
        for k in range(P['coat']):
            on = ab if k % 2 else body
            sx_, sy_, sz_, cy = (ax, ay, az, ay) if on is ab else (tx, ty, tz, 0.0)
            a, b = rnd.uniform(0, math.tau), math.acos(rnd.uniform(-0.3, 1))
            d = V(math.sin(b) * math.cos(a), math.sin(b) * math.sin(a), math.cos(b))
            p0 = V(d.x * sx_, cy + d.y * sy_, d.z * sz_)
            ball(on, lr * 1.5, tuple(p0), m=c('abdomen' if on is ab else 'thorax', 'body'), name=f'tuft{k}')


def bug_frames(rig, P):
    L = P['_len']
    lr = P['leg_r'] * L
    legs = P['legs']
    n = len(legs)
    fly = P['moves'] == 'fly'
    pose_rig(rig, {})
    homes = {}
    for k, (fy, up, lo, ang) in enumerate(legs):
        for side, sx in (('L', 1), ('R', -1)):
            a = wpos(rig, f'lu{k}{side}')
            reach = (up + lo) * L * 0.62 * P['splay']
            homes[f'{k}{side}'] = V(a.x + sx * reach * math.cos(R(ang)), a.y - reach * math.sin(R(ang)), lr * 0.3)
    jump = P['hind_jump']
    rap = P['raptor']

    def feet(phase=None, amp=0.0, lift=0.0, spread=1.0, z=0.0, skip=()):
        out = {}
        for key, h in homes.items():
            k, side = int(key[:-1]), key[-1]
            if (rap and k == 0) or k in skip:
                continue
            sx = 1 if side == 'L' else -1
            t = V(h.x * spread, h.y, h.z + z)
            if phase is not None and not (jump and k == n - 1):
                tri = (k % 2 == 0) == (side == 'L')
                ph = phase + (0 if tri else math.pi)
                t.y += amp * math.sin(ph)
                t.z += max(0.0, math.cos(ph)) * lift
            out[key] = ('lu' + key, 'll' + key, None, tuple(t), (sx * 0.4, 0, 1.0))
        return {'feet': out}

    def raptor(open_=0.0):
        if not rap:
            return {}
        return sym({'lu0L': (-110 + open_ * 0.6, -25, 0), 'll0L': (150 - open_, 0, 0)})

    def wings(a, b=0.0):
        if not P['wings']:
            return {}
        if P['wings'][0] == 'elytra':
            return sym({'wL': (0, -a, -b), 'hwL': (0, -a * 1.2, -b * 0.5)})
        return sym({'wL': (0, -a, -b)})

    def tucked(curl=0.0):
        d = {}
        for k, (fy, up, lo, ang) in enumerate(legs):
            d.update(sym({f'lu{k}L': (ang * 0.5 - 10, 60 - curl * 0.3, 0), f'll{k}L': (-40 - curl, 0, 0)}))
        return d

    def tail(curl=0.0, strike=0.0):
        if not P['scorp']:
            return {}
        tn = P['scorp'][4]
        d = {f'tail{k}': ((52 + curl) if k else 25 - strike, 0, 0) for k in range(tn)}
        d['stinger'] = (30 - strike * 0.3, 0, 0)
        return d

    def claws(up=0.0, out=0.0, open_=10.0):
        if not P['scorp']:
            return {}
        d = {}
        for side, sx in (('L', 1), ('R', -1)):
            d['cl' + side] = (-75 - up, -sx * (55 + out), 0)
            d['cf' + side] = (-80 + up * 0.3, sx * 40, 0)
            d['ch' + side] = (-10, sx * 25, 0)
            d['dac' + side] = (0, -sx * open_, 0)
        return d
    F = {}
    shows = ()
    if P['wings'] and P['wings'][0] == 'elytra':
        shows = ()
    if fly:
        hover = (sum(l[1] + l[2] for l in legs) / n) * L * 0.9
        amp, phase_lag = P['wing_flap']
        F['idle'] = padd(tucked(), wings(amp * 0.15, -20 if P['wings'][0] != 'butterfly' else 0), {'@body': (0, 0, hover)})
        for k, a in enumerate((1.0, 0.35, -0.6, 0.2)):
            F[f'walk{k}'] = padd(tucked(), wings(amp * a), {'@body': (0, 0, hover + lr * 4 * (a - 0.2)), 'abdomen': (6 * a, 0, 0)})
        F['attack0'] = padd(tucked(-20), wings(amp * 0.9), {'@body': (0, 0, hover * 1.1), 'body': (-25, 0, 0), 'abdomen': (-30, 0, 0)})
        F['attack1'] = padd(tucked(-30), wings(-amp * 0.5), {'@body': (0, 0, hover * 0.8), 'body': (15, 0, 0), 'abdomen': (35, 0, 0)})
        F['pain'] = padd(tucked(30), wings(amp * 1.1, 10), {'@body': (0, 0, hover), 'body': (-20, 0, 25), 'abdomen': (-15, 0, 0)})
        F['death0'] = padd(tucked(40), wings(amp * 0.8, 15), {'@body': (0, 0, hover * 0.5), 'root': (25, 30, 0)})
        F['death1'] = padd(tucked(60), wings(amp * 0.3), {'root': (0, 110, 55)})
        for k in ('death2', 'death3', 'death4'):
            F[k] = padd(tucked(70), wings(-amp * 0.1 if P['wings'][0] == 'butterfly' else 0), {'root': (0, 180, 75), 'show': ('pool',) if k != 'death2' else ()})
        return F
    F['idle'] = padd(feet(), raptor(), tail(), claws(), wings(0), {'show': shows})
    S = L * P.get('stride', 0.12)
    for k in range(4):
        ph = k * math.pi / 2
        F[f'walk{k}'] = padd(feet(ph, S, lr * 3), raptor(5 * math.sin(ph)), tail(4 * math.sin(ph)), claws(5 * math.sin(ph)), wings(0),
                             {'@body': (0, 0, lr * 0.6 * abs(math.cos(ph))), 'abdomen': (2 * math.sin(ph), 0, 2 * math.cos(ph))})
    if P['scorp']:
        F['attack0'] = padd(feet(spread=1.05), tail(-25, 0), claws(40, 25, 40), {'body': (-6, 0, 0)})
        F['attack1'] = padd(feet(spread=1.05), tail(-15, -60), claws(20, -15, 0), {'body': (8, 0, 0)})
    elif rap:
        F['attack0'] = padd(feet(), raptor(90), {'body': (-14, 0, 0), 'head': (-10, 0, 0)})
        F['attack1'] = padd(feet(), sym({'lu0L': (-30, -15, 0), 'll0L': (40, 0, 0)}), {'body': (6, 0, 0)})
    elif P['arach']:
        up_front = sym({'lu0L': (-50, -10, 0), 'll0L': (50, 0, 0), 'lu1L': (-30, -5, 0), 'll1L': (30, 0, 0)})
        F['attack0'] = padd(feet(skip=(0, 1)), up_front, {'body': (-22, 0, 0)})
        F['attack1'] = padd(feet(skip=(0,)), sym({'lu0L': (-20, -20, 0), 'll0L': (20, 0, 0)}), {'body': (10, 0, 0)})
    else:
        F['attack0'] = padd(feet(), wings(8), {'body': (-10, 0, 0), 'head': (-12, 0, 0), **sym({'mandL': (0, 0, -25)})})
        F['attack1'] = padd(feet({}, 0, 0) if False else feet(), wings(4), {'body': (6, 0, 0), 'head': (8, 0, 0), **sym({'mandL': (0, 0, 15)})})
    F['pain'] = padd(feet(spread=1.08, z=lr * 2), raptor(40), tail(-30), claws(40, 30, 30), wings(15), {'body': (-12, 0, 6)})
    F['death0'] = padd(feet(spread=1.15, z=lr * 3), raptor(60), tail(-40), claws(50, 40, 40), wings(20), {'body': (-16, 0, 10)})
    F['death1'] = padd(tucked(40), raptor(20), tail(-20), claws(20, 20, 20), {'root': (0, 110, 55)})
    for k in ('death2', 'death3', 'death4'):
        F[k] = padd(tucked(70), raptor(10), tail(-10), claws(10, 10, 10), {'root': (0, 180, 75), 'show': ('pool',) if k != 'death2' else ()})
    return F


# ===================================================================== swarms
# Insects too small to see alone, as one creature: a cloud of them (bees, flies, mosquitoes,
# fireflies, locusts, krill) or a crowd on the ground (ants, termites). Each frame shuffles
# them a little; attacking, the cloud bunches up and lunges; dying, they drop to the ground.

SWARM = dict(count=26, radius=0.5, flat=0.65, unit='bee', unit_size=0.07, ground=False, seed=1)


def swarm_unit(rig, P, c, j, i):
    """One insect, about unit_size long, facing -Y, on joint j."""
    u = P['unit_size']
    kind = P['unit']
    rnd = random.Random(P['seed'] * 1000 + i)
    if kind in ('ant', 'termite'):
        ball(j, u * 0.16, (0, -u * 0.38, u * 0.14), m=c('head', 'body'), name=f'h{i}')
        ball(j, u * 0.12, (0, -u * 0.12, u * 0.14), scale=(1, 1.3, 1), m=c('body'), name=f't{i}')
        ball(j, u * 0.22, (0, u * 0.25, u * 0.16), scale=(1, 1.35, 1), m=c('abdomen', 'body'), name=f'a{i}')
        for k in range(3):
            for sx in (-1, 1):
                a = V(sx * u * 0.05, -u * 0.12 + (k - 1) * u * 0.08, u * 0.14)
                b = a + V(sx * u * 0.3, (k - 1) * u * 0.2, -u * 0.14)
                cone_to(j, a, b, u * 0.025, u * 0.015, m=c('leg', 'body'), seg=4, name=f'l{i}{k}{sx}')
        if kind == 'ant':
            for sx in (-1, 1):
                cone_to(j, V(sx * u * 0.05, -u * 0.48, u * 0.2), V(sx * u * 0.2, -u * 0.7, u * 0.3), u * 0.02, u * 0.012, m=c('leg', 'body'), seg=4, name=f'an{i}{sx}')
        return
    if kind == 'krill':
        cone_to(j, V(0, -u * 0.45, 0), V(0, u * 0.45, -u * 0.05), u * 0.12, u * 0.04, m=c('body'), seg=6, name=f'k{i}')
        ball(j, u * 0.05, (u * 0.08, -u * 0.38, u * 0.05), m=c('eye'), name=f'e{i}')
        for k in range(4):
            cone_to(j, V(0, -u * 0.2 + k * u * 0.12, -u * 0.08), V(0, -u * 0.25 + k * u * 0.12, -u * 0.25), u * 0.02, u * 0.01, m=c('leg', 'body'), seg=4, name=f'kl{i}{k}')
        cone_to(j, V(0, -u * 0.45, 0), V(0, -u * 1.0, u * 0.1), u * 0.01, u * 0.005, m=c('leg', 'body'), seg=4, name=f'ka{i}')
        return
    lens = {'bee': (0.5, 0.17), 'fly': (0.45, 0.16), 'mosquito': (0.6, 0.07), 'firefly': (0.5, 0.13), 'locust': (0.9, 0.12)}[kind]
    ln, r = lens[0] * u, lens[1] * u
    ball(j, r * 1.15, (0, -ln * 0.4, 0), m=c('head', 'body'), name=f'h{i}')
    ball(j, r * 1.2, (0, -ln * 0.1, 0), scale=(1, 1.1, 1), m=c('thorax', 'body'), name=f't{i}')
    ball(j, r, (0, ln * 0.3, 0), scale=(1, ln / r * 0.45, 1), m=c('abdomen', 'body'), name=f'a{i}')
    if kind == 'bee':
        ball(j, r * 1.02, (0, ln * 0.32, 0), scale=(1, 0.35, 1), m=c('stripe'), name=f's{i}')
    if kind == 'fly':
        for sx in (-1, 1):
            ball(j, r * 0.7, (sx * r * 0.7, -ln * 0.45, r * 0.2), m=c('eye'), name=f'e{i}{sx}')
    if kind == 'firefly':
        ball(j, r * 1.05, (0, ln * 0.55, -r * 0.1), scale=(1, 1.2, 1), m=c('glow'), name=f'g{i}')
    if kind == 'mosquito':
        for k in range(3):
            for sx in (-1, 1):
                a = V(sx * r * 0.5, -ln * 0.1 + (k - 1) * r, 0)
                cone_to(j, a, a + V(sx * ln * 0.45, (k - 1) * ln * 0.3, -ln * 0.55), u * 0.012, u * 0.008, m=c('leg', 'body'), seg=4, name=f'l{i}{k}{sx}')
        cone_to(j, V(0, -ln * 0.5, 0), V(0, -ln * 0.95, -ln * 0.2), u * 0.012, u * 0.006, m=c('leg', 'body'), seg=4, name=f'p{i}')
    wl = ln * (1.0 if kind == 'locust' else 0.7)
    for sx in (-1, 1):
        wj = rig.joint(f'w{i}' + ('L' if sx > 0 else 'R'), j, (sx * r * 0.6, -ln * 0.1, r * 0.8))
        oval(wj, 1.0, (sx * wl * 0.45, wl * 0.15, 0), scale=(wl * 0.5, wl * 0.22, u * 0.01), rot=(0, 0, sx * 20), m=c('wing'), name=f'wing{i}{sx}')


def swarm_build(rig, P, c):
    j = rig.joint
    R_ = P['radius']
    P['_len'] = R_ * 2
    rnd = random.Random(P['seed'])
    body = j('body', rig.root, (0, 0, 0 if P['ground'] else R_ * P['flat']))
    homes = []
    for i in range(P['count']):
        if P['ground']:
            a, d = rnd.uniform(0, math.tau), math.sqrt(rnd.uniform(0, 1))
            p = V(math.cos(a) * d * R_, math.sin(a) * d * R_ * 1.3, 0)
            yaw = rnd.uniform(-40, 40) + (180 if rnd.random() < 0.15 else 0)
        else:
            while True:
                p = V(rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))
                if p.length <= 1:
                    break
            p = V(p.x * R_, p.y * R_, p.z * R_ * P['flat'])
            yaw = rnd.uniform(-60, 60)
        uj = j(f'u{i}', body, tuple(p), (0, 0, yaw))
        swarm_unit(rig, P, c, uj, i)
        homes.append((p, yaw))
    P['_homes'] = homes
    rig.named['beak_tip'] = empty('mouth_tip', body, (0, -R_, 0))


def swarm_frames(rig, P):
    R_ = P['radius']
    u = P['unit_size']
    homes = P['_homes']
    ground = P['ground']

    def pose(seed, jit=0.22, scale=1.0, shift=(0, 0, 0), stretch=1.0, fall=0.0, spread=1.0, flip=False, hide=0.0, march=0.0):
        rnd = random.Random(seed)
        d = {}
        for i, (p, yaw) in enumerate(homes):
            if ground:
                q = V(p.x * spread, p.y * spread, 0)
                h = R(yaw)
                q += V(-math.sin(h), -math.cos(h), 0) * march * u * rnd.uniform(0.5, 1.0) + V(rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0) * jit * u
                d['@u' + str(i)] = tuple(q - p)
                d['u' + str(i)] = (0, 180 if flip else 0, rnd.uniform(-15, 15))
                continue
            q = V(p.x * scale * spread, p.y * scale * stretch, p.z * scale) + V(*shift)
            q += V(rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)) * jit * R_
            if fall:
                floor = -R_ * P['flat'] + u * 0.2
                q.z = q.z + (floor - q.z) * fall
                q.x *= 1 + fall * 0.6
                q.y *= 1 + fall * 0.6
            d['@u' + str(i)] = tuple(q - p)
            d['u' + str(i)] = (rnd.uniform(-20, 20) * (1 - fall) + (0 if not flip else 180), 0, rnd.uniform(-50, 50))
            fl = rnd.uniform(-50, 60) * (1 - fall)
            d.update(sym({f'w{i}L': (0, -fl, 0)}))
        return d
    F = {}
    if ground:
        F['idle'] = pose(1, jit=0.6)
        for k in range(4):
            F[f'walk{k}'] = pose(10 + k, jit=0.5, march=0.6 + 0.4 * k)
        F['attack0'] = pose(20, jit=0.3, spread=0.8, march=0.8)
        F['attack1'] = pose(21, jit=0.3, spread=0.75, march=1.6)
        F['pain'] = pose(22, jit=1.0, spread=1.2)
        for k, sp in enumerate((1.25, 1.35, 1.45, 1.5, 1.5)):
            F[f'death{k}'] = pose(30 + k, jit=0.8, spread=sp, flip=k >= 1)
        return F
    F['idle'] = pose(1)
    for k in range(4):
        F[f'walk{k}'] = pose(10 + k, stretch=1.15)
    F['attack0'] = pose(20, jit=0.15, scale=0.7, shift=(0, -R_ * 0.2, 0))
    F['attack1'] = pose(21, jit=0.15, scale=0.75, stretch=1.5, shift=(0, -R_ * 0.7, 0))
    F['pain'] = pose(22, jit=0.35, scale=1.25)
    F['death0'] = pose(30, jit=0.3, scale=1.2, fall=0.35)
    F['death1'] = pose(31, jit=0.25, scale=1.2, fall=0.75)
    for k in ('death2', 'death3', 'death4'):
        F[k] = pose(32, jit=0.2, scale=1.2, fall=1.0, flip=True)
    return F


# ===================================================================== seahorse
SEAHORSE = dict(length=1.0)


def seahorse_build(rig, P, c):
    j = rig.joint
    L = P['length']
    P['_len'] = L
    body = j('body', rig.root, (0, 0, L * 0.55))
    # Trunk: a bent column of rings, belly forward (-Y).
    pts = [V(0, 0.02, 0.32), V(0, -0.03, 0.22), V(0, -0.06, 0.1), V(0, -0.06, -0.02), V(0, -0.03, -0.13), V(0, 0.01, -0.22)]
    rads = [0.05, 0.075, 0.09, 0.09, 0.075, 0.055]
    for k, (pp, rr) in enumerate(zip(pts, rads)):
        ball(body, rr * L, tuple(pp * L), scale=(0.75, 1.0, 1.1), m=c('body'), name=f'trunk{k}')
        ball(body, rr * L * 1.02, tuple(pp * L), scale=(0.76, 1.0, 0.25), m=c('ring', 'body'), name=f'ring{k}')
    ball(body, 0.08 * L, (0, -0.1 * L, 0.04 * L), scale=(0.7, 0.6, 1.4), m=c('belly', 'body'), name='belly')
    # Tail: curls forward under the body.
    tail = j('tail0', body, (0, 0.01 * L, -0.25 * L))
    parent = tail
    n = 9
    for k in range(n):
        if k:
            parent = j(f'tail{k}', parent, (0, 0, -0.06 * L), (0, 0, 0))
        r = 0.045 * L * (1 - k / n * 0.8)
        limb(parent, 0.06 * L, r, r * 0.9, c('body'), f'tseg{k}')
        ball(parent, r * 1.05, (0, 0, 0), scale=(0.8, 1, 0.35), m=c('ring', 'body'), name=f'tring{k}')
    # Head on a neck, snout tube, crown.
    head = j('head', body, (0, 0.0, 0.36 * L), (0, 0, 0))
    ball(head, 0.065 * L, (0, -0.03 * L, 0.03 * L), scale=(0.8, 1.1, 0.9), m=c('body'), name='skull')
    cone_to(head, V(0, -0.07 * L, 0.02 * L), V(0, -0.22 * L, -0.02 * L), 0.032 * L, 0.022 * L, m=c('body'), seg=10, name='snout')
    ball(head, 0.024 * L, (0, -0.22 * L, -0.02 * L), m=c('body'), name='snout_tip')
    for k in range(4):
        cone_to(head, V(0, 0.01 * L, 0.08 * L), V((k - 1.5) * 0.015 * L, 0.02 * L, 0.13 * L), 0.012 * L, 0.004 * L, m=c('crown', 'body'), seg=5, name=f'crown{k}')
    for sx in (-1, 1):
        ball(head, 0.022 * L, (sx * 0.045 * L, -0.06 * L, 0.04 * L), m=c('eye'), name=f'eye{sx}')
    fin = j('fin', body, (0, 0.06 * L, 0.0))
    prism(fin, [(0, 0.08 * L), (0.07 * L, 0.04 * L), (0.07 * L, -0.06 * L), (0, -0.08 * L)], 0.006 * L, (0, 0, 0), m=c('fin', 'body'), bev=0.0, name='dorsal')
    rig.named['beak_tip'] = empty('mouth_tip', head, (0, -0.22 * L, 0))


def seahorse_frames(rig, P):
    def pose(curl, head=0.0, fin=0.0, lean=0.0, root=(0, 0, 0), z=0.0, show=()):
        d = {f'tail{k}': (-curl * (1 + k * 0.08), 0, 0) for k in range(1, 9)}
        d.update({'tail0': (-curl * 0.3, 0, 0), 'head': (head, 0, 0), 'fin': (0, fin, 0), 'body': (lean, 0, 0), 'root': root, '@body': (0, 0, z), 'show': show})
        return d
    L = P['_len']
    F = {'idle': pose(34, -8)}
    for k in range(4):
        F[f'walk{k}'] = pose(30 + 6 * math.sin(k * math.pi / 2), -6, fin=35 * (1 if k % 2 else -1), lean=-10, z=0.02 * L * math.sin(k * math.pi / 2))
    F['attack0'] = pose(36, 10, lean=-6)
    F['attack1'] = pose(36, -22, lean=-16)
    F['pain'] = pose(18, 15, fin=20, lean=12)
    F['death0'] = pose(12, 20, lean=20, root=(0, 20, 0))
    F['death1'] = pose(8, 25, root=(0, 70, 20))
    for k in ('death2', 'death3', 'death4'):
        F[k] = pose(6, 25, root=(0, 90, 35))
    return F


# ===================================================================== anemones, corals, shellfish, sea stars, urchins
# Things that stay put (or creep): an anemone's tentacles sway and close on prey; a clam
# gapes and snaps shut; a sea star creeps on its arms; an urchin's spines rock.

SESSILE = dict(length=1.0, kind='anemone')


def sessile_build(rig, P, c):
    j = rig.joint
    L = P['length']
    P['_len'] = L
    kind = P['kind']
    body = j('body', rig.root, (0, 0, 0))
    rnd = random.Random(4)
    if kind == 'anemone':
        h, r = 0.35 * L, 0.16 * L
        cyl(body, r * 1.25, 0.04 * L, (0, 0, 0.02 * L), m=c('foot', 'body'), r2=r, seg=20, name='disc', axis='Z')
        cyl(body, r * 0.9, h, (0, 0, h / 2), m=c('body'), r2=r * 1.1, seg=20, name='column', axis='Z')
        top = j('top', body, (0, 0, h))
        cyl(top, r * 1.2, 0.03 * L, (0, 0, 0), m=c('oral', 'body'), seg=20, name='oral', axis='Z')
        ball(top, r * 0.25, (0, 0, 0.01 * L), scale=(1, 1, 0.4), m=c('mouth'), name='mouth')
        n = 22
        for t in range(n):
            ring = 0 if t < 12 else 1
            a = (t / 12 if ring == 0 else (t - 12) / 10 + 0.05) * math.tau
            rr = r * (1.05 if ring == 0 else 0.7)
            parent = j(f'tent{t}_0', top, (math.cos(a) * rr, math.sin(a) * rr, 0.01 * L), (0, 0, 0))
            for k in range(3):
                if k:
                    parent = j(f'tent{t}_{k}', parent, (0, 0, 0.07 * L))
                cyl(parent, 0.018 * L * (1 - k * 0.22), 0.075 * L, (0, 0, 0.0375 * L), m=c('tentacle', 'body'), r2=0.014 * L * (1 - k * 0.25), seg=8, name=f'ts{t}{k}', axis='Z')
            ball(parent, 0.016 * L, (0, 0, 0.075 * L), m=c('tip', 'tentacle', 'body'), name=f'tip{t}')
        P['_tents'] = (n, 3)
        rig.named['beak_tip'] = empty('mouth_tip', top, (0, 0, 0))
        return
    if kind == 'coral':
        def branch(parent, depth, length, rad, name):
            cyl(parent, rad, length, (0, 0, length / 2), m=c('body'), r2=rad * 0.7, seg=8, name=name + 'c', axis='Z')
            ball(parent, rad * 0.75, (0, 0, length), m=c('tip', 'body'), name=name + 't')
            for q in range(6):
                ball(parent, rad * 0.25, (math.cos(q * 2.1) * rad * 0.8, math.sin(q * 2.1) * rad * 0.8, length * (q + 0.5) / 6), m=c('polyp', 'tip'), name=f'{name}p{q}')
            if depth == 0:
                return
            for b in range(2 if depth < 2 else 3):
                a = rnd.uniform(0, math.tau)
                bj = j(f'{name}_{b}', parent, (0, 0, length * rnd.uniform(0.75, 0.95)), (math.cos(a) * rnd.uniform(22, 40), math.sin(a) * rnd.uniform(22, 40), 0))
                branch(bj, depth - 1, length * 0.72, rad * 0.75, f'{name}_{b}')
        ball(body, 0.18 * L, (0, 0, 0.0), scale=(1.4, 1.2, 0.45), m=c('base', 'body'), name='rock')
        for b in range(4):
            a = b / 4 * math.tau + 0.4
            bj = j(f'br{b}', body, (math.cos(a) * 0.08 * L, math.sin(a) * 0.08 * L, 0.04 * L), (math.sin(a) * 20, -math.cos(a) * 20, 0))
            branch(bj, 2, 0.22 * L, 0.035 * L, f'br{b}')
        rig.named['beak_tip'] = empty('mouth_tip', body, (0, 0, 0.3 * L))
        return
    if kind in ('clam', 'oyster', 'mussel'):
        sw, sl, sh = {'clam': (0.34, 0.26, 0.09), 'oyster': (0.32, 0.4, 0.07), 'mussel': (0.16, 0.42, 0.08)}[kind]
        sw, sl, sh = sw * L, sl * L, sh * L
        hinge_y = sl * 0.95
        low = j('lower', body, (0, hinge_y, sh))
        up = j('upper', body, (0, hinge_y, sh))
        for jj, sgn, nm in ((low, -1, 'lowshell'), (up, 1, 'upshell')):
            ball(jj, 1.0, (0, -hinge_y, sgn * sh * 0.3), scale=(sw, sl, sh), m=c('shell'), name=nm)
            ball(jj, 1.0, (0, -hinge_y, sgn * sh * 0.25), scale=(sw * 0.94, sl * 0.94, sh * 0.85), m=c('inside', 'shell'), name=nm + '_in')
            if kind == 'clam':
                for k in range(7):
                    ball(jj, 1.0, (0, -hinge_y, sgn * sh * 0.3), scale=(sw * (1.0 - k * 0.11) + 0.004 * L, sl * (1.0 - k * 0.11) + 0.004 * L, sh * (0.45 - k * 0.04)),
                         m=c('ring', 'shell') if k % 2 else c('shell'), name=f'{nm}r{k}')
            if kind == 'oyster':
                for k in range(14):
                    a, d = rnd.uniform(0, math.tau), rnd.uniform(0.2, 0.9)
                    ball(jj, 0.05 * L, (math.cos(a) * d * sw, -hinge_y + math.sin(a) * d * sl, sgn * sh * 0.95), scale=(1.4, 1.0, 0.35), m=c('ring', 'shell'), name=f'{nm}k{k}')
            if kind == 'mussel':
                for k in range(4):
                    ball(jj, 1.0, (0, -hinge_y + sl * 0.05 * k, sgn * sh * 0.32), scale=(sw * (1 - k * 0.2), sl * (1 - k * 0.18), sh * 0.4), m=c('ring', 'shell') if k % 2 else c('shell'), name=f'{nm}r{k}')
        ball(body, 1.0, (0, 0, sh), scale=(sw * 0.82, sl * 0.82, sh * 0.6), m=c('flesh'), name='mantle')
        if kind == 'oyster':
            ball(low, 0.06 * L, (0, -hinge_y * 0.85, sh * 0.15), m=c('pearl'), name='pearl')
        if kind == 'clam':
            for k in range(14):
                a = k / 13 * math.pi
                ball(body, 0.03 * L, (math.cos(a) * sw * 0.92, -math.sin(a) * sl * 0.92, sh), scale=(1, 1, 0.6), m=c('lip', 'flesh'), name=f'lip{k}')
        rig.named['beak_tip'] = empty('mouth_tip', body, (0, -sl, sh))
        return
    if kind == 'star':
        ball(body, 0.12 * L, (0, 0, 0.045 * L), scale=(1, 1, 0.45), m=c('body'), name='disc')
        for a in range(5):
            ang = a / 5 * math.tau
            parent = j(f'arm{a}_0', body, (math.sin(ang) * 0.08 * L, -math.cos(ang) * 0.08 * L, 0.045 * L), (0, 0, math.degrees(ang)))
            for k in range(4):
                if k:
                    parent = j(f'arm{a}_{k}', parent, (0, -0.09 * L, 0))
                r = 0.07 * L * (1 - k * 0.2)
                ball(parent, r, (0, -0.045 * L, 0), scale=(1.0, 1.0, 0.5), m=c('body'), name=f'as{a}{k}')
                for q in range(2):
                    ball(parent, r * 0.22, (0, -0.045 * L + (q - 0.5) * 0.04 * L, r * 0.42), m=c('bump', 'body'), name=f'bump{a}{k}{q}')
        rig.named['beak_tip'] = empty('mouth_tip', body, (0, -0.1 * L, 0))
        return
    if kind == 'urchin':
        rr = 0.2 * L
        ball(body, rr, (0, 0, rr * 0.8), scale=(1, 1, 0.8), m=c('body'), name='test')
        sp = j('spines', body, (0, 0, rr * 0.8))
        n = 90
        for k in range(n):
            z = 1 - (k + 0.5) / n * 1.6
            if z < -0.6:
                continue
            a = k * 2.39996
            d = V(math.sqrt(max(0, 1 - z * z)) * math.cos(a), math.sqrt(max(0, 1 - z * z)) * math.sin(a), z)
            p0 = V(d.x * rr, d.y * rr, d.z * rr * 0.8)
            cone_to(sp, p0, p0 + d * rr * 1.25, rr * 0.05, rr * 0.006, m=c('spine', 'body'), seg=5, name=f'sp{k}')
        rig.named['beak_tip'] = empty('mouth_tip', body, (0, -rr, rr * 0.5))
        return
    raise ValueError(kind)


def sessile_frames(rig, P):
    kind = P['kind']
    F = {}
    if kind == 'anemone':
        n, segs = P['_tents']

        def pose(spread, sway, phase, curl=0.0, squash=1.0, root=(0, 0, 0)):
            d = {'%body': (1.0, 1.0, squash), 'root': root, 'show': ()}
            for t in range(n):
                a = (t / 12 if t < 12 else (t - 12) / 10 + 0.05) * math.tau
                ox, oy = math.cos(a), math.sin(a)
                for k in range(segs):
                    out = (spread if k == 0 else curl) + sway * math.sin(phase + t * 0.8 + k)
                    d[f'tent{t}_{k}'] = (-oy * out, ox * out, 0)
            return d
        F['idle'] = pose(48, 8, 0.0, 8)
        for k in range(4):
            F[f'walk{k}'] = pose(48, 14, k * 1.5, 10)
        F['attack0'] = pose(30, 6, 0.5, -30)
        F['attack1'] = pose(10, 4, 1.0, -55)
        F['pain'] = pose(20, 10, 2.0, -40, 0.9)
        F['death0'] = pose(25, 6, 1.0, -45, 0.8)
        F['death1'] = pose(60, 4, 2.0, 40, 0.65)
        for k in ('death2', 'death3', 'death4'):
            F[k] = pose(80, 2, 3.0, 45, 0.5)
        return F
    if kind == 'coral':
        names = [jn for jn in rig.joints if jn.startswith('br')]

        def pose(sway, phase, droop=0.0, root=(0, 0, 0)):
            d = {'root': root, 'show': ()}
            for i, jn in enumerate(names):
                d[jn] = (sway * math.sin(phase + i * 0.9) + droop * (jn.count('_') + 1), sway * math.cos(phase + i * 1.3), 0)
            return d
        F['idle'] = pose(1.5, 0.0)
        for k in range(4):
            F[f'walk{k}'] = pose(2.5, k * 1.5)
        F['attack0'] = pose(3, 0.5)
        F['attack1'] = pose(3, 2.0)
        F['pain'] = pose(5, 1.0)
        F['death0'] = pose(4, 1.0, 6)
        F['death1'] = pose(4, 2.0, 14)
        for k in ('death2', 'death3', 'death4'):
            F[k] = pose(4, 3.0, 22)
        return F
    if kind in ('clam', 'oyster', 'mussel'):
        gs = {'mussel': 0.4, 'oyster': 0.8}.get(kind, 1.0)  # a long mussel shell only cracks open

        def gape(a, root=(0, 0, 0)):
            return {'upper': (-a * gs, 0, 0), 'root': root, 'show': ()}
        F['idle'] = gape(14)
        for k, a in enumerate((18, 22, 16, 10)):
            F[f'walk{k}'] = gape(a)
        F['attack0'] = gape(32)
        F['attack1'] = gape(0)
        F['pain'] = gape(4)
        F['death0'] = gape(26)
        F['death1'] = gape(45)
        for k in ('death2', 'death3', 'death4'):
            F[k] = gape(60)
        return F
    if kind == 'star':
        def pose(lift, phase, curl=0.0, root=(0, 0, 0)):
            d = {'root': root, 'show': ()}
            for a in range(5):
                for k in range(4):
                    d[f'arm{a}_{k}'] = (-(lift * math.sin(phase + a * 1.25) + curl) * (0.4 + k * 0.3), 0, 0)
            return d
        F['idle'] = pose(4, 0.0)
        for k in range(4):
            F[f'walk{k}'] = pose(10, k * math.pi / 2)
        F['attack0'] = pose(6, 0.5, 18)
        F['attack1'] = pose(6, 1.5, 30)
        F['pain'] = pose(4, 1.0, 22)
        F['death0'] = pose(3, 1.0, 12)
        F['death1'] = pose(2, 2.0, -6)
        for k in ('death2', 'death3', 'death4'):
            F[k] = pose(1, 2.0, -10)
        return F
    if kind == 'urchin':
        def pose(rock, phase, sq=1.0, root=(0, 0, 0)):
            return {'spines': (rock * math.sin(phase), rock * math.cos(phase), 0), '%spines': (sq, sq, sq), 'root': root, 'show': ()}
        F['idle'] = pose(3, 0)
        for k in range(4):
            F[f'walk{k}'] = pose(6, k * math.pi / 2)
        F['attack0'] = pose(4, 0.5, 1.12)
        F['attack1'] = pose(4, 1.5, 1.2)
        F['pain'] = pose(8, 1.0, 0.92)
        F['death0'] = pose(5, 1.0, 0.85)
        F['death1'] = pose(3, 2.0, 0.75)
        for k in ('death2', 'death3', 'death4'):
            F[k] = pose(2, 2.0, 0.7)
        return F
    raise ValueError(kind)


# ===================================================================== the families

FAMILIES = {
    'bird': (BIRD, lambda rig, P, c: bird_build(rig, P, c), bird_frames),
    'snake': (SNAKE, snake_build, snake_frames),
    'sprawl': (SPRAWL, sprawl_build, sprawl_frames),
    'fish': (FISH, fish_build, fish_frames),
    'ray': (RAY, ray_build, ray_frames),
    'ceph': (CEPH, ceph_build, ceph_frames),
    'jelly': (JELLY, jelly_build, jelly_frames),
    'frog': (FROG, frog_build, frog_frames),
    'turtle': (TURTLE, turtle_build, turtle_frames),
    'crust': (CRUST, crust_build, crust_frames),
    'bug': (BUG, bug_build, bug_frames),
    'swarm': (SWARM, swarm_build, swarm_frames),
    'seahorse': (SEAHORSE, seahorse_build, seahorse_frames),
    'sessile': (SESSILE, sessile_build, sessile_frames),
}


# ===================================================================== behaviour presets
# Attacks use only the kinds the game knows (melee, burst, fireball, leap, volley).

def melee(reach, cooldown=0.9, wind=0.28, hit=0.14, recover=0.2, frames=('attack0', 'attack1')):
    steps = [{'frame': frames[0], 'time': wind}, {'frame': frames[1], 'time': hit, 'act': True}]
    if recover:
        steps.append({'frame': frames[0], 'time': recover})
    return {'kind': 'melee', 'steps': steps, 'minRange': 0, 'maxRange': round(reach, 2), 'cooldown': cooldown}


def bite(extra, cooldown=0.9, wind=0.28, hit=0.14, recover=0.2, frames=('attack0', 'attack1')):
    """A melee attack that reaches `extra` map units past the creature's body and the player's (filled in by entry())."""
    a = melee(0, cooldown, wind, hit, recover, frames)
    a['_extra'] = extra
    return a


def leap(max_range, cooldown=1.2):
    return {'kind': 'leap', 'steps': [{'frame': 'attack0', 'time': 0.3}, {'frame': 'attack1', 'time': 0.4, 'act': True}, {'frame': 'idle_r0', 'time': 0.3}],
            'minRange': 0, 'maxRange': max_range, 'cooldown': cooldown}


# ===================================================================== the species
# Each: pack, family, name, catalog family heading, tags, genre packs, size in the world
# ('len' | 'h' | 'span', metres, exaggeration for tiny things), behaviour, the body's numbers
# and colours. 'checked' is the review pass the frames were last looked at and passed.

SPECIES = {}


def species(sid, pack, family, name, heading, tags, packs, real, behave, P, notes='', checked=0):
    SPECIES[sid] = dict(pack=pack, family=family, name=name, heading=heading, tags=tags, packs=packs, real=real,
                        behave=behave, P=P, notes=notes, checked=checked)


def bird_behave(temper='skittish', moves='fly', health=8, damage=3, speed=3.0, aggression=30, sight=14, hover=5, voice='songbird', pitch=1.0, pain=0.5):
    return dict(temper=temper, moves=moves, hover=hover, stats=dict(health=health, damage=damage, speed=speed, aggression=aggression, sight=sight),
                voice=voice, pitch=pitch, pain=pain, blood='blood')


# --------------------------------------------------------------------- birds

CORVID = dict(body=(0.075, 0.15, 0.075), tilt=24, legs=(0.065, 0.075), leg_r=0.008, toe=0.045, stance=0.035,
              neck=[(0.03, 0.045, 25)], head=0.05, beak=('cone', 0.06, 0.017), beak_drop=0.008,
              wing=(0.17, 0.13, 0.21), tip='finger', fingers=5, tail=('wedge', 0.14, 0.09), wing_t=0.009, head_bob=6)
CORVID_COL = dict(body='#17171c', head='#141418', wing='#1b1c24', tip='#121216', tail='#18181e', beak='#0e0e10', leg='#1a1a1c',
                  eye='#0a0a0a', claw='#0a0a0a')

species('crow', 'birds', 'bird', 'Crow', 'Birds', ['bird', 'crow', 'corvid', 'black', 'scavenger'], ['horror', 'urban', 'survival'],
        ('len', 0.46), bird_behave('skittish', 'walk', health=10, damage=3, speed=2.2, sight=16, voice='corvid', pitch=1.1),
        dict(CORVID, moves='walk', col=CORVID_COL, attack='peck'), notes='Walks and pecks at the ground; caws and hops away from you.')
species('raven', 'birds', 'bird', 'Raven', 'Birds', ['bird', 'raven', 'corvid', 'black', 'omen'], ['horror', 'fantasy', 'survival'],
        ('len', 0.64), bird_behave('defensive', 'fly', health=14, damage=4, speed=3.6, aggression=45, sight=20, hover=6, voice='corvid', pitch=0.8),
        dict(CORVID, moves='fly', body=(0.085, 0.17, 0.085), head=0.056, beak=('cone', 0.075, 0.022), beak_drop=0.012,
             wing=(0.2, 0.15, 0.25), tail=('wedge', 0.17, 0.11), col=dict(CORVID_COL, body='#101014', wing='#161620', head='#0f0f13'),
             extras_head=[lambda rig, P, c, head, hc, hr: ball(head, hr * 0.55, tuple(hc + V(0, -hr * 0.3, -hr * 0.75)), scale=(0.9, 1.2, 0.8), m=c('body'), name='hackles')]),
        notes='Bigger than the crow, with a heavy beak and a wedge tail; circles overhead and pecks if you come close.')

species('eagle', 'birds', 'bird', 'Eagle', 'Birds', ['bird', 'eagle', 'raptor', 'predator'], ['survival', 'fantasy', 'ancient', 'military'],
        ('span', 2.1), bird_behave('defensive', 'fly', health=30, damage=8, speed=4.5, aggression=55, sight=30, hover=10, voice='raptor', pitch=0.9),
        dict(moves='fly', body=(0.13, 0.27, 0.13), tilt=40, legs=(0.1, 0.11), leg_r=0.014, toe=0.07, talons=True, stance=0.06,
             neck=[(0.05, 0.075, 18)], head=0.075, beak=('hook', 0.09, 0.03), wing=(0.42, 0.3, 0.55), tip='finger', fingers=6,
             tail=('fan', 0.26, 0.2), wing_t=0.014, attack='talon', flap=0.75,
             col=dict(body='#3a2414', head='#efe9da', neck='#e6dfcc', wing='#33210f', tip='#1c140c', tail='#f0ece0', beak='#e5b52a',
                      beak_tip='#3a3224', cere='#e8c030', leg='#e2b326', thighs='#2e1d10', eye='#3a2a0c', ring='#d9b02c', claw='#141210')),
        notes='White head and tail, dark brown body, yellow hooked beak; soars, swoops with its talons forward.')

species('vulture', 'birds', 'bird', 'Vulture', 'Birds', ['bird', 'vulture', 'scavenger', 'desert'], ['horror', 'survival', 'ancient'],
        ('span', 2.3), bird_behave('skittish', 'fly', health=26, damage=5, speed=3.0, aggression=25, sight=30, hover=9, voice='raptor', pitch=0.7),
        dict(moves='fly', body=(0.14, 0.26, 0.14), tilt=35, legs=(0.1, 0.11), leg_r=0.014, toe=0.065, talons=True, stance=0.06,
             neck=[(0.08, 0.035, 35), (0.07, 0.032, 55)], head=0.055, head_scale=(0.85, 1.25, 0.85), beak=('hook', 0.07, 0.022),
             wing=(0.45, 0.32, 0.55), tip='finger', fingers=7, tail=('square', 0.18, 0.2), wing_t=0.014, flap=0.6, fly_neck=[60, 85],
             extras_body=[lambda rig, P, c, body: oval(body, 1.0, (0, -P['body'][1] * 0.7, P['body'][2] * 0.35), (P['body'][0] * 0.95, 0.07, 0.07), m=c('ruff'), name='ruff')],
             col=dict(body='#2a2320', wing='#2a221d', tip='#151210', tail='#1e1916', head='#c49a8a', neck='#b48a7c', ruff='#d9cfc0',
                      beak='#e9e1cf', beak_tip='#3a3430', leg='#9d9286', thighs='#2a2320', eye='#2a1410', claw='#1a1714')),
        notes='Bare pink head on a thin neck, a pale ruff, broad fingered wings; circles high and lands on the dead.')

species('pigeon', 'birds', 'bird', 'Pigeon', 'Birds', ['bird', 'pigeon', 'city'], ['urban', 'horror'],
        ('len', 0.33, 1.15), bird_behave('skittish', 'walk', health=6, damage=1, speed=2.0, aggression=10, sight=12, voice='pigeon'),
        dict(moves='walk', body=(0.07, 0.12, 0.068), tilt=22, legs=(0.04, 0.045), leg_r=0.0075, toe=0.035, stance=0.03,
             neck=[(0.035, 0.045, 18)], head=0.038, beak=('cone', 0.03, 0.01), wing=(0.14, 0.11, 0.17), tip='point',
             tail=('square', 0.1, 0.08), wing_t=0.008, head_bob=12, graze_bend=80,
             extras_body=[lambda rig, P, c, body: oval(body, 1.0, (0, -P['body'][1] * 0.68, P['body'][2] * 0.38), (0.052, 0.04, 0.05), m=c('neck'), name='sheen')],
             col=dict(body='#7d8594', back='#8a92a0', head='#5d6676', neck='#4f7a6e', breast='#7a6f86', wing='#959cab', tip='#3a3e48',
                      tail='#6a7280', tail_tip='#2c2f36', beak='#2a2626', leg='#c0525a', eye='#d86a20', claw='#2a2626')),
        notes='Grey city pigeon with a green-purple sheen on its neck; walks with a bobbing head and pecks at the ground.')

species('penguin', 'birds', 'bird', 'Penguin', 'Birds', ['bird', 'penguin', 'arctic', 'cold', 'ice'], ['survival'],
        ('h', 0.75), bird_behave('passive', 'walk', health=14, damage=2, speed=1.2, aggression=15, sight=10, voice='penguin'),
        dict(moves='walk', body=(0.15, 0.27, 0.15), tilt=80, hip_y=0.72, hip_z=0.05, legs=(0.045, 0.04), leg_r=0.016, toe=0.06, stance=0.06, web=True, crouch=0.75,
             neck=[(0.03, 0.09, 0)], neck_y=0.82, neck_z=0.1, head=0.085, head_scale=(0.9, 1.05, 0.95), beak=('cone', 0.075, 0.018), beak_drop=0.01,
             wing=(0.12, 0.09, 0.14), tip='flipper', wing_t=0.018, wing_y=0.45, wing_z=0.0, fold=0.75, fold_tip=0.25,
             tail=('stub', 0.06, 0.08), tail_angle=-10, tail_z=-0.5, waddle=9, stride=0.7,
             attack='peck', death='side', graze_pitch=40,
             col=dict(body='#16181e', belly='#ecebe6', breast='#f2f0ea', head='#121418', wing='#191b22', tip='#1c1e26', tail='#121418',
                      beak='#1c1a1a', beak_low='#d27a3a', leg='#2a2626', web='#2a2626', eye='#101010', ring='#f0f0f0', claw='#1a1a1a')),
        notes='Black and white, upright, waddles on webbed feet with its flippers at its sides.')


# --------------------------------------------------------------------- birds of prey

def ear_tufts(rig, P, c, head, hc, hr):
    for sx in (-1, 1):
        cone_to(head, hc + V(sx * hr * 0.5, -hr * 0.1, hr * 0.65), hc + V(sx * hr * 0.85, hr * 0.1, hr * 1.45), hr * 0.22, hr * 0.04, m=c('tuft', 'head'), seg=6, name=f'tuft{sx}')


def owl_face(rig, P, c, head, hc, hr):
    ball(head, hr * 0.98, tuple(hc + V(0, -hr * 0.5, -hr * 0.02)), scale=(1.0, 0.4, 0.95), m=c('face'), name='facedisc')
    if c.has('rim'):
        ball(head, hr * 1.02, tuple(hc + V(0, -hr * 0.42, -hr * 0.02)), scale=(1.0, 0.3, 0.98), m=c('rim'), name='facerim')


def moustache(rig, P, c, head, hc, hr):
    for sx in (-1, 1):
        ball(head, hr * 0.3, tuple(hc + V(sx * hr * 0.72, -hr * 0.45, -hr * 0.4)), scale=(0.4, 0.6, 1.4), m=c('mark'), name=f'moustache{sx}')


RAPTOR = dict(moves='fly', tilt=40, talons=True, stance=0.05, tip='finger', fingers=5, attack='talon', flap=0.8, tail=('fan', 0.2, 0.15))

species('hawk', 'birds', 'bird', 'Hawk', 'Birds', ['bird', 'hawk', 'raptor', 'predator'], ['survival', 'fantasy', 'military'],
        ('span', 1.25), bird_behave('defensive', 'fly', health=18, damage=6, speed=4.2, aggression=50, sight=28, hover=9, voice='raptor', pitch=1.1),
        dict(RAPTOR, body=(0.09, 0.19, 0.09), legs=(0.075, 0.08), leg_r=0.01, toe=0.05, neck=[(0.035, 0.055, 18)], head=0.055, beak=('hook', 0.06, 0.02),
             wing=(0.24, 0.2, 0.32), wing_t=0.011, tail=('fan', 0.16, 0.13),
             col=dict(body='#6a4428', back='#5a3820', belly='#e8dcc4', head='#5c3c24', wing='#5e3e24', under='#ddd0b8', tip='#2a1c12', tail='#b0502a',
                      beak='#3a3430', cere='#e8c040', leg='#e8c040', thighs='#d8c8a8', eye='#5a2a0c', claw='#141210')),
        notes='A brown hawk with a pale belly and a rust-red tail; circles, then drops on you talons first.')
species('falcon', 'birds', 'bird', 'Falcon', 'Birds', ['bird', 'falcon', 'raptor', 'fast'], ['survival', 'fantasy', 'military'],
        ('span', 1.0), bird_behave('defensive', 'fly', health=14, damage=6, speed=5.5, aggression=55, sight=30, hover=10, voice='raptor', pitch=1.3),
        dict(RAPTOR, body=(0.075, 0.17, 0.075), legs=(0.065, 0.07), leg_r=0.009, toe=0.045, neck=[(0.03, 0.05, 18)], head=0.05, beak=('hook', 0.045, 0.018),
             wing=(0.2, 0.15, 0.3), tip='point', wing_t=0.01, tail=('square', 0.14, 0.09), flap=0.9, extras_head=[moustache],
             col=dict(body='#4c5462', back='#3e4654', belly='#e6e0d2', head='#2c3038', wing='#4a5260', under='#d8d2c4', tip='#262a30', tail='#3e4654',
                      mark='#1e2026', beak='#2a2a30', cere='#e8c040', leg='#e8c040', thighs='#d8d2c4', eye='#1a1410', ring='#e8c040', claw='#141210')),
        notes='A slate-grey falcon with a dark moustache and pointed wings; very fast, dives at you.')
species('kestrel', 'birds', 'bird', 'Kestrel', 'Birds', ['bird', 'kestrel', 'falcon', 'raptor', 'small'], ['survival'],
        ('span', 0.72, 1.2), bird_behave('skittish', 'fly', health=8, damage=3, speed=4.0, aggression=30, sight=24, hover=6, voice='raptor', pitch=1.6),
        dict(RAPTOR, body=(0.055, 0.12, 0.055), legs=(0.045, 0.05), leg_r=0.007, toe=0.032, neck=[(0.022, 0.038, 18)], head=0.038, beak=('hook', 0.032, 0.013),
             wing=(0.14, 0.1, 0.2), tip='point', wing_t=0.008, tail=('square', 0.13, 0.07), flap=1.0, extras_head=[moustache],
             col=dict(body='#b0623a', back='#b8683c', belly='#ecd8b8', head='#8a92a0', wing='#a85c36', under='#e8dcc8', tip='#2a1e16', tail='#8a92a0',
                      tail_tip='#1e1814', mark='#2a2020', beak='#3a3a40', cere='#e8c040', leg='#e8c040', thighs='#ecd8b8', eye='#1a1410', ring='#e8c040', claw='#141210')),
        notes='A small rust-brown falcon with a grey head and tail; hovers in place, hunting.')
species('condor', 'birds', 'bird', 'Condor', 'Birds', ['bird', 'condor', 'vulture', 'scavenger', 'mountain', 'giant'], ['survival', 'ancient', 'horror'],
        ('span', 3.0), bird_behave('skittish', 'fly', health=40, damage=6, speed=3.0, aggression=25, sight=32, hover=12, voice='raptor', pitch=0.5),
        dict(moves='fly', body=(0.15, 0.3, 0.15), tilt=35, legs=(0.11, 0.12), leg_r=0.016, toe=0.07, talons=True, stance=0.06,
             neck=[(0.07, 0.04, 35), (0.06, 0.036, 55)], head=0.058, head_scale=(0.85, 1.2, 0.85), beak=('hook', 0.075, 0.024),
             wing=(0.62, 0.36, 0.78), tip='finger', fingers=7, tail=('square', 0.2, 0.22), wing_t=0.016, flap=0.5, fly_neck=[60, 85],
             extras_body=[lambda rig, P, c, body: oval(body, 1.0, (0, -P['body'][1] * 0.72, P['body'][2] * 0.35), (P['body'][0] * 0.95, 0.075, 0.075), m=c('ruff'), name='ruff')],
             col=dict(body='#141416', wing='#18181c', covert='#e8e6e0', under='#2a2a2e', tip='#101012', tail='#141416', head='#b88070', neck='#a87468', ruff='#f2f0ea',
                      beak='#d8d0c0', beak_tip='#3a3430', leg='#8a8278', thighs='#141416', eye='#6a1a10', claw='#1a1714')),
        notes='A huge black vulture with white wing patches, a white ruff and a bare reddish head; soars for hours.')
species('owl', 'birds', 'bird', 'Owl', 'Birds', ['bird', 'owl', 'night', 'raptor', 'horned owl'], ['horror', 'fantasy', 'survival'],
        ('span', 1.2), bird_behave('defensive', 'fly', health=16, damage=6, speed=3.2, aggression=45, sight=30, hover=6, voice='owl', pitch=1.0),
        dict(RAPTOR, owl=True, body=(0.12, 0.17, 0.13), tilt=55, legs=(0.06, 0.07), leg_r=0.014, toe=0.05, neck=[(0.02, 0.07, 5)], neck_y=0.62,
             head=0.085, head_scale=(1.05, 0.9, 0.95), eye=0.022, beak=('hook', 0.03, 0.014), beak_z=-0.02,
             wing=(0.24, 0.22, 0.3), tip='round', wing_t=0.012, tail=('fan', 0.13, 0.14), flap=0.7, extras_head=[owl_face, ear_tufts],
             col=dict(body='#6a5034', belly='#c8a87a', breast='#a8885c', head='#5c4430', face='#b07a48', rim='#2a1e14', tuft='#3a2a1a', wing='#5a4430',
                      under='#d8c09a', tip='#3a2c1e', tail='#5a4430', beak='#2a2420', leg='#c8b090', toes='#c8b090', thighs='#c8a87a', eye='#f0b020', ring='#1a1410', claw='#141210')),
        notes='A big brown horned owl with ear tufts, a round face and glaring yellow eyes; swoops silently at night.')

# --------------------------------------------------------------------- crows, parrots, songbirds

species('magpie', 'birds', 'bird', 'Magpie', 'Birds', ['bird', 'magpie', 'corvid', 'black', 'white'], ['urban', 'survival', 'horror'],
        ('len', 0.45), bird_behave('skittish', 'walk', health=8, damage=2, speed=2.2, sight=16, voice='corvid', pitch=1.3),
        dict(CORVID, moves='walk', body=(0.065, 0.13, 0.065), tail=('long', 0.26, 0.07), attack='peck',
             col=dict(CORVID_COL, belly='#f0f0ec', covert='#f0f0ec', wing='#1c2838', tail='#1e2a3a')),
        notes='A black-and-white magpie with a long blue-black tail; struts and pecks.')
PARROT = dict(moves='fly', tilt=45, legs=(0.035, 0.04), leg_r=0.008, toe=0.03, stance=0.03, neck=[(0.02, 0.045, 10)], tip='point', flap=0.9, attack='peck')
species('parrot', 'birds', 'bird', 'Parrot', 'Birds', ['bird', 'parrot', 'jungle', 'green', 'pet'], ['survival', 'fantasy'],
        ('len', 0.38, 1.2), bird_behave('skittish', 'fly', health=8, damage=2, speed=3.0, aggression=20, sight=14, hover=4, voice='parrot', pitch=1.2),
        dict(PARROT, body=(0.06, 0.11, 0.06), head=0.048, beak=('parrot', 0.04, 0.026), wing=(0.13, 0.1, 0.17), wing_t=0.008, tail=('square', 0.12, 0.07),
             col=dict(body='#3aa83a', head='#4ab83e', neck='#4ab83e', wing='#2e9632', covert='#d82a2a', tip='#1e4ab0', tail='#e84a2a', beak='#e8e0d0',
                      beak_tip='#3a3434', leg='#8a8a8a', eye='#f0c020', ring='#f0f0f0', claw='#2a2a2a')),
        notes='A bright green parrot with blue wing tips, a red tail and a hooked beak; squawks and flies off.')
species('macaw', 'birds', 'bird', 'Macaw', 'Birds', ['bird', 'macaw', 'parrot', 'jungle', 'red'], ['survival', 'fantasy'],
        ('len', 0.85), bird_behave('skittish', 'fly', health=12, damage=3, speed=3.2, aggression=20, sight=14, hover=5, voice='parrot', pitch=0.9),
        dict(PARROT, body=(0.075, 0.14, 0.075), head=0.058, beak=('parrot', 0.055, 0.034), wing=(0.18, 0.14, 0.26), wing_t=0.01, tail=('long', 0.45, 0.08),
             legs=(0.045, 0.05), toe=0.038,
             extras_head=[lambda rig, P, c, head, hc, hr: ball(head, hr * 0.55, tuple(hc + V(0, -hr * 0.62, hr * 0.02)), scale=(1.15, 0.45, 0.9), m=c('face'), name='face')],
             col=dict(body='#d81e1e', head='#e02222', neck='#e02222', wing='#2a5ad0', covert='#f0c818', tip='#1a3aa0', tail='#d81e1e', tail_tip='#2a5ad0',
                      face='#f4f0e8', beak='#e8e2d4', beak_tip='#1e1a1a', beak_low='#1e1a1a', leg='#5a5a5a', eye='#f0d060', claw='#2a2a2a')),
        notes='A big scarlet macaw with yellow and blue wings and a long tail.')
species('cockatoo', 'birds', 'bird', 'Cockatoo', 'Birds', ['bird', 'cockatoo', 'parrot', 'white', 'crest'], ['survival', 'fantasy'],
        ('len', 0.48, 1.1), bird_behave('skittish', 'fly', health=10, damage=3, speed=3.0, aggression=25, sight=14, hover=4, voice='parrot', pitch=1.0),
        dict(PARROT, body=(0.07, 0.13, 0.07), head=0.055, beak=('parrot', 0.045, 0.03), wing=(0.16, 0.12, 0.22), wing_t=0.009, tail=('square', 0.15, 0.09),
             legs=(0.04, 0.045), toe=0.034,
             extras_head=[lambda rig, P, c, head, hc, hr: [cone_to(head, hc + V(0, -hr * (0.3 - 0.25 * k), hr * 0.7), hc + V(0, hr * (0.2 + 0.25 * k), hr * (1.7 - 0.15 * k)),
                                                                   hr * 0.2, hr * 0.04, m=c('crest'), seg=6, name=f'crest{k}') for k in range(4)]],
             col=dict(body='#f2f2ee', wing='#ececE6', under='#f0e8a0', tip='#e8e8e2', tail='#ecece6', crest='#f2d030', beak='#2a2a2e', beak_tip='#1e1e22',
                      leg='#6a6a6a', eye='#1a1a1a', ring='#e8f0f8', claw='#2a2a2a')),
        notes='A white cockatoo with a raised yellow crest and a black beak; loud.')
species('toucan', 'birds', 'bird', 'Toucan', 'Birds', ['bird', 'toucan', 'jungle', 'beak'], ['survival', 'fantasy'],
        ('len', 0.6), bird_behave('skittish', 'fly', health=8, damage=2, speed=2.8, aggression=15, sight=12, hover=4, voice='toucan', pitch=1.1),
        dict(PARROT, body=(0.065, 0.12, 0.065), head=0.048, beak=('toucan', 0.16, 0.04), wing=(0.13, 0.1, 0.16), tip='round', wing_t=0.009, tail=('square', 0.15, 0.08),
             col=dict(body='#141416', breast='#f4ecd0', head='#141416', neck='#f4ecd0', wing='#141416', tip='#101012', tail='#141416', beak='#f08a1a', beak_tip='#1a1414',
                      beak_low='#f0c020', leg='#4a7ac8', eye='#1a1a1a', ring='#7ac840', claw='#2a2a2a')),
        notes='A black toucan with a white throat and a huge orange beak.')
species('songbird', 'birds', 'bird', 'Songbird', 'Birds', ['bird', 'songbird', 'robin', 'small', 'garden'], ['survival', 'urban'],
        ('len', 0.14, 2.0), bird_behave('skittish', 'walk', health=2, damage=1, speed=2.2, aggression=5, sight=12, voice='songbird', pitch=1.6),
        dict(moves='walk', body=(0.04, 0.065, 0.042), tilt=30, legs=(0.024, 0.03), leg_r=0.0045, toe=0.02, stance=0.018, neck=[(0.01, 0.03, 10)], head=0.028,
             beak=('cone', 0.016, 0.006), wing=(0.07, 0.05, 0.09), tip='round', tail=('square', 0.06, 0.04), wing_t=0.005, head_bob=10, graze_bend=60,
             col=dict(body='#6a5a44', breast='#e0602a', belly='#ece4d8', head='#5e503c', wing='#5a4c38', tip='#3a3024', tail='#5a4c38', beak='#2a2420',
                      leg='#8a6a5a', eye='#0a0a0a', claw='#2a2420')),
        notes='A small brown songbird with an orange-red breast (a robin); hops about and pecks at the ground.')
species('dove', 'birds', 'bird', 'Dove', 'Birds', ['bird', 'dove', 'white', 'peace'], ['urban', 'fantasy', 'survival'],
        ('len', 0.3, 1.15), bird_behave('skittish', 'walk', health=5, damage=1, speed=2.0, aggression=5, sight=12, voice='pigeon', pitch=1.2),
        dict(moves='walk', body=(0.065, 0.115, 0.064), tilt=22, legs=(0.038, 0.042), leg_r=0.007, toe=0.033, stance=0.03,
             neck=[(0.033, 0.042, 18)], head=0.035, beak=('cone', 0.028, 0.009), wing=(0.13, 0.1, 0.16), tip='point', tail=('fan', 0.11, 0.08),
             wing_t=0.008, head_bob=12, graze_bend=80,
             col=dict(body='#f4f2ec', head='#f6f4ee', wing='#ecead8', tip='#d8d4c4', tail='#f0eee6', beak='#e0a0a0', leg='#d06a6a', eye='#2a1a14', claw='#6a5a5a')),
        notes='A white dove; walks with a bobbing head and pecks at seed.')
species('quail', 'birds', 'bird', 'Quail', 'Birds', ['bird', 'quail', 'game bird', 'field', 'small'], ['survival'],
        ('len', 0.2, 1.6), bird_behave('skittish', 'walk', health=4, damage=1, speed=2.4, aggression=0, sight=10, voice='songbird', pitch=1.3),
        dict(moves='walk', body=(0.055, 0.08, 0.055), tilt=12, legs=(0.022, 0.028), leg_r=0.005, toe=0.022, stance=0.025, neck=[(0.015, 0.03, 10)], head=0.03,
             beak=('cone', 0.014, 0.007), wing=(0.07, 0.06, 0.08), tip='round', tail=('stub', 0.03, 0.04), wing_t=0.006, head_bob=6, graze_bend=50,
             extras_head=[lambda rig, P, c, head, hc, hr: cone_to(head, hc + V(0, -hr * 0.3, hr * 0.8), hc + V(0, -hr * 0.85, hr * 1.7), hr * 0.12, hr * 0.2, m=c('mark'), seg=6, name='plume')],
             col=dict(body='#7a6a52', breast='#8a8a96', belly='#c8b898', head='#5a4a3a', mark='#1a1614', wing='#6a5a44', tip='#4a3e30', tail='#5a4a3a', beak='#1e1a18',
                      leg='#6a5a4a', eye='#0a0a0a', claw='#2a2420')),
        notes='A plump little brown quail with a black head plume; scurries through the grass.')
species('pheasant', 'birds', 'bird', 'Pheasant', 'Birds', ['bird', 'pheasant', 'game bird', 'field'], ['survival'],
        ('len', 0.85), bird_behave('skittish', 'walk', health=8, damage=1, speed=2.6, aggression=5, sight=12, voice='pheasant', pitch=1.0),
        dict(moves='walk', body=(0.075, 0.14, 0.075), tilt=15, legs=(0.05, 0.06), leg_r=0.008, toe=0.04, stance=0.035, neck=[(0.05, 0.035, 15)], head=0.035,
             beak=('cone', 0.022, 0.009), wing=(0.12, 0.1, 0.14), tip='round', tail=('long', 0.42, 0.06), tail_angle=-4, wing_t=0.008, head_bob=6, graze_bend=60,
             extras_head=[lambda rig, P, c, head, hc, hr: ball(head, hr * 0.5, tuple(hc + V(0, -hr * 0.35, hr * 0.15)), scale=(1.3, 0.8, 1.0), m=c('wattle'), name='wattle')],
             col=dict(body='#b0602a', breast='#c06a2c', head='#1e4a3a', neck='#1e4a3a', wattle='#d0202a', wing='#a88a5a', tip='#6a5232', tail='#9a7a4a',
                      beak='#d8c8a0', leg='#7a6a5a', eye='#d08a20', claw='#2a2420')),
        notes='A copper-red cock pheasant with a dark green head, red face and a long barred tail.')
species('kingfisher', 'birds', 'bird', 'Kingfisher', 'Birds', ['bird', 'kingfisher', 'river', 'blue', 'small'], ['survival'],
        ('len', 0.17, 2.0), bird_behave('skittish', 'fly', health=3, damage=1, speed=4.0, aggression=5, sight=14, hover=3, voice='songbird', pitch=1.8),
        dict(moves='fly', body=(0.04, 0.065, 0.042), tilt=30, legs=(0.012, 0.014), leg_r=0.004, toe=0.012, stance=0.015, neck=[(0.01, 0.035, 5)], head=0.034,
             beak=('long', 0.05, 0.009), wing=(0.07, 0.055, 0.08), tip='round', tail=('square', 0.04, 0.035), wing_t=0.005, flap=1.0,
             col=dict(body='#2a8ad0', back='#3ab0e0', belly='#e8782a', breast='#e8782a', head='#2a7ac0', wing='#2a7ac0', tip='#1a4a80', tail='#2a6ab0',
                      beak='#1a1a1e', leg='#e04030', eye='#0a0a0a', claw='#2a2a2a')),
        notes='A tiny electric-blue bird with an orange belly and a long dagger beak; darts along rivers.')
species('woodpecker', 'birds', 'bird', 'Woodpecker', 'Birds', ['bird', 'woodpecker', 'forest', 'tree'], ['survival'],
        ('len', 0.24, 1.6), bird_behave('skittish', 'fly', health=4, damage=1, speed=3.2, aggression=5, sight=12, hover=4, voice='woodpecker', pitch=1.4),
        dict(moves='fly', body=(0.045, 0.085, 0.045), tilt=40, legs=(0.02, 0.024), leg_r=0.005, toe=0.018, stance=0.02, neck=[(0.015, 0.035, 10)], head=0.035,
             beak=('long', 0.04, 0.009), wing=(0.09, 0.07, 0.11), tip='round', tail=('wedge', 0.09, 0.05), wing_t=0.006, flap=1.0,
             extras_head=[lambda rig, P, c, head, hc, hr: ball(head, hr * 0.62, tuple(hc + V(0, hr * 0.2, hr * 0.55)), scale=(0.9, 1.2, 0.7), m=c('crest'), name='crest')],
             col=dict(body='#1a1a1c', belly='#f0eee8', breast='#f0eee8', head='#1a1a1c', crest='#d81e1e', wing='#1a1a1c', covert='#f0eee8', tip='#141416', tail='#141416',
                      beak='#3a3a40', leg='#5a5a5a', eye='#0a0a0a', claw='#2a2a2a')),
        notes='A black-and-white woodpecker with a red crown.')
species('hummingbird', 'birds', 'bird', 'Hummingbird', 'Birds', ['bird', 'hummingbird', 'tiny', 'flower', 'green'], ['survival', 'fantasy'],
        ('len', 0.09, 3.0), bird_behave('passive', 'fly', health=2, damage=0, speed=4.5, aggression=0, sight=10, hover=2, voice='buzz', pitch=2.0),
        dict(moves='fly', body=(0.02, 0.035, 0.02), tilt=45, legs=(0.006, 0.006), leg_r=0.002, toe=0.006, stance=0.008, neck=[(0.005, 0.016, 5)], head=0.016,
             beak=('long', 0.03, 0.003), wing=(0.03, 0.022, 0.05), tip='point', tail=('fan', 0.025, 0.025), wing_t=0.003, flap=1.2, fly_pitch=50,
             col=dict(body={'c': '#2aa86a', 'rough': 0.25}, belly='#e8e8e0', breast={'c': '#d81e4a', 'rough': 0.2}, head={'c': '#2aa86a', 'rough': 0.25},
                      wing='#4a5a4a', tip='#3a443a', tail='#2a6a4a', beak='#141414', leg='#1a1a1a', eye='#0a0a0a', claw='#1a1a1a')),
        notes='A tiny shimmering green hummingbird with a ruby throat; hovers on a blur of wings.')

# --------------------------------------------------------------------- water birds

species('seagull', 'birds', 'bird', 'Seagull', 'Birds', ['bird', 'seagull', 'gull', 'coast', 'beach'], ['survival', 'urban'],
        ('span', 1.3), bird_behave('skittish', 'fly', health=8, damage=2, speed=3.8, aggression=25, sight=18, hover=7, voice='gull', pitch=1.0),
        dict(moves='fly', body=(0.08, 0.17, 0.08), tilt=25, legs=(0.05, 0.055), leg_r=0.008, toe=0.04, web=True, stance=0.035, neck=[(0.03, 0.05, 20)], head=0.048,
             beak=('cone', 0.055, 0.014), beak_drop=0.006, wing=(0.24, 0.13, 0.32), tip='point', tail=('square', 0.12, 0.1), wing_t=0.008, flap=0.6,
             extras_head=[lambda rig, P, c, head, hc, hr: ball(head, hr * 0.12, tuple(P['_hc'] + V(0, -hr * 1.6, -hr * 0.3)), m=c('spot'), name='billspot')],
             col=dict(body='#f2f2ee', back='#a8b0b8', wing='#a8b0b8', tip='#1e1e22', tail='#f2f2ee', beak='#f0c820', spot='#d02a1a', leg='#e8a890', web='#e8a890',
                      eye='#e8d060', ring='#d84a30', claw='#3a3a3a')),
        notes='A white gull with grey wings and black wing tips; glides over the shore and squawks.')
species('albatross', 'birds', 'bird', 'Albatross', 'Birds', ['bird', 'albatross', 'ocean', 'big'], ['survival'],
        ('span', 3.0), bird_behave('passive', 'fly', health=20, damage=3, speed=3.6, aggression=10, sight=20, hover=10, voice='gull', pitch=0.6),
        dict(moves='fly', body=(0.12, 0.27, 0.12), tilt=20, legs=(0.07, 0.08), leg_r=0.012, toe=0.07, web=True, stance=0.05, neck=[(0.04, 0.07, 20)], head=0.065,
             beak=('hook', 0.12, 0.024), wing=(0.6, 0.15, 0.8), tip='point', tail=('square', 0.14, 0.14), wing_t=0.012, flap=0.4,
             col=dict(body='#f4f4f0', back='#f0f0ec', wing='#2a2a2e', under='#f0f0ec', tip='#1e1e22', tail='#3a3a3e', head='#f4f4f0', beak='#e8b0a0', beak_tip='#d8a050',
                      cere='#e8b0a0', leg='#e0c8c0', web='#e0c8c0', eye='#1a1a1a', claw='#5a5a5a')),
        notes='A huge white seabird with long, narrow dark wings; glides without flapping.')
species('puffin', 'birds', 'bird', 'Puffin', 'Birds', ['bird', 'puffin', 'sea', 'cliff', 'arctic'], ['survival'],
        ('h', 0.3, 1.3), bird_behave('passive', 'walk', health=5, damage=1, speed=1.6, aggression=5, sight=10, voice='gull', pitch=1.4),
        dict(moves='walk', body=(0.07, 0.12, 0.075), tilt=55, legs=(0.025, 0.025), leg_r=0.007, toe=0.03, web=True, stance=0.03, crouch=0.8,
             neck=[(0.015, 0.05, 0)], neck_y=0.75, head=0.05, eye=0.0065, beak=('puffin', 0.05, 0.035), wing=(0.08, 0.06, 0.09), tip='point', tail=('stub', 0.03, 0.05),
             wing_t=0.008, waddle=7, death='side', graze_pitch=35,
             extras_head=[lambda rig, P, c, head, hc, hr: ball(head, hr * 0.9, tuple(hc + V(0, -hr * 0.28, -hr * 0.05)), scale=(1.06, 0.7, 0.75), m=c('face'), name='face')],
             col=dict(body='#16161a', belly='#f2f0ea', breast='#f2f0ea', head='#16161a', face='#e8e6e0', wing='#16161a', tip='#121216', tail='#121216',
                      beak='#e8601e', beak_base='#3a4a60', leg='#f07a2a', web='#f07a2a', eye='#1a1a1a', ring='#e8402a', claw='#2a2a2a')),
        notes='A little black-and-white seabird with a white face and a striped orange beak; waddles.')
species('swan', 'birds', 'bird', 'Swan', 'Birds', ['bird', 'swan', 'lake', 'white'], ['fantasy', 'survival'],
        ('len', 1.5), bird_behave('defensive', 'walk', health=24, damage=5, speed=1.6, aggression=50, sight=14, voice='goose', pitch=0.8),
        dict(moves='walk', body=(0.2, 0.36, 0.17), tilt=8, legs=(0.09, 0.09), leg_r=0.014, toe=0.08, web=True, stance=0.07, crouch=0.8,
             neck=[(0.13, 0.042, 35), (0.13, 0.038, 0), (0.11, 0.034, -25)], neck_y=0.8, neck_z=0.3, head=0.05, beak=('cone', 0.09, 0.024), beak_drop=0.012,
             wing=(0.4, 0.3, 0.5), tip='round', tail=('stub', 0.1, 0.15), wing_t=0.014, waddle=6, wing_threat=True, graze_bend=40, graze_pitch=20,
             extras_head=[lambda rig, P, c, head, hc, hr: ball(head, hr * 0.42, tuple(hc + V(0, -hr * 0.95, hr * 0.05)), scale=(0.8, 1.0, 1.0), m=c('knob'), name='knob')],
             col=dict(body='#f6f6f2', wing='#f2f2ee', tip='#ecece6', tail='#f0f0ea', beak='#e8701e', knob='#141414', beak_low='#e8701e', leg='#1e1e1e', web='#1e1e1e',
                      eye='#0a0a0a', claw='#1e1e1e')),
        notes='A big white swan with an S-shaped neck and an orange beak; hisses and spreads its wings at you.')
WADER = dict(moves='walk', tilt=30, thigh='leg', toes=4, crouch=0.92, stance=0.04, tip='round', wing_t=0.01, stride=0.55, graze_pitch=25, graze_bend=40, death='side')
species('heron', 'birds', 'bird', 'Heron', 'Birds', ['bird', 'heron', 'wader', 'river', 'swamp'], ['survival'],
        ('h', 1.0), bird_behave('skittish', 'walk', health=12, damage=4, speed=1.6, aggression=20, sight=16, voice='heron', pitch=0.8),
        dict(WADER, body=(0.09, 0.2, 0.1), legs=(0.24, 0.28), leg_r=0.008, toe=0.07, neck=[(0.1, 0.03, 35), (0.1, 0.027, -20), (0.08, 0.025, 30)], head=0.04,
             head_scale=(0.8, 1.2, 0.85), beak=('long', 0.14, 0.014), wing=(0.3, 0.25, 0.35), tail=('square', 0.1, 0.1),
             extras_head=[lambda rig, P, c, head, hc, hr: cone_to(head, hc + V(0, hr * 0.3, hr * 0.5), hc + V(0, hr * 2.4, hr * 0.2), hr * 0.18, hr * 0.03, m=c('mark'), seg=5, name='plume')],
             col=dict(body='#8a929c', back='#7a828c', breast='#d8dce0', head='#f2f2ee', neck='#e0e2e4', mark='#1a1a1e', wing='#7a828c', tip='#2a2e34', tail='#7a828c',
                      beak='#d8b040', leg='#b8a060', eye='#e8c020', claw='#2a2a2a')),
        notes='A tall grey heron with an S-shaped neck, a dagger beak and a black head plume; stalks and spears fish.')
species('crane', 'birds', 'bird', 'Crane', 'Birds', ['bird', 'crane', 'wader', 'marsh'], ['survival', 'fantasy'],
        ('h', 1.2), bird_behave('skittish', 'walk', health=16, damage=4, speed=1.8, aggression=20, sight=16, voice='crane', pitch=0.7),
        dict(WADER, body=(0.1, 0.22, 0.11), legs=(0.26, 0.3), leg_r=0.009, toe=0.07, neck=[(0.14, 0.03, 12), (0.12, 0.027, 2)], head=0.04, head_scale=(0.85, 1.1, 0.9),
             beak=('long', 0.1, 0.012), wing=(0.32, 0.26, 0.38), tail=('plume', 0.14, 0.18),
             extras_head=[lambda rig, P, c, head, hc, hr: ball(head, hr * 0.55, tuple(hc + V(0, -hr * 0.1, hr * 0.7)), scale=(0.9, 1.1, 0.5), m=c('crown'), name='crown')],
             col=dict(body='#e8e8e4', head='#1a1a1c', neck='#1a1a1c', crown='#d81e1e', wing='#e8e8e4', tip='#1a1a1c', tail='#1a1a1c', beak='#a8a070', leg='#2a2a2a',
                      eye='#c89020', claw='#2a2a2a')),
        notes='A tall white crane with a black neck, a red crown and a black bustle of tail feathers.')
species('stork', 'birds', 'bird', 'Stork', 'Birds', ['bird', 'stork', 'wader', 'white'], ['survival', 'fantasy'],
        ('h', 1.1), bird_behave('skittish', 'walk', health=14, damage=4, speed=1.6, aggression=15, sight=16, voice='crane', pitch=0.9),
        dict(WADER, body=(0.11, 0.22, 0.11), legs=(0.24, 0.27), leg_r=0.011, toe=0.07, neck=[(0.1, 0.038, 20), (0.08, 0.034, 15)], head=0.042,
             beak=('long', 0.17, 0.022), wing=(0.32, 0.27, 0.38), tail=('square', 0.12, 0.14),
             col=dict(body='#f4f4f0', wing='#f0f0ec', covert='#f0f0ec', tip='#141416', tail='#f0f0ec', beak='#d82a1a', leg='#d82a1a', eye='#1a1a1a', claw='#2a2a2a')),
        notes='A white stork with black wing feathers and a long red beak and legs.')
species('flamingo', 'birds', 'bird', 'Flamingo', 'Birds', ['bird', 'flamingo', 'pink', 'wader', 'lake'], ['survival', 'fantasy'],
        ('h', 1.3), bird_behave('skittish', 'walk', health=10, damage=2, speed=1.8, aggression=5, sight=14, voice='goose', pitch=1.1),
        dict(WADER, body=(0.09, 0.18, 0.1), legs=(0.3, 0.34), leg_r=0.007, toe=0.05, web=True, toes=3,
             neck=[(0.1, 0.025, 30), (0.1, 0.023, -25), (0.1, 0.022, 45)], head=0.035, beak=('bent', 0.09, 0.022), wing=(0.26, 0.22, 0.3), tail=('stub', 0.06, 0.1),
             graze_bend=70,
             col=dict(body='#f08aa0', back='#f29aae', wing='#f07890', covert='#e8506a', tip='#141416', tail='#f07890', head='#f29aae', neck='#f290a6', beak='#f4ece6',
                      beak_tip='#141416', leg='#e87a90', web='#e87a90', eye='#e8d040', claw='#5a3a3a')),
        notes='A bright pink flamingo on long thin legs, with an S-shaped neck and a bent black-tipped beak.')
species('pelican', 'birds', 'bird', 'Pelican', 'Birds', ['bird', 'pelican', 'coast', 'pouch'], ['survival'],
        ('len', 1.5), bird_behave('passive', 'walk', health=18, damage=3, speed=1.4, aggression=10, sight=14, voice='goose', pitch=0.6),
        dict(moves='walk', body=(0.17, 0.32, 0.17), tilt=25, legs=(0.09, 0.09), leg_r=0.014, toe=0.08, web=True, stance=0.07, crouch=0.8,
             neck=[(0.12, 0.05, 25), (0.1, 0.045, -15)], head=0.06, beak=('pouch', 0.34, 0.028), wing=(0.4, 0.3, 0.5), tip='finger', fingers=6,
             tail=('square', 0.12, 0.14), wing_t=0.012, waddle=6, death='side', graze_pitch=25, graze_bend=40,
             col=dict(body='#f2f0ea', wing='#ecead8', tip='#1a1a1c', tail='#e8e6de', head='#f4f2ea', neck='#f4f0d8', beak='#e8c070', beak_tip='#d86a30',
                      pouch='#e8a860', leg='#7a7a7a', web='#7a7a7a', eye='#1a1a1a', ring='#f0d8a0', claw='#3a3a3a')),
        notes='A big white pelican with a long bill and a deep pouch under it; waddles on the shore.')

# --------------------------------------------------------------------- peacock and the big runners

def peacock_display(rig, P, c, body):
    rx, ry, rz = P['body']
    d = empty('display', body, (0, ry * 0.85, rz * 0.3), (90 - P['tilt'], 0, 0))
    Rf = 0.75
    pts = [(0, -0.02)] + [(math.cos(R(a)) * Rf, math.sin(R(a)) * Rf * 0.95) for a in range(-5, 190, 15)]
    shape(d, pts, 0.012, (0, 0, 0), m=c('train'), name='fan')
    for ring in range(3):
        rr = Rf * (0.42 + ring * 0.2)
        n = 7 + ring * 3
        for k in range(n):
            a = R(5 + 170 * k / (n - 1))
            for zz, nm in ((0.01, 'f'), (-0.01, 'b')):
                ball(d, 0.045, (math.cos(a) * rr, math.sin(a) * rr, zz), scale=(1.0, 1.3, 0.25), m=c('eyespot_rim'), name=f'eyer{ring}{k}{nm}')
                ball(d, 0.026, (math.cos(a) * rr, math.sin(a) * rr, zz * 1.6), scale=(1.0, 1.3, 0.25), m=c('eyespot'), name=f'eyes{ring}{k}{nm}')
    rig.parts['display'] = d


def train_spots(rig, P, c, tail):
    kind, tl, w = P['tail']
    for k in range(9):
        y = tl * (0.3 + 0.075 * k)
        x = ((k % 3) - 1) * w * 0.12
        ball(tail, w * 0.09, (x, y, P['wing_t'] * 0.7), scale=(1, 1.3, 0.3), m=c('eyespot_rim'), name=f'tspot{k}')


species('peacock', 'birds', 'bird', 'Peacock', 'Birds', ['bird', 'peacock', 'peafowl', 'blue', 'display'], ['fantasy', 'survival', 'ancient'],
        ('len', 2.0), bird_behave('skittish', 'walk', health=14, damage=2, speed=1.8, aggression=20, sight=14, voice='peacock', pitch=1.0),
        dict(moves='walk', body=(0.1, 0.2, 0.11), tilt=20, legs=(0.11, 0.12), leg_r=0.011, toe=0.06, stance=0.045, neck=[(0.12, 0.035, 12), (0.07, 0.03, 0)], head=0.04,
             beak=('cone', 0.035, 0.012), wing=(0.24, 0.18, 0.28), tip='round', tail=('long', 1.0, 0.24), tail_angle=-6, wing_t=0.01, head_bob=6, graze_bend=60,
             wing_threat=False, extras_body=[peacock_display], extras_tail=[train_spots], show_extra={'attack0': ('display',), 'attack1': ('display',)},
             extras_head=[lambda rig, P, c, head, hc, hr: [cone_to(head, hc + V(0, 0, hr * 0.7), hc + V((k - 2) * hr * 0.18, hr * 0.2, hr * 1.9), hr * 0.05, hr * 0.03,
                                                                   m=c('crest'), seg=4, name=f'crest{k}') for k in range(5)]],
             col=dict(body={'c': '#1a4ab0', 'rough': 0.35}, head={'c': '#1e58c0', 'rough': 0.35}, neck={'c': '#1e58c0', 'rough': 0.35}, crest='#1e58c0',
                      wing='#b89a6a', tip='#6a4a2a', tail={'c': '#3a6a3a', 'rough': 0.4}, train={'c': '#3a7a3a', 'rough': 0.4}, eyespot_rim='#d8b040',
                      eyespot='#1a2a6a', beak='#c8b8a0', leg='#9a9a9a', eye='#0a0a0a', ring='#f0f0f0', claw='#3a3a3a')),
        notes='A blue peacock with a long green train; raises a great fan of eye-spotted feathers when it threatens you.')
RUNNER = dict(moves='walk', tilt=15, thigh='body', crouch=0.9, tip='round', tail=('plume', 0.2, 0.3), wing_t=0.014, stride=0.6, graze_pitch=20, graze_bend=50,
              death='side', head_bob=4)
species('ostrich', 'birds', 'bird', 'Ostrich', 'Birds', ['bird', 'ostrich', 'savanna', 'big', 'runner'], ['survival', 'ancient'],
        ('h', 2.5), bird_behave('defensive', 'walk', health=60, damage=14, speed=4.5, aggression=40, sight=24, voice='ostrich', pitch=0.6),
        dict(RUNNER, body=(0.28, 0.4, 0.28), legs=(0.48, 0.52), leg_r=0.03, toe=0.12, toes=2, stance=0.11, neck=[(0.32, 0.042, 8), (0.3, 0.038, -4)], neck_z=0.45,
             head=0.065, beak=('cone', 0.08, 0.03), beak_drop=0.01, eye=0.02, wing=(0.3, 0.3, 0.25), tail=('plume', 0.24, 0.4),
             col=dict(body='#1e1a18', wing='#1e1a18', tip='#f2efe8', tail='#f2efe8', head='#c8a8a0', neck='#d0b0a8', thighs='#d8a8a0', beak='#c8a088', leg='#c8a090',
                      eye='#2a1a10', ring='#1a1410', claw='#3a3430')),
        notes='A huge black ostrich with white wing and tail plumes, a long bare pink neck and powerful legs; kicks hard.')
species('emu', 'birds', 'bird', 'Emu', 'Birds', ['bird', 'emu', 'australia', 'big', 'runner'], ['survival'],
        ('h', 1.8), bird_behave('skittish', 'walk', health=45, damage=10, speed=4.2, aggression=25, sight=20, voice='ostrich', pitch=0.5),
        dict(RUNNER, body=(0.26, 0.38, 0.28), legs=(0.4, 0.44), leg_r=0.028, toe=0.1, toes=3, stance=0.1, neck=[(0.24, 0.05, 12), (0.2, 0.045, -2)], neck_z=0.45,
             head=0.06, beak=('cone', 0.06, 0.025), eye=0.016, wing=(0.08, 0.1, 0.08), tail=('plume', 0.2, 0.36), fold=1.1,
             col=dict(body='#5a4a38', back='#4a3c2e', wing='#5a4a38', tip='#4a3c2e', tail='#4a3c2e', head='#2a2420', neck='#5a6a8a', thighs='#5a4a38',
                      beak='#2a2420', leg='#6a6058', eye='#a85a20', claw='#2a2420')),
        notes='A big shaggy brown emu with a blue-grey neck; runs fast and kicks if cornered.')
species('cassowary', 'birds', 'bird', 'Cassowary', 'Birds', ['bird', 'cassowary', 'jungle', 'big', 'dangerous'], ['survival', 'horror', 'ancient'],
        ('h', 1.7), bird_behave('hostile', 'walk', health=55, damage=18, speed=4.0, aggression=65, sight=18, voice='cassowary', pitch=0.4),
        dict(RUNNER, body=(0.27, 0.38, 0.27), legs=(0.38, 0.42), leg_r=0.034, toe=0.1, toes=3, talons=True, stance=0.1, neck=[(0.2, 0.055, 15), (0.14, 0.05, 0)],
             neck_z=0.45, head=0.06, beak=('cone', 0.07, 0.025), eye=0.016, wing=(0.06, 0.08, 0.06), tail=('plume', 0.15, 0.4), fold=1.1, attack='talon',
             extras_head=[lambda rig, P, c, head, hc, hr: cone_to(head, hc + V(0, -hr * 0.3, hr * 0.6), hc + V(0, hr * 0.5, hr * 2.0), hr * 0.55, hr * 0.2, m=c('casque'), seg=10, name='casque'),
                          lambda rig, P, c, head, hc, hr: [ball(head, hr * 0.35, tuple(hc + V(sx * hr * 0.25, -hr * 0.1, -hr * 1.4)), scale=(1, 0.8, 1.8), m=c('wattle'), name=f'wattle{sx}')
                                                           for sx in (-1, 1)]],
             col=dict(body='#101012', wing='#101012', tip='#101012', tail='#101012', thighs='#101012', head='#2a7ad8', neck='#2a6ad0', casque='#6a5a40',
                      wattle='#d81e1e', beak='#2a2420', leg='#5a5a50', eye='#c87a20', claw='#1a1814')),
        notes='A big black bird with a bright blue neck, red wattles and a horn-like casque; charges and kicks with dagger claws.')


# --------------------------------------------------------------------- snakes and other long bodies

def snake_behave(temper='defensive', moves='walk', health=20, damage=10, speed=1.6, aggression=50, sight=12, voice='snake-hiss', pitch=1.0, pain=0.4, blood='blood'):
    return dict(temper=temper, moves=moves, stats=dict(health=health, damage=damage, speed=speed, aggression=aggression, sight=sight),
                voice=voice, pitch=pitch, pain=pain, blood=blood, stride_f=0.14)


SNAKE_COL = dict(mouth='#c98a8c', tongue='#3a1418', fang='#f0ece0', eye='#120e08')

species('snake', 'reptiles', 'snake', 'Snake', 'Reptiles', ['snake', 'reptile', 'grass', 'wild'], ['survival', 'horror', 'urban'],
        ('model', 1.0), snake_behave('skittish', health=10, damage=3, speed=1.6, aggression=25),
        dict(segs=22, girth=0.032, pattern='spots', head=('oval', 2.8, 1.35, 0.9),
             col=dict(SNAKE_COL, body='#5b6a38', belly='#cfcab0', mark='#24261a', collar='#e6cf4a', head='#56653a')),
        notes='A harmless olive grass snake with a yellow collar; slithers away from you.')
species('cobra', 'reptiles', 'snake', 'Cobra', 'Reptiles', ['snake', 'cobra', 'venomous', 'reptile', 'desert'], ['survival', 'ancient', 'horror'],
        ('model', 1.9), snake_behave('defensive', health=24, damage=16, speed=1.8, aggression=65, sight=12),
        dict(segs=24, girth=0.03, hood=True, head=('oval', 2.9, 1.4, 0.95), wave=(0.5, 42),
             col=dict(SNAKE_COL, body='#5e4a2c', belly='#d8c69a', head='#4e3d24', hood='#5a4628', hood_front='#d2bd88', hood_mark='#16120c')),
        notes='Rears up and spreads its hood before it strikes; venomous bite.')
species('python', 'reptiles', 'snake', 'Python', 'Reptiles', ['snake', 'python', 'constrictor', 'jungle', 'big'], ['survival', 'horror', 'fantasy'],
        ('model', 4.0), snake_behave('defensive', health=90, damage=14, speed=1.1, aggression=45, sight=10, pitch=0.7),
        dict(segs=26, girth=0.036, pattern='saddles', period=2, head=('oval', 2.7, 1.45, 0.85), wave=(0.55, 40), idle_raise=10,
             col=dict(SNAKE_COL, body='#4e4a24', belly='#d6cc9a', mark='#14100a', mark2='#9a8640', head='#48441f', head_mark='#14100a')),
        notes='A huge patterned constrictor; slow, strikes and bites hard when cornered.')
species('boa', 'reptiles', 'snake', 'Boa', 'Reptiles', ['snake', 'boa', 'constrictor', 'jungle'], ['survival', 'fantasy'],
        ('model', 2.6), snake_behave('defensive', health=60, damage=11, speed=1.2, aggression=40, sight=10, pitch=0.8),
        dict(segs=24, girth=0.038, pattern='saddles', period=2, head=('oval', 2.6, 1.4, 0.85), wave=(0.55, 40), idle_raise=10,
             col=dict(SNAKE_COL, body='#a39a86', belly='#e2d8bc', mark='#4a1a12', mark2='#8e3422', head='#8a826e', head_mark='#4a1a12')),
        notes='Pale with red-brown saddles; a heavy constrictor.')
species('giant_snake', 'reptiles', 'snake', 'Giant snake', 'Reptiles', ['snake', 'giant', 'anaconda', 'constrictor', 'swamp', 'jungle', 'threat'],
        ['survival', 'horror', 'fantasy'],
        ('model', 9.0), snake_behave('hostile', health=220, damage=26, speed=1.5, aggression=85, sight=14, pitch=0.5),
        dict(segs=30, girth=0.04, pattern='spots', period=2, head=('oval', 2.9, 1.5, 0.85), wave=(0.55, 40), idle_raise=14,
             col=dict(SNAKE_COL, body='#4a5a2a', belly='#c8c088', mark='#121408', mark2='#6a6a30', head='#46542a', head_mark='#121408')),
        notes='A huge olive-green swamp snake with black spots, as long as a bus; it hunts people, strikes and crushes.')
species('rattlesnake', 'reptiles', 'snake', 'Rattlesnake', 'Reptiles', ['snake', 'rattlesnake', 'venomous', 'desert', 'viper'], ['survival', 'urban'],
        ('model', 1.4), snake_behave('defensive', health=20, damage=15, speed=1.4, aggression=60, sight=10, voice='rattle'),
        dict(segs=22, girth=0.04, pattern='diamonds', period=2, rattle=True, head=('tri', 2.5, 1.55, 0.85),
             col=dict(SNAKE_COL, body='#8a7a57', belly='#d9cca4', mark='#3b2f1f', mark2='#cdbd92', head='#7a6a48', rattle='#c8b58c')),
        notes='Diamond-backed desert snake that raises its rattling tail; venomous strike.')
species('viper', 'reptiles', 'snake', 'Viper', 'Reptiles', ['snake', 'viper', 'adder', 'venomous', 'forest'], ['survival', 'horror'],
        ('model', 0.75, 1.2), snake_behave('defensive', health=14, damage=13, speed=1.2, aggression=60, sight=8, pitch=1.2),
        dict(segs=20, girth=0.045, pattern='diamonds', period=1, head=('tri', 2.3, 1.6, 0.8), tailf=0.22, wave=(0.5, 40),
             col=dict(SNAKE_COL, body='#8e8977', belly='#c6c0a8', mark='#1d1b17', mark2='#5d584a', head='#7d7865', eye='#8a3010')),
        notes='Short and stout, a broad arrow-shaped head and a dark zigzag back; quick venomous strike.')
species('mamba', 'reptiles', 'snake', 'Mamba', 'Reptiles', ['snake', 'mamba', 'venomous', 'fast', 'savanna'], ['survival'],
        ('model', 2.6), snake_behave('defensive', health=20, damage=18, speed=3.2, aggression=70, sight=14),
        dict(segs=26, girth=0.022, head=('oval', 3.2, 1.25, 0.95), wave=(0.45, 44), idle_raise=22,
             col=dict(SNAKE_COL, body='#6b6a55', belly='#b9b59b', head='#62614c', mouth='#141210')),
        notes='Long, slender and olive-grey with an inky black mouth; very fast, holds its head high.')
species('sea_snake', 'reptiles', 'snake', 'Sea snake', 'Reptiles', ['snake', 'sea', 'ocean', 'venomous', 'swimming', 'banded'], ['survival'],
        ('model', 1.3), snake_behave('passive', 'swim', health=14, damage=12, speed=1.6, aggression=30, sight=10),
        dict(segs=22, girth=0.032, pattern='bands', period=2, paddle=True, blunt_tail=True, head=('oval', 2.4, 1.2, 0.85), idle_raise=4,
             col=dict(SNAKE_COL, body='#a7bccb', belly='#d6dee2', mark='#15171d', head='#1a1c22')),
        notes='Banded black and pale blue, with a flat paddle tail; swims, bites only when grabbed.')
species('caecilian', 'reptiles', 'snake', 'Caecilian', 'Amphibians', ['amphibian', 'caecilian', 'legless', 'burrowing', 'jungle'], ['survival'],
        ('model', 0.5, 1.4), snake_behave('passive', health=6, damage=2, speed=0.8, aggression=10, sight=4, voice='squelch', pitch=1.2),
        dict(segs=20, girth=0.045, pattern='rings', head=('blunt', 1.6, 2.0, 1.8), blunt_tail=True, tailf=0.15, eye=0.1, tongue=False,
             fangs=False, attack='bite', idle_raise=6, wave=(0.6, 34), neck=0.0,
             col=dict(body='#4b4459', belly='#6c6478', mark='#2b2735', head='#4b4459', eye='#0e0c10', mouth='#8a5a62')),
        notes='A legless burrowing amphibian, purple-grey and ringed like a big earthworm.')

species('eel', 'marine', 'snake', 'Eel', 'Fish', ['fish', 'eel', 'river', 'sea', 'swimming'], ['survival', 'horror'],
        ('model', 1.0), snake_behave('passive', 'swim', health=12, damage=4, speed=1.8, aggression=20, sight=8, voice='fish'),
        dict(segs=22, girth=0.032, fins=0.026, head=('oval', 3.0, 1.3, 0.95), tongue=False, fangs=False, attack='bite', idle_raise=3, wave=(0.5, 40),
             col=dict(body='#4b4a2e', belly='#c9c19a', head='#45442a', fin='#5d5838', eye='#151208', mouth='#8a6a5a')),
        notes='A slim olive eel with a long fin down its back; swims with a wave of its whole body.')
species('moray_eel', 'marine', 'snake', 'Moray eel', 'Fish', ['fish', 'eel', 'moray', 'reef', 'swimming'], ['survival', 'horror'],
        ('model', 1.8), snake_behave('defensive', 'swim', health=40, damage=12, speed=1.6, aggression=55, sight=8, voice='fish', pitch=0.7),
        dict(segs=22, girth=0.045, fins=0.03, pattern='spots', head=('oval', 2.8, 1.25, 1.05), tongue=False, fangs=True, attack='strike', idle_raise=3,
             wave=(0.55, 36), belly=False,
             col=dict(body='#7d7f34', mark='#2a2b12', head='#717330', fin='#6a6c2c', eye='#e0d050', mouth='#d8c8b0', fang='#f2efe6')),
        notes='A thick, spotted reef eel with a gaping mouth full of teeth; bites hard if you get close.')

species('worm', 'insects', 'snake', 'Worm', 'Worms and snails', ['worm', 'earthworm', 'soil', 'small'], ['survival', 'horror'],
        ('model', 0.2, 2.2), snake_behave('passive', health=2, damage=0, speed=0.3, aggression=0, sight=3, voice='squelch', pitch=1.6, blood='ichor'),
        dict(segs=20, girth=0.05, pattern='rings', head=('blunt', 1.4, 2.0, 1.8), blunt_tail=True, tailf=0.2, neck=0.0, eye=0.0, tongue=False,
             fangs=False, attack='bite', idle_raise=8, wave=(0.7, 30),
             extras_seg={6: 'band', 7: 'band', 8: 'band'},
             col=dict(body='#c47c78', belly='#d9a09a', mark='#9a5856', band='#d89a90', head='#c47c78', eye='#000000', mouth='#7a3a3a')),
        notes='A pink earthworm; wriggles along the ground. Harmless.')
species('centipede', 'insects', 'snake', 'Centipede', 'Many-legged', ['centipede', 'arthropod', 'venomous', 'small', 'cave'], ['horror', 'survival'],
        ('model', 0.2, 2.5), snake_behave('defensive', health=5, damage=4, speed=2.6, aggression=55, sight=6, voice='insect-click', pitch=1.4, blood='ichor'),
        dict(segs=18, girth=0.04, flat=0.55, legs=1, leg_len=3.2, forcipules=True, antennae=0.14, head=('blunt', 1.4, 2.2, 1.2), neck=0.0, tailf=0.12,
             blunt_tail=True, eye=0.0, tongue=False, fangs=False, attack='bite', idle_raise=6, wave=(0.8, 22), pattern='rings',
             col=dict(body='#8c3a1c', belly='#a5552a', mark='#4a1c0e', head='#6a2a12', leg='#d6a040', fang='#3a1a0a', eye='#000000', mouth='#2a120a')),
        notes='Flat, red-brown, a yellow leg on every segment and poison claws by its head; quick, bites if bothered.')
species('millipede', 'insects', 'snake', 'Millipede', 'Many-legged', ['millipede', 'arthropod', 'small', 'forest', 'cave'], ['survival', 'horror'],
        ('model', 0.18, 2.5), snake_behave('passive', health=4, damage=1, speed=0.6, aggression=5, sight=4, voice='insect-click', pitch=1.2, blood='ichor'),
        dict(segs=24, girth=0.05, flat=0.92, legs=2, leg_len=1.5, antennae=0.06, head=('blunt', 1.3, 2.0, 1.7), neck=0.0, tailf=0.12, blunt_tail=True,
             eye=0.0, tongue=False, fangs=False, attack='bite', idle_raise=6, wave=(0.9, 18), pattern='rings',
             col=dict(body='#2c1d17', belly='#3a2a20', mark='#6a3a1e', head='#24160f', leg='#c86b2c', eye='#000000', mouth='#1a0e0a')),
        notes='A glossy dark millipede on a ripple of orange legs; slow and harmless.')


# --------------------------------------------------------------------- lizards, crocodilians, salamanders

def rept_behave(temper='passive', moves='walk', health=10, damage=3, speed=1.6, aggression=30, sight=10, voice='lizard', pitch=1.0, pain=0.4,
                blood='blood', stride_f=0.09, **kw):
    return dict(temper=temper, moves=moves, stats=dict(health=health, damage=damage, speed=speed, aggression=aggression, sight=sight),
                voice=voice, pitch=pitch, pain=pain, blood=blood, stride_f=stride_f, **kw)


CROC = dict(segs=20, girth=0.078, flat=0.52, tailf=0.55, neck=0.04, head=('croc', 2.2, 1.45, 0.8), snout=0.16, teeth=9, eye=0.12,
            legs=(0.12, 0.37, 0.06, 0.055, 0.04, 0.015), hind_scale=1.2, stand=0.55, scutes=True, wave=(1.4, 12), idle_raise=3, gape=52,
            stride=0.8, palette=(12, 44))
CROC_COL = dict(mouth='#d99a8c', tooth='#ece6d0', eye='#c9b540', claw='#26261e')

species('crocodile', 'reptiles', 'sprawl', 'Crocodile', 'Reptiles', ['crocodile', 'reptile', 'river', 'swamp', 'predator'], ['survival', 'ancient', 'horror'],
        ('model', 4.5), rept_behave('hostile', health=160, damage=32, speed=2.2, aggression=75, sight=16, voice='croc', pitch=0.8, pain=0.2),
        dict(CROC, col=dict(CROC_COL, body='#4f5735', belly='#c6c09a', scute='#3b4126', head='#4a5232')),
        notes='Olive, armoured, a narrow V snout with its teeth showing; lunges with its jaws wide.')
species('alligator', 'reptiles', 'sprawl', 'Alligator', 'Reptiles', ['alligator', 'reptile', 'swamp', 'river', 'predator'], ['survival', 'horror'],
        ('model', 4.0), rept_behave('defensive', health=140, damage=28, speed=2.0, aggression=60, sight=14, voice='croc', pitch=0.75, pain=0.2),
        dict(CROC, head=('croc', 2.1, 1.55, 0.8), snout=0.3, teeth=6, col=dict(CROC_COL, body='#2c2f26', belly='#cfc7a7', scute='#22251d', head='#2a2d24')),
        notes='Almost black, with a broad rounded snout; bites hard when you come too close.')
species('caiman', 'reptiles', 'sprawl', 'Caiman', 'Reptiles', ['caiman', 'reptile', 'river', 'jungle'], ['survival'],
        ('model', 2.2), rept_behave('defensive', health=70, damage=18, speed=2.2, aggression=60, sight=12, voice='croc', pitch=1.0, pain=0.3),
        dict(CROC, head=('croc', 2.0, 1.45, 0.88), snout=0.22, teeth=7, pattern='crossbands',
             col=dict(CROC_COL, body='#4b4834', belly='#c8c0a0', scute='#35321f', head='#47432f', mark='#2d2b1f', eye='#d2a63a')),
        notes='A smaller banded crocodilian with a bony ridge between the eyes.')
species('gharial', 'reptiles', 'sprawl', 'Gharial', 'Reptiles', ['gharial', 'crocodilian', 'reptile', 'river'], ['survival'],
        ('model', 5.0), rept_behave('defensive', health=120, damage=14, speed=1.6, aggression=30, sight=12, voice='croc', pitch=0.7, pain=0.2),
        dict(CROC, head=('gharial', 3.8, 1.25, 0.72), teeth=14, girth=0.06, col=dict(CROC_COL, body='#6b6d58', belly='#d1cdb6', scute='#55574a', head='#666853')),
        notes='A long, grey-green river crocodilian with a needle-thin snout ending in a knob.')

LIZ = dict(segs=18, girth=0.05, flat=0.6, tailf=0.6, head=('lizard', 2.8, 1.6, 0.95), legs=(0.1, 0.38, 0.08, 0.07, 0.045, 0.01), stand=0.45)
LIZ_COL = dict(eye='#1a1408', mouth='#c48a7a', claw='#2a2418')

species('lizard', 'reptiles', 'sprawl', 'Lizard', 'Reptiles', ['lizard', 'reptile', 'small', 'wall', 'desert'], ['survival', 'urban', 'ancient'],
        ('model', 0.25, 2.0), rept_behave('skittish', health=4, damage=1, speed=2.6, aggression=10, sight=8, pitch=1.4),
        dict(LIZ, pattern='spots', col=dict(LIZ_COL, body='#7a6a3e', mark='#3a321c', belly='#cfc49a', head='#6e5f36')),
        notes='A small brown spotted lizard that darts away.')
species('gecko', 'reptiles', 'sprawl', 'Gecko', 'Reptiles', ['gecko', 'lizard', 'reptile', 'small', 'night'], ['survival', 'urban'],
        ('model', 0.2, 2.0), rept_behave('skittish', health=3, damage=1, speed=2.8, aggression=5, sight=8, voice='gecko', pitch=1.4),
        dict(LIZ, head=('lizard', 2.5, 1.95, 1.05), eye=0.34, toe_pads=True, claws=False, flat=0.55, pattern='crossbands', blunt_tail=False,
             col=dict(LIZ_COL, body='#cdbb8e', mark='#7a6440', belly='#e4d8b8', head='#c8b689', eye_ring='#c8a858', eye='#2a2214')),
        notes='Pale and banded, with big eyes and padded toes.')
species('iguana', 'reptiles', 'sprawl', 'Iguana', 'Reptiles', ['iguana', 'lizard', 'reptile', 'jungle', 'green'], ['survival'],
        ('model', 1.5), rept_behave('passive', health=20, damage=5, speed=1.6, aggression=25, sight=10, pitch=0.8),
        dict(LIZ, girth=0.048, head=('lizard', 2.6, 1.5, 1.2), spines=0.03, dewlap=1.0, pattern='tailbands', period=2, stand=0.55, tailf=0.64,
             legs=(0.1, 0.34, 0.075, 0.065, 0.045, 0.0095),
             col=dict(LIZ_COL, body='#5f8b3b', belly='#a9c07a', mark='#2e4a22', head='#6a9442', spine='#8aa860', dewlap='#7aa04a', eye='#c86020')),
        notes='Big and green, a crest of spines down its back, a dewlap and a banded tail; calm.')
species('chameleon', 'reptiles', 'sprawl', 'Chameleon', 'Reptiles', ['chameleon', 'lizard', 'reptile', 'jungle', 'tree'], ['survival', 'fantasy'],
        ('model', 0.45, 1.6), rept_behave('passive', health=6, damage=2, speed=0.4, aggression=20, sight=10, pitch=1.3, stride_f=0.05,
                                          attacks=[bite(0.7, cooldown=1.6, wind=0.35, hit=0.2)]),
        dict(segs=20, girth=0.07, flat=1.35, neck=0.0, tailf=0.5, head=('chameleon', 2.3, 1.25, 1.5), casque=True, curl_tail=True, ground_until=0.62,
             attack='tongue', tongue='long', toes=2, claws=False, splay=0.45, leg_root=0.45, stand=1.0, spines=0.01, pattern='stripes', eye=0.26,
             legs=(0.12, 0.36, 0.09, 0.09, 0.035, 0.011), hind_scale=1.0, wave=(1.4, 6), idle_raise=4,
             col=dict(body='#57a83c', belly='#c9d36a', mark='#e8dc58', head='#62b046', spine='#7ac058', eye='#141008', mouth='#d68a8a',
                      tongue='#e07a90', leg='#4e9a36')),
        notes='Tall and flat-sided, a helmeted head, turret eyes and a curled tail; walks slowly and shoots its tongue.')
species('monitor_lizard', 'reptiles', 'sprawl', 'Monitor lizard', 'Reptiles', ['monitor', 'lizard', 'reptile', 'river'], ['survival', 'ancient'],
        ('model', 1.8), rept_behave('defensive', health=50, damage=12, speed=2.6, aggression=55, sight=14, voice='lizard-hiss', pitch=0.7),
        dict(LIZ, girth=0.055, neck=0.14, head=('lizard', 3.0, 1.35, 0.9), tongue='fork', pattern='spots', stand=0.55,
             legs=(0.12, 0.38, 0.075, 0.07, 0.045, 0.011),
             col=dict(LIZ_COL, body='#3b3a2c', mark='#c9b04c', belly='#a8a07a', head='#36352a', tongue='#b46c86')),
        notes='Dark with rows of yellow spots, a long neck and a flicking forked tongue.')
species('komodo_dragon', 'reptiles', 'sprawl', 'Komodo dragon', 'Reptiles', ['komodo', 'monitor', 'lizard', 'reptile', 'predator', 'island'], ['survival', 'ancient', 'fantasy'],
        ('model', 2.8), rept_behave('hostile', health=110, damage=22, speed=2.2, aggression=70, sight=16, voice='lizard-hiss', pitch=0.55, pain=0.25),
        dict(LIZ, girth=0.07, neck=0.1, head=('lizard', 2.6, 1.5, 0.95), tongue='fork', stand=0.55, flat=0.62, tailf=0.52,
             legs=(0.12, 0.4, 0.075, 0.07, 0.045, 0.014),
             col=dict(LIZ_COL, body='#6a604e', belly='#857b65', head='#645a49', tongue='#e2c03c', claw='#1c1a16')),
        notes='A huge heavy grey-brown monitor with a yellow forked tongue; hunts you down.')
species('skink', 'reptiles', 'sprawl', 'Skink', 'Reptiles', ['skink', 'lizard', 'reptile', 'small'], ['survival'],
        ('model', 0.22, 2.0), rept_behave('skittish', health=4, damage=1, speed=2.4, aggression=5, sight=8, pitch=1.4),
        dict(LIZ, girth=0.06, flat=0.7, stand=0.25, head=('lizard', 2.2, 1.4, 0.9), legs=(0.12, 0.4, 0.05, 0.045, 0.03, 0.009), pattern='stripes', blue_tail=True,
             col=dict(LIZ_COL, body={'c': '#4a3a28', 'rough': 0.25}, mark='#d8c090', belly='#b0a080', head='#4a3a28', tail={'c': '#3a6ec8', 'rough': 0.25})),
        notes='Glossy and short-legged, striped, with a bright blue tail.')
species('anole', 'reptiles', 'sprawl', 'Anole', 'Reptiles', ['anole', 'lizard', 'reptile', 'small', 'green'], ['survival', 'urban'],
        ('model', 0.18, 2.2), rept_behave('skittish', health=3, damage=1, speed=2.6, aggression=5, sight=8, pitch=1.5),
        dict(LIZ, girth=0.04, head=('lizard', 3.3, 1.6, 0.95), dewlap=0.9, dewlap_part=True, legs=(0.1, 0.38, 0.09, 0.08, 0.045, 0.008),
             col=dict(LIZ_COL, body='#5cbc4a', belly='#b8e0a0', head='#58b446', dewlap='#f05a7a')),
        notes='A slim bright-green lizard that flashes a pink throat fan.')
species('salamander', 'reptiles', 'sprawl', 'Salamander', 'Amphibians', ['salamander', 'amphibian', 'forest', 'small', 'poison'], ['survival', 'fantasy'],
        ('model', 0.2, 2.2), rept_behave('passive', health=5, damage=1, speed=0.8, aggression=5, sight=6, voice='squelch', pitch=1.2),
        dict(LIZ, girth=0.07, flat=0.68, tailf=0.5, head=('round', 1.8, 2.0, 1.0), pattern='spots', claws=False, toes=4, stand=0.35,
             legs=(0.12, 0.42, 0.065, 0.055, 0.035, 0.012), eye=0.24,
             col=dict(body={'c': '#18161c', 'rough': 0.3}, mark='#f2c21e', belly='#2a2630', head={'c': '#1a181e', 'rough': 0.3}, eye='#0a0a0a', mouth='#b07070')),
        notes='Glossy black with bright yellow spots; slow and harmless.')
species('newt', 'reptiles', 'sprawl', 'Newt', 'Amphibians', ['newt', 'amphibian', 'pond', 'small'], ['survival'],
        ('model', 0.12, 3.0), rept_behave('passive', health=3, damage=1, speed=0.8, aggression=5, sight=6, voice='squelch', pitch=1.4),
        dict(LIZ, girth=0.06, flat=0.66, tailf=0.5, head=('round', 1.9, 1.7, 0.9), pattern='spots', tail_fin=0.03, claws=False, toes=4, stand=0.35,
             legs=(0.12, 0.42, 0.06, 0.05, 0.032, 0.011), eye=0.26,
             col=dict(body='#5a4a2e', belly='#e57a1c', mark='#2a2214', head='#55452a', fin='#6a5838', eye='#d0a020', mouth='#b07070')),
        notes='Small and brown with an orange belly and a crested tail.')
species('axolotl', 'reptiles', 'sprawl', 'Axolotl', 'Amphibians', ['axolotl', 'amphibian', 'lake', 'water', 'pink'], ['survival', 'fantasy'],
        ('model', 0.25, 2.0), rept_behave('passive', 'swim', health=5, damage=1, speed=0.8, aggression=5, sight=6, voice='squelch', pitch=1.3),
        dict(LIZ, girth=0.07, flat=0.75, tailf=0.5, head=('round', 2.1, 2.6, 1.25), gills=True, tail_fin=0.05, claws=False, toes=4, stand=0.3, eye=0.16,
             legs=(0.13, 0.44, 0.06, 0.05, 0.03, 0.009),
             col=dict(body='#efb0b8', belly='#f6c8cc', head='#f0b4bc', gill='#d84a6a', fin='#f4c4ca', eye='#1a1010', mouth='#c86a7a')),
        notes='Pink, with feathery red gills, a wide smiling head and a finned tail; swims slowly.')


# --------------------------------------------------------------------- fish and sharks

def fish_behave(temper='passive', health=8, damage=2, speed=2.0, aggression=20, sight=10, voice='fish', pitch=1.0, pain=0.5, stride_f=0.18, blood='blood', **kw):
    return dict(temper=temper, moves='swim', stats=dict(health=health, damage=damage, speed=speed, aggression=aggression, sight=sight),
                voice=voice, pitch=pitch, pain=pain, blood=blood, stride_f=stride_f, **kw)


SHARK_PROF = ((0.0, 0.015, 0.018, 0.004), (0.06, 0.055, 0.055, 0.006), (0.24, 0.1, 0.11, 0.008), (0.45, 0.1, 0.11, 0.008), (0.75, 0.055, 0.058, 0.006), (1.0, 0.022, 0.028, 0.01))
SHARK = dict(segs=8, tailf=0.2, prof=SHARK_PROF, tail=('shark', 0.2), shark=True, gills=5, teeth=14, gape=42, eye=(0.07, 0.008),
             dorsal=((0.32, 0.47, 0.13, 'shark'), (0.8, 0.84, 0.03, 'tri')), anal=((0.82, 0.87, 0.025, 'tri'),), pectoral=(0.27, 0.2, 0.075, 38),
             pelvic=(0.62, 0.05), swim_amp=16, palette=(10, 40))
SHARK_COL = dict(mouth='#6e2626', tooth='#f2efe6', eye='#050505', gill='#383d44')

species('great_white_shark', 'marine', 'fish', 'Great white shark', 'Sharks', ['shark', 'great white', 'ocean', 'predator', 'big'], ['survival', 'horror'],
        ('model', 5.0), fish_behave('hostile', health=200, damage=35, speed=3.5, aggression=80, sight=20, voice='shark', pitch=0.7, pain=0.2),
        dict(SHARK, col=dict(SHARK_COL, body='#6a727b', belly='#e6e6e0', fin='#616973')),
        notes='Grey above and white below, a tall dorsal fin and rows of teeth; hunts anything in the water.')
species('reef_shark', 'marine', 'fish', 'Reef shark', 'Sharks', ['shark', 'reef', 'blacktip', 'ocean'], ['survival'],
        ('model', 1.8), fish_behave('defensive', health=60, damage=14, speed=3.6, aggression=55, sight=16, voice='shark', pitch=1.0, pain=0.3),
        dict(SHARK, teeth=10, col=dict(SHARK_COL, body='#7e858c', belly='#e8e8e4', fin='#7a8188', tailfin='#2c2e33')),
        notes='A sleek grey reef shark with a dark-tipped tail; circles and bites if crowded.')
species('tiger_shark', 'marine', 'fish', 'Tiger shark', 'Sharks', ['shark', 'tiger', 'striped', 'ocean', 'predator'], ['survival', 'horror'],
        ('model', 4.2), fish_behave('hostile', health=170, damage=30, speed=3.2, aggression=75, sight=18, voice='shark', pitch=0.75, pain=0.2),
        dict(SHARK, pattern='bars', prof=((0.0, 0.03, 0.025, 0.003),) + SHARK_PROF[1:],
             col=dict(SHARK_COL, body='#6f6a58', belly='#e2ded0', mark='#47432f', fin='#656050')),
        notes='Brown-grey with dark stripes across its back and a blunt snout; eats anything.')
species('hammerhead_shark', 'marine', 'fish', 'Hammerhead shark', 'Sharks', ['shark', 'hammerhead', 'ocean'], ['survival'],
        ('model', 4.0), fish_behave('defensive', health=150, damage=24, speed=3.2, aggression=50, sight=18, voice='shark', pitch=0.8, pain=0.25),
        dict(SHARK, hammer=0.3, dorsal=((0.3, 0.44, 0.17, 'shark'), (0.8, 0.84, 0.03, 'tri')), col=dict(SHARK_COL, body='#7a7768', belly='#e4e2d8', fin='#706d5f')),
        notes='A bronze-grey shark with a wide hammer-shaped head and a very tall dorsal fin.')
species('whale_shark', 'marine', 'fish', 'Whale shark', 'Sharks', ['shark', 'whale shark', 'giant', 'ocean', 'spotted'], ['survival'],
        ('model', 12.0), fish_behave('passive', health=600, damage=10, speed=1.2, aggression=5, sight=14, voice='shark', pitch=0.4, pain=0.05),
        dict(SHARK, teeth=0, gills=5, pattern='spots', gape=20, dorsal=((0.36, 0.5, 0.09, 'shark'), (0.78, 0.82, 0.03, 'tri')),
             prof=((0.0, 0.06, 0.03, 0.0), (0.06, 0.1, 0.06, 0.004), (0.24, 0.12, 0.1, 0.008), (0.45, 0.11, 0.1, 0.008), (0.75, 0.055, 0.058, 0.006), (1.0, 0.022, 0.028, 0.01)),
             col=dict(SHARK_COL, body='#3d4e62', belly='#d6dbd8', mark='#dfe4e2', fin='#3a4a5c')),
        notes='The biggest fish: a slow, gentle giant, dark blue with white spots and a wide flat head.')

species('swordfish', 'marine', 'fish', 'Swordfish', 'Fish', ['fish', 'swordfish', 'ocean', 'bill'], ['survival'],
        ('model', 3.0), fish_behave('defensive', health=60, damage=16, speed=3.6, aggression=40, sight=16, pitch=0.8, pain=0.3),
        dict(segs=8, tailf=0.16, bill=0.32, tail=('lunate', 0.17), dorsal=((0.12, 0.24, 0.13, 'shark'),), anal=((0.78, 0.84, 0.03, 'tri'),),
             prof=((0.0, 0.03, 0.04, 0.0), (0.1, 0.07, 0.085, 0.0), (0.35, 0.08, 0.1, 0.0), (0.7, 0.05, 0.06, 0.0), (1.0, 0.02, 0.025, 0.0)),
             pectoral=(0.2, 0.12, 0.04, 40), pelvic=None, eye=(0.05, 0.016), swim_amp=14,
             col=dict(body='#3b3f5c', belly='#c9ccd5', fin='#33364c', bill='#2f3248', eye='#0a0a10', eye_ring='#c0c4cc', mouth='#2a2030')),
        notes='Dark purple-grey above, silver below, with a long flat sword of a bill and a crescent tail.')
species('marlin', 'marine', 'fish', 'Marlin', 'Fish', ['fish', 'marlin', 'ocean', 'bill', 'sail'], ['survival'],
        ('model', 3.5), fish_behave('defensive', health=70, damage=16, speed=3.8, aggression=35, sight=16, pitch=0.8, pain=0.3),
        dict(segs=8, tailf=0.16, bill=0.2, tail=('lunate', 0.18), dorsal=((0.1, 0.6, 0.12, 'sail'),), anal=((0.75, 0.82, 0.04, 'tri'),), pattern='bars',
             prof=((0.0, 0.03, 0.04, 0.0), (0.1, 0.065, 0.085, 0.0), (0.35, 0.075, 0.1, 0.0), (0.7, 0.045, 0.06, 0.0), (1.0, 0.02, 0.025, 0.0)),
             pectoral=(0.2, 0.13, 0.035, 45), pelvic=None, eye=(0.05, 0.016), swim_amp=14,
             col=dict(body='#25386a', belly='#d4dae4', mark='#6d8fd0', fin='#22325e', bill='#22325e', eye='#0a0a10', eye_ring='#c0c4cc', mouth='#2a2030')),
        notes='Deep blue with pale blue bars, a pointed bill and a long sail of a back fin.')
species('tuna', 'marine', 'fish', 'Tuna', 'Fish', ['fish', 'tuna', 'ocean', 'fast'], ['survival'],
        ('model', 2.0), fish_behave('passive', health=40, damage=6, speed=3.8, aggression=15, sight=14, pitch=0.9),
        dict(segs=8, tailf=0.17, tail=('lunate', 0.17), dorsal=((0.3, 0.42, 0.08, 'tri'), (0.55, 0.62, 0.07, 'tri')), anal=((0.56, 0.62, 0.06, 'tri'),),
             prof=((0.0, 0.03, 0.035, 0.0), (0.1, 0.085, 0.095, 0.0), (0.4, 0.11, 0.12, 0.0), (0.75, 0.05, 0.06, 0.0), (1.0, 0.018, 0.022, 0.0)),
             pectoral=(0.24, 0.12, 0.03, 35), eye=(0.07, 0.018), swim_amp=12,
             col=dict(body='#1f2b4a', belly='#d8dce2', fin='#d6b23c', tailfin='#1f2b4a', eye='#0a0a10', eye_ring='#c8ccd0', mouth='#3a3040')),
        notes='A big, torpedo-shaped ocean fish, dark blue above and silver below, with yellow fins.')
species('fish', 'marine', 'fish', 'Fish', 'Fish', ['fish', 'perch', 'river', 'lake', 'common'], ['survival', 'fantasy'],
        ('model', 0.3, 1.8), fish_behave('skittish', health=4, damage=1, speed=2.4, aggression=5, sight=8, pitch=1.3),
        dict(segs=7, pattern='bars', tail=('fork', 0.18), dorsal=((0.2, 0.45, 0.12, 'tri'), (0.5, 0.68, 0.08, 'round')), anal=((0.62, 0.78, 0.06, 'round'),),
             prof=((0.0, 0.025, 0.035, -0.004), (0.1, 0.06, 0.1, 0.0), (0.35, 0.075, 0.13, 0.006), (0.7, 0.045, 0.07, 0.0), (1.0, 0.02, 0.035, 0.0)),
             col=dict(body='#8a8a3a', belly='#e8dcb0', mark='#3a3a1a', fin='#d8702a', tailfin='#c8802a', eye='#0a0a0a', eye_ring='#e0c040', mouth='#5a4030')),
        notes='An ordinary freshwater fish: olive-gold with dark bars and orange fins (a perch).')
species('salmon', 'marine', 'fish', 'Salmon', 'Fish', ['fish', 'salmon', 'river', 'sea'], ['survival'],
        ('model', 0.8, 1.2), fish_behave('skittish', health=10, damage=2, speed=3.0, aggression=10, sight=10, pitch=1.1),
        dict(segs=7, pattern='spots', tail=('square', 0.18), prof=((0.0, 0.02, 0.03, -0.004), (0.1, 0.055, 0.085, 0.0), (0.35, 0.07, 0.11, 0.008), (0.7, 0.045, 0.07, 0.0), (1.0, 0.02, 0.035, 0.0)),
             col=dict(body='#7d8c95', belly='#e8e2dc', mark='#1e2226', fin='#6c7880', eye='#0a0a0a', eye_ring='#d8d0c0', mouth='#5a4040')),
        notes='A silver river fish with a blue-grey back and small black spots.')
species('piranha', 'marine', 'fish', 'Piranha', 'Fish', ['fish', 'piranha', 'river', 'jungle', 'teeth'], ['survival', 'horror'],
        ('model', 0.3, 1.8), fish_behave('hostile', health=6, damage=6, speed=3.2, aggression=85, sight=10, pitch=1.4),
        dict(segs=6, teeth=7, gape=38, tail=('fork', 0.2), prof=((0.0, 0.03, 0.06, -0.02), (0.12, 0.07, 0.17, -0.01), (0.4, 0.075, 0.2, 0.0), (0.75, 0.045, 0.1, 0.01), (1.0, 0.02, 0.04, 0.0)),
             dorsal=((0.42, 0.6, 0.1, 'round'),), anal=((0.5, 0.82, 0.08, 'round'),), eye=(0.12, 0.035), pectoral=(0.22, 0.08, 0.04, 30),
             col=dict(body='#7d838b', belly='#c94a26', fin='#5a5e66', anal='#c94a26', mouth='#3a1414', tooth='#f2f0e8', eye='#c02010', eye_ring='#3a3030')),
        notes='A deep-bodied silver fish with a red belly and a mouth of sharp teeth; bites anything in the water.')
species('barracuda', 'marine', 'fish', 'Barracuda', 'Fish', ['fish', 'barracuda', 'reef', 'ocean', 'teeth'], ['survival'],
        ('model', 1.5), fish_behave('defensive', health=30, damage=12, speed=3.8, aggression=50, sight=14, pitch=1.0, pain=0.3),
        dict(segs=8, teeth=6, gape=34, tail=('fork', 0.16), pattern='bars', prof=((0.0, 0.015, 0.02, -0.004), (0.1, 0.035, 0.045, 0.0), (0.4, 0.045, 0.055, 0.0), (0.75, 0.03, 0.035, 0.0), (1.0, 0.014, 0.018, 0.0)),
             dorsal=((0.35, 0.42, 0.05, 'tri'), (0.68, 0.74, 0.04, 'tri')), anal=((0.68, 0.74, 0.035, 'tri'),), eye=(0.06, 0.012), pectoral=(0.22, 0.06, 0.02, 30),
             col=dict(body='#8b939a', belly='#e4e6e6', mark='#5c646c', fin='#6a7278', mouth='#3a2a2a', tooth='#f0eee8', eye='#101010', eye_ring='#d8d8c8')),
        notes='Long, silver and toothy, with faint dark bars; quick to bite.')
species('anglerfish', 'marine', 'fish', 'Anglerfish', 'Fish', ['fish', 'anglerfish', 'deep sea', 'lure', 'glow'], ['survival', 'horror'],
        ('model', 0.6, 1.6), fish_behave('defensive', health=20, damage=10, speed=1.0, aggression=50, sight=8, pitch=0.8, pain=0.3),
        dict(segs=6, teeth=9, gape=48, lure=0.22, tail=('round', 0.16), prof=((0.0, 0.08, 0.1, 0.0), (0.15, 0.17, 0.18, 0.01), (0.4, 0.17, 0.18, 0.02), (0.75, 0.07, 0.08, 0.01), (1.0, 0.03, 0.035, 0.0)),
             dorsal=((0.6, 0.75, 0.05, 'round'),), anal=((0.65, 0.78, 0.04, 'round'),), eye=(0.12, 0.018), pectoral=(0.4, 0.06, 0.05, 20), pelvic=None,
             col=dict(body='#2c2622', belly='#3a322c', fin='#3a322c', mouth='#1a0c0c', tooth='#e8e4d8', eye='#d8d8c8', eye_ring='#2c2622',
                      glow={'c': '#cfffe0', 'glow': '#a8ffd0', 'power': 6.0})),
        notes='A dark, round deep-sea fish with a huge toothy mouth and a glowing lure on a rod.')
species('lanternfish', 'marine', 'fish', 'Lanternfish', 'Fish', ['fish', 'lanternfish', 'deep sea', 'glow', 'small'], ['survival', 'scifi'],
        ('model', 0.12, 3.0), fish_behave('skittish', health=3, damage=1, speed=2.6, aggression=5, sight=8, pitch=1.5),
        dict(segs=6, pattern='glow', eye=(0.11, 0.04), tail=('fork', 0.2),
             col=dict(body='#2b303e', belly='#5a6070', fin='#3a4050', eye='#e8e8f0', eye_ring='#2b303e', mouth='#1a1a20',
                      glow={'c': '#bfe8ff', 'glow': '#7fd0ff', 'power': 5.0})),
        notes='A small dark deep-sea fish with big eyes and rows of glowing dots.')
species('clownfish', 'marine', 'fish', 'Clownfish', 'Fish', ['fish', 'clownfish', 'reef', 'small', 'orange'], ['survival'],
        ('model', 0.1, 3.5), fish_behave('skittish', health=3, damage=1, speed=2.0, aggression=5, sight=8, pitch=1.6),
        dict(segs=7, bands=((0.15, 0.24), (0.47, 0.58), (0.88, 1.0)), tail=('round', 0.18), dorsal=((0.25, 0.75, 0.1, 'round'),), anal=((0.6, 0.8, 0.07, 'round'),),
             prof=((0.0, 0.03, 0.05, -0.005), (0.12, 0.07, 0.13, 0.0), (0.4, 0.08, 0.16, 0.0), (0.75, 0.05, 0.09, 0.0), (1.0, 0.03, 0.05, 0.0)),
             pectoral=(0.28, 0.09, 0.06, 25), eye=(0.1, 0.03), palette=(20, 30),
             col=dict(body='#ef7414', belly='#f28a2c', band='#f6f3ec', fin='#ef7414', eye='#101010', eye_ring='#ef7414', mouth='#7a3010')),
        notes='Small, bright orange, with three white bands.')
species('lionfish', 'marine', 'fish', 'Lionfish', 'Fish', ['fish', 'lionfish', 'reef', 'venomous', 'spines'], ['survival'],
        ('model', 0.35, 2.0), fish_behave('defensive', health=8, damage=6, speed=1.2, aggression=40, sight=8, pitch=1.3),
        dict(segs=7, pattern='bars', spines=11, spine_len=0.22, fan_fins=0.22, tail=('round', 0.16), dorsal=(), anal=((0.62, 0.8, 0.07, 'round'),),
             prof=((0.0, 0.03, 0.05, -0.005), (0.12, 0.065, 0.11, 0.0), (0.4, 0.07, 0.13, 0.0), (0.75, 0.045, 0.07, 0.0), (1.0, 0.025, 0.04, 0.0)),
             pectoral=None, eye=(0.1, 0.03), palette=(20, 30),
             col=dict(body='#c55a44', belly='#e6c2b0', mark='#f3e7dc', fin='#d07a64', spine='#e9d8cc', eye='#200808', eye_ring='#c55a44', mouth='#6a2a20')),
        notes='Red and white striped, with a crown of long venomous spines and fan-like fins.')
species('pufferfish', 'marine', 'fish', 'Pufferfish', 'Fish', ['fish', 'pufferfish', 'reef', 'poison', 'spines'], ['survival'],
        ('model', 0.4, 2.0), fish_behave('defensive', health=8, damage=4, speed=1.0, aggression=30, sight=8, pitch=1.3),
        dict(segs=6, pattern='spots', puff=0.16, tail=('round', 0.16), dorsal=((0.7, 0.8, 0.06, 'round'),), anal=((0.72, 0.82, 0.05, 'round'),),
             prof=((0.0, 0.05, 0.05, 0.0), (0.15, 0.1, 0.1, 0.0), (0.4, 0.11, 0.11, 0.0), (0.75, 0.06, 0.06, 0.0), (1.0, 0.025, 0.03, 0.0)),
             pectoral=(0.3, 0.07, 0.05, 20), pelvic=None, eye=(0.14, 0.03),
             col=dict(body='#a8995e', belly='#ece8d8', mark='#3d3622', fin='#bcae74', spine='#ece8d8', eye='#101010', eye_ring='#d8c870', mouth='#6a5a40')),
        notes='A round spotted fish that blows itself up into a spiky ball when threatened.')
species('grouper', 'marine', 'fish', 'Grouper', 'Fish', ['fish', 'grouper', 'reef', 'big'], ['survival'],
        ('model', 1.6), fish_behave('passive', health=50, damage=8, speed=1.4, aggression=20, sight=10, pitch=0.7),
        dict(segs=7, pattern='spots', gape=40, tail=('round', 0.18), dorsal=((0.25, 0.75, 0.06, 'round'),), anal=((0.62, 0.8, 0.06, 'round'),),
             prof=((0.0, 0.04, 0.05, -0.01), (0.12, 0.1, 0.12, 0.0), (0.4, 0.12, 0.14, 0.0), (0.75, 0.07, 0.08, 0.0), (1.0, 0.035, 0.045, 0.0)),
             pectoral=(0.3, 0.1, 0.07, 25), eye=(0.1, 0.018),
             col=dict(body='#6a5a42', belly='#a8987a', mark='#3c3224', fin='#5a4c38', eye='#101010', eye_ring='#c8b080', mouth='#4a3020')),
        notes='A big, heavy, mottled brown reef fish with a wide mouth; lazy.')


# --------------------------------------------------------------------- rays, cephalopods, jellyfish

species('manta_ray', 'marine', 'ray', 'Manta ray', 'Rays', ['ray', 'manta', 'ocean', 'giant'], ['survival'],
        ('span', 5.0), fish_behave('passive', health=150, damage=6, speed=1.8, aggression=5, sight=14, voice='fish', pitch=0.5, pain=0.1, stride_f=0.12),
        dict(disc='manta', span=2.4, horns=0.22, thick=0.06, tail=(0.45, 0.008), flap=(30, 0.9),
             col=dict(body='#24282e', belly='#e8e8e4', eye='#0a0a0a', mouth='#101010', tail='#24282e', mark='#3a4048')),
        notes='A huge black-and-white ray that flies slowly through the water on wide wings.')
species('stingray', 'marine', 'ray', 'Stingray', 'Rays', ['ray', 'stingray', 'ocean', 'sand', 'venomous'], ['survival'],
        ('model', 1.3, 1.3), fish_behave('defensive', health=30, damage=10, speed=1.6, aggression=40, sight=8, voice='fish', pitch=0.9, pain=0.3, stride_f=0.12,
                                        attacks=[bite(0.25, cooldown=1.4, wind=0.35, hit=0.2)]),
        dict(disc='round', span=1.0, thick=0.08, tail=(0.9, 0.012), barb=True, flap=(16, 1.1), eye=0.035,
             col=dict(body='#7a6a52', belly='#e6e0d0', eye='#1a1408', tail='#6a5c46', barb='#2a241c', mark='#5c4e3a')),
        notes='A flat round brown ray with a whip tail and a venomous barb; stings when stepped on.')
species('electric_ray', 'marine', 'ray', 'Electric ray', 'Rays', ['ray', 'electric', 'torpedo', 'ocean', 'shock'], ['survival', 'scifi'],
        ('model', 0.9, 1.4), fish_behave('defensive', health=25, damage=12, speed=1.2, aggression=40, sight=8, voice='zap', pitch=1.0, pain=0.3, stride_f=0.12,
                                        attacks=[bite(0.45, cooldown=2.2, wind=0.5, hit=0.25)]),
        dict(disc='round', span=1.0, thick=0.1, tail=(0.45, 0.03), tail_fins=True, zap=True, flap=(14, 1.1), eye=0.03,
             col=dict(body='#8b6e4e', belly='#e8dcc8', eye='#140c04', tail='#8b6e4e', mark='#5e4630')),
        notes='A round brown ray with a stout finned tail; gives a shock when touched.')

species('octopus', 'marine', 'ceph', 'Octopus', 'Cephalopods', ['octopus', 'cephalopod', 'ocean', 'tentacles'], ['survival', 'horror'],
        ('model', 1.0, 1.0), fish_behave('skittish', health=20, damage=4, speed=1.6, aggression=20, sight=10, voice='squelch', pitch=1.0, pain=0.4, stride_f=0.2),
        dict(kind='octopus', mantle=(0.15, 0.2, 0.15), head=0.11, arms=8, arm_len=0.6, arm_r=0.03, arm_segs=6, eye=0.03,
             col=dict(body='#b5523a', head='#b5523a', arm='#b5523a', sucker='#e8b8a0', eye='#d8c070', eye_ring='#a84a34')),
        notes='A red-brown octopus with eight curling arms; jets away and flattens when it dies.')
species('squid', 'marine', 'ceph', 'Squid', 'Cephalopods', ['squid', 'cephalopod', 'ocean', 'tentacles'], ['survival'],
        ('model', 0.6, 1.6), fish_behave('skittish', health=12, damage=3, speed=2.6, aggression=15, sight=10, voice='squelch', pitch=1.2, pain=0.4, stride_f=0.2),
        dict(kind='squid', mantle=(0.07, 0.3, 0.07), head=0.07, arms=8, arm_len=0.28, arm_r=0.016, arm_segs=5, tentacles=2, tent_len=0.5, fins=0.14, eye=0.026,
             col=dict(body='#e2b8a8', belly='#f2ded6', head='#e2b8a8', arm='#e2b8a8', fin='#e8c6b8', eye='#101010', eye_ring='#d8c8c0', mark='#c48876')),
        notes='A pale pink squid, arrow-shaped, with two long hunting tentacles.')
species('giant_squid', 'marine', 'ceph', 'Giant squid', 'Cephalopods', ['squid', 'giant', 'kraken', 'deep sea', 'tentacles'], ['survival', 'horror', 'fantasy'],
        ('model', 6.5), fish_behave('hostile', health=350, damage=30, speed=2.0, aggression=70, sight=18, voice='squelch', pitch=0.4, pain=0.1, stride_f=0.15,
                                     attacks=[bite(1.4, cooldown=1.6, wind=0.5, hit=0.25)]),
        dict(kind='squid', mantle=(0.07, 0.24, 0.07), head=0.075, arms=8, arm_len=0.42, arm_r=0.02, arm_segs=6, tentacles=2, tent_len=0.8, fins=0.1, eye=0.04,
             col=dict(body='#8a2a24', belly='#b8584c', head='#8a2a24', arm='#8a2a24', fin='#9a3a30', eye='#e8e0c0', eye_ring='#5a1814', sucker='#d89080')),
        notes='A deep-red giant squid with huge eyes and long tentacles that grab and crush.')
species('cuttlefish', 'marine', 'ceph', 'Cuttlefish', 'Cephalopods', ['cuttlefish', 'cephalopod', 'reef'], ['survival'],
        ('model', 0.35, 2.0), fish_behave('skittish', health=8, damage=2, speed=1.6, aggression=10, sight=10, voice='squelch', pitch=1.3, pain=0.4, stride_f=0.2),
        dict(kind='cuttle', mantle=(0.11, 0.24, 0.07), head=0.08, arms=8, arm_len=0.16, arm_r=0.018, arm_segs=4, tentacles=2, tent_len=0.22, skirt=True, eye=0.03,
             col=dict(body='#8a7656', belly='#ddd0b8', head='#8a7656', arm='#94805e', fin='#cbbba0', eye='#101010', eye_ring='#e0d0a0', mark='#5a4a36')),
        notes='A broad, mottled cephalopod with a rippling skirt fin and short arms.')
species('nautilus', 'marine', 'ceph', 'Nautilus', 'Cephalopods', ['nautilus', 'shell', 'cephalopod', 'deep sea', 'ancient'], ['survival', 'ancient'],
        ('model', 0.25, 2.0), fish_behave('passive', health=10, damage=1, speed=0.8, aggression=5, sight=8, voice='squelch', pitch=1.1, pain=0.3, stride_f=0.2),
        dict(kind='nautilus', mantle=(0.01, 0.01, 0.01), head=0.07, arms=14, arm_len=0.12, arm_r=0.008, arm_segs=3, shell=True, eye=0.02,
             col=dict(body='#d6c0a8', head='#c8a888', arm='#e0c8b0', shell='#efe6d6', mark='#a0522d', hood='#8a5a3a', eye='#101010', eye_ring='#c8a888')),
        notes='A striped coiled shell with a ring of little tentacles; drifts slowly.')

species('jellyfish', 'marine', 'jelly', 'Jellyfish', 'Jellyfish', ['jellyfish', 'ocean', 'sting', 'glow'], ['survival', 'horror'],
        ('model', 0.4, 1.6), fish_behave('passive', health=4, damage=5, speed=0.6, aggression=40, sight=4, voice='squelch', pitch=1.4, pain=0.2, blood='none', stride_f=0.4,
                                        attacks=[bite(0.15, cooldown=1.2, wind=0.3, hit=0.2)]),
        dict(bell=0.2, tentacles=14, tent_len=0.55, oral=4, oral_len=0.35,
             col=dict(body={'c': '#c8a8e8', 'glow': '#b090e0', 'power': 0.6, 'rough': 0.15}, inner='#e0d0f4', mark='#d878c8', rim='#e8b8f0',
                      tentacle={'c': '#d8c0f0', 'glow': '#c0a0f0', 'power': 0.5}, oral='#e8b8e8')),
        notes='A pale violet drifting bell with stinging tentacles; touching it hurts.')
species('box_jellyfish', 'marine', 'jelly', 'Box jellyfish', 'Jellyfish', ['jellyfish', 'box', 'ocean', 'venomous'], ['survival', 'horror'],
        ('model', 0.3, 2.0), fish_behave('defensive', health=4, damage=14, speed=1.0, aggression=60, sight=4, voice='squelch', pitch=1.6, pain=0.2, blood='none', stride_f=0.4,
                                        attacks=[bite(0.3, cooldown=1.2, wind=0.3, hit=0.2)]),
        dict(bell=0.15, height=1.1, tentacles=8, tent_len=0.9, oral=0, segs=7,
             col=dict(body={'c': '#c8e4ec', 'glow': '#a0d0e0', 'power': 0.5, 'rough': 0.1}, inner='#e4f2f6', mark='#9ad0e0', rim='#c0e0ea',
                      tentacle={'c': '#d0ecf2', 'glow': '#a8dcea', 'power': 0.5})),
        notes='A pale, almost see-through box-shaped jelly with long trailing tentacles; very venomous.')
species('lions_mane_jellyfish', 'marine', 'jelly', "Lion's mane jellyfish", 'Jellyfish', ['jellyfish', 'lion', 'giant', 'ocean'], ['survival', 'horror'],
        ('model', 1.5), fish_behave('defensive', health=20, damage=8, speed=0.5, aggression=40, sight=4, voice='squelch', pitch=0.8, pain=0.1, blood='none', stride_f=0.4,
                                    attacks=[bite(0.5, cooldown=1.4, wind=0.35, hit=0.2)]),
        dict(bell=0.3, height=0.45, tentacles=24, tent_len=1.0, oral=6, oral_len=0.6, segs=7,
             col=dict(body='#c8582c', inner='#e8a05c', mark='#8a2c14', rim='#d87040', tentacle='#e8b070', oral='#d06a3c')),
        notes='A big orange-red jelly with a mane of hundreds of long tentacles.')


# --------------------------------------------------------------------- frogs, toads, turtles

species('frog', 'reptiles', 'frog', 'Frog', 'Amphibians', ['frog', 'amphibian', 'pond', 'swamp', 'small'], ['survival', 'horror'],
        ('model', 0.09, 3.0), rept_behave('skittish', health=3, damage=1, speed=2.0, aggression=5, sight=8, voice='frog', pitch=1.2, stride_f=0.6),
        dict(pattern='spots', throat=True, col=dict(body='#5f7a34', belly='#d8d2a6', mark='#2e3a18', head='#5f7a34', throat='#e2dcb4', sac='#e6dca8',
                                                     mouth='#b47a6a', eye='#c8a030', pupil='#0a0a0a', lid='#5a7432', ear='#4a5c2a', legbar='#2e3a18')),
        notes='A green-brown pond frog with dark spots; croaks and hops away.')
species('tree_frog', 'reptiles', 'frog', 'Tree frog', 'Amphibians', ['frog', 'tree frog', 'amphibian', 'jungle', 'green'], ['survival'],
        ('model', 0.06, 4.0), rept_behave('skittish', health=2, damage=1, speed=2.2, aggression=5, sight=8, voice='frog', pitch=1.6, stride_f=0.6),
        dict(pads=True, web=False, eye=0.11, body=(0.27, 0.42, 0.2), legs=(0.44, 0.44, 0.26, 0.28, 0.04), pattern='stripes',
             col=dict(body={'c': '#4cb83a', 'rough': 0.3}, belly='#f0ecd0', mark='#2a5ac8', head={'c': '#4cb83a', 'rough': 0.3}, mouth='#c08070',
                      eye='#e0261c', pupil='#0a0a0a', lid='#46aa36', ear='#46aa36', foot='#f07a1e', pad='#f08a2a')),
        notes='Bright green with blue flanks, red eyes and orange sticky toes.')
species('poison_dart_frog', 'reptiles', 'frog', 'Poison dart frog', 'Amphibians', ['frog', 'poison', 'dart frog', 'amphibian', 'jungle', 'blue'], ['survival', 'fantasy'],
        ('model', 0.04, 5.0), rept_behave('passive', health=2, damage=4, speed=1.6, aggression=10, sight=8, voice='frog', pitch=1.8, stride_f=0.5),
        dict(pads=True, web=False, pattern='spots', tympanum=False, legs=(0.38, 0.38, 0.22, 0.24, 0.045), hop=0.7,
             col=dict(body={'c': '#1e5ad8', 'rough': 0.2}, belly='#163c9a', mark='#0a0a14', head={'c': '#1e5ad8', 'rough': 0.2}, leg={'c': '#2a7ae8', 'rough': 0.2},
                      mouth='#3a3050', eye='#0a0a0a', pupil='#000000', lid='#1e5ad8', pad='#2a7ae8')),
        notes='Tiny, glossy, electric blue with black spots; poisonous to touch.')
species('toad', 'reptiles', 'frog', 'Toad', 'Amphibians', ['toad', 'amphibian', 'garden', 'warty'], ['survival', 'horror', 'fantasy'],
        ('model', 0.12, 2.6), rept_behave('passive', health=4, damage=2, speed=1.0, aggression=10, sight=8, voice='toad', pitch=0.9, stride_f=0.4),
        dict(warts=40, glands=True, web=False, body=(0.36, 0.46, 0.25), legs=(0.36, 0.36, 0.2, 0.24, 0.05), arms=(0.2, 0.2, 0.05), hop=0.55, pitch=26,
             col=dict(body='#7a6440', belly='#d0c09a', wart='#5a4a2c', gland='#8a7248', head='#7a6440', mouth='#8a6050', eye='#c87a20',
                      pupil='#0a0a0a', lid='#6e5a38', ear='#5c4a2c')),
        notes='Fat, warty and brown with copper eyes; takes short hops.')

TURT_COL = dict(eye='#0e0e0a', claw='#2a2620')

species('tortoise', 'reptiles', 'turtle', 'Tortoise', 'Turtles', ['tortoise', 'turtle', 'reptile', 'desert', 'slow'], ['survival', 'ancient'],
        ('model', 0.6, 1.6), rept_behave('passive', health=40, damage=2, speed=0.4, aggression=5, sight=8, voice='none', pitch=1.0, pain=0.1, stride_f=0.12),
        dict(shell=(0.34, 0.46, 0.38), leg=(0.15, 0.065), neck=(0.13, 0.055, 0.05), head=(0.075, 0.13, 0.07),
             col=dict(TURT_COL, shell='#7a5a30', plate='#a07a3c', rim='#5a4224', plastron='#c4a46a', skin='#8a8068', head='#8a8068', jaw='#9a9078')),
        notes='A high-domed brown tortoise on thick grey legs; walks very slowly and pulls its head in.')
species('turtle', 'reptiles', 'turtle', 'Turtle', 'Turtles', ['turtle', 'pond', 'reptile', 'river'], ['survival'],
        ('model', 0.3, 2.0), rept_behave('skittish', 'walk', health=12, damage=2, speed=0.8, aggression=5, sight=8, voice='none', pitch=1.2, pain=0.2, stride_f=0.12),
        dict(shell=(0.34, 0.48, 0.2), legs='short', leg=(0.1, 0.05), neck=(0.15, 0.045, 0.03), head_stripes=True, plates=True,
             col=dict(TURT_COL, shell='#3c4a2c', plate='#4c5c36', rim='#d0b040', plastron='#e0c860', skin='#3a4a30', head='#3a4a30', stripe='#e6c838', jaw='#3a4a30')),
        notes='A small dark-green pond turtle with yellow stripes on its head.')
species('sea_turtle', 'reptiles', 'turtle', 'Sea turtle', 'Turtles', ['turtle', 'sea turtle', 'ocean', 'reptile'], ['survival'],
        ('model', 1.1), fish_behave('passive', health=50, damage=3, speed=1.4, aggression=5, sight=10, voice='none', pitch=1.0, pain=0.2, stride_f=0.15),
        dict(shell=(0.36, 0.5, 0.16), legs='flipper', neck=(0.12, 0.06, 0.02), head=(0.08, 0.14, 0.075), plates=True, tail=(0.06, 0.03),
             col=dict(TURT_COL, shell='#6a5434', plate='#8a7044', rim='#5a4428', plastron='#e0d6b0', skin='#6c7a64', head='#6c7a64', jaw='#d8d0b0', scale='#4a5644')),
        notes='A big ocean turtle with a smooth brown shell, rowing along on long front flippers.')
species('snapping_turtle', 'reptiles', 'turtle', 'Snapping turtle', 'Turtles', ['turtle', 'snapping', 'swamp', 'reptile', 'bite'], ['survival', 'horror'],
        ('model', 0.5, 1.8), rept_behave('defensive', health=40, damage=12, speed=0.8, aggression=60, sight=8, voice='hiss', pitch=0.8, pain=0.2, stride_f=0.12),
        dict(shell=(0.33, 0.45, 0.2), legs='short', leg=(0.12, 0.06), neck=(0.2, 0.065, 0.03), head=(0.1, 0.16, 0.085), beak='hook', plates=False, ridges=5,
             tail=(0.4, 0.05), gape=50,
             col=dict(TURT_COL, shell='#3a3424', rim='#2c281c', plastron='#9a8a5a', skin='#4a4434', head='#4a4434', jaw='#5a5440', beak='#2a2418')),
        notes='A muddy, rough-shelled turtle with a huge hooked head and a long ridged tail; snaps hard.')


# --------------------------------------------------------------------- crabs, lobsters, shrimp

def bug_behave(temper='skittish', moves='walk', health=3, damage=1, speed=1.6, aggression=10, sight=8, voice='insect-click', pitch=1.0, pain=0.5,
               blood='ichor', stride_f=0.35, hover=1.2, **kw):
    return dict(temper=temper, moves=moves, hover=hover, stats=dict(health=health, damage=damage, speed=speed, aggression=aggression, sight=sight),
                voice=voice, pitch=pitch, pain=pain, blood=blood, stride_f=stride_f, **kw)


species('crab', 'marine', 'crust', 'Crab', 'Crustaceans', ['crab', 'crustacean', 'beach', 'shore', 'claws'], ['survival'],
        ('model', 0.15, 2.5), bug_behave('defensive', health=6, damage=3, speed=1.6, aggression=40, sight=8, voice='insect-click', pitch=1.2, stride_f=0.2),
        dict(col=dict(shell='#c8502a', belly='#e8c8a0', leg='#d0602e', claw='#c4482a', claw_tip='#2a1a14', eye='#0a0a0a', stalk='#c8502a')),
        notes='An orange-red shore crab that scuttles sideways and nips with raised claws.')
species('king_crab', 'marine', 'crust', 'King crab', 'Crustaceans', ['crab', 'king crab', 'crustacean', 'cold sea', 'spiky'], ['survival'],
        ('model', 0.25, 1.6), bug_behave('defensive', health=20, damage=6, speed=1.4, aggression=40, sight=8, voice='insect-click', pitch=0.8, stride_f=0.2),
        dict(shell=(0.45, 0.42, 0.2), legs=(0.55, 0.6, 0.03), claw=(0.25, 0.25, 0.18, 0.06), spikes=40, stand=0.6,
             col=dict(shell='#a8281c', belly='#e6c8a8', leg='#b0301e', claw='#a8281c', spike='#e8a080', eye='#0a0a0a', stalk='#a8281c')),
        notes='A big spiky dark-red crab on very long legs.')
species('giant_spider_crab', 'marine', 'crust', 'Giant spider crab', 'Crustaceans', ['crab', 'spider crab', 'giant', 'crustacean', 'deep sea', 'threat'],
        ['survival', 'horror'],
        ('model', 0.5, 2.0), bug_behave('hostile', health=90, damage=16, speed=1.6, aggression=75, sight=10, voice='insect-click', pitch=0.6, stride_f=0.25,
                                         attacks=[bite(0.55, cooldown=1.4, wind=0.4, hit=0.2)]),
        dict(shell=(0.42, 0.48, 0.24), legs=(1.05, 1.15, 0.022), claw=(0.45, 0.42, 0.2, 0.05), spikes=30, stand=0.75, eyes=0.1, rostrum=0.12,
             col=dict(shell='#d06a3a', belly='#f0dcc0', leg='#d87a46', claw='#d06a3a', spike='#f4e6d0', eye='#0a0a0a', stalk='#d06a3a')),
        notes='An orange deep-sea crab with a knobbly shell and legs as wide as a room; it stalks divers and pinches hard.')
species('lobster', 'marine', 'crust', 'Lobster', 'Crustaceans', ['lobster', 'crustacean', 'sea', 'claws'], ['survival'],
        ('len', 0.6, 1.5), bug_behave('defensive', health=12, damage=5, speed=1.2, aggression=35, sight=8, voice='insect-click', pitch=0.9, stride_f=0.15),
        dict(kind='lobster', side_walk=False, shell=(0.17, 0.34, 0.15), legs=(0.22, 0.26, 0.016), claw=(0.24, 0.28, 0.42, 0.13), tail=(6, 0.72, 0.13),
             antennae=0.9, eyes=0.1, rostrum=0.08, stand=0.5,
             col=dict(shell='#2a3a5a', belly='#7a6a4a', tail='#2c3c5c', leg='#3a4a6a', claw='#26365a', claw_tip='#c84a2a', fan='#344466', eye='#0a0a0a',
                      antenna='#a8483a', stalk='#2a3a5a')),
        notes='A dark blue-green lobster with two big crushing claws and long red feelers.')
species('shrimp', 'marine', 'crust', 'Shrimp', 'Crustaceans', ['shrimp', 'prawn', 'crustacean', 'sea', 'small'], ['survival'],
        ('len', 0.15, 3.0), bug_behave('skittish', 'swim', health=2, damage=1, speed=2.2, aggression=5, sight=8, voice='insect-click', pitch=1.6, blood='none', stride_f=0.2),
        dict(kind='shrimp', side_walk=False, shell=(0.12, 0.3, 0.13), legs=(0.14, 0.18, 0.01), claw=(0.08, 0.1, 0.06, 0.03), tail=(6, 0.85, 0.11),
             antennae=1.2, eyes=0.1, rostrum=0.2, stand=0.5,
             col=dict(shell={'c': '#e8a088', 'rough': 0.3}, belly='#f2c8b8', tail={'c': '#eba48c', 'rough': 0.3}, leg='#e89880', claw='#e89880',
                      fan='#e87a5a', eye='#0a0a0a', antenna='#e8b0a0', stalk='#e8a088')),
        notes='A small, pale pink shrimp with long feelers and a fan tail.')
species('horseshoe_crab', 'insects', 'crust', 'Horseshoe crab', 'Crustaceans', ['horseshoe crab', 'beach', 'ancient', 'sea'], ['survival', 'ancient'],
        ('len', 0.5, 1.3), bug_behave('passive', health=10, damage=1, speed=0.6, aggression=5, sight=6, voice='none', pitch=1.0, blood='none', stride_f=0.15),
        dict(horseshoe=True, side_walk=False, shell=(0.38, 0.5, 0.14), legs=(0.12, 0.12, 0.012), stand=0.3,
             col=dict(shell='#6a5a3e', rim='#54462e', tail='#5a4a32', leg='#4a3c28', eye='#1a1610')),
        notes='An ancient, helmet-shaped brown shell with a spike tail; crawls slowly along the sand.')

# --------------------------------------------------------------------- insects and arachnids

BEETLE = dict(head=(0.1, 0.08, 0.07), thorax=(0.16, 0.12, 0.1), abdomen=(0.2, 0.3, 0.13), wings=('elytra',), antennae=(0.2, 'elbow'), stand=0.35,
              legs=((-0.5, 0.2, 0.26, 45), (0.3, 0.22, 0.28, -5), (0.8, 0.24, 0.3, -40)), leg_r=0.016, stride=0.1)

species('beetle', 'insects', 'bug', 'Beetle', 'Insects', ['beetle', 'insect', 'bug', 'black'], ['survival', 'horror'],
        ('model', 0.03, 5.0), bug_behave('passive', health=2, damage=1, speed=0.8, aggression=5),
        dict(BEETLE, col=dict(body={'c': '#1c1a20', 'rough': 0.25}, elytra={'c': '#20242e', 'rough': 0.2, 'spec': 0.8}, leg='#141216', eye='#2a2a2a', wing='#8a8478')),
        notes='A shiny black ground beetle.')
species('stag_beetle', 'insects', 'bug', 'Stag beetle', 'Insects', ['beetle', 'stag beetle', 'insect', 'jaws'], ['survival'],
        ('model', 0.06, 3.5), bug_behave('defensive', health=4, damage=2, speed=0.8, aggression=30),
        dict(BEETLE, mandibles=0.24, head=(0.13, 0.09, 0.07),
             col=dict(body={'c': '#2a1812', 'rough': 0.25}, elytra={'c': '#5a2a16', 'rough': 0.2}, mandible='#4a2414', leg='#1a120c', eye='#2a2a2a', wing='#8a8478')),
        notes='A big dark-brown beetle with huge antler-like jaws.')
species('rhinoceros_beetle', 'insects', 'bug', 'Rhinoceros beetle', 'Insects', ['beetle', 'rhinoceros beetle', 'insect', 'horn'], ['survival'],
        ('model', 0.08, 3.0), bug_behave('passive', health=5, damage=2, speed=0.7, aggression=20),
        dict(BEETLE, horns=(0.3, True), head=(0.09, 0.08, 0.07), thorax=(0.18, 0.14, 0.13),
             col=dict(body={'c': '#3a2214', 'rough': 0.25}, elytra={'c': '#4a2c18', 'rough': 0.2}, horn='#2a1a10', leg='#1a120c', eye='#2a2a2a', wing='#8a8478')),
        notes='A heavy chestnut beetle with a long curved horn.')
species('ladybug', 'insects', 'bug', 'Ladybug', 'Insects', ['ladybug', 'ladybird', 'beetle', 'insect', 'red'], ['survival'],
        ('model', 0.008, 14.0), bug_behave('passive', health=2, damage=1, speed=0.6, aggression=0),
        dict(BEETLE, head=(0.1, 0.06, 0.07), thorax=(0.18, 0.08, 0.1), abdomen=(0.28, 0.32, 0.2), antennae=(0.1, 'club'), stand=0.25,
             pattern_wing=((0.2, -0.3, 0.2), (-0.3, 0.2, 0.17), (0.4, 0.45, 0.14), (0.0, -0.75, 0.15)),
             col=dict(body={'c': '#141414', 'rough': 0.3}, elytra={'c': '#d81c14', 'rough': 0.15, 'spec': 0.9}, spot='#101010', thorax_mark='#f2f0e8',
                      leg='#141414', eye='#f0f0e8', wing='#8a8478')),
        notes='A round shiny red beetle with black spots.')
species('cockroach', 'insects', 'bug', 'Cockroach', 'Insects', ['cockroach', 'roach', 'insect', 'urban', 'pest'], ['urban', 'horror', 'survival'],
        ('model', 0.035, 5.0), bug_behave('skittish', health=2, damage=1, speed=2.6, aggression=5, pitch=1.4),
        dict(BEETLE, head=(0.07, 0.06, 0.05), thorax=(0.16, 0.13, 0.06), abdomen=(0.17, 0.32, 0.07), antennae=(0.75, 'thread'), cerci=0.06, stand=0.3,
             legs=((-0.5, 0.2, 0.28, 45), (0.3, 0.24, 0.32, -10), (0.8, 0.3, 0.38, -45)), fuzz=3, stride=0.14,
             col=dict(body={'c': '#4a2a14', 'rough': 0.25}, elytra={'c': '#6a3a18', 'rough': 0.2, 'spec': 0.7}, leg='#3a2010', hair='#3a2010', eye='#1a1010',
                      thorax='#5a3418', wing='#8a6a48')),
        notes='A flat, glossy brown roach with long feelers; scurries fast.')
species('praying_mantis', 'insects', 'bug', 'Praying mantis', 'Insects', ['mantis', 'praying mantis', 'insect', 'green', 'predator'], ['survival', 'fantasy'],
        ('model', 0.08, 3.5), bug_behave('defensive', health=3, damage=2, speed=0.8, aggression=40, sight=10),
        dict(head=(0.06, 0.04, 0.05), thorax=(0.04, 0.2, 0.04), abdomen=(0.07, 0.24, 0.05), abd_gap=0.0, raptor=True, neck=0.0, body_pitch=-28, eye_kind='compound', eyes=0.03,
             legs=((-0.85, 0.2, 0.2, 40), (0.6, 0.24, 0.3, 10), (0.9, 0.3, 0.36, -35)), antennae=(0.2, 'thread'), stand=0.6, leg_r=0.01,
             col=dict(body='#6aa83a', abdomen='#78b444', leg='#5e9a32', femur='#6aa83a', eye='#c8d870', wing='#a8c878')),
        notes='A long green mantis that rears up and folds its spiked front legs; snatches with them.')
species('stick_insect', 'insects', 'bug', 'Stick insect', 'Insects', ['stick insect', 'insect', 'camouflage', 'twig'], ['survival'],
        ('model', 0.12, 2.5), bug_behave('passive', health=2, damage=1, speed=0.4, aggression=0),
        dict(head=(0.025, 0.03, 0.025), thorax=(0.018, 0.25, 0.018), abdomen=(0.016, 0.25, 0.016), antennae=(0.25, 'thread'), eye_kind='simple', eyes=0.01, leg_r=0.006,
             legs=((-0.9, 0.22, 0.28, 60), (0.3, 0.22, 0.26, 0), (0.9, 0.26, 0.3, -50)), stand=0.6, stride=0.06,
             col=dict(body='#7a6640', leg='#6e5a38', eye='#2a2014')),
        notes='A long, twig-thin brown insect on spindly legs; moves slowly.')
species('leaf_insect', 'insects', 'bug', 'Leaf insect', 'Insects', ['leaf insect', 'insect', 'camouflage', 'green'], ['survival'],
        ('model', 0.08, 3.0), bug_behave('passive', health=2, damage=1, speed=0.4, aggression=0),
        dict(head=(0.05, 0.05, 0.04), thorax=(0.06, 0.12, 0.04), abdomen=(0.07, 0.3, 0.03), leaf=True, antennae=(0.08, 'thread'), eye_kind='simple', eyes=0.015,
             legs=((-0.6, 0.16, 0.18, 45), (0.4, 0.16, 0.18, 0), (0.8, 0.18, 0.2, -40)), stand=0.4, stride=0.06,
             col=dict(body='#7ab442', abdomen='#86c04c', leg='#72a83e', vein='#a8d470', eye='#4a3820')),
        notes='A flat bright-green insect shaped like a leaf, with leafy legs.')
species('grasshopper', 'insects', 'bug', 'Grasshopper', 'Insects', ['grasshopper', 'insect', 'field', 'green'], ['survival'],
        ('model', 0.05, 4.0), bug_behave('skittish', health=2, damage=1, speed=2.2, aggression=0, pitch=1.3),
        dict(head=(0.07, 0.07, 0.09), thorax=(0.08, 0.14, 0.09), abdomen=(0.08, 0.3, 0.08), hind_jump=True, antennae=(0.25, 'thread'), eye_kind='compound', eyes=0.03,
             legs=((-0.5, 0.14, 0.16, 40), (0.2, 0.14, 0.17, 0), (0.6, 0.42, 0.44, -70)), stand=0.45,
             col=dict(body='#7a9a3a', abdomen='#86a444', leg='#6e8e34', femur='#86a444', eye='#4a3a20')),
        notes='A green grasshopper with big jumping hind legs.')
species('cricket', 'insects', 'bug', 'Cricket', 'Insects', ['cricket', 'insect', 'night', 'brown'], ['survival', 'horror'],
        ('model', 0.025, 6.0), bug_behave('skittish', health=2, damage=1, speed=2.0, aggression=0, voice='cricket', pitch=1.5),
        dict(head=(0.09, 0.07, 0.08), thorax=(0.1, 0.12, 0.08), abdomen=(0.1, 0.28, 0.08), hind_jump=True, antennae=(0.8, 'thread'), cerci=0.1, eyes=0.025,
             legs=((-0.5, 0.14, 0.16, 40), (0.2, 0.14, 0.17, 0), (0.6, 0.38, 0.4, -70)), stand=0.4,
             col=dict(body='#3a2a1a', abdomen='#2e2216', leg='#4a3622', femur='#4a3622', eye='#1a1410')),
        notes='A small dark-brown cricket with long feelers and jumping legs.')
species('cicada', 'insects', 'bug', 'Cicada', 'Insects', ['cicada', 'insect', 'tree', 'loud'], ['survival'],
        ('model', 0.045, 4.5), bug_behave('passive', 'fly', health=2, damage=1, speed=2.0, aggression=0, voice='cicada', pitch=1.0, hover=2.5),
        dict(head=(0.12, 0.06, 0.07), thorax=(0.14, 0.12, 0.11), abdomen=(0.13, 0.22, 0.1), eyes=0.04, eye_kind='compound', antennae=(0.05, 'thread'),
             wings=('clear', 0.7, 0.24, 0.45, 0.14), wing_flap=(55, 0.0), legs=((-0.5, 0.12, 0.14, 40), (0.2, 0.12, 0.15, 0), (0.6, 0.14, 0.16, -40)),
             col=dict(body='#2a3020', abdomen='#2a2a1c', thorax_mark='#5a7040', leg='#3a3a28', eye='#a83a1a',
                      wing={'c': '#c8d8c8', 'rough': 0.15}, hindwing={'c': '#b8c8b8', 'rough': 0.15})),
        notes='A stout dark cicada with red eyes and clear veined wings; buzzes loudly.')

BFLY = dict(head=(0.05, 0.05, 0.05), thorax=(0.06, 0.1, 0.06), abdomen=(0.045, 0.22, 0.045), eye_kind='compound', eyes=0.03, antennae=(0.35, 'club'),
            legs=((-0.4, 0.1, 0.12, 40), (0.1, 0.1, 0.13, 0), (0.5, 0.1, 0.14, -40)), leg_r=0.007, wing_flap=(75, 0.0))

species('butterfly', 'insects', 'bug', 'Butterfly', 'Insects', ['butterfly', 'insect', 'flower', 'orange'], ['survival', 'fantasy'],
        ('span', 0.09, 3.5), bug_behave('passive', 'fly', health=2, damage=0, speed=1.6, aggression=0, voice='none', hover=1.5, blood='none'),
        dict(BFLY, wings=('butterfly', 0.55, 0.42, 0.42, 0.42),
             pattern_wing=((0.85, -0.45, 0.06, 'spot'), (0.7, -0.5, 0.05, 'spot'), (0.92, -0.2, 0.05, 'spot'), (0.55, 0.65, 0.05, 'spot'), (0.3, 0.9, 0.04, 'spot'),
                           (0.45, -0.15, 0.1, 'vein'), (0.3, 0.45, 0.09, 'vein')),
             col=dict(body='#1a1410', leg='#1a1410', antenna='#1a1410', eye='#2a2018', wing={'c': '#e88a1a', 'rough': 0.55}, spot='#f6f0e4', vein='#1e1410')),
        notes='An orange butterfly with black veins and white spots; flutters about.')
species('moth', 'insects', 'bug', 'Moth', 'Insects', ['moth', 'insect', 'night', 'light'], ['survival', 'horror'],
        ('span', 0.07, 4.0), bug_behave('passive', 'fly', health=2, damage=0, speed=1.8, aggression=0, voice='none', hover=1.8, blood='none'),
        dict(BFLY, wings=('butterfly', 0.48, 0.32, 0.34, 0.3), antennae=(0.2, 'feather'), coat=40, thorax=(0.08, 0.11, 0.08), abdomen=(0.06, 0.22, 0.06),
             pattern_wing=((0.55, -0.15, 0.09, 'spot'), (0.42, 0.55, 0.08, 'spot'), (0.75, -0.3, 0.04, 'vein')),
             col=dict(body='#8a7a5e', leg='#5a4c38', antenna='#a8987a', eye='#1a1410', wing={'c': '#a8987a', 'rough': 0.9}, hindwing={'c': '#b8a888', 'rough': 0.9},
                      spot='#4a3c2a', vein='#6a5a44')),
        notes='A fuzzy dusty-brown moth with eye-spots on its wings; drawn to light.')
species('dragonfly', 'insects', 'bug', 'Dragonfly', 'Insects', ['dragonfly', 'insect', 'pond', 'blue'], ['survival'],
        ('model', 0.08, 4.0), bug_behave('passive', 'fly', health=2, damage=0, speed=3.2, aggression=0, voice='buzz', pitch=0.8, hover=2.0),
        dict(head=(0.06, 0.05, 0.05), thorax=(0.05, 0.08, 0.06), abdomen=(0.022, 0.32, 0.022), eye_kind='dragon', eyes=0.045, antennae=(0.0, 'thread'),
             wings=('dragon', 0.62, 0.1, 0.58, 0.1), wing_flap=(40, 0.0), legs=((-0.4, 0.06, 0.07, 40), (0.1, 0.06, 0.07, 0), (0.5, 0.06, 0.08, -40)), leg_r=0.006,
             stripes=7, col=dict(body='#2a6ab8', abdomen='#3480d0', thorax='#2a8a6a', stripe='#101820', leg='#101010', eye='#1a3a6a',
                                 wing={'c': '#d8e8f0', 'rough': 0.1}, hindwing={'c': '#d0e0ea', 'rough': 0.1})),
        notes='A long blue dragonfly with big eyes and four clear wings; darts and hovers.')
species('damselfly', 'insects', 'bug', 'Damselfly', 'Insects', ['damselfly', 'insect', 'pond', 'green'], ['survival'],
        ('model', 0.04, 6.0), bug_behave('passive', 'fly', health=2, damage=0, speed=2.2, aggression=0, voice='buzz', pitch=1.2, hover=1.5),
        dict(head=(0.06, 0.035, 0.035), thorax=(0.035, 0.06, 0.045), abdomen=(0.014, 0.36, 0.014), eye_kind='compound', eyes=0.03, antennae=(0.0, 'thread'),
             wings=('clear', 0.42, 0.06, 0.4, 0.06), wing_flap=(35, 0.0), legs=((-0.4, 0.05, 0.06, 40), (0.1, 0.05, 0.06, 0), (0.5, 0.05, 0.07, -40)), leg_r=0.005,
             stripes=8, col=dict(body='#2ab0a0', abdomen='#28a898', stripe='#0e1a18', leg='#101010', eye='#1a2a2a', wing={'c': '#dce8ea', 'rough': 0.1})),
        notes='A slender, needle-thin turquoise damselfly with narrow clear wings.')
species('bumblebee', 'insects', 'bug', 'Bumblebee', 'Insects', ['bumblebee', 'bee', 'insect', 'flower', 'fuzzy'], ['survival'],
        ('model', 0.022, 7.0), bug_behave('defensive', 'fly', health=2, damage=2, speed=1.6, aggression=30, voice='buzz', pitch=0.8, hover=1.2),
        dict(head=(0.1, 0.08, 0.09), thorax=(0.15, 0.14, 0.14), abdomen=(0.17, 0.2, 0.15), coat=90, eyes=0.035, antennae=(0.18, 'elbow'), sting=0.03, stripes=2,
             wings=('clear', 0.34, 0.12, 0.22, 0.08), wing_flap=(55, 0.0), legs=((-0.4, 0.12, 0.14, 40), (0.2, 0.12, 0.15, 0), (0.6, 0.14, 0.17, -40)),
             col=dict(body='#e8b820', thorax='#1a1612', abdomen='#e8b820', stripe='#1a1612', leg='#1a1612', eye='#1a1612', sting='#1a1612',
                      wing={'c': '#d8d4c8', 'rough': 0.2})),
        notes='A round, fuzzy black-and-yellow bumblebee; stings if bothered.')
species('wasp', 'insects', 'bug', 'Wasp', 'Insects', ['wasp', 'insect', 'sting', 'yellow'], ['survival', 'horror'],
        ('model', 0.02, 7.0), bug_behave('defensive', 'fly', health=2, damage=3, speed=2.4, aggression=55, voice='buzz', pitch=1.1, hover=1.4),
        dict(head=(0.08, 0.06, 0.07), thorax=(0.09, 0.12, 0.09), abdomen=(0.1, 0.22, 0.09), abd_gap=0.04, eyes=0.03, antennae=(0.2, 'elbow'), sting=0.05, stripes=4,
             wings=('clear', 0.36, 0.08, 0.26, 0.06), wing_flap=(55, 0.0), legs=((-0.4, 0.12, 0.14, 40), (0.2, 0.13, 0.15, 0), (0.6, 0.15, 0.18, -40)), leg_r=0.009,
             col=dict(body='#f0c418', head='#f0c418', thorax='#1a1612', thorax_mark='#f0c418', abdomen='#f0c418', stripe='#141210', leg='#e8b818', eye='#2a1a10',
                      sting='#1a1612', wing={'c': '#c8c4b8', 'rough': 0.2})),
        notes='A sleek, wasp-waisted yellow-and-black wasp; stings.')
species('hornet', 'insects', 'bug', 'Hornet', 'Insects', ['hornet', 'wasp', 'insect', 'sting', 'big'], ['survival', 'horror'],
        ('model', 0.035, 5.0), bug_behave('hostile', 'fly', health=3, damage=5, speed=2.6, aggression=70, voice='buzz', pitch=0.7, hover=1.4),
        dict(head=(0.1, 0.07, 0.08), thorax=(0.11, 0.13, 0.1), abdomen=(0.12, 0.24, 0.1), abd_gap=0.035, eyes=0.035, antennae=(0.2, 'elbow'), sting=0.05, stripes=3,
             wings=('clear', 0.38, 0.09, 0.28, 0.07), wing_flap=(55, 0.0), legs=((-0.4, 0.13, 0.15, 40), (0.2, 0.14, 0.16, 0), (0.6, 0.16, 0.19, -40)), leg_r=0.01,
             col=dict(body='#e8a018', head='#e8901a', thorax='#5a2a14', abdomen='#e8b020', stripe='#3a1a0e', leg='#8a4a1c', eye='#2a120a', sting='#2a120a',
                      wing={'c': '#c8a878', 'rough': 0.25})),
        notes='A big orange-and-brown hornet; hunts you down and stings hard.')

SPIDER = dict(arach=True, head=(0, 0, 0), thorax=(0.16, 0.18, 0.1), abdomen=(0.22, 0.28, 0.2), abd_tilt=-12, antennae=(0, ''), eyes=0.025, palps=0.12,
              legs=((-0.6, 0.36, 0.46, 55), (-0.2, 0.34, 0.42, 20), (0.2, 0.32, 0.4, -15), (0.6, 0.36, 0.46, -50)), leg_r=0.016, stand=0.55, stride=0.1)

species('spider', 'insects', 'bug', 'Spider', 'Arachnids', ['spider', 'arachnid', 'web', 'creepy'], ['horror', 'survival', 'urban'],
        ('model', 0.02, 6.0), bug_behave('skittish', health=2, damage=1, speed=2.0, aggression=20, voice='insect-click', pitch=1.3),
        dict(SPIDER, spots=((0.0, -0.3, 0.12), (0.0, 0.1, 0.1), (-0.25, -0.1, 0.07), (0.25, -0.1, 0.07)),
             col=dict(body='#5a4632', abdomen='#6a5038', spot='#d8c8a8', leg='#4a3a2a', fang='#1a1410', eye='#0a0a0a', legband='#2a2018')),
        notes='A brown house spider with pale marks on its back and banded legs.')
species('tarantula', 'insects', 'bug', 'Tarantula', 'Arachnids', ['tarantula', 'spider', 'arachnid', 'hairy', 'big'], ['horror', 'survival'],
        ('model', 0.08, 2.5), bug_behave('defensive', health=6, damage=4, speed=1.2, aggression=40, voice='hiss', pitch=1.2),
        dict(SPIDER, leg_r=0.026, fuzz=5, coat=60, thorax=(0.18, 0.2, 0.1), abdomen=(0.22, 0.26, 0.19), palps=0.16, stride=0.08,
             col=dict(body='#2a1e18', abdomen='#3a2618', leg='#2a1e18', hair='#c87a3a', fang='#0a0806', eye='#0a0a0a', legband='#d08a40')),
        notes='A big hairy black-brown tarantula with orange-banded legs; rears up and bites.')
species('black_widow', 'insects', 'bug', 'Black widow', 'Arachnids', ['spider', 'black widow', 'venomous', 'arachnid'], ['horror', 'survival'],
        ('model', 0.015, 7.0), bug_behave('defensive', health=2, damage=8, speed=1.4, aggression=50, voice='insect-click', pitch=1.4),
        dict(SPIDER, thorax=(0.12, 0.14, 0.08), abdomen=(0.28, 0.32, 0.28), abd_tilt=-5, leg_r=0.012, palps=0.08,
             legs=((-0.6, 0.42, 0.52, 55), (-0.2, 0.36, 0.44, 20), (0.2, 0.32, 0.4, -15), (0.6, 0.42, 0.5, -50)),
             spots=((0.0, 0.62, 0.16), (0.0, 0.85, 0.11)),
             col=dict(body={'c': '#0c0c10', 'rough': 0.2}, abdomen={'c': '#0c0c10', 'rough': 0.15, 'spec': 0.9}, spot='#d41a14', leg='#0c0c10', fang='#0a0a0a', eye='#3a0a0a')),
        notes='A glossy black spider with a bulbous body and red marks; venomous bite.')
species('scorpion', 'insects', 'bug', 'Scorpion', 'Arachnids', ['scorpion', 'arachnid', 'desert', 'venomous', 'sting'], ['survival', 'horror', 'ancient'],
        ('model', 0.08, 3.0), bug_behave('defensive', health=6, damage=6, speed=1.4, aggression=55, voice='insect-click', pitch=1.0),
        dict(SPIDER, thorax=(0.12, 0.15, 0.06), abdomen=(0.12, 0.2, 0.06), abd_tilt=0, palps=0.0, stand=0.45, leg_r=0.013,
             legs=((-0.5, 0.2, 0.24, 35), (-0.15, 0.2, 0.25, 10), (0.2, 0.22, 0.27, -15), (0.55, 0.24, 0.29, -40)),
             scorp=(0.12, 0.14, 0.16, 0.08, 5, 0.6, 0.035),
             col=dict(body='#8a6a32', abdomen='#7a5c2a', leg='#9a7a3c', claw='#8a6a32', tail='#8a6a32', sting='#2a1a0c', eye='#0a0a0a')),
        notes='A sandy-yellow scorpion with grabbing claws and a sting curled over its back.')
species('tick', 'insects', 'bug', 'Tick', 'Arachnids', ['tick', 'arachnid', 'parasite', 'small'], ['horror', 'survival'],
        ('model', 0.006, 16.0), bug_behave('passive', health=2, damage=1, speed=0.5, aggression=40, voice='none'),
        dict(SPIDER, thorax=(0.12, 0.1, 0.06), abdomen=(0.32, 0.38, 0.14), abd_tilt=0, palps=0.06, stand=0.35, leg_r=0.018, eyes=0.0,
             legs=((-0.7, 0.18, 0.22, 50), (-0.3, 0.18, 0.22, 20), (0.1, 0.18, 0.22, -15), (0.5, 0.18, 0.22, -45)),
             col=dict(body='#3a2014', abdomen={'c': '#5a3a2a', 'rough': 0.3}, thorax='#2a160e', leg='#3a2014', fang='#1a0e08', eye='#0a0a0a')),
        notes='A swollen grey-brown tick on short legs; latches on.')
species('mite', 'insects', 'bug', 'Mite', 'Arachnids', ['mite', 'velvet mite', 'arachnid', 'red', 'tiny'], ['survival'],
        ('model', 0.004, 25.0), bug_behave('passive', health=2, damage=0, speed=0.8, aggression=0, voice='none'),
        dict(SPIDER, thorax=(0.16, 0.14, 0.1), abdomen=(0.3, 0.34, 0.24), abd_tilt=0, palps=0.06, stand=0.4, leg_r=0.02, eyes=0.02, coat=80,
             legs=((-0.7, 0.2, 0.24, 50), (-0.3, 0.18, 0.22, 20), (0.1, 0.18, 0.22, -15), (0.5, 0.2, 0.24, -45)),
             col=dict(body='#d41a10', abdomen='#e0241a', thorax='#c41a10', leg='#c41a10', fang='#8a0e08', eye='#1a0a0a')),
        notes='A tiny, plush bright-red velvet mite, shown large so you can see it.')


# --------------------------------------------------------------------- swarms

def swarm_behave(temper='defensive', moves='fly', health=6, damage=2, speed=2.0, aggression=50, sight=8, voice='buzz', pitch=1.0, hover=1.2, blood='none', **kw):
    return dict(temper=temper, moves=moves, hover=hover, stats=dict(health=health, damage=damage, speed=speed, aggression=aggression, sight=sight),
                voice=voice, pitch=pitch, pain=0.2, blood=blood, stride_f=0.25, **kw)


species('bee_swarm', 'insects', 'swarm', 'Bee swarm', 'Swarms', ['bee', 'bees', 'swarm', 'insect', 'sting'], ['survival', 'horror'],
        ('model', 0.9), swarm_behave('defensive', health=8, damage=3, speed=2.4, aggression=60, voice='buzz', pitch=1.1),
        dict(unit='bee', count=28, radius=0.45, unit_size=0.08,
             col=dict(body='#e8b820', head='#1a1612', thorax='#3a2a14', abdomen='#e8b820', stripe='#1a1612', wing={'c': '#e8e4dc', 'rough': 0.2})),
        notes='A buzzing cloud of honeybees; chases and stings if you disturb them.')
species('fly_swarm', 'insects', 'swarm', 'Fly swarm', 'Swarms', ['fly', 'flies', 'swarm', 'insect', 'rot'], ['horror', 'survival', 'urban'],
        ('model', 0.8), swarm_behave('passive', health=4, damage=0, speed=1.8, aggression=0, voice='buzz', pitch=1.3),
        dict(unit='fly', count=30, radius=0.4, unit_size=0.07,
             col=dict(body='#2a2e2a', thorax='#3a3e3a', abdomen={'c': '#1e3a2e', 'rough': 0.2}, eye='#8a1a10', wing={'c': '#c8ccd0', 'rough': 0.2})),
        notes='A cloud of buzzing houseflies that hangs over rot and corpses.')
species('mosquito_swarm', 'insects', 'swarm', 'Mosquito swarm', 'Swarms', ['mosquito', 'swarm', 'insect', 'swamp', 'bite'], ['survival', 'horror'],
        ('model', 0.8), swarm_behave('hostile', health=4, damage=1, speed=2.0, aggression=70, voice='whine', pitch=1.6),
        dict(unit='mosquito', count=30, radius=0.4, unit_size=0.08,
             col=dict(body='#4a4038', abdomen='#3a2a24', leg='#2a2420', wing={'c': '#d8dcdc', 'rough': 0.2})),
        notes='A whining cloud of mosquitoes that follows you and bites.')
species('firefly_swarm', 'insects', 'swarm', 'Fireflies', 'Swarms', ['firefly', 'fireflies', 'swarm', 'insect', 'night', 'glow'], ['survival', 'fantasy', 'horror'],
        ('model', 1.2), swarm_behave('passive', health=3, damage=0, speed=1.0, aggression=0, voice='none', hover=1.0),
        dict(unit='firefly', count=22, radius=0.6, unit_size=0.09,
             col=dict(body='#2a2418', head='#c84a20', thorax='#2a2418', abdomen='#2a2418', wing={'c': '#5a5040', 'rough': 0.5},
                      glow={'c': '#e8ff80', 'glow': '#d8ff60', 'power': 8.0})),
        notes='A drifting cloud of glowing fireflies; lights up the night.')
species('locust_swarm', 'insects', 'swarm', 'Locust swarm', 'Swarms', ['locust', 'locusts', 'swarm', 'insect', 'plague'], ['survival', 'ancient', 'horror'],
        ('model', 1.4), swarm_behave('passive', health=10, damage=1, speed=2.6, aggression=10, voice='buzz', pitch=0.8),
        dict(unit='locust', count=30, radius=0.7, unit_size=0.12,
             col=dict(body='#8a7a3a', head='#7a6a30', thorax='#7a6a30', abdomen='#9a8a48', wing={'c': '#c8b890', 'rough': 0.4})),
        notes='A plague cloud of brown locusts sweeping over the fields.')
species('ant_swarm', 'insects', 'swarm', 'Ants', 'Swarms', ['ant', 'ants', 'swarm', 'insect', 'colony'], ['survival', 'horror'],
        ('model', 0.6), swarm_behave('defensive', 'walk', health=5, damage=1, speed=1.0, aggression=50, voice='insect-click', pitch=1.6, blood='ichor'),
        dict(unit='ant', count=26, radius=0.3, unit_size=0.06, ground=True,
             col=dict(body={'c': '#2a120c', 'rough': 0.3}, head='#3a160e', abdomen={'c': '#1e0e0a', 'rough': 0.25}, leg='#1e0e0a')),
        notes='A swarm of red-brown ants marching over the ground; they bite if you stand in them.')
species('termite_swarm', 'insects', 'swarm', 'Termites', 'Swarms', ['termite', 'termites', 'swarm', 'insect', 'wood'], ['survival'],
        ('model', 0.6), swarm_behave('passive', 'walk', health=5, damage=0, speed=0.8, aggression=0, voice='insect-click', pitch=1.8, blood='ichor'),
        dict(unit='termite', count=26, radius=0.3, unit_size=0.06, ground=True,
             col=dict(body='#e8dcc0', head='#c87a30', abdomen='#ece2cc', leg='#d8c8a8')),
        notes='A crowd of pale termites with orange heads, crawling over the ground.')
species('krill_swarm', 'marine', 'swarm', 'Krill', 'Swarms', ['krill', 'swarm', 'ocean', 'shrimp', 'plankton'], ['survival'],
        ('model', 1.0), swarm_behave('passive', 'swim', health=4, damage=0, speed=1.4, aggression=0, voice='none'),
        dict(unit='krill', count=34, radius=0.5, unit_size=0.08,
             col=dict(body={'c': '#f0806a', 'rough': 0.3, 'glow': '#f06048', 'power': 0.3}, eye='#101010', leg='#f0a090')),
        notes='A shimmering pink cloud of tiny krill.')

# --------------------------------------------------------------------- seahorse, anemones, corals, shellfish, stars, urchins

species('seahorse', 'marine', 'seahorse', 'Seahorse', 'Fish', ['seahorse', 'fish', 'reef', 'small'], ['survival', 'fantasy'],
        ('h', 0.15, 3.0), fish_behave('passive', health=3, damage=0, speed=0.6, aggression=0, sight=6, voice='none', pitch=1.6, stride_f=0.3),
        dict(col=dict(body='#e0a030', ring='#c88a24', belly='#ecc060', crown='#e8b040', eye='#1a1a10', fin={'c': '#f0d080', 'rough': 0.3})),
        notes='A small golden seahorse, upright, curling its tail and fluttering its back fin.')
species('sea_anemone', 'marine', 'sessile', 'Sea anemone', 'Sea floor', ['anemone', 'sea anemone', 'reef', 'sting'], ['survival', 'fantasy'],
        ('h', 0.2, 2.5), dict(temper='defensive', moves='static', stats=dict(health=6, damage=4, speed=0.0, aggression=50, sight=2), voice='none', pitch=1.0, pain=0.1,
                              blood='none', attacks=[bite(0.15, cooldown=1.4, wind=0.4, hit=0.2)]),
        dict(kind='anemone', col=dict(body='#c84868', foot='#a83a58', oral='#e87090', mouth='#6a1830', tentacle='#f08aa8', tip='#f8d0e0')),
        notes='A pink anemone on the rocks, waving its tentacles; they sting if you touch them.')
# Coral: covered by the coral prop in props-nature (same id; a creature would knock the prop out).
species('clam', 'marine', 'sessile', 'Clam', 'Shellfish', ['clam', 'shellfish', 'sea floor', 'giant clam'], ['survival', 'fantasy'],
        ('model', 0.4, 1.5), dict(temper='defensive', moves='static', stats=dict(health=20, damage=6, speed=0.0, aggression=30, sight=2), voice='none', pitch=1.0, pain=0.1,
                                  blood='none', attacks=[bite(0.1, cooldown=1.6, wind=0.5, hit=0.2)]),
        dict(kind='clam', col=dict(shell='#cbbfa8', ring='#a89a80', inside='#f2ece0', flesh='#5a8ab8', lip='#3a6ab0')),
        notes='A big ridged clam gaping open on the sea floor, its blue mantle showing; snaps shut.')
species('oyster', 'marine', 'sessile', 'Oyster', 'Shellfish', ['oyster', 'shellfish', 'pearl', 'sea floor'], ['survival', 'fantasy'],
        ('model', 0.12, 3.0), dict(temper='passive', moves='static', stats=dict(health=6, damage=1, speed=0.0, aggression=0, sight=1), voice='none', pitch=1.0, pain=0.1,
                                   blood='none'),
        dict(kind='oyster', col=dict(shell='#8a8070', ring='#a89c8a', inside={'c': '#e6e2ea', 'rough': 0.2}, flesh='#c8b8a0', pearl={'c': '#f4f0f0', 'rough': 0.1, 'spec': 1.0})),
        notes='A rough grey oyster that opens to show a pearl.')
species('mussel', 'marine', 'sessile', 'Mussel', 'Shellfish', ['mussel', 'shellfish', 'shore'], ['survival'],
        ('model', 0.07, 4.0), dict(temper='passive', moves='static', stats=dict(health=3, damage=0, speed=0.0, aggression=0, sight=1), voice='none', pitch=1.0, pain=0.1,
                                   blood='none'),
        dict(kind='mussel', col=dict(shell={'c': '#1e2236', 'rough': 0.3}, ring='#2a3048', inside={'c': '#c8ccd8', 'rough': 0.2}, flesh='#e09060')),
        notes='A blue-black mussel shell, slightly open.')
species('sea_star', 'marine', 'sessile', 'Sea star', 'Sea floor', ['sea star', 'starfish', 'beach', 'sea floor'], ['survival'],
        ('model', 0.25, 1.8), dict(temper='passive', moves='walk', stats=dict(health=4, damage=0, speed=0.2, aggression=0, sight=2), voice='none', pitch=1.0, pain=0.1,
                                   blood='none', stride_f=0.05),
        dict(kind='star', col=dict(body='#e0602a', bump='#f4c8a0')),
        notes='An orange five-armed sea star that creeps slowly along.')
species('sea_urchin', 'marine', 'sessile', 'Sea urchin', 'Sea floor', ['sea urchin', 'urchin', 'spines', 'sea floor'], ['survival'],
        ('model', 0.1, 3.0), dict(temper='defensive', moves='static', stats=dict(health=4, damage=3, speed=0.0, aggression=20, sight=1), voice='none', pitch=1.0, pain=0.1,
                                  blood='none', attacks=[bite(0.05, cooldown=1.6, wind=0.4, hit=0.2)]),
        dict(kind='urchin', col=dict(body='#3a1a3a', spine='#4a2050')),
        notes='A dark purple ball of long spines; stepping on it hurts.')

# --------------------------------------------------------------------- snails, slugs, caterpillars, sea cucumbers

species('snail', 'insects', 'snake', 'Snail', 'Worms and snails', ['snail', 'shell', 'garden', 'slow'], ['survival'],
        ('model', 0.05, 4.0), dict(temper='passive', moves='walk', stats=dict(health=2, damage=0, speed=0.15, aggression=0, sight=4), voice='squelch', pitch=1.4, pain=0.3,
                                   blood='none', stride_f=0.05),
        dict(segs=10, girth=0.11, flat=0.55, tailf=0.35, neck=0.0, head=('blunt', 1.1, 1.0, 0.9), blunt_tail=False, eye=0.0, tongue=False, fangs=False, attack='bite',
             stalks=0.28, shell=(0.5, 0.26), idle_raise=6, wave=(0.12, 1.5), idle_amp=1.0,
             col=dict(body={'c': '#8a7a62', 'rough': 0.3}, belly='#7a6a54', head={'c': '#8a7a62', 'rough': 0.3}, shell='#9a6a38', shell2='#5a3a1a', eye='#1a1410',
                      mouth='#5a4a3a')),
        notes='A garden snail with a striped brown shell, creeping on its foot with its eye stalks up.')
species('slug', 'insects', 'snake', 'Slug', 'Worms and snails', ['slug', 'garden', 'slime', 'slow'], ['survival', 'horror'],
        ('model', 0.08, 3.0), dict(temper='passive', moves='walk', stats=dict(health=2, damage=0, speed=0.15, aggression=0, sight=4), voice='squelch', pitch=1.2, pain=0.3,
                                   blood='none', stride_f=0.05),
        dict(segs=12, girth=0.09, flat=0.7, tailf=0.4, neck=0.0, head=('blunt', 1.1, 1.0, 1.0), blunt_tail=False, eye=0.0, tongue=False, fangs=False, attack='bite',
             stalks=0.22, idle_raise=6, wave=(0.12, 1.5), idle_amp=1.0, pattern='spots',
             col=dict(body={'c': '#c86a1e', 'rough': 0.2}, belly='#d8902a', mark='#8a3a10', head={'c': '#c86a1e', 'rough': 0.2}, eye='#1a1410', mouth='#6a3010')),
        notes='A big glistening orange slug with eye stalks.')
species('caterpillar', 'insects', 'snake', 'Caterpillar', 'Insects', ['caterpillar', 'larva', 'insect', 'green', 'garden'], ['survival', 'fantasy'],
        ('model', 0.05, 4.0), dict(temper='passive', moves='walk', stats=dict(health=2, damage=0, speed=0.3, aggression=0, sight=4), voice='none', pitch=1.0, pain=0.3,
                                   blood='ichor', stride_f=0.08),
        dict(segs=11, girth=0.085, flat=0.95, tailf=0.15, neck=0.0, legs=2, leg_len=0.9, head=('blunt', 1.0, 1.1, 1.1), blunt_tail=True, eye=0.0, tongue=False, fangs=False,
             antennae=0.03, attack='bite', idle_raise=8, wave=(0.18, 6), pattern='rings3', idle_amp=1.0,
             col=dict(body='#7ac040', belly='#a8d870', mark='#1a1a14', band='#f0d020', head='#3a3020', leg='#3a3020', mouth='#2a2014')),
        notes='A plump green caterpillar with black-and-yellow bands, creeping along.')
species('sea_cucumber', 'marine', 'snake', 'Sea cucumber', 'Sea floor', ['sea cucumber', 'sea floor', 'slow'], ['survival'],
        ('model', 0.3, 1.8), dict(temper='passive', moves='walk', stats=dict(health=6, damage=0, speed=0.1, aggression=0, sight=2), voice='none', pitch=1.0, pain=0.2,
                                  blood='none', stride_f=0.04),
        dict(segs=10, girth=0.13, flat=0.75, tailf=0.3, neck=0.0, head=('blunt', 1.0, 1.0, 0.9), blunt_tail=True, eye=0.0, tongue=False, fangs=False, attack='bite',
             antennae=0.05, idle_raise=2, wave=(0.1, 1.0), pattern='spots', idle_amp=1.0,
             col=dict(body='#5a3a2a', belly='#7a5a44', mark='#c89060', head='#5a3a2a', leg='#e8c8a0', mouth='#3a2018')),
        notes='A fat, warty brown sea cucumber lying on the sea floor.')


# --------------------------------------------------------------------- review passes
# The review pass each species' frames were last looked at (review sheets and close-ups at
# 12 samples) and passed. Only checked species go into the packs.

CHECKED = {
    'crocodile': 2, 'alligator': 2, 'caiman': 2, 'gharial': 2, 'lizard': 2, 'gecko': 2, 'iguana': 2, 'chameleon': 2, 'monitor_lizard': 2, 'komodo_dragon': 2,
    'skink': 2, 'anole': 2, 'salamander': 2, 'newt': 2, 'axolotl': 2, 'snake': 2, 'cobra': 2, 'rattlesnake': 2, 'viper': 2, 'mamba': 2, 'sea_snake': 2,
    'caecilian': 2,
    'eel': 2, 'moray_eel': 2, 'octopus': 2, 'squid': 2, 'cuttlefish': 2, 'jellyfish': 2, 'box_jellyfish': 2, 'lions_mane_jellyfish': 2,
    'lobster': 2, 'shrimp': 2, 'krill_swarm': 2, 'seahorse': 2, 'clam': 2, 'oyster': 2, 'sea_star': 2, 'sea_urchin': 2, 'sea_cucumber': 2,
    'stingray': 2, 'electric_ray': 2, 'manta_ray': 2,
    'worm': 2, 'centipede': 2, 'millipede': 2, 'horseshoe_crab': 2, 'beetle': 2, 'stag_beetle': 2, 'rhinoceros_beetle': 2, 'ladybug': 2, 'cockroach': 2,
    'praying_mantis': 2, 'stick_insect': 2, 'leaf_insect': 2, 'grasshopper': 2, 'cricket': 2,
    'cicada': 1, 'butterfly': 1, 'moth': 1, 'dragonfly': 1, 'damselfly': 1, 'bumblebee': 1, 'wasp': 1, 'hornet': 1, 'spider': 1, 'tarantula': 1,
    'black_widow': 1, 'scorpion': 1, 'tick': 1, 'mite': 1, 'bee_swarm': 1, 'fly_swarm': 1, 'mosquito_swarm': 1, 'firefly_swarm': 1, 'locust_swarm': 1,
    'ant_swarm': 1, 'termite_swarm': 1, 'slug': 1, 'caterpillar': 1, 'crow': 2, 'raven': 2, 'eagle': 2, 'vulture': 2, 'pigeon': 2, 'penguin': 2, 'hawk':
    1, 'falcon': 1, 'kestrel': 1, 'condor': 1, 'owl': 1, 'magpie': 1, 'parrot': 1, 'macaw': 1, 'cockatoo': 1, 'toucan': 1, 'pheasant': 1, 'woodpecker': 1,
    'seagull': 1, 'albatross': 1, 'swan': 1, 'heron': 1, 'crane': 1, 'stork': 1, 'flamingo': 1, 'pelican': 1, 'peacock': 1, 'ostrich': 1, 'emu': 1,
    'snail': 1, 'songbird': 1, 'dove': 1, 'quail': 1, 'kingfisher': 1, 'hummingbird': 1,
    'puffin': 1, 'cassowary': 1, 'great_white_shark': 1, 'reef_shark': 1, 'tiger_shark': 1, 'hammerhead_shark': 1,
    'whale_shark': 1, 'swordfish': 1, 'marlin': 1, 'tuna': 1, 'fish': 1, 'salmon': 1,
    'piranha': 1, 'barracuda': 1, 'anglerfish': 1, 'lanternfish': 1, 'clownfish': 1, 'lionfish': 1,
    'pufferfish': 1, 'grouper': 1, 'frog': 2, 'tree_frog': 2, 'poison_dart_frog': 2, 'toad': 2,
    'tortoise': 2, 'turtle': 2, 'sea_turtle': 2, 'snapping_turtle': 2, 'crab': 2,
    'king_crab': 2,
    'sea_anemone': 1, 'mussel': 2, 'nautilus': 2, 'giant_squid': 2, 'python': 2, 'boa': 2,
    'giant_snake': 1, 'giant_spider_crab': 1,
}
for _sid, _p in CHECKED.items():
    SPECIES[_sid]['checked'] = _p


# ===================================================================== rendering (Blender)

def resolve(sid):
    S = SPECIES[sid]
    defaults, build, frames = FAMILIES[S['family']]
    P = dict(defaults)
    P.update(S['P'])
    P['moves'] = S['behave']['moves']
    P.setdefault('moves', 'walk')
    return S, P, build, frames


ORDER_PREFIX = ('idle', 'walk0', 'walk1', 'walk2', 'walk3', 'attack0', 'attack1', 'attack2', 'pain', 'death0', 'death1', 'death2', 'death3', 'death4', 'graze0', 'graze1')
TURNING = ('idle', 'walk', 'graze')
ELEV = 9
DEATH_ELEV = {'death2': 20, 'death3': 38, 'death4': 38}


def frame_list(F):
    out = []
    for name in ORDER_PREFIX:
        if name not in F:
            continue
        if name.startswith(TURNING):
            out.extend((name, k, f'{name}_r{k}') for k in range(5))
        else:
            out.append((name, 0, name))
    return out


def place(rig, F, name, k, lift):
    rig.turn.location = (0, 0, 0)
    rig.turn.rotation_euler = Euler((0, 0, R((0, 45, 90, 135, 180)[k])), 'XYZ')
    rig.label = f'{name} r{k}'
    pose_rig(rig, F[name])
    if name.startswith('death'):
        E.snap(rig)
        xs = [p.x for p in corners(rig)]
        rig.turn.location.x -= (min(xs) + max(xs)) / 2
    else:
        rig.turn.location.z = lift
    bpy.context.view_layer.update()


def render_species(sid):
    S, P, build, frames_fn = resolve(sid)
    M.clear_scene()
    E.lights()
    rig = E.Rig()
    rig.label = sid
    c = Paint(sid, P['col'])
    build(rig, P, c)
    F = frames_fn(rig, P)
    todo = frame_list(F)
    # One height for every frame but the deaths, so nothing jumps: the lowest point of them all on the ground.
    lo = 1e9
    for name, k, _ in todo:
        if not name.startswith('death'):
            place(rig, F, name, k, 0.0)
            lo = min(lo, min(p.z for p in corners(rig)))
    lift = -lo
    # The creature's size: how many model units one map unit is.
    kind, metres = S['real'][0], S['real'][1]
    ex = S['real'][2] if len(S['real']) > 2 else 1.0
    place(rig, F, 'idle', 2 if kind == 'len' else 0, lift)
    pts = corners(rig)
    if kind == 'h':
        model = max(p.z for p in pts) - min(p.z for p in pts)
    elif kind == 'model':
        model = P['_len']
    else:
        model = max(p.x for p in pts) - min(p.x for p in pts)
    k_units = metres * ex * U_PER_M / model  # map units per model unit
    if S['family'] == 'bug':
        k_units = max(k_units, 0.08 / model)  # tiny insects stay at least a hand long, so they read next to a person
    # The picture: wide and tall enough for every frame.
    # Parts nearer the camera than the ground spot (a snout, a wing, a body lying turned) show
    # below it, so each frame also gets room underneath and its own ground line (sheet.ground).
    need = 0.0
    lows = {}
    for name, k, fname in todo:
        place(rig, F, name, k, lift)
        e = R(DEATH_ELEV.get(name, ELEV))
        f = (1.5 + 7 * math.sin(e) * (name in DEATH_ELEV)) / 64
        upv = Vector((0, math.sin(e), math.cos(e)))
        cs = corners(rig)
        hi, lo_ = max(p.dot(upv) for p in cs), min(p.dot(upv) for p in cs)
        lows[fname] = lo_
        need = max(need, 2 * max(abs(p.x) for p in cs) * 1.04, hi / (1 - f) * 1.03, (hi - lo_) * 1.06)
    size = max(0.1, math.ceil(need * k_units * 100) / 100)  # the app's smallest sheet size
    tiles = 1 if size <= 1.45 else 2 if size <= 3.2 else 3
    ortho = size / k_units
    px = 256 * tiles
    M.scene.render.resolution_x = px
    M.scene.render.resolution_y = px
    place(rig, F, 'idle', 0, lift)
    top = max(p.z for p in corners(rig))
    # The pool a body leaves.
    pool = empty('pool')
    bl = S['behave'].get('blood', 'blood')
    blood = P.get('pool_col', {'ichor': (0.1, 0.13, 0.015), 'oil': (0.01, 0.01, 0.01)}.get(bl, (0.16, 0.01, 0.01)))
    plen = P.get('pool', 1.0) * P.get('pool_r', 0.6) * (P['body'][1] * 2 if 'body' in P else P.get('_len', model) * 0.32)
    cyl(pool, 1.0, 0.004, (0, 0, 0.002), m=M.mat(f'wl_{sid}_pool', blood, 0.0, 0.15), seg=24, name='pool_disc', axis='Z')
    pool.scale = (plen, plen * 0.55, 1)
    cams = {}
    names = []
    grounds = {}
    for name, k, fname in todo:
        e = R(DEATH_ELEV.get(name, ELEV))
        g0 = 1.5 + 7 * math.sin(e) * (name in DEATH_ELEV)
        grounds[fname] = round(max(g0, -lows[fname] / ortho * 64 + 0.6), 2)
    only = os.environ.get('SFM_FRAMES')
    for name, k, fname in todo:
        if only and name not in only.split(','):
            continue
        place(rig, F, name, k, lift)
        elev = DEATH_ELEV.get(name, ELEV)
        key = (elev, grounds[fname])
        if key not in cams:
            cams[key] = wl_camera(ortho, elev, grounds[fname])
        M.scene.camera = cams[key]
        show_pool = 'pool' in F[name].get('show', ()) and bl != 'none'
        for o in [pool, *pool.children_recursive]:
            o.hide_render = not show_pool
        if show_pool:
            cen = rig.joints['body'].matrix_world.translation
            pool.location = (cen.x, cen.y, 0)
        M.render(os.path.join(OUT, f'wl_{sid}_{fname}.png'))
        names.append(fname)
    return {'size': size, 'tiles': tiles, 'height': round(top * k_units, 3), 'length': round(model * k_units, 3), 'frames': [f for _, _, f in todo],
            'ground': [grounds[f] for _, _, f in todo]}


def wl_camera(ortho, elev, ground_px):
    """enemies.camera with the ground spot ground_px (of 64) above the picture's bottom."""
    cam = bpy.data.cameras.new('wildlife')
    cam.type = 'ORTHO'
    cam.ortho_scale = ortho
    ob = bpy.data.objects.new('wildlife', cam)
    M.COLL.objects.link(ob)
    e = R(elev)
    margin = ortho * ground_px / 64
    target = Vector((0, 0, (ortho / 2 - margin) / math.cos(e)))
    look = Vector((0, math.cos(e), -math.sin(e)))
    ob.location = target - look * 10
    ob.rotation_euler = look.to_track_quat('-Z', 'Y').to_euler()
    return ob


def main_blender():
    want = _want or ['all']
    ids = []
    for w in want:
        if w in SPECIES:
            ids.append(w)
        elif w == 'all':
            ids.extend(SPECIES)
        else:
            ids.extend(s for s, v in SPECIES.items() if v['pack'] == w)
    meta_path = os.path.join(OUT, 'wildlife.json')
    for sid in ids:
        meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
        try:
            meta[sid] = render_species(sid)
        except Exception:
            import traceback
            traceback.print_exc()
            print('WILDLIFE FAILED', sid, flush=True)
            continue
        with open(meta_path, 'w') as f:
            json.dump(meta, f, indent=1)
        print('WILDLIFE', sid, meta[sid]['size'], meta[sid]['tiles'], flush=True)
    print('WILDLIFE DONE', OUT)


# ===================================================================== sheets (plain Python)

def main_sheets(args):
    import numpy as np
    from PIL import Image, ImageDraw

    out_dir = os.path.join(ROOT, 'tools', 'art', 'out', 'wildlife')
    cre_dir = os.path.join(ROOT, 'src', 'assets', 'builtin', 'creatures')
    meta = json.load(open(os.path.join(out_dir, 'wildlife.json')))
    want = [w for a in args if not a.startswith('--') for w in a.split(',') if w]
    ids = [s for s in meta if s in SPECIES and (not want or s in want or SPECIES[s]['pack'] in want)]
    COLS, CANVAS = 8, 64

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

    def sheet(sid, info, sizes):
        names = info['frames']
        cell = CANVAS * info['tiles']
        smalls = []
        for n in names:
            src = Image.open(os.path.join(out_dir, f'wl_{sid}_{n}.png')).convert('RGBA')
            smalls.append(harden(src.resize((cell, cell), Image.Resampling.BOX)))
        strip = Image.new('RGBA', (cell * len(smalls), cell))
        for k, im in enumerate(smalls):
            strip.paste(im, (k * cell, 0))
        vis = np.array(strip)[:, :, 3] > 0
        which = accent_split(strip)
        pals = []
        for g, n in enumerate(sizes):
            px = np.array(strip)[:, :, :3][vis & (which == g)]
            pals.append(Image.fromarray(px.reshape(1, -1, 3).astype(np.uint8), 'RGB').quantize(colors=n, method=Image.Quantize.MEDIANCUT) if len(px) else None)
        rows = math.ceil(len(names) / COLS)
        atlas = Image.new('RGBA', (COLS * cell, rows * cell), (0, 0, 0, 0))
        for k, im in enumerate(smalls):
            a = im.getchannel('A')
            w = accent_split(im)
            q = np.zeros((cell, cell, 4), np.uint8)
            for g, pal in enumerate(pals):
                if pal is not None:
                    part = np.array(im.convert('RGB').quantize(palette=pal, dither=Image.Dither.NONE).convert('RGBA'))
                    q[w == g] = part[w == g]
            q = Image.fromarray(q)
            q.putalpha(a)
            arr = np.array(q)
            arr[arr[:, :, 3] == 0, :3] = 0
            atlas.paste(outline(Image.fromarray(arr)), ((k % COLS) * cell, (k // COLS) * cell))
        return atlas

    packs = {}
    made = {}
    for sid in meta:
        if sid not in SPECIES:
            continue
        S = SPECIES[sid]
        info = meta[sid]
        pdir = os.path.join(cre_dir, f"wildlife-{S['pack']}")
        os.makedirs(pdir, exist_ok=True)
        if sid in ids:
            atlas = sheet(sid, info, S['P'].get('palette', (14, 40)))
            out_png = os.path.join(pdir, f'{sid}.png')
            if S['checked'] > 0:
                atlas.save(out_png, optimize=True)
            elif os.path.exists(out_png):
                os.remove(out_png)  # not reviewed yet: kept out of the pack
            made[sid] = atlas
        packs.setdefault(S['pack'], {})[sid] = entry(sid, S, info)
    for pack, entries in packs.items():
        doc = {'pack': f'wildlife-{pack}', 'creatures': {k: v for k, v in entries.items() if SPECIES[k]['checked'] > 0}}
        with open(os.path.join(cre_dir, f'wildlife-{pack}.json'), 'w', newline='\n') as f:
            f.write(json.dumps(doc, indent=1) + '\n')
    # Review sheets: each creature's sheet at 2x with its name, and a strip at game scale beside a soldier.
    soldier = Image.open(os.path.join(ROOT, 'src', 'assets', 'builtin', 'sprites', 'enemy_soldier.png')).convert('RGBA')
    tiles = []
    for sid, atlas in made.items():
        info = meta[sid]
        big = atlas.resize((atlas.width * 2, atlas.height * 2), Image.Resampling.NEAREST)
        ppu = 160  # pixels per map unit in the scale strip
        sw = int(64 * ppu / 64)
        strip_h = int(ppu * 1.05)
        scale_im = Image.new('RGBA', (big.width, strip_h), (52, 54, 60, 255))
        sol = soldier.resize((sw, sw), Image.Resampling.NEAREST)
        scale_im.alpha_composite(sol, (8, strip_h - sw - 4))
        cell = CANVAS * info['tiles']
        names = info['frames']
        x = 8 + sw + 8
        for fname in ('idle_r0', 'idle_r2', 'walk0_r2', 'walk2_r2', 'attack1', 'death4'):
            if fname not in names:
                continue
            i = names.index(fname)
            fr = atlas.crop(((i % COLS) * cell, (i // COLS) * cell, (i % COLS + 1) * cell, (i // COLS + 1) * cell))
            px = max(1, int(round(info['size'] * ppu)))
            fr = fr.resize((px, px), Image.Resampling.NEAREST)
            if x + px > scale_im.width:
                break
            g = info['ground'][i] if info.get('ground') else 1.5
            scale_im.alpha_composite(fr, (x, strip_h - px - 4 + int(px * g / 64)))
            x += px + 6
        d = ImageDraw.Draw(scale_im)
        d.text((x + 6, 6), f"{sid}  size {info['size']}  len {info.get('length')}u  tiles {info['tiles']}  checked {SPECIES[sid]['checked']}", fill=(255, 255, 255, 255))
        panel = Image.new('RGBA', (big.width, big.height + strip_h), (40, 42, 48, 255))
        panel.alpha_composite(big, (0, 0))
        panel.alpha_composite(scale_im, (0, big.height))
        tiles.append((sid, panel))
    k = 0
    while tiles:
        group, h = [], 0
        while tiles and h + tiles[0][1].height < 2400:
            group.append(tiles.pop(0))
            h += group[-1][1].height + 6
        if not group:
            group.append(tiles.pop(0))
        W = max(p.width for _, p in group)
        sheet_im = Image.new('RGBA', (W, sum(p.height + 6 for _, p in group)), (30, 31, 35, 255))
        y = 0
        for _, p in group:
            sheet_im.alpha_composite(p, (0, y))
            y += p.height + 6
        name = os.path.join(out_dir, f"review_{'_'.join(s for s, _ in group)[:60]}.png")
        sheet_im.save(name)
        print('review', name)
        k += 1


# The game's voice presets (docs/catalog/claims/voice-presets.md) and pitch for each species.
VOICES = {
    'crow': ('crow', 1.0), 'raven': ('crow', 0.8), 'magpie': ('crow', 1.2), 'eagle': ('bird-of-prey', 1.0), 'hawk': ('bird-of-prey', 1.15),
    'falcon': ('bird-of-prey', 1.3), 'kestrel': ('bird-of-prey', 1.4), 'vulture': ('bird-of-prey', 0.8), 'condor': ('bird-of-prey', 0.75), 'owl': ('owl', 0.9),
    'pigeon': ('dove', 1.0), 'dove': ('dove', 1.1), 'penguin': ('donkey', 1.6), 'parrot': ('parrot', 1.0), 'macaw': ('parrot', 0.85), 'cockatoo': ('parrot', 0.95),
    'toucan': ('parrot', 1.1), 'peacock': ('gull', 0.85), 'flamingo': ('goose', 1.2), 'ostrich': ('big-bird', 1.0), 'emu': ('big-bird', 1.05),
    'cassowary': ('big-bird', 1.0), 'puffin': ('gull', 1.2), 'swan': ('goose', 0.9), 'heron': ('goose', 1.1), 'crane': ('goose', 1.1), 'stork': ('goose', 1.1),
    'pelican': ('goose', 0.85), 'seagull': ('gull', 1.0), 'albatross': ('gull', 0.8), 'kingfisher': ('songbird', 1.2), 'woodpecker': ('songbird', 1.1),
    'songbird': ('songbird', 1.1), 'quail': ('chicken', 1.3), 'pheasant': ('chicken', 1.3), 'hummingbird': ('songbird', 1.3),
    'crocodile': ('crocodile', 1.0), 'alligator': ('crocodile', 0.95), 'caiman': ('crocodile', 1.2), 'gharial': ('crocodile', 1.0), 'komodo_dragon': ('crocodile', 1.3),
    'monitor_lizard': ('snake', 1.2), 'lizard': ('snake', 1.4), 'gecko': ('snake', 1.6), 'iguana': ('snake', 1.3), 'chameleon': ('snake', 1.5), 'skink': ('snake', 1.5),
    'anole': ('snake', 1.6), 'snake': ('snake', 1.0), 'cobra': ('snake', 1.0), 'python': ('snake', 0.7), 'boa': ('snake', 0.8), 'rattlesnake': ('rattlesnake', 1.0),
    'viper': ('rattlesnake', 1.1), 'mamba': ('snake', 0.95), 'sea_snake': ('snake', 1.1), 'caecilian': ('parasite', 0.8), 'tortoise': ('snake', 0.8),
    'turtle': ('snake', 0.9), 'sea_turtle': ('snake', 0.8), 'snapping_turtle': ('snake', 0.7), 'frog': ('frog', 1.0), 'tree_frog': ('frog', 1.6),
    'poison_dart_frog': ('frog', 1.8), 'toad': ('frog', 0.8), 'salamander': ('sludge', 1.6), 'newt': ('sludge', 1.7), 'axolotl': ('fish', 1.2),
    'crab': ('crab', 1.0), 'king_crab': ('crab', 0.8), 'giant_spider_crab': ('crab', 0.6), 'giant_snake': ('snake', 0.5), 'lobster': ('crab', 0.9), 'shrimp': ('crab', 1.4), 'horseshoe_crab': ('crab', 0.9),
    'beetle': ('insect', 1.5), 'stag_beetle': ('insect', 1.3), 'rhinoceros_beetle': ('insect', 1.2), 'ladybug': ('insect', 1.8), 'cockroach': ('insect', 1.5),
    'praying_mantis': ('insect', 1.4), 'stick_insect': ('insect', 1.6), 'leaf_insect': ('insect', 1.6), 'grasshopper': ('cricket', 1.0), 'cricket': ('cricket', 1.1),
    'cicada': ('cricket', 0.8), 'butterfly': ('spirit', 1.3), 'moth': ('wasp', 1.1), 'dragonfly': ('wasp', 0.9), 'damselfly': ('wasp', 1.1), 'bumblebee': ('wasp', 1.0),
    'wasp': ('wasp', 1.0), 'hornet': ('wasp', 0.85), 'spider': ('spider', 1.4), 'tarantula': ('spider', 1.2), 'black_widow': ('spider', 1.5), 'scorpion': ('insect', 1.3),
    'tick': ('spider', 1.8), 'mite': ('spider', 1.9), 'centipede': ('insect', 1.4), 'millipede': ('insect', 1.5), 'caterpillar': ('parasite', 1.2),
    'worm': ('parasite', 0.8), 'snail': ('sludge', 1.6), 'slug': ('sludge', 1.5), 'bee_swarm': ('wasp', 1.2), 'fly_swarm': ('wasp', 1.4),
    'mosquito_swarm': ('wasp', 1.9), 'firefly_swarm': ('swarm', 1.3), 'locust_swarm': ('swarm', 1.0), 'ant_swarm': ('swarm', 1.2), 'termite_swarm': ('swarm', 1.3),
}


def voice_of(sid, S):
    if sid in VOICES:
        return VOICES[sid]
    fam = S['family']
    if fam in ('fish', 'ray', 'ceph', 'jelly', 'seahorse', 'sessile') or S['pack'] == 'marine':
        big = sid.endswith('shark') or sid in ('giant_squid', 'manta_ray')
        return ('fish', 0.7 if big else 0.8 if fam == 'ceph' else 1.0)
    return (S['behave']['voice'], S['behave'].get('pitch', 1.0))


def entry(sid, S, info):
    B = S['behave']
    P = dict(FAMILIES[S['family']][0])
    P.update(S['P'])
    length = info.get('length', 0.3)
    radius = round(max(0.05, min(0.9, length * 0.32)), 2)
    hit = round(max(0.4, info['height'] * 8), 1)
    reach = radius + 0.24 + max(0.12, length * 0.3)
    attacks = []
    for a in B.get('attacks') or [melee(reach)]:
        a = dict(a)
        if '_extra' in a:
            a['maxRange'] = round(radius + 0.24 + a.pop('_extra'), 2)
        attacks.append(a)
    e = {
        'name': S['name'],
        'group': 'animals',
        'family': S['heading'],
        'tags': S['tags'],
        'packs': S['packs'],
        # The app takes sheet sizes from 0.1 up: a smaller picture is shown that much bigger.
        'sheet': {'file': f'{sid}.png', 'cols': 8, 'tiles': info['tiles'], 'size': max(0.1, info['size']), 'height': info['height'],
                  'frames': info['frames'],
                  'ground': info.get('ground') or [round(1.5 + 7 * math.sin(math.radians(DEATH_ELEV[n])), 2) if n in DEATH_ELEV else 1.5 for n in info['frames']]},
        'def': {'radius': radius, 'height': hit, 'stride': round(B.get('stride', max(0.03, length * B.get('stride_f', 0.35))), 3), 'painChance': B.get('pain', 0.5),
                'keepAway': B.get('keepAway', 0), 'blood': B.get('blood', 'blood'), 'attacks': attacks},
        'stats': B['stats'],
        'temper': B['temper'],
        'moves': B['moves'],
        'voice': dict(zip(('preset', 'pitch'), voice_of(sid, S))),
        'boss': False,
        'notes': S['notes'],
    }
    if B['moves'] == 'fly':
        e['fly'] = {'height': B.get('hover', 5)}
    if B['moves'] == 'swim':
        e['def']['swims'] = True
    return e


# ===================================================================== catalog claims and licence

CLAIM = {
    # Birds
    'Eagle': ['eagle'], 'Hawk': ['hawk'], 'Falcon': ['falcon'], 'Kestrel': ['kestrel'], 'Owl': ['owl'], 'Vulture': ['vulture'], 'Condor': ['condor'],
    'Raven': ['raven'], 'Crow': ['crow'], 'Magpie': ['magpie'], 'Parrot': ['parrot'], 'Macaw': ['macaw'], 'Cockatoo': ['cockatoo'], 'Toucan': ['toucan'],
    'Peacock': ['peacock'], 'Flamingo': ['flamingo'], 'Ostrich': ['ostrich'], 'Emu': ['emu'], 'Cassowary': ['cassowary'], 'Penguin': ['penguin'],
    'Puffin': ['puffin'], 'Swan': ['swan'], 'Heron': ['heron'], 'Crane': ['crane'], 'Stork': ['stork'], 'Pelican': ['pelican'], 'Seagull': ['seagull'],
    'Albatross': ['albatross'], 'Kingfisher': ['kingfisher'], 'Woodpecker': ['woodpecker'], 'Songbird': ['songbird'], 'Pigeon': ['pigeon'], 'Dove': ['dove'],
    'Quail': ['quail'], 'Pheasant': ['pheasant'], 'Other birds': ['hummingbird'],
    # Reptiles and amphibians
    'Crocodile': ['crocodile'], 'Alligator': ['alligator'], 'Caiman': ['caiman'], 'Gharial': ['gharial'], 'Turtle': ['turtle'], 'Tortoise': ['tortoise'],
    'Sea turtle': ['sea_turtle'], 'Snapping turtle': ['snapping_turtle'], 'Lizard': ['lizard'], 'Gecko': ['gecko'], 'Iguana': ['iguana'], 'Chameleon': ['chameleon'],
    'Monitor lizard': ['monitor_lizard'], 'Komodo dragon': ['komodo_dragon'], 'Skink': ['skink'], 'Anole': ['anole'], 'Cobra': ['cobra'], 'Python': ['python'],
    'Boa': ['boa'], 'Rattlesnake': ['rattlesnake'], 'Viper': ['viper'], 'Mamba': ['mamba'], 'Constrictor': ['python', 'boa'], 'Sea snake': ['sea_snake'],
    'Frog': ['frog'], 'Tree frog': ['tree_frog'], 'Poison dart frog': ['poison_dart_frog'], 'Toad': ['toad'], 'Salamander': ['salamander'], 'Newt': ['newt'],
    'Axolotl': ['axolotl'], 'Caecilian': ['caecilian'], 'Snake': ['snake'],
    # Marine life
    'Great white shark': ['great_white_shark'], 'Hammerhead shark': ['hammerhead_shark'], 'Tiger shark': ['tiger_shark'], 'Whale shark': ['whale_shark'],
    'Reef shark': ['reef_shark'], 'Manta ray': ['manta_ray'], 'Stingray': ['stingray'], 'Electric ray': ['electric_ray'], 'Swordfish': ['swordfish'],
    'Marlin': ['marlin'], 'Tuna': ['tuna'], 'Salmon': ['salmon'], 'Piranha': ['piranha'], 'Barracuda': ['barracuda'], 'Eel': ['eel'], 'Moray eel': ['moray_eel'],
    'Anglerfish': ['anglerfish'], 'Lanternfish': ['lanternfish'], 'Seahorse': ['seahorse'], 'Clownfish': ['clownfish'], 'Lionfish': ['lionfish'],
    'Pufferfish': ['pufferfish'], 'Grouper': ['grouper'], 'Octopus': ['octopus'], 'Giant squid': ['giant_squid'], 'Cuttlefish': ['cuttlefish'],
    'Jellyfish': ['jellyfish', 'box_jellyfish', 'lions_mane_jellyfish'], 'Sea anemone': ['sea_anemone'], 'Coral': ['prop:coral'], 'Crab': ['crab'], 'King crab': ['king_crab'],
    'Lobster': ['lobster'], 'Shrimp': ['shrimp'], 'Prawn': ['shrimp'], 'Krill': ['krill_swarm'], 'Sea star': ['sea_star'], 'Sea urchin': ['sea_urchin'],
    'Sea cucumber': ['sea_cucumber'], 'Clam': ['clam'], 'Oyster': ['oyster'], 'Mussel': ['mussel'], 'Nautilus': ['nautilus'],
    'Shark': ['great_white_shark', 'reef_shark', 'tiger_shark', 'hammerhead_shark'], 'Ray': ['stingray', 'manta_ray', 'electric_ray'], 'Squid': ['squid'],
    'Fish': ['fish'], 'Other underwater creatures': ['box_jellyfish', 'lions_mane_jellyfish', 'lanternfish', 'sea_cucumber'],
    # Invertebrates and insects
    'Butterfly': ['butterfly'], 'Moth': ['moth'], 'Bee': ['bee_swarm'], 'Bumblebee': ['bumblebee'], 'Wasp': ['wasp'], 'Hornet': ['hornet'], 'Ant': ['ant_swarm'],
    'Termite': ['termite_swarm'], 'Beetle': ['beetle'], 'Stag beetle': ['stag_beetle'], 'Rhinoceros beetle': ['rhinoceros_beetle'], 'Ladybug': ['ladybug'],
    'Firefly': ['firefly_swarm'], 'Dragonfly': ['dragonfly'], 'Damselfly': ['damselfly'], 'Grasshopper': ['grasshopper'], 'Cricket': ['cricket'],
    'Locust': ['locust_swarm'], 'Praying mantis': ['praying_mantis'], 'Stick insect': ['stick_insect'], 'Leaf insect': ['leaf_insect'], 'Cicada': ['cicada'],
    'Mosquito': ['mosquito_swarm'], 'Fly': ['fly_swarm'], 'Cockroach': ['cockroach'], 'Caterpillar': ['caterpillar'], 'Worm': ['worm'], 'Snail': ['snail'],
    'Slug': ['slug'], 'Spider': ['spider'], 'Tarantula': ['tarantula'], 'Black widow': ['black_widow'], 'Scorpion': ['scorpion'], 'Centipede': ['centipede'],
    'Millipede': ['millipede'], 'Tick': ['tick'], 'Mite': ['mite'], 'Horseshoe crab': ['horseshoe_crab'],
}
CLAIM_NOTES = {
    'Coral': 'The coral in props-nature (scenery); not made again as a creature, which would take the same id.', 'Constrictor': 'Python and boa.', 'Prawn': 'Same creature as "Shrimp".', 'Shark': 'Great white, reef, tiger and hammerhead sharks.',
    'Ray': 'Stingray, manta and electric ray.', 'Other birds': 'Hummingbird.', 'Other underwater creatures': "Box jellyfish, lion's mane jellyfish, lanternfish, sea cucumber.",
    'Bee': 'A bee swarm (one creature drawn as a cloud of bees).', 'Ant': 'An ant swarm on the ground.', 'Termite': 'A termite swarm on the ground.',
    'Firefly': 'A cloud of glowing fireflies.', 'Locust': 'A locust swarm.', 'Mosquito': 'A mosquito swarm.', 'Fly': 'A swarm of flies.', 'Krill': 'A krill swarm.',
    'Jellyfish': "Also box jellyfish and lion's mane jellyfish.", 'Fish': 'A perch-like freshwater fish; see the Fish family for many more.',
    'Songbird': 'A robin.', 'Owl': 'A horned owl.',
}
SUBS = ('Birds', 'Reptiles and amphibians', 'Marine life', 'Invertebrates and insects')


def main_claims():
    """docs/catalog/claims/wildlife.json: every entry whose creatures have all passed review."""
    cat = json.load(open(os.path.join(ROOT, 'docs', 'catalog', 'catalog.json'), encoding='utf-8'))
    out, missing = [], []
    stamp = os.environ.get('SFM_REVIEW_DATE', '2026-12-06')
    for e in cat['entries']:
        if e.get('cat') != 'Animals and wildlife' or e.get('sub') not in SUBS:
            continue
        sids = CLAIM.get(e['name'])
        if not sids:
            missing.append(e['name'])
            continue
        own = [s for s in sids if ':' not in s]  # 'prop:coral' and the like: someone else's asset
        if not all(SPECIES[s]['checked'] > 0 for s in own):
            continue
        if own:
            p = min(SPECIES[s]['checked'] for s in own)
            note = ((CLAIM_NOTES.get(e['name']) or '') + f' wildlife pack; checked on review pass {p} (preview renders, {stamp}).').strip()
        else:
            note = CLAIM_NOTES.get(e['name']) or ''
        out.append({'name': e['name'], 'cat': e['cat'], 'sub': e['sub'], 'covers': [s if ':' in s else f'creature:{s}' for s in sids], 'notes': note})
    path = os.path.join(ROOT, 'docs', 'catalog', 'claims', 'wildlife.json')
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print('claims', len(out), 'written;', 'no mapping for:', missing)


if BLENDER:
    main_blender()
elif __name__ == '__main__':
    if '--sheets' in sys.argv:
        main_sheets(sys.argv[1:])
    elif '--claims' in sys.argv:
        main_claims()
    else:
        print(__doc__)
