"""
Dinosaurs and other prehistoric creatures for Simple FPS Maker: theropods, herbivores and
armoured dinosaurs, sauropods, pterosaurs, marine reptiles and Ice Age megafauna.

Every creature is built in code from simple shapes (balls, tapered tubes, boxes, cones,
flat plates) on a skeleton of joints, posed for each animation frame and rendered with
Blender, like the enemies in tools/art/enemies.py (whose rig, IK and helpers it reuses).
A few parametric body plans make them all:

  theropod   a biped with IK legs and a balancing tail (also bird-like and beaked bipeds)
  quad       a quadruped: ornithischians (frills, plates, spikes, clubs), sauropods,
             hadrosaurs and the mammals (fur fringes, tusks, trunks, antlers, shells)
  ptero      a pterosaur flier with wing membranes rebuilt for every pose
  swim       a marine reptile (or armoured fish) swimmer with flippers and a sweeping tail

Real animals, current science at a retro level of detail (feathered raptors), no designs
from films or games. No downloaded models, textures, reference images or AI tools.

Render (Blender, through the queue; ids, a pack name or 'all'):
  node tools/art/blender-queue.mjs tools/art/dinos.py -- tools/art/out/dinos trex,velociraptor
  (SFM_SAMPLES=12 while iterating; SFM_DINO_FRAMES=idle_r0,attack1 renders only those frames)

Sheets, pack files and review pictures (plain Python, after rendering):
  python tools/art/dinos.py --sheets [ids]

writes src/assets/builtin/creatures/dinos-<pack>.json, their sheets in
src/assets/builtin/creatures/dinos-<pack>/<id>.png, and review sheets in tools/art/out/dinos/.
"""
import json
import math
import os
import sys
from pathlib import Path

# Runs from the project folder (the Blender queue starts there); a copy of this file may be run
# from elsewhere so edits never race a queued render.
ROOT = Path.cwd() if (Path.cwd() / 'tools' / 'art' / 'models.py').exists() else Path(__file__).resolve().parents[2]
HERE = ROOT / 'tools' / 'art'
OUT_DIR = ROOT / 'tools' / 'art' / 'out' / 'dinos'
CREATURES = ROOT / 'src' / 'assets' / 'builtin' / 'creatures'

K = 0.8 / 1.75  # map units per metre: a person (1.75 m) stands 0.8 units (6.4 steps) tall
STEPS = 8  # height steps per map unit
PLAYER_RADIUS = 0.24
MAX_SIZE = 7.9  # the widest picture the game takes is 8 map units (sheet.size)
R = math.radians
ANGLES = (0, 45, 90, 135, 180)
ELEV = 9
DEATH_ELEV = {'death2': 20, 'death3': 38, 'death4': 38}

try:
    import bpy  # noqa: F401
    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False

# ===================================================================== the creatures
# Colours are linear RGB (Blender). Shapes are in metres; most are given relative to the
# hip height (theropods) or the shoulder height (quadrupeds).

PACKS = {
    'theropods': ('dinos-theropods', 'Theropods'),
    'herbivores': ('dinos-herbivores', 'Herbivores'),
    'sauropods': ('dinos-herbivores', 'Sauropods'),
    'armoured': ('dinos-herbivores', 'Armoured dinosaurs'),
    'pterosaurs': ('dinos-sea-and-sky', 'Pterosaurs'),
    'marine': ('dinos-sea-and-sky', 'Marine reptiles'),
    'megafauna': ('dinos-megafauna', 'Prehistoric mammals'),
}

SP = {}


def sp(cid, **kw):
    SP[cid] = kw


# ---------------------------------------------------------------- theropods

TREX_HEAD = {
    'L': 0.55, 'q': 2.8,
    'up': [(0.0, 0.19, 0.03, 0.19), (0.16, 0.24, 0.06, 0.26), (0.42, 0.18, 0.03, 0.23), (0.72, 0.14, 0.0, 0.18), (0.9, 0.12, -0.03, 0.14), (1.0, 0.09, -0.05, 0.09)],
    'jaw_at': (0.05, -0.15), 'jaw': [(0.05, 0.19, 0.0, 0.12), (0.5, 0.15, 0.0, 0.1), (0.96, 0.1, 0.02, 0.07)],
    'teeth': 9, 'tooth': 0.07, 'eye': (0.22, 0.2, 0.17, 0.035),
    'extras': [('ball', (0.17, 0.24, 0.24), (0.045, 0.07, 0.035), 'back', True)],
}

sp('trex', name='Tyrannosaurus rex', pack='theropods', family='Tyrannosaurs', plan='theropod', tags=['tyrannosaur', 'predator', 'cretaceous', 'giant'],
   col={'main': (0.11, 0.07, 0.035), 'belly': (0.32, 0.25, 0.15), 'back': (0.055, 0.04, 0.025), 'stripe': (0.045, 0.03, 0.02)},
   shape={'hip': 3.1, 'bw': 1.05, 'bd': 1.05, 'bl': 1.0, 'legs': (0.43, 0.42, 0.24), 'leg_r': 0.13, 'toe': 0.2, 'toe_r': 0.045,
          'neck': [(0.26, 0.16, 0.15, 28), (0.22, 0.15, 0.13, -12)], 'head_pitch': -6, 'head': TREX_HEAD,
          'tail': (6, 1.75, 0.15, [2, 0, -2, -2, -1, 0]), 'tail_flat': 1.35, 'arms': ('tiny', 0.16, 0.13, 0.04, 2), 'stripes': (0.12, 0.62, 8)},
   attack='roar_bite', temper='hostile', stats={'health': 900, 'damage': 45, 'speed': 3.2, 'aggression': 75, 'sight': 30},
   radius=0.95, voice='theropod', pitch=0.7, notes='Huge, deep skull and tiny arms; roars, then bites.')

RAPTOR_HEAD = {
    'L': 0.52, 'q': 2.4,
    'up': [(0.0, 0.15, 0.05, 0.15), (0.2, 0.17, 0.06, 0.17), (0.5, 0.11, 0.01, 0.11), (0.8, 0.08, 0.0, 0.08), (1.0, 0.055, 0.02, 0.055)],
    'jaw_at': (0.08, -0.08), 'jaw': [(0.08, 0.13, 0.0, 0.06), (0.55, 0.09, 0.0, 0.05), (0.97, 0.05, 0.02, 0.035)],
    'teeth': 8, 'tooth': 0.05, 'eye': (0.2, 0.15, 0.12, 0.05),
    'extras': [],
}

sp('velociraptor', name='Velociraptor', pack='theropods', family='Raptors', plan='theropod', tags=['raptor', 'dromaeosaur', 'feathered', 'predator', 'cretaceous'],
   col={'main': (0.2, 0.15, 0.1), 'belly': (0.5, 0.42, 0.3), 'dark': (0.04, 0.03, 0.025), 'feather': (0.2, 0.1, 0.04), 'feather2': (0.5, 0.44, 0.34),
        'stripe': (0.05, 0.03, 0.018), 'skin': (0.16, 0.11, 0.07)},
   shape={'hip': 0.5, 'bw': 0.85, 'bd': 0.85, 'bl': 0.95, 'legs': (0.4, 0.46, 0.3), 'leg_r': 0.1, 'toe': 0.24, 'toe_r': 0.035, 'sickle': True,
          'neck': [(0.28, 0.1, 0.085, 30), (0.24, 0.085, 0.075, -12)], 'head_pitch': -4, 'head': RAPTOR_HEAD,
          'tail': (6, 2.1, 0.11, [1, 0, -1, -1, 0, 0]), 'tail_flat': 1.1, 'arms': ('wing', 0.36, 0.34, 0.035, 3), 'feathers': True, 'stripes': (0.1, 0.62, 7)},
   attack='raptor', temper='hostile', stats={'health': 35, 'damage': 10, 'speed': 5.8, 'aggression': 90, 'sight': 18},
   radius=0.26, voice='raptor', pitch=1.3, notes='Small, fast and feathered, with a raised sickle claw; leaps at you.')


BASE_THERO = {'bw': 1.0, 'bd': 1.0, 'bl': 1.0, 'legs': (0.43, 0.43, 0.26), 'leg_r': 0.115, 'toe': 0.2, 'toe_r': 0.04, 'head_pitch': -6,
              'neck': [(0.26, 0.15, 0.14, 26), (0.22, 0.14, 0.12, -12)], 'tail': (6, 1.8, 0.14, [2, 0, -2, -2, -1, 0]), 'tail_flat': 1.3,
              'arms': ('long', 0.3, 0.26, 0.045, 3), 'claws': 0.35}


def thero(cid, shape, **kw):
    sp(cid, plan='theropod', shape={**BASE_THERO, **shape}, **kw)


def head(L, up, jaw, jaw_at, eye, teeth=9, tooth=0.06, q=2.5, extras=(), **kw):
    return {'L': L, 'up': up, 'jaw': jaw, 'jaw_at': jaw_at, 'eye': eye, 'teeth': teeth, 'tooth': tooth, 'q': q, 'extras': list(extras), **kw}


ALLO_HEAD = head(0.5, [(0.0, 0.15, 0.04, 0.16), (0.18, 0.17, 0.05, 0.2), (0.45, 0.12, 0.0, 0.17), (0.75, 0.095, -0.02, 0.13), (1.0, 0.07, -0.04, 0.08)],
                 [(0.06, 0.14, 0.0, 0.09), (0.5, 0.1, 0.0, 0.08), (0.96, 0.065, 0.02, 0.05)], (0.06, -0.12), (0.22, 0.14, 0.13, 0.035),
                 extras=[('cone', (0.09, 0.3, 0.17), (0.09, 0.35, 0.27), 0.035, 'horn', True),
                         ('plate', [(0.36, 0.14), (0.78, 0.09), (0.74, 0.12), (0.45, 0.19)], 0.025, 0.05, 'back', True)])
GIGA_HEAD = head(0.58, [(0.0, 0.16, 0.04, 0.17), (0.18, 0.18, 0.05, 0.21), (0.5, 0.125, 0.0, 0.17), (0.8, 0.095, -0.02, 0.13), (1.0, 0.07, -0.03, 0.08)],
                 [(0.06, 0.15, 0.0, 0.1), (0.5, 0.11, 0.0, 0.08), (0.96, 0.07, 0.02, 0.05)], (0.06, -0.13), (0.2, 0.15, 0.14, 0.032),
                 extras=[('ball', (0.12, 0.2, 0.18), (0.05, 0.09, 0.04), 'back', True), ('plate', [(0.4, 0.14), (0.85, 0.09), (0.8, 0.12), (0.5, 0.18)], 0.03, 0.0, 'back', False)])
CARNO_HEAD = head(0.38, [(0.0, 0.21, 0.05, 0.22), (0.2, 0.24, 0.07, 0.27), (0.5, 0.17, 0.02, 0.23), (0.8, 0.13, -0.02, 0.17), (1.0, 0.1, -0.04, 0.11)],
                  [(0.06, 0.17, 0.0, 0.1), (0.5, 0.12, -0.01, 0.08), (0.96, 0.08, 0.02, 0.06)], (0.06, -0.16), (0.24, 0.19, 0.14, 0.04),
                  extras=[('horn', [(0.12, 0.2, 0.27), (0.26, 0.21, 0.34), (0.42, 0.24, 0.44)], 0.09, 0.025, 'horn', True)])
CERATO_HEAD = head(0.5, [(0.0, 0.15, 0.04, 0.16), (0.18, 0.17, 0.05, 0.2), (0.45, 0.12, 0.0, 0.17), (0.75, 0.095, -0.02, 0.13), (1.0, 0.07, -0.04, 0.08)],
                   [(0.06, 0.14, 0.0, 0.09), (0.5, 0.1, 0.0, 0.08), (0.96, 0.065, 0.02, 0.05)], (0.06, -0.12), (0.22, 0.14, 0.13, 0.035), teeth=10, tooth=0.08,
                   extras=[('plate', [(0.62, 0.13), (0.84, 0.1), (0.73, 0.33)], 0.04, 0.0, 'horn', False),
                           ('cone', (0.1, 0.24, 0.17), (0.1, 0.27, 0.27), 0.04, 'horn', True)])
DILO_HEAD = head(0.45, [(0.0, 0.13, 0.04, 0.14), (0.2, 0.14, 0.04, 0.16), (0.5, 0.09, 0.0, 0.13), (0.62, 0.07, -0.03, 0.1), (0.7, 0.08, -0.04, 0.11),
                        (1.0, 0.06, -0.04, 0.07)],
                 [(0.06, 0.12, 0.0, 0.08), (0.5, 0.08, 0.0, 0.06), (0.96, 0.055, 0.02, 0.045)], (0.06, -0.1), (0.22, 0.12, 0.11, 0.04), teeth=9,
                 extras=[('plate', [(0.24, 0.13), (0.85, 0.06), (0.8, 0.14), (0.5, 0.33), (0.3, 0.3)], 0.02, 0.05, 'crest', True)])
SPINO_HEAD = head(0.72, [(0.0, 0.12, 0.04, 0.13), (0.15, 0.13, 0.05, 0.15), (0.35, 0.075, 0.01, 0.1), (0.7, 0.055, -0.01, 0.07), (0.88, 0.065, -0.02, 0.07),
                         (1.0, 0.055, -0.02, 0.05)],
                  [(0.08, 0.1, 0.0, 0.06), (0.5, 0.05, 0.0, 0.05), (0.85, 0.055, 0.0, 0.045), (0.98, 0.045, 0.01, 0.035)], (0.08, -0.1), (0.17, 0.11, 0.12, 0.035),
                  teeth=12, tooth=0.05, extras=[('blob', (0.0, 0.3, 0.13), (0.02, 0.08, 0.04), (0, 0, 0), 'back', False)])
BARY_HEAD = head(0.62, [(0.0, 0.12, 0.04, 0.13), (0.15, 0.13, 0.05, 0.15), (0.35, 0.08, 0.01, 0.1), (0.7, 0.06, -0.01, 0.075), (0.88, 0.07, -0.02, 0.07),
                        (1.0, 0.055, -0.02, 0.05)],
                 [(0.08, 0.1, 0.0, 0.06), (0.5, 0.055, 0.0, 0.05), (0.85, 0.06, 0.0, 0.045), (0.98, 0.045, 0.01, 0.035)], (0.08, -0.1), (0.17, 0.11, 0.12, 0.035),
                 teeth=12, tooth=0.05, extras=[('plate', [(0.3, 0.1), (0.55, 0.07), (0.45, 0.14)], 0.02, 0.0, 'back', False)])
DEINO_HEAD = head(0.55, [(0.0, 0.15, 0.05, 0.15), (0.2, 0.17, 0.06, 0.18), (0.5, 0.115, 0.01, 0.12), (0.8, 0.085, 0.0, 0.085), (1.0, 0.06, 0.01, 0.06)],
                  [(0.08, 0.13, 0.0, 0.065), (0.55, 0.09, 0.0, 0.055), (0.97, 0.055, 0.02, 0.04)], (0.08, -0.09), (0.2, 0.15, 0.12, 0.05), teeth=8, tooth=0.05)
COMPY_HEAD = head(0.5, [(0.0, 0.14, 0.05, 0.14), (0.2, 0.15, 0.06, 0.16), (0.5, 0.09, 0.01, 0.1), (1.0, 0.04, 0.0, 0.045)],
                  [(0.08, 0.12, 0.0, 0.06), (0.55, 0.07, 0.0, 0.045), (0.97, 0.035, 0.01, 0.03)], (0.08, -0.08), (0.22, 0.13, 0.1, 0.06), teeth=6, tooth=0.05)
OVI_HEAD = head(0.42, [(0.0, 0.15, 0.08, 0.18), (0.25, 0.17, 0.08, 0.22), (0.6, 0.12, 0.0, 0.2), (0.85, 0.08, -0.06, 0.13), (1.0, 0.04, -0.1, 0.05)],
                [(0.15, 0.13, 0.0, 0.1), (0.6, 0.1, -0.02, 0.09), (0.95, 0.04, -0.03, 0.04)], (0.15, -0.14), (0.3, 0.15, 0.14, 0.055), teeth=0, beak=0.55, hook=0.05,
                extras=[('blob', (0.0, 0.42, 0.34), (0.03, 0.2, 0.17), (-20, 0, 0), 'crest', False)])
GALLI_HEAD = head(0.18, [(0.0, 0.16, 0.08, 0.17), (0.3, 0.17, 0.08, 0.17), (0.6, 0.08, 0.0, 0.09), (1.0, 0.03, -0.02, 0.03)],
                  [(0.2, 0.13, 0.0, 0.06), (0.6, 0.07, -0.01, 0.05), (0.98, 0.03, 0.0, 0.025)], (0.2, -0.06), (0.27, 0.15, 0.13, 0.08), teeth=0, beak=0.5)
THERI_HEAD = head(0.16, [(0.0, 0.17, 0.06, 0.17), (0.3, 0.18, 0.06, 0.18), (0.65, 0.1, -0.01, 0.12), (1.0, 0.05, -0.04, 0.05)],
                  [(0.15, 0.14, 0.0, 0.07), (0.6, 0.09, -0.01, 0.06), (0.97, 0.04, 0.0, 0.03)], (0.15, -0.08), (0.28, 0.16, 0.12, 0.06), teeth=0, beak=0.65)
TERROR_HEAD = head(0.52, [(0.0, 0.16, 0.08, 0.19), (0.25, 0.17, 0.1, 0.25), (0.6, 0.11, 0.05, 0.22), (0.85, 0.07, 0.0, 0.15), (1.0, 0.035, -0.06, 0.07)],
                   [(0.25, 0.12, 0.0, 0.08), (0.6, 0.09, -0.01, 0.07), (0.95, 0.035, 0.01, 0.035)], (0.25, -0.15), (0.17, 0.15, 0.17, 0.05), teeth=0, beak=0.3, hook=0.1)

thero('allosaurus', dict(hip=2.4, bw=0.92, bd=0.95, legs=(0.43, 0.44, 0.27), head=ALLO_HEAD, stripes=(0.1, 0.7, 10), arms=('long', 0.3, 0.27, 0.045, 3), claws=0.4),
      name='Allosaurus', pack='theropods', family='Big theropods', tags=['allosaur', 'predator', 'jurassic'],
      col={'main': (0.24, 0.14, 0.06), 'belly': (0.42, 0.34, 0.22), 'back': (0.12, 0.07, 0.035), 'stripe': (0.07, 0.04, 0.02), 'horn': (0.3, 0.12, 0.05)},
      attack='roar_bite', temper='hostile', stats={'health': 500, 'damage': 32, 'speed': 3.6, 'aggression': 80, 'sight': 26},
      radius=0.7, voice='theropod', pitch=0.85, notes='Jurassic hunter: narrow skull, small horns before the eyes, banded back; bites.')
thero('giganotosaurus', dict(hip=3.0, bw=0.98, bd=1.05, legs=(0.43, 0.43, 0.25), head=GIGA_HEAD, tail=(6, 1.85, 0.15, [2, 0, -2, -2, -1, 0]), arms=('long', 0.24, 0.2, 0.045, 3)),
      name='Giganotosaurus', pack='theropods', family='Big theropods', tags=['carcharodontosaur', 'predator', 'cretaceous', 'giant'],
      col={'main': (0.14, 0.13, 0.11), 'belly': (0.36, 0.33, 0.27), 'back': (0.07, 0.065, 0.055), 'stripe': (0.06, 0.05, 0.04)},
      attack='roar_bite', temper='hostile', stats={'health': 950, 'damage': 46, 'speed': 3.3, 'aggression': 75, 'sight': 30},
      radius=0.95, voice='theropod', pitch=0.65, notes='One of the biggest meat-eaters: a long, low skull and a grey hide; roars, then bites.')
thero('albertosaurus', dict(hip=2.5, bw=0.86, bd=0.92, legs=(0.43, 0.45, 0.28), head={**TREX_HEAD, 'L': 0.48}, arms=('tiny', 0.15, 0.12, 0.035, 2), stripes=(0.1, 0.65, 9)),
      name='Albertosaurus', pack='theropods', family='Tyrannosaurs', tags=['tyrannosaur', 'predator', 'cretaceous'],
      col={'main': (0.12, 0.11, 0.07), 'belly': (0.38, 0.34, 0.22), 'back': (0.06, 0.055, 0.035), 'stripe': (0.03, 0.03, 0.02)},
      attack='roar_bite', temper='hostile', stats={'health': 450, 'damage': 30, 'speed': 4.0, 'aggression': 80, 'sight': 26},
      radius=0.7, voice='theropod', pitch=0.9, notes='A lighter, faster cousin of the tyrannosaur, olive with dark bands; hunts in packs.')
thero('carnotaurus', dict(hip=2.5, bw=0.85, bd=0.92, legs=(0.44, 0.47, 0.29), head=CARNO_HEAD, arms=('tiny', 0.08, 0.05, 0.03, 4), claws=0.2,
                          extras=[('scutes', 0.2, 0.72, 12, (35, 60), 0.035, 'scute')]),
      name='Carnotaurus', pack='theropods', family='Big theropods', tags=['abelisaur', 'horned', 'predator', 'cretaceous'],
      col={'main': (0.26, 0.09, 0.05), 'belly': (0.45, 0.33, 0.22), 'back': (0.13, 0.04, 0.025), 'stripe': (0.1, 0.035, 0.02), 'scute': (0.16, 0.06, 0.035),
           'horn': (0.32, 0.22, 0.14)},
      attack='roar_bite', temper='hostile', stats={'health': 380, 'damage': 28, 'speed': 4.6, 'aggression': 85, 'sight': 24},
      radius=0.65, voice='theropod', pitch=1.0, notes='Bull-like horns over the eyes, stubby arms, studded hide; fast and aggressive.')
thero('ceratosaurus', dict(hip=1.9, bw=0.85, bd=0.9, legs=(0.43, 0.44, 0.27), head=CERATO_HEAD, tail=(6, 1.9, 0.14, [2, 0, -2, -2, -1, 0]), arms=('long', 0.22, 0.18, 0.04, 4),
                           stripes=(0.08, 0.7, 11), extras=[('ridge', 0.1, 0.9, 22, 0.05, 'scute')]),
      name='Ceratosaurus', pack='theropods', family='Big theropods', tags=['ceratosaur', 'horned', 'predator', 'jurassic'],
      col={'main': (0.1, 0.08, 0.06), 'belly': (0.4, 0.3, 0.2), 'back': (0.05, 0.04, 0.03), 'stripe': (0.3, 0.13, 0.04), 'scute': (0.06, 0.045, 0.035),
           'horn': (0.36, 0.3, 0.22)},
      attack='roar_bite', temper='hostile', stats={'health': 300, 'damage': 24, 'speed': 4.2, 'aggression': 80, 'sight': 22},
      radius=0.55, voice='theropod', pitch=1.05, notes='A blade of a horn on the nose and a row of bony studs down its back; dark with rust bands.')
thero('dilophosaurus', dict(hip=1.75, bw=0.8, bd=0.85, legs=(0.43, 0.46, 0.29), head=DILO_HEAD, neck=[(0.3, 0.12, 0.11, 30), (0.26, 0.11, 0.095, -14)],
                            tail=(6, 2.0, 0.13, [2, 0, -2, -2, -1, 0]), arms=('long', 0.27, 0.23, 0.04, 4), stripes=(0.1, 0.72, 12)),
      name='Dilophosaurus', pack='theropods', family='Big theropods', tags=['crested', 'predator', 'jurassic'],
      col={'main': (0.14, 0.15, 0.07), 'belly': (0.42, 0.38, 0.22), 'back': (0.07, 0.08, 0.035), 'stripe': (0.05, 0.06, 0.03), 'crest': (0.45, 0.1, 0.04)},
      attack='roar_bite', temper='hostile', stats={'health': 220, 'damage': 20, 'speed': 4.6, 'aggression': 80, 'sight': 22},
      radius=0.5, voice='theropod', pitch=1.15, notes='Slender, with two thin red crests along the top of its head; bites.')
thero('spinosaurus', dict(hip=2.3, bw=0.95, bd=0.95, bl=1.45, legs=(0.4, 0.38, 0.22), leg_r=0.12, head=SPINO_HEAD, neck=[(0.34, 0.14, 0.13, 26), (0.3, 0.13, 0.11, -14)],
                          tail=(7, 2.3, 0.13, [2, 0, -2, -2, -1, 0, 0]), tail_flat=1.6, arms=('claw', 0.34, 0.3, 0.055, 3), claws=0.45, stride=0.5,
                          extras=[('sail', 0.38, 0.82, 0.75, 'sail', 'body', 0.025, 1.3), ('ridge', 0.08, 0.38, 14, 0.22, 'sail')]),
      name='Spinosaurus', pack='theropods', family='Spinosaurs', tags=['spinosaur', 'sail', 'fish-eater', 'predator', 'cretaceous', 'giant'],
      col={'main': (0.14, 0.12, 0.09), 'belly': (0.38, 0.34, 0.26), 'back': (0.08, 0.07, 0.055), 'sail': (0.3, 0.1, 0.05), 'spine': (0.2, 0.08, 0.04)},
      attack='roar_bite', temper='hostile', stats={'health': 850, 'damage': 40, 'speed': 3.0, 'aggression': 70, 'sight': 26},
      moves='walk', swims=True, radius=0.95, voice='theropod', pitch=0.75, notes='A tall sail, a long crocodile-like snout, short legs and a finned tail; at home in rivers.')
thero('baryonyx', dict(hip=2.0, bw=0.9, bd=0.9, bl=1.15, head=BARY_HEAD, neck=[(0.32, 0.13, 0.12, 24), (0.28, 0.12, 0.1, -14)], arms=('claw', 0.3, 0.27, 0.05, 3), claws=0.6,
                       stripes=(0.1, 0.7, 9)),
      name='Baryonyx', pack='theropods', family='Spinosaurs', tags=['spinosaur', 'fish-eater', 'predator', 'cretaceous'],
      col={'main': (0.12, 0.14, 0.09), 'belly': (0.4, 0.38, 0.28), 'back': (0.06, 0.07, 0.045), 'stripe': (0.05, 0.06, 0.04)},
      attack='roar_bite', temper='hostile', stats={'health': 380, 'damage': 26, 'speed': 3.8, 'aggression': 70, 'sight': 22},
      swims=True, radius=0.65, voice='theropod', pitch=1.0, notes='A long, narrow snout and a huge hooked thumb claw; hunts fish by rivers.')
thero('suchomimus', dict(hip=2.2, bw=0.9, bd=0.92, bl=1.2, head={**BARY_HEAD, 'L': 0.66}, neck=[(0.32, 0.13, 0.12, 24), (0.28, 0.12, 0.1, -14)], arms=('claw', 0.3, 0.27, 0.05, 3),
                         claws=0.55, extras=[('sail', 0.3, 0.8, 0.22, 'sail', 'body', 0.025, 0.8)]),
      name='Suchomimus', pack='theropods', family='Spinosaurs', tags=['spinosaur', 'fish-eater', 'predator', 'cretaceous'],
      col={'main': (0.3, 0.22, 0.12), 'belly': (0.5, 0.43, 0.3), 'back': (0.16, 0.11, 0.06), 'sail': (0.2, 0.12, 0.06)},
      attack='roar_bite', temper='hostile', stats={'health': 420, 'damage': 26, 'speed': 3.6, 'aggression': 65, 'sight': 22},
      swims=True, radius=0.7, voice='theropod', pitch=0.95, notes='Sandy coloured, a crocodile snout and a low ridge of a sail over its hips.')
thero('acrocanthosaurus', dict(hip=2.7, bw=0.95, bd=1.0, head=ALLO_HEAD, arms=('long', 0.26, 0.22, 0.045, 3), extras=[('ridge', 0.25, 0.86, 20, 0.2, 'sail')]),
      name='Acrocanthosaurus', pack='theropods', family='Big theropods', tags=['carcharodontosaur', 'ridge', 'predator', 'cretaceous', 'giant'],
      col={'main': (0.13, 0.14, 0.1), 'belly': (0.38, 0.36, 0.27), 'back': (0.07, 0.075, 0.05), 'sail': (0.16, 0.09, 0.05)},
      attack='roar_bite', temper='hostile', stats={'health': 650, 'damage': 38, 'speed': 3.4, 'aggression': 75, 'sight': 26},
      radius=0.8, voice='theropod', pitch=0.8, notes='A big hunter with a tall ridge from its neck along its back to the tail.')
thero('megalosaurus', dict(hip=2.0, bw=0.95, bd=0.95, head={**ALLO_HEAD, 'extras': []}, arms=('long', 0.28, 0.24, 0.05, 3)),
      name='Megalosaurus', pack='theropods', family='Big theropods', tags=['megalosaur', 'predator', 'jurassic'],
      col={'main': (0.2, 0.1, 0.05), 'belly': (0.4, 0.3, 0.2), 'back': (0.1, 0.05, 0.03)},
      attack='roar_bite', temper='hostile', stats={'health': 340, 'damage': 26, 'speed': 3.8, 'aggression': 75, 'sight': 22},
      radius=0.6, voice='theropod', pitch=1.0, notes='A sturdy Jurassic meat-eater with strong arms, rust-brown; bites.')
thero('deinonychus', dict(hip=0.88, bw=0.85, bd=0.85, bl=0.95, legs=(0.4, 0.46, 0.28), leg_r=0.1, toe=0.24, toe_r=0.035, sickle=True, head=DEINO_HEAD,
                          neck=[(0.28, 0.1, 0.085, 30), (0.24, 0.085, 0.075, -12)], tail=(6, 2.0, 0.11, [1, 0, -1, -1, 0, 0]), tail_flat=1.1,
                          arms=('wing', 0.36, 0.34, 0.035, 3), feathers=True, stripes=(0.1, 0.6, 6)),
      name='Deinonychus', pack='theropods', family='Raptors', tags=['raptor', 'dromaeosaur', 'feathered', 'predator', 'cretaceous'],
      col={'main': (0.1, 0.1, 0.1), 'belly': (0.45, 0.44, 0.42), 'feather': (0.07, 0.07, 0.075), 'feather2': (0.5, 0.5, 0.48), 'stripe': (0.02, 0.02, 0.02),
           'skin': (0.12, 0.1, 0.08)},
      attack='raptor', temper='hostile', stats={'health': 70, 'damage': 14, 'speed': 5.4, 'aggression': 90, 'sight': 20},
      radius=0.32, voice='raptor', pitch=1.1, notes='A wolf-sized raptor, dark grey feathers with pale wing bars; sickle claws, leaps.')
thero('utahraptor', dict(hip=1.5, bw=0.95, bd=0.95, bl=1.0, legs=(0.4, 0.45, 0.26), leg_r=0.11, toe=0.24, toe_r=0.04, sickle=True, head={**DEINO_HEAD, 'L': 0.5},
                         neck=[(0.27, 0.11, 0.095, 28), (0.23, 0.095, 0.085, -12)], tail=(6, 1.8, 0.12, [1, 0, -1, -1, 0, 0]), tail_flat=1.1,
                         arms=('wing', 0.34, 0.32, 0.04, 3), feathers=True, stripes=(0.1, 0.6, 7)),
      name='Utahraptor', pack='theropods', family='Raptors', tags=['raptor', 'dromaeosaur', 'feathered', 'predator', 'cretaceous'],
      col={'main': (0.16, 0.1, 0.05), 'belly': (0.42, 0.36, 0.26), 'feather': (0.12, 0.06, 0.025), 'feather2': (0.4, 0.2, 0.06), 'stripe': (0.025, 0.015, 0.01),
           'skin': (0.13, 0.09, 0.06)},
      attack='raptor', temper='hostile', stats={'health': 160, 'damage': 22, 'speed': 5.0, 'aggression': 90, 'sight': 22},
      radius=0.45, voice='raptor', pitch=0.85, notes='The giant raptor: heavy, dark brown with black stripes; sickle claws, leaps.')
thero('compsognathus', dict(hip=0.21, bw=0.8, bd=0.85, bl=0.9, legs=(0.4, 0.46, 0.34), leg_r=0.1, toe=0.25, toe_r=0.035, head=COMPY_HEAD,
                            neck=[(0.32, 0.1, 0.085, 30), (0.28, 0.085, 0.075, -14)], tail=(6, 2.6, 0.1, [1, 0, -1, -1, 0, 0]), tail_flat=1.1,
                            arms=('long', 0.25, 0.22, 0.03, 2), stripes=(0.1, 0.65, 8)),
      name='Compsognathus', pack='theropods', family='Small theropods', tags=['small', 'predator', 'jurassic', 'pack'],
      col={'main': (0.22, 0.22, 0.1), 'belly': (0.5, 0.48, 0.34), 'back': (0.1, 0.1, 0.05), 'stripe': (0.06, 0.06, 0.03)},
      attack='raptor', temper='hostile', stats={'health': 8, 'damage': 3, 'speed': 6.0, 'aggression': 70, 'sight': 14},
      radius=0.14, voice='raptor', pitch=1.8, notes='A chicken-sized hunter with a long tail; comes in packs, nips and leaps.')
thero('oviraptor', dict(hip=0.62, bw=0.85, bd=0.9, bl=0.85, legs=(0.4, 0.46, 0.32), leg_r=0.1, toe=0.22, toe_r=0.035, head=OVI_HEAD,
                        neck=[(0.32, 0.1, 0.09, 34), (0.28, 0.09, 0.08, -16)], tail=(5, 1.3, 0.11, [2, 0, -1, -1, 0]), tail_flat=1.1,
                        arms=('wing', 0.38, 0.36, 0.04, 3), feathers=True),
      name='Oviraptor', pack='theropods', family='Small theropods', tags=['oviraptorosaur', 'feathered', 'beaked', 'cretaceous'],
      col={'main': (0.2, 0.18, 0.15), 'belly': (0.55, 0.52, 0.46), 'feather': (0.12, 0.12, 0.13), 'feather2': (0.5, 0.48, 0.44), 'skin': (0.2, 0.16, 0.12),
           'crest': (0.45, 0.12, 0.05), 'beak': (0.12, 0.1, 0.08)},
      attack='peck', temper='defensive', stats={'health': 30, 'damage': 8, 'speed': 5.0, 'aggression': 55, 'sight': 16},
      radius=0.28, voice='big-bird', pitch=1.3, notes='Feathered, with a parrot-like beak and a tall red crest; pecks if cornered.')
