"""
People for Simple FPS Maker: civilians, workers, medical and science staff, soldiers and
police, historical and fantasy folk, science-fiction crews and synthetics, and hostile
humans. Every one is the same parametric person (tools/art/enemies.py's joint rig and
humanoid body) given a build, a skin tone, hair, a face, clothes, armour, a hat and the
things it carries, then posed for every frame and rendered with Blender like the enemies.
Everything is built here from boxes, cylinders and spheres. No downloaded models, asset
libraries, reference images or AI tools are used.

Two steps:

  node tools/art/blender-queue.mjs tools/art/people.py -- tools/art/out/people/renders <which>
      renders the frames (<which>: comma-separated ids, pack names such as people-civilians,
      or all). SFM_SAMPLES=12 for quick test renders; SFM_PEOPLE_FRAMES=idle,attack0 renders
      only those frames (review only).

  python tools/art/people.py sheets [which]
      (plain Python, no Blender) turns the renders into the game's sheets
      src/assets/builtin/creatures/<pack>/<id>.png, writes the pack files
      src/assets/builtin/creatures/<pack>.json and review sheets in tools/art/out/people/.

Friendly people (group "people") have idle actions as graze frames (looking round, writing
on a clipboard, sweeping, talking, working, praying), and their attack frames are hands up
(attack0) and cowering (attack1): they never attack. Hostile humans (group "humans") have
real attacks the game knows (burst for gunfire, melee, fireball, volley).
"""
import copy
import json
import math
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
CREATURES = os.path.join(ROOT, 'src', 'assets', 'builtin', 'creatures')
OUT_PEOPLE = os.path.join(ROOT, 'tools', 'art', 'out', 'people')
RENDERS = os.path.join(OUT_PEOPLE, 'renders')

try:
    import bpy  # noqa: F401
    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False

# The canvas: like the soldier, a 64 px frame covers 1 map unit and a person of the
# soldier's height stands 0.8 units tall. REF_HEIGHT is the soldier's height in Blender
# units (helmet to soles, measured), so every person shares one scale.
REF_HEIGHT = 1.9014
UNIT = 0.8 / REF_HEIGHT  # map units per Blender unit

# --------------------------------------------------------------------- colours (linear RGB)

COL = {
    # neutrals
    'white': (0.72, 0.72, 0.7), 'labwhite': (0.74, 0.76, 0.78), 'offwhite': (0.58, 0.56, 0.5), 'linen': (0.62, 0.56, 0.42),
    'cream': (0.6, 0.5, 0.33), 'bone': (0.62, 0.57, 0.46), 'black': (0.016, 0.016, 0.018), 'charcoal': (0.035, 0.035, 0.04), 'darkgrey': (0.07, 0.07, 0.075),
    'grey': (0.17, 0.17, 0.18), 'midgrey': (0.27, 0.27, 0.28), 'lightgrey': (0.42, 0.42, 0.43), 'slate': (0.1, 0.12, 0.15),
    'steelblue': (0.12, 0.18, 0.26),
    # blues
    'navy': (0.012, 0.02, 0.07), 'darkblue': (0.02, 0.035, 0.12), 'blue': (0.03, 0.08, 0.32), 'royal': (0.03, 0.06, 0.42),
    'skyblue': (0.22, 0.42, 0.7), 'paleblue': (0.42, 0.52, 0.66), 'denim': (0.045, 0.085, 0.17), 'teal': (0.02, 0.18, 0.19),
    'scrubblue': (0.1, 0.24, 0.42), 'policeblue': (0.02, 0.04, 0.11),
    # reds and pinks
    'red': (0.42, 0.03, 0.025), 'brightred': (0.6, 0.04, 0.03), 'darkred': (0.14, 0.014, 0.012), 'maroon': (0.2, 0.025, 0.03),
    'crimson': (0.32, 0.01, 0.03), 'pink': (0.62, 0.26, 0.32), 'rose': (0.45, 0.12, 0.15), 'rust': (0.3, 0.08, 0.025),
    # oranges and yellows
    'orange': (0.7, 0.2, 0.02), 'hivis': (0.72, 0.78, 0.02), 'hiorange': (0.85, 0.25, 0.01), 'yellow': (0.72, 0.5, 0.03),
    'mustard': (0.45, 0.3, 0.03), 'gold': (0.6, 0.42, 0.12), 'amber': (0.7, 0.32, 0.03),
    # greens
    'green': (0.04, 0.17, 0.04), 'darkgreen': (0.015, 0.06, 0.02), 'olive': (0.085, 0.1, 0.045), 'drab': (0.13, 0.12, 0.06),
    'forest': (0.025, 0.09, 0.03), 'sage': (0.2, 0.26, 0.16), 'scrubgreen': (0.08, 0.26, 0.2), 'lime': (0.25, 0.55, 0.05),
    'moss': (0.08, 0.12, 0.03), 'cyan': (0.1, 0.75, 0.85),
    # browns
    'khaki': (0.3, 0.25, 0.14), 'tan': (0.36, 0.25, 0.13), 'sand': (0.46, 0.36, 0.2), 'brown': (0.12, 0.06, 0.025),
    'darkbrown': (0.045, 0.024, 0.012), 'leather': (0.2, 0.085, 0.03), 'saddle': (0.3, 0.13, 0.04), 'chestnut': (0.18, 0.06, 0.02),
    'tweed': (0.16, 0.11, 0.06), 'straw': (0.55, 0.42, 0.16), 'wood': (0.3, 0.135, 0.05), 'darkwood': (0.12, 0.05, 0.02),
    'fur': (0.22, 0.15, 0.09), 'darkfur': (0.08, 0.055, 0.035), 'whitefur': (0.6, 0.58, 0.54),
    # purples
    'purple': (0.12, 0.03, 0.2), 'violet': (0.22, 0.06, 0.38), 'plum': (0.1, 0.02, 0.08), 'lilac': (0.4, 0.28, 0.55),
    # metals (used with metal=True pieces)
    'steel': (0.55, 0.56, 0.58), 'iron': (0.22, 0.22, 0.23), 'bronze': (0.5, 0.3, 0.1), 'brass': (0.6, 0.42, 0.12),
    'silver': (0.7, 0.7, 0.72), 'copper': (0.55, 0.22, 0.09), 'gunmetal': (0.07, 0.075, 0.085), 'chrome': (0.8, 0.8, 0.82),
    # others
    'smoke': (0.03, 0.035, 0.04), 'magenta': (0.75, 0.05, 0.55),
}
SKIN = {  # from very light to very dark
    1: (0.62, 0.42, 0.32), 2: (0.54, 0.34, 0.24), 3: (0.45, 0.27, 0.17), 4: (0.35, 0.2, 0.11),
    5: (0.24, 0.125, 0.065), 6: (0.15, 0.075, 0.04), 7: (0.09, 0.045, 0.026), 8: (0.055, 0.029, 0.018),
}
HAIR = {
    'black': (0.012, 0.011, 0.011), 'darkbrown': (0.035, 0.02, 0.012), 'brown': (0.09, 0.05, 0.025),
    'lightbrown': (0.18, 0.11, 0.05), 'auburn': (0.2, 0.06, 0.025), 'ginger': (0.38, 0.11, 0.03), 'blonde': (0.5, 0.36, 0.14),
    'platinum': (0.66, 0.6, 0.44), 'grey': (0.27, 0.27, 0.27), 'white': (0.6, 0.6, 0.58), 'saltpepper': (0.12, 0.12, 0.12),
    'blue': (0.04, 0.12, 0.45), 'green': (0.05, 0.3, 0.08), 'pink': (0.6, 0.12, 0.3), 'silverblue': (0.45, 0.5, 0.6),
}


def colour(c):
    if isinstance(c, (tuple, list)):
        return tuple(c)
    if c in COL:
        return COL[c]
    if c in HAIR:
        return HAIR[c]
    raise KeyError(f'unknown colour {c}')


# --------------------------------------------------------------------- the roster
# One entry per person. Fields (all optional but id/name/pack/family):
#   body     man woman older older_woman young young_woman heavy heavy_woman slight big giant dwarf gnome elf robot
#   skin     1-8 (very light to very dark), or a colour
#   head     human robot screen android alien cube none (what sits on the neck)
#   robot    colours for robot, screen, android and cube heads (body colour, accent, eyes)
#   hair     (style, colour): bald buzz balding tonsure short slick spiky wild mohawk topknot long shoulder bob braids braid
#            ponytail bun curly afro
#   beard    (style, colour): stubble moustache goatee beard full long square pharaoh
#   face     extra face things 'name:colour': glasses sunglasses goggles eyepatch mask_surgical balaclava bandana_mask gasmask
#            paint scar veins implant headset earring blindfold, and glow_red glow_blue glow_green glow_white pale_eyes black_eyes
#            ears_pointed nose_big
#   top      (sleeves, colour): long short tank bare
#   legs     (kind, colour): trousers shorts tights bare
#   feet     (kind, colour): shoes boots sandals bare
#   gloves   colour or None
#   wear     ['piece:colour:colour', ...] see PIECES
#   hat      'hat:colour:colour' see HATS
#   hold     right-hand (or two-hand) thing 'item:colour'; off: the left-hand thing (see ITEMS, CHEST, SHIELDS)
#   idle     friendly idle action: look talk read sweep dig work pray think drink radio scan play nervous hover
#   fight    hostile attack style, see FIGHTS
#   glow     a colour: the whole figure glows (ghosts, holograms)
#   magic    the colour of a caster's spell

PEOPLE = {}
PACK_INFO = {
    'people-civilians': 'Civilians, workers, travellers, survivors and frontier folk',
    'people-medical': 'Medical, science and workplace staff',
    'people-military': 'Friendly soldiers, police, guards and contractors',
    'people-hostile': 'Hostile humans: soldiers, mercenaries, criminals, raiders, cultists',
    'people-ancient': 'Historical and ancient people',
    'people-fantasy': 'Medieval and fantasy people, spirits',
    'people-scifi': 'Science-fiction crews, synthetics and robots',
}

DEFAULTS = dict(body='man', skin=3, head='human', robot=(), hair=('short', 'brown'), beard=None, face=(), top=('long', 'white'),
                legs=('trousers', 'grey'), feet=('shoes', 'black'), gloves=None, wear=(), hat=None, hold=None, off=None, idle='look',
                fight=None, temper='friendly', tags=(), packs=(), stats=None, voice=None, notes='', blood='blood', moves='walk', size=1.0,
                walk=None, drop=None, keep=None, pain=None, glow=None, magic=None, group=None)


def P(pid, name, pack, family, **kw):
    if pid in PEOPLE:
        raise ValueError(f'duplicate person {pid}')
    spec = dict(DEFAULTS)
    for k in kw:
        if k not in DEFAULTS:
            raise KeyError(f'{pid}: unknown field {k}')
    spec.update(kw)
    spec.update(id=pid, name=name, pack=pack, family=family)
    for k in ('wear', 'face', 'tags', 'packs', 'robot'):
        spec[k] = list(spec[k] or ())
    if spec['fight'] and spec['temper'] == 'friendly':
        spec['temper'] = 'hostile'
    PEOPLE[pid] = spec
    return spec


def TWIN(base, pid, name, pack=None, family=None, **kw):
    """A second person built like `base` (often the same character with another temper)."""
    spec = copy.deepcopy(PEOPLE[base])
    for k in kw:
        if k not in DEFAULTS:
            raise KeyError(f'{pid}: unknown field {k}')
    spec.update(kw)
    spec.update(id=pid, name=name, pack=pack or spec['pack'], family=family or spec['family'])
    if spec['fight'] and spec['temper'] == 'friendly':
        spec['temper'] = 'hostile'
    if pid in PEOPLE:
        raise ValueError(f'duplicate person {pid}')
    PEOPLE[pid] = spec
    return spec


# --------------------------------------------------------------------- how hostile people fight
# 'pose' picks the attack frames (people.py's attacks()); the rest is the pack's numbers.
# Steps: burst = one shot each "act" (hitscan, damage x0.6-1.0), melee = one blow, fireball = one
# missile (fire, rocket or bolt). Numbers are set against the game's own Soldier (30 health,
# damage 7, speed 2, a three-round burst) and Heavy gunner (160 health, six-round bursts).

def _burst(n, wind=0.45, on=0.07, off=0.11, end=0.3):
    steps = [{'frame': 'attack0', 'time': wind}]
    for k in range(n):
        steps.append({'frame': 'attack1', 'time': on, 'act': True})
        steps.append({'frame': 'attack0', 'time': off if k < n - 1 else end})
    return steps


def _blow(t0=0.3, t1=0.14, t2=0.3):
    return [{'frame': 'attack0', 'time': t0}, {'frame': 'attack1', 'time': t1, 'act': True}, {'frame': 'attack2', 'time': t2}]


def _shot(t0=0.55, t1=0.14, t2=0.4, last='attack0'):
    return [{'frame': 'attack0', 'time': t0}, {'frame': 'attack1', 'time': t1, 'act': True}, {'frame': last, 'time': t2}]


GUNSHOT = 100  # hitscan reaches as far as the creature can see
FIGHTS = {
    # pose, attacks (reach: melee range past the two bodies' radii), stats (health, damage, speed, aggression, sight),
    # painChance, keepAway, drop
    'rifle': dict(pose='gun', attacks=[dict(kind='burst', steps=_burst(3), minRange=0, maxRange=GUNSHOT, cooldown=1.6)],
                  stats=(35, 7, 2.0, 60, 18), pain=0.6, keep=4, drop=('ammo_bullets', 10)),
    'carbine': dict(pose='gun', attacks=[dict(kind='burst', steps=_burst(2, wind=0.35), minRange=0, maxRange=GUNSHOT, cooldown=1.3)],
                    stats=(30, 7, 2.3, 65, 18), pain=0.6, keep=3.5, drop=('ammo_bullets', 8)),
    'smg': dict(pose='gun', attacks=[dict(kind='burst', steps=_burst(5, wind=0.35, on=0.05, off=0.07), minRange=0, maxRange=GUNSHOT, cooldown=1.8)],
                stats=(30, 5, 2.4, 70, 16), pain=0.6, keep=3, drop=('ammo_bullets', 15)),
    'shotgun': dict(pose='gun', attacks=[dict(kind='burst', steps=_shot(0.5, 0.1, 0.5), minRange=0, maxRange=14, cooldown=1.4)],
                    stats=(40, 16, 1.9, 65, 14), pain=0.5, keep=2.5, drop=('ammo_shells', 4)),
    'sniper': dict(pose='gun', attacks=[dict(kind='burst', steps=_shot(0.9, 0.1, 0.6), minRange=3, maxRange=GUNSHOT, cooldown=3.2)],
                   stats=(30, 22, 1.7, 40, 34), pain=0.7, keep=9, drop=('ammo_bullets', 8)),
    'musket': dict(pose='gun', attacks=[dict(kind='burst', steps=_shot(0.8, 0.12, 0.7), minRange=0, maxRange=GUNSHOT, cooldown=3.0)],
                   stats=(30, 18, 1.9, 55, 20), pain=0.6, keep=5, drop=('ammo_bullets', 4)),
    'pistol': dict(pose='pistol', attacks=[dict(kind='burst', steps=_burst(2, wind=0.4, off=0.18), minRange=0, maxRange=GUNSHOT, cooldown=1.4)],
                   stats=(25, 6, 2.1, 55, 16), pain=0.65, keep=3, drop=('ammo_bullets', 6)),
    'revolver': dict(pose='pistol', attacks=[dict(kind='burst', steps=_shot(0.45, 0.1, 0.4), minRange=0, maxRange=GUNSHOT, cooldown=1.2)],
                     stats=(30, 11, 2.2, 60, 18), pain=0.6, keep=3, drop=('ammo_bullets', 6)),
    'shield_pistol': dict(pose='pistol', attacks=[dict(kind='burst', steps=_burst(2, wind=0.45, off=0.2), minRange=0, maxRange=GUNSHOT, cooldown=1.6)],
                          stats=(90, 6, 1.6, 55, 16), pain=0.2, keep=3, drop=('ammo_bullets', 8)),
    'lmg': dict(pose='gun', attacks=[dict(kind='burst', steps=_burst(6, wind=0.6, on=0.06, off=0.08, end=0.35), minRange=0, maxRange=GUNSHOT, cooldown=2.2)],
                stats=(90, 6, 1.5, 55, 20), pain=0.25, keep=5, drop=('ammo_bullets', 20)),
    'minigun': dict(pose='gun', attacks=[dict(kind='burst', steps=_burst(10, wind=0.8, on=0.05, off=0.05, end=0.4), minRange=0, maxRange=GUNSHOT, cooldown=2.6)],
                    stats=(220, 5, 1.1, 55, 20), pain=0.1, keep=6, drop=('ammo_heavy', 20)),
    'turret': dict(pose='gun', attacks=[dict(kind='burst', steps=_burst(8, wind=0.5, on=0.06, off=0.06, end=0.4), minRange=0, maxRange=GUNSHOT, cooldown=2.0)],
                   stats=(60, 6, 0.0, 60, 24), pain=0.3, keep=0, drop=('ammo_heavy', 15)),
    'rocket': dict(pose='gun', attacks=[dict(kind='fireball', missile='rocket', steps=_shot(0.75, 0.15, 0.5), minRange=2.5, maxRange=GUNSHOT, cooldown=3.0)],
                   stats=(45, 20, 1.8, 50, 24), pain=0.5, keep=7, drop=('ammo_rockets', 1)),
    'launcher': dict(pose='gun', attacks=[dict(kind='fireball', missile='rocket', steps=_shot(0.55, 0.14, 0.4), minRange=2.5, maxRange=GUNSHOT, cooldown=2.6)],
                     stats=(40, 16, 1.9, 55, 22), pain=0.5, keep=6, drop=('ammo_grenades', 2)),
    'energy': dict(pose='gun', attacks=[dict(kind='fireball', missile='bolt', steps=_shot(0.4, 0.14, 0.25), minRange=1.2, maxRange=GUNSHOT, cooldown=1.5)],
                   stats=(50, 12, 2.2, 60, 22), pain=0.45, keep=5, drop=('ammo_cells', 10)),
    'energypistol': dict(pose='pistol', attacks=[dict(kind='fireball', missile='bolt', steps=_shot(0.4, 0.12, 0.25), minRange=1.2, maxRange=GUNSHOT, cooldown=1.4)],
                         stats=(35, 10, 2.3, 60, 20), pain=0.5, keep=4, drop=('ammo_cells', 6)),
    'bow': dict(pose='bow', attacks=[dict(kind='burst', steps=_shot(0.6, 0.1, 0.35), minRange=0, maxRange=GUNSHOT, cooldown=1.8)],
                stats=(30, 10, 2.1, 55, 26), pain=0.6, keep=6, drop=('ammo_arrows', 4)),
    'melee': dict(pose='melee', attacks=[dict(kind='melee', steps=_blow(), minRange=0, reach=0.75, cooldown=1.0)],
                  stats=(45, 13, 2.5, 70, 14), pain=0.5, keep=0),
    'shield_melee': dict(pose='melee', attacks=[dict(kind='melee', steps=_blow(0.35, 0.14, 0.32), minRange=0, reach=0.75, cooldown=1.1)],
                         stats=(70, 12, 2.2, 65, 14), pain=0.35, keep=0),
    'riot': dict(pose='melee', attacks=[dict(kind='melee', steps=_blow(0.32, 0.14, 0.3), minRange=0, reach=0.65, cooldown=1.1)],
                 stats=(80, 10, 2.0, 65, 14), pain=0.25, keep=0),
    'knife': dict(pose='knife', attacks=[dict(kind='melee', steps=_blow(0.18, 0.1, 0.18), minRange=0, reach=0.5, cooldown=0.6)],
                  stats=(30, 9, 2.9, 80, 14), pain=0.6, keep=0),
    'heavy': dict(pose='heavy', attacks=[dict(kind='melee', steps=_blow(0.45, 0.16, 0.4), minRange=0, reach=1.0, cooldown=1.5)],
                  stats=(70, 20, 2.1, 65, 14), pain=0.3, keep=0),
    'spear': dict(pose='spear', attacks=[dict(kind='melee', steps=_blow(0.35, 0.14, 0.3), minRange=0, reach=1.3, cooldown=1.2)],
                  stats=(50, 14, 2.3, 65, 16), pain=0.45, keep=0),
    'punch': dict(pose='punch', attacks=[dict(kind='melee', steps=_blow(0.25, 0.12, 0.25), minRange=0, reach=0.55, cooldown=0.9)],
                  stats=(40, 10, 2.4, 70, 14), pain=0.5, keep=0),
    'cast': dict(pose='cast', attacks=[dict(kind='fireball', missile='fire', steps=_blow(0.55, 0.16, 0.3), minRange=1.6, maxRange=GUNSHOT, cooldown=2.2)],
                 stats=(40, 12, 2.0, 60, 20), pain=0.45, keep=4),
    'bolt': dict(pose='cast', attacks=[dict(kind='fireball', missile='bolt', steps=_blow(0.45, 0.14, 0.25), minRange=1.2, maxRange=GUNSHOT, cooldown=1.6)],
                 stats=(40, 11, 2.1, 60, 22), pain=0.45, keep=4),
    'throw': dict(pose='throw', attacks=[dict(kind='fireball', missile='fire', steps=_blow(0.45, 0.14, 0.3), minRange=2.0, maxRange=GUNSHOT, cooldown=2.0)],
                  stats=(30, 12, 2.0, 55, 16), pain=0.6, keep=4),
}

# ---- the roster
CIV, MED, MIL, HOS, ANC, FAN, SCI = ('people-civilians', 'people-medical', 'people-military', 'people-hostile', 'people-ancient', 'people-fantasy',
                                     'people-scifi')
URB = ['urban', 'horror', 'survival']

# ======== Civilians, contacts, workers, travellers, survivors (people-civilians)
P('ppl_man', 'Man', CIV, 'Civilians', skin=3, hair=('short', 'brown'), top=('short', 'blue'), legs=('trousers', 'denim'), feet=('shoes', 'white'),
  idle='look', tags=['civilian', 'man'], packs=URB, notes='T-shirt and jeans.')
P('ppl_woman', 'Woman', CIV, 'Civilians', body='woman', skin=6, hair=('ponytail', 'black'), top=('long', 'rose'), legs=('bare', None),
  wear=['skirt:charcoal'], hold='bag:maroon', idle='talk', tags=['civilian', 'woman'], packs=URB, notes='Blouse, skirt and a handbag.')
P('ppl_civilian', 'Civilian', CIV, 'Civilians', body='young', skin=2, hair=('slick', 'lightbrown'), top=('long', 'teal'), legs=('trousers', 'denim'),
  feet=('shoes', 'white'), wear=['hoodie:teal', 'backpack:grey:charcoal:small'], idle='look', tags=['civilian', 'student'], packs=URB,
  notes='Hoodie, jeans and a small backpack.')
P('ppl_older_man', 'Older man', CIV, 'Civilians', body='older', skin=1, hair=('balding', 'white'), beard=('moustache', 'white'),
  top=('long', 'sage'), legs=('trousers', 'tweed'), feet=('shoes', 'brown'), wear=['cardigan:moss'], hold='cane:darkwood', idle='look',
  tags=['civilian', 'old', 'elder'], packs=URB, notes='Cardigan and a walking cane.')
P('ppl_older_woman', 'Older woman', CIV, 'Civilians', body='older_woman', skin=4, hair=('bun', 'grey'), face=['glasses'], top=('long', 'cream'),
  legs=('bare', None), feet=('shoes', 'darkbrown'), wear=['dress:plum:mid', 'shawl:lilac'], hold='bag:plum', idle='talk',
  tags=['civilian', 'old', 'grandmother'], packs=URB, notes='Glasses, a shawl and a handbag.')
P('ppl_young_adult', 'Young adult', CIV, 'Civilians', body='young', skin=7, hair=('afro', 'black'), top=('short', 'yellow'), legs=('shorts', 'khaki'),
  feet=('shoes', 'white'), wear=['backpack:red:charcoal:small'], idle='look', tags=['civilian', 'young'], packs=URB,
  notes='T-shirt, shorts and trainers.')
P('ppl_young_woman', 'Young woman', CIV, 'Civilians', body='young_woman', skin=3, hair=('ponytail', 'blonde'), top=('long', 'pink'),
  legs=('trousers', 'black'), feet=('shoes', 'white'), wear=['jacket:denim'], hold='shopping:white', idle='talk', tags=['civilian', 'young', 'woman'],
  packs=URB, notes='Denim jacket and a shopping bag.')
P('ppl_worker', 'Worker', CIV, 'Working folk', skin=5, hair=('short', 'black'), beard=('stubble', 'black'), top=('long', 'navy'), legs=('trousers', 'navy'),
  feet=('boots', 'black'), gloves='tan', wear=['belt:black'], hat='beanie:orange', hold='toolbox:red', idle='look', tags=['worker', 'labourer'],
  packs=URB, notes='Boiler suit, beanie and a toolbox.')
P('ppl_office_man', 'Office employee', CIV, 'Office', skin=4, hair=('slick', 'black'), face=['glasses'], top=('long', 'white'), legs=('trousers', 'charcoal'),
  wear=['tie:red', 'lanyard:blue', 'belt:black'], off='book:navy', idle='read', tags=['office', 'worker'], packs=['urban', 'horror'],
  notes='Shirt and tie, a lanyard and a binder.')
P('ppl_office_woman', 'Office worker', CIV, 'Office', body='woman', skin=2, hair=('bob', 'auburn'), top=('long', 'skyblue'), legs=('bare', None),
  wear=['skirt:navy', 'suit:navy'], off='tablet', idle='read', tags=['office', 'worker', 'woman'], packs=['urban', 'horror'],
  notes='Navy suit and a tablet.')
P('ppl_receptionist', 'Receptionist', CIV, 'Office', body='woman', skin=5, hair=('bun', 'black'), face=['headset:black'], top=('long', 'white'),
  legs=('bare', None), wear=['skirt:charcoal', 'cardigan:teal', 'lanyard:red'], idle='talk', tags=['office', 'receptionist'],
  packs=['urban', 'horror'], notes='A headset and a teal cardigan.')
P('ppl_administrator', 'Administrator', CIV, 'Office', body='older', skin=1, hair=('balding', 'grey'), face=['glasses'], top=('long', 'paleblue'),
  legs=('trousers', 'grey'), wear=['waistcoat:grey:brass', 'tie:navy'], off='clipboard:black', idle='read', tags=['office', 'manager'],
  packs=['urban', 'horror'], notes='Waistcoat, glasses and a clipboard.')
P('ppl_executive', 'Executive', CIV, 'Office', skin=6, hair=('short', 'black'), beard=('goatee', 'black'), top=('long', 'white'),
  legs=('trousers', 'charcoal'), wear=['tie:maroon', 'suit:charcoal'], hold='briefcase:black', idle='talk', tags=['office', 'boss', 'suit'],
  packs=['urban', 'horror'], notes='Charcoal suit and a briefcase.')
P('ppl_shopkeeper', 'Shopkeeper', CIV, 'Civilians', body='heavy', skin=3, hair=('balding', 'brown'), beard=('moustache', 'brown'), top=('long', 'cream'),
  legs=('trousers', 'brown'), wear=['apron:white:knee'], idle='talk', tags=['shop', 'trader', 'vendor'], packs=URB,
  notes='A shopkeeper in a white apron.')
P('ppl_merchant', 'Merchant', CIV, 'Traders', skin=4, hair=('short', 'brown'), beard=('full', 'brown'), top=('long', 'tan'), legs=('trousers', 'brown'),
  feet=('boots', 'brown'), wear=['poncho:brown:red', 'backpack:khaki:tan:big', 'belt:leather'], hat='flatcap:tweed', hold='lantern',
  idle='talk', tags=['merchant', 'trader', 'vendor'], packs=['survival', 'horror', 'fantasy'], notes='A travelling trader with a loaded pack and a lantern.')
P('ppl_informant', 'Informant', CIV, 'Contacts', skin=2, hair=('short', 'darkbrown'), beard=('stubble', 'darkbrown'), top=('long', 'grey'),
  legs=('trousers', 'charcoal'), wear=['jacket:leather', 'scarf:maroon'], hat='flatcap:grey', idle='think', tags=['informant', 'contact', 'spy'],
  packs=['urban', 'horror'], notes='A leather jacket, flat cap and a scarf.')
P('ppl_contact', 'Mission contact', CIV, 'Contacts', body='woman', skin=7, hair=('short', 'black'), face=['sunglasses', 'earring:gold'],
  top=('long', 'red'), legs=('trousers', 'black'), feet=('boots', 'black'), wear=['jacket:black', 'belt:black:silver'], off='tablet',
  idle='talk', tags=['contact', 'agent'], packs=['urban', 'military'], notes='Leather jacket, sunglasses and a tablet.')
P('ppl_quest_giver', 'Quest giver', CIV, 'Contacts', body='older_woman', skin=6, hair=('braids', 'grey'), top=('long', 'brown'), legs=('bare', None),
  feet=('sandals', 'leather'), wear=['dress:brown:long', 'shawl:red', 'necklace:bone'], hold='staff:darkwood', idle='talk',
  tags=['elder', 'quest', 'village'], packs=['survival', 'fantasy', 'horror'], notes='A village elder with a red shawl and a walking staff.')
P('ppl_companion', 'Companion', CIV, 'Contacts', body='young_woman', skin=4, hair=('ponytail', 'black'), top=('long', 'grey'), legs=('trousers', 'khaki'),
  feet=('boots', 'brown'), wear=['jacket:olive', 'backpack:olive:drab', 'holster:black', 'belt:brown'], hold='flashlight', idle='look',
  tags=['companion', 'ally'], packs=['survival', 'horror', 'urban'], notes='Field jacket, backpack and a flashlight.')
P('ppl_survivor', 'Survivor', CIV, 'Survivors', skin=2, hair=('wild', 'brown'), beard=('beard', 'brown'), top=('long', 'grey'), legs=('trousers', 'drab'),
  feet=('boots', 'brown'), wear=['jacket:brown', 'stains:black', 'backpack:drab:olive:big'], hold='bat:wood', idle='look',
  tags=['survivor', 'apocalypse'], packs=['survival', 'horror'], notes='Dirty clothes, a full pack and a baseball bat.')
P('ppl_refugee', 'Refugee', CIV, 'Survivors', body='woman', skin=5, top=('long', 'tan'), legs=('bare', None), feet=('shoes', 'brown'),
  wear=['dress:tan:long', 'shawl:grey:big'], hat='headscarf:brown', hold='bundle:tan', idle='nervous', tags=['refugee', 'survivor'],
  packs=['survival', 'urban'], notes='A blanket round the shoulders and a bundle of belongings.')
P('ppl_hostage', 'Hostage', CIV, 'Survivors', body='woman', skin=4, hair=('bob', 'brown'), top=('long', 'white'), legs=('trousers', 'charcoal'),
  wear=['waistcoat:charcoal', 'bonds:tan'], idle='nervous', tags=['hostage', 'civilian'], packs=['urban', 'military'],
  notes='Wrists tied in front; kneels when frightened.')
P('ppl_captive', 'Captive', CIV, 'Survivors', skin=6, hair=('buzz', 'black'), face=['blindfold:grey'], top=('short', 'white'), legs=('trousers', 'grey'),
  feet=('bare', None), wear=['stains:darkred', 'bonds:straw'], idle='nervous', tags=['captive', 'prisoner', 'hostage'], packs=['military', 'horror'],
  notes='Blindfolded, barefoot, wrists tied with rope.')
P('ppl_prisoner', 'Prisoner', CIV, 'Survivors', skin=4, hair=('buzz', 'black'), beard=('stubble', 'black'), top=('long', 'orange'), legs=('trousers', 'orange'),
  feet=('shoes', 'white'), wear=['number:black'], idle='look', tags=['prisoner', 'convict', 'jail'], packs=['urban', 'horror'],
  notes='An orange jumpsuit with a number patch.')
P('ppl_homeless', 'Homeless survivor', CIV, 'Survivors', body='older', skin=5, hair=('long', 'grey'), beard=('full', 'grey'), top=('long', 'brown'),
  legs=('trousers', 'drab'), feet=('boots', 'darkbrown'), wear=['coat:drab:knee', 'stains:black', 'scarf:maroon'], hat='beanie:charcoal', hold='sack:tan',
  idle='look', tags=['homeless', 'survivor'], packs=['urban', 'horror', 'survival'], notes='A worn coat, a beanie and a sack.')
P('ppl_tourist', 'Tourist', CIV, 'Travellers', body='heavy', skin=1, hair=('short', 'ginger'), face=['sunglasses'], top=('short', 'teal'),
  legs=('shorts', 'khaki'), feet=('sandals', 'brown'), hat='straw:straw:navy', hold='camera', idle='look', tags=['tourist', 'holiday'],
  packs=['urban'], notes='Sunglasses, shorts, a straw hat and a camera.')
P('ppl_traveler', 'Traveler', CIV, 'Travellers', body='woman', skin=3, hair=('braid', 'brown'), top=('long', 'red'), legs=('trousers', 'khaki'),
  feet=('boots', 'brown'), wear=['backpack:orange:charcoal:big', 'belt:brown'], hat='beanie:mustard', off='map', idle='read',
  tags=['traveller', 'backpacker'], packs=['survival', 'urban'], notes='A backpacker reading a map.')
P('ppl_driver', 'Driver', CIV, 'Working folk', skin=5, hair=('short', 'black'), top=('short', 'white'), legs=('trousers', 'denim'), gloves='black',
  wear=['jacket:black:grey'], hat='cap:red', hold='key', idle='look', tags=['driver', 'trucker'], packs=['urban', 'survival'],
  notes='Cap, leather jacket and driving gloves; keys in hand.')
P('ppl_farmer', 'Farmer', CIV, 'Working folk', skin=5, hair=('short', 'darkbrown'), top=('long', 'red'), legs=('trousers', 'denim'),
  feet=('boots', 'brown'), wear=['overalls:denim'], hat='straw:straw:red', hold='pitchfork:wood:iron', idle='dig', tags=['farmer', 'rural'],
  packs=['survival', 'horror'], notes='Overalls, a straw hat and a pitchfork.')
P('ppl_hunter', 'Hunter', CIV, 'Working folk', skin=2, hair=('short', 'ginger'), beard=('full', 'ginger'), top=('long', 'moss'), legs=('trousers', 'drab'),
  feet=('boots', 'brown'), gloves='brown', wear=['hivis:hiorange:hiorange', 'belt:brown'], hat='cap:hiorange', hold='sniper', idle='look',
  tags=['hunter', 'rifle'], packs=['survival', 'horror'], notes='Blaze-orange vest and cap; a scoped rifle held low.')
P('ppl_explorer', 'Explorer', CIV, 'Travellers', skin=1, hair=('short', 'lightbrown'), beard=('moustache', 'lightbrown'), top=('long', 'khaki'),
  legs=('trousers', 'khaki'), feet=('boots', 'brown'), wear=['satchel:leather', 'belt:brown:brass'], hat='pith:khaki', off='map', idle='read',
  tags=['explorer', 'expedition'], packs=['ancient', 'survival'], notes='A pith helmet, khaki and a map.')
P('ppl_archaeologist', 'Archaeologist', CIV, 'Travellers', body='woman', skin=4, hair=('bun', 'brown'), face=['glasses'], top=('short', 'skyblue'),
  legs=('trousers', 'khaki'), feet=('boots', 'brown'), wear=['satchel:leather', 'belt:brown'], hat='cowboy:tan:brown', hold='trowel', idle='work',
  tags=['archaeologist', 'dig'], packs=['ancient', 'survival'], notes='A wide-brimmed hat and a trowel.')
P('ppl_historian', 'Historian', CIV, 'Travellers', body='older', skin=6, hair=('short', 'grey'), face=['glasses'], beard=('beard', 'grey'),
  top=('long', 'cream'), legs=('trousers', 'tweed'), wear=['suit:tweed', 'bowtie:maroon'], off='book:maroon', idle='read',
  tags=['historian', 'scholar'], packs=['ancient', 'urban'], notes='A tweed jacket, a bow tie and an old book.')
P('ppl_sailor', 'Sailor', CIV, 'Working folk', skin=3, hair=('short', 'black'), beard=('full', 'black'), top=('long', 'navy'), legs=('trousers', 'navy'),
  feet=('boots', 'black'), wear=['coat:navy:short'], hat='beanie:navy', hold='rope', idle='look', tags=['sailor', 'sea'], packs=['survival', 'urban'],
  notes='A pea coat and a coil of rope.')
P('ppl_miner', 'Miner', CIV, 'Working folk', skin=6, hair=('short', 'black'), beard=('beard', 'black'), top=('long', 'charcoal'), legs=('trousers', 'charcoal'),
  feet=('boots', 'black'), gloves='black', wear=['belt:black', 'stains:black'], hat='hardhat:white:lamp', hold='pickaxe', idle='dig',
  tags=['miner', 'worker'], packs=['survival', 'horror'], notes='A lamp helmet and a pickaxe.')
P('ppl_construction', 'Construction worker', CIV, 'Working folk', skin=4, hair=('short', 'black'), top=('short', 'grey'), legs=('trousers', 'denim'),
  feet=('boots', 'saddle'), gloves='tan', wear=['hivis:hiorange', 'toolbelt:leather'], hat='hardhat:yellow', hold='hammer:steel:wood',
  idle='work', tags=['construction', 'worker'], packs=['urban'], notes='Hard hat, hi-vis vest and a hammer.')

# ======== Medical, science and workplace (people-medical)
P('ppl_scientist', 'Scientist', MED, 'Science', body='woman', skin=2, hair=('bun', 'ginger'), face=['glasses'], top=('long', 'lilac'),
  legs=('trousers', 'black'), wear=['labcoat:labwhite', 'lanyard:blue'], off='tablet', idle='read', tags=['scientist', 'lab'],
  packs=['scifi', 'horror', 'urban'], notes='Lab coat, glasses and a tablet.')
P('ppl_researcher', 'Researcher', MED, 'Science', skin=7, hair=('short', 'black'), face=['glasses'], top=('long', 'teal'), legs=('trousers', 'grey'),
  wear=['cardigan:mustard', 'lanyard:red'], hold='flask:skyblue', idle='think', tags=['scientist', 'researcher', 'lab'], packs=['scifi', 'horror', 'urban'],
  notes='A mustard cardigan and glasses; studies a flask.')
P('ppl_lab_assistant', 'Lab assistant', MED, 'Science', body='young_woman', skin=5, hair=('ponytail', 'black'), face=['goggles:black:paleblue:up'],
  top=('short', 'lilac'), legs=('trousers', 'navy'), gloves='skyblue', wear=['apron:paleblue:knee', 'lanyard:blue'], off='tray', idle='look',
  tags=['lab', 'assistant'], packs=['scifi', 'horror', 'urban'], notes='A lab apron, goggles pushed up and a tray of vials.')
P('ppl_lab_technician', 'Laboratory technician', MED, 'Science', skin=3, hair=('buzz', 'brown'), face=['mask_surgical:white'], top=('long', 'navy'),
  legs=('trousers', 'navy'), gloves='skyblue', wear=['labcoat:skyblue'], hold='case:silver', idle='look', tags=['lab', 'technician'],
  packs=['scifi', 'horror', 'urban'], notes='A blue lab coat, a face mask and a sample case.')
P('ppl_doctor', 'Doctor', MED, 'Medical', skin=5, hair=('short', 'black'), face=['glasses'], top=('long', 'paleblue'), legs=('trousers', 'grey'),
  wear=['tie:navy', 'labcoat:labwhite', 'stethoscope'], off='clipboard', idle='read', tags=['doctor', 'hospital', 'medical'],
  packs=['urban', 'horror'], notes='White coat, stethoscope and a clipboard.')
P('ppl_surgeon', 'Surgeon', MED, 'Medical', skin=4, top=('short', 'scrubgreen'), legs=('trousers', 'scrubgreen'), feet=('shoes', 'white'),
  gloves='paleblue', face=['mask_surgical:paleblue'], hat='surgical:scrubgreen', idle='look', tags=['surgeon', 'hospital', 'medical'],
  packs=['urban', 'horror'], notes='Green scrubs, cap, mask and gloves.')
P('ppl_nurse', 'Nurse', MED, 'Medical', body='woman', skin=6, hair=('bun', 'black'), top=('short', 'scrubblue'), legs=('trousers', 'scrubblue'),
  feet=('shoes', 'white'), wear=['lanyard:white', 'stethoscope'], idle='talk', tags=['nurse', 'hospital', 'medical'], packs=['urban', 'horror'],
  notes='Blue scrubs and a stethoscope.')
P('ppl_paramedic', 'Paramedic', MED, 'Medical', skin=2, hair=('short', 'blonde'), top=('long', 'darkgreen'), legs=('trousers', 'darkgreen'),
  feet=('boots', 'black'), gloves='paleblue', wear=['stripes:hivis', 'belt:black'], hold='medkit:orange', idle='look', tags=['paramedic', 'ambulance'],
  packs=['urban', 'horror'], notes='Green uniform with reflective bands and a medical kit.')
P('ppl_patient', 'Patient', MED, 'Medical', body='older', skin=2, hair=('balding', 'grey'), top=('short', 'paleblue'), legs=('bare', None),
  feet=('shoes', 'paleblue'), wear=['gown:paleblue', 'wristband:white'], hold='iv', idle='nervous', tags=['patient', 'hospital'],
  packs=['horror', 'urban'], notes='A hospital gown and an IV stand.')
P('ppl_medical_researcher', 'Medical researcher', MED, 'Science', body='older_woman', skin=3, hair=('short', 'grey'), face=['glasses'],
  top=('long', 'white'), legs=('trousers', 'charcoal'), wear=['labcoat:labwhite:long', 'lanyard:green'], off='notepad', idle='read',
  tags=['researcher', 'medical', 'lab'], packs=['horror', 'scifi', 'urban'], notes='A long lab coat; takes notes.')
P('ppl_field_researcher', 'Field researcher', MED, 'Science', skin=4, hair=('short', 'brown'), beard=('stubble', 'brown'), top=('long', 'sage'),
  legs=('trousers', 'khaki'), feet=('boots', 'brown'), wear=['vest:teal:tan', 'backpack:orange:grey'], hat='boonie:khaki', hold='camera',
  idle='look', tags=['researcher', 'field', 'expedition'], packs=['survival', 'scifi'], notes='Field vest, boonie hat, backpack and a camera.')
P('ppl_security_researcher', 'Security researcher', MED, 'Science', body='slight', skin=2, hair=('spiky', 'black'), face=['glasses'],
  top=('long', 'charcoal'), legs=('trousers', 'black'), wear=['hoodie:charcoal', 'lanyard:red'], off='laptop', idle='read',
  tags=['hacker', 'computer', 'security'], packs=['urban', 'scifi'], notes='A hoodie and a laptop.')
P('ppl_expedition', 'Expedition personnel', MED, 'Science', skin=5, hair=('short', 'black'), face=['goggles:black:amber:up'], top=('long', 'orange'),
  legs=('trousers', 'charcoal'), feet=('boots', 'black'), gloves='black', wear=['parka:orange:whitefur', 'backpack:charcoal:orange:big'],
  hat='beanie:charcoal', hold='lantern', idle='look', tags=['expedition', 'arctic', 'cold'], packs=['survival', 'horror', 'scifi'],
  notes='An orange parka for the cold, goggles and a lantern.')
P('ppl_test_subject', 'Test subject', MED, 'Science', body='young', skin=3, hair=('buzz', 'brown'), top=('long', 'lightgrey'), legs=('trousers', 'lightgrey'),
  feet=('bare', None), wear=['number:black', 'wristband:orange'], idle='nervous', tags=['test subject', 'lab', 'experiment'],
  packs=['horror', 'scifi'], notes='A grey jumpsuit, a number and bare feet.')
P('ppl_technician', 'Technician', MED, 'Workplace', skin=6, hair=('short', 'black'), face=['headset:black'], top=('long', 'teal'), legs=('trousers', 'teal'),
  feet=('boots', 'black'), wear=['toolbelt:black'], hold='screwdriver:yellow', off='tablet', idle='read', tags=['technician', 'worker'],
  packs=['scifi', 'urban', 'horror'], notes='Teal coveralls, a headset and a tablet.')
P('ppl_engineer', 'Engineer', MED, 'Workplace', body='woman', skin=3, hair=('ponytail', 'brown'), face=['glasses'], top=('long', 'skyblue'),
  legs=('trousers', 'khaki'), feet=('boots', 'brown'), wear=['hivis:hivis'], hat='hardhat:white', off='plans', idle='talk', tags=['engineer', 'worker'],
  packs=['urban', 'scifi'], notes='A white hard hat and rolled plans.')
P('ppl_mechanic', 'Mechanic', MED, 'Workplace', body='heavy', skin=2, hair=('short', 'black'), beard=('stubble', 'black'), top=('short', 'darkblue'),
  legs=('trousers', 'darkblue'), feet=('boots', 'black'), wear=['stains:black', 'belt:black'], hat='capback:red', hold='wrench', idle='work',
  tags=['mechanic', 'garage'], packs=['urban', 'survival'], notes='Oil-stained overalls and a wrench.')
P('ppl_janitor', 'Janitor', MED, 'Workplace', body='heavy', skin=4, hair=('short', 'grey'), beard=('moustache', 'grey'),
  top=('long', 'slate'), legs=('trousers', 'slate'), feet=('boots', 'black'), wear=['belt:black', 'lanyard:blue'], hat='cap:slate',
  hold='broom', idle='sweep', tags=['janitor', 'cleaner', 'worker'], packs=['urban', 'horror'], notes='Coveralls, a cap and a push broom.')
P('ppl_maintenance', 'Maintenance worker', MED, 'Workplace', skin=5, hair=('short', 'black'), top=('long', 'hiorange'), legs=('trousers', 'hiorange'),
  feet=('boots', 'black'), gloves='black', wear=['stripes:lightgrey', 'toolbelt:black', 'kneepads:black'], hat='cap:navy', hold='toolbox:grey',
  idle='look', tags=['maintenance', 'worker'], packs=['urban', 'horror', 'scifi'], notes='Orange coveralls with reflective bands and a toolbox.')
P('ppl_security_guard', 'Security guard', MED, 'Workplace', body='heavy', skin=7, hair=('buzz', 'black'), top=('long', 'paleblue'), legs=('trousers', 'black'),
  feet=('boots', 'black'), wear=['vest:black', 'gunbelt:black', 'lanyard:white'], hat='cap:black', hold='flashlight', idle='scan',
  tags=['security', 'guard'], packs=['urban', 'horror', 'scifi'], notes='A facility guard with a flashlight.')
P('ppl_hazmat', 'Hazmat worker', MED, 'Science', skin=3, face=['gasmask:black:paleblue'], top=('long', 'yellow'), legs=('trousers', 'yellow'),
  wear=['hazmat:yellow:black'], hat='hood:yellow', hold='case:silver', idle='look', tags=['hazmat', 'chemical', 'quarantine'], packs=['horror', 'scifi', 'urban'],
  notes='A sealed yellow suit and a gas mask.')

# ======== Friendly military and law (people-military)
P('ppl_soldier', 'Soldier', MIL, 'Friendly soldiers', skin=4, hair=('buzz', 'black'), top=('long', 'olive'), legs=('trousers', 'olive'),
  feet=('boots', 'black'), gloves='olive', wear=['carrier:olive:drab', 'belt:black', 'radiopack:olive'], hat='helmet:olive', hold='rifle',
  idle='radio', tags=['soldier', 'friendly', 'infantry'], packs=['military'], notes='A friendly infantry soldier, rifle lowered.')
P('ppl_marine', 'Marine', MIL, 'Friendly soldiers', skin=6, hair=('buzz', 'black'), top=('long', 'tan'), legs=('trousers', 'tan'), feet=('boots', 'tan'),
  gloves='tan', wear=['carrier:khaki:tan', 'belt:tan'], hat='helmet:khaki:amber', hold='carbine', idle='scan', tags=['marine', 'soldier', 'friendly'],
  packs=['military'], notes='Desert tan, goggles on the helmet and a carbine.')
P('ppl_officer', 'Officer', MIL, 'Friendly soldiers', skin=2, hair=('slick', 'grey'), beard=('moustache', 'grey'), top=('long', 'khaki'),
  legs=('trousers', 'olive'), wear=['tie:olive', 'suit:olive', 'epaulettes:gold', 'medals', 'belt:brown:brass', 'holster:brown'], hat='peaked:olive:gold',
  idle='talk', tags=['officer', 'military', 'friendly'], packs=['military'], notes='Dress uniform, peaked cap and medals.')
P('ppl_commander', 'Commander', MIL, 'Friendly soldiers', body='older', skin=5, hair=('short', 'grey'), beard=('beard', 'grey'), top=('long', 'olive'),
  legs=('trousers', 'olive'), feet=('boots', 'black'), wear=['jacket:olive', 'carrier:drab', 'belt:black', 'holster:black'], hat='beret:maroon:gold',
  off='map', idle='read', tags=['commander', 'military', 'leader'], packs=['military'], notes='A field commander in a beret, reading a map.')
P('ppl_pilot', 'Pilot', MIL, 'Friendly soldiers', skin=3, hair=('short', 'brown'), top=('long', 'sage'), legs=('trousers', 'sage'), feet=('boots', 'black'),
  gloves='black', wear=['harness:black', 'belt:black'], hat='pilot:olive:black', idle='talk', tags=['pilot', 'aircrew'], packs=['military'],
  notes='A flight suit, harness and flight helmet.')
P('ppl_radio_operator', 'Radio operator', MIL, 'Friendly soldiers', body='woman', skin=4, hair=('bun', 'black'), face=['headset:black'], top=('long', 'olive'),
  legs=('trousers', 'olive'), feet=('boots', 'black'), wear=['radiopack:olive', 'belt:black'], hold='handset', idle='talk',
  tags=['radio', 'signals', 'soldier'], packs=['military'], notes='A radio pack with a long aerial and a handset.')
P('ppl_sniper_npc', 'Sniper', MIL, 'Friendly soldiers', body='woman', skin=2, hair=('ponytail', 'lightbrown'), top=('long', 'moss'), legs=('trousers', 'moss'),
  feet=('boots', 'brown'), gloves='olive', wear=['scarf:drab', 'vest:moss:drab', 'belt:brown'], hat='boonie:moss', hold='sniper', idle='look',
  tags=['sniper', 'marksman', 'friendly'], packs=['military'], notes='A friendly marksman with a scoped rifle.')
P('ppl_medic', 'Medic', MIL, 'Friendly soldiers', skin=4, hair=('short', 'darkbrown'), top=('long', 'olive'), legs=('trousers', 'olive'), feet=('boots', 'black'),
  gloves='paleblue', wear=['armband:white', 'vest:olive', 'medbag:olive:white', 'belt:black'], hat='helmet:olive', hold='medkit:olive', idle='look',
  tags=['medic', 'soldier', 'friendly'], packs=['military'], notes='A field medic with a white armband and a medical bag.')
P('ppl_special_forces', 'Special-forces operator', MIL, 'Friendly soldiers', skin=3, hair=('short', 'black'), beard=('full', 'black'),
  top=('long', 'khaki'), legs=('trousers', 'tan'), feet=('boots', 'tan'), gloves='olive', wear=['carrier:tan:khaki', 'belt:tan', 'kneepads:tan'],
  hat='combat:tan:green', hold='carbine', idle='scan', tags=['special forces', 'operator', 'friendly'], packs=['military'],
  notes='High-cut helmet with night vision, plate carrier and a carbine.')
P('ppl_mercenary_npc', 'Mercenary', MIL, 'Contractors', skin=6, hair=('short', 'black'), beard=('stubble', 'black'), face=['sunglasses'],
  top=('short', 'black'), legs=('trousers', 'khaki'), feet=('boots', 'brown'), gloves='black', wear=['vest:khaki:drab', 'belt:brown'], hat='capback:khaki',
  hold='carbine', idle='look', tags=['mercenary', 'gun for hire'], packs=['military', 'urban'], notes='A hired gun on your side.')
P('ppl_bounty_hunter_npc', 'Bounty hunter', MIL, 'Contractors', body='woman', skin=5, hair=('braid', 'black'), top=('long', 'cream'),
  legs=('trousers', 'brown'), feet=('boots', 'darkbrown'), wear=['coat:brown:long', 'gunbelt:leather', 'scarf:red'], hat='cowboy:darkbrown:red',
  hold='revolver', idle='look', tags=['bounty hunter', 'western'], packs=['urban', 'survival'], notes='A long coat, wide hat and a revolver.')
P('ppl_pmc_npc', 'Private military contractor', MIL, 'Contractors', skin=2, hair=('short', 'brown'), face=['sunglasses', 'headset:black'],
  top=('short', 'navy'), legs=('trousers', 'khaki'), feet=('boots', 'black'), gloves='black', wear=['carrier:charcoal', 'belt:black'], hat='cap:navy',
  hold='carbine', idle='radio', tags=['contractor', 'security'], packs=['military', 'urban'], notes='Polo shirt, plate carrier, cap and headset.')
P('ppl_military_guard', 'Military guard', MIL, 'Friendly soldiers', skin=5, hair=('buzz', 'black'), top=('long', 'darkgreen'), legs=('trousers', 'darkgreen'),
  feet=('boots', 'black'), wear=['armband:black', 'belt:white:silver', 'holster:white'], hat='helmet:white', hold='rifle', idle='scan',
  tags=['guard', 'military police'], packs=['military'], notes='A white helmet and white belt: a military police guard.')
P('ppl_resistance', 'Resistance fighter', MIL, 'Friendly soldiers', body='woman', skin=3, hair=('short', 'brown'), top=('long', 'grey'),
  legs=('trousers', 'drab'), feet=('boots', 'brown'), wear=['jacket:brown', 'scarf:red', 'armband:red', 'bandolier:leather:brass'], hat='beanie:charcoal',
  hold='rifle', idle='look', tags=['resistance', 'partisan', 'rebel'], packs=['military', 'survival', 'urban'], notes='A partisan in a red scarf.')
P('ppl_police', 'Police officer', MIL, 'Police', skin=5, hair=('short', 'black'), top=('long', 'policeblue'), legs=('trousers', 'policeblue'),
  feet=('shoes', 'black'), wear=['vest:black', 'gunbelt:black'], hat='peaked:policeblue:white:black', idle='talk', tags=['police', 'officer', 'law'],
  packs=['urban'], notes='Dark blue uniform, peaked cap and duty belt.')
P('ppl_detective', 'Detective', MIL, 'Police', body='older', skin=2, hair=('short', 'grey'), beard=('stubble', 'grey'), top=('long', 'white'),
  legs=('trousers', 'grey'), wear=['tie:maroon', 'coat:tan:long'], hat='fedora:grey:black', off='notepad', idle='read', tags=['detective', 'police'],
  packs=['urban', 'horror'], notes='A trench coat, a fedora and a notebook.')
P('ppl_swat', 'SWAT officer', MIL, 'Police', skin=4, face=['balaclava:black', 'goggles:black:smoke'], top=('long', 'black'), legs=('trousers', 'black'),
  feet=('boots', 'black'), gloves='black', wear=['carrier:navy:black', 'belt:black', 'kneepads:black'], hat='combat:black', hold='smg', idle='scan',
  tags=['swat', 'police', 'tactical'], packs=['urban', 'military'], notes='Black tactical gear and a submachine gun.')
P('ppl_riot_police', 'Riot police', MIL, 'Police', body='woman', skin=6, top=('long', 'black'), legs=('trousers', 'black'), feet=('boots', 'black'),
  gloves='black', wear=['riot:darkgrey:black', 'belt:black'], hat='riot:black', hold='baton', off='shield_riot', idle='look', tags=['police', 'riot'],
  packs=['urban'], notes='Riot armour, helmet, a clear shield and a baton.')
P('ppl_prison_guard_npc', 'Prison guard', MIL, 'Police', body='heavy', skin=3, hair=('short', 'brown'), beard=('moustache', 'brown'), top=('short', 'grey'),
  legs=('trousers', 'charcoal'), wear=['gunbelt:black'], hat='cap:charcoal', hold='baton', off='key', idle='look', tags=['prison', 'guard', 'warden'],
  packs=['urban', 'horror'], notes='Grey shirt, cap, a baton and the keys.')
P('ppl_firefighter', 'Firefighter', MIL, 'Rescue', skin=4, hair=('short', 'black'), top=('long', 'sand'), legs=('trousers', 'sand'), feet=('boots', 'black'),
  gloves='black', wear=['coat:sand:short', 'stripes:hivis', 'radiopack:charcoal'], hat='firefighter:yellow:black', hold='axe:red:wood', idle='look',
  tags=['firefighter', 'rescue'], packs=['urban'], notes='Turnout gear with reflective bands and a fire axe.')

P('ppl_infantry', 'Infantry', MIL, 'Friendly soldiers', body='woman', skin=2, hair=('bun', 'blonde'), top=('long', 'moss'), legs=('trousers', 'moss'),
  feet=('boots', 'brown'), gloves='olive', wear=['carrier:moss:olive', 'backpack:olive:drab:big', 'belt:black'], hat='helmet:moss', hold='rifle',
  idle='look', tags=['infantry', 'soldier', 'friendly'], packs=['military'], notes='A friendly infantry soldier with a full pack, rifle lowered.')
P('ppl_military_scientist', 'Military scientist', MIL, 'Friendly soldiers', skin=4, hair=('short', 'brown'), face=['glasses'], top=('long', 'olive'),
  legs=('trousers', 'olive'), feet=('boots', 'black'), wear=['labcoat:khaki', 'holster:black', 'lanyard:red'], hat='beret:olive', off='tablet',
  idle='read', tags=['scientist', 'military', 'friendly'], packs=['military', 'scifi', 'horror'], notes='A khaki lab coat over fatigues, a beret and a tablet.')

# ======== Hostile humans (people-hostile)
P('ppl_rifleman', 'Rifleman', HOS, 'Hostile soldiers', skin=2, hair=('buzz', 'brown'), top=('long', 'grey'), legs=('trousers', 'grey'),
  feet=('boots', 'black'), gloves='black', wear=['vest:darkgrey', 'belt:black', 'kneepads:black'], face=['balaclava:charcoal'],
  hat='helmet:darkgrey', hold='rifle', fight='rifle', tags=['soldier', 'rifle'], packs=['military', 'urban'],
  notes='Grey urban fatigues and a balaclava; fires three-round bursts.')
P('ppl_shotgunner', 'Shotgun soldier', HOS, 'Hostile soldiers', skin=4, hair=('short', 'black'), beard=('stubble', 'black'), top=('long', 'khaki'),
  legs=('trousers', 'khaki'), feet=('boots', 'brown'), wear=['vest:tan:drab', 'scarf:drab', 'belt:brown', 'bandolier:leather:red'], hat='boonie:tan',
  hold='shotgun', fight='shotgun', tags=['soldier', 'shotgun'], packs=['military'], notes='Desert kit and a shotgun: deadly up close.')
P('ppl_sniper', 'Sniper', HOS, 'Hostile soldiers', skin=2, top=('long', 'moss'), legs=('trousers', 'moss'), feet=('boots', 'brown'),
  gloves='olive', wear=['ghillie:moss:drab', 'belt:brown'], hat='boonie:moss', face=['paint:darkgreen'], hold='sniper', fight='sniper',
  tags=['sniper', 'camouflage'], packs=['military'], notes='Ghillie camouflage; one deadly shot from far away.')
P('ppl_machine_gunner', 'Machine gunner', HOS, 'Hostile soldiers', body='heavy', skin=5, hair=('buzz', 'black'), top=('long', 'olive'),
  legs=('trousers', 'olive'), feet=('boots', 'black'), gloves='black', wear=['carrier:drab:olive', 'bandolier:olive:brass', 'belt:black'],
  hat='helmet:olive', hold='lmg', fight='lmg', tags=['soldier', 'machine gun'], packs=['military'], notes='A light machine gun at the hip.')
P('ppl_grenadier', 'Grenadier', HOS, 'Hostile soldiers', body='big', skin=4, hair=('buzz', 'darkbrown'), beard=('full', 'darkbrown'), top=('long', 'drab'),
  legs=('trousers', 'drab'), feet=('boots', 'black'), gloves='black', wear=['vest:olive:drab', 'grenades:olive', 'belt:black'], hat='helmet:drab',
  hold='launcher', fight='launcher', tags=['soldier', 'grenade', 'explosive'], packs=['military'], notes='Lobs grenades from a launcher.')
P('ppl_rocket_soldier', 'Rocket soldier', HOS, 'Hostile soldiers', skin=4, hair=('buzz', 'darkbrown'), top=('long', 'khaki'),
  legs=('trousers', 'khaki'), feet=('boots', 'brown'), wear=['vest:drab', 'backpack:drab', 'belt:brown'], hat='helmet:khaki',
  hold='rocket', fight='rocket', tags=['soldier', 'rocket'], packs=['military'], notes='Shoulder-fired rockets; keeps its distance.')
P('ppl_shield_soldier', 'Shield soldier', HOS, 'Hostile soldiers', body='heavy', skin=2, top=('long', 'charcoal'), legs=('trousers', 'charcoal'),
  feet=('boots', 'black'), gloves='black', wear=['carrier:black', 'belt:black', 'kneepads:black'], hat='combat:black', face=['balaclava:black'],
  hold='pistol', off='shield_ballistic:midgrey', fight='shield_pistol', tags=['soldier', 'shield', 'pistol'], packs=['military', 'urban'],
  notes='Advances behind a ballistic shield, firing a pistol.')
P('ppl_riot_officer', 'Riot officer', HOS, 'Hostile police', skin=3, top=('long', 'policeblue'), legs=('trousers', 'policeblue'),
  feet=('boots', 'black'), gloves='black', wear=['riot:navy:black', 'belt:black'], hat='riot:navy', hold='baton', off='shield_riot',
  fight='riot', tags=['police', 'riot', 'shield'], packs=['urban'], notes='Riot armour, a clear shield and a baton.')
P('ppl_operator', 'Special-forces operator', HOS, 'Hostile soldiers', skin=1, hair=('short', 'blonde'), beard=('full', 'blonde'), face=['sunglasses'],
  top=('long', 'charcoal'), legs=('trousers', 'charcoal'), feet=('boots', 'black'), gloves='black', wear=['carrier:black:charcoal', 'belt:black'],
  hat='combat:charcoal:green', hold='carbine', fight='carbine', stats=(45, 8, 2.4, 70, 20), tags=['special forces', 'operator', 'elite'],
  packs=['military'], notes='A black-clad operator with night vision; quick, accurate pairs of shots.')
P('ppl_armored_trooper', 'Armored trooper', HOS, 'Hostile soldiers', body='heavy', skin=3, face=['gasmask:black:red'], top=('long', 'darkgrey'),
  legs=('trousers', 'darkgrey'), feet=('boots', 'black'), gloves='black', wear=['riot:darkgrey:black'], hat='combat:darkgrey', hold='rifle',
  fight='rifle', stats=(80, 7, 1.8, 60, 18), pain=0.3, tags=['soldier', 'armour', 'gas mask'], packs=['military', 'urban', 'horror'],
  notes='Armoured all over with a gas mask; takes a lot of shooting.')
P('ppl_guard_hostile', 'Security guard', HOS, 'Hostile guards', skin=3, hair=('short', 'brown'), top=('long', 'darkgrey'), legs=('trousers', 'black'),
  feet=('boots', 'black'), wear=['vest:black', 'gunbelt:black', 'radiopack:black'], hat='peaked:darkgrey:black', hold='pistol', fight='pistol',
  tags=['security', 'guard', 'patrol'], packs=['urban', 'horror', 'scifi'], notes='A patrolling guard with a pistol and a radio.')
P('ppl_mercenary', 'Mercenary', HOS, 'Mercenaries', skin=1, hair=('bald', None), face=['scar'], top=('bare', None), legs=('trousers', 'drab'),
  feet=('boots', 'black'), gloves='black', wear=['vest:drab:olive', 'bandolier:leather:brass', 'belt:black'], hat='bandana:red', hold='shotgun',
  fight='shotgun', stats=(50, 16, 2.0, 70, 14), tags=['mercenary', 'shotgun'], packs=['military', 'survival'],
  notes='A scarred gun for hire in a red bandana, with a shotgun.')
P('ppl_pmc', 'Private military contractor', HOS, 'Mercenaries', skin=4, hair=('short', 'black'), beard=('beard', 'black'), face=['sunglasses'],
  top=('long', 'sage'), legs=('trousers', 'grey'), feet=('boots', 'black'), gloves='black', wear=['carrier:sage:olive', 'belt:black'], hat='cap:black',
  hold='smg', fight='smg', tags=['contractor', 'mercenary'], packs=['military', 'urban'], notes='A contractor with a submachine gun.')
P('ppl_rogue_marine', 'Rogue marine', HOS, 'Hostile soldiers', body='big', skin=6, hair=('buzz', 'black'), face=['paint:black'], top=('short', 'tan'),
  legs=('trousers', 'tan'), feet=('boots', 'tan'), gloves='black', wear=['carrier:khaki', 'belt:tan', 'grenades:olive'], hat='bandana:black',
  hold='rifle', fight='rifle', stats=(50, 8, 2.1, 70, 18), tags=['marine', 'deserter', 'rogue'], packs=['military'],
  notes='A deserter: rolled sleeves, war paint, a black bandana.')
P('ppl_enemy_commander', 'Enemy commander', HOS, 'Hostile officers', body='older', skin=2, hair=('short', 'grey'), face=['eyepatch:black', 'scar'],
  top=('long', 'charcoal'), legs=('trousers', 'charcoal'), feet=('boots', 'black'), gloves='black', wear=['coat:black:long:crimson', 'epaulettes:gold', 'belt:black:gold'],
  hat='beret:crimson:gold', hold='revolver', fight='revolver', stats=(90, 12, 1.8, 60, 20), pain=0.3, tags=['commander', 'officer', 'leader'],
  packs=['military'], notes='An eyepatched commander in a black greatcoat and crimson beret, with a heavy revolver.')
P('ppl_elite_soldier', 'Elite soldier', HOS, 'Hostile soldiers', body='big', skin=3, top=('long', 'black'), legs=('trousers', 'black'), feet=('boots', 'black'),
  gloves='black', wear=['carrier:black:charcoal', 'shoulderpads:charcoal', 'belt:black', 'kneepads:charcoal'], hat='fullhelm:charcoal:red:visor',
  hold='rifle', fight='rifle', stats=(70, 9, 2.2, 70, 20), pain=0.35, tags=['elite', 'soldier', 'armour'], packs=['military', 'scifi'],
  notes='Closed helmet with a red visor and heavy armour.')
P('ppl_stealth_op', 'Stealth operative', HOS, 'Hostile soldiers', body='slight', skin=3, face=['balaclava:black', 'goggles:black:green'],
  top=('long', 'black'), legs=('trousers', 'black'), feet=('boots', 'black'), gloves='black', wear=['harness:charcoal', 'belt:black', 'holster'],
  hold='knife', fight='knife', tags=['stealth', 'knife', 'assassin'], packs=['military', 'urban'], notes='Fast, silent knife attacks.')
P('ppl_combat_engineer', 'Combat engineer', HOS, 'Hostile soldiers', skin=5, hair=('short', 'black'), face=['goggles:black:amber:up'], top=('long', 'olive'),
  legs=('trousers', 'olive'), feet=('boots', 'black'), gloves='tan', wear=['toolbelt:black', 'backpack:olive:drab:big', 'kneepads:black'],
  hat='hardhat:olive', hold='shotgun', fight='shotgun', tags=['engineer', 'soldier'], packs=['military'], notes='Hard hat, tools, a full pack and a shotgun.')
P('ppl_drone_operator', 'Drone operator', HOS, 'Hostile soldiers', body='woman', skin=2, hair=('bun', 'blonde'), face=['headset:black'], top=('long', 'grey'),
  legs=('trousers', 'grey'), feet=('boots', 'black'), wear=['vest:charcoal', 'belt:black'], hat='cap:charcoal', hold='pistol', off='tablet',
  fight='pistol', tags=['drone', 'operator', 'soldier'], packs=['military', 'scifi'], notes='Flies drones from a tablet; fights back with a pistol.')
P('ppl_enemy_medic', 'Enemy medic', HOS, 'Hostile soldiers', skin=3, hair=('short', 'brown'), top=('long', 'grey'), legs=('trousers', 'grey'),
  feet=('boots', 'black'), gloves='paleblue', wear=['armband:white', 'medbag:grey:white', 'vest:grey', 'belt:black'], hat='helmet:grey', hold='smg',
  fight='smg', tags=['medic', 'soldier'], packs=['military'], notes='An enemy field medic with a submachine gun.')
P('ppl_dog_handler', 'Dog handler', HOS, 'Hostile soldiers', body='heavy', skin=4, hair=('short', 'black'), beard=('beard', 'black'), top=('long', 'olive'),
  legs=('trousers', 'olive'), feet=('boots', 'black'), gloves='black', wear=['vest:olive:drab', 'belt:black'], hat='beanie:black', hold='pistol',
  off='leash', fight='pistol', tags=['handler', 'dog', 'soldier'], packs=['military'], notes='A leash in one hand and a pistol in the other (no dog included).')
P('ppl_turret_operator', 'Turret operator', HOS, 'Hostile soldiers', skin=3, hair=('buzz', 'brown'), top=('long', 'olive'),
  legs=('trousers', 'olive'), feet=('boots', 'black'), gloves='olive', wear=['vest:drab', 'belt:black'], hat='helmet:olive', face=['headset:black'],
  hold='turret', fight='turret', moves='static', tags=['soldier', 'turret', 'machine gun'], packs=['military'],
  notes='Mans a tripod machine gun and never leaves it.')
P('ppl_scout', 'Enemy scout', HOS, 'Hostile soldiers', body='slight', skin=5, hair=('short', 'black'), top=('long', 'drab'), legs=('trousers', 'drab'),
  feet=('boots', 'brown'), wear=['scarf:sand', 'satchel:drab', 'belt:brown'], hat='bandana:drab', hold='carbine', fight='carbine',
  stats=(25, 6, 2.8, 65, 26), tags=['scout', 'soldier', 'fast'], packs=['military', 'survival'], notes='Light kit; fast and far-sighted.')
P('ppl_heavy_armored', 'Heavy armored soldier', HOS, 'Hostile soldiers', body='giant', skin=3, face=['gasmask:black:red'], top=('long', 'olive'),
  legs=('trousers', 'olive'), feet=('boots', 'black'), gloves='black', wear=['heavyarmor:olive:charcoal'], hat='helmet:charcoal', hold='minigun',
  fight='minigun', tags=['heavy', 'armour', 'minigun', 'tough'], packs=['military'], notes='A huge armoured soldier with a rotary gun.')
P('ppl_breacher', 'Tactical breacher', HOS, 'Hostile soldiers', body='big', skin=2, face=['gasmask:black:smoke'], top=('long', 'black'), legs=('trousers', 'black'),
  feet=('boots', 'black'), gloves='black', wear=['carrier:black', 'belt:black', 'kneepads:black', 'grenades:black'], hat='combat:black', hold='shotgun',
  fight='shotgun', stats=(60, 16, 2.0, 75, 14), tags=['breacher', 'tactical', 'shotgun'], packs=['military', 'urban'],
  notes='Bursts through doors: gas mask, shotgun, heavy carrier.')
P('ppl_mad_scientist', 'Hostile scientist', HOS, 'Hostile specialists', body='slight', skin=2, hair=('wild', 'white'), face=['goggles:black:amber'],
  top=('long', 'grey'), legs=('trousers', 'charcoal'), gloves='black', wear=['labcoat:labwhite', 'stains:lime'], hold='flask:lime',
  fight='throw', tags=['scientist', 'mad', 'chemical'], packs=['horror', 'scifi'], notes='Throws burning chemical flasks.')
P('ppl_cultist_hostile', 'Hostile cultist', HOS, 'Cultists', skin=2, face=['paint:red'], top=('long', 'crimson'), legs=('trousers', 'crimson'),
  wear=['robe:crimson:black', 'sash:black'], hat='hood:crimson:dark', hold='dagger:steel:gold', fight='knife', stats=(35, 10, 2.6, 80, 14),
  voice=('cultist', 1.0), tags=['cultist', 'cult', 'robed'], packs=['horror', 'fantasy'], notes='A hooded cultist with a ritual dagger.')
P('ppl_rogue_android', 'Rogue android', HOS, 'Synthetics', body='robot', head='android', robot=['offwhite', (1.0, 0.15, 0.05)], hair=None,
  top=('long', 'offwhite'), legs=('trousers', 'offwhite'), feet=('shoes', 'darkgrey'), gloves='darkgrey', wear=['panels:black', 'stains:black'],
  fight='punch', blood='oil', tags=['android', 'robot', 'synthetic'], packs=['scifi', 'horror'], notes='A synthetic gone wrong: fast heavy punches.')
P('ppl_enemy_officer', 'Military officer', HOS, 'Hostile officers', skin=1, hair=('slick', 'blonde'), top=('long', 'grey'), legs=('trousers', 'grey'),
  feet=('boots', 'black'), gloves='black', wear=['coat:grey:long:black', 'belt:black:silver', 'epaulettes:silver'], hat='peaked:grey:red',
  hold='pistol', fight='pistol', stats=(40, 7, 2.0, 55, 18), tags=['officer', 'military'], packs=['military'],
  notes='A grey greatcoat, a peaked cap with a red band and a pistol.')
P('ppl_police_hostile', 'Hostile police officer', HOS, 'Hostile police', body='heavy', skin=2, hair=('short', 'brown'), beard=('moustache', 'brown'),
  face=['sunglasses'], top=('long', 'charcoal'), legs=('trousers', 'charcoal'), wear=['vest:black', 'gunbelt:black'], hat='peaked:black:black',
  hold='shotgun', fight='shotgun', tags=['police', 'corrupt', 'shotgun'], packs=['urban', 'horror'], notes='A corrupt cop in mirrored glasses with a shotgun.')
P('ppl_prison_guard_hostile', 'Prison guard', HOS, 'Hostile guards', skin=6, hair=('buzz', 'black'), top=('long', 'khaki'), legs=('trousers', 'brown'),
  feet=('boots', 'black'), wear=['gunbelt:black', 'vest:brown'], hat='cowboy:brown:black', face=['sunglasses'], hold='rifle', fight='rifle',
  tags=['prison', 'guard'], packs=['urban', 'horror'], notes='A tower guard: khaki shirt, wide hat, sunglasses and a rifle.')
P('ppl_corp_security', 'Corporate security operative', HOS, 'Hostile guards', skin=1, hair=('slick', 'platinum'), face=['sunglasses', 'headset:black'],
  top=('long', 'white'), legs=('trousers', 'black'), wear=['tie:black', 'suit:black'], hold='smg', fight='smg', stats=(35, 6, 2.3, 65, 18),
  tags=['corporate', 'security', 'agent'], packs=['urban', 'scifi'], notes='A black suit, earpiece, sunglasses and a submachine gun.')
P('ppl_gang_member', 'Gang member', HOS, 'Criminals', body='young', skin=7, hair=('buzz', 'black'), face=['bandana_mask:red'], top=('tank', 'white'),
  legs=('trousers', 'denim'), feet=('shoes', 'white'), wear=['belt:black:silver'], hat='capback:red', hold='bat:darkwood', fight='melee',
  tags=['gang', 'criminal', 'bat'], packs=['urban'], notes='A red bandana and a baseball bat.')
P('ppl_bandit', 'Bandit', HOS, 'Raiders and bandits', skin=4, face=['bandana_mask:brown'], top=('long', 'tan'), legs=('trousers', 'brown'),
  feet=('boots', 'brown'), wear=['poncho:brown:tan', 'bandolier:leather:brass', 'belt:brown'], hat='headcloth:tan:brown', hold='carbine', fight='carbine',
  tags=['bandit', 'desert', 'outlaw'], packs=['survival', 'urban'], notes='A masked desert bandit in a poncho.')
P('ppl_raider', 'Raider', HOS, 'Raiders and bandits', body='big', skin=3, hair=('mohawk', 'red'), face=['paint:black', 'scar'],
  top=('bare', None), legs=('trousers', 'leather'), feet=('boots', 'black'), gloves='black',
  wear=['spikepad:rust', 'harness:black', 'belt:black', 'kneepads:rust'], hold='maul:iron:darkwood', fight='heavy',
  tags=['raider', 'wasteland', 'brute'], packs=['survival', 'urban'], notes='A wasteland brute with a sledgehammer.')
P('ppl_outlaw', 'Outlaw', HOS, 'Raiders and bandits', skin=2, hair=('shoulder', 'darkbrown'), beard=('stubble', 'darkbrown'), face=['bandana_mask:maroon'],
  top=('long', 'cream'), legs=('trousers', 'brown'), feet=('boots', 'darkbrown'), wear=['coat:drab:long', 'gunbelt:leather'], hat='cowboy:black:maroon',
  hold='revolver', fight='revolver', tags=['outlaw', 'western', 'cowboy'], packs=['survival', 'urban'], notes='A masked gunslinger in a long duster.')
P('ppl_bounty_hunter', 'Bounty hunter', HOS, 'Mercenaries', body='big', skin=5, hair=('bald', None), beard=('goatee', 'black'), face=['implant:amber'],
  top=('long', 'charcoal'), legs=('trousers', 'charcoal'), feet=('boots', 'black'), gloves='black', wear=['jacket:leather', 'bandolier:black:silver', 'belt:black'],
  hold='shotgun', fight='shotgun', stats=(70, 15, 2.1, 70, 18), tags=['bounty hunter', 'mercenary'], packs=['urban', 'scifi', 'survival'],
  notes='A hulking hunter with a cybernetic eye and a shotgun.')
P('ppl_criminal', 'Criminal', HOS, 'Criminals', skin=6, hair=('buzz', 'black'), beard=('stubble', 'black'), top=('short', 'charcoal'),
  legs=('trousers', 'denim'), feet=('shoes', 'white'), wear=['hoodie:darkred', 'belt:black'], hat='beanie:charcoal', hold='pistol',
  fight='pistol', tags=['criminal', 'pistol', 'gang'], packs=['urban'], notes='A hooded gunman with a pistol.')
P('ppl_hostile_survivor', 'Hostile survivor', HOS, 'Raiders and bandits', body='woman', skin=2, hair=('shoulder', 'blonde'), face=['scar'],
  top=('long', 'grey'), legs=('trousers', 'drab'), feet=('boots', 'brown'), wear=['jacket:drab', 'scarf:maroon', 'stains:black', 'backpack:drab:olive'],
  hold='pipe', fight='melee', stats=(35, 11, 2.6, 75, 14), tags=['survivor', 'scavenger', 'apocalypse'], packs=['survival', 'horror'],
  notes='A desperate scavenger with a lead pipe.')
P('ppl_corrupted_guard', 'Corrupted security personnel', HOS, 'Hostile guards', body='big', skin=1, face=['veins', 'glow_green'], top=('short', 'paleblue'),
  legs=('trousers', 'navy'), feet=('boots', 'black'), wear=['vest:navy', 'stains:darkred', 'gunbelt:black'], hat='cap:navy', hold='baton', fight='melee',
  stats=(55, 12, 2.2, 85, 14), voice=('mutant', 1.0), tags=['corrupted', 'infected', 'guard'], packs=['horror', 'scifi'],
  notes='A guard taken over by something: dark veins, glowing eyes, a bloody baton.')
P('ppl_patrol_guard', 'Patrol guard', HOS, 'Hostile guards', skin=5, hair=('short', 'black'), beard=('stubble', 'black'), top=('long', 'grey'),
  legs=('trousers', 'grey'), feet=('boots', 'black'), gloves='black', wear=['parka:grey:fur', 'belt:black'], hat='beanie:black', hold='carbine',
  fight='carbine', tags=['guard', 'patrol', 'cold'], packs=['military', 'horror', 'survival'], notes='A cold-weather patrol in a fur-trimmed parka, with a carbine.')
P('ppl_berserker', 'Berserker (hostile Viking)', HOS, 'Ancient enemies', body='big', skin=1, hair=('long', 'ginger'), beard=('full', 'ginger'),
  face=['paint:skyblue'], top=('bare', None), legs=('trousers', 'brown'), feet=('boots', 'darkbrown'), wear=['fur:darkfur', 'bodypaint:skyblue', 'belt:leather:iron', 'bracers:leather'],
  hold='greataxe:iron:wood', fight='heavy', tags=['viking', 'berserker', 'axe', 'enemy'], packs=['ancient', 'fantasy'],
  notes='A bare-chested, painted berserker with a great axe.')
P('ppl_tomb_guardian', 'Tomb guardian (Egypt)', HOS, 'Ancient enemies', body='big', skin=6, top=('bare', None), legs=('bare', None),
  feet=('sandals', 'gold'), wear=['kilt:black', 'collar:gold:black', 'armbands:gold', 'cuirass:gold'], hat='jackal:black:gold', hold='glaive:darkwood:gold',
  fight='spear', stats=(70, 15, 2.2, 70, 16), tags=['egypt', 'guardian', 'tomb', 'enemy'], packs=['ancient', 'horror'],
  notes='A jackal-masked guardian of the tombs, with a gold glaive.')
P('ppl_dark_knight', 'Dark knight', HOS, 'Fantasy enemies', skin=2, top=('long', 'iron'), legs=('trousers', 'iron'), feet=('boots', 'iron'),
  gloves='iron', wear=['plate:iron', 'tabard:crimson:black', 'cloak:black'], hat='fullhelm:iron:red:slit', hold='longsword:steel:iron',
  off='shield_kite:crimson:black', fight='shield_melee', tags=['knight', 'dark', 'sword'], packs=['fantasy'],
  notes='Black plate, a kite shield and a longsword.')
P('ppl_dark_archer', 'Dark archer', HOS, 'Fantasy enemies', body='slight', skin=1, hair=('long', 'black'), face=['paint:black'],
  top=('long', 'charcoal'), legs=('trousers', 'charcoal'), feet=('boots', 'black'), wear=['jerkin:black', 'quiver:black', 'cloak:plum:silver:short'],
  hat='hood:plum', off='bow:darkwood', fight='bow', tags=['archer', 'bow', 'dark'], packs=['fantasy'], notes='Shoots from a distance.')
P('ppl_dark_mage', 'Dark mage', HOS, 'Fantasy enemies', skin=1, hair=('bald', None), face=['glow_red', 'paint:black'],
  top=('long', 'black'), legs=('trousers', 'black'), wear=['robe:black:crimson', 'sash:crimson'], hat='hood:black:dark',
  hold='skullstaff:darkwood', fight='cast', magic='orange', tags=['mage', 'dark', 'fire'], packs=['fantasy', 'horror'], notes='Throws fire.')
P('ppl_dark_halberdier', 'Dark halberdier', HOS, 'Fantasy enemies', body='big', skin=2, top=('long', 'charcoal'), legs=('trousers', 'charcoal'),
  feet=('boots', 'iron'), gloves='iron', wear=['mail:iron:knee', 'tabard:crimson:black', 'shoulderpads:iron'], hat='sallet:iron:crimson',
  hold='halberd:darkwood:iron', fight='spear', tags=['halberd', 'dark', 'soldier'], packs=['fantasy'], notes='A dark-legion halberdier: mail, a crimson tabard and a long halberd.')
P('ppl_possessed', 'Possessed', HOS, 'Supernatural', body='woman', skin=1, hair=('long', 'black'), face=['black_eyes', 'veins'], top=('long', 'offwhite'),
  legs=('bare', None), feet=('bare', None), wear=['dress:offwhite:mid', 'stains:darkred'], fight='cast', magic='violet', stats=(45, 12, 1.9, 75, 18),
  voice=('screamer', 1.0), tags=['possessed', 'demonic', 'horror'], packs=['horror'], notes='Hurls violet fire with both hands.')

# ======== Historical and ancient people (people-ancient)
# Egypt
P('ppl_pharaoh', 'Pharaoh (Egypt)', ANC, 'Ancient Egypt', skin=5, hair=('bald', None), beard=('pharaoh', 'black'), top=('bare', None),
  legs=('bare', None), feet=('sandals', 'gold'), wear=['kilt:white', 'collar:gold:blue', 'armbands:gold', 'sash:gold'], hat='nemes:gold:blue',
  hold='crook:gold:gold', idle='talk', tags=['egypt', 'pharaoh', 'royal'], packs=['ancient'], notes='Striped royal headdress, collar and crook.')
P('ppl_egypt_priest', 'Priest (Egypt)', ANC, 'Ancient Egypt', skin=5, hair=('bald', None), top=('bare', None), legs=('bare', None), feet=('sandals', 'tan'),
  wear=['kilt:white:long', 'sash:gold:shoulder', 'collar:gold:teal'], hold='censer', idle='pray', tags=['egypt', 'priest', 'temple'], packs=['ancient'],
  notes='A shaven priest with a sash and incense.')
P('ppl_egypt_scribe', 'Scribe (Egypt)', ANC, 'Ancient Egypt', skin=6, hair=('short', 'black'), top=('bare', None), legs=('bare', None), feet=('sandals', 'tan'),
  wear=['kilt:white', 'necklace:teal'], hold='brush', off='papyrus', idle='read', tags=['egypt', 'scribe', 'papyrus'], packs=['ancient'],
  notes='Writes on a papyrus roll with a reed brush.')
P('ppl_egypt_soldier', 'Soldier (Egypt)', ANC, 'Ancient Egypt', skin=6, top=('bare', None), legs=('bare', None), feet=('sandals', 'tan'),
  wear=['kilt:white', 'cuirass:linen', 'bracers:leather'], hat='headcloth:white:blue', hold='spear', off='shield_egypt:tan', idle='look',
  tags=['egypt', 'soldier', 'spear'], packs=['ancient'], notes='A striped head cloth, linen armour, spear and hide shield.')
P('ppl_egypt_artisan', 'Artisan (Egypt)', ANC, 'Ancient Egypt', body='woman', skin=5, hair=('bob', 'black'), top=('long', 'white'), legs=('bare', None),
  feet=('sandals', 'tan'), wear=['dress:white:long', 'collar:teal:gold'], hold='chisel', idle='work', tags=['egypt', 'artisan', 'craft'], packs=['ancient'],
  notes='A carver at work with a bronze chisel.')
P('ppl_egypt_farmer', 'Farmer (Egypt)', ANC, 'Ancient Egypt', skin=6, top=('bare', None), legs=('bare', None), feet=('bare', None),
  wear=['kilt:linen:short', 'sash:linen'], hat='headcloth:linen', hold='hoe:wood:wood', idle='dig', tags=['egypt', 'farmer'], packs=['ancient'],
  notes='Works the fields with a wooden hoe.')
P('ppl_egypt_trader', 'Trader (Egypt)', ANC, 'Ancient Egypt', body='heavy', skin=5, hair=('short', 'black'), top=('short', 'linen'), legs=('bare', None),
  feet=('sandals', 'tan'), wear=['kilt:linen:long', 'sash:red'], hold='basket', idle='talk', tags=['egypt', 'trader', 'market'], packs=['ancient'],
  notes='A market trader with a basket of fruit.')
P('ppl_egypt_attendant', 'Royal attendant (Egypt)', ANC, 'Ancient Egypt', body='woman', skin=6, hair=('long', 'black'), top=('long', 'white'),
  legs=('bare', None), feet=('sandals', 'gold'), wear=['dress:white:long', 'collar:gold:teal', 'armbands:gold'], hold='fanpole:darkwood:white', idle='look',
  tags=['egypt', 'attendant', 'royal'], packs=['ancient'], notes='Holds a tall feather fan.')
P('ppl_chariot_driver', 'Chariot driver (Egypt)', ANC, 'Ancient Egypt', skin=5, top=('bare', None), legs=('bare', None), feet=('sandals', 'tan'),
  wear=['scale:bronze', 'kilt:white:short', 'bracers:leather'], hat='headband:red', hold='whip', idle='look', tags=['egypt', 'chariot', 'driver'],
  packs=['ancient'], notes='Scale armour and a driving whip (no chariot).')
# Mesopotamia
P('ppl_meso_ruler', 'Ruler (Mesopotamia)', ANC, 'Mesopotamia', skin=4, hair=('long', 'black'), beard=('square', 'black'), top=('long', 'maroon'),
  legs=('trousers', 'maroon'), feet=('sandals', 'gold'), wear=['robe:maroon:gold:long', 'armbands:gold'], hat='tallcap:cream:gold', hold='sceptre:gold:blue',
  idle='talk', tags=['mesopotamia', 'king', 'royal'], packs=['ancient'], notes='A long squared beard, tall crown and sceptre.')
P('ppl_meso_priest', 'Priest (Mesopotamia)', ANC, 'Mesopotamia', skin=4, hair=('bald', None), top=('bare', None), legs=('bare', None), feet=('bare', None),
  wear=['tiers:cream:3'], hold='bowl:bronze', idle='pray', tags=['mesopotamia', 'priest', 'temple'], packs=['ancient'],
  notes='A shaven priest in a tiered fleece skirt with an offering bowl.')
P('ppl_meso_scribe', 'Scribe (Mesopotamia)', ANC, 'Mesopotamia', skin=5, hair=('short', 'black'), beard=('full', 'black'), top=('short', 'cream'),
  legs=('bare', None), feet=('sandals', 'tan'), wear=['kilt:cream:long', 'belt:brown'], hat='roundcap:cream', hold='chisel:bronze', off='claytablet',
  idle='read', tags=['mesopotamia', 'scribe', 'cuneiform'], packs=['ancient'], notes='Presses marks into a clay tablet.')
P('ppl_meso_soldier', 'Soldier (Mesopotamia)', ANC, 'Mesopotamia', skin=4, hair=('short', 'black'), beard=('full', 'black'), top=('short', 'tan'),
  legs=('bare', None), feet=('sandals', 'leather'), wear=['scale:bronze', 'belt:leather'], hat='conical:bronze', hold='spear', off='shield_wicker:straw',
  idle='look', tags=['mesopotamia', 'soldier', 'spear'], packs=['ancient'], notes='A pointed bronze helmet, scale coat, spear and wicker shield.')
P('ppl_meso_merchant', 'Merchant (Mesopotamia)', ANC, 'Mesopotamia', skin=3, hair=('short', 'darkbrown'), beard=('full', 'darkbrown'), top=('long', 'tan'),
  legs=('bare', None), feet=('sandals', 'leather'), wear=['kilt:tan:long', 'shawl:maroon'], hold='sack:tan', idle='talk', tags=['mesopotamia', 'merchant'],
  packs=['ancient'], notes='A fringed shawl and a sack of grain.')
P('ppl_meso_craftsperson', 'Craftsperson (Mesopotamia)', ANC, 'Mesopotamia', body='woman', skin=4, hair=('braids', 'black'), top=('short', 'linen'),
  legs=('bare', None), feet=('sandals', 'leather'), wear=['dress:linen:mid', 'apron:leather:short'], hold='hammer:bronze:wood', idle='work',
  tags=['mesopotamia', 'craft', 'smith'], packs=['ancient'], notes='A metalworker with a leather apron and hammer.')
P('ppl_meso_farmer', 'Farmer (Mesopotamia)', ANC, 'Mesopotamia', skin=5, hair=('short', 'black'), beard=('beard', 'black'), top=('bare', None),
  legs=('bare', None), feet=('bare', None), wear=['kilt:tan', 'belt:brown'], hold='sickle', idle='work', tags=['mesopotamia', 'farmer'], packs=['ancient'],
  notes='Harvests with a sickle.')
P('ppl_meso_palace_guard', 'Palace guard (Mesopotamia)', ANC, 'Mesopotamia', skin=4, hair=('long', 'black'), beard=('square', 'black'), top=('short', 'royal'),
  legs=('bare', None), feet=('sandals', 'leather'), wear=['scale:bronze', 'kilt:royal', 'belt:leather:gold'], hat='conical:bronze:leather',
  hold='tallspear', off='shield_tower:wood', idle='look', tags=['mesopotamia', 'guard', 'palace'], packs=['ancient'],
  notes='A tall spear and a tall shield.')
# Greece
P('ppl_hoplite', 'Hoplite (Greece)', ANC, 'Ancient Greece', skin=3, hair=('short', 'black'), beard=('beard', 'black'), top=('short', 'red'),
  legs=('bare', None), feet=('sandals', 'leather'), wear=['cuirass:bronze', 'pteruges:linen', 'greaves:bronze', 'cloak:red'],
  hat='crested:bronze:red', hold='spear', off='shield_hoplon:bronze:bronze', idle='look', tags=['greek', 'spear', 'shield'], packs=['ancient'],
  notes='Bronze crested helmet, round shield and spear.')
TWIN('ppl_hoplite', 'ppl_ancient_warrior', 'Ancient warrior (hostile hoplite)', HOS, 'Ancient enemies', fight='spear', body='big',
     wear=['scale:iron', 'pteruges:black', 'greaves:iron', 'cloak:black:iron:long'], hat='crested:iron:black:cross', off='shield_hoplon:iron:black',
     tags=['ancient', 'spear', 'shield', 'enemy'], notes='A hostile bronze-armoured spearman: thrusts from behind a round shield.')
P('ppl_spartan', 'Spartan-style warrior (Greece)', ANC, 'Ancient Greece', body='big', skin=3, hair=('long', 'black'), beard=('full', 'black'),
  top=('bare', None), legs=('bare', None), feet=('sandals', 'leather'), wear=['kilt:red:short', 'cloak:red:bronze:long', 'greaves:bronze', 'bracers:leather'],
  hat='crested:bronze:red:cross', hold='leafsword', off='shield_hoplon:bronze:red', idle='look', tags=['greek', 'warrior', 'shield'], packs=['ancient'],
  notes='Bare-chested in a red cloak, with a side-crested helmet, short sword and shield.')
P('ppl_philosopher', 'Philosopher (Greece)', ANC, 'Ancient Greece', body='older', skin=3, hair=('balding', 'grey'), beard=('long', 'grey'), top=('long', 'cream'),
  legs=('trousers', 'cream'), feet=('sandals', 'leather'), wear=['robe:cream::none', 'sash:brown:shoulder'], off='scroll', idle='think',
  tags=['greek', 'philosopher', 'scholar'], packs=['ancient'], notes='A long grey beard, a draped robe and a scroll.')
P('ppl_greek_priestess', 'Priestess (Greece)', ANC, 'Ancient Greece', body='woman', skin=2, hair=('long', 'black'), top=('long', 'white'), legs=('bare', None),
  feet=('sandals', 'gold'), wear=['dress:white:long', 'shawl:white'], hat='circlet:gold:red', hold='bowl:gold', idle='pray', tags=['greek', 'priestess', 'temple'],
  packs=['ancient'], notes='White robes, a gold circlet and an offering bowl.')
P('ppl_greek_merchant', 'Merchant (Greece)', ANC, 'Ancient Greece', skin=4, hair=('short', 'darkbrown'), beard=('beard', 'darkbrown'), top=('short', 'tan'),
  legs=('bare', None), feet=('sandals', 'leather'), wear=['kilt:tan', 'belt:brown'], hat='petasos:tan', hold='jar:rust', idle='talk',
  tags=['greek', 'merchant', 'amphora'], packs=['ancient'], notes='A sun hat and an amphora.')
P('ppl_greek_sailor', 'Sailor (Greece)', ANC, 'Ancient Greece', skin=5, hair=('short', 'black'), beard=('stubble', 'black'), top=('short', 'blue'),
  legs=('bare', None), feet=('bare', None), wear=['kilt:blue:short', 'belt:brown'], hat='pilos:tan', hold='oar', idle='look', tags=['greek', 'sailor', 'ship'],
  packs=['ancient'], notes='A felt cap and an oar.')
P('ppl_greek_citizen', 'Citizen (Greece)', ANC, 'Ancient Greece', body='woman', skin=3, hair=('bun', 'brown'), top=('long', 'skyblue'), legs=('bare', None),
  feet=('sandals', 'leather'), wear=['dress:skyblue:long', 'shawl:cream'], idle='talk', tags=['greek', 'citizen'], packs=['ancient'],
  notes='A long blue dress and a cream shawl.')
# Rome
P('ppl_legionary', 'Legionary (Rome)', ANC, 'Ancient Rome', skin=3, hair=('short', 'brown'), top=('short', 'red'), legs=('bare', None),
  feet=('sandals', 'leather'), wear=['segmentata:steel:leather', 'kilt:red:short'], hat='galea:steel', hold='gladius', off='shield_scutum:red:brass',
  idle='look', tags=['roman', 'legion', 'soldier'], packs=['ancient'], notes='Banded armour, a short sword and a curved red shield.')
P('ppl_centurion', 'Centurion (Rome)', ANC, 'Ancient Rome', skin=2, hair=('short', 'black'), top=('short', 'red'), legs=('bare', None),
  feet=('sandals', 'leather'), wear=['mail:iron:knee', 'cloak:red:brass', 'greaves:steel', 'medals', 'sheath:leather'], hat='galea:steel:red:cross',
  hold='vine', idle='talk', tags=['roman', 'centurion', 'officer'], packs=['ancient'], notes='A side-to-side crest, mail and a vine staff.')
P('ppl_senator', 'Senator (Rome)', ANC, 'Ancient Rome', body='older', skin=2, hair=('short', 'grey'), top=('long', 'white'), legs=('trousers', 'white'),
  feet=('sandals', 'leather'), wear=['robe:white::none', 'sash:maroon:shoulder'], hat='laurel:green', off='scroll', idle='talk',
  tags=['roman', 'senator', 'toga'], packs=['ancient'], notes='A toga with a purple stripe.')
P('ppl_gladiator', 'Gladiator (Rome)', ANC, 'Ancient Rome', body='big', skin=6, hair=('short', 'black'), top=('bare', None), legs=('bare', None),
  feet=('sandals', 'leather'), wear=['kilt:white:short', 'belt:bronze', 'manica:bronze', 'greaves:bronze:L'], hold='trident', idle='look',
  tags=['roman', 'gladiator', 'arena'], packs=['ancient'], notes='A trident fighter with an armoured arm.')
P('ppl_roman_merchant', 'Merchant (Rome)', ANC, 'Ancient Rome', body='heavy', skin=4, hair=('balding', 'black'), top=('short', 'mustard'),
  legs=('bare', None), feet=('sandals', 'leather'), wear=['kilt:mustard', 'cloak:brown:brass:short'], hold='bag:brown', off='scroll', idle='talk',
  tags=['roman', 'merchant'], packs=['ancient'], notes='A coin purse and a ledger scroll.')
P('ppl_roman_citizen', 'Citizen (Rome)', ANC, 'Ancient Rome', skin=3, hair=('short', 'brown'), top=('short', 'rust'), legs=('bare', None),
  feet=('sandals', 'leather'), wear=['kilt:rust', 'cloak:brown::short', 'belt:brown'], hold='basket', idle='look', tags=['roman', 'citizen'],
  packs=['ancient'], notes='A rust-red tunic and a basket from the market.')
P('ppl_roman_auxiliary', 'Auxiliary soldier (Rome)', ANC, 'Ancient Rome', skin=5, hair=('short', 'black'), top=('short', 'green'), legs=('trousers', 'brown'),
  feet=('boots', 'leather'), wear=['mail:iron:short', 'belt:leather'], hat='galea:bronze', hold='spear', off='shield_oval:green:brass', idle='look',
  tags=['roman', 'auxiliary', 'soldier'], packs=['ancient'], notes='Mail, an oval shield and a spear.')
# Vikings
P('ppl_viking_raider', 'Raider (Viking)', ANC, 'Vikings', body='big', skin=1, hair=('long', 'ginger'), beard=('full', 'ginger'), top=('long', 'brown'),
  legs=('trousers', 'brown'), feet=('boots', 'leather'), wear=['mail:iron:knee', 'fur:fur', 'belt:leather:iron'], hat='nasal:iron', hold='axe:iron:wood',
  off='shield_viking:red:white', idle='look', tags=['viking', 'raider', 'axe'], packs=['ancient', 'fantasy'], notes='Mail, furs, an axe and a painted shield.')
P('ppl_viking_shieldbearer', 'Shield-bearer (Viking)', ANC, 'Vikings', skin=2, hair=('braid', 'blonde'), beard=('beard', 'blonde'), top=('long', 'grey'),
  legs=('trousers', 'grey'), feet=('boots', 'leather'), wear=['gambeson:brown', 'belt:leather'], hat='nasal:iron:bronze', hold='spear',
  off='shield_viking:navy:yellow', idle='look', tags=['viking', 'shield', 'spear'], packs=['ancient', 'fantasy'],
  notes='A padded coat, spear and a big round shield.')
P('ppl_jarl', 'Jarl (Viking)', ANC, 'Vikings', body='older', skin=1, hair=('long', 'white'), beard=('long', 'white'), top=('long', 'royal'),
  legs=('trousers', 'charcoal'), feet=('boots', 'leather'), wear=['fur:darkfur', 'cloak:red:gold', 'belt:leather:gold'], hat='circlet:gold:red',
  hold='sword:steel:gold', idle='talk', tags=['viking', 'jarl', 'chieftain'], packs=['ancient', 'fantasy'], notes='A white-bearded chieftain in furs.')
P('ppl_skald', 'Skald (Viking)', ANC, 'Vikings', skin=2, hair=('long', 'blonde'), beard=('beard', 'blonde'), top=('long', 'moss'), legs=('trousers', 'brown'),
  feet=('boots', 'leather'), wear=['cloak:green:bronze:short', 'belt:leather'], hold='lute:chestnut', idle='play', tags=['viking', 'skald', 'music'],
  packs=['ancient', 'fantasy'], notes='A poet who sings to a stringed instrument.')
P('ppl_viking_trader', 'Trader (Viking)', ANC, 'Vikings', body='woman', skin=1, hair=('braids', 'blonde'), top=('long', 'cream'), legs=('bare', None),
  feet=('boots', 'leather'), wear=['dress:moss:long', 'apron:brown', 'necklace:amber'], hold='bundle:fur', idle='talk', tags=['viking', 'trader'],
  packs=['ancient', 'fantasy'], notes='An apron dress, amber beads and a bundle of furs.')
P('ppl_viking_crew', 'Ship crew (Viking)', ANC, 'Vikings', skin=2, hair=('short', 'brown'), beard=('full', 'brown'), top=('long', 'grey'),
  legs=('trousers', 'brown'), feet=('boots', 'leather'), wear=['belt:leather', 'scarf:brown'], hat='beanie:brown', hold='oar', idle='look',
  tags=['viking', 'sailor', 'ship'], packs=['ancient', 'fantasy'], notes='An oarsman from a longship.')
# Feudal Japan
P('ppl_samurai', 'Samurai (Japan)', ANC, 'Feudal Japan', skin=3, hair=('topknot', 'black'), beard=('moustache', 'black'), top=('long', 'navy'),
  legs=('trousers', 'navy'), feet=('sandals', 'black'), wear=['lamellar:crimson:black', 'obi:black'], hat='kabuto:black:gold',
  hold='katana', idle='look', tags=['samurai', 'japan', 'sword'], packs=['ancient'], notes='Laced red armour, a crested helmet and a sword.')
P('ppl_ashigaru', 'Ashigaru (Japan)', ANC, 'Feudal Japan', skin=3, hair=('short', 'black'), top=('long', 'navy'), legs=('trousers', 'navy'),
  feet=('sandals', 'straw'), wear=['lamellar:black:navy', 'banner:white:red'], hat='jingasa:black:gold', hold='yari', idle='look',
  tags=['japan', 'foot soldier', 'spear'], packs=['ancient'], notes='A foot soldier: lacquered hat, back banner and a long spear.')
P('ppl_daimyo', 'Daimyo (Japan)', ANC, 'Feudal Japan', body='older', skin=3, hair=('topknot', 'grey'), beard=('goatee', 'grey'), top=('long', 'purple'),
  legs=('trousers', 'charcoal'), feet=('sandals', 'black'), wear=['kamishimo:charcoal', 'obi:gold', 'sheath:black'], hold='fan:gold', idle='talk',
  tags=['japan', 'lord', 'noble'], packs=['ancient'], notes='A lord in winged formal dress with a fan.')
P('ppl_japan_monk', 'Monk (Japan)', ANC, 'Feudal Japan', skin=3, hair=('bald', None), top=('long', 'mustard'), legs=('trousers', 'mustard'),
  feet=('sandals', 'straw'), wear=['robe:mustard:brown', 'sash:brown:shoulder'], hat='kasa:straw', hold='ringstaff:darkwood', idle='look',
  tags=['japan', 'monk', 'pilgrim'], packs=['ancient'], notes='A straw hat and a ringed staff.')
P('ppl_japan_merchant', 'Merchant (Japan)', ANC, 'Feudal Japan', skin=3, hair=('short', 'black'), top=('long', 'brown'), legs=('trousers', 'brown'),
  feet=('sandals', 'straw'), wear=['robe:brown:tan:long', 'backbox:wood'], hat='headband:white', idle='look', tags=['japan', 'merchant', 'pedlar'],
  packs=['ancient'], notes='A pedlar with a wooden box of goods on his back.')
P('ppl_japan_villager', 'Villager (Japan)', ANC, 'Feudal Japan', body='woman', skin=3, hair=('bun', 'black'), top=('long', 'teal'), legs=('bare', None),
  feet=('sandals', 'straw'), wear=['dress:teal:long', 'obi:red'], hold='basket', idle='talk', tags=['japan', 'villager'], packs=['ancient'],
  notes='A teal robe with a red sash and a basket.')
# Pirates and navy
P('ppl_pirate', 'Pirate', ANC, 'Pirates and navy', skin=4, hair=('long', 'black'), beard=('full', 'black'), face=['eyepatch:black', 'earring:gold'],
  top=('long', 'white'), legs=('trousers', 'brown'), feet=('boots', 'black'), wear=['waistcoat:maroon', 'sash:red'], hat='bandana:red', hold='cutlass',
  idle='look', tags=['pirate', 'sailor', 'sword'], packs=['ancient', 'survival'], notes='An eyepatch, a red bandana and a cutlass.')
P('ppl_pirate_captain', 'Captain (pirate)', ANC, 'Pirates and navy', skin=2, hair=('long', 'darkbrown'), beard=('goatee', 'darkbrown'), top=('long', 'cream'),
  legs=('trousers', 'black'), feet=('boots', 'black'), wear=['coat:maroon:long:gold', 'sash:gold', 'belt:black:gold'], hat='tricorn:black:gold',
  hold='flintlock', idle='talk', tags=['pirate', 'captain'], packs=['ancient'], notes='A long red coat, three-cornered hat and a flintlock.')
P('ppl_deckhand', 'Deckhand (pirate)', ANC, 'Pirates and navy', body='young', skin=6, hair=('short', 'black'), top=('short', 'offwhite'), legs=('shorts', 'navy'),
  feet=('bare', None), wear=['sash:navy'], hat='headscarf:navy', hold='mop', idle='dig', tags=['pirate', 'deckhand', 'sailor'], packs=['ancient'],
  notes='Barefoot, swabbing the deck with a mop.')
P('ppl_privateer', 'Privateer (pirate)', ANC, 'Pirates and navy', body='woman', skin=3, hair=('long', 'auburn'), top=('long', 'white'),
  legs=('trousers', 'black'), feet=('boots', 'black'), wear=['coat:navy:knee:gold', 'belt:black:brass', 'sheath:black'], hat='feathercap:navy:white',
  hold='flintlock', idle='look', tags=['privateer', 'pirate', 'sailor'], packs=['ancient'], notes='A navy coat, a plumed hat and a pistol.')
P('ppl_naval_officer', 'Naval officer (pirate)', ANC, 'Pirates and navy', skin=1, hair=('short', 'white'), top=('long', 'white'), legs=('trousers', 'white'),
  feet=('boots', 'black'), wear=['coat:navy:knee:white', 'epaulettes:gold', 'belt:white:gold', 'sheath:black'], hat='bicorne:black:gold', off='scroll',
  idle='talk', tags=['navy', 'officer', 'ship'], packs=['ancient'], notes='A navy coat, gold epaulettes and a bicorne hat.')
# Other historical people
P('ppl_bronze_warrior', 'Bronze Age warrior', ANC, 'Bronze Age', skin=4, hair=('long', 'darkbrown'), beard=('beard', 'darkbrown'), top=('short', 'tan'),
  legs=('bare', None), feet=('sandals', 'leather'), wear=['cuirass:bronze', 'kilt:leather:short', 'greaves:bronze'], hat='horned:bronze', hold='leafsword',
  off='shield_ringed:bronze:bronze', idle='look', tags=['bronze age', 'warrior', 'sword'], packs=['ancient'],
  notes='A horned bronze helmet, a leaf-shaped sword and a ringed shield.')
P('ppl_tribal_warrior', 'Tribal warrior', ANC, 'Bronze Age', skin=7, hair=('short', 'black'), face=['paint:white'], top=('bare', None), legs=('bare', None),
  feet=('bare', None), wear=['loincloth:fur', 'bodypaint:white', 'necklace:bone', 'armbands:bone'], hold='spear', off='shield_oval:tan:brown',
  idle='look', tags=['tribal', 'warrior', 'spear'], packs=['ancient', 'prehistoric', 'survival'], notes='Painted, with a spear and a hide shield.')
P('ppl_ancient_hunter', 'Hunter (ancient)', ANC, 'Bronze Age', skin=5, hair=('long', 'black'), beard=('beard', 'black'), top=('bare', None), legs=('trousers', 'darkbrown'),
  feet=('boots', 'fur'), wear=['fur:fur', 'belt:leather', 'necklace:bone', 'bodypaint:red'], hold='spear', idle='look', tags=['hunter', 'ancient', 'spear'],
  packs=['ancient', 'prehistoric', 'survival'], notes='A fur-clad hunter with a stone-tipped spear and red body paint.')
P('ppl_swordsman', 'Swordsman', ANC, 'Medieval soldiers', skin=3, hair=('shoulder', 'black'), beard=('stubble', 'black'), top=('long', 'cream'),
  legs=('trousers', 'brown'), feet=('boots', 'leather'), wear=['gambeson:cream', 'belt:leather:iron'], hold='longsword', idle='look',
  tags=['swordsman', 'medieval', 'sword'], packs=['ancient', 'fantasy'], notes='A quilted coat and a longsword.')

P('ppl_spearman', 'Spearman', ANC, 'Bronze Age', skin=2, hair=('long', 'blonde'), beard=('moustache', 'blonde'), top=('long', 'green'),
  legs=('trousers', 'tweed'), feet=('boots', 'leather'), wear=['cloak:red:bronze:short', 'belt:leather:bronze', 'necklace:gold'], hold='spear',
  off='shield_oval:green:bronze', idle='look', tags=['spearman', 'warrior', 'iron age'], packs=['ancient', 'fantasy'],
  notes='A long-haired spearman: checked trousers, a red cloak, a gold neck ring, spear and oval shield.')
P('ppl_ancient_guard', 'Ancient guard', ANC, 'Bronze Age', skin=5, hair=('short', 'black'), beard=('full', 'black'), top=('long', 'maroon'),
  legs=('trousers', 'maroon'), feet=('shoes', 'tan'), wear=['scale:gold', 'kilt:maroon:long', 'belt:leather:gold', 'quiver:leather'], hat='turban:cream',
  hold='tallspear:wood:bronze', off='shield_oval:maroon:gold', idle='look', tags=['guard', 'ancient', 'palace'], packs=['ancient'],
  notes='A palace guard in gilded scale, with a tall spear and a quiver.')
# hostile twins: ancient enemy warriors
TWIN('ppl_legionary', 'ppl_legion_enemy', 'Legionary (hostile)', HOS, 'Ancient enemies', fight='shield_melee', body='heavy',
     wear=['segmentata:iron:leather', 'kilt:darkred:short', 'cloak:black:silver:short'], hat='galea:iron:black', off='shield_scutum:black:silver', tags=['roman', 'legion', 'enemy'],
     notes='A hostile legionary: dark iron bands, a black shield and a short sword.')
TWIN('ppl_samurai', 'ppl_ronin', 'Ronin (hostile samurai)', HOS, 'Ancient enemies', fight='melee', hat='kasa:straw', beard=('stubble', 'black'),
     wear=['lamellar:black:grey', 'obi:grey'], top=('long', 'charcoal'), legs=('trousers', 'charcoal'), tags=['japan', 'ronin', 'sword', 'enemy'],
     notes='A masterless swordsman under a straw hat.')
TWIN('ppl_bronze_warrior', 'ppl_bronze_raider', 'Bronze Age raider (hostile)', HOS, 'Ancient enemies', fight='shield_melee', face=['paint:black'],
     body='big', hair=('long', 'black'), beard=('full', 'black'), top=('bare', None), wear=['fur:darkfur', 'kilt:leather:short', 'bracers:leather', 'belt:leather:bronze'],
     hat='horned:iron', hold='axe:bronze:wood', off='shield_round:wood:bronze', tags=['bronze age', 'raider', 'enemy'],
     notes='A hostile raider in furs and a horned iron helmet, with a bronze axe and a round shield.')

# ======== Medieval and fantasy (people-fantasy)
P('ppl_villager', 'Medieval villager', FAN, 'Medieval', skin=3, hair=('short', 'brown'), beard=('stubble', 'brown'), top=('long', 'tan'),
  legs=('trousers', 'brown'), feet=('boots', 'leather'), wear=['kilt:brown:short', 'belt:leather'], hat='cowl:green', hold='basket', idle='look',
  tags=['villager', 'peasant', 'medieval'], packs=['fantasy', 'ancient'], notes='A tunic, a hood round the shoulders and a basket.')
P('ppl_villager_woman', 'Medieval villager (woman)', FAN, 'Medieval', body='woman', skin=2, hair=('braid', 'lightbrown'), top=('long', 'sage'),
  legs=('bare', None), feet=('shoes', 'brown'), wear=['dress:sage:long', 'apron:cream'], hat='headscarf:cream', hold='bucket:wood', idle='talk',
  tags=['villager', 'peasant', 'medieval'], packs=['fantasy', 'ancient'], notes='A long dress, apron and a wooden bucket.')
P('ppl_knight', 'Knight', FAN, 'Medieval', skin=2, hair=('short', 'brown'), top=('long', 'steel'), legs=('trousers', 'steel'), feet=('boots', 'steel'),
  gloves='steel', wear=['plate:steel', 'tabard:royal:gold'], hat='greathelm:steel', hold='sword', off='shield_heater:white:royal', idle='look',
  tags=['knight', 'armour', 'medieval'], packs=['fantasy'], notes='Plate armour, a blue tabard, sword and a white shield.')
P('ppl_guard', 'Guard', FAN, 'Medieval', skin=3, hair=('short', 'darkbrown'), beard=('beard', 'darkbrown'), top=('long', 'red'), legs=('trousers', 'brown'),
  feet=('boots', 'leather'), gloves='leather', wear=['mail:iron:knee', 'tabard:red:yellow', 'belt:leather'], hat='kettle:iron', hold='halberd', idle='look',
  tags=['guard', 'medieval', 'halberd'], packs=['fantasy'], notes='Mail, a livery tabard, a kettle hat and a halberd.')
P('ppl_archer', 'Archer', FAN, 'Medieval', body='woman', skin=2, hair=('braid', 'auburn'), top=('long', 'forest'), legs=('trousers', 'brown'),
  feet=('boots', 'leather'), wear=['jerkin:leather', 'belt:darkbrown', 'quiver'], off='bow', idle='look', tags=['archer', 'bow', 'medieval'],
  packs=['fantasy'], notes='A longbow archer in green and leather.')
P('ppl_blacksmith', 'Blacksmith', FAN, 'Medieval', body='big', skin=5, hair=('bald', None), beard=('full', 'black'), top=('tank', 'grey'),
  legs=('trousers', 'brown'), feet=('boots', 'black'), gloves='leather', wear=['apron:leather:knee', 'bracers:leather'], hold='hammer:iron:wood',
  idle='work', tags=['blacksmith', 'smith', 'craft'], packs=['fantasy', 'ancient'], notes='A leather apron and a hammer.')
P('ppl_innkeeper', 'Innkeeper', FAN, 'Medieval', body='heavy_woman', skin=2, hair=('bun', 'ginger'), top=('long', 'cream'), legs=('bare', None),
  feet=('shoes', 'brown'), wear=['dress:maroon:long', 'apron:white'], hold='tankard', idle='talk', tags=['innkeeper', 'tavern'], packs=['fantasy'],
  notes='An apron and a tankard of ale.')
P('ppl_monk', 'Monk', FAN, 'Medieval', body='older', skin=2, hair=('tonsure', 'grey'), top=('long', 'brown'), legs=('trousers', 'brown'),
  feet=('sandals', 'leather'), wear=['robe:brown', 'sash:tan'], hat='cowl:brown', idle='pray', tags=['monk', 'religious'], packs=['fantasy'],
  notes='A robed monk at prayer.')
P('ppl_priest', 'Priest', FAN, 'Medieval', body='older', skin=4, hair=('short', 'grey'), top=('long', 'white'), legs=('trousers', 'white'),
  feet=('shoes', 'black'), wear=['robe:white:gold', 'sash:gold:shoulder'], hat='skullcap:white', off='holybook', idle='read', tags=['priest', 'religious'],
  packs=['fantasy', 'horror'], notes='White and gold robes and a holy book.')
P('ppl_noble', 'Noble', FAN, 'Medieval', skin=1, hair=('short', 'black'), beard=('moustache', 'black'), top=('long', 'violet'), legs=('tights', 'white'),
  feet=('boots', 'black'), wear=['waistcoat:violet:gold', 'cloak:violet:gold:short', 'sheath:black'], hat='beret:violet:gold', idle='talk',
  tags=['noble', 'lord', 'medieval'], packs=['fantasy'], notes='Violet finery, a short cloak and a sword at the hip.')
P('ppl_king', 'King', FAN, 'Royalty', body='older', skin=2, hair=('short', 'grey'), beard=('full', 'grey'), top=('long', 'royal'), legs=('trousers', 'royal'),
  feet=('boots', 'black'), wear=['robe:royal:gold:long', 'cape:red:whitefur', 'belt:gold'], hat='crown:gold:red', hold='sceptre', idle='talk',
  tags=['king', 'royal', 'ruler'], packs=['fantasy'], notes='A crown, an ermine-collared cape and a sceptre.')
P('ppl_queen', 'Queen', FAN, 'Royalty', body='woman', skin=4, hair=('long', 'black'), top=('long', 'purple'), legs=('bare', None), feet=('shoes', 'gold'),
  wear=['dress:purple:long:gold', 'cape:purple:whitefur', 'necklace:gold'], hat='crown:gold:blue', idle='talk', tags=['queen', 'royal', 'ruler'],
  packs=['fantasy'], notes='A purple gown, an ermine cape and a crown.')
P('ppl_prince', 'Prince', FAN, 'Royalty', body='young', skin=3, hair=('short', 'blonde'), top=('long', 'royal'), legs=('tights', 'white'), feet=('boots', 'saddle'),
  wear=['tabard:royal:gold', 'cloak:red:gold:short', 'belt:saddle:gold', 'sheath:saddle'], hat='circlet:gold:blue', idle='look',
  tags=['prince', 'royal'], packs=['fantasy'], notes='A gold circlet, a blue tabard and a red cloak.')
P('ppl_princess', 'Princess', FAN, 'Royalty', body='young_woman', skin=6, hair=('curly', 'black'), top=('long', 'pink'), legs=('bare', None),
  feet=('shoes', 'white'), wear=['dress:pink:long:white'], hat='tiara:silver:pink', idle='talk', tags=['princess', 'royal'], packs=['fantasy'],
  notes='A pink gown and a silver tiara.')
P('ppl_scribe', 'Scribe', FAN, 'Medieval', body='slight', skin=2, hair=('short', 'brown'), face=['glasses'], top=('long', 'grey'), legs=('trousers', 'grey'),
  wear=['robe:grey'], hold='quill', off='book:maroon', idle='read', tags=['scribe', 'scholar', 'writer'], packs=['fantasy'],
  notes='A grey robe, a quill and a book.')
P('ppl_wizard', 'Wizard', FAN, 'Magic', body='older', skin=1, hair=('long', 'white'), beard=('long', 'white'), top=('long', 'blue'),
  legs=('trousers', 'blue'), feet=('shoes', 'darkbrown'), wear=['robe:blue', 'belt:gold'], hat='wizard:blue', hold='staff:wood', idle='talk',
  tags=['wizard', 'mage', 'magic'], packs=['fantasy'], notes='Long beard, pointed hat and a staff.')
P('ppl_witch', 'Witch', FAN, 'Magic', body='older_woman', skin=2, hair=('long', 'black'), face=['nose_big'], top=('long', 'black'), legs=('bare', None),
  feet=('boots', 'black'), wear=['dress:black:long', 'shawl:purple'], hat='witch:black:purple', hold='broomstick', idle='talk',
  tags=['witch', 'magic', 'broom'], packs=['fantasy', 'horror'], notes='A pointed hat, a purple shawl and a broomstick.')
P('ppl_druid', 'Druid', FAN, 'Magic', skin=5, hair=('long', 'brown'), beard=('long', 'brown'), top=('long', 'forest'), legs=('trousers', 'forest'),
  feet=('sandals', 'leather'), wear=['robe:forest:brown', 'cloak:moss:bronze'], hat='antlers:brown:green', hold='antlerstaff', idle='look',
  tags=['druid', 'nature', 'magic'], packs=['fantasy'], notes='A leaf crown with antlers and an antler staff.')
P('ppl_ranger', 'Ranger', FAN, 'Medieval', skin=2, hair=('short', 'brown'), beard=('stubble', 'brown'), top=('long', 'moss'), legs=('trousers', 'brown'),
  feet=('boots', 'leather'), wear=['jerkin:leather', 'cloak:forest:bronze:short', 'quiver:leather', 'belt:leather'], hat='hood:forest', hold='sword',
  off='bow', idle='look', tags=['ranger', 'bow', 'woods'], packs=['fantasy'], notes='A hooded woodsman with a bow and a sword.')
P('ppl_bard', 'Bard', FAN, 'Medieval', skin=3, hair=('shoulder', 'blonde'), beard=('goatee', 'blonde'), top=('long', 'red'),
  legs=('tights', 'mustard'), feet=('boots', 'saddle'), wear=['waistcoat:mustard:gold', 'belt:saddle:brass', 'cloak:royal:gold:short'],
  hat='feathercap:red:white', hold='lute', idle='play', tags=['bard', 'music'], packs=['fantasy'], notes='Plays the lute.')
P('ppl_rogue', 'Rogue', FAN, 'Medieval', body='woman', skin=3, hair=('short', 'black'), face=['bandana_mask:maroon'], top=('long', 'grey'),
  legs=('trousers', 'charcoal'), feet=('boots', 'black'), wear=['jerkin:black', 'belt:leather:silver', 'beltpouch:leather'], hat='cowl:maroon', hold='dagger',
  off='dagger', idle='look', tags=['rogue', 'thief', 'daggers'], packs=['fantasy'], notes='Masked, in black leather, with two daggers.')
P('ppl_paladin', 'Paladin', FAN, 'Medieval', skin=6, hair=('short', 'black'), beard=('beard', 'black'), top=('long', 'silver'), legs=('trousers', 'silver'),
  feet=('boots', 'silver'), gloves='silver', wear=['plate:silver', 'tabard:white:gold', 'cape:white:gold'], hold='warhammer:silver:gold',
  off='shield_heater:gold:white', idle='look', tags=['paladin', 'holy', 'knight'], packs=['fantasy'], notes='Silver plate, a white cape, hammer and gold shield.')
P('ppl_cultist', 'Cultist', FAN, 'Magic', skin=1, top=('long', 'navy'), legs=('trousers', 'black'), feet=('shoes', 'black'), wear=['robe:navy:silver'],
  hat='hood:navy:dark', hold='candle', idle='pray', tags=['cultist', 'cult', 'robed'], packs=['horror', 'fantasy'], notes='A hooded figure in a deep blue robe, with a candle.')
P('ppl_fantasy_traveler', 'Fantasy traveler', FAN, 'Travellers', skin=4, hair=('short', 'darkbrown'), beard=('beard', 'darkbrown'), top=('long', 'green'),
  legs=('trousers', 'brown'), feet=('boots', 'leather'), wear=['cloak:brown:bronze:long', 'backpack:brown:tan:big', 'belt:leather'], hat='cowl:brown',
  hold='staff:wood', idle='look', tags=['traveller', 'wanderer'], packs=['fantasy'], notes='A long cloak, a bedroll pack and a walking staff.')
P('ppl_dwarf', 'Dwarf', FAN, 'Fantasy folk', body='dwarf', skin=2, hair=('braid', 'ginger'), beard=('long', 'ginger'), top=('long', 'maroon'),
  legs=('trousers', 'brown'), feet=('boots', 'iron'), gloves='leather', wear=['mail:iron:short', 'belt:leather:gold'], hat='nasal:steel:gold', hold='axe:steel:wood',
  off='shield_round:wood:iron', idle='look', tags=['dwarf', 'axe'], packs=['fantasy'], notes='Short and broad, a long braided beard, an axe and a round shield.')
P('ppl_elf', 'Elf', FAN, 'Fantasy folk', body='elf', skin=2, hair=('long', 'platinum'), face=['ears_pointed'], top=('long', 'sage'), legs=('trousers', 'sage'),
  feet=('boots', 'saddle'), wear=['robe:sage:silver:long', 'cloak:forest:silver'], hat='circlet:silver:green', hold='glaive:wood:silver', idle='look',
  tags=['elf', 'fantasy'], packs=['fantasy'], notes='Tall and slender, pointed ears, a silver circlet and a glaive.')
P('ppl_royal_guard', 'Royal guard', FAN, 'Royalty', skin=5, top=('long', 'royal'), legs=('trousers', 'royal'), feet=('boots', 'silver'),
  gloves='silver', wear=['cuirass:silver:gold', 'tabard:royal:gold', 'greaves:silver', 'shoulderpads:silver'], hat='sallet:silver:royal', hold='tallspear',
  off='shield_tower:gold:royal', idle='look', tags=['guard', 'royal', 'spear'], packs=['fantasy'], notes='A plumed helmet, silver armour and a tall shield.')
P('ppl_adventurer', 'Adventurer', FAN, 'Travellers', body='woman', skin=6, hair=('ponytail', 'black'), top=('long', 'cream'), legs=('trousers', 'brown'),
  feet=('boots', 'saddle'), wear=['jerkin:saddle', 'satchel:leather', 'belt:saddle:brass', 'scarf:red'], hold='sword', off='torch', idle='look',
  tags=['adventurer', 'explorer', 'sword'], packs=['fantasy'], notes='A sword in one hand and a torch in the other.')
P('ppl_wandering_merchant', 'Wandering merchant', FAN, 'Travellers', body='older', skin=3, hair=('short', 'grey'), beard=('beard', 'grey'), top=('long', 'mustard'),
  legs=('trousers', 'brown'), feet=('boots', 'leather'), wear=['poncho:mustard:red', 'backbox:wood', 'belt:leather'], hat='straw:straw:red',
  hold='lantern_pole', idle='talk', tags=['merchant', 'trader', 'wanderer'], packs=['fantasy'], notes='A pack of drawers on his back and a lantern on a pole.')
P('ppl_spirit', 'Spirit', FAN, 'Spirits', body='young_woman', skin=1, hair=('long', 'white'), face=['glow_white'], top=('long', 'white'), legs=('bare', None),
  feet=('bare', None), wear=['dress:white:long'], glow=(0.4, 1.0, 0.55), blood='none', idle='hover', voice=('spirit', 1.0), tags=['spirit', 'forest', 'glowing'],
  packs=['fantasy'], notes='A glowing green forest spirit.')
P('ppl_ghost', 'Ghost', FAN, 'Spirits', skin=1, hair=('long', 'white'), face=['black_eyes'], top=('long', 'white'), legs=('bare', None),
  wear=['dress:white:long', 'shawl:white'], glow=(0.45, 0.75, 1.0), blood='none', idle='hover', tags=['ghost', 'spirit'],
  packs=['horror', 'fantasy'], notes='A pale glowing woman in a long gown.')
P('ppl_ancient_guardian', 'Ancient guardian', FAN, 'Fantasy folk', body='giant', skin=4, head='none', top=('long', 'bronze'), legs=('trousers', 'bronze'),
  feet=('boots', 'bronze'), gloves='bronze', wear=['plate:bronze', 'tabard:teal:gold'], hat='fullhelm:bronze:cyan:eyes', hold='tallspear:bronze:bronze',
  off='shield_tower:teal:gold', idle='look', voice=('golem', 1.0), tags=['guardian', 'ancient', 'armour'], packs=['fantasy', 'ancient'],
  notes='A towering bronze-armoured sentinel with glowing eyes.')
P('ppl_mage', 'Mage', FAN, 'Magic', body='woman', skin=5, hair=('long', 'white'), top=('long', 'violet'), legs=('trousers', 'violet'), feet=('shoes', 'gold'),
  wear=['robe:violet:gold'], hat='circlet:gold:violet', hold='orbstaff:darkwood:violet', idle='talk', tags=['mage', 'sorceress', 'magic'],
  packs=['fantasy'], notes='Violet robes and a staff with a glowing orb.')
P('ppl_cleric', 'Cleric', FAN, 'Magic', skin=2, hair=('short', 'lightbrown'), top=('long', 'white'), legs=('trousers', 'grey'), feet=('boots', 'leather'),
  wear=['mail:steel:knee', 'tabard:white:gold'], hat='skullcap:white', hold='mace', off='holybook', idle='read', tags=['cleric', 'healer', 'holy'],
  packs=['fantasy'], notes='Mail under a white tabard, a mace and a holy book.')
P('ppl_barbarian', 'Barbarian', FAN, 'Fantasy folk', body='big', skin=3, hair=('long', 'black'), beard=('beard', 'black'), top=('bare', None),
  legs=('trousers', 'leather'), feet=('boots', 'fur'), wear=['fur:fur', 'belt:leather:iron', 'bracers:leather', 'necklace:bone'], hold='greataxe',
  idle='look', tags=['barbarian', 'warrior', 'axe'], packs=['fantasy'], notes='Bare-chested in furs, with a great axe.')
P('ppl_gnome', 'Gnome', FAN, 'Fantasy folk', body='gnome', skin=2, hair=('short', 'white'), beard=('long', 'white'), face=['nose_big'], top=('long', 'blue'),
  legs=('trousers', 'brown'), feet=('boots', 'darkbrown'), wear=['belt:leather:brass'], hat='wizard:red', hold='lantern', idle='look',
  tags=['gnome', 'small', 'fantasy'], packs=['fantasy'], notes='A tiny bearded gnome in a red pointed hat.')

# ======== Science fiction (people-scifi)
P('ppl_astronaut', 'Astronaut', SCI, 'Space crew', skin=4, hair=('short', 'black'), top=('long', 'white'), legs=('trousers', 'white'),
  feet=('boots', 'lightgrey'), gloves='lightgrey', wear=['spacesuit:white:orange', 'lifepack:white:orange'], hat='space:white:gold',
  idle='look', tags=['astronaut', 'space'], packs=['scifi'], notes='A pressure suit, gold visor and life-support pack.')
P('ppl_orbital_marine', 'Orbital marine', SCI, 'Space crew', body='big', skin=3, top=('long', 'slate'), legs=('trousers', 'slate'), feet=('boots', 'slate'),
  gloves='slate', wear=['power:slate:orange'], hat='fullhelm:slate:orange:visor', hold='energy', idle='scan', tags=['marine', 'power armour', 'space'],
  packs=['scifi'], notes='Powered armour with orange markings and an energy rifle.')
P('ppl_space_explorer', 'Space explorer', SCI, 'Space crew', body='woman', skin=6, hair=('short', 'black'), top=('long', 'sand'), legs=('trousers', 'sand'),
  feet=('boots', 'charcoal'), gloves='charcoal', wear=['harness:charcoal', 'backpack:charcoal:orange', 'holster:charcoal'], face=['headset:black'],
  hold='flashlight', idle='look', tags=['explorer', 'space', 'crew'], packs=['scifi'], notes='A light expedition suit and a lamp.')
P('ppl_space_scientist', 'Space scientist', SCI, 'Space crew', skin=1, hair=('slick', 'auburn'), face=['glasses'], top=('long', 'labwhite'),
  legs=('trousers', 'labwhite'), feet=('shoes', 'grey'), wear=['stripes:skyblue', 'lanyard:skyblue'], off='tablet', idle='read',
  tags=['scientist', 'space', 'crew'], packs=['scifi'], notes='A white station jumpsuit and a tablet.')
P('ppl_space_engineer', 'Space engineer', SCI, 'Space crew', body='heavy', skin=5, hair=('buzz', 'black'), beard=('stubble', 'black'), top=('long', 'orange'),
  legs=('trousers', 'orange'), feet=('boots', 'charcoal'), gloves='charcoal', wear=['toolbelt:charcoal', 'kneepads:charcoal', 'stripes:lightgrey'],
  face=['goggles:charcoal:smoke:up'], hold='wrench:steel', idle='work', tags=['engineer', 'space', 'crew'], packs=['scifi'],
  notes='An orange jumpsuit and a heavy wrench.')
P('ppl_humanoid_robot', 'Humanoid robot', SCI, 'Synthetics', body='robot', head='robot', robot=['steel', 'gunmetal', (0.25, 0.85, 1.0)], top=('long', 'steel'),
  legs=('trousers', 'steel'), feet=('boots', 'gunmetal'), gloves='gunmetal', wear=['robotbody:steel:gunmetal:yellow'], idle='hover', blood='oil',
  tags=['robot', 'machine'], packs=['scifi'], notes='A boxy steel robot with a glowing eye band.')
P('ppl_robot_guide', 'Robot guide', SCI, 'Synthetics', body='robot', head='screen', robot=['white', (0.2, 0.85, 1.0)], top=('long', 'white'),
  legs=('trousers', 'lightgrey'), feet=('boots', 'darkgrey'), gloves='darkgrey', wear=['robotbody:white:darkgrey:skyblue'],
  idle='talk', blood='oil', tags=['robot', 'guide', 'friendly'], packs=['scifi'], notes='A service robot with a smiling screen face.')
P('ppl_cyborg', 'Cyborg', SCI, 'Synthetics', skin=2, hair=('buzz', 'black'), face=['implant:red'], top=('long', 'charcoal'), legs=('trousers', 'black'),
  feet=('boots', 'black'), wear=['jacket:black:red', 'cyberarm:chrome:red', 'belt:black'], idle='look', tags=['cyborg', 'cybernetic'], packs=['scifi'],
  notes='A metal arm and a glowing red eye.')
P('ppl_alien_humanoid', 'Alien humanoid', SCI, 'Aliens', body='slight', skin=(0.36, 0.46, 0.4), head='alien', top=('long', 'purple'), legs=('trousers', 'purple'),
  feet=('boots', 'slate'), gloves=None, wear=['robe:purple:silver:long', 'collar:silver:teal'], idle='talk', blood='ichor', tags=['alien', 'visitor'],
  packs=['scifi'], notes='A grey-green alien with a tall domed head and big dark eyes, in a purple robe.')
P('ppl_android', 'Android', SCI, 'Synthetics', body='woman', head='android', robot=['white', (0.3, 0.75, 1.0)], hair=('bob', 'lightgrey'),
  top=('long', 'navy'), legs=('trousers', 'navy'), feet=('shoes', 'white'), gloves='white', wear=['suit:navy:skyblue', 'panels:skyblue'], idle='talk',
  blood='oil', tags=['android', 'synthetic', 'friendly'], packs=['scifi'], notes='A white synthetic face, a moulded bob and a navy uniform.')
P('ppl_synthetic_human', 'Synthetic human', SCI, 'Synthetics', skin=1, hair=('slick', 'platinum'), face=['glow_blue'], top=('long', 'white'),
  legs=('trousers', 'white'), feet=('shoes', 'white'), wear=['suit:white:skyblue', 'lanyard:skyblue'], off='tablet', idle='read', blood='oil',
  tags=['synthetic', 'android', 'staff'], packs=['scifi', 'horror'], notes='Nearly human: pale, glowing blue eyes and a white uniform.')
P('ppl_hologram', 'AI hologram', SCI, 'Synthetics', body='woman', skin=1, hair=('bun', 'white'), top=('long', 'white'), legs=('trousers', 'white'),
  wear=['suit:white'], glow=(0.25, 0.9, 1.0), blood='none', idle='hover', voice=('android', 1.3), tags=['hologram', 'ai', 'projection'],
  packs=['scifi'], notes='A glowing cyan projection of a person.')
P('ppl_digital_avatar', 'Digital avatar', SCI, 'Synthetics', head='cube', robot=[(0.9, 0.25, 0.8), (1.0, 1.0, 1.0)], top=('long', 'black'),
  legs=('trousers', 'black'), feet=('shoes', 'black'), gloves='magenta', wear=['stripes:magenta'], idle='talk', blood='none', tags=['avatar', 'digital', 'virtual'],
  packs=['scifi'], notes='A figure from a computer world with a glowing block for a head.')
P('ppl_apparition', 'Ghostly apparition', SCI, 'Supernatural', body='older', skin=1, hair=('balding', 'white'), beard=('full', 'white'), face=['pale_eyes'],
  top=('long', 'white'), legs=('trousers', 'grey'), wear=['suit:grey', 'bowtie:black'], glow=(0.55, 1.0, 0.85), blood='none', idle='hover',
  tags=['ghost', 'apparition', 'spirit'], packs=['horror', 'scifi'], notes='The glowing ghost of an old gentleman in a suit.')
P('ppl_future_security', 'Futuristic security force', SCI, 'Space crew', skin=3, top=('long', 'white'), legs=('trousers', 'white'), feet=('boots', 'darkgrey'),
  gloves='darkgrey', wear=['riot:white:darkgrey', 'belt:darkgrey'], hat='fullhelm:white:cyan:visor', hold='energy', idle='scan',
  tags=['security', 'future', 'trooper'], packs=['scifi'], notes='White armour, a cyan visor and an energy rifle.')

# --------------------------------------------------------------------- selection

def select(which):
    """Ids for a comma-separated list of ids, pack names, family names or 'all'."""
    if not which or which == 'all':
        return list(PEOPLE)
    out = []
    for w in which.split(','):
        w = w.strip()
        if w in PEOPLE:
            out.append(w)
        else:
            hits = [pid for pid, s in PEOPLE.items() if s['pack'] == w or s['family'] == w]
            if not hits:
                raise KeyError(f'nothing called {w}')
            out += hits
    seen = set()
    return [p for p in out if not (p in seen or seen.add(p))]


# --------------------------------------------------------------------- catalog claims
# CLAIMS: catalog entries (docs/catalog/catalog.json) and the people that fulfil them. A claim is
# written to docs/catalog/claims/people.json only once its people are rendered, sheeted and
# looked at (CHECKED: the review pass each was last checked on).
CLAIMS = []
BLOCKED = []
CHECKED = {}

# ---- catalog claims
EN, NPC = 'Enemies and monsters', 'Characters and NPCs'
HM = 'Human and military enemies'


def C(name, cat, sub, ids, notes=''):
    CLAIMS.append(dict(name=name, cat=cat, sub=sub, ids=list(ids), **({'notes': notes} if notes else {})))


def B(name, cat, sub, why):
    BLOCKED.append(dict(name=name, cat=cat, sub=sub, why=why))


for _n, _ids, _notes in (
        ('Hostile soldier', ['enemy:soldier', 'ppl_rifleman'], ''),
        ('Rifleman', ['ppl_rifleman'], ''),
        ('Shotgun soldier', ['ppl_shotgunner'], ''),
        ('Heavy gunner', ['enemy:gunner', 'ppl_heavy_armored'], ''),
        ('Sniper', ['ppl_sniper'], ''),
        ('Machine gunner', ['ppl_machine_gunner'], ''),
        ('Grenadier', ['ppl_grenadier'], 'Grenades fly as the game\'s rocket missile (the only explosive missile creatures have).'),
        ('Rocket soldier', ['ppl_rocket_soldier'], ''),
        ('Shield soldier', ['ppl_shield_soldier'], ''),
        ('Riot officer', ['ppl_riot_officer'], ''),
        ('Special-forces operator', ['ppl_operator'], ''),
        ('Armored trooper', ['ppl_armored_trooper'], ''),
        ('Security guard', ['ppl_guard_hostile'], ''),
        ('Mercenary', ['ppl_mercenary'], ''),
        ('Private military contractor', ['ppl_pmc'], ''),
        ('Rogue marine', ['ppl_rogue_marine'], ''),
        ('Enemy commander', ['ppl_enemy_commander'], ''),
        ('Elite soldier', ['ppl_elite_soldier'], ''),
        ('Stealth operative', ['ppl_stealth_op'], ''),
        ('Combat engineer', ['ppl_combat_engineer'], ''),
        ('Drone operator', ['ppl_drone_operator'], 'Carries the drone tablet; no drone of its own (see monsters-robots robot_attack_drone).'),
        ('Enemy medic', ['ppl_enemy_medic'], 'Fights with a submachine gun; creatures cannot heal each other.'),
        ('Dog handler', ['ppl_dog_handler'], 'Holds a leash; place a dog creature (wildlife packs) beside it.'),
        ('Turret operator', ['ppl_turret_operator'], ''),
        ('Enemy scout', ['ppl_scout'], ''),
        ('Heavy armored soldier', ['ppl_heavy_armored'], ''),
        ('Tactical breacher', ['ppl_breacher'], ''),
        ('Hostile scientist', ['ppl_mad_scientist'], ''),
        ('Hostile cultist', ['ppl_cultist_hostile'], ''),
        ('Rogue android', ['ppl_rogue_android'], ''),
        ('Military officer', ['ppl_enemy_officer'], ''),
        ('Hostile police officer', ['ppl_police_hostile'], ''),
        ('Prison guard', ['ppl_prison_guard_hostile'], ''),
        ('Corporate security operative', ['ppl_corp_security'], ''),
        ('Gang member', ['ppl_gang_member'], ''),
        ('Bandit', ['ppl_bandit'], ''),
        ('Raider', ['ppl_raider'], ''),
        ('Bounty hunter', ['ppl_bounty_hunter'], ''),
        ('Patrol guard', ['ppl_patrol_guard'], ''),
        ('Criminal', ['ppl_criminal'], ''),
        ('Hostile survivor', ['ppl_hostile_survivor'], ''),
        ('Corrupted security personnel', ['ppl_corrupted_guard'], ''),
        ('Ancient enemy warrior', ['ppl_ancient_warrior', 'ppl_legion_enemy', 'ppl_ronin', 'ppl_bronze_raider', 'ppl_berserker', 'ppl_tomb_guardian'], ''),
        ('Fantasy enemy faction', ['ppl_dark_knight', 'ppl_dark_archer', 'ppl_dark_mage', 'ppl_dark_halberdier'], 'The dark legion.')):
    C(_n, EN, HM, _ids, _notes)

NPC_CLAIMS = {
    'Civilians, contacts and companions': [
        ('Civilian', ['ppl_civilian']), ('Survivor', ['ppl_survivor']), ('Refugee', ['ppl_refugee']), ('Hostage', ['ppl_hostage']),
        ('Captive', ['ppl_captive']), ('Prisoner', ['ppl_prisoner']), ('Shopkeeper', ['ppl_shopkeeper']), ('Merchant', ['ppl_merchant']),
        ('Informant', ['ppl_informant']), ('Mission contact', ['ppl_contact']), ('Quest giver', ['ppl_quest_giver']), ('Companion', ['ppl_companion']),
        ('Friendly soldier', ['ppl_soldier', 'ppl_infantry']), ('Friendly guard', ['ppl_security_guard', 'ppl_military_guard']),
        ('Friendly robot', ['ppl_robot_guide', 'ppl_humanoid_robot']), ('Friendly android', ['ppl_android'])],
    'Science, medical and workplace': [
        ('Scientist', ['ppl_scientist']), ('Researcher', ['ppl_researcher']), ('Lab assistant', ['ppl_lab_assistant']), ('Doctor', ['ppl_doctor']),
        ('Surgeon', ['ppl_surgeon']), ('Nurse', ['ppl_nurse']), ('Paramedic', ['ppl_paramedic']), ('Patient', ['ppl_patient']),
        ('Security guard', ['ppl_security_guard']), ('Technician', ['ppl_technician']), ('Engineer', ['ppl_engineer']), ('Mechanic', ['ppl_mechanic']),
        ('Janitor', ['ppl_janitor']), ('Maintenance worker', ['ppl_maintenance']), ('Office worker', ['ppl_office_woman']),
        ('Receptionist', ['ppl_receptionist']), ('Administrator', ['ppl_administrator']), ('Executive', ['ppl_executive'])],
    'Military and law enforcement': [
        ('Soldier', ['ppl_soldier']), ('Marine', ['ppl_marine']), ('Officer', ['ppl_officer']), ('Commander', ['ppl_commander']), ('Pilot', ['ppl_pilot']),
        ('Radio operator', ['ppl_radio_operator']), ('Sniper', ['ppl_sniper_npc']), ('Medic', ['ppl_medic']),
        ('Special-forces operator', ['ppl_special_forces']), ('Mercenary', ['ppl_mercenary_npc']), ('Bounty hunter', ['ppl_bounty_hunter_npc']),
        ('Police officer', ['ppl_police']), ('Firefighter', ['ppl_firefighter']), ('Prison guard', ['ppl_prison_guard_npc']),
        ('Detective', ['ppl_detective']), ('SWAT officer', ['ppl_swat']), ('Infantry', ['ppl_infantry', 'ppl_soldier']),
        ('Special operations personnel', ['ppl_special_forces']), ('Military guard', ['ppl_military_guard']), ('SWAT-style personnel', ['ppl_swat']),
        ('Riot police', ['ppl_riot_police']), ('Private military contractor', ['ppl_pmc_npc']), ('Resistance fighter', ['ppl_resistance'])],
    'Working, frontier and outlaw': [
        ('Farmer', ['ppl_farmer']), ('Hunter', ['ppl_hunter']), ('Explorer', ['ppl_explorer']), ('Archaeologist', ['ppl_archaeologist']),
        ('Historian', ['ppl_historian']), ('Sailor', ['ppl_sailor']), ('Miner', ['ppl_miner']), ('Construction worker', ['ppl_construction']),
        ('Driver', ['ppl_driver']), ('Trader', ['ppl_merchant', 'ppl_wandering_merchant']), ('Traveler', ['ppl_traveler']),
        ('Bandit', ['ppl_bandit']), ('Raider', ['ppl_raider']), ('Outlaw', ['ppl_outlaw'])],
    'Medieval and fantasy': [
        ('Medieval villager', ['ppl_villager', 'ppl_villager_woman']), ('Knight', ['ppl_knight']), ('Guard', ['ppl_guard']), ('Archer', ['ppl_archer']),
        ('Blacksmith', ['ppl_blacksmith']), ('Innkeeper', ['ppl_innkeeper']), ('Monk', ['ppl_monk']), ('Priest', ['ppl_priest']), ('Noble', ['ppl_noble']),
        ('King', ['ppl_king']), ('Queen', ['ppl_queen']), ('Prince', ['ppl_prince']), ('Princess', ['ppl_princess']), ('Scribe', ['ppl_scribe']),
        ('Wizard', ['ppl_wizard']), ('Witch', ['ppl_witch']), ('Druid', ['ppl_druid']), ('Ranger', ['ppl_ranger']), ('Bard', ['ppl_bard']),
        ('Rogue', ['ppl_rogue']), ('Paladin', ['ppl_paladin']), ('Cultist', ['ppl_cultist'])],
    'Ancient Egypt': [
        ('Pharaoh (Egypt)', ['ppl_pharaoh']), ('Priest (Egypt)', ['ppl_egypt_priest']), ('Scribe (Egypt)', ['ppl_egypt_scribe']),
        ('Soldier (Egypt)', ['ppl_egypt_soldier']), ('Artisan (Egypt)', ['ppl_egypt_artisan']), ('Farmer (Egypt)', ['ppl_egypt_farmer']),
        ('Trader (Egypt)', ['ppl_egypt_trader']), ('Royal attendant (Egypt)', ['ppl_egypt_attendant']), ('Tomb guardian (Egypt)', ['ppl_tomb_guardian']),
        ('Chariot driver (Egypt)', ['ppl_chariot_driver'])],
    'Mesopotamia': [
        ('Ruler (Mesopotamia)', ['ppl_meso_ruler']), ('Priest (Mesopotamia)', ['ppl_meso_priest']), ('Scribe (Mesopotamia)', ['ppl_meso_scribe']),
        ('Soldier (Mesopotamia)', ['ppl_meso_soldier']), ('Merchant (Mesopotamia)', ['ppl_meso_merchant']),
        ('Craftsperson (Mesopotamia)', ['ppl_meso_craftsperson']), ('Farmer (Mesopotamia)', ['ppl_meso_farmer']),
        ('Palace guard (Mesopotamia)', ['ppl_meso_palace_guard'])],
    'Ancient Greece': [
        ('Hoplite (Greece)', ['ppl_hoplite']), ('Spartan-style warrior (Greece)', ['ppl_spartan']), ('Philosopher (Greece)', ['ppl_philosopher']),
        ('Priestess (Greece)', ['ppl_greek_priestess']), ('Merchant (Greece)', ['ppl_greek_merchant']), ('Sailor (Greece)', ['ppl_greek_sailor']),
        ('Citizen (Greece)', ['ppl_greek_citizen'])],
    'Ancient Rome': [
        ('Legionary (Rome)', ['ppl_legionary']), ('Centurion (Rome)', ['ppl_centurion']), ('Senator (Rome)', ['ppl_senator']),
        ('Gladiator (Rome)', ['ppl_gladiator']), ('Merchant (Rome)', ['ppl_roman_merchant']), ('Citizen (Rome)', ['ppl_roman_citizen']),
        ('Auxiliary soldier (Rome)', ['ppl_roman_auxiliary'])],
    'Vikings': [
        ('Raider (Viking)', ['ppl_viking_raider']), ('Shield-bearer (Viking)', ['ppl_viking_shieldbearer']), ('Jarl (Viking)', ['ppl_jarl']),
        ('Skald (Viking)', ['ppl_skald']), ('Trader (Viking)', ['ppl_viking_trader']), ('Ship crew (Viking)', ['ppl_viking_crew'])],
    'Feudal Japan': [
        ('Samurai (Japan)', ['ppl_samurai']), ('Ashigaru (Japan)', ['ppl_ashigaru']), ('Daimyo (Japan)', ['ppl_daimyo']), ('Monk (Japan)', ['ppl_japan_monk']),
        ('Merchant (Japan)', ['ppl_japan_merchant']), ('Villager (Japan)', ['ppl_japan_villager'])],
    'Pirates and navy': [
        ('Pirate', ['ppl_pirate']), ('Captain (pirate)', ['ppl_pirate_captain']), ('Deckhand (pirate)', ['ppl_deckhand']),
        ('Privateer (pirate)', ['ppl_privateer']), ('Naval officer (pirate)', ['ppl_naval_officer'])],
    'Fantasy folk': [
        ('Fantasy traveler', ['ppl_fantasy_traveler']), ('Dwarf', ['ppl_dwarf']), ('Elf', ['ppl_elf']),
        ('Orc', ['creature:fantasy_orc']), ('Goblin', ['creature:fantasy_goblin']),
        ('Royal guard', ['ppl_royal_guard']), ('Adventurer', ['ppl_adventurer']), ('Wandering merchant', ['ppl_wandering_merchant']),
        ('Spirit', ['ppl_spirit']), ('Ghost', ['ppl_ghost']), ('Ancient guardian', ['ppl_ancient_guardian'])],
    'Synthetic and supernatural': [
        ('AI hologram', ['ppl_hologram']), ('Synthetic human', ['ppl_synthetic_human']), ('Android', ['ppl_android']), ('Robot guide', ['ppl_robot_guide']),
        ('Digital avatar', ['ppl_digital_avatar']), ('Ghostly apparition', ['ppl_apparition']), ('Possessed character', ['ppl_possessed'])],
    'Civilian characters': [
        ('Man', ['ppl_man']), ('Woman', ['ppl_woman']), ('Older adult', ['ppl_older_man', 'ppl_older_woman']),
        ('Young adult', ['ppl_young_adult', 'ppl_young_woman']), ('Worker', ['ppl_worker']), ('Office employee', ['ppl_office_man']),
        ('Maintenance personnel', ['ppl_maintenance']), ('Tourist', ['ppl_tourist']), ('Homeless survivor', ['ppl_homeless'])],
    'Medical and scientific characters': [
        ('Medical researcher', ['ppl_medical_researcher']), ('Laboratory technician', ['ppl_lab_technician']),
        ('Field researcher', ['ppl_field_researcher']), ('Security researcher', ['ppl_security_researcher']),
        ('Expedition personnel', ['ppl_expedition']), ('Test subject', ['ppl_test_subject'])],
    'Historical and ancient characters': [
        ('Bronze Age warrior', ['ppl_bronze_warrior']), ('Ancient soldier', ['ppl_egypt_soldier', 'ppl_meso_soldier', 'ppl_roman_auxiliary']),
        ('Spearman', ['ppl_spearman']), ('Swordsman', ['ppl_swordsman']), ('Tribal warrior', ['ppl_tribal_warrior']),
        ('Ancient guard', ['ppl_ancient_guard']), ('Royal figure', ['ppl_pharaoh', 'ppl_meso_ruler', 'ppl_king', 'ppl_queen']),
        ('Craftspeople', ['ppl_egypt_artisan', 'ppl_meso_craftsperson', 'ppl_blacksmith'])],
    'Fantasy characters': [
        ('Mage', ['ppl_mage']), ('Cleric', ['ppl_cleric']), ('Barbarian', ['ppl_barbarian']), ('Undead warrior', ['creature:undead_skeleton_warrior']),
        ('Other fantasy humanoids', ['ppl_gnome', 'ppl_elf', 'ppl_dwarf'])],
    'Science-fiction characters': [
        ('Astronaut', ['ppl_astronaut']), ('Space marine', ['ppl_orbital_marine']), ('Humanoid robot', ['ppl_humanoid_robot']),
        ('Cyborg', ['ppl_cyborg']), ('Alien humanoid', ['ppl_alien_humanoid']), ('Synthetic personnel', ['ppl_synthetic_human']),
        ('Futuristic security force', ['ppl_future_security'])],
}
_NOTES = {
    'Orc': 'Made by the monsters pack (hostile); there is no friendly orc.',
    'Goblin': 'Made by the monsters pack (hostile); there is no friendly goblin.',
    'Undead warrior': 'Made by the monsters pack.',
    'Space marine': 'Named "Orbital marine".',
    'Hostage': 'Wrists tied; kneels when frightened (attack frames).',
    'Captive': 'Blindfolded with tied wrists.',
}
for _sub, _items in NPC_CLAIMS.items():
    for _n, _ids in _items:
        C(_n, NPC, _sub, _ids, _NOTES.get(_n, ''))
# people the owner asked for that the catalog has no entry for yet (new entries)
C('Military scientist', NPC, 'Military and law enforcement', ['ppl_military_scientist'])
C('Hazmat worker', NPC, 'Medical and scientific characters', ['ppl_hazmat'])
C('Ancient hunter', NPC, 'Historical and ancient characters', ['ppl_ancient_hunter'])
C('Space explorer', NPC, 'Science-fiction characters', ['ppl_space_explorer'])
C('Space station crew', NPC, 'Science-fiction characters', ['ppl_space_scientist', 'ppl_space_engineer'])

# The review pass each person was last looked at on (final renders, review and overview sheets).
CHECKED.update({_p: 'pass 2' for _p in '''ppl_archer ppl_wizard ppl_mad_scientist ppl_hostage ppl_captive ppl_raider ppl_turret_operator ppl_astronaut ppl_robot_guide ppl_bard
ppl_monk ppl_farmer ppl_construction ppl_sniper ppl_soldier ppl_samurai ppl_miner ppl_heavy_armored ppl_grenadier ppl_berserker ppl_gang_member
ppl_witch ppl_daimyo ppl_gnome ppl_elf ppl_orbital_marine ppl_digital_avatar ppl_android ppl_humanoid_robot ppl_janitor ppl_man ppl_woman
ppl_civilian ppl_older_man ppl_older_woman ppl_young_adult ppl_young_woman ppl_worker ppl_office_man ppl_office_woman ppl_receptionist
ppl_administrator ppl_executive ppl_shopkeeper ppl_merchant ppl_quest_giver ppl_companion ppl_survivor ppl_refugee ppl_prisoner ppl_homeless
ppl_tourist ppl_traveler ppl_driver ppl_hunter ppl_explorer ppl_historian ppl_sailor ppl_scientist ppl_lab_technician ppl_doctor ppl_surgeon
ppl_nurse ppl_paramedic ppl_patient ppl_medical_researcher ppl_security_researcher ppl_expedition ppl_test_subject ppl_technician ppl_engineer
ppl_mechanic ppl_maintenance ppl_marine ppl_officer ppl_commander ppl_pilot ppl_radio_operator ppl_sniper_npc ppl_medic ppl_special_forces
ppl_mercenary_npc ppl_bounty_hunter_npc ppl_pmc_npc ppl_military_guard ppl_resistance ppl_police ppl_detective'''.split()})
CHECKED.update({_p: 'pass 3' for _p in '''ppl_dark_knight ppl_hoplite ppl_ancient_warrior ppl_dark_archer ppl_dark_mage ppl_criminal ppl_stealth_op ppl_riot_officer ppl_shield_soldier
ppl_pharaoh ppl_rogue ppl_dwarf ppl_informant ppl_alien_humanoid ppl_contact ppl_archaeologist ppl_researcher ppl_lab_assistant ppl_field_researcher
ppl_security_guard ppl_hazmat ppl_riot_police ppl_prison_guard_npc ppl_firefighter ppl_infantry ppl_military_scientist ppl_rifleman ppl_shotgunner
ppl_machine_gunner ppl_rocket_soldier ppl_operator ppl_armored_trooper ppl_guard_hostile ppl_mercenary ppl_pmc ppl_rogue_marine ppl_elite_soldier
ppl_combat_engineer ppl_drone_operator ppl_enemy_medic ppl_dog_handler ppl_scout ppl_breacher ppl_cultist_hostile ppl_enemy_officer ppl_police_hostile
ppl_prison_guard_hostile ppl_corp_security ppl_bandit ppl_outlaw ppl_bounty_hunter ppl_hostile_survivor ppl_corrupted_guard ppl_patrol_guard
ppl_tomb_guardian ppl_dark_halberdier ppl_possessed ppl_egypt_priest ppl_egypt_scribe ppl_egypt_soldier ppl_egypt_artisan ppl_egypt_farmer
ppl_egypt_trader ppl_egypt_attendant ppl_chariot_driver ppl_meso_ruler ppl_meso_priest ppl_meso_scribe ppl_meso_soldier ppl_meso_merchant
ppl_meso_craftsperson ppl_meso_farmer ppl_meso_palace_guard ppl_spartan ppl_philosopher ppl_greek_priestess ppl_greek_merchant ppl_greek_sailor
ppl_greek_citizen ppl_legionary ppl_centurion ppl_senator ppl_gladiator ppl_roman_merchant ppl_roman_auxiliary ppl_viking_raider
ppl_viking_shieldbearer ppl_jarl ppl_skald ppl_viking_trader ppl_viking_crew ppl_ashigaru ppl_japan_monk ppl_japan_merchant ppl_japan_villager
ppl_pirate ppl_pirate_captain ppl_deckhand ppl_privateer ppl_naval_officer ppl_bronze_warrior ppl_swordsman ppl_spearman ppl_ancient_guard
ppl_legion_enemy ppl_ronin ppl_villager ppl_villager_woman ppl_knight ppl_guard ppl_blacksmith ppl_innkeeper ppl_priest ppl_noble ppl_king ppl_queen
ppl_prince ppl_princess ppl_scribe ppl_druid ppl_ranger ppl_paladin ppl_fantasy_traveler ppl_adventurer ppl_wandering_merchant ppl_mage ppl_cleric
ppl_barbarian ppl_space_explorer ppl_space_scientist ppl_space_engineer ppl_cyborg ppl_synthetic_human ppl_future_security ppl_swat'''.split()})
CHECKED.update({_p: 'pass 4' for _p in '''ppl_knight ppl_riot_officer ppl_egypt_soldier ppl_ghost ppl_riot_police ppl_shield_soldier ppl_dark_knight ppl_meso_soldier ppl_meso_palace_guard
ppl_ancient_warrior ppl_spartan ppl_legionary ppl_roman_auxiliary ppl_viking_raider ppl_tribal_warrior ppl_spearman ppl_ancient_guard
ppl_bronze_raider ppl_paladin ppl_dwarf ppl_enemy_commander ppl_rogue_android ppl_roman_citizen ppl_ancient_hunter ppl_cultist ppl_spirit ppl_hologram
ppl_apparition ppl_royal_guard ppl_legion_enemy ppl_ancient_guardian'''.split()})



# ===================================================================== Blender side

def load_enemies():
    """tools/art/enemies.py without its last line (run as a script it renders every enemy)."""
    path = os.path.join(HERE, 'enemies.py')
    with open(path, encoding='utf-8') as f:
        src = f.read()
    cut = src.rfind('\nmain()')
    if cut > 0:
        src = src[:cut] + '\n'
    mod = types.ModuleType('sfm_enemies')
    mod.__file__ = path
    sys.modules['sfm_enemies'] = mod
    exec(compile(src, path, 'exec'), mod.__dict__)
    return mod


if IN_BLENDER:
    E = load_enemies()
    M = E.M
    from mathutils import Euler, Vector  # noqa: E402
    R = math.radians
    mat, box, cyl, ball, prism, empty, rod = M.mat, M.box, M.cyl, M.ball, M.prism, M.empty, M.rod
    add, merge = E.add, E.merge

KINDS = {'cloth': (0.0, 0.88), 'leather': (0.0, 0.6), 'metal': (0.85, 0.35), 'skin': (0.0, 0.55), 'shiny': (0.0, 0.3), 'rough': (0.0, 0.95),
         'glow': (0.0, 0.5), 'dull_metal': (0.55, 0.5), 'plastic': (0.0, 0.42), 'glass': (0.1, 0.08)}
METALS = ('steel', 'iron', 'bronze', 'brass', 'silver', 'copper', 'gunmetal', 'chrome', 'gold')


def cmat(c, kind='cloth', strength=None):
    """A material for a colour and a kind of surface."""
    c = colour(c)
    metal, rough = KINDS[kind]
    emit, st = None, 0.0
    if kind == 'glow':
        emit, st = c, (2.5 if strength is None else strength)
    name = f'pp_{kind}_{c[0]:.3f}_{c[1]:.3f}_{c[2]:.3f}_{st:.1f}'
    return mat(name, c, metal, rough, emit=emit, strength=st)


def glowm(c, strength=3.0):
    return cmat(c, 'glow', strength)


def is_metal(c):
    return c in METALS


def wearm(c, kind=None):
    """Cloth, or metal if the colour is a metal."""
    if kind:
        return cmat(c, kind)
    return cmat(c, 'metal' if is_metal(c) else 'cloth')


def hardm(c):
    """Leather, or metal if the colour is a metal."""
    return cmat(c, 'metal' if is_metal(c) else 'leather')


BUILDS = {
    # chest (w, d, h), arm radius, leg radius, hip half-width, overall scale, flags
    'man': dict(chest=(0.4, 0.23, 0.3), arm=0.064, leg=0.096, hip=0.1, scale=1.0),
    'woman': dict(chest=(0.34, 0.2, 0.28), arm=0.054, leg=0.09, hip=0.1, scale=0.95, bust=True, curvy=True),
    'older': dict(chest=(0.4, 0.24, 0.3), arm=0.062, leg=0.092, hip=0.1, scale=0.97, stoop=True),
    'older_woman': dict(chest=(0.35, 0.22, 0.28), arm=0.055, leg=0.088, hip=0.1, scale=0.92, stoop=True, bust=True, curvy=True),
    'young': dict(chest=(0.37, 0.21, 0.29), arm=0.058, leg=0.088, hip=0.095, scale=0.98),
    'young_woman': dict(chest=(0.33, 0.19, 0.27), arm=0.052, leg=0.086, hip=0.095, scale=0.94, bust=True, curvy=True),
    'heavy': dict(chest=(0.5, 0.3, 0.32), arm=0.08, leg=0.118, hip=0.12, scale=1.0, belly=True),
    'heavy_woman': dict(chest=(0.44, 0.28, 0.3), arm=0.07, leg=0.112, hip=0.115, scale=0.95, belly=True, bust=True, curvy=True),
    'slight': dict(chest=(0.35, 0.2, 0.28), arm=0.054, leg=0.084, hip=0.095, scale=0.97),
    'big': dict(chest=(0.54, 0.3, 0.34), arm=0.09, leg=0.122, hip=0.12, scale=1.06),
    'giant': dict(chest=(0.56, 0.32, 0.36), arm=0.095, leg=0.13, hip=0.125, scale=1.17),
    'dwarf': dict(chest=(0.52, 0.32, 0.32), arm=0.085, leg=0.12, hip=0.12, scale=0.88, legs=(0.3, 0.27), arms=(0.27, 0.25)),
    'gnome': dict(chest=(0.36, 0.25, 0.28), arm=0.06, leg=0.085, hip=0.095, scale=0.66, legs=(0.32, 0.3)),
    'elf': dict(chest=(0.35, 0.2, 0.29), arm=0.054, leg=0.086, hip=0.095, scale=1.04),
    'robot': dict(chest=(0.42, 0.25, 0.3), arm=0.066, leg=0.1, hip=0.1, scale=1.0),
}


class Ctx:
    """What the pieces need while a person is built."""

    def __init__(self, rig, spec):
        self.rig, self.spec, self.j = rig, spec, rig.joints
        self.b = BUILDS[spec['body']]
        self.chest = self.b['chest']
        self.k = self.b['hip'] / 0.1  # width factor for things round the hips
        self.hands_busy = set()
        self.robe = False  # a long skirt or robe: shorter steps
        self.hold = None  # how the right hand (or both) holds its thing
        self.off = None  # how the left hand holds its thing
        self.items = []  # parts shown while held, hidden when the hands go up
        self.grips = {}  # side -> (reference, point) the hand reaches for
        self.fx = {}  # effect parts: flash, charge, missile in hand
        self.shin = E.SHIN if 'legs' not in self.b else self.b['legs'][1]
        self.bulky = False  # thick suits and armour: arms held out, a heavier walk

    def part(self, name, ob, item=True):
        self.rig.parts[name] = ob
        if item:
            self.items.append(name)
        return ob


def skin_colour(spec):
    s = spec['skin']
    return SKIN[s] if isinstance(s, int) else colour(s)


def build_body(rig, spec):
    ctx = Ctx(rig, spec)
    b = ctx.b
    skin = cmat(skin_colour(spec), 'skin')
    ctx.skin_m = skin
    tk, tc = spec['top']
    lk, lc = spec['legs']
    fk, fc = spec['feet']
    top = wearm(tc) if tk != 'bare' else skin
    bottom = wearm(lc) if lk != 'bare' else skin
    shoe = hardm(fc) if fk in ('shoes', 'boots') else skin
    hand = hardm(spec['gloves']) if spec['gloves'] else skin
    ctx.top_m, ctx.bottom_m, ctx.shoe_m, ctx.hand_m = top, bottom, shoe, hand
    m = {'torso': top, 'arm': top if tk in ('long', 'short') else skin, 'forearm': top if tk == 'long' else skin, 'hand': hand,
         'legs': bottom, 'shin': bottom if lk in ('trousers', 'tights') else skin, 'feet': shoe, 'skin': skin}
    saved = (E.UPPER, E.FORE, E.THIGH, E.SHIN)
    if 'legs' in b:
        E.THIGH, E.SHIN = b['legs']
    if 'arms' in b:
        E.UPPER, E.FORE = b['arms']
    try:
        hips, spine, head = E.humanoid(rig, m, chest=b['chest'], arm_r=b['arm'], leg_r=b['leg'], hip_w=b['hip'])
        ctx.upper, ctx.fore, ctx.thigh = E.UPPER, E.FORE, E.THIGH
    finally:
        E.UPPER, E.FORE, E.THIGH, E.SHIN = saved
    s = b['scale']
    rig.root.scale = (s, s, s)
    ctx.hips, ctx.spine, ctx.head = hips, spine, head
    cw, cd, ch = b['chest']
    if b.get('bust'):
        ball(spine, 0.085, (0, -cd / 2 + 0.035, 0.36), scale=(1.55, 0.6, 0.62), m=top, name='bust')
    if b.get('curvy'):
        ball(hips, 0.16, (0, 0, -0.03), scale=(1.12, 0.72, 0.62), m=bottom, name='hips_round')
    if b.get('belly'):
        ball(spine, 0.19, (0, -0.05, 0.14), scale=(1.15, 0.95, 0.9), m=top, name='belly_fat')
    if lk == 'shorts':  # knees and calves bare below short trousers
        for side in ('R', 'L'):
            box(ctx.j['hip' + side], (b['leg'] * 2.3, b['leg'] * 2.3, 0.26), (0, 0, -0.13), m=bottom, bev=0.03, name='shorts' + side)
    for side in ('R', 'L'):
        kn, an = ctx.j['kn' + side], ctx.j['an' + side]
        if fk == 'boots':
            box(kn, (b['leg'] * 1.75, b['leg'] * 1.85, 0.2), (0, -0.005, -ctx.shin + 0.09), m=shoe, bev=0.02, name='boot_top' + side)
        elif fk == 'sandals':
            strap = hardm(fc)
            box(an, (0.13, 0.25, 0.02), (0, -0.05, -0.075), m=strap, bev=0.005, name='sole' + side)
            box(an, (0.125, 0.04, 0.03), (0, -0.1, -0.05), m=strap, bev=0.005, name='strap' + side)
            box(kn, (b['leg'] * 1.5, b['leg'] * 1.5, 0.025), (0, 0, -ctx.shin + 0.04), m=strap, bev=0.005, name='ankle_strap' + side)
        elif fk == 'shoes':
            box(an, (0.125, 0.25, 0.025), (0, -0.05, -0.08), m=cmat('black' if fc not in ('black', 'charcoal') else 'darkgrey', 'leather'), bev=0.006, name='shoe_sole' + side)
    HEADS[spec['head']](ctx)
    return ctx


# --------------------------------------------------------------------- heads, faces, hair

def head_human(ctx):
    spec, h, skin = ctx.spec, ctx.head, ctx.skin_m
    hair_style, hair_col = spec['hair'] if spec['hair'] else ('bald', 'black')
    hair = cmat(hair_col or 'black', 'cloth')
    ctx.hair_m = hair
    ball(h, 0.104, (0, 0, 0.105), scale=(0.9, 1.0, 1.12), m=skin, name='skull')
    ball(h, 0.07, (0, -0.035, 0.04), scale=(1.0, 0.95, 0.85), m=skin, name='jaw')
    box(h, (0.03, 0.035, 0.05), (0, -0.098, 0.085), m=skin, bev=0.012, name='nose')
    for sx in (-1, 1):
        ball(h, 0.026, (sx * 0.093, 0.005, 0.1), scale=(0.5, 1.0, 1.25), m=skin, name=f'ear{sx}')
    face = [f.split(':') for f in spec['face']]
    names = [f[0] for f in face]
    eye = cmat((0.012, 0.01, 0.01), 'shiny')
    for g, c in (('glow_red', (1.0, 0.08, 0.03)), ('glow_blue', (0.2, 0.6, 1.0)), ('glow_green', (0.3, 1.0, 0.3)), ('glow_white', (0.9, 0.95, 1.0))):
        if g in names:
            eye = glowm(c, 6.0)
    if 'pale_eyes' in names:
        eye = cmat((0.6, 0.62, 0.6), 'shiny')
    if 'black_eyes' in names:
        eye = cmat((0.002, 0.002, 0.002), 'shiny')
    for sx in (-1, 1):
        ball(h, 0.017, (sx * 0.038, -0.089, 0.12), scale=(1.15, 1.0, 0.9), m=eye, name=f'eye{sx}')
        if not {'glasses', 'sunglasses', 'goggles'} & set(names):
            box(h, (0.05, 0.016, 0.013), (sx * 0.04, -0.094, 0.145), m=hair if hair_style not in ('bald', 'shaved') else cmat(tuple(v * 0.45 for v in skin_colour(spec)), 'skin'),
                bev=0.004, name=f'brow{sx}')
    sc = skin_colour(spec)
    box(h, (0.05, 0.012, 0.014), (0, -0.098, 0.048), m=cmat((sc[0] * 0.6 + 0.03, sc[1] * 0.45, sc[2] * 0.45), 'skin'), bev=0.004, name='mouth')
    if 'ears_pointed' in names:
        for sx in (-1, 1):
            cyl(h, 0.022, 0.11, (sx * 0.12, 0.02, 0.15), rot=(0, sx * -62, 0), m=skin, r2=0.002, seg=8, name=f'elf_ear{sx}', axis='Z')
    if 'nose_big' in names:
        ball(h, 0.03, (0, -0.11, 0.075), m=skin, name='big_nose')
    build_hair(ctx, hair_style, hair)
    if spec['beard']:
        build_beard(ctx, *spec['beard'])
    for f in face:
        if f[0] in FACE:
            FACE[f[0]](ctx, *f[1:])


def robot_cols(ctx, defaults):
    """The spec's 'robot' colours, the defaults filling in what it leaves out."""
    given = tuple(ctx.spec['robot'] or ())
    return given[:len(defaults)] + tuple(defaults[len(given):])


def head_robot(ctx):
    """A boxy metal head with a glowing eye band and an antenna."""
    h = ctx.head
    c1, c2, eye = robot_cols(ctx, ('steel', 'gunmetal', (0.2, 0.8, 1.0)))
    m, d = cmat(c1, 'dull_metal'), cmat(c2, 'metal')
    box(h, (0.19, 0.2, 0.2), (0, 0, 0.11), m=m, bev=0.03, name='robot_head')
    box(h, (0.16, 0.03, 0.045), (0, -0.1, 0.13), m=glowm(eye, 4.0), bev=0.01, name='robot_eyes')
    box(h, (0.12, 0.02, 0.05), (0, -0.1, 0.05), m=d, bev=0.008, name='robot_mouth')
    for sx in (-1, 1):
        cyl(h, 0.035, 0.03, (sx * 0.105, 0, 0.12), m=d, seg=12, name=f'robot_ear{sx}', axis='X')
    cyl(h, 0.007, 0.12, (0.05, 0.02, 0.26), m=d, seg=6, name='antenna', axis='Z')
    ball(h, 0.016, (0.05, 0.02, 0.32), m=glowm((1.0, 0.3, 0.1), 4.0), name='antenna_tip')


def head_screen(ctx):
    """A rounded service-robot head with a face on a screen."""
    h = ctx.head
    c1, eye = robot_cols(ctx, ('white', (0.2, 0.85, 1.0)))
    box(h, (0.24, 0.2, 0.2), (0, 0, 0.12), m=cmat(c1, 'plastic'), bev=0.06, name='screen_head')
    box(h, (0.19, 0.02, 0.14), (0, -0.1, 0.12), m=cmat((0.01, 0.015, 0.02), 'glass'), bev=0.02, name='screen')
    for sx in (-1, 1):
        box(h, (0.03, 0.01, 0.04), (sx * 0.045, -0.113, 0.14), m=glowm(eye, 5.0), bev=0.006, name=f'screen_eye{sx}')
    box(h, (0.07, 0.01, 0.014), (0, -0.113, 0.09), m=glowm(eye, 5.0), bev=0.004, name='screen_smile')


def head_android(ctx):
    """A smooth synthetic face: no hair (or a moulded cap), seams, glowing eyes."""
    h = ctx.head
    c1, eye = robot_cols(ctx, ('white', (0.3, 0.75, 1.0)))
    m = cmat(c1, 'plastic')
    ball(h, 0.104, (0, 0, 0.105), scale=(0.9, 1.0, 1.12), m=m, name='skull')
    ball(h, 0.07, (0, -0.035, 0.04), scale=(1.0, 0.95, 0.85), m=m, name='jaw')
    box(h, (0.026, 0.03, 0.045), (0, -0.098, 0.085), m=m, bev=0.012, name='nose')
    seam = cmat('darkgrey', 'shiny')
    box(h, (0.008, 0.2, 0.01), (0, 0.0, 0.225), m=seam, bev=0.002, name='seam_top')
    for sx in (-1, 1):
        box(h, (0.01, 0.12, 0.008), (sx * 0.085, 0.0, 0.09), m=seam, bev=0.002, name=f'seam_side{sx}')
        ball(h, 0.017, (sx * 0.038, -0.089, 0.12), scale=(1.2, 1.0, 0.8), m=glowm(eye, 5.0), name=f'eye{sx}')
        cyl(h, 0.022, 0.02, (sx * 0.093, 0.0, 0.11), m=cmat('gunmetal', 'metal'), seg=12, name=f'ear_disc{sx}', axis='X')
    if ctx.spec['hair']:
        build_hair(ctx, ctx.spec['hair'][0], cmat(ctx.spec['hair'][1], 'plastic'))


def head_alien(ctx):
    """A tall domed alien head with ridges and big dark eyes."""
    h = ctx.head
    m = ctx.skin_m
    ridge = cmat(tuple(v * 0.55 for v in skin_colour(ctx.spec)), 'skin')
    ball(h, 0.125, (0, 0.04, 0.17), scale=(0.95, 1.2, 1.55), m=m, name='alien_dome')
    ball(h, 0.07, (0, -0.04, 0.05), scale=(0.95, 0.95, 1.0), m=m, name='alien_jaw')
    for k, z in enumerate((0.2, 0.26, 0.31)):
        box(h, (0.02, 0.18, 0.02), (0, 0.04, z + 0.02), (25, 0, 0), m=ridge, bev=0.006, name=f'alien_ridge{k}')
    for sx in (-1, 1):
        ball(h, 0.036, (sx * 0.044, -0.088, 0.12), scale=(1.45, 0.6, 0.95), m=cmat((0.01, 0.01, 0.02), 'glass'), name=f'alien_eye{sx}')
        box(h, (0.012, 0.05, 0.08), (sx * 0.095, 0.0, 0.13), (0, sx * 10, 0), m=ridge, bev=0.004, name=f'alien_gill{sx}')
    box(h, (0.04, 0.01, 0.01), (0, -0.098, 0.045), m=ridge, bev=0.003, name='alien_mouth')


def head_cube(ctx):
    """A digital avatar: a glowing block of a head with pixel eyes."""
    h = ctx.head
    c1, eye = robot_cols(ctx, ((0.9, 0.3, 0.8), (1.0, 1.0, 1.0)))
    box(h, (0.2, 0.2, 0.22), (0, 0, 0.12), m=glowm(c1, 2.0), bev=0.006, name='cube_head')
    for sx in (-1, 1):
        box(h, (0.035, 0.01, 0.035), (sx * 0.045, -0.101, 0.14), m=glowm(eye, 5.0), bev=0.002, name=f'pixel_eye{sx}')
    box(h, (0.08, 0.01, 0.02), (0, -0.101, 0.07), m=glowm(eye, 5.0), bev=0.002, name='pixel_mouth')


def head_none(ctx):
    """Nothing but the skull (a closed helmet covers it)."""
    ball(ctx.head, 0.104, (0, 0, 0.105), scale=(0.9, 1.0, 1.12), m=ctx.skin_m, name='skull')
    ctx.hair_m = ctx.skin_m


HEADS = {'human': head_human, 'robot': head_robot, 'screen': head_screen, 'android': head_android, 'alien': head_alien, 'cube': head_cube,
         'none': head_none}


def build_hair(ctx, style, hair):
    h = ctx.head
    if style in ('bald', 'shaved') or hair is None:
        return
    cap = lambda r=0.11, z=0.13, y=0.022, sc=(0.94, 1.0, 1.0): ball(h, r, (0, y, z), scale=sc, m=hair, name='hair_cap')
    nape = lambda drop=0.0: box(h, (0.17, 0.07, 0.12 + drop), (0, 0.065, 0.075 - drop / 2), m=hair, bev=0.03, name='hair_nape')
    if style == 'buzz':
        ball(h, 0.107, (0, 0.012, 0.118), scale=(0.92, 1.0, 1.06), m=hair, name='hair_cap')
    elif style == 'balding':
        ball(h, 0.106, (0, 0.03, 0.095), scale=(0.95, 1.0, 0.62), m=hair, name='hair_ring')
        nape()
    elif style == 'tonsure':
        ball(h, 0.108, (0, 0.012, 0.12), scale=(0.94, 1.02, 0.7), m=hair, name='hair_ring')
        ball(h, 0.075, (0, 0.012, 0.205), scale=(1.0, 1.0, 0.35), m=ctx.skin_m, name='tonsure')
    elif style in ('short', 'slick', 'spiky', 'mohawk', 'topknot', 'wild'):
        if style == 'mohawk':
            ball(h, 0.106, (0, 0.012, 0.115), scale=(0.93, 1.0, 1.05), m=ctx.skin_m, name='shaved_cap')
            box(h, (0.04, 0.22, 0.09), (0, 0.02, 0.22), m=hair, bev=0.015, name='mohawk')
        else:
            cap()
            nape()
        if style in ('spiky', 'wild'):
            n = 5 if style == 'spiky' else 8
            for k in range(n):
                a = k / n * math.tau
                x, y = math.cos(a) * 0.06, math.sin(a) * 0.06 + 0.02
                L = 0.07 if style == 'spiky' else 0.1
                cyl(h, 0.032, L, (x * 1.2, y * 1.2, 0.2 + (0.03 if style == 'spiky' else 0.0)), rot=(-y * 600, x * 600, 0), m=hair, r2=0.004, seg=6, name=f'spike{k}', axis='Z')
        if style == 'topknot':
            ball(h, 0.04, (0, 0.03, 0.25), scale=(0.8, 1.6, 0.8), m=hair, name='topknot')
    elif style in ('long', 'bob', 'braids', 'ponytail', 'bun', 'curly', 'afro', 'shoulder', 'braid'):
        if style == 'afro':
            ball(h, 0.15, (0, 0.025, 0.15), scale=(1.0, 1.0, 0.9), m=hair, name='afro')
            return
        if style == 'curly':
            ball(h, 0.122, (0, 0.025, 0.14), scale=(1.0, 1.02, 0.95), m=hair, name='hair_cap')
            for k, (x, z) in enumerate(((-0.1, 0.07), (0.1, 0.07), (-0.06, 0.03), (0.06, 0.03), (0, 0.04))):
                ball(h, 0.05, (x, 0.05, z), m=hair, name=f'curl{k}')
            return
        cap()
        if style in ('long', 'shoulder'):
            L = 0.3 if style == 'long' else 0.18
            box(h, (0.2, 0.07, L), (0, 0.075, 0.13 - L / 2), m=hair, bev=0.03, name='hair_back')
            for sx in (-1, 1):
                box(h, (0.035, 0.08, L - 0.08), (sx * 0.09, 0.0, 0.17 - L / 2), m=hair, bev=0.015, name=f'hair_side{sx}')
        elif style == 'bob':
            box(h, (0.21, 0.13, 0.15), (0, 0.035, 0.07), m=hair, bev=0.04, name='hair_bob')
        elif style == 'braids':
            nape()
            for sx in (-1, 1):
                cyl(h, 0.016, 0.32, (sx * 0.085, 0.0, -0.06), rot=(8, 0, 0), m=hair, r2=0.026, seg=8, name=f'braid{sx}', axis='Z')
        elif style == 'braid':
            nape()
            cyl(h, 0.018, 0.34, (0, 0.11, -0.04), rot=(-8, 0, 0), m=hair, r2=0.03, seg=8, name='braid_back', axis='Z')
        elif style == 'ponytail':
            nape()
            cyl(h, 0.035, 0.22, (0, 0.12, 0.05), rot=(-18, 0, 0), m=hair, r2=0.022, seg=10, name='ponytail', axis='Z')
            ball(h, 0.03, (0, 0.11, 0.16), m=hair, name='tie')
        elif style == 'bun':
            nape()
            ball(h, 0.055, (0, 0.1, 0.19), m=hair, name='bun')


def build_beard(ctx, style, col):
    h = ctx.head
    m = cmat(col, 'cloth')
    if style == 'stubble':
        ball(h, 0.072, (0, -0.032, 0.035), scale=(1.03, 0.97, 0.82), m=cmat(tuple(v * 0.75 for v in colour(col)), 'cloth'), name='stubble')
        return
    if style != 'goatee':
        box(h, (0.075, 0.025, 0.022), (0, -0.103, 0.065), m=m, bev=0.008, name='moustache')
    if style in ('beard', 'full', 'long', 'square'):
        ball(h, 0.076, (0, -0.035, 0.03), scale=(1.03, 0.98, 0.88), m=m, name='beard')
        for sx in (-1, 1):
            box(h, (0.025, 0.08, 0.1), (sx * 0.08, -0.02, 0.07), m=m, bev=0.01, name=f'sideburn{sx}')
    if style == 'full':
        box(h, (0.12, 0.07, 0.07), (0, -0.07, -0.01), m=m, bev=0.025, name='beard_low')
    if style == 'long':
        box(h, (0.13, 0.08, 0.24), (0, -0.07, -0.08), m=m, bev=0.035, name='beard_long')
        cyl(h, 0.01, 0.1, (0, -0.075, -0.24), m=m, r2=0.06, seg=10, name='beard_tip', axis='Z')
    if style == 'square':  # a long squared-off beard (Mesopotamian rulers)
        box(h, (0.15, 0.08, 0.22), (0, -0.07, -0.07), m=m, bev=0.02, name='beard_square')
        for k in range(4):
            box(h, (0.155, 0.085, 0.012), (0, -0.07, -0.15 + k * 0.05), m=cmat(tuple(v * 0.6 for v in colour(col)), 'cloth'), bev=0.003, name=f'beard_curl{k}')
    if style == 'goatee':
        box(h, (0.045, 0.03, 0.06), (0, -0.095, 0.015), m=m, bev=0.012, name='goatee')
        box(h, (0.06, 0.022, 0.018), (0, -0.103, 0.065), m=m, bev=0.006, name='moustache')
    if style == 'pharaoh':  # a narrow false beard
        box(h, (0.03, 0.03, 0.12), (0, -0.075, -0.02), m=m, bev=0.008, name='false_beard')


def f_glasses(ctx, col='black', lens=None):
    h = ctx.head
    fr = cmat(col, 'shiny')
    gl = cmat(lens or (0.25, 0.32, 0.36), 'glass')
    for sx in (-1, 1):
        box(h, (0.05, 0.01, 0.034), (sx * 0.04, -0.104, 0.12), m=gl, bev=0.004, name=f'lens{sx}')
        box(h, (0.008, 0.1, 0.008), (sx * 0.088, -0.05, 0.13), m=fr, bev=0.002, name=f'glasses_arm{sx}')
    box(h, (0.13, 0.012, 0.01), (0, -0.108, 0.137), m=fr, bev=0.003, name='frame_top')


def f_sunglasses(ctx, col='black'):
    f_glasses(ctx, col, (0.008, 0.008, 0.01))


def f_goggles(ctx, col='black', lens='amber', up=None):
    h = ctx.head
    st = hardm(col)
    z = 0.2 if up else 0.13
    box(h, (0.205, 0.17, 0.035), (0, 0.0, z), m=st, bev=0.012, name='goggle_band')
    for sx in (-1, 1):
        lm = glowm(colour(lens), 3.0) if lens in ('red', 'green', 'cyan') else cmat(lens, 'glass')  # night-vision lenses glow
        cyl(h, 0.03, 0.04, (sx * 0.042, -0.1 if not up else -0.085, z - 0.005), rot=(-25 if up else 0, 0, 0), m=lm, seg=12, name=f'goggle{sx}', axis='Y')


def f_eyepatch(ctx, col='black'):
    h = ctx.head
    box(h, (0.042, 0.014, 0.036), (-0.038, -0.1, 0.12), m=hardm(col), bev=0.008, name='patch')
    box(h, (0.2, 0.17, 0.008), (0, 0.0, 0.14), (0, -20, 0), m=hardm(col), bev=0.002, name='patch_band')


def f_blindfold(ctx, col='grey'):
    """A cloth band tied over the eyes, the knot at the back."""
    h = ctx.head
    m = cmat(col, 'cloth')
    box(h, (0.205, 0.185, 0.045), (0, 0.004, 0.125), m=m, bev=0.018, name='blindfold')
    box(h, (0.04, 0.03, 0.035), (0, 0.1, 0.125), m=m, bev=0.01, name='blindfold_knot')
    for sx in (-1, 1):
        box(h, (0.022, 0.012, 0.07), (sx * 0.016, 0.11, 0.08), (0, sx * 12, 0), m=m, bev=0.004, name=f'blindfold_tail{sx}')


def f_mask(ctx, col='paleblue'):
    """A surgical face mask."""
    box(ctx.head, (0.15, 0.06, 0.08), (0, -0.075, 0.055), m=cmat(col, 'cloth'), bev=0.025, name='face_mask')


def f_balaclava(ctx, col='black'):
    h = ctx.head
    m = cmat(col, 'cloth')
    ball(h, 0.113, (0, 0.003, 0.11), scale=(0.92, 1.0, 1.14), m=m, name='balaclava')
    ball(h, 0.075, (0, -0.036, 0.04), scale=(1.03, 0.98, 0.86), m=m, name='balaclava_jaw')
    box(h, (0.12, 0.02, 0.035), (0, -0.103, 0.12), m=ctx.skin_m, bev=0.008, name='eye_slit')
    for sx in (-1, 1):
        ball(h, 0.016, (sx * 0.035, -0.105, 0.12), m=cmat((0.012, 0.01, 0.01), 'shiny'), name=f'slit_eye{sx}')


def f_bandana_mask(ctx, col='red'):
    h = ctx.head
    m = cmat(col, 'cloth')
    box(h, (0.16, 0.08, 0.09), (0, -0.068, 0.045), m=m, bev=0.03, name='bandana_mask')
    cyl(h, 0.06, 0.1, (0, -0.088, -0.02), rot=(-15, 0, 45), m=m, r2=0.005, seg=4, name='bandana_tip', axis='Z')


def f_gasmask(ctx, col='black', lens='red'):
    h = ctx.head
    m = hardm(col)
    box(h, (0.15, 0.08, 0.12), (0, -0.075, 0.075), m=m, bev=0.035, name='gasmask')
    for sx in (-1, 1):
        cyl(h, 0.026, 0.02, (sx * 0.04, -0.112, 0.12), m=glowm(colour(lens), 3.0) if lens in ('red', 'amber') else cmat(lens, 'glass'), seg=12,
            name=f'gm_lens{sx}', axis='Y')
    cyl(h, 0.035, 0.06, (0, -0.14, 0.035), m=cmat('gunmetal', 'metal'), seg=12, name='gm_filter', axis='Y')


def f_paint(ctx, col='red'):
    h = ctx.head
    m = cmat(col, 'cloth')
    box(h, (0.17, 0.012, 0.022), (0, -0.096, 0.122), m=m, bev=0.004, name='paint_band')
    for sx in (-1, 1):
        box(h, (0.012, 0.012, 0.06), (sx * 0.055, -0.09, 0.08), m=m, bev=0.003, name=f'paint_stripe{sx}')


def f_scar(ctx, col=None):
    box(ctx.head, (0.01, 0.01, 0.07), (-0.05, -0.095, 0.1), (0, 15, 0), m=cmat((0.3, 0.08, 0.06), 'skin'), bev=0.002, name='scar')


def f_veins(ctx, col='black'):
    h = ctx.head
    m = cmat((0.05, 0.02, 0.06), 'skin')
    for k, (x, z, a) in enumerate(((-0.05, 0.08, 20), (0.05, 0.07, -25), (-0.06, 0.15, -10), (0.06, 0.16, 15))):
        box(h, (0.008, 0.01, 0.05), (x, -0.09 + abs(x) * 0.3, z), (0, a, 0), m=m, bev=0.002, name=f'vein{k}')


def f_implant(ctx, col='red'):
    """A cybernetic eye and a metal plate over one side of the face."""
    h = ctx.head
    box(h, (0.06, 0.06, 0.1), (-0.05, -0.07, 0.12), m=cmat('steel', 'metal'), bev=0.015, name='face_plate')
    ball(h, 0.022, (-0.04, -0.1, 0.12), m=glowm(colour(col), 6.0), name='cyber_eye')


def f_headset(ctx, col='black'):
    h = ctx.head
    m = cmat(col, 'plastic')
    box(h, (0.22, 0.03, 0.03), (0, 0.0, 0.235), m=m, bev=0.008, name='headset_band')
    for sx in (-1, 1):
        cyl(h, 0.035, 0.03, (sx * 0.1, 0.0, 0.11), m=m, seg=12, name=f'earcup{sx}', axis='X')
    rod(h, (-0.11, -0.01, 0.1), (-0.05, -0.1, 0.05), 0.006, m=m, name='mic_arm')


def f_earring(ctx, col='gold'):
    cyl(ctx.head, 0.014, 0.006, (-0.1, 0.0, 0.07), m=cmat(col, 'metal'), seg=10, name='earring', axis='X')


FACE = {'glasses': f_glasses, 'sunglasses': f_sunglasses, 'goggles': f_goggles, 'eyepatch': f_eyepatch, 'mask_surgical': f_mask,
        'balaclava': f_balaclava, 'bandana_mask': f_bandana_mask, 'gasmask': f_gasmask, 'paint': f_paint, 'scar': f_scar, 'veins': f_veins,
        'implant': f_implant, 'headset': f_headset, 'earring': f_earring, 'blindfold': f_blindfold}


# --------------------------------------------------------------------- clothes and armour

def cone(parent, r_top, r_bot, length, loc, m, name, sy=1.0, seg=20, rot=(0, 0, 0)):
    """A flared tube hanging down from loc (the top), r_top at the top, r_bot at the bottom."""
    e = empty(name + '_at', parent, loc, rot)
    ob = cyl(e, r_bot, length, (0, 0, -length / 2), m=m, r2=r_top, seg=seg, name=name, axis='Z')
    ob.scale = (1.0, sy, 1.0)
    return ob


def body_box(ctx, m, name, grow=0.04, z0=0.02, z1=0.52, extra=(0, 0)):
    cw, cd, ch = ctx.chest
    return box(ctx.spine, (cw + grow + extra[0], cd + grow * 1.2 + extra[1], z1 - z0), (0, 0, (z0 + z1) / 2), m=m, bev=0.04, name=name)


def sleeves(ctx, m, upper=True, fore=True, thick=1.18, wide=None):
    a = ctx.b['arm']
    for side in ('R', 'L'):
        if upper:
            E.limb(ctx.j['sh' + side], ctx.upper, a * 1.1 * thick, a * 0.9 * thick, m, 'cover_up' + side)
            ball(ctx.j['sh' + side], a * 1.3 * thick, (0, 0, -0.01), m=m, name='cover_sh' + side)
        if fore:
            if wide:
                cone(ctx.j['el' + side], a * 1.1, a * wide, ctx.fore * 0.9, (0, 0, 0.0), m, 'wide_sleeve' + side, seg=14)
            else:
                E.limb(ctx.j['el' + side], ctx.fore * 0.95, a * 0.9 * thick, a * 0.75 * thick, m, 'cover_fore' + side)


def skirt(ctx, m, L, rb, z=0.07, rt=0.18, sy=0.8, name='skirt'):
    k = ctx.k
    cone(ctx.hips, rt * k, rb * k, L, (0, 0, z), m, name, sy=sy)
    if L > 0.6:
        ctx.robe = True


def p_skirt(ctx, col='charcoal', length='knee'):
    L, rb = {'knee': (0.52, 0.25), 'mid': (0.64, 0.28), 'long': (0.9, 0.33), 'short': (0.36, 0.22)}[length]
    skirt(ctx, wearm(col), L, rb)


def p_dress(ctx, col='blue', length='long', col2=None):
    """A dress: bodice in the dress colour (over the top) and a skirt."""
    m = wearm(col)
    body_box(ctx, m, 'bodice', grow=0.025, z0=0.02, z1=0.5)
    p_skirt(ctx, col, length)
    if col2:
        box(ctx.hips, (0.36 * ctx.k, 0.24, 0.05), (0, 0, 0.07), m=wearm(col2), bev=0.01, name='dress_sash')


def p_robe(ctx, col='brown', col2=None, sleeve='wide'):
    """A robe to the ankles: the body on the chest, a wide skirt to the feet, wide sleeves."""
    m = wearm(col)
    body_box(ctx, m, 'robe_body', grow=0.05, z0=0.02, z1=0.53)
    skirt(ctx, m, 0.92, 0.34, z=0.1, rt=0.2, sy=0.78, name='robe_skirt')
    if sleeve == 'wide':
        sleeves(ctx, m, upper=True, fore=True, wide=2.0)
    elif sleeve == 'long':
        sleeves(ctx, m)
    if col2:
        cd = ctx.chest[1]
        box(ctx.spine, (0.07, cd + 0.075, 0.5), (0, 0, 0.27), m=wearm(col2), bev=0.02, name='robe_trim')
        box(ctx.hips, (0.07, 0.24, 0.9), (0, -0.04, -0.36), m=wearm(col2), bev=0.02, name='robe_trim_low')
    ctx.robe = True


def p_gown(ctx, col='paleblue'):
    """A hospital gown to the knees with short sleeves."""
    m = wearm(col)
    body_box(ctx, m, 'gown_body', grow=0.04)
    skirt(ctx, m, 0.5, 0.26, z=0.1, rt=0.21, sy=0.75, name='gown_skirt')
    for side in ('R', 'L'):
        cyl(ctx.j['sh' + side], ctx.b['arm'] * 1.35, 0.14, (0, 0, -0.05), m=m, seg=12, name='gown_sleeve' + side, axis='Z')


def p_labcoat(ctx, col='labwhite', length='knee'):
    m = wearm(col)
    cw, cd, ch = ctx.chest
    for sx in (-1, 1):
        box(ctx.spine, (cw / 2 - 0.01, cd + 0.04, 0.48), (sx * (cw / 4 + 0.02), 0, 0.27), m=m, bev=0.03, name=f'coat_panel{sx}')
        box(ctx.spine, (0.05, 0.02, 0.18), (sx * 0.06, -cd / 2 - 0.022, 0.44), (0, sx * 10, sx * -12), m=m, bev=0.008, name=f'lapel{sx}')
    box(ctx.spine, (cw + 0.04, 0.06, 0.48), (0, cd / 2 + 0.005, 0.27), m=m, bev=0.03, name='coat_back')
    L = {'knee': 0.6, 'short': 0.42, 'long': 0.75}[length]
    for sx in (-1, 1):
        cone(ctx.hips, 0.12 * ctx.k, 0.17 * ctx.k, L, (sx * 0.09 * ctx.k, 0.0, 0.08), m, f'coat_skirt{sx}', sy=1.35)
    sleeves(ctx, m)


def p_suit(ctx, col='charcoal', col2=None):
    """A suit jacket or blazer, open at the front (the shirt and tie show), to the hips."""
    m = wearm(col)
    cw, cd, ch = ctx.chest
    for sx in (-1, 1):
        box(ctx.spine, (cw / 2 - 0.035, cd + 0.04, 0.5), (sx * (cw / 4 + 0.03), 0, 0.27), m=m, bev=0.03, name=f'suit_panel{sx}')
        box(ctx.spine, (0.05, 0.02, 0.2), (sx * 0.065, -cd / 2 - 0.022, 0.42), (0, sx * 10, sx * -14), m=wearm(col2 or col), bev=0.008, name=f'suit_lapel{sx}')
    box(ctx.spine, (cw + 0.04, 0.06, 0.5), (0, cd / 2 + 0.005, 0.27), m=m, bev=0.03, name='suit_back')
    cone(ctx.hips, 0.19 * ctx.k, 0.2 * ctx.k, 0.18, (0, 0, 0.08), m, 'suit_tail', sy=0.85)
    sleeves(ctx, m, thick=1.15)


def p_waistcoat(ctx, col='grey', col2=None):
    m = wearm(col)
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw + 0.03, cd + 0.04, 0.42), (0, 0, 0.27), m=m, bev=0.035, name='waistcoat')
    if col2:
        for k in range(3):
            ball(ctx.spine, 0.009, (0, -cd / 2 - 0.025, 0.18 + k * 0.08), m=cmat(col2, 'metal'), name=f'button{k}')


def p_cardigan(ctx, col='moss'):
    m = wearm(col)
    cw, cd, ch = ctx.chest
    for sx in (-1, 1):
        box(ctx.spine, (cw / 2 - 0.02, cd + 0.03, 0.5), (sx * (cw / 4 + 0.025), 0, 0.26), m=m, bev=0.035, name=f'cardigan{sx}')
    box(ctx.spine, (cw + 0.03, 0.05, 0.5), (0, cd / 2, 0.26), m=m, bev=0.03, name='cardigan_back')
    sleeves(ctx, m, thick=1.12)


def p_coat(ctx, col='charcoal', length='knee', col2=None):
    """A closed coat over the clothes (trench coat, greatcoat, overcoat, duster)."""
    m = wearm(col)
    cw, cd, ch = ctx.chest
    body_box(ctx, m, 'coat_body', grow=0.05, z0=0.02, z1=0.52)
    box(ctx.spine, (cw * 0.6, 0.03, 0.15), (0, -cd / 2 - 0.03, 0.45), m=wearm(col2 or col), bev=0.01, name='coat_collar')
    L, rb = {'knee': (0.6, 0.27), 'long': (0.84, 0.31), 'short': (0.32, 0.22)}[length]
    skirt(ctx, m, L, rb, z=0.1, rt=0.2, sy=0.82, name='coat_skirt')
    sleeves(ctx, m, thick=1.2)
    if length == 'long':
        ctx.robe = False  # open at the front: the legs move freely


def p_jacket(ctx, col='leather', col2=None):
    m = hardm(col) if col in ('leather', 'black', 'brown', 'darkbrown', 'saddle', 'chestnut') else wearm(col)
    body_box(ctx, m, 'jacket', grow=0.04, z0=0.06, z1=0.52)
    if col2:
        box(ctx.spine, (0.03, ctx.chest[1] + 0.06, 0.44), (0, 0, 0.29), m=wearm(col2), bev=0.008, name='jacket_zip')
    sleeves(ctx, m, thick=1.15)


def p_hoodie(ctx, col='red', up=None):
    m = wearm(col)
    body_box(ctx, m, 'hoodie', grow=0.045, z0=0.02, z1=0.52)
    box(ctx.spine, (0.2, 0.025, 0.1), (0, -ctx.chest[1] / 2 - 0.03, 0.17), m=m, bev=0.02, name='hoodie_pocket')
    sleeves(ctx, m, thick=1.17)
    if not up:
        box(ctx.spine, (0.24, 0.1, 0.1), (0, ctx.chest[1] / 2 + 0.03, 0.55), m=m, bev=0.04, name='hood_down')


def p_parka(ctx, col='orange', col2='whitefur'):
    m = wearm(col)
    body_box(ctx, m, 'parka', grow=0.08, z0=0.0, z1=0.53)
    skirt(ctx, m, 0.3, 0.25, z=0.1, rt=0.22, sy=0.85, name='parka_skirt')
    sleeves(ctx, m, thick=1.35)
    fur = wearm(col2)
    cyl(ctx.spine, 0.13, 0.08, (0, 0.03, 0.55), m=fur, seg=14, name='parka_fur', axis='Z')
    box(ctx.spine, (0.26, 0.12, 0.12), (0, ctx.chest[1] / 2 + 0.05, 0.56), m=m, bev=0.05, name='parka_hood')


def p_vest(ctx, col='darkgrey', col2=None):
    """A tactical vest with pouches."""
    m = wearm(col)
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw + 0.05, cd + 0.06, 0.34), (0, 0, 0.35), m=m, bev=0.04, name='vest')
    pm = wearm(col2 or col)
    for x in (-0.11, 0.0, 0.11):
        box(ctx.spine, (0.08, 0.05, 0.1), (x * cw / 0.4, -cd / 2 - 0.045, 0.26), m=pm, bev=0.015, name=f'pouch{x}')


def p_carrier(ctx, col='olive', col2=None):
    """A plate carrier with magazine pouches."""
    m = wearm(col)
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw * 0.85, cd + 0.08, 0.3), (0, 0, 0.36), m=m, bev=0.03, name='carrier')
    for x in (-0.09, 0.0, 0.09):
        box(ctx.spine, (0.07, 0.05, 0.1), (x, -cd / 2 - 0.055, 0.29), m=wearm(col2 or col), bev=0.012, name=f'mag_pouch{x}')
    for sx in (-1, 1):
        box(ctx.spine, (0.05, cd + 0.09, 0.03), (sx * cw * 0.33, 0, 0.53), m=m, bev=0.01, name=f'carrier_strap{sx}')


def p_hivis(ctx, col='hivis', col2='lightgrey'):
    m = wearm(col)
    body_box(ctx, m, 'hivis', grow=0.045, z0=0.1, z1=0.52)
    stripe = cmat(col2, 'shiny')
    for z in (0.2, 0.32):
        box(ctx.spine, (ctx.chest[0] + 0.055, ctx.chest[1] + 0.065, 0.025), (0, 0, z), m=stripe, bev=0.005, name=f'hivis_stripe{z}')


def p_stripes(ctx, col='hivis'):
    """Reflective bands round the arms, legs and body (paramedics, firefighters)."""
    m = cmat(col, 'shiny')
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw + 0.09, cd + 0.1, 0.03), (0, 0, 0.18), m=m, bev=0.006, name='band_body')
    for side in ('R', 'L'):
        cyl(ctx.j['el' + side], ctx.b['arm'] * 1.25, 0.03, (0, 0, -0.17), m=m, seg=12, name='band_arm' + side, axis='Z')
        cyl(ctx.j['kn' + side], ctx.b['leg'] * 1.05, 0.03, (0, 0, -0.22), m=m, seg=12, name='band_leg' + side, axis='Z')


def p_apron(ctx, col='white', length='knee'):
    m = wearm(col) if col not in ('leather', 'saddle', 'brown') else hardm(col)
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw * 0.7, 0.025, 0.3), (0, -cd / 2 - 0.022 - (0.06 if ctx.b.get('belly') else 0), 0.28), m=m, bev=0.01, name='apron_bib')
    L = 0.55 if length == 'knee' else 0.35
    box(ctx.hips, (0.34 * ctx.k, 0.03, L), (0, -0.12 - (0.1 if ctx.b.get('belly') else 0), 0.08 - L / 2), m=m, bev=0.012, name='apron_skirt')


def p_tie(ctx, col='navy'):
    cd = ctx.chest[1]
    box(ctx.spine, (0.045, 0.02, 0.28), (0, -cd / 2 - 0.012 - (0.06 if ctx.b.get('belly') else 0), 0.36), m=wearm(col), bev=0.008, name='tie')


def p_bowtie(ctx, col='black'):
    cd = ctx.chest[1]
    for sx in (-1, 1):
        box(ctx.spine, (0.05, 0.02, 0.035), (sx * 0.025, -cd / 2 - 0.015, 0.49), (0, sx * 15, 0), m=wearm(col), bev=0.008, name=f'bowtie{sx}')


def p_belt(ctx, col='black', col2=None):
    k = ctx.k
    belly = 0.06 if ctx.b.get('belly') else 0
    box(ctx.hips, (0.32 * k, 0.2 + (ctx.chest[1] - 0.23) + belly, 0.05), (0, -belly / 2, 0.05), m=hardm(col), bev=0.01, name='belt')
    if col2:
        box(ctx.hips, (0.05, 0.02, 0.04), (0, -0.11 - (ctx.chest[1] - 0.23) / 2 - belly, 0.05), m=cmat(col2, 'metal'), bev=0.005, name='buckle')


def p_sash(ctx, col='red', side='waist'):
    """A cloth sash round the waist, its ends hanging at the left hip; or (side=shoulder) across the chest."""
    m = wearm(col)
    if side == 'shoulder':
        box(ctx.spine, (0.09, ctx.chest[1] + 0.07, 0.62), (0, 0, 0.32), (0, -38, 0), m=m, bev=0.01, name='sash_cross')
        return
    box(ctx.hips, (0.33 * ctx.k, 0.21 + (ctx.chest[1] - 0.23), 0.1), (0, 0, 0.06), m=m, bev=0.02, name='sash')
    box(ctx.hips, (0.06, 0.03, 0.26), (0.12, -0.09, -0.08), (0, -8, 0), m=m, bev=0.008, name='sash_end')


def p_obi(ctx, col='navy'):
    box(ctx.spine, (ctx.chest[0] + 0.07, ctx.chest[1] + 0.07, 0.12), (0, 0, 0.07), m=wearm(col), bev=0.02, name='obi')


def p_toolbelt(ctx, col='leather'):
    p_belt(ctx, col)
    m = hardm(col)
    for x in (-0.13, 0.13):
        box(ctx.hips, (0.08, 0.07, 0.12), (x * ctx.k, -0.08, -0.02), m=m, bev=0.015, name=f'tool_pouch{x}')
    cyl(ctx.hips, 0.012, 0.14, (0.15 * ctx.k, -0.05, -0.08), m=cmat('steel', 'metal'), seg=8, name='belt_tool', axis='Z')


def p_holster(ctx, col='black'):
    m = hardm(col)
    box(ctx.hips, (0.05, 0.1, 0.16), (-0.16 * ctx.k, -0.01, -0.06), m=m, bev=0.015, name='holster')
    box(ctx.hips, (0.04, 0.04, 0.06), (-0.16 * ctx.k, -0.03, 0.03), m=cmat('black', 'plastic'), bev=0.01, name='holster_gun')


def p_gunbelt(ctx, col='leather'):
    p_belt(ctx, col, 'brass')
    p_holster(ctx, col)
    for k in range(5):
        cyl(ctx.hips, 0.008, 0.035, (0.05 + k * 0.025, -0.11 - (ctx.chest[1] - 0.23) / 2, 0.06), m=cmat('brass', 'metal'), seg=6, name=f'cartridge{k}', axis='Z')


def p_kneepads(ctx, col='black'):
    for side in ('R', 'L'):
        box(ctx.j['kn' + side], (0.12, 0.07, 0.1), (0, -ctx.b['leg'] * 0.8, 0.0), m=hardm(col), bev=0.025, name='kneepad' + side)


def p_stethoscope(ctx, col='black'):
    cd = ctx.chest[1]
    m = cmat(col, 'shiny')
    for sx in (-1, 1):
        cyl(ctx.spine, 0.009, 0.22, (sx * 0.055, -cd / 2 - 0.03, 0.42), rot=(0, sx * 8, 0), m=m, seg=6, name=f'steth{sx}', axis='Z')
    cyl(ctx.spine, 0.02, 0.012, (0.05, -cd / 2 - 0.035, 0.3), m=cmat('steel', 'metal'), seg=10, name='steth_head', axis='Y')


def p_lanyard(ctx, col='blue'):
    cd = ctx.chest[1]
    for sx in (-1, 1):
        box(ctx.spine, (0.012, 0.01, 0.2), (sx * 0.04, -cd / 2 - 0.028 - (0.06 if ctx.b.get('belly') else 0), 0.42), (0, sx * 12, 0), m=wearm(col), bev=0.002, name=f'lanyard{sx}')
    box(ctx.spine, (0.06, 0.012, 0.08), (0, -cd / 2 - 0.03 - (0.06 if ctx.b.get('belly') else 0), 0.28), m=cmat('white', 'plastic'), bev=0.004, name='badge')


def p_backpack(ctx, col='olive', col2=None, size='normal'):
    cw, cd, ch = ctx.chest
    m = wearm(col)
    s = {'normal': 1.0, 'big': 1.35, 'small': 0.75}[size]
    box(ctx.spine, (cw * 0.75 * min(s, 1.15), 0.15 * s, 0.36 * s), (0, cd / 2 + 0.075 * s + 0.01, 0.32 + (s - 1) * 0.12), m=m, bev=0.04, name='backpack')
    box(ctx.spine, (cw * 0.6, 0.05, 0.12), (0, cd / 2 + 0.15 * s + 0.02, 0.25), m=wearm(col2 or col), bev=0.02, name='backpack_pocket')
    for sx in (-1, 1):
        box(ctx.spine, (0.04, cd + 0.03, 0.04), (sx * cw * 0.3, 0, 0.5), m=m, bev=0.01, name=f'pack_strap{sx}')
    if size == 'big':  # a bedroll on top
        cyl(ctx.spine, 0.07, cw * 0.85, (0, cd / 2 + 0.11, 0.62), m=wearm(col2 or 'khaki'), seg=12, name='bedroll', axis='X')


def p_radiopack(ctx, col='olive'):
    p_backpack(ctx, col, 'darkgrey')
    cd = ctx.chest[1]
    cyl(ctx.spine, 0.008, 0.6, (0.12, cd / 2 + 0.1, 0.8), rot=(-8, 0, 0), m=cmat('black', 'plastic'), seg=6, name='radio_antenna', axis='Z')
    box(ctx.spine, (0.08, 0.02, 0.05), (-0.08, cd / 2 + 0.17, 0.4), m=cmat('black', 'plastic'), bev=0.005, name='radio_dial')


def p_lifepack(ctx, col='white', col2='orange'):
    """An astronaut's life-support pack."""
    cw, cd, ch = ctx.chest
    m = cmat(col, 'plastic')
    box(ctx.spine, (cw * 0.95, 0.2, 0.5), (0, cd / 2 + 0.11, 0.33), m=m, bev=0.05, name='lifepack')
    for sx in (-1, 1):
        cyl(ctx.spine, 0.05, 0.4, (sx * 0.1, cd / 2 + 0.2, 0.33), m=cmat('lightgrey', 'dull_metal'), seg=12, name=f'tank{sx}', axis='Z')
    box(ctx.spine, (0.12, 0.03, 0.08), (0, -cd / 2 - 0.07, 0.32), m=cmat(col2, 'plastic'), bev=0.01, name='chest_panel')
    for k, c in enumerate(((1, 0.2, 0.1), (0.2, 1, 0.3), (0.3, 0.6, 1))):
        box(ctx.spine, (0.02, 0.01, 0.02), (-0.035 + k * 0.035, -cd / 2 - 0.087, 0.34), m=glowm(c, 4.0), bev=0.003, name=f'panel_light{k}')


def p_satchel(ctx, col='leather', side='L'):
    sx = 1 if side == 'L' else -1
    m = hardm(col)
    box(ctx.hips, (0.08, 0.22, 0.18), (sx * 0.2 * ctx.k, 0.0, 0.0), m=m, bev=0.02, name='satchel')
    box(ctx.spine, (0.04, ctx.chest[1] + 0.05, 0.7), (0, 0, 0.27), (0, sx * 40, 0), m=m, bev=0.008, name='satchel_strap')


def p_medbag(ctx, col='darkgreen', col2='white'):
    p_satchel(ctx, col, 'L')
    box(ctx.hips, (0.09, 0.07, 0.07), (0.2 * ctx.k, -0.0, 0.03), m=wearm(col2), bev=0.008, name='medbag_mark')


def p_cloak(ctx, col='red', col2=None, length='long'):
    """A cloak from the shoulders down the back."""
    cw, cd, ch = ctx.chest
    m = wearm(col)
    L = {'long': 0.95, 'short': 0.55, 'full': 1.3}[length]
    cone(ctx.spine, cw * 0.62, cw * 0.62 + L * 0.18, L, (0, cd / 2 + 0.04, 0.53), m, 'cloak', sy=0.14, rot=(5, 0, 0))
    box(ctx.spine, (cw + 0.1, cd + 0.08, 0.05), (0, 0.0, 0.52), m=m, bev=0.02, name='cloak_shoulders')
    if col2:
        ball(ctx.spine, 0.03, (-cw * 0.35, -cd / 2 - 0.03, 0.49), m=cmat(col2, 'metal'), name='cloak_pin')


def p_cape(ctx, col='red', col2=None):
    """A long royal cape to the ground with a collar (ermine if col2 is white)."""
    cw, cd, ch = ctx.chest
    cone(ctx.spine, cw * 0.6, cw * 0.95, 1.4, (0, cd / 2 + 0.05, 0.53), wearm(col), 'cape', sy=0.2, rot=(4, 0, 0))
    cyl(ctx.spine, cw * 0.55, 0.08, (0, 0.0, 0.53), m=wearm(col2 or col), seg=16, name='cape_collar', axis='Z').scale = (1, 0.75, 1)
    if col2 in ('whitefur', 'white'):
        for k in range(4):
            ball(ctx.spine, 0.012, (-0.12 + k * 0.08, -cd / 2 - 0.04, 0.53), m=cmat('black', 'cloth'), name=f'ermine{k}')


def p_scarf(ctx, col='red'):
    cd = ctx.chest[1]
    m = wearm(col)
    cyl(ctx.spine, 0.1, 0.07, (0, 0, 0.53), m=m, seg=14, name='scarf', axis='Z')
    box(ctx.spine, (0.06, 0.02, 0.22), (-0.06, -cd / 2 - 0.02, 0.42), m=m, bev=0.01, name='scarf_end')


def p_shawl(ctx, col='lilac', size='normal'):
    """A shawl or blanket over the shoulders and back."""
    cw, cd, ch = ctx.chest
    m = wearm(col)
    big = size == 'big'
    box(ctx.spine, (cw + 0.12 + (0.05 if big else 0), cd + 0.12, 0.08), (0, 0.0, 0.5), m=m, bev=0.035, name='shawl_top')
    box(ctx.spine, (cw + 0.1 + (0.05 if big else 0), 0.05, 0.42 if big else 0.3), (0, cd / 2 + 0.05, 0.3 if big else 0.36), m=m, bev=0.02, name='shawl_back')
    for side, sx in (('R', -1), ('L', 1)):
        ball(ctx.j['sh' + side], 0.1 if big else 0.085, (sx * 0.02, 0, 0.0), scale=(1.1, 1.2, 0.9), m=m, name='shawl_sh' + side)
        if big:
            box(ctx.spine, (0.12, 0.05, 0.36), (sx * 0.1, -cd / 2 - 0.04, 0.32), m=m, bev=0.02, name=f'blanket_front{sx}')


def p_poncho(ctx, col='brown', col2=None):
    m = wearm(col)
    cw = ctx.chest[0]
    cone(ctx.spine, 0.12, cw * 0.95, 0.42, (0, 0, 0.56), m, 'poncho', sy=0.72)
    if col2:
        cone(ctx.spine, cw * 0.86, cw * 0.88, 0.05, (0, 0, 0.3), wearm(col2), 'poncho_band', sy=0.75)


def p_bandolier(ctx, col='leather', col2='brass'):
    m = hardm(col)
    box(ctx.spine, (0.07, ctx.chest[1] + 0.07, 0.62), (0, 0, 0.32), (0, 38, 0), m=m, bev=0.01, name='bandolier')
    for k in range(5):
        t = -0.2 + k * 0.1
        box(ctx.spine, (0.022, 0.02, 0.05), (-t * 0.62, -ctx.chest[1] / 2 - 0.045, 0.32 + t * 0.78), (0, 38, 0), m=cmat(col2, 'metal'), bev=0.004, name=f'band_round{k}')


def p_grenades(ctx, col='olive'):
    cd = ctx.chest[1]
    for k, x in enumerate((-0.13, -0.05, 0.05, 0.13)):
        ball(ctx.spine, 0.035, (x, -cd / 2 - 0.07, 0.42), scale=(1, 1, 1.25), m=cmat(col, 'dull_metal'), name=f'grenade{k}')


def p_plate(ctx, col='steel'):
    """Plate armour: breastplate, fauld, pauldrons, couters, vambraces, cuisses, poleyns, greaves."""
    m = cmat(col, 'metal')
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw + 0.05, cd + 0.07, 0.36), (0, 0, 0.35), m=m, bev=0.06, name='breastplate')
    box(ctx.spine, (cw - 0.02, cd + 0.05, 0.12), (0, 0, 0.12), m=m, bev=0.03, name='fauld')
    for side, sx in (('R', -1), ('L', 1)):
        ball(ctx.j['sh' + side], 0.11, (sx * 0.02, 0, 0.01), scale=(1.2, 1.15, 0.8), m=m, name='pauldron' + side)
        ball(ctx.j['el' + side], 0.05, (0, 0, 0), m=m, name='couter' + side)
        box(ctx.j['el' + side], (0.1, 0.1, 0.18), (0, 0, -0.14), m=m, bev=0.03, name='vambrace' + side)
        box(ctx.j['hip' + side], (0.17, 0.17, 0.26), (0, -0.01, -0.18), m=m, bev=0.04, name='cuisse' + side)
        ball(ctx.j['kn' + side], 0.065, (0, -0.03, 0), scale=(1.0, 1.0, 0.9), m=m, name='poleyn' + side)
        box(ctx.j['kn' + side], (0.13, 0.13, 0.3), (0, -0.005, -0.19), m=m, bev=0.035, name='greave' + side)


def p_cuirass(ctx, col='bronze', col2=None):
    """A shaped breastplate (bronze, leather or linen)."""
    m = cmat(col, 'metal') if is_metal(col) else hardm(col) if col in ('leather', 'saddle', 'brown', 'darkbrown', 'black') else wearm(col)
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw + 0.04, cd + 0.06, 0.4), (0, 0, 0.31), m=m, bev=0.06, name='cuirass')
    for sx in (-1, 1):
        ball(ctx.spine, 0.075, (sx * 0.085, -cd / 2 - 0.0, 0.4), scale=(1.0, 0.45, 0.75), m=m, name=f'pec{sx}')
    if col2:
        box(ctx.spine, (cw + 0.05, cd + 0.07, 0.04), (0, 0, 0.13), m=wearm(col2), bev=0.01, name='cuirass_band')


def p_shoulderguards(ctx, col='linen'):
    """Flat guards over the shoulders (linen armour)."""
    m = wearm(col)
    for side, sx in (('R', -1), ('L', 1)):
        box(ctx.spine, (0.14, ctx.chest[1] + 0.08, 0.04), (sx * 0.13, 0, 0.53), m=m, bev=0.01, name='shoulder_guard' + side)


def p_segmentata(ctx, col='steel', col2='leather'):
    """Overlapping steel bands round the chest and over the shoulders."""
    m = cmat(col, 'metal')
    cw, cd, ch = ctx.chest
    for k in range(5):
        box(ctx.spine, (cw + 0.05 - k * 0.006, cd + 0.065 - k * 0.004, 0.075), (0, 0, 0.12 + k * 0.07), m=m, bev=0.02, name=f'band{k}')
    for side, sx in (('R', -1), ('L', 1)):
        for k in range(3):
            box(ctx.j['sh' + side], (0.13, 0.15, 0.04), (sx * 0.01, 0, 0.04 - k * 0.04), (0, sx * (10 + k * 12), 0), m=m, bev=0.012, name=f'sh_band{side}{k}')
    p_belt(ctx, col2, 'brass')
    for k, x in enumerate((-0.06, -0.02, 0.02, 0.06)):
        box(ctx.hips, (0.018, 0.012, 0.22), (x, -0.13, -0.07), m=hardm(col2), bev=0.003, name=f'apron_strap{k}')


def p_mail(ctx, col='iron', length='knee'):
    """A mail shirt: the torso and short sleeves in mail, a mail skirt."""
    m = cmat(col, 'dull_metal')
    body_box(ctx, m, 'mail', grow=0.035, z0=0.0, z1=0.52)
    L = {'knee': 0.4, 'short': 0.24}[length]
    skirt(ctx, m, L, 0.24, z=0.1, rt=0.2, sy=0.82, name='mail_skirt')
    for side in ('R', 'L'):
        cyl(ctx.j['sh' + side], ctx.b['arm'] * 1.3, 0.2, (0, 0, -0.08), m=m, seg=12, name='mail_sleeve' + side, axis='Z')


def p_scale(ctx, col='bronze', col2=None):
    """Scale armour: a coat of small overlapping plates."""
    m = cmat(col, 'metal')
    cw, cd, ch = ctx.chest
    body_box(ctx, m, 'scale_body', grow=0.045, z0=0.0, z1=0.52)
    dark = cmat(tuple(v * 0.45 for v in colour(col)), 'metal')
    for k in range(6):
        box(ctx.spine, (cw + 0.055, cd + 0.075, 0.012), (0, 0, 0.06 + k * 0.08), m=dark, bev=0.003, name=f'scale_row{k}')
    skirt(ctx, m, 0.36, 0.24, z=0.1, rt=0.2, sy=0.82, name='scale_skirt')


def p_lamellar(ctx, col='crimson', col2='black'):
    """Laced lamellar armour: a chest of laced bands, a skirt of plates, big flat shoulder plates."""
    m, d = cmat(col, 'shiny'), wearm(col2)
    cw, cd, ch = ctx.chest
    body_box(ctx, m, 'do', grow=0.06, z0=0.06, z1=0.5)
    for k in range(5):
        box(ctx.spine, (cw + 0.065, cd + 0.075, 0.012), (0, 0, 0.1 + k * 0.08), m=d, bev=0.003, name=f'lace{k}')
    for k in range(4):
        a = math.radians(-135 + k * 90)
        box(ctx.hips, (0.17, 0.04, 0.26), (math.cos(a) * 0.15 * ctx.k, math.sin(a) * 0.12, -0.08), (0, 0, math.degrees(a) + 90), m=m, bev=0.012, name=f'kusazuri{k}')
    for side, sx in (('R', -1), ('L', 1)):
        box(ctx.j['sh' + side], (0.03, 0.17, 0.22), (sx * 0.1, 0, -0.09), (0, sx * -12, 0), m=m, bev=0.01, name='sode' + side)
        box(ctx.j['sh' + side], (0.034, 0.175, 0.012), (sx * 0.1, 0, -0.05), (0, sx * -12, 0), m=d, bev=0.002, name='sode_lace' + side)


def p_kamishimo(ctx, col='navy'):
    """Stiff winged shoulders over a formal robe."""
    m = wearm(col)
    cw, cd, ch = ctx.chest
    for sx in (-1, 1):
        box(ctx.spine, (0.26, cd + 0.06, 0.025), (sx * (cw / 2 - 0.02), 0, 0.545), (0, sx * -10, 0), m=m, bev=0.006, name=f'kata{sx}')
    box(ctx.spine, (cw + 0.04, cd + 0.05, 0.4), (0, 0, 0.3), m=m, bev=0.03, name='kamishimo_body')


def p_pteruges(ctx, col='linen'):
    """Strips hanging from the waist (Greek and Roman armour)."""
    m = wearm(col)
    for k in range(9):
        a = math.radians(-90 + (k - 4) * 26)
        box(ctx.hips, (0.06, 0.03, 0.26), (math.cos(a) * 0.17 * ctx.k, math.sin(a) * 0.12, -0.06), (0, 0, math.degrees(a) + 90), m=m, bev=0.008, name=f'pteruge{k}')
    for k in range(5):
        a = math.radians(90 + (k - 2) * 30)
        box(ctx.hips, (0.06, 0.03, 0.24), (math.cos(a) * 0.17 * ctx.k, math.sin(a) * 0.12, -0.05), (0, 0, math.degrees(a) + 90), m=m, bev=0.008, name=f'pteruge_b{k}')


def p_kilt(ctx, col='linen', length='knee'):
    """A short skirt: a kilt, a tunic's hem, a wrap."""
    L, rb = {'knee': (0.46, 0.24), 'short': (0.32, 0.22), 'long': (0.66, 0.28)}[length]
    skirt(ctx, wearm(col), L, rb, z=0.08, rt=0.18, sy=0.82, name='kilt')


def p_tiers(ctx, col='cream', n='3'):
    """A tiered fleece skirt (Mesopotamian kaunakes)."""
    m = wearm(col)
    dark = cmat(tuple(v * 0.7 for v in colour(col)), 'rough')
    for k in range(int(n)):
        cone(ctx.hips, 0.19 * ctx.k + k * 0.02, 0.24 * ctx.k + k * 0.025, 0.26, (0, 0, 0.07 - k * 0.22), m if k % 2 == 0 else dark, f'tier{k}', sy=0.82)
    if int(n) >= 3:
        ctx.robe = True


def p_loincloth(ctx, col='fur'):
    m = wearm(col)
    box(ctx.hips, (0.32 * ctx.k, 0.22, 0.12), (0, 0, 0.0), m=m, bev=0.02, name='loin_wrap')
    box(ctx.hips, (0.18, 0.03, 0.3), (0, -0.11, -0.12), m=m, bev=0.01, name='loin_front')
    box(ctx.hips, (0.2, 0.03, 0.28), (0, 0.11, -0.11), m=m, bev=0.01, name='loin_back')


def p_greaves(ctx, col='bronze', side='both'):
    m = cmat(col, 'metal') if is_metal(col) else hardm(col)
    for s in (('R', 'L') if side == 'both' else (side,)):
        box(ctx.j['kn' + s], (0.12, 0.12, 0.3), (0, -0.01, -0.18), m=m, bev=0.035, name='greave' + s)


def p_bracers(ctx, col='leather'):
    m = cmat(col, 'metal') if is_metal(col) else hardm(col)
    for side in ('R', 'L'):
        box(ctx.j['el' + side], (0.1, 0.1, 0.16), (0, 0, -0.14), m=m, bev=0.025, name='bracer' + side)


def p_armbands(ctx, col='gold'):
    m = cmat(col, 'metal')
    for side in ('R', 'L'):
        cyl(ctx.j['sh' + side], ctx.b['arm'] * 1.15, 0.03, (0, 0, -0.17), m=m, seg=12, name='armband_up' + side, axis='Z')
        cyl(ctx.j['el' + side], ctx.b['arm'] * 0.95, 0.04, (0, 0, -0.22), m=m, seg=12, name='armband_wrist' + side, axis='Z')


def p_manica(ctx, col='bronze'):
    """An armoured right arm (gladiators)."""
    m = cmat(col, 'metal') if is_metal(col) else hardm(col)
    for k in range(4):
        cyl(ctx.j['shR'], ctx.b['arm'] * 1.3, 0.06, (0, 0, -0.04 - k * 0.07), m=m, seg=12, name=f'manica_up{k}', axis='Z')
        cyl(ctx.j['elR'], ctx.b['arm'] * 1.15, 0.06, (0, 0, -0.03 - k * 0.065), m=m, seg=12, name=f'manica_fore{k}', axis='Z')


def p_jerkin(ctx, col='leather'):
    m = hardm(col)
    body_box(ctx, m, 'jerkin', grow=0.04, z0=0.06, z1=0.5)
    skirt(ctx, m, 0.26, 0.22, z=0.08, rt=0.19, sy=0.82, name='jerkin_skirt')


def p_gambeson(ctx, col='cream'):
    """A quilted padded jacket to mid-thigh."""
    m = wearm(col)
    body_box(ctx, m, 'gambeson', grow=0.06, z0=0.02, z1=0.52)
    dark = cmat(tuple(v * 0.72 for v in colour(col)), 'cloth')
    for k in range(5):
        box(ctx.spine, (ctx.chest[0] + 0.065, ctx.chest[1] + 0.075, 0.01), (0, 0, 0.08 + k * 0.09), m=dark, bev=0.002, name=f'quilt{k}')
    skirt(ctx, m, 0.34, 0.24, z=0.08, rt=0.2, sy=0.82, name='gambeson_skirt')
    sleeves(ctx, m, thick=1.25)


def p_quiver(ctx, col='leather'):
    cd = ctx.chest[1]
    q = empty('quiver', ctx.spine, (0.08, cd / 2 + 0.07, 0.35), (0, -25, 0))
    cyl(q, 0.05, 0.42, (0, 0, 0), m=hardm(col), seg=12, name='quiver_tube', axis='Z')
    for k, (x, y) in enumerate(((-0.02, -0.01), (0.015, 0.0), (0.0, 0.02))):
        cyl(q, 0.006, 0.12, (x, y, 0.26), m=cmat('wood', 'cloth'), seg=6, name=f'arrow{k}', axis='Z')
        box(q, (0.004, 0.03, 0.05), (x, y, 0.3), m=cmat('white', 'cloth'), bev=0.001, name=f'fletch{k}')


def p_tabard(ctx, col='royal', col2=None):
    m = wearm(col)
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw * 0.72, cd + 0.1, 0.46), (0, 0, 0.3), m=m, bev=0.02, name='tabard')
    box(ctx.hips, (0.26, 0.26, 0.4), (0, 0, -0.14), m=m, bev=0.02, name='tabard_skirt')
    if col2:
        box(ctx.spine, (0.05, 0.02, 0.2), (0, -cd / 2 - 0.055, 0.34), m=wearm(col2), bev=0.005, name='tabard_badge_v')
        box(ctx.spine, (0.16, 0.02, 0.05), (0, -cd / 2 - 0.055, 0.38), m=wearm(col2), bev=0.005, name='tabard_badge_h')


def p_shoulderpads(ctx, col='darkgrey'):
    m = cmat(col, 'metal') if is_metal(col) else cmat(col, 'plastic')
    for side, sx in (('R', -1), ('L', 1)):
        ball(ctx.j['sh' + side], 0.1, (sx * 0.02, 0, 0.01), scale=(1.2, 1.15, 0.8), m=m, name='pad' + side)


def p_spikepad(ctx, col='rust'):
    """One big spiked shoulder pad on the left (raiders)."""
    m = cmat(col, 'dull_metal')
    ball(ctx.j['shL'], 0.13, (0.03, 0, 0.02), scale=(1.2, 1.15, 0.8), m=m, name='spikepad')
    for k in range(3):
        cyl(ctx.j['shL'], 0.022, 0.1, (0.04 + k * 0.035, -0.04 + k * 0.04, 0.1), rot=(0, 15, 0), m=cmat('steel', 'metal'), r2=0.002, seg=6, name=f'pad_spike{k}', axis='Z')


def p_overalls(ctx, col='denim'):
    """Bib overalls over the shirt."""
    m = wearm(col)
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw * 0.6, 0.025, 0.24), (0, -cd / 2 - 0.012 - (0.06 if ctx.b.get('belly') else 0), 0.25), m=m, bev=0.008, name='bib')
    for sx in (-1, 1):
        box(ctx.spine, (0.035, cd + 0.04, 0.03), (sx * cw * 0.25, 0, 0.5), m=m, bev=0.006, name=f'bib_strap{sx}')


def p_collar(ctx, col='gold', col2='blue'):
    """An Egyptian broad collar of coloured bands."""
    cw = ctx.chest[0]
    for k, c in enumerate((col, col2, col)):
        cyl(ctx.spine, 0.12 + k * 0.035, 0.02, (0, 0, 0.54 - k * 0.012), m=cmat(c, 'metal') if is_metal(c) else wearm(c), seg=20, name=f'collar{k}', axis='Z').scale = (cw / 0.4, 0.85, 1)


def p_necklace(ctx, col='bone'):
    m = wearm('cream' if col == 'bone' else col)
    for k in range(7):
        a = math.radians(200 + k * 20)
        cyl(ctx.spine, 0.012, 0.05, (math.cos(a) * 0.12, math.sin(a) * 0.1 - 0.02, 0.5 - abs(k - 3) * -0.0 - (0.02 if 2 <= k <= 4 else 0)), m=m, r2=0.004, seg=6, name=f'tooth{k}', axis='Z')


def p_bodypaint(ctx, col='white'):
    m = cmat(col, 'cloth')
    cd = ctx.chest[1]
    for k, z in enumerate((0.3, 0.38, 0.46)):
        box(ctx.spine, (ctx.chest[0] * 0.8, 0.012, 0.022), (0, -cd / 2 - 0.004, z), m=m, bev=0.004, name=f'paint{k}')
    for side in ('R', 'L'):
        cyl(ctx.j['sh' + side], ctx.b['arm'] * 1.05, 0.03, (0, 0, -0.12), m=m, seg=12, name='paint_arm' + side, axis='Z')


def p_epaulettes(ctx, col='gold'):
    m = cmat(col, 'metal')
    for side, sx in (('R', -1), ('L', 1)):
        box(ctx.j['sh' + side], (0.12, 0.1, 0.03), (sx * -0.02, 0, 0.065), m=m, bev=0.01, name='epaulette' + side)


def p_medals(ctx, col='multi'):
    cd = ctx.chest[1]
    for k, c in enumerate(((0.5, 0.05, 0.05), (0.05, 0.2, 0.5), (0.6, 0.45, 0.1))):
        box(ctx.spine, (0.03, 0.01, 0.02), (0.07 + k * 0.032, -cd / 2 - 0.012, 0.42), m=cmat(c, 'cloth'), bev=0.003, name=f'ribbon{k}')


def p_armband(ctx, col='white'):
    cyl(ctx.j['shL'], ctx.b['arm'] * 1.2, 0.06, (0, 0, -0.14), m=wearm(col), seg=12, name='armband', axis='Z')


def p_harness(ctx, col='black'):
    m = hardm(col)
    cd = ctx.chest[1]
    for sx in (-1, 1):
        box(ctx.spine, (0.045, cd + 0.05, 0.5), (sx * 0.1, 0, 0.28), m=m, bev=0.008, name=f'harness{sx}')
    box(ctx.spine, (ctx.chest[0] + 0.05, cd + 0.05, 0.04), (0, 0, 0.32), m=m, bev=0.008, name='harness_belt')


def p_ghillie(ctx, col='moss', col2='drab'):
    """Shaggy strips of cloth over the shoulders, back and head."""
    import random
    rnd = random.Random(7)
    ms = [wearm(col), wearm(col2), cmat(tuple(v * 0.7 for v in colour(col)), 'rough')]
    cw, cd, ch = ctx.chest
    for k in range(28):
        x = rnd.uniform(-cw / 2 - 0.05, cw / 2 + 0.05)
        y = rnd.uniform(-cd / 2 - 0.02, cd / 2 + 0.08)
        z = rnd.uniform(0.05, 0.56)
        L = rnd.uniform(0.1, 0.22)
        box(ctx.spine, (0.04, 0.03, L), (x, y if abs(x) > cw / 2 - 0.05 else max(y, cd / 2 - 0.02) if rnd.random() < 0.6 else -cd / 2 - 0.02, z), (rnd.uniform(-20, 20), rnd.uniform(-20, 20), 0),
            m=ms[k % 3], bev=0.008, name=f'strip{k}')
    for k in range(10):
        a = k / 10 * math.tau
        box(ctx.head, (0.04, 0.03, 0.12), (math.cos(a) * 0.1, math.sin(a) * 0.1 + 0.03, 0.13), (math.sin(a) * 30, -math.cos(a) * 30, 0), m=ms[k % 3], bev=0.008, name=f'head_strip{k}')
    for side in ('R', 'L'):
        for k in range(3):
            box(ctx.j['hip' + side], (0.05, 0.03, 0.16), (0.03 * (k - 1), 0.07, -0.1 - k * 0.08), m=ms[k % 3], bev=0.008, name=f'leg_strip{side}{k}')


def p_stains(ctx, col='darkred'):
    m = cmat(col, 'cloth')
    cd = ctx.chest[1]
    for k, (x, z, s) in enumerate(((-0.1, 0.35, 0.08), (0.08, 0.2, 0.1), (0.12, 0.42, 0.05), (-0.04, 0.12, 0.06))):
        box(ctx.spine, (s, 0.01, s * 0.8), (x, -cd / 2 - 0.03, z), m=m, bev=0.004, name=f'stain{k}')
    box(ctx.j['hipL'], (0.07, 0.01, 0.09), (0, -0.1, -0.2), m=m, bev=0.004, name='stain_leg')


def p_panels(ctx, col='darkgrey'):
    """Seams and joints of a synthetic body."""
    m = cmat(col, 'shiny')
    cw, cd, ch = ctx.chest
    box(ctx.spine, (0.012, cd + 0.01, 0.42), (0, 0, 0.3), m=m, bev=0.002, name='seam_mid')
    for z in (0.2, 0.42):
        box(ctx.spine, (cw + 0.01, cd + 0.01, 0.01), (0, 0, z), m=m, bev=0.002, name=f'seam{z}')
    j = cmat('gunmetal', 'metal')
    for side in ('R', 'L'):
        ball(ctx.j['el' + side], ctx.b['arm'] * 0.95, (0, 0, 0), m=j, name='elbow_joint' + side)
        ball(ctx.j['kn' + side], ctx.b['leg'] * 0.85, (0, 0, 0), m=j, name='knee_joint' + side)
        cyl(ctx.j['sh' + side], ctx.b['arm'] * 1.02, 0.012, (0, 0, -0.12), m=m, seg=12, name='arm_seam' + side, axis='Z')


def p_robotbody(ctx, col='steel', col2='gunmetal', col3='yellow'):
    """A boxy robot body over the frame: chest plate, belly, joints, accents."""
    m, d, a = cmat(col, 'dull_metal'), cmat(col2, 'metal'), cmat(col3, 'plastic')
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw + 0.06, cd + 0.08, 0.32), (0, 0, 0.37), m=m, bev=0.04, name='robot_chest')
    box(ctx.spine, (cw * 0.6, cd + 0.02, 0.18), (0, 0, 0.12), m=d, bev=0.02, name='robot_belly')
    box(ctx.spine, (0.14, 0.02, 0.08), (0, -cd / 2 - 0.045, 0.36), m=a, bev=0.01, name='robot_badge')
    box(ctx.spine, (0.05, 0.02, 0.03), (-0.07, -cd / 2 - 0.05, 0.44), m=glowm((0.2, 1.0, 0.3), 4.0), bev=0.005, name='robot_light')
    for side, sx in (('R', -1), ('L', 1)):
        ball(ctx.j['sh' + side], 0.085, (sx * 0.01, 0, 0), m=d, name='robot_sh' + side)
        ball(ctx.j['el' + side], 0.06, (0, 0, 0), m=d, name='robot_el' + side)
        ball(ctx.j['kn' + side], 0.075, (0, 0, 0), m=d, name='robot_kn' + side)
        box(ctx.j['hip' + side], (0.16, 0.16, 0.24), (0, 0, -0.2), m=m, bev=0.03, name='robot_thigh' + side)
        box(ctx.j['kn' + side], (0.13, 0.14, 0.26), (0, 0, -0.2), m=m, bev=0.03, name='robot_shin' + side)
        box(ctx.j['el' + side], (0.1, 0.1, 0.18), (0, 0, -0.13), m=m, bev=0.025, name='robot_fore' + side)


def p_cyberarm(ctx, col='chrome', col2='red'):
    """A cybernetic left arm and shoulder plate."""
    m = cmat(col, 'metal')
    j = ctx.j
    ball(j['shL'], 0.1, (0.02, 0, 0.01), scale=(1.2, 1.15, 0.85), m=m, name='cyber_shoulder')
    E.limb(j['shL'], ctx.upper, 0.075, 0.06, m, 'cyber_upper')
    ball(j['elL'], 0.058, (0, 0, 0), m=cmat('gunmetal', 'metal'), name='cyber_elbow')
    E.limb(j['elL'], ctx.fore, 0.065, 0.055, m, 'cyber_fore')
    box(j['elL'], (0.03, 0.02, 0.14), (0.05, 0, -0.14), m=glowm(colour(col2), 4.0), bev=0.005, name='cyber_glow')
    box(j['handL'], (0.065, 0.095, 0.11), (0, 0, -0.04), m=m, bev=0.02, name='cyber_hand')


def p_spacesuit(ctx, col='white', col2='orange'):
    """A bulky pressure suit over the whole body."""
    ctx.bulky = True
    m = cmat(col, 'cloth')
    a = cmat(col2, 'cloth')
    cw, cd, ch = ctx.chest
    body_box(ctx, m, 'suit_body', grow=0.1, z0=0.0, z1=0.54)
    box(ctx.hips, (0.36, 0.26, 0.18), (0, 0, 0.0), m=m, bev=0.06, name='suit_hips')
    sleeves(ctx, m, thick=1.5)
    for side in ('R', 'L'):
        E.limb(ctx.j['hip' + side], ctx.thigh, ctx.b['leg'] * 1.45, ctx.b['leg'] * 1.25, m, 'suit_thigh' + side)
        E.limb(ctx.j['kn' + side], ctx.shin * 0.8, ctx.b['leg'] * 1.25, ctx.b['leg'] * 1.15, m, 'suit_shin' + side)
        cyl(ctx.j['sh' + side], ctx.b['arm'] * 1.55, 0.04, (0, 0, -0.16), m=a, seg=12, name='suit_band' + side, axis='Z')
        box(ctx.j['an' + side], (0.15, 0.28, 0.12), (0, -0.05, -0.03), m=cmat('lightgrey', 'cloth'), bev=0.04, name='moon_boot' + side)
        box(ctx.j['hand' + side], (0.08, 0.11, 0.12), (0, 0, -0.04), m=cmat('lightgrey', 'cloth'), bev=0.03, name='suit_glove' + side)


def p_hazmat(ctx, col='yellow', col2='black'):
    """A sealed protective suit with dark boots, gloves and cuffs."""
    ctx.bulky = True
    m = cmat(col, 'plastic')
    body_box(ctx, m, 'hazmat_body', grow=0.09, z0=0.0, z1=0.54)
    box(ctx.hips, (0.35, 0.25, 0.18), (0, 0, 0.0), m=m, bev=0.06, name='hazmat_hips')
    sleeves(ctx, m, thick=1.4)
    for side in ('R', 'L'):
        E.limb(ctx.j['hip' + side], ctx.thigh, ctx.b['leg'] * 1.4, ctx.b['leg'] * 1.2, m, 'hazmat_thigh' + side)
        E.limb(ctx.j['kn' + side], ctx.shin * 0.75, ctx.b['leg'] * 1.2, ctx.b['leg'] * 1.1, m, 'hazmat_shin' + side)
        box(ctx.j['an' + side], (0.14, 0.27, 0.11), (0, -0.05, -0.035), m=cmat(col2, 'plastic'), bev=0.03, name='hazmat_boot' + side)
        box(ctx.j['hand' + side], (0.075, 0.1, 0.11), (0, 0, -0.04), m=cmat(col2, 'plastic'), bev=0.03, name='hazmat_glove' + side)
        cyl(ctx.j['el' + side], ctx.b['arm'] * 1.25, 0.04, (0, 0, -ctx.fore * 0.85), m=cmat(col2, 'plastic'), seg=12, name='hazmat_cuff' + side, axis='Z')


def p_riot(ctx, col='navy', col2='black'):
    """Riot armour: chest and back plates, shoulder, forearm, thigh and shin guards."""
    ctx.bulky = True
    m, d = cmat(col, 'plastic'), cmat(col2, 'plastic')
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw + 0.07, cd + 0.09, 0.36), (0, 0, 0.35), m=m, bev=0.05, name='riot_chest')
    for side, sx in (('R', -1), ('L', 1)):
        ball(ctx.j['sh' + side], 0.11, (sx * 0.02, 0, 0.01), scale=(1.2, 1.15, 0.85), m=m, name='riot_sh' + side)
        box(ctx.j['el' + side], (0.11, 0.11, 0.2), (0, 0, -0.13), m=d, bev=0.03, name='riot_fore' + side)
        box(ctx.j['hip' + side], (0.17, 0.17, 0.24), (0, -0.01, -0.18), m=m, bev=0.04, name='riot_thigh' + side)
        box(ctx.j['kn' + side], (0.14, 0.13, 0.32), (0, -0.01, -0.18), m=d, bev=0.035, name='riot_shin' + side)


def p_heavyarmor(ctx, col='olive', col2='charcoal'):
    """Bulky bomb-suit style armour: a huge collar, thick plates everywhere."""
    ctx.bulky = True
    m, d = cmat(col, 'cloth'), cmat(col2, 'plastic')
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw + 0.14, cd + 0.16, 0.5), (0, 0, 0.3), m=m, bev=0.08, name='heavy_body')
    box(ctx.spine, (cw * 0.7, 0.06, 0.34), (0, -cd / 2 - 0.1, 0.32), m=d, bev=0.03, name='heavy_plate')
    cyl(ctx.spine, 0.17, 0.12, (0, 0.01, 0.56), m=m, seg=18, name='heavy_collar', axis='Z')
    box(ctx.hips, (0.4, 0.3, 0.22), (0, 0, -0.02), m=m, bev=0.06, name='heavy_hips')
    box(ctx.hips, (0.22, 0.06, 0.3), (0, -0.16, -0.14), m=d, bev=0.03, name='heavy_groin')
    sleeves(ctx, m, thick=1.6)
    for side, sx in (('R', -1), ('L', 1)):
        ball(ctx.j['sh' + side], 0.14, (sx * 0.02, 0, 0.01), scale=(1.2, 1.1, 0.9), m=m, name='heavy_sh' + side)
        E.limb(ctx.j['hip' + side], ctx.thigh, ctx.b['leg'] * 1.6, ctx.b['leg'] * 1.4, m, 'heavy_thigh' + side)
        box(ctx.j['kn' + side], (0.17, 0.16, 0.36), (0, -0.01, -0.17), m=d, bev=0.04, name='heavy_shin' + side)
        box(ctx.j['an' + side], (0.16, 0.29, 0.12), (0, -0.05, -0.035), m=d, bev=0.035, name='heavy_boot' + side)


def p_power(ctx, col='slate', col2='orange'):
    """Powered armour: sleek angular plates, a backpack unit, glowing seams."""
    ctx.bulky = True
    m, a = cmat(col, 'dull_metal'), cmat(col2, 'plastic')
    d = cmat('charcoal', 'metal')
    cw, cd, ch = ctx.chest
    box(ctx.spine, (cw + 0.1, cd + 0.12, 0.36), (0, 0, 0.36), m=m, bev=0.06, name='pa_chest')
    box(ctx.spine, (0.16, 0.03, 0.12), (0, -cd / 2 - 0.07, 0.38), m=a, bev=0.015, name='pa_mark')
    box(ctx.spine, (cw * 0.7, cd + 0.06, 0.18), (0, 0, 0.12), m=d, bev=0.03, name='pa_belly')
    box(ctx.spine, (cw * 0.7, 0.14, 0.3), (0, cd / 2 + 0.1, 0.35), m=m, bev=0.04, name='pa_pack')
    for sx in (-1, 1):
        box(ctx.spine, (0.04, 0.02, 0.22), (sx * 0.09, cd / 2 + 0.18, 0.35), m=glowm((0.2, 0.7, 1.0), 3.0), bev=0.006, name=f'pa_vent{sx}')
    for side, sx in (('R', -1), ('L', 1)):
        box(ctx.j['sh' + side], (0.17, 0.19, 0.12), (sx * 0.03, 0, 0.0), (0, sx * -15, 0), m=m, bev=0.04, name='pa_sh' + side)
        box(ctx.j['sh' + side], (0.175, 0.04, 0.04), (sx * 0.03, -0.08, -0.02), (0, sx * -15, 0), m=a, bev=0.01, name='pa_sh_mark' + side)
        box(ctx.j['el' + side], (0.12, 0.12, 0.22), (0, 0, -0.13), m=m, bev=0.035, name='pa_fore' + side)
        box(ctx.j['hip' + side], (0.19, 0.19, 0.28), (0, -0.01, -0.19), m=m, bev=0.045, name='pa_thigh' + side)
        box(ctx.j['kn' + side], (0.16, 0.16, 0.34), (0, -0.01, -0.19), m=m, bev=0.04, name='pa_shin' + side)
        box(ctx.j['an' + side], (0.16, 0.3, 0.12), (0, -0.05, -0.035), m=d, bev=0.035, name='pa_boot' + side)
        box(ctx.j['hand' + side], (0.075, 0.1, 0.11), (0, 0, -0.04), m=d, bev=0.025, name='pa_glove' + side)


def p_fur(ctx, col='fur'):
    """A fur mantle round the shoulders and down the back."""
    m = wearm(col)
    cw, cd, ch = ctx.chest
    cyl(ctx.spine, cw * 0.58, 0.14, (0, 0.0, 0.52), m=m, seg=16, name='fur_mantle', axis='Z').scale = (1, 0.82, 1)
    cone(ctx.spine, cw * 0.55, cw * 0.72, 0.8, (0, cd / 2 + 0.05, 0.5), m, 'fur_cloak', sy=0.18, rot=(5, 0, 0))


def p_backbox(ctx, col='wood'):
    """A merchant's wooden carrying box on the back."""
    cw, cd, ch = ctx.chest
    m = hardm(col)
    box(ctx.spine, (cw * 0.8, 0.24, 0.55), (0, cd / 2 + 0.13, 0.36), m=m, bev=0.02, name='backbox')
    for k in range(3):
        box(ctx.spine, (cw * 0.82, 0.245, 0.012), (0, cd / 2 + 0.13, 0.17 + k * 0.17), m=hardm('darkwood'), bev=0.002, name=f'drawer{k}')


def p_banner(ctx, col='red', col2='white'):
    """A small banner on a pole on the back (Japanese foot soldiers)."""
    cd = ctx.chest[1]
    cyl(ctx.spine, 0.01, 0.9, (0, cd / 2 + 0.06, 0.75), m=hardm('darkwood'), seg=6, name='banner_pole', axis='Z')
    box(ctx.spine, (0.02, 0.2, 0.36), (0, cd / 2 + 0.06, 0.98), (0, 0, 90), m=wearm(col), bev=0.004, name='banner_cloth')
    box(ctx.spine, (0.024, 0.09, 0.09), (0, cd / 2 + 0.06, 1.0), (0, 0, 90), m=wearm(col2), bev=0.004, name='banner_mark')


def p_wristband(ctx, col='white'):
    cyl(ctx.j['elL'], ctx.b['arm'] * 0.95, 0.04, (0, 0, -ctx.fore + 0.03), m=cmat(col, 'plastic'), seg=12, name='wristband', axis='Z')


def p_number(ctx, col='black'):
    """A number patch on the chest (prisoners, test subjects)."""
    cd = ctx.chest[1]
    box(ctx.spine, (0.12, 0.012, 0.07), (0.07, -cd / 2 - 0.01, 0.4), m=cmat('white', 'cloth'), bev=0.003, name='number_patch')
    for k in range(3):
        box(ctx.spine, (0.014, 0.012, 0.04), (0.035 + k * 0.035, -cd / 2 - 0.016, 0.4), m=cmat(col, 'cloth'), bev=0.002, name=f'digit{k}')


def p_beltpouch(ctx, col='leather'):
    box(ctx.hips, (0.08, 0.06, 0.1), (0.15 * ctx.k, -0.08, -0.02), m=hardm(col), bev=0.015, name='belt_pouch')


def p_sheath(ctx, col='leather'):
    """A sword at the left hip in its scabbard."""
    m = hardm(col)
    e = empty('sheath', ctx.hips, (0.17 * ctx.k, 0.0, 0.02), (25, 0, 0))
    cyl(e, 0.025, 0.7, (0, 0, -0.35), m=m, seg=8, name='scabbard', axis='Z')
    cyl(e, 0.018, 0.14, (0, 0, 0.07), m=hardm('darkbrown'), seg=8, name='hilt_sheathed', axis='Z')
    box(e, (0.03, 0.12, 0.025), (0, 0, 0.0), m=cmat('brass', 'metal'), bev=0.006, name='guard_sheathed')


def p_bonds(ctx, col='tan'):
    """Wrists tied in front (hostages, captives)."""
    rig = ctx.rig
    b = rig.joint('bonds', ctx.spine, (0, -0.3 - (0.06 if ctx.b.get('belly') else 0), -0.1))
    box(b, (0.15, 0.08, 0.05), (0, 0, 0.0), m=wearm(col), bev=0.015, name='bond_loop')
    ctx.part('bonds', b, item=False)
    ctx.hold = ('bound',)
    ctx.hands_busy |= {'R', 'L'}


PIECES = {
    'skirt': p_skirt, 'dress': p_dress, 'robe': p_robe, 'gown': p_gown, 'labcoat': p_labcoat, 'suit': p_suit, 'waistcoat': p_waistcoat,
    'cardigan': p_cardigan, 'coat': p_coat, 'jacket': p_jacket, 'hoodie': p_hoodie, 'parka': p_parka, 'vest': p_vest, 'carrier': p_carrier,
    'hivis': p_hivis, 'stripes': p_stripes, 'apron': p_apron, 'tie': p_tie, 'bowtie': p_bowtie, 'belt': p_belt, 'sash': p_sash, 'obi': p_obi,
    'toolbelt': p_toolbelt, 'holster': p_holster, 'gunbelt': p_gunbelt, 'kneepads': p_kneepads, 'stethoscope': p_stethoscope,
    'lanyard': p_lanyard, 'backpack': p_backpack, 'radiopack': p_radiopack, 'lifepack': p_lifepack, 'satchel': p_satchel, 'medbag': p_medbag,
    'cloak': p_cloak, 'cape': p_cape, 'scarf': p_scarf, 'shawl': p_shawl, 'poncho': p_poncho, 'bandolier': p_bandolier, 'grenades': p_grenades,
    'plate': p_plate, 'cuirass': p_cuirass, 'shoulderguards': p_shoulderguards, 'segmentata': p_segmentata, 'mail': p_mail, 'scale': p_scale,
    'lamellar': p_lamellar, 'kamishimo': p_kamishimo, 'pteruges': p_pteruges, 'kilt': p_kilt, 'tiers': p_tiers, 'loincloth': p_loincloth,
    'greaves': p_greaves, 'bracers': p_bracers, 'armbands': p_armbands, 'manica': p_manica, 'jerkin': p_jerkin, 'gambeson': p_gambeson,
    'quiver': p_quiver, 'tabard': p_tabard, 'shoulderpads': p_shoulderpads, 'spikepad': p_spikepad, 'overalls': p_overalls, 'collar': p_collar,
    'necklace': p_necklace, 'bodypaint': p_bodypaint, 'epaulettes': p_epaulettes, 'medals': p_medals, 'armband': p_armband,
    'harness': p_harness, 'ghillie': p_ghillie, 'stains': p_stains, 'panels': p_panels, 'robotbody': p_robotbody, 'cyberarm': p_cyberarm,
    'spacesuit': p_spacesuit, 'hazmat': p_hazmat, 'riot': p_riot, 'heavyarmor': p_heavyarmor, 'power': p_power, 'fur': p_fur,
    'backbox': p_backbox, 'banner': p_banner, 'wristband': p_wristband, 'number': p_number, 'beltpouch': p_beltpouch, 'sheath': p_sheath,
    'bonds': p_bonds,
}


# --------------------------------------------------------------------- hats and helmets
# Head space: the head joint at the neck's top, the skull's centre at (0, 0, 0.105), face -Y.

def h_cap(ctx, col='navy', col2=None, back=None):
    h = ctx.head
    m = wearm(col)
    ball(h, 0.114, (0, 0.01, 0.15), scale=(0.95, 1.02, 0.72), m=m, name='cap')
    if back:
        box(h, (0.15, 0.1, 0.014), (0, 0.13, 0.15), (8, 0, 0), m=wearm(col2 or col), bev=0.005, name='cap_brim')
    else:
        box(h, (0.15, 0.1, 0.014), (0, -0.115, 0.165), (-8, 0, 0), m=wearm(col2 or col), bev=0.005, name='cap_brim')


def h_capback(ctx, col='red', col2=None):
    h_cap(ctx, col, col2, back=True)


def h_beret(ctx, col='maroon', col2=None):
    h = ctx.head
    ball(h, 0.12, (0.025, 0.01, 0.19), scale=(1.02, 1.0, 0.42), m=wearm(col), name='beret')
    if col2:
        box(h, (0.025, 0.01, 0.03), (-0.06, -0.1, 0.18), m=cmat(col2, 'metal'), bev=0.004, name='beret_badge')


def h_peaked(ctx, col='olive', col2='gold', col3=None):
    """A peaked cap (officers, police, naval)."""
    h = ctx.head
    m = wearm(col)
    cyl(h, 0.105, 0.06, (0, 0.0, 0.2), m=m, seg=18, name='cap_band', axis='Z')
    cyl(h, 0.135, 0.035, (0, 0.01, 0.24), m=m, r2=0.13, seg=18, name='cap_crown', axis='Z')
    box(h, (0.17, 0.1, 0.012), (0, -0.1, 0.18), (-12, 0, 0), m=cmat(col3 or 'black', 'shiny'), bev=0.004, name='cap_peak')
    cyl(h, 0.107, 0.018, (0, 0.0, 0.215), m=cmat(col2, 'metal') if is_metal(col2) else wearm(col2), seg=18, name='cap_stripe', axis='Z')
    box(h, (0.03, 0.01, 0.03), (0, -0.108, 0.225), m=cmat('gold', 'metal'), bev=0.004, name='cap_badge')


def h_helmet(ctx, col='olive', col2=None):
    """A military helmet; col2 adds goggles on the front."""
    h = ctx.head
    m = cmat(col, 'dull_metal') if col in ('darkgrey', 'charcoal', 'black', 'gunmetal') else cmat(col, 'cloth')
    ball(h, 0.13, (0, 0.01, 0.16), scale=(1.0, 1.05, 0.78), m=m, name='helmet')
    box(h, (0.26, 0.26, 0.03), (0, 0.01, 0.125), m=m, bev=0.012, name='helmet_rim')
    if col2:
        box(h, (0.15, 0.05, 0.04), (0, -0.12, 0.19), m=cmat(col2, 'glass'), bev=0.012, name='helmet_goggles')
        box(h, (0.25, 0.22, 0.02), (0, 0.0, 0.19), m=hardm('black'), bev=0.005, name='goggle_strap')


def h_combat(ctx, col='black', col2=None):
    """A modern high-cut helmet with a night-vision mount (col2 lenses: green)."""
    h = ctx.head
    m = cmat(col, 'plastic')
    ball(h, 0.125, (0, 0.012, 0.165), scale=(1.0, 1.05, 0.8), m=m, name='combat_helmet')
    for sx in (-1, 1):
        box(h, (0.02, 0.08, 0.04), (sx * 0.115, 0.0, 0.17), m=hardm('darkgrey'), bev=0.006, name=f'rail{sx}')
    if col2:
        box(h, (0.08, 0.06, 0.05), (0, -0.12, 0.24), m=hardm('darkgrey'), bev=0.01, name='nvg_mount')
        for sx in (-1, 1):
            cyl(h, 0.022, 0.08, (sx * 0.03, -0.15, 0.2), m=hardm('black'), seg=10, name=f'nvg{sx}', axis='Y')
            cyl(h, 0.016, 0.01, (sx * 0.03, -0.19, 0.2), m=glowm(colour(col2), 3.0), seg=10, name=f'nvg_lens{sx}', axis='Y')


def h_hardhat(ctx, col='yellow', lamp=None):
    h = ctx.head
    m = cmat(col, 'plastic')
    ball(h, 0.125, (0, 0.01, 0.165), scale=(0.98, 1.05, 0.72), m=m, name='hardhat')
    box(h, (0.24, 0.3, 0.018), (0, -0.01, 0.14), m=m, bev=0.008, name='hardhat_brim')
    box(h, (0.03, 0.24, 0.035), (0, 0.0, 0.25), m=m, bev=0.01, name='hardhat_ridge')
    if lamp:
        cyl(h, 0.03, 0.04, (0, -0.13, 0.19), m=glowm((1, 0.9, 0.6), 6.0), seg=12, name='lamp', axis='Y')


def h_hood(ctx, col='forest', pointed=None):
    h = ctx.head
    m = wearm(col)
    ball(h, 0.128, (0, 0.03, 0.12), scale=(0.95, 1.05, 1.12), m=m, name='hood')
    if pointed:
        cyl(h, 0.09, 0.22, (0, 0.03, 0.3), rot=(-15, 0, 0), m=m, r2=0.005, seg=12, name='hood_point', axis='Z')
    else:
        cyl(h, 0.08, 0.14, (0, 0.11, 0.2), rot=(-60, 0, 0), m=m, r2=0.01, seg=10, name='hood_tip', axis='Z')
    box(h, (0.26, 0.2, 0.1), (0, 0.05, -0.04), m=m, bev=0.04, name='hood_drape')
    box(h, (0.17, 0.03, 0.2), (0, -0.075, 0.1), m=cmat((0.01, 0.01, 0.01), 'cloth'), bev=0.02, name='hood_shadow') if pointed == 'dark' else None


def h_cowl(ctx, col='brown'):
    """A hood lying down round the neck."""
    box(ctx.head, (0.24, 0.14, 0.1), (0, 0.07, -0.03), m=wearm(col), bev=0.045, name='cowl')


def h_greathelm(ctx, col='steel', col2=None):
    h = ctx.head
    m = cmat(col, 'metal')
    cyl(h, 0.125, 0.27, (0, 0.0, 0.11), m=m, seg=18, name='greathelm', axis='Z')
    ball(h, 0.125, (0, 0.0, 0.245), scale=(1.0, 1.0, 0.45), m=m, name='greathelm_top')
    box(h, (0.17, 0.03, 0.02), (0, -0.124, 0.13), m=cmat('black', 'shiny'), bev=0.004, name='visor_slit')
    box(h, (0.02, 0.03, 0.2), (0, -0.126, 0.08), m=m, bev=0.006, name='helm_ridge')
    if col2:
        cyl(h, 0.03, 0.14, (0, 0.0, 0.33), m=wearm(col2), r2=0.05, seg=10, name='helm_plume', axis='Z')


def h_sallet(ctx, col='steel', col2='red'):
    """A rounded helmet with a tail and a plume."""
    h = ctx.head
    m = cmat(col, 'metal')
    ball(h, 0.13, (0, 0.02, 0.15), scale=(1.0, 1.1, 0.9), m=m, name='sallet')
    box(h, (0.18, 0.1, 0.05), (0, 0.11, 0.08), (15, 0, 0), m=m, bev=0.02, name='sallet_tail')
    box(h, (0.2, 0.03, 0.03), (0, -0.11, 0.13), m=cmat('black', 'shiny'), bev=0.005, name='sallet_slit')
    if col2:
        cyl(h, 0.04, 0.2, (0, 0.02, 0.33), rot=(-25, 0, 0), m=wearm(col2), r2=0.06, seg=10, name='plume', axis='Z')


def h_kettle(ctx, col='iron'):
    """A kettle hat: a dome with a wide brim."""
    h = ctx.head
    m = cmat(col, 'dull_metal')
    ball(h, 0.12, (0, 0.01, 0.16), scale=(1.0, 1.0, 0.82), m=m, name='kettle')
    cyl(h, 0.19, 0.02, (0, 0.01, 0.15), m=m, r2=0.16, seg=20, name='kettle_brim', axis='Z')


def h_nasal(ctx, col='iron', col2=None):
    """A rounded helmet with a nose guard (Vikings, Normans)."""
    h = ctx.head
    m = cmat(col, 'dull_metal')
    ball(h, 0.122, (0, 0.01, 0.16), scale=(0.98, 1.02, 0.95), m=m, name='nasal_helm')
    box(h, (0.03, 0.02, 0.1), (0, -0.112, 0.12), m=m, bev=0.006, name='nasal')
    cyl(h, 0.123, 0.025, (0, 0.01, 0.15), m=cmat(col2 or col, 'dull_metal'), seg=18, name='helm_band', axis='Z')


def h_horned(ctx, col='bronze'):
    """A Bronze Age helmet with two curving horns."""
    h = ctx.head
    m = cmat(col, 'metal')
    ball(h, 0.122, (0, 0.01, 0.16), scale=(0.98, 1.02, 0.9), m=m, name='horned_helm')
    cyl(h, 0.123, 0.025, (0, 0.01, 0.14), m=m, seg=18, name='horned_band', axis='Z')
    for sx in (-1, 1):
        p0 = Vector((sx * 0.1, 0.0, 0.2))
        p1 = p0 + Vector((sx * 0.1, -0.02, 0.08))
        p2 = p1 + Vector((sx * 0.02, -0.04, 0.12))
        rod(h, p0, p1, 0.025, m=m, r2=0.018, seg=8, name=f'horn_a{sx}')
        rod(h, p1, p2, 0.018, m=m, r2=0.004, seg=8, name=f'horn_b{sx}')


def h_crested(ctx, col='bronze', col2='red', cross=None):
    """A bronze helmet with cheek guards and a crest (front to back, or across for officers)."""
    h = ctx.head
    m = cmat(col, 'metal')
    ball(h, 0.125, (0, 0.01, 0.14), scale=(0.95, 1.05, 1.0), m=m, name='helm_dome')
    for sx in (-1, 1):
        box(h, (0.03, 0.1, 0.12), (sx * 0.095, -0.035, 0.06), (0, sx * -6, 0), m=m, bev=0.015, name=f'cheek{sx}')
    box(h, (0.18, 0.1, 0.1), (0, 0.07, 0.07), m=m, bev=0.03, name='neck_guard')
    crest = wearm(col2)
    if cross:
        box(h, (0.3, 0.04, 0.1), (0, 0.0, 0.3), m=crest, bev=0.015, name='crest_cross')
    else:
        box(h, (0.035, 0.24, 0.1), (0, 0.04, 0.31), m=crest, bev=0.015, name='crest')
        box(h, (0.03, 0.12, 0.14), (0, 0.16, 0.22), (20, 0, 0), m=crest, bev=0.015, name='crest_tail')
    box(h, (0.02, 0.02, 0.07), (0, -0.0, 0.26), m=m, bev=0.005, name='crest_post')


def h_galea(ctx, col='steel', col2=None, cross=None):
    """A Roman helmet: dome, brow ridge, neck guard, cheek pieces; optional crest."""
    h = ctx.head
    m = cmat(col, 'metal')
    ball(h, 0.122, (0, 0.01, 0.16), scale=(0.97, 1.03, 0.9), m=m, name='galea')
    box(h, (0.22, 0.04, 0.02), (0, -0.1, 0.19), m=cmat('brass', 'metal'), bev=0.006, name='brow_ridge')
    box(h, (0.22, 0.12, 0.03), (0, 0.11, 0.1), (-25, 0, 0), m=m, bev=0.01, name='neck_flare')
    for sx in (-1, 1):
        box(h, (0.025, 0.08, 0.11), (sx * 0.098, -0.03, 0.07), m=cmat('brass', 'metal'), bev=0.012, name=f'cheek{sx}')
    if col2:
        if cross:
            box(h, (0.32, 0.04, 0.09), (0, 0.0, 0.29), m=wearm(col2), bev=0.015, name='crest_cross')
        else:
            box(h, (0.035, 0.22, 0.08), (0, 0.02, 0.29), m=wearm(col2), bev=0.015, name='crest')


def h_conical(ctx, col='bronze', col2=None):
    """A pointed helmet (Mesopotamia, ancient armies), optional cheek flaps."""
    h = ctx.head
    m = cmat(col, 'metal') if is_metal(col) else hardm(col)
    cyl(h, 0.125, 0.22, (0, 0.01, 0.25), m=m, r2=0.012, seg=16, name='cone_helm', axis='Z')
    if col2:
        for sx in (-1, 1):
            box(h, (0.02, 0.09, 0.1), (sx * 0.1, 0.0, 0.08), m=hardm(col2), bev=0.01, name=f'flap{sx}')


def h_kabuto(ctx, col='black', col2='gold'):
    """A ridged helmet with a wide flared neck guard and a front crest."""
    h = ctx.head
    m = cmat(col, 'shiny')
    ball(h, 0.13, (0, 0.01, 0.17), scale=(1.0, 1.05, 0.85), m=m, name='kabuto')
    for k in range(3):
        cone(h, 0.15 + k * 0.035, 0.19 + k * 0.035, 0.05, (0, 0.04, 0.15 - k * 0.045), m, f'shikoro{k}', sy=0.95)
    box(h, (0.24, 0.05, 0.02), (0, -0.12, 0.17), m=m, bev=0.006, name='visor_brim')
    for sx in (-1, 1):
        prism(h, [(0.0, 0.0), (0.03, 0.0), (0.09, 0.16), (0.06, 0.17)], 0.01, (sx * 0.02, -0.13, 0.2), (0, 0, -90 * sx), cmat(col2, 'metal'), bev=0.002, name=f'crest_horn{sx}')
    box(h, (0.04, 0.012, 0.05), (0, -0.135, 0.21), m=cmat(col2, 'metal'), bev=0.005, name='crest_badge')


def h_jingasa(ctx, col='black', col2=None):
    """A shallow conical lacquered hat (foot soldiers)."""
    h = ctx.head
    cyl(h, 0.22, 0.09, (0, 0.01, 0.23), m=cmat(col, 'shiny'), r2=0.02, seg=18, name='jingasa', axis='Z')
    if col2:
        box(h, (0.05, 0.012, 0.04), (0, -0.17, 0.215), (-22, 0, 0), m=cmat(col2, 'metal'), bev=0.004, name='jingasa_mark')


def h_kasa(ctx, col='straw'):
    """A wide woven conical straw hat."""
    cyl(ctx.head, 0.27, 0.13, (0, 0.01, 0.23), m=cmat(col, 'rough'), r2=0.015, seg=18, name='kasa', axis='Z')


def h_straw(ctx, col='straw', col2=None):
    """A straw hat with a wide brim."""
    h = ctx.head
    m = cmat(col, 'rough')
    cyl(h, 0.105, 0.1, (0, 0.0, 0.23), m=m, r2=0.095, seg=16, name='straw_crown', axis='Z')
    cyl(h, 0.23, 0.015, (0, 0.0, 0.18), m=m, seg=20, name='straw_brim', axis='Z')
    if col2:
        cyl(h, 0.107, 0.025, (0, 0.0, 0.2), m=wearm(col2), seg=16, name='hat_band', axis='Z')


def h_cowboy(ctx, col='brown', col2=None):
    h = ctx.head
    m = hardm(col) if col in ('brown', 'leather', 'black', 'darkbrown', 'saddle', 'tan') else wearm(col)
    cyl(h, 0.105, 0.11, (0, 0.0, 0.24), m=m, r2=0.09, seg=16, name='cowboy_crown', axis='Z')
    box(h, (0.03, 0.15, 0.03), (0, 0.0, 0.3), m=m, bev=0.012, name='crown_dent')
    b = cyl(h, 0.22, 0.015, (0, 0.0, 0.185), m=m, seg=20, name='cowboy_brim', axis='Z')
    b.scale = (1.0, 0.85, 1.0)
    for sx in (-1, 1):
        box(h, (0.09, 0.2, 0.012), (sx * 0.18, 0.0, 0.205), (0, sx * -25, 0), m=m, bev=0.004, name=f'brim_curl{sx}')
    if col2:
        cyl(h, 0.107, 0.025, (0, 0.0, 0.205), m=wearm(col2), seg=16, name='hat_band', axis='Z')


def h_fedora(ctx, col='grey', col2='black'):
    h = ctx.head
    m = wearm(col)
    cyl(h, 0.105, 0.1, (0, 0.0, 0.24), m=m, r2=0.085, seg=16, name='fedora_crown', axis='Z')
    box(h, (0.025, 0.12, 0.025), (0, 0.0, 0.29), m=m, bev=0.01, name='fedora_dent')
    cyl(h, 0.165, 0.014, (0, 0.0, 0.19), m=m, seg=20, name='fedora_brim', axis='Z')
    cyl(h, 0.107, 0.025, (0, 0.0, 0.205), m=wearm(col2), seg=16, name='fedora_band', axis='Z')


def h_flatcap(ctx, col='tweed'):
    h = ctx.head
    m = wearm(col)
    ball(h, 0.118, (0, -0.005, 0.18), scale=(0.98, 1.05, 0.5), m=m, name='flatcap')
    box(h, (0.17, 0.08, 0.014), (0, -0.115, 0.165), (-14, 0, 0), m=m, bev=0.005, name='flatcap_peak')


def h_beanie(ctx, col='charcoal'):
    h = ctx.head
    ball(h, 0.116, (0, 0.012, 0.15), scale=(0.95, 1.02, 0.86), m=wearm(col), name='beanie')
    cyl(h, 0.112, 0.04, (0, 0.012, 0.14), m=wearm(col), seg=16, name='beanie_cuff', axis='Z')


def h_bandana(ctx, col='red'):
    h = ctx.head
    m = wearm(col)
    ball(h, 0.113, (0, 0.015, 0.145), scale=(0.95, 1.03, 0.8), m=m, name='bandana')
    box(h, (0.05, 0.08, 0.04), (0, 0.11, 0.12), m=m, bev=0.015, name='bandana_knot')
    box(h, (0.03, 0.03, 0.1), (0.02, 0.12, 0.06), (0, 15, 0), m=m, bev=0.008, name='bandana_tail')


def h_headscarf(ctx, col='rose'):
    """A scarf over the hair, tied under the chin."""
    h = ctx.head
    m = wearm(col)
    ball(h, 0.122, (0, 0.02, 0.125), scale=(0.95, 1.03, 1.05), m=m, name='headscarf')
    box(h, (0.2, 0.08, 0.14), (0, 0.06, 0.02), m=m, bev=0.04, name='headscarf_back')
    for sx in (-1, 1):
        box(h, (0.03, 0.06, 0.12), (sx * 0.095, -0.04, 0.06), m=m, bev=0.012, name=f'headscarf_side{sx}')


def h_headcloth(ctx, col='linen', col2=None):
    """A cloth head covering hanging behind (Egyptian, desert)."""
    h = ctx.head
    m = wearm(col)
    ball(h, 0.118, (0, 0.012, 0.14), scale=(0.97, 1.03, 0.95), m=m, name='headcloth')
    box(h, (0.22, 0.06, 0.18), (0, 0.09, 0.02), m=m, bev=0.02, name='headcloth_back')
    if col2:
        cyl(h, 0.118, 0.03, (0, 0.012, 0.16), m=wearm(col2), seg=16, name='headcloth_band', axis='Z')


def h_nemes(ctx, col='gold', col2='blue'):
    """A royal striped headdress with lappets over the shoulders, and a cobra at the brow."""
    h = ctx.head
    m1, m2 = cmat(col, 'metal') if is_metal(col) else wearm(col), wearm(col2)
    ball(h, 0.12, (0, 0.012, 0.15), scale=(1.02, 1.04, 0.92), m=m1, name='nemes_top')
    for k in range(4):
        cyl(h, 0.123, 0.016, (0, 0.012, 0.11 + k * 0.035), m=m2, seg=18, name=f'nemes_stripe{k}', axis='Z')
    for sx in (-1, 1):
        box(h, (0.07, 0.04, 0.24), (sx * 0.1, -0.02, -0.02), (0, sx * -8, 0), m=m1, bev=0.012, name=f'lappet{sx}')
        for k in range(3):
            box(h, (0.072, 0.042, 0.016), (sx * 0.1, -0.02, -0.08 + k * 0.06), (0, sx * -8, 0), m=m2, bev=0.003, name=f'lappet_stripe{sx}{k}')
    box(h, (0.17, 0.05, 0.16), (0, 0.09, 0.04), m=m1, bev=0.02, name='nemes_tail')
    box(h, (0.02, 0.025, 0.05), (0, -0.113, 0.2), m=cmat('gold', 'metal'), bev=0.006, name='uraeus')


def h_tallcap(ctx, col='cream', col2='gold'):
    """A tall cylindrical cap with a band (Mesopotamian kings)."""
    h = ctx.head
    cyl(h, 0.115, 0.16, (0, 0.01, 0.25), m=wearm(col), r2=0.105, seg=18, name='tallcap', axis='Z')
    cyl(h, 0.118, 0.035, (0, 0.01, 0.2), m=cmat(col2, 'metal') if is_metal(col2) else wearm(col2), seg=18, name='tallcap_band', axis='Z')
    cyl(h, 0.04, 0.04, (0, 0.01, 0.35), m=wearm(col), r2=0.02, seg=10, name='tallcap_knob', axis='Z')


def h_roundcap(ctx, col='cream'):
    ball(ctx.head, 0.115, (0, 0.01, 0.17), scale=(0.98, 1.0, 0.6), m=wearm(col), name='roundcap')


def h_pilos(ctx, col='tan'):
    """A conical felt cap."""
    cyl(ctx.head, 0.115, 0.17, (0, 0.01, 0.22), m=wearm(col), r2=0.04, seg=16, name='pilos', axis='Z')


def h_petasos(ctx, col='tan'):
    """A low wide travelling hat."""
    h = ctx.head
    cyl(h, 0.1, 0.07, (0, 0.0, 0.23), m=wearm(col), r2=0.07, seg=16, name='petasos_crown', axis='Z')
    cyl(h, 0.22, 0.015, (0, 0.0, 0.19), m=wearm(col), r2=0.2, seg=20, name='petasos_brim', axis='Z')


def h_laurel(ctx, col='green'):
    h = ctx.head
    m = wearm(col)
    for k in range(12):
        a = k / 12 * math.tau
        if abs(math.sin(a) + 1) < 0.15:
            continue
        box(h, (0.035, 0.015, 0.02), (math.cos(a) * 0.105, math.sin(a) * 0.11 + 0.01, 0.17), (0, 30, math.degrees(a)), m=m, bev=0.004, name=f'leaf{k}')


def h_crown(ctx, col='gold', col2='red'):
    h = ctx.head
    m = cmat(col, 'metal')
    cyl(h, 0.118, 0.07, (0, 0.01, 0.22), m=m, seg=20, name='crown_band', axis='Z')
    for k in range(6):
        a = k / 6 * math.tau
        cyl(h, 0.022, 0.07, (math.cos(a) * 0.112, math.sin(a) * 0.112 + 0.01, 0.285), m=m, r2=0.003, seg=6, name=f'crown_point{k}', axis='Z')
    ball(h, 0.017, (0, -0.115, 0.225), m=cmat(col2, 'glass'), name='crown_gem')


def h_circlet(ctx, col='gold', col2='blue'):
    h = ctx.head
    cyl(h, 0.113, 0.025, (0, 0.012, 0.175), m=cmat(col, 'metal'), seg=18, name='circlet', axis='Z')
    ball(h, 0.014, (0, -0.105, 0.18), m=cmat(col2, 'glass'), name='circlet_gem')


def h_tiara(ctx, col='silver', col2='pink'):
    h = ctx.head
    m = cmat(col, 'metal')
    cyl(h, 0.113, 0.02, (0, 0.012, 0.19), m=m, seg=18, name='tiara_band', axis='Z')
    cyl(h, 0.03, 0.06, (0, -0.1, 0.225), m=m, r2=0.004, seg=6, name='tiara_peak', axis='Z')
    ball(h, 0.014, (0, -0.108, 0.205), m=cmat(col2, 'glass'), name='tiara_gem')


def h_wizard(ctx, col='blue', col2=None):
    h = ctx.head
    m = wearm(col)
    cyl(h, 0.24, 0.03, (0, 0.01, 0.17), m=m, seg=20, name='brim', axis='Z')
    w = empty('wiz', h, (0, 0.02, 0.18), (-12, 0, 0))
    cyl(w, 0.12, 0.42, (0, 0, 0.21), m=m, r2=0.012, seg=16, name='wizard_cone', axis='Z')
    if col2:
        cyl(w, 0.115, 0.04, (0, 0, 0.04), m=wearm(col2), seg=16, name='hat_band', axis='Z')


def h_witch(ctx, col='black', col2='purple'):
    h = ctx.head
    m = wearm(col)
    cyl(h, 0.25, 0.02, (0, 0.01, 0.17), m=m, seg=20, name='witch_brim', axis='Z')
    w = empty('witch', h, (0, 0.02, 0.17), (-8, 0, 0))
    cyl(w, 0.12, 0.28, (0, 0, 0.14), m=m, r2=0.05, seg=16, name='witch_cone', axis='Z')
    w2 = empty('witch_tip', w, (0, 0, 0.28), (-40, 0, 0))
    cyl(w2, 0.05, 0.14, (0, 0, 0.07), m=m, r2=0.005, seg=10, name='witch_tip_cone', axis='Z')
    cyl(w, 0.118, 0.035, (0, 0, 0.03), m=wearm(col2), seg=16, name='witch_band', axis='Z')


def h_feathercap(ctx, col='red', col2='white'):
    """A soft cap with a long feather (bards, nobles)."""
    h = ctx.head
    ball(h, 0.125, (0.02, 0.01, 0.19), scale=(1.05, 1.0, 0.45), m=wearm(col), name='soft_cap')
    rod(h, (0.06, 0.05, 0.2), (0.16, 0.2, 0.36), 0.018, m=wearm(col2), r2=0.004, seg=6, name='feather')


def h_tricorn(ctx, col='black', col2='gold'):
    h = ctx.head
    m = wearm(col)
    ball(h, 0.112, (0, 0.01, 0.19), scale=(1.0, 1.0, 0.55), m=m, name='tricorn_crown')
    for k in range(3):
        a = math.radians(-90 + k * 120)
        box(h, (0.22, 0.03, 0.08), (math.cos(a) * 0.12, math.sin(a) * 0.12 + 0.01, 0.2), (0, 0, math.degrees(a) + 90), m=m, bev=0.012, name=f'tricorn_side{k}')
        box(h, (0.222, 0.032, 0.012), (math.cos(a) * 0.12, math.sin(a) * 0.12 + 0.01, 0.24), (0, 0, math.degrees(a) + 90), m=cmat(col2, 'metal') if is_metal(col2) else wearm(col2), bev=0.003, name=f'tricorn_trim{k}')


def h_bicorne(ctx, col='black', col2='gold'):
    h = ctx.head
    m = wearm(col)
    prism(h, [(-0.2, 0.0), (0.2, 0.0), (0.12, 0.08), (0.0, 0.14), (-0.12, 0.08)], 0.07, (0, 0.0, 0.17), (0, 0, 90), m, bev=0.01, name='bicorne')
    box(h, (0.03, 0.075, 0.04), (0, 0.0, 0.24), m=cmat(col2, 'metal'), bev=0.008, name='bicorne_cockade')


def h_pith(ctx, col='khaki'):
    h = ctx.head
    m = wearm(col)
    ball(h, 0.135, (0, 0.01, 0.17), scale=(1.0, 1.08, 0.8), m=m, name='pith')
    cyl(h, 0.19, 0.015, (0, 0.01, 0.14), m=m, r2=0.17, seg=20, name='pith_brim', axis='Z')
    cyl(h, 0.137, 0.025, (0, 0.01, 0.155), m=wearm('brown'), seg=18, name='pith_band', axis='Z')


def h_boonie(ctx, col='olive'):
    h = ctx.head
    m = wearm(col)
    cyl(h, 0.115, 0.08, (0, 0.01, 0.2), m=m, r2=0.105, seg=16, name='boonie_crown', axis='Z')
    cyl(h, 0.19, 0.012, (0, 0.01, 0.16), m=m, r2=0.17, seg=18, name='boonie_brim', axis='Z')


def h_riot(ctx, col='navy', col2='glass'):
    """A round helmet with a clear face visor (riot police)."""
    h = ctx.head
    m = cmat(col, 'plastic')
    ball(h, 0.14, (0, 0.012, 0.15), scale=(1.0, 1.05, 0.95), m=m, name='riot_helmet')
    box(h, (0.25, 0.04, 0.17), (0, -0.13, 0.09), (-8, 0, 0), m=cmat((0.35, 0.42, 0.48), 'glass'), bev=0.02, name='riot_visor')
    box(h, (0.24, 0.12, 0.08), (0, 0.08, 0.01), m=hardm('black'), bev=0.02, name='riot_neck')


def h_fullhelm(ctx, col='black', col2='red', style='slit'):
    """A closed armour helmet with a glowing visor."""
    h = ctx.head
    m = cmat(col, 'dull_metal') if col not in ('white', 'labwhite') else cmat(col, 'plastic')
    ball(h, 0.145, (0, 0.01, 0.13), scale=(0.95, 1.05, 1.05), m=m, name='fullhelm')
    box(h, (0.2, 0.1, 0.14), (0, -0.07, 0.05), m=m, bev=0.04, name='fullhelm_jaw')
    if style == 'slit':
        box(h, (0.18, 0.03, 0.035), (0, -0.135, 0.14), m=glowm(colour(col2), 3.0), bev=0.008, name='visor_slit')
    elif style == 'visor':
        box(h, (0.21, 0.05, 0.08), (0, -0.12, 0.14), m=glowm(colour(col2), 1.6), bev=0.02, name='visor')
    elif style == 'eyes':
        for sx in (-1, 1):
            box(h, (0.05, 0.03, 0.025), (sx * 0.04, -0.135, 0.14), (0, 0, sx * -12), m=glowm(colour(col2), 4.0), bev=0.006, name=f'helm_eye{sx}')
    box(h, (0.03, 0.2, 0.04), (0, 0.0, 0.27), m=m, bev=0.012, name='helm_crest')


def h_space(ctx, col='white', col2='gold'):
    """A space helmet with a gold visor."""
    h = ctx.head
    m = cmat(col, 'plastic')
    ball(h, 0.17, (0, 0.0, 0.11), scale=(1.0, 1.0, 1.0), m=m, name='space_helmet')
    ball(h, 0.135, (0, -0.045, 0.12), scale=(1.0, 0.85, 0.85), m=cmat(col2, 'metal') if is_metal(col2) else cmat(col2, 'glass'), name='space_visor')
    cyl(h, 0.16, 0.05, (0, 0.0, -0.04), m=cmat('lightgrey', 'dull_metal'), seg=20, name='helmet_ring', axis='Z')


def h_firefighter(ctx, col='yellow', col2='black'):
    h = ctx.head
    m = cmat(col, 'plastic')
    ball(h, 0.13, (0, 0.02, 0.16), scale=(1.0, 1.1, 0.82), m=m, name='ff_helmet')
    box(h, (0.24, 0.2, 0.02), (0, 0.11, 0.12), (-15, 0, 0), m=m, bev=0.01, name='ff_back_brim')
    box(h, (0.2, 0.06, 0.02), (0, -0.12, 0.15), m=m, bev=0.008, name='ff_front_brim')
    box(h, (0.07, 0.02, 0.09), (0, -0.13, 0.21), m=cmat(col2, 'plastic'), bev=0.01, name='ff_shield')
    box(h, (0.03, 0.24, 0.03), (0, 0.02, 0.27), m=m, bev=0.01, name='ff_comb')


def h_pilot(ctx, col='olive', col2='black'):
    h = ctx.head
    m = cmat(col, 'plastic')
    ball(h, 0.135, (0, 0.012, 0.14), scale=(1.0, 1.05, 1.0), m=m, name='pilot_helmet')
    box(h, (0.2, 0.07, 0.06), (0, -0.09, 0.22), m=cmat(col2, 'glass'), bev=0.02, name='pilot_visor_up')
    for sx in (-1, 1):
        cyl(h, 0.045, 0.03, (sx * 0.12, 0.0, 0.11), m=m, seg=14, name=f'pilot_ear{sx}', axis='X')


def h_surgical(ctx, col='scrubgreen'):
    ball(ctx.head, 0.116, (0, 0.018, 0.155), scale=(0.95, 1.03, 0.8), m=wearm(col), name='surgical_cap')


def h_turban(ctx, col='white'):
    h = ctx.head
    m = wearm(col)
    ball(h, 0.13, (0, 0.012, 0.18), scale=(1.0, 1.02, 0.7), m=m, name='turban')
    for k in range(2):
        cyl(h, 0.125 - k * 0.01, 0.03, (0, 0.012, 0.15 + k * 0.05), rot=(0, 10 * (k * 2 - 1), 0), m=m, seg=16, name=f'turban_wrap{k}', axis='Z')


def h_skullcap(ctx, col='black'):
    ball(ctx.head, 0.11, (0, 0.012, 0.165), scale=(0.95, 1.0, 0.6), m=wearm(col), name='skullcap')


def h_tophat(ctx, col='black', col2=None):
    h = ctx.head
    m = wearm(col)
    cyl(h, 0.1, 0.2, (0, 0.0, 0.3), m=m, seg=16, name='tophat', axis='Z')
    cyl(h, 0.16, 0.015, (0, 0.0, 0.2), m=m, seg=18, name='tophat_brim', axis='Z')
    if col2:
        cyl(h, 0.102, 0.03, (0, 0.0, 0.225), m=wearm(col2), seg=16, name='tophat_band', axis='Z')


def h_jackal(ctx, col='black', col2='gold'):
    """A tomb guardian's dark jackal-like mask helmet with tall ears."""
    h = ctx.head
    m = cmat(col, 'shiny')
    ball(h, 0.125, (0, 0.0, 0.13), scale=(0.95, 1.05, 1.05), m=m, name='jackal_head')
    box(h, (0.07, 0.16, 0.07), (0, -0.13, 0.08), (12, 0, 0), m=m, bev=0.025, name='jackal_snout')
    for sx in (-1, 1):
        cyl(h, 0.04, 0.16, (sx * 0.06, 0.02, 0.29), rot=(0, sx * -8, 0), m=m, r2=0.004, seg=4, name=f'jackal_ear{sx}', axis='Z')
        ball(h, 0.015, (sx * 0.045, -0.105, 0.14), m=glowm((1.0, 0.75, 0.2), 4.0), name=f'jackal_eye{sx}')
    cyl(h, 0.127, 0.03, (0, 0.0, 0.05), m=cmat(col2, 'metal'), seg=18, name='jackal_band', axis='Z')


def h_antlers(ctx, col='brown', col2='green'):
    """A leaf crown with small antlers (druids)."""
    h = ctx.head
    m = hardm('cream')
    h_laurel(ctx, col2)
    for sx in (-1, 1):
        p0 = Vector((sx * 0.06, 0.0, 0.21))
        p1 = p0 + Vector((sx * 0.06, 0.0, 0.1))
        p2 = p1 + Vector((sx * 0.06, 0.0, 0.08))
        rod(h, p0, p1, 0.015, m=m, r2=0.012, seg=6, name=f'antler_a{sx}')
        rod(h, p1, p2, 0.012, m=m, r2=0.004, seg=6, name=f'antler_b{sx}')
        rod(h, p1, p1 + Vector((-sx * 0.01, -0.02, 0.09)), 0.01, m=m, r2=0.003, seg=6, name=f'antler_c{sx}')


def h_headband(ctx, col='red'):
    cyl(ctx.head, 0.112, 0.03, (0, 0.012, 0.165), m=wearm(col), seg=16, name='headband', axis='Z')


HATS = {
    'cap': h_cap, 'capback': h_capback, 'beret': h_beret, 'peaked': h_peaked, 'helmet': h_helmet, 'combat': h_combat, 'hardhat': h_hardhat,
    'hood': h_hood, 'cowl': h_cowl, 'greathelm': h_greathelm, 'sallet': h_sallet, 'kettle': h_kettle, 'nasal': h_nasal, 'horned': h_horned,
    'crested': h_crested, 'galea': h_galea, 'conical': h_conical, 'kabuto': h_kabuto, 'jingasa': h_jingasa, 'kasa': h_kasa, 'straw': h_straw,
    'cowboy': h_cowboy, 'fedora': h_fedora, 'flatcap': h_flatcap, 'beanie': h_beanie, 'bandana': h_bandana, 'headscarf': h_headscarf,
    'headcloth': h_headcloth, 'nemes': h_nemes, 'tallcap': h_tallcap, 'roundcap': h_roundcap, 'pilos': h_pilos, 'petasos': h_petasos,
    'laurel': h_laurel, 'crown': h_crown, 'circlet': h_circlet, 'tiara': h_tiara, 'wizard': h_wizard, 'witch': h_witch,
    'feathercap': h_feathercap, 'tricorn': h_tricorn, 'bicorne': h_bicorne, 'pith': h_pith, 'boonie': h_boonie, 'riot': h_riot,
    'fullhelm': h_fullhelm, 'space': h_space, 'firefighter': h_firefighter, 'pilot': h_pilot, 'surgical': h_surgical, 'turban': h_turban,
    'skullcap': h_skullcap, 'tophat': h_tophat, 'jackal': h_jackal, 'antlers': h_antlers, 'headband': h_headband,
}


# --------------------------------------------------------------------- things held
# One-hand things are built in hand space: the fist's centre at the origin (the item root sits
# at (0, 0, -0.05) on the hand joint), the grip running front to back along Y, -Y out of the
# thumb side, -Z along the fingers. When the forearm points forwards, -Y is up and -Z forwards.
# Two-handed things and things standing on the ground get a joint of their own; the hands
# reach for their grips.

def hand_root(ctx, side, name, rot=(0, 0, 0), loc=(0, 0, -0.05)):
    root = empty(name, ctx.j['hand' + side], loc, rot)
    ctx.part(name, root)
    return root


def blade(root, L, w=0.05, col='steel', guard='brass', grip='leather', curve=0.0, tip=True, name='blade', grip_len=0.12):
    """A sword-like blade along -Y from the fist, with a guard, grip and pommel."""
    m = cmat(col, 'metal')
    n = 4 if curve else 1
    for k in range(n):
        y0, y1 = -0.06 - L * k / n, -0.06 - L * (k + 1) / n
        z0, z1 = curve * (k / n) ** 2 * L, curve * ((k + 1) / n) ** 2 * L
        seg_len = math.hypot(y1 - y0, z1 - z0)
        a = math.degrees(math.atan2(z1 - z0, -(y1 - y0)))
        box(root, (0.012, seg_len + 0.01, w), (0, (y0 + y1) / 2, (z0 + z1) / 2), (-a, 0, 0), m=m, bev=0.004, name=f'{name}{k}')
    if tip:
        zt = curve * L
        cyl(root, 0.002, w * 1.1, (0, -0.06 - L - w * 0.5, zt), m=m, r2=w * 0.5, seg=4, name=f'{name}_tip', axis='Y').scale = (0.25, 1, 1)
    if guard:
        box(root, (0.03, 0.03, w * 3.6), (0, -0.05, 0), m=cmat(guard, 'metal') if is_metal(guard) else hardm(guard), bev=0.008, name=f'{name}_guard')
    cyl(root, 0.018, grip_len, (0, grip_len / 2 - 0.04, 0), m=hardm(grip), seg=8, name=f'{name}_grip', axis='Y')
    ball(root, 0.022, (0, grip_len - 0.035, 0), m=cmat(guard or 'steel', 'metal') if is_metal(guard or 'steel') else hardm(guard), name=f'{name}_pommel')


def i_onehand(kind):
    """Factory for one-hand things (swords, tools, torches...)."""
    def build(ctx, *cols, side='R'):
        root = hand_root(ctx, side, f'item{side}')
        c = list(cols)
        col = lambda i, d: c[i] if len(c) > i and c[i] else d
        style = 'blade'
        if kind == 'sword':
            blade(root, 0.74, col=col(0, 'steel'), guard=col(1, 'brass'))
        elif kind == 'longsword':
            blade(root, 0.84, w=0.05, col=col(0, 'steel'), guard=col(1, 'steel'))
        elif kind == 'gladius':
            blade(root, 0.5, w=0.055, col=col(0, 'steel'), guard=col(1, 'brass'), grip='wood')
        elif kind == 'cutlass':
            blade(root, 0.62, w=0.055, col=col(0, 'steel'), guard=col(1, 'brass'), curve=0.18)
            rod(root, (0, -0.05, 0.035), (0, 0.07, 0.04), 0.008, m=cmat(col(1, 'brass'), 'metal'), name='knuckle_bow')
        elif kind == 'katana':
            blade(root, 0.68, w=0.035, col=col(0, 'steel'), guard='black', grip='black', curve=0.09)
        elif kind == 'leafsword':
            blade(root, 0.55, w=0.065, col=col(0, 'bronze'), guard=col(1, 'bronze'), grip='leather')
        elif kind == 'dagger':
            blade(root, 0.22, w=0.035, col=col(0, 'steel'), guard=col(1, 'brass'))
        elif kind == 'knife':
            blade(root, 0.17, w=0.03, col=col(0, 'gunmetal'), guard='black', grip='black')
        elif kind == 'machete':
            blade(root, 0.45, w=0.07, col=col(0, 'steel'), guard=None, grip='black')
        elif kind in ('axe', 'hammer', 'warhammer', 'mace', 'pickaxe_small', 'hatchet', 'flail'):
            L = {'axe': 0.6, 'hammer': 0.32, 'warhammer': 0.62, 'mace': 0.55, 'hatchet': 0.38, 'flail': 0.4}.get(kind, 0.5)
            cyl(root, 0.018, L + 0.1, (0, -L / 2 + 0.03, 0), m=hardm(col(1, 'wood')), seg=8, name='haft', axis='Y')
            hm = cmat(col(0, 'steel'), 'metal')
            if kind in ('axe', 'hatchet'):
                s = 1.0 if kind == 'axe' else 0.7
                prism(root, [(-0.03 * s, 0.0), (0.03 * s, 0.0), (0.07 * s, 0.13 * s), (-0.07 * s, 0.13 * s)], 0.018, (0, -L + 0.0, 0.01), (0, 0, 0), hm, bev=0.004, name='axe_head')
            elif kind == 'hammer':
                box(root, (0.05, 0.05, 0.13), (0, -L + 0.02, 0.0), m=hm, bev=0.01, name='hammer_head')
            elif kind == 'warhammer':
                box(root, (0.06, 0.06, 0.12), (0, -L + 0.02, 0.0), m=hm, bev=0.01, name='hammer_head')
                cyl(root, 0.025, 0.1, (0, -L + 0.02, -0.1), m=hm, r2=0.003, seg=6, name='hammer_spike', axis='Z')
            elif kind == 'mace':
                ball(root, 0.06, (0, -L + 0.02, 0), m=hm, name='mace_head')
                for k in range(4):
                    a = k / 4 * math.tau
                    box(root, (0.015, 0.09, 0.03), (math.cos(a) * 0.05, -L + 0.02, math.sin(a) * 0.05), (0, math.degrees(a), 0), m=hm, bev=0.005, name=f'flange{k}')
            elif kind == 'flail':
                rod(root, (0, -L + 0.04, 0), (0, -L - 0.05, -0.08), 0.008, m=hm, name='chain')
                ball(root, 0.05, (0, -L - 0.07, -0.12), m=hm, name='flail_ball')
        elif kind in ('baton', 'club', 'bat', 'pipe', 'crowbar', 'stick', 'vine'):
            L = {'baton': 0.55, 'club': 0.62, 'bat': 0.75, 'pipe': 0.7, 'crowbar': 0.6, 'stick': 0.75, 'vine': 0.6}[kind]
            r1, r2 = {'baton': (0.018, 0.018), 'club': (0.02, 0.05), 'bat': (0.02, 0.04), 'pipe': (0.022, 0.022), 'crowbar': (0.014, 0.014),
                      'stick': (0.014, 0.012), 'vine': (0.014, 0.011)}[kind]
            m = {'baton': cmat('black', 'plastic'), 'club': hardm('wood'), 'bat': hardm(col(0, 'wood')), 'pipe': cmat('iron', 'dull_metal'),
                 'crowbar': cmat(col(0, 'red'), 'dull_metal'), 'stick': hardm('darkwood'), 'vine': hardm('saddle')}[kind]
            cyl(root, r2, L, (0, -L / 2 + 0.06, 0), m=m, r2=r1, seg=8, name=kind, axis='Y')
            if kind == 'baton':
                cyl(root, 0.012, 0.12, (-0.04, 0.0, -0.0), m=m, seg=6, name='tonfa_grip', axis='X')
            if kind == 'crowbar':
                rod(root, (0, -L + 0.06, 0), (0, -L + 0.02, 0.07), 0.014, m=m, name='crowbar_hook')
            if kind == 'club':
                for k in range(4):
                    cyl(root, 0.008, 0.04, (0.04 * math.cos(k * 1.6), -L + 0.1 + k * 0.08, 0.04 * math.sin(k * 1.6)), rot=(0, 0, 0), m=cmat('steel', 'metal'),
                        r2=0.001, seg=4, name=f'nail{k}', axis='X')
        elif kind in ('torch', 'candle', 'sceptre', 'tankard', 'flask', 'flashlight', 'handset', 'quill', 'brush', 'wand', 'bottle', 'chisel', 'fan',
                      'whip', 'wrench', 'screwdriver', 'sickle', 'trowel', 'grenade', 'rattle', 'bowl', 'lyre', 'orb', 'key', 'rope'):
            style = 'up'
            if kind == 'torch':
                cyl(root, 0.028, 0.42, (0, -0.15, 0), m=hardm('wood'), r2=0.022, seg=8, name='torch_stick', axis='Y')
                cyl(root, 0.036, 0.08, (0, -0.36, 0), m=hardm('darkbrown'), seg=8, name='torch_wrap', axis='Y')
                f = empty('fire', root, (0, -0.42, 0))
                ball(f, 0.06, (0, -0.04, 0), scale=(1, 1.6, 1), m=glowm((1.0, 0.45, 0.06), 6.0), name='flame')
                ball(f, 0.035, (0, -0.03, 0), scale=(1, 1.5, 1), m=glowm((1.0, 0.9, 0.5), 9.0), name='flame_core')
            elif kind == 'candle':
                cyl(root, 0.035, 0.012, (0, -0.06, 0), m=cmat('brass', 'metal'), seg=12, name='candle_dish', axis='Y')
                cyl(root, 0.018, 0.12, (0, -0.12, 0), m=cmat('cream', 'cloth'), seg=10, name='candle', axis='Y')
                ball(root, 0.018, (0, -0.2, 0), scale=(1, 1.6, 1), m=glowm((1.0, 0.7, 0.2), 6.0), name='candle_flame')
            elif kind == 'sceptre':
                cyl(root, 0.014, 0.5, (0, -0.15, 0), m=cmat(col(0, 'gold'), 'metal'), seg=8, name='sceptre_rod', axis='Y')
                ball(root, 0.035, (0, -0.42, 0), m=cmat(col(0, 'gold'), 'metal'), name='sceptre_orb')
                ball(root, 0.018, (0, -0.465, 0), m=cmat(col(1, 'red'), 'glass'), name='sceptre_gem')
            elif kind == 'tankard':
                cyl(root, 0.045, 0.13, (0, -0.06, -0.06), m=cmat(col(0, 'darkwood'), 'leather'), seg=12, name='tankard', axis='Y')
                cyl(root, 0.046, 0.012, (0, -0.01, -0.06), m=cmat('iron', 'dull_metal'), seg=12, name='tankard_band', axis='Y')
            elif kind == 'flask':
                ball(root, 0.035, (0, -0.07, -0.02), m=glowm(colour(col(0, 'lime')), 2.0), name='flask_body')
                cyl(root, 0.012, 0.06, (0, -0.12, -0.02), m=cmat((0.5, 0.6, 0.6), 'glass'), seg=8, name='flask_neck', axis='Y')
            elif kind == 'flashlight':
                cyl(root, 0.018, 0.2, (0, 0.0, -0.06), m=cmat('black', 'plastic'), seg=10, name='flashlight', axis='Z')
                cyl(root, 0.026, 0.05, (0, 0.0, -0.17), m=cmat('black', 'plastic'), seg=10, name='flashlight_head', axis='Z')
                cyl(root, 0.022, 0.006, (0, 0.0, -0.196), m=glowm((1, 0.95, 0.8), 8.0), seg=10, name='flashlight_lens', axis='Z')
                style = 'point'
            elif kind == 'handset':
                box(root, (0.04, 0.16, 0.05), (0, -0.04, 0.0), m=cmat('black', 'plastic'), bev=0.01, name='handset')
            elif kind in ('quill', 'brush'):
                cyl(root, 0.006, 0.18, (0, -0.06, 0), m=cmat('white' if kind == 'quill' else 'wood', 'cloth'), seg=6, name=kind, axis='Y')
                if kind == 'quill':
                    box(root, (0.004, 0.1, 0.03), (0, -0.12, 0.01), m=cmat('white', 'cloth'), bev=0.002, name='quill_vane')
            elif kind == 'wand':
                cyl(root, 0.004, 0.3, (0, -0.12, 0), m=hardm('darkwood'), r2=0.008, seg=6, name='wand', axis='Y')
                ball(root, 0.014, (0, -0.27, 0), m=glowm(colour(col(0, 'violet')), 5.0), name='wand_tip')
            elif kind == 'bottle':
                cyl(root, 0.03, 0.16, (0, -0.06, -0.04), m=cmat(col(0, 'darkgreen'), 'glass'), seg=10, name='bottle', axis='Y')
                cyl(root, 0.012, 0.06, (0, -0.16, -0.04), m=cmat(col(0, 'darkgreen'), 'glass'), seg=8, name='bottle_neck', axis='Y')
            elif kind == 'chisel':
                cyl(root, 0.01, 0.2, (0, -0.06, 0), m=cmat('bronze', 'metal'), seg=6, name='chisel', axis='Y')
                style = 'blade'
            elif kind == 'fan':
                cyl(root, 0.012, 0.18, (0, -0.06, 0), m=hardm('darkwood'), seg=6, name='fan_handle', axis='Y')
                prism(root, [(0.0, 0.0), (-0.08, -0.09), (-0.12, 0.0), (-0.08, 0.09)], 0.006, (0, -0.14, 0), (0, 0, 0), wearm(col(0, 'white')), bev=0.002, name='fan_leaf')
            elif kind == 'whip':
                cyl(root, 0.016, 0.18, (0, -0.04, 0), m=hardm('darkbrown'), seg=6, name='whip_grip', axis='Y')
                for k in range(4):
                    rod(root, (0.0, -0.13 - k * 0.05, -k * 0.06), (0.0, -0.13 - (k + 1) * 0.05, -(k + 1) * 0.06 - 0.03), 0.008, m=hardm('leather'), name=f'whip{k}')
                style = 'blade'
            elif kind in ('wrench', 'screwdriver'):
                L = 0.28 if kind == 'wrench' else 0.2
                cyl(root, 0.013, L, (0, -L / 2 + 0.05, 0), m=cmat(col(0, 'steel'), 'metal'), seg=8, name=kind, axis='Y')
                if kind == 'wrench':
                    box(root, (0.02, 0.05, 0.07), (0, -L + 0.04, 0), m=cmat(col(0, 'steel'), 'metal'), bev=0.008, name='wrench_jaw')
                style = 'blade'
            elif kind == 'sickle':
                cyl(root, 0.015, 0.14, (0, 0.0, 0), m=hardm('wood'), seg=8, name='sickle_grip', axis='Y')
                for k in range(5):
                    a0, a1 = math.radians(k * 36), math.radians((k + 1) * 36)
                    rod(root, (0, -0.07 - math.sin(a0) * 0.12, math.cos(a0) * 0.12 - 0.12), (0, -0.07 - math.sin(a1) * 0.12, math.cos(a1) * 0.12 - 0.12), 0.008,
                        m=cmat('iron', 'metal'), name=f'sickle{k}')
                style = 'blade'
            elif kind == 'trowel':
                cyl(root, 0.012, 0.1, (0, 0.0, 0), m=hardm('wood'), seg=6, name='trowel_grip', axis='Y')
                prism(root, [(0.0, -0.035), (0.0, 0.035), (-0.11, 0.0)], 0.005, (0, -0.06, 0), (0, 90, 0), cmat('steel', 'metal'), bev=0.001, name='trowel_blade')
                style = 'blade'
            elif kind == 'grenade':
                ball(root, 0.035, (0, -0.02, -0.03), scale=(1, 1, 1.25), m=cmat('olive', 'dull_metal'), name='grenade_held')
            elif kind == 'bowl':
                cyl(root, 0.08, 0.05, (0, -0.06, -0.05), m=cmat(col(0, 'bronze'), 'metal'), r2=0.05, seg=14, name='bowl', axis='Y')
            elif kind == 'orb':
                ball(root, 0.05, (0, -0.07, -0.02), m=glowm(colour(col(0, 'violet')), 4.0), name='orb')
            elif kind == 'key':
                cyl(root, 0.03, 0.01, (0, -0.03, -0.02), m=cmat('iron', 'metal'), seg=10, name='key_ring', axis='X')
                for k in range(3):
                    box(root, (0.006, 0.012, 0.07), (0.0, -0.03 + k * 0.012, -0.08), m=cmat('brass', 'metal'), bev=0.002, name=f'key{k}')
            elif kind == 'rope':
                for k in range(3):
                    cyl(root, 0.09 - k * 0.006, 0.025, (0.0, 0.0, -0.1 - k * 0.003), m=hardm(col(0, 'straw')), r2=0.09 - k * 0.006, seg=16, name=f'coil{k}', axis='X')
                style = 'carry'
        ctx.hold_kind = kind
        return root, style

    def item(ctx, *cols):
        side = 'R'
        root, style = build(ctx, *cols, side=side)
        ctx.hold = ('onehand', style, kind)
        ctx.hands_busy.add('R')
        ctx.rig.named['itemR'] = root
        return root
    item.left = lambda ctx, *cols: _left(ctx, build, cols)
    return item


def _left(ctx, build, cols):
    root, style = build(ctx, *cols, side='L')
    ctx.off = ('up', style)
    ctx.hands_busy.add('L')
    ctx.rig.named['itemL'] = root
    return root


def i_carry(kind):
    """Factory for things carried hanging from a hand (lantern, toolbox, briefcase, bag...)."""
    def build(ctx, *cols, side='R'):
        root = hand_root(ctx, side, f'carry{side}')
        c = list(cols)
        col = lambda i, d: c[i] if len(c) > i and c[i] else d
        if kind == 'lantern':
            cyl(root, 0.008, 0.06, (0, 0, -0.02), m=cmat('iron', 'metal'), seg=6, name='lantern_ring', axis='Y')
            box(root, (0.1, 0.1, 0.03), (0, 0, -0.07), m=cmat(col(0, 'iron'), 'dull_metal'), bev=0.01, name='lantern_top')
            box(root, (0.085, 0.085, 0.12), (0, 0, -0.15), m=glowm((1.0, 0.7, 0.25), 4.0), bev=0.01, name='lantern_glass')
            for sx, sy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
                box(root, (0.012, 0.012, 0.13), (sx * 0.045, sy * 0.045, -0.15), m=cmat(col(0, 'iron'), 'dull_metal'), bev=0.002, name=f'lantern_post{sx}{sy}')
            box(root, (0.1, 0.1, 0.025), (0, 0, -0.225), m=cmat(col(0, 'iron'), 'dull_metal'), bev=0.008, name='lantern_base')
        elif kind == 'toolbox':
            box(root, (0.12, 0.4, 0.18), (0, 0, -0.14), m=cmat(col(0, 'red'), 'dull_metal'), bev=0.015, name='toolbox')
            box(root, (0.02, 0.16, 0.02), (0, 0, -0.03), m=cmat('black', 'plastic'), bev=0.005, name='toolbox_handle')
        elif kind == 'briefcase':
            box(root, (0.08, 0.38, 0.28), (0, 0, -0.18), m=hardm(col(0, 'black')), bev=0.015, name='briefcase')
            box(root, (0.025, 0.1, 0.03), (0, 0, -0.03), m=hardm(col(0, 'black')), bev=0.006, name='briefcase_handle')
        elif kind == 'suitcase':
            box(root, (0.18, 0.48, 0.36), (0, 0, -0.22), m=cmat(col(0, 'maroon'), 'plastic'), bev=0.03, name='suitcase')
            box(root, (0.025, 0.12, 0.03), (0, 0, -0.03), m=cmat('black', 'plastic'), bev=0.006, name='suitcase_handle')
        elif kind in ('bag', 'shopping'):
            box(root, (0.12, 0.28, 0.3), (0, 0, -0.2), m=wearm(col(0, 'white' if kind == 'shopping' else 'brown')), bev=0.02, name='bag')
            rod(root, (0, -0.08, -0.06), (0, 0.0, 0.0), 0.007, m=wearm(col(0, 'white')), name='bag_handle0')
            rod(root, (0, 0.08, -0.06), (0, 0.0, 0.0), 0.007, m=wearm(col(0, 'white')), name='bag_handle1')
        elif kind == 'medkit':
            box(root, (0.12, 0.34, 0.2), (0, 0, -0.14), m=cmat(col(0, 'orange'), 'plastic'), bev=0.02, name='medkit')
            box(root, (0.125, 0.08, 0.025), (0, 0, -0.13), m=cmat('white', 'plastic'), bev=0.004, name='medkit_mark_h')
            box(root, (0.125, 0.025, 0.08), (0, 0, -0.13), m=cmat('white', 'plastic'), bev=0.004, name='medkit_mark_v')
        elif kind == 'case':
            box(root, (0.1, 0.36, 0.24), (0, 0, -0.16), m=cmat(col(0, 'silver'), 'dull_metal'), bev=0.015, name='sample_case')
        elif kind == 'bucket':
            rod(root, (0, -0.1, -0.08), (0, 0.0, 0.0), 0.006, m=cmat('iron', 'metal'), name='bucket_handle0')
            rod(root, (0, 0.1, -0.08), (0, 0.0, 0.0), 0.006, m=cmat('iron', 'metal'), name='bucket_handle1')
            cyl(root, 0.11, 0.2, (0, 0, -0.18), m=hardm(col(0, 'wood')), r2=0.12, seg=14, name='bucket', axis='Z')
        elif kind == 'basket':
            cyl(root, 0.15, 0.14, (0, 0, -0.21), m=cmat(col(0, 'straw'), 'rough'), r2=0.17, seg=14, name='basket', axis='Z')
            rod(root, (0, -0.15, -0.14), (0, 0.0, 0.0), 0.008, m=cmat(col(0, 'straw'), 'rough'), name='basket_handle0')
            rod(root, (0, 0.15, -0.14), (0, 0.0, 0.0), 0.008, m=cmat(col(0, 'straw'), 'rough'), name='basket_handle1')
            for k in range(3):
                ball(root, 0.04, (0.04 * (k - 1), 0.05 * (k - 1), -0.13), m=cmat(('red', 'green', 'yellow')[k], 'shiny'), name=f'fruit{k}')
        elif kind == 'censer':
            rod(root, (0, 0, -0.02), (0, 0, -0.25), 0.004, m=cmat('brass', 'metal'), name='censer_chain')
            ball(root, 0.07, (0, 0, -0.3), scale=(1, 1, 0.8), m=cmat(col(0, 'brass'), 'metal'), name='censer')
            ball(root, 0.03, (0, 0, -0.24), m=glowm((1.0, 0.5, 0.1), 2.0), name='censer_glow')
        elif kind == 'jar':
            ball(root, 0.11, (0, 0, -0.22), scale=(1, 1, 1.35), m=hardm(col(0, 'rust')), name='jar')
            cyl(root, 0.04, 0.08, (0, 0, -0.06), m=hardm(col(0, 'rust')), seg=10, name='jar_neck', axis='Z')
        elif kind == 'sack':
            ball(root, 0.15, (0, 0, -0.22), scale=(1, 1, 1.2), m=cmat(col(0, 'tan'), 'rough'), name='sack')
            cyl(root, 0.04, 0.08, (0, 0, -0.04), m=cmat(col(0, 'tan'), 'rough'), r2=0.03, seg=10, name='sack_neck', axis='Z')
        elif kind == 'bundle':
            ball(root, 0.15, (0, 0, -0.18), scale=(1.2, 1, 0.85), m=wearm(col(0, 'tan')), name='bundle')
            box(root, (0.05, 0.05, 0.08), (0, 0, -0.05), m=wearm(col(0, 'tan')), bev=0.015, name='bundle_knot')
        elif kind == 'leash':
            for k in range(3):
                cyl(root, 0.06 - k * 0.008, 0.015, (0, 0.0, -0.05 - k * 0.01), m=hardm('red'), r2=0.06 - k * 0.008, seg=12, name=f'leash_coil{k}', axis='X')
            rod(root, (0, 0, -0.07), (0.0, -0.05, -0.45), 0.008, m=hardm('red'), name='leash_line')
        elif kind == 'camera':
            box(root, (0.06, 0.14, 0.09), (0, 0, -0.08), m=cmat('black', 'plastic'), bev=0.01, name='camera')
            cyl(root, 0.03, 0.05, (0, -0.08, -0.08), m=cmat('black', 'plastic'), seg=12, name='camera_lens', axis='Y')
        return root

    def item(ctx, *cols):
        root = build(ctx, *cols, side='R')
        ctx.hold = ('carry',)
        ctx.hands_busy.add('R')
        return root

    def left(ctx, *cols):
        build(ctx, *cols, side='L')
        ctx.off = ('carry',)
        ctx.hands_busy.add('L')
    item.left = left
    return item


def i_pole(kind):
    """Factory for long things standing on the ground in the right hand (staffs, spears, tools)."""
    def item(ctx, *cols):
        c = list(cols)
        col = lambda i, d: c[i] if len(c) > i and c[i] else d
        L = {'cane': 0.88, 'staff': 1.75, 'spear': 2.0, 'tallspear': 2.3, 'halberd': 2.0, 'pitchfork': 1.6, 'shovel': 1.35, 'hoe': 1.5, 'oar': 1.9,
             'mop': 1.4, 'iv': 1.75, 'crook': 1.5, 'fanpole': 1.9, 'antlerstaff': 1.7, 'ringstaff': 1.75, 'orbstaff': 1.75, 'yari': 2.2,
             'pickaxe': 0.95, 'broomstick': 1.5, 'trident': 1.9, 'flag': 2.1, 'skullstaff': 1.75, 'lantern_pole': 1.8, 'glaive': 2.0,
             'quarterstaff': 1.9, 'cross': 1.9, 'sledge': 1.0}[kind]
        if kind == 'shovel':
            L = 1.05
        rig = ctx.rig
        s = ctx.b['scale']
        pole = rig.joint('pole', rig.turn, (-0.3 * s, -0.16 * s, 0.0))
        pole.scale = (s, s, s)
        ctx.part('pole', pole)
        wood = hardm(col(0, 'wood'))
        metal = cmat(col(1, 'steel'), 'metal')
        r = 0.016 if kind == 'cane' else 0.022
        # Tools that stand on their heads: the shaft starts above the head.
        z0 = {'shovel': 0.27, 'mop': 0.16, 'broomstick': 0.36, 'pickaxe': 0.05, 'sledge': 0.1}.get(kind, 0.0)
        shaft = L - z0
        if kind in ('spear', 'tallspear', 'yari', 'halberd', 'glaive', 'trident'):
            shaft = L - 0.05
        cyl(pole, r, shaft, (0, 0, z0 + shaft / 2), m=wood if kind not in ('iv',) else cmat('chrome', 'metal'), seg=8, name='shaft', axis='Z')
        if kind == 'cane':
            cyl(pole, 0.018, 0.13, (0, -0.055, L), m=wood, seg=8, name='cane_handle', axis='Y')
        elif kind in ('spear', 'tallspear', 'yari'):
            cyl(pole, 0.03, 0.22, (0, 0, L + 0.06), m=metal, r2=0.002, seg=8, name='spear_head', axis='Z').scale = (1.0, 0.45, 1.0)
            cyl(pole, 0.026, 0.06, (0, 0, L - 0.07), m=metal, seg=8, name='spear_socket', axis='Z')
            if kind == 'yari':
                cyl(pole, 0.03, 0.08, (0, 0, L - 0.12), m=wearm(col(2, 'red')), seg=8, name='yari_tassel', axis='Z')
        elif kind in ('halberd', 'glaive'):
            cyl(pole, 0.025, 0.25, (0, 0, L + 0.07), m=metal, r2=0.002, seg=8, name='halberd_spike', axis='Z').scale = (1.0, 0.45, 1.0)
            if kind == 'halberd':
                prism(pole, [(0.0, -0.08), (0.0, 0.08), (0.17, 0.12), (0.2, 0.0), (0.17, -0.12)], 0.012, (0, 0, L - 0.08), (0, 0, 90), metal, bev=0.003, name='halberd_axe')
            else:
                prism(pole, [(0.0, -0.12), (0.0, 0.2), (0.09, 0.1), (0.07, -0.1)], 0.012, (0, 0, L - 0.05), (0, 0, 90), metal, bev=0.003, name='glaive_blade')
        elif kind == 'trident':
            for x in (-0.06, 0, 0.06):
                cyl(pole, 0.01, 0.22, (x, 0, L + 0.08), m=metal, r2=0.002, seg=6, name=f'tine{x}', axis='Z')
            box(pole, (0.14, 0.02, 0.02), (0, 0, L - 0.03), m=metal, bev=0.004, name='trident_bar')
        elif kind == 'pitchfork':
            box(pole, (0.14, 0.02, 0.02), (0, 0, L), m=metal, bev=0.004, name='fork_bar')
            for x in (-0.06, 0, 0.06):
                cyl(pole, 0.008, 0.2, (x, 0, L + 0.1), m=metal, r2=0.002, seg=6, name=f'fork_tine{x}', axis='Z')
        elif kind == 'shovel':
            prism(pole, [(-0.012, 0.27), (0.012, 0.27), (0.012, 0.05), (0.0, 0.0), (-0.012, 0.05)], 0.22, (0, 0, 0), (0, 0, 0), cmat('iron', 'dull_metal'), bev=0.004,
                  name='shovel_blade')
            cyl(pole, 0.018, 0.12, (0, 0, L), m=wood, seg=8, name='shovel_grip', axis='X')
        elif kind == 'hoe':
            box(pole, (0.18, 0.12, 0.02), (0, -0.06, 0.012), m=cmat(col(1, 'iron'), 'dull_metal'), bev=0.006, name='hoe_blade')
        elif kind == 'oar':
            box(pole, (0.14, 0.025, 0.5), (0, 0, L + 0.2), m=wood, bev=0.01, name='oar_blade')
        elif kind in ('mop', 'broomstick'):
            if kind == 'mop':
                for k in range(10):
                    a = k / 10 * math.tau
                    box(pole, (0.035, 0.03, 0.2), (math.cos(a) * 0.06, math.sin(a) * 0.06, 0.09), (-math.sin(a) * 22, math.cos(a) * 22, 0), m=cmat('offwhite', 'rough'),
                        bev=0.01, name=f'mop{k}')
                cyl(pole, 0.035, 0.05, (0, 0, 0.18), m=cmat('grey', 'plastic'), seg=10, name='mop_clamp', axis='Z')
            else:
                cyl(pole, 0.1, 0.4, (0, 0, 0.2), m=cmat('straw', 'rough'), r2=0.035, seg=12, name='broom_bristles', axis='Z')
                cyl(pole, 0.04, 0.05, (0, 0, 0.38), m=hardm('darkbrown'), seg=8, name='broom_tie', axis='Z')
        elif kind == 'iv':
            box(pole, (0.2, 0.02, 0.02), (0, 0, L), m=cmat('chrome', 'metal'), bev=0.004, name='iv_bar')
            box(pole, (0.09, 0.03, 0.14), (0.07, 0, L - 0.1), m=cmat((0.55, 0.62, 0.65), 'glass'), bev=0.02, name='iv_bag')
            for k in range(3):
                a = k / 3 * math.tau
                cyl(pole, 0.012, 0.2, (math.cos(a) * 0.08, math.sin(a) * 0.08, 0.03), rot=(math.sin(a) * 70, -math.cos(a) * 70, 0), m=cmat('chrome', 'metal'), seg=6,
                    name=f'iv_foot{k}', axis='Z')
        elif kind == 'crook':
            for k in range(5):
                a0, a1 = math.radians(k * 45), math.radians((k + 1) * 45)
                rod(pole, (0, -0.07 + math.cos(a0) * 0.07, L + math.sin(a0) * 0.07), (0, -0.07 + math.cos(a1) * 0.07, L + math.sin(a1) * 0.07), r,
                    m=cmat(col(1, 'gold'), 'metal') if is_metal(col(1, 'gold')) else wood, name=f'crook{k}')
        elif kind == 'fanpole':
            ball(pole, 0.26, (0, 0, L + 0.12), scale=(1.0, 0.08, 0.7), m=wearm(col(1, 'white')), name='fan_feathers')
            ball(pole, 0.04, (0, 0, L - 0.08), m=cmat('gold', 'metal'), name='fan_knob')
        elif kind == 'antlerstaff':
            for sx in (-1, 1):
                p0 = Vector((0, 0, L))
                p1 = p0 + Vector((sx * 0.1, 0, 0.12))
                rod(pole, p0, p1, 0.016, m=hardm('cream'), r2=0.01, seg=6, name=f'antlerstaff_a{sx}')
                rod(pole, p1, p1 + Vector((sx * 0.06, 0, 0.1)), 0.01, m=hardm('cream'), r2=0.003, seg=6, name=f'antlerstaff_b{sx}')
            ball(pole, 0.035, (0, 0, L + 0.06), m=glowm((0.4, 1.0, 0.4), 3.0), name='antlerstaff_glow')
        elif kind == 'ringstaff':
            M.torus(pole, 0.07, 0.008, (0, 0, L + 0.07), (90, 0, 0), m=cmat('brass', 'metal'), name='staff_ring')
            for x in (-0.06, 0.06):
                M.torus(pole, 0.022, 0.006, (x, 0, L + 0.04), (90, 0, 0), m=cmat('brass', 'metal'), name=f'staff_ringlet{x}')
        elif kind == 'orbstaff':
            for k in range(3):
                a = k / 3 * math.tau
                rod(pole, (0, 0, L - 0.04), (math.cos(a) * 0.05, math.sin(a) * 0.05, L + 0.1), 0.01, m=wood, name=f'claw{k}')
            ball(pole, 0.055, (0, 0, L + 0.1), m=glowm(colour(col(1, 'skyblue')), 4.0), name='staff_orb')
        elif kind == 'skullstaff':
            ball(pole, 0.06, (0, 0, L + 0.05), scale=(0.9, 1.0, 1.0), m=hardm('cream'), name='staff_skull')
            for sx in (-1, 1):
                ball(pole, 0.014, (sx * 0.022, -0.05, L + 0.06), m=glowm((1.0, 0.2, 0.05), 5.0), name=f'skull_eye{sx}')
        elif kind == 'pickaxe':
            for sx in (-1, 1):
                rod(pole, (0, 0, 0.05), (sx * 0.24, 0, 0.11), 0.026, m=cmat('iron', 'dull_metal'), r2=0.006, seg=6, name=f'pick{sx}')
        elif kind == 'sledge':
            box(pole, (0.22, 0.09, 0.09), (0, 0, 0.05), m=cmat('iron', 'dull_metal'), bev=0.015, name='sledge_head')
        elif kind == 'flag':
            box(pole, (0.02, 0.5, 0.34), (0, 0.25, L - 0.2), m=wearm(col(1, 'red')), bev=0.005, name='flag_cloth')
        elif kind == 'cross':
            box(pole, (0.2, 0.025, 0.025), (0, 0, L - 0.15), m=cmat(col(1, 'gold'), 'metal'), bev=0.005, name='cross_bar')
        elif kind == 'staff':
            ball(pole, 0.03, (0, 0, L + 0.01), m=wood, name='staff_knob')
        elif kind == 'lantern_pole':
            rod(pole, (0, 0, L), (0, -0.2, L + 0.05), 0.012, m=wood, name='lantern_arm')
            box(pole, (0.08, 0.08, 0.11), (0, -0.2, L - 0.06), m=glowm((1.0, 0.7, 0.25), 4.0), bev=0.01, name='pole_lantern')
        grip = {'cane': 0.82, 'shovel': 1.0, 'pickaxe': 0.9, 'sledge': 0.94}.get(kind, 1.12)
        ctx.hold = ('pole', grip, kind)
        ctx.hands_busy.add('R')
        ctx.pole_len = L
        ctx.spear = kind in ('spear', 'tallspear', 'yari', 'halberd', 'glaive', 'trident')
        return pole
    return item


GUNS = {
    # builder, right grip, left grip (in the gun's own space), muzzle flash size
    'rifle': ('build_rifle', (0, -0.03, -0.05), (0, 0.27, -0.01), 0.14),
    'smg': ('build_smg', (0, -0.02, -0.045), (0, 0.2, -0.05), 0.11),
    'shotgun': ('build_shotgun', (0, -0.12, -0.03), (0, 0.24, 0.0), 0.16),
    'sniper': ('build_sniper', (0, -0.07, -0.05), (0, 0.24, -0.02), 0.14),
    'launcher': ('build_grenade', (0, -0.02, -0.08), (0, 0.31, -0.05), 0.12),
    'energy': ('build_plasma', (0, -0.02, -0.05), (0, 0.2, -0.02), 0.12),
    'musket': ('musket', (0, -0.1, -0.03), (0, 0.3, 0.0), 0.16),
    'carbine': ('build_rifle', (0, -0.03, -0.05), (0, 0.27, -0.01), 0.12),
}


def build_musket(root):
    """A long wooden flintlock long gun along +Y."""
    wood, steel = hardm('wood'), cmat('iron', 'dull_metal')
    cyl(root, 0.012, 0.95, (0, 0.45, 0.04), m=steel, seg=10, name='musket_barrel')
    box(root, (0.035, 0.75, 0.045), (0, 0.3, 0.02), m=wood, bev=0.006, name='musket_stock_fore')
    prism(root, [(-0.06, 0.04), (-0.06, -0.0), (-0.38, -0.08), (-0.4, 0.04)], 0.04, m=wood, bev=0.008, name='musket_butt')
    box(root, (0.02, 0.06, 0.04), (0.02, 0.0, 0.05), m=steel, bev=0.004, name='flintlock')
    return {'muzzle': (0, 0.93, 0.04)}


def i_gun(kind):
    def item(ctx, *cols):
        rig = ctx.rig
        builder, rg, lg, fs = GUNS[kind]
        gun = rig.joint('gun', ctx.spine, (-0.07, -0.17 - (ctx.chest[1] - 0.23) / 2 - (0.08 if ctx.b.get('belly') else 0), 0.17), (-22, 0, 195))
        g = empty('gun_item', gun)
        parts = build_musket(g) if builder == 'musket' else getattr(M, builder)(g)
        rig.named['gun_item'] = g
        ctx.fx['flash'] = rig.parts['flash'] = (E.energy_flash(g, parts['muzzle'], 0.24) if kind == 'energy' else M.flash_star(g, parts['muzzle'], fs))
        ctx.part('gun', gun)
        ctx.grips = {'R': ('gun_item', rg), 'L': ('gun_item', lg)}
        ctx.hold = ('gun', kind)
        ctx.hands_busy |= {'R', 'L'}
        return g
    return item


def i_heavy(kind):
    """A heavy gun carried at the hip: a light machine gun or a rotary gun."""
    def item(ctx, *cols):
        rig = ctx.rig
        gun = rig.joint('gun', ctx.spine, (-0.07, -0.3 - (0.06 if ctx.b.get('belly') else 0), 0.1), (-4, 0, 197))
        g = empty('gun_item', gun)
        if kind == 'lmg':
            g.scale = (0.85, 0.85, 0.85)
            parts = E.build_hmg(g)
            ctx.grips = {'R': ('gun_item', (0, -0.11, -0.09)), 'L': ('gun_item', (0, 0.32, -0.08))}
        else:
            parts = M.build_minigun(g)
            ctx.grips = {'R': ('gun_item', (0, -0.16, -0.08)), 'L': ('gun_item', (0, 0.02, 0.09))}
        rig.named['gun_item'] = g
        ctx.fx['flash'] = rig.parts['flash'] = M.flash_star(g, parts['muzzle'], 0.26 if kind == 'lmg' else 0.3)
        ctx.part('gun', gun)
        ctx.hold = ('hip', kind)
        ctx.hands_busy |= {'R', 'L'}
        return g
    return item


def i_rocket(ctx, *cols):
    rig = ctx.rig
    gun = rig.joint('gun', ctx.spine, (-0.16, -0.28, 0.5), (8, 0, 180))
    g = empty('gun_item', gun)
    parts = M.build_rocket(g)
    rig.named['gun_item'] = g
    ctx.fx['flash'] = rig.parts['flash'] = M.flash_star(g, parts['muzzle'], 0.22)
    ctx.part('gun', gun)
    ctx.grips = {'R': ('gun_item', (0, -0.01, -0.05)), 'L': ('gun_item', (0, 0.22, -0.04))}
    ctx.hold = ('shoulder', 'rocket')
    ctx.hands_busy |= {'R', 'L'}


def i_twohand(kind):
    """Big two-handed weapons and tools held across the body (great axe, great sword, maul)."""
    def item(ctx, *cols):
        c = list(cols)
        col = lambda i, d: c[i] if len(c) > i and c[i] else d
        rig = ctx.rig
        gun = rig.joint('gun', ctx.spine, (0.0, -0.24 - (0.06 if ctx.b.get('belly') else 0), 0.08), (110, 25, 0))
        g = empty('gun_item', gun)
        wood, metal = hardm(col(1, 'wood')), cmat(col(0, 'steel'), 'metal')
        if kind == 'greataxe':
            cyl(g, 0.022, 1.1, (0, 0.35, 0), m=wood, seg=8, name='ga_haft', axis='Y')
            for sx in (-1, 1):
                prism(g, [(-0.05, 0.0), (0.05, 0.0), (0.1, 0.2), (-0.12, 0.2)], 0.02, (0, 0.82, sx * 0.02), (0, 90 if sx > 0 else -90, 0), metal, bev=0.004, name=f'ga_blade{sx}')
        elif kind == 'greatsword':
            blade(g, 1.0, w=0.06, col=col(0, 'steel'), guard='steel', grip_len=0.28)
            g.rotation_euler = Euler((0, 0, math.pi), 'XYZ')
        elif kind == 'maul':
            cyl(g, 0.022, 1.0, (0, 0.3, 0), m=wood, seg=8, name='maul_haft', axis='Y')
            box(g, (0.12, 0.14, 0.24), (0, 0.8, 0), m=metal, bev=0.02, name='maul_head')
        elif kind == 'lute':
            ball(g, 0.14, (0, 0.05, 0), scale=(0.55, 1.2, 1.0), m=hardm(col(0, 'saddle')), name='lute_body')
            cyl(g, 0.03, 0.45, (0, 0.38, 0), m=hardm('darkwood'), seg=8, name='lute_neck', axis='Y')
            box(g, (0.05, 0.1, 0.07), (0, 0.62, 0.02), (20, 0, 0), m=hardm('darkwood'), bev=0.008, name='lute_head')
            cyl(g, 0.035, 0.01, (-0.075, 0.05, 0), m=cmat('black', 'cloth'), seg=12, name='lute_hole', axis='X')
        rig.named['gun_item'] = g
        ctx.part('gun', gun)
        if kind == 'lute':
            ctx.grips = {'R': ('gun_item', (-0.08, 0.0, 0.05)), 'L': ('gun_item', (-0.04, 0.45, -0.03))}
            gun.rotation_euler = Euler((R(100), R(-70), 0), 'XYZ')
            ctx.rig.rest['gun'] = (Vector(gun.location), Vector((100, -70, 0)))
        elif kind == 'greatsword':
            ctx.grips = {'R': ('gun_item', (0, -0.03, 0)), 'L': ('gun_item', (0, -0.2, 0))}
        else:
            ctx.grips = {'R': ('gun_item', (0, -0.08, 0)), 'L': ('gun_item', (0, 0.2, 0))}
        ctx.hold = ('twohand', kind)
        ctx.hands_busy |= {'R', 'L'}
    return item


def i_pistol(kind='pistol'):
    def item(ctx, *cols):
        root = hand_root(ctx, 'R', 'pistol', rot=(-90, 0, 180), loc=(0, -0.035, -0.07))
        if kind == 'revolver':
            parts = M.build_magnum(root)
        elif kind == 'flintlock':
            parts = {'muzzle': (0, 0.3, 0.04)}
            cyl(root, 0.012, 0.3, (0, 0.15, 0.04), m=cmat('iron', 'dull_metal'), seg=8, name='fl_barrel')
            prism(root, [(-0.03, 0.05), (0.06, 0.05), (0.04, 0.02), (-0.04, -0.08), (-0.07, -0.07)], 0.03, m=hardm('wood'), bev=0.005, name='fl_grip')
        elif kind == 'energy':
            parts = M.build_pistol(root)
            box(root, (0.03, 0.12, 0.012), (0, 0.06, 0.075), m=glowm((0.2, 0.7, 1.0), 3.0), bev=0.003, name='energy_strip')
        else:
            parts = M.build_pistol(root)
        ctx.fx['flash'] = ctx.rig.parts['flash'] = (E.energy_flash(root, parts['muzzle'], 0.16) if kind == 'energy' else M.flash_star(root, parts['muzzle'], 0.17))
        ctx.rig.named['pistol'] = root
        ctx.hold = ('pistol', kind)
        ctx.hands_busy.add('R')
    return item


def i_chest(kind):
    """Things held flat on the left forearm at the chest (clipboard, book, tablet, scroll...)."""
    def item(ctx, *cols):
        c = list(cols)
        col = lambda i, d: c[i] if len(c) > i and c[i] else d
        root = hand_root(ctx, 'L', 'chestitem', rot=(-35, 0, 0), loc=(0.0, -0.03, -0.04))
        if kind == 'clipboard':
            box(root, (0.22, 0.014, 0.3), (0, -0.03, 0.02), m=hardm(col(0, 'brown')), bev=0.004, name='board')
            box(root, (0.18, 0.006, 0.24), (0, -0.04, 0.03), m=cmat('white', 'cloth'), bev=0.002, name='paper')
            box(root, (0.08, 0.012, 0.02), (0, -0.042, -0.11), m=cmat('steel', 'metal'), bev=0.003, name='clip')
        elif kind in ('book', 'holybook', 'notepad'):
            s = {'book': 1.0, 'holybook': 1.0, 'notepad': 0.6}[kind]
            box(root, (0.18 * s, 0.05 * s, 0.24 * s), (0, -0.04, 0.02), m=hardm(col(0, 'maroon' if kind == 'book' else 'black')), bev=0.006, name='book')
            box(root, (0.17 * s, 0.052 * s, 0.22 * s), (0.008, -0.04, 0.02), m=cmat('cream', 'cloth'), bev=0.003, name='pages')
            if kind == 'holybook':
                box(root, (0.025, 0.054, 0.1), (0, -0.04, 0.03), m=cmat('gold', 'metal'), bev=0.003, name='book_mark_v')
                box(root, (0.07, 0.054, 0.025), (0, -0.04, 0.05), m=cmat('gold', 'metal'), bev=0.003, name='book_mark_h')
        elif kind in ('tablet', 'laptop'):
            s = 1.0 if kind == 'tablet' else 1.3
            box(root, (0.2 * s, 0.015, 0.28 * s), (0, -0.03, 0.02), m=cmat('black', 'plastic'), bev=0.006, name='tablet')
            box(root, (0.18 * s, 0.006, 0.25 * s), (0, -0.04, 0.02), m=glowm((0.25, 0.55, 0.8), 1.2), bev=0.003, name='tablet_screen')
        elif kind in ('scroll', 'papyrus'):
            box(root, (0.2, 0.006, 0.28), (0, -0.03, 0.02), m=cmat(col(0, 'cream'), 'cloth'), bev=0.002, name='scroll_sheet')
            for z in (-0.12, 0.16):
                cyl(root, 0.022, 0.24, (0, -0.035, z), m=hardm('wood') if kind == 'scroll' else cmat(col(0, 'cream'), 'cloth'), seg=8, name=f'scroll_roll{z}', axis='X')
        elif kind == 'claytablet':
            box(root, (0.15, 0.04, 0.2), (0, -0.04, 0.02), m=hardm(col(0, 'tan')), bev=0.01, name='clay_tablet')
            for k in range(5):
                box(root, (0.11, 0.004, 0.006), (0, -0.062, -0.05 + k * 0.03), m=hardm('brown'), bev=0.001, name=f'cuneiform{k}')
        elif kind == 'tray':
            box(root, (0.26, 0.015, 0.2), (0, -0.03, 0.0), m=cmat('chrome', 'metal'), bev=0.004, name='tray')
            for k, cc in enumerate(((0.3, 1.0, 0.4), (0.3, 0.6, 1.0), (1.0, 0.4, 0.3))):
                cyl(root, 0.02, 0.09, (-0.07 + k * 0.07, -0.08, 0.0), m=glowm(cc, 1.5), seg=8, name=f'vial{k}', axis='Y')
        elif kind == 'map':
            box(root, (0.3, 0.006, 0.22), (0, -0.03, 0.02), m=cmat('cream', 'cloth'), bev=0.002, name='map')
            box(root, (0.12, 0.007, 0.06), (0.03, -0.032, 0.0), m=cmat('green', 'cloth'), bev=0.001, name='map_land')
        elif kind == 'plans':
            for k in range(2):
                cyl(root, 0.035, 0.32, (0.0, -0.05, -0.04 + k * 0.08), m=cmat(('skyblue', 'white')[k], 'cloth'), seg=10, name=f'plan{k}', axis='X')
        ctx.rig.named['chestitem'] = root
        ctx.off = ('chest', kind)
        ctx.hands_busy.add('L')
    return item


def i_shield(kind):
    """Shields on the left forearm, facing outwards (forwards when guarding)."""
    def item(ctx, *cols):
        c = list(cols)
        col = lambda i, d: c[i] if len(c) > i and c[i] else d
        stand = empty('shield', ctx.j['elL'], (0.09 + 0.3 * wideness(ctx), 0.0, -0.15))
        ctx.part('shield', stand)
        # The forearm lies across the body when guarding: turn the shield so its top is up (its point or long side down)
        # and drop it a little, so it covers the body rather than the face. Round shields need no turn.
        round_kind = kind in ('round', 'viking', 'hoplon', 'buckler', 'parma', 'ringed', 'wicker_round')
        # Broad chests lift the arm further, which leans the shield's top inwards: lean it back.
        lean = 100 * max(0.0, wideness(ctx) - 0.04)
        root = stand if round_kind else empty('shield_face', stand, (0.0, 0.1, 0.0), (90 + lean, 0, 0))
        f = lambda cc: cmat(cc, 'metal') if is_metal(cc) else (cmat(cc, 'plastic') if kind in ('riot', 'ballistic') else wearm(cc))
        if kind in ('round', 'viking', 'hoplon', 'buckler', 'parma', 'ringed', 'wicker_round'):
            r = {'round': 0.36, 'viking': 0.42, 'hoplon': 0.45, 'buckler': 0.17, 'parma': 0.26, 'ringed': 0.36, 'wicker_round': 0.36}[kind]
            cyl(root, r, 0.04, (0.0, 0, 0), m=f(col(0, 'wood')), seg=24, name='shield_disc', axis='X')
            if kind == 'viking':  # painted halves
                prism(root, [(-r * 0.98, 0.0), (r * 0.98, 0.0), (r * 0.7, r * 0.7), (0.0, r * 0.98), (-r * 0.7, r * 0.7)], 0.01, (0.022, 0, 0), (0, 0, 0), f(col(1, 'white')), bev=0.0, name='shield_half')
            if kind in ('hoplon', 'ringed', 'round'):
                M.torus(root, r * 0.97, 0.025, (0.015, 0, 0), (0, 90, 0), m=f(col(1, col(0, 'wood'))), name='shield_rim')
            if kind == 'ringed':
                for k in (0.45, 0.7):
                    M.torus(root, r * k, 0.012, (0.02, 0, 0), (0, 90, 0), m=f(col(1, 'bronze')), name=f'shield_ring{k}')
            ball(root, 0.06 if r > 0.2 else 0.045, (0.03, 0, 0), scale=(0.6, 1, 1), m=cmat('iron' if kind == 'viking' else 'bronze', 'metal'), name='boss')
        elif kind in ('heater', 'kite'):
            prof = [(-0.2, 0.24), (0.2, 0.24), (0.2, 0.02), (0.0, -0.3), (-0.2, 0.02)] if kind == 'heater' else [(-0.2, 0.28), (0.2, 0.28), (0.18, 0.1), (0.0, -0.5), (-0.18, 0.1)]
            prism(root, prof, 0.035, (0, 0, 0), (0, 0, 0), f(col(0, 'white')), bev=0.01, name='heater')
            prism(root, [(-0.035, 0.2), (0.035, 0.2), (0.035, -0.2), (-0.035, -0.2)], 0.04, (0.004, 0, 0), (0, 0, 0), f(col(1, 'red')), bev=0.004, name='heater_bar_v')
            prism(root, [(-0.17, 0.13), (0.17, 0.13), (0.17, 0.06), (-0.17, 0.06)], 0.04, (0.004, 0, 0), (0, 0, 0), f(col(1, 'red')), bev=0.004, name='heater_bar_h')
        elif kind in ('scutum', 'oval', 'tower', 'wicker', 'egypt'):
            w, hgt = {'scutum': (0.32, 0.5), 'oval': (0.28, 0.42), 'tower': (0.3, 0.52), 'wicker': (0.26, 0.46), 'egypt': (0.24, 0.38)}[kind]
            if kind == 'oval':
                cyl(root, w, 0.04, (0, 0, 0), m=f(col(0, 'green')), seg=24, name='oval', axis='X').scale = (1.0, 1.0, hgt / w)
            else:
                for k, (yy, a) in enumerate(((-w * 0.66, -25), (0.0, 0.0), (w * 0.66, 25))) if kind == 'scutum' else enumerate(((0.0, 0.0),)):
                    ww = w * 0.7 if kind == 'scutum' else w * 2
                    box(root, (0.035, ww, hgt * 2), (abs(yy) * -0.2, yy, 0), (0, 0, a), m=f(col(0, 'red')), bev=0.01, name=f'shield_panel{k}')
                if kind == 'egypt':
                    cyl(root, w, 0.04, (0, 0, hgt), m=f(col(0, 'tan')), seg=16, name='egypt_top', axis='X')
                if kind == 'wicker':
                    for k in range(6):
                        box(root, (0.04, w * 2, 0.012), (0.002, 0, -hgt + 0.1 + k * hgt * 0.33), m=hardm('brown'), bev=0.002, name=f'weave{k}')
            if kind == 'scutum':
                box(root, (0.04, 0.05, hgt * 1.8), (0.02, 0, 0), m=cmat(col(1, 'brass'), 'metal'), bev=0.008, name='scutum_spine')
            ball(root, 0.06, (0.03, 0, 0), scale=(0.6, 1, 1), m=cmat(col(1, 'brass'), 'metal'), name='boss')
        elif kind == 'riot':
            box(root, (0.03, 0.5, 0.9), (0.0, 0, 0.0), m=cmat((0.3, 0.38, 0.45), 'glass'), bev=0.02, name='riot_shield')
            box(root, (0.035, 0.36, 0.08), (0.003, 0, 0.3), m=cmat('white', 'plastic'), bev=0.005, name='riot_band')
        elif kind == 'ballistic':
            box(root, (0.05, 0.5, 0.82), (0.0, 0, 0.05), m=cmat(col(0, 'black'), 'plastic'), bev=0.03, name='ballistic_shield')
            box(root, (0.055, 0.22, 0.07), (0.003, 0, 0.32), m=cmat((0.1, 0.15, 0.2), 'glass'), bev=0.008, name='viewport')
        ctx.off = ('shield', kind)
        ctx.hands_busy.add('L')
    return item


def i_bow(ctx, col='wood'):
    """A bow in the left hand: limbs along the hand's Y (vertical when the arm points forwards)."""
    root = hand_root(ctx, 'L', 'bow', loc=(0, 0, -0.05))
    m = hardm(col)
    pts = [(-0.7, 0.16), (-0.45, 0.06), (-0.2, 0.01), (0.0, 0.0), (0.2, 0.01), (0.45, 0.06), (0.7, 0.16)]
    for k in range(len(pts) - 1):
        (y0, z0), (y1, z1) = pts[k], pts[k + 1]
        rod(root, (0, y0, z0), (0, y1, z1), 0.016 if k in (2, 3) else 0.012, m=m, seg=8, name=f'limb{k}')
    sm = cmat('offwhite', 'cloth')
    braced = empty('string_braced', root)
    rod(braced, (0, -0.7, 0.16), (0, 0.7, 0.16), 0.004, m=sm, seg=4, name='string')
    ctx.part('string_braced', braced, item=False)
    drawn = empty('string_drawn', root)
    rod(drawn, (0, -0.7, 0.16), (0, 0.0, 0.55), 0.004, m=sm, seg=4, name='string_a')
    rod(drawn, (0, 0.7, 0.16), (0, 0.0, 0.55), 0.004, m=sm, seg=4, name='string_b')
    rod(drawn, (0.0, 0.0, 0.55), (0.0, 0.0, -0.12), 0.006, m=hardm('wood'), seg=4, name='arrow_shaft')
    cyl(drawn, 0.014, 0.05, (0, 0.0, -0.14), m=cmat('steel', 'metal'), r2=0.002, seg=4, name='arrow_tip', axis='Z').rotation_euler = Euler((math.pi, 0, 0), 'XYZ')
    ctx.part('string_drawn', drawn, item=False)
    ctx.rig.named['bow'] = root
    ctx.off = ('bow',)
    ctx.hands_busy.add('L')


def i_broom(ctx, col='wood', col2='straw'):
    """A push broom held in both hands; its head on the floor."""
    rig = ctx.rig
    s = ctx.b['scale']
    br = rig.joint('broom', rig.turn, (-0.08 * s, -0.52 * s, 0.0))
    br.scale = (s, s, s)
    ctx.part('broom', br)
    lean = empty('broom_lean', br, (0, 0, 0), (-16, 0, 0))
    cyl(lean, 0.016, 1.28, (0, 0, 0.68), m=hardm(col), seg=8, name='broom_handle', axis='Z')
    box(lean, (0.42, 0.07, 0.05), (0, 0, 0.035), m=hardm('darkwood'), bev=0.01, name='broom_head')
    box(lean, (0.4, 0.06, 0.04), (0, 0, 0.005), m=cmat(col2, 'rough'), bev=0.008, name='broom_bristles')
    rig.named['broom_lean'] = lean
    ctx.grips = {'R': ('broom_lean', (0.0, 0.0, 0.92)), 'L': ('broom_lean', (0.0, 0.0, 1.22))}
    ctx.hold = ('broom',)
    ctx.hands_busy |= {'R', 'L'}


def i_turret(ctx, *cols):
    """A heavy machine gun on a tripod in front of the operator."""
    rig = ctx.rig
    s = ctx.b['scale']
    tri = rig.joint('tripod', rig.turn, (0.0, -0.55 * s, 0.0))
    tri.scale = (s, s, s)
    m = cmat('gunmetal', 'metal')
    for k in range(3):
        a = k / 3 * math.tau + math.pi / 2
        rod(tri, (0, 0, 0.92), (math.cos(a) * 0.42, math.sin(a) * 0.42, 0.0), 0.02, m=m, name=f'tripod_leg{k}')
    gun = rig.joint('gun', tri, (0, 0, 1.02), (0, 0, 180))
    g = empty('gun_item', gun)
    parts = E.build_hmg(g)
    rig.named['gun_item'] = g
    ctx.fx['flash'] = rig.parts['flash'] = M.flash_star(g, parts['muzzle'], 0.3)
    box(tri, (0.3, 0.06, 0.4), (0, -0.25, 1.05), m=cmat('olive', 'dull_metal'), bev=0.01, name='gun_shield')
    ctx.grips = {'R': ('gun_item', (-0.02, -0.11, -0.09)), 'L': ('gun_item', (0.02, -0.11, -0.05))}
    ctx.hold = ('turret',)
    ctx.hands_busy |= {'R', 'L'}


ITEMS = {}
for _k in ('sword', 'longsword', 'gladius', 'cutlass', 'katana', 'leafsword', 'dagger', 'knife', 'machete', 'axe', 'hammer', 'warhammer', 'mace', 'hatchet',
           'flail', 'baton', 'club', 'bat', 'pipe', 'crowbar', 'stick', 'vine', 'torch', 'candle', 'sceptre', 'tankard', 'flask', 'flashlight', 'handset',
           'quill', 'brush', 'wand', 'bottle', 'chisel', 'fan', 'whip', 'wrench', 'screwdriver', 'sickle', 'trowel', 'grenade', 'bowl', 'orb', 'key', 'rope'):
    ITEMS[_k] = i_onehand(_k)
for _k in ('lantern', 'toolbox', 'briefcase', 'suitcase', 'bag', 'shopping', 'medkit', 'case', 'bucket', 'basket', 'censer', 'jar', 'sack', 'bundle', 'leash',
           'camera'):
    ITEMS[_k] = i_carry(_k)
for _k in ('cane', 'staff', 'spear', 'tallspear', 'halberd', 'pitchfork', 'shovel', 'hoe', 'oar', 'mop', 'iv', 'crook', 'fanpole', 'antlerstaff', 'ringstaff',
           'orbstaff', 'yari', 'pickaxe', 'broomstick', 'trident', 'flag', 'skullstaff', 'lantern_pole', 'glaive', 'quarterstaff', 'cross', 'sledge'):
    ITEMS[_k] = i_pole(_k)
for _k in GUNS:
    ITEMS[_k] = i_gun(_k)
ITEMS.update({'lmg': i_heavy('lmg'), 'minigun': i_heavy('minigun'), 'rocket': i_rocket, 'greataxe': i_twohand('greataxe'),
              'greatsword': i_twohand('greatsword'), 'maul': i_twohand('maul'), 'lute': i_twohand('lute'), 'pistol': i_pistol('pistol'),
              'revolver': i_pistol('revolver'), 'flintlock': i_pistol('flintlock'), 'energypistol': i_pistol('energy'), 'bow': i_bow, 'broom': i_broom,
              'turret': i_turret})
CHEST = {k: i_chest(k) for k in ('clipboard', 'book', 'holybook', 'notepad', 'tablet', 'laptop', 'scroll', 'papyrus', 'claytablet', 'tray', 'map', 'plans')}
SHIELDS = {'shield_' + k: i_shield(k) for k in ('round', 'viking', 'hoplon', 'buckler', 'parma', 'ringed', 'heater', 'kite', 'scutum', 'oval', 'tower', 'wicker',
                                                'egypt', 'riot', 'ballistic')}


def build_off(ctx, spec_off):
    name, *cols = spec_off.split(':')
    if name in CHEST:
        return CHEST[name](ctx, *cols)
    if name in SHIELDS:
        return SHIELDS[name](ctx, *cols)
    if name == 'bow':
        return i_bow(ctx, *cols)
    it = ITEMS[name]
    if hasattr(it, 'left'):
        return it.left(ctx, *cols)
    raise KeyError(f'{name} cannot be held in the left hand')


def build_person(rig, spec):
    ctx = build_body(rig, spec)
    for w in spec['wear']:
        name, *cols = w.split(':')
        PIECES[name](ctx, *cols)
    if spec['hat']:
        name, *cols = spec['hat'].split(':')
        HATS[name](ctx, *cols)
    if spec['hold']:
        name, *cols = spec['hold'].split(':')
        ITEMS[name](ctx, *cols)
    if spec['off']:
        build_off(ctx, spec['off'])
    if spec['glow']:
        make_glow(rig, colour(spec['glow']))
    return ctx


def make_glow(rig, c):
    """Ghosts and holograms: every surface glows in one colour, brighter where it was lighter."""
    cache = {}
    for o in rig.turn.children_recursive:
        if o.type != 'MESH':
            continue
        for slot in o.material_slots:
            src = slot.material
            if src is None or src.name.startswith('pp_glowover'):
                continue
            if src.name not in cache:
                b = next(n for n in src.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
                base = b.inputs['Base Color'].default_value
                lum = 0.3 * base[0] + 0.55 * base[1] + 0.15 * base[2]
                t = min(1.0, 0.25 + lum * 1.6)
                cc = tuple(min(1.0, c[i] * (0.45 + 0.75 * t)) for i in range(3))
                # A dark base keeps some shading from the lights; the glow gives the colour (whites clipped before).
                dark = tuple(x * 0.25 for x in cc)
                cache[src.name] = mat(f'pp_glowover_{cc[0]:.2f}_{cc[1]:.2f}_{cc[2]:.2f}', dark, 0.0, 0.6, emit=cc, strength=0.22 + 0.4 * t)
            slot.material = cache[src.name]


# --------------------------------------------------------------------- poses
# Rig conventions (enemies.py): the figure faces -Y, its right side is -X. Shoulder x < 0 lifts
# the arm forwards, shoulder y > 0 swings the right arm out (y < 0 the left), elbow x < 0 bends
# the forearm up. Spine x > 0 bends forwards.

ONE_REST = {  # the right arm with a one-hand thing, at rest; the left arm mirrors it
    'blade': {'shR': (-5, 8, 0), 'elR': (-32, 0, 0), 'handR': (62, 0, 0)},
    'up': {'shR': (-15, 8, 0), 'elR': (-75, 0, 0)},
    'point': {'shR': (-15, 8, 0), 'elR': (-75, 0, 0)},
    'carry': {'shR': (2, 12, 0), 'elR': (-5, 0, 0), 'handR': (0, -12, 0)},
}
TWO_POLES = {  # elbow pole vectors (right, left) for two-handed holds
    'gun': ((-0.35, 0.25, -0.3), (0.35, 0.1, -0.35)),
    'hip': ((-0.45, 0.2, -0.3), (0.45, 0.05, -0.35)),
    'shoulder': ((-0.45, 0.1, -0.3), (0.45, -0.05, -0.4)),
    'twohand': ((-0.4, 0.3, -0.3), (0.4, 0.1, -0.35)),
    'broom': ((-0.4, 0.3, -0.3), (0.4, 0.1, -0.35)),
    'turret': ((-0.45, 0.2, -0.3), (0.45, 0.2, -0.3)),
}


def left(pose):
    """A right-arm pose for the left arm."""
    return E.mirror({k: v for k, v in pose.items()})


def relaxed(ctx):
    p = {'shR': (2, 5, 0), 'shL': (2, -5, 0), 'elR': (-10, 0, 0), 'elL': (-10, 0, 0)}
    if ctx.b.get('stoop'):
        p.update({'spine': (9, 0, 0), 'neck': (10, 0, 0), 'head': (-14, 0, 0), 'knR': (6, 0, 0), 'knL': (6, 0, 0), 'hipR': (-4, 0, 0), 'hipL': (-4, 0, 0)})
    if ctx.b.get('belly') or ctx.bulky:
        p.update({'shR': (2, 11, 0), 'shL': (2, -11, 0)})
    return p


def grips(ctx, poles):
    return [('shR', 'elR', ctx.grips['R'], poles[0]), ('shL', 'elL', ctx.grips['L'], poles[1])]


ARMOUR = ('scale', 'cuirass', 'plate', 'mail', 'segmentata', 'lamellar', 'riot', 'heavyarmor', 'power', 'carrier', 'fur', 'spacesuit', 'hazmat', 'gambeson')


def wideness(ctx):
    """How much a broad chest (and armour on it) is in the way of a shield held across it."""
    cw, cd, ch = ctx.chest
    armour = any(w.split(':')[0] in ARMOUR for w in ctx.spec['wear'])
    return max(0.0, cw - 0.4) + max(0.0, cd - 0.23) + (0.04 if armour else 0.0)


def shield_guard(ctx, strike=False):
    """The left arm guarding with a shield across the body; broad people hold it further out."""
    w = wideness(ctx)
    t = min(w, 0.08)  # untwisting the arm further tilts the shield sideways: broad chests get the lift and the stand-off instead
    if strike:
        return {'shL': (-35 - 50 * w, 0, -70 + 90 * t), 'elL': (-70, 0, 0)}
    return {'shL': (-25 - 60 * w, 0, -70 + 100 * t), 'elL': (-75, 0, 0)}


def hold_pose(ctx):
    """The arms and the parts shown for what the hands hold. Returns (pose, sides the hold locks)."""
    out, locked = {}, set()
    h = ctx.hold or (None,)
    friendly = ctx.spec['temper'] == 'friendly'
    if h[0] == 'pole':
        out['ik'] = [('shR', 'elR', ('pole', (0.045, 0.02, h[1])), (-0.4, 0.3, -0.3))]
        locked.add('R')
    elif h[0] == 'onehand':
        out.update(ONE_REST[h[1]])
    elif h[0] == 'carry':
        out.update(ONE_REST['carry'])
    elif h[0] == 'pistol':
        out.update({'shR': (2, 7, 0), 'elR': (-12, 0, 0)})
    elif h[0] in TWO_POLES:
        out['ik'] = grips(ctx, TWO_POLES[h[0]])
        locked |= {'R', 'L'}
        if h[0] == 'gun' and friendly:
            out['gun'] = (-18, 0, 0)
    elif h[0] == 'bound':
        out['ik'] = [('shR', 'elR', ('bonds', (-0.045, 0.0, 0.03)), (-0.3, 0.3, -0.4)), ('shL', 'elL', ('bonds', (0.045, 0.0, 0.03)), (0.3, 0.3, -0.4))]
        locked |= {'R', 'L'}
    o = ctx.off or (None,)
    if 'L' not in locked:
        if o[0] == 'shield':
            out.update(shield_guard(ctx))
        elif o[0] == 'chest':
            out.update({'shL': (-18, -8, 0), 'elL': (-88, 0, 0)})
        elif o[0] == 'bow':
            out.update({'shL': (1, -7, 0), 'elL': (-12, 0, 0), 'handL': (-90, 0, 0)})
        elif o[0] == 'up':
            out.update(left(ONE_REST[o[1]]))
        elif o[0] == 'carry':
            out.update(left(ONE_REST['carry']))
    show = list(ctx.items)
    if o[0] == 'bow':
        show.append('string_braced')
    if 'bonds' in ctx.rig.parts:
        show.append('bonds')
    out['show'] = tuple(show)
    return out, locked


def walk_pose(ctx, k, base, hold):
    spec = ctx.spec
    wk = dict(swing=22, knee=38, arm=16)
    if ctx.robe:
        wk = dict(swing=15, knee=30, arm=14)
    if ctx.b.get('stoop'):
        wk = dict(swing=16, knee=30, arm=10)
    if ctx.bulky:
        wk = dict(swing=18, knee=32, arm=10)
    if spec['walk']:
        wk.update(spec['walk'])
    w = dict(E.walk(**wk)[k])
    h = ctx.hold or (None,)
    if h[0] in ('onehand', 'pistol', 'carry') and 'shR' in w:  # the held thing swings less
        w['shR'] = tuple(v * 0.5 for v in w['shR'])
    p = add(merge(base, hold), w)
    if h[0] == 'pole':
        p = merge(p, {'pole': ((8, 0, 0), (0, 0, 0), (-8, 0, 0), (0, 0, 0))[k]})
    if h[0] == 'gun':  # the soldier's walk: arms on the gun, no sway
        p = add(p, {'spine': (2, 0, 0)})
    return p


def free(locked, ctx, side):
    """Is this arm free to gesture (nothing held, nothing locked)?"""
    if side in locked:
        return False
    if side == 'R':
        return not ctx.hold
    return not ctx.off


# ---- idle actions (friendly people's graze frames)

def idle_actions(ctx, base, hold, locked):
    act = ctx.spec['idle']
    calm = merge(base, hold)
    h = ctx.hold or (None,)
    if act == 'look':
        g0 = add(calm, {'head': (0, 0, 38), 'neck': (0, 0, 10), 'spine': (0, 0, 8)})
        g1 = add(calm, {'head': (-6, 0, -38), 'neck': (0, 0, -10), 'spine': (0, 0, -8)})
        if free(locked, ctx, 'L'):  # shading the eyes
            g1 = merge(g1, {'ik': [('shL', 'elL', ('head', (0.06, -0.16, 0.17)), (0.5, 0.0, -0.2))]})
        return g0, g1
    if act == 'talk':
        g0, g1 = calm, calm
        if free(locked, ctx, 'R'):
            g0 = merge(g0, {'shR': (-38, 20, 0), 'elR': (-70, 0, 0)})
            g1 = merge(g1, {'shR': (-22, 30, 0), 'elR': (-48, 0, 0)})
        if free(locked, ctx, 'L'):
            g1 = merge(g1, {'shL': (-38, -18, 0), 'elL': (-70, 0, 0)})
            g0 = merge(g0, {'shL': (-12, -12, 0), 'elL': (-32, 0, 0)})
        g0 = add(g0, {'head': (-6, 0, 14), 'spine': (0, 0, 6)})
        g1 = add(g1, {'head': (5, 0, -12), 'spine': (0, 0, -6)})
        return g0, g1
    if act == 'read':  # reading or writing on what the left hand holds
        g = add(calm, {'head': (24, 0, 0), 'neck': (8, 0, 0)})
        if free(locked, ctx, 'R') or h[0] == 'onehand':
            g0 = merge(g, {'ik': [('shR', 'elR', ('chestitem', (0.03, -0.12, 0.02)), (-0.45, 0.3, -0.3))]})
            g1 = merge(g, {'ik': [('shR', 'elR', ('chestitem', (-0.04, -0.12, 0.1)), (-0.45, 0.3, -0.3))]})
            return g0, g1
        return g, add(g, {'head': (-10, 0, 10)})
    if act == 'sweep':
        g0 = add(calm, {'broom': (0, 0, 22), '@broom': (0.08, 0.0, 0), 'spine': (8, 0, 10)})
        g1 = add(calm, {'broom': (0, 0, -22), '@broom': (-0.1, 0.0, 0), 'spine': (8, 0, -10)})
        return g0, g1
    if act == 'dig':  # working with a long tool
        g0 = add(calm, {'pole': (22, 0, 0), '@pole': (0.0, -0.1, 0.0), 'spine': (18, 0, 0), 'neck': (6, 0, 0), 'knR': (10, 0, 0), 'knL': (10, 0, 0)})
        g1 = add(calm, {'pole': (6, 0, 0), 'spine': (6, 0, 0)})
        return g0, g1
    if act == 'work':  # hammering, tightening: the right hand strikes
        g = add(calm, {'spine': (16, 0, 0), 'neck': (8, 0, 0), 'head': (10, 0, 0)})
        g0 = merge(g, {'shR': (-125, 12, 0), 'elR': (-70, 0, 0), 'handR': (20, 0, 0)})
        g1 = merge(g, {'shR': (-55, 12, 0), 'elR': (-28, 0, 0), 'handR': (35, 0, 0)})
        if free(locked, ctx, 'L'):
            g0 = merge(g0, {'shL': (-45, -8, 0), 'elL': (-30, 0, 0)})
            g1 = merge(g1, {'shL': (-45, -8, 0), 'elL': (-30, 0, 0)})
        return g0, g1
    if act == 'pray':
        hands = [('shR', 'elR', ('spine', (-0.025, -0.26, 0.36)), (-0.5, 0.2, -0.4)), ('shL', 'elL', ('spine', (0.025, -0.26, 0.36)), (0.5, 0.2, -0.4))]
        g0 = merge(add(calm, {'head': (22, 0, 0), 'neck': (6, 0, 0)}), {'ik': hands})
        g1 = merge(add(calm, {'head': (-22, 0, 0), 'neck': (-6, 0, 0), 'spine': (-4, 0, 0)}), {'ik': hands})
        return g0, g1
    if act == 'think':  # a hand on the chin
        g0 = add(calm, {'head': (-8, 0, 10)})
        if free(locked, ctx, 'R') or h[0] in ('onehand', 'carry'):
            g0 = merge(g0, {'ik': [('shR', 'elR', ('head', (-0.01, -0.1, -0.06)), (-0.4, 0.0, -0.5))]})
        g1 = add(calm, {'head': (6, 0, -16), 'spine': (0, 0, -6)})
        return g0, g1
    if act == 'drink':  # what the right hand holds goes to the mouth
        g0 = merge(add(calm, {'head': (-14, 0, 0)}), {'shR': (-48, 18, 0), 'elR': (-128, 0, 0), 'handR': (-40, 0, 0)})
        return g0, add(calm, {'head': (4, 0, 14)})
    if act == 'radio':  # a hand at the ear (soldiers, guards)
        g0 = add(calm, {'head': (4, 0, 8)})
        if free(locked, ctx, 'L') or ctx.off is None:
            g0 = merge(g0, {'ik': [('shL', 'elL', ('head', (0.12, -0.02, 0.05)), (0.5, -0.1, -0.3))]})
        g1 = add(calm, {'head': (-4, 0, -32), 'neck': (0, 0, -8), 'spine': (0, 0, -6)})
        return g0, g1
    if act == 'scan':  # a guard sweeping its weapon round
        g0 = add(calm, {'spine': (0, 0, 16), 'head': (0, 0, 14)})
        g1 = add(calm, {'spine': (0, 0, -16), 'head': (0, 0, -14)})
        if h[0] == 'gun':
            g0 = add(g0, {'gun': (14, 0, 0)})
            g1 = add(g1, {'gun': (14, 0, 0)})
        return g0, g1
    if act == 'play':  # strumming
        g0 = merge(calm, {'ik': [('shR', 'elR', ('gun_item', (-0.12, 0.02, 0.1)), (-0.45, 0.3, -0.3))]})
        g1 = merge(calm, {'ik': [('shR', 'elR', ('gun_item', (-0.12, 0.02, -0.02)), (-0.45, 0.3, -0.3))]})
        return add(g0, {'head': (10, 0, 10)}), add(g1, {'head': (4, 0, -6)})
    if act == 'nervous':  # hostages, captives, patients: head down, glancing round
        g0 = add(calm, {'head': (26, 0, 8), 'neck': (8, 0, 0), 'spine': (8, 0, 0)})
        g1 = add(calm, {'head': (-4, 0, -34), 'neck': (0, 0, -8), 'spine': (4, 0, -4)})
        return g0, g1
    if act == 'hover':  # robots and holograms: a little bob and a turn of the head
        g0 = add(calm, {'@root': (0, 0, 0.03), 'head': (0, 0, 24)})
        g1 = add(calm, {'@root': (0, 0, -0.0), 'head': (0, 0, -24)})
        return g0, g1
    return calm, add(calm, {'head': (0, 0, 20)})


def hands_up(ctx, base):
    p = {'shR': (-90, 0, -90), 'elR': (-80, 0, 0), 'shL': (-90, 0, 90), 'elL': (-80, 0, 0), 'head': (-6, 0, 0)}
    return merge(base, p, {'show': ()})


def cower(ctx, base):
    p = {'hipR': (-75, 0, -6), 'hipL': (-80, 0, 6), 'knR': (125, 0, 0), 'knL': (130, 0, 0), 'anR': (-45, 0, 0), 'anL': (-45, 0, 0),
         'spine': (32, 0, 0), 'neck': (14, 0, 0), 'head': (18, 0, 0),
         'shR': (-150, 10, 0), 'elR': (-115, 0, 0), 'shL': (-150, -10, 0), 'elL': (-115, 0, 0)}
    return merge({k: v for k, v in base.items() if k.startswith(('sh', 'el'))}, p, {'show': ()})


def bound_scared(ctx, hold):
    """Hostages: kneeling with the wrists still tied, then bent right over."""
    kneel = {'hipR': (-75, 0, -6), 'hipL': (-80, 0, 6), 'knR': (125, 0, 0), 'knL': (130, 0, 0), 'anR': (-45, 0, 0), 'anL': (-45, 0, 0)}
    a0 = merge(kneel, {'spine': (14, 0, 0), 'head': (-10, 0, 0)}, hold)
    a1 = merge(kneel, {'spine': (38, 0, 0), 'neck': (14, 0, 0), 'head': (24, 0, 0)}, hold)
    return a0, a1


def pain_pose(ctx, base, hold, locked):
    p = add(merge(base, hold), {'spine': (-12, 0, 6), 'neck': (-6, 0, 0), 'head': (-24, 0, 8), 'knR': (12, 0, 0), 'knL': (16, 0, 0), 'hipL': (-4, 0, 0)})
    if free(locked, ctx, 'R'):
        p = merge(p, {'shR': (-30, 38, 0), 'elR': (-42, 0, 0)})
    if free(locked, ctx, 'L'):
        p = merge(p, {'shL': (-30, -38, 0), 'elL': (-42, 0, 0)})
    h = ctx.hold or (None,)
    if h[0] == 'gun':
        p = add(p, {'gun': (-18, 0, 0)})
    if h[0] == 'hip':
        p = add(p, {'gun': (-14, 0, 0)})
    if h[0] == 'onehand':
        p = add(p, {'shR': (20, 12, 0)})
    return p


def lying(side):
    """Euler angles (degrees) that lay a thing standing on its local Z flat along the body that fell to `side`."""
    from mathutils import Matrix
    cx, cz = Vector((0, 1, 0)), Vector((side, 0, 0))
    cy = cz.cross(cx)
    m = Matrix((cx, cy, cz)).transposed()
    return tuple(math.degrees(a) for a in m.to_euler('XYZ'))


def drop_things(ctx, k, side):
    """What stands on the ground (a staff, a spear, a broom) falls beside the body."""
    h = ctx.hold or (None,)
    s = ctx.b['scale']
    if h[0] == 'pole':
        rest = Vector((-0.3 * s, -0.16 * s, 0.0))
        if k == 0:
            return {'pole': (10, 0, 0)}
        if k == 1:
            return {'pole': (8, side * 38, 0), '@pole': (side * 0.06, -0.05, 0.0)}
        base = Vector((side * -0.12, -0.32, 0.024))
        return {'pole': lying(side), '@pole': tuple(base - rest)}
    if h[0] == 'broom':
        rest = Vector((-0.08 * s, -0.52 * s, 0.0))
        if k == 0:
            return {'broom': (14, 0, 0)}
        if k == 1:
            return {'broom': (16, side * 40, 0)}
        from mathutils import Matrix
        e = Euler([R(a) for a in lying(side)], 'XYZ').to_matrix() @ Euler((R(16), 0, 0), 'XYZ').to_matrix()
        base = Vector((side * -0.15, -0.36, 0.03))
        return {'broom': tuple(math.degrees(a) for a in e.to_euler('XYZ')), '@broom': tuple(base - rest)}
    return {}


# ---- attacks (hostile people)

def fx_charge(ctx, colour_, side='L'):
    """A ball of magic or fire at the casting hand (shown in attack frames)."""
    c = colour(colour_)
    for name, r, st in (('charge', 0.07, 4.0), ('charge_big', 0.13, 6.0)):
        e = empty(name, ctx.j['hand' + side], (0, 0, -0.12))
        ball(e, r, (0, 0, 0), m=glowm(c, st), name=name + '_ball')
        ball(e, r * 0.55, (0, 0, 0), m=glowm(tuple(min(1.0, v * 0.5 + 0.5) for v in c), st * 1.6), name=name + '_core')
        ctx.rig.parts[name] = e


def cast_hand(ctx, locked):
    if free(locked, ctx, 'L') or (ctx.off and ctx.off[0] == 'chest'):
        return 'L'
    if free(locked, ctx, 'R'):
        return 'R'
    return 'L'


def attacks(ctx, base, hold, locked):
    """attack0..2 for the person's fight style."""
    f = FIGHTS[ctx.spec['fight']]['pose']
    h = ctx.hold or (None,)
    show = hold['show']
    calm = merge(base, hold)
    out = {}
    if f == 'gun':
        if h[0] == 'gun':
            aim = {'@gun': (-0.05, -0.13, 0.25), 'gun': (22, 0, -15), 'head': (-8, 0, -6), 'spine': (-4, 0, 0)}
            out['attack0'] = merge(calm, aim)
            out['attack1'] = merge(calm, aim, {'@gun': (-0.05, -0.1, 0.26), 'show': ('flash',)})
        elif h[0] == 'hip':
            aim = {'@gun': (0.0, -0.04, 0.05), 'gun': (5, 0, -8), 'spine': (-5, 4, 0), 'head': (-4, 0, -4),
                   'hipR': (-6, 0, -9), 'hipL': (8, 0, 9), 'knR': (8, 0, 0), 'knL': (10, 0, 0)}
            out['attack0'] = merge(calm, aim)
            out['attack1'] = merge(calm, aim, {'@gun': (0.0, 0.035, 0.0), 'spine': (-9, 4, 0), 'show': ('flash',)})
        elif h[0] == 'shoulder':
            aim = {'head': (8, 0, -10), 'neck': (4, 0, 0), 'spine': (-4, 0, 0), 'hipR': (-14, 0, 0), 'knR': (14, 0, 0), 'hipL': (12, 0, 0)}
            out['attack0'] = merge(calm, aim)
            out['attack1'] = merge(calm, aim, {'@gun': (0.0, 0.05, 0.0), 'spine': (-8, 0, 0), 'show': ('flash',)})
        elif h[0] == 'turret':
            out['attack0'] = add(calm, {'spine': (4, 0, 0)})
            out['attack1'] = merge(add(calm, {'spine': (2, 0, 0)}), {'@gun': (0.0, 0.03, 0.0), 'show': ('flash',)})
    elif f == 'pistol':
        aim = {'shR': (-86, -10, 0), 'elR': (-4, 0, 0), 'handR': (0, 0, 0), 'head': (-4, 0, -8), 'spine': (0, 0, 8)}
        if free(locked, ctx, 'L'):
            aim['ik'] = [('shL', 'elL', ('handR', (0.06, 0.0, -0.03)), (0.4, 0.0, -0.4))]
        out['attack0'] = merge(calm, aim)
        out['attack1'] = merge(calm, aim, {'shR': (-96, -10, 0), 'elR': (-14, 0, 0), 'show': ('flash',)})
    elif f == 'bow':
        draw = {'shL': (-88, 0, 4), 'elL': (0, 0, 0), 'handL': (0, 0, -28), 'head': (0, 0, 14), 'spine': (0, 0, -14),  # the bow canted
                'ik': [('shR', 'elR', ('bow', (0.0, 0.0, 0.55)), (-0.5, 0.4, 0.1))]}
        out['attack0'] = merge(base, draw, {'show': tuple(x for x in show if x != 'string_braced') + ('string_drawn',)})
        release = {k: v for k, v in draw.items() if k != 'ik'}
        out['attack1'] = merge(base, release, {'ik': [('shR', 'elR', ('bow', (-0.08, 0.0, 0.74)), (-0.5, 0.4, 0.2))], 'show': show})
    elif f in ('melee', 'knife'):
        if h[0] == 'twohand':
            out.update(twohand_swing(calm))
        elif h[0] == 'pole':  # a staff or tool swung like a club: thrust like a spear
            out.update(spear_thrust(ctx, calm, base, hold, locked))
        else:
            wind = {'shR': (-150, 28, 0), 'elR': (-70, 0, 0), 'handR': (30, 0, 0), 'spine': (-6, 0, -14), 'head': (-4, 0, 8)}
            hit = {'shR': (-62, 2, 0), 'elR': (-10, 0, 0), 'handR': (40, 0, 0), 'spine': (12, 0, 14), 'head': (4, 0, -6), 'hipR': (-14, 0, 0), 'knR': (14, 0, 0)}
            follow = {'shR': (-22, -18, 0), 'elR': (-20, 0, 0), 'handR': (50, 0, 0), 'spine': (14, 0, 22), 'head': (6, 0, -10)}
            if f == 'knife':
                wind = {'shR': (-20, 30, 0), 'elR': (-100, 0, 0), 'handR': (40, 0, 0), 'spine': (4, 0, -12)}
                hit = {'shR': (-80, -6, 0), 'elR': (-6, 0, 0), 'handR': (85, 0, 0), 'spine': (16, 0, 14), 'hipR': (-20, 0, 0), 'knR': (20, 0, 0)}
            out['attack0'] = add(merge(calm, wind), {})
            out['attack1'] = merge(calm, hit)
            out['attack2'] = merge(calm, follow)
            if ctx.off and ctx.off[0] == 'shield':  # the shield comes forward on the strike
                out['attack1'] = merge(out['attack1'], shield_guard(ctx, strike=True))
    elif f == 'heavy':
        out.update(twohand_swing(calm))
    elif f == 'spear':
        out.update(spear_thrust(ctx, calm, base, hold, locked))
    elif f == 'punch':
        out['attack0'] = merge(calm, {'shR': (25, 14, 0), 'elR': (-115, 0, 0), 'spine': (0, 0, -16), 'shL': (-40, -10, 0), 'elL': (-100, 0, 0)})
        out['attack1'] = merge(calm, {'shR': (-86, -6, 0), 'elR': (-4, 0, 0), 'spine': (8, 0, 20), 'shL': (-20, -10, 0), 'elL': (-100, 0, 0),
                                      'hipR': (-14, 0, 0), 'knR': (14, 0, 0)})
        out['attack2'] = merge(calm, {'shR': (-40, 8, 0), 'elR': (-70, 0, 0), 'spine': (4, 0, 6), 'shL': (-30, -10, 0), 'elL': (-90, 0, 0)})
    elif f in ('cast', 'throw'):
        side = 'R' if f == 'throw' else cast_hand(ctx, locked)
        m = (lambda p: p) if side == 'R' else left
        if f == 'throw':
            wind = {'shR': (-155, 24, 0), 'elR': (-75, 0, 0), 'spine': (-8, 0, -16), 'head': (-4, 0, 6)}
            hit = {'shR': (-80, 4, 0), 'elR': (-8, 0, 0), 'spine': (12, 0, 16), 'hipR': (-14, 0, 0), 'knR': (14, 0, 0)}
            follow = {'shR': (-30, -14, 0), 'elR': (-20, 0, 0), 'spine': (14, 0, 20)}
            no_item = tuple(x for x in show if x != 'itemR')
            out['attack0'] = merge(calm, wind)
            out['attack1'] = merge(calm, hit, {'show': ()})
            out['attack1']['show'] = no_item
            out['attack2'] = merge(calm, follow)
            out['attack2']['show'] = no_item
        else:
            gather = m({'shR': (-70, 30, 0), 'elR': (-80, 0, 0), 'handR': (0, 0, 0)})
            push = m({'shR': (-88, -4, 0), 'elR': (-2, 0, 0), 'handR': (-50, 0, 0)})
            rest = m({'shR': (-50, 10, 0), 'elR': (-40, 0, 0)})
            body0 = {'spine': (-8, 0, 0), 'head': (-10, 0, 0)}
            body1 = {'spine': (10, 0, 0), 'head': (2, 0, 0), 'hipR': (-12, 0, 0), 'knR': (12, 0, 0)}
            other = 'L' if side == 'R' else 'R'
            if free(locked, ctx, other):  # both hands
                gather = merge(gather, (left if other == 'L' else (lambda p: p))({'shR': (-70, 30, 0), 'elR': (-80, 0, 0)}))
            out['attack0'] = merge(calm, body0, gather, {'show': ('charge',)})
            out['attack1'] = merge(calm, body1, push, {'show': ('charge_big',)})
            out['attack2'] = merge(calm, rest)
    return out


def twohand_swing(calm):
    wind = {'@gun': (-0.1, 0.16, 0.44), 'gun': (-52, -45, 0), 'spine': (-8, 0, -10), 'head': (-6, 0, 0)}
    hit = {'@gun': (0.0, -0.02, 0.26), 'gun': (106, -25, 0), 'spine': (20, 0, 6), 'head': (6, 0, 0), 'hipR': (-16, 0, 0), 'knR': (16, 0, 0)}
    follow = {'@gun': (0.04, 0.0, 0.18), 'gun': (60, -15, 0), 'spine': (14, 0, 4)}
    return {'attack0': add(calm, wind), 'attack1': add(calm, hit), 'attack2': add(calm, follow)}


def spear_thrust(ctx, calm, base, hold, locked):
    """The spear leaves the ground: drawn back at the shoulder, then thrust. It points forwards and a
    little across the body and down, so the thrust still reads when the person faces the camera."""
    s = ctx.b['scale']
    rest = Vector((-0.3 * s, -0.16 * s, 0.0))
    g = ctx.hold[1] * s
    out = {}
    for name, grip, pitch, yaw, hand_pole in (('attack0', (-0.24, 0.06, 1.42), 10, 16, (-0.45, 0.4, -0.1)),
                                              ('attack1', (-0.13, -0.48, 1.3), 14, 24, (-0.45, 0.2, -0.3)),
                                              ('attack2', (-0.2, -0.24, 1.3), 8, 20, (-0.45, 0.3, -0.3))):
        G = Vector(grip) * s
        d = Euler((R(90 + pitch), 0, R(yaw)), 'XYZ').to_matrix() @ Vector((0, 0, 1))
        at = G - d * g
        p = merge(base, {k: v for k, v in hold.items() if k != 'ik'}, {'pole': (90 + pitch, 0, yaw), '@pole': tuple(at - rest)})
        ik = [('shR', 'elR', ('pole', (0.0, -0.05, ctx.hold[1])), hand_pole)]
        if free(locked, ctx, 'L'):
            ik.append(('shL', 'elL', ('pole', (0.0, -0.05, ctx.hold[1] - 0.42)), (0.4, 0.2, -0.3)))
        p['ik'] = ik
        lean = {'attack0': {'spine': (-6, 0, -12), 'head': (-4, 0, 8)}, 'attack1': {'spine': (14, 0, 8), 'hipR': (-18, 0, 0), 'knR': (18, 0, 0)},
                'attack2': {'spine': (6, 0, 0)}}[name]
        out[name] = add(p, lean)
    return out


# ---- every frame

def person_frames(ctx):
    spec = ctx.spec
    base = relaxed(ctx)
    hold, locked = hold_pose(ctx)
    frames = {'idle': merge(base, hold)}
    for k in range(4):
        frames[f'walk{k}'] = frames['idle'] if spec['moves'] == 'static' else walk_pose(ctx, k, base, hold)
    if spec['temper'] == 'friendly':
        frames['graze0'], frames['graze1'] = idle_actions(ctx, base, hold, locked)
        if ctx.hold and ctx.hold[0] == 'bound':
            frames['attack0'], frames['attack1'] = bound_scared(ctx, hold)
        else:
            frames['attack0'] = hands_up(ctx, base)
            frames['attack1'] = cower(ctx, base)
    else:
        frames.update(attacks(ctx, base, hold, locked))
    frames['pain'] = pain_pose(ctx, base, hold, locked)
    side = -1 if k_side(spec) else 1
    keep = {'show': hold['show']}
    h = ctx.hold or (None,)
    extra = {'gun': (-30, 0, 0)} if h[0] in ('gun', 'hip') else {}
    for k, p in enumerate(E.death_humanoid(side=side, extra=extra)):
        f = merge(p, keep)
        if hold.get('ik') and (k == 0 or h[0] == 'bound'):
            f = merge(f, {'ik': hold['ik']})
        if h[0] in ('shoulder', 'twohand', 'turret') and k > 0:  # big guns and great weapons fall away
            f = merge(f, {'ik': []})
        f = merge(f, drop_things(ctx, k, side))
        frames[f'death{k}'] = f
    return frames


def k_side(spec):
    return sum(map(ord, spec['id'])) % 2 == 0


# --------------------------------------------------------------------- rendering

FRAMES_ONLY = os.environ.get('SFM_PEOPLE_FRAMES')


def show_only(rig, shown):
    """Hide every optional part not shown, with everything on it (Rig.apply shows the children of shown parts)."""
    for name, ob in rig.parts.items():
        if name not in shown:
            for o in [ob, *ob.children_recursive]:
                o.hide_render = True
    bpy.context.view_layer.update()


def render_person(pid):
    spec = PEOPLE[pid]
    M.clear_scene()
    E.lights()
    rig = E.Rig()
    ctx = build_person(rig, spec)
    fight = FIGHTS.get(spec['fight']) if spec['fight'] else None
    if fight and fight['pose'] == 'cast':
        fx_charge(ctx, spec.get('magic') or 'orange', cast_hand(ctx, hold_pose(ctx)[1]))
    pool = empty('pool')
    pc = {'blood': (0.16, 0.01, 0.01), 'oil': (0.02, 0.02, 0.025), 'ichor': (0.05, 0.17, 0.06)}.get(spec['blood'], (0.16, 0.01, 0.01))
    cyl(pool, 0.36, 0.004, (0, 0, 0.002), m=mat(f'pool_{spec["blood"]}', pc, 0.0, 0.15), seg=24, name='pool_disc', axis='Z')
    pool.scale = (1.2, 0.6, 1)
    frames = person_frames(ctx)
    size = spec['size']
    ortho = size / UNIT  # the canvas covers `size` map units
    rig.apply(frames['idle'])
    show_only(rig, frames['idle'].get('show', ()))
    E.snap(rig)
    pts = [(o.matrix_world @ Vector(c)).z for o in E.meshes(rig) for c in o.bound_box]
    height_bl = max(pts) - min(pts)
    show_only(rig, ())  # the body alone (no staff or spear above the head): the game's height
    pts = [(o.matrix_world @ Vector(c)).z for o in E.meshes(rig) for c in o.bound_box]
    body_bl = max(pts) - min(pts)
    cams = {}
    M.scene.render.resolution_x = E.PX
    M.scene.render.resolution_y = E.PX
    names = []
    for fname, pose in frames.items():
        if FRAMES_ONLY and not any(fname.startswith(w) for w in FRAMES_ONLY.split(',')):
            continue
        turning = fname == 'idle' or fname.startswith('walk') or fname.startswith('graze')
        for k, angle in enumerate(E.ANGLES if turning else (0,)):
            rig.turn.location = (0, 0, 0)
            rig.turn.rotation_euler = Euler((0, 0, R(angle)), 'XYZ')
            rig.label = f'{pid} {fname} r{k}'
            rig.apply(pose)
            show_only(rig, pose.get('show', ()))
            E.snap(rig)
            elev = E.DEATH_ELEV.get(fname, E.ELEV)
            if elev not in cams:
                cams[elev] = E.camera(ortho, elev)
            M.scene.camera = cams[elev]
            if fname.startswith('death'):
                xs = [(o.matrix_world @ Vector(c)).x for o in E.meshes(rig) for c in o.bound_box]
                rig.turn.location.x -= (min(xs) + max(xs)) / 2
                bpy.context.view_layer.update()
            show_pool = 'pool' in pose.get('show', ()) and spec['blood'] != 'none'
            for o in [pool, *pool.children_recursive]:
                o.hide_render = not show_pool
            if show_pool:
                c = rig.joints['spine'].matrix_world.translation
                pool.location = (c.x, c.y, 0)
            name = f'{fname}_r{k}' if turning else fname
            M.render(os.path.join(M.OUT, f'person_{pid}_{name}.png'))
            names.append(name)
    return {'height': round(height_bl * UNIT, 3), 'body': round(body_bl * UNIT, 3), 'size': size, 'frames': names, 'tiles': 1}


def blender_main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    which = args[1] if len(args) > 1 else 'all'
    if which == 'measure':
        # The soldier's standing height, the scale every person shares (REF_HEIGHT).
        M.clear_scene()
        rig = E.Rig()
        E.build_soldier(rig)
        rig.apply(E.soldier_frames()['idle'])
        E.snap(rig)
        pts = [(o.matrix_world @ Vector(c)).z for o in E.meshes(rig) for c in o.bound_box]
        print('SOLDIER HEIGHT', max(pts) - min(pts))
        return
    ids = select(which)
    meta_path = os.path.join(M.OUT, 'people.json')
    failed = []
    for pid in ids:
        try:
            info = render_person(pid)
        except Exception:
            import traceback
            traceback.print_exc()
            print('PERSON FAILED', pid, flush=True)
            failed.append(pid)
            continue
        meta = {}
        if os.path.exists(meta_path):  # read again: another run may have written meanwhile
            with open(meta_path) as f:
                meta = json.load(f)
        meta[pid] = info
        with open(meta_path, 'w') as f:
            json.dump(meta, f, indent=1)
        print('PERSON DONE', pid, flush=True)
    print('PEOPLE DONE', M.OUT, 'failed:', ','.join(failed) or 'none')


# ===================================================================== sheets (plain Python)

GROUND = {'death2': round(1.5 + 7 * math.sin(math.radians(20)), 2), 'death3': round(1.5 + 7 * math.sin(math.radians(38)), 2),
          'death4': round(1.5 + 7 * math.sin(math.radians(38)), 2)}
PLAYER_RADIUS = 0.24

RADIUS = {'heavy': 0.32, 'heavy_woman': 0.31, 'big': 0.34, 'giant': 0.38, 'dwarf': 0.3, 'gnome': 0.22, 'slight': 0.26, 'woman': 0.27,
          'young_woman': 0.26, 'older_woman': 0.27}
VOICE = {'man': ('human', 1.0), 'woman': ('human', 1.4), 'older': ('human', 0.9), 'older_woman': ('human', 1.3), 'young': ('human', 1.1),
         'young_woman': ('human', 1.5), 'heavy': ('human', 0.9), 'heavy_woman': ('human', 1.35), 'slight': ('human', 1.05), 'big': ('human', 0.85),
         'giant': ('human', 0.75), 'dwarf': ('human', 0.85), 'gnome': ('human', 1.6), 'elf': ('human', 1.15), 'robot': ('robot', 1.0)}
FRIENDLY_STATS = (30, 0, 1.6, 0, 12)


def entry_json(spec, info, sheet_file):
    """One creature in the pack file (docs/ASSET_PIPELINE.md, "Creatures")."""
    frames = info['frames']
    body = spec['body']
    hostile = spec['temper'] != 'friendly'
    fight = FIGHTS[spec['fight']] if hostile else None
    radius = RADIUS.get(body, 0.28)
    if spec.get('stats_radius'):
        radius = spec['stats_radius']
    height = round(max(0.5, min(48.0, info.get('body', info['height']) * 8)), 1)
    stride = round(0.42 * BUILDS_SCALE.get(body, 1.0), 2)
    attacks = []
    if fight:
        for a in fight['attacks']:
            a = copy.deepcopy(a)
            reach = a.pop('reach', None)
            if reach is not None:
                a['maxRange'] = round(radius + PLAYER_RADIUS + reach, 2)
            attacks.append({k: a[k] for k in ('kind', 'missile', 'steps', 'minRange', 'maxRange', 'cooldown') if k in a})
    st = spec['stats'] or (fight['stats'] if fight else FRIENDLY_STATS)
    stats = dict(zip(('health', 'damage', 'speed', 'aggression', 'sight'), st))
    if spec['moves'] == 'static':
        stats['speed'] = 0
    d = {
        'radius': radius, 'height': height, 'stride': stride,
        'painChance': spec['pain'] if spec['pain'] is not None else (fight['pain'] if fight else 0.7),
        'keepAway': spec['keep'] if spec['keep'] is not None else (fight['keep'] if fight else 0),
        'blood': spec['blood'], 'attacks': attacks,
    }
    drop = spec['drop'] if spec['drop'] is not None else (fight.get('drop') if fight else None)
    if drop:
        d['drop'] = {'type': drop[0], 'amount': drop[1]}
    voice = spec['voice'] or default_voice(spec)
    return {
        'name': spec['name'],
        'group': spec['group'] or ('humans' if hostile else 'people'),
        'family': spec['family'],
        'tags': list(spec['tags']),
        'packs': list(spec['packs']),
        'sheet': {'file': sheet_file, 'cols': 8, 'tiles': info.get('tiles', 1), 'size': info['size'],
                  'height': round(info['height'] / info['size'], 3), 'frames': frames, 'ground': [GROUND.get(f, 1.5) for f in frames]},
        'def': d,
        'stats': stats,
        'temper': spec['temper'],
        'moves': spec['moves'],
        'voice': {'preset': voice[0], 'pitch': voice[1]},
        'boss': False,
        'notes': spec['notes'],
    }


BUILDS_SCALE = {'woman': 0.95, 'older': 0.97, 'older_woman': 0.92, 'young': 0.98, 'young_woman': 0.94, 'heavy_woman': 0.95, 'slight': 0.97,
                'big': 1.06, 'giant': 1.17, 'dwarf': 0.82, 'gnome': 0.66, 'elf': 1.04}


def default_voice(spec):
    preset, pitch = VOICE.get(spec['body'], ('human', 1.0))
    if spec['head'] in ('robot', 'screen'):
        return ('robot', 1.1 if spec['head'] == 'screen' else 1.0)
    if spec['head'] in ('android', 'cube'):
        return ('android', 1.0)
    if spec['head'] == 'alien':
        return ('alien', 1.0)
    if spec['glow']:
        return ('ghost', 1.0)
    if spec['temper'] != 'friendly' and preset == 'human':
        f = spec['fight']
        if f in ('lmg', 'minigun', 'turret') or spec['body'] in ('heavy', 'big', 'giant'):
            return ('gunner', 1.0)
        if f in ('rifle', 'carbine', 'smg', 'shotgun', 'sniper', 'rocket', 'launcher', 'shield_pistol', 'riot', 'energy') and spec['body'] in ('man', 'slight', 'young'):
            return ('soldier', 1.0)
    return (preset, pitch)


def write_packs(ids, meta, sheets_by_id):
    """Write (or update) src/assets/builtin/creatures/<pack>.json and <pack>/<id>.png for these people."""
    by_pack = {}
    for pid in ids:
        by_pack.setdefault(PEOPLE[pid]['pack'], []).append(pid)
    for pack, pids in by_pack.items():
        path = os.path.join(CREATURES, pack + '.json')
        data = {'pack': pack, 'creatures': {}}
        if os.path.exists(path):
            with open(path, encoding='utf-8') as f:
                data = json.load(f)
        folder = os.path.join(CREATURES, pack)
        os.makedirs(folder, exist_ok=True)
        for pid in pids:
            sheets_by_id[pid].save(os.path.join(folder, pid + '.png'), optimize=True)
            data['creatures'][pid] = entry_json(PEOPLE[pid], meta[pid], pid + '.png')
        # Keep the roster's order; drop people no longer in it or not reviewed (and their sheets).
        order = [p for p in PEOPLE if p in data['creatures'] and PEOPLE[p]['pack'] == pack and p in CHECKED]
        for p in data['creatures']:
            if p not in order and os.path.exists(os.path.join(folder, p + '.png')):
                os.remove(os.path.join(folder, p + '.png'))
        data = {'pack': pack, 'about': PACK_INFO[pack], 'creatures': {p: data['creatures'][p] for p in order}}
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(data, f, indent=1, ensure_ascii=False)
            f.write('\n')
        print('pack', pack, len(order))


def write_claims():
    """docs/catalog/claims/people.json: the catalog entries the reviewed people fulfil, and the blocked ones."""
    out = []
    for c in CLAIMS:
        ids = [i for i in c['ids'] if ':' in i or (i in CHECKED and os.path.exists(pack_png(i)))]
        if not [i for i in ids if ':' not in i] and any(':' not in i for i in c['ids']):
            continue  # its own people are not reviewed yet
        if not ids:
            continue
        refs = [i if ':' in i else 'creature:' + i for i in ids]
        notes = c.get('notes', '')
        checked = sorted({CHECKED[i] for i in ids if i in CHECKED})
        if checked:
            notes = (notes + ' ' if notes else '') + f'Reviewed on sheet ({", ".join(checked)}).'
        item = {'name': c['name'], 'cat': c['cat'], **({'sub': c['sub']} if c.get('sub') else {}), 'kind': c.get('kind', 'creature'), 'covers': refs}
        if notes:
            item['notes'] = notes
        out.append(item)
    for b in BLOCKED:
        out.append({'name': b['name'], 'cat': b['cat'], **({'sub': b['sub']} if b.get('sub') else {}), 'blocked': b['why']})
    path = os.path.join(ROOT, 'docs', 'catalog', 'claims', 'people.json')
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print('claims', len(out), path)


def pack_png(pid):
    return os.path.join(CREATURES, PEOPLE[pid]['pack'], pid + '.png')


def write_licence():
    fams = {}
    for pid, s in PEOPLE.items():
        if pid in CHECKED and os.path.exists(pack_png(pid)):
            fams.setdefault((s['pack'], s['family']), []).append(s['name'])
    lines = ['# People (creature packs people-*)', '',
             'Every person here is built from boxes, cylinders and spheres by tools/art/people.py (on the joint rig of',
             'tools/art/enemies.py) and rendered with Blender. No downloaded models, asset libraries, reference images or AI',
             'tools were used.', '']
    for (pack, fam), names in sorted(fams.items()):
        lines.append(f'- {pack} / {fam}: {", ".join(names)}. Made for Simple FPS Maker by its own scripts (tools/art/people.py). MIT.')
    path = os.path.join(ROOT, 'docs', 'licenses', 'people.md')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')
    print('licence', path)


def sheets_main(which, publish=False):
    import numpy as np
    from PIL import Image, ImageDraw

    COLS = 8
    CANVAS = 64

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
        return np.where(((sat >= 0.55) & (mx >= 0.55)) | (mx >= 0.93), 0, 1)

    def sheet(pid, info):
        """Like figure_sheet in tools/art/sprites.py: one shared palette (here with bright accents kept apart)."""
        names = info['frames']
        cell = CANVAS * info.get('tiles', 1)
        smalls = []
        for name in names:
            src = Image.open(os.path.join(RENDERS, f'person_{pid}_{name}.png')).convert('RGBA')
            smalls.append(harden(src.resize((cell, cell), Image.Resampling.BOX), 100))
        strip = Image.new('RGBA', (cell * len(smalls), cell))
        for k, im in enumerate(smalls):
            strip.paste(im, (k * cell, 0))
        vis = np.array(strip)[:, :, 3] > 0
        which_g = accent_split(strip)
        palettes = []
        for g, n in enumerate((10, 44)):
            px = np.array(strip)[:, :, :3][vis & (which_g == g)]
            palettes.append(Image.fromarray(px.reshape(1, -1, 3).astype(np.uint8), 'RGB').quantize(colors=n, method=Image.Quantize.MEDIANCUT) if len(px) else None)
        rows = math.ceil(len(names) / COLS)
        atlas = Image.new('RGBA', (COLS * cell, rows * cell), (0, 0, 0, 0))
        for k, im in enumerate(smalls):
            a = im.getchannel('A')
            wg = accent_split(im)
            q = np.zeros((cell, cell, 4), np.uint8)
            for g, pal in enumerate(palettes):
                if pal is not None:
                    part = np.array(im.convert('RGB').quantize(palette=pal, dither=Image.Dither.NONE).convert('RGBA'))
                    q[wg == g] = part[wg == g]
            q = Image.fromarray(q)
            q.putalpha(a)
            arr = np.array(q)
            arr[arr[:, :, 3] == 0, :3] = 0
            atlas.paste(outline(Image.fromarray(arr)), ((k % COLS) * cell, (k // COLS) * cell))
        return atlas

    meta_path = os.path.join(RENDERS, 'people.json')
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    ids = [p for p in select(which) if p in meta]
    os.makedirs(OUT_PEOPLE, exist_ok=True)
    review, atlases = [], {}
    for pid in ids:
        spec, info = PEOPLE[pid], meta[pid]
        missing = [n for n in info['frames'] if not os.path.exists(os.path.join(RENDERS, f'person_{pid}_{n}.png'))]
        if missing:
            print('skip (missing frames)', pid, missing[:3])
            continue
        atlas = sheet(pid, info)
        atlases[pid] = atlas
        review.append((pid, spec['name'], atlas, info['frames']))
    # Review: each person's whole sheet at 2x (review/<id>.png), and overview sheets of key
    # frames, seven people to a picture (overview_<which>_<n>.png).
    rdir = os.path.join(OUT_PEOPLE, 'review')
    os.makedirs(rdir, exist_ok=True)
    for pid, name, atlas, names in review:
        S = 2
        out = Image.new('RGBA', (atlas.width * S, atlas.height * S + 16), (96, 98, 106, 255))
        d = ImageDraw.Draw(out)
        d.text((4, 2), f'{pid}  {name}', fill=(255, 255, 255, 255))
        out.alpha_composite(atlas.resize((atlas.width * S, atlas.height * S), Image.Resampling.NEAREST), (0, 16))
        for i, n in enumerate(names):
            d.text(((i % COLS) * 64 * S + 2, 16 + (i // COLS) * 64 * S + 2), n, fill=(230, 230, 120, 255))
        out.save(os.path.join(rdir, f'{pid}.png'))
    KEY = ['idle_r0', 'idle_r1', 'idle_r2', 'idle_r4', 'walk0_r1', 'walk2_r2', 'graze0_r0', 'graze1_r1', 'attack0', 'attack1', 'attack2', 'pain', 'death2', 'death4']
    if review:
        tag = (which or 'all') if (which or 'all').count(',') == 0 else f'set{len(review)}'
        S, per = 2, 7
        for k in range(0, len(review), per):
            chunk = review[k:k + per]
            W = len(KEY) * 64 * S
            out = Image.new('RGBA', (W, len(chunk) * (64 * S + 14)), (96, 98, 106, 255))
            d = ImageDraw.Draw(out)
            for r, (pid, name, atlas, names) in enumerate(chunk):
                y = r * (64 * S + 14)
                d.text((4, y + 1), f'{pid}  {name}', fill=(255, 255, 255, 255))
                for i, n in enumerate(KEY):
                    if n not in names:
                        continue
                    j = names.index(n)
                    cell = atlas.crop(((j % COLS) * 64, (j // COLS) * 64, (j % COLS) * 64 + 64, (j // COLS) * 64 + 64))
                    out.alpha_composite(cell.resize((64 * S, 64 * S), Image.Resampling.NEAREST), (i * 64 * S, y + 14))
            out.save(os.path.join(OUT_PEOPLE, f'overview_{tag}_{k // per}.png'))
        # Line-ups: the front and three-quarter views of many people side by side, to compare
        # silhouettes and colours across the roster (lineup_<which>_<n>.png).
        LINE, per_row, rows = ('idle_r0', 'idle_r1'), 6, 4
        for k in range(0, len(review), per_row * rows):
            chunk = review[k:k + per_row * rows]
            W = per_row * len(LINE) * 64 * S
            out = Image.new('RGBA', (W, rows * (64 * S + 14)), (96, 98, 106, 255))
            d = ImageDraw.Draw(out)
            for i, (pid, name, atlas, names) in enumerate(chunk):
                x0, y = (i % per_row) * len(LINE) * 64 * S, (i // per_row) * (64 * S + 14)
                d.text((x0 + 4, y + 1), name[:30], fill=(255, 255, 255, 255))
                for c, n in enumerate(LINE):
                    j = names.index(n)
                    cell = atlas.crop(((j % COLS) * 64, (j // COLS) * 64, (j % COLS) * 64 + 64, (j // COLS) * 64 + 64))
                    out.alpha_composite(cell.resize((64 * S, 64 * S), Image.Resampling.NEAREST), (x0 + c * 64 * S, y + 14))
            out.save(os.path.join(OUT_PEOPLE, f'lineup_{tag}_{k // (per_row * rows)}.png'))
        print('review sheets in', OUT_PEOPLE)
    if publish:
        full = [p for p in atlases if set(REQUIRED) <= set(meta[p]['frames']) and p in CHECKED]  # only reviewed people ship
        write_packs(full, meta, atlases)
        write_claims()
        write_licence()


REQUIRED = ([f'idle_r{r}' for r in range(5)] + [f'walk{w}_r{r}' for w in range(4) for r in range(5)] + ['attack0', 'attack1', 'pain'] +
            [f'death{d}' for d in range(5)])


if __name__ == '__main__' or IN_BLENDER:
    if IN_BLENDER:
        blender_main()
    elif len(sys.argv) > 1 and sys.argv[1] in ('sheets', 'publish'):
        sheets_main(sys.argv[2] if len(sys.argv) > 2 else 'all', publish=sys.argv[1] == 'publish')
    else:
        print(__doc__)
