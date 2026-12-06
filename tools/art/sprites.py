#!/usr/bin/env python3
"""
Turns the Blender renders from tools/art/models.py into the game's pixel-art
sprites, and paints the effect sprites (bullet puffs, explosion, rocket) in code.
Everything here is original and made by this project. See ASSET_LICENSES.md.

Run from the project root, after models.py and enemies.py:
  python tools/art/sprites.py [renderDir] [enemyRenderDir] [--weapons-only]

--weapons-only remakes the first-person frames and weapons.json and nothing else.

Only what was rendered is remade. A weapon frame, pickup, wall item, decoration or story
item without a render keeps the picture (and weapons.json entry) already in the project,
and without enemy renders the enemies are kept as they are.

Writes:
  src/assets/builtin/weapons/<weapon>_<frame>.png   first-person frames, cropped
  src/assets/builtin/weapons/weapons.json            frame offsets and muzzle points
  src/assets/builtin/sprites/<id>.png                64 x 64 world sprites
  src/assets/builtin/sprites/sprites.json            names and world sizes
  src/assets/builtin/enemies/<enemy>.png             each enemy's frames in one sheet
  src/assets/builtin/enemies/enemies.json            frame names, sheet layout, sizes
  src/assets/builtin/players/<player>.png            multiplayer characters, the same kind of sheet
  src/assets/builtin/players/players.json            the same layout, plus each one's team colour key
  tools/art/out/sprites_sheet.png                    review sheet
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
WEAPONS_ONLY = '--weapons-only' in sys.argv
RENDERS = Path(ARGS[0]) if len(ARGS) > 0 else ROOT / 'tools' / 'art' / 'out' / 'renders'
ENEMY_RENDERS = Path(ARGS[1]) if len(ARGS) > 1 else ROOT / 'tools' / 'art' / 'out' / 'enemies'
ENEMY_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'enemies'
WEAPON_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'weapons'
SPRITE_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'sprites'
PLAYER_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'players'
OUT_DIR = ROOT / 'tools' / 'art' / 'out'
for d in (WEAPON_DIR, SPRITE_DIR, OUT_DIR, ENEMY_DIR, PLAYER_DIR):
    d.mkdir(parents=True, exist_ok=True)

BASE_W, BASE_H = 640, 400  # first-person frames are stored at this screen size
CANVAS = 64  # world sprites are 64 x 64 (same as wall textures)
PX_PER_UNIT = 128  # world sprites: pixels per map unit (a map cell is 1 unit)


def harden(im, threshold=110):
    """Hard-edged alpha, as old games had: each pixel is either there or not."""
    a = np.array(im.getchannel('A'))
    rgb = im.convert('RGB')
    mask = Image.fromarray(((a >= threshold) * 255).astype(np.uint8))
    out = rgb.convert('RGBA')
    out.putalpha(mask)
    return out


def quantize(im, colors):
    """Reduce the colours of the visible pixels to a small palette."""
    a = im.getchannel('A')
    q = im.convert('RGB').quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGBA')
    q.putalpha(a)
    # Fully transparent pixels get a neutral colour so filtering never pulls in noise.
    arr = np.array(q)
    arr[arr[:, :, 3] == 0, :3] = 0
    return Image.fromarray(arr)


def outline(im, color=(14, 12, 10, 255)):
    """A one-pixel dark outline around the visible pixels, so items read against any floor."""
    a = np.array(im.getchannel('A')) > 0
    grown = a.copy()
    grown[1:, :] |= a[:-1, :]
    grown[:-1, :] |= a[1:, :]
    grown[:, 1:] |= a[:, :-1]
    grown[:, :-1] |= a[:, 1:]
    ring = grown & ~a
    arr = np.array(im)
    arr[ring] = color
    return Image.fromarray(arr)


def bbox(im):
    return im.getchannel('A').getbbox()


def save_png(im, path):
    """Write a picture, unless the file already holds exactly these pixels (so its bytes stay as they are)."""
    if path.exists():
        with Image.open(path) as old:
            if old.size == im.size and np.array_equal(np.array(old.convert('RGBA')), np.array(im.convert('RGBA'))):
                return
    im.save(path, optimize=True)


# --------------------------------------------------------------------- first-person frames
# Each first-person render comes with a body-part map (<name>_id.png, see render_with_ids in
# models.py): the weapon in one flat colour, each part of the player's body in another. In
# the game's picture the weapon keeps its colours (alpha 255) and the player's body is stored
# as grey shading with a code in the alpha channel, which the game turns into colour (skin,
# gloves, robot steel...) through a ramp: grey 0 the shadow colour, 128 the base, 255 the
# highlight. Codes: 254 skin of the hand, 253 nail, 252 fingertip, 251 wrist (a glove's cuff),
# 250 sleeve. The body's pixels are left out of the weapon's palette.

BODY_IDS = {(255, 0, 0): 254, (0, 255, 0): 253, (0, 0, 255): 252, (255, 255, 0): 251, (255, 0, 255): 250, (0, 255, 255): 255}
BODY_CODES = (254, 253, 252, 251, 250)
TIE_ORDER = (253, 252, 254, 251, 250, 255)  # when two codes share an output pixel equally, the first wins
# The body's grey: its brightness in the render, stretched the same way in every picture so
# fully lit skin comes out near 235 and deep shadow near 30, then cut to 32 steps.
GREY_LO, GREY_HI, GREY_GAMMA = 0.17, 0.85, 1.3
GREY_STEPS = np.round(np.linspace(0, 255, 32)).astype(np.uint8)


def body_codes(id_img):
    """Each pixel's code from a body-part map: 0 empty, 255 weapon, 250-254 parts of the body."""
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
    """Render brightness (0..1) -> the stored grey (32 steps)."""
    g = 30 + np.clip((lum - GREY_LO) / (GREY_HI - GREY_LO), 0, None) ** GREY_GAMMA * 205
    g = np.clip(g, 6, 250)
    return GREY_STEPS[np.abs(g[..., None] - GREY_STEPS[None, None, :].astype(np.float64)).argmin(-1)]


def finish_view(src, id_img, colors=72, threshold=110):
    """A first-person render (twice the game's size) and its body-part map -> the game's picture
    (BASE_W x BASE_H, RGBA as described above), uncropped."""
    rgba = np.asarray(src.convert('RGBA'), dtype=np.float64) / 255
    code = body_codes(id_img)
    H, W = rgba.shape[0] // 2, rgba.shape[1] // 2
    blk = lambda x: x.reshape(H, 2, W, 2, *x.shape[2:])
    a = rgba[..., 3]
    alpha = blk(a).mean(axis=(1, 3))
    visible = alpha * 255 >= threshold
    # The code of each output pixel: the most common among its four render pixels (empty ones aside).
    cb = blk(code).reshape(H, 2, W, 2).transpose(0, 2, 1, 3).reshape(H, W, 4)
    votes = np.stack([(cb == c).sum(-1) for c in TIE_ORDER], -1)
    out_code = np.where(votes.max(-1) > 0, np.array(TIE_ORDER, np.uint8)[votes.argmax(-1)], 0).astype(np.uint8)
    # A visible pixel the map missed (a thin edge) takes its neighbours' code, else the weapon's.
    miss = visible & (out_code == 0)
    if miss.any():
        pad = np.pad(out_code, 1)
        neigh = np.stack([pad[1 + dy:H + 1 + dy, 1 + dx:W + 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)], -1)
        nv = np.stack([(neigh == c).sum(-1) for c in TIE_ORDER], -1)
        fill = np.where(nv.max(-1) > 0, np.array(TIE_ORDER, np.uint8)[nv.argmax(-1)], 255)
        out_code = np.where(miss, fill, out_code)
    out_code = np.where(visible, out_code, 0)
    body_px = np.isin(code, BODY_CODES)
    # The weapon's colour: the premultiplied mean of the render pixels that are not the body.
    wa = a * ~body_px
    wsum = blk(wa).sum(axis=(1, 3))
    wcol = blk(rgba[..., :3] * wa[..., None]).sum(axis=(1, 3)) / np.maximum(wsum, 1e-9)[..., None]
    allcol = blk(rgba[..., :3] * a[..., None]).sum(axis=(1, 3)) / np.maximum(blk(a).sum(axis=(1, 3)), 1e-9)[..., None]
    wcol = np.where((wsum > 1e-6)[..., None], wcol, allcol)
    # The body's brightness: the mean of its render pixels.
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