thero('gallimimus', dict(hip=1.75, bw=0.75, bd=0.8, bl=0.85, legs=(0.4, 0.5, 0.42), leg_r=0.09, toe=0.2, toe_r=0.035, head=GALLI_HEAD, head_pitch=-10,
                         neck=[(0.3, 0.085, 0.075, 40), (0.28, 0.075, 0.065, -6), (0.26, 0.065, 0.055, -14)], tail=(6, 1.6, 0.11, [1, 0, -1, -1, 0, 0]),
                         tail_flat=1.1, arms=('long', 0.28, 0.26, 0.03, 3), feathers=True, stride=0.7),
      name='Gallimimus', pack='theropods', family='Small theropods', tags=['ornithomimid', 'feathered', 'beaked', 'fast', 'cretaceous'],
      col={'main': (0.3, 0.22, 0.12), 'belly': (0.6, 0.55, 0.45), 'feather': (0.26, 0.17, 0.08), 'feather2': (0.6, 0.55, 0.45), 'skin': (0.3, 0.25, 0.18),
           'beak': (0.15, 0.12, 0.08)},
      attack='peck', temper='skittish', graze='ground', stats={'health': 60, 'damage': 8, 'speed': 6.4, 'aggression': 30, 'sight': 20},
      radius=0.4, voice='big-bird', pitch=1.1, notes='Ostrich-like: long legs and neck, a small beaked head; fast, runs from danger.')
thero('therizinosaurus', dict(hip=2.6, bw=1.05, bd=1.1, bl=0.85, pitch=28, legs=(0.42, 0.42, 0.24), leg_r=0.12, head=THERI_HEAD, head_pitch=-6,
                              neck=[(0.3, 0.13, 0.11, 22), (0.28, 0.11, 0.09, -8), (0.24, 0.09, 0.075, -14)], tail=(5, 0.9, 0.15, [-6, 6, 4, 2, 0]),
                              arms=('claw', 0.42, 0.4, 0.06, 3), arm_rot=12, claws=1.6, feathers=True, graze_lean=-6),
      name='Therizinosaurus', pack='theropods', family='Small theropods', tags=['therizinosaur', 'feathered', 'claws', 'herbivore', 'cretaceous', 'giant'],
      col={'main': (0.22, 0.18, 0.12), 'belly': (0.45, 0.38, 0.28), 'feather': (0.18, 0.13, 0.08), 'feather2': (0.42, 0.34, 0.24), 'skin': (0.2, 0.16, 0.12),
           'beak': (0.12, 0.1, 0.08), 'claw': (0.2, 0.17, 0.13)},
      attack='claw', temper='defensive', graze='high', stats={'health': 600, 'damage': 34, 'speed': 2.4, 'aggression': 45, 'sight': 18},
      radius=0.8, voice='big-bird', pitch=0.7, notes='A tall, pot-bellied, feathered plant-eater with metre-long scythe claws; slashes when threatened.')
thero('terror_bird', dict(hip=1.0, bw=0.85, bd=0.95, bl=0.8, pitch=22, legs=(0.42, 0.5, 0.46), leg_r=0.1, toe=0.24, toe_r=0.035, head=TERROR_HEAD, head_pitch=-4,
                          neck=[(0.32, 0.12, 0.11, 30), (0.3, 0.11, 0.1, -10)], tail=(3, 0.45, 0.12, [-10, 0, 0]), arms=('wing', 0.24, 0.22, 0.035, 2),
                          feathers=True, stride=0.7),
      name='Terror bird', pack='megafauna', family='Prehistoric birds', tags=['phorusrhacid', 'bird', 'predator', 'flightless'],
      col={'main': (0.2, 0.16, 0.12), 'belly': (0.45, 0.4, 0.33), 'feather': (0.16, 0.12, 0.08), 'feather2': (0.42, 0.36, 0.3), 'skin': (0.3, 0.24, 0.12),
           'beak': (0.35, 0.28, 0.12)},
      attack='peck', temper='hostile', stats={'health': 90, 'damage': 22, 'speed': 5.2, 'aggression': 85, 'sight': 20},
      radius=0.35, voice='big-bird', pitch=0.9, notes='A flightless bird taller than a man, with a huge hooked beak; runs you down and strikes.')


# ---------------------------------------------------------------- herbivores

CERATOPS_HEAD = {
    'L': 0.78, 'q': 2.6, 'beak': 0.8, 'mat': 'main',
    'up': [(0.0, 0.22, 0.06, 0.2), (0.25, 0.24, 0.05, 0.23), (0.55, 0.16, -0.02, 0.2), (0.85, 0.09, -0.08, 0.14), (1.0, 0.04, -0.16, 0.06)],
    'jaw_at': (0.18, -0.18), 'jaw': [(0.18, 0.18, 0.0, 0.08), (0.6, 0.11, -0.02, 0.07), (0.98, 0.04, 0.01, 0.04)],
    'teeth': 0, 'eye': (0.33, 0.18, 0.13, 0.04), 'hook': 0.06,
    'extras': [('frill', (0.0, -0.02, 0.32), (0.5, 0.05, 0.44), -48, 'frill', 15, 0.06, (-25, 205)),
               ('horn', [(0.12, 0.3, 0.2), (0.16, 0.45, 0.42), (0.17, 0.66, 0.6), (0.15, 0.86, 0.68)], 0.07, 0.008, 'horn', True),
               ('horn', [(0.0, 0.78, 0.0), (0.0, 0.82, 0.1), (0.0, 0.87, 0.15)], 0.05, 0.01, 'horn', False)],
}

BASE_QUAD = {'fr': 0.11, 'hr': 0.13, 'foot': 'dino', 'front_w': 0.25, 'hind_w': 0.22, 'stride': 0.45, 'neck_at': (-0.22, 0.06)}


def quad(cid, shape, **kw):
    sp(cid, plan='quad', shape={**BASE_QUAD, **shape}, **kw)


def girth(rump, mid, chest, front, back_end=None):
    """A body's cross-sections (half width, half height) at the back end, hips, belly, chest and shoulders."""
    be = back_end or (rump[0] * 0.7, rump[1] * 0.75)
    return [('rump', 0.28, 0.0, be[0], be[1]), ('rump', 0.0, 0.04, rump[0], rump[1]), ('body', 0.0, -0.02, mid[0], mid[1]),
            ('chest', 0.05, 0.0, chest[0], chest[1]), ('chest', -0.2, 0.03, front[0], front[1])]


CERATOPS_BODY = dict(front=(0.36, 0.3, 0.14), hind=(0.42, 0.37, 0.18), fr=0.14, hr=0.16, tl=1.35, front_w=0.28, hind_w=0.25,
                     girth=girth((0.34, 0.33), (0.42, 0.42), (0.37, 0.38), (0.25, 0.28)), neck=[(0.22, 0.25, 0.23, -8)], neck_at=(-0.25, 0.05),
                     head_pitch=-14, tail=(6, 1.5, 0.21, [-4, -4, -2, 0, 0, 2]), stride=0.42)
quad('triceratops', dict(u=2.0, head=CERATOPS_HEAD, stripes=(0.18, 0.7, 7), **CERATOPS_BODY),
     name='Triceratops', pack='herbivores', family='Horned dinosaurs', tags=['ceratopsian', 'horned', 'herbivore', 'cretaceous'],
     col={'main': (0.16, 0.12, 0.06), 'belly': (0.36, 0.3, 0.2), 'back': (0.09, 0.07, 0.04), 'frill': (0.22, 0.09, 0.04), 'stripe': (0.08, 0.06, 0.035)},
     attack='gore', temper='defensive', graze='ground', stats={'health': 700, 'damage': 35, 'speed': 2.6, 'aggression': 55, 'sight': 20},
     radius=0.9, voice='ceratopsian', pitch=0.8, notes='Three horns and a great frill; grazes in herds, charges when threatened.')

STYRA_HEAD = {**CERATOPS_HEAD, 'extras': [
    ('frill', (0.0, -0.02, 0.3), (0.42, 0.05, 0.34), -50, 'frill', 6, 0.32, (35, 145)),
    ('frill', (0.0, -0.02, 0.3), (0.42, 0.05, 0.34), -50, 'frill', 9, 0.05, (-30, 30)),
    ('horn', [(0.0, 0.76, 0.0), (0.0, 0.8, 0.2), (0.0, 0.86, 0.38), (0.0, 0.92, 0.5)], 0.08, 0.01, 'horn', False),
    ('cone', (0.12, 0.3, 0.2), (0.13, 0.33, 0.27), 0.04, 'horn', True)]}
CENTRO_HEAD = {**CERATOPS_HEAD, 'extras': [
    ('frill', (0.0, -0.02, 0.28), (0.4, 0.05, 0.3), -50, 'frill', 12, 0.05, (-30, 210)),
    ('horn', [(0.06, -0.24, 0.48), (0.07, -0.12, 0.56), (0.06, -0.02, 0.52)], 0.05, 0.01, 'horn', True),
    ('horn', [(0.0, 0.74, 0.0), (0.0, 0.78, 0.2), (0.0, 0.86, 0.38), (0.0, 0.97, 0.45)], 0.08, 0.01, 'horn', False),
    ('ball', (0.12, 0.32, 0.2), (0.03, 0.03, 0.03), 'horn', True)]}
STEGO_HEAD = head(0.26, [(0.0, 0.14, 0.04, 0.13), (0.3, 0.14, 0.03, 0.13), (0.7, 0.09, -0.03, 0.09), (1.0, 0.05, -0.06, 0.05)],
                  [(0.15, 0.12, 0.0, 0.06), (0.6, 0.08, -0.01, 0.05), (0.97, 0.04, 0.0, 0.03)], (0.15, -0.08), (0.25, 0.13, 0.08, 0.05), teeth=0, beak=0.8)
ANKY_HEAD = head(0.4, [(0.0, 0.32, 0.05, 0.2), (0.3, 0.3, 0.05, 0.2), (0.7, 0.22, 0.0, 0.16), (1.0, 0.12, -0.05, 0.08)],
                 [(0.25, 0.22, 0.0, 0.07), (0.65, 0.17, -0.01, 0.06), (0.97, 0.1, 0.0, 0.04)], (0.25, -0.12), (0.35, 0.27, 0.1, 0.04), teeth=0, beak=0.85, q=3.2,
                 extras=[('cone', (0.27, 0.06, 0.15), (0.4, -0.08, 0.12), 0.07, 'scute', True), ('cone', (0.27, 0.12, -0.04), (0.37, 0.05, -0.13), 0.06, 'scute', True),
                         ('ball', (0.12, 0.25, 0.22), (0.07, 0.07, 0.04), 'scute', True), ('ball', (0.0, 0.5, 0.17), (0.08, 0.08, 0.04), 'scute', False)])
BRACHIO_HEAD = head(0.2, [(0.0, 0.2, 0.08, 0.2), (0.3, 0.21, 0.15, 0.29), (0.55, 0.18, 0.08, 0.23), (0.8, 0.16, -0.02, 0.15), (1.0, 0.13, -0.05, 0.1)],
                    [(0.2, 0.17, 0.0, 0.08), (0.6, 0.15, 0.0, 0.07), (0.98, 0.12, 0.02, 0.05)], (0.2, -0.13), (0.3, 0.18, 0.13, 0.05), teeth=7, tooth=0.04)
DIPLO_HEAD = head(0.2, [(0.0, 0.14, 0.04, 0.14), (0.4, 0.13, 0.05, 0.13), (0.8, 0.11, -0.02, 0.09), (1.0, 0.1, -0.04, 0.06)],
                  [(0.25, 0.12, 0.0, 0.06), (0.65, 0.1, -0.01, 0.05), (0.98, 0.09, 0.01, 0.04)], (0.25, -0.09), (0.25, 0.13, 0.1, 0.05), teeth=7, tooth=0.04)
APATO_HEAD = head(0.18, [(0.0, 0.16, 0.05, 0.16), (0.4, 0.16, 0.06, 0.17), (0.8, 0.14, -0.01, 0.12), (1.0, 0.13, -0.03, 0.08)],
                  [(0.25, 0.14, 0.0, 0.07), (0.65, 0.12, -0.01, 0.06), (0.98, 0.11, 0.01, 0.05)], (0.25, -0.11), (0.25, 0.15, 0.12, 0.05), teeth=7, tooth=0.04)
CAMARA_HEAD = head(0.17, [(0.0, 0.17, 0.06, 0.18), (0.35, 0.19, 0.1, 0.24), (0.65, 0.17, 0.04, 0.2), (1.0, 0.15, -0.04, 0.12)],
                   [(0.25, 0.15, 0.0, 0.07), (0.65, 0.14, -0.01, 0.07), (0.98, 0.13, 0.01, 0.05)], (0.25, -0.13), (0.3, 0.17, 0.12, 0.05), teeth=7, tooth=0.04, q=3.0)
HADRO_HEAD = head(0.42, [(0.0, 0.15, 0.06, 0.16), (0.25, 0.16, 0.06, 0.2), (0.55, 0.12, 0.0, 0.15), (0.8, 0.12, -0.06, 0.09), (1.0, 0.14, -0.08, 0.06)],
                  [(0.2, 0.13, 0.0, 0.07), (0.6, 0.1, -0.01, 0.06), (0.97, 0.12, 0.01, 0.04)], (0.2, -0.12), (0.27, 0.15, 0.12, 0.045), teeth=0, beak=0.8)
PARA_HEAD = {**HADRO_HEAD, 'extras': [('horn', [(0.0, 0.5, 0.14), (0.0, 0.3, 0.3), (0.0, 0.05, 0.42), (0.0, -0.3, 0.5), (0.0, -0.62, 0.48)], 0.075, 0.055, 'crest', False)]}
CORY_HEAD = {**HADRO_HEAD, 'extras': [('blob', (0.0, 0.22, 0.33), (0.07, 0.25, 0.21), (-12, 0, 0), 'crest', False)]}
EDMONTO_HEAD = {**HADRO_HEAD, 'L': 0.46, 'extras': [('plate', [(0.05, 0.18), (0.3, 0.2), (0.22, 0.3), (0.08, 0.28)], 0.03, 0.0, 'crest', False)]}
MAIA_HEAD = {**HADRO_HEAD, 'extras': [('ball', (0.0, 0.42, 0.18), (0.06, 0.09, 0.07), 'crest', False)]}
IGUANO_HEAD = head(0.42, [(0.0, 0.15, 0.06, 0.17), (0.3, 0.15, 0.05, 0.2), (0.6, 0.11, -0.01, 0.16), (0.85, 0.08, -0.05, 0.1), (1.0, 0.06, -0.07, 0.06)],
                   [(0.2, 0.13, 0.0, 0.08), (0.6, 0.09, -0.01, 0.07), (0.97, 0.05, 0.0, 0.04)], (0.2, -0.13), (0.27, 0.15, 0.13, 0.045), teeth=0, beak=0.85)
PACHY_HEAD = head(0.42, [(0.0, 0.17, 0.06, 0.17), (0.3, 0.18, 0.05, 0.19), (0.65, 0.12, -0.02, 0.15), (1.0, 0.06, -0.06, 0.07)],
                  [(0.2, 0.14, 0.0, 0.07), (0.6, 0.1, -0.01, 0.06), (0.97, 0.05, 0.0, 0.035)], (0.2, -0.12), (0.4, 0.15, 0.1, 0.045), teeth=0, beak=0.85,
                  extras=[('ball', (0.0, 0.22, 0.2), (0.22, 0.28, 0.22), 'dome', False)]
                  + [('cone', (0.18 * math.cos(R(a)), 0.22 - 0.24 * math.sin(R(a)), 0.1), (0.24 * math.cos(R(a)), 0.22 - 0.32 * math.sin(R(a)), 0.08), 0.03, 'horn', False)
                     for a in (-60, -25, 10, 190, 215, 240)]
                  + [('cone', (0.04, 0.78, 0.04), (0.05, 0.84, 0.1), 0.025, 'horn', True)])
PLATEO_HEAD = head(0.16, [(0.0, 0.15, 0.05, 0.16), (0.3, 0.15, 0.05, 0.17), (0.7, 0.1, -0.01, 0.11), (1.0, 0.07, -0.03, 0.06)],
                   [(0.2, 0.13, 0.0, 0.07), (0.6, 0.09, -0.01, 0.06), (0.97, 0.06, 0.0, 0.04)], (0.2, -0.1), (0.28, 0.14, 0.11, 0.05), teeth=8, tooth=0.05)

quad('styracosaurus', dict(u=1.65, head=STYRA_HEAD, stripes=(0.18, 0.7, 7), **CERATOPS_BODY),
     name='Styracosaurus', pack='herbivores', family='Horned dinosaurs', tags=['ceratopsian', 'horned', 'spiked', 'herbivore', 'cretaceous'],
     col={'main': (0.2, 0.13, 0.07), 'belly': (0.4, 0.32, 0.22), 'back': (0.1, 0.065, 0.035), 'frill': (0.3, 0.18, 0.06), 'stripe': (0.09, 0.06, 0.03)},
     attack='gore', temper='defensive', graze='ground', stats={'health': 420, 'damage': 28, 'speed': 2.8, 'aggression': 55, 'sight': 18},
     radius=0.7, voice='ceratopsian', pitch=0.95, notes='A long nose horn and a crown of long spikes round its frill; charges.')
quad('centrosaurus', dict(u=1.7, head=CENTRO_HEAD, **CERATOPS_BODY),
     name='Centrosaurus', pack='herbivores', family='Horned dinosaurs', tags=['ceratopsian', 'horned', 'herbivore', 'cretaceous', 'herd'],
     col={'main': (0.13, 0.12, 0.1), 'belly': (0.36, 0.33, 0.27), 'back': (0.07, 0.065, 0.05), 'frill': (0.32, 0.1, 0.05), 'stripe': (0.06, 0.05, 0.04)},
     attack='gore', temper='defensive', graze='ground', stats={'health': 400, 'damage': 26, 'speed': 2.8, 'aggression': 50, 'sight': 18},
     radius=0.7, voice='ceratopsian', pitch=1.0, notes='One long nose horn and two hooks curling over its red-rimmed frill; lives in big herds.')
STEGO_BODY = dict(front=(0.33, 0.3, 0.14), hind=(0.5, 0.46, 0.2), tl=1.3, front_w=0.2, hind_w=0.2, fr=0.1, hr=0.14,
                  girth=girth((0.25, 0.32), (0.3, 0.36), (0.25, 0.3), (0.16, 0.2)), neck=[(0.25, 0.14, 0.11, -14), (0.22, 0.11, 0.09, -6)], neck_at=(-0.25, 0.0),
                  head_pitch=-16, head=STEGO_HEAD, tail=(6, 2.0, 0.2, [10, 4, 0, -2, -2, -2]))
quad('stegosaurus', dict(u=2.0, stripes=(0.2, 0.75, 8), extras=[('plates', 0.22, 0.94, 17, 0.42, 'plate', 0.42), ('spikes', 0.02, 0.1, 2, 0.42, 62, 25, 'horn', 45)],
                         **STEGO_BODY),
     name='Stegosaurus', pack='armoured', family='Armoured dinosaurs', tags=['stegosaur', 'plates', 'spiked tail', 'herbivore', 'jurassic'],
     col={'main': (0.17, 0.16, 0.08), 'belly': (0.4, 0.37, 0.25), 'back': (0.09, 0.085, 0.04), 'plate': (0.34, 0.13, 0.05), 'stripe': (0.08, 0.08, 0.04)},
     attack='tail', temper='defensive', graze='ground', stats={'health': 600, 'damage': 36, 'speed': 2.2, 'aggression': 50, 'sight': 16},
     radius=0.85, voice='ceratopsian', pitch=0.9, notes='Two rows of tall plates and four tail spikes; swings its tail at anything that comes close.')
quad('kentrosaurus', dict(u=1.1, extras=[('plates', 0.62, 0.95, 8, 0.32, 'plate', 0.5), ('spikes', 0.05, 0.55, 7, 0.38, 22, 20, 'horn', 35),
                                          ('spikes', 0.78, 0.8, 1, 0.55, 88, 0, 'horn', 25)], **STEGO_BODY),
     name='Kentrosaurus', pack='armoured', family='Armoured dinosaurs', tags=['stegosaur', 'spikes', 'herbivore', 'jurassic'],
     col={'main': (0.2, 0.17, 0.1), 'belly': (0.42, 0.38, 0.27), 'back': (0.1, 0.085, 0.05), 'plate': (0.25, 0.2, 0.12)},
     attack='tail', temper='defensive', graze='ground', stats={'health': 260, 'damage': 26, 'speed': 2.5, 'aggression': 55, 'sight': 16},
     radius=0.55, voice='ceratopsian', pitch=1.15, notes='A small stegosaur: plates in front, long spikes down its hips and tail and out of its shoulders.')
quad('ankylosaurus', dict(u=1.5, front=(0.34, 0.3, 0.13), hind=(0.4, 0.36, 0.15), tl=1.45, front_w=0.36, hind_w=0.34, fr=0.13, hr=0.15, q=2.8,
                          girth=girth((0.48, 0.3), (0.58, 0.36), (0.5, 0.32), (0.3, 0.24)), neck=[(0.2, 0.22, 0.2, -6)], neck_at=(-0.22, 0.0), head_pitch=-10,
                          head=ANKY_HEAD, tail=(6, 1.7, 0.18, [2, 0, 0, 0, 0, 0]), belly=-0.5,
                          extras=[('scutes', 0.32, 0.95, 9, (90, 60, 30, 4), 0.11, 'scute', 0.6), ('spikes', 0.42, 0.9, 5, 0.24, 85, 0, 'scute', 15, 0.25),
                                  ('scutes', 0.1, 0.32, 4, (45,), 0.1, 'scute', 0.6), ('club', 0.34)]),
     name='Ankylosaurus', pack='armoured', family='Armoured dinosaurs', tags=['ankylosaur', 'armoured', 'tail club', 'herbivore', 'cretaceous', 'euoplocephalus'],
     col={'main': (0.17, 0.14, 0.09), 'belly': (0.36, 0.3, 0.22), 'back': (0.11, 0.09, 0.06), 'scute': (0.36, 0.32, 0.24)},
     attack='tail', temper='defensive', graze='ground', stats={'health': 800, 'damage': 40, 'speed': 1.9, 'aggression': 45, 'sight': 14},
     radius=0.85, voice='ceratopsian', pitch=0.75, notes='A living tank: armour studs and spikes all over, and a bony club on its tail.')
SAURO = dict(front_base=0, hind_base=0, ext=0.97, foot='pad', stride=0.42, lift=0.1, muscle=1.4, lie_yaw=24)


def tail_curl(n, total, first=2):
    """A long tail swept gently to one side, as a resting animal holds it (a stronger curl does not
    make the picture narrower: it only moves the widest view to a diagonal)."""
    k = n - first
    return {f'tail{first + i}': (0, 0, total / k) for i in range(k)}
quad('brachiosaurus', dict(u=5.5, front=(0.4, 0.37, 0.14), hind=(0.32, 0.3, 0.12), tl=1.0, fr=0.065, hr=0.075, front_w=0.17, hind_w=0.16,
                           girth=girth((0.2, 0.24), (0.27, 0.31), (0.25, 0.3), (0.18, 0.22)), neck_at=(-0.2, 0.1),
                           neck=[(0.27, 0.17, 0.14, 55), (0.27, 0.14, 0.12, 4), (0.27, 0.12, 0.1, 0), (0.27, 0.1, 0.085, -3), (0.25, 0.085, 0.07, -5), (0.22, 0.07, 0.06, -6)],
                           head_pitch=-25, head=BRACHIO_HEAD, tail=(7, 1.5, 0.14, [-24, -6, 0, 0, 2, 2, 2]), stripes=(0.3, 0.55, 5), browse=10, pose=tail_curl(7, 50), **{**SAURO, 'stride': 0.4}),
     name='Brachiosaurus', pack='sauropods', family='Long-necked dinosaurs', tags=['sauropod', 'giant', 'long neck', 'herbivore', 'jurassic'],
     col={'main': (0.15, 0.15, 0.13), 'belly': (0.36, 0.35, 0.3), 'back': (0.09, 0.09, 0.08), 'stripe': (0.11, 0.1, 0.09)},
     attack='stomp', temper='passive', graze='high', stats={'health': 2400, 'damage': 50, 'speed': 1.6, 'aggression': 30, 'sight': 30},
     radius=1.5, voice='sauropod', pitch=0.5, notes='Enormous: long front legs and a neck that reaches the tree tops. Browses; stamps if attacked.')
quad('diplodocus', dict(u=3.4, front=(0.32, 0.29, 0.12), hind=(0.38, 0.35, 0.14), tl=1.4, fr=0.07, hr=0.085, front_w=0.17, hind_w=0.17,
                        girth=girth((0.22, 0.27), (0.28, 0.33), (0.26, 0.3), (0.18, 0.21)), neck_at=(-0.2, 0.05),
                        neck=[(0.36, 0.16, 0.13, 20), (0.34, 0.13, 0.11, 2), (0.34, 0.11, 0.09, 0), (0.33, 0.09, 0.075, -2), (0.32, 0.075, 0.06, -3), (0.3, 0.06, 0.05, -4)],
                        head_pitch=-12, head=DIPLO_HEAD, tail=(10, 3.9, 0.15, [-12, -4, 0, 2, 2, 2, 1, 0, 0, 0]), tail_tip=0.004, tail_taper=1.5,
                        stripes=(0.4, 0.65, 6), pose=tail_curl(10, 24), **SAURO),
     name='Diplodocus', pack='sauropods', family='Long-necked dinosaurs', tags=['sauropod', 'giant', 'long neck', 'whip tail', 'herbivore', 'jurassic'],
     col={'main': (0.2, 0.16, 0.1), 'belly': (0.42, 0.37, 0.27), 'back': (0.12, 0.09, 0.055), 'stripe': (0.1, 0.075, 0.045)},
     attack='stomp', temper='passive', graze='ground', stats={'health': 2200, 'damage': 45, 'speed': 1.7, 'aggression': 30, 'sight': 28},
     radius=1.3, voice='sauropod', pitch=0.55, notes='Very long and low: a long neck held out level and a whip of a tail. Grazes; stamps if attacked.')
quad('apatosaurus', dict(u=3.6, front=(0.33, 0.3, 0.12), hind=(0.38, 0.35, 0.14), tl=1.3, fr=0.08, hr=0.095, front_w=0.19, hind_w=0.19,
                         girth=girth((0.25, 0.29), (0.31, 0.35), (0.29, 0.33), (0.2, 0.24)), neck_at=(-0.2, 0.05), neck_flat=1.35,
                         neck=[(0.34, 0.2, 0.17, 18), (0.32, 0.17, 0.15, 2), (0.3, 0.15, 0.13, 0), (0.3, 0.13, 0.1, -3), (0.28, 0.1, 0.075, -5)],
                         head_pitch=-14, head=APATO_HEAD, tail=(9, 3.3, 0.17, [-12, -4, 0, 2, 2, 2, 1, 0, 0]), tail_tip=0.005, tail_taper=1.4,
                         stripes=(0.4, 0.62, 5), pose=tail_curl(9, 22), **SAURO),
     name='Apatosaurus', pack='sauropods', family='Long-necked dinosaurs', tags=['sauropod', 'giant', 'long neck', 'herbivore', 'jurassic', 'brontosaurus'],
     col={'main': (0.13, 0.12, 0.1), 'belly': (0.34, 0.32, 0.27), 'back': (0.075, 0.07, 0.06), 'stripe': (0.2, 0.12, 0.06)},
     attack='stomp', temper='passive', graze='ground', stats={'health': 2600, 'damage': 50, 'speed': 1.5, 'aggression': 30, 'sight': 28},
     radius=1.35, voice='sauropod', pitch=0.5, notes='A massive sauropod with a thick, deep neck and a long tail (the old "Brontosaurus"). Grazes; stamps.')
quad('camarasaurus', dict(u=3.8, front=(0.36, 0.32, 0.13), hind=(0.35, 0.32, 0.13), tl=1.1, fr=0.075, hr=0.085, front_w=0.18, hind_w=0.17,
                          girth=girth((0.22, 0.26), (0.28, 0.32), (0.27, 0.31), (0.19, 0.23)), neck_at=(-0.2, 0.08),
                          neck=[(0.3, 0.16, 0.14, 32), (0.28, 0.14, 0.12, 0), (0.26, 0.12, 0.1, -4), (0.24, 0.1, 0.085, -6)],
                          head_pitch=-18, head=CAMARA_HEAD, tail=(7, 2.0, 0.15, [-16, -4, 0, 2, 2, 1, 0]), stripes=(0.35, 0.6, 5), **SAURO),
     name='Camarasaurus', pack='sauropods', family='Long-necked dinosaurs', tags=['sauropod', 'giant', 'herbivore', 'jurassic'],
     col={'main': (0.2, 0.18, 0.15), 'belly': (0.45, 0.42, 0.36), 'back': (0.12, 0.1, 0.08), 'stripe': (0.25, 0.15, 0.08)},
     attack='stomp', temper='passive', graze='ground', stats={'health': 2000, 'damage': 45, 'speed': 1.6, 'aggression': 30, 'sight': 28},
     radius=1.25, voice='sauropod', pitch=0.6, notes='A boxy-headed sauropod with a shorter, upturned neck; common in herds.')
quad('argentinosaurus', dict(u=6.6, front=(0.36, 0.32, 0.12), hind=(0.36, 0.32, 0.12), tl=1.05, fr=0.075, hr=0.085, front_w=0.22, hind_w=0.21,
                             girth=girth((0.27, 0.27), (0.34, 0.33), (0.32, 0.31), (0.22, 0.23)), neck_at=(-0.2, 0.08),
                             neck=[(0.3, 0.16, 0.14, 38), (0.3, 0.14, 0.12, 2), (0.28, 0.12, 0.1, 0), (0.27, 0.1, 0.085, -3), (0.25, 0.085, 0.07, -5), (0.22, 0.07, 0.06, -6)],
                             head_pitch=-16, head={**CAMARA_HEAD, 'L': 0.12}, tail=(8, 1.9, 0.15, [-16, -4, 0, 2, 2, 1, 0, 0]), stripes=(0.3, 0.6, 6), pose=tail_curl(8, 22),
                             **{**SAURO, 'stride': 0.4, 'lift': 0.08}),
     name='Argentinosaurus', pack='sauropods', family='Long-necked dinosaurs', tags=['titanosaur', 'sauropod', 'giant', 'herbivore', 'cretaceous'],
     col={'main': (0.22, 0.17, 0.12), 'belly': (0.45, 0.4, 0.32), 'back': (0.13, 0.1, 0.07), 'stripe': (0.15, 0.11, 0.08)},
     attack='stomp', temper='passive', graze='ground', stats={'health': 4000, 'damage': 60, 'speed': 1.4, 'aggression': 25, 'sight': 32},
     radius=1.8, voice='sauropod', pitch=0.4, notes='One of the largest animals that ever walked: a titanosaur as long as three buses. Grazes; stamps.')
HADRO_BODY = dict(front=(0.36, 0.32, 0.14), hind=(0.5, 0.45, 0.24), tl=1.0, front_w=0.18, hind_w=0.19, fr=0.08, hr=0.13, foot='dino',
                  girth=girth((0.22, 0.3), (0.27, 0.34), (0.23, 0.3), (0.15, 0.21)), neck=[(0.3, 0.13, 0.11, 32), (0.26, 0.11, 0.09, -14)], neck_at=(-0.2, 0.08),
                  head_pitch=-14, tail=(6, 1.9, 0.18, [-12, -4, -1, 0, 0, 0]), rear=40)
quad('parasaurolophus', dict(u=2.5, head=PARA_HEAD, stripes=(0.15, 0.72, 10), **HADRO_BODY),
     name='Parasaurolophus', pack='herbivores', family='Duck-billed dinosaurs', tags=['hadrosaur', 'duck-billed', 'crested', 'herbivore', 'cretaceous', 'herd'],
     col={'main': (0.16, 0.15, 0.08), 'belly': (0.4, 0.36, 0.24), 'back': (0.08, 0.08, 0.04), 'stripe': (0.06, 0.06, 0.03), 'beak': (0.1, 0.08, 0.06), 'crest': (0.4, 0.12, 0.05)},
     attack='rear', temper='passive', graze='ground', stats={'health': 380, 'damage': 22, 'speed': 3.2, 'aggression': 30, 'sight': 22},
     radius=0.75, voice='hadrosaur', pitch=0.9, notes='A duck-billed grazer with a long hollow crest curving back from its head; honks, rears up and stamps.')
quad('corythosaurus', dict(u=2.4, head=CORY_HEAD, stripes=(0.15, 0.72, 12), **HADRO_BODY),
     name='Corythosaurus', pack='herbivores', family='Duck-billed dinosaurs', tags=['hadrosaur', 'duck-billed', 'crested', 'herbivore', 'cretaceous', 'herd'],
     col={'main': (0.2, 0.14, 0.08), 'belly': (0.45, 0.38, 0.26), 'back': (0.1, 0.07, 0.04), 'stripe': (0.08, 0.05, 0.03), 'crest': (0.3, 0.2, 0.06), 'beak': (0.1, 0.08, 0.06)},
     attack='rear', temper='passive', graze='ground', stats={'health': 360, 'damage': 20, 'speed': 3.2, 'aggression': 30, 'sight': 22},
     radius=0.72, voice='hadrosaur', pitch=1.0, notes='A duck-bill with a tall, rounded helmet crest; grazes in herds.')
quad('edmontosaurus', dict(u=3.0, head=EDMONTO_HEAD, stripes=(0.15, 0.72, 9), **{**HADRO_BODY, 'tl': 1.05, 'rear': 36}),
     name='Edmontosaurus', pack='herbivores', family='Duck-billed dinosaurs', tags=['hadrosaur', 'duck-billed', 'herbivore', 'cretaceous', 'herd'],
     col={'main': (0.14, 0.13, 0.12), 'belly': (0.38, 0.36, 0.32), 'back': (0.08, 0.075, 0.07), 'stripe': (0.06, 0.06, 0.055), 'crest': (0.35, 0.1, 0.06),
          'beak': (0.1, 0.08, 0.06)},
     attack='rear', temper='passive', graze='ground', stats={'health': 450, 'damage': 24, 'speed': 3.0, 'aggression': 30, 'sight': 22},
     radius=0.85, voice='hadrosaur', pitch=0.85, notes='A big, flat-headed duck-bill with a small fleshy comb; grazes in great herds.')
quad('maiasaura', dict(u=2.3, head=MAIA_HEAD, stripes=(0.15, 0.72, 7), **HADRO_BODY),
     name='Maiasaura', pack='herbivores', family='Duck-billed dinosaurs', tags=['hadrosaur', 'duck-billed', 'herbivore', 'cretaceous', 'herd'],
     col={'main': (0.26, 0.17, 0.09), 'belly': (0.5, 0.42, 0.3), 'back': (0.14, 0.09, 0.05), 'stripe': (0.13, 0.08, 0.04), 'crest': (0.2, 0.12, 0.06), 'beak': (0.1, 0.08, 0.06)},
     attack='rear', temper='passive', graze='ground', stats={'health': 340, 'damage': 20, 'speed': 3.0, 'aggression': 30, 'sight': 22},
     radius=0.72, voice='hadrosaur', pitch=1.05, notes='The "good mother lizard": a brown duck-bill with a small bony bump over its eyes; nests in colonies.')
