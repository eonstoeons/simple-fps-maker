#!/usr/bin/env python3
"""
Turns the "Max ammo box" render from tools/art/max_ammo.py into the game's 64 x 64 pickup
picture and adds it to sprites.json. Every other entry in sprites.json is left as it is.
Original, made by this project; see ASSET_LICENSES.md.

Run from the project root, after max_ammo.py and after sprites.py (which rewrites sprites.json):
  python tools/art/max_ammo_sprite.py [renderDir]     (default tools/art/out/max_ammo)

Writes:
  src/assets/builtin/sprites/ammo_all.png
  src/assets/builtin/sprites/sprites.json   (its "ammo_all" entry)
  tools/art/out/max_ammo/review.png          the picture, large and beside the other ammo, for review
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
RENDERS = Path(ARGS[0]) if ARGS else ROOT / 'tools' / 'art' / 'out' / 'max_ammo'
SPRITE_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'sprites'
CANVAS = 64
PX_PER_UNIT = 128
WIDTH_UNITS = 0.42  # a little narrower than the large medkit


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


def main():
    src = Image.open(RENDERS / 'ammo_all.png').convert('RGBA')
    im = pickup_sprite(src, WIDTH_UNITS)
    im.save(SPRITE_DIR / 'ammo_all.png', optimize=True)
    b = im.getchannel('A').getbbox()
    path = SPRITE_DIR / 'sprites.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    data['sprites']['ammo_all'] = {
        'name': 'Max ammo box',
        'kind': 'pickup',
        'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]],
        'tags': ['ammo', 'max', 'all', 'crate', 'supply', 'refill'],
    }
    path.write_bytes((json.dumps(data, indent=1) + '\n').encode())
    # Review: the new picture beside the other ammo pickups, each scaled up 4 times without smoothing.
    others = ['ammo_bullets', 'ammo_shells', 'ammo_rockets', 'ammo_heavy', 'ammo_grenades', 'ammo_cells', 'ammo_arrows', 'ammo_bolts']
    tiles = [im] + [Image.open(SPRITE_DIR / f'{o}.png').convert('RGBA') for o in others if (SPRITE_DIR / f'{o}.png').exists()]
    sheet = Image.new('RGBA', (len(tiles) * CANVAS * 4, CANVAS * 4), (70, 70, 74, 255))
    for i, t in enumerate(tiles):
        sheet.alpha_composite(t.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.NEAREST), (i * CANVAS * 4, 0))
    sheet.save(RENDERS / 'review.png')
    print(f'ammo_all.png: box {data["sprites"]["ammo_all"]["box"]}, {(SPRITE_DIR / "ammo_all.png").stat().st_size} bytes')


main()