def ramp_colour(grey, stops):
    """The game's colouring of body pixels: grey 0..255 through (shadow, base, highlight)."""
    t = grey.astype(np.float64) / 255
    s, b, h = (np.array(c, np.float64) for c in stops)
    lo = s + (b - s) * np.clip(t / 0.5, 0, 1)[..., None]
    hi = b + (h - b) * np.clip((t - 0.5) / 0.5, 0, 1)[..., None]
    return np.where((t < 0.5)[..., None], lo, hi)


def recolour_view(im, tones):
    """What the game shows: tones maps each body code to its (shadow, base, highlight) ramp."""
    arr = np.asarray(im.convert('RGBA')).copy()
    a = arr[..., 3]
    for c in BODY_CODES:
        m = a == c
        if m.any():
            arr[m, :3] = np.clip(ramp_colour(arr[m, 0], tones[c]) + 0.5, 0, 255).astype(np.uint8)
            arr[m, 3] = 255
    return Image.fromarray(arr, 'RGBA')


# --------------------------------------------------------------------- weapons
# Only the frames that were rendered are remade; every other weapon picture keeps its
# file and its entry in weapons.json. Each render needs its body-part map (see above).

meta_path = RENDERS / 'renders.json'
meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
weapons_path = WEAPON_DIR / 'weapons.json'
weapons = json.loads(weapons_path.read_text()) if weapons_path.exists() else {'base': [BASE_W, BASE_H], 'weapons': {}}
sheet_items = []
for name, frames in meta.get('view', {}).items():
    entry = weapons['weapons'].setdefault(name, {})
    for frame, info in frames.items():
        src_path = RENDERS / f'view_{name}_{frame}.png'
        if not src_path.exists():
            continue
        id_path = RENDERS / f'view_{name}_{frame}_id.png'
        if not id_path.exists():
            raise SystemExit(f'{name} {frame}: no body-part map ({id_path.name}); render it with tools/art/models.py')
        small = finish_view(Image.open(src_path), Image.open(id_path))
        if small.size != (BASE_W, BASE_H):
            raise SystemExit(f'{name} {frame}: rendered at {small.size}, expected {(BASE_W, BASE_H)}')
        box = bbox(small)
        if box is None:
            raise SystemExit(f'{name} {frame} rendered empty')
        crop = small.crop(box)
        fname = f'{name}_{frame}.png'
        save_png(crop, WEAPON_DIR / fname)
        mx, my = info['muzzle']
        entry[frame] = {
            'file': fname,
            'x': box[0], 'y': box[1], 'w': crop.width, 'h': crop.height,
            'muzzle': [round(mx * BASE_W), round(my * BASE_H)],
        }
        if 'aim' in info:
            # Aim-down-sights frames: the screen point (640 x 400, like muzzle) where the rear
            # and front sights line up, measured with the gun at rest (in aimfire it has kicked).
            ax, ay = info['aim']
            entry[frame]['aim'] = [round(ax * BASE_W), round(ay * BASE_H)]
        if frame in ('idle', 'fire1', 'aim'):
            sheet_items.append(small)
weapons_path.write_bytes((json.dumps(weapons, indent=1) + '\n').encode())
if WEAPONS_ONLY:
    print('SPRITES DONE (weapons only)', sum(len(f) for f in meta.get('view', {}).values()), 'frames')
    sys.exit(0)

# --------------------------------------------------------------------- pickups

PICKUPS = {
    # id: (name, width of the item in map units)
    'pickup_knife': ('Knife', 0.24),
    'pickup_pistol': ('Pistol', 0.24),
    'pickup_shotgun': ('Shotgun', 0.46),
    'pickup_rifle': ('Assault rifle', 0.46),
    'pickup_minigun': ('Minigun', 0.48),
    'pickup_rocket': ('Rocket launcher', 0.48),
    'pickup_axe': ('Fire axe', 0.42),
    'pickup_magnum': ('Magnum', 0.26),
    'pickup_double': ('Double-barrel shotgun', 0.46),
    'pickup_smg': ('Submachine gun', 0.36),
    'pickup_grenade': ('Grenade launcher', 0.42),
    'pickup_sniper': ('Sniper rifle', 0.5),
    'pickup_plasma': ('Plasma rifle', 0.44),
    'pickup_health': ('Health pack', 0.34),
    'pickup_vial': ('Health vial', 0.075),
    'pickup_medkit': ('Medkit', 0.44),
    'pickup_armor': ('Armor', 0.3),
    'pickup_helmet': ('Helmet', 0.22),
    'pickup_battery': ('Battery', 0.1),
    'ammo_bullets': ('Bullets', 0.3),
    'ammo_shells': ('Shells', 0.26),
    'ammo_rockets': ('Rockets', 0.42),
    'ammo_heavy': ('Heavy rounds', 0.26),
    'ammo_grenades': ('Grenades', 0.3),
    'ammo_cells': ('Energy cells', 0.25),
    'key_red': ('Red key', 0.2),
    'key_blue': ('Blue key', 0.2),
    'key_yellow': ('Yellow key', 0.2),
}
POWERUPS = {
    # Power-ups: finished like the pickups. A missing render keeps the sprite already made.
    'power_invuln': ('Invulnerability', 0.26),
    'power_berserk': ('Berserk', 0.3),
    'power_damage': ('Damage boost', 0.2),
    'power_speed': ('Speed boots', 0.28),
    'power_suit': ('Hazard suit', 0.26),
    'power_invis': ('Shadow cloak', 0.26),
    'power_goggles': ('Light goggles', 0.24),
    'power_map': ('Computer map', 0.24),
    'power_mega': ('Mega health', 0.28),
    'power_backpack': ('Backpack', 0.28),
    'power_health_bonus': ('Health bonus', 0.13),
    'power_armor_bonus': ('Armor bonus', 0.17),
}
sprites = {'canvas': CANVAS, 'unitsPerCanvas': CANVAS / PX_PER_UNIT, 'sprites': {}}


def pickup_sprite(src, width_units):
    """A render framed tight -> the item width_units across, standing on the bottom row, outlined."""
    src = src.crop(bbox(src))
    target_w = max(8, round(width_units * PX_PER_UNIT))
    scale = min(target_w / src.width, (CANVAS - 2) / src.height)
    w, h = max(1, round(src.width * scale)), max(1, round(src.height * scale))
    # Shrink in two steps so thin parts survive.
    mid = src.resize((w * 4, h * 4), Image.Resampling.LANCZOS)
    small = mid.resize((w, h), Image.Resampling.BOX)
    small = quantize(harden(small, 100), 40)
    canvas = Image.new('RGBA', (CANVAS, CANVAS), (0, 0, 0, 0))
    canvas.alpha_composite(small, ((CANVAS - w) // 2, CANVAS - 1 - h))
    return outline(canvas)


def made_or_kept(sid, make):
    """The finished sprite from its render, or the one already in the project if there is no render."""
    src_path = RENDERS / f'{sid}.png'
    out_path = SPRITE_DIR / f'{sid}.png'
    if src_path.exists():
        canvas = make(Image.open(src_path).convert('RGBA'))
        save_png(canvas, out_path)
        return canvas
    if out_path.exists():
        return Image.open(out_path).convert('RGBA')
    print(f'skipped {sid}: no render and no sprite yet')
    return None


for pid, (label, width_units) in PICKUPS.items():
    canvas = made_or_kept(pid, lambda src: pickup_sprite(src, width_units))
    if canvas is None:
        continue
    b = bbox(canvas)
    # box: the visible part of the picture (x, y, w, h), used for map icons.
    sprites['sprites'][pid] = {'name': label, 'kind': 'pickup', 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]]}
    sheet_items.append(canvas.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.NEAREST))