quad('iguanodon', dict(u=2.6, head=IGUANO_HEAD, stripes=(0.15, 0.72, 8), extras=[('thumbs', 0.12)], **{**HADRO_BODY, 'front': (0.4, 0.36, 0.16), 'fr': 0.09}),
     name='Iguanodon', pack='herbivores', family='Duck-billed dinosaurs', tags=['iguanodont', 'thumb spike', 'herbivore', 'cretaceous', 'herd'],
     col={'main': (0.14, 0.15, 0.09), 'belly': (0.38, 0.38, 0.26), 'back': (0.08, 0.085, 0.05), 'stripe': (0.06, 0.07, 0.04), 'beak': (0.1, 0.08, 0.06)},
     attack='rear', temper='defensive', graze='ground', stats={'health': 480, 'damage': 28, 'speed': 2.8, 'aggression': 40, 'sight': 22},
     radius=0.8, voice='hadrosaur', pitch=0.8, notes='A big plant-eater with a spike on each thumb; rears up and stabs when threatened.')
thero('pachycephalosaurus', dict(hip=1.35, bw=0.95, bd=1.0, bl=0.9, legs=(0.42, 0.44, 0.26), leg_r=0.12, toe=0.2, head=PACHY_HEAD, head_pitch=-8,
                                 neck=[(0.24, 0.14, 0.13, 24), (0.2, 0.13, 0.12, -12)], tail=(6, 1.6, 0.15, [2, 0, 0, 0, 0, 0]), arms=('tiny', 0.17, 0.14, 0.035, 4),
                                 claws=0.15, stripes=(0.12, 0.65, 8), graze_lean=18),
      name='Pachycephalosaurus', pack='herbivores', family='Dome-headed dinosaurs', tags=['pachycephalosaur', 'dome', 'herbivore', 'cretaceous'],
      col={'main': (0.2, 0.15, 0.1), 'belly': (0.45, 0.38, 0.28), 'back': (0.1, 0.075, 0.05), 'stripe': (0.09, 0.06, 0.04), 'dome': (0.42, 0.36, 0.26),
           'beak': (0.1, 0.08, 0.06)},
      attack='headbutt', temper='defensive', graze='ground', stats={'health': 160, 'damage': 22, 'speed': 4.0, 'aggression': 55, 'sight': 18},
      radius=0.45, voice='hadrosaur', pitch=1.3, notes='A thick bony dome ringed with knobs; lowers its head and rams.')
thero('plateosaurus', dict(hip=2.0, bw=0.9, bd=0.95, bl=0.95, pitch=8, legs=(0.43, 0.44, 0.26), leg_r=0.11, head=PLATEO_HEAD, head_pitch=-8,
                           neck=[(0.32, 0.12, 0.1, 24), (0.3, 0.1, 0.085, -6), (0.28, 0.085, 0.07, -10)], tail=(7, 2.1, 0.14, [-4, 0, 0, 0, 2, 2, 2]),
                           arms=('claw', 0.32, 0.28, 0.045, 4), claws=0.4, stripes=(0.12, 0.65, 9), graze_lean=22),
      name='Plateosaurus', pack='sauropods', family='Long-necked dinosaurs', tags=['prosauropod', 'long neck', 'herbivore', 'triassic'],
      col={'main': (0.24, 0.18, 0.1), 'belly': (0.48, 0.42, 0.3), 'back': (0.13, 0.1, 0.055), 'stripe': (0.12, 0.08, 0.045)},
      attack='claw', temper='passive', graze='ground', stats={'health': 300, 'damage': 20, 'speed': 2.8, 'aggression': 30, 'sight': 20},
      radius=0.6, voice='hadrosaur', pitch=0.9, notes='An early long-necked plant-eater that walked on two legs, with big thumb claws.')


# ---------------------------------------------------------------- pterosaurs (sizes in metres)

PTERANODON_HEAD = head(1.25, [(0.0, 0.05, 0.02, 0.07), (0.12, 0.055, 0.02, 0.08), (0.3, 0.04, 0.0, 0.055), (0.6, 0.025, -0.01, 0.035), (1.0, 0.006, -0.02, 0.008)],
                       [(0.12, 0.045, 0.0, 0.03), (0.6, 0.022, 0.0, 0.018), (0.99, 0.006, 0.0, 0.006)], (0.12, -0.045), (0.1, 0.05, 0.045, 0.022), teeth=0, beak=0.18,
                       extras=[('plate', [(0.14, 0.06), (-0.42, 0.26), (-0.52, 0.24), (0.0, 0.02)], 0.012, 0.0, 'crest', False)])
QUETZ_HEAD = head(2.3, [(0.0, 0.045, 0.02, 0.06), (0.12, 0.045, 0.03, 0.075), (0.35, 0.03, 0.01, 0.045), (0.7, 0.018, -0.005, 0.025), (1.0, 0.003, -0.01, 0.004)],
                  [(0.12, 0.04, 0.0, 0.028), (0.6, 0.02, 0.0, 0.016), (0.99, 0.004, 0.0, 0.004)], (0.12, -0.04), (0.09, 0.042, 0.045, 0.016), teeth=0, beak=0.2,
                  extras=[('plate', [(0.06, 0.07), (0.32, 0.04), (0.2, 0.11), (0.1, 0.115)], 0.008, 0.0, 'crest', False)])
DIMORPHO_HEAD = head(0.23, [(0.0, 0.12, 0.04, 0.15), (0.25, 0.13, 0.06, 0.25), (0.6, 0.1, 0.02, 0.2), (0.9, 0.06, -0.04, 0.1), (1.0, 0.04, -0.06, 0.05)],
                     [(0.15, 0.1, 0.0, 0.07), (0.6, 0.07, 0.0, 0.06), (0.97, 0.035, 0.01, 0.03)], (0.15, -0.12), (0.18, 0.11, 0.12, 0.06), teeth=8, tooth=0.08)
RHAMPHO_HEAD = head(0.15, [(0.0, 0.13, 0.04, 0.13), (0.2, 0.14, 0.05, 0.15), (0.5, 0.07, 0.0, 0.08), (1.0, 0.02, -0.01, 0.02)],
                    [(0.12, 0.11, 0.0, 0.06), (0.55, 0.06, 0.0, 0.04), (0.98, 0.02, 0.01, 0.015)], (0.12, -0.08), (0.17, 0.12, 0.09, 0.06), teeth=7, tooth=0.14)
PTERODACTYLUS_HEAD = head(0.1, [(0.0, 0.12, 0.04, 0.12), (0.2, 0.12, 0.05, 0.13), (0.5, 0.06, 0.0, 0.07), (1.0, 0.02, -0.01, 0.02)],
                          [(0.12, 0.1, 0.0, 0.05), (0.55, 0.05, 0.0, 0.035), (0.98, 0.018, 0.01, 0.015)], (0.12, -0.07), (0.17, 0.11, 0.08, 0.06), teeth=9, tooth=0.05,
                          extras=[('plate', [(0.05, 0.15), (0.45, 0.06), (0.3, 0.13), (0.15, 0.2)], 0.01, 0.0, 'crest', False)])

sp('pteranodon', name='Pteranodon', pack='pterosaurs', family='Pterosaurs', plan='ptero', tags=['pterosaur', 'flying', 'crested', 'fish-eater', 'cretaceous'],
   col={'main': (0.32, 0.27, 0.2), 'belly': (0.55, 0.5, 0.42), 'back': (0.2, 0.16, 0.12), 'wing': (0.2, 0.11, 0.065), 'wingbone': (0.28, 0.18, 0.11),
        'crest': (0.45, 0.1, 0.04), 'beak': (0.5, 0.42, 0.26)},
   shape={'u': 1.0, 'torso': 0.55, 'girth': (0.13, 0.15), 'neck': [(0.2, 0.07, 0.06, 12), (0.2, 0.06, 0.055, -4), (0.18, 0.055, 0.05, -8)],
          'head': PTERANODON_HEAD, 'head_pitch': -4, 'tail': (2, 0.14, 0.04, [0, 0]), 'arm': (0.28, 0.45, 0.62, 1.86), 'arm_r': 0.03, 'leg': (0.26, 0.3, 0.1), 'leg_r': 0.025},
   attack='swoop', temper='hostile', moves='fly', fly_height=14, stats={'health': 60, 'damage': 12, 'speed': 5.0, 'aggression': 70, 'sight': 30},
   radius=0.6, voice='pterosaur', pitch=1.0, notes='A great glider with a long toothless beak and a crest sweeping back from its head; dives to stab with its beak.')
sp('quetzalcoatlus', name='Quetzalcoatlus', pack='pterosaurs', family='Pterosaurs', plan='ptero', tags=['pterosaur', 'flying', 'azhdarchid', 'giant', 'cretaceous'],
   col={'main': (0.38, 0.36, 0.33), 'belly': (0.6, 0.58, 0.54), 'back': (0.22, 0.21, 0.2), 'wing': (0.16, 0.13, 0.11), 'wingbone': (0.3, 0.28, 0.25),
        'crest': (0.4, 0.08, 0.04), 'beak': (0.42, 0.36, 0.25)},
   shape={'u': 1.0, 'torso': 0.8, 'girth': (0.2, 0.22), 'neck': [(0.6, 0.11, 0.1, 18), (0.6, 0.1, 0.09, -4), (0.6, 0.09, 0.08, -6), (0.55, 0.08, 0.075, -10)],
          'head': QUETZ_HEAD, 'head_pitch': -8, 'tail': (2, 0.18, 0.06, [0, 0]), 'arm': (0.45, 0.75, 1.15, 2.85), 'arm_r': 0.05, 'leg': (0.75, 0.85, 0.2), 'leg_r': 0.05},
   attack='swoop', temper='hostile', moves='fly', fly_height=16, stats={'health': 300, 'damage': 30, 'speed': 4.5, 'aggression': 75, 'sight': 34},
   radius=0.9, voice='pterosaur', pitch=0.6, notes='A flier as big as a small plane, with a giraffe-long neck and a spear of a beak; swoops on anything it can swallow.')
sp('dimorphodon', name='Dimorphodon', pack='pterosaurs', family='Pterosaurs', plan='ptero', tags=['pterosaur', 'flying', 'long tail', 'jurassic', 'small'],
   col={'main': (0.12, 0.1, 0.08), 'belly': (0.38, 0.33, 0.25), 'back': (0.07, 0.06, 0.05), 'wing': (0.1, 0.07, 0.05), 'wingbone': (0.14, 0.11, 0.08),
        'beak': (0.5, 0.3, 0.06)},
   shape={'u': 1.0, 'torso': 0.22, 'girth': (0.05, 0.06), 'neck': [(0.07, 0.03, 0.028, 14), (0.07, 0.028, 0.026, -6)], 'head': DIMORPHO_HEAD, 'head_pitch': -2,
          'tail': (8, 0.5, 0.025, [4, 0, 0, 0, 0, 0, 0, 0]), 'vane': (0.06, 0.05), 'arm': (0.08, 0.12, 0.04, 0.45), 'arm_r': 0.008, 'leg': (0.09, 0.1, 0.035),
          'leg_r': 0.007},
   attack='swoop', temper='hostile', moves='fly', fly_height=10, stats={'health': 12, 'damage': 5, 'speed': 5.5, 'aggression': 75, 'sight': 18},
   radius=0.2, voice='pterosaur', pitch=1.7, notes='A small, dark flier with a big puffin-like head full of teeth and a long tail; comes in flocks.')
sp('rhamphorhynchus', name='Rhamphorhynchus', pack='pterosaurs', family='Pterosaurs', plan='ptero', tags=['pterosaur', 'flying', 'long tail', 'fish-eater', 'jurassic', 'small'],
   col={'main': (0.3, 0.27, 0.22), 'belly': (0.55, 0.52, 0.46), 'back': (0.18, 0.16, 0.13), 'wing': (0.2, 0.16, 0.12), 'wingbone': (0.26, 0.22, 0.17),
        'fin': (0.45, 0.08, 0.04)},
   shape={'u': 1.0, 'torso': 0.15, 'girth': (0.035, 0.045), 'neck': [(0.05, 0.022, 0.02, 14), (0.05, 0.02, 0.018, -6)], 'head': RHAMPHO_HEAD, 'head_pitch': -4,
          'tail': (8, 0.4, 0.03, [2, 0, 0, 0, 0, 0, 0, 0]), 'vane': (0.07, 0.06), 'arm': (0.06, 0.09, 0.03, 0.42), 'arm_r': 0.006, 'leg': (0.05, 0.06, 0.02),
          'leg_r': 0.005},
   attack='swoop', temper='defensive', moves='fly', fly_height=10, stats={'health': 10, 'damage': 4, 'speed': 5.5, 'aggression': 50, 'sight': 18},
   radius=0.18, voice='pterosaur', pitch=1.9, notes='A small fish-catcher with needle teeth and a long tail ending in a red diamond-shaped vane.')
sp('pterodactylus', name='Pterodactylus', pack='pterosaurs', family='Pterosaurs', plan='ptero', tags=['pterosaur', 'flying', 'jurassic', 'small'],
   col={'main': (0.4, 0.32, 0.22), 'belly': (0.6, 0.54, 0.44), 'back': (0.26, 0.2, 0.13), 'wing': (0.26, 0.17, 0.1), 'wingbone': (0.34, 0.25, 0.16),
        'crest': (0.5, 0.25, 0.1)},
   shape={'u': 1.0, 'torso': 0.11, 'girth': (0.03, 0.035), 'neck': [(0.04, 0.017, 0.015, 16), (0.04, 0.015, 0.014, -4), (0.035, 0.014, 0.013, -8)],
          'head': PTERODACTYLUS_HEAD, 'head_pitch': -6, 'tail': (2, 0.02, 0.01, [0, 0]), 'arm': (0.055, 0.085, 0.075, 0.27), 'arm_r': 0.005, 'leg': (0.05, 0.055, 0.02),
          'leg_r': 0.004},
   attack='swoop', temper='skittish', moves='fly', fly_height=9, stats={'health': 8, 'damage': 3, 'speed': 6.0, 'aggression': 30, 'sight': 18},
   radius=0.16, voice='pterosaur', pitch=2.0, notes='A crow-sized flier with a slender toothy beak and a small soft crest; wheels about in flocks.')

# ---------------------------------------------------------------- marine reptiles and fish (sizes in metres)

MOSA_HEAD = head(1.7, [(0.0, 0.16, 0.03, 0.13), (0.2, 0.16, 0.04, 0.14), (0.5, 0.11, 0.0, 0.1), (0.85, 0.075, -0.01, 0.065), (1.0, 0.05, -0.01, 0.04)],
                 [(0.04, 0.14, 0.0, 0.08), (0.5, 0.095, 0.0, 0.06), (0.97, 0.05, 0.01, 0.035)], (0.04, -0.1), (0.2, 0.14, 0.08, 0.03), teeth=12, tooth=0.06)
PLESIO_HEAD = head(0.3, [(0.0, 0.16, 0.03, 0.15), (0.3, 0.15, 0.03, 0.14), (0.7, 0.08, -0.01, 0.08), (1.0, 0.04, -0.02, 0.04)],
                   [(0.1, 0.13, 0.0, 0.07), (0.6, 0.07, 0.0, 0.05), (0.98, 0.035, 0.01, 0.03)], (0.1, -0.1), (0.25, 0.13, 0.08, 0.05), teeth=9, tooth=0.12)
PLIO_HEAD = head(1.35, [(0.0, 0.17, 0.04, 0.16), (0.2, 0.18, 0.05, 0.17), (0.5, 0.11, 0.0, 0.11), (0.85, 0.07, -0.01, 0.065), (1.0, 0.06, -0.01, 0.045)],
                 [(0.05, 0.15, 0.0, 0.09), (0.5, 0.1, 0.0, 0.07), (0.97, 0.06, 0.01, 0.04)], (0.05, -0.12), (0.18, 0.13, 0.12, 0.03), teeth=10, tooth=0.09)
ICHTHY_HEAD = head(0.45, [(0.0, 0.2, 0.03, 0.22), (0.25, 0.18, 0.04, 0.2), (0.45, 0.07, -0.02, 0.07), (1.0, 0.025, -0.02, 0.025)],
                   [(0.1, 0.15, 0.0, 0.1), (0.45, 0.06, 0.0, 0.04), (0.98, 0.022, 0.0, 0.02)], (0.1, -0.1), (0.2, 0.15, 0.06, 0.09), teeth=10, tooth=0.04)
DUNK_HEAD = head(1.1, [(0.0, 0.3, 0.05, 0.3), (0.3, 0.28, 0.06, 0.3), (0.7, 0.2, 0.0, 0.22), (1.0, 0.1, -0.05, 0.12)],
                 [(0.15, 0.24, 0.0, 0.12), (0.6, 0.17, 0.0, 0.1), (0.97, 0.08, 0.02, 0.06)], (0.15, -0.2), (0.6, 0.18, 0.06, 0.035), teeth=0, q=3.2, mat='plate',
                 jaw_mat='plate', extras=[('cone', (0.05, 0.93, -0.14), (0.05, 0.99, -0.26), 0.035, 'teeth', True),
                                          ('plate', [(0.1, -0.05), (0.62, -0.08), (0.55, 0.05), (0.15, 0.12)], 0.025, 0.27, 'back', True)])

SWIM_FLIP = dict(stroke='flipper', jaw_open=42)
sp('mosasaurus', name='Mosasaurus', pack='marine', family='Marine reptiles', plan='swim', tags=['mosasaur', 'marine reptile', 'swimmer', 'predator', 'cretaceous', 'giant'],
   col={'main': (0.08, 0.1, 0.12), 'belly': (0.5, 0.5, 0.46), 'back': (0.04, 0.05, 0.06), 'fin': (0.05, 0.06, 0.07), 'stripe': (0.05, 0.06, 0.07)},
   shape={'u': 1.0, 'torso': 4.2, 'girth': [(0.0, 0.48, 0.5, 0.0), (0.35, 0.6, 0.64, 0.02), (0.7, 0.58, 0.6, 0.02), (1.0, 0.45, 0.46, 0.02)],
          'neck': [(0.6, 0.38, 0.3, 0)], 'head': MOSA_HEAD, 'tail': (8, 6.0, 0.5, [0, 0, 0, 0, 0, 0, -14, -10]), 'tail_flat': 1.6, 'tail_tip': 0.06,
          'fluke': ('mosa', 1.6), 'front': (1.3, 0.55, 0.45, -0.38, 0.5), 'hind': (1.1, 0.48, -0.4, -0.4, 0.42), 'tail_swing': 12, 'jaw_open': 40},
   attack='swim_bite', temper='hostile', moves='swim', stats={'health': 1400, 'damage': 50, 'speed': 4.5, 'aggression': 80, 'sight': 30},
   radius=1.3, voice='marine-reptile', pitch=0.6, notes='A giant sea lizard with a shark-like tail fin, paddle flippers and jaws lined with teeth; hunts at the surface.')
sp('plesiosaurus', name='Plesiosaurus', pack='marine', family='Marine reptiles', plan='swim', tags=['plesiosaur', 'marine reptile', 'swimmer', 'long neck', 'jurassic'],
   col={'main': (0.2, 0.17, 0.13), 'belly': (0.5, 0.46, 0.4), 'back': (0.12, 0.1, 0.08), 'fin': (0.14, 0.12, 0.09)},
   shape={'u': 1.0, 'torso': 1.2, 'girth': [(0.0, 0.3, 0.22, 0.0), (0.4, 0.4, 0.28, 0.0), (0.75, 0.38, 0.27, 0.0), (1.0, 0.26, 0.2, 0.02)],
          'neck': [(0.22, 0.13, 0.115, 6), (0.22, 0.115, 0.1, 2), (0.22, 0.1, 0.09, 0), (0.22, 0.09, 0.08, -2), (0.2, 0.08, 0.07, -4), (0.2, 0.07, 0.06, -4)],
          'head': PLESIO_HEAD, 'tail': (4, 0.65, 0.18, [0, 0, 0, 0]), 'tail_flat': 1.0, 'fluke': ('small', 0.25),
          'front': (0.85, 0.24, 0.25, -0.15, 0.28), 'hind': (0.8, 0.22, -0.3, -0.15, 0.24), **SWIM_FLIP},
   attack='swim_bite', temper='defensive', moves='swim', stats={'health': 120, 'damage': 14, 'speed': 4.0, 'aggression': 50, 'sight': 20},
   radius=0.6, voice='marine-reptile', pitch=1.2, notes='A broad body with four long flippers, a long neck and a small head full of needle teeth; snaps at fish, and at you if crowded.')
sp('elasmosaurus', name='Elasmosaurus', pack='marine', family='Marine reptiles', plan='swim', tags=['plesiosaur', 'marine reptile', 'swimmer', 'long neck', 'cretaceous', 'giant'],
   col={'main': (0.16, 0.18, 0.18), 'belly': (0.5, 0.5, 0.46), 'back': (0.09, 0.1, 0.1), 'fin': (0.11, 0.12, 0.12)},
   shape={'u': 1.0, 'torso': 2.4, 'girth': [(0.0, 0.55, 0.4, 0.0), (0.4, 0.75, 0.52, 0.0), (0.75, 0.72, 0.5, 0.0), (1.0, 0.45, 0.36, 0.02)],
          'neck': [(0.85, 0.3, 0.27, 6), (0.85, 0.27, 0.24, 2), (0.85, 0.24, 0.22, 0), (0.85, 0.22, 0.2, 0), (0.85, 0.2, 0.18, -1), (0.85, 0.18, 0.16, -2),
                   (0.85, 0.16, 0.15, -2), (0.8, 0.15, 0.14, -2)],
          'head': {**PLESIO_HEAD, 'L': 0.5}, 'tail': (5, 1.6, 0.35, [0, 0, 0, 0, 0]), 'tail_flat': 1.0, 'fluke': ('small', 0.5),
          'front': (1.8, 0.45, 0.5, -0.3, 0.55), 'hind': (1.6, 0.42, -0.6, -0.3, 0.5), **SWIM_FLIP},
   attack='swim_bite', temper='defensive', moves='swim', stats={'health': 500, 'damage': 22, 'speed': 3.5, 'aggression': 45, 'sight': 26},
   radius=1.0, voice='marine-reptile', pitch=0.9, notes='A plesiosaur with an enormous neck, longer than its body and tail together; a small head snaps from far away.')
sp('liopleurodon', name='Liopleurodon', pack='marine', family='Marine reptiles', plan='swim', tags=['pliosaur', 'marine reptile', 'swimmer', 'predator', 'jurassic'],
   col={'main': (0.1, 0.1, 0.12), 'belly': (0.46, 0.44, 0.42), 'back': (0.05, 0.05, 0.06), 'fin': (0.07, 0.07, 0.08), 'stripe': (0.06, 0.06, 0.07)},
   shape={'u': 1.0, 'torso': 2.8, 'girth': [(0.0, 0.45, 0.42, 0.0), (0.4, 0.6, 0.55, 0.0), (0.75, 0.58, 0.52, 0.0), (1.0, 0.45, 0.42, 0.02)],
          'neck': [(0.45, 0.4, 0.34, 2)], 'head': PLIO_HEAD, 'tail': (5, 1.7, 0.35, [0, 0, 0, 0, 0]), 'tail_flat': 1.0, 'fluke': ('small', 0.4),
          'front': (1.5, 0.45, 0.45, -0.3, 0.5), 'hind': (1.4, 0.42, -0.5, -0.3, 0.45), **SWIM_FLIP},
   attack='swim_bite', temper='hostile', moves='swim', stats={'health': 700, 'damage': 40, 'speed': 4.2, 'aggression': 80, 'sight': 26},
   radius=1.0, voice='marine-reptile', pitch=0.75, notes='A short-necked pliosaur with a huge toothy head and four powerful flippers; an ambush hunter.')
sp('kronosaurus', name='Kronosaurus', pack='marine', family='Marine reptiles', plan='swim', tags=['pliosaur', 'marine reptile', 'swimmer', 'predator', 'cretaceous', 'giant'],
   col={'main': (0.14, 0.12, 0.1), 'belly': (0.45, 0.42, 0.36), 'back': (0.07, 0.06, 0.05), 'fin': (0.09, 0.08, 0.07), 'stripe': (0.08, 0.07, 0.06)},
   shape={'u': 1.5, 'torso': 2.8, 'girth': [(0.0, 0.45, 0.42, 0.0), (0.4, 0.6, 0.55, 0.0), (0.75, 0.58, 0.52, 0.0), (1.0, 0.45, 0.42, 0.02)],
          'neck': [(0.4, 0.42, 0.37, 2)], 'head': {**PLIO_HEAD, 'L': 1.55}, 'tail': (5, 1.6, 0.35, [0, 0, 0, 0, 0]), 'tail_flat': 1.0, 'fluke': ('small', 0.4),
          'front': (1.5, 0.45, 0.45, -0.3, 0.5), 'hind': (1.4, 0.42, -0.5, -0.3, 0.45), 'stripes': (0.3, 0.65, 6), **SWIM_FLIP},
   attack='swim_bite', temper='hostile', moves='swim', stats={'health': 1200, 'damage': 50, 'speed': 4.0, 'aggression': 85, 'sight': 28},
   radius=1.3, voice='marine-reptile', pitch=0.55, notes='A giant pliosaur, its head over two metres long; the top predator of its sea.')
sp('ichthyosaurus', name='Ichthyosaurus', pack='marine', family='Marine reptiles', plan='swim', tags=['ichthyosaur', 'marine reptile', 'swimmer', 'jurassic'],
   col={'main': (0.07, 0.08, 0.1), 'belly': (0.45, 0.45, 0.43), 'back': (0.035, 0.04, 0.05), 'fin': (0.05, 0.055, 0.07), 'eye': (0.6, 0.5, 0.2)},
   shape={'u': 1.0, 'torso': 0.7, 'girth': [(0.0, 0.12, 0.15, 0.0), (0.35, 0.17, 0.22, 0.01), (0.7, 0.17, 0.21, 0.01), (1.0, 0.13, 0.16, 0.01)],
          'neck': [(0.08, 0.12, 0.11, 0)], 'head': ICHTHY_HEAD, 'tail': (6, 0.75, 0.12, [0, 0, 0, 0, -6, -14]), 'tail_flat': 1.5, 'tail_tip': 0.015,
          'fluke': ('ichthy', 0.55), 'dorsal': (-0.35, 0.19, 0.25, 0.2), 'front': (0.32, 0.1, 0.15, -0.12, 0.12), 'hind': (0.18, 0.07, -0.05, -0.12, 0.1),
          'tail_swing': 16, 'jaw_open': 30},
   attack='swim_bite', temper='defensive', moves='swim', stats={'health': 60, 'damage': 10, 'speed': 6.0, 'aggression': 40, 'sight': 22},
   radius=0.35, voice='marine-reptile', pitch=1.4, notes='A dolphin-shaped reptile with huge eyes, a long thin snout, a back fin and a crescent tail; fast.')
sp('dunkleosteus', name='Dunkleosteus', pack='marine', family='Prehistoric fish', plan='swim', tags=['placoderm', 'armoured fish', 'fish', 'swimmer', 'predator', 'devonian'],
   col={'main': (0.24, 0.25, 0.25), 'belly': (0.55, 0.55, 0.52), 'back': (0.12, 0.13, 0.14), 'plate': (0.17, 0.16, 0.15), 'fin': (0.16, 0.17, 0.18),
        'eye': (0.7, 0.6, 0.3)},
   shape={'u': 1.0, 'torso': 2.0, 'girth': [(0.0, 0.3, 0.38, 0.0), (0.4, 0.42, 0.5, 0.0), (0.8, 0.48, 0.55, 0.0), (1.0, 0.45, 0.5, 0.0)],
          'neck': [(0.15, 0.42, 0.42, 0)], 'head': DUNK_HEAD, 'tail': (6, 1.3, 0.28, [0, 0, 0, 0, 4, 8]), 'tail_flat': 1.5, 'tail_tip': 0.03, 'fluke': ('shark', 1.1),
          'dorsal': (-0.5, 0.42, 0.6, 0.45), 'front': (0.6, 0.3, 0.6, -0.35, 0.4), 'hind': (0.35, 0.18, 0.2, -0.35, 0.25), 'tail_swing': 14, 'jaw_open': 45},
   attack='swim_bite', temper='hostile', moves='swim', stats={'health': 600, 'damage': 45, 'speed': 3.5, 'aggression': 85, 'sight': 22},
   radius=0.9, voice='fish', pitch=0.7, notes='An armoured fish with a head of bone plates and self-sharpening blades for teeth; bites through anything.')


# ---------------------------------------------------------------- prehistoric mammals and other megafauna

MAMMOTH_HEAD = head(0.42, [(0.0, 0.3, 0.3, 0.42), (0.3, 0.32, 0.18, 0.46), (0.65, 0.24, -0.04, 0.34), (1.0, 0.17, -0.2, 0.18)],
                    [(0.4, 0.16, 0.0, 0.1), (0.75, 0.11, 0.0, 0.07)], (0.4, -0.32), (0.55, 0.25, 0.04, 0.035), teeth=0,
                    extras=[('blob', (0.3, 0.12, 0.06), (0.05, 0.12, 0.15), (0, 0, 15), 'fur', True),
                            ('horn', [(0.14, 0.85, -0.25), (0.22, 1.1, -0.6), (0.42, 1.55, -0.78), (0.6, 2.05, -0.55), (0.52, 2.35, -0.12), (0.34, 2.42, 0.15)],
                             0.085, 0.03, 'tusk', True)])
MASTODON_HEAD = head(0.48, [(0.0, 0.28, 0.18, 0.34), (0.3, 0.3, 0.12, 0.38), (0.65, 0.23, -0.04, 0.3), (1.0, 0.16, -0.18, 0.17)],
                     [(0.4, 0.16, 0.0, 0.1), (0.75, 0.11, 0.0, 0.07)], (0.4, -0.3), (0.55, 0.24, 0.04, 0.035), teeth=0,
                     extras=[('blob', (0.3, 0.12, 0.04), (0.05, 0.13, 0.16), (0, 0, 15), 'fur', True),
                             ('horn', [(0.14, 0.85, -0.25), (0.2, 1.15, -0.55), (0.28, 1.6, -0.62), (0.32, 2.0, -0.45), (0.28, 2.25, -0.22)], 0.075, 0.03, 'tusk', True)])
RHINO_HEAD = head(0.62, [(0.0, 0.2, 0.08, 0.24), (0.3, 0.2, 0.06, 0.24), (0.7, 0.17, -0.02, 0.18), (1.0, 0.15, -0.06, 0.12)],
                  [(0.3, 0.15, 0.0, 0.08), (0.7, 0.13, 0.0, 0.07), (0.98, 0.12, 0.01, 0.05)], (0.3, -0.18), (0.5, 0.18, 0.06, 0.03), teeth=0,
                  extras=[('horn', [(0.0, 0.9, 0.08), (0.0, 0.98, 0.4), (0.0, 1.05, 0.75), (0.0, 1.06, 1.0)], 0.11, 0.015, 'horn', False),
                          ('horn', [(0.0, 0.6, 0.18), (0.0, 0.63, 0.38), (0.0, 0.62, 0.52)], 0.08, 0.015, 'horn', False),
                          ('blob', (0.15, 0.08, 0.28), (0.04, 0.06, 0.1), (0, 0, -15), 'fur', True)])
CAT_HEAD = head(0.34, [(0.0, 0.3, 0.06, 0.3), (0.3, 0.33, 0.06, 0.33), (0.6, 0.24, 0.0, 0.25), (0.85, 0.17, -0.04, 0.16), (1.0, 0.13, -0.06, 0.1)],
                [(0.3, 0.2, 0.0, 0.1), (0.7, 0.15, 0.0, 0.08), (0.95, 0.1, 0.02, 0.05)], (0.3, -0.17), (0.56, 0.2, 0.12, 0.05), teeth=0,
                extras=[('cone', (0.18, 0.18, 0.28), (0.2, 0.22, 0.45), 0.08, 'main', True), ('ball', (0.0, 1.0, -0.02), (0.06, 0.04, 0.04), 'dark', False)])
SMILO_HEAD = {**CAT_HEAD, 'extras': CAT_HEAD['extras'] + [('cone', (0.08, 0.72, -0.12), (0.09, 0.8, -0.62), 0.07, 'teeth', True)]}
WOLF_HEAD = head(0.38, [(0.0, 0.26, 0.06, 0.26), (0.3, 0.27, 0.06, 0.28), (0.55, 0.16, -0.02, 0.18), (0.85, 0.11, -0.05, 0.12), (1.0, 0.09, -0.06, 0.09)],
                 [(0.3, 0.17, 0.0, 0.08), (0.7, 0.1, 0.0, 0.06), (0.98, 0.07, 0.01, 0.04)], (0.3, -0.15), (0.45, 0.17, 0.12, 0.045), teeth=6, tooth=0.06,
                 extras=[('cone', (0.15, 0.2, 0.25), (0.18, 0.26, 0.55), 0.09, 'main', True), ('ball', (0.0, 1.0, -0.03), (0.06, 0.05, 0.05), 'dark', False)])
HYENA_HEAD = {**WOLF_HEAD, 'L': 0.34, 'extras': [('blob', (0.17, 0.18, 0.3), (0.05, 0.1, 0.13), (0, 0, -20), 'main', True),
                                                 ('ball', (0.0, 1.0, -0.03), (0.07, 0.05, 0.05), 'dark', False)]}
BEAR_HEAD = head(0.42, [(0.0, 0.28, 0.08, 0.3), (0.3, 0.3, 0.1, 0.32), (0.55, 0.2, 0.0, 0.2), (0.85, 0.13, -0.05, 0.13), (1.0, 0.11, -0.06, 0.1)],
                 [(0.3, 0.18, 0.0, 0.09), (0.7, 0.12, 0.0, 0.06), (0.98, 0.09, 0.01, 0.045)], (0.3, -0.16), (0.48, 0.17, 0.12, 0.04), teeth=4, tooth=0.07,
                 extras=[('ball', (0.2, 0.12, 0.3), (0.06, 0.04, 0.06), 'main', True), ('ball', (0.0, 1.0, -0.03), (0.07, 0.05, 0.05), 'dark', False)])
