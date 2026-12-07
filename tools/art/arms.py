"""
Original melee, fantasy, magic, energy and experimental weapons for Simple FPS Maker: knives,
swords, axes, hammers, clubs, polearms, improvised and powered tools, energy blades, staffs,
wands, odd launchers and the science-fiction guns. Everything is built from simple shapes in
code (boxes, cylinders, spheres, extruded outlines) and rendered with Blender, held by the
realistic hands of tools/art/models.py; no downloaded models, asset libraries, reference
images or AI tools. Every design here is this project's own.

Two steps:

  node tools/art/blender-queue.mjs tools/art/arms.py -- <renderDir> [only]
      renders first-person frames (with their body-part maps) and pickups into <renderDir>
      (tools/art/out/arms), and arms.json there with each frame's muzzle point.
  python tools/art/arms.py finish [renderDir] [only]
      turns the renders into the game's pictures: src/assets/builtin/weapons/packs/<pack>/
      (palette PNGs; the player's hands keep their alpha codes 250-254, as in sprites.py),
      the pack files src/assets/builtin/weapons/packs/<pack>.json, and review sheets in
      tools/art/out/arms/review-*.png (the hands painted magenta through their codes).

[only] is a comma-separated list of weapon ids, pack names (arms-melee...), or id:frame.
SFM_SAMPLES sets the render samples (12 while iterating), SFM_GPU=1 renders on the card.
See docs/licenses/arms.md.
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

# --------------------------------------------------------------------- the weapons
# Plain data (both steps use it). style: how it moves (see STYLES); base: the existing weapon
# whose mechanics it uses; pack: which pack file it goes in; w: the pickup's width in map
# units; two: the left hand also holds it.

PACKS_OF = {
    'arms-melee': 'Melee weapons',
    'arms-magic': 'Magic and fantasy weapons',
    'arms-energy': 'Odd, energy and experimental weapons',
    'arms-scifi': 'Science-fiction guns',
    'arms-thrown': 'Thrown weapons',
}

# Frames each style makes, and how the firing frames play (picture, seconds). Melee: fire1 is
# the raise (the wind-up for heavy weapons), then the blow, then a recovery back towards idle.
# In the pack the melee frames take the shared melee format's names (docs/catalog/claims/
# melee-profiles.md): slash, stab and thrust weapons have one light attack, heavy weapons one heavy
# attack (also played as their light attack); no block or inspect frames.
LIGHT_NAMES = {'fire1': 'light1', 'fire2': 'light2', 'fire3': 'light3', 'fire4': 'recover'}
HEAVY_NAMES = {'fire1': 'heavy1', 'fire2': 'heavy2', 'fire3': 'heavy3', 'fire4': 'heavy4', 'fire5': 'recover'}
MELEE_FORMAT = {  # style: (frame names, the frame that lands the blow, attacks)
    'slash': (LIGHT_NAMES, 'light2', ('light',)),
    'stab': (LIGHT_NAMES, 'light2', ('light',)),
    'thrust': (LIGHT_NAMES, 'light3', ('light',)),
    'heavy': (HEAVY_NAMES, 'heavy3', ('light', 'heavy')),
}


def pack_frame(wid, frame):
    """The frame's name in the pack (melee frames are renamed to the shared melee names)."""
    fmt = MELEE_FORMAT.get(ARMS[wid]['style'])
    return fmt[0].get(frame, frame) if fmt else frame


def melee_profile(wid):
    spec = ARMS[wid]
    style = spec['style']
    if style == 'stab':
        return 'knife'
    if style == 'thrust':
        return 'polearm'
    if style == 'heavy':
        return 'heavy'
    return 'sword' if spec['group'] == 'Swords' or wid == 'machete' else 'blunt'


STYLES = {
    # bows (drawn by tools/art/bows.py into out/arms/bows, finished here); they play as their base does
    'bow': dict(frames=['idle', 'draw1', 'draw2', 'fire1', 'aim', 'aimfire']),
    'slash': dict(frames=['idle', 'fire1', 'fire2', 'fire3', 'fire4'],
                  anim=[['fire1', 0.09], ['fire2', 0.06], ['fire3', 0.1], ['fire4', 0.12]]),
    'stab': dict(frames=['idle', 'fire1', 'fire2', 'fire3', 'fire4'],
                 anim=[['fire1', 0.07], ['fire2', 0.06], ['fire3', 0.08], ['fire4', 0.1]]),
    'heavy': dict(frames=['idle', 'fire1', 'fire2', 'fire3', 'fire4', 'fire5'],
                  anim=[['fire1', 0.22], ['fire2', 0.07], ['fire3', 0.08], ['fire4', 0.14], ['fire5', 0.2]]),
    'thrust': dict(frames=['idle', 'fire1', 'fire2', 'fire3', 'fire4'],
                   anim=[['fire1', 0.14], ['fire2', 0.06], ['fire3', 0.1], ['fire4', 0.16]]),
    # Staffs and wands that shoot: a flare of light as they cast, then a recharge (reload1, 2) and
    # the sight picture (aim, aimfire: raised and centred, the head just under the aim point).
    'cast': dict(frames=['idle', 'fire1', 'fire2', 'aim', 'aimfire', 'reload1', 'reload2'], anim=[['fire1', 0.08], ['fire2', 0.14]]),
    'wand': dict(frames=['idle', 'fire1', 'fire2', 'aim', 'aimfire', 'reload1', 'reload2'], anim=[['fire1', 0.07], ['fire2', 0.1]]),
    # Thrown: drawn back like a bow (draw1, draw2), let go (fire1), and aimed (aim, aimfire).
    'throw': dict(frames=['idle', 'draw1', 'draw2', 'fire1', 'aim', 'aimfire'], anim=[['fire1', 0.2]]),
    'flick': dict(frames=['idle', 'draw1', 'fire1', 'aim', 'aimfire'], anim=[['fire1', 0.14]]),
    'blow': dict(frames=['idle', 'fire1', 'fire2', 'aim', 'aimfire', 'reload1', 'reload2'], anim=[['fire1', 0.08], ['fire2', 0.16]]),
}
# Guns are built over an existing gun's layout (its `rig`, see the Blender part): the number of
# firing and reload frames that layout has. Their firing frames play as their base weapon's do.
RIG_FRAMES = {'pistol': (2, 3), 'magnum': (2, 3), 'shotgun': (3, 3), 'smg': (2, 3), 'rifle': (2, 3), 'sniper': (3, 2),
              'plasma': (2, 2), 'grenade': (2, 3), 'rocket': (2, 3), 'minigun': (2, 2)}

ARMS = {}
MELEE_PACKS = {'knife': 'Knives and daggers'}


def W(wid, name, base, style, group, w, packs, tags, stats, sound, pack='arms-melee', **kw):
    """One weapon. stats: (damage, shots per second, magazine, reload seconds, range)."""
    d, sps, mag, rel, rng = stats
    ARMS[wid] = dict(name=name, base=base, style=style, group=group, w=w, packs=packs, tags=tags, pack=pack,
                     stats=dict(damage=d, shotsPerSecond=sps, magazine=mag, reload=rel, range=rng), sound=sound, **kw)


K, A = 'knife', 'axe'
# ---- knives and daggers
W('hunting_knife', 'Hunting knife', K, 'stab', 'Knives and daggers', 0.24, ['survival', 'urban'], ['knife', 'clip point', 'wood', 'brass'],
  (27, 2.5, 0, 0, 1.25), ('knife', 0.95))
W('tactical_knife', 'Tactical knife', K, 'stab', 'Knives and daggers', 0.24, ['military', 'urban'], ['knife', 'tanto', 'black', 'serrated'],
  (26, 2.7, 0, 0, 1.2), ('knife', 1.05))
W('dagger', 'Dagger', K, 'stab', 'Knives and daggers', 0.24, ['fantasy', 'ancient', 'horror'], ['knife', 'blade', 'double-edged', 'medieval'],
  (28, 2.6, 0, 0, 1.2), ('sword', 1.25))
W('machete', 'Machete', A, 'slash', 'Knives and daggers', 0.4, ['survival', 'horror', 'urban'], ['blade', 'jungle', 'chopper', 'black'],
  (38, 1.7, 0, 0, 1.35), ('sword', 0.8))
# ---- swords
W('short_sword', 'Short sword', A, 'slash', 'Swords', 0.4, ['ancient', 'fantasy'], ['sword', 'leaf blade', 'bronze', 'one-handed'],
  (38, 1.7, 0, 0, 1.4), ('sword', 1.1))
W('arming_sword', 'Sword', A, 'slash', 'Swords', 0.5, ['fantasy', 'ancient'], ['sword', 'knight', 'cross guard', 'one-handed'],
  (44, 1.5, 0, 0, 1.55), ('sword', 1.0))
W('broadsword', 'Broadsword', A, 'slash', 'Swords', 0.5, ['fantasy', 'ancient'], ['sword', 'basket hilt', 'wide', 'one-handed'],
  (48, 1.35, 0, 0, 1.55), ('sword', 0.9))
W('sabre', 'Sabre', A, 'slash', 'Swords', 0.5, ['fantasy', 'ancient'], ['sword', 'curved', 'knuckle bow', 'cavalry', 'one-handed'],
  (42, 1.65, 0, 0, 1.5), ('sword', 1.05))
W('longsword', 'Longsword', A, 'heavy', 'Swords', 0.5, ['fantasy', 'ancient'], ['sword', 'blade', 'two-handed', 'medieval'],
  (62, 1.1, 0, 0, 1.8), ('heavy-blunt', 1.25), two=-0.115)
W('greatsword', 'Greatsword', A, 'heavy', 'Swords', 0.5, ['fantasy', 'ancient'], ['sword', 'huge', 'two-handed', 'ricasso'],
  (82, 0.8, 0, 0, 2.0), ('heavy-blunt', 1.0), two=-0.13)
W('curved_longblade', 'Curved longblade', A, 'heavy', 'Swords', 0.5, ['fantasy', 'ancient'], ['sword', 'curved', 'single edge', 'two-handed'],
  (66, 1.05, 0, 0, 1.8), ('sword', 0.85), two=-0.11)
# ---- axes
W('hatchet', 'Hatchet', A, 'slash', 'Axes', 0.3, ['survival', 'urban', 'horror'], ['axe', 'small', 'wood', 'tool'],
  (34, 1.8, 0, 0, 1.3), ('blunt', 1.2))
W('battle_axe', 'Battle axe', A, 'heavy', 'Axes', 0.5, ['fantasy', 'ancient'], ['axe', 'bearded', 'two-handed', 'war'],
  (78, 0.85, 0, 0, 1.8), ('heavy-blunt', 0.95), two=-0.13)
W('double_axe', 'Double-headed axe', A, 'heavy', 'Axes', 0.5, ['fantasy', 'ancient'], ['axe', 'double', 'two-handed', 'war'],
  (84, 0.8, 0, 0, 1.8), ('heavy-blunt', 0.9), two=-0.13)
# ---- blunt
W('claw_hammer', 'Hammer', A, 'slash', 'Hammers and clubs', 0.3, ['urban', 'horror', 'survival'], ['hammer', 'claw', 'tool', 'one-handed'],
  (32, 1.7, 0, 0, 1.25), ('blunt', 1.25))
W('sledgehammer', 'Sledgehammer', A, 'heavy', 'Hammers and clubs', 0.5, ['urban', 'horror', 'survival'], ['hammer', 'heavy', 'tool', 'two-handed'],
  (88, 0.72, 0, 0, 1.7), ('heavy-blunt', 0.8), two=-0.14)
W('warhammer', 'Warhammer', A, 'heavy', 'Hammers and clubs', 0.5, ['fantasy', 'ancient'], ['hammer', 'spike', 'war', 'two-handed'],
  (76, 0.85, 0, 0, 1.75), ('heavy-blunt', 0.9), two=-0.13)
W('club', 'Club', A, 'slash', 'Hammers and clubs', 0.4, ['prehistoric', 'fantasy', 'survival'], ['club', 'wood', 'knotted', 'primitive'],
  (30, 1.7, 0, 0, 1.35), ('blunt', 0.85))
W('mace', 'Mace', A, 'slash', 'Hammers and clubs', 0.4, ['fantasy', 'ancient'], ['mace', 'flanged', 'steel', 'one-handed'],
  (46, 1.3, 0, 0, 1.45), ('blunt', 0.95))
W('morningstar', 'Morningstar', A, 'slash', 'Hammers and clubs', 0.42, ['fantasy', 'ancient', 'horror'], ['mace', 'spiked', 'ball', 'one-handed'],
  (52, 1.15, 0, 0, 1.5), ('blunt', 0.9))
# ---- poles
W('spear', 'Spear', K, 'thrust', 'Spears and polearms', 0.5, ['ancient', 'prehistoric', 'fantasy'], ['spear', 'pole', 'thrust', 'two-handed'],
  (48, 1.2, 0, 0, 2.2), ('spear', 1.0), two=0.3)
W('trident', 'Trident', K, 'thrust', 'Spears and polearms', 0.5, ['ancient', 'fantasy'], ['trident', 'pole', 'three prongs', 'two-handed'],
  (52, 1.1, 0, 0, 2.1), ('spear', 0.9), two=0.3)
W('halberd', 'Halberd', A, 'heavy', 'Spears and polearms', 0.5, ['fantasy', 'ancient'], ['polearm', 'halberd', 'axe', 'spike', 'two-handed'],
  (74, 0.8, 0, 0, 2.2), ('heavy-blunt', 1.05), two=-0.3)
W('quarterstaff', 'Fighting staff', A, 'heavy', 'Spears and polearms', 0.5, ['fantasy', 'ancient', 'prehistoric'], ['staff', 'wood', 'pole', 'two-handed'],
  (30, 1.8, 0, 0, 1.9), ('spear', 0.8), two=-0.32)
W('scythe', 'War scythe', A, 'heavy', 'Spears and polearms', 0.5, ['horror', 'fantasy'], ['scythe', 'curved blade', 'reaper', 'two-handed'],
  (70, 0.9, 0, 0, 2.0), ('heavy-blunt', 1.15), two=-0.32)
# ---- improvised
W('metal_pipe', 'Metal pipe', A, 'slash', 'Improvised', 0.42, ['urban', 'horror', 'survival'], ['pipe', 'steel', 'improvised', 'tape'],
  (28, 1.7, 0, 0, 1.4), ('blunt', 1.1))
W('baseball_bat', 'Baseball bat', A, 'heavy', 'Improvised', 0.5, ['urban', 'horror', 'survival'], ['bat', 'wood', 'sport', 'two-handed'],
  (36, 1.4, 0, 0, 1.6), ('blunt', 0.95), two=-0.075)
W('nail_bat', 'Nail bat', A, 'heavy', 'Improvised', 0.5, ['horror', 'survival', 'urban'], ['bat', 'nails', 'improvised', 'two-handed'],
  (44, 1.3, 0, 0, 1.6), ('blunt', 0.9), two=-0.075)
W('wrench', 'Pipe wrench', A, 'slash', 'Improvised', 0.36, ['urban', 'horror', 'survival'], ['wrench', 'tool', 'steel', 'improvised'],
  (32, 1.6, 0, 0, 1.3), ('blunt', 1.15))
W('crowbar', 'Crowbar', A, 'slash', 'Improvised', 0.46, ['urban', 'horror', 'survival', 'scifi'], ['crowbar', 'tool', 'steel', 'improvised'],
  (32, 1.7, 0, 0, 1.4), ('blunt', 1.1))
W('shovel', 'Shovel', A, 'heavy', 'Improvised', 0.5, ['survival', 'military', 'horror'], ['shovel', 'spade', 'tool', 'two-handed'],
  (42, 1.2, 0, 0, 1.6), ('heavy-blunt', 1.1), two=-0.3)
W('chair_leg', 'Chair leg', A, 'slash', 'Improvised', 0.38, ['urban', 'horror', 'survival'], ['wood', 'broken', 'improvised', 'nails'],
  (22, 2.0, 0, 0, 1.3), ('blunt', 1.2))

# ---- magic: staffs and wands (held in the right hand like a melee weapon, built the same way)
MG, ST, WA = 'arms-magic', 'Magic staffs', 'Wands and scepters'
W('magic_staff', 'Magic staff', 'plasma', 'cast', ST, 0.5, ['fantasy'], ['staff', 'magic', 'crystal', 'wood', 'bolt'],
  (24, 2.5, 30, 1.6, 50), ('spell-arcane', 0.9), pack=MG)
W('fire_staff', 'Fire staff', 'rocket', 'cast', ST, 0.5, ['fantasy', 'horror'], ['staff', 'magic', 'fire', 'fireball', 'iron'],
  (70, 0.9, 8, 1.8, 55), ('spell-fire', 1.0), pack=MG)
W('ice_staff', 'Ice staff', 'plasma', 'cast', ST, 0.5, ['fantasy'], ['staff', 'magic', 'ice', 'frost', 'crystal'],
  (18, 3.5, 30, 1.6, 45), ('spell-ice', 1.0), pack=MG)
W('lightning_staff', 'Lightning staff', 'rifle', 'cast', ST, 0.5, ['fantasy', 'scifi'], ['staff', 'magic', 'lightning', 'storm', 'copper'],
  (14, 7, 40, 1.8, 40), ('spell-lightning', 1.0), pack=MG)
W('soul_staff', 'Soul staff', 'plasma', 'cast', ST, 0.5, ['fantasy', 'horror'], ['staff', 'magic', 'soul', 'bone', 'lantern', 'spirit'],
  (28, 2, 24, 1.8, 50), ('spell-dark', 1.1), pack=MG)
W('elemental_staff', 'Elemental staff', 'shotgun', 'cast', ST, 0.5, ['fantasy'], ['staff', 'magic', 'elements', 'gold', 'spray'],
  (8, 1.3, 10, 1.8, 26), ('spell-arcane', 0.75), pack=MG)
W('arcane_wand', 'Arcane wand', 'plasma', 'wand', WA, 0.3, ['fantasy'], ['wand', 'magic', 'arcane', 'crystal', 'quick'],
  (12, 5, 40, 1.2, 45), ('spell-arcane', 1.3), pack=MG)
W('blood_scepter', 'Blood scepter', 'magnum', 'wand', WA, 0.36, ['fantasy', 'horror'], ['scepter', 'magic', 'blood', 'thorns', 'heart'],
  (40, 1.6, 6, 1.9, 50), ('spell-dark', 0.9), pack=MG)
# ---- fantasy guns (built over the existing guns' layouts)
FG = 'Fantasy guns'
W('rune_launcher', 'Rune launcher', 'grenade', 'gun', FG, 0.44, ['fantasy', 'ancient'], ['launcher', 'magic', 'runes', 'stone', 'bronze'],
  (75, 1.2, 6, 2.2, 40), ('spell-arcane', 0.6), pack=MG, rig='grenade')
W('crystal_cannon', 'Crystal cannon', 'rocket', 'gun', FG, 0.5, ['fantasy'], ['cannon', 'magic', 'crystal', 'shoulder', 'stone'],
  (100, 0.9, 1, 1.4, 60), ('spell-ice', 0.7), pack=MG, rig='rocket')
W('relic_weapon', 'Sun relic', 'plasma', 'gun', FG, 0.3, ['ancient', 'fantasy'], ['relic', 'ancient', 'gold', 'jade', 'sun', 'pistol'],
  (22, 2.5, 12, 1.4, 45), ('spell-arcane', 1.1), pack=MG, rig='pistol')
W('cursed_revolver', 'Cursed revolver', 'magnum', 'gun', FG, 0.32, ['horror', 'fantasy'], ['revolver', 'cursed', 'bone', 'thorns', 'soul'],
  (50, 1.5, 6, 1.9, 50), ('spell-dark', 1.25), pack=MG, rig='magnum')
# ---- science-fiction guns, one per firearm family
SC, SP, SG = 'arms-scifi', 'Sci-fi pistols', 'Sci-fi guns'
W('scifi_pistol', 'Sci-fi pistol', 'pistol', 'gun', SP, 0.3, ['scifi'], ['pistol', 'sci-fi', 'white', 'sidearm'],
  (16, 3.5, 15, 1.0, 42), ('pistol', 1.35), pack=SC, rig='pistol')
W('energy_pistol', 'Energy pistol', 'plasma', 'gun', SP, 0.3, ['scifi'], ['pistol', 'energy', 'bolt', 'coil', 'green'],
  (20, 3.0, 18, 1.2, 50), ('pulse', 1.1), pack=SC, rig='pistol')
W('laser_pistol', 'Laser pistol', 'pistol', 'gun', SP, 0.32, ['scifi'], ['pistol', 'laser', 'beam', 'red', 'fins'],
  (13, 4.5, 20, 1.1, 60), ('laser', 1.2), pack=SC, rig='pistol')
W('scifi_shotgun', 'Sci-fi shotgun', 'shotgun', 'gun', SG, 0.46, ['scifi'], ['shotgun', 'sci-fi', 'pump', 'orange'],
  (10, 1.1, 8, 1.8, 24), ('shotgun', 1.2), pack=SC, rig='shotgun')
W('scifi_smg', 'Sci-fi SMG', 'smg', 'gun', SG, 0.45, ['scifi'], ['smg', 'sci-fi', 'rapid', 'blue'],
  (8, 14, 45, 1.4, 30), ('smg', 1.25), pack=SC, rig='smg')
W('scifi_rifle', 'Sci-fi assault rifle', 'rifle', 'gun', SG, 0.46, ['scifi'], ['rifle', 'sci-fi', 'automatic', 'white'],
  (12, 9, 32, 1.6, 45), ('pulse', 0.9), pack=SC, rig='rifle')
W('laser_rifle', 'Laser rifle', 'rifle', 'gun', SG, 0.46, ['scifi'], ['rifle', 'laser', 'beam', 'red', 'fins'],
  (10, 8, 40, 1.8, 70), ('laser', 0.9), pack=SC, rig='rifle')
W('scifi_sniper', 'Sci-fi precision rifle', 'sniper', 'gun', SG, 0.5, ['scifi'], ['sniper', 'rail', 'sci-fi', 'scope', 'violet'],
  (120, 0.75, 5, 2.4, 140), ('railgun', 1.1), pack=SC, rig='sniper')
W('scifi_launcher', 'Sci-fi rocket launcher', 'rocket', 'gun', SG, 0.5, ['scifi'], ['launcher', 'rocket', 'sci-fi', 'explosive', 'orange'],
  (95, 1.0, 1, 1.3, 65), ('missile', 1.0), pack=SC, rig='rocket')
W('energy_cannon', 'Energy cannon', 'plasma', 'gun', SG, 0.5, ['scifi'], ['cannon', 'energy', 'heavy', 'rings', 'cyan'],
  (22, 10, 80, 2.6, 50), ('particle', 0.9), pack=SC, rig='minigun', reloads='energy_cannon')
W('alien_rifle', 'Alien rifle', 'plasma', 'gun', SG, 0.46, ['scifi', 'horror'], ['alien', 'rifle', 'organic', 'chitin', 'acid'],
  (15, 8, 40, 2.0, 55), ('bio', 1.0), pack=SC, rig='plasma')
# ---- odd, energy and experimental weapons
EN, OD = 'arms-energy', 'Odd and experimental'
W('experimental_rifle', 'Coil rifle', 'sniper', 'gun', OD, 0.5, ['scifi', 'military'], ['experimental', 'coil', 'magnetic', 'rifle', 'copper'],
  (100, 0.9, 6, 2.4, 120), ('railgun', 0.9), pack=EN, rig='sniper')
W('freeze_gun', 'Freeze gun', 'plasma', 'gun', OD, 0.46, ['scifi'], ['freeze', 'ice', 'cold', 'sprayer'],
  (9, 9, 60, 2.0, 25), ('freeze', 1.0), pack=EN, rig='plasma')
W('shock_gun', 'Shock gun', 'plasma', 'gun', OD, 0.45, ['scifi'], ['shock', 'electric', 'coil', 'arc', 'violet'],
  (14, 6, 30, 1.6, 22), ('tesla', 1.0), pack=EN, rig='smg')
W('poison_launcher', 'Poison launcher', 'grenade', 'gun', OD, 0.44, ['scifi', 'horror'], ['launcher', 'poison', 'gas', 'toxic', 'canisters'],
  (70, 1.2, 6, 2.2, 40), ('bio', 0.8), pack=EN, rig='grenade')
W('implosion_projector', 'Implosion projector', 'plasma', 'gun', OD, 0.46, ['scifi'], ['gravity', 'experimental', 'rings', 'singularity', 'blue'],
  (34, 1.4, 20, 2.2, 40), ('particle', 0.7), pack=EN, rig='plasma')
W('tether_gun', 'Tether gun', 'crossbow', 'gun', OD, 0.45, ['scifi', 'urban'], ['tether', 'grapple', 'cable', 'line launcher', 'orange'],
  (60, 0.9, 1, 1.4, 30), ('harpoon', 1.2), pack=EN, rig='smg')
W('nail_gun', 'Nail gun', 'smg', 'gun', OD, 0.45, ['urban', 'horror', 'survival'], ['nail gun', 'tool', 'nails', 'improvised', 'yellow'],
  (9, 10, 50, 1.6, 26), ('nailgun', 1.0), pack=EN, rig='smg')

# ---- thrown weapons: Stone Age, Bronze Age, Feudal Japan and later. world: the widths (map units)
# of the pictures of them stuck in the ground or at rest, and of a separate ammunition pickup.
TH, TW = 'arms-thrown', 'Thrown weapons'
W('throwing_rock', 'Throwing rock', 'shortbow', 'throw', TW, 0.26, ['prehistoric', 'survival', 'ancient'], ['rock', 'stone', 'thrown', 'stone age'],
  (16, 1.4, 1, 0, 26), ('throw-rock', 1.0), pack=TH, moves='rock', ammo='rocks', world=dict(rest=0.12))
W('flint_javelin', 'Flint javelin', 'longbow', 'throw', TW, 0.5, ['prehistoric', 'survival'], ['javelin', 'flint', 'stone age', 'thrown', 'sinew'],
  (58, 0.8, 1, 0, 40), ('throw-javelin', 1.0), pack=TH, moves='javelin', ammo='javelins', world=dict(stuck=0.3))
W('bronze_javelin', 'Bronze javelin', 'longbow', 'throw', TW, 0.5, ['ancient'], ['javelin', 'bronze', 'bronze age', 'thrown', 'leaf blade'],
  (66, 0.8, 1, 0, 44), ('throw-javelin', 0.9), pack=TH, moves='javelin', ammo='javelins', world=dict(stuck=0.3))
W('throwing_star', 'Throwing star', 'handxbow', 'flick', TW, 0.2, ['ancient', 'urban'], ['throwing star', 'feudal japan', 'steel', 'thrown', 'spinning'],
  (14, 3, 1, 0, 30), ('throw-star', 1.0), pack=TH, moves='star', ammo='stars', world=dict(stuck=0.12))
W('throwing_darts', 'Throwing darts', 'handxbow', 'flick', TW, 0.24, ['urban', 'survival'], ['darts', 'steel', 'thrown', 'fins'],
  (12, 3, 1, 0, 28), ('throw-flick', 1.1), pack=TH, moves='darts', ammo='darts', world=dict(stuck=0.1), grip_ignore=('_fin', '_knurl', '_point'))
W('blowgun', 'Blowgun', 'handxbow', 'blow', TW, 0.5, ['prehistoric', 'survival', 'ancient'], ['blowgun', 'cane', 'darts', 'silent', 'tube'],
  (10, 1.2, 1, 1.0, 34), ('blowgun', 1.0), pack=TH, moves='blow', ammo='blowdarts', quiet=True, two=0.3, sometimes=['new_dart'],
  world=dict(stuck=0.08, ammo=0.2))

W('wooden_slingshot', 'Wooden slingshot', 'shortbow', 'throw', TW, 0.22, ['survival', 'urban', 'prehistoric'], ['slingshot', 'catapult', 'wood', 'rubber', 'stones'],
  (14, 1.6, 1, 0, 30), ('throw-rock', 1.35), pack=TH, moves='slingshot', ammo='rocks', hold=dict(side='L', back=(1, -0.15, 0)),
  hold2=dict(side='R', parent='pouch', at=(0.0, -0.012, 0.0), up=(0, 0, 1), back=(1, 0, 0)))
W('hunting_slingshot', 'Hunting slingshot', 'shortbow', 'throw', TW, 0.24, ['survival', 'urban'], ['slingshot', 'metal', 'wrist brace', 'hunting', 'stones'],
  (18, 1.7, 1, 0, 34), ('throw-rock', 1.45), pack=TH, moves='slingshot', ammo='rocks', hold=dict(side='L', back=(1, -0.15, 0)),
  hold2=dict(side='R', parent='pouch', at=(0.0, -0.012, 0.0), up=(0, 0, 1), back=(1, 0, 0)))
W('shepherds_sling', "Shepherd's sling", 'shortbow', 'throw', TW, 0.22, ['prehistoric', 'ancient'], ['sling', 'leather', 'cord', 'stones', 'bronze age'],
  (22, 1.1, 1, 0, 36), ('throw-rock', 0.85), pack=TH, moves='sling', ammo='rocks')
W('throwing_harpoon', 'Throwing harpoon', 'longbow', 'throw', TW, 0.5, ['survival', 'prehistoric', 'ancient'], ['harpoon', 'barbed', 'rope', 'fishing', 'thrown'],
  (62, 0.8, 1, 0, 36), ('throw-javelin', 0.8), pack=TH, moves='javelin', ammo='harpoons', underwater=True, world=dict(stuck=0.3))
W('harpoon_gun', 'Harpoon gun', 'crossbow', 'gun', TW, 0.48, ['survival', 'urban'], ['harpoon', 'spear gun', 'air', 'fishing', 'yellow'],
  (85, 0.7, 1, 1.6, 45), ('harpoon', 1.0), pack=TH, rig='rifle', reloads='harpoon', n_reloads=2, ammo='harpoons', underwater=True,
  world=dict(stuck=0.24, ammo=0.45))
# ---- two bows (their frames come from tools/art/bows.py: militarybow, energybow)
BW = 'arms-bows'
W('militarybow', 'Military bow', 'recurve', 'bow', 'Bows', 0.5, ['military', 'survival'], ['bow', 'take-down', 'sight', 'stabiliser', 'olive'],
  (55, 1.25, 1, 0.35, 80), ('recurve', 0.95), pack=BW)
W('energybow', 'Sci-fi energy bow', 'compound', 'bow', 'Bows', 0.5, ['scifi'], ['bow', 'energy', 'glowing', 'white', 'cyan'],
  (58, 1.3, 1, 0.3, 90), ('energy-bow', 1.0), pack=BW)


def wanted_ids(only):
    """The weapon ids a list of words asks for (all when there is none)."""
    if not only:
        return list(ARMS)
    out = []
    for wid, spec in ARMS.items():
        if any(o.split(':')[0] in (wid, spec['pack'], spec['style'], spec['base']) for o in only):
            out.append(wid)
    return out


def frames_of(wid):
    spec = ARMS[wid]
    if spec['style'] != 'gun':
        return STYLES[spec['style']]['frames']
    fires, reloads = RIG_FRAMES[spec['rig']]
    reloads = spec.get('n_reloads', reloads)
    return ['idle'] + [f'fire{i}' for i in range(1, fires + 1)] + ['aim', 'aimfire'] + [f'reload{i}' for i in range(1, reloads + 1)]


# ===================================================================== rendering (Blender)