for pid, (label, width_units) in POWERUPS.items():
    canvas = made_or_kept(pid, lambda src: pickup_sprite(src, width_units))
    if canvas is None:
        continue
    b = bbox(canvas)
    sprites['sprites'][pid] = {'name': label, 'kind': 'pickup', 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]]}
    sheet_items.append(canvas.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.NEAREST))

# --------------------------------------------------------------------- wall items
# Rendered flat-on at 1 m = 1 map unit across a 0.5-unit picture: shrink straight to 64 x 64.

WALL = {
    'wall_switch_off': 'Switch (off)',
    'wall_switch_on': 'Switch (on)',
    'wall_button_off': 'Button',
    'wall_button_on': 'Button (pressed)',
    'wall_charger_off': 'Charging station (empty)',
    'wall_charger_on': 'Charging station',
    'wall_medic_off': 'Health station (empty)',
    'wall_medic_on': 'Health station',
}


def wall_sprite(src):
    mid = src.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.LANCZOS)
    small = mid.resize((CANVAS, CANVAS), Image.Resampling.BOX)
    return outline(quantize(harden(small, 100), 32))


for wid, label in WALL.items():
    small = made_or_kept(wid, wall_sprite)
    if small is None:
        continue
    b = bbox(small)
    sprites['sprites'][wid] = {'name': label, 'kind': 'wall', 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]]}
    sheet_items.append(small.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.NEAREST))

# --------------------------------------------------------------------- enemies
# Every frame of one enemy shares one palette, so colours do not flicker as it moves.

ENEMY_NAMES = {'soldier': 'Soldier', 'zombie': 'Zombie', 'demon': 'Fire demon', 'skitter': 'Skitter', 'boss': 'Warlord',
               'alien': 'Stalker', 'gunner': 'Heavy gunner', 'hound': 'Hellhound', 'bloater': 'Bloater'}
COLS = 8
DEATH_ELEV = {'death2': 20, 'death3': 38, 'death4': 38}  # the same as in enemies.py


def accent_split(im):
    """Colour groups of an enemy picture: 0 strong or near-white colours (glows, flashes, markings), 1 the rest."""
    rgb = np.array(im)[:, :, :3].astype(np.float32) / 255
    mx, mn = rgb.max(axis=2), rgb.min(axis=2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    return np.where(((sat >= 0.4) & (mx >= 0.4)) | (mx >= 0.88), 0, 1)


# The enemies added in 0.9 keep their small bright parts (eyes, glows, muzzle flash, red
# markings) in a palette of their own, so the body colours do not swallow them.
ENEMY_GROUPS = {eid: (accent_split, (12, 36)) for eid in ('alien', 'gunner', 'hound', 'bloater')}
# The library picture is the figure facing us, except the hound, which reads better side on.
ENEMY_ICON = {'hound': 'idle_r2'}


def figure_sheet(eid, info, prefix, groups=None):
    """
    Every frame of one figure in one sheet, COLS frames a row. Returns the sheet, the frames
    and their sources. `groups` (players) is (split, sizes): split(picture) numbers each pixel's
    colour group, and each group gets its own palette of that many colours, so colours of
    different groups never mix.
    """
    names = info['frames']
    # A big enemy (tiles 2) gets 128 x 128 frames, drawn in the game as 2 x 2 textures.
    tiles = info.get('tiles', 1)
    cell = CANVAS * tiles
    smalls = []
    for name in names:
        src = Image.open(ENEMY_RENDERS / f'{prefix}_{eid}_{name}.png').convert('RGBA')
        smalls.append(harden(src.resize((cell, cell), Image.Resampling.BOX), 100))
    # One palette from all frames together.
    strip = Image.new('RGBA', (cell * len(smalls), cell))
    for k, im in enumerate(smalls):
        strip.paste(im, (k * cell, 0))
    vis = np.array(strip)[:, :, 3] > 0
    if groups is None:
        pal_src = Image.fromarray(np.array(strip)[:, :, :3][vis].reshape(1, -1, 3).astype(np.uint8), 'RGB')
        palettes = [pal_src.quantize(colors=48, method=Image.Quantize.MEDIANCUT)]
    else:
        split, sizes = groups
        which = split(strip)
        palettes = []
        for g, n in enumerate(sizes):
            px = np.array(strip)[:, :, :3][vis & (which == g)]
            palettes.append(Image.fromarray(px.reshape(1, -1, 3).astype(np.uint8), 'RGB').quantize(colors=n, method=Image.Quantize.MEDIANCUT) if len(px) else None)
    rows = math.ceil(len(names) / COLS)
    atlas = Image.new('RGBA', (COLS * cell, rows * cell), (0, 0, 0, 0))
    frames = []
    for k, im in enumerate(smalls):
        a = im.getchannel('A')
        if groups is None:
            q = im.convert('RGB').quantize(palette=palettes[0], dither=Image.Dither.NONE).convert('RGBA')
        else:
            which = split(im)
            q = np.zeros((cell, cell, 4), np.uint8)
            for g, pal in enumerate(palettes):
                if pal is not None:
                    part = np.array(im.convert('RGB').quantize(palette=pal, dither=Image.Dither.NONE).convert('RGBA'))
                    q[which == g] = part[which == g]
            q = Image.fromarray(q)
        q.putalpha(a)
        arr = np.array(q)
        arr[arr[:, :, 3] == 0, :3] = 0
        frame = outline(Image.fromarray(arr), (10, 8, 8, 255))
        atlas.paste(frame, ((k % COLS) * cell, (k // COLS) * cell))
        frames.append(frame)
    return atlas, frames, smalls


def figure_entry(eid, info, name):
    names = info['frames']
    return {
        'name': name,
        'file': f'{eid}.png',
        'cols': COLS,
        # The 64 x 64 picture covers `size` map units; the figure stands `height` units tall.
        'size': info['size'],
        'height': info['height'],
        'tiles': info.get('tiles', 1),
        'frames': names,
        # Pixels from the bottom of each picture to the ground (enemies.py leaves more room
        # under the death frames, which are seen from higher up), counted in 64-pixel units.
        'ground': [round(1.5 + 7 * math.sin(math.radians(DEATH_ELEV[n])), 2) if n in DEATH_ELEV else 1.5 for n in names],
    }


enemies_out = {'canvas': CANVAS, 'enemies': {}}
if not (ENEMY_RENDERS / 'enemies.json').exists():
    # No enemy renders (enemies.py was not run): keep the sheets and enemies.json as they are.
    enemy_meta = {}
    enemies_out = json.loads((ENEMY_DIR / 'enemies.json').read_text())
    for eid in enemies_out['enemies']:
        frame = Image.open(SPRITE_DIR / f'enemy_{eid}.png').convert('RGBA')
        b = bbox(frame)
        sprites['sprites'][f'enemy_{eid}'] = {'name': ENEMY_NAMES[eid], 'kind': 'enemy', 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]]}
        atlas = Image.open(ENEMY_DIR / f'{eid}.png').convert('RGBA')
        sheet_items.append(atlas.resize((atlas.width * 2, atlas.height * 2), Image.Resampling.NEAREST))
else:
    enemy_meta = json.loads((ENEMY_RENDERS / 'enemies.json').read_text())
for eid, info in enemy_meta.items():
    atlas, frames, smalls = figure_sheet(eid, info, 'enemy', ENEMY_GROUPS.get(eid))
    k = info['frames'].index(ENEMY_ICON.get(eid, 'idle_r0'))
    frame = frames[k]
    if info.get('tiles', 1) > 1:
        frame = outline(quantize(harden(smalls[k].resize((CANVAS, CANVAS), Image.Resampling.BOX), 100), 40), (10, 8, 8, 255))
    save_png(frame, SPRITE_DIR / f'enemy_{eid}.png')
    b = bbox(frame)
    sprites['sprites'][f'enemy_{eid}'] = {'name': ENEMY_NAMES[eid], 'kind': 'enemy', 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]]}
    save_png(atlas, ENEMY_DIR / f'{eid}.png')
    enemies_out['enemies'][eid] = figure_entry(eid, info, ENEMY_NAMES[eid])
    sheet_items.append(atlas.resize((atlas.width * 2, atlas.height * 2), Image.Resampling.NEAREST))