SLOTH_HEAD = head(0.32, [(0.0, 0.22, 0.05, 0.22), (0.3, 0.22, 0.05, 0.22), (0.7, 0.16, -0.02, 0.16), (1.0, 0.13, -0.05, 0.11)],
                  [(0.3, 0.15, 0.0, 0.08), (0.75, 0.11, 0.0, 0.06), (0.98, 0.09, 0.01, 0.04)], (0.3, -0.15), (0.4, 0.17, 0.08, 0.04), teeth=0)
GLYPTO_HEAD = head(0.42, [(0.0, 0.25, 0.05, 0.25), (0.4, 0.24, 0.05, 0.25), (0.75, 0.18, -0.04, 0.2), (1.0, 0.14, -0.1, 0.13)],
                   [(0.35, 0.16, 0.0, 0.1), (0.8, 0.12, 0.0, 0.08)], (0.35, -0.2), (0.5, 0.2, 0.07, 0.04), teeth=0,
                   extras=[('ball', (0.0, 0.35, 0.2), (0.22, 0.32, 0.12), 'scute', False)])
ANDREW_HEAD = head(0.6, [(0.0, 0.22, 0.06, 0.22), (0.3, 0.24, 0.06, 0.25), (0.6, 0.15, 0.0, 0.17), (0.9, 0.1, -0.03, 0.12), (1.0, 0.09, -0.04, 0.09)],
                   [(0.25, 0.16, 0.0, 0.09), (0.7, 0.1, 0.0, 0.07), (0.98, 0.08, 0.01, 0.045)], (0.25, -0.15), (0.4, 0.15, 0.1, 0.035), teeth=8, tooth=0.07,
                   extras=[('cone', (0.1, 0.2, 0.22), (0.12, 0.24, 0.36), 0.06, 'main', True)])
PARACER_HEAD = head(0.42, [(0.0, 0.2, 0.06, 0.22), (0.35, 0.2, 0.06, 0.22), (0.75, 0.15, -0.02, 0.15), (1.0, 0.13, -0.04, 0.1)],
                    [(0.3, 0.14, 0.0, 0.08), (0.75, 0.12, 0.0, 0.06), (0.98, 0.11, 0.01, 0.04)], (0.3, -0.16), (0.45, 0.18, 0.07, 0.035), teeth=0,
                    extras=[('cone', (0.14, 0.1, 0.22), (0.16, 0.13, 0.38), 0.07, 'main', True)])
BEAVER_HEAD = head(0.5, [(0.0, 0.3, 0.05, 0.3), (0.35, 0.3, 0.05, 0.3), (0.7, 0.22, 0.0, 0.22), (1.0, 0.15, -0.05, 0.13)],
                   [(0.35, 0.18, 0.0, 0.1), (0.8, 0.13, 0.0, 0.07)], (0.35, -0.18), (0.45, 0.22, 0.12, 0.04), teeth=0,
                   extras=[('horn', [(0.05, 0.96, -0.08), (0.05, 1.03, -0.18), (0.05, 1.04, -0.3)], 0.06, 0.04, 'tusk', True),
                           ('ball', (0.2, 0.15, 0.25), (0.05, 0.04, 0.05), 'main', True)])
HORSE_HEAD = head(0.55, [(0.0, 0.18, 0.06, 0.2), (0.3, 0.18, 0.04, 0.22), (0.7, 0.13, -0.03, 0.16), (1.0, 0.12, -0.06, 0.11)],
                  [(0.3, 0.12, 0.0, 0.08), (0.75, 0.1, 0.0, 0.06), (0.98, 0.1, 0.01, 0.045)], (0.3, -0.17), (0.3, 0.16, 0.1, 0.035), teeth=0,
                  extras=[('cone', (0.1, 0.05, 0.22), (0.12, 0.08, 0.42), 0.06, 'main', True)])
MACRAU_HEAD = head(0.4, [(0.0, 0.2, 0.06, 0.2), (0.35, 0.19, 0.05, 0.2), (0.75, 0.14, -0.03, 0.14), (1.0, 0.12, -0.05, 0.1)],
                   [(0.3, 0.13, 0.0, 0.08), (0.75, 0.1, 0.0, 0.06), (0.98, 0.09, 0.01, 0.04)], (0.3, -0.15), (0.35, 0.17, 0.1, 0.04), teeth=0,
                   extras=[('cone', (0.12, 0.08, 0.2), (0.14, 0.1, 0.34), 0.06, 'main', True)])
DEER_HEAD = head(0.42, [(0.0, 0.2, 0.06, 0.2), (0.3, 0.2, 0.05, 0.21), (0.7, 0.13, -0.03, 0.14), (1.0, 0.1, -0.06, 0.09)],
                 [(0.3, 0.13, 0.0, 0.07), (0.75, 0.09, 0.0, 0.05), (0.98, 0.08, 0.01, 0.04)], (0.3, -0.15), (0.38, 0.17, 0.1, 0.04), teeth=0,
                 extras=[('cone', (0.14, 0.12, 0.2), (0.3, 0.2, 0.32), 0.06, 'main', True), ('ball', (0.0, 1.0, -0.04), (0.05, 0.04, 0.04), 'dark', False)])
CROC_HEAD = head(1.6, [(0.0, 0.16, 0.03, 0.1), (0.2, 0.16, 0.03, 0.09), (0.5, 0.1, 0.0, 0.055), (0.85, 0.075, -0.01, 0.04), (1.0, 0.065, -0.01, 0.03)],
                 [(0.02, 0.15, 0.0, 0.06), (0.5, 0.095, 0.0, 0.04), (0.97, 0.06, 0.01, 0.028)], (0.02, -0.07), (0.18, 0.1, 0.1, 0.03), teeth=14, tooth=0.04, q=2.8,
                 extras=[('ball', (0.07, 0.18, 0.1), (0.04, 0.05, 0.03), 'main', True), ('ball', (0.03, 0.98, 0.04), (0.025, 0.03, 0.02), 'main', True)])

ELEPHANT = dict(front_base=0, hind_base=0, ext=0.97, foot='pad', stride=0.4, lift=0.1, muscle=1.4, fr=0.11, hr=0.11, front_w=0.24, hind_w=0.22, tl=1.0,
                neck_at=(-0.25, 0.12), head_pitch=-35, graze='trunk', jaw_open=24)
TRUNK_UP = {f'trunk{i}': (-a, 0, 0) for i, a in enumerate((30, 25, 22, 20, 15, 10))}
TRUNK_GRAZE = ({'trunk0': (-6, 0, 0), 'trunk4': (16, 0, 0), 'trunk5': (24, 0, 0)}, {f'trunk{i}': (-a, 0, 0) for i, a in enumerate((4, 10, 26, 34, 40, 40))})
quad('woolly_mammoth', dict(u=2.0, front=(0.44, 0.4, 0.08), hind=(0.41, 0.37, 0.08), girth=girth((0.3, 0.34), (0.37, 0.43), (0.37, 0.45), (0.28, 0.38)),
                            neck=[(0.14, 0.3, 0.28, 8)], head=MAMMOTH_HEAD, tail=(4, 0.5, 0.06, [-40, -10, 0, 0]),
                            extras=[('trunk', 6, 0.95, 0.11, 0.045, 50, (0, 0, 2, 4, 8, 14)), ('fur', 0.12, 0.82, 10, 0.24, 'fur', -0.45, 5, 0.07), ('hairtuft', 0.12)],
                            rear_pose=TRUNK_UP, graze_pose=TRUNK_GRAZE[0], graze_pose1=TRUNK_GRAZE[1], **{k: v for k, v in ELEPHANT.items() if k != 'graze'}),
     name='Woolly mammoth', pack='megafauna', family='Ice Age mammals', tags=['mammoth', 'elephant', 'tusks', 'woolly', 'ice age', 'herbivore', 'giant'],
     col={'main': (0.13, 0.075, 0.04), 'belly': (0.1, 0.06, 0.035), 'back': (0.16, 0.09, 0.045), 'fur': (0.15, 0.085, 0.045), 'tusk': (0.62, 0.56, 0.42),
          'leg': (0.1, 0.06, 0.035)},
     attack='tusk', temper='defensive', graze='trunk', stats={'health': 2200, 'damage': 45, 'speed': 2.6, 'aggression': 50, 'sight': 24},
     radius=1.1, voice='elephant', pitch=0.7, notes='A shaggy elephant with long curling tusks and a high domed head; trumpets and charges if threatened.')
quad('mastodon', dict(u=1.75, front=(0.42, 0.38, 0.08), hind=(0.42, 0.38, 0.08), girth=girth((0.32, 0.34), (0.38, 0.4), (0.37, 0.41), (0.28, 0.34)),
                      neck=[(0.14, 0.29, 0.27, 6)], head=MASTODON_HEAD, tail=(4, 0.55, 0.06, [-40, -10, 0, 0]),
                      extras=[('trunk', 6, 0.95, 0.1, 0.04, 50, (0, 0, 2, 4, 8, 14)), ('fur', 0.12, 0.82, 10, 0.12, 'fur', -0.45, 6, 0.06), ('hairtuft', 0.1)],
                      rear_pose=TRUNK_UP, graze_pose=TRUNK_GRAZE[0], graze_pose1=TRUNK_GRAZE[1], **{**{k: v for k, v in ELEPHANT.items() if k != 'graze'}, 'tl': 1.15}),
     name='Mastodon', pack='megafauna', family='Ice Age mammals', tags=['mastodon', 'elephant', 'tusks', 'ice age', 'herbivore', 'giant'],
     col={'main': (0.18, 0.08, 0.04), 'belly': (0.13, 0.06, 0.03), 'back': (0.2, 0.09, 0.045), 'fur': (0.22, 0.1, 0.045), 'tusk': (0.6, 0.53, 0.4),
          'leg': (0.12, 0.06, 0.035)},
     attack='tusk', temper='defensive', graze='trunk', stats={'health': 2000, 'damage': 42, 'speed': 2.8, 'aggression': 50, 'sight': 24},
     radius=1.05, voice='elephant', pitch=0.8, notes='A long, low elephant of the forests with straighter tusks and a reddish coat.')
quad('woolly_rhino', dict(u=1.2, front=(0.38, 0.34, 0.14), hind=(0.4, 0.36, 0.16), foot='pad', fr=0.11, hr=0.12, tl=1.25, front_w=0.24, hind_w=0.23,
                          girth=girth((0.34, 0.36), (0.4, 0.42), (0.38, 0.44), (0.28, 0.36)), neck=[(0.2, 0.26, 0.22, -10)], neck_at=(-0.22, 0.05), head_pitch=-24,
                          head=RHINO_HEAD, tail=(3, 0.4, 0.05, [-50, 0, 0]), extras=[('fur', 0.15, 0.85, 10, 0.18, 'fur', -0.5, 7, 0.05), ('hairtuft', 0.08)]),
     name='Woolly rhinoceros', pack='megafauna', family='Ice Age mammals', tags=['rhinoceros', 'horned', 'woolly', 'ice age', 'herbivore'],
     col={'main': (0.2, 0.14, 0.08), 'belly': (0.14, 0.1, 0.06), 'back': (0.24, 0.17, 0.09), 'fur': (0.22, 0.15, 0.08), 'horn': (0.12, 0.1, 0.08)},
     attack='gore', temper='defensive', graze='ground', stats={'health': 800, 'damage': 36, 'speed': 3.6, 'aggression': 55, 'sight': 18},
     radius=0.8, voice='rhino', pitch=0.85, notes='A shaggy rhino with a great flattened front horn; grazes, and charges anything that gets too close.')
CAT_BODY = dict(foot='paw', gait='bound', fr=0.08, hr=0.085, tl=0.95, front_w=0.17, hind_w=0.16, neck_at=(-0.2, 0.1), stride=0.5)
quad('smilodon', dict(u=1.0, front=(0.34, 0.31, 0.12), hind=(0.34, 0.32, 0.15), girth=girth((0.2, 0.24), (0.24, 0.29), (0.26, 0.32), (0.21, 0.26)),
                      neck=[(0.22, 0.17, 0.14, 18)], head=SMILO_HEAD, head_pitch=-10, tail=(3, 0.25, 0.06, [-30, 0, 0]), jaw_open=70,
                      extras=[('spots', 0.2, 0.8, 8, 0.03, 'stripe')], **CAT_BODY),
     name='Smilodon', pack='megafauna', family='Ice Age mammals', tags=['sabre-toothed cat', 'cat', 'predator', 'ice age'],
     col={'main': (0.42, 0.28, 0.13), 'belly': (0.6, 0.52, 0.4), 'back': (0.36, 0.23, 0.1), 'stripe': (0.25, 0.15, 0.07), 'dark': (0.05, 0.035, 0.03)},
     attack='pounce', temper='hostile', stats={'health': 200, 'damage': 32, 'speed': 5.2, 'aggression': 85, 'sight': 22},
     radius=0.45, voice='big-cat', pitch=0.85, notes='A heavy, short-tailed cat with dagger-like sabre teeth; ambushes and pounces.')
DOG_BODY = dict(foot='paw', gait='bound', fr=0.06, hr=0.07, tl=0.95, front_w=0.13, hind_w=0.12, neck_at=(-0.2, 0.1), stride=0.5)
quad('dire_wolf', dict(u=0.85, front=(0.35, 0.32, 0.13), hind=(0.35, 0.32, 0.16), girth=girth((0.15, 0.2), (0.17, 0.24), (0.19, 0.27), (0.15, 0.22)),
                       neck=[(0.24, 0.13, 0.11, 28)], head=WOLF_HEAD, head_pitch=-12, tail=(5, 0.55, 0.08, [-40, 6, 4, 2, 0]), tail_flat=1.0, jaw_open=40,
                       extras=[('mane', 0.62, 0.9, 6, 0.06, 'back')], **DOG_BODY),
     name='Dire wolf', pack='megafauna', family='Ice Age mammals', tags=['wolf', 'canine', 'predator', 'pack', 'ice age'],
     col={'main': (0.3, 0.27, 0.22), 'belly': (0.55, 0.52, 0.46), 'back': (0.16, 0.14, 0.12), 'dark': (0.04, 0.035, 0.03)},
     attack='pounce', temper='hostile', stats={'health': 70, 'damage': 14, 'speed': 6.0, 'aggression': 85, 'sight': 22},
     radius=0.35, voice='wolf', pitch=0.85, notes='A big, heavy-jawed wolf; hunts in packs and leaps at its prey.')
quad('cave_hyena', dict(u=0.82, front=(0.38, 0.35, 0.14), hind=(0.31, 0.29, 0.15), girth=girth((0.15, 0.2), (0.17, 0.24), (0.2, 0.28), (0.16, 0.23)),
                        neck=[(0.24, 0.14, 0.12, 25)], head=HYENA_HEAD, head_pitch=-15, tail=(3, 0.35, 0.05, [-50, 0, 0]), jaw_open=40,
                        extras=[('spots', 0.2, 0.85, 9, 0.035, 'stripe'), ('mane', 0.6, 0.92, 7, 0.07, 'back')], **{**DOG_BODY, 'fr': 0.065}),
     name='Cave hyena', pack='megafauna', family='Ice Age mammals', tags=['hyena', 'spotted', 'predator', 'scavenger', 'ice age'],
     col={'main': (0.28, 0.22, 0.14), 'belly': (0.4, 0.34, 0.25), 'back': (0.17, 0.13, 0.08), 'stripe': (0.07, 0.05, 0.035), 'dark': (0.04, 0.035, 0.03)},
     attack='bite', temper='hostile', stats={'health': 80, 'damage': 16, 'speed': 5.5, 'aggression': 75, 'sight': 20},
     radius=0.35, voice='hyena', pitch=0.85, notes='A big spotted hyena with a sloping back; bone-crushing jaws, hunts in clans.')
BEAR_BODY = dict(foot='claw', fr=0.11, hr=0.13, tl=0.95, front_w=0.2, hind_w=0.19, neck_at=(-0.22, 0.12), head_pitch=-16, jaw_open=40, rear=45)
quad('cave_bear', dict(u=1.2, front=(0.38, 0.34, 0.12), hind=(0.38, 0.34, 0.14), girth=girth((0.3, 0.32), (0.34, 0.38), (0.34, 0.41), (0.26, 0.33)),
                       neck=[(0.25, 0.22, 0.18, 8)], head=BEAR_HEAD, tail=(2, 0.12, 0.06, [-30, 0]), extras=[('fur', 0.2, 0.8, 8, 0.1, 'fur', -0.5, 2, 0.06)],
                       **BEAR_BODY),
     name='Cave bear', pack='megafauna', family='Ice Age mammals', tags=['bear', 'ice age', 'cave'],
     col={'main': (0.14, 0.09, 0.05), 'belly': (0.1, 0.065, 0.04), 'back': (0.17, 0.11, 0.06), 'fur': (0.12, 0.08, 0.045), 'dark': (0.03, 0.025, 0.02)},
     attack='maul', temper='defensive', graze='ground', stats={'health': 500, 'damage': 34, 'speed': 3.8, 'aggression': 65, 'sight': 20},
     radius=0.75, voice='bear', pitch=0.75, notes='A huge bear with a steep domed forehead; mostly eats plants, but rears up and mauls when cornered.')
quad('short_faced_bear', dict(u=1.55, front=(0.42, 0.38, 0.12), hind=(0.42, 0.38, 0.14), girth=girth((0.26, 0.3), (0.3, 0.35), (0.31, 0.38), (0.24, 0.3)),
                              neck=[(0.25, 0.2, 0.17, 10)], head={**BEAR_HEAD, 'L': 0.36}, tail=(2, 0.1, 0.05, [-30, 0]),
                              extras=[('fur', 0.2, 0.8, 8, 0.07, 'fur', -0.5, 3, 0.05)], **BEAR_BODY),
     name='Short-faced bear', pack='megafauna', family='Ice Age mammals', tags=['bear', 'giant', 'predator', 'ice age'],
     col={'main': (0.24, 0.15, 0.08), 'belly': (0.17, 0.11, 0.06), 'back': (0.3, 0.2, 0.1), 'fur': (0.2, 0.13, 0.07), 'dark': (0.03, 0.025, 0.02)},
     attack='maul', temper='hostile', stats={'health': 700, 'damage': 42, 'speed': 5.0, 'aggression': 85, 'sight': 26},
     radius=0.9, voice='bear', pitch=0.6, notes='A towering, long-legged bear with a short broad muzzle; on its hind legs it stands over three metres tall.')
quad('ground_sloth', dict(u=1.5, front=(0.4, 0.36, 0.1), hind=(0.42, 0.38, 0.12), fr=0.13, hr=0.16, foot='claw', front_base=20, hind_base=10, tl=1.15,
                          front_w=0.22, hind_w=0.26, girth=girth((0.4, 0.44), (0.44, 0.48), (0.36, 0.42), (0.24, 0.3)),
                          neck=[(0.25, 0.17, 0.14, 25), (0.2, 0.14, 0.12, 0)], head=SLOTH_HEAD, head_pitch=-20, tail=(5, 0.9, 0.2, [-20, -5, 0, 0, 0]),
                          extras=[('fur', 0.1, 0.85, 10, 0.18, 'fur', -0.4, 3, 0.07)], rear=55, browse=18, jaw_open=24),
     name='Giant ground sloth', pack='megafauna', family='Ice Age mammals', tags=['ground sloth', 'megatherium', 'giant', 'claws', 'ice age', 'herbivore'],
     col={'main': (0.24, 0.18, 0.1), 'belly': (0.2, 0.15, 0.09), 'back': (0.28, 0.21, 0.12), 'fur': (0.26, 0.19, 0.1), 'claw': (0.35, 0.3, 0.22)},
     attack='maul', temper='defensive', graze='high', stats={'health': 1000, 'damage': 42, 'speed': 2.0, 'aggression': 40, 'sight': 18},
     radius=1.0, voice='bear', pitch=0.55, notes='An elephant-sized sloth that walks on its knuckles; rears up on its tail to strip trees or to slash with huge claws.')
GLYPTO = dict(front=(0.3, 0.26, 0.08), hind=(0.32, 0.3, 0.1), fr=0.12, hr=0.14, foot='claw', tl=1.3, front_w=0.3, hind_w=0.3, belly=-0.82, back=0.98,
              girth=girth((0.62, 0.55), (0.78, 0.7), (0.72, 0.64), (0.4, 0.36), back_end=(0.45, 0.4)), neck=[(0.15, 0.2, 0.18, -15)], neck_at=(-0.32, -0.12),
              head=GLYPTO_HEAD, head_pitch=-6, tail=(6, 1.1, 0.2, [-10, 0, 0, 0, 0, 0]), stride=0.35, jaw_open=20)
GLYPTO_SHELL = ('scutes', 0.3, 0.88, 16, (90, 75, 60, 45, 30, 15, 0, -12), 0.08, 'scute', 0.85, 0.42)  # the studded shell
GLYPTO_COL = {'main': (0.2, 0.16, 0.1), 'belly': (0.12, 0.1, 0.075), 'back': (0.2, 0.16, 0.1), 'scute': (0.44, 0.36, 0.23), 'leg': (0.12, 0.1, 0.075)}
quad('glyptodon', dict(u=0.95, extras=[GLYPTO_SHELL, ('scutes', 0.02, 0.3, 7, (90, 45, 0), 0.04, 'scute', 0.3)],
                       **GLYPTO),
     name='Glyptodon', pack='megafauna', family='Ice Age mammals', tags=['glyptodont', 'armadillo', 'armoured', 'shell', 'ice age', 'herbivore'],
     col=GLYPTO_COL, attack='tail', temper='defensive', graze='ground', stats={'health': 700, 'damage': 28, 'speed': 1.6, 'aggression': 35, 'sight': 14},
     radius=0.9, voice='pig', pitch=0.6, notes='A giant armadillo the size of a small car, under a dome of bony armour; swings its ringed tail.')
quad('doedicurus', dict(u=1.15, extras=[GLYPTO_SHELL, ('scutes', 0.04, 0.3, 6, (90, 45, 0), 0.04, 'scute', 0.3),
                                        ('club', 0.2), ('spikes', 0.0, 0.05, 2, 0.16, 70, 10, 'horn', 10, 0.18)], **GLYPTO),
     name='Doedicurus', pack='megafauna', family='Ice Age mammals', tags=['glyptodont', 'armoured', 'shell', 'tail club', 'ice age', 'herbivore'],
     col={**GLYPTO_COL, 'main': (0.17, 0.12, 0.07), 'back': (0.17, 0.12, 0.07), 'scute': (0.4, 0.3, 0.18)},
     attack='tail', temper='defensive', graze='ground', stats={'health': 900, 'damage': 38, 'speed': 1.5, 'aggression': 40, 'sight': 14},
     radius=1.0, voice='pig', pitch=0.5, notes='The biggest glyptodont: a domed shell and a tail ending in a spiked bony mace.')
quad('andrewsarchus', dict(u=1.15, front=(0.42, 0.38, 0.14), hind=(0.42, 0.4, 0.18), foot='hoof', fr=0.07, hr=0.08, tl=1.0, front_w=0.18, hind_w=0.17,
                           girth=girth((0.22, 0.28), (0.25, 0.32), (0.27, 0.35), (0.21, 0.28)), neck=[(0.25, 0.2, 0.17, 18)], neck_at=(-0.22, 0.1),
                           head=ANDREW_HEAD, head_pitch=-12, tail=(4, 0.7, 0.07, [-30, 5, 3, 0]), jaw_open=45, extras=[('mane', 0.55, 0.9, 7, 0.08, 'back')]),
     name='Andrewsarchus', pack='megafauna', family='Prehistoric mammals', tags=['andrewsarchus', 'hoofed', 'predator', 'eocene', 'huge skull'],
     col={'main': (0.22, 0.16, 0.11), 'belly': (0.4, 0.33, 0.25), 'back': (0.12, 0.09, 0.06), 'hoof': (0.06, 0.05, 0.04)},
     attack='bite', temper='hostile', stats={'health': 450, 'damage': 40, 'speed': 4.5, 'aggression': 85, 'sight': 22},
     radius=0.8, voice='pig', pitch=0.7, notes='A hoofed hunter with a skull nearly a metre long; bone-crushing bite.')
quad('paraceratherium', dict(u=2.4, front=(0.48, 0.44, 0.15), hind=(0.47, 0.43, 0.16), fr=0.075, hr=0.085, foot='pad', tl=1.0, front_w=0.17, hind_w=0.16,
                             girth=girth((0.24, 0.3), (0.29, 0.35), (0.28, 0.36), (0.2, 0.27)), neck=[(0.3, 0.17, 0.15, 30), (0.28, 0.15, 0.13, 0)], neck_at=(-0.2, 0.12),
                             head=PARACER_HEAD, head_pitch=-20, tail=(3, 0.4, 0.05, [-50, 0, 0]), extras=[('hairtuft', 0.06)], browse=15, stride=0.42, lift=0.1),
     name='Paraceratherium', pack='megafauna', family='Prehistoric mammals', tags=['hornless rhino', 'giant', 'herbivore', 'oligocene'],
     col={'main': (0.3, 0.27, 0.23), 'belly': (0.38, 0.35, 0.3), 'back': (0.25, 0.22, 0.19)},
     attack='stomp', temper='passive', graze='high', stats={'health': 3000, 'damage': 55, 'speed': 2.2, 'aggression': 30, 'sight': 28},
     radius=1.5, voice='rhino', pitch=0.45, notes='The biggest land mammal ever: a hornless rhino five metres tall at the shoulder that browses tree tops.')
quad('giant_beaver', dict(u=0.55, front=(0.3, 0.28, 0.12), hind=(0.38, 0.36, 0.18), fr=0.1, hr=0.13, foot='paw', tl=1.4, front_w=0.2, hind_w=0.24,
                          girth=girth((0.34, 0.36), (0.4, 0.42), (0.36, 0.38), (0.25, 0.28)), neck=[(0.15, 0.26, 0.22, 10)], neck_at=(-0.25, 0.05),
                          head=BEAVER_HEAD, head_pitch=-10, tail=(4, 0.9, 0.16, [-8, 0, 0, 0]), tail_flat=0.35, jaw_open=30),
     name='Giant beaver', pack='megafauna', family='Ice Age mammals', tags=['beaver', 'rodent', 'swimmer', 'ice age', 'herbivore'],
     col={'main': (0.2, 0.12, 0.06), 'belly': (0.26, 0.17, 0.09), 'back': (0.16, 0.1, 0.05), 'tusk': (0.55, 0.28, 0.06), 'dark': (0.03, 0.025, 0.02)},
     attack='bite', temper='passive', graze='ground', swims=True, stats={'health': 90, 'damage': 12, 'speed': 3.0, 'aggression': 30, 'sight': 16},
     radius=0.45, voice='rodent', pitch=0.6, notes='A beaver as big as a bear, with huge orange front teeth; swims, grazes, bites if cornered.')
HOOVED = dict(foot='hoof', fr=0.055, hr=0.065, tl=0.95, front_w=0.13, hind_w=0.12, neck_at=(-0.2, 0.12))
quad('hipparion', dict(u=0.85, front=(0.46, 0.42, 0.22), hind=(0.46, 0.44, 0.28), girth=girth((0.17, 0.24), (0.2, 0.27), (0.2, 0.28), (0.15, 0.22)),
                       neck=[(0.32, 0.13, 0.11, 42), (0.28, 0.11, 0.1, 4)], head=HORSE_HEAD, head_pitch=-48, tail=(4, 0.55, 0.07, [-55, 8, 6, 4]),
                       extras=[('mane', 0.66, 0.95, 9, 0.08, 'back')], rear=40, **HOOVED),
     name='Prehistoric horse', pack='megafauna', family='Prehistoric mammals', tags=['horse', 'hipparion', 'three-toed', 'herbivore', 'herd'],
     col={'main': (0.3, 0.2, 0.11), 'belly': (0.5, 0.42, 0.3), 'back': (0.08, 0.06, 0.04), 'stripe': (0.18, 0.12, 0.07)},
     attack='kick', temper='skittish', graze='ground', stats={'health': 80, 'damage': 10, 'speed': 6.5, 'aggression': 20, 'sight': 22},
     radius=0.4, voice='horse', pitch=1.1, notes='A small three-toed horse with a dark mane; grazes in herds and bolts at danger.')
quad('macrauchenia', dict(u=1.3, front=(0.48, 0.44, 0.2), hind=(0.48, 0.44, 0.26), girth=girth((0.2, 0.27), (0.24, 0.31), (0.23, 0.31), (0.17, 0.24)),
                          neck=[(0.34, 0.14, 0.12, 50), (0.32, 0.12, 0.11, 0), (0.3, 0.11, 0.1, -8)], head=MACRAU_HEAD, head_pitch=-60, tail=(3, 0.3, 0.05, [-60, 0, 0]),
                          extras=[('trunk', 4, 0.3, 0.055, 0.03, 30, (0, 4, 8, 10))], rear=36, **{**HOOVED, 'fr': 0.065, 'hr': 0.075, 'tl': 1.0}),
     name='Macrauchenia', pack='megafauna', family='Prehistoric mammals', tags=['litoptern', 'trunk', 'herbivore', 'ice age'],
     col={'main': (0.36, 0.26, 0.16), 'belly': (0.55, 0.46, 0.34), 'back': (0.28, 0.2, 0.12)},
     attack='kick', temper='passive', graze='ground', stats={'health': 250, 'damage': 16, 'speed': 4.5, 'aggression': 25, 'sight': 22},
     radius=0.6, voice='horse', pitch=0.8, notes='A camel-like grazer with a long neck and a short trunk; dodges and kicks.')
quad('megaloceros', dict(u=1.4, front=(0.46, 0.44, 0.2), hind=(0.46, 0.44, 0.26), girth=girth((0.17, 0.24), (0.21, 0.28), (0.21, 0.3), (0.16, 0.24)),
                         neck=[(0.3, 0.15, 0.12, 40), (0.26, 0.12, 0.1, 0)], head=DEER_HEAD, head_pitch=-40, tail=(3, 0.15, 0.04, [-60, 0, 0]),
                         extras=[('antlers', 1.25)], head_up=1.0, **{**HOOVED, 'fr': 0.06, 'hr': 0.07}),
     name='Giant deer', pack='megafauna', family='Ice Age mammals', tags=['deer', 'irish elk', 'antlers', 'ice age', 'herbivore'],
     col={'main': (0.32, 0.2, 0.1), 'belly': (0.5, 0.42, 0.3), 'back': (0.24, 0.14, 0.07), 'antler': (0.42, 0.35, 0.25), 'dark': (0.04, 0.03, 0.025)},
     attack='gore', temper='defensive', graze='high', stats={'health': 350, 'damage': 30, 'speed': 5.0, 'aggression': 45, 'sight': 26},
     radius=0.6, voice='elk', pitch=0.8, notes='The "Irish elk": a deer as tall as a moose, with antlers three and a half metres across.')
quad('deinosuchus', dict(u=0.85, front=(0.38, 0.34, 0.16), hind=(0.42, 0.4, 0.2), fr=0.11, hr=0.13, foot='croc', sprawl=0.5, front_w=0.3, hind_w=0.3, tl=3.0,
                         girth=girth((0.5, 0.3), (0.6, 0.36), (0.55, 0.33), (0.4, 0.27)), neck=[(0.45, 0.4, 0.34, 0)], neck_at=(-0.3, 0.0), head=CROC_HEAD,
                         head_pitch=0, tail=(8, 4.6, 0.38, [0, 0, 0, 0, 0, 0, 0, 0]), tail_flat=1.5, belly=-0.5, jaw_open=40, stride=0.5, lift=0.12, tail_swing=10,
                         extras=[('scutes', 0.08, 0.86, 26, (90, 62), 0.05, 'scute', 0.35)]),
     name='Deinosuchus', pack='megafauna', family='Prehistoric reptiles', tags=['crocodilian', 'alligator', 'swimmer', 'predator', 'cretaceous', 'giant'],
     col={'main': (0.1, 0.11, 0.08), 'belly': (0.4, 0.38, 0.3), 'back': (0.07, 0.08, 0.06), 'scute': (0.08, 0.09, 0.065)},
     attack='bite', temper='hostile', swims=True, stats={'health': 1100, 'damage': 45, 'speed': 3.2, 'aggression': 80, 'sight': 22},
     radius=0.9, voice='crocodile', pitch=0.55, notes='A giant alligator, ten metres long, that ambushed dinosaurs at the water\'s edge.')


# ===================================================================== Blender side

if IN_BLENDER:
    os.environ['SFM_ART_LIB'] = '1'
    sys.path.insert(0, str(HERE))
    import random

    import numpy as np
    from mathutils import Euler, Matrix, Vector

    import importlib.util

    # models.py holds the shape helpers (it renders nothing on import). Other tools add to it all
    # the time; if a half-finished addition near its end stops it loading, the helpers defined
    # before that point still work, so carry on with them.
    _spec = importlib.util.spec_from_file_location('models', HERE / 'models.py')
    M = importlib.util.module_from_spec(_spec)
    sys.modules['models'] = M
    try:
        _spec.loader.exec_module(M)
    except Exception as _e:  # noqa: BLE001
        print(f'DINO note: models.py stopped loading early ({_e!r}); using the helpers it had defined')

    _only = M.ONLY
    M.ONLY = ['-']  # enemies.py renders its own enemies when imported, unless told to render none
    import enemies as E  # the rig, IK and pose helpers
    M.ONLY = _only

    OUT = M.OUT
    ONLY = M.ONLY
    PX = int(os.environ.get('SFM_ENEMY_PX', 256))
    ONLY_FRAMES = [f for f in os.environ.get('SFM_DINO_FRAMES', '').split(',') if f]
    mat, box, cyl, ball, prism, empty = M.mat, M.box, M.cyl, M.ball, M.prism, M.empty
    add, blob = E.add, E.blob

R = math.radians


def lerp(a, b, t):
    return a + (b - a) * t


# --------------------------------------------------------------------- rig


def _rig_class():
    class DRig(E.Rig):
        """The enemies' rig, with legs that take their own pole and ankle angle, and hooks run
        after each pose (pterosaur wing membranes are rebuilt from the posed bones)."""

        def __init__(self):
            super().__init__()
            self.legcfg = {}
            self.hooks = []
            self.dynamic = []

        def apply(self, pose):
            super().apply(pose)
            for hook in self.hooks:
                hook(self, pose)
            bpy.context.view_layer.update()

        def leg(self, name, paw, curl=0.0, fold=0.0):
            cfg = self.legcfg[name]
            wr, pw = self.joints['wrist' + name], self.joints['paw' + name]
            a = R(cfg['base'] + fold)
            hock = Vector(paw) + Vector((cfg.get('out', 0) * math.sin(a), math.sin(a), math.cos(a))) * self.lengths['wrist' + name]
            self.solve('leg' + name, 'knee' + name, ('ground', tuple(hock)), cfg['pole'])
            T = self.where(('ground', paw))
            E.point(wr, (T - wr.matrix_world.translation).normalized())
            bpy.context.view_layer.update()
            loc, _, sc = pw.matrix_world.decompose()
            q = self.turn.matrix_world.to_quaternion() @ Euler((R(curl), 0, R(cfg.get('yaw', 0))), 'XYZ').to_quaternion()
            pw.matrix_world = Matrix.Translation(loc) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((*sc, 1))
            bpy.context.view_layer.update()
            miss = (pw.matrix_world.translation - T).length
            if miss > 0.02 * self.unit:
                print(f'WARNING leg {name} misses its spot by {miss:.3f} in {getattr(self, "label", "?")}')

    return DRig