if IN_BLENDER:
    os.environ['SFM_ART_LIB'] = '1'
    sys.path.insert(0, HERE)
    import bmesh  # noqa: E402
    from mathutils import Euler, Matrix, Vector  # noqa: E402
    import models as M  # noqa: E402  (shapes, lights, camera and hands; renders nothing on import)

    R = math.radians
    OUT, ONLY = M.OUT, M.ONLY
    scene = M.scene
    mat, box, cyl, ball, prism, empty, rod = M.mat, M.box, M.cyl, M.ball, M.prism, M.empty, M.rod

    # ----------------------------------------------------------------- materials
    BLADE = lambda: mat('arm_blade', (0.5, 0.52, 0.55), 0.85, 0.36)
    EDGE = lambda: mat('arm_edge', (0.86, 0.88, 0.9), 1.0, 0.2)
    DARK_STEEL = lambda: mat('arm_dark_steel', (0.12, 0.125, 0.135), 0.85, 0.38)
    STEEL = lambda: mat('arm_steel', (0.55, 0.57, 0.6), 0.9, 0.3)
    BLACKENED = lambda: mat('arm_black', (0.035, 0.035, 0.038), 0.55, 0.45)
    IRON = lambda: mat('arm_iron', (0.2, 0.2, 0.21), 0.8, 0.55)
    BRASS = lambda: mat('arm_brass', (0.62, 0.42, 0.14), 1.0, 0.3)
    BRONZE = lambda: mat('arm_bronze', (0.5, 0.3, 0.12), 1.0, 0.36)
    GOLD = lambda: mat('arm_gold', (0.85, 0.6, 0.2), 1.0, 0.25)
    LEATHER = lambda: mat('arm_leather', (0.2, 0.085, 0.03), 0.0, 0.7)
    LEATHER_DARK = lambda: mat('arm_leather_dark', (0.06, 0.03, 0.015), 0.0, 0.62)
    WIRE = lambda: mat('arm_wire', (0.5, 0.48, 0.44), 1.0, 0.35)
    CORD = lambda: mat('arm_cord', (0.62, 0.57, 0.48), 0.0, 0.8)
    ASH = lambda: mat('arm_ash', (0.5, 0.34, 0.17), 0.0, 0.55)
    WOOD = lambda: mat('arm_wood', (0.3, 0.14, 0.055), 0.0, 0.5)
    WOOD_DARK = lambda: mat('arm_wood_dark', (0.13, 0.06, 0.025), 0.0, 0.5)
    WOOD_STAIN = lambda: mat('arm_wood_stain', (0.2, 0.085, 0.035), 0.0, 0.42)
    RUBBER = lambda: mat('arm_rubber', (0.035, 0.033, 0.032), 0.0, 0.85)
    GALV = lambda: mat('arm_galv', (0.4, 0.41, 0.42), 0.85, 0.5)
    RUST = lambda: mat('arm_rust', (0.25, 0.09, 0.035), 0.3, 0.85)
    TAPE = lambda: mat('arm_tape', (0.4, 0.41, 0.42), 0.3, 0.55)
    PAINT_RED = lambda: mat('arm_paint_red', (0.45, 0.04, 0.03), 0.25, 0.42)
    BORE = lambda: mat('arm_bore', (0.005, 0.005, 0.005), 0.0, 1.0)

    # ----------------------------------------------------------------- shapes

    def inset(pts, d):
        """An outline [(y, z)] (counter-clockwise) moved in by d[i] along each edge i (pts[i] -> pts[i+1])."""
        n = len(pts)
        d = d if isinstance(d, (list, tuple)) else [d] * n
        lines = []
        for i in range(n):
            (y0, z0), (y1, z1) = pts[i], pts[(i + 1) % n]
            dy, dz = y1 - y0, z1 - z0
            L = math.hypot(dy, dz) or 1e-9
            ny, nz = -dz / L, dy / L  # inward for a counter-clockwise outline
            lines.append(((y0 + ny * d[i], z0 + nz * d[i]), (dy, dz)))
        out = []
        for i in range(n):
            (p, u), (q, v) = lines[i - 1], lines[i]
            den = u[0] * v[1] - u[1] * v[0]
            if abs(den) < 1e-12:
                out.append(q)
                continue
            t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / den
            out.append((p[0] + u[0] * t, p[1] + u[1] * t))
        return out

    def area2(pts):
        return sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))

    def blade(parent, outline, t, body=None, edge=None, edge_w=0.006, sharp=None, loc=(0, 0, 0), rot=(0, 0, 0), name='blade'):
        """A blade from its outline [(y, z)]: a thin bright edge all round (or on the edges marked
        True in `sharp`, edge i running from point i to point i + 1) and a thicker body inside it."""
        n = len(outline)
        sharp = list(sharp) if sharp is not None else [True] * n
        if area2(outline) < 0:
            outline = outline[::-1]
            sharp = [sharp[(n - 2 - i) % n] for i in range(n)]
        d = [edge_w if sharp[i] else 0.0 for i in range(n)]
        holder = empty(name, parent, loc, rot)
        prism(holder, outline, t * 0.42, m=(edge or EDGE)(), bev=0.0, name=f'{name}_edge')
        prism(holder, inset(outline, d), t, m=(body or BLADE)(), bev=min(0.0012, t * 0.3), name=f'{name}_body')
        return holder

    def curved_outline(z0, L, bend, w0, w1, n=12, tip=1.4, false_edge=0.0):
        """A single-edged blade curving back (its spine on -Y), the edge on the convex +Y side:
        outline points and sharp flags for blade()."""
        edge, spine = [], []
        for i in range(n + 1):
            t = i / n
            yc, z = -bend * t * t, z0 + L * t
            w = w0 + (w1 - w0) * t
            edge.append((yc + w / 2, z))
            spine.append((yc - w / 2 - (false_edge * w * max(0.0, t - 0.75) * 4 if false_edge else 0.0), z))
        tipp = (-bend * 1.05 - w1 * 0.25, z0 + L + w1 * tip)
        pts = [spine[0]] + edge + [tipp] + spine[:0:-1]
        sharp = [False] + [True] * n + [True, True] + [False] * (n - 1) + [False]
        return pts, sharp, tipp

    def grip_wrap(parent, z0, z1, r, m, n=None, rr=None, m2=None, name='wrap'):
        """A round handle along Z from z0 to z1 with raised wrap rings."""
        cyl(parent, r, z1 - z0, (0, 0, (z0 + z1) / 2), m=m(), seg=16, bev=0.002, name=f'{name}_core', axis='Z')
        n = n or max(3, int((z1 - z0) / 0.016))
        for i in range(n):
            z = z0 + (i + 0.5) * (z1 - z0) / n
            cyl(parent, rr or r * 1.09, (z1 - z0) / n * 0.55, (0, 0, z), m=(m2 or m)(), seg=16, bev=0.0012, name=f'{name}_ring{i}', axis='Z')

    def oval(parent, z0, z1, r, m, sx=0.85, sy=1.12, r2=None, seg=16, bev=0.002, name='handle'):
        ob = cyl(parent, r, z1 - z0, (0, 0, (z0 + z1) / 2), m=m(), r2=r2, seg=seg, bev=bev, name=name, axis='Z')
        ob.scale = (sx, sy, 1)
        return ob

    def lathe(parent, prof, m, seg=20, loc=(0, 0, 0), name='lathe'):
        """A turned shape round local Z: prof [(z, r)] from bottom to top."""
        G = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(R(90), 4, 'X')
        v, f = M.loft_geo(G, [(z, max(r, 1e-4), max(r, 1e-4), None) for z, r in prof], seg=seg)
        return M.solid(name, v, f, m(), parent)

    def tube_along(parent, pts, r, m, seg=10, name='bar'):
        v, f = M.tube_geo([Vector(p) for p in pts], r, seg)
        return M.solid(name, v, f, m(), parent)

    def arc(c, r, a0, a1, n=8, x=0.0):
        """Points on an arc in the weapon's (y, z) plane round centre c, angles in degrees."""
        return [(x, c[0] + r * math.cos(R(a0 + (a1 - a0) * i / n)), c[1] + r * math.sin(R(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]

    def plate(parent, pts, thick, m, loc=(0, 0, 0), name='plate'):
        """A flat outline [(x, z)] across the weapon (its faces towards +-Y), `thick` deep."""
        return M.slab(parent, pts, thick, (loc[0], loc[1] + thick / 2, loc[2]), (90, 0, 0), m(), bev=0.0, name=name)

    def fib_dirs(n):
        g = math.pi * (3 - math.sqrt(5))
        out = []
        for i in range(n):
            z = 1 - 2 * (i + 0.5) / n
            r = math.sqrt(1 - z * z)
            out.append(Vector((math.cos(g * i) * r, math.sin(g * i) * r, z)))
        return out

    def rings(parent, z0, z1, n, r, m, sx=0.85, sy=1.12, w=0.006, name='ring'):
        for i in range(n):
            z = z0 + (z1 - z0) * (i + 0.5) / n
            cyl(parent, r, w, (0, 0, z), m=m(), seg=16, bev=0.001, name=f'{name}{i}', axis='Z').scale = (sx, sy, 1)

    # ----------------------------------------------------------------- melee builders
    # Built standing up: the handle along +Z, the right hand's grip at the origin, the edge (or
    # striking face) towards +Y, the flat sides facing +-X. Each returns its parts: 'muzzle' is
    # the tip (the point the game treats as the weapon's end).

    def build_hunting_knife(root):
        oval(root, -0.056, 0.042, 0.0135, WOOD)
        box(root, (0.02, 0.034, 0.012), (0, 0.002, 0.046), m=BRASS(), bev=0.002, name='bolster')
        prism(root, [(-0.02, 0.05), (0.032, 0.05), (0.036, 0.058), (-0.022, 0.058)], 0.016, m=BRASS(), bev=0.002, name='guard')
        cyl(root, 0.0148, 0.012, (0, 0, -0.062), m=BRASS(), seg=16, bev=0.002, name='butt', axis='Z').scale = (0.85, 1.15, 1)
        for z in (-0.032, 0.014):
            cyl(root, 0.003, 0.026, (0, 0, z), m=BRASS(), seg=8, name=f'pin{z}', axis='X')
        pts = [(-0.011, 0.058), (0.018, 0.058), (0.022, 0.11), (0.018, 0.165), (0.006, 0.198), (-0.004, 0.215), (-0.009, 0.188), (-0.011, 0.16)]
        blade(root, pts, 0.0055, edge_w=0.0045, sharp=[False, True, True, True, True, True, False, False])
        return {'muzzle': (0, -0.004, 0.215)}

    def build_tactical_knife(root):
        grip_wrap(root, -0.054, 0.042, 0.0128, RUBBER, rr=0.0138, m2=BLACKENED, n=6, name='grip')
        box(root, (0.02, 0.058, 0.008), (0, 0.004, 0.047), m=BLACKENED(), bev=0.002, name='guard')
        box(root, (0.024, 0.032, 0.016), (0, 0, -0.062), m=BLACKENED(), bev=0.005, name='pommel')
        cyl(root, 0.005, 0.026, (0, 0, -0.064), m=BORE(), seg=10, name='lanyard_hole', axis='X')
        pts = [(-0.012, 0.052), (0.016, 0.052), (0.0165, 0.162), (-0.008, 0.213), (-0.012, 0.198)]
        blade(root, pts, 0.0055, body=BLACKENED, edge_w=0.0042, sharp=[False, True, True, False, False])
        for i in range(6):
            z = 0.064 + i * 0.009
            prism(root, [(-0.0115, z), (-0.0165, z + 0.0045), (-0.0115, z + 0.009)], 0.005, m=BLACKENED(), bev=0, name=f'tooth{i}')
        return {'muzzle': (0, -0.008, 0.213)}

    def build_dagger(root):
        grip_wrap(root, -0.045, 0.04, 0.0125, LEATHER_DARK, rr=0.0134, m2=WIRE, name='grip')
        ball(root, 0.019, (0, 0, -0.058), scale=(0.75, 1, 0.8), m=BRASS(), name='pommel')
        cross = [(-0.05, 0.04), (-0.055, 0.05), (-0.04, 0.056), (0.04, 0.056), (0.055, 0.05), (0.05, 0.04), (0.012, 0.045), (-0.012, 0.045)]
        prism(root, cross, 0.018, m=BRASS(), bev=0.003, name='guard')
        out = [(-0.017, 0.056), (0.017, 0.056), (0.012, 0.2), (0.0, 0.255), (-0.012, 0.2)]
        blade(root, out, 0.0055, edge_w=0.005, sharp=[False, True, True, True, False])
        box(root, (0.0058, 0.005, 0.12), (0, 0, 0.13), m=DARK_STEEL(), bev=0.0, name='fuller')
        return {'muzzle': (0, 0, 0.255)}

    def build_machete(root):
        oval(root, -0.066, 0.05, 0.0145, RUBBER)
        for z in (-0.04, -0.01, 0.02):
            cyl(root, 0.0035, 0.028, (0, 0.002, z), m=STEEL(), seg=8, name=f'rivet{z}', axis='X')
        prism(root, [(-0.016, -0.06), (0.02, -0.06), (0.03, -0.082), (0.016, -0.088), (-0.016, -0.078)], 0.022, m=RUBBER(), bev=0.004, name='butt_hook')
        box(root, (0.018, 0.034, 0.01), (0, 0.006, 0.054), m=BLACKENED(), bev=0.002, name='bolster')
        pts = [(-0.012, 0.056), (0.026, 0.056), (0.032, 0.2), (0.042, 0.36), (0.038, 0.425), (0.016, 0.465), (-0.012, 0.455)]
        blade(root, pts, 0.005, body=BLACKENED, edge_w=0.0075, sharp=[False, True, True, True, True, True, False])
        return {'muzzle': (0, 0.02, 0.46)}

    def build_short_sword(root):
        grip_wrap(root, -0.048, 0.04, 0.0135, WOOD, rr=0.0144, m2=WOOD_DARK, n=4, name='grip')
        box(root, (0.024, 0.1, 0.016), (0, 0, 0.048), m=BRONZE(), bev=0.005, name='guard')
        ball(root, 0.021, (0, 0, -0.064), scale=(0.8, 1.25, 0.8), m=BRONZE(), name='pommel')
        pts = [(-0.019, 0.056), (0.019, 0.056), (0.016, 0.2), (0.027, 0.33), (0.021, 0.41), (0.0, 0.47), (-0.021, 0.41), (-0.027, 0.33), (-0.016, 0.2)]
        blade(root, pts, 0.0065, edge_w=0.006, sharp=[False] + [True] * 8)
        box(root, (0.0072, 0.005, 0.3), (0, 0, 0.22), m=DARK_STEEL(), bev=0.0, name='midrib')
        return {'muzzle': (0, 0, 0.47)}

    def build_arming_sword(root):
        grip_wrap(root, -0.05, 0.042, 0.0135, LEATHER, rr=0.0142, m2=LEATHER_DARK, n=6, name='grip')
        cyl(root, 0.025, 0.017, (0, 0, -0.069), m=DARK_STEEL(), seg=24, bev=0.003, name='pommel', axis='X')
        cyl(root, 0.007, 0.01, (0, 0, -0.096), m=DARK_STEEL(), seg=12, bev=0.001, name='peen', axis='Z')
        box(root, (0.018, 0.19, 0.016), (0, 0, 0.05), m=DARK_STEEL(), bev=0.005, name='guard')
        for s in (-1, 1):
            ball(root, 0.012, (0, s * 0.096, 0.05), m=DARK_STEEL(), name=f'quillon{s}')
        pts = [(-0.022, 0.058), (0.022, 0.058), (0.017, 0.58), (0, 0.66), (-0.017, 0.58)]
        blade(root, pts, 0.0068, edge_w=0.006, sharp=[False, True, True, True, True])
        box(root, (0.0074, 0.009, 0.38), (0, 0, 0.26), m=DARK_STEEL(), bev=0.0, name='fuller')
        return {'muzzle': (0, 0, 0.66)}

    def build_broadsword(root):
        grip_wrap(root, -0.05, 0.042, 0.0135, LEATHER_DARK, rr=0.0142, m2=WIRE, n=6, name='grip')
        ball(root, 0.023, (0, 0, -0.066), scale=(1, 1, 0.75), m=STEEL(), name='pommel')
        box(root, (0.032, 0.07, 0.012), (0, 0.006, 0.05), m=STEEL(), bev=0.003, name='guard_plate')
        for k, a in enumerate((-38, -14, 10, 34)):
            d = (math.sin(R(a)), math.cos(R(a)))
            pts = [(d[0] * rr, d[1] * rr, z) for rr, z in ((0.03, 0.05), (0.064, 0.03), (0.07, -0.01), (0.062, -0.046), (0.02, -0.066))]
            tube_along(root, pts, 0.0035, STEEL, name=f'basket{k}')
        tube_along(root, [(math.sin(R(a)) * 0.069, math.cos(R(a)) * 0.069, 0.0) for a in range(-40, 41, 10)], 0.003, STEEL, name='basket_ring')
        pts = [(-0.032, 0.058), (0.032, 0.058), (0.027, 0.56), (0, 0.64), (-0.027, 0.56)]
        blade(root, pts, 0.007, edge_w=0.0065, sharp=[False, True, True, True, True])
        box(root, (0.0076, 0.012, 0.36), (0, 0, 0.25), m=DARK_STEEL(), bev=0.0, name='fuller')
        return {'muzzle': (0, 0, 0.64)}

    def build_sabre(root):
        oval(root, -0.05, 0.042, 0.0132, LEATHER_DARK)
        rings(root, -0.046, 0.038, 7, 0.0142, WIRE, w=0.004)
        box(root, (0.02, 0.034, 0.016), (0, -0.004, -0.058), m=BRASS(), bev=0.004, name='cap')
        box(root, (0.02, 0.05, 0.01), (0, 0.01, 0.048), m=BRASS(), bev=0.003, name='guard')
        tube_along(root, [(0, 0.032, 0.05), (0, 0.06, 0.03), (0, 0.068, -0.01), (0, 0.06, -0.045), (0, 0.03, -0.062), (0, 0.006, -0.064)], 0.0042, BRASS, name='knuckle_bow')
        pts, sharp, tip = curved_outline(0.054, 0.6, 0.075, 0.032, 0.022, n=12, false_edge=0.0)
        blade(root, pts, 0.0058, edge_w=0.0062, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_longsword(root):
        grip_wrap(root, -0.17, 0.045, 0.0135, LEATHER, rr=0.0141, m2=LEATHER_DARK, n=11, name='grip')
        cyl(root, 0.022, 0.018, (0, 0, -0.188), m=STEEL(), seg=24, bev=0.004, name='pommel', axis='X')
        cyl(root, 0.012, 0.0195, (0, 0, -0.188), m=DARK_STEEL(), seg=16, bev=0.001, name='pommel_boss', axis='X')
        cyl(root, 0.007, 0.012, (0, 0, -0.212), m=STEEL(), seg=12, bev=0.001, name='peen', axis='Z')
        prism(root, [(-0.11, 0.048), (-0.12, 0.058), (0.12, 0.058), (0.11, 0.048), (0.0, 0.052)], 0.022, m=DARK_STEEL(), bev=0.004, name='guard')
        box(root, (0.024, 0.034, 0.02), (0, 0, 0.06), m=DARK_STEEL(), bev=0.003, name='guard_block')
        out = [(-0.024, 0.06), (0.024, 0.06), (0.019, 0.62), (0.0, 0.7), (-0.019, 0.62)]
        blade(root, out, 0.007, edge_w=0.0065, sharp=[False, True, True, True, False])
        box(root, (0.0074, 0.009, 0.42), (0, 0, 0.29), m=DARK_STEEL(), bev=0.0, name='fuller')
        return {'muzzle': (0, 0, 0.7)}

    def build_greatsword(root):
        grip_wrap(root, -0.25, 0.04, 0.0145, LEATHER, rr=0.0152, m2=LEATHER_DARK, n=14, name='grip')
        ball(root, 0.024, (0, 0, -0.27), scale=(0.75, 1, 1.25), m=STEEL(), name='pommel')
        cyl(root, 0.007, 0.012, (0, 0, -0.305), m=STEEL(), seg=12, bev=0.001, name='peen', axis='Z')
        box(root, (0.024, 0.34, 0.022), (0, 0, 0.052), m=DARK_STEEL(), bev=0.006, name='guard')
        for s in (-1, 1):
            tube_along(root, [(0, s * 0.165, 0.052), (0, s * 0.19, 0.066), (0, s * 0.2, 0.09), (0, s * 0.188, 0.106)], 0.0085, DARK_STEEL, name=f'curl{s}')
            prism(root, [(s * 0.028, 0.17), (s * 0.058, 0.188), (s * 0.034, 0.2), (s * 0.028, 0.2)], 0.012, m=DARK_STEEL(), bev=0.002, name=f'lug{s}')
        box(root, (0.0105, 0.056, 0.12), (0, 0, 0.12), m=BLADE(), bev=0.002, name='ricasso')
        box(root, (0.014, 0.06, 0.07), (0, 0, 0.1), m=LEATHER(), bev=0.003, name='ricasso_wrap')
        out = [(-0.031, 0.18), (0.031, 0.18), (0.025, 0.86), (0, 0.95), (-0.025, 0.86)]
        blade(root, out, 0.008, edge_w=0.007, sharp=[False, True, True, True, True])
        box(root, (0.0084, 0.012, 0.56), (0, 0, 0.48), m=DARK_STEEL(), bev=0.0, name='fuller')
        return {'muzzle': (0, 0, 0.95)}

    def build_curved_longblade(root):
        oval(root, -0.2, 0.046, 0.0142, WOOD_DARK)
        for i in range(9):
            z = -0.185 + i * 0.026
            for s in (-1, 1):
                box(root, (0.026, 0.009, 0.0042), (0, 0.0, z), (s * 32, 0, 90), CORD(), bev=0.001, name=f'wrap{i}{s}')
        cyl(root, 0.0165, 0.018, (0, 0, -0.21), m=DARK_STEEL(), seg=16, bev=0.002, name='cap', axis='Z').scale = (0.85, 1.12, 1)
        cyl(root, 0.016, 0.012, (0, 0, 0.052), m=BRASS(), seg=16, bev=0.002, name='collar', axis='Z').scale = (0.85, 1.12, 1)
        cyl(root, 0.042, 0.008, (0, 0.004, 0.062), m=DARK_STEEL(), seg=28, bev=0.002, name='guard', axis='Z').scale = (0.72, 1, 1)
        pts, sharp, tip = curved_outline(0.066, 0.7, 0.055, 0.03, 0.024, n=14)
        blade(root, pts, 0.0065, edge_w=0.0095, sharp=sharp)
        return {'muzzle': (0, tip[0], tip[1])}

    def build_hatchet(root):
        oval(root, -0.07, 0.29, 0.0145, ASH, sx=0.82)
        cyl(root, 0.0175, 0.03, (0, 0, -0.07), m=ASH(), r2=0.0145, seg=16, bev=0.003, name='knob', axis='Z').scale = (0.85, 1.15, 1)
        head = empty('head', root, (0, 0, 0.255))
        box(head, (0.03, 0.04, 0.062), (0, -0.002, 0), m=DARK_STEEL(), bev=0.005, name='eye')
        prism(head, [(-0.04, -0.024), (-0.02, -0.03), (-0.02, 0.03), (-0.04, 0.024)], 0.028, m=DARK_STEEL(), bev=0.004, name='poll')
        bit = [(0.015, -0.022), (0.06, -0.024), (0.092, -0.05), (0.1, -0.006), (0.098, 0.03), (0.088, 0.046), (0.06, 0.026), (0.015, 0.028)]
        blade(head, bit, 0.014, body=DARK_STEEL, edge_w=0.009, sharp=[False, False, True, True, True, False, False, False], name='bit')
        box(head, (0.031, 0.012, 0.006), (0, 0, 0.03), m=WOOD_DARK(), bev=0.001, name='wedge')
        return {'muzzle': (0, 0.1, 0.255)}

    def haft(root, z0, z1, r, m, grip=None, cap=IRON, sx=0.88, sy=1.1):
        oval(root, z0, z1, r, m, sx=sx, sy=sy)
        cyl(root, r * 1.22, 0.03, (0, 0, z0 - 0.01), m=cap(), r2=r * 1.05, seg=16, bev=0.002, name='butt_cap', axis='Z').scale = (sx, sy, 1)
        if grip:
            rings(root, grip[0], grip[1], grip[2], r * 1.12, grip[3], sx=sx, sy=sy, w=0.012)

    def build_battle_axe(root):
        haft(root, -0.22, 0.56, 0.0155, WOOD_DARK, grip=(-0.2, 0.04, 9, LEATHER))
        for x in (-0.0138, 0.0138):
            box(root, (0.004, 0.02, 0.15), (x, 0, 0.4), m=IRON(), bev=0.001, name=f'langet{x}')
        head = empty('head', root, (0, 0, 0.47))
        box(head, (0.036, 0.05, 0.1), (0, 0, 0), m=IRON(), bev=0.006, name='eye')
        pts = [(0.02, -0.035), (0.07, -0.06), (0.105, -0.12), (0.135, -0.13), (0.15, -0.06), (0.158, 0.02), (0.15, 0.09), (0.125, 0.12), (0.09, 0.075),
               (0.05, 0.045), (0.02, 0.04)]
        blade(head, pts, 0.012, body=IRON, edge_w=0.012, sharp=[False, False, True, True, True, True, True, False, False, False, False], name='bit')
        prism(head, [(-0.02, 0.022), (-0.11, 0.006), (-0.02, -0.022)], 0.016, m=IRON(), bev=0.003, name='back_spike')
        cyl(head, 0.012, 0.07, (0, 0, 0.085), m=IRON(), r2=0.002, seg=12, name='top_spike', axis='Z')
        for z in (-0.03, 0.03):
            box(head, (0.038, 0.052, 0.008), (0, 0, z), m=BRASS(), bev=0.002, name=f'band{z}')
        return {'muzzle': (0, 0.158, 0.49)}

    def build_double_axe(root):
        haft(root, -0.22, 0.6, 0.0155, WOOD, grip=(-0.2, 0.04, 9, LEATHER_DARK))
        head = empty('head', root, (0, 0, 0.48))
        box(head, (0.04, 0.05, 0.11), (0, 0, 0), m=IRON(), bev=0.006, name='eye')
        pts = [(0.02, -0.05), (0.06, -0.06), (0.1, -0.1), (0.13, -0.115), (0.145, -0.04), (0.15, 0.03), (0.14, 0.1), (0.12, 0.12), (0.09, 0.08),
               (0.05, 0.055), (0.02, 0.05)]
        sharp = [False, False, True, True, True, True, True, False, False, False, False]
        blade(head, pts, 0.012, body=IRON, edge_w=0.012, sharp=sharp, name='bit_front')
        blade(head, [(-y, z) for y, z in pts], 0.012, body=IRON, edge_w=0.012, sharp=sharp, name='bit_back')
        for z in (-0.045, 0.045):
            box(head, (0.042, 0.052, 0.01), (0, 0, z), m=BRONZE(), bev=0.002, name=f'band{z}')
        cyl(head, 0.013, 0.08, (0, 0, 0.095), m=IRON(), r2=0.002, seg=12, name='top_spike', axis='Z')
        return {'muzzle': (0, 0.15, 0.51)}

    def build_claw_hammer(root):
        oval(root, -0.07, 0.28, 0.0132, ASH, sx=0.8)
        oval(root, -0.075, 0.07, 0.0152, RUBBER, sx=0.82, name='grip')
        head = empty('head', root, (0, 0, 0.29))
        box(head, (0.026, 0.032, 0.042), (0, 0, 0), m=DARK_STEEL(), bev=0.004, name='eye')
        cyl(head, 0.015, 0.05, (0, 0.04, 0), m=DARK_STEEL(), seg=18, bev=0.002, name='neck', axis='Y')
        cyl(head, 0.0172, 0.01, (0, 0.068, 0), m=STEEL(), seg=18, bev=0.002, name='face', axis='Y')
        claw = [(-0.012, 0.016), (-0.05, 0.014), (-0.08, 0.0), (-0.1, -0.032), (-0.09, -0.034), (-0.07, -0.014), (-0.045, -0.008), (-0.012, -0.012)]
        prism(head, claw, 0.02, m=DARK_STEEL(), bev=0.002, name='claw')
        box(head, (0.0045, 0.055, 0.03), (0, -0.075, -0.012), (-30, 0, 0), BORE(), bev=0, name='claw_slot')
        return {'muzzle': (0, 0.073, 0.29)}

    def build_sledgehammer(root):
        haft(root, -0.25, 0.6, 0.016, ASH, cap=RUBBER)
        oval(root, -0.25, -0.09, 0.0178, RUBBER, sx=0.88, sy=1.1, name='grip')
        head = empty('head', root, (0, 0, 0.6))
        box(head, (0.07, 0.17, 0.07), (0, 0, 0), m=DARK_STEEL(), bev=0.009, name='block')
        for s in (-1, 1):
            box(head, (0.064, 0.01, 0.064), (0, s * 0.086, 0), m=STEEL(), bev=0.006, name=f'face{s}')
        box(head, (0.072, 0.04, 0.072), (0, 0, 0), m=IRON(), bev=0.004, name='collar')
        return {'muzzle': (0, 0.09, 0.6)}

    def build_warhammer(root):
        haft(root, -0.22, 0.52, 0.0145, WOOD_DARK, grip=(-0.2, 0.04, 9, LEATHER))
        for x in (-0.013, 0.013):
            box(root, (0.004, 0.018, 0.2), (x, 0, 0.41), m=DARK_STEEL(), bev=0.001, name=f'langet{x}')
        for z in (0.07, 0.29):
            cyl(root, 0.018, 0.012, (0, 0, z), m=BRASS(), seg=16, bev=0.002, name=f'ring{z}', axis='Z').scale = (0.88, 1.1, 1)
        head = empty('head', root, (0, 0, 0.5))
        box(head, (0.04, 0.05, 0.07), (0, 0, 0), m=DARK_STEEL(), bev=0.005, name='core')
        box(head, (0.05, 0.06, 0.05), (0, 0.05, 0), m=DARK_STEEL(), bev=0.005, name='hammer')
        for x in (-0.012, 0.012):
            for z in (-0.012, 0.012):
                M.flat(cyl(head, 0.009, 0.014, (x, 0.086, z), m=STEEL(), r2=0.0012, seg=4, name=f'stud{x}{z}', axis='Y'))
        spike = empty('spike', head, (0, -0.02, 0), (-14, 0, 0))
        cyl(spike, 0.017, 0.14, (0, -0.075, 0), m=DARK_STEEL(), r2=0.0015, seg=12, name='back_spike', axis='Y')
        cyl(head, 0.012, 0.09, (0, 0, 0.075), m=DARK_STEEL(), r2=0.0015, seg=12, name='top_spike', axis='Z')
        return {'muzzle': (0, 0.093, 0.5)}

    def build_club(root):
        prof = [(-0.078, 0.0), (-0.075, 0.015), (-0.064, 0.0165), (0.0, 0.0158), (0.08, 0.019), (0.2, 0.027), (0.3, 0.036), (0.36, 0.042), (0.4, 0.043),
                (0.425, 0.035), (0.436, 0.0)]
        lathe(root, prof, WOOD, seg=18, name='club')
        import random
        rnd = random.Random(5)
        for k in range(9):
            z = rnd.uniform(0.14, 0.4)
            r = 0.016 + (z / 0.4) * 0.026
            a = rnd.uniform(0, math.tau)
            ball(root, rnd.uniform(0.009, 0.014), (math.cos(a) * r, math.sin(a) * r, z), scale=(1, 1, 1.3), m=WOOD_DARK(), name=f'knot{k}')
        rings(root, -0.055, 0.05, 4, 0.0178, LEATHER, sx=1, sy=1, w=0.016)
        return {'muzzle': (0, 0, 0.43)}

    def build_mace(root):
        oval(root, -0.065, 0.37, 0.0128, DARK_STEEL, sx=1, sy=1)
        oval(root, -0.06, 0.055, 0.0152, LEATHER, sx=1, sy=1, name='grip')
        rings(root, -0.055, 0.05, 5, 0.0162, LEATHER_DARK, sx=1, sy=1, w=0.005)
        ball(root, 0.018, (0, 0, -0.076), m=IRON(), name='pommel')
        cyl(root, 0.018, 0.012, (0, 0, 0.068), m=BRASS(), seg=16, bev=0.002, name='collar', axis='Z')
        head = empty('head', root, (0, 0, 0.39))
        lathe(head, [(-0.05, 0.0), (-0.048, 0.016), (-0.02, 0.026), (0.02, 0.026), (0.05, 0.014), (0.056, 0.0)], IRON, name='core')
        for k in range(7):
            prism(head, [(0.012, -0.05), (0.04, -0.03), (0.05, 0.0), (0.046, 0.03), (0.012, 0.052)], 0.008, rot=(0, 0, k * 360 / 7), m=STEEL(), bev=0.0015,
                  name=f'flange{k}')
        ball(head, 0.014, (0, 0, 0.062), m=BRASS(), name='finial')
        return {'muzzle': (0, 0.05, 0.39)}

    def build_morningstar(root):
        oval(root, -0.065, 0.35, 0.015, WOOD, sx=1, sy=1)
        for z in (0.07, 0.2, 0.33):
            cyl(root, 0.0172, 0.014, (0, 0, z), m=IRON(), seg=16, bev=0.002, name=f'band{z}', axis='Z')
        rings(root, -0.058, 0.05, 4, 0.0168, LEATHER_DARK, sx=1, sy=1, w=0.016)
        ball(root, 0.019, (0, 0, -0.076), m=IRON(), name='pommel')
        head = empty('head', root, (0, 0, 0.4))
        ball(head, 0.048, (0, 0, 0), m=IRON(), name='ball')
        for k, d in enumerate(fib_dirs(18)):
            if d.z < -0.7:
                continue
            rod(head, d * 0.042, d * 0.088, 0.0095, m=STEEL(), r2=0.0008, seg=8, name=f'spike{k}')
        return {'muzzle': (0, 0.08, 0.4)}

    def build_spear(root):
        oval(root, -0.46, 0.86, 0.0142, ASH, sx=1, sy=1)
        cyl(root, 0.015, 0.06, (0, 0, -0.485), m=IRON(), r2=0.004, seg=12, name='butt_spike', axis='Z')
        rings(root, 0.24, 0.36, 3, 0.0158, LEATHER, sx=1, sy=1, w=0.03)
        cyl(root, 0.0165, 0.08, (0, 0, 0.885), m=IRON(), r2=0.011, seg=16, bev=0.002, name='socket', axis='Z')
        rings(root, 0.85, 0.87, 2, 0.017, CORD, sx=1, sy=1, w=0.006)
        flat_side = empty('head_turn', root, (0, 0, 0), (0, 0, 90))  # the blade's flat toward the eye
        blade(flat_side, [(-0.006, 0.915), (0.006, 0.915), (0.05, 1.0), (0.04, 1.09), (0, 1.19), (-0.04, 1.09), (-0.05, 1.0)], 0.01, name='head')
        box(flat_side, (0.0135, 0.01, 0.24), (0, 0, 1.035), m=IRON(), bev=0.001, name='midrib')
        return {'muzzle': (0, 0, 1.19)}

    def build_trident(root):
        oval(root, -0.46, 0.86, 0.0142, WOOD_DARK, sx=1, sy=1)
        cyl(root, 0.016, 0.04, (0, 0, -0.475), m=BRONZE(), seg=12, bev=0.002, name='butt_cap', axis='Z')
        rings(root, 0.24, 0.36, 3, 0.0158, LEATHER, sx=1, sy=1, w=0.03)
        cyl(root, 0.0175, 0.07, (0, 0, 0.88), m=BRONZE(), r2=0.014, seg=16, bev=0.002, name='socket', axis='Z')
        root = empty('head_turn', root, (0, 0, 0), (0, 0, 90))  # the prongs spread across the view
        prism(root, [(-0.075, 0.905), (-0.06, 0.92), (0.06, 0.92), (0.075, 0.905), (0.03, 0.915), (-0.03, 0.915)], 0.016, m=BRONZE(), bev=0.002, name='bar')
        for s in (-1, 0, 1):
            if s:
                tube_along(root, [(0, s * 0.068, 0.91), (0, s * 0.072, 0.96), (0, s * 0.064, 1.03)], 0.0065, BRONZE, name=f'prong{s}')
                base = (0, s * 0.064, 1.03)
            else:
                cyl(root, 0.0068, 0.14, (0, 0, 0.99), m=BRONZE(), seg=10, name='prong0', axis='Z')
                base = (0, 0, 1.06)
            cyl(root, 0.009, 0.05, (base[0], base[1], base[2] + 0.025), m=STEEL(), r2=0.0008, seg=8, name=f'tip{s}', axis='Z')
            prism(root, [(base[1] - 0.004, base[2] + 0.002), (base[1] + 0.014, base[2] - 0.012), (base[1] + 0.004, base[2] + 0.008)], 0.006,
                  m=STEEL(), bev=0, name=f'barb{s}')
        return {'muzzle': (0, 0, 1.11)}

    def build_halberd(root):
        haft(root, -0.5, 0.78, 0.0148, WOOD_DARK, grip=(-0.36, 0.05, 5, LEATHER))
        for x in (-0.0132, 0.0132):
            box(root, (0.004, 0.018, 0.24), (x, 0, 0.62), m=IRON(), bev=0.001, name=f'langet{x}')
        head = empty('head', root, (0, 0, 0.72))
        box(head, (0.034, 0.045, 0.12), (0, 0, 0), m=IRON(), bev=0.005, name='socket')
        pts = [(0.02, -0.05), (0.13, -0.075), (0.15, -0.02), (0.155, 0.05), (0.14, 0.11), (0.09, 0.05), (0.02, 0.04)]
        blade(head, pts, 0.01, body=IRON, edge_w=0.011, sharp=[False, False, True, True, True, False, False], name='axe')
        hook = [(-0.02, 0.03), (-0.09, 0.015), (-0.135, -0.04), (-0.11, -0.02), (-0.06, -0.01), (-0.02, -0.03)]
        blade(head, hook, 0.01, body=IRON, edge_w=0.008, sharp=[True, True, False, False, False, False], name='hook')
        blade(head, [(-0.012, 0.06), (0.012, 0.06), (0.016, 0.12), (0.0, 0.25), (-0.016, 0.12)], 0.012, body=IRON, name='spike')
        return {'muzzle': (0, 0.0, 0.97)}

    def build_quarterstaff(root):
        oval(root, -0.76, 0.66, 0.0168, WOOD, sx=1, sy=1)
        for z in (-0.765, 0.665):
            cyl(root, 0.019, 0.05, (0, 0, z), m=IRON(), seg=16, bev=0.003, name=f'cap{z}', axis='Z')
            cyl(root, 0.0195, 0.008, (0, 0, z - 0.012 if z > 0 else z + 0.012), m=BRASS(), seg=16, bev=0.001, name=f'capring{z}', axis='Z')
        for z0, z1 in ((-0.06, 0.06), (-0.38, -0.26)):
            rings(root, z0, z1, 5, 0.0182, LEATHER, sx=1, sy=1, w=0.02)
        return {'muzzle': (0, 0, 0.69)}

    def build_scythe(root):
        oval(root, -0.62, 0.72, 0.0148, WOOD_DARK, sx=1, sy=1)
        rings(root, -0.38, -0.26, 4, 0.0165, LEATHER, sx=1, sy=1, w=0.022)
        rings(root, -0.05, 0.05, 4, 0.0165, LEATHER, sx=1, sy=1, w=0.022)
        box(root, (0.03, 0.05, 0.06), (0, 0.01, 0.71), m=IRON(), bev=0.004, name='collar')
        n, L = 14, 0.5
        back, edge = [], []
        for i in range(n + 1):
            t = i / n
            y = 0.02 + L * t
            zc = 0.72 + 0.06 * t - 0.16 * t ** 3
            w = 0.07 * (1 - t) + 0.012
            back.append((y, zc + w * 0.45))
            edge.append((y, zc - w * 0.55))
        pts = back + [(0.02 + L + 0.05, 0.72 + 0.06 - 0.2)] + edge[::-1]
        sharp = [False] * n + [True, True] + [True] * n + [False]
        blade(root, pts, 0.006, body=DARK_STEEL, edge_w=0.008, sharp=sharp, name='scythe_blade')
        return {'muzzle': (0, 0.57, 0.58)}

    def build_metal_pipe(root):
        cyl(root, 0.0165, 0.5, (0, 0, 0.17), m=GALV(), seg=18, name='pipe', axis='Z')
        cyl(root, 0.021, 0.07, (0, 0, 0.405), m=IRON(), seg=18, bev=0.003, name='tee_body', axis='Z')
        cyl(root, 0.02, 0.085, (0, 0, 0.415), m=IRON(), seg=18, bev=0.003, name='tee_cross', axis='Y')
        for s in (-1, 1):
            cyl(root, 0.0135, 0.004, (0, s * 0.0435, 0.415), m=BORE(), seg=14, name=f'tee_mouth{s}', axis='Y')
        for i in range(4):
            cyl(root, 0.0172, 0.003, (0, 0, -0.07 + i * 0.006), m=IRON(), seg=18, name=f'thread{i}', axis='Z')
        cyl(root, 0.012, 0.004, (0, 0, -0.081), m=BORE(), seg=14, name='mouth', axis='Z')
        oval(root, -0.055, 0.065, 0.0182, TAPE, sx=1, sy=1, name='tape')
        rings(root, -0.05, 0.06, 4, 0.0188, TAPE, sx=1, sy=1, w=0.004)
        for k, (z, a) in enumerate(((0.16, 30), (0.24, 200), (0.31, 110))):
            cyl(root, 0.0168, 0.03, (0, 0, z), m=RUST(), seg=18, name=f'rust{k}', axis='Z').scale = (1, 1, 1)
        return {'muzzle': (0, 0, 0.44)}

    def bat(root, wood):
        prof = [(-0.14, 0.0), (-0.138, 0.024), (-0.128, 0.024), (-0.12, 0.013), (0.0, 0.0138), (0.1, 0.016), (0.25, 0.024), (0.4, 0.032), (0.54, 0.0345),
                (0.6, 0.033), (0.612, 0.0)]
        lathe(root, prof, wood, seg=22, name='bat')
        rings(root, -0.115, 0.05, 9, 0.0152, TAPE if wood is ASH else LEATHER_DARK, sx=1, sy=1, w=0.012)

    def build_baseball_bat(root):
        bat(root, ASH)
        return {'muzzle': (0, 0, 0.6)}

    def build_nail_bat(root):
        bat(root, WOOD_STAIN)
        import random
        rnd = random.Random(11)
        for k in range(14):
            z = rnd.uniform(0.3, 0.57)
            r = 0.024 + (min(z, 0.54) - 0.25) / 0.29 * 0.01
            a = rnd.uniform(0, math.tau)
            d = Vector((math.cos(a), math.sin(a), rnd.uniform(-0.2, 0.3))).normalized()
            p = Vector((math.cos(a) * r * 0.8, math.sin(a) * r * 0.8, z))
            rod(root, p, p + d * 0.05, 0.0021, m=STEEL(), seg=6, name=f'nail{k}')
        for z in (0.33, 0.44):
            cyl(root, 0.0338, 0.006, (0, 0, z), m=IRON(), seg=22, name=f'wire{z}', axis='Z')
        return {'muzzle': (0, 0, 0.6)}

    def build_wrench(root):
        prism(root, [(-0.012, -0.085), (0.012, -0.085), (0.017, 0.23), (-0.017, 0.23)], 0.018, m=PAINT_RED(), bev=0.003, name='handle')
        cyl(root, 0.006, 0.02, (0, 0, -0.07), m=BORE(), seg=12, name='hang_hole', axis='X')
        box(root, (0.024, 0.05, 0.075), (0, 0.004, 0.25), m=IRON(), bev=0.004, name='frame')
        jaw = [(-0.025, 0.29), (0.05, 0.29), (0.062, 0.302), (0.058, 0.33), (-0.025, 0.33)]
        prism(root, jaw, 0.022, m=IRON(), bev=0.003, name='hook_jaw')
        box(root, (0.02, 0.046, 0.014), (0, 0.03, 0.262), m=IRON(), bev=0.002, name='heel_jaw')
        for i in range(5):
            box(root, (0.023, 0.004, 0.005), (0, 0.012 + i * 0.009, 0.287), m=STEEL(), bev=0, name=f'tooth{i}')
        cyl(root, 0.017, 0.026, (0, -0.006, 0.282), m=IRON(), seg=18, bev=0.002, name='nut', axis='Z')
        for i in range(6):
            cyl(root, 0.0178, 0.0025, (0, -0.006, 0.272 + i * 0.004), m=STEEL(), seg=18, name=f'knurl{i}', axis='Z')
        return {'muzzle': (0, 0.06, 0.31)}

    def build_crowbar(root):
        cyl(root, 0.0115, 0.5, (0, 0, 0.1), m=PAINT_RED(), seg=6, name='bar', axis='Z')
        hook = arc((0.05, 0.35), 0.05, 180, -40, n=12)
        tube_along(root, hook, 0.0115, PAINT_RED, seg=6, name='hook')
        end = Vector(hook[-1])
        claw = empty('claw', root, tuple(end), (-130, 0, 0))
        cyl(claw, 0.012, 0.035, (0, 0.016, 0), m=DARK_STEEL(), r2=0.005, seg=6, name='claw_tip', axis='Y').scale = (1.6, 1, 0.55)
        box(claw, (0.004, 0.025, 0.012), (0, 0.022, 0), m=BORE(), bev=0, name='claw_slot')
        bot = empty('chisel', root, (0, 0, -0.15), (14, 0, 0))
        cyl(bot, 0.0115, 0.045, (0, 0, -0.02), m=DARK_STEEL(), r2=0.004, seg=6, name='chisel', axis='Z').scale = (1.5, 0.6, 1)
        return {'muzzle': tuple(end)}

    def build_shovel(root):
        oval(root, -0.4, 0.46, 0.0155, ASH, sx=1, sy=1)
        tube_along(root, [(-0.012, 0, -0.39), (-0.04, 0, -0.43), (-0.045, 0, -0.49), (0.045, 0, -0.49), (0.04, 0, -0.43), (0.012, 0, -0.39)], 0.007, DARK_STEEL,
                   name='d_handle')
        cyl(root, 0.013, 0.08, (0, 0, -0.49), m=WOOD(), seg=14, name='d_grip', axis='X')
        cyl(root, 0.019, 0.09, (0, 0, 0.47), m=DARK_STEEL(), r2=0.0165, seg=16, bev=0.002, name='socket', axis='Z')
        outline_pts = [(-0.075, 0.5), (0.075, 0.5), (0.078, 0.63), (0.045, 0.73), (0, 0.76), (-0.045, 0.73), (-0.078, 0.63)]
        plate(root, outline_pts, 0.002, EDGE, loc=(0, -0.001, 0), name='spade_edge')
        plate(root, [(x * 0.93, 0.5 + (z - 0.5) * 0.95) for x, z in outline_pts], 0.005, DARK_STEEL, loc=(0, -0.0025, 0), name='spade')
        box(root, (0.15, 0.012, 0.012), (0, 0.0, 0.505), m=DARK_STEEL(), bev=0.002, name='step')
        return {'muzzle': (0, 0, 0.76)}

    def build_chair_leg(root):
        prof = [(-0.09, 0.0), (-0.088, 0.0125), (-0.07, 0.0145), (-0.05, 0.0128), (0.0, 0.0138), (0.06, 0.0158), (0.1, 0.017), (0.112, 0.022), (0.132, 0.022),
                (0.145, 0.0165), (0.175, 0.019), (0.195, 0.0245), (0.215, 0.0245), (0.232, 0.019), (0.3, 0.0205), (0.31, 0.0)]
        lathe(root, prof, WOOD_STAIN, seg=18, name='leg')
        import random
        rnd = random.Random(3)
        for k in range(7):
            a = k / 7 * math.tau + rnd.uniform(-0.3, 0.3)
            r = 0.012
            p = Vector((math.cos(a) * r, math.sin(a) * r, 0.302))
            d = Vector((math.cos(a) * 0.25, math.sin(a) * 0.25, 1)).normalized()
            M.flat(rod(root, p, p + d * rnd.uniform(0.02, 0.045), 0.0065, m=WOOD(), r2=0.0005, seg=4, name=f'splinter{k}'))
        for k, (a, z) in enumerate(((20, 0.27), (200, 0.255))):
            d = Vector((math.cos(R(a)), math.sin(R(a)), 0.15))
            p = Vector((0, 0, z))
            rod(root, p, p + d * 0.06, 0.0022, m=STEEL(), seg=6, name=f'nail{k}')
        return {'muzzle': (0, 0, 0.33)}

    # ----------------------------------------------------------------- moves
    # Each melee frame: where the right hand is (camera space: +X right, +Y ahead, +Z up), where
    # the handle points, where the edge points, the right elbow, and for two-handed weapons the
    # left elbow. A weapon can override any frame with keys={frame: (...)}.
    KEYS = {
        'slash': {
            'idle': ((0.2, 0.34, -0.16), (-0.15, 0.62, 0.77), (-1, 0.1, 0.1), (0.34, 0.16, -0.42)),
            'fire1': ((0.23, 0.33, -0.08), (0.3, 0.5, 0.82), (-1, 0, 0.3), (0.38, 0.12, -0.34)),
            'fire2': ((0.17, 0.4, -0.13), (-0.75, 0.6, 0.3), (-0.2, -0.1, -1), (0.33, 0.2, -0.42)),
            'fire3': ((0.05, 0.4, -0.18), (-0.84, 0.54, -0.12), (-0.1, 0.1, -1), (0.26, 0.22, -0.44)),
            'fire4': ((0.18, 0.34, -0.2), (-0.5, 0.75, 0.35), (-0.8, 0.0, -0.5), (0.34, 0.14, -0.46)),
        },
        'stab': {
            'idle': ((0.17, 0.3, -0.17), (-0.3, 0.55, 0.78), (-0.95, 0.2, 0.0), (0.32, 0.12, -0.4)),
            'fire1': ((0.2, 0.25, -0.12), (-0.05, 0.3, 0.95), (-1, 0.1, 0.0), (0.36, 0.06, -0.36)),
            'fire2': ((0.1, 0.36, -0.1), (-0.35, 0.85, 0.4), (-0.9, -0.4, 0.1), (0.3, 0.14, -0.34)),
            'fire3': ((0.03, 0.43, -0.08), (-0.3, 0.92, 0.25), (-0.9, -0.3, 0.2), (0.26, 0.2, -0.32)),
            'fire4': ((0.14, 0.32, -0.2), (-0.35, 0.6, 0.72), (-0.9, 0.3, -0.1), (0.32, 0.12, -0.42)),
        },
        'heavy': {
            'idle': ((0.12, 0.4, -0.06), (-0.35, 0.6, 0.72), (-1, 0.1, 0.2), (0.32, 0.12, -0.42), (-0.02, 0.12, -0.45)),
            'fire1': ((0.24, 0.32, 0.0), (0.45, 0.25, 0.86), (-1, 0.1, 0.4), (0.42, 0.1, -0.3), (0.1, 0.08, -0.45)),
            'fire2': ((0.16, 0.42, -0.04), (-0.65, 0.65, 0.4), (-0.3, -0.2, -1), (0.36, 0.18, -0.4), (0.0, 0.12, -0.46)),
            'fire3': ((0.04, 0.44, -0.12), (-0.85, 0.5, -0.05), (-0.1, 0.05, -1), (0.3, 0.2, -0.42), (-0.08, 0.14, -0.46)),
            'fire4': ((-0.04, 0.42, -0.18), (-0.8, 0.35, -0.48), (0.2, 0.1, -1), (0.26, 0.2, -0.44), (-0.14, 0.12, -0.46)),
            'fire5': ((0.12, 0.38, -0.12), (-0.5, 0.6, 0.62), (-1, 0.1, -0.3), (0.34, 0.12, -0.46), (-0.04, 0.1, -0.5)),
        },
        'thrust': {
            # held low on the right, the head towards the middle; drawn back and up, then driven in
            'idle': ((0.17, 0.28, -0.2), (-0.5, 0.8, 0.3), (-1, 0, 0), (0.32, -0.02, -0.42), (-0.08, 0.28, -0.4)),
            'fire1': ((0.23, 0.16, -0.17), (-0.42, 0.72, 0.55), (-1, 0, 0), (0.36, -0.1, -0.36), (-0.02, 0.16, -0.42)),
            'fire2': ((0.1, 0.42, -0.15), (-0.38, 0.88, 0.28), (-1, 0, 0), (0.28, 0.1, -0.4), (-0.12, 0.4, -0.38)),
            'fire3': ((0.03, 0.6, -0.12), (-0.28, 0.94, 0.18), (-1, 0, 0), (0.22, 0.22, -0.36), (-0.16, 0.52, -0.34)),
            'fire4': ((0.14, 0.34, -0.2), (-0.46, 0.82, 0.3), (-1, 0, 0), (0.3, 0.04, -0.42), (-0.1, 0.32, -0.4)),
        },
    }
    # A long pole at rest: tipped further forward so its head is in view.
    POLE_IDLE = ((0.15, 0.36, -0.15), (-0.4, 0.8, 0.45), (-1, 0.1, 0.25), (0.34, 0.1, -0.44), (0.1, 0.0, -0.5))
    MELEE_SCALE = 1.15  # drawn a little chunkier than life, like models.py's axe

    def start_view():
        M.clear_scene()
        M.lights_view()
        cam = M.camera_view()
        scene.render.resolution_x = M.VIEW_W
        scene.render.resolution_y = M.VIEW_H
        scene.render.resolution_percentage = 50 if os.environ.get('SFM_PREVIEW') else 100
        return cam

    OPEN_HAND = [[8, 10, 6], [10, 12, 8], [12, 15, 10], [14, 18, 12]]

    def hands(name, root, parts, holds):
        """models.py's add_hands, with two more choices per hold: 'open' (fixed finger angles: a hand
        that has just let go of what it threw) and 'top' (how far the fingers may close)."""
        gun = [ob for ob in root.children_recursive if ob.type == 'MESH' and not ob.hide_render]
        made = []
        for k, h in enumerate(holds):
            parent = parts[h['parent']] if h.get('parent') else root
            if h.get('view_elbow'):
                bpy.context.view_layer.update()
                h = dict(h, elbow=tuple(parent.matrix_world.inverted() @ Vector(h['elbow'])))
            hand = M.Hand(h['side'], f"hand_{h['side'].lower()}", parent, cup=h.get('cup', 0.25))
            hand.place(h['at'], h['up'], h['back'])
            for axis, deg in h.get('turn', ()):
                hand.turn(axis, deg)
            hand.thumb['roll'] = h.get('roll', -70)
            hand.hug_deg = 0
            if h.get('open'):
                hand.fingers = [list(f) for f in h['open']]
                hand.thumb.update(yaw=55, pitch=-10, a=[5.0, 5.0])
            else:
                obst = M.Obstacles(gun + [o for other in made for o in other.objects], parent if h.get('own_space') else root)
                if h.get('hug', 0):
                    hand.hug(obst, h.get('gap', -0.0008), h['hug'])
                else:
                    hand.press(obst, h.get('gap', -0.0008))
                hand.grip(obst, thumb=h.get('thumb'), thumb_dir=h.get('thumb_dir'), top=h.get('top'))
            hand.build(h['elbow'], seed=k + 1)
            made.append(hand)
        return made

    # Frame by frame changes for some ways of moving (see KEYS): parts hidden or shown (the thrown
    # item gone once thrown), the right hand open, the left hand on another part, a puff of breath.
    FRAME_OPTS = {
        'rock': {'fire1': dict(hide=['thrown'], open=True), 'aimfire': dict(hide=['thrown'], open=True, centre=False)},
        'javelin': {'fire1': dict(hide=['thrown'], open=True), 'aimfire': dict(hide=['thrown'], open=True, centre=False)},
        'star': {'fire1': dict(hide=['thrown']), 'aimfire': dict(hide=['thrown'], centre=False)},
        'darts': {'fire1': dict(hide=['thrown']), 'aimfire': dict(hide=['thrown'], centre=False)},
        'blow': {
            'fire1': dict(fx='puff'), 'aimfire': dict(fx='puff'),
            'reload1': dict(show=['new_dart'], move=[('new_dart', (0, 0, -0.035))],
                            left=dict(parent='new_dart', at=(0, 0, -0.07), up=(0, 0, 1), back=(-1, -0.15, 0), thumb='fist', cup=0.3)),
            'reload2': dict(show=['new_dart'], move=[('new_dart', (0, 0, 0.045))],
                            left=dict(parent='new_dart', at=(0, 0, -0.07), up=(0, 0, 1), back=(-1, -0.15, 0), thumb='fist', cup=0.3)),
        },
    }

    def puff(parent, loc, size, name='puff'):
        """A small, pale puff of breath."""
        import random
        rnd = random.Random(7)
        m = mat('arm_puff', (0.75, 0.76, 0.78), 0.0, 1.0)
        for k in range(6):
            a = k / 6 * math.tau
            ball(parent, size * rnd.uniform(0.3, 0.5), (math.cos(a) * size * 0.5, math.sin(a) * size * 0.5, size * rnd.uniform(0.2, 0.9)), m=m, name=f'{name}{k}')

    def melee_frame(wid, frame):
        spec = ARMS[wid]
        moves = spec.get('moves', spec['style'])
        key = spec.get('keys', {}).get(frame) or KEYS[moves][frame]
        if moves == 'heavy' and frame == 'idle' and spec.get('two', 0) < -0.2:
            key = POLE_IDLE
        opts = FRAME_OPTS.get(moves, {}).get(frame, {})
        hand, handle, edge, elbow = key[:4]
        cam = start_view()
        k = MELEE_SCALE
        holder = empty('holder', None)
        holder.scale = (k, k, k)
        root = empty('gun', holder)
        CUR['frame'] = frame
        parts = BUILD[wid](root) or {}
        CUR['frame'] = None
        parts['_spec'] = spec
        parts['_rest'] = {n: (v.location.copy(), v.rotation_euler.copy()) for n, v in parts.items() if isinstance(v, bpy.types.Object)}
        for n in spec.get('sometimes', ()):
            M.show_part(parts[n], n in opts.get('show', ()))
        for n in opts.get('hide', ()):
            M.show_part(parts[n], False)
        for n, off in opts.get('move', ()):
            parts[n].location = parts['_rest'][n][0] + Vector(off)
        root.location = Vector(hand) / k
        root.rotation_euler = Euler([R(a) for a in M.orient(handle, edge)], 'XYZ')
        if spec.get('pre'):
            spec['pre'](root, parts, frame)
        aim = frame in ('aim', 'aimfire')
        if aim and opts.get('centre', True):
            # Raised and centred: the weapon's tip straight ahead, on the aim point.
            bpy.context.view_layer.update()
            tipw = root.matrix_world @ Vector(parts['muzzle'])
            root.location = (Vector(hand) - Vector((tipw.x, 0, tipw.z + 0.004 * tipw.y))) / k
        right = dict(side='R', hug=0, at=(0, 0, 0), up=(0, 0, 1), back=(1, -0.15, 0), elbow=elbow, view_elbow=True, thumb='fist', cup=0.35)
        right.update(spec.get('hold', {}))
        if opts.get('open'):
            right['open'] = OPEN_HAND
        holds = [right]
        if spec.get('two') or spec.get('hold2'):
            left = dict(side='L', hug=0, at=(0, 0, spec.get('two', 0)), up=(0, 0, 1), back=(-1, -0.15, 0), elbow=key[4], view_elbow=True, thumb='fist', cup=0.35)
            left.update(spec.get('hold2', {}))
            if moves == 'heavy' and frame == 'fire4' and spec.get('two', 0) < -0.15:
                left['at'] = (0, 0, -0.13)  # the follow-through: the hands slide together
            left.update(opts.get('left', {}))
            holds.append(left)
        elif opts.get('second'):
            holds.append(dict(opts['second'], elbow=key[4], view_elbow=True))
        ignore = [o for o in root.children_recursive if not o.hide_render and any(t in o.name for t in spec.get('grip_ignore', ()))]
        for o in ignore:
            o.hide_render = True
        hands(wid, root, parts, holds)
        for o in ignore:
            o.hide_render = False
        if opts.get('fx') == 'puff':
            puff(root, tuple(Vector(parts['muzzle']) + Vector((0, 0, 0.01))), 0.03)
        if spec.get('fx'):
            spec['fx'](root, parts, frame)
        bpy.context.view_layer.update()
        tip = M.project(cam, root.matrix_world @ Vector(parts.get('muzzle', (0, 0, 0.3))))
        M.render_with_ids(os.path.join(OUT, f'view_{wid}_{frame}.png'))
        info = {'muzzle': tip}
        if aim:
            info['aim'] = [0.5, 0.5]
        return info

    # ----------------------------------------------------------------- energy and magic effects
    FX_COLOURS = {
        # name: (glow colour, core colour)
        'cyan': ((0.25, 0.75, 1.0), (0.85, 0.97, 1.0)),
        'blue': ((0.2, 0.45, 1.0), (0.8, 0.9, 1.0)),
        'red': ((1.0, 0.12, 0.06), (1.0, 0.75, 0.65)),
        'green': ((0.3, 1.0, 0.25), (0.85, 1.0, 0.8)),
        'toxic': ((0.55, 1.0, 0.1), (0.9, 1.0, 0.7)),
        'orange': ((1.0, 0.42, 0.06), (1.0, 0.88, 0.6)),
        'violet': ((0.62, 0.3, 1.0), (0.92, 0.85, 1.0)),
        'magenta': ((1.0, 0.2, 0.75), (1.0, 0.85, 0.95)),
        'ice': ((0.55, 0.85, 1.0), (0.95, 1.0, 1.0)),
        'gold': ((1.0, 0.72, 0.25), (1.0, 0.95, 0.8)),
        'white': ((0.9, 0.92, 1.0), (1.0, 1.0, 1.0)),
        'blood': ((0.85, 0.02, 0.05), (1.0, 0.5, 0.45)),
        'soul': ((0.35, 1.0, 0.75), (0.85, 1.0, 0.95)),
    }

    def glow(c, strength=4.0, tag=''):
        """A glowing material of one of the FX_COLOURS (its strength changes per frame: see set_glow)."""
        col = FX_COLOURS[c][0]
        # The view transform is 'Standard': a strong emission clips to white. Kept just over 1 so the
        # colour shows; the strength asked for only nudges it.
        return mat(f'arm_glow_{c}{tag}', col, 0.0, 0.35, emit=col, strength=0.75 + 0.15 * strength)

    def core(c, strength=9.0):
        col = FX_COLOURS[c][1]
        return mat(f'arm_core_{c}', col, 0.0, 0.5, emit=col, strength=strength)

    GLOW_REST = {}

    def set_glow(names, k):
        """Scale the emission of the named materials (k = 1: as built)."""
        for nm in names:
            if nm not in M.MATS:
                continue
            node = next(n for n in M.MATS[nm].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            inp = M._input(node, 'Emission Strength')
            GLOW_REST.setdefault(nm, inp.default_value)
            inp.default_value = GLOW_REST[nm] * k

    def spark(parent, loc, size, c, points=7, name='spark'):
        """A burst of light seen from any side: three crossed stars round a hot core."""
        root = empty(name, parent, loc)
        m, cm = glow(c, 6.0, '_fx'), core(c)
        pts = [(math.cos(i / (points * 2) * math.tau) * (size if i % 2 == 0 else size * 0.36),
                math.sin(i / (points * 2) * math.tau) * (size if i % 2 == 0 else size * 0.36)) for i in range(points * 2)]
        for k, rot in enumerate(((0, 0, 0), (0, 0, 90), (0, 90, 0))):
            prism(root, pts, 0.002, rot=rot, m=m, bev=0, name=f'{name}_star{k}')
        ball(root, size * 0.34, (0, 0, 0), m=cm, name=f'{name}_core')
        return root

    def motes(parent, centre, r, n, c, size=0.006, seed=1, name='mote'):
        import random
        rnd = random.Random(seed)
        for k in range(n):
            d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.6, 1))).normalized()
            ball(parent, size * rnd.uniform(0.6, 1.2), tuple(Vector(centre) + d * r * rnd.uniform(0.7, 1.1)), m=core(c), name=f'{name}{k}')

    # ----------------------------------------------------------------- magic (held like melee weapons)
    # Staffs and wands use the melee hand, built the same way (handle along Z, the right hand's
    # grip at the origin, the head up). Their glowing materials brighten as they cast.
    KEYS['cast'] = {
        'idle': ((0.2, 0.4, -0.17), (-0.24, 0.44, 0.86), (-1, 0.1, 0.1), (0.34, 0.16, -0.44)),
        'fire1': ((0.13, 0.46, -0.12), (-0.28, 0.75, 0.6), (-1, 0.1, 0.1), (0.3, 0.22, -0.4)),
        'fire2': ((0.16, 0.42, -0.15), (-0.26, 0.6, 0.75), (-1, 0.1, 0.1), (0.32, 0.18, -0.42)),
        'reload1': ((0.22, 0.34, -0.2), (-0.1, 0.3, 0.95), (-1, 0.1, 0.1), (0.36, 0.1, -0.44)),
        'reload2': ((0.17, 0.38, -0.12), (-0.2, 0.35, 0.92), (-1, 0.1, 0.1), (0.34, 0.14, -0.4)),
        'aim': ((0.11, 0.36, -0.15), (-0.3, 0.88, 0.37), (-1, 0, 0), (0.3, 0.1, -0.42)),
        'aimfire': ((0.1, 0.34, -0.14), (-0.3, 0.86, 0.42), (-1, 0, 0), (0.3, 0.08, -0.42)),
    }
    KEYS['wand'] = {
        'idle': ((0.17, 0.3, -0.15), (-0.32, 0.62, 0.72), (-1, 0.1, 0.1), (0.32, 0.1, -0.4)),
        'fire1': ((0.1, 0.38, -0.1), (-0.3, 0.9, 0.3), (-1, 0, 0.1), (0.28, 0.16, -0.36)),
        'fire2': ((0.13, 0.35, -0.12), (-0.3, 0.8, 0.5), (-1, 0, 0.1), (0.3, 0.14, -0.38)),
        'reload1': ((0.2, 0.27, -0.15), (-0.05, 0.25, 0.97), (-1, 0.1, 0.0), (0.36, 0.06, -0.38)),
        'reload2': ((0.17, 0.3, -0.1), (-0.2, 0.3, 0.93), (-1, 0.1, 0.0), (0.34, 0.08, -0.36)),
        'aim': ((0.09, 0.3, -0.12), (-0.28, 0.93, 0.25), (-1, 0, 0), (0.28, 0.08, -0.38)),
        'aimfire': ((0.085, 0.29, -0.115), (-0.28, 0.9, 0.33), (-1, 0, 0), (0.28, 0.06, -0.38)),
    }
    CAST_GLOW = {'idle': 1.0, 'fire1': 3.2, 'fire2': 1.8, 'reload1': 0.15, 'reload2': 1.6, 'aim': 1.0, 'aimfire': 3.2}

    def cast_fx(root, parts, frame):
        spec = parts['_spec']
        set_glow(parts.get('glows', ()), CAST_GLOW.get(frame, 1.0))
        head, c = Vector(parts['head']), parts['colour']
        size = parts.get('spark', 0.05)
        if frame in ('fire1', 'aimfire'):
            spark(root, tuple(head + Vector((0, 0.01, 0.02))), size, c, name='burst')
        elif frame == 'fire2':
            spark(root, tuple(head + Vector((0, 0.02, 0.03))), size * 0.6, c, points=5, name='burst')
        elif frame == 'reload2':
            motes(root, head, parts.get('mote_r', 0.05), 9, c, seed=len(spec['name']))
        if parts.get('light'):
            k = CAST_GLOW.get(frame, 1.0)
            M.point_light('head_light', root, tuple(head + Vector((0, 0.03, 0))), parts['light'] * k, FX_COLOURS[c][0], radius=0.02)

    # ----------------------------------------------------------------- guns
    # A gun is built over one of the existing weapons' layouts (its `rig`): the grip, trigger,
    # fore-grip and moving parts sit where that weapon has them, so the existing weapon's view,
    # hands, firing kick, reload frames and sight picture fit it (models.py VIEW, HOLDS, FRAMES,
    # RELOADS, AIM). A builder names the parts the rig's reloads move ('slide', 'pump', 'mag_base',
    # 'magazine', 'cell', 'drum', 'bolt', 'cylinder', 'warhead'...) and returns 'rear' and 'sight'
    # (points on its centre line) for the sight picture, 'glows' (its glowing materials' names)
    # and 'colour' (FX_COLOURS) for its muzzle flash.
    AIM_EXTRA = {
        'sniper': dict(eye=0.16, elbows=((0.22, -0.02, -0.3), (-0.16, 0.16, -0.32)), kick=((0, -0.016, 0.006), (3, 0, 0))),
        'minigun': dict(eye=0.3, elbows=((0.24, -0.12, -0.42), (-0.24, -0.06, -0.3)), kick=((0, -0.01, 0.003), (1, 0, 0))),
    }
    FIRE_GLOW = {'fire1': 2.6, 'fire2': 1.8, 'fire3': 1.3, 'aimfire': 2.6}

    def my_aim_at(rig, holder, parts):
        a = M.AIM.get(rig) or AIM_EXTRA[rig]
        S = Vector(M.VIEW_SCALE.get(rig, (1, 1, 1)))
        r, f = Vector(parts['rear']) * S, Vector(parts['sight']) * S
        v = f - r
        holder.rotation_euler = Euler((-math.atan2(v.z, v.y), 0, 0), 'XYZ')
        holder.location = Vector((0, a['eye'], 0)) - holder.rotation_euler.to_matrix() @ r
        bpy.context.view_layer.update()
        parts['_aim_point'] = holder.matrix_world @ Vector(parts['sight'])

    def no_glow(special):
        """The existing weapons' frame changes without their own 'glow' ones (their materials are not ours)."""
        if not special:
            return None
        items = [special] if isinstance(special[0], str) else list(special)
        items = [s for s in items if s[0] != 'glow']
        return items or None

    def gun_frame(wid, frame):
        spec = ARMS[wid]
        rig = spec['rig']
        cam = start_view()
        aim = frame in ('aim', 'aimfire')
        loc, rot = M.VIEW[rig]
        holder = empty('holder', None, loc, rot)
        holder.scale = M.VIEW_SCALE.get(rig, (1, 1, 1))
        root = empty('gun', holder)
        parts = BUILD[wid](root)
        parts['_spec'] = spec
        M.view_parts(rig, root, parts)
        custom = CUSTOM_RELOADS.get(spec.get('reloads'))
        reload = frame.startswith('reload')
        if reload and not custom:
            M.reload_parts(rig, root, parts)
            if wid in RELOAD_HOOKS:
                RELOAD_HOOKS[wid](root, parts)
            if parts.get('mag_colours') and 'mag' in parts:
                recolour(parts['mag'], parts['mag_colours'])
        parts['_rest'] = {k: (v.location.copy(), v.rotation_euler.copy()) for k, v in parts.items() if isinstance(v, bpy.types.Object)}
        parts['_hidden'] = []
        for k in M.SOMETIMES:
            if k in parts:
                M.show_part(parts[k], False)
        holds, special, off, drot = None, None, (0, 0, 0), (0, 0, 0)
        if aim:
            a = M.AIM.get(rig) or AIM_EXTRA[rig]
            my_aim_at(rig, holder, parts)
            changes = a.get('holds') or [None] * len(a['elbows'])
            holds = [dict(h, **(c or {}), elbow=e, view_elbow=True) for h, e, c in zip(M.HOLDS[rig], a['elbows'], changes)]
            if frame == 'aimfire':
                off, drot = a['kick']
                special = no_glow(a.get('special'))
        elif reload:
            k = int(frame[len('reload'):]) - 1
            fr = custom[k] if custom else M.RELOADS[rig][k]
            off, drot, special = fr['off'], fr['rot'], no_glow(fr.get('set'))
            holds = fr.get('holds')
            if holds is None and fr.get('elbows'):
                holds = [dict(h, view_elbow=True, elbow=e) for h, e in zip(M.HOLDS[rig], fr['elbows'])]
        else:
            off, drot, _, special = M.FRAMES[rig][frame]
            special = no_glow(special)
        root.location = off
        root.rotation_euler = Euler([R(a) for a in drot], 'XYZ')
        M.pose_parts(parts, special)
        M.add_hands(rig, root, parts, holds)
        # The muzzle flash in the weapon's own colour, its glowing parts brighter as it fires.
        glows = parts.get('glows', ())
        flash = True if frame == 'aimfire' else (M.FRAMES[rig][frame][2] if frame.startswith('fire') else False)
        if frame in FIRE_GLOW:
            set_glow(glows, FIRE_GLOW[frame])
            c = parts.get('colour', 'cyan')
            size = parts.get('flash', 0.05) * (0.7 if flash == 'alt' else 1.0)
            m, cm = glow(c, 6.0, '_fx'), core(c)
            for i, mz in enumerate(parts.get('muzzles', [parts['muzzle']])):
                if not flash or (flash == 'alt' and not parts.get('flash2', True)):
                    break
                if aim:
                    M.flash_burst(root, mz, size, name=f'flash{i}', m=m, core=cm)
                else:
                    M.flash_star(root, mz, size, (0, 25 * (flash == 'alt'), 0), name=f'flash{i}', m=m, core=cm)
        elif reload:
            set_glow(glows, 0.15 if frame == 'reload1' else 0.6)
        else:
            set_glow(glows, 1.0)
        if spec.get('fx'):
            spec['fx'](root, parts, frame)
        bpy.context.view_layer.update()
        info = {'muzzle': M.project(cam, root.matrix_world @ Vector(parts['muzzle']))}
        if aim:
            info['aim'] = M.project(cam, parts['_aim_point'])
        M.render_with_ids(os.path.join(OUT, f'view_{wid}_{frame}.png'))
        return info

    # ----------------------------------------------------------------- gun materials
    PANEL_LIGHT = lambda: mat('arm_panel_light', (0.56, 0.58, 0.6), 0.1, 0.42)
    PANEL_MID = lambda: mat('arm_panel_mid', (0.2, 0.21, 0.23), 0.4, 0.45)
    PANEL_DARK = lambda: mat('arm_panel_dark', (0.04, 0.043, 0.05), 0.5, 0.4)
    ORANGE = lambda: mat('arm_orange', (0.85, 0.3, 0.03), 0.0, 0.45)
    YELLOW = lambda: mat('arm_yellow', (0.85, 0.6, 0.04), 0.0, 0.45)
    COPPER = lambda: mat('arm_copper', (0.72, 0.32, 0.12), 1.0, 0.3)
    ALU = lambda: mat('arm_alu', (0.5, 0.52, 0.55), 1.0, 0.32)
    LENS = lambda: mat('arm_lens', (0.05, 0.08, 0.1), 0.3, 0.05)
    CHITIN = lambda: mat('arm_chitin', (0.09, 0.12, 0.07), 0.2, 0.3)
    CHITIN_PALE = lambda: mat('arm_chitin_pale', (0.32, 0.34, 0.2), 0.1, 0.35)
    FLESH = lambda: mat('arm_flesh', (0.3, 0.07, 0.08), 0.0, 0.35)
    FROST = lambda: mat('arm_frost', (0.7, 0.8, 0.88), 0.0, 0.35)
    BONE = lambda: mat('arm_bone', (0.72, 0.66, 0.52), 0.0, 0.5)
    STONE = lambda: mat('arm_stone', (0.3, 0.29, 0.26), 0.0, 0.8)
    JADE = lambda: mat('arm_jade', (0.08, 0.35, 0.22), 0.2, 0.25)

    PISTOL_GRIP = [(-0.03, 0.022), (0.01, 0.022), (0.0, -0.07), (-0.045, -0.075)]
    RIFLE_GRIP = [(-0.03, 0.005), (0.005, 0.005), (-0.01, -0.08), (-0.045, -0.085)]
    SMG_GRIP = [(-0.035, 0.012), (0.0, 0.012), (-0.012, -0.075), (-0.046, -0.08)]
    PLASMA_GRIP = [(-0.035, -0.005), (0.0, -0.005), (-0.012, -0.085), (-0.046, -0.09)]

    def recolour(part, table):
        """Give a part's pieces new materials by the start of their names (for the rigs' reload parts)."""
        for ob in [part] + list(part.children_recursive):
            if ob.type != 'MESH':
                continue
            for start, m in table.items():
                if ob.name.startswith(start):
                    ob.data.materials.clear()
                    ob.data.materials.append(m())

    def pistol_mag_hook(body, round_m):
        return lambda root, parts: recolour(parts['mag'], {'mag_body': body, 'mag_round': round_m})

    def sights(parent, rear, front, m, ear=0.006, gap=0.007, dot=None):
        """A notch rear sight (its notch's floor at rear) and a front post (its top at front)."""
        y, z = rear[1], rear[2]
        box(parent, (gap + ear * 2, 0.01, 0.006), (0, y, z - 0.006), m=m(), bev=0.001, name='rear_base')
        for s in (-1, 1):
            box(parent, (ear, 0.01, 0.012), (s * (gap + ear) / 2, y, z), m=m(), bev=0.001, name=f'rear_ear{s}')
        box(parent, (0.004, 0.008, 0.014), (0, front[1], front[2] - 0.007), m=m(), bev=0.0008, name='front_post')
        if dot:
            ball(parent, 0.0022, front, scale=(1, 0.5, 1), m=dot(), name='front_dot')

    # ---- pistols (models.py's pistol layout: grip, trigger and magazine base where it has them)

    def build_scifi_pistol(root):
        slide = empty('slide', root)
        prism(slide, [(-0.042, 0.042), (0.15, 0.042), (0.172, 0.05), (0.172, 0.066), (0.14, 0.074), (-0.03, 0.074), (-0.046, 0.064)], 0.028,
              m=PANEL_LIGHT(), bev=0.003, name='slide_body')
        for s in (-1, 1):
            box(slide, (0.0016, 0.11, 0.005), (s * 0.0142, 0.06, 0.058), m=glow('cyan', 3.0), bev=0, name=f'strip{s}')
            box(slide, (0.0016, 0.03, 0.012), (s * 0.0142, -0.025, 0.058), m=PANEL_DARK(), bev=0, name=f'grip_panel{s}')
        sights(slide, (0, -0.03, 0.083), (0, 0.15, 0.083), PANEL_DARK, dot=lambda: glow('cyan', 3.0))
        cyl(root, 0.011, 0.02, (0, 0.17, 0.057), m=PANEL_DARK(), seg=18, bev=0.002, name='emitter', axis='Y')
        cyl(root, 0.0072, 0.004, (0, 0.181, 0.057), m=glow('cyan', 3.0), seg=16, name='emitter_glow', axis='Y')
        prism(root, [(-0.03, 0.042), (0.13, 0.042), (0.15, 0.03), (0.15, 0.016), (0.05, 0.016), (0.01, 0.02), (-0.03, 0.022)], 0.024, m=PANEL_DARK(),
              bev=0.003, name='frame')
        prism(root, PISTOL_GRIP, 0.028, m=PANEL_DARK(), bev=0.004, name='grip')
        prism(root, [(-0.026, 0.012), (0.004, 0.012), (-0.004, -0.06), (-0.04, -0.064)], 0.0292, m=PANEL_MID(), bev=0.002, name='grip_panel')
        box(root, (0.03, 0.05, 0.01), (0, -0.022, -0.076), (-12, 0, 0), PANEL_LIGHT(), bev=0.003, name='mag_base')
        return {'mag_colours': {'mag_body': PANEL_DARK, 'mag_round': lambda: glow('cyan', 3.0)}, 'muzzle': (0, 0.184, 0.057), 'slide': slide, 'rear': (0, -0.03, 0.083), 'sight': (0, 0.15, 0.083), 'glows': ['arm_glow_cyan'],
                'colour': 'cyan', 'flash': 0.045}

    def build_energy_pistol(root):
        slide = empty('slide', root)
        cyl(slide, 0.021, 0.17, (0, 0.04, 0.058), m=PANEL_MID(), seg=22, bev=0.004, name='housing', axis='Y')
        cyl(slide, 0.0215, 0.03, (0, -0.045, 0.058), m=PANEL_DARK(), r2=0.018, seg=22, bev=0.003, name='back_cap', axis='Y')
        cyl(slide, 0.0095, 0.09, (0, 0.03, 0.086), m=glow('green', 3.5), seg=16, name='cell', axis='Y')
        for y in (-0.018, 0.078):
            cyl(slide, 0.0115, 0.014, (0, y, 0.086), m=PANEL_DARK(), seg=16, bev=0.002, name=f'cell_cap{y}', axis='Y')
        sights(slide, (0, -0.03, 0.1), (0, 0.12, 0.1), PANEL_DARK, dot=lambda: glow('green', 3.5))
        box(slide, (0.008, 0.11, 0.016), (0, 0.06, 0.084), m=PANEL_DARK(), bev=0.002, name='sight_rail')
        for i, y in enumerate((0.135, 0.152, 0.169)):
            M.torus(root, 0.017 - i * 0.002, 0.0035, (0, y, 0.058), (90, 0, 0), m=COPPER(), seg=24, seg2=8, name=f'coil{i}')
        cyl(root, 0.0085, 0.07, (0, 0.15, 0.058), m=glow('green', 3.5), seg=14, name='core', axis='Y')
        box(root, (0.024, 0.15, 0.022), (0, 0.065, 0.03), m=PANEL_DARK(), bev=0.003, name='frame')
        prism(root, PISTOL_GRIP, 0.028, m=PANEL_MID(), bev=0.004, name='grip')
        box(root, (0.03, 0.05, 0.01), (0, -0.022, -0.076), (-12, 0, 0), PANEL_DARK(), bev=0.003, name='mag_base')
        return {'mag_colours': {'mag_body': PANEL_DARK, 'mag_round': lambda: glow('green', 3.5)}, 'muzzle': (0, 0.19, 0.058), 'slide': slide, 'rear': (0, -0.03, 0.1), 'sight': (0, 0.12, 0.1), 'glows': ['arm_glow_green'],
                'colour': 'green', 'flash': 0.05}

    def build_laser_pistol(root):
        slide = empty('slide', root)
        box(slide, (0.024, 0.2, 0.028), (0, 0.06, 0.057), m=PANEL_DARK(), bev=0.003, name='housing')
        for i in range(6):
            box(slide, (0.034, 0.005, 0.03), (0, 0.06 + i * 0.012, 0.057), m=PANEL_MID(), bev=0.001, name=f'fin{i}')
        box(slide, (0.025, 0.04, 0.01), (0, -0.012, 0.072), m=glow('red', 3.0), bev=0.001, name='crystal_window')
        sights(slide, (0, -0.035, 0.083), (0, 0.15, 0.083), PANEL_DARK, dot=lambda: glow('red', 3.0))
        cyl(root, 0.0085, 0.06, (0, 0.19, 0.057), m=STEEL(), seg=16, bev=0.001, name='lens_barrel', axis='Y')
        cyl(root, 0.012, 0.012, (0, 0.222, 0.057), m=PANEL_DARK(), seg=18, bev=0.002, name='lens_mount', axis='Y')
        cyl(root, 0.0078, 0.003, (0, 0.229, 0.057), m=glow('red', 3.0), seg=16, name='lens', axis='Y')
        box(root, (0.024, 0.15, 0.022), (0, 0.065, 0.03), m=PANEL_LIGHT(), bev=0.003, name='frame')
        prism(root, PISTOL_GRIP, 0.028, m=PANEL_LIGHT(), bev=0.004, name='grip')
        prism(root, [(-0.026, 0.012), (0.004, 0.012), (-0.004, -0.06), (-0.04, -0.064)], 0.0292, m=PANEL_DARK(), bev=0.002, name='grip_panel')
        box(root, (0.03, 0.05, 0.01), (0, -0.022, -0.076), (-12, 0, 0), PANEL_DARK(), bev=0.003, name='mag_base')
        return {'mag_colours': {'mag_body': PANEL_DARK, 'mag_round': lambda: glow('red', 3.0)}, 'muzzle': (0, 0.232, 0.057), 'slide': slide, 'rear': (0, -0.035, 0.083), 'sight': (0, 0.15, 0.083), 'glows': ['arm_glow_red'],
                'colour': 'red', 'flash': 0.04}

    def build_relic_weapon(root):
        slide = empty('slide', root)
        prism(slide, [(-0.04, 0.042), (0.12, 0.042), (0.14, 0.058), (0.12, 0.074), (-0.04, 0.074)], 0.03, m=GOLD(), bev=0.003, name='body')
        disc = empty('disc', slide, (0, 0.03, 0.058))
        cyl(disc, 0.04, 0.008, (0, 0, 0), m=GOLD(), seg=32, bev=0.002, name='sun_disc', axis='X')
        for k in range(12):
            a = k / 12 * math.tau
            M.flat(prism(disc, [(math.cos(a) * 0.038 - math.sin(a) * 0.006, math.sin(a) * 0.038 + math.cos(a) * 0.006),
                                (math.cos(a) * 0.056, math.sin(a) * 0.056),
                                (math.cos(a) * 0.038 + math.sin(a) * 0.006, math.sin(a) * 0.038 - math.cos(a) * 0.006)], 0.006, m=GOLD(), bev=0, name=f'ray{k}'))
        cyl(disc, 0.016, 0.012, (0, 0, 0), m=glow('gold', 3.5), seg=20, name='sun_core', axis='X')
        sights(slide, (0, -0.03, 0.083), (0, 0.12, 0.083), BRONZE, dot=lambda: glow('gold', 3.5))
        cyl(root, 0.013, 0.05, (0, 0.16, 0.058), m=JADE(), r2=0.009, seg=8, name='snout', axis='Y')
        cyl(root, 0.0075, 0.004, (0, 0.186, 0.058), m=glow('gold', 3.5), seg=12, name='mouth', axis='Y')
        box(root, (0.024, 0.15, 0.022), (0, 0.065, 0.03), m=STONE(), bev=0.003, name='frame')
        prism(root, PISTOL_GRIP, 0.028, m=JADE(), bev=0.004, name='grip')
        for k in range(3):
            box(root, (0.0295, 0.03, 0.004), (0, -0.016 - k * 0.004, -0.01 - k * 0.022), (-12, 0, 0), GOLD(), bev=0.001, name=f'grip_band{k}')
        box(root, (0.03, 0.05, 0.01), (0, -0.022, -0.076), (-12, 0, 0), GOLD(), bev=0.003, name='mag_base')
        return {'mag_colours': {'mag_body': GOLD, 'mag_round': lambda: glow('gold', 3.5)}, 'muzzle': (0, 0.19, 0.058), 'slide': slide, 'rear': (0, -0.03, 0.083), 'sight': (0, 0.12, 0.083), 'glows': ['arm_glow_gold'],
                'colour': 'gold', 'flash': 0.05}

    # ---- the revolver layout (models.py's magnum)

    def build_cursed_revolver(root):
        frame = [(-0.045, 0.022), (-0.04, 0.046), (-0.026, 0.062), (0.066, 0.066), (0.072, 0.046), (0.07, 0.012), (0.04, 0.006), (0.006, 0.004),
                 (-0.02, 0.004), (-0.03, -0.002)]
        prism(root, frame, 0.026, m=BLACKENED(), bev=0.003, name='frame')
        cylinder = empty('cylinder', root, (0, 0.035, 0.0375))
        cyl(cylinder, 0.024, 0.046, (0, 0, 0), m=IRON(), seg=30, bev=0.002, name='cylinder_body')
        for k in range(6):
            a = R(90 + k * 60)
            cyl(cylinder, 0.0062, 0.003, (math.cos(a) * 0.0145, 0.0225, math.sin(a) * 0.0145), m=glow('soul', 4.0), seg=12, name=f'chamber{k}')
            a = R(120 + k * 60)
            box(cylinder, (0.004, 0.03, 0.0075), (math.cos(a) * 0.0232, 0, math.sin(a) * 0.0232), (0, -math.degrees(a), 0), BONE(), bev=0.0015, name=f'flute{k}')
        cyl(root, 0.0118, 0.18, (0, 0.156, 0.052), m=BLACKENED(), seg=8, name='barrel', axis='Y')
        for i in range(4):
            M.flat(cyl(root, 0.0135, 0.008, (0, 0.09 + i * 0.045, 0.052), m=IRON(), seg=8, name=f'thorn_ring{i}', axis='Y'))
            for s in (-1, 1):
                rod(root, (s * 0.012, 0.09 + i * 0.045, 0.058), (s * 0.02, 0.1 + i * 0.045, 0.068), 0.0026, m=IRON(), r2=0.0003, seg=5, name=f'thorn{i}{s}')
        cyl(root, 0.0075, 0.004, (0, 0.2465, 0.052), m=glow('soul', 4.0), seg=14, name='bore_glow', axis='Y')
        box(root, (0.019, 0.176, 0.024), (0, 0.155, 0.034), m=BLACKENED(), bev=0.004, name='underlug')
        prism(root, [(0.212, 0.064), (0.24, 0.064), (0.239, 0.08), (0.229, 0.08)], 0.0055, m=BONE(), bev=0.0006, name='front_sight')
        M.notch_sight(root, -0.014, 0.066, 0.08, gap=0.0062, ear=0.0068, m=IRON())
        prism(root, [(-0.045, 0.03), (-0.036, 0.034), (-0.042, 0.058), (-0.056, 0.064), (-0.06, 0.058), (-0.05, 0.05)], 0.009, m=IRON(), bev=0.001, name='hammer')
        grip = [(-0.032, 0.004), (0.004, 0.004), (0.008, -0.016), (-0.002, -0.06), (-0.008, -0.088), (-0.046, -0.092), (-0.056, -0.072), (-0.05, -0.03),
                (-0.047, 0.016)]
        prism(root, grip, 0.033, m=BONE(), bev=0.007, name='grip')
        ball(root, 0.012, (0, -0.03, -0.092), scale=(1.2, 1, 0.8), m=IRON(), name='skull_cap')
        return {'muzzle': (0, 0.25, 0.052), 'cylinder': cylinder, 'rear': (0, -0.014, 0.08), 'sight': (0, 0.2295, 0.08), 'glows': ['arm_glow_soul'],
                'colour': 'soul', 'flash': 0.06}

    # ---- the shotgun layout (pump at the same place)

    def build_scifi_shotgun(root):
        prism(root, [(-0.1, 0.0), (0.1, 0.0), (0.12, 0.03), (0.12, 0.072), (-0.06, 0.072), (-0.1, 0.05)], 0.042, m=PANEL_MID(), bev=0.005, name='receiver')
        for s in (-1, 1):
            box(root, (0.002, 0.12, 0.01), (s * 0.021, 0.0, 0.048), m=ORANGE(), bev=0, name=f'stripe{s}')
            for i in range(4):
                box(root, (0.002, 0.008, 0.008), (s * 0.0215, -0.04 + i * 0.016, 0.026), m=glow('orange', 3.0), bev=0, name=f'shell_light{s}{i}')
        box(root, (0.04, 0.38, 0.042), (0, 0.42, 0.046), m=PANEL_DARK(), bev=0.005, name='shroud')
        for i in range(6):
            box(root, (0.026, 0.024, 0.004), (0, 0.3 + i * 0.045, 0.067), m=BORE(), bev=0, name=f'vent{i}')
        box(root, (0.05, 0.05, 0.056), (0, 0.63, 0.043), m=PANEL_MID(), bev=0.006, name='muzzle_block')
        for x in (-0.012, 0.012):
            cyl(root, 0.008, 0.004, (x, 0.6555, 0.05), m=BORE(), seg=14, name=f'bore{x}', axis='Y')
        cyl(root, 0.006, 0.004, (0, 0.6555, 0.033), m=BORE(), seg=14, name='bore_low', axis='Y')
        cyl(root, 0.0125, 0.42, (0, 0.3, 0.008), m=PANEL_DARK(), seg=18, name='mag_tube', axis='Y')
        pump = empty('pump', root)
        box(pump, (0.048, 0.15, 0.042), (0, 0.24, 0.012), m=PANEL_LIGHT(), bev=0.008, name='forend')
        for i in range(5):
            box(pump, (0.05, 0.008, 0.03), (0, 0.185 + i * 0.026, 0.0), m=PANEL_DARK(), bev=0.002, name=f'forend_rib{i}')
        prism(root, [(-0.1, 0.05), (-0.09, 0.0), (-0.12, -0.05), (-0.17, -0.07), (-0.42, -0.06), (-0.42, 0.05)], 0.036, m=PANEL_DARK(), bev=0.006, name='stock')
        box(root, (0.0362, 0.18, 0.012), (0, -0.3, 0.03), m=ORANGE(), bev=0.002, name='stock_stripe')
        box(root, (0.038, 0.02, 0.12), (0, -0.43, -0.005), m=RUBBER(), bev=0.004, name='butt_pad')
        sights(root, (0, -0.06, 0.084), (0, 0.6, 0.084), PANEL_DARK, dot=lambda: glow('orange', 3.0))
        box(root, (0.008, 0.66, 0.008), (0, 0.27, 0.072), m=PANEL_DARK(), bev=0.001, name='rib')
        return {'muzzle': (0, 0.656, 0.045), 'pump': pump, 'rear': (0, -0.06, 0.084), 'sight': (0, 0.6, 0.084), 'glows': ['arm_glow_orange'],
                'colour': 'orange', 'flash': 0.085, 'muzzles': [(-0.012, 0.656, 0.05), (0.012, 0.656, 0.05)]}

    # ---- the submachine gun layout

    def build_scifi_smg(root):
        prism(root, [(-0.07, 0.012), (0.2, 0.012), (0.24, 0.028), (0.24, 0.058), (0.0, 0.066), (-0.07, 0.06)], 0.036, m=PANEL_LIGHT(), bev=0.004, name='receiver')
        for s in (-1, 1):
            box(root, (0.002, 0.09, 0.008), (s * 0.0182, 0.09, 0.045), m=glow('blue', 3.0), bev=0, name=f'window{s}')
        box(root, (0.022, 0.24, 0.008), (0, 0.06, 0.068), m=PANEL_DARK(), bev=0.001, name='top_rail')
        cyl(root, 0.012, 0.07, (0, 0.27, 0.04), m=PANEL_DARK(), seg=18, bev=0.002, name='barrel', axis='Y')
        cyl(root, 0.0155, 0.02, (0, 0.3, 0.04), m=PANEL_MID(), seg=6, bev=0.002, name='muzzle_ring', axis='Y')
        cyl(root, 0.0065, 0.004, (0, 0.311, 0.04), m=glow('blue', 3.0), seg=12, name='muzzle_glow', axis='Y')
        box(root, (0.008, 0.016, 0.01), (-0.019, 0.11, 0.05), m=PANEL_DARK(), bev=0.0015, name='cocking_handle')
        box(root, (0.0345, 0.045, 0.022), (0, 0.07, 0.0), m=PANEL_DARK(), bev=0.003, name='mag_well')
        prism(root, [(0.05, 0.0), (0.088, 0.0), (0.1, -0.14), (0.062, -0.142)], 0.022, m=PANEL_DARK(), bev=0.003, name='magazine')
        box(root, (0.026, 0.044, 0.008), (0, 0.081, -0.145), (-5, 0, 0), glow('blue', 3.0), bev=0.002, name='mag_base')
        prism(root, SMG_GRIP, 0.028, m=PANEL_DARK(), bev=0.004, name='grip')
        box(root, (0.022, 0.06, 0.012), (0, 0.205, 0.019), m=PANEL_DARK(), bev=0.002, name='grip_mount')
        prism(root, [(0.183, 0.015), (0.222, 0.015), (0.218, -0.078), (0.188, -0.078)], 0.026, m=PANEL_MID(), bev=0.005, name='front_grip')
        prism(root, [(-0.07, 0.06), (-0.07, 0.02), (-0.2, 0.0), (-0.21, 0.0), (-0.21, 0.07), (-0.12, 0.07)], 0.03, m=PANEL_DARK(), bev=0.004, name='stock')
        box(root, (0.032, 0.012, 0.075), (0, -0.215, 0.035), m=RUBBER(), bev=0.003, name='butt')
        sights(root, (0, -0.05, 0.084), (0, 0.2, 0.084), PANEL_DARK, dot=lambda: glow('blue', 3.0))
        box(root, (0.006, 0.02, 0.012), (0, 0.2, 0.072), m=PANEL_DARK(), bev=0.001, name='front_base')
        return {'muzzle': (0, 0.312, 0.04), 'rear': (0, -0.05, 0.084), 'sight': (0, 0.2, 0.084), 'glows': ['arm_glow_blue'], 'colour': 'blue', 'flash': 0.045}

    def build_shock_gun(root):
        prism(root, [(-0.06, 0.012), (0.17, 0.012), (0.19, 0.03), (0.19, 0.06), (-0.06, 0.06)], 0.038, m=PANEL_DARK(), bev=0.004, name='receiver')
        for i in range(7):
            M.torus(root, 0.016, 0.0042, (0, 0.03 + i * 0.012, 0.075), (90, 0, 0), m=COPPER(), seg=20, seg2=8, name=f'coil{i}')
        cyl(root, 0.011, 0.1, (0, 0.066, 0.075), m=PANEL_MID(), seg=16, name='coil_core', axis='Y')
        ball(root, 0.014, (0, 0.13, 0.077), m=glow('violet', 4.0), name='coil_ball')
        for s in (-1, 1):
            rod(root, (s * 0.012, 0.18, 0.04), (s * 0.016, 0.28, 0.042), 0.0045, m=COPPER(), seg=10, name=f'prong{s}')
            ball(root, 0.0065, (s * 0.016, 0.282, 0.042), m=glow('violet', 4.0), name=f'electrode{s}')
        zig = [(-0.014, 0.276, 0.042), (-0.006, 0.282, 0.05), (0.0, 0.276, 0.036), (0.006, 0.284, 0.048), (0.014, 0.278, 0.042)]
        tube_along(root, zig, 0.0016, lambda: glow('violet', 4.0), seg=6, name='arc')
        box(root, (0.008, 0.016, 0.01), (-0.02, 0.11, 0.05), m=PANEL_MID(), bev=0.0015, name='cocking_handle')
        box(root, (0.0345, 0.045, 0.022), (0, 0.07, 0.0), m=PANEL_MID(), bev=0.003, name='mag_well')
        prism(root, [(0.05, 0.0), (0.088, 0.0), (0.1, -0.12), (0.062, -0.122)], 0.026, m=YELLOW(), bev=0.003, name='magazine')
        box(root, (0.028, 0.044, 0.01), (0, 0.081, -0.125), (-5, 0, 0), PANEL_DARK(), bev=0.002, name='mag_base')
        prism(root, SMG_GRIP, 0.028, m=PANEL_MID(), bev=0.004, name='grip')
        box(root, (0.022, 0.06, 0.012), (0, 0.205, 0.019), m=PANEL_DARK(), bev=0.002, name='grip_mount')
        prism(root, [(0.183, 0.015), (0.222, 0.015), (0.218, -0.078), (0.188, -0.078)], 0.026, m=PANEL_DARK(), bev=0.005, name='front_grip')
        box(root, (0.03, 0.012, 0.08), (0, -0.065, 0.03), m=RUBBER(), bev=0.003, name='butt')
        sights(root, (0, -0.045, 0.1), (0, 0.15, 0.1), PANEL_MID)
        box(root, (0.006, 0.012, 0.012), (0, 0.15, 0.088), m=PANEL_MID(), bev=0.001, name='front_base')
        return {'muzzle': (0, 0.284, 0.042), 'rear': (0, -0.045, 0.1), 'sight': (0, 0.15, 0.1), 'glows': ['arm_glow_violet'], 'colour': 'violet', 'flash': 0.05}

    def build_nail_gun(root):
        prism(root, [(-0.07, 0.012), (0.1, 0.012), (0.14, 0.03), (0.14, 0.11), (0.06, 0.12), (-0.07, 0.1)], 0.044, m=YELLOW(), bev=0.006, name='housing')
        box(root, (0.0445, 0.06, 0.03), (0, 0.06, 0.09), m=PANEL_DARK(), bev=0.004, name='cap')
        cyl(root, 0.012, 0.14, (0, 0.2, 0.04), m=PANEL_DARK(), seg=16, name='nose', axis='Y')
        cyl(root, 0.017, 0.02, (0, 0.28, 0.04), m=STEEL(), seg=18, bev=0.002, name='contact_tip', axis='Y')
        cyl(root, 0.004, 0.004, (0, 0.291, 0.04), m=BORE(), seg=10, name='mouth', axis='Y')
        cyl(root, 0.009, 0.03, (0, -0.085, 0.05), m=BRASS(), seg=14, name='air_fitting', axis='Y')
        box(root, (0.008, 0.016, 0.01), (-0.024, 0.11, 0.05), m=PANEL_DARK(), bev=0.0015, name='cocking_handle')
        box(root, (0.0345, 0.045, 0.022), (0, 0.07, 0.0), m=PANEL_DARK(), bev=0.003, name='mag_well')
        prism(root, [(0.05, 0.0), (0.088, 0.0), (0.1, -0.14), (0.062, -0.142)], 0.014, m=ALU(), bev=0.002, name='magazine')
        box(root, (0.024, 0.044, 0.008), (0, 0.081, -0.145), (-5, 0, 0), PANEL_DARK(), bev=0.002, name='mag_base')
        prism(root, SMG_GRIP, 0.028, m=RUBBER(), bev=0.004, name='grip')
        box(root, (0.022, 0.06, 0.012), (0, 0.205, 0.024), m=PANEL_DARK(), bev=0.002, name='grip_mount')
        prism(root, [(0.183, 0.015), (0.222, 0.015), (0.218, -0.078), (0.188, -0.078)], 0.026, m=RUBBER(), bev=0.005, name='front_grip')
        sights(root, (0, -0.04, 0.132), (0, 0.13, 0.132), PANEL_DARK)
        return {'muzzle': (0, 0.292, 0.04), 'rear': (0, -0.04, 0.132), 'sight': (0, 0.13, 0.132), 'glows': [], 'colour': 'orange', 'flash': 0.028}

    # ---- the rifle layout

    def rifle_body(root, shell, dark, stock=None, mag=True):
        prism(root, [(-0.08, 0.0), (0.17, 0.0), (0.18, 0.06), (0.1, 0.075), (-0.06, 0.075), (-0.08, 0.06)], 0.038, m=shell(), bev=0.005, name='receiver')
        prism(root, RIFLE_GRIP, 0.028, m=dark(), bev=0.004, name='grip')
        prism(root, stock or [(-0.08, 0.06), (-0.08, 0.01), (-0.3, -0.03), (-0.32, -0.035), (-0.32, 0.06), (-0.1, 0.07)], 0.032, m=shell(), bev=0.006, name='stock')
        box(root, (0.034, 0.016, 0.1), (0, -0.325, 0.013), m=dark(), bev=0.004, name='butt_pad')
        if mag:
            prism(root, [(0.045, 0.0), (0.09, 0.0), (0.105, -0.13), (0.06, -0.135)], 0.024, m=dark(), bev=0.003, name='magazine')

    def build_scifi_rifle(root):
        rifle_body(root, PANEL_LIGHT, PANEL_DARK)
        box(root, (0.044, 0.22, 0.052), (0, 0.29, 0.032), m=PANEL_DARK(), bev=0.007, name='handguard')
        for s in (-1, 1):
            for i in range(4):
                box(root, (0.002, 0.03, 0.008), (s * 0.0222, 0.21 + i * 0.045, 0.036), m=glow('cyan', 3.0), bev=0, name=f'vent{s}{i}')
        box(root, (0.03, 0.08, 0.02), (0, 0.0, 0.084), m=PANEL_DARK(), bev=0.003, name='sight_block')
        box(root, (0.006, 0.01, 0.012), (0, -0.03, 0.098), m=PANEL_DARK(), bev=0.001, name='rear_post')
        M.torus(root, 0.0078, 0.0022, (0, -0.03, 0.105), (90, 0, 0), m=glow('cyan', 3.0), seg=20, seg2=8, name='rear_ring')
        box(root, (0.006, 0.012, 0.044), (0, 0.36, 0.078), m=PANEL_DARK(), bev=0.001, name='front_post')
        ball(root, 0.0024, (0, 0.36, 0.105), m=glow('cyan', 3.0), name='front_dot')
        cyl(root, 0.011, 0.16, (0, 0.47, 0.035), m=PANEL_MID(), seg=16, name='barrel', axis='Y')
        box(root, (0.03, 0.05, 0.03), (0, 0.565, 0.035), m=PANEL_DARK(), bev=0.004, name='emitter')
        for z in (0.018, 0.052):
            box(root, (0.014, 0.03, 0.008), (0, 0.6, z), m=PANEL_LIGHT(), bev=0.002, name=f'prong{z}')
        cyl(root, 0.0065, 0.02, (0, 0.6, 0.035), m=glow('cyan', 3.0), seg=12, name='emitter_core', axis='Y')
        return {'muzzle': (0, 0.615, 0.035), 'rear': (0, -0.03, 0.105), 'sight': (0, 0.36, 0.105), 'glows': ['arm_glow_cyan'], 'colour': 'cyan', 'flash': 0.055}

    def build_laser_rifle(root):
        rifle_body(root, PANEL_DARK, PANEL_MID)
        box(root, (0.04, 0.24, 0.05), (0, 0.29, 0.032), m=PANEL_MID(), bev=0.005, name='handguard')
        for i in range(9):
            box(root, (0.05, 0.006, 0.04), (0, 0.2 + i * 0.022, 0.036), m=PANEL_DARK(), bev=0.001, name=f'fin{i}')
        box(root, (0.026, 0.12, 0.024), (0, 0.06, 0.088), m=PANEL_MID(), bev=0.004, name='battery')
        box(root, (0.0265, 0.05, 0.008), (0, 0.06, 0.096), m=glow('red', 3.0), bev=0, name='battery_light')
        cyl(root, 0.014, 0.16, (0, 0.49, 0.035), m=STEEL(), seg=18, name='lens_tube', axis='Y')
        cyl(root, 0.02, 0.03, (0, 0.575, 0.035), m=PANEL_DARK(), seg=20, bev=0.003, name='lens_hood', axis='Y')
        cyl(root, 0.012, 0.004, (0, 0.585, 0.035), m=glow('red', 3.0), seg=18, name='lens', axis='Y')
        box(root, (0.006, 0.01, 0.014), (0, -0.03, 0.098), m=PANEL_MID(), bev=0.001, name='rear_post')
        M.torus(root, 0.0078, 0.0022, (0, -0.03, 0.108), (90, 0, 0), m=PANEL_MID(), seg=20, seg2=8, name='rear_ring')
        box(root, (0.005, 0.012, 0.05), (0, 0.38, 0.084), m=PANEL_MID(), bev=0.001, name='front_post')
        ball(root, 0.0024, (0, 0.38, 0.108), m=glow('red', 3.0), name='front_dot')
        return {'muzzle': (0, 0.592, 0.035), 'rear': (0, -0.03, 0.108), 'sight': (0, 0.38, 0.108), 'glows': ['arm_glow_red'], 'colour': 'red', 'flash': 0.045}

    def build_harpoon_gun(root):
        rifle_body(root, YELLOW, PANEL_DARK, stock=[(-0.08, 0.06), (-0.08, 0.01), (-0.22, -0.02), (-0.24, -0.02), (-0.24, 0.06), (-0.1, 0.07)], mag=False)
        cyl(root, 0.022, 0.24, (0, 0.29, 0.03), m=ALU(), seg=20, bev=0.003, name='air_tank')
        cyl(root, 0.0225, 0.02, (0, 0.41, 0.03), m=PANEL_DARK(), r2=0.012, seg=20, name='tank_cap', axis='Y')
        cyl(root, 0.0145, 0.5, (0, 0.3, 0.075), m=PANEL_DARK(), seg=18, name='barrel', axis='Y')
        for y in (0.12, 0.42):
            box(root, (0.03, 0.02, 0.06), (0, y, 0.055), m=PANEL_DARK(), bev=0.003, name=f'clamp{y}')
        harpoon = empty('harpoon', root)
        cyl(harpoon, 0.0045, 0.36, (0, 0.6, 0.075), m=STEEL(), seg=10, name='shaft', axis='Y')
        cyl(harpoon, 0.008, 0.05, (0, 0.8, 0.075), m=STEEL(), r2=0.0005, seg=10, name='point', axis='Y')
        for s in (-1, 1):
            prism(harpoon, [(0.785, 0.075), (0.75, 0.075 + s * 0.018), (0.765, 0.075 + s * 0.004)], 0.003, m=STEEL(), bev=0, name=f'barb{s}')
        tube_along(root, [(0.02, 0.08, 0.05), (0.035, 0.0, 0.0), (0.03, -0.06, -0.02)], 0.0025, lambda: mat('arm_line', (0.85, 0.75, 0.2), 0.0, 0.7), name='line')
        sights(root, (0, -0.03, 0.105), (0, 0.42, 0.105), PANEL_DARK)
        box(root, (0.006, 0.02, 0.012), (0, 0.42, 0.092), m=PANEL_DARK(), bev=0.001, name='front_base')
        box(root, (0.012, 0.04, 0.012), (0, -0.03, 0.09), m=PANEL_DARK(), bev=0.001, name='rear_mount')
        return {'muzzle': (0, 0.83, 0.075), 'harpoon': harpoon, 'rear': (0, -0.03, 0.105), 'sight': (0, 0.42, 0.105), 'glows': [], 'colour': 'white',
                'flash': 0.03, 'flash2': False}

    def harpoon_fx(root, parts, frame):
        if frame in ('fire1', 'fire2', 'aimfire'):
            M.show_part(parts['harpoon'], False)

    # ---- the sniper layout (a bolt for the reload's hand)

    SNIPER_STOCK = [(0.34, 0.031), (0.34, 0.002), (0.3, -0.008), (0.08, -0.012), (0.04, -0.02), (-0.03, -0.02), (-0.06, -0.088), (-0.112, -0.092),
                    (-0.088, -0.03), (-0.14, -0.04), (-0.42, -0.07), (-0.43, -0.07), (-0.43, 0.062), (-0.2, 0.074), (-0.13, 0.072), (-0.1, 0.044), (-0.08, 0.032)]

    def sniper_bolt(root, m, knob):
        bolt = empty('bolt', root, (0, 0.0, 0.04))
        cyl(bolt, 0.0095, 0.13, (0, -0.03, 0), m=m(), seg=16, name='bolt_body', axis='Y')
        cyl(bolt, 0.0125, 0.03, (0, -0.1, 0), m=m(), r2=0.011, seg=16, bev=0.002, name='bolt_shroud', axis='Y')
        rod(bolt, (0.006, -0.045, 0), (0.044, -0.052, -0.026), 0.0042, m=m(), name='bolt_handle')
        ball(bolt, 0.0095, (0.047, -0.053, -0.028), m=knob(), name='bolt_knob')
        return bolt

    def build_scifi_sniper(root):
        prism(root, SNIPER_STOCK, 0.038, m=PANEL_DARK(), bev=0.006, name='stock')
        box(root, (0.04, 0.016, 0.136), (0, -0.438, -0.004), m=RUBBER(), bev=0.005, name='butt_pad')
        box(root, (0.032, 0.24, 0.04), (0, 0.04, 0.045), m=PANEL_MID(), bev=0.005, name='receiver')
        for z in (0.026, 0.06):
            box(root, (0.014, 0.58, 0.012), (0, 0.45, z), m=PANEL_LIGHT(), bev=0.002, name=f'rail{z}')
        box(root, (0.004, 0.56, 0.016), (0, 0.45, 0.043), m=glow('violet', 3.0), bev=0, name='rail_glow')
        for i in range(5):
            box(root, (0.03, 0.012, 0.05), (0, 0.22 + i * 0.12, 0.043), m=PANEL_DARK(), bev=0.002, name=f'rail_clamp{i}')
        box(root, (0.024, 0.065, 0.032), (0, 0.06, -0.022), m=PANEL_DARK(), bev=0.003, name='magazine')
        bolt = sniper_bolt(root, PANEL_DARK, lambda: glow('violet', 3.0))
        box(root, (0.03, 0.3, 0.032), (0, 0.075, 0.1), m=PANEL_DARK(), bev=0.006, name='scope_body')
        cyl(root, 0.017, 0.02, (0, -0.085, 0.1), m=PANEL_MID(), seg=20, bev=0.002, name='scope_eye', axis='Y')
        cyl(root, 0.017, 0.004, (0, 0.228, 0.1), m=glow('violet', 3.0), seg=20, name='scope_lens', axis='Y')
        for y in (0.0, 0.14):
            box(root, (0.016, 0.02, 0.03), (0, y, 0.072), m=PANEL_MID(), bev=0.002, name=f'scope_mount{y}')
        return {'bolt': bolt, 'muzzle': (0, 0.75, 0.043), 'rear': (0, -0.095, 0.1), 'sight': (0, 0.23, 0.1), 'glows': ['arm_glow_violet'], 'colour': 'violet',
                'flash': 0.07}

    def build_experimental_rifle(root):
        prism(root, SNIPER_STOCK, 0.038, m=WOOD(), bev=0.006, name='stock')
        box(root, (0.04, 0.016, 0.136), (0, -0.438, -0.004), m=RUBBER(), bev=0.005, name='butt_pad')
        box(root, (0.034, 0.2, 0.034), (0, 0.03, 0.04), m=ALU(), bev=0.003, name='receiver')
        box(root, (0.008, 0.66, 0.01), (0, 0.42, 0.04), m=STEEL(), bev=0.001, name='rail')
        for i in range(9):
            M.torus(root, 0.017, 0.0048, (0, 0.16 + i * 0.065, 0.04), (90, 0, 0), m=COPPER(), seg=20, seg2=8, name=f'coil{i}')
            box(root, (0.008, 0.008, 0.03), (0, 0.16 + i * 0.065, 0.02), m=PANEL_DARK(), bev=0.001, name=f'coil_post{i}')
        box(root, (0.012, 0.6, 0.008), (0, 0.42, 0.012), m=PANEL_DARK(), bev=0.001, name='spine')
        box(root, (0.05, 0.09, 0.05), (0.03, -0.12, 0.03), m=PANEL_MID(), bev=0.004, name='capacitor')
        box(root, (0.051, 0.03, 0.012), (0.03, -0.12, 0.05), m=glow('blue', 3.0), bev=0, name='charge_light')
        for k, i in enumerate((0, 3, 6)):
            tube_along(root, [(0.05, -0.1, 0.05), (0.04, 0.0, 0.07 + 0.01 * k), (0.02, 0.16 + i * 0.065, 0.06)], 0.0022, lambda: mat('arm_wire_red', (0.5, 0.04, 0.03), 0.0, 0.5),
                       name=f'wire{k}')
        box(root, (0.024, 0.065, 0.032), (0, 0.06, -0.022), m=PANEL_DARK(), bev=0.003, name='magazine')
        bolt = sniper_bolt(root, STEEL, PANEL_DARK)
        cyl(root, 0.013, 0.22, (0, 0.06, 0.1), m=PANEL_DARK(), seg=18, name='scope_tube', axis='Y')
        cyl(root, 0.018, 0.04, (0, 0.19, 0.1), m=PANEL_DARK(), r2=0.013, seg=18, name='scope_bell', axis='Y')
        cyl(root, 0.016, 0.004, (0, 0.211, 0.1), m=LENS(), seg=18, name='scope_lens', axis='Y')
        for y in (0.0, 0.12):
            box(root, (0.014, 0.012, 0.04), (0, y, 0.068), m=ALU(), bev=0.002, name=f'scope_mount{y}')
        return {'bolt': bolt, 'muzzle': (0, 0.76, 0.04), 'rear': (0, -0.05, 0.1), 'sight': (0, 0.21, 0.1), 'glows': ['arm_glow_blue'], 'colour': 'blue', 'flash': 0.07}

    # ---- the plasma rifle layout (a cell on the right side for the reload's left hand)

    def build_alien_rifle(root):
        for k, (y, z, rx, ry, rz) in enumerate(((-0.02, 0.035, 0.03, 0.09, 0.04), (0.09, 0.04, 0.028, 0.08, 0.036), (0.2, 0.036, 0.026, 0.09, 0.03))):
            ball(root, 1.0, (0, y, z), scale=(rx, ry, rz), m=CHITIN(), name=f'carapace{k}')
        for i in range(6):
            M.torus(root, 0.028 - i * 0.0015, 0.004, (0, 0.17 + i * 0.03, 0.036), (90, 0, 0), m=CHITIN_PALE(), seg=20, seg2=8, name=f'rib{i}')
        ball(root, 1.0, (0.022, 0.035, 0.066), scale=(0.014, 0.065, 0.014), m=glow('toxic', 3.5), name='cell')
        for y in (-0.034, 0.104):
            ball(root, 0.012, (0.022, y, 0.066), scale=(1.2, 0.8, 1.2), m=CHITIN_PALE(), name=f'cell_cap{y}')
        for k, (x, y, z) in enumerate(((-0.026, 0.06, 0.05), (-0.024, 0.13, 0.044), (0.0, 0.0, 0.07))):
            ball(root, 0.009, (x, y, z), m=glow('toxic', 3.5), name=f'sac{k}')
        for k in range(5):
            a = k / 5 * math.tau
            rod(root, (math.cos(a) * 0.014, 0.34, 0.036 + math.sin(a) * 0.014), (math.cos(a) * 0.03, 0.4, 0.036 + math.sin(a) * 0.03), 0.006, m=FLESH(), r2=0.002,
                seg=8, name=f'petal{k}')
        cyl(root, 0.014, 0.1, (0, 0.3, 0.036), m=CHITIN(), r2=0.018, seg=16, name='throat', axis='Y')
        cyl(root, 0.01, 0.004, (0, 0.352, 0.036), m=glow('toxic', 3.5), seg=14, name='throat_glow', axis='Y')
        prism(root, PLASMA_GRIP, 0.03, m=CHITIN_PALE(), bev=0.006, name='grip')
        prism(root, [(-0.085, 0.06), (-0.085, 0.004), (-0.26, -0.03), (-0.28, -0.02), (-0.28, 0.05), (-0.2, 0.066)], 0.036, m=CHITIN(), bev=0.008, name='stock')
        for s in (-1, 1):
            rod(root, (s * 0.006, -0.04, 0.07), (s * 0.008, -0.04, 0.1), 0.004, m=BONE(), r2=0.0012, seg=6, name=f'rear_horn{s}')
        rod(root, (0, 0.16, 0.06), (0, 0.16, 0.1), 0.0035, m=BONE(), r2=0.0012, seg=6, name='front_horn')
        return {'muzzle': (0, 0.4, 0.036), 'rear': (0, -0.04, 0.1), 'sight': (0, 0.16, 0.1), 'glows': ['arm_glow_toxic'], 'colour': 'toxic', 'flash': 0.06}

    def build_freeze_gun(root):
        body = [(-0.085, 0.07), (0.11, 0.07), (0.14, 0.06), (0.14, 0.0), (0.1, -0.012), (0.0, -0.012), (-0.085, 0.004)]
        prism(root, body, 0.05, m=FROST(), bev=0.008, name='body')
        box(root, (0.046, 0.15, 0.05), (0, 0.205, 0.036), m=PANEL_MID(), bev=0.006, name='handguard')
        for i in range(4):
            box(root, (0.047, 0.012, 0.03), (0, 0.15 + i * 0.03, 0.038), m=FROST(), bev=0.002, name=f'guard_rib{i}')
        cyl(root, 0.0135, 0.13, (0.022, 0.035, 0.066), m=see_through_ice(), seg=20, name='cell')
        cyl(root, 0.009, 0.12, (0.022, 0.035, 0.066), m=glow('ice', 2.5), seg=16, name='cell_core')
        for y in (-0.034, 0.104):
            cyl(root, 0.0158, 0.014, (0.022, y, 0.066), m=PANEL_DARK(), seg=20, bev=0.002, name=f'cell_cap{y}')
        cyl(root, 0.02, 0.12, (0, 0.34, 0.036), m=PANEL_MID(), r2=0.03, seg=20, name='nozzle', axis='Y')
        cyl(root, 0.024, 0.004, (0, 0.401, 0.036), m=glow('ice', 2.5), seg=20, name='nozzle_glow', axis='Y')
        for k in range(6):
            a = k / 6 * math.tau
            M.flat(cyl(root, 0.006, 0.04, (math.cos(a) * 0.028, 0.39, 0.036 + math.sin(a) * 0.028), m=FROST(), r2=0.001, seg=6, name=f'icicle{k}', axis='Y'))
        tube_along(root, [(-0.022, 0.0, 0.03), (-0.03, 0.1, 0.0), (-0.024, 0.25, 0.02)], 0.004, PANEL_DARK, name='hose')
        prism(root, PLASMA_GRIP, 0.03, m=PANEL_DARK(), bev=0.005, name='grip')
        prism(root, [(-0.085, 0.068), (-0.085, 0.004), (-0.26, -0.03), (-0.28, -0.03), (-0.28, 0.06), (-0.2, 0.07)], 0.042, m=FROST(), bev=0.006, name='stock')
        box(root, (0.044, 0.014, 0.1), (0, -0.285, 0.015), m=PANEL_DARK(), bev=0.004, name='butt_pad')
        sights(root, (0, -0.05, 0.094), (0, 0.13, 0.094), PANEL_DARK, dot=lambda: glow('ice', 2.5))
        box(root, (0.006, 0.012, 0.02), (0, 0.13, 0.078), m=PANEL_DARK(), bev=0.001, name='front_base')
        return {'muzzle': (0, 0.405, 0.036), 'rear': (0, -0.05, 0.094), 'sight': (0, 0.13, 0.094), 'glows': ['arm_glow_ice'], 'colour': 'ice', 'flash': 0.07}

    def see_through_ice():
        return M.see_through('arm_ice_glass', (0.6, 0.85, 1.0), 0.55, emit=(0.4, 0.7, 1.0), strength=0.8)

    GRAV_SHELL = lambda: mat('arm_grav_shell', (0.16, 0.17, 0.24), 0.55, 0.35)
    GRAV_TRIM = lambda: mat('arm_grav_trim', (0.62, 0.6, 0.55), 0.8, 0.3)

    def build_implosion_projector(root):
        """A slate-blue gun with a lens of rings at the front round a black sphere: it pulls."""
        body = [(-0.09, 0.075), (0.1, 0.075), (0.13, 0.064), (0.13, 0.0), (0.1, -0.014), (0.0, -0.014), (-0.09, 0.004)]
        prism(root, body, 0.056, m=GRAV_SHELL(), bev=0.008, name='body')
        for i in range(3):
            box(root, (0.0575, 0.008, 0.07), (0, 0.0 + i * 0.03, 0.03), m=GRAV_TRIM(), bev=0.0015, name=f'body_band{i}')
        cyl(root, 0.0135, 0.13, (0.022, 0.035, 0.066), m=M.see_through('arm_grav_glass', (0.3, 0.4, 1.0), 0.5, emit=(0.2, 0.3, 1.0), strength=0.8),
            seg=20, name='cell')
        cyl(root, 0.009, 0.12, (0.022, 0.035, 0.066), m=glow('blue', 3.0), seg=16, name='cell_core')
        for y in (-0.034, 0.104):
            cyl(root, 0.0158, 0.014, (0.022, y, 0.066), m=PANEL_DARK(), seg=20, bev=0.002, name=f'cell_cap{y}')
        # the emitter: a neck, three rings growing forward on four struts, a black core with a blue rim
        cyl(root, 0.024, 0.07, (0, 0.165, 0.032), m=PANEL_DARK(), seg=20, name='neck', axis='Y')
        for i, (y, r) in enumerate(((0.21, 0.034), (0.245, 0.044), (0.28, 0.052))):
            M.torus(root, r, 0.0055, (0, y, 0.032), (90, 0, 0), m=GRAV_TRIM(), seg=28, seg2=8, name=f'ring{i}')
            M.torus(root, r - 0.007, 0.0022, (0, y + 0.002, 0.032), (90, 0, 0), m=glow('blue', 3.0), seg=28, seg2=6, name=f'ring_glow{i}')
        for k in range(4):
            a = R(45 + k * 90)
            rod(root, (math.cos(a) * 0.022, 0.19, 0.032 + math.sin(a) * 0.022), (math.cos(a) * 0.05, 0.28, 0.032 + math.sin(a) * 0.05), 0.0035,
                m=PANEL_DARK(), seg=8, name=f'strut{k}')
        ball(root, 0.019, (0, 0.25, 0.032), m=mat('arm_void', (0.005, 0.005, 0.01), 0.0, 0.2), name='core')
        M.torus(root, 0.02, 0.0024, (0, 0.25, 0.032), (90, 0, 0), m=glow('blue', 5.0), seg=24, seg2=6, name='core_rim')
        box(root, (0.05, 0.11, 0.03), (0, 0.15, -0.006), m=GRAV_SHELL(), bev=0.006, name='handguard')
        prism(root, PLASMA_GRIP, 0.03, m=PANEL_DARK(), bev=0.005, name='grip')
        prism(root, [(-0.09, 0.07), (-0.09, 0.004), (-0.25, -0.025), (-0.27, -0.025), (-0.27, 0.06), (-0.2, 0.072)], 0.044, m=GRAV_SHELL(), bev=0.006, name='stock')
        box(root, (0.046, 0.014, 0.096), (0, -0.275, 0.018), m=RUBBER(), bev=0.004, name='butt_pad')
        sights(root, (0, -0.05, 0.1), (0, 0.11, 0.1), PANEL_DARK, dot=lambda: glow('blue', 3.0))
        box(root, (0.006, 0.012, 0.022), (0, 0.11, 0.084), m=PANEL_DARK(), bev=0.001, name='front_base')
        return {'muzzle': (0, 0.28, 0.032), 'rear': (0, -0.05, 0.1), 'sight': (0, 0.11, 0.1), 'glows': ['arm_glow_blue'], 'colour': 'blue', 'flash': 0.06}

    TETHER_ORANGE = lambda: mat('arm_tether_orange', (0.75, 0.22, 0.02), 0.1, 0.45)

    def build_tether_gun(root):
        """An industrial line launcher: a grapple on the nose, a cable spool on the side, a battery below."""
        prism(root, [(-0.06, 0.012), (0.16, 0.012), (0.18, 0.03), (0.18, 0.075), (-0.06, 0.075)], 0.042, m=TETHER_ORANGE(), bev=0.005, name='receiver')
        box(root, (0.0425, 0.05, 0.012), (0, 0.05, 0.081), m=PANEL_DARK(), bev=0.002, name='top_plate')
        cyl(root, 0.013, 0.12, (0, 0.23, 0.05), m=PANEL_DARK(), seg=18, name='barrel', axis='Y')
        cyl(root, 0.018, 0.02, (0, 0.29, 0.05), m=STEEL(), seg=18, bev=0.002, name='barrel_ring', axis='Y')
        # the spool on the left: a drum of glowing cable between two flanges
        spool = empty('spool', root, (-0.042, 0.07, 0.044), (0, 90, 0))
        cyl(spool, 0.036, 0.006, (0, 0, -0.016), m=PANEL_MID(), seg=24, bev=0.001, name='flange_a', axis='Z')
        cyl(spool, 0.036, 0.006, (0, 0, 0.016), m=PANEL_MID(), seg=24, bev=0.001, name='flange_b', axis='Z')
        cyl(spool, 0.028, 0.026, (0, 0, 0), m=glow('cyan', 1.6), seg=24, name='cable_drum', axis='Z')
        for k in range(5):
            M.torus(spool, 0.0285, 0.0018, (0, 0, -0.011 + k * 0.0055), (0, 0, 0), m=PANEL_DARK(), seg=24, seg2=4, name=f'cable_turn{k}')
        cyl(spool, 0.008, 0.044, (0, 0, 0), m=STEEL(), seg=12, name='axle', axis='Z')
        tube_along(root, [(-0.03, 0.1, 0.07), (-0.012, 0.16, 0.074), (0, 0.22, 0.066), (0, 0.29, 0.05)], 0.0018, lambda: glow('cyan', 2.0), seg=6, name='cable')
        # the grapple: a cone with three folded hooks
        grapple = empty('grapple', root, (0, 0.3, 0.05))
        cyl(grapple, 0.011, 0.05, (0, 0.025, 0), m=STEEL(), r2=0.002, seg=12, name='grapple_cone', axis='Y')
        for k in range(3):
            a = R(90 + k * 120)
            c, s_ = math.cos(a), math.sin(a)
            tube_along(grapple, [(c * 0.008, 0.008, s_ * 0.008), (c * 0.02, 0.0, s_ * 0.02), (c * 0.028, -0.02, s_ * 0.028), (c * 0.024, -0.032, s_ * 0.024)],
                       0.0032, STEEL, seg=6, name=f'hook{k}')
        box(root, (0.008, 0.016, 0.01), (-0.02, 0.12, 0.06), m=PANEL_MID(), bev=0.0015, name='cocking_handle')
        box(root, (0.0345, 0.045, 0.022), (0, 0.07, 0.0), m=PANEL_MID(), bev=0.003, name='mag_well')
        prism(root, [(0.05, 0.0), (0.09, 0.0), (0.094, -0.09), (0.054, -0.09)], 0.03, m=PANEL_DARK(), bev=0.003, name='magazine')
        box(root, (0.032, 0.046, 0.012), (0, 0.074, -0.094), m=glow('cyan', 1.6), bev=0.002, name='mag_base')
        prism(root, SMG_GRIP, 0.028, m=PANEL_DARK(), bev=0.004, name='grip')
        prism(root, [(0.17, 0.015), (0.21, 0.015), (0.206, -0.07), (0.176, -0.07)], 0.026, m=PANEL_DARK(), bev=0.005, name='front_grip')
        box(root, (0.03, 0.012, 0.08), (0, -0.065, 0.035), m=RUBBER(), bev=0.003, name='butt')
        sights(root, (0, -0.04, 0.1), (0, 0.15, 0.1), PANEL_DARK)
        box(root, (0.006, 0.012, 0.02), (0, 0.15, 0.084), m=PANEL_DARK(), bev=0.001, name='front_base')
        box(root, (0.012, 0.03, 0.022), (0, -0.04, 0.086), m=PANEL_DARK(), bev=0.001, name='rear_mount')
        return {'muzzle': (0, 0.35, 0.05), 'grapple': grapple, 'rear': (0, -0.04, 0.1), 'sight': (0, 0.15, 0.1), 'glows': ['arm_glow_cyan'],
                'colour': 'cyan', 'flash': 0.03, 'flash2': False}

    def tether_fx(root, parts, frame):
        """Fired: the grapple is gone and the cable runs taut out of the barrel."""
        if frame in ('fire1', 'fire2', 'aimfire'):
            M.show_part(parts['grapple'], False)
            cyl(root, 0.0022, 3.0, (0, 0.3 + 1.5, 0.05), m=glow('cyan', 4.0), seg=6, name='tether_line', axis='Y')

    # ---- the grenade-launcher layout (a revolving drum)

    def build_poison_launcher(root):
        drum = empty('drum', root, (0, 0.11, 0.0))
        cyl(drum, 0.03, 0.13, (0, 0, 0), m=PANEL_DARK(), seg=24, bev=0.003, name='drum_core')
        for k in range(6):
            a = R(90 + k * 60)
            p = (math.cos(a) * 0.043, 0, math.sin(a) * 0.043)
            cyl(drum, 0.022, 0.12, p, m=M.see_through('arm_poison_glass', (0.4, 0.8, 0.2), 0.45), seg=16, name=f'canister{k}', axis='Y')
            cyl(drum, 0.017, 0.1, p, m=glow('toxic', 2.0), seg=14, name=f'poison{k}', axis='Y')
        for y in (-0.06, 0.06):
            cyl(drum, 0.069, 0.01, (0, y, 0), m=PANEL_DARK(), seg=30, bev=0.002, name=f'drum_plate{y}')
        cyl(root, 0.014, 0.18, (0, 0.11, 0), m=PANEL_MID(), seg=14, name='axle', axis='Y')
        box(root, (0.052, 0.07, 0.094), (0, 0.012, 0.012), m=PANEL_MID(), bev=0.005, name='rear_frame')
        box(root, (0.052, 0.022, 0.1), (0, 0.186, 0.012), m=PANEL_MID(), bev=0.004, name='front_plate')
        box(root, (0.03, 0.2, 0.014), (0, 0.1, 0.079), m=PANEL_MID(), bev=0.003, name='top_strap')
        box(root, (0.03, 0.2, 0.014), (0, 0.1, -0.063), m=PANEL_MID(), bev=0.003, name='bottom_strap')
        cyl(root, 0.028, 0.2, (0, 0.29, 0.043), m=PANEL_DARK(), seg=24, name='barrel', axis='Y')
        cyl(root, 0.028, 0.06, (0, 0.415, 0.043), m=PANEL_DARK(), r2=0.038, seg=24, name='flare', axis='Y')
        cyl(root, 0.03, 0.004, (0, 0.4455, 0.043), m=glow('toxic', 2.0), seg=24, name='flare_glow', axis='Y')
        for i, y in enumerate((0.23, 0.3, 0.37)):
            cyl(root, 0.0295, 0.014, (0, y, 0.043), m=YELLOW() if i % 2 == 0 else PANEL_DARK(), seg=24, name=f'hazard{i}', axis='Y')
        box(root, (0.026, 0.016, 0.008), (0, 0.02, 0.09), m=PANEL_DARK(), bev=0.001, name='leaf_base')
        for s in (-1, 1):
            box(root, (0.008, 0.003, 0.02), (s * 0.0075, 0.02, 0.104), m=PANEL_DARK(), bev=0.0005, name=f'leaf_ear{s}')
            box(root, (0.003, 0.012, 0.03), (s * 0.0085, 0.4, 0.085), m=PANEL_DARK(), bev=0.0006, name=f'front_ear{s}')
        box(root, (0.003, 0.005, 0.036), (0, 0.4, 0.086), m=PANEL_DARK(), bev=0.0005, name='front_post')
        box(root, (0.02, 0.016, 0.008), (0, 0.4, 0.072), m=PANEL_DARK(), bev=0.001, name='front_base')
        prism(root, [(-0.03, -0.034), (0.008, -0.034), (-0.006, -0.12), (-0.042, -0.125)], 0.03, m=RUBBER(), bev=0.005, name='grip')
        box(root, (0.022, 0.07, 0.014), (0, 0.31, 0.012), m=PANEL_MID(), bev=0.003, name='grip_mount')
        prism(root, [(0.29, 0.008), (0.33, 0.008), (0.325, -0.088), (0.295, -0.088)], 0.028, m=RUBBER(), bev=0.005, name='front_grip')
        prism(root, [(-0.02, 0.055), (-0.02, -0.025), (-0.24, -0.05), (-0.265, -0.06), (-0.265, 0.055), (-0.24, 0.06)], 0.022, m=PANEL_DARK(), bev=0.005, name='stock')
        cyl(root, 0.02, 0.12, (0.0, -0.14, 0.074), m=PANEL_MID(), seg=18, bev=0.003, name='tank', axis='Y')
        box(root, (0.0205, 0.05, 0.012), (0.0, -0.14, 0.085), m=glow('toxic', 2.0), bev=0, name='tank_window')
        box(root, (0.03, 0.016, 0.12), (0, -0.272, 0.0), m=RUBBER(), bev=0.005, name='butt_pad')
        return {'muzzle': (0, 0.448, 0.043), 'drum': drum, 'rear': (0, 0.02, 0.114), 'sight': (0, 0.4, 0.104), 'glows': ['arm_glow_toxic'], 'colour': 'toxic',
                'flash': 0.07}

    def build_rune_launcher(root):
        drum = empty('drum', root, (0, 0.11, 0.0))
        cyl(drum, 0.03, 0.13, (0, 0, 0), m=BRONZE(), seg=24, bev=0.003, name='drum_core')
        for k in range(6):
            a = R(90 + k * 60)
            st = empty(f'stone{k}', drum, (math.cos(a) * 0.043, 0, math.sin(a) * 0.043), (0, -math.degrees(a) + 90, 0))
            M.flat(cyl(st, 0.023, 0.12, (0, 0, 0), m=STONE(), seg=7, bev=0.002, name=f'rune_stone{k}', axis='Y'))
            M.glyph(empty(f'g{k}', st, (0, -0.061, 0)), k * 2, 0, 0, 0.022, 0.003, glow('gold', 3.0), name=f'rune{k}')
        for y in (-0.064, 0.064):
            cyl(drum, 0.068, 0.008, (0, y, 0), m=BRONZE(), seg=30, bev=0.002, name=f'drum_plate{y}')
        cyl(root, 0.014, 0.18, (0, 0.11, 0), m=BRONZE(), seg=14, name='axle', axis='Y')
        box(root, (0.052, 0.07, 0.094), (0, 0.012, 0.012), m=STONE(), bev=0.006, name='rear_frame')
        box(root, (0.052, 0.022, 0.1), (0, 0.186, 0.012), m=BRONZE(), bev=0.004, name='front_plate')
        box(root, (0.03, 0.2, 0.014), (0, 0.1, 0.079), m=BRONZE(), bev=0.003, name='top_strap')
        box(root, (0.03, 0.2, 0.014), (0, 0.1, -0.063), m=BRONZE(), bev=0.003, name='bottom_strap')
        lathe(root, [(0.0, 0.03), (0.05, 0.027), (0.17, 0.026), (0.21, 0.032), (0.24, 0.044), (0.245, 0.0)], BRONZE, seg=20, loc=(0, 0.0, 0.0), name='cannon') \
            .rotation_euler = Euler((R(-90), 0, 0), 'XYZ')
        bpy.context.view_layer.update()
        can = next(o for o in root.children if o.name.startswith('cannon'))
        can.location = (0, 0.195, 0.043)
        cyl(root, 0.028, 0.004, (0, 0.437, 0.043), m=glow('gold', 3.0), seg=20, name='mouth_glow', axis='Y')
        for i, y in enumerate((0.27, 0.33)):
            cyl(root, 0.029, 0.012, (0, y, 0.043), m=GOLD(), seg=20, name=f'cannon_band{i}', axis='Y')
        box(root, (0.024, 0.016, 0.008), (0, 0.02, 0.09), m=BRONZE(), bev=0.001, name='leaf_base')
        for s in (-1, 1):
            box(root, (0.008, 0.003, 0.02), (s * 0.0075, 0.02, 0.104), m=BRONZE(), bev=0.0005, name=f'leaf_ear{s}')
        box(root, (0.003, 0.005, 0.03), (0, 0.4, 0.089), m=BRONZE(), bev=0.0005, name='front_post')
        prism(root, [(-0.03, -0.034), (0.008, -0.034), (-0.006, -0.12), (-0.042, -0.125)], 0.03, m=WOOD_DARK(), bev=0.005, name='grip')
        box(root, (0.022, 0.07, 0.014), (0, 0.31, 0.012), m=BRONZE(), bev=0.003, name='grip_mount')
        prism(root, [(0.29, 0.008), (0.33, 0.008), (0.325, -0.088), (0.295, -0.088)], 0.028, m=WOOD_DARK(), bev=0.005, name='front_grip')
        prism(root, [(-0.02, 0.055), (-0.02, -0.025), (-0.24, -0.05), (-0.265, -0.06), (-0.265, 0.055), (-0.24, 0.06)], 0.024, m=STONE(), bev=0.006, name='stock')
        for k in range(3):
            M.glyph(empty(f'sg{k}', root, (0.0125, -0.08 - k * 0.055, 0.015), (0, 0, 90)), k * 3 + 1, 0, 0, 0.025, 0.003, glow('gold', 3.0), name=f'stock_rune{k}')
        return {'muzzle': (0, 0.44, 0.043), 'drum': drum, 'rear': (0, 0.02, 0.114), 'sight': (0, 0.4, 0.104), 'glows': ['arm_glow_gold'], 'colour': 'gold',
                'flash': 0.08}

    # ---- the rocket-launcher layout

    def build_scifi_launcher(root):
        M.flat(cyl(root, 0.056, 0.82, (0, 0.18, 0.06), m=PANEL_MID(), seg=6, bev=0.003, name='tube', axis='Y'))
        for y in (-0.15, 0.1, 0.36):
            M.flat(cyl(root, 0.06, 0.03, (0, y, 0.06), m=ORANGE() if y > 0 else PANEL_DARK(), seg=6, name=f'band{y}', axis='Y'))
        cyl(root, 0.062, 0.07, (0, 0.6, 0.06), m=PANEL_DARK(), r2=0.07, seg=6, bev=0.002, name='front_flare', axis='Y')
        cyl(root, 0.05, 0.01, (0, 0.636, 0.06), m=BORE(), seg=24, name='tube_mouth', axis='Y')
        cyl(root, 0.064, 0.06, (0, -0.25, 0.06), m=PANEL_DARK(), r2=0.072, seg=6, bev=0.002, name='exhaust', axis='Y')
        for k in range(6):
            a = k / 6 * math.tau
            box(root, (0.01, 0.03, 0.004), (math.cos(a) * 0.066, -0.25, 0.06 + math.sin(a) * 0.066), (0, -math.degrees(a) + 90, 0), glow('orange', 3.0), bev=0,
                name=f'exhaust_light{k}')
        cyl(root, 0.036, 0.06, (0, 0.6, 0.06), m=PANEL_LIGHT(), r2=0.004, seg=6, name='warhead', axis='Y')
        # the targeter low on the left, out of the line of sight; the sights on a slim rail above it
        box(root, (0.032, 0.1, 0.05), (-0.078, 0.2, 0.07), m=PANEL_DARK(), bev=0.006, name='targeter')
        box(root, (0.022, 0.004, 0.032), (-0.078, 0.149, 0.072), m=glow('orange', 3.0), bev=0, name='targeter_screen')
        x = -0.07
        for y in (0.17, 0.235):
            box(root, (0.007, 0.008, 0.042), (x, y, 0.114), m=PANEL_DARK(), bev=0.001, name=f'rail_post{y}')
        box(root, (0.01, 0.1, 0.007), (x, 0.2, 0.136), m=PANEL_DARK(), bev=0.001, name='sight_rail')
        box(root, (0.014, 0.012, 0.012), (x, 0.16, 0.144), m=PANEL_DARK(), bev=0.002, name='aperture_post')
        M.torus(root, 0.0085, 0.0024, (x, 0.16, 0.16), (90, 0, 0), m=glow('orange', 3.0), seg=24, seg2=8, name='aperture')
        box(root, (0.0035, 0.006, 0.026), (x, 0.245, 0.149), m=PANEL_DARK(), bev=0.0005, name='front_post')
        prism(root, [(-0.03, 0.02), (0.02, 0.02), (0.0, -0.09), (-0.045, -0.09)], 0.03, m=PANEL_DARK(), bev=0.005, name='grip')
        prism(root, [(0.2, 0.02), (0.24, 0.02), (0.23, -0.07), (0.2, -0.07)], 0.028, m=PANEL_DARK(), bev=0.005, name='front_grip')
        return {'muzzle': (0, 0.66, 0.06), 'rear': (x, 0.16, 0.16), 'sight': (x, 0.245, 0.162), 'glows': ['arm_glow_orange'], 'colour': 'orange', 'flash': 0.11}

    def scifi_rocket_hook(root, parts):
        recolour(parts['new_rocket'], {'rocket_body': PANEL_MID, 'rocket_neck': PANEL_LIGHT, 'rocket_cone': PANEL_LIGHT, 'rocket_band': ORANGE, 'rocket_fin': PANEL_DARK})

    def build_crystal_cannon(root):
        M.flat(cyl(root, 0.054, 0.8, (0, 0.18, 0.06), m=STONE(), seg=8, bev=0.004, name='tube', axis='Y'))
        for y in (-0.1, 0.15, 0.4):
            M.flat(cyl(root, 0.058, 0.03, (0, y, 0.06), m=BRONZE(), seg=8, name=f'band{y}', axis='Y'))
        import random
        rnd = random.Random(4)
        for k in range(7):
            a = rnd.uniform(0, math.tau)
            y = rnd.uniform(-0.15, 0.45)
            d = Vector((math.cos(a), 0.3, math.sin(a))).normalized()
            p = Vector((math.cos(a) * 0.045, y, 0.06 + math.sin(a) * 0.045))
            M.flat(rod(root, p, p + d * rnd.uniform(0.04, 0.07), 0.011, m=glow('magenta', 2.5), r2=0.001, seg=5, name=f'shard{k}'))
        cyl(root, 0.06, 0.06, (0, 0.6, 0.06), m=BRONZE(), r2=0.066, seg=8, bev=0.002, name='front_flare', axis='Y')
        M.flat(cyl(root, 0.034, 0.09, (0, 0.6, 0.06), m=glow('magenta', 2.5), r2=0.003, seg=6, name='warhead', axis='Y'))
        cyl(root, 0.06, 0.05, (0, -0.24, 0.06), m=BRONZE(), r2=0.07, seg=8, bev=0.002, name='rear_flare', axis='Y')
        x = -0.065
        box(root, (0.03, 0.09, 0.05), (x, 0.2, 0.1), m=BRONZE(), bev=0.006, name='sight_box')
        box(root, (0.02, 0.014, 0.012), (x, 0.168, 0.131), m=BRONZE(), bev=0.002, name='aperture_post')
        M.torus(root, 0.0085, 0.0024, (x, 0.168, 0.1455), (90, 0, 0), m=BRONZE(), seg=24, seg2=8, name='aperture')
        box(root, (0.0035, 0.006, 0.026), (x, 0.236, 0.139), m=BRONZE(), bev=0.0005, name='front_post')
        M.flat(cyl(root, 0.004, 0.008, (x, 0.236, 0.1495), m=glow('magenta', 2.5), r2=0.001, seg=4, name='front_crystal', axis='Z'))
        prism(root, [(-0.03, 0.02), (0.02, 0.02), (0.0, -0.09), (-0.045, -0.09)], 0.03, m=WOOD_DARK(), bev=0.005, name='grip')
        prism(root, [(0.2, 0.02), (0.24, 0.02), (0.23, -0.07), (0.2, -0.07)], 0.028, m=WOOD_DARK(), bev=0.005, name='front_grip')
        return {'muzzle': (0, 0.66, 0.06), 'rear': (x, 0.168, 0.1455), 'sight': (x, 0.236, 0.1455), 'glows': ['arm_glow_magenta'], 'colour': 'magenta',
                'flash': 0.1}

    def crystal_rocket_hook(root, parts):
        nr = parts['new_rocket']
        for ob in list(nr.children_recursive):
            bpy.data.objects.remove(ob, do_unlink=True)
        M.flat(cyl(nr, 0.03, 0.2, (0, -0.05, 0), m=glow('magenta', 2.5), seg=6, name='crystal_body', axis='Y'))
        M.flat(cyl(nr, 0.03, 0.08, (0, 0.09, 0), m=glow('magenta', 2.5), r2=0.003, seg=6, name='crystal_tip', axis='Y'))
        M.flat(cyl(nr, 0.03, 0.05, (0, -0.175, 0), m=glow('magenta', 2.5), r2=0.008, seg=6, name='crystal_base', axis='Y'))

    # ---- the minigun layout, for a heavy energy cannon (spinning emitter rings, a side handle)

    def build_energy_cannon(root):
        barrels = empty('barrels', root, (0, 0.25, 0.0))
        cyl(barrels, 0.016, 0.42, (0, 0.06, 0), m=glow('cyan', 3.0), seg=16, name='core', axis='Y')
        for i in range(5):
            M.torus(barrels, 0.04, 0.008, (0, -0.06 + i * 0.06, 0), (90, 0, 0), m=PANEL_LIGHT(), seg=28, seg2=10, name=f'ring{i}')
            for k in range(3):
                a = k / 3 * math.tau + i * 0.4
                box(barrels, (0.012, 0.012, 0.03), (math.cos(a) * 0.03, -0.06 + i * 0.06, math.sin(a) * 0.03), (0, -math.degrees(a), 0), PANEL_DARK(), bev=0.002,
                    name=f'spoke{i}{k}')
        cyl(barrels, 0.05, 0.03, (0, 0.29, 0), m=PANEL_DARK(), seg=28, bev=0.004, name='muzzle_ring', axis='Y')
        cyl(root, 0.062, 0.22, (0, 0.06, 0), m=PANEL_MID(), seg=8, bev=0.006, name='housing', axis='Y')
        box(root, (0.13, 0.17, 0.11), (0, -0.09, 0.0), m=PANEL_DARK(), bev=0.012, name='motor')
        for s in (-1, 1):
            box(root, (0.002, 0.1, 0.02), (s * 0.066, -0.09, 0.02), m=glow('cyan', 3.0), bev=0, name=f'side_light{s}')
        vent = empty('vent', root, (0, -0.09, 0.056))
        box(vent, (0.09, 0.12, 0.012), (0, 0, 0), m=PANEL_LIGHT(), bev=0.003, name='vent_lid')
        for i in range(5):
            box(root, (0.08, 0.008, 0.004), (0, -0.14 + i * 0.024, 0.054), m=glow('cyan', 3.0), bev=0, name=f'vent_slot{i}')
        cyl(root, 0.03, 0.16, (0, -0.02, 0.085), m=M.see_through('arm_cap_glass', (0.5, 0.8, 1.0), 0.5), seg=20, name='capacitor', axis='Y')
        cyl(root, 0.02, 0.15, (0, -0.02, 0.085), m=glow('cyan', 3.0), seg=16, name='capacitor_core', axis='Y')
        for y in (-0.1, 0.06):
            cyl(root, 0.033, 0.014, (0, y, 0.085), m=PANEL_DARK(), seg=20, bev=0.002, name=f'cap_end{y}', axis='Y')
        prism(root, [(-0.17, -0.02), (-0.13, -0.02), (-0.15, -0.13), (-0.19, -0.13)], 0.034, m=PANEL_DARK(), bev=0.005, name='rear_grip')
        sights(root, (0, -0.15, 0.126), (0, 0.16, 0.126), PANEL_DARK, dot=lambda: glow('cyan', 3.0))
        box(root, (0.01, 0.02, 0.07), (0, 0.16, 0.085), m=PANEL_DARK(), bev=0.002, name='front_mast')
        box(root, (0.024, 0.02, 0.012), (0, -0.15, 0.114), m=PANEL_DARK(), bev=0.002, name='rear_mast')
        return {'muzzle': (0, 0.56, 0.0), 'barrels': barrels, 'vent': vent, 'rear': (0, -0.15, 0.126), 'sight': (0, 0.16, 0.126), 'glows': ['arm_glow_cyan'],
                'colour': 'cyan', 'flash': 0.09}

    CANNON_ELBOWS = ((0.08, -0.45, -0.26), (-0.22, -0.2, -0.22))

    # ----------------------------------------------------------------- staffs and wands

    def crystal(parent, loc, r, length, m, rot=(0, 0, 0), name='crystal'):
        e = empty(name, parent, loc, rot)
        M.flat(cyl(e, r, length * 0.6, (0, 0, length * 0.1), m=m(), seg=6, name=f'{name}_body', axis='Z'))
        M.flat(cyl(e, r, length * 0.3, (0, 0, length * 0.55), m=m(), r2=r * 0.05, seg=6, name=f'{name}_tip', axis='Z'))
        M.flat(cyl(e, r, length * 0.2, (0, 0, -length * 0.3), m=m(), r2=r * 0.35, seg=6, name=f'{name}_base', axis='Z'))
        return e

    def build_magic_staff(root):
        prof = [(-0.66, 0.012), (-0.5, 0.0145), (-0.2, 0.0155), (0.0, 0.0162), (0.2, 0.017), (0.36, 0.02), (0.4, 0.024), (0.42, 0.0)]
        lathe(root, prof, WOOD, seg=12, name='staff')
        import random
        rnd = random.Random(8)
        for k in range(7):
            z = rnd.uniform(-0.6, 0.35)
            a = rnd.uniform(0, math.tau)
            ball(root, rnd.uniform(0.007, 0.011), (math.cos(a) * 0.015, math.sin(a) * 0.015, z), scale=(1, 1, 1.6), m=WOOD_DARK(), name=f'knot{k}')
        rings(root, -0.06, 0.06, 3, 0.019, LEATHER, sx=1, sy=1, w=0.024)
        for k in range(3):
            a = k / 3 * math.tau
            tube_along(root, [(math.cos(a) * 0.015, math.sin(a) * 0.015, 0.39), (math.cos(a) * 0.038, math.sin(a) * 0.038, 0.45),
                              (math.cos(a) * 0.03, math.sin(a) * 0.03, 0.52), (math.cos(a) * 0.012, math.sin(a) * 0.012, 0.55)], 0.0055, WOOD, seg=8, name=f'claw{k}')
        crystal(root, (0, 0, 0.47), 0.022, 0.12, lambda: glow('blue', 3.0))
        return {'muzzle': (0, 0, 0.53), 'head': (0, 0, 0.48), 'glows': ['arm_glow_blue'], 'colour': 'blue', 'spark': 0.06, 'light': 0.25}

    def build_fire_staff(root):
        oval(root, -0.66, 0.4, 0.0155, BLACKENED, sx=1, sy=1)
        for i in range(10):
            z = -0.6 + i * 0.1
            M.torus(root, 0.0165, 0.003, (0, 0, z), (0, 0, 0), m=IRON(), seg=16, seg2=6, name=f'spiral{i}')
        rings(root, -0.06, 0.06, 3, 0.019, LEATHER_DARK, sx=1, sy=1, w=0.024)
        cyl(root, 0.022, 0.03, (0, 0, 0.405), m=IRON(), r2=0.03, seg=12, name='cup', axis='Z')
        for k in range(4):
            a = k / 4 * math.tau + 0.4
            tube_along(root, [(math.cos(a) * 0.028, math.sin(a) * 0.028, 0.42), (math.cos(a) * 0.05, math.sin(a) * 0.05, 0.47),
                              (math.cos(a) * 0.04, math.sin(a) * 0.04, 0.53), (math.cos(a) * 0.008, math.sin(a) * 0.008, 0.555)], 0.0045, IRON, seg=8, name=f'cage{k}')
        ball(root, 0.033, (0, 0, 0.475), m=glow('orange', 4.0), name='flame_orb')
        ball(root, 0.018, (0, -0.006, 0.478), m=core('orange'), name='flame_core')
        for k in range(5):
            a = k / 5 * math.tau
            M.flat(rod(root, (math.cos(a) * 0.016, math.sin(a) * 0.016, 0.49), (math.cos(a) * 0.012, math.sin(a) * 0.012, 0.53 + 0.01 * (k % 2)), 0.01,
                       m=glow('orange', 4.0), r2=0.0008, seg=5, name=f'tongue{k}'))
        return {'muzzle': (0, 0, 0.53), 'head': (0, 0, 0.48), 'glows': ['arm_glow_orange'], 'colour': 'orange', 'spark': 0.065, 'light': 0.35}

    def build_ice_staff(root):
        oval(root, -0.66, 0.4, 0.0152, FROST, sx=1, sy=1)
        for z in (-0.4, -0.15, 0.2):
            cyl(root, 0.0175, 0.016, (0, 0, z), m=ALU(), seg=16, bev=0.002, name=f'band{z}', axis='Z')
        rings(root, -0.06, 0.06, 3, 0.019, LEATHER, sx=1, sy=1, w=0.024)
        cyl(root, 0.02, 0.03, (0, 0, 0.405), m=ALU(), r2=0.026, seg=12, name='cup', axis='Z')
        ice = M.see_through('arm_ice_crystal', (0.65, 0.88, 1.0), 0.75, emit=(0.5, 0.8, 1.0), strength=1.2)
        crystal(root, (0, 0, 0.47), 0.02, 0.15, lambda: glow('ice', 2.5), name='ice_core')
        for k, (a, tilt, L) in enumerate(((0, 28, 0.1), (110, 34, 0.085), (220, 30, 0.095), (300, 40, 0.07))):
            d = Vector((math.cos(R(a)) * math.sin(R(tilt)), math.sin(R(a)) * math.sin(R(tilt)), math.cos(R(tilt))))
            q = d.to_track_quat('Z', 'Y').to_euler()
            crystal(root, (math.cos(R(a)) * 0.012, math.sin(R(a)) * 0.012, 0.445), 0.012, L, lambda: ice, rot=tuple(math.degrees(v) for v in q), name=f'shard{k}')
        return {'muzzle': (0, 0, 0.56), 'head': (0, 0, 0.49), 'glows': ['arm_glow_ice', 'arm_ice_crystal'], 'colour': 'ice', 'spark': 0.06, 'light': 0.25}

    def build_lightning_staff(root):
        oval(root, -0.66, 0.38, 0.0148, COPPER, sx=1, sy=1)
        for i in range(12):
            cyl(root, 0.0162, 0.01, (0, 0, -0.6 + i * 0.085), m=BRASS(), seg=16, name=f'coil{i}', axis='Z')
        rings(root, -0.06, 0.06, 3, 0.019, LEATHER_DARK, sx=1, sy=1, w=0.024)
        for s in (-1, 1):
            tube_along(root, [(0, 0, 0.37), (0, s * 0.04, 0.41), (0, s * 0.048, 0.48), (0, s * 0.03, 0.56)], 0.006, BRASS, seg=8, name=f'fork{s}')
            ball(root, 0.009, (0, s * 0.03, 0.562), m=glow('violet', 4.0), name=f'fork_tip{s}')
        ball(root, 0.022, (0, 0, 0.47), m=glow('violet', 4.0), name='storm_ball')
        ball(root, 0.012, (0, -0.004, 0.47), m=core('violet'), name='storm_core')
        for k, s in enumerate((-1, 1)):
            zig = [(0, s * 0.02, 0.47), (0.006, s * 0.03, 0.495), (-0.004, s * 0.026, 0.52), (0.004, s * 0.032, 0.545), (0, s * 0.03, 0.555)]
            tube_along(root, zig, 0.0016, lambda: glow('violet', 4.0), seg=5, name=f'arc{k}')
        return {'muzzle': (0, 0, 0.56), 'head': (0, 0, 0.47), 'glows': ['arm_glow_violet'], 'colour': 'violet', 'spark': 0.06, 'light': 0.3}

    def build_soul_staff(root):
        prof = []
        for i in range(16):
            z = -0.66 + i * 0.068
            prof += [(z, 0.0135), (z + 0.03, 0.0175), (z + 0.05, 0.0135)]
        prof = [(-0.67, 0.0)] + prof + [(0.43, 0.0)]
        lathe(root, prof, BONE, seg=12, name='spine')
        rings(root, -0.06, 0.06, 3, 0.0195, LEATHER_DARK, sx=1, sy=1, w=0.024)
        cyl(root, 0.024, 0.02, (0, 0, 0.42), m=IRON(), seg=8, name='lantern_base', axis='Z')
        cyl(root, 0.024, 0.016, (0, 0, 0.55), m=IRON(), r2=0.01, seg=8, name='lantern_top', axis='Z')
        for k in range(6):
            a = k / 6 * math.tau
            rod(root, (math.cos(a) * 0.022, math.sin(a) * 0.022, 0.43), (math.cos(a) * 0.022, math.sin(a) * 0.022, 0.545), 0.0028, m=IRON(), seg=6, name=f'bar{k}')
        ball(root, 0.017, (0, 0, 0.49), scale=(1, 1, 1.5), m=glow('soul', 4.0), name='wisp')
        ball(root, 0.009, (0, -0.002, 0.485), m=core('soul'), name='wisp_core')
        for s in (-1, 1):
            tube_along(root, [(0, s * 0.01, 0.4), (0, s * 0.04, 0.42), (0, s * 0.06, 0.47), (0, s * 0.055, 0.52)], 0.006, BONE, seg=8, name=f'horn{s}')
        cyl(root, 0.003, 0.03, (0, 0, 0.57), m=IRON(), seg=6, name='hook', axis='Z')
        return {'muzzle': (0, 0, 0.53), 'head': (0, 0, 0.49), 'glows': ['arm_glow_soul'], 'colour': 'soul', 'spark': 0.055, 'light': 0.3}

    def build_elemental_staff(root):
        oval(root, -0.66, 0.4, 0.0155, WOOD_DARK, sx=1, sy=1)
        for z in (-0.5, -0.25, 0.2, 0.35):
            cyl(root, 0.0175, 0.014, (0, 0, z), m=GOLD(), seg=16, bev=0.002, name=f'band{z}', axis='Z')
        rings(root, -0.06, 0.06, 3, 0.019, LEATHER, sx=1, sy=1, w=0.024)
        M.torus(root, 0.05, 0.006, (0, 0, 0.47), (90, 0, 0), m=GOLD(), seg=32, seg2=8, name='ring')
        rod(root, (0, 0, 0.4), (0, 0, 0.42), 0.012, m=GOLD(), seg=12, name='neck')
        for k, (c, a) in enumerate((('orange', 0), ('ice', 90), ('green', 180), ('gold', 270))):
            ball(root, 0.014, (0, math.cos(R(a)) * 0.05, 0.47 + math.sin(R(a)) * 0.05), m=glow(c, 3.0), name=f'orb{k}')
        ball(root, 0.02, (0, 0, 0.47), m=glow('white', 3.0), name='heart')
        return {'muzzle': (0, 0, 0.52), 'head': (0, 0, 0.47), 'glows': ['arm_glow_orange', 'arm_glow_ice', 'arm_glow_green', 'arm_glow_gold', 'arm_glow_white'],
                'colour': 'white', 'spark': 0.06, 'light': 0.3}

    def build_arcane_wand(root):
        lathe(root, [(-0.06, 0.0), (-0.058, 0.012), (-0.05, 0.0135), (0.03, 0.012), (0.045, 0.0105), (0.2, 0.006), (0.215, 0.0)], WOOD_DARK, seg=14, name='wand')
        for z in (-0.052, 0.035, 0.05):
            cyl(root, 0.0135 if z < 0 else 0.0115, 0.006, (0, 0, z), m=WIRE(), seg=14, name=f'band{z}', axis='Z')
        crystal(root, (0, 0, 0.225), 0.008, 0.05, lambda: glow('violet', 3.5))
        return {'muzzle': (0, 0, 0.25), 'head': (0, 0, 0.23), 'glows': ['arm_glow_violet'], 'colour': 'violet', 'spark': 0.035, 'light': 0.15, 'mote_r': 0.03}

    def build_blood_scepter(root):
        lathe(root, [(-0.07, 0.0), (-0.068, 0.016), (-0.055, 0.017), (-0.04, 0.0135), (0.05, 0.0135), (0.2, 0.011), (0.25, 0.016), (0.27, 0.0)], BLACKENED, seg=14,
              name='scepter')
        for k in range(10):
            a = k * 2.4
            z = 0.07 + k * 0.016
            r = 0.012
            rod(root, (math.cos(a) * r * 0.8, math.sin(a) * r * 0.8, z), (math.cos(a) * r * 2.0, math.sin(a) * r * 2.0, z + 0.008), 0.0026, m=glow('blood', 1.0, '_dim'),
                r2=0.0003, seg=5, name=f'thorn{k}')
        for k in range(4):
            a = k / 4 * math.tau
            tube_along(root, [(math.cos(a) * 0.012, math.sin(a) * 0.012, 0.26), (math.cos(a) * 0.03, math.sin(a) * 0.03, 0.29), (math.cos(a) * 0.012, math.sin(a) * 0.012, 0.33)],
                       0.0035, BLACKENED, seg=6, name=f'claw{k}')
        heart = empty('heart', root, (0, 0, 0.3))
        M.flat(ball(heart, 0.022, (0, 0, 0), scale=(0.9, 0.9, 1.15), m=glow('blood', 3.0), name='heart_gem'))
        return {'muzzle': (0, 0, 0.33), 'head': (0, 0, 0.3), 'glows': ['arm_glow_blood'], 'colour': 'blood', 'spark': 0.04, 'light': 0.2, 'mote_r': 0.035}


    RELOAD_HOOKS = {'scifi_launcher': scifi_rocket_hook, 'crystal_cannon': crystal_rocket_hook}

    # Reloads of guns whose layout's own reloads do not fit them (models.py RELOADS has the format;
    # 'elbows' instead of 'holds' keeps the layout's own two hands).
    CUSTOM_RELOADS = {
        # The energy cannon vents: its lid thrown open, then shut again as the glow comes back.
        'energy_cannon': [
            dict(off=(-0.02, 0.0, 0.07), rot=(10, 16, 2), set=[('move', 'vent', (0, -0.01, 0.035), (-38, 0, 0))],
                 elbows=((0.24, -0.1, -0.4), (-0.2, -0.2, -0.22))),
            dict(off=(-0.02, 0.0, 0.03), rot=(4, 6, -2), set=[('move', 'vent', (0, 0, 0.012), (-12, 0, 0))],
                 elbows=((0.24, -0.1, -0.4), (-0.2, -0.2, -0.22))),
        ],
        # The harpoon gun: swung up and to the left, a fresh harpoon slid into the barrel, then home.
        'harpoon': [
            dict(off=(0.03, 0.04, -0.05), rot=(12, 0, 14), set=[('show', 'harpoon'), ('move', 'harpoon', (0, 0.22, 0), (0, 0, 0))],
                 holds=[M.hold('rifle', 'R', elbow=(0.24, -0.08, -0.45)),
                        dict(side='L', parent='harpoon', hug=0, at=(0, 0.5, 0.075), up=(0, 1, 0), back=(-1, 0, 0.3), elbow=(-0.2, 0.22, -0.45),
                             view_elbow=True, thumb='fist', cup=0.2)]),
            dict(off=(0.03, 0.04, -0.05), rot=(12, 0, 14), set=[('show', 'harpoon'), ('move', 'harpoon', (0, 0.04, 0), (0, 0, 0))],
                 holds=[M.hold('rifle', 'R', elbow=(0.24, -0.08, -0.45)),
                        dict(side='L', parent='harpoon', hug=0, at=(0, 0.5, 0.075), up=(0, 1, 0), back=(-1, 0, 0.3), elbow=(-0.2, 0.22, -0.45),
                             view_elbow=True, thumb='fist', cup=0.2)]),
        ],
    }

    # ----------------------------------------------------------------- thrown weapons
    # Built like the melee weapons: the right hand's grip at the origin, its grip axis along +Z,
    # the back of the hand towards +X. 'thrown' is what leaves the hand.
    FLINT = lambda: mat('arm_flint', (0.07, 0.065, 0.06), 0.0, 0.25)
    FLINT_EDGE = lambda: mat('arm_flint_edge', (0.36, 0.33, 0.29), 0.0, 0.35)
    SINEW = lambda: mat('arm_sinew', (0.55, 0.45, 0.3), 0.0, 0.7)
    BARK = lambda: mat('arm_bark', (0.16, 0.1, 0.06), 0.0, 0.85)
    RAW_WOOD = lambda: mat('arm_raw_wood', (0.36, 0.25, 0.13), 0.0, 0.7)
    PALE_ASH = lambda: mat('arm_pale_ash', (0.62, 0.48, 0.3), 0.0, 0.5)
    RED_LEATHER = lambda: mat('arm_red_leather', (0.38, 0.06, 0.035), 0.0, 0.6)
    CANE = lambda: mat('arm_cane', (0.5, 0.42, 0.2), 0.0, 0.45)
    CANE_NODE = lambda: mat('arm_cane_node', (0.3, 0.22, 0.09), 0.0, 0.5)
    FIBRE = lambda: mat('arm_fibre', (0.85, 0.8, 0.68), 0.0, 0.9)
    STONE_GREY = lambda: mat('arm_stone_grey', (0.24, 0.23, 0.21), 0.0, 0.8)
    STONE_WARM = lambda: mat('arm_stone_warm', (0.3, 0.25, 0.19), 0.0, 0.85)
    EARTH = lambda: mat('arm_earth', (0.12, 0.085, 0.05), 0.0, 0.95)

    def rock_shape(parent, loc, size, m, seed, name='rock'):
        return M.rock(parent, size, loc, (0, 0, seed * 37), m=m(), seed=seed, name=name)

    def build_throwing_rock(root):
        t = empty('thrown', root)
        rock_shape(t, (-0.024, 0.004, 0.002), (0.042, 0.037, 0.034), STONE_GREY, 5)
        return {'muzzle': (-0.024, 0.004, 0.002), 'thrown': t}

    def flint_head(parent, z0, name='head'):
        pts = [(-0.007, z0), (0.007, z0), (0.024, z0 + 0.06), (0.02, z0 + 0.12), (0.0, z0 + 0.17), (-0.02, z0 + 0.12), (-0.024, z0 + 0.06)]
        h = blade(parent, pts, 0.009, body=FLINT, edge=FLINT_EDGE, edge_w=0.005, name=name)
        for ob in h.children:
            M.flat(ob)
        # knapping scars: little flat facets on both faces
        for s in (-1, 1):
            for k, (y, z) in enumerate(((0.008, z0 + 0.05), (-0.009, z0 + 0.08), (0.006, z0 + 0.11), (-0.004, z0 + 0.135))):
                M.flat(ball(parent, 0.008, (s * 0.003, y, z), scale=(0.35, 1, 1.4), m=FLINT_EDGE() if k % 2 else FLINT(), name=f'{name}_scar{s}{k}'))
        return z0 + 0.17

    def javelin(parent, kind, z0=-0.68, z1=0.86, name='jav'):
        """A javelin along Z from its butt z0; returns the tip's height."""
        if kind == 'harpoon':
            return throwing_harpoon(parent, z0, z1, name=name)
        if kind == 'flint':
            import random
            rnd = random.Random(2)
            prof = [(z0 - 0.005, 0.0), (z0, 0.008)]
            z = z0
            while z < z1 - 0.02:
                z = min(z1, z + 0.12)
                prof.append((z, 0.0105 + rnd.uniform(-0.0015, 0.0015)))
            prof.append((z1, 0.009))
            prof.append((z1 + 0.002, 0.0))
            lathe(parent, prof, RAW_WOOD, seg=8, name=f'{name}_shaft')
            for k, z in enumerate((z0 + 0.25, z0 + 0.7, z0 + 1.1)):
                M.flat(ball(parent, 0.006, (0.009, 0.0, z), scale=(0.6, 1, 1.8), m=BARK(), name=f'{name}_knot{k}'))
            rings(parent, z1 - 0.06, z1 + 0.03, 6, 0.0128, SINEW, sx=1, sy=1, w=0.009, name=f'{name}_lash')
            rings(parent, -0.07, 0.05, 6, 0.0125, SINEW, sx=1, sy=1, w=0.012, name=f'{name}_grip')
            tip = flint_head(parent, z1 - 0.02, name=f'{name}_head')
            return tip
        # bronze: a straight, finished ash shaft, a socketed leaf head, a butt spike and a red grip
        oval(parent, z0, z1, 0.0102, PALE_ASH, sx=1, sy=1, seg=12, name=f'{name}_shaft')
        cyl(parent, 0.0116, 0.06, (0, 0, z0 - 0.02), m=BRONZE(), r2=0.002, seg=10, name=f'{name}_butt', axis='Z')
        oval(parent, -0.065, 0.06, 0.0122, RED_LEATHER, sx=1, sy=1, seg=12, name=f'{name}_grip')
        rings(parent, -0.065, 0.06, 2, 0.0128, RED_LEATHER, sx=1, sy=1, w=0.008, name=f'{name}_grip_edge')
        cyl(parent, 0.0118, 0.08, (0, 0, z1 + 0.03), m=BRONZE(), r2=0.0085, seg=12, bev=0.001, name=f'{name}_socket', axis='Z')
        cyl(parent, 0.0128, 0.008, (0, 0, z1 - 0.006), m=BRONZE(), seg=12, name=f'{name}_collar', axis='Z')
        pts = [(-0.006, z1 + 0.07), (0.006, z1 + 0.07), (0.022, z1 + 0.12), (0.02, z1 + 0.17), (0.0, z1 + 0.24), (-0.02, z1 + 0.17), (-0.022, z1 + 0.12)]
        blade(parent, pts, 0.007, body=BRONZE, edge=GOLD, edge_w=0.0045, name=f'{name}_head')
        box(parent, (0.0085, 0.006, 0.13), (0, 0, z1 + 0.135), m=BRONZE(), bev=0.001, name=f'{name}_midrib')
        return z1 + 0.24

    def build_flint_javelin(root):
        t = empty('thrown', root)
        tip = javelin(t, 'flint')
        return {'muzzle': (0, 0, tip), 'thrown': t}

    def build_bronze_javelin(root):
        t = empty('thrown', root)
        tip = javelin(t, 'bronze')
        return {'muzzle': (0, 0, tip), 'thrown': t}

    def star_shape(parent, loc=(0, 0, 0), rot=(0, 0, 0), r=0.048, name='star'):
        """A flat four-point star with hooked points and a hole: the outline in the (y, z) plane."""
        e = empty(name, parent, loc, rot)
        pts = []
        for k in range(4):
            a = k * 90
            for da, rr in ((-45, 0.015), (-12, 0.024), (0, r), (14, 0.018)):
                pts.append((math.cos(R(a + da)) * rr, math.sin(R(a + da)) * rr))
        blade(e, pts, 0.0028, body=STEEL, edge=EDGE, edge_w=0.004, name=f'{name}_plate')
        cyl(e, 0.0075, 0.0034, (0, 0, 0), m=BORE(), seg=16, name=f'{name}_hole', axis='X')
        M.torus(e, 0.0095, 0.0014, (0, 0, 0), (0, 90, 0), m=STEEL(), seg=18, seg2=6, name=f'{name}_ring')
        return e

    def build_throwing_star(root):
        # A stack of three held upright in the fist, the lowest point gripped; the outermost is thrown.
        for k in range(2):
            star_shape(root, (-0.004 - k * 0.0034, 0, 0.055), (5 * (k + 1), 0, 0), name=f'kept{k}')
        t = empty('thrown', root)
        star_shape(t, (0.0032, 0, 0.055), (0, 0, 0), name='top')
        return {'muzzle': (0, 0, 0.055), 'thrown': t}

    def dart_shape(parent, loc=(0, 0, 0), rot=(0, 0, 0), colour=None, name='dart'):
        """A weighted steel dart along +Z: point, knurled barrel, shaft and three small fins."""
        e = empty(name, parent, loc, rot)
        cyl(e, 0.0018, 0.03, (0, 0, 0.055), m=STEEL(), r2=0.0004, seg=8, name=f'{name}_point', axis='Z')
        cyl(e, 0.0042, 0.045, (0, 0, 0.02), m=DARK_STEEL(), r2=0.0032, seg=10, bev=0.0006, name=f'{name}_barrel', axis='Z')
        for i in range(5):
            cyl(e, 0.0046, 0.0025, (0, 0, 0.004 + i * 0.008), m=STEEL(), seg=10, name=f'{name}_knurl{i}', axis='Z')
        cyl(e, 0.0022, 0.035, (0, 0, -0.02), m=BRASS(), seg=8, name=f'{name}_shaft', axis='Z')
        for k in range(3):
            prism(e, [(0.0, -0.038), (0.0, -0.018), (0.009, -0.03), (0.01, -0.04)], 0.0008, rot=(0, 0, k * 120 + 90), m=(colour or PAINT_RED)(), bev=0,
                  name=f'{name}_fin{k}')
        return e

    def build_throwing_darts(root):
        dart_shape(root, (0.0, -0.0085, 0.0), (6, 0, 0), name='kept0')
        dart_shape(root, (0.0, 0.0085, 0.0), (-6, 0, 0), name='kept1')
        t = empty('thrown', root)
        dart_shape(t, (-0.003, 0.0, 0.004), name='front')
        return {'muzzle': (-0.003, 0.0, 0.074), 'thrown': t}

    def blow_dart(parent, loc=(0, 0, 0), rot=(0, 0, 0), name='bdart'):
        """A thin needle dart along +Z, a tuft of fibre at the back."""
        e = empty(name, parent, loc, rot)
        cyl(e, 0.0012, 0.08, (0, 0, 0.02), m=WOOD_DARK(), r2=0.0007, seg=6, name=f'{name}_needle', axis='Z')
        cyl(e, 0.0009, 0.012, (0, 0, 0.065), m=STEEL(), r2=0.0002, seg=6, name=f'{name}_tip', axis='Z')
        ball(e, 0.0055, (0, 0, -0.022), scale=(1, 1, 1.6), m=FIBRE(), name=f'{name}_tuft')
        return e

    def blowgun_tube(parent, z0=-0.12, z1=1.0, name='tube'):
        cyl(parent, 0.0098, z1 - z0, (0, 0, (z0 + z1) / 2), m=CANE(), seg=12, name=f'{name}_cane', axis='Z')
        z = z0 + 0.22
        k = 0
        while z < z1 - 0.05:
            cyl(parent, 0.0108, 0.008, (0, 0, z), m=CANE_NODE(), seg=12, bev=0.001, name=f'{name}_node{k}', axis='Z')
            z += 0.24
            k += 1
        cyl(parent, 0.017, 0.05, (0, 0, z0 - 0.01), m=BONE(), r2=0.0105, seg=14, bev=0.002, name=f'{name}_mouthpiece', axis='Z')
        cyl(parent, 0.0062, 0.004, (0, 0, z0 - 0.036), m=BORE(), seg=12, name=f'{name}_mouth', axis='Z')
        cyl(parent, 0.0112, 0.02, (0, 0, z1 - 0.005), m=WOOD_DARK(), seg=12, bev=0.001, name=f'{name}_tip', axis='Z')
        cyl(parent, 0.0055, 0.004, (0, 0, z1 + 0.0055), m=BORE(), seg=10, name=f'{name}_bore', axis='Z')
        for zc in (0.0, 0.3, z1 - 0.12):
            rings(parent, zc - 0.035, zc + 0.035, 5, 0.0112, CORD, sx=1, sy=1, w=0.0055, name=f'{name}_bind{zc:.2f}')

    def build_blowgun(root):
        blowgun_tube(root)
        nd = empty('new_dart', root, (0, 0, -0.2))
        blow_dart(nd, name='nd')
        return {'muzzle': (0, 0, 1.006), 'new_dart': nd}

    def ub(hand, U, B, *elbows):
        """A frame from the hand's place, its grip axis U and the back of the hand's direction B."""
        U, B = Vector(U).normalized(), Vector(B)
        return (hand, tuple(U), tuple(U.cross(B)), *elbows)

    KEYS['rock'] = {
        'idle': ub((0.19, 0.3, -0.17), (-0.75, 0.45, 0.45), (0.35, 0.1, -0.93), (0.32, 0.1, -0.48)),
        'draw1': ub((0.19, 0.24, -0.07), (-0.4, 0.2, 0.9), (0.6, -0.8, 0.0), (0.4, 0.0, -0.32)),
        'draw2': ub((0.2, 0.2, -0.04), (-0.2, 0.0, 0.98), (0.5, -0.85, 0.1), (0.42, -0.06, -0.28)),
        'fire1': ub((0.07, 0.42, -0.1), (-0.9, 0.35, 0.1), (0.1, -0.15, 1.0), (0.26, 0.15, -0.42)),
        'aim': ub((0.1, 0.32, -0.14), (-0.75, 0.45, 0.45), (0.35, 0.1, -0.93), (0.3, 0.06, -0.46)),
        'aimfire': ub((0.03, 0.44, -0.09), (-0.9, 0.35, 0.1), (0.1, -0.15, 1.0), (0.24, 0.16, -0.4)),
    }
    KEYS['javelin'] = {
        'idle': ub((0.17, 0.3, -0.12), (-0.12, 1, 0.1), (0.5, -0.1, 0.85), (0.34, 0.06, -0.42)),
        'draw1': ub((0.2, 0.2, -0.07), (-0.1, 1, 0.14), (0.5, -0.1, 0.85), (0.4, -0.04, -0.32)),
        'draw2': ub((0.22, 0.15, -0.045), (-0.08, 1, 0.18), (0.5, -0.1, 0.85), (0.42, -0.1, -0.26)),
        'fire1': ub((0.06, 0.44, -0.07), (-0.9, 0.4, 0.1), (0.1, -0.1, 1.0), (0.26, 0.16, -0.4)),
        'aim': ub((0.13, 0.22, -0.08), (-0.132, 1, 0.082), (0.5, -0.1, 0.85), (0.34, 0.0, -0.38)),
        'aimfire': ub((0.03, 0.46, -0.06), (-0.9, 0.4, 0.1), (0.1, -0.1, 1.0), (0.24, 0.18, -0.4)),
    }
    KEYS['star'] = {
        'idle': ub((0.17, 0.3, -0.16), (-0.25, 0.35, 0.9), (0.35, -0.9, 0.25), (0.32, 0.1, -0.44)),
        'draw1': ub((0.14, 0.22, -0.09), (0.45, -0.2, 0.87), (0.3, -0.8, -0.5), (0.3, 0.0, -0.36)),
        'fire1': ub((0.05, 0.42, -0.12), (-0.6, 0.75, 0.25), (0.2, -0.3, 0.93), (0.25, 0.15, -0.42)),
        'aim': ub((0.1, 0.3, -0.14), (-0.25, 0.35, 0.9), (0.35, -0.9, 0.25), (0.3, 0.06, -0.46)),
        'aimfire': ub((0.03, 0.44, -0.11), (-0.6, 0.75, 0.25), (0.2, -0.3, 0.93), (0.22, 0.16, -0.42)),
    }
    KEYS['darts'] = {
        'idle': ub((0.17, 0.3, -0.16), (-0.3, 0.75, 0.6), (0.9, 0.1, 0.4), (0.32, 0.1, -0.44)),
        'draw1': ub((0.15, 0.17, -0.06), (-0.1, 0.45, 0.89), (0.8, -0.4, 0.3), (0.34, -0.02, -0.34)),
        'fire1': ub((0.06, 0.42, -0.08), (-0.15, 0.95, 0.1), (0.8, 0.0, 0.6), (0.26, 0.16, -0.4)),
        'aim': ub((0.1, 0.26, -0.08), (-0.35, 0.92, 0.25), (0.9, 0.1, 0.4), (0.3, 0.05, -0.4)),
        'aimfire': ub((0.03, 0.44, -0.07), (-0.15, 0.95, 0.1), (0.8, 0.0, 0.6), (0.22, 0.18, -0.4)),
    }
    BLOW_B = (0.5, 0.0, -0.85)  # the right hand under the tube, its back down and to the right
    KEYS['blow'] = {
        'idle': ub((0.1, 0.32, -0.2), (-0.12, 1, 0.08), BLOW_B, (0.3, 0.05, -0.45), (-0.12, 0.3, -0.45)),
        'fire1': ub((0.0, 0.17, -0.045), (0, 1, 0.03), BLOW_B, (0.2, -0.05, -0.4), (-0.15, 0.25, -0.38)),
        'fire2': ub((0.04, 0.21, -0.08), (-0.04, 1, 0.08), BLOW_B, (0.24, -0.02, -0.42), (-0.14, 0.27, -0.4)),
        'aim': ub((0.0, 0.17, -0.045), (0, 1, 0.03), BLOW_B, (0.2, -0.05, -0.4), (-0.15, 0.25, -0.38)),
        'aimfire': ub((0.0, 0.17, -0.045), (0, 1, 0.03), BLOW_B, (0.2, -0.05, -0.4), (-0.15, 0.25, -0.38)),
        'reload1': ub((0.1, 0.36, -0.05), (0.5, 0.78, 0.38), (0.4, -0.3, -0.85), (0.3, 0.05, -0.42), (-0.2, 0.1, -0.45)),
        'reload2': ub((0.1, 0.36, -0.05), (0.5, 0.78, 0.38), (0.4, -0.3, -0.85), (0.3, 0.05, -0.42), (-0.2, 0.1, -0.45)),
    }

    # ---- the world pictures: pickups (bundles, piles, pouches), projectiles in flight, stuck, at rest

    def cut_below(root, z=0.0):
        """bows.py's cut_below: cut away every part of the meshes under `root` below the height z."""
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

    def clods(root, seed=31):
        for k, (x, y, s) in enumerate(((0.012, 0.0, 0.016), (-0.012, 0.012, 0.011), (0.0, -0.014, 0.012), (0.024, 0.012, 0.008))):
            M.rock(root, (s, s, s * 0.5), (x, y, -0.002), (0, 0, k * 40), m=EARTH(), seed=seed + k, name=f'clod{k}')

    def stuck(root, make, length, buried, tilt, thick=1.0):
        """Something long (built along +Z from 0 to `length`) stuck in the floor at `tilt` degrees from
        level, `buried` of it in the ground (drawn `thick` times thicker than life)."""
        d = Vector((math.cos(R(tilt)), 0, -math.sin(R(tilt))))  # butt to tip, into the ground
        start = -d * length * (1 - buried)
        q = d.to_track_quat('Z', 'Y').to_euler()
        e = empty('stuck', root, tuple(start), tuple(math.degrees(a) for a in q))
        e.scale = (thick, thick, 1.0)
        make(e)
        cut_below(e, 0.0)
        clods(root)

    def pile_of_rocks(root):
        for k, (loc, size, m) in enumerate((((0.0, 0.0, 0.03), (0.042, 0.037, 0.032), STONE_GREY), ((0.07, 0.02, 0.026), (0.036, 0.032, 0.026), STONE_WARM),
                                            ((-0.06, 0.03, 0.025), (0.034, 0.03, 0.025), STONE_WARM), ((0.025, -0.045, 0.024), (0.03, 0.028, 0.024), STONE_GREY),
                                            ((0.03, 0.01, 0.07), (0.033, 0.03, 0.026), STONE_GREY))):
            rock_shape(root, loc, size, m, 11 + k, name=f'pile{k}')

    def bundle(root, kind):
        """Three javelins side by side along X, tied with two cords."""
        for k, (y, z) in enumerate(((-0.014, 0.012), (0.014, 0.012), (0.0, 0.036))):
            e = empty(f'jav{k}', root, (-0.15 + k * 0.05, y, z), (0, 90, (k - 1) * 3))
            e.scale = (2.0, 2.0, 1.0)  # drawn thicker than life, or the shafts vanish at 64 pixels
            javelin(e, kind, name=f'j{k}')
        for x in (-0.35, 0.3):
            M.torus(root, 0.03, 0.0035, (x, 0, 0.022), (0, 90, 0), m={'flint': SINEW, 'bronze': RED_LEATHER}.get(kind, ROPE)(), seg=20, seg2=6, name=f'tie{x}')

    def star_stack(root):
        for k in range(4):
            star_shape(root, (0.01 * (k % 2), -0.006 * k, 0.003 + k * 0.0032), (0, 90, k * 21), name=f'stack{k}')

    def dart_roll(root):
        """A rolled leather pouch, its flap open, four darts' fins and shafts standing out of it."""
        lathe(empty('roll_axis', root, (0, 0, 0.026), (0, 90, 0)), [(-0.06, 0.0), (-0.058, 0.026), (0.06, 0.026), (0.062, 0.0)], LEATHER, seg=18, name='roll')
        for x in (-0.035, 0.035):
            M.torus(root, 0.027, 0.003, (x, 0, 0.026), (0, 90, 0), m=LEATHER_DARK(), seg=20, seg2=6, name=f'tie{x}')
        box(root, (0.1, 0.07, 0.004), (0.0, -0.05, 0.002), (0, 0, 0), LEATHER(), bev=0.001, name='flap')
        for k in range(4):
            dart_shape(root, (-0.04 + k * 0.026, 0.0, 0.03), (-75 + k * 6, 0, 0), colour=(PAINT_RED, BRASS, PAINT_RED, BRASS)[k], name=f'roll_dart{k}')

    def dart_pouch(root):
        """A small leather pouch of blow darts, its tufts showing at the mouth."""
        lathe(root, [(0.0, 0.0), (0.004, 0.024), (0.03, 0.03), (0.06, 0.024), (0.07, 0.018), (0.072, 0.0)], LEATHER, seg=16, name='pouch')
        M.torus(root, 0.019, 0.003, (0, 0, 0.064), (0, 0, 0), m=CORD(), seg=18, seg2=6, name='pouch_cord')
        for k in range(5):
            a = k / 5 * math.tau
            blow_dart(root, (math.cos(a) * 0.008, math.sin(a) * 0.008, 0.07), (180 + math.cos(a) * 8, math.sin(a) * 8, 0), name=f'pd{k}')

    def gun_harpoon_bundle(root):
        for k, (y, z) in enumerate(((-0.012, 0.01), (0.012, 0.01), (0.0, 0.03))):
            e = empty(f'gh{k}', root, (-0.2 + k * 0.02, y, z), (0, 90, (k - 1) * 4))
            e.scale = (1.8, 1.8, 1.0)
            gun_harpoon(e, name=f'gh{k}')
        M.torus(root, 0.026, 0.0035, (0.0, 0, 0.018), (0, 90, 0), m=ROPE(), seg=20, seg2=6, name='tie')

    def sling_coiled(root):
        ball(root, 0.026, (0, 0, 0.012), scale=(1.2, 0.8, 0.45), m=LEATHER(), name='pouch')
        for k in range(3):
            M.torus(root, 0.06 + k * 0.012, 0.0035, (0.05 + k * 0.01, 0.01 * k, 0.004 + k * 0.004), (0, 0, 0), m=ROPE(), seg=24, seg2=6, name=f'coil{k}')
        M.torus(root, 0.013, 0.0035, (0.13, 0.02, 0.004), (0, 0, 0), m=ROPE(), seg=14, seg2=6, name='finger_loop')

    def lying_along_x(make, thick=1.0):
        def build(root):
            e = empty('lying', root, (0, 0, 0.012), (0, 90, 0))
            e.scale = (thick, thick, 1.0)
            make(e)
        return build

    def thick_x(make, t):
        """A projectile flying along X drawn `t` times thicker than life (as bows.py draws its arrows)."""
        def build(root):
            e = empty('thick', root)
            e.scale = (1.0, t, t)
            make(e)
        return build

    def jav_flying(kind, z1, off):
        def build(root):
            e = empty('f', root, (-off, 0, 0), (0, 90, 0))
            e.scale = (2.0, 2.0, 1.0)
            javelin(e, kind, z0=0.0, z1=z1, name='f')
        return build

    # ---- slingshots, the shepherd's sling and the throwing harpoon
    CUR = {'frame': None}  # the frame being built (the slingshots' bands stretch with it)
    RUBBER_TAN = lambda: mat('arm_rubber_tan', (0.55, 0.38, 0.18), 0.0, 0.55)
    RUBBER_GREEN = lambda: mat('arm_rubber_green', (0.12, 0.4, 0.1), 0.0, 0.45)
    ROPE = lambda: mat('arm_rope', (0.5, 0.42, 0.28), 0.0, 0.9)
    SLING_DRAW = {'idle': 0.04, 'draw1': 0.09, 'draw2': 0.15, 'fire1': -0.02, 'aim': 0.15, 'aimfire': -0.02}

    def bands_and_pouch(root, tips, colour, pouch_m, stone=True):
        """Two bands from the fork's tips back to a pouch (drawn back as far as this frame wants)."""
        d = SLING_DRAW.get(CUR['frame'], 0.03)
        z = tips[0][2]
        # local +Y is towards the eye: drawn back and down, under the fork. At rest (d 0.04) it stays
        # high: lower, the two hands meet on the handle and the hand placement fails.
        p = Vector((0.0, d, z - (0.08 if d <= 0.05 else 0.17) * max(d, 0) / 0.15))
        pouch = empty('pouch', root, tuple(p))
        box(pouch, (0.034, 0.012, 0.022), (0, -0.004, 0), m=pouch_m(), bev=0.004, name='pouch_leather')
        for s, tip in zip((-1, 1), tips):
            end = p + Vector((s * 0.016, 0.0, 0.0))
            mid = Vector(tip).lerp(end, 0.5) + Vector((0, 0, -0.004 if d < 0.1 else 0.0))
            tube_along(root, [tuple(tip), tuple(mid), tuple(end)], 0.0032, colour, seg=8, name=f'band{s}')
        t = empty('thrown', root)
        if stone:
            rock_shape(t, tuple(p + Vector((0, 0.008, 0))), (0.012, 0.011, 0.011), STONE_GREY, 3, name='pebble')
        return pouch, t, p

    def build_wooden_slingshot(root):
        lathe(root, [(-0.075, 0.0), (-0.072, 0.014), (0.0, 0.0145), (0.045, 0.016), (0.06, 0.0)], RAW_WOOD, seg=10, name='handle')
        for k, z in enumerate((-0.06, 0.04)):
            M.flat(ball(root, 0.005, (0.012, 0.0, z), scale=(0.6, 1, 1.6), m=BARK(), name=f'knot{k}'))
        rings(root, -0.05, 0.03, 6, 0.0155, LEATHER_DARK, sx=1, sy=1, w=0.008, name='wrap')
        tips = []
        for s in (-1, 1):
            pts = [(0, 0, 0.045), (s * 0.02, 0, 0.075), (s * 0.034, 0, 0.11), (s * 0.036, 0, 0.14)]
            tube_along(root, pts, 0.0105, RAW_WOOD, seg=8, name=f'prong{s}')
            M.torus(root, 0.0112, 0.0028, (s * 0.036, 0, 0.128), (0, 0, 0), m=CORD(), seg=12, seg2=6, name=f'tie{s}')
            tips.append((s * 0.036, 0.0, 0.128))
        pouch, t, p = bands_and_pouch(root, tips, RUBBER_TAN, LEATHER)
        return {'muzzle': (0, 0, 0.128), 'thrown': t, 'pouch': pouch, 'pouch_at': tuple(p)}

    def build_hunting_slingshot(root):
        oval(root, -0.08, 0.04, 0.0148, RUBBER, sx=1, sy=1.1, name='grip')
        for k in range(4):
            cyl(root, 0.0156, 0.006, (0, 0, -0.065 + k * 0.028), m=BLACKENED(), seg=14, name=f'finger_groove{k}', axis='Z').scale = (1, 1.1, 1)
        tips = []
        for s in (-1, 1):
            pts = [(0, 0, 0.03), (s * 0.026, 0, 0.06), (s * 0.04, 0, 0.1), (s * 0.04, 0, 0.14)]
            tube_along(root, pts, 0.0055, BLACKENED, seg=8, name=f'frame{s}')
            cyl(root, 0.0075, 0.014, (s * 0.04, 0, 0.136), m=STEEL(), seg=12, name=f'band_clamp{s}', axis='Z')
            tips.append((s * 0.04, 0.0, 0.136))
        # the wrist brace: a bar from the grip's foot back along the forearm, and a padded cradle
        tube_along(root, [(0, 0, -0.08), (0, -0.03, -0.1), (0, -0.09, -0.09), (0, -0.16, -0.075)], 0.005, BLACKENED, seg=8, name='brace')
        box(root, (0.045, 0.05, 0.008), (0, -0.165, -0.07), (-8, 0, 0), RUBBER(), bev=0.003, name='cradle')
        ball(root, 0.005, (0.0, 0.012, 0.12), m=glow('orange', 2.0), name='sight_bead')
        pouch, t, p = bands_and_pouch(root, tips, RUBBER_GREEN, LEATHER_DARK)
        return {'muzzle': (0, 0, 0.136), 'thrown': t, 'pouch': pouch, 'pouch_at': tuple(p)}

    # The shepherd's sling: held by the cords' ends in the right hand, the pouch where the frame wants
    # it (camera space; in idle the left hand holds the loaded pouch).
    SLING_POUCH = {
        'idle': (-0.03, 0.36, -0.16), 'draw1': (-0.26, 0.34, 0.16), 'draw2': (0.12, 0.42, 0.2),
        'fire1': (-0.06, 0.8, 0.04), 'aim': (0.0, 0.6, -0.08), 'aimfire': (-0.02, 0.95, 0.0),
    }

    def build_shepherds_sling(root):
        # the finger loop and the release knot in the fist; the rest is made when the frame is placed
        M.torus(root, 0.012, 0.003, (0, 0, -0.02), (0, 90, 0), m=ROPE(), seg=14, seg2=6, name='finger_loop')
        ball(root, 0.007, (0, 0, 0.02), m=ROPE(), name='release_knot')
        cyl(root, 0.0035, 0.05, (0, 0, 0.0), m=ROPE(), seg=6, name='cord_ends', axis='Z')
        return {'muzzle': (0, 0.0, 0.3), 'sling': True}

    def sling_pre(root, parts, frame):
        """Make the cords and the pouch for this frame: from the fist to where SLING_POUCH puts it."""
        bpy.context.view_layer.update()
        inv = root.matrix_world.inverted()
        p = inv @ Vector(SLING_POUCH[frame])
        a = Vector((0, 0, 0.02))
        side = (p - a).cross(Vector((1, 0, 0)))
        side = side.normalized() * 0.018 if side.length > 1e-6 else Vector((0, 0.018, 0))
        released = frame in ('fire1', 'aimfire')
        for s in (-1, 1):
            end = p + side * s
            if released and s == 1:
                # the let-go cord trails loose behind the pouch
                pts = [a, a.lerp(end, 0.3) + side * 1.5, end + (p - a).normalized() * 0.05, end]
            else:
                sag = Vector((0, 0, -0.03)) if frame == 'idle' else Vector((0, 0, 0))
                pts = [a, a.lerp(end, 0.5) + sag, end]
            tube_along(root, [tuple(q) for q in pts], 0.0028, ROPE, seg=6, name=f'cord{s}')
        pouch = empty('pouch', root, tuple(p))
        pouch.rotation_euler = (p - a).to_track_quat('Y', 'Z').to_euler()
        ball(pouch, 0.022, (0, 0, 0), scale=(1.2, 0.5, 0.9), m=LEATHER(), name='pouch_leather')
        t = empty('thrown', root)
        if not released:
            rock_shape(t, tuple(p), (0.017, 0.016, 0.015), STONE_WARM, 4, name='sling_stone')
        parts['pouch'] = pouch
        parts['muzzle'] = tuple(p)

    def harpoon_head(parent, z, barbs=2, name='hh'):
        cyl(parent, 0.009, 0.05, (0, 0, z + 0.02), m=IRON(), r2=0.007, seg=10, name=f'{name}_socket', axis='Z')
        cyl(parent, 0.008, 0.09, (0, 0, z + 0.09), m=IRON(), r2=0.0008, seg=8, name=f'{name}_point', axis='Z')
        for k in range(barbs):
            ang = k * 360 / barbs
            e = empty(f'{name}_b{k}', parent, (0, 0, z + 0.07), (0, 0, ang))
            prism(e, [(0.0, 0.0), (0.0, 0.03), (0.024, -0.012), (0.014, -0.004)], 0.004, m=IRON(), bev=0.0005, name=f'{name}_barb{k}')
        return z + 0.135

    def throwing_harpoon(parent, z0=-0.62, z1=0.8, name='th'):
        oval(parent, z0, z1, 0.0118, WOOD_DARK, sx=1, sy=1, seg=12, name=f'{name}_shaft')
        rings(parent, -0.06, 0.06, 5, 0.0132, ROPE, sx=1, sy=1, w=0.01, name=f'{name}_grip')
        tip = harpoon_head(parent, z1, name=f'{name}_head')
        # the rope: tied below the head, along the shaft to a coil at the butt
        rings(parent, z1 - 0.03, z1 + 0.005, 3, 0.0135, ROPE, sx=1, sy=1, w=0.006, name=f'{name}_tie')
        tube_along(parent, [(0.013, 0, z1 - 0.02), (0.016, 0.004, 0.4), (0.016, 0.0, 0.08), (0.015, -0.004, -0.3), (0.02, 0, z0 + 0.1)], 0.0025, ROPE, seg=6,
                   name=f'{name}_rope')
        for k in range(3):
            M.torus(parent, 0.04 + k * 0.004, 0.0032, (0.03, 0, z0 + 0.1 - k * 0.012), (0, 90, 0), m=ROPE(), seg=18, seg2=6, name=f'{name}_coil{k}')
        return tip

    def build_throwing_harpoon(root):
        t = empty('thrown', root)
        tip = throwing_harpoon(t)
        return {'muzzle': (0, 0, tip), 'thrown': t}

    def gun_harpoon(parent, name='gh'):
        """The harpoon gun's harpoon along +Z (0 to 0.42): a steel shaft, a barbed point, a line eye."""
        cyl(parent, 0.0045, 0.36, (0, 0, 0.18), m=STEEL(), seg=10, name=f'{name}_shaft', axis='Z')
        cyl(parent, 0.008, 0.05, (0, 0, 0.385), m=STEEL(), r2=0.0005, seg=10, name=f'{name}_point', axis='Z')
        for s in (-1, 1):
            prism(parent, [(0.0, 0.37), (s * 0.018, 0.335), (s * 0.004, 0.35)], 0.003, m=STEEL(), bev=0, name=f'{name}_barb{s}')
        M.torus(parent, 0.006, 0.0015, (0, 0, 0.01), (0, 90, 0), m=STEEL(), seg=12, seg2=6, name=f'{name}_eye')

    KEYS['slingshot'] = {
        'idle': ub((-0.1, 0.4, -0.17), (0.08, 0.12, 0.99), (-1, 0.05, 0.0), (-0.3, 0.12, -0.5), (0.32, 0.08, -0.48)),
        'draw1': ub((-0.07, 0.45, -0.11), (0.05, 0.08, 1), (-1, 0.05, 0.0), (-0.26, 0.18, -0.45), (0.34, 0.0, -0.36)),
        'draw2': ub((-0.04, 0.5, -0.09), (0.03, 0.05, 1), (-1, 0.03, 0.0), (-0.24, 0.24, -0.4), (0.36, -0.06, -0.26)),
        'fire1': ub((-0.04, 0.5, -0.09), (0.03, 0.05, 1), (-1, 0.03, 0.0), (-0.24, 0.24, -0.4), (0.36, -0.06, -0.26)),
        'aim': ub((0.0, 0.5, -0.12), (0.0, 0.03, 1), (-1, 0.0, 0.0), (-0.22, 0.24, -0.42), (0.34, -0.06, -0.28)),
        'aimfire': ub((0.0, 0.5, -0.12), (0.0, 0.03, 1), (-1, 0.0, 0.0), (-0.22, 0.24, -0.42), (0.34, -0.06, -0.28)),
    }
    KEYS['sling'] = {
        'idle': ub((0.16, 0.3, -0.12), (-0.5, 0.2, 0.85), (0.6, -0.2, 0.4), (0.34, 0.06, -0.44), (-0.22, 0.1, -0.5)),
        'draw1': ub((0.14, 0.24, 0.07), (-0.6, 0.3, 0.75), (0.5, -0.7, 0.3), (0.36, 0.0, -0.2)),
        'draw2': ub((0.15, 0.24, 0.08), (0.3, 0.4, 0.86), (0.6, -0.7, 0.1), (0.38, -0.02, -0.2)),
        'fire1': ub((0.08, 0.44, -0.04), (-0.3, 0.9, 0.3), (0.3, 0.0, 0.95), (0.3, 0.16, -0.36)),
        'aim': ub((0.12, 0.26, 0.05), (-0.4, 0.7, 0.6), (0.5, -0.5, 0.6), (0.34, 0.02, -0.24)),
        'aimfire': ub((0.06, 0.46, -0.02), (-0.3, 0.9, 0.3), (0.3, 0.0, 0.95), (0.28, 0.18, -0.34)),
    }
    FRAME_OPTS['slingshot'] = {
        'fire1': dict(hide=['thrown'], left=dict(parent=None, at=(0.0, 0.17, -0.05), open=OPEN_HAND)),
        'aimfire': dict(hide=['thrown'], left=dict(parent=None, at=(0.0, 0.17, -0.05), open=OPEN_HAND)),
    }
    FRAME_OPTS['sling'] = {
        'idle': dict(second=dict(side='L', parent='pouch', hug=0, at=(0, 0, -0.02), up=(1, 0, 0), back=(0, 0, -1), thumb='fist', cup=0.35)),
        'fire1': dict(centre=False), 'aim': dict(centre=False), 'aimfire': dict(centre=False),
    }

    # world picture: (builder, kind, turn (degrees), camera elevation or flying scale (metres across))
    WORLD = {
        'throwing_rock': {
            'pickup': (pile_of_rocks, 'pickup', (0, 0, 20), 30),
            'rest': (lambda r: rock_shape(r, (0, 0, 0.03), (0.042, 0.037, 0.032), STONE_GREY, 5), 'pickup', (0, 0, 0), 14),
            'flying': (lambda r: rock_shape(r, (0, 0, 0), (0.042, 0.037, 0.034), STONE_GREY, 5), 'fly', (20, 0, 30), 0.5),
        },
        'flint_javelin': {
            'pickup': (lambda r: bundle(r, 'flint'), 'pickup', (0, 0, -12), 34),
            'stuck': (lambda r: stuck(r, lambda e: javelin(e, 'flint', z0=0.0, z1=1.34, name='s'), 1.51, 0.22, 58, 1.8), 'pickup', (0, 0, -28), 12),
            'flying': (jav_flying('flint', 1.34, 0.75), 'fly', (0, 0, -18), 1.7),
        },
        'bronze_javelin': {
            'pickup': (lambda r: bundle(r, 'bronze'), 'pickup', (0, 0, -12), 34),
            'stuck': (lambda r: stuck(r, lambda e: javelin(e, 'bronze', z0=0.0, z1=1.3, name='s'), 1.54, 0.2, 58, 1.8), 'pickup', (0, 0, -28), 12),
            'flying': (jav_flying('bronze', 1.3, 0.77), 'fly', (0, 0, -18), 1.7),
        },
        'throwing_star': {
            'pickup': (star_stack, 'pickup', (0, 0, 0), 40),
            'stuck': (lambda r: (star_shape(r, (0, 0, 0.012), (0, -15, 90), r=0.048, name='st'), cut_below(r, 0.0), clods(r)), 'pickup', (0, 0, -20), 14),
            'flying0': (lambda r: star_shape(r, (0, 0, 0), (0, 90, 0), name='f'), 'fly', (-55, 0, 0), 0.5),
            'flying1': (lambda r: star_shape(r, (0, 0, 0), (0, 90, 45), name='f'), 'fly', (-55, 0, 0), 0.5),
        },
        'throwing_darts': {
            'pickup': (dart_roll, 'pickup', (0, 0, -15), 34),
            'stuck': (lambda r: stuck(r, lambda e: dart_shape(e, (0, 0, 0.04), name='s'), 0.1, 0.3, 52, 1.5), 'pickup', (0, 0, -28), 12),
            'flying': (thick_x(lambda r: dart_shape(r, (-0.01, 0, 0), (0, 90, 0), name='f'), 1.8), 'fly', (0, 0, -20), 0.5),
        },
        'wooden_slingshot': {
            'flying': (lambda r: rock_shape(r, (0, 0, 0), (0.014, 0.013, 0.012), STONE_GREY, 3), 'fly', (20, 0, 30), 0.5),
        },
        'hunting_slingshot': {
            'flying': (lambda r: rock_shape(r, (0, 0, 0), (0.014, 0.013, 0.012), STONE_GREY, 3), 'fly', (20, 0, 30), 0.5),
        },
        'shepherds_sling': {
            'pickup': (sling_coiled, 'pickup', (0, 0, 10), 40),
            'flying': (lambda r: rock_shape(r, (0, 0, 0), (0.018, 0.017, 0.016), STONE_WARM, 4), 'fly', (20, 0, 30), 0.5),
        },
        'throwing_harpoon': {
            'pickup': (lambda r: bundle(r, 'harpoon'), 'pickup', (0, 0, -12), 34),
            'stuck': (lambda r: stuck(r, lambda e: throwing_harpoon(e, z0=0.0, z1=1.25, name='s'), 1.38, 0.2, 58, 1.8), 'pickup', (0, 0, -28), 12),
            'flying': (jav_flying('harpoon', 1.25, 0.7), 'fly', (0, 0, -18), 1.7),
        },
        'harpoon_gun': {
            'ammo': (gun_harpoon_bundle, 'pickup', (0, 0, -12), 34),
            'stuck': (lambda r: stuck(r, lambda e: gun_harpoon(e, name='s'), 0.43, 0.25, 55, 1.6), 'pickup', (0, 0, -28), 12),
            'flying': (thick_x(lambda r: gun_harpoon(empty('f', r, (-0.21, 0, 0), (0, 90, 0)), name='f'), 1.6), 'fly', (0, 0, -20), 0.6),
        },
        'blowgun': {
            'pickup': (lying_along_x(lambda e: blowgun_tube(e, z0=-0.55, z1=0.6), 1.8), 'pickup', (0, 0, -14), 30),
            'ammo': (dart_pouch, 'pickup', (0, 0, 0), 24),
            'stuck': (lambda r: stuck(r, lambda e: blow_dart(e, (0, 0, 0.026), name='s'), 0.1, 0.35, 50, 2.0), 'pickup', (0, 0, -28), 12),
            'flying': (thick_x(lambda r: blow_dart(r, (-0.02, 0, 0), (0, 90, 0), name='f'), 2.2), 'fly', (0, 0, -20), 0.5),
        },
    }

    def render_flying(name, meta, build, rot, scale, thick=1.0):
        """A projectile seen from the side, flying right, drawn at a fixed scale (`scale` metres across)."""
        M.clear_scene()
        M.lights_pickup()
        root = empty('item', None, (0, 0, 0), rot)
        build(root)
        cam = bpy.data.cameras.new('fly')
        cam.type = 'ORTHO'
        cam.ortho_scale = scale
        ob = bpy.data.objects.new('fly', cam)
        M.COLL.objects.link(ob)
        ob.location = (0, -2.0, 0)
        ob.rotation_euler = Euler((R(90), 0, 0), 'XYZ')
        scene.camera = ob
        scene.render.resolution_x = M.WALL_PX
        scene.render.resolution_y = M.WALL_PX
        scene.render.resolution_percentage = 100
        M.render(os.path.join(OUT, f'{name}.png'))
        meta[name] = {'scale_m': scale}

    def render_world(wid, meta):
        for pic, (build, kind, rot, x) in WORLD.get(wid, {}).items():
            name = f'world_{wid}_{pic}'
            if kind == 'fly':
                render_flying(name, meta, build, rot, x)
            else:
                M.shoot_pickup(name, meta, build, (0, 0, 0), rot, x)
            print('ARMS world', name, flush=True)


    for _wid, _spec in ARMS.items():
        if _spec['style'] in ('cast', 'wand'):
            _spec['fx'] = cast_fx
        elif _wid == 'harpoon_gun':
            _spec['fx'] = harpoon_fx
        elif _wid == 'tether_gun':
            _spec['fx'] = tether_fx
        elif _wid == 'shepherds_sling':
            _spec['pre'] = sling_pre

    BUILD = {k[len('build_'):]: v for k, v in dict(globals()).items() if k.startswith('build_') and callable(v)}
    GUN_LIE = {'rocket': ((0, 0, 0.06), (0, 0, 35)), 'minigun': ((0, 0, 0.06), (0, 0, 35))}

    def build_lying(wid):
        def build(root):
            parts = BUILD[wid](root)
            for k in M.SOMETIMES:
                if k in parts:
                    for ob in [parts[k], *parts[k].children_recursive]:
                        bpy.data.objects.remove(ob, do_unlink=True)
        return build

    def lie_of(wid):
        """Where the pickup lies, its turn and the camera's elevation."""
        spec = ARMS[wid]
        if spec['style'] == 'gun':
            loc, rot = GUN_LIE.get(spec['rig'], ((0, 0, 0.02), (0, 90, 30)))
            return loc, spec.get('lie', rot), spec.get('elev', 14)
        return (0, 0, 0), spec.get('lie', (0, 90, 30)), spec.get('elev', 40)

    def render_weapon(wid, meta):
        info = meta.setdefault(wid, {})
        gun = ARMS[wid]['style'] == 'gun'
        for frame in frames_of(wid):
            if ONLY and any(o.startswith(wid + ':') for o in ONLY) and f'{wid}:{frame}' not in ONLY:
                continue
            info[frame] = gun_frame(wid, frame) if gun else melee_frame(wid, frame)
            print(f'ARMS {wid} {frame} {info[frame]}', flush=True)

    def main():
        import time
        meta_path = os.path.join(OUT, 'arms.json')
        meta = {'view': {}, 'pickups': {}}
        if os.path.exists(meta_path):
            with open(meta_path) as fh:
                old = json.load(fh)
            for k in meta:
                meta[k] = old.get(k, {})

        def save():
            with open(meta_path, 'w') as fh:
                json.dump(meta, fh, indent=1)

        keep_going = bool(os.environ.get('SFM_KEEP_GOING'))  # a quick check of every builder: report errors, go on
        for wid in wanted_ids(ONLY):
            if ARMS[wid]['style'] == 'bow':
                continue  # drawn by tools/art/bows.py
            t0 = time.time()
            if keep_going:
                import traceback
                try:
                    render_weapon(wid, meta['view'])
                    if not (ONLY and any(':' in o for o in ONLY)):
                        if wid in WORLD:
                            render_world(wid, meta['pickups'])
                        if 'pickup' not in WORLD.get(wid, {}):
                            loc, rot, elev = lie_of(wid)
                            M.shoot_pickup(f'pickup_{wid}', meta['pickups'], build_lying(wid), loc, rot, elev)
                    save()
                    print(f'ARMS OK {wid}', flush=True)
                except Exception:
                    print(f'ARMS FAILED {wid}', flush=True)
                    traceback.print_exc()
                continue
            render_weapon(wid, meta['view'])
            save()
            if not (ONLY and any(':' in o and o.startswith(wid + ':') for o in ONLY)):
                keep = scene.cycles.samples
                scene.cycles.samples = max(keep, 32)
                if wid in WORLD:
                    render_world(wid, meta['pickups'])
                if 'pickup' not in WORLD.get(wid, {}):
                    loc, rot, elev = lie_of(wid)
                    M.shoot_pickup(f'pickup_{wid}', meta['pickups'], build_lying(wid), loc, rot, elev)
                scene.cycles.samples = keep
                save()
            print(f'ARMS DONE {wid} in {time.time() - t0:.0f} s', flush=True)
        save()
        print('ARMS ALL DONE', OUT)

    main()


# ===================================================================== finishing (plain Python)

def finish_main(args):
    import numpy as np
    from PIL import Image

    renders = os.path.abspath(args[0]) if args and not args[0].startswith('-') and os.path.isdir(args[0]) else os.path.join(HERE, 'out', 'arms')
    only = None
    rest = args[1:] if args and os.path.isdir(args[0]) else args
    if rest:
        only = rest[0].split(',')
    pack_root = os.path.join(ROOT, 'src', 'assets', 'builtin', 'weapons', 'packs')
    BASE_W, BASE_H = 640, 400
    CANVAS, PX_PER_UNIT = 64, 128
    SIZE_CAP = 13 * 1024  # bytes: every frame well under 15 KB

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
        g = 30 + np.clip((lum - GREY_LO) / (GREY_HI - GREY_LO), 0, None) ** GREY_GAMMA * 205
        g = np.clip(g, 6, 250)
        st = GREY_STEPS if steps is None else steps
        return st[np.abs(g[..., None] - st[None, None, :].astype(np.float64)).argmin(-1)]

    def finish_view(src, id_img, colors, threshold=110, grey_steps=None):
        """sprites.py's finish_view: a render twice the game's size and its body-part map -> the
        game's picture (the weapon in colour at alpha 255, the body as grey with its code as alpha)."""
        rgba = np.asarray(src.convert('RGBA'), dtype=np.float64) / 255
        code = body_codes(id_img)
        f = rgba.shape[1] // BASE_W  # 2 (1 for a preview render)
        H, W = rgba.shape[0] // f, rgba.shape[1] // f
        blk = lambda x: x.reshape(H, f, W, f, *x.shape[2:])
        a = rgba[..., 3]
        alpha = blk(a).mean(axis=(1, 3))
        visible = alpha * 255 >= threshold
        cb = blk(code).reshape(H, f, W, f).transpose(0, 2, 1, 3).reshape(H, W, f * f)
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
            g = body_grey(blum[body], grey_steps)
            out[body, 0] = out[body, 1] = out[body, 2] = g
            out[body, 3] = out_code[body]
        return Image.fromarray(out, 'RGBA')

    def to_palette(im):
        """An RGBA picture with at most 256 different pixels -> a palette PNG image whose alpha
        (tRNS) keeps every value exactly (the hands' codes 250-254 included)."""
        arr = np.asarray(im.convert('RGBA'))
        flat = arr.reshape(-1, 4)
        flat = np.where(flat[:, 3:4] == 0, 0, flat)
        cols, idx = np.unique(flat, axis=0, return_inverse=True)
        if len(cols) > 256:
            raise ValueError(f'{len(cols)} colours')
        # Transparent first (index 0), so the tRNS chunk stays short.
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
        back = np.asarray(Image.open(path).convert('RGBA'))
        src = np.asarray(im.convert('RGBA')).copy()
        src[src[..., 3] == 0] = 0
        back = back.copy()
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

    def flying_sprite(src):
        """bow_sprites.py's: drawn at a fixed scale, shrunk straight to 64 x 64, keeping thin shafts."""
        mid = src.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.LANCZOS)
        small = mid.resize((CANVAS, CANVAS), Image.Resampling.BOX)
        return outline(quantize(harden(small, 70), 32))

    def magenta(im):
        arr = np.asarray(im.convert('RGBA')).copy()
        m = (arr[..., 3] >= 250) & (arr[..., 3] < 255)
        arr[m] = (255, 0, 255, 255)
        return Image.fromarray(arr, 'RGBA')

    meta_path = os.path.join(renders, 'arms.json')
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {'view': {}, 'pickups': {}}
    bows_dir = os.path.join(renders, 'bows')
    bmeta_path = os.path.join(bows_dir, 'bows.json')
    bmeta = json.load(open(bmeta_path)) if os.path.exists(bmeta_path) else {'view': {}, 'pickups': {}}
    ids = [w for w in wanted_ids(only) if w in (bmeta if ARMS[w]['style'] == 'bow' else meta).get('view', {})]
    by_pack = {}
    for wid in ARMS:
        by_pack.setdefault(ARMS[wid]['pack'], []).append(wid)
    sizes = {}
    for pack, members in by_pack.items():
        folder = os.path.join(pack_root, pack)
        os.makedirs(folder, exist_ok=True)
        jpath = os.path.join(pack_root, f'{pack}.json')
        doc = json.load(open(jpath, encoding='utf-8')) if os.path.exists(jpath) else {'pack': pack, 'weapons': {}}
        for wid in members:
            if wid not in ids:
                continue
            spec = ARMS[wid]
            entry_frames = {}
            rdir, rmeta = (bows_dir, bmeta) if spec['style'] == 'bow' else (renders, meta)
            for frame in frames_of(wid):
                src = os.path.join(rdir, f'view_{wid}_{frame}.png')
                info = rmeta['view'][wid].get(frame)
                if info is None or not os.path.exists(src):
                    raise SystemExit(f'{wid} {frame}: not rendered')
                pname = pack_frame(wid, frame)
                fname = f'{wid}_{pname}.png'
                if pname != frame and os.path.exists(os.path.join(folder, f'{wid}_{frame}.png')):
                    os.remove(os.path.join(folder, f'{wid}_{frame}.png'))  # the old name, before the shared melee names
                # fewer colours (and, for the biggest, fewer greys in the hands) until well under 15 KB
                tried = []
                for colors, greys in ((spec.get('colors', 56), None), (48, None), (40, None), (32, None), (32, 16), (24, 16), (24, 12), (16, 10), (16, 8), (12, 8), (12, 6)):
                    steps = None if greys is None else GREY_STEPS[np.round(np.linspace(0, 31, greys)).astype(int)]
                    small = finish_view(Image.open(src), Image.open(src[:-4] + '_id.png'), colors, grey_steps=steps)
                    box = small.getchannel('A').getbbox()
                    if box is None:
                        raise SystemExit(f'{wid} {frame} rendered empty')
                    crop = small.crop(box)
                    sizes[fname] = save_pal(crop, os.path.join(folder, fname))
                    tried.append((sizes[fname], box, crop))
                    if sizes[fname] <= SIZE_CAP:
                        break
                else:
                    # none under the aim: keep the best looking one under 15 KB, or else the smallest
                    under = [t for t in tried if t[0] <= 15 * 1024]
                    best = under[0] if under else min(tried, key=lambda t: t[0])
                    _, box, crop = best
                    sizes[fname] = save_pal(crop, os.path.join(folder, fname))
                mx, my = info['muzzle']
                entry_frames[pname] = {'file': fname, 'x': box[0], 'y': box[1], 'w': crop.width, 'h': crop.height,
                                       'muzzle': [round(mx * BASE_W), round(my * BASE_H)]}
                if 'aim' in info:
                    ax, ay = info['aim']
                    entry_frames[pname]['aim'] = [round(ax * BASE_W), round(ay * BASE_H)]
            pk = os.path.join(rdir, f'pickup_{wid}.png')
            if os.path.exists(pk):
                sprite = pickup_sprite(Image.open(pk).convert('RGBA'), min(spec['w'], 0.5))
                sizes[f'{wid}.png'] = save_pal(sprite, os.path.join(folder, f'{wid}.png'))
            # Thrown weapons: their pickup, and their pictures in flight, stuck, at rest, and as ammunition.
            extra = {}
            wpk = os.path.join(renders, f'world_{wid}_pickup.png')
            if os.path.exists(wpk):
                sizes[f'{wid}.png'] = save_pal(pickup_sprite(Image.open(wpk).convert('RGBA'), min(spec['w'], 0.5)), os.path.join(folder, f'{wid}.png'))
            proj = {}
            for pic, width in spec.get('world', {}).items():
                src = os.path.join(renders, f'world_{wid}_{pic}.png')
                if not os.path.exists(src):
                    raise SystemExit(f'{wid}: no {pic} picture rendered')
                fname = f'{wid}_{pic}.png'
                sizes[fname] = save_pal(pickup_sprite(Image.open(src).convert('RGBA'), width), os.path.join(folder, fname))
                if pic == 'ammo':
                    extra['ammoPickup'] = wid + '_ammo'
                else:
                    proj[pic] = fname
            flying = sorted(f for f in os.listdir(renders) if f.startswith(f'world_{wid}_flying') and f.endswith('.png'))
            for f in flying:
                fname = f'{wid}_{f[len(f"world_{wid}_"):]}'
                sizes[fname] = save_pal(flying_sprite(Image.open(os.path.join(renders, f)).convert('RGBA')), os.path.join(folder, fname))
            if flying:
                names = [f'{wid}_{f[len(f"world_{wid}_"):]}' for f in flying]
                proj['flying'] = names[0] if len(names) == 1 else names
                proj['size'] = meta['pickups'][flying[0][:-4]]['scale_m']
            if spec.get('ammo'):
                extra['ammo'] = spec['ammo']
                extra['projectile'] = {k: proj[k] for k in ('flying', 'stuck', 'rest', 'size') if k in proj}
            if spec.get('quiet'):
                extra['quiet'] = True
            if spec.get('underwater'):
                extra['underwater'] = True
            st = STYLES.get(spec['style'], {})
            doc['weapons'][wid] = {
                'name': spec['name'], 'base': spec['base'], 'group': spec['group'], 'packs': spec['packs'], 'tags': spec['tags'],
                'stats': spec['stats'], 'frames': entry_frames, 'pickup': wid,
                'sound': {'preset': spec['sound'][0], 'pitch': spec['sound'][1]}, 'notes': spec.get('notes', ''),
            }
            # Melee weapons, staffs and wands have their own firing animation (guns play as their base does).
            if spec.get('anim', st.get('anim')):
                doc['weapons'][wid]['anim'] = spec.get('anim', st.get('anim'))
            fmt = MELEE_FORMAT.get(spec['style'])
            if fmt:
                # the shared melee format: profile, anims (by attack), hits, and speed / reach in stats
                names, hit, attacks = fmt
                anim = [[names.get(f, f), t] for f, t in doc['weapons'][wid]['anim']]
                e = doc['weapons'][wid]
                stats = dict(spec['stats'], speed=spec['stats']['shotsPerSecond'], reach=spec['stats']['range'])
                if 'heavy' in attacks:
                    stats['heavyDamage'] = stats['damage']
                e['stats'] = stats
                e['profile'] = melee_profile(wid)
                e['anims'] = {a: anim for a in attacks}
                e['anim'] = anim
                e['hits'] = {a: hit for a in attacks}
            doc['weapons'][wid].update(extra)
        if doc['weapons']:
            doc['weapons'] = {k: doc['weapons'][k] for k in ARMS if k in doc['weapons']}
            with open(jpath, 'w', encoding='utf-8') as fh:
                fh.write(json.dumps(doc, indent=1, ensure_ascii=False) + '\n')
    # ---- review sheets: each weapon's frames in a row (the hands magenta), its pickup at the end
    cw, ch = 320, 200
    rows = []
    for wid in ids:
        spec = ARMS[wid]
        folder = os.path.join(pack_root, spec['pack'])
        doc = json.load(open(os.path.join(pack_root, f"{spec['pack']}.json"), encoding='utf-8'))
        fr = doc['weapons'][wid]['frames']
        cells = []
        for frame in frames_of(wid):
            e = fr[pack_frame(wid, frame)]
            cell = Image.new('RGBA', (BASE_W, BASE_H), (58, 66, 76, 255))
            cell.alpha_composite(magenta(Image.open(os.path.join(folder, e['file']))), (e['x'], e['y']))
            cells.append(cell.resize((cw, ch), Image.Resampling.BOX))
        for suffix in ('', '_ammo', '_rest', '_stuck', '_flying', '_flying0', '_flying1'):
            pk = os.path.join(folder, f'{wid}{suffix}.png')
            if os.path.exists(pk):
                cell = Image.new('RGBA', (ch, ch), (58, 66, 76, 255))
                cell.alpha_composite(Image.open(pk).convert('RGBA').resize((ch, ch), Image.Resampling.NEAREST))
                cells.append(cell)
        rows.append((wid, cells))
    if rows:
        from PIL import ImageDraw
        per = 10
        for s in range(0, len(rows), per):
            chunk = rows[s:s + per]
            width = max(sum(c.width + 4 for c in cells) for _, cells in chunk) + 4
            sheet = Image.new('RGBA', (width, len(chunk) * (ch + 18) + 4), (30, 32, 36, 255))
            dr = ImageDraw.Draw(sheet)
            for r, (wid, cells) in enumerate(chunk):
                y = 4 + r * (ch + 18)
                dr.text((6, y), f"{wid}  ({ARMS[wid]['name']}, base {ARMS[wid]['base']})", fill=(230, 230, 230, 255))
                x = 4
                for c in cells:
                    sheet.alpha_composite(c, (x, y + 14))
                    x += c.width + 4
            name = f'review-{"-".join(only) if only else "all"}-{s // per}.png'.replace(':', '_')[:120]
            sheet.convert('RGB').save(os.path.join(renders, name))
            print('sheet', os.path.join(renders, name))
    big = sorted(sizes.items(), key=lambda kv: -kv[1])[:5]
    print(f'{len(sizes)} pictures, {sum(sizes.values()) / 1024:.0f} KB, largest', [(k, round(v / 1024, 1)) for k, v in big])
    return sizes


if not IN_BLENDER and __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'finish':
        finish_main(sys.argv[2:])
    else:
        print(__doc__)