(ENEMY_DIR / 'enemies.json').write_text(json.dumps(enemies_out, indent=1) + '\n', newline='\n')

# --------------------------------------------------------------------- players
# Multiplayer characters, sheets laid out like the enemies'. Their armour panels are pure
# green; `key` gives the HSV range (hue in degrees, saturation 0..1) of those pixels, so the
# game can turn them into each player's colour and keep their shading. Nothing else on a
# player falls in that range.

PLAYER_NAMES = {'operative': 'Operative'}
PLAYER_KEY = {'hueMin': 90, 'hueMax': 150, 'satMin': 0.3}


def hsv(im):
    """Hue (degrees), saturation and value (0..1) of every pixel of an RGBA picture."""
    rgb = np.array(im)[:, :, :3].astype(np.float32) / 255
    mx, mn = rgb.max(axis=2), rgb.min(axis=2)
    d = np.maximum(mx - mn, 1e-6)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    hue = np.where(mx == r, (g - b) / d % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return hue, np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0), mx


def key_mask(im):
    """The visible pixels of an RGBA picture that fall in PLAYER_KEY."""
    h, s, _ = hsv(im)
    return (np.array(im)[:, :, 3] > 0) & (s >= PLAYER_KEY['satMin']) & (h >= PLAYER_KEY['hueMin']) & (h <= PLAYER_KEY['hueMax'])


def player_split(im):
    """Colour groups of a player picture: 0 the green panels, 1 bright accents (visor, flash, blood), 2 the rest."""
    h, s, v = hsv(im)
    key = key_mask(im)
    return np.where(key, 0, np.where((s >= 0.35) & (v >= 0.25), 1, 2))