# --------------------------------------------------------------------- shapes


def loft(parent, rings, m, name, seg=12, q=2.0):
    """A tube along the parent's Y axis through cross-sections [(y, half width, centre z, half height)],
    rounded (q 2) or boxier (q 3-4), closed at both ends."""
    verts, faces = [], []
    for (y, hw, zc, hh) in rings:
        for k in range(seg):
            a = math.tau * k / seg
            c, s = math.cos(a), math.sin(a)
            verts.append((hw * math.copysign(abs(c) ** (2 / q), c), y, zc + hh * math.copysign(abs(s) ** (2 / q), s)))
    n = len(rings)
    for i in range(n - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    faces.append(tuple(range(seg)))
    faces.append(tuple(range((n - 1) * seg, n * seg)))
    return M.solid(name, verts, faces, m, parent)


def rod(parent, a, b, r, m, r2=None, seg=8, name='rod'):
    return M.rod(parent, a, b, r, m=m, r2=r2, seg=seg, name=name)


def curve(parent, pts, r0, r1, m, name='curve', seg=8, knots=True):
    """Rods through a list of points, tapering from r0 to r1 (horns, tusks, claws, crests)."""
    n = len(pts) - 1
    for i in range(n):
        ra = lerp(r0, r1, i / n)
        rb = lerp(r0, r1, (i + 1) / n)
        rod(parent, pts[i], pts[i + 1], ra, m, r2=rb, seg=seg, name=f'{name}{i}')
        if knots and 0 < i:
            ball(parent, ra, pts[i], m=m, name=f'{name}_k{i}')


def plate(parent, profile, thick, m, loc=(0, 0, 0), rot=(0, 0, 0), name='plate'):
    """A flat plate: a side profile [(y, z)] extruded across X (sails, crests, fins, plates)."""
    pts = list(profile)
    area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
    if area < 0:
        pts.reverse()
    return prism(parent, pts, thick, loc, rot, m, bev=0.0, name=name)


def chain(rig, prefix, parent, loc, segs, dirn, m, flat=1.0, rot0=(0, 0, 0), q=2.0, seg=12):
    """Joints prefix0.. along the parent's -Y (dirn -1: necks, trunks) or +Y (dirn 1: tails), each
    segment (length, radius at start, radius at end, bend up in degrees) a tapered tube."""
    joints = []
    p, at = parent, loc
    for i, (L, r0, r1, up) in enumerate(segs):
        rot = (up * dirn + (rot0[0] if i == 0 else 0), rot0[1] if i == 0 else 0, rot0[2] if i == 0 else 0)
        jn = rig.joint(f'{prefix}{i}', p, at, rot)
        loft(jn, [(0, r0, 0, r0 * flat), (dirn * L, r1, 0, r1 * flat)], m, f'{prefix}{i}_flesh', seg=seg, q=q)
        ball(jn, r0, (0, 0, 0), scale=(1, 1, flat), m=m, name=f'{prefix}{i}_knot')
        joints.append(jn)
        p, at = jn, (0, dirn * L, 0)
    return joints, at


def ring_at(rings, t):
    """Interpolate (hw, zc, hh) of a ring list [(t, hw, zc, hh)] at t."""
    rs = sorted(rings)
    if t <= rs[0][0]:
        return rs[0][1:]
    for a, b in zip(rs, rs[1:]):
        if a[0] <= t <= b[0]:
            u = (t - a[0]) / max(b[0] - a[0], 1e-9)
            return tuple(lerp(x, y, u) for x, y in zip(a[1:], b[1:]))
    return rs[-1][1:]


def on_ell(c, r, d):
    return tuple(E.on_ellipsoid(c, r, d))


def stripes(parent, c, r, m, n, seed, rows=(0.15, 0.75), along=(-0.8, 0.8), size=0.16, tilt=0.0, name='stripe'):
    """Dark bands across the back of an ellipsoid body part (both sides)."""
    rnd = random.Random(seed)
    for k in range(n):
        f = lerp(along[0], along[1], (k + 0.5) / n) + rnd.uniform(-0.05, 0.05)
        for sx in (-1, 1):
            d = (sx * 0.55, f, rnd.uniform(*rows))
            p = on_ell(c, r, d)
            blob(parent, 1, p, scale=(r[0] * 0.05, r[1] * size * 0.35, r[2] * 0.42), rot=(tilt, sx * -35, 0), m=m, name=f'{name}{k}{sx}')
        top = on_ell(c, r, (0, f, 1))
        blob(parent, 1, top, scale=(r[0] * 0.55, r[1] * size * 0.32, r[2] * 0.06), m=m, name=f'{name}t{k}')


def fringe(parent, pts, dirv, length, r, m, name='fringe', jitter=0.25, seed=1):
    """Small cones (feathers, quills, hair tufts) at points, pointing along dirv."""
    rnd = random.Random(seed)
    d = Vector(dirv).normalized()
    for k, p in enumerate(pts):
        L = length * rnd.uniform(1 - jitter, 1 + jitter)
        e = Vector(p) + (d + Vector((rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.2)))).normalized() * L
        rod(parent, p, tuple(e), r, m, r2=r * 0.15, seg=4, name=f'{name}{k}')


# --------------------------------------------------------------------- skin
# The body, neck and tail are one smooth tube through rings set on the spine's joints, rebuilt
# after every pose, so a tail can sweep and a neck bend without showing seams. Its faces are
# painted: a lighter underside, a darker back, and stripes across the back where asked.


def _catmull(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)


class Skin:
    """
    nodes: [(joint name, (x, y, z) in the joint's space, half width, half height)] from one end of
    the body to the other; each ring lies in its joint's X-Z plane. mats: main, belly, back, stripe.
    stripes: (from, to, count) as fractions of the rings, or None. belly: how far up the sides the
    underside colour reaches (sine of the angle, -1 bottom .. 1 top).
    """

    def __init__(self, rig, name, nodes, mats, seg=16, q=2.2, sub=3, stripes=None, belly=-0.35, back=0.8, caps=(True, True)):
        self.rig, self.name, self.nodes, self.mats = rig, name, nodes, mats
        self.seg, self.q, self.sub, self.stripes, self.belly, self.back, self.caps = seg, q, sub, stripes, belly, back, caps
        self.ob = bpy.data.objects.new(name, bpy.data.meshes.new(name))
        M.COLL.objects.link(self.ob)
        self.ob.parent = rig.turn
        rig.dynamic.append(name)
        rig.hooks.append(self.build)

    def build(self, rig, pose=None):
        bpy.context.view_layer.update()
        inv = rig.turn.matrix_world.inverted()
        mats = []
        for jn, off, hw, hh in self.nodes:
            m = inv @ rig.joints[jn].matrix_world
            loc, rot, _ = m.decompose()
            loc = m @ Vector(off)
            mats.append((loc, rot, hw, hh))
        # Rings between the nodes too, on a smooth curve.
        rings = []
        n = len(mats)
        for i in range(n - 1):
            p0 = mats[max(i - 1, 0)][0]
            p1, p2 = mats[i][0], mats[i + 1][0]
            p3 = mats[min(i + 2, n - 1)][0]
            for k in range(self.sub):
                t = k / self.sub
                pos = _catmull(p0, p1, p2, p3, t)
                q = mats[i][1].slerp(mats[i + 1][1], t)
                rings.append((pos, q, lerp(mats[i][2], mats[i + 1][2], t), lerp(mats[i][3], mats[i + 1][3], t)))
        rings.append((mats[-1][0], mats[-1][1], mats[-1][2], mats[-1][3]))
        seg, q2 = self.seg, 2 / self.q
        verts, faces, mi = [], [], []
        ang = []
        for k in range(seg):
            a = math.tau * (k + 0.5) / seg
            ang.append(a)
        for pos, rot, hw, hh in rings:
            rm = rot.to_matrix()
            for a in ang:
                c, s = math.cos(a), math.sin(a)
                v = Vector((hw * math.copysign(abs(c) ** q2, c), 0, hh * math.copysign(abs(s) ** q2, s)))
                verts.append(tuple(pos + rm @ v))
        nr = len(rings)
        st = set()
        if self.stripes:
            a0, a1, cnt = self.stripes
            r0, r1 = int(a0 * (nr - 1)), int(a1 * (nr - 1))
            span = max(r1 - r0, 1)
            for c in range(cnt):
                st.add(r0 + int((c + 0.5) * span / cnt))
        for i in range(nr - 1):
            for k in range(seg):
                a, b = i * seg + k, i * seg + (k + 1) % seg
                faces.append((a, b, b + seg, a + seg))
                s_ = math.sin(math.tau * (k + 1) / seg)
                if s_ < self.belly:
                    mi.append(1)
                elif i in st and s_ > -0.1:
                    mi.append(3)
                elif s_ > self.back:
                    mi.append(2)
                else:
                    mi.append(0)
        if self.caps[0]:
            faces.append(tuple(range(seg)))
            mi.append(0)
        if self.caps[1]:
            faces.append(tuple(range((nr - 1) * seg, nr * seg)))
            mi.append(0)
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(verts, [], faces)
        bm = M.bmesh.new()
        bm.from_mesh(me)
        M.bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        for m in self.mats:
            me.materials.append(m)
        me.polygons.foreach_set('material_index', mi)
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        old = self.ob.data
        self.ob.data = me
        bpy.data.meshes.remove(old)


# --------------------------------------------------------------------- materials


def materials(cid, col):
    """The creature's materials from its colours, plus the shared eye, mouth, teeth and claws."""
    C = {}
    rough = {'feather': 0.85, 'feather2': 0.85, 'fur': 0.9, 'fur2': 0.9, 'horn': 0.45, 'beak': 0.4, 'plate': 0.55}
    for k, v in col.items():
        C[k] = mat(f'{cid}_{k}', v, 0.0, rough.get(k, 0.7), spec=0.22)
    C.setdefault('belly', C['main'])
    C.setdefault('dark', mat(f'{cid}_dark', (0.03, 0.025, 0.02), 0.0, 0.6))
    C.setdefault('stripe', C['dark'])
    C.setdefault('feather', C['main'])
    C.setdefault('feather2', C['belly'])
    C.setdefault('skin', C['main'])
    C['eye'] = mat(f'{cid}_eye', col.get('eye', (0.75, 0.45, 0.05)), 0.0, 0.2, emit=col.get('eye', (0.75, 0.45, 0.05)), strength=0.6)
    C['pupil'] = mat('dino_pupil', (0.01, 0.01, 0.01), 0.0, 0.2)
    C['mouth'] = mat(f'{cid}_mouth', col.get('mouth', (0.32, 0.06, 0.05)), 0.0, 0.5)
    C['teeth'] = mat('dino_teeth', (0.72, 0.68, 0.56), 0.0, 0.4)
    C['claw'] = mat(f'{cid}_claw', col.get('claw', (0.06, 0.05, 0.045)), 0.0, 0.45)
    for k in ('crest', 'dome', 'sail', 'scute', 'plate', 'frill', 'fur', 'fur2', 'fin', 'wing'):
        C.setdefault(k, C.get('back', C['main']))
    C.setdefault('wingbone', C['main'])
    C.setdefault('tusk', mat(f'{cid}_tusk2', (0.62, 0.56, 0.42), 0.0, 0.35))
    C.setdefault('antler', mat(f'{cid}_antler2', (0.42, 0.35, 0.25), 0.0, 0.55))
    C.setdefault('horn', mat(f'{cid}_horn2', (0.5, 0.44, 0.33), 0.0, 0.45))
    C.setdefault('hoof', mat(f'{cid}_hoof2', (0.05, 0.045, 0.04), 0.0, 0.5))
    C.setdefault('beak', mat(f'{cid}_beak2', (0.08, 0.07, 0.06), 0.0, 0.4))
    return C


# --------------------------------------------------------------------- heads


def skull(rig, head, H, C, scale, name='skull'):
    """
    A head built in the head joint's space, snout along -Y. Rings are (t, half width, centre z,
    half height) with t from 0 (the back of the skull) to 1 (the tip), all relative to the skull's
    length. The lower jaw hangs from its own joint ('jaw'). Teeth line both jaws; a beak (from
    t = H['beak']) covers the tip instead. Extras: ('ball', at, radii, colour, mirror),
    ('blob', at, radii, rot, colour, mirror), ('horn', [points], r0, r1, colour, mirror),
    ('plate', [(y, z)], thickness, x, colour, mirror), ('cone', at, to, r, colour, mirror).
    """
    L = H['L'] * scale
    q = H.get('q', 2.4)
    y = lambda t: (0.08 - t) * L  # noqa: E731
    main = C[H.get('mat', 'main')]
    up = [(y(t), hw * L, zc * L, hh * L) for t, hw, zc, hh in H['up']]
    loft(head, up, main, f'{name}_upper', seg=14, q=q)
    jt, jz = H['jaw_at']
    jaw = rig.joint('jaw', head, (0, y(jt), jz * L))
    jr = [(y(t) - y(jt), hw * L, zc * L, hh * L) for t, hw, zc, hh in H['jaw']]
    loft(jaw, jr, C[H.get('jaw_mat', H.get('mat', 'main'))], f'{name}_jaw', seg=12, q=q)
    if H.get('beak') is not None:
        tb = H['beak']
        bu = [(y(t), hw * L * 1.06, zc * L, hh * L * 1.06) for t, hw, zc, hh in H['up'] if t >= tb]
        hw, zc, hh = ring_at(H['up'], tb)
        bu = [(y(tb), hw * L * 1.06, zc * L, hh * L * 1.06)] + bu
        if H.get('hook'):
            hw1, zc1, hh1 = ring_at(H['up'], 1.0)
            bu.append((y(1.0) - H['hook'] * L * 0.6, hw1 * L * 0.6, (zc1 - hh1) * L - H['hook'] * L * 0.4, hh1 * L * 0.6))
        loft(head, bu, C['beak'], f'{name}_beak', seg=12, q=q)
        bj = [(y(t) - y(jt), hw * L * 1.06, zc * L, hh * L * 1.06) for t, hw, zc, hh in H['jaw'] if t >= tb]
        hw, zc, hh = ring_at(H['jaw'], tb)
        bj = [(y(tb) - y(jt), hw * L * 1.06, zc * L, hh * L * 1.06)] + bj
        if len(bj) > 1:
            loft(jaw, bj, C['beak'], f'{name}_beakjaw', seg=12, q=q)
    # The inside of the mouth, seen when the jaw opens.
    t0, t1 = 0.12, (H.get('beak') or 0.92)
    hw, zc, hh = ring_at(H['up'], (t0 + t1) / 2)
    box(head, (hw * L * 1.3, (t1 - t0) * L, 0.01 * L), (0, (y(t0) + y(t1)) / 2, (zc - hh * 0.8) * L), m=C['mouth'], bev=0, name=f'{name}_palate')
    hw, zc, hh = ring_at(H['jaw'], (t0 + t1) / 2)
    box(jaw, (hw * L * 1.4, (t1 - t0) * L * 0.9, 0.012 * L), (0, (y(t0) + y(t1)) / 2 - y(jt), (zc + hh * 0.75) * L), m=C['mouth'], bev=0, name=f'{name}_tongue')
    n = H.get('teeth', 0)
    tl = H.get('tooth', 0.05) * L
    for k in range(n):
        t = lerp(0.3, t1 - 0.03, k / max(n - 1, 1))
        hw, zc, hh = ring_at(H['up'], t)
        hj, zj, hhj = ring_at(H['jaw'], t)
        for sx in (-1, 1):
            p = (sx * hw * L * 0.78, y(t), (zc - hh * 0.9) * L)
            rod(head, p, (p[0], p[1], p[2] - tl), tl * 0.3, C['teeth'], r2=tl * 0.04, seg=4, name=f'{name}_tooth{k}{sx}')
            if k % 2 == 0 and t < t1 - 0.06:
                pj = (sx * hj * L * 0.74, y(t) - y(jt), (zj + hhj * 0.9) * L)
                rod(jaw, pj, (pj[0], pj[1], pj[2] + tl * 0.8), tl * 0.28, C['teeth'], r2=tl * 0.04, seg=4, name=f'{name}_ltooth{k}{sx}')
    if H.get('eye'):
        t, ex, ez, er = H['eye']
        for sx in (-1, 1):
            ball(head, er * L, (sx * ex * L, y(t), ez * L), m=C['eye'], name=f'{name}_eye{sx}')
            ball(head, er * L * 0.6, (sx * (ex + er * 0.55) * L, y(t) - er * 0.25 * L, ez * L), m=C['pupil'], name=f'{name}_pupil{sx}')
    for k, ex in enumerate(H.get('extras', ())):
        kind = ex[0]
        sides = (-1, 1) if ex[-1] is True else (1,)
        for sx in sides:
            fx = (lambda p, sx=sx: (p[0] * sx * L, (0.08 - p[1]) * L, p[2] * L))  # extras are placed at (x, t, z)
            if kind == 'ball':
                ball(head, 1, fx(ex[1]), scale=tuple(v * L for v in ex[2]), m=C[ex[3]], name=f'{name}_x{k}{sx}')
            elif kind == 'blob':
                blob(head, 1, fx(ex[1]), scale=tuple(v * L for v in ex[2]), rot=(ex[3][0], ex[3][1] * sx, ex[3][2] * sx), m=C[ex[4]], name=f'{name}_x{k}{sx}')
            elif kind == 'horn':
                curve(head, [fx(p) for p in ex[1]], ex[2] * L, ex[3] * L, C[ex[4]], name=f'{name}_h{k}{sx}')
            elif kind == 'cone':
                rod(head, fx(ex[1]), fx(ex[2]), ex[3] * L, C[ex[4]], r2=ex[3] * L * 0.1, seg=8, name=f'{name}_c{k}{sx}')
            elif kind == 'plate':
                prof = [((0.08 - t) * L, z * L) for t, z in ex[1]]
                plate(head, prof, ex[2] * L, C[ex[4]], loc=(sx * ex[3] * L, 0, 0), name=f'{name}_p{k}{sx}')
            elif kind == 'frill':
                # A bony frill: a flat plate behind the skull, leaning back, with knobs or spikes on its rim.
                _, at, rad, tilt, col, nsp, splen, arc = ex[:8]
                if sx == -1:
                    continue
                c = Vector((at[0] * L, (0.08 - at[1]) * L, at[2] * L))
                blob(head, 1, tuple(c), scale=(rad[0] * L, rad[1] * L, rad[2] * L), rot=(tilt, 0, 0), m=C[col], name=f'{name}_frill{k}')
                rm = Euler((R(tilt), 0, 0)).to_matrix()
                for i in range(nsp):
                    a = R(lerp(arc[0], arc[1], i / max(nsp - 1, 1)))
                    e = Vector((math.cos(a) * rad[0] * L * 0.97, 0, math.sin(a) * rad[2] * L * 0.97))
                    d = Vector((math.cos(a) * rad[0], 0, math.sin(a) * rad[2])).normalized()
                    p0, p1 = c + rm @ e, c + rm @ (e + d * splen * L)
                    rod(head, tuple(p0), tuple(p1), splen * L * (0.22 if splen > 0.1 else 0.45), C[ex[8] if len(ex) > 8 else 'horn'], r2=splen * L * 0.03, seg=6, name=f'{name}_fs{k}{i}')
            elif kind == 'jawball':
                ball(jaw, 1, (ex[1][0] * sx * L, (0.08 - ex[1][1]) * L - y(jt), ex[1][2] * L), scale=tuple(v * L for v in ex[2]), m=C[ex[3]], name=f'{name}_j{k}{sx}')
    return jaw


# --------------------------------------------------------------------- theropods


def bones(rig, prefix, parent, loc, segs, dirn, rot0=(0, 0, 0)):
    """Joints prefix0.. along the parent's -Y (dirn -1: necks) or +Y (dirn 1: tails), each segment
    (length, bend up in degrees). Returns the joints and where the last segment ends."""
    joints = []
    p, at = parent, loc
    for i, (L, up) in enumerate(segs):
        rot = (up * dirn + (rot0[0] if i == 0 else 0), rot0[1] if i == 0 else 0, rot0[2] if i == 0 else 0)
        jn = rig.joint(f'{prefix}{i}', p, at, rot)
        joints.append(jn)
        p, at = jn, (0, dirn * L, 0)
    return joints, at


def taper(n, r0, r1, power=1.1):
    return [r1 + (r0 - r1) * (1 - i / n) ** power for i in range(n + 1)]


THERO_GIRTH = [  # (joint, y, z, half width, half height) relative to the hip height, tail end to chest
    ('body', 0.24, 0.0, 0.14, 0.19), ('body', 0.0, -0.04, 0.19, 0.25), ('body', -0.38, -0.1, 0.23, 0.31),
    ('chest', 0.06, -0.06, 0.2, 0.28), ('chest', -0.1, 0.0, 0.16, 0.21)]


def build_theropod(rig, S, C):
    """A biped: hips ('body'), chest, neck chain, head and jaw, tail chain, two IK legs, small arms,
    all wrapped in one skin from the tail tip to the head."""
    P = S['shape']
    h = P['hip']
    bw, bd, bl = P.get('bw', 1.0), P.get('bd', 1.0), P.get('bl', 1.0)
    pitch = P.get('pitch', 0)
    j = rig.joint
    rig.unit = h
    feathered = P.get('feathers')
    body = j('body', rig.root, (0, 0, h), (-pitch, 0, 0))
    chest = j('chest', body, (0, -0.78 * h * bl, 0.02 * h))
    main = C['feather'] if feathered else C['main']
    # Neck and head.
    nsegs = [(L * h, up) for L, r0, r1, up in P['neck']]
    necks, at = bones(rig, 'neck', chest, (0, -0.14 * h, 0.08 * h), nsegs, -1)
    total = pitch + sum(sg[1] for sg in nsegs)
    head = j('head', necks[-1], at, (-(P.get('head_pitch', 0) - total), 0, 0))
    skull(rig, head, P['head'], C, h)
    # Tail.
    n, Lt, r0, ups = P['tail']
    tsegs = [(Lt * h / n, ups[i]) for i in range(n)]
    tails, tip = bones(rig, 'tail', body, (0, 0.4 * h, 0.08 * h), tsegs, 1)
    tr_ = taper(n, r0 * h, 0.012 * h, P.get('tail_taper', 1.15))
    tf = P.get('tail_flat', 1.3)
    nodes = [(f'tail{n - 1}', tip, tr_[n] * 0.6, tr_[n] * 0.6 * tf)]
    for i in range(n - 1, -1, -1):
        nodes.append((f'tail{i}', (0, 0, 0), tr_[i], tr_[i] * tf))
    for jn, y, z, hw, hh in P.get('girth', THERO_GIRTH):
        nodes.append((jn, (0, y * h * (bl if jn == 'body' else 1), z * h * bd), hw * h * bw, hh * h * bd))
    nr = [(r0, r1) for L, r0, r1, up in P['neck']]
    for i, nk in enumerate(necks):
        nodes.append((f'neck{i}', (0, 0, 0), nr[i][0] * h, nr[i][0] * h * 1.15))
    nodes.append(('head', (0, 0.04 * P['head']['L'] * h, 0), nr[-1][1] * h, nr[-1][1] * h * 1.15))
    rig.skin_nodes = nodes
    Skin(rig, 'skin', nodes, [main, C['belly'], C['back'] if 'back' in S['col'] else main, C['stripe']],
         stripes=P.get('stripes'), belly=P.get('belly', -0.3))
    # Legs.
    L1, L2, L3 = (v * h for v in P['legs'])
    lr = P.get('leg_r', 0.1) * h
    toe = P.get('toe', 0.2) * h
    tr = P.get('toe_r', 0.035) * h
    paw_z = tr * 0.9
    leg_m = C['skin'] if feathered else C['main']
    for side, sx in (('R', -1), ('L', 1)):
        nm = 'H' + side
        top = j('leg' + nm, body, (sx * 0.17 * h * bw, 0.06 * h, -0.02 * h))
        ball(body, lr * 1.3, (sx * 0.14 * h * bw, 0.04 * h, 0.0), scale=(0.95, 1.4, 1.3), m=main, name='haunch' + nm)
        ball(top, 1, (0, 0, -L1 * 0.42), scale=(lr * 1.12, lr * 1.25, L1 * 0.6), m=main, name='thigh' + nm)
        kn = j('knee' + nm, top, (0, 0, -L1))
        ball(kn, lr * 0.72, (0, 0, 0), m=main, name='kneecap' + nm)
        ball(kn, 1, (0, 0.1 * lr, -L2 * 0.28), scale=(lr * 0.72, lr * 0.8, L2 * 0.36), m=main, name='calf' + nm)
        E.limb(kn, L2, lr * 0.7, lr * 0.45, leg_m, 'shin' + nm)
        wr = j('wrist' + nm, kn, (0, 0, -L2))
        ball(wr, lr * 0.46, (0, 0, 0), m=leg_m, name='ankle' + nm)
        E.limb(wr, L3, lr * 0.44, lr * 0.38, leg_m, 'meta' + nm)
        pw = j('paw' + nm, wr, (0, 0, -L3))
        ball(pw, tr * 1.25, (0, 0, 0), m=leg_m, name='ball' + nm)
        toes = [(0.0, 1.0, 0.0)] + [(s_ * 1.0, 0.78, s_ * 15) for s_ in (-1, 1)]
        if P.get('sickle'):
            toes = [(0.0, 1.0, -sx * 4), (sx * 1.0, 0.85, sx * 12)]
        for k, (off, f, yaw) in enumerate(toes):
            x0 = off * tr * 1.1
            a = R(yaw)
            tip = (x0 + math.sin(a) * toe * f, -math.cos(a) * toe * f, -paw_z * 0.55)
            rod(pw, (x0, 0.02 * h, 0), tip, tr, leg_m, r2=tr * 0.62, seg=8, name=f'toe{nm}{k}')
            rod(pw, tip, (tip[0] + math.sin(a) * tr * 2.4, tip[1] - math.cos(a) * tr * 2.4, -paw_z), tr * 0.6, C['claw'], r2=tr * 0.1, seg=6, name=f'claw{nm}{k}')
        # The small back toe, or the raised sickle claw of a raptor.
        xi = -sx * tr * 1.2
        if P.get('sickle'):
            k0 = (xi, -0.01 * h, tr * 0.4)
            k1 = (xi, -toe * 0.35, tr * 1.6)
            rod(pw, k0, k1, tr * 0.8, leg_m, r2=tr * 0.6, seg=6, name='sickle_toe' + nm)
            curve(pw, [k1, (xi, k1[1] - toe * 0.25, k1[2] + toe * 0.28), (xi, k1[1] - toe * 0.6, k1[2] + toe * 0.14)], tr * 0.8, tr * 0.08, C['claw'], name='sickle' + nm)
        else:
            rod(pw, (xi, 0.0, tr * 0.6), (xi, toe * 0.25, tr * 0.3), tr * 0.6, leg_m, r2=tr * 0.3, seg=6, name='hallux' + nm)
        rig.lengths['leg' + nm], rig.lengths['knee' + nm], rig.lengths['wrist' + nm] = L1, L2, L3
        rig.legcfg[nm] = {'base': P.get('ankle', 25), 'pole': (sx * 0.1, -0.5, 0)}
    # Arms.
    kind, la1, la2, ar, nf = P['arms']
    la1, la2, ar = la1 * h, la2 * h, ar * h
    arm_m = main
    for side, sx in (('R', -1), ('L', 1)):
        sh = j('sh' + side, chest, (sx * 0.14 * h * bw, -0.1 * h, -0.07 * h), (P.get('arm_rot', -25 if kind != 'wing' else 50), 0, sx * -8))
        ball(sh, ar * 1.5, (0, 0, 0), m=arm_m, name='shoulder' + side)
        E.limb(sh, la1, ar * 1.2, ar, arm_m, 'upper' + side)
        el = j('el' + side, sh, (0, 0, -la1), (-60 if kind != 'wing' else -140, 0, 0))
        ball(el, ar, (0, 0, 0), m=arm_m, name='elbow' + side)
        E.limb(el, la2, ar, ar * 0.8, arm_m, 'fore' + side)
        ha = j('ha' + side, el, (0, 0, -la2), (20 if kind == 'wing' else 10, 0, 0))
        fl = (0.45 if kind in ('wing', 'claw') else 0.6) * la2
        for k in range(nf):
            off = (k - (nf - 1) / 2) * ar * 0.9
            f_len = fl * (1.0 if k else 0.75)
            rod(ha, (off, 0, 0), (off, -f_len * 0.15, -f_len), ar * 0.45, C['skin'], r2=ar * 0.3, seg=6, name=f'finger{side}{k}')
            cl = (P.get('claws', 0.0) or 0.3) * la2
            curve(ha, [(off, -f_len * 0.15, -f_len), (off, -f_len * 0.15 - cl * 0.5, -f_len - cl * 0.55), (off, -f_len * 0.15 - cl * 0.95, -f_len - cl * 0.7)],
                  ar * 0.4, ar * 0.05, C['claw'], name=f'hclaw{side}{k}')
        if kind == 'wing':
            # Long feathers along the forearm and hand, trailing behind.
            prof = [(0.0, 0.0), (0.0, -la2 * 1.05), (la2 * 0.55, -la2 * 1.15), (la2 * 0.45, -la2 * 0.85), (la2 * 0.64, -la2 * 0.72),
                    (la2 * 0.48, -la2 * 0.45), (la2 * 0.58, -la2 * 0.28), (la2 * 0.32, 0.05 * la2)]
            plate(el, prof, ar * 0.4, C['feather'], loc=(sx * ar * 0.3, 0, 0), name='wing' + side)
    if feathered:
        feathers(rig, P, C, h, body, chest, necks, head, tails)
    for fn in P.get('extras', ()):
        EXTRAS[fn[0]](rig, S, C, h, *fn[1:])
    return {'h': h, 'scale': max(h * 1.2, 0.4), 'paw_z': paw_z, 'foot_x': 0.17 * h * bw, 'foot_y': 0.08 * h,
            'nneck': len(necks), 'ntail': len(tails), 'stride': P.get('stride', 0.55) * h}


EXTRAS = {}


def extra(fn):
    EXTRAS[fn.__name__.replace('x_', '')] = fn
    return fn


def spine(rig, f0, f1, n):
    """n points evenly along the skin from fraction f0 to f1 (0 the tail tip, 1 the neck's end), as
    (joint, centre, half width, half height, up) in that joint's space, the body at rest."""
    bpy.context.view_layer.update()
    nodes = rig.skin_nodes
    W = []
    for jn, off, hw, hh in nodes:
        m = rig.joints[jn].matrix_world
        W.append((m @ Vector(off), hw, hh, jn))
    acc = [0.0]
    for a, b in zip(W, W[1:]):
        acc.append(acc[-1] + (b[0] - a[0]).length)
    total = acc[-1]
    out = []
    for i in range(n):
        f = lerp(f0, f1, (i + 0.5) / n) if n > 1 else (f0 + f1) / 2
        d = f * total
        k = max(0, min(len(W) - 2, next((q for q in range(len(acc) - 1) if acc[q] <= d <= acc[q + 1]), len(W) - 2)))
        t = (d - acc[k]) / max(acc[k + 1] - acc[k], 1e-9)
        pos = W[k][0].lerp(W[k + 1][0], t)
        hw, hh = lerp(W[k][1], W[k + 1][1], t), lerp(W[k][2], W[k + 1][2], t)
        jn = W[k][3] if t < 0.5 else W[k + 1][3]
        mi = rig.joints[jn].matrix_world.inverted()
        out.append((rig.joints[jn], mi @ pos, hw, hh, f))
    return out


@extra
def x_sail(rig, S, C, h, f0, f1, height, col='sail', parent='body', thick=0.025, shape=1.0):
    """A tall sail of skin over long spines on the back, one plate on `parent`."""
    pts = spine(rig, f0, f1, 14)
    par = rig.joints[parent]
    mi = par.matrix_world.inverted()
    prof_lo, prof_hi = [], []
    for k, (jn, c, hw, hh, f) in enumerate(pts):
        w = jn.matrix_world @ (c + Vector((0, 0, hh * 0.85)))
        lp = mi @ w
        u_ = (k + 0.5) / len(pts)
        top = height * h * math.sin(math.pi * u_) ** shape
        prof_lo.append((lp.y, lp.z))
        prof_hi.append((lp.y, lp.z + top))
    prof = prof_lo + prof_hi[::-1]
    prism(par, prof, thick * h, (0, 0, 0), (0, 0, 0), C[col], bev=0.0, name='sail')
    for k, ((y0, z0), (y1, z1)) in enumerate(zip(prof_lo, prof_hi)):
        if k % 2 == 0 and z1 - z0 > 0.04 * h:
            rod(par, (0, y0, z0), (0, y1, z1 - 0.02 * h), thick * h * 0.8, C.get('spine', C[col]), seg=5, name=f'sailspine{k}')


@extra
def x_ridge(rig, S, C, h, f0, f1, n, height, col='back', thick=0.03):
    """A low ridge (or a row of plates) along the back: little plates set on the skin's top."""
    for k, (jn, c, hw, hh, f) in enumerate(spine(rig, f0, f1, n)):
        u_ = (k + 0.5) / n
        ht = height * h * (0.35 + 0.65 * math.sin(math.pi * u_))
        L = ht * 1.4
        base = c + Vector((0, 0, hh * 0.8))
        prof = [(base.y - L / 2, base.z), (base.y + L / 2, base.z), (base.y + L * 0.15, base.z + ht)]
        prism(jn, prof, thick * h, (0, 0, 0), (0, 0, 0), C[col], bev=0.0, name=f'ridge{k}')


