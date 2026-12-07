"""
Original animals for Simple FPS Maker: wild, farm and marine mammals (and the farm birds),
plus the hostile "animal threats". Every animal is a recipe for one of a few parametric
bodies built from simple shapes (balls, cones, lofted tubes) on a joint rig:

  quad    four legs: cats, dogs, bears, hoofed animals, rodents, ...
  ape     a primate that knuckle-walks or stands
  marine  a whale or dolphin body; also seals, sea cows
  bird    a ground bird (farm birds)
  hopper  kangaroos
  bat     a flying bat

A recipe sets the body's length, legs and neck, the head and ears, horns, antlers, tusks
or a trunk, the tail, and the coat (colours and procedural markings: stripes, spots,
rosettes, patches). Poses for every frame (standing, a gait, grazing, attacks, pain,
death) are worked out from the same numbers. Nothing is downloaded, traced or generated:
the shapes and colours are all made here.

Two ways to run it:

  node tools/art/blender-queue.mjs tools/art/animals.py -- tools/art/out/animals/renders lion,tiger
      renders the frames (Blender; ids, pack names like animals-cats, or "all")
  python tools/art/animals.py sheets [ids]
      turns the renders into sprite sheets, writes the creature packs
      (src/assets/builtin/creatures/animals-*.json) and review sheets (tools/art/out/animals)
  python tools/art/animals.py claims
SFM_ANIMAL_RESUME=<unix time> skips animals whose frames were all rendered after that time (to go on after a crash).
      writes docs/catalog/claims/animals.json for what has been built
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
try:
    import bpy  # noqa: F401

    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False

U = 0.8 / 1.8  # map units per metre (a 1.8 m person is 0.8 units tall)


def lin(hexstr):
    """'#rrggbb' (sRGB) to linear RGB for Blender."""
    h = hexstr.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# ===================================================================== species data
# Each species: the body recipe ("body") and its pack entry (name, behaviour, numbers).
# Body numbers are in units of the animal's withers height (h = 1), so one template
# serves big and small; "m" is the real height in metres (top of the standing animal),
# "scale" makes very small animals a bit bigger than life so they stay readable.

SPECIES = {}
ORDER = []


def species(sid, pack, name, family, body, **entry):
    SPECIES[sid] = dict(id=sid, pack=pack, name=name, family=family, body=body, **entry)
    ORDER.append(sid)


def merged(_tpl, **over):
    """A template with some numbers changed (nested dicts are merged one level deep)."""
    out = {k: (dict(v) if isinstance(v, dict) else v) for k, v in _tpl.items()}
    for k, v in over.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict) and not v.get('_replace'):
            out[k] = {**out[k], **v}
        else:
            out[k] = v
    return out


# --------------------------------------------------------------------- templates

CAT = dict(
    kind='quad', L=1.55, D=0.46, W=0.78, rump=0.98, rumpD=0.86, belly=0.8, sag=0.0,
    neck=dict(len=0.3, angle=32, r0=0.21, r1=0.15, flat=0.85),
    head=dict(skull=(0.15, 0.15, 0.14), muzzle=(0.12, 0.15, 0.11), mz=-0.05, drop=12, taper=0.8, pitch=8,
              nose='pad', jaw=0.85, teeth='fangs', eye=(0.6, 0.22), eye_r=0.022,
              ears=dict(kind='round', size=(0.075, 0.085), at=(0.62, 0.2, 0.72), tilt=18, back=-8)),
    legs=dict(foot='paw', r=0.075, front=(0.44, 0.47, 0.16), hind=(0.47, 0.47, 0.3), splay=0.3, claws=False),
    tail=dict(kind='thin', len=0.95, r=0.045, angle=35, bend=-14, segs=4),
    gait=dict(kind='gallop', stride=0.62, lift=0.2),
    attack='pounce', graze='rest',
)

DOG = dict(
    kind='quad', L=1.25, D=0.47, W=0.76, rump=0.97, rumpD=0.84, belly=0.8, sag=0.0,
    neck=dict(len=0.3, angle=38, r0=0.19, r1=0.14, flat=0.82),
    head=dict(skull=(0.13, 0.14, 0.125), muzzle=(0.22, 0.11, 0.1), mz=-0.04, drop=6, taper=0.6, pitch=12,
              nose='pad', jaw=0.85, teeth='fangs', eye=(0.55, 0.3), eye_r=0.02,
              ears=dict(kind='point', size=(0.1, 0.11), at=(0.55, 0.25, 0.75), tilt=14, back=-4)),
    legs=dict(foot='paw', r=0.068, front=(0.44, 0.47, 0.17), hind=(0.46, 0.46, 0.3), splay=0.3, claws=False),
    tail=dict(kind='bushy', len=0.7, r=0.06, angle=40, bend=-6, segs=3),
    gait=dict(kind='gallop', stride=0.58, lift=0.2),
    attack='bite', graze='sniff',
)

HORSE = dict(
    kind='quad', L=1.45, D=0.45, W=0.72, rump=1.0, rumpD=0.9, belly=0.95, sag=0.02,
    neck=dict(len=0.62, angle=52, r0=0.2, r1=0.1, flat=0.62, crest=0.05),
    head=dict(skull=(0.09, 0.11, 0.1), muzzle=(0.42, 0.11, 0.12), mz=-0.02, drop=8, taper=0.72, pitch=72,
              nose='soft', jaw=0.75, teeth=None, eye=(0.95, 0.35), eye_r=0.022, eye_y=0.25,
              ears=dict(kind='point', size=(0.11, 0.06), at=(0.5, 0.35, 0.85), tilt=8, back=8)),
    legs=dict(foot='hoof', r=0.058, front=(0.36, 0.42, 0.32), hind=(0.4, 0.44, 0.4), splay=0.28, fold=(-12, -6)),
    tail=dict(kind='horse', len=0.75, r=0.05, angle=28, bend=-4, segs=3),
    gait=dict(kind='trot', stride=0.6, lift=0.16),
    attack='rear', graze='graze',
)

COW = merged(HORSE, L=1.55, D=0.55, W=0.75, rump=1.0, rumpD=0.95, belly=1.05,
             neck=dict(len=0.38, angle=26, r0=0.22, r1=0.14, flat=0.62, crest=0.0, dewlap=0.08),
             head=dict(skull=(0.12, 0.12, 0.12), muzzle=(0.3, 0.15, 0.14), mz=-0.02, drop=6, taper=0.92, pitch=55,
                       nose='wide', jaw=0.8, teeth=None, eye=(0.95, 0.3), eye_r=0.024, eye_y=0.3,
                       ears=dict(kind='side', size=(0.12, 0.06), at=(0.85, 0.2, 0.45), tilt=80, back=10)),
             legs=dict(foot='cloven', r=0.065, front=(0.34, 0.4, 0.3), hind=(0.38, 0.42, 0.36), splay=0.3, fold=(-12, -6)),
             tail=dict(kind='tuft', len=0.85, r=0.03, angle=12, bend=-2, segs=3),
             gait=dict(kind='walk', stride=0.45, lift=0.12), attack='gore')

DEER = merged(HORSE, L=1.3, D=0.42, W=0.68, rump=1.02, rumpD=0.86, belly=0.85,
              neck=dict(len=0.5, angle=55, r0=0.15, r1=0.085, flat=0.7, crest=0.0),
              head=dict(skull=(0.085, 0.1, 0.09), muzzle=(0.24, 0.08, 0.08), mz=-0.02, drop=10, taper=0.6, pitch=62,
                        nose='dark', jaw=0.8, teeth=None, eye=(0.95, 0.35), eye_r=0.024, eye_y=0.2,
                        ears=dict(kind='point', size=(0.16, 0.08), at=(0.7, 0.3, 0.7), tilt=55, back=-10)),
              legs=dict(foot='cloven', r=0.042, front=(0.36, 0.44, 0.34), hind=(0.42, 0.46, 0.44), splay=0.26, fold=(-12, -4)),
              tail=dict(kind='flag', len=0.2, r=0.05, angle=30, bend=0, segs=1),
              gait=dict(kind='bound', stride=0.7, lift=0.22), attack='gore', graze='graze')

PIG = merged(COW, L=1.6, D=0.66, W=0.8, rump=0.98, rumpD=0.95, belly=1.05,
             neck=dict(len=0.12, angle=10, r0=0.3, r1=0.26, flat=0.85, crest=0.0),
             head=dict(skull=(0.17, 0.18, 0.17), muzzle=(0.3, 0.15, 0.13), mz=-0.04, drop=8, taper=0.72, pitch=20,
                       nose='disc', jaw=0.8, teeth=None, eye=(0.75, 0.25), eye_r=0.02, eye_y=0.0,
                       ears=dict(kind='floppy', size=(0.14, 0.12), at=(0.6, 0.15, 0.75), tilt=-30, back=-50)),
             legs=dict(foot='cloven', r=0.07, front=(0.4, 0.42, 0.18), hind=(0.42, 0.42, 0.22), splay=0.3, fold=(-8, 0)),
             tail=dict(kind='curly', len=0.25, r=0.025, angle=50, bend=50, segs=3),
             gait=dict(kind='trot', stride=0.4, lift=0.12), attack='gore', graze='root')

BEAR = merged(DOG, L=1.55, D=0.56, W=0.85, rump=0.95, rumpD=0.9, belly=0.95,
              neck=dict(len=0.22, angle=18, r0=0.24, r1=0.2, flat=0.85, hump=0.1),
              head=dict(skull=(0.17, 0.16, 0.15), muzzle=(0.17, 0.12, 0.1), mz=-0.05, drop=8, taper=0.75, pitch=10,
                        nose='pad', jaw=0.85, teeth='fangs', eye=(0.5, 0.28), eye_r=0.018,
                        ears=dict(kind='round', size=(0.06, 0.07), at=(0.68, 0.3, 0.75), tilt=20, back=0)),
              legs=dict(foot='plant', r=0.1, front=(0.45, 0.45, 0.12), hind=(0.5, 0.42, 0.26), splay=0.32, fold=(0, 55), claws=True),
              tail=dict(kind='stub', len=0.1, r=0.05, angle=60, bend=0, segs=1),
              gait=dict(kind='amble', stride=0.55, lift=0.18), attack='rear', graze='sniff')

RODENT = merged(DOG, L=1.9, D=0.75, W=0.85, rump=1.15, rumpD=1.1, belly=1.0,
                neck=dict(len=0.08, angle=20, r0=0.32, r1=0.28, flat=0.9),
                head=dict(skull=(0.28, 0.3, 0.27), muzzle=(0.3, 0.2, 0.16), mz=-0.06, drop=12, taper=0.45, pitch=10,
                          nose='pink', jaw=0.6, teeth='incisors', eye=(0.62, 0.3), eye_r=0.05,
                          ears=dict(kind='round', size=(0.2, 0.22), at=(0.6, 0.35, 0.7), tilt=30, back=-5)),
                legs=dict(foot='paw', r=0.09, front=(0.45, 0.45, 0.2), hind=(0.45, 0.45, 0.45), splay=0.36, fold=(0, 35)),
                tail=dict(kind='thin', len=2.2, r=0.06, angle=80, bend=-8, segs=5),
                gait=dict(kind='waddle', stride=0.6, lift=0.2), attack='bite', graze='nibble')


def tawny_cat(**c):
    return merged(dict(base='#c79552', belly='#ecd9b0', muzzle='#efe0c0', nose='#5a2f2a', eye='#b8862a', inner_ear='#3a2a20'), **c)


def stats(health, damage, speed, aggression, sight):
    return dict(health=health, damage=damage, speed=speed, aggression=aggression, sight=sight)


SURV = ['survival']
WILD = ['survival', 'horror']

# --------------------------------------------------------------------- big cats

LION_BODY = merged(CAT, m=1.2, coat=tawny_cat(base='#c08a48', belly='#dcc08e', mane='#6b3e1c', tail_tip='#3a2414'), belly_at=0.2,
                   W=0.84, mane=dict(kind='lion', size=1.0), tail=dict(kind='tuft', len=0.8, bend=-20))
species('lion', 'animals-cats', 'Lion', 'Big cats', LION_BODY,
        tags=['cat', 'savanna', 'predator', 'mane'], packs=SURV, temper='defensive',
        stats=stats(160, 24, 4.2, 60, 22), voice=('big-cat', 1.0),
        notes='Male lion with a dark mane and tufted tail. Bounds in a gallop, pounces.')

TIGER_BODY = merged(CAT, m=1.15, L=1.7, W=0.82, coat=tawny_cat(base='#d87a2c', belly='#f1e6d2', muzzle='#f3ece0', cheek='#f1e6d2',
                                                               pattern=dict(kind='stripes', color='#1c120c', period=0.16, width=0.3, distort=4.0)))
species('tiger', 'animals-cats', 'Tiger', 'Big cats', TIGER_BODY,
        tags=['cat', 'jungle', 'predator', 'stripes'], packs=SURV, temper='hostile',
        stats=stats(170, 26, 4.4, 70, 22), voice=('tiger', 1.0),
        notes='Orange with black stripes and a white belly. Stalks and pounces.')

LEOPARD_BODY = merged(CAT, m=0.78, L=1.6, D=0.43, W=0.74, coat=tawny_cat(base='#d2a052', belly='#f0e4c8', muzzle='#f0e4c8',
                                                                         pattern=dict(kind='rosettes', color='#20160e', scale=8.5, size=0.38, hole=0.15)),
                      tail=dict(len=1.05, r=0.042))
species('leopard', 'animals-cats', 'Leopard', 'Big cats', LEOPARD_BODY,
        tags=['cat', 'savanna', 'jungle', 'predator', 'spots'], packs=SURV, temper='hostile',
        stats=stats(110, 20, 4.6, 70, 22), voice=('big-cat', 1.15), attacks=dict(leap=True),
        notes='Golden coat with dark rosettes, long tail. Slinks, then leaps.')

JAGUAR_BODY = merged(CAT, m=0.82, L=1.5, D=0.5, W=0.86, coat=tawny_cat(base='#c98a3e', belly='#efe2c6', muzzle='#efe2c6',
                                                                       pattern=dict(kind='rosettes', color='#1a120c', scale=8.0, size=0.4, hole=0.15)),
                     head=dict(skull=(0.17, 0.16, 0.15), muzzle=(0.12, 0.17, 0.12)), legs=dict(front=(0.42, 0.45, 0.15), hind=(0.45, 0.46, 0.28), r=0.085),
                     tail=dict(len=0.7, r=0.05))
species('jaguar', 'animals-cats', 'Jaguar', 'Big cats', JAGUAR_BODY,
        tags=['cat', 'jungle', 'river', 'predator', 'spots'], packs=SURV, temper='hostile',
        stats=stats(140, 26, 4.2, 70, 20), voice=('big-cat', 1.1), swims=True,
        notes='Stocky, big-headed cat with large rosettes. Swims; pounces from cover.')

CHEETAH_BODY = merged(CAT, m=0.95, L=1.5, D=0.38, W=0.62, belly=0.62, coat=tawny_cat(base='#d8a85e', belly='#f1e6cc', muzzle='#f1e6cc',
                                                                                     pattern=dict(kind='spots', color='#1a120c', scale=12.5, size=0.3)),
                      head=dict(skull=(0.12, 0.12, 0.115), muzzle=(0.09, 0.12, 0.09), eye_r=0.02,
                                ears=dict(kind='round', size=(0.06, 0.07), at=(0.66, 0.2, 0.68), tilt=26, back=-8)),
                      neck=dict(len=0.32, angle=28, r0=0.17, r1=0.12),
                      legs=dict(r=0.055, front=(0.45, 0.47, 0.17), hind=(0.48, 0.47, 0.3)),
                      tail=dict(len=1.0, r=0.035, bend=-10),
                      marks=[dict(on='skull', dir=(0.45, -1.0, -0.35), size=(0.012, 0.02, 0.06), rot=(0, 0, -10), color='#1a120c', sink=0.3)],
                      gait=dict(kind='gallop', stride=0.8, lift=0.22, flex=1.5))
species('cheetah', 'animals-cats', 'Cheetah', 'Big cats', CHEETAH_BODY,
        tags=['cat', 'savanna', 'fast', 'spots'], packs=SURV, temper='skittish',
        stats=stats(80, 16, 7.0, 40, 24), voice=('cat', 0.75),
        notes='Lean, long-legged, small head, solid spots and dark tear lines. The fastest runner; shy of people.')

SNOWLEO_BODY = merged(CAT, m=0.66, L=1.45, D=0.46, W=0.8, coat=tawny_cat(base='#cfcbc0', belly='#f1efe8', muzzle='#ebe8e0', nose='#9a7a74', eye='#a8b2a0',
                                                                         pattern=dict(kind='rosettes', color='#3e3c3a', scale=9.0, size=0.38, hole=0.2)),
                      head=dict(ears=dict(kind='round', size=(0.055, 0.065), at=(0.66, 0.2, 0.68), tilt=24, back=-8)),
                      tail=dict(len=1.05, r=0.075, kind='bushy', fat=1.6, bend=-10), legs=dict(r=0.085))
species('snow_leopard', 'animals-cats', 'Snow leopard', 'Big cats', SNOWLEO_BODY,
        tags=['cat', 'mountain', 'snow', 'predator', 'spots'], packs=SURV, temper='defensive',
        stats=stats(90, 18, 4.4, 50, 22), voice=('tiger', 1.15), attacks=dict(leap=True),
        notes='Smoky grey-white with dark rosettes and a long, thick tail. Leaps from rocks.')

PANTHER_BODY = merged(LEOPARD_BODY, coat=dict(base='#1c1a1c', belly='#1c1a1c', muzzle='#262224', nose='#0c0a0a', eye='#c8c23a', inner_ear='#141012',
                                              pattern=dict(kind='rosettes', color='#0e0c0d', scale=11.0, size=0.34, hole=0.17), _replace=True))
species('panther', 'animals-cats', 'Panther', 'Big cats', PANTHER_BODY,
        tags=['cat', 'jungle', 'night', 'predator', 'black'], packs=['survival', 'horror'], temper='hostile',
        stats=stats(110, 22, 4.6, 75, 22), voice=('big-cat', 1.15), attacks=dict(leap=True),
        notes='All-black leopard with faint rosettes and yellow eyes. Hunts by night and leaps.')

COUGAR_BODY = merged(CAT, m=0.8, L=1.55, D=0.43, W=0.72, coat=tawny_cat(base='#b08a62', belly='#e8dcc8', muzzle='#ece2d2', tail_tip='#3a2c22', eye='#a88a3a'),
                     head=dict(skull=(0.13, 0.13, 0.125), muzzle=(0.1, 0.13, 0.1)), tail=dict(kind='thin', len=1.0, r=0.05))
species('cougar', 'animals-cats', 'Cougar', 'Big cats', COUGAR_BODY,
        tags=['cat', 'mountain', 'forest', 'predator'], packs=SURV, temper='defensive',
        stats=stats(100, 18, 4.6, 55, 22), voice=('big-cat', 1.25), attacks=dict(leap=True),
        notes='Plain tawny-grey mountain lion, small head, long dark-tipped tail.')

LYNX_BODY = merged(CAT, m=0.66, L=1.25, D=0.46, W=0.74, coat=tawny_cat(base='#a8906e', belly='#ece2d0', muzzle='#ece2d0', cheek='#e4d8c4', tail_tip='#141010',
                                                                       pattern=dict(kind='spots', color='#4a3828', scale=14.0, size=0.22)),
                   head=dict(skull=(0.14, 0.13, 0.13), muzzle=(0.08, 0.12, 0.09), ears=dict(kind='tuft', size=(0.1, 0.07), at=(0.6, 0.2, 0.72), tilt=10, back=-6)),
                   legs=dict(r=0.08, front=(0.45, 0.47, 0.17), hind=(0.47, 0.47, 0.32)), tail=dict(kind='stub', len=0.15, r=0.06, angle=40),
                   gait=dict(kind='bound', stride=0.6, lift=0.2))
species('lynx', 'animals-cats', 'Lynx', 'Big cats', LYNX_BODY,
        tags=['cat', 'forest', 'snow', 'predator'], packs=SURV, temper='skittish',
        stats=stats(50, 10, 4.6, 40, 20), voice=('cat', 0.8),
        notes='Long-legged, big paws, black ear tufts and a short black-tipped tail.')

CARACAL_BODY = merged(CAT, m=0.5, L=1.4, D=0.42, W=0.68, coat=tawny_cat(base='#c08654', belly='#efe2cc', muzzle='#efe2cc', ear='#2a1e18'),
                      head=dict(skull=(0.12, 0.12, 0.115), muzzle=(0.09, 0.12, 0.09), ears=dict(kind='tuft', size=(0.17, 0.08), at=(0.55, 0.2, 0.72), tilt=6, back=-4)),
                      tail=dict(len=0.6, r=0.04), legs=dict(r=0.06))
species('caracal', 'animals-cats', 'Caracal', 'Big cats', CARACAL_BODY,
        tags=['cat', 'desert', 'savanna'], packs=SURV, temper='skittish',
        stats=stats(35, 8, 4.8, 40, 20), voice=('cat', 0.85), attacks=dict(leap=True),
        notes='Plain red-tan desert cat with tall black-backed, tufted ears.')

BOBCAT_BODY = merged(LYNX_BODY, m=0.55, coat=tawny_cat(base='#a88058', belly='#ece2d0', muzzle='#ece2d0', cheek='#e4d8c4', tail_tip='#141010',
                                                       pattern=dict(kind='spots', color='#3a2a1e', scale=16.0, size=0.26)),
                     head=dict(ears=dict(kind='tuft', size=(0.08, 0.07), at=(0.6, 0.2, 0.72), tilt=12, back=-6)), legs=dict(r=0.07),
                     tail=dict(kind='stub', len=0.2, r=0.05, angle=50))
species('bobcat', 'animals-cats', 'Bobcat', 'Big cats', BOBCAT_BODY,
        tags=['cat', 'forest', 'desert'], packs=SURV, temper='skittish',
        stats=stats(35, 8, 4.4, 40, 18), voice=('cat', 0.85),
        notes='Small spotted wild cat with a bobbed tail and short ear tufts.')

# --------------------------------------------------------------------- canids

FOX = merged(DOG, L=1.35, D=0.4, W=0.68, belly=0.72,
             head=dict(skull=(0.11, 0.12, 0.105), muzzle=(0.2, 0.085, 0.075), taper=0.5,
                       ears=dict(kind='point', size=(0.14, 0.12), at=(0.55, 0.25, 0.75), tilt=14, back=-4)),
             legs=dict(r=0.045), tail=dict(kind='bushy', len=0.9, r=0.07, angle=20, bend=-2, segs=3, fat=2.6),
             gait=dict(kind='trot', stride=0.55, lift=0.2), graze='sniff')

WOLF_BODY = merged(DOG, m=0.95, coat=dict(base='#7d7768', belly='#d6d0c2', muzzle='#cfc8b8', nose='#151210', eye='#b89a3a',
                                          back='#4a4740', tail_tip='#2a2622', cheek='#d6d0c2', throat='#d6d0c2'))
species('wolf', 'animals-canids', 'Wolf', 'Canids', WOLF_BODY,
        tags=['dog', 'forest', 'predator', 'pack'], packs=WILD, temper='defensive',
        stats=stats(70, 14, 4.8, 70, 20), voice=('wolf', 1.0), attacks=dict(leap=True),
        notes='Grey wolf with a darker saddle. Runs in a gallop, bites and leaps.')

FOX_BODY = merged(FOX, m=0.45, scale=1.3, coat=dict(base='#c4602a', belly='#efe6da', throat='#efe6da', cheek='#efe6da', muzzle='#c4602a', chin='#efe6da',
                                                    points='#2a1a14', ear='#2a1d18', tail_tip='#f1ece2', nose='#151010', eye='#b8862a'))
species('fox', 'animals-canids', 'Fox', 'Canids', FOX_BODY,
        tags=['dog', 'forest', 'farm', 'small'], packs=['survival', 'urban'], temper='skittish',
        stats=stats(25, 5, 4.8, 30, 18), voice=('fox', 1.0),
        notes='Red fox: white throat, black stockings and ear backs, white-tipped brush.')

ARCTICFOX_BODY = merged(FOX, m=0.38, scale=1.3, D=0.46, coat=dict(base='#eeede8', belly='#f6f5f1', muzzle='#eeede8', nose='#151010', eye='#3a2a1a', inner_ear='#d8d0c8'),
                        head=dict(muzzle=(0.13, 0.09, 0.08), ears=dict(kind='round', size=(0.08, 0.09), at=(0.55, 0.25, 0.75), tilt=16, back=-4)),
                        tail=dict(fat=3.0, r=0.08))
species('arctic_fox', 'animals-canids', 'Arctic fox', 'Canids', ARCTICFOX_BODY,
        tags=['dog', 'snow', 'arctic', 'small'], packs=SURV, temper='skittish',
        stats=stats(20, 4, 4.6, 30, 18), voice=('fox', 1.1),
        notes='White winter coat, short round ears, very bushy tail.')

COYOTE_BODY = merged(DOG, m=0.7, L=1.3, D=0.41, coat=dict(base='#a08868', back='#6e6252', belly='#e2d6c2', throat='#e2d6c2', muzzle='#b89a72', legs='#b8966c',
                                                          tail_tip='#1c1814', nose='#151010', eye='#b89a3a'),
                     head=dict(muzzle=(0.21, 0.09, 0.08), ears=dict(kind='point', size=(0.13, 0.11), at=(0.55, 0.25, 0.75), tilt=12, back=-4)),
                     legs=dict(r=0.05), tail=dict(angle=15))
species('coyote', 'animals-canids', 'Coyote', 'Canids', COYOTE_BODY,
        tags=['dog', 'desert', 'prairie', 'pack'], packs=['survival', 'urban'], temper='skittish',
        stats=stats(45, 9, 4.8, 45, 20), voice=('wolf', 1.2),
        notes='Lean grey-tan wild dog with big ears and a low, black-tipped tail.')

JACKAL_BODY = merged(DOG, m=0.55, scale=1.15, L=1.3, D=0.4, coat=dict(base='#c09060', back='#3a3632', belly='#ece0cc', throat='#ece0cc', muzzle='#c09060',
                                                                      tail_tip='#1c1814', nose='#151010', eye='#a88a3a'),
                     head=dict(muzzle=(0.19, 0.085, 0.075), ears=dict(kind='point', size=(0.14, 0.12), at=(0.55, 0.25, 0.75), tilt=12, back=-4)),
                     legs=dict(r=0.045), tail=dict(angle=18, fat=2.0))
species('jackal', 'animals-canids', 'Jackal', 'Canids', JACKAL_BODY,
        tags=['dog', 'savanna', 'desert', 'scavenger'], packs=['survival', 'ancient'], temper='skittish',
        stats=stats(35, 7, 4.8, 40, 20), voice=('wolf', 1.25),
        notes='Small ginger wild dog with a dark saddle along the back.')

HYENA_BODY = merged(DOG, m=0.95, L=1.35, D=0.5, W=0.72, rump=0.84, rumpD=0.78, belly=0.85,
                    coat=dict(base='#b49c74', belly='#c8b490', muzzle='#3a2e26', nose='#100c0a', eye='#3a2a14', mane='#3a2e26', tail='#4a3e32',
                              pattern=dict(kind='spots', color='#3e3024', scale=9.0, size=0.3)),
                    neck=dict(len=0.32, angle=30, r0=0.22, r1=0.15),
                    head=dict(skull=(0.15, 0.15, 0.14), muzzle=(0.16, 0.13, 0.11), taper=0.8, ears=dict(kind='round', size=(0.08, 0.09), at=(0.6, 0.25, 0.75), tilt=12, back=-4)),
                    legs=dict(front=(0.44, 0.47, 0.17), hind=(0.42, 0.46, 0.32)),
                    mane=dict(kind='short', height=0.06), tail=dict(kind='bushy', len=0.4, r=0.05, angle=25, fat=1.8),
                    gait=dict(kind='amble', stride=0.5, lift=0.18))
species('hyena', 'animals-canids', 'Hyena', 'Canids', HYENA_BODY,
        tags=['dog', 'savanna', 'scavenger', 'pack', 'spots'], packs=WILD, temper='hostile',
        stats=stats(80, 16, 4.2, 70, 18), voice=('hyena', 1.0),
        notes='Spotted hyena: sloping back, heavy head, short dark mane. Lopes and bites.')

AWD_BODY = merged(DOG, m=0.85, L=1.3, D=0.42, coat=dict(base='#c09858', belly='#c09858', muzzle='#1c1814', nose='#100c0a', eye='#3a2a14', tail='#c09858',
                                                       tail_tip='#f1ece2', ear='#1c1814',
                                                       pattern=dict(kind='blotch', color='#221c18', scale=3.0, level=0.5)),
                  head=dict(muzzle=(0.17, 0.1, 0.09), ears=dict(kind='round', size=(0.15, 0.14), at=(0.55, 0.25, 0.75), tilt=10, back=-4)),
                  legs=dict(r=0.05, front=(0.45, 0.48, 0.17), hind=(0.47, 0.47, 0.3)), tail=dict(fat=1.8, angle=25))
species('african_wild_dog', 'animals-canids', 'African wild dog', 'Canids', AWD_BODY,
        tags=['dog', 'savanna', 'pack'], packs=SURV, temper='hostile',
        stats=stats(50, 12, 5.4, 70, 22), voice=('hyena', 1.15), attacks=dict(leap=True),
        notes='Patchwork black, tan and cream coat, huge round ears, white tail tip. Hunts in packs.')

DOMDOG_BODY = merged(DOG, m=0.75, coat=dict(base='#1e1a18', belly='#efe9e0', throat='#efe9e0', muzzle='#efe9e0', chin='#efe9e0', points='#efe9e0',
                                            tail_tip='#efe9e0', nose='#100c0a', eye='#3a2414', inner_ear='#2a2220'),
                     head=dict(ears=dict(kind='floppy', size=(0.1, 0.1), at=(0.6, 0.25, 0.72), tilt=-10, back=-40)),
                     tail=dict(angle=55, bend=-10), gait=dict(kind='trot', stride=0.55, lift=0.18))
species('dog', 'animals-canids', 'Dog', 'Canids', DOMDOG_BODY,
        tags=['dog', 'pet', 'farm', 'town'], packs=['survival', 'urban', 'horror'], temper='friendly',
        stats=stats(50, 10, 5.0, 40, 18), voice=('dog', 1.0),
        notes='Black farm dog with a white blaze, chest, socks and tail tip. Friendly: follows, bites only if hurt.')

DINGO_BODY = merged(DOG, m=0.65, coat=dict(base='#c98a4a', belly='#efe2cc', throat='#efe2cc', muzzle='#d8a868', points='#efe2cc', tail_tip='#efe2cc',
                                           nose='#151010', eye='#a88a3a'),
                    head=dict(ears=dict(kind='point', size=(0.11, 0.1), at=(0.55, 0.25, 0.75), tilt=10, back=-4)), legs=dict(r=0.05))
species('dingo', 'animals-canids', 'Dingo', 'Canids', DINGO_BODY,
        tags=['dog', 'australia', 'desert', 'pack'], packs=SURV, temper='defensive',
        stats=stats(45, 10, 4.8, 55, 20), voice=('wolf', 1.1),
        notes='Ginger wild dog with white socks, chest and tail tip.')

# --------------------------------------------------------------------- bears

BEAR_BODY = merged(BEAR, m=1.25, coat=dict(base='#5e3a1e', belly='#4e301a', muzzle='#8a6440', nose='#120c0a', claw='#d8ccb4'))
species('brown_bear', 'animals-bears', 'Brown bear', 'Bears', BEAR_BODY,
        tags=['bear', 'forest', 'mountain'], packs=SURV, temper='defensive',
        stats=stats(260, 30, 3.6, 55, 18), voice=('bear', 1.0),
        notes='Shoulder hump, dished face. Ambles; rears up and swipes when provoked.')

GRIZZLY_BODY = merged(BEAR, m=1.35, L=1.6, coat=dict(base='#6e4a2a', back='#96764e', neck='#8a6440', belly='#4e3420', muzzle='#a07a52', nose='#120c0a',
                                                     claw='#e0d6c2', legs='#3e2816'),
                      neck=dict(hump=0.14))
species('grizzly', 'animals-bears', 'Grizzly bear', 'Bears', GRIZZLY_BODY,
        tags=['bear', 'mountain', 'forest'], packs=SURV, temper='defensive',
        stats=stats(300, 34, 3.8, 60, 18), voice=('bear', 0.95),
        notes='Big silver-tipped brown bear with a tall shoulder hump and dark legs.')

BLACKBEAR_BODY = merged(BEAR, m=0.95, L=1.5, coat=dict(base='#181414', belly='#181414', muzzle='#a0825c', nose='#0c0a0a', claw='#3a3430', eye='#2a1a10'),
                        neck=dict(hump=0.0), head=dict(ears=dict(kind='round', size=(0.08, 0.08), at=(0.68, 0.3, 0.78), tilt=20, back=0)))
species('black_bear', 'animals-bears', 'Black bear', 'Bears', BLACKBEAR_BODY,
        tags=['bear', 'forest'], packs=SURV, temper='skittish',
        stats=stats(180, 22, 3.8, 40, 16), voice=('bear', 1.1),
        notes='Black with a tan muzzle and bigger ears, no hump. Usually runs off.')

POLAR_BODY = merged(BEAR, m=1.45, L=1.75, coat=dict(base='#ebe5d2', belly='#e0d8c0', muzzle='#e6dfca', nose='#0c0a0a', claw='#2a2420', eye='#141010'),
                    neck=dict(len=0.34, angle=12, r0=0.22, r1=0.16, hump=0.0),
                    head=dict(skull=(0.14, 0.15, 0.13), muzzle=(0.18, 0.1, 0.09), ears=dict(kind='round', size=(0.045, 0.05), at=(0.68, 0.3, 0.75), tilt=20, back=0)))
species('polar_bear', 'animals-bears', 'Polar bear', 'Bears', POLAR_BODY,
        tags=['bear', 'arctic', 'snow', 'predator'], packs=SURV, temper='hostile',
        stats=stats(320, 36, 3.8, 70, 20), voice=('bear', 0.9), swims=True,
        notes='Cream-white, long neck and small head. Swims; stalks people on the ice.')

PANDA_BODY = merged(BEAR, m=0.85, L=1.45, coat=dict(base='#ecebe6', belly='#ecebe6', muzzle='#ecebe6', nose='#0c0a0a', legs='#141212', ear='#141212',
                                                     inner_ear='#141212', claw='#3a3430', eye='#141010'),
                    neck=dict(hump=0.0), head=dict(skull=(0.19, 0.17, 0.16), muzzle=(0.11, 0.11, 0.09),
                                                    ears=dict(kind='round', size=(0.08, 0.085), at=(0.66, 0.3, 0.8), tilt=24, back=0)),
                    band=[('chest', 0.02, 0.12, '#141212')],
                    marks=[dict(on='skull', dir=(0.5, -1.0, 0.25), size=(0.05, 0.035, 0.04), rot=(0, 0, -30), color='#141212', sink=0.35)],
                    graze='rest')
species('panda', 'animals-bears', 'Panda', 'Bears', PANDA_BODY,
        tags=['bear', 'bamboo', 'forest'], packs=SURV, temper='passive',
        stats=stats(150, 14, 2.4, 20, 14), voice=('bear', 1.2),
        notes='White with black legs, shoulders, ears and eye patches. Sits about.')

SPECTACLED_BODY = merged(BEAR, m=0.85, L=1.45, coat=dict(base='#1e1a18', belly='#1e1a18', muzzle='#d8c49a', nose='#0c0a0a', claw='#3a3430', throat='#d8c49a'),
                         neck=dict(hump=0.0), head=dict(muzzle=(0.13, 0.11, 0.09)),
                         marks=[dict(on='skull', dir=(0.45, -1.0, 0.3), size=(0.045, 0.02, 0.03), rot=(0, 0, -20), color='#e0cc9e', sink=0.35)])
species('spectacled_bear', 'animals-bears', 'Spectacled bear', 'Bears', SPECTACLED_BODY,
        tags=['bear', 'mountain', 'jungle'], packs=SURV, temper='skittish',
        stats=stats(140, 18, 3.4, 30, 16), voice=('bear', 1.15),
        notes='Small black bear with cream rings round the eyes and a pale throat.')

# --------------------------------------------------------------------- large mammals

ELEPHANT = merged(HORSE, L=1.25, D=0.62, W=0.78, rump=0.94, rumpD=0.95, belly=1.0, sag=0.0,
                  neck=dict(len=0.14, angle=0, r0=0.3, r1=0.28, flat=0.85, crest=0.0),
                  head=dict(skull=(0.2, 0.22, 0.25), muzzle=(0.16, 0.17, 0.2), mz=-0.06, drop=35, taper=0.75, pitch=10,
                            nose=None, jaw=0.6, teeth=None, eye=(0.75, 0.1), eye_r=0.022, eye_y=0.55,
                            ears=dict(kind='fan', size=(0.52, 0.42), at=(0.8, 0.45, 0.25), tilt=78, back=12, turn=-20, thick=0.08)),
                  legs=dict(foot='pad', r=0.105, front=(0.46, 0.44, 0.1), hind=(0.46, 0.44, 0.1), splay=0.32, fold=(0, 0), claws=False),
                  tail=dict(kind='tuft', len=0.5, r=0.02, angle=8, bend=0, segs=3),
                  trunk=dict(len=0.78, r=0.07, segs=6, angle=12, curl=-3),
                  gait=dict(kind='walk', stride=0.4, lift=0.1), attack='rear', rear_up=0.55, graze='trunk')
EL_BODY = merged(ELEPHANT, m=3.5, coat=dict(base='#7d7670', belly='#7d7670', muzzle='#7d7670', ear='#7a726c', inner_ear='#8e7c76', claw='#cfc4b0',
                                            tail_tip='#2a2420', eye='#1a1210', pattern=dict(kind='blotch', color='#736c66', scale=6.0, level=0.6)),
                 tusks=dict(kind='elephant', size=1.3))
species('elephant', 'animals-large', 'Elephant', 'Large mammals', EL_BODY,
        tags=['elephant', 'savanna', 'giant'], packs=['survival', 'ancient'], temper='defensive',
        stats=stats(900, 45, 3.0, 50, 18), voice=('elephant', 1.0), radius=0.95, pain=0.15,
        notes='Grey savanna elephant with big fan ears, a long trunk and ivory tusks. Rears and stomps if threatened.')

RHINO_BODY = merged(HORSE, m=1.75, L=1.65, D=0.62, W=0.76, rump=1.0, rumpD=0.95, belly=1.0, sag=0.0,
                    neck=dict(len=0.18, angle=6, r0=0.27, r1=0.22, flat=0.85, crest=0.0),
                    head=dict(skull=(0.13, 0.17, 0.14), muzzle=(0.34, 0.17, 0.15), mz=-0.04, drop=20, taper=0.85, pitch=38,
                              nose='wide', jaw=0.85, teeth=None, eye=(0.95, 0.0), eye_r=0.016, eye_y=0.5,
                              ears=dict(kind='point', size=(0.12, 0.07), at=(0.55, 0.45, 0.8), tilt=12, back=10)),
                    legs=dict(foot='pad', r=0.085, front=(0.44, 0.44, 0.12), hind=(0.45, 0.43, 0.14), splay=0.3, fold=(0, 0)),
                    tail=dict(kind='tuft', len=0.35, r=0.025, angle=10, bend=0, segs=2),
                    coat=dict(base='#8a847e', belly='#7a746e', muzzle='#8a847e', ear='#8a847e', inner_ear='#6e6660', horn='#7a6e62', horn_tip='#5e544a',
                              claw='#5a524a', tail_tip='#2a2420'),
                    band=[('chest', 0.2, 0.03, '#78726c'), ('rump', -0.2, 0.03, '#78726c')],
                    nose_horns=dict(horns=((0.88, 0.32, 0.07, 22), (0.45, 0.14, 0.055, 8))),
                    gait=dict(kind='trot', stride=0.45, lift=0.12), attack='gore', graze='graze')
species('rhino', 'animals-large', 'Rhinoceros', 'Large mammals', RHINO_BODY,
        tags=['rhino', 'savanna', 'charger'], packs=SURV, temper='defensive',
        stats=stats(600, 40, 4.0, 55, 12), voice=('rhino', 1.0), radius=0.7, pain=0.15,
        notes='Grey armoured rhino with two nose horns and skin folds. Charges and gores.')

HIPPO_BODY = merged(HORSE, m=1.55, L=1.85, D=0.86, W=0.96, rump=0.98, rumpD=0.95, belly=1.1, sag=0.05,
                    neck=dict(len=0.1, angle=0, r0=0.36, r1=0.34, flat=0.9, crest=0.0),
                    head=dict(skull=(0.2, 0.2, 0.2), muzzle=(0.34, 0.36, 0.25), mz=-0.06, drop=4, taper=1.0, pitch=8,
                              nose='wide', jaw=0.95, teeth=None, eye=(0.55, 0.75), eye_r=0.03, eye_y=0.3, brow=True,
                              ears=dict(kind='round', size=(0.05, 0.05), at=(0.55, 0.3, 0.9), tilt=20, back=0)),
                    legs=dict(foot='pad', r=0.12, front=(0.42, 0.42, 0.16), hind=(0.42, 0.42, 0.16), splay=0.32, fold=(0, 0)),
                    tail=dict(kind='flag', len=0.2, r=0.04, angle=10, bend=0, segs=1),
                    coat=dict(base='#6e5a5e', back='#5e4c50', belly='#c08a80', muzzle='#a87a74', chin='#c08a80', ear='#6e5a5e', inner_ear='#b07a74',
                              rump='#6e5a5e', claw='#4a3e3e', mouth='#c06a6a', teeth='#e8e0c8'),
                    tusks=dict(kind='hippo', size=1.6),
                    gait=dict(kind='trot', stride=0.35, lift=0.1), attack='bite', graze='graze')
species('hippo', 'animals-large', 'Hippopotamus', 'Large mammals', HIPPO_BODY,
        tags=['hippo', 'river', 'savanna'], packs=SURV, temper='defensive', swims=True,
        stats=stats(650, 50, 3.4, 65, 14), voice=('rhino', 0.85), radius=0.75, pain=0.15,
        notes='Huge barrel-bodied river beast, pinkish-grey, with a vast gaping bite. Very dangerous when crossed.')

GIRAFFE_BODY = merged(HORSE, m=5.0, L=1.0, D=0.36, W=0.68, rump=0.82, rumpD=0.86, belly=0.9, sag=0.0,
                      neck=dict(len=1.15, angle=62, r0=0.13, r1=0.055, flat=0.72, crest=0.01),
                      head=dict(skull=(0.07, 0.09, 0.075), muzzle=(0.2, 0.065, 0.075), mz=-0.01, drop=8, taper=0.75, pitch=72,
                                nose='soft', jaw=0.8, teeth=None, eye=(0.95, 0.4), eye_r=0.016, eye_y=0.25,
                                ears=dict(kind='point', size=(0.09, 0.05), at=(0.85, 0.25, 0.55), tilt=70, back=0)),
                      legs=dict(foot='cloven', r=0.034, front=(0.4, 0.42, 0.3), hind=(0.42, 0.42, 0.38), splay=0.3, fold=(-10, -4)),
                      tail=dict(kind='tuft', len=0.55, r=0.016, angle=10, bend=0, segs=3),
                      coat=dict(base='#8e5426', belly='#efe0c0', muzzle='#e8d4b0', face='#b8804a', plain_face=True, legs_low='#efe0c0', mane='#6e3e1c',
                                tail_tip='#141010', horn='#6e3e1c', nose='#3a2a20', plain_legs=False, leg_pattern=None,
                                pattern=dict(kind='net', color='#efe0c0', scale=7.0, width=0.07)),
                      mane=dict(kind='short', height=0.04), horns=dict(kind='ossicone', size=1.0, at=(0.55, 0.3, 0.85)),
                      gait=dict(kind='pace', stride=0.6, lift=0.12), attack='rear', rear_up=0.4, graze='browse')
species('giraffe', 'animals-large', 'Giraffe', 'Large mammals', GIRAFFE_BODY,
        tags=['giraffe', 'savanna', 'tall'], packs=SURV, temper='passive',
        stats=stats(400, 30, 4.4, 25, 26), voice=('horse', 0.8), radius=0.6, pain=0.2,
        notes='Very tall: long neck, net of pale lines over brown patches, two horn knobs. Browses treetops; kicks if cornered.')

ZEBRA_BODY = merged(HORSE, m=1.75, L=1.4, D=0.47, coat=dict(base='#f2efe6', belly='#f2efe6', muzzle='#1a1616', nose='#100c0a', mane='#1a1616', mane_top='#f2efe6',
                                                           hoof='#2a2420', eye='#140c08', tail='#f2efe6',
                                                           pattern=dict(kind='stripes', color='#161414', period=0.085, width=0.45, distort=2.0)),
                    head=dict(ears=dict(kind='point', size=(0.14, 0.07), at=(0.5, 0.35, 0.85), tilt=8, back=8)), mane=dict(kind='zebra', height=0.1),
                    tail=dict(kind='tuft', len=0.6, r=0.035))
species('zebra', 'animals-large', 'Zebra', 'Large mammals', ZEBRA_BODY,
        tags=['zebra', 'horse', 'savanna', 'stripes'], packs=SURV, temper='skittish',
        stats=stats(130, 14, 5.4, 25, 20), voice=('donkey', 1.2),
        notes='Bold black and white stripes, upright striped mane, black muzzle. Herd grazer; bolts.')

BUFFALO_BODY = merged(COW, m=1.55, L=1.6, D=0.58, W=0.8, coat=dict(base='#2a2624', belly='#2a2624', muzzle='#3a3432', nose='#141010', horn='#6a625a', horn_tip='#24201c',
                                                                   ear='#2a2624', inner_ear='#4a3e38', hoof='#1a1614', tail_tip='#141010'),
                      neck=dict(len=0.3, angle=14, r0=0.25, r1=0.17, dewlap=0.0),
                      head=dict(skull=(0.15, 0.15, 0.15), muzzle=(0.32, 0.17, 0.16), pitch=48, ears=dict(kind='side', size=(0.13, 0.08), at=(0.9, 0.2, 0.3), tilt=85, back=20)),
                      horns=dict(kind='buffalo', size=1.6, at=(0.4, 0.2, 0.8), boss=True), gait=dict(kind='trot', stride=0.45, lift=0.12))
species('buffalo', 'animals-large', 'Buffalo', 'Large mammals', BUFFALO_BODY,
        tags=['cattle', 'savanna', 'horns', 'charger'], packs=SURV, temper='defensive',
        stats=stats(420, 34, 4.2, 60, 14), voice=('cattle', 0.75), radius=0.6,
        notes='Black African buffalo with heavy horns joined in a boss over the brow. Charges.')

BISON_BODY = merged(COW, m=1.9, L=1.5, D=0.62, W=0.82, rump=0.78, rumpD=0.72, belly=0.95,
                    coat=dict(base='#5a3c24', belly='#4e3420', muzzle='#2a1e16', nose='#100c0a', mane='#3a2414', mane_top='#5e3e22', horn='#1e1a16', hoof='#1a1614',
                              tail_tip='#2a1e16', face='#3a2414', legs='#3a2818'),
                    neck=dict(len=0.3, angle=-10, r0=0.28, r1=0.2, dewlap=0.0, hump=0.2),
                    head=dict(skull=(0.17, 0.15, 0.17), muzzle=(0.22, 0.16, 0.15), pitch=55, ears=dict(kind='side', size=(0.07, 0.05), at=(0.9, 0.2, 0.5), tilt=80, back=10)),
                    shaggy=dict(size=0.85, legs=True), beard=dict(len=0.14, w=0.05), horns=dict(kind='bison', size=1.5, at=(0.7, 0.2, 0.7)),
                    tail=dict(kind='tuft', len=0.45, r=0.025), gait=dict(kind='trot', stride=0.45, lift=0.12))
species('bison', 'animals-large', 'Bison', 'Large mammals', BISON_BODY,
        tags=['cattle', 'prairie', 'herd', 'charger'], packs=SURV, temper='defensive',
        stats=stats(450, 34, 4.4, 50, 14), voice=('cattle', 0.75), radius=0.62,
        notes='Huge shoulder hump, shaggy dark-brown front, short black horns and a beard. Low-headed; charges.')

WILDEBEEST_BODY = merged(COW, m=1.45, L=1.45, D=0.5, W=0.68, rump=0.88, rumpD=0.82, belly=0.9,
                         coat=dict(base='#6e6a66', belly='#5e5a56', muzzle='#1c1a18', face='#2a2624', nose='#100c0a', mane='#141210', horn='#4e4842', hoof='#1a1614',
                                   tail='#141210', tail_tip='#141210', pattern=dict(kind='stripes', color='#4e4a46', period=0.1, width=0.25, distort=2.0)),
                         neck=dict(len=0.34, angle=24, r0=0.2, r1=0.12, dewlap=0.0),
                         head=dict(skull=(0.1, 0.12, 0.11), muzzle=(0.34, 0.12, 0.13), pitch=68, ears=dict(kind='side', size=(0.11, 0.05), at=(0.85, 0.2, 0.45), tilt=75, back=10)),
                         horns=dict(kind='wildebeest', size=1.4, at=(0.45, 0.2, 0.85)), mane=dict(kind='short', height=0.07), beard=dict(len=0.14, w=0.025),
                         legs=dict(r=0.05, front=(0.36, 0.42, 0.32), hind=(0.4, 0.44, 0.38)), tail=dict(kind='horse', len=0.55, r=0.03),
                         gait=dict(kind='trot', stride=0.55, lift=0.16))
species('wildebeest', 'animals-large', 'Wildebeest', 'Large mammals', WILDEBEEST_BODY,
        tags=['antelope', 'savanna', 'herd', 'horns'], packs=SURV, temper='skittish',
        stats=stats(160, 18, 5.0, 30, 18), voice=('cattle', 0.9),
        notes='Grey with dark brindling, black face, mane and beard, cow-like curved horns. Migrating herds.')

ANTELOPE_BODY = merged(DEER, m=1.45, L=1.3, coat=dict(base='#c08850', back='#8e5228', belly='#f2ece0', throat='#f2ece0', muzzle='#a87442', nose='#1a1210',
                                                     eye='#140c08', rump='#f2ece0', hoof='#1a1614', horn='#2a2018', tail='#f2ece0', ear='#c08850', ear_tip='#141010'),
                       head=dict(ears=dict(kind='point', size=(0.13, 0.07), at=(0.7, 0.3, 0.7), tilt=45, back=-10)),
                       marks=[dict(on='rump', dir=(0.55, 0.85, 0.1), size=(0.012, 0.02, 0.11), color='#141010', sink=0.3)],
                       horns=dict(kind='impala', size=1.0, at=(0.4, 0.25, 0.85), rings=True), tail=dict(kind='flag', len=0.22))
species('antelope', 'animals-large', 'Antelope', 'Large mammals', ANTELOPE_BODY,
        tags=['antelope', 'savanna', 'herd', 'horns'], packs=SURV, temper='skittish',
        stats=stats(60, 10, 6.0, 20, 24), voice=('deer', 1.2),
        notes='Slender two-toned antelope with lyre-shaped ringed horns and black rump lines. Leaps away.')

GAZELLE_BODY = merged(DEER, m=1.0, L=1.25, D=0.4, coat=dict(base='#c8955c', belly='#f4efe4', throat='#f4efe4', muzzle='#c8955c', nose='#1a1210', eye='#140c08',
                                                           rump='#f4efe4', hoof='#1a1614', horn='#2a2018', tail='#1a1210'),
                      marks=[dict(on='belly', dir=(1.0, 0.0, 0.25), size=(0.01, 0.3, 0.03), color='#1e1612', sink=0.2),
                             dict(on='skull', dir=(0.5, -1.0, 0.1), size=(0.008, 0.02, 0.05), rot=(0, 0, -10), color='#f4efe4', sink=0.3)],
                      horns=dict(kind='gazelle', size=1.1, at=(0.4, 0.2, 0.85), rings=True), tail=dict(kind='thin', len=0.2, r=0.02, angle=20))
species('gazelle', 'animals-large', 'Gazelle', 'Large mammals', GAZELLE_BODY,
        tags=['antelope', 'savanna', 'desert', 'herd'], packs=SURV, temper='skittish',
        stats=stats(40, 6, 6.4, 10, 24), voice=('deer', 1.3),
        notes='Small sandy gazelle with a dark side stripe, white belly and short ringed horns. Bounds away.')

CAMEL = merged(HORSE, L=1.25, D=0.5, W=0.66, rump=0.97, rumpD=0.86, belly=0.9, sag=0.0,
               neck=dict(len=0.78, angle=18, r0=0.17, r1=0.1, flat=0.75, crest=0.0, bend=72, split=0.55),
               head=dict(skull=(0.08, 0.1, 0.09), muzzle=(0.22, 0.09, 0.1), mz=-0.02, drop=6, taper=0.8, pitch=8,
                         nose='soft', jaw=0.85, teeth=None, eye=(0.95, 0.4), eye_r=0.02, eye_y=0.2, brow=True,
                         ears=dict(kind='round', size=(0.06, 0.05), at=(0.75, 0.3, 0.7), tilt=30, back=10)),
               legs=dict(foot='pad', r=0.05, front=(0.4, 0.44, 0.24), hind=(0.42, 0.42, 0.3), splay=0.3, fold=(-8, -4)),
               tail=dict(kind='tuft', len=0.45, r=0.025, angle=8, bend=0, segs=3),
               gait=dict(kind='pace', stride=0.6, lift=0.14), attack='bite', graze='graze')
CAMEL_BODY = merged(CAMEL, m=2.2, coat=dict(base='#a07e52', belly='#b89668', muzzle='#c0a07a', nose='#3a2a20', mane='#6e5230', extra='#8a6a42', tail_tip='#4e3a24',
                                            claw='#3a2e24', eye='#140c08'),
                    hump=dict(at=[(-0.17, 0.26), (0.2, 0.24)], own=True), mane=dict(kind='short', height=0.08))
species('camel', 'animals-large', 'Camel', 'Large mammals', CAMEL_BODY,
        tags=['camel', 'desert', 'steppe', 'ride'], packs=['survival', 'ancient'], temper='passive',
        stats=stats(220, 14, 3.6, 20, 16), voice=('cattle', 0.9), radius=0.5,
        notes='Two-humped camel with a shaggy brown coat. Paces; bites if bothered.')

DROMEDARY_BODY = merged(CAMEL, m=2.15, coat=dict(base='#c8a676', belly='#d8bc90', muzzle='#d8bc90', nose='#3a2a20', tail_tip='#6e5230', claw='#3a2e24', eye='#140c08'),
                        hump=dict(at=[(0.02, 0.34)], long=1.4))
species('dromedary', 'animals-large', 'Dromedary', 'Large mammals', DROMEDARY_BODY,
        tags=['camel', 'desert', 'ride'], packs=['survival', 'ancient'], temper='passive',
        stats=stats(220, 14, 3.8, 20, 16), voice=('cattle', 0.9), radius=0.5,
        notes='One-humped sandy desert camel, long legs, curved neck.')

LLAMA = merged(CAMEL, L=1.1, D=0.42, W=0.66, rump=1.0,
               neck=dict(len=0.82, angle=82, r0=0.13, r1=0.09, flat=0.8, bend=0),
               head=dict(skull=(0.095, 0.11, 0.1), muzzle=(0.16, 0.085, 0.085), drop=4, pitch=32,
                         ears=dict(kind='point', size=(0.19, 0.06), at=(0.6, 0.3, 0.85), tilt=4, back=4)),
               legs=dict(foot='pad', r=0.045, front=(0.4, 0.44, 0.22), hind=(0.42, 0.42, 0.28)),
               tail=dict(kind='stub', len=0.1, r=0.06, angle=150), wool=dict(fat=1.08, lumps=10, neck=True, neck_fat=1.1, cap=False),
               gait=dict(kind='pace', stride=0.5, lift=0.14), attack='bite')
LLAMA_BODY = merged(LLAMA, m=1.8, coat=dict(base='#ece4d4', belly='#ece4d4', extra='#ece4d4', muzzle='#e6dccb', nose='#3a2a20', eye='#140c08', claw='#3a2e24',
                                            ear='#6a4a2e', pattern=dict(kind='blotch', color='#6a4a2e', scale=2.4, level=0.56)))
species('llama', 'animals-large', 'Llama', 'Large mammals', LLAMA_BODY,
        tags=['camel', 'mountain', 'farm', 'wool'], packs=['survival', 'urban'], temper='passive',
        stats=stats(110, 8, 3.8, 20, 16), voice=('goat', 1.1),
        notes='Tall white-and-brown woolly llama with long banana ears and an upright neck.')

ALPACA_BODY = merged(LLAMA, m=1.45, neck=dict(len=0.6), head=dict(ears=dict(kind='point', size=(0.1, 0.05), at=(0.6, 0.3, 0.8), tilt=8, back=4)),
                     wool=dict(fat=1.25, lumps=24, neck=True, neck_fat=1.3, cap=True),
                     coat=dict(base='#d8b88a', belly='#d8b88a', extra='#dcbc90', muzzle='#c8a478', nose='#2a1e16', eye='#140c08', claw='#3a2e24'))
species('alpaca', 'animals-large', 'Alpaca', 'Large mammals', ALPACA_BODY,
        tags=['camel', 'farm', 'wool', 'cute'], packs=['survival', 'urban'], temper='passive',
        stats=stats(80, 5, 3.4, 10, 14), voice=('goat', 1.2),
        notes='Small, round, fawn alpaca in a thick fleece with a woolly topknot.')

HIGHLAND_BODY = merged(COW, m=1.45, L=1.5, coat=dict(base='#b5642c', belly='#a85a26', muzzle='#c07a4a', nose='#3a2420', mane='#c06e32', mane_top='#d08848',
                                                     horn='#e0d4b8', horn_tip='#3a2e24', hoof='#2a2018', tail_tip='#8a4a1e'),
                       neck=dict(dewlap=0.04), shaggy=dict(size=1.15, legs=True), horns=dict(kind='ox', size=1.2, at=(0.65, 0.15, 0.75), tilt=-10),
                       tail=dict(kind='horse', len=0.75, r=0.03), mane=None, udder=None)
species('highland_cattle', 'animals-large', 'Highland cattle', 'Large mammals', HIGHLAND_BODY,
        tags=['cattle', 'farm', 'mountain', 'horns', 'shaggy'], packs=SURV, temper='passive',
        stats=stats(170, 16, 2.4, 25, 14), voice=('cattle', 0.9),
        notes='Shaggy ginger long-haired cattle with wide upswept horns.')

BOAR = merged(PIG, L=1.45, D=0.62, W=0.72, rump=0.9, rumpD=0.82, belly=0.95,
              neck=dict(len=0.14, angle=6, r0=0.3, r1=0.26, flat=0.8, crest=0.04, dewlap=0.0),
              head=dict(skull=(0.15, 0.17, 0.16), muzzle=(0.38, 0.14, 0.13), taper=0.6, drop=12, pitch=28,
                        ears=dict(kind='point', size=(0.1, 0.08), at=(0.6, 0.25, 0.8), tilt=20, back=10)),
              legs=dict(foot='cloven', r=0.055, front=(0.42, 0.44, 0.2), hind=(0.44, 0.44, 0.26), splay=0.3, fold=(-8, 0)),
              tail=dict(kind='tuft', len=0.3, r=0.02, angle=15, bend=0, segs=2),
              ridge=dict(h=0.09, n=11), tusks=dict(kind='boar', size=1.0), gait=dict(kind='trot', stride=0.45, lift=0.14))
WILDBOAR_BODY = merged(BOAR, m=0.95, coat=dict(base='#4a3e32', back='#2e2620', belly='#3e342a', muzzle='#3a3028', nose='#2a2220', mane='#1e1a16', hoof='#1a1614',
                                               ear='#2e2620', tail_tip='#1e1a16', teeth='#efe6d0', eye='#140c08'))
species('wild_boar', 'animals-large', 'Wild boar', 'Large mammals', WILDBOAR_BODY,
        tags=['pig', 'forest', 'tusks', 'charger'], packs=['survival', 'horror'], temper='defensive',
        stats=stats(120, 18, 4.6, 60, 12), voice=('pig', 0.85),
        notes='Dark bristly wild pig with a mane along the spine and curved tusks. Charges when disturbed.')

# --------------------------------------------------------------------- deer family

DEER_BODY = merged(DEER, m=1.9, coat=dict(base='#8a5a32', belly='#e8dcc6', muzzle='#3c2c22', nose='#151010', eye='#140c08', throat='#a87a52',
                                          rump='#f0e8dc', hoof='#2a2420', horn='#a08a6a', horn_tip='#efe6d2'),
                   antlers=dict(kind='deer', size=1.0))
species('deer', 'animals-deer', 'Deer', 'Deer family', DEER_BODY,
        tags=['deer', 'forest', 'antlers', 'game'], packs=SURV, temper='skittish',
        stats=stats(60, 10, 5.5, 20, 24), voice=('deer', 1.0),
        notes='Red-brown stag with branching antlers and a white rump. Bolts in long bounds.')

ELK_BODY = merged(DEER, m=2.6, L=1.4, D=0.46, coat=dict(base='#a87e52', neck='#4a3020', throat='#3a2418', belly='#3e2a1c', muzzle='#3a2a1e', nose='#151010',
                                                       eye='#140c08', rump='#e8d4a8', hoof='#2a2420', mane='#3a2418', horn='#8a7252', horn_tip='#efe6d2', legs='#4a3020'),
                  neck=dict(r0=0.18, r1=0.1), mane=dict(kind='short', height=0.06), antlers=dict(kind='elk', size=1.0), tail=dict(kind='flag', len=0.12))
species('elk', 'animals-deer', 'Elk', 'Deer family', ELK_BODY,
        tags=['deer', 'forest', 'mountain', 'antlers', 'game'], packs=SURV, temper='defensive',
        stats=stats(160, 20, 5.0, 40, 22), voice=('elk', 1.0),
        notes='Big bull elk: tan body, dark brown neck mane and legs, pale rump, huge swept-back antlers.')

MOOSE_BODY = merged(DEER, m=2.35, L=1.25, D=0.5, W=0.66, rump=0.92, rumpD=0.85, belly=0.9,
                    coat=dict(base='#3a2a1e', belly='#2a1e16', muzzle='#4a3828', nose='#2a1e16', eye='#140c08', legs='#8a7a66', points='#8a7a66', hoof='#2a2420',
                              horn='#a8916c', horn_tip='#d6c8a8', rump='#3a2a1e', mane='#2a1e16'),
                    neck=dict(len=0.38, angle=30, r0=0.2, r1=0.13, dewlap=0.16, hump=0.12),
                    head=dict(skull=(0.1, 0.12, 0.11), muzzle=(0.36, 0.13, 0.15), taper=1.0, drop=16, pitch=70, nose='soft',
                              ears=dict(kind='point', size=(0.14, 0.07), at=(0.7, 0.4, 0.75), tilt=60, back=-10)),
                    legs=dict(r=0.05, front=(0.36, 0.44, 0.34), hind=(0.42, 0.44, 0.42)),
                    antlers=dict(kind='moose', size=1.0), tail=dict(kind='stub', len=0.08, r=0.04),
                    gait=dict(kind='trot', stride=0.6, lift=0.18), attack='rear', rear_up=0.6)
species('moose', 'animals-deer', 'Moose', 'Deer family', MOOSE_BODY,
        tags=['deer', 'forest', 'swamp', 'antlers'], packs=SURV, temper='defensive',
        stats=stats(320, 32, 4.4, 55, 16), voice=('deer', 0.75), radius=0.55,
        notes='Towering dark moose: shoulder hump, hanging dewlap, long drooping nose, broad palmate antlers. Kicks and stomps.')

REINDEER_BODY = merged(DEER, m=1.75, L=1.3, D=0.48, W=0.72, coat=dict(base='#7e7262', back='#5e5446', neck='#ebe6da', throat='#ebe6da', belly='#e8e2d4', muzzle='#5e5446',
                                                                     nose='#2a2420', eye='#140c08', rump='#ebe6da', hoof='#2a2420', legs='#4a4236',
                                                                     horn='#9a8a6e', horn_tip='#e6dcc8', mane='#ebe6da'),
                       neck=dict(r0=0.17, r1=0.1), mane=dict(kind='short', height=0.05), legs=dict(r=0.05, foot='cloven'),
                       antlers=dict(kind='reindeer', size=1.0), tail=dict(kind='flag', len=0.12), gait=dict(kind='trot', stride=0.55, lift=0.16))
species('reindeer', 'animals-deer', 'Reindeer', 'Deer family', REINDEER_BODY,
        tags=['deer', 'arctic', 'snow', 'antlers', 'herd'], packs=SURV, temper='passive',
        stats=stats(110, 14, 5.0, 25, 20), voice=('deer', 1.0),
        notes='Grey-brown with a pale neck ruff, big hooves and tall curving antlers with a brow tine. Also serves as caribou.')

FALLOW_BODY = merged(DEER, m=1.35, L=1.3, coat=dict(base='#b47a44', back='#8a5a30', belly='#f2ece0', muzzle='#6e4a2a', nose='#151010', eye='#140c08',
                                                   rump='#f2ece0', hoof='#2a2420', horn='#a08a6a', horn_tip='#d8ccb0', tail='#1a1210',
                                                   pattern=dict(kind='spots', color='#f2ece0', scale=14.0, size=0.2), plain_legs=True, plain_face=True),
                     antlers=dict(kind='fallow', size=1.0), tail=dict(kind='thin', len=0.22, r=0.025, angle=20))
species('fallow_deer', 'animals-deer', 'Fallow deer', 'Deer family', FALLOW_BODY,
        tags=['deer', 'park', 'forest', 'antlers', 'spots'], packs=SURV, temper='skittish',
        stats=stats(50, 8, 5.4, 15, 22), voice=('deer', 1.1),
        notes='Chestnut coat with white spots, a black-edged rump and flattened palm antlers.')

# --------------------------------------------------------------------- farm animals

HORSE_BODY = merged(HORSE, m=2.3, coat=dict(base='#7a4424', belly='#7a4424', muzzle='#3a2418', nose='#2a1a14', mane='#1c1210',
                                            points='#1c1612', hoof='#2a2420', eye='#140c08'), mane=dict(kind='horse'))
species('horse', 'animals-farm', 'Horse', 'Farm animals', HORSE_BODY,
        tags=['horse', 'farm', 'ride', 'western'], packs=['survival', 'ancient', 'urban'], temper='passive',
        stats=stats(140, 16, 5.2, 30, 18), voice=('horse', 1.0),
        notes='Bay horse with black mane, tail and lower legs. Trots; grazes; rears and strikes when cornered.')

DONKEY_BODY = merged(HORSE, m=1.55, L=1.35, D=0.5, W=0.74, belly=1.0,
                     coat=dict(base='#8a8078', belly='#d8d2c8', muzzle='#e6e0d6', nose='#2a2420', mane='#3a3430', eye='#140c08', hoof='#2a2420', tail_tip='#2a2420',
                               ear='#8a8078', ear_tip='#2a2420', inner_ear='#e0dad0'),
                     neck=dict(len=0.5, angle=40, r0=0.2, r1=0.11, crest=0.03),
                     head=dict(skull=(0.1, 0.12, 0.11), muzzle=(0.36, 0.11, 0.12), ears=dict(kind='point', size=(0.24, 0.085), at=(0.5, 0.35, 0.85), tilt=12, back=10)),
                     legs=dict(r=0.055, front=(0.36, 0.42, 0.3), hind=(0.4, 0.44, 0.36)),
                     mane=dict(kind='short', height=0.07), ridge=dict(h=0.012, n=9, taper=False), tail=dict(kind='tuft', len=0.6, r=0.03),
                     gait=dict(kind='walk', stride=0.45, lift=0.12))
species('donkey', 'animals-farm', 'Donkey', 'Farm animals', DONKEY_BODY,
        tags=['donkey', 'farm', 'pack-animal'], packs=['survival', 'ancient', 'urban'], temper='passive',
        stats=stats(110, 12, 3.4, 20, 16), voice=('donkey', 1.0),
        notes='Grey donkey with long dark-tipped ears, a pale muzzle and belly, an upright mane and a dark line down the back.')

MULE_BODY = merged(HORSE, m=1.95, coat=dict(base='#5e4030', belly='#8a6a54', muzzle='#a88a72', nose='#2a1a14', mane='#2a1e16', eye='#140c08', hoof='#2a2420',
                                            ear='#5e4030', inner_ear='#c8b4a0'),
                   head=dict(ears=dict(kind='point', size=(0.19, 0.075), at=(0.5, 0.35, 0.85), tilt=10, back=10)), mane=dict(kind='short', height=0.06),
                   gait=dict(kind='walk', stride=0.5, lift=0.12))
species('mule', 'animals-farm', 'Mule', 'Farm animals', MULE_BODY,
        tags=['horse', 'donkey', 'farm', 'pack-animal'], packs=['survival', 'ancient', 'urban'], temper='passive',
        stats=stats(130, 14, 4.0, 25, 16), voice=('donkey', 1.0),
        notes='Dark brown mule: a horse body with long ears, a pale muzzle and a short mane.')

COW_BODY = merged(COW, m=1.5, tail=dict(len=0.72, angle=6), coat=dict(base='#f2efe8', belly='#f2efe8', muzzle='#e8b7a8', nose='#d99a8e', hoof='#3a3430', horn='#e8dcc4', horn_tip='#5a4a3a', tail_tip='#16130f',
                                        pattern=dict(kind='blotch', color='#16130f', scale=2.2, level=0.56)),
                  udder='#e6a597', horns=dict(kind='cow', size=0.8, at=(0.6, 0.2, 0.75)))
species('cow', 'animals-farm', 'Cow', 'Farm animals', COW_BODY,
        tags=['cattle', 'farm', 'dairy'], packs=['survival', 'urban'], temper='passive',
        stats=stats(150, 12, 2.2, 20, 14), voice=('cattle', 1.0),
        notes='Black-and-white dairy cow. Walks slowly and grazes.')

BULL_BODY = merged(COW, m=1.65, L=1.6, D=0.6, W=0.84, belly=0.95,
                   coat=dict(base='#2a1e18', belly='#2a1e18', muzzle='#3a2e28', nose='#1a1210', hoof='#1a1614', horn='#e8dcc4', horn_tip='#2a2018', eye='#2a0a08'),
                   neck=dict(len=0.32, angle=14, r0=0.28, r1=0.17, dewlap=0.07, hump=0.08),
                   horns=dict(kind='bull', size=1.15, at=(0.6, 0.2, 0.8)), gait=dict(kind='trot', stride=0.45, lift=0.12))
species('bull', 'animals-farm', 'Bull', 'Farm animals', BULL_BODY,
        tags=['cattle', 'farm', 'horns', 'charger'], packs=['survival', 'urban'], temper='defensive',
        stats=stats(300, 32, 4.4, 70, 14), voice=('cattle', 0.85), radius=0.55,
        notes='Massive near-black bull with a thick neck crest and forward-curving horns. Charges.')

OX_BODY = merged(COW, m=1.8, L=1.65, D=0.58, W=0.8, coat=dict(base='#8a5a3a', belly='#b89070', muzzle='#d8c4ac', nose='#3a2a22', hoof='#2a2420', horn='#e8dcc4',
                                                             horn_tip='#5a4a3a', eye='#140c08', tail_tip='#3a2418'),
                 neck=dict(dewlap=0.12), horns=dict(kind='ox', size=1.15, at=(0.6, 0.2, 0.75)))
species('ox', 'animals-farm', 'Ox', 'Farm animals', OX_BODY,
        tags=['cattle', 'farm', 'draft', 'horns'], packs=['survival', 'ancient'], temper='passive',
        stats=stats(260, 20, 2.2, 15, 14), voice=('cattle', 0.85), radius=0.55,
        notes='Big red-brown draught ox with long wide horns and a heavy dewlap. Placid.')

SHEEP = merged(COW, L=1.3, D=0.5, W=0.72, rump=1.0, rumpD=0.95, belly=1.0,
               neck=dict(len=0.28, angle=30, r0=0.15, r1=0.11, flat=0.85, crest=0.0, dewlap=0.0),
               head=dict(skull=(0.09, 0.1, 0.1), muzzle=(0.18, 0.09, 0.1), mz=-0.02, drop=10, taper=0.7, pitch=55, nose='dark',
                         eye=(0.85, 0.35), eye_r=0.02, eye_y=0.3, ears=dict(kind='side', size=(0.11, 0.05), at=(0.85, 0.2, 0.5), tilt=80, back=10)),
               legs=dict(foot='cloven', r=0.035, front=(0.36, 0.44, 0.28), hind=(0.4, 0.44, 0.34), splay=0.26, fold=(-10, -4)),
               tail=dict(kind='stub', len=0.1, r=0.06, angle=10), wool=dict(fat=1.3, lumps=30, neck=True, cap=True),
               gait=dict(kind='trot', stride=0.4, lift=0.12), attack='gore', graze='graze')
SHEEP_BODY = merged(SHEEP, m=1.0, coat=dict(base='#ece6d6', extra='#ece6d6', face='#1e1a18', muzzle='#1e1a18', nose='#0c0a0a', legs='#1e1a18', hoof='#141210',
                                            ear='#1e1a18', inner_ear='#3a2e2a', eye='#8a7a3a'))
species('sheep', 'animals-farm', 'Sheep', 'Farm animals', SHEEP_BODY,
        tags=['sheep', 'farm', 'wool', 'herd'], packs=['survival', 'urban', 'horror'], temper='skittish',
        stats=stats(45, 4, 3.2, 10, 14), voice=('goat', 0.9),
        notes='Woolly white sheep with a black face and legs. Flocks and grazes.')

RAM_BODY = merged(SHEEP, m=1.1, D=0.54, coat=dict(base='#e8dcc0', extra='#e4d6b8', face='#ece4d2', muzzle='#ece4d2', nose='#9a7a74', legs='#ece4d2', hoof='#3a3430',
                                                  ear='#ece4d2', inner_ear='#d8b8a8', horn='#c8b896', horn_tip='#8a7a5e', eye='#8a7a3a'),
                  horns=dict(kind='ram', size=1.1, at=(0.55, 0.3, 0.75), rings=True), wool=dict(cap=False))
species('ram', 'animals-farm', 'Ram', 'Farm animals', RAM_BODY,
        tags=['sheep', 'farm', 'mountain', 'horns'], packs=SURV, temper='defensive',
        stats=stats(70, 14, 4.0, 50, 14), voice=('goat', 0.85),
        notes='Cream-fleeced ram with heavy curled horns. Lowers its head and butts.')

GOAT_BODY = merged(SHEEP, m=1.0, L=1.3, D=0.46, W=0.64, wool=None, coat=dict(base='#ecebe4', belly='#ecebe4', muzzle='#e6e2d8', nose='#b89890', hoof='#3a3430',
                                                                             ear='#ecebe4', inner_ear='#e0c8c0', horn='#a89a82', horn_tip='#5a4e40', eye='#b89a3a',
                                                                             mane='#e6e2d8'),
                   head=dict(skull=(0.085, 0.1, 0.09), muzzle=(0.2, 0.08, 0.09), ears=dict(kind='side', size=(0.12, 0.05), at=(0.85, 0.2, 0.5), tilt=70, back=0)),
                   legs=dict(r=0.038), tail=dict(kind='flag', len=0.12, r=0.04, angle=150),
                   horns=dict(kind='goat', size=1.0, at=(0.4, 0.2, 0.85), rings=True), beard=dict(len=0.12, w=0.025, at=0.55),
                   gait=dict(kind='trot', stride=0.45, lift=0.16), graze='nibble')
species('goat', 'animals-farm', 'Goat', 'Farm animals', GOAT_BODY,
        tags=['goat', 'farm', 'mountain', 'horns'], packs=['survival', 'urban', 'horror'], temper='passive',
        stats=stats(50, 8, 4.0, 25, 16), voice=('goat', 1.0),
        notes='White goat with a beard, swept-back ridged horns and a perky tail. Nibbles and butts.')

PIG_BODY = merged(PIG, m=0.9, neck=dict(dewlap=0.0), coat=dict(base='#e9a99a', belly='#efbcb0', muzzle='#f2b5a8', nose='#d98f86', hoof='#8a6a60', ear='#e9a99a',
                                                                inner_ear='#d89080'))
species('pig', 'animals-farm', 'Pig', 'Farm animals', PIG_BODY,
        tags=['pig', 'farm', 'hog'], packs=['survival', 'urban', 'horror'], temper='passive',
        stats=stats(80, 10, 2.4, 25, 12), voice=('pig', 1.0),
        notes='Pink farm pig with flopping ears and a curly tail. Trots and roots in the ground.')

# --------------------------------------------------------------------- farm birds (ground birds; numbers in metres of a hen-sized bird)

HEN = dict(kind='bird', bird=dict(body=(0.16, 0.12, 0.13), leg=(0.09, 0.09), leg_r=0.014, toe=0.06, neck=0.11, neck_r=0.045, neck_angle=60, neck_bend=-20,
                                  head=0.045, beak='cone', beak_len=0.035, tilt=10, tail='fan', tail_len=0.13, tail_angle=40, comb=3, comb_size=0.8, step=0.05),
           attack='peck')
HEN_BODY = merged(HEN, m=0.42, scale=1.3, coat=dict(base='#a8642c', belly='#8e5424', neck='#c07a3a', extra='#9a5a28', extra2='#5a3418', tail='#4a2a14',
                                                    legs='#d8b040', points='#d8b040', nose='#d8b040', eye='#c88a2a', comb='#c8231c', wing_tip=True))
species('chicken', 'animals-farm', 'Chicken', 'Farm animals', HEN_BODY,
        tags=['bird', 'chicken', 'farm', 'small'], packs=['survival', 'urban', 'horror'], temper='skittish',
        stats=stats(8, 2, 3.0, 10, 10), voice=('chicken', 1.0),
        notes='Brown hen with a small red comb and yellow legs. Pecks at the ground; flaps away.')

ROOSTER_BODY = merged(HEN, m=0.55, scale=1.3, bird=dict(body=(0.17, 0.12, 0.14), leg=(0.1, 0.11), neck=0.13, comb=5, comb_size=1.25, tail='sickle', tail_len=0.26,
                                                       tail_angle=12, hackles=True),
                      coat=dict(base='#8e2a14', belly='#1e1a16', neck='#d8782a', mane='#e0902e', extra='#7a2410', extra2='#1e2a26', tail='#16241e',
                                legs='#d8b040', points='#d8b040', nose='#d8b040', eye='#c88a2a', comb='#d8231c', wing_tip=True))
species('rooster', 'animals-farm', 'Rooster', 'Farm animals', ROOSTER_BODY,
        tags=['bird', 'chicken', 'farm'], packs=['survival', 'urban'], temper='defensive',
        stats=stats(10, 3, 3.2, 40, 10), voice=('chicken', 0.95),
        notes='Proud red and orange rooster with a big comb and wattles, golden hackles and a dark green sickle tail.')

TURKEY_BODY = merged(HEN, m=1.0, bird=dict(body=(0.3, 0.22, 0.22), leg=(0.17, 0.18), leg_r=0.022, toe=0.1, neck=0.2, neck_r=0.05, head=0.055, beak_len=0.04,
                                           tail='display', tail_len=0.42, tail_angle=10, comb=0, snood=True, step=0.09, tilt=6),
                     coat=dict(base='#3e2e24', belly='#2a1e18', neck='#7a8aa8', head='#9ab0d0', face='#9ab0d0', extra='#4a3a2c', extra2='#d8d0c0', tail='#5a4230',
                               tail_tip='#2a1e16', legs='#c89a8a', points='#c89a8a', nose='#d8c8a8', eye='#1a1210', comb='#c8231c', wing_tip=True,
                               pattern=dict(kind='stripes', color='#1e1612', period=0.04, width=0.3)))
species('turkey', 'animals-farm', 'Turkey', 'Farm animals', TURKEY_BODY,
        tags=['bird', 'farm', 'big'], packs=['survival', 'urban'], temper='defensive',
        stats=stats(25, 5, 3.4, 35, 12), voice=('chicken', 0.8),
        notes='Big bronze tom turkey with a fanned tail, bare blue head and red wattles and snood.')

DUCK_BODY = merged(HEN, m=0.45, scale=1.4, bird=dict(body=(0.2, 0.12, 0.11), leg=(0.04, 0.05), leg_r=0.012, toe=0.06, webbed=True, neck=0.12, neck_r=0.04,
                                                    neck_angle=75, neck_bend=-5, head=0.045, beak='bill', beak_len=0.06, tilt=-4, tail='short', tail_len=0.07,
                                                    tail_angle=70, comb=0, step=0.05, waddle=True, bob=False),
                   coat=dict(base='#f2f0ea', belly='#ecebe4', neck='#f2f0ea', extra='#ecebe4', tail='#f2f0ea', legs='#e8902a', points='#e8902a', nose='#e8a02a',
                             eye='#1a1210'))
species('duck', 'animals-farm', 'Duck', 'Farm animals', DUCK_BODY,
        tags=['bird', 'farm', 'pond', 'small'], packs=['survival', 'urban'], temper='skittish', swims=True,
        stats=stats(8, 2, 2.6, 10, 10), voice=('duck', 1.0),
        notes='White farm duck with an orange bill and webbed feet. Waddles; swims.')

GOOSE_BODY = merged(DUCK_BODY, m=0.8, scale=1.1, bird=dict(body=(0.24, 0.15, 0.15), leg=(0.07, 0.07), neck=0.28, neck_r=0.04, neck_angle=80, head=0.05,
                                                          beak_len=0.065, knob=True, tilt=8),
                    coat=dict(base='#9a968e', belly='#ecebe6', neck='#8a8680', extra='#7a766e', extra2='#4e4a44', tail='#5e5a54', legs='#e8902a', points='#e8902a',
                              nose='#e8902a', claw='#3a2e24', eye='#1a1210', wing_tip=True))
species('goose', 'animals-farm', 'Goose', 'Farm animals', GOOSE_BODY,
        tags=['bird', 'farm', 'pond'], packs=['survival', 'urban'], temper='defensive', swims=True,
        stats=stats(15, 4, 3.0, 50, 12), voice=('goose', 1.0),
        notes='Grey farm goose with a long neck, orange bill and feet. Hisses and chases intruders.')

# --------------------------------------------------------------------- small mammals

RABBIT = merged(RODENT, L=1.45, D=0.85, W=0.8, rump=1.12, rumpD=1.15, belly=1.0,
                neck=dict(len=0.1, angle=30, r0=0.28, r1=0.24, flat=0.9),
                head=dict(skull=(0.24, 0.27, 0.24), muzzle=(0.2, 0.2, 0.17), taper=0.65, nose='pink', teeth='incisors', eye=(0.75, 0.35), eye_r=0.055,
                          ears=dict(kind='long', size=(0.58, 0.16), at=(0.5, 0.45, 0.8), tilt=8, back=12, thick=0.25)),
                legs=dict(foot='paw', r=0.075, hind_r=1.5, front=(0.45, 0.45, 0.2), hind=(0.42, 0.4, 0.6), splay=0.34, fold=(0, 40)),
                tail=dict(kind='stub', len=0.1, r=0.13, angle=120),
                gait=dict(kind='bound', stride=0.9, lift=0.25, flex=1.4), attack='bite', graze='nibble')
RABBIT_BODY = merged(RABBIT, m=0.28, scale=1.9, coat=dict(base='#8a7258', belly='#ece6da', muzzle='#9a8268', chin='#ece6da', nose='#c89890', ear='#8a7258',
                                                         inner_ear='#c8a098', tail='#f4f2ec', eye='#1a1210'))
species('rabbit', 'animals-small', 'Rabbit', 'Small mammals', RABBIT_BODY,
        tags=['rabbit', 'field', 'forest', 'small', 'game'], packs=['survival', 'urban'], temper='skittish',
        stats=stats(6, 1, 4.4, 5, 16), voice=('rodent', 1.2), pain=0.8,
        notes='Grey-brown wild rabbit with a white scut. Nibbles grass; bolts in hops.')

HARE_BODY = merged(RABBIT, m=0.48, scale=1.6, L=1.55, D=0.75, coat=dict(base='#9a7a52', back='#6e5434', belly='#ece2d0', muzzle='#a8885e', nose='#4a3428',
                                                                         ear='#9a7a52', ear_tip='#141010', inner_ear='#c8a888', tail='#f2eee6', eye='#b8862a'),
                   head=dict(ears=dict(kind='long', size=(0.75, 0.15), at=(0.5, 0.45, 0.8), tilt=10, back=20, thick=0.25)),
                   legs=dict(front=(0.46, 0.46, 0.2), hind=(0.42, 0.4, 0.62)), tail=dict(r=0.1))
species('hare', 'animals-small', 'Hare', 'Small mammals', HARE_BODY,
        tags=['rabbit', 'field', 'small', 'fast'], packs=SURV, temper='skittish',
        stats=stats(8, 1, 5.6, 5, 18), voice=('rodent', 1.2), pain=0.8,
        notes='Long-legged tawny hare with very long black-tipped ears. Very fast.')

SQUIRREL = merged(RODENT, L=1.6, D=0.75, W=0.75, rump=1.1, rumpD=1.05,
                  head=dict(skull=(0.25, 0.27, 0.25), muzzle=(0.18, 0.18, 0.15), taper=0.6, nose='dark', eye_r=0.055,
                            ears=dict(kind='point', size=(0.2, 0.13), at=(0.55, 0.35, 0.75), tilt=10, back=-4)),
                  legs=dict(r=0.08, hind_r=1.3, front=(0.45, 0.45, 0.2), hind=(0.42, 0.42, 0.5)),
                  tail=dict(kind='bushy', len=1.5, r=0.12, angle=150, bend=22, segs=4, fat=2.6),
                  gait=dict(kind='bound', stride=0.8, lift=0.25), graze='sentry')
SQUIRREL_BODY = merged(SQUIRREL, m=0.22, scale=2.2, coat=dict(base='#b05a2a', belly='#f0e6d6', muzzle='#b05a2a', chin='#f0e6d6', nose='#2a1a14', ear='#b05a2a',
                                                             tail='#a8521e', tail_tip='#a8521e', eye='#1a1210'),
                       head=dict(ears=dict(kind='tuft', size=(0.2, 0.13), at=(0.55, 0.35, 0.75), tilt=10, back=-4)))
species('squirrel', 'animals-small', 'Squirrel', 'Small mammals', SQUIRREL_BODY,
        tags=['rodent', 'forest', 'park', 'small'], packs=['survival', 'urban'], temper='skittish',
        stats=stats(4, 1, 4.2, 5, 14), voice=('rodent', 1.3), pain=0.8,
        notes='Red squirrel with ear tufts and a big bushy tail curled over its back. Sits up to look about.')

CHIPMUNK_BODY = merged(SQUIRREL, m=0.13, scale=2.6, coat=dict(base='#b07a46', belly='#f0e6d6', muzzle='#b07a46', chin='#f0e6d6', nose='#2a1a14', tail='#8a5a30',
                                                             tail_tip='#3a2a1a', eye='#1a1210', plain_legs=True,
                                                             pattern=dict(kind='stripes', color='#1e1612', period=0.12, width=0.22, axis={'Y': 'X', 'Z': 'X'})),
                       tail=dict(kind='bushy', len=1.1, r=0.07, angle=130, bend=10, fat=1.8))
species('chipmunk', 'animals-small', 'Chipmunk', 'Small mammals', CHIPMUNK_BODY,
        tags=['rodent', 'forest', 'small', 'stripes'], packs=SURV, temper='skittish',
        stats=stats(3, 1, 4.0, 5, 12), voice=('rodent', 1.5), pain=0.8,
        notes='Tiny ginger rodent with black and pale stripes down its back and face.')

RAT = merged(RODENT, L=2.1, D=0.72, W=0.82, rump=1.08, rumpD=1.0,
             head=dict(skull=(0.24, 0.28, 0.22), muzzle=(0.36, 0.18, 0.15), taper=0.45, eye_r=0.04,
                       ears=dict(kind='round', size=(0.17, 0.18), at=(0.55, 0.4, 0.7), tilt=30, back=-5)),
             tail=dict(kind='thin', len=2.0, r=0.06, angle=70, bend=-6, segs=5))
RAT_BODY = merged(RAT, m=0.12, scale=2.4, coat=dict(base='#5e5248', belly='#a89c90', muzzle='#6e6258', nose='#d8a0a0', ear='#c89a94', inner_ear='#d8a8a0',
                                                    tail='#c8a8a0', legs='#d8b0a8', points='#d8b0a8', eye='#0c0808'))
species('rat', 'animals-small', 'Rat', 'Small mammals', RAT_BODY,
        tags=['rodent', 'vermin', 'sewer', 'town'], packs=['urban', 'horror', 'survival'], temper='skittish',
        stats=stats(5, 2, 3.6, 20, 10), voice=('rodent', 1.0), pain=0.8,
        notes='Brown rat: long pointed snout, pink feet and a long scaly tail.')

MOUSE_BODY = merged(RODENT, m=0.06, scale=2.5, coat=dict(base='#8c7a68', belly='#d8cfc2', muzzle='#9a8878', nose='#e0a0a0', ear='#d9a6a0', tail='#c9a8a0'))
species('mouse', 'animals-small', 'Mouse', 'Small mammals', MOUSE_BODY,
        tags=['rodent', 'vermin', 'house'], packs=['urban', 'horror'], temper='skittish',
        stats=stats(4, 1, 3.2, 10, 8), voice=('rodent', 1.6), pain=0.8,
        notes='Grey-brown house mouse with big ears and a long tail. Scurries.')

HAMSTER_BODY = merged(RODENT, m=0.08, scale=2.6, L=1.35, D=1.0, W=1.0, rump=1.05, rumpD=1.05,
                      neck=dict(len=0.05, r0=0.36, r1=0.34),
                      head=dict(skull=(0.32, 0.3, 0.3), muzzle=(0.16, 0.22, 0.17), taper=0.6, eye_r=0.055,
                                ears=dict(kind='round', size=(0.14, 0.15), at=(0.6, 0.35, 0.75), tilt=30, back=-5)),
                      legs=dict(r=0.07, front=(0.45, 0.45, 0.2), hind=(0.45, 0.45, 0.3)), tail=dict(kind='stub', len=0.05, r=0.06, angle=60),
                      marks=[dict(on='skull', dir=(1.0, -0.6, -0.4), size=(0.14, 0.13, 0.12), color='#f0e6d6', sink=0.6)],
                      coat=dict(base='#d09050', belly='#f4ece0', muzzle='#f4ece0', nose='#e0a0a0', ear='#c89a7a', inner_ear='#e0b0a0', eye='#0c0808'))
species('hamster', 'animals-small', 'Hamster', 'Small mammals', HAMSTER_BODY,
        tags=['rodent', 'pet', 'house', 'small', 'cute'], packs=['urban'], temper='passive',
        stats=stats(3, 1, 2.2, 5, 8), voice=('rodent', 1.5), pain=0.8,
        notes='Round golden hamster with white cheeks and belly. A pet.')

HEDGEHOG_BODY = merged(RODENT, m=0.15, scale=2.2, L=1.5, D=0.95, W=1.0, rump=1.0, rumpD=1.0, belly=0.9,
                       head=dict(skull=(0.22, 0.24, 0.22), muzzle=(0.3, 0.15, 0.13), taper=0.4, nose='dark', eye_r=0.04, teeth=None,
                                 ears=dict(kind='round', size=(0.09, 0.1), at=(0.65, 0.3, 0.65), tilt=40, back=-5)),
                       legs=dict(r=0.06, front=(0.45, 0.45, 0.2), hind=(0.45, 0.45, 0.25)), tail=None,
                       spines=dict(n=110, len=0.34, r=0.022, back=1.0, coat=True, low=0.1, seed=3),
                       coat=dict(base='#a88e72', belly='#c8b8a0', muzzle='#c8b8a0', nose='#141010', ear='#a88e72', extra='#4e3e30', extra2='#e8e0d0', eye='#0c0808'),
                       gait=dict(kind='waddle', stride=0.4, lift=0.12))
species('hedgehog', 'animals-small', 'Hedgehog', 'Small mammals', HEDGEHOG_BODY,
        tags=['garden', 'forest', 'small', 'spines'], packs=['survival', 'urban'], temper='passive',
        stats=stats(6, 1, 1.4, 5, 8), voice=('rodent', 1.4), pain=0.6,
        notes='Round brown hedgehog covered in pale-tipped spines, pointed snout.')

MOLE_BODY = merged(RODENT, m=0.07, scale=2.8, L=2.0, D=0.95, W=1.05, rump=1.0, rumpD=0.95,
                   neck=dict(len=0.05, r0=0.38, r1=0.32),
                   head=dict(skull=(0.24, 0.26, 0.22), muzzle=(0.4, 0.14, 0.12), taper=0.45, nose='pink', eye_r=0.015, teeth=None, ears=None),
                   legs=dict(r=0.12, foot='plant', claws=True, front=(0.4, 0.4, 0.2), hind=(0.45, 0.45, 0.25), splay=0.5),
                   tail=dict(kind='thin', len=0.3, r=0.04, angle=70, segs=2),
                   coat=dict(base='#26232a', belly='#26232a', muzzle='#e8b0a8', nose='#e8a0a0', points='#e8b8b0', claw='#e8d8c8', eye='#0c0808'),
                   gait=dict(kind='waddle', stride=0.35, lift=0.1))
species('mole', 'animals-small', 'Mole', 'Small mammals', MOLE_BODY,
        tags=['garden', 'burrow', 'small'], packs=['survival', 'urban'], temper='passive',
        stats=stats(4, 1, 1.2, 5, 4), voice=('rodent', 1.5), pain=0.8,
        notes='Velvety black mole with a long pink snout and huge clawed digging hands.')

BAT_BODY = dict(kind='bat', real_w=0.3, scale=2.6, bat=dict(body=0.3, span=1.1, ears=1.2, hover=0.9),
                coat=dict(base='#5a3e2c', belly='#7a5a42', muzzle='#3a2820', nose='#2a1a14', ear='#3a2820', membrane='#2e2018', claw='#d8ccb8', eye='#0c0808'),
                attack='bite')
species('bat', 'animals-small', 'Bat', 'Small mammals', BAT_BODY,
        tags=['bat', 'cave', 'night', 'flying', 'small'], packs=['horror', 'survival', 'urban'], temper='skittish', moves='fly', fly_height=3,
        stats=stats(4, 1, 4.0, 10, 10), voice=('bat', 1.0), pain=0.8, radius=0.15,
        notes='Small brown bat with big ears and dark leathery wings. Flutters about caves at night.')

RACCOON_BODY = merged(DOG, m=0.4, scale=1.5, L=1.35, D=0.55, W=0.8, rump=1.12, rumpD=1.0, belly=0.95,
                      head=dict(skull=(0.14, 0.14, 0.12), muzzle=(0.12, 0.08, 0.07), taper=0.5, nose='dark', eye_r=0.022,
                                ears=dict(kind='point', size=(0.08, 0.08), at=(0.6, 0.25, 0.75), tilt=14, back=-4)),
                      legs=dict(foot='plant', r=0.055, front=(0.45, 0.45, 0.15), hind=(0.45, 0.45, 0.3)),
                      tail=dict(kind='bushy', len=0.75, r=0.07, angle=35, bend=-4, fat=1.7),
                      coat=dict(base='#7a746c', back='#5e5850', belly='#a8a29a', muzzle='#e8e4dc', face='#d8d4cc', plain_face=True, nose='#141010', ear='#5e5850',
                                ear_tip='#e8e4dc', legs='#3a3632', tail='#8a847a', tail_pattern=dict(kind='stripes', color='#1e1c1a', period=0.14, width=0.45),
                                eye='#0c0808'),
                      marks=[dict(on='skull', dir=(0.5, -1.0, 0.15), size=(0.06, 0.03, 0.03), rot=(0, 0, -10), color='#1a1816', sink=0.3)],
                      gait=dict(kind='amble', stride=0.4, lift=0.14), graze='sniff')
species('raccoon', 'animals-small', 'Raccoon', 'Small mammals', RACCOON_BODY,
        tags=['forest', 'town', 'scavenger', 'small'], packs=['survival', 'urban'], temper='skittish',
        stats=stats(15, 4, 3.0, 25, 12), voice=('rodent', 0.9), pain=0.6,
        notes='Grey raccoon with a black eye mask, pale face and ringed bushy tail. Raids bins.')

SKUNK_BODY = merged(RACCOON_BODY, m=0.3, scale=1.6, L=1.5, rump=1.15,
                    head=dict(muzzle=(0.13, 0.08, 0.07), ears=dict(kind='round', size=(0.05, 0.06), at=(0.6, 0.25, 0.75), tilt=14, back=-4)),
                    tail=dict(kind='bushy', len=0.9, r=0.09, angle=150, bend=16, fat=2.2),
                    coat=dict(base='#141214', back='#f2f0ea', belly='#141214', muzzle='#141214', face='#141214', crown='#f2f0ea', plain_face=True, nose='#0c0a0a',
                              ear='#141214', legs='#141214', tail='#f2f0ea', tail_tip='#141214', eye='#0c0808', _replace=True),
                    marks=None, gait=dict(kind='waddle', stride=0.35, lift=0.12))
species('skunk', 'animals-small', 'Skunk', 'Small mammals', SKUNK_BODY,
        tags=['forest', 'town', 'small', 'stinky'], packs=['survival', 'urban'], temper='defensive',
        stats=stats(12, 6, 2.4, 20, 10), voice=('rodent', 1.1), pain=0.6,
        notes='Black with a white stripe from crown to tail and a big raised white tail.')

MUSTELID = merged(DOG, L=2.1, D=0.62, W=0.82, rump=1.04, rumpD=0.95, belly=0.9,
                  neck=dict(len=0.3, angle=25, r0=0.22, r1=0.18, flat=0.85),
                  head=dict(skull=(0.17, 0.2, 0.15), muzzle=(0.13, 0.13, 0.1), taper=0.6, nose='dark', eye_r=0.03, teeth='fangs',
                            ears=dict(kind='round', size=(0.08, 0.1), at=(0.62, 0.3, 0.7), tilt=30, back=-5)),
                  legs=dict(foot='paw', r=0.09, front=(0.45, 0.45, 0.2), hind=(0.45, 0.45, 0.3), splay=0.36),
                  tail=dict(kind='thin', len=0.8, r=0.08, angle=60, bend=-6, segs=3),
                  gait=dict(kind='bound', stride=0.7, lift=0.2, flex=1.6), attack='bite', graze='sniff')
WEASEL_BODY = merged(MUSTELID, m=0.1, scale=2.4, coat=dict(base='#9a5e30', belly='#f2ece0', throat='#f2ece0', chin='#f2ece0', muzzle='#9a5e30', nose='#2a1a14',
                                                           eye='#0c0808'))
species('weasel', 'animals-small', 'Weasel', 'Small mammals', WEASEL_BODY,
        tags=['forest', 'field', 'small', 'predator'], packs=SURV, temper='skittish',
        stats=stats(4, 2, 4.4, 30, 12), voice=('rodent', 1.4), pain=0.8,
        notes='Long thin ginger weasel with a white throat and belly. Bounds about.')

FERRET_BODY = merged(MUSTELID, m=0.13, scale=2.2, coat=dict(base='#e4d6b8', back='#8a6a48', belly='#c8b490', muzzle='#f2ece0', face='#e4d6b8', plain_face=True,
                                                            legs='#3a2e24', tail='#3a2e24', nose='#d8a0a0', eye='#0c0808'),
                     marks=[dict(on='skull', dir=(0.45, -1.0, 0.15), size=(0.06, 0.04, 0.04), rot=(0, 0, -15), color='#3a2e24', sink=0.35)])
species('ferret', 'animals-small', 'Ferret', 'Small mammals', FERRET_BODY,
        tags=['pet', 'farm', 'small'], packs=['urban', 'survival'], temper='passive',
        stats=stats(5, 2, 3.6, 15, 10), voice=('rodent', 1.3), pain=0.8,
        notes='Cream ferret with dark legs, tail and an eye mask.')

BADGER_BODY = merged(MUSTELID, m=0.3, scale=1.5, L=1.6, D=0.78, W=1.05, rump=1.0, rumpD=0.95, belly=0.95,
                     head=dict(skull=(0.2, 0.22, 0.17), muzzle=(0.2, 0.13, 0.1), taper=0.5, nose='dark',
                               ears=dict(kind='round', size=(0.06, 0.08), at=(0.7, 0.35, 0.6), tilt=40, back=-5)),
                     legs=dict(foot='plant', claws=True, r=0.09, splay=0.42), tail=dict(kind='bushy', len=0.35, r=0.06, angle=40, fat=1.6, segs=2),
                     coat=dict(base='#8a8682', back='#9a9690', belly='#1a1818', face='#efeee8', plain_face=True, muzzle='#efeee8', chin='#1a1818', nose='#141212',
                               ear='#1a1818', ear_tip='#efeee8', legs='#1a1818', claw='#d8ccb4', tail='#8a8682', eye='#0c0808'),
                     marks=[dict(on='skull', dir=(0.42, -0.35, 0.55), size=(0.045, 0.2, 0.04), rot=(-8, 0, 0), color='#1a1818', sink=0.45)],
                     gait=dict(kind='amble', stride=0.4, lift=0.12), attack='bite', graze='sniff')
species('badger', 'animals-small', 'Badger', 'Small mammals', BADGER_BODY,
        tags=['forest', 'burrow', 'small'], packs=SURV, temper='defensive',
        stats=stats(30, 8, 2.8, 45, 10), voice=('rodent', 0.8), pain=0.4,
        notes='Grey badger, low and wide, with a white head striped black through the eyes and black legs. Fights back hard.')

MINK_BODY = merged(MUSTELID, m=0.12, scale=2.2, coat=dict(base='#2e1e16', belly='#2e1e16', muzzle='#2e1e16', chin='#efe8dc', nose='#141010', eye='#0c0808'),
                   tail=dict(kind='bushy', len=0.6, r=0.07, fat=1.5))
species('mink', 'animals-small', 'Mink', 'Small mammals', MINK_BODY,
        tags=['river', 'small', 'predator'], packs=SURV, temper='skittish', swims=True,
        stats=stats(5, 2, 4.0, 25, 12), voice=('rodent', 1.3), pain=0.8,
        notes='Glossy chocolate-brown mink with a white chin. Hunts along rivers.')

OTTER_BODY = merged(MUSTELID, m=0.32, scale=1.6, L=2.2, D=0.7, coat=dict(base='#4e3a2a', belly='#7a6450', throat='#c8b494', chin='#c8b494', muzzle='#c8b494',
                                                                          nose='#141010', eye='#0c0808'),
                    head=dict(skull=(0.17, 0.18, 0.14), muzzle=(0.12, 0.15, 0.1)), tail=dict(kind='thin', len=0.9, r=0.13, angle=75, bend=-4, segs=4),
                    gait=dict(kind='bound', stride=0.6, lift=0.16, flex=1.4))
species('otter', 'animals-small', 'Otter', 'Small mammals', OTTER_BODY,
        tags=['river', 'coast', 'small', 'swimmer'], packs=SURV, temper='passive', swims=True,
        stats=stats(14, 4, 3.4, 15, 14), voice=('seal', 1.6), pain=0.6,
        notes='Sleek brown river otter with a pale throat and a thick tapering tail. Swims.')

BEAVER_BODY = merged(RODENT, m=0.38, scale=1.5, L=1.7, D=0.85, W=0.95, rump=1.1, rumpD=1.05,
                     head=dict(skull=(0.24, 0.26, 0.22), muzzle=(0.2, 0.2, 0.16), taper=0.7, nose='dark', eye_r=0.03,
                               ears=dict(kind='round', size=(0.07, 0.08), at=(0.62, 0.3, 0.7), tilt=30, back=-5)),
                     legs=dict(foot='plant', r=0.08, front=(0.45, 0.45, 0.2), hind=(0.45, 0.45, 0.35)),
                     tail=dict(kind='paddle', len=0.75, r=0.08, angle=80, w=0.2, segs=1),
                     coat=dict(base='#5a3a22', belly='#6e4e34', muzzle='#4a3020', nose='#141010', teeth='#d8782a', tail='#2e2a2a', tail_tip='#2e2a2a', eye='#0c0808'),
                     gait=dict(kind='waddle', stride=0.4, lift=0.12))
species('beaver', 'animals-small', 'Beaver', 'Small mammals', BEAVER_BODY,
        tags=['rodent', 'river', 'swimmer'], packs=SURV, temper='passive', swims=True,
        stats=stats(20, 5, 2.4, 15, 10), voice=('rodent', 0.8), pain=0.6,
        notes='Chunky brown beaver with orange front teeth and a broad flat scaly tail. Swims.')

MONGOOSE_BODY = merged(MUSTELID, m=0.2, scale=1.9, L=1.9, D=0.62, coat=dict(base='#8a7a62', belly='#9a8a72', muzzle='#6e604e', nose='#2a1e18', tail_tip='#2a1e18',
                                                                             eye='#b8862a', pattern=dict(kind='stripes', color='#5e5242', period=0.06, width=0.3,
                                                                                                         distort=6.0)),
                       head=dict(muzzle=(0.16, 0.12, 0.09), taper=0.45), tail=dict(kind='bushy', len=0.95, r=0.07, angle=40, fat=1.5))
species('mongoose', 'animals-small', 'Mongoose', 'Small mammals', MONGOOSE_BODY,
        tags=['savanna', 'small', 'predator', 'snake-killer'], packs=SURV, temper='defensive',
        stats=stats(8, 3, 4.6, 40, 14), voice=('rodent', 1.2), pain=0.6,
        notes='Grizzled grey-brown mongoose with a long tapering dark-tipped tail. Quick and fearless.')

MEERKAT_BODY = merged(MUSTELID, m=0.19, scale=2.0, L=1.7, D=0.66, coat=dict(base='#c0a47a', back='#9a8260', belly='#e0cca8', muzzle='#e0cca8', nose='#2a1e18',
                                                                             ear='#2a1e18', tail_tip='#2a1e18', eye='#0c0808',
                                                                             pattern=dict(kind='stripes', color='#7a6448', period=0.07, width=0.25)),
                      head=dict(muzzle=(0.14, 0.12, 0.09), taper=0.45, ears=dict(kind='round', size=(0.06, 0.07), at=(0.7, 0.3, 0.6), tilt=50, back=-5)),
                      marks=[dict(on='skull', dir=(0.5, -1.0, 0.2), size=(0.04, 0.03, 0.035), color='#2a1e18', sink=0.35)],
                      tail=dict(kind='thin', len=0.9, r=0.05, angle=40, bend=-6), graze='sentry')
species('meerkat', 'animals-small', 'Meerkat', 'Small mammals', MEERKAT_BODY,
        tags=['desert', 'savanna', 'small', 'burrow'], packs=SURV, temper='skittish',
        stats=stats(5, 1, 3.6, 10, 18), voice=('rodent', 1.3), pain=0.8,
        notes='Sandy meerkat with dark eye patches and faint back bands. Stands up on watch.')

ARMADILLO_BODY = merged(RODENT, m=0.24, scale=1.8, L=1.7, D=0.85, W=0.95, rump=1.05, rumpD=1.0, belly=0.9,
                        neck=dict(len=0.08, angle=10, r0=0.3, r1=0.26),
                        head=dict(skull=(0.17, 0.22, 0.17), muzzle=(0.38, 0.12, 0.1), taper=0.5, nose='dark', eye_r=0.025, teeth=None, drop=20,
                                  ears=dict(kind='point', size=(0.18, 0.1), at=(0.55, 0.4, 0.75), tilt=14, back=10)),
                        legs=dict(foot='plant', claws=True, r=0.075, front=(0.45, 0.45, 0.15), hind=(0.45, 0.45, 0.2)),
                        tail=dict(kind='thin', len=0.8, r=0.08, angle=60, bend=-4, segs=4),
                        shell=dict(bands=11),
                        coat=dict(base='#9a8476', belly='#c8b0a0', head='#a89080', muzzle='#a89080', nose='#3a2a22', extra='#a8907e', extra2='#8a7466',
                                  tail='#a08a7a', tail_pattern=dict(kind='stripes', color='#7a6658', period=0.08, width=0.35), claw='#3a2e24', eye='#0c0808'),
                        gait=dict(kind='waddle', stride=0.35, lift=0.1), graze='sniff')
species('armadillo', 'animals-small', 'Armadillo', 'Small mammals', ARMADILLO_BODY,
        tags=['desert', 'scrub', 'small', 'armoured'], packs=SURV, temper='skittish',
        stats=stats(15, 2, 2.6, 5, 8), voice=('rodent', 1.0), pain=0.4,
        notes='Grey-pink armadillo with banded armour, a long snout, upright ears and a ringed tail.')

PORCUPINE_BODY = merged(RODENT, m=0.38, scale=1.5, L=1.6, D=0.9, W=1.0, rump=1.1, rumpD=1.1,
                        head=dict(skull=(0.2, 0.22, 0.2), muzzle=(0.16, 0.16, 0.14), taper=0.7, nose='dark', eye_r=0.025,
                                  ears=dict(kind='round', size=(0.06, 0.07), at=(0.62, 0.3, 0.7), tilt=30, back=-5)),
                        legs=dict(foot='plant', claws=True, r=0.08), tail=dict(kind='stub', len=0.2, r=0.12, angle=60),
                        spines=dict(n=130, len=0.6, r=0.02, back=1.3, coat=True, low=0.2, seed=9),
                        coat=dict(base='#2a2420', belly='#2a2420', muzzle='#3a302a', nose='#141010', extra='#2a2420', extra2='#e6e0d0', eye='#0c0808'),
                        gait=dict(kind='waddle', stride=0.35, lift=0.1), graze='nibble')
species('porcupine', 'animals-small', 'Porcupine', 'Small mammals', PORCUPINE_BODY,
        tags=['forest', 'small', 'spines'], packs=SURV, temper='defensive',
        stats=stats(25, 8, 1.8, 20, 8), voice=('rodent', 0.9), pain=0.5,
        notes='Dark porcupine bristling with long white-tipped quills. Backs into attackers.')

SLOTH_BODY = merged(BEAR, m=0.5, scale=1.4, L=1.25, D=0.6, W=0.85, rump=0.9, rumpD=0.85,
                    neck=dict(len=0.2, angle=10, r0=0.2, r1=0.16, hump=0.0),
                    head=dict(skull=(0.17, 0.16, 0.16), muzzle=(0.07, 0.11, 0.09), taper=0.8, nose='dark', eye_r=0.022, teeth=None, ears=None),
                    legs=dict(foot='plant', claws=True, r=0.07, front=(0.5, 0.5, 0.15), hind=(0.45, 0.45, 0.2), splay=0.45, fold=(0, 40)),
                    tail=None, coat=dict(base='#8a7a62', belly='#7a6a54', face='#d8ccb4', muzzle='#d8ccb4', plain_face=True, nose='#2a1e18', claw='#e8dcc8',
                                         eye='#0c0808', mane='#8a7a62'),
                    marks=[dict(on='skull', dir=(0.5, -1.0, 0.05), size=(0.055, 0.02, 0.022), rot=(0, 0, -20), color='#3a2a1e', sink=0.3)],
                    shaggy=dict(size=0.85), gait=dict(kind='walk', stride=0.25, lift=0.1), attack='bite', graze='rest')
species('sloth', 'animals-small', 'Sloth', 'Small mammals', SLOTH_BODY,
        tags=['jungle', 'slow', 'small'], packs=SURV, temper='passive',
        stats=stats(30, 4, 0.6, 5, 8), voice=('monkey', 1.3), pain=0.3,
        notes='Shaggy grey-brown sloth with a pale face, dark eye stripes and long hooked claws. Crawls very slowly.')

# --------------------------------------------------------------------- primates
# Apes: numbers roughly in metres for a big ape; the picture is scaled to "m" anyway.

APE = dict(kind='ape', attack='stand',
           ape=dict(arm=(0.42, 0.4), leg=(0.3, 0.28), chest=(0.62, 0.42, 0.62), head=0.13, crest=False, muzzle=0.55, ears=0.22, arm_r=0.07, leg_r=0.075,
                    hand=0.12, lean=55, drop=0.06))
GORILLA_BODY = merged(APE, m=1.5, ape=dict(arm=(0.46, 0.42), chest=(0.72, 0.5, 0.66), head=0.15, crest=True, muzzle=0.45, ears=0.15, arm_r=0.09, leg_r=0.085),
                      coat=dict(base='#1e1c1e', belly='#1e1c1e', saddle='#8a8a8e', skin='#1a1818', face_skin='#141214', chest_skin='#141214', mane='#1e1c1e',
                                eye='#3a1e10', mouth='#4a1e1e'))
species('gorilla', 'animals-primates', 'Gorilla', 'Primates', GORILLA_BODY,
        tags=['ape', 'jungle', 'big'], packs=SURV, temper='defensive',
        stats=stats(320, 36, 3.6, 55, 16), voice=('ape', 1.0), radius=0.5,
        notes='Silverback gorilla: black hair, silver saddle, tall crested head, huge arms. Beats its chest, then charges and slams.')

CHIMP_BODY = merged(APE, m=1.0, ape=dict(arm=(0.4, 0.37), leg=(0.28, 0.26), chest=(0.52, 0.36, 0.52), head=0.12, muzzle=0.7, ears=0.32, arm_r=0.06, leg_r=0.065, lean=50),
                    coat=dict(base='#26201e', belly='#26201e', skin='#c8a890', face_skin='#d8b8a0', mane='#26201e', eye='#3a1e10', mouth='#8a3a34'))
species('chimpanzee', 'animals-primates', 'Chimpanzee', 'Primates', CHIMP_BODY,
        tags=['ape', 'jungle'], packs=SURV, temper='defensive',
        stats=stats(120, 18, 4.4, 50, 16), voice=('ape', 1.2),
        notes='Black-haired chimpanzee with a pale bare face and big ears. Displays and slams.')

ORANG_BODY = merged(APE, m=1.1, ape=dict(arm=(0.5, 0.48), leg=(0.24, 0.24), chest=(0.62, 0.45, 0.55), head=0.13, muzzle=0.5, ears=0.0, arm_r=0.065, leg_r=0.06,
                                         flanges=True, long_hair=True, beard=True, lean=45),
                     coat=dict(base='#a8501e', belly='#a8501e', skin='#4a3428', face_skin='#5a4030', mane='#b85a24', eye='#2a1408', mouth='#5a2a24'))
species('orangutan', 'animals-primates', 'Orangutan', 'Primates', ORANG_BODY,
        tags=['ape', 'jungle'], packs=SURV, temper='passive',
        stats=stats(140, 16, 2.6, 20, 14), voice=('ape', 0.95),
        notes='Shaggy orange orangutan with very long arms, cheek pads and a dark face.')

GIBBON_BODY = merged(APE, m=0.95, ape=dict(arm=(0.42, 0.42), leg=(0.3, 0.28), chest=(0.42, 0.32, 0.44), head=0.12, muzzle=0.4, ears=0.0, arm_r=0.045, leg_r=0.05,
                                           hand=0.12, biped=True, face_ring='#e8e0cc'),
                     coat=dict(base='#2a2220', belly='#2a2220', skin='#e0d6c0', face_skin='#1a1614', mane='#2a2220', eye='#2a1408', mouth='#5a2a24'),
                     attack='swipe')
species('gibbon', 'animals-primates', 'Gibbon', 'Primates', GIBBON_BODY,
        tags=['ape', 'jungle', 'small'], packs=SURV, temper='skittish',
        stats=stats(40, 6, 4.0, 10, 16), voice=('monkey', 1.1),
        notes='Slim buff gibbon with a black face. Walks upright with its long arms held high.')

MONKEY = merged(DOG, L=1.3, D=0.5, W=0.75, rump=1.05, rumpD=0.9, belly=0.85,
                neck=dict(len=0.16, angle=40, r0=0.16, r1=0.14, flat=0.9),
                head=dict(skull=(0.16, 0.16, 0.16), muzzle=(0.08, 0.12, 0.1), mz=-0.06, taper=0.8, drop=10, pitch=10, nose='dark', jaw=0.8, teeth='fangs',
                          eye=(0.45, 0.3), eye_r=0.025, eye_y=1.0, brow=True, ears=dict(kind='round', size=(0.06, 0.06), at=(0.92, 0.1, 0.25), tilt=80, back=0)),
                legs=dict(foot='plant', r=0.05, front=(0.46, 0.46, 0.15), hind=(0.45, 0.45, 0.3), splay=0.32, fold=(0, 40)),
                tail=dict(kind='thin', len=1.4, r=0.035, angle=100, bend=-14, segs=5),
                gait=dict(kind='bound', stride=0.6, lift=0.2), attack='bite', graze='rest')
CAPUCHIN_BODY = merged(MONKEY, m=0.42, scale=1.4, coat=dict(base='#4e3626', belly='#4e3626', face='#e8d4b4', cheek='#e8d4b4', crown='#2a1c14', muzzle='#d8b8a0',
                                                           neck='#d8c0a0', nose='#3a2620', legs='#2a1c14', tail='#3e2a1e', eye='#2a1408'))
species('monkey', 'animals-primates', 'Monkey', 'Primates', CAPUCHIN_BODY,
        tags=['monkey', 'jungle', 'small'], packs=['survival', 'urban'], temper='skittish',
        stats=stats(20, 4, 4.4, 30, 16), voice=('monkey', 1.0), pain=0.6,
        notes='Small brown monkey with a cream face and shoulders, a dark cap and a long tail.')

MACAQUE_BODY = merged(MONKEY, m=0.55, scale=1.25, L=1.35, D=0.52, head=dict(muzzle=(0.11, 0.12, 0.1)), tail=dict(kind='thin', len=0.35, r=0.04, angle=60, segs=2),
                      coat=dict(base='#8a7660', belly='#b8a690', face='#d89a88', cheek='#d89a88', muzzle='#d89a88', plain_face=True, nose='#a86a60',
                                ear='#c88a7a', eye='#3a1e10'))
species('macaque', 'animals-primates', 'Macaque', 'Primates', MACAQUE_BODY,
        tags=['monkey', 'mountain', 'temple', 'town'], packs=['survival', 'urban', 'ancient'], temper='defensive',
        stats=stats(30, 6, 4.4, 50, 16), voice=('monkey', 1.0), pain=0.6,
        notes='Grey-brown macaque with a pink face and a short tail. Bold; snatches and bites.')

BABOON_BODY = merged(MONKEY, m=0.75, L=1.45, D=0.55, rump=0.98,
                     head=dict(skull=(0.14, 0.14, 0.13), muzzle=(0.3, 0.12, 0.11), mz=-0.03, taper=0.8, drop=14, pitch=26, nose='dark', brow=True),
                     tail=dict(kind='thin', len=0.8, r=0.04, angle=125, bend=-35, segs=4),
                     coat=dict(base='#857650', belly='#9a8c62', face='#5a4e36', muzzle='#3a302a', nose='#1a1414', mane='#918258', eye='#b8862a'),
                     mane=dict(kind='cape', size=0.72),
                     marks=[dict(on='rump', dir=(0.0, 1.0, -0.1), size=(0.05, 0.03, 0.06), color='#c86a5a', sink=0.4)],
                     gait=dict(kind='walk', stride=0.45, lift=0.14), attack='bite', graze='rest')
species('baboon', 'animals-primates', 'Baboon', 'Primates', BABOON_BODY,
        tags=['monkey', 'savanna', 'rocks'], packs=SURV, temper='defensive',
        stats=stats(60, 14, 4.6, 55, 18), voice=('monkey', 0.8),
        notes='Olive baboon: dog-like muzzle, shaggy shoulder cape, a kinked tail. Big fangs.')

MANDRILL_BODY = merged(BABOON_BODY, m=0.78, coat=dict(base='#4e4a34', belly='#a8a080', face='#3a3628', muzzle='#3a6fb0', muzzle_top='#c82020', chin='#e0c840',
                                                      nose='#d82020', mane='#5e5a40', eye='#b8862a', tail='#4e4a34'),
                       mane=dict(kind='cape', size=0.6), beard=dict(len=0.08, w=0.06, at=0.6), tail=dict(kind='stub', len=0.08, r=0.04),
                       marks=[dict(on='rump', dir=(0.0, 1.0, -0.1), size=(0.06, 0.03, 0.07), color='#6a5ab0', sink=0.4)])
species('mandrill', 'animals-primates', 'Mandrill', 'Primates', MANDRILL_BODY,
        tags=['monkey', 'jungle'], packs=SURV, temper='defensive',
        stats=stats(70, 16, 4.4, 55, 16), voice=('monkey', 0.8),
        notes='Dark olive mandrill with a bright red nose stripe, blue ridged cheeks and a yellow beard.')

LEMUR_BODY = merged(MONKEY, m=0.42, scale=1.4, L=1.35, D=0.45,
                    head=dict(skull=(0.13, 0.14, 0.12), muzzle=(0.16, 0.08, 0.07), taper=0.5, nose='dark', eye_r=0.03, brow=False,
                              ears=dict(kind='point', size=(0.08, 0.07), at=(0.6, 0.3, 0.7), tilt=20, back=-4)),
                    tail=dict(kind='bushy', len=1.6, r=0.05, angle=150, bend=-14, segs=5, fat=1.6),
                    coat=dict(base='#9a9894', back='#a08a7a', belly='#ecebe6', face='#ecebe6', plain_face=True, muzzle='#1a1818', nose='#0c0a0a', eye='#d8882a',
                              tail='#ecebe6', tail_tip='#141212', tail_pattern=dict(kind='stripes', color='#141212', period=0.12, width=0.45)),
                    marks=[dict(on='skull', dir=(0.45, -1.0, 0.1), size=(0.035, 0.025, 0.03), color='#1a1818', sink=0.35)],
                    graze='sentry')
species('lemur', 'animals-primates', 'Lemur', 'Primates', LEMUR_BODY,
        tags=['monkey', 'forest', 'island', 'small'], packs=SURV, temper='skittish',
        stats=stats(15, 3, 4.0, 10, 16), voice=('monkey', 1.3), pain=0.6,
        notes='Grey lemur with a white face, black eye rings and a long black-and-white ringed tail held high.')

# --------------------------------------------------------------------- Australian and unusual mammals

KANGAROO = merged(DEER, kind='hopper', L=1.1, D=0.5, W=0.72, rump=1.05, rumpD=1.15, belly=0.9,
                  neck=dict(len=0.3, angle=60, r0=0.14, r1=0.09, flat=0.8),
                  head=dict(skull=(0.09, 0.11, 0.1), muzzle=(0.15, 0.08, 0.08), mz=-0.02, drop=10, taper=0.65, pitch=55, nose='dark', jaw=0.8,
                            ears=dict(kind='point', size=(0.17, 0.08), at=(0.6, 0.35, 0.75), tilt=14, back=4)),
                  legs=dict(foot='plant', r=0.05, hind_r=1.7, front=(0.18, 0.18, 0.08), hind=(0.4, 0.42, 0.48), splay=0.3, fold=(0, 60)),
                  tail=dict(kind='thin', len=1.25, r=0.11, angle=58, bend=3, segs=4),
                  attack='stand', graze='graze')
KANGAROO_BODY = merged(KANGAROO, m=1.6, coat=dict(base='#b0704a', belly='#e8d4bc', muzzle='#8a5a3e', nose='#141010', ear='#b0704a', inner_ear='#e0c4b0',
                                                  points='#3a2418', tail='#b0704a', tail_tip='#3a2418', claw='#2a2420', eye='#140c08'))
species('kangaroo', 'animals-australian', 'Kangaroo', 'Australian and unusual mammals', KANGAROO_BODY,
        tags=['kangaroo', 'australia', 'outback', 'hopper'], packs=SURV, temper='skittish',
        stats=stats(80, 16, 5.6, 30, 20), voice=('deer', 1.0),
        notes='Red-brown kangaroo on huge hind legs with a thick tail. Hops; leans back and kicks with both feet.')

WALLABY_BODY = merged(KANGAROO, m=0.85, scale=1.15, coat=dict(base='#8a7a6a', belly='#d8ccbc', muzzle='#6e6052', nose='#141010', ear='#8a7a6a', inner_ear='#d8c4b0',
                                                              points='#2a2420', tail='#8a7a6a', tail_tip='#2a2420', claw='#2a2420', eye='#140c08'),
                      marks=[dict(on='skull', dir=(0.6, -1.0, -0.2), size=(0.012, 0.04, 0.015), color='#ece4d8', sink=0.3)])
species('wallaby', 'animals-australian', 'Wallaby', 'Australian and unusual mammals', WALLABY_BODY,
        tags=['kangaroo', 'australia', 'scrub', 'hopper'], packs=SURV, temper='skittish',
        stats=stats(40, 8, 5.2, 15, 18), voice=('deer', 1.2),
        notes='Small grey-brown wallaby with a pale cheek stripe and dark paws and tail tip.')

KOALA_BODY = merged(BEAR, m=0.4, scale=1.4, L=1.3, D=0.62, W=0.9, rump=0.95, rumpD=0.95,
                    neck=dict(len=0.12, angle=20, r0=0.22, r1=0.2, hump=0.0),
                    head=dict(skull=(0.21, 0.19, 0.19), muzzle=(0.06, 0.12, 0.12), taper=0.9, drop=20, nose='dark', nose_size=2.0, teeth=None,
                              ears=dict(kind='round', size=(0.17, 0.19), at=(0.75, 0.2, 0.6), tilt=50, back=-5, thick=0.25)),
                    legs=dict(foot='plant', claws=True, r=0.08, front=(0.45, 0.45, 0.15), hind=(0.45, 0.45, 0.2)), tail=None,
                    coat=dict(base='#8e8a86', belly='#e8e4dc', throat='#e8e4dc', muzzle='#8e8a86', nose='#141212', ear='#8e8a86', inner_ear='#f2f0ea',
                              claw='#2a2420', eye='#140c08'),
                    gait=dict(kind='amble', stride=0.35, lift=0.12), attack='bite', graze='rest')
species('koala', 'animals-australian', 'Koala', 'Australian and unusual mammals', KOALA_BODY,
        tags=['australia', 'forest', 'cute', 'small'], packs=SURV, temper='passive',
        stats=stats(25, 4, 1.8, 10, 10), voice=('bear', 1.4), pain=0.6,
        notes='Round grey koala with big fluffy white-lined ears and a large black nose.')

WOMBAT_BODY = merged(BEAR, m=0.4, scale=1.4, L=1.5, D=0.72, W=0.95, rump=1.0, rumpD=1.0,
                     neck=dict(len=0.1, angle=10, r0=0.26, r1=0.24, hump=0.0),
                     head=dict(skull=(0.2, 0.2, 0.18), muzzle=(0.1, 0.16, 0.13), taper=0.9, nose='wide', teeth=None,
                               ears=dict(kind='point', size=(0.07, 0.06), at=(0.62, 0.3, 0.75), tilt=20, back=-5)),
                     legs=dict(foot='plant', claws=True, r=0.09, front=(0.45, 0.45, 0.15), hind=(0.45, 0.45, 0.2)), tail=None,
                     coat=dict(base='#6e5a46', belly='#5e4c3a', muzzle='#5e4c3a', nose='#2a2220', claw='#2a2420', eye='#140c08'),
                     gait=dict(kind='waddle', stride=0.35, lift=0.1), attack='bite', graze='nibble')
species('wombat', 'animals-australian', 'Wombat', 'Australian and unusual mammals', WOMBAT_BODY,
        tags=['australia', 'burrow', 'small'], packs=SURV, temper='passive',
        stats=stats(35, 6, 2.6, 15, 8), voice=('pig', 1.3), pain=0.5,
        notes='Stout brown wombat, low and barrel-shaped, with a broad bare nose.')

DEVIL_BODY = merged(DOG, m=0.32, scale=1.6, L=1.4, D=0.62, W=0.85, rump=0.95, rumpD=0.9,
                    head=dict(skull=(0.18, 0.18, 0.16), muzzle=(0.12, 0.14, 0.11), taper=0.8, nose='pink', jaw=0.95,
                              ears=dict(kind='round', size=(0.1, 0.1), at=(0.65, 0.25, 0.7), tilt=20, back=-5)),
                    legs=dict(foot='plant', r=0.065), tail=dict(kind='thin', len=0.55, r=0.07, angle=30, segs=3),
                    coat=dict(base='#141212', belly='#141212', muzzle='#1e1a1a', nose='#d88a8a', ear='#141212', inner_ear='#d88a8a', mouth='#c84a4a', eye='#0c0808'),
                    band=[('chest', 0.12, 0.05, '#f2f0ea')], gait=dict(kind='amble', stride=0.4, lift=0.14), attack='bite', graze='sniff')
species('tasmanian_devil', 'animals-australian', 'Tasmanian devil', 'Australian and unusual mammals', DEVIL_BODY,
        tags=['australia', 'scavenger', 'small'], packs=['survival', 'horror'], temper='defensive',
        stats=stats(20, 8, 3.4, 60, 12), voice=('hyena', 1.4), pain=0.5,
        notes='Black devil with a white chest band, pink ears and a huge gaping bite. Screeches and snaps.')

PLATYPUS_BODY = merged(RODENT, m=0.12, scale=2.4, L=2.0, D=0.72, W=0.95, rump=1.0, rumpD=0.95, belly=0.9,
                       neck=dict(len=0.06, angle=5, r0=0.28, r1=0.25),
                       head=dict(skull=(0.2, 0.22, 0.17), muzzle=(0.4, 0.3, 0.06), mz=0.0, taper=1.0, drop=4, pitch=4, nose=None, teeth=None, jaw=0.85,
                                 eye=(0.7, 0.4), eye_r=0.02, ears=None),
                       legs=dict(foot='plant', r=0.08, front=(0.4, 0.4, 0.2), hind=(0.4, 0.4, 0.2), splay=0.55),
                       tail=dict(kind='paddle', len=0.6, r=0.09, angle=85, w=0.24, segs=1),
                       coat=dict(base='#5a4030', belly='#a88a6a', muzzle='#3a3a3c', chin='#3a3a3c', face='#5a4030', tail='#5a4030', tail_tip='#4e3828',
                                 points='#3a3a3c', eye='#0c0808'),
                       gait=dict(kind='waddle', stride=0.35, lift=0.1), attack='bite', graze='nibble')
species('platypus', 'animals-australian', 'Platypus', 'Australian and unusual mammals', PLATYPUS_BODY,
        tags=['australia', 'river', 'swimmer', 'small', 'odd'], packs=SURV, temper='passive', swims=True,
        stats=stats(8, 3, 2.0, 10, 8), voice=('rodent', 1.2), pain=0.6,
        notes='Brown platypus with a flat grey duck-like bill, webbed feet and a broad flat tail. Swims.')

ECHIDNA_BODY = merged(RODENT, m=0.18, scale=2.0, L=1.5, D=0.85, W=1.0, rump=1.0, rumpD=1.0, belly=0.9,
                      neck=dict(len=0.05, angle=0, r0=0.3, r1=0.26),
                      head=dict(skull=(0.17, 0.2, 0.16), muzzle=(0.5, 0.07, 0.07), taper=0.6, drop=15, pitch=10, nose='dark', teeth=None, eye_r=0.02, ears=None),
                      legs=dict(foot='plant', claws=True, r=0.08, front=(0.45, 0.45, 0.15), hind=(0.45, 0.45, 0.2), splay=0.5), tail=None,
                      spines=dict(n=110, len=0.34, r=0.03, back=0.8, coat=True, low=0.1, seed=4),
                      coat=dict(base='#3a2e26', belly='#3a2e26', muzzle='#2a2220', nose='#141010', extra='#3a2e26', extra2='#e8d8a8', claw='#2a2420', eye='#0c0808'),
                      gait=dict(kind='waddle', stride=0.3, lift=0.1), attack='bite', graze='sniff')
species('echidna', 'animals-australian', 'Echidna', 'Australian and unusual mammals', ECHIDNA_BODY,
        tags=['australia', 'small', 'spines', 'odd'], packs=SURV, temper='passive',
        stats=stats(12, 2, 1.4, 5, 6), voice=('rodent', 1.2), pain=0.4,
        notes='Spiny echidna: cream and black spines over dark fur, a long thin snout and big digging claws.')

# --------------------------------------------------------------------- other wildlife

TAPIR_BODY = merged(PIG, m=1.05, L=1.75, D=0.62, W=0.78, rump=1.02, rumpD=0.95, belly=1.0,
                    neck=dict(len=0.22, angle=14, r0=0.26, r1=0.2, crest=0.03, dewlap=0.0),
                    head=dict(skull=(0.13, 0.17, 0.15), muzzle=(0.22, 0.13, 0.12), taper=0.7, drop=14, pitch=30, nose=None,
                              ears=dict(kind='round', size=(0.1, 0.09), at=(0.6, 0.35, 0.8), tilt=20, back=0)),
                    legs=dict(foot='pad', r=0.06, front=(0.42, 0.44, 0.16), hind=(0.44, 0.44, 0.22), fold=(0, 0)),
                    tail=dict(kind='stub', len=0.06, r=0.04),
                    trunk=dict(len=0.2, r=0.05, segs=3, angle=30, curl=8),
                    band=[('body', 0.06, 0.26, '#e8e4dc')],
                    coat=dict(base='#1a1818', belly='#1a1818', muzzle='#1a1818', nose='#1a1818', ear='#1a1818', ear_tip='#f2f0ea', hoof='#141212', eye='#140c08'),
                    gait=dict(kind='trot', stride=0.45, lift=0.12), attack='bite', graze='graze')
species('tapir', 'animals-other', 'Tapir', 'Other wildlife', TAPIR_BODY,
        tags=['jungle', 'river', 'odd'], packs=SURV, temper='skittish', swims=True,
        stats=stats(140, 12, 3.6, 15, 10), voice=('rhino', 1.3),
        notes='Black tapir with a white saddle, a short mobile trunk and white-rimmed ears.')

OKAPI_BODY = merged(HORSE, m=1.85, L=1.3, D=0.46, rump=0.92, rumpD=0.86,
                    neck=dict(len=0.62, angle=50, r0=0.17, r1=0.09, crest=0.0),
                    head=dict(skull=(0.09, 0.11, 0.1), muzzle=(0.3, 0.09, 0.1), pitch=66, nose='dark',
                              ears=dict(kind='point', size=(0.18, 0.11), at=(0.6, 0.35, 0.75), tilt=40, back=-5)),
                    legs=dict(foot='cloven', r=0.045, front=(0.38, 0.44, 0.3), hind=(0.42, 0.44, 0.38)),
                    tail=dict(kind='tuft', len=0.45, r=0.02),
                    horns=dict(kind='ossicone', size=0.6, at=(0.5, 0.3, 0.85)),
                    coat=dict(base='#3a2018', belly='#3a2018', face='#e8dcc8', cheek='#e8dcc8', muzzle='#3a2018', plain_face=True, nose='#141010', ear='#3a2018',
                              legs='#efe6d6', legs_low='#efe6d6', hoof='#2a2018', horn='#3a2018', tail_tip='#141010', eye='#140c08',
                              rump_pattern=dict(kind='stripes', color='#efe6d6', period=0.08, width=0.4, axis={'Y': 'Z'}),
                              leg_pattern=dict(kind='stripes', color='#3a2018', period=0.08, width=0.45)),
                    gait=dict(kind='trot', stride=0.55, lift=0.14), attack='rear', rear_up=0.5, graze='browse')
species('okapi', 'animals-other', 'Okapi', 'Other wildlife', OKAPI_BODY,
        tags=['jungle', 'odd', 'giraffe'], packs=SURV, temper='skittish',
        stats=stats(130, 12, 4.4, 10, 18), voice=('horse', 1.1),
        notes='Dark chocolate okapi with a pale face and zebra-striped legs and haunches, small horn knobs.')

CAPYBARA_BODY = merged(RODENT, m=0.6, scale=1.25, L=1.75, D=0.75, W=0.85, rump=1.04, rumpD=1.0, belly=0.95,
                       neck=dict(len=0.14, angle=20, r0=0.28, r1=0.24),
                       head=dict(skull=(0.17, 0.22, 0.2), muzzle=(0.3, 0.2, 0.2), mz=-0.02, taper=0.95, drop=10, pitch=20, nose='dark', eye=(0.8, 0.6), eye_r=0.025,
                                 ears=dict(kind='round', size=(0.07, 0.08), at=(0.62, 0.45, 0.75), tilt=20, back=-5)),
                       legs=dict(foot='paw', r=0.07, front=(0.45, 0.45, 0.2), hind=(0.45, 0.45, 0.3)), tail=None,
                       coat=dict(base='#8a6440', belly='#9a7450', muzzle='#7a5636', nose='#2a1e18', eye='#140c08'),
                       gait=dict(kind='trot', stride=0.45, lift=0.12), attack='bite', graze='graze')
species('capybara', 'animals-other', 'Capybara', 'Other wildlife', CAPYBARA_BODY,
        tags=['rodent', 'river', 'swimmer', 'calm'], packs=SURV, temper='passive', swims=True,
        stats=stats(45, 5, 2.8, 5, 10), voice=('rodent', 0.7), pain=0.5,
        notes='Huge calm brown rodent with a blunt square head and no tail. Swims and grazes.')

ANTEATER_BODY = merged(DOG, m=1.05, L=1.55, D=0.5, W=0.66, rump=0.97, rumpD=0.85, belly=0.85,
                       neck=dict(len=0.28, angle=14, r0=0.2, r1=0.1),
                       head=dict(skull=(0.07, 0.11, 0.08), muzzle=(0.55, 0.06, 0.06), mz=-0.01, taper=0.6, drop=12, pitch=14, nose='dark', teeth=None, jaw=0.3,
                                 eye=(0.7, 0.3), eye_r=0.012, ears=dict(kind='round', size=(0.04, 0.045), at=(0.6, 0.4, 0.7), tilt=30, back=-5)),
                       legs=dict(foot='plant', claws=True, r=0.07, front=(0.45, 0.45, 0.15), hind=(0.45, 0.45, 0.25)),
                       tail=dict(kind='bushy', len=0.95, r=0.05, angle=40, bend=0, segs=3, fat=4.0),
                       coat=dict(base='#6a625a', belly='#5a524a', muzzle='#6a625a', nose='#141010', legs='#c8c0b4', claw='#2a2420', tail='#4a423a', eye='#0c0808'),
                       marks=[dict(on='chest', dir=(1.0, -0.3, 0.3), size=(0.03, 0.2, 0.12), rot=(-30, 0, 0), color='#141212', sink=0.3)],
                       gait=dict(kind='walk', stride=0.45, lift=0.12), attack='rear', rear_up=0.6, graze='sniff')
species('anteater', 'animals-other', 'Anteater', 'Other wildlife', ANTEATER_BODY,
        tags=['jungle', 'grassland', 'odd'], packs=SURV, temper='passive',
        stats=stats(80, 14, 2.4, 15, 8), voice=('rodent', 0.6),
        notes='Giant anteater: a long tube of a snout, a black diagonal shoulder stripe, pale legs and a huge brush tail. Rears and slashes with its claws.')

PANGOLIN_BODY = merged(RODENT, m=0.32, scale=1.5, L=1.8, D=0.8, W=0.85, rump=1.08, rumpD=1.05,
                       neck=dict(len=0.1, angle=10, r0=0.26, r1=0.2),
                       head=dict(skull=(0.14, 0.18, 0.13), muzzle=(0.24, 0.09, 0.08), taper=0.6, drop=12, nose='dark', teeth=None, eye_r=0.02, ears=None),
                       legs=dict(foot='plant', claws=True, r=0.07, front=(0.45, 0.45, 0.15), hind=(0.45, 0.45, 0.25)),
                       tail=dict(kind='thin', len=1.1, r=0.16, angle=70, bend=-6, segs=4),
                       shell=dict(bands=14),
                       coat=dict(base='#7a5a3c', belly='#c8a888', muzzle='#c8a888', nose='#3a2a20', extra='#8a6a48', extra2='#6e5236', tail='#7a5a3c',
                                 tail_pattern=dict(kind='stripes', color='#5e4630', period=0.07, width=0.35), claw='#2a2420', eye='#0c0808',
                                 pattern=dict(kind='net', color='#4e3826', scale=12.0, width=0.06)),
                       gait=dict(kind='waddle', stride=0.3, lift=0.1), attack='bite', graze='sniff')
species('pangolin', 'animals-other', 'Pangolin', 'Other wildlife', PANGOLIN_BODY,
        tags=['jungle', 'savanna', 'armoured', 'odd'], packs=SURV, temper='passive',
        stats=stats(30, 2, 1.6, 5, 6), voice=('rodent', 1.0), pain=0.3,
        notes='Pangolin covered in overlapping brown scales, with a small pointed head and a long armoured tail.')

HYRAX_BODY = merged(RODENT, m=0.24, scale=1.8, L=1.6, D=0.8, W=0.9, rump=1.05, rumpD=1.0,
                    head=dict(skull=(0.22, 0.24, 0.21), muzzle=(0.14, 0.17, 0.14), taper=0.7, nose='dark', eye_r=0.035, teeth=None,
                              ears=dict(kind='round', size=(0.08, 0.09), at=(0.62, 0.35, 0.7), tilt=30, back=-5)),
                    legs=dict(foot='pad', r=0.07), tail=None,
                    coat=dict(base='#7a6450', belly='#a89078', muzzle='#6a5442', nose='#2a1e18', eye='#0c0808'),
                    graze='nibble')
species('hyrax', 'animals-other', 'Hyrax', 'Other wildlife', HYRAX_BODY,
        tags=['rocks', 'savanna', 'small'], packs=SURV, temper='skittish',
        stats=stats(6, 1, 3.6, 5, 12), voice=('rodent', 1.2), pain=0.8,
        notes='Small brown rock hyrax: rounded, tailless, short ears and padded feet.')

AARDVARK_BODY = merged(PIG, m=0.7, scale=1.2, L=1.6, D=0.58, W=0.72, rump=1.08, rumpD=1.0,
                       neck=dict(len=0.18, angle=14, r0=0.24, r1=0.16, dewlap=0.0),
                       head=dict(skull=(0.1, 0.13, 0.11), muzzle=(0.4, 0.09, 0.08), taper=0.7, drop=16, pitch=24, nose='disc', teeth=None,
                                 ears=dict(kind='long', size=(0.28, 0.1), at=(0.55, 0.35, 0.8), tilt=10, back=12, thick=0.2)),
                       legs=dict(foot='plant', claws=True, r=0.06, front=(0.44, 0.44, 0.15), hind=(0.44, 0.44, 0.28)),
                       tail=dict(kind='thin', len=0.7, r=0.11, angle=50, bend=-4, segs=3),
                       coat=dict(base='#a08a7a', belly='#a08a7a', muzzle='#b8a090', nose='#c89890', ear='#a08a7a', inner_ear='#c8a898', claw='#3a2e24', eye='#0c0808'),
                       gait=dict(kind='trot', stride=0.4, lift=0.12), attack='bite', graze='root')
species('aardvark', 'animals-other', 'Aardvark', 'Other wildlife', AARDVARK_BODY,
        tags=['savanna', 'burrow', 'odd'], packs=SURV, temper='skittish',
        stats=stats(50, 6, 3.2, 10, 8), voice=('pig', 1.2),
        notes='Pinkish-grey aardvark: arched back, long tube snout, tall rabbit-like ears and a thick tail.')

# --------------------------------------------------------------------- marine mammals
# profile: (place along the body from snout 0 to tail 1, radius / length, centre height / length).
# Whales are drawn smaller than life (real_len) so they fit in a map; the notes say so.

def whale(profile, cuts, **B):
    return dict(len=2.4, profile=profile, cuts=cuts, **B)


SPERM_BODY = dict(kind='marine', real_len=11.0, attack='ram',
                  marine=whale([(0.0, 0.075, 0.0), (0.03, 0.095, 0.0), (0.2, 0.1, 0.0), (0.32, 0.097, -0.004), (0.5, 0.08, 0.0), (0.7, 0.05, 0.005),
                                (0.86, 0.026, 0.005), (1.0, 0.014, 0.005)], (0.32, 0.62, 0.82),
                               dorsal=(0.62, 0.02, 0.07, 0.01), flipper=(0.35, 0.07, 0.035), fluke=0.24, eye_t=0.3, eye_z=-0.15,
                               mouth_t=(0.04, 0.28), mouth_z=0.75, beat=0.8),
                  coat=dict(base='#4e4c50', belly='#5e5c60', head='#4e4c50', tail='#4a484c', points='#46444a', mouth='#d8d4cc', eye='#0c0a0a',
                            pattern=dict(kind='blotch', color='#5a585c', scale=5.0, level=0.62)))
species('whale', 'animals-marine', 'Whale', 'Marine mammals', SPERM_BODY,
        tags=['whale', 'ocean', 'giant'], packs=SURV, temper='passive', moves='swim',
        stats=stats(1400, 50, 2.6, 30, 18), voice=('whale', 0.7), radius=1.1, pain=0.1,
        notes='Dark grey whale with a huge square head and a narrow lower jaw (a sperm-whale type). Drawn about two thirds of real size so it fits a map. Rams.')

BLUE_BODY = dict(kind='marine', real_len=16.0, attack='ram',
                 marine=whale([(0.0, 0.016, -0.006), (0.04, 0.04, 0.0), (0.12, 0.056, 0.0), (0.3, 0.062, 0.0), (0.55, 0.05, 0.0), (0.75, 0.028, 0.0),
                               (0.9, 0.014, 0.0), (1.0, 0.01, 0.0)], (0.18, 0.62, 0.82),
                              dorsal=(0.78, 0.012, 0.025, 0.01), flipper=(0.24, 0.1, 0.03), fluke=0.17, eye_t=0.15, eye_z=-0.1, mouth_t=(0.0, 0.15), mouth_z=0.45,
                              wide=1.1, beat=0.6),
                 coat=dict(base='#5e7084', belly='#7a8a98', head='#5e7084', tail='#56687a', points='#6a7c8e', mouth='#2a3440', eye='#0c0a0a',
                           pattern=dict(kind='spots', color='#8496a6', scale=26.0, size=0.18)))
species('blue_whale', 'animals-marine', 'Blue whale', 'Marine mammals', BLUE_BODY,
        tags=['whale', 'ocean', 'giant'], packs=SURV, temper='passive', moves='swim',
        stats=stats(2200, 40, 2.4, 10, 18), voice=('whale', 0.6), radius=1.1, pain=0.05,
        notes='Huge slender blue-grey whale, mottled pale, with a tiny dorsal fin. Drawn about two thirds of real size.')

HUMP_BODY = dict(kind='marine', real_len=11.0, attack='slap',
                 marine=whale([(0.0, 0.03, -0.01), (0.05, 0.06, 0.0), (0.15, 0.085, 0.0), (0.35, 0.095, 0.0), (0.55, 0.075, 0.0), (0.75, 0.035, 0.0),
                               (0.9, 0.018, 0.0), (1.0, 0.013, 0.0)], (0.2, 0.62, 0.82),
                              dorsal=(0.66, 0.02, 0.05, 0.01), flipper=(0.27, 0.3, 0.07), fin_back=40, fin_out=50, fluke=0.27, eye_t=0.17, eye_z=-0.15,
                              mouth_t=(0.0, 0.17), mouth_z=0.4, beat=0.8),
                 coat=dict(base='#26282c', belly='#d8d8d4', head='#26282c', tail='#26282c', points='#e8e8e4', mouth='#16181a', eye='#0c0a0a'),
                 belly_at=0.32)
species('humpback', 'animals-marine', 'Humpback whale', 'Marine mammals', HUMP_BODY,
        tags=['whale', 'ocean', 'giant'], packs=SURV, temper='passive', moves='swim',
        stats=stats(1600, 45, 2.6, 15, 18), voice=('whale', 1.0), radius=1.1, pain=0.1,
        notes='Black humpback with a white belly and very long white flippers. Slaps with its tail. Drawn about four fifths of real size.')

ORCA_BODY = dict(kind='marine', real_len=7.0, attack='bite',
                 marine=whale([(0.0, 0.03, -0.006), (0.04, 0.06, 0.0), (0.15, 0.085, 0.0), (0.35, 0.095, 0.0), (0.55, 0.08, 0.0), (0.75, 0.04, 0.0),
                               (0.9, 0.02, 0.0), (1.0, 0.015, 0.0)], (0.2, 0.62, 0.82),
                              dorsal=(0.44, 0.2, 0.1, 0.01), fin_thick=0.1, flipper=(0.25, 0.13, 0.07), fluke=0.24, eye_t=0.12, eye_z=0.05,
                              mouth_t=(0.0, 0.16), mouth_z=0.35, beat=1.0),
                 coat=dict(base='#121214', belly='#ecece8', head='#121214', tail='#121214', points='#121214', extra='#121214', mouth='#ecece8', eye='#0c0a0a',
                           teeth='#ecece8'),
                 belly_at=0.3,
                 marks=[dict(on='head', t=0.16, angle=25, size=(0.012, 0.055, 0.022), rot=(0, 0, 0), color='#ecece8'),
                        dict(on='body', t=0.54, angle=80, size=(0.03, 0.07, 0.02), rot=(0, 0, 0), color='#7a7a7e')])
species('orca', 'animals-marine', 'Orca', 'Marine mammals', ORCA_BODY,
        tags=['whale', 'dolphin', 'ocean', 'predator'], packs=SURV, temper='defensive', moves='swim',
        stats=stats(700, 45, 4.4, 60, 22), voice=('dolphin', 0.75), radius=0.9, pain=0.15,
        notes='Black and white killer whale with a tall dorsal fin, white eye patch and grey saddle. Lunges and bites.')

DOLPHIN_BODY = dict(kind='marine', real_len=2.5, attack='bite',
                    marine=whale([(0.0, 0.012, -0.005), (0.06, 0.022, -0.004), (0.1, 0.06, 0.0), (0.18, 0.085, 0.004), (0.35, 0.095, 0.0), (0.55, 0.075, 0.0),
                                  (0.75, 0.035, 0.0), (0.9, 0.016, 0.0), (1.0, 0.012, 0.0)], (0.2, 0.62, 0.82),
                                 dorsal=(0.45, 0.12, 0.1, 0.05), flipper=(0.25, 0.12, 0.05), fluke=0.25, eye_t=0.12, eye_z=0.05, mouth_t=(0.0, 0.09), mouth_z=0.3,
                                 beat=1.2),
                    coat=dict(base='#7a8088', back='#4e5660', belly='#e0e2e4', head='#7a8088', tail='#5e666e', points='#5e666e', extra='#4e5660', mouth='#3a3e44',
                              eye='#0c0a0a'),
                    belly_at=0.32)
species('dolphin', 'animals-marine', 'Dolphin', 'Marine mammals', DOLPHIN_BODY,
        tags=['dolphin', 'ocean', 'friendly'], packs=SURV, temper='friendly', moves='swim',
        stats=stats(120, 12, 6.0, 20, 22), voice=('dolphin', 1.0), radius=0.4,
        notes='Grey bottlenose-type dolphin with a short beak, curved dorsal fin and pale belly. Friendly.')

PORPOISE_BODY = dict(kind='marine', real_len=1.7, attack='bite',
                     marine=whale([(0.0, 0.03, -0.005), (0.05, 0.075, 0.0), (0.2, 0.11, 0.0), (0.4, 0.11, 0.0), (0.6, 0.085, 0.0), (0.8, 0.035, 0.0),
                                   (1.0, 0.014, 0.0)], (0.2, 0.62, 0.82),
                                  dorsal=(0.48, 0.08, 0.11, 0.0), flipper=(0.25, 0.1, 0.05), fluke=0.24, eye_t=0.1, eye_z=0.0, mouth_t=(0.0, 0.08), mouth_z=0.3,
                                  beat=1.3),
                     coat=dict(base='#3e4246', belly='#e0e2e4', head='#3e4246', tail='#3e4246', points='#3e4246', extra='#3e4246', mouth='#2a2c30', eye='#0c0a0a'),
                     belly_at=0.3)
species('porpoise', 'animals-marine', 'Porpoise', 'Marine mammals', PORPOISE_BODY,
        tags=['dolphin', 'ocean', 'small'], packs=SURV, temper='skittish', moves='swim',
        stats=stats(60, 6, 5.4, 5, 18), voice=('dolphin', 1.1), radius=0.3,
        notes='Small dark porpoise with a blunt head, a low triangular dorsal fin and a white belly.')

MANATEE_BODY = dict(kind='marine', real_len=3.2, attack='slap',
                    marine=whale([(0.0, 0.07, -0.02), (0.06, 0.1, -0.01), (0.15, 0.12, 0.0), (0.4, 0.16, 0.0), (0.65, 0.14, 0.0), (0.85, 0.08, 0.0),
                                  (1.0, 0.04, 0.0)], (0.15, 0.6, 0.82),
                                 paddle=True, flipper=(0.2, 0.14, 0.07), fin_back=25, fin_out=45, fluke=0.32, eye_t=0.08, eye_z=0.2, mouth_t=(0.0, 0.05), mouth_z=0.6,
                                 beat=0.6),
                    coat=dict(base='#7a7468', belly='#8a847a', head='#7a7468', tail='#726c60', points='#6a6458', mouth='#4a443c', eye='#0c0a0a',
                              pattern=dict(kind='blotch', color='#6e685e', scale=4.0, level=0.6)))
species('manatee', 'animals-marine', 'Manatee', 'Marine mammals', MANATEE_BODY,
        tags=['sea-cow', 'river', 'coast', 'calm'], packs=SURV, temper='passive', moves='swim',
        stats=stats(300, 8, 1.6, 5, 10), voice=('seal', 0.8), radius=0.6, pain=0.2,
        notes='Grey-brown manatee: a round bulky body, a blunt whiskered face, small flippers and a round paddle tail.')

DUGONG_BODY = dict(kind='marine', real_len=2.8, attack='slap',
                   marine=whale([(0.0, 0.05, -0.03), (0.06, 0.08, -0.01), (0.15, 0.1, 0.0), (0.4, 0.13, 0.0), (0.65, 0.11, 0.0), (0.85, 0.05, 0.0),
                                 (1.0, 0.025, 0.0)], (0.15, 0.6, 0.82),
                                flipper=(0.2, 0.13, 0.06), fin_back=25, fin_out=45, fluke=0.27, eye_t=0.08, eye_z=0.25, mouth_t=(0.0, 0.05), mouth_z=0.7, beat=0.7),
                   coat=dict(base='#8a7e70', belly='#a09484', head='#8a7e70', tail='#827668', points='#7a6e60', mouth='#4a443c', eye='#0c0a0a'))
species('dugong', 'animals-marine', 'Dugong', 'Marine mammals', DUGONG_BODY,
        tags=['sea-cow', 'coast', 'calm'], packs=SURV, temper='passive', moves='swim',
        stats=stats(250, 8, 1.8, 5, 10), voice=('seal', 0.85), radius=0.55, pain=0.2,
        notes='Sandy-grey dugong with a down-turned snout and a whale-like forked tail.')

SEAL_BODY = dict(kind='pinniped', real_len=1.7, attack='bite',
                 pinniped=dict(len=2.0, girth=0.14, neck=0.1, neck_angle=30, head=0.55, muzzle=0.75, fore=0.18, fore_angle=40, stroke='hind', bite=36),
                 coat=dict(base='#8a8a86', belly='#b8b6ae', neck='#8a8a86', head='#8a8a86', muzzle='#9a9a94', chin='#b8b6ae', nose='#1a1818', points='#6e6e6a',
                           eye='#0c0a0a', pattern=dict(kind='spots', color='#4a4a48', scale=12.0, size=0.2)))
species('seal', 'animals-marine', 'Seal', 'Marine mammals', SEAL_BODY,
        tags=['seal', 'coast', 'ocean', 'ice'], packs=SURV, temper='skittish', swims=True,
        stats=stats(60, 8, 1.8, 10, 12), voice=('seal', 1.0), pain=0.5,
        notes='Grey spotted seal with a round head and no ear flaps. Humps along on land; swims.')

SEALION_BODY = dict(kind='pinniped', real_len=2.2, attack='bite',
                    pinniped=dict(len=2.0, girth=0.115, neck=0.22, neck_angle=55, head=0.45, muzzle=1.05, fore=0.3, fore_angle=20, ears=True, prop=1.0,
                                  stroke='fore', bite=40),
                    coat=dict(base='#6a4a30', belly='#7a5a3e', neck='#6a4a30', head='#7a5a3e', muzzle='#8a6a4c', chin='#8a6a4c', nose='#1a1210', points='#3e2c1e',
                              eye='#0c0a0a'))
species('sea_lion', 'animals-marine', 'Sea lion', 'Marine mammals', SEALION_BODY,
        tags=['seal', 'coast', 'ocean'], packs=SURV, temper='defensive', swims=True,
        stats=stats(110, 14, 2.6, 40, 14), voice=('seal', 0.95), pain=0.4,
        notes='Brown sea lion propped up on its long front flippers, with small ear flaps. Barks and lunges.')

WALRUS_BODY = dict(kind='pinniped', real_len=3.1, attack='bite',
                   pinniped=dict(len=2.0, girth=0.17, wide=1.1, neck=0.08, neck_angle=28, head=0.55, muzzle=0.65, fore=0.2, fore_angle=30, whisker_pad=True,
                                 prop=0.4, stroke='fore', bite=20, strike_head=25),
                   head=dict(muzzle=(0.2, 0.2, 0.15)), tusks=dict(kind='walrus', size=1.25),
                   coat=dict(base='#9a6a52', belly='#a87a62', neck='#9a6a52', head='#9a6a52', muzzle='#b8907a', chin='#b8907a', nose='#5a3a2a', points='#7a5040',
                             teeth='#efe6cc', eye='#0c0a0a', pattern=dict(kind='blotch', color='#b88070', scale=4.0, level=0.62)))
species('walrus', 'animals-marine', 'Walrus', 'Marine mammals', WALRUS_BODY,
        tags=['seal', 'arctic', 'ice', 'tusks'], packs=SURV, temper='defensive', swims=True,
        stats=stats(400, 30, 1.8, 45, 10), voice=('seal', 0.7), radius=0.6, pain=0.2,
        notes='Huge pinkish-brown walrus with long ivory tusks and a bristly whisker pad. Hooks down with its tusks.')

# --------------------------------------------------------------------- animal threats: hostile animals that differ in look, size and behaviour

THREATS = ['horror', 'survival']

RABIDWOLF_BODY = merged(WOLF_BODY, m=1.0, belly=0.62, coat=dict(base='#5e5850', back='#2e2c28', belly='#8a8478', muzzle='#7a7468', eye='#c8301c', eye_glow='#a01808',
                                                                eye_glow_strength=1.5, mouth='#8a2020'),
                        foam=True, lumps=dict(colors=['#8a3a30', '#6a4a40'], n=10, size=(0.05, 0.09)), idle={'jaw': (14, 0, 0), 'head': (-6, 0, 0)},
                        tail=dict(angle=10, fat=1.6))
species('rabid_wolf', 'animals-threats', 'Rabid wolf', 'Animal threats', RABIDWOLF_BODY,
        tags=['dog', 'wolf', 'rabid', 'predator'], packs=THREATS, temper='hostile',
        stats=stats(80, 16, 5.4, 95, 22), voice=('wolf', 0.9), attacks=dict(leap=True), pain=0.3,
        notes='Dark, mangy wolf with sores, red eyes and a frothing open mouth. Attacks on sight and leaps.')

FERALDOG_BODY = merged(DOG, m=0.7, belly=0.62, coat=dict(base='#6e5e4c', belly='#8a7a66', muzzle='#4a3e32', nose='#100c0a', eye='#b8862a', tail='#5e4e3e',
                                                         pattern=dict(kind='blotch', color='#3e3428', scale=3.0, level=0.55)),
                       head=dict(ears=dict(kind='floppy', size=(0.1, 0.09), at=(0.6, 0.25, 0.72), tilt=-5, back=-30)),
                       lumps=dict(colors=['#8a4a40'], n=6, size=(0.04, 0.07)), idle={'jaw': (10, 0, 0)}, tail=dict(angle=8, fat=1.4))
species('feral_dog', 'animals-threats', 'Feral dog', 'Animal threats', FERALDOG_BODY,
        tags=['dog', 'feral', 'pack', 'town'], packs=['horror', 'survival', 'urban'], temper='hostile',
        stats=stats(45, 10, 5.0, 85, 18), voice=('dog', 0.9), pain=0.4,
        notes='Thin scruffy brown mongrel with patchy fur and sores. Runs in packs and attacks.')

MANEATER_BODY = merged(GRIZZLY_BODY, m=1.55, L=1.65, coat=dict(base='#3e2a1a', back='#6e5a42', neck='#4e3a26', belly='#2e2014', muzzle='#5e4a36', eye='#8a1a10',
                                                               legs='#2a1c12'),
                       lumps=dict(colors=['#7a2a22', '#a84a3a'], n=8, size=(0.03, 0.06)), idle={'jaw': (10, 0, 0)})
species('maneater_bear', 'animals-threats', 'Man-eater bear', 'Animal threats', MANEATER_BODY,
        tags=['bear', 'monster', 'forest', 'predator'], packs=THREATS, temper='hostile',
        stats=stats(420, 42, 4.2, 95, 20), voice=('bear', 0.8), radius=0.6, pain=0.15,
        notes='A huge dark scarred grizzly with raw wounds. Hunts people; rears and mauls.')

RAZORBACK_BODY = merged(WILDBOAR_BODY, m=1.2, L=1.5, coat=dict(base='#5a3426', back='#2a1a14', mane='#140e0c', eye='#c8301c', eye_glow='#a01808', eye_glow_strength=1.0),
                        ridge=dict(h=0.16, n=13), tusks=dict(kind='boar', size=1.7), lumps=dict(colors=['#7a3a2a'], n=5, size=(0.04, 0.06)))
species('razorback', 'animals-threats', 'Razorback', 'Animal threats', RAZORBACK_BODY,
        tags=['pig', 'boar', 'tusks', 'charger', 'monster'], packs=THREATS, temper='hostile',
        stats=stats(180, 26, 5.2, 90, 14), voice=('pig', 0.75), pain=0.2,
        notes='Huge rust-brown boar with a tall black bristle crest, long tusks and red eyes. Charges on sight.')

VAMPBAT_BODY = merged(BAT_BODY, real_w=0.35, scale=2.6, bat=dict(body=0.3, span=1.2, ears=1.4),
                      coat=dict(base='#3a3436', belly='#4e4648', muzzle='#c89890', nose='#c88a84', ear='#2e2a2c', membrane='#1e1a1c', eye='#c8301c', teeth='#f2ece0'))
species('vampire_bat', 'animals-threats', 'Vampire bat', 'Animal threats', VAMPBAT_BODY,
        tags=['bat', 'cave', 'night', 'flying', 'bloodsucker'], packs=THREATS, temper='hostile', moves='fly', fly_height=2.5,
        stats=stats(8, 4, 5.0, 90, 14), voice=('bat', 1.0), pain=0.6, radius=0.15,
        notes='Dark grey bat with a pink snout, big fangs and red eyes. Swoops at the player and bites.')

GIANTBAT_BODY = merged(BAT_BODY, real_w=1.6, scale=1.3, bat=dict(body=0.3, span=1.25, ears=0.9),
                       coat=dict(base='#2e2420', belly='#5a3a26', muzzle='#3a2a20', nose='#1e1612', ear='#2a201c', membrane='#1a1412', eye='#d8a030', eye_glow='#c87818',
                                 eye_glow_strength=1.5, teeth='#f2ece0'))
species('giant_bat', 'animals-threats', 'Giant bat', 'Animal threats', GIANTBAT_BODY,
        tags=['bat', 'cave', 'night', 'flying', 'giant'], packs=THREATS, temper='hostile', moves='fly', fly_height=3,
        stats=stats(50, 14, 4.4, 85, 16), voice=('bat', 0.7), pain=0.4, radius=0.45,
        notes='A bat with a wingspan wider than a man is tall: dark leathery wings, a rust-brown chest and glowing amber eyes.')

PLAGUERAT_BODY = merged(RAT_BODY, scale=2.8, coat=dict(base='#3a342e', belly='#6e6458', muzzle='#4a4038', eye='#c8301c', tail='#a88a84'),
                        lumps=dict(colors=['#8a5a4a', '#a8887a'], n=8, size=(0.08, 0.12)), idle={'jaw': (14, 0, 0)})
species('plague_rat', 'animals-threats', 'Plague rat', 'Animal threats', PLAGUERAT_BODY,
        tags=['rodent', 'vermin', 'sewer', 'disease'], packs=THREATS + ['urban'], temper='hostile',
        stats=stats(6, 3, 4.2, 90, 10), voice=('rodent', 1.0), pain=0.6,
        notes='Dark sewer rat covered in sores, with red eyes and bared teeth. Swarms and bites.')

GIANTRAT_BODY = merged(RAT_BODY, m=0.5, scale=1.0, coat=dict(base='#4a4038', belly='#7a6e62', muzzle='#5a5046', eye='#c8301c', eye_glow='#a01808',
                                                             eye_glow_strength=1.0, tail='#b89a92'),
                       lumps=dict(colors=['#7a4a3a'], n=6, size=(0.05, 0.09)), idle={'jaw': (16, 0, 0)}, attack='pounce')
species('giant_rat', 'animals-threats', 'Giant rat', 'Animal threats', GIANTRAT_BODY,
        tags=['rodent', 'giant', 'sewer', 'monster'], packs=THREATS + ['urban'], temper='hostile',
        stats=stats(45, 12, 4.4, 90, 12), voice=('rodent', 0.7), pain=0.4,
        notes='A rat the size of a big dog: scabby brown fur, yellowed teeth, a bald scaly tail. Lunges.')

MUTSTAG_BODY = merged(DEER_BODY, m=2.1, coat=dict(base='#5a4434', belly='#8a7a66', muzzle='#3a2c22', eye='#80ff40', eye_glow='#60e020', eye_glow_strength=3.0,
                                                  horn='#c8bca4', horn_tip='#efe6d2'),
                      antlers=dict(kind='elk', size=0.9), lumps=dict(colors=['#8a3a3a', '#6a8a3a', '#a8a07a'], n=14, size=(0.06, 0.12)), belly=0.62,
                      attack='gore')
species('mutant_stag', 'animals-threats', 'Mutated stag', 'Animal threats', MUTSTAG_BODY,
        tags=['deer', 'mutant', 'radiation', 'antlers', 'monster'], packs=THREATS + ['scifi'], temper='hostile',
        stats=stats(160, 24, 5.4, 90, 20), voice=('mutant', 0.9), pain=0.3,
        notes='A starved stag with oversized antlers, festering growths and glowing green eyes. Charges and gores.')

PROWLER_BODY = merged(CAT, m=1.0, L=1.75, D=0.42, W=0.7, belly=0.6,
                      head=dict(skull=(0.15, 0.17, 0.12), muzzle=(0.2, 0.15, 0.1), taper=0.6, eye=(0.55, 0.3), eye_r=0.03, ears=None, jaw=1.0),
                      tail=dict(kind='thin', len=1.4, r=0.05, angle=60, bend=-12, segs=5),
                      legs=dict(r=0.06, claws=True), ridge=dict(h=0.08, n=12, spikes=True),
                      coat=dict(base='#5a4a6e', belly='#8a7a96', back='#3a2e4a', muzzle='#6a5a7e', nose='#2a1e34', eye='#e0ff60', eye_glow='#c0ff20',
                                eye_glow_strength=4.0, horn='#d8d0c0', mouth='#8a2a5a', teeth='#e8e4c8', claw='#d8d0c0',
                                pattern=dict(kind='spots', color='#3a2e4a', scale=10.0, size=0.25)),
                      idle={'jaw': (12, 0, 0)}, gait=dict(kind='gallop', stride=0.8, lift=0.22, flex=1.4))
species('alien_prowler', 'animals-threats', 'Alien prowler', 'Animal threats', PROWLER_BODY,
        tags=['alien', 'predator', 'monster', 'scifi'], packs=['scifi', 'horror'], temper='hostile',
        stats=stats(130, 22, 5.6, 95, 22), voice=('xeno', 1.0), attacks=dict(leap=True), pain=0.3,
        notes='A hairless purple-grey predator from another world: earless head, glowing green eyes, a spiked spine and a whip tail. Leaps.')

SWAMP_BODY = merged(BEAR, m=1.45, coat=dict(base='#3e4a2a', back='#5a6a32', belly='#2e3420', muzzle='#2e3420', nose='#141a10', claw='#d8ccb4', eye='#f0e040',
                                           eye_glow='#e0c020', eye_glow_strength=3.0, mane='#4a5a2a', mane_top='#7a8a3a',
                                           pattern=dict(kind='blotch', color='#2a3220', scale=4.0, level=0.55)),
                    shaggy=dict(size=1.1, legs=True), lumps=dict(colors=['#6a7a3a', '#3a4a26', '#8a7a4a'], n=18, size=(0.06, 0.13)),
                    idle={'jaw': (12, 0, 0)})
species('swamp_beast', 'animals-threats', 'Swamp beast', 'Animal threats', SWAMP_BODY,
        tags=['swamp', 'monster', 'moss'], packs=['horror', 'fantasy', 'survival'], temper='hostile', swims=True,
        stats=stats(300, 32, 3.4, 90, 14), voice=('ogre', 1.1), radius=0.6, pain=0.2,
        notes='A hulking bear-shaped thing grown over with moss and weed, with glowing yellow eyes. Rises from bog water and mauls.')

CAVESTALKER_BODY = merged(CAT, m=0.95, L=1.65, D=0.42, W=0.72, belly=0.58,
                          head=dict(eye_r=0.016, ears=dict(kind='round', size=(0.12, 0.12), at=(0.62, 0.2, 0.72), tilt=18, back=-8)),
                          legs=dict(r=0.065, claws=True), tail=dict(kind='thin', len=1.1, r=0.035),
                          coat=dict(base='#d8c4bc', belly='#e8d8d0', back='#c0aaa2', muzzle='#e0c8c0', nose='#c08a8a', eye='#efece6', inner_ear='#c89a9a',
                                    claw='#3a2e2a', mouth='#7a2a2a'),
                          idle={'jaw': (8, 0, 0)}, gait=dict(kind='gallop', stride=0.7, lift=0.2))
species('cave_stalker', 'animals-threats', 'Cave stalker', 'Animal threats', CAVESTALKER_BODY,
        tags=['cat', 'cave', 'blind', 'predator', 'monster'], packs=['horror', 'fantasy', 'survival'], temper='hostile',
        stats=stats(120, 22, 5.0, 90, 12), voice=('big-cat', 1.1), attacks=dict(leap=True), pain=0.3,
        notes='A pale, nearly hairless cave cat with milky blind eyes, huge ears and long dark claws. Hunts by sound and pounces.')

FERALCAT_BODY = merged(CAT, m=0.3, scale=1.7, L=1.5, D=0.44, W=0.7,
                       head=dict(skull=(0.15, 0.15, 0.14), muzzle=(0.07, 0.11, 0.08), ears=dict(kind='point', size=(0.11, 0.1), at=(0.6, 0.2, 0.72), tilt=14, back=-6)),
                       coat=dict(base='#8a7a62', belly='#b8a88e', muzzle='#c8b8a0', nose='#c88a84', eye='#c8c23a', tail='#7a6a52',
                                 pattern=dict(kind='stripes', color='#2e2620', period=0.14, width=0.32, distort=3.0)),
                       tail=dict(len=0.9, r=0.04), idle={'jaw': (8, 0, 0)}, gait=dict(kind='gallop', stride=0.6, lift=0.2))
species('feral_cat', 'animals-threats', 'Feral cat', 'Animal threats', FERALCAT_BODY,
        tags=['cat', 'feral', 'town', 'small'], packs=['horror', 'urban', 'survival'], temper='hostile',
        stats=stats(12, 5, 4.6, 80, 14), voice=('cat', 1.0), attacks=dict(leap=True), pain=0.6,
        notes='A scrawny striped tabby gone wild, hissing with its mouth open. Leaps and scratches.')

MUTBULL_BODY = merged(BULL_BODY, m=1.75, coat=dict(base='#5a3a32', belly='#7a4a40', eye='#e03018', eye_glow='#c02010', eye_glow_strength=2.5, horn='#d8ccb0',
                                                   horn_tip='#3a2a20'),
                      horns=dict(kind='buffalo', size=1.25, at=(0.6, 0.2, 0.8)), lumps=dict(colors=['#c87a70', '#a84a40', '#d8a090'], n=16, size=(0.07, 0.14)),
                      udder=None, idle={'jaw': (10, 0, 0)})
species('mutant_bull', 'animals-threats', 'Mutated bull', 'Animal threats', MUTBULL_BODY,
        tags=['cattle', 'mutant', 'radiation', 'farm', 'monster'], packs=THREATS + ['scifi'], temper='hostile',
        stats=stats(380, 36, 4.6, 90, 14), voice=('mutant', 0.75), radius=0.6, pain=0.15,
        notes='A diseased bull swollen with raw tumours, oversized hooked horns and glowing red eyes. Charges.')

RABIDBABOON_BODY = merged(BABOON_BODY, m=0.8, coat=dict(base='#6e6242', eye='#c8301c', mouth='#8a2020'), foam=True,
                          lumps=dict(colors=['#8a3a30'], n=6, size=(0.04, 0.08)), idle={'jaw': (18, 0, 0)}, attack='pounce')
species('rabid_baboon', 'animals-threats', 'Rabid baboon', 'Animal threats', RABIDBABOON_BODY,
        tags=['monkey', 'primate', 'rabid'], packs=THREATS, temper='hostile',
        stats=stats(70, 16, 5.2, 95, 18), voice=('monkey', 0.8), pain=0.4,
        notes='A frenzied baboon with sores, red eyes and foam on its bared fangs. Leaps at the player.')

MLION_BODY = merged(COUGAR_BODY, m=0.85, coat=dict(base='#8a7058', back='#6a5442', eye='#c8a020'), lumps=dict(colors=['#6a3a2a'], n=4, size=(0.03, 0.05)),
                    idle={'jaw': (8, 0, 0), 'head': (-6, 0, 0)})
species('mountain_lion', 'animals-threats', 'Mountain lion', 'Animal threats', MLION_BODY,
        tags=['cat', 'mountain', 'predator'], packs=THREATS, temper='hostile',
        stats=stats(120, 22, 5.0, 90, 24), voice=('big-cat', 1.2), attacks=dict(leap=True), pain=0.3,
        notes='A big scarred grey-brown mountain lion that hunts people. Stalks, then springs.')


# --------------------------------------------------------------------- worms and leeches (animal threats)

GIANTWORM_BODY = dict(kind='worm', m=2.4, attack='bite', worm=dict(segs=14, len=6.0, r=0.42, rise=5, lips=3),
                      coat=dict(base='#b07a6e', band='#8a5650', muzzle='#c08a7e', mouth='#3a0e10', teeth='#efe6cc', eye='#0c0808',
                                pattern=dict(kind='blotch', color='#9a665c', scale=3.0, level=0.6)))
species('giant_worm', 'animals-threats', 'Giant worm', 'Animal threats', GIANTWORM_BODY,
        tags=['worm', 'giant', 'burrow', 'monster', 'desert'], packs=['horror', 'scifi', 'fantasy', 'survival'], temper='hostile',
        stats=stats(400, 40, 2.6, 90, 10), voice=('eldritch', 0.75), radius=0.7, pain=0.15, blood='ichor',
        notes='A ringed, fleshy worm longer than a bus. Rears up and lunges with a three-lipped maw full of hooked teeth.')

GIANTLEECH_BODY = dict(kind='worm', m=0.55, attack='bite', worm=dict(segs=10, len=1.6, r=0.17, flat=1.5, rise=3, mouth='sucker'),
                       coat=dict(base='#2e3426', band='#3a4630', muzzle='#4a3a2e', mouth='#5a1414', teeth='#d8ccb4', eye='#0c0808',
                                 pattern=dict(kind='stripes', color='#a88a3a', period=0.25, width=0.15, axis={'Y': 'X'})))
species('giant_leech', 'animals-threats', 'Giant leech', 'Animal threats', GIANTLEECH_BODY,
        tags=['leech', 'swamp', 'giant', 'monster', 'bloodsucker'], packs=['horror', 'fantasy', 'survival'], temper='hostile', swims=True,
        stats=stats(60, 10, 2.2, 90, 8), voice=('sludge', 1.2), radius=0.35, pain=0.4,
        notes='A flat, olive-black leech as long as a man with yellow side stripes. Rears and latches on with its toothed sucker.')


# ===================================================================== Blender side

if IN_BLENDER:
    import bpy  # noqa: F811
    from mathutils import Euler, Matrix, Vector

    os.environ['SFM_ART_LIB'] = '1'
    sys.path.insert(0, HERE)
    import models as M  # noqa: E402

    # enemies.py renders whatever ids models.ONLY names as soon as it is imported; give it none.
    _only = M.ONLY
    M.ONLY = ['__animals__']
    import enemies as E  # noqa: E402

    M.ONLY = _only
    R = math.radians
    OUT = M.OUT
    M.scene.cycles.samples = int(os.environ.get('SFM_SAMPLES', 32))
    if not os.environ.get('SFM_GPU'):
        # Keep everything on the CPU, the denoiser too: on this PC the graphics driver has crashed
        # Blender when the denoiser reached for the card while other jobs used it.
        try:
            M.scene.cycles.denoising_use_gpu = False
        except AttributeError:
            pass
    mat, box, cyl, ball, empty = M.mat, M.box, M.cyl, M.ball, M.empty
    PX = int(os.environ.get('SFM_ANIMAL_PX', 128))  # render pixels per 64-pixel tile (2x2 per sprite pixel is plenty)
    ANGLES = (0, 45, 90, 135, 180)

    # ----------------------------------------------------------------- materials

    def _sock(sockets, *ids):
        for s in sockets:
            if s.identifier in ids:
                return s
        for s in sockets:
            if s.name in ids and s.enabled:
                return s
        raise KeyError(ids)

    def _math(nt, op, a, b):
        n = nt.nodes.new('ShaderNodeMath')
        n.operation = op
        for k, v in enumerate((a, b)):
            if isinstance(v, (int, float)):
                n.inputs[k].default_value = v
            else:
                nt.links.new(v, n.inputs[k])
        return n.outputs[0]

    def _mix(nt, fac, a, b):
        n = nt.nodes.new('ShaderNodeMix')
        n.data_type = 'RGBA'
        nt.links.new(fac, _sock(n.inputs, 'Factor_Float'))
        for sock, v in ((_sock(n.inputs, 'A_Color'), a), (_sock(n.inputs, 'B_Color'), b)):
            if isinstance(v, tuple):
                sock.default_value = (*v, 1)
            else:
                nt.links.new(v, sock)
        return _sock(n.outputs, 'Result_Color')

    def _pattern(nt, tc, p, axis):
        """A 0/1 mask of a coat marking, in the part's own space (h units)."""
        kind = p['kind']
        vec = tc.outputs['Object']
        if p.get('wobble', 0.06):
            nz = nt.nodes.new('ShaderNodeTexNoise')
            nz.inputs['Scale'].default_value = p.get('wobble_scale', 6.0)
            nt.links.new(vec, nz.inputs['Vector'])
            vm = nt.nodes.new('ShaderNodeVectorMath')
            vm.operation = 'MULTIPLY_ADD'
            nt.links.new(nz.outputs['Color'], vm.inputs[0])
            w = p.get('wobble', 0.06)
            vm.inputs[1].default_value = (w, w, w)
            nt.links.new(vec, vm.inputs[2])
            vec = vm.outputs[0]
        if kind in ('stripes', 'bands'):
            wv = nt.nodes.new('ShaderNodeTexWave')
            wv.wave_type = 'BANDS'
            wv.bands_direction = p.get('axis', {}).get(axis, axis) if isinstance(p.get('axis'), dict) else axis
            # Blender's bands: 0.5 + 0.5 sin(20 * scale * x), so one period is 2 pi / (20 scale).
            wv.inputs['Scale'].default_value = math.tau / 20 / p.get('period', 0.15)
            wv.inputs['Distortion'].default_value = p.get('distort', 0.0)
            wv.inputs['Detail'].default_value = 1.0
            nt.links.new(vec, wv.inputs['Vector'])
            # A stripe covers `width` of each period where the wave is above this level.
            return _math(nt, 'GREATER_THAN', wv.outputs['Fac'], (1 + math.cos(math.pi * p.get('width', 0.3))) / 2)
        if kind in ('spots', 'rosettes'):
            vo = nt.nodes.new('ShaderNodeTexVoronoi')
            vo.feature = 'F1'
            vo.inputs['Scale'].default_value = p.get('scale', 10.0)
            vo.inputs['Randomness'].default_value = p.get('random', 0.8)
            nt.links.new(vec, vo.inputs['Vector'])
            d = _sock(vo.outputs, 'Distance')
            if kind == 'spots':
                return _math(nt, 'LESS_THAN', d, p.get('size', 0.3))
            inner = _math(nt, 'GREATER_THAN', d, p.get('hole', 0.16))
            outer = _math(nt, 'LESS_THAN', d, p.get('size', 0.36))
            return _math(nt, 'MULTIPLY', inner, outer)
        if kind == 'net':
            vo = nt.nodes.new('ShaderNodeTexVoronoi')
            vo.feature = 'DISTANCE_TO_EDGE'
            vo.inputs['Scale'].default_value = p.get('scale', 8.0)
            nt.links.new(vec, vo.inputs['Vector'])
            return _math(nt, 'LESS_THAN', _sock(vo.outputs, 'Distance'), p.get('width', 0.08))
        if kind == 'blotch':
            nz = nt.nodes.new('ShaderNodeTexNoise')
            nz.inputs['Scale'].default_value = p.get('scale', 2.0)
            nz.inputs['Detail'].default_value = 1.5
            nt.links.new(vec, nz.inputs['Vector'])
            return _math(nt, 'GREATER_THAN', nz.outputs['Fac'], p.get('level', 0.55))
        raise ValueError(kind)

    def coat_mat(name, base, rough=0.78, under=None, under_at=0.33, top=None, top_at=0.8, pattern=None, axis='Y', pattern_last=False):
        """Fur: a base colour, a lighter underside (below under_at of the part's height), a darker
        top (above top_at), and a marking pattern, all with hard edges (they become pixels)."""
        if name in M.MATS:
            return M.MATS[name]
        m = mat(name, lin(base), 0.0, rough, spec=0.22)
        if not (under or top or pattern):
            return m
        nt = m.node_tree
        b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        tc = nt.nodes.new('ShaderNodeTexCoord')
        sep = nt.nodes.new('ShaderNodeSeparateXYZ')
        nt.links.new(tc.outputs['Generated'], sep.inputs[0])
        col = lin(base)

        def add_pattern(col):
            return _mix(nt, _pattern(nt, tc, pattern, axis), col, lin(pattern['color']))

        if pattern and not pattern_last:
            col = add_pattern(col)
        if top:
            col = _mix(nt, _math(nt, 'GREATER_THAN', sep.outputs['Z'], top_at), col, lin(top))
        if under:
            col = _mix(nt, _math(nt, 'LESS_THAN', sep.outputs['Z'], under_at), col, lin(under))
        if pattern and pattern_last:
            col = add_pattern(col)
        nt.links.new(col, M._input(b, 'Base Color'))
        return m

    def plain(name, hexcol, rough=0.6, metal=0.0, emit=None, strength=0.0):
        return mat(name, lin(hexcol), metal, rough, emit=lin(emit) if emit else None, strength=strength, spec=0.3)

    # ----------------------------------------------------------------- shapes

    def loft(parent, rings, m, name='loft', seg=14, caps=True):
        """A smooth tube through rings [(y, z, rx, rz)] along the parent's Y axis (x = 0)."""
        verts, faces = [], []
        for y, z, rx, rz in rings:
            for k in range(seg):
                th = math.tau * k / seg
                verts.append((rx * math.cos(th), y, z + rz * math.sin(th)))
        n = len(rings)
        for i in range(n - 1):
            for k in range(seg):
                a, b = i * seg + k, i * seg + (k + 1) % seg
                faces.append((a, b, b + seg, a + seg))
        if caps:
            c0 = len(verts)
            verts.append((0, rings[0][0], rings[0][1]))
            c1 = len(verts)
            verts.append((0, rings[-1][0], rings[-1][1]))
            faces += [(c0, (k + 1) % seg, k) for k in range(seg)]
            base = (n - 1) * seg
            faces += [(c1, base + k, base + (k + 1) % seg) for k in range(seg)]
        return M.solid(name, verts, faces, m, parent)

    def blob(parent, r, loc, scale=(1, 1, 1), rot=(0, 0, 0), m=None, name='blob'):
        return E.blob(parent, r, loc, scale=scale, rot=rot, m=m, name=name)

    def cone(parent, r, length, loc, rot=(0, 0, 0), m=None, r2=0.0, scale=(1, 1, 1), seg=10, name='cone'):
        """A cone standing up local Z from loc (its base), turned by rot, squashed by scale."""
        e = empty(name + '_at', parent, loc, rot)
        ob = cyl(e, r, length, (0, 0, length / 2), m=m, r2=max(r2, 1e-4), seg=seg, axis='Z', name=name)
        ob.scale = scale
        return ob

    def chain(parent, pts, radii, m, name='chain', seg=10, knots=True):
        """Rods through points (in the parent's space), tapering through radii; balls at the bends."""
        for k in range(len(pts) - 1):
            M.rod(parent, pts[k], pts[k + 1], radii[k], m=m, r2=radii[k + 1], seg=seg, name=f'{name}{k}')
            if knots and 0 < k:
                ball(parent, radii[k], tuple(pts[k]), m=m, name=f'{name}_knot{k}')

    def V(*a):
        return Vector(a)

    class Rig(E.Rig):
        """The enemies' joint rig, made safe for long runs of poses: every pose starts from clean
        joints (the leg solver sets whole matrices, so a bad pose could leave a joint scaled), and
        a pose that leaves a joint broken is reported."""

        def apply(self, pose):
            for e in self.joints.values():
                e.scale = (1, 1, 1)
            super().apply(pose)
            for name in pose.get('level', ()):
                e = self.joints[name]
                loc, _, sc = e.matrix_world.decompose()
                e.matrix_world = Matrix.Translation(loc) @ self.turn.matrix_world.to_quaternion().to_matrix().to_4x4() @ Matrix.Diagonal((*sc, 1))
            if pose.get('level'):
                bpy.context.view_layer.update()
            for name, e in self.joints.items():
                m = e.matrix_world
                if any(math.isnan(v) for row in m for v in row):
                    raise RuntimeError(f'joint {name} broken in {getattr(self, "label", "?")}')

    # ----------------------------------------------------------------- quadruped: materials

    def coat_set(sid, S):
        C = S['coat']
        pat = C.get('pattern')
        base = C['base']
        under = C.get('belly')
        if under == base:
            under = None
        legs_pat = None if C.get('plain_legs') else C.get('leg_pattern', pat)
        mt = {
            'trunk': coat_mat(f'{sid}_trunk', base, under=under, under_at=S.get('belly_at', 0.3), top=C.get('back'), top_at=0.74, pattern=pat,
                              axis='Y', pattern_last=C.get('pattern_last', False)),
            'neck': coat_mat(f'{sid}_neck', C.get('neck', base), under=C.get('throat', under), under_at=0.4, top=C.get('back'), top_at=0.8, pattern=pat,
                             axis='Y', pattern_last=C.get('pattern_last', False)),
            'head': coat_mat(f'{sid}_head', C.get('face', base), under=C.get('cheek', under), under_at=0.32, top=C.get('crown'), top_at=0.7,
                             pattern=None if C.get('plain_face') else C.get('face_pattern', pat), axis='Y'),
            'limb': coat_mat(f'{sid}_limb', C.get('legs', base), pattern=legs_pat, axis='Z', under=C.get('legs_low'), under_at=0.45),
            'lower': coat_mat(f'{sid}_lower', C.get('points', C.get('legs', base)), pattern=None if C.get('points') else legs_pat, axis='Z'),
            'tail': coat_mat(f'{sid}_tail', C.get('tail', base), pattern=C.get('tail_pattern', pat), axis='Z'),
            'muzzle': coat_mat(f'{sid}_muzzle', C.get('muzzle', base), rough=0.7, top=C.get('muzzle_top'), top_at=0.6),
            'jaw': coat_mat(f'{sid}_jaw', C.get('chin', C.get('muzzle', under or base)), rough=0.7),
            'nose': plain(f'{sid}_nose', C.get('nose', '#151010'), 0.35),
            'eye': plain(f'{sid}_eye', C.get('eye', '#120c08'), 0.15, emit=C.get('eye_glow'), strength=C.get('eye_glow_strength', 3.0)),
            'ear': coat_mat(f'{sid}_ear', C.get('ear', C.get('face', base)), rough=0.8, top=C.get('ear_tip'), top_at=0.7),
            'inner_ear': plain(f'{sid}_inner_ear', C.get('inner_ear', C.get('ear', base)), 0.85),
            'hoof': plain(f'{sid}_hoof', C.get('hoof', '#2a2420'), 0.45),
            'claw': plain(f'{sid}_claw', C.get('claw', '#2a2420'), 0.4),
            'horn': coat_mat(f'{sid}_horn', C.get('horn', '#cfc2a4'), rough=0.5, top=C.get('horn_tip'), top_at=0.75),
            'mane': coat_mat(f'{sid}_mane', C.get('mane', base), rough=0.95, top=C.get('mane_top'), top_at=0.6),
            'tail_tip': coat_mat(f'{sid}_tailtip', C.get('tail_tip', C.get('tail', base)), rough=0.9),
            'mouth': plain(f'{sid}_mouth', C.get('mouth', '#6a2422'), 0.5),
            'teeth': plain(f'{sid}_teeth', C.get('teeth', '#e8e0cc'), 0.35),
            'patch': coat_mat(f'{sid}_patch', C.get('rump', C.get('belly', base))),
            'extra': coat_mat(f'{sid}_extra', C.get('extra', base), rough=0.85),
            'extra2': coat_mat(f'{sid}_extra2', C.get('extra2', base), rough=0.85),
        }
        mt['mid'] = coat_mat(f'{sid}_mid', C['mid'], under=under, under_at=S.get('belly_at', 0.3), pattern=pat, axis='Y') if C.get('mid') else mt['trunk']
        mt['rumpcoat'] = coat_mat(f'{sid}_rumpcoat', C.get('rump_base', base), under=under, under_at=S.get('belly_at', 0.3), top=C.get('back'), top_at=0.74,
                                  pattern=C.get('rump_pattern', pat), axis='Y') if (C.get('rump_pattern') or C.get('rump_base')) else mt['trunk']
        return mt

    # ----------------------------------------------------------------- quadruped: body

    def build_quad(rig, sid, S):
        mt = rig.mt = coat_set(sid, S)
        L, D = S['L'], S['D']
        W = S['W'] * D
        Dr, Wr = S['rumpD'] * D, W * S.get('rumpW', 0.95)
        z0 = 1.0 - D / 2
        j = rig.joint
        body = j('body', rig.root, (0, 0, z0))
        chest = j('chest', body, (0, -L * 0.24, 0))
        rz = S['rump'] - Dr / 2 - z0
        rump = j('rump', body, (0, L * 0.26, rz))
        q = rig.q = dict(L=L, D=D, W=W, Dr=Dr, z0=z0, rz=rz)
        # The trunk: chest, belly and rump, with shoulder and haunch muscles.
        ball(chest, 1.0, (0, -L * 0.04, 0), scale=(W / 2, L * 0.25, D / 2), m=mt['trunk'], name='chest')
        bd = D / 2 * S['belly']
        ball(body, 1.0, (0, L * 0.02, D / 2 - bd - S.get('sag', 0)), scale=(W / 2 * 0.94 * max(1.0, S['belly'] ** 0.5), L * 0.3, bd), m=mt['mid'], name='belly')
        ball(rump, 1.0, (0, L * 0.02, 0), scale=(Wr / 2, L * 0.24, Dr / 2), m=mt['rumpcoat'], name='rump')
        # A smooth barrel joining chest and rump, so the back line has no dips between the balls.
        if S.get('barrel', True):
            rings = []
            for k in range(6):
                u = k / 5
                y = (-0.36 + 0.72 * u) * L
                zc = rz * max(0.0, (u - 0.35) / 0.65) + (D / 2 - bd - S.get('sag', 0)) * 0.25 * math.sin(math.pi * u)
                hh = (D / 2 * (1 - u) + Dr / 2 * u) * (0.9 + 0.05 * math.sin(math.pi * u))
                hw = (W / 2 * (1 - u) + Wr / 2 * u) * 0.9
                rings.append((y, zc, hw, hh))
            loft(body, rings, mt['trunk'], name='barrel', seg=16)
        for sx in (-1, 1):
            ball(chest, D * 0.25, (sx * W * 0.3, -L * 0.07, -D * 0.08), scale=(0.6, 0.9, 1.35), m=mt['trunk'], name=f'shoulder{sx}')
            ball(rump, Dr * 0.29, (sx * Wr * 0.28, L * 0.04, -Dr * 0.04), scale=(0.6, 1.1, 1.3), m=mt['rumpcoat'], name=f'haunch{sx}')
        for k, (part, y, th, col) in enumerate(S.get('band', ())):
            pj = {'chest': chest, 'body': body, 'rump': rump}[part]
            ball(pj, 1.0, (0, y * L, D * 0.02), scale=(W / 2 * 1.06, th * L, D / 2 * 1.06), m=coat_mat(f'band_{col}', col, rough=0.85), name=f'band{k}')
        # Neck and head.
        N = S['neck']
        nl, na = N['len'], N['angle']
        neck = j('neck', chest, (0, -L * 0.2, D * N.get('base_z', 0.12)), (-na, 0, 0))
        r0, r1, fl = N['r0'], N['r1'], N.get('flat', 0.85)
        rings = []
        for k in range(5):
            s = k / 4
            r = r0 + (r1 - r0) * s
            crest = N.get('crest', 0) * math.sin(math.pi * min(1, s * 1.1))
            rings.append((r0 * 0.4 - (nl + r0 * 0.4) * s, crest * 0.5, r * fl, r + crest * 0.5))
        if N.get('bend'):
            # A neck that curves (camels): two pieces, the second turned up at the joint between them.
            sp_ = N.get('split', 0.5)
            rm = r0 + (r1 - r0) * sp_
            loft(neck, [(r0 * 0.4, 0, r0 * fl, r0), (-nl * sp_ * 0.5, 0, (r0 + rm) / 2 * fl, (r0 + rm) / 2), (-nl * sp_, 0, rm * fl, rm)], mt['neck'], name='neck')
            neck2 = j('neck2', neck, (0, -nl * sp_, 0), (-N['bend'], 0, 0))
            ball(neck2, rm, (0, 0, 0), scale=(fl, 1, 1), m=mt['neck'], name='neck_knot')
            loft(neck2, [(0, 0, rm * fl, rm), (-nl * (1 - sp_), 0, r1 * fl, r1)], mt['neck'], name='neck_top')
        else:
            loft(neck, rings, mt['neck'], name='neck')
        ball(neck, r0 * 1.05, (0, r0 * 0.3, -r0 * 0.1), scale=(fl * 1.05, 1.2, 1.0), m=mt['neck'], name='neck_base')
        if N.get('dewlap'):
            blob(neck, 1.0, (0, -nl * 0.45, -r0 * 0.75), scale=(r1 * 0.35, nl * 0.45, N['dewlap']), rot=(-8, 0, 0), m=mt['neck'], name='dewlap')
        if N.get('hump'):
            ball(chest, D * N['hump'] * 2.4, (0, -L * 0.08, D * 0.36), scale=(1.0, 1.6, 0.72), m=mt['trunk'], name='shoulder_hump')
        H = S['head']
        if N.get('bend'):
            head = j('head', rig.joints['neck2'], (0, -nl * (1 - N.get('split', 0.5)), 0), (na + N['bend'] + H.get('pitch', 0), 0, 0))
        else:
            head = j('head', neck, (0, -nl, 0), (na + H.get('pitch', 0), 0, 0))
        build_head(rig, head, H, mt)
        build_legs(rig, chest, rump, S, mt)
        build_tail(rig, rump, S, mt)
        for key, fn in ACCESSORIES.items():
            if S.get(key):
                fn(rig, S, S[key], mt)

    def build_head(rig, head, H, mt):
        j = rig.joint
        sx_, sy_, sz_ = H['skull']
        sc = V(0, -sy_ * 0.55, sz_ * 0.1)
        ball(head, 1.0, tuple(sc), scale=(sx_, sy_, sz_), m=mt['head'], name='skull')
        ml, mw, mh = H['muzzle']
        tp = H.get('taper', 0.75)
        dr = R(H.get('drop', 0))
        base = sc + V(0, -sy_ * 0.45, H.get('mz', 0))
        fwd = V(0, -math.cos(dr), -math.sin(dr))
        rings = []
        n = 5
        for k in range(n):
            s = k / (n - 1)
            c = base + fwd * (ml * s)
            w = mw / 2 * (1 - (1 - tp) * s)
            hh = mh / 2 * (1 - (1 - tp) * s) * 0.72
            if k == n - 1:
                w *= 0.82
                hh *= 0.82
            rings.append((c.y, c.z + mh * 0.12, w, hh))
        rings.insert(0, (base.y + sy_ * 0.35, base.z + mh * 0.12, mw / 2 * 0.95, mh / 2 * 0.72))
        loft(head, rings, mt['muzzle'], name='muzzle')
        tip = base + fwd * ml + V(0, 0, mh * 0.12)
        rig.q['nose_tip'] = empty('nose_tip', head, tuple(tip + fwd * 0.01))
        rig.named['nose_tip'] = rig.q['nose_tip']
        # The nose.
        kind = H.get('nose', 'pad')
        tw = mw / 2 * tp * H.get('nose_size', 1.0)
        if kind == 'pad':
            ball(head, tw * 0.55, tuple(tip + V(0, -tw * 0.05, mh * 0.12)), scale=(1.25, 0.7, 0.75), m=mt['nose'], name='nose')
        elif kind in ('dark', 'pink'):
            ball(head, tw * 0.5, tuple(tip + V(0, -tw * 0.1, mh * 0.05)), scale=(1.1, 0.8, 0.8), m=mt['nose'], name='nose')
        elif kind == 'disc':
            e = empty('snout_at', head, tuple(tip + fwd * 0.005), (-H.get('drop', 0), 0, 0))
            cyl(e, tw * 0.95, 0.03, (0, 0, 0), m=mt['nose'], seg=16, axis='Y', name='snout_disc')
            for sx in (-1, 1):
                ball(e, tw * 0.18, (sx * tw * 0.35, -0.016, 0), m=mt['mouth'], name=f'nostril{sx}')
        elif kind == 'wide':
            ball(head, 1.0, tuple(tip + V(0, 0.005, -mh * 0.02)), scale=(tw * 1.05, 0.035, mh * 0.3), m=mt['nose'], name='nose')
        elif kind == 'soft':
            ball(head, 1.0, tuple(tip + V(0, 0.02, -mh * 0.06)), scale=(tw * 1.05, mh * 0.42, mh * 0.42), m=mt['nose'], name='nose')
            for sx in (-1, 1):
                ball(head, tw * 0.22, tuple(tip + V(sx * tw * 0.55, -0.005, mh * 0.08)), m=mt['mouth'], name=f'nostril{sx}')
        # Mouth: a palate under the snout and a jaw that opens; fangs for hunters.
        jl = ml * H.get('jaw', 0.85)
        jaw = j('jaw', head, tuple(base + V(0, sy_ * 0.2, -mh * 0.18)), (H.get('drop', 0), 0, 0))
        jr = [(sy_ * 0.15, 0, mw * 0.4, mh * 0.2), (-jl * 0.5, -mh * 0.04, mw * 0.36, mh * 0.18), (-jl, -mh * 0.02, mw * 0.25 * tp, mh * 0.12)]
        loft(jaw, jr, mt['jaw'], name='jaw')
        box(jaw, (mw * 0.5, jl * 0.85, mh * 0.04), (0, -jl * 0.5, mh * 0.12), m=mt['mouth'], bev=0.006, name='tongue')
        e = empty('palate_at', head, tuple(base), (H.get('drop', 0), 0, 0))
        box(e, (mw * 0.62, ml * 0.9, mh * 0.05), (0, -ml * 0.5, -mh * 0.1), m=mt['mouth'], bev=0.006, name='palate')
        teeth = H.get('teeth')
        if teeth == 'fangs':
            for sx in (-1, 1):
                cone(e, tw * 0.13, mh * 0.32, (sx * tw * 0.55, -ml * 0.85, -mh * 0.08), rot=(180, 0, 0), m=mt['teeth'], name=f'fang{sx}')
                cone(jaw, tw * 0.11, mh * 0.24, (sx * tw * 0.5, -jl * 0.88, mh * 0.08), m=mt['teeth'], name=f'lower_fang{sx}')
        elif teeth == 'incisors':
            box(e, (tw * 0.7, 0.012, mh * 0.35), (0, -ml * 0.98, -mh * 0.2), m=mt['teeth'], bev=0.003, name='incisors')
        # Eyes.
        ex, ez = H.get('eye', (0.6, 0.25))
        er = H.get('eye_r', 0.02)
        for sx in (-1, 1):
            p = E.on_ellipsoid(tuple(sc), (sx_, sy_, sz_), (sx * ex, -H.get('eye_y', 1.0), ez))
            p = Vector(p) + (Vector(p) - sc).normalized() * (-er * 0.35)
            ball(head, er, tuple(p), scale=(1.0, 1.0, 0.85), m=mt['eye'], name=f'eye{sx}')
            if H.get('brow'):
                ball(head, er * 1.6, tuple(p + V(0, -er * 0.2, er * 1.1)), scale=(1.2, 0.8, 0.45), m=mt['head'], name=f'brow{sx}')
        build_ears(rig, head, H, sc, mt)
        rig.q['head_c'] = sc
        rig.q['skull'] = (sx_, sy_, sz_)
        rig.q['muzzle_base'] = base
        rig.q['muzzle_fwd'] = fwd
        rig.q['tip'] = tip

    def build_ears(rig, head, H, sc, mt):
        ER = H.get('ears')
        if not ER:
            return
        sx_, sy_, sz_ = H['skull']
        kind = ER['kind']
        eh, ew = ER['size']
        ax, ay, az = ER.get('at', (0.6, 0.2, 0.75))
        th = ER.get('thick', 0.22)
        for sx in (-1, 1):
            pos = sc + V(sx * sx_ * ax, sy_ * ay, sz_ * az)
            root = empty(f'ear{sx}', head, tuple(pos), (-ER.get('back', 0), sx * ER.get('tilt', 0), sx * ER.get('turn', 0)))
            if kind in ('point', 'tuft'):
                ob = cyl(root, ew / 2, eh, (0, 0, eh / 2), m=mt['ear'], r2=ew * 0.06, seg=10, axis='Z', name=f'ear{sx}')
                ob.scale = (1, th, 1)
                inner = cyl(root, ew / 2 * 0.7, eh * 0.8, (0, -ew * th * 0.32, eh * 0.4), m=mt['inner_ear'], r2=ew * 0.04, seg=10, axis='Z', name=f'inner_ear{sx}')
                inner.scale = (1, th * 0.5, 1)
                if kind == 'tuft':
                    cyl(root, ew * 0.08, eh * 0.5, (0, 0, eh + eh * 0.2), m=mt['nose'], r2=0.002, seg=6, axis='Z', name=f'ear_tuft{sx}')
            else:
                # round, long, floppy, side, fan: a flat oval from its base outwards along local Z.
                ball(root, 1.0, (0, 0, eh * 0.45), scale=(ew / 2, ew * th, eh / 2), m=mt['ear'], name=f'ear{sx}')
                ball(root, 1.0, (0, -ew * th * 0.5, eh * 0.47), scale=(ew / 2 * 0.72, ew * th * 0.5, eh / 2 * 0.78), m=mt['inner_ear'], name=f'inner_ear{sx}')

    def build_legs(rig, chest, rump, S, mt):
        LG = S['legs']
        q = rig.q
        L, D, W, Dr, z0, rz = q['L'], q['D'], q['W'], q['Dr'], q['z0'], q['rz']
        foot = LG['foot']
        r = LG['r']
        rh = r * LG.get('hind_r', 1.1)
        pz = {'paw': r * 0.75, 'hoof': r * 1.15, 'cloven': r * 1.05, 'plant': r * 0.62, 'pad': r * 0.55, 'hand': r * 0.6}[foot]
        q['pz'] = pz
        q['fold'] = LG.get('fold', (0, 0))
        q['paws'] = {}
        j = rig.joint
        for name in ('FR', 'FL', 'HR', 'HL'):
            front = name[0] == 'F'
            sx = -1 if name[1] == 'R' else 1
            rr = r if front else rh
            x = sx * W * LG.get('splay', 0.3)
            if front:
                loc = (x, -L * 0.05, -D * 0.1)
                jz = z0 - D * 0.1
                jy = -L * 0.29
            else:
                loc = (x, L * 0.05, -Dr * 0.08)
                jz = z0 + rz - Dr * 0.08
                jy = L * 0.31
            reach = jz - pz
            f1, f2, f3 = LG['front' if front else 'hind']
            L1, L2, L3 = f1 * reach, f2 * reach, f3 * reach
            lm = mt['limb']
            up = j('leg' + name, chest if front else rump, loc)
            E.limb(up, L1, rr * 1.25, rr * 0.95, lm, 'upper' + name)
            ball(up, rr * (1.75 if front else 2.05), (sx * rr * 0.1, 0, -L1 * 0.3), scale=(0.72, 1.0, 1.55), m=lm, name='muscle' + name)
            kn = j('knee' + name, up, (0, 0, -L1))
            ball(kn, rr * 0.95, (0, 0, 0), m=lm, name='kneecap' + name)
            E.limb(kn, L2, rr * 0.92, rr * 0.68, mt['lower'] if LG.get('low_points') else lm, 'lower' + name)
            wr = j('wrist' + name, kn, (0, 0, -L2))
            ball(wr, rr * 0.68, (0, 0, 0), m=mt['lower'], name='wristball' + name)
            E.limb(wr, L3, rr * 0.64, rr * 0.56, mt['lower'], 'foot' + name)
            pw = j('paw' + name, wr, (0, 0, -L3))
            build_foot(pw, foot, rr, pz, mt, name, LG)
            rig.lengths['leg' + name] = L1
            rig.lengths['knee' + name] = L2
            rig.lengths['wrist' + name] = L3
            q['paws'][name] = (x, (jy - 0.02 * (1 if front else -1.5)) + LG.get('stance', (0, 0))[0 if front else 1])

    def build_foot(pw, foot, r, pz, mt, name, LG):
        if foot == 'paw':
            ball(pw, 1.0, (0, -r * 0.45, -pz * 0.42), scale=(r * 0.95, r * 1.3, pz * 0.6), m=mt['lower'], name='paw' + name)
            if LG.get('claws'):
                for k, x in enumerate((-0.5, 0, 0.5)):
                    cone(pw, r * 0.14, r * 0.5, (x * r * 0.7, -r * 1.5, -pz * 0.7), rot=(80, 0, 0), m=mt['claw'], name=f'claw{name}{k}')
        elif foot == 'hoof':
            ball(pw, r * 0.72, (0, 0, 0), m=mt['lower'], name='fetlock' + name)
            cyl(pw, r * 0.86, pz * 0.95, (0, -r * 0.12, -pz * 0.52), m=mt['hoof'], r2=r * 0.62, seg=14, axis='Z', name='hoof' + name)
        elif foot == 'cloven':
            ball(pw, r * 0.66, (0, 0, 0), m=mt['lower'], name='fetlock' + name)
            for sx in (-1, 1):
                ob = cyl(pw, r * 0.46, pz * 0.9, (sx * r * 0.27, -r * 0.18, -pz * 0.55), m=mt['hoof'], r2=r * 0.3, seg=10, axis='Z', name=f'hoof{name}{sx}')
                ob.scale = (0.9, 1.3, 1)
        elif foot == 'plant':
            ball(pw, 1.0, (0, -r * 0.55, -pz * 0.45), scale=(r * 1.05, r * 1.45, pz * 0.62), m=mt['lower'], name='paw' + name)
            if LG.get('claws'):
                for k, x in enumerate((-0.6, -0.2, 0.2, 0.6)):
                    cone(pw, r * 0.12, r * 0.55, (x * r * 0.8, -r * 1.75, -pz * 0.6), rot=(75, 0, 0), m=mt['claw'], name=f'claw{name}{k}')
        elif foot == 'pad':
            cyl(pw, r * 1.18, pz * 1.8, (0, 0, -pz * 0.1), m=mt['lower'], r2=r * 0.95, seg=16, axis='Z', name='foot' + name)
            for k in range(3):
                a = math.radians(-50 + k * 50)
                ball(pw, r * 0.2, (math.sin(a) * r * 1.0, -math.cos(a) * r * 1.0, -pz * 0.75), scale=(1, 0.6, 0.7), m=mt['claw'], name=f'nail{name}{k}')

    def build_tail(rig, rump, S, mt):
        T = S.get('tail')
        if not T:
            return
        q = rig.q
        L, Dr = q['L'], q['Dr']
        kind = T['kind']
        segs = max(1, T.get('segs', 3))
        sl = T['len'] / segs
        loc = (0, L * 0.25 + T.get('dy', 0), Dr * T.get('z', 0.22))
        j = rig.joint
        t = j('tail0', rump, loc, (T['angle'], 0, 0))
        r0 = T['r']
        q['tail_segs'] = segs
        for i in range(segs):
            ra = r0 * (1 - 0.45 * i / segs)
            rb = r0 * (1 - 0.45 * (i + 1) / segs)
            if kind == 'stub':
                ball(t, r0, (0, 0, -r0 * 0.4), scale=(1.0, 1.0, 1.3), m=mt['tail'], name='tail_stub')
                break
            if kind == 'flag':
                ball(t, 1.0, (0, 0, -sl * 0.5), scale=(r0 * 1.1, r0 * 0.6, sl * 0.6), m=mt['tail'], name='tail_flag')
                ball(t, 1.0, (0, r0 * 0.3, -sl * 0.45), scale=(r0 * 0.95, r0 * 0.4, sl * 0.55), m=mt['patch'], name='tail_flag_under')
                break
            if kind == 'paddle':
                E.limb(t, sl * 0.3, r0, r0 * 0.8, mt['tail'], 'tail_root')
                ball(t, 1.0, (0, 0, -sl * 0.6), scale=(T.get('w', r0 * 2.2), r0 * 0.4, sl * 0.55), m=mt['tail_tip'], name='paddle')
                break
            if kind == 'horse':
                if i == 0:
                    E.limb(t, sl * 0.6, r0, r0 * 0.8, mt['mane'], 'dock')
                    hair = empty('tail_hair', t, (0, 0, -sl * 0.3), (T.get('hair_angle', -20), 0, 0))
                    blob(hair, 1.0, (0, 0, -T['len'] * 0.45), scale=(r0 * 1.3, r0 * 1.9, T['len'] * 0.55), m=mt['mane'], name='tail_hair')
                    blob(hair, 1.0, (0, 0.01, -T['len'] * 0.82), scale=(r0 * 1.0, r0 * 1.4, T['len'] * 0.25), m=mt['mane'], name='tail_end')
                break
            E.limb(t, sl, ra, rb, mt['tail'], f'tail{i}')
            if kind == 'bushy':
                fat = T.get('fat', 2.3)
                ball(t, 1.0, (0, 0, -sl * 0.5), scale=(ra * fat * 0.9, ra * fat, sl * 0.9), m=mt['tail_tip'] if i == segs - 1 else mt['tail'], name=f'tail_fur{i}')
            if i < segs - 1:
                t = j(f'tail{i + 1}', t, (0, 0, -sl), (T.get('bend', 0), 0, 0))
                ball(t, rb, (0, 0, 0), m=mt['tail'], name=f'tail_knot{i}')
                if kind == 'bushy':
                    # fill the waist between two puffs so the brush reads as one piece
                    fat = T.get('fat', 2.3)
                    ball(t, 1.0, (0, 0, 0), scale=(rb * fat * 0.88, rb * fat * 0.96, sl * 0.5), m=mt['tail_tip'] if i + 1 == segs - 1 and T.get('tip_join') else mt['tail'],
                         name=f'tail_fill{i}')
        if kind == 'tuft':
            ball(t, r0 * 2.0, (0, 0, -sl - r0 * 1.2), scale=(1.0, 1.0, 1.7), m=mt['tail_tip'], name='tail_tuft')
        if kind == 'thin' and S['coat'].get('tail_tip'):
            ball(t, r0 * 0.9, (0, 0, -sl * 0.92), scale=(1.0, 1.0, 1.8), m=mt['tail_tip'], name='tail_tipball')

    # ----------------------------------------------------------------- accessories

    def acc_mane(rig, S, A, mt):
        kind = A['kind']
        neck = rig.joints['neck']
        head = rig.joints['head']
        N = S['neck']
        nl, r0 = N['len'], N['r0']
        if kind == 'lion':
            # A big ruff round the head and neck, longer underneath, with tufts breaking the outline.
            s = A.get('size', 1.0)
            sx_, sy_, sz_ = S['head']['skull']
            ball(neck, 1.0, (0, -nl * 0.55, r0 * 0.15), scale=(r0 * 1.55 * s, nl * 0.9 * s, r0 * 1.75 * s), m=mt['mane'], name='mane_neck')
            ball(head, 1.0, (0, sy_ * 0.15, -sz_ * 0.1), scale=(sx_ * 1.75 * s, sy_ * 0.95 * s, sz_ * 1.9 * s), m=mt['mane'], name='mane_ruff')
            for k in range(9):
                a = math.tau * k / 9
                blob(head, sz_ * 0.55 * s, (math.cos(a) * sx_ * 1.65 * s, sy_ * 0.25, math.sin(a) * sz_ * 1.75 * s - sz_ * 0.15),
                     scale=(1.0, 1.4, 1.0), m=mt['mane'], name=f'mane_tuft{k}')
            blob(neck, 1.0, (0, -nl * 0.4, -r0 * 1.0), scale=(r0 * 0.9 * s, nl * 0.75, r0 * 0.9 * s), m=mt['mane'], name='mane_chest')
        elif kind == 'cape':
            # Baboons: a shaggy cape over the neck and shoulders, longer at the sides.
            s = A.get('size', 1.0)
            q = rig.q
            chest = rig.joints['chest']
            ball(chest, 1.0, (0, -q['L'] * 0.06, q['D'] * 0.12), scale=(q['W'] * 0.56 * s, q['L'] * 0.26 * s, q['D'] * 0.48 * s), m=mt['mane'], name='cape')
            ball(neck, 1.0, (0, -nl * 0.2, r0 * 0.35), scale=(r0 * 1.3 * s, nl * 0.9, r0 * 1.3 * s), m=mt['mane'], name='cape_neck')
            for sx in (-1, 1):
                blob(chest, 1.0, (sx * q['W'] * 0.42 * s, -q['L'] * 0.12, -q['D'] * 0.1), scale=(q['W'] * 0.16, q['L'] * 0.2 * s, q['D'] * 0.36 * s), m=mt['mane'],
                     name=f'cape_side{sx}')
        elif kind in ('horse', 'zebra', 'short'):
            # A crest of hair along the top of the neck (a stiff brush on zebras and donkeys) and a forelock.
            hgt = A.get('height', 0.07 if kind == 'horse' else 0.09)
            for k in range(6):
                s = k / 5
                y = 0.02 - nl * 1.02 * s
                r = N['r0'] + (N['r1'] - N['r0']) * s
                blob(neck, 1.0, (0, y, r * 0.92 + hgt * 0.35), scale=(0.025 if kind != 'horse' else 0.035, nl * 0.16, hgt), rot=(0, 0, 0), m=mt['mane'], name=f'mane{k}')
                if kind == 'horse':
                    blob(neck, 1.0, (0.03, y, r * 0.55), scale=(0.02, nl * 0.15, r * 0.7), rot=(0, 12, 0), m=mt['mane'], name=f'mane_fall{k}')
            sx_, sy_, sz_ = S['head']['skull']
            blob(head, 1.0, (0, -sy_ * 0.8, sz_ * 0.95), scale=(0.03, sy_ * 0.6, sz_ * 0.5), rot=(30, 0, 0), m=mt['mane'], name='forelock')

    def acc_udder(rig, S, col, mt):
        body = rig.joints['body']
        q = rig.q
        m = plain('udder_' + col, col, 0.6)
        ball(body, 1.0, (0, q['L'] * 0.25, -q['D'] * 0.52), scale=(0.1, 0.12, 0.08), m=m, name='udder')
        for sx in (-1, 1):
            for sy in (-1, 1):
                cone(body, 0.016, 0.06, (sx * 0.045, q['L'] * 0.25 + sy * 0.05, -q['D'] * 0.56), rot=(180, 0, 0), m=m, name=f'teat{sx}{sy}')

    def antler_tree(parent, side, spec, m, name):
        """An antler: a main beam through points with tines branching off at some of them."""
        beam = [V(side * x, y, z) for x, y, z in spec['beam']]
        rad = spec['r']
        radii = [rad * (1 - 0.65 * k / (len(beam) - 1)) for k in range(len(beam))]
        chain(parent, beam, radii, m, name=f'{name}_beam')
        for k, (at, d, length) in enumerate(spec.get('tines', ())):
            p = beam[at]
            dv = V(side * d[0], d[1], d[2]).normalized()
            M.rod(parent, p, p + dv * length, radii[at] * 0.75, m=m, r2=radii[at] * 0.2, seg=8, name=f'{name}_tine{k}')
        for k, (at, size, rot) in enumerate(spec.get('palms', ())):
            blob(parent, 1.0, tuple(beam[at]), scale=size, rot=(rot[0], side * rot[1], side * rot[2]), m=m, name=f'{name}_palm{k}')

    ANTLERS = {
        # beam: points from the skull outwards (x out, y back(+), z up); tines: (beam point, direction, length)
        'deer': dict(r=0.022, beam=[(0.04, 0.0, 0.0), (0.1, 0.04, 0.12), (0.16, 0.02, 0.26), (0.15, -0.06, 0.38), (0.1, -0.12, 0.46)],
                     tines=[(0, (0.1, -1.0, 0.6), 0.1), (2, (0.0, -0.6, 1.0), 0.14), (3, (-0.3, -0.2, 1.0), 0.12)]),
        'elk': dict(r=0.028, beam=[(0.04, 0.0, 0.0), (0.12, 0.08, 0.16), (0.2, 0.18, 0.34), (0.22, 0.26, 0.52), (0.18, 0.28, 0.68)],
                    tines=[(0, (0.1, -1.0, 0.4), 0.17), (1, (0.0, -1.0, 0.5), 0.16), (2, (0.1, -0.7, 0.9), 0.2), (3, (0.0, -0.5, 1.0), 0.18),
                           (4, (-0.2, -0.3, 1.0), 0.12)]),
        'moose': dict(r=0.026, beam=[(0.04, 0.0, 0.0), (0.12, 0.02, 0.05), (0.2, 0.04, 0.11)],
                      palms=[(2, (0.15, 0.13, 0.024), (12, -48, 0))],
                      tines=[(2, (0.3, -0.4, 1.0), 0.1), (2, (0.7, 0.1, 1.0), 0.1), (2, (1.0, 0.5, 0.6), 0.09), (2, (0.6, -0.9, 0.3), 0.08)]),
        'reindeer': dict(r=0.018, beam=[(0.03, 0.0, 0.0), (0.08, 0.08, 0.12), (0.12, 0.12, 0.3), (0.12, 0.04, 0.46), (0.09, -0.06, 0.52)],
                         tines=[(0, (0.0, -1.0, 0.3), 0.14), (2, (0.1, -0.8, 0.6), 0.12), (3, (0.2, -0.5, 0.9), 0.1), (4, (0.0, -0.3, 1.0), 0.08)],
                         palms=[(0, (0.015, 0.05, 0.04), (0, 0, 0))]),
        'fallow': dict(r=0.016, beam=[(0.04, 0.0, 0.0), (0.08, 0.03, 0.1), (0.12, 0.05, 0.2)],
                       palms=[(2, (0.025, 0.09, 0.1), (15, 0, 0))], tines=[(0, (0.1, -1.0, 0.5), 0.08), (1, (0.2, -0.8, 0.6), 0.06)]),
    }

    def acc_antlers(rig, S, A, mt):
        head = rig.joints['head']
        sc, (sx_, sy_, sz_) = rig.q['head_c'], rig.q['skull']
        spec = ANTLERS[A['kind']]
        s = A.get('size', 1.0)
        spec = dict(spec, r=spec['r'] * s, beam=[(x * s, y * s, z * s) for x, y, z in spec['beam']],
                    tines=[(a, d, l * s) for a, d, l in spec.get('tines', ())], palms=[(a, tuple(v * s for v in sz), rt) for a, sz, rt in spec.get('palms', ())])
        for side in (-1, 1):
            root = empty(f'antler{side}', head, tuple(sc + V(side * sx_ * 0.45, sy_ * 0.15, sz_ * 0.8)), (A.get('tilt', 10), 0, 0))
            ball(root, spec['r'] * 1.5, (0, 0, 0), m=mt['horn'], name=f'pedicle{side}')
            antler_tree(root, side, spec, mt['horn'], f'antler{side}')

    def spiral(turns, r0, r1, out, start=0.0, up=1.0, n=10):
        """Points of a horn curling round in the side plane (y, z), moving out along x."""
        pts = []
        for k in range(n + 1):
            t = k / n
            a = start + turns * math.tau * t
            r = r0 + (r1 - r0) * t
            pts.append((out * t, r * math.sin(a) - r0 * math.sin(start), up * (r * math.cos(a) - r0 * math.cos(start))))
        return pts

    HORNS = {
        # points for the left horn (x out, y back, z up) from its root on the skull, base radius, tip radius
        'cow': ([(0, 0, 0), (0.06, 0.0, 0.015), (0.105, -0.01, 0.055), (0.12, -0.03, 0.1)], 0.022, 0.005),
        'bull': ([(0, 0, 0), (0.07, 0.0, 0.0), (0.12, -0.03, 0.04), (0.13, -0.07, 0.085)], 0.03, 0.006),
        'ox': ([(0, 0, 0), (0.1, 0.0, 0.01), (0.2, -0.02, 0.06), (0.27, -0.05, 0.13)], 0.03, 0.006),
        'buffalo': ([(0, 0, 0), (0.07, 0.02, -0.01), (0.14, 0.01, -0.07), (0.2, -0.03, -0.05), (0.22, -0.06, 0.04)], 0.05, 0.008),
        'bison': ([(0, 0, 0), (0.05, 0.0, 0.0), (0.08, -0.01, 0.05)], 0.026, 0.006),
        'wildebeest': ([(0, 0, 0), (0.08, 0.0, -0.025), (0.13, -0.01, 0.01), (0.13, -0.03, 0.09)], 0.026, 0.005),
        'goat': ([(0, 0, 0), (0.015, 0.04, 0.07), (0.035, 0.11, 0.11), (0.05, 0.18, 0.1)], 0.018, 0.004),
        'ibex': ([(0, 0, 0), (0.015, 0.06, 0.1), (0.03, 0.17, 0.16), (0.05, 0.27, 0.12), (0.06, 0.31, 0.05)], 0.024, 0.006),
        'impala': ([(0, 0, 0), (0.03, 0.05, 0.1), (0.07, 0.06, 0.2), (0.05, 0.02, 0.29), (0.06, -0.02, 0.35)], 0.017, 0.004),
        'gazelle': ([(0, 0, 0), (0.015, 0.035, 0.08), (0.03, 0.04, 0.15), (0.03, 0.01, 0.2)], 0.012, 0.003),
        'ram': (spiral(1.05, 0.085, 0.045, 0.11, start=-0.4), 0.034, 0.012),
        'ossicone': ([(0, 0, 0), (0.0, 0.01, 0.1)], 0.022, 0.018),
        'stub': ([(0, 0, 0), (0.01, 0.01, 0.05)], 0.016, 0.004),
    }

    def acc_horns(rig, S, A, mt):
        head = rig.joints['head']
        sc, (sx_, sy_, sz_) = rig.q['head_c'], rig.q['skull']
        pts, r0, r1 = HORNS[A['kind']]
        s = A.get('size', 1.0)
        ax, ay, az = A.get('at', (0.55, 0.15, 0.75))
        m = mt['horn']
        for side in (-1, 1):
            root = empty(f'horn{side}', head, tuple(sc + V(side * sx_ * ax, sy_ * ay, sz_ * az)), (A.get('tilt', 0), 0, 0))
            P = [V(side * x * s, y * s, z * s) for x, y, z in pts]
            n = len(P)
            radii = [r0 * s + (r1 - r0) * s * k / (n - 1) for k in range(n)]
            chain(root, P, radii, m, name=f'horn{side}')
            ball(root, radii[0] * 1.05, (0, 0, 0), m=m, name=f'horn_base{side}')
            if A['kind'] == 'ossicone':
                ball(root, r1 * s * 1.3, tuple(P[-1]), m=mt['nose'], name=f'ossicone_tip{side}')
            if A.get('rings'):
                for k in range(1, n - 1):
                    ball(root, radii[k] * 1.18, tuple(P[k]), scale=(1, 1, 0.6), m=m, name=f'horn_ring{side}{k}')
        if A.get('boss'):
            ball(head, sx_ * 0.62 * s, tuple(sc + V(0, sy_ * ay, sz_ * az)), scale=(1.3, 0.75, 0.45), m=m, name='horn_boss')

    def acc_nose_horns(rig, S, A, mt):
        """Rhinoceros horns standing on the snout."""
        head = rig.joints['head']
        base, fwd, tip = rig.q['muzzle_base'], rig.q['muzzle_fwd'], rig.q['tip']
        mh = S['head']['muzzle'][2]
        for k, (t, h, r, lean) in enumerate(A.get('horns', ((0.85, 0.3, 0.07, 18), (0.45, 0.13, 0.05, 8)))):
            p = base + (tip - base) * t + V(0, 0, mh * 0.3)
            cone(head, r, h, tuple(p), rot=(-lean, 0, 0), m=mt['horn'], r2=r * 0.08, scale=(0.85, 1, 1), name=f'nose_horn{k}')

    def acc_tusks(rig, S, A, mt):
        head = rig.joints['head']
        base, fwd, tip = rig.q['muzzle_base'], rig.q['muzzle_fwd'], rig.q['tip']
        mw, mh = S['head']['muzzle'][1], S['head']['muzzle'][2]
        kind = A['kind']
        m = mt['teeth'] if kind != 'elephant' else plain('ivory', '#e9dfc4', 0.4)
        s = A.get('size', 1.0)
        for side in (-1, 1):
            if kind == 'elephant':
                p0 = base + (tip - base) * 0.15 + V(side * mw * 0.32, 0, -mh * 0.25)
                P = [p0, p0 + V(side * 0.02, -0.08, -0.16) * s, p0 + V(side * 0.04, -0.2, -0.24) * s, p0 + V(side * 0.05, -0.33, -0.2) * s]
                chain(head, P, [0.035 * s, 0.032 * s, 0.026 * s, 0.01 * s], m, name=f'tusk{side}')
            elif kind == 'boar':
                p0 = base + (tip - base) * 0.72 + V(side * mw * 0.42, 0, -mh * 0.15)
                P = [p0, p0 + V(side * 0.02, 0.005, 0.03) * s, p0 + V(side * 0.03, 0.03, 0.06) * s]
                chain(head, P, [0.012 * s, 0.01 * s, 0.003 * s], m, name=f'tusk{side}')
            elif kind == 'walrus':
                p0 = base + (tip - base) * 0.75 + V(side * mw * 0.18, 0, -mh * 0.3)
                P = [p0, p0 + V(side * 0.01, -0.02, -0.15) * s, p0 + V(side * 0.015, 0.0, -0.32) * s]
                chain(head, P, [0.02 * s, 0.017 * s, 0.006 * s], m, name=f'tusk{side}')
            elif kind == 'hippo':
                p0 = base + (tip - base) * 0.85 + V(side * mw * 0.35, 0, -mh * 0.35)
                cone(head, 0.02 * s, 0.07 * s, tuple(p0), rot=(10, 0, 0), m=m, name=f'tusk{side}')

    def acc_trunk(rig, S, A, mt):
        """An elephant's (or tapir's) trunk: a chain of joints hanging from the end of the snout."""
        head = rig.joints['head']
        tip = rig.q['tip']
        n = A.get('segs', 5)
        length = A['len']
        r0, r1 = A['r'], A['r'] * A.get('taper', 0.45)
        sl = length / n
        j = rig.joint
        t = j('trunk0', head, tuple(tip + V(0, 0.01, -0.01)), (A.get('angle', 15), 0, 0))
        for k in range(n):
            ra = r0 + (r1 - r0) * k / n
            rb = r0 + (r1 - r0) * (k + 1) / n
            E.limb(t, sl * 1.05, ra, rb, mt['muzzle'], f'trunk{k}')
            ball(t, ra, (0, 0, 0), m=mt['muzzle'], name=f'trunk_knot{k}')
            if k < n - 1:
                t = j(f'trunk{k + 1}', t, (0, 0, -sl), (A.get('curl', -4), 0, 0))
        ball(t, r1 * 1.25, (0, 0, -sl), scale=(1, 1, 0.7), m=mt['muzzle'], name='trunk_tip')
        rig.q['trunk_segs'] = n
        rig.q['nose_tip'] = empty('trunk_end', t, (0, 0, -sl - r1))

    def acc_hump(rig, S, A, mt):
        """Humps on the back: one (dromedary) or two (camel)."""
        q = rig.q
        L, D = q['L'], q['D']
        for k, (y, size) in enumerate(A['at']):
            part = rig.joints['chest'] if y < 0 else rig.joints['body']
            off = -L * 0.24 if y < 0 else 0
            ball(part, 1.0, (0, y * L - off, D * 0.3 + size * 0.2), scale=(D * 0.44, L * 0.23 * A.get('long', 1.0), size * 0.9), m=mt['extra'] if A.get('own') else mt['trunk'],
                 name=f'hump{k}')

    def acc_beard(rig, S, A, mt):
        head = rig.joints.get('jaw') or rig.joints['head']
        jl = S['head']['muzzle'][0] * S['head'].get('jaw', 0.85)
        blob(head, 1.0, (0, -jl * A.get('at', 0.7), -A['len'] * 0.45), scale=(A.get('w', 0.03), 0.035, A['len'] * 0.55), rot=(-12, 0, 0), m=mt['mane'], name='beard')

    def acc_wool(rig, S, A, mt):
        """A woolly fleece: a fuller body with a lumpy outline."""
        import random
        q = rig.q
        L, D, W = q['L'], q['D'], q['W']
        rnd = random.Random(7)
        m = mt['extra']
        f = A.get('fat', 1.15)
        ball(rig.joints['chest'], 1.0, (0, -L * 0.03, D * 0.02), scale=(W / 2 * f, L * 0.27 * f, D / 2 * f), m=m, name='wool_chest')
        ball(rig.joints['body'], 1.0, (0, 0.02 * L, 0), scale=(W / 2 * f * 1.02, L * 0.33 * f, D / 2 * f * 1.02), m=m, name='wool_body')
        ball(rig.joints['rump'], 1.0, (0, L * 0.03, 0), scale=(W / 2 * f, L * 0.25 * f, q['Dr'] / 2 * f * 1.05), m=m, name='wool_rump')
        for k in range(A.get('lumps', 26)):
            y = rnd.uniform(-0.48, 0.48) * L
            a = rnd.uniform(-0.25, 1.25) * math.pi
            p = (math.cos(a) * W / 2 * f * 0.92, y, math.sin(a) * D / 2 * f * 0.92)
            p = tuple(c * 0.9 for c in p)  # half sunk, so the fleece is lumpy rather than spotted
            ball(rig.joints['body'], D * rnd.uniform(0.09, 0.13), p, m=m, name=f'wool_lump{k}')
        if A.get('neck'):
            N = S['neck']
            nf = A.get('neck_fat', 1.3)
            loft(rig.joints['neck'], [(0.05, 0, N['r0'] * nf, N['r0'] * nf), (-N['len'] * 0.55, 0, N['r1'] * nf * 1.12, N['r1'] * nf * 1.12),
                                      (-N['len'] * 0.85, 0, N['r1'] * nf, N['r1'] * nf)], m, name='wool_neck')
        if A.get('cap'):
            sc, (sx_, sy_, sz_) = q['head_c'], q['skull']
            ball(rig.joints['head'], 1.0, tuple(sc + V(0, sy_ * 0.1, sz_ * 0.5)), scale=(sx_ * 1.05, sy_ * 0.9, sz_ * 0.75), m=m, name='wool_cap')

    def acc_shaggy(rig, S, A, mt):
        """Long coat over the front: shoulders, neck and head (bison, musk-ox style)."""
        q = rig.q
        L, D, W = q['L'], q['D'], q['W']
        m = mt['mane']
        f = A.get('size', 1.0)
        ball(rig.joints['chest'], 1.0, (0, -L * 0.02, D * 0.12 * f), scale=(W / 2 * 1.2 * f, L * 0.3, D / 2 * 1.25 * f), m=m, name='shag_chest')
        N = S['neck']
        loft(rig.joints['neck'], [(0.08, 0, N['r0'] * 1.4 * f, N['r0'] * 1.5 * f), (-N['len'] * 0.7, -0.02, N['r1'] * 1.6 * f, N['r1'] * 1.8 * f),
                                  (-N['len'] * 1.05, -0.02, N['r1'] * 1.3 * f, N['r1'] * 1.4 * f)], m, name='shag_neck')
        sc, (sx_, sy_, sz_) = q['head_c'], q['skull']
        ball(rig.joints['head'], 1.0, tuple(sc + V(0, sy_ * 0.2, sz_ * 0.25)), scale=(sx_ * 1.3 * f, sy_ * 1.0, sz_ * 1.25 * f), m=m, name='shag_head')
        if A.get('legs'):
            for name in ('FR', 'FL'):
                ball(rig.joints['leg' + name], 1.0, (0, 0, -0.12), scale=(0.1 * f, 0.12 * f, 0.2 * f), m=m, name=f'shag_leg{name}')

    def acc_spines(rig, S, A, mt):
        """Spines or quills over the back, pointing out and back."""
        import random
        q = rig.q
        rnd = random.Random(A.get('seed', 5))
        parts = [('chest', (0, -q['L'] * 0.04, 0), (q['W'] / 2, q['L'] * 0.25, q['D'] / 2)),
                 ('body', (0, q['L'] * 0.02, 0), (q['W'] / 2, q['L'] * 0.3, q['D'] / 2)),
                 ('rump', (0, q['L'] * 0.02, 0), (q['W'] / 2, q['L'] * 0.24, q['Dr'] / 2))]
        n = A.get('n', 60)
        ln = A.get('len', 0.25)
        ms = [mt['extra'], mt['extra2']]
        for k in range(n):
            part, c, r = parts[k % 3]
            d = V(rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(0.0, 1.1) + A.get('low', 0))
            if d.length < 0.2:
                continue
            p = Vector(E.on_ellipsoid(c, r, d))
            nrm = (p - V(*c)).normalized()
            dirv = (nrm + V(0, A.get('back', 0.9), 0)).normalized()
            rot = dirv.to_track_quat('Z', 'Y').to_euler()
            e = empty(f'spine_at{k}', rig.joints[part], tuple(p - nrm * 0.02))
            e.rotation_euler = rot
            cyl(e, A.get('r', 0.025), ln * rnd.uniform(0.75, 1.15), (0, 0, ln * 0.5), m=ms[k % 2] if A.get('tipped', True) else ms[0], r2=0.002, seg=6, axis='Z',
                name=f'spine{k}')
        if A.get('coat'):
            for part, c, r in parts:
                ball(rig.joints[part], 1.0, c, scale=tuple(v * 1.08 for v in r), m=mt['extra'], name=f'spine_coat{part}')

    def acc_shell(rig, S, A, mt):
        """Armadillo bands: domes over the back in rows."""
        q = rig.q
        L, D, W = q['L'], q['D'], q['W']
        n = A.get('bands', 9)
        for k in range(n):
            t = k / (n - 1)
            y = -L * 0.52 + L * 1.04 * t
            part = 'chest' if t < 0.33 else 'body' if t < 0.66 else 'rump'
            off = {'chest': -L * 0.24, 'body': 0, 'rump': L * 0.26}[part]
            oz = q['rz'] if part == 'rump' else 0
            w = math.sin(math.pi * (0.12 + 0.76 * t)) ** 0.5
            ball(rig.joints[part], 1.0, (0, y - off, -oz + D * 0.05), scale=(W / 2 * 1.12 * w + 0.01, L * 0.075, D / 2 * 1.08 * w + 0.02),
                 m=mt['extra'] if k % 2 else mt['extra2'], name=f'band{k}')

    def acc_marks(rig, S, A, mt):
        """Patches of colour lying on the surface: face masks, eye patches, stripes along the back..."""
        q = rig.q
        surfaces = {
            'skull': ('head', q['head_c'], q['skull']),
            'chest': ('chest', (0, -q['L'] * 0.04, 0), (q['W'] / 2, q['L'] * 0.25, q['D'] / 2)),
            'belly': ('body', (0, q['L'] * 0.02, q['D'] / 2 - q['D'] / 2 * S['belly']), (q['W'] / 2 * 0.94, q['L'] * 0.3, q['D'] / 2 * S['belly'])),
            'rump': ('rump', (0, q['L'] * 0.02, 0), (q['W'] / 2 * S.get('rumpW', 0.95), q['L'] * 0.24, q['Dr'] / 2)),
        }
        for k, mk in enumerate(A):
            part, c, r = surfaces[mk['on']]
            m = coat_mat(f'mark_{mk["color"]}', mk['color'], rough=0.8)
            for side in ((-1, 1) if mk.get('mirror', True) and mk['dir'][0] != 0 else (1,)):
                d = (mk['dir'][0] * side, mk['dir'][1], mk['dir'][2])
                p = Vector(E.on_ellipsoid(tuple(c), tuple(r), d))
                nrm = (p - Vector(c)).normalized()
                p = p - nrm * mk.get('sink', 0.4) * min(mk['size'])
                rot = mk.get('rot', (0, 0, 0))
                blob(rig.joints[part], 1.0, tuple(p), scale=mk['size'], rot=(rot[0], rot[1] * side, rot[2] * side), m=m, name=f'mark{k}_{side}')

    def acc_foam(rig, S, A, mt):
        """Froth round the mouth (rabid animals)."""
        import random
        rnd = random.Random(3)
        m = plain('foam', '#f2f0ea', 0.6)
        base, tip = rig.q['muzzle_base'], rig.q['tip']
        mw, mh = S['head']['muzzle'][1], S['head']['muzzle'][2]
        for k in range(10):
            t = rnd.uniform(0.3, 1.0)
            sx = rnd.choice((-1, 1))
            p = base + (tip - base) * t + V(sx * mw * 0.42, 0, -mh * 0.25)
            ball(rig.joints['head'] if k % 2 else rig.joints['jaw'], mw * rnd.uniform(0.07, 0.12), tuple(p if k % 2 else V(sx * mw * 0.35, -(tip - base).length * t * 0.8, 0.0)),
                 m=m, name=f'foam{k}')

    def acc_lumps(rig, S, A, mt):
        """Growths or sores scattered over the body."""
        import random
        q = rig.q
        rnd = random.Random(A.get('seed', 11))
        parts = [('chest', (0, -q['L'] * 0.04, 0), (q['W'] / 2, q['L'] * 0.25, q['D'] / 2)),
                 ('body', (0, q['L'] * 0.02, q['D'] / 2 - q['D'] / 2 * S['belly']), (q['W'] / 2 * 0.94, q['L'] * 0.3, q['D'] / 2 * S['belly'])),
                 ('rump', (0, q['L'] * 0.02, 0), (q['W'] / 2, q['L'] * 0.24, q['Dr'] / 2))]
        ms = [coat_mat(f'lump_{c}', c, rough=0.5) for c in A['colors']]
        for k in range(A.get('n', 12)):
            part, c, r = parts[k % 3]
            d = (rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.3, 1))
            p = Vector(E.on_ellipsoid(c, r, d))
            ball(rig.joints[part], q['D'] * rnd.uniform(*A.get('size', (0.06, 0.12))), tuple(p), m=ms[k % len(ms)], name=f'lump{k}')

    def acc_ridge(rig, S, A, mt):
        """A crest of stiff hair (or spikes) along the spine."""
        q = rig.q
        L, D = q['L'], q['D']
        h = A.get('h', 0.08)
        m = mt['mane']
        n = A.get('n', 9)
        for k in range(n):
            t = k / (n - 1)
            y = -L * 0.5 + L * 0.95 * t
            part = 'chest' if t < 0.35 else 'body' if t < 0.65 else 'rump'
            off = {'chest': -L * 0.24, 'body': 0, 'rump': L * 0.26}[part]
            oz = q['rz'] if part == 'rump' else 0
            hh = h * (1.0 - 0.6 * t) if A.get('taper', True) else h
            if A.get('spikes'):
                cone(rig.joints[part], 0.03, hh * 1.6, (0, y - off, D * 0.45 - oz * 0), rot=(-35, 0, 0), m=mt['horn'], name=f'ridge{k}')
            else:
                blob(rig.joints[part], 1.0, (0, y - off, D * 0.47 + hh * 0.3 - (oz * 0)), scale=(0.025, L * 0.07, hh), rot=(-20, 0, 0), m=m, name=f'ridge{k}')

    ACCESSORIES = {'foam': acc_foam, 'lumps': acc_lumps, 'ridge': acc_ridge, 'mane': acc_mane, 'udder': acc_udder, 'antlers': acc_antlers, 'horns': acc_horns, 'nose_horns': acc_nose_horns, 'tusks': acc_tusks,
                   'trunk': acc_trunk, 'hump': acc_hump, 'beard': acc_beard, 'wool': acc_wool, 'shaggy': acc_shaggy, 'spines': acc_spines, 'shell': acc_shell,
                   'marks': acc_marks}

    # ----------------------------------------------------------------- quadruped: poses

    def add(*poses):
        """Poses added together: angles and offsets sum; shown parts, levelled joints, IK and legs collect."""
        out = {}
        for p in poses:
            for k, v in p.items():
                if k in ('show', 'level'):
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

    def paws(q, shift=None, z=None, curl=None, fold=None, spread=1.0):
        """Every paw at its resting spot, moved by shift[(dx, dy)], raised by z."""
        out = {}
        for name, (x, y) in q['paws'].items():
            dx, dy = (shift or {}).get(name, (0, 0))
            bf = q['fold'][0 if name[0] == 'F' else 1]
            out[name] = ((x * spread + dx, y + dy, q['pz'] + (z or {}).get(name, 0)), (curl or {}).get(name, 0), bf + (fold or {}).get(name, 0))
        return {'legs': out}

    GAITS = {
        # phase of each foot in the cycle, the part of the cycle it is on the ground, a shift of the frames
        'gallop': ({'FL': 0.0, 'FR': 0.1, 'HL': 0.5, 'HR': 0.6}, 0.45, 0.0),
        'bound': ({'FL': 0.0, 'FR': 0.06, 'HL': 0.5, 'HR': 0.56}, 0.42, 0.0),
        'trot': ({'FL': 0.0, 'HR': 0.0, 'FR': 0.5, 'HL': 0.5}, 0.5, 0.0),
        'waddle': ({'FL': 0.0, 'HR': 0.0, 'FR': 0.5, 'HL': 0.5}, 0.5, 0.0),
        'walk': ({'HL': 0.0, 'FL': 0.25, 'HR': 0.5, 'FR': 0.75}, 0.75, 0.125),
        'amble': ({'HL': 0.0, 'FL': 0.2, 'HR': 0.5, 'FR': 0.7}, 0.62, 0.125),
        'pace': ({'FL': 0.0, 'HL': 0.0, 'FR': 0.5, 'HR': 0.5}, 0.5, 0.0),
    }

    def gait(q, G, k):
        phases, duty, off = GAITS[G['kind']]
        S = G['stride']
        lift = G['lift']
        shift, z, curl, fold = {}, {}, {}, {}
        for name, ph in phases.items():
            front = name[0] == 'F'
            t = (k / 4 + ph + off) % 1.0
            if t < duty:
                shift[name] = (0, -S / 2 + S * t / duty)
            else:
                u = (t - duty) / (1 - duty)
                s = math.sin(math.pi * u)
                shift[name] = (0, S / 2 - S * u)
                z[name] = lift * (1.0 if front else 0.75) * s
                curl[name] = (G.get('curl', 60) if front else 35) * s
                fold[name] = (G.get('fold', 50) if front else 25) * s
        return paws(q, shift, z=z, curl=curl, fold=fold)

    def body_motion(kind, k, G):
        """The back, head and tail moving with the legs."""
        a = G.get('flex', 1.0)
        if kind in ('gallop', 'bound'):
            f = [{'@body': (0, 0, -0.03), 'chest': (-6 * a, 0, 0), 'rump': (6 * a, 0, 0), 'neck': (6, 0, 0), 'head': (-4, 0, 0)},
                 {'@body': (0, 0, -0.05), 'body': (4 * a, 0, 0), 'neck': (-3, 0, 0), 'head': (2, 0, 0)},
                 {'@body': (0, 0, 0.0), 'chest': (9 * a, 0, 0), 'rump': (-10 * a, 0, 0), 'neck': (-8, 0, 0), 'head': (5, 0, 0)},
                 {'@body': (0, 0, 0.01), 'body': (-4 * a, 0, 0), 'neck': (2, 0, 0), 'head': (-2, 0, 0)}]
            return add(f[k], {'tail0': (14 + 6 * (k % 2), 0, 0)})
        if kind in ('trot', 'pace'):
            up = 0.02 if k % 2 else 0.0
            return {'@body': (0, 0, up), 'neck': (2 * (k % 2), 0, 0), 'tail0': (6, 0, 0)}
        if kind == 'waddle':
            side = (1, 0, -1, 0)[k]
            return {'root': (0, 5 * side, 0), 'body': (0, 0, 4 * side), 'head': (0, 0, -5 * side), '@body': (0, 0, 0.015 * (k % 2))}
        if kind in ('walk', 'amble'):
            side = (1, 0, -1, 0)[k]
            roll = 4 if kind == 'amble' else 1.5
            return {'body': (0, roll * side, 2 * side), 'neck': (3 * (k % 2), 0, -3 * side), 'head': (-2 * (k % 2), 0, 0), '@body': (0, 0, 0.01 * (k % 2))}
        return {}

    def quad_frames(rig, S):
        q = rig.q
        G = S['gait']
        idle_head = S.get('idle', {})
        stance = add({'jaw': (S['head'].get('jaw_rest', 0), 0, 0)}, idle_head)
        frames = {'idle': add(stance, paws(q))}
        for k in range(4):
            frames[f'walk{k}'] = add(stance, body_motion(G['kind'], k, G), gait(q, G, k))
        frames.update(ATTACKS[S.get('attack', 'bite')](rig, S, stance))
        frames['pain'] = add(stance, {'@body': (0, 0.04, -0.04), 'body': (-5, 4, 0), 'neck': (-18, 0, 10), 'head': (-12, 0, 0), 'jaw': (24, 0, 0), 'tail0': (-8, 0, 0)},
                             paws(q, {'FR': (-0.02, 0.05), 'FL': (0.02, 0.04)}, z={'FL': 0.06}, curl={'FL': 30}, spread=1.15))
        frames.update(quad_deaths(rig, S, stance))
        gz = S.get('graze')
        if gz:
            g0, g1 = GRAZES[gz](rig, S, stance)
            frames['graze0'] = g0
            frames['graze1'] = g1
        return frames

    def att_pounce(rig, S, st):
        q = rig.q
        L = q['L']
        return {
            'attack0': add(st, {'@body': (0, 0.04, -0.16), 'body': (5, 0, 0), 'rump': (-6, 0, 0), 'neck': (20, 0, 0), 'head': (-26, 0, 0), 'jaw': (14, 0, 0), 'tail0': (20, 0, 0)},
                           paws(q, {'FR': (-0.03, -0.08), 'FL': (0.03, -0.08), 'HR': (0, -0.12), 'HL': (0, -0.12)}, spread=1.1)),
            'attack1': add(st, {'@body': (0, -0.05, 0.08), 'body': (-18, 0, 0), 'neck': (-6, 0, 0), 'head': (6, 0, 0), 'jaw': (46, 0, 0), 'tail0': (34, 0, 0)},
                           paws(q, {'FR': (-0.07, -L * 0.2), 'FL': (0.07, -L * 0.2), 'HR': (0, 0.16), 'HL': (0, 0.18)},
                                z={'FR': 0.42, 'FL': 0.42, 'HR': 0.02}, curl={'FR': -30, 'FL': -30, 'HR': 50, 'HL': 60}, fold={'HR': 20, 'HL': 25})),
            'attack2': add(st, {'@body': (0, -0.04, -0.07), 'body': (10, 0, 0), 'neck': (8, 0, 0), 'head': (-6, 0, 0), 'jaw': (24, 0, 0), 'tail0': (16, 0, 0)},
                           paws(q, {'FR': (-0.05, -0.16), 'FL': (0.05, -0.16), 'HR': (0, 0.05), 'HL': (0, 0.05)}, z={'HR': 0.08, 'HL': 0.06},
                                curl={'HR': 30, 'HL': 30}, fold={'HR': 15, 'HL': 15})),
        }

    def att_bite(rig, S, st):
        q = rig.q
        return {
            'attack0': add(st, {'@body': (0, 0.05, -0.1), 'body': (4, 0, 0), 'neck': (14, 0, 0), 'head': (-16, 0, 0), 'jaw': (22, 0, 0), 'tail0': (-10, 0, 0)},
                           paws(q, {'FR': (-0.02, -0.04), 'FL': (0.02, -0.06), 'HR': (0, -0.05), 'HL': (0, -0.04)}, spread=1.15)),
            'attack1': add(st, {'@body': (0, -0.1, -0.02), 'body': (-4, 0, 0), 'neck': (-4, 0, 0), 'head': (-10, 0, 0), 'jaw': (48, 0, 0), 'tail0': (10, 0, 0)},
                           paws(q, {'FR': (-0.03, -0.14), 'FL': (0.03, -0.08), 'HR': (0, 0.04), 'HL': (0, 0.02)}, z={'FR': 0.08}, curl={'FR': 30}, spread=1.1)),
            'attack2': add(st, {'@body': (0, -0.04, -0.05), 'neck': (6, 0, 0), 'head': (-4, 0, 0), 'jaw': (16, 0, 0)},
                           paws(q, {'FR': (-0.02, -0.08), 'FL': (0.02, -0.06)}, spread=1.1)),
        }

    def att_gore(rig, S, st):
        q = rig.q
        return {
            'attack0': add(st, {'@body': (0, 0.06, -0.06), 'body': (6, 0, 0), 'neck': (34, 0, 0), 'head': (24, 0, 0), 'tail0': (20, 0, 0)},
                           paws(q, {'FR': (-0.02, -0.12), 'FL': (0.02, -0.1), 'HR': (0, 0.06), 'HL': (0, 0.08)}, spread=1.12)),
            'attack1': add(st, {'@body': (0, -0.14, 0.0), 'body': (-3, 0, 0), 'neck': (14, 0, 0), 'head': (-18, 0, 0), 'jaw': (6, 0, 0), 'tail0': (28, 0, 0)},
                           paws(q, {'FR': (-0.02, -0.22), 'FL': (0.02, -0.12), 'HR': (0, -0.06), 'HL': (0, 0.0)}, z={'FR': 0.06}, curl={'FR': 30}, spread=1.08)),
            'attack2': add(st, {'@body': (0, -0.06, -0.02), 'neck': (20, 0, 0), 'head': (6, 0, 0), 'tail0': (12, 0, 0)},
                           paws(q, {'FR': (-0.02, -0.14), 'FL': (0.02, -0.12)}, spread=1.08)),
        }

    def att_rear(rig, S, st):
        """Rears up on the hind legs, then strikes down with the front ones."""
        q = rig.q
        L = q['L']
        up = S.get('rear_up', 1.0)
        return {
            'attack0': add(st, {'@body': (0, L * 0.18 * up, 0.28 * up), 'body': (-38 * up, 0, 0), 'neck': (-6, 0, 0), 'head': (18, 0, 0), 'jaw': (18, 0, 0), 'tail0': (-6, 0, 0)},
                           paws(q, {'FR': (-0.04, -0.12 + L * 0.1), 'FL': (0.04, -0.06 + L * 0.1), 'HR': (0, -0.06), 'HL': (0, -0.04)},
                                z={'FR': 0.62 * up, 'FL': 0.56 * up}, curl={'FR': 70, 'FL': 80}, fold={'FR': 70, 'FL': 80})),
            'attack1': add(st, {'@body': (0, -0.02, 0.12 * up), 'body': (-18 * up, 0, 0), 'neck': (6, 0, 0), 'head': (8, 0, 0), 'jaw': (26, 0, 0)},
                           paws(q, {'FR': (-0.04, -0.3), 'FL': (0.04, -0.22), 'HR': (0, -0.02)}, z={'FR': 0.24 * up, 'FL': 0.3 * up}, curl={'FR': 10, 'FL': 30},
                                fold={'FR': 10, 'FL': 30})),
            'attack2': add(st, {'@body': (0, -0.08, -0.04), 'body': (6, 0, 0), 'neck': (10, 0, 0), 'head': (2, 0, 0), 'jaw': (12, 0, 0)},
                           paws(q, {'FR': (-0.03, -0.24), 'FL': (0.03, -0.2)}, spread=1.06)),
        }

    ATTACKS = {'pounce': att_pounce, 'bite': att_bite, 'gore': att_gore, 'rear': att_rear}

    def quad_deaths(rig, S, st):
        q = rig.q
        slump = {'legFR': (30, 0, -20), 'kneeFR': (-40, 0, 0), 'legFL': (10, 0, 10), 'kneeFL': (-60, 0, 0),
                 'legHR': (-30, 0, -15), 'kneeHR': (50, 0, 0), 'legHL': (-10, 0, 10), 'kneeHL': (70, 0, 0)}
        lie = {'legFR': (-20, 0, -10), 'kneeFR': (-20, 0, 0), 'wristFR': (-15, 0, 0), 'legFL': (30, 0, 15), 'kneeFL': (-35, 0, 0), 'wristFL': (-20, 0, 0),
               'legHR': (20, 0, -10), 'kneeHR': (30, 0, 0), 'wristHR': (-30, 0, 0), 'legHL': (-25, 0, 10), 'kneeHL': (40, 0, 0), 'wristHL': (-35, 0, 0)}
        drop = -q['z0'] * 0.25
        return {
            'death0': add(st, {'@body': (0, 0.05, 0.02), 'body': (-12, 0, 0), 'neck': (-28, 0, 0), 'head': (-12, 0, 0), 'jaw': (36, 0, 0), 'tail0': (-12, 0, 0)},
                          paws(q, {'FR': (0, 0.1), 'FL': (0, 0.08)}, z={'FR': 0.1, 'FL': 0.07}, curl={'FR': 40, 'FL': 40})),
            'death1': add({'root': (0, 35, 30), '@body': (0, 0, drop), 'neck': (14, 0, 0), 'head': (10, 0, 0), 'jaw': (28, 0, 0), 'tail0': (-10, 0, 0)}, slump),
            'death2': add({'root': (0, 70, 60), '@body': (0, 0, drop * 0.8), 'neck': (20, 0, 8), 'head': (6, 0, 0), 'jaw': (22, 0, 0)}, slump),
            'death3': add({'root': (0, 88, 75), '@body': (0, 0, drop * 0.6), 'neck': (24, 0, 10), 'head': (4, 0, 0), 'jaw': (18, 0, 0), 'tail0': (16, 0, 0), 'show': ('pool',)}, lie),
            'death4': add({'root': (0, 90, 78), '@body': (0, 0, drop * 0.6), 'neck': (26, 0, 12), 'head': (4, 0, 0), 'jaw': (14, 0, 0), 'tail0': (18, 0, 0), 'show': ('pool',)}, lie),
        }

    def leg_miss(rig, pose):
        """How far the worst leg falls short of its spot in a pose just applied."""
        worst = 0.0
        for name, spec in pose.get('legs', {}).items():
            T = rig.where(('ground', spec[0]))
            worst = max(worst, (rig.joints['paw' + name].matrix_world.translation - T).length)
        return worst

    def quiet(fn, *a):
        import contextlib
        import io
        with contextlib.redirect_stdout(io.StringIO()):
            return fn(*a)

    def reach_ground(rig, base, target=0.04, body_pitch=(0, 5, 10), chest_drop=(0.0, 0.06, 0.12)):
        """Find how far the neck and head must bend (and the front end dip) for the nose to touch the ground."""
        def search():
            best = None
            for bp in body_pitch:
                for cd in chest_drop:
                    for nk in range(0, 125, 5):
                        for hd in (0, 15, 30, 45):
                            pose = add(base, {'body': (bp, 0, 0), '@body': (0, 0, -cd), 'neck': (nk, 0, 0), 'head': (hd, 0, 0)})
                            try:
                                rig.apply(pose)
                            except RuntimeError:
                                continue
                            z = rig.q['nose_tip'].matrix_world.translation.z
                            cost = abs(z - target) * 10 + nk * 0.004 + hd * 0.006 + bp * 0.01 + cd * 0.4 + leg_miss(rig, pose) * 40
                            if z < target * 0.4:
                                cost += 5
                            if best is None or cost < best[0]:
                                best = (cost, bp, cd, nk, hd)
            return best
        return quiet(search)[1:]

    def graze_graze(rig, S, st):
        q = rig.q
        base = add(st, paws(q, {'FL': (0, -0.08)}))
        bp, cd, nk, hd = reach_ground(rig, base)
        g = add(base, {'body': (bp, 0, 0), '@body': (0, 0, -cd), 'neck': (nk, 0, 0), 'head': (hd, 0, 0), 'tail0': (-4, 0, 0)})
        return g, add(g, {'neck': (-3, 0, 4), 'head': (-4, 0, 0), 'jaw': (14, 0, 0), 'tail0': (8, 0, 6)})

    def graze_sniff(rig, S, st):
        q = rig.q
        base = add(st, paws(q, {'FR': (0, -0.06)}), {'tail0': (12, 0, 0)})
        bp, cd, nk, hd = reach_ground(rig, base, target=0.08)
        g = add(base, {'body': (bp, 0, 0), '@body': (0, 0, -cd), 'neck': (nk, 0, 0), 'head': (hd, 0, 0)})
        return g, add(g, {'neck': (-4, 0, 10), 'head': (-6, 0, -8), 'tail0': (6, 0, 10)})

    def graze_root(rig, S, st):
        q = rig.q
        base = add(st, paws(q, {'FL': (0, -0.04)}))
        bp, cd, nk, hd = reach_ground(rig, base, target=0.02)
        g = add(base, {'body': (bp, 0, 0), '@body': (0, 0, -cd), 'neck': (nk, 0, 0), 'head': (hd, 0, 0)})
        return g, add(g, {'neck': (-6, 0, 8), 'head': (-8, 0, -6), 'jaw': (10, 0, 0)})

    def graze_rest(rig, S, st):
        """Lying down, head up; then head turned and lowered."""
        q = rig.q
        z0, D = q['z0'], q['D']
        down = -(z0 - D * 0.5) + 0.02
        lie = add(st, {'@body': (0, 0.02, down), 'neck': (-6, 0, 0), 'head': (4, 0, 0), 'tail0': (-30, 0, 0)},
                  paws(q, {'FR': (0.02, -q['L'] * 0.32), 'FL': (-0.02, -q['L'] * 0.3), 'HR': (-0.12, -q['L'] * 0.28), 'HL': (0.12, -q['L'] * 0.26)},
                       curl={'FR': -10, 'FL': -10}, fold={'FR': 80, 'FL': 80, 'HR': 60, 'HL': 60}))
        return lie, add(lie, {'neck': (14, 0, 14), 'head': (10, 0, 12), 'tail0': (6, 0, 0)})

    def graze_nibble(rig, S, st):
        q = rig.q
        base = add(st, paws(q))
        bp, cd, nk, hd = reach_ground(rig, base, target=0.05)
        g = add(base, {'body': (bp, 0, 0), '@body': (0, 0, -cd), 'neck': (nk, 0, 0), 'head': (hd, 0, 0)})
        return g, add(g, {'head': (-10, 0, 0), 'jaw': (16, 0, 0)})

    def graze_browse(rig, S, st):
        """Reaching up for leaves (giraffes)."""
        g = add(st, paws(rig.q), {'neck': (-12, 0, 0), 'head': (-30, 0, 0), 'jaw': (8, 0, 0)})
        return g, add(g, {'neck': (-4, 0, 8), 'head': (-14, 0, -6), 'jaw': (18, 0, 0)})

    def graze_sentry(rig, S, st):
        """Sitting up on the hind legs to keep watch (meerkats)."""
        q = rig.q
        up = add(st, {'body': (-70, 0, 0), '@body': (0, q['L'] * 0.3, q['L'] * 0.2), 'neck': (30, 0, 0), 'head': (45, 0, 0), 'tail0': (-50, 0, 0),
                      'legFR': (-20, 0, 0), 'kneeFR': (-60, 0, 0), 'legFL': (-20, 0, 0), 'kneeFL': (-60, 0, 0)},
                 {'legs': {k: v for k, v in paws(q, {'HR': (0, -0.05), 'HL': (0, -0.05)})['legs'].items() if k[0] == 'H'}})
        return up, add(up, {'neck': (0, 0, 25), 'head': (0, 0, 15)})

    def graze_trunk(rig, S, st):
        """An elephant: the trunk reaches down to the grass, then curls up to the mouth."""
        q = rig.q
        n = q.get('trunk_segs', 5)
        reach = add(st, paws(q, {'FL': (0, -0.06)}), {'neck': (8, 0, 0), 'head': (10, 0, 0)}, {f'trunk{k}': (-6, 0, 0) for k in range(1, n)})
        curl = add(st, paws(q), {'neck': (-4, 0, 0), 'head': (-6, 0, 0), 'jaw': (14, 0, 0), 'trunk0': (-20, 0, 0)},
                   {f'trunk{k}': (-34, 0, 0) for k in range(1, n)})
        return reach, curl

    GRAZES = {'trunk': graze_trunk, 'browse': graze_browse, 'sentry': graze_sentry, 'graze': graze_graze, 'sniff': graze_sniff, 'root': graze_root, 'rest': graze_rest, 'nibble': graze_nibble}

    # ----------------------------------------------------------------- apes
    # Facing -Y like the humanoids in enemies.py (the figure's right side is -X), with an
    # ape's build: short legs, long heavy arms, a barrel chest, a low head on a short neck.

    def build_ape(rig, sid, S):
        mt = rig.mt = coat_set(sid, S)
        C = S['coat']
        skin = coat_mat(f'{sid}_skin', C.get('skin', '#2a2422'), rough=0.6)
        j = rig.joint
        A = S['ape']
        up, fore, thigh, shin = A['arm'][0], A['arm'][1], A['leg'][0], A['leg'][1]
        cw, cd, ch = A['chest']
        hips = j('hips', rig.root, (0, 0, thigh + shin + 0.06))
        ball(hips, 1.0, (0, 0.01, 0.0), scale=(cw * 0.42, cd * 0.42, 0.1), m=mt['trunk'], name='pelvis')
        spine = j('spine', hips, (0, 0, 0.04))
        ball(spine, 1.0, (0, 0.0, ch * 0.28), scale=(cw * 0.42, cd * 0.45, ch * 0.32), m=mt['trunk'], name='belly')
        ball(spine, 1.0, (0, 0.01, ch * 0.66), scale=(cw * 0.5, cd * 0.5, ch * 0.36), m=mt['trunk'], name='chest')
        if C.get('chest_skin'):
            ball(spine, 1.0, (0, -cd * 0.16, ch * 0.6), scale=(cw * 0.34, cd * 0.36, ch * 0.26), m=skin, name='chest_skin')
        if C.get('saddle'):
            sad = coat_mat(f'{sid}_saddle', C['saddle'], rough=0.85)
            ball(spine, 1.0, (0, cd * 0.08, ch * 0.45), scale=(cw * 0.46, cd * 0.45, ch * 0.32), m=sad, name='saddle')
        if A.get('crest'):
            pass
        neck = j('neck', spine, (0, -cd * 0.05, ch * 0.9))
        cyl(neck, cw * 0.17, 0.08, (0, 0, 0.02), m=mt['neck'], seg=12, axis='Z', name='neck')
        head = j('head', neck, (0, -0.02, 0.06))
        hs = A['head']
        sc = V(0, 0, hs * 0.85)
        ball(head, hs, tuple(sc), scale=(0.95, 0.95, 1.0), m=mt['head'], name='skull')
        if A.get('crest'):
            ball(head, hs * 0.6, tuple(sc + V(0, 0.02, hs * 0.75)), scale=(0.45, 1.2, 0.8), m=mt['head'], name='crest')
        face = coat_mat(f'{sid}_face', C.get('face_skin', C.get('skin', '#2a2422')), rough=0.55)
        if A.get('face_ring'):
            ball(head, hs * 0.86, tuple(sc + V(0, -hs * 0.36, -hs * 0.02)), scale=(0.98, 0.7, 1.0), m=coat_mat(f'{sid}_ring', A['face_ring'], rough=0.9), name='face_ring')
        ball(head, hs * 0.75, tuple(sc + V(0, -hs * 0.45, -hs * 0.05)), scale=(0.95, 0.7, 0.95), m=face, name='face')
        ball(head, hs * 0.55, tuple(sc + V(0, -hs * 0.62, hs * 0.28)), scale=(1.45, 0.5, 0.38), m=face if not A.get('brow_fur') else mt['head'], name='brow')
        mz = A.get('muzzle', 0.55)
        ball(head, hs * 0.5, tuple(sc + V(0, -hs * (0.55 + mz * 0.35), -hs * 0.38)), scale=(1.2, 0.9, 0.85), m=face, name='muzzle')
        for sx in (-1, 1):
            ball(head, hs * 0.1, tuple(sc + V(sx * hs * 0.3, -hs * 0.86, hs * 0.08)), m=mt['eye'], name=f'eye{sx}')
            ball(head, hs * 0.08, tuple(sc + V(sx * hs * 0.13, -hs * (0.98 + mz * 0.3), -hs * 0.2)), m=mt['nose'], name=f'nostril{sx}')
            er = A.get('ears', 0.25)
            if er:
                blob(head, hs * er, tuple(sc + V(sx * hs * 0.95, 0.0, hs * 0.1)), scale=(0.35, 0.9, 1.1), rot=(0, 0, sx * 15), m=face, name=f'ear{sx}')
        jaw = j('jaw', head, tuple(sc + V(0, -hs * 0.3, -hs * 0.55)))
        ball(jaw, hs * 0.48, (0, -hs * (0.3 + mz * 0.3), -hs * 0.12), scale=(1.1, 0.95, 0.6), m=face, name='jaw')
        box(jaw, (hs * 0.5, hs * 0.5, hs * 0.06), (0, -hs * (0.35 + mz * 0.3), hs * 0.12), m=mt['mouth'], bev=0.005, name='tongue')
        for sx in (-1, 1):
            cone(jaw, hs * 0.07, hs * 0.3, (sx * hs * 0.25, -hs * (0.62 + mz * 0.3), hs * 0.05), m=mt['teeth'], name=f'fang{sx}')
        if A.get('flanges'):
            for sx in (-1, 1):
                blob(head, hs * 0.75, tuple(sc + V(sx * hs * 0.85, -hs * 0.35, 0)), scale=(0.25, 0.6, 1.0), rot=(0, 0, sx * -25), m=face, name=f'flange{sx}')
        if A.get('beard'):
            blob(jaw, hs * 0.6, (0, -hs * 0.3, -hs * 0.45), scale=(0.9, 0.7, 1.0), m=mt['mane'], name='beard')
        rig.q = dict(hips_z=thigh + shin + 0.06, up=up, fore=fore, thigh=thigh, shin=shin, cw=cw, ch=ch, hand=A.get('hand', 0.1))
        rig.named['head'] = head
        rig.q['nose_tip'] = empty('nose_tip', head, tuple(sc + V(0, -hs * 1.2, -hs * 0.3)))
        ar = A.get('arm_r', 0.07)
        lr = A.get('leg_r', 0.07)
        for side, sx in (('R', -1), ('L', 1)):
            sh = j('sh' + side, spine, (sx * cw * 0.48, 0, ch * 0.8))
            ball(sh, ar * 1.6, (0, 0, -0.01), m=mt['trunk'], name='deltoid' + side)
            E.limb(sh, up, ar * 1.3, ar * 1.0, mt['limb'], 'upper' + side)
            ball(sh, ar * 1.45, (0, 0, -up * 0.35), scale=(1, 1, 1.6), m=mt['limb'], name='bicep' + side)
            el = j('el' + side, sh, (0, 0, -up))
            ball(el, ar * 1.0, (0, 0, 0), m=mt['limb'], name='elbow' + side)
            E.limb(el, fore, ar * 1.1, ar * 0.85, mt['limb'], 'fore' + side)
            if A.get('long_hair'):
                blob(el, ar * 1.4, (sx * 0.0, 0.03, -fore * 0.4), scale=(1.0, 1.3, 2.6), rot=(15, 0, 0), m=mt['mane'], name='arm_hair' + side)
                blob(sh, ar * 1.5, (0, 0.03, -up * 0.5), scale=(1.0, 1.3, 2.4), rot=(15, 0, 0), m=mt['mane'], name='uarm_hair' + side)
            hand = j('hand' + side, el, (0, 0, -fore))
            hl = rig.q['hand']
            box(hand, (ar * 1.6, ar * 1.5, hl), (0, 0, -hl * 0.5), m=skin, bev=0.02, name='hand' + side)
            box(hand, (ar * 1.6, ar * 1.2, ar * 0.9), (0, -ar * 0.3, -hl), m=skin, bev=0.02, name='knuckles' + side)
            rig.lengths['sh' + side] = up
            rig.lengths['el' + side] = fore
            hp = j('hip' + side, hips, (sx * cw * 0.26, 0, -0.02))
            E.limb(hp, thigh, lr * 1.5, lr * 1.1, mt['limb'], 'thigh' + side)
            kn = j('kn' + side, hp, (0, 0, -thigh))
            ball(kn, lr * 1.1, (0, 0, 0), m=mt['limb'], name='knee' + side)
            E.limb(kn, shin, lr * 1.1, lr * 0.85, mt['limb'], 'shin' + side)
            an = j('an' + side, kn, (0, 0, -shin))
            box(an, (lr * 1.9, lr * 3.6, 0.05), (sx * 0.005, -lr * 1.0, -0.03), m=skin, bev=0.02, name='foot' + side)
            cone(an, lr * 0.45, lr * 1.4, (sx * lr * 0.8, -lr * 1.6, -0.035), rot=(90, 0, sx * 30), m=skin, name='big_toe' + side)
            rig.lengths['hip' + side] = thigh
            rig.lengths['kn' + side] = shin

    def ape_stance(rig, S, lean=None, feet=None, hands=None, ik=True):
        """A pose on knuckles and feet: the trunk leans forward, each foot and each hand's knuckles go to a spot."""
        q = rig.q
        A = S['ape']
        lean = A.get('lean', 55) if lean is None else lean
        fx = q['cw'] * 0.3
        feet = feet or {}
        hands = hands or {}
        hy = -(q['ch'] * 0.8) * math.sin(math.radians(lean)) - 0.06
        out = {'hips': (lean, 0, 0), '@hips': (0, 0, -A.get('drop', 0.08)), 'head': (-lean * 0.9, 0, 0), 'neck': (-lean * 0.2, 0, 0), 'ik': [], 'level': []}
        if ik:
            for side, sx in (('R', -1), ('L', 1)):
                fdy, fdz = feet.get(side, (0, 0))
                hdy, hdz = hands.get(side, (0, 0))
                out['ik'].append(('hip' + side, 'kn' + side, ('ground', (sx * fx, 0.06 + fdy, 0.06 + fdz)), (0, -0.6, 0)))
                out['ik'].append(('sh' + side, 'el' + side, ('ground', (sx * q['cw'] * 0.55, hy + hdy, q['hand'] + 0.02 + hdz)), (sx * 0.2, 0.6, 0)))
                out['level'] += ['an' + side]
        return out

    def ape_frames(rig, S):
        A = S['ape']
        q = rig.q
        frames = {}
        if A.get('biped'):
            arms_up = {'shR': (-115, 0, -60), 'shL': (-115, 0, 60), 'elR': (-45, 0, 0), 'elL': (-45, 0, 0)}
            frames['idle'] = add(arms_up, {'hipR': (-6, 0, 0), 'hipL': (-6, 0, 0), 'knR': (14, 0, 0), 'knL': (14, 0, 0), 'spine': (4, 0, 0)})
            for k, w in enumerate(E.walk(swing=26, knee=44, arm=0, lean=-6)):
                frames[f'walk{k}'] = add(arms_up, w, {'shR': (8 * math.sin(k * math.pi / 2), 0, 0), 'shL': (-8 * math.sin(k * math.pi / 2), 0, 0)})
            frames['attack0'] = add(arms_up, {'shR': (20, 0, -10), 'shL': (20, 0, 10), 'jaw': (25, 0, 0), 'head': (-15, 0, 0)})
            frames['attack1'] = {'shR': (-70, 0, -10), 'shL': (-70, 0, 10), 'elR': (-10, 0, 0), 'elL': (-10, 0, 0), 'spine': (20, 0, 0), 'jaw': (35, 0, 0), 'hipR': (-30, 0, 0), 'knR': (30, 0, 0)}
            frames['attack2'] = add(arms_up, {'spine': (8, 0, 0), 'jaw': (12, 0, 0)})
            frames['pain'] = add(arms_up, {'spine': (-12, 0, 0), 'head': (-20, 0, 0), 'jaw': (30, 0, 0)})
            deaths = E.death_humanoid(side=1)
        else:
            st = ape_stance(rig, S)
            frames['idle'] = st
            # Knuckle-walking: left hand, right foot, right hand, left foot.
            seq = [{'R': (-0.12, 0.0), 'L': (0.12, 0.0)}, {'R': (0.0, 0.1), 'L': (0.0, 0.0)}, {'R': (0.12, 0.0), 'L': (-0.12, 0.0)}, {'R': (0.0, 0.0), 'L': (0.0, 0.1)}]
            hseq = [{'R': (0.1, 0.0), 'L': (-0.14, 0.0)}, {'R': (0.0, 0.0), 'L': (0.0, 0.12)}, {'R': (-0.14, 0.0), 'L': (0.1, 0.0)}, {'R': (0.0, 0.12), 'L': (0.0, 0.0)}]
            for k in range(4):
                sway = (1, 0, -1, 0)[k]
                frames[f'walk{k}'] = add(ape_stance(rig, S, feet=seq[k], hands=hseq[k]), {'hips': (0, 0, 4 * sway), 'spine': (0, 3 * sway, 0), '@hips': (0, 0, 0.015 * (k % 2))})
            upright = {'hips': (8, 0, 0), 'head': (-8, 0, 0), 'hipR': (-14, 0, -6), 'hipL': (-14, 0, 6), 'knR': (24, 0, 0), 'knL': (24, 0, 0)}
            # Rise up and beat the chest (or wave the arms), then slam down with both fists.
            frames['attack0'] = add(upright, {'shR': (-60, 0, -40), 'shL': (-60, 0, 40), 'elR': (-110, 0, 0), 'elL': (-110, 0, 0), 'jaw': (30, 0, 0), 'head': (-14, 0, 0)})
            frames['attack1'] = add(upright, {'shR': (-165, 0, -15), 'shL': (-165, 0, 15), 'elR': (-20, 0, 0), 'elL': (-20, 0, 0), 'jaw': (40, 0, 0), 'head': (-20, 0, 0),
                                              'spine': (-6, 0, 0)})
            frames['attack2'] = add(ape_stance(rig, S, lean=62, hands={'R': (-0.18, 0.0), 'L': (-0.18, 0.0)}), {'jaw': (30, 0, 0)})
            frames['pain'] = add(ape_stance(rig, S, lean=40, hands={'L': (0.05, 0.12)}), {'head': (-30, 0, 15), 'jaw': (30, 0, 0)})
            deaths = E.death_humanoid(side=1)
            deaths[0] = add(deaths[0], {'jaw': (30, 0, 0)})
        for k, p in enumerate(deaths):
            frames[f'death{k}'] = p
        # Sitting: hips down on the ground, legs forward, one hand to the mouth.
        sit = {'@hips': (0, 0, -(q['thigh'] + q['shin']) + 0.08), 'hips': (-6, 0, 0), 'hipR': (-80, 0, -20), 'hipL': (-80, 0, 20), 'knR': (60, 0, 0), 'knL': (60, 0, 0),
               'shL': (-10, 0, 20), 'elL': (-20, 0, 0), 'level': ['anR', 'anL']}
        frames['graze0'] = add(sit, {'shR': (-70, 0, -10), 'elR': (-110, 0, 0), 'head': (8, 0, 0)})
        frames['graze1'] = add(sit, {'shR': (-40, 0, -14), 'elR': (-70, 0, 0), 'head': (16, 0, 0), 'jaw': (12, 0, 0)})
        return frames

    # ----------------------------------------------------------------- marine bodies
    # A whale, dolphin or sea cow lies along Y (snout towards -Y), its body a lofted profile
    # cut into four hinged pieces (head, body, tail stock, tail) so it can beat its tail.

    def profile_at(prof, t):
        for (t0, r0, z0), (t1, r1, z1) in zip(prof, prof[1:]):
            if t0 <= t <= t1:
                u = (t - t0) / max(1e-6, t1 - t0)
                u = u * u * (3 - 2 * u) * 0.35 + u * 0.65
                return r0 + (r1 - r0) * u, z0 + (z1 - z0) * u
        return prof[-1][1], prof[-1][2]

    def build_marine(rig, sid, S):
        mt = rig.mt = coat_set(sid, S)
        B = S['marine']
        Ln = B.get('len', 2.4)
        prof = B['profile']  # (t from snout 0 to tail 1, radius / length, centre height / length)
        wf = B.get('wide', 1.0)
        th, t0, t1 = B.get('cuts', (0.2, 0.6, 0.8))
        rmax = max(r for _, r, _ in prof) * Ln
        j = rig.joint
        zc = rmax * 1.02
        yb = (-0.5 + 0.38) * Ln  # the body joint, a little ahead of the middle

        def y_of(t):
            return (t - 0.5) * Ln

        body = j('body', rig.root, (0, y_of(0.38), zc))

        def piece(parent, ta, tb, origin_t, m, name, n=7):
            rings = []
            for k in range(n):
                t = ta + (tb - ta) * k / (n - 1)
                r, z = profile_at(prof, t)
                rings.append((y_of(t) - y_of(origin_t), z * Ln, max(0.004, r * Ln * wf), max(0.004, r * Ln)))
            return loft(parent, rings, m, name=name, seg=18)

        head = j('head', body, (0, y_of(th) - y_of(0.38), 0))
        piece(head, 0.0, th + 0.01, th, mt['head'], 'head')
        piece(body, th - 0.01, t0 + 0.01, 0.38, mt['trunk'], 'body')
        tail0 = j('tail0', body, (0, y_of(t0) - y_of(0.38), 0))
        piece(tail0, t0 - 0.01, t1 + 0.01, t0, mt['tail'], 'tail_stock')
        tail1 = j('tail1', tail0, (0, y_of(t1) - y_of(t0), 0))
        piece(tail1, t1 - 0.01, 1.0, t1, mt['tail'], 'tail_end')
        r_h, z_h = profile_at(prof, th)
        ball(head, r_h * Ln * 0.98, (0, 0, z_h * Ln), scale=(wf, 1.0, 1.0), m=mt['head'], name='neck_join')
        for jt, tt in ((tail0, t0), (tail1, t1)):
            rr, zz = profile_at(prof, tt)
            ball(jt, rr * Ln * 0.98, (0, 0, zz * Ln), scale=(wf, 1.0, 1.0), m=mt['tail'], name=f'join{tt}')
        # Tail: flukes (whales, dolphins, dugongs) or a round paddle (manatee).
        fl = B.get('fluke', 0.2) * Ln
        tail_end_y = y_of(1.0) - y_of(t1)
        rr, zz = profile_at(prof, 1.0)
        if B.get('paddle'):
            ball(tail1, 1.0, (0, tail_end_y + fl * 0.35, zz * Ln), scale=(fl * 0.55, fl * 0.5, rmax * 0.12), m=mt['tail'], name='paddle')
        else:
            pts = []
            for sx in (1, -1):
                side = [(0.0, -fl * 0.15), (sx * fl * 0.35, fl * 0.05), (sx * fl * 0.62, fl * 0.32), (sx * fl * 0.5, fl * 0.38), (sx * fl * 0.2, fl * 0.3), (0.0, fl * 0.38)]
                pts.append(side)
            outline = pts[0][:-1] + [pts[0][-1]] + list(reversed(pts[1][1:-1]))
            outline = [(x, y) for x, y in outline]
            # slab wants counter-clockwise points seen from above
            area = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(outline, outline[1:] + outline[:1]))
            if area < 0:
                outline.reverse()
            M.slab(tail1, outline, rmax * 0.07, (0, tail_end_y - fl * 0.05, zz * Ln - rmax * 0.035), m=mt['tail'], bev=0.01, name='flukes')
        # Dorsal fin.
        df = B.get('dorsal')
        if df:
            t_at, height, base, sweep = df
            r_d, z_d = profile_at(prof, t_at)
            prof2 = [(-base * 0.5 * Ln, 0.0), (base * 0.5 * Ln, 0.0), (base * 0.5 * Ln + sweep * Ln, height * Ln), (base * 0.2 * Ln + sweep * Ln * 0.9, height * Ln * 1.02)]
            prof2 = [(y, z) for y, z in prof2]
            part = body if t_at < t0 else tail0
            org = 0.38 if t_at < t0 else t0
            M.prism(part, [(y, z) for y, z in prof2], rmax * B.get('fin_thick', 0.07),
                    (0, y_of(t_at) - y_of(org), (z_d + r_d) * Ln * 0.97), m=mt['extra'] if S['coat'].get('extra') else mt['trunk'], bev=0.006, name='dorsal')
        # Flippers.
        fp = B.get('flipper', (0.2, 0.16, 0.05))
        t_f, f_len, f_w = fp
        r_f, z_f = profile_at(prof, t_f)
        for side, sx in (('R', -1), ('L', 1)):
            fj = j('fin' + side, body if t_f >= th else head, (sx * r_f * Ln * wf * 0.8, y_of(t_f) - y_of(0.38 if t_f >= th else th), (z_f - r_f * 0.45) * Ln),
                   (B.get('fin_back', 35), 0, sx * B.get('fin_out', 55)))
            ball(fj, 1.0, (0, 0, -f_len * Ln * 0.5), scale=(f_w * Ln * 0.18, f_w * Ln * 0.5, f_len * Ln * 0.5), m=mt['lower'], name='flipper' + side)
        # Eyes and the line of the mouth.
        r_e, z_e = profile_at(prof, B.get('eye_t', th * 0.6))
        for sx in (-1, 1):
            ball(head, rmax * 0.045, (sx * r_e * Ln * wf * 0.93, y_of(B.get('eye_t', th * 0.6)) - y_of(th), (z_e + r_e * B.get('eye_z', 0.1)) * Ln), m=mt['eye'], name=f'eye{sx}')
        if B.get('mouth', True):
            mt0, mt1 = B.get('mouth_t', (0.0, th * 0.7))
            for sx in (-1, 1):
                pts = []
                for k in range(5):
                    t = mt0 + (mt1 - mt0) * k / 4
                    r, z = profile_at(prof, t)
                    pts.append(V(sx * r * Ln * wf * 0.96, y_of(t) - y_of(th), (z - r * B.get('mouth_z', 0.3)) * Ln))
                chain(head, pts, [rmax * 0.018] * 5, mt['mouth'], name=f'mouth{sx}', seg=6)
        rig.q = dict(Ln=Ln, rmax=rmax, zc=zc, nose_tip=empty('nose_tip', head, (0, y_of(0) - y_of(th), 0)))
        for key in ('marks', 'tusks'):
            pass
        if S.get('marks'):
            surfaces = {'head': head, 'body': body, 'tail0': tail0}
            for k, mk in enumerate(S['marks']):
                m = coat_mat(f'mark_{mk["color"]}', mk['color'], rough=0.75)
                part = surfaces[mk['on']]
                org = {'head': th, 'body': 0.38, 'tail0': t0}[mk['on']]
                t, ang, size = mk['t'], mk['angle'], mk['size']
                r, z = profile_at(prof, t)
                for side in ((-1, 1) if mk.get('mirror', True) else (1,)):
                    a = math.radians(ang)
                    p = (side * math.cos(a) * r * Ln * wf * 0.9, y_of(t) - y_of(org), z * Ln + math.sin(a) * r * Ln * 0.9)
                    blob(part, 1.0, p, scale=tuple(v * Ln for v in size), rot=(mk.get('rot', (0, 0, 0))[0], side * mk.get('rot', (0, 0, 0))[1], side * mk.get('rot', (0, 0, 0))[2]),
                         m=m, name=f'mark{k}{side}')

    def marine_frames(rig, S):
        B = S['marine']
        lat = B.get('lateral', False)  # seals beat side to side; whales up and down
        ax = 2 if lat else 0
        frames = {}

        def bend(a0, a1, head=0.0, bob=0.0, fins=0.0):
            d0, d1, dh = [0, 0, 0], [0, 0, 0], [0, 0, 0]
            d0[ax], d1[ax], dh[ax] = a0, a1, head
            return {'tail0': tuple(d0), 'tail1': tuple(d1), 'head': tuple(dh), '@body': (0, 0, bob), 'finR': (fins, 0, 0), 'finL': (fins, 0, 0)}

        frames['idle'] = bend(-4, -6, 2)
        swim = [(14, 18, -4, 0.02, -10), (0, -14, 0, 0.0, 0), (-14, -18, 4, -0.02, 10), (0, 14, 0, 0.0, 0)]
        for k, (a, b, h, z, f) in enumerate(swim):
            frames[f'walk{k}'] = bend(a * B.get('beat', 1.0), b * B.get('beat', 1.0), h, z * rig.q['rmax'], f)
        if B.get('attack') == 'slap':
            frames['attack0'] = add(bend(-28, -30, 8), {'body': (8, 0, 0)})
            frames['attack1'] = add(bend(26, 30, -6), {'body': (-6, 0, 0)})
            frames['attack2'] = bend(6, 8, 0)
        else:
            frames['attack0'] = add(bend(-16, -20, 12), {'body': (6, 0, 0), '@body': (0, 0.05 * rig.q['Ln'], 0)})
            frames['attack1'] = add(bend(10, 16, -14), {'body': (-8, 0, 0), '@body': (0, -0.12 * rig.q['Ln'], 0.04 * rig.q['rmax'])})
            frames['attack2'] = bend(4, 6, -4)
        frames['pain'] = add(bend(-20, 14, 14), {'body': (0, 12, 0)})
        frames['death0'] = add(bend(-22, -26, 16), {'body': (0, 25, 0)})
        frames['death1'] = add(bend(-8, -10, 6), {'root': (0, 70, 60)})
        frames['death2'] = add(bend(4, 6, 0), {'root': (0, 95, 72)})
        frames['death3'] = add(bend(6, 8, -2), {'root': (0, 105, 78), 'show': ('pool',)})
        frames['death4'] = add(bend(6, 10, -2), {'root': (0, 110, 80), 'show': ('pool',)})
        return frames

    # ----------------------------------------------------------------- seals, sea lions, walruses

    def build_pinniped(rig, sid, S):
        mt = rig.mt = coat_set(sid, S)
        P = S['pinniped']
        Ln = P.get('len', 2.0)
        r = P['girth'] * Ln
        j = rig.joint
        body = j('body', rig.root, (0, 0, r))
        ball(body, 1.0, (0, -Ln * 0.08, 0), scale=(r * P.get('wide', 1.0), Ln * 0.3, r), m=mt['trunk'], name='chest')
        rear = j('rear', body, (0, Ln * 0.18, -r * 0.1))
        loft(rear, [(-Ln * 0.08, 0, r * 0.95 * P.get('wide', 1.0), r * 0.92), (Ln * 0.1, -r * 0.05, r * 0.75, r * 0.7), (Ln * 0.25, -r * 0.2, r * 0.38, r * 0.35),
                    (Ln * 0.32, -r * 0.28, r * 0.2, r * 0.18)], mt['trunk'], name='hind_body')
        # Hind flippers, side by side, trailing back.
        hf = j('hindflip', rear, (0, Ln * 0.31, -r * 0.28))
        for sx in (-1, 1):
            blob(hf, 1.0, (sx * r * 0.22, Ln * 0.08, -r * 0.05), scale=(r * 0.28, Ln * 0.1, r * 0.06), rot=(0, sx * -10, sx * -12), m=mt['lower'], name=f'hindflip{sx}')
        nl = P.get('neck', 0.12) * Ln
        neck = j('neck', body, (0, -Ln * 0.3, r * 0.2), (-P.get('neck_angle', 35), 0, 0))
        hr = P.get('head', 0.42) * r
        loft(neck, [(r * 0.2, 0, r * 0.75, r * 0.78), (-nl * 0.5, 0, r * 0.62, r * 0.62), (-nl, 0, hr * 1.05, hr * 1.05)], mt['neck'], name='neck')
        head = j('head', neck, (0, -nl, 0), (P.get('neck_angle', 35), 0, 0))
        ball(head, hr, (0, -hr * 0.35, hr * 0.1), scale=(1.0, 1.1, 0.95), m=mt['head'], name='skull')
        ml = P.get('muzzle', 0.9) * hr
        loft(head, [(-hr * 0.6, -hr * 0.05, hr * 0.62, hr * 0.55), (-hr * 0.6 - ml * 0.6, -hr * 0.12, hr * 0.5, hr * 0.42), (-hr * 0.6 - ml, -hr * 0.16, hr * 0.3, hr * 0.28)],
             mt['muzzle'], name='muzzle')
        tip = V(0, -hr * 0.6 - ml, -hr * 0.16)
        ball(head, hr * 0.16, tuple(tip + V(0, -hr * 0.02, hr * 0.12)), scale=(1.4, 0.6, 0.8), m=mt['nose'], name='nose')
        for sx in (-1, 1):
            ball(head, hr * 0.13, (sx * hr * 0.55, -hr * 0.75, hr * 0.32), m=mt['eye'], name=f'eye{sx}')
            if P.get('ears'):
                cone(head, hr * 0.08, hr * 0.25, (sx * hr * 0.8, hr * 0.0, hr * 0.35), rot=(-60, sx * 40, 0), m=mt['head'], name=f'ear{sx}')
            if P.get('whisker_pad'):
                ball(head, hr * 0.42, tuple(tip + V(sx * hr * 0.25, hr * 0.12, -hr * 0.05)), scale=(1.0, 0.8, 0.9), m=mt['muzzle'], name=f'whisker_pad{sx}')
        jaw = j('jaw', head, (0, -hr * 0.4, -hr * 0.45))
        loft(jaw, [(0, 0, hr * 0.45, hr * 0.25), (-ml * 0.9, hr * 0.05, hr * 0.28, hr * 0.16)], mt['jaw'], name='jaw')
        box(jaw, (hr * 0.4, ml * 0.8, hr * 0.05), (0, -ml * 0.45, hr * 0.14), m=mt['mouth'], bev=0.005, name='tongue')
        rig.q = dict(Ln=Ln, rmax=r, zc=r, muzzle_base=V(0, -hr * 0.6, -hr * 0.05), tip=tip, muzzle_fwd=V(0, -1, 0), head_c=V(0, -hr * 0.35, hr * 0.1),
                     skull=(hr, hr * 1.1, hr * 0.95))
        rig.q['nose_tip'] = empty('nose_tip', head, tuple(tip))
        if S.get('tusks'):
            acc_tusks(rig, S, S['tusks'], mt)
        # Fore flippers: an arm in two parts and a broad flat flipper.
        fl = P.get('fore', 0.22) * Ln
        for side, sx in (('R', -1), ('L', 1)):
            sh = j('sh' + side, body, (sx * r * 0.7 * P.get('wide', 1.0), -Ln * 0.2, -r * 0.35), (P.get('fore_angle', 40), 0, sx * 30))
            E.limb(sh, fl * 0.4, r * 0.22, r * 0.17, mt['trunk'], 'arm' + side)
            fj = j('flip' + side, sh, (0, 0, -fl * 0.4), (-30, 0, 0))
            blob(fj, 1.0, (0, -fl * 0.12, -fl * 0.3), scale=(r * 0.07, fl * 0.2, fl * 0.38), rot=(12, 0, 0), m=mt['lower'], name='flipper' + side)

    def pinniped_frames(rig, S):
        P = S['pinniped']
        r = rig.q['rmax']
        up = P.get('prop', 0.0)  # sea lions prop themselves up on the fore flippers
        st = {'neck': (-8, 0, 0), 'head': (8, 0, 0), '@body': (0, 0, r * up * 0.3), 'body': (-up * 14, 0, 0), 'rear': (up * 12, 0, 0)}
        frames = {'idle': st}
        for k in range(4):
            s = math.sin(k * math.pi / 2)
            c = math.cos(k * math.pi / 2)
            if P.get('stroke') == 'fore':
                frames[f'walk{k}'] = add({'neck': (-4, 0, 0), 'shR': (40 * s, 0, -20 * c), 'shL': (40 * s, 0, 20 * c), 'rear': (6 * c, 0, 0), 'hindflip': (10 * c, 0, 0),
                                          '@body': (0, 0, 0.03 * r * c)})
            else:
                frames[f'walk{k}'] = add({'neck': (0, 0, 8 * s), 'rear': (0, 0, -14 * s), 'hindflip': (0, 0, -24 * s), 'body': (0, 0, 4 * s), 'shR': (-20, 0, 0), 'shL': (-20, 0, 0)})
        frames['attack0'] = add(st, {'neck': (-30, 0, 0), 'head': (-10, 0, 0), 'jaw': (14, 0, 0), '@body': (0, 0.05, 0.0)})
        frames['attack1'] = add(st, {'neck': (20, 0, 0), 'head': (P.get('strike_head', -10), 0, 0), 'jaw': (P.get('bite', 40), 0, 0), '@body': (0, -0.15 * r, 0)})
        frames['attack2'] = add(st, {'neck': (6, 0, 0), 'jaw': (12, 0, 0)})
        frames['pain'] = add(st, {'neck': (-25, 0, 18), 'head': (-12, 0, 0), 'jaw': (26, 0, 0), 'rear': (0, 0, 12)})
        frames['death0'] = add(st, {'neck': (-35, 0, 0), 'head': (-20, 0, 0), 'jaw': (30, 0, 0)})
        frames['death1'] = {'root': (0, 40, 60), 'neck': (10, 0, 10), 'jaw': (20, 0, 0)}
        frames['death2'] = {'root': (0, 75, 72), 'neck': (16, 0, 14), 'jaw': (16, 0, 0)}
        frames['death3'] = {'root': (0, 88, 78), 'neck': (20, 0, 16), 'jaw': (14, 0, 0), 'show': ('pool',)}
        frames['death4'] = {'root': (0, 90, 80), 'neck': (22, 0, 18), 'jaw': (12, 0, 0), 'show': ('pool',)}
        return frames

    # ----------------------------------------------------------------- ground birds (farm birds)

    def build_bird(rig, sid, S):
        mt = rig.mt = coat_set(sid, S)
        C = S['coat']
        Bd = S['bird']
        j = rig.joint
        bl, bw, bh = Bd['body']
        leg = Bd['leg']
        hz = leg[0] + leg[1] * 0.9 + bh * 0.45
        body = j('body', rig.root, (0, 0, hz), (-Bd.get('tilt', 12), 0, 0))
        ball(body, 1.0, (0, 0.02, 0), scale=(bw, bl, bh), m=mt['trunk'], name='body')
        ball(body, 1.0, (0, -bl * 0.55, bh * 0.05), scale=(bw * 0.92, bl * 0.55, bh * 0.92), m=mt['trunk'], name='breast')
        # Folded wings.
        for side, sx in (('R', -1), ('L', 1)):
            w = j('wing' + side, body, (sx * bw * 0.82, -bl * 0.35, bh * 0.35))
            blob(w, 1.0, (sx * 0.01, bl * 0.55, -bh * 0.15), scale=(bw * 0.2, bl * 0.75, bh * 0.55), rot=(-10, 0, 0), m=mt['extra'], name='wing' + side)
            if C.get('wing_tip'):
                blob(w, 1.0, (sx * 0.015, bl * 1.05, -bh * 0.1), scale=(bw * 0.16, bl * 0.35, bh * 0.3), rot=(-14, 0, 0), m=mt['extra2'], name='wing_tip' + side)
        # Tail.
        tk = Bd.get('tail', 'fan')
        tail = j('tail0', body, (0, bl * 0.85, bh * 0.25), (-Bd.get('tail_angle', 50), 0, 0))  # tilted back from upright
        tl = Bd.get('tail_len', bl * 0.8)
        if tk == 'fan':
            for k in range(5):
                a = -40 + k * 20
                blob(tail, 1.0, (math.sin(math.radians(a)) * tl * 0.25, 0, tl * 0.45), scale=(bw * 0.22, bw * 0.08, tl * 0.5), rot=(0, a * 0.8, 0), m=mt['tail'], name=f'tailf{k}')
        elif tk == 'sickle':
            for k in range(6):
                a = -20 + k * 8
                e = empty(f'sickle{k}', tail, (0, 0, 0), (0, a, 0))
                # a high arch that falls away behind
                P = [V(0, 0, 0), V(0, tl * 0.12, tl * 0.6), V(0, tl * 0.45, tl * 0.95 - k * 0.01), V(0, tl * 0.85, tl * 0.72 - k * 0.02), V(0, tl * 1.0, tl * 0.3 - k * 0.03)]
                chain(e, P, [0.03, 0.028, 0.024, 0.016, 0.006], mt['tail'], name=f'sickle{k}', seg=6)
        elif tk == 'display':
            for k in range(11):
                a = -80 + k * 16
                blob(tail, 1.0, (math.sin(math.radians(a)) * tl * 0.5, 0.02, math.cos(math.radians(a)) * tl * 0.5), scale=(tl * 0.12, 0.02, tl * 0.52),
                     rot=(0, a, 0), m=mt['tail'] if k % 2 else mt['tail_tip'], name=f'fan{k}')
            ball(tail, tl * 0.2, (0, 0.03, tl * 0.05), scale=(1.4, 0.4, 1.0), m=mt['extra'], name='fan_base')
        else:  # short pointed tail
            blob(tail, 1.0, (0, 0, tl * 0.3), scale=(bw * 0.45, bw * 0.12, tl * 0.4), m=mt['tail'], name='tail')
        # Neck (two joints) and head.
        nl = Bd['neck']
        nr = Bd.get('neck_r', bw * 0.45)
        n0 = j('neck0', body, (0, -bl * 0.8, bh * 0.45), (-Bd.get('neck_angle', 70), 0, 0))
        loft(n0, [(nr * 0.5, 0, nr * 1.1, nr * 1.1), (-nl * 0.5, 0, nr * 0.9, nr * 0.9)], mt['neck'], name='neck0')
        n1 = j('neck1', n0, (0, -nl * 0.5, 0), (Bd.get('neck_bend', 0), 0, 0))
        loft(n1, [(nr * 0.2, 0, nr * 0.92, nr * 0.92), (-nl * 0.5, 0, nr * 0.75, nr * 0.75)], mt['neck'], name='neck1')
        ball(n1, nr * 0.9, (0, 0, 0), m=mt['neck'], name='neck_knot')
        if Bd.get('hackles'):
            blob(n0, 1.0, (0, -nl * 0.3, -nr * 0.2), scale=(nr * 1.5, nl * 0.45, nr * 1.4), m=mt['mane'], name='hackles')
        head = j('head', n1, (0, -nl * 0.5, 0), (Bd.get('neck_angle', 70) - Bd.get('neck_bend', 0) - 0, 0, 0))
        hr = Bd['head']
        ball(head, hr, (0, -hr * 0.3, hr * 0.2), scale=(0.85, 1.05, 0.9), m=mt['head'], name='head')
        for sx in (-1, 1):
            ball(head, hr * 0.17, (sx * hr * 0.66, -hr * 0.6, hr * 0.38), m=mt['eye'], name=f'eye{sx}')
        bk = Bd.get('beak', 'cone')
        bkl = Bd.get('beak_len', hr * 0.9)
        beak_m = mt['nose']
        if bk == 'bill':
            loft(head, [(-hr * 0.9, hr * 0.0, hr * 0.5, hr * 0.28), (-hr * 0.9 - bkl * 0.6, -hr * 0.12, hr * 0.48, hr * 0.15), (-hr * 0.9 - bkl, -hr * 0.18, hr * 0.42, hr * 0.1)],
                 beak_m, name='bill')
            if Bd.get('knob'):
                ball(head, hr * 0.28, (0, -hr * 1.0, hr * 0.32), m=mt['claw'], name='knob')
        else:
            cone(head, hr * 0.32, bkl, (0, -hr * 1.0, 0.0), rot=(98, 0, 0), m=beak_m, scale=(0.85, 1.0, 1.0), name='beak')
        jaw = j('jaw', head, (0, -hr * 0.85, -hr * 0.1))
        if bk == 'bill':
            loft(jaw, [(0, 0, hr * 0.44, hr * 0.1), (-bkl * 0.9, -hr * 0.04, hr * 0.38, hr * 0.06)], beak_m, name='lower_bill')
        else:
            cone(jaw, hr * 0.22, bkl * 0.75, (0, -hr * 0.05, 0), rot=(95, 0, 0), m=beak_m, scale=(0.8, 1.0, 0.6), name='lower_beak')
        red = plain(f'{sid}_comb', C.get('comb', '#c8231c'), 0.5)
        if Bd.get('comb'):
            for k in range(Bd['comb']):
                ball(head, hr * (0.22 + 0.1 * (k in (1, 2))) * Bd.get('comb_size', 1.0), (0, hr * 0.25 - k * hr * 0.28, hr * (0.95 + 0.2 * math.sin(k * 0.9))), scale=(0.45, 1.0, 1.3),
                     m=red, name=f'comb{k}')
            for sx in (-1, 1):
                ball(jaw, hr * 0.2 * Bd.get('comb_size', 1.0), (sx * hr * 0.1, -hr * 0.1, -hr * 0.35 * Bd.get('comb_size', 1.0)), scale=(0.6, 0.8, 1.5), m=red, name=f'wattle{sx}')
        if Bd.get('snood'):
            cone(head, hr * 0.12, hr * 1.0, (0, -hr * 1.0, hr * 0.3), rot=(160, 0, 0), m=red, name='snood')
            ball(jaw, hr * 0.35, (0, hr * 0.2, -hr * 0.5), scale=(0.6, 0.8, 1.6), m=red, name='wattle')
            for k in range(4):
                ball(n1, nr * 0.35, (0, -nl * 0.15 * k, -nr * 0.75), m=red, name=f'caruncle{k}')
        # Legs: drumstick and shank, a foot with three toes forward and one back.
        tl0, tl1 = leg
        for side, sx in (('R', -1), ('L', 1)):
            hp = j('hip' + side, body, (sx * bw * 0.45, bl * 0.1, -bh * 0.55), (Bd.get('tilt', 12), 0, 0))
            ball(hp, 1.0, (0, 0, -tl0 * 0.3), scale=(bw * 0.38, bw * 0.45, tl0 * 0.6), m=mt['trunk'], name='drumstick' + side)
            E.limb(hp, tl0, Bd.get('leg_r', 0.04) * 1.2, Bd.get('leg_r', 0.04), mt['trunk'], 'thigh' + side)
            kn = j('kn' + side, hp, (0, 0, -tl0))
            E.limb(kn, tl1, Bd.get('leg_r', 0.04) * 0.75, Bd.get('leg_r', 0.04) * 0.65, mt['lower'], 'shank' + side)
            ft = j('an' + side, kn, (0, 0, -tl1))
            for k, a in enumerate((-28, 0, 28)):
                cone(ft, Bd.get('leg_r', 0.04) * 0.55, Bd.get('toe', 0.16), (0, 0, -0.012), rot=(90, 0, a), m=mt['lower'], name=f'toe{side}{k}')
            cone(ft, Bd.get('leg_r', 0.04) * 0.5, Bd.get('toe', 0.16) * 0.5, (0, 0, -0.012), rot=(-90, 0, 0), m=mt['lower'], name=f'toe_back{side}')
            if Bd.get('webbed'):
                M.slab(ft, [(-0.0, 0.0), (Bd['toe'] * 0.48, -Bd['toe'] * 0.85), (-Bd['toe'] * 0.48, -Bd['toe'] * 0.85)][::-1], 0.008, (0, 0, -0.022), m=mt['lower'], name=f'web{side}')
            rig.lengths['hip' + side] = tl0
            rig.lengths['kn' + side] = tl1
        rig.q = dict(hz=hz, bl=bl, nose_tip=empty('nose_tip', head, (0, -hr * 1.0 - bkl, 0)))

    def bird_legs(feet):
        """Two-part IK for each leg: the foot at feet[side] = (x, y, z); the joint between bends back."""
        out = {'ik': [], 'level': []}
        for side in ('R', 'L'):
            out['ik'].append(('hip' + side, 'kn' + side, ('ground', feet[side]), (0, 1.0, 0)))
            out['level'].append('an' + side)
        return out

    def bird_frames(rig, S):
        Bd = S['bird']
        q = rig.q
        fx = S['bird']['body'][1] * 0.42
        f0 = {'R': (-fx, 0.05, 0.02), 'L': (fx, 0.05, 0.02)}
        frames = {'idle': add(bird_legs(f0), {'neck0': (0, 0, 0)})}
        st = Bd.get('step', 0.2)
        for k in range(4):
            ph = k * math.pi / 2
            fr = (-fx, 0.05 - st * math.cos(ph), 0.02 + max(0, math.sin(ph)) * st * 0.5)
            fl = (fx, 0.05 + st * math.cos(ph), 0.02 + max(0, -math.sin(ph)) * st * 0.5)
            bob = (6 * math.cos(ph * 2), 0, 0) if Bd.get('bob', True) else (0, 0, 0)
            sway = {'body': (0, 6 * math.sin(ph), 0)} if Bd.get('waddle') else {}
            frames[f'walk{k}'] = add(bird_legs({'R': fr, 'L': fl}), {'neck0': bob, 'head': (-bob[0], 0, 0), '@body': (0, 0, -0.015 * abs(math.cos(ph)))}, sway)
        frames['attack0'] = add(bird_legs(f0), {'neck0': (-25, 0, 0), 'neck1': (-15, 0, 0), 'head': (30, 0, 0), 'wingR': (0, 0, -40), 'wingL': (0, 0, 40), 'jaw': (25, 0, 0)})
        frames['attack1'] = add(bird_legs({'R': (-fx, -0.05, 0.02), 'L': (fx, 0.15, 0.02)}), {'neck0': (40, 0, 0), 'neck1': (20, 0, 0), 'head': (-30, 0, 0), 'jaw': (30, 0, 0),
                                                                                             'wingR': (0, 0, -60), 'wingL': (0, 0, 60), 'body': (10, 0, 0)})
        frames['attack2'] = add(bird_legs(f0), {'neck0': (15, 0, 0), 'wingR': (0, 0, -20), 'wingL': (0, 0, 20)})
        frames['pain'] = add(bird_legs(f0), {'neck0': (-20, 0, 15), 'head': (10, 0, 0), 'wingR': (0, -20, -50), 'wingL': (0, 20, 30), 'jaw': (20, 0, 0)})
        frames['death0'] = add(bird_legs(f0), {'neck0': (-35, 0, 0), 'head': (20, 0, 0), 'wingR': (0, 0, -70), 'wingL': (0, 0, 70), 'jaw': (30, 0, 0)})
        frames['death1'] = {'root': (0, 45, 40), 'neck0': (20, 0, 10), 'wingR': (0, 0, -40), 'wingL': (0, 0, 40), 'hipR': (-40, 0, 0), 'hipL': (-30, 0, 0)}
        frames['death2'] = {'root': (0, 80, 60), 'neck0': (40, 0, 20), 'wingL': (0, 0, 30), 'hipR': (-50, 0, 0), 'hipL': (-40, 0, 0), 'knR': (30, 0, 0)}
        frames['death3'] = {'root': (0, 90, 75), 'neck0': (55, 0, 25), 'neck1': (20, 0, 0), 'wingL': (0, 0, 25), 'hipR': (-60, 0, 0), 'hipL': (-45, 0, 0), 'knR': (40, 0, 0),
                            'show': ('pool',)}
        frames['death4'] = {'root': (0, 90, 78), 'neck0': (60, 0, 28), 'neck1': (25, 0, 0), 'wingL': (0, 0, 20), 'hipR': (-60, 0, 0), 'hipL': (-45, 0, 0), 'knR': (45, 0, 0),
                            'show': ('pool',)}
        g = add(bird_legs({'R': (-fx, 0.1, 0.02), 'L': (fx, 0.0, 0.02)}), {'body': (25, 0, 0), 'neck0': (60, 0, 0), 'neck1': (25, 0, 0), 'head': (-10, 0, 0)})
        frames['graze0'] = g
        frames['graze1'] = add(g, {'neck0': (-12, 0, 0), 'head': (8, 0, 0), 'jaw': (15, 0, 0)})
        return frames

    # ----------------------------------------------------------------- bats

    def build_bat(rig, sid, S):
        mt = rig.mt = coat_set(sid, S)
        Bt = S['bat']
        j = rig.joint
        bl = Bt.get('body', 0.3)
        hz = Bt.get('hover', 0.9)
        body = j('body', rig.root, (0, 0, hz), (Bt.get('tilt', -10), 0, 0))
        ball(body, 1.0, (0, 0, 0), scale=(bl * 0.32, bl * 0.5, bl * 0.3), m=mt['trunk'], name='body')
        head = j('head', body, (0, -bl * 0.5, bl * 0.06))
        hr = bl * 0.22
        ball(head, hr, (0, -hr * 0.6, 0), m=mt['head'], name='head')
        ball(head, hr * 0.55, (0, -hr * 1.45, -hr * 0.15), scale=(0.9, 1.0, 0.8), m=mt['muzzle'], name='snout')
        ball(head, hr * 0.22, (0, -hr * 1.95, -hr * 0.05), scale=(1.3, 0.6, 0.9), m=mt['nose'], name='nose')
        jaw = j('jaw', head, (0, -hr * 1.0, -hr * 0.45))
        ball(jaw, hr * 0.42, (0, -hr * 0.4, 0), scale=(0.85, 1.1, 0.45), m=mt['muzzle'], name='jaw')
        for sx in (-1, 1):
            cone(jaw, hr * 0.08, hr * 0.35, (sx * hr * 0.2, -hr * 0.75, 0.0), m=mt['teeth'], name=f'fang{sx}')
            ball(head, hr * 0.13, (sx * hr * 0.42, -hr * 1.25, hr * 0.25), m=mt['eye'], name=f'eye{sx}')
            ear = empty(f'ear{sx}', head, (sx * hr * 0.5, -hr * 0.4, hr * 0.6), (-10, sx * 25, 0))
            ball(ear, 1.0, (0, 0, hr * Bt.get('ears', 1.0) * 0.6), scale=(hr * 0.42, hr * 0.12, hr * Bt.get('ears', 1.0) * 0.75), m=mt['ear'], name=f'ear{sx}')
        span = Bt['span'] / 2
        arm, fore = span * 0.28, span * 0.32
        memb = coat_mat(f'{sid}_membrane', S['coat'].get('membrane', '#2a1d18'), rough=0.6)
        bone = mt['lower']
        for side, sx in (('R', -1), ('L', 1)):
            sh = j('wing' + side, body, (sx * bl * 0.25, -bl * 0.18, bl * 0.12))
            M.rod(sh, (0, 0, 0), (sx * arm, 0.02, 0), bl * 0.05, m=bone, r2=bl * 0.04, name='arm' + side)
            wr = j('wrist' + side, sh, (sx * arm, 0.02, 0))
            # The inner membrane, from the body side to the wrist.
            pts = [(0, -0.01), (sx * arm, 0.0), (sx * arm * 0.95, bl * 0.55), (sx * arm * 0.4, bl * 0.75), (0, bl * 0.6)]
            if sx < 0:
                pts.reverse()
            M.slab(sh, pts, 0.008, (0, 0, -0.004), m=memb, name='membrane_in' + side)
            # Fingers and the outer membrane.
            tips = [(sx * fore, -0.04), (sx * fore * 1.02, bl * 0.35), (sx * fore * 0.75, bl * 0.75), (sx * fore * 0.3, bl * 0.75)]
            for k, (x, y) in enumerate(tips[:3]):
                M.rod(wr, (0, 0, 0), (x, y, 0), bl * 0.028, m=bone, r2=bl * 0.012, name=f'finger{side}{k}')
            pts = [(0, 0), tips[0], (sx * fore * 0.85, bl * 0.12), tips[1], (sx * fore * 0.7, bl * 0.48), tips[2], (sx * fore * 0.3, bl * 0.62), (0, bl * 0.55)]
            if sx < 0:
                pts.reverse()
            M.slab(wr, pts, 0.008, (0, 0, -0.004), m=memb, name='membrane_out' + side)
            cone(wr, bl * 0.03, bl * 0.12, (0, 0, 0), rot=(-90, 0, 0), m=mt['claw'], name='thumb' + side)
            lg = j('leg' + side, body, (sx * bl * 0.15, bl * 0.42, -bl * 0.05), (60, 0, 0))
            E.limb(lg, bl * 0.35, bl * 0.035, bl * 0.03, bone, 'leg' + side)
        rig.q = dict(nose_tip=empty('nose_tip', head, (0, -hr * 2.0, 0)), span=span)

    def bat_frames(rig, S):
        def wings(up, fold=0.0, tilt=0.0):
            return {'wingR': (0, up, 0), 'wingL': (0, -up, 0), 'wristR': (0, 0, -fold), 'wristL': (0, 0, fold), 'body': (tilt, 0, 0)}
        frames = {'idle': add(wings(10, 15), {'@body': (0, 0, 0.05)})}
        flap = [(55, 25, 0.0), (5, -5, 0.04), (-45, -20, 0.08), (15, 40, 0.04)]
        for k, (u, f, z) in enumerate(flap):
            frames[f'walk{k}'] = add(wings(u, f), {'@body': (0, 0, z)})
        frames['attack0'] = add(wings(70, 40), {'head': (-25, 0, 0), 'jaw': (35, 0, 0), 'body': (-15, 0, 0)})
        frames['attack1'] = add(wings(-30, -10), {'head': (15, 0, 0), 'jaw': (45, 0, 0), 'body': (20, 0, 0), '@body': (0, -0.1, -0.05)})
        frames['attack2'] = add(wings(20, 10), {'jaw': (15, 0, 0)})
        frames['pain'] = add(wings(40, 60), {'body': (0, 20, 15), 'head': (-20, 0, 0), 'jaw': (30, 0, 0)})
        frames['death0'] = add(wings(80, 70), {'body': (-30, 0, 0), 'jaw': (40, 0, 0)})
        frames['death1'] = add(wings(60, 90), {'root': (0, 30, 0), 'body': (40, 0, 0)})
        frames['death2'] = add(wings(20, 100), {'root': (0, 60, 20), 'body': (70, 0, 0)})
        frames['death3'] = add(wings(-5, 60), {'body': (88, 0, 0), 'show': ('pool',)})
        frames['death4'] = add(wings(-8, 50), {'body': (90, 0, 0), 'show': ('pool',)})
        return frames

    # ----------------------------------------------------------------- kangaroos

    def hopper_frames(rig, S):
        q = rig.q
        up = S.get('upright', 55)
        T = S['tail']
        base = {'body': (-up, 0, 0), '@body': (0, 0, -0.06), 'neck': (20, 0, 0), 'head': (15, 0, 0), 'legFR': (-35, 0, 0), 'kneeFR': (-60, 0, 0),
                'legFL': (-35, 0, 0), 'kneeFL': (-60, 0, 0), 'tail0': (78 - T['angle'] + up, 0, 0)}

        def hind(dy=0.0, z=0.0, curl=0.0, fold=0.0, spread=1.0):
            out = {}
            for name in ('HR', 'HL'):
                x, y = q['paws'][name]
                out[name] = ((x * spread, y + dy - S.get('feet_fwd', 0.22), q['pz'] + z), curl, q['fold'][1] + fold)
            return {'legs': out}

        frames = {'idle': add(base, hind())}
        hop = [({'@body': (0, 0, -0.08), 'body': (4, 0, 0), 'tail0': (-6, 0, 0)}, hind(0.0)),
               ({'@body': (0, -0.05, 0.06), 'body': (14, 0, 0), 'tail0': (20, 0, 0), 'head': (-10, 0, 0)}, hind(0.22, 0.0, 20, -30)),
               ({'@body': (0, -0.08, 0.1), 'body': (10, 0, 0), 'tail0': (34, 0, 0), 'head': (-12, 0, 0)}, hind(0.3, 0.12, 50, -10)),
               ({'@body': (0, 0, 0.02), 'body': (-2, 0, 0), 'tail0': (12, 0, 0)}, hind(-0.12, 0.04, 10, 10))]
        for k, (b, h) in enumerate(hop):
            frames[f'walk{k}'] = add(base, b, h)
        # A boxing kick: leaning back on the tail, both feet thrown forward.
        frames['attack0'] = add(base, {'body': (-14, 0, 0), '@body': (0, 0.08, 0.05), 'tail0': (-10, 0, 0), 'legFR': (-60, 0, 0), 'legFL': (-40, 0, 0)}, hind(0.05))
        frames['attack1'] = add(base, {'body': (-24, 0, 0), '@body': (0, 0.12, 0.12), 'tail0': (-25, 0, 0)}, hind(-0.45, 0.35, -40, -40))
        frames['attack2'] = add(base, {'body': (-6, 0, 0), '@body': (0, 0.04, 0.02)}, hind(-0.1))
        frames['pain'] = add(base, {'body': (-14, 0, 0), 'head': (-20, 0, 0), 'neck': (-20, 0, 12), 'jaw': (20, 0, 0)}, hind(0.04, spread=1.2))
        frames.update(quad_deaths(rig, S, {}))
        g = add(base, {'body': (30, 0, 0), '@body': (0, 0, -0.12), 'neck': (30, 0, 0), 'head': (10, 0, 0), 'legFR': (-10, 0, 0), 'legFL': (-10, 0, 0)}, hind(0.05))
        frames['graze0'] = g
        frames['graze1'] = add(g, {'head': (-8, 0, 0), 'jaw': (12, 0, 0)})
        return frames

    # ----------------------------------------------------------------- worms and leeches
    # A chain of ringed segments lying along Y (the head towards -Y); the front of the chain
    # rears up. Each joint's segment hangs forward along local -Y.

    def build_worm(rig, sid, S):
        mt = rig.mt = coat_set(sid, S)
        Wm = S['worm']
        n = Wm.get('segs', 12)
        Ln = Wm.get('len', 2.0)
        r0 = Wm['r']
        flat = Wm.get('flat', 1.0)  # leeches are wider than tall
        sl = Ln / n
        j = rig.joint
        band = coat_mat(f'{sid}_band', S['coat'].get('band', S['coat']['base']), rough=0.6)
        rig.q = {}
        t = j('seg0', rig.root, (0, Ln * 0.45, r0 * flat ** -0.5 * 0.0 + r0 / flat))
        radii = []
        for k in range(n):
            u = k / (n - 1)
            # thickest a third of the way from the head, thinner at both ends
            rr = r0 * (0.55 + 0.45 * math.sin(math.pi * min(1.0, (1 - u) * 0.85 + 0.15))) if Wm.get('taper', True) else r0
            radii.append(rr)
        radii.reverse()  # seg0 is the tail end
        for k in range(n):
            rr = radii[k]
            ball(t, 1.0, (0, -sl * 0.5, 0), scale=(rr * flat, sl * 0.62, rr / flat), m=mt['trunk'], name=f'seg{k}')
            if Wm.get('rings', True):
                ball(t, 1.0, (0, -sl * 0.92, 0), scale=(rr * flat * 1.04, sl * 0.12, rr / flat * 1.04), m=band, name=f'ring{k}')
            if Wm.get('spikes') and k % 2 == 0:
                cone(t, rr * 0.12, rr * 0.5, (0, -sl * 0.5, rr / flat * 0.9), rot=(-30, 0, 0), m=mt['horn'], name=f'spike{k}')
            if k < n - 1:
                t = j(f'seg{k + 1}', t, (0, -sl, 0))
        head = t
        rh = radii[-1]
        mouth = j('mouthj', head, (0, -sl, 0))
        if Wm.get('mouth') == 'sucker':
            cyl(mouth, rh * 0.95 * flat, sl * 0.25, (0, -sl * 0.05, 0), m=mt['muzzle'], r2=rh * 0.8 * flat, seg=18, axis='Y', name='sucker')
            cyl(mouth, rh * 0.55 * flat, sl * 0.1, (0, -sl * 0.17, 0), m=mt['mouth'], seg=16, axis='Y', name='sucker_hole')
            for k in range(3):
                a = math.tau * k / 3 + math.pi / 2
                cone(mouth, rh * 0.12, rh * 0.3, (math.cos(a) * rh * 0.3 * flat, -sl * 0.2, math.sin(a) * rh * 0.3 / flat), rot=(90, 0, 0), m=mt['teeth'],
                     name=f'jaw_tooth{k}')
            for sx in (-1, 1):
                ball(head, rh * 0.09, (sx * rh * 0.5 * flat, -sl * 0.75, rh / flat * 0.75), m=mt['eye'], name=f'eye{sx}')
        else:
            # A round maw: three lips that open outwards, ringed with hooked teeth.
            cyl(mouth, rh * 0.75, sl * 0.12, (0, -sl * 0.02, 0), m=mt['mouth'], seg=16, axis='Y', name='throat')
            for k in range(Wm.get('lips', 3)):
                a = math.tau * k / Wm.get('lips', 3) + math.pi / 2
                lip = j(f'lip{k}', mouth, (math.cos(a) * rh * 0.55, 0, math.sin(a) * rh * 0.55), (0, 0, 0))
                lip.rotation_mode = 'XYZ'
                d = Vector((math.cos(a), 0, math.sin(a)))
                rig.q.setdefault('lips', []).append((f'lip{k}', d))
                blob(lip, 1.0, (0, -sl * 0.2, 0), scale=(rh * 0.6, sl * 0.32, rh * 0.6), m=mt['muzzle'], name=f'lip{k}')
                for tth in range(4):
                    b = (tth - 1.5) * 0.35
                    off = Vector((math.cos(a + b), 0, math.sin(a + b))) * rh * 0.35
                    cone(lip, rh * 0.07, rh * 0.35, tuple(off - d * rh * 0.55 + Vector((0, -sl * 0.42, 0))), rot=(90, 0, 0), m=mt['teeth'], name=f'tooth{k}_{tth}')
        rig.q.update(n=n, sl=sl, r0=r0, Ln=Ln, nose_tip=empty('nose_tip', mouth, (0, -sl * 0.3, 0)))
        rig.q.setdefault('lips', [])

    def worm_frames(rig, S):
        q = rig.q
        n = q['n']
        Wm = S['worm']
        rise = Wm.get('rise', 4)  # how many segments at the front rear up

        def body(lift=1.0, wave=0.0, phase=0.0, head=0.0, open_=0.0, curl=0.0, fwd=0.0, roll=0.0):
            p = {'@seg0': (0, fwd, 0)}
            for k in range(n):
                up = 0.0
                if k >= n - rise:
                    i = k - (n - rise)
                    up = -lift * (32 if i == 0 else 14) if i < rise - 1 else lift * 20
                sway = wave * math.sin(phase + k * 0.9)
                p[f'seg{k}'] = (up + (head if k == n - 1 else 0) + (curl if k < n - rise else 0), roll if k == 0 else 0, sway)
            for name, d in q['lips']:
                # swing each lip outwards about the line across it
                axis = Vector((0, 1, 0)).cross(d)
                ang = open_ * 50
                e = Matrix.Rotation(math.radians(ang), 3, axis).to_euler()
                p[name] = tuple(math.degrees(a) for a in e)
            return p

        frames = {'idle': body(1.0, 0.0, open_=0.2)}
        for k in range(4):
            frames[f'walk{k}'] = body(0.85, 10.0, phase=k * math.pi / 2, open_=0.1)
        frames['attack0'] = body(1.35, 0.0, head=-15, open_=1.0, fwd=0.05)
        frames['attack1'] = body(0.4, 0.0, head=25, open_=1.0, fwd=-q['Ln'] * 0.12)
        frames['attack2'] = body(0.8, 0.0, head=5, open_=0.4)
        frames['pain'] = body(1.1, 14.0, phase=1.0, head=-20, open_=0.8)
        frames['death0'] = body(1.4, 8.0, phase=2.0, head=-30, open_=1.0)
        frames['death1'] = body(0.7, 16.0, phase=3.0, head=10, open_=0.8)
        frames['death2'] = body(0.2, 22.0, phase=3.5, head=15, open_=0.6)
        frames['death3'] = add(body(0.0, 26.0, phase=4.0, head=10, open_=0.5), {'show': ('pool',)})
        frames['death4'] = add(body(0.0, 28.0, phase=4.2, head=8, open_=0.5), {'show': ('pool',)})
        return frames

    # ----------------------------------------------------------------- rendering

    BUILDERS = {'quad': (build_quad, quad_frames), 'ape': (build_ape, ape_frames), 'marine': (build_marine, marine_frames),
                'pinniped': (build_pinniped, pinniped_frames), 'bird': (build_bird, bird_frames), 'bat': (build_bat, bat_frames), 'hopper': (build_quad, hopper_frames),
                'worm': (build_worm, worm_frames)}

    def world_points(rig):
        """Every vertex of the visible figure in world space (bounding boxes of turned parts reach
        well past the surface, which left lying bodies floating)."""
        import numpy as np
        bpy.context.view_layer.update()
        out = []
        for o in E.meshes(rig):
            n = len(o.data.vertices)
            if not n:
                continue
            co = np.empty(n * 3, np.float32)
            o.data.vertices.foreach_get('co', co)
            co = co.reshape(n, 3)
            mw = np.array(o.matrix_world, np.float32)
            out.append(co @ mw[:3, :3].T + mw[:3, 3])
        return np.concatenate(out)

    def snap_exact(rig):
        rig.turn.location.z -= float(world_points(rig)[:, 2].min())
        bpy.context.view_layer.update()

    def turning(fname):
        return fname == 'idle' or fname.startswith('walk') or fname.startswith('graze')

    def render_species(sid):
        sp = SPECIES[sid]
        S = sp['body']
        build, frames_fn = BUILDERS[S['kind']]
        M.clear_scene()
        E.lights()
        rig = Rig()
        build(rig, sid, S)
        pool = empty('pool')
        cyl(pool, 0.36, 0.004, (0, 0, 0.002), m=mat(f'pool_{sid}', lin(S.get('blood', '#3a0806')), 0.0, 0.95), seg=24, name='pool_disc', axis='Z')
        frames = frames_fn(rig, S)
        rig.apply(frames['idle'])
        snap_exact(rig)
        ms = E.meshes(rig)
        P = world_points(rig)
        fig_h = float(P[:, 2].max() - P[:, 2].min())
        length = float(P[:, 1].max() - P[:, 1].min())
        width = float(P[:, 0].max() - P[:, 0].min())
        if os.environ.get('SFM_ANIMAL_DEBUG'):
            ext = []
            for o in ms:
                pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
                ext.append((max(abs(p.y) for p in pts) + max(abs(p.z) for p in pts), o.name, [round(min(p.y for p in pts), 2), round(max(p.y for p in pts), 2),
                                                                                              round(min(p.z for p in pts), 2), round(max(p.z for p in pts), 2)]))
            for e in sorted(ext, reverse=True)[:8]:
                print('EXTENT', sid, e[1], e[2])
            print('FIG', sid, round(fig_h, 3), round(length, 3))
        canvas = max(length * S.get('room_x', 1.12), width * S.get('room_x', 1.12), fig_h * S.get('room', 1.3))
        if S.get('real_w'):
            # Flyers are sized by their wingspan.
            height_units = S['real_w'] * U * S.get('scale', 1.0) * fig_h / width
        elif S.get('real_len'):
            # Long swimmers are sized by their length: the top of the picture follows from the shape.
            height_units = S['real_len'] * U * S.get('scale', 1.0) * fig_h / length
        else:
            height_units = S['m'] * U * S.get('scale', 1.0)
        size_units = canvas * height_units / fig_h
        tiles = S.get('tiles') or (1 if size_units <= 1.8 else 2 if size_units <= 3.8 else 3)
        pool.scale = (length * 0.5, length * 0.3, 1)
        M.scene.render.resolution_x = PX * tiles
        M.scene.render.resolution_y = PX * tiles
        cams = {}
        names = []
        only_frames = os.environ.get('SFM_ANIMAL_FRAMES')
        for fname, pose in frames.items():
            if only_frames and fname not in only_frames.split(','):
                continue
            turn = turning(fname)
            for k, angle in enumerate(ANGLES if turn else (0,)):
                rig.turn.location = (0, 0, 0)
                rig.turn.rotation_euler = Euler((0, 0, R(angle)), 'XYZ')
                rig.label = f'{sid} {fname} r{k}'
                rig.apply(pose)
                snap_exact(rig)
                elev = E.DEATH_ELEV.get(fname, E.ELEV)
                if elev not in cams:
                    cams[elev] = E.camera(canvas, elev)
                M.scene.camera = cams[elev]
                if fname.startswith('death'):
                    xs = world_points(rig)[:, 0]
                    rig.turn.location.x -= float(xs.min() + xs.max()) / 2
                    bpy.context.view_layer.update()
                show_pool = 'pool' in pose.get('show', ())
                for o in [pool, *pool.children_recursive]:
                    o.hide_render = not show_pool
                if show_pool:
                    c = (rig.joints.get('body') or rig.joints.get('spine') or rig.joints.get('hips') or rig.joints[f"seg{rig.q.get('n', 2) // 2}"]).matrix_world.translation
                    pool.location = (c.x, c.y, 0)
                name = f'{fname}_r{k}' if turn else fname
                M.render(os.path.join(OUT, f'animal_{sid}_{name}.png'))
                names.append(name)
        return {'height': round(height_units, 4), 'size': round(size_units, 4), 'tiles': tiles, 'frames': names,
                'length': round(length * height_units / fig_h, 4), 'unit': round(height_units / fig_h, 5)}

    def blender_main():
        want = M.ONLY or []
        ids = []
        named = {w for w in want if w in SPECIES}  # asked for by name: always rendered
        for w in want:
            if w == 'all':
                ids += ORDER
            elif w in SPECIES:
                ids.append(w)
            else:
                ids += [s for s in ORDER if SPECIES[s]['pack'] == w]
        meta_path = os.path.join(OUT, 'animals.json')
        for sid in dict.fromkeys(ids):
            t0 = __import__('time').time()
            if os.environ.get('SFM_ANIMAL_RESUME') and sid not in named and os.path.exists(meta_path):
                # pick up after a crash: skip animals whose frames are all there already
                with open(meta_path) as f:
                    done = json.load(f).get(sid)
                if done and all(os.path.exists(os.path.join(OUT, f'animal_{sid}_{n}.png')) for n in done['frames']) and min(os.path.getmtime(os.path.join(OUT, f"animal_{sid}_{n}.png")) for n in done["frames"]) > float(os.environ['SFM_ANIMAL_RESUME']):
                    print(f'ANIMAL {sid} already rendered', flush=True)
                    continue
            info = None
            for attempt in range(2):  # a second go: on this PC the graphics driver now and then fails a render
                try:
                    info = render_species(sid)
                    break
                except Exception:  # one broken animal must not stop the rest of a long job
                    __import__('traceback').print_exc()
                    print(f'ANIMAL {sid} FAILED (attempt {attempt + 1})', flush=True)
            if info is None:
                continue
            meta = {}
            if os.path.exists(meta_path):
                with open(meta_path) as f:
                    meta = json.load(f)
            if os.environ.get('SFM_ANIMAL_FRAMES') and sid in meta:
                info['frames'] = meta[sid]['frames']
            meta[sid] = info
            with open(meta_path, 'w') as f:
                json.dump(meta, f, indent=1)
            print(f'ANIMAL {sid} {len(info["frames"])} frames in {__import__("time").time() - t0:.0f}s', flush=True)
        print('ANIMALS DONE', OUT)

    blender_main()


# ===================================================================== catalog claims

# (category, sub-category, catalog name, creature ids, note). Ids from other packs are
# claimed only when those packs exist; an entry with nothing built yet is left out.
_AT = ('Enemies and monsters', 'Animal threats')
_AW = 'Animals and wildlife'
CLAIMS = [
    (*_AT, 'Wolf', ['rabid_wolf', 'wolf'], 'Rabid wolf (hostile, mangy, frothing); the plain wolf is defensive.'),
    (*_AT, 'Wild dog', ['feral_dog'], 'Feral mongrel that hunts in packs.'),
    (*_AT, 'Bear', ['maneater_bear'], 'Huge scarred man-eating grizzly.'),
    (*_AT, 'Boar', ['razorback'], 'Giant red-eyed boar with a bristle crest.'),
    (*_AT, 'Bat', ['vampire_bat'], 'Hostile flying vampire bat.'),
    (*_AT, 'Giant bat', ['giant_bat'], ''),
    (*_AT, 'Rat', ['plague_rat'], 'Diseased sewer rat that swarms.'),
    (*_AT, 'Giant rat', ['giant_rat'], 'Dog-sized rat.'),
    (*_AT, 'Mutated wildlife', ['mutant_stag'], 'Mutated stag with growths and glowing eyes.'),
    (*_AT, 'Predatory alien animal', ['alien_prowler'], ''),
    (*_AT, 'Swamp creature', ['swamp_beast'], 'Moss-grown bear-shaped swamp beast.'),
    (*_AT, 'Cave predator', ['cave_stalker'], 'Pale blind cave cat.'),
    (*_AT, 'Feral cat', ['feral_cat'], ''),
    (*_AT, 'Mutated livestock', ['mutant_bull'], 'Tumour-covered mutated bull.'),
    (*_AT, 'Hostile primate', ['rabid_baboon'], 'Rabid baboon.'),
    (*_AT, 'Giant worm', ['giant_worm'], ''),
    (*_AT, 'Giant leech', ['giant_leech'], ''),
    (*_AT, 'Mountain lion', ['mountain_lion'], 'Hostile scarred mountain lion (the Big cats cougar is the calm one).'),
    (*_AT, 'Scorpion', ['bug_giant_scorpion'], 'Made by the insects pack (monsters-insects).'),
    (*_AT, 'Venomous creature', ['bug_venom_spider'], 'Venomous spider from the insects pack (monsters-insects).'),
    (_AW, 'Big cats', 'Lion', ['lion'], ''),
    (_AW, 'Big cats', 'Tiger', ['tiger'], ''),
    (_AW, 'Big cats', 'Leopard', ['leopard'], ''),
    (_AW, 'Big cats', 'Jaguar', ['jaguar'], ''),
    (_AW, 'Big cats', 'Cheetah', ['cheetah'], ''),
    (_AW, 'Big cats', 'Snow leopard', ['snow_leopard'], ''),
    (_AW, 'Big cats', 'Panther', ['panther'], 'Black leopard.'),
    (_AW, 'Big cats', 'Cougar/mountain lion', ['cougar', 'mountain_lion'], 'Calm cougar, plus the hostile mountain lion from Animal threats.'),
    (_AW, 'Big cats', 'Lynx', ['lynx'], ''),
    (_AW, 'Big cats', 'Caracal', ['caracal'], ''),
    (_AW, 'Big cats', 'Bobcat', ['bobcat'], ''),
    (_AW, 'Canids', 'Wolf', ['wolf'], ''),
    (_AW, 'Canids', 'Fox', ['fox'], ''),
    (_AW, 'Canids', 'Arctic fox', ['arctic_fox'], ''),
    (_AW, 'Canids', 'Coyote', ['coyote'], ''),
    (_AW, 'Canids', 'Jackal', ['jackal'], ''),
    (_AW, 'Canids', 'Hyena', ['hyena'], ''),
    (_AW, 'Canids', 'African wild dog', ['african_wild_dog'], ''),
    (_AW, 'Canids', 'Domestic dog', ['dog'], ''),
    (_AW, 'Canids', 'Dingo', ['dingo'], ''),
    (_AW, 'Canids', 'Wild dog', ['feral_dog', 'african_wild_dog', 'dingo'], 'Feral dog, African wild dog and dingo.'),
    (_AW, 'Bears', 'Brown bear', ['brown_bear'], ''),
    (_AW, 'Bears', 'Black bear', ['black_bear'], ''),
    (_AW, 'Bears', 'Polar bear', ['polar_bear'], ''),
    (_AW, 'Bears', 'Panda', ['panda'], ''),
    (_AW, 'Bears', 'Spectacled bear', ['spectacled_bear'], ''),
    (_AW, 'Bears', 'Grizzly bear', ['grizzly'], ''),
    (_AW, 'Large mammals', 'Elephant', ['elephant'], ''),
    (_AW, 'Large mammals', 'Rhinoceros', ['rhino'], ''),
    (_AW, 'Large mammals', 'Hippopotamus', ['hippo'], ''),
    (_AW, 'Large mammals', 'Giraffe', ['giraffe'], ''),
    (_AW, 'Large mammals', 'Zebra', ['zebra'], ''),
    (_AW, 'Large mammals', 'Buffalo', ['buffalo'], ''),
    (_AW, 'Large mammals', 'Bison', ['bison'], ''),
    (_AW, 'Large mammals', 'Wildebeest', ['wildebeest'], ''),
    (_AW, 'Large mammals', 'Antelope', ['antelope'], ''),
    (_AW, 'Large mammals', 'Gazelle', ['gazelle'], ''),
    (_AW, 'Large mammals', 'Camel', ['camel'], ''),
    (_AW, 'Large mammals', 'Dromedary', ['dromedary'], ''),
    (_AW, 'Large mammals', 'Llama', ['llama'], ''),
    (_AW, 'Large mammals', 'Alpaca', ['alpaca'], ''),
    (_AW, 'Large mammals', 'Cattle', ['highland_cattle', 'cow', 'bull', 'ox'], 'Shaggy highland cattle, plus the farm cow, bull and ox.'),
    (_AW, 'Large mammals', 'Wild boar', ['wild_boar'], ''),
    (_AW, 'Deer family', 'Deer', ['deer'], ''),
    (_AW, 'Deer family', 'Elk', ['elk'], ''),
    (_AW, 'Deer family', 'Moose', ['moose'], ''),
    (_AW, 'Deer family', 'Reindeer', ['reindeer'], ''),
    (_AW, 'Deer family', 'Caribou', ['reindeer'], 'Caribou and reindeer are the same animal: one asset.'),
    (_AW, 'Deer family', 'Fallow deer', ['fallow_deer'], ''),
    (_AW, 'Farm animals', 'Horse', ['horse'], ''),
    (_AW, 'Farm animals', 'Donkey', ['donkey'], ''),
    (_AW, 'Farm animals', 'Mule', ['mule'], ''),
    (_AW, 'Farm animals', 'Cow', ['cow'], ''),
    (_AW, 'Farm animals', 'Bull', ['bull'], ''),
    (_AW, 'Farm animals', 'Ox', ['ox'], ''),
    (_AW, 'Farm animals', 'Sheep', ['sheep'], ''),
    (_AW, 'Farm animals', 'Ram', ['ram'], ''),
    (_AW, 'Farm animals', 'Goat', ['goat'], ''),
    (_AW, 'Farm animals', 'Pig', ['pig'], ''),
    (_AW, 'Farm animals', 'Boar', ['wild_boar'], 'A boar looks the same on a farm or in the wild: shares the wild boar.'),
    (_AW, 'Farm animals', 'Chicken', ['chicken'], ''),
    (_AW, 'Farm animals', 'Rooster', ['rooster'], ''),
    (_AW, 'Farm animals', 'Turkey', ['turkey'], ''),
    (_AW, 'Farm animals', 'Duck', ['duck'], ''),
    (_AW, 'Farm animals', 'Goose', ['goose'], ''),
    (_AW, 'Small mammals', 'Rabbit', ['rabbit'], ''),
    (_AW, 'Small mammals', 'Hare', ['hare'], ''),
    (_AW, 'Small mammals', 'Squirrel', ['squirrel'], ''),
    (_AW, 'Small mammals', 'Chipmunk', ['chipmunk'], ''),
    (_AW, 'Small mammals', 'Rat', ['rat'], ''),
    (_AW, 'Small mammals', 'Mouse', ['mouse'], ''),
    (_AW, 'Small mammals', 'Hamster', ['hamster'], ''),
    (_AW, 'Small mammals', 'Hedgehog', ['hedgehog'], ''),
    (_AW, 'Small mammals', 'Mole', ['mole'], ''),
    (_AW, 'Small mammals', 'Bat', ['bat'], ''),
    (_AW, 'Small mammals', 'Raccoon', ['raccoon'], ''),
    (_AW, 'Small mammals', 'Skunk', ['skunk'], ''),
    (_AW, 'Small mammals', 'Badger', ['badger'], ''),
    (_AW, 'Small mammals', 'Otter', ['otter'], ''),
    (_AW, 'Small mammals', 'Beaver', ['beaver'], ''),
    (_AW, 'Small mammals', 'Weasel', ['weasel'], ''),
    (_AW, 'Small mammals', 'Ferret', ['ferret'], ''),
    (_AW, 'Small mammals', 'Mink', ['mink'], ''),
    (_AW, 'Small mammals', 'Mongoose', ['mongoose'], ''),
    (_AW, 'Small mammals', 'Meerkat', ['meerkat'], ''),
    (_AW, 'Small mammals', 'Armadillo', ['armadillo'], ''),
    (_AW, 'Small mammals', 'Porcupine', ['porcupine'], ''),
    (_AW, 'Small mammals', 'Sloth', ['sloth'], ''),
    (_AW, 'Small mammals', 'Monkey', ['monkey'], ''),
    (_AW, 'Primates', 'Gorilla', ['gorilla'], ''),
    (_AW, 'Primates', 'Chimpanzee', ['chimpanzee'], ''),
    (_AW, 'Primates', 'Orangutan', ['orangutan'], ''),
    (_AW, 'Primates', 'Baboon', ['baboon'], ''),
    (_AW, 'Primates', 'Macaque', ['macaque'], ''),
    (_AW, 'Primates', 'Lemur', ['lemur'], ''),
    (_AW, 'Primates', 'Mandrill', ['mandrill'], ''),
    (_AW, 'Primates', 'Gibbon', ['gibbon'], ''),
    (_AW, 'Australian and unusual mammals', 'Kangaroo', ['kangaroo'], ''),
    (_AW, 'Australian and unusual mammals', 'Wallaby', ['wallaby'], ''),
    (_AW, 'Australian and unusual mammals', 'Koala', ['koala'], ''),
    (_AW, 'Australian and unusual mammals', 'Wombat', ['wombat'], ''),
    (_AW, 'Australian and unusual mammals', 'Tasmanian devil', ['tasmanian_devil'], ''),
    (_AW, 'Australian and unusual mammals', 'Platypus', ['platypus'], ''),
    (_AW, 'Australian and unusual mammals', 'Echidna', ['echidna'], ''),
    (_AW, 'Marine mammals', 'Whale', ['whale', 'blue_whale', 'humpback'], ''),
    (_AW, 'Marine mammals', 'Blue whale', ['blue_whale'], ''),
    (_AW, 'Marine mammals', 'Humpback whale', ['humpback'], ''),
    (_AW, 'Marine mammals', 'Orca', ['orca'], ''),
    (_AW, 'Marine mammals', 'Dolphin', ['dolphin'], ''),
    (_AW, 'Marine mammals', 'Porpoise', ['porpoise'], ''),
    (_AW, 'Marine mammals', 'Seal', ['seal'], ''),
    (_AW, 'Marine mammals', 'Sea lion', ['sea_lion'], ''),
    (_AW, 'Marine mammals', 'Walrus', ['walrus'], ''),
    (_AW, 'Marine mammals', 'Manatee', ['manatee'], ''),
    (_AW, 'Marine mammals', 'Dugong', ['dugong'], ''),
    (_AW, 'Other wildlife', 'Tapir', ['tapir'], ''),
    (_AW, 'Other wildlife', 'Okapi', ['okapi'], ''),
    (_AW, 'Other wildlife', 'Capybara', ['capybara'], ''),
    (_AW, 'Other wildlife', 'Anteater', ['anteater'], ''),
    (_AW, 'Other wildlife', 'Pangolin', ['pangolin'], ''),
    (_AW, 'Other wildlife', 'Hyrax', ['hyrax'], ''),
    (_AW, 'Other wildlife', 'Aardvark', ['aardvark'], ''),
]
# Animal threats that are not mammals: claimed from other packs when they exist, else blocked.
NOT_MAMMALS = {
    'Snake': (['snake', 'cobra', 'python', 'rattlesnake', 'viper'], 'reptiles'),
    'Giant snake': (['giant_snake', 'python', 'constrictor', 'boa'], 'reptiles'),
    'Crocodile': (['crocodile'], 'reptiles'),
    'Alligator': (['alligator'], 'reptiles'),
    'Raven': (['raven'], 'birds'),
    'Eagle': (['eagle'], 'birds'),
    'Shark': (['shark', 'great_white_shark'], 'marine life'),
    'Giant spider crab': (['giant_spider_crab', 'spider_crab'], 'marine life'),
}
# The review pass each animal was last checked at (its review sheet in tools/art/out/animals).
# Pass 3 (2026-12-06): every frame of the final default-sample render on a contact sheet, plus the pack line-up.
_PASS3 = 'pass 3, 2026-12-06: every frame on its review sheet, and the pack line-up'
REVIEWED = {sid: _PASS3 for sid in (
    'lion', 'tiger', 'leopard', 'jaguar', 'cheetah', 'snow_leopard', 'panther', 'cougar', 'lynx', 'caracal', 'bobcat', 'wolf', 'fox', 'arctic_fox',
    'coyote', 'jackal', 'hyena', 'african_wild_dog', 'dog', 'dingo', 'brown_bear', 'grizzly', 'black_bear', 'polar_bear', 'panda', 'spectacled_bear',
    'elephant', 'rhino', 'hippo', 'giraffe', 'zebra', 'buffalo', 'bison', 'wildebeest', 'antelope', 'gazelle', 'camel', 'dromedary', 'llama',
    'alpaca', 'highland_cattle', 'wild_boar', 'deer', 'elk', 'moose', 'reindeer', 'fallow_deer', 'horse', 'donkey', 'mule', 'cow', 'bull', 'ox',
    'sheep', 'ram', 'goat', 'pig', 'chicken', 'rooster', 'turkey', 'duck', 'goose', 'rabbit', 'hare', 'squirrel', 'chipmunk', 'rat', 'mouse',
    'hamster', 'hedgehog', 'mole', 'bat', 'raccoon', 'skunk', 'weasel', 'ferret', 'badger', 'mink', 'otter', 'beaver', 'mongoose', 'meerkat',
    'armadillo', 'porcupine', 'sloth', 'gorilla', 'chimpanzee', 'orangutan', 'gibbon', 'monkey', 'macaque', 'baboon', 'mandrill', 'lemur', 'kangaroo',
    'wallaby', 'koala', 'wombat', 'tasmanian_devil', 'platypus', 'echidna', 'tapir', 'okapi', 'capybara', 'anteater', 'pangolin', 'hyrax', 'aardvark',
    'whale', 'blue_whale', 'humpback', 'orca', 'dolphin', 'porpoise', 'manatee', 'dugong', 'seal', 'sea_lion', 'walrus', 'rabid_wolf', 'feral_dog',
    'maneater_bear', 'razorback', 'vampire_bat', 'giant_bat', 'plague_rat', 'giant_rat', 'mutant_stag', 'alien_prowler', 'swamp_beast',
    'cave_stalker', 'feral_cat', 'mutant_bull', 'rabid_baboon', 'mountain_lion', 'giant_worm', 'giant_leech',
)}


def claims_main():
    have = {}
    for f in sorted(os.listdir(CREATURES)):
        if f.endswith('.json'):
            d = json.load(open(os.path.join(CREATURES, f), encoding='utf-8'))
            for cid in d.get('creatures', {}):
                have[cid] = d.get('pack', f[:-5])
    out = []
    for cat, sub, name, ids, note in CLAIMS:
        got = [i for i in ids if i in have]
        mine = [i for i in got if i in SPECIES]
        if not got or any(i in SPECIES and i not in have for i in ids[:1]):
            continue
        passes = sorted({REVIEWED[i] for i in mine if i in REVIEWED})
        notes = ' '.join(x for x in (note, ('Review sheets checked: ' + '; '.join(passes) + '.') if passes else '') if x)
        e = {'name': name, 'cat': cat, 'sub': sub, 'covers': [f'creature:{i}' for i in got]}
        if notes:
            e['notes'] = notes
        out.append(e)
    for name, (cands, who) in NOT_MAMMALS.items():
        got = [i for i in cands if i in have]
        e = {'name': name, 'cat': _AT[0], 'sub': _AT[1]}
        if got:
            e['covers'] = [f'creature:{i}' for i in got]
            e['notes'] = f'Made by the {who} pack ({have[got[0]]}).'
        else:
            e['blocked'] = (f'Not a mammal: it belongs to the {who} artists (tools/art/animals.py only builds mammals and farm birds), '
                            f'and no {who} pack has one yet. Claim it once theirs exists.')
        out.append(e)
    path = os.path.join(ROOT, 'docs', 'catalog', 'claims', 'animals.json')
    with open(path, 'w', newline='\n', encoding='utf-8') as f:
        f.write(json.dumps(out, indent=1, ensure_ascii=False) + '\n')
    print(f'claims: {sum(1 for e in out if "covers" in e)} covered, {sum(1 for e in out if "blocked" in e)} blocked -> {path}')


# ===================================================================== sheets (plain Python)

PLAYER_RADIUS = 0.24
COLS = 8
DEATH_ELEV = {'death2': 20, 'death3': 38, 'death4': 38}  # the same as in enemies.py
RENDERS = os.path.join(ROOT, 'tools', 'art', 'out', 'animals', 'renders')
REVIEW = os.path.join(ROOT, 'tools', 'art', 'out', 'animals')
CREATURES = os.path.join(ROOT, 'src', 'assets', 'builtin', 'creatures')


def attack_defs(style, radius, extra=None):
    """The attacks for an attack style, using only the kinds the game knows (melee, leap, ...)."""
    near = round(radius + PLAYER_RADIUS + 0.4, 2)
    A = []
    if style in ('pounce', 'bite', 'claw', 'peck', 'swipe'):
        A.append({'kind': 'melee', 'steps': [{'frame': 'attack0', 'time': 0.2}, {'frame': 'attack1', 'time': 0.14, 'act': True}, {'frame': 'attack2', 'time': 0.22}],
                  'minRange': 0, 'maxRange': near, 'cooldown': 0.6})
    elif style in ('gore', 'butt', 'ram', 'tusk', 'slap'):
        A.append({'kind': 'melee', 'steps': [{'frame': 'attack0', 'time': 0.34}, {'frame': 'attack1', 'time': 0.16, 'act': True}, {'frame': 'attack2', 'time': 0.3}],
                  'minRange': 0, 'maxRange': round(near + 0.1, 2), 'cooldown': 1.0})
    elif style in ('rear', 'stand', 'stomp', 'trunk'):
        A.append({'kind': 'melee', 'steps': [{'frame': 'attack0', 'time': 0.45}, {'frame': 'attack1', 'time': 0.16, 'act': True}, {'frame': 'attack2', 'time': 0.3}],
                  'minRange': 0, 'maxRange': round(near + 0.15, 2), 'cooldown': 1.2})
    if style == 'pounce' or (extra or {}).get('leap'):
        A.append({'kind': 'leap', 'steps': [{'frame': 'attack0', 'time': 0.3}, {'frame': 'attack1', 'time': 0.4, 'act': True}, {'frame': 'attack2', 'time': 0.3}],
                  'minRange': round(near + 0.6, 2), 'maxRange': round(max(3.0, near + 2.6), 2), 'cooldown': 1.5})
    return A


def creature_entry(sid, info):
    sp = SPECIES[sid]
    S = sp['body']
    names = info['frames']
    length = info.get('length', info['size'] * 0.8)
    radius = round(min(1.1, max(0.1, sp.get('radius', 0.3 * length + 0.05 * info['height']))), 2)
    G = S.get('gait', {})
    gallop = G.get('kind') in ('gallop', 'bound')
    stride = round(G.get('stride', 0.5) * info.get('unit', info['height']) / 2 * (1.5 if gallop else 1.0), 3)
    d = {
        'radius': radius,
        'height': round(info['height'] * 8 * 0.95, 1),
        'stride': max(0.02, stride),
        'painChance': sp.get('pain', 0.4),
        'keepAway': sp.get('keepAway', 0),
        'blood': sp.get('blood', 'blood'),
        'attacks': attack_defs(S.get('attack', 'bite'), radius, sp.get('attacks')),
    }
    if sp.get('moves', 'walk') == 'swim' or sp.get('swims'):
        d['swims'] = True
    e = {
        'name': sp['name'],
        'group': sp.get('group', 'animals'),
        'family': sp['family'],
        'tags': sp.get('tags', []),
        'packs': sp.get('packs', ['survival']),
        'sheet': {
            'file': f'{sid}.png', 'cols': COLS, 'tiles': info.get('tiles', 1), 'size': info['size'], 'height': info['height'], 'frames': names,
            'ground': [round(1.5 + 7 * math.sin(math.radians(DEATH_ELEV[n])), 2) if n in DEATH_ELEV else 1.5 for n in names],
        },
        'def': d,
        'stats': sp['stats'],
        'temper': sp.get('temper', 'passive'),
        'moves': sp.get('moves', 'walk'),
    }
    if sp.get('moves') == 'fly':
        e['fly'] = {'height': sp.get('fly_height', 4)}
    e['voice'] = {'preset': sp['voice'][0], 'pitch': sp['voice'][1]}
    e['boss'] = False
    e['notes'] = sp.get('notes', '')
    return e


def sheets_main(only):
    import numpy as np
    from PIL import Image, ImageDraw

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
        return np.where(((sat >= 0.45) & (mx >= 0.45)) | (mx >= 0.9), 0, 1)

    def figure_sheet(sid, info):
        """Every frame in one sheet, 8 a row, one palette for all of them (as tools/art/sprites.py does)."""
        names = info['frames']
        cell = 64 * info.get('tiles', 1)
        smalls = [harden(Image.open(os.path.join(RENDERS, f'animal_{sid}_{n}.png')).convert('RGBA').resize((cell, cell), Image.Resampling.BOX)) for n in names]
        strip = Image.new('RGBA', (cell * len(smalls), cell))
        for k, im in enumerate(smalls):
            strip.paste(im, (k * cell, 0))
        vis = np.array(strip)[:, :, 3] > 0
        which_all = accent_split(strip)
        palettes = []
        for g, n in enumerate((12, 40)):
            px = np.array(strip)[:, :, :3][vis & (which_all == g)]
            palettes.append(Image.fromarray(px.reshape(1, -1, 3).astype(np.uint8), 'RGB').quantize(colors=n, method=Image.Quantize.MEDIANCUT) if len(px) else None)
        rows = math.ceil(len(names) / COLS)
        atlas = Image.new('RGBA', (COLS * cell, rows * cell), (0, 0, 0, 0))
        for k, im in enumerate(smalls):
            which = accent_split(im)
            q = np.zeros((cell, cell, 4), np.uint8)
            for g, pal in enumerate(palettes):
                if pal is not None:
                    part = np.array(im.convert('RGB').quantize(palette=pal, dither=Image.Dither.NONE).convert('RGBA'))
                    q[which == g] = part[which == g]
            q = Image.fromarray(q)
            q.putalpha(im.getchannel('A'))
            arr = np.array(q)
            arr[arr[:, :, 3] == 0, :3] = 0
            atlas.paste(outline(Image.fromarray(arr)), ((k % COLS) * cell, (k // COLS) * cell))
        return atlas

    meta = json.load(open(os.path.join(RENDERS, 'animals.json')))
    ids = [s for s in ORDER if s in meta and (not only or s in only or SPECIES[s]['pack'] in only)]
    packs = {}
    for sid in ids:
        info = meta[sid]
        sp = SPECIES[sid]
        atlas = figure_sheet(sid, info)
        d = os.path.join(CREATURES, sp['pack'])
        os.makedirs(d, exist_ok=True)
        atlas.save(os.path.join(d, f'{sid}.png'), optimize=True)
        packs.setdefault(sp['pack'], []).append(sid)
        # A review sheet of every frame, big, with the frame names.
        cell = 64 * info.get('tiles', 1)
        z = max(1, 128 // cell * 2) if cell < 128 else (2 if cell == 128 else 1)
        big = atlas.resize((atlas.width * z, atlas.height * z), Image.Resampling.NEAREST)
        rv = Image.new('RGB', (big.width, big.height + 24), (58, 62, 70))
        rv.paste(big, (0, 24), big)
        dr = ImageDraw.Draw(rv)
        dr.text((6, 6), f"{sp['name']} ({sid})  size {info['size']}  height {info['height']}  tiles {info.get('tiles', 1)}", fill=(255, 255, 255))
        for k, n in enumerate(info['frames']):
            dr.text(((k % COLS) * cell * z + 3, 24 + (k // COLS) * cell * z + 2), n, fill=(200, 210, 220))
        rv.save(os.path.join(REVIEW, f'review_{sid}.png'))
    # Pack files: every species of the pack whose sheet has been built.
    def built(s):
        return s in meta and os.path.exists(os.path.join(CREATURES, SPECIES[s]['pack'], f'{s}.png'))
    for pack in sorted({SPECIES[s]['pack'] for s in ORDER if built(s)}):
        sids = [s for s in ORDER if built(s) and SPECIES[s]['pack'] == pack]
        out = {'pack': pack, 'creatures': {s: creature_entry(s, meta[s]) for s in sids}}
        with open(os.path.join(CREATURES, f'{pack}.json'), 'w', newline='\n') as f:
            f.write(json.dumps(out, indent=1) + '\n')
    # A line-up per pack: each animal standing side on, at its size in the world, next to a person.
    for pack, sids in packs.items():
        all_s = [s for s in ORDER if built(s) and SPECIES[s]['pack'] == pack]
        ppu = 96  # pixels per map unit in the line-up
        soldier = Image.open(os.path.join(ROOT, 'src', 'assets', 'builtin', 'enemies', 'soldier.png')).convert('RGBA').crop((0, 0, 64, 64))
        items = [('person', soldier, 1.0)]
        for s in all_s:
            info = meta[s]
            cell = 64 * info.get('tiles', 1)
            atlas = Image.open(os.path.join(CREATURES, pack, f'{s}.png')).convert('RGBA')
            k = info['frames'].index('idle_r2')
            fr = atlas.crop(((k % COLS) * cell, (k // COLS) * cell, (k % COLS + 1) * cell, (k // COLS + 1) * cell))
            items.append((s, fr, info['size']))
        W = sum(max(40, int(sz * ppu)) + 8 for _, _, sz in items) + 8
        Hh = max(int(sz * ppu) for _, _, sz in items) + 30
        img = Image.new('RGB', (W, Hh), (70, 76, 84))
        dr = ImageDraw.Draw(img)
        x = 8
        for s, fr, sz in items:
            px = max(1, int(sz * ppu))
            im = fr.resize((px, px), Image.Resampling.NEAREST)
            img.paste(im, (x, Hh - 20 - px), im)
            dr.text((x, Hh - 16), s[:14], fill=(230, 230, 230))
            x += max(40, px) + 8
        img.save(os.path.join(REVIEW, f'lineup_{pack}.png'))
    print('sheets:', ', '.join(ids))


if not IN_BLENDER and __name__ == '__main__':
    args = sys.argv[1:]
    if args and args[0] == 'sheets':
        sheets_main(set(args[1].split(',')) if len(args) > 1 else None)
    elif args and args[0] == 'claims':
        claims_main()
    else:
        print(__doc__)