def recolour(im, hue):
    """What the game does: the key pixels turned to another hue, keeping their shading."""
    arr = np.array(im)
    m = key_mask(im)
    _, s, v = hsv(im)
    c = v * s
    x = c * (1 - abs((hue / 60) % 2 - 1))
    k = int(hue // 60) % 6
    rgb = [(c, x, 0 * c), (x, c, 0 * c), (0 * c, c, x), (0 * c, x, c), (x, 0 * c, c), (c, 0 * c, x)][k]
    for ch in range(3):
        arr[:, :, ch] = np.where(m, np.clip((rgb[ch] + v - c) * 255 + 0.5, 0, 255), arr[:, :, ch])
    return Image.fromarray(arr)


player_meta_path = ENEMY_RENDERS / 'players.json'
players_out = {'canvas': CANVAS, 'players': {}}
for pid, info in (json.loads(player_meta_path.read_text()) if player_meta_path.exists() else {}).items():
    atlas, frames, smalls = figure_sheet(pid, info, 'player', (player_split, (16, 8, 24)))
    save_png(atlas, PLAYER_DIR / f'{pid}.png')
    players_out['players'][pid] = {**figure_entry(pid, info, PLAYER_NAMES[pid]), 'key': PLAYER_KEY}
    sheet_items.append(atlas.resize((atlas.width * 2, atlas.height * 2), Image.Resampling.NEAREST))
    # Review: the sheet as it is, then recoloured red and blue, to check that the panels and nothing else change.
    review = Image.new('RGBA', (atlas.width, atlas.height * 3), (96, 92, 88, 255))
    for k, im in enumerate((atlas, recolour(atlas, 0), recolour(atlas, 220))):
        review.alpha_composite(im, (0, k * atlas.height))
    review.resize((review.width * 3, review.height * 3), Image.Resampling.NEAREST).save(OUT_DIR / f'player_{pid}_key.png')
if players_out['players']:
    (PLAYER_DIR / 'players.json').write_text(json.dumps(players_out, indent=1) + '\n', newline='\n')

# --------------------------------------------------------------------- effects
# Painted in code with a fixed random seed, so every run gives the same pixels.

rng = np.random.default_rng(1207)


def blob_mask(size, radius, cx, cy, wobble, seed, g=None):
    g = rng if g is None else g
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    ang = np.arctan2(yy - cy, xx - cx)
    amp = g.random(5)
    phase = g.random(5) * math.tau
    wave = sum(amp[i] * np.sin((i + 2) * ang + phase[i] + seed) for i in range(5)) / amp.sum()
    edge = np.maximum(radius * 0.45, radius * (1 + wobble * wave))
    dist = np.hypot(xx - cx, yy - cy)
    return dist, edge


def ramp(t, stops):
    """Colour ramp: stops = [(t, (r, g, b)), ...] sorted by t."""
    t = np.clip(t, 0, 1)
    out = np.zeros(t.shape + (3,))
    for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
        m = (t >= t0) & (t <= t1)
        f = ((t - t0) / max(1e-6, t1 - t0))[m][:, None]
        out[m] = np.array(c0) * (1 - f) + np.array(c1) * f
    return out


def paint(rgb, alpha):
    arr = np.zeros(alpha.shape + (4,), np.uint8)
    arr[:, :, :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    arr[:, :, 3] = np.where(alpha, 255, 0)
    return Image.fromarray(arr)


def noise(size, cells, seed):
    g = np.random.default_rng(seed).random((cells + 1, cells + 1))
    yy, xx = np.mgrid[0:size, 0:size] / size * cells
    x0, y0 = xx.astype(int), yy.astype(int)
    fx, fy = xx - x0, yy - y0
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = g[y0, x0] * (1 - fx) + g[y0, x0 + 1] * fx
    b = g[y0 + 1, x0] * (1 - fx) + g[y0 + 1, x0 + 1] * fx
    return a * (1 - fy) + b * fy


# Bullet puff: a spark then a little cloud of grey dust that grows and thins out.
for i in range(4):
    S = CANVAS
    dist, edge = blob_mask(S, 7 + i * 4.5, S / 2, S / 2 + 4 - i * 2, 0.22, i * 1.7)
    n = noise(S, 6, 40 + i)
    density = 1 - dist / edge + (n - 0.5) * 0.7
    alpha = density > (0.05 + i * 0.12)
    shade = 150 + (n - 0.5) * 80 - (dist / (edge + 1e-6)) * 50 - i * 18
    rgb = np.stack([shade, shade * 0.97, shade * 0.92], -1)
    if i == 0:
        core = dist < 5
        rgb[core] = (255, 236, 160)
        alpha |= core
        for k in range(6):
            a = k / 6 * math.tau + 0.4
            for r in range(4, 13):
                x, y = int(S / 2 + math.cos(a) * r), int(S / 2 + 4 + math.sin(a) * r)
                rgb[y, x] = (255, 210, 110)
                alpha[y, x] = True
    img = paint(rgb, alpha)
    save_png(img, SPRITE_DIR / f'fx_puff{i}.png')
    sprites['sprites'][f'fx_puff{i}'] = {'name': f'Bullet puff {i + 1}', 'kind': 'effect'}
    sheet_items.append(img.resize((S * 4, S * 4), Image.Resampling.NEAREST))

# Explosion: a fireball that swells, cools from white-yellow to orange, then smoke.
BOOM = 6
for i in range(BOOM):
    S = CANVAS
    t = i / (BOOM - 1)
    dist, edge = blob_mask(S, 11 + 16 * math.sqrt(t), S / 2, S / 2, 0.2, 3 + i * 0.4)
    n = noise(S, 7, 90 + i)
    heat = (1 - dist / edge) * 1.25 + (n - 0.5) * 0.8 - t * 0.9
    alpha = (1 - dist / edge + (n - 0.5) * 0.5) > (0.02 + t * 0.28)
    stops = [(0.0, (40, 34, 32)), (0.2, (90, 60, 40)), (0.38, (200, 70, 20)), (0.6, (250, 150, 40)), (0.82, (255, 220, 120)), (1.0, (255, 255, 230))]
    rgb = ramp(heat, stops)
    img = paint(rgb, alpha)
    save_png(img, SPRITE_DIR / f'fx_boom{i}.png')
    sprites['sprites'][f'fx_boom{i}'] = {'name': f'Explosion {i + 1}', 'kind': 'effect'}
    sheet_items.append(img.resize((S * 4, S * 4), Image.Resampling.NEAREST))

# Rocket in flight: a bright exhaust glow around a dark nose, seen head-on.
S = CANVAS
yy, xx = np.mgrid[0:S, 0:S].astype(float)
d = np.hypot(xx - S / 2, yy - S / 2)
n = noise(S, 5, 7)
glow = 1 - d / (15 + n * 6)
alpha = glow > 0
rgb = ramp(glow * 1.3, [(0.0, (200, 60, 10)), (0.4, (255, 150, 40)), (0.8, (255, 235, 150)), (1.0, (255, 255, 240))])
nose = d < 5
rgb[nose] = (60, 64, 52)
rgb[d < 2.5] = (110, 30, 20)
img = paint(rgb, alpha)
save_png(img, SPRITE_DIR / 'fx_rocket.png')
sprites['sprites']['fx_rocket'] = {'name': 'Rocket', 'kind': 'effect'}
sheet_items.append(img.resize((S * 4, S * 4), Image.Resampling.NEAREST))

# Fireball: a hot core in a ragged orange flame, two flickering frames.
for i in range(2):
    S = CANVAS
    dist, edge = blob_mask(S, 13 + i * 2, S / 2, S / 2, 0.3, 11 + i * 2.3)
    n = noise(S, 6, 300 + i)
    heat = (1 - dist / edge) * 1.4 + (n - 0.5) * 0.7
    alpha = (1 - dist / edge + (n - 0.5) * 0.45) > 0.05
    rgb = ramp(heat, [(0.0, (150, 30, 10)), (0.3, (230, 90, 20)), (0.6, (255, 170, 50)), (0.85, (255, 235, 150)), (1.0, (255, 255, 235))])
    img = paint(rgb, alpha)
    save_png(img, SPRITE_DIR / f'fx_fireball{i}.png')
    sprites['sprites'][f'fx_fireball{i}'] = {'name': f'Fireball {i + 1}', 'kind': 'effect'}
    sheet_items.append(img.resize((S * 4, S * 4), Image.Resampling.NEAREST))

# Blood (red) and ichor (the Skitter's, yellow-green): a splash that spreads and thins.
for kind, stops in (
    ('blood', [(0.0, (60, 4, 4)), (0.5, (130, 12, 10)), (1.0, (190, 30, 22))]),
    ('ichor', [(0.0, (50, 56, 8)), (0.5, (110, 125, 20)), (1.0, (170, 185, 50))]),
):
    for i in range(3):
        S = CANVAS
        dist, edge = blob_mask(S, 8 + i * 5, S / 2, S / 2 + i * 2, 0.35, 21 + i * 1.3)
        n = noise(S, 8, 500 + i + (0 if kind == 'blood' else 50))
        density = 1 - dist / edge + (n - 0.5) * 0.9
        alpha = density > (0.1 + i * 0.16)
        # Droplets flung outwards.
        for k in range(7):
            a = rng.random() * math.tau
            r = 6 + i * 6 + rng.random() * 8
            x, y = int(S / 2 + math.cos(a) * r), int(S / 2 + i * 2 + math.sin(a) * r)
            if 0 <= x < S - 1 and 0 <= y < S - 1:
                alpha[y:y + 2, x:x + 2] = True
        rgb = ramp(density + 0.2, stops)
        img = paint(rgb, alpha)
        save_png(img, SPRITE_DIR / f'fx_{kind}{i}.png')
        sprites['sprites'][f'fx_{kind}{i}'] = {'name': f'{kind.title()} {i + 1}', 'kind': 'effect'}
        sheet_items.append(img.resize((S * 4, S * 4), Image.Resampling.NEAREST))

# Energy bolt (the Stalker's): a white-hot core in a spiky cyan-green glow with crackling
# arcs, two flickering frames. Its own seeds, so the effects above stay as they are.
for i in range(2):
    S = CANVAS
    yy, xx = np.mgrid[0:S, 0:S].astype(float) + 0.5
    d = np.hypot(xx - S / 2, yy - S / 2)
    ang = np.arctan2(yy - S / 2, xx - S / 2)
    n = noise(S, 6, 700 + i)
    spikes = np.abs(np.sin(ang * 4 + i * 0.8 + n * 2.5)) ** 3
    heat = 1 - d / (10 + (n - 0.5) * 6 + 7 * spikes)
    alpha = heat > 0
    rgb = ramp(heat * 1.25, [(0.0, (10, 110, 80)), (0.3, (30, 200, 140)), (0.6, (120, 255, 210)), (0.85, (220, 255, 245)), (1.0, (255, 255, 255))])
    arcs = np.random.default_rng(910 + i)
    for k in range(5):
        a = arcs.random() * math.tau
        x = y = S / 2
        for step in range(26 + int(arcs.random() * 12)):
            a += (arcs.random() - 0.5) * 0.8
            x, y = x + math.cos(a) * 0.7, y + math.sin(a) * 0.7
            if 0 <= int(x) < S and 0 <= int(y) < S:
                rgb[int(y), int(x)] = (170, 255, 225) if step < 18 else (60, 220, 160)
                alpha[int(y), int(x)] = True
    img = paint(rgb, alpha)
    save_png(img, SPRITE_DIR / f'fx_bolt{i}.png')
    sprites['sprites'][f'fx_bolt{i}'] = {'name': f'Energy bolt {i + 1}', 'kind': 'effect'}
    sheet_items.append(img.resize((S * 4, S * 4), Image.Resampling.NEAREST))

# The effects below draw from a random generator of their own, so the ones above stay as they were.
fx_rng = np.random.default_rng(2611)
S = CANVAS
yy, xx = np.mgrid[0:S, 0:S].astype(float) + 0.5


def effect(sid, label, rgb, alpha):
    img = paint(rgb, alpha)
    save_png(img, SPRITE_DIR / f'{sid}.png')
    sprites['sprites'][sid] = {'name': label, 'kind': 'effect'}
    sheet_items.append(img.resize((S * 4, S * 4), Image.Resampling.NEAREST))


def bolt(rgb, alpha, a, r0, r1, colour):
    """A zigzag of lightning from radius r0 to r1 along angle a: kinks every few pixels."""
    n = max(2, round((r1 - r0) / 3.5))
    pts = []
    for k in range(n + 1):
        t = r0 + (r1 - r0) * k / n
        off = 0 if k == 0 else (fx_rng.random() - 0.5) * 5
        pts.append((S / 2 + math.cos(a) * t - math.sin(a) * off, S / 2 + math.sin(a) * t + math.cos(a) * off))
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        for u in np.linspace(0, 1, int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 2):
            xi, yi = int(x0 + (x1 - x0) * u), int(y0 + (y1 - y0) * u)
            if 0 <= xi < S and 0 <= yi < S:
                rgb[yi, xi] = colour
                alpha[yi, xi] = True


# Grenade in flight: a round, dark olive shell with a yellow band, lit from the upper left.
cx = cy = S / 2
r = 9.5
d = np.hypot(xx - cx, yy - cy)
alpha = d < r
nx, ny = (xx - cx) / r, (yy - cy) / r
nz = np.sqrt(np.clip(1 - nx * nx - ny * ny, 0, 1))
light = np.clip(nx * -0.45 + ny * -0.55 + nz * 0.7, 0, 1)
rgb = np.array((66, 76, 44))[None, None, :] * (0.3 + 0.9 * light)[..., None]
band = np.abs((yy - cy) * 0.94 - (xx - cx) * 0.34) < 2.1
rgb[band] = (np.array((205, 172, 40))[None, None, :] * (0.35 + 0.85 * light)[..., None])[band]
rgb[(light > 0.9) & alpha & ~band] = (196, 204, 170)
rgb[(d > r - 1.2) & alpha] *= 0.55
effect('fx_grenade', 'Grenade', rgb, alpha)

# Plasma bolt: a white-hot core in a ragged blue glow with a few sparks, two flickering frames.
for i in range(2):
    dist, edge = blob_mask(S, 12 + i * 2, S / 2, S / 2, 0.3, 41 + i * 1.9, fx_rng)
    n = noise(S, 6, 700 + i)
    heat = (1 - dist / edge) * 1.45 + (n - 0.5) * 0.6
    alpha = (1 - dist / edge + (n - 0.5) * 0.4) > 0.06
    rgb = ramp(heat, [(0.0, (20, 50, 170)), (0.3, (40, 110, 250)), (0.6, (100, 190, 255)), (0.85, (200, 240, 255)), (1.0, (255, 255, 255))])
    # Loose sparks round it.
    for k in range(6):
        a, r = fx_rng.random() * math.tau, 15 + i * 2 + fx_rng.random() * 5
        x, y = int(S / 2 + math.cos(a) * r), int(S / 2 + math.sin(a) * r)
        rgb[y:y + 2, x:x + 2] = (200, 240, 255)
        alpha[y:y + 2, x:x + 2] = True
    effect(f'fx_plasma{i}', f'Plasma bolt {i + 1}', rgb, alpha)

# Zap: an energy hit (the plasma bolt's) that flashes, throws arcs of lightning and fades.
for i in range(3):
    d = np.hypot(xx - S / 2, yy - S / 2)
    n = noise(S, 7, 760 + i)
    rgb = np.zeros((S, S, 3))
    alpha = np.zeros((S, S), bool)
    # A ring of glow that spreads and breaks up.
    ring = np.clip(1 - np.abs(d - (5 + i * 7)) / (3.2 - i * 0.6), 0, 1) * (1.15 - i * 0.3) + (n - 0.5) * 0.7
    alpha |= ring > 0.35
    rgb[ring > 0.35] = ramp(ring, [(0.0, (30, 80, 220)), (0.5, (80, 170, 255)), (1.0, (220, 245, 255))])[ring > 0.35]
    if i < 2:
        core = d < (6 - i * 3) + (n - 0.5) * 3
        rgb[core] = ramp(1 - d / 7, [(0.0, (120, 200, 255)), (1.0, (255, 255, 255))])[core]
        alpha |= core
    for k in range(5 - i):
        a = k / (5 - i) * math.tau + fx_rng.random() * 0.9
        bolt(rgb, alpha, a, 4 + i * 7, 15 + i * 5 + fx_rng.random() * 4, (215, 242, 255) if i < 2 else (110, 180, 255))
    effect(f'fx_zap{i}', f'Zap {i + 1}', rgb, alpha)

# Level exit pad, seen from above (it lies on the floor): a dark plate with a
# glowing green ring and four arrows pointing in.
S = CANVAS
yy, xx = np.mgrid[0:S, 0:S].astype(float) + 0.5
d = np.hypot(xx - S / 2, yy - S / 2)
n = noise(S, 8, 77)
alpha = d < 30.5
plate = 52 + (n - 0.5) * 22
rgb = np.stack([plate * 0.9, plate, plate * 0.95], -1)
ring = (d > 22) & (d < 27)
glow = np.clip(1 - np.abs(d - 24.5) / 3.5, 0, 1)
rgb[ring] = np.stack([60 + 90 * glow, 200 + 55 * glow, 90 + 60 * glow], -1)[ring]
edge = (d >= 29) & (d < 30.5)
rgb[edge] = (30, 32, 30)
for k in range(4):
    a = k * math.pi / 2
    ca, sa = math.cos(a), math.sin(a)
    # Chevron pointing to the centre: points where |across| <= 6 - along.
    along = (xx - S / 2) * ca + (yy - S / 2) * sa - 10
    across = -(xx - S / 2) * sa + (yy - S / 2) * ca
    chev = (along >= 0) & (along <= 8) & (np.abs(np.abs(across) - (along * 0.9)) < 1.8)
    rgb[chev & alpha] = (150, 255, 170)
rgb[d < 3] = (200, 255, 210)
img = paint(rgb, alpha)
save_png(img, SPRITE_DIR / 'floor_exit.png')
sprites['sprites']['floor_exit'] = {'name': 'Level exit', 'kind': 'floor', 'box': [1, 1, 62, 62]}
sheet_items.append(img.resize((S * 4, S * 4), Image.Resampling.NEAREST))

# Teleporter pad, seen from above: a dark steel ring round a swirling violet
# field, with eight studs and a bright star in the middle.
n = noise(S, 8, 91)
alpha = d < 30.5
ang = np.arctan2(yy - S / 2, xx - S / 2)
swirl = 0.5 + 0.5 * np.sin(ang * 3 + d * 0.42)
plate = 40 + (n - 0.5) * 18
rgb = np.stack([plate * 0.95, plate * 0.95, plate * 1.05], -1)
field = d < 24
rgb[field] = np.stack([70 + 130 * swirl, 30 + 60 * swirl, 150 + 100 * swirl], -1)[field]
ring = (d >= 24) & (d < 27.5)
rgb[ring] = (150, 156, 170)
rgb[(d >= 27.5) & (d < 30.5)] = (48, 50, 58)
for k in range(8):
    a = k * math.pi / 4
    sx, sy = S / 2 + math.cos(a) * 25.75, S / 2 + math.sin(a) * 25.75
    rgb[np.hypot(xx - sx, yy - sy) < 1.6] = (230, 220, 255)
star = (np.abs(xx - S / 2) * np.abs(yy - S / 2) < 6) & (d < 9)
rgb[star] = (240, 225, 255)
rgb[d < 2.5] = (255, 255, 255)
img = paint(rgb, alpha)
save_png(img, SPRITE_DIR / 'floor_teleport.png')
sprites['sprites']['floor_teleport'] = {'name': 'Teleporter', 'kind': 'floor', 'box': [1, 1, 62, 62]}
sheet_items.append(img.resize((S * 4, S * 4), Image.Resampling.NEAREST))

# --------------------------------------------------------------------- decorations
# Floor-standing props, drawn as billboards. models.py renders each at a fixed scale:
# the picture covers DECOR_UNITS x DECOR_UNITS map units, the object standing on its
# bottom edge. Shrink straight to 64 x 64, then make sure it stands on the bottom row
# (above its outline) and is centred. If a render is missing, the sprite already in
# the project is kept as it is.

DECOR_UNITS = 1
PACKS = ('industrial', 'military', 'scifi', 'horror', 'urban', 'nature', 'classic')
DECOR = {
    # id: (name, whether the player bumps into it, environment packs, search words)
    'deco_barrel': ('Barrel', True, ('industrial', 'classic'), ('drum', 'steel', 'blue', 'container')),
    'deco_barrel_toxic': ('Toxic barrel', True, ('industrial', 'classic'), ('drum', 'toxic', 'waste', 'slime', 'glow')),
    'deco_crate': ('Wooden crate', True, ('industrial', 'military', 'classic'), ('crate', 'wood', 'box', 'cargo', 'storage')),
    'deco_crates': ('Stacked crates', True, ('industrial', 'military', 'classic'), ('crates', 'wood', 'boxes', 'stack', 'storage')),
    'deco_lamp': ('Floor lamp', True, ('urban', 'horror'), ('lamp', 'light', 'shade', 'home')),
    'deco_street_light': ('Street light', True, ('urban',), ('lamp', 'light', 'lantern', 'street', 'post')),
    'deco_plant': ('Potted plant', True, ('urban',), ('plant', 'pot', 'leaves', 'office', 'green')),
    'deco_tree': ('Dead tree', True, ('nature',), ('tree', 'dead', 'branches', 'forest')),
    'deco_rock': ('Boulder', True, ('nature',), ('rock', 'stone', 'boulder', 'cave')),
    'deco_chair': ('Office chair', True, ('urban',), ('chair', 'seat', 'office', 'furniture')),
    'deco_table': ('Table', True, ('urban', 'horror'), ('table', 'wood', 'furniture')),
    'deco_cabinet': ('Filing cabinet', True, ('urban',), ('cabinet', 'filing', 'drawers', 'office', 'metal')),
    'deco_desk': ('Computer desk', True, ('urban',), ('desk', 'computer', 'monitor', 'office', 'furniture')),
    'deco_trash': ('Trash can', True, ('urban',), ('trash', 'bin', 'garbage', 'street')),
    'deco_cone': ('Traffic cone', True, ('urban',),('cone', 'traffic', 'road', 'warning', 'orange')),
    'deco_sandbags': ('Sandbags', True, ('military',), ('sandbags', 'cover', 'barricade', 'wall')),
    'deco_gurney': ('Gurney', True, ('horror',), ('gurney', 'stretcher', 'hospital', 'medical', 'bed')),
    'deco_pillar': ('Pillar', True, ('classic',), ('pillar', 'column', 'stone', 'temple')),
    'deco_bones': ('Pile of bones', False, ('horror', 'classic'), ('bones', 'skull', 'skeleton', 'remains')),
    # Environment packs (0.8).
    'deco_generator': ('Diesel generator', True, ('industrial',), ('generator', 'diesel', 'engine', 'power', 'machine')),
    'deco_pipes': ('Pipes and valves', True, ('industrial',), ('pipes', 'valves', 'plumbing', 'gauge', 'boiler')),
    'deco_gas_tanks': ('Gas cylinders', True, ('industrial',), ('gas', 'cylinders', 'tanks', 'bottles', 'rack')),
    'deco_workbench': ('Workbench', True, ('industrial',), ('workbench', 'tools', 'vice', 'workshop', 'garage')),
    'deco_oil_drum': ('Oil drum', True, ('industrial', 'urban'), ('drum', 'oil', 'pump', 'spill')),
    'deco_electric_cabinet': ('Electrical cabinet', True, ('industrial',), ('electric', 'power', 'switchgear', 'cabinet', 'danger')),
    'deco_tool_cart': ('Tool chest', True, ('industrial',), ('tools', 'chest', 'cart', 'drawers', 'garage')),
    'deco_pallet_boxes': ('Pallet of boxes', True, ('industrial', 'urban'), ('pallet', 'boxes', 'cardboard', 'warehouse', 'cargo')),
    'deco_weapon_rack': ('Weapon rack', True, ('military',), ('weapons', 'rifles', 'guns', 'rack', 'armory')),
    'deco_ammo_crates': ('Ammo crates', True, ('military',), ('ammo', 'crates', 'boxes', 'supplies')),
    'deco_radio_set': ('Field radio', True, ('military',), ('radio', 'table', 'antenna', 'comms')),
    'deco_army_cot': ('Army cot', True, ('military',), ('cot', 'bed', 'camp', 'barracks')),
    'deco_hedgehog': ('Tank trap', True, ('military',), ('hedgehog', 'tank trap', 'barricade', 'steel', 'beach')),
    'deco_searchlight': ('Searchlight', True, ('military',), ('searchlight', 'spotlight', 'light', 'lamp')),
    'deco_jerry_cans': ('Jerry cans', False, ('military', 'industrial'), ('jerry cans', 'fuel', 'petrol', 'cans')),
    'deco_footlocker': ('Footlocker', True, ('military',), ('footlocker', 'trunk', 'chest', 'barracks')),
    'deco_cryo_pod': ('Cryo pod', True, ('scifi',), ('cryo', 'pod', 'capsule', 'sleep', 'frozen')),
    'deco_reactor_core': ('Reactor core', True, ('scifi',), ('reactor', 'core', 'energy', 'power', 'glow')),
    'deco_holo_terminal': ('Hologram console', True, ('scifi',), ('hologram', 'console', 'computer', 'screen', 'terminal')),
    'deco_server_rack': ('Server rack', True, ('scifi',), ('server', 'computer', 'rack', 'data', 'lights')),
    'deco_specimen_tank': ('Specimen tank', True, ('scifi', 'horror'), ('tank', 'specimen', 'lab', 'liquid', 'creature')),
    'deco_energy_pylon': ('Energy pylon', True, ('scifi',), ('pylon', 'energy', 'coil', 'electric', 'orb')),
    'deco_alien_pod': ('Alien egg', True, ('scifi', 'horror'), ('alien', 'egg', 'pod', 'organic', 'hive')),
    'deco_cargo_container': ('Cargo case', True, ('scifi',), ('cargo', 'case', 'crate', 'container', 'supplies')),
    'deco_hospital_bed': ('Hospital bed', True, ('horror',), ('bed', 'hospital', 'asylum', 'mattress', 'iron')),
    'deco_wheelchair': ('Wheelchair', True, ('horror',), ('wheelchair', 'chair', 'hospital', 'asylum')),
    'deco_iv_stand': ('IV drip stand', False, ('horror',), ('iv', 'drip', 'stand', 'hospital', 'medical')),
    'deco_body_bag': ('Body bag', False, ('horror', 'military'), ('body bag', 'corpse', 'morgue', 'dead')),
    'deco_medicine_cabinet': ('Medicine cabinet', True, ('horror',), ('medicine', 'cabinet', 'bottles', 'pharmacy', 'hospital')),
    'deco_operating_table': ('Operating table', True, ('horror',), ('operating', 'table', 'surgery', 'straps', 'hospital')),
    'deco_rusty_cage': ('Rusty cage', True, ('horror', 'classic'), ('cage', 'bars', 'rust', 'prison', 'cell')),
    'deco_broken_doll': ('Broken doll', False, ('horror',), ('doll', 'toy', 'porcelain', 'creepy', 'child')),
    'deco_emergency_light': ('Emergency beacon', False, ('industrial', 'military', 'scifi'), ('light', 'beacon', 'alarm', 'red', 'emergency')),
    'deco_work_light': ('Work light', True, ('industrial', 'military'), ('light', 'floodlight', 'tripod', 'work', 'lamp')),
    'deco_light_pillar': ('Light pillar', True, ('scifi',), ('light', 'pillar', 'column', 'glow', 'neon')),
    'deco_candelabra': ('Candelabra', False, ('horror', 'classic'), ('light', 'candles', 'candelabra', 'fire', 'gothic')),
    'deco_brazier': ('Brazier', True, ('classic', 'horror'), ('light', 'fire', 'brazier', 'flames', 'bowl')),
}
DECOR_SIZE = {
    # Map units across the picture when not DECOR_UNITS: small props drawn with more pixels
    # (the same values as in models.py).
    'deco_jerry_cans': 0.5,
    'deco_broken_doll': 0.5,
}
GLOW = {
    # Props that give off light in the game: colour, radius in map cells, strength.
    'deco_lamp': ('#ffd08a', 3, 0.8),
    'deco_street_light': ('#ffcc78', 4, 1.0),
    'deco_emergency_light': ('#ff2a14', 3, 1.0),
    'deco_work_light': ('#fff0cc', 5, 1.4),
    'deco_light_pillar': ('#66dcff', 4, 1.0),
    'deco_candelabra': ('#ffa850', 3, 0.7),
    'deco_brazier': ('#ff8030', 4, 1.2),
    'deco_searchlight': ('#e6f0ff', 4, 1.0),
    'deco_reactor_core': ('#50d0ff', 4, 1.2),
    'deco_energy_pylon': ('#80a8ff', 3, 0.8),
}
for did, (_, _, packs, tags) in DECOR.items():
    assert packs and all(p in PACKS for p in packs), did
    assert tags and all(t == t.lower() for t in tags), did
decor_items = []


def decor_sprite(did, src):
    mid = src.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.LANCZOS)
    small = mid.resize((CANVAS, CANVAS), Image.Resampling.BOX)
    small = quantize(harden(small, 100), 40)
    b = bbox(small)
    if b is None:
        raise SystemExit(f'{did} rendered empty')
    dx = (CANVAS - b[0] - b[2]) // 2
    dy = (CANVAS - 1) - b[3]
    if b[1] + dy < 1 or b[0] + dx < 1 or b[2] + dx > CANVAS - 1:
        print(f'WARNING {did}: no room for the outline', b)
    canvas = Image.new('RGBA', (CANVAS, CANVAS), (0, 0, 0, 0))
    canvas.paste(small, (dx, dy))
    return outline(canvas)


rendered = meta.get('decor', {})
for did, (label, solid, packs, tags) in DECOR.items():
    units = DECOR_SIZE.get(did, DECOR_UNITS)
    if did in rendered and (RENDERS / f'{did}.png').exists() and rendered[did].get('units', DECOR_UNITS) != units:
        raise SystemExit(f'{did}: rendered {rendered[did]["units"]} units across, sprites.py says {units}')
    canvas = made_or_kept(did, lambda src: decor_sprite(did, src))
    if canvas is None:
        continue
    b = bbox(canvas)
    # units: the world size of the 64-pixel picture. solid: the player cannot walk through it.
    # packs: the environment packs it belongs to; tags: words to find it by; glow: the light it gives.
    entry = {'name': label, 'kind': 'decoration', 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]], 'units': units, 'solid': solid, 'packs': list(packs), 'tags': list(tags)}
    if did in GLOW:
        color, radius, strength = GLOW[did]
        entry['glow'] = {'color': color, 'radius': radius, 'strength': strength}
    sprites['sprites'][did] = entry
    sheet_items.append(canvas.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.NEAREST))
    decor_items.append((did, canvas))