@extra
def x_plates(rig, S, C, h, f0, f1, n, height, col='plate', peak=0.55, splay=10):
    """Two staggered rows of tall plates along the back (stegosaurs)."""
    for k, (jn, c, hw, hh, f) in enumerate(spine(rig, f0, f1, n)):
        u_ = (k + 0.5) / n
        ht = height * h * (0.3 + 0.7 * math.exp(-((u_ - peak) / 0.3) ** 2))
        L = ht * 0.85
        sx = -1 if k % 2 else 1
        base = c + Vector((sx * hw * 0.18, 0, hh * 0.75))
        prof = [(base.y - L * 0.45, base.z), (base.y + L * 0.5, base.z), (base.y + L * 0.32, base.z + ht * 0.55), (base.y - L * 0.05, base.z + ht),
                (base.y - L * 0.42, base.z + ht * 0.45)]
        prism(jn, prof, 0.035 * h, (base.x, 0, 0), (0, sx * splay, 0), C[col], bev=0.004 * h, name=f'plate{k}')


@extra
def x_spikes(rig, S, C, h, f0, f1, n, length, angle=40, up=25, col='horn', back=20, r=0.12):
    """Pairs of spikes out of the sides or top (tail spikes, shoulder spikes), `angle` out from the
    top, tilted `back` degrees towards the tail."""
    for k, (jn, c, hw, hh, f) in enumerate(spine(rig, f0, f1, n)):
        for sx in (-1, 1):
            a = R(angle)
            p0 = c + Vector((sx * hw * math.sin(a) * 0.85, 0, hh * math.cos(a) * 0.85))
            d = Vector((sx * math.sin(a), math.sin(R(back)), math.cos(a) + math.sin(R(up)) * 0.3)).normalized()
            L = length * h
            rod(jn, tuple(p0), tuple(p0 + d * L), L * r, C[col], r2=L * 0.015, seg=7, name=f'spike{k}{sx}')


@extra
def x_scutes(rig, S, C, h, f0, f1, n, angles, size, col='scute', flat=0.5, tip=0.15):
    """Rows of low bony studs over the back and sides (armour, crocodile scutes). 'flat' is how far
    a stud stands out of the skin, 'tip' how blunt it is."""
    for k, (jn, c, hw, hh, f) in enumerate(spine(rig, f0, f1, n)):
        for a in angles:
            ar = R(a)
            for sx in ((-1, 1) if a != 90 else (1,)):
                p = c + Vector((sx * hw * math.cos(ar) * 0.96, 0, hh * math.sin(ar) * 0.96))
                nrm = Vector((sx * math.cos(ar) / max(hw, 1e-6), 0, math.sin(ar) / max(hh, 1e-6))).normalized()
                L = size * h
                rod(jn, tuple(p - nrm * L * 0.2), tuple(p + nrm * L * flat), L * 0.55, C[col], r2=L * tip, seg=6, name=f'scute{k}{a}{sx}')


@extra
def x_club(rig, S, C, h, size, col='scute'):
    """A bony club at the tail's end."""
    n = sum(1 for jn in rig.joints if jn.startswith('tail'))
    tj = rig.joints[f'tail{n - 1}']
    L = S['shape']['tail'][1] * h / n
    for sx in (-1, 1):
        ball(tj, 1, (sx * size * h * 0.45, L * 0.75, 0), scale=(size * h * 0.6, size * h * 0.7, size * h * 0.45), m=C[col], name=f'club{sx}')
    ball(tj, 1, (0, L * 1.0, 0), scale=(size * h * 0.45, size * h * 0.5, size * h * 0.4), m=C[col], name='club_end')


@extra
def x_thumbs(rig, S, C, h, length, col='horn'):
    """A conical spike on the inside of each front foot (iguanodonts)."""
    for nm in ('FR', 'FL'):
        sx = -1 if nm[1] == 'R' else 1
        wr = rig.joints['wrist' + nm]
        L3 = rig.lengths['wrist' + nm]
        p0 = (-sx * L3 * 0.25, -L3 * 0.15, -L3 * 0.55)
        rod(wr, p0, (p0[0] - sx * length * h * 0.35, p0[1] - length * h * 0.55, p0[2] + length * h * 0.55), length * h * 0.22, C[col], r2=length * h * 0.02,
            seg=7, name='thumb' + nm)


@extra
def x_trunk(rig, S, C, h, n, length, r0, r1, down=80, curl=(), col='main'):
    """An elephant's (or a macrauchenia's) trunk from the tip of the snout: a jointed tube that
    hangs down and can curl (joints trunk0..)."""
    H = S['shape']['head']
    L = H['L'] * h
    hw, zc, hh = ring_at(H['up'], 1.0)
    head = rig.joints['head']
    segs = [(length * h / n, curl[i] if i < len(curl) else 0) for i in range(n)]
    tj, tip = bones(rig, 'trunk', head, (0, (0.08 - 0.96) * L, zc * L), segs, -1, rot0=(down, 0, 0))
    rs = taper(n, r0 * h, r1 * h, 1.0)
    nodes = [('head', (0, (0.08 - 0.85) * L, zc * L), hw * L * 0.9, hh * L * 0.9)]
    nodes += [(f'trunk{i}', (0, 0, 0), rs[i], rs[i]) for i in range(n)]
    nodes.append((f'trunk{n - 1}', tip, rs[n], rs[n]))
    m = C[col]
    Skin(rig, 'trunkskin', nodes, [m, m, m, m], seg=10, sub=2, belly=-2, back=2)


@extra
def x_antlers(rig, S, C, h, half_span, col='antler', palm=True):
    """Antlers on the head: a beam out to each side, a brow tine, and a broad palm with tines along
    its edge (giant deer), or a branching beam (palm False)."""
    head = rig.joints['head']
    L = S['shape']['head']['L'] * h
    A = half_span * h
    m = C[col]
    for sx in (-1, 1):
        p0 = Vector((sx * 0.13 * L, (0.08 - 0.28) * L, 0.3 * L))
        p1 = p0 + Vector((sx * 0.2 * A, 0.06 * A, 0.16 * A))
        p2 = p0 + Vector((sx * 0.42 * A, 0.12 * A, 0.3 * A))
        curve(head, [tuple(p0), tuple(p1), tuple(p2)], 0.05 * A, 0.04 * A, m, name=f'beam{sx}')
        bt = p0.lerp(p1, 0.5)
        rod(head, tuple(bt), tuple(bt + Vector((sx * 0.08 * A, -0.24 * A, 0.1 * A))), 0.03 * A, m, r2=0.006 * A, seg=6, name=f'browtine{sx}')
        if palm:
            c = p2 + Vector((sx * 0.3 * A, 0.04 * A, 0.1 * A))
            blob(head, 1, tuple(c), scale=(0.34 * A, 0.045 * A, 0.18 * A), rot=(10, -sx * 22, 0), m=m, name=f'palm{sx}')
            for k in range(6):
                t = k / 5
                base = c + Vector((sx * (-0.22 + 0.52 * t) * A, 0.0, (0.12 + 0.1 * math.sin(math.pi * t)) * A))
                tip = base + Vector((sx * 0.08 * t * A, 0.05 * A, 0.16 * A))
                rod(head, tuple(base), tuple(tip), 0.03 * A, m, r2=0.005 * A, seg=5, name=f'tine{sx}{k}')
            rod(head, tuple(c + Vector((sx * 0.32 * A, 0, 0.02 * A))), tuple(c + Vector((sx * 0.5 * A, 0.04 * A, 0.06 * A))), 0.03 * A, m, r2=0.006 * A, seg=5,
                name=f'tineend{sx}')
        else:
            tipp = p2 + Vector((sx * 0.4 * A, 0.1 * A, 0.4 * A))
            curve(head, [tuple(p2), tuple(tipp)], 0.035 * A, 0.01 * A, m, name=f'beamtop{sx}')
            for k, f in enumerate((0.2, 0.6)):
                b = p2.lerp(tipp, f)
                rod(head, tuple(b), tuple(b + Vector((sx * 0.05 * A, -0.12 * A, 0.22 * A))), 0.025 * A, m, r2=0.005 * A, seg=5, name=f'tine{sx}{k}')


@extra
def x_hairtuft(rig, S, C, h, length, col='fur'):
    """A tuft of hair at the tail's end (mammoths, ground sloths, lions)."""
    n = sum(1 for jn in rig.joints if jn.startswith('tail'))
    tj = rig.joints[f'tail{n - 1}']
    L = S['shape']['tail'][1] * h / n
    fringe(tj, [(0, L * 0.6, 0), (0, L * 0.9, 0)], (0, 0.9, -0.4), length * h, length * h * 0.25, C[col], name='tailtuft', seed=9)


@extra
def x_mane(rig, S, C, h, f0, f1, n, length, col='fur', seed=4):
    """Hair standing along the top of the neck and back (horses, hyenas)."""
    rnd = random.Random(seed)
    for k, (jn, c, hw, hh, f) in enumerate(spine(rig, f0, f1, n)):
        p = c + Vector((0, 0, hh * 0.85))
        L = length * h * rnd.uniform(0.8, 1.1)
        rod(jn, tuple(p), tuple(p + Vector((0, L * 0.35, L))), L * 0.35, C[col], r2=L * 0.1, seg=5, name=f'mane{k}')


@extra
def x_spots(rig, S, C, h, f0, f1, n, size, col='stripe', seed=3):
    """Dark spots over the flanks (hyenas, cats): small flat discs on the skin."""
    rnd = random.Random(seed)
    for k, (jn, c, hw, hh, f) in enumerate(spine(rig, f0, f1, n)):
        for sx in (-1, 1):
            for _ in range(2):
                a = rnd.uniform(-0.2, 0.9)
                p = c + Vector((sx * hw * math.cos(a) * 0.98, rnd.uniform(-0.3, 0.3) * hw, hh * math.sin(a) * 0.98))
                nrm = Vector((sx * math.cos(a) / max(hw, 1e-6), 0, math.sin(a) / max(hh, 1e-6))).normalized()
                r = size * h * rnd.uniform(0.7, 1.2)
                rod(jn, tuple(p - nrm * r * 0.15), tuple(p + nrm * r * 0.1), r, C[col], seg=8, name=f'spot{k}{sx}{_}')


@extra
def x_fur(rig, S, C, h, f0, f1, n, length, col='fur', low=-0.55, seed=5, r=0.06):
    """Shaggy hair hanging from the lower flanks (woolly mammals): tufts pointing down."""
    rnd = random.Random(seed)
    for k, (jn, c, hw, hh, f) in enumerate(spine(rig, f0, f1, n)):
        for a in (low, low - 0.35, low + 0.4):
            for sx in (-1, 1):
                ar = math.asin(max(-1, min(1, a)))
                p = c + Vector((sx * hw * math.cos(ar) * 0.95, rnd.uniform(-0.05, 0.05) * h, hh * a * 0.95))
                L = length * h * rnd.uniform(0.7, 1.2) * (1.2 if a < low else 0.8)
                e = p + Vector((sx * L * 0.15, rnd.uniform(-0.1, 0.1) * L, -L))
                rod(jn, tuple(p), tuple(e), r * h * rnd.uniform(0.8, 1.2), C[col], r2=r * h * 0.25, seg=5, name=f'fur{k}{a}{sx}')




def feathers(rig, P, C, h, body, chest, necks, head, tails):
    """Feather tufts along the back and neck, vanes of feathers along the tail, a small crest."""
    f1, f2 = C['feather'], C['feather2']
    top = 0.17 * P.get('bd', 1.0) * h  # just inside the skin along the back (see THERO_GIRTH)
    pts = [(0, y * h, top) for y in (-0.6, -0.48, -0.36, -0.24, -0.12, 0.0, 0.12, 0.24)]
    fringe(body, pts, (0, 0.95, 0.22), 0.07 * h, 0.03 * h, f1, name='backtuft', jitter=0.15, seed=2)
    for i, nk in enumerate(necks):
        fringe(nk, [(0, -0.04 * h, 0.09 * h), (0, -0.14 * h, 0.08 * h)], (0, 0.7, 0.5), 0.09 * h, 0.035 * h, f1, name=f'necktuft{i}', seed=3 + i)
    n = len(tails)
    seg_len = P['tail'][1] * h / n
    for i, tj in enumerate(tails):
        f = i / max(n - 1, 1)
        if f > 0.4:
            w = (0.03 + 0.09 * f) * h
            prof = [(0, 0.0), (seg_len * 1.05, 0.0), (seg_len * 1.12, w), (seg_len * 0.1, w * 0.85)]
            fm = f2 if i == n - 2 else f1
            plate(tj, prof, 0.012 * h, fm, rot=(0, 90, 0), loc=(0, 0, 0.01 * h), name=f'tailvaneL{i}')
            plate(tj, prof, 0.012 * h, fm, rot=(0, -90, 0), loc=(0, 0, 0.01 * h), name=f'tailvaneR{i}')
    fringe(head, [(0, 0.0, 0.11 * h), (0, 0.05 * h, 0.09 * h)], (0, 0.85, 0.5), 0.07 * h, 0.025 * h, f1, name='crest', seed=7)


# --------------------------------------------------------------------- quadrupeds

QUAD_GIRTH = [  # (joint, y, z, half width, half height), relative to the shoulder height, rump to chest
    ('rump', 0.22, 0.0, 0.17, 0.18), ('rump', 0.0, 0.03, 0.24, 0.26), ('body', 0.0, -0.03, 0.29, 0.31),
    ('chest', 0.04, 0.02, 0.26, 0.3), ('chest', -0.16, 0.05, 0.2, 0.24)]


def foot(rig, pw, kind, r, C, m, name):
    """Feet at the paw joint (on the ground, toes along -Y): hoof, pad (elephant, sauropod), paw,
    dino (three blunt toes), claw (long claws: sloths, bears), croc (splayed toes)."""
    if kind == 'hoof':
        cyl(pw, r * 1.05, r * 1.3, (0, -r * 0.2, -r * 0.2), m=C['hoof'], r2=r * 0.8, seg=10, name=name + '_hoof', axis='Z')
    elif kind == 'pad':
        cyl(pw, r * 1.25, r * 1.1, (0, -r * 0.1, -r * 0.35), m=m, r2=r * 1.05, seg=14, name=name + '_pad', axis='Z')
        for k in (-1, 0, 1):
            ball(pw, r * 0.28, (k * r * 0.6, -r * 1.15, -r * 0.7), m=C['claw'], name=f'{name}_nail{k}')
    elif kind in ('paw', 'claw', 'dino', 'croc'):
        n = 4 if kind in ('paw', 'claw', 'croc') else 3
        L = {'paw': 1.3, 'claw': 1.2, 'dino': 1.5, 'croc': 2.2}[kind] * r
        box(pw, (r * 2.0, r * 1.6, r * 0.9), (0, -r * 0.35, -r * 0.4), m=m, bev=r * 0.3, name=name + '_sole')
        for k in range(n):
            f = (k - (n - 1) / 2) / max((n - 1) / 2, 1)
            a = R(f * (35 if kind == 'croc' else 14))
            p0 = Vector((f * r * 0.75, -r * 0.7, -r * 0.45))
            p1 = p0 + Vector((math.sin(a) * L, -math.cos(a) * L, -r * 0.3))
            rod(pw, tuple(p0), tuple(p1), r * 0.36, m, r2=r * 0.26, seg=6, name=f'{name}_toe{k}')
            cl = {'paw': 0.5, 'claw': 1.6, 'dino': 0.45, 'croc': 0.5}[kind] * r
            if kind == 'claw':
                curve(pw, [tuple(p1), tuple(p1 + Vector((0, -cl * 0.6, -cl * 0.1))), tuple(p1 + Vector((0, -cl, -cl * 0.5)))], r * 0.3, r * 0.04, C['claw'], name=f'{name}_claw{k}')
            else:
                rod(pw, tuple(p1), tuple(p1 + Vector((math.sin(a) * cl, -math.cos(a) * cl, -r * 0.15))), r * 0.24, C['claw'] if kind != 'dino' else C['hoof'], r2=r * 0.06, seg=6, name=f'{name}_claw{k}')


def build_quad(rig, S, C):
    """
    A four-legged body: 'body' mid-trunk with 'chest' and 'rump', IK legs FR FL HR HL, a neck chain
    and head, a tail chain, one skin from the tail tip to the head. Leg lengths set how high the
    shoulders and hips stand; the back slopes between them.
    """
    P = S['shape']
    u = P['u']
    rig.unit = u
    j = rig.joint
    F, H = [v * u for v in P['front']], [v * u for v in P['hind']]
    fr, hr = P.get('fr', 0.07) * u, P.get('hr', 0.08) * u
    fb, hb = P.get('front_base', 12), P.get('hind_base', 20)
    ext = P.get('ext', 0.93)
    paw_z = P.get('paw_z', 0.6) * max(fr, hr) * 0.75 if P.get('foot', 'hoof') != 'pad' else max(fr, hr) * 1.0
    if P.get('foot') == 'hoof':
        paw_z = max(fr, hr) * 0.95
    zf = paw_z + F[2] * math.cos(R(fb)) + ext * (F[0] + F[1])
    zh = paw_z + H[2] * math.cos(R(hb)) + ext * (H[0] + H[1])
    tl = P['tl'] * u
    df, dh = P.get('leg_drop', (0.12, 0.12))
    zc, zr = zf + df * u, zh + dh * u
    slope = math.degrees(math.atan2(zc - zr, tl))
    d = math.hypot(tl, zc - zr)
    body = j('body', rig.root, (0, 0, (zc + zr) / 2), (-slope, 0, 0))
    chest = j('chest', body, (0, -d / 2, 0), (slope, 0, 0))
    rump = j('rump', body, (0, d / 2, 0), (slope, 0, 0))
    main = C['main']
    # Neck and head.
    nsegs = [(L * u, up) for L, r0, r1, up in P['neck']]
    na = P.get('neck_at', (-0.2, 0.1))
    necks, at = bones(rig, 'neck', chest, (0, na[0] * u, na[1] * u), nsegs, -1)
    total = sum(sg[1] for sg in nsegs)
    head = j('head', necks[-1] if necks else chest, at, (-(P.get('head_pitch', 0) - total), 0, 0))
    skull(rig, head, P['head'], C, u)
    # Tail.
    n, Lt, r0, ups = P['tail']
    tsegs = [(Lt * u / n, ups[i]) for i in range(n)]
    ta = P.get('tail_at', (0.25, 0.05))
    tails, tip = bones(rig, 'tail', rump, (0, ta[0] * u, ta[1] * u), tsegs, 1)
    tr_ = taper(n, r0 * u, P.get('tail_tip', 0.012) * u, P.get('tail_taper', 1.15))
    tf = P.get('tail_flat', 1.15)
    nodes = [(f'tail{n - 1}', tip, tr_[n] * 0.6, tr_[n] * 0.6 * tf)]
    for i in range(n - 1, -1, -1):
        nodes.append((f'tail{i}', (0, 0, 0), tr_[i], tr_[i] * tf))
    for jn, y, z, hw, hh in P.get('girth', QUAD_GIRTH):
        nodes.append((jn, (0, y * u, z * u), hw * u, hh * u))
    nr = [(r0_, r1_) for L, r0_, r1_, up in P['neck']]
    for i in range(len(necks)):
        nodes.append((f'neck{i}', (0, 0, 0), nr[i][0] * u, nr[i][0] * u * P.get('neck_flat', 1.15)))
    if necks:
        nodes.append(('head', (0, P.get('neck_end', 0.04) * P['head']['L'] * u, 0), nr[-1][1] * u, nr[-1][1] * u * P.get('neck_flat', 1.15)))
    rig.skin_nodes = nodes
    Skin(rig, 'skin', nodes, [main, C['belly'], C['back'] if 'back' in S['col'] else main, C['stripe']],
         stripes=P.get('stripes'), belly=P.get('belly', -0.35), back=P.get('back', 0.8), q=P.get('q', 2.0))
    # Legs.
    footk = P.get('foot', 'hoof')
    paws = {}
    for nm in ('FR', 'FL', 'HR', 'HL'):
        front = nm[0] == 'F'
        sx = -1 if nm[1] == 'R' else 1
        L1, L2, L3 = F if front else H
        r = fr if front else hr
        wx = (P.get('front_w', 0.2) if front else P.get('hind_w', 0.18)) * u
        par = chest if front else rump
        top = j('leg' + nm, par, (sx * wx, P.get('leg_y', (0.0, 0.0))[0 if front else 1] * u, -(df if front else dh) * u))
        mus = P.get('muscle', 1.6)
        ball(par, r * mus, (sx * wx * 0.85, 0, -(df if front else dh) * u * 0.4), scale=(0.9, 1.3, 1.7), m=main, name='muscle' + nm)
        ball(top, 1, (0, 0, -L1 * 0.4), scale=(r * 1.25, r * 1.25, L1 * 0.55), m=main, name='upper' + nm)
        kn = j('knee' + nm, top, (0, 0, -L1))
        ball(kn, r * 0.85, (0, 0, 0), m=main, name='kneeb' + nm)
        E.limb(kn, L2, r * 0.85, r * 0.7, C['leg'] if 'leg' in C else main, 'lower' + nm)
        wr = j('wrist' + nm, kn, (0, 0, -L2))
        ball(wr, r * 0.72, (0, 0, 0), m=C['leg'] if 'leg' in C else main, name='wristb' + nm)
        E.limb(wr, L3, r * 0.7, r * 0.66, C['leg'] if 'leg' in C else main, 'meta' + nm)
        pw = j('paw' + nm, wr, (0, 0, -L3))
        foot(rig, pw, footk, r * 0.75, C, C['leg'] if 'leg' in C else main, 'foot' + nm)
        rig.lengths['leg' + nm], rig.lengths['knee' + nm], rig.lengths['wrist' + nm] = L1, L2, L3
        sprawl = P.get('sprawl', 0)
        rig.legcfg[nm] = {'base': fb if front else hb, 'pole': (sx * (0.1 + sprawl), 0.5 if front else -0.5, sprawl * 0.3), 'out': sx * sprawl * 0.5}
        paws[nm] = (sx * (wx + sprawl * (L1 + L2) * 0.6), (-d / 2 if front else d / 2) * math.cos(R(slope)) + P.get('paw_y', (0, 0))[0 if front else 1] * u)
    for ex in P.get('extras', ()):
        EXTRAS[ex[0]](rig, S, C, u, *ex[1:])
    return {'u': u, 'h': u, 'scale': max(P.get('scale', 1.0) * max(zc, zr) * 1.1, 0.5), 'paw_z': paw_z, 'paws': paws,
            'nneck': len(necks), 'ntail': len(tails), 'stride': P.get('stride', 0.5) * u, 'slope': slope}


# --------------------------------------------------------------------- poses


def legs_at(info, names, shift=None, z=None, curl=None, fold=None, spread=1.0, base=None):
    """Paw placements: each paw at its resting spot, moved by shift[(dx, dy)], raised by z."""
    out = {}
    base = base or info['paws']
    for name in names:
        x, y = base[name]
        dx, dy = (shift or {}).get(name, (0, 0))
        out[name] = ((x * spread + dx, y + dy + info.get('dy', 0.0), info['paw_z'] + (z or {}).get(name, 0)), (curl or {}).get(name, 0), (fold or {}).get(name, 0))
    return {'legs': out}


def gait(info, k, phases, duty, stride, lift, curl=None, fold=None, offset=0.0):
    """Walk frame k (of 4) for legs with the given phases: on the ground for `duty` of the cycle
    (moving back under the body), then lifted and swung forwards."""
    shift, z, cu, fo = {}, {}, {}, {}
    for name, ph in phases.items():
        t = (k / 4 + ph + offset) % 1.0
        if t < duty:
            shift[name] = (0, -stride / 2 + stride * t / duty)
        else:
            u = (t - duty) / (1 - duty)
            s = math.sin(math.pi * u)
            shift[name] = (0, stride / 2 - stride * u)
            z[name] = lift[name] * s if isinstance(lift, dict) else lift * s
            cu[name] = ((curl or {}).get(name, 40)) * s
            fo[name] = ((fold or {}).get(name, 30)) * s
    return legs_at(info, phases.keys(), shift, z, cu, fo)


def tail_wave(n, amp, phase, lag=0.6, prefix='tail', axis=2, extra=None):
    out = {}
    for i in range(n):
        v = [0, 0, 0]
        v[axis] = amp * math.sin(phase - i * lag) * (0.6 + 0.4 * i / max(n - 1, 1))
        out[f'{prefix}{i}'] = tuple(v)
    if extra:
        out = add(out, extra)
    return out


def chain_pose(prefix, n, rot):
    """The same rotation on every joint of a chain."""
    return {f'{prefix}{i}': tuple(rot) for i in range(n)}


def theropod_frames(S, info, rig):
    h, nt, nn = info['h'], info['ntail'], info['nneck']
    info['paws'] = {'HR': (-info['foot_x'], info['foot_y']), 'HL': (info['foot_x'], info['foot_y'])}
    LEGS = ('HR', 'HL')
    stance = add(legs_at(info, LEGS, shift={'HR': (0, -0.06 * h), 'HL': (0, 0.08 * h)}), tail_wave(nt, 3, 0.8))
    style = S['attack']
    wing = S['shape']['arms'][0] == 'wing'
    F = {'idle': stance}
    S_ = info['stride']
    for k in range(4):
        ph = math.tau * k / 4
        g = gait(info, k, {'HR': 0.0, 'HL': 0.5}, 0.5, S_, 0.16 * h, curl={'HR': 50, 'HL': 50}, fold={'HR': 55, 'HL': 55})
        bob = {'@body': (0, 0, -0.035 * h if k % 2 == 0 else 0.0), 'body': (2 * math.cos(ph * 2) - 1, 0, 3 * math.sin(ph))}
        arms = {'shR': (8 * math.sin(ph), 0, 0), 'shL': (-8 * math.sin(ph), 0, 0)}
        head = {'neck0': (-2 * math.cos(ph * 2), 0, -3 * math.sin(ph)), 'head': (2 * math.cos(ph * 2), 0, 0)}
        F[f'walk{k}'] = add(g, bob, arms, head, tail_wave(nt, 6, ph + 1.2))
    planted = legs_at(info, LEGS, shift={'HR': (0, -0.1 * h), 'HL': (0, 0.12 * h)})
    if style == 'roar_bite':
        F['attack0'] = add(planted, {'body': (-9, 0, 0), 'neck0': (-14, 0, 0), 'neck1': (-6, 0, 0), 'head': (-16, 0, 0), 'jaw': (42, 0, 0),
                                     'shR': (-25, 0, 0), 'shL': (-25, 0, 0)}, chain_pose('tail', nt, (3, 0, 0)))
        F['attack1'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.3 * h), 'HL': (0, 0.14 * h)}),
                           {'@body': (0, -0.16 * h, -0.07 * h), 'body': (9, 0, 0), 'neck0': (10, 0, 0), 'head': (8, 0, 0), 'jaw': (34, 0, 0)},
                           chain_pose('tail', nt, (-2, 0, 0)))
        F['attack2'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.3 * h), 'HL': (0, 0.14 * h)}),
                           {'@body': (0, -0.2 * h, -0.08 * h), 'body': (11, 0, 0), 'neck0': (14, 0, 6), 'head': (14, 0, 10), 'jaw': (2, 0, 0)},
                           chain_pose('tail', nt, (-2, 0, -2)))
    elif style == 'raptor':
        spread = {'shR': (-40, 0, 60), 'shL': (-40, 0, -60), 'elR': (60, 0, 0), 'elL': (60, 0, 0)}
        F['attack0'] = add(legs_at(info, LEGS, shift={'HR': (0, 0.0), 'HL': (0, 0.06 * h)}, spread=1.15),
                           {'@body': (0, 0.08 * h, -0.2 * h), 'body': (-8, 0, 0), 'neck0': (-10, 0, 0), 'head': (-6, 0, 0), 'jaw': (30, 0, 0)},
                           chain_pose('tail', nt, (2, 0, 0)), {'shR': (-20, 0, 30), 'shL': (-20, 0, -30)})
        F['attack1'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.55 * h), 'HL': (0, -0.5 * h)}, z={'HR': 0.35 * h, 'HL': 0.3 * h},
                                   curl={'HR': -35, 'HL': -35}, fold={'HR': -10, 'HL': -10}, spread=1.2),
                           {'@body': (0, 0.05 * h, 0.1 * h), 'body': (-18, 0, 0), 'neck0': (6, 0, 0), 'head': (8, 0, 0), 'jaw': (42, 0, 0)},
                           chain_pose('tail', nt, (2, 0, 0)), spread)
        F['attack2'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.28 * h), 'HL': (0, 0.1 * h)}, z={'HR': 0.12 * h}, curl={'HR': -20}, spread=1.1),
                           {'@body': (0, -0.12 * h, -0.08 * h), 'body': (10, 0, 0), 'neck0': (14, 0, 0), 'head': (16, 0, 0), 'jaw': (8, 0, 0)},
                           chain_pose('tail', nt, (-3, 0, 0)), {'shR': (-60, 0, 20), 'shL': (-60, 0, -20), 'elR': (30, 0, 0), 'elL': (30, 0, 0)})
    elif style == 'peck':
        F['attack0'] = add(planted, {'@body': (0, 0.06 * h, 0.0), 'body': (-10, 0, 0), 'neck0': (-22, 0, 0), 'head': (-10, 0, 0), 'jaw': (34, 0, 0),
                                     'shR': (-30, 0, 30), 'shL': (-30, 0, -30)}, chain_pose('tail', nt, (4, 0, 0)))
        F['attack1'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.25 * h), 'HL': (0, 0.12 * h)}),
                           {'@body': (0, -0.16 * h, -0.08 * h), 'body': (16, 0, 0), 'neck0': (26, 0, 0), 'head': (18, 0, 0), 'jaw': (22, 0, 0)},
                           chain_pose('tail', nt, (-4, 0, 0)))
        F['attack2'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.25 * h), 'HL': (0, 0.12 * h)}),
                           {'@body': (0, -0.12 * h, -0.06 * h), 'body': (12, 0, 0), 'neck0': (18, 0, 4), 'head': (14, 0, 6), 'jaw': (0, 0, 0)},
                           chain_pose('tail', nt, (-2, 0, 0)))
    elif style == 'claw':
        F['attack0'] = add(planted, {'body': (-12, 0, 0), 'neck0': (-10, 0, 0), 'head': (-6, 0, 0), 'jaw': (20, 0, 0),
                                     'shR': (-150, 0, 20), 'shL': (-150, 0, -20), 'elR': (40, 0, 0), 'elL': (40, 0, 0)}, chain_pose('tail', nt, (3, 0, 0)))
        F['attack1'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.25 * h), 'HL': (0, 0.1 * h)}),
                           {'@body': (0, -0.12 * h, -0.05 * h), 'body': (10, 0, 0), 'neck0': (6, 0, 0), 'jaw': (10, 0, 0),
                            'shR': (-50, 0, 10), 'shL': (-70, 0, -10), 'elR': (10, 0, 0), 'elL': (10, 0, 0)}, chain_pose('tail', nt, (-3, 0, 0)))
        F['attack2'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.25 * h), 'HL': (0, 0.1 * h)}),
                           {'@body': (0, -0.1 * h, -0.04 * h), 'body': (8, 0, 6), 'shR': (-10, 0, 20), 'shL': (-30, 0, -20)}, chain_pose('tail', nt, (-2, 0, 0)))
    elif style == 'headbutt':
        F['attack0'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.05 * h), 'HL': (0, 0.12 * h)}, spread=1.1),
                           {'@body': (0, 0.08 * h, -0.12 * h), 'body': (12, 0, 0), 'neck0': (18, 0, 0), 'head': (30, 0, 0)}, chain_pose('tail', nt, (2, 0, 0)))
        F['attack1'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.35 * h), 'HL': (0, 0.2 * h)}, z={'HL': 0.08 * h}),
                           {'@body': (0, -0.3 * h, -0.08 * h), 'body': (16, 0, 0), 'neck0': (16, 0, 0), 'head': (34, 0, 0)}, chain_pose('tail', nt, (4, 0, 0)))
        F['attack2'] = add(legs_at(info, LEGS, shift={'HR': (0, -0.2 * h), 'HL': (0, 0.08 * h)}),
                           {'@body': (0, -0.1 * h, -0.04 * h), 'body': (4, 0, 0), 'neck0': (2, 0, 6), 'head': (6, 0, 8)}, chain_pose('tail', nt, (0, 0, 0)))
    F['pain'] = add(legs_at(info, LEGS, shift={'HR': (0, 0.06 * h), 'HL': (0, 0.0)}, z={'HL': 0.1 * h}, curl={'HL': 30}, spread=1.1),
                    {'@body': (0, 0.06 * h, -0.02 * h), 'body': (-10, 0, 8), 'neck0': (-14, 0, -12), 'head': (-18, 0, -16), 'jaw': (26, 0, 0),
                     'shR': (-30, 0, 20), 'shL': (-30, 0, -20)}, tail_wave(nt, 10, 2.0))
    # Death: rears up with a last roar, the legs give, it falls on its side, lies still.
    fold_l = {'legHR': (-35, 0, 0), 'kneeHR': (70, 0, 0), 'wristHR': (-55, 0, 0), 'pawHR': (40, 0, 0),
              'legHL': (-15, 0, 0), 'kneeHL': (50, 0, 0), 'wristHL': (-40, 0, 0), 'pawHL': (30, 0, 0)}
    F['death0'] = add(planted, {'body': (-14, 0, 0), 'neck0': (-20, 0, 0), 'head': (-22, 0, 0), 'jaw': (48, 0, 0), 'shR': (-40, 0, 20), 'shL': (-40, 0, -20)},
                      chain_pose('tail', nt, (2, 0, 0)))
    F['death1'] = add({'root': (0, 22, 12), '@body': (0, 0, -0.25 * h), 'body': (6, 0, 0), 'neck0': (12, 0, 8), 'head': (6, 0, 0), 'jaw': (30, 0, 0)},
                      {'legHR': (-50, 0, 0), 'kneeHR': (95, 0, 0), 'wristHR': (-60, 0, 0), 'legHL': (-45, 0, 0), 'kneeHL': (90, 0, 0), 'wristHL': (-55, 0, 0)},
                      chain_pose('tail', nt, (-3, 0, 2)))
    F['death2'] = add({'root': (0, 58, 40), '@body': (0, 0, -0.3 * h), 'neck0': (14, 0, 10), 'head': (10, 0, 6), 'jaw': (26, 0, 0)}, fold_l,
                      chain_pose('tail', nt, (-2, 0, -1)))
    lie = add({'root': (0, 88, 72), 'neck0': (6, 0, 14), 'neck1': (4, 0, 8), 'head': (8, 0, 10), 'show': ('pool',)}, fold_l, chain_pose('tail', nt, (0, 0, -2)))
    F['death3'] = add(lie, {'jaw': (28, 0, 0)})
    F['death4'] = add(lie, {'jaw': (16, 0, 0), 'head': (2, 0, 2)})
    graze = S.get('graze')
    if graze:
        lean = {'body': (S['shape'].get('graze_lean', 14), 0, 0)}
        if graze == 'high':
            g0 = add(stance, {'body': (-8, 0, 0)}, chain_pose('neck', nn, (-8, 0, 0)), {'head': (-6, 0, 0)})
        else:
            base = add(stance, lean)
            bend = head_low(rig, info, base, [(f'neck{i}', 1.0) for i in range(nn)] + [('head', 0.5)], 0.03 * h)
            g0 = add(base, chain_pose('neck', nn, (bend, 0, 0)), {'head': (bend * 0.5, 0, 0)})
        F['graze0'] = add(g0, {'jaw': (2, 0, 0)}, tail_wave(nt, 3, 0.4))
        F['graze1'] = add(g0, {'jaw': (18, 0, 0), 'head': (3, 0, 4)}, tail_wave(nt, 3, 1.6))
    return F


