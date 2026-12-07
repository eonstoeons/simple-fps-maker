#!/usr/bin/env python3
"""
Turns the firearm renders from tools/art/models.py (the weapon packs' guns, rendered into
tools/art/out/firearms) into the packs. Everything here is original and made by this project.

Run from the project root, after rendering, e.g.
  node tools/art/blender-queue.mjs tools/art/models.py -- tools/art/out/firearms fa-pistols
  python tools/art/firearm_sprites.py [renderDir] [--sheets-only] [--skin]

Writes:
  src/assets/builtin/weapons/packs/firearms-<group>.json       the pack: names, bases, stats, frames
  src/assets/builtin/weapons/packs/firearms-<group>/<id>_<frame>.png
      first-person pictures, cropped, as palette PNGs: the weapon in its colours (alpha 255), the
      player's hands and sleeves as grey shading with their code in the alpha channel (250-254,
      exactly as the game's own weapons; see tools/art/sprites.py)
  src/assets/builtin/weapons/packs/firearms-<group>/<id>.png    the pickup (64 x 64)
  src/assets/builtin/weapons/packs/firearms-ammo.json and firearms-ammo/<id>.png   ammunition pickups
  tools/art/out/firearms/review-<group>-<n>.png
      review sheets: every frame of each weapon in a row, the hands painted magenta through their
      codes (proof that they recolour), the muzzle point ringed red, the aim point crossed green,
      and the pickup; --skin paints them a skin tone instead

Only what was rendered is remade: a weapon without renders keeps its pictures and entry.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
SHEETS_ONLY = '--sheets-only' in sys.argv
SKIN = '--skin' in sys.argv
RENDERS = Path(ARGS[0]) if ARGS else ROOT / 'tools' / 'art' / 'out' / 'firearms'
PACK_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'weapons' / 'packs'
SHEETS = ROOT / 'tools' / 'art' / 'out' / 'firearms'
SHEETS.mkdir(parents=True, exist_ok=True)

BASE_W, BASE_H = 640, 400
CANVAS = 64
PX_PER_UNIT = 128
WEAPON_COLOURS = 48  # the weapon's own palette in each picture (the hands' greys come on top)
GREY_EVERY = 1  # 1: all 32 grey steps of the hands; 2: every other one (smaller files)
FRAME_ORDER = ['idle', 'fire1', 'fire2', 'fire3', 'reload1', 'reload2', 'reload3', 'aim', 'aimfire']

# --------------------------------------------------------------------- the weapons
# id: group, name, base (the game's weapon whose mechanics it uses), heading, genre packs, search
# words, stats (damage, shots a second, magazine, reload seconds, range in map units), firing
# animation (picture, seconds), sound (one of the game's weapon sounds, pitched), pickup width
# (map units), notes.

P = 'pistols'
ANIM_PISTOL = [['fire1', 0.06], ['fire2', 0.08]]
ANIM_AUTO = [['fire1', 0.035], ['fire2', 0.035]]
ANIM_REVOLVER = [['fire1', 0.07], ['fire2', 0.22]]


def st(damage, sps, mag, reload, rng):
    return {'damage': damage, 'shotsPerSecond': sps, 'magazine': mag, 'reload': reload, 'range': rng}


WEAPONS = {
    'compact_pistol': dict(group=P, name='Compact pistol', base='pistol', heading='Pistols', packs=['urban', 'horror', 'boomer'],
                           tags=['handgun', 'sidearm', 'small', 'concealed', 'polymer'], stats=st(12, 3.6, 10, 1.0, 34), anim=ANIM_PISTOL,
                           sound=('pistol', 1.15), width=0.2, notes='Short slide and grip: the little finger curls under the magazine.'),
    'heavy_pistol': dict(group=P, name='Heavy pistol', base='pistol', heading='Pistols', packs=['urban', 'boomer', 'military'],
                         tags=['handgun', 'big bore', 'stainless', 'compensator', 'hammer'], stats=st(26, 2.0, 7, 1.3, 44), anim=[['fire1', 0.07], ['fire2', 0.12]],
                         sound=('pistol', 0.78), width=0.28, notes='Large-bore semi-automatic with a ported compensator.'),
    'classic_pistol': dict(group=P, name='Classic service pistol', base='pistol', heading='Pistols', packs=['military', 'urban', 'boomer'],
                           tags=['handgun', 'sidearm', 'military', 'historical', 'steel', 'wood grips', 'hammer'], stats=st(17, 2.8, 7, 1.2, 40),
                           anim=ANIM_PISTOL, sound=('pistol', 0.9), width=0.25, notes='Blued steel, walnut grip panels, exposed hammer, lanyard ring.'),
    'military_pistol': dict(group=P, name='Military pistol', base='pistol', heading='Pistols', packs=['military'],
                            tags=['handgun', 'sidearm', 'military', 'tan', 'hammer'], stats=st(15, 3.2, 15, 1.1, 42), anim=ANIM_PISTOL,
                            sound=('pistol', 1.0), width=0.25, notes='Modern service sidearm: tan frame, grey slide, exposed hammer.'),
    'tactical_pistol': dict(group=P, name='Tactical pistol', base='pistol', heading='Pistols', packs=['military', 'urban'],
                            tags=['handgun', 'red dot', 'weapon light', 'extended magazine'], stats=st(15, 3.4, 17, 1.0, 46), anim=ANIM_PISTOL,
                            sound=('pistol', 1.05), width=0.25, notes='Red-dot sight on the slide and a light under the frame.'),
    'suppressed_pistol': dict(group=P, name='Suppressed pistol', base='pistol', heading='Pistols', packs=['military', 'urban', 'horror'],
                              tags=['handgun', 'silenced', 'suppressor', 'stealth', 'quiet'], stats=st(13, 3.0, 12, 1.2, 36), anim=ANIM_PISTOL,
                              sound=('pistol', 1.7), width=0.36, notes='Quiet shots (a muffled sound would suit it).'),
    'machine_pistol': dict(group=P, name='Machine pistol', base='smg', heading='Pistols', packs=['urban', 'military', 'boomer'],
                           tags=['handgun', 'automatic', 'burst', 'long magazine', 'fore grip'], stats=st(8, 14, 30, 1.3, 26), anim=ANIM_AUTO,
                           sound=('smg', 1.2), width=0.26, notes='Fully automatic pistol with a long magazine and a folding front grip.'),
    'service_revolver': dict(group=P, name='Service revolver', base='magnum', heading='Revolvers', packs=['urban', 'horror', 'boomer'],
                             tags=['revolver', 'double action', 'six shots', 'wood grip'], stats=st(30, 1.8, 6, 1.9, 44), anim=ANIM_REVOLVER,
                             sound=('magnum', 1.15), width=0.22, notes='Four-inch barrel, blued; swing-out cylinder and speedloader.'),
    'heavy_revolver': dict(group=P, name='Heavy revolver', base='magnum', heading='Revolvers', packs=['urban', 'boomer', 'survival'],
                           tags=['revolver', 'hand cannon', 'five shots', 'compensator', 'big bore'], stats=st(60, 1.2, 5, 2.1, 52),
                           anim=[['fire1', 0.08], ['fire2', 0.28]], sound=('magnum', 0.8), width=0.3,
                           notes='Long, heavy five-shot revolver with a ported compensator and rubber grip.'),
    'antique_revolver': dict(group=P, name='Antique revolver', base='magnum', heading='Revolvers', packs=['boomer', 'horror', 'survival'],
                             tags=['revolver', 'single action', 'frontier', 'old west', 'brass'], stats=st(34, 1.4, 6, 2.8, 42), anim=ANIM_REVOLVER,
                             sound=('magnum', 1.0), width=0.28, notes='Single action: loaded one round at a time through the gate.'),
    'flintlock_pistol': dict(group=P, name='Flintlock pistol', base='magnum', heading='Antique pistols', packs=['fantasy', 'ancient', 'boomer'],
                             tags=['antique', 'muzzle-loader', 'pirate', 'single shot', 'black powder'], stats=st(55, 0.6, 1, 3.2, 30),
                             anim=[['fire1', 0.08], ['fire2', 0.3]], sound=('magnum', 0.7), width=0.3,
                             notes='One shot, then powder and ball down the muzzle with the ramrod.'),
    'flare_pistol': dict(group=P, name='Flare pistol', base='grenade', heading='Pistols', packs=['survival', 'horror', 'military'],
                         tags=['flare gun', 'signal pistol', 'break action', 'orange'], stats=st(40, 0.8, 1, 1.6, 40), anim=[['fire1', 0.1], ['fire2', 0.2]],
                         sound=('grenade', 1.3), width=0.22, notes='Fires its flare with the grenade launcher\'s arcing shot; a glowing flare round '
                                                                   'would need a flare projectile in the weapons engine.'),
    'dual_pistols': dict(group=P, name='Dual pistols', base='pistol', heading='Pistols', packs=['urban', 'boomer'],
                         tags=['akimbo', 'two guns', 'handgun', 'stainless'], stats=st(13, 6.0, 24, 1.8, 36), anim=[['fire1', 0.06], ['fire2', 0.06]],
                         sound=('pistol', 1.05), width=0.26, notes='Fires right, then left (fire1, fire2).'),
}


def w(group, name, base, heading, packs, tags, stats, anim, sound, width, notes=''):
    return dict(group=group, name=name, base=base, heading=heading, packs=packs, tags=tags, stats=stats, anim=anim, sound=sound, width=width, notes=notes)


SG = 'shotguns'
ANIM_PUMP = [['fire1', 0.08], ['fire2', 0.26], ['fire3', 0.26]]
ANIM_SEMI_SG = [['fire1', 0.07], ['fire2', 0.1], ['fire3', 0.1]]
ANIM_BREAK = [['fire1', 0.08], ['fire2', 0.2], ['fire3', 0.3]]
WEAPONS.update({
    'tactical_shotgun': w(SG, 'Tactical shotgun', 'shotgun', 'Pump-action shotguns', ['military', 'urban', 'horror'],
                          ['pump', 'tactical', 'ghost ring', 'rail', 'collapsible stock'], st(9, 1.1, 7, 1.8, 24), ANIM_PUMP, ('shotgun', 1.05), 0.44),
    'long_tactical_shotgun': w(SG, 'Military shotgun', 'shotgun', 'Pump-action shotguns', ['military', 'horror'],
                               ['pump', 'military', 'full-length', 'heat shield', 'weapon light', 'ghost ring'], st(10, 1.0, 8, 1.9, 28), ANIM_PUMP,
                               ('shotgun', 0.95), 0.5, 'Full-length tactical pump gun: long tube, heat shield, light in the fore-end.'),
    'riot_shotgun': w(SG, 'Riot shotgun', 'shotgun', 'Pump-action shotguns', ['urban', 'horror', 'military'],
                      ['pump', 'riot', 'police', 'folding stock', 'short barrel'], st(9, 1.15, 6, 1.7, 20), ANIM_PUMP, ('shotgun', 1.1), 0.4),
    'combat_shotgun': w(SG, 'Combat shotgun', 'shotgun', 'Semi-automatic shotguns', ['military', 'urban'],
                        ['semi-automatic', 'combat', 'tan', 'ghost ring', 'heat shield'], st(8, 2.2, 7, 2.0, 24), ANIM_SEMI_SG, ('shotgun', 1.0), 0.44,
                        'Self-loading: the bolt handle kicks back after each shot.'),
    'semi_shotgun': w(SG, 'Semi-automatic hunting shotgun', 'shotgun', 'Semi-automatic shotguns', ['survival', 'boomer', 'horror'],
                      ['semi-automatic', 'hunting', 'walnut', 'vent rib', 'bird gun'], st(9, 2.0, 4, 1.8, 28), ANIM_SEMI_SG, ('shotgun', 1.1), 0.5),
    'heavy_shotgun': w(SG, 'Heavy automatic shotgun', 'shotgun', 'Automatic shotguns', ['military', 'boomer'],
                       ['automatic', 'heavy', 'box magazine', 'muzzle brake', 'big bore'], st(10, 3.5, 8, 2.0, 22),
                       [['fire1', 0.05], ['fire2', 0.06], ['fire3', 0.06]], ('shotgun', 0.85), 0.44, 'Fully automatic, fed from a box magazine.'),
    'drum_shotgun': w(SG, 'Drum-fed automatic shotgun', 'shotgun', 'Automatic shotguns', ['military', 'boomer', 'horror'],
                      ['automatic', 'drum magazine', 'olive drab', 'heat shield'], st(9, 3.0, 20, 2.6, 22),
                      [['fire1', 0.05], ['fire2', 0.07], ['fire3', 0.07]], ('shotgun', 0.95), 0.42, 'Fully automatic, fed from a twenty-round drum.'),
    'slug_shotgun': w(SG, 'Slug shotgun', 'shotgun', 'Pump-action shotguns', ['survival', 'military'],
                      ['pump', 'slug', 'rifle sights', 'green'], dict(st(38, 1.0, 5, 1.9, 40), pellets=1), ANIM_PUMP, ('shotgun', 0.9), 0.44,
                      'Fires one heavy slug (stats.pellets 1) with rifle sights.'),
    'lever_shotgun': w(SG, 'Lever-action shotgun', 'shotgun', 'Lever-action guns', ['western', 'horror', 'survival'],
                       ['lever action', 'western', 'walnut', 'tube magazine'], st(11, 1.0, 5, 2.2, 30), ANIM_PUMP, ('shotgun', 1.0), 0.44,
                       'Worked by its lever (fire2, fire3); loaded through the gate on the right.'),
    'sawed_off': w(SG, 'Sawed-off shotgun', 'double', 'Break-action shotguns', ['urban', 'horror', 'boomer'],
                   ['double barrel', 'sawn-off', 'short', 'pistol grip', 'side by side'], st(9, 0.75, 2, 1.5, 14), ANIM_BREAK, ('double', 1.1), 0.3,
                   'Very short barrels and stock: wide spread, close range.'),
    'over_under': w(SG, 'Over-and-under shotgun', 'double', 'Break-action shotguns', ['survival', 'boomer'],
                    ['double barrel', 'over and under', 'stacked', 'walnut', 'sporting'], st(10, 0.75, 2, 1.6, 26), ANIM_BREAK, ('double', 0.95), 0.48),
    'hammer_double': w(SG, 'Side-by-side hammer shotgun', 'double', 'Break-action shotguns', ['survival', 'horror', 'ancient'],
                       ['double barrel', 'side by side', 'hammers', 'antique', 'beech'], st(9, 0.7, 2, 1.8, 22), ANIM_BREAK, ('double', 0.9), 0.5),
})

R_ = 'rifles'
ANIM_RIFLE = [['fire1', 0.045], ['fire2', 0.045]]
ANIM_BATTLE = [['fire1', 0.06], ['fire2', 0.08]]
WEAPONS.update({
    'military_rifle': w(R_, 'Military assault rifle', 'rifle', 'Assault rifles', ['military'],
                        ['assault rifle', 'military', 'tan', 'holographic sight', 'fore grip', 'rail'], st(12, 10, 30, 1.6, 42), ANIM_RIFLE, ('rifle', 0.95), 0.46),
    'compact_rifle': w(R_, 'Compact assault rifle', 'rifle', 'Assault rifles', ['military', 'urban'],
                       ['assault rifle', 'compact', 'short barrel', 'folding stock', 'red dot'], st(10, 11, 30, 1.5, 34), ANIM_RIFLE, ('rifle', 1.08), 0.38),
    'bullpup_rifle': w(R_, 'Bullpup rifle', 'rifle', 'Assault rifles', ['military', 'scifi'],
                       ['bullpup', 'assault rifle', 'green', 'holographic sight', 'compact'], st(11, 11.5, 30, 1.9, 42), ANIM_RIFLE, ('rifle', 1.02), 0.42,
                       'The magazine sits behind the grip.'),
    'burst_rifle': w(R_, 'Burst-fire rifle', 'rifle', 'Assault rifles', ['military', 'boomer'],
                     ['burst', 'three-round burst', 'carrying handle', 'assault rifle'], dict(st(12, 12, 30, 1.6, 42), burst=3),
                     [['fire1', 0.04], ['fire2', 0.04], ['fire3', 0.12]], ('rifle', 1.0), 0.46, 'Three-round bursts (stats.burst 3).'),
    'heavy_rifle': w(R_, 'Heavy assault rifle', 'rifle', 'Assault rifles', ['military', 'boomer'],
                     ['heavy', 'automatic rifle', 'squad support', 'bipod', 'muzzle brake'], st(16, 7, 20, 2.0, 46), ANIM_BATTLE, ('rifle', 0.82), 0.5),
    'tactical_rifle': w(R_, 'Tactical rifle', 'rifle', 'Assault rifles', ['military', 'urban'],
                        ['tactical', 'modern', 'holographic sight', 'weapon light', 'fore grip'], st(11, 11, 30, 1.5, 44), ANIM_RIFLE, ('rifle', 1.0), 0.48),
    'battle_rifle': w(R_, 'Battle rifle', 'rifle', 'Battle rifles', ['military', 'boomer'],
                      ['battle rifle', 'full power', 'wood', 'iron sights'], st(18, 6, 20, 1.9, 48), ANIM_BATTLE, ('rifle', 0.8), 0.5),
    'carbine': w(R_, 'Carbine', 'rifle', 'Carbines', ['military', 'urban', 'survival'],
                 ['carbine', 'service', 'iron sights', 'olive drab'], st(11, 10, 30, 1.5, 38), ANIM_RIFLE, ('rifle', 1.04), 0.42),
    'drum_rifle': w(R_, 'Drum-fed rifle', 'rifle', 'Assault rifles', ['military', 'boomer'],
                    ['drum magazine', 'high capacity', 'assault rifle'], st(11, 10, 75, 2.6, 40), ANIM_RIFLE, ('rifle', 0.95), 0.46),
    'suppressed_rifle': w(R_, 'Suppressed rifle', 'rifle', 'Assault rifles', ['military', 'urban', 'horror'],
                          ['silenced', 'suppressor', 'stealth', 'quiet', 'olive drab'], st(10, 10, 30, 1.6, 38), ANIM_RIFLE, ('rifle', 1.6), 0.5,
                          'Quiet shots (a muffled sound would suit it).'),
    'sporting_rifle': w(R_, 'Semi-automatic rifle', 'rifle', 'Battle rifles', ['survival', 'boomer', 'urban'],
                        ['semi-automatic', 'sporting', 'beech', 'iron sights', 'short magazine'], st(16, 3.5, 10, 1.7, 46), ANIM_BATTLE, ('rifle', 0.9), 0.48,
                        'One shot per pull (fired at the rate given).'),
})

SM = 'smgs'
ANIM_SMG = [['fire1', 0.035], ['fire2', 0.035]]
WEAPONS.update({
    'military_smg': w(SM, 'Military submachine gun', 'smg', 'Submachine guns', ['military'],
                      ['smg', 'military', 'folding stock', 'fore grip', 'holographic sight'], st(8, 13, 30, 1.4, 30), ANIM_SMG, ('smg', 1.0), 0.36),
    'tactical_smg': w(SM, 'Tactical submachine gun', 'smg', 'Submachine guns', ['military', 'urban'],
                      ['smg', 'tactical', 'red dot', 'weapon light', 'burst'], dict(st(8, 14, 30, 1.3, 30), burst=3), ANIM_SMG, ('smg', 1.05), 0.36,
                      'Three-round bursts (stats.burst 3) once the engine fires bursts.'),
    'heavy_smg': w(SM, 'Heavy submachine gun', 'smg', 'Submachine guns', ['military', 'boomer'],
                   ['smg', 'heavy', 'big bore', 'tan', 'muzzle brake'], st(11, 10, 25, 1.6, 32), ANIM_SMG, ('smg', 0.85), 0.38),
    'suppressed_smg': w(SM, 'Suppressed submachine gun', 'smg', 'Submachine guns', ['military', 'urban', 'horror'],
                        ['smg', 'silenced', 'integral suppressor', 'stealth'], st(7, 13, 30, 1.5, 26), ANIM_SMG, ('smg', 1.6), 0.4,
                        'Quiet shots (a muffled sound would suit it).'),
    'classic_smg': w(SM, 'Classic submachine gun', 'smg', 'Submachine guns', ['military', 'boomer', 'horror'],
                     ['smg', 'classic', 'historical', 'wood stock'], st(9, 11, 30, 1.6, 28), ANIM_SMG, ('smg', 0.9), 0.42),
    'drum_smg': w(SM, 'Drum-fed submachine gun', 'smg', 'Submachine guns', ['military', 'boomer', 'urban'],
                  ['smg', 'drum magazine', 'high capacity'], st(8, 13, 70, 2.6, 28), ANIM_SMG, ('smg', 0.95), 0.38),
    'light_smg': w(SM, 'Lightweight submachine gun', 'smg', 'Submachine guns', ['urban', 'military'],
                   ['smg', 'light', 'compact', 'stainless', 'wire stock'], st(7, 15, 20, 1.2, 24), ANIM_SMG, ('smg', 1.15), 0.32),
    'dual_smgs': w(SM, 'Dual submachine guns', 'smg', 'Submachine guns', ['urban', 'boomer'],
                   ['akimbo', 'two guns', 'smg', 'stockless'], st(7, 22, 60, 2.2, 22), ANIM_SMG, ('smg', 1.05), 0.36,
                   'Fires right, then left (fire1, fire2); two muzzle points.'),
})

PR = 'precision'
ANIM_BOLT = [['fire1', 0.07], ['fire2', 0.25], ['fire3', 0.45]]
WEAPONS.update({
    'lever_rifle': w(PR, 'Lever-action rifle', 'sniper', 'Lever-action guns', ['western', 'survival', 'horror'],
                     ['lever action', 'western', 'iron sights', 'peep sight', 'walnut', 'tube magazine'], dict(st(55, 1.4, 8, 2.6, 70), scope=0), ANIM_BOLT,
                     ('sniper', 1.2), 0.46, 'Iron sights (stats.scope 0); worked by its lever (fire2, fire3); loaded through the gate on the right.'),
    'classic_rifle': w(PR, 'Bolt-action rifle', 'sniper', 'Bolt-action rifles', ['military', 'boomer', 'survival'],
                       ['bolt action', 'historical', 'military', 'wood', 'iron sights', 'stripper clip'], dict(st(85, 0.8, 5, 2.6, 90), scope=0), ANIM_BOLT,
                       ('sniper', 1.05), 0.52, 'Iron sights (stats.scope 0: it aims through its sights, not a scope).'),
    'hunting_rifle': w(PR, 'Hunting rifle', 'sniper', 'Bolt-action rifles', ['survival', 'boomer', 'horror'],
                       ['bolt action', 'hunting', 'scope', 'walnut'], dict(st(90, 0.8, 5, 2.4, 100), scope=3), ANIM_BOLT, ('sniper', 1.1), 0.5),
    'scoped_classic': w(PR, 'Classic scoped rifle', 'sniper', 'Sniper rifles', ['military', 'boomer'],
                        ['bolt action', 'historical', 'scope', 'wood', 'military'], dict(st(100, 0.75, 5, 2.6, 110), scope=3), ANIM_BOLT, ('sniper', 1.0), 0.5),
    'precision_rifle': w(PR, 'Modern precision rifle', 'sniper', 'Sniper rifles', ['military'],
                         ['bolt action', 'chassis', 'tan', 'bipod', 'big scope', 'fluted barrel'], dict(st(120, 0.75, 5, 2.4, 130), scope=5), ANIM_BOLT,
                         ('sniper', 0.95), 0.52),
    'suppressed_sniper': w(PR, 'Suppressed sniper rifle', 'sniper', 'Sniper rifles', ['military', 'horror'],
                           ['bolt action', 'silenced', 'suppressor', 'stealth', 'olive drab'], dict(st(100, 0.75, 5, 2.4, 110), scope=4), ANIM_BOLT,
                           ('sniper', 1.5), 0.52, 'Quiet shots (a muffled sound would suit it).'),
    'anti_materiel': w(PR, 'Anti-materiel rifle', 'sniper', 'Sniper rifles', ['military', 'boomer'],
                       ['anti-materiel', 'heavy', 'big bore', 'muzzle brake', 'bipod'], dict(st(220, 0.5, 5, 3.0, 160), scope=5), ANIM_BOLT, ('sniper', 0.7), 0.56),
    'marksman_rifle': w(PR, 'Marksman rifle', 'sniper', 'Marksman rifles', ['military'],
                        ['marksman', 'designated marksman', 'semi-automatic', 'scope', 'tan'], dict(st(45, 2.5, 20, 2.0, 90), scope=3), ANIM_BATTLE,
                        ('sniper', 1.2), 0.5, 'Semi-automatic: fire1 and fire2 only (no bolt to work).'),
    'semi_sniper': w(PR, 'Semi-automatic sniper rifle', 'sniper', 'Sniper rifles', ['military'],
                     ['semi-automatic', 'sniper', 'scope', 'bipod', 'muzzle brake'], dict(st(80, 1.6, 10, 2.4, 120), scope=4), ANIM_BATTLE, ('sniper', 1.0), 0.54,
                     'Semi-automatic: fire1 and fire2 only (no bolt to work).'),
})

H = 'heavy'
WEAPONS.update({
    'lmg': w(H, 'Light machine gun', 'rifle', 'Machine guns', ['military', 'boomer'],
             ['machine gun', 'belt-fed', 'bipod', 'squad automatic', 'ammo box'], st(12, 11, 100, 3.6, 40), ANIM_RIFLE, ('rifle', 0.9), 0.5,
             'Belt-fed from the box under it: the reload opens the feed cover.'),
    'gpmg': w(H, 'General-purpose machine gun', 'rifle', 'Machine guns', ['military', 'boomer'],
              ['machine gun', 'belt-fed', 'general purpose', 'bipod', 'wood stock'], st(15, 10, 150, 4.0, 46), ANIM_RIFLE, ('rifle', 0.78), 0.54),
    'rotary_cannon': w(H, 'Rotary cannon', 'minigun', 'Rotary guns', ['military', 'boomer', 'scifi'],
                       ['rotary', 'cannon', 'three barrels', 'belt-fed', 'heavy'], dict(st(16, 14, 150, 3.2, 40), spinUp=0.7),
                       [['fire1', 0.035], ['fire2', 0.035]], ('minigun', 0.7), 0.5, 'Slower to spin up (stats.spinUp 0.7) and heavier than the minigun.'),
    'gatling': w(H, 'Gatling gun', 'minigun', 'Rotary guns', ['western', 'boomer', 'horror'],
                 ['gatling', 'hand-cranked', 'rotary', 'brass', 'historical', 'gravity magazine'], dict(st(14, 9, 40, 3.0, 40), spinUp=0.5),
                 [['fire1', 0.055], ['fire2', 0.055]], ('minigun', 0.6), 0.5, 'Turned by the crank in the right hand: slower than the minigun.'),
    'hmg': w(H, 'Heavy machine gun', 'rifle', 'Machine guns', ['military', 'boomer'],
             ['heavy machine gun', 'mounted', 'spade grips', 'belt-fed', 'barrel jacket'], st(28, 8, 100, 4.2, 60), [['fire1', 0.06], ['fire2', 0.06]],
             ('rifle', 0.6), 0.5, 'Held by its spade grips on a short pintle mount; carried, not placed (a placed gun would need engine support).'),
    'single_grenade': w(H, 'Single-shot grenade launcher', 'grenade', 'Grenade launchers', ['military', 'boomer', 'survival'],
                        ['grenade launcher', 'break action', 'single shot', 'leaf sight'], st(80, 0.8, 1, 1.8, 60), [['fire1', 0.1], ['fire2', 0.2]],
                        ('grenade', 1.0), 0.44, 'Breaks open to load one round at a time.'),
    'auto_grenade': w(H, 'Automatic grenade launcher', 'grenade', 'Grenade launchers', ['military', 'boomer'],
                      ['grenade launcher', 'automatic', 'magazine', 'reflex sight'], st(65, 2.5, 6, 2.4, 60), [['fire1', 0.06], ['fire2', 0.1]],
                      ('grenade', 0.9), 0.48, 'Magazine-fed, fires as fast as the trigger allows.'),
    'recoilless': w(H, 'Recoilless launcher', 'rocket', 'Launchers', ['military', 'boomer'],
                    ['recoilless', 'shoulder-fired', 'heavy explosive', 'portable artillery', 'venturi'], st(110, 0.7, 1, 2.2, 70),
                    [['fire1', 0.1], ['fire2', 0.2]], ('rocket', 0.8), 0.5),
    'disposable_launcher': w(H, 'Disposable rocket launcher', 'rocket', 'Launchers', ['military', 'urban'],
                             ['disposable', 'single shot', 'telescoping', 'shoulder-fired'], st(100, 1.0, 1, 2.6, 60), [['fire1', 0.1], ['fire2', 0.2]],
                             ('rocket', 1.1), 0.44, 'The reload is a fresh launcher pulled open and its sight flipped up.'),
    'multi_rocket': w(H, 'Multi-rocket launcher', 'rocket', 'Launchers', ['military', 'boomer', 'scifi'],
                      ['multiple rockets', 'four tubes', 'rocket pod'], st(70, 2.5, 4, 3.0, 60), [['fire1', 0.1], ['fire2', 0.12]], ('rocket', 1.05), 0.48,
                      'Four tubes: fire1 and fire2 flash from different tubes.'),
    'guided_launcher': w(H, 'Guided missile launcher', 'rocket', 'Launchers', ['military', 'scifi'],
                         ['guided missile', 'command unit', 'anti-tank'], st(120, 0.7, 1, 2.4, 80), [['fire1', 0.1], ['fire2', 0.2]], ('rocket', 0.75), 0.52,
                         'Fires an ordinary rocket: a guided missile would need guidance in the weapons engine.'),
})

PACKS = {
    'pistols': 'firearms-pistols', 'shotguns': 'firearms-shotguns', 'rifles': 'firearms-rifles', 'smgs': 'firearms-smgs',
    'precision': 'firearms-precision', 'heavy': 'firearms-heavy',
}

# Ammunition pickups: id: name, the game's ammunition it refills, width (map units), the weapons it suits, tags.
AMMO = {
    'ammo_revolver': dict(name='Revolver rounds', refills='heavy', width=0.24, tags=['revolver', 'speedloader', 'magnum', 'heavy pistol'],
                          **{'for': ['magnum', 'service_revolver', 'heavy_revolver', 'antique_revolver', 'heavy_pistol']}),
    'ammo_smg': dict(name='Submachine gun magazines', refills='bullets', width=0.24, tags=['smg', 'magazines', 'pistol calibre'],
                     **{'for': ['smg', 'military_smg', 'tactical_smg', 'heavy_smg', 'suppressed_smg', 'classic_smg', 'drum_smg', 'light_smg', 'dual_smgs', 'machine_pistol']}),
    'ammo_sniper': dict(name='Rifle rounds', refills='heavy', width=0.26, tags=['sniper', 'rifle', 'stripper clip', 'long rounds'],
                        **{'for': ['sniper', 'classic_rifle', 'hunting_rifle', 'scoped_classic', 'precision_rifle', 'suppressed_sniper', 'anti_materiel',
                                   'marksman_rifle', 'semi_sniper', 'lever_rifle']}),
    'ammo_hmg': dict(name='Machine gun belt', refills='bullets', width=0.32, tags=['machine gun', 'belt', 'linked rounds', 'heavy rifle'],
                     **{'for': ['minigun', 'lmg', 'gpmg', 'rotary_cannon', 'gatling', 'hmg', 'battle_rifle', 'heavy_rifle']}),
    'ammo_slugs': dict(name='Shotgun slugs', refills='shells', width=0.24, tags=['slugs', 'shotgun', 'lead'], **{'for': ['slug_shotgun']}),
    'ammo_missiles': dict(name='Guided missile', refills='rockets', width=0.44, tags=['missile', 'launch tube', 'rocket'],
                          **{'for': ['guided_launcher', 'recoilless', 'rocket']}),
    'ammo_flares': dict(name='Flare cartridges', refills='grenades', width=0.2, tags=['flares', 'signal', 'orange'], **{'for': ['flare_pistol']}),
}

# --------------------------------------------------------------------- finishing (as in sprites.py and bow_sprites.py)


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


def bbox(im):
    return im.getchannel('A').getbbox()


def pickup_sprite(src, width_units):
    src = src.crop(bbox(src))
    target_w = max(8, round(width_units * PX_PER_UNIT))
    scale = min(target_w / src.width, (CANVAS - 2) / src.height)
    w, h = max(1, round(src.width * scale)), max(1, round(src.height * scale))
    mid = src.resize((w * 4, h * 4), Image.Resampling.LANCZOS)
    small = mid.resize((w, h), Image.Resampling.BOX)
    small = quantize(harden(small, 100), 40)
    canvas = Image.new('RGBA', (CANVAS, CANVAS), (0, 0, 0, 0))
    canvas.alpha_composite(small, ((CANVAS - w) // 2, CANVAS - 1 - h))
    return outline(canvas)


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


def body_grey(lum):
    g = 30 + np.clip((lum - GREY_LO) / (GREY_HI - GREY_LO), 0, None) ** GREY_GAMMA * 205
    g = np.clip(g, 6, 250)
    steps = GREY_STEPS[::GREY_EVERY]
    return steps[np.abs(g[..., None] - steps[None, None, :].astype(np.float64)).argmin(-1)]


def finish_view(src, id_img, colors=WEAPON_COLOURS, threshold=110):
    """A first-person render (twice the game's size) and its body-part map -> the game's picture."""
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
        g = body_grey(blum[body])
        out[body, 0] = out[body, 1] = out[body, 2] = g
        out[body, 3] = out_code[body]
    return Image.fromarray(out, 'RGBA')


def save_palette(im, path):
    """Save as an 8-bit palette PNG (each colour's alpha in the palette), keeping every pixel exactly,
    the hands' alpha codes included. Returns the file's size."""
    arr = np.asarray(im.convert('RGBA'))
    flat = arr.reshape(-1, 4)
    cols, inv = np.unique(flat, axis=0, return_inverse=True)
    if len(cols) > 256:
        raise SystemExit(f'{path.name}: {len(cols)} colours, more than a palette holds')
    order = np.argsort(cols[:, 3] != 0, kind='stable')  # the empty colour first
    rank = np.empty_like(order)
    rank[order] = np.arange(len(order))
    cols = cols[order]
    idx = rank[inv.reshape(-1)].reshape(arr.shape[:2]).astype(np.uint8)
    p = Image.fromarray(idx, 'P')
    p.putpalette(cols[:, :3].astype(np.uint8).flatten().tolist())
    p.save(path, optimize=True, transparency=bytes(cols[:, 3].astype(np.uint8).tolist()))
    back = np.asarray(Image.open(path).convert('RGBA'))
    if not np.array_equal(back, arr):
        raise SystemExit(f'{path.name}: the palette PNG does not give back the same pixels')
    return path.stat().st_size


def ramp_colour(grey, stops):
    t = grey.astype(np.float64) / 255
    s, b, h = (np.array(c, np.float64) for c in stops)
    lo = s + (b - s) * np.clip(t / 0.5, 0, 1)[..., None]
    hi = b + (h - b) * np.clip((t - 0.5) / 0.5, 0, 1)[..., None]
    return np.where((t < 0.5)[..., None], lo, hi)


def recolour_view(im, tones):
    arr = np.asarray(im.convert('RGBA')).copy()
    a = arr[..., 3]
    for c in BODY_CODES:
        m = a == c
        if m.any():
            arr[m, :3] = np.clip(ramp_colour(arr[m, 0], tones[c]) + 0.5, 0, 255).astype(np.uint8)
            arr[m, 3] = 255
    return Image.fromarray(arr, 'RGBA')


MAGENTA = ((70, 0, 70), (225, 40, 225), (255, 190, 255))
TEST_TONES = {254: MAGENTA, 253: ((90, 40, 90), (255, 150, 255), (255, 230, 255)), 252: MAGENTA, 251: MAGENTA, 250: ((40, 0, 50), (120, 30, 150), (200, 120, 230))}
SKIN_T = ((52, 30, 22), (176, 122, 92), (240, 200, 170))
SKIN_TONES = {254: SKIN_T, 253: SKIN_T, 252: SKIN_T, 251: SKIN_T, 250: ((24, 28, 14), (84, 92, 52), (170, 178, 120))}

# --------------------------------------------------------------------- packs

meta_path = RENDERS / 'renders.json'
meta = json.loads(meta_path.read_text()) if meta_path.exists() else {'view': {}, 'pickups': {}}
packs = {}
for group, pack in PACKS.items():
    path = PACK_DIR / f'{pack}.json'
    packs[group] = json.loads(path.read_text()) if path.exists() else {'pack': pack, 'weapons': {}}
    (PACK_DIR / pack).mkdir(parents=True, exist_ok=True)
made = 0
sizes = {}
for wid, w in WEAPONS.items():
    pack = PACKS[w['group']]
    folder = PACK_DIR / pack
    old = packs[w['group']]['weapons'].get(wid, {})
    frames = dict(old.get('frames', {}))
    for frame, info in meta.get('view', {}).get(wid, {}).items():
        src, idp = RENDERS / f'view_{wid}_{frame}.png', RENDERS / f'view_{wid}_{frame}_id.png'
        if SHEETS_ONLY or not src.exists():
            continue
        if not idp.exists():
            raise SystemExit(f'{wid} {frame}: no body-part map ({idp.name})')
        small = finish_view(Image.open(src), Image.open(idp))
        b = bbox(small)
        if b is None:
            raise SystemExit(f'{wid} {frame} rendered empty')
        crop = small.crop(b)
        fname = f'{wid}_{frame}.png'
        save_palette(crop, folder / fname)
        mx, my = info['muzzle']
        e = {'file': fname, 'x': b[0], 'y': b[1], 'w': crop.width, 'h': crop.height, 'muzzle': [round(mx * BASE_W), round(my * BASE_H)]}
        if 'aim' in info:
            ax, ay = info['aim']
            e['aim'] = [round(ax * BASE_W), round(ay * BASE_H)]
        frames[frame] = e
        made += 1
    if (RENDERS / f'{wid}.png').exists() and not SHEETS_ONLY:
        save_palette(pickup_sprite(Image.open(RENDERS / f'{wid}.png').convert('RGBA'), w['width']), folder / f'{wid}.png')
    if not frames:
        continue
    frames = {f: frames[f] for f in FRAME_ORDER if f in frames} | {f: e for f, e in frames.items() if f not in FRAME_ORDER}
    entry = {'name': w['name'], 'base': w['base'], 'group': w['heading'], 'packs': w['packs'], 'tags': w['tags'], 'stats': w['stats'], 'frames': frames,
             'anim': w['anim'], 'pickup': wid, 'sound': {'preset': w['sound'][0], 'pitch': w['sound'][1]}, 'notes': w.get('notes', '')}
    packs[w['group']]['weapons'][wid] = entry
    files = [folder / e['file'] for e in frames.values()] + [folder / f'{wid}.png']
    sizes[wid] = [p.stat().st_size for p in files if p.exists()]
if not SHEETS_ONLY:
    for group, data in packs.items():
        if data['weapons']:
            order = [k for k in WEAPONS if k in data['weapons']] + [k for k in data['weapons'] if k not in WEAPONS]
            data['weapons'] = {k: data['weapons'][k] for k in order}
            (PACK_DIR / f'{PACKS[group]}.json').write_text(json.dumps(data, indent=1) + '\n', newline='\n')
    if AMMO:
        ammo = {'pack': 'firearms-ammo', 'ammo': {}}
        (PACK_DIR / 'firearms-ammo').mkdir(parents=True, exist_ok=True)
        for aid, a in AMMO.items():
            src = RENDERS / f'{aid}.png'
            if src.exists():
                save_palette(pickup_sprite(Image.open(src).convert('RGBA'), a['width']), PACK_DIR / 'firearms-ammo' / f'{aid}.png')
            if (PACK_DIR / 'firearms-ammo' / f'{aid}.png').exists():
                ammo['ammo'][aid] = {'name': a['name'], 'file': f'{aid}.png', 'refills': a['refills'], 'for': a['for'], 'tags': a['tags'], 'notes': a.get('notes', '')}
        (PACK_DIR / 'firearms-ammo.json').write_text(json.dumps(ammo, indent=1) + '\n', newline='\n')

# --------------------------------------------------------------------- review sheets

TILE = 0.3
tones = SKIN_TONES if SKIN else TEST_TONES


def tile(folder, e, wid, frame):
    small = Image.new('RGBA', (BASE_W, BASE_H), (0, 0, 0, 0))
    small.paste(Image.open(folder / e['file']).convert('RGBA'), (e['x'], e['y']))
    c = Image.new('RGBA', (BASE_W, BASE_H), (88, 94, 104, 255))
    c.alpha_composite(recolour_view(small, tones))
    d = ImageDraw.Draw(c)
    mx, my = e['muzzle']
    d.ellipse([mx - 6, my - 6, mx + 6, my + 6], outline=(255, 40, 40), width=3)
    if 'aim' in e:
        ax, ay = e['aim']
        d.line([ax - 16, ay, ax + 16, ay], fill=(60, 255, 60), width=2)
        d.line([ax, ay - 16, ax, ay + 16], fill=(60, 255, 60), width=2)
    c = c.convert('RGB').resize((int(BASE_W * TILE), int(BASE_H * TILE)), Image.Resampling.LANCZOS)
    ImageDraw.Draw(c).text((3, 2), f'{wid} {frame}', fill=(255, 255, 255))
    return c


tw, th = int(BASE_W * TILE), int(BASE_H * TILE)
for group, data in packs.items():
    ids = [k for k in WEAPONS if k in data['weapons']]
    folder = PACK_DIR / PACKS[group]
    for page in range(math.ceil(len(ids) / 6)):
        rows = ids[page * 6:page * 6 + 6]
        sheet = Image.new('RGB', (len(FRAME_ORDER) * tw + th, len(rows) * th), (30, 30, 30))
        for r, wid in enumerate(rows):
            frames = data['weapons'][wid]['frames']
            for c, frame in enumerate(FRAME_ORDER):
                if frame in frames:
                    sheet.paste(tile(folder, frames[frame], wid, frame), (c * tw, r * th))
            p = folder / f'{wid}.png'
            if p.exists():
                bg = Image.new('RGBA', (CANVAS, CANVAS), (70, 66, 60, 255))
                bg.alpha_composite(Image.open(p).convert('RGBA'))
                sheet.paste(bg.convert('RGB').resize((th, th), Image.Resampling.NEAREST), (len(FRAME_ORDER) * tw, r * th))
        sheet.save(SHEETS / f"review-{group}-{page + 1}{'-skin' if SKIN else ''}.png")
if AMMO:
    ids = [a for a in AMMO if (PACK_DIR / 'firearms-ammo' / f'{a}.png').exists()]
    if ids:
        sheet = Image.new('RGB', (len(ids) * (CANVAS * 3 + 8), CANVAS * 3 + 20), (30, 30, 30))
        d = ImageDraw.Draw(sheet)
        for k, aid in enumerate(ids):
            bg = Image.new('RGBA', (CANVAS, CANVAS), (70, 66, 60, 255))
            bg.alpha_composite(Image.open(PACK_DIR / 'firearms-ammo' / f'{aid}.png').convert('RGBA'))
            sheet.paste(bg.convert('RGB').resize((CANVAS * 3, CANVAS * 3), Image.Resampling.NEAREST), (k * (CANVAS * 3 + 8) + 4, 16))
            d.text((k * (CANVAS * 3 + 8) + 4, 2), aid, fill=(255, 255, 255))
        sheet.save(SHEETS / 'review-ammo.png')

for wid, s in sizes.items():
    print(f'{wid:22s} {len(s):2d} files {sum(s) / 1024:7.1f} KB  largest {max(s) / 1024:5.1f} KB  mean {sum(s) / len(s) / 1024:5.1f} KB')
print('firearm sprites done:', made, 'frames made; sheets in', SHEETS)
