#!/usr/bin/env python3
"""Starter texture set for Simple FPS Maker.

Procedurally paints 20 original 64x64 pixel-art textures (walls, doors, floors,
ceilings, trim) for a gritty 1990s-style 2.5D horror shooter, using only numpy
and Pillow. Every texture tiles seamlessly in both directions: all noise lives on
a 64x64 torus and every drawing helper wraps around the edges.

Outputs (paths relative to the project root):
  src/assets/builtin/textures/<id>.png     one 64x64 RGB PNG per texture
  src/assets/builtin/textures/textures.json  id / name / category / mean colour
  tools/art/out/contact_sheet.png          4x review grid + 2x2 tiled seam check

All randomness is seeded, so re-running produces byte-identical files.
Run from the project root:   python tools/art/textures.py
"""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

S = 64
ROOT = Path(__file__).resolve().parents[2]
TEX_DIR = ROOT / "src" / "assets" / "builtin" / "textures"
OUT_DIR = ROOT / "tools" / "art" / "out"

YY, XX = np.mgrid[0:S, 0:S]


# ---------------------------------------------------------------------------
# Noise (all periodic on the 64x64 torus)
# ---------------------------------------------------------------------------

def rng(seed):
    return np.random.default_rng(seed)


def value_noise(cx, cy, seed):
    """Smooth value noise with cx x cy lattice cells that wraps at 64 px."""
    g = rng(seed).random((cy, cx))

    def axis(c):
        u = np.arange(S) * c / S
        i0 = np.floor(u).astype(int)
        f = u - i0
        return i0 % c, (i0 + 1) % c, f * f * (3 - 2 * f)

    y0, y1, fy = axis(cy)
    x0, x1, fx = axis(cx)
    fx, fy = fx[None, :], fy[:, None]
    top = g[np.ix_(y0, x0)] * (1 - fx) + g[np.ix_(y0, x1)] * fx
    bot = g[np.ix_(y1, x0)] * (1 - fx) + g[np.ix_(y1, x1)] * fx
    return top * (1 - fy) + bot * fy


def fbm(cells, octaves, seed, gain=0.5, aspect=(1.0, 1.0)):
    """Fractal periodic noise normalised to 0..1.

    aspect=(ax, ay) scales the lattice per axis: (4, 0.5) gives vertical streaks,
    (0.5, 4) horizontal grain."""
    total = np.zeros((S, S))
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        c = cells * 2 ** o
        cx = int(max(1, min(S, round(c * aspect[0]))))
        cy = int(max(1, min(S, round(c * aspect[1]))))
        total += amp * value_noise(cx, cy, seed * 131 + o * 17)
        norm += amp
        amp *= gain
    total /= norm
    return (total - total.min()) / (total.max() - total.min() + 1e-9)


def white(seed):
    """Per-pixel uniform noise 0..1 (trivially tileable)."""
    return rng(seed).random((S, S))


