"""
The melee weapon library of Simple FPS Maker: knives, swords, axes, hammers, chainsaws and
powered tools, polearms, improvised, historical, fantasy, science-fiction, dual-wielded and
oversized weapons, each with its own way of moving (its animation profile). Everything is
built from simple shapes in code (boxes, cylinders, spheres, extruded outlines) and rendered
with Blender, held by the realistic hands of tools/art/models.py; no downloaded models, asset
libraries, reference images or AI tools. Every design here is this project's own.

Two steps:

  node tools/art/blender-queue.mjs tools/art/melee.py -- <renderDir> [only]
      renders every frame of each weapon's profile (with its body-part map) and its pickup
      into <renderDir> (tools/art/out/melee), and melee.json there with each frame's tip.
  python tools/art/melee.py finish [renderDir] [only]
      turns the renders into the game's pictures: src/assets/builtin/weapons/packs/<pack>/
      (palette PNGs; the player's hands keep their alpha codes 250-254, as in sprites.py),
      the pack files src/assets/builtin/weapons/packs/<pack>.json, the claims
      docs/catalog/claims/melee.json, and review sheets tools/art/out/melee/review-*.png
      (the hands painted magenta through their codes).

[only] is a comma-separated list of weapon ids, profiles, pack names, or id:frame.
SFM_SAMPLES sets the render samples (12 while iterating); SFM_PREVIEW=1 renders at half size
(for trying poses only: finish needs full-size renders).
The profiles (frames and timing) are described in docs/catalog/claims/melee-profiles.md.
See docs/licenses/melee.md.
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

# ===================================================================== the profiles
# How each kind of weapon moves. Every profile but the chainsaw's has: idle; a light attack
# (light1 wind-up, light2 the strike, light3 follow-through); a heavy attack (heavy1 the long
# wind-up, heavy2 its peak, heavy3 the strike, heavy4 the follow-through); recover (back
# towards idle); block (where it fits); inspect1-2 (turning the weapon to look at it).
# Dual weapons have four light frames: light1-2 the right hand, light3-4 the left.
# Chainsaws and powered saws: start1-3 (pull cord, or a switch), idle0-1 (running), rev,
# cut0-1 (pushed in, cutting), stop.

MELEE_FRAMES = ['idle', 'light1', 'light2', 'light3', 'heavy1', 'heavy2', 'heavy3', 'heavy4', 'recover', 'block', 'inspect1', 'inspect2']
PROFILE_FRAMES = {
    'knife': MELEE_FRAMES,
    'sword': MELEE_FRAMES,
    'energy': MELEE_FRAMES,
    'heavy': MELEE_FRAMES,
    'blunt': MELEE_FRAMES,
    'polearm': MELEE_FRAMES,
    'fist': [f for f in MELEE_FRAMES if f != 'block'],
    'dual': ['idle', 'light1', 'light2', 'light3', 'light4', 'heavy1', 'heavy2', 'heavy3', 'heavy4', 'recover', 'block', 'inspect1', 'inspect2'],
    'chainsaw': ['start1', 'start2', 'start3', 'idle0', 'idle1', 'rev', 'cut0', 'cut1', 'stop'],
}
# The timing of each profile (seconds) at its base speed (attacks per second of the light
# attack, BASE_SPEED); a weapon's own speed scales them. 'hit' is the frame where the blow lands.
BASE_SPEED = {'knife': 2.6, 'sword': 1.7, 'energy': 1.7, 'heavy': 0.9, 'blunt': 1.7, 'polearm': 1.2, 'fist': 2.8, 'dual': 2.6, 'chainsaw': 1.0}
TIMING = {
    'knife': dict(light=[['light1', 0.05], ['light2', 0.06], ['light3', 0.08], ['recover', 0.07]],
                  heavy=[['heavy1', 0.14], ['heavy2', 0.1], ['heavy3', 0.06], ['heavy4', 0.1], ['recover', 0.1]]),
    'sword': dict(light=[['light1', 0.08], ['light2', 0.06], ['light3', 0.1], ['recover', 0.1]],
                  heavy=[['heavy1', 0.18], ['heavy2', 0.14], ['heavy3', 0.07], ['heavy4', 0.12], ['recover', 0.16]]),
    'energy': dict(light=[['light1', 0.08], ['light2', 0.06], ['light3', 0.1], ['recover', 0.1]],
                   heavy=[['heavy1', 0.18], ['heavy2', 0.14], ['heavy3', 0.07], ['heavy4', 0.12], ['recover', 0.16]]),
    'heavy': dict(light=[['light1', 0.16], ['light2', 0.08], ['light3', 0.14], ['recover', 0.18]],
                  heavy=[['heavy1', 0.3], ['heavy2', 0.24], ['heavy3', 0.08], ['heavy4', 0.18], ['recover', 0.28]]),
    'blunt': dict(light=[['light1', 0.1], ['light2', 0.07], ['light3', 0.1], ['recover', 0.12]],
                  heavy=[['heavy1', 0.2], ['heavy2', 0.16], ['heavy3', 0.07], ['heavy4', 0.14], ['recover', 0.18]]),
    'polearm': dict(light=[['light1', 0.12], ['light2', 0.07], ['light3', 0.12], ['recover', 0.12]],
                    heavy=[['heavy1', 0.22], ['heavy2', 0.09], ['heavy3', 0.07], ['heavy4', 0.14], ['recover', 0.2]]),
    'fist': dict(light=[['light1', 0.04], ['light2', 0.05], ['light3', 0.07], ['recover', 0.06]],
                 heavy=[['heavy1', 0.14], ['heavy2', 0.1], ['heavy3', 0.06], ['heavy4', 0.1], ['recover', 0.12]]),
    'dual': dict(light=[['light1', 0.06], ['light2', 0.06], ['light3', 0.06], ['light4', 0.06], ['recover', 0.08]],
                 heavy=[['heavy1', 0.16], ['heavy2', 0.12], ['heavy3', 0.07], ['heavy4', 0.12], ['recover', 0.14]]),
}
HITS = {'light': 'light2', 'heavy': 'heavy3'}
DUAL_HITS = {'light': ['light2', 'light4'], 'heavy': 'heavy3'}  # a dual light attack strikes with each hand

# ===================================================================== the weapons
# Plain data (both steps use it). One entry per distinct weapon; the claims (CLAIMS, at the
# end) say which names of the owner's list each one covers.

PACKS = {
    'melee-knives': 'Knives and daggers',
    'melee-swords': 'Swords',
    'melee-axes': 'Axes',
    'melee-blunt': 'Hammers and blunt weapons',
    'melee-powered': 'Chainsaws and powered weapons',
    'melee-polearms': 'Spears and polearms',
    'melee-improvised': 'Improvised weapons',
    'melee-historical': 'Historical and cultural weapons',
    'melee-fantasy': 'Fantasy and mythical weapons',
    'melee-scifi': 'Science-fiction melee weapons',
    'melee-dual': 'Dual-wielded weapons',
    'melee-oversized': 'Oversized weapons',
}
MELEE = {}


def W(wid, name, profile, pack, w, packs, tags, stats, sound, **kw):
    """One weapon. stats: (light damage, heavy damage, light attacks per second, reach in map
    units); chainsaws: (damage per second, 0, 0, reach). sound: (preset, pitch)."""
    d, hd, sp, reach = stats
    base = kw.pop('base', 'knife' if profile in ('knife', 'fist') or (profile == 'dual' and kw.get('dualbase') == 'knife') else 'axe')
    if profile == 'chainsaw':
        st = dict(dps=d, reach=reach, damage=round(d / 10), speed=10, shotsPerSecond=10, range=reach, magazine=0, reload=0)
    else:
        st = dict(damage=d, heavyDamage=hd, speed=sp, reach=reach, shotsPerSecond=sp, range=reach, magazine=0, reload=0)
    MELEE[wid] = dict(_id=wid, name=name, profile=profile, pack=pack, group=PACKS[pack], w=w, packs=packs, tags=tags, base=base, stats=st,
                      sound=sound, **kw)


KN, SW, AX, BL, PW, PO, IM, HI, FA, SF, DU, OV = ('melee-knives', 'melee-swords', 'melee-axes', 'melee-blunt', 'melee-powered', 'melee-polearms',
                                                  'melee-improvised', 'melee-historical', 'melee-fantasy', 'melee-scifi', 'melee-dual', 'melee-oversized')

# Tools started with a switch: no cord to pull, so the left hand stays on the tool and the start
# frames raise it into the idle pose (the pull-start poses would swing the left arm across the view).
SWITCH_START = {
    'start1': ((0.12, 0.32, -0.26), (-1, 0, 0.1), (0, 0.99, 0.1), (0.34, 0.0, -0.52), (-0.15, 0.15, -0.47)),
    'start2': ((0.12, 0.32, -0.24), (-1, 0, 0.1), (0, 0.98, 0.18), (0.34, 0.0, -0.51), (-0.15, 0.15, -0.46)),
    'start3': ((0.122, 0.322, -0.215), (-0.99, 0.02, 0.12), (0.02, 0.96, 0.28), (0.34, 0.0, -0.5), (-0.15, 0.15, -0.45)),
}

# Gauntlets (built along the forearm) are punched palm-down with the forearm running forward from
# the bottom right, the fist well away from the eye, so the gauntlet reads and does not fill the view.
GAUNTLET = {
    'idle': ((0.12, 0.4, -0.16), (-0.95, 0.05, 0.3), (-0.1, 0.94, 0.3), (0.21, 0.12, -0.31)),
    'light1': ((0.16, 0.32, -0.17), (-0.95, 0.05, 0.3), (-0.05, 0.94, 0.3), (0.25, 0.04, -0.31)),
    'light2': ((0.04, 0.55, -0.08), (-0.95, 0.0, 0.3), (-0.1, 0.99, 0.05), (0.12, 0.27, -0.17)),
    'light3': ((0.08, 0.47, -0.12), (-0.95, 0.0, 0.3), (-0.1, 0.97, 0.2), (0.16, 0.19, -0.25)),
    'heavy1': ((0.22, 0.3, -0.12), (-0.8, 0.0, 0.6), (-0.05, 0.95, 0.3), (0.3, 0.02, -0.26)),
    'heavy2': ((0.2, 0.3, -0.08), (-0.85, 0.2, 0.5), (-0.2, 0.85, 0.5), (0.3, 0.05, -0.22)),
    'heavy3': ((0.0, 0.58, -0.03), (-0.95, 0.0, 0.3), (-0.15, 0.98, 0.1), (0.1, 0.3, -0.15)),
    'heavy4': ((-0.04, 0.54, -0.07), (-0.95, 0.0, 0.3), (-0.25, 0.96, 0.05), (0.07, 0.27, -0.19)),
    'recover': ((0.1, 0.43, -0.15), (-0.95, 0.05, 0.3), (-0.1, 0.95, 0.28), (0.19, 0.15, -0.29)),
    'inspect1': ((0.06, 0.36, -0.1), (-1, 0, 0), (0, 0.3, 0.95), (0.11, 0.27, -0.39)),
    'inspect2': ((0.1, 0.36, -0.1), (-0.76, -0.57, 0.18), (0, 0.3, 0.95), (0.15, 0.27, -0.39)),
}
# ---- knives and daggers
W('survival_knife', 'Survival knife', 'knife', KN, 0.3, ['survival', 'military'], ['knife', 'saw back', 'compass', 'hollow handle'], (22, 46, 2.6, 1.2),
  ('knife', 0.95))
W('bowie_knife', 'Bowie knife', 'knife', KN, 0.3, ['survival', 'boomer', 'urban'], ['knife', 'clip point', 'brass guard', 'big'],
  (26, 52, 2.3, 1.25), ('knife', 0.85))
W('kukri', 'Kukri', 'knife', KN, 0.32, ['military', 'survival'], ['knife', 'kukri', 'forward curve', 'chopper'], (28, 54, 2.2, 1.25), ('knife', 0.8))
W('karambit', 'Karambit', 'knife', KN, 0.22, ['urban', 'military'], ['knife', 'claw', 'hooked', 'finger ring'], (18, 40, 3.0, 1.05), ('swing-knife', 1.2))
W('butterfly_knife', 'Butterfly knife', 'knife', KN, 0.24, ['urban', 'boomer'], ['knife', 'folding', 'balisong', 'flip'], (18, 38, 3.0, 1.1),
  ('swing-knife', 1.15))
W('switchblade', 'Switchblade', 'knife', KN, 0.22, ['urban', 'horror', 'boomer'], ['knife', 'folding', 'spring', 'horn'], (18, 38, 3.0, 1.1),
  ('knife', 1.15))
W('stiletto', 'Stiletto', 'knife', KN, 0.28, ['historical', 'urban'], ['dagger', 'thin', 'thrusting', 'needle'], (20, 50, 2.9, 1.2), ('knife', 1.1))
W('boot_knife', 'Boot knife', 'knife', KN, 0.22, ['military', 'urban'], ['knife', 'small', 'double edge', 'hidden'], (16, 36, 3.1, 1.05), ('swing-knife', 1.2))
W('tanto', 'Tanto', 'knife', KN, 0.3, ['japanese', 'historical'], ['knife', 'japanese', 'short blade', 'wrapped'], (22, 46, 2.6, 1.2), ('knife', 1.0))
W('cleaver', 'Cleaver', 'blunt', KN, 0.3, ['horror', 'urban', 'kitchen'], ['cleaver', 'kitchen', 'butcher', 'chopper'], (30, 58, 2.0, 1.15),
  ('axe', 1.2))
W('bayonet', 'Military bayonet', 'knife', KN, 0.3, ['military', 'ww2'], ['knife', 'bayonet', 'muzzle ring', 'army'], (22, 46, 2.5, 1.2), ('knife', 0.95))
W('trench_knife', 'Trench knife', 'knife', KN, 0.28, ['military', 'ww2', 'horror'], ['knife', 'knuckle guard', 'studs', 'trench'], (24, 48, 2.6, 1.15),
  ('knife', 0.9))
W('throwing_knife', 'Throwing knife', 'knife', KN, 0.22, ['military', 'fantasy'], ['knife', 'thin', 'balanced', 'cord wrap'], (16, 36, 3.2, 1.1),
  ('swing-knife', 1.25))
W('serrated_knife', 'Serrated knife', 'knife', KN, 0.3, ['military', 'survival', 'horror'], ['knife', 'serrated', 'saw edge'], (24, 46, 2.6, 1.2),
  ('knife', 0.95))
W('kitchen_knife', 'Kitchen knife', 'knife', IM, 0.28, ['horror', 'urban', 'kitchen'], ['knife', 'kitchen', 'chef', 'improvised'], (18, 40, 2.8, 1.2),
  ('knife', 1.1))
W('seax', 'Viking seax', 'knife', HI, 0.34, ['viking', 'historical'], ['knife', 'seax', 'broken back', 'inlay'], (26, 50, 2.4, 1.3), ('knife', 0.9))
W('kris', 'Indonesian kris', 'knife', HI, 0.32, ['historical', 'asian'], ['dagger', 'kris', 'wavy', 'asymmetric guard'], (24, 48, 2.5, 1.25),
  ('knife', 0.95))
W('magic_dagger', 'Magic dagger', 'knife', FA, 0.28, ['fantasy'], ['dagger', 'magic', 'runes', 'violet', 'gem'], (26, 52, 2.6, 1.2),
  ('energy-blade', 1.2), glow='violet')
W('glass_shard', 'Glass shard', 'knife', IM, 0.18, ['horror', 'urban'], ['glass', 'shard', 'rag', 'improvised'], (14, 30, 3.0, 1.0), ('swing-knife', 1.3))
W('broken_bottle', 'Broken bottle', 'knife', IM, 0.2, ['urban', 'horror', 'boomer'], ['bottle', 'glass', 'jagged', 'improvised'], (14, 30, 2.8, 1.0),
  ('swing-knife', 1.3))
W('screwdriver', 'Screwdriver', 'knife', IM, 0.2, ['urban', 'horror'], ['tool', 'screwdriver', 'stab', 'improvised'], (14, 34, 3.0, 1.1),
  ('knife', 1.2))
# ---- swords
W('claymore', 'Claymore', 'heavy', SW, 0.6, ['scottish', 'historical', 'fantasy'], ['sword', 'two-handed', 'quatrefoil', 'long'], (60, 125, 0.95, 1.85),
  ('swing-heavy', 0.95), two=-0.11)
W('wakizashi', 'Wakizashi', 'sword', SW, 0.42, ['japanese', 'historical'], ['sword', 'japanese', 'short', 'curved'], (34, 68, 1.9, 1.4), ('sword', 1.1))
W('nodachi', 'Nodachi', 'heavy', SW, 0.6, ['japanese', 'historical'], ['sword', 'japanese', 'very long', 'two-handed'], (62, 130, 0.9, 1.95),
  ('swing-heavy', 1.0), two=-0.13)
W('rapier', 'Rapier', 'sword', SW, 0.55, ['historical', 'pirate'], ['sword', 'thrusting', 'swept hilt', 'thin'], (32, 66, 1.95, 1.65), ('swing-sword', 1.2))
W('scimitar', 'Scimitar', 'sword', SW, 0.5, ['fantasy', 'ancient'], ['sword', 'curved', 'flared', 'one-handed'], (40, 80, 1.7, 1.5), ('sword', 1.0))
W('cutlass', 'Cutlass', 'sword', SW, 0.5, ['pirate', 'historical'], ['sword', 'curved', 'shell guard', 'sailor'], (38, 74, 1.75, 1.45), ('sword', 1.0))
W('falchion', 'Falchion', 'sword', SW, 0.5, ['medieval', 'fantasy'], ['sword', 'cleaver-like', 'wide tip', 'one-handed'], (42, 82, 1.6, 1.45),
  ('sword', 0.9))
W('gladius', 'Gladius', 'sword', SW, 0.42, ['roman', 'historical'], ['sword', 'short', 'roman', 'stabbing'], (36, 70, 1.9, 1.35), ('sword', 1.05))
W('jian', 'Jian', 'sword', SW, 0.5, ['chinese', 'historical'], ['sword', 'straight', 'double edge', 'tassel'], (34, 68, 1.9, 1.5), ('swing-sword', 1.1))
W('dao', 'Dao', 'sword', SW, 0.5, ['chinese', 'historical'], ['sword', 'sabre', 'single edge', 'disc guard'], (40, 78, 1.7, 1.45), ('sword', 0.95))
W('kukri_sword', 'Kukri sword', 'sword', SW, 0.52, ['military', 'fantasy'], ['sword', 'kukri', 'forward curve', 'chopper'], (44, 84, 1.55, 1.45),
  ('sword', 0.85))
W('fantasy_sword', 'Fantasy sword', 'sword', SW, 0.52, ['fantasy'], ['sword', 'winged guard', 'gem', 'flared blade'], (42, 84, 1.7, 1.55), ('sword', 1.0))
W('energy_sword', 'Energy sword', 'energy', SW, 0.42, ['scifi'], ['sword', 'energy', 'hard light', 'spine', 'cyan'], (50, 105, 1.75, 1.6),
  ('energy-blade', 1.0), glow='cyan')
W('plasma_blade', 'Plasma blade', 'energy', SW, 0.42, ['scifi'], ['sword', 'plasma', 'forked emitter', 'orange'], (54, 110, 1.6, 1.5),
  ('plasma', 0.9), glow='orange')
# ---- axes
W('war_axe', 'War axe', 'blunt', AX, 0.4, ['medieval', 'fantasy'], ['axe', 'one-handed', 'back spike', 'war'], (38, 76, 1.6, 1.35), ('axe', 0.95))
W('bearded_axe', 'Bearded axe', 'blunt', AX, 0.42, ['viking', 'medieval'], ['axe', 'bearded', 'one-handed', 'hook'], (36, 74, 1.6, 1.4), ('axe', 1.0))
W('dane_axe', 'Viking axe', 'heavy', AX, 0.55, ['viking', 'historical'], ['axe', 'dane axe', 'two-handed', 'long haft'], (58, 125, 0.95, 1.85),
  ('swing-heavy', 0.95), two=-0.24, slide=0.35)
W('throwing_axe', 'Throwing axe', 'blunt', AX, 0.32, ['viking', 'frontier'], ['axe', 'francisca', 'small', 'throwing'], (30, 62, 1.9, 1.25), ('axe', 1.15))
W('woodcutter_axe', "Woodcutter's axe", 'heavy', AX, 0.5, ['survival', 'horror', 'rural'], ['axe', 'felling', 'red head', 'two-handed'], (52, 110, 1.0, 1.7),
  ('axe', 0.85), two=-0.24, slide=0.25)
W('great_axe', 'Great axe', 'heavy', AX, 0.5, ['fantasy', 'ancient'], ['axe', 'crescent', 'huge', 'two-handed'], (72, 155, 0.75, 1.9),
  ('swing-heavy', 0.85), two=-0.22, slide=0.3)
W('executioner_axe', "Executioner's axe", 'heavy', AX, 0.55, ['medieval', 'horror'], ['axe', 'broad', 'executioner', 'two-handed'], (68, 145, 0.8, 1.85),
  ('swing-heavy', 0.8), two=-0.26, slide=0.3)
W('fantasy_battle_axe', 'Fantasy battle axe', 'heavy', AX, 0.55, ['fantasy'], ['axe', 'double bit', 'gold', 'gem', 'two-handed'], (70, 150, 0.8, 1.85),
  ('swing-heavy', 0.9), two=-0.22, glow='orange', slide=0.3)
# ---- hammers and blunt
W('spiked_club', 'Spiked club', 'blunt', BL, 0.42, ['fantasy', 'horror', 'prehistoric'], ['club', 'spikes', 'wood', 'iron'], (34, 70, 1.55, 1.4),
  ('blunt', 0.85))
W('maul', 'Maul', 'heavy', BL, 0.5, ['rural', 'horror', 'medieval'], ['hammer', 'splitting maul', 'two-handed', 'iron'], (64, 135, 0.8, 1.7),
  ('swing-heavy', 0.8), two=-0.26, slide=0.25)
W('great_hammer', 'Great hammer', 'heavy', BL, 0.55, ['fantasy', 'medieval'], ['hammer', 'studded', 'huge', 'two-handed'], (74, 160, 0.72, 1.8),
  ('swing-heavy', 0.75), two=-0.24, slide=0.3)
W('metal_bat', 'Metal baseball bat', 'blunt', BL, 0.5, ['urban', 'boomer', 'horror'], ['bat', 'aluminium', 'sports', 'blue'], (32, 66, 1.65, 1.5),
  ('blunt', 1.15))
W('tire_iron', 'Tire iron', 'blunt', BL, 0.36, ['urban', 'horror'], ['tool', 'lug wrench', 'iron', 'improvised'], (26, 56, 1.85, 1.3), ('blunt', 1.2))
W('lead_pipe', 'Lead pipe', 'blunt', BL, 0.4, ['urban', 'horror', 'boomer'], ['pipe', 'lead', 'heavy', 'improvised'], (30, 62, 1.6, 1.4), ('blunt', 0.95))
W('brass_knuckles', 'Brass knuckles', 'fist', BL, 0.18, ['urban', 'boomer', 'horror'], ['knuckles', 'brass', 'fist', 'punch'], (18, 38, 3.0, 0.95),
  ('fist', 1.0))
W('tonfa', 'Tonfa', 'blunt', BL, 0.42, ['police', 'martial arts'], ['baton', 'side handle', 'polymer'], (26, 54, 2.0, 1.3), ('blunt', 1.2))
W('blackjack', 'Blackjack', 'blunt', BL, 0.22, ['urban', 'noir'], ['cosh', 'leather', 'short', 'sap'], (22, 48, 2.3, 1.05), ('blunt', 1.3))
W('flail', 'Flail', 'blunt', BL, 0.45, ['medieval', 'fantasy'], ['flail', 'chain', 'spiked ball'], (38, 82, 1.35, 1.5), ('blunt', 0.85))
W('frying_pan', 'Frying pan', 'blunt', IM, 0.4, ['urban', 'comedy', 'kitchen'], ['pan', 'cast iron', 'kitchen', 'improvised'], (26, 56, 1.7, 1.25),
  ('blunt', 1.4))
# ---- chainsaws and powered
W('chainsaw', 'Chainsaw', 'chainsaw', PW, 0.5, ['horror', 'survival', 'urban'], ['chainsaw', 'engine', 'pull cord', 'orange'], (110, 0, 0, 1.4),
  ('chainsaw', 1.0), start='pull')
W('industrial_chainsaw', 'Heavy industrial chainsaw', 'chainsaw', PW, 0.6, ['horror', 'industrial'], ['chainsaw', 'huge', 'yellow', 'long bar'],
  (150, 0, 0, 1.7), ('chainsaw', 0.8), start='pull', front=(-0.09, 0.2135, 0.055))
W('compact_chainsaw', 'Compact chainsaw', 'chainsaw', PW, 0.38, ['survival', 'urban'], ['chainsaw', 'battery', 'small', 'teal'], (75, 0, 0, 1.05),
  ('electric-saw', 1.1), start='switch', front=(-0.063, 0.149, 0.038))
W('military_chainsaw', 'Military-style chainsaw', 'chainsaw', PW, 0.55, ['military', 'horror'], ['chainsaw', 'armoured', 'olive', 'spike'],
  (125, 0, 0, 1.5), ('chainsaw', 0.9), start='pull', front=(-0.078, 0.184, 0.047))
W('twin_chainsaw', 'Double-bladed chainsaw', 'chainsaw', PW, 0.55, ['horror'], ['chainsaw', 'two bars', 'red'], (140, 0, 0, 1.45), ('chainsaw', 0.85),
  start='pull', front=(-0.08, 0.189, 0.049))
W('chain_toothed_sword', 'Chain-toothed sword', 'chainsaw', PW, 0.55, ['scifi', 'fantasy', 'horror'], ['sword', 'chain', 'motor', 'red'],
  (120, 0, 0, 1.55), ('chainsaw', 1.1), start='switch', keys=SWITCH_START, hold2=dict(at=(-0.06, 0.18, -0.08), up=(0, 0, 1), back=(-1, -0.15, 0)))
W('electric_saw', 'Electric saw', 'chainsaw', PW, 0.42, ['urban', 'horror', 'industrial'], ['saw', 'reciprocating', 'battery', 'blue'], (80, 0, 0, 1.2),
  ('electric-saw', 1.0), start='switch', keys=SWITCH_START, hold2=dict(at=(0, 0.355, 0.0), up=(0, 1, 0), back=(-0.6, 0, 1)), elbow2=(0.02, 0.18, -0.5))
W('circular_saw', 'Circular saw weapon', 'chainsaw', PW, 0.45, ['industrial', 'horror'], ['saw', 'circular', 'disc', 'yellow'], (95, 0, 0, 1.1),
  ('electric-saw', 0.9), start='switch', keys=SWITCH_START, hold2=dict(at=(-0.03, 0.2, -0.04), up=(0, 0, 1), back=(-1, 0.2, 0)), lift=(0, 0.02, 0.06))
W('angle_grinder', 'Powered cutting blade', 'chainsaw', PW, 0.4, ['industrial', 'urban'], ['grinder', 'cutting disc', 'sparks', 'green'], (85, 0, 0, 1.05),
  ('electric-saw', 1.2), start='switch', keys=SWITCH_START, hold2=dict(at=(-0.115, 0.2, 0.0), up=(1, 0, 0), back=(0, -0.3, 1)))
W('rotary_cutter', 'Industrial rotary cutter', 'chainsaw', PW, 0.55, ['industrial'], ['cut-off saw', 'disc', 'engine', 'red'], (130, 0, 0, 1.4),
  ('chainsaw', 0.9), start='pull', front=(-0.078, 0.184, 0.047))
W('plasma_cutter', 'Plasma cutter', 'chainsaw', PW, 0.4, ['scifi', 'industrial'], ['torch', 'plasma', 'arc', 'hose'], (105, 0, 0, 1.15), ('plasma', 1.0),
  start='switch', keys=SWITCH_START, hold2=dict(at=(0, 0.23, 0.04), up=(0, 1, 0), back=(-0.6, 0, -1)))
W('energy_chainsaw', 'Energy chainsaw', 'chainsaw', PW, 0.5, ['scifi'], ['chainsaw', 'energy', 'glowing chain', 'white'], (135, 0, 0, 1.5),
  ('chainsaw', 1.25), start='switch', keys=SWITCH_START)
W('shock_baton', 'Shock baton', 'blunt', PW, 0.36, ['scifi', 'police'], ['baton', 'electric', 'stun', 'cyan'], (26, 58, 2.0, 1.3), ('shock-baton', 1.0),
  glow='cyan')
W('powered_hammer', 'Powered hammer', 'heavy', PW, 0.5, ['scifi', 'industrial'], ['hammer', 'piston', 'powered', 'two-handed'], (70, 150, 0.8, 1.7),
  ('power-hammer', 1.0), two=-0.24, glow='orange', slide=0.25)
W('mechanical_claw', 'Mechanical claw', 'fist', PW, 0.32, ['scifi', 'horror'], ['claw', 'gauntlet', 'talons', 'hydraulic'], (28, 60, 2.2, 1.15),
  ('claw', 1.0), keys=GAUNTLET)
# ---- polearms
W('short_spear', 'Short spear', 'polearm', PO, 0.5, ['ancient', 'tribal'], ['spear', 'short', 'leaf blade'], (36, 72, 1.4, 1.9), ('spear', 1.1), two=-0.35, slide=0.3, head=(0.6, 1.5))
W('boar_spear', 'Hunting spear', 'polearm', PO, 0.55, ['medieval', 'hunting'], ['spear', 'lugs', 'wide head', 'hunting'], (42, 86, 1.25, 2.1),
  ('spear', 1.0), two=-0.4, slide=0.35, head=(0.84, 1.4))
W('war_spear', 'War spear', 'polearm', PO, 0.55, ['ancient', 'fantasy'], ['spear', 'long head', 'tassel', 'butt spike'], (46, 92, 1.2, 2.3),
  ('spear', 0.95), two=-0.4, slide=0.35, head=(1.08, 1.4))
W('pike', 'Pike', 'polearm', PO, 0.6, ['medieval', 'historical'], ['spear', 'very long', 'langets'], (44, 90, 1.0, 2.7), ('spear', 0.9), two=-0.4, slide=0.35, head=(1.94, 2.4))
W('lance', 'Lance', 'polearm', PO, 0.6, ['medieval', 'knight'], ['lance', 'tilting', 'vamplate', 'striped'], (48, 100, 0.9, 2.6), ('spear', 0.8))
W('glaive', 'Glaive', 'polearm', PO, 0.5, ['fantasy', 'ancient'], ['polearm', 'blade', 'single edge', 'two-handed'], (50, 100, 1.1, 2.2),
  ('swing-polearm', 0.9), two=-0.4, slide=0.35, head=(1.1, 1.5))
W('bardiche', 'Bardiche', 'polearm', PO, 0.55, ['medieval', 'russian'], ['polearm', 'axe blade', 'long', 'two-handed'], (54, 108, 1.0, 2.2),
  ('swing-polearm', 0.85), two=-0.4, slide=0.35)
W('naginata', 'Naginata', 'polearm', PO, 0.55, ['japanese', 'historical'], ['polearm', 'curved blade', 'japanese'], (48, 96, 1.2, 2.3),
  ('swing-polearm', 1.0), two=-0.4, slide=0.35, head=(0.995, 1.4))
W('poleaxe', 'Poleaxe', 'polearm', PO, 0.55, ['medieval', 'knight'], ['polearm', 'axe', 'hammer beak', 'spike'], (52, 106, 1.05, 2.2),
  ('swing-polearm', 0.9), two=-0.4, slide=0.35, head=(0.95, 1.4))
W('fantasy_polearm', 'Fantasy polearm', 'polearm', PO, 0.55, ['fantasy'], ['polearm', 'crescent', 'gem', 'violet'], (55, 110, 1.05, 2.3),
  ('swing-polearm', 1.05), two=-0.4, slide=0.35, glow='violet')
W('pitchfork', 'Pitchfork', 'polearm', IM, 0.5, ['rural', 'horror'], ['fork', 'farm', 'tines', 'improvised'], (34, 70, 1.3, 2.1), ('spear', 1.1), two=-0.4, slide=0.35, head=(0.915, 1.3))
W('wizard_staff', "Wizard's staff", 'polearm', FA, 0.5, ['fantasy'], ['staff', 'magic', 'stone', 'blue'], (32, 70, 1.35, 1.9), ('energy-blade', 1.0), two=-0.4, slide=0.35,
  glow='blue')
W('shock_staff', 'Electric staff', 'polearm', SF, 0.5, ['scifi'], ['staff', 'electric', 'prongs', 'cyan'], (36, 76, 1.4, 2.0), ('shock-baton', 0.9),
  two=-0.4, slide=0.35, glow='cyan')
W('tepoztopilli', 'Aztec tepoztopilli', 'polearm', HI, 0.55, ['aztec', 'historical'], ['spear', 'obsidian', 'wooden head', 'aztec'], (46, 92, 1.15, 2.1),
  ('spear', 0.9), two=-0.4, slide=0.35, head=(0.84, 1.3))
W('throwing_spear', 'African throwing spear', 'polearm', HI, 0.55, ['african', 'historical', 'tribal'], ['spear', 'throwing', 'iron head', 'light'],
  (38, 78, 1.35, 2.0), ('spear', 1.05), two=-0.35, slide=0.3, head=(0.84, 1.4))
# ---- improvised
W('wooden_plank', 'Wooden plank', 'blunt', IM, 0.5, ['urban', 'horror', 'survival'], ['plank', 'nails', 'wood', 'improvised'], (26, 54, 1.6, 1.45),
  ('blunt', 0.95))
W('fire_extinguisher', 'Fire extinguisher', 'heavy', IM, 0.45, ['urban', 'office', 'horror'], ['extinguisher', 'red', 'heavy', 'improvised'],
  (44, 92, 1.05, 1.2), ('blunt', 0.7), two=-0.12)
W('pickaxe', 'Pickaxe', 'heavy', IM, 0.5, ['mining', 'survival', 'horror'], ['pick', 'mining', 'two-handed', 'tool'], (52, 112, 0.95, 1.6), ('axe', 0.8),
  two=-0.22, slide=0.2)
W('chair', 'Chair', 'heavy', IM, 0.6, ['urban', 'comedy', 'office'], ['chair', 'folding', 'metal', 'improvised'], (40, 84, 1.0, 1.6), ('blunt', 0.75),
  two=-0.12, scale=0.85)
W('road_sign', 'Road sign', 'heavy', IM, 0.6, ['urban', 'horror'], ['sign', 'post', 'octagon', 'improvised'], (46, 98, 0.85, 1.9), ('blunt', 0.7),
  two=-0.22, slide=0.35)
W('rebar', 'Rebar', 'blunt', IM, 0.45, ['urban', 'industrial', 'horror'], ['rebar', 'rusty', 'concrete', 'improvised'], (28, 58, 1.7, 1.45),
  ('blunt', 1.1))
W('garden_hoe', 'Garden hoe', 'heavy', IM, 0.5, ['rural', 'horror'], ['hoe', 'farm', 'tool', 'improvised'], (36, 76, 1.1, 1.9), ('axe', 1.0), two=-0.26, slide=0.4)
# ---- historical and cultural
W('spatha', 'Roman spatha', 'sword', HI, 0.55, ['roman', 'historical'], ['sword', 'roman', 'long', 'cavalry'], (40, 78, 1.65, 1.55), ('sword', 0.95))
W('kopis', 'Greek kopis', 'sword', HI, 0.45, ['greek', 'historical'], ['sword', 'forward curve', 'bronze', 'chopper'], (42, 82, 1.6, 1.4),
  ('sword', 0.9))
W('viking_sword', 'Viking sword', 'sword', HI, 0.55, ['viking', 'historical'], ['sword', 'lobed pommel', 'fuller', 'pattern steel'], (40, 80, 1.65, 1.5),
  ('sword', 0.95))
W('khopesh', 'Egyptian khopesh', 'sword', HI, 0.45, ['egyptian', 'historical'], ['sword', 'sickle', 'bronze', 'hook'], (40, 80, 1.6, 1.35),
  ('sword', 0.9))
W('shamshir', 'Persian shamshir', 'sword', HI, 0.55, ['persian', 'historical'], ['sword', 'deep curve', 'slender', 'sabre'], (38, 76, 1.8, 1.5),
  ('swing-sword', 1.05))
W('kanabo', 'Japanese kanabo', 'heavy', HI, 0.55, ['japanese', 'historical', 'fantasy'], ['club', 'iron studs', 'octagonal', 'two-handed'],
  (66, 140, 0.8, 1.75), ('swing-heavy', 0.8), two=-0.12)
W('hwando', 'Korean hwando', 'sword', HI, 0.5, ['korean', 'historical'], ['sword', 'korean', 'curved', 'red wrap'], (38, 76, 1.75, 1.5), ('sword', 1.0))
W('talwar', 'Indian talwar', 'sword', HI, 0.52, ['indian', 'historical'], ['sword', 'disc pommel', 'curved', 'knuckle bow'], (40, 78, 1.7, 1.5),
  ('sword', 0.95))
W('pata', 'Indian pata', 'fist', HI, 0.55, ['indian', 'historical'], ['gauntlet sword', 'pata', 'thrusting'], (40, 82, 1.7, 1.6), ('sword', 0.9),
  keys=GAUNTLET)
W('kampilan', 'Filipino kampilan', 'heavy', HI, 0.6, ['filipino', 'historical'], ['sword', 'long', 'forked pommel', 'two-handed'], (56, 118, 0.95, 1.8),
  ('swing-heavy', 1.0), two=-0.12)
W('macuahuitl', 'Macuahuitl', 'blunt', HI, 0.5, ['aztec', 'historical'], ['club', 'obsidian', 'wooden', 'aztec'], (40, 82, 1.45, 1.45), ('blunt', 0.9))
# ---- fantasy
W('enchanted_sword', 'Enchanted sword', 'sword', FA, 0.52, ['fantasy'], ['sword', 'enchanted', 'runes', 'blue'], (46, 92, 1.75, 1.55), ('energy-blade', 0.9),
  glow='blue')
W('cursed_sword', 'Cursed sword', 'sword', FA, 0.52, ['fantasy', 'horror'], ['sword', 'cursed', 'skull', 'jagged', 'green'], (50, 98, 1.6, 1.55),
  ('sword', 0.8), glow='toxic')
W('dragonbone_sword', 'Dragonbone sword', 'heavy', FA, 0.6, ['fantasy'], ['sword', 'bone', 'teeth', 'two-handed'], (70, 150, 0.8, 1.95),
  ('swing-heavy', 0.85), two=-0.12)
W('crystal_sword', 'Crystal sword', 'sword', FA, 0.5, ['fantasy'], ['sword', 'crystal', 'glass', 'cyan'], (44, 88, 1.8, 1.55), ('energy-blade', 1.2),
  glow='cyan')
W('rune_blade', 'Rune blade', 'sword', FA, 0.5, ['fantasy', 'viking'], ['sword', 'runes', 'bronze', 'orange'], (46, 90, 1.7, 1.5), ('sword', 0.9),
  glow='orange')
W('demon_blade', 'Demon blade', 'sword', FA, 0.52, ['fantasy', 'horror', 'hell'], ['sword', 'demon', 'horns', 'red'], (52, 102, 1.6, 1.55),
  ('sword', 0.75), glow='red')
W('holy_sword', 'Holy sword', 'sword', FA, 0.55, ['fantasy'], ['sword', 'holy', 'gold', 'cross guard'], (50, 100, 1.65, 1.6), ('energy-blade', 0.8),
  glow='gold')
W('shadow_blade', 'Shadow blade', 'sword', FA, 0.5, ['fantasy', 'horror'], ['sword', 'shadow', 'black', 'violet'], (44, 90, 1.95, 1.5),
  ('swing-sword', 0.8), glow='violet')
W('giant_club', 'Giant club', 'heavy', FA, 0.6, ['fantasy', 'ogre'], ['club', 'huge', 'knotted', 'two-handed'], (68, 145, 0.75, 1.75),
  ('swing-heavy', 0.7), two=-0.13)
W('death_scythe', 'Scythe of death', 'heavy', FA, 0.6, ['fantasy', 'horror'], ['scythe', 'skull', 'green', 'reaper'], (72, 150, 0.8, 2.1),
  ('swing-heavy', 0.75), two=-0.42, slide=0.42, glow='green')
W('bone_axe', 'Bone weapon', 'blunt', FA, 0.42, ['fantasy', 'prehistoric', 'horror'], ['bone', 'jawbone', 'teeth', 'axe'], (36, 74, 1.55, 1.35),
  ('blunt', 0.9))
W('living_blade', 'Living organic weapon', 'sword', FA, 0.5, ['horror', 'fantasy', 'alien'], ['blade', 'flesh', 'chitin', 'living'], (46, 94, 1.7, 1.5),
  ('claw', 1.0), glow='orange')
W('tentacle_whip', 'Tentacle weapon', 'blunt', FA, 0.5, ['horror', 'alien'], ['tentacle', 'whip', 'suckers', 'living'], (30, 66, 1.8, 1.9),
  ('claw', 1.2), glow='violet')
W('relic_axe', 'Ancient relic weapon', 'blunt', FA, 0.45, ['fantasy', 'ancient'], ['axe', 'relic', 'bronze', 'rings', 'stone'], (44, 88, 1.5, 1.4),
  ('axe', 0.8), glow='gold')
# ---- science fiction
W('laser_blade', 'Laser blade', 'energy', SF, 0.42, ['scifi'], ['sword', 'laser', 'frame', 'red'], (50, 104, 1.8, 1.55), ('energy-blade', 1.15),
  glow='red')
W('vibro_blade', 'Vibrating blade', 'energy', SF, 0.42, ['scifi'], ['blade', 'vibrating', 'motor', 'green'], (48, 100, 1.75, 1.4), ('electric-saw', 1.4),
  glow='green')
W('mono_blade', 'Monomolecular blade', 'energy', SF, 0.45, ['scifi', 'cyberpunk'], ['sword', 'thin', 'mirror', 'mono edge'], (52, 104, 2.0, 1.6),
  ('swing-sword', 1.3), glow='white')
W('electric_sword', 'Electric sword', 'energy', SF, 0.45, ['scifi'], ['sword', 'electric', 'arcs', 'coils'], (48, 98, 1.7, 1.5), ('shock-baton', 1.1),
  glow='cyan')
W('energy_axe', 'Energy axe', 'blunt', SF, 0.42, ['scifi'], ['axe', 'energy', 'field', 'blue'], (50, 102, 1.5, 1.4), ('energy-blade', 0.8), glow='blue')
W('plasma_axe', 'Plasma axe', 'blunt', SF, 0.42, ['scifi'], ['axe', 'plasma', 'canister', 'green'], (54, 108, 1.4, 1.4), ('plasma', 0.8), glow='toxic')
W('power_fist', 'Mechanical fist', 'fist', SF, 0.4, ['scifi', 'military'], ['fist', 'gauntlet', 'piston', 'powered'], (34, 80, 1.8, 1.1),
  ('power-hammer', 1.2), glow='orange', keys=GAUNTLET)
W('wrist_blade', 'Retractable blade', 'fist', SF, 0.36, ['scifi', 'cyberpunk'], ['blade', 'bracer', 'retractable', 'forearm'], (30, 62, 2.4, 1.25),
  ('swing-knife', 0.95), keys=GAUNTLET)
W('energy_scythe', 'Energy scythe', 'heavy', SF, 0.6, ['scifi'], ['scythe', 'energy', 'violet', 'two-handed'], (66, 140, 0.85, 2.1),
  ('energy-blade', 0.7), two=-0.38, slide=0.38, glow='violet')
W('alien_blade', 'Alien organic blade', 'sword', SF, 0.45, ['scifi', 'alien', 'horror'], ['blade', 'alien', 'translucent', 'green'], (46, 92, 1.75, 1.45),
  ('claw', 0.9), glow='green')
W('gravity_maul', 'Gravity maul', 'heavy', SF, 0.55, ['scifi'], ['hammer', 'gravity', 'floating plates', 'two-handed'], (76, 160, 0.72, 1.8),
  ('power-hammer', 0.8), two=-0.24, glow='violet', slide=0.3)
# ---- dual
W('dual_knives', 'Dual knives', 'dual', DU, 0.32, ['military', 'urban', 'survival'], ['knife', 'dual', 'two', 'fighting knife'], (18, 40, 3.2, 1.15),
  ('knife', 1.05), dualbase='knife', pair=('fighting_knife', 'fighting_knife'))
W('dual_daggers', 'Dual daggers', 'dual', DU, 0.34, ['fantasy', 'medieval'], ['dagger', 'dual', 'two', 'brass'], (20, 42, 3.0, 1.2), ('knife', 1.0),
  dualbase='knife', pair=('twin_dagger', 'twin_dagger'))
W('dual_swords', 'Dual swords', 'dual', DU, 0.5, ['fantasy', 'martial arts'], ['sword', 'dual', 'two', 'ring pommel'], (28, 60, 2.4, 1.5),
  ('swing-sword', 1.0), dualbase='sword', pair=('twin_sword', 'twin_sword'))
W('dual_hatchets', 'Dual hatchets', 'dual', DU, 0.4, ['survival', 'horror'], ['hatchet', 'dual', 'two', 'axe'], (26, 54, 2.4, 1.25), ('axe', 1.05),
  dualbase='blunt', pair=('hand_hatchet', 'hand_hatchet'))
W('dual_tomahawks', 'Dual tomahawks', 'dual', DU, 0.4, ['frontier', 'survival'], ['tomahawk', 'dual', 'two', 'axe'], (26, 54, 2.5, 1.25), ('axe', 1.1),
  dualbase='blunt', pair=('tomahawk', 'tomahawk'))
W('dual_clubs', 'Dual clubs', 'dual', DU, 0.4, ['prehistoric', 'fantasy'], ['club', 'dual', 'two', 'studded'], (24, 50, 2.4, 1.2), ('blunt', 1.05),
  dualbase='blunt', pair=('short_club', 'short_club'))
W('dual_batons', 'Dual batons', 'dual', DU, 0.4, ['police', 'urban'], ['baton', 'dual', 'two', 'police'], (20, 44, 2.8, 1.25), ('blunt', 1.25),
  dualbase='blunt', pair=('police_baton', 'police_baton'))
W('dual_karambits', 'Dual karambits', 'dual', DU, 0.3, ['urban', 'military'], ['karambit', 'dual', 'two', 'claw'], (16, 36, 3.3, 1.05),
  ('swing-knife', 1.2), dualbase='knife', pair=('karambit', 'karambit'))
W('dual_short_swords', 'Dual short swords', 'dual', DU, 0.45, ['fantasy', 'roman'], ['short sword', 'dual', 'two'], (26, 56, 2.5, 1.4), ('sword', 1.05),
  dualbase='sword', pair=('twin_short_sword', 'twin_short_sword'))
W('knife_and_axe', 'Knife and axe combination', 'dual', DU, 0.4, ['frontier', 'survival', 'horror'], ['knife', 'tomahawk', 'dual', 'mixed'],
  (24, 52, 2.6, 1.2), ('knife', 0.95), dualbase='knife', dualbase_l='blunt', pair=('fighting_knife', 'tomahawk'))
# ---- oversized
W('giant_greatsword', 'Giant greatsword', 'heavy', OV, 0.7, ['fantasy'], ['sword', 'huge', 'slab', 'two-handed'], (95, 210, 0.55, 2.2),
  ('swing-heavy', 0.65), two=-0.13)
W('giant_battle_axe', 'Giant battle axe', 'heavy', OV, 0.7, ['fantasy'], ['axe', 'huge', 'double bit', 'two-handed'], (100, 220, 0.52, 2.1),
  ('swing-heavy', 0.6), two=-0.24, slide=0.3)
W('oversized_hammer', 'Oversized hammer', 'heavy', OV, 0.7, ['fantasy', 'comedy'], ['hammer', 'huge', 'block', 'two-handed'], (105, 230, 0.5, 2.0),
  ('swing-heavy', 0.55), two=-0.24, slide=0.35)
W('executioner_blade', "Executioner's blade", 'heavy', OV, 0.65, ['medieval', 'horror'], ['sword', 'square tip', 'executioner', 'two-handed'],
  (92, 205, 0.58, 2.0), ('swing-heavy', 0.7), two=-0.13)
W('massive_cleaver', 'Massive cleaver', 'heavy', OV, 0.7, ['horror'], ['cleaver', 'huge', 'butcher', 'two-handed'], (98, 215, 0.55, 2.0),
  ('swing-heavy', 0.65), two=-0.12)
W('giant_bone_club', 'Giant bone club', 'heavy', OV, 0.7, ['fantasy', 'prehistoric', 'horror'], ['bone', 'club', 'fangs', 'two-handed'],
  (90, 200, 0.6, 1.95), ('swing-heavy', 0.6), two=-0.13)
W('giant_spiked_mace', 'Giant spiked mace', 'heavy', OV, 0.7, ['fantasy', 'medieval'], ['mace', 'spikes', 'huge', 'two-handed'], (102, 225, 0.52, 2.0),
  ('swing-heavy', 0.6), two=-0.24, slide=0.25)
W('giant_scythe', 'Oversized fantasy scythe', 'heavy', OV, 0.75, ['fantasy', 'horror'], ['scythe', 'huge', 'two-handed'], (95, 215, 0.55, 2.3),
  ('swing-heavy', 0.6), two=-0.5, slide=0.5)

# ===================================================================== the claims
# Every name of the owner's list (docs/catalog/requests/melee-2026-12-06.md), by section, and the
# weapon(s) that cover it. Ids without a prefix are this file's; 'arms:' ids are tools/art/arms.py's
# (src/assets/builtin/weapons/packs/arms-melee.json, arms-thrown); 'game:' ids are the game's own
# weapons (weapons.json). A claim of this file's weapon is written only once it is finished.
SECTIONS = [
    ('Knives and daggers', [
        ('Combat knife', ['game:knife']), ('Tactical knife', ['arms:tactical_knife']), ('Hunting knife', ['arms:hunting_knife']),
        ('Survival knife', ['survival_knife']), ('Bowie knife', ['bowie_knife']), ('Kukri', ['kukri']), ('Karambit', ['karambit']),
        ('Butterfly knife', ['butterfly_knife']), ('Switchblade', ['switchblade']), ('Stiletto', ['stiletto']), ('Dagger', ['arms:dagger']),
        ('Double-edged dagger', ['arms:dagger']), ('Boot knife', ['boot_knife']), ('Tanto', ['tanto']), ('Machete', ['arms:machete']),
        ('Cleaver', ['cleaver']), ('Military bayonet', ['bayonet']), ('Trench knife', ['trench_knife']), ('Throwing knife', ['throwing_knife']),
        ('Serrated knife', ['serrated_knife'])]),
    ('Swords', [
        ('Short sword', ['arms:short_sword']), ('Longsword', ['arms:longsword']), ('Broadsword', ['arms:broadsword']), ('Greatsword', ['arms:greatsword']),
        ('Bastard sword', ['arms:longsword']), ('Claymore', ['claymore']), ('Zweihander', ['arms:greatsword']), ('Katana', ['arms:curved_longblade']),
        ('Wakizashi', ['wakizashi']), ('Nodachi', ['nodachi']), ('Rapier', ['rapier']), ('Sabre', ['arms:sabre']), ('Scimitar', ['scimitar']),
        ('Cutlass', ['cutlass']), ('Falchion', ['falchion']), ('Gladius', ['gladius']), ('Jian', ['jian']), ('Dao', ['dao']),
        ('Kukri sword', ['kukri_sword']), ('Fantasy sword', ['fantasy_sword']), ('Energy sword', ['energy_sword']), ('Plasma blade', ['plasma_blade']),
        ('Dual swords', ['dual_swords'])]),
    ('Axes', [
        ('Hatchet', ['arms:hatchet']), ('Hand axe', ['arms:hatchet']), ('Battle axe', ['arms:battle_axe']), ('Double-headed axe', ['arms:double_axe']),
        ('War axe', ['war_axe']), ('Viking axe', ['dane_axe']), ('Bearded axe', ['bearded_axe']), ('Throwing axe', ['throwing_axe']),
        ("Woodcutter's axe", ['woodcutter_axe']), ('Great axe', ['great_axe']), ("Executioner's axe", ['executioner_axe']),
        ('Fantasy battle axe', ['fantasy_battle_axe']), ('Dual-wielded axes', ['dual_hatchets', 'dual_tomahawks'])]),
    ('Hammers and blunt weapons', [
        ('Hammer', ['arms:claw_hammer']), ('Sledgehammer', ['arms:sledgehammer']), ('Club', ['arms:club']), ('Wooden club', ['arms:club']),
        ('Spiked club', ['spiked_club']), ('Mace', ['arms:mace']), ('Morningstar', ['arms:morningstar']), ('Flanged mace', ['arms:mace']),
        ('Warhammer', ['arms:warhammer']), ('Maul', ['maul']), ('Great hammer', ['great_hammer']), ('Baseball bat', ['arms:baseball_bat']),
        ('Metal baseball bat', ['metal_bat']), ('Tire iron', ['tire_iron']), ('Crowbar', ['arms:crowbar']), ('Pipe wrench', ['arms:wrench']),
        ('Lead pipe', ['lead_pipe']), ('Brass knuckles', ['brass_knuckles']), ('Tonfa', ['tonfa']), ('Blackjack', ['blackjack']), ('Flail', ['flail'])]),
    ('Chainsaws and powered melee weapons', [
        ('Standard chainsaw', ['chainsaw']), ('Heavy industrial chainsaw', ['industrial_chainsaw']), ('Compact chainsaw', ['compact_chainsaw']),
        ('Military-style chainsaw', ['military_chainsaw']), ('Double-bladed chainsaw', ['twin_chainsaw']), ('Chain-toothed sword', ['chain_toothed_sword']),
        ('Electric saw', ['electric_saw']), ('Circular saw weapon', ['circular_saw']), ('Powered cutting blade', ['angle_grinder']),
        ('Industrial rotary cutter', ['rotary_cutter']), ('Plasma cutter', ['plasma_cutter']), ('Energy chainsaw', ['energy_chainsaw']),
        ('Sci-fi powered blade', ['vibro_blade']), ('Electrified baton', ['shock_baton']), ('Shock baton', ['shock_baton']),
        ('Powered hammer', ['powered_hammer']), ('Mechanical claw', ['mechanical_claw'])]),
    ('Spears and polearms', [
        ('Spear', ['arms:spear']), ('Long spear', ['pike']), ('Short spear', ['short_spear']), ('Hunting spear', ['boar_spear']), ('War spear', ['war_spear']),
        ('Javelin', ['arms:bronze_javelin']), ('Pike', ['pike']), ('Lance', ['lance']), ('Trident', ['arms:trident']), ('Halberd', ['arms:halberd']),
        ('Glaive', ['glaive']), ('Bardiche', ['bardiche']), ('Naginata', ['naginata']), ('Poleaxe', ['poleaxe']), ('Scythe', ['arms:scythe']),
        ('War scythe', ['arms:scythe']), ('Quarterstaff', ['arms:quarterstaff']), ('Bo staff', ['arms:quarterstaff']),
        ('Fantasy polearm', ['fantasy_polearm'])]),
    ('Improvised and environmental weapons', [
        ('Wooden plank', ['wooden_plank']), ('Broken bottle', ['broken_bottle']), ('Glass shard', ['glass_shard']), ('Metal pipe', ['arms:metal_pipe']),
        ('Crowbar', ['arms:crowbar']), ('Wrench', ['arms:wrench']), ('Screwdriver', ['screwdriver']), ('Fire extinguisher', ['fire_extinguisher']),
        ('Shovel', ['arms:shovel']), ('Pickaxe', ['pickaxe']), ('Sledgehammer', ['arms:sledgehammer']), ('Chair', ['chair']),
        ('Table leg', ['arms:chair_leg']), ('Metal rod', ['rebar']), ('Road sign', ['road_sign']), ('Rebar', ['rebar']), ('Garden hoe', ['garden_hoe']),
        ('Pitchfork', ['pitchfork']), ('Frying pan', ['frying_pan']), ('Meat cleaver', ['cleaver']), ('Kitchen knife', ['kitchen_knife'])]),
    ('Historical and cultural melee weapons', [
        ('Roman gladius', ['gladius']), ('Roman spatha', ['spatha']), ('Greek xiphos', ['arms:short_sword']), ('Greek kopis', ['kopis']),
        ('Viking seax', ['seax']), ('Viking sword', ['viking_sword']), ('Egyptian khopesh', ['khopesh']), ('Persian shamshir', ['shamshir']),
        ('Chinese dao', ['dao']), ('Chinese jian', ['jian']), ('Japanese katana', ['arms:curved_longblade']), ('Japanese wakizashi', ['wakizashi']),
        ('Japanese kanabo', ['kanabo']), ('Korean hwando', ['hwando']), ('Indian talwar', ['talwar']), ('Indian pata', ['pata']),
        ('Filipino kampilan', ['kampilan']), ('Indonesian kris', ['kris']), ('African throwing spear', ['throwing_spear']), ('Macuahuitl', ['macuahuitl']),
        ('Aztec tepoztopilli', ['tepoztopilli']), ('Scottish claymore', ['claymore']), ('Medieval arming sword', ['arms:arming_sword']),
        ('Medieval flail', ['flail']), ('Medieval mace', ['arms:mace'])]),
    ('Fantasy and mythical weapons', [
        ('Enchanted sword', ['enchanted_sword']), ('Cursed sword', ['cursed_sword']), ('Dragonbone sword', ['dragonbone_sword']),
        ('Crystal sword', ['crystal_sword']), ('Rune blade', ['rune_blade']), ('Demon blade', ['demon_blade']), ('Holy sword', ['holy_sword']),
        ('Shadow blade', ['shadow_blade']), ('Magic dagger', ['magic_dagger']), ('Great axe', ['great_axe']), ('Warhammer', ['arms:warhammer']),
        ('Spiked mace', ['arms:morningstar']), ('Giant club', ['giant_club']), ('Magical staff', ['wizard_staff']), ("Wizard's staff", ['wizard_staff']),
        ('Scythe of death', ['death_scythe']), ('Bone weapon', ['bone_axe']), ('Living organic weapon', ['living_blade']),
        ('Tentacle weapon', ['tentacle_whip']), ('Ancient relic weapon', ['relic_axe'])]),
    ('Science-fiction melee weapons', [
        ('Energy sword', ['energy_sword']), ('Plasma sword', ['plasma_blade']), ('Laser blade', ['laser_blade']), ('Vibrating blade', ['vibro_blade']),
        ('Monomolecular blade', ['mono_blade']), ('Electric sword', ['electric_sword']), ('Energy axe', ['energy_axe']), ('Plasma axe', ['plasma_axe']),
        ('Shock baton', ['shock_baton']), ('Electric staff', ['shock_staff']), ('Powered hammer', ['powered_hammer']), ('Mechanical fist', ['power_fist']),
        ('Robotic claw', ['mechanical_claw']), ('Retractable blade', ['wrist_blade']), ('Energy scythe', ['energy_scythe']),
        ('Alien organic blade', ['alien_blade']), ('Gravity maul', ['gravity_maul']), ('Futuristic chainsaw', ['energy_chainsaw'])]),
    ('Dual-wielded melee weapons', [
        ('Dual knives', ['dual_knives']), ('Dual daggers', ['dual_daggers']), ('Dual swords', ['dual_swords']), ('Dual hatchets', ['dual_hatchets']),
        ('Dual tomahawks', ['dual_tomahawks']), ('Dual clubs', ['dual_clubs']), ('Dual batons', ['dual_batons']), ('Dual karambits', ['dual_karambits']),
        ('Dual short swords', ['dual_short_swords']), ('Knife and axe combination', ['knife_and_axe'])]),
    ('Special oversized melee weapons', [
        ('Giant greatsword', ['giant_greatsword']), ('Giant battle axe', ['giant_battle_axe']), ('Oversized hammer', ['oversized_hammer']),
        ("Executioner's blade", ['executioner_blade']), ('Massive cleaver', ['massive_cleaver']), ('Giant bone club', ['giant_bone_club']),
        ('Giant spiked mace', ['giant_spiked_mace']), ('Heavy industrial chainsaw', ['industrial_chainsaw']),
        ('Powered mechanical hammer', ['powered_hammer']), ('Oversized fantasy scythe', ['giant_scythe'])]),
]
# Notes on claims that need one.
CLAIM_NOTES = {
    'Chain-toothed sword': 'Listed as "Chainsword"; renamed in the game (see docs/ASSET_PIPELINE.md, rule 2). An original design: a two-handed blade-shaped bar with a running chain, a motor housing for a guard and a side grip.',
    'Gravity maul': 'Listed as "Gravity hammer"; renamed in the game. An original design: a cage head round a dark core with three plates held in a field.',
    'Combat knife': "The game's own knife (weapons.json); it has no melee-profile frames yet.",
    'Bastard sword': "arms.py's longsword (a hand-and-a-half sword).",
    'Zweihander': "arms.py's greatsword.",
    'Katana': "arms.py's curved longblade.",
    'Japanese katana': "arms.py's curved longblade.",
    'Greek xiphos': "arms.py's short sword (a leaf-shaped blade).",
    'Hand axe': "arms.py's hatchet.",
    'Table leg': "arms.py's chair leg: a turned wooden furniture leg.",
    'Metal rod': 'The rebar: a rusty steel rod.',
    'Javelin': "arms.py's bronze javelin (a thrown weapon, arms-thrown).",
    'Long spear': 'The pike.',
    'Spiked mace': "arms.py's morningstar.",
    'Bone weapon': 'A jawbone lashed to a thigh bone, the teeth for an edge.',
    'Ancient relic weapon': 'A corroded bronze axe of nested rings round a glowing stone.',
    'Dual-wielded axes': 'Dual hatchets and dual tomahawks.',
    'Powered cutting blade': 'A big angle grinder with a cutting wheel.',
    'Sci-fi powered blade': 'The vibrating blade.',
    'Electric saw': 'A reciprocating (sabre) saw.',
    'Retractable blade': 'A chunky bracer on top of the forearm; the blade slides out past the fist.',
    'Living organic weapon': 'A grown blade: fleshy hilt, chitin blade, a glowing vein.',
    'Tentacle weapon': 'A tentacle whip on a fleshy handle.',
}
# Entries already in docs/catalog/catalog.json (under other names or sections) that the same weapons cover.
CATALOG_EXTRA = {
    ('Melee weapons', 'Chainsaw'): ['chainsaw'], ('Melee weapons', 'Circular saw'): ['circular_saw'],
    ('Melee weapons', 'Cursed blade'): ['cursed_sword'], ('Melee weapons', 'Holy blade'): ['holy_sword'],
    ('Melee weapons', 'Demonic blade'): ['demon_blade'], ('Melee weapons', 'Fantasy dagger'): ['magic_dagger'],
    ('Melee weapons', 'Bone blade'): ['dragonbone_sword'], ('Melee weapons', 'Electrified baton'): ['shock_baton'],
    ('Melee weapons', 'Power fist'): ['power_fist'], ('Melee weapons', 'Dual blades'): ['dual_swords', 'dual_knives'],
    ('Melee weapons', 'Mechanical power weapon'): ['powered_hammer', 'mechanical_claw'],
    ('Melee weapons', 'Sci-fi melee weapon'): ['energy_sword', 'laser_blade', 'vibro_blade'],
    ('Melee weapons', 'Improvised weapon'): ['wooden_plank', 'broken_bottle', 'fire_extinguisher'],
    ('Melee weapons', 'Improvised melee weapon'): ['wooden_plank', 'rebar', 'frying_pan'],
    ('Melee weapons', 'Polearm'): ['glaive', 'bardiche', 'poleaxe'], ('Melee weapons', 'Plasma blade'): ['plasma_blade'],
    ('Melee weapons', 'Energy sword'): ['energy_sword'],
    ('Fantasy, unusual and experimental weapons', 'Ancient relic weapon'): ['relic_axe'],
}

def frames_of(wid):
    return PROFILE_FRAMES[MELEE[wid]['profile']]


def wanted_ids(only):
    if not only:
        return list(MELEE)
    out = []
    for wid, spec in MELEE.items():
        if any(o.split(':')[0] in (wid, spec['pack'], spec['profile']) for o in only):
            out.append(wid)
    return out


# ===================================================================== rendering (Blender)

if IN_BLENDER:
    os.environ['SFM_ART_LIB'] = '1'
    sys.path.insert(0, HERE)
    import random  # noqa: E402
    import time  # noqa: E402
    from mathutils import Euler, Matrix, Vector  # noqa: E402
    import models as M  # noqa: E402  (shapes, lights, camera and hands; renders nothing on import)

    R = math.radians
    OUT, ONLY = M.OUT, M.ONLY
    scene = M.scene
    mat, box, cyl, ball, prism, empty, rod = M.mat, M.box, M.cyl, M.ball, M.prism, M.empty, M.rod

    # ----------------------------------------------------------------- materials
    BLADE = lambda: mat('mel_blade', (0.5, 0.52, 0.55), 0.85, 0.34)
    EDGE = lambda: mat('mel_edge', (0.86, 0.88, 0.9), 1.0, 0.18)
    POLISHED = lambda: mat('mel_polished', (0.7, 0.72, 0.75), 1.0, 0.2)
    DARK_STEEL = lambda: mat('mel_dark_steel', (0.12, 0.125, 0.135), 0.85, 0.38)
    STEEL = lambda: mat('mel_steel', (0.55, 0.57, 0.6), 0.9, 0.3)
    BLACKENED = lambda: mat('mel_black', (0.035, 0.035, 0.038), 0.55, 0.45)
    IRON = lambda: mat('mel_iron', (0.2, 0.2, 0.21), 0.8, 0.55)
    BRASS = lambda: mat('mel_brass', (0.62, 0.42, 0.14), 1.0, 0.3)
    BRONZE = lambda: mat('mel_bronze', (0.5, 0.3, 0.12), 1.0, 0.36)
    GOLD = lambda: mat('mel_gold', (0.85, 0.6, 0.2), 1.0, 0.25)
    COPPER = lambda: mat('mel_copper', (0.72, 0.32, 0.12), 1.0, 0.3)
    LEATHER = lambda: mat('mel_leather', (0.2, 0.085, 0.03), 0.0, 0.7)
    LEATHER_DARK = lambda: mat('mel_leather_dark', (0.06, 0.03, 0.015), 0.0, 0.62)
    LEATHER_RED = lambda: mat('mel_leather_red', (0.32, 0.04, 0.03), 0.0, 0.6)
    WIRE = lambda: mat('mel_wire', (0.5, 0.48, 0.44), 1.0, 0.35)
    CORD = lambda: mat('mel_cord', (0.62, 0.57, 0.48), 0.0, 0.8)
    CORD_BLACK = lambda: mat('mel_cord_black', (0.03, 0.03, 0.035), 0.0, 0.75)
    CORD_BLUE = lambda: mat('mel_cord_blue', (0.05, 0.08, 0.22), 0.0, 0.75)
    SAME = lambda: mat('mel_same', (0.75, 0.72, 0.64), 0.0, 0.6)  # the pale ray skin under a Japanese wrap
    ASH = lambda: mat('mel_ash', (0.5, 0.34, 0.17), 0.0, 0.55)
    WOOD = lambda: mat('mel_wood', (0.3, 0.14, 0.055), 0.0, 0.5)
    WOOD_DARK = lambda: mat('mel_wood_dark', (0.13, 0.06, 0.025), 0.0, 0.5)
    WOOD_RED = lambda: mat('mel_wood_red', (0.24, 0.07, 0.03), 0.0, 0.42)
    WOOD_PALE = lambda: mat('mel_wood_pale', (0.6, 0.45, 0.27), 0.0, 0.55)
    STAG = lambda: mat('mel_stag', (0.42, 0.33, 0.22), 0.0, 0.7)
    BONE = lambda: mat('mel_bone', (0.72, 0.66, 0.52), 0.0, 0.5)
    RUBBER = lambda: mat('mel_rubber', (0.035, 0.033, 0.032), 0.0, 0.85)
    POLY = lambda: mat('mel_polymer', (0.045, 0.045, 0.05), 0.0, 0.55)
    GALV = lambda: mat('mel_galv', (0.4, 0.41, 0.42), 0.85, 0.5)
    RUST = lambda: mat('mel_rust', (0.25, 0.09, 0.035), 0.3, 0.85)
    TAPE = lambda: mat('mel_tape', (0.4, 0.41, 0.42), 0.3, 0.55)
    PAINT_RED = lambda: mat('mel_paint_red', (0.45, 0.04, 0.03), 0.25, 0.42)
    ORANGE = lambda: mat('mel_orange', (0.85, 0.28, 0.03), 0.0, 0.42)
    YELLOW = lambda: mat('mel_yellow', (0.85, 0.6, 0.04), 0.0, 0.45)
    OLIVE = lambda: mat('mel_olive', (0.14, 0.16, 0.08), 0.1, 0.6)
    PLASTIC_GREY = lambda: mat('mel_plastic_grey', (0.18, 0.18, 0.19), 0.0, 0.5)
    BORE = lambda: mat('mel_bore', (0.005, 0.005, 0.005), 0.0, 1.0)
    SCI_WHITE = lambda: mat('mel_sci_white', (0.55, 0.57, 0.6), 0.1, 0.42)
    SCI_MID = lambda: mat('mel_sci_mid', (0.2, 0.21, 0.23), 0.4, 0.45)
    SCI_DARK = lambda: mat('mel_sci_dark', (0.04, 0.043, 0.05), 0.5, 0.4)
    SMOKE = lambda: mat('mel_smoke', (0.42, 0.42, 0.43), 0.0, 1.0)

    FX = {
        # name: (glow colour, core colour)
        'cyan': ((0.2, 0.7, 1.0), (0.85, 0.97, 1.0)),
        'blue': ((0.2, 0.42, 1.0), (0.8, 0.9, 1.0)),
        'red': ((1.0, 0.1, 0.05), (1.0, 0.75, 0.65)),
        'green': ((0.3, 1.0, 0.25), (0.85, 1.0, 0.8)),
        'toxic': ((0.55, 1.0, 0.1), (0.9, 1.0, 0.7)),
        'orange': ((1.0, 0.4, 0.05), (1.0, 0.88, 0.6)),
        'violet': ((0.62, 0.3, 1.0), (0.92, 0.85, 1.0)),
        'gold': ((1.0, 0.7, 0.22), (1.0, 0.95, 0.8)),
        'white': ((0.9, 0.92, 1.0), (1.0, 1.0, 1.0)),
        'spark': ((1.0, 0.55, 0.12), (1.0, 0.92, 0.6)),
    }

    def glow(c, strength=4.0, core=False):
        """A glowing material in one of the FX colours, its strength set anew each time (frames differ)."""
        col = FX[c][1 if core else 0]
        m = mat(f'mel_glow_{c}{"_core" if core else ""}', col, 0.0, 0.3, emit=col, strength=strength)
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        M._input(b, 'Emission Strength').default_value = strength
        return m

    def halo_mat(c, cover=0.62, strength=3.0):
        """A see-through glowing shell: around a blade it reads as its glow."""
        name = f'mel_halo_{c}'
        col = FX[c][0]
        if name not in M.MATS:
            m = bpy.data.materials.new(name)
            m.use_nodes = True
            nt = m.node_tree
            for n in list(nt.nodes):
                nt.nodes.remove(n)
            em = nt.nodes.new('ShaderNodeEmission')
            M._input(em, 'Color').default_value = (*col, 1)
            clear = nt.nodes.new('ShaderNodeBsdfTransparent')
            mix = nt.nodes.new('ShaderNodeMixShader')
            out = nt.nodes.new('ShaderNodeOutputMaterial')
            nt.links.new(clear.outputs[0], mix.inputs[1])
            nt.links.new(em.outputs[0], mix.inputs[2])
            nt.links.new(mix.outputs[0], M._input(out, 'Surface'))
            M.MATS[name] = m
        m = M.MATS[name]
        nt = m.node_tree
        next(n for n in nt.nodes if n.type == 'MIX_SHADER').inputs[0].default_value = cover
        M._input(next(n for n in nt.nodes if n.type == 'EMISSION'), 'Strength').default_value = strength
        return m

    # ----------------------------------------------------------------- shapes
    # Weapons are built standing up: the handle along +Z, the right hand's grip at the origin,
    # the edge (or the striking face) towards +Y, the flat sides facing +-X.

    def area2(pts):
        return sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))

    def inset(pts, d):
        """An outline [(y, z)] (counter-clockwise) moved in by d[i] along each edge i."""
        n = len(pts)
        d = d if isinstance(d, (list, tuple)) else [d] * n
        lines = []
        for i in range(n):
            (y0, z0), (y1, z1) = pts[i], pts[(i + 1) % n]
            dy, dz = y1 - y0, z1 - z0
            L = math.hypot(dy, dz) or 1e-9
            lines.append(((y0 - dz / L * d[i], z0 + dy / L * d[i]), (dy, dz)))
        out = []
        for i in range(n):
            (p, u), (q, v) = lines[i - 1], lines[i]
            den = u[0] * v[1] - u[1] * v[0]
            if abs(den) < 1e-12:
                out.append(q)
                continue
            t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / den
            x = (p[0] + u[0] * t, p[1] + u[1] * t)
            if math.dist(x, pts[i]) > 6 * max(d[i - 1], d[i]) + 1e-9:
                # nearly straight on with different insets (or a very sharp point): the lines meet far
                # off, so take the middle of the two moved ends instead of a long spike
                x = ((p[0] + u[0] + q[0]) / 2, (p[1] + u[1] + q[1]) / 2)
            out.append(x)
        return out

    def ccw(pts, sharp=None):
        n = len(pts)
        if area2(pts) < 0:
            pts = pts[::-1]
            if sharp is not None:
                sharp = [sharp[(n - 2 - i) % n] for i in range(n)]
        return pts, sharp

    def blade(parent, outline, t, body=None, edge=None, ew=0.006, sharp=None, loc=(0, 0, 0), rot=(0, 0, 0), name='blade'):
        """A blade from its outline [(y, z)]: a thin bright edge all round (or along the edges marked
        True in `sharp`: edge i runs from point i to point i + 1) and a thicker body inside it."""
        n = len(outline)
        sharp = list(sharp) if sharp is not None else [True] * n
        if len(sharp) != n:
            print(f'MELEE WARNING {name}: {len(sharp)} sharp flags for {n} points', flush=True)
            sharp = (sharp + [False] * n)[:n]
        outline, sharp = ccw(outline, sharp)
        holder = empty(name, parent, loc, rot)
        prism(holder, outline, t * 0.42, m=(edge or EDGE)(), bev=0.0, name=f'{name}_edge')
        prism(holder, inset(outline, [ew if s else 0.0 for s in sharp]), t, m=(body or BLADE)(), bev=min(0.0012, t * 0.3), name=f'{name}_body')
        return holder

    def flat_plate(parent, outline, t, m, loc=(0, 0, 0), rot=(0, 0, 0), bev=0.0012, name='plate'):
        """A flat outline [(y, z)] extruded across X (any winding)."""
        outline, _ = ccw(outline)
        return prism(parent, outline, t, loc, rot, m=m(), bev=bev, name=name)

    def curved_outline(z0, L, bend, w0, w1, n=12, tip=1.0, clip=0.0, belly=0.0, recurve=0.0):
        """A single-edged curved blade (the edge on +Y, the spine on -Y; it bends back towards -Y
        by `bend` at the tip): outline points, sharp flags, and the tip. clip: the last part of
        the spine drops towards the edge (a clipped point); belly widens it before the tip;
        recurve bends it forwards first (a kukri)."""
        edge, spine = [], []
        for i in range(n + 1):
            t = i / n
            yc = -bend * t * t + recurve * math.sin(math.pi * t) * (1 - t)
            z = z0 + L * t
            w = w0 + (w1 - w0) * t + belly * math.sin(math.pi * min(1.0, t * 1.15)) * w1
            sp = 0.0
            if clip and t > 1 - clip:
                sp = ((t - (1 - clip)) / clip) ** 1.6 * w * 0.55
            edge.append((yc + w / 2, z))
            spine.append((yc - w / 2 + sp, z))
        tw = w0 + (w1 - w0)
        tipp = (-bend + (-0.5 + 0.55 if clip else -0.18) * tw, z0 + L + tw * tip * 0.6)
        pts = [spine[0]] + edge + [tipp] + spine[:0:-1]
        sharp = [False] + [True] * n + [True] + [bool(clip)] + [bool(clip) and (i < n * clip) for i in range(n - 2)] + [False]
        sharp = sharp[:len(pts)] + [False] * (len(pts) - len(sharp))
        return pts, sharp, tipp

    def bent_outline(z0, L, ang, we, ws, n=16, tip=0.02, tip_off=0.0, false_edge=0.0, y0=0.0):
        """A blade along a bending centre line from (y0, z0): ang(t) its direction in degrees from +Z
        towards +Y (the edge side; negative bends back like a sabre), we(t) and ws(t) the edge's
        and the spine's distance from the centre line. The point lies `tip` beyond the line's
        end, `tip_off` towards the edge. false_edge: how much of the spine behind the point is
        sharp. Returns outline points (counter-clockwise), sharp flags and the tip."""
        c = Vector((y0, z0))
        cs, ds = [], []
        for i in range(n + 1):
            t = i / n
            a = R(ang(t))
            d = Vector((math.sin(a), math.cos(a)))
            cs.append(c.copy())
            ds.append(d)
            c += d * (L / n)
        edge, spine = [], []
        for i, (p, d) in enumerate(zip(cs, ds)):
            t = i / n
            nrm = Vector((d.y, -d.x))
            edge.append(tuple(p + nrm * we(t)))
            spine.append(tuple(p - nrm * ws(t)))
        dl = ds[-1]
        tp = cs[-1] + dl * tip + Vector((dl.y, -dl.x)) * tip_off
        pts = edge + [tuple(tp)] + spine[::-1]
        nf = int(round(n * false_edge))
        sharp = [True] * n + [True] + [nf > 0] + [i < nf - 1 for i in range(n)] + [False]
        return pts, sharp, tuple(tp)

    def oval(parent, z0, z1, r, m, sx=0.85, sy=1.12, r2=None, seg=16, bev=0.002, name='handle'):
        ob = cyl(parent, r, z1 - z0, (0, 0, (z0 + z1) / 2), m=m(), r2=r2, seg=seg, bev=bev, name=name, axis='Z')
        ob.scale = (sx, sy, 1)
        return ob

    def bands(parent, z0, z1, n, r, m, sx=1.0, sy=1.0, w=0.006, name='band'):
        for i in range(n):
            z = z0 + (z1 - z0) * (i + 0.5) / n
            cyl(parent, r, w, (0, 0, z), m=m(), seg=16, bev=0.001, name=f'{name}{i}', axis='Z').scale = (sx, sy, 1)

    def wrap_grip(parent, z0, z1, r, m, m2=None, n=None, rr=None, sx=1.0, sy=1.0, name='grip'):
        """A round handle along Z from z0 to z1 with raised wrap rings."""
        cyl(parent, r, z1 - z0, (0, 0, (z0 + z1) / 2), m=m(), seg=16, bev=0.002, name=f'{name}_core', axis='Z').scale = (sx, sy, 1)
        n = n or max(3, int((z1 - z0) / 0.016))
        for i in range(n):
            z = z0 + (i + 0.5) * (z1 - z0) / n
            cyl(parent, rr or r * 1.09, (z1 - z0) / n * 0.55, (0, 0, z), m=(m2 or m)(), seg=16, bev=0.0012, name=f'{name}_ring{i}', axis='Z').scale = (sx, sy, 1)

    def cross_wrap(parent, z0, z1, r, m, n, under=None, sx=0.82, sy=1.12, name='ito'):
        """A Japanese-style criss-cross wrap over a pale core: diamonds of the core show between the cords."""
        cyl(parent, r, z1 - z0, (0, 0, (z0 + z1) / 2), m=(under or SAME)(), seg=16, bev=0.002, name=f'{name}_core', axis='Z').scale = (sx, sy, 1)
        step = (z1 - z0) / n
        for i in range(n):
            z = z0 + (i + 0.5) * step
            for s in (-1, 1):
                for side in (-1, 1):
                    b = box(parent, (0.0045, r * 2.5, step * 0.5), (side * r * sx * 0.93, 0, z), (s * 34, 0, 0), m(), bev=0.001, name=f'{name}{i}{s}{side}')
                    b.scale = (1, sy * 0.9, 1)

    def lathe(parent, prof, m, seg=20, loc=(0, 0, 0), name='lathe'):
        """A turned shape round local Z: prof [(z, r)] from bottom to top."""
        G = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(R(90), 4, 'X')
        v, f = M.loft_geo(G, [(z, max(r, 1e-4), max(r, 1e-4), None) for z, r in prof], seg=seg)
        return M.solid(name, v, f, m(), parent)

    def tube_along(parent, pts, r, m, seg=10, name='bar'):
        v, f = M.tube_geo([Vector(p) for p in pts], r, seg)
        return M.solid(name, v, f, m(), parent)

    def arc_pts(c, r, a0, a1, n=8, x=0.0):
        """Points on an arc in the (y, z) plane round centre c, angles in degrees."""
        return [(x, c[0] + r * math.cos(R(a0 + (a1 - a0) * i / n)), c[1] + r * math.sin(R(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]

    def spikes_round(parent, z0, z1, r_at, n, length, r, m, seed=1, tilt=0.15, name='spike'):
        """Spikes standing out of a turned shape: r_at(z) is its radius at height z."""
        rnd = random.Random(seed)
        for k in range(n):
            z = z0 + (z1 - z0) * (k + rnd.uniform(0.2, 0.8)) / n
            a = k * 2.4 + rnd.uniform(-0.3, 0.3)
            d = Vector((math.cos(a), math.sin(a), rnd.uniform(-tilt, tilt) + 0.1)).normalized()
            p = Vector((math.cos(a) * r_at(z) * 0.8, math.sin(a) * r_at(z) * 0.8, z))
            rod(parent, p, p + d * (length + r_at(z) * 0.2), r, m=m(), r2=0.0008, seg=8, name=f'{name}{k}')

    def haft(parent, z0, z1, r, m, cap=None, sx=0.9, sy=1.08, grips=(), gm=None):
        oval(parent, z0, z1, r, m, sx=sx, sy=sy, name='haft')
        if cap:
            cyl(parent, r * 1.2, 0.03, (0, 0, z0 - 0.008), m=cap(), r2=r * 1.05, seg=16, bev=0.002, name='butt_cap', axis='Z').scale = (sx, sy, 1)
        for (g0, g1, n) in grips:
            bands(parent, g0, g1, n, r * 1.12, gm or LEATHER, sx=sx, sy=sy, w=(g1 - g0) / n * 0.8, name=f'grip{g0}')

    def puff(parent, loc, size, seed=7, name='fx_puff'):
        """A small grey puff of exhaust smoke."""
        rnd = random.Random(seed)
        m = SMOKE()
        for k in range(7):
            a = k / 7 * math.tau
            ball(parent, size * rnd.uniform(0.32, 0.55), (loc[0] + math.cos(a) * size * 0.45, loc[1] + math.sin(a) * size * 0.3, loc[2] + size * rnd.uniform(0.1, 0.9)),
                 m=m, name=f'{name}{k}')

    def spark_star(parent, loc, size, seed=1, name='fx_spark'):
        """A burst of sparks: thin glowing streaks from a point."""
        rnd = random.Random(seed)
        core = glow('spark', 12.0, core=True)
        hot = glow('spark', 6.0)
        for k in range(9):
            d = Vector((rnd.uniform(-1, 1), rnd.uniform(-0.6, 0.4), rnd.uniform(-0.2, 1))).normalized()
            p0 = Vector(loc) + d * size * 0.15
            rod(parent, p0, p0 + d * size * rnd.uniform(0.5, 1.0), 0.0016, m=hot if k % 2 else core, r2=0.0004, seg=5, name=f'{name}{k}')
        ball(parent, size * 0.12, loc, m=core, name=f'{name}_core')

    # ----------------------------------------------------------------- builders
    # build_<id>(root, st) makes the weapon and returns its parts: 'muzzle' is its tip (or
    # striking point). st is the frame's state: {'frame': name, ...} plus the profile's per-frame
    # keys (glow strength, chain phase and blur, cord, smoke, sparks...); pickups get {'frame': 'pickup'}.

    def build_bowie_knife(root, st):
        oval(root, -0.064, 0.044, 0.0138, STAG, sx=0.82, sy=1.1)
        for z in (-0.04, -0.006, 0.026):
            cyl(root, 0.0032, 0.0245, (0, 0.002, z), m=BRASS(), seg=8, name=f'pin{z}', axis='X')
        cyl(root, 0.0158, 0.012, (0, 0, -0.07), m=BRASS(), seg=16, bev=0.002, name='butt', axis='Z').scale = (0.85, 1.12, 1)
        ball(root, 0.012, (0, 0, -0.078), scale=(0.9, 1.1, 0.6), m=BRASS(), name='butt_knob')
        box(root, (0.018, 0.04, 0.012), (0, 0.003, 0.05), m=BRASS(), bev=0.002, name='bolster')
        # an S-guard: the front quillon curls up towards the blade, the back one down towards the hand
        tube_along(root, [(0, -0.055, 0.032), (0, -0.05, 0.046), (0, -0.03, 0.05), (0, 0.03, 0.05), (0, 0.05, 0.056), (0, 0.056, 0.07)], 0.0042, BRASS, name='guard')
        ball(root, 0.0062, (0, 0.056, 0.072), m=BRASS(), name='guard_end_front')
        ball(root, 0.0062, (0, -0.055, 0.03), m=BRASS(), name='guard_end_back')
        pts = [(-0.016, 0.056), (0.022, 0.056), (0.027, 0.12), (0.025, 0.2), (0.016, 0.262), (0.0, 0.295), (-0.007, 0.258), (-0.011, 0.228), (-0.016, 0.2)]
        blade(root, pts, 0.0062, ew=0.0055, sharp=[False, True, True, True, True, True, False, False, False])
        box(root, (0.0066, 0.004, 0.11), (0, -0.009, 0.135), m=DARK_STEEL(), bev=0.0, name='fuller')
        return {'muzzle': (0, 0.0, 0.295)}

    def build_scimitar(root, st):
        wrap_grip(root, -0.05, 0.042, 0.0132, LEATHER_DARK, m2=WIRE, n=6, rr=0.0142)
        ball(root, 0.017, (0, -0.006, -0.064), scale=(0.75, 1.35, 0.7), m=BRASS(), name='pommel')
        prism(root, [(-0.03, -0.062), (-0.018, -0.07), (-0.004, -0.06), (-0.02, -0.052)], 0.018, m=BRASS(), bev=0.003, name='pommel_hook')
        box(root, (0.02, 0.12, 0.014), (0, 0, 0.05), m=BRASS(), bev=0.004, name='guard')
        for s in (-1, 1):
            ball(root, 0.011, (0, s * 0.062, 0.054), scale=(1, 1, 1.3), m=BRASS(), name=f'guard_end{s}')
        box(root, (0.016, 0.044, 0.02), (0, 0.004, 0.064), m=BRASS(), bev=0.003, name='langet')
        pts, sharp, tip = curved_outline(0.056, 0.6, 0.12, 0.034, 0.05, n=14, tip=0.9, clip=0.25, belly=0.12)
        blade(root, pts, 0.0062, ew=0.0062, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_energy_sword(root, st):
        g = st.get('glow', 1.0)
        # the hilt: an angular grip in ribbed segments, a heavy emitter block with fins, a power cell
        box(root, (0.024, 0.03, 0.1), (0, 0, -0.008), m=SCI_DARK(), bev=0.004, name='grip')
        for i in range(5):
            box(root, (0.027, 0.033, 0.006), (0, 0, -0.045 + i * 0.019), m=SCI_MID(), bev=0.0015, name=f'rib{i}')
        box(root, (0.03, 0.05, 0.018), (0, 0, -0.068), m=SCI_WHITE(), bev=0.004, name='pommel')
        cyl(root, 0.008, 0.032, (0, 0, -0.068), m=glow('cyan', 3.0 * g), seg=12, name='cell', axis='X')
        box(root, (0.034, 0.07, 0.04), (0, 0.006, 0.062), m=SCI_WHITE(), bev=0.005, name='emitter')
        prism(root, [(-0.036, 0.046), (0.05, 0.046), (0.06, 0.06), (0.04, 0.08), (-0.03, 0.08)], 0.02, m=SCI_MID(), bev=0.002, name='emitter_fin')
        box(root, (0.036, 0.03, 0.008), (0, 0.004, 0.084), m=SCI_DARK(), bev=0.0015, name='emitter_lip')
        # a physical spine along the back of the blade, then a flat single-edged field of light in front of it
        prism(root, [(-0.022, 0.08), (-0.008, 0.08), (-0.005, 0.62), (-0.014, 0.69), (-0.024, 0.6)], 0.011, m=SCI_MID(), bev=0.0015, name='spine')
        for i in range(4):
            z = 0.16 + i * 0.12
            box(root, (0.014, 0.014, 0.012), (0, -0.016, z), m=SCI_WHITE(), bev=0.002, name=f'node{i}')
        field = [(-0.008, 0.086), (0.034, 0.086), (0.04, 0.42), (0.03, 0.6), (0.006, 0.7), (-0.006, 0.66)]
        prism(root, field, 0.0045, m=glow('cyan', 2.6 * g), bev=0.0, name='field_core')
        prism(root, [(0.022, 0.09), (0.036, 0.09), (0.04, 0.42), (0.03, 0.6), (0.006, 0.7), (0.004, 0.66), (0.02, 0.58), (0.028, 0.42)], 0.0055,
              m=glow('cyan', 8.0 * g, core=True), bev=0.0, name='field_edge')
        prism(root, [(y + (0.006 if y > 0 else 0.0), z + (0.008 if z > 0.65 else 0.0)) for y, z in field], 0.011, m=halo_mat('cyan', 0.62, 4.0 * g), bev=0.0,
              name='fx_field_halo')
        return {'muzzle': (0, 0.006, 0.7)}

    def build_great_axe(root, st):
        haft(root, -0.36, 0.76, 0.0165, WOOD_DARK, cap=IRON, grips=((-0.34, -0.1, 7), (-0.05, 0.06, 3)))
        for x in (-0.015, 0.015):
            box(root, (0.004, 0.02, 0.16), (x, 0, 0.5), m=IRON(), bev=0.001, name=f'langet{x}')
        head = empty('head', root, (0, 0, 0.64))
        box(head, (0.04, 0.06, 0.13), (0, 0, 0), m=IRON(), bev=0.006, name='eye')
        pts = [(0.025, -0.055), (0.08, -0.08), (0.13, -0.16), (0.19, -0.2), (0.225, -0.12), (0.245, -0.02), (0.24, 0.08), (0.215, 0.17), (0.17, 0.2),
               (0.12, 0.13), (0.07, 0.07), (0.025, 0.055)]
        blade(head, pts, 0.016, body=IRON, ew=0.014, sharp=[False, False, False, True, True, True, True, True, False, False, False, False], name='bit')
        for z in (-0.035, 0.035):
            box(head, (0.042, 0.062, 0.01), (0, 0, z), m=BRASS(), bev=0.002, name=f'band{z}')
        prism(head, [(-0.03, 0.03), (-0.13, 0.0), (-0.03, -0.03)], 0.02, m=IRON(), bev=0.003, name='back_spike')
        cyl(head, 0.014, 0.09, (0, 0, 0.1), m=IRON(), r2=0.002, seg=12, name='top_spike', axis='Z')
        return {'muzzle': (0, 0.245, 0.62)}

    def build_spiked_club(root, st):
        prof = [(-0.082, 0.0), (-0.08, 0.017), (-0.07, 0.0178), (0.0, 0.0162), (0.1, 0.02), (0.22, 0.03), (0.34, 0.04), (0.44, 0.045), (0.48, 0.04),
                (0.5, 0.025), (0.505, 0.0)]
        lathe(root, prof, WOOD, seg=18, name='club')
        r_at = lambda z: 0.016 + max(0.0, (z - 0.0)) / 0.44 * 0.029
        for z in (0.2, 0.43):
            cyl(root, r_at(z) + 0.003, 0.016, (0, 0, z), m=IRON(), seg=18, bev=0.002, name=f'band{z}', axis='Z')
        spikes_round(root, 0.24, 0.47, r_at, 16, 0.04, 0.0075, IRON, seed=4, name='spike')
        bands(root, -0.065, 0.055, 5, 0.0186, LEATHER, w=0.02, name='wrap')
        return {'muzzle': (0, 0.0, 0.48)}

    def build_glaive(root, st):
        haft(root, -0.42, 1.14, 0.0145, ASH, grips=((-0.06, 0.06, 4), (0.3, 0.44, 4)))
        cyl(root, 0.0155, 0.07, (0, 0, -0.45), m=IRON(), r2=0.004, seg=12, name='butt_spike', axis='Z')
        cyl(root, 0.018, 0.09, (0, 0, 1.15), m=IRON(), r2=0.015, seg=16, bev=0.002, name='socket', axis='Z')
        for x in (-0.014, 0.014):
            box(root, (0.004, 0.018, 0.18), (x, 0, 1.06), m=IRON(), bev=0.001, name=f'langet{x}')
        pts = [(-0.02, 1.19), (0.032, 1.19), (0.05, 1.29), (0.058, 1.4), (0.046, 1.5), (0.018, 1.58), (-0.006, 1.62), (-0.014, 1.55), (-0.02, 1.4)]
        blade(root, pts, 0.008, body=BLADE, ew=0.008, sharp=[False, True, True, True, True, True, True, False, False])
        flat_plate(root, [(-0.016, 1.25), (-0.085, 1.23), (-0.1, 1.2), (-0.07, 1.24), (-0.016, 1.29)], 0.009, IRON, name='back_hook')
        box(root, (0.009, 0.006, 0.2), (0, -0.006, 1.34), m=DARK_STEEL(), bev=0.0, name='fuller')
        return {'muzzle': (0, -0.006, 1.62)}

    def build_brass_knuckles(root, st):
        """The palm bar the fist closes round; the finger rings are added round the fingers once the
        hand has gripped (see knuckle_rings), or in a row for the pickup."""
        lathe(root, [(-0.05, 0.0), (-0.048, 0.008), (-0.04, 0.0105), (0.04, 0.0105), (0.048, 0.008), (0.05, 0.0)], BRASS, seg=14, name='palm_bar')
        if st.get('frame') == 'pickup':
            for i in range(4):
                z = 0.033 - i * 0.022
                M.torus(root, 0.0128, 0.0042, (0, 0.03, z), (90, 0, 0), m=BRASS(), seg=20, seg2=8, name=f'ring{i}')
                ball(root, 0.006, (0, 0.047, z), scale=(1, 1.2, 1), m=BRASS(), name=f'stud{i}')
            tube_along(root, [(0, 0.044, 0.045), (0, 0.045, -0.034)], 0.0055, BRASS, name='ridge')
            for z in (0.045, -0.045):
                tube_along(root, [(0, 0.0, z), (0, 0.02, z * 1.05), (0, 0.032, z * 0.9)], 0.005, BRASS, name=f'strut{z}')
        return {'muzzle': (0, 0.05, 0.0), 'after_hand': knuckle_rings}

    def knuckle_rings(root, hand, parts):
        """Rings round the first segment of each finger, joined by a ridge across the knuckles, and struts to the palm bar."""
        tops = []
        for i in range(4):
            fr = hand.finger_frames(i)
            L0, r = M.FINGERS[i][2][0], M.FINGERS[i][3]
            F = hand.M @ fr[0] @ M._tr(0, L0 * 0.42, 0)
            e = empty(f'ring_at{i}', root)
            e.matrix_basis = F @ Matrix.Rotation(R(-90), 4, 'X')
            M.torus(e, r + 0.0042, 0.0036, m=BRASS(), seg=20, seg2=8, name=f'ring{i}')
            top = F @ Vector((0, 0, r + 0.0062))
            tops.append(top)
            ball(root, 0.0062, tuple(F @ Vector((0, 0, r + 0.0075))), scale=(1, 1, 1), m=BRASS(), name=f'stud{i}')
        tube_along(root, [tuple(p) for p in tops], 0.0046, BRASS, name='ridge')
        for a, b in ((tops[0], (0, 0, 0.046)), (tops[3], (0, 0, -0.046))):
            tube_along(root, [tuple(a), tuple((Vector(a) + Vector(b)) / 2 + Vector((0.0, 0.006, 0))), b], 0.004, BRASS, name='strut')
        parts['muzzle'] = tuple((tops[1] + tops[2]) / 2)

    def chain_loop(parent, pts_yz, x, phase, blur, pitch=0.017, m=None, name='chain'):
        """Cutter teeth round a closed path [(y, z)] at x: each tooth a small block with a hook
        out of the path, every other one on the other side. blur: a smeared grey band instead."""
        n = len(pts_yz)
        segs = []
        total = 0.0
        for i in range(n):
            a, b = Vector((0, *pts_yz[i])), Vector((0, *pts_yz[(i + 1) % n]))
            segs.append((a, b, total))
            total += (b - a).length
        if blur:
            prism(parent, pts_yz, 0.0105, loc=(x, 0, 0), m=mat('mel_chain_blur', (0.32, 0.32, 0.33), 0.6, 0.55), bev=0.0, name=f'fx_{name}_blur')
            return
        k = 0
        s = (phase % 1.0) * pitch
        while s < total:
            for a, b, s0 in segs:
                L = (b - a).length
                if s0 <= s < s0 + L:
                    d = (b - a).normalized()
                    p = a + d * (s - s0)
                    nrm = Vector((0, d.z, -d.y))  # outwards for a counter-clockwise path
                    ang = math.degrees(math.atan2(d.z, d.y))
                    side = 0.0026 if k % 2 else -0.0026
                    box(parent, (0.004, 0.009, 0.004), (x + side, p.y + nrm.y * 0.003, p.z + nrm.z * 0.003), (ang, 0, 0), m or STEEL(), bev=0.0006,
                        name=f'{name}_link{k}')
                    hook = p + nrm * 0.0058 - d * 0.0015
                    box(parent, (0.0042, 0.006, 0.0042), (x + side, hook.y, hook.z), (ang + 20, 0, 0), m or STEEL(), bev=0.0006, name=f'{name}_tooth{k}')
                    break
            s += pitch
            k += 1

    def starter_cord(root, parts, st, exit_pt, rest_pt, pulled_pt):
        """The pull-start handle: docked at rest_pt, pulled out towards pulled_pt by st['cord'] (0..1),
        with the cord from the housing's exit."""
        c = st.get('cord', 0.0)
        p = Vector(rest_pt).lerp(Vector(pulled_pt), c)
        grip = empty('starter', root, tuple(p))
        cyl(grip, 0.011, 0.07, (0, 0, 0), m=RUBBER(), seg=12, bev=0.002, name='starter_grip', axis='Z')
        if c > 0.02:
            rod(root, exit_pt, tuple(p - (p - Vector(exit_pt)).normalized() * 0.004), 0.0018, m=CORD(), seg=6, name='starter_cord')
        parts['starter'] = grip
        return grip

    def build_chainsaw(root, st):
        return chainsaw_kit(root, st)

    def chainsaw_kit(root, st, s=1.0, cover=None, bar_len=0.55, twin=False, chain_glow=None, case=None, handle_m=None, name='saw'):
        """A petrol chainsaw built along +Y (the bar forwards), +Z up: the right hand's rear grip at
        the origin, the left hand's front handle arching over the engine. s scales all but the rear
        grip's place; bar_len is the bar's length out of the engine; twin: two bars side by side;
        chain_glow: an FX colour for a glowing (energy) chain."""
        on = st.get('on', False)
        cover = cover or ORANGE
        case = case or PLASTIC_GREY
        hm = handle_m or BLACKENED
        b = empty(name, root, (0, 0, 0))
        b.scale = (s, s, s)
        # rear handle: the grip, a loop under it for the fingers, the trigger
        cyl(b, 0.0145, 0.15, (0, -0.005, 0), m=case(), seg=16, bev=0.003, name='rear_grip', axis='Y').scale = (0.9, 1, 1.1)
        tube_along(b, [(0, -0.075, 0.0), (0, -0.09, -0.02), (0, -0.085, -0.055), (0, -0.06, -0.07), (0, 0.08, -0.07)], 0.011, case, name='rear_loop')
        prism(b, [(0.02, -0.014), (0.04, -0.012), (0.036, -0.03), (0.024, -0.03)], 0.008, m=BLACKENED(), bev=0.001, name='trigger')
        box(b, (0.03, 0.03, 0.03), (0, 0.075, -0.035), m=case(), bev=0.006, name='handle_root')
        # the engine: the top cover over a dark crankcase, cooling fins, the air filter cover
        box(b, (0.13, 0.27, 0.09), (0, 0.205, -0.045), m=case(), bev=0.01, name='crankcase')
        box(b, (0.128, 0.25, 0.085), (0, 0.2, 0.035), m=cover(), bev=0.016, name='top_cover')
        box(b, (0.09, 0.08, 0.03), (0.0, 0.11, 0.08), m=cover(), bev=0.01, name='filter_cover')
        for i in range(5):
            box(b, (0.06, 0.004, 0.012), (0.0, 0.085 + i * 0.012, 0.098), m=case(), bev=0.001, name=f'vent{i}')
        for i in range(4):
            box(b, (0.004, 0.06, 0.05), (-0.066, 0.27 + i * 0.01, 0.0), m=case(), bev=0.001, name=f'fin{i}')
        cyl(b, 0.012, 0.012, (-0.03, 0.27, 0.083), m=BLACKENED(), seg=14, bev=0.002, name='fuel_cap', axis='Z')
        cyl(b, 0.009, 0.012, (0.035, 0.27, 0.083), m=case(), seg=12, bev=0.002, name='oil_cap', axis='Z')
        box(b, (0.012, 0.014, 0.02), (0.04, 0.07, 0.07), m=BLACKENED(), bev=0.002, name='choke')
        # the recoil starter on the left side
        cyl(b, 0.052, 0.018, (-0.072, 0.19, -0.005), m=case(), seg=24, bev=0.004, name='starter_housing', axis='X')
        for i in range(6):
            box(b, (0.004, 0.07, 0.004), (-0.082, 0.19, -0.02 + i * 0.007), m=BLACKENED(), bev=0.0, name=f'starter_slot{i}')
        # the front handle arching over the top, the chain brake guard before it
        tube_along(b, [(-0.072, 0.175, -0.06), (-0.075, 0.175, 0.07), (-0.06, 0.175, 0.13), (-0.03, 0.175, 0.145), (0.03, 0.175, 0.145),
                       (0.06, 0.175, 0.12), (0.068, 0.175, 0.08)], 0.0115, hm, name='front_handle')
        prism(b, [(0.25, 0.06), (0.285, 0.06), (0.262, 0.145), (0.24, 0.145)], 0.11, m=BLACKENED(), bev=0.003, name='brake_guard')
        # the muffler at the front, the clutch cover on the right, the bar and chain
        box(b, (0.05, 0.03, 0.05), (0.03, 0.34, 0.0), m=GALV(), bev=0.006, name='muffler')
        box(b, (0.04, 0.004, 0.012), (0.03, 0.356, 0.0), m=BORE(), bev=0.0, name='exhaust')
        box(b, (0.03, 0.12, 0.08), (0.06, 0.3, -0.03), m=case(), bev=0.01, name='clutch_cover')
        for i in range(2):
            cyl(b, 0.007, 0.01, (0.078, 0.29 + i * 0.03, -0.03), m=GALV(), seg=10, name=f'bar_nut{i}', axis='X')
        e = 0.3 + bar_len
        bar = [(0.3, -0.03), (e - 0.032, -0.02), (e - 0.012, -0.016), (e, 0.0), (e - 0.006, 0.014), (e - 0.022, 0.024), (0.3, 0.034)]
        path = [(0.3, -0.033), (e - 0.032, -0.023), (e - 0.01, -0.018), (e + 0.004, 0.0), (e - 0.002, 0.017), (e - 0.02, 0.027), (0.3, 0.037)]
        cm = glow(chain_glow, 6.0, core=True) if (chain_glow and on) else None
        for k, x in enumerate((0.046, -0.02) if twin else (0.046,)):
            prism(b, bar, 0.006, loc=(x, 0, 0.0), m=DARK_STEEL(), bev=0.0008, name=f'bar{k}')
            prism(b, inset(bar, 0.005), 0.0066, loc=(x, 0, 0.0), m=GALV() if not chain_glow else SCI_DARK(), bev=0.0, name=f'bar_face{k}')
            if chain_glow and on and st.get('blur'):
                prism(b, path, 0.0105, loc=(x, 0, 0), m=glow(chain_glow, 5.0), bev=0.0, name=f'fx_chain_glow{k}')
            else:
                chain_loop(b, path, x, st.get('phase', 0.0) + k * 0.3, st.get('blur', False), m=cm, name=f'chain{k}')
            if chain_glow and on:
                prism(b, [(y, z * 1.6) for y, z in path], 0.02, loc=(x, 0, 0), m=halo_mat(chain_glow, 0.3, 2.5), bev=0.0, name=f'fx_chain_halo{k}')
        parts = {'muzzle': tuple(Vector((0.046, e, 0.0)) * s), 'exhaust': (0.03 * s, 0.37 * s, 0.0), 'body': b}
        sv = lambda v: tuple(Vector(v) * s)
        starter_cord(root, parts, st, sv((-0.084, 0.16, 0.04)), sv((-0.088, 0.155, 0.05)), (-0.36, -0.02, 0.17))
        if st.get('smoke'):
            puff(b, (0.03, 0.4, 0.01), 0.03 * st['smoke'], seed=3 + int(st['smoke'] * 10))
        if st.get('sparks') is not None:
            spark_star(b, (0.046, 0.3 + bar_len * 0.75, -0.035), 0.08, seed=5 + st['sparks'])
        if on:
            box(b, (0.008, 0.008, 0.004), (0.04, 0.06, 0.082), m=glow('green', 4.0), bev=0.0, name='run_lamp')
        return parts

    def build_fighting_knife(root, st):
        oval(root, -0.058, 0.042, 0.0132, RUBBER, sx=0.85, sy=1.12)
        for i in range(4):
            cyl(root, 0.0142, 0.007, (0, 0, -0.04 + i * 0.022), m=POLY(), seg=14, name=f'ridge{i}', axis='Z').scale = (0.85, 1.12, 1)
        box(root, (0.02, 0.064, 0.009), (0, 0.002, 0.048), m=BLACKENED(), bev=0.002, name='guard')
        box(root, (0.022, 0.03, 0.018), (0, 0, -0.064), m=BLACKENED(), bev=0.004, name='pommel')
        pts = [(-0.013, 0.053), (0.016, 0.053), (0.019, 0.12), (0.014, 0.18), (0.0, 0.22), (-0.009, 0.19), (-0.013, 0.16)]
        blade(root, pts, 0.0056, ew=0.0048, sharp=[False, True, True, True, True, False, False])
        return {'muzzle': (0, 0.0, 0.22)}

    LENS = lambda: M.see_through('mel_lens', (0.55, 0.7, 0.72), 0.7, rough=0.05)
    GLASS_GREEN = lambda: M.see_through('mel_glass_green', (0.12, 0.42, 0.18), 0.82, rough=0.06)
    GLASS_PALE = lambda: M.see_through('mel_glass_pale', (0.55, 0.72, 0.7), 0.72, rough=0.04)
    HORN = lambda: mat('mel_horn', (0.05, 0.04, 0.035), 0.0, 0.35)
    NICKEL = lambda: mat('mel_nickel', (0.62, 0.62, 0.6), 1.0, 0.22)
    AMBER = lambda: M.see_through('mel_amber', (0.85, 0.45, 0.05), 0.9, rough=0.2)

    def screws(parent, pts, r, m, x=0.0, name='screw'):
        for k, (y, z) in enumerate(pts):
            cyl(parent, r, abs(x) * 2 + 0.002 if x else 0.024, (0, y, z), m=m(), seg=10, name=f'{name}{k}', axis='X')

    def build_survival_knife(root, st):
        cyl(root, 0.0135, 0.1, (0, 0, -0.008), m=BLACKENED(), seg=16, bev=0.002, name='tube', axis='Z')
        bands(root, -0.05, 0.034, 8, 0.0146, OLIVE, w=0.0075, name='cord')
        cyl(root, 0.0165, 0.016, (0, 0, -0.066), m=BLACKENED(), seg=18, bev=0.003, name='cap', axis='Z')
        ball(root, 0.011, (0, 0, -0.074), scale=(1, 1, 0.45), m=LENS(), name='compass')
        box(root, (0.012, 0.092, 0.008), (0, 0, 0.048), m=BLACKENED(), bev=0.002, name='guard')
        for s in (-1, 1):
            cyl(root, 0.004, 0.02, (0, s * 0.052, 0.048), m=BLACKENED(), r2=0.0015, seg=8, name=f'guard_tip{s}', axis='Y').rotation_euler = (0, 0, R(90 - 90 * s))
        pts = [(-0.014, 0.052), (0.017, 0.052), (0.02, 0.12), (0.017, 0.18), (0.008, 0.215), (-0.004, 0.235), (-0.009, 0.21), (-0.014, 0.17)]
        blade(root, pts, 0.0058, ew=0.005, sharp=[False, True, True, True, True, True, False, False])
        for i in range(9):
            z = 0.068 + i * 0.011
            prism(root, [(-0.013, z), (-0.0195, z + 0.0055), (-0.013, z + 0.011)], 0.005, m=BLADE(), bev=0, name=f'saw{i}')
        return {'muzzle': (0, -0.004, 0.235)}

    def build_kukri(root, st):
        lathe(root, [(-0.075, 0.0), (-0.074, 0.02), (-0.066, 0.021), (-0.055, 0.015), (-0.02, 0.0135), (0.01, 0.0148), (0.035, 0.0138), (0.042, 0.016),
                     (0.05, 0.0), ], WOOD_RED, seg=16, name='handle')
        for z in (-0.03, 0.012):
            cyl(root, 0.0158, 0.004, (0, 0, z), m=BRASS(), seg=16, name=f'ring{z}', axis='Z')
        cyl(root, 0.022, 0.004, (0, 0, -0.075), m=BRASS(), seg=16, name='butt_plate', axis='Z')
        box(root, (0.018, 0.034, 0.012), (0, 0.002, 0.054), m=BRASS(), bev=0.002, name='bolster')
        ang = lambda t: 30 * min(1.0, t * 1.6) ** 1.4
        pts, sharp, tip = bent_outline(0.058, 0.26, ang, lambda t: 0.014 + 0.02 * math.sin(math.pi * min(1, t * 1.2) * 0.85), lambda t: 0.012 - 0.003 * t,
                                       n=14, tip=0.035, tip_off=-0.002)
        blade(root, pts, 0.0072, ew=0.0058, sharp=sharp)
        prism(root, [(0.012, 0.064), (0.02, 0.07), (0.014, 0.076)], 0.0076, m=BORE(), bev=0, name='notch')
        return {'muzzle': (0, tip[0], tip[1])}

    def build_karambit(root, st):
        """Held with the little finger in the ring under the fist, the hooked blade rising out of the
        thumb side and curling forwards like a claw (the edge on the inside of the curve)."""
        prism(root, [(-0.016, -0.048), (0.014, -0.05), (0.016, 0.0), (0.014, 0.04), (-0.014, 0.042), (-0.016, 0.0)], 0.022, m=POLY(), bev=0.004, name='grip')
        for z in (-0.034, -0.012, 0.01, 0.03):
            box(root, (0.024, 0.006, 0.006), (0, 0.015, z), m=BLACKENED(), bev=0.001, name=f'finger_groove{z}')
        screws(root, [(0.0, -0.03), (0.0, 0.025)], 0.0035, NICKEL)
        M.torus(root, 0.016, 0.0042, (0, -0.002, -0.068), (0, 90, 0), m=BLACKENED(), seg=24, seg2=8, name='ring')
        box(root, (0.008, 0.02, 0.02), (0, 0, -0.052), m=BLACKENED(), bev=0.002, name='ring_neck')
        ang = lambda t: 75 * t ** 1.3
        pts, sharp, tip = bent_outline(0.04, 0.15, ang, lambda t: 0.012 * (1 - t) + 0.004, lambda t: 0.012 * (1 - 0.6 * t), n=14, tip=0.02, tip_off=0.0)
        blade(root, pts, 0.0055, ew=0.0045, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_butterfly_knife(root, st):
        """Two slotted handles on pivots either side of the blade's tang; inspect1 shows one swung open."""
        open_ = st.get('frame') == 'inspect1'
        for s in (-1, 1):
            piv = empty(f'handle_pivot{s}', root, (s * 0.0062, 0, 0.045))
            if open_ and s == -1:
                piv.rotation_euler = (R(150), 0, 0)
            box(piv, (0.006, 0.026, 0.11), (0, 0, -0.055), m=NICKEL(), bev=0.0018, name=f'handle{s}')
            for i in range(4):
                box(piv, (0.0062, 0.012, 0.012), (0, 0, -0.088 + i * 0.022), m=BORE(), bev=0.0, name=f'slot{s}{i}')
            cyl(piv, 0.004, 0.004, (s * 0.003, 0, 0), m=BRASS(), seg=10, name=f'pivot_pin{s}', axis='X')
        if not open_:
            box(root, (0.016, 0.006, 0.02), (0, -0.012, -0.068), m=NICKEL(), bev=0.001, name='latch')
        box(root, (0.0035, 0.024, 0.06), (0, 0, 0.02), m=BLADE(), bev=0.0, name='tang')
        pts = [(-0.011, 0.05), (0.012, 0.05), (0.014, 0.12), (0.01, 0.165), (0.0, 0.19), (-0.006, 0.17), (-0.008, 0.15), (-0.011, 0.13)]
        blade(root, pts, 0.0045, ew=0.004, sharp=[False, True, True, True, True, False, False, False])
        return {'muzzle': (0, 0.0, 0.19)}

    def build_switchblade(root, st):
        prism(root, [(-0.014, -0.064), (0.012, -0.066), (0.016, 0.04), (-0.012, 0.044)], 0.017, m=HORN(), bev=0.004, name='scales')
        for z, h in ((-0.068, 0.012), (0.044, 0.016)):
            box(root, (0.018, 0.03, h), (0, 0.0, z), m=NICKEL(), bev=0.003, name=f'bolster{z}')
        cyl(root, 0.0042, 0.006, (0.0095, 0.004, 0.018), m=NICKEL(), seg=12, name='button', axis='X')
        screws(root, [(0.0, -0.045), (0.0, 0.0)], 0.0028, NICKEL)
        pts = [(-0.009, 0.052), (0.01, 0.052), (0.012, 0.13), (0.008, 0.175), (0.0, 0.2), (-0.007, 0.175), (-0.009, 0.14)]
        blade(root, pts, 0.0042, ew=0.0038, sharp=[False, True, True, True, True, True, False])
        return {'muzzle': (0, 0.0, 0.2)}

    def build_stiletto(root, st):
        lathe(root, [(-0.07, 0.0), (-0.068, 0.011), (-0.058, 0.0125), (-0.04, 0.0118), (-0.02, 0.013), (0.0, 0.0122), (0.02, 0.013), (0.038, 0.0118),
                     (0.044, 0.0)], HORN, seg=14, name='grip')
        ball(root, 0.013, (0, 0, -0.074), m=NICKEL(), name='pommel')
        box(root, (0.01, 0.09, 0.008), (0, 0, 0.047), m=NICKEL(), bev=0.002, name='guard')
        for s in (-1, 1):
            ball(root, 0.0062, (0, s * 0.047, 0.047), m=NICKEL(), name=f'guard_ball{s}')
        cyl(root, 0.007, 0.014, (0, 0, 0.056), m=NICKEL(), seg=12, name='ferrule', axis='Z')
        blade(root, [(-0.008, 0.062), (0.008, 0.062), (0.0, 0.29)], 0.0065, ew=0.0028, sharp=[False, True, True])
        box(root, (0.0072, 0.002, 0.17), (0, 0, 0.15), m=DARK_STEEL(), bev=0.0, name='ridge')
        return {'muzzle': (0, 0.0, 0.29)}

    def tsuba(parent, z, r, m, holes=True, sx=0.8, name='tsuba'):
        cyl(parent, r, 0.006, (0, 0.004, z), m=m(), seg=28, bev=0.0015, name=name, axis='Z').scale = (sx, 1, 1)
        if holes:
            for s in (-1, 1):
                cyl(parent, r * 0.18, 0.0065, (0, 0.004 + s * r * 0.55, z), m=BORE(), seg=10, name=f'{name}_hole{s}', axis='Z')

    def jp_hilt(root, z0, z1, r, wrap=CORD_BLACK, n=None, kashira=BLACKENED):
        """A Japanese hilt: a criss-cross cord wrap, a pommel cap, a collar under the guard."""
        cross_wrap(root, z0, z1, r, wrap, n or max(3, int((z1 - z0) / 0.026)))
        cyl(root, r * 1.05, 0.014, (0, 0, z0 - 0.006), m=kashira(), seg=16, bev=0.003, name='kashira', axis='Z').scale = (0.82, 1.12, 1)
        cyl(root, r * 1.08, 0.012, (0, 0, z1 + 0.004), m=BRASS(), seg=16, bev=0.002, name='fuchi', axis='Z').scale = (0.82, 1.12, 1)

    def jp_blade(root, z0, L, bend, w, n=16, name='blade', t=0.0062):
        ang = lambda u: -bend * u
        pts, sharp, tip = bent_outline(z0, L, ang, lambda u: w * 0.5 - 0.0015 * u, lambda u: w * 0.5 - 0.002 * u, n=n, tip=w * 0.9, tip_off=-w * 0.32,
                                       false_edge=0.0)
        blade(root, pts, t, ew=w * 0.28, sharp=sharp, name=name)
        box(root, (t * 1.3, w * 0.7, 0.026), (0, -0.0005, z0 + 0.012), m=BRASS(), bev=0.002, name='habaki')
        return tip

    def build_tanto(root, st):
        jp_hilt(root, -0.062, 0.04, 0.0128, CORD_BLACK, n=4)
        tsuba(root, 0.05, 0.026, DARK_STEEL, holes=False)
        tip = jp_blade(root, 0.054, 0.19, 5, 0.026, n=10)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_cleaver(root, st):
        oval(root, -0.072, 0.044, 0.0128, WOOD_DARK, sx=0.82, sy=1.15)
        screws(root, [(0.0, -0.05), (0.0, -0.012), (0.0, 0.026)], 0.0032, NICKEL)
        box(root, (0.012, 0.022, 0.018), (0, 0.0, 0.05), m=STEEL(), bev=0.002, name='bolster')
        pts = [(-0.014, 0.056), (0.082, 0.05), (0.086, 0.15), (0.082, 0.24), (-0.012, 0.248)]
        blade(root, pts, 0.0058, ew=0.007, sharp=[False, True, True, False, False], body=STEEL)
        cyl(root, 0.007, 0.0062, (0, 0.0, 0.226), m=BORE(), seg=14, name='hang_hole', axis='X')
        return {'muzzle': (0, 0.084, 0.2)}

    def build_bayonet(root, st):
        prism(root, [(-0.014, -0.058), (0.013, -0.058), (0.015, 0.04), (-0.013, 0.04)], 0.019, m=WOOD(), bev=0.004, name='grips')
        for i in range(6):
            box(root, (0.0195, 0.022, 0.0022), (0, 0.001, -0.045 + i * 0.016), m=WOOD_DARK(), bev=0.0, name=f'groove{i}')
        box(root, (0.016, 0.03, 0.026), (0, 0, -0.07), m=GALV(), bev=0.003, name='pommel')
        box(root, (0.006, 0.006, 0.03), (0, 0.016, -0.07), m=BORE(), bev=0.0, name='lock_slot')
        cyl(root, 0.0045, 0.006, (0.0085, -0.006, -0.07), m=GALV(), seg=10, name='release', axis='X')
        box(root, (0.014, 0.05, 0.012), (0, -0.008, 0.047), m=GALV(), bev=0.002, name='guard')
        M.torus(root, 0.0105, 0.0032, (0, -0.032, 0.047), (0, 0, 0), m=GALV(), seg=20, seg2=8, name='muzzle_ring')
        pts = [(-0.013, 0.054), (0.015, 0.054), (0.017, 0.15), (0.012, 0.215), (0.0, 0.245), (-0.006, 0.22), (-0.01, 0.2), (-0.013, 0.17)]
        blade(root, pts, 0.0058, ew=0.0048, sharp=[False, True, True, True, True, True, False, False], body=DARK_STEEL)
        box(root, (0.0062, 0.006, 0.12), (0, -0.002, 0.13), m=BLACKENED(), bev=0.0, name='fuller')
        return {'muzzle': (0, 0.0, 0.245)}

    def build_trench_knife(root, st):
        oval(root, -0.056, 0.042, 0.0125, WOOD_DARK, sx=0.9, sy=1.05)
        box(root, (0.022, 0.03, 0.014), (0, 0.004, 0.048), m=BRONZE(), bev=0.002, name='guard')
        cyl(root, 0.016, 0.016, (0, 0, -0.064), m=BRONZE(), r2=0.011, seg=12, name='skull_crusher', axis='Z')
        # the knuckle guard over the fingers, studded
        bow = [(0, 0.012, 0.05), (0, 0.036, 0.048), (0, 0.046, 0.03), (0, 0.048, -0.01), (0, 0.046, -0.045), (0, 0.032, -0.064), (0, 0.01, -0.066)]
        tube_along(root, bow, 0.0052, BRONZE, name='knuckle_bow')
        prism(root, [(0.032, 0.046), (0.05, 0.034), (0.052, -0.048), (0.034, -0.062), (0.03, -0.04), (0.04, 0.0), (0.03, 0.04)], 0.012, m=BRONZE(), bev=0.002,
              name='knuckle_plate')
        for z in (0.026, 0.0, -0.026):
            M.flat(cyl(root, 0.0062, 0.012, (0, 0.058, z), m=BRONZE(), r2=0.0012, seg=4, name=f'stud{z}', axis='Y'))
        blade(root, [(-0.011, 0.054), (0.011, 0.054), (0.009, 0.15), (0.0, 0.215), (-0.009, 0.15)], 0.0068, ew=0.004, sharp=[False, True, True, True, True],
              body=DARK_STEEL)
        box(root, (0.0072, 0.002, 0.13), (0, 0, 0.12), m=BLADE(), bev=0.0, name='ridge')
        return {'muzzle': (0, 0.0, 0.215)}

    def build_throwing_knife(root, st):
        flat_plate(root, [(-0.012, -0.075), (0.012, -0.075), (0.014, 0.045), (-0.012, 0.045)], 0.0042, DARK_STEEL, name='tang')
        bands(root, -0.065, 0.035, 9, 0.0115, CORD_BLACK, sx=0.55, sy=1.25, w=0.0085, name='cord')
        cyl(root, 0.0055, 0.0045, (0, 0, -0.072), m=BORE(), seg=12, name='hole', axis='X')
        pts = [(-0.012, 0.045), (0.014, 0.045), (0.016, 0.12), (0.009, 0.165), (0.0, 0.19), (-0.008, 0.165), (-0.012, 0.12)]
        blade(root, pts, 0.0042, ew=0.0042, sharp=[False, True, True, True, True, True, False], body=DARK_STEEL)
        return {'muzzle': (0, 0.0, 0.19)}

    def build_serrated_knife(root, st):
        oval(root, -0.06, 0.042, 0.0135, OLIVE, sx=0.84, sy=1.12)
        for i in range(4):
            box(root, (0.024, 0.005, 0.006), (0, 0.016, -0.04 + i * 0.02), m=RUBBER(), bev=0.001, name=f'finger{i}')
        box(root, (0.024, 0.03, 0.016), (0, 0, -0.066), m=RUBBER(), bev=0.004, name='pommel')
        box(root, (0.018, 0.05, 0.01), (0, 0.004, 0.047), m=BLACKENED(), bev=0.002, name='guard')
        pts = [(-0.014, 0.052), (0.019, 0.052), (0.021, 0.13), (0.015, 0.19), (0.0, 0.225), (-0.008, 0.2), (-0.014, 0.16)]
        blade(root, pts, 0.0058, ew=0.005, sharp=[False, True, True, True, True, False, False], body=BLADE)
        for i in range(14):
            z = 0.062 + i * 0.0092
            yy = 0.019 + 0.002 * math.sin(i) - (0.004 if z > 0.15 else 0) - (0.006 if z > 0.18 else 0)
            cyl(root, 0.0032, 0.0066, (0, yy + 0.0012, z), m=DARK_STEEL(), seg=10, name=f'scallop{i}', axis='X')
        return {'muzzle': (0, 0.0, 0.225)}

    def build_boot_knife(root, st):
        prism(root, [(-0.011, -0.05), (0.011, -0.05), (0.013, 0.036), (-0.011, 0.038)], 0.016, m=POLY(), bev=0.004, name='scales')
        screws(root, [(0.0, -0.034), (0.0, -0.006), (0.0, 0.022)], 0.0028, NICKEL)
        box(root, (0.014, 0.044, 0.008), (0, 0, 0.042), m=BLACKENED(), bev=0.002, name='guard')
        cyl(root, 0.006, 0.016, (0, 0, -0.056), m=BORE(), seg=12, name='lanyard', axis='X')
        blade(root, [(-0.012, 0.046), (0.012, 0.046), (0.01, 0.12), (0.0, 0.16), (-0.01, 0.12)], 0.005, ew=0.0042, sharp=[False, True, True, True, True],
              body=BLACKENED)
        return {'muzzle': (0, 0.0, 0.16)}

    def build_kitchen_knife(root, st):
        prism(root, [(-0.012, -0.072), (0.012, -0.074), (0.015, 0.04), (-0.012, 0.044)], 0.018, m=POLY(), bev=0.005, name='scales')
        screws(root, [(0.0, -0.05), (0.0, -0.016), (0.0, 0.018)], 0.0032, NICKEL)
        box(root, (0.012, 0.026, 0.012), (0, 0.0, 0.05), m=STEEL(), bev=0.003, name='bolster')
        pts = [(-0.012, 0.056), (0.04, 0.056), (0.041, 0.12), (0.033, 0.19), (0.016, 0.245), (-0.006, 0.272), (-0.012, 0.2)]
        blade(root, pts, 0.0042, ew=0.007, sharp=[False, True, True, True, True, False, False], body=STEEL)
        return {'muzzle': (0, -0.006, 0.272)}

    def build_seax(root, st):
        lathe(root, [(-0.1, 0.0), (-0.098, 0.014), (-0.08, 0.0155), (-0.02, 0.014), (0.03, 0.0155), (0.046, 0.0)], WOOD_DARK, seg=14, name='grip')
        for z in (-0.096, 0.04):
            cyl(root, 0.0172, 0.012, (0, 0, z), m=BRONZE(), seg=14, bev=0.002, name=f'ferrule{z}', axis='Z')
        pts = [(-0.014, 0.052), (0.02, 0.052), (0.022, 0.16), (0.02, 0.26), (0.006, 0.32), (-0.004, 0.33), (-0.017, 0.24), (-0.016, 0.12)]
        blade(root, pts, 0.0072, ew=0.0058, sharp=[False, True, True, True, True, True, False, False])
        for i in range(5):
            box(root, (0.0076, 0.003, 0.014), (0, -0.008, 0.08 + i * 0.03), m=BRONZE(), bev=0.0, name=f'inlay{i}')
        return {'muzzle': (0, -0.004, 0.33)}

    def build_kris(root, st):
        # a bent wooden hilt, the wide asymmetric guard, the wavy double-edged blade
        lathe(root, [(-0.06, 0.0), (-0.058, 0.013), (-0.04, 0.0155), (-0.01, 0.0135), (0.02, 0.0125), (0.038, 0.012), (0.044, 0.0)], WOOD_RED, seg=14, name='grip')
        prism(root, [(-0.012, -0.066), (0.024, -0.072), (0.03, -0.058), (0.014, -0.05), (-0.01, -0.052)], 0.022, m=WOOD_RED(), bev=0.004, name='hilt_head')
        cyl(root, 0.0142, 0.01, (0, 0, 0.046), m=GOLD(), seg=14, bev=0.002, name='cup', axis='Z')
        flat_plate(root, [(-0.022, 0.05), (0.048, 0.048), (0.05, 0.058), (0.012, 0.068), (-0.018, 0.064)], 0.012, DARK_STEEL, name='ganja')
        n, L = 30, 0.27
        edge, back = [], []
        for i in range(n + 1):
            t = i / n
            z = 0.06 + L * t
            yc = 0.008 * math.sin(t * math.pi * 7) * (1 - t * 0.6)
            w = 0.018 * (1 - t) + 0.003 + (0.008 if t < 0.12 else 0.0) * (1 - t / 0.12)
            edge.append((yc + w, z))
            back.append((yc - w * 0.9, z))
        pts = edge + [(0.0, 0.06 + L + 0.02)] + back[::-1]
        blade(root, pts, 0.0058, ew=0.004, sharp=[True] * (len(pts) - 1) + [False], body=DARK_STEEL)
        return {'muzzle': (0, 0.0, 0.06 + L + 0.02)}

    def build_magic_dagger(root, st):
        g = st.get('glow', 1.0)
        wrap_grip(root, -0.05, 0.04, 0.0125, LEATHER_DARK, m2=GOLD, n=5, rr=0.0134)
        crystal_tip(root, (0, 0, -0.072), 0.016, 0.04, glow('violet', 1.3 * g), name='pommel_gem')
        wings = [(-0.06, 0.06), (-0.045, 0.04), (-0.012, 0.046), (0.012, 0.046), (0.045, 0.04), (0.06, 0.06), (0.03, 0.054), (0.0, 0.062), (-0.03, 0.054)]
        flat_plate(root, wings, 0.016, GOLD, name='guard')
        ball(root, 0.008, (0, 0, 0.056), m=glow('violet', 4.0 * g, core=True), name='guard_gem')
        blade(root, [(-0.016, 0.062), (0.016, 0.062), (0.012, 0.2), (0.0, 0.26), (-0.012, 0.2)], 0.0058, ew=0.0045, sharp=[False, True, True, True, True],
              body=DARK_STEEL)
        for i in range(5):
            box(root, (0.0064, 0.006, 0.014), (0, 0.0, 0.085 + i * 0.026), m=glow('violet', 5.0 * g, core=True), bev=0.0, name=f'rune{i}')
        return {'muzzle': (0, 0.0, 0.26)}

    def crystal_tip(parent, loc, r, length, m, rot=(0, 0, 0), name='crystal'):
        """A six-sided crystal along local Z, pointed at both ends."""
        e = empty(name, parent, loc, rot)
        M.flat(cyl(e, r, length * 0.5, (0, 0, 0), m=m, seg=6, name=f'{name}_body', axis='Z'))
        M.flat(cyl(e, r, length * 0.25, (0, 0, -length * 0.375), m=m, r2=0.0005, seg=6, name=f'{name}_low', axis='Z')).rotation_euler = (R(180), 0, 0)
        M.flat(cyl(e, r, length * 0.25, (0, 0, length * 0.375), m=m, r2=0.0005, seg=6, name=f'{name}_high', axis='Z'))
        return e

    def build_glass_shard(root, st):
        cloth = lambda: mat('mel_cloth', (0.55, 0.52, 0.46), 0.0, 0.9)
        prism(root, [(-0.018, -0.06), (0.02, -0.055), (0.022, 0.03), (-0.016, 0.035)], 0.008, m=GLASS_PALE(), bev=0.0, name='shard_low')
        for i in range(7):
            z = -0.052 + i * 0.013
            box(root, (0.016, 0.046, 0.012), (0, 0.002, z), (0, 0, (i % 3 - 1) * 4), cloth(), bev=0.003, name=f'rag{i}')
        box(root, (0.0168, 0.03, 0.014), (0, 0.01, -0.01), m=mat('mel_rag_stain', (0.3, 0.04, 0.03), 0.0, 0.8), bev=0.003, name='stain')
        pts = [(-0.017, 0.035), (0.022, 0.03), (0.03, 0.08), (0.012, 0.15), (0.004, 0.2), (-0.006, 0.14), (-0.022, 0.09)]
        prism(root, pts, 0.007, m=GLASS_PALE(), bev=0.0, name='shard')
        prism(root, [(y * 0.6, 0.035 + (z - 0.035) * 0.85) for y, z in pts], 0.0072, m=mat('mel_glass_core', (0.7, 0.85, 0.82), 0.0, 0.05), bev=0.0,
              name='shard_core')
        return {'muzzle': (0, 0.004, 0.2)}

    def build_broken_bottle(root, st):
        lathe(root, [(-0.075, 0.0), (-0.074, 0.0125), (-0.066, 0.0125), (-0.064, 0.011), (0.0, 0.0125), (0.04, 0.018), (0.07, 0.03), (0.09, 0.034),
                     (0.095, 0.034)], GLASS_GREEN, seg=18, name='bottle')
        cyl(root, 0.0142, 0.008, (0, 0, -0.07), m=GLASS_GREEN(), seg=18, name='lip', axis='Z')
        rnd = random.Random(9)
        for k in range(9):
            a = k / 9 * math.tau
            h = rnd.uniform(0.02, 0.06)
            p = Vector((math.cos(a) * 0.031, math.sin(a) * 0.031, 0.09))
            ob = cyl(root, 0.014, h, tuple(p + Vector((0, 0, h / 2))), m=GLASS_GREEN(), r2=0.0008, seg=3, name=f'jag{k}', axis='Z')
            ob.rotation_euler = (rnd.uniform(-0.15, 0.15), rnd.uniform(-0.15, 0.15), a)
            ob.scale = (0.5, 1.0, 1)
        return {'muzzle': (0, 0.0, 0.14)}

    def build_screwdriver(root, st):
        lathe(root, [(-0.068, 0.0), (-0.066, 0.012), (-0.05, 0.0155), (0.0, 0.0145), (0.03, 0.014), (0.042, 0.009), (0.05, 0.0)], AMBER, seg=10, name='handle')
        for i in range(5):
            a = i / 5 * math.tau
            box(root, (0.005, 0.005, 0.07), (math.cos(a) * 0.0142, math.sin(a) * 0.0142, -0.018), (0, 0, math.degrees(a)), BLACKENED(), bev=0.001,
                name=f'flute{i}')
        cyl(root, 0.0042, 0.19, (0, 0, 0.14), m=STEEL(), seg=10, name='shaft', axis='Z')
        cyl(root, 0.0045, 0.03, (0, 0, 0.245), m=STEEL(), r2=0.0018, seg=4, name='tip', axis='Z').scale = (0.5, 1.6, 1)
        return {'muzzle': (0, 0.0, 0.26)}

    # ---- swords
    def straight_blade(root, z0, L, w0, w1, point, t=0.0068, ew=0.006, body=None, fuller=None, name='blade'):
        """A straight double-edged blade from z0: w0 wide at the base, w1 where the point begins `point` before the tip."""
        top = z0 + L
        pts = [(-w0 / 2, z0), (w0 / 2, z0), (w1 / 2, top - point), (0.0, top), (-w1 / 2, top - point)]
        blade(root, pts, t, ew=ew, sharp=[False, True, True, True, True], body=body, name=name)
        if fuller:
            box(root, (t * 1.08, fuller[0], fuller[1]), (0, 0, z0 + 0.01 + fuller[1] / 2), m=DARK_STEEL(), bev=0.0, name=f'{name}_fuller')
        return (0, 0, top)

    def build_wakizashi(root, st):
        jp_hilt(root, -0.075, 0.045, 0.0132, CORD_BLACK, n=5)
        tsuba(root, 0.054, 0.034, DARK_STEEL)
        tip = jp_blade(root, 0.058, 0.44, 7, 0.029, n=14)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_nodachi(root, st):
        jp_hilt(root, -0.3, 0.05, 0.0148, CORD_BLUE, n=12)
        tsuba(root, 0.06, 0.044, BRONZE)
        cyl(root, 0.044, 0.004, (0, 0.004, 0.064), m=BRASS(), seg=28, name='seppa', axis='Z').scale = (0.55, 0.7, 1)
        tip = jp_blade(root, 0.066, 0.98, 9, 0.036, n=20, t=0.0075)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_rapier(root, st):
        wrap_grip(root, -0.062, 0.04, 0.0118, WIRE, m2=STEEL, n=9, rr=0.0126)
        ball(root, 0.021, (0, 0, -0.084), scale=(0.9, 0.9, 1.15), m=POLISHED(), name='pommel')
        box(root, (0.014, 0.25, 0.012), (0, 0, 0.05), m=POLISHED(), bev=0.004, name='quillons')
        for s in (-1, 1):
            ball(root, 0.011, (0, s * 0.126, 0.05), scale=(1, 0.8, 1.4), m=POLISHED(), name=f'quillon_end{s}')
        tube_along(root, [(0, 0.03, 0.05), (0, 0.06, 0.03), (0, 0.072, -0.01), (0, 0.066, -0.05), (0, 0.035, -0.07), (0, 0.012, -0.072)], 0.0042, POLISHED,
                   name='knuckle_bow')
        for s in (-1, 1):
            tube_along(root, [(0, 0.0, 0.05), (s * 0.02, 0.03, 0.04), (s * 0.03, 0.06, 0.02), (s * 0.024, 0.07, -0.02)], 0.0034, POLISHED, name=f'sweep{s}')
            M.torus(root, 0.024, 0.0032, (0.0, s * 0.024, 0.07), (90, 0, 90), m=POLISHED(), seg=24, seg2=8, name=f'pas_ring{s}')
        M.torus(root, 0.03, 0.0032, (0.026, 0.0, 0.058), (0, 90, 0), m=POLISHED(), seg=24, seg2=8, name='side_ring')
        box(root, (0.008, 0.02, 0.05), (0, 0, 0.081), m=BLADE(), bev=0.0, name='ricasso')
        blade(root, [(-0.009, 0.104), (0.009, 0.104), (0.006, 0.8), (0.0, 0.93), (-0.006, 0.8)], 0.007, ew=0.0028, sharp=[False, True, True, True, True])
        return {'muzzle': (0, 0.0, 0.93)}

    def build_cutlass(root, st):
        oval(root, -0.06, 0.042, 0.0138, WOOD_DARK, sx=0.85, sy=1.1)
        bands(root, -0.055, 0.035, 5, 0.0148, BRASS, sx=0.85, sy=1.1, w=0.003)
        M.dome(root, 0.052, (0, 0.016, 0.046), scale=(0.85, 1.1, 0.4), m=BLACKENED(), name='shell')
        box(root, (0.05, 0.006, 0.1), (0, 0.054, -0.005), m=BLACKENED(), bev=0.003, name='guard_plate')
        box(root, (0.03, 0.03, 0.012), (0, 0.04, -0.064), m=BLACKENED(), bev=0.003, name='guard_foot')
        cyl(root, 0.0145, 0.012, (0, 0, -0.066), m=BLACKENED(), seg=14, bev=0.002, name='cap', axis='Z')
        pts, sharp, tip = bent_outline(0.054, 0.5, lambda t: -12 * t, lambda t: 0.022 + 0.004 * t, lambda t: 0.017, n=14, tip=0.04, tip_off=-0.01,
                                       false_edge=0.15)
        blade(root, pts, 0.0062, ew=0.0062, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_falchion(root, st):
        wrap_grip(root, -0.056, 0.042, 0.0135, LEATHER, m2=LEATHER_DARK, n=5)
        cyl(root, 0.022, 0.014, (0, 0, -0.068), m=IRON(), seg=20, bev=0.003, name='pommel', axis='X')
        tube_along(root, [(0, -0.075, 0.035), (0, -0.065, 0.05), (0, 0.065, 0.05), (0, 0.075, 0.035)], 0.0065, IRON, name='guard')
        pts = [(-0.016, 0.056), (0.022, 0.056), (0.026, 0.2), (0.036, 0.36), (0.046, 0.46), (0.04, 0.52), (0.018, 0.56), (-0.01, 0.585), (-0.016, 0.5)]
        blade(root, pts, 0.0064, ew=0.0068, sharp=[False, True, True, True, True, True, True, True, False])
        return {'muzzle': (0, -0.01, 0.585)}

    def roman_hilt(root, grip_m, pommel_m, guard_m):
        lathe(root, [(-0.058, 0.0), (-0.056, 0.0125), (-0.045, 0.0145), (-0.035, 0.012), (-0.022, 0.0145), (-0.01, 0.012), (0.004, 0.0145), (0.016, 0.012),
                     (0.03, 0.0145), (0.04, 0.0)], grip_m, seg=14, name='grip')
        ball(root, 0.026, (0, 0, -0.072), scale=(0.95, 1.2, 0.72), m=pommel_m(), name='pommel')
        cyl(root, 0.007, 0.012, (0, 0, -0.094), m=BRASS(), seg=10, name='pommel_nut', axis='Z')
        ball(root, 0.032, (0, 0, 0.05), scale=(0.85, 1.35, 0.5), m=guard_m(), name='guard')
        box(root, (0.022, 0.07, 0.006), (0, 0, 0.068), m=BRASS(), bev=0.0015, name='guard_plate')

    def build_gladius(root, st):
        roman_hilt(root, BONE, WOOD, WOOD)
        pts = [(-0.024, 0.072), (0.024, 0.072), (0.023, 0.36), (0.0, 0.47), (-0.023, 0.36)]
        blade(root, pts, 0.0068, ew=0.0062, sharp=[False, True, True, True, True])
        box(root, (0.0072, 0.006, 0.26), (0, 0, 0.21), m=DARK_STEEL(), bev=0.0, name='fuller')
        return {'muzzle': (0, 0.0, 0.47)}

    def build_spatha(root, st):
        roman_hilt(root, WOOD_DARK, IRON, BRONZE)
        straight_blade(root, 0.072, 0.66, 0.044, 0.04, 0.09, fuller=(0.01, 0.46))
        return {'muzzle': (0, 0.0, 0.732)}

    def build_jian(root, st):
        cross_wrap(root, -0.07, 0.04, 0.0126, CORD_BLUE, 5, under=WOOD_DARK, sx=0.85, sy=1.05)
        ball(root, 0.017, (0, 0, -0.082), scale=(0.8, 1.3, 0.9), m=BRASS(), name='pommel')
        tube_along(root, [(0, 0, -0.094), (0, 0.006, -0.11), (0, 0.004, -0.13)], 0.0025, LEATHER_RED, name='tassel_cord')
        for k in range(7):
            a = k / 7 * math.tau
            rod(root, (0, 0.004, -0.13), (math.cos(a) * 0.012, 0.004 + math.sin(a) * 0.012, -0.2), 0.0022, m=LEATHER_RED(), seg=5, name=f'tassel{k}')
        flat_plate(root, [(-0.045, 0.06), (-0.03, 0.044), (0.0, 0.05), (0.03, 0.044), (0.045, 0.06), (0.02, 0.058), (0.0, 0.064), (-0.02, 0.058)], 0.022, BRASS,
                   name='guard')
        straight_blade(root, 0.062, 0.68, 0.032, 0.026, 0.05, t=0.006, ew=0.005)
        box(root, (0.0066, 0.003, 0.6), (0, 0, 0.36), m=POLISHED(), bev=0.0, name='ridge')
        return {'muzzle': (0, 0.0, 0.742)}

    def build_dao(root, st):
        cross_wrap(root, -0.075, 0.04, 0.0135, CORD_BLACK, 5, under=WOOD, sx=0.85, sy=1.1)
        cyl(root, 0.017, 0.016, (0, 0, -0.084), m=BRASS(), seg=16, bev=0.003, name='cap', axis='Z').scale = (0.85, 1.1, 1)
        M.torus(root, 0.012, 0.003, (0, -0.012, -0.096), (90, 0, 0), m=BRASS(), seg=16, seg2=6, name='ring')
        cyl(root, 0.04, 0.008, (0, 0.004, 0.05), m=BRASS(), seg=28, bev=0.002, name='disc_guard', axis='Z').scale = (0.75, 1, 1)
        cyl(root, 0.016, 0.016, (0, 0.002, 0.062), m=BRASS(), seg=14, bev=0.002, name='collar', axis='Z').scale = (0.7, 1.2, 1)
        pts, sharp, tip = bent_outline(0.07, 0.56, lambda t: -14 * t ** 1.5, lambda t: 0.016 + 0.014 * t ** 1.4, lambda t: 0.014, n=16, tip=0.045,
                                       tip_off=-0.018, false_edge=0.12)
        blade(root, pts, 0.0062, ew=0.0065, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_kukri_sword(root, st):
        lathe(root, [(-0.13, 0.0), (-0.128, 0.024), (-0.118, 0.025), (-0.1, 0.017), (-0.04, 0.0145), (0.01, 0.016), (0.04, 0.0145), (0.048, 0.017),
                     (0.056, 0.0)], WOOD_RED, seg=16, name='handle')
        for z in (-0.08, -0.02, 0.03):
            cyl(root, 0.0168, 0.005, (0, 0, z), m=BRASS(), seg=16, name=f'ring{z}', axis='Z')
        box(root, (0.02, 0.04, 0.014), (0, 0.003, 0.06), m=BRASS(), bev=0.002, name='bolster')
        ang = lambda t: 26 * min(1.0, t * 1.5) ** 1.5
        pts, sharp, tip = bent_outline(0.066, 0.54, ang, lambda t: 0.017 + 0.03 * math.sin(math.pi * min(1, t * 1.15) * 0.85), lambda t: 0.015 - 0.004 * t,
                                       n=18, tip=0.06, tip_off=-0.004)
        blade(root, pts, 0.0078, ew=0.0068, sharp=sharp)
        prism(root, [(0.014, 0.074), (0.024, 0.081), (0.016, 0.088)], 0.0082, m=BORE(), bev=0, name='notch')
        return {'muzzle': (0, tip[0], tip[1])}

    def build_fantasy_sword(root, st):
        wrap_grip(root, -0.07, 0.044, 0.0136, LEATHER_RED, m2=GOLD, n=6, rr=0.0144)
        crystal_tip(root, (0, 0, -0.088), 0.014, 0.04, mat('mel_sapphire', (0.05, 0.2, 0.75), 0.2, 0.15), name='pommel_gem')
        cyl(root, 0.016, 0.012, (0, 0, -0.07), m=GOLD(), seg=8, bev=0.002, name='pommel_cup', axis='Z')
        wings = [(-0.12, 0.1), (-0.09, 0.062), (-0.03, 0.046), (0.03, 0.046), (0.09, 0.062), (0.12, 0.1), (0.07, 0.074), (0.026, 0.07), (0.0, 0.082),
                 (-0.026, 0.07), (-0.07, 0.074)]
        flat_plate(root, wings, 0.02, GOLD, name='guard')
        ball(root, 0.011, (0, 0, 0.062), scale=(1.3, 1, 1.3), m=mat('mel_sapphire', (0.05, 0.2, 0.75), 0.2, 0.15), name='guard_gem')
        pts = [(-0.026, 0.078), (0.026, 0.078), (0.034, 0.12), (0.024, 0.15), (0.03, 0.5), (0.04, 0.6), (0.0, 0.74), (-0.04, 0.6), (-0.03, 0.5),
               (-0.024, 0.15), (-0.034, 0.12)]
        blade(root, pts, 0.0072, ew=0.0068, sharp=[False, True, True, True, True, True, True, True, True, True, True], body=mat_fn('mel_blue_steel', (0.32, 0.38, 0.46), 0.9, 0.3))
        box(root, (0.0078, 0.008, 0.4), (0, 0, 0.36), m=GOLD(), bev=0.0, name='inlay')
        return {'muzzle': (0, 0.0, 0.74)}

    def build_claymore(root, st):
        wrap_grip(root, -0.22, 0.045, 0.0142, LEATHER_DARK, m2=LEATHER, n=12, rr=0.015)
        cyl(root, 0.03, 0.022, (0, 0, -0.244), m=IRON(), seg=24, bev=0.004, name='wheel_pommel', axis='X')
        cyl(root, 0.007, 0.014, (0, 0, -0.278), m=IRON(), seg=10, name='peen', axis='Z')
        box(root, (0.024, 0.04, 0.024), (0, 0, 0.058), m=IRON(), bev=0.004, name='guard_block')
        for x in (-0.009, 0.009):
            box(root, (0.004, 0.022, 0.05), (x, 0, 0.09), m=IRON(), bev=0.001, name=f'langet{x}')
        for s in (-1, 1):
            a = Vector((0, s * 0.02, 0.058))
            b = Vector((0, s * 0.17, 0.17))
            tube_along(root, [tuple(a), tuple(a.lerp(b, 0.5) + Vector((0, 0, -0.01))), tuple(b)], 0.0085, IRON, name=f'quillon{s}')
            for k in range(4):
                ang = k / 4 * math.tau + R(45)
                M.torus(root, 0.011, 0.0032, (0, b.y + s * math.cos(ang) * 0.013 + s * 0.008, b.z + math.sin(ang) * 0.013 + 0.008), (0, 90, 0), m=IRON(), seg=16,
                        seg2=6, name=f'quatrefoil{s}{k}')
        straight_blade(root, 0.07, 0.92, 0.054, 0.044, 0.1, t=0.0078, ew=0.007, fuller=(0.012, 0.3))
        return {'muzzle': (0, 0.0, 0.99)}

    # ---- axes
    def axe_head(root, z, bit, t=0.014, eye=(0.034, 0.05, 0.08), m=IRON, edge=None, back=None, name='head'):
        """An axe head at height z: the eye round the haft and the bit's outline [(y, z)] (from the
        eye towards +Y); its outer points (y beyond 60% of the reach) are sharp."""
        head = empty(name, root, (0, 0, z))
        box(head, eye, (0, 0, 0), m=m(), bev=0.005, name=f'{name}_eye')
        far = max(p[0] for p in bit)
        sharp = [bit[i][0] > far * 0.6 and bit[(i + 1) % len(bit)][0] > far * 0.6 for i in range(len(bit))]
        blade(head, bit, t, body=m, edge=edge, ew=0.012, sharp=sharp, name=f'{name}_bit')
        if back:
            flat_plate(head, back, t * 1.2, m, name=f'{name}_back')
        return head

    def build_war_axe(root, st):
        haft(root, -0.1, 0.5, 0.0145, WOOD, cap=IRON, grips=((-0.09, 0.07, 5),), gm=LEATHER_DARK)
        axe_head(root, 0.44, [(0.02, -0.03), (0.06, -0.04), (0.1, -0.075), (0.125, -0.05), (0.13, 0.02), (0.125, 0.085), (0.1, 0.1), (0.06, 0.05),
                              (0.02, 0.03)], back=[(-0.02, -0.02), (-0.085, -0.008), (-0.1, 0.0), (-0.085, 0.008), (-0.02, 0.02)])
        cyl(root, 0.012, 0.05, (0, 0, 0.5), m=IRON(), r2=0.003, seg=10, name='top_spike', axis='Z')
        return {'muzzle': (0, 0.13, 0.45)}

    def build_bearded_axe(root, st):
        haft(root, -0.12, 0.55, 0.0142, ASH, grips=((-0.11, 0.06, 4),), gm=LEATHER)
        axe_head(root, 0.5, [(0.02, -0.025), (0.045, -0.03), (0.07, -0.08), (0.1, -0.17), (0.12, -0.16), (0.13, -0.05), (0.13, 0.03), (0.11, 0.05),
                             (0.05, 0.03), (0.02, 0.025)], t=0.012, eye=(0.03, 0.048, 0.06))
        return {'muzzle': (0, 0.13, 0.45)}

    def build_dane_axe(root, st):
        haft(root, -0.36, 0.9, 0.016, ASH, cap=IRON, grips=((-0.35, -0.16, 5), (0.02, 0.18, 4)), gm=LEATHER_DARK)
        axe_head(root, 0.84, [(0.024, -0.03), (0.06, -0.035), (0.1, -0.11), (0.15, -0.2), (0.18, -0.18), (0.2, -0.06), (0.205, 0.04), (0.185, 0.1),
                              (0.15, 0.11), (0.08, 0.05), (0.024, 0.03)], t=0.011, eye=(0.032, 0.05, 0.07))
        return {'muzzle': (0, 0.205, 0.84)}

    def build_throwing_axe(root, st):
        lathe(root, [(-0.09, 0.0), (-0.088, 0.016), (-0.07, 0.0165), (0.0, 0.0145), (0.2, 0.0135), (0.27, 0.015), (0.3, 0.0)], WOOD, seg=14, name='haft')
        bands(root, -0.08, 0.04, 4, 0.0165, LEATHER, w=0.022)
        head = axe_head(root, 0.27, [(0.016, -0.02), (0.05, -0.03), (0.09, -0.06), (0.12, -0.075), (0.13, -0.02), (0.125, 0.04), (0.1, 0.035),
                                     (0.04, 0.02), (0.016, 0.02)], t=0.012, eye=(0.03, 0.04, 0.05))
        head.rotation_euler = (R(-18), 0, 0)
        return {'muzzle': (0, 0.13, 0.26)}

    def build_woodcutter_axe(root, st):
        haft(root, -0.3, 0.6, 0.0152, WOOD_PALE)
        prism(root, [(-0.03, -0.33), (0.025, -0.33), (0.022, -0.29), (-0.02, -0.28)], 0.032, m=WOOD_PALE(), bev=0.006, name='knob')
        head = axe_head(root, 0.55, [(0.022, -0.04), (0.08, -0.045), (0.13, -0.07), (0.15, -0.02), (0.152, 0.03), (0.14, 0.06), (0.08, 0.045),
                                     (0.022, 0.04)], t=0.03, eye=(0.04, 0.05, 0.085), m=mat_fn('mel_axe_red', (0.38, 0.03, 0.02), 0.4, 0.45))
        box(head, (0.033, 0.03, 0.08), (0, 0.13, 0.0), m=BLADE(), bev=0.003, name='bright_edge')
        box(head, (0.042, 0.03, 0.07), (0, -0.04, 0), m=mat_fn('mel_axe_red', (0.38, 0.03, 0.02), 0.4, 0.45)(), bev=0.006, name='poll')
        return {'muzzle': (0, 0.15, 0.55)}

    def mat_fn(name, col, metal, rough, emit=None, strength=0.0):
        return lambda: mat(name, col, metal, rough, emit=emit, strength=strength)

    def build_executioner_axe(root, st):
        haft(root, -0.4, 0.88, 0.0168, WOOD_DARK, cap=IRON, grips=((-0.38, -0.16, 6),), gm=LEATHER_DARK)
        for z in (0.0, 0.2, 0.4):
            cyl(root, 0.0185, 0.012, (0, 0, z), m=IRON(), seg=14, name=f'ring{z}', axis='Z')
        pts = [(0.02, -0.12), (0.12, -0.14), (0.24, -0.2), (0.27, -0.06), (0.27, 0.08), (0.25, 0.2), (0.14, 0.16), (0.02, 0.12)]
        head = axe_head(root, 0.74, pts, t=0.012, eye=(0.036, 0.05, 0.25), m=DARK_STEEL, edge=EDGE)
        cyl(head, 0.016, 0.0125, (0, 0.17, 0.08), m=BORE(), seg=16, name='hole', axis='X')
        return {'muzzle': (0, 0.27, 0.74)}

    def build_fantasy_battle_axe(root, st):
        g = st.get('glow', 1.0)
        haft(root, -0.34, 0.82, 0.0158, WOOD_DARK, grips=((-0.32, -0.14, 6), (0.0, 0.14, 4)), gm=LEATHER_RED)
        crystal_tip(root, (0, 0, -0.39), 0.02, 0.07, glow('orange', 3.0 * g), name='butt_gem')
        for z in (-0.12, 0.16, 0.66):
            cyl(root, 0.02, 0.016, (0, 0, z), m=GOLD(), seg=8, bev=0.002, name=f'collar{z}', axis='Z')
        for s in (-1, 1):
            bit = [(0.03, -0.05), (0.09, -0.1), (0.15, -0.2), (0.21, -0.16), (0.23, -0.04), (0.235, 0.06), (0.22, 0.16), (0.17, 0.21), (0.12, 0.12),
                   (0.07, 0.09), (0.03, 0.05)]
            if s < 0:
                bit = [(-y * 0.8, z * 0.8) for y, z in bit]
            axe_head(root, 0.74, bit, t=0.014, eye=(0.04, 0.06, 0.12), m=DARK_STEEL, name=f'head{s}')
        flat_plate(root, [(-0.02, 0.8), (0.0, 0.94), (0.02, 0.8)], 0.012, GOLD, name='top_spike')
        ball(root, 0.016, (0, 0.0, 0.74), m=glow('orange', 4.0 * g, core=True), name='head_gem')
        for z in (0.68, 0.8):
            box(root, (0.044, 0.08, 0.012), (0, 0, z), m=GOLD(), bev=0.002, name=f'gold_band{z}')
        return {'muzzle': (0, 0.235, 0.8)}

    # ---- hammers and blunt
    def build_maul(root, st):
        haft(root, -0.36, 0.66, 0.0165, WOOD, grips=((-0.34, -0.2, 4),), gm=RUBBER)
        box(root, (0.062, 0.2, 0.075), (0, 0.02, 0.64), m=IRON(), bev=0.012, name='head')
        for s in (-1, 1):
            cyl(root, 0.036, 0.03, (0, 0.02 + s * 0.105, 0.64), m=IRON(), r2=0.03 if s > 0 else 0.032, seg=18, bev=0.004, name=f'face{s}', axis='Y')
        prism(root, [(-0.12, 0.605), (-0.2, 0.64), (-0.12, 0.675)], 0.04, m=IRON(), bev=0.004, name='wedge')
        return {'muzzle': (0, 0.135, 0.64)}

    def build_great_hammer(root, st):
        haft(root, -0.36, 0.74, 0.0168, WOOD_DARK, cap=IRON, grips=((-0.34, -0.14, 6), (0.0, 0.12, 3)), gm=LEATHER_DARK)
        for x in (-0.018, 0.018):
            box(root, (0.004, 0.022, 0.2), (x, 0, 0.6), m=IRON(), bev=0.001, name=f'langet{x}')
        head = empty('head', root, (0, 0.0, 0.72))
        box(head, (0.1, 0.24, 0.11), (0, 0, 0), m=IRON(), bev=0.012, name='block')
        for s in (-1, 1):
            box(head, (0.112, 0.03, 0.122), (0, s * 0.11, 0), m=BRONZE(), bev=0.006, name=f'face_band{s}')
            for i in range(3):
                for j in range(3):
                    M.flat(cyl(head, 0.012, 0.012, (-0.03 + i * 0.03, s * 0.131, -0.03 + j * 0.03), m=IRON(), r2=0.002, seg=4, name=f'stud{s}{i}{j}',
                               axis='Y')).rotation_euler = (0, 0, 0 if s > 0 else R(180))
        cyl(head, 0.016, 0.07, (0, 0, 0.09), m=IRON(), r2=0.003, seg=12, name='spike', axis='Z')
        return {'muzzle': (0, 0.14, 0.72)}

    def build_metal_bat(root, st):
        lathe(root, [(-0.085, 0.0), (-0.084, 0.024), (-0.074, 0.025), (-0.07, 0.014), (0.0, 0.0135), (0.08, 0.0145), (0.2, 0.022), (0.32, 0.031),
                     (0.6, 0.033), (0.61, 0.031), (0.615, 0.0)], mat_fn('mel_bat_alu', (0.12, 0.22, 0.42), 0.9, 0.3), seg=20, name='bat')
        bands(root, -0.068, 0.1, 1, 0.0148, RUBBER, w=0.17, name='grip_tape')
        cyl(root, 0.0312, 0.03, (0, 0, 0.6), m=BLACKENED(), seg=20, bev=0.004, name='end_cap', axis='Z')
        box(root, (0.0005, 0.04, 0.12), (0.0325, 0, 0.45), m=mat_fn('mel_label', (0.8, 0.8, 0.78), 0.0, 0.5)(), bev=0.0, name='label')
        return {'muzzle': (0, 0.0, 0.5)}

    def build_tire_iron(root, st):
        rod(root, (0, 0, -0.08), (0, 0, 0.3), 0.0085, m=IRON(), seg=10, name='bar')
        tube_along(root, [(0, 0, 0.29), (0, 0.02, 0.33), (0, 0.06, 0.35)], 0.0085, IRON, name='bend')
        cyl(root, 0.014, 0.025, (0, 0.06, 0.35), m=IRON(), seg=6, name='socket', axis='Y').rotation_euler = (0, R(90), R(90))
        cyl(root, 0.0085, 0.04, (0, 0, -0.1), m=IRON(), r2=0.002, seg=6, name='pry', axis='Z').scale = (0.4, 1.6, 1)
        bands(root, -0.065, 0.06, 1, 0.0115, RUBBER, w=0.13, name='grip')
        return {'muzzle': (0, 0.07, 0.35)}

    def build_lead_pipe(root, st):
        lathe(root, [(-0.1, 0.0), (-0.1, 0.019), (0.38, 0.017), (0.38, 0.0)], mat_fn('mel_lead', (0.24, 0.25, 0.27), 0.6, 0.62), seg=16, name='pipe')
        cyl(root, 0.012, 0.004, (0, 0, 0.382), m=BORE(), seg=14, name='bore', axis='Z')
        for z in (0.1, 0.22):
            M.torus(root, 0.0185, 0.0035, (0, 0, z), (0, 0, 0), m=mat_fn('mel_lead', (0.24, 0.25, 0.27), 0.6, 0.62)(), seg=20, seg2=6, name=f'dent{z}')
        bands(root, -0.08, 0.06, 1, 0.0196, TAPE, w=0.14, name='tape')
        return {'muzzle': (0, 0.0, 0.36)}

    def build_tonfa(root, st):
        """Held by the side grip; the long arm lies along the forearm (towards -Y) and swings out."""
        oval(root, -0.06, 0.05, 0.0145, POLY, sx=1, sy=1)
        cyl(root, 0.018, 0.015, (0, 0, -0.066), m=POLY(), seg=16, bev=0.004, name='knob', axis='Z')
        box(root, (0.032, 0.5, 0.036), (0, -0.16, 0.074), m=POLY(), bev=0.008, name='arm')
        return {'muzzle': (0, -0.4, 0.074), 'muzzle_alt': (0, 0.09, 0.074)}

    def build_blackjack(root, st):
        lathe(root, [(-0.075, 0.0), (-0.074, 0.012), (0.0, 0.0125), (0.06, 0.014), (0.1, 0.02), (0.14, 0.024), (0.17, 0.022), (0.185, 0.0)], LEATHER_DARK,
              seg=16, name='body')
        for z in (-0.03, 0.03, 0.09):
            M.torus(root, 0.0135 + max(0, z) * 0.06, 0.0018, (0, 0, z), (0, 0, 0), m=CORD_BLACK(), seg=16, seg2=5, name=f'stitch{z}')
        M.torus(root, 0.016, 0.004, (0, 0, -0.09), (90, 0, 0), m=LEATHER_DARK(), seg=16, seg2=6, name='strap')
        return {'muzzle': (0, 0.0, 0.17)}

    def build_flail(root, st):
        """A short handle; the chain and the spiked ball fly out along the swing (straight out in the
        strike frames, hanging back in the others)."""
        haft(root, -0.08, 0.2, 0.0142, WOOD_DARK, grips=((-0.07, 0.06, 4),), gm=LEATHER)
        cyl(root, 0.018, 0.03, (0, 0, 0.21), m=IRON(), seg=12, bev=0.003, name='cap', axis='Z')
        M.torus(root, 0.01, 0.0028, (0, 0, 0.235), (90, 0, 0), m=IRON(), seg=12, seg2=5, name='eye')
        f = st.get('frame')
        swing = {'light2': 0.0, 'heavy3': 0.0, 'heavy2': 1.4, 'light1': 1.0, 'heavy1': 1.2, 'block': 1.6}.get(f, 2.2)
        n = 7
        p = Vector((0, 0, 0.245))
        d = Vector((0, 0, 1))
        links = []
        for i in range(n):
            a = swing * (i + 1) / n * 0.55
            d = Vector((0, math.sin(a), math.cos(a))) if swing < 2 else Vector((0, math.sin(a) * 0.9, math.cos(a)))
            q = p + d * 0.022
            M.torus(root, 0.0105, 0.0026, tuple((p + q) / 2), (90 if i % 2 else 0, 0, 0), m=IRON(), seg=12, seg2=5, name=f'link{i}').rotation_euler = \
                Euler((math.atan2(-d.y, d.z), 0, R(90) if i % 2 else 0), 'XYZ')
            links.append(q)
            p = q
        c = p + d * 0.05
        ball(root, 0.042, tuple(c), m=IRON(), name='ball')
        rnd = random.Random(3)
        for k in range(14):
            v = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).normalized()
            rod(root, c + v * 0.036, c + v * 0.07, 0.009, m=IRON(), r2=0.0008, seg=6, name=f'spike{k}')
        return {'muzzle': tuple(c + d * 0.04)}

    def build_frying_pan(root, st):
        lathe(root, [(-0.09, 0.0), (-0.088, 0.013), (0.06, 0.012), (0.08, 0.0)], mat_fn('mel_bakelite', (0.06, 0.03, 0.02), 0.0, 0.45), seg=12,
              name='handle').scale = (1.0, 0.55, 1)
        rod(root, (0, 0.0, 0.07), (0, 0.0, 0.13), 0.009, m=IRON(), seg=8, name='neck')
        pan = empty('pan', root, (0, 0.0, 0.25))
        pan.rotation_euler = (R(90), 0, 0)
        lathe(pan, [(-0.008, 0.0), (-0.008, 0.1), (-0.006, 0.112), (0.03, 0.125), (0.034, 0.126), (0.034, 0.118), (0.0, 0.106), (0.0, 0.0)],
              mat_fn('mel_cast_iron', (0.05, 0.05, 0.055), 0.6, 0.55), seg=28, name='dish')
        return {'muzzle': (0, 0.0, 0.37)}

    # ---- spears and polearms
    def spear_head(root, z, L, w, m=BLADE, socket=0.07, r=0.016, wings=None, name='spear'):
        """A leaf-shaped spear head on a socket at height z."""
        cyl(root, r, socket, (0, 0, z + socket / 2), m=IRON(), r2=r * 0.78, seg=14, bev=0.002, name=f'{name}_socket', axis='Z')
        z0 = z + socket
        pts = [(-r * 0.7, z0), (r * 0.7, z0), (w / 2, z0 + L * 0.3), (w * 0.3, z0 + L * 0.75), (0.0, z0 + L), (-w * 0.3, z0 + L * 0.75), (-w / 2, z0 + L * 0.3)]
        blade(root, pts, 0.0075, body=m, ew=0.006, sharp=[False, True, True, True, True, True, True], name=f'{name}_head')
        box(root, (0.0095, 0.006, L * 0.75), (0, 0, z0 + L * 0.4), m=IRON(), bev=0.0, name=f'{name}_rib')
        if wings:
            box(root, (0.012, wings, 0.014), (0, 0, z + socket * 0.6), m=IRON(), bev=0.003, name=f'{name}_lugs')
        return (0, 0, z0 + L)

    def build_short_spear(root, st):
        haft(root, -0.3, 0.62, 0.0142, ASH, grips=((-0.06, 0.06, 4),), gm=LEATHER)
        tip = spear_head(root, 0.6, 0.2, 0.05)
        return {'muzzle': tip}

    def build_boar_spear(root, st):
        haft(root, -0.36, 0.86, 0.016, WOOD, cap=IRON, grips=((-0.06, 0.06, 4), (0.32, 0.44, 4)), gm=LEATHER_DARK)
        tip = spear_head(root, 0.84, 0.26, 0.07, wings=0.12)
        for s in (-1, 1):
            cyl(root, 0.007, 0.03, (0, s * 0.062, 0.882), m=IRON(), r2=0.005, seg=8, name=f'lug_end{s}', axis='Y')
        return {'muzzle': tip}

    def build_war_spear(root, st):
        haft(root, -0.42, 1.1, 0.015, WOOD_DARK, grips=((-0.06, 0.06, 4), (0.32, 0.44, 4)), gm=LEATHER_RED)
        cyl(root, 0.016, 0.1, (0, 0, -0.46), m=BRONZE(), r2=0.004, seg=12, name='butt_spike', axis='Z')
        tip = spear_head(root, 1.08, 0.34, 0.06)
        for k in range(5):
            a = k / 5 * math.tau
            rod(root, (0, 0, 1.07), (math.cos(a) * 0.03, math.sin(a) * 0.03, 0.98), 0.004, m=LEATHER_RED(), seg=5, name=f'tassel{k}')
        return {'muzzle': tip}

    def build_pike(root, st):
        haft(root, -0.4, 1.95, 0.0145, ASH, grips=((-0.06, 0.06, 4), (0.32, 0.44, 4)), gm=LEATHER)
        for x in (-0.013, 0.013):
            box(root, (0.003, 0.016, 0.22), (x, 0, 1.86), m=IRON(), bev=0.001, name=f'langet{x}')
        tip = spear_head(root, 1.94, 0.15, 0.032, socket=0.05)
        return {'muzzle': tip}

    def build_lance(root, st):
        """A tilting lance held in one hand behind its round guard (the vamplate)."""
        lathe(root, [(-0.34, 0.0), (-0.33, 0.026), (-0.12, 0.022), (-0.08, 0.018), (0.0, 0.016), (0.06, 0.022), (0.12, 0.04), (0.5, 0.03), (1.4, 0.016),
                     (1.6, 0.0)], mat_fn('mel_lance_paint', (0.5, 0.45, 0.35), 0.0, 0.5), seg=18, name='shaft')
        for i in range(6):
            z = 0.2 + i * 0.2
            r = 0.04 - (z - 0.12) / 1.48 * 0.024
            cyl(root, r + 0.001, 0.07, (0, 0, z), m=PAINT_RED(), seg=18, name=f'stripe{i}', axis='Z')
        M.dome(root, 0.11, (0, 0, 0.07), scale=(1, 1, 0.55), m=STEEL(), name='vamplate')
        cyl(root, 0.11, 0.006, (0, 0, 0.07), m=STEEL(), seg=28, name='vamplate_rim', axis='Z')
        cyl(root, 0.017, 0.1, (0, 0, 1.62), m=STEEL(), r2=0.002, seg=12, name='tip', axis='Z')
        return {'muzzle': (0, 0, 1.67)}

    def build_bardiche(root, st):
        haft(root, -0.42, 1.08, 0.0155, WOOD, grips=((-0.06, 0.06, 4), (0.32, 0.44, 4)), gm=LEATHER_DARK)
        cyl(root, 0.016, 0.06, (0, 0, -0.45), m=IRON(), r2=0.006, seg=12, name='butt', axis='Z')
        pts = [(0.016, 0.86), (0.05, 0.86), (0.09, 0.92), (0.12, 1.06), (0.12, 1.26), (0.09, 1.4), (0.04, 1.46), (0.03, 1.32), (0.03, 1.12),
               (0.016, 1.1)]
        blade(root, pts, 0.01, body=IRON, ew=0.012, sharp=[False, False, True, True, True, True, False, False, False, False])
        for z in (0.88, 1.06):
            box(root, (0.024, 0.04, 0.02), (0, 0.006, z), m=IRON(), bev=0.003, name=f'clamp{z}')
        return {'muzzle': (0, 0.06, 1.44)}

    def build_naginata(root, st):
        haft(root, -0.5, 1.0, 0.0148, mat_fn('mel_lacquer', (0.12, 0.02, 0.015), 0.1, 0.25))
        cyl(root, 0.017, 0.05, (0, 0, -0.52), m=BRASS(), r2=0.012, seg=14, name='ishizuki', axis='Z')
        for z in (0.82, 0.88, 0.94):
            cyl(root, 0.0158, 0.016, (0, 0, z), m=BRASS(), seg=14, name=f'band{z}', axis='Z')
        tsuba(root, 1.006, 0.034, DARK_STEEL, holes=False)
        tip = jp_blade(root, 1.012, 0.44, 22, 0.034, n=16)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_poleaxe(root, st):
        haft(root, -0.4, 1.04, 0.0152, WOOD_DARK, grips=((-0.06, 0.06, 4), (0.32, 0.44, 4)), gm=LEATHER)
        cyl(root, 0.0175, 0.05, (0, 0, 0.5), m=STEEL(), seg=14, name='rondel', axis='Z').scale = (2.4, 2.4, 0.2)
        for x in (-0.014, 0.014):
            box(root, (0.003, 0.018, 0.24), (x, 0, 0.92), m=STEEL(), bev=0.001, name=f'langet{x}')
        head = axe_head(root, 1.0, [(0.02, -0.04), (0.08, -0.05), (0.12, -0.08), (0.135, 0.0), (0.12, 0.08), (0.08, 0.05), (0.02, 0.04)], t=0.012,
                        eye=(0.036, 0.05, 0.1), m=STEEL)
        for i in range(2):
            for j in range(2):
                M.flat(cyl(head, 0.012, 0.024, (-0.01 + i * 0.02 - 0.01, -0.04, -0.012 + j * 0.024), m=STEEL(), r2=0.002, seg=4, name=f'beak{i}{j}',
                           axis='Y')).rotation_euler = (0, 0, R(180))
        box(head, (0.03, 0.03, 0.05), (0, -0.035, 0), m=STEEL(), bev=0.004, name='hammer')
        tip = spear_head(root, 1.05, 0.16, 0.03, socket=0.02, m=STEEL)
        return {'muzzle': (0, 0.135, 1.0)}

    def build_fantasy_polearm(root, st):
        g = st.get('glow', 1.0)
        haft(root, -0.44, 1.08, 0.0155, mat_fn('mel_dark_wood_violet', (0.06, 0.03, 0.06), 0.0, 0.4), grips=((-0.06, 0.06, 4), (0.32, 0.44, 4)),
             gm=LEATHER_DARK)
        for z in (-0.4, 0.2, 0.7, 1.0):
            cyl(root, 0.019, 0.02, (0, 0, z), m=GOLD(), seg=8, bev=0.002, name=f'collar{z}', axis='Z')
        crystal_tip(root, (0, 0, -0.48), 0.02, 0.08, glow('violet', 3.0 * g), name='butt_gem')
        # a crescent blade one side, a hooked fluke the other, a long point between
        cres = [(0.016, 1.0), (0.08, 0.96), (0.15, 1.0), (0.2, 1.1), (0.21, 1.22), (0.17, 1.34), (0.14, 1.24), (0.1, 1.14), (0.04, 1.1), (0.016, 1.1)]
        blade(root, cres, 0.01, body=DARK_STEEL, ew=0.01, sharp=[False, False, True, True, True, True, False, False, False, False])
        flat_plate(root, [(-0.016, 1.02), (-0.08, 1.0), (-0.12, 0.94), (-0.1, 1.02), (-0.06, 1.06), (-0.016, 1.08)], 0.012, DARK_STEEL, name='fluke')
        blade(root, [(-0.016, 1.1), (0.016, 1.1), (0.022, 1.3), (0.0, 1.46), (-0.022, 1.3)], 0.008, body=DARK_STEEL, sharp=[False, True, True, True, True])
        ball(root, 0.018, (0, 0, 1.05), m=glow('violet', 4.5 * g, core=True), name='core_gem')
        for i in range(4):
            box(root, (0.0105, 0.006, 0.02), (0, 0.11 + i * 0.016, 1.06 + i * 0.05), m=glow('violet', 5.0 * g, core=True), bev=0.0, name=f'rune{i}')
        return {'muzzle': (0, 0.0, 1.46)}

    def build_pitchfork(root, st):
        haft(root, -0.4, 0.96, 0.0145, WOOD_PALE)
        box(root, (0.022, 0.2, 0.024), (0, 0, 0.98), m=IRON(), bev=0.006, name='bridge')
        cyl(root, 0.017, 0.07, (0, 0, 0.95), m=IRON(), r2=0.013, seg=12, name='ferrule', axis='Z')
        for k, y in enumerate((-0.085, -0.03, 0.03, 0.085)):
            pts = [(0, y, 0.98), (0, y * 1.05, 1.06), (0, y * 1.0, 1.18), (0, y * 0.95, 1.26)]
            tube_along(root, pts, 0.0055, IRON, seg=8, name=f'tine{k}')
            cyl(root, 0.0055, 0.03, (0, y * 0.95, 1.275), m=IRON(), r2=0.0008, seg=8, name=f'tine_tip{k}', axis='Z')
        return {'muzzle': (0, 0.0, 1.29)}

    def build_wizard_staff(root, st):
        g = st.get('glow', 1.0)
        lathe(root, [(-0.6, 0.0), (-0.59, 0.016), (-0.3, 0.0175), (0.0, 0.016), (0.3, 0.0185), (0.6, 0.017), (0.8, 0.02), (0.9, 0.024), (0.94, 0.0)],
              WOOD_DARK, seg=10, name='staff')
        rnd = random.Random(5)
        for k in range(6):
            z = -0.4 + k * 0.2 + rnd.uniform(-0.05, 0.05)
            a = rnd.uniform(0, math.tau)
            ball(root, 0.012, (math.cos(a) * 0.014, math.sin(a) * 0.014, z), scale=(1, 1, 1.6), m=WOOD_DARK(), name=f'knot{k}')
        # the claw of branches round the stone
        for k in range(4):
            a = k / 4 * math.tau + 0.4
            pts = [(math.cos(a) * 0.018, math.sin(a) * 0.018, 0.9), (math.cos(a) * 0.05, math.sin(a) * 0.05, 0.96), (math.cos(a) * 0.052, math.sin(a) * 0.052, 1.03),
                   (math.cos(a) * 0.02, math.sin(a) * 0.02, 1.08)]
            tube_along(root, pts, 0.007, WOOD_DARK, seg=7, name=f'claw{k}')
        crystal_tip(root, (0, 0, 1.0), 0.034, 0.12, glow('blue', 3.5 * g), name='stone')
        ball(root, 0.022, (0, 0, 1.0), m=glow('blue', 8.0 * g, core=True), name='stone_core')
        ball(root, 0.07, (0, 0, 1.0), m=halo_mat('blue', 0.25, 2.0 * g), name='fx_stone_halo')
        bands(root, -0.06, 0.06, 3, 0.0185, LEATHER, w=0.03)
        return {'muzzle': (0, 0.0, 1.06)}

    def build_shock_staff(root, st):
        g = st.get('glow', 1.0)
        lathe(root, [(-0.6, 0.0), (-0.6, 0.016), (0.6, 0.016), (0.6, 0.0)], SCI_MID, seg=16, name='staff')
        for z0, z1 in ((-0.1, 0.1), (0.3, 0.5)):
            bands(root, z0, z1, 5, 0.018, RUBBER, w=0.03, name=f'grip{z0}')
        for s in (-1, 1):
            e = 0.6 * s
            cyl(root, 0.026, 0.09, (0, 0, e - s * 0.04), m=SCI_DARK(), seg=12, bev=0.004, name=f'end{s}', axis='Z')
            for k in range(3):
                a = k / 3 * math.tau
                rod(root, (math.cos(a) * 0.02, math.sin(a) * 0.02, e), (math.cos(a) * 0.012, math.sin(a) * 0.012, e + s * 0.07), 0.004, m=COPPER(), seg=6,
                    name=f'prong{s}{k}')
            ball(root, 0.016, (0, 0, e + s * 0.06), m=glow('cyan', 9.0 * g, core=True), name=f'arc{s}')
            ball(root, 0.04, (0, 0, e + s * 0.06), m=halo_mat('cyan', 0.35, 3.0 * g), name=f'fx_arc_halo{s}')
            for k in range(4):
                a = k / 4 * math.tau + 0.3 * s
                rod(root, (0, 0, e + s * 0.06), (math.cos(a) * 0.035, math.sin(a) * 0.035, e + s * (0.04 + 0.03 * (k % 2))), 0.0016,
                    m=glow('cyan', 8.0 * g, core=True), seg=4, name=f'fx_bolt{s}{k}')
        box(root, (0.024, 0.04, 0.08), (0, 0.016, 0.2), m=SCI_DARK(), bev=0.004, name='battery')
        box(root, (0.003, 0.02, 0.05), (0, 0.037, 0.2), m=glow('cyan', 3.0 * g), bev=0.0, name='charge')
        return {'muzzle': (0, 0.0, 0.67)}

    def build_tepoztopilli(root, st):
        haft(root, -0.38, 0.86, 0.0155, WOOD, grips=((-0.06, 0.06, 4), (0.32, 0.44, 4)), gm=CORD)
        head = [(-0.024, 0.84), (0.024, 0.84), (0.045, 0.95), (0.046, 1.08), (0.0, 1.22), (-0.046, 1.08), (-0.045, 0.95)]
        flat_plate(root, head, 0.024, WOOD, name='head')
        for s in (-1, 1):
            for i in range(8):
                z = 0.87 + i * 0.03
                yy = s * (0.04 + 0.006 * math.sin(i * 1.3))
                if z > 1.08:
                    yy *= 1 - (z - 1.08) / 0.14
                M.flat(prism(root, [(yy, z), (yy + s * 0.022, z + 0.006), (yy + s * 0.008, z + 0.022)], 0.01, m=mat_fn('mel_obsidian', (0.02, 0.02, 0.025),
                                                                                                                     0.3, 0.08)(), bev=0, name=f'obsidian{s}{i}'))
        return {'muzzle': (0, 0.0, 1.22)}

    def build_throwing_spear(root, st):
        haft(root, -0.5, 0.86, 0.0128, WOOD_PALE)
        bands(root, -0.06, 0.06, 4, 0.0142, CORD, w=0.022)
        cyl(root, 0.013, 0.06, (0, 0, 0.87), m=IRON(), r2=0.01, seg=12, name='socket', axis='Z')
        pts = [(-0.01, 0.9), (0.01, 0.9), (0.03, 1.02), (0.012, 1.18), (0.0, 1.24), (-0.012, 1.18), (-0.03, 1.02)]
        blade(root, pts, 0.006, body=IRON, ew=0.006, sharp=[False, True, True, True, True, True, True])
        cyl(root, 0.0128, 0.08, (0, 0, -0.54), m=IRON(), r2=0.003, seg=10, name='butt', axis='Z')
        return {'muzzle': (0, 0.0, 1.24)}

    # ---- improvised
    def build_wooden_plank(root, st):
        rnd = random.Random(11)
        box(root, (0.024, 0.09, 0.72), (0, 0.03, 0.27), m=WOOD_PALE(), bev=0.003, name='plank')
        for i in range(4):
            z = 0.1 + i * 0.16 + rnd.uniform(-0.02, 0.02)
            box(root, (0.0245, 0.092, 0.004), (0, 0.03, z), m=WOOD(), bev=0.0, name=f'grain{i}')
        for k, (y, z) in enumerate(((0.05, 0.52), (0.0, 0.47), (0.06, 0.36))):
            rod(root, (0.0, y, z), (0.04, y + 0.01, z + 0.03), 0.0022, m=RUST(), seg=6, name=f'nail{k}')
            cyl(root, 0.005, 0.002, (-0.013, y, z), m=RUST(), seg=10, name=f'nail_head{k}', axis='X')
        prism(root, [(-0.015, 0.63), (0.075, 0.6), (0.06, 0.66), (0.02, 0.64)], 0.0242, m=WOOD_PALE(), bev=0.0, name='split')
        return {'muzzle': (0, 0.03, 0.6)}

    def build_fire_extinguisher(root, st):
        """Turned bottom-up: the right hand round the body, the left on the valve below it; swung
        bottom-first."""
        b = empty('ext', root, (0, 0, -0.06), (180, 0, 0))
        lathe(b, [(-0.3, 0.0), (-0.3, 0.05), (-0.29, 0.058), (0.0, 0.058), (0.02, 0.05), (0.04, 0.03), (0.05, 0.016), (0.06, 0.0)], PAINT_RED,
              seg=24, name='body')
        box(b, (0.0005, 0.08, 0.1), (0.058, 0.0, -0.12), m=mat_fn('mel_label', (0.8, 0.8, 0.78), 0.0, 0.5)(), bev=0.0, name='label')
        cyl(b, 0.016, 0.03, (0, 0, 0.065), m=BRASS(), seg=12, name='valve', axis='Z')
        box(b, (0.014, 0.08, 0.008), (0, 0.02, 0.09), m=BLACKENED(), bev=0.002, name='lever')
        box(b, (0.014, 0.06, 0.008), (0, 0.01, 0.075), m=BLACKENED(), bev=0.002, name='handle')
        M.torus(b, 0.012, 0.0025, (0.02, -0.01, 0.08), (0, 90, 0), m=YELLOW(), seg=12, seg2=5, name='pin')
        tube_along(b, [(0, -0.02, 0.07), (0, -0.06, 0.06), (0, -0.068, 0.0), (0, -0.064, -0.1), (0, -0.064, -0.16)], 0.008, RUBBER, name='hose')
        cyl(b, 0.012, 0.04, (0, -0.064, -0.18), m=BLACKENED(), r2=0.008, seg=10, name='nozzle', axis='Z')
        return {'muzzle': (0, 0.0, 0.24)}

    def build_pickaxe(root, st):
        haft(root, -0.3, 0.62, 0.0158, WOOD_PALE)
        head = empty('head', root, (0, 0, 0.58))
        box(head, (0.04, 0.06, 0.07), (0, 0, 0), m=IRON(), bev=0.006, name='eye')
        for s in (-1, 1):
            pts = [(s * 0.028, -0.03), (s * 0.1, -0.03), (s * 0.18, -0.05), (s * 0.25, -0.1), (s * 0.18, -0.02), (s * 0.1, 0.02), (s * 0.028, 0.03)]
            flat_plate(head, pts, 0.026, IRON, name=f'pick{s}')
        return {'muzzle': (0, 0.25, 0.48)}

    def build_chair(root, st):
        """A folding metal chair swung by the foot of one back leg (the handle): the seat and the back
        are its head, and it comes down seat-first on the strike."""
        frame = mat_fn('mel_chair_grey', (0.25, 0.27, 0.3), 0.8, 0.4)
        X = 0.36  # the other back leg (on the back-of-the-hand side, so the chair reaches away from the eye)
        for k, x in enumerate((0.0, X)):
            tube_along(root, [(x, 0.0, -0.22), (x, 0.0, 0.62), (x, -0.025, 0.84)], 0.011, frame, name=f'back_leg{k}')
            tube_along(root, [(x, 0.33, 0.36), (x, 0.4, -0.22)], 0.01, frame, name=f'front_leg{k}')
            tube_along(root, [(x, 0.0, 0.2), (x, 0.36, 0.2)], 0.008, frame, name=f'side_brace{k}')
            cyl(root, 0.014, 0.02, (x, 0.4, -0.225), m=RUBBER(), seg=8, name=f'foot{k}', axis='Z')
        tube_along(root, [(0.0, -0.025, 0.84), (X, -0.025, 0.84)], 0.011, frame, name='top_rail')
        tube_along(root, [(0.0, 0.0, 0.2), (X, 0.0, 0.2)], 0.008, frame, name='back_brace')
        box(root, (abs(X) - 0.01, 0.02, 0.2), (X / 2, -0.014, 0.68), m=frame(), bev=0.006, name='backrest')
        box(root, (abs(X) + 0.02, 0.36, 0.022), (X / 2, 0.17, 0.37), m=mat_fn('mel_seat', (0.15, 0.16, 0.18), 0.3, 0.5)(), bev=0.008, name='seat')
        return {'muzzle': (X / 2, 0.36, 0.4)}

    def build_road_sign(root, st):
        """A stop-style sign torn off on its post (an octagon, plain red with a white rim: no words)."""
        cyl(root, 0.022, 1.1, (0, 0, 0.32), m=GALV(), seg=8, name='post', axis='Z')
        for i in range(10):
            cyl(root, 0.0045, 0.0446, (0, 0, -0.1 + i * 0.08), m=BORE(), seg=8, name=f'hole{i}', axis='Y')
        sign = empty('sign', root, (0, 0.0, 0.8))
        cyl(sign, 0.2, 0.006, (0.028, 0, 0), m=mat_fn('mel_sign_white', (0.8, 0.8, 0.78), 0.2, 0.45)(), seg=8, name='rim', axis='X').rotation_euler = (
            R(22.5), 0, 0)
        cyl(sign, 0.18, 0.008, (0.029, 0, 0), m=PAINT_RED(), seg=8, name='face', axis='X').rotation_euler = (R(22.5), 0, 0)
        box(sign, (0.009, 0.24, 0.04), (0.034, 0, 0), m=mat_fn('mel_sign_white', (0.8, 0.8, 0.78), 0.2, 0.45)(), bev=0.0, name='bar')
        for z in (-0.1, 0.1):
            cyl(sign, 0.008, 0.02, (0.02, 0, z), m=GALV(), seg=8, name=f'bolt{z}', axis='X')
        tube_along(root, [(0, 0, -0.23), (0.01, 0.02, -0.27), (-0.01, 0.0, -0.3)], 0.02, GALV, name='bent_end')
        return {'muzzle': (0, 0.0, 1.0)}

    def build_rebar(root, st):
        n = 60
        pts = []
        for i in range(n + 1):
            z = -0.1 + i * 0.6 / n
            pts.append((0.004 * math.sin(i * 0.7), 0.01 * math.sin(i * 0.11), z))
        tube_along(root, pts, 0.008, RUST, seg=8, name='bar')
        for i in range(40):
            z = -0.09 + i * 0.015
            M.torus(root, 0.0084, 0.0016, (0.004 * math.sin(i * 0.7 * 1.5), 0.0, z), (12, 0, 0), m=RUST(), seg=10, seg2=4, name=f'rib{i}')
        bands(root, -0.08, 0.04, 1, 0.0118, TAPE, w=0.12, name='tape')
        cyl(root, 0.03, 0.04, (0, 0.0, 0.52), m=mat_fn('mel_concrete', (0.42, 0.4, 0.37), 0.0, 0.95)(), seg=7, name='concrete', axis='Z').scale = (
            1, 1.3, 1)
        return {'muzzle': (0, 0.0, 0.54)}

    def build_garden_hoe(root, st):
        haft(root, -0.4, 0.9, 0.0135, WOOD_PALE)
        cyl(root, 0.016, 0.1, (0, 0, 0.88), m=GALV(), r2=0.012, seg=12, name='ferrule', axis='Z')
        tube_along(root, [(0, 0, 0.93), (0, 0.04, 0.97), (0, 0.09, 0.96)], 0.007, GALV, name='neck')
        box(root, (0.15, 0.08, 0.004), (0, 0.11, 0.94), (60, 0, 0), GALV(), bev=0.001, name='blade')
        return {'muzzle': (0, 0.14, 0.9)}

    # ---- chainsaws and powered
    def build_industrial_chainsaw(root, st):
        p = chainsaw_kit(root, st, s=1.22, cover=YELLOW, bar_len=0.78)
        b = p['body']
        box(b, (0.14, 0.06, 0.05), (0, 0.33, 0.07), m=YELLOW(), bev=0.01, name='big_filter')
        tube_along(b, [(0.07, 0.12, -0.02), (0.09, 0.2, 0.0), (0.09, 0.3, 0.0)], 0.006, RUBBER, name='fuel_line')
        for i in range(3):
            box(b, (0.132, 0.012, 0.004), (0, 0.12 + i * 0.06, 0.08), m=BLACKENED(), bev=0.0, name=f'stripe{i}')
        return p

    def build_compact_chainsaw(root, st):
        p = chainsaw_kit(root, st, s=0.85, cover=mat_fn('mel_teal', (0.02, 0.3, 0.3), 0.1, 0.45), bar_len=0.3, name='saw')
        b = p['body']
        box(b, (0.1, 0.11, 0.07), (0, -0.0, 0.07), m=BLACKENED(), bev=0.01, name='battery')
        for i in range(4):
            box(b, (0.004, 0.012, 0.006), (0.051, -0.03 + i * 0.016, 0.07), m=glow('green', 3.0 if st.get('on') or i < 3 else 0.5), bev=0.0,
                name=f'charge{i}')
        return p

    def build_military_chainsaw(root, st):
        p = chainsaw_kit(root, st, s=1.05, cover=OLIVE, case=BLACKENED, bar_len=0.6, handle_m=OLIVE)
        b = p['body']
        for s_ in (-1, 1):
            box(b, (0.008, 0.2, 0.1), (s_ * 0.072, 0.21, -0.02), m=OLIVE(), bev=0.003, name=f'armour{s_}')
            for i in range(3):
                cyl(b, 0.005, 0.01, (s_ * 0.078, 0.14 + i * 0.07, 0.02), m=DARK_STEEL(), seg=6, name=f'bolt{s_}{i}', axis='X')
        e = 0.3 + 0.6
        flat_plate(b, [(e - 0.04, -0.02), (e + 0.07, 0.0), (e - 0.04, 0.025)], 0.012, DARK_STEEL, loc=(0.046, 0, 0), name='bar_spike')
        flat_plate(b, [(0.3, -0.036), (0.5, -0.045), (0.72, -0.04), (0.72, -0.03), (0.3, -0.03)], 0.016, DARK_STEEL, loc=(0.046, 0, 0), name='guard_rail')
        p['muzzle'] = (0.046 * 1.05, (e + 0.07) * 1.05, 0.0)
        return p

    def build_twin_chainsaw(root, st):
        p = chainsaw_kit(root, st, s=1.08, cover=PAINT_RED, bar_len=0.58, twin=True)
        b = p['body']
        box(b, (0.1, 0.05, 0.11), (0.012, 0.32, -0.01), m=PLASTIC_GREY(), bev=0.01, name='twin_gearbox')
        return p

    def build_energy_chainsaw(root, st):
        p = chainsaw_kit(root, st, s=1.0, cover=SCI_WHITE, case=SCI_DARK, bar_len=0.6, chain_glow='orange', handle_m=SCI_MID)
        b = p['body']
        on = st.get('on')
        for s_ in (-1, 1):
            box(b, (0.006, 0.12, 0.02), (s_ * 0.066, 0.2, 0.04), m=glow('orange', 4.0 if on else 0.4), bev=0.0, name=f'vent_glow{s_}')
        box(b, (0.11, 0.16, 0.02), (0, 0.2, 0.085), m=SCI_MID(), bev=0.005, name='top_plate')
        return p

    def build_chain_toothed_sword(root, st):
        """A two-handed sword whose edge is a running chain: the hilt along +Y (the right hand's
        grip at the origin), a motor housing for a guard, a side grip on the left of the housing,
        a sword-shaped bar with the chain round it. Started by its thumb switch."""
        on = st.get('on', False)
        cyl(root, 0.0142, 0.15, (0, -0.01, 0), m=LEATHER_DARK(), seg=16, bev=0.002, name='grip', axis='Y').scale = (0.9, 1, 1.05)
        for i in range(6):
            cyl(root, 0.0152, 0.008, (0, -0.075 + i * 0.026, 0), m=DARK_STEEL(), seg=16, name=f'grip_ring{i}', axis='Y').scale = (0.9, 1, 1.05)
        cyl(root, 0.022, 0.03, (0, -0.1, 0), m=DARK_STEEL(), r2=0.016, seg=8, bev=0.003, name='pommel', axis='Y').rotation_euler = (0, 0, R(180))
        box(root, (0.07, 0.16, 0.12), (0, 0.15, 0.0), m=PAINT_RED(), bev=0.014, name='housing')
        for i in range(5):
            box(root, (0.074, 0.008, 0.08), (0, 0.1 + i * 0.022, 0.0), m=DARK_STEEL(), bev=0.001, name=f'fin{i}')
        box(root, (0.014, 0.014, 0.01), (0, 0.06, 0.03), m=glow('red', 4.0 if on else 0.3), bev=0.002, name='switch')
        box(root, (0.03, 0.04, 0.04), (-0.05, 0.17, -0.02), m=DARK_STEEL(), bev=0.004, name='side_grip_root')
        cyl(root, 0.0135, 0.11, (-0.06, 0.18, -0.08), m=RUBBER(), seg=14, bev=0.002, name='side_grip', axis='Z')
        bar = [(0.23, -0.035), (0.9, -0.028), (0.98, 0.0), (0.92, 0.024), (0.23, 0.035)]
        prism(root, bar, 0.008, m=DARK_STEEL(), bev=0.001, name='bar')
        prism(root, inset(bar, 0.006), 0.0086, m=GALV(), bev=0.0, name='bar_face')
        path = [(0.23, -0.038), (0.9, -0.031), (0.985, 0.0), (0.92, 0.027), (0.23, 0.038)]
        chain_loop(root, path, 0.0, st.get('phase', 0.0), st.get('blur', False), name='chain')
        parts = {'muzzle': (0, 0.985, 0.0)}
        if st.get('sparks') is not None:
            spark_star(root, (0.0, 0.7, -0.035), 0.08, seed=5 + st['sparks'])
        return parts

    def build_electric_saw(root, st):
        """A reciprocating saw: a long motor body, the D-handle behind (the right hand), a rubber
        front boot (the left hand) and a long toothed blade that runs in and out."""
        on = st.get('on', False)
        cyl(root, 0.015, 0.11, (0, 0.0, 0), m=PLASTIC_GREY(), seg=16, bev=0.003, name='grip', axis='Y').scale = (0.9, 1, 1.1)
        tube_along(root, [(0, -0.06, 0.0), (0, -0.075, -0.03), (0, -0.065, -0.065), (0, 0.06, -0.07)], 0.012, PLASTIC_GREY, name='d_loop')
        prism(root, [(0.02, -0.014), (0.045, -0.012), (0.04, -0.03), (0.024, -0.03)], 0.01, m=BLACKENED(), bev=0.001, name='trigger')
        box(root, (0.08, 0.08, 0.09), (0, 0.09, -0.04), m=BLACKENED(), bev=0.012, name='battery')
        cyl(root, 0.042, 0.24, (0, 0.2, 0.0), m=mat_fn('mel_tool_blue', (0.03, 0.14, 0.42), 0.1, 0.45)(), seg=20, bev=0.006, name='motor', axis='Y')
        for i in range(6):
            box(root, (0.086, 0.006, 0.02), (0, 0.13 + i * 0.016, 0.02), m=BLACKENED(), bev=0.0, name=f'vent{i}')
        cyl(root, 0.04, 0.1, (0, 0.36, 0.0), m=RUBBER(), r2=0.032, seg=20, bev=0.004, name='boot', axis='Y')
        box(root, (0.05, 0.012, 0.06), (0, 0.42, -0.005), m=DARK_STEEL(), bev=0.003, name='shoe')
        out = 0.012 * math.sin(st.get('phase', 0.0) * math.tau) if on else 0.0
        bl = empty('blade', root, (0, out, 0))
        pts = [(0.4, -0.006), (0.62, -0.012), (0.64, 0.004), (0.62, 0.016), (0.4, 0.016)]
        prism(bl, pts, 0.0024, m=BLADE(), bev=0.0, name='blade')
        for i in range(24):
            y = 0.43 + i * 0.008
            prism(bl, [(y, -0.004 - (y - 0.4) * 0.03), (y + 0.004, -0.009 - (y - 0.4) * 0.03), (y + 0.008, -0.004 - (y - 0.4) * 0.03)], 0.0026,
                  m=DARK_STEEL(), bev=0.0, name=f'tooth{i}')
        if st.get('blur'):
            prism(root, [(0.4, -0.02), (0.66, -0.024), (0.66, 0.018), (0.4, 0.018)], 0.003, m=mat('mel_chain_blur', (0.32, 0.32, 0.33), 0.6, 0.55),
                  bev=0.0, name='fx_blade_blur')
        if st.get('sparks') is not None:
            spark_star(root, (0, 0.56, -0.02), 0.08, seed=5 + st['sparks'])
        box(root, (0.006, 0.006, 0.004), (0.0, 0.05, 0.02), m=glow('green', 4.0 if on else 0.2), bev=0.0, name='lamp')
        return {'muzzle': (0, 0.64, 0.0)}

    def build_circular_saw(root, st):
        """A circular saw held by its top handle (the right hand, along +Y) and front knob (the left);
        the blade turns in the slot of its guard, on the right side."""
        on = st.get('on', False)
        cyl(root, 0.015, 0.12, (0, 0.0, 0), m=PLASTIC_GREY(), seg=16, bev=0.003, name='grip', axis='Y').scale = (0.9, 1, 1.1)
        prism(root, [(0.02, -0.014), (0.045, -0.012), (0.04, -0.03), (0.024, -0.03)], 0.01, m=BLACKENED(), bev=0.001, name='trigger')
        tube_along(root, [(0, -0.06, 0.0), (0, -0.075, -0.04), (0, -0.06, -0.09)], 0.013, PLASTIC_GREY, name='handle_back')
        box(root, (0.02, 0.04, 0.06), (0, 0.07, -0.04), m=PLASTIC_GREY(), bev=0.006, name='handle_front')
        cyl(root, 0.048, 0.13, (-0.07, 0.07, -0.1), m=mat_fn('mel_tool_yellow', (0.8, 0.55, 0.02), 0.0, 0.45)(), seg=20, bev=0.006, name='motor', axis='X')
        cyl(root, 0.05, 0.02, (-0.14, 0.07, -0.1), m=BLACKENED(), seg=20, bev=0.004, name='motor_cap', axis='X')
        M.dome(root, 0.12, (0.01, 0.11, -0.11), scale=(0.35, 1, 1), m=mat_fn('mel_tool_yellow', (0.8, 0.55, 0.02), 0.0, 0.45)(), name='guard').rotation_euler = (
            0, R(90), 0)
        box(root, (0.12, 0.3, 0.006), (-0.04, 0.11, -0.2), m=GALV(), bev=0.002, name='shoe')
        disc = empty('disc', root, (0.03, 0.11, -0.11))
        disc.rotation_euler = (R(st.get('phase', 0.0) * 40), 0, 0)
        cyl(disc, 0.105, 0.0025, (0, 0, 0), m=BLADE(), seg=36, name='blade', axis='X')
        cyl(disc, 0.02, 0.006, (0, 0, 0), m=GALV(), seg=6, name='arbor_nut', axis='X')
        if st.get('blur'):
            cyl(disc, 0.112, 0.003, (0, 0, 0), m=mat('mel_chain_blur', (0.32, 0.32, 0.33), 0.6, 0.55), seg=36, name='fx_blur', axis='X')
        else:
            for k in range(24):
                a = k / 24 * math.tau
                prism(disc, [(math.cos(a) * 0.103, math.sin(a) * 0.103), (math.cos(a + 0.12) * 0.113, math.sin(a + 0.12) * 0.113),
                             (math.cos(a + 0.2) * 0.103, math.sin(a + 0.2) * 0.103)], 0.004, m=DARK_STEEL(), bev=0.0, name=f'tooth{k}')
        if st.get('sparks') is not None:
            spark_star(root, (0.03, 0.2, -0.19), 0.08, seed=5 + st['sparks'])
        cyl(root, 0.016, 0.06, (-0.03, 0.2, -0.04), m=RUBBER(), seg=14, bev=0.004, name='front_knob', axis='Z')
        return {'muzzle': (0.03, 0.2, -0.2)}

    def build_angle_grinder(root, st):
        """A big angle grinder with a cutting wheel: the right hand on the motor body (along +Y), the
        left on the side handle; the wheel's guard towards the face."""
        cyl(root, 0.026, 0.26, (0, 0.04, 0.0), m=mat_fn('mel_tool_green', (0.05, 0.3, 0.12), 0.1, 0.45)(), seg=18, bev=0.006, name='body', axis='Y')
        cyl(root, 0.022, 0.05, (0, -0.11, 0.0), m=BLACKENED(), r2=0.016, seg=14, bev=0.004, name='tail', axis='Y').rotation_euler = (0, 0, R(180))
        tube_along(root, [(0, -0.13, 0.0), (0, -0.16, -0.02), (0, -0.2, -0.03)], 0.005, RUBBER, name='cable')
        box(root, (0.012, 0.07, 0.012), (0, 0.0, 0.026), m=BLACKENED(), bev=0.003, name='switch_slide')
        box(root, (0.07, 0.07, 0.06), (0, 0.2, 0.0), m=GALV(), bev=0.01, name='gear_head')
        cyl(root, 0.012, 0.11, (-0.09, 0.2, 0.0), m=RUBBER(), seg=14, bev=0.003, name='side_handle', axis='X')
        disc = empty('disc', root, (0, 0.24, -0.06))
        disc.rotation_euler = (0, 0, R(st.get('phase', 0.0) * 40))
        cyl(disc, 0.09, 0.003, (0, 0, 0), m=mat_fn('mel_abrasive', (0.18, 0.17, 0.16), 0.0, 0.9)(), seg=32, name='wheel', axis='Z')
        cyl(disc, 0.02, 0.005, (0, 0, 0), m=GALV(), seg=6, name='nut', axis='Z')
        if st.get('blur'):
            cyl(disc, 0.092, 0.0035, (0, 0, 0), m=mat('mel_chain_blur', (0.32, 0.32, 0.33), 0.6, 0.55), seg=32, name='fx_blur', axis='Z')
        M.dome(root, 0.1, (0, 0.24, -0.052), scale=(1, 1, 0.25), m=GALV(), name='guard').scale = (1, 1, -1)
        if st.get('sparks') is not None:
            spark_star(root, (0, 0.33, -0.06), 0.1, seed=5 + st['sparks'])
        return {'muzzle': (0, 0.33, -0.06)}

    def build_rotary_cutter(root, st):
        """A petrol cut-off saw: the engine and rear handle of a chainsaw, a long arm forward and a
        big guarded cutting disc at its end."""
        p = chainsaw_kit(root, st, s=1.05, cover=mat_fn('mel_tool_red', (0.55, 0.05, 0.03), 0.1, 0.4), bar_len=0.0)
        b = p['body']
        box(b, (0.05, 0.36, 0.06), (0.06, 0.48, -0.02), m=PLASTIC_GREY(), bev=0.01, name='arm')
        disc = empty('disc', b, (0.1, 0.62, -0.02))
        disc.rotation_euler = (R(st.get('phase', 0.0) * 40), 0, 0)
        cyl(disc, 0.17, 0.004, (0, 0, 0), m=mat_fn('mel_abrasive', (0.18, 0.17, 0.16), 0.0, 0.9)(), seg=40, name='wheel', axis='X')
        cyl(disc, 0.03, 0.008, (0, 0, 0), m=GALV(), seg=6, name='nut', axis='X')
        if st.get('blur'):
            cyl(disc, 0.172, 0.0045, (0, 0, 0), m=mat('mel_chain_blur', (0.32, 0.32, 0.33), 0.6, 0.55), seg=40, name='fx_blur', axis='X')
        g = empty('guard', b, (0.09, 0.62, -0.02))
        g.rotation_euler = (R(-40), 0, 0)
        M.dome(g, 0.18, (0, 0, 0), scale=(1, 1, 1), m=mat_fn('mel_tool_red', (0.55, 0.05, 0.03), 0.1, 0.4)(), name='guard_shell').scale = (0.22, 1, 1)
        p['muzzle'] = (0.1 * 1.05, 0.79 * 1.05, -0.02)
        if st.get('sparks') is not None:
            spark_star(b, (0.1, 0.7, -0.16), 0.1, seed=5 + st['sparks'])
        return p

    def build_plasma_cutter(root, st):
        """A heavy plasma torch: the right hand on its pistol grip (along +Y), the left on the
        insulated barrel; a hose to the back; the arc between the nozzle's two electrodes."""
        on = st.get('on', False)
        cyl(root, 0.016, 0.1, (0, 0.0, 0.0), m=RUBBER(), seg=16, bev=0.003, name='grip', axis='Y').scale = (0.85, 1, 1.15)
        prism(root, [(0.03, -0.016), (0.055, -0.014), (0.05, -0.036), (0.032, -0.036)], 0.01, m=YELLOW(), bev=0.001, name='trigger')
        box(root, (0.05, 0.08, 0.06), (0, 0.07, 0.03), m=SCI_DARK(), bev=0.01, name='head')
        cyl(root, 0.026, 0.2, (0, 0.2, 0.04), m=mat_fn('mel_ceramic', (0.6, 0.56, 0.48), 0.0, 0.5)(), seg=18, bev=0.004, name='barrel', axis='Y')
        for i in range(5):
            cyl(root, 0.029, 0.008, (0, 0.12 + i * 0.03, 0.04), m=COPPER(), seg=18, name=f'coil{i}', axis='Y')
        cyl(root, 0.02, 0.05, (0, 0.32, 0.04), m=COPPER(), r2=0.012, seg=16, bev=0.002, name='nozzle', axis='Y')
        for s_ in (-1, 1):
            rod(root, (s_ * 0.012, 0.34, 0.04), (s_ * 0.016, 0.38, 0.04), 0.004, m=DARK_STEEL(), seg=6, name=f'electrode{s_}')
        tube_along(root, [(0, -0.05, -0.0), (0, -0.09, -0.03), (0.02, -0.14, -0.1), (0.05, -0.2, -0.2)], 0.012, RUBBER, name='hose')
        if on:
            k = st.get('glow', 1.0) * (1.6 if st.get('blur') else 1.0)
            ln = 0.07 if st.get('blur') else 0.04
            cyl(root, 0.006, ln, (0, 0.39 + ln / 2, 0.04), m=glow('blue', 10.0 * k, core=True), r2=0.002, seg=10, name='fx_arc', axis='Y')
            cyl(root, 0.016, ln * 1.1, (0, 0.39 + ln / 2, 0.04), m=halo_mat('blue', 0.4, 4.0 * k), r2=0.006, seg=12, name='fx_arc_halo', axis='Y')
        box(root, (0.003, 0.03, 0.012), (0.026, 0.07, 0.04), m=glow('cyan', 4.0 if on else 0.3), bev=0.0, name='ready_lamp')
        if st.get('sparks') is not None:
            spark_star(root, (0, 0.45, 0.02), 0.08, seed=5 + st['sparks'])
        return {'muzzle': (0, 0.43, 0.04)}

    def build_shock_baton(root, st):
        g = st.get('glow', 1.0)
        oval(root, -0.075, 0.07, 0.0145, RUBBER, sx=1, sy=1)
        for i in range(6):
            cyl(root, 0.0155, 0.008, (0, 0, -0.06 + i * 0.024), m=POLY(), seg=14, name=f'ring{i}', axis='Z')
        cyl(root, 0.018, 0.04, (0, 0, 0.09), m=SCI_DARK(), seg=16, bev=0.003, name='collar', axis='Z')
        box(root, (0.01, 0.014, 0.008), (0, 0.016, 0.05), m=YELLOW(), bev=0.002, name='switch')
        cyl(root, 0.0125, 0.32, (0, 0, 0.27), m=SCI_MID(), seg=14, name='shaft', axis='Z')
        for i in range(3):
            M.torus(root, 0.0145, 0.003, (0, 0, 0.18 + i * 0.1), (0, 0, 0), m=COPPER(), seg=16, seg2=5, name=f'coil{i}')
        cyl(root, 0.016, 0.03, (0, 0, 0.44), m=SCI_DARK(), seg=14, bev=0.004, name='tip', axis='Z')
        for s_ in (-1, 1):
            rod(root, (0, s_ * 0.01, 0.45), (0, s_ * 0.012, 0.48), 0.003, m=COPPER(), seg=6, name=f'prong{s_}')
        if g > 0.95:
            ball(root, 0.01, (0, 0, 0.485), m=glow('cyan', 10.0 * g, core=True), name='spark')
            ball(root, 0.03, (0, 0, 0.485), m=halo_mat('cyan', 0.35, 3.0 * g), name='fx_halo')
            for k in range(4):
                a = k / 4 * math.tau
                rod(root, (0, 0, 0.485), (math.cos(a) * 0.03, math.sin(a) * 0.03, 0.47 + 0.02 * (k % 2)), 0.0016, m=glow('cyan', 8.0 * g, core=True), seg=4,
                    name=f'fx_bolt{k}')
        return {'muzzle': (0, 0.0, 0.48)}

    def build_powered_hammer(root, st):
        """A two-handed sledge with a piston in its head: the piston fires out on the strike."""
        g = st.get('glow', 1.0)
        haft(root, -0.36, 0.66, 0.017, SCI_DARK, grips=((-0.34, -0.14, 6), (0.0, 0.12, 3)), gm=RUBBER)
        head = empty('head', root, (0, 0.0, 0.68))
        box(head, (0.1, 0.18, 0.12), (0, -0.01, 0), m=SCI_MID(), bev=0.012, name='block')
        cyl(head, 0.05, 0.06, (0, -0.12, 0), m=DARK_STEEL(), seg=18, bev=0.004, name='back_cap', axis='Y')
        for i in range(3):
            box(head, (0.104, 0.008, 0.08), (0, -0.07 + i * 0.03, 0.0), m=SCI_DARK(), bev=0.001, name=f'fin{i}')
        out = 0.06 if st.get('frame') in ('heavy3', 'light2') else 0.0
        cyl(head, 0.036, 0.08, (0, 0.1 + out, 0), m=POLISHED(), seg=18, bev=0.003, name='piston', axis='Y')
        cyl(head, 0.052, 0.03, (0, 0.15 + out, 0), m=DARK_STEEL(), seg=18, bev=0.006, name='face', axis='Y')
        for s_ in (-1, 1):
            box(head, (0.006, 0.1, 0.02), (s_ * 0.052, -0.01, 0.03), m=glow('orange', 4.0 * g * (1.6 if out else 1.0)), bev=0.0, name=f'heat{s_}')
        tube_along(root, [(0.03, -0.08, 0.66), (0.035, 0.0, 0.5), (0.03, 0.0, 0.3)], 0.006, RUBBER, name='pipe')
        box(root, (0.04, 0.05, 0.1), (0, 0.0, 0.25), m=SCI_DARK(), bev=0.006, name='cell')
        if out:
            puff(head, (0, 0.03, 0.06), 0.035, seed=4)
        return {'muzzle': (0, 0.165 + out, 0.68)}

    def forearm_frame(hand):
        """The frame of the forearm behind a fist (in the weapon's space): +Y along the forearm towards
        the hand, +Z the back of the hand, the origin at the wrist. For a pickup (no hand), a made-up
        forearm lying along the weapon's -Y."""
        if hand is None:
            return Matrix(((0, 0, 1, 0.0), (0, 1, 0, -0.02), (-1, 0, 0, 0.0), (0, 0, 0, 1)))
        Mh = hand.M
        e = Mh.inverted() @ Vector(hand.elbow_p)
        yf = (-e).normalized()
        zf = Vector((0, 0, 1))
        zf = (zf - zf.dot(yf) * yf).normalized()
        return Mh @ Matrix((yf.cross(zf), yf, zf)).transposed().to_4x4()

    def on_forearm(root, st, parts, make):
        """make(arm, parts) builds parts in the forearm's frame (see forearm_frame): once the hand has
        gripped, or at once for the pickup."""
        def after(root_, hand, parts_):
            F = forearm_frame(hand)
            arm = empty('forearm', root_)
            arm.matrix_basis = F
            tip = make(arm, parts_)
            if tip is not None:
                parts_['muzzle'] = tuple(F @ Vector(tip))
        if st.get('frame') == 'pickup':
            after(root, None, parts)
        else:
            parts['after_hand'] = after
        return parts

    def build_mechanical_claw(root, st):
        """A forearm gauntlet with three long hydraulic talons over the fist (the fist grips a bar
        inside): the claws open (idle) or snapped shut (the strikes)."""
        shut = st.get('frame') in ('light2', 'heavy3', 'heavy4')
        box(root, (0.024, 0.018, 0.1), (0, 0.0, 0.0), m=SCI_DARK(), bev=0.004, name='palm_bar')

        def make(arm, parts):
            box(arm, (0.09, 0.17, 0.026), (0.0, -0.1, 0.046), m=SCI_MID(), bev=0.01, name='plate')
            for s_ in (-1, 1):
                box(arm, (0.012, 0.16, 0.05), (s_ * 0.046, -0.1, 0.022), m=SCI_MID(), bev=0.005, name=f'side{s_}')
            for i in range(3):
                box(arm, (0.08, 0.012, 0.034), (0, -0.16 + i * 0.05, 0.05), m=SCI_DARK(), bev=0.002, name=f'rib{i}')
            for k, x in enumerate((-0.026, 0.0, 0.026)):
                cyl(arm, 0.007, 0.12, (x, -0.06, 0.072), m=POLISHED(), seg=10, name=f'ram{k}', axis='Y')
            box(arm, (0.08, 0.06, 0.03), (0, 0.02, 0.06), m=SCI_DARK(), bev=0.008, name='knuckle_mount')
            lift = -0.03 if shut else 0.03
            for k, x in enumerate((-0.03, 0.0, 0.03)):
                pts = [Vector((x, 0.04, 0.07)), Vector((x * 1.1, 0.12, 0.075 + lift * 0.4)), Vector((x * 1.2, 0.2, 0.06 + lift)),
                       Vector((x * 1.25, 0.26, 0.03 + lift * 1.5))]
                for i in range(3):
                    rod(arm, pts[i], pts[i + 1], 0.01 - i * 0.0025, m=DARK_STEEL() if i < 2 else POLISHED(), r2=0.0075 - i * 0.0025 if i < 2 else 0.0008,
                        seg=8, name=f'talon{k}{i}')
                ball(arm, 0.01, tuple(pts[0]), m=POLISHED(), name=f'hinge{k}')
            return (0, 0.26, 0.03 + lift * 1.5)
        return on_forearm(root, st, {'muzzle': (0, 0.2, 0.0)}, make)


    # ---- fantasy
    def runes(parent, z0, z1, c, g, n=6, y=0.0, w=0.006, name='rune'):
        """Glowing rune marks down the middle of a blade (small bars and chevrons)."""
        for i in range(n):
            z = z0 + (z1 - z0) * (i + 0.5) / n
            if i % 3 == 0:
                box(parent, (0.0112, w, 0.022), (0, y, z), m=glow(c, 5.0 * g, core=True), bev=0.0, name=f'{name}{i}')
            elif i % 3 == 1:
                for s in (-1, 1):
                    box(parent, (0.0112, w * 0.8, 0.014), (0, y + s * 0.004, z), (s * 35, 0, 0), glow(c, 5.0 * g, core=True), bev=0.0, name=f'{name}{i}{s}')
            else:
                box(parent, (0.0112, w * 2.2, w), (0, y, z), m=glow(c, 5.0 * g, core=True), bev=0.0, name=f'{name}{i}')

    def build_enchanted_sword(root, st):
        g = st.get('glow', 1.0)
        wrap_grip(root, -0.07, 0.042, 0.0132, CORD_BLUE, m2=mat_fn('mel_silver', (0.75, 0.76, 0.8), 1.0, 0.2), n=6)
        ball(root, 0.02, (0, 0, -0.088), m=glow('blue', 1.2 * g), name='pommel_orb')
        tube_along(root, [(0, -0.07, 0.07), (0, -0.05, 0.05), (0, 0.05, 0.05), (0, 0.07, 0.07)], 0.0065, mat_fn('mel_silver', (0.75, 0.76, 0.8), 1.0, 0.2),
                   name='guard')
        straight_blade(root, 0.058, 0.68, 0.04, 0.034, 0.08, ew=0.007, body=mat_fn('mel_pale_steel', (0.62, 0.68, 0.78), 0.9, 0.25))
        runes(root, 0.1, 0.5, 'blue', g, n=7)
        prism(root, [(-0.03, 0.058), (0.03, 0.058), (0.026, 0.74), (0.0, 0.78), (-0.026, 0.74)], 0.02, m=halo_mat('blue', 0.18, 1.6 * g), bev=0.0,
              name='fx_aura')
        return {'muzzle': (0, 0.0, 0.738)}

    def build_cursed_sword(root, st):
        g = st.get('glow', 1.0)
        wrap_grip(root, -0.075, 0.045, 0.0135, LEATHER_DARK, m2=IRON, n=6)
        M.flat(ball(root, 0.024, (0, 0, -0.095), scale=(0.9, 1.1, 1.0), m=BONE(), name='skull'))
        for s in (-1, 1):
            ball(root, 0.0055, (0.019, s * 0.008, -0.092), m=glow('toxic', 6.0 * g, core=True), name=f'eye{s}')
        wings = [(-0.1, 0.03), (-0.07, 0.05), (-0.03, 0.046), (0.03, 0.046), (0.07, 0.05), (0.1, 0.03), (0.08, 0.07), (0.03, 0.068), (0.0, 0.08),
                 (-0.03, 0.068), (-0.08, 0.07)]
        flat_plate(root, wings, 0.018, IRON, name='guard')
        n = 16
        edge, back = [], []
        for i in range(n + 1):
            t = i / n
            z = 0.076 + 0.62 * t
            w = 0.022 * (1 - t * 0.55)
            jag = 0.008 if i % 2 else 0.0
            edge.append((w + jag, z))
            back.append((-w - (0.006 if i % 3 == 0 else 0.0), z))
        pts = edge + [(0.0, 0.76)] + back[::-1]
        blade(root, pts, 0.0072, body=mat_fn('mel_cursed_steel', (0.07, 0.08, 0.06), 0.8, 0.4), edge=lambda: glow('toxic', 2.2 * g), ew=0.004,
              sharp=[True] * (len(pts) - 1) + [False])
        box(root, (0.0078, 0.008, 0.46), (0, 0, 0.32), m=glow('toxic', 4.0 * g, core=True), bev=0.0, name='crack')
        return {'muzzle': (0, 0.0, 0.76)}

    def build_dragonbone_sword(root, st):
        haft(root, -0.24, 0.06, 0.0155, LEATHER_DARK)
        bands(root, -0.22, 0.04, 7, 0.0168, LEATHER, w=0.018)
        # a claw for a pommel, a vertebra for the guard, a long jagged tooth-and-bone blade
        for k in range(3):
            a = k / 3 * math.tau
            rod(root, (0, 0, -0.25), (math.cos(a) * 0.03, math.sin(a) * 0.03, -0.31), 0.008, m=BONE(), r2=0.002, seg=8, name=f'claw{k}')
        M.flat(ball(root, 0.05, (0, 0, 0.09), scale=(0.7, 1.6, 0.6), m=BONE(), name='vertebra'))
        for s in (-1, 1):
            rod(root, (0, s * 0.05, 0.09), (0, s * 0.13, 0.14), 0.014, m=BONE(), r2=0.004, seg=8, name=f'process{s}')
        pts = [(-0.04, 0.12), (0.045, 0.12), (0.06, 0.4), (0.052, 0.7), (0.04, 0.95), (0.0, 1.08), (-0.03, 0.95), (-0.04, 0.7), (-0.05, 0.4)]
        flat_plate(root, pts, 0.028, BONE, name='blade_bone')
        rnd = random.Random(8)
        for i in range(14):
            z = 0.16 + i * 0.058
            w = 0.05 - (z - 0.12) * 0.03
            M.flat(prism(root, [(w - 0.01, z), (w + 0.03 + rnd.uniform(0, 0.012), z + 0.018), (w - 0.006, z + 0.04)], 0.012, m=mat_fn('mel_tooth',
                                                                                                                                (0.82, 0.78, 0.66), 0.0,
                                                                                                                                0.35)(), bev=0.0,
                         name=f'tooth{i}'))
        for i in range(6):
            box(root, (0.03, 0.06, 0.008), (0, 0.0, 0.2 + i * 0.13), m=mat_fn('mel_bone_dark', (0.4, 0.34, 0.24), 0.0, 0.6)(), bev=0.003, name=f'seam{i}')
        return {'muzzle': (0, 0.0, 1.08)}

    def build_crystal_sword(root, st):
        g = st.get('glow', 1.0)
        cr = lambda: M.see_through('mel_crystal', (0.45, 0.8, 0.95), 0.55, emit=(0.3, 0.7, 1.0), strength=0.6 * g, rough=0.05)
        wrap_grip(root, -0.07, 0.042, 0.013, mat_fn('mel_silver', (0.75, 0.76, 0.8), 1.0, 0.2), m2=CORD_BLUE, n=5)
        crystal_tip(root, (0, 0, -0.09), 0.016, 0.05, cr(), name='pommel')
        for s in (-1, 1):
            crystal_tip(root, (0, s * 0.05, 0.06), 0.014, 0.08, cr(), rot=(s * -70, 0, 0), name=f'guard{s}')
        pts = [(-0.022, 0.06), (0.022, 0.06), (0.036, 0.3), (0.03, 0.56), (0.0, 0.76), (-0.03, 0.56), (-0.036, 0.3)]
        M.flat(prism(root, pts, 0.016, m=cr(), bev=0.0, name='blade'))
        M.flat(prism(root, [(y * 0.4, z) for y, z in pts], 0.02, m=glow('cyan', 2.5 * g), bev=0.0, name='blade_core'))
        for k, (y, z, a) in enumerate(((0.03, 0.2, 40), (-0.034, 0.36, -45), (0.03, 0.48, 35))):
            crystal_tip(root, (0, y, z), 0.01, 0.07, cr(), rot=(-a, 0, 0), name=f'shard{k}')
        return {'muzzle': (0, 0.0, 0.76)}

    def build_rune_blade(root, st):
        g = st.get('glow', 1.0)
        wrap_grip(root, -0.072, 0.044, 0.0135, LEATHER, m2=BRONZE, n=6)
        cyl(root, 0.022, 0.03, (0, 0, -0.09), m=BRONZE(), seg=6, bev=0.003, name='pommel', axis='X')
        box(root, (0.024, 0.13, 0.018), (0, 0, 0.055), m=BRONZE(), bev=0.004, name='guard')
        for s in (-1, 1):
            box(root, (0.026, 0.02, 0.03), (0, s * 0.068, 0.055), m=BRONZE(), bev=0.004, name=f'guard_block{s}')
        pts = [(-0.03, 0.064), (0.03, 0.064), (0.038, 0.5), (0.04, 0.6), (0.0, 0.72), (-0.04, 0.6), (-0.038, 0.5)]
        blade(root, pts, 0.008, body=DARK_STEEL, ew=0.006, sharp=[False, True, True, True, True, True, True])
        runes(root, 0.09, 0.6, 'orange', g, n=9)
        return {'muzzle': (0, 0.0, 0.72)}

    def build_demon_blade(root, st):
        g = st.get('glow', 1.0)
        wrap_grip(root, -0.074, 0.044, 0.0135, LEATHER_RED, m2=BLACKENED, n=6)
        for s in (-1, 1):
            tube_along(root, [(0, s * 0.012, -0.08), (0, s * 0.03, -0.1), (0, s * 0.036, -0.13), (0, s * 0.026, -0.15)], 0.007, BLACKENED, name=f'horn{s}')
        horns = [(-0.1, 0.12), (-0.08, 0.07), (-0.03, 0.046), (0.03, 0.046), (0.08, 0.07), (0.1, 0.12), (0.06, 0.08), (0.0, 0.07), (-0.06, 0.08)]
        flat_plate(root, horns, 0.02, BLACKENED, name='guard')
        ball(root, 0.014, (0, 0, 0.06), m=glow('red', 5.0 * g, core=True), name='eye')
        pts, sharp, tip = bent_outline(0.07, 0.62, lambda t: 8 * math.sin(t * math.pi * 1.5), lambda t: 0.024 - 0.006 * t + (0.012 if 0.3 < t < 0.4 else 0),
                                       lambda t: 0.02 - 0.006 * t + (0.016 if 0.55 < t < 0.62 else 0), n=20, tip=0.06)
        blade(root, pts, 0.0078, body=mat_fn('mel_demon_steel', (0.12, 0.02, 0.015), 0.8, 0.35), edge=lambda: glow('red', 2.2 * g), ew=0.005, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_holy_sword(root, st):
        g = st.get('glow', 1.0)
        wrap_grip(root, -0.08, 0.044, 0.0135, mat_fn('mel_white_leather', (0.72, 0.68, 0.6), 0.0, 0.55), m2=GOLD, n=6)
        ball(root, 0.022, (0, 0, -0.1), scale=(0.8, 1, 1), m=GOLD(), name='pommel')
        flat_plate(root, [(-0.13, 0.05), (-0.13, 0.072), (0.13, 0.072), (0.13, 0.05)], 0.022, GOLD, name='cross')
        for s in (-1, 1):
            flat_plate(root, [(s * 0.13, 0.04), (s * 0.155, 0.061), (s * 0.13, 0.082)], 0.022, GOLD, name=f'cross_end{s}')
        ball(root, 0.016, (0, 0, 0.061), m=glow('gold', 5.0 * g, core=True), name='sun')
        straight_blade(root, 0.072, 0.78, 0.05, 0.042, 0.09, t=0.0076, ew=0.008, body=mat_fn('mel_bright_steel', (0.8, 0.8, 0.78), 1.0, 0.18))
        box(root, (0.0082, 0.01, 0.58), (0, 0, 0.38), m=GOLD(), bev=0.0, name='inlay')
        prism(root, [(-0.034, 0.072), (0.034, 0.072), (0.03, 0.85), (0.0, 0.9), (-0.03, 0.85)], 0.024, m=halo_mat('gold', 0.2, 2.0 * g), bev=0.0,
              name='fx_aura')
        return {'muzzle': (0, 0.0, 0.852)}

    def build_shadow_blade(root, st):
        g = st.get('glow', 1.0)
        wrap_grip(root, -0.068, 0.04, 0.0128, CORD_BLACK, m2=BLACKENED, n=6)
        cyl(root, 0.016, 0.03, (0, 0, -0.085), m=BLACKENED(), r2=0.004, seg=6, name='pommel_spike', axis='Z').rotation_euler = (R(180), 0, 0)
        pts, sharp, tip = bent_outline(0.05, 0.58, lambda t: -18 * t ** 1.4, lambda t: 0.012 + 0.02 * t * (1 - t) * 4 * 0.5, lambda t: 0.01, n=16,
                                       tip=0.06, tip_off=-0.01, false_edge=0.25)
        blade(root, pts, 0.006, body=mat_fn('mel_shadow', (0.015, 0.012, 0.02), 0.6, 0.3), edge=lambda: glow('violet', 2.6 * g), ew=0.004, sharp=sharp)
        prism(root, [(y + (0.008 if i < len(pts) / 2 else -0.008), z) for i, (y, z) in enumerate(pts)], 0.02, m=halo_mat('violet', 0.28, 1.5 * g), bev=0.0,
              name='fx_smoke')
        return {'muzzle': (0, tip[0], tip[1])}

    def build_giant_club(root, st):
        prof = [(-0.34, 0.0), (-0.33, 0.024), (-0.2, 0.026), (0.0, 0.028), (0.2, 0.045), (0.4, 0.07), (0.6, 0.09), (0.74, 0.095), (0.8, 0.07), (0.82, 0.0)]
        lathe(root, prof, WOOD_DARK, seg=12, name='club')
        rnd = random.Random(12)
        for k in range(8):
            z = 0.3 + k * 0.06
            a = rnd.uniform(0, math.tau)
            r = 0.045 + (z - 0.2) * 0.09
            ball(root, 0.03, (math.cos(a) * r, math.sin(a) * r, z), scale=(1, 1, 1.4), m=WOOD_DARK(), name=f'knot{k}')
        for z in (0.45, 0.68):
            cyl(root, 0.075 + (z - 0.4) * 0.06, 0.03, (0, 0, z), m=RUST(), seg=14, bev=0.003, name=f'band{z}', axis='Z')
        bands(root, -0.3, 0.06, 8, 0.03, LEATHER, w=0.03)
        return {'muzzle': (0, 0.0, 0.78)}

    def build_death_scythe(root, st):
        g = st.get('glow', 1.0)
        n = 30
        pts = []
        for i in range(n + 1):
            z = -0.4 + 1.5 * i / n
            pts.append((0.0, 0.025 * math.sin(i * 0.5) + 0.04 * (z / 1.1) ** 2, z))
        tube_along(root, pts, 0.017, WOOD_DARK, seg=8, name='snath')
        for k, z in enumerate((-0.0, 0.42)):
            rod(root, (0.0, 0.02, z), (0.0, 0.1, z + 0.02), 0.011, m=WOOD_DARK(), seg=8, name=f'nib{k}')
        top = Vector(pts[-1])
        M.flat(ball(root, 0.04, tuple(top), scale=(0.9, 1.0, 1.1), m=BONE(), name='skull'))
        for s in (-1, 1):
            ball(root, 0.007, (0.034, top.y + s * 0.014, top.z + 0.004), m=glow('green', 6.0 * g, core=True), name=f'eye{s}')
        # the long blade curving round from the top, the edge underneath
        cs = []
        for i in range(17):
            t = i / 16
            a = R(-10 - 70 * t)
            cs.append((top.y + 0.02 + math.cos(a) * 0.0 + 0.62 * t, top.z - 0.02 - 0.2 * t * t))
        edge = [(y, z - 0.07 * (1 - t) - 0.012) for t, (y, z) in zip([i / 16 for i in range(17)], cs)]
        back = [(y, z + 0.012) for y, z in cs]
        outline = back + [(cs[-1][0] + 0.06, cs[-1][1] - 0.06)] + edge[::-1]
        blade(root, outline, 0.008, body=mat_fn('mel_old_steel', (0.18, 0.19, 0.2), 0.8, 0.5), edge=lambda: glow('green', 1.4 * g), ew=0.008,
              sharp=[False] * 16 + [True, True] + [True] * 16 + [False])
        return {'muzzle': (0, cs[-1][0] + 0.06, cs[-1][1] - 0.06)}

    def build_bone_axe(root, st):
        """A great jawbone lashed to a femur: the teeth are the edge."""
        lathe(root, [(-0.12, 0.0), (-0.115, 0.024), (-0.09, 0.02), (0.0, 0.016), (0.3, 0.017), (0.42, 0.024), (0.46, 0.028), (0.48, 0.0)], BONE, seg=14,
              name='femur')
        ball(root, 0.028, (0.0, 0.0, -0.12), scale=(1.4, 1, 1), m=BONE(), name='knuckle')
        bands(root, -0.08, 0.06, 5, 0.019, LEATHER, w=0.02)
        jaw = [(0.0, 0.3), (0.05, 0.28), (0.12, 0.3), (0.2, 0.34), (0.22, 0.4), (0.2, 0.46), (0.15, 0.48), (0.08, 0.44), (0.0, 0.46)]
        flat_plate(root, jaw, 0.026, BONE, name='jaw')
        for i in range(7):
            t = i / 6
            y = 0.2 + 0.024 * math.sin(t * math.pi)
            z = 0.33 + 0.13 * t
            cyl(root, 0.009, 0.03, (0, y + 0.012, z), m=mat_fn('mel_tooth', (0.82, 0.78, 0.66), 0.0, 0.35)(), r2=0.002, seg=6, name=f'tooth{i}', axis='Y')
        for z in (0.34, 0.42):
            for k in range(3):
                M.torus(root, 0.024, 0.003, (0, 0.0, z + k * 0.008), (0, 0, 0), m=CORD(), seg=14, seg2=5, name=f'lash{z}{k}')
        return {'muzzle': (0, 0.23, 0.4)}

    def build_living_blade(root, st):
        """A blade grown, not made: a fleshy hilt that wraps the hand, ribbed chitin, a pulsing vein."""
        g = st.get('glow', 1.0)
        flesh = mat_fn('mel_flesh', (0.4, 0.12, 0.1), 0.0, 0.4)
        lathe(root, [(-0.075, 0.0), (-0.07, 0.016), (-0.04, 0.0165), (0.0, 0.0155), (0.04, 0.017), (0.06, 0.024), (0.07, 0.0)], flesh, seg=14, name='hilt')
        for i in range(4):
            M.torus(root, 0.0165, 0.003, (0, 0, -0.05 + i * 0.026), (0, 0, 0), m=mat_fn('mel_sinew', (0.55, 0.32, 0.25), 0.0, 0.5)(), seg=14, seg2=5,
                    name=f'sinew{i}')
        ball(root, 0.014, (0, 0.012, 0.064), m=glow('orange', 2.5 * g), name='eye')
        pts, sharp, tip = bent_outline(0.07, 0.54, lambda t: 14 * t * t, lambda t: 0.024 - 0.012 * t, lambda t: 0.02 - 0.01 * t, n=14, tip=0.05)
        blade(root, pts, 0.01, body=mat_fn('mel_chitin', (0.12, 0.06, 0.04), 0.2, 0.25), edge=mat_fn('mel_chitin_edge', (0.5, 0.42, 0.3), 0.2, 0.2), ew=0.006,
              sharp=sharp)
        for i in range(8):
            t = (i + 0.5) / 8
            box(root, (0.0105, 0.012, 0.006), (0, -0.004 + 0.06 * t * t, 0.09 + 0.5 * t), m=mat_fn('mel_chitin_ridge', (0.2, 0.1, 0.07), 0.2, 0.3)(),
                bev=0.001, name=f'ridge{i}')
        tube_along(root, [(0.0055, -0.006, 0.07), (0.0055, 0.0, 0.2), (0.0055, 0.02, 0.35), (0.0055, 0.05, 0.5)], 0.0025,
                   lambda: glow('orange', 3.0 * g), name='vein')
        return {'muzzle': (0, tip[0], tip[1])}

    def build_tentacle_whip(root, st):
        """A stiff fleshy handle and a long tentacle with suckers underneath; in the strikes it lashes
        straight out, otherwise it curls."""
        g = st.get('glow', 1.0)
        flesh = mat_fn('mel_tentacle', (0.22, 0.08, 0.2), 0.0, 0.35)
        lathe(root, [(-0.075, 0.0), (-0.07, 0.016), (0.0, 0.0155), (0.05, 0.018), (0.07, 0.0)], mat_fn('mel_flesh', (0.4, 0.12, 0.1), 0.0, 0.4), seg=14,
              name='hilt')
        f = st.get('frame')
        curl = {'light2': 0.1, 'heavy3': 0.05, 'heavy4': 0.4, 'light3': 0.6, 'heavy2': 1.6, 'heavy1': 1.3, 'light1': 1.2}.get(f, 2.2)
        p = Vector((0, 0, 0.065))
        d = Vector((0, 0, 1))
        n = 16
        pts = [tuple(p)]
        for i in range(n):
            a = curl * (i / n) ** 1.5 * 1.4
            d = Vector((0, math.sin(a), math.cos(a)))
            p = p + d * 0.045
            pts.append(tuple(p))
        for i in range(n):
            r = 0.02 * (1 - i / n) + 0.004
            rod(root, pts[i], pts[i + 1], r, m=flesh(), r2=0.02 * (1 - (i + 1) / n) + 0.004, seg=10, name=f'seg{i}')
            if i % 2 == 0 and i < n - 2:
                a_ = Vector(pts[i])
                b_ = Vector(pts[i + 1])
                dd = (b_ - a_).normalized()
                nrm = Vector((0, dd.z, -dd.y))
                ball(root, r * 0.45, tuple((a_ + b_) / 2 + nrm * r * 0.85), m=mat_fn('mel_sucker', (0.6, 0.4, 0.45), 0.0, 0.4)(), name=f'sucker{i}')
        ball(root, 0.012, pts[-1], m=glow('violet', 3.0 * g), name='tip')
        return {'muzzle': pts[-1]}

    def build_relic_axe(root, st):
        """An ancient relic: a corroded bronze head of nested rings around a dim stone, on a haft
        bound in gold wire."""
        g = st.get('glow', 1.0)
        verd = mat_fn('mel_verdigris', (0.18, 0.4, 0.32), 0.6, 0.6)
        haft(root, -0.12, 0.52, 0.0148, WOOD_DARK)
        bands(root, -0.1, 0.06, 9, 0.016, GOLD, w=0.006)
        head = empty('head', root, (0, 0, 0.46))
        for k, (r_, t_) in enumerate(((0.11, 0.016), (0.075, 0.012))):
            M.torus(head, r_, t_, (0, 0.05, 0), (0, 90, 0), m=verd() if k == 0 else BRONZE(), seg=32, seg2=8, name=f'ring{k}')
        pts = [(0.03, -0.12), (0.12, -0.14), (0.19, -0.1), (0.2, 0.0), (0.19, 0.1), (0.12, 0.14), (0.03, 0.12), (0.06, 0.0)]
        blade(head, pts, 0.012, body=verd, edge=BRONZE, ew=0.012, sharp=[False, False, True, True, True, False, False, False], name='bit')
        crystal_tip(head, (0, 0.05, 0), 0.026, 0.06, glow('gold', 3.0 * g), rot=(90, 0, 0), name='stone')
        box(head, (0.036, 0.05, 0.08), (0, 0, 0), m=verd(), bev=0.006, name='eye')
        return {'muzzle': (0, 0.2, 0.46)}

    # ---- science fiction
    def sci_hilt(root, z0=-0.075, z1=0.045, r=0.0135, c='cyan', g=1.0, white=SCI_WHITE):
        """A squared-off tech grip: ribbed panels, a pommel block with a charge window."""
        box(root, (r * 1.8, r * 2.2, z1 - z0), (0, 0, (z0 + z1) / 2), m=SCI_DARK(), bev=0.004, name='grip')
        for i in range(5):
            box(root, (r * 2.0, r * 2.4, 0.006), (0, 0, z0 + 0.015 + i * (z1 - z0 - 0.03) / 4), m=SCI_MID(), bev=0.0015, name=f'rib{i}')
        box(root, (r * 2.2, r * 3.2, 0.02), (0, 0, z0 - 0.008), m=white(), bev=0.004, name='pommel')
        box(root, (r * 2.3, 0.012, 0.008), (0, 0.0, z0 - 0.008), m=glow(c, 3.0 * g), bev=0.0, name='charge')

    def build_plasma_blade(root, st):
        """A heavy hilt with a forked emitter: the plasma is held between two curved prongs as a
        broad flame-like blade (no hilt-and-beam design)."""
        g = st.get('glow', 1.0)
        sci_hilt(root, c='orange', g=g, white=SCI_MID)
        box(root, (0.036, 0.08, 0.03), (0, 0, 0.06), m=SCI_DARK(), bev=0.005, name='emitter')
        for s in (-1, 1):
            tube_along(root, [(0, s * 0.03, 0.07), (0, s * 0.045, 0.2), (0, s * 0.035, 0.36), (0, s * 0.012, 0.46)], 0.0075, SCI_MID, name=f'prong{s}')
        pts = [(-0.026, 0.075), (0.026, 0.075), (0.04, 0.2), (0.032, 0.36), (0.0, 0.62), (-0.032, 0.36), (-0.04, 0.2)]
        prism(root, pts, 0.005, m=glow('orange', 3.0 * g), bev=0.0, name='plasma_body')  # coloured, with a hot white core down the middle
        prism(root, [(y * 0.4, 0.075 + (z - 0.075) * 0.92) for y, z in pts], 0.006, m=glow('orange', 8.0 * g, core=True), bev=0.0, name='plasma_core')
        prism(root, [(y * 1.25, 0.075 + (z - 0.075) * 1.06) for y, z in pts], 0.016, m=halo_mat('orange', 0.55, 4.0 * g), bev=0.0, name='fx_plasma_halo')
        return {'muzzle': (0, 0.0, 0.64)}

    def build_laser_blade(root, st):
        """A skeletal frame blade: a thin spine and three cross-struts with laser lines strung
        between them, forming the edge."""
        g = st.get('glow', 1.0)
        sci_hilt(root, c='red', g=g)
        box(root, (0.03, 0.06, 0.03), (0, -0.004, 0.06), m=SCI_WHITE(), bev=0.004, name='base')
        prism(root, [(-0.03, 0.07), (-0.018, 0.07), (-0.014, 0.66), (-0.024, 0.7), (-0.03, 0.6)], 0.008, m=SCI_MID(), bev=0.001, name='spine')
        for i, z in enumerate((0.07, 0.3, 0.52)):
            box(root, (0.008, 0.064 - i * 0.008, 0.012), (0, 0.006 - i * 0.003, z + 0.006), m=SCI_WHITE(), bev=0.002, name=f'strut{i}')
        lines = [(0.034, 0.076), (0.03, 0.3), (0.022, 0.52), (-0.016, 0.7)]
        for i in range(len(lines) - 1):
            (y0, z0), (y1, z1) = lines[i], lines[i + 1]
            rod(root, (0, y0, z0), (0, y1, z1), 0.0026, m=glow('red', 10.0 * g, core=True), seg=6, name=f'laser{i}')
            rod(root, (0, y0, z0), (0, y1, z1), 0.008, m=halo_mat('red', 0.4, 4.0 * g), seg=8, name=f'fx_laser_halo{i}')
        for i in range(3):
            z = 0.12 + i * 0.16
            rod(root, (0, -0.016, z), (0, 0.03 - i * 0.004, z + 0.08), 0.0012, m=glow('red', 6.0 * g, core=True), seg=4, name=f'web{i}')
        return {'muzzle': (0, -0.016, 0.7)}

    def build_vibro_blade(root, st):
        """A heavy machete-like blade with a motor block at its base that shakes the edge: the
        edge shows as a blurred double line when it runs."""
        g = st.get('glow', 1.0)
        sci_hilt(root, c='green', g=g, white=SCI_MID)
        box(root, (0.04, 0.08, 0.05), (0, 0.0, 0.07), m=SCI_DARK(), bev=0.006, name='motor')
        cyl(root, 0.012, 0.042, (0, 0.02, 0.07), m=glow('green', 3.0 * g), seg=12, name='coil_window', axis='X')
        pts = [(-0.026, 0.095), (0.034, 0.095), (0.04, 0.4), (0.03, 0.54), (-0.006, 0.6), (-0.026, 0.52)]
        blade(root, pts, 0.007, body=DARK_STEEL, edge=lambda: glow('green', 1.5 * g), ew=0.006, sharp=[False, True, True, True, False, False])
        if g > 1.1:
            prism(root, [(y + (0.006 if y > 0 else 0), z) for y, z in pts], 0.012, m=halo_mat('green', 0.3, 2.0 * g), bev=0.0, name='fx_buzz')
        for i in range(5):
            box(root, (0.0076, 0.02, 0.006), (0, -0.006, 0.14 + i * 0.07), m=SCI_MID(), bev=0.0, name=f'emitter{i}')
        return {'muzzle': (0, 0.03, 0.56)}

    def build_mono_blade(root, st):
        """A long, very thin straight single edge in a slim scabbard-coloured mount; the edge is a hair line of light."""
        g = st.get('glow', 1.0)
        sci_hilt(root, z0=-0.1, c='white', g=g, white=SCI_WHITE)
        box(root, (0.022, 0.04, 0.02), (0, -0.004, 0.056), m=SCI_WHITE(), bev=0.004, name='collar')
        pts = [(-0.012, 0.066), (0.01, 0.066), (0.014, 0.7), (-0.004, 0.78), (-0.012, 0.7)]
        blade(root, pts, 0.0035, body=mat_fn('mel_mirror', (0.8, 0.82, 0.86), 1.0, 0.06), ew=0.0025, sharp=[False, True, True, False, False])
        rod(root, (0, 0.014, 0.07), (0, 0.014, 0.7), 0.0011, m=glow('white', 6.0 * g, core=True), seg=4, name='mono_edge')
        rod(root, (0, 0.014, 0.7), (0, -0.004, 0.78), 0.0011, m=glow('white', 6.0 * g, core=True), seg=4, name='mono_tip')
        return {'muzzle': (0, -0.004, 0.78)}

    def build_electric_sword(root, st):
        g = st.get('glow', 1.0)
        sci_hilt(root, c='cyan', g=g, white=SCI_MID)
        box(root, (0.03, 0.11, 0.02), (0, 0, 0.055), m=SCI_DARK(), bev=0.004, name='guard')
        for s in (-1, 1):
            cyl(root, 0.01, 0.03, (0, s * 0.055, 0.055), m=COPPER(), seg=10, name=f'terminal{s}', axis='Z')
        straight_blade(root, 0.065, 0.62, 0.038, 0.032, 0.07, ew=0.006, body=SCI_MID)
        for i in range(6):
            M.torus(root, 0.012, 0.0022, (0, 0, 0.12 + i * 0.09), (0, 90, 0), m=COPPER(), seg=12, seg2=4, name=f'coil{i}').scale = (1, 1.6, 0.5)
        rnd = random.Random(int(g * 100))
        for k in range(6):
            z = 0.12 + k * 0.09
            y = 0.02 + rnd.uniform(0, 0.02)
            pts = [(0, 0.016, z), (0.006, y + 0.01, z + 0.02), (-0.004, y + 0.016, z + 0.04), (0, 0.018, z + 0.06)]
            tube_along(root, pts, 0.0016, lambda: glow('cyan', 9.0 * g, core=True), seg=4, name=f'fx_arc{k}')
        prism(root, [(-0.024, 0.065), (0.03, 0.065), (0.03, 0.62), (0.0, 0.69), (-0.024, 0.62)], 0.016, m=halo_mat('cyan', 0.2, 2.5 * g), bev=0.0,
              name='fx_charge')
        return {'muzzle': (0, 0.0, 0.685)}

    def energy_axe_kit(root, st, c, haft_m=SCI_DARK, plasma=False):
        g = st.get('glow', 1.0)
        haft(root, -0.12, 0.5, 0.0145, haft_m, grips=((-0.1, 0.06, 5),), gm=RUBBER)
        box(root, (0.026, 0.05, 0.02), (0, 0, -0.12), m=SCI_MID(), bev=0.004, name='butt')
        head = empty('head', root, (0, 0, 0.44))
        box(head, (0.04, 0.07, 0.11), (0, 0, 0), m=SCI_WHITE(), bev=0.008, name='core')
        cyl(head, 0.018, 0.042, (0, 0, 0), m=glow(c, 4.0 * g), seg=14, name='cell', axis='X')
        # a hard frame (the back of the bit) and the field filling it
        frame_pts = [(0.03, -0.06), (0.1, -0.11), (0.15, -0.12), (0.16, -0.11), (0.1, -0.08), (0.04, -0.03)]
        flat_plate(head, frame_pts, 0.014, SCI_MID, name='frame_low')
        flat_plate(head, [(y, -z) for y, z in frame_pts], 0.014, SCI_MID, name='frame_high')
        field = [(0.035, -0.05), (0.15, -0.115), (0.19, -0.06), (0.2, 0.0), (0.19, 0.06), (0.15, 0.115), (0.035, 0.05)]
        if plasma:
            field = [(y * 1.05, z * 1.15) for y, z in field]
        prism(head, field, 0.004, m=glow(c, 2.6 * g), bev=0.0, name='field')  # coloured, not blown out to white
        rim = field[1:-1]
        prism(head, [(y + 0.003, z) for y, z in rim] + [(y - 0.007, z) for y, z in rim[::-1]], 0.0046, m=glow(c, 7.0 * g, core=True), bev=0.0,
              name='field_edge')
        prism(head, [(y * 1.05, z * 1.06) for y, z in field], 0.014, m=halo_mat(c, 0.5, 3.5 * g), bev=0.0, name='fx_field_halo')
        flat_plate(head, [(-0.03, -0.03), (-0.1, -0.01), (-0.11, 0.0), (-0.1, 0.01), (-0.03, 0.03)], 0.02, SCI_MID, name='back_spike')
        return {'muzzle': (0, 0.2, 0.44)}

    def build_energy_axe(root, st):
        return energy_axe_kit(root, st, 'blue')

    def build_plasma_axe(root, st):
        p = energy_axe_kit(root, st, 'toxic', haft_m=SCI_MID, plasma=True)
        g = st.get('glow', 1.0)
        tube_along(root, [(0.016, 0.0, 0.38), (0.024, 0.01, 0.25), (0.02, 0.0, 0.1)], 0.005, RUBBER, name='feed')
        box(root, (0.03, 0.04, 0.07), (0, 0.0, 0.1), m=SCI_DARK(), bev=0.005, name='canister')
        box(root, (0.032, 0.008, 0.05), (0, 0.021, 0.1), m=glow('toxic', 3.0 * g), bev=0.0, name='canister_window')
        return p

    def build_power_fist(root, st):
        """A heavy mechanical gauntlet over the fist (the fist grips a bar inside): armoured knuckle
        plates, a piston pack on the back of the hand and forearm; the plates punch out on the strikes."""
        g = st.get('glow', 1.0)
        box(root, (0.024, 0.018, 0.1), (0, 0.0, 0.0), m=SCI_DARK(), bev=0.004, name='palm_bar')
        fired = st.get('frame') in ('light2', 'heavy3')
        out = 0.035 if fired else 0.0

        def make(arm, parts):
            box(arm, (0.1, 0.035, 0.075), (0.0, 0.125 + out, 0.005), m=SCI_MID(), bev=0.01, name='knuckle_plate')
            for k in range(4):
                box(arm, (0.022, 0.04, 0.03), (-0.036 + k * 0.024, 0.13 + out, 0.02), m=DARK_STEEL(), bev=0.005, name=f'knuckle{k}')
            box(arm, (0.1, 0.12, 0.035), (0.0, 0.05, 0.055), m=SCI_MID(), bev=0.01, name='hand_plate')
            box(arm, (0.09, 0.2, 0.04), (0.0, -0.11, 0.056), m=SCI_DARK(), bev=0.012, name='pack')
            for s_ in (-1, 1):
                box(arm, (0.012, 0.18, 0.055), (s_ * 0.047, -0.11, 0.026), m=SCI_DARK(), bev=0.005, name=f'side{s_}')
            for x in (-0.028, 0.028):
                cyl(arm, 0.011, 0.13 + out, (x, 0.02 + out / 2, 0.088), m=POLISHED(), seg=12, name=f'piston{x}', axis='Y')
                cyl(arm, 0.015, 0.07, (x, -0.08, 0.088), m=SCI_MID(), seg=12, bev=0.002, name=f'cylinder{x}', axis='Y')
            box(arm, (0.06, 0.04, 0.012), (0.0, -0.16, 0.085), m=glow('orange', 3.5 * g * (1.6 if fired else 1.0)), bev=0.002, name='vent')
            if fired:
                puff(arm, (0.0, -0.2, 0.09), 0.03, seed=6)
            return (0.0, 0.145 + out, 0.005)
        return on_forearm(root, st, {'muzzle': (0.0, 0.09 + out, 0.0)}, make)

    def build_wrist_blade(root, st):
        """A chunky bracer on top of the forearm with a straight blade that slides out over the fist
        (out in the attack frames, half out otherwise); the fist holds a grip bar."""
        box(root, (0.024, 0.018, 0.1), (0, 0.0, 0.0), m=SCI_DARK(), bev=0.004, name='palm_bar')
        f = st.get('frame')
        ext = 1.0 if f in ('light1', 'light2', 'light3', 'heavy1', 'heavy2', 'heavy3', 'heavy4', 'inspect2') else (0.45 if f != 'pickup' else 0.0)

        def make(arm, parts):
            box(arm, (0.09, 0.19, 0.026), (0, -0.1, 0.046), m=SCI_MID(), bev=0.01, name='bracer')
            for s_ in (-1, 1):
                box(arm, (0.012, 0.18, 0.05), (s_ * 0.046, -0.1, 0.022), m=SCI_MID(), bev=0.005, name=f'side{s_}')
            for i in range(3):
                box(arm, (0.074, 0.012, 0.034), (0, -0.17 + i * 0.06, 0.05), m=SCI_DARK(), bev=0.002, name=f'strap{i}')
            box(arm, (0.03, 0.16, 0.02), (0.0, -0.06, 0.074), m=SCI_DARK(), bev=0.004, name='rail')
            y0 = -0.12 + 0.24 * ext
            pts = [(y0 - 0.12, -0.016), (y0 + 0.1, -0.016), (y0 + 0.16, 0.0), (y0 + 0.1, 0.016), (y0 - 0.12, 0.016)]
            prism(arm, pts, 0.005, loc=(0, 0, 0.08), rot=(0, 90, 0), m=BLADE(), bev=0.0, name='blade')
            prism(arm, [(y, z * 0.35) for y, z in pts], 0.0056, loc=(0, 0, 0.08), rot=(0, 90, 0), m=EDGE(), bev=0.0, name='edge_line')
            return (0, y0 + 0.16, 0.08)
        return on_forearm(root, st, {'muzzle': (0.0, 0.1, 0.0)}, make)

    def build_energy_scythe(root, st):
        g = st.get('glow', 1.0)
        haft(root, -0.4, 1.06, 0.0158, SCI_DARK, grips=((-0.06, 0.06, 4), (0.32, 0.44, 4)), gm=RUBBER)
        for z in (-0.38, 0.2, 0.7):
            box(root, (0.04, 0.04, 0.03), (0, 0, z), m=SCI_WHITE(), bev=0.006, name=f'collar{z}')
        box(root, (0.05, 0.08, 0.08), (0, 0.0, 1.08), m=SCI_WHITE(), bev=0.01, name='emitter')
        cyl(root, 0.02, 0.054, (0, 0.0, 1.08), m=glow('violet', 4.0 * g), seg=14, name='cell', axis='X')
        cs = [(0.03 + 0.62 * (i / 16), 1.1 - 0.16 * (i / 16) ** 2) for i in range(17)]
        spine = [(y, z + 0.012) for y, z in cs]
        prism(root, spine[:12] + [(y, z - 0.008) for y, z in spine[:12]][::-1], 0.01, m=SCI_MID(), bev=0.001, name='spine')
        edge = [(y, z - 0.08 * (1 - i / 16) - 0.012) for i, (y, z) in enumerate(cs)]
        field = cs + [(cs[-1][0] + 0.05, cs[-1][1] - 0.05)] + edge[::-1]
        prism(root, field, 0.004, m=glow('violet', 2.6 * g), bev=0.0, name='field')
        prism(root, [(y, z - 0.004) for y, z in edge[:-1]] + [(y, z + 0.004) for y, z in edge[:-1][::-1]], 0.0046, m=glow('violet', 7.0 * g, core=True), bev=0.0,
              name='field_edge')
        prism(root, [(y, z + (0.006 if i <= 16 else -0.008)) for i, (y, z) in enumerate(field)], 0.014, m=halo_mat('violet', 0.5, 3.5 * g), bev=0.0,
              name='fx_field_halo')
        return {'muzzle': (0, cs[-1][0] + 0.05, cs[-1][1] - 0.05)}

    def build_alien_blade(root, st):
        """A blade of some other world's making: a curved, ridged bone-and-shell hilt fused to a
        translucent green blade with dark veins."""
        g = st.get('glow', 1.0)
        shell = mat_fn('mel_alien_shell', (0.12, 0.16, 0.1), 0.3, 0.25)
        lathe(root, [(-0.08, 0.0), (-0.075, 0.016), (-0.05, 0.013), (-0.025, 0.016), (0.0, 0.013), (0.025, 0.016), (0.05, 0.014), (0.065, 0.02), (0.075, 0.0)],
              shell, seg=10, name='hilt')
        for s in (-1, 1):
            tube_along(root, [(0, 0, 0.06), (0, s * 0.04, 0.05), (0, s * 0.07, 0.08), (0, s * 0.08, 0.12)], 0.007, shell, name=f'fork{s}')
        jelly = lambda: M.see_through('mel_alien_jelly', (0.3, 0.8, 0.3), 0.6, emit=(0.3, 0.9, 0.3), strength=0.8 * g, rough=0.1)
        pts, sharp, tip = bent_outline(0.07, 0.56, lambda t: 10 * math.sin(t * math.pi), lambda t: 0.03 * (1 - t) + 0.006, lambda t: 0.03 * (1 - t) + 0.006,
                                       n=14, tip=0.05)
        M.flat(prism(root, pts, 0.012, m=jelly(), bev=0.0, name='blade'))
        for k in range(5):
            t = (k + 0.5) / 5
            a = R(10 * math.sin(t * math.pi))
            c = Vector((0.0, 0.07)) + Vector((math.sin(a), math.cos(a))) * 0.56 * t
            rod(root, (0, c.x, c.y), (0, c.x + 0.02, c.y + 0.06), 0.002, m=mat_fn('mel_vein', (0.05, 0.12, 0.03), 0.0, 0.4)(), seg=4, name=f'vein{k}')
        return {'muzzle': (0, tip[0], tip[1])}

    def build_gravity_maul(root, st):
        """An original design: a long haft with a cage head; a dark core in the cage and three
        plates that hang round it in a field (closer in at rest, flung out on the strike)."""
        g = st.get('glow', 1.0)
        haft(root, -0.36, 0.66, 0.0168, SCI_DARK, grips=((-0.34, -0.14, 6), (0.0, 0.12, 3)), gm=RUBBER)
        head = empty('head', root, (0, 0, 0.74))
        for k in range(4):
            a = k / 4 * math.tau + R(45)
            tube_along(head, [(math.cos(a) * 0.02, math.sin(a) * 0.02, -0.08), (math.cos(a) * 0.09, math.sin(a) * 0.09, -0.04),
                              (math.cos(a) * 0.09, math.sin(a) * 0.09, 0.04), (math.cos(a) * 0.02, math.sin(a) * 0.02, 0.08)], 0.008, SCI_WHITE,
                       name=f'cage{k}')
        cyl(head, 0.026, 0.03, (0, 0, -0.08), m=SCI_MID(), seg=16, bev=0.004, name='cap_low', axis='Z')
        cyl(head, 0.026, 0.03, (0, 0, 0.08), m=SCI_MID(), seg=16, bev=0.004, name='cap_high', axis='Z')
        ball(head, 0.045, (0, 0, 0), m=mat_fn('mel_void', (0.01, 0.0, 0.02), 0.0, 0.1)(), name='core')
        ball(head, 0.06, (0, 0, 0), m=halo_mat('violet', 0.35, 3.0 * g), name='fx_core_halo')
        spread = 1.5 if st.get('frame') in ('heavy3', 'light2') else 1.0
        for k in range(3):
            a = k / 3 * math.tau + R(90)
            p = Vector((math.cos(a), math.sin(a), 0)) * 0.13 * spread
            pl = empty(f'plate_at{k}', head, tuple(p), (0, 0, math.degrees(a)))
            box(pl, (0.022, 0.09, 0.12), (0, 0, 0), m=DARK_STEEL(), bev=0.008, name=f'plate{k}')
            box(pl, (0.024, 0.04, 0.02), (0, 0, 0), m=glow('violet', 4.0 * g), bev=0.0, name=f'plate_glow{k}')
        return {'muzzle': (0, 0.13 * spread, 0.74)}

    # ---- historical and cultural
    def build_kopis(root, st):
        lathe(root, [(-0.06, 0.0), (-0.058, 0.013), (0.0, 0.0135), (0.035, 0.0125), (0.042, 0.0)], BONE, seg=14, name='grip')
        tube_along(root, [(0, 0.0, -0.06), (0, -0.02, -0.075), (0, -0.04, -0.07), (0, -0.045, -0.05)], 0.008, BRONZE, name='hook_pommel')
        box(root, (0.022, 0.05, 0.014), (0, 0.0, 0.048), m=BRONZE(), bev=0.003, name='guard')
        ang = lambda t: 20 * min(1.0, t * 1.4) ** 1.3 - 6
        pts, sharp, tip = bent_outline(0.054, 0.44, ang, lambda t: 0.014 + 0.026 * math.sin(math.pi * min(1, t * 1.1) * 0.9), lambda t: 0.012 - 0.002 * t,
                                       n=14, tip=0.05, tip_off=-0.012)
        blade(root, pts, 0.007, body=BRONZE, edge=mat_fn('mel_bronze_edge', (0.78, 0.55, 0.28), 1.0, 0.22), ew=0.006, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_viking_sword(root, st):
        wrap_grip(root, -0.06, 0.04, 0.0135, LEATHER, m2=mat_fn('mel_silver', (0.75, 0.76, 0.8), 1.0, 0.2), n=5)
        prism(root, [(-0.04, -0.1), (0.04, -0.1), (0.035, -0.078), (-0.035, -0.078)], 0.024, m=IRON(), bev=0.004, name='upper_guard')
        M.flat(cyl(root, 0.03, 0.028, (0, 0, -0.1), m=IRON(), seg=5, name='lobed_pommel', axis='X')).scale = (1, 1, 0.75)
        box(root, (0.024, 0.11, 0.016), (0, 0, 0.05), m=IRON(), bev=0.004, name='guard')
        for i in range(5):
            box(root, (0.0246, 0.003, 0.0165), (0, -0.04 + i * 0.02, 0.05), m=mat_fn('mel_silver', (0.75, 0.76, 0.8), 1.0, 0.2)(), bev=0.0, name=f'inlay{i}')
        straight_blade(root, 0.058, 0.62, 0.052, 0.044, 0.06, ew=0.007, fuller=(0.022, 0.48), body=mat_fn('mel_pattern_steel', (0.36, 0.36, 0.38), 0.85, 0.4))
        return {'muzzle': (0, 0.0, 0.678)}

    def build_khopesh(root, st):
        lathe(root, [(-0.065, 0.0), (-0.063, 0.017), (-0.055, 0.014), (0.03, 0.013), (0.04, 0.016), (0.046, 0.0)], WOOD_DARK, seg=14, name='grip')
        for z in (-0.04, 0.0):
            cyl(root, 0.0145, 0.008, (0, 0, z), m=GOLD(), seg=14, name=f'band{z}', axis='Z')
        rod(root, (0, 0, 0.046), (0, 0, 0.22), 0.012, m=BRONZE(), r2=0.01, seg=10, name='shank')
        # the sickle: from the top of the straight shank, a broad hook with the edge on the outside
        n = 18
        out, inn = [], []
        for i in range(n + 1):
            t = i / n
            a = R(-30 + 200 * t)
            c = Vector((0.08, 0.3))
            r_o = 0.1 + 0.02 * math.sin(t * math.pi)
            r_i = 0.06
            out.append((c.x + math.sin(a) * r_o, c.y - math.cos(a) * r_o))
            inn.append((c.x + math.sin(a) * r_i, c.y - math.cos(a) * r_i))
        pts = [(0.0, 0.2)] + out[4:] + inn[::-1][:-4]
        sharp = [False] + [True] * (len(out) - 5) + [False] * (len(pts) - len(out) + 4)
        blade(root, pts, 0.007, body=BRONZE, edge=mat_fn('mel_bronze_edge', (0.78, 0.55, 0.28), 1.0, 0.22), ew=0.007, sharp=sharp[:len(pts)])
        return {'muzzle': (0, out[-1][0], out[-1][1])}

    def build_shamshir(root, st):
        lathe(root, [(-0.07, 0.0), (-0.068, 0.018), (-0.058, 0.014), (0.03, 0.012), (0.04, 0.0)], HORN, seg=14, name='grip')
        tube_along(root, [(0, 0.0, -0.06), (0, 0.025, -0.075), (0, 0.035, -0.06)], 0.009, mat_fn('mel_silver', (0.75, 0.76, 0.8), 1.0, 0.2), name='pommel_cap')
        box(root, (0.016, 0.12, 0.012), (0, 0.0, 0.045), m=mat_fn('mel_silver', (0.75, 0.76, 0.8), 1.0, 0.2)(), bev=0.003, name='guard')
        for s in (-1, 1):
            ball(root, 0.008, (0, s * 0.062, 0.045), m=mat_fn('mel_silver', (0.75, 0.76, 0.8), 1.0, 0.2)(), name=f'guard_ball{s}')
        pts, sharp, tip = bent_outline(0.052, 0.66, lambda t: -40 * t ** 1.6, lambda t: 0.014 - 0.004 * t, lambda t: 0.012 - 0.004 * t, n=20, tip=0.04,
                                       tip_off=-0.004)
        blade(root, pts, 0.006, body=mat_fn('mel_pattern_steel', (0.36, 0.36, 0.38), 0.85, 0.4), ew=0.0055, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_kanabo(root, st):
        prof = [(-0.3, 0.0), (-0.298, 0.026), (-0.28, 0.024), (-0.06, 0.02), (0.06, 0.03), (0.2, 0.045), (0.7, 0.052), (0.74, 0.04), (0.75, 0.0)]
        lathe(root, prof, mat_fn('mel_black_lacquer', (0.025, 0.022, 0.02), 0.1, 0.25), seg=8, name='club')
        cyl(root, 0.03, 0.04, (0, 0, 0.06), m=IRON(), seg=8, bev=0.003, name='ring', axis='Z')
        bands(root, -0.28, 0.04, 9, 0.022, CORD_BLUE, w=0.02)
        for i in range(10):
            z = 0.16 + i * 0.056
            for k in range(8):
                a = k / 8 * math.tau + (0.39 if i % 2 else 0)
                r = 0.03 + min(1, (z - 0.06) / 0.14) * 0.016
                M.flat(cyl(root, 0.009, 0.026, (math.cos(a) * (r + 0.008), math.sin(a) * (r + 0.008), z), m=IRON(), r2=0.002, seg=4, name=f'stud{i}{k}',
                           axis='X')).rotation_euler = (0, 0, a)
        return {'muzzle': (0, 0.0, 0.72)}

    def build_hwando(root, st):
        cross_wrap(root, -0.1, 0.045, 0.0132, LEATHER_RED, 6, under=WOOD_DARK)
        cyl(root, 0.016, 0.014, (0, 0, -0.106), m=mat_fn('mel_silver', (0.75, 0.76, 0.8), 1.0, 0.2)(), seg=16, bev=0.003, name='cap', axis='Z').scale = (0.85,
                                                                                                                                                           1.1, 1)
        cyl(root, 0.034, 0.006, (0, 0.004, 0.055), m=mat_fn('mel_silver', (0.75, 0.76, 0.8), 1.0, 0.2)(), seg=8, bev=0.0015, name='guard', axis='Z')
        tip = jp_blade(root, 0.06, 0.62, 6, 0.028, n=16, t=0.006)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_talwar(root, st):
        lathe(root, [(-0.06, 0.0), (-0.06, 0.014), (-0.04, 0.0165), (0.0, 0.0125), (0.035, 0.0155), (0.045, 0.0)], DARK_STEEL, seg=14, name='grip')
        M.dome(root, 0.04, (0, 0, -0.065), scale=(1, 1, 0.45), m=DARK_STEEL(), name='disc_pommel').rotation_euler = (R(180), 0, 0)
        ball(root, 0.008, (0, 0, -0.088), m=GOLD(), name='finial')
        box(root, (0.02, 0.12, 0.012), (0, 0, 0.05), m=DARK_STEEL(), bev=0.004, name='guard')
        tube_along(root, [(0, 0.05, 0.05), (0, 0.06, 0.0), (0, 0.04, -0.05), (0, 0.02, -0.065)], 0.0042, DARK_STEEL, name='knuckle_bow')
        for s in (-1, 1):
            box(root, (0.022, 0.006, 0.012), (0, s * 0.05, 0.05), m=GOLD(), bev=0.0, name=f'gold{s}')
        pts, sharp, tip = bent_outline(0.058, 0.64, lambda t: -22 * t ** 1.5, lambda t: 0.016 + 0.004 * t, lambda t: 0.014, n=18, tip=0.045, tip_off=-0.012,
                                       false_edge=0.12)
        blade(root, pts, 0.0062, ew=0.006, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_pata(root, st):
        """The gauntlet sword: the fist grips a cross-bar inside a steel gauntlet that covers the back
        of the hand and the forearm; the straight blade runs on from the gauntlet past the fist."""
        box(root, (0.024, 0.018, 0.1), (0, 0.0, 0.0), m=IRON(), bev=0.004, name='cross_grip')

        def make(arm, parts):
            shell = mat_fn('mel_engraved', (0.32, 0.3, 0.27), 0.85, 0.4)
            box(arm, (0.1, 0.32, 0.03), (0.0, -0.06, 0.055), m=shell(), bev=0.01, name='shell')
            for s_ in (-1, 1):
                box(arm, (0.014, 0.3, 0.07), (s_ * 0.054, -0.07, 0.025), m=shell(), bev=0.006, name=f'side{s_}')
            for i in range(4):
                box(arm, (0.104, 0.01, 0.034), (0, -0.18 + i * 0.07, 0.056), m=GOLD(), bev=0.0, name=f'band{i}')
            box(arm, (0.11, 0.04, 0.08), (0.0, 0.12, 0.02), m=IRON(), bev=0.008, name='head')
            straight_blade_y(arm, 0.14, 0.62, 0.05, 0.042, 0.07, z=0.02)
            return (0, 0.76, 0.02)
        return on_forearm(root, st, {'muzzle': (0, 0.7, 0.0)}, make)

    def straight_blade_y(parent, y0, L, w0, w1, point, z=0.0, t=0.0068):
        """A straight double-edged blade along +Y from y0, flat in the XY plane (its flats facing +-Z)."""
        e = empty('blade_y', parent, (0, 0, z), (0, 90, 0))
        top = y0 + L
        pts = [(y0, -w0 / 2), (top - point, -w1 / 2), (top, 0.0), (top - point, w1 / 2), (y0, w0 / 2)]
        blade(e, pts, t, ew=0.006, sharp=[True, True, True, True, False])

    def build_kampilan(root, st):
        lathe(root, [(-0.2, 0.0), (-0.2, 0.016), (0.0, 0.0145), (0.04, 0.016), (0.046, 0.0)], WOOD_DARK, seg=14, name='grip')
        bands(root, -0.18, 0.03, 6, 0.0156, mat_fn('mel_rattan', (0.55, 0.4, 0.2), 0.0, 0.7), w=0.012)
        flat_plate(root, [(-0.05, -0.2), (-0.07, -0.25), (-0.04, -0.29), (0.0, -0.24), (0.04, -0.3), (0.06, -0.26), (0.03, -0.2)], 0.026, WOOD_DARK,
                   name='forked_pommel')
        box(root, (0.014, 0.06, 0.014), (0, 0.004, 0.05), m=IRON(), bev=0.003, name='guard')
        pts = [(-0.018, 0.056), (0.02, 0.056), (0.034, 0.5), (0.044, 0.86), (0.026, 0.9), (0.0, 0.88), (-0.012, 0.92), (-0.024, 0.86), (-0.022, 0.5)]
        blade(root, pts, 0.007, ew=0.006, sharp=[False, True, True, True, True, False, False, False, False])
        cyl(root, 0.0042, 0.0072, (0, 0.03, 0.85), m=BORE(), seg=8, name='spur_hole', axis='X')
        return {'muzzle': (0, 0.044, 0.86)}

    def build_macuahuitl(root, st):
        lathe(root, [(-0.1, 0.0), (-0.098, 0.016), (0.0, 0.0145), (0.05, 0.016), (0.06, 0.0)], WOOD, seg=14, name='grip')
        bands(root, -0.09, 0.04, 5, 0.0158, CORD, w=0.016)
        paddle = [(-0.03, 0.05), (0.03, 0.05), (0.045, 0.2), (0.045, 0.58), (0.03, 0.66), (-0.03, 0.66), (-0.045, 0.58), (-0.045, 0.2)]
        flat_plate(root, paddle, 0.022, WOOD, name='paddle')
        obs = mat_fn('mel_obsidian', (0.02, 0.02, 0.025), 0.3, 0.08)
        for s in (-1, 1):
            for i in range(9):
                z = 0.12 + i * 0.058
                M.flat(prism(root, [(s * 0.04, z), (s * 0.064, z + 0.012), (s * 0.068, z + 0.03), (s * 0.04, z + 0.042)], 0.008, m=obs(), bev=0.0,
                             name=f'blade{s}{i}'))
        return {'muzzle': (0, 0.066, 0.5)}

    # ---- oversized (all two-handed; the left hand at `two`)
    def build_giant_greatsword(root, st):
        wrap_grip(root, -0.3, 0.06, 0.0165, LEATHER_DARK, m2=IRON, n=10)
        box(root, (0.05, 0.06, 0.06), (0, 0, -0.33), m=IRON(), bev=0.01, name='pommel')
        box(root, (0.05, 0.34, 0.07), (0, 0, 0.1), m=IRON(), bev=0.012, name='guard')
        pts = [(-0.08, 0.135), (0.08, 0.135), (0.085, 1.2), (0.06, 1.38), (-0.06, 1.38), (-0.085, 1.2)]
        blade(root, pts, 0.022, body=mat_fn('mel_slab_steel', (0.25, 0.26, 0.28), 0.8, 0.5), ew=0.016, sharp=[False, True, True, True, True, True])
        for i in range(3):
            cyl(root, 0.012, 0.0222, (0, 0.0, 0.3 + i * 0.12), m=IRON(), seg=8, name=f'rivet{i}', axis='X')
        return {'muzzle': (0, 0.0, 1.38)}

    def build_giant_battle_axe(root, st):
        haft(root, -0.4, 0.94, 0.02, WOOD_DARK, cap=IRON, grips=((-0.38, -0.16, 6), (0.0, 0.14, 4)), gm=LEATHER_DARK)
        for s in (-1, 1):
            bit = [(0.04, -0.06), (0.12, -0.12), (0.22, -0.28), (0.3, -0.24), (0.34, -0.06), (0.345, 0.06), (0.32, 0.22), (0.24, 0.3), (0.16, 0.14),
                   (0.08, 0.08), (0.04, 0.06)]
            if s < 0:
                bit = [(-y, z) for y, z in bit]
            axe_head(root, 0.82, bit, t=0.026, eye=(0.06, 0.09, 0.18), m=IRON, name=f'head{s}')
        cyl(root, 0.02, 0.12, (0, 0, 0.97), m=IRON(), r2=0.004, seg=12, name='spike', axis='Z')
        return {'muzzle': (0, 0.345, 0.84)}

    def build_oversized_hammer(root, st):
        haft(root, -0.4, 0.84, 0.021, IRON, grips=((-0.38, -0.16, 6), (0.0, 0.14, 4)), gm=LEATHER_DARK)
        head = empty('head', root, (0, 0.0, 0.9))
        box(head, (0.2, 0.42, 0.2), (0, 0, 0), m=DARK_STEEL(), bev=0.02, name='block')
        for s in (-1, 1):
            box(head, (0.22, 0.04, 0.22), (0, s * 0.19, 0), m=IRON(), bev=0.01, name=f'face{s}')
        for k in range(4):
            box(head, (0.204, 0.06, 0.03), (0, -0.12 + k * 0.08, 0.09), m=IRON(), bev=0.004, name=f'strap{k}')
        return {'muzzle': (0, 0.23, 0.9)}

    def build_executioner_blade(root, st):
        wrap_grip(root, -0.3, 0.06, 0.0158, LEATHER_DARK, m2=IRON, n=10)
        ball(root, 0.032, (0, 0, -0.33), m=IRON(), name='pommel')
        box(root, (0.04, 0.22, 0.04), (0, 0, 0.08), m=IRON(), bev=0.008, name='guard')
        pts = [(-0.07, 0.1), (0.07, 0.1), (0.08, 0.9), (0.06, 1.0), (-0.06, 1.0), (-0.08, 0.9)]
        blade(root, pts, 0.014, body=DARK_STEEL, ew=0.012, sharp=[False, True, False, False, False, True])
        cyl(root, 0.012, 0.0145, (0, 0.0, 0.88), m=BORE(), seg=14, name='hole', axis='X')
        box(root, (0.0145, 0.04, 0.6), (0, 0, 0.45), m=IRON(), bev=0.0, name='fuller')
        return {'muzzle': (0, 0.08, 0.9)}

    def build_massive_cleaver(root, st):
        wrap_grip(root, -0.26, 0.06, 0.0165, mat_fn('mel_bakelite', (0.06, 0.03, 0.02), 0.0, 0.45), m2=IRON, n=8)
        pts = [(-0.04, 0.08), (0.3, 0.06), (0.32, 0.6), (0.3, 0.98), (-0.04, 1.0)]
        blade(root, pts, 0.018, body=STEEL, ew=0.02, sharp=[False, True, True, False, False])
        cyl(root, 0.04, 0.0185, (0, 0.04, 0.88), m=BORE(), seg=18, name='hang_hole', axis='X')
        for i in range(3):
            cyl(root, 0.012, 0.0186, (0, 0.0, 0.12 + i * 0.05), m=IRON(), seg=10, name=f'rivet{i}', axis='X')
        return {'muzzle': (0, 0.32, 0.7)}

    def build_giant_bone_club(root, st):
        lathe(root, [(-0.36, 0.0), (-0.35, 0.04), (-0.3, 0.032), (0.0, 0.026), (0.5, 0.03), (0.62, 0.06), (0.66, 0.07), (0.7, 0.0)], BONE, seg=14, name='femur')
        for s in (-1, 1):
            ball(root, 0.06, (0, s * 0.045, 0.66), m=BONE(), name=f'condyle{s}')
            ball(root, 0.035, (0, s * 0.03, -0.36), m=BONE(), name=f'head{s}')
        bands(root, -0.3, 0.06, 8, 0.03, LEATHER, w=0.03)
        rnd = random.Random(21)
        for k in range(7):
            z = 0.4 + k * 0.045
            a = rnd.uniform(0, math.tau)
            rod(root, (math.cos(a) * 0.03, math.sin(a) * 0.03, z), (math.cos(a) * 0.11, math.sin(a) * 0.11, z + 0.03), 0.012, m=mat_fn('mel_tooth',
                                                                                                                                (0.82, 0.78, 0.66),
                                                                                                                                0.0, 0.35)(), r2=0.002,
                seg=7, name=f'fang{k}')
        return {'muzzle': (0, 0.0, 0.7)}

    def build_giant_spiked_mace(root, st):
        haft(root, -0.36, 0.7, 0.02, IRON, grips=((-0.34, -0.12, 6), (0.0, 0.14, 4)), gm=LEATHER_DARK)
        ball(root, 0.15, (0, 0, 0.82), m=DARK_STEEL(), name='ball')
        rnd = random.Random(31)
        for k in range(22):
            v = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1) + 0.2)).normalized()
            c = Vector((0, 0, 0.82))
            rod(root, c + v * 0.13, c + v * 0.25, 0.028, m=IRON(), r2=0.002, seg=8, name=f'spike{k}')
        cyl(root, 0.05, 0.06, (0, 0, 0.66), m=IRON(), seg=8, bev=0.006, name='collar', axis='Z')
        return {'muzzle': (0, 0.2, 0.82)}

    def build_giant_scythe(root, st):
        n = 30
        pts = [(0.0, 0.03 * math.sin(i * 0.4), -0.5 + 1.85 * i / n) for i in range(n + 1)]
        tube_along(root, pts, 0.022, WOOD_DARK, seg=8, name='snath')
        for k, z in enumerate((0.0, 0.5)):
            rod(root, (0.0, 0.02, z), (0.0, 0.14, z + 0.03), 0.014, m=WOOD_DARK(), seg=8, name=f'nib{k}')
        top = Vector(pts[-1])
        cyl(root, 0.035, 0.08, tuple(top), m=IRON(), seg=10, bev=0.004, name='tang_collar', axis='Z')
        cs = [(top.y + 0.95 * (i / 18), top.z - 0.02 - 0.3 * (i / 18) ** 2) for i in range(19)]
        edge = [(y, z - 0.14 * (1 - i / 18) - 0.02) for i, (y, z) in enumerate(cs)]
        outline = [(y, z + 0.02) for y, z in cs] + [(cs[-1][0] + 0.1, cs[-1][1] - 0.1)] + edge[::-1]
        blade(root, outline, 0.014, body=mat_fn('mel_old_steel', (0.18, 0.19, 0.2), 0.8, 0.5), ew=0.014, sharp=[False] * 18 + [True, True] + [True] * 18 + [False])
        return {'muzzle': (0, cs[-1][0] + 0.1, cs[-1][1] - 0.1)}

    # ---- the pieces of the dual sets
    def build_twin_dagger(root, st):
        wrap_grip(root, -0.055, 0.04, 0.0125, LEATHER_DARK, m2=BRASS, n=4)
        ball(root, 0.016, (0, 0, -0.068), scale=(0.9, 1.1, 0.9), m=BRASS(), name='pommel')
        tube_along(root, [(0, -0.05, 0.065), (0, -0.04, 0.048), (0, 0.04, 0.048), (0, 0.05, 0.065)], 0.0052, BRASS, name='guard')
        straight_blade(root, 0.052, 0.2, 0.03, 0.022, 0.06, t=0.006, ew=0.005)
        return {'muzzle': (0, 0.0, 0.252)}

    def build_twin_sword(root, st):
        wrap_grip(root, -0.07, 0.042, 0.0132, CORD_BLACK, m2=DARK_STEEL, n=5)
        M.torus(root, 0.018, 0.005, (0, 0, -0.09), (0, 90, 0), m=DARK_STEEL(), seg=18, seg2=6, name='ring_pommel')
        box(root, (0.022, 0.07, 0.014), (0, 0.006, 0.05), m=DARK_STEEL(), bev=0.004, name='guard')
        pts, sharp, tip = bent_outline(0.057, 0.52, lambda t: -6 * t, lambda t: 0.016, lambda t: 0.014, n=12, tip=0.04, tip_off=-0.008, false_edge=0.1)
        blade(root, pts, 0.0062, ew=0.006, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_twin_short_sword(root, st):
        wrap_grip(root, -0.06, 0.042, 0.0132, LEATHER, m2=IRON, n=4)
        cyl(root, 0.02, 0.02, (0, 0, -0.07), m=IRON(), seg=10, bev=0.003, name='pommel', axis='X')
        box(root, (0.02, 0.09, 0.012), (0, 0.0, 0.048), m=IRON(), bev=0.003, name='guard')
        straight_blade(root, 0.054, 0.38, 0.042, 0.04, 0.05, ew=0.006, fuller=(0.01, 0.26))
        return {'muzzle': (0, 0.0, 0.434)}

    def build_tomahawk(root, st):
        lathe(root, [(-0.1, 0.0), (-0.1, 0.0145), (0.0, 0.013), (0.3, 0.0135), (0.33, 0.0)], WOOD, seg=12, name='haft')
        for z in (-0.06, 0.1):
            for k in range(3):
                M.torus(root, 0.0142, 0.0022, (0, 0, z + k * 0.006), (0, 0, 0), m=LEATHER(), seg=12, seg2=4, name=f'wrap{z}{k}')
        rod(root, (0, 0.0, -0.1), (0.0, 0.02, -0.16), 0.003, m=LEATHER(), seg=5, name='thong')
        ball(root, 0.006, (0.0, 0.022, -0.165), m=mat_fn('mel_bead', (0.1, 0.35, 0.6), 0.0, 0.3)(), name='bead')
        axe_head(root, 0.3, [(0.016, -0.018), (0.05, -0.022), (0.09, -0.04), (0.11, -0.03), (0.112, 0.02), (0.1, 0.035), (0.05, 0.016), (0.016, 0.018)],
                 t=0.01, eye=(0.03, 0.036, 0.04), back=[(-0.016, -0.012), (-0.06, -0.004), (-0.07, 0.0), (-0.06, 0.004), (-0.016, 0.012)])
        return {'muzzle': (0, 0.112, 0.3)}

    def build_hand_hatchet(root, st):
        lathe(root, [(-0.09, 0.0), (-0.09, 0.016), (0.0, 0.014), (0.26, 0.015), (0.28, 0.0)], POLY, seg=12, name='haft')
        for i in range(4):
            cyl(root, 0.0165, 0.01, (0, 0, -0.06 + i * 0.03), m=RUBBER(), seg=12, name=f'grip{i}', axis='Z')
        axe_head(root, 0.25, [(0.016, -0.02), (0.06, -0.03), (0.095, -0.055), (0.11, -0.03), (0.11, 0.03), (0.095, 0.045), (0.06, 0.025), (0.016, 0.02)],
                 t=0.014, eye=(0.032, 0.04, 0.06), m=DARK_STEEL, back=[(-0.016, -0.016), (-0.045, -0.018), (-0.05, 0.0), (-0.045, 0.018), (-0.016, 0.016)])
        return {'muzzle': (0, 0.11, 0.25)}

    def build_short_club(root, st):
        lathe(root, [(-0.075, 0.0), (-0.074, 0.017), (0.0, 0.015), (0.15, 0.022), (0.3, 0.03), (0.34, 0.026), (0.35, 0.0)], WOOD_DARK, seg=12, name='club')
        bands(root, -0.065, 0.045, 5, 0.017, LEATHER, w=0.016)
        cyl(root, 0.031, 0.02, (0, 0, 0.27), m=IRON(), seg=14, bev=0.003, name='band', axis='Z')
        for k in range(6):
            a = k / 6 * math.tau
            M.flat(cyl(root, 0.007, 0.016, (math.cos(a) * 0.034, math.sin(a) * 0.034, 0.27), m=IRON(), r2=0.002, seg=4, name=f'stud{k}', axis='X')).rotation_euler = (
                0, 0, a)
        return {'muzzle': (0, 0.0, 0.33)}

    def build_police_baton(root, st):
        lathe(root, [(-0.075, 0.0), (-0.075, 0.016), (-0.068, 0.0165), (0.05, 0.015), (0.06, 0.012), (0.44, 0.012), (0.45, 0.0)], POLY, seg=14, name='baton')
        for i in range(8):
            cyl(root, 0.0158, 0.006, (0, 0, -0.06 + i * 0.015), m=RUBBER(), seg=14, name=f'ring{i}', axis='Z')
        cyl(root, 0.015, 0.012, (0, 0, 0.44), m=BLACKENED(), seg=14, bev=0.004, name='tip', axis='Z')
        return {'muzzle': (0, 0.0, 0.44)}

    BUILD = {k[len('build_'):]: v for k, v in dict(globals()).items() if k.startswith('build_') and callable(v)}

    # ----------------------------------------------------------------- poses
    # Per profile and frame: where the right hand is (camera space: +X right, +Y ahead, +Z up),
    # where the handle points, where the edge (striking face) points, the right elbow, and for
    # two-handed weapons the left elbow. Chainsaws: the handle entry is the saw's up, the edge
    # entry its bar. A weapon may change any frame (keys={frame: (...)}), or shift them all.
    POSES = {
        'knife': {
            'idle': ((0.17, 0.3, -0.17), (-0.3, 0.55, 0.78), (-0.95, 0.2, 0.0), (0.32, 0.12, -0.4)),
            'light1': ((0.21, 0.25, -0.13), (-0.05, 0.3, 0.95), (-1, 0.1, 0.0), (0.36, 0.06, -0.36)),
            'light2': ((0.08, 0.42, -0.1), (-0.25, 0.92, 0.3), (-0.95, -0.25, 0.1), (0.28, 0.16, -0.34)),
            'light3': ((0.14, 0.34, -0.15), (-0.3, 0.75, 0.6), (-0.95, 0.2, 0.1), (0.3, 0.12, -0.38)),
            'heavy1': ((0.24, 0.27, -0.06), (0.35, 0.25, 0.9), (-0.85, 0.5, 0.1), (0.38, 0.08, -0.34)),
            'heavy2': ((0.24, 0.27, 0.0), (0.6, -0.05, 0.8), (-0.5, 0.85, 0.2), (0.4, 0.06, -0.3)),
            'heavy3': ((0.07, 0.38, -0.08), (-0.78, 0.55, -0.2), (-0.3, -0.1, -0.95), (0.3, 0.18, -0.38)),
            'heavy4': ((-0.03, 0.35, -0.17), (-0.8, 0.3, -0.52), (-0.35, -0.3, -0.9), (0.24, 0.2, -0.42)),
            'recover': ((0.16, 0.3, -0.2), (-0.4, 0.6, 0.7), (-0.9, 0.3, -0.2), (0.32, 0.1, -0.42)),
            'block': ((0.12, 0.3, -0.07), (-0.15, 0.25, 0.96), (-0.55, 0.85, 0.0), (0.3, 0.1, -0.36)),
            'inspect1': ((0.08, 0.27, -0.12), (-0.2, 0.3, 0.93), (1, 0.1, 0.0), (0.28, 0.06, -0.4)),
            'inspect2': ((0.1, 0.27, -0.11), (0.3, 0.35, 0.88), (-1, 0.1, 0.3), (0.3, 0.06, -0.4)),
        },
        'sword': {
            'idle': ((0.2, 0.34, -0.16), (-0.15, 0.62, 0.77), (-1, 0.1, 0.1), (0.34, 0.16, -0.42)),
            'light1': ((0.25, 0.3, -0.07), (0.55, 0.35, 0.76), (-0.65, 0.75, 0.0), (0.38, 0.1, -0.34)),
            'light2': ((0.13, 0.4, -0.1), (-0.8, 0.55, 0.15), (-0.5, -0.8, 0.1), (0.32, 0.2, -0.4)),
            'light3': ((0.0, 0.37, -0.16), (-0.9, 0.12, -0.15), (-0.12, -0.98, 0.0), (0.26, 0.2, -0.44)),
            'heavy1': ((0.24, 0.3, 0.0), (0.4, 0.1, 0.91), (-0.6, 0.8, 0.0), (0.4, 0.08, -0.3)),
            'heavy2': ((0.26, 0.27, 0.05), (0.55, -0.35, 0.76), (-0.3, 0.6, 0.75), (0.42, 0.04, -0.28)),
            'heavy3': ((0.1, 0.42, -0.06), (-0.6, 0.6, -0.5), (-0.55, 0.1, -0.83), (0.34, 0.2, -0.4)),
            'heavy4': ((-0.03, 0.38, -0.19), (-0.75, 0.25, -0.62), (-0.3, -0.3, -0.9), (0.26, 0.22, -0.44)),
            'recover': ((0.18, 0.34, -0.2), (-0.5, 0.75, 0.35), (-0.8, 0.0, -0.5), (0.34, 0.14, -0.46)),
            'block': ((0.16, 0.36, -0.06), (-0.97, 0.2, 0.12), (0, 0.15, 1), (0.34, 0.1, -0.4)),
            'inspect1': ((0.1, 0.3, -0.12), (-0.25, 0.35, 0.9), (1, 0.2, 0.0), (0.3, 0.08, -0.42)),
            'inspect2': ((0.14, 0.3, -0.1), (0.35, 0.4, 0.85), (-1, -0.1, 0.3), (0.32, 0.08, -0.42)),
        },
        'blunt': {
            'idle': ((0.21, 0.35, -0.18), (-0.15, 0.62, 0.77), (-1, 0.1, 0.1), (0.34, 0.16, -0.42)),
            'light1': ((0.23, 0.33, -0.08), (0.3, 0.45, 0.84), (-0.3, 0.9, 0.2), (0.38, 0.12, -0.34)),
            'light2': ((0.15, 0.41, -0.13), (-0.7, 0.65, 0.3), (-0.2, -0.1, -1), (0.33, 0.2, -0.42)),
            'light3': ((0.05, 0.4, -0.19), (-0.84, 0.54, -0.12), (-0.1, 0.1, -1), (0.26, 0.22, -0.44)),
            'heavy1': ((0.25, 0.29, -0.03), (0.35, -0.15, 0.92), (0, 1, 0.2), (0.4, 0.06, -0.32)),
            'heavy2': ((0.18, 0.29, 0.05), (0.05, -0.5, 0.86), (0, 0.8, 0.5), (0.36, 0.02, -0.28)),
            'heavy3': ((0.08, 0.42, -0.03), (-0.2, 0.9, -0.35), (0, -0.35, -0.94), (0.3, 0.2, -0.38)),
            'heavy4': ((0.06, 0.4, -0.16), (-0.15, 0.55, -0.82), (0, -0.82, -0.55), (0.28, 0.2, -0.44)),
            'recover': ((0.19, 0.34, -0.2), (-0.5, 0.75, 0.35), (-0.8, 0.0, -0.5), (0.34, 0.14, -0.46)),
            'block': ((0.16, 0.36, -0.05), (-0.97, 0.2, 0.15), (0, 0.2, 1), (0.34, 0.1, -0.4)),
            'inspect1': ((0.1, 0.3, -0.14), (-0.3, 0.4, 0.86), (1, 0.2, 0), (0.3, 0.08, -0.42)),
            'inspect2': ((0.12, 0.3, -0.14), (0.2, 0.5, 0.84), (-1, -0.2, 0.2), (0.32, 0.08, -0.42)),
        },
        'heavy': {
            # The left hand is below the right on the haft, so the haft must point up or forward in every frame
            # (pointing back or down puts the left hand right in front of the camera).
            'idle': ((0.16, 0.4, -0.2), (-0.45, 0.55, 0.7), (-0.75, -0.55, 0.0), (0.34, 0.14, -0.46), (0.06, 0.12, -0.48)),
            'light1': ((0.24, 0.36, -0.14), (0.55, 0.45, 0.7), (-0.6, 0.75, 0.0), (0.42, 0.1, -0.42), (0.16, 0.1, -0.5)),
            'light2': ((0.06, 0.48, -0.2), (-0.8, 0.55, 0.2), (-0.45, -0.8, 0.1), (0.3, 0.2, -0.44), (0.06, 0.16, -0.5)),
            'light3': ((-0.04, 0.44, -0.24), (-0.9, 0.35, 0.25), (-0.3, -0.95, 0.05), (0.26, 0.22, -0.46), (0.1, 0.18, -0.52)),
            'heavy1': ((0.24, 0.32, -0.06), (0.2, 0.2, 0.96), (-1, 0.1, 0.2), (0.42, 0.08, -0.36), (0.14, 0.06, -0.48)),
            'heavy2': ((0.22, 0.3, -0.02), (0.15, -0.45, 0.88), (0, 0.88, 0.47), (0.42, 0.04, -0.32), (0.12, 0.02, -0.46)),
            'heavy3': ((0.1, 0.36, -0.2), (-0.45, 0.75, 0.48), (-0.58, 0.16, -0.79), (0.32, 0.18, -0.5), (0.12, 0.0, -0.56)),
            'heavy4': ((0.04, 0.38, -0.26), (-0.55, 0.83, -0.05), (-0.18, -0.17, -0.94), (0.28, 0.2, -0.54), (0.1, 0.0, -0.6)),
            'recover': ((0.12, 0.38, -0.22), (-0.3, 0.75, 0.6), (-0.6, -0.4, -0.65), (0.32, 0.14, -0.48), (0.04, 0.1, -0.52)),
            'block': ((0.14, 0.38, -0.1), (-0.65, 0.25, 0.72), (0, 1, 0), (0.34, 0.12, -0.44), (0.0, 0.12, -0.48)),
            'inspect1': ((0.12, 0.36, -0.2), (-0.4, 0.6, 0.69), (1, 0.3, 0.2), (0.32, 0.1, -0.48), (0.04, 0.1, -0.5)),
            'inspect2': ((0.14, 0.36, -0.2), (-0.2, 0.6, 0.77), (-1, -0.2, 0.3), (0.34, 0.1, -0.48), (0.06, 0.1, -0.5)),
        },
        'polearm': {
            # The left hand holds the shaft behind the right (behind the eye, out of sight), so the view shows the
            # right hand and the head, not a long left arm across the screen.
            'idle': ((0.15, 0.3, -0.2), (-0.25, 0.9, 0.35), (-1, 0, 0), (0.3, -0.02, -0.42), (0.1, -0.35, -0.5)),
            'light1': ((0.19, 0.22, -0.17), (-0.25, 0.9, 0.35), (-1, 0, 0), (0.34, -0.08, -0.38), (0.1, -0.35, -0.5)),
            'light2': ((0.08, 0.42, -0.13), (-0.15, 0.95, 0.27), (-1, 0, 0), (0.28, 0.1, -0.38), (0.1, -0.35, -0.5)),
            'light3': ((0.13, 0.33, -0.19), (-0.22, 0.9, 0.33), (-1, 0, 0), (0.3, 0.02, -0.42), (0.1, -0.35, -0.5)),
            'heavy1': ((0.04, 0.28, -0.2), (0.6, 0.75, 0.25), (-0.75, 0.6, 0), (0.28, -0.04, -0.42), (0.1, -0.35, -0.5)),
            'heavy2': ((0.1, 0.32, -0.17), (0.1, 0.95, 0.25), (-0.95, 0.1, 0), (0.3, 0.0, -0.42), (0.1, -0.35, -0.5)),
            'heavy3': ((0.2, 0.32, -0.16), (-0.55, 0.8, 0.15), (-0.8, -0.55, 0), (0.34, 0.02, -0.4), (0.1, -0.35, -0.5)),
            'heavy4': ((0.24, 0.28, -0.18), (-0.85, 0.45, 0.0), (-0.45, -0.85, 0), (0.36, -0.02, -0.4), (0.1, -0.35, -0.5)),
            'recover': ((0.17, 0.28, -0.2), (-0.35, 0.85, 0.3), (-1, 0, 0), (0.32, -0.04, -0.42), (0.1, -0.35, -0.5)),
            'block': ((0.18, 0.32, -0.08), (-0.97, 0.15, 0.15), (0, 0.1, 1), (0.34, 0.06, -0.4), (0.1, -0.35, -0.5)),
            'inspect1': ((0.12, 0.26, -0.14), (-0.15, 0.55, 0.82), (1, 0.15, 0), (0.3, -0.02, -0.44), (0.1, -0.35, -0.5)),
            'inspect2': ((0.12, 0.26, -0.14), (0.1, 0.5, 0.86), (-1, 0, 0.2), (0.3, -0.02, -0.44), (0.1, -0.35, -0.5)),
        },
        'fist': {
            'idle': ((0.1, 0.2, -0.08), (-0.85, 0.1, 0.5), (0.1, 0.5, 0.86), (0.2, 0.15, -0.4)),
            'light1': ((0.13, 0.17, -0.11), (-0.85, 0.1, 0.5), (0.15, 0.4, 0.9), (0.24, 0.1, -0.4)),
            'light2': ((0.04, 0.4, -0.02), (-0.9, 0.0, 0.4), (0.0, 0.95, 0.3), (0.16, 0.12, -0.3)),
            'light3': ((0.09, 0.25, -0.07), (-0.85, 0.1, 0.5), (0.05, 0.6, 0.8), (0.2, 0.12, -0.4)),
            'heavy1': ((0.17, 0.22, -0.1), (-0.6, -0.2, 0.77), (0.4, 0.4, 0.82), (0.3, 0.05, -0.36)),
            'heavy2': ((0.16, 0.3, -0.04), (-0.5, -0.6, 0.6), (-0.6, 0.7, 0.3), (0.36, 0.12, -0.3)),
            'heavy3': ((0.02, 0.38, -0.02), (-0.95, 0.0, 0.3), (0.0, 1.0, 0.1), (0.22, 0.16, -0.3)),
            'heavy4': ((-0.08, 0.34, -0.1), (-0.8, -0.3, 0.5), (-0.6, 0.75, -0.2), (0.16, 0.18, -0.36)),
            'recover': ((0.1, 0.23, -0.09), (-0.85, 0.1, 0.5), (0.1, 0.55, 0.83), (0.2, 0.14, -0.4)),
            'inspect1': ((0.06, 0.22, -0.06), (0.1, 0.1, 1.0), (-0.5, -0.85, 0), (0.1, 0.36, -0.35)),
            'inspect2': ((0.08, 0.22, -0.06), (0.3, 0.0, 0.95), (0.5, -0.85, 0), (0.06, 0.36, -0.38)),
        },
        'chainsaw': {
            'start1': ((0.16, 0.27, -0.27), (0.35, 0.05, 0.94), (-0.25, 0.95, -0.12), (0.34, 0.0, -0.5), (-0.24, 0.1, -0.45)),
            'start2': ((0.17, 0.26, -0.26), (0.38, 0.05, 0.93), (-0.22, 0.95, -0.1), (0.34, 0.0, -0.5), (-0.4, 0.05, -0.2)),
            # Running, the saw is rolled onto its left side (its top to the left) so the bar is seen from
            # above and to the side, reaching up the screen, rather than edge-on behind the motor.
            'start3': ((0.14, 0.3, -0.24), (-0.6, 0.0, 0.8), (-0.05, 0.97, 0.2), (0.34, 0.0, -0.5), (-0.15, 0.15, -0.45)),
            'idle0': ((0.12, 0.32, -0.22), (-1, 0, 0.1), (0, 0.97, 0.25), (0.34, 0.0, -0.5), (-0.15, 0.15, -0.45)),
            'idle1': ((0.123, 0.322, -0.218), (-0.99, 0.02, 0.12), (0.01, 0.97, 0.24), (0.34, 0.0, -0.5), (-0.15, 0.15, -0.45)),
            'rev': ((0.12, 0.33, -0.21), (-0.98, -0.05, 0.15), (-0.02, 0.92, 0.4), (0.34, 0.0, -0.5), (-0.15, 0.15, -0.45)),
            'cut0': ((0.08, 0.4, -0.2), (-1, 0, 0.1), (-0.05, 0.98, 0.18), (0.32, 0.08, -0.48), (-0.18, 0.22, -0.44)),
            'cut1': ((0.083, 0.403, -0.198), (-0.99, 0.02, 0.12), (-0.04, 0.98, 0.19), (0.32, 0.08, -0.48), (-0.18, 0.22, -0.44)),
            'stop': ((0.14, 0.3, -0.26), (-0.85, 0.0, 0.5), (0, 0.97, 0.1), (0.34, 0.0, -0.5), (-0.15, 0.15, -0.45)),
        },
    }
    POSES['energy'] = POSES['sword']
    # The per-frame state of each profile (passed to the builder as st).
    STATES = {
        'energy': {'idle': dict(glow=1.0), 'light1': dict(glow=1.0), 'light2': dict(glow=1.45), 'light3': dict(glow=1.2), 'heavy1': dict(glow=1.15),
                   'heavy2': dict(glow=1.3), 'heavy3': dict(glow=1.6), 'heavy4': dict(glow=1.3), 'recover': dict(glow=1.0), 'block': dict(glow=1.35),
                   'inspect1': dict(glow=0.9), 'inspect2': dict(glow=0.9)},
        'chainsaw': {
            'start1': dict(on=False, cord=0.0), 'start2': dict(on=False, cord=1.0), 'start3': dict(on=True, cord=0.0, smoke=1.0, phase=0.0),
            'idle0': dict(on=True, phase=0.0), 'idle1': dict(on=True, phase=0.5, smoke=0.6), 'rev': dict(on=True, blur=True, smoke=1.3),
            'cut0': dict(on=True, blur=True, sparks=0), 'cut1': dict(on=True, blur=True, sparks=1), 'stop': dict(on=False, phase=0.25),
        },
    }
    # Dual weapons: per frame, (right pose, how far it moves outwards), (left pose, outwards); the
    # left one is the mirror image of a right-hand pose of the weapon's dualbase profile.
    DUAL = {
        'idle': (('idle', 0.03), ('idle', 0.03)),
        'light1': (('light1', 0.0), ('idle', 0.05)),
        'light2': (('light2', 0.0), ('recover', 0.07)),
        'light3': (('recover', 0.07), ('light1', 0.0)),
        'light4': (('idle', 0.05), ('light2', 0.0)),
        'heavy1': (('heavy1', 0.02), ('heavy1', 0.02)),
        'heavy2': (('heavy2', 0.02), ('heavy2', 0.02)),
        'heavy3': (('heavy3', 0.05), ('heavy3', 0.05)),
        'heavy4': (('heavy4', 0.1), ('heavy4', 0.1)),
        'recover': (('recover', 0.04), ('recover', 0.04)),
        'block': (('xblock', 0.0), ('xblock', 0.0)),
        'inspect1': (('inspect1', 0.05), ('recover', 0.08)),
        'inspect2': (('recover', 0.08), ('inspect1', 0.05)),
    }
    XBLOCK = {'knife': ((0.08, 0.3, -0.1), (-0.55, 0.3, 0.78), (0.0, 1.0, 0.2), (0.3, 0.08, -0.4)),
              'sword': ((0.1, 0.34, -0.12), (-0.62, 0.3, 0.72), (0.0, 1.0, 0.2), (0.32, 0.1, -0.42)),
              'blunt': ((0.1, 0.34, -0.12), (-0.62, 0.3, 0.72), (0.0, 1.0, 0.2), (0.32, 0.1, -0.42))}
    MELEE_SCALE = 1.15  # drawn a little chunkier than life, like models.py's axe

    def mirror(v):
        return (-v[0], v[1], v[2])

    # Trying poses: SFM_TRY names a JSON file {id: {frame: [hand, handle, edge, elbow, (elbowL)], ...}}; only those frames
    # are rendered (any names; a 'state' entry {frame: {...}} sets their state).
    TRY = json.load(open(os.environ['SFM_TRY'])) if os.environ.get('SFM_TRY') else None

    def pose_of(wid, frame):
        spec = MELEE[wid]
        prof = spec['profile']
        key = (TRY or {}).get(wid, {}).get(frame) or spec.get('keys', {}).get(frame) or POSES[prof][frame]
        hand, handle, edge = Vector(key[0]), key[1], key[2]
        hand += Vector(spec.get('shift', (0, 0, 0)))
        rest = [tuple(e) for e in key[3:]]
        if spec.get('elbow2') and len(rest) > 1:
            rest[1] = spec['elbow2']  # the left elbow for every frame (a two-handed tool whose front grip is far forward)
        if spec.get('lift'):  # hand and elbows moved together: the whole hold higher in the view
            lift = Vector(spec['lift'])
            hand += lift
            rest = [tuple(Vector(e) + lift) for e in rest]
        return (tuple(hand), handle, edge, *rest)

    def start_view():
        M.clear_scene()
        M.lights_view()
        cam = M.camera_view()
        scene.render.resolution_x = M.VIEW_W
        scene.render.resolution_y = M.VIEW_H
        scene.render.resolution_percentage = 50 if os.environ.get('SFM_PREVIEW') else 100
        return cam

    # ----------------------------------------------------------------- hands
    GRIPS = {}  # the fitted grip of each hold (it does not change from frame to frame)

    def near_meshes(space, at, radius=0.16):
        """The weapon's solid parts within `radius` of a hold (what the fingers close round)."""
        bpy.context.view_layer.update()
        inv = space.matrix_world.inverted()
        P = Vector(at)
        out = []
        for ob in space.children_recursive:
            if ob.type != 'MESH' or ob.hide_render or ob.name.startswith('fx') or ob.name.startswith('hand_'):
                continue
            cs = [inv @ (ob.matrix_world @ Vector(c)) for c in ob.bound_box]
            lo = Vector((min(c.x for c in cs), min(c.y for c in cs), min(c.z for c in cs)))
            hi = Vector((max(c.x for c in cs), max(c.y for c in cs), max(c.z for c in cs)))
            d = Vector((max(lo.x - P.x, 0, P.x - hi.x), max(lo.y - P.y, 0, P.y - hi.y), max(lo.z - P.z, 0, P.z - hi.z))).length
            if d < radius:
                out.append(ob)
        return out

    def fit_hand(key, h, space, others=(), seed=1):
        """One hand on its hold: placed, pressed on, fingers closed (once per hold, then reused), built
        with its forearm towards the elbow (camera space when view_elbow)."""
        parent = space
        hand = M.Hand(h['side'], f"hand_{h['side'].lower()}{h.get('tag', '')}", parent, cup=h.get('cup', 0.35))
        ck = (key, json.dumps({k: v for k, v in h.items() if k not in ('elbow', 'view_elbow')}, sort_keys=True, default=str))
        if ck in GRIPS:
            g = GRIPS[ck]
            hand.M, hand.back = g['M'].copy(), g['back'].copy()
            hand.fingers = [list(f) for f in g['fingers']]
            hand.spread = list(g['spread'])
            hand.thumb = dict(g['thumb'], a=list(g['thumb']['a']))
            hand.U, hand.P, hand.hug_deg = g['U'], g['P'], 0
        else:
            hand.place(h['at'], h['up'], h['back'])
            for axis, deg in h.get('turn', ()):
                hand.turn(axis, deg)
            hand.thumb['roll'] = h.get('roll', -70)
            hand.hug_deg = 0
            if h.get('open'):
                hand.fingers = [list(f) for f in h['open']]
                hand.thumb.update(yaw=55, pitch=-10, a=[5.0, 5.0])
            else:
                obst = M.Obstacles(near_meshes(space, h['at'], h.get('reach', 0.16)) + list(others), space)
                if h.get('hug'):
                    hand.hug(obst, h.get('gap', -0.0008), h['hug'])
                else:
                    hand.press(obst, h.get('gap', -0.0008))
                hand.grip(obst, thumb=h.get('thumb'), thumb_dir=h.get('thumb_dir'), top=h.get('top'))
            GRIPS[ck] = dict(M=hand.M.copy(), back=hand.back.copy(), fingers=[list(f) for f in hand.fingers], spread=list(hand.spread),
                             thumb=dict(hand.thumb, a=list(hand.thumb['a'])), U=hand.U.copy(), P=hand.P.copy())
        elbow = h['elbow']
        if h.get('view_elbow'):
            bpy.context.view_layer.update()
            elbow = tuple(parent.matrix_world.inverted() @ Vector(elbow))
        hand.build(elbow, seed=seed)
        hand.elbow_p = elbow
        return hand

    def right_hold(spec, elbow):
        h = dict(side='R', at=(0, 0, 0), up=(0, 0, 1), back=(1, -0.15, 0), elbow=elbow, view_elbow=True, thumb='fist', cup=0.35)
        h.update(spec.get('hold', {}))
        return h

    def left_hold(spec, elbow, two=None):
        h = dict(side='L', at=(0, 0, spec['two'] if two is None else two), up=(0, 0, 1), back=(-1, -0.15, 0), elbow=elbow, view_elbow=True,
                 thumb='fist', cup=0.35)
        h.update(spec.get('hold2', {}))
        return h

    def place(root, k, hand, handle, edge):
        root.location = Vector(hand) / k
        root.rotation_euler = Euler([R(a) for a in M.orient(handle, edge)], 'XYZ')

    # ----------------------------------------------------------------- frames

    def state_of(spec, frame):
        st = {'frame': frame}
        st.update(STATES.get(spec['profile'], {}).get(frame, {}))
        if spec.get('glow') and spec['profile'] != 'energy':
            st.setdefault('glow', STATES['energy'].get(frame, {}).get('glow', 1.0))
        if spec.get('start') == 'switch':
            st['cord'] = 0.0
            if frame == 'start2':
                st['switch'] = True
        st.update(spec.get('states', {}).get(frame, {}))
        if TRY:
            st.update(TRY.get(spec.get('_id', ''), {}).get('state', {}).get(frame, {}))
        return st

    def melee_frame(wid, frame):
        spec = MELEE[wid]
        prof = spec['profile']
        cam = start_view()
        k = spec.get('scale', MELEE_SCALE)
        holder = empty('holder', None)
        holder.scale = (k, k, k)
        st = state_of(spec, frame)
        info = {}
        if prof == 'dual':
            (pr, pushr), (pl, pushl) = DUAL[frame]
            base = spec['dualbase']
            bases = (spec.get('dualbase_r', base), spec.get('dualbase_l', base))
            made = []
            tips = []
            for side, (pname, push), bname, bid in (('R', (pr, pushr), bases[0], spec['pair'][0]), ('L', (pl, pushl), bases[1], spec['pair'][1])):
                key = XBLOCK[bname] if pname == 'xblock' else POSES[bname][pname]
                hand, handle, edge, elbow = Vector(key[0]) + Vector((push, 0, 0)), key[1], key[2], key[3]
                if side == 'L':
                    hand, handle, edge, elbow = mirror(hand), mirror(handle), mirror(edge), mirror(elbow)
                    if pname == 'xblock':
                        hand = (hand[0], hand[1] + 0.025, hand[2] - 0.01)
                root = empty(f'gun_{side}', holder)
                parts = BUILD[bid](root, dict(st, side=side)) or {}
                place(root, k, hand, handle, edge)
                h = right_hold(spec, elbow) if side == 'R' else dict(left_hold(spec, elbow, two=0.0), back=(-1, -0.15, 0))
                h.update(spec.get('hold_' + side, {}))
                made.append(fit_hand((wid, side), h, root, seed=1 if side == 'R' else 2))
                if parts.get('after_hand'):
                    parts['after_hand'](root, made[-1], parts)
                bpy.context.view_layer.update()
                tips.append(M.project(cam, root.matrix_world @ Vector(parts.get('muzzle', (0, 0, 0.2)))))
            info = {'muzzle': tips[0], 'muzzleL': tips[1]}
        else:
            hand, handle, edge, *elbows = pose_of(wid, frame)
            root = empty('gun', holder)
            parts = BUILD[spec.get('model', wid)](root, st) or {}
            head = spec.get('head') if frame != 'pickup' else None
            if head:  # (z where the head starts, factor): a long polearm's head drawn bigger so it reads at that distance
                z0, f = head
                bpy.context.view_layer.update()
                inv = root.matrix_world.inverted()
                pivot = Vector((0, 0, z0))
                for ch in list(root.children):
                    zs = [(inv @ (o.matrix_world @ Vector(c))).z for o in [ch] + list(ch.children_recursive) if o.type == 'MESH' for c in o.bound_box]
                    if zs and min(zs) >= z0 - 1e-4:
                        ch.location = pivot + (ch.location - pivot) * f
                        ch.scale = ch.scale * f
                mz = Vector(parts.get('muzzle', (0, 0, 0.3)))
                if mz.z >= z0:
                    parts['muzzle'] = tuple(pivot + (mz - pivot) * f)
            slide = spec.get('slide', 0.0)  # held further up the haft: the weapon slides down through the hands
            if slide:
                for ch in root.children:
                    ch.location.z -= slide
                parts['muzzle'] = tuple(Vector(parts.get('muzzle', (0, 0, 0.3))) - Vector((0, 0, slide)))
            place(root, k, hand, handle, edge)
            holds = []
            if prof == 'chainsaw':
                rh = dict(side='R', at=(0, 0, 0), up=(0, 1, 0), back=(0.2, 0, 1), elbow=elbows[0], view_elbow=True, thumb='fist', cup=0.3)
                rh.update(spec.get('hold', {}))
                holds.append(('R', rh, root))
                lh = dict(side='L', at=spec.get('front', (-0.074, 0.175, 0.045)), up=(0, 0.15, 1), back=(-1, -0.1, 0.2), elbow=elbows[1], view_elbow=True,
                          thumb='fist', cup=0.3)
                lh.update(spec.get('hold2', {}))
                if frame in ('start1', 'start2') and spec.get('start') == 'pull':
                    lh = dict(side='L', at=(0, 0, 0), up=(0, 0, 1), back=(-0.3, 0.2, 1), elbow=elbows[1], view_elbow=True, thumb='fist', cup=0.3,
                              tag='_cord')
                    holds.append(('L', lh, parts['starter']))
                else:
                    holds.append(('L', lh, root))
            else:
                holds.append(('R', right_hold(spec, elbows[0]), root))
                if spec.get('two') is not None and len(elbows) > 1:
                    holds.append(('L', left_hold(spec, elbows[1]), root))
            made = []
            for side, h, space in holds:
                made.append(fit_hand((wid, side, space.name.split('.')[0]), h, space, [o for m_ in made for o in m_.objects], seed=len(made) + 1))
            if parts.get('after_hand'):
                parts['after_hand'](root, made[0], parts)
            bpy.context.view_layer.update()
            info = {'muzzle': M.project(cam, root.matrix_world @ Vector(parts.get('muzzle', (0, 0, 0.3))))}
        M.render_with_ids(os.path.join(OUT, f'view_{wid}_{frame}.png'))
        return info

    # ----------------------------------------------------------------- pickups

    def build_lying(wid):
        spec = MELEE[wid]

        def build(root):
            st = {'frame': 'pickup', 'glow': 1.0, 'on': False}
            if spec['profile'] == 'dual':
                a, b = spec['pair']
                ra = empty('a', root, (0, 0, -0.03), (0, 0, 0))
                BUILD[a](ra, dict(st, side='R'))
                rb = empty('b', root, (0, 0, 0.03), (0, 0, 52))
                BUILD[b](rb, dict(st, side='L'))
            else:
                BUILD[spec.get('model', wid)](root, st)
        return build

    def lie_of(wid):
        spec = MELEE[wid]
        if spec['profile'] == 'chainsaw':
            return spec.get('lie', ((0, 0, 0), (0, 0, -60), 22))
        if spec['profile'] == 'dual':
            return spec.get('lie', ((0, 0, 0), (0, 90, 20), 50))
        return spec.get('lie', ((0, 0, 0), (0, 90, 30), 40))

    def render_weapon(wid, meta):
        info = meta.setdefault(wid, {})
        frames = [f for f in TRY[wid] if f != 'state'] if TRY else frames_of(wid)
        for frame in frames:
            if ONLY and any(o.startswith(wid + ':') for o in ONLY) and f'{wid}:{frame}' not in ONLY:
                continue
            t0 = time.time()
            info[frame] = melee_frame(wid, frame)
            print(f'MELEE {wid} {frame} {time.time() - t0:.1f}s {info[frame]}', flush=True)

    def main():
        meta_path = os.path.join(OUT, 'melee.json')
        meta = {'view': {}, 'pickups': {}}
        if os.path.exists(meta_path):
            with open(meta_path) as fh:
                old = json.load(fh)
            for k in meta:
                meta[k] = old.get(k, {})

        def save():
            with open(meta_path, 'w') as fh:
                json.dump(meta, fh, indent=1)

        for wid in (list(TRY) if TRY else wanted_ids(ONLY)):
            spec = MELEE[wid]
            needed = [spec.get('model', wid)] if spec['profile'] != 'dual' else list(spec['pair'])
            if any(b not in BUILD for b in needed):
                print(f'MELEE SKIP {wid}: no builder yet', flush=True)
                continue
            t0 = time.time()
            try:
                render_weapon(wid, meta['view'])
            except Exception:
                import traceback
                traceback.print_exc()
                print(f'MELEE FAILED {wid}', flush=True)
                continue
            save()
            if not (ONLY and any(':' in o and o.startswith(wid + ':') for o in ONLY)) and not os.environ.get('SFM_PREVIEW') and not TRY:
                keep = scene.cycles.samples
                scene.cycles.samples = max(keep, 32)
                loc, rot, elev = lie_of(wid)
                M.shoot_pickup(f'pickup_{wid}', meta['pickups'], build_lying(wid), loc, rot, elev)
                scene.cycles.samples = keep
                save()
            print(f'MELEE DONE {wid} in {time.time() - t0:.0f} s', flush=True)
        save()
        print('MELEE ALL DONE', OUT)

    main()


# ===================================================================== finishing (plain Python)

def finish_main(args):
    import numpy as np
    from PIL import Image, ImageDraw

    renders = args[0] if args and not args[0].startswith('-') and os.path.isdir(args[0]) else os.path.join(ROOT, 'tools', 'art', 'out', 'melee')
    rest = args[1:] if args and os.path.isdir(args[0]) else args
    only = rest[0].split(',') if rest else None
    pack_root = os.path.join(ROOT, 'src', 'assets', 'builtin', 'weapons', 'packs')
    BASE_W, BASE_H = 640, 400
    CANVAS, PX_PER_UNIT = 64, 128

    # ---- as in sprites.py (copied, since importing it would rewrite weapons.json)
    BODY_IDS = {(255, 0, 0): 254, (0, 255, 0): 253, (0, 0, 255): 252, (255, 255, 0): 251, (255, 0, 255): 250, (0, 255, 255): 255}
    BODY_CODES = (254, 253, 252, 251, 250)
    TIE_ORDER = (253, 252, 254, 251, 250, 255)
    GREY_LO, GREY_HI, GREY_GAMMA = 0.17, 0.85, 1.3
    GREY_STEPS = np.round(np.linspace(0, 255, 32)).astype(np.uint8)

    def body_codes(id_img):
        a = np.asarray(id_img.convert('RGBA'), dtype=np.int16)
        code = np.zeros(a.shape[:2], np.uint8)
        best = np.full(a.shape[:2], 10 ** 6)
        vis = a[..., 3] >= 128
        for col, c in BODY_IDS.items():
            d = np.abs(a[..., :3] - np.array(col)).sum(-1)
            m = vis & (d < best)
            code[m] = c
            best = np.where(m, d, best)
        return code

    def body_grey(lum, steps=None):
        steps = GREY_STEPS if steps is None else steps
        g = 30 + np.clip((lum - GREY_LO) / (GREY_HI - GREY_LO), 0, None) ** GREY_GAMMA * 205
        g = np.clip(g, 6, 250)
        return steps[np.abs(g[..., None] - steps[None, None, :].astype(np.float64)).argmin(-1)]

    def finish_view(src, id_img, colors, threshold=110, steps=None):
        rgba = np.asarray(src.convert('RGBA'), dtype=np.float64) / 255
        code = body_codes(id_img)
        H, W = rgba.shape[0] // 2, rgba.shape[1] // 2
        blk = lambda x: x.reshape(H, 2, W, 2, *x.shape[2:])
        a = rgba[..., 3]
        alpha = blk(a).mean(axis=(1, 3))
        visible = alpha * 255 >= threshold
        cb = blk(code).reshape(H, 2, W, 2).transpose(0, 2, 1, 3).reshape(H, W, 4)
        votes = np.stack([(cb == c).sum(-1) for c in TIE_ORDER], -1)
        out_code = np.where(votes.max(-1) > 0, np.array(TIE_ORDER, np.uint8)[votes.argmax(-1)], 0).astype(np.uint8)
        miss = visible & (out_code == 0)
        if miss.any():
            pad = np.pad(out_code, 1)
            neigh = np.stack([pad[1 + dy:H + 1 + dy, 1 + dx:W + 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)], -1)
            nv = np.stack([(neigh == c).sum(-1) for c in TIE_ORDER], -1)
            fill = np.where(nv.max(-1) > 0, np.array(TIE_ORDER, np.uint8)[nv.argmax(-1)], 255)
            out_code = np.where(miss, fill, out_code)
        out_code = np.where(visible, out_code, 0)
        body_px = np.isin(code, BODY_CODES)
        wa = a * ~body_px
        wsum = blk(wa).sum(axis=(1, 3))
        wcol = blk(rgba[..., :3] * wa[..., None]).sum(axis=(1, 3)) / np.maximum(wsum, 1e-9)[..., None]
        allcol = blk(rgba[..., :3] * a[..., None]).sum(axis=(1, 3)) / np.maximum(blk(a).sum(axis=(1, 3)), 1e-9)[..., None]
        wcol = np.where((wsum > 1e-6)[..., None], wcol, allcol)
        lum = rgba[..., 0] * 0.299 + rgba[..., 1] * 0.587 + rgba[..., 2] * 0.114
        ba = a * body_px
        bsum = blk(ba).sum(axis=(1, 3))
        blum = blk(lum * ba).sum(axis=(1, 3)) / np.maximum(bsum, 1e-9)
        alum = (allcol * np.array([0.299, 0.587, 0.114])).sum(-1)
        blum = np.where(bsum > 1e-6, blum, alum)
        out = np.zeros((H, W, 4), np.uint8)
        weapon = out_code == 255
        if weapon.any():
            px = np.clip(wcol[weapon] * 255 + 0.5, 0, 255).astype(np.uint8)
            q = Image.fromarray(px.reshape(1, -1, 3), 'RGB').quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
            out[weapon, :3] = np.asarray(q.convert('RGB')).reshape(-1, 3)
            out[weapon, 3] = 255
        body = np.isin(out_code, BODY_CODES)
        if body.any():
            g = body_grey(blum[body], steps)
            out[body, 0] = out[body, 1] = out[body, 2] = g
            out[body, 3] = out_code[body]
        return Image.fromarray(out, 'RGBA')

    def to_palette(im):
        """RGBA with at most 256 distinct pixels -> a palette image whose alpha keeps every value exactly."""
        arr = np.asarray(im.convert('RGBA'))
        flat = arr.reshape(-1, 4)
        flat = np.where(flat[:, 3:4] == 0, 0, flat)
        cols, idx = np.unique(flat, axis=0, return_inverse=True)
        if len(cols) > 256:
            raise ValueError(f'{len(cols)} colours')
        order = np.argsort(cols[:, 3] != 0, kind='stable')
        inv = np.empty_like(order)
        inv[order] = np.arange(len(order))
        cols = cols[order]
        p = Image.fromarray(inv[idx.reshape(-1)].reshape(arr.shape[:2]).astype(np.uint8), 'P')
        pal = cols[:, :3].reshape(-1).tolist()
        p.putpalette(pal + [0] * (768 - len(pal)))
        p.info['transparency'] = bytes(cols[:, 3].tolist())
        return p

    def save_pal(im, path):
        p = to_palette(im)
        p.save(path, optimize=True, transparency=p.info['transparency'])
        back = np.asarray(Image.open(path).convert('RGBA')).copy()
        src = np.asarray(im.convert('RGBA')).copy()
        src[src[..., 3] == 0] = 0
        back[back[..., 3] == 0] = 0
        assert np.array_equal(back, src), f'{path}: the palette picture differs'
        return os.path.getsize(path)

    def harden(im, threshold=110):
        a = np.array(im.getchannel('A'))
        mask = Image.fromarray(((a >= threshold) * 255).astype(np.uint8))
        out = im.convert('RGB').convert('RGBA')
        out.putalpha(mask)
        return out

    def quantize(im, colors):
        a = im.getchannel('A')
        q = im.convert('RGB').quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGBA')
        q.putalpha(a)
        arr = np.array(q)
        arr[arr[:, :, 3] == 0, :3] = 0
        return Image.fromarray(arr)

    def outline(im, color=(14, 12, 10, 255)):
        a = np.array(im.getchannel('A')) > 0
        grown = a.copy()
        grown[1:, :] |= a[:-1, :]
        grown[:-1, :] |= a[1:, :]
        grown[:, 1:] |= a[:, :-1]
        grown[:, :-1] |= a[:, 1:]
        arr = np.array(im)
        arr[grown & ~a] = color
        return Image.fromarray(arr)

    def pickup_sprite(src, width_units):
        src = src.crop(src.getchannel('A').getbbox())
        target_w = max(8, round(width_units * PX_PER_UNIT))
        scale = min(target_w / src.width, (CANVAS - 2) / src.height)
        w, h = max(1, round(src.width * scale)), max(1, round(src.height * scale))
        mid = src.resize((w * 4, h * 4), Image.Resampling.LANCZOS)
        small = mid.resize((w, h), Image.Resampling.BOX)
        small = quantize(harden(small, 100), 40)
        canvas = Image.new('RGBA', (CANVAS, CANVAS), (0, 0, 0, 0))
        canvas.alpha_composite(small, ((CANVAS - w) // 2, CANVAS - 1 - h))
        return outline(canvas)

    def magenta(im):
        arr = np.asarray(im.convert('RGBA')).copy()
        m = (arr[..., 3] >= 250) & (arr[..., 3] < 255)
        arr[m] = (255, 0, 255, 255)
        return Image.fromarray(arr, 'RGBA')

    def anims_of(spec):
        prof = spec['profile']
        if prof == 'chainsaw':
            return {'start': [['start1', 0.22], ['start2', 0.16], ['start3', 0.3]] if spec.get('start') == 'pull' else [['start1', 0.12], ['start2', 0.1],
                                                                                                                     ['start3', 0.16]],
                    'idle': [['idle0', 0.06], ['idle1', 0.06]], 'rev': [['rev', 0.2]], 'cut': [['cut0', 0.05], ['cut1', 0.05]], 'stop': [['stop', 0.3]]}
        k = BASE_SPEED[prof] / spec['stats']['speed']
        out = {name: [[f, round(t * k, 3)] for f, t in seq] for name, seq in TIMING[prof].items()}
        if 'block' in PROFILE_FRAMES[prof]:
            out['block'] = [['block', 0.08]]
        out['inspect'] = [['inspect1', 0.6], ['inspect2', 0.6]]
        return out

    meta_path = os.path.join(renders, 'melee.json')
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {'view': {}, 'pickups': {}}
    ids = [w for w in wanted_ids(only) if w in meta.get('view', {}) and all(f in meta['view'][w] for f in frames_of(w))]
    sizes = {}
    docs = {}
    for wid in ids:
        spec = MELEE[wid]
        pack = spec['pack']
        folder = os.path.join(pack_root, pack)
        os.makedirs(folder, exist_ok=True)
        if pack not in docs:
            jpath = os.path.join(pack_root, f'{pack}.json')
            docs[pack] = json.load(open(jpath, encoding='utf-8')) if os.path.exists(jpath) else {'pack': pack, 'weapons': {}}
        entry_frames = {}
        for frame in frames_of(wid):
            src = os.path.join(renders, f'view_{wid}_{frame}.png')
            info = meta['view'][wid][frame]
            colors = spec.get('colors', 48)
            small = finish_view(Image.open(src), Image.open(src[:-4] + '_id.png'), colors)
            if small.size != (BASE_W, BASE_H):
                raise SystemExit(f'{wid} {frame}: rendered at {small.size} (a preview?), expected {(BASE_W, BASE_H)}')
            bb = small.getchannel('A').getbbox()
            if bb is None:
                raise SystemExit(f'{wid} {frame} rendered empty')
            crop = small.crop(bb)
            fname = f'{wid}_{frame}.png'
            sizes[fname] = save_pal(crop, os.path.join(folder, fname))
            steps = None
            while sizes[fname] > 12000 and (colors > 8 or steps is None):  # keep every frame well under 15 KB
                if colors > 16:
                    colors -= 8  # fewer colours on the weapon
                elif steps is None:
                    steps = GREY_STEPS[::2]  # then every other one of the hands' grey steps (still the same steps)
                else:
                    colors = 8  # a weapon filling the view (the chair): 8 colours
                small = finish_view(Image.open(src), Image.open(src[:-4] + '_id.png'), colors, steps=steps)
                bb = small.getchannel('A').getbbox()
                crop = small.crop(bb)
                sizes[fname] = save_pal(crop, os.path.join(folder, fname))
            mx, my = info['muzzle']
            entry_frames[frame] = {'file': fname, 'x': bb[0], 'y': bb[1], 'w': crop.width, 'h': crop.height,
                                   'muzzle': [round(mx * BASE_W), round(my * BASE_H)]}
            if 'muzzleL' in info:
                entry_frames[frame]['muzzleL'] = [round(info['muzzleL'][0] * BASE_W), round(info['muzzleL'][1] * BASE_H)]
        if spec['profile'] == 'chainsaw':
            entry_frames['idle'] = dict(entry_frames['stop'])  # the saw held with its motor off
        pk = os.path.join(renders, f'pickup_{wid}.png')
        if os.path.exists(pk):
            sizes[f'{wid}.png'] = save_pal(pickup_sprite(Image.open(pk).convert('RGBA'), min(spec['w'], 0.5)), os.path.join(folder, f'{wid}.png'))
        anims = anims_of(spec)
        sound = {'preset': spec['sound'][0], 'pitch': spec['sound'][1]}
        if spec['profile'] == 'chainsaw':
            sound.update(start='chainsaw-start' if spec.get('start') == 'pull' else 'switch-toggle',
                         cut='electric-saw-loop' if spec['sound'][0] == 'electric-saw' else 'chainsaw-cut')
        e = {'name': spec['name'], 'base': spec['base'], 'profile': spec['profile'], 'group': spec['group'], 'packs': spec['packs'], 'tags': spec['tags'],
             'stats': spec['stats'], 'frames': entry_frames, 'anims': anims}
        if spec['profile'] != 'chainsaw':
            e['anim'] = anims['light']  # the light attack, for code that plays one firing animation
            e['hits'] = DUAL_HITS if spec['profile'] == 'dual' else HITS
        else:
            e['anim'] = anims['cut']  # the cutting loop, for code that plays one firing animation
            e['hits'] = {'light': 'cut0', 'cut': 'cut0'}  # damage each time cut0 starts: ten times a second
            e['start'] = spec.get('start', 'pull')
        e.update({'pickup': wid, 'sound': sound, 'notes': spec.get('notes', '')})
        docs[pack]['weapons'][wid] = e
    for pack, doc in docs.items():
        doc['weapons'] = {k: doc['weapons'][k] for k in MELEE if k in doc['weapons']}
        with open(os.path.join(pack_root, f'{pack}.json'), 'w', encoding='utf-8') as fh:
            fh.write(json.dumps(doc, indent=1, ensure_ascii=False) + '\n')
    # ---- review sheets: each weapon's frames in a row (the hands magenta), its pickup at the end
    cw, ch = 256, 160
    rows = []
    for wid in ids:
        spec = MELEE[wid]
        folder = os.path.join(pack_root, spec['pack'])
        fr = docs[spec['pack']]['weapons'][wid]['frames']
        cells = []
        for frame in frames_of(wid):
            e = fr[frame]
            cell = Image.new('RGBA', (BASE_W, BASE_H), (58, 66, 76, 255))
            cell.alpha_composite(magenta(Image.open(os.path.join(folder, e['file']))), (e['x'], e['y']))
            cell = cell.resize((cw, ch), Image.Resampling.BOX)
            ImageDraw.Draw(cell).text((3, 2), frame, fill=(230, 230, 120, 255))
            cells.append(cell)
        pk = os.path.join(folder, f'{wid}.png')
        if os.path.exists(pk):
            cell = Image.new('RGBA', (ch, ch), (58, 66, 76, 255))
            cell.alpha_composite(Image.open(pk).convert('RGBA').resize((ch, ch), Image.Resampling.NEAREST))
            cells.append(cell)
        rows.append((wid, cells))
    per = 6
    for s in range(0, len(rows), per):
        chunk = rows[s:s + per]
        width = max(sum(c.width + 3 for c in cells) for _, cells in chunk) + 4
        sheet = Image.new('RGBA', (width, len(chunk) * (ch + 16) + 4), (30, 32, 36, 255))
        dr = ImageDraw.Draw(sheet)
        for r, (wid, cells) in enumerate(chunk):
            y = 4 + r * (ch + 16)
            sp = MELEE[wid]
            dr.text((6, y), f"{wid}  ({sp['name']}, {sp['profile']}, base {sp['base']})", fill=(230, 230, 230, 255))
            x = 4
            for c in cells:
                sheet.alpha_composite(c, (x, y + 13))
                x += c.width + 3
        name = f'review-{"-".join(only) if only else "all"}'.replace(':', '_')[:110] + f'-{s // per}.png'
        sheet.convert('RGB').save(os.path.join(renders, name))
        print('sheet', os.path.join(renders, name))
    if sizes:
        big = sorted(sizes.items(), key=lambda kv: -kv[1])[:6]
        print(f'{len(sizes)} pictures, {sum(sizes.values()) / 1024:.0f} KB, largest', [(k, round(v / 1024, 1)) for k, v in big])
    docs_main()
    return sizes


def preview_main(args):
    """A quick sheet of raw renders (preview or full size), the hands magenta through their maps:
    python tools/art/melee.py preview [renderDir] ids"""
    import numpy as np
    from PIL import Image, ImageDraw
    renders = os.path.join(ROOT, 'tools', 'art', 'out', 'melee')
    if args and os.path.isdir(args[0]):
        renders, args = args[0], args[1:]
    ids = args[0].split(',') if args else []
    rows = []
    cw, ch = 256, 160
    for wid in ids:
        cells = []
        extra = sorted(f[len(f'view_{wid}_'):-4] for f in os.listdir(renders) if f.startswith(f'view_{wid}_try') and not f.endswith('_id.png'))
        frames = extra if (len(args) > 1 and args[1] == 'try') else (args[1].split(',') if len(args) > 1 else frames_of(wid))
        for frame in frames:
            p = os.path.join(renders, f'view_{wid}_{frame}.png')
            if not os.path.exists(p):
                continue
            im = Image.open(p).convert('RGBA')
            idm = np.asarray(Image.open(p[:-4] + '_id.png').convert('RGBA').resize(im.size, Image.Resampling.NEAREST)).astype(int)
            arr = np.asarray(im).copy()
            body = (idm[..., 3] > 128) & ~((idm[..., 0] < 60) & (idm[..., 1] > 200) & (idm[..., 2] > 200))
            arr[body & (arr[..., 3] > 100)] = (255, 0, 255, 255)
            cell = Image.new('RGBA', im.size, (58, 66, 76, 255))
            cell.alpha_composite(Image.fromarray(arr))
            cell = cell.resize((cw, ch), Image.Resampling.BOX)
            ImageDraw.Draw(cell).text((3, 2), frame, fill=(230, 230, 120, 255))
            cells.append(cell)
        rows.append((wid, cells))
    width = max([sum(c.width + 3 for c in cells) for _, cells in rows] + [10]) + 4
    sheet = Image.new('RGB', (width, len(rows) * (ch + 16) + 4), (30, 32, 36))
    dr = ImageDraw.Draw(sheet)
    for r, (wid, cells) in enumerate(rows):
        y = 4 + r * (ch + 16)
        dr.text((6, y), wid, fill=(230, 230, 230))
        x = 4
        for c in cells:
            sheet.paste(c.convert('RGB'), (x, y + 13))
            x += c.width + 3
    out = os.path.join(renders, f'preview-{"-".join(ids)[:80]}.png')
    sheet.save(out)
    print('preview', out)


def docs_main(args=()):
    """Writes the claims (docs/catalog/claims/melee.json), the licence list (docs/licenses/melee.md)
    and the profile description (docs/catalog/claims/melee-profiles.md) from the finished packs:
    python tools/art/melee.py docs (finish runs it too)."""
    pack_root = os.path.join(ROOT, 'src', 'assets', 'builtin', 'weapons', 'packs')
    done, pictures = {}, {}
    for pack in PACKS:
        jp = os.path.join(pack_root, f'{pack}.json')
        if os.path.exists(jp):
            for wid in json.load(open(jp, encoding='utf-8'))['weapons']:
                done[wid] = pack
        folder = os.path.join(pack_root, pack)
        if os.path.isdir(folder):
            pictures[pack] = len([f for f in os.listdir(folder) if f.endswith('.png')])

    def resolve(ids):
        out = []
        for i in ids:
            if ':' in i:
                out.append('weapon:' + i.split(':', 1)[1])
            elif i in done:
                out.append('weapon:' + i)
        return out

    claims, pending = [], []
    for section, names in SECTIONS:
        for name, ids in names:
            cov = resolve(ids)
            mine = [i for i in ids if ':' not in i]
            if not cov or any(i not in done for i in mine):
                if mine and any(i not in done for i in mine):
                    pending.append(name)
                if not cov:
                    continue
            c = {'name': name, 'cat': 'Weapons', 'sub': f'Melee: {section}', 'kind': 'combat', 'covers': cov}
            if name in CLAIM_NOTES:
                c['notes'] = CLAIM_NOTES[name]
            claims.append(c)
    # the same names already in the catalog under other sections, and the close ones listed in CATALOG_EXTRA
    cat = json.load(open(os.path.join(ROOT, 'docs', 'catalog', 'catalog.json'), encoding='utf-8'))
    by_name = {}
    for c in claims:
        by_name.setdefault(c['name'], c['covers'])
    seen = set()
    for e in cat['entries']:
        if e.get('cat') != 'Weapons' or e.get('sub', '').startswith('Melee: '):
            continue
        key = (e.get('sub', ''), e['name'])
        cov = by_name.get(e['name']) if key not in CATALOG_EXTRA else resolve(CATALOG_EXTRA[key])
        if cov and key not in seen:
            seen.add(key)
            claims.append({'name': e['name'], 'cat': 'Weapons', 'sub': e.get('sub', ''), 'kind': e.get('kind', 'combat'), 'covers': cov,
                           'notes': 'The melee pack (tools/art/melee.py) and arms.py cover this entry; see the "Melee: ..." claims.'})
    # The catalog tool matches claims by name (the sub only picks between entries of the same name), so: leave out
    # claims that only repeat another maker's claim of the same name (the arms.py weapons are claimed in arms.json),
    # and fold several claims of a name the catalog has once into one claim of that entry.
    claims_dir = os.path.join(ROOT, 'docs', 'catalog', 'claims')
    others = {}
    for fn in os.listdir(claims_dir):
        if fn.endswith('.json') and fn != 'melee.json':
            try:
                items = json.load(open(os.path.join(claims_dir, fn), encoding='utf-8'))
            except ValueError:
                continue
            for it in items if isinstance(items, list) else items.get('claims', []):
                if isinstance(it, dict) and it.get('cat', 'Weapons') == 'Weapons':
                    others.setdefault(it.get('name'), set()).update(it.get('covers') or [])
    entry_subs = {}
    for e in cat['entries']:
        if e.get('cat') == 'Weapons':
            entry_subs.setdefault(e['name'], []).append(e.get('sub', ''))
    kept, folded, repeated = [], {}, []
    for c in claims:
        if set(c['covers']) <= others.get(c['name'], set()):
            repeated.append(c['name'])
            continue
        if len(entry_subs.get(c['name'], [])) == 1:
            if c['name'] in folded:
                f = folded[c['name']]
                f['covers'] = f['covers'] + [x for x in c['covers'] if x not in f['covers']]
                continue
            c = dict(c)
            folded[c['name']] = c
        kept.append(c)
    claims = kept
    if repeated:
        print('claims left to their other makers:', sorted(set(repeated)))
    with open(os.path.join(claims_dir, 'melee.json'), 'w', encoding='utf-8') as fh:
        fh.write('[\n' + ',\n'.join('  ' + json.dumps(c, ensure_ascii=False) for c in claims) + '\n]\n')
    # licences
    lines = ['# Melee weapons (tools/art/melee.py)', '',
             'Made for Simple FPS Maker by its own script, tools/art/melee.py: every weapon is modelled in code from simple shapes '
             '(boxes, cylinders, spheres, extruded outlines and turned profiles), held by the realistic hands of tools/art/models.py, '
             'and rendered with Blender (Cycles). No downloaded models, textures, asset libraries, reference images or AI generation. '
             'The fantasy and science-fiction designs are this project\'s own. MIT.', '']
    for pack, title in PACKS.items():
        if pictures.get(pack):
            n = len([w for w, p in done.items() if p == pack])
            lines.append(f'- {title}: `src/assets/builtin/weapons/packs/{pack}/` ({pictures[pack]} pictures, {n} weapons), modelled from Blender '
                         f'primitives and rendered with Cycles; made for Simple FPS Maker by its own scripts (tools/art/melee.py). MIT.')
    with open(os.path.join(ROOT, 'docs', 'licenses', 'melee.md'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(lines) + '\n')
    profiles_doc()
    print(f'claims: {len(claims)} written; {len(done)} weapons finished; still to make: {len(pending)}', pending[:40])
    return claims, pending


def profiles_doc():
    """docs/catalog/claims/melee-profiles.md: the frames and timing of each profile, for the weapons engine."""
    L = ['# Melee animation profiles', '',
         'Written by tools/art/melee.py (`python tools/art/melee.py docs`) from its own tables, for whoever makes the game play the melee packs '
         '(src/assets/builtin/weapons/packs/melee-*.json). src/assets/weaponPacks.ts loads them; src/runtime/weapons.ts plays `anim` and `anims.heavy` '
         'with `hits` (block, inspect and the chainsaw\'s start, idle, rev and stop are here for when the game plays them).', '',
         '## The pack files', '',
         'Each `melee-<group>.json` is `{"pack": id, "weapons": {id: entry}}`. An entry has:', '',
         '- `name`, `group` (the subcategory title), `packs` and `tags` (for search and the map maker\'s pack filters).',
         '- `base`: `knife` or `axe`, the game\'s built-in weapon whose code it can borrow until profiles are played.',
         '- `profile`: one of the profiles below.',
         '- `stats`: `damage` (light hit), `heavyDamage`, `speed` (light attacks per second), `reach` (map units), and the same numbers as '
         '`shotsPerSecond` / `range` with `magazine: 0`, `reload: 0` for code that reads weapons.json-style fields. Chainsaw-profile weapons have '
         '`dps` (damage per second while cutting) and `reach`, plus `damage` = dps/10 at `speed`/`shotsPerSecond` 10 (ten ticks a second).',
         '- `frames`: `{frame: {file, x, y, w, h, muzzle}}` - each frame a palette PNG in the pack folder, cropped, placed at x, y on a 640 x 400 '
         'view (the same canvas as weapons.json\'s frames). `muzzle` is the tip or striking point on that canvas (for hit sparks, trails and '
         'blood). Dual weapons also have `muzzleL` (the left weapon\'s tip). The player\'s hands keep alpha codes 250-254 (as all view sprites).',
         '- `anims`: `{name: [[frame, seconds], ...]}`, already scaled to the weapon\'s speed. `anim` repeats `anims.light` (chainsaws: `anims.cut`) for code that only plays one.',
         '- `hits`: which frame of each attack lands the blow (`{"light": "light2", "heavy": "heavy3"}`; chainsaw: `{"light": "cut0", "cut": "cut0"}`, '
         'ten times a second while cutting): deal damage when that frame starts. Dual weapons strike twice in one light attack: `hits.light` is the right '
         'hand\'s blow `light2` and the left hand\'s `light4` as a list, `["light2", "light4"]`, each dealing `damage`.',
         '- `pickup` (the floor sprite, `<id>.png` in the pack folder) and `sound`: `{"preset", "pitch"}` (presets of src/runtime/sound.ts; chainsaw '
         'profiles add `start` and `cut`).', '',
         '## Frames of every profile but the chainsaw\'s', '',
         '- `idle`: held ready. Sway, walk and run bob are the engine\'s (move the idle frame), as for guns.',
         '- Light attack: `light1` wind-up, `light2` the strike (the hit), `light3` follow-through, then `recover`.',
         '- Heavy attack (hold the attack button, or the second attack button): `heavy1` the long wind-up, `heavy2` its peak (hold here while charging, '
         'if charging is wanted), `heavy3` the strike (the hit), `heavy4` follow-through, then `recover`.',
         '- `block` (not for the fist profile): hold while the block button is down; a sensible rule is to take 60-80% less damage from the front.',
         '- `inspect1`, `inspect2`: turning the weapon to look at it (the inspect key); play `inspect1` 0.6 s, `inspect2` 0.6 s, back to idle.',
         '- Switching: lower the idle frame off the bottom of the screen and raise the new one, as for guns.', '',
         '## The profiles', '']
    desc = {
        'knife': 'Quick stabs and slashes close in; short reach. Light: a stab straight forward. Heavy: drawn back high on the right, then a big slash across and down to the left.',
        'sword': 'One-handed swords: light is a diagonal cut right to left, heavy a high overhead cut down. Block: the blade held across.',
        'energy': 'As sword, with the blade\'s glow brighter in the strike frames (it is drawn into the frames; nothing extra to do).',
        'heavy': 'Two-handed weapons (the left hand on the haft or grip): slow, wide. Light: a sideways sweep; heavy: lifted over the shoulder and '
                 'brought straight down. Block: the haft held across.',
        'blunt': 'One-handed clubs, axes and bats: light is a chop down from the right; heavy is raised high and smashed down.',
        'polearm': 'Spears and polearms, two hands: light is a thrust straight forward (the longest reach); heavy is a sweeping cut right to left.',
        'fist': 'Worn on the fist (knuckles, gauntlets): light is a quick jab, heavy a big hook from the right. No block frame.',
        'dual': 'One weapon in each hand: light attacks alternate, `light1`-`light2` the right hand, `light3`-`light4` the left (so each press is '
                'one hand; the `light` animation plays both, or play the halves in turn). Heavy: both weapons together. Block: both crossed.',
    }
    for prof in ('knife', 'sword', 'energy', 'heavy', 'blunt', 'polearm', 'fist', 'dual'):
        L.append(f'### {prof}')
        L.append('')
        L.append(desc[prof])
        L.append('')
        L.append(f'Frames: {", ".join(PROFILE_FRAMES[prof])}. Base speed {BASE_SPEED[prof]} light attacks a second; a weapon of speed s plays '
                 f'every time below multiplied by {BASE_SPEED[prof]}/s.')
        L.append('')
        for name, seq in TIMING[prof].items():
            L.append(f'- {name}: ' + ', '.join(f'{f} {t:.2f} s' for f, t in seq) + f' (total {sum(t for _, t in seq):.2f} s)')
        L.append('')
    L += ['### chainsaw', '',
          'Chainsaws and other powered saws and cutters (the plasma cutter too). Frames: ' + ', '.join(PROFILE_FRAMES['chainsaw']) + '.', '',
          '- Starting, when the weapon is drawn or first fired: `start1`, `start2`, `start3`. Pull-cord weapons (`"start": "pull"`): the left hand '
          'on the cord handle (start1), the cord pulled out (start2), the motor catching with a puff of smoke (start3): 0.22, 0.16, 0.30 s. Switch weapons '
          '(`"start": "switch"`): the same frames with the thumb on the switch: 0.12, 0.10, 0.16 s.',
          '- Running, the attack button up: loop `idle0`, `idle1` (0.06 s each): the motor shakes the saw a little.',
          '- `rev`: the attack button just pressed (0.2 s), or play it for a moment when the player revs without touching anything.',
          '- Cutting, the attack button held: loop `cut0`, `cut1` (0.05 s each): the saw pushed forward, the chain blurred, sparks. Deal `dps` '
          'damage per second to whatever is within `reach` in front (or `damage` every 0.1 s).',
          '- `stop`: the motor off (0.3 s) when the weapon is put away or after a long while unused. The entry\'s `idle` frame is the same picture '
          '(the saw held with its motor off, for code that wants an idle).',
          '- Sounds: `sound.preset` (a WEAPON_SOUNDS id: chainsaw or electric-saw) for the weapon; `sound.start` (chainsaw-start, or switch-toggle '
          'for switch weapons), then the chainsaw-idle/run loop, chainsaw-rev, `sound.cut` (chainsaw-cut, or electric-saw-loop) while cutting, '
          'chainsaw-stop. Every `sound.preset` in these packs is a WEAPON_SOUNDS id.', '',
          '## Hit reactions and impact effects', '',
          'Not drawn per weapon: on a hit, use the game\'s blood or spark puffs at `muzzle` (the blade\'s tip), the sound preset\'s hit variant '
          '(blade-hit-flesh, blunt-hit-flesh, ...), and a short camera kick; heavy hits a bigger kick.', '']
    with open(os.path.join(ROOT, 'docs', 'catalog', 'claims', 'melee-profiles.md'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(L) + '\n')


def grid_main(args):
    """Many weapons on a few sheets, a few frames each, three weapons to a row (raw renders, the
    hands magenta): python tools/art/melee.py grid frames [ids|packs|profiles] (frames: a,b or
    a/b to take the first that exists, e.g. idle/start1,heavy3/cut0)."""
    import numpy as np
    from PIL import Image, ImageDraw
    renders = os.path.join(ROOT, 'tools', 'art', 'out', 'melee')
    frames = [f.split('/') for f in args[0].split(',')]
    ids = wanted_ids(args[1].split(',') if len(args) > 1 else [])
    cw, ch = 208, 130
    cells = []
    for wid in ids:
        row = []
        for alts in frames:
            p = next((os.path.join(renders, f'view_{wid}_{f}.png') for f in alts if os.path.exists(os.path.join(renders, f'view_{wid}_{f}.png'))), None)
            if p is None:
                continue
            im = Image.open(p).convert('RGBA')
            idm = np.asarray(Image.open(p[:-4] + '_id.png').convert('RGBA').resize(im.size, Image.Resampling.NEAREST)).astype(int)
            arr = np.asarray(im).copy()
            body = (idm[..., 3] > 128) & ~((idm[..., 0] < 60) & (idm[..., 1] > 200) & (idm[..., 2] > 200))
            arr[body & (arr[..., 3] > 100)] = (255, 0, 255, 255)
            cell = Image.new('RGBA', im.size, (58, 66, 76, 255))
            cell.alpha_composite(Image.fromarray(arr))
            row.append(cell.resize((cw, ch), Image.Resampling.BOX))
        if row:
            cells.append((wid, row))
    per_row, rows_per = int(os.environ.get('SFM_GRID_ROW', 3)), 8
    n = len(frames)
    W_ = per_row * (n * (cw + 2) + 8) + 4
    for sh in range(0, len(cells), per_row * rows_per):
        chunk = cells[sh:sh + per_row * rows_per]
        nrows = (len(chunk) + per_row - 1) // per_row
        sheet = Image.new('RGB', (W_, nrows * (ch + 14) + 4), (30, 32, 36))
        dr = ImageDraw.Draw(sheet)
        for i, (wid, row) in enumerate(chunk):
            x0 = 4 + (i % per_row) * (n * (cw + 2) + 8)
            y0 = 4 + (i // per_row) * (ch + 14)
            dr.text((x0 + 2, y0), wid, fill=(230, 230, 230))
            for j, c in enumerate(row):
                sheet.paste(c.convert('RGB'), (x0 + j * (cw + 2), y0 + 12))
        out = os.path.join(renders, f'grid-{sh // (per_row * rows_per)}.png')
        sheet.save(out)
        print('grid', out)


def todo_main(args):
    """The weapons (of the given ids|packs|profiles) still lacking full-size renders: python
    tools/art/melee.py todo [only] prints them comma-separated, ready for the Blender run."""
    import struct
    renders = os.path.join(ROOT, 'tools', 'art', 'out', 'melee')

    def full(p):
        if not os.path.exists(p):
            return False
        with open(p, 'rb') as fh:
            h = fh.read(24)
        return struct.unpack('>II', h[16:24]) == (1280, 800)
    todo = [w for w in wanted_ids(args[0].split(',') if args else [])
            if not all(full(os.path.join(renders, f'view_{w}_{f}.png')) for f in frames_of(w))
            or not os.path.exists(os.path.join(renders, f'pickup_{w}.png'))]
    print(','.join(todo))


if not IN_BLENDER and __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'finish':
        finish_main(sys.argv[2:])
    elif len(sys.argv) > 1 and sys.argv[1] == 'preview':
        preview_main(sys.argv[2:])
    elif len(sys.argv) > 1 and sys.argv[1] == 'grid':
        grid_main(sys.argv[2:])
    elif len(sys.argv) > 1 and sys.argv[1] == 'docs':
        docs_main(sys.argv[2:])
    elif len(sys.argv) > 1 and sys.argv[1] == 'todo':
        todo_main(sys.argv[2:])
    else:
        print(__doc__)