def head_low(rig, info, base, joints, target, lo=0.0, hi=120.0):
    """The bend (degrees, shared by `joints`) that brings the mouth down to `target` metres above the
    ground (a grazing head), found by trying."""
    def mouth_z(a):
        rig.turn.location = (0, 0, 0)
        rig.turn.rotation_euler = (0, 0, 0)
        rig.apply(add(base, {jn: (a * w, 0, 0) for jn, w in joints}))
        pts = []
        for o in rig.joints['head'].children_recursive:
            if o.type == 'MESH':
                pts += [(o.matrix_world @ Vector(c)).z for c in o.bound_box]
        return min(pts)
    for _ in range(14):
        mid = (lo + hi) / 2
        if mouth_z(mid) > target:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


QUAD_LEGS = ('FR', 'FL', 'HR', 'HL')


def quad_frames(S, info, rig):
    u, nt, nn = info['u'], info['ntail'], info['nneck']
    P = S['shape']
    style = S['attack']
    stance = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.03 * u), 'HL': (0, 0.03 * u)}), tail_wave(nt, 3, 0.8), P.get('pose', {}))
    F = {'idle': stance}
    st = info['stride']
    lift = {n: (P.get('lift', 0.16)) * u for n in QUAD_LEGS}
    gait_kind = P.get('gait', 'walk')
    for k in range(4):
        ph = math.tau * k / 4
        if gait_kind == 'walk':
            g = gait(info, k, {'HL': 0.0, 'FL': 0.25, 'HR': 0.5, 'FR': 0.75}, 0.75, st, lift, curl={n: 50 for n in QUAD_LEGS},
                     fold={n: 40 if n[0] == 'F' else 25 for n in QUAD_LEGS}, offset=0.125)
            bob = {'@body': (0, 0, -0.012 * u * math.cos(2 * ph)), 'body': (0, 2.5 * math.sin(ph), 0)}
        else:  # a bounding run (cats, dogs)
            g = gait(info, k, {'FL': 0.0, 'FR': 0.1, 'HL': 0.5, 'HR': 0.6}, 0.5, st * 1.3, {n: (0.22 if n[0] == 'F' else 0.16) * u for n in QUAD_LEGS},
                     curl={n: 70 if n[0] == 'F' else 40 for n in QUAD_LEGS}, fold={n: 55 if n[0] == 'F' else 25 for n in QUAD_LEGS})
            bob = [{'@body': (0, 0, -0.03 * u), 'chest': (-4, 0, 0), 'rump': (4, 0, 0)}, {'@body': (0, 0, -0.05 * u), 'body': (4, 0, 0)},
                   {'@body': (0, 0, 0.0), 'chest': (7, 0, 0), 'rump': (-8, 0, 0)}, {'@body': (0, 0, 0.01 * u), 'body': (-4, 0, 0)}][k]
        neck = {'neck0': (2 * math.cos(2 * ph), 0, -2 * math.sin(ph)), 'head': (-2 * math.cos(2 * ph), 0, 2 * math.sin(ph))}
        F[f'walk{k}'] = add(g, bob, neck, tail_wave(nt, P.get('tail_swing', 7), ph + 1.0), P.get('pose', {}), P.get('walk_pose', {}))
    planted = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.05 * u), 'HL': (0, 0.05 * u)}), P.get('pose', {}))
    necks_down = lambda a: {f'neck{i}': (a, 0, 0) for i in range(nn)}  # noqa: E731
    jaw_open = P.get('jaw_open', 30)
    if style in ('gore', 'butt'):
        F['attack0'] = add(planted, {'@body': (0, 0.06 * u, -0.03 * u), 'body': (4, 0, 0), 'head': (22, 0, 0), 'jaw': (6, 0, 0)}, necks_down(8),
                           chain_pose('tail', nt, (5, 0, 0)))
        F['attack1'] = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.2 * u), 'FL': (0, -0.05 * u), 'HL': (0, 0.08 * u)}),
                           {'@body': (0, -0.14 * u, 0.0), 'body': (-3, 0, 0), 'head': (-14, 0, 0), 'jaw': (jaw_open * 0.5, 0, 0)}, necks_down(-6),
                           chain_pose('tail', nt, (8, 0, 0)), P.get('pose', {}))
        F['attack2'] = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.2 * u), 'FL': (0, -0.05 * u), 'HL': (0, 0.08 * u)}),
                           {'@body': (0, -0.1 * u, 0.0), 'head': (6, 0, 12), 'jaw': (0, 0, 0)}, necks_down(0), chain_pose('tail', nt, (3, 0, 4)), P.get('pose', {}))
    elif style == 'tail':
        F['attack0'] = add(planted, {'body': (0, 0, 16), 'chest': (0, 0, 8), 'head': (0, 0, 10)}, chain_pose('tail', nt, (2, 0, 13)))
        F['attack1'] = add(planted, {'body': (0, 0, -18), 'chest': (0, 0, -8), 'head': (-6, 0, -10)}, chain_pose('tail', nt, (6, 0, -16)))
        F['attack2'] = add(planted, {'body': (0, 0, -8), 'head': (0, 0, -4)}, chain_pose('tail', nt, (1, 0, -6)))
    elif style in ('stomp', 'tusk'):
        F['attack0'] = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.25 * u), 'HL': (0, 0.05 * u)}, z={'FR': 0.45 * u}, curl={'FR': 30}, fold={'FR': 60}),
                           {'@body': (0, 0.05 * u, 0.04 * u), 'body': (-6, 0, 0), 'head': (-16, 0, 0), 'jaw': (jaw_open, 0, 0)}, necks_down(-8), P.get('pose', {}),
                           P.get('rear_pose', {}))
        F['attack1'] = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.3 * u), 'HL': (0, 0.05 * u)}),
                           {'@body': (0, -0.08 * u, -0.03 * u), 'body': (4, 0, 0), 'head': (12, 0, 0), 'jaw': (jaw_open * 0.4, 0, 0)}, necks_down(6), P.get('pose', {}),
                           P.get('strike_pose', {}))
        F['attack2'] = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.3 * u), 'HL': (0, 0.05 * u)}),
                           {'@body': (0, -0.06 * u, -0.02 * u), 'body': (2, 0, 0), 'head': (6, 0, 0)}, necks_down(3), P.get('pose', {}))
    elif style in ('bite', 'pounce'):
        F['attack0'] = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.04 * u), 'FL': (0, -0.02 * u), 'HR': (0, -0.1 * u), 'HL': (0, -0.12 * u)}, spread=1.1),
                           {'@body': (0, 0.05 * u, -0.12 * u), 'body': (5, 0, 0), 'rump': (-6, 0, 0), 'head': (-12, 0, 0), 'jaw': (jaw_open, 0, 0)}, necks_down(6),
                           chain_pose('tail', nt, (12, 0, 0)), P.get('pose', {}))
        F['attack1'] = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.28 * u), 'FL': (0, -0.26 * u), 'HR': (0, 0.18 * u), 'HL': (0, 0.2 * u)},
                                   z={'FR': 0.3 * u, 'FL': 0.3 * u}, curl={'FR': -20, 'FL': -20, 'HR': 50, 'HL': 50}, fold={'HR': 20, 'HL': 20}),
                           {'@body': (0, -0.08 * u, 0.04 * u), 'body': (-14, 0, 0), 'neck0': (-6, 0, 0), 'head': (8, 0, 0), 'jaw': (jaw_open * 1.4, 0, 0)},
                           chain_pose('tail', nt, (14, 0, 0)), P.get('pose', {}))
        F['attack2'] = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.2 * u), 'FL': (0, -0.18 * u), 'HR': (0, 0.06 * u), 'HL': (0, 0.06 * u)}),
                           {'@body': (0, -0.06 * u, -0.06 * u), 'body': (8, 0, 0), 'head': (8, 0, 0), 'jaw': (4, 0, 0)}, necks_down(6),
                           chain_pose('tail', nt, (6, 0, 0)), P.get('pose', {}))
    elif style in ('maul', 'kick', 'rear'):
        up = P.get('rear', 38)
        fk = {'legFR': (-70, 0, -10), 'kneeFR': (40, 0, 0), 'wristFR': (-30, 0, 0), 'legFL': (-80, 0, 10), 'kneeFL': (50, 0, 0), 'wristFL': (-20, 0, 0)}
        hind = legs_at(info, ('HR', 'HL'), shift={'HR': (0, -0.05 * u), 'HL': (0, -0.02 * u)})
        F['attack0'] = add(hind, fk, {'body': (-up, 0, 0), '@body': (0, 0.1 * u, 0.0), 'head': (up * 0.6, 0, 0), 'jaw': (jaw_open, 0, 0)}, necks_down(up * 0.2),
                           chain_pose('tail', nt, (-up / max(nt, 1) * 0.8, 0, 0)), P.get('pose', {}))
        fk2 = {'legFR': (-35, 0, -10), 'kneeFR': (30, 0, 0), 'wristFR': (-20, 0, 0), 'legFL': (-55, 0, 10), 'kneeFL': (60, 0, 0)}
        F['attack1'] = add(hind, fk2, {'body': (-up * 0.45, 0, -10), '@body': (0, -0.05 * u, 0.0), 'head': (up * 0.3, 0, 0), 'jaw': (jaw_open * 0.6, 0, 0)},
                           chain_pose('tail', nt, (-up / max(nt, 1) * 0.4, 0, 0)), P.get('pose', {}))
        F['attack2'] = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, -0.15 * u), 'FL': (0, -0.1 * u)}), {'body': (4, 0, 0), 'head': (6, 0, 0)}, P.get('pose', {}))
    F['pain'] = add(legs_at(info, QUAD_LEGS, shift={'FR': (0, 0.05 * u), 'FL': (0, 0.02 * u)}, z={'FL': 0.12 * u}, curl={'FL': 40}, spread=1.08),
                    {'@body': (0, 0.05 * u, -0.02 * u), 'body': (-4, 0, 6), 'head': (-14, 0, -14), 'jaw': (jaw_open * 0.8, 0, 0)}, necks_down(-6),
                    tail_wave(nt, 12, 2.0), P.get('pose', {}))
    # Death: staggers with the head up, the front legs fold, it rolls onto its side and lies still.
    fold_all = {'legFR': (40, 0, 0), 'kneeFR': (-80, 0, 0), 'wristFR': (60, 0, 0), 'legFL': (25, 0, 0), 'kneeFL': (-60, 0, 0), 'wristFL': (45, 0, 0),
                'legHR': (-35, 0, 0), 'kneeHR': (70, 0, 0), 'wristHR': (-40, 0, 0), 'legHL': (-20, 0, 0), 'kneeHL': (50, 0, 0), 'wristHL': (-30, 0, 0)}
    F['death0'] = add(planted, {'@body': (0, 0.04 * u, 0.0), 'body': (-5, 0, 0), 'head': (-18, 0, 0), 'jaw': (jaw_open, 0, 0)}, necks_down(-10),
                      chain_pose('tail', nt, (4, 0, 0)))
    F['death1'] = add(legs_at(info, ('HR', 'HL')), {'legFR': (60, 0, 0), 'kneeFR': (-120, 0, 0), 'wristFR': (80, 0, 0), 'legFL': (55, 0, 0), 'kneeFL': (-110, 0, 0),
                                                    'wristFL': (70, 0, 0), 'body': (14, 0, 0), '@body': (0, 0, -0.18 * u), 'head': (10, 0, 0), 'jaw': (jaw_open * 0.6, 0, 0)},
                      necks_down(6), chain_pose('tail', nt, (-2, 0, 2)), P.get('pose', {}))
    # 'head_up': how much of the body's roll the head takes back as it falls (big antlers would
    # otherwise dig into the ground and prop the body up off it).
    hu = P.get('head_up', 0.0)
    F['death2'] = add({'root': (0, 50, min(35, P.get('lie_yaw', 72))), '@body': (0, 0, -0.15 * u), 'head': (10, -50 * hu, 0), 'jaw': (jaw_open * 0.6, 0, 0)},
                      fold_all, necks_down(4),
                      chain_pose('tail', nt, (-2, 0, -1)), P.get('pose', {}))
    # 'lie_yaw': how far round the body lies; the longest animals lie more end-on, so the dead body
    # is not what makes their picture wide.
    lie = add({'root': (0, 88, P.get('lie_yaw', 72)), 'head': (8, -88 * hu, 0), 'show': ('pool',)}, fold_all, {f'neck{i}': (4, 0, 6) for i in range(nn)}, chain_pose('tail', nt, (0, 0, -2)),
              P.get('pose', {}))
    F['death3'] = add(lie, {'jaw': (jaw_open * 0.6, 0, 0)})
    F['death4'] = add(lie, {'jaw': (jaw_open * 0.3, 0, 0), 'head': (4, 0, 4)})
    graze = S.get('graze')
    if graze:
        if graze == 'high':  # browsing tree tops: the neck up, the head reaching
            g0 = add(planted, necks_down(-P.get('browse', 8)), {'head': (-10, 0, 0)})
        elif graze == 'trunk':  # the trunk pulls up grass and lifts it to the mouth
            g0 = add(planted, {'head': (4, 0, 0)})
        else:
            bend = head_low(rig, info, planted, [(f'neck{i}', 1.0) for i in range(nn)] + [('head', 0.6)], 0.04 * u)
            g0 = add(planted, necks_down(bend), {'head': (bend * 0.6, 0, 0)})
        F['graze0'] = add(g0, {'jaw': (2, 0, 0)}, tail_wave(nt, 3, 0.4), P.get('graze_pose', {}))
        F['graze1'] = add(g0, {'jaw': (16, 0, 0), 'head': (3, 0, 4)}, tail_wave(nt, 3, 1.6), P.get('graze_pose1', {}))
    return F


# --------------------------------------------------------------------- pterosaurs

WING_J = ('sh', 'el', 'wr', 'kn', 'f1', 'f2')


class Membrane:
    """A wing membrane rebuilt for every pose: from the body side and the ankle out to the tip of
    the wing finger, along the arm and finger bones."""

    def __init__(self, rig, side, m):
        self.side, self.name = side, 'membrane' + side
        self.ob = bpy.data.objects.new(self.name, bpy.data.meshes.new(self.name))
        M.COLL.objects.link(self.ob)
        self.ob.parent = rig.turn
        self.m = m
        rig.dynamic.append(self.name)
        rig.hooks.append(self.build)

    def build(self, rig, pose=None):
        bpy.context.view_layer.update()
        inv = rig.turn.matrix_world.inverted()
        s = self.side
        at = lambda jn: inv @ rig.joints[jn].matrix_world.translation  # noqa: E731
        lead = [at(j + s) for j in WING_J] + [at('tip' + s)]
        root, ankle = at('mroot' + s), at('ankleH' + s)
        acc = [0.0]
        for a, b in zip(lead[1:], lead[2:]):
            acc.append(acc[-1] + (b - a).length)
        trail = [root, ankle]
        tip = lead[-1]
        for i in range(2, len(lead) - 1):
            t = acc[i - 1] / max(acc[-1], 1e-6)
            base = ankle.lerp(tip, t)
            trail.append(base + (lead[i] - base) * 0.22 * math.sin(math.pi * t))
        trail.append(tip)
        verts = [tuple(v) for v in lead] + [tuple(v) for v in trail]
        n = len(lead)
        faces = []
        for i in range(n - 1):
            if i == n - 2:
                faces.append((i, i + 1, n + i))
            else:
                faces.append((i, i + 1, n + i + 1, n + i))
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(verts, [], faces)
        me.materials.append(self.m)
        old = self.ob.data
        self.ob.data = me
        bpy.data.meshes.remove(old)


def build_ptero(rig, S, C):
    """A pterosaur: small furry body, neck and big head, short or long tail, wings of skin from the
    long fourth finger back to the ankles. Sizes are in metres, times P['u']."""
    P = S['shape']
    u = P.get('u', 1.0)
    rig.unit = u
    j = rig.joint
    T = P['torso'] * u
    hw, hh = (v * u for v in P['girth'])
    body = j('body', rig.root, (0, 0, 0))
    chest = j('chest', body, (0, -T, 0.05 * hh))
    nsegs = [(L * u, up) for L, r0, r1, up in P['neck']]
    necks, at = bones(rig, 'neck', chest, (0, -0.1 * T, 0.2 * hh), nsegs, -1)
    total = sum(sg[1] for sg in nsegs)
    head = j('head', necks[-1], at, (-(P.get('head_pitch', 0) - total), 0, 0))
    skull(rig, head, P['head'], C, u)
    n, Lt, r0, ups = P['tail']
    tails, tip = bones(rig, 'tail', body, (0, 0.25 * T, 0.1 * hh), [(Lt * u / n, ups[i]) for i in range(n)], 1)
    tr_ = taper(n, r0 * u, 0.15 * r0 * u)
    nodes = [(f'tail{n - 1}', tip, tr_[n], tr_[n])]
    for i in range(n - 1, -1, -1):
        nodes.append((f'tail{i}', (0, 0, 0), tr_[i], tr_[i]))
    nodes += [('body', (0, 0.15 * T, 0), hw * 0.55, hh * 0.6), ('body', (0, -0.3 * T, -0.05 * hh), hw * 0.95, hh),
              ('chest', (0, 0.25 * T, 0), hw, hh * 1.05), ('chest', (0, 0.0, 0.1 * hh), hw * 0.75, hh * 0.8)]
    nr = [(r0_, r1_) for L, r0_, r1_, up in P['neck']]
    for i in range(len(necks)):
        nodes.append((f'neck{i}', (0, 0, 0), nr[i][0] * u, nr[i][0] * u))
    nodes.append(('head', (0, 0.02 * P['head']['L'] * u, 0), nr[-1][1] * u, nr[-1][1] * u * 1.1))
    rig.skin_nodes = nodes
    Skin(rig, 'skin', nodes, [C['main'], C['belly'], C['back'] if 'back' in S['col'] else C['main'], C['stripe']], belly=-0.3, sub=2)
    if P.get('vane'):
        w, ht = (v * u for v in P['vane'])
        plate(tails[-1], [(0, 0), (w * 0.5, ht * 0.5), (w, 0), (w * 0.5, -ht * 0.5)], 0.01 * u + ht * 0.03, C['wing'], loc=(0, Lt * u / n * 0.6, 0), name='vane')
    # Wings: shoulder, elbow, wrist, knuckle, two finger joints and the tip, straight out at rest.
    arm = P['arm']  # humerus, forearm, metacarpal, finger (three equal parts)
    ar = P.get('arm_r', 0.03) * u
    for side, sx in (('R', -1), ('L', 1)):
        p = j('sh' + side, chest, (sx * hw * 0.8, 0.1 * T, 0.45 * hh))
        Ls = [arm[0] * u, arm[1] * u, arm[2] * u] + [arm[3] * u / 3] * 3
        names = list(WING_J[1:]) + ['tip']
        radii = [ar * 1.3, ar * 1.0, ar * 0.8, ar * 0.6, ar * 0.45, ar * 0.3]
        ball(p, ar * 1.7, (0, 0, 0), m=C['main'], name='shoulder' + side)
        for k, (L, nm) in enumerate(zip(Ls, names)):
            rod(p, (0, 0, 0), (sx * L, 0, 0), radii[k], C['main'] if k < 3 else C['wingbone'], r2=radii[min(k + 1, 5)] if k < 5 else ar * 0.1, seg=7, name=f'bone{side}{k}')
            if k < 3:
                ball(p, radii[k] * 1.1, (sx * L, 0, 0), m=C['main'], name=f'jointball{side}{k}')
            if k == 2:  # the three small clawed fingers at the wrist
                for f in range(3):
                    rod(p, (sx * L, 0, 0), (sx * (L + ar * 2.2), -ar * (1.2 + f * 0.9), -ar * 0.6), ar * 0.25, C['claw'], r2=ar * 0.05, seg=5, name=f'hfinger{side}{f}')
            p = j(nm + side, p, (sx * L, 0, 0))
        j('mroot' + side, body, (sx * hw * 0.6, 0.1 * T, 0))
        Membrane(rig, side, C['wing'])
    # Legs, trailing behind in flight.
    l1, l2, l3 = (v * u for v in P['leg'])
    lr = P.get('leg_r', 0.025) * u
    for side, sx in (('R', -1), ('L', 1)):
        lg = j('legH' + side, body, (sx * hw * 0.55, 0.05 * T, -0.4 * hh), (75, 0, sx * -8))
        E.limb(lg, l1, lr * 1.4, lr, C['main'], 'thigh' + side)
        kn = j('kneeH' + side, lg, (0, 0, -l1), (10, 0, 0))
        E.limb(kn, l2, lr, lr * 0.7, C['main'], 'shin' + side)
        an = j('ankleH' + side, kn, (0, 0, -l2), (-60, 0, 0))
        for f in range(4):
            rod(an, (0, 0, 0), ((f - 1.5) * lr * 0.7, -l3, -lr * 0.5), lr * 0.35, C['main'], r2=lr * 0.2, seg=5, name=f'toe{side}{f}')
            rod(an, ((f - 1.5) * lr * 0.7, -l3, -lr * 0.5), ((f - 1.5) * lr * 0.8, -l3 - lr * 0.9, -lr * 1.1), lr * 0.2, C['claw'], r2=lr * 0.04, seg=5,
                name=f'tclaw{side}{f}')
    for fn in P.get('extras', ()):
        EXTRAS[fn[0]](rig, S, C, u, *fn[1:])
    span = 2 * (hw * 0.8 + sum(arm) * u)
    return {'u': u, 'h': u, 'scale': max(span * 0.35, 0.4), 'nneck': len(necks), 'ntail': len(tails),
            'stride': S['stats']['speed'] * 0.15 * 2 / K, 'span': span, 'paw_z': 0}


def wing(side, spec):
    """One wing's joints: spec is (up, sweep back) in degrees for shoulder, elbow, wrist, knuckle and
    the two finger joints."""
    sx = -1 if side == 'R' else 1
    return {f'{jn}{side}': (0, -sx * up, sx * sw) for jn, (up, sw) in zip(WING_J, spec)}


def wings(spec, spec_l=None):
    return add(wing('R', spec), wing('L', spec_l or spec))


GLIDE = [(6, -8), (0, 14), (0, -16), (2, 16), (-2, 5), (-3, 5)]
FOLDED = [(-4, 20), (-10, 115), (8, -150), (6, 160), (0, 8), (0, 6)]


def ptero_frames(S, info, rig):
    nt, nn = info['ntail'], info['nneck']
    legs_fly = {'legHR': (0, 0, 0), 'legHL': (0, 0, 0)}
    # Idle soars with the wings raised in a shallow V, so the flier still reads head-on.
    F = {'idle': add(wings([(22, -8), (2, 14), (-5, -16), (-6, 16), (-2, 5), (-3, 5)]), legs_fly, tail_wave(nt, 4, 0.8, axis=0), {'neck0': (-4, 0, 0), 'head': (4, 0, 0)})}
    flap = [
        ([(40, -4), (-4, 30), (-4, -30), (-6, 24), (-6, 4), (-6, 4)], -0.02),
        ([(12, -8), (0, 14), (0, -16), (6, 16), (6, 4), (6, 4)], 0.05),
        ([(-32, -6), (0, 12), (0, -14), (-6, 14), (8, 4), (10, 4)], 0.07),
        ([(6, 0), (-6, 40), (-4, -42), (-10, 32), (-8, 6), (-8, 6)], 0.02),
    ]
    for k, (spec, bob) in enumerate(flap):
        ph = math.tau * k / 4
        F[f'walk{k}'] = add(wings(spec), legs_fly, {'@body': (0, 0, bob * info['span'] * 0.25), 'neck0': (3 * math.cos(ph), 0, 0), 'head': (-3 * math.cos(ph), 0, 0)},
                            tail_wave(nt, 6, ph, axis=0))
    F['attack0'] = add(wings([(50, 10), (-4, 30), (-4, -30), (-10, 28), (-6, 6), (-6, 6)]), {'legHR': (-40, 0, 0), 'legHL': (-40, 0, 0), 'body': (-12, 0, 0)},
                       {'neck0': (-22, 0, 0), 'neck1': (14, 0, 0), 'head': (4, 0, 0), 'jaw': (32, 0, 0)})
    F['attack1'] = add(wings([(-6, 4), (0, 18), (0, -18), (2, 16), (4, 5), (4, 5)]), {'legHR': (-20, 0, 0), 'legHL': (-20, 0, 0), 'body': (10, 0, 0)},
                       {'neck0': (16, 0, 0), 'head': (10, 0, 0), 'jaw': (44, 0, 0)})
    F['attack2'] = add(wings([(-26, -4), (0, 12), (0, -14), (-6, 14), (6, 4), (8, 4)]), legs_fly, {'body': (6, 0, 0), 'neck0': (10, 0, 0), 'head': (8, 0, 0), 'jaw': (4, 0, 0)})
    F['pain'] = add(wing('R', [(50, 10), (-6, 50), (0, -50), (-10, 40), (-6, 8), (-6, 8)]), wing('L', [(-24, -6), (0, 10), (0, -10), (-6, 10), (6, 4), (8, 4)]),
                    legs_fly, {'body': (-8, 18, 0), 'neck0': (-24, 0, 10), 'head': (-18, 0, 10), 'jaw': (40, 0, 0)}, tail_wave(nt, 12, 2.0, axis=0))
    F['death0'] = add(wing('R', [(60, 10), (-8, 50), (6, -60), (-14, 50), (-8, 8), (-8, 8)]), wing('L', [(-20, 0), (-4, 30), (4, -30), (-8, 30), (4, 6), (6, 6)]),
                      {'root': (0, 30, 20), 'body': (8, 0, 0), 'legHR': (-50, 0, 0), 'legHL': (-40, 0, 0)},
                      {'neck0': (14, 0, 8), 'neck1': (10, 0, 6), 'head': (10, 0, 0), 'jaw': (34, 0, 0)})
    F['death1'] = add(wing('R', [(-6, 30), (-8, 70), (8, -90), (6, 90), (-4, 8), (-4, 8)]), wing('L', [(-12, 20), (-4, 50), (4, -60), (6, 60), (-2, 6), (-2, 6)]),
                      {'root': (0, 14, 16), 'body': (4, 0, 0), 'legHR': (10, 0, 20), 'legHL': (10, 0, -20)},
                      {f'neck{i}': (6, 0, 12) for i in range(nn)}, {'head': (6, 50, 6), 'jaw': (24, 0, 0)})
    sprawl = {'legHR': (30, 0, 30), 'legHL': (20, 0, -30)}
    F['death2'] = add(wing('R', [(-6, 20), (-6, 40), (6, -60), (4, 60), (-4, 6), (-4, 6)]), wing('L', [(-8, 10), (-4, 30), (4, -40), (6, 40), (-2, 6), (-2, 6)]), sprawl,
                      {'root': (0, 6, 20)}, {f'neck{i}': (8, 0, 18) for i in range(nn)}, {'head': (8, 70, 10), 'jaw': (22, 0, 0)})
    # Lying dead: belly on the ground, the wings spread flat (drooping wings would prop the body up
    # on their tips, off the ground and off its blood pool).
    lie = add(wing('R', [(0, 12), (0, 30), (2, -36), (2, 36), (-2, 6), (-1, 6)]), wing('L', [(0, 4), (0, 18), (2, -20), (2, 22), (-2, 4), (-1, 4)]), sprawl,
              {'root': (0, 0, 24)}, {f'neck{i}': (6, 0, 24) for i in range(nn)}, {'head': (6, 80, 14), 'show': ('pool',)})
    F['death3'] = add(lie, {'jaw': (20, 0, 0)})
    F['death4'] = add(lie, {'jaw': (8, 0, 0)})
    return F


# --------------------------------------------------------------------- swimmers


def fin_profile(kind, F):
    """A tail fin's side profile (y back, z up), F its height from tip to tip."""
    if kind == 'mosa':  # a fluke above the downturned tail tip
        return [[(-0.15 * F, 0.0), (0.25 * F, 0.6 * F), (0.45 * F, 0.62 * F), (0.3 * F, 0.2 * F), (0.5 * F, -0.05 * F), (0.0, -0.08 * F)]]
    if kind == 'ichthy':  # a crescent, the spine in the lower lobe
        return [[(-0.2 * F, 0.0), (0.35 * F, 0.5 * F), (0.5 * F, 0.48 * F), (0.15 * F, 0.0), (0.5 * F, -0.48 * F), (0.35 * F, -0.5 * F)]]
    if kind == 'shark':  # the upper lobe longer
        return [[(-0.25 * F, 0.0), (0.45 * F, 0.6 * F), (0.55 * F, 0.55 * F), (0.15 * F, 0.0), (0.35 * F, -0.3 * F), (0.22 * F, -0.32 * F)]]
    return [[(-0.15 * F, 0.0), (0.3 * F, 0.15 * F), (0.35 * F, 0.0), (0.3 * F, -0.15 * F)]]


def build_swim(rig, S, C):
    """A swimmer: a streamlined body from the tail tip to the head, a neck (long for plesiosaurs),
    four flippers (or fish fins), a tail fin and a fin on the back. Sizes in metres times P['u']."""
    P = S['shape']
    u = P.get('u', 1.0)
    rig.unit = u
    j = rig.joint
    T = P['torso'] * u
    body = j('body', rig.root, (0, 0, 0))
    chest = j('chest', body, (0, -T, 0))
    nsegs = [(L * u, up) for L, r0, r1, up in P['neck']]
    necks, at = bones(rig, 'neck', chest, (0, -0.05 * T, 0), nsegs, -1)
    total = sum(sg[1] for sg in nsegs)
    head = j('head', necks[-1], at, (-(P.get('head_pitch', 0) - total), 0, 0))
    skull(rig, head, P['head'], C, u)
    n, Lt, r0, ups = P['tail']
    tails, tip = bones(rig, 'tail', body, (0, 0.05 * T, 0), [(Lt * u / n, ups[i]) for i in range(n)], 1)
    tr_ = taper(n, r0 * u, P.get('tail_tip', 0.03) * u, P.get('tail_taper', 1.1))
    tf = P.get('tail_flat', 1.2)
    nodes = [(f'tail{n - 1}', tip, tr_[n], tr_[n] * tf)]
    for i in range(n - 1, -1, -1):
        nodes.append((f'tail{i}', (0, 0, 0), tr_[i], tr_[i] * tf))
    for f, hw, hh, zc in P['girth']:  # (0 at the hips .. 1 at the shoulders, half width, half height, centre)
        jn, y = ('body', -f * T) if f < 0.5 else ('chest', (1 - f) * T)
        nodes.append((jn, (0, y, zc * u), hw * u, hh * u))
    nr = [(r0_, r1_) for L, r0_, r1_, up in P['neck']]
    for i in range(len(necks)):
        nodes.append((f'neck{i}', (0, 0, 0), nr[i][0] * u, nr[i][0] * u * P.get('neck_flat', 1.0)))
    nodes.append(('head', (0, P.get('neck_end', 0.04) * P['head']['L'] * u, 0), nr[-1][1] * u, nr[-1][1] * u * P.get('neck_flat', 1.0)))
    rig.skin_nodes = nodes
    Skin(rig, 'skin', nodes, [C['main'], C['belly'], C['back'] if 'back' in S['col'] else C['main'], C['stripe']],
         stripes=P.get('stripes'), belly=P.get('belly', -0.2), back=P.get('back', 0.7), q=P.get('q', 2.1))
    # Flippers (or fins): a flat paddle swept back from a joint on each side.
    for key, par, nm0 in (('front', chest, 'F'), ('hind', body, 'H')):
        if not P.get(key):
            continue
        L, W, y, z, x = P[key]
        L, W = L * u, W * u
        for side, sx in (('R', -1), ('L', 1)):
            fj = j('fl' + nm0 + side, par, (sx * x * u, y * u, z * u))
            prof = [(-W * 0.45, 0.0), (-W * 0.55, L * 0.35), (-W * 0.15, L * 0.85), (W * 0.1, L), (W * 0.35, L * 0.75), (W * 0.45, L * 0.2), (W * 0.4, 0.0)]
            plate(fj, prof, max(W * 0.12, 0.01 * u), C['fin'], rot=(0, sx * 90, 0), name=f'flipper{nm0}{side}')
            ball(fj, 1, (sx * L * 0.12, 0, 0), scale=(L * 0.2, W * 0.5, W * 0.22), m=C['main'], name=f'flipperroot{nm0}{side}')
    if P.get('fluke'):
        kind, F = P['fluke']
        for k, prof in enumerate(fin_profile(kind, F * u)):
            plate(tails[-1], prof, max(F * u * 0.05, 0.01 * u), C['fin'], loc=(0, Lt * u / n * 0.55, 0), name=f'fluke{k}')
    if P.get('dorsal'):
        y, zb, L, H = (v * u for v in P['dorsal'])
        plate(body, [(y - L / 2, zb), (y + L / 2, zb), (y + L * 0.45, zb + H * 0.2), (y + L * 0.3, zb + H)], max(H * 0.08, 0.01 * u), C['fin'], name='dorsal')
    for fn in P.get('extras', ()):
        EXTRAS[fn[0]](rig, S, C, u, *fn[1:])
    length = T + Lt * u + sum(L for L, _ in nsegs) + P['head']['L'] * u
    return {'u': u, 'h': u, 'scale': max(length * 0.3, 0.4), 'nneck': len(necks), 'ntail': len(tails),
            'stride': S['stats']['speed'] * 0.2 * 2 / K, 'paw_z': 0}


def flippers(spec):
    """Flipper joints: spec {'F': (up, sweep back, pitch), 'H': ...}, both sides alike."""
    out = {}
    for nm0, (up, sw, pt) in spec.items():
        for side, sx in (('R', -1), ('L', 1)):
            out[f'fl{nm0}{side}'] = (pt, -sx * up, sx * sw)
    return out


