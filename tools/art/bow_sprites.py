#!/usr/bin/env python3
"""
Turns the bow and crossbow renders from tools/art/bows.py into the game's pictures, paints
the wood-splinter impact effect in code, and adds them all to weapons.json and sprites.json.
Entries already in those files are left exactly as they are; this only adds (or refreshes
its own). Everything here is original and made by this project. See ASSET_LICENSES.md.

Run from the project root, after bows.py and after sprites.py (which rewrites both files):
  python tools/art/bow_sprites.py [renderDir]
  python tools/art/bow_sprites.py --preview     only the hand review sheets (tools/art/out/hands/hands-*.png)

Only what was rendered is remade: a frame or lying item without a render keeps its picture
(and its entry). First-person frames store the player's hands as grey shading with a code in
the alpha channel, like the guns' (see sprites.py); the review sheets show them coloured the
way the game does it, in several skin, glove and robot tones.

Writes:
  src/assets/builtin/weapons/<id>_<frame>.png   first-person frames, cropped
  src/assets/builtin/weapons/weapons.json       their offsets, muzzle points and aim points
  src/assets/builtin/sprites/<id>.png           pickups, arrows, bolts and effects (64 x 64)
  src/assets/builtin/sprites/sprites.json       their names, kinds, boxes, packs and tags
  test-results/bows.png, crossbows.png, arrows.png   contact sheets for review
  tools/art/out/hands/hands-*.png               every weapon's hands, recoloured, for review
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
PREVIEW_ONLY = '--preview' in sys.argv
RENDERS = Path(ARGS[0]) if ARGS else ROOT / 'tools' / 'art' / 'out' / 'renders'
WEAPON_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'weapons'
SPRITE_DIR = ROOT / 'src' / 'assets' / 'builtin' / 'sprites'
SHEET_DIR = ROOT / 'test-results'
SHEET_DIR.mkdir(parents=True, exist_ok=True)
HAND_SHEETS = ROOT / 'tools' / 'art' / 'out' / 'hands'  # test-results is emptied by every Playwright run
HAND_SHEETS.mkdir(parents=True, exist_ok=True)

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


# The tones of the review sheets: (shadow, base, highlight) for each code's ramp.
SKIN_TONES = {
    'medium skin': ((52, 30, 22), (176, 122, 92), (240, 200, 170)),
    'light skin': ((70, 42, 34), (222, 176, 150), (255, 236, 220)),
    'dark skin': ((28, 16, 12), (110, 70, 48), (196, 150, 120)),
    'robot steel': ((30, 34, 40), (140, 148, 160), (235, 240, 250)),
    'alien green': ((18, 40, 22), (96, 160, 90), (210, 250, 190)),
}
GLOVE = ((10, 10, 12), (48, 46, 44), (130, 125, 118))
SLEEVE_OLIVE = ((24, 28, 14), (84, 92, 52), (170, 178, 120))


def nail_tone(tone):
    """Nails: the skin's ramp, a little paler."""
    return tuple(tuple(round(c * 0.6 + w * 0.4) for c, w in zip(col, (255, 228, 220))) for col in tone)


def tones_for(name):
    """Each body code's ramp for one review row: a bare skin tone, a full glove or a fingerless one."""
    if name == 'black leather glove':
        return {254: GLOVE, 253: GLOVE, 252: GLOVE, 251: GLOVE, 250: SLEEVE_OLIVE}
    if name == 'fingerless glove':
        t = SKIN_TONES['medium skin']
        return {254: GLOVE, 253: nail_tone(t), 252: t, 251: GLOVE, 250: SLEEVE_OLIVE}
    t = SKIN_TONES[name]
    return {254: t, 253: nail_tone(t), 252: t, 251: t, 250: SLEEVE_OLIVE}


def flying_sprite(src):
    """Drawn at a fixed scale (0.5 m across): shrink straight to 64 x 64, keeping the thin shaft."""
    mid = src.resize((CANVAS * 4, CANVAS * 4), Image.Resampling.LANCZOS)
    small = mid.resize((CANVAS, CANVAS), Image.Resampling.BOX)
    return outline(quantize(harden(small, 70), 32))


# --------------------------------------------------------------------- weapons

meta_path = RENDERS / 'bows.json'
meta = json.loads(meta_path.read_text()) if meta_path.exists() and not PREVIEW_ONLY else {'view': {}, 'pickups': {}}
weapons_path = WEAPON_DIR / 'weapons.json'
weapons = json.loads(weapons_path.read_text())
view_items = {}
made_frames = 0
for wid, frames in [(b, BOW_FRAMES) for b in BOWS] + [(x, XBOW_FRAMES) for x in XBOWS]:
    info_all = meta['view'].get(wid, {})
    entry = weapons['weapons'].setdefault(wid, {})
    for frame in frames:
        info = info_all.get(frame)
        src_path, id_path = RENDERS / f'view_{wid}_{frame}.png', RENDERS / f'view_{wid}_{frame}_id.png'
        if info is None or not src_path.exists():
            # Not rendered this time: keep the picture and entry already made.
            if frame not in entry:
                raise SystemExit(f'{wid} {frame}: no render and no picture yet, run tools/art/bows.py first')
            e = entry[frame]
            small = Image.new('RGBA', (BASE_W, BASE_H), (0, 0, 0, 0))
            small.paste(Image.open(WEAPON_DIR / e['file']).convert('RGBA'), (e['x'], e['y']))
            view_items[(wid, frame)] = (small, e)
            continue
        if not id_path.exists():
            raise SystemExit(f'{wid} {frame}: no body-part map ({id_path.name}); render it with tools/art/bows.py')
        small = finish_view(Image.open(src_path), Image.open(id_path))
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
        made_frames += 1
