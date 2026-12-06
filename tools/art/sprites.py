#!/usr/bin/env python3
"""
Turns the Blender renders from tools/art/models.py into the game's pixel-art
sprites, and paints the effect sprites (bullet puffs, explosion, rocket) in code.
Everything here is original and made by this project. See ASSET_LICENSES.md.

Run from the project root, after models.py:
  python tools/art/sprites.py [renderDir]

Writes:
  src/assets/builtin/weapons/<weapon>_<frame>.png   first-person frames, cropped
  src/assets/builtin/weapons/weapons.json            frame offsets and muzzle points
  src/assets/builtin/sprites/<id>.png                64 x 64 world sprites
  src/assets/builtin/sprites/sprites.json            names and world sizes
  tools/art/out/sprites_sheet.png                    review sheet
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
RENDERS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'tools' / 'art' / 'out' / 'renders'
WEAPON_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'weapons'
SPRITE_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'sprites'
OUT_DIR = ROOT / 'tools' / 'art' / 'out'
for d in (WEAPON_DIR, SPRITE_DIR, OUT_DIR):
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


# --------------------------------------------------------------------- weapons

meta = json.loads((RENDERS / 'renders.json').read_text())
weapons = {'base': [BASE_W, BASE_H], 'weapons': {}}
sheet_items = []
for name, frames in meta['view'].items():
    entry = {}
    for frame, info in frames.items():
        src = Image.open(RENDERS / f'view_{name}_{frame}.png').convert('RGBA')
        small = src.resize((BASE_W, BASE_H), Image.Resampling.BOX)
        small = quantize(harden(small), 72)
        box = bbox(small)
        if box is None:
            raise SystemExit(f'{name} {frame} rendered empty')
        crop = small.crop(box)
        fname = f'{name}_{frame}.png'
        crop.save(WEAPON_DIR / fname, optimize=True)
        mx, my = info['muzzle']
        entry[frame] = {
            'file': fname,
            'x': box[0], 'y': box[1], 'w': crop.width, 'h': crop.height,
            'muzzle': [round(mx * BASE_W), round(my * BASE_H)],
        }
        if frame in ('idle', 'fire1'):
            sheet_items.append(small)
    weapons['weapons'][name] = entry
(WEAPON_DIR / 'weapons.json').write_text(json.dumps(weapons, indent=1) + '\n')

# --------------------------------------------------------------------- pickups

PICKUPS = {
    # id: (name, width of the item in map units)
    'pickup_knife': ('Knife', 0.24),
    'pickup_pistol': ('Pistol', 0.24),
    'pickup_shotgun': ('Shotgun', 0.46),
    'pickup_rifle': ('Assault rifle', 0.46),
    'pickup_minigun': ('Minigun', 0.48),
    'pickup_rocket': ('Rocket launcher', 0.48),
    'pickup_health': ('Health pack', 0.34),
    'pickup_armor': ('Armor', 0.3),
}
sprites = {'canvas': CANVAS, 'unitsPerCanvas': CANVAS / PX_PER_UNIT, 'sprites': {}}
for pid, (label, width_units) in PICKUPS.items():
    src = Image.open(RENDERS / f'{pid}.png').convert('RGBA')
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
    canvas = outline(canvas)
    canvas.save(SPRITE_DIR / f'{pid}.png', optimize=True)
    b = bbox(canvas)
    # box: the visible part of the picture (x, y, w, h), used for map icons.
    sprites['sprites'][pid] = {'name': label, 'kind': 'pickup', 'box': [b[0], b[1], b[2] - b[0], b[3] - b[1]]}
    sheet_items.append(canvas.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.NEAREST))

# --------------------------------------------------------------------- effects
# Painted in code with a fixed random seed, so every run gives the same pixels.

rng = np.random.default_rng(1207)


def blob_mask(size, radius, cx, cy, wobble, seed):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    ang = np.arctan2(yy - cy, xx - cx)
    amp = rng.random(5)
    phase = rng.random(5) * math.tau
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
    img.save(SPRITE_DIR / f'fx_puff{i}.png', optimize=True)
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
    img.save(SPRITE_DIR / f'fx_boom{i}.png', optimize=True)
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
img.save(SPRITE_DIR / 'fx_rocket.png', optimize=True)
sprites['sprites']['fx_rocket'] = {'name': 'Rocket', 'kind': 'effect'}
sheet_items.append(img.resize((S * 4, S * 4), Image.Resampling.NEAREST))

(SPRITE_DIR / 'sprites.json').write_text(json.dumps(sprites, indent=1) + '\n')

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
print('SPRITES DONE', len(weapons['weapons']), 'weapons,', len(sprites['sprites']), 'sprites')