def swim_frames(S, info, rig):
    P = S['shape']
    nt, nn = info['ntail'], info['nneck']
    stroke = P.get('stroke', 'tail')
    rest = {'F': (-12, 30, 0), 'H': (-14, 40, 0)}
    flip = lambda d: flippers({k: tuple(a + b for a, b in zip(rest[k], d.get(k, (0, 0, 0)))) for k in rest})  # noqa: E731
    body_wave = lambda amp, ph: add({'body': (0, 0, amp * 0.4 * math.sin(ph + 0.6)), 'chest': (0, 0, -amp * 0.3 * math.sin(ph + 0.3))},  # noqa: E731
                                    {f'neck{i}': (0, 0, -amp * 0.2 * math.sin(ph)) for i in range(nn)})
    amp_t = P.get('tail_swing', 12)
    F = {'idle': add(flip({}), tail_wave(nt, amp_t * 0.3, 0.8), body_wave(3, 0.8))}
    for k in range(4):
        ph = math.tau * k / 4
        if stroke == 'tail':
            F[f'walk{k}'] = add(flip({'F': (6 * math.sin(ph), 0, 0), 'H': (4 * math.sin(ph), 0, 0)}), tail_wave(nt, amp_t, ph, lag=0.7), body_wave(amp_t * 0.5, ph))
        else:  # plesiosaurs fly through the water on four flippers, the hind pair half a beat behind
            F[f'walk{k}'] = add(flip({'F': (32 * math.sin(ph), -8 * math.cos(ph), 18 * math.cos(ph)), 'H': (28 * math.sin(ph + math.pi), -8 * math.cos(ph + math.pi),
                                                                                                         18 * math.cos(ph + math.pi))}),
                                tail_wave(nt, amp_t * 0.4, ph), body_wave(3, ph), {'@body': (0, 0, 0.012 * info['u'] * math.sin(ph))})
    necks = lambda rot: {f'neck{i}': rot for i in range(nn)}  # noqa: E731
    F['attack0'] = add(flip({'F': (20, -10, 0)}), necks((-10 / max(nn, 1), 0, 6 / max(nn, 1))), {'head': (-12, 0, 0), 'jaw': (P.get('jaw_open', 40), 0, 0)},
                       tail_wave(nt, amp_t * 0.6, 1.2), body_wave(6, 1.2))
    F['attack1'] = add(flip({'F': (-10, 16, 0), 'H': (-6, 10, 0)}), necks((10 / max(nn, 1), 0, -4 / max(nn, 1))),
                       {'@body': (0, -0.08 * info['scale'], 0), 'head': (10, 0, 0), 'jaw': (P.get('jaw_open', 40) * 1.1, 0, 0)}, tail_wave(nt, amp_t, 2.6), body_wave(8, 2.6))
    F['attack2'] = add(flip({}), necks((6 / max(nn, 1), 0, -10 / max(nn, 1))), {'head': (8, 0, -14), 'jaw': (3, 0, 0)}, tail_wave(nt, amp_t * 0.8, 4.0), body_wave(8, 4.0))
    F['pain'] = add(flip({'F': (24, -16, 20), 'H': (18, -10, 20)}), necks((-8 / max(nn, 1), 0, 14 / max(nn, 1))), {'head': (-14, 0, 12), 'jaw': (P.get('jaw_open', 40) * 0.8, 0, 0)},
                    chain_pose('tail', nt, (0, 0, 10)), {'body': (0, 0, 10), 'chest': (0, 0, 8)})
    F['death0'] = add(flip({'F': (30, -20, 30), 'H': (24, -20, 30)}), necks((-6 / max(nn, 1), 0, 18 / max(nn, 1))), {'head': (-16, 0, 16), 'jaw': (P.get('jaw_open', 40), 0, 0)},
                      chain_pose('tail', nt, (0, 0, -14)), {'body': (0, 0, -12), 'chest': (0, 0, 10), 'root': (0, 40, 30)})
    limp = flip({'F': (-30, 20, -10), 'H': (-30, 20, -10)})
    F['death1'] = add(limp, necks((0, 0, 10 / max(nn, 1))), {'head': (6, 0, 10), 'jaw': (24, 0, 0), 'root': (0, 100, 60)}, chain_pose('tail', nt, (0, 0, 6)))
    F['death2'] = add(limp, necks((0, 0, 14 / max(nn, 1))), {'head': (6, 0, 12), 'jaw': (22, 0, 0), 'root': (0, 150, 70)}, chain_pose('tail', nt, (0, 0, 5)))
    lie = add(limp, necks((0, 0, 16 / max(nn, 1))), {'head': (4, 0, 12), 'root': (0, 178, 72)}, chain_pose('tail', nt, (0, 0, 4)))
    F['death3'] = add(lie, {'jaw': (20, 0, 0)})
    F['death4'] = add(lie, {'jaw': (10, 0, 0)})
    return F


# --------------------------------------------------------------------- scene


def lights(s):
    """The enemies' three lights, moved out and brightened for a creature `s` times a person's size."""
    def area(name, loc, power, size, color=(1, 1, 1)):
        light = bpy.data.lights.new(name, 'AREA')
        light.energy = power * s * s
        light.size = size * s
        light.color = color
        ob = bpy.data.objects.new(name, light)
        M.COLL.objects.link(ob)
        ob.location = Vector(loc) * s
        ob.rotation_euler = (Vector((0, 0, 0.8 * s)) - Vector(loc) * s).to_track_quat('-Z', 'Y').to_euler()
    area('key', (-2.6, -3.4, 3.6), 340, 2.5, (1.0, 0.95, 0.88))
    area('fill', (3.2, -2.0, 1.6), 70, 3.0, (0.8, 0.86, 1.0))
    area('rim', (1.2, 3.6, 2.8), 220, 2.0)
    area('bounce', (0.4, -1.0, -2.6), 28, 4.0, (1.0, 0.92, 0.82))  # light off the ground, for undersides and wings


def margin_px(elev):
    return 1.5 + 7 * math.sin(R(elev)) * (elev > ELEV)


def camera(ortho, elev, dist):
    cam = bpy.data.cameras.new('dino')
    cam.type = 'ORTHO'
    cam.ortho_scale = ortho
    cam.clip_start = 0.05
    cam.clip_end = dist * 3
    ob = bpy.data.objects.new('dino', cam)
    M.COLL.objects.link(ob)
    e = R(elev)
    margin = ortho * margin_px(elev) / 64
    target = Vector((0, 0, (ortho / 2 - margin) / math.cos(e)))
    look = Vector((0, math.cos(e), -math.sin(e)))
    ob.location = target - look * dist
    ob.rotation_euler = look.to_track_quat('-Z', 'Y').to_euler()
    return ob


class Geo:
    """The creature's mesh points, read once, placed in the world for each pose."""

    def __init__(self, rig):
        self.rig = rig
        self.cache = {}

    def points(self):
        out = []
        for o in self.rig.turn.children_recursive:
            if o.type != 'MESH' or o.hide_render:
                continue
            co = self.cache.get(o.name)
            if co is None or o.name in self.rig.dynamic:
                me = o.data
                co = np.empty(len(me.vertices) * 3)
                me.vertices.foreach_get('co', co)
                co = co.reshape(-1, 3)
                self.cache[o.name] = co
            mw = np.array(o.matrix_world)
            out.append(co @ mw[:3, :3].T + mw[:3, 3])
        return np.concatenate(out)


PLANS = {}


def centre(rig, info, pose=None):
    """Move the body so the middle of its length (head to tail) is on the spot it stands on: the
    game's collision circle and the picture both centre there. Measured in the creature's own
    standing pose (a curled tail makes it shorter)."""
    rig.apply(pose or {})  # builds the skin (it is made by the pose hooks)
    pts = Geo(rig).points()
    dy = -(pts[:, 1].min() + pts[:, 1].max()) / 2
    shift = empty('shift', rig.turn, (0, dy, 0))
    rig.root.parent = shift
    info['dy'] = dy
    info['length'] = pts[:, 1].max() - pts[:, 1].min()
    bpy.context.view_layer.update()


def place(rig, geo, fname, pose, angle, fixed=None):
    """Pose the creature for one picture: turned to the view angle, standing on the ground (or held
    at a fixed height), a fallen body centred on its spot. Returns its points."""
    rig.turn.location = (0, 0, 0)
    rig.turn.rotation_euler = Euler((0, 0, R(angle)), 'XYZ')
    rig.label = f'{fname} {angle}'
    rig.apply(pose)
    pts = geo.points()
    if fixed is not None and not fname.startswith('death'):
        rig.turn.location.z = fixed
    else:
        rig.turn.location.z = -pts[:, 2].min()
    if fname.startswith('death'):
        # A falling body is centred on its spot, across and in depth. One lying on the ground, seen
        # from higher up, has its nearest point on the spot, so none of it drops below the
        # picture's ground line (a long body lying end-on reaches back up the picture instead).
        rig.turn.location.x = -(pts[:, 0].min() + pts[:, 0].max()) / 2
        if DEATH_ELEV.get(fname, ELEV) > ELEV:
            rig.turn.location.y = -pts[:, 1].min()
        else:
            rig.turn.location.y = -(pts[:, 1].min() + pts[:, 1].max()) / 2
    bpy.context.view_layer.update()
    return geo.points()


def views(fname):
    return ANGLES if (fname == 'idle' or fname.startswith(('walk', 'graze'))) else (0,)


def render_creature(cid):
    S = SP[cid]
    M.clear_scene()
    rig = _rig_class()()
    C = materials(cid, S['col'])
    plan = PLANS[S['plan']]
    info = plan['build'](rig, S, C)
    centre(rig, info, S['shape'].get('pose'))
    frames = plan['frames'](S, info, rig)
    s = info['scale']
    geo = Geo(rig)
    # The lights stand off far enough that a long neck or tail never passes close to one (which
    # would wash it out): at least a third of the animal's length away, scaled to keep the light.
    rest = geo.points()
    lights(max(s, 0.34 * float(np.ptp(rest[:, 1]))))
    # Fliers and swimmers keep one height in every picture (else they would bob as wings and
    # flippers stroke); walkers stand on the ground.
    fixed = None
    if S.get('moves') in ('fly', 'swim'):
        low = []
        for fname, pose in frames.items():
            if fname.startswith('death'):
                continue
            for a in views(fname):
                rig.turn.location = (0, 0, 0)
                rig.turn.rotation_euler = Euler((0, 0, R(a)), 'XYZ')
                rig.apply(pose)
                low.append(geo.points()[:, 2].min())
        fixed = -min(low)
    # Size the picture so every frame fits.
    need = 0.0
    idle_h = 0.0
    worst = ''
    for fname, pose in frames.items():
        e = R(DEATH_ELEV.get(fname, ELEV))
        g = margin_px(DEATH_ELEV.get(fname, ELEV)) / 64
        for a in views(fname):
            p = place(rig, geo, fname, pose, a, fixed)
            u = np.abs(p[:, 0]).max()
            v = p[:, 1] * math.sin(e) + p[:, 2] * math.cos(e)
            this = max(2 * u / 0.94, v.max() / (1 - g - 0.03))
            if this > need:
                need, worst = this, f'{fname} r{a} (width {2 * u:.2f} m, height {v.max():.2f} m)'
            if fname == 'idle':
                idle_h = max(idle_h, p[:, 2].max())
    ortho = need
    size_units = round(ortho * K, 2)
    if size_units > MAX_SIZE:
        # The game draws no picture wider than 8 map units (17.5 m): the biggest animals are
        # built a little smaller than life to fit.
        f = MAX_SIZE / size_units * 0.99
        P = S['shape']
        P['u' if 'u' in P else 'hip'] *= f
        S['fit'] = round(S.get('fit', 1.0) * f, 3)
        print(f'DINO {cid}: {size_units} units is too big; rebuilt at {S["fit"]} of life size', flush=True)
        return render_creature(cid)
    ortho = size_units / K
    tiles = S.get('tiles') or (1 if size_units <= 1.6 else 2 if size_units <= 5.2 else 3)
    M.scene.render.resolution_x = PX * tiles
    M.scene.render.resolution_y = PX * tiles
    dist = ortho * 2 + 10
    cams = {}
    pool = empty('pool')
    pr = info.get('pool', 0.3 * s)
    cyl(pool, pr, 0.004 * s, (0, 0, 0.002 * s), m=mat(f'pool_{cid}', S.get('pool_col', (0.14, 0.012, 0.01)), 0.0, 0.45), seg=24, name='pool_disc', axis='Z')
    pool.scale = (1.3, 0.65, 1)
    names = []
    for fname, pose in frames.items():
        for k, a in enumerate(views(fname)):
            name = f'{fname}_r{k}' if len(views(fname)) > 1 else fname
            names.append(name)
            if ONLY_FRAMES and name not in ONLY_FRAMES:
                continue
            place(rig, geo, fname, pose, a, fixed)
            elev = DEATH_ELEV.get(fname, ELEV)
            if elev not in cams:
                cams[elev] = camera(ortho, elev, dist)
            M.scene.camera = cams[elev]
            show_pool = 'pool' in pose.get('show', ()) and S.get('moves') != 'swim'
            for o in [pool, *pool.children_recursive]:
                o.hide_render = not show_pool
            if show_pool:
                c = rig.joints['body'].matrix_world.translation
                pool.location = (c.x, c.y, 0)
            M.render(os.path.join(OUT, f'dino_{cid}_{name}.png'))
    print(f'DINO {cid}: biggest frame {worst}', flush=True)
    print(f'DINO {cid}: size {size_units} units, tiles {tiles}, {len(names)} frames, height {idle_h:.2f} m', flush=True)
    return {'size': size_units, 'tiles': tiles, 'frames': names, 'height': round(idle_h / ortho, 3), 'metres': round(idle_h, 2),
            'stride': round(info['stride'] / 2 * K, 3), 'length': round(info.get('length', 0), 2), 'fit': S.get('fit', 1.0)}


def blender_main():
    PLANS.update({
        'theropod': {'build': build_theropod, 'frames': theropod_frames},
    })
    for name in ('quad', 'ptero', 'swim'):
        if f'build_{name}' in globals() and f'{name}_frames' in globals():
            PLANS[name] = {'build': globals()[f'build_{name}'], 'frames': globals()[f'{name}_frames']}
    os.makedirs(OUT, exist_ok=True)
    meta_path = os.path.join(OUT, 'dinos.json')
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    want = ONLY or ['all']
    ids = [cid for cid in SP if 'all' in want or cid in want or SP[cid]['pack'] in want]
    for cid in ids:
        try:
            info = render_creature(cid)
        except Exception:  # noqa: BLE001  one broken creature must not stop the rest
            import traceback
            traceback.print_exc()
            print(f'DINO {cid}: FAILED', flush=True)
            continue
        if ONLY_FRAMES and cid in meta:
            continue  # a test render of a few frames: keep the full list
        meta[cid] = info
        with open(meta_path, 'w') as f:
            json.dump(meta, f, indent=1)
    print('DINOS DONE', OUT)


# ===================================================================== sheets (plain Python)

COLS = 8


def sheet_main(args):
    import numpy as np
    from PIL import Image, ImageDraw

    meta = json.loads((OUT_DIR / 'dinos.json').read_text())
    ids = [a for a in args if not a.startswith('--')]
    ids = [c for c in SP if c in meta and (not ids or c in ids or SP[c]['pack'] in ids)]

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

    def figure_sheet(cid, info):
        """The frames of one creature in one sheet, as tools/art/sprites.py makes the enemies'."""
        names = info['frames']
        cell = 64 * info['tiles']
        smalls = []
        for name in names:
            src = Image.open(OUT_DIR / f'dino_{cid}_{name}.png').convert('RGBA')
            smalls.append(harden(src.resize((cell, cell), Image.Resampling.BOX)))
        strip = Image.new('RGBA', (cell * len(smalls), cell))
        for k, im in enumerate(smalls):
            strip.paste(im, (k * cell, 0))
        vis = np.array(strip)[:, :, 3] > 0
        which = accent_split(strip)
        palettes = []
        for g, n in enumerate((12, 40)):
            px = np.array(strip)[:, :, :3][vis & (which == g)]
            palettes.append(Image.fromarray(px.reshape(1, -1, 3).astype(np.uint8), 'RGB').quantize(colors=n, method=Image.Quantize.MEDIANCUT) if len(px) else None)
        rows = math.ceil(len(names) / COLS)
        atlas = Image.new('RGBA', (COLS * cell, rows * cell), (0, 0, 0, 0))
        frames = []
        for k, im in enumerate(smalls):
            a = im.getchannel('A')
            w = accent_split(im)
            q = np.zeros((cell, cell, 4), np.uint8)
            for g, pal in enumerate(palettes):
                if pal is not None:
                    part = np.array(im.convert('RGB').quantize(palette=pal, dither=Image.Dither.NONE).convert('RGBA'))
                    q[w == g] = part[w == g]
            q = Image.fromarray(q)
            q.putalpha(a)
            arr = np.array(q)
            arr[arr[:, :, 3] == 0, :3] = 0
            frame = outline(Image.fromarray(arr))
            atlas.paste(frame, ((k % COLS) * cell, (k // COLS) * cell))
            frames.append(frame)
        return atlas, frames

    packs = {}
    reviews = []
    for cid in ids:
        info = meta[cid]
        missing = [n for n in info['frames'] if not (OUT_DIR / f'dino_{cid}_{n}.png').exists()]
        if missing:
            print(f'{cid}: missing renders {missing[:4]}…; skipped')
            continue
        atlas, frames = figure_sheet(cid, info)
        S = SP[cid]
        pack_file, family = PACKS[S['pack']]
        d = CREATURES / pack_file
        d.mkdir(parents=True, exist_ok=True)
        atlas.save(d / f'{cid}.png', optimize=True)
        packs.setdefault(pack_file, {})[cid] = entry(cid, info)
        reviews.append((cid, info, frames))
    # Merge with what is already in each pack (other creatures of the pack rendered before).
    for pack_file, entries in packs.items():
        path = CREATURES / f'{pack_file}.json'
        old = json.loads(path.read_text())['creatures'] if path.exists() else {}
        old.update(entries)
        ordered = {c: old[c] for c in SP if c in old}
        path.write_text(json.dumps({'pack': pack_file, 'creatures': ordered}, indent=1) + '\n', newline='\n')
    for cid, info, frames in reviews:
        review_sheet(cid, info, frames)
    print('SHEETS DONE', len(reviews))


def review_sheet(cid, info, frames):
    """Every frame of one creature on grey, 2x for small ones, with the frame names."""
    from PIL import Image, ImageDraw
    cell = 64 * info['tiles']
    z = 2 if info['tiles'] == 1 else 1
    c = cell * z
    cols = 8
    rows = math.ceil(len(frames) / cols)
    sheet = Image.new('RGB', (cols * (c + 6) + 6, rows * (c + 18) + 24), (120, 120, 116))
    dr = ImageDraw.Draw(sheet)
    dr.text((6, 4), f"{cid}: {SP[cid]['name']}  size {info['size']} u, tiles {info['tiles']}, {info['metres']} m tall", fill=(0, 0, 0))
    for k, (name, im) in enumerate(zip(info['frames'], frames)):
        x = 6 + (k % cols) * (c + 6)
        y = 22 + (k // cols) * (c + 18)
        big = im.resize((c, c), Image.Resampling.NEAREST)
        dr.rectangle([x - 1, y - 1, x + c, y + c], outline=(100, 100, 96))
        sheet.paste(big, (x, y), big)
        dr.text((x + 2, y + c + 3), name, fill=(20, 20, 20))
    sheet.save(OUT_DIR / f'review_{cid}.png')


ATTACKS = {
    # style: list of (kind, steps, minRange, extra reach beyond the bodies, cooldown)
    'roar_bite': [('melee', [('attack0', 0.5), ('attack1', 0.14, True), ('attack2', 0.3)], 0, 0.55, 1.1)],
    'raptor': [('melee', [('attack2', 0.14, True), ('attack0', 0.2)], 0, 0.35, 0.5),
               ('leap', [('attack0', 0.3), ('attack1', 0.42, True), ('attack2', 0.3)], 1.2, 3.6, 1.4)],
    'peck': [('melee', [('attack0', 0.3), ('attack1', 0.14, True), ('attack2', 0.25)], 0, 0.45, 0.9)],
    'claw': [('melee', [('attack0', 0.4), ('attack1', 0.16, True), ('attack2', 0.3)], 0, 0.6, 1.1)],
    'headbutt': [('melee', [('attack0', 0.35), ('attack1', 0.16, True), ('attack2', 0.3)], 0, 0.35, 1.0)],
    'gore': [('melee', [('attack0', 0.4), ('attack1', 0.16, True), ('attack2', 0.3)], 0, 0.5, 1.2)],
    'butt': [('melee', [('attack0', 0.4), ('attack1', 0.16, True), ('attack2', 0.3)], 0, 0.4, 1.2)],
    'tail': [('melee', [('attack0', 0.35), ('attack1', 0.16, True), ('attack2', 0.35)], 0, 0.9, 1.3)],
    'stomp': [('melee', [('attack0', 0.5), ('attack1', 0.18, True), ('attack2', 0.4)], 0, 0.4, 1.6)],
    'tusk': [('melee', [('attack0', 0.45), ('attack1', 0.16, True), ('attack2', 0.35)], 0, 0.6, 1.4)],
    'bite': [('melee', [('attack0', 0.25), ('attack1', 0.14, True), ('attack2', 0.25)], 0, 0.3, 0.8)],
    'pounce': [('melee', [('attack0', 0.25), ('attack1', 0.14, True), ('attack2', 0.25)], 0, 0.3, 0.8),
               ('leap', [('attack0', 0.3), ('attack1', 0.4, True), ('attack2', 0.3)], 1.2, 3.4, 1.6)],
    'maul': [('melee', [('attack0', 0.4), ('attack1', 0.16, True), ('attack2', 0.3)], 0, 0.4, 1.1)],
    'kick': [('melee', [('attack0', 0.35), ('attack1', 0.14, True), ('attack2', 0.3)], 0, 0.4, 1.0)],
    'rear': [('melee', [('attack0', 0.45), ('attack1', 0.16, True), ('attack2', 0.35)], 0, 0.4, 1.4)],
    'swoop': [('melee', [('attack0', 0.3), ('attack1', 0.16, True), ('attack2', 0.3)], 0, 0.45, 1.1)],
    'swim_bite': [('melee', [('attack0', 0.3), ('attack1', 0.15, True), ('attack2', 0.3)], 0, 0.5, 1.0)],
}


def entry(cid, info):
    """The creature's entry in its pack file."""
    S = SP[cid]
    r = round(S['radius'] * info.get('fit', 1.0), 2)  # the biggest are drawn smaller than life (see MAX_SIZE)
    attacks = []
    for kind, steps, lo, reach, cool in ATTACKS[S['attack']]:
        st = [{'frame': f, 'time': t, **({'act': True} if len(x) > 2 else {})} for x in steps for f, t in [x[:2]]]
        hi = reach if kind == 'leap' else round(r + PLAYER_RADIUS + reach, 2)
        a = {'kind': kind, 'steps': st, 'minRange': lo, 'maxRange': hi, 'cooldown': cool}
        attacks.append(a)
    tiles = info['tiles']
    sheet = {'file': f'{cid}.png', 'cols': COLS, 'tiles': tiles, 'size': info['size'], 'height': info['height'], 'frames': info['frames'],
             'ground': [round(1.5 + 7 * math.sin(math.radians(DEATH_ELEV[n])), 2) if n in DEATH_ELEV else 1.5 for n in info['frames']]}
    d = {'radius': r, 'height': round(info['metres'] * K * STEPS, 1), 'stride': info['stride'], 'painChance': S.get('pain', 0.3),
         'keepAway': 0, 'blood': S.get('blood', 'blood'), 'attacks': attacks}
    if S.get('moves') == 'swim' or S.get('swims'):
        d['swims'] = True
    out = {'name': S['name'], 'group': 'dinosaurs', 'family': S['family'], 'tags': S['tags'], 'packs': S.get('packs', ['prehistoric']),
           'sheet': sheet, 'def': d, 'stats': S['stats'], 'temper': S['temper'], 'moves': S.get('moves', 'walk')}
    if S.get('moves') == 'fly':
        out['fly'] = {'height': S.get('fly_height', 10)}
    out.update({'voice': {'preset': S['voice'], 'pitch': S.get('pitch', 1.0)}, 'boss': S.get('boss', False), 'notes': S['notes']})
    return out


def quick_main(args):
    """A look at whatever renders exist for some creatures (no sheets written): each picture made
    small and hard-edged as in the game, shown 2x (or 1x for big ones), raw render size noted."""
    import numpy as np
    from PIL import Image, ImageDraw
    meta = json.loads((OUT_DIR / 'dinos.json').read_text()) if (OUT_DIR / 'dinos.json').exists() else {}
    ids = [a for a in args if not a.startswith('--') and '=' not in a]
    frames = next((a.split('=', 1)[1].split(',') for a in args if a.startswith('frames=')), None)
    out = next((a.split('=', 1)[1] for a in args if a.startswith('out=')), 'quick.png')
    tiles_px = []
    for cid in ids:
        files = sorted(OUT_DIR.glob(f'dino_{cid}_*.png'), key=lambda f: f.stat().st_mtime)
        names = [f.stem[len(f'dino_{cid}_'):] for f in files]
        order = meta.get(cid, {}).get('frames', names)
        names = [n for n in order if n in names and (not frames or n in frames)]
        for n in names:
            src = Image.open(OUT_DIR / f'dino_{cid}_{n}.png').convert('RGBA')
            t = max(1, src.width // 256)
            cell = 64 * t
            im = src.resize((cell, cell), Image.Resampling.BOX)
            a = np.array(im.getchannel('A'))
            im = im.convert('RGB').quantize(colors=48, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGBA')
            im.putalpha(Image.fromarray(((a >= 100) * 255).astype(np.uint8)))
            z = 2 if t == 1 else 1
            tiles_px.append((f'{cid} {n}', im.resize((cell * z, cell * z), Image.Resampling.NEAREST)))
    if not tiles_px:
        print('nothing to show')
        return
    c = max(im.width for _, im in tiles_px)
    cols = max(1, min(len(tiles_px), int(1600 // (c + 6))))
    rows = math.ceil(len(tiles_px) / cols)
    sheet = Image.new('RGB', (cols * (c + 6) + 6, rows * (c + 16) + 6), (120, 120, 116))
    dr = ImageDraw.Draw(sheet)
    for k, (label, im) in enumerate(tiles_px):
        x, y = 6 + (k % cols) * (c + 6), 6 + (k // cols) * (c + 16)
        dr.rectangle([x - 1, y - 1, x + c, y + c], outline=(100, 100, 96))
        sheet.paste(im, (x, y + c - im.height), im)
        dr.text((x + 2, y + c + 2), label, fill=(15, 15, 15))
    sheet.save(OUT_DIR / out)
    print('saved', OUT_DIR / out)


# ===================================================================== catalog claims

CAT = 'Dinosaurs and prehistoric creatures'
CLAIMS = {  # catalog entry: (creature ids, note when it is a close stand-in)
    'Tyrannosaurus rex': (['trex'], ''), 'Velociraptor': (['velociraptor'], ''), 'Deinonychus': (['deinonychus'], ''), 'Utahraptor': (['utahraptor'], ''),
    'Allosaurus': (['allosaurus'], ''), 'Spinosaurus': (['spinosaurus'], ''), 'Carnotaurus': (['carnotaurus'], ''), 'Dilophosaurus': (['dilophosaurus'], ''),
    'Ceratosaurus': (['ceratosaurus'], ''), 'Giganotosaurus': (['giganotosaurus'], ''), 'Albertosaurus': (['albertosaurus'], ''),
    'Acrocanthosaurus': (['acrocanthosaurus'], ''), 'Baryonyx': (['baryonyx'], ''), 'Suchomimus': (['suchomimus'], ''), 'Compsognathus': (['compsognathus'], ''),
    'Oviraptor': (['oviraptor'], ''), 'Gallimimus': (['gallimimus'], ''), 'Therizinosaurus': (['therizinosaurus'], ''), 'Megalosaurus': (['megalosaurus'], ''),
    'Mapusaurus': (['giganotosaurus'], 'Mapusaurus is a near twin of Giganotosaurus (same family, size and build); the Giganotosaurus stands in.'),
    'Other theropods': (['allosaurus', 'giganotosaurus', 'albertosaurus', 'carnotaurus', 'ceratosaurus', 'dilophosaurus', 'baryonyx', 'suchomimus',
                         'acrocanthosaurus', 'megalosaurus', 'utahraptor', 'compsognathus', 'oviraptor', 'gallimimus', 'therizinosaurus'], 'The whole theropod set.'),
    'Triceratops': (['triceratops'], ''), 'Stegosaurus': (['stegosaurus'], ''), 'Ankylosaurus': (['ankylosaurus'], ''), 'Brachiosaurus': (['brachiosaurus'], ''),
    'Diplodocus': (['diplodocus'], ''), 'Apatosaurus': (['apatosaurus'], ''),
    'Brontosaurus': (['apatosaurus'], 'Brontosaurus and Apatosaurus are near-identical apatosaurines; the Apatosaurus stands in.'),
    'Parasaurolophus': (['parasaurolophus'], ''), 'Iguanodon': (['iguanodon'], ''), 'Pachycephalosaurus': (['pachycephalosaurus'], ''),
    'Styracosaurus': (['styracosaurus'], ''), 'Corythosaurus': (['corythosaurus'], ''), 'Edmontosaurus': (['edmontosaurus'], ''), 'Centrosaurus': (['centrosaurus'], ''),
    'Kentrosaurus': (['kentrosaurus'], ''),
    'Euoplocephalus': (['ankylosaurus'], 'Euoplocephalus is a close ankylosaurid relative of the same build (armour, tail club); the Ankylosaurus stands in.'),
    'Maiasaura': (['maiasaura'], ''), 'Plateosaurus': (['plateosaurus'], ''), 'Camarasaurus': (['camarasaurus'], ''), 'Argentinosaurus': (['argentinosaurus'], ''),
    'Other herbivores': (['styracosaurus', 'centrosaurus', 'kentrosaurus', 'corythosaurus', 'edmontosaurus', 'maiasaura', 'pachycephalosaurus', 'plateosaurus',
                          'camarasaurus', 'argentinosaurus'], 'The rest of the herbivore set.'),
    'Pteranodon': (['pteranodon'], ''), 'Quetzalcoatlus': (['quetzalcoatlus'], ''), 'Dimorphodon': (['dimorphodon'], ''), 'Rhamphorhynchus': (['rhamphorhynchus'], ''),
    'Pterodactylus': (['pterodactylus'], ''), 'Mosasaurus': (['mosasaurus'], ''), 'Plesiosaurus': (['plesiosaurus'], ''), 'Liopleurodon': (['liopleurodon'], ''),
    'Ichthyosaurus': (['ichthyosaurus'], ''), 'Elasmosaurus': (['elasmosaurus'], ''), 'Kronosaurus': (['kronosaurus'], ''), 'Dunkleosteus': (['dunkleosteus'], ''),
    'Other pterosaurs': (['dimorphodon', 'rhamphorhynchus', 'pterodactylus', 'quetzalcoatlus'], 'The pterosaur set.'),
    'Other prehistoric marine reptiles': (['elasmosaurus', 'liopleurodon', 'kronosaurus', 'ichthyosaurus'], 'The marine reptile set.'),
    'Woolly mammoth': (['woolly_mammoth'], ''), 'Mastodon': (['mastodon'], ''), 'Woolly rhinoceros': (['woolly_rhino'], ''),
    'Saber-toothed cat/Smilodon': (['smilodon'], ''), 'Dire wolf': (['dire_wolf'], ''), 'Giant ground sloth/Megatherium': (['ground_sloth'], ''),
    'Megaloceros': (['megaloceros'], ''), 'Cave bear': (['cave_bear'], ''), 'Short-faced bear': (['short_faced_bear'], ''), 'Glyptodon': (['glyptodon'], ''),
    'Andrewsarchus': (['andrewsarchus'], ''), 'Paraceratherium': (['paraceratherium'], ''), 'Terror bird': (['terror_bird'], ''), 'Giant beaver': (['giant_beaver'], ''),
    'Prehistoric horse': (['hipparion'], 'A three-toed Hipparion-type horse.'),
    'Ancient crocodilians': (['deinosuchus'], 'Deinosuchus, the giant Cretaceous alligator (walks, and swims in deep water).'),
    'Doedicurus': (['doedicurus'], ''), 'Macrauchenia': (['macrauchenia'], ''), 'Cave hyena': (['cave_hyena'], ''),
    'Irish elk': (['megaloceros'], 'The Irish elk is Megaloceros; same creature as the Megaloceros entry.'),
    'Giant bear': (['short_faced_bear', 'cave_bear'], 'The short-faced bear (the biggest) and the cave bear.'),
    'Other prehistoric megafauna': (['glyptodon', 'doedicurus', 'andrewsarchus', 'paraceratherium', 'giant_beaver', 'macrauchenia', 'cave_hyena', 'hipparion',
                                    'deinosuchus', 'terror_bird'], 'The rest of the megafauna set.'),
}


def claims_main(args):
    """docs/catalog/claims/dinos.json: each catalog entry with the creatures that cover it. Only
    creatures whose sheets are made and reviewed (named in `reviewed`) are claimed."""
    review = json.loads((OUT_DIR / 'reviewed.json').read_text()) if (OUT_DIR / 'reviewed.json').exists() else {}
    cat = json.loads((ROOT / 'docs' / 'catalog' / 'catalog.json').read_text(encoding='utf-8'))
    out = []
    for e in cat['entries']:
        if e.get('cat') != CAT:
            continue
        ids, note = CLAIMS.get(e['name'], ([], ''))
        have = [c for c in ids if c in review and (CREATURES / PACKS[SP[c]['pack']][0] / f'{c}.png').exists()]
        if not have:
            continue
        passes = sorted({review[c] for c in have})
        packs = sorted({PACKS[SP[c]['pack']][0] for c in have})
        text = (note + ' ' if note else '') + f"{', '.join(packs)} pack; made by tools/art/dinos.py; checked on review pass {', '.join(map(str, passes))} (review sheets, {TODAY})."
        out.append({'name': e['name'], 'cat': CAT, 'sub': e['sub'], 'covers': [f'creature:{c}' for c in have], 'notes': text})
    path = ROOT / 'docs' / 'catalog' / 'claims' / 'dinos.json'
    path.write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    print('claims', len(out), 'of', sum(1 for e in cat['entries'] if e.get('cat') == CAT))


TODAY = '2026-12-06'


if IN_BLENDER:
    blender_main()
elif __name__ == '__main__':
    if '--quick' in sys.argv:
        quick_main(sys.argv[1:])
    elif '--claims' in sys.argv:
        claims_main(sys.argv[1:])
    else:
        sheet_main(sys.argv[1:])
