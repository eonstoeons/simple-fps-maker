#!/usr/bin/env python3
"""Built-in texture set for Simple FPS Maker.

Procedurally paints 65 original 64x64 pixel-art textures (walls, doors, floors,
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


# ===========================================================================
# Extended library (textures 21+). Everything below only adds palettes,
# helpers and texture functions; the starter set above is left untouched so
# its PNGs stay byte-identical.
# ===========================================================================

PAL.update({
    # brick and masonry
    "brick_red":    ramp("3a1810 5a2216 7a2e1c 963a22 ac4a2c bc5c38 c87048", 9),
    "brick_red_dk": ramp("2c1410 46201a 5e2a20 723428 824030", 7),
    "brick_orange": ramp("4a2412 6e3519 8e4720 a85a2a b86c38 c47e48", 8),
    "mortar_light": ramp("4e4a42 6e695e 8c8679 a49e8e b6af9e c2bba9", 7),
    "brick_grey":   ramp("2a2c2f 3f4246 55595d 6c7073 838684 959792", 8),
    "brick_blue":   ramp("1c2026 2c323a 3e4650 505963 626b74", 7),
    "mortar_dark":  ramp("1b1b1a 282826 363633 454440", 4),
    "paint_cream":  ramp("5c594e 7b776a 9a9586 b2ad9c c4bfac d0cbb8", 8),
    "field_brown":  ramp("2b241c 433a2e 5c5040 766753 8d7d66 a09079", 8),
    "field_grey":   ramp("292a2a 404241 595b58 727470 8a8b85 9c9c95", 8),
    "field_ochre":  ramp("35291a 513f26 6d5533 886b40 9c7e4e", 7),
    "mortar_sand":  ramp("2c271f 443d31 5e5544 776d58 887d66", 6),
    "lichen":       ramp("4a4a2a 66663a 82804a 9a965a", 4),
    "limestone":    ramp("3d3528 5c513f 7c6f58 978a6f aa9e82 bbb093 c6bc9f", 9),
    "limestone_dk": ramp("261f17 3a3125 4f4534 63583f", 5),
    # concrete and stone
    "conc_cool":    ramp("1f2224 34383b 4b5053 63686b 7b8082 919597 a3a6a6", 9),
    "conc_patch":   ramp("4a4943 66645c 827f75 9b978b ada899", 6),
    "rebar":        ramp("2a140c 4a2414 6c3418 8a4620 9e5a2e", 6),
    "rust_stain":   ramp("3a2418 553220 6e4228 845232 946040", 6),
    "conc_beige":   ramp("2c2a25 45413a 5f5a50 787266 908a7c a39d8e b1ab9b", 9),
    "pebble":       ramp("2e2b27 4a4640 67625a 857f74 a29b8e b8b1a2", 7),
    "marble_w":     ramp("6e6e6a 8e8d86 aaa8a0 bfbdb3 cecbc1 dbd8ce", 8),
    "marble_cloud": ramp("5a5c58 72746e 8a8c85 a09f97 b2b0a7", 6),
    "marble_vein":  ramp("3c3d3a 54564f 6e7068 878980", 5),
    "marble_dk":    ramp("0f1513 18221f 23302b 2f3f38 3d5047 4c6056", 7),
    "marble_dkv":   ramp("5f6b64 7d8981 9ba59c b5bdb4", 4),
    "marble_seam":  ramp("3a3833 55524b 6f6b62", 3),
    "rock":         ramp("1d1915 2e2822 413930 554a3f 695d4f 7c6f5f 8e8070", 9),
    "rock_dark":    ramp("100e0c 1a1714 25211c 312c25", 4),
    # metal and industrial
    "galv":         ramp("272c30 3f464c 59626a 747d84 8f979c a6adb0 b6bcbd", 9),
    "galv_white":   ramp("6d716e 8a8e8a a3a6a0 b5b7b0", 4),
    "mesh":         ramp("1d1f21 2f3236 454a4f 5d6369 767c81 8e9398", 8),
    "void":         ramp("0c0d0e 131517 1b1d20 25282b 30343a", 5),
    "hz_yellow":    ramp("5a4412 846419 aa8420 c69e2c d8b43e e2c45a", 8),
    "hz_black":     ramp("161614 1f1f1d 2a2a27 38372f", 4),
    "mach_green":   ramp("1d2420 2c3630 3e4a42 515f55 657367 778579", 8),
    "dial":         ramp("5a5848 7e7b66 a29e84 bcb79a ccc7a8", 6),
    "chrome":       ramp("2a2e33 4a5058 6e757d 959ca2 bcc1c4 d4d7d6", 7),
    "copper":       ramp("2a140c 4e2614 78401e 9c5a2c b87844 d09a64", 7),
    "btn_red":      ramp("3a0e0c 661812 942418 bc3a24 dc6040 f0907a", 7),
    "btn_green":    ramp("0e2a12 18461c 246a28 389a38 5cc85a 9ae890", 7),
    "btn_yellow":   ramp("3e3010 6a5218 9a7a22 c4a030 e0c450 f0e090", 7),
    "btn_blue":     ramp("0e1a34 182c56 22427a 325ea0 4a80c4 80b0e4", 7),
    "screen_green": ramp("061a0c 0a2e14 10461c 1a6a2a 2e9a3e 5ccc64 a8f0a0", 9),
    "console":      ramp("15191e 1f252c 2b333c 3a434d 4b5560 5e6873", 8),
    "sec_steel":    ramp("15171a 1f2226 2b2f34 393e44 494f56 5b626a 6e757c", 9),
    # sci-fi
    "scifi_light":  ramp("2c333b 434c56 5d6772 77828c 919ba4 a8b1b8 bcc3c8", 9),
    "scifi_dark":   ramp("101418 181e24 222a32 2e3740 3c4650", 6),
    "glow_cyan":    ramp("0f3a44 17606c 1f8a96 3ab8c0 7ce0e0 c0f4ee", 7),
    "glow_amber":   ramp("3e2008 6a3a0c 9c5c12 cc8420 eeb048 fadc90", 7),
    "glow_green":   ramp("0e2e12 17501c 247a26 3aa638 70d460 b8f4a0", 7),
    "cabinet":      ramp("3a3832 57544b 767266 928e80 aba696 bdb8a6", 8),
    "screen_blue":  ramp("060c1e 0c1a3a 14285a 20407e 3a64a8 7aa4d8 c0dcf4", 9),
    "led_red":      ramp("2a0806 5a100a 9a1c10 d83a20 f87a50", 5),
    "led_amber":    ramp("2e1a04 5e3608 9a5e10 d8961e f8c660", 5),
    "tape":         ramp("1a120c 2c1e14 402c1c 543c26", 4),
    "conduit_wall": ramp("14171b 1e2329 2a3038 37404a 465059 56606a", 8),
    "conduit_lit":  ramp("16231c 1e3226 284430 33573a 3e6a44 4c7c50", 6),
    "alien_flesh":  ramp("1e1018 33182a 4c2238 66304a 7e405a 975470 a86a84", 9),
    "alien_bone":   ramp("2c2420 4a3e34 6a5a4a 8a7860 a49478 b6a88c", 8),
    "alien_vein":   ramp("2a0c14 4c1424 701c32 942a42 b04058", 6),
    "alien_glow":   ramp("1c3016 2e5a22 4a8a2e 74bc40 aee46c d8f8a8", 7),
    # wood
    "wood":         ramp("2a170c 3f2414 573421 6e4530 85573d 9a6a4c ab7c5b", 9),
    "wood_gap":     ramp("0e0a07 1a130d 261c13", 3),
    "wood_grey":    ramp("1f1d1a 33302b 4a4640 625d55 7a746a 8f887c 9f978a", 9),
    "log":          ramp("26150b 3d2312 563219 6f4422 87572d 9b6a3a a97b48", 9),
    "chinking":     ramp("3e3a32 5c574b 7a7466 948d7c a49d8a", 6),
    "wood_door":    ramp("1f100a 341b10 4b2817 623620 7a4429 8e5434 9d6340", 8),
    "brass":        ramp("3a2a10 5e4518 84641f a8852e c4a24a d6ba68", 7),
    # decorative walls
    "paper":        ramp("4a463a 6e6853 928b70 aea68a c2ba9c d0c8aa", 8),
    "ink_red":      ramp("3a100c 5e1a12 82261a a0341f b44628", 6),
    "ink_dark":     ramp("16171a 202226 2c2f34 3a3d42", 4),
    "enamel":       ramp("4c4a44 77746a a09c90 c0bcae d4d0c0 dedac8", 7),
    "night":        ramp("0a0e16 101828 18243a 22324c 2e405c 3e5270", 7),
    "night_bld":    ramp("06080c 0c1018 121824 1a2230", 4),
    "win_lit":      ramp("4a3a14 8a6a1e c89a30 e8c45a f4e09a", 5),
    "frame_paint":  ramp("1c1f1e 2c302e 404542 565c58 6c736e 828a84", 7),
    "lamp":         ramp("6a5a2a a08a46 d0b866 ecd890 f8eec0 fffadc", 7),
    "conc_warm":    ramp("3a342a 57503f 756c57 928870 aba083 bdb294", 8),
    "pipe_red":     ramp("260e0a 431810 62241a 803222 9a4430 a85840", 8),
    "pipe_yellow":  ramp("3e3010 66501a 8c7024 ad8c30 c4a444", 7),
    "cable":        ramp("0e0e10 18191c 24262a 32353a 42454a", 5),
    "cable_red":    ramp("2a0c0a 4a140e 6e2016 8a2c1e a04030", 5),
    "cable_yel":    ramp("3a2e0c 5e4a14 86701e a08a2a b49e40", 5),
    "spray_magenta": ramp("3a0e2a 5e1646 8a2068 b0308a c450a2 d47cbc", 7),
    "spray_cyan":   ramp("0c3440 12505e 1a7486 2a98a8 4cb8c4 86d4d8", 7),
    "spray_yellow": ramp("4a3a0c 7a5e12 a8841c caa62c dcc04c e8d680", 7),
    "spray_green":  ramp("103014 1a4e1e 266e2a 3a9038 5aac50 7cc470", 6),
    "spray_black":  ramp("101012 18181b 222226", 3),
    "spray_white":  ramp("8a8a86 a8a8a2 c2c1ba d4d3cb", 4),
    # floors
    "tile_white":   ramp("57564e 77756a 959384 aeab9a c0bdab ccc9b6", 8),
    "tile_blue":    ramp("1e2a36 2c3c4c 3c5064 4e6478 607888", 7),
    "oak":          ramp("2e1c0e 47301a 624425 7c5932 946d40 a8814f b69160", 9),
    "flag":         ramp("2a2824 403d37 57534b 6e695f 847e72 978f82", 8),
    "flag_warm":    ramp("2e2820 463d30 5f5342 786a54 8e7f66", 7),
    "earth":        ramp("2a1f15 3e2f20 54412d 6a533a 7f6548 917657", 8),
    "sand":         ramp("5a4a32 79654a 967f5e ad9670 bfa982 cdb892", 8),
    "grass":        ramp("142010 1f3016 2c4219 3b561e 4c6a24 5e7e2c 70903a", 9),
    "grass_dry":    ramp("3a3418 56501f 726a2a 8c8238 a09648", 6),
    "snow":         ramp("5a6472 7a8696 9aa6b4 b4bfca c8d1d9 d6dde3", 8),
    "ice":          ramp("16303e 1f4656 2c5e70 3c7888 52929e 6eaab2 90c2c6 b4d8d8", 10),
    "scifi_floor":  ramp("161a1f 20262d 2c333c 3a424c 4a535e 5c6670", 8),
    # floors that hurt
    "lava_crust":   ramp("120a08 1e110c 2c1810 3a2014 4a2918", 6),
    "lava":         ramp("5a1006 8c1e08 c0360a e05a10 f48a1c fcb83a ffe07a", 10),
    "acid":         ramp("1a2a06 2c4608 46660c 66880e 8aaa16 b0c82a d4e45a ecf490", 10),
    "acid_foam":    ramp("6a7a2a 8e9e3c b0c058 ccd87a e2ec9e", 6),
    "slime":        ramp("0c1a0e 12281a 1a3a22 24502c 2e6634 3a7c3c 4a9246", 9),
    "slime_scum":   ramp("2a3a18 3c5220 506a2a 668236 7c9a44", 6),
    # ceilings
    "ceil_white":   ramp("5e5d57 7e7c74 9c9a90 b4b1a6 c4c1b5 cfccc0", 8),
    "tbar":         ramp("4a4a48 6a6a66 8a8a84 a6a59e b8b7b0", 5),
    "beam":         ramp("170d07 26160c 372213 4a2e1a 5c3a22 6c472b", 8),
    "lagging":      ramp("4a4842 6a675e 8a867a a6a194 b8b3a4", 6),
    "light_panel":  ramp("7a8a94 9eb0ba c2d2da dceaee eef8fa", 6),
})


def voronoi(nx, ny, seed, jitter=0.85, warp=0.0, sx=1.0, sy=1.0):
    """Jittered-grid Voronoi cells on the torus.

    Returns (cell id, nearest distance d1, second distance d2). d2 - d1 grows
    from 0 at a cell border, so it doubles as a joint mask and a dome profile.
    `warp` (px) bends the borders with periodic noise for natural stones."""
    r = rng(seed)
    px = (np.arange(nx)[None, :] + 0.5 + (r.random((ny, nx)) - 0.5) * jitter) * (S / nx)
    py = (np.arange(ny)[:, None] + 0.5 + (r.random((ny, nx)) - 0.5) * jitter) * (S / ny)
    x, y = XX + 0.5, YY + 0.5
    if warp:
        x = x + (fbm(4, 3, seed + 1) - 0.5) * warp
        y = y + (fbm(4, 3, seed + 2) - 0.5) * warp
    d = np.stack([np.hypot(wrapd(x, a) * sx, wrapd(y, b) * sy) for a, b in zip(px.ravel(), py.ravel())])
    order = np.argsort(d, 0)
    ds = np.take_along_axis(d, order[:2], 0)
    return order[0], ds[0], ds[1]


def relief(h, k=1.0):
    """Shade delta lighting a height field from the top-left (wraps)."""
    return ((h - shift(h, 1, 0)) + (h - shift(h, 0, 1))) * 0.5 * k


def cyl(t):
    """0..1 brightness across a cylinder lit from above; t runs -1 (top) .. 1."""
    t = np.clip(t, -1, 1)
    diff = 0.55 * np.sqrt(1 - t * t) - 0.45 * t
    spec = np.exp(-((t + 0.45) / 0.18) ** 2) * 0.35
    return np.clip(0.18 + 0.6 * diff + spec, 0, 1)


class Pen:
    """PIL ImageDraw on a 3x3 canvas folded back onto the tile, so polygons,
    lines and ellipses may cross the tile edge and still wrap seamlessly."""

    def __init__(self):
        self.im = Image.new("L", (3 * S, 3 * S), 0)
        self.d = ImageDraw.Draw(self.im)

    def _p(self, pts):
        return [(x + S, y + S) for x, y in pts]

    def poly(self, pts):
        self.d.polygon(self._p(pts), fill=255)
        return self

    def line(self, pts, width=1):
        self.d.line(self._p(pts), fill=255, width=width)
        return self

    def ellipse(self, x0, y0, x1, y1):
        self.d.ellipse((x0 + S, y0 + S, x1 + S, y1 + S), fill=255)
        return self

    def mask(self):
        return (np.array(self.im) > 127).reshape(3, S, 3, S).any(axis=(0, 2))


def keep_big(mask, k=2):
    """Drop specks: keep only the parts of `mask` that survive k erosions,
    regrown back to their full shape (morphological reconstruction)."""
    core = mask
    for _ in range(k):
        core = erode(core)
    while True:
        grown = dilate(core) & mask
        if (grown == core).all():
            return core
        core = grown


def marble(seed, kx, ky, turb, fade):
    """Marble veins along the zero lines of a turbulent periodic wave.

    Returns (vein mask, 0..1 soft halo). The line is about 1 px wide in any
    direction (|g| / |grad g| approximates the distance to the zero line);
    `fade` (0..1) thins the veins out so they come and go across the slab."""
    g = np.sin(2 * np.pi * (kx * XX + ky * YY) / S + turb * fbm(2, 5, seed))
    gx = (shift(g, 0, -1) - shift(g, 0, 1)) / 2
    gy = (shift(g, -1, 0) - shift(g, 1, 0)) / 2
    dist = np.abs(g) / (np.hypot(gx, gy) + 1e-6)
    keep = fbm(4, 3, seed + 1)
    vein = (dist < 0.5) & (keep > fade)
    halo = np.exp(-(dist / 3.5) ** 2) * np.clip(keep - fade + 0.5, 0, 1)
    return vein, halo


def red_brick(c, r, seed, yoff=0):
    """Bright running-bond red brick over pale recessed mortar (shared)."""
    bid, face, ux, uy = brick_layout(yoff=yoff)
    nb = int(bid.max()) + 1
    tone = r.normal(0, 0.07, nb)
    kind = r.random(nb)
    flash = r.choice((-1.0, 0.0, 0.0, 1.0), nb) * 0.1      # one end fired darker
    c.paint(face, "brick_red")
    c.paint(face & (kind < 0.18)[bid], "brick_red_dk")
    c.paint(face & (kind > 0.88)[bid], "brick_orange")
    c.shade = np.where(face, 0.56 + tone[bid] + flash[bid] * (ux - 6.5) / 6.5, 0.56)
    c.shade += np.where(face, (fbm(8, 3, seed) - 0.5) * 0.18, (fbm(16, 2, seed + 1) - 0.5) * 0.25)
    c.shade += emboss(face, hi=0.16, lo=0.2, cast=0.34)
    specks(c, seed + 2, 0.04, 0.16, face)
    return bid, face, ux, uy


# ---------------------------------------------------------------------------
# Brick and masonry
# ---------------------------------------------------------------------------

def wall_brick_red():
    r = rng(2121)
    c = Canvas("mortar_light")
    bid, face, ux, uy = red_brick(c, r, 21211)
    # light soot streaks and a little grime
    st = np.zeros((S, S))
    for _ in range(5):
        streak(st, r, r.integers(0, S), r.integers(0, S), r.integers(10, 26), width=int(r.integers(1, 4)),
               strength=r.uniform(0.4, 0.8), wander=0.1)
    st *= 0.5 + 0.5 * fbm(8, 2, 21216, aspect=(2, 0.25))
    c.shade -= st * 0.16 + np.clip(fbm(3, 4, 21217) - 0.6, 0, 1) * 0.45
    return c.render(dither=0.6, grain=0.3, seed=21219)


def grey_brick(c, r, seed):
    """Grey English-bond brick (stretcher and header courses) with thin dark
    mortar and blue-grey engineering-brick headers (shared)."""
    course = YY // 8
    header = course % 2 == 1
    lx = np.where(header, (XX + 4) % S, XX)
    bw = np.where(header, 8, 16)
    ux, uy = lx % bw, YY % 8
    bid = course * 8 + lx // bw
    face = (uy < 7) & (ux < bw - 1)
    tone = r.normal(0, 0.06, 64)
    c.paint(face, "brick_grey")
    c.paint(face & header & (r.random(64) < 0.65)[bid], "brick_blue")
    c.shade = np.where(face, 0.56 + tone[bid], 0.42)
    c.shade += np.where(face, (fbm(8, 3, seed) - 0.5) * 0.2, (fbm(16, 2, seed + 1) - 0.5) * 0.3)
    c.shade += emboss(face, hi=0.2, lo=0.2, cast=0.2)
    specks(c, seed + 2, 0.05, 0.14, face)
    return bid, face


def wall_brick_grey():
    r = rng(2222)
    c = Canvas("mortar_dark")
    bid, face = grey_brick(c, r, 22221)
    chip = np.zeros((S, S), bool)
    for b in r.choice(64, 7, replace=False):
        ys, xs = np.nonzero((bid == b) & face)
        if len(xs):
            k = int(r.integers(0, len(xs)))
            chip |= disc(xs[k], ys[k], r.uniform(1.2, 2.2)) & (bid == b) & face
    c.shade[chip] -= 0.16
    c.shade += emboss(~chip, hi=0.0, lo=0.0, cast=0.12) * chip
    st = np.zeros((S, S))
    for _ in range(7):
        streak(st, r, r.integers(0, S), r.integers(0, S), r.integers(12, 30), width=int(r.integers(2, 5)),
               strength=r.uniform(0.5, 0.9), wander=0.1)
    st *= 0.4 + 0.6 * fbm(8, 2, 22224, aspect=(2, 0.25))
    c.shade -= st * 0.2 + np.clip(fbm(3, 4, 22225) - 0.55, 0, 1) * 0.5
    return c.render(dither=0.6, grain=0.3, seed=22226)


def wall_brick_painted():
    r = rng(2323)
    c = Canvas("paint_cream")
    bid, face, ux, uy = brick_layout(yoff=4)
    tone = r.normal(0, 0.03, int(bid.max()) + 1)
    c.shade = 0.64 + np.where(face, tone[bid], -0.05) + (fbm(4, 4, 23231) - 0.5) * 0.14
    c.shade += (fbm(16, 2, 23232) - 0.5) * 0.06
    c.shade += emboss(face, hi=0.1, lo=0.14, cast=0.16)       # paint softens the joints
    specks(c, 23233, 0.02, 0.1, face)
    # flaking paint: patches peel back to the red brick and pale mortar beneath
    peel = (fbm(3, 5, 23234) + (white(23235) - 0.5) * 0.1) > 0.68
    peel = keep_big(erode(dilate(peel)), 2)
    btone = r.normal(0, 0.07, int(bid.max()) + 1)
    c.paint(peel & face, "brick_red")
    c.paint(peel & ~face, "mortar_light")
    under = np.where(face, 0.52 + btone[bid] + (fbm(8, 3, 23236) - 0.5) * 0.2, 0.5)
    under += emboss(face, hi=0.16, lo=0.18, cast=0.3)
    c.shade[peel] = under[peel]
    c.shade += emboss(~peel, hi=0.16, lo=0.06, cast=0.3)
    flakes = ~peel & dilate(peel) & (white(23237) < 0.35)
    c.shade[flakes] += 0.12
    st = np.zeros((S, S))
    for _ in range(6):
        streak(st, r, r.integers(0, S), r.integers(0, S), r.integers(12, 30), width=int(r.integers(1, 4)),
               strength=r.uniform(0.4, 0.8), wander=0.12)
    st *= 0.5 + 0.5 * fbm(8, 2, 23238, aspect=(2, 0.25))
    c.shade -= st * 0.18 + np.clip(fbm(3, 4, 23239) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.55, grain=0.25, seed=23240)


def wall_stone_old():
    r = rng(2424)
    c = Canvas("mortar_sand")
    cid, d1, d2 = voronoi(4, 5, 24241, jitter=0.7, warp=5.0, sx=0.8)
    edge = d2 - d1
    stone = edge > 2.0
    n = int(cid.max()) + 1
    kind = r.integers(0, 3, n)
    tone = r.normal(0, 0.06, n)
    for k, name in enumerate(("field_brown", "field_grey", "field_ochre")):
        c.paint(stone & (kind[cid] == k), name)
    h = np.where(stone, np.sqrt(np.clip((edge - 2.0) / 6.0, 0, 1)) + (fbm(8, 3, 24242) - 0.5) * 0.3, -0.3)
    c.shade = np.where(stone, 0.5 + tone[cid] + h * 0.12, 0.5 + (fbm(16, 2, 24243) - 0.5) * 0.35)
    c.shade += relief(h, 0.9)
    c.shade += emboss(stone, hi=0.0, lo=0.0, cast=0.18, cast_len=2)
    specks(c, 24244, 0.04, 0.16, stone)
    specks(c, 24245, 0.08, 0.2, ~stone)
    for _ in range(3):
        draw_crack(c, crack(r, r.integers(0, S), r.integers(0, S), r.integers(5, 10), r.uniform(0, 6.28))
                   & erode(stone), 0.26, 0.05)
    lich = erode(stone) & (fbm(8, 3, 24246) + (white(24247) - 0.5) * 0.12 > 0.76)
    c.paint(lich, "lichen")
    c.shade -= np.clip(fbm(3, 4, 24248) - 0.55, 0, 1) * 0.45
    return c.render(dither=0.6, grain=0.35, seed=24249)


def wall_masonry():
    r = rng(2525)
    c = Canvas("limestone")
    c.shade = 0.58 + (fbm(4, 4, 25251) - 0.5) * 0.16 + (fbm(16, 2, 25252) - 0.5) * 0.08
    joint = np.zeros((S, S), bool)
    # ashlar: one tall course above the frieze, two shallow courses below it
    for y0, y1, off in ((0, 16, 0), (44, 54, 16), (54, 64, 0)):
        band = (YY >= y0) & (YY < y1)
        joint |= band & ((YY == y1 - 1) | ((XX + off) % 32 == 31))
        bid = (XX + off) // 32 + y0
        tone = r.normal(0, 0.05, 70)
        c.shade[band] += tone[bid][band]
    c.shade += emboss(~joint, hi=0.12, lo=0.14, cast=0.2) * ((YY < 16) | (YY >= 44))
    c.paint(joint, "limestone_dk")
    c.shade[joint] = 0.35
    # bead moulding 16..19 and dentil course 40..43
    for i, v in enumerate((0.92, 0.74, 0.5, 0.22)):
        c.shade[16 + i, :] = v + (white(25253)[16 + i, :] - 0.5) * 0.06
    dent = (YY >= 40) & (YY < 44) & (XX % 4 < 3)
    c.shade[(YY >= 40) & (YY < 44)] = 0.3
    c.shade[dent] = 0.62
    c.shade += emboss(dent, hi=0.2, lo=0.22) * ((YY >= 40) & (YY < 44))
    c.paint((YY >= 40) & (YY < 44) & ~dent, "limestone_dk")
    c.shade[44, :] -= 0.18
    # frieze 20..39: sunk square coffers, each with a raised four-petal rosette
    fr = (YY >= 20) & (YY < 40)
    lx, ly = XX % 16, YY - 20
    sunk = fr & (lx >= 2) & (lx <= 13) & (ly >= 2) & (ly <= 17)
    pen = Pen()
    for cx in range(8, S, 16):
        for ddx, ddy in ((-3, 0), (3, 0), (0, -3), (0, 3)):
            pen.ellipse(cx + ddx - 2.6, 30 + ddy - 2.6, cx + ddx + 2.6, 30 + ddy + 2.6)
    rose = pen.mask() & sunk
    boss = np.zeros((S, S), bool)
    for cx in range(8, S, 16):
        boss |= disc(cx, 30, 1.5)
    c.shade[fr] = 0.56 + (fbm(8, 3, 25254) - 0.5)[fr] * 0.12
    c.shade[sunk] -= 0.14
    c.shade += emboss(~sunk, hi=0.0, lo=0.0, cast=0.3, cast_len=2) * sunk
    c.shade += emboss(sunk, hi=0.16, lo=0.0) * sunk
    c.shade[rose] = 0.6
    c.shade += emboss(rose, hi=0.22, lo=0.2, cast=0.22) * sunk
    c.shade[boss] = 0.82
    c.shade[shift(boss, 1, 1) & ~boss] -= 0.15
    c.paint(sunk & ~rose & (fbm(6, 3, 25255) + (BAYER - 0.5) * 0.2 > 0.62), "limestone_dk")
    c.shade[fr & ~sunk & ((lx == 1) | (lx == 14))] -= 0.04
    # weathering: rain run-off below the mouldings, darker grime low down
    st = np.zeros((S, S))
    for _ in range(9):
        streak(st, r, r.integers(0, S), int(r.choice((20, 44))), r.integers(6, 18), width=int(r.integers(1, 4)),
               strength=r.uniform(0.4, 0.8), wander=0.08)
    st *= 0.5 + 0.5 * fbm(8, 2, 25256, aspect=(2, 0.25))
    c.shade -= st * 0.2 + np.clip(fbm(3, 4, 25257) - 0.55, 0, 1) * 0.4
    specks(c, 25258, 0.02, 0.15)
    return c.render(dither=0.55, grain=0.3, seed=25259)


# ---------------------------------------------------------------------------
# Concrete and stone
# ---------------------------------------------------------------------------

def wall_concrete_rebar():
    r = rng(2626)
    c = Canvas("conc_cool")
    c.shade = 0.54 + (fbm(4, 5, 26261) - 0.5) * 0.3 + (fbm(16, 2, 26262) - 0.5) * 0.1
    c.shade[47, :] -= 0.16                                     # pour joint
    c.shade[48, :] += 0.05
    specks(c, 26263, 0.014, 0.22)
    # saw-cut repair patch, smoother and lighter than the old pour
    patch = rect(39, 6, 19, 15)
    c.paint(patch, "conc_patch")
    c.shade[patch] = (0.55 + (fbm(6, 3, 26264) - 0.5) * 0.14 + (white(26265) - 0.5) * 0.05)[patch]
    c.shade += emboss(patch, hi=0.1, lo=0.12, cast=0.1)
    # spalled hole exposing a rusty rebar grid
    dist = np.hypot(wrapd(XX, 19) / 1.25, wrapd(YY, 29))
    spall = dist < 11.5 * (1 + (fbm(6, 3, 26266) - 0.5) * 0.7 + (white(26267) - 0.5) * 0.08)
    spall = erode(dilate(spall))
    inner = erode(spall)
    rough = 0.32 + (fbm(12, 2, 26268) - 0.5) * 0.25 + (white(26269) - 0.5) * 0.22
    c.shade[spall] = rough[spall]
    c.shade += emboss(~spall, hi=0.0, lo=0.08, cast=0.3, cast_len=2)
    c.shade += emboss(spall, hi=0.0, lo=0.0) + (shift(~spall, -1, -1) & spall) * 0.12
    bars = np.zeros((S, S), bool)
    for bx in (12, 25):                                        # vertical bars sit behind
        m = inner & ((XX == bx) | (XX == bx + 1))
        c.shade[m] = np.where(XX == bx, 0.62, 0.36)[m]
        bars |= m
    for by in (23, 34):
        m = inner & ((YY == by) | (YY == by + 1))
        c.shade[m] = np.where(YY == by, 0.66, 0.38)[m]
        c.shade[inner & (YY == by + 2) & ~bars] -= 0.12
        bars |= m
    c.shade[bars & (white(26270) < 0.2)] -= 0.15              # rib bumps
    c.paint(bars, "rebar")
    # rust bleeding out of the hole and the patch edge
    st = np.zeros((S, S))
    for x0 in (11, 13, 24, 26, 18):
        streak(st, r, x0 + int(r.integers(-1, 2)), 38, r.integers(12, 24), width=int(r.integers(1, 3)),
               strength=r.uniform(0.6, 1.0), wander=0.12)
    for _ in range(6):
        streak(st, r, r.integers(0, S), r.integers(0, S), r.integers(8, 22), width=int(r.integers(1, 3)),
               strength=r.uniform(0.3, 0.6), wander=0.12)
    st *= 0.5 + 0.5 * fbm(8, 2, 26271, aspect=(2, 0.25))
    rust = (st + (BAYER - 0.5) * 0.25 > 0.5) & ~spall & ~patch
    c.paint(rust, "rust_stain")
    c.shade -= st * 0.12
    for a in (0.3, 2.4, 4.4):
        x, y = 19 + math.cos(a) * 12, 29 + math.sin(a) * 10
        draw_crack(c, crack(r, x, y, r.integers(10, 20), a, wiggle=0.4) & ~spall & ~patch, 0.28, 0.06)
    c.shade -= np.clip(fbm(3, 4, 26272) - 0.55, 0, 1) * 0.45
    return c.render(dither=0.6, grain=0.45, seed=26273)


def concrete_panel_base(c, r, seed, ramp_name):
    """32 x 32 precast panels with chamfered edges and dark sealant joints."""
    joint = (XX % 32 < 2) | (YY % 32 < 2)
    tid = (YY // 32) * 2 + XX // 32
    tone = r.normal(0, 0.05, 4)
    c.paint(~joint, ramp_name)
    c.paint(joint, "mortar_dark")
    c.shade = 0.56 + tone[tid] + (fbm(4, 4, seed) - 0.5) * 0.18 + (fbm(16, 2, seed + 1) - 0.5) * 0.06
    c.shade += emboss(~joint, hi=0.18, lo=0.2, cast=0.0)
    c.shade += emboss(erode(~joint), hi=0.06, lo=0.08)
    c.shade[joint] = 0.45
    c.shade[joint & ((XX % 32 == 1) | (YY % 32 == 1))] = 0.25
    return joint


def wall_concrete_panels():
    r = rng(2727)
    c = Canvas("conc_beige")
    joint = concrete_panel_base(c, r, 27271, "conc_beige")
    # exposed aggregate: pebbles of mixed tone standing proud of the matrix
    pf = fbm(16, 2, 27272) + (white(27273) - 0.5) * 0.35
    peb = (pf > 0.66) & erode(~joint)
    ptone = (white(27274) - 0.5) * 0.4
    c.paint(peb, "pebble")
    c.shade[peb] = (0.55 + ptone + (pf - 0.75) * 0.6)[peb]
    c.shade += emboss(peb, hi=0.12, lo=0.12, cast=0.1) * ~joint
    # lifting-anchor recesses
    for px, py in ((16, 9), (48, 9), (16, 41), (48, 41)):
        hole = rect(px - 1, py - 1, 2, 2)
        c.shade[hole] = 0.3
        c.paint(hole, "mortar_dark")
        c.shade += emboss(~hole, hi=0.0, lo=0.08) * dilate(hole)
        c.shade[shift(hole, 1, 1) & ~hole] += 0.12
    st = np.zeros((S, S))
    for _ in range(8):
        streak(st, r, r.integers(0, S), int(r.choice((2, 34))) + int(r.integers(0, 3)), r.integers(8, 26),
               width=int(r.integers(1, 4)), strength=r.uniform(0.4, 0.8), wander=0.1)
    st *= (0.5 + 0.5 * fbm(8, 2, 27275, aspect=(2, 0.25))) * ~joint
    c.shade -= st * 0.2 + np.clip(fbm(3, 4, 27276) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.55, grain=0.3, seed=27277)


def wall_marble():
    c = Canvas("marble_w")
    flow = 2 * np.pi * (XX + YY) / S + 4.0 * fbm(2, 5, 28281)
    band = 0.5 + 0.5 * np.sin(flow)
    c.shade = 0.7 + (band - 0.5) * 0.12 + (fbm(4, 4, 28282) - 0.5) * 0.16
    vein, halo = marble(28283, 1, 1, 4.0, 0.35)
    fine, fhalo = marble(28285, 2, 1, 6.0, 0.5)
    cloud = halo * 0.9 + fhalo * 0.5
    c.paint(cloud + (BAYER - 0.5) * 0.3 > 0.55, "marble_cloud")
    c.shade -= cloud * 0.16
    c.paint(vein, "marble_vein")
    c.shade[vein] = (0.55 + (fbm(6, 2, 28287) - 0.5) * 0.7)[vein]
    c.shade[fine & ~vein] -= 0.2
    seam = XX % 32 == 0
    c.paint(seam, "marble_seam")
    c.shade[seam] = 0.45
    c.shade[shift(seam, 0, 1)] += 0.05
    c.shade += np.clip(1 - np.abs(wrapd(XX + YY * 0.5, 20)) / 7, 0, 1) * 0.07   # polish sheen
    c.shade -= np.clip(fbm(3, 4, 28288) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.45, grain=0.15, seed=28289)


def wall_rock():
    r = rng(2929)
    c = Canvas("rock")
    # layered rock: warped strata, each ledge lit along its lip with a dark undercut
    w = YY + 14 * fbm(2, 4, 29291) + 4 * fbm(6, 3, 29292)
    f = (w / 16.0) % 1.0
    lip = f < 0.09
    under = f > 0.87
    cid, d1, d2 = voronoi(5, 4, 29293, jitter=0.9, warp=8.0, sy=1.6)
    face = r.uniform(-1, 1, int(cid.max()) + 1)
    h = fbm(3, 5, 29294)
    c.shade = 0.54 + face[cid] * 0.1 + (h - 0.5) * 0.3 + relief(fbm(8, 3, 29295), 3.0) - f * 0.22
    c.shade += (white(29296) - 0.5) * 0.08
    c.shade[lip] += 0.2
    c.shade[under] -= 0.22
    crev = under & (f > 0.93) & (fbm(6, 3, 29297) > 0.4)
    joints = ((d2 - d1) < 1.0) & ~lip & (fbm(4, 3, 29290) > 0.45)
    c.paint(crev | joints, "rock_dark")
    c.shade[crev] = 0.25
    c.shade[joints] = 0.4
    c.shade[shift(joints, 0, 1) & ~joints] += 0.08
    specks(c, 29298, 0.03, 0.18, ~crev)
    c.shade -= np.clip(fbm(3, 4, 29299) - 0.55, 0, 1) * 0.5
    wet = (fbm(4, 3, 29289) > 0.62) & (white(29288) < 0.05) & lip
    c.shade[wet] += 0.32
    return c.render(dither=0.6, grain=0.4, seed=29300)


def mat(c, name):
    """Material index for `name`, registering its ramp on first use."""
    if name not in c.ids:
        c.paint(np.zeros((S, S), bool), name)
    return c.ids[name]


def inset(c, m, shadow=0.2, lip=0.1):
    """Shade a recessed region: shadowed top-left inner edge, lit lower lip."""
    c.shade += emboss(~m, hi=0.0, lo=0.0, cast=shadow) * m
    c.shade[m & (~shift(m, -1, 0) | ~shift(m, 0, -1))] += lip


def hazard_paint(c, region, seed, period=16, wear=0.7, sign=1):
    """Worn diagonal yellow/black hazard paint over `region` (shared)."""
    stripe = ((XX + sign * YY) % period) < period // 2
    w = fbm(6, 4, seed) + (white(seed + 1) - 0.5) * 0.3
    paint = region & (w < wear)
    c.paint(paint & stripe, "hz_yellow")
    c.paint(paint & ~stripe, "hz_black")
    c.shade[paint] = (0.62 + (fbm(8, 3, seed + 2) - 0.5) * 0.3)[paint]
    c.shade += emboss(paint, hi=0.06, lo=0.0, cast=0.1) * region
    return paint


def button(c, x, y, w, h, name, lit=0.6):
    """Square push button with a lit top-left rim and a glint."""
    m = rect(x, y, w, h)
    c.paint(m, name)
    c.shade[m] = lit
    c.shade += emboss(m, hi=0.22, lo=0.25, cast=0.25) * dilate(m)
    c.shade[y, x] = min(1.0, lit + 0.35)
    return m


# ---------------------------------------------------------------------------
# Metal and industrial
# ---------------------------------------------------------------------------

def wall_corrugated():
    r = rng(3030)
    c = Canvas("galv")
    # box-rib profile, period 16: pan, lit rising flank, rib top, shaded flank, pan stiffener
    prof = np.array([0.46, 0.46, 0.46, 0.46, 0.92, 0.8, 0.68, 0.66, 0.64, 0.62, 0.14, 0.24, 0.4, 0.44, 0.46, 0.46])
    c.shade = prof[XX % 16] + (fbm(4, 4, 30301, aspect=(0.5, 2)) - 0.5) * 0.08
    c.shade += (fbm(16, 2, 30302) - 0.5) * 0.05                                    # zinc spangle
    # end lap: the upper sheet overlaps the lower one at y = 40
    c.shade[39, :] += 0.1
    c.shade[40, :] = 0.12
    c.shade[41, :] -= 0.16
    c.shade[42, :] -= 0.06
    st = np.zeros((S, S))
    for x in range(1, S, 16):
        for y in (5, 36):
            stamp(c.shade, x, y, SCREW_HEAD, SCREW_SHADOW)
            if r.random() < 0.6:
                streak(st, r, x, y + 2, r.integers(6, 16), strength=0.9)
    rust = st + (BAYER - 0.5) * 0.3 > 0.45
    c.paint(rust, "rust")
    c.shade -= st * 0.12
    # white rust blooms and a couple of dents
    wr = (fbm(4, 4, 30304) > 0.78) & (XX % 16 < 4) & ~rust
    c.paint(wr, "galv_white")
    for dx, dy in ((20, 18), (52, 54)):
        bump = np.exp(-(wrapd(XX, dx) ** 2 + wrapd(YY, dy) ** 2) / 10.0)
        c.shade += relief(-bump, 1.6)
    c.shade -= np.clip(fbm(3, 4, 30306) - 0.6, 0, 1) * 0.4
    return c.render(dither=0.45, grain=0.15, seed=30307)


def wall_grate():
    c = Canvas("void")

    def diamond(ox, oy):
        dx = ((XX + 0.5 - ox) % 16) - 8
        dy = ((YY + 0.5 - oy) % 8) - 4
        return np.abs(dx) / 8 + np.abs(dy) / 4

    n = np.minimum(diamond(0, 0), diamond(8, 4))
    hole = n < 0.56
    strand = ~hole
    # far wall glimpsed through the mesh, in the strands' shadow
    c.shade = 0.35 + (fbm(3, 4, 31311) - 0.5) * 0.4
    c.shade[hole & ((YY % 32 == 20) | (YY % 32 == 21))] += 0.2
    c.shade += emboss(strand, hi=0.0, lo=0.0, cast=0.35, cast_len=2) * hole
    c.paint(strand, "mesh")
    c.shade[strand] = (0.56 + (fbm(8, 3, 31312) - 0.5) * 0.2 + (white(31313) - 0.5) * 0.08)[strand]
    c.shade += emboss(strand, hi=0.26, lo=0.24) * strand
    # vertical flat-bar stiffener with bolts
    bar = (XX >= 29) & (XX < 35)
    c.paint(bar, "mesh")
    c.shade[bar] = (0.55 + (fbm(4, 3, 31314, aspect=(0.5, 4)) - 0.5) * 0.15)[bar]
    c.shade += emboss(bar, hi=0.22, lo=0.24, cast=0.3, cast_len=2)
    for y in (6, 38):
        stamp(c.shade, 30, y, BOLT_HEAD, BOLT_SHADOW)
    rustm = strand & (fbm(5, 4, 31315) + (white(31316) - 0.5) * 0.3 > 0.78)
    c.paint(rustm, "rust")
    c.shade -= np.clip(fbm(3, 4, 31317) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.2, seed=31318)


def wall_hazard():
    r = rng(3232)
    c = Canvas("steel")
    c.shade = 0.5 + (fbm(4, 4, 32321) - 0.5) * 0.15 + (white(32322) - 0.5) * 0.06
    seam = YY == 63
    plate = ~seam
    paint = hazard_paint(c, plate, 32323, period=16, wear=0.74)
    for _ in range(9):                                         # scrapes through the paint
        x0, y0 = r.integers(0, S, 2)
        a, L = r.uniform(-0.4, 0.4), r.integers(4, 14)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        c.mat[ys, xs] = mat(c, "steel")
        c.shade[ys, xs] = 0.7
        c.shade[(ys + 1) % S, xs] -= 0.08
    bare = plate & ~paint
    rim = bare & dilate(paint) & (white(32324) < 0.6)
    c.paint(rim, "rust")
    c.shade[rim] = 0.45
    c.paint(seam, "hz_black")
    c.shade[seam] = 0.05
    c.shade[0, :] += 0.12
    for x in range(4, S, 16):
        for y in (2, 58):
            c.paint(rect(x, y, 4, 4), "steel")
            stamp(c.shade, x, y, BOLT_HEAD, BOLT_SHADOW)
    st = np.zeros((S, S))
    for _ in range(8):
        streak(st, r, r.integers(0, S), r.integers(0, S), r.integers(8, 24), width=int(r.integers(1, 4)),
               strength=r.uniform(0.4, 0.8), wander=0.1)
    st *= 0.5 + 0.5 * fbm(8, 2, 32325, aspect=(2, 0.25))
    c.shade -= st * 0.2 + np.clip(fbm(3, 4, 32326) - 0.55, 0, 1) * 0.45
    return c.render(dither=0.55, grain=0.3, seed=32327)


def gauge(c, cx, cy, rad, needle_a):
    """Round pressure gauge: chrome bezel, cream dial, ticks, red needle."""
    ox, oy = wrapd(XX + 0.5, cx), wrapd(YY + 0.5, cy)
    d = np.hypot(ox, oy)
    bezel = (d < rad) & (d >= rad - 1.8)
    face = d < rad - 1.8
    lit = -(ox + oy) / (rad * 1.4)
    c.paint(bezel, "chrome")
    c.shade[bezel] = (0.55 + lit * 0.4)[bezel]
    c.shade += emboss(bezel | face, hi=0.0, lo=0.0, cast=0.3, cast_len=2)
    c.paint(face, "dial")
    c.shade[face] = (0.72 - np.clip(d - (rad - 4), 0, 3) * 0.05 + lit * 0.08)[face]
    rt = rad - 3.0
    for k in range(7):
        a = math.radians(135 + k * 45)
        x, y = int(round(cx - 0.5 + math.cos(a) * rt)) % S, int(round(cy - 0.5 + math.sin(a) * rt)) % S
        c.mat[y, x] = mat(c, "hz_black")
        c.shade[y, x] = 0.3
    ys, xs = line_pts(cx - 0.5, cy - 0.5, cx - 0.5 + math.cos(needle_a) * (rad - 3),
                      cy - 0.5 + math.sin(needle_a) * (rad - 3))
    c.mat[ys, xs] = mat(c, "btn_red")
    c.shade[ys, xs] = 0.6
    hub = rect(int(cx - 1), int(cy - 1), 2, 2)
    c.paint(hub, "hz_black")
    c.shade[hub] = 0.5
    c.shade[face & (ox + oy < -rad * 0.9) & (d > rad - 4.5)] += 0.2     # glass glint


def wall_machinery():
    r = rng(3333)
    c = Canvas("mach_green")
    c.shade = 0.52 + (fbm(4, 4, 33331) - 0.5) * 0.14 + (white(33332) - 0.5) * 0.05
    seam = (XX == 63) | (YY == 63)
    c.shade += emboss(~seam, hi=0.14, lo=0.16)
    c.shade[seam] = 0.06
    gauge(c, 13, 13, 9, math.radians(200))
    gauge(c, 34, 12, 7, math.radians(330))
    # louvred vent block
    frame = rect(4, 29, 37, 23)
    inner = rect(6, 31, 33, 19)
    c.shade[frame] = 0.6
    c.shade += emboss(frame, hi=0.2, lo=0.22, cast=0.25) * dilate(frame)
    c.paint(inner, "console")
    sy = (YY - 31) % 3
    for k, v in enumerate((0.7, 0.42, 0.06)):
        c.shade[inner & (sy == k)] = v
    c.shade[inner & (XX == 6)] -= 0.2
    for bx, by in ((5, 30), (38, 30), (5, 49), (38, 49)):
        stamp(c.shade, bx, by, SCREW_HEAD, SCREW_SHADOW)
    # small hazard label
    lab = rect(6, 55, 16, 5)
    c.paint(lab & (((XX + YY) % 6) < 3), "hz_yellow")
    c.paint(lab & (((XX + YY) % 6) >= 3), "hz_black")
    c.shade[lab] = 0.65
    c.shade += emboss(lab, hi=0.1, lo=0.1, cast=0.15) * dilate(lab)
    # vertical copper pipe with a flange and a red hand-wheel valve
    pipe = (XX >= 49) & (XX < 57)
    c.paint(pipe, "copper")
    c.shade[pipe] = (cyl((XX - 52.5) / 4.2) * 0.9 + (fbm(4, 3, 33333, aspect=(0.5, 4)) - 0.5) * 0.1)[pipe]
    c.shade[(XX == 57) | (XX == 58)] -= 0.25
    fl = rect(47, 44, 12, 3)
    c.paint(fl, "copper")
    c.shade[fl] = np.array([0.8, 0.55, 0.3])[(YY - 44)[fl]]
    for bx in (47, 57):
        c.shade[45, bx] = 0.9
    wx, wy = XX + 0.5 - 53, YY + 0.5 - 22
    wd = np.hypot(wx, wy)
    wheel = (np.abs(wd - 6.2) < 1.0) | ((wd < 6) & ((np.abs(wx) < 0.8) | (np.abs(wy) < 0.8)))
    c.paint(wheel, "btn_red")
    c.shade[wheel] = (0.55 - (wx + wy) / 16.0)[wheel]
    c.shade += emboss(wheel, hi=0.0, lo=0.0, cast=0.25) * ~wheel
    hub = rect(52, 21, 2, 2)
    c.paint(hub, "chrome")
    c.shade[hub] = 0.8
    # oil weep under the valve, scuffs, grime
    st = np.zeros((S, S))
    streak(st, r, 50, 30, 30, width=2, strength=0.9, wander=0.06)
    for _ in range(6):
        streak(st, r, r.integers(0, 46), r.choice((1, 23, 52)), r.integers(6, 16), strength=r.uniform(0.4, 0.8))
    st *= 0.5 + 0.5 * fbm(8, 2, 33334, aspect=(2, 0.25))
    c.shade -= st * 0.2 + np.clip(fbm(3, 4, 33335) - 0.55, 0, 1) * 0.45
    return c.render(dither=0.5, grain=0.25, seed=33336)


def wall_control():
    r = rng(3434)
    c = Canvas("console")
    c.shade = 0.5 + (fbm(4, 4, 34341) - 0.5) * 0.1 + (white(34342) - 0.5) * 0.04
    seam = (XX == 63) | (YY == 63)
    c.shade += emboss(~seam, hi=0.14, lo=0.16)
    c.shade[seam] = 0.05
    # two green CRT readouts: a waveform and a bar graph
    for sx0, kind in ((4, 0), (34, 1)):
        bez = rect(sx0, 4, 26, 18)
        scr = rect(sx0 + 2, 6, 22, 14)
        c.shade[bez] = 0.72
        c.shade += emboss(bez, hi=0.18, lo=0.2, cast=0.25) * dilate(bez)
        c.paint(scr, "screen_green")
        lx, ly = XX - (sx0 + 2), YY - 6
        g = 0.14 - ((ly % 2) == 1) * 0.04 + (((lx % 4) == 0) | ((ly % 4) == 0)) * 0.1
        if kind == 0:
            wave = np.rint(6.5 + 4.5 * np.sin(lx * 0.62 + 0.4) * np.cos(lx * 0.17)).astype(int)
            g = np.where(ly == wave, 0.98, g)
            g = np.where(np.abs(ly - wave) == 1, np.maximum(g, 0.5), g)
        else:
            hts = r.integers(3, 12, 6)
            hcol = hts[np.clip(lx // 4, 0, 5)]
            barm = ((lx % 4) < 2) & (ly >= 13 - hcol) & (ly < 13)
            g = np.where(barm, 0.78, g)
            g = np.where(barm & (ly == 13 - hcol), 0.98, g)
        c.shade[scr] = g[scr]
        inset(c, scr, 0.08, 0.0)
        c.shade[scr & (lx + ly < 4)] += 0.1
    # coloured push buttons with label strips
    cols = ("btn_red", "btn_green", "btn_yellow", "btn_blue", "btn_green", "btn_red")
    for k, name in enumerate(cols):
        x = 5 + k * 9 + (k >= 3)
        button(c, x, 26, 5, 5, name, 0.75 if k in (1, 3) else 0.5)
        lab = rect(x, 33, 5, 1)
        c.paint(lab, "dial")
        c.shade[lab] = 0.55
    # toggle switches and status LEDs
    for k in range(5):
        x = 5 + k * 6
        base = rect(x, 38, 4, 6)
        c.shade[base] = 0.25
        inset(c, base, 0.0, 0.12)
        up = r.random() < 0.5
        lev = rect(x + 1, 37 if up else 41, 2, 3)
        c.paint(lev, "chrome")
        c.shade[lev] = np.where(XX == x + 1, 0.85, 0.5)[lev]
    for k in range(5):
        name = ("btn_green", "btn_green", "btn_yellow", "btn_red", "btn_green")[k]
        on = r.random() < 0.7
        led = rect(37 + k * 5, 39, 2, 2)
        c.paint(led, name)
        c.shade[led] = 0.95 if on else 0.3
        if on:
            c.shade[39, 37 + k * 5] = 1.0
    # rotary knobs and a small keypad
    for kx in (11, 27):
        ox, oy = XX + 0.5 - kx, YY + 0.5 - 53
        d = np.hypot(ox, oy)
        knob = d < 5.2
        ring = (d >= 5.2) & (d < 6.4)
        c.paint(ring, "chrome")
        c.shade[ring] = (0.5 - (ox + oy) / 14.0)[ring]
        c.paint(knob, "hz_black")
        c.shade[knob] = (0.55 - (ox + oy) / 16.0)[knob]
        c.shade += emboss(knob | ring, hi=0.0, lo=0.0, cast=0.3, cast_len=2)
        a = r.uniform(0, 2 * math.pi)
        ys, xs = line_pts(kx - 0.5, 52.5, kx - 0.5 + math.cos(a) * 4, 52.5 + math.sin(a) * 4)
        c.mat[ys, xs] = mat(c, "dial")
        c.shade[ys, xs] = 0.9
    for j in range(4):
        for i in range(3):
            key = rect(42 + i * 5, 46 + j * 4, 4, 3)
            c.paint(key, "chrome")
            c.shade[key] = 0.5
            c.shade += emboss(key, hi=0.25, lo=0.2, cast=0.2) * dilate(key)
    c.shade -= np.clip(fbm(3, 4, 34343) - 0.6, 0, 1) * 0.35
    for _ in range(8):
        x, y = int(r.integers(0, S)), int(r.integers(0, S))
        c.shade[y, np.arange(x, x + int(r.integers(2, 5))) % S] += 0.06
    return c.render(dither=0.45, grain=0.15, seed=34344)


def door_security():
    r = rng(3535)
    c = Canvas("sec_steel")
    c.shade = 0.5 + (fbm(4, 3, 35351, aspect=(4, 0.5)) - 0.5) * 0.1 + (fbm(3, 4, 35352) - 0.5) * 0.12
    c.shade += (white(35353) - 0.5) * 0.05
    gap = (XX == 63) | (YY == 63)
    frame = ((XX < 5) | (XX >= 58) | (YY < 5) | (YY >= 58)) & ~gap
    c.shade[frame] += 0.08
    c.shade += emboss(frame, hi=0.22, lo=0.24, cast=0.3, cast_len=2)
    inner = ~frame & ~gap
    hz = inner & (((YY >= 6) & (YY < 12)) | ((YY >= 51) & (YY < 57)))
    hazard_paint(c, hz, 35354, period=12, wear=0.8, sign=-1)
    inset(c, hz, 0.25, 0.0)
    # interlocking centre split of the two leaves
    sx = np.where(((YY // 8) % 2) == 0, 30, 33)
    seam = inner & ~hz & ((XX == sx) | ((YY % 8 == 0) & (XX >= 30) & (XX <= 33)))
    c.paint(seam, "hz_black")
    c.shade[seam] = 0.1
    c.shade[shift(seam, 0, 1) & ~seam & inner] += 0.12
    # hydraulic locking bars on each leaf
    for y0 in (19, 37):
        for x0, x1 in ((8, 27), (37, 56)):
            bar = rect(x0, y0, x1 - x0, 5)
            c.paint(bar, "chrome")
            c.shade[bar] = (cyl((YY - (y0 + 2)) / 2.6) * 0.85)[bar]
            c.shade += emboss(bar, hi=0.0, lo=0.0, cast=0.32, cast_len=2) * ~bar
            for bx in (x0 - 1, x1 - 3):
                cap = rect(bx, y0 - 1, 4, 7)
                c.paint(cap, "sec_steel")
                c.shade[cap] = 0.58
                c.shade += emboss(cap, hi=0.22, lo=0.24, cast=0.2) * dilate(cap)
    # card reader with a red status light
    rd = rect(48, 27, 7, 8)
    c.paint(rd, "console")
    c.shade[rd] = 0.3
    c.shade += emboss(rd, hi=0.2, lo=0.2, cast=0.25) * dilate(rd)
    led = rect(50, 28, 3, 2)
    c.paint(led, "led_red")
    c.shade[led] = 0.95
    c.shade[32, 50:53] = 0.02
    for x in range(8, 56, 8):
        stamp(c.shade, x, 1, RIVET_HEAD, RIVET_SHADOW)
        stamp(c.shade, x, 59, RIVET_HEAD, RIVET_SHADOW)
    for y in range(9, 56, 8):
        stamp(c.shade, 1, y, RIVET_HEAD, RIVET_SHADOW)
        stamp(c.shade, 59, y, RIVET_HEAD, RIVET_SHADOW)
    c.paint(gap, "hz_black")
    c.shade[gap] = 0.04
    st = np.zeros((S, S))
    for _ in range(10):
        streak(st, r, r.integers(5, 58), r.choice((12, 24, 42)), r.integers(4, 14), strength=0.8)
    c.shade -= st * 0.14 + np.clip(fbm(3, 4, 35355) - 0.55, 0, 1) * 0.45
    for _ in range(10):
        x0, y0 = r.integers(0, S, 2)
        a, L = r.uniform(0, math.pi), r.integers(3, 8)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        c.shade[ys, xs] += 0.1
    return c.render(dither=0.55, grain=0.25, seed=35356)


# ---------------------------------------------------------------------------
# Sci-fi
# ---------------------------------------------------------------------------

def chamfer_rect(x, y, w, h, k):
    """Rectangle with its four corners cut at 45 degrees by k px."""
    lx, ly = XX - x, YY - y
    m = (lx >= 0) & (lx < w) & (ly >= 0) & (ly < h)
    cut = (lx + ly < k) | ((w - 1 - lx) + ly < k) | (lx + (h - 1 - ly) < k) | ((w - 1 - lx) + (h - 1 - ly) < k)
    return m & ~cut


def wall_scifi():
    c = Canvas("scifi_dark")
    c.shade = 0.35 + (fbm(4, 3, 36361) - 0.5) * 0.1
    plates = chamfer_rect(1, 1, 30, 28, 5) | chamfer_rect(33, 1, 30, 28, 5) | chamfer_rect(1, 37, 62, 26, 6)
    c.paint(plates, "scifi_light")
    c.shade[plates] = (0.6 + (fbm(3, 4, 36362) - 0.5) * 0.12 + (white(36363) - 0.5) * 0.04)[plates]
    c.shade += emboss(plates, hi=0.2, lo=0.22, cast=0.3, cast_len=2)
    # engraved inner outlines on the upper plates
    for x0 in (1, 33):
        inner = chamfer_rect(x0 + 4, 5, 22, 20, 3)
        ring = inner & ~erode(inner)
        c.shade[ring] -= 0.16
        c.shade[shift(ring, 1, 1) & inner & ~ring] += 0.08
    # glowing light strip in the central channel
    seg = XX % 8 < 6
    strip = (YY >= 32) & (YY < 34) & seg
    halo = ((YY == 31) | (YY == 34)) & seg
    c.paint(strip | halo, "glow_cyan")
    c.shade[strip] = 0.95
    c.shade[halo] = 0.45
    c.shade[((YY == 30) | (YY == 35)) & ~plates] += 0.12
    # lower plate: vent slots, a raised service hatch, an indicator
    slots = (XX >= 8) & (XX < 26) & (YY >= 44) & (YY < 57) & ((XX - 8) % 3 == 0)
    c.shade[slots] = 0.12
    c.shade[shift(slots, 0, 1) & ~slots & plates] += 0.1
    hatch = chamfer_rect(34, 43, 22, 15, 3)
    c.shade[hatch] += 0.06
    c.shade += emboss(hatch, hi=0.18, lo=0.2, cast=0.2) * dilate(hatch)
    for bx, by in ((36, 45), (52, 45), (36, 54), (52, 54)):
        stamp(c.shade, bx, by, SCREW_HEAD, SCREW_SHADOW)
    ind = rect(43, 49, 4, 2)
    c.paint(ind, "glow_cyan")
    c.shade[ind] = 0.85
    c.shade -= np.clip(fbm(3, 4, 36364) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.45, grain=0.15, seed=36365)


def wall_computer():
    r = rng(3737)
    c = Canvas("cabinet")
    c.shade = 0.6 + (fbm(4, 4, 37371) - 0.5) * 0.1 + (white(37372) - 0.5) * 0.04
    seam = (XX == 63) | (YY == 63)
    c.shade += emboss(~seam, hi=0.14, lo=0.16)
    c.paint(seam, "console")
    c.shade[seam] = 0.1
    # monitor with lines of readout (just bars, no words)
    bez = rect(4, 4, 56, 25)
    scr = rect(7, 6, 50, 20)
    c.paint(bez, "console")
    c.shade[bez] = 0.45
    c.shade += emboss(bez, hi=0.2, lo=0.24, cast=0.25) * dilate(bez)
    c.paint(scr, "screen_blue")
    lx, ly = XX - 7, YY - 6
    g = np.full((S, S), 0.22) - ((ly % 2) == 1) * 0.04
    for row in range(2, 18, 2):
        x = 2
        end = int(r.integers(14, 47)) if row != 2 else 46
        while x < end:
            wl = int(r.integers(2, 7))
            seg = scr & (ly == row) & (lx >= x) & (lx < min(x + wl, end))
            g[seg] = 0.92 if row == 2 else 0.72
            x += wl + 1
    g[scr & (ly >= 16) & (ly < 18) & (lx >= 16) & (lx < 18)] = 0.98          # cursor
    c.shade[scr] = g[scr]
    inset(c, scr, 0.08, 0.0)
    c.shade[scr & (lx + ly < 5)] += 0.1
    # LED status matrix
    pan = rect(4, 32, 27, 13)
    c.paint(pan, "console")
    c.shade[pan] = 0.2
    inset(c, pan, 0.1, 0.15)
    for j in range(3):
        for i in range(6):
            led = rect(6 + i * 4, 34 + j * 4, 2, 2)
            c.paint(led, ("led_red", "btn_green", "led_amber")[int(r.integers(0, 3))])
            c.shade[led] = 0.95 if r.random() < 0.6 else 0.3
    # drive slots with activity lights
    for k in range(3):
        y = 33 + k * 4
        bay = rect(35, y, 24, 3)
        c.shade[bay] = 0.5
        c.shade += emboss(bay, hi=0.15, lo=0.15) * bay
        slot = rect(37, y + 1, 15, 1)
        c.paint(slot, "console")
        c.shade[slot] = 0.05
        led = rect(55, y + 1, 2, 1)
        c.paint(led, "btn_green")
        c.shade[led] = 0.95 if k != 1 else 0.3
    # tape reels behind a smoked window, vent slits beside them
    win = rect(4, 48, 35, 13)
    c.paint(win, "console")
    c.shade[win] = 0.18
    inset(c, win, 0.1, 0.2)
    for cx in (13, 30):
        ox, oy = XX + 0.5 - cx, YY + 0.5 - 54.5
        d = np.hypot(ox, oy)
        tape = (d < 5.6) & (d >= 2.4)
        hub = d < 2.4
        c.paint(tape, "tape")
        c.shade[tape] = (0.5 + 0.08 * np.cos(d * 2.4) - (ox + oy) / 14)[tape]
        c.paint(hub, "chrome")
        c.shade[hub] = 0.65
        c.shade[hub & ((np.abs(ox) < 0.6) | (np.abs(oy) < 0.6))] = 0.25
    c.shade[win & (np.abs(XX - YY + 46) < 1)] += 0.12
    slit = (XX >= 44) & (XX < 58) & (YY >= 49) & (YY < 60) & ((YY - 49) % 3 == 0)
    c.shade[slit] = 0.1
    c.shade[shift(slit, 1, 0) & ~slit & (XX >= 44) & (XX < 58)] += 0.1
    c.shade -= np.clip(fbm(3, 4, 37373) - 0.6, 0, 1) * 0.35
    return c.render(dither=0.45, grain=0.15, seed=37374)


def wall_conduit():
    c = Canvas("conduit_wall")
    c.shade = 0.48 + (fbm(4, 4, 38381) - 0.5) * 0.14 + (white(38382) - 0.5) * 0.05
    seam = (XX == 63) | (YY == 31) | (YY == 63)
    c.shade += emboss(~seam, hi=0.16, lo=0.18)
    c.shade[seam] = 0.06
    # glow spilling out of the housing onto the wall
    spill = np.exp(-np.maximum(np.abs(XX + 0.5 - 32) - 14, 0) / 4.0)
    c.paint(spill + (BAYER - 0.5) * 0.5 > 0.55, "conduit_lit")
    c.shade += spill * 0.12
    house = (XX >= 18) & (XX < 46)
    c.shade[house] = 0.22
    for x, v in ((18, 0.8), (19, 0.55), (44, 0.45), (45, 0.2)):
        c.shade[:, x] = v
    c.shade[:, 46] -= 0.2
    # the energy tube itself
    t = (XX + 0.5 - 32) / 11.0
    tube = np.abs(t) < 1
    core = np.exp(-(t / 0.42) ** 2)
    swirl = np.sin(2 * np.pi * YY / 16 + 4 * t + 3 * fbm(2, 3, 38383)) * 0.5 + 0.5
    e = 0.3 + 0.62 * core + swirl * 0.18 * (1 - core * 0.5)
    e = np.where(np.abs(t + 0.62) < 0.07, e + 0.3, e)            # reflection on the glass
    e = np.where(np.abs(t) > 0.88, 0.32, e)
    c.paint(tube, "glow_green")
    c.shade[tube] = e[tube]
    # clamp bands with bolts
    for y0 in (12, 44):
        band = (YY >= y0) & (YY < y0 + 5) & house
        c.paint(band, "chrome")
        c.shade[band] = (cyl((YY - y0 - 2) / 2.6) * 0.8)[band]
        c.shade += emboss(band, hi=0.0, lo=0.0, cast=0.3) * ~band * house
        for bx in (19, 42):
            stamp(c.shade, bx, y0 + 1, SCREW_HEAD, SCREW_SHADOW)
    for y in range(5, S, 16):
        stamp(c.shade, 4, y, RIVET_HEAD, RIVET_SHADOW)
        stamp(c.shade, 57, y, RIVET_HEAD, RIVET_SHADOW)
    c.shade -= (np.clip(fbm(3, 4, 38384) - 0.55, 0, 1) * 0.45) * ~tube
    return c.render(dither=0.5, grain=0.2, seed=38385)


def wall_alien():
    r = rng(3939)
    c = Canvas("alien_flesh")
    bump = fbm(6, 3, 39391)
    c.shade = 0.42 + (fbm(3, 4, 39392) - 0.5) * 0.3 + relief(bump, 4.0)
    # vein network in the membrane
    veins = np.zeros((S, S), bool)
    for _ in range(6):
        veins |= crack(r, r.integers(0, S), r.integers(0, S), r.integers(16, 30), r.uniform(0, 6.28),
                       wiggle=0.45, branch=0.12)
    c.paint(veins, "alien_vein")
    c.shade[veins] = 0.62
    c.shade[shift(veins, 1, 0) & ~veins] -= 0.12
    # glowing pustules
    for _ in range(6):
        px, py, pr = r.integers(0, S), r.integers(0, S), r.uniform(1.3, 2.4)
        d = np.hypot(wrapd(XX + 0.5, px), wrapd(YY + 0.5, py))
        pus = d < pr
        c.paint(pus, "alien_glow")
        c.shade[pus] = (0.95 - d / pr * 0.4)[pus]
        c.shade[(d >= pr) & (d < pr + 1.2)] -= 0.18
    # ribs arc between two spines, swelling mid-span and pinching where they join
    u = ((XX + 0.5 - 10) % 32) / 32.0
    for k in range(4):
        yc = 16 * k + 7 + 2.0 * np.sin(np.pi * u) + (k % 2) * 0.8
        th = 1.8 + 1.6 * np.sin(np.pi * u) ** 0.7
        dy = wrapd(YY + 0.5, yc)
        rib = np.abs(dy) < th
        c.paint(rib, "alien_bone")
        c.shade[rib] = (cyl(dy / th) * 0.85 + 0.1 + (fbm(8, 2, 39395 + k) - 0.5) * 0.14)[rib]
        c.shade[(dy >= th) & (dy < th + 2.2) & ~rib] -= 0.24
    # knotted spines running down, over the rib ends
    for tx in (10, 42):
        cx = tx + (fbm(2, 3, 39393 + tx) - 0.5) * 3
        wob = 3.2 + 0.9 * np.cos(2 * np.pi * (YY + 2) / 16)
        t = (XX + 0.5 - cx) / wob
        ten = np.abs(t) < 1
        c.paint(ten, "alien_flesh")
        c.shade[ten] = (cyl(t) * 0.8 + 0.14 + np.cos(2 * np.pi * (YY + 2) / 16) * 0.06)[ten]
        c.shade[(np.abs(t) >= 1) & (np.abs(t) < 1.5)] -= 0.2
    gl = (white(39396) < 0.03) & (relief(bump, 4.0) > 0.04)
    c.shade[gl] += 0.3
    specks(c, 39397, 0.03, 0.15)
    return c.render(dither=0.5, grain=0.3, seed=39398)


def door_scifi():
    c = Canvas("scifi_light")
    c.shade = 0.6 + (fbm(3, 4, 40401) - 0.5) * 0.1 + (white(40402) - 0.5) * 0.04
    gap = (XX == 63) | (YY == 63)
    frame = ((XX < 4) | (XX >= 60) | (YY < 4) | (YY >= 60)) & ~gap
    c.paint(frame, "scifi_dark")
    c.shade[frame] = 0.55
    c.shade += emboss(frame, hi=0.2, lo=0.22, cast=0.3, cast_len=2)
    lights = (YY >= 1) & (YY < 3) & (XX >= 10) & (XX < 54) & ((XX - 10) % 6 < 4)
    c.paint(lights, "glow_amber")
    c.shade[lights] = 0.9
    leaf = ~frame & ~gap
    # Z-shaped split between the two leaves
    sx = np.where(YY < 24, 29, np.where(YY >= 40, 35, 29 + (YY - 24) * 6 // 16))
    seam = leaf & ((XX == sx) | (XX == sx + 1))
    c.paint(seam, "scifi_dark")
    c.shade[seam] = np.where(XX == sx, 0.05, 0.25)[seam]
    c.shade[leaf & (XX == sx + 2)] += 0.1
    c.shade[leaf & (XX == sx - 1)] -= 0.08
    # horizontal grooves and recessed vent rows
    for gy in (17, 47):
        c.shade[leaf & ~seam & (YY == gy)] = 0.25
        c.shade[leaf & ~seam & (YY == gy + 1)] += 0.12
    vent = leaf & ~seam & (YY >= 51) & (YY < 57) & (((XX >= 8) & (XX < 24)) | ((XX >= 40) & (XX < 56))) & (XX % 3 == 0)
    c.shade[vent] = 0.15
    # light bars on each leaf
    for bx in (9, 53):
        bar = rect(bx, 24, 2, 16)
        c.paint(bar, "glow_amber")
        c.shade[bar] = np.where(XX == bx, 0.95, 0.7)[bar]
        c.shade[dilate(bar) & ~bar] -= 0.12
    # central lock ring straddling the split
    ox, oy = XX + 0.5 - 32, YY + 0.5 - 32
    d = np.hypot(ox, oy)
    disc_m = d < 9.5
    c.paint(disc_m, "scifi_dark")
    c.shade[disc_m] = (0.5 - (ox + oy) / 40.0)[disc_m]
    ang = np.degrees(np.arctan2(oy, ox)) % 90
    ring = (d >= 5.5) & (d < 7.5) & (np.abs(ang - 45) < 33)
    c.paint(ring, "glow_amber")
    c.shade[ring] = 0.92
    c.shade += emboss(disc_m, hi=0.18, lo=0.2, cast=0.3, cast_len=2) * dilate(disc_m)
    hub = d < 2.5
    c.paint(hub, "chrome")
    c.shade[hub] = 0.7
    c.shade[seam & disc_m] = 0.05
    c.paint(gap, "scifi_dark")
    c.shade[gap] = 0.02
    c.shade -= np.clip(fbm(3, 4, 40403) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.45, grain=0.15, seed=40404)


# ---------------------------------------------------------------------------
# Wood
# ---------------------------------------------------------------------------

def wood_grain(seed, coord, k=24, turb=9.0, phase=0.0):
    """0..1 wood-grain stripes across `coord` (XX: vertical grain, YY: horizontal)."""
    return 0.5 + 0.5 * np.sin(2 * np.pi * k * coord / S + turb * fbm(3, 4, seed) + phase)


def knot(c, kx, ky, sel, rx=1.2, ry=2.0, depth=0.35):
    """Dark knot with a few growth rings bending the grain around it."""
    d = np.hypot(wrapd(XX + 0.5, kx) / rx, wrapd(YY + 0.5, ky) / ry)
    c.shade -= (np.exp(-(d / 1.3) ** 2) * depth) * sel
    c.shade += (np.where(d < 4.5, np.sin(d * 2.4) * 0.07, 0.0)) * sel


def wall_wood():
    r = rng(4141)
    c = Canvas("wood")
    pid, lx = XX // 8, XX % 8
    gap = lx == 7
    tone = r.normal(0, 0.06, 8)
    ph = r.uniform(0, 2 * np.pi, 8)
    g = wood_grain(41411, XX, 24, 9.0, ph[pid])
    c.shade = 0.55 + tone[pid] + (g - 0.5) * 0.16 + (fbm(8, 3, 41412, aspect=(4, 0.25)) - 0.5) * 0.16
    c.shade[lx == 0] += 0.1
    c.shade[lx == 6] -= 0.1
    for _ in range(3):
        p = int(r.integers(0, 8))
        knot(c, p * 8 + 3.5, r.integers(0, S), (pid == p) & ~gap)
    jy = r.integers(0, S, 8)
    for p in range(8):
        sel = (pid == p) & ~gap
        c.shade[sel & (YY == jy[p])] = 0.1
        c.shade[sel & (YY == (jy[p] + 1) % S)] += 0.1
        for ny in (jy[p] - 3, jy[p] + 4, jy[p] + 33):
            for nx in (1, 5):
                stamp(c.shade, p * 8 + nx, ny, {(0, 0): 0.16}, {(1, 1): 0.06, (-1, -1): 0.06})
    c.paint(gap, "wood_gap")
    c.shade[gap] = 0.45
    for _ in range(10):                                       # scratches
        x0, y0 = r.integers(0, S, 2)
        ys, xs = line_pts(x0, y0, x0 + r.integers(-2, 3), y0 + r.integers(3, 9))
        c.shade[ys, xs] += 0.08
    c.shade -= np.clip(fbm(3, 4, 41413) - 0.6, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.25, seed=41414)


def wall_wood_old():
    r = rng(4242)
    c = Canvas("wood_grey")
    edges = np.array([0, 11, 21, 32, 43, 53, 64])
    bid = np.searchsorted(edges[1:], YY, side="right")
    ly = YY - edges[bid]
    bh = (edges[1:] - edges[:-1])[bid]
    gap = (ly == bh - 1) | ((ly == bh - 2) & np.isin(bid, (1, 4)) & (fbm(3, 2, 42420) > 0.5))
    tone = r.normal(0, 0.07, 6)
    ph = r.uniform(0, 2 * np.pi, 6)
    g = wood_grain(42421, YY, 22, 8.0, ph[bid])
    c.shade = 0.52 + tone[bid] + (g - 0.5) * 0.18 + (fbm(8, 3, 42422, aspect=(0.25, 4)) - 0.5) * 0.22
    c.shade[ly == 0] += 0.12
    c.shade[(ly == bh - 2) & ~gap] -= 0.12
    c.paint((fbm(3, 4, 42423) + (BAYER - 0.5) * 0.2 > 0.72) & ~gap, "wood")
    st = np.zeros((S, S))
    for b in range(6):
        jx = int(r.integers(0, S))
        sel = (bid == b) & ~gap
        c.shade[sel & (XX == jx)] = 0.08
        c.shade[sel & (XX == (jx + 1) % S)] += 0.1
        for nx in (jx - 2, jx + 3):
            for ny in (edges[b] + 2, edges[b + 1] - 4):
                c.paint(rect(nx, ny, 1, 1), "rust")
                c.shade[ny % S, nx % S] = 0.3
                if r.random() < 0.4:
                    streak(st, r, nx, ny + 1, r.integers(3, 8), strength=0.9, wander=0.0)
    rs = (st + (BAYER - 0.5) * 0.3 > 0.55) & ~gap
    c.paint(rs, "rust_stain")
    c.shade -= st * 0.12
    for _ in range(7):                                        # splits along the grain
        m = crack(r, r.integers(0, S), r.integers(0, S), r.integers(6, 20), r.choice((0.0, math.pi)),
                  wiggle=0.06, branch=0.0) & ~gap
        c.shade[m] -= 0.3
        c.shade[shift(m, 1, 0) & ~m & ~gap] += 0.08
    for kx, ky in ((14, 26), (47, 47)):                       # knot holes
        hole = disc(kx, ky, 1.6)
        c.paint(hole, "wood_gap")
        c.shade[hole] = 0.2
        c.shade[dilate(hole) & ~hole] -= 0.15
        c.shade[shift(hole, 1, 1) & ~hole] += 0.25
    c.paint(gap, "wood_gap")
    c.shade[gap] = (0.3 + (white(42424) - 0.5) * 0.2)[gap]
    c.shade -= np.clip(fbm(3, 4, 42425) - 0.55, 0, 1) * 0.45
    return c.render(dither=0.55, grain=0.3, seed=42426)


def wall_logs():
    r = rng(4343)
    c = Canvas("chinking")
    c.shade = 0.5 + (fbm(8, 3, 43431) - 0.5) * 0.25 + (white(43432) - 0.5) * 0.18
    tone = r.normal(0, 0.05, 4)
    logs = np.zeros((S, S), bool)
    for k in range(4):
        top = 16 * k + np.rint((fbm(4, 3, 43433 + k)[0] - 0.5) * 2.6)
        bot = 16 * k + 12 + np.rint((fbm(4, 3, 43437 + k)[0] - 0.5) * 2.6)
        dy = (YY - top) % S
        h = bot - top
        m = dy <= h
        t = (dy - h / 2) / (h / 2 + 0.5)
        g = wood_grain(43441 + k, YY, 20, 5.0)
        sh = cyl(t) * 0.78 + 0.12 + tone[k] + (g - 0.5) * 0.1 + (fbm(8, 3, 43445 + k, aspect=(0.25, 4)) - 0.5) * 0.16
        c.shade[m] = sh[m]
        logs |= m
        c.shade -= np.where(dy == h + 1, 0.3, np.where(dy == h + 2, 0.18, 0.0)) * ~m
    c.paint(logs, "log")
    for _ in range(6):                                        # drying checks along the logs
        m = crack(r, r.integers(0, S), r.integers(0, S), r.integers(8, 22), r.choice((0.0, math.pi)),
                  wiggle=0.07, branch=0.0) & erode(logs)
        c.shade[m] -= 0.28
        c.shade[shift(m, 1, 0) & ~m & logs] += 0.06
    for _ in range(4):
        kx, ky = r.integers(0, S), 16 * int(r.integers(0, 4)) + int(r.integers(4, 9))
        knot(c, kx, ky, logs, rx=1.6, ry=1.1, depth=0.3)
    c.shade -= np.clip(fbm(3, 4, 43449) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.3, seed=43450)


def door_wood():
    r = rng(4444)
    c = Canvas("wood_door")
    gap = (XX == 63) | (YY == 63)
    rail = ((YY < 8) | ((YY >= 28) & (YY < 35)) | (YY >= 55)) & ~gap
    stile = ((XX < 9) | (XX >= 55) | ((XX >= 30) & (XX < 34))) & ~rail & ~gap
    gv = wood_grain(44441, XX, 22, 8.0)
    gh = wood_grain(44442, YY, 22, 8.0)
    c.shade = 0.52 + (fbm(8, 3, 44443, aspect=(4, 0.25)) - 0.5) * 0.12 + (gv - 0.5) * 0.14
    c.shade[rail] = (0.52 + (fbm(8, 3, 44444, aspect=(0.25, 4)) - 0.5) * 0.12 + (gh - 0.5) * 0.14)[rail]
    frame = rail | stile
    c.shade += emboss(frame, hi=0.14, lo=0.16, cast=0.22)
    # four raised and fielded panels
    for x0, x1 in ((9, 30), (34, 55)):
        for y0, y1 in ((8, 28), (35, 55)):
            pan = rect(x0, y0, x1 - x0, y1 - y0)
            field = rect(x0 + 3, y0 + 3, x1 - x0 - 6, y1 - y0 - 6)
            bev = pan & ~field
            lx, ly = XX - x0, YY - y0
            w, h = x1 - x0 - 1, y1 - y0 - 1
            top_left = np.minimum(lx, ly) < np.minimum(w - lx, h - ly)
            c.shade[bev & top_left] += 0.12
            c.shade[bev & ~top_left] -= 0.14
            c.shade += emboss(field, hi=0.16, lo=0.18) * field
            c.shade[pan & ((lx == 0) | (ly == 0))] -= 0.12
    # brass knob, escutcheon and keyhole on the right stile
    plate = rect(56, 25, 5, 13)
    c.paint(plate, "brass")
    c.shade[plate] = 0.55
    c.shade += emboss(plate, hi=0.25, lo=0.25, cast=0.25) * dilate(plate)
    kd = np.hypot(XX + 0.5 - 58.5, YY + 0.5 - 29.5)
    knob = kd < 2.4
    c.paint(knob, "brass")
    c.shade[knob] = (0.6 - (XX + YY - 87) / 8.0)[knob]
    c.shade[29, 57] = 1.0
    c.shade[(kd >= 2.4) & (kd < 3.4) & (YY > 29)] -= 0.2
    c.shade[34:36, 58] = 0.05
    c.shade[(XX >= 52) & (XX < 63) & (YY >= 20) & (YY < 42) & ~plate & ~knob] -= \
        (np.clip(1 - np.hypot(XX - 58, (YY - 31) / 1.6) / 8, 0, 1) * 0.18)[(XX >= 52) & (XX < 63) & (YY >= 20) & (YY < 42) & ~plate & ~knob]
    # kick scuffs low down, a little grime
    for _ in range(10):
        x, y = int(r.integers(2, 60)), int(r.integers(56, 62))
        c.shade[y, np.arange(x, x + int(r.integers(2, 6))) % S] -= 0.18
    c.shade -= np.clip(fbm(3, 4, 44445) - 0.6, 0, 1) * 0.35
    c.paint(gap, "wood_gap")
    c.shade[gap] = 0.2
    return c.render(dither=0.5, grain=0.25, seed=44446)


# ---------------------------------------------------------------------------
# Decorative walls
# ---------------------------------------------------------------------------

def plain_concrete(c, r, seed):
    """Weathered cast concrete matching the starter Concrete Wall tones (shared)."""
    c.shade = 0.52 + (fbm(4, 5, seed) - 0.5) * 0.3 + (fbm(16, 2, seed + 1) - 0.5) * 0.1
    specks(c, seed + 2, 0.012, 0.22)
    st = np.zeros((S, S))
    for _ in range(6):
        streak(st, r, r.integers(0, S), r.integers(0, S), r.integers(10, 26), width=int(r.integers(1, 4)),
               strength=r.uniform(0.4, 0.8), wander=0.12)
    st *= 0.5 + 0.5 * fbm(8, 2, seed + 3, aspect=(2, 0.25))
    c.shade -= st * 0.2 + np.clip(fbm(2, 4, seed + 4) - 0.6, 0, 1) * 0.5


def bars(r, y, x0, x1, h=1, gap=1, wmin=2, wmax=6):
    """Row of word-like blocks (no letters) between x0 and x1."""
    m = np.zeros((S, S), bool)
    x = x0
    while x < x1:
        w = int(r.integers(wmin, wmax + 1))
        m |= rect(x, y, max(0, min(w, x1 - x)), h)
        x += w + gap + 1
    return m


def wall_poster():
    r = rng(4545)
    c = Canvas("mortar_light")
    red_brick(c, r, 45451, yoff=2)
    c.shade -= np.clip(fbm(3, 4, 45452) - 0.6, 0, 1) * 0.4
    px0, py0, pw, ph = 17, 7, 30, 44
    poster = rect(px0, py0, pw, ph)
    tear = Pen().poly([(38, 52), (47, 52), (47, 41), (44, 44), (45, 46), (41, 47), (42, 49)]).mask()
    curl = Pen().poly([(16, 6), (23, 6), (16, 13)]).mask()
    poster &= ~tear & ~curl
    c.shade += emboss(poster, hi=0.0, lo=0.0, cast=0.3, cast_len=2) * ~poster
    c.paint(poster, "paper")
    c.shade[poster] = (0.66 + (fbm(4, 3, 45453) - 0.5) * 0.16 + (white(45454) - 0.5) * 0.04)[poster]
    # artwork: a red sun behind dark peaks, then a headline and small print as plain bars
    sun = disc(31.5, 21, 8.5) & poster
    peaks = Pen().poly([(19, 34), (25, 23), (28, 27), (35, 17), (40, 24), (42, 22), (45, 34)]).mask()
    ground = rect(19, 33, 26, 3)
    head = bars(r, 38, 20, 44, h=3, gap=1, wmin=5, wmax=9)
    small = bars(r, 43, 20, 44) | bars(r, 45, 20, 40) | bars(r, 47, 20, 42)
    c.paint(sun, "ink_red")
    c.shade[sun] = (0.62 + (fbm(6, 2, 45455) - 0.5) * 0.12)[sun]
    dark = (peaks | ground | small) & poster
    c.paint(dark, "ink_dark")
    c.shade[dark] = 0.5
    c.paint(head & poster, "ink_red")
    c.shade[head & poster] = 0.6
    # fold creases, staples, water stain, peeled corner flap
    c.shade[poster & (XX == 31)] += 0.1
    c.shade[poster & (XX == 32)] -= 0.08
    c.shade[poster & (YY == 29)] -= 0.08
    c.shade[poster & (YY == 30)] += 0.06
    for sx, sy in ((19, 9), (44, 9), (19, 48)):
        c.paint(rect(sx, sy, 2, 1), "chrome")
        c.shade[sy, sx:sx + 2] = 0.75
    flap = Pen().poly([(17, 7), (23, 7), (23, 13)]).mask() & ~poster
    c.paint(flap, "paper")
    c.shade[flap] = 0.42
    c.shade[shift(flap, 1, 0) & ~flap & poster] -= 0.12
    stain = poster & (fbm(4, 3, 45456) > 0.68)
    c.shade[stain] -= 0.08
    c.shade[tide_ring(stain)] -= 0.12
    c.shade[poster & (fbm(6, 3, 45457) + (white(45458) - 0.5) * 0.3 > 0.8)] += 0.08
    return c.render(dither=0.5, grain=0.25, seed=45459)


def wall_warning():
    r = rng(4646)
    c = Canvas("concrete")
    plain_concrete(c, r, 46461)
    plate = chamfer_rect(13, 9, 38, 40, 2)
    c.shade += emboss(plate, hi=0.0, lo=0.0, cast=0.32, cast_len=2) * ~plate
    c.paint(plate, "enamel")
    c.shade[plate] = (0.7 + (fbm(4, 3, 46462) - 0.5) * 0.12)[plate]
    c.shade += emboss(plate, hi=0.15, lo=0.2) * plate
    c.shade[plate & ~erode(plate)] -= 0.04
    tri = Pen().poly([(32, 13), (16.5, 40.5), (47.5, 40.5)]).mask()
    inner = Pen().poly([(32, 18.5), (20.6, 38.3), (43.4, 38.3)]).mask()
    c.paint(tri, "hz_black")
    c.shade[tri] = 0.3
    c.paint(inner, "hz_yellow")
    c.shade[inner] = (0.66 + (fbm(6, 2, 46463) - 0.5) * 0.1)[inner]
    mark = rect(31, 23, 2, 9) | rect(31, 34, 2, 2)
    c.paint(mark, "hz_black")
    c.shade[mark] = 0.25
    strip = rect(20, 43, 24, 2)
    c.paint(strip, "hz_black")
    c.shade[strip] = 0.3
    st = np.zeros((S, S))
    for sx, sy in ((15, 11), (47, 11), (15, 45), (47, 45)):
        stamp(c.shade, sx, sy, SCREW_HEAD, SCREW_SHADOW)
        c.paint(rect(sx, sy, 2, 2), "chrome")
        streak(st, r, sx, sy + 2, r.integers(6, 16) if sy > 20 else r.integers(3, 6), strength=0.9, wander=0.05)
    chips = plate & ~erode(erode(plate)) & (white(46464) < 0.07)
    chips |= plate & (white(46465) < 0.005)
    chips = dilate(chips) & plate & (white(46466) < 0.6)
    c.paint(chips, "rust")
    c.shade[chips] = 0.35
    rs = (st + (BAYER - 0.5) * 0.3 > 0.45)
    c.paint(rs & ~plate, "rust_stain")
    c.shade -= st * 0.15
    return c.render(dither=0.5, grain=0.3, seed=46467)


def wall_window():
    r = rng(4747)
    c = Canvas("mortar_dark")
    grey_brick(c, r, 47471)
    c.shade -= np.clip(fbm(3, 4, 47472) - 0.55, 0, 1) * 0.4
    opening = rect(10, 7, 44, 42)
    # night view: sky glow, a skyline with a few lit windows
    panes = rect(13, 10, 17, 16) | rect(34, 10, 17, 16) | rect(13, 29, 17, 17) | rect(34, 29, 17, 17)
    view = np.full((S, S), 0.2) + np.clip((YY - 10) / 36.0, 0, 1) * 0.5 + (fbm(3, 3, 47473) - 0.5) * 0.08
    bld = np.zeros((S, S), bool)
    lit = np.zeros((S, S), bool)
    x = 11
    while x < 53:
        w = int(r.integers(3, 8))
        top = 46 - int(r.integers(5, 24))
        b = rect(x, top, w, 46 - top)
        bld |= b
        win = b & ((XX - x) % 3 == 1) & ((YY - top) % 3 == 1) & (XX < x + w - 1)
        lit |= win & (white(47474 + x) < 0.28)
        x += w
    view[bld] = (0.45 + (white(47480) - 0.5) * 0.1)[bld]
    c.paint(opening, "night")
    c.paint(opening & bld, "night_bld")
    c.paint(opening & lit, "win_lit")
    view[lit] = (0.6 + white(47481) * 0.35)[lit]
    c.shade[opening] = view[opening]
    refl = panes & (((XX - YY + 64) % 37 < 2) | ((XX - YY + 64) % 37 == 4))
    c.shade[refl] += 0.18
    # painted steel frame: border, mullion and transom
    frame = opening & ~panes
    c.paint(frame, "frame_paint")
    c.shade[frame] = (0.55 + (fbm(8, 2, 47475) - 0.5) * 0.1)[frame]
    c.shade += emboss(frame, hi=0.2, lo=0.22) * frame
    inset(c, panes, 0.25, 0.0)
    c.shade += emboss(~opening, hi=0.0, lo=0.0, cast=0.3) * opening
    # concrete lintel and sill
    lintel = rect(8, 2, 48, 5)
    sill = rect(7, 49, 50, 4)
    for m2 in (lintel, sill):
        c.paint(m2, "conc_patch")
        c.shade[m2] = (0.55 + (fbm(8, 3, 47476) - 0.5) * 0.14 + (white(47477) - 0.5) * 0.06)[m2]
        c.shade += emboss(m2, hi=0.22, lo=0.24, cast=0.3, cast_len=2) * ~(opening & ~m2)
    c.shade[49, 7:57] = 0.85
    c.shade[53:55, 7:57] -= 0.2
    st = np.zeros((S, S))
    for x0 in (12, 23, 39, 50):
        streak(st, r, x0, 53, r.integers(6, 11), width=2, strength=0.8)
    c.shade -= st * 0.2
    return c.render(dither=0.5, grain=0.25, seed=47478)


def wall_light():
    r = rng(4848)
    c = Canvas("concrete")
    plain_concrete(c, r, 48481)
    d = np.hypot(wrapd(XX + 0.5, 32), wrapd(YY + 0.5, 31) * 1.1)
    glow = np.exp(-d / 12.0)
    c.paint(glow + (BAYER - 0.5) * 0.35 > 0.26, "conc_warm")
    c.shade += glow * 0.5
    # conduit feeding the lamp
    cond = (XX >= 30) & (XX < 34)
    c.paint(cond, "galv")
    c.shade[cond] = (cyl((XX - 31.5) / 2.2) * 0.8 + 0.08 + glow * 0.15)[cond]
    c.shade[(XX == 34) | (XX == 35)] -= 0.18
    for y in (6, 56):
        cl = rect(29, y, 6, 2)
        c.paint(cl, "chrome")
        c.shade[cl] = np.where(YY == y, 0.8, 0.45)[cl]
    # bulkhead fitting: base plate, glass dome, cage
    base = chamfer_rect(21, 18, 22, 26, 4)
    c.shade += emboss(base, hi=0.0, lo=0.0, cast=0.35, cast_len=2) * ~base
    c.paint(base, "sec_steel")
    c.shade[base] = 0.55
    c.shade += emboss(base, hi=0.25, lo=0.25) * base
    gd = np.hypot((XX + 0.5 - 32) / 7.5, (YY + 0.5 - 31) / 9.5)
    glass = gd < 1
    c.paint(glass, "lamp")
    c.shade[glass] = (0.72 + 0.28 * np.exp(-(gd / 0.45) ** 2))[glass]
    cage = (dilate(glass) & ~glass) | (glass & ((YY == 25) | (YY == 31) | (YY == 37) | (XX == 31) | (XX == 32)))
    c.paint(cage, "chrome")
    c.shade[cage] = np.where(glass[...], 0.5, 0.62)[cage]
    c.shade[cage & glass & (XX + YY < 62)] += 0.15
    bugs = glass & (white(48482) < 0.015) & (YY > 33)
    c.paint(bugs, "chrome")
    c.shade[bugs] = 0.1
    for sx, sy in ((24, 21), (38, 21), (24, 39), (38, 39)):
        stamp(c.shade, sx, sy, SCREW_HEAD, SCREW_SHADOW)
    return c.render(dither=0.5, grain=0.3, seed=48483)


def pipe_h(c, name, yc, rad, x0=0, x1=S, k=0.85):
    """Horizontal pipe band centred on yc (may be an array per column)."""
    t = (YY + 0.5 - yc) / rad
    m = (np.abs(t) < 1) & (XX >= x0) & (XX < x1)
    c.paint(m, name)
    c.shade[m] = (cyl(t) * k + 0.06)[m]
    return m, t


def wall_pipes():
    r = rng(4949)
    c = Canvas("bunker")
    c.shade = 0.5 + (fbm(4, 5, 49491) - 0.5) * 0.28 + (fbm(16, 2, 49492) - 0.5) * 0.1
    specks(c, 49493, 0.012, 0.22)
    # medium galvanised pipe with a coupling
    b, tb = pipe_h(c, "galv", 26, 4.0)
    c.shade[(YY >= 30) & (YY < 33)] -= np.array([0.3, 0.2, 0.1])[(YY - 30)[(YY >= 30) & (YY < 33)]]
    cp = (np.abs((YY + 0.5 - 26) / 5.0) < 1) & (XX >= 52) & (XX < 56)
    c.paint(cp, "galv")
    c.shade[cp] = (cyl((YY + 0.5 - 26) / 5.0) * 0.9 + np.where(XX == 52, 0.1, np.where(XX == 55, -0.12, 0)))[cp]
    # sagging cable run, clipped every 32 px
    sag = 2.6 * np.sin(np.pi * (XX % 32) / 32) ** 2
    for name, y0, rad in (("cable", 36, 1.7), ("cable_red", 40, 1.3), ("cable_yel", 43, 1.3)):
        m, t = pipe_h(c, name, y0 + sag, rad, k=0.8)
        below = (t >= 1) & (t < 1 + 1.5 / rad) & ~m
        c.shade[below] -= 0.2
    clip = (XX % 32 < 3) & (YY >= 33) & (YY < 46)
    c.paint(clip, "galv")
    c.shade[clip] = (cyl((XX % 32 - 1) / 1.5) * 0.8 + 0.1)[clip]
    c.shade[clip & ((YY == 33) | (YY == 45))] = 0.85
    # vertical yellow gas line passing in front of the lower runs
    vt = (XX + 0.5 - 50.5) / 2.6
    vm = np.abs(vt) < 1
    c.paint(vm, "pipe_yellow")
    c.shade[vm] = (cyl(vt) * 0.85 + 0.06)[vm]
    c.shade[(vt >= 1) & (vt < 1.9) & (YY > 20)] -= 0.22
    brk = (YY >= 56) & (YY < 59) & (XX >= 46) & (XX < 56)
    c.paint(brk, "chrome")
    c.shade[brk] = np.array([0.8, 0.55, 0.3])[(YY - 56)[brk]]
    # big red pipe on top: flange, straps, flow label with an arrow
    a, ta = pipe_h(c, "pipe_red", 12, 6.0)
    c.shade[(YY >= 18) & (YY < 21)] -= np.array([0.32, 0.22, 0.1])[(YY - 18)[(YY >= 18) & (YY < 21)]]
    fl = (np.abs((YY + 0.5 - 12) / 8.0) < 1) & (XX >= 38) & (XX < 42)
    c.paint(fl, "pipe_red")
    c.shade[fl] = (cyl((YY + 0.5 - 12) / 8.0) * 0.9 + np.where(XX == 38, 0.12, np.where(XX == 41, -0.15, 0)))[fl]
    for by in (5, 18):
        c.shade[by, 39] = 0.95
    for sx in (6, 58):
        strap = (np.abs((YY + 0.5 - 12) / 7.0) < 1) & (XX >= sx) & (XX < sx + 2)
        c.paint(strap, "chrome")
        c.shade[strap] = (cyl((YY + 0.5 - 12) / 7.0) * 0.85)[strap]
    band = a & (XX >= 15) & (XX < 25)
    c.paint(band, "enamel")
    c.shade[band] = (cyl(ta) * 0.75 + 0.2)[band]
    arrow = Pen().poly([(16, 10.5), (20, 10.5), (20, 8.5), (24, 12), (20, 15.5), (20, 13.5), (16, 13.5)]).mask() & band
    c.paint(arrow, "ink_dark")
    c.shade[arrow] = (cyl(ta) * 0.5 + 0.1)[arrow]
    st = np.zeros((S, S))
    for x0 in (38, 40, 53):
        streak(st, r, x0, 20 if x0 < 50 else 31, r.integers(14, 30), width=2, strength=0.9, wander=0.08)
    st *= 0.5 + 0.5 * fbm(8, 2, 49494, aspect=(2, 0.25))
    wall = ~(a | b | vm | fl | cp | clip)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.5) & wall & (YY > 46), "rust_stain")
    c.shade -= st * 0.18 * wall + np.clip(fbm(3, 4, 49495) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.3, seed=49496)


def wall_graffiti():
    r = rng(5050)
    c = Canvas("concrete")
    plain_concrete(c, r, 50501)
    c.shade[31, :] -= 0.14                                     # pour line
    c.shade[32, :] += 0.05
    base = c.shade.copy()

    def spray(m, name, shade=0.62):
        c.paint(m, name)
        c.shade[m] = (shade + (base - 0.55) * 0.6)[m]

    def outline(m, name="spray_black", shade=0.5):
        o = dilate(m) & ~m
        spray(o, name, shade)
        return o

    # older faded tag peeking out under the newer pieces
    old = Pen().line([(36, 36), (42, 30), (46, 38), (52, 31), (58, 40)], width=2).mask()
    spray(old, "spray_cyan", 0.32)
    # yellow arrow with drips
    arrow = Pen().poly([(3, 46), (21, 46), (21, 40), (33, 50), (21, 60), (21, 54), (3, 54)]).mask()
    spray(arrow, "spray_yellow", 0.66)
    outline(arrow)
    # cyan spiral
    pts = []
    for i in range(90):
        t = i / 89
        a, rad = t * 5 * math.pi, 1.0 + 8.5 * t
        pts.append((50 + math.cos(a) * rad, 48 + math.sin(a) * rad * 0.9))
    scr = Pen().line(pts, width=2).mask()
    spray(scr, "spray_cyan", 0.7)
    # bubble blob with a white pop outline, shine marks and drips
    blob = Pen().ellipse(6, 9, 24, 27).ellipse(17, 4, 37, 22).ellipse(15, 17, 35, 35).mask()
    pop = dilate(dilate(blob)) & ~dilate(blob)
    spray(pop, "spray_white", 0.7)
    spray(blob, "spray_magenta", 0.62)
    c.shade[blob] += (fbm(4, 2, 50502)[blob] - 0.5) * 0.2
    outline(blob)
    eb = erode(erode(blob))
    shine = eb & ~shift(eb, 2, 2) & (white(50503) < 0.85)
    spray(shine, "spray_white", 0.85)
    drips = np.zeros((S, S), bool)
    for dx in (9, 17, 26):
        ys = np.nonzero(blob[:, dx])[0]
        y0 = int(ys.max()) + 2
        L = int(r.integers(4, 10))
        drips |= rect(dx, y0, 1, L) | rect(dx, y0 + L, 2, 2)
    for dx in (8, 15):
        L = int(r.integers(3, 7))
        drips |= rect(dx, 55, 1, L)
    spray(drips & ~blob, "spray_magenta", 0.55)
    # green star
    star_pts = []
    for k in range(10):
        a = -math.pi / 2 + k * math.pi / 5
        rad = 7.5 if k % 2 == 0 else 3.2
        star_pts.append((50 + math.cos(a) * rad, 18 + math.sin(a) * rad))
    star = Pen().poly(star_pts).mask()
    spray(star, "spray_green", 0.66)
    outline(star)
    over = (dilate(dilate(dilate(blob | star))) & ~dilate(blob | star)) & (white(50504) < 0.06)
    spray(over & ~pop, "spray_magenta", 0.5)
    # weathering: paint flaked off where the wall is rough
    painted = c.mat != c.ids["concrete"]
    worn = painted & (fbm(6, 3, 50505) + (white(50506) - 0.5) * 0.3 > 0.8)
    c.mat[worn] = c.ids["concrete"]
    c.shade[worn] = base[worn]
    c.shade[painted & ((YY == 31) | (YY == 32))] += (base - 0.5)[painted & ((YY == 31) | (YY == 32))] * 0.6
    c.shade -= np.clip(fbm(3, 4, 50507) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.5, grain=0.25, seed=50508)


# ---------------------------------------------------------------------------
# Floors (extended)
# ---------------------------------------------------------------------------

def floor_tile_dirty():
    r = rng(5151)
    c = Canvas("tile_white")
    tx, ty = XX % 8, YY % 8
    i, j = XX // 8, YY // 8
    face = (tx < 7) & (ty < 7)
    tid = j * 8 + i
    accent = (i % 2 == 0) & (j % 2 == 0) & (((i + j) // 2) % 2 == 0)
    tone = r.normal(0, 0.04, 64)
    c.paint(face & accent, "tile_blue")
    c.paint(~face, "grout_dirty")
    c.shade = np.where(face, 0.62 + tone[tid], 0.42) + (fbm(6, 3, 51511) - 0.5) * 0.1
    c.shade += emboss(face, hi=0.12, lo=0.12, cast=0.12)
    c.shade[face & (tx == 1) & (ty == 1)] += 0.14
    # two lost tiles show the grey adhesive bed with trowel combing
    lost = np.zeros((S, S), bool)
    for t in (19, 46):
        lost |= (tid == t)
    lost &= face | dilate(lost & face)
    c.paint(lost, "floor_conc")
    c.shade[lost] = np.where((XX + YY) % 3 == 0, 0.32, 0.42)[lost]
    c.shade += emboss(~lost, hi=0.0, lo=0.0, cast=0.3, cast_len=2) * lost
    for t in (5, 30, 53):                                      # cracked tiles
        ys, xs = np.nonzero(tid == t)
        m = crack(r, xs.mean(), ys.mean(), 6, r.uniform(0, 6.28), wiggle=0.5, branch=0.4) & (tid == t) & face
        draw_crack(c, m, 0.3, 0.05)
    # grime: heavy in patches, darkest in the grout, plus a rusty drip stain
    g = fbm(3, 5, 51512)
    c.shade -= np.clip(g - 0.45, 0, 1) * 0.55
    c.shade[~face] -= (np.clip(g - 0.35, 0, 1) * 0.3)[~face]
    st = blob_mask(51513, 0.07, cells=4, jag=0.15) & face & ~lost
    c.paint(st, "grime")
    c.shade[tide_ring(st)] -= 0.12
    rd = np.hypot(wrapd(XX, 44), wrapd(YY, 20)) - (fbm(8, 2, 51514) - 0.5) * 3
    rust = (rd < 5.5) & ~lost
    c.paint(rust & (rd / 5.5 + (BAYER - 0.5) * 0.5 < 0.6), "rust_stain")
    c.shade[rust] -= 0.06
    c.shade[tide_ring(rust)] -= 0.12
    return c.render(dither=0.5, grain=0.3, seed=51515)


def floor_grate():
    c = Canvas("void")
    c.shade = 0.3 + (fbm(3, 4, 52521) - 0.5) * 0.3
    # a pipe running diagonally below, dimly lit
    pd = wrapd(XX * 0.5 + YY + 0.5, 40)
    under = np.abs(pd) < 5
    c.paint(under, "steel")
    c.shade[under] = (cyl(pd / 5) * 0.45)[under]
    bars = XX % 4 == 0
    rods = YY % 8 == 0
    top = bars | rods
    c.shade += emboss(top, hi=0.0, lo=0.0, cast=0.32, cast_len=2) * ~top
    c.paint(top, "plate")
    c.shade[bars] = 0.72
    c.shade[rods & ~bars] = np.where(XX % 2 == 0, 0.6, 0.5)[rods & ~bars]
    c.shade[bars & rods] = 0.82
    c.shade[top & shift(top, 0, 1) & ~shift(top, 0, -1) & rods] -= 0.1
    c.shade[top] += (fbm(8, 3, 52522) - 0.5)[top] * 0.16
    rust = top & (fbm(5, 4, 52523) + (white(52524) - 0.5) * 0.3 > 0.8)
    c.paint(rust, "rust")
    c.shade[top] -= (np.clip(fbm(3, 4, 52525) - 0.55, 0, 1) * 0.45)[top]
    return c.render(dither=0.5, grain=0.2, seed=52526)


def floor_wood():
    r = rng(5353)
    c = Canvas("oak")
    row = YY // 8
    ly = YY % 8
    gap = ly == 7
    p1 = r.integers(0, S, 8)
    p2 = (p1 + r.integers(22, 42, 8)) % S
    seg = (((XX - p1[row]) % S) < ((p2[row] - p1[row]) % S)).astype(int)
    sid = row * 2 + seg
    tone = r.normal(0, 0.07, 16)
    ph = r.uniform(0, 2 * np.pi, 16)
    g = wood_grain(53531, YY, 26, 8.0, ph[sid])
    c.shade = 0.55 + tone[sid] + (g - 0.5) * 0.14 + (fbm(8, 3, 53532, aspect=(0.25, 4)) - 0.5) * 0.14
    c.shade[ly == 0] += 0.08
    c.shade[ly == 6] -= 0.08
    for rw in range(8):
        for p in (p1[rw], p2[rw]):
            sel = (row == rw) & ~gap
            c.shade[sel & (XX == p)] = 0.12
            c.shade[sel & (XX == (p + 1) % S)] += 0.08
            for nx in (p - 2, p + 3):
                for ny in (rw * 8 + 1, rw * 8 + 5):
                    c.shade[ny % S, nx % S] = 0.2
    c.paint(gap, "wood_gap")
    c.shade[gap] = 0.4
    c.shade += (np.clip(fbm(2, 3, 53533) - 0.5, 0, 1) * 0.16) * ~gap          # worn traffic path
    for _ in range(12):
        x0, y0 = r.integers(0, S, 2)
        a, L = r.uniform(0, math.pi), r.integers(3, 9)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        c.shade[ys, xs] += 0.07
    st = blob_mask(53534, 0.05, cells=4, jag=0.12)
    c.shade[st] -= 0.12
    c.shade[tide_ring(st)] -= 0.1
    c.shade -= np.clip(fbm(3, 4, 53535) - 0.6, 0, 1) * 0.35
    return c.render(dither=0.5, grain=0.25, seed=53536)


def floor_stone():
    r = rng(5454)
    c = Canvas("mortar_sand")
    cid, d1, d2 = voronoi(4, 4, 54541, jitter=0.8, warp=3.0)
    edge = d2 - d1
    stone = edge > 1.7
    n = int(cid.max()) + 1
    warm = r.random(n) < 0.4
    tone = r.normal(0, 0.06, n)
    c.paint(stone, "flag")
    c.paint(stone & warm[cid], "flag_warm")
    c.shade = np.where(stone, 0.56 + tone[cid] + np.clip(edge - 1.7, 0, 3) / 3 * 0.05, 0.42)
    c.shade += (fbm(6, 4, 54542) - 0.5) * 0.22 + (white(54543) - 0.5) * 0.08
    c.shade += emboss(stone, hi=0.14, lo=0.16, cast=0.22)
    specks(c, 54544, 0.03, 0.16, stone)
    for _ in range(3):
        draw_crack(c, crack(r, r.integers(0, S), r.integers(0, S), r.integers(6, 14), r.uniform(0, 6.28))
                   & erode(stone), 0.28, 0.06)
    moss = ~stone & (fbm(5, 3, 54545) > 0.58)
    moss |= dilate(moss) & stone & (white(54546) < 0.25) & (fbm(5, 3, 54545) > 0.62)
    c.paint(moss, "moss")
    c.shade[moss] = (0.45 + (white(54547) - 0.5) * 0.4)[moss]
    c.shade -= np.clip(fbm(3, 4, 54548) - 0.55, 0, 1) * 0.45
    return c.render(dither=0.55, grain=0.3, seed=54549)


def floor_marble():
    c = Canvas("marble_w")
    u, v = XX + YY, XX - YY + S
    dark = ((u // 16) + (v // 16)) % 2 == 1
    grout = (u % 16 == 0) | (v % 16 == 0)
    vein, halo = marble(55551, 1, 1, 4.0, 0.35)
    fine, fhalo = marble(55553, 2, 1, 6.0, 0.5)
    c.shade = 0.68 + (fbm(4, 4, 55555) - 0.5) * 0.14 - (halo * 0.16 + fhalo * 0.08)
    c.paint(dark, "marble_dk")
    c.shade[dark] = (0.45 + (fbm(4, 4, 55556) - 0.5) * 0.2 + halo * 0.15)[dark]
    v_l = (vein | fine) & ~dark
    v_d = (vein | fine) & dark
    c.paint(v_l, "marble_vein")
    c.shade[v_l] = 0.6
    c.paint(v_d & vein, "marble_dkv")
    c.shade[v_d] = 0.2
    c.paint(grout, "marble_seam")
    c.shade[grout] = 0.35
    c.shade += emboss(~grout, hi=0.06, lo=0.06) * ~grout
    c.shade += np.clip(1 - np.abs(wrapd(XX * 0.5 + YY, 24)) / 9, 0, 1) * 0.08     # polish sheen
    c.shade -= np.clip(fbm(3, 4, 55557) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.45, grain=0.15, seed=55558)


def pebbles(c, r, n, rmin, rmax, name="pebble"):
    """Scatter small domed stones lit from the top-left, with contact shadows."""
    allp = np.zeros((S, S), bool)
    for _ in range(n):
        px, py, pr = r.uniform(0, S), r.uniform(0, S), r.uniform(rmin, rmax)
        ox, oy = wrapd(XX + 0.5, px), wrapd(YY + 0.5, py)
        m = np.hypot(ox, oy * 1.2) < pr
        if not m.any():
            continue
        c.paint(m, name)
        c.shade[m] = (0.5 + r.normal(0, 0.08) - (ox + oy) / (pr * 4))[m]
        c.shade[shift(m, 1, 1) & ~m & ~allp] -= 0.2
        allp |= m
    return allp


def floor_dirt():
    r = rng(5656)
    c = Canvas("earth")
    h = fbm(4, 5, 56561)
    c.shade = 0.5 + (h - 0.5) * 0.35 + relief(h, 3.0) + (white(56562) - 0.5) * 0.16
    c.shade -= np.clip(fbm(2, 4, 56563) - 0.58, 0, 1) * 0.6
    clods = (fbm(12, 2, 56564) > 0.72)
    c.shade += emboss(clods, hi=0.12, lo=0.1, cast=0.12)
    peb = pebbles(c, r, 16, 1.2, 2.6)
    c.shade[peb] -= 0.12
    for _ in range(4):                                         # twigs
        x0, y0 = r.integers(0, S, 2)
        a, L = r.uniform(0, math.pi), r.integers(4, 9)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        c.mat[ys, xs] = mat(c, "wood_gap")
        c.shade[ys, xs] = 0.9
        c.shade[(ys + 1) % S, (xs + 1) % S] -= 0.12
    return c.render(dither=0.55, grain=0.35, seed=56565)


def floor_sand():
    r = rng(5757)
    c = Canvas("sand")
    ph = 2 * np.pi * (XX + 6 * YY) / S + 3.0 * fbm(2, 4, 57571)
    h = np.sin(ph) + 0.35 * np.sin(2 * ph + 0.6)
    c.shade = 0.58 + (fbm(3, 4, 57572) - 0.5) * 0.18 + relief(h, 0.45) + (white(57573) - 0.5) * 0.1
    grains = white(57574)
    c.shade[grains < 0.05] -= 0.12
    c.shade[grains > 0.96] += 0.1
    peb = pebbles(c, r, 7, 0.7, 1.4)
    shells = (white(57575) < 0.004) & ~peb
    c.shade[shells] = 0.95
    return c.render(dither=0.55, grain=0.3, seed=57576)


def floor_grass():
    r = rng(5858)
    c = Canvas("grass")
    clump = fbm(4, 4, 58581)
    c.shade = 0.22 + (clump - 0.5) * 0.2 + (white(58582) - 0.5) * 0.1
    blades = []
    for _ in range(520):
        blades.append((r.uniform(0, S), r.uniform(0, S), int(r.integers(2, 6)), r.uniform(-0.5, 0.5),
                       r.random() < 0.08))
    blades.sort(key=lambda b: b[1])
    dry = np.zeros((S, S), bool)
    for bx, by, L, lean, is_dry in blades:
        lift = clump[int(by) % S, int(bx) % S]
        for k in range(L):
            x, y = int(round(bx + lean * k)) % S, int(round(by - k)) % S
            c.shade[y, x] = 0.42 + 0.45 * (k + 1) / L * (0.6 + 0.6 * lift)
            dry[y, x] = is_dry
            c.mat[y, x] = 0
    c.paint(dry, "grass_dry")
    for _ in range(5):                                          # tiny pale flowers
        x, y = int(r.integers(0, S)), int(r.integers(0, S))
        c.mat[y, x] = mat(c, "btn_yellow")
        c.shade[y, x] = 0.9
    c.shade -= np.clip(fbm(3, 4, 58583) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.4, grain=0.2, seed=58584)


def floor_snow():
    r = rng(5959)
    c = Canvas("snow")
    h = fbm(3, 5, 59591)
    c.shade = 0.7 + (h - 0.5) * 0.2 + relief(h, 3.5) + (fbm(12, 2, 59592) - 0.5) * 0.06
    c.shade += np.sin(2 * np.pi * (2 * XX + 5 * YY) / S + 4 * fbm(2, 3, 59593)) * 0.025
    for _ in range(5):                                         # soft dents
        bx, by = r.uniform(0, S), r.uniform(0, S)
        bump = np.exp(-(wrapd(XX + 0.5, bx) ** 2 + wrapd(YY + 0.5, by) ** 2) / r.uniform(20, 40))
        c.shade += relief(-bump, 3.0)
    c.shade[white(59594) < 0.018] = 1.0
    return c.render(dither=0.45, grain=0.4, seed=59595)


def floor_ice():
    r = rng(6060)
    c = Canvas("ice")
    c.shade = 0.48 + (fbm(3, 5, 60601) - 0.5) * 0.35 + (fbm(10, 2, 60602) - 0.5) * 0.06
    frost = fbm(5, 4, 60603) + (white(60604) - 0.5) * 0.25
    c.shade += np.clip(frost - 0.6, 0, 1) * 0.9
    m = np.zeros((S, S), bool)
    for x, y, L, a in ((6, 12, 60, 0.45), (40, 30, 34, 2.3)):
        m |= crack(r, x, y, L, a, wiggle=0.1, branch=0.04)
    c.shade[m] = 0.8
    c.shade[shift(m, 1, 1) & ~m] -= 0.14
    for _ in range(10):                                        # trapped bubbles
        bx, by, br = r.uniform(0, S), r.uniform(0, S), r.uniform(0.8, 1.7)
        d = np.hypot(wrapd(XX + 0.5, bx), wrapd(YY + 0.5, by))
        c.shade[(d < br + 0.7) & (d >= br)] += 0.2
        c.shade[d < br] -= 0.06
    gl = white(60605) < 0.008
    c.shade[gl] = 1.0
    c.shade += np.clip(1 - np.abs(wrapd(XX - YY * 0.6, 10)) / 4, 0, 1) * 0.1
    return c.render(dither=0.5, grain=0.15, seed=60606)


def floor_scifi():
    c = Canvas("scifi_floor")
    ux, uy = XX % 32, YY % 32
    joint = (ux < 2) | (uy < 2)
    tid = (YY // 32) + (XX // 32)
    c.shade = 0.5 + (fbm(3, 4, 61611) - 0.5) * 0.1 + (white(61612) - 0.5) * 0.04
    c.shade += emboss(~joint, hi=0.18, lo=0.2) + emboss(erode(erode(~joint)), hi=0.06, lo=0.08)
    c.shade[joint] = 0.12
    a_tile = (tid % 2 == 0) & ~joint
    studs = a_tile & (ux >= 6) & (ux < 28) & (uy >= 6) & (uy < 28) & ((ux - 6) % 6 < 2) & ((uy - 6) % 6 < 2)
    c.shade[studs] += 0.1
    c.shade += emboss(studs, hi=0.2, lo=0.18, cast=0.18) * a_tile
    b_tile = (tid % 2 == 1) & ~joint
    vent = b_tile & (ux >= 7) & (ux < 27) & (uy >= 9) & (uy < 25)
    c.shade[vent & ((uy - 9) % 3 == 0)] = 0.08
    c.shade[vent & ((uy - 9) % 3 == 1)] += 0.12
    c.shade += emboss(~vent, hi=0.0, lo=0.0, cast=0.2) * vent
    for cx, cy in ((4, 4), (27, 4), (4, 27), (27, 27)):
        for ox, oy in ((0, 0), (32, 0), (0, 32), (32, 32)):
            stamp(c.shade, cx + ox, cy + oy, SCREW_HEAD, SCREW_SHADOW)
    glow = joint & (((uy < 2) & (XX % 8 >= 3) & (XX % 8 < 5)) | ((ux < 2) & (YY % 8 >= 3) & (YY % 8 < 5)))
    c.paint(glow, "glow_cyan")
    c.shade[glow] = 0.92
    c.shade[dilate(glow) & ~glow & joint] += 0.2
    c.shade -= np.clip(fbm(3, 4, 61613) - 0.55, 0, 1) * 0.35
    return c.render(dither=0.45, grain=0.15, seed=61614)


# ---------------------------------------------------------------------------
# Ceilings (extended)
# ---------------------------------------------------------------------------

def ceil_tiles():
    r = rng(6262)
    c = Canvas("ceil_white")
    grid = (XX % 16 == 0) | (YY % 16 == 0)
    tid = (YY // 16) * 4 + XX // 16
    tone = r.normal(0, 0.03, 16)
    c.shade = 0.64 + tone[tid] + (fbm(8, 3, 62621) - 0.5) * 0.06
    c.shade[white(62622) < 0.08] -= 0.1
    for _ in range(90):
        m = crack(r, r.integers(0, S), r.integers(0, S), r.integers(1, 4), r.uniform(0, 6.28), wiggle=0.9, branch=0.0)
        c.shade[m] -= 0.08
    c.shade += emboss(~grid, hi=0.06, lo=0.08, cast=0.0)
    c.paint(grid, "tbar")
    c.shade[grid] = 0.55
    c.shade[(XX % 16 == 0) & (YY % 16 == 0)] = 0.75
    c.shade += emboss(grid, hi=0.0, lo=0.0, cast=0.14) * ~grid
    c.shade -= np.clip(fbm(3, 4, 62623) - 0.65, 0, 1) * 0.25
    return c.render(dither=0.45, grain=0.15, seed=62624)


def ceil_beams():
    r = rng(6363)
    c = Canvas("wood")
    pid, lx = XX // 8, XX % 8
    tone = r.normal(0, 0.06, 8)
    g = wood_grain(63631, XX, 24, 8.0, r.uniform(0, 6.28, 8)[pid])
    c.shade = 0.48 + tone[pid] + (g - 0.5) * 0.12 + (fbm(8, 3, 63632, aspect=(4, 0.25)) - 0.5) * 0.12
    c.shade[lx == 7] = 0.12
    c.paint(lx == 7, "wood_gap")
    c.shade[lx == 0] += 0.06
    beam = (YY % 32) < 12
    by = YY % 32
    gb = wood_grain(63633, YY, 26, 6.0)
    c.paint(beam, "beam")
    prof = np.array([0.3, 0.72, 0.6, 0.58, 0.56, 0.55, 0.54, 0.53, 0.52, 0.5, 0.36, 0.2])
    c.shade[beam] = (prof[np.clip(by, 0, 11)] + (gb - 0.5) * 0.12
                     + (fbm(8, 3, 63634, aspect=(0.25, 4)) - 0.5) * 0.12)[beam]
    for k, v in enumerate((0.32, 0.22, 0.12, 0.05)):
        c.shade[(by == 12 + k) & ~beam] -= v
    c.shade[(by == 31) & ~beam] -= 0.08
    for sx in (14, 46):                                        # iron straps
        strap = beam & (XX >= sx) & (XX < sx + 4)
        c.paint(strap, "sec_steel")
        c.shade[strap] = np.where(XX == sx, 0.6, 0.42)[strap]
        for yb in (0, 32):
            stamp(c.shade, sx + 1, yb + 3, SCREW_HEAD, SCREW_SHADOW)
            stamp(c.shade, sx + 1, yb + 7, SCREW_HEAD, SCREW_SHADOW)
    for _ in range(4):
        m = crack(r, r.integers(0, S), 32 * int(r.integers(0, 2)) + int(r.integers(3, 9)), r.integers(8, 18),
                  r.choice((0.0, math.pi)), wiggle=0.06, branch=0.0) & beam
        c.shade[m] -= 0.25
    c.shade -= np.clip(fbm(3, 4, 63635) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.25, seed=63636)


def pipe_v(c, name, xc, rad, k=0.85):
    """Vertical pipe band centred on column xc."""
    t = (XX + 0.5 - xc) / rad
    m = np.abs(t) < 1
    c.paint(m, name)
    c.shade[m] = (cyl(t) * k + 0.06)[m]
    c.shade[(t >= 1) & (t < 1 + 2.0 / rad)] -= 0.22
    return m, t


def ceil_pipes():
    r = rng(6464)
    c = Canvas("ceil_conc")
    c.shade = 0.5 + (fbm(3, 5, 64641) - 0.5) * 0.3 + (white(64642) - 0.5) * 0.08
    specks(c, 64643, 0.02, 0.2)
    # lagged (insulated) pipe with straps
    lag, tl = pipe_v(c, "lagging", 9.5, 6.0)
    c.shade[lag] += (fbm(8, 2, 64644)[lag] - 0.5) * 0.1
    straps = lag & ((YY % 16) < 2)
    c.paint(straps, "galv")
    c.shade[straps] = (cyl(tl) * 0.8 + 0.1)[straps]
    # cable tray: ladder rungs, side rails, a bundle of cables inside
    tray = (XX >= 20) & (XX < 36)
    c.shade[tray] -= 0.12
    rungs = tray & (YY % 8 < 2)
    c.paint(rungs, "galv")
    c.shade[rungs] = np.where(YY % 8 == 0, 0.7, 0.45)[rungs]
    for name, xc, rad in (("cable", 23.5, 1.6), ("cable_red", 26.5, 1.3), ("cable", 29.5, 1.6),
                          ("cable_yel", 32.5, 1.3)):
        cm, ct = pipe_v(c, name, xc + np.sin(2 * np.pi * YY / S + xc) * 0.6, rad, k=0.8)
    for x0 in (20, 34):
        rail = (XX >= x0) & (XX < x0 + 2)
        c.paint(rail, "galv")
        c.shade[rail] = np.where(XX == x0, 0.8, 0.5)[rail]
    c.shade[XX == 36] -= 0.2
    # steel pipe with couplings and a slim conduit
    pm, tp = pipe_v(c, "galv", 44, 4.0)
    cp = (np.abs((XX + 0.5 - 44) / 5.0) < 1) & (YY % 32 >= 20) & (YY % 32 < 24)
    c.paint(cp, "galv")
    c.shade[cp] = (cyl((XX + 0.5 - 44) / 5.0) * 0.9 + np.where(YY % 32 == 20, 0.1, 0.0))[cp]
    pipe_v(c, "chrome", 54.5, 1.6)
    # hanger straps crossing everything
    hang = (YY % 32 >= 28) & (YY % 32 < 30) & ~((XX >= 16) & (XX < 19)) & ~((XX >= 57) & (XX < 62))
    hang &= (XX >= 2) & (XX < 58)
    c.paint(hang, "sec_steel")
    c.shade[hang] = np.where(YY % 32 == 28, 0.55, 0.3)[hang]
    c.shade[(YY % 32 == 30) & (XX >= 2) & (XX < 58)] -= 0.15
    st = np.zeros((S, S))
    for _ in range(5):
        streak(st, r, r.integers(0, S), r.integers(0, S), r.integers(8, 20), width=int(r.integers(1, 3)),
               strength=r.uniform(0.4, 0.8))
    c.shade -= st * 0.12 + np.clip(fbm(3, 4, 64645) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.25, seed=64646)


def ceil_scifi():
    c = Canvas("scifi_dark")
    c.shade = 0.45 + (fbm(3, 4, 65651) - 0.5) * 0.1 + (white(65652) - 0.5) * 0.04
    seam = (YY == 63) | (XX == 31) | (XX == 63)
    c.shade += emboss(~seam, hi=0.14, lo=0.16)
    c.shade[seam] = 0.05
    # two continuous light strips with diffuser segments
    for x0 in (11, 43):
        house = (XX >= x0) & (XX < x0 + 9)
        lamp = (XX >= x0 + 2) & (XX < x0 + 7)
        c.paint(house, "scifi_light")
        c.shade[house] = 0.55
        c.shade[house & (XX == x0)] = 0.8
        c.shade[house & (XX == x0 + 8)] = 0.3
        c.paint(lamp, "light_panel")
        c.shade[lamp] = (0.82 + 0.18 * np.exp(-((XX + 0.5 - (x0 + 4.5)) / 1.6) ** 2))[lamp]
        div = lamp & (YY % 16 == 15)
        c.paint(div, "scifi_light")
        c.shade[div] = 0.45
        spill = np.exp(-np.maximum(np.abs(XX + 0.5 - (x0 + 4.5)) - 4.5, 0) / 3.0)
        c.shade += (spill * 0.22) * ~house
    # greebles between the strips: recessed boxes, a vent, bolts
    for bx, by, bw, bh in ((23, 6, 14, 10), (23, 38, 14, 10), (55, 20, 7, 18), (2, 44, 7, 14)):
        box = rect(bx, by, bw, bh)
        c.shade[box] -= 0.1
        inset(c, box, 0.18, 0.1)
    vent = (XX >= 24) & (XX < 36) & (YY >= 22) & (YY < 32) & (XX % 2 == 0)
    c.shade[vent] = 0.08
    for sx, sy in ((3, 3), (3, 28), (36, 3), (58, 50), (25, 56), (34, 56)):
        stamp(c.shade, sx, sy, SCREW_HEAD, SCREW_SHADOW)
    c.shade -= np.clip(fbm(3, 4, 65653) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.45, grain=0.15, seed=65654)


# ---------------------------------------------------------------------------
# Catalogue, output and review sheet
# ---------------------------------------------------------------------------

def floor_lava():
    """Molten rock: dark cooling plates of crust floating on orange lava that glows hottest at the cracks."""
    r = rng(7171)
    c = Canvas("lava")
    flow = fbm(3, 5, 71711) * 0.7 + fbm(8, 3, 71712) * 0.3
    cid, d1, d2 = voronoi(6, 6, 71713, jitter=0.9, warp=8)
    gap = d2 - d1
    crust = gap > 2.0 + (fbm(6, 3, 71714) - 0.5) * 2.4
    crust &= ((cid * 7) % 9) != 0                              # a few plates melted away
    crust = keep_big(crust, 1)
    near = dilate(dilate(crust)) & ~crust
    c.shade = 0.32 + flow * 0.3
    c.shade[near] = 0.86 + (white(71715)[near] - 0.5) * 0.2   # the glowing seams
    dome = np.clip(gap / 9, 0, 1)
    c.paint(crust, "lava_crust")
    c.shade[crust] = (0.3 + dome * 0.45 + (fbm(10, 2, 71716) - 0.5) * 0.3)[crust]
    c.shade += relief(np.where(crust, dome, 0), 2.0) * crust
    hot = ~crust & ~near
    streak = np.clip(1 - np.abs(np.sin(2 * np.pi * (YY + 10 * fbm(2, 3, 71718)) / 21)) * 3, 0, 1)
    c.shade[hot] += (streak * 0.3)[hot]
    for _ in range(10):                                        # bubbles
        bx, by, br = r.uniform(0, S), r.uniform(0, S), r.uniform(0.8, 1.6)
        d = np.hypot(wrapd(XX + 0.5, bx), wrapd(YY + 0.5, by))
        ring = (d < br + 0.8) & (d >= br) & hot
        c.shade[ring] = 0.95
    return c.render(dither=0.55, grain=0.25, seed=71717)


def floor_acid():
    """A pool of bright yellow-green acid with swirls and fizzing foam."""
    r = rng(7272)
    c = Canvas("acid")
    swirl = np.sin(2 * np.pi * (XX + 9 * fbm(2, 3, 72721)) / 32 + 6 * fbm(3, 4, 72722))
    c.shade = 0.5 + swirl * 0.16 + (fbm(4, 4, 72723) - 0.5) * 0.4
    c.shade += np.clip(1 - np.abs(swirl - 0.6) * 6, 0, 1) * 0.22
    foam = (fbm(6, 4, 72724) + (white(72725) - 0.5) * 0.35) > 0.74
    foam = keep_big(foam, 1)
    c.paint(foam, "acid_foam")
    c.shade[foam] = (0.55 + (white(72726) - 0.5) * 0.5)[foam]
    for _ in range(26):                                        # fizzing bubbles
        bx, by, br = r.uniform(0, S), r.uniform(0, S), r.uniform(0.6, 1.4)
        d = np.hypot(wrapd(XX + 0.5, bx), wrapd(YY + 0.5, by))
        c.shade[(d < br + 0.7) & (d >= br)] += 0.35
        c.shade[d < br] -= 0.1
    return c.render(dither=0.5, grain=0.2, seed=72727)


def floor_slime():
    """Thick green slime with a glossy skin, slow ripples, floating scum and bubbles."""
    r = rng(7373)
    c = Canvas("slime")
    h = fbm(3, 5, 73731)
    c.shade = 0.45 + (h - 0.5) * 0.3 + relief(h, 6.0)
    for cx, cy, k in ((20, 44, 1.1), (50, 14, 0.9)):           # ripples round two spots
        d = np.hypot(wrapd(XX + 0.5, cx), wrapd(YY + 0.5, cy))
        c.shade += np.sin(d * k) * np.exp(-d / 12) * 0.16
    gloss = np.clip(1 - np.abs(np.sin(2 * np.pi * (XX + YY + 12 * fbm(2, 3, 73735)) / 32)) * 4, 0, 1)
    c.shade += gloss * 0.25
    scum = keep_big(fbm(5, 4, 73732) > 0.7, 1)
    c.paint(scum, "slime_scum")
    c.shade[scum] = (0.4 + (fbm(12, 2, 73733) - 0.5) * 0.6)[scum]
    for _ in range(12):
        bx, by, br = r.uniform(0, S), r.uniform(0, S), r.uniform(1.2, 2.4)
        d = np.hypot(wrapd(XX + 0.5, bx), wrapd(YY + 0.5, by))
        inside = (d < br) & ~scum
        c.shade[inside] = (0.55 + (1 - d / br) * 0.3)[inside]
        c.shade[(d < br + 0.7) & (d >= br) & ~scum] -= 0.15
        c.shade[(np.abs(wrapd(XX + 0.5, bx - br * 0.35)) < 0.6) & (np.abs(wrapd(YY + 0.5, by - br * 0.35)) < 0.6)] = 1.0
    return c.render(dither=0.45, grain=0.2, seed=73734)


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
    # extended library
    ("wall_brick_red", "Red Brick", "wall", wall_brick_red),
    ("wall_brick_grey", "Grey Brick", "wall", wall_brick_grey),
    ("wall_brick_painted", "Painted Brick", "wall", wall_brick_painted),
    ("wall_stone_old", "Old Stone Wall", "wall", wall_stone_old),
    ("wall_masonry", "Decorative Masonry", "wall", wall_masonry),
    ("wall_concrete_rebar", "Reinforced Concrete", "wall", wall_concrete_rebar),
    ("wall_concrete_panels", "Concrete Panels", "wall", wall_concrete_panels),
    ("wall_marble", "Marble Wall", "wall", wall_marble),
    ("wall_rock", "Cave Rock", "wall", wall_rock),
    ("wall_corrugated", "Corrugated Metal", "wall", wall_corrugated),
    ("wall_grate", "Metal Grate", "wall", wall_grate),
    ("wall_hazard", "Hazard Stripes", "wall", wall_hazard),
    ("wall_machinery", "Machinery Panel", "wall", wall_machinery),
    ("wall_control", "Control Panel", "wall", wall_control),
    ("door_security", "Security Door", "door", door_security),
    ("wall_scifi", "Sci-Fi Panel", "wall", wall_scifi),
    ("wall_computer", "Computer Panel", "wall", wall_computer),
    ("wall_conduit", "Energy Conduit", "wall", wall_conduit),
    ("wall_alien", "Alien Wall", "wall", wall_alien),
    ("door_scifi", "Sci-Fi Door", "door", door_scifi),
    ("wall_wood", "Wood Planks", "wall", wall_wood),
    ("wall_wood_old", "Old Wood", "wall", wall_wood_old),
    ("wall_logs", "Log Wall", "wall", wall_logs),
    ("door_wood", "Wood Door", "door", door_wood),
    ("wall_poster", "Poster Wall", "wall", wall_poster),
    ("wall_warning", "Warning Sign", "wall", wall_warning),
    ("wall_window", "Window", "wall", wall_window),
    ("wall_light", "Wall Light", "wall", wall_light),
    ("wall_pipes", "Pipes and Cables", "wall", wall_pipes),
    ("wall_graffiti", "Graffiti Wall", "wall", wall_graffiti),
    ("floor_tile_dirty", "Dirty Tiles", "floor", floor_tile_dirty),
    ("floor_grate", "Metal Grating", "floor", floor_grate),
    ("floor_wood", "Wood Floor", "floor", floor_wood),
    ("floor_stone", "Stone Floor", "floor", floor_stone),
    ("floor_marble", "Marble Floor", "floor", floor_marble),
    ("floor_dirt", "Dirt", "floor", floor_dirt),
    ("floor_sand", "Sand", "floor", floor_sand),
    ("floor_grass", "Grass", "floor", floor_grass),
    ("floor_snow", "Snow", "floor", floor_snow),
    ("floor_ice", "Ice", "floor", floor_ice),
    ("floor_scifi", "Sci-Fi Floor", "floor", floor_scifi),
    ("floor_lava", "Lava", "floor", floor_lava),
    ("floor_acid", "Acid", "floor", floor_acid),
    ("floor_slime", "Slime", "floor", floor_slime),
    ("ceil_tiles", "Ceiling Tiles", "ceiling", ceil_tiles),
    ("ceil_beams", "Wood Beams", "ceiling", ceil_beams),
    ("ceil_pipes", "Pipe Ceiling", "ceiling", ceil_pipes),
    ("ceil_scifi", "Sci-Fi Ceiling", "ceiling", ceil_scifi),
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