# The exploding barrel: rendered like the decorations, but it is an object of its own.
canvas = made_or_kept('barrel', lambda src: decor_sprite('barrel', src))
if canvas is not None:
    b = bbox(canvas)
    sprites['sprites']['barrel'] = {'name': 'Exploding barrel', 'kind': 'object', 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]], 'units': DECOR_UNITS, 'solid': True}
    sheet_items.append(canvas.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.NEAREST))

# --------------------------------------------------------------------- story items
# Documents and artifacts are finished like the pickups (at the pickups' scale), the wall
# terminal like the switches, the computer console like the decorations. If a render is
# missing, the sprite already in the project is kept as it is.

STORY = {
    # id: (name, width of the item in map units, kind)
    'doc_paper': ('Handwritten note', 0.26, 'document'),
    'doc_notebook': ('Leather journal', 0.24, 'document'),
    'doc_folder': ('Folder', 0.28, 'document'),
    'doc_classified': ('Classified file', 0.28, 'document'),
    'doc_clipboard': ('Medical record', 0.22, 'document'),
    'doc_envelope': ('Sealed letter', 0.26, 'document'),
    'doc_newspaper': ('Newspaper', 0.26, 'document'),
    'doc_recorder': ('Tape recorder', 0.26, 'document'),
    'doc_tablet': ('Data pad', 0.22, 'document'),
    'artifact_idol': ('Golden idol', 0.2, 'artifact'),
    'artifact_orb': ('Glowing orb', 0.18, 'artifact'),
    'artifact_crystal': ('Violet crystal', 0.24, 'artifact'),
    'artifact_tablet': ('Stone tablet', 0.24, 'artifact'),
    'artifact_skull': ('Horned skull', 0.3, 'artifact'),
    'artifact_amulet': ('Amulet', 0.24, 'artifact'),
    'artifact_chip': ('Data chip', 0.27, 'artifact'),
    'artifact_device': ('Alien device', 0.26, 'artifact'),
}
for sid, (label, width_units, kind) in STORY.items():
    canvas = made_or_kept(sid, lambda src: pickup_sprite(src, width_units))
    if canvas is None:
        continue
    b = bbox(canvas)
    sprites['sprites'][sid] = {'name': label, 'kind': kind, 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]]}
    sheet_items.append(canvas.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.NEAREST))