if not PREVIEW_ONLY:
    weapons_path.write_text(json.dumps(weapons, indent=1) + '\n', newline='\n')

# --------------------------------------------------------------------- pickups, arrows, effects

sprites_path = SPRITE_DIR / 'sprites.json'
sprites = json.loads(sprites_path.read_text())
made = {}


def made_or_kept(sid, make):
    """The sprite from its render, or (not rendered this time) the one already in the project."""
    src = RENDERS / f'{sid}.png'
    if src.exists() and not PREVIEW_ONLY:
        canvas = make(Image.open(src).convert('RGBA'))
        canvas.save(SPRITE_DIR / f'{sid}.png', optimize=True)
        return canvas
    return Image.open(SPRITE_DIR / f'{sid}.png').convert('RGBA')


for pid, (label, width, packs, tags) in PICKUPS.items():
    canvas = made_or_kept(pid, lambda src: pickup_sprite(src, width))
    sprites['sprites'][pid] = {'name': label, 'kind': 'pickup', 'box': box_of(canvas), 'packs': packs, 'tags': tags}
    made[pid] = canvas
for fid, label in FLYING.items():
    canvas = made_or_kept(fid, flying_sprite)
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
    if not PREVIEW_ONLY:
        img.save(SPRITE_DIR / f'fx_splinter{i}.png', optimize=True)
    sprites['sprites'][f'fx_splinter{i}'] = {'name': f'Wood splinters {i + 1}', 'kind': 'effect'}
    made[f'fx_splinter{i}'] = img
if not PREVIEW_ONLY:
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
            c.alpha_composite(recolour_view(small, tones_for('medium skin')))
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

# --------------------------------------------------------------------- hand review sheets
# Every weapon (the guns too, from weapons.json), recoloured with the same ramp as the game.

GUNS = ['knife', 'axe', 'pistol', 'magnum', 'shotgun', 'double', 'rifle', 'smg', 'minigun', 'rocket', 'grenade', 'sniper', 'plasma']
ALL = GUNS + BOWS + XBOWS


def frame_of(wid, frame):
    if (wid, frame) in view_items:
        return view_items[(wid, frame)]
    e = weapons['weapons'][wid][frame]
    small = Image.new('RGBA', (BASE_W, BASE_H), (0, 0, 0, 0))
    small.paste(Image.open(WEAPON_DIR / e['file']).convert('RGBA'), (e['x'], e['y']))
    return small, e


def tile(wid, frame, tones, scale=1.0, label=None):
    small, e = frame_of(wid, frame)
    c = Image.new('RGBA', (BASE_W, BASE_H), (88, 94, 104, 255))
    c.alpha_composite(recolour_view(small, tones))
    c = c.convert('RGB')
    if scale != 1.0:
        c = c.resize((int(BASE_W * scale), int(BASE_H * scale)), Image.Resampling.LANCZOS)
    ImageDraw.Draw(c).text((4, 3), label or f'{wid}_{frame}', fill=(255, 255, 255))
    return c


def grid(tiles, cols, path):
    w, h = tiles[0].width, tiles[0].height
    rows = math.ceil(len(tiles) / cols)
    sheet = Image.new('RGB', (cols * w, rows * h), (30, 30, 30))
    for k, t in enumerate(tiles):
        sheet.paste(t, ((k % cols) * w, (k // cols) * h))
    sheet.save(path)


def fire_frame(wid):
    frames = weapons['weapons'][wid]
    return 'fire1' if 'fire1' in frames else next(f for f in frames if f != 'idle')


medium = tones_for('medium skin')
# Every weapon's idle and first firing frame, medium skin and an olive sleeve.
grid([tile(w, f, medium, 0.5) for w in ALL for f in ('idle', fire_frame(w))], 8, HAND_SHEETS / 'hands-all.png')
# Every frame of every weapon (reloads included), at full size, one sheet per weapon group.
for group, ids in (('guns', GUNS), ('bows', BOWS), ('crossbows', XBOWS)):
    grid([tile(w, f, medium, 0.5) for w in ids for f in weapons['weapons'][w]], 8, HAND_SHEETS / f'hands-frames-{group}.png')
# Three weapons in each tone.
TONE_ROWS = list(SKIN_TONES) + ['black leather glove', 'fingerless glove']
TONE_WEAPONS = (('pistol', 'idle'), ('shotgun', 'idle'), ('longbow', 'draw2'))
grid([tile(w, f, tones_for(t), 0.75, f'{t}: {w}') for t in TONE_ROWS for w, f in TONE_WEAPONS], 3, HAND_SHEETS / 'hands-tones.png')
# The codes themselves, in flat colours, to check each part is where it should be.
FLAT = {254: (230, 60, 50), 253: (60, 230, 80), 252: (60, 90, 240), 251: (240, 220, 40), 250: (220, 60, 220)}
flat = {c: (col, col, col) for c, col in FLAT.items()}
grid([tile(w, 'idle', flat, 0.5, f'{w} codes') for w in ALL], 8, HAND_SHEETS / 'hands-codes.png')
print('bow sprites done:', made_frames, 'frames made,', len(view_items), 'frames,', len(made), 'sprites; hand sheets in', HAND_SHEETS)