def _bayer(n):
    if n == 1:
        return np.zeros((1, 1))
    b = _bayer(n // 2)
    return np.block([[4 * b, 4 * b + 2], [4 * b + 3, 4 * b + 1]])


BAYER = (np.tile(_bayer(8), (S // 8, S // 8)) + 0.5) / 64.0


# ---------------------------------------------------------------------------
# Palette ramps (dark -> light). Muted, slightly desaturated 90s-shooter tones.
# ---------------------------------------------------------------------------

def ramp(keys, n):
    """n-colour ramp interpolated through space-separated hex key colours."""
    k = np.array([[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in keys.split()], float)
    t = np.linspace(0, 1, n)
    pos = np.linspace(0, 1, len(k))
    return np.rint(np.stack([np.interp(t, pos, k[:, ch]) for ch in range(3)], 1)).astype(np.uint8)


PAL = {
    # walls
    "concrete":     ramp("26251f 46443e 66635b 85817a a19d92 b9b4a6", 8),
    "concrete_wet": ramp("201f1b 36332c 4d493f 655f52 7a7364", 7),
    "brick":        ramp("211310 381e18 4c2a21 5d3429 6c4033 7a4e3f", 8),
    "brick_dark":   ramp("1c110e 2f1b16 42251d 532f25 613b2f", 7),
    "brick_chip":   ramp("45291f 63402f 7f553f 92664e", 5),
    "mortar":       ramp("2c2b28 4a4843 67645c 817d73 958f84", 6),
    "hosp_plaster": ramp("4d4c40 6f6d5c 8f8c77 a8a58d bab69c c6c2a8", 8),
    "hosp_stain":   ramp("463e30 625746 7d715b 92876f a29882", 7),
    "hosp_tile":    ramp("3d4a40 586a5c 768a78 90a390 a6b6a2 b6c4b0", 8),
    "hosp_trim":    ramp("1e2826 2f3d39 425550 586e66 6e857b", 6),
    "hosp_base":    ramp("191d1c 272d2b 383f3c 4b524e", 5),
    "grout":        ramp("34342d 4c4b42 64635a 7a786d", 5),
    "steel":        ramp("1c2026 30363e 474f59 5f6874 78828e 919aa5 a5adb6", 9),
    "rust":         ramp("27150d 422214 5e301b 784025 8c5030 9a603c", 8),
    "rust_orange":  ramp("3b1f10 5e3016 7e4019 9a5222 ad6630 ba7a42", 8),
    "paint_old":    ramp("2a322f 3e4945 55615b 6b7771 818c85 939c95", 7),
    "stone":        ramp("232427 3a3c40 53555a 6c6e70 858684 9b9b96 aaa9a2", 9),
    "joint":        ramp("121314 1d1e20 2a2b2d 37383a", 4),
    "moss":         ramp("232a1a 343f24 47542e 5b6638 6c7544", 6),
    "lab":          ramp("454b50 676e73 878e92 a0a6a9 b2b7b9 bec2c2", 8),
    "lab_seam":     ramp("1f2327 30353a 444a50 5a6066", 5),
    "lab_rail":     ramp("2b3036 444b53 606870 7e868e 9aa1a8 b0b6bb", 7),
    "bunker":       ramp("25271f 3c3e32 545646 6c6d5a 82826c 96957e", 8),
    "hazard_y":     ramp("4a3c12 6e5a1a 907624 a88c32 b89e44", 6),
    "hazard_k":     ramp("181816 222220 2e2e2a 3c3b36", 4),
    "plaster_dmg":  ramp("3e3b34 5c5850 7a756a 948e80 a8a291 b6af9c", 8),
    "plaster_core": ramp("7e7a70 9a968a b0ac9f c0bcae", 4),
    "soot":         ramp("161514 211f1c 2e2b27 3d3933", 5),
    # doors
    "door_steel":   ramp("1e2125 33373d 4b5057 646a71 7d838a 949a9f a6abaf", 8),
    "door_dark":    ramp("17191c 24272b 33373c 444950 565c62", 6),
    "hdoor_paint":  ramp("3e4c40 586b5a 728774 8ba08b a0b39e b0c1ac", 8),
    "hdoor_frame":  ramp("2a2e30 41474a 5e6568 7b8386 959c9e", 6),
    "glass":        ramp("141b1f 1e292e 2a383e 3a4a50 54666a", 6),
    "primer":       ramp("4c4c48 66665f 7f7f77 95958c", 5),
    # floors
    "floor_conc":   ramp("2a2926 403e39 57554e 6e6b62 847f74 969084", 8),
    "tile_light":   ramp("615f53 7e7b6c 989584 aca896 bcb8a5", 7),
    "tile_dark":    ramp("2f3832 425049 566459 697769 7a8779", 7),
    "grout_dirty":  ramp("221f1a 312d26 433e34 555046", 5),
    "dirt":         ramp("221b14 33291f 463a2c 5a4b3a 6b5b47", 6),
    "grime":        ramp("2e2a22 433d32 595245 6d6656 7d7564", 6),
    "plate":        ramp("1e2125 30353b 464c53 5d646b 767d84 8e959b a2a8ad", 9),
    # ceilings
    "ceil_tile":    ramp("4c4a42 66635a 7f7c70 959183 a6a292 b4af9e", 8),
    "ceil_stain":   ramp("4b4434 665c47 80755d 958a70 a49a80", 6),
    "ceil_grid":    ramp("2e2e2c 464644 63625e 7f7e78 97958e", 6),
    "ceil_conc":    ramp("191918 252523 33322f 42413d 52504b 615e58", 8),
    "ceil_steel":   ramp("17191c 22262b 2f343a 3e444b 4f565e 626970", 8),
    "vent":         ramp("101112 1c1e21 2d3034 41454a 575c62 6c7177", 8),
    # trim
    "step_yellow":  ramp("4f4116 72601f 92792a a68d38 b49d4a", 6),
}


class Canvas:
    """A shade field (0..1) plus a material map; each material owns a colour ramp.

    Painting happens in shade space; render() quantises each pixel to its
    material's ramp with ordered (Bayer) dithering plus optional grain."""

    def __init__(self, base, shade=0.5):
        self.ramps = [PAL[base]]
        self.ids = {base: 0}
        self.shade = np.full((S, S), float(shade))
        self.mat = np.zeros((S, S), int)

    def paint(self, mask, name):
        if name not in self.ids:
            self.ids[name] = len(self.ramps)
            self.ramps.append(PAL[name])
        self.mat[mask] = self.ids[name]

    def is_(self, name):
        return self.mat == self.ids.get(name, -1)

    def render(self, dither=0.7, grain=0.3, seed=0):
        noise = white(seed) - 0.5
        v01 = np.clip(self.shade, 0, 1)
        out = np.zeros((S, S, 3), np.uint8)
        for i, rp in enumerate(self.ramps):
            sel = self.mat == i
            if not sel.any():
                continue
            n = len(rp)
            v = v01 * (n - 1) + dither * (BAYER - 0.5) + grain * noise
            idx = np.clip(np.floor(v + 0.5), 0, n - 1).astype(int)
            out[sel] = rp[idx[sel]]
        return out


# ---------------------------------------------------------------------------
# Wrapping geometry helpers
# ---------------------------------------------------------------------------

def shift(a, dy, dx):
    """Wrap-shift so that result[y, x] == a[y - dy, x - dx]."""
    return np.roll(a, (dy, dx), axis=(0, 1))


def erode(m):
    return m & shift(m, 1, 0) & shift(m, -1, 0) & shift(m, 0, 1) & shift(m, 0, -1)


def dilate(m):
    return m | shift(m, 1, 0) | shift(m, -1, 0) | shift(m, 0, 1) | shift(m, 0, -1)


def wrapd(a, c):
    return (a - c + S / 2) % S - S / 2


def disc(cx, cy, rad):
    return wrapd(XX, cx) ** 2 + wrapd(YY, cy) ** 2 <= rad * rad


def rect(x, y, w, h):
    m = np.zeros((S, S), bool)
    m[np.ix_(np.arange(y, y + h) % S, np.arange(x, x + w) % S)] = True
    return m


def line_pts(x0, y0, x1, y1):
    n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
    xs = np.rint(np.linspace(x0, x1, n)).astype(int) % S
    ys = np.rint(np.linspace(y0, y1, n)).astype(int) % S
    return ys, xs


def emboss(raised, hi=0.15, lo=0.15, cast=0.0, cast_len=1):
    """Shade delta for a raised region lit from the top-left.

    Top/left edges of the region get +hi, bottom/right edges -lo, and pixels
    outside the region just below/right of it receive a fading drop shadow."""
    r = raised
    lit = r & ~(shift(r, 1, 0) & shift(r, 0, 1))
    dark = r & ~(shift(r, -1, 0) & shift(r, 0, -1))
    d = np.zeros((S, S))
    d[lit & ~dark] += hi
    d[dark & ~lit] -= lo
    if cast:
        done = r.copy()
        for k in range(1, cast_len + 1):
            ring = (shift(r, k, 0) | shift(r, 0, k) | shift(r, k, k)) & ~done
            d[ring] -= cast * (1 - (k - 1) / cast_len)
            done |= ring
    return d


def stamp(shade, x, y, head, shadow=None):
    """Draw a small sprite: `head` sets absolute shades, `shadow` adds deltas."""
    for (dx, dy), v in head.items():
        shade[(y + dy) % S, (x + dx) % S] = v
    for (dx, dy), v in (shadow or {}).items():
        shade[(y + dy) % S, (x + dx) % S] += v


RIVET_HEAD = {(0, 0): 0.92, (1, 0): 0.70, (0, 1): 0.70, (1, 1): 0.42}
RIVET_SHADOW = {(2, 0): -0.06, (2, 1): -0.22, (1, 2): -0.22, (2, 2): -0.24, (0, 2): -0.06}
BOLT_HEAD = {(0, 0): 0.50, (1, 0): 0.72, (2, 0): 0.62, (3, 0): 0.36,
             (0, 1): 0.72, (1, 1): 0.90, (2, 1): 0.62, (3, 1): 0.30,
             (0, 2): 0.58, (1, 2): 0.62, (2, 2): 0.44, (3, 2): 0.24,
             (0, 3): 0.36, (1, 3): 0.30, (2, 3): 0.24, (3, 3): 0.18}
BOLT_SHADOW = {(4, 1): -0.18, (4, 2): -0.22, (4, 3): -0.22, (4, 4): -0.2,
               (1, 4): -0.18, (2, 4): -0.22, (3, 4): -0.22}
SCREW_HEAD = {(0, 0): 0.62, (1, 0): 0.36, (0, 1): 0.36, (1, 1): 0.2}
SCREW_SHADOW = {(2, 1): -0.1, (1, 2): -0.1, (2, 2): -0.1}


# ---------------------------------------------------------------------------
# Weathering helpers: cracks, streaks, stains, rust
# ---------------------------------------------------------------------------

def crack(r, x, y, length, angle, wiggle=0.35, branch=0.07, _m=None, _depth=0):
    """Random-walk crack mask with occasional branches (wraps)."""
    m = np.zeros((S, S), bool) if _m is None else _m
    for _ in range(int(length)):
        angle += r.normal(0, wiggle)
        x += math.cos(angle)
        y += math.sin(angle)
        m[int(round(y)) % S, int(round(x)) % S] = True
        if _depth < 2 and r.random() < branch:
            crack(r, x, y, length * r.uniform(0.25, 0.5),
                  angle + r.choice((-1, 1)) * r.uniform(0.5, 1.1), wiggle, branch, m, _depth + 1)
    return m


def draw_crack(c, m, depth=0.3, hl=0.08):
    """Dark crack line with a lit lower lip."""
    c.shade[m] -= depth
    c.shade[shift(m, 1, 0) & ~m] += hl


def streak(field, r, x, y0, length, width=1, strength=1.0, wander=0.1):
    """Downward drip/stain streak into `field` (max-blended, fades with length)."""
    x = int(x)
    length = int(length)
    for k in range(length):
        if k and r.random() < wander:
            x += int(r.choice((-1, 1)))
        t = strength * (1.0 - k / length) ** 0.8
        for dx in range(int(width)):
            yy, xx = (int(y0) + k) % S, (x + dx) % S
            field[yy, xx] = max(field[yy, xx], t)


def blob_mask(seed, coverage, cells=3, octaves=4, jag=0.0, jag_seed=None):
    """Irregular blob mask covering roughly `coverage` of the tile."""
    f = fbm(cells, octaves, seed)
    if jag:
        f = f + (white(jag_seed or seed + 1) - 0.5) * jag
    return f > np.quantile(f, 1 - coverage)


def tide_ring(mask):
    """1-px outline of a stain (the darker tide line)."""
    return mask & ~erode(mask)


def specks(c, seed, density, amount, mask=None):
    """Sprinkle single-pixel pits (+ lit lower lip) for grain/aggregate."""
    p = white(seed) < density
    if mask is not None:
        p &= mask
    c.shade[p] -= amount
    c.shade[shift(p, 1, 1) & ~p] += amount * 0.3
    return p


def brick_layout(bw=16, bh=8, mortar=2, stagger=8, yoff=0):
    """Running-bond brick ids, face mask and local coords (wraps)."""
    yy = (YY + yoff) % S
    course = yy // bh
    lx = (XX + (course % 2) * stagger) % S
    bid = course * (S // bw) + lx // bw
    ux, uy = lx % bw, yy % bh
    face = (uy < bh - mortar) & (ux < bw - mortar)
    return bid, face, ux, uy


# ---------------------------------------------------------------------------
# Walls
# ---------------------------------------------------------------------------

def wall_concrete():
    r = rng(101)
    c = Canvas("concrete")
    c.shade = 0.5 + (fbm(4, 5, 1011) - 0.5) * 0.32 + (fbm(16, 2, 1012) - 0.5) * 0.10
    # faint plywood form seams (panels 64 x 32)
    for y in (0, 32):
        c.shade[y, :] -= 0.13
        c.shade[(y + 1) % S, :] += 0.05
    c.shade[:, 0] -= 0.11
    c.shade[:, 1] += 0.04
    specks(c, 1013, 0.010, 0.22)
    stain = np.zeros((S, S))
    # form-tie holes: round recess in a lighter grout plug, faint streak below
    holes = np.zeros((S, S), bool)
    for hx, hy in ((15, 14), (47, 15), (16, 46), (48, 47)):
        plug = disc(hx + 0.5, hy + 0.5, 3.0)
        c.shade[plug] += 0.06
        c.shade[plug & ~erode(plug)] -= 0.07
        hole = rect(hx, hy, 2, 2)
        holes |= hole
        c.shade[hole] = 0.16
        streak(stain, r, hx - 1, hy + 4, r.integers(14, 28), width=4, strength=r.uniform(0.3, 0.45), wander=0.1)
    c.shade += emboss(~holes, hi=0.16, lo=0.04) * dilate(holes)
    for _ in range(8):
        y0 = int(r.choice((1, 33))) + int(r.integers(0, 3))
        streak(stain, r, r.integers(0, S), y0, r.integers(10, 28), width=int(r.integers(1, 4)),
               strength=r.uniform(0.45, 0.85), wander=0.15)
    stain *= 0.5 + 0.5 * fbm(8, 2, 1014, aspect=(2, 0.25))
    damp = fbm(2, 4, 1015)
    c.shade -= stain * 0.28 + np.clip(damp - 0.6, 0, 1) * 0.55
    c.paint((stain > 0.42) & ~holes, "concrete_wet")
    return c.render(dither=0.6, grain=0.5, seed=1016)


def wall_brick():
    r = rng(202)
    c = Canvas("mortar")
    bid, face, ux, uy = brick_layout()
    nb = int(bid.max()) + 1
    tone = r.normal(0, 0.06, nb)
    burnt = r.random(nb) < 0.25
    c.paint(face, "brick")
    c.paint(face & burnt[bid], "brick_dark")
    c.shade = np.where(face, 0.54 + tone[bid], 0.5)
    c.shade += np.where(face, (fbm(8, 3, 2021) - 0.5) * 0.22, (fbm(16, 2, 2022) - 0.5) * 0.3)
    # chipped corners
    chip = np.zeros((S, S), bool)
    for b in r.choice(nb, 9, replace=False):
        cx, cy = int(r.choice((0, 13))), int(r.choice((0, 5)))
        ys, xs = np.nonzero((bid == b) & (ux == cx) & (uy == cy))
        if len(xs):
            chip |= disc(xs[0], ys[0], r.uniform(2.0, 3.4)) & (bid == b) & face
    c.paint(chip, "brick_chip")
    c.shade[chip] = 0.55 + (white(2023)[chip] - 0.5) * 0.4
    raised = face & ~chip
    c.shade += emboss(raised, hi=0.18, lo=0.2, cast=0.3)
    specks(c, 2024, 0.03, 0.15, face)
    # grime + soot streaks running down the wall
    g = fbm(3, 4, 2025)
    st = np.zeros((S, S))
    for _ in range(8):
        streak(st, r, r.integers(0, S), r.integers(0, S), r.integers(14, 34), width=int(r.integers(2, 6)),
               strength=r.uniform(0.5, 0.9), wander=0.1)
    st *= 0.4 + 0.6 * fbm(8, 2, 2026, aspect=(2, 0.25))
    c.shade -= np.clip(g - 0.5, 0, 1) * 0.6 + st * 0.26
    return c.render(dither=0.6, grain=0.35, seed=2027)


def wall_hospital():
    r = rng(303)
    c = Canvas("hosp_plaster")
    plaster = YY < 30
    trim = (YY >= 30) & (YY < 35)
    tiles = (YY >= 35) & (YY < 59)
    base = YY >= 59
    c.shade = 0.6 + (fbm(4, 4, 3031) - 0.5) * 0.2 + (fbm(16, 2, 3032) - 0.5) * 0.08
    # plaster: water damage seeping down from the ceiling line, scalloped tide line,
    # drips running further down
    seep = ((fbm(4, 4, 3034) + (white(3039) - 0.5) * 0.05 - YY / 26.0) > 0.3) & plaster
    st = np.zeros((S, S))
    for _ in range(7):
        streak(st, r, r.integers(0, S), r.integers(2, 10), r.integers(8, 22), width=int(r.integers(1, 3)),
               strength=r.uniform(0.5, 0.9), wander=0.18)
    st *= (0.45 + 0.55 * fbm(8, 2, 3033, aspect=(2, 0.25))) * plaster
    stain = np.maximum(st, seep * 0.5)
    c.shade -= stain * 0.16 + np.clip(fbm(3, 3, 3040) - 0.55, 0, 1) * 0.35 * plaster
    c.paint(seep | (plaster & (st + (BAYER - 0.5) * 0.3 > 0.45)), "hosp_stain")
    tide = seep & ~shift(seep, -1, 0) & ~shift(seep, -1, 1)
    c.shade[tide | (shift(tide, 1, 0) & seep)] -= 0.2
    draw_crack(c, crack(r, 40, 6, 14, 1.9, wiggle=0.4) & plaster, 0.22, 0.05)
    # chair-rail trim stripe
    c.paint(trim, "hosp_trim")
    for i, v in enumerate((0.88, 0.66, 0.56, 0.46, 0.2)):
        c.shade[30 + i, :] = v + (white(3035)[30 + i, :] - 0.5) * 0.08
    # glazed square tiles 8x8 with 1px grout
    ty, tx = (YY - 35) % 8, XX % 8
    tface = tiles & (ty < 7) & (tx < 7)
    tid = ((YY - 35) // 8) * 8 + XX // 8
    ttone = r.normal(0, 0.05, 64)
    c.paint(tiles & ~tface, "grout")
    c.paint(tface, "hosp_tile")
    c.shade[tiles] = np.where(tface, 0.6 + ttone[np.clip(tid, 0, 63)], 0.45)[tiles]
    c.shade[tiles] += ((fbm(8, 3, 3036) - 0.5) * 0.14)[tiles]
    c.shade += emboss(tface, hi=0.14, lo=0.14, cast=0.12) * tiles
    c.shade[tface & (tx == 1) & (ty == 1)] += 0.18          # glaze glint
    c.shade[35, :] -= 0.22                                   # trim casts a shadow
    c.shade[36, :] -= 0.08
    for x0, y0 in ((8, 43), (40, 35)):                        # a couple of cracked tiles
        draw_crack(c, crack(r, x0 + 1, y0 + 1, 9, 0.9, wiggle=0.5, branch=0.0) & tface, 0.3, 0.06)
    grime = np.zeros((S, S))
    for _ in range(6):
        streak(grime, r, r.integers(0, S), 36, r.integers(6, 20), width=int(r.integers(1, 3)),
               strength=r.uniform(0.4, 0.8))
    c.shade -= grime * 0.18 * tiles + np.clip(fbm(3, 4, 3037) - 0.55, 0, 1) * 0.4 * tiles
    # vinyl cove base
    c.paint(base, "hosp_base")
    for i, v in enumerate((0.8, 0.55, 0.5, 0.45, 0.25)):
        c.shade[59 + i, :] = v
    for _ in range(5):
        x = int(r.integers(0, S))
        c.shade[60 + int(r.integers(0, 3)), [x % S, (x + 1) % S, (x + 2) % S]] -= 0.25
    return c.render(dither=0.55, grain=0.3, seed=3038)


def wall_metal():
    r = rng(404)
    c = Canvas("steel")
    py = YY // 32
    lx = (XX - 16 * py) % S                                   # rows staggered by 16
    pid = py * 2 + lx // 32
    ux, uy = lx % 32, YY % 32
    gap = (ux == 31) | (uy == 31)
    tone = r.normal(0, 0.05, 4)
    c.shade = 0.5 + tone[pid] + (fbm(4, 3, 4041, aspect=(0.5, 4)) - 0.5) * 0.12
    c.shade += (white(4042) - 0.5) * 0.06
    raised = ~gap
    c.shade += emboss(raised, hi=0.22, lo=0.22)
    c.shade += emboss(erode(raised), hi=0.08, lo=0.08)
    c.shade[gap] = 0.06
    for _ in range(16):                                       # scratches
        x0, y0 = r.integers(0, S, 2)
        a, L = r.uniform(0, math.pi), r.integers(3, 10)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        ok = ~gap[ys, xs]
        c.shade[ys[ok], xs[ok]] += 0.14
        c.shade[(ys[ok] + 1) % S, xs[ok]] -= 0.05
    g = fbm(3, 4, 4043)
    st = np.zeros((S, S))
    for p in range(4):
        oy = (p // 2) * 32
        ox = (16 * (p // 2) + (p % 2) * 32) % S
        for rx, ry in ((3, 3), (14, 3), (26, 3), (3, 26), (14, 26), (26, 26)):
            stamp(c.shade, ox + rx, oy + ry, RIVET_HEAD, RIVET_SHADOW)
            if r.random() < 0.4:
                streak(st, r, ox + rx, oy + ry + 3, r.integers(4, 12), strength=0.8)
    c.shade -= np.clip(g - 0.55, 0, 1) * 0.4 + st * 0.15
    return c.render(dither=0.6, grain=0.2, seed=4044)


def wall_rust():
    r = rng(505)
    c = Canvas("rust")
    corr = -np.cos(2 * np.pi * (XX + 0.5) / 8) * 0.16        # vertical corrugation, lit from left
    c.shade = 0.5 + corr + (fbm(5, 4, 5051) - 0.5) * 0.35 + (white(5052) - 0.5) * 0.12
    c.paint(fbm(4, 4, 5053) > 0.55, "rust_orange")
    # peeling paint remnants
    pm = fbm(4, 5, 5054) + (white(5055) - 0.5) * 0.14
    paint = pm > 0.62
    paint &= ~((fbm(16, 2, 5056) > 0.8) & paint)              # rust blooms inside paint
    c.paint(paint, "paint_old")
    c.shade[paint] = (0.6 + corr * 0.9 + (fbm(8, 3, 5057) - 0.5) * 0.15)[paint]
    c.shade += emboss(paint, hi=0.12, lo=0.08, cast=0.2)
    # sheet overlap seam with bolts on the ribs
    c.shade[39, :] += 0.12
    c.shade[40, :] -= 0.32
    c.shade[41, :] -= 0.14
    st = np.zeros((S, S))
    for bx in (4, 20, 36, 52):
        stamp(c.shade, bx - 1, 35, BOLT_HEAD, BOLT_SHADOW)
        c.paint(rect(bx - 1, 35, 4, 4), "rust_orange")
        streak(st, r, bx, 39, r.integers(14, 30), width=2, strength=1.0, wander=0.08)
    for _ in range(8):
        streak(st, r, r.integers(0, S), r.integers(0, S), r.integers(8, 24), width=int(r.integers(1, 3)),
               strength=r.uniform(0.5, 0.9), wander=0.1)
    st *= 0.5 + 0.5 * fbm(8, 2, 5058, aspect=(2, 0.25))
    run = st > 0.35
    c.paint(run & paint, "rust_orange")
    c.shade[run & paint] = 0.45
    c.shade -= st * 0.18
    # two small rust-through holes
    for hx, hy in ((27, 54), (58, 13)):
        hole = rect(hx, hy, 3, 2) | rect(hx + 1, hy + 2, 1, 1) | rect(hx - 1, hy + 1, 1, 1)
        ring = dilate(dilate(hole)) & ~hole
        c.paint(dilate(dilate(hole)), "rust")
        c.shade[ring] -= 0.15
        c.shade[hole] = 0.02
        c.shade += emboss(~hole, hi=0.2, lo=0.05) * ring
    return c.render(dither=0.6, grain=0.4, seed=5059)


def wall_stone():
    r = rng(606)
    c = Canvas("stone")
    row_h = [15, 17, 14, 18]
    edges = np.cumsum([0] + row_h)
    rows = []
    for _ in row_h:
        xs = [0]
        while S - xs[-1] > 28:
            xs.append(xs[-1] + int(r.integers(13, min(27, S - xs[-1] - 12))))
        rows.append((np.array(xs[1:]), int(r.integers(0, S))))
    dx = (fbm(4, 3, 6061) - 0.5) * 4.0
    dy = (fbm(4, 3, 6062) - 0.5) * 4.0
    xd = np.floor(XX + dx).astype(int) % S
    yd = np.floor(YY + dy).astype(int) % S
    row = np.searchsorted(edges[1:-1], yd, side="right")
    sid = np.zeros((S, S), int)
    for ri, (bounds, off) in enumerate(rows):
        sel = row == ri
        sid[sel] = ri * 16 + np.searchsorted(bounds, (xd[sel] - off) % S, side="right")
    edge = (sid != shift(sid, 0, -1)) | (sid != shift(sid, -1, 0))
    joint = edge | shift(edge, 0, 1) | shift(edge, 1, 0)
    stone = ~joint
    tone = r.normal(0, 0.07, int(sid.max()) + 1)
    c.shade = 0.52 + tone[sid] + (fbm(6, 4, 6063) - 0.5) * 0.3 + (white(6064) - 0.5) * 0.1
    c.shade += emboss(stone, hi=0.2, lo=0.2, cast=0.5, cast_len=2)
    c.shade += emboss(erode(stone), hi=0.08, lo=0.1)
    c.paint(joint, "joint")
    specks(c, 6065, 0.03, 0.18, stone)
    for _ in range(3):
        draw_crack(c, crack(r, r.integers(0, S), r.integers(0, S), r.integers(6, 12), r.uniform(0, 6.28))
                   & stone, 0.3, 0.06)
    damp = fbm(3, 4, 6066)
    c.shade -= np.clip(damp - 0.55, 0, 1) * 0.5
    moss = (damp > 0.6) & dilate(joint) & (fbm(16, 2, 6067) > 0.4)
    c.paint(moss, "moss")
    c.shade[moss] = (0.45 + (white(6068) - 0.5) * 0.5)[moss]
    return c.render(dither=0.6, grain=0.35, seed=6069)


def wall_lab():
    r = rng(707)
    c = Canvas("lab")
    c.shade = 0.6 + (fbm(3, 4, 7071) - 0.5) * 0.14 + (fbm(16, 2, 7072) - 0.5) * 0.06
    seam = (XX % 32 == 0) | (YY == 0)
    c.shade += emboss(~seam, hi=0.10, lo=0.14, cast=0.12)
    c.paint(seam, "lab_seam")
    c.shade[seam] = 0.4
    # horizontal rail
    c.paint((YY >= 40) & (YY < 46), "lab_rail")
    for i, v in enumerate((0.9, 0.74, 0.62, 0.54, 0.42, 0.22)):
        c.shade[40 + i, :] = v + (white(7073)[40 + i, :] - 0.5) * 0.05
    c.shade[46, :] -= 0.2
    c.shade[47, :] -= 0.08
    c.shade[40:46, 0] -= 0.25
    c.shade[40:46, 32] -= 0.25
    for px0 in (0, 32):
        for sx, sy in ((4, 4), (27, 4), (4, 35), (27, 35), (4, 57), (27, 57)):
            stamp(c.shade, px0 + sx, sy, SCREW_HEAD, SCREW_SHADOW)
        for sx in (8, 24):
            stamp(c.shade, px0 + sx, 42, SCREW_HEAD, SCREW_SHADOW)
    # dirt: scuffs and grime mostly below the rail
    lower = YY >= 46
    c.shade -= np.clip(fbm(4, 4, 7074) - 0.5, 0, 1) * (0.35 + 0.3 * lower)
    for _ in range(9):
        x, y = int(r.integers(0, S)), int(r.integers(49, 62))
        L = int(r.integers(2, 7))
        c.shade[y, np.arange(x, x + L) % S] -= 0.22
    st = np.zeros((S, S))
    for px0 in (0, 32):
        for sx in (4, 27):
            streak(st, r, px0 + sx, 7, r.integers(4, 14), strength=0.7)
    c.shade -= st * 0.14
    return c.render(dither=0.5, grain=0.2, seed=7075)


def wall_bunker():
    r = rng(808)
    c = Canvas("bunker")
    joint = (YY % 32) < 3
    c.shade = 0.54 + (fbm(4, 5, 8081) - 0.5) * 0.3 + (fbm(16, 2, 8082) - 0.5) * 0.1
    board = ((YY % 32) % 7 == 2) & (fbm(8, 2, 8083, aspect=(1, 0.5)) > 0.4)
    c.shade[board & ~joint] -= 0.06
    specks(c, 8084, 0.012, 0.25, ~joint)
    c.shade += emboss(~joint, hi=0.16, lo=0.22, cast=0.32, cast_len=2)
    c.shade[joint] -= 0.1
    st = np.zeros((S, S))
    for _ in range(9):
        streak(st, r, r.integers(0, S), int(r.choice((3, 35))), r.integers(6, 26),
               width=int(r.integers(1, 4)), strength=r.uniform(0.4, 0.9), wander=0.1)
    st *= 0.5 + 0.5 * fbm(8, 2, 8085, aspect=(2, 0.25))
    c.shade -= st * 0.2
    # weathered hazard band
    band = (YY >= 47) & (YY <= 56)
    stripe = ((XX + YY) // 8) % 2 == 0
    wear = fbm(6, 4, 8086) + (white(8087) - 0.5) * 0.3
    worn = wear > 0.66
    worn |= ((YY == 47) | (YY == 56)) & (white(8088) < 0.3)
    paint = band & ~worn
    c.paint(paint & stripe, "hazard_y")
    c.paint(paint & ~stripe, "hazard_k")
    c.shade[paint] = (0.6 + (fbm(8, 3, 8089) - 0.5) * 0.3 - st * 0.3)[paint]
    c.shade += emboss(paint, hi=0.06, lo=0.0, cast=0.1) * band
    return c.render(dither=0.6, grain=0.45, seed=8090)


def wall_damaged():
    r = rng(909)
    c = Canvas("plaster_dmg")
    c.shade = 0.54 + (fbm(4, 4, 9091) - 0.5) * 0.24 + (fbm(16, 2, 9092) - 0.5) * 0.08
    # two ragged holes (one big, one small) knocked through the plaster
    hole = np.zeros((S, S), bool)
    burn = np.zeros((S, S))
    for hx, hy, rad, seed in ((22, 24, 10.0, 9093), (51, 50, 5.0, 9094)):
        dist = np.hypot(wrapd(XX, hx), wrapd(YY, hy))
        ragged = (fbm(6, 3, seed) - 0.5) * 0.9 + (white(seed + 1) - 0.5) * 0.15
        hole |= dist < rad * (1 + ragged)
        # soot plume rises above the hole
        bdist = np.hypot(wrapd(XX, hx + 1), wrapd(YY, hy - rad * 0.6) / 1.5)
        burn = np.maximum(burn, np.clip(1.2 - bdist / (rad * 1.9), 0, 1))
    hole = erode(dilate(hole)) | erode(hole)
    bid, face, ux, uy = brick_layout(yoff=3)
    tone = r.normal(0, 0.06, int(bid.max()) + 1)
    c.paint(hole & face, "brick")
    c.paint(hole & ~face, "mortar")
    inner = np.where(face, 0.48 + tone[bid] + (fbm(8, 3, 9096) - 0.5) * 0.2, 0.4)
    c.shade[hole] = inner[hole]
    c.shade += emboss(face, hi=0.14, lo=0.16, cast=0.2) * hole
    c.shade += emboss(~hole, hi=0.0, lo=0.06, cast=0.34, cast_len=2)
    rim = ~hole & (shift(hole, 1, 0) | shift(hole, 0, 1))
    rim2 = ~hole & ~rim & (shift(hole, 2, 0) | shift(hole, 0, 2) | shift(hole, 1, 1))
    c.paint(rim | rim2, "plaster_core")
    c.shade[rim] = 0.85
    c.shade[rim2] = 0.55
    # cracks radiating out of the holes
    for hx, hy, n in ((22, 24, 6), (51, 50, 3)):
        for _ in range(n):
            a = r.uniform(0, 6.28)
            x, y = hx + math.cos(a) * 6, hy + math.sin(a) * 6
            draw_crack(c, crack(r, x, y, r.integers(10, 22), a, wiggle=0.45) & ~hole, 0.3, 0.08)
    # bullet pocks
    pocks = np.zeros((S, S), bool)
    for _ in range(7):
        pocks |= disc(r.integers(0, S), r.integers(0, S), 1.0)
    pocks &= ~dilate(hole)
    c.paint(pocks, "plaster_core")
    c.shade[pocks] = 0.3
    c.shade += emboss(~pocks, hi=0.12, lo=0.06) * dilate(pocks)
    # scorch plumes above the holes (soft, dithered), solid soot in their cores
    burn = burn * (0.55 + 0.45 * fbm(6, 3, 9097))
    c.shade -= burn * 0.6 * ~hole
    c.paint(~hole & ~rim & (burn > 0.72), "soot")
    st = np.zeros((S, S))
    for _ in range(7):
        streak(st, r, r.integers(0, S), r.integers(0, S), r.integers(10, 28), width=int(r.integers(1, 4)),
               strength=r.uniform(0.4, 0.8))
    st *= 0.5 + 0.5 * fbm(8, 2, 9099, aspect=(2, 0.25))
    c.shade -= st * 0.18 + np.clip(fbm(3, 4, 9098) - 0.5, 0, 1) * 0.45
    return c.render(dither=0.6, grain=0.4, seed=9100)


# ---------------------------------------------------------------------------
# Doors
# ---------------------------------------------------------------------------

def door_metal():
    r = rng(1010)
    c = Canvas("door_steel")
    c.shade = 0.52 + (fbm(4, 3, 10101, aspect=(4, 0.5)) - 0.5) * 0.10 + (fbm(3, 4, 10102) - 0.5) * 0.12
    c.shade += (white(10103) - 0.5) * 0.05
    gap = (XX == 63) | (YY == 63)
    frame = (XX < 5) | (XX >= 58) | (YY < 5) | (YY >= 57)     # stiles + top/bottom rails
    ribs = ((YY >= 15) & (YY < 19)) | ((YY >= 45) & (YY < 49))
    band = (YY >= 28) & (YY < 36)
    raised = (frame | ribs | band) & ~gap
    panel = ~raised & ~gap
    c.shade[panel] -= 0.03
    # dirt settles along the bottom of each recessed panel
    c.shade[panel & shift(raised, -1, 0)] -= 0.08
    c.shade += emboss(raised, hi=0.24, lo=0.24, cast=0.2, cast_len=1)
    c.shade[ribs & ((YY == 16) | (YY == 46))] += 0.08                  # rounded rib tops
    c.paint(band & ~frame, "door_dark")
    c.shade[31, 5:58] = 0.04
    c.shade[32, 5:58] = 0.72
    c.paint(gap, "door_dark")
    c.shade[gap] = 0.05
    for x in range(9, 56, 8):
        stamp(c.shade, x, 1, RIVET_HEAD, RIVET_SHADOW)
        stamp(c.shade, x, 59, RIVET_HEAD, RIVET_SHADOW)
        stamp(c.shade, x, 29, RIVET_HEAD, RIVET_SHADOW)
    for y in (9, 22, 40, 52):
        stamp(c.shade, 1, y, RIVET_HEAD, RIVET_SHADOW)
        stamp(c.shade, 59, y, RIVET_HEAD, RIVET_SHADOW)
    st = np.zeros((S, S))
    for _ in range(12):
        streak(st, r, r.integers(5, 58), r.choice((5, 19, 36, 49)), r.integers(4, 12), strength=0.8)
    c.shade -= st * 0.14 * panel + np.clip(fbm(3, 4, 10104) - 0.55, 0, 1) * 0.4
    for _ in range(10):
        x0, y0 = r.integers(0, S, 2)
        a, L = r.uniform(0, math.pi), r.integers(3, 8)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        c.shade[ys, xs] += 0.12
    return c.render(dither=0.6, grain=0.25, seed=10105)


def door_hospital():
    r = rng(1111)
    c = Canvas("hdoor_paint")
    c.shade = 0.58 + (fbm(3, 4, 11111) - 0.5) * 0.14 + (fbm(16, 2, 11112) - 0.5) * 0.06
    edge = (XX == 63) | (YY == 63)
    c.shade += emboss(~edge, hi=0.14, lo=0.14)
    c.paint(edge, "hdoor_frame")
    c.shade[edge] = 0.15
    # two small square wire-glass windows
    for wx in (12, 36):
        wy = 7
        frame = rect(wx, wy, 16, 16)
        glass = rect(wx + 2, wy + 2, 12, 12)
        c.paint(frame, "hdoor_frame")
        c.shade[frame] = 0.6
        c.shade += emboss(frame, hi=0.25, lo=0.25, cast=0.22) * dilate(frame)
        c.paint(glass, "glass")
        gx, gy = XX - (wx + 2), YY - (wy + 2)
        g = 0.4 + (fbm(4, 2, 11113 + wx) - 0.5) * 0.18
        refl = (np.abs((gx + gy) - 8) <= 1) | ((gx + gy) == 13)
        g = np.where(refl, g + 0.26, g)
        wire = (gx % 4 == 1) | (gy % 4 == 1)
        g = np.where(wire, g + 0.14, g)
        c.shade[glass] = g[glass]
        c.shade[glass & ((gx == 0) | (gy == 0))] -= 0.25     # frame shadow on glass
        c.shade[glass & (gy >= 9)] -= 0.08                    # grime at the bottom of the pane
    # push plate
    plate = rect(50, 30, 6, 14)
    c.paint(plate, "hdoor_frame")
    c.shade[plate] = (0.62 + (fbm(4, 2, 11114, aspect=(0.5, 4)) - 0.5) * 0.2)[plate]
    c.shade += emboss(plate, hi=0.22, lo=0.22, cast=0.18) * dilate(plate)
    c.shade -= (np.clip(1 - (wrapd(XX, 52) ** 2 / 60 + wrapd(YY, 36) ** 2 / 140), 0, 1) * 0.18) * ~plate
    # kick plate
    kick = rect(3, 52, 58, 9)
    c.paint(kick, "hdoor_frame")
    c.shade[kick] = (0.55 + (fbm(4, 3, 11115, aspect=(0.5, 4)) - 0.5) * 0.25)[kick]
    c.shade += emboss(kick, hi=0.2, lo=0.22, cast=0.18) * dilate(kick)
    for _ in range(12):
        x, y = int(r.integers(4, 58)), int(r.integers(53, 60))
        c.shade[y, np.arange(x, x + int(r.integers(2, 6))) % S] -= 0.2
    # chipped paint -> primer, mostly near edges and lower half
    chip_p = white(11116) * (0.6 + 0.4 * fbm(6, 3, 11117))
    near_edge = (XX < 3) | (XX > 59) | (YY > 46)
    chips = (chip_p > 0.86) & near_edge & c.is_("hdoor_paint")
    chips = dilate(chips) & (white(11118) > 0.4) & c.is_("hdoor_paint")
    c.paint(chips, "primer")
    c.shade[chips] = 0.55
    c.shade += emboss(~chips, hi=0.0, lo=0.0, cast=0.15) * chips
    st = np.zeros((S, S))
    for _ in range(6):
        streak(st, r, r.integers(2, 62), r.integers(0, 40), r.integers(8, 22), width=int(r.integers(1, 3)),
               strength=r.uniform(0.4, 0.8))
    st *= 0.5 + 0.5 * fbm(8, 2, 11121, aspect=(2, 0.25))
    c.shade -= np.clip(fbm(3, 4, 11119) - 0.5, 0, 1) * 0.5 + st * 0.14
    return c.render(dither=0.55, grain=0.25, seed=11120)


# ---------------------------------------------------------------------------
# Floors
# ---------------------------------------------------------------------------

def floor_concrete():
    r = rng(1212)
    c = Canvas("floor_conc")
    c.shade = 0.56 + (fbm(3, 5, 12121) - 0.5) * 0.34 + (fbm(12, 3, 12122) - 0.5) * 0.14
    agg = white(12123)
    c.shade[agg < 0.04] -= 0.16
    c.shade[agg > 0.96] += 0.12
    # oil / damp stains: soft dithered darkening with a darker tide edge
    of = fbm(3, 4, 12124)
    q = np.quantile(of, 0.86)
    c.shade -= np.clip((of - q + 0.06) / 0.12, 0, 1) * 0.26
    c.shade[tide_ring(of > q) & (white(12127) > 0.25)] -= 0.12
    c.shade -= np.clip(fbm(2, 4, 12125) - 0.6, 0, 1) * 0.6
    m = np.zeros((S, S), bool)
    for x, y, L, a in ((10, 20, 34, 0.3), (44, 50, 26, 2.2), (30, 5, 18, 1.4)):
        m |= crack(r, x, y, L, a, wiggle=0.4, branch=0.08)
    draw_crack(c, m, 0.42, 0.12)
    c.shade[shift(m, 0, 1) & ~m] -= 0.08
    return c.render(dither=0.6, grain=0.5, seed=12126)


def floor_tile():
    r = rng(1313)
    c = Canvas("tile_light")
    tx, ty = XX % 16, YY % 16
    face = (tx < 15) & (ty < 15)
    tid = (YY // 16) * 4 + XX // 16
    dark = ((XX // 16 + YY // 16) % 2) == 1
    tone = r.normal(0, 0.05, 16)
    c.paint(face & dark, "tile_dark")
    c.paint(~face, "grout_dirty")
    c.shade = np.where(face, 0.6 + tone[tid], 0.45) + (fbm(6, 3, 13131) - 0.5) * 0.14
    c.shade += emboss(face, hi=0.1, lo=0.1, cast=0.12)
    near_grout = face & ~erode(erode(face))
    c.shade[near_grout] -= 0.06
    c.shade -= np.clip(fbm(3, 5, 13132) - 0.5, 0, 1) * 0.5
    stain = blob_mask(13133, 0.08, cells=4, jag=0.12) & face
    c.paint(stain & ~dark, "grime")
    c.shade[stain] -= 0.04
    c.shade[tide_ring(stain)] -= 0.12
    for _ in range(10):                                       # heel scuffs
        m = crack(r, r.integers(0, S), r.integers(0, S), r.integers(3, 6), r.uniform(0, 6.28),
                  wiggle=0.3, branch=0.0)
        c.shade[m & face] -= 0.25
    for x, y in ((20, 4), (37, 40)):
        draw_crack(c, crack(r, x, y, 12, r.uniform(0, 6.28), wiggle=0.45, branch=0.1) & face, 0.32, 0.06)
    return c.render(dither=0.55, grain=0.35, seed=13134)


def floor_metal():
    r = rng(1414)
    c = Canvas("plate")
    c.shade = 0.42 + (fbm(3, 4, 14141) - 0.5) * 0.18 + (white(14142) - 0.5) * 0.06
    a_pts = [(0, 0), (1, 1), (2, 1), (1, 2), (2, 2), (3, 2), (2, 3), (3, 3), (4, 3), (3, 4), (4, 4), (5, 5)]
    lug = np.zeros((S, S), bool)
    for j in range(8):
        for i in range(8):
            ox, oy = 8 * i + 1, 8 * j + 1
            flip = (i + j) % 2 == 1
            for dx, dy in a_pts:
                lug[(oy + dy) % S, (ox + (5 - dx if flip else dx)) % S] = True
    c.shade[lug] += 0.12
    c.shade += emboss(lug, hi=0.24, lo=0.2, cast=0.2)
    worn = fbm(3, 4, 14143)
    c.shade[lug] += (np.clip(worn - 0.45, 0, 1) * 0.5)[lug]
    c.shade[~lug] -= (np.clip(fbm(4, 4, 14144) - 0.5, 0, 1) * 0.4)[~lug]
    for _ in range(14):
        x0, y0 = r.integers(0, S, 2)
        a, L = r.uniform(0, math.pi), r.integers(4, 12)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        c.shade[ys, xs] += 0.1
    return c.render(dither=0.55, grain=0.25, seed=14145)


def floor_damaged():
    r = rng(1515)
    c = Canvas("tile_light")
    tx, ty = XX % 16, YY % 16
    face = (tx < 15) & (ty < 15)
    dark = ((XX // 16 + YY // 16) % 2) == 1
    tid = (YY // 16) * 4 + XX // 16
    # shatter each tile into shards along 1-2 random lines; drop shards where damage is high
    damage = fbm(2, 4, 15151)
    missing = np.zeros((S, S), bool)
    shard_edges = np.zeros((S, S), bool)
    lx, ly = tx - 7, ty - 7
    for t in range(16):
        tsel = tid == t
        code = np.zeros((S, S), int)
        for k in range(int(r.integers(1, 3)) + 1):
            a = r.uniform(0, math.pi)
            off = r.uniform(-4, 4)
            code = code * 2 + ((lx * math.cos(a) + ly * math.sin(a)) > off)
        lost = False
        for v in np.unique(code[tsel]):
            piece = tsel & (code == v)
            if damage[piece].mean() + r.normal(0, 0.06) > 0.6:
                missing |= piece
                lost = True
        if lost or damage[tsel].mean() > 0.45:                 # only damaged tiles show cracks
            shard_edges |= tsel & ((code != shift(code, 0, -1)) | (code != shift(code, -1, 0)))
    missing = (missing | (~face & dilate(missing))) & (white(15152) > 0.04)
    tiled = face & ~missing
    tone = r.normal(0, 0.05, 16)
    c.paint(tiled & dark, "tile_dark")
    c.paint(~face & ~missing, "grout_dirty")
    under = fbm(6, 3, 15153)
    c.paint(missing, "floor_conc")
    c.paint(missing & (under > 0.55), "dirt")
    c.shade = np.where(face, 0.6 + tone[tid], 0.45) + (fbm(6, 3, 15154) - 0.5) * 0.14
    c.shade[missing] = (0.42 + (under - 0.5) * 0.3 + (white(15155) - 0.5) * 0.25)[missing]
    c.shade += emboss(tiled, hi=0.1, lo=0.1, cast=0.12) * ~missing
    c.shade += emboss(~missing, hi=0.16, lo=0.12, cast=0.3, cast_len=2)
    c.shade[shard_edges & tiled] -= 0.26
    c.shade[shift(shard_edges, 1, 0) & tiled & ~shard_edges] += 0.06
    rubble = missing & (white(15156) < 0.08)
    c.paint(rubble, "tile_light")
    c.shade[rubble] = 0.55
    c.shade -= np.clip(fbm(3, 5, 15157) - 0.5, 0, 1) * 0.45
    return c.render(dither=0.55, grain=0.35, seed=15158)


# ---------------------------------------------------------------------------
# Ceilings
# ---------------------------------------------------------------------------

def ceil_panels():
    r = rng(1616)
    c = Canvas("ceil_tile")
    grid = (XX % 32 < 2) | (YY % 32 < 2)
    tid = (YY // 32) * 2 + XX // 32
    tone = r.normal(0, 0.05, 4)
    c.shade = 0.6 + tone[tid] + (fbm(8, 3, 16161) - 0.5) * 0.12
    pin = white(16162) < 0.07
    c.shade[pin] -= 0.14
    for _ in range(60):
        m = crack(r, r.integers(0, S), r.integers(0, S), r.integers(1, 4), r.uniform(0, 6.28),
                  wiggle=0.8, branch=0.0)
        c.shade[m] -= 0.1
    c.paint(grid, "ceil_grid")
    c.shade[grid] = 0.62
    c.shade[grid & ((XX % 32 == 1) | (YY % 32 == 1))] = 0.44
    c.shade[grid & ((XX % 32 == 0) & (YY % 32 == 0))] = 0.7
    c.shade += emboss(grid, hi=0.0, lo=0.0, cast=0.14) * ~grid
    # water stains with tide lines
    for (sx, sy, rad, seed) in ((45, 13, 7, 16163), (13, 51, 5, 16164)):
        n = fbm(4, 3, seed)
        d = np.sqrt(wrapd(XX, sx) ** 2 + wrapd(YY, sy) ** 2) / rad + (n - 0.5) * 0.9
        st = (d < 1.0) & ~grid
        c.paint(st, "ceil_stain")
        c.shade[st] -= 0.03
        c.shade[st & ~erode(st) & (white(seed + 1) > 0.15)] -= 0.3      # tide line
        c.shade[st & (np.abs(d - 0.55) < 0.06)] -= 0.12                 # older inner ring
    c.shade -= np.clip(fbm(3, 4, 16165) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.55, grain=0.3, seed=16166)


def ceil_concrete():
    r = rng(1717)
    c = Canvas("ceil_conc")
    c.shade = 0.52 + (fbm(3, 5, 17171) - 0.5) * 0.42 + (fbm(12, 3, 17172) - 0.5) * 0.14
    seam = (XX == 0) | (YY == 0)
    c.shade += emboss(~seam, hi=0.14, lo=0.14, cast=0.2)
    c.shade[seam] = 0.1
    c.shade[32, :] -= 0.16
    c.shade[33, :] += 0.06
    # faint formwork plank marks every 8 px
    plank = (XX % 8 == 7) & (fbm(4, 2, 17177, aspect=(0.5, 2)) > 0.35) & ~seam
    c.shade[plank] -= 0.07
    specks(c, 17173, 0.02, 0.2)
    holes = rect(15, 15, 2, 2) | rect(47, 47, 2, 2)
    c.shade[holes] = 0.08
    c.shade += emboss(~holes, hi=0.12, lo=0.05) * dilate(holes)
    damp = fbm(2, 4, 17174)
    c.shade -= np.clip(damp - 0.6, 0, 1) * 0.7
    c.shade[tide_ring(damp > 0.75) & (white(17176) > 0.2)] -= 0.15
    draw_crack(c, crack(r, 20, 40, 26, -0.4, wiggle=0.4, branch=0.1), 0.25, 0.08)
    return c.render(dither=0.6, grain=0.45, seed=17175)


def ceil_metal():
    r = rng(1818)
    c = Canvas("ceil_steel")
    ux, uy = XX % 32, YY % 32
    gap = (ux == 31) | (uy == 31)
    pid = (YY // 32) * 2 + XX // 32
    tone = r.normal(0, 0.05, 4)
    c.shade = 0.52 + tone[pid] + (fbm(4, 4, 18181) - 0.5) * 0.18 + (white(18182) - 0.5) * 0.06
    c.shade += emboss(~gap, hi=0.24, lo=0.24)
    c.shade += emboss(erode(~gap), hi=0.08, lo=0.08)
    c.shade[gap] = 0.04
    for px in (0, 32):
        for py in (0, 32):
            for bx, by in ((3, 3), (24, 3), (3, 24), (24, 24)):
                stamp(c.shade, px + bx, py + by, BOLT_HEAD, BOLT_SHADOW)
    c.shade -= np.clip(fbm(3, 4, 18183) - 0.55, 0, 1) * 0.45
    return c.render(dither=0.6, grain=0.25, seed=18184)


def ceil_vent():
    c = Canvas("ceil_conc")
    c.shade = 0.5 + (fbm(3, 5, 19191) - 0.5) * 0.3 + (white(19192) - 0.5) * 0.1
    frame = rect(8, 8, 48, 48)
    inner = rect(11, 11, 42, 42)
    # dust halo around the grille
    halo = np.clip(1 - (np.maximum(np.abs(wrapd(XX, 31.5)), np.abs(wrapd(YY, 31.5))) - 24) / 6, 0, 1)
    c.shade -= halo * 0.25 * ~frame * fbm(6, 3, 19193)
    c.paint(frame, "vent")
    c.shade[frame] = 0.62
    c.shade += emboss(frame, hi=0.22, lo=0.24, cast=0.2) * dilate(frame)
    # slats: lit lip, face, underside, then a dark gap
    sy = (YY - 11) % 4
    for k, v in enumerate((0.82, 0.55, 0.3, 0.02)):
        c.shade[inner & (sy == k)] = v
    c.shade[inner & (XX == 11)] -= 0.2                        # frame shadow on slat ends
    for bx, by in ((9, 9), (52, 9), (9, 52), (52, 52)):
        stamp(c.shade, bx, by, SCREW_HEAD, SCREW_SHADOW)
    c.shade -= (np.clip(fbm(4, 4, 19194) - 0.55, 0, 1) * 0.5) * inner
    return c.render(dither=0.5, grain=0.25, seed=19195)


# ---------------------------------------------------------------------------
# Trim
# ---------------------------------------------------------------------------

def trim_step():
    r = rng(2020)
    c = Canvas("concrete")
    c.shade = 0.44 + (fbm(4, 5, 20201) - 0.5) * 0.28 + (fbm(16, 2, 20202) - 0.5) * 0.1
    specks(c, 20203, 0.012, 0.22)
    # painted safety nosing, worn most along the very edge
    nose = YY < 8
    wear = fbm(8, 3, 20204) + (white(20205) - 0.5) * 0.3 + np.where(YY < 2, 0.12, 0.0)
    paint = nose & (wear < 0.74)
    c.paint(paint, "step_yellow")
    prof = (0.9, 0.72, 0.64, 0.6, 0.56, 0.52, 0.44, 0.24)
    for i, v in enumerate(prof):
        c.shade[i, :] = v + (fbm(8, 2, 20206)[i, :] - 0.5) * 0.15
    c.shade[nose & ~paint] -= 0.08
    c.shade[8, :] -= 0.26
    c.shade[9, :] -= 0.1
    chips = (YY < 2) & (white(20207) < 0.12)
    c.shade[chips] -= 0.35
    for _ in range(12):                                       # shoe scuffs
        x, y = int(r.integers(0, S)), int(r.integers(12, 44))
        c.shade[y, np.arange(x, x + int(r.integers(2, 7))) % S] -= 0.22
    st = np.zeros((S, S))
    for _ in range(6):
        streak(st, r, r.integers(0, S), 10, r.integers(6, 30), width=int(r.integers(1, 3)),
               strength=r.uniform(0.3, 0.7))
    c.shade -= st * 0.15 + np.clip(fbm(3, 4, 20208) - 0.6, 0, 1) * 0.4
    c.shade -= np.clip((YY - 56) / 7, 0, 1) * 0.16          # grime where riser meets the tread
    return c.render(dither=0.6, grain=0.45, seed=20209)


# ---------------------------------------------------------------------------
# Catalogue, output and review sheet
# ---------------------------------------------------------------------------

TEXTURES = [
    ("wall_concrete", "Concrete Wall", "wall", wall_concrete),
    ("wall_brick", "Brick Wall", "wall", wall_brick),
    ("wall_hospital", "Hospital Wall", "wall", wall_hospital),
    ("wall_metal", "Steel Panel", "wall", wall_metal),
    ("wall_rust", "Rusted Metal", "wall", wall_rust),
    ("wall_stone", "Stone Blocks", "wall", wall_stone),
    ("wall_lab", "Laboratory Wall", "wall", wall_lab),
    ("wall_bunker", "Bunker Wall", "wall", wall_bunker),
    ("wall_damaged", "Damaged Wall", "wall", wall_damaged),
    ("door_metal", "Metal Door", "door", door_metal),
    ("door_hospital", "Hospital Door", "door", door_hospital),
    ("floor_concrete", "Concrete Floor", "floor", floor_concrete),
    ("floor_tile", "Hospital Tiles", "floor", floor_tile),
    ("floor_metal", "Metal Floor", "floor", floor_metal),
    ("floor_damaged", "Damaged Floor", "floor", floor_damaged),
    ("ceil_panels", "Ceiling Panels", "ceiling", ceil_panels),
    ("ceil_concrete", "Concrete Ceiling", "ceiling", ceil_concrete),
    ("ceil_metal", "Metal Ceiling", "ceiling", ceil_metal),
    ("ceil_vent", "Ventilation Ceiling", "ceiling", ceil_vent),
    ("trim_step", "Stair Step", "trim", trim_step),
]


def grade(img):
    """Shared final grade: a touch of desaturation and no pure black/white."""
    f = img.astype(float)
    lum = f @ np.array([0.299, 0.587, 0.114])
    f = lum[..., None] + (f - lum[..., None]) * 0.9
    return np.clip(np.rint(f), 12, 224).astype(np.uint8)


def seam_score(img):
    """Edge-wrap difference relative to the average neighbour difference (x, y).

    Only a hint: textures with deliberate lines on the tile edge (panel gaps,
    grout, door edges) score high by design. Noise seams show up as unexpected
    high scores on organic textures; confirm on the contact sheet's 2x2 section."""
    f = img.astype(float).mean(2)
    ix = np.abs(np.diff(f, axis=1)).mean() + 1e-6
    iy = np.abs(np.diff(f, axis=0)).mean() + 1e-6
    return np.abs(f[:, 0] - f[:, -1]).mean() / ix, np.abs(f[0, :] - f[-1, :]).mean() / iy


def _font(size):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def contact_sheet(items, path):
    cols, cell, pad, label_h, title_h = 5, 256, 16, 22, 34
    rows = math.ceil(len(items) / cols)
    sec_h = title_h + rows * (cell + label_h + pad)
    W = pad + cols * (cell + pad)
    H = 2 * sec_h + pad
    sheet = Image.new("RGB", (W, H), (20, 20, 24))
    draw = ImageDraw.Draw(sheet)
    font, tfont = _font(14), _font(18)

    def section(y0, title, make):
        draw.text((pad, y0 + 8), title, fill=(210, 206, 190), font=tfont)
        for i, (tid, img) in enumerate(items):
            x = pad + (i % cols) * (cell + pad)
            y = y0 + title_h + (i // cols) * (cell + label_h + pad)
            sheet.paste(make(img), (x, y))
            draw.text((x, y + cell + 4), tid, fill=(185, 182, 170), font=font)

    def big(img):
        return Image.fromarray(img).resize((cell, cell), Image.NEAREST)

    def tiled(img):
        return Image.fromarray(np.tile(img, (2, 2, 1))).resize((cell, cell), Image.NEAREST)

    section(0, "Simple FPS Maker starter textures - 64x64 shown at 4x", big)
    section(sec_h, "Seam check - each texture tiled 2x2 at 2x", tiled)
    sheet.save(path)


def main():
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    meta, images = [], []
    for tid, name, cat, fn in TEXTURES:
        img = grade(fn())
        assert img.shape == (S, S, 3) and img.dtype == np.uint8, tid
        Image.fromarray(img, "RGB").save(TEX_DIR / f"{tid}.png")
        avg = "#%02x%02x%02x" % tuple(int(round(v)) for v in img.reshape(-1, 3).mean(0))
        meta.append({"id": tid, "name": name, "category": cat, "avg": avg})
        images.append((tid, img))
        sx, sy = seam_score(img)
        print(f"{tid:15s} {avg}  colours {len(np.unique(img.reshape(-1, 3), axis=0)):3d}"
              f"  seam-x {sx:4.2f}  seam-y {sy:4.2f}")
    (TEX_DIR / "textures.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8", newline="\n")
    contact_sheet(images, OUT_DIR / "contact_sheet.png")
    print(f"wrote {len(meta)} textures to {TEX_DIR}")
    print(f"wrote {OUT_DIR / 'contact_sheet.png'}")


if __name__ == "__main__":
    main()