canvas = made_or_kept('wall_terminal', wall_sprite)
if canvas is not None:
    b = bbox(canvas)
    sprites['sprites']['wall_terminal'] = {'name': 'Wall terminal', 'kind': 'wall', 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]]}
    sheet_items.append(canvas.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.NEAREST))

canvas = made_or_kept('terminal_console', lambda src: decor_sprite('terminal_console', src))
if canvas is not None:
    b = bbox(canvas)
    sprites['sprites']['terminal_console'] = {'name': 'Computer console', 'kind': 'terminal', 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]], 'units': DECOR_UNITS, 'solid': True}
    sheet_items.append(canvas.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.NEAREST))
    decor_items.append(('terminal_console', canvas))

(SPRITE_DIR / 'sprites.json').write_bytes((json.dumps(sprites, indent=1) + '\n').encode())

# Decorations review sheet: 4x, on mid grey, the 1 x 1 unit picture outlined, with ids.
if decor_items:
    cols, cell, pad = 5, CANVAS * 4, 18
    rows = math.ceil(len(decor_items) / cols)
    dsheet = Image.new('RGB', (cols * (cell + 8) + 8, rows * (cell + pad + 8) + 8), (128, 128, 128))
    draw = ImageDraw.Draw(dsheet)
    for k, (did, im) in enumerate(decor_items):
        x = 8 + (k % cols) * (cell + 8)
        y = 8 + (k // cols) * (cell + pad + 8)
        draw.rectangle([x - 1, y - 1, x + cell, y + cell], outline=(110, 110, 110))
        big = im.resize((cell, cell), Image.Resampling.NEAREST)
        dsheet.paste(big, (x, y), big)
        draw.text((x + 2, y + cell + 4), did, fill=(20, 20, 20))
    dsheet.save(OUT_DIR / 'decor_sheet.png')

# --------------------------------------------------------------------- review sheet

cell = 256
cols = 6
rows = math.ceil(len(sheet_items) / cols)
sheet = Image.new('RGB', (cols * cell, rows * cell), (58, 52, 48))
for k, im in enumerate(sheet_items):
    im = im.copy()
    im.thumbnail((cell - 8, cell - 8), Image.Resampling.NEAREST)
    x = (k % cols) * cell + (cell - im.width) // 2
    y = (k // cols) * cell + (cell - im.height) // 2
    sheet.paste(im, (x, y), im)
sheet.save(OUT_DIR / 'sprites_sheet.png')
print('SPRITES DONE', len(weapons['weapons']), 'weapons,', len(sprites['sprites']), 'sprites,', len(enemies_out['enemies']), 'enemies')
