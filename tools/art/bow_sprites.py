#!/usr/bin/env python3
"""
Turns the bow and crossbow renders from tools/art/bows.py into the game's pictures, paints
the wood-splinter impact effect in code, and adds them all to weapons.json and sprites.json.
Entries already in those files are left exactly as they are; this only adds (or refreshes
its own). Everything here is original and made by this project. See ASSET_LICENSES.md.

Run from the project root, after bows.py and after sprites.py (which rewrites both files):
  python tools/art/bow_sprites.py [renderDir]

Writes:
  src/assets/builtin/weapons/<id>_<frame>.png   first-person frames, cropped
  src/assets/builtin/weapons/weapons.json       their offsets, muzzle points and aim points
  src/assets/builtin/sprites/<id>.png           pickups, arrows, bolts and effects (64 x 64)
  src/assets/builtin/sprites/sprites.json       their names, kinds, boxes, packs and tags
  test-results/bows.png, crossbows.png, arrows.png   contact sheets for review
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
RENDERS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'tools' / 'art' / 'out' / 'renders'
WEAPON_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'weapons'
SPRITE_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'sprites'
SHEET_DIR = ROOT / 'test-results'
SHEET_DIR.mkdir(parents=True, exist_ok=True)

BASE_W, BASE_H = 640, 400
CANVAS = 64
PX_PER_UNIT = 128

BOWS = ['shortbow', 'longbow', 'recurve', 'compound', 'huntbow', 'fantasybow', 'crudebow']
BOW_FRAMES = ['idle', 'draw1', 'draw2', 'fire1', 'aim']
XBOWS = ['crossbow', 'heavyxbow', 'repeater', 'handxbow', 'medievalxbow', 'huntxbow', 'fantasyxbow', 'crudexbow']
XBOW_FRAMES = ['idle', 'fire1', 'reload1', 'reload2', 'aim', 'aimfire']

ALL_PACKS = ['medieval', 'fantasy', 'prehistoric', 'ancient', 'hunting', 'postapoc']
PICKUPS = {
    # id: (name, width in map units, packs, tags)
    'pickup_shortbow': ('Shortbow', 0.36, ['prehistoric', 'medieval', 'ancient'], ['bow', 'wood', 'simple', 'small']),
    'pickup_longbow': ('Longbow', 0.48, ['medieval', 'ancient'], ['bow', 'yew', 'long', 'wood']),
    'pickup_recurve': ('Recurve bow', 0.42, ['ancient', 'medieval', 'hunting'], ['bow', 'recurve', 'laminated', 'wood']),
    'pickup_compound': ('Compound bow', 0.4, ['hunting'], ['bow', 'compound', 'modern', 'cams', 'sights']),
    'pickup_huntbow': ('Hunting bow', 0.42, ['hunting'], ['bow', 'traditional', 'leather', 'camo']),
    'pickup_fantasybow': ('Fantasy bow', 0.44, ['fantasy'], ['bow', 'magic', 'glow', 'runes', 'elven']),
    'pickup_crudebow': ('Improvised bow', 0.4, ['postapoc', 'prehistoric'], ['bow', 'scrap', 'pipe', 'tape', 'improvised']),
    'pickup_crossbow': ('Crossbow', 0.42, ['medieval', 'hunting'], ['crossbow', 'wood', 'steel']),
    'pickup_heavyxbow': ('Heavy crossbow', 0.48, ['medieval'], ['crossbow', 'heavy', 'crank', 'cranequin', 'steel']),
    'pickup_repeater': ('Repeating crossbow', 0.42, ['ancient', 'medieval'], ['crossbow', 'repeating', 'magazine', 'lever']),
    'pickup_handxbow': ('Compact crossbow', 0.26, ['hunting', 'fantasy'], ['crossbow', 'pistol', 'small', 'one-handed']),
    'pickup_medievalxbow': ('Medieval crossbow', 0.46, ['medieval'], ['crossbow', 'stirrup', 'decorated', 'wood']),
    'pickup_huntxbow': ('Hunting crossbow', 0.42, ['hunting'], ['crossbow', 'modern', 'scope', 'cams']),
    'pickup_fantasyxbow': ('Fantasy crossbow', 0.44, ['fantasy'], ['crossbow', 'magic', 'glow', 'runes', 'ornate']),
    'pickup_crudexbow': ('Improvised crossbow', 0.42, ['postapoc'], ['crossbow', 'scrap', 'leaf spring', 'improvised']),
    'ammo_arrows': ('Arrows', 0.34, ALL_PACKS, ['ammo', 'arrows', 'quiver']),
    'ammo_bolts': ('Bolts', 0.28, ALL_PACKS, ['ammo', 'bolts', 'crossbow']),
    'fx_arrow_stuck': ('Arrow (stuck)', 0.2, ALL_PACKS, ['ammo', 'arrow', 'recoverable']),
    'fx_quarrel_stuck': ('Bolt (stuck)', 0.16, ALL_PACKS, ['ammo', 'bolt', 'recoverable']),
}
FLYING = {'fx_arrow': 'Arrow', 'fx_quarrel': 'Crossbow bolt'}


# --------------------------------------------------------------------- finishing (as in sprites.py)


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


def box_of(im):
    b = bbox(im)
    return [b[0], b[1], b[2] - b[0], b[3] - b[1]]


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


def flying_sprite(src):
    """Drawn at a fixed scale (0.5 m across): shrink straight to 64 x 64, keeping the thin shaft."""
    mid = src.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.LANCZOS)
    small = mid.resize((CANVAS, CANVAS), Image.Resampling.BOX)
    return outline(quantize(harden(small, 70), 32))


# --------------------------------------------------------------------- weapons

meta = json.loads((RENDERS / 'bows.json').read_text())
weapons_path = WEAPON_DIR / 'weapons.json'
weapons = json.loads(weapons_path.read_text())
view_items = {}
for wid, frames in [(b, BOW_FRAMES) for b in BOWS] + [(x, XBOW_FRAMES) for x in XBOWS]:
    info_all = meta['view'].get(wid)
    if not info_all or any(f not in info_all for f in frames):
        raise SystemExit(f'{wid}: missing renders, run tools/art/bows.py first')
    entry = {}
    for frame in frames:
        info = info_all[frame]
        src = Image.open(RENDERS / f'view_{wid}_{frame}.png').convert('RGBA')
        small = quantize(harden(src.resize((BASE_W, BASE_H), Image.Resampling.BOX)), 72)
        b = bbox(small)
        if b is None:
            raise SystemExit(f'{wid} {frame} rendered empty')
        crop = small.crop(b)
        fname = f'{wid}_{frame}.png'
        crop.save(WEAPON_DIR / fname, optimize=True)
        mx, my = info['muzzle']
        e = {'file': fname, 'x': b[0], 'y': b[1], 'w': crop.width, 'h': crop.height, 'muzzle': [round(mx * BASE_W), round(my * BASE_H)]}
        if 'aim' in info:
            ax, ay = info['aim']
            e['aim'] = [round(ax * BASE_W), round(ay * BASE_H)]
        entry[frame] = e
        view_items[(wid, frame)] = (small, e)
    weapons['weapons'][wid] = entry
weapons_path.write_text(json.dumps(weapons, indent=1) + '\n', newline='\n')

# --------------------------------------------------------------------- pickups, arrows, effects

sprites_path = SPRITE_DIR / 'sprites.json'
sprites = json.loads(sprites_path.read_text())
made = {}
for pid, (label, width, packs, tags) in PICKUPS.items():
    canvas = pickup_sprite(Image.open(RENDERS / f'{pid}.png').convert('RGBA'), width)
    canvas.save(SPRITE_DIR / f'{pid}.png', optimize=True)
    sprites['sprites'][pid] = {'name': label, 'kind': 'pickup', 'box': box_of(canvas), 'packs': packs, 'tags': tags}
    made[pid] = canvas
for fid, label in FLYING.items():
    canvas = flying_sprite(Image.open(RENDERS / f'{fid}.png').convert('RGBA'))
    canvas.save(SPRITE_DIR / f'{fid}.png', optimize=True)
    sprites['sprites'][fid] = {'name': label, 'kind': 'effect'}
    made[fid] = canvas

# Wood splinters: a puff of pale dust with chips of wood flung out, spreading and falling.
rng = np.random.default_rng(1207)
chips = [(rng.uniform(0, math.tau), rng.uniform(0.55, 1.0), rng.uniform(2.0, 4.5), rng.integers(0, 3)) for _ in range(11)]
WOOD = [(176, 128, 72), (128, 84, 42), (214, 176, 116)]
for i in range(3):
    S = CANVAS
    cx, cy = S / 2, S / 2 + 6
    yy, xx = np.mgrid[0:S, 0:S].astype(float)
    g = rng.random((9, 9))
    n = np.kron(g, np.ones((8, 8)))[:S, :S]
    d = np.hypot(xx - cx, (yy - cy) * 1.2)
    r = 6 + i * 5
    dust = (1 - d / r + (n - 0.5) * 0.6) > (0.1 + i * 0.18)
    shade = 175 - d * 2.2 - i * 14 + (n - 0.5) * 30
    arr = np.zeros((S, S, 4), np.uint8)
    arr[..., 0] = np.clip(shade * 1.0, 0, 255)
    arr[..., 1] = np.clip(shade * 0.93, 0, 255)
    arr[..., 2] = np.clip(shade * 0.8, 0, 255)
    arr[..., 3] = np.where(dust, 255, 0)
    img = Image.fromarray(arr)
    draw = ImageDraw.Draw(img)
    for a, speed, length, c in chips:
        dist = (5 + i * 9) * speed
        x = cx + math.cos(a) * dist
        y = cy + math.sin(a) * dist * 0.8 + i * i * 2.5 * speed  # they fall as they fly
        spin = a + i * 0.9 * speed
        dx, dy = math.cos(spin) * length, math.sin(spin) * length
        draw.line([(x - dx, y - dy), (x + dx, y + dy)], fill=WOOD[c] + (255,), width=1)
        draw.point([(x + dx, y + dy)], fill=(80, 52, 26, 255))
    img = outline(img, (40, 28, 16, 255)) if i == 0 else img
    img.save(SPRITE_DIR / f'fx_splinter{i}.png', optimize=True)
    sprites['sprites'][f'fx_splinter{i}'] = {'name': f'Wood splinters {i + 1}', 'kind': 'effect'}
    made[f'fx_splinter{i}'] = img
sprites_path.write_text(json.dumps(sprites, indent=1) + '\n', newline='\n')

# --------------------------------------------------------------------- contact sheets


def view_sheet(ids, frames, path, scale=0.5):
    cw, ch = int(BASE_W * scale), int(BASE_H * scale)
    pick = CANVAS * 2
    sheet = Image.new('RGB', (len(frames) * cw + pick + 8, len(ids) * ch), (30, 30, 30))
    d = ImageDraw.Draw(sheet)
    for row, wid in enumerate(ids):
        for col, frame in enumerate(frames):
            small, e = view_items[(wid, frame)]
            c = Image.new('RGBA', (BASE_W, BASE_H), (88, 94, 104, 255))
            c.alpha_composite(small)
            cd = ImageDraw.Draw(c)
            mx, my = e['muzzle']
            cd.ellipse([mx - 4, my - 4, mx + 4, my + 4], outline=(255, 40, 40), width=2)
            if 'aim' in e:
                ax, ay = e['aim']
                cd.line([ax - 12, ay, ax + 12, ay], fill=(60, 255, 60), width=1)
                cd.line([ax, ay - 12, ax, ay + 12], fill=(60, 255, 60), width=1)
            sheet.paste(c.convert('RGB').resize((cw, ch), Image.Resampling.LANCZOS), (col * cw, row * ch))
            d.text((col * cw + 4, row * ch + 3), f'{wid}_{frame}', fill=(255, 255, 255))
        p = made[f'pickup_{wid}']
        bg = Image.new('RGBA', (CANVAS, CANVAS), (70, 66, 60, 255))
        bg.alpha_composite(p)
        sheet.paste(bg.convert('RGB').resize((pick, pick), Image.Resampling.NEAREST), (len(frames) * cw + 4, row * ch + (ch - pick) // 2))
    sheet.save(path)


view_sheet(BOWS, BOW_FRAMES, SHEET_DIR / 'bows.png')
view_sheet(XBOWS, XBOW_FRAMES, SHEET_DIR / 'crossbows.png')
items = ['fx_arrow', 'fx_quarrel', 'fx_arrow_stuck', 'fx_quarrel_stuck', 'ammo_arrows', 'ammo_bolts', 'fx_splinter0', 'fx_splinter1', 'fx_splinter2']
sheet = Image.new('RGB', (len(items) * (CANVAS * 3 + 8), CANVAS * 3 + 20), (30, 30, 30))
d = ImageDraw.Draw(sheet)
for k, sid in enumerate(items):
    bg = Image.new('RGBA', (CANVAS, CANVAS), (70, 66, 60, 255))
    bg.alpha_composite(made[sid])
    sheet.paste(bg.convert('RGB').resize((CANVAS * 3, CANVAS * 3), Image.Resampling.NEAREST), (k * (CANVAS * 3 + 8) + 4, 16))
    d.text((k * (CANVAS * 3 + 8) + 4, 2), sid, fill=(255, 255, 255))
sheet.save(SHEET_DIR / 'arrows.png')
print('bow sprites done:', len(view_items), 'frames,', len(made), 'sprites')
